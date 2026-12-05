export const svgCanvasStyles = String.raw`
  :root {
    --font-ui: "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei UI", "Microsoft YaHei", ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  }
  * { box-sizing: border-box; }
  [hidden] { display: none !important; }
  html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; }
  body {
    font: 13px/1.45 var(--font-ui);
    color: var(--ink-primary);
    -webkit-font-smoothing: antialiased;
  }
  button, select, input, textarea {
    font-family: var(--font-ui);
  }

  .canvas {
    --page: #181818;
    --card: #1f1f1f;
    --raised: #272727;
    --chrome-surface: rgba(29, 29, 29, 0.92);
    --chrome-solid: #1d1d1d;
    --chrome-blur: blur(20px) saturate(1.4);
    --chrome-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.06),
      0 0 0 0.5px rgba(0, 0, 0, 0.45),
      0 12px 32px -8px rgba(0, 0, 0, 0.52),
      0 2px 6px rgba(0, 0, 0, 0.24);
    --node-shadow-rest: 0 6px 18px -4px rgba(0, 0, 0, 0.46), 0 1px 3px rgba(0, 0, 0, 0.24);
    --node-shadow-selected: 0 18px 40px -10px rgba(0, 0, 0, 0.62), 0 4px 12px rgba(0, 0, 0, 0.3);
    --lift-shadow: 0 28px 56px -16px rgba(0, 0, 0, 0.72);
    --indicator-shadow: 0 2px 10px rgba(0, 0, 0, 0.35);

    --ink-emphasis: #ffffff;
    --canvas-draw-ink: #ffffff;
    --ink-primary: rgba(255, 255, 255, 0.84);
    --ink-desc: rgba(255, 255, 255, 0.66);
    --ink-secondary: rgba(255, 255, 255, 0.52);
    --ink-tertiary: rgba(255, 255, 255, 0.36);
    --fill-soft: rgba(255, 255, 255, 0.04);
    --fill-hover: rgba(255, 255, 255, 0.07);
    --fill-selected: rgba(255, 255, 255, 0.11);
    --line-ink: rgba(255, 255, 255, 0.09);
    --line-strong: rgba(255, 255, 255, 0.18);

    --action-bg: #eeeeee;
    --action-ink: #1e1e1e;
    --select-stroke: #5aacfe;
    --select-soft: rgba(90, 172, 254, 0.45);
    --ok-ink: #3fb97c;
    --warn-ink: #e3a03b;
    --danger-ink: #f0756e;
    --dot: rgba(255, 255, 255, 0.13);
    --checker-a: #202020;
    --checker-b: rgba(255, 255, 255, 0.03);

    --ease-out: cubic-bezier(0.22, 1, 0.36, 1);
    --ease-spring: cubic-bezier(0.34, 1.4, 0.64, 1);
    --dur-1: 150ms;
    --dur-2: 260ms;

    --canvas-zoom: 1;
    --grid-gap: 36px;
    --grid-x: 0px;
    --grid-y: 0px;

    position: relative;
    isolation: isolate;
    width: 100%;
    height: 100%;
    min-height: 0;
    overflow: hidden;
    background: var(--page);
    color: var(--ink-primary);
    user-select: none;
    touch-action: none;
  }

  :root[data-theme="light"] .canvas {
    --page: #f5f5f5;
    --card: #ffffff;
    --raised: #f0f0f0;
    --chrome-surface: rgba(255, 255, 255, 0.9);
    --chrome-solid: #ffffff;
    --chrome-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.9),
      0 0 0 0.5px rgba(0, 0, 0, 0.07),
      0 10px 28px -8px rgba(0, 0, 0, 0.13),
      0 2px 6px rgba(0, 0, 0, 0.06);
    --node-shadow-rest: 0 6px 18px -6px rgba(0, 0, 0, 0.12), 0 1px 3px rgba(0, 0, 0, 0.06);
    --node-shadow-selected: 0 16px 36px -10px rgba(0, 0, 0, 0.18), 0 4px 10px rgba(0, 0, 0, 0.08);
    --lift-shadow: 0 24px 48px -14px rgba(0, 0, 0, 0.24);
    --indicator-shadow: 0 2px 8px rgba(0, 0, 0, 0.16);

    --ink-emphasis: #141414;
    --canvas-draw-ink: #000000;
    --ink-primary: rgba(20, 20, 20, 0.86);
    --ink-desc: rgba(20, 20, 20, 0.64);
    --ink-secondary: rgba(20, 20, 20, 0.48);
    --ink-tertiary: rgba(20, 20, 20, 0.34);
    --fill-soft: rgba(0, 0, 0, 0.03);
    --fill-hover: rgba(0, 0, 0, 0.055);
    --fill-selected: rgba(0, 0, 0, 0.09);
    --line-ink: rgba(0, 0, 0, 0.08);
    --line-strong: rgba(0, 0, 0, 0.16);

    --action-bg: #1e1e1e;
    --action-ink: #fafafa;
    --select-stroke: #2680eb;
    --select-soft: rgba(38, 128, 235, 0.42);
    --ok-ink: #1e8f59;
    --warn-ink: #b87314;
    --danger-ink: #c93b32;
    --dot: rgba(0, 0, 0, 0.14);
    --checker-a: #ffffff;
    --checker-b: rgba(0, 0, 0, 0.032);
  }

  .canvas:focus { outline: none; }
  .canvas[data-tool="hand"], .canvas[data-space] { cursor: grab; }
  .canvas[data-tool="frame"],
  .canvas[data-tool="rectangle"],
  .canvas[data-tool="pen"],
  .canvas[data-tool="arrow"] { cursor: crosshair; }
  .canvas[data-tool="text"] { cursor: text; }
  .canvas[data-tool="note"],
  .canvas[data-tool="stamp"] { cursor: copy; }
  .canvas[data-panning], .canvas[data-panning] * { cursor: grabbing !important; }
  .canvas[data-drop-active="true"]::after {
    content: "松开以导入 SVG 到画布";
    position: absolute;
    inset: 16px;
    z-index: 60;
    display: grid;
    place-items: center;
    border: 1.5px dashed var(--select-stroke);
    border-radius: 18px;
    background: rgba(24, 24, 24, 0.62);
    backdrop-filter: blur(8px);
    color: #ffffff;
    font: 500 15px/1.4 var(--font-ui);
    pointer-events: none;
  }

  .canvas-grid {
    position: absolute;
    inset: 0;
    pointer-events: none;
    background-image: radial-gradient(circle, var(--dot) 1px, transparent 1.15px);
    background-size: var(--grid-gap) var(--grid-gap);
    background-position: var(--grid-x) var(--grid-y);
  }

  .canvas-world {
    position: absolute;
    left: 0;
    top: 0;
    width: 0;
    height: 0;
    transform-origin: 0 0;
  }

  /* ── SVG Artboard Node (zoom-invariant screen-pixel chrome) ─────────────── */
  .artboard {
    position: absolute;
    cursor: default;
    transition: opacity 180ms var(--ease-out);
  }
  .canvas[data-assembly-edit="true"] .artboard:not([data-editing-assembly="true"]),
  .canvas[data-assembly-edit="true"] .canvas-item {
    opacity: 0.28;
    pointer-events: none;
  }
  .canvas[data-tool="hand"] .artboard,
  .canvas[data-space] .artboard {
    cursor: grab;
  }
  .artboard[data-dragging="true"] {
    z-index: 20;
    cursor: grabbing;
  }

  .artboard-head {
    position: absolute;
    left: 0;
    bottom: calc(100% + calc(7px / var(--canvas-zoom, 1)));
    transform: scale(calc(1 / var(--canvas-zoom, 1)));
    transform-origin: bottom left;
    max-width: calc(100% * var(--canvas-zoom, 1));
    overflow: hidden;
    display: flex;
    align-items: center;
    gap: 6px;
    white-space: nowrap;
    font-size: 12px;
    line-height: 1.25;
    color: var(--ink-secondary);
    pointer-events: none;
    transition: color var(--dur-1) var(--ease-out);
  }
  .artboard:hover .artboard-head { color: var(--ink-primary); }
  .artboard[data-selected="true"] .artboard-head { color: var(--select-stroke); }

  .artboard-title {
    min-width: 0;
    max-width: 190px;
    overflow: hidden;
    text-overflow: ellipsis;
    font-weight: 500;
    pointer-events: auto;
    cursor: text;
    border-radius: 4px;
    padding: 0 3px;
  }
  .artboard-title:hover { background: var(--fill-hover); }
  .artboard-title-input {
    width: 150px;
    min-width: 0;
    max-width: 100%;
    height: 20px;
    padding: 0 5px;
    border: 1px solid var(--select-stroke);
    border-radius: 5px;
    background: var(--chrome-solid);
    color: var(--ink-emphasis);
    font: 500 12px/1 var(--font-ui);
    outline: none;
    pointer-events: auto;
  }
  .artboard-meta {
    flex: none;
    color: var(--ink-tertiary);
    font: 500 11px/1.2 ui-monospace, SFMono-Regular, Menlo, monospace;
    font-variant-numeric: tabular-nums;
  }
  .artboard-kind {
    flex: none;
    padding: 1px 5px;
    border-radius: 999px;
    background: var(--fill-selected);
    color: var(--ink-desc);
    font: 500 10px/1.4 var(--font-ui);
  }
  .artboard-kind[data-kind="interactive"] {
    background: rgba(90, 172, 254, 0.16);
    color: var(--select-stroke);
  }
  .artboard-kind[data-kind="assembly"] {
    background: rgba(168, 126, 255, 0.18);
    color: #b794ff;
  }
  :root[data-theme="light"] .artboard-kind[data-kind="assembly"] {
    background: rgba(118, 72, 224, 0.12);
    color: #6d3fd8;
  }
  .qa-dot {
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: 999px;
    background: var(--ok-ink);
  }
  .qa-dot[data-status="warn"] { background: var(--warn-ink); }
  .qa-dot[data-status="fail"] { background: var(--danger-ink); }
  .canvas[data-compact-labels="true"] .artboard-head :is(.artboard-meta, .artboard-kind, .qa-dot),
  .artboard-head:has(.artboard-title-input) :is(.artboard-meta, .artboard-kind, .qa-dot) {
    display: none;
  }

  .artboard-frame {
    position: relative;
    width: 100%;
    height: 100%;
    border-radius: calc(4px / var(--canvas-zoom, 1));
    background-color: var(--checker-a);
    background-image:
      linear-gradient(45deg, var(--checker-b) 25%, transparent 25%),
      linear-gradient(-45deg, var(--checker-b) 25%, transparent 25%),
      linear-gradient(45deg, transparent 75%, var(--checker-b) 75%),
      linear-gradient(-45deg, transparent 75%, var(--checker-b) 75%);
    background-size: 18px 18px;
    background-position: 0 0, 0 9px, 9px -9px, -9px 0;
    box-shadow:
      0 0 0 calc(1px / var(--canvas-zoom, 1)) var(--line-ink),
      var(--node-shadow-rest);
    overflow: hidden;
    transition: box-shadow var(--dur-1) var(--ease-out), background-color var(--dur-1);
  }
  .artboard-frame[data-bg="dark"] { background-image: none; background-color: #202026; }
  .artboard-frame[data-bg="light"] { background-image: none; background-color: #f7f7f9; }
  .artboard-frame[data-bg="black"] { background-image: none; background-color: #0b0b0e; }

  .artboard:hover:not([data-selected="true"]) .artboard-frame {
    box-shadow:
      0 0 0 calc(1.5px / var(--canvas-zoom, 1)) var(--select-soft),
      var(--node-shadow-rest);
  }
  .artboard[data-selected="true"] .artboard-frame {
    box-shadow:
      0 0 0 calc(1.5px / var(--canvas-zoom, 1)) var(--select-stroke),
      var(--node-shadow-selected);
  }
  .artboard[data-dragging="true"] .artboard-frame {
    box-shadow:
      0 0 0 calc(1.5px / var(--canvas-zoom, 1)) var(--select-stroke),
      var(--lift-shadow);
  }

  .artboard-svg-host {
    position: relative;
    z-index: 1;
    width: 100%;
    height: 100%;
    padding: 4%;
    display: flex;
    align-items: center;
    justify-content: center;
    pointer-events: none;
    transform-origin: center center;
  }
  .artboard-svg-host[data-flipped="true"] { transform: scaleX(-1); }
  .artboard-placeholder {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--ink-tertiary);
    font-size: 11px;
    pointer-events: none;
  }

  .resize-handle {
    position: absolute;
    width: calc(10px / var(--canvas-zoom, 1));
    height: calc(10px / var(--canvas-zoom, 1));
    border: calc(1.8px / var(--canvas-zoom, 1)) solid var(--select-stroke);
    border-radius: 999px;
    background: #ffffff;
    box-shadow: 0 calc(1px / var(--canvas-zoom, 1)) calc(4px / var(--canvas-zoom, 1)) rgba(0, 0, 0, 0.32);
    display: none;
    z-index: 4;
  }
  .artboard[data-selected="true"] .resize-handle,
  .canvas-item[data-selected="true"] .resize-handle { display: block; }
  .resize-handle[data-corner="nw"] { left: calc(-5px / var(--canvas-zoom, 1)); top: calc(-5px / var(--canvas-zoom, 1)); cursor: nwse-resize; }
  .resize-handle[data-corner="ne"] { right: calc(-5px / var(--canvas-zoom, 1)); top: calc(-5px / var(--canvas-zoom, 1)); cursor: nesw-resize; }
  .resize-handle[data-corner="sw"] { left: calc(-5px / var(--canvas-zoom, 1)); bottom: calc(-5px / var(--canvas-zoom, 1)); cursor: nesw-resize; }
  .resize-handle[data-corner="se"] { right: calc(-5px / var(--canvas-zoom, 1)); bottom: calc(-5px / var(--canvas-zoom, 1)); cursor: nwse-resize; }

  /* ── Shared Floating Glass Chrome ──────────────────────────────────────── */
  .chrome {
    background: var(--chrome-surface);
    border: 1px solid var(--line-ink);
    box-shadow: var(--chrome-shadow);
    backdrop-filter: var(--chrome-blur);
    -webkit-backdrop-filter: var(--chrome-blur);
  }
  svg.ui-icon { display: block; width: 18px; height: 18px; }

  /* ── Top-left Canvas Pill & Menu ───────────────────────────────────────── */
  .canvas-header {
    position: absolute;
    top: 16px;
    left: 16px;
    z-index: 30;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
  }
  .canvas-pill {
    display: flex;
    align-items: center;
    gap: 4px;
    height: 40px;
    padding: 4px 6px 4px 10px;
    border-radius: 999px;
  }
  .canvas-trigger {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    height: 30px;
    padding: 0 8px 0 4px;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--ink-primary);
    font: 500 13px/1 var(--font-ui);
    cursor: pointer;
    transition: background var(--dur-1) var(--ease-out), color var(--dur-1) var(--ease-out);
  }
  .canvas-trigger:hover { background: var(--fill-hover); color: var(--ink-emphasis); }
  .canvas-trigger > svg.brand-mark { width: 16px; height: 16px; color: var(--ink-secondary); }
  .canvas-trigger > svg.chevron {
    width: 14px;
    height: 14px;
    color: var(--ink-tertiary);
    transition: transform var(--dur-1) var(--ease-out);
  }
  .canvas-trigger[aria-expanded="true"] > svg.chevron { transform: rotate(180deg); }
  .canvas-title-text {
    max-width: 180px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .status-dot {
    width: 6px;
    height: 6px;
    margin: 0 6px 0 2px;
    border-radius: 999px;
    background: var(--ink-tertiary);
    transition: background var(--dur-1) var(--ease-out);
  }
  .status-dot[data-state="saved"] { background: var(--ok-ink); }
  .status-dot[data-state="saving"] { background: var(--select-stroke); animation: pulse 1s ease-in-out infinite; }
  .status-dot[data-state="error"] { background: var(--danger-ink); }
  @keyframes pulse { 0%, 100% { opacity: 0.4; } 50% { opacity: 1; } }

  .canvas-menu {
    width: 256px;
    padding: 6px;
    border-radius: 16px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    animation: pop-in 160ms var(--ease-out) both;
  }
  @keyframes pop-in { from { opacity: 0; transform: translateY(-4px) scale(0.98); } }
  @keyframes pop-up { from { opacity: 0; transform: translate(-50%, 6px) scale(0.98); } }
  .menu-section-label {
    padding: 6px 10px 4px;
    color: var(--ink-tertiary);
    font-size: 11px;
    font-weight: 500;
  }
  .menu-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
    max-height: 220px;
    overflow: auto;
  }
  .menu-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    width: 100%;
    height: 34px;
    padding: 0 10px;
    border: 0;
    border-radius: 10px;
    background: transparent;
    color: var(--ink-primary);
    font: 400 13px/1 var(--font-ui);
    text-align: left;
    cursor: pointer;
    transition: background var(--dur-1) var(--ease-out), color var(--dur-1) var(--ease-out);
  }
  .menu-item:hover { background: var(--fill-hover); color: var(--ink-emphasis); }
  .menu-item[data-active="true"] { background: var(--fill-selected); color: var(--ink-emphasis); font-weight: 500; }
  .menu-item-left { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .menu-item-left svg { width: 15px; height: 15px; color: var(--ink-secondary); flex: none; }
  .menu-item-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  #menu-sdk-guide-btn .menu-item-name { white-space: normal; overflow-wrap: anywhere; }
  .menu-item-meta { flex: none; color: var(--ink-tertiary); font-size: 11px; font-variant-numeric: tabular-nums; }
  .menu-divider { height: 1px; margin: 4px 6px; background: var(--line-ink); }
  .menu-footnote {
    padding: 6px 10px 4px;
    color: var(--ink-tertiary);
    font: 400 11px/1.35 ui-monospace, SFMono-Regular, Menlo, monospace;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* ── Toast ─────────────────────────────────────────────────────────────── */
  .toast {
    position: absolute;
    top: 16px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 45;
    max-width: min(460px, calc(100vw - 32px));
    padding: 8px 14px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 500;
    color: var(--ink-emphasis);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .toast[data-tone="error"] { color: var(--danger-ink); border-color: rgba(240, 117, 110, 0.35); }

  /* ── Empty State ───────────────────────────────────────────────────────── */
  .empty-state {
    position: absolute;
    top: 46%;
    left: 50%;
    z-index: 5;
    width: min(340px, calc(100% - 32px));
    transform: translate(-50%, -50%);
    text-align: center;
    pointer-events: none;
  }
  .empty-mark {
    display: grid;
    place-items: center;
    width: 56px;
    height: 56px;
    margin: 0 auto 14px;
    border: 1px solid var(--line-ink);
    border-radius: 16px;
    background: var(--chrome-surface);
    box-shadow: var(--chrome-shadow);
    color: var(--ink-secondary);
  }
  .empty-mark svg { width: 26px; height: 26px; }
  h1, h2, h3, p { margin: 0; }
  .empty-state h1 { font-size: 16px; font-weight: 600; color: var(--ink-emphasis); }
  .empty-state p { margin-top: 6px; font-size: 12px; color: var(--ink-secondary); }
  .empty-actions { margin-top: 16px; display: flex; justify-content: center; gap: 8px; pointer-events: auto; }

  /* ── Buttons ───────────────────────────────────────────────────────────── */
  .pill-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 32px;
    padding: 0 13px;
    border: 1px solid var(--line-ink);
    border-radius: 999px;
    background: var(--chrome-surface);
    color: var(--ink-primary);
    font: 500 12px/1 var(--font-ui);
    cursor: pointer;
    white-space: nowrap;
    transition: background var(--dur-1) var(--ease-out), color var(--dur-1) var(--ease-out), opacity var(--dur-1);
  }
  .pill-btn:hover:not(:disabled) { background: var(--fill-selected); color: var(--ink-emphasis); }
  .pill-btn:disabled { opacity: 0.4; cursor: default; }
  .pill-btn.primary { border-color: transparent; background: var(--action-bg); color: var(--action-ink); }
  .pill-btn.primary:hover:not(:disabled) { background: var(--action-bg); color: var(--action-ink); opacity: 0.9; }
  .pill-btn svg { width: 14px; height: 14px; }

  .mini-icon-btn {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    padding: 0;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--ink-secondary);
    cursor: pointer;
    transition: background var(--dur-1) var(--ease-out), color var(--dur-1) var(--ease-out);
  }
  .mini-icon-btn:hover:not(:disabled) { background: var(--fill-hover); color: var(--ink-emphasis); }
  .mini-icon-btn svg { width: 15px; height: 15px; }

  .icon-button {
    position: relative;
    z-index: 1;
    display: grid;
    place-items: center;
    flex: none;
    width: 38px;
    height: 38px;
    padding: 0;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--ink-desc);
    cursor: pointer;
    transition: color var(--dur-2) var(--ease-out), background var(--dur-1) var(--ease-out);
  }
  .icon-button > svg { width: 19px; height: 19px; stroke-width: 1.9px; transition: transform var(--dur-2) var(--ease-spring); }
  .icon-button:active > svg { transform: scale(0.85); }
  .icon-button:focus-visible, .pill-btn:focus-visible, .mini-icon-btn:focus-visible, .canvas-trigger:focus-visible {
    outline: 2px solid var(--select-stroke);
    outline-offset: 2px;
  }
  .icon-button:hover:not(:disabled) { background: var(--fill-hover); color: var(--ink-emphasis); }
  .icon-button:disabled { opacity: 0.35; cursor: default; }

  /* ── Anchored Selection Quickbar ───────────────────────────────────────── */
  .selection-bar {
    position: absolute;
    left: 0;
    top: 0;
    z-index: 28;
    display: flex;
    align-items: center;
    gap: 2px;
    height: 38px;
    padding: 4px;
    border-radius: 999px;
    will-change: transform;
  }
  .qb-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 30px;
    padding: 0 10px;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--ink-primary);
    font: 500 12px/1 var(--font-ui);
    cursor: pointer;
    white-space: nowrap;
    transition: background var(--dur-1) var(--ease-out), color var(--dur-1) var(--ease-out);
  }
  .qb-btn:hover { background: var(--fill-hover); color: var(--ink-emphasis); }
  .qb-btn.primary { background: var(--action-bg); color: var(--action-ink); }
  .qb-btn.primary:hover { background: var(--action-bg); color: var(--action-ink); opacity: 0.9; }
  .qb-btn.icon-only { width: 30px; padding: 0; justify-content: center; color: var(--ink-secondary); }
  .qb-btn.icon-only:hover { color: var(--ink-emphasis); }
  .qb-btn svg { width: 14px; height: 14px; }

  /* ── Repositionable / Dockable Tool Dock (Bottom / Left / Right / Top) ─── */
  .tools {
    position: absolute;
    z-index: 25;
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 6px;
    border-radius: 999px;
    transition: box-shadow var(--dur-1) var(--ease-out);
  }
  .tools[data-dock="bottom"] {
    bottom: 18px;
    left: 50%;
    transform: translateX(-50%);
    flex-direction: row;
  }
  .tools[data-dock="top"] {
    top: 16px;
    left: 50%;
    transform: translateX(-50%);
    flex-direction: row;
  }
  .tools[data-dock="left"] {
    left: 16px;
    top: 50%;
    transform: translateY(-50%);
    flex-direction: column;
  }
  .tools[data-dock="right"] {
    right: 16px;
    top: 50%;
    transform: translateY(-50%);
    flex-direction: column;
  }
  .tools[data-dock="left"] .separator,
  .tools[data-dock="right"] .separator {
    width: 20px;
    height: 1px;
    margin: 4px 0;
  }
  .tools[data-dock="left"] .dock-grip svg,
  .tools[data-dock="right"] .dock-grip svg {
    transform: rotate(90deg);
  }
  .dock-grip {
    flex: none;
    display: grid;
    place-items: center;
    width: 24px;
    height: 36px;
    padding: 0;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--ink-tertiary);
    cursor: grab;
    transition: color var(--dur-1), background var(--dur-1);
  }
  .tools[data-dock="left"] .dock-grip,
  .tools[data-dock="right"] .dock-grip {
    width: 36px;
    height: 24px;
  }
  .dock-grip:hover { color: var(--ink-emphasis); background: var(--fill-hover); }
  .dock-grip:active { cursor: grabbing; }
  .dock-grip svg { width: 15px; height: 15px; transition: transform var(--dur-1); }

  .dock-snap-preview {
    position: fixed;
    z-index: 24;
    border: 2px dashed var(--select-stroke);
    border-radius: 999px;
    background: rgba(90, 172, 254, 0.14);
    pointer-events: none;
    transition: all 140ms var(--ease-out);
  }
  .dock-snap-preview[data-edge="bottom"] { bottom: 18px; left: 50%; transform: translateX(-50%); width: 420px; height: 54px; }
  .dock-snap-preview[data-edge="top"] { top: 16px; left: 50%; transform: translateX(-50%); width: 420px; height: 54px; }
  .dock-snap-preview[data-edge="left"] { left: 16px; top: 50%; transform: translateY(-50%); width: 54px; height: 420px; }
  .dock-snap-preview[data-edge="right"] { right: 16px; top: 50%; transform: translateY(-50%); width: 54px; height: 420px; }

  .tool-indicator {
    position: absolute;
    top: 6px;
    left: 6px;
    z-index: 0;
    width: 40px;
    height: 40px;
    border-radius: 999px;
    background: var(--action-bg);
    box-shadow: var(--indicator-shadow);
    pointer-events: none;
    transition: transform var(--dur-2) var(--ease-out);
  }
  .tools .icon-button { width: 40px; height: 40px; }
  .tools .icon-button[aria-pressed="true"],
  .canvas[data-space] .tools [data-tool="hand"] { color: var(--action-ink); background: transparent; }
  .tools .icon-button[aria-pressed="true"]:hover,
  .canvas[data-space] .tools [data-tool="hand"]:hover { background: transparent; color: var(--action-ink); }
  .canvas[data-space] .tools [data-tool="select"] { color: var(--ink-desc); }
  .tools .icon-button[data-open="true"] { background: var(--fill-selected); color: var(--ink-emphasis); }
  .separator { flex: none; width: 1px; height: 20px; margin: 0 4px; background: var(--line-ink); }

  .canvas-id-copy {
    position: absolute;
    left: 16px;
    bottom: 18px;
    z-index: 25;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 32px;
    padding: 0 10px;
    border-radius: 999px;
    color: var(--ink-primary);
    font: 500 12px/1 var(--font-ui);
    white-space: nowrap;
    cursor: pointer;
  }
  .canvas-id-copy:hover { color: var(--ink-emphasis); }
  .canvas-id-copy svg { width: 14px; height: 14px; }

  /* ── Bottom-Right Zoom Pill ────────────────────────────────────────────── */
  .zoom {
    position: absolute;
    right: 16px;
    bottom: 18px;
    z-index: 25;
    display: flex;
    align-items: center;
    gap: 1px;
    height: 38px;
    padding: 3px;
    border-radius: 999px;
  }
  .zoom .icon-button { width: 30px; height: 30px; }
  .zoom .icon-button > svg { width: 15px; height: 15px; }
  .zoom-readout {
    min-width: 46px;
    height: 30px;
    padding: 0 6px;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--ink-primary);
    font: 500 12px/1 var(--font-ui);
    font-variant-numeric: tabular-nums;
    cursor: pointer;
    transition: background var(--dur-1) var(--ease-out), color var(--dur-1) var(--ease-out);
  }
  .zoom-readout:hover { background: var(--fill-hover); color: var(--ink-emphasis); }

  /* ── Right Floating Inspector Drawer ─────────── */
  .inspector-dock {
    position: absolute;
    top: 16px;
    right: 16px;
    z-index: 26;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 8px;
  }
  .inspector-toggle { width: 40px; height: 40px; }
  .inspector-toggle[aria-expanded="true"] {
    background: var(--action-bg);
    color: var(--action-ink);
    border-color: transparent;
  }
  .inspector-toggle[aria-expanded="true"]:hover { background: var(--action-bg); color: var(--action-ink); }

  .inspector-panel {
    width: min(318px, calc(100vw - 32px));
    max-height: calc(100vh - 136px);
    border-radius: 18px;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    animation: pop-in 160ms var(--ease-out) both;
  }
  .inspector-tabs {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 2px;
    padding: 6px;
    border-bottom: 1px solid var(--line-ink);
  }
  .inspector-tab {
    height: 28px;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--ink-secondary);
    font: 500 12px/1 var(--font-ui);
    cursor: pointer;
    transition: background var(--dur-1) var(--ease-out), color var(--dur-1) var(--ease-out);
  }
  .inspector-tab:hover { color: var(--ink-primary); background: var(--fill-soft); }
  .inspector-tab[aria-selected="true"] {
    background: var(--action-bg);
    color: var(--action-ink);
  }
  .inspector-body {
    overflow: auto;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0;
  }
  .qa-section {
    padding: 12px 14px;
    border-bottom: 1px solid var(--line-ink);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .qa-section:last-child { border-bottom: 0; }
  .qa-summary-strip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 10px 14px;
    border-bottom: 1px solid var(--line-ink);
    font-size: 11px;
    color: var(--ink-secondary);
  }
  .qa-summary-left { display: flex; align-items: center; gap: 6px; min-width: 0; }
  .qa-summary-title {
    font-weight: 600;
    color: var(--ink-emphasis);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .qa-summary-badge {
    font: 500 11px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
    color: var(--ok-ink);
    flex: none;
  }
  .qa-summary-badge[data-tone="warn"] { color: var(--warn-ink); }
  .qa-summary-badge[data-tone="fail"] { color: var(--danger-ink); }
  .anim-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }
  .anim-play-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    flex: none;
    white-space: nowrap;
    height: 28px;
    padding: 0 10px;
    border: 0;
    border-radius: 999px;
    background: var(--action-bg);
    color: var(--action-ink);
    font: 600 11px/1 var(--font-ui);
    cursor: pointer;
    transition: opacity var(--dur-1), transform var(--dur-1);
  }
  .anim-play-btn:hover { opacity: 0.9; }
  .anim-play-btn:active { transform: scale(0.95); }
  .anim-play-btn svg { width: 12px; height: 12px; }
  .anim-speed-group { display: flex; align-items: center; gap: 3px; }
  .speed-pill {
    height: 24px;
    padding: 0 7px;
    border: 1px solid var(--line-ink);
    border-radius: 999px;
    background: transparent;
    color: var(--ink-secondary);
    font: 500 10px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
    cursor: pointer;
  }
  .speed-pill[aria-pressed="true"] {
    background: var(--fill-selected);
    color: var(--ink-emphasis);
    border-color: var(--line-strong);
  }
  .part-flat-row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 5px 6px;
    border-radius: 9px;
    cursor: pointer;
    transition: background var(--dur-1);
  }
  .part-flat-row:hover { background: var(--fill-hover); }
  .part-flat-row[data-active="true"] { background: var(--fill-selected); }
  .part-thumb {
    flex: none;
    width: 28px;
    height: 28px;
    border-radius: 6px;
    background: var(--checker-a);
    border: 1px solid var(--line-ink);
    object-fit: contain;
    padding: 2px;
  }
  .part-flat-name {
    flex: 1;
    min-width: 0;
    font-size: 12px;
    font-weight: 500;
    color: var(--ink-primary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .part-flat-actions { display: flex; align-items: center; gap: 1px; flex: none; }
  .svg-icon-btn {
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--ink-secondary);
    cursor: pointer;
    transition: background var(--dur-1), color var(--dur-1);
  }
  .svg-icon-btn:hover:not(:disabled) { background: var(--fill-selected); color: var(--ink-emphasis); }
  .svg-icon-btn:disabled { opacity: 0.28; cursor: default; }
  .svg-icon-btn[data-dim="true"] { color: var(--ink-tertiary); opacity: 0.5; }
  .svg-icon-btn svg { width: 14px; height: 14px; }
  .qa-card {
    padding: 12px 14px;
    border-bottom: 1px solid var(--line-ink);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .qa-card:last-child { border-bottom: 0; }
  .qa-card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }
  .qa-card-title {
    font-size: 11px;
    font-weight: 600;
    color: var(--ink-secondary);
    letter-spacing: 0.02em;
  }
  .qa-card-meta {
    font: 500 11px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
    color: var(--ink-tertiary);
  }
  .control-sublabel {
    font-size: 11px;
    color: var(--ink-tertiary);
    margin-top: 2px;
  }
  .qa-reset-btn {
    padding: 2px 7px;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--ink-tertiary);
    font: 500 10px/1.2 var(--font-ui);
    cursor: pointer;
    transition: background var(--dur-1) var(--ease-out), color var(--dur-1);
  }
  .qa-reset-btn:hover { background: var(--fill-hover); color: var(--ink-emphasis); }
  .chip-grid {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }
  .qa-inline-actions {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex: none;
  }

  /* ── 4-Class Explicit Control Taxonomy (Segmented / Toggle / Action / Snap) ── */
  .seg-group {
    display: flex;
    flex-wrap: wrap;
    gap: 2px;
    padding: 3px;
    border-radius: 9px;
    border: 1px solid var(--line-ink);
    background: rgba(0, 0, 0, 0.22);
  }
  :root[data-theme="light"] .seg-group {
    background: rgba(0, 0, 0, 0.045);
  }
  .seg-group.compact {
    padding: 2px;
    border-radius: 8px;
  }
  .seg-btn {
    flex: 1 1 auto;
    min-height: 24px;
    padding: 0 8px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--ink-secondary);
    font: 500 11px/1 var(--font-ui);
    white-space: nowrap;
    cursor: pointer;
    transition: background var(--dur-1) var(--ease-out), color var(--dur-1), box-shadow var(--dur-1);
  }
  .seg-group.compact .seg-btn {
    min-height: 21px;
    padding: 0 6px;
    font: 500 10.5px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
  }
  .seg-btn:hover { color: var(--ink-emphasis); background: var(--fill-soft); }
  .seg-btn[aria-pressed="true"],
  .seg-btn[aria-checked="true"] {
    background: var(--raised);
    color: var(--ink-emphasis);
    font-weight: 600;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.08);
  }
  :root[data-theme="light"] .seg-btn[aria-pressed="true"],
  :root[data-theme="light"] .seg-btn[aria-checked="true"] {
    background: #ffffff;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.12);
  }

  .toggle-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 26px;
    padding: 0 10px 0 8px;
    border: 1px solid var(--line-ink);
    border-radius: 999px;
    background: var(--fill-soft);
    color: var(--ink-desc);
    font: 500 11px/1 var(--font-ui);
    white-space: nowrap;
    cursor: pointer;
    transition: background var(--dur-1) var(--ease-out), color var(--dur-1), border-color var(--dur-1);
  }
  .toggle-pill.compact {
    height: 24px;
    padding: 0 8px 0 7px;
    font-size: 10.5px;
    gap: 5px;
  }
  .toggle-pill::before {
    content: "";
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: 999px;
    border: 1.5px solid var(--ink-tertiary);
    background: transparent;
    transition: background var(--dur-1), border-color var(--dur-1), box-shadow var(--dur-1);
  }
  .toggle-pill:hover { background: var(--fill-hover); color: var(--ink-emphasis); }
  .toggle-pill[aria-pressed="true"] {
    background: rgba(90, 172, 254, 0.15);
    border-color: rgba(90, 172, 254, 0.48);
    color: var(--ink-emphasis);
  }
  .toggle-pill[aria-pressed="true"]::before {
    border-color: var(--select-stroke);
    background: var(--select-stroke);
    box-shadow: 0 0 6px rgba(90, 172, 254, 0.65);
  }

  .action-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    height: 26px;
    padding: 0 10px;
    border: 1px solid var(--line-strong);
    border-radius: 7px;
    background: transparent;
    color: var(--ink-primary);
    font: 500 11px/1 var(--font-ui);
    white-space: nowrap;
    cursor: pointer;
    transition: background var(--dur-1) var(--ease-out), color var(--dur-1), border-color var(--dur-1), transform 100ms, box-shadow 180ms;
  }
  .action-btn.compact {
    height: 24px;
    padding: 0 8px;
    font-size: 10.5px;
    border-radius: 6px;
    border-color: var(--line-ink);
  }
  .action-btn.accent {
    border-color: rgba(90, 172, 254, 0.48);
    color: var(--select-stroke);
    background: rgba(90, 172, 254, 0.1);
  }
  .action-btn:hover { background: var(--fill-hover); color: var(--ink-emphasis); border-color: var(--line-strong); }
  .action-btn:active { transform: scale(0.95); }
  .action-btn[data-flash="true"] {
    border-color: var(--select-stroke);
    background: rgba(90, 172, 254, 0.22);
    color: var(--ink-emphasis);
    box-shadow: 0 0 0 2px rgba(90, 172, 254, 0.28);
  }

  .snap-row {
    display: flex;
    flex-wrap: wrap;
    gap: 3px;
    margin-top: -2px;
  }
  .snap-chip {
    height: 20px;
    padding: 0 6px;
    border: 1px solid var(--line-ink);
    border-radius: 5px;
    background: transparent;
    color: var(--ink-tertiary);
    font: 500 10px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
    cursor: pointer;
    transition: background var(--dur-1), color var(--dur-1), border-color var(--dur-1);
  }
  .snap-chip:hover { color: var(--ink-emphasis); background: var(--fill-hover); }
  .snap-chip[aria-pressed="true"] {
    color: var(--select-stroke);
    border-color: rgba(90, 172, 254, 0.45);
    background: rgba(90, 172, 254, 0.12);
  }

  .segment-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 25px;
    padding: 0 8px;
    border: 1px solid var(--line-ink);
    border-radius: 7px;
    background: var(--fill-soft);
    color: var(--ink-primary);
    font: 500 11px/1 var(--font-ui);
    cursor: pointer;
    transition: background var(--dur-1), border-color var(--dur-1), box-shadow 180ms;
  }
  .segment-btn:hover { background: var(--fill-hover); color: var(--ink-emphasis); }
  .segment-btn[aria-pressed="true"] {
    border-color: var(--select-stroke);
    background: rgba(90, 172, 254, 0.16);
    color: var(--ink-emphasis);
  }
  .segment-btn[data-flash="true"] {
    box-shadow: 0 0 0 2px rgba(90, 172, 254, 0.32);
  }
  .segment-mode {
    color: var(--select-stroke);
    font-size: 11px;
  }
  .segment-ms {
    color: var(--ink-tertiary);
    font: 400 9.5px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
  }

  .chip-btn {
    height: 26px;
    padding: 0 9px;
    border: 1px solid var(--line-ink);
    border-radius: 999px;
    background: transparent;
    color: var(--ink-desc);
    font: 500 11px/1 var(--font-ui);
    cursor: pointer;
    transition: background var(--dur-1) var(--ease-out), color var(--dur-1), border-color var(--dur-1);
  }
  .chip-btn:hover { background: var(--fill-hover); color: var(--ink-emphasis); }
  .chip-btn:active { transform: scale(0.95); }
  .chip-btn[aria-pressed="true"] {
    background: var(--action-bg);
    color: var(--action-ink);
    border-color: transparent;
  }
  .slider-row {
    display: grid;
    grid-template-columns: minmax(64px, auto) 1fr 44px;
    align-items: center;
    gap: 8px;
    font-size: 11px;
    color: var(--ink-desc);
  }
  .slider-row input[type="range"] {
    width: 100%;
    accent-color: var(--select-stroke);
    margin: 0;
  }
  .slider-val {
    text-align: right;
    font: 500 11px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
    color: var(--ink-primary);
  }
  .qa-stat-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 6px;
  }
  .qa-stat {
    padding: 6px 8px;
    border-radius: 8px;
    background: var(--fill-soft);
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .qa-stat-label { font-size: 10px; color: var(--ink-tertiary); }
  .qa-stat-value { font-size: 12px; font-weight: 600; color: var(--ink-emphasis); }
  .qa-stat-value[data-tone="ok"] { color: var(--ok-ink); }
  .qa-stat-value[data-tone="warn"] { color: var(--warn-ink); }
  .qa-stat-value[data-tone="fail"] { color: var(--danger-ink); }

  .qa-issue-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .qa-issue-bar-title {
    font-size: 11px;
    font-weight: 600;
    color: var(--ink-secondary);
  }
  .qa-prompt-copy-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 24px;
    padding: 0 9px;
    border: 1px solid rgba(90, 172, 254, 0.36);
    border-radius: 999px;
    background: rgba(90, 172, 254, 0.14);
    color: var(--ink-emphasis);
    font: 600 11px/1 var(--font-ui);
    cursor: pointer;
    white-space: nowrap;
    transition: background var(--dur-1), border-color var(--dur-1), color var(--dur-1);
  }
  .qa-prompt-copy-btn:hover {
    background: rgba(90, 172, 254, 0.24);
    border-color: rgba(90, 172, 254, 0.56);
  }
  .qa-prompt-copy-btn svg {
    width: 12px;
    height: 12px;
    flex: none;
  }
  .qa-issue {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 8px 9px;
    border-radius: 8px;
    font-size: 11px;
    line-height: 1.45;
    background: rgba(240, 117, 110, 0.1);
    color: var(--danger-ink);
  }
  .qa-issue[data-level="warn"] {
    background: rgba(227, 160, 59, 0.12);
    color: var(--warn-ink);
  }
  .qa-issue-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }
  .qa-issue-title {
    font-size: 11.5px;
    font-weight: 600;
    color: inherit;
  }
  .qa-issue-why {
    color: var(--ink-primary);
    font-size: 11px;
    line-height: 1.45;
  }
  .qa-issue-detail {
    color: inherit;
    opacity: 0.86;
    font-size: 10.5px;
    line-height: 1.4;
    word-break: break-word;
  }
  .qa-issue-copy-btn {
    flex: none;
    height: 20px;
    padding: 0 7px;
    border: 1px solid currentColor;
    border-radius: 999px;
    background: transparent;
    color: inherit;
    font: 500 10px/1 var(--font-ui);
    cursor: pointer;
    opacity: 0.85;
    transition: opacity var(--dur-1), background var(--dur-1);
  }
  .qa-issue-copy-btn:hover {
    opacity: 1;
    background: rgba(255, 255, 255, 0.08);
  }

  /* ── Studio Hierarchy Layer Tree (100+ Layer Ready) ───────────────────── */
  .layer-empty { padding: 18px 14px; color: var(--ink-tertiary); font-size: 12px; text-align: center; }
  .layer-pane {
    padding: 10px 12px 12px;
    display: flex;
    flex-direction: column;
    gap: 7px;
  }
  .layer-pane-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .layer-pane-title {
    font-size: 11px;
    font-weight: 600;
    color: var(--ink-secondary);
    letter-spacing: 0.02em;
  }
  .layer-pane-meta {
    font: 500 10.5px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
    color: var(--ink-tertiary);
  }
  .layer-toolbar {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-wrap: wrap;
  }
  .layer-tree-viewport {
    max-height: calc(100vh - 265px);
    overflow-y: auto;
    overflow-x: hidden;
    margin: 0 -4px;
    padding: 2px 4px;
    border-radius: 10px;
    border: 1px solid var(--line-ink);
    background: rgba(0, 0, 0, 0.16);
    scrollbar-width: thin;
    scrollbar-color: rgba(255, 255, 255, 0.18) transparent;
  }
  :root[data-theme="light"] .layer-tree-viewport {
    background: rgba(0, 0, 0, 0.024);
    scrollbar-color: rgba(0, 0, 0, 0.18) transparent;
  }
  .layer-tree-viewport[data-has-selection="true"] {
    max-height: min(296px, 38vh);
  }
  .layer-tree {
    display: flex;
    flex-direction: column;
    gap: 1px;
  }
  .layer-node {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    min-height: 26px;
    padding: 1px 4px 1px 5px;
    border-radius: 6px;
    font-size: 11.5px;
    color: var(--ink-primary);
    border: 1px solid transparent;
    transition: background var(--dur-1) var(--ease-out), border-color var(--dur-1);
    cursor: pointer;
  }
  .layer-node[data-kind="group"] { font-weight: 500; }
  .layer-node[data-kind="shape"] { color: var(--ink-desc); font-size: 11px; }
  .layer-node:hover { background: var(--fill-hover); color: var(--ink-emphasis); }
  .layer-node[data-branch="true"] {
    background: rgba(90, 172, 254, 0.05);
  }
  .layer-node[data-selected="true"] {
    background: rgba(90, 172, 254, 0.16);
    border-color: rgba(90, 172, 254, 0.45);
    color: var(--ink-emphasis);
  }
  .layer-node[data-dimmed="true"] .layer-left-cluster { opacity: 0.42; }
  .layer-node[data-drop="before"]::before,
  .layer-node[data-drop="after"]::after {
    content: "";
    position: absolute;
    left: 6px;
    right: 6px;
    height: 2px;
    border-radius: 2px;
    background: var(--select-stroke);
    pointer-events: none;
  }
  .layer-node[data-drop="before"]::before { top: -1px; }
  .layer-node[data-drop="after"]::after { bottom: -1px; }
  .layer-node[data-drop="inside"] {
    background: rgba(90, 172, 254, 0.24);
    border-color: var(--select-stroke);
  }
  .layer-root-drop {
    padding: 5px 8px;
    border: 1px dashed var(--select-stroke);
    border-radius: 8px;
    background: rgba(90, 172, 254, 0.08);
    color: var(--select-stroke);
    font-size: 10.5px;
    text-align: center;
    transition: border-color var(--dur-1), background var(--dur-1), color var(--dur-1);
  }
  .layer-root-drop[data-drop="inside"] {
    background: rgba(90, 172, 254, 0.2);
  }
  .layer-left-cluster {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 3px;
  }
  .layer-indent-rails {
    flex: none;
    display: inline-flex;
    align-self: stretch;
    align-items: stretch;
  }
  .layer-indent-guide {
    position: relative;
    width: 13px;
    min-height: 22px;
  }
  .layer-indent-guide::before {
    content: "";
    position: absolute;
    top: -2px;
    bottom: -2px;
    left: 6px;
    width: 1px;
    background: var(--line-ink);
  }
  .layer-node[data-branch="true"] .layer-indent-guide::before,
  .layer-node[data-selected="true"] .layer-indent-guide::before {
    background: rgba(90, 172, 254, 0.35);
  }
  .layer-type-icon {
    flex: none;
    display: grid;
    place-items: center;
    width: 15px;
    height: 15px;
    color: var(--ink-tertiary);
  }
  .layer-type-icon svg { width: 13px; height: 13px; }
  .layer-type-icon[data-kind="group"] { color: var(--select-stroke); }
  .layer-micro-tag {
    flex: none;
    padding: 1px 4px;
    border-radius: 4px;
    font-size: 9px;
    font-weight: 600;
    line-height: 1.25;
    background: var(--fill-selected);
    color: var(--ink-tertiary);
  }
  .layer-micro-tag[data-tone="pivot"] {
    background: rgba(245, 158, 11, 0.16);
    color: #fbbf24;
  }
  .layer-right-col {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 2px;
  }
  .layer-row-mini-ops {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 1px;
    opacity: 0;
    transition: opacity var(--dur-1);
  }
  .layer-node:hover .layer-row-mini-ops,
  .layer-node[data-selected="true"] .layer-row-mini-ops { opacity: 1; }
  .layer-mini-op {
    display: grid;
    place-items: center;
    width: 17px;
    height: 18px;
    padding: 0;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--ink-tertiary);
    font: 600 10px/1 var(--font-ui);
    cursor: pointer;
  }
  .layer-mini-op:hover { background: var(--fill-selected); color: var(--ink-emphasis); }

  /* ── Selected Layer Property Inspector Card ────────────────────────────── */
  .layer-props-card {
    margin-top: 6px;
    padding: 10px;
    border-radius: 12px;
    border: 1px solid var(--line-ink);
    background: var(--fill-soft);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .layer-props-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding-bottom: 6px;
    border-bottom: 1px solid var(--line-ink);
  }
  .layer-props-title {
    display: flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    font-size: 11.5px;
    font-weight: 600;
    color: var(--ink-emphasis);
  }
  .layer-props-title span:last-child {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .layer-props-actions {
    flex: none;
    display: flex;
    align-items: center;
    gap: 3px;
  }
  .layer-props-group {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .layer-props-label {
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.03em;
    color: var(--ink-tertiary);
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .layer-props-grid2 {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px;
  }
  .layer-props-grid3 {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 5px;
  }
  .layer-num-field {
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: 9.5px;
    color: var(--ink-tertiary);
  }
  .layer-num-field input,
  .layer-text-input,
  .layer-select {
    width: 100%;
    height: 26px;
    padding: 0 7px;
    border: 1px solid var(--line-ink);
    border-radius: 6px;
    background: var(--card);
    color: var(--ink-emphasis);
    font: 500 11px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
    outline: none;
  }
  .layer-text-input { font-family: inherit; }
  .layer-num-field input:focus,
  .layer-text-input:focus,
  .layer-select:focus {
    border-color: var(--select-stroke);
  }
  .layer-color-row {
    display: flex;
    align-items: center;
    gap: 5px;
  }
  .layer-color-swatch {
    flex: none;
    width: 26px;
    height: 26px;
    padding: 2px;
    border: 1px solid var(--line-ink);
    border-radius: 6px;
    background: var(--card);
    cursor: pointer;
  }
  .layer-zorder-row {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 4px;
  }
  .layer-mini-chip {
    height: 24px;
    padding: 0 6px;
    border: 1px solid var(--line-ink);
    border-radius: 6px;
    background: transparent;
    color: var(--ink-secondary);
    font: 500 10.5px/1 var(--font-ui);
    white-space: nowrap;
    cursor: pointer;
    transition: background var(--dur-1), color var(--dur-1), border-color var(--dur-1);
  }
  .layer-mini-chip:hover:not(:disabled) { background: var(--fill-hover); color: var(--ink-emphasis); }
  .layer-mini-chip:disabled { opacity: 0.35; cursor: default; }
  .layer-mini-chip[aria-pressed="true"] {
    background: var(--select-stroke);
    border-color: var(--select-stroke);
    color: #ffffff;
  }
  .layer-mini-chip.danger:hover:not(:disabled) {
    background: rgba(229, 72, 77, 0.16);
    border-color: rgba(229, 72, 77, 0.5);
    color: #fb7185;
  }
  .layer-caret {
    flex: none;
    display: grid;
    place-items: center;
    width: 16px;
    height: 18px;
    padding: 0;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--ink-tertiary);
    cursor: pointer;
    transition: transform var(--dur-1) var(--ease-out), color var(--dur-1), background var(--dur-1);
  }
  .layer-caret svg { width: 11px; height: 11px; transition: transform var(--dur-1) var(--ease-out); }
  .layer-caret:hover { background: var(--fill-selected); color: var(--ink-emphasis); }
  .layer-caret[aria-expanded="true"] svg { transform: rotate(90deg); }
  .layer-caret[aria-expanded="true"] { color: var(--ink-secondary); }
  .layer-caret-spacer { flex: none; width: 16px; height: 18px; }
  .layer-eye-btn {
    flex: none;
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    padding: 0;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--ink-secondary);
    cursor: pointer;
    transition: background var(--dur-1), color var(--dur-1), opacity var(--dur-1);
  }
  .layer-eye-btn svg { width: 13.5px; height: 13.5px; }
  .layer-eye-btn:hover { background: var(--fill-selected); color: var(--ink-emphasis); }
  .layer-eye-btn[aria-pressed="false"] {
    color: var(--warn-ink);
    background: rgba(227, 160, 59, 0.1);
    opacity: 0.92;
  }
  .layer-count-badge {
    flex: none;
    padding: 1px 5px;
    border-radius: 999px;
    background: var(--fill-selected);
    color: var(--ink-tertiary);
    font: 500 9px/1.3 ui-monospace, SFMono-Regular, Menlo, monospace;
  }
  .layer-search-input {
    height: 30px;
    padding: 0 10px;
    font-size: 11px;
  }
  .layer-node input[type="checkbox"] {
    margin: 0;
    accent-color: var(--select-stroke);
    cursor: pointer;
    flex: none;
  }
  .layer-node-text {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: baseline;
    gap: 5px;
    overflow: hidden;
    cursor: pointer;
  }
  .layer-node-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .layer-node-id {
    flex: none;
    color: var(--ink-tertiary);
    font: 400 10px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
  }
  .layer-solo-btn {
    flex: none;
    height: 20px;
    padding: 0 6px;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--ink-tertiary);
    font: 500 10px/1 var(--font-ui);
    cursor: pointer;
    opacity: 0;
    transition: opacity var(--dur-1), background var(--dur-1), color var(--dur-1);
  }
  .layer-node:hover .layer-solo-btn,
  .layer-solo-btn[aria-pressed="true"] { opacity: 1; }
  .layer-solo-btn:hover { background: var(--fill-selected); color: var(--ink-emphasis); }
  .layer-solo-btn[aria-pressed="true"] { background: var(--select-stroke); color: #ffffff; }

  .layer-row {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    height: 36px;
    padding: 0 10px;
    border: 0;
    border-radius: 10px;
    background: transparent;
    color: var(--ink-primary);
    font: 500 12px/1 var(--font-ui);
    text-align: left;
    cursor: pointer;
    transition: background var(--dur-1) var(--ease-out), color var(--dur-1) var(--ease-out);
  }
  .layer-row:hover { background: var(--fill-hover); color: var(--ink-emphasis); }
  .layer-row[data-selected="true"] { background: var(--fill-selected); color: var(--ink-emphasis); }
  .layer-row-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .layer-row-sub { flex: none; color: var(--ink-tertiary); font: 500 10px/1 ui-monospace, SFMono-Regular, Menlo, monospace; }

  /* ── Floating Glass Popovers (Import / Deliver) ────────────────────────── */
  .popover {
    position: absolute;
    bottom: 76px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 35;
    width: min(400px, calc(100vw - 32px));
    max-height: min(440px, calc(100vh - 140px));
    border-radius: 18px;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    animation: pop-up 180ms var(--ease-out) both;
  }
  .popover-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 12px 12px 10px 16px;
    border-bottom: 1px solid var(--line-ink);
  }
  .popover-head h2 { font-size: 13px; font-weight: 600; color: var(--ink-emphasis); }
  .popover-head-actions { display: flex; align-items: center; gap: 2px; }
  .popover-body { padding: 12px; display: flex; flex-direction: column; gap: 10px; overflow: auto; }
  .field-input {
    width: 100%;
    height: 34px;
    padding: 0 12px;
    border: 1px solid var(--line-ink);
    border-radius: 10px;
    background: var(--fill-soft);
    color: var(--ink-emphasis);
    font: 12px/1.4 var(--font-ui);
    transition: border-color var(--dur-1) var(--ease-out), background var(--dur-1);
  }
  .field-input::placeholder { color: var(--ink-tertiary); }
  .field-input:focus { outline: none; border-color: var(--line-strong); background: var(--fill-hover); }
  .project-svg-list { display: flex; flex-direction: column; gap: 2px; max-height: 224px; overflow: auto; margin-top: 6px; }
  .project-svg-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    width: 100%;
    min-height: 36px;
    padding: 6px 10px;
    border: 0;
    border-radius: 10px;
    background: transparent;
    color: var(--ink-primary);
    text-align: left;
    cursor: pointer;
    transition: background var(--dur-1) var(--ease-out);
  }
  .project-svg-item:hover { background: var(--fill-hover); }
  .project-svg-main { display: flex; flex-direction: column; min-width: 0; gap: 1px; }
  .project-svg-name { font-size: 12px; font-weight: 500; color: var(--ink-emphasis); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .project-svg-dir { font: 400 10px/1.2 ui-monospace, SFMono-Regular, Menlo, monospace; color: var(--ink-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .project-svg-size { flex: none; color: var(--ink-tertiary); font: 400 11px/1 ui-monospace, SFMono-Regular, Menlo, monospace; }
  .popover-footer { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-top: 4px; }
  .hint-text { color: var(--ink-secondary); font-size: 11px; }

  /* ── Inverted Floating Tooltip ─────────────────────────────────────────── */
  .canvas-tooltip {
    position: fixed;
    left: 0;
    top: 0;
    z-index: 90;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 28px;
    padding: 0 10px;
    border-radius: 999px;
    background: var(--action-bg);
    color: var(--action-ink);
    box-shadow: var(--chrome-shadow);
    font-size: 12px;
    font-weight: 500;
    white-space: nowrap;
    pointer-events: none;
    opacity: 0;
    transition: opacity 120ms var(--ease-out);
  }
  .canvas-tooltip[data-visible="true"] { opacity: 1; }
  .tooltip-key {
    padding: 1px 5px;
    border-radius: 4px;
    background: rgba(128, 128, 128, 0.2);
    font: 600 10px/1.2 ui-monospace, SFMono-Regular, Menlo, monospace;
  }

  /* ── Multi-SVG Composition / Assembly & Shortcuts UI ───────────────────── */
  .compose-size-row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }
  .compose-num-field {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 11px;
    color: var(--ink-secondary);
  }
  .compose-num-field .field-input { height: 30px; padding: 0 8px; }
  .compose-pick-row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 7px 10px;
    border-radius: 10px;
    cursor: pointer;
    transition: background var(--dur-1) var(--ease-out);
  }
  .compose-pick-row:hover { background: var(--fill-hover); }
  .compose-pick-row input[type="checkbox"] {
    margin: 0;
    accent-color: var(--select-stroke);
    cursor: pointer;
  }
  .assembly-part-list { display: flex; flex-direction: column; gap: 6px; }
  .assembly-part-card {
    padding: 7px 8px;
    border: 1px solid var(--line-ink);
    border-radius: 10px;
    background: var(--fill-soft);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .assembly-part-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }
  .assembly-part-name {
    font-size: 11px;
    font-weight: 600;
    color: var(--ink-emphasis);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .assembly-part-actions { display: flex; align-items: center; gap: 2px; flex: none; }
  .assembly-tiny-btn {
    height: 22px;
    min-width: 22px;
    padding: 0 5px;
    border: 1px solid var(--line-ink);
    border-radius: 6px;
    background: transparent;
    color: var(--ink-secondary);
    font: 500 10px/1 var(--font-ui);
    cursor: pointer;
    transition: background var(--dur-1), color var(--dur-1), transform var(--dur-1);
  }
  .assembly-tiny-btn:hover:not(:disabled) { background: var(--fill-hover); color: var(--ink-emphasis); }
  .assembly-tiny-btn:active:not(:disabled) { transform: scale(0.92); }
  .assembly-tiny-btn:disabled { opacity: 0.3; cursor: default; }
  .assembly-tiny-btn[aria-pressed="true"] {
    background: var(--action-bg);
    color: var(--action-ink);
    border-color: transparent;
  }
  .assembly-part-grid {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 4px;
  }
  .assembly-field {
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: 9px;
    color: var(--ink-tertiary);
  }
  .assembly-num-input {
    width: 100%;
    height: 24px;
    padding: 0 5px;
    border: 1px solid var(--line-ink);
    border-radius: 6px;
    background: var(--card);
    color: var(--ink-primary);
    font: 500 11px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
  }
  .assembly-num-input:focus { outline: none; border-color: var(--select-stroke); }
  .assembly-add-row {
    display: flex;
    gap: 6px;
    align-items: center;
  }
  .assembly-select {
    flex: 1;
    min-width: 0;
    height: 28px;
    padding: 0 8px;
    border: 1px solid var(--line-ink);
    border-radius: 8px;
    background: var(--card);
    color: var(--ink-primary);
    font: 11px/1 var(--font-ui);
  }

  .shortcuts-popover { width: min(360px, calc(100vw - 32px)); }
  .shortcuts-grid { gap: 6px; }
  .shortcut-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    font-size: 12px;
    color: var(--ink-primary);
  }
  .shortcut-row kbd {
    display: inline-block;
    min-width: 22px;
    padding: 2px 6px;
    border: 1px solid var(--line-strong);
    border-radius: 6px;
    background: var(--fill-soft);
    color: var(--ink-emphasis);
    font: 600 10px/1.2 ui-monospace, SFMono-Regular, Menlo, monospace;
    text-align: center;
  }

  /* ── Smart Alignment Guides, Marquee & Universal Canvas Items ──────────── */
  .guides-layer {
    position: absolute;
    left: 0;
    top: 0;
    width: 1px;
    height: 1px;
    overflow: visible;
    pointer-events: none;
    z-index: 45;
  }
  .guide-line {
    stroke: #ff4d8d;
    stroke-width: calc(1px / var(--canvas-zoom, 1));
    stroke-dasharray: calc(4px / var(--canvas-zoom, 1)) calc(3px / var(--canvas-zoom, 1));
  }
  .marquee-box {
    position: fixed;
    z-index: 40;
    border: 1.5px solid var(--select-stroke);
    background: rgba(90, 172, 254, 0.14);
    border-radius: 3px;
    pointer-events: none;
  }

  .canvas-item {
    position: absolute;
    z-index: 2000;
    cursor: default;
  }
  .canvas-item[data-item-type="frame"] { z-index: 10; }
  .artboard { z-index: 1000; }
  .canvas-item[data-dragging="true"], .artboard[data-dragging="true"] { z-index: 9000 !important; cursor: grabbing; }

  .multi-select-box {
    position: absolute;
    pointer-events: none;
    z-index: 4500;
    border: calc(1.5px / var(--canvas-zoom, 1)) solid var(--select-stroke);
    border-radius: calc(4px / var(--canvas-zoom, 1));
    box-shadow: 0 0 0 calc(1px / var(--canvas-zoom, 1)) var(--select-soft);
  }
  .multi-resize-handle {
    position: absolute;
    width: calc(10px / var(--canvas-zoom, 1));
    height: calc(10px / var(--canvas-zoom, 1));
    background: var(--surface-solid, #fff);
    border: calc(1.5px / var(--canvas-zoom, 1)) solid var(--select-stroke);
    border-radius: calc(2.5px / var(--canvas-zoom, 1));
    pointer-events: auto;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25);
  }
  .multi-resize-handle[data-corner="nw"] { left: calc(-5px / var(--canvas-zoom, 1)); top: calc(-5px / var(--canvas-zoom, 1)); cursor: nwse-resize; }
  .multi-resize-handle[data-corner="ne"] { right: calc(-5px / var(--canvas-zoom, 1)); top: calc(-5px / var(--canvas-zoom, 1)); cursor: nesw-resize; }
  .multi-resize-handle[data-corner="sw"] { left: calc(-5px / var(--canvas-zoom, 1)); bottom: calc(-5px / var(--canvas-zoom, 1)); cursor: nesw-resize; }
  .multi-resize-handle[data-corner="se"] { right: calc(-5px / var(--canvas-zoom, 1)); bottom: calc(-5px / var(--canvas-zoom, 1)); cursor: nwse-resize; }

  .canvas-item[data-selected="true"] > .item-box {
    box-shadow: 0 0 0 calc(1.5px / var(--canvas-zoom, 1)) var(--select-stroke);
  }
  .canvas-item:hover:not([data-selected="true"]) > .item-box {
    box-shadow: 0 0 0 calc(1px / var(--canvas-zoom, 1)) var(--select-soft);
  }

  .item-frame-box {
    width: 100%;
    height: 100%;
    border-radius: calc(12px / var(--canvas-zoom, 1));
    border: calc(1.5px / var(--canvas-zoom, 1)) dashed var(--item-accent, rgba(160, 170, 190, 0.45));
    background: var(--item-bg, rgba(120, 140, 180, 0.06));
    position: relative;
  }
  .item-frame-head {
    position: absolute;
    left: 0;
    bottom: calc(100% + calc(6px / var(--canvas-zoom, 1)));
    transform: scale(calc(1 / var(--canvas-zoom, 1)));
    transform-origin: bottom left;
    box-sizing: border-box;
    max-width: calc(100% * var(--canvas-zoom, 1));
    overflow: hidden;
    height: 24px;
    padding: 0 10px;
    border-radius: 999px;
    background: var(--item-accent, #5aacfe);
    color: #111318;
    font: 600 12px/24px var(--font-ui);
    white-space: nowrap;
    cursor: grab;
  }
  .item-frame-head > span {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .item-frame-input {
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    width: 110px;
    max-width: 100%;
    outline: none;
  }

  .item-text-box {
    position: relative;
    width: 100%;
    height: 100%;
    padding: 4px 8px;
    border-radius: calc(5px / var(--canvas-zoom, 1));
    color: var(--item-color, var(--ink-emphasis));
    font-weight: 600;
    line-height: 1.38;
  }
  .item-text-display {
    width: 100%;
    height: 100%;
    white-space: pre-wrap;
    word-break: break-word;
  }
  .item-text-display[data-empty="true"] { opacity: 0.45; font-weight: 500; }
  .item-text-editor {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    padding: 4px 8px;
    border: 0;
    border-radius: inherit;
    resize: none;
    background: rgba(90, 172, 254, 0.12);
    color: inherit;
    font: inherit;
    line-height: inherit;
    outline: none;
    user-select: text;
    overflow: hidden;
  }

  .item-note-box {
    position: relative;
    width: 100%;
    height: 100%;
    border-radius: 12px;
    background:
      linear-gradient(160deg, color-mix(in srgb, var(--item-color, #fef08a) 16%, #1f222c) 0%, #181b23 100%);
    border: 1px solid color-mix(in srgb, var(--item-color, #fef08a) 34%, rgba(255, 255, 255, 0.1));
    color: #eef2f7;
    box-shadow:
      0 14px 32px -10px rgba(0, 0, 0, 0.5),
      inset 0 1px 0 rgba(255, 255, 255, 0.08);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  :root[data-theme="light"] .item-note-box {
    background:
      linear-gradient(160deg, color-mix(in srgb, var(--item-color, #fef3c7) 75%, #ffffff) 0%, #fffdf5 100%);
    border: 1px solid color-mix(in srgb, var(--item-color, #f59e0b) 35%, rgba(15, 23, 42, 0.12));
    color: #1f2937;
    box-shadow:
      0 12px 26px -10px rgba(15, 23, 42, 0.16),
      inset 0 1px 0 rgba(255, 255, 255, 0.85);
  }
  .item-note-bar {
    height: 26px;
    padding: 0 12px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    background: color-mix(in srgb, var(--item-color, #fef08a) 14%, rgba(255, 255, 255, 0.03));
    border-bottom: 1px solid rgba(255, 255, 255, 0.07);
    font-size: 10.5px;
    font-weight: 600;
    letter-spacing: 0.02em;
    color: color-mix(in srgb, var(--item-color, #fef08a) 72%, #e2e8f0);
    cursor: grab;
    flex: none;
  }
  :root[data-theme="light"] .item-note-bar {
    background: rgba(15, 23, 42, 0.04);
    border-bottom-color: rgba(15, 23, 42, 0.08);
    color: rgba(31, 41, 55, 0.68);
  }
  .item-note-editor {
    flex: 1;
    width: 100%;
    min-height: 0;
    padding: 10px 14px 12px;
    border: 0;
    resize: none;
    background: transparent;
    color: inherit;
    font: 500 12.5px/1.62 var(--font-ui);
    outline: none;
    user-select: text;
    scrollbar-width: thin;
    scrollbar-color: rgba(255, 255, 255, 0.22) transparent;
  }
  .item-note-editor::-webkit-scrollbar { width: 5px; height: 5px; }
  .item-note-editor::-webkit-scrollbar-track { background: transparent; }
  .item-note-editor::-webkit-scrollbar-thumb {
    background: rgba(255, 255, 255, 0.2);
    border-radius: 999px;
  }
  .item-note-editor::-webkit-scrollbar-thumb:hover { background: rgba(255, 255, 255, 0.34); }
  .item-note-editor::placeholder { color: rgba(226, 232, 240, 0.42); }
  :root[data-theme="light"] .item-note-editor {
    scrollbar-color: rgba(15, 23, 42, 0.22) transparent;
  }
  :root[data-theme="light"] .item-note-editor::-webkit-scrollbar-thumb { background: rgba(15, 23, 42, 0.2); }
  :root[data-theme="light"] .item-note-editor::placeholder { color: rgba(31, 41, 55, 0.42); }

  .item-vector-box {
    width: 100%;
    height: 100%;
    border-radius: calc(4px / var(--canvas-zoom, 1));
    overflow: visible;
  }
  .item-vector-box svg {
    width: 100%;
    height: 100%;
    overflow: visible;
    display: block;
  }
  .canvas-item[data-item-type="rectangle"] { pointer-events: none; }
  .item-rectangle-box {
    width: 100%;
    height: 100%;
    border: var(--rectangle-stroke-width) solid var(--item-color);
  }
  .canvas:not([data-assembly-edit="true"]) .item-rectangle-box::after {
    --edge-hit-size: min(25%, max(var(--rectangle-stroke-width), calc(6px / var(--canvas-zoom, 1))));
    content: "";
    position: absolute;
    inset: 0;
    pointer-events: auto;
    clip-path: polygon(evenodd,
      0 0, 100% 0, 100% 100%, 0 100%, 0 0,
      var(--edge-hit-size) var(--edge-hit-size),
      calc(100% - var(--edge-hit-size)) var(--edge-hit-size),
      calc(100% - var(--edge-hit-size)) calc(100% - var(--edge-hit-size)),
      var(--edge-hit-size) calc(100% - var(--edge-hit-size)),
      var(--edge-hit-size) var(--edge-hit-size)
    );
  }
  .canvas:not([data-assembly-edit="true"]) .canvas-item[data-item-type="rectangle"] > .resize-handle {
    pointer-events: auto;
  }

  .item-stamp-box {
    width: 100%;
    height: 100%;
    display: grid;
    place-items: center;
    background: transparent;
    filter: drop-shadow(0 6px 14px rgba(0, 0, 0, 0.35));
  }
  .item-stamp-box svg {
    width: 100%;
    height: 100%;
    display: block;
    overflow: visible;
  }
  .stamp-chip-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 30px;
    padding: 0 10px 0 6px;
    border: 1px solid var(--line-ink);
    border-radius: 999px;
    background: transparent;
    color: var(--ink-primary);
    font: 500 11px/1 var(--font-ui);
    cursor: pointer;
    transition: background var(--dur-1), border-color var(--dur-1), transform var(--dur-1);
  }
  .stamp-chip-btn:hover { background: var(--fill-hover); }
  .stamp-chip-btn:active { transform: scale(0.95); }
  .stamp-chip-btn[aria-pressed="true"] {
    background: var(--fill-selected);
    border-color: var(--select-stroke);
    color: var(--ink-emphasis);
  }
  .stamp-chip-btn svg { width: 20px; height: 20px; flex: none; }

  /* ── Direct On-Canvas Assembly Part Editor & Compose Preview ───────────── */
  .assembly-edit-banner {
    position: absolute;
    top: 16px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 36;
    display: flex;
    align-items: center;
    gap: 12px;
    height: 40px;
    padding: 4px 6px 4px 16px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 500;
    color: var(--ink-emphasis);
    animation: pop-up 160ms var(--ease-out) both;
  }
  .assembly-edit-layer {
    position: absolute;
    inset: 4%;
    z-index: 8;
    pointer-events: auto;
  }
  .assembly-part-box {
    position: absolute;
    border: calc(1.5px / var(--canvas-zoom, 1)) dashed rgba(183, 148, 255, 0.72);
    border-radius: calc(4px / var(--canvas-zoom, 1));
    cursor: grab;
    transition: border-color var(--dur-1), background var(--dur-1);
  }
  .assembly-part-box:hover {
    border-color: #b794ff;
    background: rgba(183, 148, 255, 0.08);
  }
  .assembly-part-box[data-active="true"] {
    border-style: solid;
    border-color: var(--select-stroke);
    background: rgba(90, 172, 254, 0.08);
    z-index: 4;
  }
  .assembly-part-box[data-active="true"] .resize-handle { display: block; }
  .assembly-part-tag {
    position: absolute;
    left: 0;
    bottom: calc(100% + calc(4px / var(--canvas-zoom, 1)));
    transform: scale(calc(1 / var(--canvas-zoom, 1)));
    transform-origin: bottom left;
    padding: 2px 7px;
    border-radius: 999px;
    background: var(--select-stroke);
    color: #ffffff;
    font: 600 10px/1.2 var(--font-ui);
    white-space: nowrap;
    pointer-events: none;
    display: none;
  }
  .assembly-part-box[data-active="true"] .assembly-part-tag,
  .assembly-part-box:hover .assembly-part-tag { display: block; }

  .compose-popover { width: min(440px, calc(100vw - 32px)); max-height: min(580px, calc(100vh - 120px)); }
  .compose-preview-stage {
    height: 156px;
    border-radius: 12px;
    border: 1px solid var(--line-ink);
    background-color: var(--checker-a);
    background-image:
      linear-gradient(45deg, var(--checker-b) 25%, transparent 25%),
      linear-gradient(-45deg, var(--checker-b) 25%, transparent 25%),
      linear-gradient(45deg, transparent 75%, var(--checker-b) 75%),
      linear-gradient(-45deg, transparent 75%, var(--checker-b) 75%);
    background-size: 14px 14px;
    background-position: 0 0, 0 7px, 7px -7px, -7px 0;
    display: grid;
    place-items: center;
    overflow: hidden;
    padding: 8px;
  }
  .compose-preview-canvas {
    position: relative;
    height: 100%;
    aspect-ratio: 1 / 1;
    max-width: 100%;
    border: 1px dashed var(--line-strong);
    border-radius: 6px;
    overflow: hidden;
  }
  .compose-preview-canvas img {
    position: absolute;
    object-fit: contain;
    pointer-events: none;
  }
  .compose-thumb {
    flex: none;
    width: 34px;
    height: 34px;
    border-radius: 8px;
    border: 1px solid var(--line-ink);
    background: var(--checker-a);
    object-fit: contain;
    padding: 3px;
  }

  .selection-bar-dynamic, .selection-bar-single {
    display: flex;
    align-items: center;
    gap: 2px;
  }
  .swatch-dot {
    width: 18px;
    height: 18px;
    padding: 0;
    border: 1.5px solid rgba(255, 255, 255, 0.25);
    border-radius: 999px;
    cursor: pointer;
    transition: transform var(--dur-1) var(--ease-spring), border-color var(--dur-1);
  }
  .swatch-dot:hover { transform: scale(1.16); }
  .swatch-dot[aria-pressed="true"] {
    border-color: var(--ink-emphasis);
    box-shadow: 0 0 0 2px var(--select-stroke);
  }

  .tool-options-bar {
    position: absolute;
    bottom: 78px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 26;
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 40px;
    width: max-content;
    max-width: calc(100% - 24px);
    flex-wrap: wrap;
    justify-content: center;
    padding: 4px 10px;
    border-radius: 999px;
    animation: pop-up 150ms var(--ease-out) both;
  }
  .arrow-style-options {
    display: inline-flex;
    gap: 2px;
  }
  .arrow-style-options .chip-btn {
    min-width: 24px;
    padding-inline: 4px;
    font-size: 15px;
  }
  .canvas[data-tools-dock="top"] .tool-options-bar { bottom: auto; top: 74px; }
  .canvas[data-tools-dock="left"] .tool-options-bar { bottom: 18px; }
  .canvas[data-tools-dock="right"] .tool-options-bar { bottom: 18px; }

  /* ── Reference Image Item, Canvas Group Frame & Inline Rename ──────────── */
  .item-image-box {
    width: 100%;
    height: 100%;
    border-radius: calc(4px / var(--canvas-zoom, 1));
    overflow: hidden;
    background: transparent;
  }
  .item-image-el {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
    pointer-events: none;
    user-select: none;
  }
  .canvas-title-input {
    width: 150px;
    height: 24px;
    padding: 0 7px;
    border: 1px solid var(--select-stroke);
    border-radius: 7px;
    background: var(--card);
    color: var(--ink-emphasis);
    font: 600 12px/1 var(--font-ui);
    outline: none;
  }
  .menu-item-row {
    display: flex;
    align-items: center;
    gap: 4px;
    width: 100%;
  }
  .menu-item-row .menu-item { flex: 1; min-width: 0; }
  .menu-item-rename {
    flex: none;
    width: 26px;
    height: 26px;
    padding: 0;
    border: 0;
    border-radius: 7px;
    background: transparent;
    color: var(--ink-tertiary);
    display: grid;
    place-items: center;
    cursor: pointer;
    opacity: 0.6;
    transition: opacity var(--dur-1), background var(--dur-1), color var(--dur-1);
  }
  .menu-item-row:hover .menu-item-rename { opacity: 1; }
  .menu-item-rename:hover { background: var(--fill-hover); color: var(--ink-emphasis); }
  .menu-item-rename svg { width: 13px; height: 13px; }

  .group-outline-box {
    position: absolute;
    pointer-events: none;
    border: calc(1.2px / var(--canvas-zoom, 1)) dashed var(--select-stroke);
    border-radius: calc(8px / var(--canvas-zoom, 1));
    z-index: 15;
  }
  .group-outline-tag {
    position: absolute;
    left: 0;
    bottom: calc(100% + calc(4px / var(--canvas-zoom, 1)));
    transform: scale(calc(1 / var(--canvas-zoom, 1)));
    transform-origin: bottom left;
    display: block;
    box-sizing: border-box;
    max-width: calc(100% * var(--canvas-zoom, 1));
    overflow: hidden;
    text-overflow: ellipsis;
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--select-stroke);
    color: #ffffff;
    font: 600 10px/1.2 var(--font-ui);
    white-space: nowrap;
  }

  /* ── Assembly Part Groups & Layer Micro-Bar ────────────────────────────── */
  .ps-layer-bar {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 5px 7px;
    border-radius: 8px;
    background: var(--fill-soft);
    border: 1px solid var(--line-ink);
    font-size: 10px;
    color: var(--ink-secondary);
  }
  .ps-blend-select {
    height: 22px;
    padding: 0 5px;
    border: 1px solid var(--line-ink);
    border-radius: 6px;
    background: var(--card);
    color: var(--ink-primary);
    font: 500 10px/1 var(--font-ui);
    max-width: 76px;
  }
  .ps-opacity-wrap {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 5px;
  }
  .ps-opacity-wrap input[type="range"] {
    flex: 1;
    min-width: 44px;
    margin: 0;
    accent-color: var(--select-stroke);
  }
  .ps-opacity-val {
    flex: none;
    width: 30px;
    text-align: right;
    font: 500 10px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
    color: var(--ink-emphasis);
  }
  .part-group-row {
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 4px 6px;
    border-radius: 8px;
    background: rgba(90, 172, 254, 0.08);
    border: 1px solid transparent;
    cursor: pointer;
    transition: background var(--dur-1), border-color var(--dur-1);
  }
  .part-group-row:hover { background: rgba(90, 172, 254, 0.14); }
  .part-group-row[data-active="true"] { border-color: var(--select-stroke); background: rgba(90, 172, 254, 0.18); }
  .part-group-row[data-drop-target="true"],
  .part-flat-row[data-drop-target="true"],
  .part-root-dropzone[data-drop-target="true"] {
    border-color: var(--select-stroke);
    background: rgba(90, 172, 254, 0.22);
  }
  .part-group-icon {
    flex: none;
    width: 15px;
    height: 15px;
    color: var(--select-stroke);
    display: grid;
    place-items: center;
  }
  .part-group-icon svg { width: 14px; height: 14px; }
  .part-flat-row[data-in-group="true"] {
    margin-left: 16px;
    border-left: 1.5px solid var(--line-strong);
    border-top-left-radius: 3px;
    border-bottom-left-radius: 3px;
  }
  .part-flat-row[data-checked="true"] {
    background: rgba(90, 172, 254, 0.16);
  }
  .part-flat-row[data-locked="true"] .part-flat-name {
    opacity: 0.6;
  }
  .part-name-input {
    flex: 1;
    min-width: 0;
    height: 22px;
    padding: 0 5px;
    border: 1px solid var(--select-stroke);
    border-radius: 5px;
    background: var(--card);
    color: var(--ink-emphasis);
    font: 500 11px/1 var(--font-ui);
    outline: none;
  }
  .part-root-dropzone {
    height: 18px;
    border: 1px dashed transparent;
    border-radius: 6px;
    font: 500 10px/18px var(--font-ui);
    text-align: center;
    color: var(--ink-tertiary);
    transition: border-color var(--dur-1), background var(--dur-1);
  }
  .assembly-part-box[data-locked="true"] {
    pointer-events: none;
    border-style: dotted;
    opacity: 0.45;
  }
  .assembly-part-box[data-is-group="true"] {
    border-color: #c084fc;
    border-style: dashed;
    background: rgba(192, 132, 252, 0.08);
    z-index: 5;
  }
  .assembly-part-box[data-is-group="true"] .assembly-part-tag {
    background: #a855f7;
  }
  .artboard-group-header {
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 5px 8px;
    border-radius: 8px;
    background: var(--fill-soft);
    color: var(--ink-emphasis);
    font: 600 11px/1.2 var(--font-ui);
    cursor: pointer;
  }
  .artboard-group-header:hover { background: var(--fill-hover); }
  .artboard-group-child { margin-left: 14px; }

  /* ── Canvas Menu & Context Menu ───────── */
  .menu-item-actions {
    display: flex;
    align-items: center;
    gap: 2px;
    flex: none;
  }
  .menu-item-icon-btn {
    width: 24px;
    height: 24px;
    padding: 0;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--ink-tertiary);
    display: grid;
    place-items: center;
    cursor: pointer;
    opacity: 0.65;
    transition: opacity var(--dur-1), background var(--dur-1), color var(--dur-1);
  }
  .menu-item-row:hover .menu-item-icon-btn { opacity: 1; }
  .menu-item-icon-btn:hover { background: var(--fill-hover); color: var(--ink-emphasis); }
  .menu-item-icon-btn[data-danger="true"]:hover { color: var(--danger-ink); }
  .menu-item-icon-btn svg { width: 13px; height: 13px; }
  .menu-inline-input {
    width: 100%;
    height: 26px;
    padding: 0 8px;
    border: 1px solid var(--select-stroke);
    border-radius: 7px;
    background: var(--card);
    color: var(--ink-emphasis);
    font: 600 12px/1 var(--font-ui);
    outline: none;
  }

  .context-menu {
    position: fixed;
    z-index: 85;
    min-width: 196px;
    padding: 5px;
    border-radius: 13px;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }
  .context-menu[hidden] { display: none; }
  .ctx-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    height: 30px;
    padding: 0 10px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: var(--ink-primary);
    font: 500 12px/1 var(--font-ui);
    text-align: left;
    cursor: pointer;
  }
  .ctx-item:hover { background: var(--fill-hover); color: var(--ink-emphasis); }
  .ctx-item[data-danger="true"] { color: var(--danger-ink); }
  .ctx-item[data-danger="true"]:hover { background: rgba(240, 117, 110, 0.14); }
  .ctx-kbd {
    color: var(--ink-tertiary);
    font: 500 10px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
  }
  .ctx-sep {
    height: 1px;
    margin: 3px 6px;
    background: var(--line-ink);
  }

  .doc-tabs {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 3px;
    padding: 8px 12px;
    border-bottom: 1px solid var(--line-ink);
  }
  .doc-tab {
    height: 26px;
    padding: 0 4px;
    border: 0;
    border-radius: 7px;
    background: transparent;
    color: var(--ink-secondary);
    font: 600 11px/1 var(--font-ui);
    cursor: pointer;
  }
  .doc-tab[aria-selected="true"] {
    background: var(--action-bg);
    color: var(--action-ink);
  }
  .modal-backdrop {
    position: fixed;
    inset: 0;
    z-index: 95;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 20px;
    background: rgba(6, 8, 14, 0.74);
    backdrop-filter: blur(8px);
  }
  .modal-backdrop[hidden] { display: none; }
  .modal-card {
    position: relative;
    display: flex;
    flex-direction: column;
    border-radius: 16px;
    overflow: hidden;
    background: #171a23;
    color: #eef2f7;
    border: 1px solid rgba(255, 255, 255, 0.14);
    box-shadow:
      0 28px 68px rgba(0, 0, 0, 0.62),
      0 2px 8px rgba(0, 0, 0, 0.34);
  }
  .modal-card .popover-head {
    background: #1d212d;
    border-bottom: 1px solid rgba(255, 255, 255, 0.09);
  }
  .modal-card .popover-head h2 {
    color: #f8fafc;
    font-size: 14px;
    font-weight: 600;
  }
  .modal-card .mini-icon-btn {
    color: #cbd5e1;
  }
  .modal-card .mini-icon-btn:hover {
    background: rgba(255, 255, 255, 0.1);
    color: #ffffff;
  }
  :root[data-theme="light"] .modal-card {
    background: #ffffff;
    color: #0f172a;
    border: 1px solid rgba(15, 23, 42, 0.14);
    box-shadow: 0 24px 60px rgba(15, 23, 42, 0.24);
  }
  :root[data-theme="light"] .modal-card .popover-head {
    background: #f8fafc;
    border-bottom-color: rgba(15, 23, 42, 0.08);
  }
  :root[data-theme="light"] .modal-card .popover-head h2 { color: #0f172a; }
  :root[data-theme="light"] .modal-card .mini-icon-btn { color: #475569; }
  :root[data-theme="light"] .modal-card .mini-icon-btn:hover {
    background: rgba(15, 23, 42, 0.07);
    color: #0f172a;
  }

  .confirm-popover {
    width: min(420px, calc(100vw - 32px));
  }
  .confirm-message {
    margin: 0;
    color: inherit;
    font-size: 13px;
    line-height: 1.62;
  }
  .confirm-footer {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    flex: none;
  }
  .pill-btn.danger {
    background: #e5484d;
    border-color: #e5484d;
    color: #ffffff;
  }
  .pill-btn.danger:hover {
    background: #f2555a;
    border-color: #f2555a;
  }
  .spec-doc-popover {
    width: min(740px, calc(100vw - 32px));
    max-height: min(86vh, 680px);
  }
  .spec-doc-tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding: 4px 0 2px;
  }
  .spec-doc-tabs .doc-tab {
    flex: none;
    max-width: 100%;
    min-height: 28px;
    height: auto;
    padding: 4px 11px;
    white-space: normal;
    overflow-wrap: anywhere;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.07);
    color: #cbd5e1;
    border: 1px solid rgba(255, 255, 255, 0.09);
  }
  .spec-doc-tabs .doc-tab:hover {
    background: rgba(255, 255, 255, 0.13);
    color: #ffffff;
  }
  .spec-doc-tabs .doc-tab[aria-selected="true"] {
    background: #f8fafc;
    color: #0f172a;
    border-color: transparent;
  }
  :root[data-theme="light"] .spec-doc-tabs .doc-tab {
    background: #f1f5f9;
    color: #334155;
    border-color: rgba(15, 23, 42, 0.08);
  }
  :root[data-theme="light"] .spec-doc-tabs .doc-tab[aria-selected="true"] {
    background: #0f172a;
    color: #ffffff;
  }
  .spec-doc-desc {
    margin: 0;
    color: #b4c0d3;
    font-size: 12px;
    line-height: 1.58;
  }
  .spec-doc-path {
    color: #94a3b8;
    font: 500 11px/1.3 ui-monospace, SFMono-Regular, Menlo, monospace;
  }
  :root[data-theme="light"] .spec-doc-desc { color: #475569; }
  :root[data-theme="light"] .spec-doc-path { color: #64748b; }
  .spec-doc-code {
    width: 100%;
    height: 330px;
    padding: 12px 14px;
    border: 1px solid rgba(255, 255, 255, 0.1);
    border-radius: 10px;
    background: #0d1017;
    color: #e2e8f0;
    font: 500 12px/1.6 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    resize: vertical;
    outline: none;
    scrollbar-width: thin;
    scrollbar-color: rgba(255, 255, 255, 0.24) transparent;
  }
  :root[data-theme="light"] .spec-doc-code {
    background: #f8fafc;
    color: #0f172a;
    border-color: rgba(15, 23, 42, 0.14);
    scrollbar-color: rgba(15, 23, 42, 0.24) transparent;
  }
  .spec-doc-reader {
    height: min(52vh, 530px);
    padding: 18px clamp(14px, 3vw, 28px);
    overflow: auto;
    resize: none;
    overscroll-behavior: contain;
    font-family: inherit;
    font-weight: 500;
    font-size: 13px;
    line-height: 1.75;
    overflow-wrap: anywhere;
  }
  .spec-doc-reader h1 { margin: 0 0 1em; font-size: 21px; line-height: 1.35; }
  .spec-doc-reader h2 { margin: 1.5em 0 .5em; font-size: 16px; }
  .spec-doc-reader p, .spec-doc-reader ul, .spec-doc-reader ol { margin: .65em 0; }
  .spec-doc-reader ul, .spec-doc-reader ol { padding-inline-start: 1.5em; }
  .spec-doc-reader li + li { margin-top: .35em; }
  .spec-doc-reader code { background: color-mix(in srgb, currentColor 8%, transparent); border-radius: 4px; padding: .1em .3em; }
  .spec-doc-reader pre { overflow: auto; padding: 12px; background: color-mix(in srgb, currentColor 6%, transparent); border-radius: 8px; }
  .spec-doc-reader pre code { padding: 0; background: none; }
  .spec-doc-reader .doc-table { overflow: auto; }
  .spec-doc-reader table { border-collapse: collapse; }
  .spec-doc-reader th, .spec-doc-reader td { border: 1px solid color-mix(in srgb, currentColor 20%, transparent); padding: .4em .7em; text-align: left; }
  .spec-doc-code::-webkit-scrollbar,
  .stage-modal-inspector::-webkit-scrollbar,
  .inspector-body::-webkit-scrollbar,
  .popover-body::-webkit-scrollbar {
    width: 6px;
    height: 6px;
  }
  .spec-doc-code::-webkit-scrollbar-track,
  .stage-modal-inspector::-webkit-scrollbar-track,
  .inspector-body::-webkit-scrollbar-track,
  .popover-body::-webkit-scrollbar-track {
    background: transparent;
  }
  .spec-doc-code::-webkit-scrollbar-thumb,
  .stage-modal-inspector::-webkit-scrollbar-thumb,
  .inspector-body::-webkit-scrollbar-thumb,
  .popover-body::-webkit-scrollbar-thumb {
    background: rgba(148, 163, 184, 0.34);
    border-radius: 999px;
  }
  .spec-doc-code::-webkit-scrollbar-thumb:hover,
  .stage-modal-inspector::-webkit-scrollbar-thumb:hover,
  .inspector-body::-webkit-scrollbar-thumb:hover,
  .popover-body::-webkit-scrollbar-thumb:hover {
    background: rgba(148, 163, 184, 0.56);
  }

  .switch-track {
    position: relative;
    display: inline-flex;
    align-items: center;
    width: 24px;
    height: 14px;
    border-radius: 999px;
    background: #334155;
    border: 1px solid rgba(255, 255, 255, 0.12);
    flex: none;
    transition: background 140ms ease, border-color 140ms ease;
  }
  .switch-thumb {
    position: absolute;
    left: 2px;
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: #94a3b8;
    transition: transform 140ms ease, background 140ms ease;
  }
  [aria-pressed="true"] > .switch-track,
  .inspector-switch-btn[aria-checked="true"] .switch-track {
    background: #10b981;
    border-color: #34d399;
  }
  [aria-pressed="true"] > .switch-track > .switch-thumb,
  .inspector-switch-btn[aria-checked="true"] .switch-thumb {
    transform: translateX(10px);
    background: #ffffff;
  }
  .inspector-switch-list {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }
  .inspector-switch-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    width: 100%;
    min-height: 30px;
    padding: 4px 8px;
    border: 1px solid var(--line-ink);
    border-radius: 8px;
    background: var(--fill-soft);
    color: var(--ink-primary);
    font: 500 11.5px/1.2 var(--font-ui);
    cursor: pointer;
    text-align: left;
    transition: background var(--dur-1), border-color var(--dur-1);
  }
  .inspector-switch-row:hover {
    background: var(--fill-hover);
  }
  .inspector-switch-row[aria-checked="true"] {
    border-color: rgba(52, 211, 153, 0.42);
    background: rgba(16, 185, 129, 0.1);
  }
  .inspector-switch-row .switch-track {
    width: 28px;
    height: 16px;
  }
  .inspector-switch-row .switch-thumb {
    width: 11px;
    height: 11px;
  }
  .inspector-switch-row[aria-checked="true"] .switch-thumb {
    transform: translateX(12px);
  }
  .qa-sub-label {
    font-size: 10.5px;
    font-weight: 600;
    letter-spacing: 0.03em;
    color: var(--ink-tertiary, #64748b);
    margin: 4px 0 -2px;
  }
  /* ── Custom Sleek Dropdown (replaces native browser <select> popups) ── */
  .custom-select-native {
    position: absolute !important;
    opacity: 0 !important;
    pointer-events: none !important;
    width: 1px !important;
    height: 1px !important;
    margin: 0 !important;
    padding: 0 !important;
    border: 0 !important;
    overflow: hidden !important;
    clip-path: inset(50%) !important;
  }
  .custom-select-trigger {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    min-width: 110px;
    max-width: 100%;
    height: 28px;
    padding: 0 9px 0 10px;
    border: 1px solid var(--line-ink, rgba(255, 255, 255, 0.14));
    border-radius: 8px;
    background: var(--card, #0f131d);
    color: var(--ink-emphasis, #f1f5f9);
    font: 500 11.5px/1 var(--font-ui);
    cursor: pointer;
    text-align: left;
    transition: border-color var(--dur-1), background var(--dur-1), box-shadow var(--dur-1);
  }
  .custom-select-trigger.is-compact {
    height: 26px;
    max-width: 186px;
    background: #0f131d;
    border-color: rgba(255, 255, 255, 0.16);
    color: #f1f5f9;
  }
  .custom-select-trigger.is-block {
    flex: 1;
    min-width: 0;
    width: 100%;
  }
  .custom-select-trigger:hover:not(:disabled) {
    border-color: rgba(96, 165, 250, 0.55);
    background: var(--fill-hover, rgba(255, 255, 255, 0.08));
  }
  .custom-select-trigger[aria-expanded="true"] {
    border-color: #34d399;
    box-shadow: 0 0 0 2px rgba(52, 211, 153, 0.22);
  }
  .custom-select-trigger:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .custom-select-label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .custom-select-chevron {
    flex: none;
    width: 12px;
    height: 12px;
    opacity: 0.7;
    transition: transform 140ms ease;
  }
  .custom-select-trigger[aria-expanded="true"] .custom-select-chevron {
    transform: rotate(180deg);
    opacity: 1;
  }
  .custom-select-popover {
    position: fixed;
    z-index: 9999;
    min-width: 188px;
    max-width: min(320px, calc(100vw - 24px));
    max-height: min(320px, calc(100vh - 32px));
    overflow-y: auto;
    padding: 5px;
    border-radius: 11px;
    background: rgba(18, 22, 33, 0.96);
    color: #e2e8f0;
    border: 1px solid rgba(255, 255, 255, 0.14);
    box-shadow: 0 18px 42px rgba(0, 0, 0, 0.56), 0 2px 8px rgba(0, 0, 0, 0.3);
    backdrop-filter: blur(14px);
    scrollbar-width: thin;
    scrollbar-color: rgba(148, 163, 184, 0.35) transparent;
    font-family: var(--font-ui);
  }
  .custom-select-popover[data-surface="light"] {
    background: rgba(255, 255, 255, 0.98);
    color: #0f172a;
    border-color: rgba(15, 23, 42, 0.14);
    box-shadow: 0 16px 38px rgba(15, 23, 42, 0.18), 0 2px 6px rgba(15, 23, 42, 0.08);
  }
  .custom-select-group-label {
    padding: 6px 8px 3px;
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.05em;
    color: #64748b;
    text-transform: uppercase;
  }
  .custom-select-option {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    width: 100%;
    padding: 6px 8px;
    border: 0;
    border-radius: 7px;
    background: transparent;
    color: inherit;
    font: 500 12px/1.3 var(--font-ui);
    text-align: left;
    cursor: pointer;
    transition: background 110ms ease, color 110ms ease;
  }
  .custom-select-option:hover:not(:disabled) {
    background: rgba(255, 255, 255, 0.09);
  }
  .custom-select-popover[data-surface="light"] .custom-select-option:hover:not(:disabled) {
    background: rgba(15, 23, 42, 0.06);
  }
  .custom-select-option[aria-selected="true"] {
    background: rgba(16, 185, 129, 0.18);
    color: #6ee7b7;
    font-weight: 600;
  }
  .custom-select-popover[data-surface="light"] .custom-select-option[aria-selected="true"] {
    background: rgba(16, 185, 129, 0.14);
    color: #047857;
  }
  .custom-select-option:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .custom-select-check {
    flex: none;
    width: 13px;
    height: 13px;
    opacity: 0;
  }
  .custom-select-option[aria-selected="true"] .custom-select-check {
    opacity: 1;
  }

  .header-guide-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 28px;
    padding: 0 10px;
    border: 1px solid transparent;
    border-radius: 999px;
    background: transparent;
    color: var(--ink-secondary);
    font: 500 12px/1 var(--font-ui);
    white-space: nowrap;
    cursor: pointer;
    transition: background var(--dur-1) var(--ease-out), color var(--dur-1) var(--ease-out), border-color var(--dur-1) var(--ease-out);
  }
  .header-guide-btn:hover {
    background: var(--fill-hover);
    color: var(--ink-emphasis);
  }
  .header-guide-btn:focus-visible {
    outline: 2px solid var(--select-stroke);
    outline-offset: 2px;
  }

  .motion-switch {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }
  .motion-switch::before {
    content: "";
    width: 6px;
    height: 6px;
    border-radius: 999px;
    border: 1.5px solid var(--ink-tertiary);
    background: transparent;
    transition: background var(--dur-1), border-color var(--dur-1), box-shadow var(--dur-1);
  }
  .motion-switch[aria-checked="true"] {
    color: var(--ink-emphasis);
    background: rgba(90, 172, 254, 0.16);
    border-color: rgba(90, 172, 254, 0.32);
  }
  .motion-switch[aria-checked="true"]::before {
    border-color: var(--select-stroke);
    background: var(--select-stroke);
    box-shadow: 0 0 6px rgba(90, 172, 254, 0.65);
  }
  .qa-control-group > summary { cursor: pointer; }
  .qa-control-group > summary > .qa-card-head { display: inline-flex; width: calc(100% - 18px); }
  .qa-action-btn { margin: 0; }
  .native-timeline { display: grid; gap: 8px; }
  .native-timeline .anim-bar { flex-wrap: wrap; }
  .native-timeline input[type=range] { width: 100%; margin: 0; accent-color: var(--select-stroke); }
  .native-timeline output { color: var(--ink-secondary); font: 11px/1.3 ui-monospace, monospace; }
  .image-card-status {
    position: absolute; inset: 0; display: grid; place-content: center; gap: 8px;
    text-align: center; background: #20232b; color: #e1e4ed; font: 600 12px/1.5 var(--font-ui);
  }
  .image-card-status[data-loading="true"] {
    background: linear-gradient(110deg, #22252e 32%, #303540 50%, #22252e 68%);
    background-size: 260% 100%;
    animation: image-card-loading 1.6s ease-in-out infinite;
  }
  @keyframes image-card-loading { from { background-position: 100% 0; } to { background-position: 0 0; } }
  @media (prefers-reduced-motion: reduce) { .image-card-status[data-loading] { animation: none; } }
  .item-image-el[hidden], .stage-modal-backdrop[hidden], .stage-modal-inspector[hidden],
  .stage-minimized-dock[hidden] { display: none; }
  .stage-card-title {
    position: absolute; left: 0; bottom: calc(100% + 6px / var(--canvas-zoom, 1)); max-width: 100%;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ink-emphasis);
    font: 600 calc(12px / var(--canvas-zoom, 1))/1.3 var(--font-ui); pointer-events: none;
  }
  .item-iframe-stage, .stage-modal-web {
    position: relative; overflow: hidden; background: #171b25; color: #b2bccd;
  }
  .item-iframe-stage {
    width: 100%; height: 100%; box-sizing: border-box;
    border-radius: 12px; border: 1px solid var(--line-ink);
  }
  .item-iframe-stage[data-background="studio-light"], .stage-modal-web[data-background="studio-light"] {
    color: #465169; background: #edf0f6;
  }
  .item-iframe-stage[data-background="checker"], .stage-modal-web[data-background="checker"] {
    background: conic-gradient(#242936 25%, #1b1f2a 0 50%, #242936 0 75%, #1b1f2a 0) 0 0 / 20px 20px;
  }
  .item-iframe-stage[data-background="transparent"], .stage-modal-web[data-background="transparent"] {
    background: transparent; color: var(--ink-secondary);
  }
  .stage-cover-empty {
    position: absolute; inset: 0; display: grid; place-content: center; justify-items: center;
    gap: 11px; text-align: center; color: inherit; font: 600 13px/1.3 var(--font-ui);
  }
  .stage-cover-empty svg { width: 25px; height: 25px; opacity: .72; }
  .stage-cover-empty > button { font-size: 12px; }
  .stage-cover-live { pointer-events: none; }
  .stage-modal-backdrop { z-index: 91; padding: 0; background: transparent; pointer-events: none; }
  .stage-modal {
    position: fixed; left: 9vw; top: 9vh; width: 82vw; height: 82vh;
    min-width: min(450px, 95vw); min-height: min(290px, 95vh); max-width: 100vw; max-height: 100vh;
    display: flex; flex-direction: column; resize: both; overflow: hidden; border-radius: 14px;
    pointer-events: auto; outline: none;
  }
  .stage-modal[data-maximized="true"] {
    inset: 10px !important; width: auto !important; height: auto !important; resize: none;
  }
  .stage-modal-head {
    display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 12px;
    border-bottom: 1px solid var(--line-ink); touch-action: none; cursor: move;
  }
  .stage-modal-head h2 {
    font: 600 13px/1.4 var(--font-ui); margin: 0; overflow: hidden;
    text-overflow: ellipsis; white-space: nowrap; min-width: 0;
  }
  .stage-window-actions, .stage-minimized-pill { display: flex; align-items: center; gap: 4px; }
  .stage-window-btn {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    min-width: 26px; min-height: 26px; padding: 3px 6px; border: 0; border-radius: 6px;
    color: var(--ink-secondary); background: transparent; cursor: pointer; white-space: nowrap;
    font: 600 11px/1.3 var(--font-ui);
  }
  .stage-window-btn:hover, .stage-window-btn[aria-pressed="true"] {
    background: var(--fill-hover); color: var(--ink-emphasis);
  }
  .stage-window-btn svg { width: 15px; height: 15px; }
  .stage-window-close:hover { color: var(--danger-ink); }
  .stage-modal-body { flex: 1; min-height: 0; display: flex; }
  .stage-modal-web { flex: 1; min-width: 0; }
  .stage-modal-web iframe, .item-iframe-stage iframe {
    display: block; border: none; transform-origin: 0 0;
  }
  .stage-modal-inspector { flex: 0 1 260px; min-width: 145px; overflow: auto; }
  .stage-minimized-dock { position: fixed; z-index: 90; left: 12px; bottom: 60px; border-radius: 20px; padding: 4px; }
  .stage-settings { display: grid; gap: 9px; }
  .stage-settings a { color: var(--select-stroke); }
  .stage-field {
    position: relative; display: grid; grid-template-columns: 65px minmax(0, 1fr);
    align-items: center; gap: 6px;
  }
  .stage-field input, .stage-field select, .stage-field .custom-select-trigger {
    min-width: 0; accent-color: var(--select-stroke);
  }
  .stage-field .custom-select-trigger {
    height: 30px; font-size: 12px; background: var(--surface-panel, #20232b);
  }
  .stage-field input[type=text], .stage-field select {
    color: var(--ink-emphasis); background: var(--surface-panel, #20232b); border: 1px solid var(--line-ink);
    border-radius: 6px; padding: 5px; font: inherit;
  }
  .stage-bindings summary { cursor: pointer; }
  .stage-bindings label { display: flex; align-items: center; gap: 6px; margin-top: 4px; }

  /* ── Tier-1 Cold Vector Proxy, Lock State, Wires & Navigation Overlays ─── */
  .artboard-cold-img {
    position: relative;
    z-index: 1;
    width: 100%;
    height: 100%;
    padding: 4%;
    display: block;
    object-fit: contain;
    pointer-events: none;
    user-select: none;
    transform-origin: center center;
  }
  .artboard-cold-img[data-flipped="true"] { transform: scaleX(-1); }
  .artboard-cold-img[data-outline="white"] {
    filter: drop-shadow(1px 0 0 #ffffff) drop-shadow(-1px 0 0 #ffffff) drop-shadow(0 1px 0 #ffffff) drop-shadow(0 -1px 0 #ffffff);
  }
  .artboard-cold-img[data-outline="black"] {
    filter: drop-shadow(1px 0 0 #0b0b0e) drop-shadow(-1px 0 0 #0b0b0e) drop-shadow(0 1px 0 #0b0b0e) drop-shadow(0 -1px 0 #0b0b0e);
  }
  .artboard[data-loading="true"] .artboard-frame::after {
    content: "";
    position: absolute;
    inset: 0;
    z-index: 2;
    pointer-events: none;
    background: linear-gradient(110deg, transparent 28%, rgba(255, 255, 255, 0.06) 50%, transparent 72%);
    background-size: 240% 100%;
    animation: image-card-loading 1.4s ease-in-out infinite;
  }

  .artboard-lock-badge {
    flex: none;
    display: inline-grid;
    place-items: center;
    width: 13px;
    height: 13px;
    color: var(--warn-ink);
  }
  .artboard-lock-badge svg { width: 12px; height: 12px; }
  .artboard[data-locked="true"] .resize-handle,
  .canvas-item[data-locked="true"] .resize-handle {
    display: none !important;
  }
  .qb-btn.icon-only[aria-pressed="true"] {
    background: rgba(227, 160, 59, 0.18);
    color: var(--warn-ink);
  }
  .qb-btn:disabled {
    opacity: 0.34;
    cursor: default;
    pointer-events: none;
  }

  /* Universal Node Connections (A -> B -> C) */
  .wires-layer {
    position: absolute;
    left: 0;
    top: 0;
    width: 1px;
    height: 1px;
    overflow: visible;
    pointer-events: none;
    z-index: 5;
  }
  .wires-ui {
    position: absolute;
    left: 0;
    top: 0;
    width: 0;
    height: 0;
    overflow: visible;
    pointer-events: none;
    z-index: 4000;
  }
  .wire-hit-path {
    fill: none;
    stroke: transparent;
    stroke-width: calc(16px / var(--canvas-zoom, 1));
    pointer-events: stroke;
    cursor: pointer;
  }
  .wire-stroke {
    fill: none;
    stroke: rgba(148, 163, 184, 0.42);
    stroke-width: calc(1.7px / var(--canvas-zoom, 1));
    stroke-linecap: round;
    pointer-events: none;
    transition: stroke 140ms var(--ease-out), stroke-width 140ms var(--ease-out);
  }
  :root[data-theme="light"] .wire-stroke {
    stroke: rgba(71, 85, 105, 0.36);
  }
  .wire-arrow {
    fill: none;
    stroke: rgba(148, 163, 184, 0.58);
    stroke-width: calc(1.7px / var(--canvas-zoom, 1));
    stroke-linecap: round;
    stroke-linejoin: round;
    pointer-events: none;
    transition: stroke 140ms var(--ease-out);
  }
  :root[data-theme="light"] .wire-arrow {
    stroke: rgba(71, 85, 105, 0.5);
  }
  .wire-edge-group[data-active="true"] .wire-stroke {
    stroke: var(--select-stroke);
    stroke-width: calc(2.2px / var(--canvas-zoom, 1));
  }
  .wire-edge-group[data-active="true"] .wire-arrow {
    stroke: var(--select-stroke);
  }
  .wire-preview-halo {
    fill: none;
    stroke: rgba(90, 172, 254, 0.2);
    stroke-width: calc(6px / var(--canvas-zoom, 1));
    stroke-linecap: round;
    pointer-events: none;
  }
  .wire-preview-stroke {
    fill: none;
    stroke: var(--select-stroke);
    stroke-width: calc(2px / var(--canvas-zoom, 1));
    stroke-dasharray: calc(5px / var(--canvas-zoom, 1)) calc(4px / var(--canvas-zoom, 1));
    stroke-linecap: round;
    pointer-events: none;
  }
  .wire-preview-arrow {
    fill: none;
    stroke: var(--select-stroke);
    stroke-width: calc(2px / var(--canvas-zoom, 1));
    stroke-linecap: round;
    stroke-linejoin: round;
    pointer-events: none;
  }

  .wire-port {
    position: absolute;
    top: 50%;
    z-index: 9;
    width: 18px;
    height: 18px;
    padding: 0;
    border-radius: 999px;
    border: 1.5px solid var(--select-stroke);
    background: var(--chrome-solid);
    color: var(--select-stroke);
    font: 600 13px/1 var(--font-ui);
    display: grid;
    place-items: center;
    cursor: crosshair;
    opacity: 0;
    pointer-events: none;
    transform: translate(-50%, -50%) scale(calc(0.88 / var(--canvas-zoom, 1)));
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.28);
    transition: opacity 130ms var(--ease-out), background 130ms var(--ease-out), color 130ms var(--ease-out), transform 150ms var(--ease-spring);
  }
  .wire-port[data-side="left"] {
    left: 0;
    width: 11px;
    height: 11px;
  }
  .wire-port[data-side="right"] {
    left: 100%;
  }
  .canvas:not([data-panning]):not([data-assembly-edit="true"]) .artboard:not([data-locked="true"]):is(:hover, [data-selected="true"]) > .wire-port,
  .canvas:not([data-panning]):not([data-assembly-edit="true"]) .canvas-item[data-connectable="true"]:not([data-locked="true"]):is(:hover, [data-selected="true"]) > .wire-port {
    opacity: 0.92;
    pointer-events: auto;
    transform: translate(-50%, -50%) scale(calc(1 / var(--canvas-zoom, 1)));
  }
  .wire-port:hover {
    opacity: 1 !important;
    background: var(--select-stroke);
    color: #ffffff;
    transform: translate(-50%, -50%) scale(calc(1.14 / var(--canvas-zoom, 1))) !important;
  }
  .artboard[data-wire-snap="true"] .artboard-frame,
  .canvas-item[data-wire-snap="true"] > .item-box {
    box-shadow:
      0 0 0 calc(2.4px / var(--canvas-zoom, 1)) var(--select-stroke),
      0 0 calc(18px / var(--canvas-zoom, 1)) rgba(90, 172, 254, 0.32) !important;
  }

  .wire-mid-ctrl {
    position: absolute;
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 2px;
    border-radius: 999px;
    background: var(--chrome-surface);
    border: 1px solid var(--line-strong);
    box-shadow: var(--indicator-shadow);
    backdrop-filter: blur(12px);
    pointer-events: auto;
    transform: translate(-50%, -50%) scale(calc(1 / var(--canvas-zoom, 1)));
    transform-origin: center center;
  }
  .wire-label-pill,
  .wire-note-btn {
    height: 20px;
    padding: 0 8px;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--ink-primary);
    font: 500 11px/1 var(--font-ui);
    white-space: nowrap;
    cursor: pointer;
  }
  .wire-note-btn { color: var(--ink-secondary); }
  .wire-label-pill:hover,
  .wire-note-btn:hover {
    background: var(--fill-hover);
    color: var(--ink-emphasis);
  }
  .wire-cut-btn {
    width: 20px;
    height: 20px;
    padding: 0;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--ink-secondary);
    display: grid;
    place-items: center;
    cursor: pointer;
  }
  .wire-cut-btn:hover {
    background: rgba(240, 117, 110, 0.16);
    color: var(--danger-ink);
  }
  .wire-label-input {
    width: 128px;
    height: 22px;
    padding: 0 8px;
    border: 1px solid var(--select-stroke);
    border-radius: 999px;
    background: var(--card);
    color: var(--ink-emphasis);
    font: 500 11px/1 var(--font-ui);
    outline: none;
  }

  .lineage-list {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .lineage-row {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .lineage-jump-btn {
    flex: 1;
    min-width: 0;
    height: 28px;
    padding: 0 9px;
    border: 1px solid var(--line-ink);
    border-radius: 8px;
    background: var(--fill-soft);
    color: var(--ink-primary);
    font: 500 11.5px/1 var(--font-ui);
    text-align: left;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    cursor: pointer;
    transition: background var(--dur-1), border-color var(--dur-1), color var(--dur-1);
  }
  .lineage-jump-btn:hover {
    background: var(--fill-hover);
    border-color: var(--select-soft);
    color: var(--ink-emphasis);
  }

  /* Search Palette (Cmd+K), Region Bird's-Eye Overview (Tab), Return Pill & Minimap */
  .nav-backdrop {
    align-items: flex-start;
    padding-top: min(13vh, 108px);
    background: rgba(8, 10, 16, 0.46);
    backdrop-filter: blur(6px);
  }
  .nav-palette-card {
    width: min(500px, calc(100vw - 32px));
    max-height: min(430px, 72vh);
    border-radius: 16px;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .nav-search-head {
    display: flex;
    align-items: center;
    gap: 10px;
    height: 46px;
    padding: 0 14px;
    border-bottom: 1px solid var(--line-ink);
    color: var(--ink-secondary);
  }
  .nav-search-input {
    flex: 1;
    min-width: 0;
    border: 0;
    background: transparent;
    color: var(--ink-emphasis);
    font: 500 13.5px/1.3 var(--font-ui);
    outline: none;
  }
  .nav-search-input::placeholder { color: var(--ink-tertiary); }
  .nav-kbd {
    padding: 2px 6px;
    border: 1px solid var(--line-ink);
    border-radius: 6px;
    background: var(--fill-soft);
    color: var(--ink-tertiary);
    font: 600 10px/1.2 ui-monospace, SFMono-Regular, Menlo, monospace;
  }
  .nav-search-list {
    padding: 6px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .nav-empty {
    margin: 0;
    padding: 22px 12px;
    text-align: center;
    color: var(--ink-tertiary);
    font-size: 12px;
  }
  .nav-search-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    width: 100%;
    height: 36px;
    padding: 0 10px;
    border: 0;
    border-radius: 10px;
    background: transparent;
    color: var(--ink-primary);
    text-align: left;
    cursor: pointer;
  }
  .nav-search-item[aria-selected="true"],
  .nav-search-item:hover {
    background: var(--fill-selected);
    color: var(--ink-emphasis);
  }
  .nav-search-left {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    flex: 1;
  }
  .nav-kind-tag {
    flex: none;
    padding: 2px 6px;
    border-radius: 6px;
    background: var(--fill-soft);
    color: var(--ink-secondary);
    font: 600 10px/1.2 var(--font-ui);
  }
  .nav-kind-tag[data-kind="frame"] {
    background: rgba(90, 172, 254, 0.14);
    color: var(--select-stroke);
  }
  .nav-item-title {
    flex: 1;
    min-width: 0;
    font: 500 12.5px/1.2 var(--font-ui);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .nav-item-sub {
    flex: none;
    color: var(--ink-tertiary);
    font: 500 11px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
  }

  .region-overview-card {
    width: min(620px, calc(100vw - 32px));
    max-height: min(500px, 76vh);
    border-radius: 18px;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .region-overview-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(176px, 1fr));
    gap: 8px;
    padding: 12px 14px;
    overflow-y: auto;
  }
  .region-tile {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 12px;
    border: 1px solid var(--line-ink);
    border-radius: 11px;
    background: var(--fill-soft);
    color: var(--ink-primary);
    text-align: left;
    cursor: pointer;
    transition: background var(--dur-1), border-color var(--dur-1), transform var(--dur-1);
  }
  .region-tile:hover {
    background: var(--fill-hover);
    border-color: var(--line-strong);
    transform: translateY(-1px);
  }
  .region-tile-dot {
    flex: none;
    width: 9px;
    height: 9px;
    border-radius: 999px;
  }
  .region-tile-text {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
    flex: 1;
  }
  .region-tile-title {
    font: 600 12.5px/1.25 var(--font-ui);
    color: var(--ink-emphasis);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .region-tile-meta {
    font: 400 11px/1.3 var(--font-ui);
    color: var(--ink-secondary);
  }
  .region-overview-foot {
    padding: 8px 14px 11px;
    border-top: 1px solid var(--line-ink);
    color: var(--ink-tertiary);
    font-size: 11px;
  }

  .return-work-pill {
    position: absolute;
    top: 16px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 34;
    display: inline-flex;
    align-items: center;
    gap: 2px;
    height: 34px;
    padding: 3px 4px 3px 11px;
    border-radius: 999px;
    animation: pop-up 160ms var(--ease-out) both;
  }
  .return-work-btn {
    border: 0;
    background: transparent;
    color: var(--ink-emphasis);
    font: 500 12px/1 var(--font-ui);
    padding: 4px 6px;
    border-radius: 999px;
    cursor: pointer;
  }
  .return-work-btn:hover { color: var(--select-stroke); }
  .return-work-dismiss {
    width: 24px;
    height: 24px;
    padding: 0;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--ink-tertiary);
    font-size: 14px;
    line-height: 1;
    cursor: pointer;
  }
  .return-work-dismiss:hover {
    background: var(--fill-hover);
    color: var(--ink-emphasis);
  }

  .minimap-card {
    position: absolute;
    right: 16px;
    bottom: 66px;
    z-index: 24;
    padding: 6px 8px 8px;
    border-radius: 12px;
    display: flex;
    flex-direction: column;
    gap: 5px;
  }
  .minimap-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font: 500 10.5px/1 var(--font-ui);
    color: var(--ink-secondary);
  }
  .minimap-close {
    width: 18px;
    height: 18px;
    padding: 0;
    border: 0;
    border-radius: 5px;
    background: transparent;
    color: var(--ink-tertiary);
    cursor: pointer;
  }
  .minimap-close:hover {
    background: var(--fill-hover);
    color: var(--ink-emphasis);
  }
  .minimap-canvas {
    width: 156px;
    height: 102px;
    border-radius: 7px;
    background: var(--fill-soft);
    border: 1px solid var(--line-ink);
    cursor: crosshair;
    display: block;
  }

  /* ── Panel & Motion Keyframes ──────────────────────────────────────────── */
  @keyframes pop-up {
    from { opacity: 0; transform: translateX(-50%) translateY(8px) scale(0.97); }
    to { opacity: 1; transform: translateX(-50%) translateY(0) scale(1); }
  }
  @keyframes panel-slide-in {
    from { opacity: 0; transform: translateX(10px) scale(0.985); }
    to { opacity: 1; transform: translateX(0) scale(1); }
  }
  .inspector-panel { animation: panel-slide-in 200ms var(--ease-out) both; }
  .qb-btn:active { transform: scale(0.95); }

  @media (prefers-reduced-motion: reduce) {
    .popover, .inspector-panel { animation: none; }
    .tool-indicator, .icon-button > svg, .layer-caret, .chip-btn, .qb-btn { transition: none; }
  }

  @media (max-width: 600px) {
    .canvas-id-copy { bottom: 12px; left: 12px; }
    .canvas[data-tools-dock="bottom"] .canvas-id-copy { bottom: 64px; }
    .tools { bottom: 68px; }
    .popover { bottom: 130px; }
    .zoom { bottom: 12px; right: 12px; }
    .canvas-header { top: 12px; left: 12px; }
    .inspector-dock { top: 12px; right: 12px; }
  }
`;
