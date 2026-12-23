/** Shared audio card UI. The local host retains its workbench actions. */

function replaceOnceAudio(page: string, search: string, replacement: string): string {
  if (!page.includes(search)) {
    throw new Error('Audio canvas page patch anchor out of sync: ' + search.slice(0, 96));
  }
  return page.replace(search, () => replacement);
}

const AUDIO_STYLES = `<style id="maker-audio-styles">
html.canvas-appearance-web .web-audio-dialog.sequence-editor {
  box-sizing: border-box; width: min(440px, calc(100% - 32px)); height: fit-content; min-height: 0; max-height: calc(100vh - 32px); margin: auto;
  padding: 20px; overflow: auto; font: inherit; color: var(--web-text, inherit);
}
.web-audio-dialog h2 { margin: 0 0 14px; font-size: 17px; font-weight: 600; }
.web-audio-dialog p { margin: 0 0 12px; color: var(--web-muted); font-size: 13px; line-height: 1.5; overflow-wrap: anywhere; }
.web-audio-dialog p:empty { display: none; }
.web-audio-dialog textarea {
  box-sizing: border-box; width: 100%; min-height: 88px; margin-bottom: 10px; padding: 10px;
  border: 1px solid var(--web-line); border-radius: 9px; background: var(--web-soft);
  color: var(--web-text); resize: vertical; font: inherit;
}
.web-audio-dialog button {
  min-height: 34px; padding: 6px 12px; border-radius: 8px; border: 1px solid var(--web-line);
  font: inherit; font-size: 13px; color: var(--web-text); background: var(--web-panel, var(--canvas-panel)); cursor: pointer;
}
.web-audio-dialog button:hover:not(:disabled) { background: var(--web-wash); }
.web-audio-dialog button.primary { background: var(--web-accent); border-color: transparent; color: #102523; font-weight: 600; }
.web-audio-dialog button:disabled { opacity: .5; cursor: default; }
.web-audio-dialog :focus-visible { outline: 2px solid var(--web-accent); outline-offset: 2px; }
.web-audio-dialog .canvas-audio-jobs-actions, .web-audio-dialog .ma-trim-actions {
  display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; margin-top: 14px;
}
.web-audio-dialog .ma-trim-panel { display: block; padding: 0; color: var(--web-text); }
.web-audio-dialog .ma-slider-row { color: var(--web-text); }
.web-audio-dialog .ma-slider-rail { height: 4px; background: var(--web-line); }
.web-audio-dialog .ma-slider-fill, .web-audio-dialog .ma-slider-knob { background: var(--audio-accent); }
.web-audio-dialog .ma-slider-knob { box-sizing: border-box; width: 14px; height: 14px; border: 2px solid var(--web-panel); box-shadow: 0 1px 4px rgba(0,0,0,.25); }
.web-audio-dialog .ma-trim-range, .web-audio-dialog .ma-slider-val { color: var(--web-muted); }
html .card.audio.web-media.canvas-card {
  height: 82px !important; padding: 0; overflow: visible; border: 0;
  border-radius: 0; background: transparent; box-shadow: none; outline: none;
}
html .card.audio.web-media .canvas-card-header { flex: none; height: 28px; box-sizing: border-box; }
html .card.audio.web-media .canvas-card-content {
  height: 54px; flex: none; margin: 0; padding: 0; overflow: hidden;
  border-radius: 12px; background: transparent; box-shadow: 0 8px 22px rgba(25,25,25,.16);
}
html .card.audio.web-media .ma-wave, html .card.audio.web-media .ma-skeleton {
  height: 54px; min-height: 0; box-sizing: border-box; margin: 0; border-radius: 12px;
}
html .card.audio.web-media .ma-segs, html .card.audio.web-media .ma-text { display: none; }
:root {
  --audio-accent: #63c9bd;
  --audio-wave-active: #a2aaa8;
  --audio-wave-outside: #4d5754;
  --audio-trim-boundary: var(--audio-accent);
  --audio-trim-shade: rgba(0, 0, 0, .24);
}
:root[data-theme="light"] {
  --audio-accent: #00786c;
  --audio-wave-active: #656e6b;
  --audio-wave-outside: #c4cbc8;
  --audio-trim-shade: rgba(64, 76, 72, .10);
}
html .card.audio.web-media .ma-wave {
  flex-basis: 54px;
  background: var(--web-panel, var(--canvas-panel));
  border-color: var(--web-line);
}
html .card.audio.web-media .ma-play-dot, html .card.audio.web-media.ma-playing .ma-play-dot {
  color: var(--web-float-ink);
  background: var(--web-float-bg);
  border-color: var(--web-glass-edge);
}
html .card.audio.web-media .ma-play-dot { box-sizing: border-box; left: 14px; width: 28px; height: 28px; opacity: .92; box-shadow: 0 2px 8px rgba(0,0,0,.24); transition: opacity .12s; }
html[data-theme="light"] .card.audio.web-media .ma-play-dot { box-shadow: 0 2px 8px rgba(35,35,35,.16); }
html .card.audio.web-media .ma-play-dot:hover { opacity: 1; }
html .card.audio.web-media .ma-play-dot svg { display: block; flex: none; pointer-events: none; }
html .card.audio.web-media .ma-play-dot[data-playing="false"] svg { margin-left: 2px; }
html .card.audio.web-media .ma-time, html .card.audio.web-media .ma-retry-badge {
  color: var(--web-text);
  background: var(--web-panel, var(--canvas-panel));
}
html .card.audio.web-media .ma-time {
  box-sizing: border-box; right: 14px; bottom: auto; top: 50%; transform: translateY(-50%);
  max-width: 82px; padding: 0; border-radius: 0; overflow: hidden;
  font-size: 11px; line-height: 16px; text-align: right; text-overflow: ellipsis; white-space: nowrap;
}
html .card.audio.web-media .ma-retry-badge { border-color: var(--web-line); }
html .card.audio.web-media .ma-playhead, html .card.audio.web-media .ma-trim-handle::after {
  background: var(--audio-accent);
}
html .card.audio.web-media .ma-playhead { top: 11px; bottom: 11px; border-radius: 1px; }
html .card.audio.web-media .ma-trim-mask {
  background: var(--audio-trim-shade);
  border-color: var(--audio-accent);
}
html .card.audio.web-media .ma-skeleton {
  flex-basis: 54px;
  color: var(--web-muted);
  border-color: var(--web-line);
  background: linear-gradient(90deg, var(--web-panel) 25%, var(--web-soft) 50%, var(--web-panel) 75%);
  background-size: 200% 100%;
}
html .card.audio.web-media .ma-skeleton.ma-static { background: var(--web-panel, var(--canvas-panel)); }
html .card.audio.web-media .ma-skeleton.ma-loading::before {
  content: ''; box-sizing: border-box; width: 22px; height: 22px; flex: none;
  border: 2px solid var(--web-line); border-top-color: var(--audio-accent); border-radius: 50%;
  animation: ma-spin 1s linear infinite;
}
@keyframes ma-spin { to { transform: rotate(360deg); } }
html .card.audio.web-media.selected .canvas-card-content {
  outline: calc(2px * var(--web-inv, 1)) solid var(--audio-accent);
}
html .card.audio.web-media .resize-handle { display: none; }
.web-audio-pending {
  position: absolute; width: 380px; height: 54px; margin-top: 28px;
  box-sizing: border-box; display: flex; align-items: center; justify-content: space-between;
  gap: 8px; padding: 0 8px 0 16px; border: 1px solid var(--web-line); border-radius: 12px;
  color: var(--web-text); background-color: var(--web-panel);
  background-image: linear-gradient(100deg, transparent 30%, var(--web-sweep) 50%, transparent 70%);
  background-size: 220% 100%; animation: web-gen-sweep 2.4s linear infinite;
}
.web-audio-pending { cursor: grab; user-select: none; touch-action: none; }
.web-audio-pending:active { cursor: grabbing; }
.web-audio-pending.stopped { animation: none; background-image: none; }
.web-audio-pending.stopped::before { display: none; }
.web-audio-pending [role="status"] { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.web-audio-pending button { border: 0; background: transparent; color: inherit; cursor: pointer; padding: 6px 9px; }
.web-audio-pending-wire { position: absolute; overflow: visible; pointer-events: none; }
.web-audio-pending-wire path { fill: none; stroke: var(--web-accent); stroke-width: 2; }
@media (prefers-reduced-motion: reduce) { .web-audio-pending { animation: none; } }
.card.audio, .card.voice {
  display: flex;
  flex-direction: column;
  padding: 10px 12px 11px;
  transition: border-color .14s ease, box-shadow .14s ease, opacity .14s ease;
}
.card.audio.ma-playing, .card.voice.ma-playing {
  border-color: #e6b15c;
  box-shadow: 0 0 0 2px rgba(230, 177, 92, .68), 0 0 22px rgba(230, 177, 92, .16);
}
.card.audio.ma-char-hl, .card.voice.ma-char-hl {
  border-color: #63c594;
  box-shadow: 0 0 0 2px rgba(99, 197, 148, .55), 0 0 18px rgba(99, 197, 148, .18);
}
.card.audio.ma-char-dim, .card.voice.ma-char-dim {
  opacity: .36;
}
.card.audio .canvas-card-content, .card.voice .canvas-card-content {
  display: flex;
  flex-direction: column;
  gap: 7px;
  flex: 1 1 auto;
  min-height: 0;
  overflow: hidden;
  padding-top: 2px;
}
.ma-segs {
  position: relative;
  height: 22px;
  flex: 0 0 auto;
  margin: 0 9px 0 35px;
  border-radius: 5px;
  background: rgba(255, 255, 255, .03);
}
.ma-seg {
  position: absolute;
  top: 0;
  bottom: 0;
  min-width: 6px;
  border-radius: 5px;
  padding: 0 5px;
  display: block;
  line-height: 19px;
  text-align: left;
  font-size: 10.5px;
  font-weight: 600;
  color: #fff;
  opacity: .76;
  border: 1.5px solid transparent;
  cursor: pointer;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  box-sizing: border-box;
  transition: opacity .12s, border-color .12s;
}
.ma-seg:hover { opacity: .96; z-index: 2; }
.ma-seg.active,
.ma-seg.ma-seg-now {
  opacity: 1;
  border-color: #fff;
  box-shadow: 0 0 0 1px rgba(0, 0, 0, .4);
  z-index: 3;
}
.ma-wave {
  position: relative;
  flex: 0 0 52px;
  height: 52px;
  border-radius: 8px;
  background: #12151b;
  border: 1px solid #2b303d;
  overflow: hidden;
  cursor: pointer;
  touch-action: none;
}
.ma-wave.ma-mini {
  flex: 0 0 32px;
  height: 32px;
  border-radius: 7px;
}
.ma-wave.ma-no-seek { cursor: default; }
.ma-wave-canvas {
  display: block;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.ma-play-dot {
  position: absolute;
  left: 7px;
  top: 50%;
  transform: translateY(-50%);
  width: 22px;
  height: 22px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 9px;
  line-height: 1;
  color: #c8c3b8;
  background: rgba(16, 17, 20, .82);
  border: 1px solid #3c4252;
  padding: 0;
  cursor: pointer;
  z-index: 3;
}
.ma-wave.ma-mini .ma-play-dot {
  width: 18px;
  height: 18px;
  left: 5px;
  font-size: 8px;
}
.card.ma-playing .ma-play-dot {
  background: #e6b15c;
  border-color: #f4d292;
  color: #15171c;
}
.ma-playhead {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 2px;
  left: 0;
  background: #e6b15c;
  pointer-events: none;
  opacity: 0;
  z-index: 2;
}
.card.ma-playing .ma-playhead,
.card.selected .ma-playhead.ma-visible {
  opacity: .95;
}
.ma-time {
  position: absolute;
  right: 6px;
  bottom: 4px;
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
  color: #c4cad6;
  background: rgba(15, 17, 21, .82);
  padding: 1px 5px;
  border-radius: 4px;
  pointer-events: none;
  z-index: 3;
}
.ma-retry-badge {
  position: absolute;
  left: 36px;
  top: 50%;
  transform: translateY(-50%);
  font-size: 11px;
  color: #fff1cf;
  background: rgba(91, 71, 40, .92);
  border: 1px solid #c99649;
  padding: 2px 7px;
  border-radius: 5px;
  pointer-events: none;
  z-index: 4;
}
.ma-trim-mask {
  position: absolute;
  top: 0;
  bottom: 0;
  background: rgba(8, 10, 14, .70);
  pointer-events: none;
  z-index: 3;
}
.ma-trim-mask-l { left: 0; border-right: 2px solid #e6b15c; }
.ma-trim-mask-r { right: 0; border-left: 2px solid #e6b15c; }
.ma-trim-handle {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 14px;
  cursor: ew-resize;
  z-index: 5;
  display: flex;
  align-items: center;
  justify-content: center;
  touch-action: none;
}
.ma-trim-handle::after {
  content: "";
  width: 6px;
  height: 24px;
  border-radius: 3px;
  background: #e6b15c;
  box-shadow: 0 1px 6px rgba(0, 0, 0, .55);
}
.ma-text {
  font-size: 12.5px;
  line-height: 1.48;
  color: #c9c4b9;
  white-space: pre-line;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  cursor: pointer;
  flex: 0 1 auto;
  min-height: 0;
}
.ma-text.expanded {
  display: block;
  -webkit-line-clamp: unset;
  overflow-y: auto;
  max-height: 96px;
  padding-right: 4px;
}
.ma-skeleton {
  flex: 0 0 50px;
  height: 50px;
  border-radius: 8px;
  border: 1px solid #52452f;
  background: linear-gradient(90deg, #161922 25%, #232836 50%, #161922 75%);
  background-size: 200% 100%;
  animation: ma-shimmer 1.8s infinite;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #e6b15c;
  font-size: 12px;
  padding: 0 10px;
  text-align: center;
}
.ma-skeleton.ma-static {
  animation: none;
  background: #141720;
  border-color: #363c4b;
  color: #a6adb9;
}
@keyframes ma-shimmer {
  0% { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}
.ma-voice-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: 1 1 auto;
  min-height: 0;
}
.ma-v-avatar {
  flex: 0 0 54px;
  width: 54px;
  height: 54px;
  border-radius: 10px;
  overflow: hidden;
  border: 1px solid #45516d;
  background: linear-gradient(135deg, #2d3e5e, #1a2233);
  display: flex;
  align-items: center;
  justify-content: center;
  color: #e6b15c;
  font-weight: 700;
  font-size: 20px;
}
.ma-v-avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.ma-v-info {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.ma-v-sub {
  font-size: 12px;
  color: #9fa6b5;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ma-v-nosample {
  font-size: 11.5px;
  color: #7d8494;
  padding: 5px 8px;
  border-radius: 6px;
  background: #13161d;
  border: 1px dashed #2e3442;
}
#canvas-context-menu {
  max-height: calc(100vh - 24px);
  overflow-y: auto;
}
.ma-ctx-sep {
  height: 1px;
  background: #2f3542;
  margin: 4px 2px;
}
.ma-ctx-confirm {
  background: #5b4728 !important;
  color: #fff1cf !important;
}
.ma-trim-panel {
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.ma-trim-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12.5px;
  color: #d8d3c9;
}
.ma-trim-range {
  font-variant-numeric: tabular-nums;
  color: #e6b15c;
  font-size: 12px;
}
.ma-slider-row {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12px;
  color: #c8c3b8;
}
.ma-slider-label {
  flex: 0 0 54px;
  color: #aeb4c0;
}
.ma-slider-track {
  position: relative;
  flex: 1 1 auto;
  height: 22px;
  display: flex;
  align-items: center;
  cursor: pointer;
  touch-action: none;
  outline: none;
}
.ma-slider-track:focus-visible .ma-slider-rail {
  box-shadow: 0 0 0 2px rgba(230, 177, 92, .55);
}
.ma-slider-rail {
  position: relative;
  width: 100%;
  height: 6px;
  border-radius: 99px;
  background: #2c313d;
}
.ma-slider-fill {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  border-radius: 99px;
  background: #e6b15c;
}
.ma-slider-knob {
  position: absolute;
  top: 50%;
  transform: translate(-50%, -50%);
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: #fff;
  border: 2px solid #e6b15c;
  box-shadow: 0 1px 4px rgba(0, 0, 0, .45);
}
.ma-slider-val {
  flex: 0 0 54px;
  text-align: right;
  font-variant-numeric: tabular-nums;
  color: #e6b15c;
}
.ma-trim-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 2px;
}
.ma-trim-actions button {
  background: #20242d;
  color: #e8e3d8;
  border: 1px solid #414957;
  border-radius: 7px;
  padding: 5px 11px;
  font-size: 12px;
  cursor: pointer;
}
.ma-trim-actions button:hover {
  background: #2b303d;
}
.ma-trim-actions button.ma-primary {
  background: #5b4728;
  border-color: #c99649;
  color: #fff1cf;
}
</style>`;

const AUDIO_CONTROLLER_SOURCE = `
function showWebAudioTrimDialog(cancel, fill) {
  const dialog = document.createElement('dialog');
  dialog.className = 'sequence-editor web-audio-dialog web-audio-trim-dialog';
  dialog.setAttribute('aria-label', '裁切与调音');
  dialog.addEventListener('keydown', function (event) { event.stopPropagation(); });
  dialog.addEventListener('cancel', function (event) { event.preventDefault(); cancel(); });
  fill(dialog);
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

function createCanvasAudioUi(ctx) {
  const store = ctx.store;
  const local = !ctx.web;
  const readOnly = !local && ctx.readOnly;
  const editable = function (node) {
    return local || (!ctx.readOnly && !node.mirror && !ctx.editBlocked());
  };
  const current = ctx.current;
  const remember = ctx.remember;
  const markDirty = ctx.markDirty;
  const render = ctx.render;
  const setError = ctx.setError;
  const nextPlacement = ctx.nextPlacement;
  const board = ctx.board;
  const world = ctx.world;

  const SEG_COLORS = ['#7c6ef2', '#e09132', '#2ea8c4', '#4eb882', '#d96b86', '#8d84e8'];

  const uiState = {
    canvasId: '',
    busy: {},           // nodeId -> status message
    activeSeg: {},      // nodeId -> segId (temporary audition lock only)
    expandedText: {},   // nodeId -> boolean
    highlightCharId: '',// voice characterId or voiceNodeId highlight filter
    highlightVoiceId: '',
    editNodeId: '',     // active trim/tune node id
    editDraft: null,    // { trimStart, trimEnd, gainDb, fadeIn, fadeOut, origEdit }
    retryNodeId: '',    // browser blocked autoplay notice
    registering: {},    // voiceId/charId mutex
    lineDraft: null,
  };

  // Single mutually-exclusive playback session across solo / mix / sync
  const session = {
    seq: 0,
    mode: 'idle', // 'idle' | 'solo' | 'mix' | 'sync'
    canvasId: '',
    nodeId: '',
    participantIds: [],
    ownerSelectionIds: [],
    assetVersion: '',
    playing: false,
    currentTime: 0,
    entries: [], // { nodeId, audio, srcNode, gainNode, dur, start, end, gainDb, fadeIn, fadeOut }
    videoEl: null,
    videoNodeId: '',
    origVideoMuted: false,
    rafId: 0,
  };

  let sharedAudioCtx = null;
  const audioSourceMap = new WeakMap();
  const waveViews = new Map(); // nodeId -> { box, canvas, playhead, timeEl, card }
  let pendingPointer = null;
  let loading = null;
  let trimDialog = null;
  const webExports = new Map();
  let waveColors;

  function readWaveColors() {
    const style = getComputedStyle(document.documentElement);
    return {
      accent: style.getPropertyValue('--audio-accent').trim(),
      active: style.getPropertyValue('--audio-wave-active').trim(),
      outside: style.getPropertyValue('--audio-wave-outside').trim(),
      boundary: style.getPropertyValue('--audio-trim-boundary').trim(),
    };
  }

  if (!local) {
    new MutationObserver(function () {
      if (!waveViews.size) { waveColors = undefined; return; }
      waveColors = readWaveColors();
      waveViews.forEach(function (view, id) {
        const node = findNode(id);
        if (node) drawWaveCanvas(node, view.canvas, view.timeSec);
      });
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'style'] });
  }

  function keepLoading() {
    if (!loading) return false;
    const selected = ctx.getSelected();
    const doc = current();
    if (doc && loading.canvasId === doc.id && (readOnly || (loading.owners.length === selected.size &&
        loading.owners.every(function (id) { return selected.has(id); }))) &&
        loading.nodes.every(function (item) {
          const node = findNode(item.id);
          return node && node.assetPath === item.path && versionOf(node) === item.version;
        })) return true;
    clearLoading();
    return false;
  }

  function clearLoading() {
    if (!loading) return;
    const nodes = loading.nodes;
    loading = null;
    nodes.forEach(function (node) { updateWaveView(node.id, 0, false); });
  }

  function preparePlayback(nodes, owners, start) {
    const paths = [...new Set(nodes.map(function (node) { return node.assetPath; }))];
    if (local || paths.every(function (path) { return mediaUrl(path); })) return false;
    stopPlayback();
    ensureAudioContext();
    const request = { canvasId: current().id, owners: owners, nodes: nodes.map(function (node) {
      return { id: node.id, path: node.assetPath, version: versionOf(node) };
    }) };
    loading = request;
    nodes.forEach(function (node) { updateWaveView(node.id, 0, false); });
    Promise.all(paths.map(async function (path) {
      if (mediaUrl(path)) return;
      await store.prepareMedia(path, false, 15000);
      if (!mediaUrl(path)) throw new Error('未取得音频播放地址。');
    })).then(function () {
      if (loading !== request || !keepLoading()) return;
      clearLoading();
      start();
    }).catch(function (error) {
      if (loading !== request || !keepLoading()) return;
      clearLoading();
      if (nodes.length === 1) { uiState.retryNodeId = nodes[0].id; render(); }
      setError('音频加载失败：' + (error.message || '请重试。'));
    });
    return true;
  }

  // External updates clone the document, so versions compare by value.
  function versionOf(node) {
    return (node.assetVersion && node.assetVersion.version) || '';
  }

  function findNode(id) {
    const doc = current();
    return doc && doc.nodes ? doc.nodes.find(function (n) { return n.id === id; }) : null;
  }

  function mediaUrl(assetPath) {
    if (!assetPath) return '';
    return store.mediaUrl ? store.mediaUrl(assetPath) : assetPath;
  }

  function formatSec(sec) {
    if (!Number.isFinite(sec) || sec < 0) return '0.0s';
    return sec.toFixed(1) + 's';
  }

  function srtPlainText(srt) {
    if (!srt || typeof srt !== 'string') return '';
    return srt
      .replace(/\\r/g, '')
      .split('\\n')
      .map(function (l) { return l.trim(); })
      .filter(function (l) { return l && !/^\\d+$/.test(l) && l.indexOf('-->') < 0; })
      .join(' ');
  }

  function extractDialogueText(info) {
    if (!info) return '';
    if (info.auditionState === 'candidate') return info.prompt || '';
    if (info.generatedSnapshot && info.generatedSnapshot.dialogueText) return info.generatedSnapshot.dialogueText;
    if (info.prompt && String(info.prompt).trim()) return String(info.prompt).trim();
    if (info.srt) {
      const parsed = srtPlainText(info.srt);
      if (parsed) return parsed;
    }
    if (info.description && String(info.description).trim()) return String(info.description).trim();
    return '';
  }

  function nodeDuration(node) {
    if (!node) return 0;
    if (node.type === 'voice') return Number(node.voiceInfo && node.voiceInfo.sampleDuration) || 0;
    return Number(node.audioInfo && node.audioInfo.duration) || 0;
  }

  function playbackSpeed(value) {
    return Number.isFinite(value) ? Math.max(0.5, Math.min(2, value)) : 1;
  }

  function activeEditFor(node) {
    if (!node || node.type !== 'audio') return {};
    if (uiState.editNodeId === node.id && uiState.editDraft) return uiState.editDraft;
    return (node.audioInfo && node.audioInfo.edit) || {};
  }

  function effectiveRangeFor(node) {
    const dur = nodeDuration(node);
    if (!node || node.type !== 'audio' || dur <= 0) {
      return { start: 0, end: dur > 0 ? dur : 0, seg: null };
    }
    const segId = uiState.activeSeg[node.id];
    const segs = (node.audioInfo && node.audioInfo.segments) || [];
    if (segId && uiState.editNodeId !== node.id) {
      const seg = segs.find(function (s) { return s.id === segId; });
      if (seg && seg.end > seg.start) {
        return {
          start: Math.max(0, Math.min(dur, seg.start)),
          end: Math.max(0, Math.min(dur, seg.end)),
          seg: seg,
        };
      }
    }
    const edit = activeEditFor(node);
    const start = typeof edit.trimStart === 'number' && edit.trimStart > 0 ? Math.min(dur, edit.trimStart) : 0;
    const end = typeof edit.trimEnd === 'number' && edit.trimEnd > start ? Math.min(dur, edit.trimEnd) : dur;
    return { start: start, end: end, seg: null };
  }

  function ensureAudioContext() {
    if (sharedAudioCtx) {
      if (sharedAudioCtx.state === 'suspended' && sharedAudioCtx.resume) {
        sharedAudioCtx.resume().catch(function () {});
      }
      return sharedAudioCtx;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    try {
      sharedAudioCtx = new Ctx();
      if (sharedAudioCtx.state === 'suspended' && sharedAudioCtx.resume) {
        sharedAudioCtx.resume().catch(function () {});
      }
      return sharedAudioCtx;
    } catch (_) {
      return null;
    }
  }

  function gainLinear(gainDb) {
    const db = typeof gainDb === 'number' && Number.isFinite(gainDb) ? Math.max(-12, Math.min(12, gainDb)) : 0;
    return Math.pow(10, db / 20);
  }

  function computeEnvelopeGain(entry, timeSec) {
    const base = gainLinear(entry.gainDb);
    const speed = entry.audio.playbackRate;
    const span = Math.max(0, entry.end - entry.start) / speed;
    const rel = Math.max(0, timeSec - entry.start) / speed;
    const fadeIn = entry.fadeIn > 0 ? Math.min(span * 0.45, entry.fadeIn) : 0;
    const fadeOut = entry.fadeOut > 0 ? Math.min(span * 0.45, entry.fadeOut) : 0;
    let env = 1;
    if (fadeIn > 0 && rel < fadeIn) env = Math.min(env, Math.max(0, rel / fadeIn));
    if (fadeOut > 0 && rel > span - fadeOut) env = Math.min(env, Math.max(0, (span - rel) / fadeOut));
    return base * env;
  }

  function applyEntryGain(entry, timeSec) {
    const level = computeEnvelopeGain(entry, timeSec);
    if (entry.gainNode) {
      try {
        entry.gainNode.gain.value = level;
        entry.audio.volume = 1;
        return;
      } catch (_) {}
    }
    try {
      entry.audio.volume = Math.max(0, Math.min(1, level));
    } catch (_) {}
  }

  function attachWebAudioGain(audio) {
    const ac = ensureAudioContext();
    if (!ac || typeof ac.createMediaElementSource !== 'function') return null;
    try {
      let cached = audioSourceMap.get(audio);
      if (!cached) {
        const src = ac.createMediaElementSource(audio);
        const gain = ac.createGain();
        src.connect(gain);
        gain.connect(ac.destination);
        cached = { src: src, gain: gain };
        audioSourceMap.set(audio, cached);
      }
      return cached.gain;
    } catch (_) {
      return null;
    }
  }

  // Horizontal space around the waveform. Web audio keeps the time in its own right column.
  function wavePads(node) {
    if (node.type === 'voice') return { left: 28, right: 8 };
    if (local) return { left: 34, right: 8 };
    // Two times need the wide gap; a single one sits right after the waveform.
    const range = effectiveRangeFor(node);
    const single = uiState.editNodeId !== node.id && !range.seg && range.start <= 0 && range.end >= nodeDuration(node);
    return { left: 56, right: single ? 64 : 98 };
  }

  function drawWaveCanvas(node, canvas, curTime) {
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const cssW = local ? Math.max(120, Math.round(rect.width || 280)) : canvas.clientWidth || 280;
    const cssH = local ? Math.max(24, Math.round(rect.height || 50)) : canvas.clientHeight || 50;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== cssW * dpr || canvas.height !== cssH * dpr) {
      canvas.width = cssW * dpr;
      canvas.height = cssH * dpr;
    }
    const g = canvas.getContext && canvas.getContext('2d');
    if (!g) return;
    g.save();
    g.scale(dpr, dpr);
    g.clearRect(0, 0, cssW, cssH);

    const colors = local ? null : (waveColors || (waveColors = readWaveColors()));
    const peaks = node.type === 'voice'
      ? (node.voiceInfo && node.voiceInfo.peaks) || []
      : (node.audioInfo && node.audioInfo.peaks) || [];
    const dur = nodeDuration(node);
    const range = effectiveRangeFor(node);
    const pads = wavePads(node);
    const padL = pads.left;
    const padR = pads.right;
    const usableW = Math.max(20, cssW - padL - padR);
    const midY = cssH / 2;
    const soft = Boolean(colors) && node.type === 'audio';
    const maxAmp = (cssH - (soft ? 22 : 10)) / 2;

    const startRatio = dur > 0 ? range.start / dur : 0;
    const endRatio = dur > 0 ? range.end / dur : 1;
    const showCuts = colors && !range.seg;
    const startX = padL + usableW * startRatio;
    const endX = padL + usableW * endRatio;
    if (!peaks.length) {
      // Draw a baseline when the source has no waveform metadata.
      if (showCuts && (startRatio > 0 || endRatio < 1)) {
        g.fillStyle = colors.outside;
        g.fillRect(padL, midY - 1, usableW, 2);
        g.fillStyle = colors.active;
        g.fillRect(startX, midY - 1, endX - startX, 2);
      } else {
        g.strokeStyle = colors ? colors.active : '#36435c';
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(padL, midY);
        g.lineTo(padL + usableW, midY);
        g.stroke();
      }
    } else {
      const barCount = Math.min(peaks.length, Math.max(18, Math.floor(usableW / (soft ? 5 : 4))));
      const step = usableW / barCount;
      const barW = soft ? 3 : Math.max(1.5, step - 1.8);
      const progressRatio = dur > 0 ? Math.max(0, Math.min(1, curTime / dur)) : 0;
      const isPlayingCard = session.playing && session.entries.some(function (e) { return e.nodeId === node.id; });

      for (let i = 0; i < barCount; i++) {
        const pIdx = Math.min(peaks.length - 1, Math.floor((i / barCount) * peaks.length));
        let peak = Number(peaks[pIdx]) || 0;
        if (soft) {
          // Average the bucket and add contrast, otherwise loud tracks read as one solid block.
          const next = Math.max(pIdx + 1, Math.floor(((i + 1) / barCount) * peaks.length));
          const bucket = peaks.slice(pIdx, next);
          peak = Math.pow(bucket.reduce(function (sum, value) { return sum + (Number(value) || 0); }, 0) / bucket.length, 1.5);
        }
        const amp = Math.max(0.08, Math.min(1, peak || 0.08));
        const h = Math.max(3, amp * maxAmp * 2);
        const x = padL + i * step;
        const ratio = (i + 0.5) / barCount;
        const inRange = ratio >= startRatio && ratio <= endRatio;
        const passed = local ? isPlayingCard && ratio <= progressRatio && ratio >= startRatio
          : curTime > 0 && inRange && ratio <= progressRatio;
        g.fillStyle = colors
          ? passed ? colors.accent : inRange ? colors.active : colors.outside
          : passed ? '#e6b15c' : inRange ? '#4772b0' : '#263042';
        if (soft) {
          // Round caps instead of roundRect, which Chrome 74 lacks.
          const barX = Math.round(x) + barW / 2;
          const half = Math.max(0.01, (h - barW) / 2);
          g.strokeStyle = g.fillStyle;
          g.lineWidth = barW;
          g.lineCap = 'round';
          g.beginPath();
          g.moveTo(barX, midY - half);
          g.lineTo(barX, midY + half);
          g.stroke();
        } else g.fillRect(x, midY - h / 2, barW, h);
      }
    }
    if (showCuts) {
      const inset = soft ? 11 : 4;
      const cut = function (x) {
        g.clearRect(Math.round(x) - 2, 0, 6, cssH);
        g.fillStyle = colors.boundary;
        g.fillRect(Math.round(x), inset, 2, cssH - inset * 2);
      };
      if (startRatio > 0) cut(startX);
      if (endRatio < 1) cut(endX);
    }
    g.restore();
  }

  // Web audio and video cards share one play button.
  function setPlayIcon(dot, isPlaying) {
    if (local) { dot.textContent = isPlaying ? '❚❚' : '▶'; return; }
    if (dot.dataset.playing === String(Boolean(isPlaying))) return;
    dot.dataset.playing = String(Boolean(isPlaying));
    dot.innerHTML = canvasWebPlayIcon(Boolean(isPlaying));
  }

  function updateWaveView(nodeId, timeSec, isPlaying) {
    const view = waveViews.get(nodeId);
    const node = findNode(nodeId);
    if (!view || !node) return;
    view.timeSec = timeSec;
    const dur = nodeDuration(node);
    const pads = wavePads(node);
    const padL = pads.left;
    const padR = pads.right;
    const width = view.box.clientWidth || 280;
    const usableW = Math.max(20, width - padL - padR);
    const ratio = dur > 0 ? Math.max(0, Math.min(1, timeSec / dur)) : 0;
    if (view.playhead) {
      view.playhead.style.left = Math.round(padL + ratio * usableW) + 'px';
      view.playhead.classList.toggle('ma-visible', timeSec > 0 || isPlaying);
    }
    if (view.card) {
      view.card.classList.toggle('ma-playing', Boolean(isPlaying));
      const dot = view.card.querySelector('.ma-play-dot');
      if (dot) {
        setPlayIcon(dot, isPlaying);
        if (readOnly) dot.setAttribute('aria-label', isPlaying ? '暂停音频' : '播放音频');
      }
      const segEls = view.card.querySelectorAll('.ma-seg[data-seg-start]');
      for (let i = 0; i < segEls.length; i++) {
        const s = Number(segEls[i].getAttribute('data-seg-start'));
        const e = Number(segEls[i].getAttribute('data-seg-end'));
        const hit = Boolean(isPlaying) && Number.isFinite(s) && Number.isFinite(e) && timeSec >= s && timeSec <= e;
        segEls[i].classList.toggle('ma-seg-now', hit);
      }
    }
    if (view.timeEl) {
      if (loading && loading.nodes.some(function (item) { return item.id === nodeId; })) {
        view.timeEl.textContent = local ? '正在加载音频…' : '加载中…';
      } else if (dur <= 0) {
        view.timeEl.textContent = '未知时长';
      } else if (uiState.editNodeId === nodeId) {
        const range = effectiveRangeFor(node);
        view.timeEl.textContent = formatSec(range.start) + ' – ' + formatSec(range.end);
      } else {
        const range = effectiveRangeFor(node);
        if (range.seg) {
          view.timeEl.textContent = range.seg.label + ' ' + formatSec(timeSec) + ' / ' + formatSec(range.end);
        } else if (!local && (range.start > 0 || range.end < dur)) {
          const span = range.end - range.start;
          const elapsed = Math.max(0, Math.min(span, timeSec - range.start));
          view.timeEl.textContent = isPlaying || timeSec > 0
            ? formatSec(elapsed) + ' / ' + formatSec(span)
            : formatSec(range.start) + '–' + formatSec(range.end);
        } else if (isPlaying || timeSec > 0.05) {
          view.timeEl.textContent = local ? formatSec(timeSec) + ' / ' + formatSec(dur) : formatSec(timeSec);
        } else {
          view.timeEl.textContent = formatSec(dur);
        }
      }
    }
    drawWaveCanvas(node, view.canvas, timeSec);
  }

  function stopPlayback() {
    clearLoading();
    session.seq += 1;
    if (session.rafId) {
      cancelAnimationFrame(session.rafId);
      session.rafId = 0;
    }
    const prevIds = session.entries.map(function (e) { return e.nodeId; });
    session.entries.forEach(function (entry) {
      try { entry.audio.pause(); } catch (_) {}
    });
    if (session.videoEl) {
      try {
        session.videoEl.pause();
        session.videoEl.muted = Boolean(session.origVideoMuted);
      } catch (_) {}
      session.videoEl = null;
      session.videoNodeId = '';
    }
    session.mode = 'idle';
    session.nodeId = '';
    session.participantIds = [];
    session.ownerSelectionIds = [];
    session.playing = false;
    session.entries = [];
    uiState.retryNodeId = '';
    prevIds.forEach(function (id) { updateWaveView(id, 0, false); });
  }

  function syncPlaybackFailed(mySeq) {
    if (mySeq !== session.seq) return;
    stopPlayback();
    setError('音画同播失败，请检查视频和音频后重试。');
  }

  function tickPlayback(mySeq) {
    if (mySeq !== session.seq || !session.playing) return;
    const doc = current();
    if (!doc || doc.id !== session.canvasId) { stopPlayback(); return; }

    // Check participant integrity (stop whole group if any node deleted or video detached)
    if (session.videoNodeId) {
      if (!findNode(session.videoNodeId) || !session.videoEl?.isConnected || session.videoEl.ended) {
        stopPlayback();
        return;
      }
      if (session.videoEl.error) { syncPlaybackFailed(mySeq); return; }
    }
    for (let i = 0; i < session.entries.length; i++) {
      const entry = session.entries[i];
      const node = findNode(entry.nodeId);
      if (!node || !node.assetPath || (!local && (node.assetPath !== entry.path || versionOf(node) !== entry.version))) { stopPlayback(); return; }
      const range = effectiveRangeFor(node);
      const edit = activeEditFor(node);
      if (!local) {
        const speed = playbackSpeed(edit.speed);
        if (entry.audio.playbackRate !== speed) entry.audio.playbackRate = speed;
      }
      const dur = nodeDuration(node) || (Number.isFinite(entry.audio.duration) ? entry.audio.duration : 0);
      entry.start = range.start;
      entry.end = range.end > range.start ? range.end : dur;
      entry.gainDb = typeof edit.gainDb === 'number' ? edit.gainDb : 0;
      entry.fadeIn = typeof edit.fadeIn === 'number' ? edit.fadeIn : 0;
      entry.fadeOut = typeof edit.fadeOut === 'number' ? edit.fadeOut : 0;

      const cur = Number.isFinite(entry.audio.currentTime) ? entry.audio.currentTime : 0;
      if (session.videoEl) {
        const video = session.videoEl;
        const elapsed = video.currentTime - entry.syncOffset;
        if (video.paused || video.seeking || video.readyState < 3 || elapsed < 0) {
          if (!entry.audio.paused) entry.audio.pause();
          entry.audio.muted = true;
          continue;
        }
        const position = elapsed * entry.audio.playbackRate;
        const target = entry.start + (entry.end > entry.start ? position % (entry.end - entry.start) : position);
        if (entry.audio.muted || entry.audio.paused || Math.abs(cur - target) > 0.08) {
          try { entry.audio.currentTime = target; } catch (_) {}
        }
        entry.audio.muted = false;
        if (entry.audio.paused) {
          entry.audio.play().catch(function (error) {
            if (error?.name !== 'AbortError') syncPlaybackFailed(mySeq);
          });
        }
      } else if (entry.end > entry.start && (cur >= entry.end - 0.03 || cur < entry.start - 0.08)) {
        try {
          entry.audio.currentTime = entry.start;
          if (entry.audio.paused && session.playing) {
            entry.audio.play().catch(function () {});
          }
        } catch (_) {}
      }
      applyEntryGain(entry, Number.isFinite(entry.audio.currentTime) ? entry.audio.currentTime : entry.start);
      updateWaveView(entry.nodeId, entry.audio.currentTime || entry.start, true);
      if (i === 0) session.currentTime = entry.audio.currentTime || entry.start;
    }
    session.rafId = requestAnimationFrame(function () { tickPlayback(mySeq); });
  }

  function buildAudioEntry(node, startAt) {
    const src = mediaUrl(node.assetPath);
    const audio = local ? new Audio(src) : new Audio();
    audio.crossOrigin = 'anonymous';
    if (!local) audio.src = src;
    audio.preload = 'auto';
    audio.loop = true;
    const range = effectiveRangeFor(node);
    const edit = activeEditFor(node);
    const saved = (node.audioInfo && node.audioInfo.edit) || {};
    if (!local) {
      audio.preservesPitch = false;
      if ('webkitPreservesPitch' in audio) audio.webkitPreservesPitch = false;
    }
    audio.playbackRate = playbackSpeed(local ? saved.speed : edit.speed);
    const dur = nodeDuration(node);
    const start = typeof startAt === 'number' && Number.isFinite(startAt)
      ? Math.max(range.start, range.end > range.start ? Math.min(range.end, startAt) : startAt)
      : range.start;
    const gainNode = attachWebAudioGain(audio);
    const entry = {
      nodeId: node.id,
      path: node.assetPath,
      version: versionOf(node),
      audio: audio,
      gainNode: gainNode,
      dur: dur,
      start: range.start,
      end: range.end > range.start ? range.end : dur,
      gainDb: typeof edit.gainDb === 'number' ? edit.gainDb : 0,
      fadeIn: typeof edit.fadeIn === 'number' ? edit.fadeIn : 0,
      fadeOut: typeof edit.fadeOut === 'number' ? edit.fadeOut : 0,
    };
    applyEntryGain(entry, start);
    if (start > 0) {
      const seekInitial = function () {
        try { audio.currentTime = start; } catch (_) {}
      };
      if (audio.readyState >= 1) seekInitial();
      else audio.addEventListener('loadedmetadata', seekInitial, { once: true });
    }
    return entry;
  }

  function startSoloPlay(node, startAt) {
    const doc = current();
    if (!doc || !node || !node.assetPath) return;
    if (preparePlayback([node], [node.id], function () { startSoloPlay(findNode(node.id), startAt); })) return;
    stopPlayback();
    const mySeq = session.seq;
    session.mode = 'solo';
    session.canvasId = doc.id;
    session.nodeId = node.id;
    session.participantIds = [node.id];
    session.assetVersion = node.assetVersion || node.assetPath;
    session.playing = true;
    uiState.retryNodeId = '';

    const entry = buildAudioEntry(node, startAt);
    session.entries = [entry];
    session.currentTime = typeof startAt === 'number' ? startAt : entry.start;
    updateWaveView(node.id, session.currentTime, true);

    const p = entry.audio.play();
    if (p && typeof p.then === 'function') {
      p.then(function () {
        if (mySeq !== session.seq) {
          try { entry.audio.pause(); } catch (_) {}
          return;
        }
        tickPlayback(mySeq);
      }).catch(function () {
        if (mySeq !== session.seq) return;
        session.playing = false;
        uiState.retryNodeId = node.id;
        updateWaveView(node.id, session.currentTime, false);
        render();
      });
    } else {
      tickPlayback(mySeq);
    }
  }

  function toggleSoloPauseResume(node) {
    if (!node || !node.assetPath) return;
    if (session.mode === 'solo' && session.nodeId === node.id && session.entries.length === 1) {
      const entry = session.entries[0];
      if (session.playing) {
        session.playing = false;
        if (session.rafId) { cancelAnimationFrame(session.rafId); session.rafId = 0; }
        try { entry.audio.pause(); } catch (_) {}
        session.currentTime = entry.audio.currentTime || session.currentTime;
        updateWaveView(node.id, session.currentTime, false);
      } else {
        const mySeq = session.seq;
        session.playing = true;
        uiState.retryNodeId = '';
        updateWaveView(node.id, session.currentTime, true);
        const p = entry.audio.play();
        if (p && typeof p.then === 'function') {
          p.then(function () {
            if (mySeq !== session.seq) { try { entry.audio.pause(); } catch (_) {} return; }
            tickPlayback(mySeq);
          }).catch(function () {
            if (mySeq !== session.seq) return;
            session.playing = false;
            uiState.retryNodeId = node.id;
            updateWaveView(node.id, session.currentTime, false);
            render();
          });
        } else {
          tickPlayback(mySeq);
        }
      }
      return;
    }
    startSoloPlay(node);
  }

  function seekSoloCard(node, targetSec) {
    if (!node || !node.assetPath) return;
    const dur = nodeDuration(node);
    if (dur <= 0) return;
    const range = effectiveRangeFor(node);
    const clamped = Math.max(range.start, Math.min(range.end > range.start ? range.end : dur, targetSec));
    if (session.mode === 'solo' && session.nodeId === node.id && session.entries.length === 1) {
      const entry = session.entries[0];
      try { entry.audio.currentTime = clamped; } catch (_) {}
      session.currentTime = clamped;
      // Preserve paused state if user manually paused; keep playing if currently playing
      updateWaveView(node.id, clamped, session.playing);
      return;
    }
    startSoloPlay(node, clamped);
  }

  function startMixPlay(audioNodes, ownerIds) {
    const doc = current();
    const playable = (audioNodes || []).filter(function (n) { return n && n.type === 'audio' && n.assetPath; });
    if (!doc || playable.length < 2) return;
    const owners = ownerIds || playable.map(function (node) { return node.id; });
    if (preparePlayback(playable, owners, function () {
      startMixPlay(playable.map(function (node) { return findNode(node.id); }), owners);
    })) return;
    stopPlayback();
    const mySeq = session.seq;
    session.mode = 'mix';
    session.canvasId = doc.id;
    session.nodeId = playable[0].id;
    session.participantIds = playable.map(function (n) { return n.id; });
    session.ownerSelectionIds = Array.isArray(ownerIds) && ownerIds.length ? ownerIds.slice() : session.participantIds.slice();
    session.playing = true;
    session.entries = playable.map(function (n) { return buildAudioEntry(n); });
    session.entries.forEach(function (entry) {
      updateWaveView(entry.nodeId, entry.start, true);
      const p = entry.audio.play();
      if (p && typeof p.catch === 'function') {
        p.catch(function () {
          if (mySeq !== session.seq) return;
          setError('浏览器阻止了部分音轨合播，请再点击一次同步合播。');
        });
      }
    });
    tickPlayback(mySeq);
  }

  function startSyncPlay(videoNode, audioNode, ownerIds) {
    const doc = current();
    if (!doc || !videoNode || !audioNode || !audioNode.assetPath) return;
    stopPlayback();
    const mySeq = session.seq;
    session.mode = 'sync';
    session.canvasId = doc.id;
    session.nodeId = audioNode.id;
    session.participantIds = [videoNode.id, audioNode.id];
    session.ownerSelectionIds = Array.isArray(ownerIds) && ownerIds.length ? ownerIds.slice() : [videoNode.id, audioNode.id];
    session.playing = true;

    const vidCard = world.querySelector('.card[data-id="' + videoNode.id + '"]');
    const videoEl = vidCard ? vidCard.querySelector('video') : null;
    if (videoEl) {
      session.videoEl = videoEl;
      session.videoNodeId = videoNode.id;
      session.origVideoMuted = Boolean(videoEl.muted);
      try {
        videoEl.muted = true;
        videoEl.currentTime = 0;
        videoEl.play().catch(function (error) {
          if (error?.name !== 'AbortError') syncPlaybackFailed(mySeq);
        });
      } catch (_) {
        syncPlaybackFailed(mySeq);
        return;
      }
    }

    const entry = buildAudioEntry(audioNode);
    const offset = audioNode.audioInfo?.edit?.syncOffsetMs;
    if (videoEl) {
      entry.syncOffset = Number.isFinite(offset) ? offset / 1000 : 0;
      entry.audio.muted = true;
    }
    session.entries = [entry];
    updateWaveView(audioNode.id, entry.start, true);
    const p = entry.audio.play();
    if (p && typeof p.then === 'function') {
      p.then(function () {
        if (mySeq !== session.seq) { try { entry.audio.pause(); } catch (_) {} return; }
        tickPlayback(mySeq);
      }).catch(function () { syncPlaybackFailed(mySeq); });
    } else {
      tickPlayback(mySeq);
    }
  }

  function linkedVideoForAudio(node) {
    const doc = current();
    if (!doc || !node) return null;
    for (let i = 0; i < doc.edges.length; i++) {
      const e = doc.edges[i];
      const otherId = e.from === node.id ? e.to : e.to === node.id ? e.from : '';
      if (!otherId) continue;
      const other = findNode(otherId);
      if (other && other.type === 'video-source' && other.assetPath) return other;
    }
    return null;
  }

  // Genuine user click detection (capture phase runs BEFORE board bubble pointerup clears drag)
  function clearPendingPointer() {
    pendingPointer = null;
  }

  function onBoardPointerDown(event) {
    if (readOnly) return;
    if (pendingPointer && pendingPointer.pointerId !== event.pointerId) {
      clearPendingPointer();
      return;
    }
    if (event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) {
      clearPendingPointer();
      return;
    }
    if ((ctx.isHandMode && ctx.isHandMode()) || (ctx.isSpace && ctx.isSpace())) {
      clearPendingPointer();
      return;
    }
    const target = event.target;
    if (!target || !target.closest) { clearPendingPointer(); return; }
    if (target.closest('.canvas-card-menu, .port, .resize-handle, .ma-trim-handle, [data-ma-expand]')) {
      clearPendingPointer();
      return;
    }
    const card = target.closest('.card.audio[data-id], .card.voice[data-id]');
    if (!card) { clearPendingPointer(); return; }
    const node = findNode(card.dataset.id);
    const doc = current();
    if (!doc || !node || !node.assetPath || (!local && node.type !== 'audio')) { clearPendingPointer(); return; }

    const sel = ctx.getSelected ? ctx.getSelected() : new Set();
    const segEl = target.closest('[data-ma-seg]');
    const dotEl = target.closest('[data-ma-toggle]');
    const waveEl = target.closest('.ma-wave');
    const region = segEl ? 'seg' : dotEl ? 'toggle' : waveEl ? 'wave' : 'body';
    pendingPointer = {
      pointerId: event.pointerId,
      canvasId: doc.id,
      nodeId: node.id,
      assetPath: node.assetPath,
      version: versionOf(node),
      startX: event.clientX,
      startY: event.clientY,
      maxDist: 0,
      wasSelected: sel.size === 1 && sel.has(node.id),
      region: region,
      segId: segEl ? segEl.getAttribute('data-ma-seg') : '',
    };
  }

  function onBoardPointerMove(event) {
    if (!pendingPointer || event.pointerId !== pendingPointer.pointerId) return;
    const dist = Math.hypot(event.clientX - pendingPointer.startX, event.clientY - pendingPointer.startY);
    if (dist > pendingPointer.maxDist) pendingPointer.maxDist = dist;
  }

  function onBoardPointerUp(event) {
    const pending = pendingPointer;
    clearPendingPointer();
    if (!pending || event.pointerId !== pending.pointerId) return;
    const drag = ctx.getDrag ? ctx.getDrag() : null;
    if (drag && (drag.moved || (drag.kind && drag.kind !== 'move'))) return;
    const endDist = Math.hypot(event.clientX - pending.startX, event.clientY - pending.startY);
    if (pending.maxDist > 3 || endDist > 3) return;

    const doc = current();
    if (!doc || doc.id !== pending.canvasId) return;
    const sel = ctx.getSelected ? ctx.getSelected() : new Set();
    if (sel.size !== 1 || !sel.has(pending.nodeId)) return;
    const node = findNode(pending.nodeId);
    if (!node || !node.assetPath || node.assetPath !== pending.assetPath || versionOf(node) !== pending.version) return;

    if (typeof document.elementFromPoint === 'function') {
      const hit = document.elementFromPoint(event.clientX, event.clientY);
      const hitCard = hit && hit.closest && hit.closest('.card[data-id]');
      if (hitCard && hitCard.dataset.id !== pending.nodeId) return;
    }

    if (pending.region === 'seg' && pending.segId) {
      if (uiState.activeSeg[node.id] === pending.segId) {
        delete uiState.activeSeg[node.id];
      } else {
        uiState.activeSeg[node.id] = pending.segId;
      }
      const range = effectiveRangeFor(node);
      startSoloPlay(node, range.start);
      render();
      return;
    }

    if (pending.region === 'wave') {
      if (!pending.wasSelected) {
        startSoloPlay(node);
        return;
      }
      const view = waveViews.get(node.id);
      const dur = nodeDuration(node);
      if (view && dur > 0) {
        const rect = view.box.getBoundingClientRect();
        const unscaledW = view.box.clientWidth || rect.width || 280;
        const scale = rect.width > 0 ? rect.width / unscaledW : 1;
        const localX = (event.clientX - rect.left) / scale;
        const pads = wavePads(node);
        const padL = pads.left;
        const padR = pads.right;
        const usableW = Math.max(20, unscaledW - padL - padR);
        const ratio = Math.max(0, Math.min(1, (localX - padL) / usableW));
        seekSoloCard(node, ratio * dur);
        return;
      }
      toggleSoloPauseResume(node);
      return;
    }

    // region === 'toggle' or 'body'
    if (!pending.wasSelected) {
      startSoloPlay(node);
    } else {
      toggleSoloPauseResume(node);
    }
  }

  if (board) {
    board.addEventListener('pointerdown', onBoardPointerDown, true);
    board.addEventListener('pointermove', onBoardPointerMove, true);
    board.addEventListener('pointerup', onBoardPointerUp, true);
    board.addEventListener('pointercancel', clearPendingPointer, true);
    board.addEventListener('lostpointercapture', clearPendingPointer);
  }

  // Blur / visibility / Esc / Enter lifecycle (NEVER touch Space — reserved for canvas pan)
  window.addEventListener('blur', function () {
    clearPendingPointer();
    stopPlayback();
  });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      clearPendingPointer();
      stopPlayback();
    }
  });
  window.addEventListener('pagehide', function () {
    clearPendingPointer();
    stopPlayback();
    webExports.forEach(function (controller) { controller.abort(); });
  });
  window.addEventListener('keydown', function (event) {
    if (event.isComposing) return;
    const active = document.activeElement;
    const inEditable = active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT' || active.isContentEditable);
    if (event.key === 'Escape') {
      const menu = ctx.contextMenuEl && ctx.contextMenuEl();
      if (menu && !menu.hidden) {
        if (ctx.hideContextMenu) ctx.hideContextMenu();
        stopPlayback();
        return;
      }
      if (uiState.editNodeId) {
        event.preventDefault();
        cancelTrimEdit();
        stopPlayback();
        return;
      }
      if (loading || session.playing || session.mode !== 'idle') {
        stopPlayback();
      }
      return;
    }
    if (!readOnly && event.key === 'Enter' && !inEditable && !event.metaKey && !event.ctrlKey && !event.altKey) {
      const sel = ctx.getSelected ? ctx.getSelected() : new Set();
      if (sel.size === 1) {
        const onlyId = Array.from(sel)[0];
        const node = findNode(onlyId);
        if (node && (node.type === 'audio' || (local && node.type === 'voice')) && node.assetPath) {
          event.preventDefault();
          toggleSoloPauseResume(node);
        }
      }
    }
  });

  // Trim & Tune edit session (non-destructive, 1 undo step on commit, Esc reverts)
  function beginTrimEdit(node) {
    if (!node || node.type !== 'audio' || !node.assetPath || nodeDuration(node) <= 0 || !editable(node)) return;
    if (uiState.editNodeId && uiState.editNodeId !== node.id) commitTrimEdit(false);
    const dur = nodeDuration(node);
    const cur = (node.audioInfo && node.audioInfo.edit) || {};
    uiState.editNodeId = node.id;
    uiState.editDraft = {
      trimStart: typeof cur.trimStart === 'number' && cur.trimStart > 0 ? Math.min(dur, cur.trimStart) : 0,
      trimEnd: typeof cur.trimEnd === 'number' && cur.trimEnd > 0 ? Math.min(dur, cur.trimEnd) : dur,
      gainDb: typeof cur.gainDb === 'number' ? cur.gainDb : 0,
      fadeIn: typeof cur.fadeIn === 'number' ? cur.fadeIn : 0,
      fadeOut: typeof cur.fadeOut === 'number' ? cur.fadeOut : 0,
      speed: playbackSpeed(cur.speed),
      origEdit: JSON.parse(JSON.stringify(cur)),
    };
    render();
    if (!local) openTrimDialog(node);
  }

  function commitTrimEdit(shouldRender) {
    const id = uiState.editNodeId;
    const draft = uiState.editDraft;
    closeTrimDialog();
    uiState.editNodeId = '';
    uiState.editDraft = null;
    if (!id || !draft) { if (shouldRender !== false) render(); return; }
    const node = findNode(id);
    if (!node || node.type !== 'audio' || !editable(node)) { if (shouldRender !== false) render(); return; }
    const dur = nodeDuration(node);
    const nextEdit = Object.assign({}, (node.audioInfo && node.audioInfo.edit) || {});
    if (draft.trimStart > 0.01) nextEdit.trimStart = Math.round(draft.trimStart * 100) / 100;
    else delete nextEdit.trimStart;
    if (dur > 0 && draft.trimEnd < dur - 0.01) nextEdit.trimEnd = Math.round(draft.trimEnd * 100) / 100;
    else delete nextEdit.trimEnd;
    if (Math.abs(draft.gainDb) >= 0.1) nextEdit.gainDb = Math.round(draft.gainDb * 10) / 10;
    else delete nextEdit.gainDb;
    if (draft.fadeIn > 0.01) nextEdit.fadeIn = Math.round(draft.fadeIn * 100) / 100;
    else delete nextEdit.fadeIn;
    if (draft.fadeOut > 0.01) nextEdit.fadeOut = Math.round(draft.fadeOut * 100) / 100;
    else delete nextEdit.fadeOut;
    if (!local) {
      if (draft.speed === 1) delete nextEdit.speed;
      else nextEdit.speed = draft.speed;
    }
    const beforeStr = JSON.stringify(draft.origEdit || {});
    const afterStr = JSON.stringify(nextEdit);
    if (beforeStr !== afterStr) {
      remember();
      node.audioInfo = Object.assign({}, node.audioInfo || { category: 'sfx', duration: dur }, {
        edit: Object.keys(nextEdit).length ? nextEdit : undefined,
      });
      markDirty();
    }
    if (shouldRender !== false) render();
  }

  function cancelTrimEdit() {
    if (trimDialog) stopPlayback();
    closeTrimDialog();
    uiState.editNodeId = '';
    uiState.editDraft = null;
    render();
  }

  function closeTrimDialog() {
    const dialog = trimDialog;
    trimDialog = null;
    if (dialog) { dialog.close(); dialog.remove(); }
  }

  function openTrimDialog(node) {
    closeTrimDialog();
    trimDialog = showWebAudioTrimDialog(cancelTrimEdit, function (dialog) {
      renderTrimToolbar(node, dialog);
    });
  }

  function renderTrimToolbar(node, selectionToolbar) {
    const draft = uiState.editDraft;
    if (!draft) return;
    if (!local) selectionToolbar.querySelector('.ma-trim-panel')?.remove();
    const dur = nodeDuration(node);
    const panel = document.createElement('div');
    panel.className = 'selection-panel ma-trim-panel';

    const head = document.createElement('div');
    head.className = 'ma-trim-head';
    const headTitle = document.createElement('strong');
    headTitle.textContent = '裁切与调音';
    const rangeLabel = document.createElement('span');
    rangeLabel.className = 'ma-trim-range';
    rangeLabel.textContent = formatSec(draft.trimStart) + ' – ' + formatSec(draft.trimEnd) + ' (共 ' + formatSec(Math.max(0, draft.trimEnd - draft.trimStart)) + ')';
    head.append(headTitle, rangeLabel);
    panel.append(head);

    function addTrackSlider(label, min, max, step, getVal, fmt, setVal) {
      const row = document.createElement('div');
      row.className = 'ma-slider-row';
      const lbl = document.createElement('span');
      lbl.className = 'ma-slider-label';
      lbl.textContent = label;
      const track = document.createElement('div');
      track.className = 'ma-slider-track';
      track.setAttribute('role', 'slider');
      track.setAttribute('tabindex', '0');
      track.setAttribute('aria-label', label);
      track.setAttribute('aria-valuemin', String(min));
      track.setAttribute('aria-valuemax', String(max));

      const rail = document.createElement('div');
      rail.className = 'ma-slider-rail';
      const fill = document.createElement('div');
      fill.className = 'ma-slider-fill';
      const knob = document.createElement('div');
      knob.className = 'ma-slider-knob';
      rail.append(fill, knob);
      track.append(rail);

      const valEl = document.createElement('span');
      valEl.className = 'ma-slider-val';

      function syncVisual() {
        const v = getVal();
        const pct = Math.max(0, Math.min(100, ((v - min) / (max - min)) * 100));
        fill.style.width = pct + '%';
        knob.style.left = pct + '%';
        valEl.textContent = fmt(v);
        track.setAttribute('aria-valuenow', String(v));
      }
      syncVisual();

      function applyFromClientX(clientX) {
        const rect = rail.getBoundingClientRect();
        if (!rect.width) return;
        const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
        const raw = min + ratio * (max - min);
        const snapped = Math.round(raw / step) * step;
        setVal(Math.max(min, Math.min(max, Math.round(snapped * 1000) / 1000)));
        syncVisual();
      }

      track.addEventListener('pointerdown', function (e) {
        e.stopPropagation();
        e.preventDefault();
        if (track.setPointerCapture) track.setPointerCapture(e.pointerId);
        applyFromClientX(e.clientX);
        const onMove = function (ev) { if (ev.pointerId === e.pointerId) applyFromClientX(ev.clientX); };
        const onUp = function (ev) {
          if (ev.pointerId !== e.pointerId) return;
          track.removeEventListener('pointermove', onMove);
          track.removeEventListener('pointerup', onUp);
          track.removeEventListener('pointercancel', onUp);
        };
        track.addEventListener('pointermove', onMove);
        track.addEventListener('pointerup', onUp);
        track.addEventListener('pointercancel', onUp);
      });

      track.addEventListener('keydown', function (e) {
        const delta = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? step : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -step : 0;
        if (!delta) return;
        e.preventDefault();
        e.stopPropagation();
        const next = Math.max(min, Math.min(max, Math.round((getVal() + delta) * 1000) / 1000));
        setVal(next);
        syncVisual();
      });

      row.append(lbl, track, valEl);
      panel.append(row);
    }

    if (!local) {
      addTrackSlider('裁切起点', 0, dur, 0.01, function () { return draft.trimStart; }, formatSec, function (v) {
        draft.trimStart = Math.min(v, Math.max(0, draft.trimEnd - 0.01)); paintRange();
      });
      addTrackSlider('裁切终点', 0, dur, 0.01, function () { return draft.trimEnd; }, formatSec, function (v) {
        draft.trimEnd = Math.max(v, Math.min(dur, draft.trimStart + 0.01)); paintRange();
      });
      function paintRange() { rangeLabel.textContent = formatSec(draft.trimStart) + ' – ' + formatSec(draft.trimEnd); }
    }
    if (!local) addTrackSlider('播放速度', 0.5, 2, 0.05, function () { return draft.speed; }, function (v) { return v.toFixed(2) + '×'; }, function (v) { draft.speed = v; });
    addTrackSlider('音量增益', -12, 12, 0.5, function () { return draft.gainDb; }, function (v) { return (v > 0 ? '+' : '') + v.toFixed(1) + ' dB'; }, function (v) { draft.gainDb = v; });
    addTrackSlider('淡入', 0, Math.min(2, Math.max(0.2, dur * 0.45)), 0.05, function () { return draft.fadeIn; }, function (v) { return v.toFixed(2) + 's'; }, function (v) { draft.fadeIn = v; });
    addTrackSlider('淡出', 0, Math.min(2, Math.max(0.2, dur * 0.45)), 0.05, function () { return draft.fadeOut; }, function (v) { return v.toFixed(2) + 's'; }, function (v) { draft.fadeOut = v; });

    const actions = document.createElement('div');
    actions.className = 'ma-trim-actions';
    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.textContent = '重置';
    resetBtn.onclick = function (e) {
      e.stopPropagation();
      draft.trimStart = 0;
      draft.trimEnd = dur;
      draft.gainDb = 0;
      draft.fadeIn = 0;
      draft.fadeOut = 0;
      draft.speed = 1;
      if (local) render(); else renderTrimToolbar(node, selectionToolbar);
    };
    const doneBtn = document.createElement('button');
    doneBtn.type = 'button';
    doneBtn.className = 'ma-primary';
    doneBtn.textContent = '完成';
    doneBtn.onclick = function (e) {
      e.stopPropagation();
      commitTrimEdit(true);
    };
    if (!local) {
      const audition = document.createElement('button');
      audition.type = 'button';
      audition.textContent = '试听 / 暂停';
      audition.onclick = function () { toggleSoloPauseResume(node); };
      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.textContent = '取消';
      cancel.onclick = cancelTrimEdit;
      doneBtn.classList.add('primary');
      actions.append(audition, cancel);
    }
    actions.append(resetBtn, doneBtn);
    panel.append(actions);
    selectionToolbar.append(panel);
  }

  // Server actions (zero window.prompt / window.confirm)
  async function runExportNodes(nodes, normalizeLufs, segmentOverride) {
    const doc = current();
    if (!doc || !store.audioAction || !nodes.length) return;
    const items = nodes
      .filter(function (n) { return n && n.type === 'audio' && n.assetPath; })
      .map(function (n) {
        const info = n.audioInfo || {};
        const edit = Object.assign({}, info.edit || {});
        if (segmentOverride && nodes.length === 1) {
          edit.trimStart = segmentOverride.start;
          edit.trimEnd = segmentOverride.end;
        }
        return {
          nodeId: n.id,
          assetPath: n.assetPath,
          title: segmentOverride && nodes.length === 1 ? n.title + '_' + segmentOverride.label : n.title,
          category: info.category || 'sfx',
          edit: edit,
          segments: info.segments,
          words: info.words,
          srt: info.srt,
          sourceSrt: info.sourceSrt,
        };
      });
    if (!items.length) return;
    setError('正在导出 ' + items.length + ' 条音频到游戏目录…');
    try {
      const res = await store.audioAction(doc.id, 'export', {
        items: items,
        normalizeLufs: normalizeLufs !== false,
      });
      const count = (res && res.exported && res.exported.length) || items.length;
      setError('已导出 ' + count + ' 条音频到项目 assets/audio/。');
    } catch (err) {
      setError('导出失败：' + (err && err.message ? err.message : String(err)));
    }
  }

  function canWebExport() {
    return !local && !readOnly && store.audioExport === true && Boolean(store.audioAction);
  }

  async function exportAudioToProject(nodes) {
    const doc = current();
    if (!doc || !canWebExport() || webExports.has(doc.id) || ctx.editBlocked()) return;
    const live = nodes.map(function (node) { return findNode(node.id); });
    if (!live.length || live.some(function (node) { return !node || node.type !== 'audio' || !node.assetPath; })) return;
    if (uiState.editNodeId) commitTrimEdit(false);
    const items = live.map(function (node) {
      const info = node.audioInfo || {};
      const edit = info.edit || {};
      return {
        nodeId: node.id,
        assetPath: node.assetPath,
        title: node.title,
        category: info.category || 'sfx',
        edit: {
          trimStart: edit.trimStart,
          trimEnd: edit.trimEnd,
          gainDb: edit.gainDb,
          fadeIn: edit.fadeIn,
          fadeOut: edit.fadeOut,
          speed: playbackSpeed(edit.speed),
        },
      };
    });
    const controller = new AbortController();
    webExports.set(doc.id, controller);
    ctx.log('正在另存 ' + items.length + ' 条 WAV，保留原音频…', 'info', doc.id);
    render();
    try {
      const result = await store.audioAction(doc.id, 'export', { items: items, normalizeLufs: false }, controller.signal);
      const paths = (result?.exported || []).map(function (item) { return item.relativePath; }).filter(Boolean);
      const complete = paths.length === items.length;
      const message = complete ? '音频已导出到项目' : '音频导出未全部完成（' + paths.length + '/' + items.length + '）';
      const newline = String.fromCharCode(10);
      ctx.log(message + (paths.length ? '：' + newline + paths.join(newline) : '。'), complete ? 'info' : 'warning', doc.id);
    } catch (error) {
      ctx.log('音频导出失败：' + (error?.message || String(error)), 'error', doc.id);
    } finally {
      webExports.delete(doc.id);
      if (current()?.id === doc.id) render();
    }
  }

  async function runClipSegmentToNewCard(node, seg) {
    const doc = current();
    if (!doc || !node || !node.assetPath || !seg || !store.audioAction) return;
    if (uiState.busy[node.id]) return;
    uiState.busy[node.id] = '正在截取分段…';
    render();
    try {
      const srcInfo = node.audioInfo || {};
      const edit = Object.assign({}, srcInfo.edit || {}, {
        trimStart: seg.start,
        trimEnd: seg.end,
      });
      const res = await store.audioAction(doc.id, 'apply-edit', {
        assetPath: node.assetPath,
        edit: edit,
        segments: srcInfo.segments,
        words: srcInfo.words,
        srt: srcInfo.srt,
        sourceSrt: srcInfo.sourceSrt,
      });
      if (current()?.id !== doc.id) return;
      const live = findNode(node.id);
      if (!live || !res || !res.relativePath) return;
      remember();
      const newId = crypto.randomUUID();
      doc.nodes.push({
        id: newId,
        type: 'audio',
        x: live.x + live.width + 36,
        y: live.y,
        width: live.width,
        height: live.height,
        title: live.title + ' · ' + seg.label,
        assetPath: res.relativePath,
        audioInfo: {
          category: (live.audioInfo && live.audioInfo.category) || 'sfx',
          duration: res.duration || Math.max(0.1, seg.end - seg.start),
          sampleRate: res.sampleRate,
          lufs: res.lufs,
          peaks: res.peaks || [],
          segments: res.segments || [],
          words: res.words,
          srt: res.srt,
          sourceSrt: res.sourceSrt,
          sourceAudioId: live.id,
          description: seg.note || seg.label,
        },
      });
      markDirty();
      setError('已截取分段「' + seg.label + '」为新音频卡。');
    } catch (err) {
      setError('截取分段失败：' + (err && err.message ? err.message : String(err)));
    } finally {
      delete uiState.busy[node.id];
      render();
    }
  }

  function applySeparateResultToDoc(doc, live, res) {
    const stems = (res && res.stems ? res.stems : []).filter(function (stem) {
      return stem && stem.relativePath && !doc.nodes.some(function (n) { return n.assetPath === stem.relativePath; });
    });
    if (!stems.length) return { groupId: '', stemIds: [] };
    remember();
    const groupId = crypto.randomUUID();
    const baseX = live.x + live.width + 64;
    const baseY = live.y - 16;
    const stemW = 340;
    const stemH = 182;
    const cols = 2;
    const rows = Math.ceil(stems.length / cols);
    doc.nodes.push({
      id: groupId,
      type: 'section',
      x: baseX - 20,
      y: baseY - 48,
      width: cols * stemW + (cols - 1) * 20 + 40,
      height: rows * stemH + (rows - 1) * 18 + 68,
      title: '分轨混音台 · ' + live.title,
    });
    const stemIds = [];
    stems.forEach(function (stem, idx) {
      const sid = crypto.randomUUID();
      stemIds.push(sid);
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const typeLabel = stem.stemType === 'speaker' ? '人声轨' : stem.stemType === 'bgm' ? '音乐轨' : '音效轨';
      doc.nodes.push({
        id: sid,
        type: 'audio',
        sectionId: groupId,
        x: baseX + col * (stemW + 20),
        y: baseY + row * (stemH + 18),
        width: stemW,
        height: stemH,
        title: typeLabel + ' · ' + live.title,
        assetPath: stem.relativePath,
        audioInfo: {
          category: 'stem',
          stemType: stem.stemType,
          sourceAudioId: live.id,
          description: stem.description,
          duration: stem.duration || nodeDuration(live),
          sampleRate: stem.sampleRate,
          lufs: stem.lufs,
          peaks: stem.peaks || [],
          segments: stem.segments || [],
        },
      });
      doc.edges.push({
        id: crypto.randomUUID(),
        from: live.id,
        to: sid,
        kind: 'audio-stem',
      });
    });
    markDirty({ immediate: true });
    return { groupId: groupId, stemIds: stemIds };
  }

  async function runSeparateStems(nodeId, lookupOnly) {
    const doc = current();
    const node = findNode(nodeId);
    if (!doc || !node || !node.assetPath || !store.audioAction || uiState.busy[nodeId]) return;
    uiState.busy[nodeId] = lookupOnly ? '正在核对分轨结果…' : '正在分离音轨…';
    render();
    try {
      if (!lookupOnly && (!(await ctx.save()) || current()?.id !== doc.id)) {
        throw new Error('请先保存当前画布');
      }
      const statusRes = await store.audioAction(doc.id, 'request-status', { nodeId: node.id, operation: 'separate' });
      const record = statusRes && statusRes.record;
      if (current()?.id !== doc.id || !findNode(node.id)) return;
      let res = null;
      if (record && record.status === 'ready') {
        res = record.result;
      } else if (lookupOnly) {
        setError(record && record.status === 'unconfirmed' ? '原分轨请求仍在执行或待核对，请勿重复提交。' : '当前卡片暂无可取回的分轨结果。');
        return;
      } else if (record && record.status === 'unconfirmed') {
        throw new Error('上一次分轨请求结果待核对，请先核对积分及产物，不能重复提交。');
      } else {
        remember();
        node.audioInfo = Object.assign({}, node.audioInfo || {}, { pendingOperation: 'separate' });
        markDirty({ immediate: true });
        res = await store.audioAction(doc.id, 'separate', {
          assetPath: node.assetPath,
          nodeId: node.id,
          previousId: record ? record.id : null,
        });
      }
      if (!res || current()?.id !== doc.id) return;
      const live = findNode(nodeId);
      if (!live) return;
      if (live.audioInfo && live.audioInfo.pendingOperation === 'separate') {
        live.audioInfo.pendingOperation = undefined;
      }
      const applied = applySeparateResultToDoc(current(), live, res);
      setError(applied.stemIds.length ? '已分离并落卡 ' + applied.stemIds.length + ' 条音轨。' : '该分轨结果已在当前画布中。');
    } catch (err) {
      setError('分轨：' + (err && err.message ? err.message : String(err)));
    } finally {
      delete uiState.busy[nodeId];
      render();
    }
  }

  async function runCheckOrApplyGenerate(nodeId, expectedReceiptId) {
    const doc = current();
    const node = findNode(nodeId);
    if (!doc || !node || !store.audioAction || uiState.busy[nodeId]) return false;
    uiState.busy[nodeId] = '正在核对原任务…';
    render();
    try {
      const statusRes = await store.audioAction(doc.id, 'request-status', { nodeId: node.id, operation: 'generate' });
      const record = statusRes && statusRes.record;
      if (current()?.id !== doc.id) return false;
      if (!record) {
        const msg = '未查到该卡的已提交任务记录。';
        if (expectedReceiptId) throw new Error(msg);
        setError(msg);
        return false;
      }
      if (expectedReceiptId && record.id !== expectedReceiptId) {
        throw new Error('回执编号与最新请求不匹配，请重新 inspect。');
      }
      if (record.status === 'unconfirmed') {
        const msg = '原生成任务仍在执行或结果待核对，请稍后再核对，切勿重复提交。';
        if (expectedReceiptId) throw new Error(msg);
        setError(msg);
        return false;
      }
      if (record.status !== 'ready' || !record.result) {
        const msg = record.error ? '原任务失败：' + record.error : '原任务状态：' + record.status;
        if (expectedReceiptId) throw new Error(msg);
        setError(msg);
        return false;
      }
      const res = record.result;
      const live = findNode(nodeId);
      if (!live) return false;
      remember();
      if (live.audioInfo?.receiptId !== record.id) {
        if (session.entries.some(function (entry) { return entry.nodeId === nodeId; })) stopPlayback();
        if (uiState.editNodeId === nodeId) cancelTrimEdit();
        delete uiState.activeSeg[nodeId];
        if (live.audioInfo) delete live.audioInfo.edit;
      }
      live.assetPath = res.relativePath;
      live.audioInfo = Object.assign({}, live.audioInfo || { category: 'sfx', duration: 0 }, {
        pendingOperation: undefined,
        receiptId: record.id,
        generatedSnapshot: res.generatedSnapshot || (live.audioInfo && live.audioInfo.generatedSnapshot),
        duration: res.duration || 0,
        sampleRate: res.sampleRate,
        lufs: res.lufs,
        probeWarning: res.probeWarning,
        peaks: res.peaks || [],
        model: res.model || 'doubao-seed-audio-1-5-261128',
        srt: res.srt,
        sourceSrt: res.sourceSrt,
        words: res.words,
        segments: res.segments || [],
      });
      if (res.videoRelativePath && !current().nodes.some(function (n) { return n.assetPath === res.videoRelativePath; })) {
        const vidId = crypto.randomUUID();
        current().nodes.push({
          id: vidId,
          type: 'video-source',
          x: live.x + live.width + 44,
          y: live.y,
          width: 340,
          height: 220,
          title: live.title + ' · 成品视频',
          assetPath: res.videoRelativePath,
          videoInfo: { duration: res.duration || 10, width: 1280, height: 720 },
        });
        current().edges.push({ id: crypto.randomUUID(), from: live.id, to: vidId, kind: 'audio-sync' });
      }
      markDirty({ immediate: true });
      setError('已取回并应用音频结果。');
      return true;
    } catch (err) {
      setError('取回失败：' + (err && err.message ? err.message : String(err)));
      if (expectedReceiptId) throw err;
      return false;
    } finally {
      delete uiState.busy[nodeId];
      render();
    }
  }

  function linkedRegisteredVoice(node) {
    if (!node.audioInfo || node.audioInfo.mode !== 'voice' || node.audioInfo.auditionForVoiceId) return null;
    const edges = current().edges.filter(function (edge) { return edge.to === node.id && edge.kind === 'voice-ref'; });
    const voice = edges.length === 1 && findNode(edges[0].from);
    return voice && voice.type === 'voice' && voice.voiceInfo && voice.voiceInfo.source === 'registered' ? voice : null;
  }

  async function submitVoiceLine(node, draft) {
    const doc = current();
    const voice = linkedRegisteredVoice(node);
    const prompt = draft.text.trim();
    if (!prompt || !voice || voice.id !== draft.voiceId || prompt.length > 2000) {
      setError('请核对角色连线，并填写 1–2000 字台词。');
      return;
    }
    if (uiState.busy[node.id]) return;
    uiState.busy[node.id] = '正在生成角色台词…';
    try {
      const status = await store.audioAction(doc.id, 'request-status', { nodeId: node.id, operation: 'generate' });
      if (current() !== doc || findNode(node.id) !== node) return;
      if (status.record && status.record.status === 'unconfirmed') throw new Error('上次请求仍待核对，请先取回原任务。');
      if (status.record && status.record.status === 'ready' && status.record.id !== node.audioInfo.receiptId)
        throw new Error('上次生成结果尚未应用，请先取回原任务。');
      remember();
      node.audioInfo.prompt = prompt;
      node.audioInfo.pendingOperation = 'generate';
      uiState.lineDraft = null;
      markDirty({ immediate: true });
      if (!(await ctx.save()) || current()?.id !== doc.id) throw new Error('请先保存台词再续配。');
      const result = await store.audioAction(doc.id, 'generate', {
        nodeId: node.id, mode: 'voice', category: 'voice', prompt: prompt,
        characterId: voice.voiceInfo.characterId, voiceRevision: voice.voiceInfo.voiceRevision,
        linkedVoiceId: voice.id, previousId: status.record ? status.record.id : null,
      });
      if (current()?.id !== doc.id) return;
      delete uiState.busy[node.id];
      await runCheckOrApplyGenerate(node.id, result.receiptId);
    } catch (err) {
      setError('角色续配：' + (err && err.message ? err.message : String(err)));
    } finally {
      delete uiState.busy[node.id];
      render();
    }
  }

  function auditionVoiceNodeFor(audioNode) {
    if (!audioNode || audioNode.type !== 'audio' || !audioNode.audioInfo) return null;
    const vid = audioNode.audioInfo.auditionForVoiceId;
    if (!vid) return null;
    const vn = findNode(vid);
    return vn && vn.type === 'voice' ? vn : null;
  }

  async function runBindCandidateAsVoice(audioNode, voiceNode) {
    const doc = current();
    if (!doc || !audioNode || !audioNode.assetPath || !voiceNode || !store.audioAction) return;
    if (uiState.registering[voiceNode.id] || uiState.busy[audioNode.id] || uiState.busy[voiceNode.id]) return;

    // Validate character name, aliases, and ASCII character ID BEFORE uploading / consuming a cloud slot
    const charName = String((voiceNode.voiceInfo && voiceNode.voiceInfo.name) || voiceNode.title || '').trim();
    if (!charName || charName.length > 256) {
      setError('角色名称无效（不能为空且不超过 256 字符），未上传音色。');
      return;
    }
    const aliases = (voiceNode.voiceInfo && Array.isArray(voiceNode.voiceInfo.aliases))
      ? voiceNode.voiceInfo.aliases.map(function (a) { return String(a || '').trim(); }).filter(function (a) { return Boolean(a) && a.length <= 256; })
      : [];
    const existingCharId = voiceNode.voiceInfo && typeof voiceNode.voiceInfo.characterId === 'string'
      ? voiceNode.voiceInfo.characterId.trim()
      : '';
    const rawVoiceKey = String(voiceNode.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const charId = /^[a-zA-Z0-9_-]{1,128}$/.test(existingCharId) ? existingCharId : ('char-' + rawVoiceKey).slice(0, 128);
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(charId)) {
      setError('角色 ID 无效，未上传音色。');
      return;
    }

    uiState.registering[voiceNode.id] = true;
    uiState.busy[voiceNode.id] = '正在注册并绑定角色音色…';
    render();
    try {
      if (!(await ctx.save()) || current()?.id !== doc.id) throw new Error('请先保存当前画布');
      const statusRes = await store.audioAction(doc.id, 'request-status', { nodeId: voiceNode.id, operation: 'register-voice' });
      const record = statusRes && statusRes.record;
      if (current()?.id !== doc.id) return;
      if (record && record.status === 'unconfirmed') {
        throw new Error('上次音色注册结果待核对，请勿重复上传占槽。');
      }
      let regResult = null;
      if (record && record.status === 'ready' && record.snapshot && record.snapshot.assetPath === audioNode.assetPath) {
        // Reuse prior registered fileId without re-uploading
        regResult = record.result;
      } else {
        regResult = await store.audioAction(doc.id, 'register-voice', {
          assetPath: audioNode.assetPath,
          nodeId: voiceNode.id,
          previousId: record ? record.id : null,
        });
      }
      if (!regResult || !regResult.fileId || current()?.id !== doc.id) throw new Error('未获取到有效音色 fileId');

      const charsData = await store.audioAction(doc.id, 'characters');
      if (!regResult.projectId || regResult.projectId !== charsData.projectId || regResult.env !== charsData.env) {
        throw new Error('音色注册回执所属环境或项目不匹配，请在原项目取回，或在当前项目重新定声。');
      }
      const prev = (charsData.characters || []).find(function (c) { return c.id === charId; });
      const binding = {
        kind: 'registered',
        env: regResult.env,
        projectId: regResult.projectId,
        fileId: regResult.fileId,
      };
      const recordBody = {
        id: charId,
        name: charName,
        aliases: aliases,
        binding: binding,
      };
      if (prev && typeof prev.persona === 'string') recordBody.persona = prev.persona;
      if (prev && typeof prev.legacyElevenLabsName === 'string' && prev.legacyElevenLabsName.trim()) {
        recordBody.legacyElevenLabsName = prev.legacyElevenLabsName.trim();
      }
      // Do NOT blindly overwrite on revision conflict; if 409 occurs, user retries and reuses the saved register-voice receipt
      const saved = await store.audioAction(doc.id, 'save-character', {
        revision: charsData.revision,
        id: charId,
        record: recordBody,
      });
      if (current()?.id !== doc.id) return;
      const liveVoice = findNode(voiceNode.id);
      const liveAudio = findNode(audioNode.id);
      if (!liveVoice || !liveAudio) return;

      remember();
      const savedChar = saved && saved.characters && saved.characters[charId];
      liveVoice.assetPath = liveAudio.assetPath;
      liveVoice.voiceInfo = Object.assign({}, liveVoice.voiceInfo || { name: charName, source: 'registered', voiceUri: '' }, {
        characterId: charId,
        voiceRevision: savedChar ? savedChar.voiceRevision : ((liveVoice.voiceInfo && liveVoice.voiceInfo.voiceRevision) || 0) + 1,
        name: charName,
        aliases: aliases,
        source: 'registered',
        fileId: regResult.fileId,
        voiceUri: 'file://' + regResult.fileId,
        sampleDuration: nodeDuration(liveAudio),
        peaks: (liveAudio.audioInfo && liveAudio.audioInfo.peaks) || [],
      });
      current().nodes.forEach(function (n) {
        if (n.type === 'audio' && n.audioInfo && n.audioInfo.auditionForVoiceId === liveVoice.id) {
          n.audioInfo.auditionState = n.id === liveAudio.id ? 'selected' : 'rejected';
        }
      });
      markDirty({ immediate: true });
      await ctx.save();
      setError('已将所选音频设为「' + charName + '」角色音色并写入项目角色表。');
    } catch (err) {
      setError('定声失败：' + (err && err.message ? err.message : String(err)));
    } finally {
      delete uiState.registering[voiceNode.id];
      delete uiState.busy[voiceNode.id];
      render();
    }
  }

  // Renderers: strictly fill .canvas-card-content inside native decorateCanvasCard shell
  function renderAudioCard(card, node) {
    const content = card.querySelector('.canvas-card-content');
    if (!content) return;
    content.replaceChildren();
    if (!local) card.classList.add('web-media');
    const info = node.audioInfo || { category: 'sfx', duration: 0 };
    const isPlaying = session.playing && session.entries.some(function (e) { return e.nodeId === node.id; });
    card.classList.toggle('ma-playing', Boolean(isPlaying));

    // Character highlight filter (pure view class, zero selection/playback side effects)
    if (uiState.highlightCharId || uiState.highlightVoiceId) {
      const matches = Boolean(
        (uiState.highlightCharId && (info.characterId === uiState.highlightCharId || (info.generatedSnapshot && info.generatedSnapshot.characterId === uiState.highlightCharId))) ||
        (uiState.highlightVoiceId && info.auditionForVoiceId === uiState.highlightVoiceId)
      );
      card.classList.toggle('ma-char-hl', matches);
      card.classList.toggle('ma-char-dim', !matches);
    } else {
      card.classList.remove('ma-char-hl', 'ma-char-dim');
    }

    const busyMsg = uiState.busy[node.id];
    if (!node.assetPath) {
      const skel = document.createElement('div');
      const slot = !local ? ctx.slotState(node) || { text: info.pendingOperation ? (info.category === 'bgm' ? '正在生成音乐' : '正在生成音效') : '请导入音频文件', busy: Boolean(info.pendingOperation) } : null;
      skel.className = 'ma-skeleton' + ((slot ? !slot.busy : !busyMsg && !info.pendingOperation) ? ' ma-static' : '');
      skel.title = slot ? slot.text : '';
      if (slot && slot.busy) { skel.classList.add('ma-loading'); skel.setAttribute('role', 'status'); skel.setAttribute('aria-label', slot.text); }
      skel.textContent = slot ? (slot.busy ? '' : slot.text) : busyMsg
        ? busyMsg
        : info.pendingOperation
          ? '结果待核对（点击右上角 ⋯ 核对或取回）'
          : '等待 AI 生成音频落卡';
      content.append(skel);
      const previewText = extractDialogueText(info);
      if (previewText && node.height >= 150) {
        const p = document.createElement('div');
        p.className = 'ma-text' + (uiState.expandedText[node.id] ? ' expanded' : '');
        p.setAttribute('data-ma-expand', '1');
        p.textContent = previewText;
        p.addEventListener('pointerdown', function (e) {
          e.stopPropagation();
          uiState.expandedText[node.id] = !uiState.expandedText[node.id];
          p.classList.toggle('expanded', Boolean(uiState.expandedText[node.id]));
        });
        content.append(p);
      }
      return;
    }

    const dur = nodeDuration(node);
    const segs = Array.isArray(info.segments) ? info.segments.filter(function (s) { return s && s.end > s.start; }) : [];
    if (segs.length && dur > 0 && uiState.editNodeId !== node.id) {
      const segBar = document.createElement('div');
      segBar.className = 'ma-segs';
      segs.forEach(function (seg, idx) {
        const startRatio = Math.max(0, Math.min(1, seg.start / dur));
        const endRatio = Math.max(startRatio, Math.min(1, seg.end / dur));
        const leftPct = startRatio * 100;
        const widthPct = Math.min(Math.max(1.5, (endRatio - startRatio) * 100), Math.max(0, 100 - leftPct));
        const el = document.createElement('div');
        el.className = 'ma-seg' + (uiState.activeSeg[node.id] === seg.id ? ' active' : '');
        el.setAttribute('data-ma-seg', seg.id);
        el.setAttribute('data-seg-start', String(seg.start));
        el.setAttribute('data-seg-end', String(seg.end));
        el.style.left = leftPct.toFixed(3) + '%';
        el.style.width = 'calc(' + widthPct.toFixed(3) + '% - 1px)';
        el.style.background = seg.color || SEG_COLORS[idx % SEG_COLORS.length];
        el.title = seg.label + ' (' + formatSec(seg.start) + '–' + formatSec(seg.end) + ')';
        el.textContent = seg.label;
        segBar.append(el);
      });
      content.append(segBar);
    }

    const waveBox = document.createElement('div');
    waveBox.className = 'ma-wave' + (dur <= 0 ? ' ma-no-seek' : '');
    const dot = document.createElement(readOnly ? 'button' : 'div');
    dot.className = 'ma-play-dot';
    dot.setAttribute('data-ma-toggle', '1');
    setPlayIcon(dot, isPlaying);
    if (readOnly) {
      dot.type = 'button';
      dot.setAttribute('aria-label', isPlaying ? '暂停音频' : '播放音频');
      dot.addEventListener('pointerdown', function (event) { event.stopPropagation(); });
      // The read-only Web host forwards clicks into an inert iframe without pointer events.
      dot.addEventListener('click', function (event) {
        event.stopPropagation();
        if (!dot.isConnected) return;
        if (loading && loading.nodes.some(function (item) { return item.id === node.id; })) {
          clearLoading();
          return;
        }
        toggleSoloPauseResume(findNode(node.id));
      });
    }
    const canvas = document.createElement('canvas');
    canvas.className = 'ma-wave-canvas';
    const playhead = document.createElement('div');
    playhead.className = 'ma-playhead';
    const timeEl = document.createElement('span');
    timeEl.className = 'ma-time';
    waveBox.append(dot, canvas, playhead, timeEl);

    if (uiState.retryNodeId === node.id) {
      const retry = document.createElement('span');
      retry.className = 'ma-retry-badge';
      retry.textContent = '点击重试播放';
      waveBox.append(retry);
    }

    // In-card waveform trim handles ONLY when trim edit mode is active
    // Align trim masks & handles strictly to the waveform drawing region [padL .. width - padR]
    if (uiState.editNodeId === node.id && uiState.editDraft && dur > 0) {
      const draft = uiState.editDraft;
      const padL = wavePads(node).left;
      const padR = wavePads(node).right;
      const maskL = document.createElement('div');
      maskL.className = 'ma-trim-mask ma-trim-mask-l';
      const maskR = document.createElement('div');
      maskR.className = 'ma-trim-mask ma-trim-mask-r';

      const handleL = document.createElement('div');
      handleL.className = 'ma-trim-handle ma-trim-handle-l';
      handleL.title = '拖动调整起点';

      const handleR = document.createElement('div');
      handleR.className = 'ma-trim-handle ma-trim-handle-r';
      handleR.title = '拖动调整终点';

      function layoutTrimOverlay() {
        const w = waveBox.clientWidth || Math.max(180, (node.width || 340) - 24);
        const usableW = Math.max(24, w - padL - padR);
        const xStart = padL + Math.max(0, Math.min(1, draft.trimStart / dur)) * usableW;
        const xEnd = padL + Math.max(0, Math.min(1, draft.trimEnd / dur)) * usableW;
        maskL.style.left = padL + 'px';
        maskL.style.width = Math.max(0, xStart - padL) + 'px';
        maskR.style.left = xEnd + 'px';
        maskR.style.right = '0';
        maskR.style.width = 'auto';
        handleL.style.left = Math.round(xStart - 7) + 'px';
        handleR.style.left = Math.round(xEnd - 7) + 'px';
      }
      queueMicrotask(layoutTrimOverlay);

      function bindTrimHandle(handleEl, side) {
        handleEl.addEventListener('pointerdown', function (e) {
          e.stopPropagation();
          e.preventDefault();
          if (handleEl.setPointerCapture) handleEl.setPointerCapture(e.pointerId);
          const minGap = Math.min(0.25, dur * 0.2);
          function updateAt(clientX) {
            const rect = waveBox.getBoundingClientRect();
            const unscaledW = waveBox.clientWidth || rect.width || Math.max(180, (node.width || 340) - 24);
            const scale = rect.width > 0 ? rect.width / unscaledW : 1;
            const localX = (clientX - rect.left) / scale;
            const usableW = Math.max(24, unscaledW - padL - padR);
            const ratio = Math.max(0, Math.min(1, (localX - padL) / usableW));
            const sec = Math.round(ratio * dur * 100) / 100;
            if (side === 'start') {
              draft.trimStart = Math.max(0, Math.min(draft.trimEnd - minGap, sec));
            } else {
              draft.trimEnd = Math.min(dur, Math.max(draft.trimStart + minGap, sec));
            }
            layoutTrimOverlay();
            timeEl.textContent = formatSec(draft.trimStart) + ' – ' + formatSec(draft.trimEnd);
            const rangeSpan = document.querySelector('.ma-trim-range');
            if (rangeSpan) rangeSpan.textContent = formatSec(draft.trimStart) + ' – ' + formatSec(draft.trimEnd) + ' (共 ' + formatSec(Math.max(0, draft.trimEnd - draft.trimStart)) + ')';
            drawWaveCanvas(node, canvas, session.currentTime || draft.trimStart);
          }
          const onMove = function (ev) { if (ev.pointerId === e.pointerId) updateAt(ev.clientX); };
          const onUp = function (ev) {
            if (ev.pointerId !== e.pointerId) return;
            handleEl.removeEventListener('pointermove', onMove);
            handleEl.removeEventListener('pointerup', onUp);
            handleEl.removeEventListener('pointercancel', onUp);
          };
          handleEl.addEventListener('pointermove', onMove);
          handleEl.addEventListener('pointerup', onUp);
          handleEl.addEventListener('pointercancel', onUp);
        });
      }
      bindTrimHandle(handleL, 'start');
      bindTrimHandle(handleR, 'end');
      waveBox.append(maskL, maskR, handleL, handleR);
    }

    content.append(waveBox);
    waveViews.set(node.id, { box: waveBox, canvas: canvas, playhead: playhead, timeEl: timeEl, card: card });

    queueMicrotask(function () {
      const liveEntry = session.entries.find(function (e) { return e.nodeId === node.id; });
      const livePlaying = session.playing && Boolean(liveEntry);
      const liveTime = liveEntry && Number.isFinite(liveEntry.audio.currentTime) ? liveEntry.audio.currentTime : 0;
      updateWaveView(node.id, liveTime, livePlaying);
    });

    const text = extractDialogueText(info);
    if (text && node.height >= 165) {
      const p = document.createElement('div');
      p.className = 'ma-text' + (uiState.expandedText[node.id] ? ' expanded' : '');
      if (!uiState.expandedText[node.id] && node.height >= 240) {
        p.style.webkitLineClamp = String(Math.max(3, Math.floor((node.height - 148) / 20)));
      }
      p.setAttribute('data-ma-expand', '1');
      p.textContent = text;
      p.title = '点击展开/收起全文';
      p.addEventListener('pointerdown', function (e) {
        e.stopPropagation();
        uiState.expandedText[node.id] = !uiState.expandedText[node.id];
        p.classList.toggle('expanded', Boolean(uiState.expandedText[node.id]));
      });
      content.append(p);
    }
  }

  function renderVoiceCard(card, node) {
    const content = card.querySelector('.canvas-card-content');
    if (!content) return;
    content.replaceChildren();
    const vi = node.voiceInfo || { name: node.title || '角色', source: 'sample', voiceUri: '' };
    const isPlaying = session.playing && session.entries.some(function (e) { return e.nodeId === node.id; });
    card.classList.toggle('ma-playing', Boolean(isPlaying));

    const hlActive = Boolean(uiState.highlightCharId || uiState.highlightVoiceId);
    const hlMatch = Boolean(
      (uiState.highlightVoiceId && uiState.highlightVoiceId === node.id) ||
      (uiState.highlightCharId && vi.characterId === uiState.highlightCharId)
    );
    card.classList.toggle('ma-char-hl', hlActive && hlMatch);
    card.classList.toggle('ma-char-dim', hlActive && !hlMatch);

    const row = document.createElement('div');
    row.className = 'ma-voice-row';

    const avatar = document.createElement('div');
    avatar.className = 'ma-v-avatar';
    const initial = String(vi.name || node.title || '角').trim().slice(0, 1);
    if (vi.avatarAssetPath) {
      const img = document.createElement('img');
      img.src = mediaUrl(vi.avatarAssetPath);
      img.alt = vi.name || node.title || '角色';
      img.draggable = false;
      img.onerror = function () { avatar.textContent = initial; };
      avatar.append(img);
    } else {
      avatar.textContent = initial;
    }

    const infoCol = document.createElement('div');
    infoCol.className = 'ma-v-info';
    const subParts = [];
    if (Array.isArray(vi.aliases) && vi.aliases.length) subParts.push(vi.aliases.join(' / '));
    if (vi.description) subParts.push(vi.description);
    if (subParts.length) {
      const sub = document.createElement('div');
      sub.className = 'ma-v-sub';
      sub.textContent = subParts.join(' · ');
      sub.title = sub.textContent;
      infoCol.append(sub);
    }

    if (node.assetPath) {
      const waveBox = document.createElement('div');
      waveBox.className = 'ma-wave ma-mini' + (nodeDuration(node) <= 0 ? ' ma-no-seek' : '');
      const dot = document.createElement('div');
      dot.className = 'ma-play-dot';
      dot.setAttribute('data-ma-toggle', '1');
      dot.textContent = isPlaying ? '❚❚' : '▶';
      const canvas = document.createElement('canvas');
      canvas.className = 'ma-wave-canvas';
      const playhead = document.createElement('div');
      playhead.className = 'ma-playhead';
      const timeEl = document.createElement('span');
      timeEl.className = 'ma-time';
      waveBox.append(dot, canvas, playhead, timeEl);
      infoCol.append(waveBox);
      waveViews.set(node.id, { box: waveBox, canvas: canvas, playhead: playhead, timeEl: timeEl, card: card });
      queueMicrotask(function () {
        const liveEntry = session.entries.find(function (e) { return e.nodeId === node.id; });
        const livePlaying = session.playing && Boolean(liveEntry);
        const liveTime = liveEntry && Number.isFinite(liveEntry.audio.currentTime) ? liveEntry.audio.currentTime : 0;
        updateWaveView(node.id, liveTime, livePlaying);
      });
    } else {
      const noSample = document.createElement('div');
      noSample.className = 'ma-v-nosample';
      noSample.textContent = uiState.busy[node.id] || '暂无试听样本';
      infoCol.append(noSample);
    }

    row.append(avatar, infoCol);
    content.append(row);
  }

  // Native #selection-menu & #selection-toolbar integration (runs BEFORE page.ts:3981 early return)
  function positionMultiOverlay(chosen, surface, isToolbar) {
    if (!board || !chosen.length || surface.hidden) return;
    const bRect = board.getBoundingClientRect();
    let minL = Infinity, minT = Infinity, maxR = -Infinity, maxB = -Infinity;
    chosen.forEach(function (n) {
      const el = world.querySelector('.card[data-id="' + n.id + '"]');
      if (!el) return;
      const r = el.getBoundingClientRect();
      minL = Math.min(minL, r.left - bRect.left);
      minT = Math.min(minT, r.top - bRect.top);
      maxR = Math.max(maxR, r.right - bRect.left);
      maxB = Math.max(maxB, r.bottom - bRect.top);
    });
    if (!Number.isFinite(minL)) return;
    const gap = 12;
    const rail = document.querySelector('.workspace-toolbar')?.getBoundingClientRect();
    const railRight = rail ? Math.max(0, rail.right - bRect.left) : 0;
    const w = surface.offsetWidth || 320;
    const h = surface.offsetHeight || 48;
    if (!isToolbar) {
      const top = Math.max(gap, minT - h - gap);
      const minLeft = railRight && top < (rail ? rail.bottom - bRect.top : 0) ? Math.max(gap, railRight + gap) : gap;
      const left = minL + (maxR - minL - w) / 2;
      surface.style.left = Math.max(minLeft, Math.min(left, bRect.width - w - gap)) + 'px';
      surface.style.top = top + 'px';
    } else {
      surface.style.width = Math.min(420, Math.max(260, bRect.width - railRight - gap * 2)) + 'px';
      const tw = surface.offsetWidth || 360;
      const th = surface.offsetHeight || 160;
      let left = minL + (maxR - minL - tw) / 2;
      let top = maxB + gap;
      if (top + th > bRect.height - gap) {
        if (maxR + gap + tw <= bRect.width - gap) { left = maxR + gap; top = minT; }
        else if (minL - gap - tw >= railRight + gap) { left = minL - gap - tw; top = minT; }
        else { top = Math.max(gap, minT - th - gap); }
      }
      surface.style.left = Math.max(railRight + gap, Math.min(left, bRect.width - tw - gap)) + 'px';
      surface.style.top = Math.max(gap, Math.min(top, bRect.height - th - gap)) + 'px';
    }
  }

  function appendMixActions(actions, playableAudioNodes, ownerIds) {
    const playBtn = document.createElement('button');
    playBtn.type = 'button';
    playBtn.textContent = '同步合播 (' + playableAudioNodes.length + '轨)';
    playBtn.onclick = function (e) { e.stopPropagation(); startMixPlay(playableAudioNodes, ownerIds); };

    const stopBtn = document.createElement('button');
    stopBtn.type = 'button';
    stopBtn.textContent = '停止';
    stopBtn.onclick = function (e) { e.stopPropagation(); stopPlayback(); };

    actions.append(playBtn, stopBtn);
    if (!local && !canWebExport()) return;
    const expBtn = document.createElement('button');
    expBtn.type = 'button';
    const doc = current();
    expBtn.textContent = local ? '批量导出 ' + playableAudioNodes.length + ' 条' : '另存剪辑版';
    if (!local) expBtn.title = '另存 WAV，保留原音频';
    expBtn.disabled = !local && webExports.has(doc.id);
    expBtn.onclick = function (e) {
      e.stopPropagation();
      if (local) void runExportNodes(playableAudioNodes, true);
      else if (current()?.id === doc.id) void exportAudioToProject(playableAudioNodes);
    };

    actions.append(expBtn);
  }

  function handleSelection(chosen, selectionMenu, selectionToolbar) {
    const doc = current();
    if (!doc || !chosen || !chosen.length) return false;

    // Single audio or voice card: keep #selection-menu hidden; show #selection-toolbar ONLY when trim editing
    if (chosen.length === 1 && (chosen[0].type === 'audio' || (local && chosen[0].type === 'voice'))) {
      const node = chosen[0];
      selectionMenu.hidden = true;
      const lineDraft = uiState.lineDraft;
      if (lineDraft && lineDraft.id === node.id) {
        const panel = document.createElement('div');
        panel.className = 'selection-panel';
        const line = document.createElement('div');
        line.contentEditable = 'plaintext-only';
        line.setAttribute('role', 'textbox');
        line.setAttribute('aria-label', '角色台词');
        line.textContent = lineDraft.text;
        line.oninput = function () { lineDraft.text = line.textContent; };
        const submit = document.createElement('button');
        submit.type = 'button';
        submit.textContent = '使用已定声音色生成（扣积分）';
        submit.onclick = function () { void submitVoiceLine(node, lineDraft); };
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.textContent = '取消';
        cancel.onclick = function () { uiState.lineDraft = null; render(); };
        panel.append(line, submit, cancel);
        selectionToolbar.append(panel);
        selectionToolbar.hidden = false;
        positionMultiOverlay([node], selectionToolbar, true);
      } else if (!local && !node.assetPath && editable(node) && ctx.slotPanel(node)) {
        const panel = ctx.slotPanel(node);
        Array.from(selectionToolbar.children).forEach(function (child) { if (child !== panel) child.remove(); });
        if (panel.parentNode !== selectionToolbar) selectionToolbar.append(panel);
        selectionToolbar.hidden = false;
        ctx.placeToolbar();
      } else if (!local && node.assetPath && editable(node)) {
        selectionToolbar.hidden = true;
        const actions = document.createElement('div');
        actions.className = 'selection-actions';
        function action(label, icon, run) {
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = label;
          button.onclick = function (event) { event.stopPropagation(); run(); };
          actions.append(ctx.icon(button, icon));
        }
        if (nodeDuration(node) > 0) action('裁切与调音', 'audioTrim', function () { beginTrimEdit(node); });
        if (ctx.canSeparate(node)) action('分离音轨', 'audioSplit', function () { ctx.separate(node); });
        if (actions.childElementCount) {
          selectionMenu.append(actions);
          selectionMenu.hidden = false;
          positionMultiOverlay([node], selectionMenu, false);
        }
      } else if (local && node.type === 'audio' && uiState.editNodeId === node.id && uiState.editDraft) {
        selectionToolbar.hidden = false;
        renderTrimToolbar(node, selectionToolbar);
        positionMultiOverlay([node], selectionToolbar, true);
      } else {
        selectionToolbar.hidden = true;
      }
      return true;
    }

    // Single section containing 2+ playable audio cards
    if (chosen.length === 1 && chosen[0].type === 'section') {
      const sec = chosen[0];
      const audioMembers = doc.nodes.filter(function (n) {
        return n.sectionId === sec.id && n.type === 'audio' && n.assetPath;
      });
      const stemMembers = audioMembers.filter(function (n) {
        return n.audioInfo && n.audioInfo.category === 'stem';
      });
      const mixMembers = stemMembers.length >= 2 ? stemMembers : audioMembers;
      if (mixMembers.length >= 2) {
        const hasOtherResources = doc.nodes.some(function (n) {
          return n.sectionId === sec.id && n.type !== 'audio' && n.type !== 'voice' && n.assetPath;
        });
        if (!hasOtherResources) {
          selectionToolbar.hidden = true;
          selectionMenu.hidden = false;
          const actions = document.createElement('div');
          actions.className = 'selection-actions';
          appendMixActions(actions, mixMembers, [sec.id]);
          selectionMenu.append(actions);
          positionMultiOverlay([sec], selectionMenu, false);
          return true;
        }
        // Mixed section: let native resource buttons render first, then append audio mix buttons
        queueMicrotask(function () {
          let actions = selectionMenu.querySelector('.selection-actions');
          if (!actions) {
            selectionMenu.hidden = false;
            actions = document.createElement('div');
            actions.className = 'selection-actions';
            selectionMenu.append(actions);
          }
          appendMixActions(actions, mixMembers, [sec.id]);
          positionMultiOverlay([sec], selectionMenu, false);
        });
        return false;
      }
    }

    // Multi-select: 2+ playable audio cards only
    const audioPicked = chosen.filter(function (n) { return n.type === 'audio' && n.assetPath; });
    if (chosen.length >= 2 && audioPicked.length === chosen.length) {
      selectionToolbar.hidden = true;
      selectionMenu.hidden = false;
      const actions = document.createElement('div');
      actions.className = 'selection-actions';
      appendMixActions(actions, audioPicked);
      selectionMenu.append(actions);
      positionMultiOverlay(chosen, selectionMenu, false);
      return true;
    }

    // Multi-select: exactly 1 playable video + 1 playable audio
    if (local && chosen.length === 2) {
      const vid = chosen.find(function (n) { return n.type === 'video-source' && n.assetPath; });
      const aud = chosen.find(function (n) { return n.type === 'audio' && n.assetPath; });
      if (vid && aud) {
        selectionToolbar.hidden = true;
        selectionMenu.hidden = false;
        const actions = document.createElement('div');
        actions.className = 'selection-actions';

        const syncBtn = document.createElement('button');
        syncBtn.type = 'button';
        syncBtn.textContent = '音画同播';
        syncBtn.onclick = function (e) { e.stopPropagation(); startSyncPlay(vid, aud); };

        const stopBtn = document.createElement('button');
        stopBtn.type = 'button';
        stopBtn.textContent = '停止';
        stopBtn.onclick = function (e) { e.stopPropagation(); stopPlayback(); };

        const existingEdge = doc.edges.find(function (ed) {
          return ((ed.from === vid.id && ed.to === aud.id) || (ed.from === aud.id && ed.to === vid.id)) && ed.kind === 'audio-sync';
        });
        const bindBtn = document.createElement('button');
        bindBtn.type = 'button';
        bindBtn.textContent = existingEdge ? '解除同步绑定' : '绑定音画同步';
        bindBtn.onclick = function (e) {
          e.stopPropagation();
          remember();
          if (existingEdge) {
            doc.edges = doc.edges.filter(function (ed) { return ed.id !== existingEdge.id; });
          } else {
            doc.edges.push({ id: crypto.randomUUID(), from: vid.id, to: aud.id, kind: 'audio-sync' });
          }
          markDirty({ immediate: true });
          render();
        };

        actions.append(syncBtn, stopBtn, bindBtn);
        selectionMenu.append(actions);
        positionMultiOverlay(chosen, selectionMenu, false);
        return true;
      }
    }

    return false;
  }

  // Native #canvas-context-menu (⋯) integration with measured viewport clamping
  function contextMenu(menu, card, selSet) {
    if (!menu) return;
    menu.querySelectorAll('.ma-ctx-item, .ma-ctx-sep').forEach(function (el) { el.remove(); });
    const doc = current();
    if (!doc || !card || !card.dataset || !card.dataset.id) return;
    if (selSet && selSet.size !== 1) return;
    const node = findNode(card.dataset.id);
    if (!node || (node.type !== 'audio' && (!local || node.type !== 'voice'))) return;

    const firstNative = menu.querySelector('[data-menu-scope="card"]');
    function addItem(label, onClick, twoStepLabel) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ma-ctx-item';
      btn.textContent = label;
      let armed = false;
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        if (twoStepLabel && !armed) {
          armed = true;
          btn.textContent = twoStepLabel;
          btn.classList.add('ma-ctx-confirm');
          return;
        }
        if (ctx.hideContextMenu) ctx.hideContextMenu();
        const latestDoc = current();
        if (!latestDoc || latestDoc.id !== doc.id) return;
        const latestNode = findNode(node.id);
        if (!latestNode) return;
        onClick(latestNode);
      });
      if (firstNative) menu.insertBefore(btn, firstNative);
      else menu.append(btn);
      return btn;
    }
    function addSep() {
      const sep = document.createElement('div');
      sep.className = 'ma-ctx-sep';
      if (firstNative) menu.insertBefore(sep, firstNative);
      else menu.append(sep);
    }

    let addedCount = 0;

    if (node.type === 'audio') {
      const info = node.audioInfo || { category: 'sfx', duration: 0 };
      const busy = Boolean(uiState.busy[node.id]);
      if (local && !busy && linkedRegisteredVoice(node)) {
        addItem('编辑台词并续配', function (live) {
          const voice = linkedRegisteredVoice(live);
          if (!voice) return;
          uiState.lineDraft = { id: live.id, voiceId: voice.id, text: live.audioInfo.prompt || '' };
          ctx.select([live.id]);
          render();
        });
        addedCount++;
      }

      if (node.assetPath && !busy) {
        const dur = nodeDuration(node);
        if (dur > 0 && editable(node)) {
          if (uiState.editNodeId === node.id) {
            addItem('完成裁切与调音', function () { commitTrimEdit(true); });
          } else {
            addItem('裁切与调音', function (live) { beginTrimEdit(live); });
          }
          addedCount++;
        }

        if (!local && ctx.canSeparate(node)) { addItem('分离音轨', ctx.separate); addedCount++; }
        if (canWebExport() && !webExports.has(doc.id)) {
          addItem('另存剪辑版', function (live) { void exportAudioToProject([live]); }).title = '另存 WAV，保留原音频';
          addedCount++;
        }

        // TODO(web): expose AI actions when the host supplies the corresponding capabilities.
        if (local) {
          const range = effectiveRangeFor(node);
          if (range.seg) {
            addItem('导出当前分段 (-16 LUFS)', function (live) { void runExportNodes([live], true, range.seg); });
            addItem('截为新音频卡', function (live) { void runClipSegmentToNewCard(live, range.seg); });
            addedCount += 2;
          }

          addItem('导出到游戏 (-16 LUFS)', function (live) { void runExportNodes([live], true); });
          addedCount++;

          const alreadyStem = info.category === 'stem';
          const alreadySeparated = doc.nodes.some(function (n) { return n.type === 'audio' && n.audioInfo && n.audioInfo.sourceAudioId === node.id && n.audioInfo.category === 'stem'; });
          if (!alreadyStem && !alreadySeparated) {
            addItem(
              '分离音轨 (AI)',
              function (live) { void runSeparateStems(live.id, false); },
              '确认分离音轨（按输出轨扣积分）'
            );
            addedCount++;
          }

          const auditionVoice = auditionVoiceNodeFor(node);
          if (auditionVoice) {
            const vName = (auditionVoice.voiceInfo && auditionVoice.voiceInfo.name) || auditionVoice.title || '该角色';
            addItem(
              '设为「' + vName + '」音色',
              function (live) {
                const latestVoice = auditionVoiceNodeFor(live);
                if (latestVoice) void runBindCandidateAsVoice(live, latestVoice);
              },
              '确认上传并占槽定声「' + vName + '」'
            );
            addedCount++;
          }

          const linkedVid = linkedVideoForAudio(node);
          if (linkedVid) {
            addItem('音画同播', function (live) {
              const latestVid = linkedVideoForAudio(live);
              if (latestVid) startSyncPlay(latestVid, live, [live.id]);
            });
            addedCount++;
          }
        }
      }

      if (local && !busy) {
        addItem(
          info.pendingOperation === 'separate' ? '核对分轨任务' : '核对 / 取回音频结果',
          function (live) {
            if (live.audioInfo && live.audioInfo.pendingOperation === 'separate') {
              void runSeparateStems(live.id, true);
            } else {
              void runCheckOrApplyGenerate(live.id);
            }
          }
        );
        addedCount++;
      }
    }

    if (node.type === 'voice') {
      const vi = node.voiceInfo || { name: node.title || '角色', source: 'sample', voiceUri: '' };
      const matchingLines = doc.nodes.filter(function (n) {
        if (n.type !== 'audio' || !n.audioInfo) return false;
        const cid = vi.characterId;
        return Boolean(
          (cid && (n.audioInfo.characterId === cid || (n.audioInfo.generatedSnapshot && n.audioInfo.generatedSnapshot.characterId === cid))) ||
          n.audioInfo.auditionForVoiceId === node.id
        );
      });
      if (matchingLines.length) {
        const isHighlighted = (vi.characterId && uiState.highlightCharId === vi.characterId) || uiState.highlightVoiceId === node.id;
        addItem(
          isHighlighted ? '取消角色台词高亮' : '高亮该角色台词 (' + matchingLines.length + ')',
          function () {
            if (isHighlighted) {
              uiState.highlightCharId = '';
              uiState.highlightVoiceId = '';
            } else {
              uiState.highlightCharId = vi.characterId || '';
              uiState.highlightVoiceId = node.id;
            }
            render();
          }
        );
        addedCount++;
      }

      if (node.assetPath) {
        const sourceCard = doc.nodes.find(function (n) { return n.type === 'audio' && n.assetPath === node.assetPath; });
        if (sourceCard) {
          addItem('定位参考音来源', function () {
            if (ctx.select) ctx.select([sourceCard.id]);
            render();
          });
          addedCount++;
        }
      }

      // Protect voice root cards from accidental duplicate cloning
      menu.querySelectorAll('[data-canvas-action="duplicate"]').forEach(function (item) { item.hidden = true; });
    }

    if (addedCount > 0) addSep();
  }

  function clampContextMenu(menu, position) {
    if (!menu || menu.hidden) return;
    const pad = 12;
    const w = menu.offsetWidth || 200;
    const h = menu.offsetHeight || 220;
    const left = Math.max(pad, Math.min(position.clientX, window.innerWidth - w - pad));
    const top = Math.max(pad, Math.min(position.clientY, window.innerHeight - h - pad));
    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
  }

  // Controlled page actions (AI CLI -> page -> atomic save, NEVER auto-plays)
  function placeRightOf(anchorNode, index, width, height) {
    if (!anchorNode) {
      const p = nextPlacement('audio') || { x: 120, y: 120 };
      return { x: p.x, y: p.y + index * (height + 24) };
    }
    return {
      x: anchorNode.x + anchorNode.width + 64,
      y: anchorNode.y + index * (height + 24),
    };
  }

  async function audioCommand(action, input) {
    const doc = current();
    if (!doc) throw new Error('当前没有打开画布');
    const rev = doc.revision;

    if (action === 'audio-create-audition-set') {
      const name = typeof input.name === 'string' ? input.name.trim() : '';
      const sampleText = typeof input.sampleText === 'string' ? input.sampleText.trim() : '';
      const candidates = Array.isArray(input.candidates) ? input.candidates : [];
      if (!name || !sampleText || !candidates.length || candidates.length > 3) {
        throw new Error('请提供角色名、统一试音台词和 1–3 组试音描述');
      }
      if (doc.nodes.length + 1 + candidates.length > 400) throw new Error('当前画布卡片数量已达上限');
      const aliases = Array.isArray(input.aliases)
        ? input.aliases.filter(function (a) { return typeof a === 'string' && a.trim(); }).map(function (a) { return a.trim(); })
        : [];
      const basePos = nextPlacement('voice') || { x: 100, y: 120 };
      const voiceId = crypto.randomUUID();
      const voiceNode = {
        id: voiceId,
        type: 'voice',
        x: basePos.x,
        y: basePos.y,
        width: 340,
        height: 148,
        title: name,
        voiceInfo: {
          name: name,
          aliases: aliases,
          source: 'sample',
          voiceUri: '',
          description: typeof input.description === 'string' ? input.description.trim() : undefined,
          sampleText: sampleText,
          avatarAssetPath: typeof input.avatarAssetPath === 'string' && input.avatarAssetPath.trim() ? input.avatarAssetPath.trim() : undefined,
        },
      };
      remember();
      doc.nodes.push(voiceNode);
      const slots = ['A', 'B', 'C'];
      const candidateIds = [];
      candidates.forEach(function (cand, idx) {
        const slot = slots[idx] || String(idx + 1);
        const cid = crypto.randomUUID();
        candidateIds.push(cid);
        const pos = placeRightOf(voiceNode, idx, 360, 178);
        doc.nodes.push({
          id: cid,
          type: 'audio',
          x: pos.x,
          y: pos.y,
          width: 360,
          height: 178,
          title: name + ' · 试音 ' + slot,
          audioInfo: {
            category: 'voice',
            mode: 'voice',
            duration: 0,
            prompt: sampleText,
            auditionForVoiceId: voiceId,
            auditionState: 'candidate',
            auditionSlot: slot,
            auditionDescription: cand && typeof cand.description === 'string' ? cand.description.trim() : undefined,
          },
        });
        doc.edges.push({
          id: crypto.randomUUID(),
          from: voiceId,
          to: cid,
          kind: 'voice-ref',
        });
      });
      markDirty({ immediate: true });
      render();
      return { voiceNodeId: voiceId, candidateIds: candidateIds };
    }

    if (action === 'audio-create-draft') {
      const prompt = typeof input.prompt === 'string' ? input.prompt.trim() : '';
      if (!prompt || prompt.length > 8000) throw new Error('请提供有效台词或音效描述');
      if (input.sceneTag !== undefined && (typeof input.sceneTag !== 'string' || input.sceneTag.length > 64)) {
        throw new Error('场景标签长度不能超过 64 字符');
      }
      if (doc.nodes.length >= 400) throw new Error('当前画布卡片数量已达上限');

      if (typeof input.characterId === 'string' && input.characterId.trim()) {
        const data = await store.audioAction(doc.id, 'characters');
        const person = (data.characters || []).find(function (item) { return item.id === input.characterId; });
        if (!person || person.voiceRevision !== input.voiceRevision || current() !== doc || doc.revision !== rev) {
          throw new Error('请刷新画布并核对角色音色版本');
        }
        const voiceAnchor = doc.nodes.find(function (n) {
          return n.type === 'voice' && n.voiceInfo && n.voiceInfo.characterId === person.id;
        });
        const existingLines = voiceAnchor
          ? doc.nodes.filter(function (n) { return n.type === 'audio' && n.audioInfo && n.audioInfo.characterId === person.id; }).length
          : 0;
        const pos = voiceAnchor ? placeRightOf(voiceAnchor, existingLines, 360, 186) : (nextPlacement('audio') || { x: 120, y: 120 });
        const nodeId = crypto.randomUUID();
        const sceneTag = typeof input.sceneTag === 'string' ? input.sceneTag.trim() : '';
        remember();
        doc.nodes.push({
          id: nodeId,
          type: 'audio',
          x: pos.x,
          y: pos.y,
          width: 360,
          height: 186,
          title: typeof input.title === 'string' && input.title.trim() ? input.title.trim() : (person.name + ' · ' + (sceneTag || '台词')),
          audioInfo: {
            category: 'voice',
            mode: 'voice',
            duration: 0,
            characterId: person.id,
            characterName: person.name,
            voiceRevision: person.voiceRevision,
            prompt: prompt,
            sceneTag: sceneTag,
          },
        });
        markDirty({ immediate: true });
        render();
        return { nodeId: nodeId };
      }

      // Non-voice / video-synced / SFX / BGM draft
      const mode = typeof input.mode === 'string' ? input.mode : 'timeline';
      const allowedModes = ['timeline', 'ti2a', 'tav2a', 'dubbing', 'voice'];
      if (allowedModes.indexOf(mode) < 0) throw new Error('不支持的音频模式：' + mode);
      let sourceNode = null;
      if (typeof input.sourceId === 'string' && input.sourceId.trim()) {
        sourceNode = findNode(input.sourceId.trim());
        if (!sourceNode) throw new Error('未在当前画布找到关联源卡片');
      }
      const pos = sourceNode
        ? { x: sourceNode.x, y: sourceNode.y + sourceNode.height + 32 }
        : (nextPlacement('audio') || { x: 120, y: 120 });
      const nodeId = crypto.randomUUID();
      const cat = typeof input.category === 'string' ? input.category : (mode === 'ti2a' ? 'sfx' : mode === 'tav2a' || mode === 'dubbing' ? 'scene' : 'sfx');
      remember();
      doc.nodes.push({
        id: nodeId,
        type: 'audio',
        x: pos.x,
        y: pos.y,
        width: 360,
        height: 186,
        title: typeof input.title === 'string' && input.title.trim() ? input.title.trim() : '音频',
        audioInfo: {
          category: cat,
          mode: mode,
          duration: 0,
          prompt: prompt,
          sceneTag: typeof input.sceneTag === 'string' ? input.sceneTag.trim() : '',
          targetLanguage: mode === 'dubbing' && typeof input.targetLanguage === 'string' ? input.targetLanguage : undefined,
        },
      });
      if (sourceNode) {
        doc.edges.push({
          id: crypto.randomUUID(),
          from: sourceNode.id,
          to: nodeId,
          kind: mode === 'dubbing' ? 'audio-source' : 'audio-sync',
        });
      }
      markDirty({ immediate: true });
      render();
      return { nodeId: nodeId };
    }

    if (action === 'audio-apply-result') {
      const card = findNode(input.nodeId);
      const op = input.operation === 'separate' ? 'separate' : 'generate';
      if (!card || !input.receiptId || uiState.busy[card.id]) {
        throw new Error('请提供可用的音频卡和回执编号');
      }
      if (op === 'separate') {
        const statusRes = await store.audioAction(doc.id, 'request-status', { nodeId: card.id, operation: 'separate' });
        const record = statusRes && statusRes.record;
        if (!record || record.id !== input.receiptId || record.status !== 'ready' || !record.result) {
          throw new Error('分轨回执未就绪或编号不匹配');
        }
        const applied = applySeparateResultToDoc(current(), findNode(card.id), record.result);
        render();
        return { nodeId: card.id, groupId: applied.groupId, stemIds: applied.stemIds };
      }
      await runCheckOrApplyGenerate(card.id, input.receiptId);
      return { nodeId: card.id };
    }

    throw new Error('不支持的音频命令：' + action);
  }

  function beforeRender(doc) {
    waveViews.clear();
    if (!local) keepLoading();
    if (!doc) return;
    if (uiState.canvasId !== doc.id) {
      stopPlayback();
      uiState.editNodeId = '';
      uiState.editDraft = null;
      uiState.highlightCharId = '';
      uiState.highlightVoiceId = '';
      uiState.canvasId = doc.id;
    }
    const sel = ctx.getSelected ? ctx.getSelected() : new Set();

    if (uiState.lineDraft && (sel.size !== 1 || !sel.has(uiState.lineDraft.id))) uiState.lineDraft = null;

    // Commit trim edit if user selected away from the edited card
    if (uiState.editNodeId && !(sel.size === 1 && sel.has(uiState.editNodeId))) {
      commitTrimEdit(false);
    }

    // Stop solo playback whenever selection leaves the playing card
    if (!readOnly && session.mode === 'solo' && !(sel.size === 1 && sel.has(session.nodeId))) {
      stopPlayback();
    } else if (session.mode === 'mix' || session.mode === 'sync') {
      const owners = session.ownerSelectionIds || [];
      const sameOwnerSelection =
        owners.length > 0 &&
        sel.size === owners.length &&
        owners.every(function (id) { return sel.has(id); });
      if (!sameOwnerSelection) {
        stopPlayback();
      } else {
        const liveIds = new Set(doc.nodes.map(function (n) { return n.id; }));
        if (session.participantIds.some(function (id) { return !liveIds.has(id); })) {
          stopPlayback();
        }
      }
    } else if (session.mode !== 'idle') {
      const liveIds = new Set(doc.nodes.map(function (n) { return n.id; }));
      if (session.participantIds.some(function (id) { return !liveIds.has(id); })) {
        stopPlayback();
      }
    }
  }

  return {
    audioCommand: local ? audioCommand : undefined,
    isBusy: function (nodeId) { return Boolean(uiState.busy[nodeId]); },
    renderCard: function (card, node) {
      if (node.type === 'audio') renderAudioCard(card, node);
      else if (local && node.type === 'voice') renderVoiceCard(card, node);
    },
    handleSelection: handleSelection,
    contextMenu: contextMenu,
    clampContextMenu: clampContextMenu,
    beforeRender: beforeRender,
    stopAll: function () { if (trimDialog) cancelTrimEdit(); clearPendingPointer(); stopPlayback(); },
  };
}
`;

export function applyAudioPagePatch(source: string): string {
  let page = source;

  // 1. Inject isolated minimal audio CSS (zero top-bar buttons, zero hidden file inputs)
  page = replaceOnceAudio(page, '</head>', AUDIO_STYLES + '\n</head>');

  // 2. Inject controller right before wireUi (shared feature gate)
  page = replaceOnceAudio(
    page,
    '  wireUi = createCanvasWireUi({',
    AUDIO_CONTROLLER_SOURCE +
      "\n  const canvasAudioUi = canvasFeatureEnabled(host, 'audio') ? createCanvasAudioUi({\n" +
      '    save: flush,\n' +
      '    web: (host.platform ?? store.platform) === "web",\n' +
      '    readOnly: host.readOnly,\n' +
      '    editBlocked: function () { return canvasDropBlocked(); },\n' +
      '    store: store,\n' +
      '    importFiles: importCanvasFiles,\n' +
      '    current: function () { return documentState; },\n' +
      '    remember: remember,\n' +
      '    markDirty: markDirty,\n' +
      '    render: render,\n' +
      '    setError: setError,\n' +
      '    log: function (message, level, canvasId) { canvasLogs.add(message, level, canvasId); },\n' +
      '    select: function (ids) { selected.clear(); ids.forEach(function (id) { selected.add(id); }); },\n' +
      '    getSelected: function () { return selected; },\n' +
      '    getDrag: function () { return drag; },\n' +
      '    isHandMode: function () { return handMode(); },\n' +
      '    isSpace: function () { return space; },\n' +
      '    hideContextMenu: function () { if (typeof hideContextMenu === "function") hideContextMenu(); },\n' +
      '    contextMenuEl: function () { return typeof contextMenu !== "undefined" ? contextMenu : document.getElementById("canvas-context-menu"); },\n' +
      '    board: board,\n' +
      '    icon: canvasWebIconAction,\n' +
      '    canSeparate: function (node) { return audioJobsUi && audioJobsUi.canSeparate(node); },\n' +
      '    separate: function (node) { if (audioJobsUi) audioJobsUi.separate(node); },\n' +
      '    slotPanel: function (node) { return audioJobsUi ? audioJobsUi.slotPanel(node) : null; },\n' +
      '    slotState: function (node) { return audioJobsUi ? audioJobsUi.slotState(node) : undefined; },\n' +
      '    placeToolbar: positionSelectionToolbar,\n' +
      '    world: world,\n' +
      '    nextPlacement: nextPlacement,\n' +
      '  }) : null;\n' +
      '  const audioJobsUi = canvasAudioUi && (host.platform ?? store.platform) === "web" && !host.readOnly && store.audioJobs && store.audioAction ? createCanvasAudioJobsUi({\n' +
      '    message: setError, world: world, jobs: store.audioJobs, current: function () { return documentState; },\n' +
      '    ready: function () { syncWebAudioHistory(); syncWebNewAudioCard(); if (!documentState) return; render(); if (!contextMenu.hidden) { const card = selected.size === 1 ? world.querySelector(".card.selected[data-id]") : null; if (card) canvasAudioUi.contextMenu(contextMenu, card, selected); updateWebAudioMenu(card); audioJobsUi.contextMenu(contextMenu, card, selected); } },\n' +
      '    blocked: function () { return Boolean(canvasDropBlocked()); }, visible: canvasPollVisible, audioPath: canReferenceProjectAudio,\n' +
      '    probe: function (id, path, signal) { return store.audioAction(id, "probe", { assetPath: path }, signal); },\n' +
      '    fingerprint: fnv1a128, save: flush, remember: remember, changed: function () { markDirty({ immediate: true }); }, edited: markDirty, imageUrl: async function (path) { if (!store.mediaUrl(path) && store.prepareMedia) await store.prepareMedia(path, false, 15000); return store.mediaUrl(path); },\n' +
      '    render: render, select: function (ids) { selected.clear(); ids.forEach(function (id) { selected.add(id); }); },\n' +
      '    importImage: async function (id, file) { return (await store.importImage(id, await file.arrayBuffer(), file.type)).relativePath; }, pickProjectImages: host.pickReferenceImages || host.pickProjectImages ? function () { return host.pickReferenceImages ? host.pickReferenceImages() : host.pickProjectImages(); } : undefined,\n' +
      '    uploading: function (id) { return canvasUploadingCards.has(id); }, panning: function () { return space || handMode(); },\n' +
      '    hideMenu: function () { hideContextMenu(); }, selected: function () { return selected; }, placement: function () { return nextPlacement("audio"); },\n' +
      '  }) : null;\n' +
      '  if (audioJobsUi) window.addEventListener("pagehide", audioJobsUi.close);\n' +
      '  wireUi = createCanvasWireUi({'
  );

  // 3. Selection/canvas lifecycle sync before render rebuilds #world
  page = replaceOnceAudio(
    page,
    '    animationCards.beginRender(documentState.nodes);',
    '    if (typeof canvasAudioUi !== "undefined" && canvasAudioUi) canvasAudioUi.beforeRender(documentState);\n    animationCards.beginRender(documentState.nodes);'
  );

  // 4. Protect busy audio slots from overwrite on drop
  page = replaceOnceAudio(
    page,
    '  function canvasFillableSlot(node) {',
    '  function canvasFillableSlot(node) {\n    if (node?.type === "audio" && typeof canvasAudioUi !== "undefined" && canvasAudioUi?.isBusy(node.id)) return null;\n    if (node?.type === "audio" && audioJobsUi && audioJobsUi.isBusy(node.id)) return null;'
  );

  // 5. Render audio & voice cards inside native .canvas-card-content
  page = replaceOnceAudio(
    page,
    'if (node.type === "mark") renderCanvasMark(card, node); else decorateCanvasCard(card, node, title, showContextMenu);',
    'if (node.type === "mark") renderCanvasMark(card, node); else decorateCanvasCard(card, node, title, showContextMenu);\n' +
      '      if (typeof canvasAudioUi !== "undefined" && canvasAudioUi && (node.type === "audio" || node.type === "voice")) { canvasAudioUi.renderCard(card, node); }'
  );

  // 6. Intercept selection menu/toolbar BEFORE page.ts:3981 early return
  page = replaceOnceAudio(
    page,
    '      const chosen = documentState.nodes.filter(function (item) { return selected.has(item.id); });',
    '      const chosen = documentState.nodes.filter(function (item) { return selected.has(item.id); });\n' +
      '      if (typeof canvasAudioUi !== "undefined" && canvasAudioUi && canvasAudioUi.handleSelection(chosen, selectionMenu, selectionToolbar)) return;'
  );

  // 7. Hook native #canvas-context-menu (⋯ & right-click) + measured viewport clamping
  page = replaceOnceAudio(
    page,
    '    if (modelUi) modelUi.contextMenu(contextMenu, card && selected.size === 1 ? card : null);',
    '    if (modelUi) modelUi.contextMenu(contextMenu, card && selected.size === 1 ? card : null);\n' +
      '    if (typeof canvasAudioUi !== "undefined" && canvasAudioUi) canvasAudioUi.contextMenu(contextMenu, card, selected);\n    if (audioJobsUi) audioJobsUi.contextMenu(contextMenu, card, selected);'
  );
  page = replaceOnceAudio(
    page,
    "    contextMenu.style.top = Math.min(position.clientY, window.innerHeight - 300) + 'px';",
    "    contextMenu.style.top = Math.min(position.clientY, window.innerHeight - 300) + 'px';\n" +
      '    if (typeof canvasAudioUi !== "undefined" && canvasAudioUi) canvasAudioUi.clampContextMenu(contextMenu, position);'
  );

  page = replaceOnceAudio(
    page,
    '    renderSelectionToolbar();\n    wires.setAttribute',
    '    renderSelectionToolbar();\n    if (audioJobsUi) audioJobsUi.renderPlaceholders();\n    wires.setAttribute'
  );

  // 8. Wire controlled automation audioCommand
  page = replaceOnceAudio(
    page,
    '    beginDocumentCommand: beginDocumentCommand,',
    '    audioCommand: function (action, input) { if (typeof canvasAudioUi === "undefined" || !canvasAudioUi?.audioCommand) throw new Error("音频未启用"); return canvasAudioUi.audioCommand(action, input); },\n' +
      '    beginDocumentCommand: beginDocumentCommand,'
  );

  page = replaceOnceAudio(
    page,
    'canvasPanelHidden = hidden; animationCards.setPaused(hidden);',
    'canvasPanelHidden = hidden; if (hidden && canvasAudioUi) canvasAudioUi.stopAll(); if (hidden && audioJobsUi) audioJobsUi.close(); animationCards.setPaused(hidden);'
  );
  page = replaceOnceAudio(
    page,
    'async function openDocument(id) { canvasOpening++;',
    'async function openDocument(id) { if (canvasAudioUi) canvasAudioUi.stopAll(); if (audioJobsUi) audioJobsUi.close(); canvasOpening++;'
  );
  return page;
}
