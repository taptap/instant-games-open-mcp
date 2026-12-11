/**
 * Self-contained browser overlay injected into local Web Runtime preview pages.
 * Provides:
 *  1. Play-mode compact status pill + non-blocking Lua/.ui.json hot-reload toast notifications.
 *  2. Edit-mode 3-column UI workbench (hierarchy tree + interactive 8-handle SVG canvas overlay +
 *     inspector & AI prompt export) talking to Lua via Emscripten MEMFS (/tmp/maker-live-*.json).
 *  3. Automatic file-change polling (/ui-live/events) -> MEMFS command forwarding -> zero-restart hot reload.
 */

export const LIVE_UI_OVERLAY_CSS = `
:root {
  --mlui-bg: #11151d;
  --mlui-surface: #181e29;
  --mlui-surface-2: #212938;
  --mlui-border: rgba(148, 163, 184, 0.22);
  --mlui-text: #e2e8f0;
  --mlui-muted: #94a3b8;
  --mlui-accent: #38bdf8;
  --mlui-accent-strong: #0ea5e9;
  --mlui-green: #22c55e;
  --mlui-amber: #f59e0b;
  --mlui-red: #ef4444;
  --mlui-left-w: 264px;
  --mlui-right-w: 292px;
  --mlui-top-h: 44px;
}

/* Aspect-ratio letterbox stage framing: guarantees 100% full-screen visibility with zero clipping */
html.mlui-framed,
html.mlui-framed body,
html.mlui-editing,
html.mlui-editing body {
  background: #0b0e14 !important;
}

html.mlui-framed {
  --mlui-vp-w: 1920;
  --mlui-vp-h: 1080;
  --mlui-stage-x: 0px;
  --mlui-stage-y: 0px;
  --mlui-stage-w: 100vw;
  --mlui-stage-h: 100vh;
  --mlui-stage-h: 100dvh;
}

html.mlui-framed.mlui-editing {
  --mlui-stage-x: calc(var(--mlui-left-w) + 12px);
  --mlui-stage-y: calc(var(--mlui-top-h) + 12px);
  --mlui-stage-w: calc(100vw - var(--mlui-left-w) - var(--mlui-right-w) - 24px);
  --mlui-stage-h: calc(100vh - var(--mlui-top-h) - 24px);
  --mlui-stage-h: calc(100dvh - var(--mlui-top-h) - 24px);
}

html.mlui-framed #canvas,
html.mlui-framed.urhox-portrait-canvas #canvas {
  --mlui-fit-w: min(var(--mlui-stage-w), calc(var(--mlui-stage-h) * var(--mlui-vp-w) / var(--mlui-vp-h)));
  --mlui-fit-h: min(var(--mlui-stage-h), calc(var(--mlui-stage-w) * var(--mlui-vp-h) / var(--mlui-vp-w)));
  position: fixed !important;
  inset: auto !important;
  margin: 0 !important;
  width: var(--mlui-fit-w) !important;
  height: var(--mlui-fit-h) !important;
  left: calc(var(--mlui-stage-x) + (var(--mlui-stage-w) - var(--mlui-fit-w)) / 2) !important;
  top: calc(var(--mlui-stage-y) + (var(--mlui-stage-h) - var(--mlui-fit-h)) / 2) !important;
  border-radius: 4px;
  box-shadow: 0 0 0 1px rgba(148, 163, 184, 0.28), 0 12px 36px rgba(0, 0, 0, 0.55);
}

/* Fill mode inside Edit Mode */
html.mlui-editing:not(.mlui-framed) #canvas,
html.mlui-editing:not(.mlui-framed).urhox-portrait-canvas #canvas {
  position: fixed !important;
  top: var(--mlui-top-h) !important;
  left: var(--mlui-left-w) !important;
  width: calc(100vw - var(--mlui-left-w) - var(--mlui-right-w)) !important;
  height: calc(100vh - var(--mlui-top-h)) !important;
  height: calc(100dvh - var(--mlui-top-h)) !important;
  margin: 0 !important;
  inset: auto !important;
}

.mlui-select {
  appearance: auto;
  background: var(--mlui-surface-2);
  border: 1px solid var(--mlui-border);
  color: var(--mlui-text);
  border-radius: 6px;
  padding: 3px 6px;
  font-size: 11.5px;
  height: 26px;
  max-width: 196px;
  cursor: pointer;
  outline: none;
}

.mlui-select:hover,
.mlui-select:focus {
  border-color: var(--mlui-accent);
}

.mlui-select option,
.mlui-select optgroup {
  background: var(--mlui-bg);
  color: var(--mlui-text);
}

.mlui-pill-sep {
  width: 1px;
  height: 14px;
  background: rgba(148, 163, 184, 0.25);
  flex: none;
}

#mlui-root {
  font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Segoe UI", Roboto, sans-serif;
  font-size: 12px;
  color: var(--mlui-text);
  line-height: 1.4;
}

#mlui-root * {
  box-sizing: border-box;
}

/* Play-mode floating pill */
#mlui-pill {
  position: fixed;
  top: 12px;
  right: 14px;
  z-index: 99990;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 5px 10px;
  border-radius: 999px;
  background: rgba(17, 21, 29, 0.86);
  border: 1px solid rgba(148, 163, 184, 0.28);
  backdrop-filter: blur(10px);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35);
  color: var(--mlui-text);
  pointer-events: auto;
}

html.mlui-editing #mlui-pill,
html.mlui-editing .fab-overlay {
  display: none !important;
}

.mlui-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--mlui-green);
  box-shadow: 0 0 8px rgba(34, 197, 94, 0.7);
  flex: none;
}

.mlui-dot.warn {
  background: var(--mlui-amber);
  box-shadow: 0 0 8px rgba(245, 158, 11, 0.7);
}

.mlui-dot.err {
  background: var(--mlui-red);
  box-shadow: 0 0 8px rgba(239, 68, 68, 0.7);
}

.mlui-pill-label {
  font-size: 11px;
  color: var(--mlui-muted);
  white-space: nowrap;
}

.mlui-btn {
  appearance: none;
  border: 1px solid var(--mlui-border);
  background: var(--mlui-surface-2);
  color: var(--mlui-text);
  border-radius: 6px;
  padding: 4px 10px;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
  transition: background 0.14s, border-color 0.14s, color 0.14s;
}

.mlui-btn:hover {
  background: #2b3548;
  border-color: rgba(148, 163, 184, 0.45);
}

.mlui-btn.primary {
  background: var(--mlui-accent-strong);
  border-color: var(--mlui-accent);
  color: #06131f;
  font-weight: 600;
}

.mlui-btn.primary:hover {
  background: var(--mlui-accent);
}

.mlui-btn.active {
  background: rgba(56, 189, 248, 0.2);
  border-color: var(--mlui-accent);
  color: #bae6fd;
}

.mlui-btn.danger {
  color: #fca5a5;
  border-color: rgba(239, 68, 68, 0.35);
}

.mlui-btn.danger:hover {
  background: rgba(239, 68, 68, 0.18);
}

.mlui-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.mlui-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 17px;
  height: 17px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--mlui-amber);
  color: #1c1304;
  font-size: 10px;
  font-weight: 700;
}

/* Hot reload toast stack */
#mlui-toasts {
  position: fixed;
  top: 52px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 99996;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  pointer-events: none;
  max-width: min(560px, calc(100vw - 32px));
}

html:not(.mlui-editing) #mlui-toasts {
  top: 14px;
}

.mlui-toast {
  pointer-events: auto;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  border-radius: 8px;
  background: rgba(17, 21, 29, 0.94);
  border: 1px solid var(--mlui-border);
  box-shadow: 0 10px 26px rgba(0, 0, 0, 0.45);
  color: var(--mlui-text);
  font-size: 12px;
  user-select: text;
}

.mlui-toast.ok {
  border-color: rgba(34, 197, 94, 0.55);
}

.mlui-toast.warn {
  border-color: rgba(245, 158, 11, 0.6);
}

.mlui-toast.err {
  border-color: rgba(239, 68, 68, 0.7);
  background: rgba(40, 14, 18, 0.96);
}

.mlui-toast-msg {
  word-break: break-word;
  max-height: 90px;
  overflow-y: auto;
}

.mlui-toast-close {
  background: transparent;
  border: none;
  color: var(--mlui-muted);
  cursor: pointer;
  font-size: 14px;
  padding: 0 2px;
}

/* Workbench shell (only visible in edit mode) */
#mlui-workbench {
  display: none;
}

html.mlui-editing #mlui-workbench {
  display: block;
}

#mlui-topbar {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  height: var(--mlui-top-h);
  z-index: 99985;
  background: var(--mlui-bg);
  border-bottom: 1px solid var(--mlui-border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 12px;
  gap: 10px;
}

.mlui-topbar-group {
  display: flex;
  align-items: center;
  gap: 6px;
}

.mlui-brand {
  font-weight: 700;
  color: #f8fafc;
  font-size: 13px;
  letter-spacing: 0.2px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-right: 4px;
}

#mlui-left,
#mlui-right {
  position: fixed;
  top: var(--mlui-top-h);
  bottom: 0;
  z-index: 99980;
  background: var(--mlui-bg);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  touch-action: auto;
  user-select: text;
}

#mlui-left {
  left: 0;
  width: var(--mlui-left-w);
  border-right: 1px solid var(--mlui-border);
}

#mlui-right {
  right: 0;
  width: var(--mlui-right-w);
  border-left: 1px solid var(--mlui-border);
}

.mlui-panel-head {
  padding: 8px 10px;
  background: var(--mlui-surface);
  border-bottom: 1px solid var(--mlui-border);
  display: flex;
  flex-direction: column;
  gap: 6px;
  flex: none;
}

.mlui-panel-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-weight: 600;
  color: #f1f5f9;
}

.mlui-input {
  width: 100%;
  background: #0d1118;
  border: 1px solid var(--mlui-border);
  border-radius: 5px;
  color: var(--mlui-text);
  padding: 5px 8px;
  font-size: 12px;
  outline: none;
  user-select: text;
}

.mlui-input:focus {
  border-color: var(--mlui-accent);
}

.mlui-filters {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 11px;
  color: var(--mlui-muted);
}

.mlui-filters label {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
}

#mlui-tree {
  flex: 1;
  overflow-y: auto;
  padding: 6px 4px;
}

.mlui-tree-row {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 3px 6px;
  border-radius: 4px;
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.mlui-tree-row:hover {
  background: rgba(148, 163, 184, 0.12);
}

.mlui-tree-row.selected {
  background: rgba(56, 189, 248, 0.22);
  color: #f8fafc;
}

.mlui-tree-row.dim {
  opacity: 0.48;
}

.mlui-chevron {
  width: 14px;
  text-align: center;
  color: var(--mlui-muted);
  flex: none;
  font-size: 10px;
}

.mlui-type-tag {
  font-size: 10px;
  padding: 1px 4px;
  border-radius: 3px;
  background: rgba(148, 163, 184, 0.16);
  color: #bae6fd;
  flex: none;
}

.mlui-node-label {
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--mlui-text);
}

.mlui-dirty-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--mlui-amber);
  margin-left: auto;
  flex: none;
}

/* Right Inspector */
#mlui-inspector {
  flex: 1;
  overflow-y: auto;
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.mlui-card {
  background: var(--mlui-surface);
  border: 1px solid var(--mlui-border);
  border-radius: 8px;
  padding: 9px 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.mlui-card-title {
  font-size: 11px;
  font-weight: 600;
  color: var(--mlui-muted);
  text-transform: uppercase;
  letter-spacing: 0.4px;
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.mlui-kv {
  font-size: 11px;
  color: var(--mlui-muted);
  word-break: break-all;
}

.mlui-kv code {
  color: #7dd3fc;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
}

.mlui-grid2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}

.mlui-field {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.mlui-field label {
  font-size: 11px;
  color: var(--mlui-muted);
}

.mlui-edits-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 200px;
  overflow-y: auto;
}

.mlui-edit-item {
  background: #10151f;
  border: 1px solid var(--mlui-border);
  border-radius: 6px;
  padding: 6px 8px;
  font-size: 11px;
}

.mlui-edit-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-weight: 600;
  color: #f1f5f9;
  margin-bottom: 3px;
}

.mlui-edit-diff {
  color: var(--mlui-muted);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10.5px;
  word-break: break-all;
}

.mlui-empty {
  color: var(--mlui-muted);
  font-size: 12px;
  text-align: center;
  padding: 20px 10px;
}

/* Canvas interactive SVG overlay */
#mlui-stage-overlay {
  position: fixed;
  z-index: 99975;
  pointer-events: auto;
  display: none;
  overflow: visible;
}

html.mlui-editing #mlui-stage-overlay {
  display: block;
}

#mlui-stage-svg {
  width: 100%;
  height: 100%;
  display: block;
  overflow: visible;
}

#mlui-layer-badge {
  position: fixed;
  z-index: 99982;
  padding: 2px 7px;
  border-radius: 4px;
  background: rgba(14, 165, 233, 0.94);
  color: #04131f;
  font-weight: 700;
  font-size: 11px;
  pointer-events: none;
  display: none;
  white-space: nowrap;
  box-shadow: 0 3px 10px rgba(0, 0, 0, 0.35);
}
`;

export const LIVE_UI_OVERLAY_JS = `(() => {
  'use strict';
  if (window.__MAKER_LIVE_UI__) return;

  const CMD_FILE = 'maker-live-cmd.json';
  const TREE_FILE = 'maker-live-tree.json';
  let resolvedChannelDir = null;
  const HANDLE_DIRS = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
  const HANDLE_CURSORS = {
    nw: 'nwse-resize',
    n: 'ns-resize',
    ne: 'nesw-resize',
    e: 'ew-resize',
    se: 'nwse-resize',
    s: 'ns-resize',
    sw: 'nesw-resize',
    w: 'ew-resize',
  };
  const CONTAINER_TYPES = new Set(['Widget', 'Panel', 'UIElement', 'View', 'Container', 'Box']);

  const VIEWPORT_STORAGE_KEY = 'maker_live_viewport_v1';
  const VIEWPORT_GROUPS = [
    {
      group: '标准比例',
      items: [
        { id: '1080p', label: '1080p (16:9)', longEdge: 1920, shortEdge: 1080 },
        { id: '720p', label: '720p (16:9)', longEdge: 1280, shortEdge: 720 },
        { id: '2k', label: '2K QHD (16:9)', longEdge: 2560, shortEdge: 1440 },
        { id: '21x9', label: '21:9 全面屏', longEdge: 2520, shortEdge: 1080 },
      ],
    },
    {
      group: '主流 iPhone',
      items: [
        { id: 'iphone_16', label: 'iPhone 16 / 15', longEdge: 2556, shortEdge: 1179 },
        { id: 'iphone_16_pro', label: 'iPhone 16 Pro', longEdge: 2622, shortEdge: 1206 },
        { id: 'iphone_16_pro_max', label: 'iPhone 16 Pro Max', longEdge: 2868, shortEdge: 1320 },
        { id: 'iphone_se', label: 'iPhone SE (16:9)', longEdge: 1334, shortEdge: 750 },
      ],
    },
    {
      group: 'iPhone Duo / 平板',
      items: [
        { id: 'iphone_duo_outer', label: 'iPhone Duo 外屏', longEdge: 2088, shortEdge: 1080 },
        { id: 'iphone_duo_inner', label: 'iPhone Duo 展开内屏', longEdge: 2713, shortEdge: 1920 },
        { id: 'ipad_4x3', label: 'iPad (4:3)', longEdge: 2048, shortEdge: 1536 },
      ],
    },
    {
      group: '自适应',
      items: [{ id: 'fill', label: '铺满窗口 (Fill)', longEdge: 0, shortEdge: 0 }],
    },
  ];
  const VIEWPORT_PRESET_MAP = new Map();
  for (let g = 0; g < VIEWPORT_GROUPS.length; g++) {
    const items = VIEWPORT_GROUPS[g].items;
    for (let i = 0; i < items.length; i++) VIEWPORT_PRESET_MAP.set(items[i].id, items[i]);
  }

  function defaultProjectOrientation() {
    if (window.__MAKER_PREVIEW_META__ && window.__MAKER_PREVIEW_META__.orientation === 'portrait') {
      return 'portrait';
    }
    if (document.documentElement.classList.contains('urhox-portrait-canvas')) return 'portrait';
    return 'landscape';
  }

  function loadInitialViewportConfig() {
    const fallbackOrientation = defaultProjectOrientation();
    try {
      const raw = localStorage.getItem(VIEWPORT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && VIEWPORT_PRESET_MAP.has(parsed.preset)) {
          return {
            preset: parsed.preset,
            orientation:
              parsed.orientation === 'portrait' || parsed.orientation === 'landscape'
                ? parsed.orientation
                : fallbackOrientation,
          };
        }
      }
    } catch {}
    return { preset: '1080p', orientation: fallbackOrientation };
  }

  const initialVp = loadInitialViewportConfig();

  const state = {
    editing: false,
    frozen: false,
    snap: false,
    vpPreset: initialVp.preset,
    vpOrientation: initialVp.orientation,
    onlyVisible: true,
    hideContainers: false,
    search: '',
    tree: null,
    viewport: null,
    nodeById: new Map(),
    parentById: new Map(),
    depthById: new Map(),
    collapsed: new Set(),
    selectedId: null,
    hoveredId: null,
    pendingEdits: new Map(), // nodeId -> { nodeId, path, type, name, source, before, after, parentSize }
    nextCmdId: 1,
    lastFlushedCmdId: 0,
    commandLog: [],
    eventSeq: 0,
    seenHotReloadIds: new Set(),
    lastHotStatus: 'ready', // ready | warn | err
    drag: null,
    lastHit: { x: -999, y: -999, at: 0, list: [], index: 0 },
    lastPatchSentAt: 0,
    pendingPatchTimer: null,
    pendingPatchPayload: null,
    lastTreeRevision: -1,
    bridgeReady: false,
  };

  function el(tag, attrs, text) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const k of Object.keys(attrs)) {
        if (k === 'className') node.className = attrs[k];
        else if (k === 'style') Object.assign(node.style, attrs[k]);
        else node.setAttribute(k, attrs[k]);
      }
    }
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function getFS() {
    return window.Module && window.Module.FS ? window.Module.FS : null;
  }

  function findTreeDirInFS(fs) {
    if (resolvedChannelDir) {
      try {
        fs.stat(resolvedChannelDir + '/' + TREE_FILE);
        return resolvedChannelDir;
      } catch {
        resolvedChannelDir = null;
      }
    }
    const roots = ['/home/web_user', '/tmp', '/'];
    function search(dir, depth) {
      if (depth > 5) return null;
      let entries;
      try {
        entries = fs.readdir(dir);
      } catch {
        return null;
      }
      for (let i = 0; i < entries.length; i++) {
        if (entries[i] === TREE_FILE) return dir === '/' ? '' : dir;
      }
      for (let i = 0; i < entries.length; i++) {
        const name = entries[i];
        if (name === '.' || name === '..' || name === 'dev' || name === 'CoreData' || name === 'Res' || name === 'ShaderCache') continue;
        const child = (dir === '/' ? '' : dir) + '/' + name;
        try {
          const st = fs.stat(child);
          if ((st.mode & 0o170000) === 0o040000) {
            const found = search(child, depth + 1);
            if (found !== null) return found;
          }
        } catch {}
      }
      return null;
    }
    for (let i = 0; i < roots.length; i++) {
      const found = search(roots[i], 0);
      if (found !== null) {
        resolvedChannelDir = found;
        return found;
      }
    }
    return null;
  }

  function flushCommandsToFS() {
    const fs = getFS();
    if (!fs || !state.commandLog.length) return false;
    const latestId = state.commandLog[state.commandLog.length - 1].id;
    if (latestId <= state.lastFlushedCmdId) return false;
    const dir = findTreeDirInFS(fs);
    if (dir === null) return false;
    try {
      const cmdPath = dir + '/' + CMD_FILE;
      const payload = JSON.stringify({ commands: state.commandLog.slice(-60) }) + '\\0';
      const bytes = new TextEncoder().encode(payload);
      if (typeof fs.open === 'function' && typeof fs.write === 'function' && typeof fs.close === 'function') {
        const stream = fs.open(cmdPath, 'w');
        try {
          if (typeof fs.truncate === 'function') fs.truncate(cmdPath, 0);
          fs.write(stream, bytes, 0, bytes.length, 0);
        } finally {
          fs.close(stream);
        }
      } else {
        fs.writeFile(cmdPath, payload, { flags: 'w' });
      }
      state.lastFlushedCmdId = latestId;
      return true;
    } catch {
      return false;
    }
  }

  function sendCommand(cmd) {
    const entry = Object.assign({ id: state.nextCmdId++ }, cmd);
    state.commandLog.push(entry);
    if (state.commandLog.length > 80) state.commandLog.splice(0, state.commandLog.length - 80);
    flushCommandsToFS();
    return entry.id;
  }

  function readTreeFromFS() {
    const fs = getFS();
    if (!fs) return null;
    const dir = findTreeDirInFS(fs);
    if (dir === null) return null;
    try {
      const raw = fs.readFile(dir + '/' + TREE_FILE, { encoding: 'utf8' });
      if (!raw) return null;
      const cleaned = raw.replace(/\\0+$/g, '');
      return JSON.parse(cleaned);
    } catch {
      return null;
    }
  }

  // Toast notifications
  let toastContainer;
  let pillDot;
  let pillLabel;
  let pillCount;
  let editBtn;

  function setStatusDot(kind, label) {
    state.lastHotStatus = kind;
    if (pillDot) {
      pillDot.className = 'mlui-dot' + (kind === 'warn' ? ' warn' : kind === 'err' ? ' err' : '');
    }
    if (pillLabel && label) pillLabel.textContent = label;
  }

  function showToast(kind, message, opts) {
    if (!toastContainer) return;
    const item = el('div', { className: 'mlui-toast ' + kind });
    const dot = el('span', {
      className: 'mlui-dot' + (kind === 'warn' ? ' warn' : kind === 'err' ? ' err' : ''),
    });
    const text = el('div', { className: 'mlui-toast-msg' }, message);
    item.appendChild(dot);
    item.appendChild(text);
    if (opts && opts.reloadAction) {
      const reloadBtn = el('button', { className: 'mlui-btn primary', type: 'button' }, '刷新重开');
      reloadBtn.addEventListener('click', () => window.location.reload());
      item.appendChild(reloadBtn);
    }
    const closeBtn = el('button', { className: 'mlui-toast-close', type: 'button', title: '关闭' }, '×');
    closeBtn.addEventListener('click', () => item.remove());
    item.appendChild(closeBtn);
    toastContainer.appendChild(item);
    while (toastContainer.children.length > 4) toastContainer.firstChild.remove();
    const ttl = (opts && opts.ttl) || (kind === 'err' ? 12000 : kind === 'warn' ? 8000 : 4200);
    setTimeout(() => {
      if (item.parentNode) item.remove();
    }, ttl);
  }

  function formatPrompt(edits) {
    if (!edits.length) return '当前没有待应用的 UI 精调修改。';
    const lines = [
      '请将以下在 Maker Web 预览中实机微调好的 UI 坐标与尺寸同步回项目源码：',
      '要求：优先保持原有 Flex/响应式布局语义（尽量调整 width/height/margin/gap/left/top，不要粗暴把所有节点写死成 position="absolute"）；如对应界面使用 .ui.json 则直接更新该 .ui.json。',
      '',
    ];
    const BT = String.fromCharCode(96);
    edits.forEach((edit, idx) => {
      const loc =
        edit.source && edit.source.file && edit.source.line
          ? edit.source.file + ':' + edit.source.line
          : (edit.source && edit.source.file) || '运行时动态节点';
      const label = (edit.type || 'Widget') + (edit.name ? ' (' + edit.name + ')' : '');
      lines.push((idx + 1) + '. **' + label + '** — 源码定位：' + BT + loc + BT);
      if (edit.path) lines.push('   - 节点路径：' + BT + edit.path + BT);
      if (edit.parentSize) {
        lines.push('   - 父容器尺寸：' + edit.parentSize.w + ' × ' + edit.parentSize.h);
      }
      const diffs = Object.keys(edit.after).map((k) => {
        const prev = edit.before ? edit.before[k] : undefined;
        return prev !== undefined
          ? BT + k + BT + ': ' + JSON.stringify(prev) + ' → ' + JSON.stringify(edit.after[k])
          : BT + k + BT + ': ' + JSON.stringify(edit.after[k]);
      });
      lines.push('   - 目标修改：' + diffs.join('，'));
    });
    return lines.join('\\n');
  }

  function getEditsArray() {
    return Array.from(state.pendingEdits.values());
  }

  async function saveEditsToServer(silent) {
    const edits = getEditsArray();
    try {
      const res = await fetch('/ui-live/edits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ edits }),
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      if (!silent) {
        showToast('ok', '已保存 ' + data.count + ' 条 UI 精调记录到 .maker-preview/live-ui-edits.json');
      }
      return data;
    } catch (err) {
      if (!silent) showToast('err', '保存 UI 修改记录失败：' + (err && err.message ? err.message : String(err)));
      return null;
    }
  }

  function indexTree(node, parent, depth) {
    if (!node) return;
    state.nodeById.set(node.id, node);
    if (parent) state.parentById.set(node.id, parent);
    state.depthById.set(node.id, depth);
    const children = Array.isArray(node.children) ? node.children : [];
    for (let i = 0; i < children.length; i++) {
      indexTree(children[i], node, depth + 1);
    }
  }

  function getCanvas() {
    return document.getElementById('canvas');
  }

  function getCoordinateSpace() {
    const vp = state.viewport || {};
    const rootScreen = state.tree && state.tree.props && state.tree.props.$screen;
    const logicalW = (vp.width && vp.width > 0) ? vp.width : (rootScreen && rootScreen.w) || 1280;
    const logicalH = (vp.height && vp.height > 0) ? vp.height : (rootScreen && rootScreen.h) || 720;
    const physW = vp.physicalWidth || 0;
    const physH = vp.physicalHeight || 0;
    const screenIsPhysical =
      Boolean(rootScreen && physW > 0 && rootScreen.w > logicalW * 1.2);
    return {
      spaceW: screenIsPhysical ? physW : logicalW,
      spaceH: screenIsPhysical ? physH : logicalH,
      logicalW,
      logicalH,
    };
  }

  function nodeToOverlayRect(node, canvasRect) {
    const s = node && node.props && node.props.$screen;
    if (!s || !(s.w > 0) || !(s.h > 0) || !canvasRect || !(canvasRect.width > 0)) return null;
    const cs = getCoordinateSpace();
    const sx = canvasRect.width / cs.spaceW;
    const sy = canvasRect.height / cs.spaceH;
    return {
      x: s.x * sx,
      y: s.y * sy,
      w: s.w * sx,
      h: s.h * sy,
    };
  }

  function recordNodeEdit(node, patch) {
    if (!node) return;
    let rec = state.pendingEdits.get(node.id);
    if (!rec) {
      const parent = state.parentById.get(node.id);
      const pLayout = parent && parent.props && (parent.props.$layout || parent.props.$screen);
      const before = {};
      const layout = (node.props && node.props.$layout) || {};
      const srcProps = node.props || {};
      before.left = srcProps.left !== undefined ? srcProps.left : Math.round(layout.x || 0);
      before.top = srcProps.top !== undefined ? srcProps.top : Math.round(layout.y || 0);
      before.width = srcProps.width !== undefined ? srcProps.width : Math.round(layout.w || 0);
      before.height = srcProps.height !== undefined ? srcProps.height : Math.round(layout.h || 0);
      if (srcProps.opacity !== undefined) before.opacity = srcProps.opacity;
      if (srcProps.fontSize !== undefined) before.fontSize = srcProps.fontSize;
      if (srcProps.visible !== undefined) before.visible = srcProps.visible;
      if (srcProps.text !== undefined) before.text = srcProps.text;
      if (srcProps.title !== undefined) before.title = srcProps.title;
      if (srcProps.position !== undefined) before.position = srcProps.position;
      rec = {
        nodeId: node.id,
        path: node.path,
        type: node.type,
        name: node.name,
        source: node.source || {},
        before,
        after: {},
        ...(pLayout && pLayout.w > 0 ? { parentSize: { w: Math.round(pLayout.w), h: Math.round(pLayout.h) } } : {}),
      };
      state.pendingEdits.set(node.id, rec);
    }
    Object.assign(rec.after, patch);
    updatePendingBadge();
  }

  function applyPatchToNode(node, patch, throttle) {
    if (!node) return;
    recordNodeEdit(node, patch);
    if (!throttle) {
      sendCommand({ type: 'ui.patch', nodeId: node.id, props: patch });
      renderInspectorEdits();
      return;
    }
    const now = performance.now();
    if (now - state.lastPatchSentAt >= 36) {
      state.lastPatchSentAt = now;
      sendCommand({ type: 'ui.patch', nodeId: node.id, props: patch });
    } else {
      state.pendingPatchPayload = { nodeId: node.id, props: patch };
      if (!state.pendingPatchTimer) {
        state.pendingPatchTimer = setTimeout(() => {
          state.pendingPatchTimer = null;
          if (state.pendingPatchPayload) {
            state.lastPatchSentAt = performance.now();
            sendCommand({
              type: 'ui.patch',
              nodeId: state.pendingPatchPayload.nodeId,
              props: state.pendingPatchPayload.props,
            });
            state.pendingPatchPayload = null;
          }
        }, 36);
      }
    }
  }

  function revertNode(nodeId) {
    const rec = state.pendingEdits.get(nodeId);
    if (!rec) return;
    sendCommand({ type: 'ui.revert', nodeId, props: rec.before || {} });
    state.pendingEdits.delete(nodeId);
    updatePendingBadge();
    renderTree();
    renderInspector();
  }

  function revertAll() {
    for (const [nodeId, rec] of state.pendingEdits.entries()) {
      sendCommand({ type: 'ui.revert', nodeId, props: rec.before || {} });
    }
    state.pendingEdits.clear();
    updatePendingBadge();
    renderTree();
    renderInspector();
    showToast('ok', '已还原全部未保存的 UI 精调修改');
  }

  // DOM References for workbench
  let treeEl;
  let inspectorEl;
  let overlayEl;
  let svgEl;
  let layerBadgeEl;
  let freezeBtn;
  let snapBtn;
  let undoAllBtn;
  let copyPromptBtn;
  let saveEditsBtn;

  function updatePendingBadge() {
    const n = state.pendingEdits.size;
    if (pillCount) {
      pillCount.textContent = String(n);
      pillCount.style.display = n > 0 ? 'inline-flex' : 'none';
    }
    if (undoAllBtn) undoAllBtn.disabled = n === 0;
    if (copyPromptBtn) copyPromptBtn.disabled = n === 0;
    if (saveEditsBtn) saveEditsBtn.disabled = n === 0;
  }

  function syncOverlayPosition() {
    if (!overlayEl) return;
    const canvas = getCanvas();
    if (!canvas || !state.editing) return;
    const r = canvas.getBoundingClientRect();
    overlayEl.style.left = r.left + 'px';
    overlayEl.style.top = r.top + 'px';
    overlayEl.style.width = r.width + 'px';
    overlayEl.style.height = r.height + 'px';
    renderSvgOverlay();
  }

  function setEditing(next) {
    const enabled = Boolean(next);
    if (state.editing === enabled) return;
    state.editing = enabled;
    document.documentElement.classList.toggle('mlui-editing', enabled);
    sendCommand({ type: 'ui.external_mode', enabled });
    if (!enabled) {
      state.frozen = false;
      if (freezeBtn) freezeBtn.classList.remove('active');
      if (layerBadgeEl) layerBadgeEl.style.display = 'none';
    }
    // Notify UrhoX WebGL canvas of viewport resize.
    setTimeout(() => {
      window.dispatchEvent(new Event('resize'));
      syncOverlayPosition();
      if (enabled) {
        renderTree();
        renderInspector();
      }
    }, 30);
  }

  function toggleFreeze() {
    state.frozen = !state.frozen;
    sendCommand({ type: 'ui.freeze', frozen: state.frozen });
    if (freezeBtn) {
      freezeBtn.classList.toggle('active', state.frozen);
      freezeBtn.textContent = state.frozen ? '▶ 恢复交互' : '⏸ 冻结画面';
    }
  }

  function selectNode(nodeId, scrollIntoView) {
    state.selectedId = nodeId || null;
    renderTree();
    renderInspector();
    renderSvgOverlay();
    if (scrollIntoView && nodeId && treeEl) {
      const target = treeEl.querySelector('[data-node-id="' + CSS.escape(nodeId) + '"]');
      if (target && target.scrollIntoView) target.scrollIntoView({ block: 'nearest' });
    }
  }

  function nodeMatchesSearch(node, q) {
    if (!q) return true;
    const hay = [
      node.name,
      node.type,
      node.path,
      node.props && node.props.id,
      node.props && node.props.text,
      node.props && node.props.title,
      node.source && node.source.file,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return hay.indexOf(q) !== -1;
  }

  function isPureContainer(node) {
    if (!CONTAINER_TYPES.has(node.type)) return false;
    const p = node.props || {};
    return !p.id && !p.text && !p.title && Array.isArray(node.children) && node.children.length > 0;
  }

  function renderTree() {
    if (!treeEl || !state.editing) return;
    treeEl.innerHTML = '';
    if (!state.tree) {
      treeEl.appendChild(el('div', { className: 'mlui-empty' }, '等待游戏 UI 树就绪…（需使用 urhox-libs/UI）'));
      return;
    }
    const q = state.search.trim().toLowerCase();
    const frag = document.createDocumentFragment();

    function hasMatchingDescendant(node) {
      if (state.onlyVisible && node.visible === false) return false;
      if (nodeMatchesSearch(node, q)) return true;
      const children = Array.isArray(node.children) ? node.children : [];
      for (let i = 0; i < children.length; i++) {
        if (hasMatchingDescendant(children[i])) return true;
      }
      return false;
    }

    function visitInto(node, depth, out) {
      if (state.onlyVisible && node.visible === false) return;
      if (q && !hasMatchingDescendant(node)) return;
      const children = Array.isArray(node.children) ? node.children : [];
      if (state.hideContainers && isPureContainer(node) && !q) {
        for (let i = 0; i < children.length; i++) visitInto(children[i], depth, out);
        return;
      }
      const collapsed = !q && state.collapsed.has(node.id);
      const row = el('div', {
        className:
          'mlui-tree-row' +
          (state.selectedId === node.id ? ' selected' : '') +
          (node.visible === false ? ' dim' : ''),
        'data-node-id': node.id,
      });
      row.style.paddingLeft = (6 + depth * 12) + 'px';
      const chevron = el(
        'span',
        { className: 'mlui-chevron' },
        children.length ? (collapsed ? '▸' : '▾') : '·'
      );
      if (children.length) {
        chevron.addEventListener('click', (ev) => {
          ev.stopPropagation();
          if (state.collapsed.has(node.id)) state.collapsed.delete(node.id);
          else state.collapsed.add(node.id);
          renderTree();
        });
      }
      row.appendChild(chevron);
      row.appendChild(el('span', { className: 'mlui-type-tag' }, node.type || 'Widget'));
      row.appendChild(el('span', { className: 'mlui-node-label' }, node.name || node.type || 'Widget'));
      if (state.pendingEdits.has(node.id)) {
        row.appendChild(el('span', { className: 'mlui-dirty-dot', title: '已微调' }));
      }
      row.addEventListener('click', () => selectNode(node.id, false));
      row.addEventListener('mouseenter', () => {
        state.hoveredId = node.id;
        renderSvgOverlay();
      });
      row.addEventListener('mouseleave', () => {
        if (state.hoveredId === node.id) {
          state.hoveredId = null;
          renderSvgOverlay();
        }
      });
      out.appendChild(row);
      if (!collapsed) {
        for (let i = 0; i < children.length; i++) visitInto(children[i], depth + 1, out);
      }
    }

    visitInto(state.tree, 0, frag);
    if (!frag.childNodes.length) {
      treeEl.appendChild(el('div', { className: 'mlui-empty' }, '没有匹配的 UI 控件'));
    } else {
      treeEl.appendChild(frag);
    }
  }

  function renderInspectorEdits() {
    const box = document.getElementById('mlui-edits-box');
    if (!box) return;
    box.innerHTML = '';
    const edits = getEditsArray();
    if (!edits.length) {
      box.appendChild(el('div', { className: 'mlui-empty' }, '拖拽画面控件或改右侧数值，即刻生效'));
      return;
    }
    edits.forEach((edit) => {
      const item = el('div', { className: 'mlui-edit-item' });
      const head = el('div', { className: 'mlui-edit-head' });
      const title = el('span', null, (edit.type || 'Widget') + (edit.name ? ' · ' + edit.name : ''));
      title.style.cursor = 'pointer';
      title.addEventListener('click', () => selectNode(edit.nodeId, true));
      const rev = el('button', { className: 'mlui-btn danger', type: 'button' }, '还原');
      rev.style.padding = '1px 6px';
      rev.style.fontSize = '10px';
      rev.addEventListener('click', () => revertNode(edit.nodeId));
      head.appendChild(title);
      head.appendChild(rev);
      item.appendChild(head);
      const diffParts = Object.keys(edit.after).map((k) => {
        const beforeVal = edit.before ? edit.before[k] : undefined;
        return beforeVal !== undefined
          ? k + ': ' + JSON.stringify(beforeVal) + '→' + JSON.stringify(edit.after[k])
          : k + ': ' + JSON.stringify(edit.after[k]);
      });
      item.appendChild(el('div', { className: 'mlui-edit-diff' }, diffParts.join(', ')));
      box.appendChild(item);
    });
  }

  function renderInspector() {
    if (!inspectorEl || !state.editing) return;
    inspectorEl.innerHTML = '';
    const node = state.selectedId ? state.nodeById.get(state.selectedId) : null;

    if (!node) {
      inspectorEl.appendChild(
        el(
          'div',
          { className: 'mlui-empty' },
          '在中间画面直接点选控件（同位置连续点可穿透遮挡层），或在左侧层级树中选择控件'
        )
      );
    } else {
      const props = node.props || {};
      const layout = props.$layout || { x: 0, y: 0, w: 0, h: 0 };
      const parent = state.parentById.get(node.id);
      const pending = state.pendingEdits.get(node.id);

      const metaCard = el('div', { className: 'mlui-card' });
      const metaHead = el('div', { className: 'mlui-card-title' });
      metaHead.appendChild(el('span', null, (node.type || 'Widget') + ' 定位'));
      const actions = el('div', { style: { display: 'flex', gap: '4px' } });
      if (parent) {
        const upBtn = el('button', { className: 'mlui-btn', type: 'button' }, '选父级');
        upBtn.style.padding = '2px 6px';
        upBtn.style.fontSize = '11px';
        upBtn.addEventListener('click', () => selectNode(parent.id, true));
        actions.appendChild(upBtn);
      }
      if (pending) {
        const revBtn = el('button', { className: 'mlui-btn danger', type: 'button' }, '还原');
        revBtn.style.padding = '2px 6px';
        revBtn.style.fontSize = '11px';
        revBtn.addEventListener('click', () => revertNode(node.id));
        actions.appendChild(revBtn);
      }
      metaHead.appendChild(actions);
      metaCard.appendChild(metaHead);

      const srcText =
        node.source && node.source.file
          ? node.source.file + (node.source.line ? ':' + node.source.line : '')
          : '运行时动态生成';
      const kv1 = el('div', { className: 'mlui-kv' });
      kv1.innerHTML = '源码：<code></code>';
      kv1.querySelector('code').textContent = srcText;
      metaCard.appendChild(kv1);

      const kv2 = el('div', { className: 'mlui-kv' });
      kv2.innerHTML = '路径：<code></code>';
      kv2.querySelector('code').textContent = node.path || node.id;
      metaCard.appendChild(kv2);
      inspectorEl.appendChild(metaCard);

      // Geometry card
      const geomCard = el('div', { className: 'mlui-card' });
      geomCard.appendChild(el('div', { className: 'mlui-card-title' }, '坐标与尺寸（逻辑 px · 支持方向键微调）'));
      const grid = el('div', { className: 'mlui-grid2' });

      const curLeft = Math.round(
        typeof props.left === 'number' ? props.left : (layout.x || 0)
      );
      const curTop = Math.round(
        typeof props.top === 'number' ? props.top : (layout.y || 0)
      );
      const curWidth = Math.round(
        typeof props.width === 'number' ? props.width : (layout.w || 0)
      );
      const curHeight = Math.round(
        typeof props.height === 'number' ? props.height : (layout.h || 0)
      );

      function addNumField(label, key, value, step, minVal) {
        const f = el('div', { className: 'mlui-field' });
        f.appendChild(el('label', null, label));
        const input = el('input', {
          className: 'mlui-input',
          type: 'number',
          step: String(step || 1),
          value: String(value),
          'data-prop-key': key,
        });
        if (minVal !== undefined) input.min = String(minVal);
        input.addEventListener('change', () => {
          const num = Number(input.value);
          if (!Number.isFinite(num)) return;
          const patch = {};
          if (key === 'left' || key === 'top') {
            patch.position = 'absolute';
            patch.left = key === 'left' ? num : curLeft;
            patch.top = key === 'top' ? num : curTop;
          } else {
            patch[key] = key === 'width' || key === 'height' ? Math.max(4, num) : num;
          }
          applyPatchToNode(node, patch, false);
        });
        f.appendChild(input);
        grid.appendChild(f);
      }

      addNumField('X (left)', 'left', curLeft, 1);
      addNumField('Y (top)', 'top', curTop, 1);
      addNumField('W (width)', 'width', curWidth, 1, 4);
      addNumField('H (height)', 'height', curHeight, 1, 4);
      addNumField('透明度 (opacity)', 'opacity', props.opacity !== undefined ? props.opacity : 1, 0.05, 0);
      addNumField('字号 (fontSize)', 'fontSize', props.fontSize !== undefined ? props.fontSize : 16, 1, 6);
      geomCard.appendChild(grid);

      // Visible toggle + text edit
      const visRow = el('label', {
        style: { display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', fontSize: '12px' },
      });
      const visChk = el('input', { type: 'checkbox' });
      visChk.checked = node.visible !== false;
      visChk.addEventListener('change', () => {
        applyPatchToNode(node, { visible: visChk.checked }, false);
      });
      visRow.appendChild(visChk);
      visRow.appendChild(document.createTextNode('显示控件 (visible)'));
      geomCard.appendChild(visRow);

      if (typeof props.text === 'string' || typeof props.title === 'string') {
        const textKey = typeof props.text === 'string' ? 'text' : 'title';
        const tf = el('div', { className: 'mlui-field' });
        tf.appendChild(el('label', null, '文本 (' + textKey + ')'));
        const tInput = el('input', { className: 'mlui-input', type: 'text', value: props[textKey] });
        tInput.addEventListener('change', () => {
          const patch = {};
          patch[textKey] = tInput.value;
          applyPatchToNode(node, patch, false);
        });
        tf.appendChild(tInput);
        geomCard.appendChild(tf);
      }
      inspectorEl.appendChild(geomCard);
    }

    // Pending edits card
    const editsCard = el('div', { className: 'mlui-card' });
    editsCard.appendChild(
      el('div', { className: 'mlui-card-title' }, '待写回修改 (' + state.pendingEdits.size + ')')
    );
    const listBox = el('div', { id: 'mlui-edits-box', className: 'mlui-edits-list' });
    editsCard.appendChild(listBox);
    inspectorEl.appendChild(editsCard);
    renderInspectorEdits();
  }

  function svgElCreate(tag, attrs) {
    const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
    if (attrs) {
      for (const k of Object.keys(attrs)) n.setAttribute(k, String(attrs[k]));
    }
    return n;
  }

  function renderSvgOverlay() {
    if (!svgEl || !state.editing) return;
    svgEl.innerHTML = '';
    const canvas = getCanvas();
    if (!canvas) return;
    const canvasRect = canvas.getBoundingClientRect();
    if (!(canvasRect.width > 0 && canvasRect.height > 0)) return;

    // Hover outline
    if (state.hoveredId && state.hoveredId !== state.selectedId) {
      const hNode = state.nodeById.get(state.hoveredId);
      const hr = hNode ? nodeToOverlayRect(hNode, canvasRect) : null;
      if (hr) {
        svgEl.appendChild(
          svgElCreate('rect', {
            x: hr.x,
            y: hr.y,
            width: hr.w,
            height: hr.h,
            fill: 'rgba(56, 189, 248, 0.08)',
            stroke: '#38bdf8',
            'stroke-width': 1.5,
            'stroke-dasharray': '4 3',
            'pointer-events': 'none',
          })
        );
      }
    }

    // Selected outline + 8 handles
    const selNode = state.selectedId ? state.nodeById.get(state.selectedId) : null;
    const sr = selNode ? nodeToOverlayRect(selNode, canvasRect) : null;
    if (!sr) return;

    svgEl.appendChild(
      svgElCreate('rect', {
        x: sr.x,
        y: sr.y,
        width: sr.w,
        height: sr.h,
        fill: 'rgba(14, 165, 233, 0.12)',
        stroke: '#38bdf8',
        'stroke-width': 2,
        'pointer-events': 'none',
      })
    );

    // Dimension label
    const layout = (selNode.props && selNode.props.$layout) || {};
    const dimText =
      (selNode.name || selNode.type) +
      '  ' +
      Math.round(layout.w || 0) +
      '×' +
      Math.round(layout.h || 0);
    const labelY = sr.y > 22 ? sr.y - 6 : sr.y + sr.h + 14;
    const labelBg = svgElCreate('rect', {
      x: Math.max(0, sr.x),
      y: labelY - 12,
      width: Math.min(260, dimText.length * 7 + 12),
      height: 16,
      rx: 3,
      fill: '#0284c7',
      'pointer-events': 'none',
    });
    const labelTxt = svgElCreate('text', {
      x: Math.max(0, sr.x) + 6,
      y: labelY,
      fill: '#ffffff',
      'font-size': 11,
      'font-family': 'ui-monospace, SFMono-Regular, Menlo, monospace',
      'pointer-events': 'none',
    });
    labelTxt.textContent = dimText;
    svgEl.appendChild(labelBg);
    svgEl.appendChild(labelTxt);

    const handleCoords = {
      nw: [sr.x, sr.y],
      n: [sr.x + sr.w / 2, sr.y],
      ne: [sr.x + sr.w, sr.y],
      e: [sr.x + sr.w, sr.y + sr.h / 2],
      se: [sr.x + sr.w, sr.y + sr.h],
      s: [sr.x + sr.w / 2, sr.y + sr.h],
      sw: [sr.x, sr.y + sr.h],
      w: [sr.x, sr.y + sr.h / 2],
    };

    for (let i = 0; i < HANDLE_DIRS.length; i++) {
      const dir = HANDLE_DIRS[i];
      const pt = handleCoords[dir];
      const h = svgElCreate('rect', {
        x: pt[0] - 4.5,
        y: pt[1] - 4.5,
        width: 9,
        height: 9,
        rx: 2,
        fill: '#ffffff',
        stroke: '#0284c7',
        'stroke-width': 1.5,
        'data-handle': dir,
        style: 'cursor:' + HANDLE_CURSORS[dir],
      });
      svgEl.appendChild(h);
    }
  }

  function hitTest(overlayX, overlayY) {
    const canvas = getCanvas();
    if (!canvas || !state.tree) return [];
    const canvasRect = canvas.getBoundingClientRect();
    const canvasArea = Math.max(1, canvasRect.width * canvasRect.height);
    const hits = [];

    for (const node of state.nodeById.values()) {
      if (node.visible === false) continue;
      const r = nodeToOverlayRect(node, canvasRect);
      if (!r) continue;
      if (overlayX >= r.x && overlayX <= r.x + r.w && overlayY >= r.y && overlayY <= r.y + r.h) {
        const areaRatio = (r.w * r.h) / canvasArea;
        const isShell = areaRatio > 0.72 && Array.isArray(node.children) && node.children.length > 0;
        hits.push({
          node,
          area: r.w * r.h,
          areaRatio,
          isShell,
          depth: state.depthById.get(node.id) || 0,
        });
      }
    }

    const hasSmall = hits.some((h) => h.areaRatio < 0.28);
    hits.sort((a, b) => {
      if (hasSmall && a.isShell !== b.isShell) return a.isShell ? 1 : -1;
      if (a.depth !== b.depth) return b.depth - a.depth;
      return a.area - b.area;
    });
    return hits.map((h) => h.node);
  }

  function startPointerInteraction(ev) {
    if (!state.editing || ev.button !== 0) return;
    const canvas = getCanvas();
    if (!canvas) return;
    const canvasRect = canvas.getBoundingClientRect();
    const ox = ev.clientX - canvasRect.left;
    const oy = ev.clientY - canvasRect.top;

    // 1. Check resize handle first
    const handleDir = ev.target && ev.target.getAttribute ? ev.target.getAttribute('data-handle') : null;
    if (handleDir && state.selectedId) {
      const node = state.nodeById.get(state.selectedId);
      if (node) {
        const layout = (node.props && node.props.$layout) || { x: 0, y: 0, w: 40, h: 40 };
        state.drag = {
          mode: 'resize',
          dir: handleDir,
          node,
          startClientX: ev.clientX,
          startClientY: ev.clientY,
          startLeft: typeof node.props.left === 'number' ? node.props.left : (layout.x || 0),
          startTop: typeof node.props.top === 'number' ? node.props.top : (layout.y || 0),
          startW: typeof node.props.width === 'number' ? node.props.width : (layout.w || 40),
          startH: typeof node.props.height === 'number' ? node.props.height : (layout.h || 40),
          moved: false,
        };
        ev.preventDefault();
        return;
      }
    }

    // 2. Hit test with click-through layer cycling
    const candidates = hitTest(ox, oy);
    if (!candidates.length) {
      selectNode(null, false);
      if (layerBadgeEl) layerBadgeEl.style.display = 'none';
      return;
    }

    const now = performance.now();
    const sameSpot =
      Math.hypot(ox - state.lastHit.x, oy - state.lastHit.y) <= 6 &&
      now - state.lastHit.at <= 1200 &&
      state.lastHit.list.length > 1;
    let chosen;
    let idx = 0;
    if (sameSpot) {
      idx = (state.lastHit.index + 1) % candidates.length;
      chosen = candidates[idx];
    } else {
      chosen = candidates[0];
    }
    state.lastHit = { x: ox, y: oy, at: now, list: candidates, index: idx };
    selectNode(chosen.id, true);

    if (layerBadgeEl) {
      if (candidates.length > 1) {
        layerBadgeEl.textContent = (idx + 1) + '/' + candidates.length + ' 层 · 同位再点穿透';
        layerBadgeEl.style.left = Math.min(window.innerWidth - 180, ev.clientX + 12) + 'px';
        layerBadgeEl.style.top = Math.max(50, ev.clientY - 26) + 'px';
        layerBadgeEl.style.display = 'block';
      } else {
        layerBadgeEl.style.display = 'none';
      }
    }

    // Begin drag-to-move
    const layout = (chosen.props && chosen.props.$layout) || { x: 0, y: 0, w: 40, h: 40 };
    state.drag = {
      mode: 'move',
      node: chosen,
      startClientX: ev.clientX,
      startClientY: ev.clientY,
      startLeft: typeof chosen.props.left === 'number' ? chosen.props.left : (layout.x || 0),
      startTop: typeof chosen.props.top === 'number' ? chosen.props.top : (layout.y || 0),
      startW: typeof chosen.props.width === 'number' ? chosen.props.width : (layout.w || 40),
      startH: typeof chosen.props.height === 'number' ? chosen.props.height : (layout.h || 40),
      moved: false,
    };
    ev.preventDefault();
  }

  function onPointerMove(ev) {
    if (!state.editing) return;
    const canvas = getCanvas();
    if (!canvas) return;
    const canvasRect = canvas.getBoundingClientRect();

    if (!state.drag) {
      if (ev.target === overlayEl || (svgEl && svgEl.contains(ev.target))) {
        const hits = hitTest(ev.clientX - canvasRect.left, ev.clientY - canvasRect.top);
        const nextHover = hits.length ? hits[0].id : null;
        if (nextHover !== state.hoveredId) {
          state.hoveredId = nextHover;
          renderSvgOverlay();
        }
      }
      return;
    }

    const dxCss = ev.clientX - state.drag.startClientX;
    const dyCss = ev.clientY - state.drag.startClientY;
    if (!state.drag.moved && Math.hypot(dxCss, dyCss) < 3) return;
    state.drag.moved = true;

    const cs = getCoordinateSpace();
    const dx = dxCss * (cs.logicalW / Math.max(1, canvasRect.width));
    const dy = dyCss * (cs.logicalH / Math.max(1, canvasRect.height));
    const snap = (v) => (state.snap && !ev.shiftKey ? Math.round(v / 10) * 10 : Math.round(v));

    if (state.drag.mode === 'move') {
      const nextLeft = snap(state.drag.startLeft + dx);
      const nextTop = snap(state.drag.startTop + dy);
      applyPatchToNode(
        state.drag.node,
        {
          position: 'absolute',
          left: nextLeft,
          top: nextTop,
        },
        true
      );
    } else if (state.drag.mode === 'resize') {
      let left = state.drag.startLeft;
      let top = state.drag.startTop;
      let width = state.drag.startW;
      let height = state.drag.startH;
      const d = state.drag.dir;
      if (d.indexOf('e') !== -1) width = Math.max(4, snap(state.drag.startW + dx));
      if (d.indexOf('s') !== -1) height = Math.max(4, snap(state.drag.startH + dy));
      if (d.indexOf('w') !== -1) {
        const newLeft = snap(state.drag.startLeft + dx);
        const newW = Math.max(4, state.drag.startW + (state.drag.startLeft - newLeft));
        left = state.drag.startLeft + (state.drag.startW - newW);
        width = newW;
      }
      if (d.indexOf('n') !== -1) {
        const newTop = snap(state.drag.startTop + dy);
        const newH = Math.max(4, state.drag.startH + (state.drag.startTop - newTop));
        top = state.drag.startTop + (state.drag.startH - newH);
        height = newH;
      }
      applyPatchToNode(
        state.drag.node,
        {
          position: 'absolute',
          left,
          top,
          width,
          height,
        },
        true
      );
    }
  }

  function onPointerUp() {
    if (!state.drag) return;
    const wasMoved = state.drag.moved;
    state.drag = null;
    if (wasMoved) {
      renderInspector();
      renderTree();
    }
  }

  function onKeyDown(ev) {
    const active = document.activeElement;
    const isInput =
      active &&
      (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable);
    if (isInput && document.getElementById('mlui-root')?.contains(active)) {
      ev.stopPropagation();
      return;
    }
    if (ev.altKey && (ev.key === 'u' || ev.key === 'U')) {
      ev.preventDefault();
      setEditing(!state.editing);
      return;
    }
    if (!state.editing) return;
    if (ev.key === 'Escape') {
      ev.preventDefault();
      setEditing(false);
      return;
    }
    if (
      state.selectedId &&
      ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].indexOf(ev.key) !== -1
    ) {
      const node = state.nodeById.get(state.selectedId);
      if (!node) return;
      ev.preventDefault();
      ev.stopPropagation();
      const step = ev.shiftKey ? 10 : 1;
      const layout = (node.props && node.props.$layout) || { x: 0, y: 0 };
      const curLeft = Math.round(typeof node.props.left === 'number' ? node.props.left : (layout.x || 0));
      const curTop = Math.round(typeof node.props.top === 'number' ? node.props.top : (layout.y || 0));
      let nextLeft = curLeft;
      let nextTop = curTop;
      if (ev.key === 'ArrowLeft') nextLeft -= step;
      if (ev.key === 'ArrowRight') nextLeft += step;
      if (ev.key === 'ArrowUp') nextTop -= step;
      if (ev.key === 'ArrowDown') nextTop += step;
      applyPatchToNode(node, { position: 'absolute', left: nextLeft, top: nextTop }, false);
      renderInspector();
    }
  }

  function handleHotReloadFeedback(events) {
    if (!Array.isArray(events)) return;
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (!ev || state.seenHotReloadIds.has(ev.id)) continue;
      state.seenHotReloadIds.add(ev.id);
      if (!ev.ok) {
        setStatusDot('err', '热更新语法错误');
        showToast('err', (ev.relPath || '脚本') + ' 热加载失败：' + (ev.error || '未知错误'));
      } else if (ev.mode === 'requires_restart') {
        setStatusDot('warn', '需刷新重开');
        showToast('warn', ev.message || (ev.relPath + ' 已保存，点击刷新重开生效'), {
          reloadAction: true,
        });
      } else {
        setStatusDot('ready', '热更新就绪');
        showToast('ok', ev.message || ('已热加载 ' + ev.relPath));
      }
    }
  }

  function pollTreeLoop() {
    if (state.commandLog.length && getFS()) {
      flushCommandsToFS();
    }
    const snap = readTreeFromFS();
    if (snap) {
      state.bridgeReady = true;
      handleHotReloadFeedback(snap.hotReloadEvents);
      if (snap.revision !== state.lastTreeRevision) {
        state.lastTreeRevision = snap.revision;
        state.viewport = snap.viewport || null;
        state.tree = snap.root || null;
        state.nodeById.clear();
        state.parentById.clear();
        state.depthById.clear();
        if (state.tree) indexTree(state.tree, null, 0);
        if (state.editing) {
          syncOverlayPosition();
          renderTree();
          if (!state.drag) {
            const active = document.activeElement;
            const editingInspector =
              active && inspectorEl && inspectorEl.contains(active) && active.tagName === 'INPUT';
            if (!editingInspector) renderInspector();
          }
        }
      }
    }
    setTimeout(pollTreeLoop, state.editing ? 140 : 280);
  }

  let eventsPollActive = false;
  async function pollFileEventsLoop() {
    if (eventsPollActive) return;
    eventsPollActive = true;
    try {
      const res = await fetch('/ui-live/events?since=' + state.eventSeq, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (typeof data.seq === 'number' && data.seq > state.eventSeq) {
          state.eventSeq = data.seq;
        }
        if (Array.isArray(data.events) && data.events.length) {
          for (let i = 0; i < data.events.length; i++) {
            const ev = data.events[i];
            if (ev.kind === 'lua') {
              sendCommand({ type: 'lua.hotreload', relPath: ev.relPath, content: ev.content });
            } else if (ev.kind === 'ui_json') {
              sendCommand({ type: 'ui_json.hotreload', relPath: ev.relPath, content: ev.content });
            }
          }
        }
      }
    } catch {
      // Transient fetch error while server restarts; retry quietly.
    } finally {
      eventsPollActive = false;
      setTimeout(pollFileEventsLoop, 350);
    }
  }

  const vpSelects = [];
  const vpOrientBtns = [];

  function resolveViewportDims(presetId, orientation) {
    const item = VIEWPORT_PRESET_MAP.get(presetId) || VIEWPORT_PRESET_MAP.get('1080p');
    if (!item || item.id === 'fill') return { preset: 'fill', label: '铺满窗口', w: 0, h: 0, fill: true };
    const isPortrait = orientation === 'portrait';
    const w = isPortrait ? item.shortEdge : item.longEdge;
    const h = isPortrait ? item.longEdge : item.shortEdge;
    return { preset: item.id, label: item.label, w, h, fill: false };
  }

  function syncViewportControls() {
    const isPortrait = state.vpOrientation === 'portrait';
    for (let i = 0; i < vpSelects.length; i++) {
      const sel = vpSelects[i];
      sel.value = state.vpPreset;
      const opts = sel.querySelectorAll('option');
      for (let j = 0; j < opts.length; j++) {
        const id = opts[j].value;
        const item = VIEWPORT_PRESET_MAP.get(id);
        if (!item) continue;
        if (item.id === 'fill') {
          opts[j].textContent = item.label;
        } else {
          const w = isPortrait ? item.shortEdge : item.longEdge;
          const h = isPortrait ? item.longEdge : item.shortEdge;
          opts[j].textContent = item.label + ' · ' + w + '×' + h;
        }
      }
    }
    for (let i = 0; i < vpOrientBtns.length; i++) {
      const b = vpOrientBtns[i];
      b.textContent = isPortrait ? '竖屏' : '横屏';
      b.disabled = state.vpPreset === 'fill';
      b.title = isPortrait ? '当前竖屏，点击切换为横屏' : '当前横屏，点击切换为竖屏';
    }
  }

  function applyViewportPreset(presetId, orientation, notify) {
    const nextPreset = VIEWPORT_PRESET_MAP.has(presetId) ? presetId : '1080p';
    const nextOrient =
      orientation === 'portrait' || orientation === 'landscape' ? orientation : state.vpOrientation;
    const prevDims = resolveViewportDims(state.vpPreset, state.vpOrientation);
    const nextDims = resolveViewportDims(nextPreset, nextOrient);
    state.vpPreset = nextPreset;
    state.vpOrientation = nextOrient;

    const rootEl = document.documentElement;
    if (nextDims.fill) {
      rootEl.classList.remove('mlui-framed');
      rootEl.style.removeProperty('--mlui-vp-w');
      rootEl.style.removeProperty('--mlui-vp-h');
    } else {
      rootEl.classList.add('mlui-framed');
      rootEl.style.setProperty('--mlui-vp-w', String(nextDims.w));
      rootEl.style.setProperty('--mlui-vp-h', String(nextDims.h));
    }

    try {
      localStorage.setItem(
        VIEWPORT_STORAGE_KEY,
        JSON.stringify({
          preset: nextPreset,
          orientation: nextOrient,
          w: nextDims.w,
          h: nextDims.h,
        })
      );
    } catch {}

    syncViewportControls();
    window.dispatchEvent(new Event('resize'));
    setTimeout(() => {
      window.dispatchEvent(new Event('resize'));
      syncOverlayPosition();
    }, 40);

    if (notify) {
      const prevRatio = prevDims.fill ? 0 : prevDims.w / Math.max(1, prevDims.h);
      const nextRatio = nextDims.fill ? 0 : nextDims.w / Math.max(1, nextDims.h);
      const ratioChanged = Math.abs(prevRatio - nextRatio) > 0.01 || prevDims.fill !== nextDims.fill;
      const desc = nextDims.fill
        ? '已切换为铺满窗口（自适应）'
        : '已切换画面分辨率：' + nextDims.label + '（' + nextDims.w + '×' + nextDims.h + '）';
      showToast(ratioChanged ? 'warn' : 'ok', ratioChanged ? desc + ' · 如当前界面未自动重排可点刷新重开' : desc, {
        reloadAction: ratioChanged,
        ttl: ratioChanged ? 6500 : 3200,
      });
    }
    return nextDims;
  }

  function createViewportControlPair(idPrefix) {
    const wrap = el('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '4px' } });
    const sel = el('select', {
      id: idPrefix + '-vp-select',
      className: 'mlui-select',
      title: '切换预览分辨率预设（按项目记忆）',
    });
    for (let g = 0; g < VIEWPORT_GROUPS.length; g++) {
      const grp = el('optgroup', { label: VIEWPORT_GROUPS[g].group });
      const items = VIEWPORT_GROUPS[g].items;
      for (let i = 0; i < items.length; i++) {
        grp.appendChild(el('option', { value: items[i].id }, items[i].label));
      }
      sel.appendChild(grp);
    }
    sel.addEventListener('change', () => {
      applyViewportPreset(sel.value, state.vpOrientation, true);
    });
    const orientBtn = el('button', {
      id: idPrefix + '-vp-orient',
      className: 'mlui-btn',
      type: 'button',
      style: { padding: '3px 7px', fontSize: '11.5px', height: '26px' },
    });
    orientBtn.addEventListener('click', () => {
      const next = state.vpOrientation === 'portrait' ? 'landscape' : 'portrait';
      applyViewportPreset(state.vpPreset, next, true);
    });
    vpSelects.push(sel);
    vpOrientBtns.push(orientBtn);
    wrap.appendChild(sel);
    wrap.appendChild(orientBtn);
    return wrap;
  }

  function mountUI() {
    const root = el('div', { id: 'mlui-root' });

    // Floating Play-mode pill
    const pill = el('div', { id: 'mlui-pill' });
    pillDot = el('span', { className: 'mlui-dot', title: 'Lua / UI 热更新通道已就绪' });
    pillLabel = el('span', { className: 'mlui-pill-label' }, '热更新就绪');
    editBtn = el('button', { id: 'mlui-open-btn', className: 'mlui-btn primary', type: 'button', title: '打开三栏 UI 精调工作台 (Alt+U)' }, 'UI 精调');
    pillCount = el('span', { className: 'mlui-badge', style: { display: 'none' } }, '0');
    editBtn.appendChild(pillCount);
    editBtn.addEventListener('click', () => setEditing(true));
    pill.appendChild(pillDot);
    pill.appendChild(pillLabel);
    pill.appendChild(el('span', { className: 'mlui-pill-sep' }));
    pill.appendChild(createViewportControlPair('mlui-pill'));
    pill.appendChild(el('span', { className: 'mlui-pill-sep' }));
    pill.appendChild(editBtn);
    root.appendChild(pill);

    // Toast stack
    toastContainer = el('div', { id: 'mlui-toasts' });
    root.appendChild(toastContainer);

    // Edit-mode 3-column workbench
    const wb = el('div', { id: 'mlui-workbench' });

    // Topbar
    const topbar = el('div', { id: 'mlui-topbar' });
    const leftGroup = el('div', { className: 'mlui-topbar-group' });
    leftGroup.appendChild(el('span', { className: 'mlui-brand' }, 'Maker UI 精调'));
    const exitBtn = el('button', { className: 'mlui-btn', type: 'button' }, '← 返回试玩 (Esc)');
    exitBtn.addEventListener('click', () => setEditing(false));
    freezeBtn = el('button', { className: 'mlui-btn', type: 'button' }, '⏸ 冻结画面');
    freezeBtn.addEventListener('click', toggleFreeze);
    snapBtn = el('button', { className: 'mlui-btn', type: 'button' }, '网格 10px');
    snapBtn.addEventListener('click', () => {
      state.snap = !state.snap;
      snapBtn.classList.toggle('active', state.snap);
    });
    leftGroup.appendChild(exitBtn);
    leftGroup.appendChild(createViewportControlPair('mlui-top'));
    leftGroup.appendChild(freezeBtn);
    leftGroup.appendChild(snapBtn);

    const rightGroup = el('div', { className: 'mlui-topbar-group' });
    undoAllBtn = el('button', { className: 'mlui-btn danger', type: 'button', disabled: 'true' }, '全部还原');
    undoAllBtn.addEventListener('click', revertAll);
    saveEditsBtn = el('button', { className: 'mlui-btn', type: 'button', disabled: 'true' }, '保存到项目');
    saveEditsBtn.addEventListener('click', () => void saveEditsToServer(false));
    copyPromptBtn = el('button', { className: 'mlui-btn primary', type: 'button', disabled: 'true' }, '复制给 AI 写回');
    copyPromptBtn.addEventListener('click', async () => {
      const prompt = formatPrompt(getEditsArray());
      await saveEditsToServer(true);
      try {
        await navigator.clipboard.writeText(prompt);
        showToast('ok', '已复制 AI 写回指令到剪贴板，并同步保存至 .maker-preview/live-ui-edits.json');
      } catch {
        showToast('warn', '剪贴板不可用，已保存到 .maker-preview/live-ui-edits.json');
      }
    });
    const reloadPageBtn = el('button', { className: 'mlui-btn', type: 'button', title: '重新加载游戏页面' }, '↻ 刷新重开');
    reloadPageBtn.addEventListener('click', () => window.location.reload());
    rightGroup.appendChild(undoAllBtn);
    rightGroup.appendChild(saveEditsBtn);
    rightGroup.appendChild(copyPromptBtn);
    rightGroup.appendChild(reloadPageBtn);

    topbar.appendChild(leftGroup);
    topbar.appendChild(rightGroup);
    wb.appendChild(topbar);

    // Left hierarchy panel
    const leftPanel = el('div', { id: 'mlui-left' });
    const leftHead = el('div', { className: 'mlui-panel-head' });
    leftHead.appendChild(el('div', { className: 'mlui-panel-title' }, 'UI 层级树'));
    const searchInput = el('input', {
      className: 'mlui-input',
      type: 'search',
      placeholder: '搜索控件名 / 文案 / 源码文件…',
    });
    searchInput.addEventListener('input', () => {
      state.search = searchInput.value;
      renderTree();
    });
    leftHead.appendChild(searchInput);

    const filters = el('div', { className: 'mlui-filters' });
    const visFilterLabel = el('label');
    const visFilter = el('input', { type: 'checkbox' });
    visFilter.checked = state.onlyVisible;
    visFilter.addEventListener('change', () => {
      state.onlyVisible = visFilter.checked;
      renderTree();
    });
    visFilterLabel.appendChild(visFilter);
    visFilterLabel.appendChild(document.createTextNode('仅可见'));

    const contFilterLabel = el('label');
    const contFilter = el('input', { type: 'checkbox' });
    contFilter.checked = state.hideContainers;
    contFilter.addEventListener('change', () => {
      state.hideContainers = contFilter.checked;
      renderTree();
    });
    contFilterLabel.appendChild(contFilter);
    contFilterLabel.appendChild(document.createTextNode('藏纯容器'));

    filters.appendChild(visFilterLabel);
    filters.appendChild(contFilterLabel);
    leftHead.appendChild(filters);
    leftPanel.appendChild(leftHead);
    treeEl = el('div', { id: 'mlui-tree' });
    leftPanel.appendChild(treeEl);
    wb.appendChild(leftPanel);

    // Right inspector panel
    const rightPanel = el('div', { id: 'mlui-right' });
    const rightHead = el('div', { className: 'mlui-panel-head' });
    rightHead.appendChild(el('div', { className: 'mlui-panel-title' }, '属性精调 & 变更清单'));
    rightPanel.appendChild(rightHead);
    inspectorEl = el('div', { id: 'mlui-inspector' });
    rightPanel.appendChild(inspectorEl);
    wb.appendChild(rightPanel);

    // Center transparent SVG overlay
    overlayEl = el('div', { id: 'mlui-stage-overlay' });
    svgEl = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svgEl.id = 'mlui-stage-svg';
    overlayEl.appendChild(svgEl);
    overlayEl.addEventListener('pointerdown', startPointerInteraction);
    wb.appendChild(overlayEl);

    layerBadgeEl = el('div', { id: 'mlui-layer-badge' });
    wb.appendChild(layerBadgeEl);

    root.appendChild(wb);
    document.body.appendChild(root);

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('resize', syncOverlayPosition);
    window.addEventListener('keydown', onKeyDown, true);

    const canvas = getCanvas();
    if (canvas && typeof ResizeObserver === 'function') {
      new ResizeObserver(syncOverlayPosition).observe(canvas);
    }

    applyViewportPreset(state.vpPreset, state.vpOrientation, false);
    updatePendingBadge();
    pollTreeLoop();
    pollFileEventsLoop();
  }

  window.__MAKER_LIVE_UI__ = {
    getState: () => ({
      editing: state.editing,
      frozen: state.frozen,
      bridgeReady: state.bridgeReady,
      nodeCount: state.nodeById.size,
      selectedId: state.selectedId,
      pendingEditsCount: state.pendingEdits.size,
      eventSeq: state.eventSeq,
      lastHotStatus: state.lastHotStatus,
      viewportPreset: state.vpPreset,
      viewportOrientation: state.vpOrientation,
    }),
    setViewport: (presetId, orientation) => applyViewportPreset(presetId, orientation, true),
    getViewport: () => resolveViewportDims(state.vpPreset, state.vpOrientation),
    setEditing,
    selectNode,
    applyPatch: (nodeId, props) => {
      const node = state.nodeById.get(nodeId);
      if (!node) return false;
      applyPatchToNode(node, props, false);
      renderInspector();
      return true;
    },
    saveEdits: () => saveEditsToServer(true),
    getNodes: () =>
      Array.from(state.nodeById.values()).map((n) => ({
        id: n.id,
        type: n.type,
        name: n.name,
        path: n.path,
        visible: n.visible,
        source: n.source,
        layout: n.props && n.props.$layout,
      })),
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountUI, { once: true });
  } else {
    mountUI();
  }
})();
`;
