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

import { MAKER_DESIGN_TOKENS, renderMakerIcon } from '../designSystem/index.js';

const { typography, surfaces } = MAKER_DESIGN_TOKENS;
const chrome = surfaces.dark;

export const LIVE_UI_OVERLAY_CSS = `
:root {
  --mlui-bg: ${chrome.chrome};
  --mlui-surface: ${chrome.card};
  --mlui-hover: ${chrome.raised};
  --mlui-input: ${chrome.input};
  --mlui-border: ${chrome.hairline};
  --mlui-text: ${chrome.inkPrimary};
  --mlui-muted: ${chrome.inkTertiary};
  --mlui-accent: #15c5ce;
  --mlui-selected: #203e40;
  --mlui-green: #80bf9d;
  --mlui-amber: #e6b66f;
  --mlui-red: #ef918b;
  --mlui-left-w: 270px;
  --mlui-right-w: 280px;
  --mlui-top-h: 56px;
  --mlui-crumb-h: 34px;
  --mlui-glass: #29292c;
  --mlui-edge: rgba(255,255,255,.11);
  --mlui-shadow: 0 10px 32px #08090d38, inset 0 1px 0 #ffffff08;
  --mlui-motion: cubic-bezier(.2,.8,.2,1);
}
@supports (backdrop-filter: blur(12px)) {
  :root { --mlui-glass: rgba(32,36,46,.68); }
}
html.mlui-editing:root {
  min-height: 100dvh;
  background:
    radial-gradient(circle, #c4dbff30 .85px, transparent 1px) center / 18px 18px,
    radial-gradient(ellipse at 12% 10%, #2a525e, transparent 51%),
    radial-gradient(ellipse at 86% 96%, #423956, transparent 50%),
    linear-gradient(135deg,#1e2736,#141822 60%,#202531) !important;
  overflow: hidden;
}

/* Aspect-ratio letterbox stage framing: guarantees 100% full-screen visibility with zero clipping */
html.mlui-framed:not(.mlui-editing) {
  background: ${chrome.page} !important;
}
html.mlui-editing body { background: transparent !important; }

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
  --mlui-stage-x: calc(var(--mlui-left-w) + 27px);
  --mlui-stage-y: calc(var(--mlui-top-h) + 26px);
  --mlui-stage-w: calc(100vw - var(--mlui-left-w) - var(--mlui-right-w) - 42px);
  --mlui-stage-h: calc(100vh - var(--mlui-top-h) - var(--mlui-crumb-h) - 42px);
  --mlui-stage-h: calc(100dvh - var(--mlui-top-h) - var(--mlui-crumb-h) - 42px);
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
  box-shadow: 0 0 0 1px var(--mlui-border);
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
  right: auto !important;
  bottom: auto !important;
}

/* During a runtime resize the engine samples the full viewport, independent of the editor chrome. */
html.mlui-editing.mlui-measure #canvas {
  transform: none !important;
  width: 100vw !important;
  height: 100dvh !important;
}
html.mlui-editing.mlui-measure.mlui-framed #canvas {
  width: min(100vw, calc(100dvh * var(--mlui-vp-w) / var(--mlui-vp-h))) !important;
  height: min(100dvh, calc(100vw * var(--mlui-vp-h) / var(--mlui-vp-w))) !important;
}

/* Hide official top-left floating menu button while Edit Mode topbar is active */
html.mlui-editing #mlui-pill,
html.mlui-editing #floatingActionButtonContainer,
html.mlui-editing .fab-overlay {
  display: none !important;
}

#mlui-root {
  font-family: ${typography.fontUi};
  text-align: left;
  color-scheme: dark;
  font-size: 12px;
  color: var(--mlui-text);
  line-height: 1.4;
}

#mlui-root * {
  box-sizing: border-box;
}

#mlui-root :is(.mlui-glass, #mlui-guide-modal, #mlui-ctx-menu, .mlui-toast, #mlui-rulers canvas, #mlui-breadcrumb) {
  background: linear-gradient(125deg,#e1faff0a,transparent 55%,#cbbdff06),var(--mlui-glass);
  border: 1px solid var(--mlui-edge);
  box-shadow: var(--mlui-shadow);
  backdrop-filter: blur(22px) saturate(1.3);
  -webkit-backdrop-filter: blur(22px) saturate(1.3);
}
.mlui-device { display: flex; align-items: center; gap: 3px; }
.mlui-device .mlui-btn:first-child { background: #ffffff0a; }
.mlui-device-name { max-width: 132px; text-overflow: ellipsis; overflow: hidden; }
#mlui-popup {
  position: fixed;
  z-index: 100055;
  padding: 6px;
  width: min(298px, calc(100vw - 16px));
  max-height: min(500px, calc(100vh - 16px));
  overflow: auto;
  border-radius: 14px;
  animation: mlui-arrive .16s var(--mlui-motion);
}
.mlui-menu-title { padding: 10px 10px 5px; font-weight: 500; font-size: 11px; color: var(--mlui-muted); }
#mlui-popup .mlui-btn { width: 100%; gap: 9px; justify-content: flex-start; min-height: 33px; }
#mlui-popup .mlui-btn:hover { background: #ffffff12; }
#mlui-popup small { color: #b3b3be; margin-left: auto; font-size: 11px; font-variant-numeric: tabular-nums; }
#mlui-popup .active { background: #15c5ce1a; }
#mlui-popup .active small { color: inherit; }
@keyframes mlui-arrive { from { opacity: 0; transform: translateY(-5px) scale(.985); } }

.mlui-pill-sep {
  width: 1px;
  height: 14px;
  background: var(--mlui-border);
  flex: none;
}

/* Play-mode floating pill */
#mlui-pill {
  position: fixed;
  top: 14px;
  right: 14px;
  z-index: 100020;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px;
  border-radius: 15px;
  max-width: calc(100vw - 16px);
  animation: mlui-arrive .2s var(--mlui-motion);
}
#mlui-pill.compact > :not(.mlui-grip, #mlui-fold) { display:none; }
.mlui-grip { cursor: grab; touch-action: none; color: var(--mlui-muted); padding: 6px 2px; }
.mlui-grip:active { cursor: grabbing; }
#mlui-root button:active:not(:disabled) { transform: scale(.96); }
#mlui-root button svg { flex: none; }
#mlui-root .mlui-btn { border-radius: 8px; flex-shrink: 0; }
#mlui-open-btn { padding: 6px 13px; }
@keyframes mlui-status { 50% { transform: scale(1.6); } }
.mlui-hot-flash .mlui-dot { animation: mlui-status .4s ease-out; }

.mlui-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--mlui-green);
  flex: none;
}
.mlui-dot.warn { background: var(--mlui-amber); }
.mlui-dot.err { background: var(--mlui-red); }
.mlui-pill-label {
  font-size: 11px;
  color: var(--mlui-muted);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.mlui-pill-label.is-hot { color: var(--mlui-green); }
#mlui-root .mlui-rebuild.pending { color: var(--mlui-amber); background: rgba(255,181,58,.13); }
#mlui-root .mlui-rebuild:disabled { opacity:.75; cursor:progress; }
@media (max-width: 480px) {
  #mlui-pill .mlui-tool-label { display:none; }
  #mlui-pill .mlui-rebuild.pending .mlui-tool-label { display:inline; }
  #mlui-pill .mlui-btn { padding-inline: 4px; }
}
.mlui-topbar-hot { display: inline-flex; align-items: center; gap: 6px; padding: 0 8px; }
#mlui-root :is(#mlui-topbar,#mlui-pill) :is(.mlui-btn,.mlui-topbar-hot,.mlui-pill-label) {
  height: 30px; display: inline-flex; align-items: center; line-height: 18px; padding-block: 0; font-size: 12px;
}
#mlui-root #mlui-topbar .mlui-btn:disabled { color: #b9c0cc; opacity: .65; }
#mlui-root .mlui-toast { border-left: 3px solid var(--mlui-green); }
#mlui-root .mlui-toast.err { border-left-color: var(--mlui-red); }
#mlui-root .mlui-toast.warn { border-left-color: var(--mlui-amber); }

.mlui-btn {
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--mlui-text);
  border-radius: 6px;
  padding: 5px 9px;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 28px;
  gap: 6px;
  white-space: nowrap;
  transition: background 0.14s, color 0.14s;
}
.mlui-btn:hover:not(:disabled) { background: var(--mlui-hover); }
.mlui-btn.primary { background: var(--mlui-accent); color: #102122; font-weight: 600; }
.mlui-btn.primary:hover:not(:disabled) { background: #45d2d7; }
.mlui-btn.active { background: var(--mlui-selected); color: var(--mlui-accent); }
.mlui-btn.danger:hover:not(:disabled) { color: var(--mlui-red); }
.mlui-btn.circle { width: 28px; padding: 0; font-size: 14px; }
.mlui-btn:disabled { color: var(--mlui-muted); opacity: 0.6; cursor: not-allowed; }
.mlui-btn.primary:disabled { background: var(--mlui-hover); }
.mlui-panel-toggle { display: none; }
#mlui-root :focus-visible { outline: 1px solid var(--mlui-accent); outline-offset: -1px; }
#mlui-root input[type="checkbox"] { accent-color: var(--mlui-accent); margin: 0; cursor: pointer; }
#mlui-root :is(button, select, input) { font-family: inherit; }
#mlui-root * { scrollbar-color: ${chrome.hairlineStrong} transparent; scrollbar-width: thin; }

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
  background: var(--mlui-surface);
  border: 1px solid var(--mlui-border);
  border-left: 3px solid var(--mlui-accent);
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.5);
  color: var(--mlui-text);
  font-size: 12px;
  user-select: text;
  animation: mlui-toast-in 0.2s ease-out;
}

.mlui-toast.ok { border-left-color: var(--mlui-green); }
.mlui-toast.warn { border-left-color: var(--mlui-amber); }
.mlui-toast.err { border-left-color: var(--mlui-red); }

.mlui-toast-body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.mlui-toast-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--mlui-text);
  display: flex;
  align-items: center;
  gap: 6px;
}

.mlui-toast.ok .mlui-toast-title {
  color: var(--mlui-green);
}

.mlui-toast-msg {
  word-break: break-word;
  max-height: 90px;
  overflow-y: auto;
  color: var(--mlui-text);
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
  top: 8px;
  left: 10px;
  right: 10px;
  height: 44px;
  border-radius: 14px;
  z-index: 100015;
  display: flex;
  align-items: center;
  justify-content: flex-start;
  padding: 0 7px;
  gap: 8px;
  overflow: auto hidden;
  animation: mlui-arrive .2s var(--mlui-motion);
}
#mlui-topbar > :last-child { margin-left: auto; }
#mlui-topbar > .mlui-device, #mlui-deck { padding-left: 8px; border-left: 1px solid var(--mlui-edge); }
.mlui-topbar-group, .mlui-modes, .mlui-panel-actions { display: flex; align-items: center; gap: 3px; flex: none; }
.mlui-modes { padding: 3px; background: #10111680; border-radius: 10px; }
.mlui-modes .active { background: #2f5051; color: #7aeeeb; box-shadow: inset 0 0 0 1px #57d6d32b; }
#mlui-pause.active { color: #f4c988; background: #f7ab3c20; }
#mlui-left, #mlui-right {
  position: fixed;
  top: calc(var(--mlui-top-h) + 6px);
  bottom: 10px;
  z-index: 100010;
  border-radius: 15px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  text-align: left;
  user-select: none;
  transition: transform .22s var(--mlui-motion), opacity .18s;
}
#mlui-left { left: 10px; width: var(--panel-left); }
#mlui-right { right: 10px; width: var(--panel-right); }
#mlui-left.folded { transform: translateX(calc(-100% - 16px)); }
#mlui-right.folded { transform: translateX(calc(100% + 16px)); }
#mlui-root .folded { pointer-events: none; opacity: 0; }
.mlui-split { position: fixed; width: 9px; top: calc(var(--mlui-top-h) + 9px); bottom: 15px; cursor: col-resize; touch-action: none; z-index: 100012; }
.mlui-split::before { content: ''; position: absolute; top: 42%; left: 3px; width: 3px; height: 46px; background: #ffffff30; border-radius: 4px; }
.mlui-split:hover::before, .mlui-split:active::before { background: var(--mlui-accent); }
.mlui-split.left { left: calc(var(--mlui-left-w) - 6px); }
.mlui-split.right { right: calc(var(--mlui-right-w) - 6px); }
#mlui-root .mlui-panel-head { background: transparent; gap: 10px; padding: 12px 14px; }
#mlui-root .mlui-panel-title { font-size: 13px; }
#mlui-root .mlui-input { background: rgba(8,9,13,.32); border: 1px solid #ffffff10; border-radius: 7px; min-height: 30px; }
#mlui-root .mlui-input:focus { border-color: var(--mlui-accent); }
#mlui-root .mlui-filters { gap: 7px; color: #b8bac3; }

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
  padding: 13px 12px;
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
  color: var(--mlui-text);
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
  min-width: 0;
  background: var(--mlui-input);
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

.mlui-search { position: relative; display: flex; align-items: center; }
.mlui-search svg { position: absolute; left: 8px; color: var(--mlui-muted); pointer-events: none; }
.mlui-search .mlui-input { padding-left: 29px; }

.mlui-tree-row {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 2px 6px;
  border-radius: 4px;
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
  min-height: 28px;
  font-size: 12px;
}

.mlui-tree-row:hover {
  background: var(--mlui-hover);
}

.mlui-tree-row.selected { background: var(--mlui-selected); }
.mlui-tree-row.selected .mlui-tree-type { color: var(--mlui-accent); }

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
  color: var(--mlui-accent);
}

.mlui-tree-vis, .mlui-tree-lock {
  display: inline-grid;
  place-items: center;
  border: 0;
  padding: 0;
  width: 20px;
  height: 22px;
  border-radius: 5px;
  background: none;
  color: var(--mlui-muted);
  cursor: pointer;
  opacity: 0;
  transition: opacity .12s;
}
.mlui-tree-row:is(:hover,:focus-within,.selected) .mlui-row-tools button,
.mlui-tree-row .mlui-row-tools button.active { opacity: 1; }
.mlui-tree-row .mlui-row-tools button:hover { background: #ffffff15; color: white; }
.mlui-tree-lock.active { color: var(--mlui-amber); }
.mlui-tree-row { position: relative; border-radius: 7px; transition: background .12s; }
.mlui-tree-row.selected { background: #1bafbb26; box-shadow: inset 2px 0 var(--mlui-accent); }
.mlui-tree-row .mlui-tree-id { flex: 1; font-weight: 500; }
.mlui-tree-row .mlui-tree-text { flex: 0 2 auto; max-width: 34%; }
.mlui-tree-row .mlui-row-tools { gap: 1px; }
.mlui-tree-row:hover .mlui-origin-tag { display:none; }
.mlui-tree-type svg { display: block; }
.mlui-tree-type[data-icon="group"] { color: #92b9ed; }
.mlui-tree-type[data-icon="diamond"] { color: #bda6f1; }
.mlui-tree-type[data-icon="text"] { color: #dfbd89; }
.mlui-tree-type[data-icon="image"] { color: #8bcfb1; }
.mlui-tree-type[data-icon="crop"] { color: #87ccd3; }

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
  color: var(--mlui-muted);
  max-width: 48%;
  overflow: hidden;
  text-overflow: ellipsis;
  flex: none;
}

.mlui-tree-id {
  color: var(--mlui-text);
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

.mlui-origin-tag, .mlui-type-tag { color: var(--mlui-muted); font-size: 10px; }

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
  font-variant-numeric: tabular-nums;
}

.mlui-section {
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.mlui-section + .mlui-section { border-top: 1px solid var(--mlui-border); }
.mlui-section-title {
  font-size: 12px;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  overflow-wrap: anywhere;
  gap: 6px;
}
.mlui-section-title > span { flex-wrap: wrap; min-width: 0; }
.mlui-selection-hint {
  display: grid;
  justify-items: center;
  gap: 8px;
  margin: 32px 0;
}

.mlui-kv {
  font-size: 11px;
  color: var(--mlui-muted);
  word-break: break-all;
}

.mlui-kv code {
  color: var(--mlui-text);
  font-family: ${typography.fontMono};
  font-size: 11px;
}

.mlui-grid2 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}

.mlui-align-row {
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 4px;
}

.mlui-align-btn {
  border: 1px solid var(--mlui-border);
  background: var(--mlui-input);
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

.mlui-edit-item { padding: 7px 0; font-size: 11px; overflow-wrap: anywhere; }
.mlui-edit-item + .mlui-edit-item { border-top: 1px solid var(--mlui-border); }

.mlui-edit-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-weight: 600;
  color: var(--mlui-text);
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
  background: var(--mlui-hover);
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
  background: var(--mlui-surface);
  border: 1px solid var(--mlui-border);
  border-radius: 9px;
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.6);
  padding: 5px;
  display: none;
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
  background: var(--mlui-hover);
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
  background: rgb(0 0 0 / 46%);
  display: none;
  align-items: center;
  justify-content: center;
  padding: 12px;
}

#mlui-guide-backdrop.open { display: flex; }

#mlui-guide-modal {
  width: min(460px, 100%);
  max-height: 100%;
  background: var(--mlui-surface);
  border: 1px solid var(--mlui-border);
  border-radius: 12px;
  box-shadow: 0 12px 40px rgb(0 0 0 / 32%);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  user-select: text;
  text-align: left;
  font-size: 13px;
}

.mlui-modal-head, .mlui-modal-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 13px 20px;
  flex: none;
}

.mlui-modal-head { border-bottom: 1px solid var(--mlui-border); }
.mlui-modal-head h3 { margin: 0; font-size: 15px; font-weight: 600; }
.mlui-modal-body { overflow-y: auto; padding: 0 20px; }
.mlui-guide-section { padding: 14px 0; }
.mlui-guide-section + .mlui-guide-section { border-top: 1px solid var(--mlui-border); }
.mlui-guide-section h4 {
  display: flex;
  align-items: center;
  gap: 7px;
  color: var(--mlui-muted);
  font-size: 12px;
  font-weight: 500;
  margin: 0 0 6px;
}

.mlui-guide-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 31px;
}

.mlui-keys { display: flex; gap: 4px; flex: none; }
.mlui-keys kbd {
  background: var(--mlui-hover);
  color: var(--mlui-text);
  border: 1px solid var(--mlui-border);
  border-radius: 4px;
  padding: 1px 6px;
  font-size: 11.5px;
  line-height: 18px;
  font-family: inherit;
  min-width: 22px;
  text-align: center;
}

.mlui-modal-foot { border-top: 1px solid var(--mlui-border); }
.mlui-modal-foot label {
  display: flex;
  align-items: center;
  gap: 7px;
  color: var(--mlui-muted);
  font-size: 12px;
  cursor: pointer;
}

.mlui-guide-flow { color: var(--mlui-muted); padding-bottom: 10px; }
#mlui-guide-ok { padding-inline: 16px; }
.mlui-section-title { color: #e6e6ea; }
.mlui-section .mlui-align-btn { background: #ffffff08; border: none; font-size: 16px; }
.mlui-align-btn:hover { background: #ffffff18; }
.mlui-field label { cursor: ew-resize; }
.mlui-field input { font-variant-numeric: tabular-nums; }
#mlui-root .mlui-selection-hint { margin: 0; padding: 36px 16px; gap: 12px; color: #aaaab5; }
.mlui-selection-hint svg { width: 26px; height: 26px; color: #8ec7d0; }
#mlui-root #mlui-breadcrumb { border-radius: 10px; bottom: 5px; height: 28px; gap: 10px; }
#mlui-breadcrumb .mlui-crumb-trail { flex: 1; }
#mlui-breadcrumb .mlui-btn { min-height: 24px; padding: 2px 6px; }
#mlui-breadcrumb .mlui-crumb-hint { display:none; }
#mlui-stage-overlay { touch-action: none; }
html.mlui-editing.mlui-playing #mlui-stage-overlay { display: none; }
html.mlui-editing #canvas { transform-origin: center; transform: translate(var(--pan-x,0px),var(--pan-y,0px)) scale(var(--zoom,1)); }
#mlui-deck { display: flex; align-items: center; gap: 3px; flex: none; }
#mlui-topbar { scrollbar-width: none; }
#mlui-fit { font-variant-numeric: tabular-nums; width: 50px; }
#mlui-root #mlui-rulers canvas { border: 0; border-radius: 4px; }
#mlui-root #mlui-rulers canvas[hidden] { display: none; }
#mlui-stage-svg { overflow: hidden; }
#mlui-root .mlui-selected-tool { color: #71dfe0; background: #15c5ce21; }
#mlui-rulers { position: fixed; inset: var(--mlui-top-h) var(--mlui-right-w) var(--mlui-crumb-h) var(--mlui-left-w); pointer-events: none; z-index: 100006; overflow: hidden; }
#mlui-rulers canvas { display: block; position: absolute; pointer-events: auto; touch-action: none; background: #212227e6; }
#mlui-rulers canvas:first-child { cursor: ns-resize; }
#mlui-rulers canvas:last-child { cursor: ew-resize; }
html.mlui-playing #mlui-rulers, html.mlui-playing #mlui-deck { display:none; }
#mlui-draft { color: var(--mlui-amber); }
#mlui-guide-modal { animation: mlui-arrive .18s var(--mlui-motion); }
@media (max-width: 1240px) {
  #mlui-topbar .mlui-tool-label, #mlui-root #mlui-topbar .mlui-pill-label { display: none; }
  #mlui-topbar .mlui-btn { padding-inline: 6px; }
  #mlui-topbar .mlui-modes .mlui-tool-label { display: inline; }
  #mlui-root .mlui-device-name { max-width: 90px; }
}
@media (min-width: 601px) {
  #mlui-topbar .mlui-rebuild .mlui-tool-label { display: inline; }
}
@media (max-width: 1020px) {
  #mlui-topbar .mlui-device-name, #mlui-topbar #mlui-help-btn, #mlui-breadcrumb .mlui-panel-toggle { display: none; }
  #mlui-topbar .mlui-modes .mlui-tool-label { display: none; }
  #mlui-topbar { gap: 3px; }
}
@media (max-width: 900px) {
  .mlui-split { display: none; }
  html.mlui-editing:not(.mlui-playing) { --mlui-top-h: 92px; }
  html.mlui-editing:not(.mlui-playing) #mlui-topbar { flex-wrap: wrap; height: 80px; align-content: center; }
  #mlui-deck { order: 4; padding-left: 0; border-left: 0; width: 100%; justify-content: center; border-top: 1px solid var(--mlui-edge); padding-top: 3px; }
}
@media (max-width: 600px) {
  #mlui-pill .mlui-device-name, #mlui-root #mlui-topbar .mlui-topbar-hot { display:none; }
  #mlui-pill { gap: 3px; }
  #mlui-topbar .mlui-btn { padding-inline: 4px; }
  #mlui-topbar .mlui-topbar-group, #mlui-deck { gap: 1px; }
}
@media (max-width: 480px) {
  #mlui-root #mlui-topbar { left: 4px; right: 4px; padding-inline: 3px; }
  #mlui-topbar > .mlui-device { padding-left: 0; border: none; }
  #mlui-topbar .mlui-pill-sep { display: none; }
  #mlui-topbar .mlui-btn { padding-inline: 3px; }
  #mlui-topbar .mlui-btn.primary { font-size: 11px; }
  #mlui-topbar .mlui-modes { padding: 0; gap: 0; }
}
@media (max-width: 370px) {
  #mlui-topbar > .mlui-device { display: none; }
}
@media (prefers-reduced-motion: reduce) {
  #mlui-root * { animation: none !important; transition: none !important; }
}
`;

export const LIVE_UI_OVERLAY_JS = `(() => {
  'use strict';
  if (window.__MAKER_LIVE_UI__) return;

  const icons = ${JSON.stringify(
    Object.fromEntries(
      [
        'target',
        'move',
        'frame',
        'close',
        'search',
        'play',
        'pause',
        'grid',
        'replay',
        'eye',
        'eyeOff',
        'group',
        'diamond',
        'crop',
        'zoomIn',
        'zoomOut',
        'maximize',
        'check',
        'chevronDown',
        'copy',
        'restore',
      ].map((name) => [name, renderMakerIcon(name, 15)])
    )
  )};


  icons.locked = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="2"/><path d="M5 7V5a3 3 0 0 1 6 0v2"/></svg>';
  icons.unlocked = icons.locked.replace('6 0v2', '6 0');
  const paths = {
    grip: 'M6 3h.1M10 3h.1M6 8h.1M10 8h.1M6 13h.1M10 13h.1',
    cursor: 'M2 2l11 5-5 1-2 5z',
    device: 'M5 1.5h6q1 0 1 1v11q0 1-1 1H5q-1 0-1-1v-11q0-1 1-1M7 12h2',
    rotate: 'M3 6V2h4M13 10v4H9M3 2l3 3M13 14l-3-3M2 9l5 5 7-7-5-5z',
    left: 'M2 2h12v12H2zM6 2v12', right: 'M2 2h12v12H2zM10 2v12',
    ruler: 'M1 5h14v6H1zM4 5v3M7 5v2M10 5v3M13 5v2',
    grid: 'M2 2h12v12H2zM6 2v12M10 2v12M2 6h12M2 10h12',
    snap: 'M2 3v6a6 6 0 0 0 12 0V3h-3v6a3 3 0 0 1-6 0V3zM2 6h3M11 6h3',
    undo: 'M6 3L2 7l4 4M2 7h7q5 0 5 6', redo: 'M10 3l4 4-4 4M14 7H7q-5 0-5 6',
    text: 'M3 5V3h10v2M8 3v10M6 13h4', image: 'M2 2h12v12H2zM2 12l4-5 4 4 2-2 2 2M11 5h.1',
    more: 'M3 8h.2M8 8h.2M13 8h.2', fold: 'M4 5l4 4 4-4',
    bars: 'M2 4h12M2 8h8M2 12h12',
    hammer: 'M3 5l4-4h3l5 5-3 3-2-2-7 8-2-2 8-7-2-2-2 2z',
  };
  for (const [name,path] of Object.entries(paths)) {
    icons[name] = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="' + (name === 'grip' || name === 'more' ? 2.6 : 1.5) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + path + '"/></svg>';
  }

  function iconElement(name) {
    const holder = document.createElement('span');
    holder.innerHTML = icons[name];
    return holder.firstElementChild;
  }

  function toolButton(icon, label, title) {
    const btn = el('button', { className: 'mlui-btn', type: 'button', title, 'aria-label': label || title });
    btn.appendChild(iconElement(icon));
    if (label) btn.appendChild(el('span', { className: 'mlui-tool-label' }, label));
    else btn.classList.add('circle');
    return btn;
  }

  function action(icon, label, title, fn) {
    const button = toolButton(icon, label, title);
    button.addEventListener('click', fn);
    return button;
  }

  const byId = name => document.getElementById('mlui-' + name);
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const rootStyle = document.documentElement.style;
  const prefsKey = 'maker_live_workspace_v2';
  const prefs = { left: 270, right: 284, hideLeft: false, hideRight: false, folded: false, grid: 10, rulers: true };
  try { Object.assign(prefs, JSON.parse(localStorage.getItem(prefsKey) || '{}')); } catch {}
  function remember() {
    try { localStorage.setItem(prefsKey, JSON.stringify(prefs)); } catch {}
  }

  let popup, popupOwner;
  function closePopup() {
    if (!popup) return;
    popupOwner.setAttribute('aria-expanded','false');
    popup.remove();
    popup = popupOwner = null;
  }

  function showMenu(owner, groups) {
    const repeat = popupOwner === owner;
    closePopup();
    if (repeat) return;
    popupOwner = owner;
    owner.setAttribute('aria-expanded','true');
    popup = el('div', { id:'mlui-popup', className:'mlui-glass', role:'menu' });
    for (const [title, items] of groups) {
      if (title) popup.appendChild(el('div', {className:'mlui-menu-title'}, title));
      for (const [text, hint, active, run] of items) {
        const opt = el('button', {type:'button', role:'menuitemradio', 'aria-checked':String(active), className:'mlui-btn' + (active ? ' active' : '')});
        opt.append(iconElement(active ? 'check' : 'diamond'), el('span',null,text), el('small',null,hint));
        opt.onclick = () => { closePopup(); owner.focus({preventScroll:true}); run(); };
        popup.appendChild(opt);
      }
    }
    byId('root').appendChild(popup);
    const r = owner.getBoundingClientRect();
    popup.style.left = clamp(r.left,8,innerWidth-popup.offsetWidth-8)+'px';
    popup.style.top = clamp(r.bottom+8+popup.offsetHeight > innerHeight ? r.top-popup.offsetHeight-8 : r.bottom+8,8,innerHeight-popup.offsetHeight-8)+'px';
    (popup.querySelector('.active') || popup.querySelector('button')).focus();
  }

  function positionPill() {
    if (state.editing) return;
    const maxX = innerWidth - pillEl.offsetWidth - 8;
    const maxY = innerHeight - pillEl.offsetHeight - 8;
    pillEl.style.right = 'auto';
    pillEl.style.left = clamp(prefs.x == null ? maxX-6 : prefs.x*maxX,8,maxX)+'px';
    pillEl.style.top = clamp(prefs.y == null ? 14 : prefs.y*maxY,8,maxY)+'px';
  }

  function trackDrag(handle, begin) {
    handle.addEventListener('pointerdown', ev => {
      if (ev.button !== 0) return;
      ev.preventDefault();
      const move = begin(ev);
      handle.setPointerCapture(ev.pointerId);
      handle.onpointermove = e => move(e,false);
      handle.onlostpointercapture = e => {
        handle.onpointermove = handle.onlostpointercapture = null;
        move(e,true);
      };
    });
  }

  function installPill() {
    const grip = el('span',{className:'mlui-grip', title:'拖动悬浮条'},[iconElement('grip')]);
    const fold = action('fold','','收起工具条',()=>{
      prefs.folded = !prefs.folded;
      refresh();
      remember();
    });
    fold.id = 'mlui-fold';
    function refresh() {
      pillEl.classList.toggle('compact',prefs.folded);
      fold.replaceChildren(iconElement(prefs.folded ? 'cursor' : 'fold'));
      fold.title = prefs.folded ? '展开精调工具条' : '收起工具条';
      fold.setAttribute('aria-label',fold.title);
      positionPill();
    }
    pillEl.prepend(grip);
    pillEl.appendChild(fold);
    trackDrag(grip, start=>{
      const r = pillEl.getBoundingClientRect();
      return (e,end)=>{
        const x = r.left+e.clientX-start.clientX, y = r.top+e.clientY-start.clientY;
        const dock = (p,max)=>p<25 ? 0 : p>max-25 ? 1 : p/max;
        prefs.x = dock(x,Math.max(1,innerWidth-r.width-8));
        prefs.y = dock(y,Math.max(1,innerHeight-r.height-8));
        positionPill();
        if (end) remember();
      };
    });
    refresh();
  }

  let mobilePanel = '', focusMode = false;
  function layoutPanels() {
    if(!byId('left'))return;
    const narrow = innerWidth <= 900;
    for (const side of ['left','right']) {
      const hidden = focusMode || (narrow ? mobilePanel !== side : side === 'left' ? prefs.hideLeft : prefs.hideRight);
      const size = clamp(prefs[side],230,Math.min(480,innerWidth*(narrow ? .82 : .32)));
      byId(side).classList.toggle('folded',hidden);
      byId(side).inert = hidden;
      byId(side+'-split').hidden = hidden;
      byId(side+'-toggle').classList.toggle('active',!hidden);
      byId(side+'-toggle').setAttribute('aria-expanded',String(!hidden));
      rootStyle.setProperty('--panel-'+side,size+'px');
      rootStyle.setProperty('--mlui-'+side+'-w',(hidden || narrow ? 0 : size+14)+'px');
    }
    syncOverlayPosition();
  }
  function installPanel(side, label, wb) {
    const key = side === 'left' ? 'hideLeft' : 'hideRight';
    const toggle = action(side,'',label,()=>{
      if (innerWidth<=900) mobilePanel = mobilePanel === side ? '' : side;
      else prefs[key] = focusMode ? false : !prefs[key];
      focusMode = false;
      layoutPanels();
      remember();
    });
    toggle.id = 'mlui-'+side+'-toggle';
    wb.appendChild(createPanelSplitter(side));
    return toggle;
  }
  function createPanelSplitter(side) {
    const split = el('div',{id:'mlui-'+side+'-split', className:'mlui-split '+side, title:'拖动调整宽度，双击复位',role:'separator','aria-orientation':'vertical'});

    split.ondblclick = ()=>{prefs[side] = side==='left' ? 270 : 284; layoutPanels(); remember();};
    trackDrag(split, start=>{
      const width = byId(side).offsetWidth;
      return (e,end)=>{
        prefs[side] = clamp(width + (e.clientX-start.clientX)*(side==='left'?1:-1),230,Math.min(480,innerWidth*.32));
        layoutPanels();
        if (end) remember();
      };
    });
    return split;
  }

  function setPlaying(playing, temporary=false) {
    if (state.drag) onPointerUp();
    state.playing = playing;
    state.temporary = temporary;
    state.hoveredId = null;
    closeContextMenu();
    closePopup();
    document.documentElement.classList.toggle('mlui-playing', playing);
    for (const mode of ['play','edit']) {
      const active = (mode === 'play') === playing;
      if(!byId(mode))continue;
      byId(mode).classList.toggle('active', active);
      byId(mode).setAttribute('aria-pressed', String(active));
    }
    if (playing) getCanvas()?.focus({preventScroll:true});
    else syncOverlayPosition();
  }

  function toggleFreeze() {
    const runtime = window.Module;
    if (typeof runtime?.pauseMainLoop !== 'function' || typeof runtime?.resumeMainLoop !== 'function') {
      showToast('warn','当前运行环境无法暂停游戏');
      return;
    }
    try {
      if (state.frozen) runtime.resumeMainLoop();
      else runtime.pauseMainLoop();
    } catch {
      showToast('warn','引擎还未就绪，请稍后重试');
      return;
    }
    state.frozen = !state.frozen;
    for (const button of document.querySelectorAll('#mlui-root [data-pause]')) {
      const label = state.frozen ? '继续' : '暂停';
      button.replaceChildren(iconElement(state.frozen ? 'play':'pause'),el('span',{className:'mlui-tool-label'},label));
      button.title = label+'游戏 (P)';
      button.setAttribute('aria-label',label);
      button.classList.toggle('active',state.frozen);
    }
    if (state.frozen) showToast('ok','游戏已暂停，修改将在继续时应用');
  }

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
  try { if(!localStorage.getItem(prefsKey)) Object.assign(prefs,{left:panelLayout.leftW,right:panelLayout.rightW,hideLeft:!panelLayout.leftVisible,hideRight:!panelLayout.rightVisible}); } catch {}
  let leftSplitToggleEl = null;
  let rightSplitToggleEl = null;
  let dispatchingPanelResize = false;

  const state = {
    editing: false,
    frozen: false,
    snap: true, playing: false, temporary: false, gridVisible:false,
    zoom:1, panX:0, panY:0, guides:[], lines:[], multi:new Set(),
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
    undoStack: [], redoStack: [],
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
    if (rebuildReason && kind !== 'err') {
      kind = 'warn';
      label = rebuildReason === restartReason ? '需从控制台重启' : '需重新构建';
      opts = { title: rebuildReason };
    }
    state.lastHotStatus = kind;
    const dotCls = 'mlui-dot' + (kind === 'warn' ? ' warn' : kind === 'err' ? ' err' : '');
    const title = (opts && opts.title) || hotTip;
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
    if (opts && opts.rebuildAction) {
      item.classList.add('mlui-rebuild-toast');
      const btn = el('button', { className: 'mlui-btn primary', type: 'button' }, '重新构建');
      btn.addEventListener('click', rebuildPreview);
      item.appendChild(btn);
    } else if (opts && opts.reloadAction) {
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

  const hotTip = '已加载的 Lua 和 UI 布局支持热更新。入口脚本、UI 结构或资源变更需要重新构建。';
  const restartReason = '预览配置已变更，请从控制台重新启动 Web 预览';
  const rebuildButtons = [];
  let rebuildReason = '';
  let reloading = false;
  let rebuilding = false;
  let buildNumber;
  function updateRebuildButtons() {
    const label = rebuilding ? '构建中…' : rebuildReason === restartReason ? '需从控制台重启' : rebuildReason ? '需重新构建' : '重新构建';
    for (const btn of rebuildButtons) {
      btn.disabled = rebuilding;
      btn.classList.toggle('pending', Boolean(rebuildReason));
      btn.title = (rebuildReason ? rebuildReason + ' · ' : '') + '重新构建本地预览，游戏将从头运行';
      btn.setAttribute('aria-label', label);
      btn.setAttribute('aria-busy', String(rebuilding));
      btn.querySelector('.mlui-tool-label').textContent = label;
    }
  }
  function rebuildButton() {
    const btn = action('hammer','重新构建','重新构建本地预览',rebuildPreview);
    btn.classList.add('mlui-rebuild');
    rebuildButtons.push(btn);
    updateRebuildButtons();
    return btn;
  }
  function requireRebuild(reason) {
    if (reason === rebuildReason || rebuilding) return;
    rebuildReason = reason;
    updateRebuildButtons();
    setStatusDot('warn', '需重新构建');
    showToast('warn', reason, { title: '需重新构建', rebuildAction: true });
  }
  async function saveBeforeReload() {
    while (savedRevision !== editRevision) {
      if (!await saveEditsToServer(true)) {
        showToast('err', 'UI 调整记录保存失败，已保留当前页面，请重试');
        return false;
      }
    }
    return true;
  }
  async function reloadPreview() {
    if (reloading || rebuilding) return;
    reloading = true;
    if (await saveBeforeReload()) window.location.reload();
    else reloading = false;
  }
  async function rebuildPreview() {
    if (reloading || rebuilding) return;
    rebuilding = true;
    updateRebuildButtons();
    try {
      if (!await saveBeforeReload()) return;
      const res = await fetch('/ui-live/rebuild', {
        method: 'POST', headers: { 'X-Maker-Rebuild': '1' }, cache: 'no-store',
      });
      if (res.status === 409 && (await res.json()).restartRequired) {
        rebuildReason = restartReason;
        toastContainer?.querySelectorAll('.mlui-rebuild-toast').forEach(item => item.remove());
        setStatusDot('err', '需从控制台重启', { title: rebuildReason });
        showToast('err', rebuildReason);
        return;
      }
      if (!res.ok || !(await res.json()).ok) throw new Error('rebuild failed');
      // Edits made while the builder was running must also survive the reload.
      if (!await saveBeforeReload()) return;
      reloading = true;
      window.location.reload();
    } catch {
      rebuildReason = '重新构建失败，请查看本地预览日志后重试';
      setStatusDot('err', '构建失败', { title: rebuildReason });
      showToast('err', rebuildReason, { rebuildAction: true });
    } finally {
      rebuilding = false;
      updateRebuildButtons();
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
    state.redoStack.length=0;
    state.undoStack.push(step);
    updateHistory();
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
    applyNodeChange(node,patch,throttle);
  }
  function applyNodeChange(node,patch,throttle){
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

  function updateHistory() {
    const undo=byId('undo'), redo=byId('redo');
    if(undo)undo.disabled=!state.undoStack.length;
    if(redo)redo.disabled=!state.redoStack.length;
  }
  function travel(direction) {
    onPointerUp();
    const [from,to]=direction<0?[state.undoStack,state.redoStack]:[state.redoStack,state.undoStack];
    const step=from.pop();
    if(!step)return;
    to.push(step.map(([id])=>[id,structuredClone(state.pendingEdits.get(id))]));
    updateHistory();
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
    document.getElementById('mlui-guide-ok').focus();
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
    document.getElementById('mlui-help-btn').focus({ preventScroll: true });
  }

  function maybeAutoShowGuide() {
    if (state.guideAutoShown) return;
    state.guideAutoShown = true;
    try {
      if (localStorage.getItem(GUIDE_DISMISSED_KEY) === '1') return;
    } catch {}
    openGuideModal();
  }

  function togglePanels() {
    if (innerWidth<=900) mobilePanel = mobilePanel ? '' : 'left';
    else if(prefs.hideLeft && prefs.hideRight) {
      prefs.hideLeft = prefs.hideRight = false;
      remember();
    } else focusMode = !focusMode;
    layoutPanels();
  }
  function toggleRulers() {
    prefs.rulers = !prefs.rulers;
    byId('ruler-button').classList.toggle('active',prefs.rulers);
    remember();
    syncOverlayPosition();
  }
  function toggleGrid() {
    state.gridVisible = !state.gridVisible;
    byId('grid-button').classList.toggle('active',state.gridVisible);
    renderSvgOverlay();
  }
  function toggleSnap() {
    state.snap=!state.snap;
    snapBtn.classList.toggle('active',state.snap);
    snapBtn.setAttribute('aria-pressed',String(state.snap));
  }
  function setZoom(amount, x, y) {
    const r = getCanvas().getBoundingClientRect();
    const zoom = clamp(amount,.3,4);
    const ratio = zoom / state.zoom;
    state.panX = x == null ? 0 : state.panX + (x-r.left-r.width/2)*(1-ratio);
    state.panY = y == null ? 0 : state.panY + (y-r.top-r.height/2)*(1-ratio);
    state.zoom = zoom;
    updateTransform();
  }
  function updateTransform() {
    const canvas = getCanvas();
    state.panX = clamp(state.panX,-canvas.clientWidth*state.zoom*.48,canvas.clientWidth*state.zoom*.48);
    state.panY = clamp(state.panY,-canvas.clientHeight*state.zoom*.48,canvas.clientHeight*state.zoom*.48);
    rootStyle.setProperty('--zoom',String(state.zoom));
    rootStyle.setProperty('--pan-x',state.panX+'px');
    rootStyle.setProperty('--pan-y',state.panY+'px');
    byId('fit').textContent = Math.round(state.zoom*100)+'%';
    syncOverlayPosition();
  }
  function focusSelection() {
    const r=getCanvas().getBoundingClientRect();
    const box=nodeToOverlayRect(state.nodeById.get(state.selectedId),r);
    if(!box) return;
    const factor=Math.min(.75*r.width/box.w,.75*r.height/box.h,4/state.zoom);
    state.zoom*=factor;
    state.panX=(r.width/2-box.x-box.w/2)*factor;
    state.panY=(r.height/2-box.y-box.h/2)*factor;
    updateTransform();
  }
  function selectedSpace() {
    return state.nodeById.get(state.selectedId)?.kind === 'nvg' ? getNvgCoordinateSpace() : getUiCoordinateSpace();
  }
  function removeGuide(guide) {
    state.guides=state.guides.filter(g=>g!==guide);
    renderSvgOverlay();
  }
  function clearGuides() {
    state.guides=[];
    renderSvgOverlay();
  }
  function guideAt(x,y,r) {
    return state.guides.find(g=>Math.abs(g.vertical?x-g.pos*r.width:y-g.pos*r.height)<=4);
  }
  function moveGuide(guide,ev,end) {
    const r=getCanvas().getBoundingClientRect();
    const {vertical}=guide;
    const length=vertical?r.width:r.height;
    const raw=vertical?ev.clientX-r.left:ev.clientY-r.top;
    if(end && (raw<=0 || raw>=length)) {removeGuide(guide);return;}
    const space=selectedSpace();
    const units=vertical?space.logicalW:space.logicalH;
    const target=snapAxis([raw],vertical,r,null,ev);
    guide.pos=Math.round((raw+target)*units/length)/units;
    if(end && (guide.pos<=0 || guide.pos>=1 || state.guides.some(g=>g!==guide && g.vertical===vertical && g.pos===guide.pos))) removeGuide(guide);
    renderSvgOverlay();
  }
  function installRulers(wb) {
    const rulers = el('div',{id:'mlui-rulers'});
    for(const vertical of [false,true]) {
      const ruler=el('canvas',{title:'拖出参考线 · 右键单线删除 · 双击标尺清空'});
      ruler.ondblclick=clearGuides;
      ruler.oncontextmenu=ev=>{
        ev.preventDefault();
        const r=getCanvas().getBoundingClientRect();
        const hit=guideAt(ev.clientX-r.left,ev.clientY-r.top,r);
        if(hit)removeGuide(hit);
        else showMenu(ruler,[['标尺',[['清空参考线','',false,clearGuides],['隐藏标尺','Shift R',false,toggleRulers]]]]);
      };
      ruler.onpointerdown=ev=>{
        if(ev.button!==0)return;
        ev.preventDefault();
        const guide={vertical,pos:0};
        state.guides.push(guide);
        state.drag={mode:'guide',guide};
        ruler.setPointerCapture(ev.pointerId);
      };
      rulers.appendChild(ruler);
    }
    wb.appendChild(rulers);
  }
  function drawRulers(r) {
    const holder=byId('rulers');
    holder.hidden=!prefs.rulers;
    if (!prefs.rulers || state.playing) return;
    const space=selectedSpace();
    const frame=holder.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    Array.from(holder.children).forEach((bar,axis)=>{
      const length=axis?r.height:r.width;
      const units=axis?space.logicalH:space.logicalW;
      const scale=length/units;
      const start=axis?r.top-frame.top:r.left-frame.left;
      const available=axis?frame.height:frame.width;
      const size=Math.max(0,Math.min(available,start+length)-Math.max(0,start));
      if (!size) {bar.hidden=true;return;}
      bar.hidden=false;
      const offset=Math.max(0,-start);
      const left=axis?Math.max(0,r.left-frame.left-21):Math.max(0,start);
      const top=axis?Math.max(0,start):Math.max(0,r.top-frame.top-21);
      const key=[length,units,size,offset,dpr,left,top].join(':');
      if (bar.dataset.layout===key) return;
      bar.dataset.layout=key;
      const w=axis?19:size, h=axis?size:19;
      Object.assign(bar.style,{left:left+'px',top:top+'px',width:w+'px',height:h+'px'});
      bar.width=Math.ceil(w*dpr);bar.height=Math.ceil(h*dpr);
      const ctx=bar.getContext('2d');
      ctx.scale(dpr,dpr);
      if (axis) {ctx.translate(19,0);ctx.rotate(Math.PI/2);}
      ctx.font='10px system-ui';ctx.fillStyle='#a9acb8';
      const step=[1,2,5,10,20,50,100,200,500,1000].find(v=>v*scale>=9)||2000;
      for(let n=0;n<=units;n+=step){
        const x=Math.round(n*scale-offset);
        const major=n%(5*step)===0;
        ctx.fillRect(x,major?11:15,1,major?8:4);
        if(major)ctx.fillText(String(n),x+3,10);
      }
    });
  }
  function drawGuides(r) {
    const space=selectedSpace();
    const line=(vertical,x,stroke)=>svgEl.appendChild(svgElCreate('line',vertical ? {x1:x,x2:x,y1:0,y2:r.height,stroke,'pointer-events':'none'} : {y1:x,y2:x,x1:0,x2:r.width,stroke,'pointer-events':'none'}));
    if(state.gridVisible){
      const x=prefs.grid*r.width/space.logicalW, y=prefs.grid*r.height/space.logicalH;
      overlayEl.style.backgroundImage='linear-gradient(#ffffff24 1px,transparent 1px),linear-gradient(90deg,#ffffff24 1px,transparent 1px)';
      overlayEl.style.backgroundSize=x+'px '+y+'px';
    }else overlayEl.style.backgroundImage='';
    if(state.safe) svgEl.appendChild(svgElCreate('rect',{x:r.width*.05,y:r.height*.05,width:r.width*.9,height:r.height*.9,stroke:'#eaba79',fill:'none','stroke-dasharray':'6 4','pointer-events':'none'}));
    for(const g of state.guides) {
      const pos=g.pos*(g.vertical?r.width:r.height);
      line(g.vertical,pos,'#67e2ff');
      if(state.drag?.guide===g){
        const x=g.vertical?clamp(pos+6,0,r.width-86):8;
        const y=g.vertical?8:clamp(pos+6,0,r.height-24);
        svgEl.appendChild(svgElCreate('rect',{x,y,width:80,height:21,rx:5,fill:'#102b3c'}));
        const text=svgElCreate('text',{x:x+6,y:y+14,fill:'#9eeaff','font-size':12});
        text.textContent=(g.vertical?'X  ':'Y  ')+Math.round(g.pos*(g.vertical?space.logicalW:space.logicalH))+' px';
        svgEl.appendChild(text);
      }
    }
    for(const g of state.lines) line(g.vertical,g.pos,g.grid?'#ffcf7c':'#ff799c');
  }
  // Resolve each screen axis separately. Nested widgets still snap to the stage grid.
  function snapAxis(points,vertical,r,drag,ev) {
    if(!points.length || ev.shiftKey || (!state.snap && !ev.ctrlKey && !ev.metaKey))return 0;
    const length=vertical?r.width:r.height;
    const space=selectedSpace();
    const units=vertical?space.logicalW:space.logicalH;
    const grid=state.gridVisible || ev.ctrlKey || ev.metaKey;
    let match, correction=0, distance=6;
    function consider(pos){
      for(const point of points){
        if(Math.abs(pos-point)<distance){distance=Math.abs(pos-point);correction=pos-point;match=pos;}
      }
    }
    if(drag && !(ev.ctrlKey||ev.metaKey)){
      for(const g of state.guides)if(g.vertical===vertical)consider(g.pos*length);
    }
    const useGrid=match===undefined && grid;
    if(useGrid){
      const step=prefs.grid*length/units;
      match=Math.round(points[0]/step)*step;
      correction=match-points[0];
    } else if(match===undefined){
      consider(0);consider(length/2);consider(length);
      if(state.safe){consider(length*.05);consider(length*.95);}
      const parent=drag && state.parentById.get(drag.node.id);
      for(const n of state.nodeById.values()) {
        if(n.visible===false || n.kind==='nvg-group' || isNodeOrAncestorHidden(n.id))continue;
        if(drag && (n.id===drag.node.id || state.multi.has(n.id) || (n!==parent && state.parentById.get(n.id)!==parent)))continue;
        const rect=nodeToOverlayRect(n,r);
        if(!rect)continue;
        const p=vertical?rect.x:rect.y, size=vertical?rect.w:rect.h;
        consider(p);consider(p+size/2);consider(p+size);
      }
    }
    if(drag && match!==undefined)state.lines.push({vertical,pos:match,grid:useGrid});
    return correction;
  }
  function snapDrag(drag,r,dx,dy,ev) {
    const box=drag.box;
    return [dx,dy].map((delta,i)=>{
      const start=(i?box.y:box.x)+delta, length=i?box.h:box.w;
      const points=drag.mode==='move' ? [start,start+length/2,start+length] :
        drag.dir.includes(i?'n':'w') ? [start] : drag.dir.includes(i?'s':'e') ? [start+length] : [];
      return delta+snapAxis(points,!i,r,drag,ev);
    });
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
    drawRulers(r);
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
    document.documentElement.classList.toggle('mlui-editing',enabled);
    sendCommand({type:'ui.external_mode',enabled});
    setPlaying(false);
    if (!enabled) {
      if (state.frozen) toggleFreeze();
      state.tempHiddenIds.clear();
      state.hiddenNvgGroups.clear();
      updateTreeHeaderTools();
      positionPill();
    } else {
      layoutPanels();
      renderTree();
      renderInspector();
      renderBreadcrumb();
    }
    syncOverlayPosition();
  }

  // Emscripten reads the canvas bounds synchronously in its window resize handler.
  // Sidebar and mode changes only scale the presentation, never the game layout.
  function measureRuntimeViewport() {
    if(!state.editing)return;
    const root=document.documentElement;
    root.classList.add('mlui-measure');
    requestAnimationFrame(()=>{
      root.classList.remove('mlui-measure');
      syncOverlayPosition();
    });
  }

  function addSelection(node) {
    if (!node || node.kind==='nvg-group' || isNodeOrAncestorLocked(node.id)) return;
    const current=state.nodeById.get(state.selectedId);
    if(!current || current.kind==='nvg-group')return selectNode(node.id,true);
    if(state.parentById.get(node.id)!==state.parentById.get(current.id)){
      showToast('warn','请选择同一层级的控件');return;
    }
    state.multi.add(current.id);
    if(state.multi.has(node.id))state.multi.delete(node.id);
    else state.multi.add(node.id);
    state.selectedId=Array.from(state.multi).pop() || null;
    renderTree();renderInspector();renderBreadcrumb();renderSvgOverlay();
  }
  function alignSelection(axis,fraction) {
    const nodes=Array.from(state.multi,id=>state.nodeById.get(id));
    if(nodes.length<2 || !nodes.every(canAdjust))return;
    const list=nodes.map(node=>{
      const box=geometry(node);
      return {node, start:axis?box.top:box.left, size:axis?box.height:box.width,box};
    }).sort((a,b)=>a.start-b.start);
    const min=list[0].start, max=Math.max(...list.map(v=>v.start+v.size));
    const gap=(max-min-list.reduce((sum,v)=>sum+v.size,0))/(list.length-1);
    let cursor=min;
    rememberEdits(state.multi);
    for(const {node,size,box} of list){
      const value=Math.round(fraction==null?cursor:min+fraction*(max-min-size));
      applyNodeChange(node,{position:'absolute',left:axis?box.left:value,top:axis?value:box.top},false);
      cursor+=size+gap;
    }
    refreshEdits();
  }
  function multiPanel() {
    const panel=el('div',{className:'mlui-section'});
    panel.appendChild(el('div',{className:'mlui-section-title'},'已选 '+state.multi.size+' 个图层'));
    const controls=el('div',{className:'mlui-align-row'});
    ['左','水平居中','右','顶','垂直居中','底'].forEach((title,i)=>{
      const button=el('button',{type:'button',className:'mlui-align-btn',title},['⇤','↔','⇥','⤒','↕','⤓'][i]);
      button.onclick=()=>alignSelection(i>=3,(i%3)/2);
      controls.appendChild(button);
    });
    panel.appendChild(controls);
    if(state.multi.size>2)panel.append(el('div',{className:'mlui-grid2'},[action('bars','水平等距','水平等距',()=>alignSelection(false)),action('bars','垂直等距','垂直等距',()=>alignSelection(true))]));
    return panel;
  }
  function selectNode(nodeId, scrollIntoView) {
    if (nodeId !== state.selectedId) onPointerUp();
    state.multi.clear();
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
      trail.appendChild(el('span', null, '右键选择重叠图层'));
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
    breadcrumbEl.appendChild(el('span',{className:'mlui-crumb-hint'},'按住空格试玩'));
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
    const oldScroll=treeEl.scrollTop;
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
      const isModified = state.pendingEdits.has(node.id);
      const row = el('div', {
        className:
          'mlui-tree-row' +
          (state.selectedId === node.id || state.multi.has(node.id) ? ' selected' : '') +
          (isHidden ? ' dim' : '') +
          (node.isTransparentShell ? ' shell' : '') +
          (isModified ? ' modified-node' : ''),
        role: 'treeitem',
        'aria-level': String(depth + 1),
        'aria-selected': String(state.selectedId === node.id || state.multi.has(node.id)),
        'data-node-id': node.id,
      });
      row.style.paddingLeft = '6px';

      const visChk = action(isSelfTempHidden || node.visible===false ? 'eyeOff':'eye','',isSelfTempHidden?'恢复显示':'临时隐藏',ev=>{
        ev.stopPropagation();toggleTempHide(node.id);
      });
      visChk.className='mlui-tree-vis'+(isSelfTempHidden?' active':'');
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
        [iconElement(isLocked ? 'locked' : 'unlocked')]
      );
      lockBtn.disabled = inheritedLocked;
      lockBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        toggleLock(node.id);
      });


      // 3. Indented fold chevron (UI Editor style: gutter stays flush-left, tree indents here)
      const chevron = el(
        children.length ? 'button' : 'span',
        { className: 'mlui-chevron', type: children.length ? 'button' : undefined },
        children.length ? (collapsed ? '▸' : '▾') : ''
      );
      chevron.style.marginLeft = Math.min(depth * 10, 62) + 'px';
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

      const icon = node.kind==='nvg' ? 'crop' : /label|text/i.test(node.type) ? 'text' : /image|sprite/i.test(node.type) ? 'image' : /button/i.test(node.type) ? 'diamond' : 'group';
      const display = labels.extraText && node.kind!=='nvg' && !children.length ? labels.extraText : labels.idText || labels.typeName;
      row.append(el('span',{className:'mlui-tree-type','data-icon':icon},[iconElement(icon)]),el('span',{className:'mlui-tree-id'},display));
      const detail = display===labels.extraText ? labels.idText : labels.extraText;
      if(detail && detail!==display)row.appendChild(el('span',{className:'mlui-tree-text'},detail));
      const rightTools = el('span', { className: 'mlui-row-tools' });
      if (isModified) {
        rightTools.appendChild(el('span', { className: 'mlui-dirty-dot', title: '已微调' }));
      }
      const subtleTag = makeRowSubtleTag(node, depth);
      if (subtleTag) rightTools.appendChild(subtleTag);
      rightTools.append(lockBtn,visChk);
      row.appendChild(rightTools);

      row.addEventListener('click', ev => {
        if(state.playing)setPlaying(false);
        if(ev.shiftKey || ev.ctrlKey || ev.metaKey)addSelection(node);
        else selectNode(node.id,false);
      });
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
    treeEl.scrollTop=oldScroll;
    }
  }

  function renderInspectorEdits() {
    const box = document.getElementById('mlui-edits-box');
    if (!box) return;
    box.innerHTML = '';
    const edits = getEditsArray();
    box.parentElement.style.display = edits.length ? '' : 'none';
    box.previousElementSibling.textContent = '待写回修改 (' + edits.length + ')';
    if (!edits.length) return;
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

    if(state.multi.size>1)inspectorEl.appendChild(multiPanel());
    else if (!node) {
      inspectorEl.appendChild(
        el(
          'div',
          { className: 'mlui-empty mlui-selection-hint' },
          [iconElement('target'), el('span', null, '选择画面或图层树中的控件')]
        )
      );
    } else if (node.kind === 'nvg-group') {
      const metaCard = el('div', { className: 'mlui-section' });
      const metaHead = el('div', { className: 'mlui-section-title' });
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
      const metaCard = el('div', { className: 'mlui-section' });
      const metaHead = el('div', { className: 'mlui-section-title' });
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

      const geomCard = el('div', { className: 'mlui-section' });
      geomCard.appendChild(el('div', { className: 'mlui-section-title' }, '位置与尺寸 · px'));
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

      const metaCard = el('div', { className: 'mlui-section' });
      const metaHead = el('div', { className: 'mlui-section-title' });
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
        const kvShell = el('div', { className: 'mlui-kv', style: { color: 'var(--mlui-muted)' } });
        kvShell.textContent = '透明容器 · 画面点选时自动穿透';
        metaCard.appendChild(kvShell);
      }
      inspectorEl.appendChild(metaCard);

      // Geometry + Alignment card
      const geomCard = el('div', { className: 'mlui-section' });
      geomCard.appendChild(el('div', { className: 'mlui-section-title' }, '位置与尺寸 · px'));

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

    const editsCard = el('div', { className: 'mlui-section' });
    editsCard.appendChild(
      el('div', { className: 'mlui-section-title' })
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

    drawGuides(canvasRect);
    if(state.drag?.mode==='box' && state.drag.rect){
      const b=state.drag.rect;
      svgEl.appendChild(svgElCreate('rect',{x:b.x,y:b.y,width:b.w,height:b.h,stroke:'#15c5ce',fill:'#15c5ce26'}));
    }
    for(const id of state.multi){
      const box=nodeToOverlayRect(state.nodeById.get(id),canvasRect);
      if(box)svgEl.appendChild(svgElCreate('rect',{x:box.x,y:box.y,width:box.w,height:box.h,fill:'#15c5ce15',stroke:'#15c5ce','pointer-events':'none'}));
    }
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
      svgEl.appendChild(
        svgElCreate('rect', {
          x: hr.x,
          y: hr.y,
          width: hr.w,
          height: hr.h,
          fill: 'rgba(21, 197, 206, 0.08)',
          stroke: state.altHeld && sr ? '#f43f5e' : 'var(--mlui-accent)',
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
    const strokeColor = 'var(--mlui-accent)';
    const fillColor = 'rgba(21, 197, 206, 0.08)';
    const badgeFill = '#146e72';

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

    if (ev.button===1) {
      ev.preventDefault();
      state.drag={mode:'pan',startClientX:ev.clientX,startClientY:ev.clientY,x:state.panX,y:state.panY};
      return;
    }
    const guide=guideAt(ox,oy,canvasRect);
    if(guide && (ev.button===2 || (ev.button===0 && !ev.target.hasAttribute('data-handle') && !ev.altKey))) {
      ev.preventDefault();ev.stopPropagation();
      if(ev.button===2)removeGuide(guide);
      else {state.drag={mode:'guide',guide,original:guide.pos};overlayEl.setPointerCapture(ev.pointerId);}
      return;
    }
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
    if (!hits.length || (ev.shiftKey && ev.altKey)) {
      selectNode(null, false);
      state.drag={mode:'box',x:ox,y:oy,startClientX:ev.clientX,startClientY:ev.clientY};
      return;
    }

    const chosen = hits[0].node;
    if(ev.shiftKey){addSelection(chosen);return;}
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
    state.drag = { mode, dir, node, box:nodeToOverlayRect(node,getCanvas().getBoundingClientRect()), pointerId: ev.pointerId, moved: false,
      startClientX: ev.clientX, startClientY: ev.clientY,
      startLeft: g.left, startTop: g.top, startW: g.width, startH: g.height };
    if (overlayEl.hasPointerCapture && !overlayEl.hasPointerCapture(ev.pointerId)) {
      try { overlayEl.setPointerCapture(ev.pointerId); } catch {}
    }
  }

  function onPointerMove(ev) {
    if (!state.editing || state.playing) return;
    const canvas = getCanvas();
    if (!canvas) return;
    const canvasRect = canvas.getBoundingClientRect();

    if(state.drag?.mode==='guide'){moveGuide(state.drag.guide,ev,false);return;}
    if (!state.drag) {
      if (ev.target === overlayEl || (svgEl && svgEl.contains(ev.target))) {
        const guide=guideAt(ev.clientX-canvasRect.left,ev.clientY-canvasRect.top,canvasRect);
        svgEl.style.cursor=guide?(guide.vertical?'ew-resize':'ns-resize'):'';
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

    if(state.drag.pointerId!=null && ev.pointerId!==state.drag.pointerId)return;
    let dxCss = ev.clientX - state.drag.startClientX;
    let dyCss = ev.clientY - state.drag.startClientY;
    if(state.drag.mode==='box') {
      state.drag.rect={x:Math.min(state.drag.x,state.drag.x+dxCss),y:Math.min(state.drag.y,state.drag.y+dyCss),w:Math.abs(dxCss),h:Math.abs(dyCss)};
      renderSvgOverlay();return;
    }
    if(state.drag.mode==='pan') {
      state.panX=state.drag.x+dxCss;state.panY=state.drag.y+dyCss;updateTransform();return;
    }
    state.lines=[];
    if (!state.drag.moved && Math.hypot(dxCss, dyCss) < 4) return;

    state.drag.moved = true;
    if(state.drag.box) {
      [dxCss,dyCss]=snapDrag(state.drag,canvasRect,dxCss,dyCss,ev);
    }

    const cs = state.drag.node.kind === 'nvg' ? getNvgCoordinateSpace() : getUiCoordinateSpace();
    const dx = dxCss * (cs.logicalW / Math.max(1, canvasRect.width));
    const dy = dyCss * (cs.logicalH / Math.max(1, canvasRect.height));
    const snap = Math.round;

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
    renderSvgOverlay();
  }

  function onPointerUp(ev) {
    if (!state.drag || (ev && state.drag.pointerId!=null && ev.pointerId!==state.drag.pointerId)) return;
    const pointerId=state.drag.pointerId;
    if(state.drag.mode==='guide'){
      const {guide,original}=state.drag;
      state.drag=null;
      if(ev?.type==='pointerup')moveGuide(guide,ev,true);
      else if(original==null)removeGuide(guide);
      else {guide.pos=original;renderSvgOverlay();}
      return;
    }
    if(state.drag.mode==='box'){
      const box=state.drag.rect;
      state.drag=null;
      if(box){
        const r=getCanvas().getBoundingClientRect();
        for(const node of state.nodeById.values()){
          if(node.kind==='nvg-group'||node.isTransparentShell||isNodeOrAncestorLocked(node.id)||isNodeOrAncestorHidden(node.id))continue;
          if(state.selectedId && state.parentById.get(node.id)!==state.parentById.get(state.selectedId))continue;
          const b=nodeToOverlayRect(node,r);
          if(b && b.x>=box.x && b.y>=box.y && b.x+b.w<=box.x+box.w && b.y+b.h<=box.y+box.h){state.multi.add(node.id);state.selectedId=node.id;}
        }
      }
      renderTree();renderInspector();renderBreadcrumb();renderSvgOverlay();return;
    }
    const wasMoved = state.drag.moved;

    state.lines=[];
    renderSvgOverlay();
    state.drag = null;
    if (overlayEl?.hasPointerCapture?.(pointerId)) overlayEl.releasePointerCapture(pointerId);
    if (wasMoved) {
      flushPendingPatch();
      renderInspector();
      renderTree();
    }
  }

  function onWindowBlur() {
    if(state.temporary)setPlaying(false);
    onPointerUp();
    state.altHeld=false;
    renderSvgOverlay();
  }

  function onKeyDown(ev) {
    if (guideBackdropEl?.classList.contains('open')) {
      ev.stopPropagation();
      if (ev.key === 'Escape') {
        ev.preventDefault();
        closeGuideModal();
      } else if (ev.key === 'Tab') {
        const first = document.getElementById('mlui-guide-close');
        const last = document.getElementById('mlui-guide-ok');
        if (document.activeElement === (ev.shiftKey ? first : last)) {
          ev.preventDefault();
          (ev.shiftKey ? last : first).focus();
        }
      }
      return;
    }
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
    if (ev.key === ' ' && active?.tagName === 'BUTTON') return;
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
    const key=ev.key.toLowerCase();
    const mod=ev.ctrlKey || ev.metaKey;
    if (popup) {
      ev.stopPropagation();
      if (key==='escape') { ev.preventDefault();popupOwner.focus();closePopup(); }
      if (key==='arrowup' || key==='arrowdown') {
        ev.preventDefault();
        const rows=Array.from(popup.querySelectorAll('button'));
        rows[(rows.indexOf(active)+(key==='arrowup'?-1:1)+rows.length)%rows.length].focus();
      }
      if(key==='tab')closePopup();
      return;
    }
    if(!state.editing || state.temporary)return;
    if(state.playing && key!=='v' && key!=='escape')return;
    if(state.drag){
      if(key==='escape' && state.drag.mode==='guide'){ev.preventDefault();onPointerUp();}
      return;
    }
    let run;
    if(key==='escape') {
      if(ctxMenuEl.style.display==='block')run=closeContextMenu;
      else if(state.playing)run=()=>setPlaying(false);
      else if(state.selectedId)run=()=>selectNode(null);
      else run=()=>setEditing(false);
    } else if (mod) {
      if(key==="'") run=()=>ev.shiftKey?toggleSnap():toggleGrid();
      if(key==='r') run=toggleRulers;
      if(key==='z') run=()=>travel(ev.shiftKey?1:-1);
      if(key==='y') run=()=>travel(1);
      if(key==='s') run=()=>saveEditsToServer(false);
      if(key==='f') run=()=>{
        if(byId('left').classList.contains('folded'))byId('left-toggle').click();
        byId('left').querySelector('input[type=search]').focus();
      };
    } else if(key===' ') run=()=>setPlaying(true,true);
    else if(key==='v') run=()=>setPlaying(false);
    else if(key==='p') run=toggleFreeze;
    else if (
      key === 'tab' && !ev.shiftKey && !ev.altKey &&
      (active === getCanvas() || active === document.body || active === document.documentElement)
    ) run = togglePanels;
    else if(key==='?') run=openGuideModal;
    else if(ev.shiftKey){
      if(key==='r')run=toggleRulers;
      if(key==='g')run=toggleGrid;
      if(key==='s')run=toggleSnap;
      if(key==='o')run=()=>wireframeBtn.click();
      if(ev.code==='Digit1')run=()=>setZoom(1);
      if(ev.code==='Digit2')run=focusSelection;
    }
    if(run){ev.preventDefault();ev.stopPropagation();if(!ev.repeat)run();return;}
    if (
      state.selectedId &&
      !isNodeOrAncestorLocked(state.selectedId) &&
      ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].indexOf(ev.key) !== -1
    ) {
      const node = state.nodeById.get(state.selectedId);
      if (!canAdjust(node) || ev.altKey) return;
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
      if(mod) {
        const r=getCanvas().getBoundingClientRect(), box=nodeToOverlayRect(node,r), space=selectedSpace();
        if(!box)return;
        const nextLine=(value,dir)=>Math.round((dir>0?Math.floor(value/prefs.grid+.0001)+1:Math.ceil(value/prefs.grid-.0001)-1)*prefs.grid-value);
        if(nextLeft!==curLeft)nextLeft=curLeft+nextLine(box.x*space.logicalW/r.width,nextLeft-curLeft);
        if(nextTop!==curTop)nextTop=curTop+nextLine(box.y*space.logicalH/r.height,nextTop-curTop);
      }
      applyPatchToNode(node, { position: 'absolute', left: nextLeft, top: nextTop }, false);
      renderInspector();
    }
  }

  function onKeyUp(ev) {
    if(ev.key===' ' && state.temporary){ev.preventDefault();ev.stopPropagation();setPlaying(false);}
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
        if (fileLabel === lastRebuildPath && rebuildReason) continue;
        requireRebuild(fileLabel + (ev.kind === 'ui_json'
          ? ' 的 UI 结构无法热更新'
          : ' 是入口或尚未加载的脚本，需重新构建后生效'));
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
  let lastCaptureId;
  function captureGameFrame(id) {
    if (!id || id === lastCaptureId) return;
    lastCaptureId = id;
    const upload = (png) => {
      fetch('/ui-live/screenshot?tabId=' + encodeURIComponent(liveTabId), {
        method: 'POST',
        headers: { 'X-Maker-Capture': id, 'Content-Type': 'image/png' },
        body: png,
      }).catch(() => {});
    };
    // Read after the game's scheduled draw, before WebGL discards the drawing buffer.
    requestAnimationFrame(() => {
      const canvas = getCanvas();
      if (!canvas || !canvas.width || !canvas.height || canvas.width > 4096 || canvas.height > 4096) {
        upload(null);
        return;
      }
      try {
        canvas.toBlob(upload, 'image/png');
      } catch {
        upload(null);
      }
    });
  }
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

  let lastTreeShape='', lastProperties='';
  function pollTreeLoop() {
    const snap = readTreeFromFS();
    if (snap && !state.bridgeReady && state.lastTreeRevision === -1) {
      // Some Web runtimes retain the last tree on disk. Wait for this game's first live update.
      state.lastTreeRevision = snap.revision;
    } else if (snap && (state.bridgeReady || snap.revision !== state.lastTreeRevision)) {
      if(!state.bridgeReady && document.documentElement.classList.contains('mlui-framed')) {
        window.dispatchEvent(new Event('resize'));
      }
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
        for(const id of state.multi) {
          if(!state.nodeById.has(id))state.multi.delete(id);
        }
        if(state.selectedId && !state.nodeById.has(state.selectedId)) {
          state.selectedId=Array.from(state.multi).pop() || null;
        }
        if (state.drag?.node && !state.nodeById.has(state.drag.node.id)) {
          // End the gesture without flushing a queued patch to the vanished widget.
          clearTimeout(state.pendingPatchTimer);
          state.pendingPatchTimer = null;
          state.pendingPatchPayload = null;
          onPointerUp();
        }
        maybePostSnapshotToServer(snap);
        if (revChanged && state.editing) {
          syncOverlayPosition();
          const shape=JSON.stringify(Array.from(state.nodeById.values(),n=>[n.id,n.name,n.props?.text,n.props?.title,n.visible,n.tempHidden,n.children?.length,n.rect?.w,n.rect?.h]));
          if(shape!==lastTreeShape){
            lastTreeShape=shape;

            renderTree();renderBreadcrumb();
          }
          if (!state.drag) {
            const active = document.activeElement;
            const editingInspector =
              active && inspectorEl && inspectorEl.contains(active) && active.tagName === 'INPUT';
            const node=state.nodeById.get(state.selectedId);
            const properties=JSON.stringify([node?.id,node?.props,node?.rect,node?.source,state.pendingEdits.size,state.multi.size]);
            if(!editingInspector && properties!==lastProperties){lastProperties=properties;renderInspector();}
          }
        }
      }
    }
    setTimeout(pollTreeLoop, state.editing ? 160 : 280);
  }

  let leaveBeaconSent = false;
  function notifyPreviewTabLeave() {
    if (leaveBeaconSent) return;
    leaveBeaconSent = true;
    const leaveUrl = '/ui-live/leave?tabId=' + encodeURIComponent(liveTabId);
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
  let lastRebuildPath;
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
          encodeURIComponent(liveTabId),
        { cache: 'no-store' }
      );
      if (res.ok) {
        consecutivePollFailures = 0;
        if (serverStoppedNotified) {
          serverStoppedNotified = false;
          hideStoppedOverlay();
        }
        const data = await res.json();
        if (typeof data.buildNumber === 'number') {
          if (buildNumber !== undefined && buildNumber !== data.buildNumber) {
            rebuildReason = '';
            toastContainer?.querySelectorAll('.mlui-rebuild-toast').forEach(item => item.remove());
            updateRebuildButtons();
            setStatusDot('ready', '已重新构建', { title: '刷新当前页以使用最新版本' });
            if (!rebuilding && !reloading)
              showToast('warn', '其他标签页已重新构建，刷新以使用最新版本', { reloadAction: true });
            // This response was filtered with the old generation's cursors.
            buildNumber = data.buildNumber;
            state.eventSeq = 0;
            state.serverCmdSeq = 0;
            lastRebuildPath = undefined;
            return;
          }
          buildNumber = data.buildNumber;
        }
        if (!rebuilding && data.rebuildPath !== lastRebuildPath) {
          lastRebuildPath = data.rebuildPath;
          if (lastRebuildPath) requireRebuild(lastRebuildPath + ' 已变更，需重新构建后生效');
        }
        captureGameFrame(data.captureId);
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
    const preset = VIEWPORT_PRESET_MAP.get(state.vpPreset) || VIEWPORT_PRESET_MAP.get('1080p');
    for (const button of vpSelects) {
      button.querySelector('.mlui-device-name').textContent = preset.label;
      button.title = preset.label + (state.vpPreset === 'fill' ? '' : ' · ' + dimensions(preset));
    }
    for (let i = 0; i < vpOrientBtns.length; i++) {
      const b = vpOrientBtns[i];
      b.setAttribute('aria-label',isPortrait?'切换横屏':'切换竖屏');
      b.disabled = state.vpPreset === 'fill';
      b.title = isPortrait ? '当前竖屏，点击切换为横屏' : '当前横屏，点击切换为竖屏';
    }
  }

  function applyViewportPreset(presetId, orientation, notify) {
    if(state.editing)setZoom(1);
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

  function dimensions(item) {
    if (item.id === 'fill') return '自适应';
    return (state.vpOrientation === 'portrait' ? [item.shortEdge,item.longEdge] : [item.longEdge,item.shortEdge]).join(' × ');
  }
  function createViewportControlPair(idPrefix) {
    const wrap = el('span',{className:'mlui-device'});
    const button = action('device','','选择预览设备',()=>{
      showMenu(button,VIEWPORT_GROUPS.map(group=>[group.group, group.items.map(item=>[
        item.label,dimensions(item),item.id===state.vpPreset,()=>applyViewportPreset(item.id,state.vpOrientation,true)
      ])]));
    });
    button.classList.remove('circle');
    button.id = idPrefix+'-vp-select';
    button.setAttribute('aria-haspopup','menu');
    button.append(el('span',{className:'mlui-device-name'}),iconElement('chevronDown'));
    const orient = action('rotate','','旋转设备',()=>applyViewportPreset(state.vpPreset,state.vpOrientation==='portrait'?'landscape':'portrait',true));
    orient.id = idPrefix+'-vp-orient';
    vpSelects.push(button);
    vpOrientBtns.push(orient);
    wrap.append(button,orient);
    return wrap;
  }

  function buildGuideModal() {
    guideBackdropEl = el('div', { id: 'mlui-guide-backdrop' });
    const modal = el('div', { id: 'mlui-guide-modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'mlui-guide-title' });
    const head = el('div', { className: 'mlui-modal-head' });
    head.appendChild(el('h3', { id: 'mlui-guide-title' }, '操作与快捷键'));
    const closeX = toolButton('close', '', '关闭指南');
    closeX.id = 'mlui-guide-close';
    closeX.addEventListener('click', closeGuideModal);
    head.appendChild(closeX);
    modal.appendChild(head);

    const body = el('div', { className: 'mlui-modal-body', tabIndex: 0 });
    body.appendChild(el('div',{className:'mlui-guide-flow'},'选择控件并拖动调整，预览自动暂存。复制给 AI 后可写回项目。'));
    function addSection(icon, title, shortcuts) {
      const section = el('section', { className: 'mlui-guide-section' });
      section.appendChild(el('h4', null, [iconElement(icon), el('span', null, title)]));
      for (const [action, ...keys] of shortcuts) {
        const keycaps = el('span', { className: 'mlui-keys' }, keys.map(key => el('kbd', null, key)));
        section.appendChild(el('div', { className: 'mlui-guide-row' }, [el('span', null, action), keycaps]));
      }
      body.appendChild(section);
    }
    const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
    const alt = isMac ? '⌥' : 'Alt';
    addSection('target', '选择图层', [
      ['选择重叠的图层', '右键画面'],
      ['穿透分组，选中最内层控件', isMac ? '⌘' : 'Ctrl', '单击'],
      ['同层多选与对齐','Shift','单击'],
      ['切换吸附 / 拖动时忽略','Shift S','Shift'],
      ['强制吸网格 / 移到下一格',isMac?'⌘':'Ctrl','拖动 / 方向键'],
      ['移动 / 删除参考线','拖动','右键或拖出画面'],
      ['框选同层控件',alt,'Shift','拖动'],
      ['选择透明容器', '左侧图层树'],
      ['锁定或临时隐藏', '悬停图层'],
    ]);
    addSection('move', '微调与测量', [
      ['移动 1 px', '方向键'],
      ['移动 10 px', 'Shift', '方向键'],
      ['测量与选中控件的间距', alt, '悬停'],
      ['显示或隐藏轮廓', 'Shift', 'O'],
    ]);
    addSection('frame', '工作台', [
      ['按住临时试玩', 'Space'],
      ['恢复编辑', 'V'], ['暂停或继续','P'], ['收起两栏（画布或页面背景）','Tab'],
      ['显示标尺 / 网格','Shift','R / G'], ['适配画面 / 聚焦选择','Shift','1 / 2'],
      ['平移 / 缩放','中键拖动','滚轮'], ['撤销 / 重做',isMac?'⌘':'Ctrl','Z / Shift Z'],
      ['保存记录 / 搜索', isMac?'⌘':'Ctrl','S / F'],
      ['打开或收起工作台', alt, 'U'],
      ['关闭弹窗或退出精调', 'Esc'],
    ]);
    modal.appendChild(body);

    const foot = el('div', { className: 'mlui-modal-foot' });
    const chkLabel = el('label');
    guideNoMoreChk = el('input', { id: 'mlui-guide-nomore', type: 'checkbox' });
    chkLabel.appendChild(guideNoMoreChk);
    chkLabel.appendChild(document.createTextNode('下次不再提示'));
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

  function mountUI() {
    const root = el('div', { id: 'mlui-root' });

    // Play-mode pill
    pillEl = el('div', {id:'mlui-pill',className:'mlui-glass'});
    const quickRebuild = rebuildButton();
    pillDot = el('span', { className: 'mlui-dot', title: hotTip });
    pillLabel = el('span', { className: 'mlui-pill-label', title: hotTip }, '热更新就绪');
    editBtn = el('button', { id: 'mlui-open-btn', className: 'mlui-btn primary', type: 'button', title: '打开三栏 UI调整工作台 (Alt+U)' }, 'UI调整');
    pillCount = el('span', { className: 'mlui-badge', style: { display: 'none' } }, '0');
    editBtn.appendChild(pillCount);
    editBtn.addEventListener('click', () => setEditing(true));
    const quickPause = action('pause','暂停','暂停游戏',toggleFreeze);
    quickPause.dataset.pause = 'true';
    pillEl.append(pillDot,quickPause,quickRebuild);
    pillEl.appendChild(createViewportControlPair('mlui-pill'));
    pillEl.appendChild(el('span', { className: 'mlui-pill-sep' }));
    pillEl.appendChild(editBtn);
    root.appendChild(pillEl);

    toastContainer = el('div', { id: 'mlui-toasts' });
    root.appendChild(toastContainer);

    const wb = el('div', { id: 'mlui-workbench' });

    // Topbar
    const topbar = el('div', {id:'mlui-topbar',className:'mlui-glass'});
    const leftGroup = el('div',{className:'mlui-topbar-group'});
    const play = action('play','试玩','鼠标交给游戏，按住空格可临时试玩',()=>setPlaying(true));
    play.id = 'mlui-play';
    const edit = action('cursor','编辑','选取控件 (V)',()=>setPlaying(false));
    edit.id = 'mlui-edit';
    freezeBtn = action('pause','暂停','暂停游戏 (P)',toggleFreeze);
    freezeBtn.id = 'mlui-pause';
    freezeBtn.dataset.pause = 'true';
    leftGroup.append(installPanel('left','展开或收起图层',wb),el('span',{className:'mlui-pill-sep'}),el('div',{className:'mlui-modes'},[play,edit]),freezeBtn);
    const device = createViewportControlPair('mlui-top');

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
    const reloadPageBtn = toolButton('replay', '', '重新加载游戏页面');
    reloadPageBtn.addEventListener('click', reloadPreview);
    const helpBtn = el('button', { id: 'mlui-help-btn', className: 'mlui-btn circle', type: 'button', title: '操作与快捷键', 'aria-label': '操作与快捷键' }, '?');
    helpBtn.addEventListener('click', openGuideModal);

    topHotEl = el('div', { className: 'mlui-topbar-hot' });
    topHotDot = el('span', { className: 'mlui-dot', title: hotTip });
    topHotLabel = el('span', { className: 'mlui-pill-label', title: hotTip }, '热更新就绪');
    topHotEl.appendChild(topHotDot);
    topHotEl.appendChild(topHotLabel);

    const tools = action('more','','视图与操作',()=>showMenu(tools,[
      ['显示',[
        ['标尺','Shift R',prefs.rulers,toggleRulers],
        ['网格','Shift G',state.gridVisible,toggleGrid],
        ['吸附','Shift S',state.snap,toggleSnap],
        ['轮廓','Shift O',state.wireframe,()=>wireframeBtn.click()],
        ['安全区参考线','5%',state.safe,()=>{state.safe=!state.safe;renderSvgOverlay();}],
        ['清空参考线','',false,clearGuides],
      ]],
      ['网格间距',[4,8,10,16].map(step=>[step+' px','',prefs.grid===step,()=>{prefs.grid=step;remember();if(!state.gridVisible)toggleGrid();else renderSvgOverlay();}])],
      ['工作台',[
        ['收起或展开两栏','Tab',focusMode,togglePanels],
        ['还原全部修改','',false,()=>undoAllBtn.click()],
        ['重新加载游戏','',false,()=>reloadPageBtn.click()],
        ['操作与快捷键','?',false,openGuideModal],
      ]]
    ]));
    const exit = action('close','','收起工作台 (Alt+U)',()=>setEditing(false));
    rightGroup.append(topHotEl,rebuildButton(),copyPromptBtn,tools,installPanel('right','展开或收起属性',wb),exit);
    topbar.append(leftGroup,device,rightGroup);
    wb.appendChild(topbar);
    const deck = el('div',{id:'mlui-deck'});
    snapBtn = action('snap','吸附','吸附 (Shift+S) · Ctrl 拖动吸网格 · Shift 拖动忽略',toggleSnap);
    snapBtn.classList.add('active');
    snapBtn.setAttribute('aria-pressed','true');
    const grid = action('grid','','网格 (Shift+G) · Ctrl + 方向键移到下一格',toggleGrid);
    grid.id='mlui-grid-button';
    wireframeBtn = action('frame','','轮廓 (Shift+O)',()=>{
      state.wireframe=!state.wireframe;
      wireframeBtn.classList.toggle('active',state.wireframe);
      renderSvgOverlay();
    });
    const ruler = action('ruler','','标尺 (Shift+R)，拖出参考线',toggleRulers);
    ruler.id = 'mlui-ruler-button';
    ruler.classList.toggle('active',prefs.rulers);
    const fit = el('button',{id:'mlui-fit',className:'mlui-btn',type:'button',title:'适配画面 (Shift+1)'},'100%');
    fit.onclick=()=>setZoom(1);
    const sep=()=>el('span',{className:'mlui-pill-sep'});
    const undo = action('undo','','撤销 (Ctrl+Z)',()=>travel(-1));
    const redo = action('redo','','重做 (Ctrl+Shift+Z)',()=>travel(1));
    undo.id='mlui-undo'; redo.id='mlui-redo';
    undo.disabled=redo.disabled=true;
    deck.append(undo,redo,sep(),snapBtn,ruler,grid,wireframeBtn,sep(),action('zoomOut','','缩小',()=>setZoom(state.zoom/1.2)),fit,action('zoomIn','','放大',()=>setZoom(state.zoom*1.2)),sep(),helpBtn);
    topbar.insertBefore(deck,rightGroup);
    installRulers(wb);

    // Left hierarchy panel
    const leftPanel = el('div', { id: 'mlui-left',className:'mlui-glass' });
    const leftHead = el('div', { className: 'mlui-panel-head' });
    const leftTitleRow = el('div', { className: 'mlui-panel-title' });
    leftTitleRow.appendChild(el('span', null, '图层'));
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
      placeholder: '搜索图层、文案或源码',
    });
    searchInput.addEventListener('input', () => {
      state.search = searchInput.value;
      renderTree();
    });
    leftHead.appendChild(el('label', { className: 'mlui-search' }, [iconElement('search'), searchInput]));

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
    addFilter('隐藏空壳', state.hideShells, (v) => { state.hideShells = v; renderTree(); });
    addFilter('NVG', state.showNvg, (v) => { state.showNvg = v; renderTree(); renderSvgOverlay(); });
    leftHead.appendChild(filters);
    leftPanel.appendChild(leftHead);

    treeEl = el('div', { id: 'mlui-tree' });
    leftPanel.appendChild(treeEl);
    wb.appendChild(leftPanel);


    // Right inspector panel
    const rightPanel = el('div', { id: 'mlui-right',className:'mlui-glass' });
    const rightHead = el('div', { className: 'mlui-panel-head' });
    rightHead.appendChild(el('div', { className: 'mlui-panel-title' }, '属性'));
    rightPanel.appendChild(rightHead);
    inspectorEl = el('div', { id: 'mlui-inspector' });
    rightPanel.appendChild(inspectorEl);
    wb.appendChild(rightPanel);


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
    inspectorEl.addEventListener('pointerdown',e=>{
      const label=e.target.closest('.mlui-field label');
      const field=label?.parentElement.querySelector('input[type=number]');
      if (!field || e.button!==0)return;
      e.preventDefault();
      field.focus();
      const value=Number(field.value);
      label.setPointerCapture(e.pointerId);
      label.onpointermove=ev=>{
        const next=value+Math.round(ev.clientX-e.clientX)*(Number(field.step)||1);
        field.value=String(Number(clamp(next,field.min===''?-Infinity:Number(field.min),field.max===''?Infinity:Number(field.max)).toFixed(3)));
      };
      label.onlostpointercapture=()=>{
        label.onpointermove=label.onlostpointercapture=null;
        if(Number(field.value)!==value)field.dispatchEvent(new Event('change'));
      };
    });
    installPill();
    layoutPanels();
    window.addEventListener('resize',measureRuntimeViewport,true);
    window.addEventListener('resize',()=>{closePopup();positionPill();layoutPanels();});
    window.addEventListener('pointerdown',e=>{if(popup && !popup.contains(e.target) && !popupOwner.contains(e.target))closePopup();},true);
    window.addEventListener('blur',onWindowBlur);
    window.addEventListener('pointermove',onPointerMove);
    window.addEventListener('pointerup',onPointerUp);
    window.addEventListener('pointercancel',onPointerUp);
    overlayEl.addEventListener('wheel',e=>{e.preventDefault();setZoom(state.zoom*Math.exp(-e.deltaY*.0015),e.clientX,e.clientY);},{passive:false});
    overlayEl.addEventListener('lostpointercapture', onPointerUp);
    const closeMenuOnOutside = (ev) => {
      if (ctxMenuEl && ctxMenuEl.style.display === 'block' && !ctxMenuEl.contains(ev.target)) {
        closeContextMenu();
      }
    };
    window.addEventListener('pointerdown', closeMenuOnOutside);
    window.addEventListener('click', closeMenuOnOutside);
    window.addEventListener('resize', () => {
      syncOverlayPosition();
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


    applyViewportPreset(state.vpPreset, state.vpOrientation, false);
    updatePendingBadge();
    updateTreeHeaderTools();
    void loadSavedEdits().catch(() => showToast('warn', '暂存记录读取失败，下次保存时会重试'));
    pollTreeLoop();
    pollFileEventsLoop();
  }

  window.__MAKER_LIVE_UI__ = {
    getState: () => {
      const effPanels = {lw:byId('left')?.offsetWidth || 0,rw:byId('right')?.offsetWidth || 0};
      return {
        editing: state.editing, playing: state.playing,zoom:state.zoom,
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
        leftPanelVisible: !byId('left')?.inert,
        rightPanelVisible: !byId('right')?.inert,
      };
    },
    setViewport: (presetId, orientation) => applyViewportPreset(presetId, orientation, true),
    getViewport: () => resolveViewportDims(state.vpPreset, state.vpOrientation),
    setEditing,
    togglePanel: side=>byId(side+'-toggle')?.click(),
    resetPanelLayout: ()=>{Object.assign(prefs,{left:270,right:284,hideLeft:false,hideRight:false});focusMode=false;mobilePanel='';remember();layoutPanels();},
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
