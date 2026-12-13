import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {
  LIVE_DEV_BRIDGE_FILE,
  LIVE_DEV_BRIDGE_MODULE,
  LIVE_DEV_ENTRY_FILE,
  MAKER_LIVE_DEV_BRIDGE_LUA,
  renderLiveDevEntryShim,
} from '../maker/preview/liveDevBridge.js';
import {
  clearSavedLiveUiEdits,
  createLiveDevHub,
  formatLiveUiEditsPrompt,
  readSavedLiveUiEdits,
  type LiveUiPendingEdit,
} from '../maker/preview/liveDevWatcher.js';
import { handlePreviewUiCommand } from '../maker/preview/liveUiCli.js';
import { LIVE_UI_OVERLAY_CSS, LIVE_UI_OVERLAY_JS } from '../maker/preview/liveUiOverlay.js';
import { startPreviewAssetServer } from '../maker/preview/assets.js';
import { injectWebLiveUiOverlay } from '../maker/preview/web.js';

function requestHttp(
  urlStr: string,
  options: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
  } = {}
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlStr);
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: Number(parsed.port),
        path: parsed.pathname + parsed.search,
        method: options.method ?? 'GET',
        headers: {
          Host: parsed.host,
          ...(options.headers ?? {}),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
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
    if (options.body !== undefined) req.write(options.body);
    req.end();
  });
}

function createMinimalWebDistProject(root: string): { source: string } {
  fs.mkdirSync(path.join(root, 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(root, 'scripts', 'main.lua'), 'function Start() end\n');
  const source = path.join(root, '.maker-preview', 'source');
  const dist = path.join(source, 'dist');
  const verDir = path.join(dist, '1.0.0');
  fs.mkdirSync(verDir, { recursive: true });
  fs.writeFileSync(
    path.join(dist, 'latest.json'),
    JSON.stringify({ version: '1.0.0', client: 'aaa111', engine: 'bbb222' })
  );
  fs.writeFileSync(
    path.join(verDir, 'manifest-aaa111.json'),
    JSON.stringify({ target: 'client', files: [] })
  );
  fs.writeFileSync(path.join(verDir, 'engine-bbb222.json'), JSON.stringify({ files: [] }));
  fs.writeFileSync(path.join(verDir, 'version.json'), JSON.stringify({ version: '1.0.0' }));
  fs.writeFileSync(path.join(verDir, 'project.json'), JSON.stringify({ entry: 'main.lua' }));
  return { source };
}

describe('Maker preview live UI & hot reload', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('renderLiveDevEntryShim preserves original entry and wraps Start once', () => {
    const shim = renderLiveDevEntryShim('client\\main.lua');
    expect(shim).toContain('UI_INSPECTOR_ENABLED = true');
    expect(shim).toContain(`require, "${LIVE_DEV_BRIDGE_MODULE}"`);
    expect(shim).toContain('cache:GetFile("scripts/client/main.lua")');
    expect(shim).toContain('require("client/main")');
    expect(shim).toContain('rawget(_G, "Start")');
    expect(LIVE_DEV_BRIDGE_FILE).toBe('__maker_live_dev_bridge.lua');
    expect(LIVE_DEV_ENTRY_FILE).toBe('__maker_live_dev_entry.lua');
    expect(MAKER_LIVE_DEV_BRIDGE_LUA).toContain('hotReloadLua');
    expect(MAKER_LIVE_DEV_BRIDGE_LUA).toContain('hotReloadUiJson');
    expect(MAKER_LIVE_DEV_BRIDGE_LUA).toContain('ui.external_mode');
    expect(MAKER_LIVE_DEV_BRIDGE_LUA).toContain('oldMod.__index = oldMod');
    expect(MAKER_LIVE_DEV_BRIDGE_LUA).toContain('installNvgHooks');
    expect(MAKER_LIVE_DEV_BRIDGE_LUA).toContain('isTransparentShell');
    expect(MAKER_LIVE_DEV_BRIDGE_LUA).toContain('ui.temp_hide');
    expect(MAKER_LIVE_DEV_BRIDGE_LUA).toContain('ui.restore_temp_hidden');
    expect(MAKER_LIVE_DEV_BRIDGE_LUA).toContain('nvg.patch');
    expect(MAKER_LIVE_DEV_BRIDGE_LUA).toContain('nvg.temp_hide');
    expect(MAKER_LIVE_DEV_BRIDGE_LUA).toContain('nvg.temp_hide_batch');
    expect(MAKER_LIVE_DEV_BRIDGE_LUA).toContain('hookUiJsonLoader');
  });

  test('injectWebLiveUiOverlay injects CSS and JS once before closing tags', () => {
    const html =
      '<html><head><title>T</title></head><body><canvas id="canvas"></canvas></body></html>';
    const injected = injectWebLiveUiOverlay(html, { screenOrientation: 'portrait' });
    expect(injected).toContain('<link rel="stylesheet" href="/web-runtime/live-ui/overlay.css">');
    expect(injected).toContain('var o="portrait";window.__MAKER_PREVIEW_META__={orientation:o}');
    expect(injected).toContain('var w=1080,h=1920');
    expect(injected).toContain('<script src="/web-runtime/live-ui/overlay.js"></script>\n</body>');
    expect(injectWebLiveUiOverlay(injected)).toBe(injected);
    expect(LIVE_UI_OVERLAY_CSS).toContain('#mlui-workbench');
    expect(LIVE_UI_OVERLAY_CSS).toContain('html.mlui-framed');
    expect(LIVE_UI_OVERLAY_CSS).toContain('#floatingActionButtonContainer');
    expect(LIVE_UI_OVERLAY_CSS).toContain('.mlui-tree-vis');
    expect(LIVE_UI_OVERLAY_JS).toContain('__MAKER_LIVE_UI__');
    expect(LIVE_UI_OVERLAY_JS).toContain('iphone_duo_inner');
    expect(LIVE_UI_OVERLAY_JS).toContain('2K QHD (16:9)');
    expect(LIVE_UI_OVERLAY_JS).toContain('mlui-ctx-menu');
    expect(LIVE_UI_OVERLAY_JS).toContain('mlui-guide-modal');
    expect(LIVE_UI_OVERLAY_JS).toContain('maker_live_ui_guide_dismissed_v1');
    expect(LIVE_UI_OVERLAY_JS).toContain('mlui-breadcrumb');
    expect(LIVE_UI_OVERLAY_JS).toContain('drawRedlineMeasure');
    expect(LIVE_UI_OVERLAY_JS).toContain('buildNvgLayerTree');
    expect(LIVE_UI_OVERLAY_JS).toContain('toggleLock');
    expect(LIVE_UI_OVERLAY_JS).toContain('toggleTempHide');
    expect(() => new Function(LIVE_UI_OVERLAY_JS)).not.toThrow();
  });

  test('formatLiveUiEditsPrompt formats source location, parent size, and before/after diff', () => {
    const edits: LiveUiPendingEdit[] = [
      {
        nodeId: 'id:btn_start:1',
        path: 'root/Panel#1/id:btn_start',
        type: 'Button',
        name: 'btn_start',
        source: { file: 'scripts/ui/StartView.lua', line: 88 },
        parentSize: { w: 720, h: 1280 },
        before: { left: 100, top: 200, width: 220 },
        after: { left: 140, top: 210, width: 260 },
      },
    ];
    const prompt = formatLiveUiEditsPrompt(edits);
    expect(prompt).toContain('scripts/ui/StartView.lua:88');
    expect(prompt).toContain('720 × 1280');
    expect(prompt).toContain('`left`: 100 → 140');
    expect(prompt).toContain('`width`: 220 → 260');
  });

  test('LiveDevHub tracks manual/watched events, persists edits, and rejects invalid payloads', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-live-hub-'));
    dirs.push(root);
    fs.mkdirSync(path.join(root, 'scripts'), { recursive: true });
    const hub = createLiveDevHub(root);
    try {
      expect(hub.eventsSince(0)).toEqual({ seq: 0, events: [] });
      const ev = hub.pushManualEvent('lua', 'scripts/ui/Hud.lua', 'return { x = 1 }');
      expect(ev.seq).toBe(1);
      expect(hub.eventsSince(0).events).toHaveLength(1);
      expect(hub.eventsSince(1).events).toHaveLength(0);

      const saved = hub.saveEdits([
        {
          nodeId: 'n1',
          type: 'Label',
          name: 'Score',
          source: { file: 'scripts/ui/Hud.lua', line: 12 },
          before: { top: 10 },
          after: { top: 24 },
        },
      ]);
      expect(saved.ok).toBe(true);
      expect(saved.count).toBe(1);
      expect(fs.existsSync(saved.file)).toBe(true);
      const readBack = hub.readEdits();
      expect(readBack?.edits[0].after).toEqual({ top: 24 });
      expect(() => hub.saveEdits('not-an-array')).toThrow('Invalid UI edits payload.');
    } finally {
      hub.close();
    }
  });

  test('LiveDevHub fs.watch emits debounced events for .lua and .ui.json changes', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-live-watch-'));
    dirs.push(root);
    fs.mkdirSync(path.join(root, 'scripts', 'ui'), { recursive: true });
    fs.mkdirSync(path.join(root, 'assets', 'ui'), { recursive: true });
    const hub = createLiveDevHub(root);
    try {
      // Allow OS recursive watcher (e.g. macOS FSEvents) to attach before modifying files.
      await new Promise((r) => setTimeout(r, 120));
      fs.writeFileSync(path.join(root, 'scripts', 'ui', 'Hud.lua'), 'return { v = 2 }\n');
      fs.writeFileSync(path.join(root, 'assets', 'ui', 'start.ui.json'), '{"id":"root"}\n');
      const deadline = Date.now() + 2500;
      let events = hub.eventsSince(0).events;
      while (events.length < 2 && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 80));
        events = hub.eventsSince(0).events;
      }
      const paths = events.map((e) => e.relPath);
      expect(paths).toContain('scripts/ui/Hud.lua');
      expect(paths).toContain('assets/ui/start.ui.json');
    } finally {
      hub.close();
    }
  });

  test('asset server exposes live-ui overlay and same-origin /ui-live endpoints with CSRF protection', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-live-assets-'));
    dirs.push(root);
    const { source } = createMinimalWebDistProject(root);
    const server = await startPreviewAssetServer(
      source,
      undefined,
      {
        hostname: '127.0.0.1',
        port: 0,
        playerHtml: '<html><head></head><body></body></html>',
        authMode: 'guest',
        projectRoot: root,
        enableLiveDev: true,
      },
      root
    );
    try {
      const origin = new URL(server.url).origin;

      const cssRes = await requestHttp(`${origin}/web-runtime/live-ui/overlay.css`);
      expect(cssRes.status).toBe(200);
      expect(cssRes.headers['content-type']).toContain('text/css');
      expect(cssRes.body).toContain('#mlui-pill');

      const jsRes = await requestHttp(`${origin}/web-runtime/live-ui/overlay.js`);
      expect(jsRes.status).toBe(200);
      expect(jsRes.headers['content-type']).toContain('application/javascript');
      expect(jsRes.body).toContain('__MAKER_LIVE_UI__');

      const evRes = await requestHttp(`${origin}/ui-live/events?since=0`);
      expect(evRes.status).toBe(200);
      expect(JSON.parse(evRes.body)).toEqual({ seq: 0, events: [] });

      // Cross-origin POST must be blocked with 403
      const csrfRes = await requestHttp(`${origin}/ui-live/edits`, {
        method: 'POST',
        headers: {
          Origin: 'http://evil.example',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ edits: [] }),
      });
      expect(csrfRes.status).toBe(403);

      // POST to any other route remains 405
      const badMethod = await requestHttp(`${origin}/env.json`, { method: 'POST' });
      expect(badMethod.status).toBe(405);

      // Same-origin POST saves edits cleanly
      const saveRes = await requestHttp(`${origin}/ui-live/edits`, {
        method: 'POST',
        headers: {
          Origin: origin,
          'Sec-Fetch-Site': 'same-origin',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          edits: [
            {
              nodeId: 'id:btn:1',
              type: 'Button',
              name: 'Start',
              before: { left: 10 },
              after: { left: 42 },
            },
          ],
        }),
      });
      expect(saveRes.status).toBe(200);
      const savedJson = JSON.parse(saveRes.body);
      expect(savedJson.ok).toBe(true);
      expect(savedJson.count).toBe(1);

      const getEdits = await requestHttp(`${origin}/ui-live/edits`);
      expect(getEdits.status).toBe(200);
      expect(JSON.parse(getEdits.body).edits[0].after).toEqual({ left: 42 });

      // Snapshot relay & command queue endpoints
      const snapEmpty = await requestHttp(`${origin}/ui-live/snapshot`);
      expect(snapEmpty.status).toBe(200);
      expect(JSON.parse(snapEmpty.body)).toMatchObject({ ok: true, available: false });

      const snapPost = await requestHttp(`${origin}/ui-live/snapshot`, {
        method: 'POST',
        headers: {
          Origin: origin,
          'Sec-Fetch-Site': 'same-origin',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          revision: 7,
          viewport: { width: 720, height: 1280 },
          root: { id: 'root:1', type: 'Panel', name: 'root', visible: true, children: [] },
          nvgNodes: [],
        }),
      });
      expect(snapPost.status).toBe(200);
      const snapGet = await requestHttp(`${origin}/ui-live/snapshot`);
      expect(JSON.parse(snapGet.body)).toMatchObject({ ok: true, available: true, revision: 7 });

      // GET /ui-live/cmd must be rejected with 405
      const cmdGet = await requestHttp(`${origin}/ui-live/cmd`);
      expect(cmdGet.status).toBe(405);

      // Cross-origin POST to /ui-live/cmd must be blocked with 403
      const cmdCsrf = await requestHttp(`${origin}/ui-live/cmd`, {
        method: 'POST',
        headers: { Origin: 'http://evil.example', 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'viewport.set', preset: 'iphone_16' }),
      });
      expect(cmdCsrf.status).toBe(403);

      // Loopback CLI POST to /ui-live/cmd (no Origin header) succeeds and is drained via cmdSince
      const cmdPost = await requestHttp(`${origin}/ui-live/cmd`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'viewport.set', preset: 'iphone_16' }),
      });
      expect(cmdPost.status).toBe(200);
      expect(JSON.parse(cmdPost.body)).toMatchObject({ ok: true, cmdSeq: 1 });

      const evWithCmd = await requestHttp(`${origin}/ui-live/events?since=0&cmdSince=0`);
      expect(evWithCmd.status).toBe(200);
      expect(JSON.parse(evWithCmd.body)).toMatchObject({
        seq: 0,
        cmdSeq: 1,
        commands: [expect.objectContaining({ seq: 1, type: 'viewport.set', preset: 'iphone_16' })],
      });

      // DELETE /ui-live/edits clears saved edits
      const delRes = await requestHttp(`${origin}/ui-live/edits`, { method: 'DELETE' });
      expect(delRes.status).toBe(200);
      expect(JSON.parse(delRes.body)).toMatchObject({ ok: true, cleared: true });
      expect(readSavedLiveUiEdits(root)).toBeNull();
    } finally {
      await server.close();
    }
  });

  test('handlePreviewUiCommand reads and clears saved edits without requiring active preview', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-live-cli-'));
    dirs.push(root);
    const hub = createLiveDevHub(root);
    try {
      hub.saveEdits([
        {
          nodeId: 'id:back_btn:1',
          type: 'Button',
          name: 'back_btn',
          source: { file: 'scripts/ui/GameView.lua', line: 310 },
          before: { top: 1120 },
          after: { top: 1140 },
        },
      ]);
    } finally {
      hub.close();
    }
    const readRes = await handlePreviewUiCommand(root, 'edits', {});
    expect(readRes.ok).toBe(true);
    expect(readRes.count).toBe(1);
    expect(String(readRes.prompt)).toContain('scripts/ui/GameView.lua:310');

    const clearRes = await handlePreviewUiCommand(root, 'edits', { clear: true });
    expect(clearRes).toMatchObject({ ok: true, cleared: true });
    expect(clearSavedLiveUiEdits(root)).toMatchObject({ ok: true, cleared: false });
    expect(MAKER_LIVE_DEV_BRIDGE_LUA).toContain('state.nvgSampleRequested');
    expect(MAKER_LIVE_DEV_BRIDGE_LUA).toContain(
      'if state.externalMode or state.nvgSampleRequested or next(state.nvgOverrides) ~= nil or next(state.nvgHidden) ~= nil then'
    );
    await expect(handlePreviewUiCommand(root, 'unknown', {})).rejects.toThrow(
      'Use preview ui edits|tree|apply.'
    );
  });
});
