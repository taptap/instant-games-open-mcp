import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import vm from 'node:vm';
import { randomUUID } from 'node:crypto';
import { ConsoleProjects } from '../../console/projects.js';
import { startConsoleServer } from '../../console/server.js';
import { SvgCanvasFiles } from '../../svgEditor/files.js';
import { SvgStoreError } from '../../svgEditor/model.js';
import { MAKER_WASM_MOUNT_BOARDS_MAX } from '../../svgEditor/pluginProtocol.js';
import { closeCaptureBrowser, configureCaptureBrowserKeepAlive } from '../../svgEditor/render.js';
import { sanitizeCdnRelPath } from '../cdnProxy.js';
import { renderUrhoXWasmPlayerHtml } from '../playerPage.js';
import { computeCrc32Hex, UrhoXWasmSessionManager } from '../virtualPackage.js';
import {
  handleUrhoXWasmRoute,
  URHOX_WASM_PLAYER_PATH,
  URHOX_WASM_SESSIONS_PREFIX,
} from '../routes.js';

jest.mock('../cdnProxy.js', () => ({
  ...jest.requireActual('../cdnProxy.js'),
  getBaselineEngineResEntries: async () => [],
}));

function jsonPost(origin: string, url: string, body: unknown) {
  return fetch(origin + url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify(body),
  });
}

describe('UrhoX WASM CDN proxy & dynamic virtual manifest', () => {
  test('sanitizes CDN relative paths and blocks traversal', () => {
    expect(sanitizeCdnRelPath('web/src/index.min.js')).toBe('web/src/index.min.js');
    expect(sanitizeCdnRelPath('/engine/stable.json')).toBe('engine/stable.json');
    expect(sanitizeCdnRelPath('../secret.json')).toBeNull();
    expect(sanitizeCdnRelPath('web/../../etc/passwd')).toBeNull();
    expect(sanitizeCdnRelPath('https://evil.example/a.js')).toBeNull();
  });

  test('computes standard IEEE CRC32 hex', () => {
    expect(computeCrc32Hex(Buffer.from('123456789', 'utf8'))).toBe('cbf43926');
  });

  test('quietly drops HTTPS log uploads and maps the official muxer onto the local proxy', async () => {
    const origin = 'http://127.0.0.1:9000';
    const official = 'https://tapcode-sce.spark.xd.com/src/web/libs/mp4-muxer.mjs';
    const local = '/api/urhox-wasm/cdn/web/libs/mp4-muxer.mjs';
    const html = renderUrhoXWasmPlayerHtml({ title: 'Preview' });
    const importMap = html.match(/<script type="importmap">(.*?)<\/script>/)!;
    expect(JSON.parse(importMap[1])).toEqual({ imports: { [official]: local } });
    expect(importMap.index).toBeLessThan(html.indexOf('web/src/index.min.js"></script>'));
    const nativeFetch = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>(
      async () => new Response(null, { status: 200 })
    );
    const nativeOpen = jest.fn();
    const XMLHttpRequest = function () {};
    XMLHttpRequest.prototype.open = nativeOpen;
    const window = {
      parent: undefined as unknown,
      fetch: nativeFetch as typeof fetch,
      addEventListener: jest.fn(),
    };
    window.parent = window;
    vm.runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)![1], {
      window,
      location: new URL(origin + '/urhox-wasm/player'),
      URL,
      URLSearchParams,
      Request,
      Response,
      document: { getElementById: () => null },
      XMLHttpRequest,
    });
    const telemetry = 'https://region.log.aliyuncs.com/logstores/preview';
    for (const input of [
      telemetry,
      new URL(telemetry),
      new Request(telemetry, { method: 'POST' }),
    ]) {
      const response = await window.fetch(input);
      expect(response.status).toBe(204);
      expect(await response.text()).toBe('');
    }
    expect(nativeFetch).not.toHaveBeenCalled();
    XMLHttpRequest.prototype.open('POST', new URL(telemetry), true);
    expect(nativeOpen).toHaveBeenLastCalledWith('GET', 'data:text/plain,', true);
    XMLHttpRequest.prototype.open('GET', official);
    expect(nativeOpen).toHaveBeenLastCalledWith('GET', origin + local);
    await window.fetch(official);
    expect(nativeFetch).toHaveBeenLastCalledWith(origin + local, undefined);
    await window.fetch(new Request(official, { headers: { Accept: 'text/javascript' } }));
    const request = nativeFetch.mock.lastCall?.[0] as Request;
    expect(request.url).toBe(origin + local);
    expect(request.headers.get('Accept')).toBe('text/javascript');
    const unrelated = 'https://region.log.aliyuncs.com.example.invalid/logs';
    await window.fetch(unrelated);
    expect(nativeFetch).toHaveBeenLastCalledWith(unrelated, undefined);
  });

  test('ignores the official Eruda script load error and still reports engine script failures', () => {
    const html = renderUrhoXWasmPlayerHtml({ title: 'Preview' });
    const banner = { textContent: '', style: { display: 'none' } };
    const listeners = new Map<string, (event: unknown) => void>();
    const window = {
      parent: undefined as unknown,
      fetch: jest.fn(),
      addEventListener: (type: string, listener: (event: unknown) => void) =>
        listeners.set(type, listener),
    };
    window.parent = window;
    const origin = 'http://127.0.0.1:9000';
    vm.runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)![1], {
      window,
      location: new URL(origin + URHOX_WASM_PLAYER_PATH),
      URL,
      URLSearchParams,
      document: { getElementById: (id: string) => (id === 'wasm-error-banner' ? banner : null) },
      XMLHttpRequest: class {},
    });

    const onError = listeners.get('error')!;
    onError({
      target: {
        tagName: 'SCRIPT',
        src: 'https://tapcode-sce.spark.xd.com/src/web/libs/eruda.min.js',
      },
    });
    expect(banner.style.display).toBe('none');
    onError({
      target: { tagName: 'SCRIPT', src: origin + '/api/urhox-wasm/cdn/web/src/index.min.js' },
    });
    expect(banner).toEqual({
      textContent: 'UrhoX WASM 脚本加载失败。',
      style: { display: 'block' },
    });
  });

  test.each([
    { capability: 'missing', requested: '', expected: 'true', rewrites: true },
    { capability: 'rejected', requested: '', expected: 'true', rewrites: true },
    { capability: 'supported', requested: '', expected: null, rewrites: false },
    { capability: 'missing', requested: 'false', expected: 'false', rewrites: false },
    { capability: 'supported', requested: 'true', expected: 'true', rewrites: false },
  ])(
    'selects WASM threads before loading the engine ($capability, requested=$requested)',
    ({ capability, requested, expected, rewrites }) => {
      const html = renderUrhoXWasmPlayerHtml({ title: 'Preview' });
      const bootstrap = html.match(/<script>([\s\S]*?)<\/script>/)!;
      const loader = html.indexOf('<script src="/api/urhox-wasm/cdn/web/src/index.min.js">');
      expect(loader).toBeGreaterThan(bootstrap.index! + bootstrap[0].length);

      const location = new URL(
        'http://127.0.0.1:9000/urhox-wasm/player?chrome=0&game_url=test#preview'
      );
      if (requested) location.searchParams.set('single_thread', requested);
      const pill = { textContent: '' };
      const state = { retained: true };
      const replaceState = jest.fn((_state: unknown, _title: string, url: URL) => {
        location.href = url.href;
      });
      const memory = jest.fn(function () {
        if (capability === 'rejected') throw new TypeError('Shared memory is unavailable');
      });
      vm.runInNewContext(bootstrap[1], {
        window: { parent: {}, fetch: jest.fn(), addEventListener: jest.fn() },
        location,
        history: { state, replaceState },
        URL,
        URLSearchParams,
        SharedArrayBuffer: capability === 'missing' ? undefined : SharedArrayBuffer,
        WebAssembly: { Memory: memory },
        document: { getElementById: (id: string) => (id === 'wasm-mode-pill' ? pill : null) },
        XMLHttpRequest: class {},
      });

      expect(location.searchParams.get('single_thread')).toBe(expected);
      expect(pill.textContent).toBe('UrhoX WASM · ' + (expected === 'true' ? '单线程' : '多线程'));
      expect(replaceState).toHaveBeenCalledTimes(rewrites ? 1 : 0);
      if (rewrites) {
        expect(replaceState).toHaveBeenCalledWith(state, '', location);
        expect(location.pathname + location.search + location.hash).toBe(
          '/urhox-wasm/player?chrome=0&game_url=test&single_thread=true#preview'
        );
      }
      if (capability === 'rejected' || (capability === 'supported' && !requested)) {
        expect(memory).toHaveBeenCalledWith({ initial: 1, maximum: 1, shared: true });
      } else {
        expect(memory).not.toHaveBeenCalled();
      }
    }
  );

  test('builds a dynamic virtual manifest from project effects and serves all UrhoX boot endpoints', async () => {
    const tmpProject = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'maker-wasm-proj-')));
    const sessions = new UrhoXWasmSessionManager();
    const server = http.createServer(async (req, res) => {
      const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
      const url = new URL(req.url || '/', origin);
      const handled = await handleUrhoXWasmRoute(req, res, url.pathname, url, {
        origin,
        sessions,
        resolveProjectRoot: (key) => (key === 'proj1' ? tmpProject : undefined),
      });
      if (!handled) res.writeHead(404).end();
    });

    try {
      const fxDir = path.join(tmpProject, 'assets', 'Effects', 'Demo');
      const shDir = path.join(tmpProject, 'assets', 'Shaders', 'BLGL');
      fs.mkdirSync(fxDir, { recursive: true });
      fs.mkdirSync(shDir, { recursive: true });
      fs.writeFileSync(
        path.join(fxDir, 'Spark.effect'),
        '<?xml version="1.0"?><ParticleSystem version="2"><Emitter emitterName="S"><Required material="Effects/Demo/Spark.material" emitterDuration="1" emitterLoops="0"/><Spawn><Rate type="Constant" constant="10"/></Spawn><Modules/></Emitter></ParticleSystem>'
      );
      fs.writeFileSync(
        path.join(fxDir, 'Spark.effect.meta'),
        JSON.stringify({ uuid: 'CustomEffectUuid12345678' })
      );
      fs.writeFileSync(
        path.join(fxDir, 'Spark.material'),
        '<material><surfaceshader name="Shaders/BLGL/ParticleAdd.shader"/></material>'
      );
      fs.writeFileSync(
        path.join(shDir, 'ParticleAdd.shader'),
        'shader_type spatial;\nrender_mode shading_model_particle_unlit, blend_add;\n'
      );

      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const { port } = server.address() as { port: number };
      const origin = `http://127.0.0.1:${port}`;

      const createdRes = await fetch(`${origin}${URHOX_WASM_SESSIONS_PREFIX}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'project-effects',
          projectKey: 'proj1',
          effectDirs: ['assets/Effects/Demo'],
          title: 'Demo FX',
        }),
      });
      expect(createdRes.status).toBe(200);
      const created = (await createdRes.json()) as {
        ok: boolean;
        sessionId: string;
        gameUrl: string;
        playerUrl: string;
        embedPlayerUrl: string;
        effects: Array<{ id: string; path: string }>;
      };
      expect(created.ok).toBe(true);
      expect(created.effects).toEqual([
        { id: 'Spark', label: 'Spark', path: 'Effects/Demo/Spark.effect' },
      ]);

      // Verify latest.json -> engine-*.json -> manifest-*.json -> asset bytes
      const latest = (await (await fetch(created.gameUrl + 'latest.json')).json()) as {
        version: string;
        client: string;
        engine: string;
      };
      const engine = (await (
        await fetch(`${created.gameUrl}${latest.version}/engine-${latest.engine}.json`)
      ).json()) as { tag: string; base_url: string };
      expect(engine.base_url).toBe(`${origin}/api/urhox-wasm/cdn/engine/`);

      const manifest = (await (
        await fetch(`${created.gameUrl}${latest.version}/manifest-${latest.client}.json`)
      ).json()) as {
        entry: string;
        files: Array<{ uuid: string; ext: string; hash: string; fs_path: string }>;
      };
      expect(manifest.entry).toBe('MakerParticleStage.lua');
      const effectEntry = manifest.files.find((f) => f.fs_path === 'Effects/Demo/Spark.effect');
      expect(effectEntry?.uuid).toBe('CustomEffectUuid12345678');

      const assetRes = await fetch(
        `${created.gameUrl}assets/${effectEntry!.uuid}-${effectEntry!.hash}${effectEntry!.ext}`
      );
      expect(assetRes.status).toBe(200);
      expect(await assetRes.text()).toContain('<ParticleSystem version="2">');

      // Verify both top-level and embedded player set COOP/COEP (credentialless) for
      // multithreaded official UrhoX WASM (SharedArrayBuffer) and keep CSP.
      const topPlayer = await fetch(created.playerUrl);
      expect(topPlayer.status).toBe(200);
      expect(topPlayer.headers.get('cross-origin-opener-policy')).toBe('same-origin');
      expect(topPlayer.headers.get('cross-origin-embedder-policy')).toBe('credentialless');
      const topHtml = await topPlayer.text();
      expect(topHtml).toContain('/api/urhox-wasm/cdn/web/src/index.min.js');

      const embedPlayer = await fetch(created.embedPlayerUrl);
      expect(embedPlayer.status).toBe(200);
      expect(embedPlayer.headers.get('cross-origin-opener-policy')).toBe('same-origin');
      expect(embedPlayer.headers.get('cross-origin-embedder-policy')).toBe('credentialless');
      expect(embedPlayer.headers.get('content-security-policy')).toContain(
        "frame-ancestors 'self'"
      );

      fs.mkdirSync(path.join(tmpProject, 'scripts/ui'), { recursive: true });
      fs.writeFileSync(path.join(tmpProject, 'scripts/ui/main.lua'), 'return 1');
      fs.mkdirSync(path.join(tmpProject, 'assets/Config'), { recursive: true });
      fs.writeFileSync(path.join(tmpProject, 'assets/Config/view.json'), '{"value":1}');
      fs.writeFileSync(path.join(tmpProject, 'assets/Config/view.svg'), '<svg/>');
      const request = {
        mode: 'project-entry',
        projectKey: 'proj1',
        entry: 'scripts/ui/main.lua',
        minimalChrome: true,
        extraFiles: [
          { fsPath: 'Config/view.json', content: '{"value":2}' },
          { fsPath: 'Config/new.txt', content: 'draft' },
        ],
      };
      const entryResponse = await jsonPost(origin, URHOX_WASM_SESSIONS_PREFIX, request);
      expect(entryResponse.status).toBe(200);
      const entry = (await entryResponse.json()) as typeof created & { entry: string };
      expect(entry.entry).toBe('ui/main.lua');
      expect(entry).toHaveProperty('bridgeModule', 'maker/wasm-bridge');
      expect(entry).not.toHaveProperty('mountedBoards');
      const missingReader = await jsonPost(origin, URHOX_WASM_SESSIONS_PREFIX, {
        ...request,
        canvasId: 'canvas',
        mountBoards: [{ nodeId: 'node', fsPathPrefix: 'Drafts/panel' }],
      });
      expect(missingReader.status).toBe(400);
      expect(await missingReader.json()).toMatchObject({
        ok: false,
        error: expect.stringContaining('mountBoards'),
      });
      expect(new URL(entry.embedPlayerUrl).searchParams.get('chrome')).toBe('0');
      expect(new URL(entry.playerUrl).searchParams.has('chrome')).toBe(false);
      const session = sessions.get(entry.sessionId)!;
      const manifestFiles = JSON.parse(session.manifestJson).files as typeof manifest.files;
      expect(manifestFiles.map(({ fs_path }) => fs_path)).toEqual(
        expect.arrayContaining([
          'ui/main.lua',
          'Config/view.json',
          'Config/view.svg',
          'Config/new.txt',
        ])
      );
      expect(manifestFiles.filter(({ fs_path }) => fs_path === 'Config/view.json')).toHaveLength(1);
      const draft = manifestFiles.find(({ fs_path }) => fs_path === 'Config/view.json')!;
      expect(
        await (
          await fetch(entry.gameUrl + 'assets/' + draft.uuid + '-' + draft.hash + draft.ext)
        ).text()
      ).toBe('{"value":2}');
      expect(fs.readFileSync(path.join(tmpProject, 'assets/Config/view.json'), 'utf8')).toBe(
        '{"value":1}'
      );

      const tenMiB = 10 * 1024 * 1024;
      const files = Array.from({ length: 64 }, (_, index) => ({
        fsPath: 'Drafts/' + index + '.svg',
        content: 'a'.repeat(tenMiB / 64),
      }));
      const fullDraft = await jsonPost(origin, URHOX_WASM_SESSIONS_PREFIX, {
        ...request,
        extraFiles: files,
      });
      expect(fullDraft.status).toBe(200);
      const draftSession = (await fullDraft.json()) as { sessionId: string };
      const fullManifest = JSON.parse(sessions.get(draftSession.sessionId)!.manifestJson)
        .files as Array<{ fs_path: string; size: number }>;
      expect(
        fullManifest
          .filter(({ fs_path }) => fs_path.startsWith('Drafts/'))
          .reduce((total, { size }) => total + size, 0)
      ).toBe(tenMiB);
      const reject = async (body: object, error: string) => {
        const response = await jsonPost(origin, URHOX_WASM_SESSIONS_PREFIX, {
          ...request,
          ...body,
        });
        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({
          ok: false,
          error: expect.stringContaining(error),
        });
      };
      await reject(
        { extraFiles: [...files, { fsPath: 'Drafts/overflow.txt', content: '' }] },
        '64'
      );
      await reject(
        { extraFiles: [{ fsPath: 'Drafts/overflow.txt', content: 'a'.repeat(tenMiB + 1) }] },
        '10 MiB'
      );
      await reject({ extraFiles: [], padding: 'a'.repeat(12 * 1024 * 1024) }, '12 MiB');

      const create = jest
        .spyOn(sessions, 'create')
        .mockRejectedValueOnce(new Error('internal path: ' + tmpProject));
      try {
        const failed = await jsonPost(origin, URHOX_WASM_SESSIONS_PREFIX, request);
        expect(failed.status).toBe(400);
        expect(await failed.json()).toEqual({
          ok: false,
          error: '无法创建 WASM 预览，请检查项目资源及画板配置。',
        });
        create.mockRejectedValueOnce(new SvgStoreError(tmpProject, 404, 'BROWSER_NOT_FOUND'));
        const missingBrowser = await jsonPost(origin, URHOX_WASM_SESSIONS_PREFIX, request);
        expect(missingBrowser.status).toBe(400);
        expect(await missingBrowser.json()).toEqual({
          ok: false,
          code: 'BROWSER_NOT_FOUND',
          error:
            '未找到可用浏览器。请安装 Edge、Chrome 或 Chromium，或设置 TAPTAP_MAKER_SVG_BROWSER 指定浏览器可执行文件。',
        });
      } finally {
        create.mockRestore();
      }

      const subset = await jsonPost(origin, URHOX_WASM_SESSIONS_PREFIX, {
        ...request,
        entry: 'ui/main.lua',
        includeDirs: ['assets/Config'],
        extraFiles: [],
      });
      expect(subset.status).toBe(200);
      const subsetEntry = (await subset.json()) as typeof entry;
      expect(
        JSON.parse(sessions.get(subsetEntry.sessionId)!.manifestJson)
          .files.map((file: { fs_path: string }) => file.fs_path)
          .sort()
      ).toEqual(['Config/view.json', 'Config/view.svg', 'maker/wasm-bridge.lua', 'ui/main.lua']);
      expect(
        (
          await jsonPost(origin, URHOX_WASM_SESSIONS_PREFIX, {
            ...request,
            extraFiles: [{ fsPath: '../bad.json', content: '{}' }],
          })
        ).status
      ).toBe(400);
      fs.symlinkSync(
        path.join(tmpProject, 'assets/Config'),
        path.join(tmpProject, 'scripts/linked'),
        'junction'
      );
      expect(
        (
          await jsonPost(origin, URHOX_WASM_SESSIONS_PREFIX, {
            ...request,
            includeDirs: ['scripts/linked/view.json'],
          })
        ).status
      ).toBe(400);

      const html = await (await fetch(entry.embedPlayerUrl)).text();
      const hud = { hidden: false };
      const loading = { hidden: false, classList: { contains: () => false } };
      const listeners = new Map<string, (ev: unknown) => void>();
      const messages = jest.fn();
      const parent = { postMessage: messages };
      const consoleApi = { log: jest.fn() };
      const writeFile = jest.fn();
      const tick = jest.fn();
      const window = {
        parent,
        fetch: jest.fn(),
        Module: { FS: undefined as { writeFile: typeof writeFile } | undefined },
        addEventListener: (type: string, listener: (ev: unknown) => void) =>
          listeners.set(type, listener),
      };
      vm.runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)![1], {
        window,
        location: new URL(entry.embedPlayerUrl),
        URLSearchParams,
        console: consoleApi,
        document: {
          getElementById: (id: string) =>
            id === 'wasm-hud' ? hud : id === 'loading-screen' ? loading : null,
        },
        XMLHttpRequest: class {},
        MutationObserver: class {
          observe() {}
          disconnect() {}
        },
        setInterval: (cb: () => void) => tick.mockImplementation(cb),
        clearInterval: jest.fn(),
      });
      expect(hud.hidden).toBe(true);
      const command = (payload: unknown, commandId?: string) => ({
        protocol: 'maker-wasm-player-v1',
        type: 'maker-wasm-command',
        payload,
        commandId,
      });
      listeners.get('message')!({ origin, source: parent, data: command('first', 'old') });
      listeners.get('message')!({ origin, source: parent, data: command('latest', 'new') });
      window.Module.FS = { writeFile };
      loading.hidden = true;
      tick();
      tick();
      expect(writeFile.mock.calls).toEqual([
        ['/maker_bridge_in.json', '{"seq":2,"payload":"latest"}\n'],
        ['/Data/maker_bridge_in.json', '{"seq":2,"payload":"latest"}\n'],
        ['/Res/maker_bridge_in.json', '{"seq":2,"payload":"latest"}\n'],
        ['/tmp/maker_bridge_in.json', '{"seq":2,"payload":"latest"}\n'],
      ]);
      expect(messages.mock.calls.map(([message]) => message)).toEqual([
        expect.objectContaining({ type: 'maker-wasm-loading' }),
        expect.objectContaining({
          type: 'maker-wasm-command-ack',
          commandId: 'old',
          error: expect.any(String),
        }),
        expect.objectContaining({
          type: 'maker-wasm-command-ack',
          commandId: 'new',
          error: undefined,
        }),
        expect.objectContaining({ type: 'maker-wasm-ready' }),
      ]);
      expect(messages).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'maker-wasm-ready', sessionId: entry.sessionId }),
        origin
      );
      listeners.get('message')!({ origin, source: {}, data: command('ignored') });
      listeners.get('message')!({ origin, source: parent, data: command('ready') });
      expect(writeFile).toHaveBeenCalledWith(
        '/Data/maker_bridge_in.json',
        '{"seq":3,"payload":"ready"}\n'
      );
      writeFile.mockImplementationOnce(() => {
        throw new Error('test write failure');
      });
      listeners.get('message')!({ origin, source: parent, data: command('oops', 'write-error') });
      expect(messages).toHaveBeenLastCalledWith(
        expect.objectContaining({
          type: 'maker-wasm-command-ack',
          commandId: 'write-error',
          error: expect.stringContaining('MEMFS'),
        }),
        origin
      );
      listeners.get('pagehide')!({});
      expect(messages).toHaveBeenLastCalledWith(
        expect.objectContaining({ type: 'maker-wasm-loading' }),
        origin
      );
      consoleApi.log('line\n__MAKER_WASM_EVENT__:{"state":"ready"}\n__MAKER_WASM_EVENT__:invalid');
      expect(messages).toHaveBeenLastCalledWith(
        expect.objectContaining({ type: 'maker-wasm-event', event: { state: 'ready' } }),
        origin
      );

      expect(
        (
          await fetch(origin + URHOX_WASM_SESSIONS_PREFIX + '/' + entry.sessionId, {
            method: 'DELETE',
          })
        ).status
      ).toBe(204);
      expect((await fetch(entry.gameUrl + 'latest.json')).status).toBe(404);
    } finally {
      sessions.disposeAll();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      fs.rmSync(tmpProject, { recursive: true, force: true });
    }
  });

  test('writes project resources through the console and rejects invalid paths and unbound canvases', async () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'maker-stage-sync-')));
    const previousHome = process.env.TAPTAP_MAKER_HOME;
    process.env.TAPTAP_MAKER_HOME = path.join(root, 'home');
    let consoleServer: Awaited<ReturnType<typeof startConsoleServer>> | undefined;
    try {
      const projectRoot = path.join(root, 'project');
      fs.mkdirSync(path.join(projectRoot, '.maker-mcp'), { recursive: true });
      fs.writeFileSync(
        path.join(projectRoot, '.maker-mcp/config.json'),
        '{"project_id":"fixture"}'
      );
      const registry = new ConsoleProjects(path.join(root, 'registry.json'));
      const project = registry.add(projectRoot);
      const store = new SvgCanvasFiles({ mode: 'project', projectRoot });
      const canvas = await store.create('Preview');
      consoleServer = await startConsoleServer({
        registry,
        html: '',
        version: 'test',
        execute: async () => ({ ok: true }),
      });
      const { origin } = consoleServer;
      const suffix = '/svg-editor/canvases/' + canvas.id + '/plugin-sync';
      const route = '/api/projects/' + project.key + suffix;
      const pathName = 'assets/Config/view.json';
      const resource = (path: string, content = '{"value":"测试"}') => ({ path, content });
      const valid = resource(pathName);
      const write = (files: (typeof valid)[]) => jsonPost(origin, route, { files });
      const first = await write([valid]);
      expect(first.status).toBe(200);
      expect(await first.json()).toEqual({
        ok: true,
        written: [{ path: pathName, bytes: Buffer.byteLength(valid.content) }],
      });
      const disk = path.join(projectRoot, pathName);
      expect(fs.readFileSync(disk, 'utf8')).toBe(valid.content);
      expect((await write([resource(pathName, '{}')])).status).toBe(200);
      expect(fs.readFileSync(disk, 'utf8')).toBe('{}');
      fs.mkdirSync(path.join(root, 'outside'));
      fs.symlinkSync(path.join(root, 'outside'), path.join(projectRoot, 'assets/link'), 'junction');
      for (const invalid of [
        'assets/../bad.json',
        'Config/bad.json',
        'assets/bad.exe',
        'assets/link/bad.json',
      ]) {
        const result = await write([resource(pathName, 'changed'), resource(invalid)]);
        expect(result.status).toBe(400);
        expect(await result.json()).toMatchObject({ code: 'UNSAFE_PATH' });
        expect(fs.readFileSync(disk, 'utf8')).toBe('{}');
      }
      expect(fs.readdirSync(path.dirname(disk))).toEqual(['view.json']);
      expect(fs.readdirSync(path.join(root, 'outside'))).toEqual([]);
      const standalone = await jsonPost(origin, '/api' + suffix, { files: [valid] });
      expect(standalone.status).toBe(400);
      expect(await standalone.json()).toMatchObject({ code: 'NO_PROJECT' });
      const opaque = await fetch(origin + route, {
        method: 'POST',
        headers: { Origin: 'null', 'Content-Type': 'application/json' },
        body: JSON.stringify({ files: [valid] }),
      });
      expect(opaque.status).toBe(403);
    } finally {
      await consoleServer?.close();
      if (previousHome === undefined) delete process.env.TAPTAP_MAKER_HOME;
      else process.env.TAPTAP_MAKER_HOME = previousHome;
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('UrhoX WASM sessions from live canvas artboards', () => {
  let root: string;
  let projectRoot: string;
  let projectKey: string;
  let otherProjectKey: string;
  let previousHome: string | undefined;
  let consoleServer: Awaited<ReturnType<typeof startConsoleServer>> | undefined;
  let canvasId: string;
  let nodeId: string;
  let svgOnlyNodeId: string;
  let standaloneBoard: { canvasId: string; nodeId: string };
  let contentHash: string;
  let storedSpec: string;
  const initialSvg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><rect id="sample" width="10" height="10"/></svg>';
  const liveSvg = initialSvg
    .replace('width="10"', 'width="15"')
    .replace('id="sample"', 'id="sample" fill="#00ff00"')
    .replace('</svg>', '<title>更新</title></svg>');
  const spec = {
    schema: 1,
    particle: {
      schema: 'urhox-cascade-v2',
      textures: [{ material: 'sample.material', source: { kind: 'layer', layerId: 'sample' } }],
      effects: [
        {
          id: 'sample',
          label: '测试效果',
          xml: '<ParticleSystem version="2"><Emitter emitterName="Sample"><Required material="sample.material"/></Emitter></ParticleSystem>',
        },
      ],
    },
  };
  const fsPathPrefix = 'Drafts/panel';

  beforeAll(async () => {
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'maker-wasm-canvas-')));
    previousHome = process.env.TAPTAP_MAKER_HOME;
    process.env.TAPTAP_MAKER_HOME = path.join(root, 'home');
    const registry = new ConsoleProjects(path.join(root, 'registry.json'));
    const registerProject = (name: string) => {
      const directory = path.join(root, name);
      fs.mkdirSync(path.join(directory, '.maker-mcp'), { recursive: true });
      fs.writeFileSync(
        path.join(directory, '.maker-mcp/config.json'),
        JSON.stringify({ project_id: name })
      );
      return registry.add(directory);
    };
    const project = registerProject('project');
    projectRoot = project.path;
    projectKey = project.key;
    otherProjectKey = registerProject('other').key;
    fs.mkdirSync(path.join(projectRoot, 'scripts'));
    fs.writeFileSync(path.join(projectRoot, 'scripts/main.lua'), 'return 1');
    fs.mkdirSync(path.join(projectRoot, 'assets/Drafts'), { recursive: true });
    fs.writeFileSync(path.join(projectRoot, 'assets/Drafts/panel.svg'), initialSvg);
    fs.writeFileSync(path.join(projectRoot, 'assets/Drafts/panel.spec.json'), '{}');
    fs.mkdirSync(path.join(projectRoot, 'assets/Effects/Panel'), { recursive: true });
    fs.writeFileSync(path.join(projectRoot, 'assets/Effects/Panel/sample.effect'), 'old effect');
    fs.mkdirSync(path.join(projectRoot, 'assets/Shaders/BLGL'), { recursive: true });
    fs.writeFileSync(
      path.join(projectRoot, 'assets/Shaders/BLGL/ParticleAlpha.shader'),
      'custom shader'
    );

    const projectStore = new SvgCanvasFiles({ mode: 'project', projectRoot });
    canvasId = (await projectStore.create('Preview')).id;
    const { node } = await projectStore.importSvgContent(canvasId, {
      title: '面板',
      content: initialSvg,
      spec,
    });
    nodeId = node.id;
    svgOnlyNodeId = (await projectStore.importSvgContent(canvasId, { content: liveSvg })).node.id;

    const standaloneStore = new SvgCanvasFiles({
      mode: 'standalone',
      baseDir: path.join(process.env.TAPTAP_MAKER_HOME, 'svg-canvases'),
    });
    const standaloneId = (await standaloneStore.create('Standalone')).id;
    const standalone = await standaloneStore.importSvgContent(standaloneId, {
      content: initialSvg,
      spec,
    });
    standaloneBoard = { canvasId: standaloneId, nodeId: standalone.node.id };

    consoleServer = await startConsoleServer({
      registry,
      html: '',
      version: 'test',
      execute: async () => ({ ok: true }),
    });
    const updated = await projectStore.updateArtboardSvg(canvasId, nodeId, { content: liveSvg });
    contentHash = updated.node.contentHash;
    storedSpec = JSON.stringify(updated.node.spec);
  });

  afterAll(async () => {
    await consoleServer?.close();
    configureCaptureBrowserKeepAlive(0);
    await closeCaptureBrowser();
    if (previousHome === undefined) delete process.env.TAPTAP_MAKER_HOME;
    else process.env.TAPTAP_MAKER_HOME = previousHome;
    if (root) fs.rmSync(root, { recursive: true, force: true });
  });

  const createSession = (body: object) =>
    jsonPost(consoleServer!.origin, URHOX_WASM_SESSIONS_PREFIX, body);
  const projectEntry = () => ({
    mode: 'project-entry',
    projectKey,
    entry: 'scripts/main.lua',
    canvasId,
    mountBoards: [{ nodeId, fsPathPrefix }],
  });

  test('mounts the latest bound SVG and spec over disk assets and reports the mounted bytes', async () => {
    const svgPath = fsPathPrefix + '.svg';
    const specPath = fsPathPrefix + '.spec.json';
    const extraFile = { fsPath: 'Drafts/extra.txt', content: 'draft' };
    const response = await createSession({
      ...projectEntry(),
      mountBoards: [{ nodeId, fsPathPrefix: '/Drafts\\panel/', particleDir: 'Effects/Panel' }],
      extraFiles: [extraFile],
    });
    const created = (await response.json()) as { gameUrl: string };
    expect({ status: response.status, body: created }).toMatchObject({ status: 200 });
    expect(created).toMatchObject({
      ok: true,
      entry: 'main.lua',
      bridgeModule: 'maker/wasm-bridge',
      mountedBoards: [
        {
          nodeId,
          fsPathPrefix,
          title: '面板',
          contentHash,
          files: [svgPath, specPath],
          bytes: Buffer.byteLength(liveSvg) + Buffer.byteLength(storedSpec),
          particle: {
            dir: 'Effects/Panel',
            effects: [{ id: 'sample', path: 'Effects/Panel/sample.effect' }],
          },
        },
      ],
    });
    const latest = (await (await fetch(created.gameUrl + 'latest.json')).json()) as {
      version: string;
      client: string;
    };
    const manifestResponse = await fetch(
      created.gameUrl + latest.version + '/manifest-' + latest.client + '.json'
    );
    expect(manifestResponse.status).toBe(200);
    const { files } = (await manifestResponse.json()) as {
      files: Array<{ uuid: string; ext: string; hash: string; fs_path: string; size: number }>;
    };
    const fetchAsset = async (fsPath: string) => {
      const entries = files.filter(({ fs_path }) => fs_path === fsPath);
      expect(entries).toHaveLength(1);
      const [{ uuid, hash, ext, size }] = entries;
      const asset = await fetch(created.gameUrl + 'assets/' + uuid + '-' + hash + ext);
      expect(asset.status).toBe(200);
      const content = Buffer.from(await asset.arrayBuffer());
      expect(content.length).toBe(size);
      return content;
    };
    for (const [fsPath, content] of [
      [svgPath, liveSvg],
      [specPath, storedSpec],
      [extraFile.fsPath, extraFile.content],
    ]) {
      expect((await fetchAsset(fsPath)).toString()).toBe(content);
    }
    expect((await fetchAsset('Effects/Panel/sample.effect')).toString()).toContain(
      'material="Effects/Panel/materials/sample.material"'
    );
    expect((await fetchAsset('Effects/Panel/materials/sample.material')).toString()).toContain(
      'Effects/Panel/textures/sample.png'
    );
    const { PNG } = require('pngjs');
    const image = PNG.sync.read(await fetchAsset('Effects/Panel/textures/sample.png'));
    expect([image.width, image.height]).toEqual([19, 14]);
    const center = (7 * image.width + 9) * 4;
    expect([...image.data.subarray(center, center + 4)]).toEqual([0, 255, 0, 255]);
    expect((await fetchAsset('Shaders/BLGL/ParticleAlpha.shader')).toString()).toBe(
      'custom shader'
    );
    expect((await fetchAsset('Shaders/BLGL/ParticleAdd.shader')).toString()).toContain('blend_add');
    expect(fs.existsSync(path.join(projectRoot, 'assets/Shaders/BLGL/ParticleAdd.shader'))).toBe(
      false
    );
    expect(
      fs.readFileSync(path.join(projectRoot, 'assets/Effects/Panel/sample.effect'), 'utf8')
    ).toBe('old effect');
    expect(fs.readFileSync(path.join(projectRoot, 'assets', svgPath), 'utf8')).toBe(initialSvg);
    expect(fs.readFileSync(path.join(projectRoot, 'assets', specPath), 'utf8')).toBe('{}');
  });

  test('rejects missing boards and prevents lookup across project and standalone stores', async () => {
    const missingNodeId = randomUUID();
    for (const [overrides, expectedNodeId] of [
      [{ mountBoards: [{ nodeId: missingNodeId, fsPathPrefix }] }, missingNodeId],
      [{ projectKey: otherProjectKey }, nodeId],
      [
        {
          canvasId: standaloneBoard.canvasId,
          mountBoards: [{ nodeId: standaloneBoard.nodeId, fsPathPrefix }],
        },
        standaloneBoard.nodeId,
      ],
    ] as const) {
      const response = await createSession({ ...projectEntry(), ...overrides });
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({
        ok: false,
        error: expect.stringContaining(expectedNodeId),
      });
    }
    for (const projectKey of [undefined, 'unknown']) {
      const response = await createSession({ mode: 'svg-board', projectKey, canvasId, nodeId });
      expect(response.status).toBe(404);
    }
  });

  test('omits the disk companion when the live board has no spec', async () => {
    const response = await createSession({
      ...projectEntry(),
      mountBoards: [{ nodeId: svgOnlyNodeId, fsPathPrefix }],
    });
    expect(response.status).toBe(200);
    const session = (await response.json()) as { gameUrl: string };
    expect(session).toMatchObject({ mountedBoards: [{ files: [fsPathPrefix + '.svg'] }] });
    const latest = (await (await fetch(session.gameUrl + 'latest.json')).json()) as {
      version: string;
      client: string;
    };
    const { files } = (await (
      await fetch(session.gameUrl + latest.version + '/manifest-' + latest.client + '.json')
    ).json()) as { files: Array<{ fs_path: string }> };
    expect(files.map((file) => file.fs_path)).not.toContain(fsPathPrefix + '.spec.json');
    expect(
      fs.readFileSync(path.join(projectRoot, 'assets', fsPathPrefix + '.spec.json'), 'utf8')
    ).toBe('{}');
  });

  test.each([
    '../panel',
    'Drafts/panel.svg',
    'Drafts/panel.JSON',
    'C:\\panel',
    'Drafts/.hidden/panel',
    'Drafts//panel',
    'Drafts/panel\n',
    'a'.repeat(241),
  ])('rejects an invalid mount prefix %j', async (prefix) => {
    const response = await createSession({
      ...projectEntry(),
      mountBoards: [{ nodeId, fsPathPrefix: prefix }],
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      ok: false,
      error: expect.stringContaining('fsPathPrefix'),
    });
  });

  test('rejects invalid mount requests and applies the combined extraFiles budget', async () => {
    const request = projectEntry();
    const extraFiles = Array.from({ length: 63 }, (_, index) => ({
      fsPath: 'Drafts/' + index + '.txt',
      content: '',
    }));
    const failures = [
      [{ canvasId: undefined }, 'canvasId'],
      [{ mountBoards: {} }, 'mountBoards'],
      [{ mountBoards: [{ nodeId: ' '.repeat(2), fsPathPrefix }] }, 'nodeId'],
      [{ mountBoards: [{ nodeId: 'a'.repeat(65), fsPathPrefix }] }, 'nodeId'],
      [
        { mountBoards: [...request.mountBoards, { nodeId, fsPathPrefix: '/Drafts\\panel/' }] },
        '重复',
      ],
      [
        {
          mountBoards: Array.from({ length: MAKER_WASM_MOUNT_BOARDS_MAX + 1 }, (_, index) => ({
            nodeId,
            fsPathPrefix: 'Drafts/' + index,
          })),
        },
        '32',
      ],
      [
        { extraFiles: [{ fsPath: 'Drafts\\panel.spec.json', content: '{}' }] },
        '与 extraFiles 冲突',
      ],
      [{ extraFiles }, '64'],
      [{ mountBoards: [{ nodeId, fsPathPrefix, particleDir: '../outside' }] }, 'particleDir'],
      [{ mountBoards: [{ nodeId, fsPathPrefix, particleDir: 'Effects/CON' }] }, 'particleDir'],
      [{ mountBoards: [{ nodeId, fsPathPrefix: 'Drafts:/panel' }] }, 'fsPathPrefix'],
      [
        { extraFiles: [{ fsPath: fsPathPrefix + '/particles/sample.effect', content: '' }] },
        '粒子挂载路径冲突',
      ],
      [
        {
          mountBoards: [...request.mountBoards, { nodeId, fsPathPrefix: 'Drafts/panel.svg/child' }],
        },
        '文件与目录路径冲突',
      ],
      [
        { extraFiles: [{ fsPath: 'Drafts/panel.svg/child.svg', content: liveSvg }] },
        '文件与目录路径冲突',
      ],
      [
        { extraFiles: [{ fsPath: 'Drafts/full.txt', content: 'a'.repeat(10 * 1024 * 1024) }] },
        '10 MiB',
      ],
    ] as const;
    for (const [overrides, message] of failures) {
      const response = await createSession({ ...request, ...overrides });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        ok: false,
        error: expect.stringContaining(message),
      });
    }
  });

  test('mounts 32 particle boards and 64 draft text files in one session', async () => {
    const store = new SvgCanvasFiles({ mode: 'project', projectRoot });
    const boardIds = [nodeId];
    for (let index = 1; index < 32; index += 1) {
      const { node } = await store.importSvgContent(canvasId, { content: liveSvg, spec });
      boardIds.push(node.id);
    }
    const response = await createSession({
      ...projectEntry(),
      mountBoards: boardIds.map((id, index) => ({
        nodeId: id,
        fsPathPrefix: 'Drafts/' + index,
      })),
    });
    const session = await response.json();
    expect(session).toMatchObject({ ok: true });
    expect(response.status).toBe(200);
    expect(session.mountedBoards).toHaveLength(32);
    expect(session.mountedBoards.flatMap(({ files }: { files: string[] }) => files)).toHaveLength(
      64
    );
    expect(
      session.mountedBoards.flatMap(
        ({ particle }: { particle: { files: string[] } }) => particle.files
      )
    ).toHaveLength(96);
    expect(session.mountedBoards[0].particle.dir).toBe('Drafts/0/particles');
  }, 30_000);

  test('creates svg-board sessions from project and standalone canvas IDs', async () => {
    for (const board of [{ projectKey, canvasId, nodeId }, standaloneBoard]) {
      const response = await createSession({ mode: 'svg-board', ...board });
      const session: unknown = await response.json();
      expect(session).toMatchObject({
        ok: true,
        effects: [{ id: 'sample', label: '测试效果', path: 'Effects/Preview/sample.effect' }],
      });
      expect(response.status).toBe(200);
      expect(session).not.toHaveProperty('bridgeModule');
      expect(session).not.toHaveProperty('mountedBoards');
    }
  }, 15_000);
});
