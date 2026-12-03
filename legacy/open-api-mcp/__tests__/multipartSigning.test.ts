import { createHmac, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const image = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4AWP438DwHwAGgAJ/4jyYEwAAAABJRU5ErkJggg==',
  'base64'
);
const nativeSign = jest.fn(() => 'native-signature');
jest.mock('../../../native/index.js', () => ({
  computeTapSign: nativeSign,
  getClientId: () => 'native-client',
  getVersion: () => 'test',
  verifyIntegrity: () => true,
}));

describe('upload_image multipart signing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'multipart-signing-'));
  const filename = 'pixel.png';
  const filePath = join(dir, filename);
  beforeAll(() => writeFileSync(filePath, image));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  afterEach(() => {
    jest.restoreAllMocks();
    nativeSign.mockClear();
    jest.resetModules();
  });

  it.each(['native', 'env', 'rnd'])(
    'should sign the submitted file and Base64 bytes in %s mode',
    async (mode) => {
      const { EnvConfig } = await import('../core/utils/env');
      const { initSigner } = await import('../core/network/nativeSigner');
      const { ResolvedContext } = await import('../core/types/context');
      const { uploadImage } = await import('../features/app/handlers');
      const key = randomBytes(32).toString('hex');
      const useNative = mode === 'native';
      jest
        .spyOn(EnvConfig, 'environment', 'get')
        .mockReturnValue(mode === 'rnd' ? 'rnd' : 'production');
      jest
        .spyOn(EnvConfig, 'clientId', 'get')
        .mockReturnValue(useNative ? undefined : 'env-client');
      jest.spyOn(EnvConfig, 'clientSecret', 'get').mockReturnValue(useNative ? undefined : key);
      const ctx = new ResolvedContext(
        {},
        {
          macToken: {
            kid: 'test',
            mac_key: 'test',
            token_type: 'mac',
            mac_algorithm: 'hmac-sha-1',
          },
        }
      );
      const fetchMock = jest
        .spyOn(global, 'fetch')
        .mockImplementation(async () =>
          Response.json({ data: { url: 'https://example.test/pixel.png' } })
        );
      await initSigner();

      for (const args of [{ filePath }, { base64Data: image.toString('base64'), filename }]) {
        await uploadImage(args, ctx);
        const [endpoint, request] = fetchMock.mock.lastCall!;
        const url = new URL(String(endpoint));
        const headers = new Headers(request!.headers);
        const body = request!.body as Buffer;
        const boundary = headers.get('content-type')!.split('boundary=')[1];
        expect(body).toEqual(
          Buffer.concat([
            Buffer.from(
              `--${boundary}\r\nContent-Disposition: form-data; name="image"; filename="pixel.png"\r\nContent-Type: image/png\r\n\r\n`
            ),
            image,
            Buffer.from(`\r\n--${boundary}--\r\n`),
          ])
        );
        const path = url.pathname + url.search;
        const tapHeaders = `x-tap-nonce:${headers.get('x-tap-nonce')}\nx-tap-ts:${headers.get('x-tap-ts')}`;
        if (useNative) {
          expect(nativeSign).toHaveBeenLastCalledWith('POST', path, tapHeaders, body);
          expect(headers.get('x-tap-sign')).toBe('native-signature');
        } else {
          expect(nativeSign).not.toHaveBeenCalled();
          const expected = createHmac('sha256', key)
            .update(`POST\n${path}\n${tapHeaders}\n`)
            .update(body)
            .update('\n')
            .digest('base64');
          expect(headers.get('x-tap-sign')).toBe(expected);
        }
      }
    }
  );
});
