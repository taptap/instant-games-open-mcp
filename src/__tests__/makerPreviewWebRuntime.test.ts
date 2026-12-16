import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {
  WEB_RUNTIME_ENGINE_CDN,
  WEB_RUNTIME_SHELL_CDN,
  downloadToFile,
  ensureWebRuntimeDataAsset,
  installWebRuntime,
  loadLocalWebRuntimeBundle,
  rewriteEngineManifestForLocalWebRuntime,
  rewriteWebPlayerHtmlForLocalShell,
  rewriteWebPlayerIndexJsForLocalShell,
  webRuntimeInstallation,
  webRuntimeUpdateVersion,
  type WebRuntimeInstallation,
  type WebRuntimeRelease,
} from '../maker/preview/webRuntime.js';
import { startPreviewAssetServer } from '../maker/preview/assets.js';
import { previewStatus } from '../maker/preview/session.js';
import { executePreviewOperation } from '../maker/cli/preview.js';
import { PreviewOwner } from '../maker/preview/owner.js';
import { webRuntimeDirectory } from '../maker/preview/protocol.js';
import { fetchCachedWasmCdnBytes, getWasmCdnCacheRoot } from '../maker/urhoxWasm/cdnProxy.js';

function createTempProject(prefix: string): { home: string; project: string; cleanup: () => void } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const home = path.join(root, 'home');
  const project = path.join(root, 'game');
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(path.join(project, '.maker-mcp'), { recursive: true });
  fs.mkdirSync(path.join(project, '.project'), { recursive: true });
  fs.mkdirSync(path.join(project, 'scripts'), { recursive: true });
  fs.writeFileSync(
    path.join(project, '.maker-mcp', 'config.json'),
    JSON.stringify({ project_id: 'p_demo123' })
  );
  fs.writeFileSync(
    path.join(project, '.project', 'project.json'),
    JSON.stringify({ project_id: 'p_demo123', version: '1.0.0', entry: 'main.lua' })
  );
  fs.writeFileSync(
    path.join(project, '.project', 'resources.json'),
    JSON.stringify({ groups: { default: ['**'] }, preload_groups: [] })
  );
  fs.writeFileSync(
    path.join(project, '.project', 'settings.json'),
    JSON.stringify({
      sources: { engine: { tag: 'stable' } },
      build: { asset_dirs: ['../scripts'] },
    })
  );
  fs.writeFileSync(path.join(project, 'scripts', 'main.lua'), 'print("hello")\n');
  return {
    home,
    project: fs.realpathSync(project),
    cleanup: () => fs.rmSync(root, { recursive: true, force: true }),
  };
}

function makeMockFetch(options: {
  version: string;
  clientHash: string;
  shellEtag?: string;
  indexEtag?: string;
  dataContent?: Buffer;
  failAsset?: string;
  onDataFetch?: () => void;
}) {
  const coreJs = Buffer.from('console.log("wasm-js-' + options.version + '");');
  const coreWasm = Buffer.from('WASM-' + options.version + '-' + options.clientHash);
  const coreStJs = Buffer.from('console.log("st-js");');
  const coreStWasm = Buffer.from('ST-WASM-' + options.version);
  const versionJson = Buffer.from(JSON.stringify({ version: options.version }));
  const dataBuf = options.dataContent ?? Buffer.from('LAZY-DATA-PAYLOAD-1234567890');

  const wasmHash = 'h2' + options.clientHash.slice(0, 4);
  const wasmFileName = `U2-${wasmHash}.wasm`;
  const files = [
    { uuid: 'U1', ext: '.js', hash: 'h1', size: coreJs.length, fs_path: 'UrhoXRuntime.js' },
    {
      uuid: 'U2',
      ext: '.wasm',
      hash: wasmHash,
      size: coreWasm.length,
      fs_path: 'UrhoXRuntime.wasm',
    },
    { uuid: 'U3', ext: '.js', hash: 'h3', size: coreStJs.length, fs_path: 'UrhoXRuntimeST.js' },
    {
      uuid: 'U4',
      ext: '.wasm',
      hash: 'h4',
      size: coreStWasm.length,
      fs_path: 'UrhoXRuntimeST.wasm',
    },
    { uuid: 'U5', ext: '.json', hash: 'h5', size: versionJson.length, fs_path: 'version.json' },
    { uuid: 'U6', ext: '.data', hash: 'h6', size: dataBuf.length, fs_path: 'UrhoXRuntime.data' },
  ];

  const assetPayloads = new Map<string, Buffer>([
    ['U1-h1.js', coreJs],
    [wasmFileName, coreWasm],
    ['U3-h3.js', coreStJs],
    ['U4-h4.wasm', coreStWasm],
    ['U5-h5.json', versionJson],
    ['U6-h6.data', dataBuf],
  ]);

  const shellPayloads = new Map<string, { body: Buffer; etag?: string }>([
    [
      'remote-src-index.html',
      {
        body: Buffer.from(
          `<!doctype html><html><head></head><body>` +
            `<img src="${WEB_RUNTIME_SHELL_CDN}/src/LogoLarge.png">` +
            `<img src="${WEB_RUNTIME_SHELL_CDN}/src/Logo.png">` +
            `<script src="${WEB_RUNTIME_SHELL_CDN}/src/index.min.js"></script>` +
            `</body></html>`
        ),
        etag: options.shellEtag ?? '"etag-html-1"',
      },
    ],
    [
      'src/index.min.js',
      {
        body: Buffer.from(`const s = cdnOrigin+'/src/web/libs/qrcode.min.js'; console.log(s);`),
        etag: options.indexEtag ?? '"etag-js-1"',
      },
    ],
    ['src/Logo.png', { body: Buffer.from('PNG1') }],
    ['src/LogoLarge.png', { body: Buffer.from('PNG2') }],
    ['libs/qrcode.min.js', { body: Buffer.from('window.QRCode={};') }],
  ]);

  const stableBody = JSON.stringify({
    format: 1,
    version: options.version,
    build: 1,
    client: options.clientHash,
  });
  const manifestBody = JSON.stringify({
    format: 1,
    target: 'client',
    project_id: 'engine',
    version: options.version,
    files,
  });

  return jest.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = init?.method ?? 'GET';
    if (url === `${WEB_RUNTIME_ENGINE_CDN}/stable.json`) {
      return new Response(stableBody, { status: 200 });
    }
    if (
      url === `${WEB_RUNTIME_ENGINE_CDN}/${options.version}/manifest-${options.clientHash}.json`
    ) {
      return new Response(manifestBody, { status: 200 });
    }
    if (url.startsWith(`${WEB_RUNTIME_ENGINE_CDN}/assets/`)) {
      const name = url.slice(`${WEB_RUNTIME_ENGINE_CDN}/assets/`.length);
      if (options.failAsset === name) {
        return new Response('server error', { status: 500 });
      }
      if (name === 'U6-h6.data') options.onDataFetch?.();
      const body = assetPayloads.get(name);
      if (!body) return new Response('not found', { status: 404 });
      return new Response(new Uint8Array(body), { status: 200 });
    }
    if (url.startsWith(`${WEB_RUNTIME_SHELL_CDN}/`)) {
      const rel = url.slice(`${WEB_RUNTIME_SHELL_CDN}/`.length);
      const entry = shellPayloads.get(rel);
      if (!entry) return new Response('not found', { status: 404 });
      const headers = new Headers();
      if (entry.etag) headers.set('etag', entry.etag);
      return new Response(method === 'HEAD' ? null : new Uint8Array(entry.body), {
        status: 200,
        headers,
      });
    }
    return new Response('unexpected url: ' + url, { status: 404 });
  });
}

function httpRequest(
  url: string,
  headers: Record<string, string> = {}
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: Number(target.port),
        path: target.pathname + target.search,
        method: 'GET',
        headers: { Host: target.host, ...headers },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          })
        );
      }
    );
    req.on('error', reject);
    req.end();
  });
}

describe('Maker Web Runtime management', () => {
  const originalMakerHome = process.env.TAPTAP_MAKER_HOME;
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    if (originalMakerHome === undefined) delete process.env.TAPTAP_MAKER_HOME;
    else process.env.TAPTAP_MAKER_HOME = originalMakerHome;
  });

  it('compares engine semver, same-version client hash, and shell ETag updates', () => {
    const installed: WebRuntimeInstallation = {
      install_state: 'ready',
      version: '1.42.5',
      client_hash: 'dce100a9',
      shell_etag: '"html-1"',
      shell_index_etag: '"js-1"',
    };
    const same: WebRuntimeRelease = {
      version: '1.42.5',
      client_hash: 'dce100a9',
      manifest_url: 'https://example.invalid/m.json',
      shell_etag: '"html-1"',
      shell_index_etag: '"js-1"',
    };
    expect(webRuntimeUpdateVersion(same, installed)).toBeUndefined();
    expect(webRuntimeUpdateVersion({ ...same, version: '1.42.6' }, installed)).toBe('1.42.6');
    expect(webRuntimeUpdateVersion({ ...same, client_hash: 'abcd1234' }, installed)).toBe(
      '1.42.5 (abcd1234)'
    );
    expect(webRuntimeUpdateVersion({ ...same, shell_index_etag: '"js-2"' }, installed)).toBe(
      '1.42.5 (Shell)'
    );
    expect(webRuntimeUpdateVersion(same, { install_state: 'missing' })).toBeUndefined();
  });

  it('rewrites official shell HTML/JS and default engine manifest only', () => {
    const html = rewriteWebPlayerHtmlForLocalShell(
      `<img src="${WEB_RUNTIME_SHELL_CDN}/src/Logo.png"><script src="${WEB_RUNTIME_SHELL_CDN}/src/index.min.js"></script>`
    );
    expect(html).toContain('/web-runtime/shell/src/Logo.png');
    expect(html).toContain('/web-runtime/shell/src/index.min.js');

    const js = rewriteWebPlayerIndexJsForLocalShell(
      `const qr = cdnOrigin+'/src/web/libs/qrcode.min.js'; const w = cdnOrigin+'/src/welcome/';`
    );
    expect(js).toContain("'/web-runtime/shell/libs/qrcode.min.js'");
    expect(js).toContain("cdnOrigin+'/src/welcome/'");

    const rewritten = JSON.parse(
      rewriteEngineManifestForLocalWebRuntime(
        JSON.stringify({ tag: 'stable', base_url: `${WEB_RUNTIME_ENGINE_CDN}/` }),
        'http://maker-abc.localhost:25000/web-runtime/engine/'
      )
    );
    expect(rewritten.base_url).toBe('http://maker-abc.localhost:25000/web-runtime/engine/');

    const customRaw = JSON.stringify({
      tag: 'beta',
      base_url: `${WEB_RUNTIME_ENGINE_CDN}/`,
    });
    expect(
      rewriteEngineManifestForLocalWebRuntime(
        customRaw,
        'http://maker-abc.localhost:25000/web-runtime/engine/'
      )
    ).toBe(customRaw);
  });

  it('installs core files without UrhoXRuntime.data, preserves previous version on failure, and trims to 2 versions', async () => {
    const env = createTempProject('maker-web-rt-install-');
    process.env.TAPTAP_MAKER_HOME = env.home;
    try {
      expect(webRuntimeInstallation().install_state).toBe('missing');

      let dataFetches = 0;
      global.fetch = makeMockFetch({
        version: '1.42.5',
        clientHash: 'dce100a9',
        onDataFetch: () => {
          dataFetches++;
        },
      }) as unknown as typeof fetch;

      const progressLines: string[] = [];
      const first = await installWebRuntime(env.project, undefined, false, (line) =>
        progressLines.push(line)
      );
      expect(first.install_state).toBe('ready');
      expect(first.version).toBe('1.42.5');
      expect(first.data_cached).toBe(false);
      expect(dataFetches).toBe(0);
      expect(progressLines.some((line) => line.includes('UrhoXRuntime.wasm'))).toBe(true);

      // Failed update must preserve previous installation and leave no staging junk.
      global.fetch = makeMockFetch({
        version: '1.42.6',
        clientHash: 'ffffffff',
        failAsset: 'U2-h2ffff.wasm',
      }) as unknown as typeof fetch;
      await expect(installWebRuntime(env.project, undefined, true)).rejects.toThrow(
        'previous installation was preserved'
      );
      expect(webRuntimeInstallation().version).toBe('1.42.5');

      // Two consecutive updates retain at most 2 version directories.
      global.fetch = makeMockFetch({
        version: '1.42.6',
        clientHash: 'aaaa1111',
      }) as unknown as typeof fetch;
      const second = await installWebRuntime(env.project, undefined, true);
      expect(second.version).toBe('1.42.6');

      global.fetch = makeMockFetch({
        version: '1.42.7',
        clientHash: 'bbbb2222',
      }) as unknown as typeof fetch;
      const third = await installWebRuntime(env.project, undefined, true);
      expect(third.version).toBe('1.42.7');

      const dirs = fs
        .readdirSync(webRuntimeDirectory(), { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && entry.name.startsWith('runtime-'));
      expect(dirs.length).toBe(2);
    } finally {
      env.cleanup();
    }
  });

  it('reuses exact installed engine assets in SVG WASM preview and keeps CDN fallback', async () => {
    const env = createTempProject('maker-web-rt-svg-wasm-');
    process.env.TAPTAP_MAKER_HOME = env.home;
    try {
      const version = '1.42.5';
      const clientHash = 'dce100a9';
      global.fetch = makeMockFetch({ version, clientHash });
      const installed = await installWebRuntime(env.project);
      expect(installed.data_cached).toBe(false);

      const upstream = makeMockFetch({ version: '1.42.6', clientHash: 'ffff1111' });
      global.fetch = upstream;
      const matching = 'engine/assets/U2-h2dce1.wasm';
      expect(await fetchCachedWasmCdnBytes(matching)).toMatchObject({
        bytes: Buffer.from('WASM-1.42.5-dce100a9'),
        contentType: 'application/wasm',
        cacheHit: true,
      });
      expect(upstream).not.toHaveBeenCalled();
      expect(fs.existsSync(path.join(getWasmCdnCacheRoot(), matching))).toBe(false);

      const stable = await fetchCachedWasmCdnBytes('engine/stable.json');
      expect(JSON.parse(stable.bytes.toString('utf8'))).toMatchObject({
        version,
        client: clientHash,
      });
      expect(stable.source).toBe('shared-web-runtime');
      expect(upstream).not.toHaveBeenCalled();
      expect(await fetchCachedWasmCdnBytes('engine/assets/U2-h2ffff.wasm')).toMatchObject({
        bytes: Buffer.from('WASM-1.42.6-ffff1111'),
        cacheHit: false,
        source: 'proxy-cache',
      });
      expect(await fetchCachedWasmCdnBytes('engine/assets/U6-h6.data')).toMatchObject({
        bytes: Buffer.from('LAZY-DATA-PAYLOAD-1234567890'),
        cacheHit: false,
        source: 'shared-web-runtime',
      });
      expect(webRuntimeInstallation()).toMatchObject({
        version,
        client_hash: clientHash,
        data_cached: true,
      });
      expect(fs.existsSync(path.join(getWasmCdnCacheRoot(), 'engine/assets/U6-h6.data'))).toBe(
        false
      );
    } finally {
      env.cleanup();
    }
  });

  it('serves local Web Runtime assets via assets.ts, rewrites engine json, and lazy-caches UrhoXRuntime.data single-flight', async () => {
    const env = createTempProject('maker-web-rt-serve-');
    process.env.TAPTAP_MAKER_HOME = env.home;
    try {
      let dataFetches = 0;
      global.fetch = makeMockFetch({
        version: '1.42.5',
        clientHash: 'dce100a9',
        dataContent: Buffer.from('SAFARI-DATA-PAYLOAD'),
        onDataFetch: () => {
          dataFetches++;
        },
      }) as unknown as typeof fetch;

      const installed = await installWebRuntime(env.project, undefined, false);
      const bundle = loadLocalWebRuntimeBundle(installed.directory!);
      expect(bundle.playerHtml).toContain('/web-runtime/shell/src/index.min.js');

      // Prepare minimal dist directory for startPreviewAssetServer
      const sourceDir = path.join(path.dirname(env.project), 'prepared-source');
      const distDir = path.join(sourceDir, 'dist');
      fs.mkdirSync(path.join(distDir, '1.0.0'), { recursive: true });
      fs.mkdirSync(path.join(distDir, 'assets'), { recursive: true });
      fs.writeFileSync(
        path.join(distDir, 'latest.json'),
        JSON.stringify({ version: '1.0.0', client: 'abcd1234', engine: 'ef001122' })
      );
      fs.writeFileSync(
        path.join(distDir, '1.0.0', 'manifest-abcd1234.json'),
        JSON.stringify({ target: 'client', files: [] })
      );
      fs.writeFileSync(
        path.join(distDir, '1.0.0', 'engine-ef001122.json'),
        JSON.stringify({ tag: 'stable', base_url: `${WEB_RUNTIME_ENGINE_CDN}/` })
      );
      fs.writeFileSync(path.join(distDir, '1.0.0', 'version.json'), '{}');
      fs.writeFileSync(path.join(distDir, '1.0.0', 'project.json'), '{}');

      const server = await startPreviewAssetServer(sourceDir, undefined, {
        hostname: 'maker-0123456789abcdef01234567.localhost',
        port: 0,
        playerHtml: bundle.playerHtml,
        authMode: 'guest',
        webRuntimeDir: installed.directory!,
      });
      try {
        const origin = new URL(server.url).origin;
        const engineRes = await httpRequest(`${server.url}1.0.0/engine-ef001122.json`);
        expect(engineRes.status).toBe(200);
        expect(JSON.parse(engineRes.body).base_url).toBe(`${origin}/web-runtime/engine/`);

        const indexJsRes = await httpRequest(`${origin}/web-runtime/shell/src/index.min.js`);
        expect(indexJsRes.status).toBe(200);
        expect(indexJsRes.body).toContain("'/web-runtime/shell/libs/qrcode.min.js'");

        const wasmRes = await httpRequest(`${origin}/web-runtime/engine/assets/U2-h2dce1.wasm`);
        expect(wasmRes.status).toBe(200);
        expect(wasmRes.headers['content-type']).toBe('application/wasm');
        expect(wasmRes.body).toContain('WASM-1.42.5');

        // Concurrent requests for UrhoXRuntime.data trigger exactly one upstream fetch.
        expect(dataFetches).toBe(0);
        const [data1, data2] = await Promise.all([
          httpRequest(`${origin}/web-runtime/engine/assets/U6-h6.data`),
          httpRequest(`${origin}/web-runtime/engine/assets/U6-h6.data`),
        ]);
        expect(data1.status).toBe(200);
        expect(data2.status).toBe(200);
        expect(data1.body).toBe('SAFARI-DATA-PAYLOAD');
        expect(dataFetches).toBe(1);
        expect(webRuntimeInstallation().data_cached).toBe(true);

        // Ensure direct ensureWebRuntimeDataAsset hits cache without re-fetching.
        await ensureWebRuntimeDataAsset(
          installed.directory!,
          bundle.engineAssets.get('U6-h6.data')!.file
        );
        expect(dataFetches).toBe(1);
      } finally {
        await server.close();
      }
    } finally {
      env.cleanup();
    }
  });

  it('reports missing Web Runtime symmetrically on preview status and start, and installs via preview install --web', async () => {
    const env = createTempProject('maker-web-rt-cli-');
    process.env.TAPTAP_MAKER_HOME = env.home;
    const owner = new PreviewOwner();
    try {
      const before = await previewStatus(env.project);
      expect((before.web_runtime as WebRuntimeInstallation).install_state).toBe('missing');

      const startMissing = await executePreviewOperation(
        'start',
        { target_dir: env.project, target: 'web' },
        undefined,
        owner
      );
      expect(startMissing.ok).toBe(false);
      expect(startMissing.install_state).toBe('missing');
      expect(startMissing.target).toBe('web');

      global.fetch = makeMockFetch({
        version: '1.42.5',
        clientHash: 'dce100a9',
      }) as unknown as typeof fetch;

      const installed = await executePreviewOperation(
        'install',
        { target_dir: env.project, web: true },
        undefined,
        owner
      );
      expect(installed.ok).toBe(true);
      expect(installed.target).toBe('web');
      expect((installed.web_runtime as WebRuntimeInstallation).version).toBe('1.42.5');

      const after = await previewStatus(env.project);
      expect((after.web_runtime as WebRuntimeInstallation).install_state).toBe('ready');
    } finally {
      await owner.close();
      env.cleanup();
    }
  });

  it('enforces timeout and external AbortSignal while streaming response bodies and cleans up temp files', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-web-rt-stream-'));
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
      res.write('partial-chunk');
      // Intentionally keep the body open to simulate a stalled network download.
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    const url = `http://127.0.0.1:${addr.port}/stalled.wasm`;
    try {
      const destTimeout = path.join(tmpDir, 'timed-out.wasm');
      await expect(downloadToFile(url, destTimeout, { timeoutMs: 120 })).rejects.toThrow(
        'Web Runtime request timed out:'
      );
      expect(fs.existsSync(destTimeout)).toBe(false);
      expect(fs.readdirSync(tmpDir).filter((f) => f.endsWith('.tmp'))).toEqual([]);

      const abortController = new AbortController();
      const destAbort = path.join(tmpDir, 'aborted.wasm');
      setTimeout(() => abortController.abort(), 80);
      await expect(
        downloadToFile(url, destAbort, { timeoutMs: 5000, signal: abortController.signal })
      ).rejects.toThrow('CANCELLED');
      expect(fs.existsSync(destAbort)).toBe(false);
      expect(fs.readdirSync(tmpDir).filter((f) => f.endsWith('.tmp'))).toEqual([]);
    } finally {
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
