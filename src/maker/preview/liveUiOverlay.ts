/**
 * Self-contained browser overlay injected into local Web Runtime preview pages.
 * Provides:
 *  1. Play-mode compact status pill + resolution preset switcher + hot-reload toasts.
 *  2. Edit-mode 3-column Figma-inspired UI workbench:
 *     - Left panel: UI (JSON / Dynamic) + NanoVG live tree with Lock & Temp-Hide icons.
 *     - Center stage: Aspect-ratio letterboxed Canvas + SVG overlay (8 handles, auto transparent-shell
 *       pass-through, Right-Click Select-Layer menu, Cmd/Ctrl Deep Select, Alt redline spacing guides,
 *       Shift+O wireframe outlines, bottom breadcrumb bar).
 *     - Right panel: Geometry/style/alignment inspector for both UI widgets & NanoVG draw sites,
 *       pending diff list, revert, save to project, and AI write-back prompt export.
 *     - Topbar "?" shortcut guide modal (auto-opens once on first entry with "不再提示" checkbox).
 *  3. Automatic file-change polling (/ui-live/events) -> Emscripten MEMFS command forwarding -> hot reload.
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
  --mlui-purple: #c084fc;
  --mlui-left-w: 280px;
  --mlui-right-w: 296px;
  --mlui-top-h: 44px;
  --mlui-crumb-h: 28px;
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
  --mlui-stage-y: calc(var(--mlui-top-h) + 10px);
  --mlui-stage-w: calc(100vw - var(--mlui-left-w) - var(--mlui-right-w) - 24px);
  --mlui-stage-h: calc(100vh - var(--mlui-top-h) - var(--mlui-crumb-h) - 20px);
  --mlui-stage-h: calc(100dvh - var(--mlui-top-h) - var(--mlui-crumb-h) - 20px);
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
  height: calc(100vh - var(--mlui-top-h) - var(--mlui-crumb-h)) !important;
  height: calc(100dvh - var(--mlui-top-h) - var(--mlui-crumb-h)) !important;
  margin: 0 !important;
  inset: auto !important;
}

/* Hide official top-left floating menu button while Edit Mode topbar is active */
html.mlui-editing #mlui-pill,
html.mlui-editing #floatingActionButtonContainer,
html.mlui-editing .fab-overlay {
  display: none !important;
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

.mlui-select {
  appearance: auto;
  background: var(--mlui-surface-2);
  border: 1px solid var(--mlui-border);
  color: var(--mlui-text);
  border-radius: 6px;
  padding: 3px 6px;
  font-size: 11.5px;
  height: 26px;
  max-width: 190px;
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

/* Play-mode floating pill */
#mlui-pill {
  position: fixed;
  top: 12px;
  right: 14px;
  z-index: 100020;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 5px 10px;
  border-radius: 999px;
  background: rgba(17, 21, 29, 0.88);
  border: 1px solid rgba(148, 163, 184, 0.28);
  backdrop-filter: blur(10px);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35);
  color: var(--mlui-text);
  pointer-events: auto;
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
  font-variant-numeric: tabular-nums;
}

.mlui-pill-label.is-hot {
  color: #86efac;
  font-weight: 500;
}

@keyframes mlui-hot-flash {
  0% { box-shadow: 0 0 0 0 rgba(34, 197, 94, 0.7), 0 6px 20px rgba(0, 0, 0, 0.35); border-color: rgba(34, 197, 94, 0.9); }
  60% { box-shadow: 0 0 0 8px rgba(34, 197, 94, 0), 0 6px 20px rgba(0, 0, 0, 0.35); border-color: rgba(34, 197, 94, 0.75); }
  100% { box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35); border-color: rgba(148, 163, 184, 0.28); }
}

#mlui-pill.mlui-hot-flash {
  animation: mlui-hot-flash 1.2s ease-out;
}

.mlui-topbar-hot {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 9px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.75);
  border: 1px solid rgba(148, 163, 184, 0.24);
}

.mlui-topbar-hot.mlui-hot-flash {
  animation: mlui-hot-flash 1.2s ease-out;
}

.mlui-btn {
  appearance: none;
  border: 1px solid var(--mlui-border);
  background: var(--mlui-surface-2);
  color: var(--mlui-text);
  border-radius: 6px;
  padding: 4px 9px;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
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

.mlui-btn.circle {
  width: 26px;
  height: 26px;
  padding: 0;
  border-radius: 999px;
  font-weight: 700;
  font-size: 13px;
}

.mlui-btn:disabled {
  opacity: 0.42;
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

/* Hot reload toast stack (top-right notification below pill/topbar) */
#mlui-toasts {
  position: fixed;
  top: 56px;
  right: 14px;
  z-index: 100040;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
  pointer-events: none;
  max-width: min(420px, calc(100vw - 28px));
}

html:not(.mlui-editing) #mlui-toasts {
  top: 56px;
}

@keyframes mlui-toast-in {
  from { opacity: 0; transform: translateY(-8px) scale(0.97); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}

.mlui-toast {
  pointer-events: auto;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 10px;
  background: rgba(15, 23, 34, 0.96);
  border: 1px solid var(--mlui-border);
  border-left: 3px solid var(--mlui-accent);
  backdrop-filter: blur(12px);
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.5);
  color: var(--mlui-text);
  font-size: 12px;
  user-select: text;
  animation: mlui-toast-in 0.2s ease-out;
}

.mlui-toast.ok {
  border-color: rgba(34, 197, 94, 0.55);
  border-left-color: #22c55e;
  background: linear-gradient(135deg, rgba(16, 44, 30, 0.97), rgba(15, 23, 34, 0.96));
}
.mlui-toast.warn {
  border-color: rgba(245, 158, 11, 0.6);
  border-left-color: #f59e0b;
  background: linear-gradient(135deg, rgba(46, 32, 12, 0.97), rgba(15, 23, 34, 0.96));
}
.mlui-toast.err {
  border-color: rgba(239, 68, 68, 0.72);
  border-left-color: #ef4444;
  background: rgba(44, 14, 18, 0.97);
}

.mlui-toast-body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.mlui-toast-title {
  font-size: 12px;
  font-weight: 600;
  color: #f8fafc;
  display: flex;
  align-items: center;
  gap: 6px;
}

.mlui-toast.ok .mlui-toast-title {
  color: #86efac;
}

.mlui-toast-msg {
  word-break: break-word;
  max-height: 90px;
  overflow-y: auto;
  color: #cbd5e1;
  line-height: 1.4;
}

.mlui-toast-close {
  background: transparent;
  border: none;
  color: var(--mlui-muted);
  cursor: pointer;
  font-size: 14px;
  padding: 0 2px;
}

/* Workbench shell */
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
  z-index: 100015;
  background: var(--mlui-bg);
  border-bottom: 1px solid var(--mlui-border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 10px;
  gap: 8px;
}

.mlui-topbar-group {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.mlui-brand {
  font-weight: 700;
  color: #f8fafc;
  font-size: 13px;
  letter-spacing: 0.2px;
  white-space: nowrap;
  margin-right: 2px;
}

#mlui-left,
#mlui-right {
  position: fixed;
  top: var(--mlui-top-h);
  bottom: 0;
  z-index: 100010;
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

html.mlui-left-hidden #mlui-left,
html.mlui-right-hidden #mlui-right {
  visibility: hidden;
  overflow: hidden;
  pointer-events: none;
  border: 0;
}

.mlui-split-v {
  position: fixed;
  top: var(--mlui-top-h);
  bottom: 0;
  width: 8px;
  z-index: 100014;
  cursor: col-resize;
  touch-action: none;
  background: transparent;
}

.mlui-split-v::before {
  content: "";
  position: absolute;
  top: 0;
  bottom: 0;
  left: 50%;
  width: 2px;
  transform: translateX(-50%);
  background: transparent;
  transition: background 0.12s ease, width 0.12s ease;
}

.mlui-split-v:hover::before,
.mlui-split-v.dragging::before {
  width: 3px;
  background: var(--mlui-accent);
}

#mlui-split-left {
  left: calc(var(--mlui-left-w) - 4px);
}

#mlui-split-right {
  right: calc(var(--mlui-right-w) - 4px);
}

html.mlui-left-hidden #mlui-split-left {
  left: 0;
  width: 6px;
}

html.mlui-right-hidden #mlui-split-right {
  right: 0;
  width: 6px;
}

.mlui-split-toggle {
  position: absolute;
  z-index: 2;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  display: grid;
  place-items: center;
  width: 18px;
  height: 32px;
  padding: 0;
  border: 1px solid var(--mlui-border);
  border-radius: 4px;
  background: var(--mlui-surface-2);
  color: var(--mlui-muted);
  font-size: 10px;
  line-height: 1;
  cursor: pointer;
  transition: background 0.12s ease, border-color 0.12s ease, color 0.12s ease;
}

.mlui-split-toggle:hover,
.mlui-split-toggle:focus-visible {
  background: var(--mlui-accent);
  border-color: var(--mlui-accent);
  color: #06131f;
  outline: none;
}

html.mlui-left-hidden #mlui-split-left .mlui-split-toggle {
  left: 0;
  transform: translateY(-50%);
  border-left: none;
  border-radius: 0 4px 4px 0;
}

html.mlui-right-hidden #mlui-split-right .mlui-split-toggle {
  left: auto;
  right: 0;
  transform: translateY(-50%);
  border-right: none;
  border-radius: 4px 0 0 4px;
}

html.mlui-resizing,
html.mlui-resizing * {
  cursor: col-resize !important;
  user-select: none !important;
}

html.mlui-resizing #mlui-stage-overlay,
html.mlui-resizing #canvas {
  pointer-events: none !important;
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
  gap: 6px;
}

.mlui-head-actions {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.mlui-mini-link {
  background: transparent;
  border: 1px solid var(--mlui-border);
  color: var(--mlui-muted);
  border-radius: 4px;
  padding: 1px 5px;
  font-size: 10.5px;
  cursor: pointer;
}

.mlui-mini-link:hover {
  color: var(--mlui-accent);
  border-color: var(--mlui-accent);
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
  gap: 8px;
  flex-wrap: wrap;
  font-size: 11px;
  color: var(--mlui-muted);
}

.mlui-filters label {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  cursor: pointer;
}

#mlui-tree {
  flex: 1;
  overflow-y: auto;
  padding: 6px 4px 16px;
}

.mlui-tree-section {
  margin-top: 8px;
  padding: 4px 8px;
  font-size: 10.5px;
  font-weight: 700;
  color: var(--mlui-muted);
  text-transform: uppercase;
  letter-spacing: 0.4px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-top: 1px solid rgba(148, 163, 184, 0.14);
}

.mlui-tree-row {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 2px 6px;
  border-radius: 4px;
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
  min-height: 25px;
  font-size: 12px;
}

.mlui-tree-row:hover {
  background: rgba(148, 163, 184, 0.12);
}

.mlui-tree-row.selected {
  background: rgba(56, 189, 248, 0.22);
  color: #f8fafc;
}

.mlui-tree-row.selected-nvg {
  background: rgba(118, 211, 208, 0.2);
  color: #f0fdfa;
}

.mlui-tree-row.dim {
  opacity: 0.48;
}

.mlui-tree-row.dim .mlui-tree-type {
  opacity: 0.65;
}

.mlui-tree-row.shell .mlui-tree-id {
  color: var(--mlui-muted);
}

.mlui-tree-row.modified-node .mlui-tree-id {
  color: #70b5ff;
}

/* UI Editor style left visibility checkbox & lock slot */
.mlui-tree-vis {
  width: 13px;
  height: 13px;
  margin: 0;
  flex: none;
  accent-color: #38bdf8;
  cursor: pointer;
}

.mlui-tree-lock {
  width: 16px;
  height: 18px;
  border: none;
  background: transparent;
  color: var(--mlui-muted);
  border-radius: 3px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 10px;
  padding: 0;
  flex: none;
  opacity: 0;
  transition: opacity 0.12s, background 0.12s;
}

.mlui-tree-row:hover .mlui-tree-lock,
.mlui-tree-lock.active {
  opacity: 0.92;
}

.mlui-tree-lock:hover {
  background: rgba(148, 163, 184, 0.22);
  color: #f8fafc;
}

.mlui-tree-lock.active {
  color: var(--mlui-amber);
}

.mlui-chevron {
  width: 14px;
  text-align: center;
  color: var(--mlui-muted);
  flex: none;
  font-size: 10px;
  border: none;
  background: transparent;
  padding: 0;
  cursor: pointer;
}

.mlui-tree-type {
  font-weight: 600;
  font-size: 11.5px;
  color: #a8b8cd;
  flex: none;
}

.mlui-tree-type[data-type="Panel"],
.mlui-tree-type[data-type="Widget"],
.mlui-tree-type[data-type="ScrollView"] { color: #a8b8cd; }
.mlui-tree-type[data-type="Label"],
.mlui-tree-type[data-type="Text"] { color: #e6c879; }
.mlui-tree-type[data-type="Button"] { color: #8fd0a5; }
.mlui-tree-type[data-type="Image"],
.mlui-tree-type[data-type="Sprite"] { color: #efa891; }
.mlui-tree-type[data-type="NanoVG"],
.mlui-tree-type[data-type="NVGRect"],
.mlui-tree-type[data-type="NVGRoundRect"],
.mlui-tree-type[data-type="NVGCircle"],
.mlui-tree-type[data-type="NVGText"],
.mlui-tree-type[data-type="NVGImage"] { color: #76d3d0; }

.mlui-tree-id {
  color: #f1f3f5;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
  flex-shrink: 1;
}

.mlui-tree-text {
  color: var(--mlui-muted);
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
  flex: 1;
}

.mlui-origin-tag {
  font-size: 9.5px;
  font-weight: 600;
  padding: 0 4px;
  border-radius: 3px;
  flex: none;
  line-height: 15px;
}

.mlui-origin-json { background: rgba(56, 189, 248, 0.16); color: #7dd3fc; }
.mlui-origin-lua { background: rgba(148, 163, 184, 0.14); color: #cbd5e1; }
.mlui-origin-dyn { background: rgba(245, 158, 11, 0.18); color: #fcd34d; }
.mlui-origin-nvg { background: rgba(118, 211, 208, 0.18); color: #76d3d0; }
.mlui-origin-shell { background: rgba(148, 163, 184, 0.1); color: #94a3b8; border: 1px dashed rgba(148, 163, 184, 0.35); }

.mlui-type-tag {
  font-size: 10px;
  padding: 0 4px;
  border-radius: 3px;
  background: rgba(148, 163, 184, 0.14);
  color: #cbd5e1;
  flex: none;
}

.mlui-node-label {
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--mlui-text);
  flex: 1;
  min-width: 0;
}

.mlui-row-tools {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: none;
  margin-left: auto;
}

.mlui-icon-btn {
  width: 19px;
  height: 19px;
  border: none;
  background: transparent;
  color: var(--mlui-muted);
  border-radius: 4px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  padding: 0;
  opacity: 0;
  transition: opacity 0.12s, background 0.12s, color 0.12s;
}

.mlui-tree-row:hover .mlui-icon-btn,
.mlui-icon-btn.active {
  opacity: 1;
}

.mlui-icon-btn:hover {
  background: rgba(148, 163, 184, 0.2);
  color: #f8fafc;
}

.mlui-icon-btn.active {
  color: var(--mlui-amber);
}

.mlui-dirty-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--mlui-amber);
  flex: none;
}

/* Right Inspector */
#mlui-inspector {
  flex: 1;
  overflow-y: auto;
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 10px;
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
  letter-spacing: 0.3px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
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

.mlui-align-row {
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 4px;
}

.mlui-align-btn {
  border: 1px solid var(--mlui-border);
  background: #10151f;
  color: var(--mlui-text);
  border-radius: 5px;
  padding: 4px 0;
  font-size: 11px;
  cursor: pointer;
}

.mlui-align-btn:hover {
  border-color: var(--mlui-accent);
  color: var(--mlui-accent);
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
  max-height: 190px;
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
  padding: 16px 10px;
  line-height: 1.55;
}

/* Bottom Breadcrumb Bar */
#mlui-breadcrumb {
  position: fixed;
  left: var(--mlui-left-w);
  right: var(--mlui-right-w);
  bottom: 0;
  height: var(--mlui-crumb-h);
  z-index: 100010;
  background: var(--mlui-bg);
  border-top: 1px solid var(--mlui-border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 10px;
  font-size: 11px;
  color: var(--mlui-muted);
  overflow: hidden;
}

.mlui-crumb-trail {
  display: flex;
  align-items: center;
  gap: 4px;
  overflow-x: auto;
  white-space: nowrap;
}

.mlui-crumb-item {
  background: transparent;
  border: none;
  color: var(--mlui-muted);
  cursor: pointer;
  padding: 2px 5px;
  border-radius: 4px;
  font-size: 11px;
}

.mlui-crumb-item:hover {
  background: rgba(148, 163, 184, 0.14);
  color: var(--mlui-text);
}

.mlui-crumb-item.current {
  color: var(--mlui-accent);
  font-weight: 600;
}

.mlui-crumb-hint {
  flex: none;
  margin-left: 10px;
  font-size: 10.5px;
  color: var(--mlui-muted);
  white-space: nowrap;
}

/* Canvas interactive SVG overlay */
#mlui-stage-overlay {
  touch-action: none;
  position: fixed;
  z-index: 100005;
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

/* Figma-style Right-Click Select Layer Context Menu */
#mlui-ctx-menu {
  position: fixed;
  z-index: 100050;
  min-width: 240px;
  max-width: 340px;
  max-height: 360px;
  overflow-y: auto;
  background: rgba(17, 21, 29, 0.97);
  border: 1px solid rgba(148, 163, 184, 0.35);
  border-radius: 9px;
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.6);
  padding: 5px;
  display: none;
  backdrop-filter: blur(12px);
}

.mlui-ctx-title {
  padding: 4px 8px 6px;
  font-size: 10.5px;
  font-weight: 700;
  color: var(--mlui-muted);
  border-bottom: 1px solid var(--mlui-border);
  margin-bottom: 4px;
}

.mlui-ctx-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 8px;
  border-radius: 5px;
  cursor: pointer;
  font-size: 12px;
  color: var(--mlui-text);
}

.mlui-ctx-item:hover {
  background: rgba(56, 189, 248, 0.2);
}

.mlui-ctx-item.shell {
  color: var(--mlui-muted);
}

.mlui-ctx-size {
  margin-left: auto;
  font-size: 10.5px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  color: var(--mlui-muted);
  flex: none;
}

/* First-Run & Help Shortcut Guide Modal */
#mlui-guide-backdrop {
  position: fixed;
  inset: 0;
  z-index: 100060;
  background: rgba(5, 8, 14, 0.68);
  backdrop-filter: blur(4px);
  display: none;
  align-items: center;
  justify-content: center;
  padding: 20px;
}

#mlui-guide-backdrop.open {
  display: flex;
}

#mlui-guide-modal {
  width: min(600px, 100%);
  max-height: min(82vh, 660px);
  background: var(--mlui-bg);
  border: 1px solid rgba(148, 163, 184, 0.34);
  border-radius: 14px;
  box-shadow: 0 22px 60px rgba(0, 0, 0, 0.65);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  user-select: text;
}

.mlui-modal-head {
  padding: 14px 18px;
  background: var(--mlui-surface);
  border-bottom: 1px solid var(--mlui-border);
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.mlui-modal-head h3 {
  margin: 0;
  font-size: 15px;
  color: #f8fafc;
}

.mlui-modal-close {
  border: none;
  background: transparent;
  color: var(--mlui-muted);
  font-size: 20px;
  line-height: 1;
  cursor: pointer;
  padding: 2px 6px;
  border-radius: 6px;
}

.mlui-modal-close:hover {
  background: rgba(148, 163, 184, 0.15);
  color: #f8fafc;
}

.mlui-modal-body {
  padding: 14px 18px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.mlui-guide-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.mlui-guide-item {
  background: var(--mlui-surface);
  border: 1px solid var(--mlui-border);
  border-radius: 8px;
  padding: 9px 11px;
}

.mlui-guide-item .k {
  display: inline-block;
  padding: 1px 6px;
  border-radius: 4px;
  background: #0d1118;
  border: 1px solid rgba(148, 163, 184, 0.3);
  color: #7dd3fc;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  font-weight: 600;
  margin-bottom: 4px;
}

.mlui-guide-item .d {
  color: var(--mlui-muted);
  font-size: 11.5px;
  line-height: 1.45;
}

.mlui-guide-flow {
  background: rgba(56, 189, 248, 0.1);
  border: 1px solid rgba(56, 189, 248, 0.32);
  border-radius: 8px;
  padding: 9px 12px;
  font-size: 12px;
  color: #e0f2fe;
  line-height: 1.55;
}

.mlui-guide-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  background: var(--mlui-surface);
  border: 1px solid var(--mlui-border);
  border-radius: 8px;
  padding: 9px 11px;
  font-size: 11.5px;
  color: var(--mlui-muted);
}

.mlui-modal-foot {
  padding: 11px 18px;
  background: var(--mlui-surface);
  border-top: 1px solid var(--mlui-border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.mlui-modal-foot label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--mlui-muted);
  font-size: 12px;
  cursor: pointer;
}
`;

export const LIVE_UI_OVERLAY_JS = `(() => {
  'use strict';
  if (window.__MAKER_LIVE_UI__) return;

  const CMD_FILE = 'maker-live-cmd.json';
  const TREE_FILE = 'maker-live-tree.json';
  const VIEWPORT_STORAGE_KEY = 'maker_live_viewport_v1';
  const GUIDE_DISMISSED_KEY = 'maker_live_ui_guide_dismissed_v1';
  const PANEL_LAYOUT_STORAGE_KEY = 'maker_live_ui_panel_layout_v1';
  const DEFAULT_LEFT_W = 280;
  const DEFAULT_RIGHT_W = 296;
  const MIN_PANEL_W = 180;
  const MIN_STAGE_W = 220;
  let resolvedChannelDir = null;

  const HANDLE_DIRS = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
  const HANDLE_CURSORS = {
    nw: 'nwse-resize', n: 'ns-resize', ne: 'nesw-resize', e: 'ew-resize',
    se: 'nwse-resize', s: 'ns-resize', sw: 'nesw-resize', w: 'ew-resize',
  };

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

  function loadInitialPanelLayout() {
    const fallback = {
      leftW: DEFAULT_LEFT_W,
      rightW: DEFAULT_RIGHT_W,
      leftVisible: true,
      rightVisible: true,
    };
    try {
      const raw = localStorage.getItem(PANEL_LAYOUT_STORAGE_KEY);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return fallback;
      const leftW = Number.isFinite(parsed.left) && parsed.left >= MIN_PANEL_W ? Math.round(parsed.left) : DEFAULT_LEFT_W;
      const rightW = Number.isFinite(parsed.right) && parsed.right >= MIN_PANEL_W ? Math.round(parsed.right) : DEFAULT_RIGHT_W;
      return {
        leftW,
        rightW,
        leftVisible: parsed.leftVisible !== false,
        rightVisible: parsed.rightVisible !== false,
      };
    } catch {}
    return fallback;
  }

  const panelLayout = loadInitialPanelLayout();
  let leftSplitToggleEl = null;
  let rightSplitToggleEl = null;
  let dispatchingPanelResize = false;

  const state = {
    editing: false,
    frozen: false,
    snap: false,
    wireframe: false,
    altHeld: false,
    vpPreset: initialVp.preset,
    vpOrientation: initialVp.orientation,
    onlyVisible: true,
    hideShells: false,
    showNvg: true,
    search: '',
    tree: null,
    viewport: null,
    nvgViewport: null,
    nvgNodes: [],
    nvgLayerNode: null,
    nodeById: new Map(),
    parentById: new Map(),
    depthById: new Map(),
    collapsed: new Set(),
    autoCollapsedGroups: new Set(),
    lockedIds: new Set(),
    tempHiddenIds: new Set(),
    hiddenNvgGroups: new Map(),
    selectedId: null,
    hoveredId: null,
    pendingEdits: new Map(),
    awaitingRevert: new Map(),
    undoStack: [],
    nextCmdId: 1,
    lastFlushedCmdId: 0,
    bridgeAcknowledgesCommands: false,
    commandLog: [],
    eventSeq: 0,
    serverCmdSeq: 0,
    lastSnapshotPostedAt: 0,
    forceSnapshotUntil: 0,
    seenHotReloadIds: new Set(),
    lastHotStatus: 'ready',
    lastHotReloadAt: null,
    lastHotReloadFile: null,
    drag: null,
    lastPatchSentAt: 0,
    pendingPatchTimer: null,
    pendingPatchPayload: null,
    lastTreeRevision: -1,
    bridgeReady: false,
    guideAutoShown: false,
  };

  function el(tag, attrs, content) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const k of Object.keys(attrs)) {
        const v = attrs[k];
        if (v === undefined || v === null) continue;
        if (k === 'className') node.className = v;
        else if (k === 'style') Object.assign(node.style, v);
        else node.setAttribute(k, v);
      }
    }
    if (Array.isArray(content)) {
      for (let i = 0; i < content.length; i++) {
        if (content[i]) node.appendChild(content[i]);
      }
    } else if (content !== undefined) {
      node.textContent = content;
    }
    return node;
  }

  function getFS() {
    // WasmFS exports its JS facade before its native functions are ready. Even readdir can abort startup.
    return window.Module?.calledRun ? window.Module.FS : null;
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
    if (!fs || !state.bridgeReady || !state.commandLog.length) return false;
    const commands = state.bridgeAcknowledgesCommands ? state.commandLog.slice(0, 60) : state.commandLog.slice(-60);
    const latestId = commands[commands.length - 1].id;
    if (latestId <= state.lastFlushedCmdId) return false;
    const dir = findTreeDirInFS(fs);
    if (dir === null) return false;
    try {
      const cmdPath = dir + '/' + CMD_FILE;
      const payload = JSON.stringify({ commands }) + '\\0';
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
    if (!state.bridgeAcknowledgesCommands && state.commandLog.length > 80) {
      state.commandLog.splice(0, state.commandLog.length - 80);
    }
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
      return JSON.parse(raw.replace(/\\0+$/g, ''));
    } catch {
      return null;
    }
  }

  // UI refs
  let toastContainer;
  let pillEl;
  let pillDot;
  let pillLabel;
  let topHotEl;
  let topHotDot;
  let topHotLabel;
  let pillCount;
  let editBtn;
  let treeEl;
  let inspectorEl;
  let overlayEl;
  let svgEl;
  let ctxMenuEl;
  let breadcrumbEl;
  let guideBackdropEl;
  let guideNoMoreChk;
  let freezeBtn;
  let snapBtn;
  let wireframeBtn;
  let undoAllBtn;
  let copyPromptBtn;
  let unlockAllBtn;
  let unhideAllBtn;
  const vpSelects = [];
  const vpOrientBtns = [];

  function formatClockTime(date) {
    const d = date instanceof Date ? date : new Date();
    const pad = (n) => (n < 10 ? '0' + n : String(n));
    return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }

  function flashHotIndicators() {
    [pillEl, topHotEl].forEach((node) => {
      if (!node) return;
      node.classList.remove('mlui-hot-flash');
      void node.offsetWidth;
      node.classList.add('mlui-hot-flash');
    });
  }

  function setStatusDot(kind, label, opts) {
    state.lastHotStatus = kind;
    const dotCls = 'mlui-dot' + (kind === 'warn' ? ' warn' : kind === 'err' ? ' err' : '');
    const title = (opts && opts.title) || '保存 scripts/**/*.lua 或 **/*.ui.json 将自动热加载，无需重启';
    const isHot = Boolean(opts && opts.isHot);
    if (pillDot) {
      pillDot.className = dotCls;
      pillDot.title = title;
    }
    if (pillLabel && label) {
      pillLabel.textContent = label;
      pillLabel.title = title;
      pillLabel.classList.toggle('is-hot', isHot);
    }
    if (topHotDot) {
      topHotDot.className = dotCls;
      topHotDot.title = title;
    }
    if (topHotLabel && label) {
      topHotLabel.textContent = label;
      topHotLabel.title = title;
      topHotLabel.classList.toggle('is-hot', isHot);
    }
    if (opts && opts.flash) flashHotIndicators();
  }

  function showToast(kind, message, opts) {
    if (!toastContainer) return;
    const item = el('div', { className: 'mlui-toast ' + kind });
    const dot = el('span', {
      className: 'mlui-dot' + (kind === 'warn' ? ' warn' : kind === 'err' ? ' err' : ''),
      style: { marginTop: '4px' },
    });
    const body = el('div', { className: 'mlui-toast-body' });
    if (opts && opts.title) {
      body.appendChild(el('div', { className: 'mlui-toast-title' }, opts.title));
    }
    body.appendChild(el('div', { className: 'mlui-toast-msg' }, message));
    item.appendChild(dot);
    item.appendChild(body);
    if (opts && opts.reloadAction) {
      const reloadBtn = el('button', { className: 'mlui-btn primary', type: 'button' }, '刷新重开');
      reloadBtn.addEventListener('click', reloadPreview);
      item.appendChild(reloadBtn);
    }
    const closeBtn = el('button', { className: 'mlui-toast-close', type: 'button', title: '关闭' }, '×');
    closeBtn.addEventListener('click', () => item.remove());
    item.appendChild(closeBtn);
    toastContainer.appendChild(item);
    while (toastContainer.children.length > 4) toastContainer.firstChild.remove();
    const ttl = (opts && opts.ttl) || (kind === 'err' ? 12000 : kind === 'warn' ? 7500 : 5200);
    setTimeout(() => {
      if (item.parentNode) item.remove();
    }, ttl);
  }

  function formatPrompt(edits) {
    if (!edits.length) return '当前没有待应用的UI调整记录。';
    const lines = [
      '请将以下在 Maker Web 预览中实机微调好的 UI / NanoVG 坐标与尺寸同步回项目源码：',
      '要求：UI 控件优先保持原有 Flex/响应式布局语义；如对应界面使用 .ui.json 则直接更新该 .ui.json；标注为 NanoVG 的项请直接调整对应源码行号的绘制坐标/尺寸。',
      '',
    ];
    const BT = String.fromCharCode(96);
    edits.forEach((edit, idx) => {
      const loc =
        edit.source && edit.source.file && edit.source.line
          ? edit.source.file + ':' + edit.source.line
          : (edit.source && edit.source.file) || '运行时动态节点';
      const kindTag = edit.kind === 'nvg' ? '[NanoVG 自绘] ' : '';
      const label = kindTag + (edit.type || 'Widget') + (edit.name ? ' (' + edit.name + ')' : '');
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

  function savedEditKey(edit) {
    return 'saved:' + JSON.stringify([edit.nodeId, edit.path, edit.type, edit.source?.file, edit.source?.line]);
  }

  function getEditsArray() {
    const combined = new Map();
    for (const edit of state.pendingEdits.values()) {
      const key = savedEditKey(edit);
      const saved = state.pendingEdits.get(key);
      if (edit.savedOnly && combined.has(key)) continue;
      combined.set(key, saved && !edit.savedOnly
        ? { ...edit, before: { ...edit.before, ...saved.before }, after: { ...saved.after, ...edit.after } }
        : edit);
    }
    return Array.from(combined.values());
  }

  let draftLoaded = false;
  let draftLoad = null;
  let draftStamp = null;
  function loadSavedEdits() {
    if (draftLoaded) return Promise.resolve();
    if (!draftLoad) draftLoad = (async () => {
      const response = await fetch('/ui-live/edits', { cache: 'no-store' });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const data = await response.json();
      if (!Array.isArray(data.edits)) throw new Error('无法读取已暂存的UI调整记录');
      for (const edit of data.edits) {
        state.pendingEdits.set(savedEditKey(edit), { ...edit, savedOnly: true });
      }
      draftStamp = data.savedAt ?? null;
      draftLoaded = true;
      updatePendingBadge();
      renderInspectorEdits();
    })().finally(() => { draftLoad = null; });
    return draftLoad;
  }

  let autoSaveTimer = null;
  let editRevision = 0;
  let savedRevision = 0;
  let saveQueue = Promise.resolve();
  function warnBeforeLeavingWithEdits(event) {
    event.preventDefault();
    event.returnValue = true;
  }
  function scheduleAutoSaveEdits() {
    if (savedRevision === editRevision) window.addEventListener('beforeunload', warnBeforeLeavingWithEdits);
    editRevision++;
    if (autoSaveTimer) clearTimeout(autoSaveTimer);
    autoSaveTimer = setTimeout(() => {
      autoSaveTimer = null;
      void saveEditsToServer(true);
    }, 400);
  }

  async function saveEditsToServer(silent) {
    if (autoSaveTimer) {
      clearTimeout(autoSaveTimer);
      autoSaveTimer = null;
    }
    const save = saveQueue.then(async () => {
      await loadSavedEdits();
      const revision = editRevision;
      const body = JSON.stringify({ edits: getEditsArray(), baseSavedAt: draftStamp });
      const res = await fetch('/ui-live/edits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      });
      if (res.status === 409) throw new Error('暂存记录已在其他窗口更改，请先复制本页修改，再重新打开预览');
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      draftStamp = data.savedAt;
      savedRevision = revision;
      if (savedRevision === editRevision) window.removeEventListener('beforeunload', warnBeforeLeavingWithEdits);
      return data;
    });
    saveQueue = save.catch(() => {});
    try {
      const data = await save;
      if (!silent) {
        showToast('ok', '已保存 ' + data.count + ' 条UI调整记录到 .maker-preview/live-ui-edits.json');
      }
      return data;
    } catch (err) {
      if (!silent || err?.message?.includes('其他窗口')) showToast('err', '保存修改记录失败：' + (err && err.message ? err.message : String(err)));
      return null;
    }
  }

  let reloading = false;
  async function reloadPreview() {
    if (reloading) return;
    reloading = true;
    while (savedRevision !== editRevision) {
      if (!await saveEditsToServer(true)) {
        reloading = false;
        showToast('err', 'UI调整记录保存失败，请再次点击刷新重试');
        return;
      }
    }
    window.location.reload();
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

  function unionNvgRect(items) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < items.length; i++) {
      const r = items[i] && items[i].rect;
      if (!r || !(r.w > 0 && r.h > 0)) continue;
      if (r.x < minX) minX = r.x;
      if (r.y < minY) minY = r.y;
      if (r.x + r.w > maxX) maxX = r.x + r.w;
      if (r.y + r.h > maxY) maxY = r.y + r.h;
    }
    if (!Number.isFinite(minX)) return null;
    return { x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) };
  }

  function buildNvgLayerTree(list) {
    if (!Array.isArray(list) || !list.length) return null;
    const groups = new Map();
    const order = [];
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (!item || !item.id) continue;
      const gName = item.group || (item.source && item.source.file) || 'NanoVG';
      if (!groups.has(gName)) {
        groups.set(gName, []);
        order.push(gName);
      }
      groups.get(gName).push(item);
    }
    const children = [];
    for (let i = 0; i < order.length; i++) {
      const gName = order[i];
      const items = groups.get(gName);
      if (items.length >= 2) {
        const grpId = '__nvg_grp__' + gName;
        if (!state.autoCollapsedGroups.has(grpId)) {
          state.autoCollapsedGroups.add(grpId);
          state.collapsed.add(grpId);
        }
        children.push({
          id: grpId,
          kind: 'nvg-group',
          origin: 'nvg',
          type: 'NanoVG',
          name: gName,
          groupCount: items.length,
          visible: true,
          rect: unionNvgRect(items),
          source: items[0].source || null,
          children: items,
        });
      } else if (items.length === 1) {
        children.push(items[0]);
      }
    }
    return {
      id: '__nvg_layer__',
      kind: 'nvg-group',
      origin: 'nvg',
      type: 'NanoVG',
      name: '自绘层',
      groupCount: list.length,
      visible: true,
      rect: unionNvgRect(list),
      children,
    };
  }

  function indexNvgNodes(list) {
    state.nvgLayerNode = buildNvgLayerTree(list);
    if (!state.nvgLayerNode) return;
    function walkNvg(node, parent, depth) {
      state.nodeById.set(node.id, node);
      if (parent) state.parentById.set(node.id, parent);
      state.depthById.set(node.id, node.kind === 'nvg' ? 50 : depth);
      const kids = Array.isArray(node.children) ? node.children : [];
      for (let i = 0; i < kids.length; i++) {
        walkNvg(kids[i], node, depth + 1);
      }
    }
    walkNvg(state.nvgLayerNode, state.tree || null, state.tree ? 1 : 0);
    for (const id of state.hiddenNvgGroups.keys()) {
      const group = state.nodeById.get(id);
      if (group) syncHiddenNvgGroup(group);
    }
  }

  function getCanvas() {
    return document.getElementById('canvas');
  }

  function getUiCoordinateSpace() {
    const vp = state.viewport || {};
    const rootScreen = state.tree && state.tree.props && state.tree.props.$screen;
    const logicalW = (vp.width && vp.width > 0) ? vp.width : (rootScreen && rootScreen.w) || 1280;
    const logicalH = (vp.height && vp.height > 0) ? vp.height : (rootScreen && rootScreen.h) || 720;
    const physW = vp.physicalWidth || 0;
    const physH = vp.physicalHeight || 0;
    const screenIsPhysical = Boolean(rootScreen && physW > 0 && rootScreen.w > logicalW * 1.2);
    return {
      spaceW: screenIsPhysical ? physW : logicalW,
      spaceH: screenIsPhysical ? physH : logicalH,
      logicalW,
      logicalH,
    };
  }

  function getNvgCoordinateSpace() {
    const nvp = state.nvgViewport;
    if (nvp && nvp.w > 0 && nvp.h > 0) {
      return { spaceW: nvp.w, spaceH: nvp.h, logicalW: nvp.w, logicalH: nvp.h };
    }
    return getUiCoordinateSpace();
  }

  function nodeToOverlayRect(node, canvasRect) {
    if (!node || !canvasRect || !(canvasRect.width > 0 && canvasRect.height > 0)) return null;
    if (node.kind === 'nvg' || node.kind === 'nvg-group') {
      const r = node.rect;
      if (!r || !(r.w > 0 && r.h > 0)) return null;
      const cs = getNvgCoordinateSpace();
      const sx = canvasRect.width / cs.spaceW;
      const sy = canvasRect.height / cs.spaceH;
      return { x: r.x * sx, y: r.y * sy, w: r.w * sx, h: r.h * sy };
    }
    const s = node.props && node.props.$screen;
    if (!s || !(s.w > 0 && s.h > 0)) return null;
    const cs = getUiCoordinateSpace();
    const sx = canvasRect.width / cs.spaceW;
    const sy = canvasRect.height / cs.spaceH;
    return { x: s.x * sx, y: s.y * sy, w: s.w * sx, h: s.h * sy };
  }

  function isNodeOrAncestorLocked(nodeId) {
    let cur = nodeId;
    let guard = 0;
    while (cur && guard < 40) {
      guard++;
      if (state.lockedIds.has(cur)) return true;
      const p = state.parentById.get(cur);
      cur = p ? p.id : null;
    }
    return false;
  }

  function isNodeOrAncestorHidden(nodeId) {
    let cur = nodeId;
    let guard = 0;
    while (cur && guard < 40) {
      guard++;
      if (state.tempHiddenIds.has(cur)) return true;
      const p = state.parentById.get(cur);
      cur = p ? p.id : null;
    }
    return false;
  }

  function collectNvgLeaves(node, out) {
    if (!node) return out;
    if (node.kind === 'nvg') {
      out.push(node);
      return out;
    }
    const kids = Array.isArray(node.children) ? node.children : [];
    for (let i = 0; i < kids.length; i++) collectNvgLeaves(kids[i], out);
    return out;
  }

  function isTransparentShellNode(node, areaRatio) {
    if (!node || node.kind === 'nvg' || node.kind === 'nvg-group') return false;
    if (node.isTransparentShell) return true;
    const pe = node.pointerEvents || (node.props && node.props.pointerEvents);
    if (!node.hasVisual && (pe === 'none' || pe === 'box-none')) return true;
    if (!node.hasVisual && areaRatio > 0.65) return true;
    return false;
  }

  function toggleLock(nodeId) {
    if (!nodeId) return;
    if (state.lockedIds.has(nodeId)) {
      state.lockedIds.delete(nodeId);
    } else {
      state.lockedIds.add(nodeId);
      if (isNodeOrAncestorLocked(state.selectedId)) selectNode(null, false);
    }
    updateTreeHeaderTools();
    renderTree();
    renderInspector();
    renderSvgOverlay();
  }

  function isNvgCallHidden(key) {
    if (state.tempHiddenIds.has('nvg:' + key)) return true;
    for (const members of state.hiddenNvgGroups.values()) if (members.has(key)) return true;
    return false;
  }

  function syncHiddenNvgGroup(group) {
    const members = state.hiddenNvgGroups.get(group.id);
    if (!members) return;
    const added = [];
    for (const leaf of collectNvgLeaves(group, [])) {
      if (leaf.callKey && !members.has(leaf.callKey)) {
        members.add(leaf.callKey);
        added.push(leaf.callKey);
      }
    }
    if (added.length) sendCommand({ type: 'nvg.temp_hide_batch', callKeys: added, hidden: true });
  }

  function toggleTempHide(nodeId) {
    const node = state.nodeById.get(nodeId);
    if (!node) return;
    const nextHidden = !state.tempHiddenIds.has(nodeId);
    if (nextHidden) state.tempHiddenIds.add(nodeId);
    else state.tempHiddenIds.delete(nodeId);
    if (node.kind === 'nvg-group') {
      if (nextHidden) {
        state.hiddenNvgGroups.set(nodeId, new Set());
        syncHiddenNvgGroup(node);
      } else {
        const keys = state.hiddenNvgGroups.get(nodeId) || [];
        state.hiddenNvgGroups.delete(nodeId);
        const callKeys = Array.from(keys).filter(key => !isNvgCallHidden(key));
        if (callKeys.length) sendCommand({ type: 'nvg.temp_hide_batch', callKeys, hidden: false });
      }
    } else if (node.kind === 'nvg') {
      sendCommand({ type: 'nvg.temp_hide', callKey: node.callKey, hidden: isNvgCallHidden(node.callKey) });
    } else {
      sendCommand({ type: 'ui.temp_hide', nodeId: node.id, hidden: nextHidden });
    }
    if (nextHidden && isNodeOrAncestorHidden(state.selectedId)) selectNode(null, false);
    updateTreeHeaderTools();
    renderTree();
    renderInspector();
    renderSvgOverlay();
  }

  function updateTreeHeaderTools() {
    if (unlockAllBtn) {
      unlockAllBtn.style.display = state.lockedIds.size > 0 ? 'inline-block' : 'none';
      unlockAllBtn.textContent = '解锁(' + state.lockedIds.size + ')';
    }
    if (unhideAllBtn) {
      unhideAllBtn.style.display = state.tempHiddenIds.size > 0 ? 'inline-block' : 'none';
      unhideAllBtn.textContent = '显隐恢复(' + state.tempHiddenIds.size + ')';
    }
  }

  function canAdjust(node) {
    return node && node.kind !== 'nvg-group' && !isNodeOrAncestorLocked(node.id) && !isNodeOrAncestorHidden(node.id);
  }

  // A second input can arrive before Lua acknowledges the first one. Use the
  // current edit, or the original values while a revert is still in flight.
  function uiProps(node) {
    const reverted = state.awaitingRevert.get(node.id)?.record;
    return { ...(reverted?.origProps || node.props), ...state.pendingEdits.get(node.id)?.after };
  }

  function nvgBaseRect(node) {
    const off = node.offset || {};
    const scale = node.scale || { x: 1, y: 1 };
    return {
      x: node.rect.x - (off.dx || 0) * scale.x,
      y: node.rect.y - (off.dy || 0) * scale.y,
      w: node.rect.w - (off.dw || 0) * Math.abs(scale.x),
      h: node.rect.h - (off.dh || 0) * Math.abs(scale.y),
    };
  }

  function geometry(node) {
    if (node.kind === 'nvg') {
      const base = nvgBaseRect(node);
      const scale = node.scale || { x: 1, y: 1 };
      const off = state.pendingEdits.get(node.id)?.offset || (state.awaitingRevert.has(node.id) ? {} : node.offset) || {};
      return { left: base.x + (off.dx || 0) * scale.x, top: base.y + (off.dy || 0) * scale.y,
        width: base.w + (off.dw || 0) * Math.abs(scale.x), height: base.h + (off.dh || 0) * Math.abs(scale.y) };
    }
    const props = uiProps(node);
    const layout = node.props?.$layout || {};
    const before = state.awaitingRevert.get(node.id)?.record.before || {};
    const value = (key, fallback) => typeof props[key] === 'number' ? props[key] :
      (typeof before[key] === 'number' ? before[key] : (fallback || 0));
    return { left: value('left', layout.x), top: value('top', layout.y),
      width: value('width', layout.w), height: value('height', layout.h) };
  }

  function recordUiEdit(node, patch) {
    if (!node) return;
    let rec = state.pendingEdits.get(node.id);
    if (!rec) {
      const parent = state.parentById.get(node.id);
      const pLayout = parent && parent.props && (parent.props.$layout || parent.props.$screen);
      const before = {};
      const layout = (node.props && node.props.$layout) || {};
      const srcProps = uiProps(node);
      const origProps = {};
      for (const [k, v] of Object.entries(srcProps)) {
        if (!k.startsWith('$')) origProps[k] = v;
      }
      before.left = srcProps.left !== undefined ? srcProps.left : Math.round(layout.x || 0);
      before.top = srcProps.top !== undefined ? srcProps.top : Math.round(layout.y || 0);
      before.width = srcProps.width !== undefined ? srcProps.width : Math.round(layout.w || 0);
      before.height = srcProps.height !== undefined ? srcProps.height : Math.round(layout.h || 0);
      Object.assign(before, state.awaitingRevert.get(node.id)?.record.before);
      if (srcProps.opacity !== undefined) before.opacity = srcProps.opacity;
      if (srcProps.fontSize !== undefined) before.fontSize = srcProps.fontSize;
      if (srcProps.visible !== undefined) before.visible = srcProps.visible;
      if (srcProps.text !== undefined) before.text = srcProps.text;
      if (srcProps.title !== undefined) before.title = srcProps.title;
      if (srcProps.position !== undefined) before.position = srcProps.position;
      rec = {
        nodeId: node.id,
        kind: 'ui',
        path: node.path,
        type: node.type,
        name: node.name,
        source: node.source || {},
        before,
        origProps,
        revertProps: {},
        removeKeys: [],
        after: {},
        ...(pLayout && pLayout.w > 0 ? { parentSize: { w: Math.round(pLayout.w), h: Math.round(pLayout.h) } } : {}),
      };
      state.pendingEdits.set(node.id, rec);
    }
    if (patch && typeof patch === 'object') {
      for (const k of Object.keys(patch)) {
        if (rec.origProps && rec.origProps[k] !== undefined) {
          rec.revertProps[k] = rec.origProps[k];
        } else if (Array.isArray(rec.removeKeys) && !rec.removeKeys.includes(k)) {
          rec.removeKeys.push(k);
        }
      }
    }
    Object.assign(rec.after, patch);
    updatePendingBadge();
    scheduleAutoSaveEdits();
  }

  function applyNvgPatch(node, nextOffset, throttle) {
    if (!node || node.kind !== 'nvg') return;
    let rec = state.pendingEdits.get(node.id);
    const baseRect = nvgBaseRect(node);
    const scale = node.scale || { x: 1, y: 1 };
    if (!rec) {
      rec = {
        nodeId: node.id,
        kind: 'nvg',
        callKey: node.callKey,
        path: 'nvg:' + node.callKey,
        type: node.type,
        name: node.name,
        source: node.source || {},
        before: { x: baseRect.x, y: baseRect.y, width: baseRect.w, height: baseRect.h },
        after: {},
      };
      state.pendingEdits.set(node.id, rec);
    }
    const dx = nextOffset.dx || 0;
    const dy = nextOffset.dy || 0;
    const dw = nextOffset.dw || 0;
    const dh = nextOffset.dh || 0;
    rec.offset = { dx, dy, dw, dh };
    rec.after = {
      x: baseRect.x + dx * scale.x,
      y: baseRect.y + dy * scale.y,
      width: baseRect.w + dw * Math.abs(scale.x),
      height: baseRect.h + dh * Math.abs(scale.y),
      dx,
      dy,
    };
    updatePendingBadge();
    scheduleAutoSaveEdits();
    const cmd = { type: 'nvg.patch', callKey: node.callKey, dx, dy, dw, dh };
    if (!throttle) {
      sendCommand(cmd);
      renderInspectorEdits();
      return;
    }
    dispatchThrottledCommand(cmd);
  }

  function flushPendingPatch() {
    clearTimeout(state.pendingPatchTimer);
    state.pendingPatchTimer = null;
    if (state.pendingPatchPayload) {
      state.lastPatchSentAt = performance.now();
      sendCommand(state.pendingPatchPayload);
      state.pendingPatchPayload = null;
    }
  }

  function dispatchThrottledCommand(cmd) {
    const now = performance.now();
    state.pendingPatchPayload = cmd;
    if (now - state.lastPatchSentAt >= 36) flushPendingPatch();
    else if (!state.pendingPatchTimer) state.pendingPatchTimer = setTimeout(flushPendingPatch, 36);
  }

  function rememberEdits(nodeIds) {
    const step = Array.from(nodeIds, (id) => [id, structuredClone(state.pendingEdits.get(id))]);
    if (!step.length) return;
    state.undoStack.push(step);
    if (state.undoStack.length > 100) state.undoStack.shift();
  }

  function applyPatchToNode(node, patch, throttle) {
    if (!canAdjust(node)) return;
    if (!throttle) onPointerUp();
    if (node.kind !== 'nvg') {
      const props = uiProps(node);
      if (Object.entries(patch).every(([key, value]) => props[key] === value)) return;
    }
    if (!throttle || !state.drag?.undoRecorded) {
      rememberEdits([node.id]);
      if (throttle && state.drag) state.drag.undoRecorded = true;
    }
    if (node.kind === 'nvg') {
      const current = geometry(node);
      const base = nvgBaseRect(node);
      const scale = node.scale || { x: 1, y: 1 };
      const dx = ((patch.left ?? patch.x ?? current.left) - base.x) / scale.x;
      const dy = ((patch.top ?? patch.y ?? current.top) - base.y) / scale.y;
      let dw = ((patch.width ?? current.width) - base.w) / Math.abs(scale.x);
      let dh = ((patch.height ?? current.height) - base.h) / Math.abs(scale.y);
      if (node.type === 'NVGText') dw = dh = 0;
      if (node.type === 'NVGCircle') {
        if (patch.width === undefined && patch.height !== undefined) dw = dh;
        dh = dw;
      }
      applyNvgPatch(node, { dx, dy, dw, dh }, throttle);
      return;
    }
    recordUiEdit(node, patch);
    const cmd = { type: 'ui.patch', nodeId: node.id, props: patch };
    if (!throttle) {
      sendCommand(cmd);
      renderInspectorEdits();
      return;
    }
    dispatchThrottledCommand(cmd);
  }

  function revertRecord(rec) {
    if (rec.savedOnly) {
      state.pendingEdits.delete(savedEditKey(rec));
      return;
    }
    let cmdId;
    if (rec.kind === 'nvg') {
      cmdId = sendCommand({ type: 'nvg.revert', callKey: rec.callKey });
    } else {
      cmdId = sendCommand({
        type: 'ui.revert',
        nodeId: rec.nodeId,
        props: rec.revertProps || rec.before || {},
        removeKeys: Array.isArray(rec.removeKeys) ? rec.removeKeys : [],
      });
    }
    state.awaitingRevert.set(rec.nodeId, { record: rec, cmdId });
    state.pendingEdits.delete(rec.nodeId);
  }

  function refreshEdits() {
    updatePendingBadge();
    scheduleAutoSaveEdits();
    renderTree();
    renderInspector();
  }

  function undoLastEdit() {
    onPointerUp();
    const step = state.undoStack.pop();
    if (!step) return;
    for (const [nodeId, previous] of step) {
      const current = state.pendingEdits.get(nodeId);
      if (current) revertRecord(current);
      if (!previous) continue;
      state.pendingEdits.set(nodeId, previous);
      if (previous.savedOnly) continue;
      if (previous.kind === 'nvg') {
        sendCommand({ type: 'nvg.patch', callKey: previous.callKey, ...previous.offset });
      } else {
        sendCommand({ type: 'ui.patch', nodeId, props: previous.after });
      }
    }
    refreshEdits();
  }

  function revertNode(nodeId) {
    const rec = state.pendingEdits.get(nodeId);
    if (!rec) return;
    onPointerUp();
    rememberEdits([nodeId]);
    revertRecord(rec);
    refreshEdits();
  }

  function revertAll() {
    onPointerUp();
    rememberEdits(state.pendingEdits.keys());
    for (const rec of state.pendingEdits.values()) revertRecord(rec);
    refreshEdits();
    showToast('ok', '已还原全部调整');
  }

  function updatePendingBadge() {
    const n = getEditsArray().length;
    if (pillCount) {
      pillCount.textContent = String(n);
      pillCount.style.display = n > 0 ? 'inline-flex' : 'none';
    }
    if (undoAllBtn) undoAllBtn.disabled = n === 0 || !draftLoaded;
    if (copyPromptBtn) {
      copyPromptBtn.disabled = n === 0;
      copyPromptBtn.textContent = n > 0 ? '复制给 AI (' + n + ')' : '复制给 AI';
    }
  }

  function closeContextMenu() {
    if (ctxMenuEl) ctxMenuEl.style.display = 'none';
  }

  function openGuideModal() {
    if (!guideBackdropEl) return;
    try {
      if (guideNoMoreChk) guideNoMoreChk.checked = localStorage.getItem(GUIDE_DISMISSED_KEY) === '1';
    } catch {}
    guideBackdropEl.classList.add('open');
  }

  function closeGuideModal() {
    if (!guideBackdropEl) return;
    try {
      if (guideNoMoreChk && guideNoMoreChk.checked) {
        localStorage.setItem(GUIDE_DISMISSED_KEY, '1');
      } else if (guideNoMoreChk) {
        localStorage.removeItem(GUIDE_DISMISSED_KEY);
      }
    } catch {}
    guideBackdropEl.classList.remove('open');
  }

  function maybeAutoShowGuide() {
    if (state.guideAutoShown) return;
    state.guideAutoShown = true;
    try {
      if (localStorage.getItem(GUIDE_DISMISSED_KEY) === '1') return;
    } catch {}
    openGuideModal();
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
    if (!enabled) {
      onPointerUp();
      closeGuideModal();
      state.altHeld = false;
    }
    state.editing = enabled;
    closeContextMenu();
    document.documentElement.classList.toggle('mlui-editing', enabled);
    sendCommand({ type: 'ui.external_mode', enabled });
    if (!enabled) {
      state.frozen = false;
      state.tempHiddenIds.clear();
      state.hiddenNvgGroups.clear();
      if (freezeBtn) {
        freezeBtn.classList.remove('active');
        freezeBtn.textContent = '⏸ 冻结画面';
      }
      updateTreeHeaderTools();
    } else {
      maybeAutoShowGuide();
    }
    setTimeout(() => {
      window.dispatchEvent(new Event('resize'));
      syncOverlayPosition();
      if (enabled) {
        renderTree();
        renderInspector();
        renderBreadcrumb();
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
    if (nodeId !== state.selectedId) onPointerUp();
    state.selectedId = nodeId || null;
    closeContextMenu();
    if (nodeId) {
      // Auto-expand ancestor groups (including NanoVG groups) so selected node is visible in tree.
      let cur = state.parentById.get(nodeId);
      let guard = 0;
      while (cur && guard < 40) {
        guard++;
        state.collapsed.delete(cur.id);
        cur = state.parentById.get(cur.id);
      }
    }
    renderTree();
    renderInspector();
    renderBreadcrumb();
    renderSvgOverlay();
    if (scrollIntoView && nodeId && treeEl) {
      const target = treeEl.querySelector('[data-node-id="' + CSS.escape(nodeId) + '"]');
      if (target && target.scrollIntoView) target.scrollIntoView({ block: 'nearest' });
    }
  }

  function renderBreadcrumb() {
    if (!breadcrumbEl || !state.editing) return;
    breadcrumbEl.innerHTML = '';
    const trail = el('div', { className: 'mlui-crumb-trail' });
    const sel = state.selectedId ? state.nodeById.get(state.selectedId) : null;
    if (!sel) {
      trail.appendChild(el('span', null, '未选中控件 · 右键画布可弹出「选择图层」精准选中任意底层元素'));
    } else {
      const chain = [];
      let cur = sel;
      let guard = 0;
      while (cur && guard < 24) {
        guard++;
        chain.unshift(cur);
        cur = state.parentById.get(cur.id) || null;
      }
      chain.forEach((n, idx) => {
        if (idx > 0) trail.appendChild(el('span', null, '›'));
        const btn = el(
          'button',
          {
            className: 'mlui-crumb-item' + (idx === chain.length - 1 ? ' current' : ''),
            type: 'button',
          },
          (n.kind === 'nvg-group' ? 'NanoVG ' : '') + (n.name || n.type)
        );
        btn.addEventListener('click', () => selectNode(n.id, true));
        trail.appendChild(btn);
      });
    }
    const hint = el(
      'span',
      { className: 'mlui-crumb-hint' },
      '右键选层 · ⌘/Ctrl 深选 · Alt 间距标尺 · Shift+O 轮廓线'
    );
    breadcrumbEl.appendChild(trail);
    breadcrumbEl.appendChild(hint);
  }

  function nodeMatchesSearch(node, q) {
    if (!q) return true;
    const hay = [
      node.name,
      node.type,
      node.path,
      node.group,
      node.origin,
      node.uiJsonFile,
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

  function basenameOf(p) {
    if (!p) return '';
    const s = String(p).replace(/\\\\/g, '/');
    const idx = s.lastIndexOf('/');
    return idx >= 0 ? s.slice(idx + 1) : s;
  }

  function makeOriginBadge(node, compact) {
    if (node.kind === 'nvg' || node.kind === 'nvg-group') {
      return el('span', { className: 'mlui-origin-tag mlui-origin-nvg', title: 'NanoVG 自绘图形' }, 'NVG');
    }
    if (node.isTransparentShell) {
      return el('span', { className: 'mlui-origin-tag mlui-origin-shell', title: '全屏/透明分组壳（画布默认穿透）' }, '壳');
    }
    if (node.origin === 'ui_json') {
      const label = (!compact && node.uiJsonFile) ? basenameOf(node.uiJsonFile) : 'JSON';
      return el(
        'span',
        { className: 'mlui-origin-tag mlui-origin-json', title: '.ui.json 静态布局' + (node.uiJsonFile ? ' (' + node.uiJsonFile + ')' : '') },
        label
      );
    }
    if (node.isDynamicLoop) {
      return el('span', { className: 'mlui-origin-tag mlui-origin-dyn', title: 'Lua 循环动态生成控件' }, '动态');
    }
    return el(
      'span',
      { className: 'mlui-origin-tag mlui-origin-lua', title: 'Lua 脚本构建 UI' + (node.source && node.source.file ? ' (' + node.source.file + ')' : '') },
      'Lua'
    );
  }

  function formatTreeNodeLabels(node) {
    const isNvg = node.kind === 'nvg' || node.kind === 'nvg-group';
    const typeName = node.type || (isNvg ? 'NanoVG' : 'Widget');
    if (node.kind === 'nvg-group') {
      return {
        typeName: 'NanoVG',
        idText: node.name || '自绘层',
        extraText: node.groupCount ? '(' + node.groupCount + ')' : '',
      };
    }
    if (node.kind === 'nvg') {
      const shortType = typeName.replace(/^NVG/, '') || 'NanoVG';
      const sz = node.rect ? Math.round(node.rect.w) + '×' + Math.round(node.rect.h) : '';
      return {
        typeName: shortType,
        dataType: 'NanoVG',
        idText: node.name || shortType,
        extraText: sz,
      };
    }
    const idProp = node.props && typeof node.props.id === 'string' && node.props.id ? node.props.id : '';
    const txtProp =
      (node.props && typeof node.props.text === 'string' && node.props.text) ||
      (node.props && typeof node.props.title === 'string' && node.props.title) ||
      '';
    return {
      typeName,
      dataType: typeName,
      idText: idProp,
      extraText: txtProp ? txtProp.replace(/\\s+/g, ' ').slice(0, 26) : '',
    };
  }

  function makeRowSubtleTag(node, depth) {
    if (node.isUiJsonRoot) {
      const name = basenameOf(node.uiJsonFile) || 'ui.json';
      return el('span', { className: 'mlui-origin-tag mlui-origin-json', title: '来自 ' + (node.uiJsonFile || '.ui.json') }, name);
    }
    if (node.id === '__nvg_layer__') {
      return el('span', { className: 'mlui-origin-tag mlui-origin-nvg', title: 'NanoVG 自绘层' }, 'NVG');
    }
    if (depth === 1 && node.origin === 'lua' && node.kind === 'ui') {
      const f = node.source && node.source.file ? basenameOf(node.source.file) : 'Lua';
      return el('span', { className: 'mlui-origin-tag mlui-origin-lua', title: 'Lua 脚本构建视图 (' + (node.source && node.source.file ? node.source.file : 'Lua') + ')' }, f.endsWith('.lua') ? f : f + '.lua');
    }
    if (node.isTransparentShell) {
      return el('span', { className: 'mlui-origin-tag mlui-origin-shell', title: '透明分组容器（画布默认穿透）' }, '壳');
    }
    return null;
  }

  function renderTree() {
    if (!treeEl || !state.editing) return;
    treeEl.innerHTML = '';
    const q = state.search.trim().toLowerCase();
    const frag = document.createDocumentFragment();

    function getUnifiedChildren(node) {
      const base = Array.isArray(node.children) ? node.children : [];
      if (node === state.tree && state.showNvg && state.nvgLayerNode) {
        return [state.nvgLayerNode].concat(base);
      }
      return base;
    }

    function hasMatchingDescendant(node) {
      const isTempHidden = state.tempHiddenIds.has(node.id) || node.tempHidden;
      if (state.onlyVisible && node.visible === false && !isTempHidden) return false;
      if (nodeMatchesSearch(node, q)) return true;
      const children = getUnifiedChildren(node);
      for (let i = 0; i < children.length; i++) {
        if (hasMatchingDescendant(children[i])) return true;
      }
      return false;
    }

    function visitInto(node, depth, out, inheritedHidden, inheritedLocked) {
      const isSelfTempHidden = state.tempHiddenIds.has(node.id) || node.tempHidden;
      if (state.onlyVisible && node.visible === false && !isSelfTempHidden && !inheritedHidden) return;
      if (q && !hasMatchingDescendant(node)) return;
      const children = getUnifiedChildren(node);
      if (state.hideShells && node.isTransparentShell && !q && node !== state.tree) {
        for (let i = 0; i < children.length; i++) {
          visitInto(children[i], depth, out, inheritedHidden || isSelfTempHidden, inheritedLocked || state.lockedIds.has(node.id));
        }
        return;
      }
      const collapsed = !q && state.collapsed.has(node.id);
      const isHidden = inheritedHidden || node.visible === false || isSelfTempHidden;
      const isSelfLocked = state.lockedIds.has(node.id);
      const isLocked = inheritedLocked || isSelfLocked;
      const isNvgKind = node.kind === 'nvg' || node.kind === 'nvg-group';
      const isModified = state.pendingEdits.has(node.id);
      const row = el('div', {
        className:
          'mlui-tree-row' +
          (state.selectedId === node.id ? (isNvgKind ? ' selected-nvg' : ' selected') : '') +
          (isHidden ? ' dim' : '') +
          (node.isTransparentShell ? ' shell' : '') +
          (isModified ? ' modified-node' : ''),
        role: 'treeitem',
        'aria-level': String(depth + 1),
        'aria-selected': String(state.selectedId === node.id),
        'data-node-id': node.id,
      });
      row.style.paddingLeft = '6px';

      // 1. UI Editor style fixed-left visibility checkbox & lock gutter
      const visChk = el('input', {
        type: 'checkbox',
        className: 'mlui-tree-vis',
        title: isSelfTempHidden ? '已临时隐藏（勾选恢复显示）' : '取消勾选可临时隐藏（退出编辑自动恢复）',
      });
      visChk.checked = !isHidden;
      visChk.disabled = inheritedHidden || (node.visible === false && !isSelfTempHidden);
      visChk.addEventListener('click', (ev) => ev.stopPropagation());
      visChk.addEventListener('change', (ev) => {
        ev.stopPropagation();
        toggleTempHide(node.id);
      });
      row.appendChild(visChk);

      // 2. UI Editor style lock slot right next to visibility checkbox
      const lockBtn = el(
        'button',
        {
          className: 'mlui-tree-lock' + (isLocked ? ' active' : ''),
          type: 'button',
          title: inheritedLocked
            ? '父节点已锁定'
            : isSelfLocked
              ? '已锁定（点击解锁）'
              : '锁定（画布点击与拖拽将穿透它）',
        },
        isLocked ? '🔒' : '🔓'
      );
      lockBtn.disabled = inheritedLocked;
      lockBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        toggleLock(node.id);
      });
      row.appendChild(lockBtn);

      // 3. Indented fold chevron (UI Editor style: gutter stays flush-left, tree indents here)
      const chevron = el(
        children.length ? 'button' : 'span',
        { className: 'mlui-chevron', type: children.length ? 'button' : undefined },
        children.length ? (collapsed ? '▸' : '▾') : ''
      );
      chevron.style.marginLeft = (depth * 11) + 'px';
      if (children.length) {
        chevron.addEventListener('click', (ev) => {
          ev.stopPropagation();
          if (state.collapsed.has(node.id)) state.collapsed.delete(node.id);
          else state.collapsed.add(node.id);
          renderTree();
        });
      }
      row.appendChild(chevron);

      // 4. Colored Type + ID + inline text preview (matching Maker UI Editor tree.js)
      const labels = formatTreeNodeLabels(node);
      const srcTip = node.uiJsonFile
        ? '来源: ' + node.uiJsonFile
        : node.source && node.source.file
          ? '源码: ' + node.source.file + (node.source.line ? ':' + node.source.line : '')
          : '';
      row.title = [labels.typeName, labels.idText, labels.extraText, srcTip].filter(Boolean).join(' · ');

      row.appendChild(
        el('span', { className: 'mlui-tree-type', 'data-type': labels.dataType || labels.typeName }, labels.typeName)
      );
      if (labels.idText) {
        row.appendChild(el('span', { className: 'mlui-tree-id' }, labels.idText));
      }
      if (labels.extraText) {
        row.appendChild(el('span', { className: 'mlui-tree-text' }, labels.extraText));
      }

      // 5. Right-side subtle tag ONLY for special nodes (ui.json root, Lua view root, NanoVG layer, transparent shell)
      const rightTools = el('span', { className: 'mlui-row-tools' });
      if (isModified) {
        rightTools.appendChild(el('span', { className: 'mlui-dirty-dot', title: '已微调' }));
      }
      const subtleTag = makeRowSubtleTag(node, depth);
      if (subtleTag) rightTools.appendChild(subtleTag);
      if (rightTools.childNodes.length) row.appendChild(rightTools);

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
        for (let i = 0; i < children.length; i++) {
          visitInto(children[i], depth + 1, out, isHidden, isLocked);
        }
      }
    }

    if (state.tree) {
      visitInto(state.tree, 0, frag, false, false);
    } else if (state.showNvg && state.nvgLayerNode) {
      visitInto(state.nvgLayerNode, 0, frag, false, false);
    }

    if (!frag.childNodes.length) {
      treeEl.appendChild(el('div', { className: 'mlui-empty' }, '等待游戏 UI / NanoVG 节点就绪…'));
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
      const title = el(
        'span',
        null,
        (edit.kind === 'nvg' ? '[NVG] ' : '') + (edit.type || 'Widget') + (edit.name ? ' · ' + edit.name : '')
      );
      if (edit.savedOnly) title.append(' · 已暂存');
      else {
        title.style.cursor = 'pointer';
        title.addEventListener('click', () => selectNode(edit.nodeId, true));
      }
      const rev = el('button', { className: 'mlui-btn danger', type: 'button' }, edit.savedOnly ? '移除记录' : '还原');
      rev.style.padding = '1px 6px';
      rev.style.fontSize = '10px';
      rev.addEventListener('click', () => revertNode(edit.savedOnly ? savedEditKey(edit) : edit.nodeId));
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
          '左键点选（自动穿透透明全屏壳）· 右键画布弹出「选择图层」· ⌘/Ctrl 深选叶子控件 · Alt 悬停看红线间距'
        )
      );
    } else if (node.kind === 'nvg-group') {
      const metaCard = el('div', { className: 'mlui-card' });
      const metaHead = el('div', { className: 'mlui-card-title' });
      const titleWrap = el('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '5px' } });
      titleWrap.appendChild(el('span', { className: 'mlui-origin-tag mlui-origin-nvg' }, 'NVG'));
      titleWrap.appendChild(el('span', null, 'NanoVG 分组 · ' + (node.name || '自绘层')));
      metaHead.appendChild(titleWrap);
      const actions = el('div', { style: { display: 'flex', gap: '4px' } });
      const lockBtn = el('button', { className: 'mlui-btn', type: 'button', style: { padding: '2px 6px', fontSize: '11px' } }, state.lockedIds.has(node.id) ? '解锁整组' : '锁定整组');
      lockBtn.addEventListener('click', () => toggleLock(node.id));
      const hideBtn = el('button', { className: 'mlui-btn', type: 'button', style: { padding: '2px 6px', fontSize: '11px' } }, state.tempHiddenIds.has(node.id) ? '恢复显示' : '整组隐藏');
      hideBtn.addEventListener('click', () => toggleTempHide(node.id));
      actions.appendChild(lockBtn);
      actions.appendChild(hideBtn);
      metaHead.appendChild(actions);
      metaCard.appendChild(metaHead);
      const srcStr = node.source && node.source.file ? node.source.file + (node.source.line ? ':' + node.source.line : '') : 'NanoVG 自绘';
      metaCard.appendChild(
        el('div', { style: { fontSize: '11px', color: 'var(--mlui-muted)', lineHeight: '1.5' } }, [
          el('div', null, '包含子节点：' + (node.groupCount || (node.children ? node.children.length : 0)) + ' 个'),
          el('div', null, '来源：' + srcStr),
          el('div', { style: { marginTop: '4px' } }, '展开左侧分组或在画布直接点选单个图形，即可实时偏移与导出修改。'),
        ])
      );
      inspectorEl.appendChild(metaCard);
    } else if (node.kind === 'nvg') {
      const pending = state.pendingEdits.get(node.id);
      const metaCard = el('div', { className: 'mlui-card' });
      const metaHead = el('div', { className: 'mlui-card-title' });
      const titleWrap = el('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '5px' } });
      titleWrap.appendChild(el('span', { className: 'mlui-origin-tag mlui-origin-nvg' }, 'NVG'));
      titleWrap.appendChild(el('span', null, node.type || 'NanoVG'));
      metaHead.appendChild(titleWrap);
      const actions = el('div', { style: { display: 'flex', gap: '4px' } });
      const lockBtn = el('button', { className: 'mlui-btn', type: 'button', style: { padding: '2px 6px', fontSize: '11px' } }, state.lockedIds.has(node.id) ? '解锁' : '锁定');
      lockBtn.addEventListener('click', () => toggleLock(node.id));
      actions.appendChild(lockBtn);
      if (pending) {
        const revBtn = el('button', { className: 'mlui-btn danger', type: 'button', style: { padding: '2px 6px', fontSize: '11px' } }, '还原');
        revBtn.addEventListener('click', () => revertNode(node.id));
        actions.appendChild(revBtn);
      }
      metaHead.appendChild(actions);
      metaCard.appendChild(metaHead);

      const srcText = node.source && node.source.file ? node.source.file + (node.source.line ? ':' + node.source.line : '') : 'NanoVG 动态绘制';
      const kv1 = el('div', { className: 'mlui-kv' });
      kv1.innerHTML = '绘制源码：<code></code>';
      kv1.querySelector('code').textContent = srcText;
      metaCard.appendChild(kv1);

      const kv2 = el('div', { className: 'mlui-kv' });
      kv2.textContent = '提示：拖拽/改数值可实时预览效果，点击顶栏「复制给 AI」发给 AI 即可修改对应源码。';
      metaCard.appendChild(kv2);
      inspectorEl.appendChild(metaCard);

      const geomCard = el('div', { className: 'mlui-card' });
      geomCard.appendChild(el('div', { className: 'mlui-card-title' }, 'NanoVG 坐标与尺寸（实时偏移）'));
      const grid = el('div', { className: 'mlui-grid2' });
      const { left: curX, top: curY, width: curW, height: curH } = geometry(node);

      function addNvgNum(label, key, val) {
        const f = el('div', { className: 'mlui-field' });
        f.appendChild(el('label', null, label));
        const input = el('input', { className: 'mlui-input', type: 'number', value: String(val) });
        input.step = 'any';
        const size = key === 'width' || key === 'height';
        if (size) input.min = '4';
        input.disabled = !canAdjust(node) || (size && node.type === 'NVGText');
        input.addEventListener('change', () => {
          const live = state.nodeById.get(node.id);
          if (!live) return;
          const num = input.valueAsNumber;
          if (!Number.isFinite(num) || (size && num < 4)) {
            input.value = String(geometry(live)[key]);
            return;
          }
          applyPatchToNode(live, { [key]: num }, false);
        });
        f.appendChild(input);
        grid.appendChild(f);
      }
      addNvgNum('X', 'left', curX);
      addNvgNum('Y', 'top', curY);
      addNvgNum('W', 'width', curW);
      addNvgNum('H', 'height', curH);
      geomCard.appendChild(grid);
      inspectorEl.appendChild(geomCard);
    } else {
      const props = uiProps(node);
      const parent = state.parentById.get(node.id);
      const pending = state.pendingEdits.get(node.id);

      const metaCard = el('div', { className: 'mlui-card' });
      const metaHead = el('div', { className: 'mlui-card-title' });
      const titleWrap = el('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '5px' } });
      titleWrap.appendChild(makeOriginBadge(node));
      titleWrap.appendChild(el('span', null, node.type || 'Widget'));
      metaHead.appendChild(titleWrap);
      const actions = el('div', { style: { display: 'flex', gap: '4px' } });
      if (parent) {
        const upBtn = el('button', { className: 'mlui-btn', type: 'button', style: { padding: '2px 6px', fontSize: '11px' } }, '选父级');
        upBtn.addEventListener('click', () => selectNode(parent.id, true));
        actions.appendChild(upBtn);
      }
      if (pending) {
        const revBtn = el('button', { className: 'mlui-btn danger', type: 'button', style: { padding: '2px 6px', fontSize: '11px' } }, '还原');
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

      if (node.isTransparentShell) {
        const kvShell = el('div', { className: 'mlui-kv', style: { color: '#fbbf24' } });
        kvShell.textContent = '透明分组壳（画布默认穿透，需修改可在左侧树点选或解锁）';
        metaCard.appendChild(kvShell);
      }
      inspectorEl.appendChild(metaCard);

      // Geometry + Alignment card
      const geomCard = el('div', { className: 'mlui-card' });
      geomCard.appendChild(el('div', { className: 'mlui-card-title' }, '坐标与尺寸（逻辑 px · 方向键微调）'));

      const { left: curLeft, top: curTop, width: curWidth, height: curHeight } = geometry(node);

      // Quick parent alignment buttons (Figma style)
      const pLayout = parent && parent.props && parent.props.$layout;
      if (pLayout && pLayout.w > 0 && pLayout.h > 0) {
        const alignRow = el('div', { className: 'mlui-align-row' });
        const aligns = [
          { icon: '⇤', title: '相对父级左对齐', prop: 'left', fraction: 0 },
          { icon: '↔', title: '相对父级水平居中', prop: 'left', fraction: 0.5 },
          { icon: '⇥', title: '相对父级右对齐', prop: 'left', fraction: 1 },
          { icon: '⤒', title: '相对父级顶对齐', prop: 'top', fraction: 0 },
          { icon: '↕', title: '相对父级垂直居中', prop: 'top', fraction: 0.5 },
          { icon: '⤓', title: '相对父级底对齐', prop: 'top', fraction: 1 },
        ];
        aligns.forEach((a) => {
          const b = el('button', { className: 'mlui-align-btn', type: 'button', title: a.title }, a.icon);
          b.disabled = !canAdjust(node);
          b.addEventListener('click', () => {
            const live = state.nodeById.get(node.id);
            const container = state.parentById.get(node.id);
            if (!canAdjust(live) || !container) return;
            const g = geometry(live);
            const parentGeometry = geometry(container);
            const free = a.prop === 'left' ? parentGeometry.width - g.width : parentGeometry.height - g.height;
            applyPatchToNode(live, { position: 'absolute', left: g.left, top: g.top, [a.prop]: Math.round(free * a.fraction) }, false);
            renderInspector();
          });
          alignRow.appendChild(b);
        });
        geomCard.appendChild(alignRow);
      }

      const grid = el('div', { className: 'mlui-grid2' });
      function addNumField(label, key, value, step, minVal, maxVal) {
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
        if (maxVal !== undefined) input.max = String(maxVal);
        input.disabled = !canAdjust(node);
        input.addEventListener('change', () => {
          const live = state.nodeById.get(node.id);
          if (!live) return;
          const num = input.valueAsNumber;
          const current = geometry(live);
          if (!Number.isFinite(num) || num < minVal || num > maxVal) {
            input.value = String(current[key] ?? uiProps(live)[key] ?? value);
            return;
          }
          const patch = key === 'left' || key === 'top'
            ? { position: 'absolute', left: current.left, top: current.top, [key]: num }
            : { [key]: num };
          applyPatchToNode(live, patch, false);
        });
        f.appendChild(input);
        grid.appendChild(f);
      }

      addNumField('X (left)', 'left', curLeft, 1);
      addNumField('Y (top)', 'top', curTop, 1);
      addNumField('W (width)', 'width', curWidth, 1, 4);
      addNumField('H (height)', 'height', curHeight, 1, 4);
      addNumField('透明度 (opacity)', 'opacity', props.opacity !== undefined ? props.opacity : 1, 0.05, 0, 1);
      addNumField('字号 (fontSize)', 'fontSize', props.fontSize !== undefined ? props.fontSize : 16, 1, 6);
      geomCard.appendChild(grid);

      const visRow = el('label', {
        style: { display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', fontSize: '12px' },
      });
      const visChk = el('input', { type: 'checkbox' });
      visChk.disabled = !canAdjust(node);
      visChk.checked = (props.visible ?? node.visible) !== false;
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
        tInput.disabled = !canAdjust(node);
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

    const editsCard = el('div', { className: 'mlui-card' });
    editsCard.appendChild(
      el('div', { className: 'mlui-card-title' }, '待发给 AI 的修改 (' + getEditsArray().length + ')')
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

  function drawRedlineMeasure(a, b, canvasRect) {
    const cs = getUiCoordinateSpace();
    const pxPerCssX = cs.logicalW / Math.max(1, canvasRect.width);
    const pxPerCssY = cs.logicalH / Math.max(1, canvasRect.height);

    function drawGuideLine(x1, y1, x2, y2, pxLabel) {
      svgEl.appendChild(
        svgElCreate('line', {
          x1, y1, x2, y2,
          stroke: '#f43f5e',
          'stroke-width': 1.5,
          'pointer-events': 'none',
        })
      );
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;
      const label = String(Math.round(pxLabel)) + 'px';
      const bw = label.length * 6.5 + 8;
      svgEl.appendChild(
        svgElCreate('rect', {
          x: mx - bw / 2,
          y: my - 8,
          width: bw,
          height: 15,
          rx: 3,
          fill: '#e11d48',
          'pointer-events': 'none',
        })
      );
      const t = svgElCreate('text', {
        x: mx,
        y: my + 3,
        fill: '#ffffff',
        'font-size': 10,
        'text-anchor': 'middle',
        'font-family': 'ui-monospace, SFMono-Regular, Menlo, monospace',
        'pointer-events': 'none',
      });
      t.textContent = label;
      svgEl.appendChild(t);
    }

    // Horizontal distance
    const midY = Math.max(Math.min(a.y + a.h / 2, b.y + b.h), b.y);
    if (a.x + a.w < b.x) {
      drawGuideLine(a.x + a.w, midY, b.x, midY, (b.x - (a.x + a.w)) * pxPerCssX);
    } else if (b.x + b.w < a.x) {
      drawGuideLine(b.x + b.w, midY, a.x, midY, (a.x - (b.x + b.w)) * pxPerCssX);
    } else {
      // Nested / overlapping: show left edge inset
      const diffL = Math.abs(a.x - b.x);
      if (diffL > 2) drawGuideLine(Math.min(a.x, b.x), a.y + a.h / 2, Math.max(a.x, b.x), a.y + a.h / 2, diffL * pxPerCssX);
    }

    // Vertical distance
    const midX = Math.max(Math.min(a.x + a.w / 2, b.x + b.w), b.x);
    if (a.y + a.h < b.y) {
      drawGuideLine(midX, a.y + a.h, midX, b.y, (b.y - (a.y + a.h)) * pxPerCssY);
    } else if (b.y + b.h < a.y) {
      drawGuideLine(midX, b.y + b.h, midX, a.y, (a.y - (b.y + b.h)) * pxPerCssY);
    } else {
      const diffT = Math.abs(a.y - b.y);
      if (diffT > 2) drawGuideLine(a.x + a.w / 2, Math.min(a.y, b.y), a.x + a.w / 2, Math.max(a.y, b.y), diffT * pxPerCssY);
    }
  }

  function renderSvgOverlay() {
    if (!svgEl || !state.editing) return;
    svgEl.innerHTML = '';
    const canvas = getCanvas();
    if (!canvas) return;
    const canvasRect = canvas.getBoundingClientRect();
    if (!(canvasRect.width > 0 && canvasRect.height > 0)) return;

    // 1. Optional Wireframe / Outlines mode (Shift+O)
    if (state.wireframe) {
      for (const node of state.nodeById.values()) {
        if (node.visible === false || state.tempHiddenIds.has(node.id)) continue;
        if (node.kind === 'nvg' && !state.showNvg) continue;
        const r = nodeToOverlayRect(node, canvasRect);
        if (!r) continue;
        svgEl.appendChild(
          svgElCreate('rect', {
            x: r.x,
            y: r.y,
            width: r.w,
            height: r.h,
            fill: 'none',
            stroke: node.kind === 'nvg' ? 'rgba(192,132,252,0.45)' : node.isTransparentShell ? 'rgba(148,163,184,0.28)' : 'rgba(56,189,248,0.42)',
            'stroke-width': 1,
            'stroke-dasharray': node.kind === 'nvg' || node.isTransparentShell ? '3 3' : '',
            'pointer-events': 'none',
          })
        );
      }
    }

    // 2. Hover outline
    const selNode = state.selectedId ? state.nodeById.get(state.selectedId) : null;
    const sr = selNode ? nodeToOverlayRect(selNode, canvasRect) : null;
    const hNode = state.hoveredId && state.hoveredId !== state.selectedId ? state.nodeById.get(state.hoveredId) : null;
    const hr = hNode ? nodeToOverlayRect(hNode, canvasRect) : null;
    if (hr) {
      const isNvg = hNode.kind === 'nvg';
      svgEl.appendChild(
        svgElCreate('rect', {
          x: hr.x,
          y: hr.y,
          width: hr.w,
          height: hr.h,
          fill: isNvg ? 'rgba(192, 132, 252, 0.1)' : 'rgba(56, 189, 248, 0.08)',
          stroke: state.altHeld && sr ? '#f43f5e' : isNvg ? '#c084fc' : '#38bdf8',
          'stroke-width': 1.5,
          'stroke-dasharray': '4 3',
          'pointer-events': 'none',
        })
      );
      if (state.altHeld && sr) {
        drawRedlineMeasure(sr, hr, canvasRect);
      }
    }

    // 3. Selected outline + 8 handles
    if (!sr || !selNode) return;
    const isNvgSel = selNode.kind === 'nvg';
    const strokeColor = isNvgSel ? '#c084fc' : '#38bdf8';
    const fillColor = isNvgSel ? 'rgba(192, 132, 252, 0.14)' : 'rgba(14, 165, 233, 0.12)';
    const badgeFill = isNvgSel ? '#9333ea' : '#0284c7';

    svgEl.appendChild(
      svgElCreate('rect', {
        x: sr.x,
        y: sr.y,
        width: sr.w,
        height: sr.h,
        fill: fillColor,
        stroke: strokeColor,
        'stroke-width': 2,
        'stroke-dasharray': isNvgSel ? '5 3' : '',
        'pointer-events': 'none',
      })
    );

    const wDim = isNvgSel ? Math.round(selNode.rect.w || 0) : Math.round((selNode.props && selNode.props.$layout && selNode.props.$layout.w) || 0);
    const hDim = isNvgSel ? Math.round(selNode.rect.h || 0) : Math.round((selNode.props && selNode.props.$layout && selNode.props.$layout.h) || 0);
    const dimText = (isNvgSel ? '[NVG] ' : '') + (selNode.name || selNode.type) + '  ' + wDim + '×' + hDim;
    const labelY = sr.y > 22 ? sr.y - 6 : sr.y + sr.h + 14;
    svgEl.appendChild(
      svgElCreate('rect', {
        x: Math.max(0, sr.x),
        y: labelY - 12,
        width: Math.min(280, dimText.length * 7 + 12),
        height: 16,
        rx: 3,
        fill: badgeFill,
        'pointer-events': 'none',
      })
    );
    const labelTxt = svgElCreate('text', {
      x: Math.max(0, sr.x) + 6,
      y: labelY,
      fill: '#ffffff',
      'font-size': 11,
      'font-family': 'ui-monospace, SFMono-Regular, Menlo, monospace',
      'pointer-events': 'none',
    });
    labelTxt.textContent = dimText;
    svgEl.appendChild(labelTxt);

    if (!canAdjust(selNode) || selNode.type === 'NVGText') return;

    const handleCoords = {
      nw: [sr.x, sr.y], n: [sr.x + sr.w / 2, sr.y], ne: [sr.x + sr.w, sr.y],
      e: [sr.x + sr.w, sr.y + sr.h / 2], se: [sr.x + sr.w, sr.y + sr.h],
      s: [sr.x + sr.w / 2, sr.y + sr.h], sw: [sr.x, sr.y + sr.h], w: [sr.x, sr.y + sr.h / 2],
    };
    for (let i = 0; i < HANDLE_DIRS.length; i++) {
      const dir = HANDLE_DIRS[i];
      if (selNode.type === 'NVGCircle' && dir !== 'e' && dir !== 's') continue;
      const pt = handleCoords[dir];
      svgEl.appendChild(
        svgElCreate('rect', {
          x: pt[0] - 4.5,
          y: pt[1] - 4.5,
          width: 9,
          height: 9,
          rx: 2,
          fill: '#ffffff',
          stroke: badgeFill,
          'stroke-width': 1.5,
          'data-handle': dir,
          style: 'cursor:' + HANDLE_CURSORS[dir],
        })
      );
    }
  }

  function hitTestAll(overlayX, overlayY, opts) {
    const includeShells = Boolean(opts && opts.includeShells);
    const includeLocked = Boolean(opts && opts.includeLocked);
    const deepSelect = Boolean(opts && opts.deepSelect);
    const canvas = getCanvas();
    if (!canvas) return [];
    const canvasRect = canvas.getBoundingClientRect();
    const canvasArea = Math.max(1, canvasRect.width * canvasRect.height);
    const hits = [];

    for (const node of state.nodeById.values()) {
      if (node.kind === 'nvg-group') continue;
      if (node.visible === false || isNodeOrAncestorHidden(node.id)) continue;
      if (node.kind === 'nvg' && !state.showNvg) continue;
      if (!includeLocked && isNodeOrAncestorLocked(node.id)) continue;
      const r = nodeToOverlayRect(node, canvasRect);
      if (!r) continue;
      if (overlayX >= r.x && overlayX <= r.x + r.w && overlayY >= r.y && overlayY <= r.y + r.h) {
        const area = r.w * r.h;
        const areaRatio = area / canvasArea;
        const shell = isTransparentShellNode(node, areaRatio);
        if (!includeShells && shell) continue;
        hits.push({
          node,
          area,
          areaRatio,
          shell,
          depth: state.depthById.get(node.id) || 0,
        });
      }
    }

    hits.sort((a, b) => {
      // Real visual controls always rank ahead of transparent grouping shells.
      if (a.shell !== b.shell) return a.shell ? 1 : -1;
      if (deepSelect) {
        // Deep Select (Cmd/Ctrl+Click): smallest / most specific visual leaf wins.
        if (Math.abs(a.area - b.area) > 4) return a.area - b.area;
        return b.depth - a.depth;
      }
      // Prefer UI controls over NVG background when overlapping, unless NVG is much smaller/specific.
      const aIsNvg = a.node.kind === 'nvg';
      const bIsNvg = b.node.kind === 'nvg';
      if (aIsNvg !== bIsNvg) {
        if (aIsNvg && a.area < b.area * 0.5) return -1;
        if (bIsNvg && b.area < a.area * 0.5) return 1;
        return aIsNvg ? 1 : -1;
      }
      if (a.depth !== b.depth) return b.depth - a.depth;
      return a.area - b.area;
    });
    return hits;
  }

  function openLayerContextMenu(clientX, clientY, overlayX, overlayY) {
    if (!ctxMenuEl) return;
    const hits = hitTestAll(overlayX, overlayY, { includeShells: true, includeLocked: true });
    ctxMenuEl.innerHTML = '';
    ctxMenuEl.appendChild(
      el('div', { className: 'mlui-ctx-title' }, hits.length ? '选择此处图层 (' + hits.length + ' 层)' : '此处无可选 UI / NanoVG 图层')
    );
    if (!hits.length) {
      ctxMenuEl.appendChild(el('div', { className: 'mlui-empty', style: { padding: '10px' } }, '未命中任何控件或自绘区域'));
    } else {
      hits.slice(0, 18).forEach((h) => {
        const n = h.node;
        const item = el('div', { className: 'mlui-ctx-item' + (h.shell ? ' shell' : '') });
        item.appendChild(makeOriginBadge(n));
        const lbl = el('span', { className: 'mlui-node-label' }, (n.name || n.type) + (state.lockedIds.has(n.id) ? ' 🔒' : ''));
        item.appendChild(lbl);
        const w = n.kind === 'nvg' ? Math.round(n.rect.w) : Math.round((n.props && n.props.$layout && n.props.$layout.w) || 0);
        const hh = n.kind === 'nvg' ? Math.round(n.rect.h) : Math.round((n.props && n.props.$layout && n.props.$layout.h) || 0);
        item.appendChild(el('span', { className: 'mlui-ctx-size' }, w + '×' + hh));
        item.addEventListener('mouseenter', () => {
          state.hoveredId = n.id;
          renderSvgOverlay();
        });
        item.addEventListener('click', (ev) => {
          ev.stopPropagation();
          selectNode(n.id, true);
        });
        ctxMenuEl.appendChild(item);
      });
    }
    ctxMenuEl.style.display = 'block';
    const mw = ctxMenuEl.offsetWidth || 260;
    const mh = ctxMenuEl.offsetHeight || 220;
    ctxMenuEl.style.left = Math.min(window.innerWidth - mw - 10, Math.max(8, clientX)) + 'px';
    ctxMenuEl.style.top = Math.min(window.innerHeight - mh - 10, Math.max(48, clientY)) + 'px';
  }

  function startPointerInteraction(ev) {
    if (!state.editing || state.drag || ev.isPrimary === false) return;
    const canvas = getCanvas();
    if (!canvas) return;
    const canvasRect = canvas.getBoundingClientRect();
    const ox = ev.clientX - canvasRect.left;
    const oy = ev.clientY - canvasRect.top;

    // Right click -> Figma Select Layer menu
    if (ev.button === 2) {
      ev.preventDefault();
      ev.stopPropagation();
      openLayerContextMenu(ev.clientX, ev.clientY, ox, oy);
      return;
    }
    if (ev.button !== 0) return;
    closeContextMenu();

    // 1. Check resize handle first
    const handleDir = ev.target && ev.target.getAttribute ? ev.target.getAttribute('data-handle') : null;
    if (handleDir && state.selectedId && !isNodeOrAncestorLocked(state.selectedId)) {
      const node = state.nodeById.get(state.selectedId);
      if (node) {
        beginDrag(ev, node, 'resize', handleDir);
        ev.preventDefault();
        return;
      }
    }

    // 2. Figma smart picking: auto-skip transparent shells & locked layers
    const deepSelect = ev.metaKey || ev.ctrlKey;
    const hits = hitTestAll(ox, oy, { includeShells: false, includeLocked: false, deepSelect });
    if (!hits.length) {
      selectNode(null, false);
      return;
    }

    const chosen = hits[0].node;
    const wasSelected = state.selectedId === chosen.id;
    selectNode(chosen.id, true);

    // Anti-accidental-drag: do not start dragging locked nodes; require small drag threshold
    if (isNodeOrAncestorLocked(chosen.id)) return;
    if (hits[0].shell && !wasSelected) return;

    beginDrag(ev, chosen, 'move');
    ev.preventDefault();
  }

  function beginDrag(ev, node, mode, dir) {
    if (!canAdjust(node)) return;
    const g = geometry(node);
    state.drag = { mode, dir, node, pointerId: ev.pointerId, moved: false,
      startClientX: ev.clientX, startClientY: ev.clientY,
      startLeft: g.left, startTop: g.top, startW: g.width, startH: g.height };
    if (overlayEl.hasPointerCapture && !overlayEl.hasPointerCapture(ev.pointerId)) {
      try { overlayEl.setPointerCapture(ev.pointerId); } catch {}
    }
  }

  function onPointerMove(ev) {
    if (!state.editing) return;
    const canvas = getCanvas();
    if (!canvas) return;
    const canvasRect = canvas.getBoundingClientRect();

    if (!state.drag) {
      if (ev.target === overlayEl || (svgEl && svgEl.contains(ev.target))) {
        const hits = hitTestAll(ev.clientX - canvasRect.left, ev.clientY - canvasRect.top, {
          includeShells: false,
          includeLocked: false,
          deepSelect: ev.metaKey || ev.ctrlKey,
        });
        const nextHover = hits.length ? hits[0].node.id : null;
        if (nextHover !== state.hoveredId) {
          state.hoveredId = nextHover;
          renderSvgOverlay();
        }
      }
      return;
    }

    if (ev.pointerId !== state.drag.pointerId) return;
    const dxCss = ev.clientX - state.drag.startClientX;
    const dyCss = ev.clientY - state.drag.startClientY;
    if (!state.drag.moved && Math.hypot(dxCss, dyCss) < 4) return;
    state.drag.moved = true;

    const cs = state.drag.node.kind === 'nvg' ? getNvgCoordinateSpace() : getUiCoordinateSpace();
    const dx = dxCss * (cs.logicalW / Math.max(1, canvasRect.width));
    const dy = dyCss * (cs.logicalH / Math.max(1, canvasRect.height));
    const snap = (v) => (state.snap && !ev.shiftKey ? Math.round(v / 10) * 10 : Math.round(v));

    if (state.drag.mode === 'move') {
      const nextLeft = snap(state.drag.startLeft + dx);
      const nextTop = snap(state.drag.startTop + dy);
      applyPatchToNode(
        state.drag.node,
        { position: 'absolute', left: nextLeft, top: nextTop },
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
        state.drag.node.type === 'NVGCircle' ? (d === 's' ? { height } : { width }) : { position: 'absolute', left, top, width, height },
        true
      );
    }
  }

  function onPointerUp(ev) {
    if (!state.drag || (ev && ev.pointerId !== state.drag.pointerId)) return;
    const pointerId = state.drag.pointerId;
    const wasMoved = state.drag.moved;
    state.drag = null;
    if (overlayEl?.hasPointerCapture?.(pointerId)) overlayEl.releasePointerCapture(pointerId);
    if (wasMoved) {
      flushPendingPatch();
      renderInspector();
      renderTree();
    }
  }

  function onKeyDown(ev) {
    if (ev.key === 'Alt') {
      if (!state.altHeld) {
        state.altHeld = true;
        renderSvgOverlay();
      }
    }
    if (guideBackdropEl?.classList.contains('open')) {
      if (ev.key === 'Escape') { ev.preventDefault(); closeGuideModal(); }
      ev.stopPropagation();
      return;
    }
    const active = document.activeElement;
    const isInput =
      active &&
      (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT' || active.isContentEditable);
    if (isInput) {
      if (document.getElementById('mlui-root')?.contains(active)) ev.stopPropagation();
      return;
    }
    if (ev.altKey && (ev.key === 'u' || ev.key === 'U')) {
      ev.preventDefault();
      setEditing(!state.editing);
      return;
    }
    if (!state.editing) return;
    if ((ev.ctrlKey || ev.metaKey) && !ev.shiftKey && !ev.altKey && ev.key.toLowerCase() === 'z') {
      ev.preventDefault();
      ev.stopPropagation();
      undoLastEdit();
      return;
    }
    if (ev.key === 'Escape') {
      ev.preventDefault();
      if (ctxMenuEl && ctxMenuEl.style.display === 'block') {
        closeContextMenu();
        return;
      }
      setEditing(false);
      return;
    }
    if (ev.shiftKey && (ev.key === 'o' || ev.key === 'O')) {
      ev.preventDefault();
      state.wireframe = !state.wireframe;
      if (wireframeBtn) wireframeBtn.classList.toggle('active', state.wireframe);
      renderSvgOverlay();
      return;
    }
    if (
      state.selectedId &&
      !isNodeOrAncestorLocked(state.selectedId) &&
      ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].indexOf(ev.key) !== -1
    ) {
      const node = state.nodeById.get(state.selectedId);
      if (!canAdjust(node) || ev.ctrlKey || ev.metaKey || ev.altKey) return;
      ev.preventDefault();
      ev.stopPropagation();
      const step = ev.shiftKey ? 10 : 1;
      const { left: curLeft, top: curTop } = geometry(node);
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

  function onKeyUp(ev) {
    if (ev.key === 'Alt' && state.altHeld) {
      state.altHeld = false;
      renderSvgOverlay();
    }
  }

  function handleHotReloadFeedback(events) {
    if (!Array.isArray(events)) return;
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (!ev || state.seenHotReloadIds.has(ev.id)) continue;
      state.seenHotReloadIds.add(ev.id);
      const clock = formatClockTime(new Date());
      const fileLabel = ev.relPath || '脚本';
      if (ev.mode === 'requires_restart') {
        setStatusDot('warn', '需刷新重开 ' + clock, {
          title: clock + ' · ' + fileLabel + ' 需刷新生效',
        });
        showToast('warn', ev.message || (fileLabel + ' 已保存，点击刷新重开生效'), {
          title: '代码已保存（需刷新）· ' + clock,
          reloadAction: true,
        });
      } else if (ev.mode === 'no_matching_widgets' || ev.mode === 'no_layout_change') {
        const detail = ev.mode === 'no_matching_widgets' ? '当前画面无匹配控件' : '布局属性未变化';
        setStatusDot('warn', detail, { title: fileLabel + ' 已保存' });
        showToast('warn', fileLabel + ' · ' + detail);
      } else if (!ev.ok) {
        const detail = ev.error || ev.failures?.[0]?.error || '当前画面未确认生效';
        setStatusDot('err', '热更新未生效 ' + clock, { title: fileLabel + ' · ' + detail });
        showToast('err', fileLabel + ' · ' + detail, { title: '热更新未生效 · ' + clock });
      } else {
        state.lastHotReloadAt = clock;
        state.lastHotReloadFile = fileLabel;
        setStatusDot('ready', '已热更新 ' + clock, {
          isHot: true,
          flash: true,
          title: '上次热更新 ' + clock + ' · ' + fileLabel + '（自动生效，无需重启）',
        });
        const toastTitle =
          ev.kind === 'ui_json'
            ? 'UI 布局已热更新 · ' + clock
            : '代码已热加载 · ' + clock;
        showToast('ok', ev.message || ('已热加载 ' + fileLabel + '（未重启）'), {
          title: toastTitle,
          ttl: 5200,
        });
      }
    }
  }

  let snapshotPostInFlight = false;
  const liveTabId = crypto.randomUUID();
  document.documentElement.dataset.makerLiveTab = liveTabId;
  function maybePostSnapshotToServer(snap) {
    if (snapshotPostInFlight || !snap) return;
    const now = Date.now();
    const inBurst = now < state.forceSnapshotUntil;
    if (!inBurst && now - state.lastSnapshotPostedAt < 650) return;
    state.lastSnapshotPostedAt = now;
    snapshotPostInFlight = true;
    fetch('/ui-live/snapshot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tabId: liveTabId,
        revision: snap.revision || 0,
        viewport: snap.viewport || null,
        nvgViewport: snap.nvgViewport || null,
        root: snap.root || null,
        nvgNodes: Array.isArray(snap.nvgNodes) ? snap.nvgNodes : [],
        nvgSampleCommand: snap.nvgSampleCommand,
        hotReloadEvents: Array.isArray(snap.hotReloadEvents) ? snap.hotReloadEvents : [],
      }),
    })
      .catch(() => {})
      .finally(() => {
        snapshotPostInFlight = false;
      });
  }

  function findNodeByIdOrName(queryId) {
    if (!queryId) return null;
    const direct = state.nodeById.get(queryId);
    if (direct) return direct;
    for (const node of state.nodeById.values()) {
      if (node.kind === 'nvg-group') continue;
      if (node.name === queryId || (node.props && node.props.id === queryId) || node.callKey === queryId) {
        return node;
      }
    }
    return null;
  }

  function handleServerCommand(cmd) {
    if (!cmd || typeof cmd.type !== 'string') return;
    if (cmd.tabId && cmd.tabId !== liveTabId) return;
    state.forceSnapshotUntil = Date.now() + 1400;
    if (cmd.type === 'viewport.set') {
      applyViewportPreset(cmd.preset || state.vpPreset, cmd.orientation || state.vpOrientation, true);
      return;
    }
    if (cmd.type === 'ui.external_mode') {
      setEditing(cmd.enabled === true);
      return;
    }
    if (cmd.type === 'ui.revert_all') {
      revertAll();
      state.tempHiddenIds.clear();
      state.hiddenNvgGroups.clear();
      sendCommand({ type: 'ui.restore_temp_hidden' });
      updateTreeHeaderTools();
      return;
    }
    if (cmd.type === 'ui.patch' && cmd.nodeId) {
      const node = findNodeByIdOrName(cmd.nodeId);
      if (node && cmd.props && typeof cmd.props === 'object') {
        applyPatchToNode(node, cmd.props, false);
        renderInspector();
        renderTree();
      } else {
        sendCommand(cmd);
      }
      return;
    }
    if (cmd.type === 'ui.temp_hide' && cmd.nodeId) {
      const node = findNodeByIdOrName(cmd.nodeId);
      if (node) {
        const wantHidden = cmd.hidden === true;
        const curHidden = state.tempHiddenIds.has(node.id);
        if (wantHidden !== curHidden) toggleTempHide(node.id);
      } else {
        sendCommand(cmd);
      }
      return;
    }
    sendCommand(cmd);
  }

  function pollTreeLoop() {
    const snap = readTreeFromFS();
    if (snap && !state.bridgeReady && state.lastTreeRevision === -1) {
      // Some Web runtimes retain the last tree on disk. Wait for this game's first live update.
      state.lastTreeRevision = snap.revision;
    } else if (snap && (state.bridgeReady || snap.revision !== state.lastTreeRevision)) {
      state.bridgeReady = true;
      if (Number.isSafeInteger(snap.lastCmdId)) {
        state.bridgeAcknowledgesCommands = true;
        let consumed = 0;
        while (consumed < state.commandLog.length && state.commandLog[consumed].id <= snap.lastCmdId) consumed++;
        if (consumed) state.commandLog.splice(0, consumed);
        for (const [id, revert] of state.awaitingRevert) {
          if (revert.cmdId <= snap.lastCmdId) state.awaitingRevert.delete(id);
        }
      }
      flushCommandsToFS();
      handleHotReloadFeedback(snap.hotReloadEvents);
      if (snap.revision !== state.lastTreeRevision) {
        const revChanged = true;
        state.lastTreeRevision = snap.revision;
        state.viewport = snap.viewport || null;
        state.nvgViewport = snap.nvgViewport || null;
        state.tree = snap.root || null;
        state.nvgNodes = Array.isArray(snap.nvgNodes) ? snap.nvgNodes : [];
        state.nodeById.clear();
        state.parentById.clear();
        state.depthById.clear();
        state.nvgLayerNode = null;
        if (state.tree) indexTree(state.tree, null, 0);
        if (state.nvgNodes.length) indexNvgNodes(state.nvgNodes);
        maybePostSnapshotToServer(snap);
        if (revChanged && state.editing) {
          syncOverlayPosition();
          renderTree();
          renderBreadcrumb();
          if (!state.drag) {
            const active = document.activeElement;
            const editingInspector =
              active && inspectorEl && inspectorEl.contains(active) && active.tagName === 'INPUT';
            if (!editingInspector) renderInspector();
          }
        }
      }
    }
    setTimeout(pollTreeLoop, state.editing ? 160 : 280);
  }

  const previewTabId =
    'tab_' + Math.random().toString(36).slice(2, 10) + '_' + Date.now().toString(36);
  let leaveBeaconSent = false;
  function notifyPreviewTabLeave() {
    if (leaveBeaconSent) return;
    leaveBeaconSent = true;
    const leaveUrl = '/ui-live/leave?tabId=' + encodeURIComponent(previewTabId);
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
        navigator.sendBeacon(leaveUrl);
        return;
      }
    } catch {
      // Fallback to keepalive fetch below.
    }
    try {
      fetch(leaveUrl, { method: 'POST', keepalive: true }).catch(() => {});
    } catch {
      // Ignore best-effort leave notification errors during tab unload.
    }
  }

  let eventsPollActive = false;
  let consecutivePollFailures = 0;
  let serverStoppedNotified = false;
  let stoppedOverlayEl = null;
  function hideStoppedOverlay() {
    if (stoppedOverlayEl && stoppedOverlayEl.parentNode) {
      stoppedOverlayEl.parentNode.removeChild(stoppedOverlayEl);
    }
    stoppedOverlayEl = null;
  }
  function showStoppedOverlay() {
    if (stoppedOverlayEl || typeof document === 'undefined' || !document.body) return;
    const mask = document.createElement('div');
    mask.id = 'mlui-stopped-overlay';
    mask.style.cssText =
      'position:fixed;inset:0;z-index:2147483646;display:flex;align-items:center;justify-content:center;' +
      'background:rgba(12,15,20,0.82);backdrop-filter:blur(4px);color:#e6edf5;' +
      'font:14px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;';
    const card = document.createElement('div');
    card.style.cssText =
      'max-width:360px;padding:20px 24px;border-radius:12px;background:#181d26;' +
      'border:1px solid rgba(255,255,255,0.12);text-align:center;box-shadow:0 12px 32px rgba(0,0,0,0.45);';
    const title = document.createElement('div');
    title.textContent = 'Web 预览已停止';
    title.style.cssText = 'font-size:16px;font-weight:600;margin-bottom:8px;color:#ffffff;';
    const desc = document.createElement('div');
    desc.textContent = '本地预览服务已关闭，可直接关闭此标签页，或在控制台重新点击「本地预览」启动。';
    desc.style.cssText = 'font-size:13px;color:#a8b3c2;';
    card.appendChild(title);
    card.appendChild(desc);
    mask.appendChild(card);
    document.body.appendChild(mask);
    stoppedOverlayEl = mask;
  }
  async function pollFileEventsLoop() {
    if (eventsPollActive) return;
    eventsPollActive = true;
    try {
      const res = await fetch(
        '/ui-live/events?since=' +
          state.eventSeq +
          '&cmdSince=' +
          state.serverCmdSeq +
          '&tabId=' +
          encodeURIComponent(previewTabId),
        { cache: 'no-store' }
      );
      if (res.ok) {
        consecutivePollFailures = 0;
        if (serverStoppedNotified) {
          serverStoppedNotified = false;
          hideStoppedOverlay();
        }
        const data = await res.json();
        if (typeof data.seq === 'number' && data.seq > state.eventSeq) {
          state.eventSeq = data.seq;
        }
        if (typeof data.cmdSeq === 'number' && data.cmdSeq > state.serverCmdSeq) {
          state.serverCmdSeq = data.cmdSeq;
        }
        if (Array.isArray(data.events) && data.events.length) {
          for (let i = 0; i < data.events.length; i++) {
            const ev = data.events[i];
            if (ev.kind !== 'lua' && ev.kind !== 'ui_json') continue;
            sendCommand({
              type: ev.kind + '.hotreload',
              relPath: ev.relPath,
              content: ev.content,
              previousContent: ev.previousContent,
              revision: ev.revision,
              fileSeq: ev.seq,
            });
          }
        }
        if (Array.isArray(data.commands) && data.commands.length) {
          for (let i = 0; i < data.commands.length; i++) {
            handleServerCommand(data.commands[i]);
          }
        }
      }
    } catch {
      consecutivePollFailures += 1;
      if (consecutivePollFailures >= 2 && !serverStoppedNotified) {
        serverStoppedNotified = true;
        try {
          window.close();
        } catch {
          // Ignore browser restriction if tab was not script-closable.
        }
        showStoppedOverlay();
        showToast('warn', '本地 Web 预览已停止，可直接关闭此标签页', { title: 'Web 预览已停止' });
      }
    } finally {
      eventsPollActive = false;
      setTimeout(pollFileEventsLoop, serverStoppedNotified ? 2500 : 350);
    }
  }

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
        if (item.id === 'fill') opts[j].textContent = item.label;
        else {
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
        JSON.stringify({ preset: nextPreset, orientation: nextOrient, w: nextDims.w, h: nextDims.h })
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
    sel.addEventListener('change', () => applyViewportPreset(sel.value, state.vpOrientation, true));
    const orientBtn = el('button', {
      id: idPrefix + '-vp-orient',
      className: 'mlui-btn',
      type: 'button',
      style: { padding: '3px 7px', fontSize: '11.5px', height: '26px' },
    });
    orientBtn.addEventListener('click', () => {
      applyViewportPreset(state.vpPreset, state.vpOrientation === 'portrait' ? 'landscape' : 'portrait', true);
    });
    vpSelects.push(sel);
    vpOrientBtns.push(orientBtn);
    wrap.appendChild(sel);
    wrap.appendChild(orientBtn);
    return wrap;
  }

  function buildGuideModal() {
    guideBackdropEl = el('div', { id: 'mlui-guide-backdrop' });
    const modal = el('div', { id: 'mlui-guide-modal', role: 'dialog', 'aria-label': 'UI调整操作与快捷键指南' });

    const head = el('div', { className: 'mlui-modal-head' });
    head.appendChild(el('h3', null, 'UI调整工作台 · Figma 风格操作与快捷键'));
    const closeX = el('button', { id: 'mlui-guide-close', className: 'mlui-modal-close', type: 'button', title: '关闭' }, '×');
    closeX.addEventListener('click', closeGuideModal);
    head.appendChild(closeX);
    modal.appendChild(head);

    const body = el('div', { className: 'mlui-modal-body' });
    const flow = el(
      'div',
      { className: 'mlui-guide-flow' },
      '使用流程：① 拖拽或改右侧数值（画面实时生效，不会直接改源码）→ ② 点击顶栏「复制给 AI」发给 AI 修改代码 → ③ 代码保存后自动热更新生效。'
    );
    body.appendChild(flow);
    const grid = el('div', { className: 'mlui-guide-grid' });
    const tips = [
      { k: '右键画布（推荐）', d: '弹出「选择图层」菜单，列出光标下重叠的所有 UI / NanoVG 图层，悬停高亮、点击精准选中不误拖。' },
      { k: '左键自动穿透透明壳', d: '全屏透明容器（如 rules_group）默认自动穿透，直接选中下方实体按钮/文字；改容器请在左侧树点击。' },
      { k: '⌘ / Ctrl + 左键', d: 'Figma 深度直选（Deep Select）：无视所有编组，直接命中光标下最具体的可见叶子控件。' },
      { k: '⌘ / Ctrl + Z', d: '撤销上一次调整。一次拖动或缩放算一步，在输入框中按此键可撤销文字输入。' },
      { k: '⌥ / Alt + 悬停', d: '红线间距标尺：选中控件后按住 Alt 悬停其他控件，实时显示水平/垂直精确像素间距。' },
      { k: '🔒 锁定 / 👁 临时隐藏', d: '左侧树每行悬停可锁住遮挡层（画布完全跳过）或临时隐藏弹窗（退出编辑自动恢复，不改源码）。' },
      { k: 'Shift+O / 方向键', d: 'Shift+O 开关全局轮廓线透视；方向键 1px、Shift+方向键 10px 调整坐标；Alt+U 开关编辑器；Esc 退出。' },
    ];
    tips.forEach((t) => {
      const card = el('div', { className: 'mlui-guide-item' });
      card.appendChild(el('div', { className: 'k' }, t.k));
      card.appendChild(el('div', { className: 'd' }, t.d));
      grid.appendChild(card);
    });
    body.appendChild(grid);

    const legend = el('div', { className: 'mlui-guide-legend' });
    legend.appendChild(el('strong', { style: { color: '#f1f5f9' } }, '统一层级树标识（与 UI 编辑器配色一致）：'));
    legend.appendChild(el('span', { className: 'mlui-tree-type', 'data-type': 'Panel' }, 'Panel'));
    legend.appendChild(el('span', { className: 'mlui-tree-type', 'data-type': 'Label' }, 'Label'));
    legend.appendChild(el('span', { className: 'mlui-tree-type', 'data-type': 'Button' }, 'Button'));
    legend.appendChild(el('span', { className: 'mlui-tree-type', 'data-type': 'NanoVG' }, 'NanoVG'));
    legend.appendChild(el('span', { className: 'mlui-origin-tag mlui-origin-json' }, '*.ui.json'));
    legend.appendChild(el('span', null, '静态布局根'));
    legend.appendChild(el('span', { className: 'mlui-origin-tag mlui-origin-lua' }, '*.lua'));
    legend.appendChild(el('span', null, 'Lua 构建视图根'));
    legend.appendChild(el('span', { className: 'mlui-origin-tag mlui-origin-shell' }, '壳'));
    legend.appendChild(el('span', null, '透明穿透容器'));
    body.appendChild(legend);
    modal.appendChild(body);

    const foot = el('div', { className: 'mlui-modal-foot' });
    const chkLabel = el('label');
    guideNoMoreChk = el('input', { id: 'mlui-guide-nomore', type: 'checkbox' });
    chkLabel.appendChild(guideNoMoreChk);
    chkLabel.appendChild(document.createTextNode('不再自动提示（可随时点顶栏「?」查看）'));
    const okBtn = el('button', { id: 'mlui-guide-ok', className: 'mlui-btn primary', type: 'button' }, '我知道了');
    okBtn.addEventListener('click', closeGuideModal);
    foot.appendChild(chkLabel);
    foot.appendChild(okBtn);
    modal.appendChild(foot);

    guideBackdropEl.appendChild(modal);
    guideBackdropEl.addEventListener('click', (ev) => {
      if (ev.target === guideBackdropEl) closeGuideModal();
    });
    return guideBackdropEl;
  }

  function persistPanelLayout() {
    try {
      localStorage.setItem(
        PANEL_LAYOUT_STORAGE_KEY,
        JSON.stringify({
          left: panelLayout.leftW,
          right: panelLayout.rightW,
          leftVisible: panelLayout.leftVisible,
          rightVisible: panelLayout.rightVisible,
        })
      );
    } catch {}
  }

  function computeEffectivePanelWidths() {
    const vw = Math.max(320, window.innerWidth || 1280);
    const maxTotal = Math.max(240, vw - MIN_STAGE_W);
    let lw = panelLayout.leftVisible ? Math.max(MIN_PANEL_W, Math.round(panelLayout.leftW)) : 0;
    let rw = panelLayout.rightVisible ? Math.max(MIN_PANEL_W, Math.round(panelLayout.rightW)) : 0;
    if (lw + rw > maxTotal) {
      if (lw > 0 && rw > 0) {
        const scale = maxTotal / (lw + rw);
        lw = Math.max(120, Math.floor(lw * scale));
        rw = Math.max(120, Math.floor(maxTotal - lw));
      } else if (lw > 0) {
        lw = Math.max(120, maxTotal);
      } else if (rw > 0) {
        rw = Math.max(120, maxTotal);
      }
    }
    return { lw, rw };
  }

  function updatePanelToggle(kind, visible) {
    const btn = kind === 'left' ? leftSplitToggleEl : rightSplitToggleEl;
    if (!btn) return;
    const name = kind === 'left' ? '左侧树状图' : '右侧属性面板';
    const label = (visible ? '隐藏' : '显示') + name;
    btn.textContent = visible ? (kind === 'left' ? '◀' : '▶') : kind === 'left' ? '▶' : '◀';
    btn.setAttribute('aria-label', label);
    btn.title = label;
    btn.setAttribute('aria-expanded', String(visible));
  }

  function applyPanelSizes(notifyResize) {
    const rootEl = document.documentElement;
    const eff = computeEffectivePanelWidths();
    rootEl.style.setProperty('--mlui-left-w', eff.lw + 'px');
    rootEl.style.setProperty('--mlui-right-w', eff.rw + 'px');
    rootEl.classList.toggle('mlui-left-hidden', !panelLayout.leftVisible);
    rootEl.classList.toggle('mlui-right-hidden', !panelLayout.rightVisible);
    updatePanelToggle('left', panelLayout.leftVisible);
    updatePanelToggle('right', panelLayout.rightVisible);
    if (state.editing) {
      if (notifyResize) {
        dispatchingPanelResize = true;
        try {
          window.dispatchEvent(new Event('resize'));
        } finally {
          dispatchingPanelResize = false;
        }
      }
      syncOverlayPosition();
    }
  }

  function togglePanel(kind) {
    if (kind === 'left') panelLayout.leftVisible = !panelLayout.leftVisible;
    else if (kind === 'right') panelLayout.rightVisible = !panelLayout.rightVisible;
    else return;
    persistPanelLayout();
    applyPanelSizes(true);
  }

  function resetPanelLayout(kind) {
    if (!kind || kind === 'left') {
      panelLayout.leftW = DEFAULT_LEFT_W;
      panelLayout.leftVisible = true;
    }
    if (!kind || kind === 'right') {
      panelLayout.rightW = DEFAULT_RIGHT_W;
      panelLayout.rightVisible = true;
    }
    persistPanelLayout();
    applyPanelSizes(true);
  }

  function createPanelSplitter(kind) {
    const isLeft = kind === 'left';
    const split = el('div', {
      id: isLeft ? 'mlui-split-left' : 'mlui-split-right',
      className: 'mlui-split-v',
      'data-split': kind,
      role: 'separator',
      'aria-orientation': 'vertical',
      'aria-label': isLeft ? '拖拽调整左侧树状图宽度（双击重置）' : '拖拽调整右侧属性面板宽度（双击重置）',
      title: '拖拽调整宽度，双击恢复默认',
    });
    const toggleBtn = el('button', {
      type: 'button',
      className: 'mlui-split-toggle',
      'data-toggle': kind,
    });
    toggleBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      togglePanel(kind);
    });
    split.appendChild(toggleBtn);
    if (isLeft) leftSplitToggleEl = toggleBtn;
    else rightSplitToggleEl = toggleBtn;

    split.addEventListener('dblclick', (ev) => {
      if (ev.target && ev.target.closest && ev.target.closest('[data-toggle]')) return;
      ev.preventDefault();
      ev.stopPropagation();
      resetPanelLayout(kind);
    });

    split.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return;
      if (ev.target && ev.target.closest && ev.target.closest('[data-toggle]')) return;
      ev.preventDefault();
      ev.stopPropagation();
      const pointerId = ev.pointerId;
      if (typeof split.setPointerCapture === 'function') {
        try {
          split.setPointerCapture(pointerId);
        } catch {}
      }
      split.classList.add('dragging');
      document.documentElement.classList.add('mlui-resizing');

      const startX = ev.clientX;
      const effStart = computeEffectivePanelWidths();
      const wasVisible = isLeft ? panelLayout.leftVisible : panelLayout.rightVisible;
      const startW = wasVisible ? (isLeft ? effStart.lw : effStart.rw) : 0;

      function onMove(mv) {
        const delta = isLeft ? mv.clientX - startX : startX - mv.clientX;
        const vw = Math.max(320, window.innerWidth || 1280);
        const effCur = computeEffectivePanelWidths();
        const otherW = isLeft ? effCur.rw : effCur.lw;
        const maxW = Math.max(MIN_PANEL_W, vw - otherW - MIN_STAGE_W);
        if (!wasVisible) {
          if (delta < 24) return;
          if (isLeft) {
            panelLayout.leftVisible = true;
            panelLayout.leftW = Math.max(MIN_PANEL_W, Math.min(maxW, Math.round(delta)));
          } else {
            panelLayout.rightVisible = true;
            panelLayout.rightW = Math.max(MIN_PANEL_W, Math.min(maxW, Math.round(delta)));
          }
        } else {
          const nextW = Math.max(MIN_PANEL_W, Math.min(maxW, Math.round(startW + delta)));
          if (isLeft) panelLayout.leftW = nextW;
          else panelLayout.rightW = nextW;
        }
        applyPanelSizes(false);
      }

      function finish() {
        split.classList.remove('dragging');
        document.documentElement.classList.remove('mlui-resizing');
        if (typeof split.releasePointerCapture === 'function') {
          try {
            if (!split.hasPointerCapture || split.hasPointerCapture(pointerId)) {
              split.releasePointerCapture(pointerId);
            }
          } catch {}
        }
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', finish);
        window.removeEventListener('pointercancel', finish);
        window.removeEventListener('blur', finish);
        persistPanelLayout();
        applyPanelSizes(true);
      }

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', finish);
      window.addEventListener('pointercancel', finish);
      window.addEventListener('blur', finish);
    });

    return split;
  }

  function mountUI() {
    const root = el('div', { id: 'mlui-root' });

    // Play-mode pill
    pillEl = el('div', { id: 'mlui-pill' });
    const hotTip = '保存 scripts/**/*.lua 或 **/*.ui.json 将自动热加载，无需重启';
    pillDot = el('span', { className: 'mlui-dot', title: hotTip });
    pillLabel = el('span', { className: 'mlui-pill-label', title: hotTip }, '热更新就绪');
    editBtn = el('button', { id: 'mlui-open-btn', className: 'mlui-btn primary', type: 'button', title: '打开三栏 UI调整工作台 (Alt+U)' }, 'UI调整');
    pillCount = el('span', { className: 'mlui-badge', style: { display: 'none' } }, '0');
    editBtn.appendChild(pillCount);
    editBtn.addEventListener('click', () => setEditing(true));
    pillEl.appendChild(pillDot);
    pillEl.appendChild(pillLabel);
    pillEl.appendChild(el('span', { className: 'mlui-pill-sep' }));
    pillEl.appendChild(createViewportControlPair('mlui-pill'));
    pillEl.appendChild(el('span', { className: 'mlui-pill-sep' }));
    pillEl.appendChild(editBtn);
    root.appendChild(pillEl);

    toastContainer = el('div', { id: 'mlui-toasts' });
    root.appendChild(toastContainer);

    const wb = el('div', { id: 'mlui-workbench' });

    // Topbar
    const topbar = el('div', { id: 'mlui-topbar' });
    const leftGroup = el('div', { className: 'mlui-topbar-group' });
    leftGroup.appendChild(el('span', { className: 'mlui-brand' }, 'Maker UI调整'));
    const exitBtn = el('button', { className: 'mlui-btn', type: 'button' }, '← 试玩');
    exitBtn.addEventListener('click', () => setEditing(false));
    freezeBtn = el('button', { className: 'mlui-btn', type: 'button' }, '⏸ 冻结');
    freezeBtn.addEventListener('click', toggleFreeze);
    snapBtn = el('button', { className: 'mlui-btn', type: 'button', title: '10px 网格吸附' }, '网格');
    snapBtn.addEventListener('click', () => {
      state.snap = !state.snap;
      snapBtn.classList.toggle('active', state.snap);
    });
    wireframeBtn = el('button', { className: 'mlui-btn', type: 'button', title: '透视全部 UI / NanoVG 边界轮廓线 (Shift+O)' }, '轮廓线');
    wireframeBtn.addEventListener('click', () => {
      state.wireframe = !state.wireframe;
      wireframeBtn.classList.toggle('active', state.wireframe);
      renderSvgOverlay();
    });
    leftGroup.appendChild(exitBtn);
    leftGroup.appendChild(createViewportControlPair('mlui-top'));
    leftGroup.appendChild(freezeBtn);
    leftGroup.appendChild(snapBtn);
    leftGroup.appendChild(wireframeBtn);

    const rightGroup = el('div', { className: 'mlui-topbar-group' });
    undoAllBtn = el('button', { className: 'mlui-btn danger', type: 'button', disabled: 'true' }, '全部还原');
    undoAllBtn.addEventListener('click', revertAll);
    copyPromptBtn = el(
      'button',
      {
        className: 'mlui-btn primary',
        type: 'button',
        disabled: 'true',
        title: '复制UI调整记录发给 AI 修改源码（同时自动暂存供 AI 读取）',
      },
      '复制给 AI'
    );
    copyPromptBtn.addEventListener('click', async () => {
      const prompt = formatPrompt(getEditsArray());
      const copied = (async () => {
        try { await navigator.clipboard.writeText(prompt); return true; } catch { return false; }
      })();
      const [ok, saved] = await Promise.all([copied, saveEditsToServer(true)]);
      if (ok && saved) showToast('ok', '已复制并暂存，可粘贴给 AI 修改代码');
      else if (ok) showToast('warn', '已复制，暂存失败。请粘贴给 AI 或再次点击重试');
      else if (saved) showToast('warn', '剪贴板不可用，改动已暂存，可让 AI 读取UI调整记录');
      else showToast('err', '复制和暂存都失败了，改动仍在当前页面，请重试');
    });
    const reloadPageBtn = el('button', { className: 'mlui-btn', type: 'button', title: '重新加载游戏页面' }, '↻');
    reloadPageBtn.addEventListener('click', reloadPreview);
    const helpBtn = el('button', { id: 'mlui-help-btn', className: 'mlui-btn circle', type: 'button', title: '操作指引与快捷键' }, '?');
    helpBtn.addEventListener('click', openGuideModal);

    topHotEl = el('div', { className: 'mlui-topbar-hot' });
    topHotDot = el('span', { className: 'mlui-dot', title: hotTip });
    topHotLabel = el('span', { className: 'mlui-pill-label', title: hotTip }, '热更新就绪');
    topHotEl.appendChild(topHotDot);
    topHotEl.appendChild(topHotLabel);

    rightGroup.appendChild(topHotEl);
    rightGroup.appendChild(undoAllBtn);
    rightGroup.appendChild(copyPromptBtn);
    rightGroup.appendChild(reloadPageBtn);
    rightGroup.appendChild(helpBtn);

    topbar.appendChild(leftGroup);
    topbar.appendChild(rightGroup);
    wb.appendChild(topbar);

    // Left hierarchy panel
    const leftPanel = el('div', { id: 'mlui-left' });
    const leftHead = el('div', { className: 'mlui-panel-head' });
    const leftTitleRow = el('div', { className: 'mlui-panel-title' });
    leftTitleRow.appendChild(el('span', null, '层级树'));
    const headActions = el('span', { className: 'mlui-head-actions' });
    unlockAllBtn = el('button', { className: 'mlui-mini-link', type: 'button', style: { display: 'none' } }, '解锁');
    unlockAllBtn.addEventListener('click', () => {
      state.lockedIds.clear();
      updateTreeHeaderTools();
      renderTree();
      renderSvgOverlay();
    });
    unhideAllBtn = el('button', { className: 'mlui-mini-link', type: 'button', style: { display: 'none' } }, '显隐恢复');
    unhideAllBtn.addEventListener('click', () => {
      state.tempHiddenIds.clear();
      state.hiddenNvgGroups.clear();
      sendCommand({ type: 'ui.restore_temp_hidden' });
      updateTreeHeaderTools();
      renderTree();
      renderSvgOverlay();
    });
    headActions.appendChild(unlockAllBtn);
    headActions.appendChild(unhideAllBtn);
    leftTitleRow.appendChild(headActions);
    leftHead.appendChild(leftTitleRow);

    const searchInput = el('input', {
      className: 'mlui-input',
      type: 'search',
      placeholder: '搜索控件 / NVG / 文案 / 源码…',
    });
    searchInput.addEventListener('input', () => {
      state.search = searchInput.value;
      renderTree();
    });
    leftHead.appendChild(searchInput);

    const filters = el('div', { className: 'mlui-filters' });
    function addFilter(text, checked, onChange) {
      const lb = el('label');
      const chk = el('input', { type: 'checkbox' });
      chk.checked = checked;
      chk.addEventListener('change', () => onChange(chk.checked));
      lb.appendChild(chk);
      lb.appendChild(document.createTextNode(text));
      filters.appendChild(lb);
    }
    addFilter('仅可见', state.onlyVisible, (v) => { state.onlyVisible = v; renderTree(); });
    addFilter('藏透明壳', state.hideShells, (v) => { state.hideShells = v; renderTree(); });
    addFilter('含 NVG', state.showNvg, (v) => { state.showNvg = v; renderTree(); renderSvgOverlay(); });
    leftHead.appendChild(filters);
    leftPanel.appendChild(leftHead);

    treeEl = el('div', { id: 'mlui-tree' });
    leftPanel.appendChild(treeEl);
    wb.appendChild(leftPanel);
    wb.appendChild(createPanelSplitter('left'));

    // Right inspector panel
    const rightPanel = el('div', { id: 'mlui-right' });
    const rightHead = el('div', { className: 'mlui-panel-head' });
    rightHead.appendChild(el('div', { className: 'mlui-panel-title' }, '属性调整 & 变更清单'));
    rightPanel.appendChild(rightHead);
    inspectorEl = el('div', { id: 'mlui-inspector' });
    rightPanel.appendChild(inspectorEl);
    wb.appendChild(rightPanel);
    wb.appendChild(createPanelSplitter('right'));

    // Center SVG overlay + Breadcrumb + Right-click menu
    overlayEl = el('div', { id: 'mlui-stage-overlay' });
    svgEl = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svgEl.id = 'mlui-stage-svg';
    overlayEl.appendChild(svgEl);
    overlayEl.addEventListener('pointerdown', startPointerInteraction);
    overlayEl.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
    });
    wb.appendChild(overlayEl);

    breadcrumbEl = el('div', { id: 'mlui-breadcrumb' });
    wb.appendChild(breadcrumbEl);

    ctxMenuEl = el('div', { id: 'mlui-ctx-menu' });
    wb.appendChild(ctxMenuEl);

    wb.appendChild(buildGuideModal());
    root.appendChild(wb);
    document.body.appendChild(root);

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    overlayEl.addEventListener('lostpointercapture', onPointerUp);
    window.addEventListener('blur', () => {
      onPointerUp();
      state.altHeld = false;
      renderSvgOverlay();
    });
    const closeMenuOnOutside = (ev) => {
      if (ctxMenuEl && ctxMenuEl.style.display === 'block' && !ctxMenuEl.contains(ev.target)) {
        closeContextMenu();
      }
    };
    window.addEventListener('pointerdown', closeMenuOnOutside);
    window.addEventListener('click', closeMenuOnOutside);
    window.addEventListener('resize', () => {
      if (!dispatchingPanelResize) applyPanelSizes(false);
      else syncOverlayPosition();
    });
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('pagehide', notifyPreviewTabLeave);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) void pollFileEventsLoop();
    });

    const canvas = getCanvas();
    if (canvas && typeof ResizeObserver === 'function') {
      new ResizeObserver(syncOverlayPosition).observe(canvas);
    }

    applyPanelSizes(false);
    applyViewportPreset(state.vpPreset, state.vpOrientation, false);
    updatePendingBadge();
    updateTreeHeaderTools();
    void loadSavedEdits().catch(() => showToast('warn', '暂存记录读取失败，下次保存时会重试'));
    pollTreeLoop();
    pollFileEventsLoop();
  }

  window.__MAKER_LIVE_UI__ = {
    getState: () => {
      const effPanels = computeEffectivePanelWidths();
      return {
        editing: state.editing,
        frozen: state.frozen,
        wireframe: state.wireframe,
        bridgeReady: state.bridgeReady,
        nodeCount: state.nodeById.size,
        nvgCount: state.nvgNodes.length,
        selectedId: state.selectedId,
        lockedCount: state.lockedIds.size,
        tempHiddenCount: state.tempHiddenIds.size,
        pendingEditsCount: getEditsArray().length,
        eventSeq: state.eventSeq,
        lastHotStatus: state.lastHotStatus,
        lastHotReloadAt: state.lastHotReloadAt,
        lastHotReloadFile: state.lastHotReloadFile,
        viewportPreset: state.vpPreset,
        viewportOrientation: state.vpOrientation,
        guideOpen: Boolean(guideBackdropEl && guideBackdropEl.classList.contains('open')),
        leftPanelWidth: effPanels.lw,
        rightPanelWidth: effPanels.rw,
        leftPanelVisible: panelLayout.leftVisible,
        rightPanelVisible: panelLayout.rightVisible,
      };
    },
    setViewport: (presetId, orientation) => applyViewportPreset(presetId, orientation, true),
    getViewport: () => resolveViewportDims(state.vpPreset, state.vpOrientation),
    setEditing,
    togglePanel,
    resetPanelLayout,
    openGuide: openGuideModal,
    closeGuide: closeGuideModal,
    toggleLock,
    toggleTempHide,
    selectNode,
    applyPatch: (nodeId, props) => {
      const node = state.nodeById.get(nodeId);
      if (!canAdjust(node)) return false;
      applyPatchToNode(node, props, false);
      renderInspector();
      return true;
    },
    saveEdits: () => saveEditsToServer(true),
    getNodes: () =>
      Array.from(state.nodeById.values())
        .filter((n) => n.kind !== 'nvg-group')
        .map((n) => ({
          id: n.id,
          kind: n.kind || 'ui',
          origin: n.origin,
          uiJsonFile: n.uiJsonFile || null,
          isDynamicLoop: Boolean(n.isDynamicLoop),
          type: n.type,
          name: n.name,
          path: n.path,
          visible: n.visible,
          isTransparentShell: Boolean(n.isTransparentShell),
          source: n.source,
          layout: n.kind === 'nvg' ? n.rect : (n.props && n.props.$layout),
        })),
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountUI, { once: true });
  } else {
    mountUI();
  }
})();
`;
