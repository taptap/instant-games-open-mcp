import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import {
  WEB_RUNTIME_DATA_FS_PATH,
  WEB_RUNTIME_ENGINE_CDN,
  webRuntimeInstallation,
} from '../../preview/webRuntime.js';
import { fetchCachedWasmCdnBytes, getWasmCdnCacheRoot, serveWasmCdnProxy } from '../cdnProxy.js';

const CACHE_LIMIT_ENV = 'TAPTAP_MAKER_URHOX_WASM_CACHE_MAX_BYTES';
const BODY = Buffer.alloc(1024, 42);

describe('UrhoX WASM CDN disk cache', () => {
  let workspace: string;
  let root: string;
  let oldHome: string | undefined;
  let oldLimit: string | undefined;

  beforeEach(async () => {
    workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'urhox-wasm-cdn-'));
    oldHome = process.env.TAPTAP_MAKER_HOME;
    oldLimit = process.env[CACHE_LIMIT_ENV];
    process.env.TAPTAP_MAKER_HOME = path.join(workspace, 'maker');
    process.env[CACHE_LIMIT_ENV] = '2048';
    root = getWasmCdnCacheRoot();
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    if (oldHome === undefined) delete process.env.TAPTAP_MAKER_HOME;
    else process.env.TAPTAP_MAKER_HOME = oldHome;
    if (oldLimit === undefined) delete process.env[CACHE_LIMIT_ENV];
    else process.env[CACHE_LIMIT_ENV] = oldLimit;
    await fs.rm(workspace, { recursive: true, force: true });
  });

  async function seed(relPath: string, body: Buffer, mtime: Date): Promise<string> {
    const file = path.join(root, relPath);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, body);
    await fs.utimes(file, mtime, mtime);
    return file;
  }

  it('evicts the oldest assets, keeps the newest usable and skips temp files and junctions', async () => {
    const upstream = jest.spyOn(global, 'fetch').mockImplementation(async () => new Response(BODY));
    const old = new Date('2000-01-01');
    const oldest = await seed('old/subdir/asset.wasm', BODY, old);
    const older = await seed('older.wasm', BODY, new Date('2001-01-01'));
    const recent = await seed('retained.wasm', BODY, new Date());
    const pending = await seed('still-writing.tmp', BODY, old);
    const external = path.join(workspace, 'external');
    await fs.mkdir(external);
    const externalFile = path.join(external, 'asset.wasm');
    await fs.writeFile(externalFile, 'outside cache');
    await fs.utimes(externalFile, old, old);
    await fs.symlink(external, path.join(root, 'linked'), 'junction');

    expect(await fetchCachedWasmCdnBytes('linked/asset.wasm')).toMatchObject({
      bytes: BODY,
      cacheHit: false,
    });
    expect(await fetchCachedWasmCdnBytes('new/asset.wasm')).toMatchObject({
      bytes: BODY,
      cacheHit: false,
    });
    const expected = ['linked', 'new', 'retained.wasm', 'still-writing.tmp'];
    let files: string[] = [];
    for (let attempt = 0; attempt < 100; attempt += 1) {
      files = (await fs.readdir(root)).sort();
      if (files.join() === expected.join()) break;
      await delay(10);
    }
    expect(files).toEqual(expected);
    await expect(fs.stat(oldest)).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(fs.stat(older)).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(fs.readFile(recent)).resolves.toEqual(BODY);
    await expect(fs.readFile(pending)).resolves.toEqual(BODY);
    await expect(fs.readFile(externalFile, 'utf8')).resolves.toBe('outside cache');
    expect(await fetchCachedWasmCdnBytes('new/asset.wasm')).toMatchObject({
      bytes: BODY,
      cacheHit: true,
    });
    expect(upstream).toHaveBeenCalledTimes(2);
  });

  it('serves entries larger than the cache cap without persisting them', async () => {
    jest.spyOn(global, 'fetch').mockImplementation(async () => new Response(BODY));
    process.env[CACHE_LIMIT_ENV] = '512';
    expect(await fetchCachedWasmCdnBytes('oversize.wasm')).toMatchObject({
      bytes: BODY,
      cacheHit: false,
    });
    await expect(fs.stat(root)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('serves a stale dynamic entry when the CDN is unavailable', async () => {
    await seed('welcome/latest.json', BODY, new Date('2000-01-01'));
    jest.spyOn(global, 'fetch').mockRejectedValue(new Error('offline'));
    expect(await fetchCachedWasmCdnBytes('welcome/latest.json')).toMatchObject({
      bytes: BODY,
      cacheHit: false,
    });
  });

  it('serves GET and HEAD without a CORS grant and with a same-origin resource policy', async () => {
    await seed('engine/index.wasm', BODY, new Date());
    const server = http.createServer((request, response) => {
      void serveWasmCdnProxy(request, response, 'engine/index.wasm');
    });
    try {
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('Expected TCP server');
      for (const method of ['GET', 'HEAD']) {
        const response = await fetch('http://127.0.0.1:' + address.port, { method });
        expect(response.status).toBe(200);
        expect(response.headers.has('access-control-allow-origin')).toBe(false);
        expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin');
        expect(response.headers.get('content-type')).toBe('application/wasm');
        expect(response.headers.get('x-maker-wasm-cache')).toBe('hit');
        expect(response.headers.get('x-maker-wasm-source')).toBe('proxy-cache');
        expect(Buffer.from(await response.arrayBuffer())).toEqual(
          method === 'GET' ? BODY : Buffer.alloc(0)
        );
      }
    } finally {
      server.closeIdleConnections();
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve()))
      );
    }
  });

  it('keeps the upstream HTTP status and omits internal exceptions from proxy responses', async () => {
    const localFetch = global.fetch;
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockRejectedValueOnce(new Error('internal path: ' + workspace));
    const server = http.createServer((request, response) => {
      void serveWasmCdnProxy(request, response, 'engine/missing.wasm');
    });
    try {
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('Expected TCP server');
      for (const error of [
        'Upstream CDN HTTP 503 for engine/missing.wasm',
        'WASM CDN 资源读取失败，请检查网络后重试。',
      ]) {
        const response = await localFetch('http://127.0.0.1:' + address.port);
        expect(response.status).toBe(502);
        expect(await response.json()).toEqual({ ok: false, error });
      }
    } finally {
      server.closeIdleConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  async function seedSharedWebRuntime(options: {
    version: string;
    clientHash: string;
    indexJs: string;
    wasmBytes: Buffer;
    dataBytes?: Buffer;
    dataSize?: number;
  }): Promise<{
    installDir: string;
    wasmAsset: string;
    dataAsset: string;
    stableJson: string;
    manifestJson: string;
  }> {
    const makerHome = process.env.TAPTAP_MAKER_HOME!;
    const runtimeRoot = path.join(makerHome, 'web-runtime');
    const installDir = path.join(runtimeRoot, `runtime-${options.version}-${options.clientHash}`);
    const shellFiles: Record<string, string | Buffer> = {
      'remote-src-index.html': '<!doctype html><html><body>player</body></html>',
      'src/index.min.js': options.indexJs,
      'src/Logo.png': Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1]),
      'src/LogoLarge.png': Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 2]),
      'libs/qrcode.min.js': 'window.QRCode = function () {};',
    };
    for (const [rel, content] of Object.entries(shellFiles)) {
      const target = path.join(installDir, 'shell', rel);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, content);
    }
    const wasmFile = {
      uuid: '11111111-1111-4111-8111-111111111111',
      ext: '.wasm',
      hash: 'aaaa1111',
      size: options.wasmBytes.length,
      fs_path: 'UrhoXRuntime.wasm',
    };
    const dataBytes = options.dataBytes;
    const dataFile = {
      uuid: '22222222-2222-4222-8222-222222222222',
      ext: '.data',
      hash: 'bbbb2222',
      size: options.dataSize ?? dataBytes?.length ?? 64,
      fs_path: WEB_RUNTIME_DATA_FS_PATH,
    };
    const wasmAsset = `${wasmFile.uuid}-${wasmFile.hash}${wasmFile.ext}`;
    const dataAsset = `${dataFile.uuid}-${dataFile.hash}${dataFile.ext}`;
    const stableJson = JSON.stringify({
      version: options.version,
      client: options.clientHash,
    });
    const manifestJson = JSON.stringify({
      format: 1,
      target: 'client',
      project_id: 'engine',
      version: options.version,
      files: [wasmFile, dataFile],
    });
    const stablePath = path.join(installDir, 'engine', 'stable.json');
    const manifestPath = path.join(
      installDir,
      'engine',
      options.version,
      `manifest-${options.clientHash}.json`
    );
    await fs.mkdir(path.dirname(manifestPath), { recursive: true });
    await fs.writeFile(stablePath, stableJson);
    await fs.writeFile(manifestPath, manifestJson);
    const assetsDir = path.join(installDir, 'engine', 'assets');
    await fs.mkdir(assetsDir, { recursive: true });
    await fs.writeFile(path.join(assetsDir, wasmAsset), options.wasmBytes);
    if (dataBytes) {
      await fs.writeFile(path.join(assetsDir, dataAsset), dataBytes);
    }
    await fs.writeFile(
      path.join(runtimeRoot, 'installation.json'),
      JSON.stringify({
        install_state: 'ready',
        directory: installDir,
        version: options.version,
        client_hash: options.clientHash,
        data_cached: Boolean(dataBytes),
      })
    );
    return { installDir, wasmAsset, dataAsset, stableJson, manifestJson };
  }

  it('reuses installed shared web-runtime shell and engine assets without network or duplicate cache', async () => {
    const wasmBytes = Buffer.from('shared-wasm-v1');
    const indexJs = 'console.log("shared-shell-v1");';
    const seeded = await seedSharedWebRuntime({
      version: '1.2.3',
      clientHash: 'abcdef12',
      indexJs,
      wasmBytes,
    });
    const upstream = jest.spyOn(global, 'fetch').mockImplementation(async () => {
      throw new Error('upstream fetch should not be called');
    });

    expect(await fetchCachedWasmCdnBytes('web/src/index.min.js')).toMatchObject({
      bytes: Buffer.from(indexJs),
      contentType: 'application/javascript; charset=utf-8',
      cacheHit: true,
      source: 'shared-web-runtime',
    });
    expect(await fetchCachedWasmCdnBytes('engine/stable.json')).toMatchObject({
      bytes: Buffer.from(seeded.stableJson),
      cacheHit: true,
      source: 'shared-web-runtime',
    });
    expect(await fetchCachedWasmCdnBytes('engine/1.2.3/manifest-abcdef12.json')).toMatchObject({
      bytes: Buffer.from(seeded.manifestJson),
      cacheHit: true,
      source: 'shared-web-runtime',
    });
    expect(await fetchCachedWasmCdnBytes(`engine/assets/${seeded.wasmAsset}`)).toMatchObject({
      bytes: wasmBytes,
      contentType: 'application/wasm',
      cacheHit: true,
      source: 'shared-web-runtime',
    });
    expect(upstream).not.toHaveBeenCalled();
    await expect(fs.stat(root)).rejects.toMatchObject({ code: 'ENOENT' });
    upstream.mockRestore();

    const server = http.createServer((request, response) => {
      void serveWasmCdnProxy(request, response, `engine/assets/${seeded.wasmAsset}`);
    });
    try {
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('Expected TCP server');
      const response = await fetch('http://127.0.0.1:' + address.port);
      expect(response.status).toBe(200);
      expect(response.headers.get('x-maker-wasm-cache')).toBe('hit');
      expect(response.headers.get('x-maker-wasm-source')).toBe('shared-web-runtime');
      expect(Buffer.from(await response.arrayBuffer())).toEqual(wasmBytes);
    } finally {
      server.closeIdleConnections();
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve()))
      );
    }
  });

  it('populates lazy UrhoXRuntime.data into shared web-runtime once and reuses it on subsequent reads', async () => {
    const lazyData = Buffer.alloc(128, 7);
    const seeded = await seedSharedWebRuntime({
      version: '1.2.3',
      clientHash: 'abcdef12',
      indexJs: 'console.log("shell");',
      wasmBytes: Buffer.from('wasm-bin'),
      dataSize: lazyData.length,
    });
    const upstream = jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      expect(String(input)).toBe(`${WEB_RUNTIME_ENGINE_CDN}/assets/${seeded.dataAsset}`);
      return new Response(lazyData, { status: 200 });
    });

    expect(webRuntimeInstallation().data_cached).toBe(false);
    expect(await fetchCachedWasmCdnBytes(`engine/assets/${seeded.dataAsset}`)).toMatchObject({
      bytes: lazyData,
      cacheHit: false,
      source: 'shared-web-runtime',
    });
    expect(upstream).toHaveBeenCalledTimes(1);
    expect(webRuntimeInstallation().data_cached).toBe(true);
    await expect(fs.stat(root)).rejects.toMatchObject({ code: 'ENOENT' });

    expect(await fetchCachedWasmCdnBytes(`engine/assets/${seeded.dataAsset}`)).toMatchObject({
      bytes: lazyData,
      cacheHit: true,
      source: 'shared-web-runtime',
    });
    expect(upstream).toHaveBeenCalledTimes(1);
  });

  it('falls back to proxy cache for non-shared assets, broken shared runtime, and switches on upgrade', async () => {
    const seededV1 = await seedSharedWebRuntime({
      version: '1.2.3',
      clientHash: 'abcdef12',
      indexJs: 'console.log("v1");',
      wasmBytes: Buffer.from('wasm-v1'),
    });
    const muxerBody = Buffer.from('export const muxer = 1;');
    const upstream = jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      if (String(input).endsWith('/web/libs/mp4-muxer.mjs')) {
        return new Response(muxerBody, { status: 200 });
      }
      return new Response(BODY, { status: 200 });
    });

    expect(await fetchCachedWasmCdnBytes('web/libs/mp4-muxer.mjs')).toMatchObject({
      bytes: muxerBody,
      cacheHit: false,
      source: 'proxy-cache',
    });
    expect(await fetchCachedWasmCdnBytes('engine/9.9.9/manifest-deadbeef.json')).toMatchObject({
      bytes: BODY,
      cacheHit: false,
      source: 'proxy-cache',
    });

    // Upgrading shared web-runtime immediately switches served engine/stable.json without cache eviction.
    const seededV2 = await seedSharedWebRuntime({
      version: '1.2.4',
      clientHash: 'fedcba98',
      indexJs: 'console.log("v2");',
      wasmBytes: Buffer.from('wasm-v2'),
    });
    expect(await fetchCachedWasmCdnBytes('engine/stable.json')).toMatchObject({
      bytes: Buffer.from(seededV2.stableJson),
      cacheHit: true,
      source: 'shared-web-runtime',
    });

    const wasmPath = path.join(seededV2.installDir, 'engine', 'assets', seededV2.wasmAsset);
    await fs.writeFile(wasmPath, Buffer.from('truncated'));
    const beforeCorruptFallback = upstream.mock.calls.length;
    expect(await fetchCachedWasmCdnBytes('engine/assets/' + seededV2.wasmAsset)).toMatchObject({
      bytes: BODY,
      cacheHit: false,
      source: 'proxy-cache',
    });
    expect(upstream.mock.calls.length).toBe(beforeCorruptFallback + 1);

    // If the active shared runtime is corrupted, transparently fall back to proxy cache.
    await fs.rm(wasmPath);
    await fs.rm(path.join(seededV1.installDir, 'engine', 'assets', seededV1.wasmAsset));
    const beforeCalls = upstream.mock.calls.length;
    expect(await fetchCachedWasmCdnBytes('web/src/index.min.js')).toMatchObject({
      bytes: BODY,
      cacheHit: false,
      source: 'proxy-cache',
    });
    expect(upstream.mock.calls.length).toBe(beforeCalls + 1);
  });

  it('resolves symlinked ancestor paths when TAPTAP_MAKER_HOME does not exist yet', async () => {
    const realBase = path.join(workspace, 'real-base');
    await fs.mkdir(realBase, { recursive: true });
    const linkParent = path.join(workspace, 'symlink-parent');
    await fs.symlink(realBase, linkParent, process.platform === 'win32' ? 'junction' : 'dir');
    const uncreatedHome = path.join(linkParent, 'brand-new-home', 'nested');
    process.env.TAPTAP_MAKER_HOME = uncreatedHome;

    const upstream = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response(BODY, { status: 200 }));

    const first = await fetchCachedWasmCdnBytes('engine/1.0.0/assets/cold.wasm');
    expect(first).toMatchObject({ bytes: BODY, cacheHit: false, source: 'proxy-cache' });

    const second = await fetchCachedWasmCdnBytes('engine/1.0.0/assets/cold.wasm');
    expect(second).toMatchObject({ bytes: BODY, cacheHit: true, source: 'proxy-cache' });
    expect(upstream).toHaveBeenCalledTimes(1);
  });
});
