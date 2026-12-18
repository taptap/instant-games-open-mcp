import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { PreviewRuntime } from '../maker/preview/runtime.js';
import { preparePreviewProject } from '../maker/preview/prepare.js';
import { preparePreviewServer } from '../maker/preview/network.js';
import { startPreviewAssetServer } from '../maker/preview/assets.js';

jest.mock('../maker/preview/assets.js', () => ({ startPreviewAssetServer: jest.fn() }));

jest.mock('node:child_process', () => ({ spawn: jest.fn() }));
jest.mock('../maker/preview/prepare.js', () => ({
  requireManifestPreviewPlatform: jest.fn(),
  preparePreviewProject: jest.fn(),
}));
jest.mock('../maker/preview/network.js', () => ({
  ...jest.requireActual('../maker/preview/network.js'),
  preparePreviewServer: jest.fn(),
}));

let root: string;
const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(startPreviewAssetServer).mockResolvedValue({
    url: 'http://127.0.0.1:12345/test-token/',
    screenshot: jest.fn(),
    close: jest.fn().mockResolvedValue(undefined),
  });
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-network-runtime-'));
  fs.mkdirSync(path.join(root, '.project'), { recursive: true });
  for (const name of ['project', 'resources', 'settings'])
    fs.writeFileSync(path.join(root, '.project', name + '.json'), '{}');
  jest.mocked(preparePreviewProject).mockResolvedValue({
    source_directory: root,
    entry: 'main.lua',
  });
  jest.mocked(preparePreviewServer).mockResolvedValue({
    userId: 123,
    connectInfo: { pod_ip: '61.254', server_port: 0, ws_port: 1234 },
  });
  jest.mocked(spawn).mockImplementation(() => {
    const events = new EventEmitter();
    const child = Object.assign(events, {
      pid: 1234,
      exitCode: null as number | null,
      signalCode: null,
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      stdin: new PassThrough(),
      kill() {
        this.exitCode = 0;
        this.stdout.end();
        this.stderr.end();
        queueMicrotask(() => events.emit('close', 0));
        return true;
      },
    });
    queueMicrotask(() => child.emit('spawn'));
    return child as unknown as ReturnType<typeof spawn>;
  });
});
afterEach(() => {
  for (const [, args] of jest.mocked(spawn).mock.calls) {
    const cache = (args as string[] | undefined)
      ?.find((arg) => arg.startsWith('-game_path='))
      ?.slice('-game_path='.length);
    if (cache) fs.rmSync(cache, { recursive: true, force: true });
  }
  Object.defineProperty(process, 'platform', platform);
  fs.rmSync(root, { recursive: true, force: true });
});

function runtime(): PreviewRuntime {
  return new PreviewRuntime(
    '/runtime',
    {
      protocol_version: 1,
      project_realpath: root,
      session_id: 'test',
      reload_id: 0,
    },
    root,
    jest.fn()
  );
}

test.each(['win32', 'darwin'])(
  '%s restarts preserve public downloads but remove only the previous loopback project',
  async (value) => {
    Object.defineProperty(process, 'platform', { value });
    fs.writeFileSync(
      path.join(root, '.project/resources.json'),
      JSON.stringify({ aliases: { player: 'uuid://player' } })
    );
    jest.mocked(preparePreviewServer).mockResolvedValue(undefined);
    let firstCache: string | undefined;
    let publicFile: string | undefined;
    const allocated = new Set<string>();
    try {
      for (let round = 0; round < 2; round++) {
        const url = `http://127.0.0.1:${12345 + round}/round-${round}/`;
        jest.mocked(startPreviewAssetServer).mockResolvedValue({
          url,
          screenshot: jest.fn(),
          close: jest.fn().mockResolvedValue(undefined),
        });
        const instance = runtime();
        let projectCache: string | undefined;
        try {
          await instance.start('main.lua', root);
          const args = jest.mocked(spawn).mock.calls.at(-1)![1] as string[];
          const cache = args
            .find((arg) => arg.startsWith('-game_path='))!
            .slice('-game_path='.length);
          allocated.add(cache);
          if (round === 0) {
            firstCache = cache;
            publicFile = path.join(cache, 'cdn.example', 'engine-res', 'assets', 'uuid-hash.bin');
            fs.mkdirSync(path.dirname(publicFile), { recursive: true });
            fs.writeFileSync(publicFile, 'public resource');
          } else {
            expect(cache).toBe(firstCache);
            expect(fs.readFileSync(publicFile!, 'utf8')).toBe('public resource');
          }
          projectCache = path.join(cache, url.slice('http://'.length).replace(':', '_'));
          fs.mkdirSync(projectCache, { recursive: true });
          fs.writeFileSync(path.join(projectCache, 'local-resource'), 'this round');
        } finally {
          await instance.stop();
        }
        expect(fs.existsSync(projectCache!)).toBe(false);
        expect(fs.existsSync(publicFile!)).toBe(true);
      }
    } finally {
      for (const cache of allocated) fs.rmSync(cache, { recursive: true, force: true });
    }
  }
);

test.each(['darwin', 'win32'])(
  '%s launch and restart use fresh connection info with skip_login',
  async (value) => {
    Object.defineProperty(process, 'platform', { value });
    for (let round = 0; round < 2; round++) {
      const instance = runtime();
      try {
        await instance.start('main.lua', root, {
          width: 1920,
          height: 1080,
          orientation: 'landscape',
          defaulted: true,
        });
        const args = jest.mocked(spawn).mock.calls.at(-1)![1] as string[];
        expect(args).toContain('-skip_login');
        expect(args).toContain('-server=entrance-new-pd.spark.xd.com');
        expect(args.some((arg) => arg.startsWith('-directConnectParams='))).toBe(true);
        expect(args).toContain('main.lua');
        expect(args).toContain('-tapcode_dir=' + root);
        expect(jest.mocked(spawn).mock.calls.at(-1)![2]).toMatchObject({ cwd: root });
      } finally {
        await instance.stop();
      }
    }
    expect(preparePreviewServer).toHaveBeenCalledTimes(2);
  }
);

test('filters known engine startup noise from preview logs and errors', async () => {
  Object.defineProperty(process, 'platform', { value: 'darwin' });
  jest.mocked(preparePreviewServer).mockResolvedValue(undefined);
  const instance = runtime();
  await instance.start('main.lua', root);
  const child = jest.mocked(spawn).mock.results.at(-1)!.value as {
    stdout: PassThrough;
    stderr: PassThrough;
  };
  child.stderr.write('ERROR: Could not find resource Cube/Day/DaySpecularHDR.dds\n');
  child.stdout.write('ERROR: Can not load themis_x64.dll.\n');
  child.stderr.write('ERROR: project.lua failed\n');

  expect(instance.logs.read().logs).toEqual([{ cursor: 1, text: 'ERROR: project.lua failed' }]);
  expect(instance.errors).toEqual(['ERROR: project.lua failed']);
  await instance.stop();
});

test.each(['win32', 'darwin'])(
  '%s simple single player launches from the original project',
  async (platform) => {
    Object.defineProperty(process, 'platform', { value: platform });
    jest.mocked(preparePreviewServer).mockResolvedValue(undefined);
    const instance = runtime();
    await instance.start('main.lua', root, {
      width: 1920,
      height: 1080,
      orientation: 'landscape',
      defaulted: true,
    });

    expect(preparePreviewProject).not.toHaveBeenCalled();
    expect(startPreviewAssetServer).not.toHaveBeenCalled();
    expect(jest.mocked(spawn).mock.calls.at(-1)![1]).toEqual(
      expect.arrayContaining(['main.lua', '-tapcode_dir=' + root])
    );
    expect(jest.mocked(spawn).mock.calls.at(-1)![2]).toMatchObject({ cwd: root });
    await instance.stop();
  }
);

test.each([
  ['win32', 'old-dist'],
  ['win32', 'resource-index'],
  ['darwin', 'resource-index'],
])(
  '%s single player %s loads the prepared manifest without requesting networking',
  async (platform, reason) => {
    Object.defineProperty(process, 'platform', { value: platform });
    if (reason === 'old-dist') {
      fs.mkdirSync(path.join(root, 'dist'));
      fs.writeFileSync(path.join(root, 'dist/latest.json'), 'old');
    } else {
      fs.writeFileSync(
        path.join(root, '.project/resources.json'),
        JSON.stringify({ aliases: { player: 'uuid://player' } })
      );
    }
    const prepared = path.join(root, 'prepared');
    jest.mocked(preparePreviewProject).mockResolvedValue({
      source_directory: prepared,
      entry: 'main.lua',
    });
    jest.mocked(preparePreviewServer).mockResolvedValue(undefined);
    const instance = runtime();
    try {
      await instance.start('main.lua', root);
      expect(preparePreviewProject).toHaveBeenCalledTimes(1);
      expect(preparePreviewServer).toHaveBeenCalledWith(
        prepared,
        root,
        expect.any(AbortSignal),
        false
      );
      const args = jest.mocked(spawn).mock.calls.at(-1)![1] as string[];
      expect(startPreviewAssetServer).toHaveBeenCalledWith(prepared, expect.any(AbortSignal));
      expect(instance.launchMode).toBe('loopback_manifest');
      expect(args).toContain('-game_url=http://127.0.0.1:12345/test-token/');
      expect(args.some((arg) => arg.startsWith('-tapcode_dir='))).toBe(false);
      expect(args).not.toContain('main.lua');
      expect(args.some((arg) => arg.startsWith('-directConnectParams='))).toBe(false);
      if (reason === 'old-dist')
        expect(fs.readFileSync(path.join(root, 'dist/latest.json'), 'utf8')).toBe('old');
    } finally {
      await instance.stop();
    }
  }
);

test.each(['win32', 'darwin'])(
  '%s projects without configuration load the prepared manifest',
  async (platform) => {
    Object.defineProperty(process, 'platform', { value: platform });
    fs.rmSync(path.join(root, '.project'), { recursive: true });
    jest.mocked(preparePreviewServer).mockResolvedValue(undefined);
    const instance = runtime();
    let cache: string | undefined;
    try {
      await instance.start('main.lua', root);
      expect(preparePreviewProject).toHaveBeenCalledWith(
        root,
        root,
        expect.any(AbortSignal),
        undefined,
        undefined,
        true
      );
      expect(preparePreviewServer).toHaveBeenCalledWith(root, root, expect.any(AbortSignal), false);
      expect(startPreviewAssetServer).toHaveBeenCalledWith(root, expect.any(AbortSignal));
      const args = jest.mocked(spawn).mock.calls.at(-1)![1] as string[];
      expect(args).toContain('-game_url=http://127.0.0.1:12345/test-token/');
      expect(args.some((arg) => arg.startsWith('-tapcode_dir='))).toBe(false);
      expect(args.some((arg) => arg.startsWith('-directConnectParams='))).toBe(false);
      cache = args.find((arg) => arg.startsWith('-game_path='))!.slice('-game_path='.length);
      expect(fs.existsSync(cache)).toBe(true);
      if (platform === 'win32') expect(path.basename(cache)).toMatch(/^maker-cache-/);
    } finally {
      await instance.stop();
    }
    expect(fs.existsSync(cache!)).toBe(true);
    const server = await jest.mocked(startPreviewAssetServer).mock.results.at(-1)!.value;
    expect(server.close).toHaveBeenCalled();
    expect(fs.existsSync(path.join(root, '.project'))).toBe(false);
  }
);

test.each(['win32', 'darwin'])(
  '%s network preparation loads the manifest before connecting and cleans only owned cache',
  async (value) => {
    Object.defineProperty(process, 'platform', { value });
    fs.writeFileSync(
      path.join(root, '.project/settings.json'),
      JSON.stringify({ '@runtime': { multiplayer: { enabled: true } } })
    );
    fs.writeFileSync(path.join(root, 'sentinel'), 'preserved');
    const instance = runtime();
    let cache: string | undefined;
    try {
      await instance.start('main.lua', root);
      const args = jest.mocked(spawn).mock.calls.at(-1)![1] as string[];
      cache = args.find((arg) => arg.startsWith('-game_path='))!.slice('-game_path='.length);
      expect(preparePreviewServer).toHaveBeenCalledWith(root, root, expect.any(AbortSignal), true);
      expect(instance.launchMode).toBe('loopback_manifest');
      expect(args).toContain('-game_url=http://127.0.0.1:12345/test-token/');
      expect(args.some((arg) => arg.startsWith('-directConnectParams='))).toBe(true);
      expect(args.some((arg) => arg.startsWith('-tapcode_dir='))).toBe(false);
      expect(args).not.toContain('main.lua');
      expect(fs.existsSync(cache)).toBe(true);
      if (value === 'win32') {
        expect(path.basename(cache)).toMatch(/^maker-cache-/);
        expect(cache.startsWith(root + path.sep)).toBe(false);
        fs.mkdirSync(path.join(cache, 'cdn.example'), { recursive: true });
        fs.writeFileSync(path.join(cache, 'cdn.example/downloaded'), 'public');
      }
    } finally {
      await instance.stop();
    }
    expect(fs.readFileSync(path.join(root, 'sentinel'), 'utf8')).toBe('preserved');
    expect(fs.existsSync(cache!)).toBe(true);
    if (value === 'win32')
      expect(fs.readFileSync(path.join(cache!, 'cdn.example/downloaded'), 'utf8')).toBe('public');
    const server = await jest.mocked(startPreviewAssetServer).mock.results.at(-1)!.value;
    expect(server.close).toHaveBeenCalled();
  }
);

test.each([false, true])(
  'Windows prepared spawn failure closes server without deleting public cache (network=%s)',
  async (network) => {
    Object.defineProperty(process, 'platform', { value: 'win32' });
    if (network) {
      fs.writeFileSync(
        path.join(root, '.project/settings.json'),
        JSON.stringify({ '@runtime': { multiplayer: { enabled: true } } })
      );
    } else {
      fs.rmSync(path.join(root, '.project'), { recursive: true });
      jest.mocked(preparePreviewServer).mockResolvedValue(undefined);
    }
    let cache = '';
    jest.mocked(spawn).mockImplementationOnce((_command, args: any) => {
      cache = args.find((arg: string) => arg.startsWith('-game_path=')).slice('-game_path='.length);
      throw new Error('spawn rejected');
    });
    await expect(runtime().start('main.lua', root)).rejects.toThrow('spawn rejected');
    expect(cache).not.toBe('');
    expect(fs.existsSync(cache)).toBe(true);
    const server = await jest.mocked(startPreviewAssetServer).mock.results.at(-1)!.value;
    expect(server.close).toHaveBeenCalled();
  }
);

test('allocation failure does not launch a misleading offline window', async () => {
  jest.mocked(preparePreviewServer).mockRejectedValue(new Error('allocation failed'));
  await expect(
    runtime().start('main.lua', root, {
      width: 960,
      height: 540,
      orientation: 'landscape',
      defaulted: true,
    })
  ).rejects.toThrow('allocation failed');
  expect(spawn).not.toHaveBeenCalled();
});

test('Windows cache cleanup refuses a substituted junction and preserves its target', async () => {
  if (process.platform !== 'win32') return;
  fs.writeFileSync(
    path.join(root, '.project/settings.json'),
    JSON.stringify({ '@runtime': { multiplayer: { enabled: true } } })
  );
  const instance = runtime();
  await instance.start('main.lua', root);
  const args = jest.mocked(spawn).mock.calls.at(-1)![1] as string[];
  const cache = args.find((arg) => arg.startsWith('-game_path='))!.slice('-game_path='.length);
  const target = path.join(root, 'untouched');
  fs.mkdirSync(target);
  fs.writeFileSync(path.join(target, 'sentinel'), 'preserved');
  fs.rmSync(cache, { recursive: true });
  fs.symlinkSync(target, cache, 'junction');
  try {
    await instance.stop();
    expect(fs.readFileSync(path.join(target, 'sentinel'), 'utf8')).toBe('preserved');
    expect(fs.lstatSync(cache).isSymbolicLink()).toBe(true);
    expect(instance.errors.join(' ')).toContain('Could not remove');
  } finally {
    fs.unlinkSync(cache);
  }
});

test('persists a launch intent before spawning and reports PID before startup settles', async () => {
  Object.defineProperty(process, 'platform', { value: 'win32' });
  const launching = jest.fn();
  const instance = new PreviewRuntime(
    '/runtime',
    { protocol_version: 1, project_realpath: root, session_id: 'test', reload_id: 0 },
    root,
    jest.fn(),
    undefined,
    launching
  );
  try {
    await instance.start('main.lua', root);
    expect(launching.mock.calls).toEqual([[], [1234]]);
    expect(launching.mock.invocationCallOrder[0]).toBeLessThan(
      jest.mocked(spawn).mock.invocationCallOrder[0]
    );
  } finally {
    await instance.stop();
  }
});

test.each([false, true])(
  'PID persistence failure stops Runtime even if cleanup persistence fails: %s',
  async (cleanupFails) => {
    Object.defineProperty(process, 'platform', { value: 'win32' });
    fs.writeFileSync(path.join(root, 'sentinel'), 'preserved');
    const instance = new PreviewRuntime(
      '/runtime',
      { protocol_version: 1, project_realpath: root, session_id: 'test', reload_id: 0 },
      root,
      () => {
        if (cleanupFails) throw new Error('cleanup persistence denied');
      },
      undefined,
      (pid) => {
        if (pid !== undefined) throw new Error('PID persistence denied');
      }
    );
    await expect(instance.start('main.lua', root)).rejects.toThrow('PID persistence denied');
    expect(instance.processAlive).toBe(false);
    const args = jest.mocked(spawn).mock.calls.at(-1)![1] as string[];
    expect(args).toContain('-tapcode_dir=' + root);
    expect(fs.readFileSync(path.join(root, 'sentinel'), 'utf8')).toBe('preserved');
    if (cleanupFails) expect(instance.errors.join(' ')).toContain('cleanup persistence denied');
  }
);

test('running state persistence failure stops the owned Runtime', async () => {
  const instance = new PreviewRuntime(
    '/runtime',
    { protocol_version: 1, project_realpath: root, session_id: 'test', reload_id: 0 },
    root,
    (state) => {
      if (state === 'running') throw new Error('running persistence denied');
    }
  );
  await expect(instance.start('main.lua', root)).rejects.toThrow('running persistence denied');
  expect(instance.processAlive).toBe(false);
});

test('unconfirmed stop preserves the original project and reports persistence failure', async () => {
  Object.defineProperty(process, 'platform', { value: 'win32' });
  jest.useFakeTimers();
  const original = jest.mocked(spawn).getMockImplementation()!;
  let child: any;
  jest.mocked(spawn).mockImplementationOnce((...args: any[]) => {
    child = (original as any)(...args);
    child.kill = jest.fn(() => false);
    return child;
  });
  const instance = new PreviewRuntime(
    '/runtime',
    { protocol_version: 1, project_realpath: root, session_id: 'test', reload_id: 0 },
    root,
    jest.fn(),
    undefined,
    (pid) => {
      if (pid !== undefined) throw new Error('PID persistence denied');
    }
  );
  try {
    const rejected = expect(instance.start('main.lua', root)).rejects.toThrow(
      'Runtime cleanup is unverified'
    );
    await jest.advanceTimersByTimeAsync(7100);
    await rejected;
    expect(instance.processAlive).toBe(true);
    expect(child.kill).toHaveBeenCalledWith('SIGTERM');
    expect(child.kill).toHaveBeenCalledWith('SIGKILL');
    expect(fs.existsSync(root)).toBe(true);
  } finally {
    if (child) {
      child.exitCode = 0;
      child.emit('close', 0);
    }
    await jest.advanceTimersByTimeAsync(0);
    jest.useRealTimers();
  }
});

test('player login uses the game identity and legacy production gateway without allocating a room', async () => {
  fs.writeFileSync(
    path.join(root, '.project/project.json'),
    JSON.stringify({ project_id: 'p_demo' })
  );
  const instance = runtime();
  try {
    await instance.start('main.lua', root, undefined, true);
    const args = jest.mocked(spawn).mock.calls.at(-1)![1] as string[];
    expect(args).toEqual(
      expect.arrayContaining([
        '-production',
        '-server=e.production.spark.xd.com',
        '-game=p_demo',
        '-tag=debug',
      ])
    );
    expect(args).not.toContain('-skip_login');
    expect(preparePreviewServer).not.toHaveBeenCalled();
  } finally {
    await instance.stop();
  }
});

test('player login supports multiplayer m_* projects via normal lobby match without allocating direct room', async () => {
  fs.writeFileSync(
    path.join(root, '.project/project.json'),
    JSON.stringify({ project_id: 'm_multi' })
  );
  fs.writeFileSync(
    path.join(root, '.project/settings.json'),
    JSON.stringify({ '@runtime': { multiplayer: { enabled: true } } })
  );
  const instance = runtime();
  try {
    await instance.start('main.lua', root, undefined, true);
    const args = jest.mocked(spawn).mock.calls.at(-1)![1] as string[];
    expect(args).toEqual(
      expect.arrayContaining([
        '-production',
        '-server=e.production.spark.xd.com',
        '-game=m_multi',
        '-tag=debug',
      ])
    );
    expect(args).not.toContain('-skip_login');
    expect(args.some((arg) => arg.startsWith('-directConnectParams='))).toBe(false);
    expect(preparePreviewServer).not.toHaveBeenCalled();
  } finally {
    await instance.stop();
  }
});

test('player login drops non-lua engine auth logs and redacts sensitive fields in lua logs', async () => {
  fs.writeFileSync(
    path.join(root, '.project/project.json'),
    JSON.stringify({ project_id: 'p_demo' })
  );
  const instance = runtime();
  try {
    await instance.start('main.lua', root, undefined, true);
    const child = jest.mocked(spawn).mock.results.at(-1)!.value as {
      stdout: PassThrough;
      stderr: PassThrough;
    };
    child.stdout.write(
      'INFO: [QRCode] access_token=secret_should_drop mac_key=raw_mac_key\n' +
        '[lua] INFO: ACCEPTANCE_ACCOUNT_OK\n' +
        '[lua] INFO: debug access_token=leak_me_1234567890 Bearer abcdefghijklmnopqrstuvwx\n'
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    const lines = instance.logs.read(0, 50).logs.map((item) => item.text);
    expect(lines.some((line) => line.includes('secret_should_drop'))).toBe(false);
    expect(lines.some((line) => line.includes('raw_mac_key'))).toBe(false);
    expect(lines.some((line) => line.includes('ACCEPTANCE_ACCOUNT_OK'))).toBe(true);
    expect(lines.some((line) => line.includes('leak_me_1234567890'))).toBe(false);
    expect(lines.some((line) => line.includes('abcdefghijklmnopqrstuvwx'))).toBe(false);
    expect(lines.some((line) => line.includes('<redacted>'))).toBe(true);
  } finally {
    await instance.stop();
  }
});
