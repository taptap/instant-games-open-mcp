import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { runInNewContext } from 'node:vm';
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
  type LiveDevFileEvent,
  type LiveUiPendingEdit,
} from '../maker/preview/liveDevWatcher.js';
import { handlePreviewUiCommand } from '../maker/preview/liveUiCli.js';
import { LIVE_UI_OVERLAY_CSS, LIVE_UI_OVERLAY_JS } from '../maker/preview/liveUiOverlay.js';
import * as assets from '../maker/preview/assets.js';
import * as prepare from '../maker/preview/prepare.js';
import * as network from '../maker/preview/network.js';
import * as previewSession from '../maker/preview/session.js';
import { injectWebLiveUiOverlay, WebPreviewRuntime } from '../maker/preview/web.js';

function requestHttp(
  urlStr: string,
  options: {
    method?: string;
    headers?: Record<string, string>;
    body?: string | Buffer;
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
  afterEach(async () => {
    for (const dir of dirs.splice(0)) {
      // Chrome can still write to its profile after closing. Unlike rmSync, each rm retry
      // removes newly created files.
      await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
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
    expect(LIVE_UI_OVERLAY_CSS).toContain('.mlui-split-v');
    expect(LIVE_UI_OVERLAY_CSS).toContain('#mlui-split-left');
    expect(LIVE_UI_OVERLAY_CSS).toContain('#mlui-split-right');
    expect(LIVE_UI_OVERLAY_CSS).toContain('.mlui-split-toggle');
    expect(LIVE_UI_OVERLAY_CSS).toContain('html.mlui-left-hidden');
    expect(LIVE_UI_OVERLAY_CSS).toContain('html.mlui-right-hidden');
    expect(LIVE_UI_OVERLAY_CSS).toContain('.mlui-guide-flow');
    expect(LIVE_UI_OVERLAY_JS).toContain('__MAKER_LIVE_UI__');
    expect(LIVE_UI_OVERLAY_JS).toContain('scheduleAutoSaveEdits');
    expect(LIVE_UI_OVERLAY_JS).not.toContain('saveEditsBtn');
    expect(LIVE_UI_OVERLAY_JS).toContain('iphone_duo_inner');
    expect(LIVE_UI_OVERLAY_JS).toContain('2K QHD (16:9)');
    expect(LIVE_UI_OVERLAY_JS).toContain('mlui-ctx-menu');
    expect(LIVE_UI_OVERLAY_JS).toContain('mlui-guide-modal');
    expect(LIVE_UI_OVERLAY_JS).toContain('maker_live_ui_guide_dismissed_v1');
    expect(LIVE_UI_OVERLAY_JS).toContain('maker_live_ui_panel_layout_v1');
    expect(LIVE_UI_OVERLAY_JS).toContain('createPanelSplitter');
    expect(LIVE_UI_OVERLAY_JS).toContain('mlui-breadcrumb');
    expect(LIVE_UI_OVERLAY_JS).toContain('drawRedlineMeasure');
    expect(LIVE_UI_OVERLAY_JS).toContain('buildNvgLayerTree');
    expect(LIVE_UI_OVERLAY_JS).toContain('toggleLock');
    expect(LIVE_UI_OVERLAY_JS).toContain('toggleTempHide');
    expect(() => new Function(LIVE_UI_OVERLAY_JS)).not.toThrow();
  });

  test('overlay waits for live WasmFS, undoes one edit and saves the result before reloading', async () => {
    const children = Array.from({ length: 65 }, (_, i) => ({
      id: 'child-' + i,
      props: { left: 0 },
    }));
    const tree = { revision: 12, lastCmdId: 0, root: { id: 'btn', props: { left: 10 }, children } };
    const fs = {
      readdir: jest.fn(() => ['maker-live-tree.json']),
      stat: jest.fn(),
      readFile: () => JSON.stringify(tree),
      writeFile: jest.fn(),
    };
    const window = Object.assign(new EventTarget(), {
      Module: { FS: fs, calledRun: false },
      location: { reload: jest.fn() },
    });
    const canLeave = () => {
      const event = new Event('beforeunload', { cancelable: true });
      Object.defineProperty(event, 'returnValue', { writable: true, value: '' });
      return window.dispatchEvent(event);
    };
    const fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ count: 1, edits: [], savedAt: 'stamp' }),
    });
    const overlay = runInNewContext(
      LIVE_UI_OVERLAY_JS.replace(
        "if (document.readyState === 'loading')",
        'return { ui: window.__MAKER_LIVE_UI__, pollTreeLoop, onKeyDown, reloadPreview, revertAll, pollFileEventsLoop, notifyPreviewTabLeave }; if (false)'
      ),
      {
        window,
        document: {
          documentElement: { dataset: {}, classList: { contains: () => false, toggle: jest.fn() } },
          getElementById: () => null,
        },
        fetch,
        structuredClone,
        crypto: { randomUUID: () => '00000000-0000-4000-8000-000000000001' },
        TextEncoder,
        setTimeout: jest.fn(),
        clearTimeout: jest.fn(),
      }
    );
    overlay.pollTreeLoop();
    expect(fs.readdir).not.toHaveBeenCalled();
    window.Module.calledRun = true;
    overlay.pollTreeLoop();
    overlay.pollTreeLoop();
    expect(overlay.ui.getNodes()).toHaveLength(0);
    tree.revision = 1;
    overlay.pollTreeLoop();
    expect(overlay.ui.getNodes()).toHaveLength(1 + children.length);
    await overlay.pollFileEventsLoop();
    overlay.notifyPreviewTabLeave();
    const snapshotRequest = fetch.mock.calls.find(([url]) => url === '/ui-live/snapshot');
    const tabId = JSON.parse(snapshotRequest?.[1].body).tabId;
    expect(tabId).toBe('00000000-0000-4000-8000-000000000001');
    expect(fetch).toHaveBeenCalledWith('/ui-live/events?since=0&cmdSince=0&tabId=' + tabId, {
      cache: 'no-store',
    });
    expect(fetch).toHaveBeenCalledWith('/ui-live/leave?tabId=' + tabId, {
      method: 'POST',
      keepalive: true,
    });

    overlay.ui.setEditing(true);
    expect(canLeave()).toBe(true);
    overlay.ui.applyPatch('btn', { left: 20 });
    expect(canLeave()).toBe(false);
    overlay.ui.applyPatch('btn', { width: 40 });
    overlay.onKeyDown({
      key: 'z',
      metaKey: true,
      preventDefault: jest.fn(),
      stopPropagation: jest.fn(),
    });
    const payload = fs.writeFile.mock.calls.at(-1)?.[1];
    expect(JSON.parse(payload.slice(0, -1)).commands.slice(-2)).toMatchObject([
      { type: 'ui.revert', props: { left: 10 }, removeKeys: ['width'] },
      { type: 'ui.patch', props: { left: 20 } },
    ]);
    fetch.mockResolvedValueOnce({ ok: false, status: 500 });
    await overlay.reloadPreview();
    expect(window.location.reload).not.toHaveBeenCalled();
    expect(canLeave()).toBe(false);
    await overlay.reloadPreview();
    expect(canLeave()).toBe(true);
    expect(JSON.parse(fetch.mock.calls.at(-1)?.[1].body).edits[0].after).toEqual({ left: 20 });
    expect(window.location.reload).toHaveBeenCalledTimes(1);

    for (const child of children) overlay.ui.applyPatch(child.id, { left: 42 });
    // Simulate the Lua frame consuming the command file after a burst of synchronous edits.
    const consumeCommands = () => {
      const received = [];
      for (let frame = 0; frame < 10; frame++) {
        const raw = fs.writeFile.mock.calls.at(-1)?.[1];
        const unseen = JSON.parse(raw.slice(0, -1)).commands.filter(
          (cmd: { id: number }) => cmd.id > tree.lastCmdId
        );
        if (!unseen.length) return received;
        received.push(...unseen);
        tree.lastCmdId = unseen.at(-1).id;
        tree.revision++;
        overlay.pollTreeLoop();
      }
      throw new Error('Live UI commands did not drain within 10 frames');
    };
    consumeCommands();
    const editedIds = ['btn', ...children.map((child) => child.id)];
    overlay.revertAll();
    expect(consumeCommands().map((c) => c.nodeId)).toEqual(editedIds);
    overlay.onKeyDown({
      key: 'z',
      ctrlKey: true,
      preventDefault: jest.fn(),
      stopPropagation: jest.fn(),
    });
    expect(consumeCommands().map((c) => c.nodeId)).toEqual(editedIds);
  });

  test('adjustments compose between snapshots and across a saved draft without replaying old runtime IDs', async () => {
    const child = { id: 'child', type: 'Panel', path: 'id:child', props: { left: 10, top: 20 } };
    const nvg = {
      id: 'nvg:rect',
      kind: 'nvg',
      callKey: 'rect',
      type: 'NVGRect',
      group: 'draw',
      rect: { x: 20, y: 40, w: 60, h: 80 },
      scale: { x: 2, y: 2 },
    };
    const tree = {
      revision: 1,
      lastCmdId: 0,
      root: { id: 'root', children: [child] },
      nvgNodes: [nvg, { ...nvg, id: 'nvg:second', callKey: 'second' }],
    };
    const fs = {
      readdir: () => ['maker-live-tree.json'],
      readFile: () => JSON.stringify(tree),
      writeFile: jest.fn(),
      stat: jest.fn(),
    };
    const document = {
      documentElement: { dataset: {}, classList: { contains: () => false, toggle: jest.fn() } },
      activeElement: { tagName: 'BODY' },
      getElementById: () => null,
    };
    const saved = {
      nodeId: child.id,
      type: child.type,
      path: child.path,
      before: { width: 40 },
      after: { width: 77 },
    };
    const fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({ edits: [saved], savedAt: 'saved-stamp' }),
    }));
    const overlay = runInNewContext(
      LIVE_UI_OVERLAY_JS.replace(
        "if (document.readyState === 'loading')",
        'return { ui: window.__MAKER_LIVE_UI__, pollTreeLoop, onKeyDown, loadSavedEdits, getEditsArray, revertAll, state, alignSelection, onWindowBlur }; if (false)'
      ),
      {
        window: Object.assign(new EventTarget(), { Module: { FS: fs, calledRun: true } }),
        document,
        fetch,
        structuredClone,
        crypto: { randomUUID: () => '00000000-0000-4000-8000-000000000001' },
        TextEncoder,
        setTimeout: jest.fn(),
        clearTimeout: jest.fn(),
      }
    );
    await overlay.loadSavedEdits();
    overlay.pollTreeLoop();
    tree.revision++;
    overlay.pollTreeLoop();
    expect(fs.writeFile).not.toHaveBeenCalled();
    const ui = overlay.ui;
    ui.setEditing(true);
    ui.selectNode('child');
    const key = (key: string, modifiers = {}) =>
      overlay.onKeyDown({
        key,
        ...modifiers,
        preventDefault: jest.fn(),
        stopPropagation: jest.fn(),
      });
    for (let i = 0; i < 5; i++) key('ArrowRight');
    key('ArrowDown', { shiftKey: true });
    const edited = () =>
      overlay.getEditsArray().find((e: LiveUiPendingEdit) => e.nodeId === child.id);
    expect(edited().after).toMatchObject({ left: 15, top: 30, width: 77 });
    // A snapshot of the applied move has arrived, but the subsequent reverts are still queued.
    child.props.left = 15;
    child.props.top = 30;
    tree.revision++;
    overlay.pollTreeLoop();
    for (let i = 0; i < 6; i++) key('z', { metaKey: true });
    expect(edited().after).toEqual({ width: 77 });
    key('ArrowLeft');
    expect(edited()).toMatchObject({
      before: { left: 10 },
      after: { left: 9, top: 20, width: 77 },
    });
    document.activeElement.tagName = 'SELECT';
    key('ArrowLeft');
    expect(edited().after.left).toBe(9);
    document.activeElement.tagName = 'BODY';
    ui.toggleLock('root');
    expect(ui.applyPatch('child', { left: 0 })).toBe(false);
    ui.toggleLock('root');
    ui.selectNode('__nvg_grp__draw');
    expect(() => key('ArrowRight')).not.toThrow();
    ui.selectNode(nvg.id);
    key('ArrowRight');
    key('ArrowDown', { shiftKey: true });
    ui.applyPatch(nvg.id, { width: 82 });
    const commands = () => JSON.parse(fs.writeFile.mock.calls.at(-1)?.[1].slice(0, -1)).commands;
    expect(commands().at(-1)).toMatchObject({ type: 'nvg.patch', dx: 0.5, dy: 5, dw: 11, dh: 0 });
    ui.toggleTempHide(nvg.id);
    ui.toggleTempHide('__nvg_grp__draw');
    ui.toggleTempHide('__nvg_grp__draw');
    expect(commands().at(-1)).toMatchObject({
      type: 'nvg.temp_hide_batch',
      hidden: false,
      callKeys: ['second'],
    });
    overlay.revertAll();
    expect(overlay.getEditsArray()).toEqual([]);
    key('z', { ctrlKey: true });
    expect(edited().after).toMatchObject({ left: 9, top: 20, width: 77 });
    expect(
      commands().filter((cmd: { props?: { width?: number } }) => cmd.props?.width === 77)
    ).toEqual([]);

    // A focused button must retain native Space activation. Losing focus cancels measurement.
    document.activeElement.tagName = 'BUTTON';
    const preventDefault = jest.fn();
    overlay.onKeyDown({ key: ' ', preventDefault, stopPropagation: jest.fn() });
    expect(preventDefault).not.toHaveBeenCalled();
    expect(ui.getState().playing).toBe(false);
    for (const shiftKey of [false, true]) {
      const tab = { key: 'Tab', shiftKey, preventDefault: jest.fn(), stopPropagation: jest.fn() };
      overlay.onKeyDown(tab);
      expect(tab.preventDefault).not.toHaveBeenCalled();
      expect(tab.stopPropagation).not.toHaveBeenCalled();
    }
    document.activeElement.tagName = 'BODY';
    key('Alt');
    expect(overlay.state.altHeld).toBe(true);
    overlay.onWindowBlur();
    expect(overlay.state.altHeld).toBe(false);

    tree.root.children.push(
      { ...child, id: 'second', path: 'id:second', props: { left: 100, top: 120 } },
      { ...child, id: 'removed', path: 'id:removed' }
    );
    tree.revision++;
    overlay.pollTreeLoop();
    ui.selectNode('child');
    for (const id of ['removed', 'child', 'second']) overlay.state.multi.add(id);
    const drag = { mode: 'move', node: child, pointerId: 7, moved: false };
    overlay.state.drag = drag;
    tree.root.children.pop();
    tree.revision++;
    overlay.pollTreeLoop();
    expect(overlay.state.drag).toBe(drag);
    expect([...overlay.state.multi]).toEqual(['child', 'second']);
    overlay.state.drag = null;
    ui.applyPatch('child', { left: 44, top: 60 });
    ui.applyPatch('second', { top: 150 });
    overlay.alignSelection(false, 0);
    expect(overlay.state.pendingEdits.get('second').after).toMatchObject({ left: 44, top: 150 });
    overlay.alignSelection(true, 0);
    expect(overlay.state.pendingEdits.get('second').after).toMatchObject({ left: 44, top: 60 });
    overlay.state.drag = drag;
    const historySize = overlay.state.undoStack.length;
    tree.root.children.shift();
    tree.revision++;
    overlay.pollTreeLoop();
    expect(overlay.state.drag).toBeNull();
    expect(overlay.state.undoStack).toHaveLength(historySize);
    expect([...overlay.state.multi]).toEqual(['second']);
    expect(ui.getState().selectedId).toBe('second');

    // A resize can still have a throttled patch when the game removes its target.
    overlay.state.drag = { mode: 'resize', node: tree.root.children[0], pointerId: 8, moved: true };
    overlay.state.pendingPatchPayload = {
      type: 'ui.patch',
      nodeId: 'second',
      props: { width: 99 },
    };
    overlay.state.pendingPatchTimer = 42;
    const commandCount = commands().length;
    tree.root.children.pop();
    tree.revision++;
    overlay.pollTreeLoop();
    expect(overlay.state.drag).toBeNull();
    expect(overlay.state.pendingPatchTimer).toBeNull();
    expect(overlay.state.pendingPatchPayload).toBeNull();
    expect(commands()).toHaveLength(commandCount);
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

  test('overlay keeps rebuild required across successful hot reloads and only reloads on build success', async () => {
    const reload = jest.fn();
    const fetch = jest
      .fn()
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValue({ ok: true, json: async () => ({ ok: true }) });
    const overlay = runInNewContext(
      LIVE_UI_OVERLAY_JS.replace(
        "if (document.readyState === 'loading')",
        'return { rebuildPreview, handleHotReloadFeedback, pollFileEventsLoop, state, reason: () => rebuildReason }; if (false)'
      ),
      {
        window: { location: { reload } },
        document: {
          documentElement: { dataset: {}, classList: { contains: () => false } },
          getElementById: () => null,
        },
        crypto: { randomUUID: () => '00000000-0000-4000-8000-000000000001' },
        fetch,
        structuredClone,
        TextEncoder,
        setTimeout: jest.fn(),
        clearTimeout: jest.fn(),
      }
    );
    overlay.handleHotReloadFeedback([
      { id: 1, kind: 'lua', relPath: 'scripts/main.lua', mode: 'requires_restart' },
      { id: 2, kind: 'lua', relPath: 'scripts/menu.lua', ok: true },
    ]);
    expect(overlay.reason()).toContain('scripts/main.lua');
    expect(overlay.state.lastHotStatus).toBe('warn');
    await overlay.rebuildPreview();
    expect(reload).not.toHaveBeenCalled();
    expect(overlay.reason()).toContain('构建失败');
    await Promise.all([overlay.rebuildPreview(), overlay.rebuildPreview()]);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenLastCalledWith(
      '/ui-live/rebuild',
      expect.objectContaining({
        method: 'POST',
        headers: { 'X-Maker-Rebuild': '1' },
      })
    );
    expect(reload).toHaveBeenCalledTimes(1);
  });

  test('a tab with old cursors re-polls a new build from zero before consuming its events', async () => {
    const fetch = jest.fn(async (_url: string) => ({
      ok: true,
      json: async () => responses.shift(),
    }));
    const responses = [
      { buildNumber: 0, seq: 10, cmdSeq: 9, rebuildPath: 'assets/old.png' },
      { buildNumber: 1, seq: 1, cmdSeq: 2, events: [], commands: [] },
      { buildNumber: 1, seq: 1, cmdSeq: 2, rebuildPath: 'assets/new.png' },
    ];
    const overlay = runInNewContext(
      LIVE_UI_OVERLAY_JS.replace(
        "if (document.readyState === 'loading')",
        'return { pollFileEventsLoop, state, reason: () => rebuildReason }; if (false)'
      ),
      {
        window: {},
        document: { documentElement: { dataset: {}, classList: { contains: () => false } } },
        crypto: { randomUUID: () => 'aaa' },
        fetch,
        structuredClone,
        TextEncoder,
        setTimeout: jest.fn(),
        clearTimeout: jest.fn(),
      }
    );
    await overlay.pollFileEventsLoop();
    expect(overlay.reason()).toContain('assets/old.png');
    await overlay.pollFileEventsLoop();
    expect(overlay.reason()).toBe('');
    expect(overlay.state.lastHotStatus).toBe('ready');
    expect(fetch.mock.calls[1][0]).toContain('since=10&cmdSince=9');
    await overlay.pollFileEventsLoop();
    expect(fetch.mock.calls[2][0]).toContain('since=0&cmdSince=0');
    expect(overlay.reason()).toContain('assets/new.png');
    expect(overlay.state).toMatchObject({ eventSeq: 1, serverCmdSeq: 2 });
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

  test('a hot module stays live, while entry changes and deleted resources require rebuilding', async () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'maker-live-dirty-')));
    dirs.push(root);
    fs.mkdirSync(path.join(root, 'scripts'));
    fs.mkdirSync(path.join(root, 'assets'));
    const entry = path.join(root, 'scripts/main.lua');
    const moduleFile = path.join(root, 'scripts/logic.lua');
    const texture = path.join(root, 'assets/image.png');
    for (const filename of [entry, moduleFile, texture]) fs.writeFileSync(filename, 'before');
    const hub = createLiveDevHub(root, [entry, moduleFile, texture]);
    async function until(check: () => boolean) {
      const deadline = Date.now() + 2200;
      while (!check() && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
      expect(check()).toBe(true);
    }
    try {
      await new Promise((r) => setTimeout(r, 120));
      fs.writeFileSync(moduleFile, 'return {}');
      await until(() => hub.eventsSince(0).seq > 0);
      expect(hub.eventsSince(0).rebuildPath).toBeUndefined();
      fs.writeFileSync(entry, 'function Start() end');
      await until(() => hub.eventsSince(0).rebuildPath === 'scripts/main.lua');
      fs.unlinkSync(texture);
      await until(() => hub.eventsSince(0).rebuildPath === 'assets/image.png');
    } finally {
      hub.close();
    }
  });

  test.each(['assets', 'i18n'])('watches %s created after preview startup', async (sub) => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'maker-new-root-')));
    dirs.push(root);
    const hub = createLiveDevHub(root);
    const until = async (pathPrefix: string) => {
      const deadline = Date.now() + 2400;
      while (!hub.eventsSince(0).rebuildPath?.startsWith(pathPrefix) && Date.now() < deadline)
        await new Promise((r) => setTimeout(r, 50));
      expect(hub.eventsSince(0).rebuildPath?.startsWith(pathPrefix)).toBe(true);
    };
    try {
      await new Promise((r) => setTimeout(r, 120));
      fs.mkdirSync(path.join(root, sub));
      fs.writeFileSync(path.join(root, sub, 'first.json'), '{}');
      await until(sub + '/');
      fs.writeFileSync(path.join(root, sub, 'second.json'), '{}');
      await until(sub + '/second.json');
    } finally {
      hub.close();
    }
  });

  test.each([
    ['p_changed', '1.0.0'],
    ['p_game', '1.0.1'],
  ])(
    'guest network retains the active preview when the prepared room changes to %s %s',
    async (id, version) => {
      const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'maker-room-')));
      dirs.push(root);
      const { source } = createMinimalWebDistProject(root);
      const { source: staged } = createMinimalWebDistProject(path.join(root, 'other'));
      for (const dir of [root, source, staged]) {
        const config = path.join(dir, '.project');
        fs.mkdirSync(config, { recursive: true });
        fs.writeFileSync(
          path.join(config, 'project.json'),
          JSON.stringify({ project_id: dir === staged ? id : 'p_game' })
        );
        fs.writeFileSync(
          path.join(config, 'settings.json'),
          JSON.stringify({ '@runtime': { multiplayer: { enabled: true } } })
        );
      }
      fs.writeFileSync(
        path.join(staged, 'dist/latest.json'),
        JSON.stringify({ version, client: 'aaa111', engine: 'bbb222' })
      );
      const room = jest.spyOn(network, 'preparePreviewServer').mockResolvedValue({
        userId: 1,
        connectInfo: { pod_ip: '127.0.0.1', server_port: 0, ws_port: 1234 },
      });
      const prepareMock = jest
        .spyOn(prepare, 'preparePreviewProject')
        .mockResolvedValueOnce({ source_directory: source })
        .mockResolvedValueOnce({ source_directory: staged });
      const runtime = new WebPreviewRuntime(
        { protocol_version: 1, project_realpath: root, session_id: 'room-test', reload_id: 0 },
        path.join(root, 'evidence'),
        jest.fn(),
        async () => '<html></html>'
      );
      try {
        await runtime.start('guest');
        expect(room).toHaveBeenCalledWith(source, root, expect.anything(), true, {
          projectId: 'p_game',
          version: '1.0.0',
        });
        const origin = new URL(runtime.url!).origin;
        const res = await requestHttp(origin + '/ui-live/rebuild', {
          method: 'POST',
          headers: { Origin: origin, 'X-Maker-Rebuild': '1' },
        });
        expect(res.status).toBe(409);
        expect(JSON.parse(res.body)).toMatchObject({ restartRequired: true });
        expect(runtime.preparation?.source_directory).toBe(source);
        expect((await requestHttp(origin + '/game/latest.json')).status).toBe(200);
        expect(room).toHaveBeenCalledTimes(1);
      } finally {
        await runtime.stop();
        prepareMock.mockRestore();
        room.mockRestore();
      }
    }
  );

  test('rebuild is same-origin, deduplicated, retryable and replaces the served manifest', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-live-rebuild-'));
    dirs.push(root);
    const { source } = createMinimalWebDistProject(root);
    fs.mkdirSync(path.join(root, 'assets'));
    const { source: staged } = createMinimalWebDistProject(path.join(root, 'staging'));
    const dist = path.join(staged, 'dist');
    let finish!: () => void;
    const gate = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const rebuild = jest
      .fn(async (activate: (candidate: string) => void) => {
        await gate;
        fs.writeFileSync(
          path.join(dist, 'latest.json'),
          JSON.stringify({ version: '1.0.0', client: 'abc123', engine: 'bbb222' })
        );
        fs.writeFileSync(
          path.join(dist, '1.0.0/manifest-abc123.json'),
          JSON.stringify({ target: 'client', files: [] })
        );
        activate(staged);
      })
      .mockImplementationOnce(async (activate) => {
        fs.writeFileSync(path.join(dist, 'latest.json'), '{}');
        activate(staged);
      });
    const server = await assets.startPreviewAssetServer(source, undefined, {
      hostname: '127.0.0.1',
      port: 0,
      playerHtml: '<html></html>',
      authMode: 'guest',
      projectRoot: root,
      rebuild,
    });
    const origin = new URL(server.url).origin;
    const url = origin + '/ui-live/rebuild';
    const post = (from = origin) =>
      requestHttp(url, {
        method: 'POST',
        headers: { Origin: from, 'X-Maker-Rebuild': '1' },
      });
    try {
      expect((await requestHttp(url)).status).toBe(405);
      expect((await post('https://foreign.example')).status).toBe(403);
      expect((await requestHttp(url, { method: 'POST', headers: { Origin: origin } })).status).toBe(
        403
      );
      expect(rebuild).not.toHaveBeenCalled();
      const failed = await post();
      expect(failed.status).toBe(500);
      expect(failed.body).not.toContain('Invalid preview version');
      expect((await requestHttp(server.url + '1.0.0/manifest-aaa111.json')).status).toBe(200);
      const pending = Promise.all([post(), post()]);
      await new Promise((resolve) => setTimeout(resolve, 80));
      const current = await requestHttp(server.url + 'latest.json');
      expect(current.status).toBe(200);
      expect(JSON.parse(current.body).client).toBe('aaa111');
      const readEvents = async () =>
        JSON.parse((await requestHttp(origin + '/ui-live/events')).body);
      fs.writeFileSync(path.join(root, 'assets/late.png'), 'late');
      const deadline = Date.now() + 2500;
      while (!(await readEvents()).rebuildPath && Date.now() < deadline) await delay(50);
      expect((await readEvents()).rebuildPath).toBe('assets/late.png');
      finish();
      expect((await pending).map((r) => r.status)).toEqual([200, 200]);
      expect(rebuild).toHaveBeenCalledTimes(2);
      expect(await readEvents()).toMatchObject({ buildNumber: 1, rebuildPath: 'assets/late.png' });
      expect((await post()).status).toBe(200);
      expect((await readEvents()).rebuildPath).toBeUndefined();
      expect((await requestHttp(server.url + '1.0.0/manifest-aaa111.json')).status).toBe(404);
      expect((await requestHttp(server.url + '1.0.0/manifest-abc123.json')).status).toBe(200);
    } finally {
      finish();
      await server.close();
    }
  });

  test('asset server exposes live-ui overlay and same-origin /ui-live endpoints with CSRF protection', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-live-assets-'));
    dirs.push(root);
    const { source } = createMinimalWebDistProject(root);
    const server = await assets.startPreviewAssetServer(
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

      const staleWrite = await requestHttp(`${origin}/ui-live/edits`, {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseSavedAt: null, edits: [] }),
      });
      expect(staleWrite.status).toBe(409);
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

  describe('live UI CLI with the asset server', () => {
    const tabA = '00000000-0000-4000-8000-000000000001';
    const tabB = '00000000-0000-4000-8000-000000000002';
    let root: string;
    let origin: string;
    let server: Awaited<ReturnType<typeof assets.startPreviewAssetServer>>;
    const { PNG } = require('pngjs');

    beforeEach(async () => {
      root = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-live-cli-web-'));
      dirs.push(root);
      const { source } = createMinimalWebDistProject(root);
      server = await assets.startPreviewAssetServer(
        source,
        undefined,
        {
          hostname: '127.0.0.1',
          port: 0,
          playerHtml: injectWebLiveUiOverlay(`<html><head></head><body>
            <canvas id="canvas" width="2" height="1"></canvas>
            <script>
              const ctx = document.getElementById('canvas').getContext('2d');
              ctx.fillStyle = 'red';
              ctx.fillRect(0, 0, 1, 1);
              ctx.fillStyle = 'blue';
              ctx.fillRect(1, 0, 1, 1);
            </script></body></html>`),
          authMode: 'guest',
          projectRoot: root,
          enableLiveDev: true,
        },
        root
      );
      origin = new URL(server.url).origin;
      jest.spyOn(previewSession, 'previewStatus').mockResolvedValue({
        process_alive: true,
        target: 'web',
        preview_url: server.url,
      });
    });

    afterEach(async () => {
      jest.useRealTimers();
      jest.restoreAllMocks();
      await server.close();
    });

    async function postSnapshot(tabId: string, hotReloadEvents: Record<string, unknown>[] = []) {
      const response = await requestHttp(origin + '/ui-live/snapshot', {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ tabId, revision: 1, hotReloadEvents }),
      });
      expect(response.status).toBe(200);
    }

    async function poll(tabId: string, since = 0) {
      const response = await requestHttp(
        origin + '/ui-live/events?cmdSince=0&tabId=' + tabId + '&since=' + since
      );
      expect(response.status).toBe(200);
      return JSON.parse(response.body) as {
        seq: number;
        events: LiveDevFileEvent[];
        commands: Record<string, unknown>[];
        captureId?: string;
      };
    }

    function upload(tabId: string, id: string, body: Buffer, from = origin) {
      return requestHttp(origin + '/ui-live/screenshot?tabId=' + tabId, {
        method: 'POST',
        headers: {
          Origin: from,
          'X-Maker-Capture': id,
          'Content-Length': String(body.length),
          'Content-Type': 'image/png',
        },
        body,
      });
    }

    async function startRuntime() {
      jest.spyOn(prepare, 'preparePreviewProject').mockResolvedValue({ source_directory: root });
      jest.spyOn(assets, 'startPreviewAssetServer').mockResolvedValue(server);
      const runtime = new WebPreviewRuntime(
        { protocol_version: 1, project_realpath: root, session_id: 'test', reload_id: 0 },
        path.join(root, 'evidence'),
        jest.fn(),
        async () => '<html></html>'
      );
      await runtime.start('guest');
      return runtime;
    }

    const browser =
      process.env.TAPTAP_MAKER_SVG_BROWSER ??
      path.join(process.env['ProgramFiles(x86)'] ?? '', 'Microsoft/Edge/Application/msedge.exe');
    const browserTest = fs.existsSync(browser) ? test : test.skip;

    browserTest(
      'saves and decodes the live game canvas through the browser overlay',
      async () => {
        const runtime = await startRuntime();
        const child = spawn(
          browser,
          [
            '--headless=new',
            '--no-first-run',
            '--disable-dev-shm-usage',
            '--user-data-dir=' + path.join(root, 'profile'),
            origin,
          ],
          { stdio: 'ignore', windowsHide: true }
        );
        const closed = once(child, 'close');
        try {
          const deadline = Date.now() + 15000;
          while (Date.now() < deadline && child.exitCode === null) {
            const snapshot = await requestHttp(origin + '/ui-live/snapshot');
            if (JSON.parse(snapshot.body).tabs.length) break;
            await delay(100);
          }
          const result = await runtime.screenshot(undefined);
          const file = String(result.screenshot_path);
          expect(path.dirname(file)).toBe(runtime.directory);
          expect(result).toMatchObject({
            ok: true,
            artifacts: [{ path: file, width: 2, height: 1 }],
          });
          const image = PNG.sync.read(fs.readFileSync(file));
          expect([...image.data]).toEqual([255, 0, 0, 255, 0, 0, 255, 255]);
        } finally {
          child.kill();
          await closed;
          await runtime.stop();
        }
      },
      30000
    );

    test('blank and cancelled Web frames leave no screenshot files', async () => {
      const runtime = await startRuntime();
      await poll(tabA);
      const blank = PNG.sync.write(new PNG({ width: 2, height: 1, fill: true }));
      const failed = expect(runtime.screenshot(tabA)).rejects.toThrow('black or transparent');
      const { captureId } = await poll(tabA);
      expect((await upload(tabA, captureId!, blank)).status).toBe(204);
      await failed;
      const controller = new AbortController();
      const cancelled = expect(runtime.screenshot(tabA, controller.signal)).rejects.toThrow(
        'CANCELLED'
      );
      const pending = await poll(tabA);
      controller.abort();
      await cancelled;
      expect((await upload(tabA, pending.captureId!, blank)).status).toBe(409);
      expect(fs.readdirSync(runtime.directory)).toEqual(['runtime.log']);
      await runtime.stop();
    });

    test('captures only the selected live tab, without a UI tree or replayable command', async () => {
      const runtime = await startRuntime();
      await expect(runtime.screenshot(undefined)).rejects.toThrow('No matching');
      await poll(tabA);
      await poll(tabB);
      await expect(server.screenshot(undefined)).rejects.toThrow('--tab');
      const capture = runtime.screenshot(tabB);
      await expect(server.screenshot(tabB)).rejects.toThrow('already in progress');
      expect((await poll(tabA)).captureId).toBeUndefined();
      const id = (await poll(tabB)).captureId!;
      expect(id).toBeTruthy();
      const frame = new PNG({ width: 1, height: 1 });
      frame.data.set([137, 80, 78, 255]);
      const bytes = PNG.sync.write(frame);
      expect((await upload(tabA, id, bytes)).status).toBe(409);
      expect((await upload(tabB, id, bytes, 'https://example.com')).status).toBe(403);
      expect((await upload(tabB, id, bytes)).status).toBe(204);
      const result = await capture;
      expect(result).toMatchObject({ ok: true, tab_id: tabB });
      expect(fs.readFileSync(String(result.screenshot_path))).toEqual(bytes);
      expect((await poll(tabB)).captureId).toBeUndefined();
      expect((await upload(tabB, id, bytes)).status).toBe(409);
      await runtime.stop();
    });

    test('rejects late frames after cancellation and releases pending captures on leave', async () => {
      await poll(tabA);
      const controller = new AbortController();
      const first = server.screenshot(undefined, controller.signal);
      const id = (await poll(tabA)).captureId!;
      controller.abort();
      await expect(first).rejects.toThrow('CANCELLED');
      const next = expect(server.screenshot(undefined)).rejects.toThrow('tab closed');
      expect((await poll(tabA)).captureId).not.toBe(id);
      expect((await upload(tabA, id, Buffer.from('late'))).status).toBe(409);
      await requestHttp(origin + '/ui-live/leave?tabId=' + tabA, { method: 'POST' });
      await next;
    });

    test('automatically selects the remaining tab after polling stops without a leave', async () => {
      jest.useFakeTimers({
        doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout'],
      });
      await poll(tabA);
      await postSnapshot(tabA);
      await poll(tabB);
      await postSnapshot(tabB);

      // The snapshot can expire while the poll is still recent enough to count.
      jest.advanceTimersByTime(89_999);
      await poll(tabB);
      await postSnapshot(tabB);
      await expect(handlePreviewUiCommand(root, 'tree', {})).resolves.toMatchObject({
        ok: false,
        error: expect.stringContaining('--tab'),
        tabs: [{ tabId: tabA }, expect.objectContaining({ tabId: tabB })],
      });

      jest.advanceTimersByTime(1);
      await expect(handlePreviewUiCommand(root, 'tree', {})).resolves.toMatchObject({
        ok: true,
        tab_id: tabB,
      });
      // A snapshot arriving without a poll does not renew A's heartbeat.
      await postSnapshot(tabA);
      await expect(handlePreviewUiCommand(root, 'apply', { reset: true })).resolves.toMatchObject({
        ok: true,
        commands_sent: 1,
      });
      expect((await poll(tabB)).commands).toEqual([
        expect.objectContaining({ tabId: tabB, type: 'ui.revert_all' }),
      ]);

      // A counts again as soon as it resumes polling.
      expect((await poll(tabA)).commands).toEqual([]);
      await expect(handlePreviewUiCommand(root, 'apply', { reset: true })).rejects.toThrow('--tab');
      expect((await poll(tabB)).commands).toHaveLength(1);
      expect((await poll(tabA)).commands).toEqual([]);
    });

    test('requires --tab when two pages poll and only one has a fresh snapshot', async () => {
      jest.useFakeTimers({
        doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout'],
      });
      await poll(tabA);
      await postSnapshot(tabA);
      jest.advanceTimersByTime(60_000);
      await poll(tabA);
      // A's initial poll would now have expired, but the later poll keeps A online.
      jest.advanceTimersByTime(30_000);
      await poll(tabB);
      await postSnapshot(tabB);

      await expect(handlePreviewUiCommand(root, 'tree', { nvg: true })).resolves.toMatchObject({
        ok: false,
        error: expect.stringContaining('--tab'),
        tabs: expect.arrayContaining([{ tabId: tabA }, expect.objectContaining({ tabId: tabB })]),
      });
      await expect(handlePreviewUiCommand(root, 'apply', { reset: true })).rejects.toThrow('--tab');
      expect((await poll(tabA)).commands).toEqual([]);
      expect((await poll(tabB)).commands).toEqual([]);

      await expect(
        handlePreviewUiCommand(root, 'tree', { tab: tabA, nvg: true })
      ).resolves.toMatchObject({
        ok: false,
        error: expect.stringContaining('No fresh UI snapshot'),
      });
      await expect(
        handlePreviewUiCommand(root, 'apply', { tab: tabA, reset: true })
      ).rejects.toThrow('No fresh UI snapshot');
      expect((await poll(tabA)).commands).toEqual([]);
      expect((await poll(tabB)).commands).toEqual([]);

      await expect(handlePreviewUiCommand(root, 'tree', { tab: tabB })).resolves.toMatchObject({
        ok: true,
        tab_id: tabB,
      });
      await expect(
        handlePreviewUiCommand(root, 'apply', { tab: tabB, reset: true })
      ).resolves.toMatchObject({
        ok: true,
        commands_sent: 1,
      });
      expect((await poll(tabA)).commands).toEqual([]);
      expect((await poll(tabB)).commands).toEqual([
        expect.objectContaining({ tabId: tabB, type: 'ui.revert_all' }),
      ]);

      await postSnapshot(tabA);
      expect(
        (await requestHttp(origin + '/ui-live/leave?tabId=' + tabA, { method: 'POST' })).status
      ).toBe(204);
      await expect(handlePreviewUiCommand(root, 'tree', {})).resolves.toMatchObject({
        ok: true,
        tab_id: tabB,
      });
    });

    test.each([
      ['unconfirmed', undefined, true],
      ['not_applied', false, false],
      ['applied', true, true],
    ] as const)(
      'verifies an A → B → A save as %s using the file event sequence',
      async (status, lastOk, changeOtherFile) => {
        const relPath = 'scripts/hud.lua';
        await poll(tabA);
        await poll(tabB);
        // Allow recursive fs.watch to attach on platforms using FSEvents.
        await delay(120);
        const save = async (file: string, content: string, since = 0) => {
          fs.writeFileSync(path.join(root, file), content);
          const deadline = Date.now() + 2500;
          do {
            const event = (await poll(tabA, since)).events.find((entry) => entry.relPath === file);
            if (event) {
              expect(event.content).toBe(content);
              return event;
            }
            await delay(50);
          } while (Date.now() < deadline);
          throw new Error('No watcher event for ' + file);
        };
        const first = await save(relPath, 'return "a"');
        const second = await save(relPath, 'return "b"', first.seq);
        const third = await save(relPath, 'return "a"', second.seq);
        expect(third.revision).toBe(first.revision);
        expect(first.seq).toBeLessThan(second.seq);
        expect(second.seq).toBeLessThan(third.seq);
        if (changeOtherFile) {
          const other = await save('scripts/other.lua', 'return {}', third.seq);
          expect((await poll(tabA)).seq).toBe(other.seq);
          expect(other.seq).toBeGreaterThan(third.seq);
        }

        const ack = (event: LiveDevFileEvent, ok: boolean) => ({
          relPath: event.relPath,
          revision: event.revision,
          seq: event.seq,
          ok,
        });
        const receipts = [ack(first, true)];
        if (lastOk !== undefined) receipts.push(ack(third, lastOk));
        await postSnapshot(tabB, [ack(third, true)]);
        await postSnapshot(tabA, receipts);
        const verification = handlePreviewUiCommand(root, 'tree', {
          tab: tabA,
          after_file: relPath,
          revision: third.revision,
        });
        // Keep the selected page publishing the same receipts during the 5 s confirmation window.
        const heartbeat =
          lastOk === undefined ? delay(2500).then(() => postSnapshot(tabA, receipts)) : undefined;
        const [result] = await Promise.all([verification, heartbeat]);
        expect(result).toMatchObject({
          ok: true,
          tab_id: tabA,
          hot_reload_status: status,
          hot_reload_event: lastOk === undefined ? null : ack(third, lastOk),
        });
      }
    );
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

  test('Lua bridge executes real hot-reload upvalue rebinding, source-scoped ui.json multi-instance reload, and clean ui.revert removeKeys', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const fengari = require('fengari') as {
      lua: Record<string, (...args: unknown[]) => unknown>;
      lauxlib: Record<string, (...args: unknown[]) => unknown>;
      lualib: { luaL_openlibs: (L: unknown) => void };
      to_luastring: (s: string) => Uint8Array;
      to_jsstring: (s: Uint8Array) => string;
    };
    const { lua, lauxlib, lualib, to_luastring, to_jsstring } = fengari;
    const L = lauxlib.luaL_newstate();
    lualib.luaL_openlibs(L);

    const runLua = (code: string, name = '=test'): string => {
      const loadStatus = lauxlib.luaL_loadbuffer(L, to_luastring(code), null, to_luastring(name));
      if (loadStatus !== lua.LUA_OK) {
        const err = to_jsstring(lua.lua_tolstring(L, -1) as Uint8Array);
        lua.lua_pop(L, 1);
        throw new Error(`Lua load error (${name}): ${err}`);
      }
      const callStatus = lua.lua_pcall(L, 0, 1, 0);
      if (callStatus !== lua.LUA_OK) {
        const err = to_jsstring(lua.lua_tolstring(L, -1) as Uint8Array);
        lua.lua_pop(L, 1);
        throw new Error(`Lua runtime error (${name}): ${err}`);
      }
      const out = lua.lua_isstring(L, -1)
        ? to_jsstring(lua.lua_tolstring(L, -1) as Uint8Array)
        : '';
      lua.lua_pop(L, 1);
      return out;
    };

    // Bridge JS JSON <-> Lua table for cjson.encode / cjson.decode inside the VM
    const pushJsValue = (val: unknown): void => {
      if (val === null || val === undefined) {
        lua.lua_pushnil(L);
      } else if (typeof val === 'boolean') {
        lua.lua_pushboolean(L, val);
      } else if (typeof val === 'number') {
        lua.lua_pushnumber(L, val);
      } else if (typeof val === 'string') {
        lua.lua_pushstring(L, to_luastring(val));
      } else if (Array.isArray(val)) {
        lua.lua_createtable(L, val.length, 0);
        for (let i = 0; i < val.length; i++) {
          pushJsValue(val[i]);
          lua.lua_rawseti(L, -2, i + 1);
        }
      } else if (typeof val === 'object') {
        lua.lua_createtable(L, 0, 0);
        for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
          lua.lua_pushstring(L, to_luastring(k));
          pushJsValue(v);
          lua.lua_rawset(L, -3);
        }
      } else {
        lua.lua_pushnil(L);
      }
    };

    const readLuaValue = (idx: number, depth = 0): unknown => {
      if (depth > 20) return null;
      const absIdx = (lua.lua_absindex as (L: unknown, idx: number) => number)(L, idx);
      const t = lua.lua_type(L, absIdx);
      if (t === lua.LUA_TNIL || t === lua.LUA_TNONE) return null;
      if (t === lua.LUA_TBOOLEAN) return Boolean(lua.lua_toboolean(L, absIdx));
      if (t === lua.LUA_TNUMBER) return lua.lua_tonumber(L, absIdx);
      if (t === lua.LUA_TSTRING) return to_jsstring(lua.lua_tolstring(L, absIdx) as Uint8Array);
      if (t === lua.LUA_TTABLE) {
        const len = lua.lua_rawlen(L, absIdx) as number;
        const obj: Record<string, unknown> = {};
        let count = 0;
        let allInt = true;
        lua.lua_pushnil(L);
        while (lua.lua_next(L, absIdx)) {
          const kt = lua.lua_type(L, -2);
          const k =
            kt === lua.LUA_TNUMBER
              ? String(lua.lua_tonumber(L, -2))
              : kt === lua.LUA_TSTRING
                ? to_jsstring(lua.lua_tolstring(L, -2) as Uint8Array)
                : null;
          const v = readLuaValue(-1, depth + 1);
          lua.lua_pop(L, 1);
          if (k !== null) {
            count++;
            if (kt !== lua.LUA_TNUMBER) allInt = false;
            obj[k] = v;
          }
        }
        if (allInt && count > 0 && count === len) {
          const arr: unknown[] = [];
          for (let i = 1; i <= len; i++) arr.push(obj[String(i)]);
          return arr;
        }
        return obj;
      }
      return null;
    };

    lua.lua_createtable(L, 0, 2);
    lua.lua_pushstring(L, to_luastring('decode'));
    lua.lua_pushjsfunction(L, () => {
      const raw = to_jsstring(lua.lua_tolstring(L, 1) as Uint8Array);
      pushJsValue(JSON.parse(raw));
      return 1;
    });
    lua.lua_rawset(L, -3);
    lua.lua_pushstring(L, to_luastring('encode'));
    lua.lua_pushjsfunction(L, () => {
      const val = readLuaValue(1);
      lua.lua_pushstring(L, to_luastring(JSON.stringify(val)));
      return 1;
    });
    lua.lua_rawset(L, -3);
    lua.lua_setglobal(L, to_luastring('cjson'));

    // Register bridge module in package.preload
    const loadBridge = lauxlib.luaL_loadbuffer(
      L,
      to_luastring(MAKER_LIVE_DEV_BRIDGE_LUA),
      null,
      to_luastring('@__maker_live_dev_bridge.lua')
    );
    expect(loadBridge).toBe(lua.LUA_OK);
    lua.lua_getglobal(L, to_luastring('package'));
    lua.lua_getfield(L, -1, to_luastring('preload'));
    lua.lua_pushvalue(L, -3);
    lua.lua_setfield(L, -2, to_luastring(LIVE_DEV_BRIDGE_MODULE));
    lua.lua_pop(L, 3);

    const summaryJson = runLua(`
      local memfs = {}
      function GetPlatform() return "Web" end
      FILE_READ = 1
      FILE_WRITE = 2
      function File(p, mode)
        return {
          IsOpen = function() return mode == FILE_WRITE or memfs[p] ~= nil end,
          ReadString = function() return memfs[p] or "" end,
          WriteString = function(_, s) memfs[p] = s end,
          Flush = function() end,
          Close = function() end,
        }
      end

      -- Yoga stubs to assert clean property clearing on ui.revert
      local yogaCalls = {}
      YGEdgeLeft, YGEdgeTop, YGEdgeRight, YGEdgeBottom = 1, 2, 3, 4
      YGUndefined = -9999
      YGPositionTypeRelative = 0
      function YGNodeStyleSetPosition(node, edge, val)
        yogaCalls[#yogaCalls + 1] = { fn = "pos", node = node, edge = edge, val = val }
      end
      function YGNodeStyleSetPositionType(node, ptype)
        yogaCalls[#yogaCalls + 1] = { fn = "posType", node = node, ptype = ptype }
      end

      local function makeWidget(id, extraProps, children)
        local props = { id = id }
        for k, v in pairs(extraProps or {}) do props[k] = v end
        local w = {
          _className = "Panel",
          props = props,
          children = children or {},
          node = "yg_" .. tostring(id),
          styleLog = {},
          layoutDirtyCount = 0,
          GetLayout = function() return { x = props.left or 10, y = props.top or 20, w = props.width or 100, h = props.height or 40 } end,
          SetStyle = function(self, s)
            self.styleLog[#self.styleLog + 1] = s
            for k, v in pairs(s) do self.props[k] = v end
          end,
          SetText = function(self, t) self.props.text = t end,
          MarkLayoutDirty = function(self) self.layoutDirtyCount = self.layoutDirtyCount + 1 end,
        }
        for _, ch in ipairs(w.children) do ch.parent = w end
        return w
      end

      local rootWidget = makeWidget("root", {}, {})
      local UI = {
        GetRoot = function() return rootWidget end,
        LoadJSON = function(resPath)
          local title = makeWidget("title", { text = "init:" .. resPath, left = 0 })
          local wrap = makeWidget("wrap_" .. resPath, {}, { title })
          rootWidget.children[#rootWidget.children + 1] = wrap
          wrap.parent = rootWidget
          return wrap
        end,
      }
      package.preload["urhox-libs/UI"] = function() return UI end

      -- Player class module for multi-reload upvalue rebinding test
      package.preload["game.Player"] = function()
        local Player = {}
        Player.__index = Player
        function Player.new(name)
          return setmetatable({ name = name }, Player)
        end
        function Player:greet()
          return "v1:" .. self.name
        end
        return Player
      end

      local Bridge = require("${LIVE_DEV_BRIDGE_MODULE}")
      Bridge.PreInit()

      local uiMod = require("urhox-libs/UI")
      local card1 = uiMod.LoadJSON("ui/card.ui.json")
      local card2 = uiMod.LoadJSON("ui/card.ui.json")
      local other = uiMod.LoadJSON("ui/other.ui.json")
      local luaWidget = makeWidget("title", { text = "pure_lua", left = 5 })
      rootWidget.children[#rootWidget.children + 1] = luaWidget
      local flexBtn = makeWidget("flex_btn", { width = 120 })
      rootWidget.children[#rootWidget.children + 1] = flexBtn
      flexBtn.parent = rootWidget

      local Player = require("game.Player")
      local p1 = Player.new("alpha")

      Bridge.Start()
      local tree1 = cjson.decode(memfs["maker-live-tree.json"])
      local flexNodeId = nil
      local function findByName(n, target)
        if not n then return nil end
        if n.name == target then return n.id end
        for _, c in ipairs(n.children or {}) do
          local f = findByName(c, target)
          if f then return f end
        end
        return nil
      end
      flexNodeId = findByName(tree1.root, "flex_btn")

      local cmdId = 0
      local function sendCmd(cmd)
        cmdId = cmdId + 1
        cmd.id = cmdId
        memfs["maker-live-cmd.json"] = cjson.encode({ commands = { cmd } })
        Bridge.Update(0.2)
        assert(cjson.decode(memfs["maker-live-tree.json"]).lastCmdId == cmdId)
      end

      -- 1) Hot reload Player to v2, instantiate p2 AFTER reload #1, then reload to v3
      sendCmd({
        type = "lua.hotreload",
        relPath = "scripts/game/Player.lua",
        content = [[
          local Player = {}
          Player.__index = Player
          function Player.new(name)
            return setmetatable({ name = name }, Player)
          end
          function Player:greet()
            return "v2:" .. self.name
          end
          return Player
        ]]
      })
      local p2 = Player.new("beta")
      local p2MtIsOldMod = (getmetatable(p2) == Player)
      local p2AfterV2 = p2:greet()

      sendCmd({
        type = "lua.hotreload",
        relPath = "scripts/game/Player.lua",
        content = [[
          local Player = {}
          Player.__index = Player
          function Player.new(name)
            return setmetatable({ name = name }, Player)
          end
          function Player:greet()
            return "v3:" .. self.name
          end
          return Player
        ]]
      })

      -- 2) Hot reload assets/ui/card.ui.json -> must update BOTH card instances, NOT other.ui.json or luaWidget
      card1.children[1].props.opacity = 0.5
      sendCmd({
        type = "ui_json.hotreload",
        relPath = "assets/ui/card.ui.json",
        revision = "test-revision",
        fileSeq = 17,
        previousContent = cjson.encode({
          id = "wrap",
          children = {
            { id = "title", props = { text = "old_card", left = 0, opacity = 1 } }
          }
        }),
        content = cjson.encode({
          id = "wrap",
          children = {
            { id = "title", props = { text = "updated_card", left = 42, opacity = 1 } }
          }
        })
      })
      local reload = cjson.decode(memfs["maker-live-tree.json"]).hotReloadEvents[3]
      assert(reload.seq == 17 and reload.revision == "test-revision" and reload.updatedWidgets == 2)
      assert(card1.children[1].props.opacity == 0.5)
      assert(card1.children[1].__makerPins == nil)
      sendCmd({
        type = "ui_json.hotreload",
        relPath = "assets/ui/card.ui.json",
        content = cjson.encode({ id = "wrap", children = {} })
      })
      assert(cjson.decode(memfs["maker-live-tree.json"]).hotReloadEvents[4].mode == "requires_restart")

      -- A successful instance must not replay an old authored value while another retries.
      local retry1 = uiMod.LoadJSON("ui/retry.ui.json").children[1]
      local retry2 = uiMod.LoadJSON("ui/retry.ui.json").children[1]
      local function retryReload(text, left, prevText, prevLeft)
        local function document(title, x)
          return cjson.encode({ id = "wrap", children = {{ id = "title", props = { text = title, left = x } }} })
        end
        sendCmd({
          type = "ui_json.hotreload",
          relPath = "assets/ui/retry.ui.json",
          previousContent = document(prevText, prevLeft),
          content = document(text, left),
        })
        local events = cjson.decode(memfs["maker-live-tree.json"]).hotReloadEvents
        return events[#events]
      end

      retry2.__makerPins = { text = "temporary" }
      local partial = retryReload("saved", 0, "initial", 0)
      assert(partial.mode == "style_error" and partial.updatedWidgets == 1)
      assert(retry1.props.text == "saved" and retry2.props.text == "init:ui/retry.ui.json")
      retry1:SetText("first instance game text")
      retry2.__makerPins = nil

      local recovered = retryReload("saved", 30, "saved", 0)
      assert(recovered.ok and recovered.updatedWidgets == 2)
      assert(retry1.props.left == 30 and retry2.props.left == 30)
      assert(retry1.props.text == "first instance game text", "retry replayed a previously applied text field")
      assert(retry2.props.text == "saved", "retry dropped the failed instance's pending text")

      retry2.__makerPins = { text = "temporary" }
      partial = retryReload("another save", 30, "saved", 30)
      assert(partial.mode == "style_error" and partial.updatedWidgets == 1)
      retry2:SetText("second instance game text")
      local reverted = retryReload("saved", 30, "another save", 30)
      assert(reverted.ok and reverted.updatedWidgets == 1)
      assert(retry1.props.text == "saved", "returning to the original source value was not applied")
      assert(retry2.props.text == "second instance game text")

      -- 3) Patch flexBtn adding position="absolute", left=88, top=99, width=160; then revert with removeKeys
      sendCmd({
        type = "ui.patch",
        nodeId = flexNodeId,
        props = { position = "absolute", left = 88, top = 99, width = 160 }
      })
      local patchedPos = flexBtn.props.position
      sendCmd({
        type = "ui.revert",
        nodeId = flexNodeId,
        props = { width = 120 },
        removeKeys = { "position", "left", "top" }
      })

      return cjson.encode({
        p1Greet = p1:greet(),
        p2AfterV2 = p2AfterV2,
        p2Greet = p2:greet(),
        p2MtIsOldMod = p2MtIsOldMod,
        card1Title = card1.children[1].props.text,
        card1Left = card1.children[1].props.left,
        card2Title = card2.children[1].props.text,
        card2Left = card2.children[1].props.left,
        otherTitle = other.children[1].props.text,
        otherLeft = other.children[1].props.left,
        luaTitle = luaWidget.props.text,
        luaLeft = luaWidget.props.left,
        patchedPos = patchedPos,
        revertedWidth = flexBtn.props.width,
        revertedHasPos = flexBtn.props.position ~= nil,
        revertedHasLeft = flexBtn.props.left ~= nil,
        revertedHasTop = flexBtn.props.top ~= nil,
        lastRevertStylePos = flexBtn.styleLog[#flexBtn.styleLog].position,
        dirtyCount = flexBtn.layoutDirtyCount,
        yogaCallCount = #yogaCalls,
      })
    `);

    const summary = JSON.parse(summaryJson);
    expect(summary).toMatchObject({
      p1Greet: 'v3:alpha',
      p2AfterV2: 'v2:beta',
      p2Greet: 'v3:beta',
      p2MtIsOldMod: true,
      card1Title: 'updated_card',
      card1Left: 42,
      card2Title: 'updated_card',
      card2Left: 42,
      otherTitle: 'init:ui/other.ui.json',
      otherLeft: 0,
      luaTitle: 'pure_lua',
      luaLeft: 5,
      patchedPos: 'absolute',
      revertedWidth: 120,
      revertedHasPos: false,
      revertedHasLeft: false,
      revertedHasTop: false,
      lastRevertStylePos: 'relative',
    });
    expect(summary.dirtyCount).toBeGreaterThanOrEqual(1);
    expect(summary.yogaCallCount).toBeGreaterThanOrEqual(3);
    expect(LIVE_UI_OVERLAY_JS).toContain('removeKeys');
    expect(LIVE_UI_OVERLAY_JS).toContain('revertProps');
  });
});
