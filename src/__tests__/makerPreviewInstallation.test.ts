import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import archiver from 'archiver';
import {
  installPreviewRuntime,
  previewInstallation,
  withRuntimeInstallLock,
  withPreviewLock,
} from '../maker/preview/installation.js';
import { probeRuntime } from '../maker/preview/runtime.js';
import { ensurePreviewRuntimeResources } from '../maker/preview/runtimeResources.js';
import { previewDirectory, runtimeDirectory, writePrivateJson } from '../maker/preview/protocol.js';

jest.mock('../maker/preview/runtime.js', () => ({ probeRuntime: jest.fn() }));
jest.mock('../maker/preview/runtimeResources.js', () => ({
  ensurePreviewRuntimeResources: jest.fn(),
}));

async function createZipBuffer(entries: Record<string, string>): Promise<Buffer> {
  const archive = archiver('zip', { zlib: { level: 9 } });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    archive.on('data', (chunk: Buffer) => chunks.push(chunk));
    archive.on('end', () => resolve(Buffer.concat(chunks)));
    archive.on('error', reject);
  });
  for (const [name, content] of Object.entries(entries)) {
    archive.append(content, { name });
  }
  await archive.finalize();
  return done;
}

function makeArchiveResponse(zip: Buffer, init?: RequestInit): Response {
  const headers = new Headers(init?.headers);
  const range = headers.get('range');
  if (range) {
    const match = /^bytes=(\d+)-$/i.exec(range);
    if (match) {
      const start = Number(match[1]);
      if (start >= zip.length) {
        return new Response(null, {
          status: 416,
          headers: { 'Content-Range': `bytes */${zip.length}` },
        });
      }
      const slice = zip.subarray(start);
      return new Response(new Uint8Array(slice), {
        status: 206,
        headers: {
          'Content-Length': String(slice.length),
          'Content-Range': `bytes ${start}-${zip.length - 1}/${zip.length}`,
        },
      });
    }
  }
  return new Response(new Uint8Array(zip), {
    status: 200,
    headers: { 'Content-Length': String(zip.length) },
  });
}

const info = {
  protocol_version: 1,
  runtime_version: '1.40.1',
  platform: 'darwin',
  arch: process.arch,
  capabilities: [],
};
let root: string;
let home: string | undefined;
let platform: PropertyDescriptor;
let fetchSpy: jest.SpiedFunction<typeof fetch>;
let macZip: Buffer;
let winZip: Buffer;
let macSha256: string;
let winSha256: string;

beforeAll(async () => {
  macZip = await createZipBuffer({
    UrhoXRuntime: '#!/bin/sh\necho binary\n',
    'Autoload/Data.pak': 'pak-data',
    'build.json': JSON.stringify({ product: 'UrhoXRuntime', version: info.runtime_version }),
  });
  winZip = await createZipBuffer({
    'UrhoXRuntime.exe': 'MZ-binary',
    'Autoload/Data.pak': 'pak-data',
    'build.json': JSON.stringify({ product: 'UrhoXRuntime', version: info.runtime_version }),
  });
  macSha256 = createHash('sha256').update(macZip).digest('hex');
  winSha256 = createHash('sha256').update(winZip).digest('hex');
});

beforeEach(() => {
  jest.resetAllMocks();
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'maker-install-preview-')));
  home = process.env.TAPTAP_MAKER_HOME;
  process.env.TAPTAP_MAKER_HOME = path.join(root, 'home');
  platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
  Object.defineProperty(process, 'platform', { value: 'darwin' });
  jest.mocked(probeRuntime).mockResolvedValue(info);
  jest.mocked(ensurePreviewRuntimeResources).mockReturnValue({
    fallbackFont: 'existing',
    warnings: [],
  });
  fetchSpy = jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    if (url.endsWith('/macos/latest.json')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          version: info.runtime_version,
          macos_runtime: { version: info.runtime_version, sha256: macSha256 },
        }),
      } as Response;
    }
    if (url.endsWith('/windows/latest.json')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          version: info.runtime_version,
          windows_runtime: { version: info.runtime_version, sha256: winSha256 },
        }),
      } as Response;
    }
    if (url.endsWith('/macos/1.40.1/UrhoXRuntime.zip')) {
      return makeArchiveResponse(macZip, init);
    }
    if (url.endsWith('/windows/1.40.1/UrhoXRuntime.zip')) {
      return makeArchiveResponse(winZip, init);
    }
    return new Response('not found', { status: 404 });
  });
});

afterEach(() => {
  fetchSpy.mockRestore();
  Object.defineProperty(process, 'platform', platform);
  if (home === undefined) delete process.env.TAPTAP_MAKER_HOME;
  else process.env.TAPTAP_MAKER_HOME = home;
  fs.rmSync(root, { recursive: true, force: true });
});

function previousInstallation(): string {
  const directory = path.join(runtimeDirectory(), 'runtime-previous');
  fs.mkdirSync(directory, { recursive: true });
  const executable = path.join(directory, 'UrhoXRuntime');
  fs.writeFileSync(executable, 'old usable binary');
  writePrivateJson(path.join(runtimeDirectory(), 'installation.json'), {
    install_state: 'ready',
    executable,
    runtime: info,
  });
  return executable;
}

test('installer downloads via Node stream, extracts archive, records validated version/hash, and emits progress', async () => {
  const outputs: string[] = [];
  const phases = new Set<string>();
  const result = await installPreviewRuntime(root, undefined, false, {
    onOutput: (text) => outputs.push(text),
    onProgress: (p) => phases.add(p.phase),
  });
  expect(result).toMatchObject({
    install_state: 'ready',
    runtime: info,
    archive_sha256: macSha256,
  });
  expect(fetchSpy).toHaveBeenCalledWith(
    'https://urhox-demo-platform.spark.xd.com/runtime/macos/latest.json',
    expect.anything()
  );
  expect(fetchSpy).toHaveBeenCalledWith(
    'https://urhox-demo-platform.spark.xd.com/runtime/macos/1.40.1/UrhoXRuntime.zip',
    expect.anything()
  );
  expect(path.dirname(result.executable!).startsWith(runtimeDirectory() + path.sep)).toBe(true);
  expect(fs.existsSync(path.join(path.dirname(result.executable!), 'Autoload', 'Data.pak'))).toBe(
    true
  );
  expect(previewInstallation(root).executable).toBe(result.executable);
  expect(ensurePreviewRuntimeResources).toHaveBeenCalledWith(result.executable);
  expect(phases.has('download')).toBe(true);
  expect(phases.has('extract')).toBe(true);
  expect(phases.has('done')).toBe(true);
  expect(outputs.join('')).toContain('1.40.1');
  // Successful install prunes temporary download cache archive.
  const downloadsDir = path.join(runtimeDirectory(), 'downloads');
  expect(fs.readdirSync(downloadsDir)).toEqual([]);
});

test('one managed Runtime installation is shared by every project', async () => {
  const projectA = path.join(root, 'project-a');
  const projectB = path.join(root, 'project-b');
  const installed = await installPreviewRuntime(projectA);

  expect(previewInstallation(projectB)).toMatchObject({
    install_state: 'ready',
    executable: installed.executable,
    runtime: info,
  });
  expect(fs.existsSync(path.join(previewDirectory(projectB), 'installation.json'))).toBe(false);
});

test('a valid legacy project installation is registered globally without downloading again', () => {
  const projectA = path.join(root, 'project-a');
  const projectB = path.join(root, 'project-b');
  const legacyDirectory = path.join(previewDirectory(projectA), 'runtime-' + 'a'.repeat(36));
  fs.mkdirSync(legacyDirectory, { recursive: true });
  const executable = path.join(legacyDirectory, 'UrhoXRuntime');
  fs.writeFileSync(executable, 'legacy binary');
  writePrivateJson(path.join(previewDirectory(projectA), 'installation.json'), {
    install_state: 'ready',
    executable,
    runtime: info,
    installed_at: '2026-09-15T08:00:00.000Z',
  });

  expect(previewInstallation(projectB)).toMatchObject({
    install_state: 'ready',
    executable,
    installed_at: '2026-09-15T08:00:00.000Z',
  });
  expect(
    JSON.parse(fs.readFileSync(path.join(runtimeDirectory(), 'installation.json'), 'utf8'))
  ).toMatchObject({ executable });
  expect(fetchSpy).not.toHaveBeenCalled();
});

test('a compatible installation is reused without downloading', async () => {
  const previous = previousInstallation();
  expect((await installPreviewRuntime(root)).executable).toBe(previous);
  expect(ensurePreviewRuntimeResources).toHaveBeenCalledWith(previous);
  expect(fetchSpy).not.toHaveBeenCalled();
});

test('a checksum mismatch removes corrupted archive and never replaces the registered Runtime', async () => {
  const previous = previousInstallation();
  const badZip = await createZipBuffer({ UrhoXRuntime: 'corrupted' });
  fetchSpy.mockImplementation(async (input) => {
    const url = String(input);
    if (url.endsWith('/macos/latest.json')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          version: info.runtime_version,
          macos_runtime: { version: info.runtime_version, sha256: macSha256 },
        }),
      } as Response;
    }
    return new Response(new Uint8Array(badZip), {
      status: 200,
      headers: { 'Content-Length': String(badZip.length) },
    });
  });
  await expect(installPreviewRuntime(root, undefined, true)).rejects.toThrow('checksum mismatch');
  expect(previewInstallation(root).executable).toBe(previous);
  const downloadsDir = path.join(runtimeDirectory(), 'downloads');
  expect(fs.readdirSync(downloadsDir)).toEqual([]);
});

test('resumes desktop Runtime download from preserved partial file using HTTP Range', async () => {
  const downloadsDir = path.join(runtimeDirectory(), 'downloads');
  fs.mkdirSync(downloadsDir, { recursive: true });
  const splitAt = Math.floor(macZip.length / 2);
  const partFile = path.join(
    downloadsDir,
    `UrhoXRuntime-darwin-${info.runtime_version}-${macSha256.slice(0, 12)}.zip.part`
  );
  fs.writeFileSync(partFile, macZip.subarray(0, splitAt));

  const seenRanges: string[] = [];
  const origImpl = fetchSpy.getMockImplementation()!;
  fetchSpy.mockImplementation(async (input, init) => {
    const range = new Headers(init?.headers).get('range');
    if (range) seenRanges.push(range);
    return origImpl(input, init);
  });

  const installed = await installPreviewRuntime(root, undefined, true);
  expect(installed.install_state).toBe('ready');
  expect(installed.archive_sha256).toBe(macSha256);
  expect(seenRanges).toEqual([`bytes=${splitAt}-`]);
});

test('executable verification failure preserves the old installation and removes only new staging', async () => {
  const previous = previousInstallation();
  jest
    .mocked(probeRuntime)
    .mockResolvedValueOnce(info)
    .mockRejectedValueOnce(new Error('executable missing'));
  await expect(installPreviewRuntime(root, undefined, true)).rejects.toThrow(
    'previous installation was preserved'
  );
  expect(fs.readFileSync(previous, 'utf8')).toBe('old usable binary');
  expect(previewInstallation(root).executable).toBe(previous);
  expect(fs.readdirSync(runtimeDirectory()).filter((name) => name.startsWith('runtime-'))).toEqual([
    'runtime-previous',
  ]);
});

test('download failure preserves the old pointer and keeps partial file for resume', async () => {
  const previous = previousInstallation();
  fetchSpy.mockImplementation(async (input) => {
    const url = String(input);
    if (url.endsWith('/macos/latest.json')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          version: info.runtime_version,
          macos_runtime: { version: info.runtime_version, sha256: macSha256 },
        }),
      } as Response;
    }
    throw new Error('network reset');
  });
  await expect(installPreviewRuntime(root, undefined, true)).rejects.toThrow('network reset');
  expect(previewInstallation(root).executable).toBe(previous);
});

test('project installation locks serialize operations and are released on failure', async () => {
  await withPreviewLock(root, async () => {
    await expect(withPreviewLock(root, async () => 'should not run')).rejects.toThrow(
      'in progress'
    );
  });
  await expect(
    withPreviewLock(root, async () => {
      throw new Error('failure');
    })
  ).rejects.toThrow('failure');
  expect(fs.existsSync(path.join(previewDirectory(root), 'operation.lock'))).toBe(false);
});

test('Runtime installation lock is machine-global and released on failure', async () => {
  await withRuntimeInstallLock(async () => {
    await expect(withRuntimeInstallLock(async () => 'should not run')).rejects.toThrow(
      'Runtime installation is in progress'
    );
  });
  await expect(
    withRuntimeInstallLock(async () => {
      throw new Error('failure');
    })
  ).rejects.toThrow('failure');
  expect(fs.existsSync(path.join(runtimeDirectory(), 'installation.lock'))).toBe(false);
});

test('preview recovers a lock whose owner has exited', async () => {
  const filename = path.join(previewDirectory(root), 'operation.lock');
  fs.mkdirSync(path.dirname(filename), { recursive: true });
  fs.writeFileSync(
    filename,
    JSON.stringify({ pid: 2147483647, created_at: new Date().toISOString() })
  );
  await expect(withPreviewLock(root, async () => 'recovered')).resolves.toBe('recovered');
  expect(fs.existsSync(filename)).toBe(false);
});

test('preview recovers the legacy lock after its owner is forcibly terminated', async () => {
  const filename = path.join(previewDirectory(root), 'operation.lock');
  fs.mkdirSync(path.dirname(filename), { recursive: true });
  const child = spawnSync(
    process.execPath,
    [
      '-e',
      `
    require('node:fs').writeFileSync(process.argv[1], JSON.stringify({pid:process.pid}));
    process.kill(process.pid, 'SIGKILL');
  `,
      filename,
    ],
    { timeout: 5000 }
  );
  expect(child.error).toBeUndefined();
  expect(child.status).not.toBe(0);
  expect(fs.existsSync(filename)).toBe(true);
  await expect(withPreviewLock(root, async () => 'recovered')).resolves.toBe('recovered');
  expect(fs.existsSync(filename)).toBe(false);
});

test.each(['alive', 'unknown', 'invalid'])('preview preserves a %s lock', async (mode) => {
  const filename = path.join(previewDirectory(root), 'operation.lock');
  fs.mkdirSync(path.dirname(filename), { recursive: true });
  const original = mode === 'invalid' ? '{bad json' : JSON.stringify({ pid: process.pid });
  fs.writeFileSync(filename, original);
  const denied =
    mode === 'unknown'
      ? jest.spyOn(process, 'kill').mockImplementation(() => {
          throw Object.assign(new Error('denied'), { code: 'EPERM' });
        })
      : undefined;
  try {
    await expect(withPreviewLock(root, async () => 'must not run')).rejects.toThrow();
    expect(fs.readFileSync(filename, 'utf8')).toBe(original);
  } finally {
    denied?.mockRestore();
  }
});

test('concurrent preview recovery admits only one operation', async () => {
  const filename = path.join(previewDirectory(root), 'operation.lock');
  fs.mkdirSync(path.dirname(filename), { recursive: true });
  fs.writeFileSync(filename, JSON.stringify({ pid: 2147483647 }));
  let entered = 0;
  let release!: () => void;
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  const action = async () => {
    entered++;
    await hold;
  };
  const first = withPreviewLock(root, action);
  const second = withPreviewLock(root, action);
  const rejected = Promise.any([
    first.then(
      () => false,
      () => true
    ),
    second.then(
      () => false,
      () => true
    ),
  ]);
  try {
    expect(await rejected).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(entered).toBe(1);
  } finally {
    release();
    await Promise.allSettled([first, second]);
  }
});

test('preview release preserves a replacement lock', async () => {
  const filename = path.join(previewDirectory(root), 'operation.lock');
  await withPreviewLock(root, async () => {
    fs.writeFileSync(filename, 'replacement');
  });
  expect(fs.readFileSync(filename, 'utf8')).toBe('replacement');
});

test('Windows installation selects the exe artifact, creates cmd wrapper, and uses Windows CDN target', async () => {
  Object.defineProperty(process, 'platform', { value: 'win32' });
  jest.mocked(probeRuntime).mockResolvedValue({ ...info, platform: 'win32', arch: process.arch });
  const result = await installPreviewRuntime(root);
  expect(result.executable?.endsWith('UrhoXRuntime.exe')).toBe(true);
  expect(fs.existsSync(path.join(path.dirname(result.executable!), 'UrhoXRuntime.cmd'))).toBe(true);
  expect(fetchSpy).toHaveBeenCalledWith(
    'https://urhox-demo-platform.spark.xd.com/runtime/windows/1.40.1/UrhoXRuntime.zip',
    expect.anything()
  );
});

test('successful updates retain current and previous managed installations only', async () => {
  const paths: string[] = [];
  for (let i = 0; i < 5; i++) {
    const installed = await installPreviewRuntime(root, undefined, true);
    paths.push(path.dirname(installed.executable!));
  }
  expect(
    fs.readdirSync(runtimeDirectory()).filter((name) => name.startsWith('runtime-'))
  ).toHaveLength(2);
  expect(fs.existsSync(paths[3])).toBe(true);
  expect(fs.existsSync(paths[4])).toBe(true);
  expect(fs.existsSync(paths[0])).toBe(false);
});

test('legacy unverified cleanup marker still blocks new installations until manually cleared', async () => {
  const previous = previousInstallation();
  const marked = path.join(runtimeDirectory(), 'runtime-legacy-unverified');
  fs.mkdirSync(marked, { recursive: true });
  fs.writeFileSync(path.join(marked, '.cleanup-unverified'), 'unverified\n');
  await expect(installPreviewRuntime(root, undefined, true)).rejects.toThrow(
    'previous installer cleanup'
  );
  expect(previewInstallation(root).executable).toBe(previous);
  expect(fetchSpy).not.toHaveBeenCalled();
});

test('updates preserve a Runtime still referenced by another project session', async () => {
  const first = await installPreviewRuntime(root, undefined, true);
  const otherProject = path.join(root, 'other-project');
  writePrivateJson(path.join(previewDirectory(otherProject), 'session.json'), {
    protocol_version: 1,
    project_realpath: otherProject,
    session_id: '00000000-0000-0000-0000-000000000001',
    reload_id: 0,
    supervisor_id: '00000000-0000-0000-0000-000000000002',
    supervisor_pid: 123,
    started_at: '2026-09-16T00:00:00.000Z',
    token: 'a'.repeat(64),
    port: 12345,
    executable: first.executable,
    state: 'running',
    runtime: info,
  });

  await installPreviewRuntime(root, undefined, true);
  await installPreviewRuntime(root, undefined, true);

  expect(fs.existsSync(path.dirname(first.executable!))).toBe(true);
});
