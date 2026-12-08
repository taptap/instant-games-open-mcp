import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import vm from 'node:vm';
import { ConsoleProjects } from '../../console/projects.js';
import { startConsoleServer } from '../../console/server.js';
import { SvgCanvasFiles } from '../../svgEditor/files.js';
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
      const files = Array.from({ length: 32 }, (_, index) => ({
        fsPath: 'Drafts/' + index + '.svg',
        content: 'a'.repeat(tenMiB / 32),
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
        '32'
      );
      await reject(
        { extraFiles: [{ fsPath: 'Drafts/overflow.txt', content: 'a'.repeat(tenMiB + 1) }] },
        '10 MiB'
      );
      await reject({ extraFiles: [], padding: 'a'.repeat(12 * 1024 * 1024) }, '12 MiB');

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
      ).toEqual(['Config/view.json', 'Config/view.svg', 'ui/main.lua']);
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
      const command = (payload: unknown) => ({
        protocol: 'maker-wasm-player-v1',
        type: 'maker-wasm-command',
        payload,
      });
      listeners.get('message')!({ origin, source: parent, data: command('first') });
      listeners.get('message')!({ origin, source: parent, data: command('latest') });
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
      expect(messages).toHaveBeenCalledTimes(1);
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
