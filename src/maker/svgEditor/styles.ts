export const svgCanvasStyles = String.raw`
  #console-session-notice { position: fixed; inset: 46px 12px auto; z-index: 90; margin: auto; width: fit-content; max-width: calc(100% - 24px); padding: 8px 14px; background: #442800; color: #ffd995; border: 1px solid #f5a64b; border-radius: 7px; }
  #confirm-backdrop { z-index: 120; }
  #confirm-message { white-space: pre-wrap; max-height: 45vh; overflow-y: auto; }
  .stage-source-diagnostics { padding: 6px 12px; border-block-end: 1px solid var(--line-strong); flex: none; max-height: 32%; overflow: auto; }
  .stage-source-diagnostics summary { cursor: pointer; }
  .stage-source-diagnostics p { margin: 6px 0; }
  .canvas[data-render-stage-cover] .stage-source-diagnostics { display: none; }
  .keyframe-degenerate { color: #da8d25; }
  .tdock-kf[data-degenerate="true"] { outline: 1px solid #da8d25; outline-offset: 3px; }
  .qa-board-metadata {
    margin-top: 2px;
    border-top: 1px solid var(--line-ink);
    padding-top: 4px;
  }
  .qa-board-meta-summary {
    list-style: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-height: 28px;
    padding: 3px 6px;
    margin: 0 -6px;
    border-radius: 7px;
    cursor: pointer;
    user-select: none;
    color: var(--ink-secondary);
    font: 500 11.5px/1.2 var(--font-ui);
    transition: background var(--dur-1), color var(--dur-1);
  }
  .qa-board-meta-summary::-webkit-details-marker { display: none; }
  .qa-board-meta-summary:hover { background: var(--fill-soft); color: var(--ink-emphasis); }
  .qa-board-meta-title {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
  }
  .qa-board-meta-chevron {
    flex: none;
    width: 12px;
    height: 12px;
    color: var(--ink-tertiary);
    transition: transform 140ms var(--ease-out), color var(--dur-1);
  }
  .qa-board-metadata[open] .qa-board-meta-chevron {
    transform: rotate(90deg);
    color: var(--ink-secondary);
  }
  .qa-board-meta-pill {
    flex: none;
    max-width: 150px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding: 2px 7px;
    border-radius: 999px;
    background: var(--fill-soft);
    border: 1px solid var(--line-ink);
    color: var(--ink-secondary);
    font: 500 10.5px/1.2 var(--font-ui);
  }
  .qa-board-meta-body {
    display: grid;
    gap: 8px;
    padding: 8px 0 2px;
  }
  .qa-meta-row {
    position: relative;
    display: grid;
    grid-template-columns: 36px minmax(0, 1fr);
    align-items: center;
    gap: 8px;
    font: 400 11.5px/1.2 var(--font-ui);
    color: var(--ink-secondary);
  }
  .qa-meta-row .custom-select-trigger {
    width: 100%;
    max-width: none;
    height: 28px;
    font-size: 11.5px;
    background: var(--input-bg);
    color: var(--ink-emphasis);
    border-color: var(--line-ink);
    border-radius: 7px;
  }
  .qa-meta-input {
    width: 100%;
    min-width: 0;
    height: 28px;
    padding: 0 9px;
    border: 1px solid var(--line-ink);
    border-radius: 7px;
    background: var(--input-bg);
    color: var(--ink-emphasis);
    font: 400 11.5px/1 var(--font-ui);
    outline: none;
    transition: border-color var(--dur-1), box-shadow var(--dur-1), background var(--dur-1);
  }
  .qa-meta-input::placeholder { color: var(--ink-tertiary); }
  .qa-meta-input:focus {
    border-color: var(--ink-secondary);
    box-shadow: 0 0 0 2px var(--fill-selected);
  }
  .qa-meta-input:disabled { opacity: 0.45; cursor: default; }
  .qa-meta-toggle {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    width: 100%;
    height: 30px;
    padding: 0 10px;
    border: 1px solid var(--line-ink);
    border-radius: 7px;
    background: var(--input-bg);
    color: var(--ink-primary);
    font: 500 11.5px/1 var(--font-ui);
    cursor: pointer;
    transition: background var(--dur-1), border-color var(--dur-1), color var(--dur-1);
  }
  .qa-meta-toggle:hover { background: var(--fill-hover); color: var(--ink-emphasis); }
  .qa-meta-toggle[aria-pressed="true"] {
    border-color: var(--accent-brand, #00d9c5);
    background: var(--fill-selected);
    color: var(--ink-emphasis);
  }
  .qa-meta-toggle-state {
    font: 500 10.5px/1 var(--font-mono);
    color: var(--ink-tertiary);
  }
  .qa-meta-toggle[aria-pressed="true"] .qa-meta-toggle-state {
    color: var(--accent-brand, #00d9c5);
  }
  .stage-bindings .stage-field { margin-top: 8px; }
  .stage-bindings label.stage-binding-field {
    display: grid;
    grid-template-columns: 44px minmax(0, 1fr);
    align-items: center;
    gap: 8px;
    margin-top: 8px;
    color: var(--ink-secondary);
    cursor: default;
  }
  .pose-gizmo-overlay.board-anchor-overlay { z-index: 7; }
  .board-anchor-handle { fill: #f9b853; stroke: #332607; stroke-width: 1px; vector-effect: non-scaling-stroke; }
  .board-anchor-handle.is-editable { pointer-events: all; cursor: grab; touch-action: none; }

  :root {
    --font-ui: var(--mk-font-ui, "PingFang SC", "Noto Sans SC", "HarmonyOS Sans SC", "MiSans", "Hiragino Sans GB", "Microsoft YaHei UI", "Microsoft YaHei", ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
    --font-sans: var(--font-ui);
    --font-mono: var(--mk-font-mono, "Cascadia Mono", ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace);
    --ink-muted: var(--ink-secondary);

    --page: #141415;
    --card: #1d1d20;
    --raised: #26262a;
    --input-bg: #202024;
    --chrome-surface: rgba(24, 24, 27, 0.92);
    --chrome-solid: #19191c;
    --ink-emphasis: #f4f4f5;
    --ink-primary: rgba(244, 244, 245, 0.86);
    --ink-desc: rgba(244, 244, 245, 0.66);
    --ink-secondary: rgba(244, 244, 245, 0.5);
    --ink-tertiary: rgba(244, 244, 245, 0.34);
    --fill-soft: rgba(255, 255, 255, 0.04);
    --fill-hover: rgba(255, 255, 255, 0.075);
    --fill-selected: rgba(255, 255, 255, 0.12);
    --line-ink: rgba(255, 255, 255, 0.085);
    --line-strong: rgba(255, 255, 255, 0.17);
    --action-bg: #15c5ce;
    --action-ink: #081c1d;
    --control-accent: #e4e4e7;
    --brand-accent: #15c5ce;
    --select-stroke: #15c5ce;
    --select-soft: rgba(21, 197, 206, 0.22);
    --select-ink: #081c1d;
    --ok-ink: #3cc79b;
    --warn-ink: #d5b47d;
    --danger-ink: #d96b6b;
  }
  :root[data-theme="light"] {
    --page: #f4f4f5;
    --card: #ffffff;
    --raised: #ececef;
    --input-bg: #f4f4f5;
    --chrome-surface: rgba(255, 255, 255, 0.92);
    --chrome-solid: #ffffff;
    --ink-emphasis: #141416;
    --ink-primary: rgba(20, 20, 22, 0.86);
    --ink-desc: rgba(20, 20, 22, 0.64);
    --ink-secondary: rgba(20, 20, 22, 0.48);
    --ink-tertiary: rgba(20, 20, 22, 0.34);
    --fill-soft: rgba(0, 0, 0, 0.032);
    --fill-hover: rgba(0, 0, 0, 0.058);
    --fill-selected: rgba(0, 0, 0, 0.095);
    --line-ink: rgba(0, 0, 0, 0.085);
    --line-strong: rgba(0, 0, 0, 0.16);
    --action-bg: #009c96;
    --action-ink: #ffffff;
    --control-accent: #18181b;
    --brand-accent: #009c96;
    --select-stroke: #009c96;
    --select-soft: rgba(0, 156, 150, 0.16);
    --select-ink: #ffffff;
    --ok-ink: #1f8a58;
    --warn-ink: #9a6b1f;
    --danger-ink: #c23b3b;
  }
  * { box-sizing: border-box; }
  [hidden] { display: none !important; }
  html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; }
  body {
    font: 500 13px/1.45 var(--font-ui);
    color: var(--ink-primary);
    -webkit-font-smoothing: antialiased;
    text-rendering: optimizeLegibility;
  }
  button, select, input, textarea, optgroup, option {
    font-family: var(--font-ui);
  }
  input::placeholder, textarea::placeholder {
    font-family: var(--font-ui);
    font-weight: 500;
  }

  .canvas {
    --chrome-blur: blur(20px) saturate(1.3);
    --chrome-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.06),
      0 0 0 0.5px rgba(0, 0, 0, 0.45),
      0 12px 32px -8px rgba(0, 0, 0, 0.52),
      0 2px 6px rgba(0, 0, 0, 0.24);
    --node-shadow-rest: 0 6px 18px -4px rgba(0, 0, 0, 0.46), 0 1px 3px rgba(0, 0, 0, 0.24);
    --node-shadow-selected: 0 18px 40px -10px rgba(0, 0, 0, 0.62), 0 4px 12px rgba(0, 0, 0, 0.3);
    --lift-shadow: 0 28px 56px -16px rgba(0, 0, 0, 0.72);
    --indicator-shadow: 0 2px 10px rgba(0, 0, 0, 0.35);

    --canvas-draw-ink: #ffffff;
    --dot: rgba(255, 255, 255, 0.11);
    --checker-a: #1d1d20;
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
    --chrome-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.9),
      0 0 0 0.5px rgba(0, 0, 0, 0.07),
      0 10px 28px -8px rgba(0, 0, 0, 0.13),
      0 2px 6px rgba(0, 0, 0, 0.06);
    --node-shadow-rest: 0 6px 18px -6px rgba(0, 0, 0, 0.12), 0 1px 3px rgba(0, 0, 0, 0.06);
    --node-shadow-selected: 0 16px 36px -10px rgba(0, 0, 0, 0.18), 0 4px 10px rgba(0, 0, 0, 0.08);
    --lift-shadow: 0 24px 48px -14px rgba(0, 0, 0, 0.24);
    --indicator-shadow: 0 2px 8px rgba(0, 0, 0, 0.16);

    --canvas-draw-ink: #000000;
    --dot: rgba(0, 0, 0, 0.13);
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
    background-position:
      calc(var(--grid-x) - var(--grid-gap) / 2) calc(var(--grid-y) - var(--grid-gap) / 2);
  }

  /* ── Canvas Background Presets (Dark & Light Calibrated, Custom Tintable) ─ */
  .canvas[data-canvas-bg="studio"] {
    background-color: var(--studio-base-dark, #101218);
    background-image:
      radial-gradient(ellipse 68% 54% at 16% 10%, rgba(var(--studio-glow-a, 88, 132, 224), 0.165), transparent 68%),
      radial-gradient(ellipse 58% 48% at 86% 90%, rgba(var(--studio-glow-b, 152, 114, 214), 0.125), transparent 70%),
      radial-gradient(circle at 50% 44%, transparent 52%, rgba(4, 6, 12, 0.34) 100%);
  }
  .canvas[data-canvas-bg="studio"] .canvas-grid {
    background-image:
      radial-gradient(circle, rgba(var(--studio-dot-dark, 186, 206, 255), 0.23) 1.35px, transparent 1.65px),
      radial-gradient(circle, rgba(var(--studio-dot-dark, 214, 224, 255), 0.088) 0.9px, transparent 1.15px);
    background-size:
      var(--grid-major, calc(var(--grid-gap) * 5)) var(--grid-major, calc(var(--grid-gap) * 5)),
      var(--grid-gap) var(--grid-gap);
    background-position:
      calc(var(--grid-x) - var(--grid-major, calc(var(--grid-gap) * 5)) / 2) calc(var(--grid-y) - var(--grid-major, calc(var(--grid-gap) * 5)) / 2),
      calc(var(--grid-x) - var(--grid-gap) / 2) calc(var(--grid-y) - var(--grid-gap) / 2);
  }
  .canvas[data-canvas-bg="studio"][data-dense-grid="true"] .canvas-grid {
    background-image: radial-gradient(circle, rgba(var(--studio-dot-dark, 186, 206, 255), 0.21) 1.25px, transparent 1.55px);
    background-size: var(--grid-major, calc(var(--grid-gap) * 5)) var(--grid-major, calc(var(--grid-gap) * 5));
    background-position:
      calc(var(--grid-x) - var(--grid-major, calc(var(--grid-gap) * 5)) / 2) calc(var(--grid-y) - var(--grid-major, calc(var(--grid-gap) * 5)) / 2);
  }
  :root[data-theme="light"] .canvas[data-canvas-bg="studio"] {
    background-color: var(--studio-base-light, #f5f4f0);
    background-image:
      radial-gradient(ellipse 68% 54% at 16% 10%, rgba(var(--studio-glow-a, 114, 160, 236), 0.175), transparent 68%),
      radial-gradient(ellipse 58% 48% at 86% 90%, rgba(var(--studio-glow-b, 226, 174, 128), 0.165), transparent 70%),
      radial-gradient(circle at 50% 44%, rgba(255, 255, 255, 0.35), transparent 64%);
  }
  :root[data-theme="light"] .canvas[data-canvas-bg="studio"] .canvas-grid {
    background-image:
      radial-gradient(circle, rgba(var(--studio-dot-light, 54, 72, 108), 0.22) 1.3px, transparent 1.6px),
      radial-gradient(circle, rgba(var(--studio-dot-light, 54, 72, 108), 0.088) 0.9px, transparent 1.15px);
  }
  :root[data-theme="light"] .canvas[data-canvas-bg="studio"][data-dense-grid="true"] .canvas-grid {
    background-image: radial-gradient(circle, rgba(var(--studio-dot-light, 54, 72, 108), 0.2) 1.2px, transparent 1.5px);
  }

  .canvas[data-canvas-bg="blueprint"] {
    background-color: var(--bp-base-dark, #0e131b);
    background-image:
      radial-gradient(ellipse 74% 60% at 50% 42%, rgba(var(--bp-glow, 66, 114, 188), 0.145), rgba(5, 8, 14, 0.28) 100%);
  }
  .canvas[data-canvas-bg="blueprint"] .canvas-grid {
    background-image:
      linear-gradient(to right, rgba(var(--bp-line-dark, 148, 188, 248), 0.12) 1px, transparent 1px),
      linear-gradient(to bottom, rgba(var(--bp-line-dark, 148, 188, 248), 0.12) 1px, transparent 1px),
      linear-gradient(to right, rgba(var(--bp-line-dark, 148, 188, 248), 0.044) 1px, transparent 1px),
      linear-gradient(to bottom, rgba(var(--bp-line-dark, 148, 188, 248), 0.044) 1px, transparent 1px);
    background-size:
      var(--grid-major, calc(var(--grid-gap) * 5)) var(--grid-major, calc(var(--grid-gap) * 5)),
      var(--grid-major, calc(var(--grid-gap) * 5)) var(--grid-major, calc(var(--grid-gap) * 5)),
      var(--grid-gap) var(--grid-gap),
      var(--grid-gap) var(--grid-gap);
    background-position:
      var(--grid-x) var(--grid-y),
      var(--grid-x) var(--grid-y),
      var(--grid-x) var(--grid-y),
      var(--grid-x) var(--grid-y);
  }
  .canvas[data-canvas-bg="blueprint"][data-dense-grid="true"] .canvas-grid {
    background-image:
      linear-gradient(to right, rgba(var(--bp-line-dark, 148, 188, 248), 0.115) 1px, transparent 1px),
      linear-gradient(to bottom, rgba(var(--bp-line-dark, 148, 188, 248), 0.115) 1px, transparent 1px);
    background-size:
      var(--grid-major, calc(var(--grid-gap) * 5)) var(--grid-major, calc(var(--grid-gap) * 5)),
      var(--grid-major, calc(var(--grid-gap) * 5)) var(--grid-major, calc(var(--grid-gap) * 5));
    background-position:
      var(--grid-x) var(--grid-y),
      var(--grid-x) var(--grid-y);
  }
  :root[data-theme="light"] .canvas[data-canvas-bg="blueprint"] {
    background-color: var(--bp-base-light, #f6f5ef);
    background-image:
      radial-gradient(ellipse 78% 66% at 50% 40%, rgba(255, 255, 255, 0.62), rgba(var(--bp-glow, 66, 114, 188), 0.075) 100%);
  }
  :root[data-theme="light"] .canvas[data-canvas-bg="blueprint"] .canvas-grid {
    background-image:
      linear-gradient(to right, rgba(var(--bp-line-light, 42, 74, 120), 0.115) 1px, transparent 1px),
      linear-gradient(to bottom, rgba(var(--bp-line-light, 42, 74, 120), 0.115) 1px, transparent 1px),
      linear-gradient(to right, rgba(var(--bp-line-light, 42, 74, 120), 0.044) 1px, transparent 1px),
      linear-gradient(to bottom, rgba(var(--bp-line-light, 42, 74, 120), 0.044) 1px, transparent 1px);
  }
  :root[data-theme="light"] .canvas[data-canvas-bg="blueprint"][data-dense-grid="true"] .canvas-grid {
    background-image:
      linear-gradient(to right, rgba(var(--bp-line-light, 42, 74, 120), 0.11) 1px, transparent 1px),
      linear-gradient(to bottom, rgba(var(--bp-line-light, 42, 74, 120), 0.11) 1px, transparent 1px);
  }

  .canvas-world {
    position: absolute;
    left: 0;
    top: 0;
    width: 0;
    height: 0;
    transform-origin: 0 0;
  }
  .canvas[data-camera-interacting] .canvas-world { will-change: transform; }
  .canvas[data-camera-interacting] .selection-bar { visibility: hidden; }
  .canvas-ruler, .canvas-ruler-corner {
    position: absolute; z-index: 12; background: var(--page); color: var(--ink-secondary);
    box-sizing: border-box; touch-action: none;
  }
  .canvas-ruler-top { inset: 0 0 auto 20px; width: calc(100% - 20px); height: 20px; cursor: ns-resize; border-bottom: 1px solid var(--line-ink); }
  .canvas-ruler-left { inset: 20px auto 0 0; width: 20px; height: calc(100% - 20px); cursor: ew-resize; border-right: 1px solid var(--line-ink); }
  .canvas-ruler-corner {
    inset: 0 auto auto 0;
    width: 20px;
    height: 20px;
    pointer-events: auto;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    font: 600 8.5px/1 var(--font-ui);
    color: var(--ink-tertiary);
    user-select: none;
    transition: background var(--dur-1), color var(--dur-1);
  }
  .canvas-ruler-corner:hover { color: var(--ink-emphasis); background: var(--fill-hover); }
  .canvas-ruler-corner[data-tick-snap="true"] {
    color: var(--select-stroke);
    background: var(--select-soft);
  }
  .canvas-ruler-badge {
    position: absolute;
    z-index: 86;
    padding: 3px 8px;
    border-radius: 6px;
    background: var(--chrome-solid, #1b1d24);
    border: 1px solid var(--line-strong);
    color: var(--ink-emphasis);
    font: 600 10.5px/1.25 var(--font-ui);
    white-space: nowrap;
    pointer-events: none;
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.36);
  }
  .canvas-ruler-badge[data-snap="tick"] {
    border-color: var(--select-stroke);
    color: var(--select-stroke);
  }
  .canvas-ruler-badge[data-snap="object"] {
    border-color: var(--mk-coral-stroke, #d47f5d);
    color: var(--mk-coral-ink, #efc4b5);
  }
  .canvas-ruler-guides { position: absolute; inset: 20px 0 0 20px; z-index: 11; overflow: hidden; pointer-events: none; }
  .canvas-ruler-guide { position: absolute; padding: 0; border: 0; background: none; pointer-events: auto; }
  .canvas-ruler-guide[hidden] { display: none; }
  .canvas-ruler-guide[data-axis="x"] { inset: 0 auto 0 -4px; width: 9px; cursor: ew-resize; }
  .canvas-ruler-guide[data-axis="y"] { inset: -4px 0 auto 0; height: 9px; cursor: ns-resize; }
  .canvas-ruler-guide::after { content: ""; position: absolute; background: #33aedc; opacity: .75; pointer-events: none; }
  .canvas-ruler-guide[data-axis="x"]::after { inset: 0 auto 0 4px; width: 1px; }
  .canvas-ruler-guide[data-axis="y"]::after { inset: 4px 0 auto 0; height: 1px; }
  .canvas-ruler-guide:is(:hover, :focus-visible)::after { opacity: 1; }
  .canvas-ruler-guide[data-preview] { pointer-events: none; }
  .canvas-ruler-menu { position: absolute; z-index: 85; padding: 4px; border-radius: 8px; }
  .canvas-ruler-menu[hidden] { display: none; }
  .canvas-ruler-menu button { border: none; background: transparent; color: var(--ink-primary); border-radius: 5px; padding: 6px 10px; cursor: pointer; white-space: nowrap; }
  .canvas-ruler-menu button:hover { background: var(--select-soft); }
  .canvas[data-stage-active] :is(
    .canvas-ruler,
    .canvas-ruler-corner,
    .canvas-ruler-guides,
    .studio-header-bar,
    .studio-status-bar,
    .studio-workbench-dock,
    .studio-inspector-dock,
    .tools,
    .zoom,
    .selection-bar,
    .review-popover,
    .return-work-pill
  ) {
    visibility: hidden !important;
    pointer-events: none !important;
  }
  .canvas[data-stage-active] .stage-modal-backdrop:not([hidden]) {
    background: rgba(12, 12, 14, 0.86);
    backdrop-filter: blur(8px);
    pointer-events: auto;
  }
  :root[data-theme="light"] .canvas[data-stage-active] .stage-modal-backdrop:not([hidden]) {
    background: rgba(244, 244, 245, 0.88);
  }

  /* ── SVG Artboard Node (zoom-invariant screen-pixel chrome) ─────────────── */
  .artboard {
    position: absolute;
    cursor: default;
    transition: opacity 180ms var(--ease-out);
  }
  .canvas[data-assembly-edit="true"] .artboard:not([data-editing-assembly="true"]),
  .canvas[data-assembly-edit="true"] .canvas-item,
  .canvas[data-svg-layout-edit="true"] .artboard:not([data-editing-layout="true"]),
  .canvas[data-svg-layout-edit="true"] .canvas-item {
    opacity: 0.28;
    pointer-events: none;
  }
  .canvas[data-svg-layout-edit="true"] .tools,
  .canvas[data-svg-layout-edit="true"] .selection-bar {
    opacity: 0;
    pointer-events: none;
  }
  .artboard[data-editing-layout="true"] .artboard-frame {
    box-shadow: 0 0 0 2px var(--select-stroke), 0 18px 48px rgba(0, 0, 0, 0.42);
    cursor: default;
  }
  .artboard-safe-overlay,
  .svg-layout-edit-overlay {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    padding: 4%;
    box-sizing: border-box;
    pointer-events: none;
    overflow: visible;
    z-index: 6;
  }
  .svg-layout-edit-overlay { z-index: 8; }
  .svg-layout-scale-handle { pointer-events: auto; }
  .svg-layout-edit-bar {
    position: fixed;
    left: 50%;
    bottom: 46px;
    transform: translateX(-50%);
    z-index: 95;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    max-width: calc(100vw - 32px);
    padding: 7px 10px;
    border-radius: 12px;
    background: var(--chrome-solid, #191b22);
    border: 1px solid var(--line-strong);
    box-shadow: 0 16px 40px rgba(0, 0, 0, 0.45);
    font-family: var(--font-ui);
  }
  .svg-layout-bar-title {
    color: var(--ink-emphasis);
    font: 600 11.5px/1.2 var(--font-ui);
    padding: 0 4px;
    white-space: nowrap;
  }
  .svg-layout-align-group {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 2px;
    border-radius: 8px;
    background: var(--fill-soft);
    border: 1px solid var(--line-ink);
  }
  .svg-layout-bar-btn {
    height: 26px;
    padding: 0 8px;
    border: 1px solid var(--line-ink);
    border-radius: 6px;
    background: var(--card);
    color: var(--ink-primary);
    font: 600 11px/1 var(--font-ui);
    cursor: pointer;
    white-space: nowrap;
    transition: background var(--dur-1), border-color var(--dur-1), color var(--dur-1);
  }
  .svg-layout-align-group .svg-layout-bar-btn { border-color: transparent; background: transparent; }
  .svg-layout-bar-btn:hover:not(:disabled) {
    background: var(--fill-hover);
    color: var(--ink-emphasis);
    border-color: var(--line-strong);
  }
  .svg-layout-bar-btn:disabled { opacity: 0.42; cursor: not-allowed; }
  .svg-layout-bar-btn[data-active="true"] {
    background: rgba(245, 158, 11, 0.16);
    border-color: rgba(245, 158, 11, 0.48);
    color: #fbbf24;
  }
  .svg-layout-bar-btn.primary {
    background: var(--action-bg);
    border-color: var(--action-bg);
    color: var(--action-ink);
  }
  .svg-layout-norm-warn {
    padding: 3px 8px;
    border-radius: 6px;
    background: rgba(245, 158, 11, 0.14);
    border: 1px solid rgba(245, 158, 11, 0.36);
    color: #fbbf24;
    font: 600 10.5px/1.25 var(--font-ui);
    white-space: nowrap;
  }
  .layout-preset-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 5px;
    margin-top: 4px;
  }
  .layout-preset-btn {
    height: 26px;
    padding: 0 6px;
    border: 1px solid var(--line-ink);
    border-radius: 7px;
    background: var(--fill-soft);
    color: var(--ink-primary);
    font: 600 11px/1 var(--font-ui);
    cursor: pointer;
    transition: background var(--dur-1), border-color var(--dur-1), color var(--dur-1);
  }
  .layout-preset-btn:hover {
    background: var(--fill-hover);
    border-color: var(--line-strong);
    color: var(--ink-emphasis);
  }
  .layout-preset-btn[data-active="true"] {
    background: var(--select-soft);
    border-color: var(--select-stroke);
    color: var(--select-stroke);
  }
  .layout-compare-btn {
    width: 100%;
    margin-top: 6px;
    justify-content: center;
  }
  .boards-preset-bar {
    padding: 8px 10px 10px;
    margin-bottom: 8px;
    border-radius: 10px;
    background: var(--fill-soft);
    border: 1px solid var(--line-ink);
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
    font: 500 11px/1.2 var(--font-mono);
    font-variant-numeric: tabular-nums;
    opacity: 0.42;
    transition: opacity var(--dur-1) var(--ease-out);
  }
  .artboard-kind {
    flex: none;
    padding: 1px 5px;
    border-radius: 999px;
    background: var(--fill-selected);
    opacity: 0.56;
    transition: opacity var(--dur-1) var(--ease-out);
  }
  .artboard:hover .artboard-meta,
  .artboard[data-selected="true"] .artboard-meta,
  .artboard:hover .artboard-kind,
  .artboard[data-selected="true"] .artboard-kind {
    opacity: 1;
  }
  .artboard-review-dot {
    flex: none;
    width: 8px;
    height: 8px;
    padding: 0;
    border: 0;
    border-radius: 999px;
    cursor: pointer;
    pointer-events: auto;
    transition: transform var(--dur-1) var(--ease-spring), box-shadow var(--dur-1) var(--ease-out);
  }
  .artboard-review-dot[hidden] { display: none; }
  .artboard-review-dot:hover { transform: scale(1.3); }
  .artboard-review-dot[data-status="open"] {
    background: var(--danger-ink);
    box-shadow: 0 0 0 2px rgba(240, 117, 110, 0.24);
  }
  .artboard-review-dot[data-status="revised"] {
    background: #00d9c5;
    box-shadow: 0 0 0 2px rgba(0, 217, 197, 0.28);
  }
  .artboard-review-dot[data-status="approved"] {
    background: var(--ok-ink);
    box-shadow: 0 0 0 2px rgba(63, 185, 124, 0.22);
  }
  .artboard[data-wire-linked="true"] > .artboard-frame,
  .canvas-item[data-wire-linked="true"] > .item-box {
    box-shadow: 0 0 0 calc(1.5px / var(--canvas-zoom, 1)) var(--select-stroke),
      0 0 calc(18px / var(--canvas-zoom, 1)) rgba(90, 172, 254, 0.24);
  }
  .artboard-kind {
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
  [data-preview-flip-x="true"] > :is(.artboard-svg-host, .artboard-cold-img) {
    transform: scaleX(-1);
  }
  [data-preview-flip-x="true"] > :is(.artboard-svg-host, .artboard-cold-img)[data-flipped="true"] {
    transform: none;
  }
  .artboard-onion-layer,
  .artboard-pivot-overlay {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }
  .artboard-onion-layer {
    z-index: 2;
    box-sizing: border-box;
    padding: 4%;
    opacity: 0.25;
  }
  .artboard-onion-layer[data-onion-side="before"] {
    filter: brightness(0) saturate(100%) invert(63%) sepia(43%) saturate(1362%) hue-rotate(182deg);
  }
  .artboard-onion-layer[data-onion-side="after"] {
    filter: brightness(0) saturate(100%) invert(76%) sepia(42%) saturate(956%) hue-rotate(92deg);
  }
  .artboard-frame[data-preview-flip-x="true"]:not(:has(> .artboard-svg-host[data-flipped="true"])) > .artboard-onion-layer,
  .artboard-frame:not([data-preview-flip-x="true"]):has(> .artboard-svg-host[data-flipped="true"]) > .artboard-onion-layer {
    transform: scaleX(-1);
  }
  .artboard-pivot-overlay {
    z-index: 3;
    color: #5ba8ff;
  }
  .artboard-pivot-overlay path {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.5;
    stroke-linecap: round;
    filter: drop-shadow(0 0 1px #182338);
  }
  .artboard-pivot-overlay text {
    fill: #fff;
    stroke: #182338;
    stroke-width: 2.5;
    stroke-linejoin: round;
    paint-order: stroke;
    font: 600 10px var(--font-mono);
  }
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
  .artboard[data-generation-pending] .artboard-frame {
    background: var(--card);
  }
  .canvas-opening-feedback {
    position: absolute;
    z-index: 5;
    inset: 0;
    pointer-events: none;
  }
  .canvas:has(> .canvas-opening-feedback) > .empty-state { visibility: hidden; }
  .card-feedback {
    display: flex;
    align-items: center;
    min-width: 0;
    gap: 4px;
    pointer-events: none;
    color: var(--ink-desc);
    font: 600 11px/1.4 var(--font-ui);
  }
  .card-feedback[data-centered] {
    position: absolute;
    inset: 0;
    z-index: 3;
    flex-direction: column;
    justify-content: center;
    gap: min(8px, 4%);
    overflow: hidden;
    text-align: center;
    color: var(--ink-primary);
    font-size: clamp(11px, calc(12px / var(--canvas-zoom, 1)), 20px);
  }
  .card-feedback-logo {
    flex: none;
    width: 21px;
    height: 19px;
    --waiting-color: #00D9C5;
  }
  .card-feedback[data-centered] > .card-feedback-logo {
    width: min(48%, 104px);
    height: min(47%, 92px);
  }
  .artboard[data-repair-overlay] > .artboard-frame > .card-feedback[data-centered] {
    background: rgba(14, 17, 22, 0.46);
    color: #fff;
    font-size: clamp(14px, calc(14px / var(--canvas-zoom, 1)), 32px);
  }
  .artboard[data-repair-overlay] > .artboard-frame > .card-feedback[data-centered] > .card-feedback-logo {
    width: min(32%, 52px);
    height: min(32%, 46px);
    --waiting-color: #00d9c5;
  }
  .artboard[data-repair-overlay] .card-feedback-label-row {
    max-width: 100%;
  }
  .artboard[data-repair-overlay] .spark-dots { display: none; }
  :root[data-theme="light"] .card-feedback-logo,
  :is(.item-iframe-stage, .stage-modal-web)[data-background="studio-light"] >
    .card-feedback[data-centered] > .card-feedback-logo,
  .artboard:not([data-generation-pending]) .artboard-frame[data-bg="light"] >
    .card-feedback[data-centered] > .card-feedback-logo {
    --waiting-color: #4D4DAD;
  }
  :is(.item-iframe-stage, .stage-modal-web)[data-background="studio-dark"] >
    .card-feedback[data-centered] > .card-feedback-logo,
  .artboard:not([data-generation-pending]) .artboard-frame:is([data-bg="dark"], [data-bg="black"]) >
    .card-feedback[data-centered] > .card-feedback-logo {
    --waiting-color: #00D9C5;
  }
  .card-feedback-logo > path {
    fill: var(--waiting-color);
  }
  .card-feedback-logo > [data-part^="star-"] {
    transform-box: fill-box;
    transform-origin: center;
  }
  .card-feedback-logo > [data-part="ray-up"] { --waiting-delay: -420ms; }
  .card-feedback-logo > [data-part="ray-left"] { --waiting-delay: -280ms; }
  .card-feedback-logo > [data-part="ray-diagonal"] { --waiting-delay: -140ms; }
  .card-feedback-logo > [data-part="star-top"] { --waiting-delay: -170ms; }
  @media (prefers-reduced-motion: no-preference) {
    :is([data-feedback-motion], .artboard:has(> .artboard-frame[data-feedback-motion]))
      .card-feedback-logo > path {
      animation: maker-waiting-ray 2.2s ease-in-out var(--waiting-delay, 0ms) infinite;
    }
    :is([data-feedback-motion], .artboard:has(> .artboard-frame[data-feedback-motion]))
      .card-feedback-logo > [data-part^="star-"] {
      animation-name: maker-waiting-star;
    }
    .canvas[data-camera-interacting] :is(.artboard, .canvas-item, .image-upload-preview)
      .card-feedback-logo > path,
    .canvas[data-stage-active] :is(.artboard, .canvas-item, .image-upload-preview)
      .card-feedback-logo > path,
    :is(.artboard, .canvas-item)[data-dragging="true"] .card-feedback-logo > path {
      animation: none;
    }
  }
  @keyframes maker-waiting-ray {
    0%, 12%, 100% { opacity: 0.64; }
    42%, 48% { opacity: 1; }
    82% { opacity: 0.68; }
  }
  @keyframes maker-waiting-star {
    0%, 29%, 100% { transform: scale(1); opacity: 0.64; }
    61%, 66% { transform: scale(1.035); opacity: 1; }
  }
  .card-feedback[data-tone="error"] { color: var(--danger-ink); }
  .card-feedback-label-row {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 2px;
    min-width: 0;
    max-width: 100%;
  }
  .card-feedback[data-centered] .card-feedback-label-row {
    max-width: calc(100% - 20px);
  }
  .artboard-head > .card-feedback {
    flex: 0 1 auto;
    max-width: max(6em, 45%);
  }
  .card-feedback-label {
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 100%;
    white-space: nowrap;
    font: 600 1em/1.35 var(--font-ui);
    letter-spacing: 0.01em;
  }
  .spark-dots {
    display: inline-flex;
    align-items: center;
    gap: 2.5px;
    margin-left: 2px;
    vertical-align: middle;
  }
  .spark-dots i {
    display: block;
    width: 3.5px;
    height: 3.5px;
    border-radius: 999px;
    background: currentColor;
    opacity: 0.35;
  }
  @media (prefers-reduced-motion: no-preference) {
    .spark-dots i {
      animation: spark-dot-bounce 1.25s ease-in-out infinite;
    }
    .spark-dots i:nth-child(2) { animation-delay: 160ms; }
    .spark-dots i:nth-child(3) { animation-delay: 320ms; }
  }
  @keyframes spark-dot-bounce {
    0%, 70%, 100% { transform: translateY(0); opacity: 0.35; }
    35% { transform: translateY(-2.5px); opacity: 1; }
  }
  .card-feedback-sublabel {
    max-width: calc(100% - 28px);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--ink-secondary);
    font: 500 11px/1.3 var(--font-ui);
  }
  /* Distinct non-sci-fi matte generating themes: SVG drafting blueprint vs Image warm tonal wash vs Video filmstrip */
  [data-generating-theme] {
    position: relative;
    overflow: hidden;
  }
  [data-generating-theme="svg-blueprint"] {
    background:
      linear-gradient(90deg, rgba(145, 174, 224, 0.08) 1px, transparent 1px) 0 0 / 18px 18px,
      linear-gradient(0deg, rgba(145, 174, 224, 0.08) 1px, transparent 1px) 0 0 / 18px 18px,
      var(--mk-blue-bg, #232c3a) !important;
    border-color: var(--mk-blue-border, #435979) !important;
  }
  [data-generating-theme="svg-blueprint"] .card-feedback-logo {
    --waiting-color: var(--mk-blue-accent, #91aee0);
  }
  [data-generating-theme="image-wash"] {
    background: var(--card) !important;
    border-color: var(--select-soft) !important;
  }
  :root[data-theme="light"] [data-generating-theme="image-wash"] {
    background: #f5f9f9 !important;
  }
  [data-generating-theme="image-wash"] .card-feedback-logo {
    --waiting-color: var(--brand-accent);
  }
  [data-generating-theme="video-film"] {
    background:
      repeating-linear-gradient(90deg, rgba(213, 180, 125, 0.07) 0 12px, transparent 12px 24px),
      var(--mk-amber-bg, #332c22) !important;
    border-color: var(--mk-amber-border, #695639) !important;
  }
  [data-generating-theme="video-film"] .card-feedback-logo {
    --waiting-color: var(--mk-amber-accent, #d5b47d);
  }
  [data-generating-theme="svg-blueprint"]::after,
  [data-generating-theme="image-wash"]::after,
  [data-generating-theme="video-film"]::after {
    content: "";
    position: absolute;
    inset: 0;
    pointer-events: none;
    z-index: 1;
    transform: translateX(-100%);
  }
  [data-generating-theme="svg-blueprint"]::after {
    background: linear-gradient(108deg, transparent 25%, rgba(145, 174, 224, 0.14) 50%, transparent 75%);
  }
  [data-generating-theme="image-wash"]::after {
    background: linear-gradient(112deg, transparent 26%, rgba(21, 197, 206, 0.12) 50%, transparent 74%);
  }
  [data-generating-theme="video-film"]::after {
    background: linear-gradient(90deg, transparent 25%, rgba(213, 180, 125, 0.16) 50%, transparent 75%);
  }
  @media (prefers-reduced-motion: no-preference) {
    [data-generating-theme="svg-blueprint"][data-feedback-motion]::after,
    [data-generating-theme="image-wash"][data-feedback-motion]::after,
    [data-generating-theme="video-film"][data-feedback-motion]::after {
      animation: matte-card-sweep 2.6s ease-in-out infinite;
    }
    .canvas[data-camera-interacting] [data-generating-theme]::after,
    .canvas[data-stage-active] [data-generating-theme]::after {
      animation: none;
    }
  }
  @keyframes matte-card-sweep {
    0% { transform: translateX(-110%); }
    100% { transform: translateX(110%); }
  }

  /* Frameless Minimal Card Type Icons (SVG / Image / Stage / Video — no outer box border!) */
  .card-type-badge {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--ink-secondary);
    font: 600 10.5px/1 var(--font-ui);
    pointer-events: auto;
  }
  .card-type-badge[data-tone="blue"] { color: var(--brand-accent); }
  .card-type-badge[data-tone="green"] { color: var(--ink-secondary); }
  .card-type-badge[data-tone="plum"] { color: var(--ink-secondary); }
  .card-type-badge[data-tone="amber"] { color: var(--ink-secondary); }
  .artboard[data-selected="true"] .card-type-badge,
  .canvas-item[data-selected="true"] .card-type-badge {
    color: var(--brand-accent);
  }
  .canvas[data-hide-type-badges] .artboard-head .card-type-badge,
  .canvas[data-hide-type-badges] .item-card-head .card-type-badge {
    display: none;
  }

  /* Floating Top Header on Image & Stage Canvas Cards (mirrors .artboard-head cleanly) */
  .item-card-head {
    position: absolute;
    left: 0;
    bottom: calc(100% + 7px);
    display: inline-flex;
    align-items: center;
    justify-content: flex-start;
    gap: 6px;
    max-width: max(220px, calc(100% * var(--canvas-zoom, 1)));
    white-space: nowrap;
    color: var(--ink-secondary);
    font: 500 12px/1 var(--font-ui);
    pointer-events: none;
    transform-origin: left bottom;
    transform: scale(calc(1 / var(--canvas-zoom, 1)));
    transition: color var(--dur-1) var(--ease-out);
  }
  .canvas-item:hover .item-card-head { color: var(--ink-primary); }
  .canvas-item[data-selected="true"] .item-card-head { color: var(--select-stroke); }
  .item-card-head-left {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
  }
  .item-card-title {
    min-width: 0;
    max-width: 180px;
    overflow: hidden;
    text-overflow: ellipsis;
    font-weight: 600;
    pointer-events: auto;
    cursor: text;
    border-radius: 4px;
    padding: 1px 3px;
  }
  .item-card-title:hover { background: var(--fill-hover); }
  .item-card-meta {
    flex: none;
    color: var(--ink-tertiary);
    font: 500 11px/1.2 var(--font-mono);
    font-variant-numeric: tabular-nums;
    opacity: 0.65;
  }
  .item-card-status {
    flex: none;
    padding: 2px 6px;
    border-radius: 5px;
    font: 600 10px/1.1 var(--font-ui);
    border: 1px solid var(--line-ink);
    background: var(--card);
    color: var(--ink-secondary);
  }
  .item-card-status[data-tone="brand"],
  .item-card-status[data-tone="green"] {
    background: var(--select-soft);
    border-color: transparent;
    color: var(--brand-accent);
  }
  .item-card-status[data-tone="crimson"] {
    background: var(--mk-crimson-bg, #422d34);
    border-color: var(--mk-crimson-border, #6d4853);
    color: var(--mk-crimson-ink, #efc2cd);
  }
  .item-image-box[data-backdrop="checker"] {
    background-image:
      linear-gradient(45deg, var(--checker-b) 25%, transparent 25%),
      linear-gradient(-45deg, var(--checker-b) 25%, transparent 25%),
      linear-gradient(45deg, transparent 75%, var(--checker-b) 75%),
      linear-gradient(-45deg, transparent 75%, var(--checker-b) 75%);
    background-size: 16px 16px;
    background-position: 0 0, 0 8px, 8px -8px, -8px 0;
    background-color: var(--checker-a);
  }
  .item-image-box[data-backdrop="dark"] { background: #141416; }
  .item-image-box[data-backdrop="light"] { background: #f4f4f6; }

  .card-feedback-actions {
    display: flex;
    justify-content: center;
    gap: 4px;
    max-width: 100%;
    flex-wrap: wrap;
  }
  .canvas-import-preview {
    position: absolute;
    width: 200px;
    height: 100px;
    z-index: 9000;
    border-radius: 8px;
    background: var(--card);
    border: 1px solid var(--line-strong);
    pointer-events: none;
  }
  .canvas-import-preview .card-feedback-logo { height: 36px; }
  .batch-import-report {
    position: absolute;
    z-index: 12;
    left: 20px;
    bottom: 56px;
    max-width: min(80vw, 580px);
    padding: 6px 9px;
    border: 1px solid var(--line-ink);
    border-radius: 7px;
    background: var(--card);
    color: var(--ink-primary);
    font: 12px/1.45 var(--font-ui);
    overflow-wrap: anywhere;
  }
  .image-upload-preview {
    position: absolute !important;
    z-index: 1000;
    pointer-events: none;
  }
  .card-feedback-action {
    pointer-events: auto;
    flex: none;
    padding: 1px 6px;
    border: 1px solid var(--line-strong);
    border-radius: 5px;
    color: var(--ink-primary);
    background: var(--card);
    font: inherit;
    cursor: pointer;
  }
  .card-feedback-action:hover { background: var(--raised); }
  .artboard-head:has(.card-feedback:not([hidden])) :is(.artboard-meta, .artboard-kind, .qa-dot) {
    display: none;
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
    box-shadow: var(--chrome-shadow), inset 0 1px 0 rgba(255, 255, 255, 0.06);
    backdrop-filter: var(--chrome-blur);
    -webkit-backdrop-filter: var(--chrome-blur);
  }
  :root[data-theme="light"] .chrome {
    box-shadow: var(--chrome-shadow), inset 0 1px 0 rgba(255, 255, 255, 0.72);
  }
  [data-copied="true"] {
    color: var(--ok-ink) !important;
    border-color: rgba(63, 185, 124, 0.36) !important;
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
    max-width: clamp(68px, 12vw, 156px);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .canvas-feedback-status {
    display: inline-flex;
    align-items: center;
    flex: 0 1 auto;
    min-width: 0;
    max-width: min(28vw, 218px);
    white-space: nowrap;
  }
  .canvas-feedback-status:empty,
  .canvas-feedback-status:has(> .card-feedback[hidden]) {
    display: none;
  }
  .canvas-feedback-status[data-state="saved"],
  .canvas-feedback-status[data-state="saving"] {
    flex: 0 0 auto;
  }
  .canvas-feedback-status > .card-feedback[data-centered] {
    position: static;
    flex-direction: row;
    justify-content: flex-start;
    gap: 4px;
    overflow: hidden;
    text-align: left;
    font-size: 11px;
    white-space: nowrap;
  }
  .canvas-feedback-status > .card-feedback[data-centered] > .card-feedback-logo {
    width: 18px;
    height: 16px;
  }
  .canvas-feedback-status > .card-feedback[data-centered] .card-feedback-label-row {
    max-width: 100%;
  }
  .canvas-feedback-status .card-feedback-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    pointer-events: auto;
  }
  .canvas-feedback-status .card-feedback-actions { flex: none; }
  .artboard[data-activity] > .artboard-frame::after {
    content: "";
    position: absolute;
    inset: 0;
    z-index: 2;
    pointer-events: none;
    border: calc(1px / var(--canvas-zoom, 1)) solid var(--select-stroke);
    border-radius: inherit;
    box-shadow: 0 0 calc(14px / var(--canvas-zoom, 1)) rgba(90, 172, 254, 0.22);
    transition: opacity 220ms var(--ease-out);
  }
  .artboard[data-activity="done"] > .artboard-frame::after {
    border-color: rgba(63, 185, 124, 0.78);
    box-shadow: 0 0 calc(14px / var(--canvas-zoom, 1)) rgba(63, 185, 124, 0.22);
  }
  .artboard[data-activity="failed"] > .artboard-frame::after {
    border-color: rgba(240, 117, 110, 0.85);
    box-shadow: 0 0 calc(14px / var(--canvas-zoom, 1)) rgba(240, 117, 110, 0.24);
  }
  .artboard[data-activity="cancelled"] > .artboard-frame::after {
    border-color: rgba(245, 158, 11, 0.75);
    box-shadow: 0 0 calc(12px / var(--canvas-zoom, 1)) rgba(245, 158, 11, 0.18);
  }
  .artboard-head .card-feedback-label { pointer-events: auto; }
  .artboard-head .card-feedback-actions { flex: none; }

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
    font: 400 11px/1.35 var(--font-mono);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* ── Quiet Bottom Micro-Toast ──────────────────────────────────────────── */
  .toast {
    position: absolute;
    bottom: 20px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 45;
    max-width: min(440px, calc(100vw - 32px));
    padding: 6px 13px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 500;
    letter-spacing: 0.01em;
    color: var(--ink-primary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.24), inset 0 1px 0 rgba(255, 255, 255, 0.06);
    animation: toast-rise 140ms var(--ease-out) both;
  }
  .canvas[data-tools-dock="bottom"] .toast { bottom: 78px; }
  .canvas[data-tools-dock="bottom"]:has(.tool-options-bar:not([hidden])) .toast { bottom: 126px; }
  .toast[data-tone="error"] {
    color: var(--danger-ink);
    border-color: rgba(240, 117, 110, 0.38);
  }
  @keyframes toast-rise {
    from { opacity: 0; transform: translate(-50%, 6px); }
    to { opacity: 1; transform: translate(-50%, 0); }
  }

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
    max-width: calc(100vw - 24px);
    overflow-x: auto;
    scrollbar-width: none;
    height: 38px;
    padding: 4px;
    border-radius: 999px;
    will-change: transform;
  }
  .selection-bar::-webkit-scrollbar { display: none; }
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
  .zoom [aria-expanded="true"] { background: var(--fill-selected); color: var(--ink-emphasis); }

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
    grid-auto-flow: column;
    grid-auto-columns: minmax(0, 1fr);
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
    font: 500 11px/1 var(--font-mono);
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
    font: 500 10px/1 var(--font-mono);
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
    font: 500 11px/1 var(--font-mono);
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
    font: 500 10.5px/1 var(--font-mono);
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
    background: var(--action-bg);
    border-color: transparent;
    color: var(--action-ink);
  }
  .toggle-pill[aria-pressed="true"]::before {
    border-color: var(--action-ink);
    background: var(--action-ink);
    box-shadow: none;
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
    border-color: transparent;
    color: var(--action-ink);
    background: var(--action-bg);
  }
  .action-btn:hover { background: var(--fill-hover); color: var(--ink-emphasis); border-color: var(--line-strong); }
  .action-btn.accent:hover { background: var(--action-bg); color: var(--action-ink); opacity: 0.9; }
  .action-btn:active { transform: scale(0.96); }
  .action-btn[data-flash="true"] {
    border-color: var(--line-strong);
    background: var(--fill-selected);
    color: var(--ink-emphasis);
    box-shadow: 0 0 0 2px var(--fill-selected);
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
    font: 500 10px/1 var(--font-mono);
    cursor: pointer;
    transition: background var(--dur-1), color var(--dur-1), border-color var(--dur-1);
  }
  .snap-chip:hover { color: var(--ink-emphasis); background: var(--fill-hover); }
  .snap-chip[aria-pressed="true"] {
    color: var(--action-ink);
    border-color: transparent;
    background: var(--action-bg);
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
    border-color: transparent;
    background: var(--action-bg);
    color: var(--action-ink);
  }
  .segment-btn[aria-pressed="true"] .segment-mode,
  .segment-btn[aria-pressed="true"] .segment-ms {
    color: var(--action-ink);
    opacity: 0.72;
  }
  .segment-btn[data-flash="true"] {
    box-shadow: 0 0 0 2px var(--fill-selected);
  }
  .segment-mode {
    color: var(--ink-secondary);
    font-size: 11px;
  }
  .segment-ms {
    color: var(--ink-tertiary);
    font: 400 9.5px/1 var(--font-mono);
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
    accent-color: var(--control-accent);
    margin: 0;
  }
  .slider-val {
    text-align: right;
    font: 500 11px/1 var(--font-mono);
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

  .qa-summary-badge[data-tone="muted"] { color: var(--ink-tertiary); }
  .qa-diag {
    border-bottom: 1px solid var(--line-ink);
  }
  .qa-diag-summary {
    list-style: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-height: 36px;
    padding: 6px 12px;
    cursor: pointer;
    user-select: none;
    transition: background var(--dur-1);
  }
  .qa-diag-summary::-webkit-details-marker { display: none; }
  .qa-diag-summary:hover { background: var(--fill-soft); }
  .qa-diag-meta {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .qa-diag-chevron {
    flex: none;
    width: 12px;
    height: 12px;
    color: var(--ink-tertiary);
    transition: transform 140ms var(--ease-out), color var(--dur-1);
  }
  .qa-diag[open] .qa-diag-chevron {
    transform: rotate(90deg);
    color: var(--ink-secondary);
  }
  .qa-diag-dot {
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: 999px;
    background: var(--warn-ink);
  }
  .qa-diag-dot[data-tone="fail"] { background: var(--danger-ink); }
  .qa-diag-count {
    flex: none;
    font: 500 11.5px/1 var(--font-ui);
    color: var(--ink-emphasis);
    white-space: nowrap;
  }
  .qa-diag-preview {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font: 400 11px/1.2 var(--font-ui);
    color: var(--ink-tertiary);
  }
  .qa-prompt-copy-btn {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 22px;
    padding: 0 8px;
    border: 1px solid var(--line-strong);
    border-radius: 6px;
    background: var(--fill-soft);
    color: var(--ink-primary);
    font: 500 11px/1 var(--font-ui);
    cursor: pointer;
    white-space: nowrap;
    transition: background var(--dur-1), border-color var(--dur-1), color var(--dur-1);
  }
  .qa-prompt-copy-btn:hover {
    background: var(--action-bg);
    border-color: var(--action-bg);
    color: var(--action-ink);
  }
  .qa-prompt-copy-btn svg {
    width: 11px;
    height: 11px;
    flex: none;
  }
  .qa-diag-list {
    max-height: 210px;
    overflow-y: auto;
    border-top: 1px solid var(--line-ink);
    background: var(--page);
    scrollbar-width: thin;
    scrollbar-color: var(--line-strong) transparent;
  }
  .qa-diag-list::-webkit-scrollbar { width: 5px; }
  .qa-diag-list::-webkit-scrollbar-track { background: transparent; }
  .qa-diag-list::-webkit-scrollbar-thumb { background: var(--line-strong); border-radius: 999px; }
  .qa-diag-item {
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding: 8px 12px 8px 14px;
    border-bottom: 1px solid var(--line-ink);
  }
  .qa-diag-item:last-child { border-bottom: 0; }
  .qa-diag-item-head {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .qa-diag-item-title {
    flex: 1;
    min-width: 0;
    font: 500 11.5px/1.35 var(--font-ui);
    color: var(--ink-emphasis);
  }
  .qa-diag-item-why {
    padding-left: 12px;
    font: 400 11px/1.45 var(--font-ui);
    color: var(--ink-secondary);
  }
  .qa-diag-item-copy {
    flex: none;
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    padding: 0;
    border: 0;
    border-radius: 5px;
    background: transparent;
    color: var(--ink-tertiary);
    cursor: pointer;
    opacity: 0.55;
    transition: opacity var(--dur-1), background var(--dur-1), color var(--dur-1);
  }
  .qa-diag-item:hover .qa-diag-item-copy { opacity: 1; }
  .qa-diag-item-copy:hover {
    background: var(--fill-hover);
    color: var(--ink-emphasis);
  }
  .qa-diag-item-copy svg { width: 12px; height: 12px; }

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
    font: 500 10.5px/1 var(--font-mono);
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
    background: var(--fill-soft);
  }
  .layer-node[data-selected="true"] {
    background: var(--fill-selected);
    border-color: var(--line-strong);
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
    display: none;
    align-items: center;
    gap: 1px;
    opacity: 0;
    transition: opacity var(--dur-1);
  }
  .layer-node:hover .layer-row-mini-ops,
  .layer-node[data-selected="true"] .layer-row-mini-ops {
    display: inline-flex;
    opacity: 1;
  }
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
    font: 500 11px/1 var(--font-mono);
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
    font: 500 9px/1.3 var(--font-mono);
  }
  .layer-search-input {
    height: 30px;
    padding: 0 10px;
    font-size: 11px;
  }
  .layer-node input[type="checkbox"] {
    margin: 0;
    accent-color: var(--control-accent);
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
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--ink-tertiary);
    font: 400 10px/1 var(--font-mono);
  }
  .layer-solo-btn {
    flex: none;
    display: none;
    align-items: center;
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
  .layer-solo-btn[aria-pressed="true"] {
    display: inline-flex;
    opacity: 1;
  }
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
  .layer-row-sub { flex: none; color: var(--ink-tertiary); font: 500 10px/1 var(--font-mono); }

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
  .project-svg-dir { font: 400 10px/1.2 var(--font-mono); color: var(--ink-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .project-svg-size { flex: none; color: var(--ink-tertiary); font: 400 11px/1 var(--font-mono); }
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
    font: 600 10px/1.2 var(--font-mono);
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
    accent-color: var(--control-accent);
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
    font: 500 11px/1 var(--font-mono);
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
    font: 600 10px/1.2 var(--font-mono);
    text-align: center;
  }

  /* ── Canvas Settings Popover (Anchored Above Bottom-Right Zoom Pill) ───── */
  @keyframes settings-pop-up {
    from { opacity: 0; transform: translateY(8px) scale(0.97); }
    to { opacity: 1; transform: translateY(0) scale(1); }
  }
  .canvas-settings-popover {
    left: auto;
    right: 16px;
    bottom: 64px;
    transform: none;
    width: min(304px, calc(100vw - 32px));
    border-radius: 16px;
    transform-origin: bottom right;
    animation: settings-pop-up 170ms var(--ease-out) both;
  }
  .canvas-settings-popover .popover-head {
    padding: 10px 10px 9px 14px;
  }
  .canvas-settings-body {
    padding: 12px 14px 14px;
    gap: 10px;
  }
  .canvas-settings-section {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .canvas-settings-label {
    font-size: 11px;
    font-weight: 500;
    letter-spacing: 0.02em;
    color: var(--ink-secondary);
  }
  /* ── Custom Background Tint Picker ─────────────────────────────────────── */
  .bg-color-section {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding-top: 2px;
  }
  .bg-color-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .bg-color-meta {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .bg-color-hex {
    font: 500 10.5px/1 var(--font-mono);
    letter-spacing: 0.03em;
    color: var(--ink-tertiary);
    font-variant-numeric: tabular-nums;
  }
  .bg-color-reset {
    border: 0;
    padding: 2px 6px;
    border-radius: 6px;
    background: var(--fill-soft);
    color: var(--ink-secondary);
    font: 500 10.5px/1.2 var(--font-ui);
    cursor: pointer;
    transition: background var(--dur-1), color var(--dur-1);
  }
  .bg-color-reset:hover {
    background: var(--fill-hover);
    color: var(--ink-emphasis);
  }
  .bg-swatch-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .bg-swatch-btn {
    position: relative;
    width: 22px;
    height: 22px;
    padding: 0;
    border: 1.5px solid rgba(255, 255, 255, 0.16);
    border-radius: 999px;
    background: var(--swatch);
    cursor: pointer;
    box-shadow: inset 0 1px 1px rgba(255, 255, 255, 0.25);
    transition: transform var(--dur-1) var(--ease-out), box-shadow var(--dur-1), border-color var(--dur-1);
  }
  :root[data-theme="light"] .bg-swatch-btn {
    border-color: rgba(0, 0, 0, 0.12);
  }
  .bg-swatch-btn:hover { transform: scale(1.1); }
  .bg-swatch-btn:active { transform: scale(0.94); }
  .bg-swatch-btn[aria-pressed="true"] {
    border-color: #ffffff;
    box-shadow: 0 0 0 2px var(--select-stroke), 0 3px 10px -2px rgba(0, 0, 0, 0.45);
  }
  :root[data-theme="light"] .bg-swatch-btn[aria-pressed="true"] {
    border-color: #ffffff;
    box-shadow: 0 0 0 2px var(--select-stroke), 0 2px 8px -2px rgba(0, 0, 0, 0.2);
  }
  .bg-color-picker {
    position: relative;
    margin-left: auto;
    width: 24px;
    height: 24px;
    border-radius: 999px;
    padding: 2px;
    background: conic-gradient(from 0deg, #ff6b8b, #f5b942, #3dd6a5, #5884e0, #a774f0, #ff6b8b);
    display: grid;
    place-items: center;
    cursor: pointer;
    transition: transform var(--dur-1) var(--ease-out), box-shadow var(--dur-1);
  }
  .bg-color-picker:hover { transform: scale(1.08); }
  .bg-color-picker[data-custom-active="true"] {
    box-shadow: 0 0 0 2px var(--select-stroke);
  }
  .bg-color-picker-dot {
    width: 100%;
    height: 100%;
    border-radius: 999px;
    border: 1.5px solid var(--chrome-solid);
    display: block;
  }
  .bg-color-picker input[type="color"] {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    opacity: 0;
    cursor: pointer;
    border: 0;
    padding: 0;
  }

  /* ── Sleek Pill Switch Inside Canvas Settings ──────────────────────────── */
  .canvas-performance-option {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    border-top: 1px solid var(--line-ink);
    padding-top: 10px;
    color: var(--ink-primary);
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    user-select: none;
  }
  .canvas-performance-option-label {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .canvas-performance-option small {
    padding: 1px 5px;
    border-radius: 5px;
    background: var(--fill-soft);
    border: 1px solid var(--line-ink);
    color: var(--ink-tertiary);
    font: 500 10px/1.3 var(--font-mono);
  }
  .perf-switch {
    position: relative;
    display: inline-flex;
    align-items: center;
    width: 32px;
    height: 18px;
    flex: none;
  }
  .perf-switch input {
    position: absolute;
    inset: 0;
    margin: 0;
    opacity: 0;
    cursor: pointer;
  }
  .perf-switch-track {
    width: 100%;
    height: 100%;
    border-radius: 999px;
    background: var(--fill-selected);
    border: 1px solid var(--line-strong);
    transition: background var(--dur-1) var(--ease-out), border-color var(--dur-1);
    position: relative;
  }
  .perf-switch-track::after {
    content: "";
    position: absolute;
    top: 2px;
    left: 2px;
    width: 12px;
    height: 12px;
    border-radius: 999px;
    background: var(--ink-secondary);
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.35);
    transition: transform 180ms var(--ease-spring), background var(--dur-1);
  }
  .perf-switch input:checked + .perf-switch-track {
    background: var(--select-stroke);
    border-color: transparent;
  }
  .perf-switch input:checked + .perf-switch-track::after {
    transform: translateX(14px);
    background: #ffffff;
  }
  .perf-switch input:focus-visible + .perf-switch-track {
    box-shadow: 0 0 0 2px var(--select-soft);
  }

  /* ── Draggable Glanceable Performance HUD ──────────────────────────────── */
  .canvas-performance-panel {
    --perf-tone: var(--ink-tertiary);
    position: absolute;
    z-index: 92;
    bottom: 62px;
    left: 16px;
    width: min(292px, calc(100vw - 32px));
    border-radius: 14px;
    overflow: hidden;
    user-select: none;
    transition: box-shadow var(--dur-1) var(--ease-out);
  }
  .canvas-performance-panel[data-health="good"] { --perf-tone: var(--ok-ink); }
  .canvas-performance-panel[data-health="warn"] { --perf-tone: var(--warn-ink); }
  .canvas-performance-panel[data-health="bad"] { --perf-tone: var(--danger-ink); }
  .canvas-performance-panel[data-dragging="true"] {
    box-shadow: var(--lift-shadow);
    cursor: grabbing;
  }
  .canvas-performance-panel[data-compact="true"] {
    width: auto;
    min-width: 218px;
    border-radius: 999px;
  }
  .canvas-performance-panel[data-compact="true"] .perf-body { display: none; }
  .canvas-performance-panel[data-compact="true"] .perf-head {
    border-bottom: 0;
    padding: 5px 6px 5px 11px;
  }
  .canvas-performance-panel[data-compact="true"] .perf-head h2,
  .canvas-performance-panel[data-compact="true"] .perf-state-pill,
  .canvas-performance-panel[data-compact="true"] #canvas-performance-clear { display: none; }
  .canvas-performance-panel[data-compact="true"] .perf-compact-readout { display: inline-flex; }

  .perf-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 7px 8px 7px 12px;
    border-bottom: 1px solid var(--line-ink);
    cursor: grab;
    touch-action: none;
  }
  .canvas-performance-panel[data-dragging="true"] .perf-head { cursor: grabbing; }
  .perf-head-left {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
  }
  .perf-dot {
    width: 7px;
    height: 7px;
    border-radius: 999px;
    flex: none;
    background: var(--perf-tone);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--perf-tone) 22%, transparent);
  }
  .perf-head h2 {
    margin: 0;
    font-size: 12px;
    font-weight: 600;
    color: var(--ink-emphasis);
    white-space: nowrap;
  }
  .perf-state-pill {
    padding: 1px 6px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--perf-tone) 15%, transparent);
    color: var(--perf-tone);
    font: 600 10px/1.4 var(--font-ui);
    white-space: nowrap;
  }
  .perf-compact-readout {
    display: none;
    align-items: center;
    color: var(--ink-emphasis);
    font: 600 11.5px/1 var(--font-mono);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .perf-head-actions {
    display: flex;
    align-items: center;
    gap: 2px;
    flex: none;
  }
  .perf-icon-btn {
    width: 24px;
    height: 24px;
    border: 0;
    border-radius: 7px;
    background: transparent;
    color: var(--ink-secondary);
    display: grid;
    place-items: center;
    cursor: pointer;
    transition: background var(--dur-1), color var(--dur-1);
  }
  .perf-icon-btn > svg { width: 13px; height: 13px; }
  .perf-icon-btn:hover { background: var(--fill-hover); color: var(--ink-emphasis); }
  .perf-icon-btn[aria-pressed="true"] {
    background: var(--fill-selected);
    color: var(--ink-emphasis);
  }

  .perf-body {
    display: flex;
    flex-direction: column;
  }
  .perf-hero {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 12px;
    background: var(--fill-soft);
    border-bottom: 1px solid var(--line-ink);
  }
  .perf-fps-block {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
    flex: 1;
  }
  .perf-fps-line {
    display: flex;
    align-items: baseline;
    gap: 4px;
  }
  .perf-fps-num {
    font: 650 23px/1 var(--font-mono);
    font-variant-numeric: tabular-nums;
    color: var(--ink-emphasis);
    letter-spacing: -0.03em;
  }
  .perf-fps-unit {
    font: 600 10px/1 var(--font-mono);
    letter-spacing: 0.06em;
    color: var(--ink-tertiary);
  }
  .perf-spark {
    display: flex;
    align-items: flex-end;
    gap: 2px;
    height: 18px;
    width: 100%;
  }
  .perf-spark-bar {
    flex: 1;
    min-width: 2px;
    border-radius: 1.5px;
    background: var(--line-strong);
    transition: height 180ms var(--ease-out);
  }
  .perf-spark-bar[data-level="good"] { background: var(--ok-ink); opacity: 0.85; }
  .perf-spark-bar[data-level="warn"] { background: var(--warn-ink); opacity: 0.9; }
  .perf-spark-bar[data-level="bad"] { background: var(--danger-ink); }

  .perf-stats-grid {
    display: grid;
    grid-template-columns: 1fr;
    gap: 5px;
    flex: none;
    min-width: 82px;
  }
  .perf-stat-cell {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 4px 8px;
    border-radius: 8px;
    background: var(--chrome-surface);
    border: 1px solid var(--line-ink);
  }
  .perf-stat-key {
    font: 500 10px/1 var(--font-ui);
    color: var(--ink-tertiary);
  }
  .perf-stat-val {
    font: 600 11px/1 var(--font-mono);
    font-variant-numeric: tabular-nums;
    color: var(--ink-emphasis);
  }

  .perf-iframe-pill {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 12px;
    border-bottom: 1px solid var(--line-ink);
    font-size: 11px;
    color: var(--ink-primary);
  }
  .perf-iframe-pill[data-health="good"] { --perf-tone: var(--ok-ink); }
  .perf-iframe-pill[data-health="warn"] { --perf-tone: var(--warn-ink); }
  .perf-iframe-pill[data-health="bad"] { --perf-tone: var(--danger-ink); }
  .perf-iframe-title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 500;
  }
  .perf-iframe-metric {
    flex: none;
    font: 500 10.5px/1 var(--font-mono);
    font-variant-numeric: tabular-nums;
    color: var(--ink-secondary);
  }

  .perf-section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 7px 12px 3px;
    font-size: 10.5px;
    font-weight: 600;
    letter-spacing: 0.02em;
    color: var(--ink-tertiary);
  }
  .perf-section-unit {
    font-family: var(--font-mono);
    font-weight: 500;
  }
  .canvas-performance-activities {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 2px 8px 8px;
    max-height: min(174px, 32vh);
    overflow: auto;
  }
  .perf-empty {
    padding: 14px 8px;
    text-align: center;
    font-size: 11px;
    color: var(--ink-tertiary);
  }
  .perf-row {
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding: 5px 6px;
    border-radius: 8px;
    transition: background var(--dur-1);
  }
  .perf-row:hover { background: var(--fill-soft); }
  .perf-row-top {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
  }
  .perf-row-label {
    display: flex;
    align-items: baseline;
    gap: 5px;
    min-width: 0;
    overflow: hidden;
  }
  .perf-row-act {
    flex: none;
    font-size: 11.5px;
    font-weight: 500;
    color: var(--ink-primary);
  }
  .perf-row-target {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 10.5px;
    color: var(--ink-tertiary);
  }
  .perf-row-val {
    flex: none;
    font: 600 11px/1 var(--font-mono);
    font-variant-numeric: tabular-nums;
    color: var(--ink-secondary);
  }
  .perf-row[data-level="warn"] .perf-row-val { color: var(--warn-ink); }
  .perf-row[data-level="bad"] .perf-row-val { color: var(--danger-ink); }
  .perf-bar-track {
    width: 100%;
    height: 2px;
    border-radius: 999px;
    background: var(--fill-hover);
    overflow: hidden;
  }
  .perf-bar-fill {
    display: block;
    height: 100%;
    border-radius: 999px;
    background: var(--ok-ink);
    opacity: 0.72;
  }
  .perf-row[data-level="warn"] .perf-bar-fill { background: var(--warn-ink); opacity: 0.9; }
  .perf-row[data-level="bad"] .perf-bar-fill { background: var(--danger-ink); opacity: 1; }
  .bg-preset-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
  }
  .bg-preset-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--ink-secondary);
    cursor: pointer;
    transition: color var(--dur-1) var(--ease-out), transform var(--dur-1) var(--ease-out);
  }
  .bg-preset-card:hover {
    color: var(--ink-emphasis);
    transform: translateY(-1px);
  }
  .bg-preset-card:active { transform: scale(0.975); }
  .bg-preset-card:focus-visible { outline: none; }
  .bg-preset-card:focus-visible .bg-preset-thumb {
    box-shadow: 0 0 0 2px var(--select-stroke);
  }
  .bg-preset-thumb {
    position: relative;
    width: 100%;
    aspect-ratio: 4 / 3;
    border-radius: 10px;
    border: 1px solid var(--line-strong);
    overflow: hidden;
    display: grid;
    place-items: center;
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06);
    transition: border-color var(--dur-1) var(--ease-out), box-shadow var(--dur-1) var(--ease-out);
  }
  .bg-preset-card:hover .bg-preset-thumb {
    border-color: rgba(255, 255, 255, 0.28);
  }
  :root[data-theme="light"] .bg-preset-card:hover .bg-preset-thumb {
    border-color: rgba(0, 0, 0, 0.24);
  }
  .bg-preset-card[aria-checked="true"] {
    color: var(--ink-emphasis);
  }
  .bg-preset-card[aria-checked="true"] .bg-preset-thumb {
    border-color: var(--select-stroke);
    box-shadow:
      0 0 0 1px var(--select-stroke),
      0 6px 16px -6px rgba(76, 141, 246, 0.42);
  }
  .bg-preview-card {
    width: 44%;
    height: 46%;
    border-radius: 4px;
    background: rgba(255, 255, 255, 0.09);
    border: 1px solid rgba(255, 255, 255, 0.14);
    box-shadow: 0 4px 10px -2px rgba(0, 0, 0, 0.45);
  }
  :root[data-theme="light"] .bg-preview-card {
    background: rgba(255, 255, 255, 0.92);
    border: 1px solid rgba(0, 0, 0, 0.08);
    box-shadow: 0 3px 8px -2px rgba(0, 0, 0, 0.14);
  }
  .bg-preset-check {
    position: absolute;
    top: 5px;
    right: 5px;
    width: 15px;
    height: 15px;
    border-radius: 999px;
    background: var(--select-stroke);
    color: #ffffff;
    display: grid;
    place-items: center;
    opacity: 0;
    transform: scale(0.72);
    transition: opacity var(--dur-1) var(--ease-out), transform var(--dur-1) var(--ease-spring);
  }
  .bg-preset-check > svg { width: 9px; height: 9px; }
  .bg-preset-card[aria-checked="true"] .bg-preset-check {
    opacity: 1;
    transform: scale(1);
  }
  .bg-preset-name {
    font-size: 11.5px;
    font-weight: 500;
    line-height: 1.2;
    letter-spacing: 0.01em;
  }
  .bg-preset-card[aria-checked="true"] .bg-preset-name {
    font-weight: 600;
  }

  /* Live miniature previews matching each canvas background */
  .bg-preset-thumb[data-preview="dots"] {
    background-color: #141415;
    background-image: radial-gradient(circle, rgba(255, 255, 255, 0.18) 0.85px, transparent 1px);
    background-size: 9px 9px;
  }
  :root[data-theme="light"] .bg-preset-thumb[data-preview="dots"] {
    background-color: #f4f4f5;
    background-image: radial-gradient(circle, rgba(0, 0, 0, 0.18) 0.85px, transparent 1px);
  }
  .bg-preset-thumb[data-preview="studio"] {
    background-color: var(--studio-base-dark, #101218);
    background-image:
      radial-gradient(circle, rgba(var(--studio-dot-dark, 186, 206, 255), 0.25) 0.85px, transparent 1px),
      radial-gradient(ellipse 90% 80% at 18% 12%, rgba(var(--studio-glow-a, 88, 132, 224), 0.38), transparent 68%),
      radial-gradient(ellipse 85% 75% at 88% 92%, rgba(var(--studio-glow-b, 152, 114, 214), 0.3), transparent 68%);
    background-size: 11px 11px, 100% 100%, 100% 100%;
  }
  :root[data-theme="light"] .bg-preset-thumb[data-preview="studio"] {
    background-color: var(--studio-base-light, #f5f4f0);
    background-image:
      radial-gradient(circle, rgba(var(--studio-dot-light, 54, 72, 108), 0.2) 0.85px, transparent 1px),
      radial-gradient(ellipse 90% 80% at 18% 12%, rgba(var(--studio-glow-a, 114, 160, 236), 0.36), transparent 68%),
      radial-gradient(ellipse 85% 75% at 88% 92%, rgba(var(--studio-glow-b, 226, 174, 128), 0.32), transparent 68%);
    background-size: 11px 11px, 100% 100%, 100% 100%;
  }
  .bg-preset-thumb[data-preview="blueprint"] {
    background-color: var(--bp-base-dark, #0e131b);
    background-image:
      linear-gradient(to right, rgba(var(--bp-line-dark, 148, 188, 248), 0.23) 1px, transparent 1px),
      linear-gradient(to bottom, rgba(var(--bp-line-dark, 148, 188, 248), 0.23) 1px, transparent 1px),
      linear-gradient(to right, rgba(var(--bp-line-dark, 148, 188, 248), 0.08) 1px, transparent 1px),
      linear-gradient(to bottom, rgba(var(--bp-line-dark, 148, 188, 248), 0.08) 1px, transparent 1px),
      radial-gradient(ellipse 85% 75% at 50% 44%, rgba(var(--bp-glow, 66, 114, 188), 0.28), transparent 100%);
    background-size: 20px 20px, 20px 20px, 5px 5px, 5px 5px, 100% 100%;
  }
  :root[data-theme="light"] .bg-preset-thumb[data-preview="blueprint"] {
    background-color: var(--bp-base-light, #f6f5ef);
    background-image:
      linear-gradient(to right, rgba(var(--bp-line-light, 42, 74, 120), 0.19) 1px, transparent 1px),
      linear-gradient(to bottom, rgba(var(--bp-line-light, 42, 74, 120), 0.19) 1px, transparent 1px),
      linear-gradient(to right, rgba(var(--bp-line-light, 42, 74, 120), 0.075) 1px, transparent 1px),
      linear-gradient(to bottom, rgba(var(--bp-line-light, 42, 74, 120), 0.075) 1px, transparent 1px);
    background-size: 20px 20px, 20px 20px, 5px 5px, 5px 5px;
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
    background: var(--chrome-solid);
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
  .stroke-width-options .seg-btn { display: grid; place-items: center; }
  .stroke-width-options svg { width: 16px; height: 16px; }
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
  .canvas[data-tools-dock="top"] .tool-options-bar {
    bottom: auto;
    top: 74px;
    left: 50%;
    right: auto;
    transform: translateX(-50%);
  }
  .canvas[data-tools-dock="left"] .tool-options-bar {
    left: 74px;
    right: auto;
    top: 50%;
    bottom: auto;
    transform: translateY(-50%);
    flex-direction: column;
    align-items: center;
    padding: 8px 6px;
    border-radius: 16px;
    max-width: 152px;
    max-height: calc(100vh - 140px);
    overflow-y: auto;
    animation: dock-slide-right 140ms var(--ease-out) both;
  }
  .canvas[data-tools-dock="right"] .tool-options-bar {
    right: 74px;
    left: auto;
    top: 50%;
    bottom: auto;
    transform: translateY(-50%);
    flex-direction: column;
    align-items: center;
    padding: 8px 6px;
    border-radius: 16px;
    max-width: 152px;
    max-height: calc(100vh - 140px);
    overflow-y: auto;
    animation: dock-slide-left 140ms var(--ease-out) both;
  }
  .canvas[data-tools-dock="left"] .tool-options-bar .separator,
  .canvas[data-tools-dock="right"] .tool-options-bar .separator {
    width: 20px;
    height: 1px;
    margin: 2px 0;
  }
  .canvas[data-tools-dock="left"] .tool-options-bar .seg-group,
  .canvas[data-tools-dock="right"] .tool-options-bar .seg-group {
    flex-direction: column;
  }
  .canvas[data-tools-dock="left"] .tool-options-bar .stamp-chip-btn,
  .canvas[data-tools-dock="right"] .tool-options-bar .stamp-chip-btn {
    width: 100%;
    justify-content: flex-start;
  }
  @keyframes dock-slide-right {
    from { opacity: 0; transform: translate(-6px, -50%); }
    to { opacity: 1; transform: translate(0, -50%); }
  }
  @keyframes dock-slide-left {
    from { opacity: 0; transform: translate(6px, -50%); }
    to { opacity: 1; transform: translate(0, -50%); }
  }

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
    --grp-accent: var(--select-stroke);
    position: absolute;
    pointer-events: none;
    border: calc(1.2px / var(--canvas-zoom, 1)) dashed var(--grp-accent);
    border-radius: calc(10px / var(--canvas-zoom, 1));
    background: color-mix(in srgb, var(--grp-accent) 5%, transparent);
    z-index: 4;
    transition: border-color 120ms ease, background-color 120ms ease;
  }
  .group-outline-box[data-selected="true"] {
    border-style: solid;
    border-width: calc(1.5px / var(--canvas-zoom, 1));
    background: color-mix(in srgb, var(--grp-accent) 8%, transparent);
    z-index: 15;
  }
  .group-outline-box[data-wire-snap="true"] {
    border-style: solid;
    box-shadow: 0 0 0 calc(2px / var(--canvas-zoom, 1)) var(--grp-accent);
  }
  .group-outline-tag {
    position: absolute;
    left: 0;
    bottom: calc(100% + calc(5px / var(--canvas-zoom, 1)));
    transform: scale(calc(1 / var(--canvas-zoom, 1)));
    transform-origin: bottom left;
    display: inline-flex;
    align-items: center;
    box-sizing: border-box;
    max-width: calc(100% * var(--canvas-zoom, 1));
    overflow: hidden;
    text-overflow: ellipsis;
    padding: 3px 9px;
    border: 1px solid var(--grp-accent);
    border-radius: 6px;
    background: var(--chrome-solid);
    color: var(--ink-emphasis);
    font: 600 10.5px/1.15 var(--font-ui);
    white-space: nowrap;
    pointer-events: auto;
    cursor: pointer;
  }
  .group-outline-box[data-selected="true"] .group-outline-tag,
  .group-outline-tag:hover {
    background: var(--grp-accent);
    color: #ffffff;
  }
  .group-rename-input {
    position: absolute;
    left: 0;
    bottom: calc(100% + calc(5px / var(--canvas-zoom, 1)));
    transform: scale(calc(1 / var(--canvas-zoom, 1)));
    transform-origin: bottom left;
    height: 22px;
    min-width: 110px;
    padding: 0 7px;
    border: 1px solid var(--grp-accent);
    border-radius: 6px;
    background: var(--chrome-solid);
    color: var(--ink-emphasis);
    font: 600 11px/1 var(--font-ui);
    outline: none;
    pointer-events: auto;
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
    accent-color: var(--control-accent);
  }
  .ps-opacity-val {
    flex: none;
    width: 30px;
    text-align: right;
    font: 500 10px/1 var(--font-mono);
    color: var(--ink-emphasis);
  }
  .part-group-row {
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 4px 6px;
    border-radius: 8px;
    background: var(--fill-soft);
    border: 1px solid transparent;
    cursor: pointer;
    transition: background var(--dur-1), border-color var(--dur-1);
  }
  .part-group-row:hover { background: var(--fill-hover); }
  .part-group-row[data-active="true"] { border-color: var(--line-strong); background: var(--fill-selected); }
  .part-group-row[data-drop-target="true"],
  .part-flat-row[data-drop-target="true"],
  .part-root-dropzone[data-drop-target="true"] {
    border-color: var(--select-stroke);
    background: rgba(76, 141, 246, 0.16);
  }
  .part-group-icon {
    flex: none;
    width: 15px;
    height: 15px;
    color: var(--ink-secondary);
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
    background: var(--fill-selected);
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
    font: 500 10px/1 var(--font-mono);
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
    background: rgba(8, 8, 10, 0.72);
    backdrop-filter: blur(10px);
  }
  .modal-backdrop[hidden] { display: none; }
  .modal-card {
    position: relative;
    display: flex;
    flex-direction: column;
    border-radius: 14px;
    overflow: hidden;
    background: var(--chrome-solid);
    color: var(--ink-primary);
    border: 1px solid var(--line-strong);
    box-shadow:
      0 32px 80px rgba(0, 0, 0, 0.68),
      0 4px 16px rgba(0, 0, 0, 0.36);
  }
  .modal-card .popover-head {
    background: var(--chrome-solid);
    border-bottom: 1px solid var(--line-ink);
  }
  .modal-card .popover-head h2 {
    color: var(--ink-emphasis);
    font-size: 13.5px;
    font-weight: 600;
    letter-spacing: -0.01em;
  }
  .modal-card .mini-icon-btn {
    color: var(--ink-secondary);
  }
  .modal-card .mini-icon-btn:hover {
    background: var(--fill-hover);
    color: var(--ink-emphasis);
  }
  :root[data-theme="light"] .modal-backdrop {
    background: rgba(15, 15, 18, 0.32);
  }
  :root[data-theme="light"] .modal-card {
    box-shadow:
      0 24px 60px rgba(0, 0, 0, 0.16),
      0 2px 8px rgba(0, 0, 0, 0.08);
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
    background: var(--danger-ink);
    border-color: var(--danger-ink);
    color: #ffffff;
  }
  .pill-btn.danger:hover {
    opacity: 0.9;
  }
  .spec-doc-popover {
    position: relative;
    width: min(920px, calc(100vw - 40px));
    height: min(82vh, 660px);
    min-width: min(560px, 95vw);
    min-height: min(360px, 90vh);
    max-width: calc(100vw - 20px);
    max-height: calc(100vh - 20px);
    resize: both;
  }
  .spec-doc-popover[data-positioned="true"] {
    position: fixed;
    margin: 0;
  }
  .spec-doc-popover[data-maximized="true"] {
    position: fixed !important;
    inset: 12px !important;
    width: auto !important;
    height: auto !important;
    max-width: none !important;
    max-height: none !important;
    resize: none;
  }
  .spec-doc-shell {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: 236px minmax(0, 1fr);
  }
  .spec-doc-sidebar {
    display: flex;
    flex-direction: column;
    min-height: 0;
    background: var(--page);
    border-right: 1px solid var(--line-ink);
  }
  .spec-doc-sidebar-head {
    padding: 18px 16px 14px;
    border-bottom: 1px solid var(--line-ink);
    display: flex;
    flex-direction: column;
    gap: 3px;
    cursor: move;
    touch-action: none;
  }
  .spec-doc-sidebar-head h2 {
    margin: 0;
    font: 600 13.5px/1.3 var(--font-ui);
    letter-spacing: -0.01em;
    color: var(--ink-emphasis);
  }
  .spec-doc-tabs {
    flex: 1;
    min-height: 0;
    overflow: auto;
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 10px 8px 14px;
    border-bottom: 0;
  }
  .spec-doc-group {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .spec-doc-group + .spec-doc-group {
    margin-top: 10px;
    padding-top: 10px;
    border-top: 1px solid var(--line-ink);
  }
  .spec-doc-group-title {
    padding: 2px 10px 4px;
    font: 600 10.5px/1.3 var(--font-ui);
    letter-spacing: 0.04em;
    color: var(--ink-tertiary);
    user-select: none;
  }
  .spec-doc-tabs .doc-tab {
    width: 100%;
    height: auto;
    min-height: 32px;
    padding: 6px 10px;
    border: 0;
    border-radius: 7px;
    background: transparent;
    color: var(--ink-desc);
    font: 500 12.5px/1.35 var(--font-ui);
    text-align: left;
    white-space: normal;
    overflow-wrap: anywhere;
    transition: background var(--dur-1), color var(--dur-1);
  }
  .spec-doc-tabs .doc-tab:hover {
    background: var(--fill-hover);
    color: var(--ink-emphasis);
  }
  .spec-doc-tabs .doc-tab[aria-selected="true"] {
    background: var(--fill-selected);
    color: var(--ink-emphasis);
    font-weight: 600;
  }
  .spec-doc-main {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    background: var(--chrome-solid);
  }
  .spec-doc-topbar {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    min-height: 52px;
    padding: 10px 14px 10px 24px;
    border-bottom: 1px solid var(--line-ink);
    cursor: move;
    touch-action: none;
  }
  .spec-doc-meta {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    flex: 1;
  }
  .spec-doc-category-pill {
    flex: none;
    display: inline-flex;
    align-items: center;
    padding: 3px 8px;
    border-radius: 999px;
    border: 1px solid var(--line-ink);
    background: var(--fill-soft);
    color: var(--ink-secondary);
    font: 500 11px/1.2 var(--font-ui);
    letter-spacing: 0.01em;
    white-space: nowrap;
  }
  .spec-doc-category-pill[data-category="production"] {
    color: var(--ink-emphasis);
  }
  .spec-doc-category-pill[hidden] { display: none; }
  .spec-doc-desc {
    margin: 0;
    min-width: 0;
    color: var(--ink-secondary);
    font: 400 12px/1.45 var(--font-ui);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .spec-doc-topbar-actions {
    flex: none;
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .spec-doc-topbar-actions .pill-btn {
    height: 28px;
    padding: 0 11px;
    font-size: 11.5px;
    border-radius: 7px;
  }
  .spec-doc-content {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .spec-doc-code {
    flex: 1;
    width: 100%;
    height: 100%;
    padding: 24px 32px;
    border: 0;
    border-radius: 0;
    background: transparent;
    color: var(--ink-primary);
    font: 400 12px/1.68 var(--font-mono);
    resize: none;
    outline: none;
    scrollbar-width: thin;
    scrollbar-color: var(--line-strong) transparent;
  }
  .spec-doc-reader {
    flex: 1;
    min-height: 0;
    padding: 28px 36px 40px;
    overflow: auto;
    overscroll-behavior: contain;
    background: transparent;
    border: 0;
    border-radius: 0;
    color: var(--ink-primary);
    font-family: var(--font-ui);
    font-weight: 400;
    font-size: 13.5px;
    line-height: 1.78;
    overflow-wrap: anywhere;
    user-select: text;
    scrollbar-width: thin;
    scrollbar-color: var(--line-strong) transparent;
  }
  .spec-doc-reader > * { max-width: 68ch; }
  .spec-doc-reader h1 {
    margin: 0 0 18px;
    font-size: 19px;
    font-weight: 600;
    letter-spacing: -0.02em;
    line-height: 1.35;
    color: var(--ink-emphasis);
  }
  .spec-doc-reader h2 {
    margin: 26px 0 10px;
    padding-bottom: 6px;
    border-bottom: 1px solid var(--line-ink);
    font-size: 14.5px;
    font-weight: 600;
    letter-spacing: -0.01em;
    color: var(--ink-emphasis);
  }
  .spec-doc-reader h3 {
    margin: 18px 0 6px;
    font-size: 13.5px;
    font-weight: 600;
    color: var(--ink-emphasis);
  }
  .spec-doc-reader p, .spec-doc-reader ul, .spec-doc-reader ol { margin: 0 0 12px; }
  .spec-doc-reader ul, .spec-doc-reader ol { padding-inline-start: 1.45em; }
  .spec-doc-reader li + li { margin-top: 8px; }
  .spec-doc-reader li::marker { color: var(--ink-tertiary); font-variant-numeric: tabular-nums; }
  .spec-doc-reader code {
    font-family: var(--font-mono);
    font-size: 12px;
    color: var(--ink-emphasis);
    background: var(--fill-soft);
    border: 1px solid var(--line-ink);
    border-radius: 5px;
    padding: 1px 5px;
  }
  .spec-doc-reader pre {
    overflow: auto;
    margin: 12px 0 16px;
    padding: 14px 16px;
    background: var(--page);
    border: 1px solid var(--line-ink);
    border-radius: 8px;
  }
  .spec-doc-reader pre code {
    padding: 0;
    border: 0;
    background: none;
    font-size: 12px;
    line-height: 1.6;
  }
  .spec-doc-reader .doc-table { overflow: auto; margin: 12px 0 16px; max-width: 100%; }
  .spec-doc-reader table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
  .spec-doc-reader th {
    background: var(--fill-soft);
    color: var(--ink-emphasis);
    font-weight: 600;
  }
  .spec-doc-reader th, .spec-doc-reader td {
    border: 1px solid var(--line-ink);
    padding: 7px 10px;
    text-align: left;
  }
  @media (max-width: 720px) {
    .spec-doc-shell { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); }
    .spec-doc-sidebar { border-right: 0; border-bottom: 1px solid var(--line-ink); }
    .spec-doc-tabs { flex-direction: row; flex-wrap: nowrap; overflow-x: auto; padding: 8px 12px; gap: 4px; }
    .spec-doc-group { display: contents; }
    .spec-doc-group-title { display: none; }
    .spec-doc-tabs .doc-tab { width: auto; white-space: nowrap; }
    .spec-doc-topbar { padding: 10px 14px; flex-wrap: wrap; gap: 8px; }
    .spec-doc-meta { flex-basis: 100%; }
    .spec-doc-topbar-actions { margin-left: auto; }
    .spec-doc-reader { padding: 20px 18px 28px; }
  }
  .spec-doc-tabs::-webkit-scrollbar,
  .spec-doc-code::-webkit-scrollbar,
  .spec-doc-reader::-webkit-scrollbar,
  .stage-modal-inspector::-webkit-scrollbar,
  .inspector-body::-webkit-scrollbar,
  .popover-body::-webkit-scrollbar {
    width: 6px;
    height: 6px;
  }
  .spec-doc-tabs::-webkit-scrollbar-track,
  .spec-doc-code::-webkit-scrollbar-track,
  .spec-doc-reader::-webkit-scrollbar-track,
  .stage-modal-inspector::-webkit-scrollbar-track,
  .inspector-body::-webkit-scrollbar-track,
  .popover-body::-webkit-scrollbar-track {
    background: transparent;
  }
  .spec-doc-tabs::-webkit-scrollbar-thumb,
  .spec-doc-code::-webkit-scrollbar-thumb,
  .spec-doc-reader::-webkit-scrollbar-thumb,
  .stage-modal-inspector::-webkit-scrollbar-thumb,
  .inspector-body::-webkit-scrollbar-thumb,
  .popover-body::-webkit-scrollbar-thumb {
    background: var(--line-strong);
    border-radius: 999px;
  }
  .spec-doc-tabs::-webkit-scrollbar-thumb:hover,
  .spec-doc-code::-webkit-scrollbar-thumb:hover,
  .spec-doc-reader::-webkit-scrollbar-thumb:hover,
  .stage-modal-inspector::-webkit-scrollbar-thumb:hover,
  .inspector-body::-webkit-scrollbar-thumb:hover,
  .popover-body::-webkit-scrollbar-thumb:hover {
    background: var(--ink-tertiary);
  }

  .switch-track {
    position: relative;
    display: inline-flex;
    align-items: center;
    width: 26px;
    height: 15px;
    border-radius: 999px;
    background: var(--raised);
    border: 1px solid var(--line-strong);
    flex: none;
    transition: background 140ms ease, border-color 140ms ease;
  }
  .switch-thumb {
    position: absolute;
    left: 2px;
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--ink-secondary);
    transition: transform 140ms ease, background 140ms ease;
  }
  [aria-pressed="true"] > .switch-track,
  .inspector-switch-btn[aria-checked="true"] .switch-track {
    background: var(--action-bg);
    border-color: var(--action-bg);
  }
  [aria-pressed="true"] > .switch-track > .switch-thumb,
  .inspector-switch-btn[aria-checked="true"] .switch-thumb {
    transform: translateX(11px);
    background: var(--action-ink);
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
    border-color: var(--line-strong);
    background: var(--fill-selected);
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
    color: var(--ink-tertiary);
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
    border: 1px solid var(--line-ink);
    border-radius: 7px;
    background: var(--input-bg);
    color: var(--ink-emphasis);
    font: 500 12px/1 var(--font-ui);
    cursor: pointer;
    text-align: left;
    transition: border-color var(--dur-1), background var(--dur-1), box-shadow var(--dur-1);
  }
  .custom-select-trigger.is-compact {
    height: 26px;
    max-width: 186px;
    font-size: 11.5px;
    background: var(--input-bg);
    border-color: var(--line-ink);
    color: var(--ink-emphasis);
  }
  .custom-select-trigger.is-block {
    flex: 1;
    min-width: 0;
    width: 100%;
  }
  .custom-select-trigger:hover:not(:disabled) {
    border-color: var(--line-strong);
    background: var(--fill-hover);
  }
  .custom-select-trigger[aria-expanded="true"] {
    border-color: var(--ink-secondary);
    box-shadow: 0 0 0 2px var(--fill-selected);
  }
  .custom-select-trigger:disabled {
    opacity: 0.48;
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
    color: var(--ink-secondary);
    transition: transform 140ms ease, color 140ms ease;
  }
  .custom-select-trigger[aria-expanded="true"] .custom-select-chevron {
    transform: rotate(180deg);
    color: var(--ink-emphasis);
  }
  .custom-select-popover {
    position: fixed;
    z-index: 9999;
    min-width: 188px;
    max-width: min(320px, calc(100vw - 24px));
    max-height: min(320px, calc(100vh - 32px));
    overflow-y: auto;
    padding: 4px;
    border-radius: 10px;
    background: var(--chrome-solid);
    color: var(--ink-primary);
    border: 1px solid var(--line-strong);
    box-shadow: 0 18px 44px rgba(0, 0, 0, 0.52), 0 2px 8px rgba(0, 0, 0, 0.28);
    scrollbar-width: thin;
    scrollbar-color: var(--line-strong) transparent;
    font-family: var(--font-ui);
  }
  .custom-select-popover[data-surface="light"] {
    box-shadow: 0 16px 36px rgba(0, 0, 0, 0.14), 0 2px 6px rgba(0, 0, 0, 0.06);
  }
  .custom-select-group-label {
    padding: 6px 8px 3px;
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.04em;
    color: var(--ink-tertiary);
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
    border-radius: 6px;
    background: transparent;
    color: var(--ink-primary);
    font: 400 12px/1.35 var(--font-ui);
    text-align: left;
    cursor: pointer;
    transition: background 110ms ease, color 110ms ease;
  }
  .custom-select-option:hover:not(:disabled) {
    background: var(--fill-hover);
    color: var(--ink-emphasis);
  }
  .custom-select-option[aria-selected="true"] {
    background: var(--fill-selected);
    color: var(--ink-emphasis);
    font-weight: 500;
  }
  .custom-select-option:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .custom-select-check {
    flex: none;
    width: 13px;
    height: 13px;
    color: var(--ink-emphasis);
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
    outline: 2px solid var(--ink-secondary);
    outline-offset: 2px;
  }

  .motion-switch {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .motion-switch::before {
    content: "";
    width: 6px;
    height: 6px;
    border-radius: 999px;
    border: 1.5px solid var(--ink-tertiary);
    background: transparent;
    transition: background var(--dur-1), border-color var(--dur-1);
  }
  .motion-switch[aria-checked="true"] {
    color: var(--action-ink);
    background: var(--action-bg);
    border-color: transparent;
  }
  .motion-switch[aria-checked="true"]:hover {
    color: var(--action-ink);
    background: var(--action-bg);
    opacity: 0.9;
  }
  .motion-switch[aria-checked="true"]::before {
    border-color: var(--ok-ink);
    background: var(--ok-ink);
    box-shadow: none;
  }
  .qa-control-group > summary { cursor: pointer; }
  .qa-control-group > summary > .qa-card-head { display: inline-flex; width: calc(100% - 18px); }
  .qa-action-btn { margin: 0; }
  .native-timeline { display: grid; gap: 8px; }
  .native-timeline .anim-bar { flex-wrap: wrap; }
  .native-timeline input[type=range] { width: 100%; margin: 0; accent-color: var(--control-accent); }
  .native-timeline output { color: var(--ink-secondary); font: 11px/1.3 var(--font-mono); }
  .timeline-cover-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
  .timeline-cover-actions svg { width: 14px; height: 14px; }
  .timeline-cover-actions span { color: var(--ink-secondary); font-size: 11px; }
  .item-image-el[hidden], .stage-modal-backdrop[hidden], .stage-modal-inspector[hidden],
  .stage-modal-logs[hidden], .stage-minimized-dock[hidden] { display: none; }
  .stage-card-title {
    position: absolute; left: 0; bottom: calc(100% + 6px / var(--canvas-zoom, 1)); max-width: 100%;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ink-emphasis);
    font: 600 calc(12px / var(--canvas-zoom, 1))/1.3 var(--font-ui); pointer-events: none;
  }
  .item-iframe-stage, .stage-modal-web {
    position: relative; overflow: hidden; background: #121214; color: #a1a1aa;
  }
  .item-iframe-stage {
    width: 100%; height: 100%; box-sizing: border-box;
    overflow: clip;
    border-radius: 12px; border: 1px solid var(--line-ink);
    container-type: size;
    --stage-control-offset: min(calc(8px / var(--canvas-zoom, 1)), 6cqi, 6cqb);
    --stage-corner-size: min(calc(38px / var(--canvas-zoom, 1)), 29cqi, 30cqb);
    --stage-play-size: min(calc(56px / var(--canvas-zoom, 1)), 46cqi, 46cqb);
    --stage-button-surface: rgba(24, 26, 34, 0.9);
    --stage-button-hover: #303441;
    --stage-button-ink: #f8f9fc;
    --stage-button-line: rgba(255, 255, 255, 0.35);
  }
  :root[data-theme="light"] .item-iframe-stage {
    --stage-button-surface: rgba(252, 253, 255, 0.94);
    --stage-button-hover: #e8ebf2;
    --stage-button-ink: #202430;
    --stage-button-line: rgba(25, 30, 42, 0.34);
  }
  .item-iframe-stage[data-background="studio-light"], .stage-modal-web[data-background="studio-light"] {
    color: #52525b; background: #f4f4f5;
  }
  .item-iframe-stage[data-background="checker"], .stage-modal-web[data-background="checker"] {
    background: conic-gradient(#202024 25%, #161619 0 50%, #202024 0 75%, #161619 0) 0 0 / 20px 20px;
  }
  :root[data-theme="light"] .item-iframe-stage[data-background="checker"],
  :root[data-theme="light"] .stage-modal-web[data-background="checker"] {
    background: conic-gradient(#e4e4e7 25%, #f4f4f5 0 50%, #e4e4e7 0 75%, #f4f4f5 0) 0 0 / 20px 20px;
  }
  .item-iframe-stage[data-background="transparent"], .stage-modal-web[data-background="transparent"] {
    background: transparent; color: var(--ink-secondary);
  }
  .stage-cover-empty {
    position: absolute; inset: 0; display: grid; place-content: center; justify-items: center;
    gap: 10px; text-align: center; color: inherit; font: 500 13px/1.35 var(--font-ui);
  }
  .stage-cover-empty svg { width: 24px; height: 24px; opacity: 0.65; }
  .stage-cover-empty > button { font-size: 12px; }
  .item-iframe-stage[data-stage-playable] .stage-cover-empty {
    padding-block-end: 36px;
  }
  .stage-cover-subtitle {
    max-width: 100cqi;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .card-feedback-corner {
    position: absolute;
    z-index: 4;
    top: 8px;
    left: 8px;
    max-width: calc(100% - 16px);
    pointer-events: none;
  }
  :is(.item-iframe-stage, .stage-modal-web) > .card-feedback[data-centered] > .card-feedback-label {
    padding: 3px 9px;
    border-radius: 999px;
    background: var(--chrome-surface);
  }
  .card-feedback-corner > .card-feedback:not([hidden]) {
    padding: 3px 9px;
    border: 1px solid var(--line-ink);
    border-radius: 999px;
    background: var(--chrome-surface);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
  }
  .item-iframe-stage > .card-feedback-corner {
    max-width: calc(100% - 16px);
  }
  .item-iframe-stage[data-feedback-active] .stage-cover-empty,
  .item-iframe-stage:has(> .card-feedback:not([hidden])) .stage-cover-empty { display: none; }
  .stage-cover-image {
    position: absolute; inset: 0; width: 100%; height: 100%;
    opacity: 0; object-fit: contain; pointer-events: none;
  }
  .item-iframe-stage[data-has-stage-cover] .stage-cover-image { opacity: 1; }
  .item-iframe-stage[data-has-stage-cover] .stage-cover-empty,
  .item-iframe-stage[data-stage-playing] .stage-cover-empty,
  .item-iframe-stage[data-stage-playing] .stage-inline-play,
  .item-iframe-stage:not([data-stage-playing]) .stage-inline-stop,
  .item-iframe-stage:has(.card-feedback[data-tone="error"]:not([hidden])) .stage-inline-play,
  .item-iframe-stage:has(> .card-feedback[data-tone="active"]:not([hidden])) .stage-inline-play,
  .stage-inline-play:disabled { display: none; }
  .item-iframe-stage > iframe { position: absolute; }
  .stage-cover-actions {
    position: absolute;
    z-index: 4;
    inset: 0;
    pointer-events: none;
  }
  .stage-floating-pill {
    position: absolute;
    left: 50%;
    bottom: max(10px, calc(12px / var(--canvas-zoom, 1)));
    transform: translate(-50%, 4px) scale(calc(1 / var(--canvas-zoom, 1)));
    transform-origin: bottom center;
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 4px;
    border-radius: 999px;
    border: 1px solid var(--stage-button-line);
    background: var(--stage-button-surface);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    box-shadow: 0 8px 22px rgba(0, 0, 0, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.12);
    opacity: 0;
    pointer-events: none;
    transition: opacity 150ms var(--ease-out), transform 150ms var(--ease-out);
  }
  .item-iframe-stage:not([data-has-stage-cover]) .stage-floating-pill {
    opacity: 0.88;
    transform: translate(-50%, 0) scale(calc(1 / var(--canvas-zoom, 1)));
    pointer-events: auto;
  }
  .canvas-item:hover .stage-floating-pill,
  .canvas-item[data-selected="true"] .stage-floating-pill,
  .item-iframe-stage:focus-within .stage-floating-pill {
    opacity: 1;
    transform: translate(-50%, 0) scale(calc(1 / var(--canvas-zoom, 1)));
    pointer-events: auto;
  }
  .item-iframe-stage[data-stage-playing] .stage-floating-pill {
    left: auto;
    right: max(8px, calc(10px / var(--canvas-zoom, 1)));
    top: max(8px, calc(10px / var(--canvas-zoom, 1)));
    bottom: auto;
    transform: scale(calc(1 / var(--canvas-zoom, 1)));
    transform-origin: top right;
    opacity: 0.72;
    pointer-events: auto;
  }
  .item-iframe-stage[data-stage-playing]:hover .stage-floating-pill,
  .item-iframe-stage[data-stage-playing]:focus-within .stage-floating-pill {
    opacity: 1;
  }
  .stage-pill-sep {
    width: 1px;
    height: 14px;
    background: var(--stage-button-line);
    margin: 0 2px;
  }
  .item-iframe-stage:not([data-stage-playable]) .stage-pill-sep,
  .item-iframe-stage:has(.stage-inline-play:disabled):not([data-stage-playing]) .stage-pill-sep {
    display: none;
  }
  .stage-media-button {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 28px;
    padding: 0 10px;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--stage-button-ink);
    font: 500 12px/1 var(--font-ui);
    white-space: nowrap;
    cursor: pointer;
    pointer-events: auto;
    transition: background var(--dur-1) var(--ease-out), color var(--dur-1);
  }
  .stage-media-button:hover { background: var(--stage-button-hover); }
  .stage-media-button:focus-visible { outline: 2px solid var(--select-stroke); outline-offset: 1px; }
  .stage-media-button svg { width: 13px; height: 13px; flex: none; pointer-events: none; }
  .stage-btn-text { pointer-events: none; }

  /* ── Review Workflow Popover, Queue & Stamp Pill ───────────────────────── */
  .header-review-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 26px;
    padding: 0 9px;
    border: 1px solid #483d29;
    border-radius: 6px;
    background: #2e281d;
    color: #e8d5ae;
    font: 600 11px/1 var(--font-ui);
    cursor: pointer;
    white-space: nowrap;
    transition: background var(--dur-1), border-color var(--dur-1);
  }
  :root[data-theme="light"] .header-review-btn {
    background: #f7f0e1;
    border-color: #e3d0a8;
    color: #6e4e16;
  }
  .header-review-btn[hidden] { display: none; }
  .header-review-btn[data-has-revised="true"] {
    border-color: #2d473b;
    background: #1e2d26;
    color: #bce3cd;
  }
  :root[data-theme="light"] .header-review-btn[data-has-revised="true"] {
    color: #1b5e3e;
    border-color: #bfe0ce;
    background: #e8f4ee;
  }
  .header-review-btn:hover { filter: brightness(1.06); }

  .review-queue-panel {
    position: absolute;
    top: 52px;
    left: 16px;
    z-index: 2100;
    width: min(356px, calc(100vw - 32px));
    max-height: 410px;
    display: flex;
    flex-direction: column;
    border-radius: 10px;
    border: 1px solid var(--line-strong);
    background: var(--chrome-solid);
    box-shadow: 0 16px 36px rgba(0, 0, 0, 0.42);
    overflow: hidden;
    animation: pop-down 130ms var(--ease-out) both;
  }
  :root[data-theme="light"] .review-queue-panel {
    box-shadow: 0 14px 30px rgba(0, 0, 0, 0.14);
  }
  .review-queue-panel[hidden] { display: none; }
  .review-queue-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 10px 12px 8px;
    border-bottom: 1px solid var(--line-ink);
    font: 600 12px/1 var(--font-ui);
    color: var(--ink-emphasis);
  }
  .review-queue-copy-btn {
    height: 22px;
    padding: 0 8px;
    border-radius: 5px;
    border: 1px solid var(--line-strong);
    background: var(--raised);
    color: var(--ink-emphasis);
    font: 600 10.5px/1 var(--font-ui);
    cursor: pointer;
  }
  .review-queue-copy-btn:hover { background: var(--fill-selected); }
  .review-queue-tabs {
    display: flex;
    gap: 4px;
    padding: 6px 10px;
    border-bottom: 1px solid var(--line-ink);
    background: var(--page);
  }
  .review-queue-tab {
    height: 22px;
    padding: 0 8px;
    border: 1px solid transparent;
    border-radius: 5px;
    background: transparent;
    color: var(--ink-secondary);
    font: 600 10.5px/1 var(--font-ui);
    cursor: pointer;
  }
  .review-queue-tab[aria-pressed="true"] {
    background: var(--raised);
    border-color: var(--line-strong);
    color: var(--ink-emphasis);
  }
  .review-queue-list {
    display: flex;
    flex-direction: column;
    padding: 6px;
    overflow-y: auto;
    gap: 3px;
  }
  .review-queue-row {
    display: flex;
    align-items: center;
    gap: 4px;
    border-radius: 7px;
    padding-right: 4px;
    transition: background var(--dur-1);
  }
  .review-queue-row:hover { background: var(--fill-hover); }
  .review-queue-item {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 7px 8px;
    border: 0;
    border-radius: 7px;
    background: transparent;
    text-align: left;
    cursor: pointer;
  }
  .review-dot {
    width: 7px;
    height: 7px;
    margin-top: 5px;
    border-radius: 999px;
    flex: none;
  }
  .review-dot[data-status="open"] { background: var(--warn-ink); }
  .review-dot[data-status="revised"] { background: var(--ok-ink); }
  .review-queue-text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .review-queue-top {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .review-queue-text strong {
    font: 600 11.5px/1.2 var(--font-ui);
    color: var(--ink-emphasis);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .review-queue-badge {
    flex: none;
    padding: 2px 6px;
    border-radius: 4px;
    font: 600 10px/1 var(--font-ui);
    background: var(--raised);
    color: var(--ink-secondary);
  }
  .review-queue-badge[data-kind="timeline"] {
    background: #262333;
    color: #d1c6f0;
  }
  .review-queue-badge[data-kind="revised"] {
    background: #1e2d26;
    color: #bce3cd;
  }
  :root[data-theme="light"] .review-queue-badge[data-kind="timeline"] {
    background: #efeaf8;
    color: #483485;
  }
  :root[data-theme="light"] .review-queue-badge[data-kind="revised"] {
    background: #e8f4ee;
    color: #1b5e3e;
  }
  .review-queue-desc {
    font: 500 10.5px/1.3 var(--font-ui);
    color: var(--ink-secondary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .review-queue-ops {
    display: flex;
    align-items: center;
    gap: 2px;
    flex: none;
  }
  .review-queue-op {
    width: 24px;
    height: 24px;
    padding: 0;
    border: 0;
    border-radius: 5px;
    background: transparent;
    color: var(--ink-secondary);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }
  .review-queue-op.ok:hover { background: #1e2d26; color: #4ea87a; }
  .review-queue-op.del:hover { background: #2f2320; color: #d96b6b; }
  :root[data-theme="light"] .review-queue-op.ok:hover { background: #e8f4ee; color: #1f8a58; }
  :root[data-theme="light"] .review-queue-op.del:hover { background: #f8ece7; color: #c23b3b; }
  .review-queue-foot {
    padding: 7px 12px;
    border-top: 1px solid var(--line-ink);
    background: var(--page);
    font: 500 10.5px/1.3 var(--font-ui);
    color: var(--ink-secondary);
  }

  .review-popover {
    position: absolute;
    z-index: 2100;
    width: 336px;
    max-width: calc(100vw - 32px);
    border-radius: 14px;
    background: var(--chrome-solid);
    box-shadow: 0 20px 54px rgba(0, 0, 0, 0.52), inset 0 1px 0 rgba(255, 255, 255, 0.08);
    overflow: hidden;
    animation: review-pop-in 140ms var(--ease-out) both;
  }
  @keyframes review-pop-in {
    from { opacity: 0; transform: translateY(6px); }
    to { opacity: 1; transform: translateY(0); }
  }
  :root[data-theme="light"] .review-popover {
    box-shadow: 0 18px 46px rgba(15, 23, 42, 0.16), inset 0 1px 0 rgba(255, 255, 255, 0.85);
  }
  .review-popover[hidden] { display: none; }
  .review-pop-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 10px 12px;
    border-bottom: 1px solid var(--line-subtle);
  }
  .review-pop-title-group {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
  }
  .review-status-pill {
    flex: none;
    padding: 2px 7px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 600;
  }
  .review-status-pill[data-status="open"] {
    background: rgba(240, 117, 110, 0.16);
    color: var(--danger-ink);
  }
  .review-status-pill[data-status="revised"] {
    background: rgba(0, 217, 197, 0.16);
    color: #00d9c5;
  }
  :root[data-theme="light"] .review-status-pill[data-status="revised"] { color: #0b8a7d; }
  .review-status-pill[data-status="approved"] {
    background: rgba(63, 185, 124, 0.16);
    color: var(--ok-ink);
  }
  .review-pop-target {
    font-size: 12px;
    font-weight: 600;
    color: var(--ink-emphasis);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .review-pop-empty {
    padding: 14px 12px;
    font-size: 12px;
    color: var(--ink-secondary);
    line-height: 1.5;
  }
  .review-pop-body {
    display: flex;
    flex-direction: column;
    gap: 9px;
    padding: 11px 12px;
  }
  .review-meta-row {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }
  .review-meta-chip {
    padding: 2px 7px;
    border-radius: 6px;
    background: var(--fill-hover);
    color: var(--ink-secondary);
    font-size: 11px;
    font-weight: 500;
  }
  .review-mode-switch {
    display: flex;
    gap: 4px;
    flex-wrap: wrap;
  }
  .review-mode-switch .anim-ghost-btn[aria-pressed="true"],
  .anim-debug-bar .anim-ghost-btn[aria-pressed="true"] {
    background: color-mix(in srgb, var(--select-stroke) 12%, transparent);
    color: var(--select-stroke);
  }
  .review-tags-wrap {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }
  .review-tag-btn {
    padding: 3px 8px;
    border: 1px solid var(--line-subtle);
    border-radius: 999px;
    background: transparent;
    color: var(--ink-secondary);
    font: 500 11px/1.2 var(--font-ui);
    cursor: pointer;
    transition: background var(--dur-1), border-color var(--dur-1), color var(--dur-1);
  }
  .review-tag-btn:hover { background: var(--fill-hover); color: var(--ink-primary); }
  .review-tag-btn[aria-pressed="true"] {
    background: rgba(90, 172, 254, 0.16);
    border-color: rgba(90, 172, 254, 0.45);
    color: var(--ink-emphasis);
  }
  .review-comment-input {
    width: 100%;
    min-height: 68px;
    padding: 8px 10px;
    border: 1px solid var(--line-subtle);
    border-radius: 9px;
    background: var(--field-bg, rgba(0, 0, 0, 0.14));
    color: var(--ink-emphasis);
    font: 400 12px/1.45 var(--font-ui);
    resize: vertical;
    outline: none;
    transition: border-color var(--dur-1);
  }
  :root[data-theme="light"] .review-comment-input {
    background: rgba(0, 0, 0, 0.03);
  }
  .review-comment-input:focus { border-color: var(--select-stroke); }
  .review-revised-box {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 9px 10px;
    border-radius: 9px;
    background: var(--fill-hover);
    font-size: 12px;
    line-height: 1.45;
    color: var(--ink-primary);
  }
  .review-orig-quote { color: var(--ink-secondary); font-size: 11.5px; }
  .review-ai-note { color: var(--ink-emphasis); font-weight: 500; }
  .review-pop-footer {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 6px;
    padding: 9px 12px;
    border-top: 1px solid var(--line-subtle);
  }
  .stamp-review-pill {
    position: absolute;
    left: 50%;
    top: calc(100% + 4px);
    transform: translateX(-50%);
    max-width: 168px;
    padding: 2px 8px;
    border: 1px solid var(--line-ink);
    border-radius: 999px;
    background: var(--chrome-solid);
    color: var(--ink-primary);
    font: 500 11px/1.3 var(--font-ui);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    cursor: pointer;
    box-shadow: 0 3px 10px rgba(0, 0, 0, 0.22);
  }
  .stamp-review-pill[data-status="revised"] {
    border-color: rgba(0, 217, 197, 0.5);
    color: #00d9c5;
  }
  :root[data-theme="light"] .stamp-review-pill[data-status="revised"] { color: #0b8a7d; }
  .pill-btn.compact { height: 24px; padding: 0 9px; font-size: 11px; }
  .canvas[data-render-stage-cover] .stage-modal {
    inset: 0; width: 100%; height: 100%; min-width: 0; min-height: 0; border: 0;
    border-radius: 0; box-shadow: none; resize: none;
  }
  .canvas[data-render-stage-cover] .stage-modal-head { display: none; }
  .stage-modal-backdrop { z-index: 91; padding: 0; background: transparent; pointer-events: none; }
  .stage-modal {
    position: fixed; left: 8vw; top: 8vh; width: 84vw; height: 84vh;
    min-width: min(460px, 95vw); min-height: min(300px, 95vh); max-width: 100vw; max-height: 100vh;
    display: flex; flex-direction: column; resize: both; overflow: hidden; border-radius: 12px;
    background: var(--chrome-solid); border: 1px solid var(--line-strong);
    box-shadow: 0 36px 90px rgba(0, 0, 0, 0.72), 0 4px 16px rgba(0, 0, 0, 0.36);
    pointer-events: auto; outline: none;
  }
  :root[data-theme="light"] .stage-modal {
    box-shadow: 0 28px 72px rgba(0, 0, 0, 0.2), 0 2px 10px rgba(0, 0, 0, 0.08);
  }
  .stage-modal[data-maximized="true"] {
    inset: 10px !important; width: auto !important; height: auto !important; resize: none;
  }
  .stage-modal-head {
    flex: none;
    height: 44px;
    display: flex; align-items: center; justify-content: space-between; gap: 12px;
    padding: 0 12px 0 16px;
    background: var(--chrome-solid);
    border-bottom: 1px solid var(--line-ink);
    touch-action: none; cursor: move;
  }
  .stage-modal-title-group {
    display: flex; align-items: center; gap: 8px; min-width: 0;
  }
  .stage-modal-dot {
    flex: none; width: 7px; height: 7px; border-radius: 999px;
    background: var(--ink-tertiary);
  }
  .stage-modal-head h2 {
    font: 600 13px/1.3 var(--font-ui);
    letter-spacing: -0.01em;
    color: var(--ink-emphasis);
    margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0;
  }
  .stage-head-sep {
    flex: none; width: 1px; height: 14px; margin: 0 3px;
    background: var(--line-ink);
  }
  .stage-window-actions, .stage-minimized-pill { display: flex; align-items: center; gap: 3px; }
  .stage-window-btn {
    display: inline-flex; align-items: center; justify-content: center; gap: 5px;
    height: 28px; padding: 0 9px; border: 1px solid transparent; border-radius: 7px;
    color: var(--ink-secondary); background: transparent; cursor: pointer; white-space: nowrap;
    font: 500 12px/1 var(--font-ui);
    transition: background var(--dur-1), color var(--dur-1), border-color var(--dur-1);
  }
  .stage-window-btn.stage-window-icon {
    width: 28px; padding: 0;
  }
  .stage-window-btn:hover {
    background: var(--fill-hover); color: var(--ink-emphasis);
  }
  .stage-window-btn[aria-pressed="true"], .stage-window-btn[aria-expanded="true"] {
    background: var(--fill-selected); color: var(--ink-emphasis); border-color: var(--line-ink);
  }
  .stage-window-btn svg { width: 14px; height: 14px; flex: none; }
  .stage-window-close:hover { background: rgba(217, 107, 107, 0.16); color: var(--danger-ink); }
  .stage-modal-body { flex: 1; min-height: 0; display: flex; background: var(--page); }
  .stage-modal-web { flex: 1; min-width: 0; }
  .stage-log-icon { font: 700 13px/1 var(--font-mono); }
  .stage-window-btn[data-log-error] .stage-log-icon { color: var(--danger-ink); }
  .stage-modal-logs {
    flex: 0 0 clamp(108px, 32%, 280px); min-height: 0; display: flex; flex-direction: column;
    background: #12151a; color: #eceef2; border-top: 1px solid #3a414c;
  }
  .stage-modal-logs > header {
    flex: none; display: flex; align-items: center; justify-content: space-between;
    padding: 3px 12px; background: #20242b; border-bottom: 1px solid #3a414c;
  }
  .stage-modal-logs h3 { margin: 0; font: 600 12px/1.4 var(--font-ui); }
  .stage-log-actions { display: flex; gap: 4px; }
  .stage-modal-logs button { color: #d6dbe5; }
  .stage-modal-logs button:hover { background: #353d49; color: #fff; }
  .stage-log-output {
    flex: 1; min-height: 0; overflow: auto; padding: 6px 12px 10px;
    font: 12px/1.6 var(--font-mono);
  }
  .stage-log-line { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
  .stage-log-line[data-level="warn"] { color: #f4c76e; }
  .stage-log-line[data-level="error"] { color: #ffa1ae; }
  .stage-log-time { color: #a4afc0; }
  .stage-modal-web iframe, .item-iframe-stage iframe {
    display: block; border: none; transform-origin: 0 0;
  }
  .stage-modal-inspector {
    flex: 0 0 272px; width: 272px; min-width: 220px; overflow: auto;
    background: var(--page);
    border-left: 1px solid var(--line-ink);
    padding: 4px 2px;
  }
  .stage-minimized-dock {
    position: fixed; z-index: 90; left: 16px; bottom: 64px;
    border-radius: 999px; padding: 4px 6px;
  }
  .stage-settings { display: grid; gap: 11px; }
  .stage-unused-plugins { padding-top: 7px; border-top: 1px solid var(--line-ink); }
  .stage-unused-plugins summary { color: var(--ink-desc); cursor: pointer; }
  .stage-unused-plugins > div { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-top: 5px; }
  .stage-unused-plugins span { min-width: 0; overflow-wrap: anywhere; }
  .stage-settings a { color: var(--ink-emphasis); text-decoration: underline; text-underline-offset: 3px; font-size: 12px; }
  .stage-field {
    position: relative; display: grid; grid-template-columns: 62px minmax(0, 1fr);
    align-items: center; gap: 8px;
    font: 400 12px/1.3 var(--font-ui); color: var(--ink-secondary);
  }
  .stage-field input, .stage-field select, .stage-field .custom-select-trigger {
    min-width: 0; accent-color: var(--control-accent);
  }
  .stage-field .custom-select-trigger {
    height: 30px; font-size: 12px; background: var(--input-bg);
    color: var(--ink-emphasis); border-color: var(--line-ink);
  }
  .stage-field input[type=text], .stage-field select {
    height: 30px;
    color: var(--ink-emphasis); background: var(--input-bg); border: 1px solid var(--line-ink);
    border-radius: 7px; padding: 0 9px; font: 400 12px/1 var(--font-ui);
    outline: none; transition: border-color var(--dur-1), box-shadow var(--dur-1);
  }
  .stage-field input[type=text]:focus {
    border-color: var(--ink-secondary);
    box-shadow: 0 0 0 2px var(--fill-selected);
  }
  .stage-field input[type=checkbox] {
    justify-self: start; width: 15px; height: 15px; margin: 0; cursor: pointer;
  }
  .stage-field input[type=range] {
    width: 100%; margin: 0; cursor: pointer;
  }
  .stage-bindings {
    padding-top: 6px; border-top: 1px solid var(--line-ink);
    font: 400 12px/1.4 var(--font-ui); color: var(--ink-primary);
  }
  .stage-bindings summary {
    cursor: pointer; font-weight: 500; color: var(--ink-secondary); padding: 2px 0;
  }
  .stage-bindings summary:hover { color: var(--ink-emphasis); }
  .stage-bindings label {
    display: flex; align-items: center; gap: 8px; margin-top: 6px;
    color: var(--ink-primary); cursor: pointer;
  }
  .stage-bindings input[type=checkbox] {
    margin: 0; accent-color: var(--control-accent); cursor: pointer;
  }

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
  .artboard-lock-badge {
    flex: none;
    display: inline-grid;
    place-items: center;
    width: 13px;
    height: 13px;
    color: var(--warn-ink);
  }
  .artboard-lock-badge svg { width: 12px; height: 12px; }
  .artboard-frozen-badge {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 1px 6px;
    border-radius: 999px;
    font: 500 10px/1.4 var(--font-sans);
    letter-spacing: 0.01em;
    white-space: nowrap;
    border: 1px solid rgba(56, 189, 248, 0.28);
    background: rgba(56, 189, 248, 0.12);
    color: #7dd3fc;
  }
  .artboard-frozen-badge[data-state="stale"] {
    border-color: rgba(245, 158, 11, 0.42);
    background: rgba(245, 158, 11, 0.16);
    color: var(--warn-ink);
  }
  .qa-track-mode-strip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 6px 8px;
    border-radius: 8px;
    background: var(--surface-subtle, rgba(255, 255, 255, 0.03));
    border: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
  }
  .qa-freeze-btn[aria-pressed="true"] {
    border-color: rgba(56, 189, 248, 0.36);
    color: #7dd3fc;
  }
  .qa-base-drift-banner {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 7px 9px;
    border-radius: 8px;
    font-size: 11px;
    line-height: 1.4;
    background: rgba(245, 158, 11, 0.12);
    border: 1px solid rgba(245, 158, 11, 0.34);
    color: var(--warn-ink);
  }
  .qa-base-drift-actions {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .deliver-sub-options {
    display: grid;
    gap: 6px;
  }
  .deliver-inline-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }
  .deliver-mini-field {
    display: grid;
    gap: 4px;
  }
  .field-input.compact {
    padding: 5px 8px;
    font-size: 12px;
  }
  .qa-track-warning-strip {
    padding: 6px 9px;
    border-radius: 8px;
    font-size: 11px;
    line-height: 1.4;
    background: rgba(240, 117, 110, 0.1);
    border: 1px solid rgba(240, 117, 110, 0.3);
    color: #fca5a5;
  }
  .timeline-meta-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    font-size: 10.5px;
    color: var(--ink-muted);
  }
  .timeline-meta-pills {
    display: flex;
    align-items: center;
    gap: 5px;
    flex-wrap: wrap;
  }
  .timeline-meta-pill {
    padding: 1px 6px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.06);
    border: 1px solid rgba(255, 255, 255, 0.09);
    font: 10.5px/1.4 var(--font-mono);
    color: var(--ink-secondary);
  }
  .timeline-meta-pill.accent {
    background: rgba(90, 172, 254, 0.14);
    border-color: rgba(90, 172, 254, 0.32);
    color: #93c5fd;
  }
  .timeline-shortcut-hint {
    font: 10px/1.3 var(--font-mono);
    opacity: 0.78;
    white-space: nowrap;
  }
  .timeline-scrub-wrap {
    --scrub-pct: 0%;
    position: relative;
    display: grid;
    gap: 2px;
    padding: 4px 0 2px;
  }
  .timeline-scrub-input {
    appearance: none;
    -webkit-appearance: none;
    width: 100%;
    height: 6px;
    border-radius: 999px;
    background: linear-gradient(
      to right,
      var(--control-accent, #5aacfe) 0%,
      var(--control-accent, #5aacfe) var(--scrub-pct),
      rgba(255, 255, 255, 0.14) var(--scrub-pct),
      rgba(255, 255, 255, 0.14) 100%
    );
    cursor: pointer;
    outline: none;
  }
  .timeline-scrub-input:focus-visible {
    box-shadow: 0 0 0 2px rgba(90, 172, 254, 0.45);
  }
  .timeline-scrub-input::-webkit-slider-thumb {
    -webkit-appearance: none;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: #ffffff;
    border: 2px solid var(--control-accent, #5aacfe);
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.35);
    transition: transform 0.12s ease;
  }
  .timeline-scrub-input::-webkit-slider-thumb:hover {
    transform: scale(1.18);
  }
  .timeline-marker-rail {
    position: relative;
    height: 12px;
    margin: 0 6px;
  }
  .timeline-kf-layer {
    position: absolute;
    inset: 0;
  }
  .timeline-kf-marker {
    position: absolute;
    top: 2px;
    width: 7px;
    height: 7px;
    padding: 0;
    border: 1px solid rgba(15, 23, 42, 0.75);
    border-radius: 1.5px;
    background: rgba(147, 197, 253, 0.85);
    transform: translateX(-50%) rotate(45deg);
    cursor: pointer;
    transition: transform 0.12s ease, background-color 0.12s ease;
  }
  .timeline-kf-marker:hover,
  .timeline-kf-marker:focus-visible {
    background: #facc15;
    transform: translateX(-50%) rotate(45deg) scale(1.3);
    outline: none;
    z-index: 2;
  }
  .timeline-cover-pin {
    position: absolute;
    top: -1px;
    width: 2px;
    height: 11px;
    border-radius: 1px;
    background: rgba(245, 158, 11, 0.75);
    transform: translateX(-50%);
    pointer-events: none;
  }
  .timeline-cover-pin[data-custom="true"] {
    background: #f59e0b;
    box-shadow: 0 0 6px rgba(245, 158, 11, 0.55);
  }
  @keyframes artboard-cover-shimmer {
    0% { opacity: 0.35; }
    50% { opacity: 0.65; }
    100% { opacity: 0.35; }
  }
  .artboard[data-cover-loading="true"] .artboard-surface::after {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: linear-gradient(120deg, transparent 20%, rgba(148, 163, 184, 0.14) 50%, transparent 80%);
    animation: artboard-cover-shimmer 1.1s ease-in-out infinite;
    pointer-events: none;
  }
  @media (prefers-reduced-motion: reduce) {
    .artboard[data-cover-loading="true"] .artboard-surface::after {
      animation: none;
    }
  }
  .layers-assembly-readonly-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 7px 9px;
    border-radius: 8px;
    font-size: 11px;
    line-height: 1.4;
    background: rgba(56, 189, 248, 0.1);
    border: 1px solid rgba(56, 189, 248, 0.28);
    color: #bae6fd;
  }
  :root[data-theme="light"] .timeline-meta-pill {
    background: rgba(15, 23, 42, 0.05);
    border-color: rgba(15, 23, 42, 0.12);
    color: #334155;
  }
  :root[data-theme="light"] .timeline-meta-pill.accent {
    background: rgba(2, 132, 199, 0.1);
    border-color: rgba(2, 132, 199, 0.28);
    color: #0369a1;
  }
  :root[data-theme="light"] .timeline-scrub-input {
    background: linear-gradient(
      to right,
      var(--control-accent, #0284c7) 0%,
      var(--control-accent, #0284c7) var(--scrub-pct),
      rgba(15, 23, 42, 0.14) var(--scrub-pct),
      rgba(15, 23, 42, 0.14) 100%
    );
  }
  :root[data-theme="light"] .timeline-kf-marker {
    background: #0284c7;
    border-color: #ffffff;
  }
  :root[data-theme="light"] .layers-assembly-readonly-banner {
    background: rgba(2, 132, 199, 0.08);
    border-color: rgba(2, 132, 199, 0.26);
    color: #0369a1;
  }
  :root[data-theme="light"] .artboard-frozen-badge {
    border-color: rgba(2, 132, 199, 0.3);
    background: rgba(2, 132, 199, 0.1);
    color: #0369a1;
  }
  :root[data-theme="light"] .qa-track-mode-strip {
    background: rgba(15, 23, 42, 0.03);
    border-color: rgba(15, 23, 42, 0.1);
  }
  :root[data-theme="light"] .qa-freeze-btn[aria-pressed="true"] {
    border-color: rgba(2, 132, 199, 0.36);
    color: #0369a1;
  }
  :root[data-theme="light"] .qa-track-warning-strip {
    background: rgba(220, 38, 38, 0.08);
    border-color: rgba(220, 38, 38, 0.25);
    color: #b91c1c;
  }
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
    top: 50%;
    left: 0;
    width: 12px;
    height: 12px;
  }
  .wire-port[data-side="right"] {
    top: 50%;
    left: 100%;
  }
  .wire-port[data-side="top"] {
    top: 0;
    left: 50%;
    width: 12px;
    height: 12px;
  }
  .wire-port[data-side="bottom"] {
    top: 100%;
    left: 50%;
    width: 12px;
    height: 12px;
  }
  .canvas:not([data-panning]):not([data-assembly-edit="true"]) .artboard:not([data-locked="true"]):is(:hover, [data-selected="true"]) > .wire-port,
  .canvas:not([data-panning]):not([data-assembly-edit="true"]) .canvas-item[data-connectable="true"]:not([data-locked="true"]):is(:hover, [data-selected="true"]) > .wire-port,
  .canvas:not([data-panning]):not([data-assembly-edit="true"]) .group-envelope[data-selected="true"] > .wire-port,
  .canvas:not([data-panning]):not([data-assembly-edit="true"]) .group-envelope:hover > .wire-port {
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
    font: 600 10px/1.2 var(--font-mono);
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
    font: 500 11px/1 var(--font-ui);
    font-variant-numeric: tabular-nums;
  }

  .region-overview-card,
  .backpack-modal {
    width: min(860px, calc(100vw - 32px));
    max-height: min(640px, 82vh);
    border-radius: 12px;
    background: var(--chrome-surface-solid, #181a1f);
    border: 1px solid var(--line-strong);
    box-shadow: 0 20px 56px rgba(0, 0, 0, 0.45);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    font-family: var(--font-ui);
  }
  .backpack-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 10px 14px;
    border-bottom: 1px solid var(--line-ink);
    background: var(--fill-soft);
  }
  .backpack-tabs {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 3px;
    border-radius: 8px;
    background: var(--canvas-bg, #111317);
    border: 1px solid var(--line-ink);
  }
  .backpack-tab {
    height: 26px;
    padding: 0 11px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--ink-secondary);
    font: 600 12px/1 var(--font-ui);
    cursor: pointer;
    transition: background var(--dur-1), color var(--dur-1);
  }
  .backpack-tab:hover {
    color: var(--ink-emphasis);
  }
  .backpack-tab[aria-selected="true"] {
    background: var(--select-soft);
    color: var(--brand-accent);
  }
  .backpack-head-actions {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .backpack-action-btn {
    height: 28px;
    padding: 0 10px;
    border: 1px solid var(--line-ink);
    border-radius: 7px;
    background: var(--card);
    color: var(--ink-primary);
    font: 500 11.5px/1 var(--font-ui);
    cursor: pointer;
    transition: background var(--dur-1), border-color var(--dur-1), color var(--dur-1);
  }
  .backpack-action-btn:hover {
    background: var(--fill-hover);
    border-color: var(--line-strong);
    color: var(--ink-emphasis);
  }
  .backpack-close-btn {
    width: 28px;
    height: 28px;
    padding: 0;
    border: 1px solid transparent;
    border-radius: 7px;
    background: transparent;
    color: var(--ink-secondary);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }
  .backpack-close-btn:hover {
    background: var(--fill-hover);
    border-color: var(--line-ink);
    color: var(--ink-emphasis);
  }
  .backpack-toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding: 10px 14px;
    border-bottom: 1px solid var(--line-ink);
  }
  .backpack-search {
    flex: 1 1 200px;
    min-width: 160px;
    height: 30px;
    padding: 0 10px;
    border: 1px solid var(--line-ink);
    border-radius: 7px;
    background: var(--fill-soft);
    color: var(--ink-emphasis);
    font: 500 12px/1 var(--font-ui);
    outline: none;
  }
  .backpack-search:focus {
    border-color: var(--select-stroke);
  }
  .backpack-filters {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
  }
  .backpack-filter-pill {
    height: 26px;
    padding: 0 9px;
    border: 1px solid var(--line-ink);
    border-radius: 6px;
    background: transparent;
    color: var(--ink-secondary);
    font: 500 11px/1 var(--font-ui);
    cursor: pointer;
    transition: background var(--dur-1), border-color var(--dur-1), color var(--dur-1);
  }
  .backpack-filter-pill:hover {
    background: var(--fill-hover);
    color: var(--ink-emphasis);
  }
  .backpack-filter-pill[aria-pressed="true"] {
    background: var(--select-soft);
    border-color: var(--select-stroke);
    color: var(--select-stroke);
  }
  .backpack-sort-select {
    height: 28px;
    padding: 0 8px;
    border: 1px solid var(--line-ink);
    border-radius: 7px;
    background: var(--fill-soft);
    color: var(--ink-primary);
    font: 500 11.5px/1 var(--font-ui);
    cursor: pointer;
    outline: none;
  }
  .backpack-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(192px, 1fr));
    gap: 16px 14px;
    padding: 16px 18px;
    overflow-y: auto;
  }
  /* Flat borderless gallery tiles — zero card-inside-card nesting! */
  .backpack-card {
    display: flex;
    flex-direction: column;
    gap: 7px;
    padding: 0;
    border: 0;
    border-radius: 0;
    background: transparent;
    color: var(--ink-primary);
    text-align: left;
    cursor: pointer;
    transition: opacity var(--dur-1);
  }
  .backpack-card:hover .backpack-thumb {
    border-color: var(--line-strong);
    background: var(--card);
  }
  .backpack-card[data-selected="true"] .backpack-thumb {
    border-color: var(--select-stroke);
    box-shadow: 0 0 0 1px var(--select-stroke);
  }
  .backpack-thumb {
    position: relative;
    height: 118px;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 10px;
    border-radius: 8px;
    border: 1px solid var(--line-ink);
    background: var(--page);
    overflow: hidden;
    transition: border-color var(--dur-1), background var(--dur-1);
  }
  .backpack-thumb img {
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
    display: block;
  }
  .backpack-thumb-stage {
    padding: 4px 9px;
    border-radius: 6px;
    background: var(--fill-selected);
    color: var(--ink-secondary);
    font: 600 11px/1 var(--font-ui);
  }
  .backpack-todo-pill {
    position: absolute;
    top: 6px;
    right: 6px;
    padding: 2px 6px;
    border-radius: 5px;
    background: var(--select-stroke);
    color: var(--select-ink);
    font: 600 10px/1.2 var(--font-ui);
  }
  .backpack-card-info {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 0 2px;
  }
  .backpack-card-title-row {
    display: flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
  }
  .backpack-card-title {
    flex: 1;
    min-width: 0;
    font: 600 12px/1.3 var(--font-ui);
    color: var(--ink-emphasis);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .backpack-card-meta {
    font: 500 11px/1.3 var(--font-ui);
    color: var(--ink-tertiary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .backpack-badges {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .backpack-badge {
    display: inline-flex;
    align-items: center;
    height: 18px;
    padding: 0 6px;
    border-radius: 4px;
    background: var(--card);
    border: 1px solid var(--line-ink);
    color: var(--ink-secondary);
    font: 500 10px/1 var(--font-ui);
    white-space: nowrap;
  }
  .backpack-badge.blue {
    background: #22324c;
    border-color: #35507a;
    color: #9dc2ff;
  }
  .backpack-badge.green {
    background: #1f392c;
    border-color: #2f5b44;
    color: #8ee0b5;
  }
  .backpack-badge.plum {
    background: #322a47;
    border-color: #514474;
    color: #cbbcf7;
  }
  :root[data-theme="light"] .backpack-badge.blue {
    background: #e6effd;
    border-color: #bdd4fb;
    color: #2558a8;
  }
  :root[data-theme="light"] .backpack-badge.green {
    background: #e6f4ec;
    border-color: #b7e0c8;
    color: #206b45;
  }
  :root[data-theme="light"] .backpack-badge.plum {
    background: #f0ecfa;
    border-color: #d4c9f2;
    color: #563e96;
  }
  .region-overview-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(248px, 1fr));
    gap: 8px;
    padding: 12px 14px;
    overflow-y: auto;
  }
  .region-tile {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 10px;
    border: 1px solid var(--line-ink);
    border-radius: 9px;
    background: var(--fill-soft);
    color: var(--ink-primary);
    transition: background var(--dur-1), border-color var(--dur-1);
  }
  .region-tile:hover {
    background: var(--fill-hover);
    border-color: var(--line-strong);
  }
  .region-tile-main {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 0;
    border: 0;
    background: transparent;
    color: inherit;
    text-align: left;
    cursor: pointer;
  }
  .region-tile-bar {
    flex: none;
    width: 4px;
    height: 28px;
    border-radius: 2px;
    background: var(--tile-accent, #4c8df6);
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
  .region-tile-ops {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
  .region-tile-op {
    height: 24px;
    padding: 0 7px;
    border: 1px solid var(--line-ink);
    border-radius: 6px;
    background: var(--card);
    color: var(--ink-secondary);
    font: 500 11px/1 var(--font-ui);
    cursor: pointer;
    transition: background var(--dur-1), border-color var(--dur-1), color var(--dur-1);
  }
  .region-tile-op:hover {
    background: var(--fill-hover);
    border-color: var(--line-strong);
    color: var(--ink-emphasis);
  }
  .region-overview-foot {
    padding: 8px 14px 10px;
    border-top: 1px solid var(--line-ink);
    background: var(--fill-soft);
    color: var(--ink-tertiary);
    font: 400 11px/1.4 var(--font-ui);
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

  /* ========================================================================
   * Docked Hairline Studio Shell + 2-Cluster Header + Spine Multi-Track Dock
   * ======================================================================== */
  .canvas {
    --studio-header-h: 42px;
    --studio-status-h: 26px;
    --studio-inspector-w: 0px;
    --studio-dock-h: 0px;
    --studio-surface: var(--chrome-solid);
    --studio-surface-2: var(--page);
    --studio-elevated: var(--raised);
    --studio-surface-hover: var(--fill-hover);
    --studio-hairline: var(--line-ink);
    --studio-hairline-strong: var(--line-strong);
  }
  :root[data-theme="light"] .canvas {
    --studio-surface: var(--chrome-solid);
    --studio-surface-2: var(--page);
    --studio-elevated: var(--raised);
    --studio-surface-hover: var(--fill-hover);
    --studio-hairline: var(--line-ink);
    --studio-hairline-strong: var(--line-strong);
  }

  /* 1. Edge-to-Edge 42px Studio Header Bar */
  .canvas-header.studio-header-bar {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    height: var(--studio-header-h);
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: center;
    gap: 8px;
    padding: 0 10px;
    background: var(--studio-surface);
    border-bottom: 1px solid var(--studio-hairline);
    z-index: 42;
    pointer-events: auto;
  }
  @media (max-width: 1320px) {
    .canvas-header.studio-header-bar {
      grid-template-columns: minmax(0, 1.35fr) auto minmax(0, 1fr);
    }
  }
  @media (max-width: 1020px) {
    .canvas-header.studio-header-bar {
      display: flex;
      justify-content: space-between;
      gap: 6px;
    }
    .studio-header-left {
      flex: 1 1 auto;
    }
    .studio-header-center,
    .studio-header-right {
      flex: 0 0 auto;
    }
  }
  .studio-header-left,
  .studio-header-center,
  .studio-header-right {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
  }
  .studio-header-center { justify-content: center; }
  .studio-header-right { justify-content: flex-end; }
  .studio-header-bar .canvas-trigger {
    height: 28px;
    padding: 0 8px;
    border-radius: 6px;
    min-width: 0;
    flex: 0 1 auto;
  }
  .studio-header-bar .mini-icon-btn {
    width: 28px;
    height: 28px;
    border-radius: 6px;
    flex: 0 0 auto;
  }
  .studio-header-bar .header-guide-btn {
    height: 26px;
    padding: 0 9px;
    border-radius: 6px;
    font-size: 11.5px;
  }
  .studio-header-bar .canvas-menu {
    top: calc(var(--studio-header-h) + 6px);
    left: 10px;
  }
  .studio-header-bar .review-queue-panel {
    top: calc(var(--studio-header-h) + 6px);
    right: 10px;
    left: auto;
  }
  .studio-mode-switch {
    display: inline-flex;
    align-items: center;
    padding: 2px;
    border-radius: 7px;
    background: var(--studio-surface-2);
    border: 1px solid var(--studio-hairline);
    gap: 2px;
  }
  .studio-mode-btn {
    height: 24px;
    padding: 0 11px;
    border: 0;
    border-radius: 5px;
    background: transparent;
    color: var(--ink-secondary);
    font: 600 11px/1 var(--font-ui);
    cursor: pointer;
    transition: background-color 120ms ease, color 120ms ease;
  }
  .studio-mode-btn:hover { color: var(--ink-primary); }
  .studio-mode-btn[aria-pressed="true"] {
    background: var(--studio-elevated);
    color: var(--ink-emphasis);
  }
  :root[data-theme="light"] .studio-mode-btn[aria-pressed="true"] {
    background: #ffffff;
    color: var(--ink-emphasis);
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
  }
  .studio-pane-btn[aria-pressed="true"] {
    background: var(--fill-selected);
    color: var(--ink-emphasis);
  }
  :root[data-theme="light"] .studio-pane-btn[aria-pressed="true"] {
    background: var(--fill-selected);
    color: var(--ink-emphasis);
  }
  .studio-pane-btn:disabled {
    opacity: 0.32;
    cursor: default;
  }

  /* 2. Rulers Strictly Clipped Inside Unobstructed Studio Canvas */
  .canvas-ruler-corner {
    top: var(--studio-header-h) !important;
    left: 0 !important;
    background: var(--studio-surface) !important;
    border-right: 1px solid var(--studio-hairline);
    border-bottom: 1px solid var(--studio-hairline);
  }
  .canvas-ruler-top {
    top: var(--studio-header-h) !important;
    left: 20px !important;
    width: calc(100% - 20px - var(--studio-inspector-w)) !important;
    border-bottom: 1px solid var(--studio-hairline);
  }
  .canvas-ruler-left {
    top: calc(var(--studio-header-h) + 20px) !important;
    left: 0 !important;
    height: calc(100% - var(--studio-header-h) - 20px - var(--studio-status-h) - var(--studio-dock-h)) !important;
    border-right: 1px solid var(--studio-hairline);
  }
  .canvas-ruler-guides {
    top: calc(var(--studio-header-h) + 20px);
    bottom: calc(var(--studio-status-h) + var(--studio-dock-h));
    right: var(--studio-inspector-w);
  }

  /* 3. Edge-to-Edge Docked Right Inspector (No Floating Card Shadow!) */
  .inspector-dock.studio-inspector-dock {
    position: fixed;
    top: var(--studio-header-h);
    right: 0;
    bottom: calc(var(--studio-status-h) + var(--studio-dock-h));
    width: var(--studio-inspector-w);
    pointer-events: none;
    z-index: 36;
  }
  .inspector-panel.studio-inspector-panel {
    position: absolute;
    inset: 0;
    width: 100%;
    max-height: none;
    height: 100%;
    border-radius: 0;
    border: 0;
    border-left: 1px solid var(--studio-hairline);
    background: var(--studio-surface);
    box-shadow: none;
    backdrop-filter: none;
    animation: none;
    pointer-events: auto;
    display: flex;
    flex-direction: column;
  }
  .inspector-panel.studio-inspector-panel[hidden] { display: none !important; }
  .studio-inspector-resize {
    position: absolute;
    top: 0;
    bottom: 0;
    left: -3px;
    width: 6px;
    cursor: ew-resize;
    z-index: 8;
    transition: background-color 120ms ease;
  }
  .studio-inspector-resize:hover,
  .studio-inspector-resize[data-active="true"] {
    background: var(--select-stroke);
  }

  /* Hairline Underline Tabs (Replacing Chunky Rounded Pills) */
  .inspector-tabs.studio-inspector-tabs {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: minmax(0, 1fr);
    gap: 0;
    padding: 0 10px;
    margin: 0;
    height: 36px;
    flex: none;
    background: transparent;
    border: 0;
    border-bottom: 1px solid var(--studio-hairline);
    border-radius: 0;
  }
  .studio-inspector-tabs .inspector-tab {
    height: 36px;
    border-radius: 0;
    background: transparent !important;
    box-shadow: none !important;
    color: var(--ink-secondary);
    font: 600 11.5px/1 var(--font-ui);
    position: relative;
    padding: 0;
  }
  .studio-inspector-tabs .inspector-tab:hover { color: var(--ink-primary); }
  .studio-inspector-tabs .inspector-tab[aria-selected="true"] {
    color: var(--ink-emphasis) !important;
    font-weight: 600;
  }
  .studio-inspector-tabs .inspector-tab[aria-selected="true"]::after {
    content: "";
    position: absolute;
    left: 14%;
    right: 14%;
    bottom: 0;
    height: 2px;
    border-radius: 2px 2px 0 0;
    background: var(--control-accent);
  }
  .studio-inspector-panel .inspector-body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .qa-identity-card {
    display: grid;
    gap: 8px;
    padding-bottom: 10px;
    border-bottom: 1px solid var(--studio-hairline);
  }
  .qa-dock-bridge {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 7px 9px;
    border-radius: 7px;
    background: var(--studio-surface-2);
    border: 1px solid var(--studio-hairline);
    font: 500 11px/1.2 var(--font-ui);
    color: var(--ink-secondary);
  }
  .qa-dock-bridge-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .qa-open-dock-btn { width: 100%; justify-content: center; }

  /* 4. Artboard Header — Strict 2-Cluster Alignment (Left Text | Right Pills) */
  .artboard-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .artboard-head-left {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    flex: 1;
  }
  .artboard-head-right {
    display: flex;
    align-items: center;
    gap: 5px;
    flex: none;
  }
  .artboard-head-left .artboard-title {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .artboard-head-left .artboard-meta {
    flex: none;
    opacity: 0.62;
    font: 400 10.5px/1 var(--font-mono);
  }
  .artboard-head-right .artboard-frozen-badge,
  .artboard-head-right .artboard-kind {
    height: 18px;
    display: inline-flex;
    align-items: center;
    padding: 0 6px;
    border-radius: 999px;
    font-size: 10px;
    line-height: 1;
  }

  /* 5. Single Light Floating Tools Pill — Respects Dock, Header & Inspector Bounds */
  .tools {
    transition: top 140ms ease, bottom 140ms ease, left 140ms ease, right 140ms ease, box-shadow var(--dur-1) var(--ease-out);
  }
  .tools[data-dragging="true"] {
    transition: none !important;
    box-shadow: 0 22px 48px rgba(0, 0, 0, 0.45);
  }
  .tools[data-dock="left"],
  .tools[data-dock="right"] {
    overflow-y: auto;
    overflow-x: hidden;
    scrollbar-width: none;
  }
  .tools[data-dock="left"]::-webkit-scrollbar,
  .tools[data-dock="right"]::-webkit-scrollbar {
    display: none;
  }
  .tools[data-dock="top"],
  .tools[data-dock="bottom"] {
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
  }
  .tools[data-dock="top"]::-webkit-scrollbar,
  .tools[data-dock="bottom"]::-webkit-scrollbar {
    display: none;
  }
  .minimap-card {
    right: calc(var(--studio-inspector-w) + 14px) !important;
    bottom: calc(var(--studio-status-h) + var(--studio-dock-h) + 14px) !important;
  }
  .assembly-edit-banner {
    top: calc(var(--studio-header-h) + 28px) !important;
    left: calc((100% - var(--studio-inspector-w)) / 2) !important;
  }
  .toast {
    left: calc((100% - var(--studio-inspector-w)) / 2) !important;
    bottom: calc(var(--studio-status-h) + var(--studio-dock-h) + 64px) !important;
  }

  /* 6. Edge-to-Edge 26px Studio Status Bar */
  .studio-status-bar {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    height: var(--studio-status-h);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 0 10px;
    background: var(--studio-surface);
    border-top: 1px solid var(--studio-hairline);
    z-index: 42;
    font-size: 11px;
    color: var(--ink-secondary);
  }
  .studio-status-left,
  .studio-status-right {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .studio-status-btn.canvas-id-copy {
    position: static;
    height: 20px;
    padding: 0 6px;
    border-radius: 4px;
    border: 0;
    background: transparent;
    box-shadow: none;
    color: var(--ink-secondary);
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 11px;
    cursor: pointer;
  }
  .studio-status-btn.canvas-id-copy:hover {
    background: var(--studio-surface-hover);
    color: var(--ink-primary);
  }
  .studio-status-btn.canvas-id-copy svg { width: 11px; height: 11px; }
  .studio-status-meta {
    font: 400 11px/1 var(--font-mono);
    color: var(--ink-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .studio-status-timeline-btn {
    height: 20px;
    padding: 0 8px;
    border: 1px solid var(--studio-hairline);
    border-radius: 4px;
    background: var(--studio-surface-2);
    color: var(--ink-secondary);
    font: 600 10.5px/1 var(--font-ui);
    cursor: pointer;
    white-space: nowrap;
  }
  .studio-status-timeline-btn:hover {
    color: var(--ink-primary);
    border-color: var(--studio-hairline-strong);
  }
  .studio-status-timeline-btn[aria-pressed="true"] {
    background: var(--studio-elevated);
    border-color: var(--studio-hairline-strong);
    color: var(--ink-emphasis);
  }
  :root[data-theme="light"] .studio-status-timeline-btn[aria-pressed="true"] {
    background: var(--studio-elevated);
    border-color: var(--studio-hairline-strong);
    color: var(--ink-emphasis);
  }
  .zoom.studio-status-zoom {
    position: static;
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 0;
    background: transparent;
    border: 0;
    box-shadow: none;
    border-radius: 0;
  }
  .studio-status-icon {
    width: 22px;
    height: 20px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--ink-secondary);
    display: inline-grid;
    place-items: center;
    cursor: pointer;
  }
  .studio-status-icon:hover {
    background: var(--studio-surface-hover);
    color: var(--ink-primary);
  }
  .studio-status-icon svg { width: 13px; height: 13px; }
  .studio-status-zoom .zoom-readout {
    height: 20px;
    min-width: 42px;
    padding: 0 5px;
    font-size: 11px;
    border-radius: 4px;
  }
  .studio-status-bar .separator {
    width: 1px;
    height: 12px;
    background: var(--studio-hairline);
  }

  /* 7. Spine / Rive-Grade Collapsible Multi-Track Dopesheet Dock */
  .studio-workbench-dock {
    position: fixed;
    left: 0;
    right: 0;
    bottom: var(--studio-status-h);
    height: var(--studio-dock-h);
    background: var(--studio-surface);
    border-top: 1px solid var(--studio-hairline-strong);
    z-index: 40;
    display: flex;
    flex-direction: column;
    user-select: none;
  }
  .studio-workbench-dock[hidden] { display: none !important; }
  .studio-dock-resize {
    position: absolute;
    top: -3px;
    left: 0;
    right: 0;
    height: 6px;
    cursor: ns-resize;
    z-index: 4;
  }
  .studio-dock-resize:hover,
  .studio-dock-resize[data-active="true"] {
    background: var(--select-stroke);
  }
  .studio-dock-body {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  /* ─── Studio Pro Multi-Track Dopesheet Dock (Flat Matte Palette + Rounded UI Font) ─── */
  .tdock-shell {
    --tdock-head-h: 48px;
    --tdock-row-h: 28px;
    --tdock-c-blue: #5b93ec;
    --tdock-c-blue-bg: #222936;
    --tdock-c-blue-bd: #314159;
    --tdock-c-blue-ink: #c6daf8;
    --tdock-c-green: #4ea87a;
    --tdock-c-green-bg: #1e2d26;
    --tdock-c-green-bd: #2d473b;
    --tdock-c-green-ink: #bce3cd;
    --tdock-c-amber: #c9a25e;
    --tdock-c-amber-bg: #2e281d;
    --tdock-c-amber-bd: #483d29;
    --tdock-c-amber-ink: #e8d5ae;
    --tdock-c-coral: #d47f5d;
    --tdock-c-coral-bg: #2f2320;
    --tdock-c-coral-bd: #4a342e;
    --tdock-c-coral-ink: #ecc5b5;
    --tdock-c-plum: #9783d6;
    --tdock-c-plum-bg: #262333;
    --tdock-c-plum-bd: #3c3654;
    --tdock-c-plum-ink: #d1c6f0;
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    font-family: var(--font-ui);
  }
  :root[data-theme="light"] .tdock-shell {
    --tdock-c-blue: #3b76d8;
    --tdock-c-blue-bg: #eaf1fc;
    --tdock-c-blue-bd: #c5d8f6;
    --tdock-c-blue-ink: #1f4b99;
    --tdock-c-green: #2b8a5c;
    --tdock-c-green-bg: #e8f4ee;
    --tdock-c-green-bd: #bfe0ce;
    --tdock-c-green-ink: #1b5e3e;
    --tdock-c-amber: #a67a2e;
    --tdock-c-amber-bg: #f7f0e1;
    --tdock-c-amber-bd: #e3d0a8;
    --tdock-c-amber-ink: #6e4e16;
    --tdock-c-coral: #bd5e3a;
    --tdock-c-coral-bg: #f8ece7;
    --tdock-c-coral-bd: #e5c5b8;
    --tdock-c-coral-ink: #7d381e;
    --tdock-c-plum: #6c54b8;
    --tdock-c-plum-bg: #efeaf8;
    --tdock-c-plum-bd: #d1c6ea;
    --tdock-c-plum-ink: #483485;
  }
  .tdock-svg-ico {
    display: block;
    flex: none;
  }
  .tdock-bar {
    height: 36px;
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 0 10px;
    background: var(--studio-surface);
    border-bottom: 1px solid var(--studio-hairline);
    overflow-x: auto;
    scrollbar-width: none;
  }
  .tdock-bar::-webkit-scrollbar { display: none; }
  .tdock-bar-cluster {
    display: flex;
    align-items: center;
    gap: 4px;
    flex: none;
  }
  .tdock-bar-sep {
    width: 1px;
    height: 14px;
    margin: 0 3px;
    background: var(--studio-hairline-strong);
    flex: none;
  }
  .tdock-play-btn {
    height: 24px;
    padding: 0 10px;
    border: 1px solid transparent;
    border-radius: 5px;
    background: var(--action-bg);
    color: var(--action-ink);
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font: 600 11px/1 var(--font-ui);
    cursor: pointer;
    white-space: nowrap;
    transition: background-color 110ms ease, color 110ms ease, opacity 110ms ease;
  }
  .tdock-play-btn:hover { opacity: 0.9; }
  .tdock-play-btn[aria-pressed="true"] {
    background: var(--select-stroke);
    color: #ffffff;
  }
  .tdock-icon-btn,
  .tdock-action-btn,
  .tdock-toggle-btn {
    height: 24px;
    padding: 0 7px;
    border: 1px solid transparent;
    border-radius: 6px;
    background: transparent;
    color: var(--ink-secondary);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    font: 500 11px/1 var(--font-ui);
    cursor: pointer;
    white-space: nowrap;
    transition: background-color 110ms ease, color 110ms ease, border-color 110ms ease;
  }
  .tdock-icon-btn {
    width: 24px;
    padding: 0;
  }
  .tdock-icon-btn:hover,
  .tdock-action-btn:hover,
  .tdock-toggle-btn:hover {
    background: var(--studio-surface-hover);
    color: var(--ink-emphasis);
    border-color: transparent;
  }
  .tdock-icon-btn:disabled,
  .tdock-action-btn:disabled,
  .tdock-toggle-btn:disabled {
    opacity: 0.32;
    cursor: not-allowed;
  }
  .tdock-icon-btn[aria-pressed="true"],
  .tdock-toggle-btn[aria-pressed="true"] {
    background: color-mix(in srgb, var(--select-stroke) 14%, transparent);
    border-color: transparent;
    color: var(--select-stroke);
  }
  .tdock-rec-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--ink-tertiary);
    flex: none;
  }
  .tdock-autokey-btn[aria-pressed="true"] {
    background: color-mix(in srgb, var(--danger-ink) 14%, transparent);
    color: var(--danger-ink);
  }
  .tdock-autokey-btn[aria-pressed="true"] .tdock-rec-dot {
    background: var(--danger-ink);
  }
  .tdock-zoom-readout {
    min-width: 40px;
    font: 500 10.5px/1 var(--font-mono);
    font-variant-numeric: tabular-nums;
  }
  .tdock-speed-group {
    display: inline-flex;
    padding: 2px;
    gap: 1px;
    border: none;
    border-radius: 6px;
    background: var(--studio-surface-2);
  }
  .tdock-speed-btn {
    height: 20px;
    padding: 0 6px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--ink-secondary);
    font: 500 10.5px/1 var(--font-mono);
    cursor: pointer;
    transition: background-color 110ms ease, color 110ms ease;
  }
  .tdock-speed-btn:hover {
    color: var(--ink-emphasis);
  }
  .tdock-speed-btn[aria-pressed="true"] {
    background: var(--studio-elevated);
    color: var(--ink-emphasis);
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.14);
  }
  .tdock-fps-select {
    height: 24px;
    padding: 0 6px;
    border-radius: 6px;
    border: 1px solid transparent;
    background: transparent;
    color: var(--ink-secondary);
    font: 500 11px/1 var(--font-ui);
    cursor: pointer;
  }
  .tdock-fps-select:hover {
    background: var(--studio-surface-hover);
    color: var(--ink-emphasis);
  }
  .tdock-anim-pill {
    max-width: 148px;
    padding: 0 8px;
    background: color-mix(in srgb, var(--select-stroke) 10%, transparent);
    color: var(--ink-emphasis);
    font-weight: 600;
  }
  .tdock-anim-pill span:last-child {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .tdock-anim-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--select-stroke);
    flex: none;
  }

  /* ── Right-Sidebar Blockbench Animations Tab ──────────────────────────── */
  .anim-tab {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 2px 0 16px;
  }
  .anim-debug-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 3px;
    color: var(--ink-secondary);
    font: 500 11px/1.2 var(--font-ui);
  }
  .anim-debug-bar > span { margin-right: 2px; }
  .anim-debug-bar .anim-ghost-btn { padding-inline: 5px; }
  .anim-debug-speed {
    height: 24px;
    padding: 0 2px;
    border: 0;
    border-radius: 5px;
    background: var(--studio-surface-2);
    color: inherit;
    font: 500 11px var(--font-mono);
  }
  .anim-debug-speed:disabled { opacity: 0.45; }
  .qa-copy-knobs { align-self: flex-start; margin: 0 0 8px; }
  .anim-tab-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .anim-tab-title-wrap {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .anim-tab-title {
    font: 600 12px/1.2 var(--font-ui);
    color: var(--ink-emphasis);
  }
  .anim-tab-count {
    padding: 1px 6px;
    border-radius: 999px;
    background: var(--studio-surface-2);
    color: var(--ink-secondary);
    font: 600 10px/1.3 var(--font-mono);
  }
  .anim-ghost-btn {
    height: 24px;
    padding: 0 8px;
    border: 1px solid transparent;
    border-radius: 6px;
    background: transparent;
    color: var(--ink-secondary);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    font: 500 11px/1 var(--font-ui);
    cursor: pointer;
    white-space: nowrap;
    transition: background-color 110ms ease, color 110ms ease;
  }
  .anim-ghost-btn:hover:not(:disabled) {
    background: var(--studio-surface-hover);
    color: var(--ink-emphasis);
  }
  .anim-ghost-btn.accent {
    color: var(--select-stroke);
    background: color-mix(in srgb, var(--select-stroke) 10%, transparent);
  }
  .anim-ghost-btn.accent:hover:not(:disabled) {
    background: color-mix(in srgb, var(--select-stroke) 18%, transparent);
    color: var(--select-stroke);
  }
  .anim-ghost-btn:disabled {
    opacity: 0.38;
    cursor: not-allowed;
  }
  .anim-primary-btn {
    height: 26px;
    padding: 0 12px;
    border: none;
    border-radius: 6px;
    background: var(--select-stroke);
    color: #081216;
    font: 600 11px/1 var(--font-ui);
    cursor: pointer;
    transition: opacity 110ms ease;
  }
  .anim-primary-btn:hover:not(:disabled) { opacity: 0.9; }
  .anim-primary-btn:disabled { opacity: 0.45; cursor: not-allowed; }
  .anim-create-card,
  .anim-props-card {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px;
    border-radius: 8px;
    background: var(--studio-surface-2);
    border: 1px solid var(--studio-hairline);
  }
  .anim-preset-row {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .anim-preset-chip {
    height: 22px;
    padding: 0 8px;
    border: none;
    border-radius: 999px;
    background: var(--studio-surface);
    color: var(--ink-secondary);
    font: 500 10.5px/1 var(--font-ui);
    cursor: pointer;
  }
  .anim-preset-chip:hover {
    background: color-mix(in srgb, var(--select-stroke) 16%, transparent);
    color: var(--ink-emphasis);
  }
  .anim-form-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 6px;
  }
  .anim-form-row {
    display: flex;
    align-items: flex-end;
    gap: 6px;
  }
  .anim-mini-field {
    display: flex;
    flex-direction: column;
    gap: 3px;
    flex: 1;
    min-width: 0;
  }
  .anim-mini-field span {
    font: 500 10px/1.2 var(--font-ui);
    color: var(--ink-muted);
  }
  .anim-input {
    width: 100%;
    height: 26px;
    padding: 0 8px;
    border-radius: 6px;
    border: 1px solid var(--studio-hairline);
    background: var(--input-bg);
    color: var(--ink-primary);
    font: 500 11.5px/1 var(--font-ui);
    box-sizing: border-box;
    outline: none;
  }
  .anim-input.mono { font-family: var(--font-mono); font-size: 11px; }
  .anim-input:focus { border-color: var(--select-stroke); }
  .anim-loop-seg {
    display: inline-flex;
    padding: 2px;
    gap: 1px;
    border-radius: 6px;
    background: var(--studio-surface);
    flex: none;
  }
  .anim-seg-btn {
    height: 22px;
    padding: 0 7px;
    border: none;
    border-radius: 4px;
    background: transparent;
    color: var(--ink-secondary);
    font: 500 10.5px/1 var(--font-ui);
    cursor: pointer;
  }
  .anim-seg-btn[aria-pressed="true"] {
    background: var(--studio-elevated);
    color: var(--ink-emphasis);
  }
  .anim-form-actions {
    display: flex;
    justify-content: flex-end;
    gap: 6px;
    padding-top: 2px;
  }
  .anim-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .anim-row {
    position: relative;
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 6px 7px;
    border-radius: 7px;
    cursor: pointer;
    transition: background-color 100ms ease;
  }
  .anim-row:hover {
    background: var(--studio-surface-hover);
  }
  .anim-row[data-active="true"] {
    background: color-mix(in srgb, var(--select-stroke) 12%, transparent);
  }
  .anim-row[data-active="true"]::before {
    content: "";
    position: absolute;
    left: 0;
    top: 6px;
    bottom: 6px;
    width: 2.5px;
    border-radius: 999px;
    background: var(--select-stroke);
  }
  .anim-row-play {
    width: 22px;
    height: 22px;
    padding: 0;
    border: none;
    border-radius: 5px;
    background: transparent;
    color: var(--ink-secondary);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    flex: none;
  }
  .anim-row[data-active="true"] .anim-row-play {
    color: var(--select-stroke);
  }
  .anim-row-play:hover {
    background: color-mix(in srgb, var(--select-stroke) 18%, transparent);
    color: var(--ink-emphasis);
  }
  .anim-row-info {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .anim-row-name-line {
    display: flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
  }
  .anim-row-name {
    font: 500 12px/1.25 var(--font-ui);
    color: var(--ink-primary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .anim-row[data-active="true"] .anim-row-name {
    color: var(--ink-emphasis);
    font-weight: 600;
  }
  .anim-row-tag {
    flex: none;
    padding: 0 5px;
    border-radius: 4px;
    background: color-mix(in srgb, var(--select-stroke) 16%, transparent);
    color: var(--select-stroke);
    font: 600 9.5px/1.5 var(--font-ui);
  }
  .anim-row-sub {
    font: 400 10.5px/1.2 var(--font-mono);
    color: var(--ink-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .anim-loop-pill {
    flex: none;
    height: 20px;
    padding: 0 6px;
    border: none;
    border-radius: 4px;
    background: transparent;
    color: var(--ink-muted);
    font: 500 10px/20px var(--font-ui);
    cursor: pointer;
  }
  .anim-loop-pill:hover:not(:disabled):not(.static) {
    background: var(--studio-surface-hover);
    color: var(--ink-emphasis);
  }
  .anim-loop-pill[data-mode="loop"] {
    color: var(--select-stroke);
  }
  .anim-loop-pill.static {
    cursor: default;
  }
  .anim-row-ops {
    display: none;
    align-items: center;
    gap: 2px;
    flex: none;
  }
  .anim-row:hover .anim-row-ops,
  .anim-row:focus-within .anim-row-ops,
  .anim-row-ops:has(.confirm) {
    display: inline-flex;
  }
  .anim-row-op {
    height: 22px;
    min-width: 22px;
    padding: 0 4px;
    border: none;
    border-radius: 5px;
    background: transparent;
    color: var(--ink-secondary);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font: 600 10px/1 var(--font-ui);
    cursor: pointer;
  }
  .anim-row-op:hover:not(:disabled) {
    background: var(--studio-surface-hover);
    color: var(--ink-emphasis);
  }
  .anim-row-op.danger:hover:not(:disabled),
  .anim-row-op.danger.confirm {
    background: color-mix(in srgb, var(--danger-ink) 16%, transparent);
    color: var(--danger-ink);
  }
  .anim-row-op:disabled {
    opacity: 0.3;
    cursor: not-allowed;
  }
  .anim-props-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font: 600 11px/1.2 var(--font-ui);
    color: var(--ink-secondary);
  }
  .anim-prop-row {
    display: grid;
    grid-template-columns: 40px minmax(0, 1fr);
    align-items: center;
    gap: 6px;
  }
  .anim-prop-row span {
    font: 500 11px/1.2 var(--font-ui);
    color: var(--ink-muted);
  }
  .anim-props-footer {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 6px;
    padding-top: 2px;
  }
  .anim-legacy-hint {
    padding: 9px 10px;
    border-radius: 7px;
    background: var(--studio-surface-2);
    color: var(--ink-muted);
    font: 400 11px/1.45 var(--font-ui);
  }
  .tdock-readout {
    font: 600 10.5px/1 var(--font-mono);
    color: var(--ink-primary);
    padding: 0 6px;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  /* 3-Column Split Body: Track Tree (resizable) | Dopesheet (1fr) | Keyframe Drawer (resizable) */
  .tdock-body {
    --tdock-left-w: 232px;
    --tdock-insp-w: 284px;
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: var(--tdock-left-w) minmax(0, 1fr);
  }
  .tdock-body[data-inspector-open="true"] {
    grid-template-columns: var(--tdock-left-w) minmax(0, 1fr) var(--tdock-insp-w);
  }
  .tdock-tree-pane {
    position: relative;
    display: flex;
    flex-direction: column;
    min-height: 0;
    border-right: 1px solid var(--studio-hairline);
    background: var(--studio-surface);
  }
  .tdock-col-splitter,
  .tdock-insp-splitter {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 6px;
    cursor: ew-resize;
    z-index: 8;
    transition: background-color 120ms ease;
  }
  .tdock-col-splitter { right: -3px; }
  .tdock-insp-splitter { left: -3px; }
  .tdock-col-splitter:hover,
  .tdock-col-splitter[data-active="true"],
  .tdock-insp-splitter:hover,
  .tdock-insp-splitter[data-active="true"] {
    background: var(--select-stroke);
  }
  .tdock-tree-head {
    box-sizing: border-box;
    height: var(--tdock-head-h);
    flex: none;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 3px;
    padding: 3px 8px;
    border-bottom: 1px solid var(--studio-hairline);
    background: var(--studio-surface);
  }
  .tdock-tree-head-row {
    display: flex;
    align-items: center;
    gap: 5px;
    height: 20px;
  }
  .tdock-tree-title {
    font: 600 11px/1 var(--font-ui);
    color: var(--ink-emphasis);
    white-space: nowrap;
    margin-right: auto;
  }
  .tdock-head-icon-btn {
    width: 22px;
    height: 20px;
    padding: 0;
    border-radius: 5px;
    border: 1px solid transparent;
    background: transparent;
    color: var(--ink-secondary);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    flex: none;
    transition: background-color 110ms ease, color 110ms ease;
  }
  .tdock-head-icon-btn:hover {
    background: var(--studio-surface-hover);
    color: var(--ink-emphasis);
  }
  .tdock-head-icon-btn[aria-pressed="true"] {
    background: color-mix(in srgb, var(--select-stroke) 14%, transparent);
    color: var(--select-stroke);
  }
  .tdock-filter-input {
    flex: 1;
    min-width: 0;
    height: 20px;
    padding: 0 6px;
    border-radius: 4px;
    border: 1px solid var(--studio-hairline);
    background: var(--input-bg);
    color: var(--ink-primary);
    font: 500 10.5px/1 var(--font-ui);
    outline: none;
  }
  .tdock-filter-input:focus { border-color: var(--select-stroke); }
  .tdock-chan-pills {
    display: inline-flex;
    gap: 2px;
    flex: none;
  }
  .tdock-chan-pill {
    width: 20px;
    height: 20px;
    padding: 0;
    border-radius: 4px;
    border: 1px solid transparent;
    background: transparent;
    color: var(--ink-secondary);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }
  .tdock-chan-pill:hover { background: var(--studio-surface-hover); color: var(--ink-emphasis); }
  .tdock-chan-pill[aria-pressed="true"] {
    background: var(--studio-elevated);
    border-color: var(--studio-hairline-strong);
    color: var(--ink-emphasis);
  }
  .tdock-clear-ms {
    height: 19px;
    padding: 0 6px;
    border: 1px solid var(--tdock-c-amber-bd);
    border-radius: 4px;
    background: var(--tdock-c-amber-bg);
    color: var(--tdock-c-amber-ink);
    font: 600 10px/1 var(--font-ui);
    cursor: pointer;
  }
  .tdock-tree-rows {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    scrollbar-width: none;
    padding-bottom: 24px;
  }
  .tdock-tree-rows::-webkit-scrollbar { display: none; }
  .tdock-row {
    box-sizing: border-box;
    height: var(--tdock-row-h);
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 8px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.045);
    font-size: 11.5px;
    color: var(--ink-primary);
    user-select: none;
  }
  :root[data-theme="light"] .tdock-row {
    border-bottom-color: rgba(15, 23, 42, 0.06);
  }
  .tdock-row:hover { background: var(--studio-surface-hover); }
  .tdock-overview-row {
    background: var(--studio-surface-2);
    border-bottom-color: var(--studio-hairline);
    font-weight: 600;
  }
  .tdock-ov-icon {
    color: var(--tdock-c-blue);
    width: 14px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
  }
  .tdock-group-row {
    background: var(--fill-soft);
    font-weight: 600;
  }
  .tdock-track-row {
    padding-left: 14px;
    color: var(--ink-secondary);
    cursor: pointer;
  }
  .tdock-track-row[data-active="true"],
  .tdock-track-lane[data-active="true"] {
    background: var(--fill-hover);
  }
  .tdock-track-row[data-dimmed="true"],
  .tdock-track-lane[data-dimmed="true"] { opacity: 0.34; }
  .tdock-chan-bar {
    width: 3px;
    height: 14px;
    border-radius: 2px;
    flex: none;
    background: var(--tdock-c-blue);
  }
  .tdock-chan-bar[data-channel="transform"] { background: var(--tdock-c-blue); }
  .tdock-chan-bar[data-channel="appearance"] { background: var(--tdock-c-green); }
  .tdock-chan-bar[data-channel="trimPath"] { background: var(--tdock-c-amber); }
  .tdock-chan-bar[data-channel="paint"] { background: var(--tdock-c-coral); }
  .tdock-chan-bar[data-channel="clipMask"] { background: var(--tdock-c-plum); }
  .tdock-chan-bar[data-channel="native"] { background: var(--ink-tertiary); }

  .tdock-prop-badge {
    display: inline-flex;
    align-items: center;
    height: 18px;
    padding: 0 7px;
    border-radius: 4px;
    border: 1px solid var(--tdock-c-blue-bd);
    font: 600 10.5px/1 var(--font-ui);
    background: var(--tdock-c-blue-bg);
    color: var(--tdock-c-blue-ink);
    white-space: nowrap;
  }
  .tdock-prop-badge[data-channel="appearance"] {
    background: var(--tdock-c-green-bg);
    border-color: var(--tdock-c-green-bd);
    color: var(--tdock-c-green-ink);
  }
  .tdock-prop-badge[data-channel="trimPath"] {
    background: var(--tdock-c-amber-bg);
    border-color: var(--tdock-c-amber-bd);
    color: var(--tdock-c-amber-ink);
  }
  .tdock-prop-badge[data-channel="paint"] {
    background: var(--tdock-c-coral-bg);
    border-color: var(--tdock-c-coral-bd);
    color: var(--tdock-c-coral-ink);
  }
  .tdock-prop-badge[data-channel="clipMask"] {
    background: var(--tdock-c-plum-bg);
    border-color: var(--tdock-c-plum-bd);
    color: var(--tdock-c-plum-ink);
  }
  .tdock-prop-badge[data-channel="native"] {
    background: var(--studio-surface-2);
    border-color: var(--studio-hairline);
    color: var(--ink-secondary);
  }
  .tdock-row-spacer { flex: 1; min-width: 4px; }

  .tdock-caret {
    width: 14px;
    height: 16px;
    border: 0;
    background: transparent;
    color: var(--ink-secondary);
    cursor: pointer;
    padding: 0;
    font-size: 10px;
  }
  .tdock-group-label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font: 600 11px/1 var(--font-ui);
  }
  .tdock-group-count {
    font: 600 10px/1 var(--font-mono);
    color: var(--ink-secondary);
    padding: 2px 6px;
    border-radius: 999px;
    background: var(--studio-surface-2);
  }
  .tdock-row-op {
    width: 20px;
    height: 18px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--ink-secondary);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font: 600 10px/1 var(--font-mono);
    cursor: pointer;
    padding: 0;
  }
  .tdock-addkf-op { opacity: 0.45; }
  .tdock-track-row:hover .tdock-addkf-op,
  .tdock-track-row[data-active="true"] .tdock-addkf-op { opacity: 1; }
  .tdock-row-op:hover { background: var(--studio-surface-hover); color: var(--ink-emphasis); }
  .tdock-solo-btn[aria-pressed="true"] {
    background: var(--tdock-c-amber-bg);
    color: var(--tdock-c-amber-ink);
  }
  .tdock-channel-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    flex: none;
    background: var(--tdock-c-blue);
  }
  .tdock-channel-dot[data-channel="appearance"] { background: var(--tdock-c-green); }
  .tdock-channel-dot[data-channel="trimPath"] { background: var(--tdock-c-amber); }
  .tdock-channel-dot[data-channel="paint"] { background: var(--tdock-c-coral); }
  .tdock-channel-dot[data-channel="clipMask"] { background: var(--tdock-c-plum); }

  /* Center Dopesheet Pane: 48px Sticky Header (22px Segments + 26px Calibrated Ruler) */
  .tdock-lanes-pane {
    min-width: 0;
    min-height: 0;
    overflow: auto;
    background: var(--studio-surface-2);
    position: relative;
  }
  .tdock-lanes-inner {
    position: relative;
    min-width: 100%;
    min-height: 100%;
  }
  .tdock-ruler-wrap {
    box-sizing: border-box;
    position: sticky;
    top: 0;
    height: var(--tdock-head-h);
    background: var(--studio-surface);
    border-bottom: 1px solid var(--studio-hairline);
    z-index: 4;
  }
  .svg-inline-name-input {
    position: fixed;
    z-index: 10000;
    height: 30px;
    padding: 0 8px;
    border: 1px solid var(--select-stroke);
    border-radius: 6px;
    outline: none;
    background: var(--studio-surface-2);
    color: var(--ink-emphasis);
    font: 500 12px var(--font-ui);
    box-shadow: var(--node-shadow-rest);
  }
  .tdock-segment-bands {
    box-sizing: border-box;
    position: relative;
    height: 22px;
    border-bottom: 1px solid var(--studio-hairline);
    background: var(--studio-surface);
  }
  .tdock-segment-band {
    box-sizing: border-box;
    position: absolute;
    top: 2px;
    height: 17px;
    border-radius: 4px;
    border: 1px solid var(--tdock-c-blue-bd);
    border-left: 3px solid var(--tdock-c-blue);
    background: var(--tdock-c-blue-bg);
    color: var(--tdock-c-blue-ink);
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 0 7px;
    cursor: pointer;
    user-select: none;
    overflow: hidden;
  }
  .tdock-segment-band[data-tone="1"] {
    border-color: var(--tdock-c-green-bd);
    border-left-color: var(--tdock-c-green);
    background: var(--tdock-c-green-bg);
    color: var(--tdock-c-green-ink);
  }
  .tdock-segment-band[data-tone="2"] {
    border-color: var(--tdock-c-amber-bd);
    border-left-color: var(--tdock-c-amber);
    background: var(--tdock-c-amber-bg);
    color: var(--tdock-c-amber-ink);
  }
  .tdock-segment-band[data-tone="3"] {
    border-color: var(--tdock-c-plum-bd);
    border-left-color: var(--tdock-c-plum);
    background: var(--tdock-c-plum-bg);
    color: var(--tdock-c-plum-ink);
  }
  .tdock-segment-band[data-active="true"] {
    border-color: var(--studio-hairline-strong);
  }
  .tdock-seg-ico {
    display: inline-flex;
    align-items: center;
    opacity: 0.85;
    flex: none;
  }
  .tdock-segment-label {
    font: 600 10.5px/1 var(--font-ui);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .tdock-seg-edge {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 6px;
    cursor: ew-resize;
  }
  .tdock-seg-edge.start { left: 0; }
  .tdock-seg-edge.end { right: 0; }
  .tdock-seg-edge:hover { background: rgba(255, 255, 255, 0.28); }
  .tdock-add-seg-btn {
    position: absolute;
    right: 6px;
    top: 2px;
    height: 17px;
    padding: 0 6px;
    border-radius: 4px;
    border: 1px dashed var(--studio-hairline-strong);
    background: var(--studio-surface-2);
    color: var(--ink-secondary);
    font: 600 10px/1 var(--font-ui);
    cursor: pointer;
  }
  .tdock-add-seg-btn:hover { color: var(--ink-emphasis); border-style: solid; }

  .tdock-ruler-ticks {
    box-sizing: border-box;
    position: relative;
    height: 25px;
    cursor: ew-resize;
    user-select: none;
  }
  .tdock-work-range {
    position: absolute;
    top: 0;
    bottom: 0;
    background: var(--tdock-c-blue-bg);
    border-left: 2px solid var(--tdock-c-blue);
    border-right: 2px solid var(--tdock-c-blue);
    pointer-events: none;
  }
  .tdock-ruler-minor {
    position: absolute;
    bottom: 0;
    width: 1px;
    height: 5px;
    background: var(--studio-hairline);
    pointer-events: none;
  }
  .tdock-ruler-tick {
    position: absolute;
    bottom: 0;
    height: 23px;
    padding-left: 4px;
    padding-top: 2px;
    border-left: 1px solid var(--studio-hairline-strong);
    font: 500 10px/1.1 var(--font-mono);
    color: var(--ink-secondary);
    font-variant-numeric: tabular-nums;
    pointer-events: none;
    white-space: nowrap;
  }
  .tdock-ai-pin {
    position: absolute;
    top: 1px;
    transform: translateX(-50%);
    font-size: 11px;
    line-height: 1;
    color: var(--tdock-c-plum);
    cursor: default;
    z-index: 2;
  }
  .tdock-ai-pin[data-status="revised"] { color: var(--tdock-c-green); }
  .tdock-cover-flag {
    position: absolute;
    top: 2px;
    left: 0;
    font-size: 10.5px;
    line-height: 1;
    color: rgba(245, 158, 11, 0.78);
    pointer-events: none;
    margin-left: -4px;
  }
  .tdock-cover-flag[data-custom="true"] { color: #f59e0b; text-shadow: 0 0 6px rgba(245, 158, 11, 0.55); }

  .tdock-lanes-rows {
    position: relative;
    padding-bottom: 14px;
  }
  .tdock-grid-lines {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  .tdock-grid-line {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 1px;
    background: rgba(255, 255, 255, 0.045);
  }
  :root[data-theme="light"] .tdock-grid-line { background: rgba(15, 23, 42, 0.055); }
  .tdock-lane {
    box-sizing: border-box;
    position: relative;
    height: var(--tdock-row-h);
    border-bottom: 1px solid rgba(255, 255, 255, 0.045);
  }
  :root[data-theme="light"] .tdock-lane { border-bottom-color: rgba(15, 23, 42, 0.06); }
  .tdock-overview-lane {
    background: var(--studio-surface);
    border-bottom-color: var(--studio-hairline);
  }
  .tdock-group-lane { background: var(--fill-soft); }
  .tdock-track-span {
    position: absolute;
    top: 12px;
    height: 4px;
    border-radius: 2px;
    opacity: 0.34;
    background: var(--tdock-c-blue);
    pointer-events: none;
  }
  .tdock-track-span[data-channel="appearance"] { background: var(--tdock-c-green); }
  .tdock-track-span[data-channel="trimPath"] { background: var(--tdock-c-amber); }
  .tdock-track-span[data-channel="paint"] { background: var(--tdock-c-coral); }
  .tdock-track-span[data-channel="clipMask"] { background: var(--tdock-c-plum); }
  .tdock-native-bar {
    position: absolute;
    left: 20px;
    right: 20px;
    top: 11px;
    height: 6px;
    border-radius: 3px;
    background: repeating-linear-gradient(
      -45deg,
      rgba(148, 163, 184, 0.2),
      rgba(148, 163, 184, 0.2) 6px,
      rgba(148, 163, 184, 0.06) 6px,
      rgba(148, 163, 184, 0.06) 12px
    );
  }
  .tdock-native-subgroup-row {
    padding-left: 16px;
    background: color-mix(in srgb, var(--studio-surface-2) 65%, transparent);
    border-bottom-color: color-mix(in srgb, var(--studio-hairline) 55%, transparent);
  }
  .tdock-native-row.indented {
    padding-left: 26px;
    border-bottom-color: color-mix(in srgb, var(--studio-hairline) 42%, transparent);
  }
  .tdock-native-label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font: 400 11px/1.25 var(--font-ui);
    color: var(--ink-secondary);
  }
  .tdock-native-row:hover .tdock-native-label {
    color: var(--ink-emphasis);
  }
  .tdock-native-range {
    position: absolute;
    top: 9px;
    height: 10px;
    border-radius: 4px;
    background: color-mix(in srgb, var(--select-stroke) 22%, transparent);
    border: 1px solid color-mix(in srgb, var(--select-stroke) 44%, transparent);
    cursor: pointer;
    box-sizing: border-box;
  }
  .tdock-native-range:hover {
    background: color-mix(in srgb, var(--select-stroke) 32%, transparent);
  }
  .tdock-kf-native {
    width: 7px;
    height: 7px;
    top: 10.5px;
    background: var(--select-stroke);
    border-color: var(--studio-surface-2);
    cursor: pointer;
    opacity: 0.9;
  }
  .tdock-kf {
    position: absolute;
    top: 9px;
    width: 10px;
    height: 10px;
    padding: 0;
    border: 1.5px solid var(--studio-surface-2);
    background: var(--tdock-c-blue);
    transform: translateX(-50%) rotate(45deg);
    cursor: ew-resize;
    z-index: 2;
    transition: box-shadow 80ms ease;
  }
  .tdock-kf[data-channel="appearance"] { background: var(--tdock-c-green); }
  .tdock-kf[data-channel="trimPath"] { background: var(--tdock-c-amber); }
  .tdock-kf[data-channel="paint"] { background: var(--tdock-c-coral); }
  .tdock-kf[data-channel="clipMask"] { background: var(--tdock-c-plum); }
  .tdock-kf[data-shape="linear"] { border-radius: 50%; transform: translateX(-50%); }
  .tdock-kf[data-shape="step"] { border-radius: 2px; transform: translateX(-50%); }
  .tdock-kf[data-shape="ease"] { border-radius: 2px; transform: translateX(-50%) rotate(45deg); }
  .tdock-kf-overview {
    top: 9px;
    width: 9px;
    height: 9px;
    background: var(--tdock-c-blue);
    border-color: var(--studio-surface);
    transform: translateX(-50%) rotate(45deg);
  }
  .tdock-kf-summary {
    top: 10px;
    width: 7px;
    height: 7px;
    background: var(--ink-tertiary);
    border-color: var(--studio-surface-2);
    cursor: pointer;
  }
  .tdock-kf:hover,
  .tdock-kf[data-selected="true"],
  .tdock-kf[data-dragging="true"] {
    box-shadow: 0 0 0 2px #d6a63e;
    z-index: 4;
  }

  /* Multi-Key Time-Stretch Bar & Marquee */
  .tdock-stretch-bar {
    position: absolute;
    top: 2px;
    height: 22px;
    border-radius: 4px;
    background: var(--tdock-c-amber-bg);
    border: 1px solid var(--tdock-c-amber-bd);
    pointer-events: none;
    z-index: 3;
  }
  .tdock-stretch-handle {
    position: absolute;
    top: -1px;
    bottom: -1px;
    width: 8px;
    border: 0;
    padding: 0;
    background: var(--tdock-c-amber);
    cursor: ew-resize;
    pointer-events: auto;
  }
  .tdock-stretch-handle.left { left: -4px; border-radius: 3px 0 0 3px; }
  .tdock-stretch-handle.right { right: -4px; border-radius: 0 3px 3px 0; }
  .tdock-marquee {
    position: absolute;
    background: var(--tdock-c-blue-bg);
    opacity: 0.72;
    border: 1px solid var(--tdock-c-blue);
    border-radius: 2px;
    pointer-events: none;
    z-index: 6;
  }
  .tdock-drag-badge {
    position: absolute;
    top: 24px;
    left: 0;
    transform: translateX(-50%);
    padding: 2px 7px;
    border-radius: 4px;
    background: var(--studio-surface);
    border: 1px solid var(--tdock-c-amber);
    color: var(--tdock-c-amber-ink);
    font: 600 10.5px/1.2 var(--font-mono);
    white-space: nowrap;
    pointer-events: none;
    z-index: 8;
  }

  /* Bottom-Anchored Playhead (ZERO overlap with 0ms ticks or segment labels!) */
  .tdock-playhead-head {
    position: absolute;
    bottom: 0;
    left: 0;
    width: 1.5px;
    height: 10px;
    pointer-events: none;
    z-index: 9;
    will-change: transform;
  }
  .tdock-playhead {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    width: 1.5px;
    background: #d9534f;
    pointer-events: none;
    z-index: 6;
    will-change: transform;
  }
  .tdock-playhead-chevron {
    position: absolute;
    bottom: 0;
    left: -5px;
    width: 11px;
    height: 9px;
    background: #d9534f;
    clip-path: polygon(50% 0, 100% 65%, 100% 100%, 0 100%, 0 65%);
  }
  .tdock-shell:focus {
    outline: none;
  }

  /* ─── Right Collapsible & Resizable Keyframe Parameter + Interactive Bezier Drawer ─── */
  .tdock-inspector {
    position: relative;
    display: flex;
    flex-direction: column;
    min-height: 0;
    border-left: 1px solid var(--studio-hairline);
    background: var(--studio-surface);
    overflow: hidden;
  }
  .tdock-insp-head {
    box-sizing: border-box;
    height: 32px;
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 0 8px;
    border-bottom: 1px solid var(--studio-hairline);
    background: var(--studio-surface-2);
  }
  .tdock-insp-title-wrap {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .tdock-insp-title,
  .tdock-insp-badge {
    font: 600 11px/1 var(--font-ui);
    color: var(--ink-emphasis);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .tdock-insp-count {
    font: 600 10px/1 var(--font-mono);
    color: var(--ink-secondary);
    padding: 2px 5px;
    border-radius: 4px;
    background: var(--studio-surface);
  }
  .tdock-insp-ops {
    display: flex;
    align-items: center;
    gap: 2px;
    flex: none;
  }
  .tdock-mini-btn {
    width: 21px;
    height: 21px;
    border: 1px solid transparent;
    border-radius: 4px;
    background: transparent;
    color: var(--ink-secondary);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    padding: 0;
  }
  .tdock-mini-btn:hover { background: var(--studio-surface-hover); color: var(--ink-emphasis); }
  .tdock-mini-btn.danger:hover { color: var(--danger-ink); background: var(--fill-hover); }
  .tdock-mini-btn:disabled { opacity: 0.35; cursor: not-allowed; }
  .tdock-insp-body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 6px 9px 8px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .tdock-time-row {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .tdock-frame-tag {
    font: 500 10.5px/1 var(--font-mono);
    color: var(--ink-muted);
    white-space: nowrap;
  }
  .tdock-param-section,
  .tdock-bezier-box {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding-top: 6px;
    border-top: 1px solid var(--studio-hairline);
  }
  .tdock-section-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }
  .tdock-section-title {
    font: 600 10.5px/1 var(--font-ui);
    color: var(--ink-secondary);
  }
  .tdock-link-btn {
    border: 0;
    background: transparent;
    color: var(--ink-secondary);
    font: 600 10.5px/1 var(--font-ui);
    cursor: pointer;
    padding: 0;
  }
  .tdock-link-btn:hover { color: var(--ink-emphasis); }
  .tdock-param-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 5px 8px;
  }
  .tdock-param-field {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
  }
  .tdock-param-label {
    font: 600 10.5px/1 var(--font-ui);
    color: var(--ink-secondary);
    min-width: 28px;
    white-space: nowrap;
  }
  .tdock-scrub-label {
    cursor: ew-resize;
    user-select: none;
  }
  .tdock-scrub-label:hover,
  .tdock-scrub-label[data-scrubbing="true"] {
    color: var(--select-stroke);
  }
  .tdock-param-input-wrap {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 3px;
  }
  .tdock-param-input {
    width: 100%;
    min-width: 0;
    height: 22px;
    padding: 0 5px;
    border-radius: 4px;
    border: 1px solid var(--studio-hairline);
    background: var(--input-bg);
    color: var(--ink-primary);
    font: 600 11px/1 var(--font-mono);
    font-variant-numeric: tabular-nums;
  }
  .tdock-param-input.compact { width: 54px; flex: none; }
  .tdock-param-input.text { font-family: var(--font-ui); }
  .tdock-param-unit {
    font: 600 10px/1 var(--font-mono);
    color: var(--ink-secondary);
  }
  .tdock-slider-row,
  .tdock-color-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .tdock-slider-row input[type="range"] { flex: 1; accent-color: var(--select-stroke); }
  .tdock-color-swatch {
    width: 28px;
    height: 22px;
    padding: 0;
    border: 1px solid var(--studio-hairline);
    border-radius: 4px;
    background: transparent;
    cursor: pointer;
  }
  .tdock-bool-seg {
    display: grid;
    grid-template-columns: 1fr 1fr;
    border: 1px solid var(--studio-hairline);
    border-radius: 5px;
    overflow: hidden;
  }
  .tdock-bool-seg button {
    height: 24px;
    border: 0;
    background: var(--studio-surface-2);
    color: var(--ink-secondary);
    font: 600 10.5px/1 var(--font-ui);
    cursor: pointer;
  }
  .tdock-bool-seg button[aria-pressed="true"] {
    background: var(--tdock-c-green-bg);
    color: var(--tdock-c-green-ink);
  }
  .tdock-preset-select {
    height: 22px;
    max-width: 158px;
    padding: 0 5px;
    border-radius: 4px;
    border: 1px solid var(--studio-hairline);
    background: var(--input-bg);
    color: var(--ink-primary);
    font: 600 10.5px/1 var(--font-ui);
  }
  .tdock-preset-select.full { max-width: none; width: 100%; }

  /* Interactive SVG Bezier Curve Widget */
  .tdock-bezier-body {
    display: grid;
    grid-template-columns: 132px minmax(0, 1fr);
    gap: 8px;
    align-items: center;
  }
  .tdock-bezier-svg {
    width: 132px;
    height: 84px;
    border-radius: 5px;
    background: var(--studio-surface-2);
    border: 1px solid var(--studio-hairline);
    overflow: visible;
  }
  .tdock-bz-frame { fill: none; stroke: var(--studio-hairline); stroke-width: 1; }
  .tdock-bz-diag { stroke: var(--studio-hairline-strong); stroke-width: 1; stroke-dasharray: 3 3; }
  .tdock-bz-arm { stroke: var(--tdock-c-blue-bd); stroke-width: 1.2; }
  .tdock-bz-curve { fill: none; stroke: var(--tdock-c-blue); stroke-width: 2; }
  .tdock-bz-handle { fill: var(--tdock-c-amber); stroke: var(--studio-surface-2); stroke-width: 1.5; cursor: grab; }
  .tdock-bz-handle:active { cursor: grabbing; }
  .tdock-bz-dot { fill: var(--tdock-c-green); pointer-events: none; }
  .tdock-bz-nums {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px;
  }
  .tdock-bz-num-cell {
    display: flex;
    flex-direction: column;
    gap: 2px;
    font: 600 9.5px/1 var(--font-mono);
    color: var(--ink-secondary);
  }
  .tdock-bz-num-cell input {
    width: 100%;
    height: 20px;
    padding: 0 4px;
    border-radius: 3px;
    border: 1px solid var(--studio-hairline);
    background: var(--input-bg);
    color: var(--ink-primary);
    font: 600 10px/1 var(--font-mono);
  }

  .tdock-chip-btn {
    height: 22px;
    padding: 0 7px;
    border: 1px solid var(--studio-hairline);
    border-radius: 4px;
    background: var(--studio-surface-2);
    color: var(--ink-secondary);
    font: 600 10.5px/1 var(--font-ui);
    cursor: pointer;
    white-space: nowrap;
  }
  .tdock-chip-btn:hover { background: var(--studio-elevated); color: var(--ink-emphasis); border-color: var(--studio-hairline-strong); }
  .tdock-chip-btn.danger:hover { color: var(--danger-ink); border-color: var(--danger-ink); }
  .tdock-batch-meta { font: 600 11px/1.4 var(--font-mono); color: var(--ink-emphasis); }
  .tdock-batch-actions { display: flex; flex-wrap: wrap; gap: 5px; }
  .tdock-batch-hint { font: 500 10.5px/1.45 var(--font-ui); color: var(--ink-secondary); }

  .tdock-ai-btn {
    height: 26px;
    padding: 0 10px;
    border: 1px solid var(--tdock-c-plum-bd);
    border-radius: 5px;
    background: var(--tdock-c-plum-bg);
    color: var(--tdock-c-plum-ink);
    font: 600 11px/1 var(--font-ui);
    cursor: pointer;
    white-space: nowrap;
  }
  .tdock-ai-btn.full { width: 100%; margin-top: auto; }
  .tdock-ai-btn:hover {
    background: var(--tdock-c-plum);
    border-color: var(--tdock-c-plum);
    color: #ffffff;
  }

  /* Zero-Copy Timeline AI Todo Popover (Flat Matte Surface) */
  .tdock-ai-popover {
    position: fixed;
    width: 320px;
    padding: 13px 14px;
    border-radius: 10px;
    border: 1px solid var(--line-strong);
    background: var(--chrome-solid);
    color: var(--ink-primary);
    box-shadow: 0 16px 36px rgba(0, 0, 0, 0.45);
    z-index: 90;
    display: flex;
    flex-direction: column;
    gap: 9px;
    font-family: var(--font-ui);
  }
  :root[data-theme="light"] .tdock-ai-popover {
    background: #ffffff;
    border-color: var(--line-strong);
    color: var(--ink-primary);
    box-shadow: 0 14px 32px rgba(0, 0, 0, 0.14);
  }
  .tdock-ai-pop-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font: 600 12px/1.2 var(--font-ui);
    color: var(--ink-emphasis);
  }
  .tdock-ai-pop-sub {
    margin: 0;
    font: 500 11px/1.45 var(--font-ui);
    color: var(--ink-secondary);
  }
  .tdock-ai-pop-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }
  .tdock-ai-pop-input {
    width: 100%;
    box-sizing: border-box;
    padding: 7px 9px;
    border-radius: 6px;
    border: 1px solid var(--line-ink);
    background: var(--input-bg);
    color: var(--ink-primary);
    font: 500 11px/1.45 var(--font-ui);
    resize: vertical;
  }
  .tdock-ai-pop-actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }

  /* ─── On-Canvas Direct Manipulation Pose Gizmo & A→B Motion Path (Flat Drafting Palette) ─── */
  .pose-gizmo-overlay {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
    pointer-events: none;
    z-index: 12;
  }
  .pose-motion-path {
    fill: none;
    stroke: var(--select-stroke);
    opacity: 0.85;
    pointer-events: none;
  }
  .pose-path-key-dot {
    fill: var(--chrome-solid);
    stroke: var(--select-stroke);
    cursor: pointer;
    pointer-events: all;
  }
  .pose-path-key-dot[data-active="true"] {
    fill: #c9a25e;
    stroke: var(--chrome-solid);
  }
  .pose-gizmo-ring {
    fill: none;
    stroke: var(--select-stroke);
    opacity: 0.65;
    stroke-dasharray: 3 3;
    pointer-events: none;
  }
  .pose-gizmo-stem {
    stroke: var(--select-stroke);
    pointer-events: none;
  }
  .pose-gizmo-handle {
    pointer-events: all;
    transition: opacity 90ms ease;
  }
  .pose-gizmo-move {
    fill: var(--select-stroke);
    fill-opacity: 0.22;
    stroke: var(--select-stroke);
    cursor: move;
  }
  .pose-gizmo-move:hover { fill-opacity: 0.4; }
  .pose-gizmo-rot {
    fill: #c9a25e;
    stroke: var(--chrome-solid);
    cursor: grab;
  }
  .pose-gizmo-rot:active { cursor: grabbing; }
  .pose-gizmo-scale {
    fill: #4ea87a;
    stroke: var(--chrome-solid);
    cursor: nwse-resize;
  }
  .pose-gizmo-hud {
    position: absolute;
    top: 8px;
    left: 50%;
    transform: translateX(-50%);
    padding: 3px 9px;
    border-radius: 6px;
    background: var(--chrome-solid);
    border: 1px solid var(--line-strong);
    color: var(--ink-emphasis);
    font: 600 10.5px/1.2 var(--font-mono);
    white-space: nowrap;
    pointer-events: none;
    z-index: 15;
  }

  /* Live Collab Pill, Flat Image Inspector, In-Canvas Mask Edit & Anchored Popovers */
  .header-collab-pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 26px;
    padding: 0 9px;
    border: 1px solid var(--select-soft);
    border-radius: 6px;
    background: var(--fill-soft);
    color: var(--brand-accent);
    font: 600 11px/1 var(--font-ui);
    cursor: pointer;
    transition: background var(--dur-1), border-color var(--dur-1);
  }
  .header-collab-pill:hover { background: var(--fill-hover); border-color: var(--brand-accent); }
  .collab-spark-mini {
    width: 14px;
    height: 13px;
    flex: none;
  }
  .collab-spark-mini > path {
    fill: var(--brand-accent);
  }

  .img-insp-section {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 12px;
    border-bottom: 1px solid var(--line-ink);
  }
  .img-insp-head {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .img-insp-head-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .img-insp-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--ink-emphasis);
    font: 600 12.5px/1.2 var(--font-ui);
  }
  .img-insp-dim {
    flex: none;
    color: var(--ink-tertiary);
    font: 500 10.5px/1 var(--font-mono);
  }
  .img-insp-prompt {
    padding: 7px 9px;
    border: 1px solid var(--line-ink);
    border-radius: 7px;
    background: var(--fill-soft);
    color: var(--ink-secondary);
    font: 500 11px/1.45 var(--font-ui);
    word-break: break-word;
  }
  .img-insp-status-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }
  .img-insp-label {
    color: var(--ink-secondary);
    font: 600 11px/1.2 var(--font-ui);
  }
  .img-insp-flat-btn {
    flex: 1 1 auto;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    height: 28px;
    padding: 0 9px;
    border: 1px solid var(--line-ink);
    border-radius: 7px;
    background: var(--fill-soft);
    color: var(--ink-primary);
    font: 500 11.5px/1 var(--font-ui);
    cursor: pointer;
    white-space: nowrap;
    transition: background var(--dur-1), border-color var(--dur-1), color var(--dur-1);
  }
  .img-insp-flat-btn:hover:not(:disabled) {
    background: var(--fill-hover);
    border-color: var(--line-strong);
    color: var(--ink-emphasis);
  }
  .img-insp-flat-btn:disabled { opacity: 0.45; cursor: not-allowed; }
  .img-insp-slider-row {
    display: grid;
    grid-template-columns: 44px minmax(0, 1fr) 36px;
    align-items: center;
    gap: 8px;
    font: 500 11px/1 var(--font-ui);
    color: var(--ink-secondary);
  }
  .img-insp-slider-row input[type="range"],
  .in-canvas-mask-size input[type="range"] {
    -webkit-appearance: none;
    appearance: none;
    width: 100%;
    height: 3px;
    border-radius: 999px;
    background: var(--line-strong);
    outline: none;
    cursor: pointer;
  }
  .img-insp-slider-row input[type="range"]::-webkit-slider-thumb,
  .in-canvas-mask-size input[type="range"]::-webkit-slider-thumb {
    -webkit-appearance: none;
    appearance: none;
    width: 11px;
    height: 11px;
    border-radius: 999px;
    background: var(--brand-accent);
    border: 1.5px solid var(--bg-canvas);
    cursor: pointer;
    transition: transform var(--dur-1) var(--ease-out);
  }
  .img-insp-slider-row input[type="range"]::-webkit-slider-thumb:hover,
  .in-canvas-mask-size input[type="range"]::-webkit-slider-thumb:hover {
    transform: scale(1.16);
  }
  .img-insp-val {
    text-align: right;
    color: var(--ink-primary);
    font: 500 10.5px/1 var(--font-mono);
    font-variant-numeric: tabular-nums;
  }
  .img-insp-btn-row,
  .img-insp-bg-row {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }
  .img-insp-mini-btn {
    flex: 1 1 auto;
    height: 26px;
    padding: 0 8px;
    border: 1px solid var(--line-ink);
    border-radius: 6px;
    background: var(--fill-soft);
    color: var(--ink-primary);
    font: 500 11px/1 var(--font-ui);
    cursor: pointer;
  }
  .img-insp-mini-btn:hover {
    background: var(--fill-hover);
    border-color: var(--line-strong);
  }
  .img-insp-mini-btn[aria-pressed="true"] {
    background: var(--select-stroke);
    border-color: var(--select-stroke);
    color: #ffffff;
  }
  .img-insp-link-btn {
    border: 0;
    background: transparent;
    color: var(--ink-secondary);
    font: 500 11px/1 var(--font-ui);
    cursor: pointer;
  }
  .img-insp-link-btn:hover { color: var(--ink-emphasis); }

  /* In-Canvas Direct Circle Inpaint Mode (zero full-screen modal!) */
  .canvas[data-image-mask-edit="true"] .artboard,
  .canvas[data-image-mask-edit="true"] .canvas-item:not([data-editing-mask="true"]) {
    opacity: 0.25;
    pointer-events: none;
  }
  .canvas[data-image-mask-edit="true"] .tools,
  .canvas[data-image-mask-edit="true"] .selection-bar {
    opacity: 0;
    pointer-events: none;
  }
  .canvas-item[data-editing-mask="true"] .item-image-box {
    box-shadow: 0 0 0 2px var(--brand-accent), 0 18px 44px rgba(0, 0, 0, 0.45);
  }
  .image-mask-paint,
  .in-canvas-mask-paint {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    z-index: 12;
    cursor: crosshair;
    touch-action: none;
    pointer-events: auto;
  }
  .in-canvas-mask-bar {
    position: fixed;
    left: 50%;
    bottom: 42px;
    transform: translateX(-50%);
    z-index: 96;
    display: flex;
    flex-direction: column;
    gap: 7px;
    width: min(760px, calc(100vw - 32px));
    padding: 9px 11px;
    border-radius: 13px;
    background: var(--chrome-solid);
    border: 1px solid var(--line-strong);
    box-shadow: 0 18px 44px rgba(0, 0, 0, 0.52);
    font-family: var(--font-ui);
    box-sizing: border-box;
  }
  .in-canvas-mask-row {
    display: flex;
    align-items: center;
    gap: 7px;
    width: 100%;
    min-width: 0;
  }
  .in-canvas-mask-row.top {
    flex-wrap: nowrap;
  }
  .in-canvas-mask-row.bottom {
    flex-wrap: wrap;
  }
  .in-canvas-mask-tools {
    display: inline-flex !important;
    flex-direction: row !important;
    flex-wrap: nowrap !important;
    flex: none;
  }
  .in-canvas-mask-tools .seg-btn {
    white-space: nowrap;
    padding: 4px 10px;
  }
  .in-canvas-mask-spacer {
    flex: 1 1 auto;
    min-width: 4px;
  }
  .in-canvas-mask-size {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex: none;
    color: var(--ink-secondary);
    font: 500 11px/1 var(--font-ui);
    white-space: nowrap;
  }
  .in-canvas-mask-size input[type="range"] {
    width: 72px;
    accent-color: var(--brand-accent);
  }
  .in-canvas-mask-size-val {
    min-width: 30px;
    font: 600 11px/1 var(--font-mono);
    color: var(--ink-primary);
  }
  .in-canvas-mask-input {
    flex: 1 1 200px;
    min-width: 150px;
    height: 30px;
    padding: 0 10px;
    border: 1px solid var(--line-ink);
    border-radius: 7px;
    background: var(--input-bg);
    color: var(--ink-emphasis);
    font: 500 12px/1 var(--font-ui);
    outline: none;
    box-sizing: border-box;
  }
  .in-canvas-mask-input:focus { border-color: var(--brand-accent); }
  .in-canvas-mask-mode {
    flex: none;
    max-width: 148px;
  }
  .in-canvas-mask-model {
    flex: none;
    max-width: 120px;
  }
  .in-canvas-mask-exit {
    flex: none;
    white-space: nowrap;
  }
  .image-mask-region-badge {
    padding: 3px 8px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.05);
    border: 1px solid var(--line-ink);
    color: var(--ink-secondary);
    font: 600 11px/1.2 var(--font-ui);
    white-space: nowrap;
  }
  .image-mask-region-badge[data-selected="true"] {
    color: var(--brand-accent);
    border-color: color-mix(in srgb, var(--brand-accent) 45%, transparent);
    background: color-mix(in srgb, var(--brand-accent) 12%, transparent);
  }

  /* Anchored Flat Popovers (AI Image Gen & SVG Aspect Ratio) */
  @keyframes anchored-pop-in {
    from { opacity: 0; transform: translateY(-4px) scale(0.98); }
    to { opacity: 1; transform: translateY(0) scale(1); }
  }
  .image-gen-popover,
  .aspect-toolbar-popover {
    position: absolute;
    z-index: 94;
    left: auto;
    right: auto;
    bottom: auto;
    transform: none;
    animation: anchored-pop-in 140ms var(--ease-out) both;
    border-radius: 12px;
    box-shadow: 0 18px 44px rgba(0, 0, 0, 0.44);
  }
  .image-gen-body {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .image-gen-inline-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .image-gen-inline-label {
    flex: none;
    color: var(--ink-secondary);
    font: 600 11px/1 var(--font-ui);
  }
  .image-gen-pills {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex-wrap: wrap;
  }
  .image-gen-pill {
    height: 24px;
    padding: 0 8px;
    border: 1px solid var(--line-ink);
    border-radius: 6px;
    background: var(--fill-soft);
    color: var(--ink-secondary);
    font: 600 11px/1 var(--font-ui);
    cursor: pointer;
    transition: background var(--dur-1), border-color var(--dur-1), color var(--dur-1);
  }
  .image-gen-pill:hover { background: var(--fill-hover); color: var(--ink-emphasis); }
  .image-gen-pill[aria-pressed="true"] {
    background: var(--select-soft);
    border-color: var(--select-stroke);
    color: var(--select-stroke);
  }
  .image-gen-select {
    flex: 1 1 auto;
    max-width: none;
    min-width: 0;
    height: 28px;
    padding: 0 24px 0 9px;
    border: 1px solid var(--line-ink);
    border-radius: 7px;
    background-color: var(--fill-soft);
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12' fill='none' stroke='%239aa3b2' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M3 4.5L6 7.5L9 4.5'/%3E%3C/svg%3E");
    background-repeat: no-repeat;
    background-position: right 7px center;
    color: var(--ink-primary);
    font: 500 11.5px/1 var(--font-ui);
    -webkit-appearance: none;
    appearance: none;
    outline: none;
    cursor: pointer;
    transition: border-color var(--dur-1), background-color var(--dur-1);
  }
  .image-gen-select:hover:not(:disabled) {
    background-color: var(--fill-hover);
    border-color: var(--line-strong);
  }
  .image-gen-select:focus {
    border-color: var(--select-stroke);
  }
  .image-gen-select:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .image-gen-select option,
  .canvas-pref-select option {
    background: var(--card, #1d2026);
    color: var(--ink-primary, #e6eaf2);
  }
  .image-gen-hint {
    padding: 6px 8px;
    border-radius: 6px;
    background: var(--fill-soft);
    color: var(--ink-secondary);
    font: 500 11px/1.4 var(--font-ui);
  }
  .image-gen-hint[data-tone="error"] {
    background: rgba(240, 117, 110, 0.12);
    color: var(--danger-ink);
  }
  .image-gen-confirm {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    padding: 7px 9px;
    border: 1px solid var(--line-ink);
    border-radius: 7px;
    background: var(--fill-soft);
    line-height: 1.35;
  }
  .image-gen-confirm input[type="checkbox"] {
    margin-top: 1px;
    accent-color: var(--select-stroke);
  }
  .image-gen-footer {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    padding-top: 6px;
    border-top: 1px solid var(--line-ink);
  }
  .image-gen-submit {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    height: 30px;
    padding: 0 14px;
    border: 1px solid var(--select-stroke);
    border-radius: 7px;
    background: var(--select-stroke);
    color: #091316;
    font: 600 12px/1 var(--font-ui);
    cursor: pointer;
    white-space: nowrap;
    transition: filter var(--dur-1), opacity var(--dur-1);
  }
  .image-gen-submit:hover:not(:disabled) {
    filter: brightness(1.08);
  }
  .image-gen-submit:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .mk-pill {
    display: inline-flex;
    align-items: center;
    height: 20px;
    padding: 0 7px;
    border: 1px solid var(--line-ink);
    border-radius: 999px;
    background: var(--fill-soft);
    color: var(--ink-secondary);
    font: 500 10.5px/1 var(--font-ui);
  }
  .in-canvas-mask-model {
    max-width: 144px;
  }
  .image-mask-prompt {
    width: 100%;
    padding: 8px 10px;
    border: 1px solid var(--line-ink);
    border-radius: 8px;
    background: var(--input-bg);
    color: var(--ink-emphasis);
    font: 500 12px/1.45 var(--font-ui);
    resize: vertical;
    outline: none;
  }
  .image-mask-prompt:focus { border-color: var(--select-stroke); }
  .image-mask-confirm {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--ink-secondary);
    font: 500 11px/1.2 var(--font-ui);
    cursor: pointer;
  }
  .image-mask-confirm.warn { color: var(--danger-ink); }

  /* Categorized Canvas Settings Controls */
  .canvas-settings-popover {
    z-index: 80;
    bottom: 44px;
    right: 16px;
    width: min(312px, calc(100vw - 24px));
    max-height: min(520px, calc(100vh - 96px));
  }
  .canvas-settings-body {
    max-height: min(460px, calc(100vh - 140px));
    overflow-y: auto;
  }
  .canvas-pref-row,
  .canvas-pref-select-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 4px 0;
    color: var(--ink-primary);
    font: 500 11.5px/1.3 var(--font-ui);
  }
  .canvas-pref-row input[type="checkbox"] {
    accent-color: var(--select-stroke);
    cursor: pointer;
  }
  .canvas-pref-select {
    height: 26px;
    max-width: 146px;
    padding: 0 22px 0 8px;
    border: 1px solid var(--line-ink);
    border-radius: 6px;
    background-color: var(--input-bg);
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12' fill='none' stroke='%239aa3b2' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M3 4.5L6 7.5L9 4.5'/%3E%3C/svg%3E");
    background-repeat: no-repeat;
    background-position: right 6px center;
    color: var(--ink-primary);
    font: 500 11px/1 var(--font-ui);
    -webkit-appearance: none;
    appearance: none;
    outline: none;
    cursor: pointer;
  }

  /* --- Upgraded Image Composer, Crop/Outpaint, Job Recovery, Reference Wires & Loop Toggle --- */
  .tdock-loop-btn[data-active="true"] {
    color: var(--select-stroke);
    background: color-mix(in srgb, var(--select-stroke) 14%, transparent);
    border-color: color-mix(in srgb, var(--select-stroke) 42%, transparent);
  }
  .image-reveal {
    animation: img-card-reveal 180ms ease-out both;
  }
  @keyframes img-card-reveal {
    from { opacity: 0; }
    to { opacity: 1; }
  }
  .item-batch-pill {
    margin-left: auto;
    padding: 1px 6px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--select-stroke) 16%, transparent);
    color: var(--select-stroke);
    font: 600 10px/1.4 var(--font-mono);
  }
  .wire-edge-group[data-edge-kind="reference"] .wire-stroke {
    stroke: var(--select-stroke);
    stroke-dasharray: 6 4;
  }
  .image-composer-popover {
    max-height: min(82vh, 640px);
    display: flex;
    flex-direction: column;
  }
  .image-composer-popover .image-gen-body {
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .image-composer-ops {
    width: 100%;
  }
  .image-composer-refs {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 7px 8px;
    border-radius: 7px;
    border: 1px solid var(--line-ink);
    background: var(--studio-surface-2, rgba(255, 255, 255, 0.03));
  }
  .image-composer-refs-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .image-ref-toggle-btn {
    padding: 4px 10px;
    border-radius: 6px;
    border: 1px solid var(--line-strong);
    background: var(--input-bg);
    color: var(--ink-primary);
    font: 600 11px/1.2 var(--font-ui);
    cursor: pointer;
    transition: border-color 120ms ease, background 120ms ease;
  }
  .image-ref-toggle-btn:hover:not(:disabled) {
    border-color: var(--brand-accent);
    color: var(--ink-emphasis);
  }
  .image-ref-toggle-btn[aria-expanded="true"] {
    border-color: var(--brand-accent);
    background: color-mix(in srgb, var(--brand-accent) 14%, var(--input-bg));
    color: var(--ink-emphasis);
  }
  .image-ref-toggle-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .image-ref-gallery {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 6px;
    max-height: 196px;
    overflow-y: auto;
    padding: 4px 2px 2px;
  }
  .image-ref-card {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 4px;
    border-radius: 7px;
    border: 1px solid var(--line-ink);
    background: var(--studio-surface, rgba(255, 255, 255, 0.03));
    color: var(--ink-primary);
    text-align: left;
    cursor: pointer;
    transition: border-color 120ms ease, background 120ms ease, transform 120ms ease;
  }
  .image-ref-card:hover:not(:disabled) {
    border-color: var(--brand-accent);
    background: color-mix(in srgb, var(--brand-accent) 8%, transparent);
  }
  .image-ref-card[data-selected="true"] {
    border-color: var(--brand-accent);
    background: color-mix(in srgb, var(--brand-accent) 14%, transparent);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--brand-accent) 45%, transparent);
  }
  .image-ref-card:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .image-ref-card-thumb-wrap {
    position: relative;
    width: 100%;
    aspect-ratio: 4 / 3;
    border-radius: 5px;
    overflow: hidden;
    background: repeating-conic-gradient(rgba(128, 128, 128, 0.14) 0% 25%, transparent 0% 50%) 50% / 10px 10px;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .image-ref-card-thumb {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
  }
  .image-ref-card-badge {
    position: absolute;
    top: 3px;
    left: 3px;
    padding: 1px 5px;
    border-radius: 4px;
    background: var(--brand-accent);
    color: #091316;
    font: 700 10px/1.2 var(--font-ui);
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.35);
  }
  .image-ref-card-meta {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
  }
  .image-ref-card-name {
    font: 500 10.5px/1.25 var(--font-ui);
    color: var(--ink-primary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .image-ref-card-dim {
    font: 500 9.5px/1.2 var(--font-mono);
    color: var(--ink-muted);
  }
  .image-upscale-fallback-btn {
    width: 100%;
    justify-content: center;
  }
  .image-ref-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }
  .image-ref-empty {
    font: 500 11px/1.3 var(--font-ui);
    color: var(--ink-muted);
  }
  .image-ref-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 5px 2px 3px;
    border-radius: 6px;
    border: 1px solid var(--line-ink);
    background: var(--studio-surface, rgba(255, 255, 255, 0.04));
    font: 500 11px/1 var(--font-ui);
    color: var(--ink-primary);
  }
  .image-ref-thumb {
    width: 20px;
    height: 20px;
    object-fit: cover;
    border-radius: 4px;
    background: rgba(0, 0, 0, 0.2);
  }
  .image-ref-tag {
    padding: 1px 4px;
    border-radius: 4px;
    background: color-mix(in srgb, var(--select-stroke) 18%, transparent);
    color: var(--select-stroke);
    font: 600 10px/1.2 var(--font-ui);
  }
  .image-ref-name {
    max-width: 72px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .image-ref-act {
    border: none;
    background: transparent;
    color: var(--ink-muted);
    cursor: pointer;
    padding: 0 2px;
    font: 600 11px/1 var(--font-ui);
  }
  .image-ref-act:hover {
    color: var(--ink-emphasis);
  }
  .image-neg-details {
    font: 500 11px/1.3 var(--font-ui);
    color: var(--ink-muted);
  }
  .image-neg-details summary {
    cursor: pointer;
    user-select: none;
    margin-bottom: 4px;
  }
  .image-neg-input {
    width: 100%;
    box-sizing: border-box;
    padding: 5px 8px;
    border-radius: 6px;
    border: 1px solid var(--line-ink);
    background: var(--input-bg);
    color: var(--ink-primary);
    font: 500 11.5px/1.3 var(--font-ui);
  }
  .image-gen-extra-row {
    flex-wrap: wrap;
    gap: 6px;
  }
  .image-quality-select {
    max-width: 96px;
  }
  .image-transparent-toggle {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font: 500 11px/1 var(--font-ui);
    color: var(--ink-primary);
    cursor: pointer;
  }
  .image-transparent-toggle input {
    accent-color: var(--select-stroke);
  }
  .image-recovery-banner {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 8px 9px;
    border-radius: 7px;
    border: 1px solid rgba(245, 158, 11, 0.48);
    background: rgba(245, 158, 11, 0.12);
    color: var(--ink-primary);
  }
  .image-recovery-msg {
    font: 500 11.5px/1.4 var(--font-ui);
  }
  .image-recovery-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .image-mask-cap-tag {
    padding: 2px 6px;
    border-radius: 5px;
    background: var(--studio-surface-2, rgba(255, 255, 255, 0.06));
    color: var(--ink-muted);
    font: 500 10.5px/1.3 var(--font-ui);
    white-space: nowrap;
  }
  .img-insp-meta-pills {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin-top: 6px;
  }
  .img-insp-quick-tools {
    margin-top: 8px;
    flex-wrap: wrap;
  }
  .img-insp-job-card {
    margin-top: 8px;
    padding: 8px;
    border-radius: 7px;
    border: 1px solid var(--line-ink);
    background: var(--studio-surface-2, rgba(255, 255, 255, 0.03));
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .img-insp-job-card[data-state="unknown"],
  .img-insp-job-card[data-state="recoverable"] {
    border-color: rgba(245, 158, 11, 0.5);
    background: rgba(245, 158, 11, 0.09);
  }
  .img-insp-job-card[data-state="todo"] {
    border-color: color-mix(in srgb, var(--brand-accent) 42%, transparent);
    background: color-mix(in srgb, var(--brand-accent) 8%, transparent);
  }
  .img-insp-job-title {
    font: 600 11.5px/1.35 var(--font-ui);
    color: var(--ink-emphasis);
  }
  .img-insp-job-error {
    font: 500 11px/1.35 var(--font-ui);
    color: var(--ink-muted);
    word-break: break-word;
  }
  .img-insp-flat-btn.primary {
    border-color: var(--select-stroke);
    background: color-mix(in srgb, var(--select-stroke) 18%, transparent);
    color: var(--ink-emphasis);
  }
  .img-tool-backdrop {
    z-index: 420;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
  }
  .img-tool-modal {
    width: min(560px, calc(100vw - 32px));
    max-height: min(86vh, 720px);
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px;
    border-radius: 12px;
    border: 1px solid var(--line-strong);
    background: var(--card, #1a1d24);
    color: var(--ink-primary);
    box-shadow: 0 20px 56px rgba(0, 0, 0, 0.55);
    overflow-y: auto;
  }
  .img-tool-head {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .img-tool-head h3 {
    margin: 0;
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font: 600 13.5px/1.3 var(--font-ui);
    color: var(--ink-emphasis);
  }
  .img-tool-dim {
    flex: none;
    white-space: nowrap;
    font: 500 11px/1 var(--font-mono);
    color: var(--ink-muted);
  }
  .img-tool-head .mini-icon-btn {
    flex: none;
  }
  .img-tool-ratios {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }
  .img-crop-stage {
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 240px;
    max-height: 400px;
    padding: 10px;
    border-radius: 8px;
    background: rgba(0, 0, 0, 0.28);
    overflow: hidden;
  }
  .img-crop-wrap {
    position: relative;
    display: inline-block;
    max-width: 100%;
    max-height: 360px;
    line-height: 0;
    user-select: none;
  }
  .img-crop-img {
    display: block;
    max-width: 100%;
    max-height: 360px;
    width: auto;
    height: auto;
  }
  .img-crop-frame {
    position: absolute;
    border: 1.5px solid var(--select-stroke);
    box-shadow: 0 0 0 9999px rgba(0, 0, 0, 0.45);
    cursor: move;
    box-sizing: border-box;
  }
  .img-crop-handle {
    position: absolute;
    width: 10px;
    height: 10px;
    border-radius: 2px;
    background: #ffffff;
    border: 1.5px solid var(--select-stroke);
  }
  .img-crop-handle-nw { top: -5px; left: -5px; cursor: nwse-resize; }
  .img-crop-handle-ne { top: -5px; right: -5px; cursor: nesw-resize; }
  .img-crop-handle-sw { bottom: -5px; left: -5px; cursor: nesw-resize; }
  .img-crop-handle-se { bottom: -5px; right: -5px; cursor: nwse-resize; }
  .img-outpaint-preview {
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 180px;
    padding: 12px;
    border-radius: 8px;
    background: rgba(0, 0, 0, 0.24);
  }
  .img-outpaint-outer {
    position: relative;
    border: 1.5px dashed var(--select-stroke);
    background-image:
      linear-gradient(45deg, rgba(255, 255, 255, 0.08) 25%, transparent 25%),
      linear-gradient(-45deg, rgba(255, 255, 255, 0.08) 25%, transparent 25%),
      linear-gradient(45deg, transparent 75%, rgba(255, 255, 255, 0.08) 75%),
      linear-gradient(-45deg, transparent 75%, rgba(255, 255, 255, 0.08) 75%);
    background-size: 12px 12px;
    background-position: 0 0, 0 6px, 6px -6px, -6px 0;
  }
  .img-outpaint-inner {
    position: absolute;
    object-fit: fill;
    border: 1px solid rgba(255, 255, 255, 0.45);
    box-sizing: border-box;
  }
  .img-outpaint-pads {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 8px;
  }
  .img-outpaint-pad-field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font: 500 11px/1.2 var(--font-ui);
    color: var(--ink-muted);
  }
  .img-outpaint-pad-field input {
    width: 100%;
    box-sizing: border-box;
    padding: 5px 6px;
    border-radius: 6px;
    border: 1px solid var(--line-ink);
    background: var(--input-bg);
    color: var(--ink-primary);
    font: 500 11.5px/1.2 var(--font-mono);
  }
  .img-tool-footer {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    padding-top: 4px;
  }

  /* Video Canvas Cards & Video Composer */
  .item-video-box {
    position: relative;
    width: 100%;
    height: 100%;
    border-radius: calc(10px / var(--canvas-zoom, 1));
    overflow: hidden;
    background: #0d1016;
    border: calc(1px / var(--canvas-zoom, 1)) solid var(--line-soft);
    box-shadow: 0 8px 26px rgba(0, 0, 0, 0.24);
  }
  .video-card-stage {
    position: relative;
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    background: #0b0e14;
    overflow: hidden;
  }
  .video-card-media {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
    background: #0b0e14;
    user-select: none;
  }
  .video-card-loading,
  .video-card-error {
    position: absolute;
    inset: 0;
    z-index: 4;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    background: rgba(11, 14, 20, 0.78);
    backdrop-filter: blur(4px);
    color: #e6ecf5;
    font: 500 12px/1.3 var(--font-ui);
    text-align: center;
    padding: 12px;
  }
  .video-card-loading[hidden],
  .video-card-error[hidden],
  .video-card-center-play[hidden] {
    display: none;
  }
  .video-card-spinner {
    width: 22px;
    height: 22px;
    border-radius: 50%;
    border: 2px solid rgba(255, 255, 255, 0.22);
    border-top-color: var(--accent-brand, #00d9c5);
    animation: video-card-spin 0.8s linear infinite;
  }
  @keyframes video-card-spin {
    to { transform: rotate(360deg); }
  }
  .video-card-center-play {
    position: absolute;
    z-index: 3;
    width: 48px;
    height: 48px;
    border-radius: 50%;
    border: 1px solid rgba(255, 255, 255, 0.26);
    background: rgba(13, 17, 23, 0.72);
    backdrop-filter: blur(8px);
    color: #ffffff;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35);
    transition: transform 0.14s ease, background 0.14s ease;
  }
  .video-card-center-play:hover {
    transform: scale(1.06);
    background: rgba(0, 217, 197, 0.9);
    color: #0b1115;
    border-color: transparent;
  }
  .video-card-controls {
    position: absolute;
    left: 8px;
    right: 8px;
    bottom: 8px;
    z-index: 5;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 5px 8px;
    border-radius: 8px;
    background: rgba(12, 15, 21, 0.82);
    backdrop-filter: blur(8px);
    border: 1px solid rgba(255, 255, 255, 0.12);
    color: #eef3f9;
    opacity: 0;
    transition: opacity 0.16s ease;
  }
  .video-card-stage:hover .video-card-controls,
  .canvas-item[data-selected="true"] .video-card-controls,
  .video-card-controls:focus-within {
    opacity: 1;
  }
  .video-ctrl-btn {
    flex: 0 0 auto;
    height: 22px;
    min-width: 24px;
    padding: 0 6px;
    border-radius: 5px;
    border: none;
    background: transparent;
    color: #e6ecf5;
    font: 500 11px/1 var(--font-ui);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    white-space: nowrap;
  }
  .video-ctrl-btn:hover {
    background: rgba(255, 255, 255, 0.14);
    color: #ffffff;
  }
  .video-ctrl-scrub {
    flex: 1 1 auto;
    min-width: 48px;
    height: 4px;
    accent-color: var(--accent-brand, #00d9c5);
    cursor: pointer;
  }
  .video-ctrl-time {
    flex: 0 0 auto;
    font: 500 10.5px/1 var(--font-mono);
    color: rgba(230, 236, 245, 0.8);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .video-params-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
  }
  .video-params-grid label {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font: 500 11px/1.2 var(--font-ui);
    color: var(--ink-muted);
  }
  .video-params-grid select {
    height: 28px;
    padding: 0 8px;
    border-radius: 6px;
    border: 1px solid var(--line-ink);
    background: var(--input-bg);
    color: var(--ink-primary);
    font: 500 11.5px/1 var(--font-ui);
    outline: none;
  }
  .video-params-grid select:focus {
    border-color: var(--accent-brand, #00d9c5);
  }

  .particle-insp-section {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .wasm-preview-backdrop {
    position: fixed;
    inset: 0;
    z-index: 9500;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    background: rgba(8, 10, 14, 0.78);
    backdrop-filter: blur(8px);
  }
  .wasm-preview-modal {
    width: min(1120px, 94vw);
    height: min(740px, 88vh);
    display: flex;
    flex-direction: column;
    border-radius: 14px;
    overflow: hidden;
    background: #131519;
    border: 1px solid rgba(255, 255, 255, 0.12);
    box-shadow: 0 24px 72px rgba(0, 0, 0, 0.65);
  }
  .wasm-preview-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 14px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    background: #181c22;
  }
  .wasm-preview-title {
    font: 600 13px/1.3 var(--font-ui);
    color: var(--ink-emphasis);
  }
  .wasm-preview-actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .wasm-preview-body {
    position: relative;
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    background: #101216;
  }
  .wasm-preview-loading {
    padding: 16px 20px;
    font: 500 13px/1.5 var(--font-ui);
    color: var(--ink-secondary);
    text-align: center;
  }
  .wasm-preview-iframe {
    width: 100%;
    height: 100%;
    border: 0;
    display: block;
    background: #101216;
  }

  @media (max-width: 600px) {
    .canvas-id-copy { bottom: 12px; left: 12px; }
    .canvas[data-tools-dock="bottom"] .canvas-id-copy { bottom: 64px; }
    .tools { bottom: 68px; }
    .popover { bottom: 130px; }
    .canvas-settings-popover { right: 12px; bottom: 58px; }
    .zoom { bottom: 12px; right: 12px; }
    .canvas-header { top: 12px; left: 12px; }
    .inspector-dock { top: 12px; right: 12px; }
  }
`;
