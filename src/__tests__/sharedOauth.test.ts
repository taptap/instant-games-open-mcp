/**
 * Shared OAuth device code flow tests.
 *
 * 覆盖三件事：
 * 1. `getClientId` 每次请求都会被重新调用，不能缓存成常量。
 * 2. `onRequest` / `onResponse` 支持异步并会被 await。
 * 3. `src/shared/` 不依赖 legacy/ 或 nativeSigner。
 */

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { generateAuthUrl, pollForToken, requestDeviceCode, type OAuthDeps } from '../shared/oauth';

const endpoints = {
  authHost: 'auth.example.test',
  qrcodeBaseUrl: 'https://auth.example.test/qr?url=',
};

function createDeps(overrides: Partial<OAuthDeps> = {}): OAuthDeps {
  return {
    getClientId: async () => 'client-id',
    getEndpoints: () => endpoints,
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'ERROR',
    json: async () => body,
    headers: { forEach: () => undefined },
  } as unknown as Response;
}

describe('shared oauth device code flow', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  test('resolves the client id on every request instead of caching it', async () => {
    const getClientId = jest
      .fn<Promise<string>, []>()
      .mockResolvedValueOnce('first-client')
      .mockResolvedValueOnce('second-client');

    const bodies: string[] = [];
    global.fetch = jest.fn(async (_url: unknown, init: { body: URLSearchParams }) => {
      bodies.push(String(init.body));
      return jsonResponse({ success: true, data: { device_code: 'code', qrcode_url: 'qr' } });
    }) as unknown as typeof fetch;

    const deps = createDeps({ getClientId });

    await requestDeviceCode('production', deps);
    await requestDeviceCode('production', deps);

    expect(getClientId).toHaveBeenCalledTimes(2);
    expect(bodies[0]).toContain('client_id=first-client');
    expect(bodies[1]).toContain('client_id=second-client');
  });

  test('awaits async request and response hooks before continuing', async () => {
    const events: string[] = [];

    global.fetch = jest.fn(async () => {
      events.push('fetch');
      return jsonResponse({ success: true, data: { device_code: 'code', qrcode_url: 'qr' } });
    }) as unknown as typeof fetch;

    const deps = createDeps({
      onRequest: async () => {
        await new Promise((resolve) => setTimeout(resolve, 1));
        events.push('request');
      },
      onResponse: async () => {
        await new Promise((resolve) => setTimeout(resolve, 1));
        events.push('response');
      },
    });

    await requestDeviceCode('production', deps);

    expect(events).toEqual(['request', 'fetch', 'response']);
  });

  test('passes response details to the response hook', async () => {
    const onResponse = jest.fn();

    global.fetch = jest.fn(async () =>
      jsonResponse({ success: true, data: { device_code: 'code', qrcode_url: 'qr' } })
    ) as unknown as typeof fetch;

    await requestDeviceCode('production', createDeps({ onResponse }));

    expect(onResponse).toHaveBeenCalledWith(
      'POST',
      'https://auth.example.test/oauth2/v1/device/code',
      200,
      'OK',
      { success: true, data: { device_code: 'code', qrcode_url: 'qr' } },
      true,
      {}
    );
  });

  test('returns the MAC token payload from polling', async () => {
    const getClientId = jest.fn(async () => 'poll-client');

    global.fetch = jest.fn(async () =>
      jsonResponse({
        success: true,
        data: { kid: 'kid', mac_key: 'key', token_type: 'mac', mac_algorithm: 'hmac-sha-1' },
      })
    ) as unknown as typeof fetch;

    const token = await pollForToken('device-code', 'production', createDeps({ getClientId }), {
      maxAttempts: 1,
      intervalMs: 1,
    });

    expect(getClientId).toHaveBeenCalledTimes(1);
    expect(token).toMatchObject({ kid: 'kid', mac_key: 'key' });
  });

  test('builds the auth url from the injected endpoint config', () => {
    expect(generateAuthUrl('qr-code', 'production', createDeps())).toBe(
      'https://auth.example.test/qr?url=qr-code'
    );
  });

  test('keeps src/shared free of legacy and native signer imports', () => {
    const sharedDir = join(process.cwd(), 'src', 'shared');
    const files = readdirSync(sharedDir).filter((file) => file.endsWith('.ts'));
    const forbidden = /from\s+['"][^'"]*(nativeSigner|legacy\/)/;

    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const source = readFileSync(join(sharedDir, file), 'utf8');
      expect({ file, hit: forbidden.test(source) }).toEqual({ file, hit: false });
    }
  });
});
