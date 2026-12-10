import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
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
});
