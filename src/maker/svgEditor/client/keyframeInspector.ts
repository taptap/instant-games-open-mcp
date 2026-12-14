import { isDegenerateBezierSegment } from '../trackSampler.js';
import type { SvgArtboardNode } from '../model.js';
import type { SvgTimelineTrack, TrackEase, TransformPoseValue } from '../tracksContract.js';
import {
  clampCubicBezier,
  EASE_OPTIONS,
  easeToCubicBezier,
  easeToSelectValue,
  evaluateEaseProgress,
  formatEaseShort,
  isSteppedProperty,
  normalizePoseValue,
  restValueForTrack,
  selectValueToTrackEase,
  TRACK_PROP_META,
  type KeySelectionItem,
} from './timelineDockUtils.js';
import { timelineFrame } from './timelinePlayer.js';

export interface KeyframeInspectorCallbacks {
  onSelectKey: (trackId: string, keyIndex: number) => void;
  onUpdateTime: (trackId: string, keyIndex: number, nextMs: number) => void;
  onUpdateValue: (
    trackId: string,
    keyIndex: number,
    nextValue: unknown,
    previewOnly?: boolean
  ) => void;
  onCancelPreview?: () => void;
  onUpdateEase: (trackId: string, keyIndex: number, nextEase: TrackEase) => void;
  onDuplicateKey: (trackId: string, keyIndex: number) => void;
  onDeleteSelected: () => void;
  onReverseSelected: () => void;
  onShiftSelected: (deltaMs: number) => void;
  onCopySelected: () => void;
  onAlignToPlayhead: (trackId: string, keyIndex: number) => void;
  onOpenAiTodo: (anchorEl: HTMLElement) => void;
  onClose: () => void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function makeScrubNumericField(opts: {
  label: string;
  value: number;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  scrubScale?: number;
  disabled?: boolean;
  onPreview?: (val: number) => void;
  onCancelPreview?: () => void;
  onCommit: (val: number) => void;
}): { root: HTMLElement; input: HTMLInputElement } {
  const wrap = document.createElement('div');
  wrap.className = 'tdock-param-field';

  const lbl = document.createElement('span');
  lbl.className = 'tdock-param-label tdock-scrub-label';
  lbl.textContent = opts.label;
  lbl.title = `左右拖动调节「${opts.label}」`;

  const inputWrap = document.createElement('div');
  inputWrap.className = 'tdock-param-input-wrap';

  const input = document.createElement('input');
  input.type = 'number';
  input.className = 'tdock-param-input';
  if (opts.min !== undefined) input.min = String(opts.min);
  if (opts.max !== undefined) input.max = String(opts.max);
  input.step = String(opts.step ?? 1);
  input.value = String(Math.round(opts.value * 100) / 100);
  input.disabled = Boolean(opts.disabled);

  const clampVal = (v: number) => {
    let out = Number.isFinite(v) ? v : opts.value;
    if (opts.min !== undefined) out = Math.max(opts.min, out);
    if (opts.max !== undefined) out = Math.min(opts.max, out);
    return Math.round(out * 100) / 100;
  };

  input.addEventListener('change', () => {
    const next = clampVal(Number(input.value));
    input.value = String(next);
    opts.onCommit(next);
  });

  if (!opts.disabled) {
    let scrubbing = false;
    let activePointerId: number | null = null;
    let startX = 0;
    let startVal = opts.value;
    let lastVal = opts.value;
    lbl.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0 || scrubbing) return;
      ev.preventDefault();
      scrubbing = true;
      activePointerId = ev.pointerId;
      startX = ev.clientX;
      startVal = Number(input.value) || 0;
      lastVal = startVal;
      lbl.dataset.scrubbing = 'true';
      try {
        lbl.setPointerCapture(ev.pointerId);
      } catch {
        /* ignore */
      }
    });
    lbl.addEventListener('pointermove', (ev) => {
      if (!scrubbing || ev.pointerId !== activePointerId) return;
      const dx = ev.clientX - startX;
      const scale = (opts.scrubScale ?? opts.step ?? 1) * (ev.shiftKey ? 0.2 : 1);
      const next = clampVal(startVal + dx * scale);
      if (next !== lastVal) {
        lastVal = next;
        input.value = String(next);
        opts.onPreview?.(next);
      }
    });
    lbl.addEventListener('pointerup', (ev) => {
      if (!scrubbing || ev.pointerId !== activePointerId) return;
      scrubbing = false;
      activePointerId = null;
      delete lbl.dataset.scrubbing;
      if (lastVal !== startVal) opts.onCommit(lastVal);
    });
    const cancelScrub = (ev: PointerEvent) => {
      if (!scrubbing || ev.pointerId !== activePointerId) return;
      scrubbing = false;
      activePointerId = null;
      delete lbl.dataset.scrubbing;
      input.value = String(startVal);
      if (lastVal !== startVal) opts.onCancelPreview?.();
    };
    lbl.addEventListener('pointercancel', cancelScrub);
    lbl.addEventListener('lostpointercapture', cancelScrub);
  }

  inputWrap.append(input);
  if (opts.unit) {
    const unit = document.createElement('span');
    unit.className = 'tdock-param-unit';
    unit.textContent = opts.unit;
    inputWrap.append(unit);
  }
  wrap.append(lbl, inputWrap);
  return { root: wrap, input };
}

function buildBezierEditor(opts: {
  ease: TrackEase | undefined;
  degenerate: boolean;
  disabled: boolean;
  onCommit: (next: TrackEase) => void;
}): HTMLElement {
  const box = document.createElement('div');
  box.className = 'tdock-bezier-box';

  const head = document.createElement('div');
  head.className = 'tdock-section-row';
  const title = document.createElement('span');
  title.className = 'tdock-section-title';
  const { degenerate } = opts;
  title.textContent = degenerate ? '缓动曲线 · 贝塞尔已退化为线性' : '缓动曲线';
  title.classList.toggle('keyframe-degenerate', degenerate);

  const presetSel = document.createElement('select');
  presetSel.className = 'tdock-preset-select';
  presetSel.disabled = opts.disabled;
  for (const opt of EASE_OPTIONS) {
    const o = document.createElement('option');
    o.value = opt.value;
    o.textContent = opt.label;
    presetSel.append(o);
  }
  const initialVal = easeToSelectValue(opts.ease);
  if (initialVal === 'custom') {
    const customOpt = document.createElement('option');
    customOpt.value = 'custom';
    customOpt.textContent = `自定义 (${formatEaseShort(opts.ease)})`;
    presetSel.append(customOpt);
  }
  presetSel.value = initialVal;
  presetSel.addEventListener('change', () => {
    const next = selectValueToTrackEase(presetSel.value);
    if (next) opts.onCommit(next);
  });

  head.append(title, presetSel);
  box.append(head);

  // Interactive SVG Bezier Canvas (auto-expands Y range so overshoot / anticipation handles stay grabbable)
  const W = 132;
  const H = 84;
  const PAD_X = 14;
  const PAD_Y = 10;
  const PLOT_W = W - PAD_X * 2;
  const PLOT_H = H - PAD_Y * 2;

  let cb = easeToCubicBezier(opts.ease);
  const isHold = opts.ease === 'hold';
  let yMin = -0.25;
  let yMax = 1.25;

  const computeYBounds = (cur: [number, number, number, number], holdMode: boolean) => {
    if (holdMode) return { min: -0.25, max: 1.25 };
    return {
      min: Math.min(-0.25, cur[1] - 0.18, cur[3] - 0.18),
      max: Math.max(1.25, cur[1] + 0.18, cur[3] + 0.18),
    };
  };

  const toSvgX = (x: number) => PAD_X + x * PLOT_W;
  const toSvgY = (y: number) => PAD_Y + ((yMax - y) / Math.max(1, yMax - yMin)) * PLOT_H;
  const fromSvgX = (sx: number) => (sx - PAD_X) / PLOT_W;
  const fromSvgY = (sy: number) => yMax - ((sy - PAD_Y) / PLOT_H) * Math.max(1, yMax - yMin);

  const bodyRow = document.createElement('div');
  bodyRow.className = 'tdock-bezier-body';

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'tdock-bezier-svg');

  const frame = document.createElementNS(SVG_NS, 'rect');
  frame.setAttribute('x', String(PAD_X));
  frame.setAttribute('width', String(PLOT_W));
  frame.setAttribute('class', 'tdock-bz-frame');

  const diag = document.createElementNS(SVG_NS, 'line');
  diag.setAttribute('x1', String(toSvgX(0)));
  diag.setAttribute('x2', String(toSvgX(1)));
  diag.setAttribute('class', 'tdock-bz-diag');

  const arm1 = document.createElementNS(SVG_NS, 'line');
  arm1.setAttribute('class', 'tdock-bz-arm');
  const arm2 = document.createElementNS(SVG_NS, 'line');
  arm2.setAttribute('class', 'tdock-bz-arm');

  const curvePath = document.createElementNS(SVG_NS, 'path');
  curvePath.setAttribute('class', 'tdock-bz-curve');

  const p1Handle = document.createElementNS(SVG_NS, 'circle');
  p1Handle.setAttribute('r', '4.5');
  p1Handle.setAttribute('class', 'tdock-bz-handle');

  const p2Handle = document.createElementNS(SVG_NS, 'circle');
  p2Handle.setAttribute('r', '4.5');
  p2Handle.setAttribute('class', 'tdock-bz-handle');

  const previewDot = document.createElementNS(SVG_NS, 'circle');
  previewDot.setAttribute('r', '3');
  previewDot.setAttribute('class', 'tdock-bz-dot');
  previewDot.style.display = 'none';

  svg.append(frame, diag, arm1, arm2, curvePath, previewDot, p1Handle, p2Handle);

  // 4-point numeric grid
  const numsWrap = document.createElement('div');
  numsWrap.className = 'tdock-bz-nums';
  const labels = ['x1', 'y1', 'x2', 'y2'];
  const numInputs: HTMLInputElement[] = [];

  const syncGraph = (
    cur: [number, number, number, number],
    holdMode: boolean,
    keepBounds = false
  ) => {
    if (!keepBounds) {
      const bounds = computeYBounds(cur, holdMode);
      yMin = bounds.min;
      yMax = bounds.max;
    }
    const yTop = toSvgY(1);
    const yBot = toSvgY(0);
    frame.setAttribute('y', String(yTop));
    frame.setAttribute('height', String(Math.max(1, yBot - yTop)));
    diag.setAttribute('y1', String(yBot));
    diag.setAttribute('y2', String(yTop));

    if (holdMode) {
      curvePath.setAttribute(
        'd',
        `M ${toSvgX(0)} ${yBot} L ${toSvgX(1)} ${yBot} L ${toSvgX(1)} ${yTop}`
      );
      arm1.style.display = 'none';
      arm2.style.display = 'none';
      p1Handle.style.display = 'none';
      p2Handle.style.display = 'none';
    } else {
      arm1.style.display = '';
      arm2.style.display = '';
      p1Handle.style.display = '';
      p2Handle.style.display = '';
      const x1 = toSvgX(cur[0]);
      const y1 = toSvgY(cur[1]);
      const x2 = toSvgX(cur[2]);
      const y2 = toSvgY(cur[3]);
      curvePath.setAttribute(
        'd',
        `M ${toSvgX(0)} ${yBot} C ${x1} ${y1}, ${x2} ${y2}, ${toSvgX(1)} ${yTop}`
      );
      arm1.setAttribute('x1', String(toSvgX(0)));
      arm1.setAttribute('y1', String(yBot));
      arm1.setAttribute('x2', String(x1));
      arm1.setAttribute('y2', String(y1));
      arm2.setAttribute('x1', String(toSvgX(1)));
      arm2.setAttribute('y1', String(yTop));
      arm2.setAttribute('x2', String(x2));
      arm2.setAttribute('y2', String(y2));
      p1Handle.setAttribute('cx', String(x1));
      p1Handle.setAttribute('cy', String(y1));
      p2Handle.setAttribute('cx', String(x2));
      p2Handle.setAttribute('cy', String(y2));
    }
    numInputs.forEach((inp, idx) => {
      inp.value = String(Math.round(cur[idx] * 100) / 100);
    });
  };

  labels.forEach((lblText, idx) => {
    const cell = document.createElement('label');
    cell.className = 'tdock-bz-num-cell';
    const span = document.createElement('span');
    span.textContent = lblText;
    const inp = document.createElement('input');
    inp.type = 'number';
    inp.step = '0.05';
    inp.disabled = opts.disabled || isHold;
    if (idx % 2 === 0) {
      inp.min = '0';
      inp.max = '1';
    } else {
      inp.min = '-2';
      inp.max = '3';
    }
    inp.addEventListener('change', () => {
      const nextRaw = [...cb] as [number, number, number, number];
      nextRaw[idx] = Number(inp.value);
      cb = clampCubicBezier(nextRaw);
      syncGraph(cb, false);
      opts.onCommit({ cubicBezier: cb });
    });
    numInputs.push(inp);
    cell.append(span, inp);
    numsWrap.append(cell);
  });

  syncGraph(cb, isHold);

  const bindHandle = (handle: SVGCircleElement, indexPair: 0 | 2) => {
    if (opts.disabled) return;
    let dragging = false;
    let activePointerId: number | null = null;
    let startCb: [number, number, number, number] = [...cb];
    handle.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0 || dragging) return;
      ev.preventDefault();
      ev.stopPropagation();
      dragging = true;
      activePointerId = ev.pointerId;
      startCb = [...cb];
      try {
        handle.setPointerCapture(ev.pointerId);
      } catch {
        /* ignore */
      }
    });
    handle.addEventListener('pointermove', (ev) => {
      if (!dragging || ev.pointerId !== activePointerId) return;
      const rect = svg.getBoundingClientRect();
      const sx = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * W;
      const sy = ((ev.clientY - rect.top) / Math.max(1, rect.height)) * H;
      const nextRaw = [...cb] as [number, number, number, number];
      nextRaw[indexPair] = fromSvgX(sx);
      nextRaw[indexPair + 1] = fromSvgY(sy);
      cb = clampCubicBezier(nextRaw);
      syncGraph(cb, false, true);
    });
    handle.addEventListener('pointerup', (ev) => {
      if (!dragging || ev.pointerId !== activePointerId) return;
      dragging = false;
      activePointerId = null;
      syncGraph(cb, false);
      opts.onCommit({ cubicBezier: cb });
    });
    const cancelDrag = (ev: PointerEvent) => {
      if (!dragging || ev.pointerId !== activePointerId) return;
      dragging = false;
      activePointerId = null;
      cb = [...startCb];
      syncGraph(cb, false);
    };
    handle.addEventListener('pointercancel', cancelDrag);
    handle.addEventListener('lostpointercapture', cancelDrag);
  };
  bindHandle(p1Handle, 0);
  bindHandle(p2Handle, 2);

  // Subtle live motion preview dot on hover (auto-stops if detached from DOM)
  let previewRaf = 0;
  const stopPreview = () => {
    if (previewRaf) {
      cancelAnimationFrame(previewRaf);
      previewRaf = 0;
    }
    previewDot.style.display = 'none';
  };
  svg.addEventListener('pointerenter', () => {
    stopPreview();
    previewDot.style.display = '';
    const start = performance.now();
    const loop = (now: number) => {
      if (!svg.isConnected) {
        stopPreview();
        return;
      }
      const t = ((now - start) % 1100) / 1100;
      const y = evaluateEaseProgress(isHold ? 'hold' : { cubicBezier: cb }, t);
      previewDot.setAttribute('cx', String(toSvgX(t)));
      previewDot.setAttribute('cy', String(toSvgY(y)));
      previewRaf = requestAnimationFrame(loop);
    };
    previewRaf = requestAnimationFrame(loop);
  });
  svg.addEventListener('pointerleave', stopPreview);
  svg.addEventListener('pointercancel', stopPreview);

  bodyRow.append(svg, numsWrap);
  box.append(bodyRow);
  return box;
}

export function renderKeyframeInspectorPanel(opts: {
  node: SvgArtboardNode;
  tracks: readonly SvgTimelineTrack[];
  selection: readonly KeySelectionItem[];
  fps: number;
  durationMs: number;
  playheadMs: number;
  callbacks: KeyframeInspectorCallbacks;
}): HTMLElement | null {
  const { node, tracks, selection, fps, durationMs, playheadMs, callbacks } = opts;
  if (!selection.length) return null;

  const panel = document.createElement('aside');
  panel.className = 'tdock-inspector';
  panel.setAttribute('aria-label', '关键帧参数面板');

  const locked = Boolean(node.locked);

  // Multi-key batch inspector when >1 keyframes selected
  if (selection.length > 1) {
    const times: number[] = [];
    const trackSet = new Set<string>();
    for (const item of selection) {
      const tr = tracks.find((t) => t.id === item.trackId);
      const k = tr?.keys[item.keyIndex];
      if (tr && k) {
        times.push(k.atMs);
        trackSet.add(tr.id);
      }
    }
    const minMs = times.length ? Math.min(...times) : 0;
    const maxMs = times.length ? Math.max(...times) : 0;

    const head = document.createElement('div');
    head.className = 'tdock-insp-head';
    const badge = document.createElement('span');
    badge.className = 'tdock-insp-badge';
    badge.textContent = `批量选区 · ${selection.length} 帧`;
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'tdock-mini-btn';
    closeBtn.textContent = '×';
    closeBtn.title = '取消选中';
    closeBtn.addEventListener('click', () => callbacks.onClose());
    head.append(badge, closeBtn);

    const body = document.createElement('div');
    body.className = 'tdock-insp-body';

    const meta = document.createElement('div');
    meta.className = 'tdock-batch-meta';
    meta.textContent = `覆盖 ${trackSet.size} 条轨道 · ${Math.round(minMs)}–${Math.round(maxMs)}ms（跨度 ${Math.round(maxMs - minMs)}ms）`;

    const shiftRow = document.createElement('div');
    shiftRow.className = 'tdock-batch-actions';
    for (const delta of [-50, -10, 10, 50]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tdock-chip-btn';
      b.disabled = locked;
      b.textContent = delta > 0 ? `+${delta}ms` : `${delta}ms`;
      b.addEventListener('click', () => callbacks.onShiftSelected(delta));
      shiftRow.append(b);
    }

    const opRow = document.createElement('div');
    opRow.className = 'tdock-batch-actions';
    const revBtn = document.createElement('button');
    revBtn.type = 'button';
    revBtn.className = 'tdock-chip-btn';
    revBtn.disabled = locked;
    revBtn.textContent = '⇄ 倒放选区';
    revBtn.title = '将选中关键帧按时间镜像翻转';
    revBtn.addEventListener('click', () => callbacks.onReverseSelected());

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'tdock-chip-btn';
    copyBtn.textContent = '⧉ 复制';
    copyBtn.addEventListener('click', () => callbacks.onCopySelected());

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'tdock-chip-btn danger';
    delBtn.disabled = locked;
    delBtn.textContent = '🗑 删除';
    delBtn.addEventListener('click', () => callbacks.onDeleteSelected());

    opRow.append(revBtn, copyBtn, delBtn);

    const hint = document.createElement('div');
    hint.className = 'tdock-batch-hint';
    hint.textContent = '提示：可拖动轨道上的选区左右拉伸柄等比压缩或拉长整段节奏。';

    const aiBtn = document.createElement('button');
    aiBtn.type = 'button';
    aiBtn.className = 'tdock-ai-btn full';
    aiBtn.textContent = '✦ 让 AI 精修此选区';
    aiBtn.addEventListener('click', () => callbacks.onOpenAiTodo(aiBtn));

    body.append(meta, shiftRow, opRow, hint, aiBtn);
    panel.append(head, body);
    return panel;
  }

  // Single keyframe detailed inspector
  const active = selection[0];
  const track = tracks.find((t) => t.id === active.trackId);
  const key = track?.keys[active.keyIndex];
  if (!track || !key) return null;

  const meta = TRACK_PROP_META[track.property] ?? {
    label: track.property,
    channel: 'transform',
    channelLabel: '属性',
  };
  const targetLabel = track.property === 'affineClip' ? track.controlId : track.targetId;

  // 1. Header
  const head = document.createElement('div');
  head.className = 'tdock-insp-head';

  const titleGroup = document.createElement('div');
  titleGroup.className = 'tdock-insp-title-wrap';
  const chanDot = document.createElement('span');
  chanDot.className = 'tdock-channel-dot';
  chanDot.dataset.channel = meta.channel;
  const titleEl = document.createElement('span');
  titleEl.className = 'tdock-insp-title';
  titleEl.textContent = `${targetLabel} · ${meta.label}`;
  titleEl.title = `${targetLabel} (${track.id})`;
  const counterEl = document.createElement('span');
  counterEl.className = 'tdock-insp-count';
  counterEl.textContent = `${active.keyIndex + 1}/${track.keys.length}`;
  titleGroup.append(chanDot, titleEl, counterEl);

  const headOps = document.createElement('div');
  headOps.className = 'tdock-insp-ops';

  const prevBtn = document.createElement('button');
  prevBtn.type = 'button';
  prevBtn.className = 'tdock-mini-btn';
  prevBtn.innerHTML =
    '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3.5 5.5 8 10 12.5"/></svg>';
  prevBtn.setAttribute('aria-label', '上一关键帧');
  prevBtn.title = '上一关键帧';
  prevBtn.disabled = active.keyIndex <= 0;
  prevBtn.addEventListener('click', () =>
    callbacks.onSelectKey(track.id, Math.max(0, active.keyIndex - 1))
  );

  const nextBtn = document.createElement('button');
  nextBtn.type = 'button';
  nextBtn.className = 'tdock-mini-btn';
  nextBtn.innerHTML =
    '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3.5 10.5 8 6 12.5"/></svg>';
  nextBtn.setAttribute('aria-label', '下一关键帧');
  nextBtn.title = '下一关键帧';
  nextBtn.disabled = active.keyIndex >= track.keys.length - 1;
  nextBtn.addEventListener('click', () =>
    callbacks.onSelectKey(track.id, Math.min(track.keys.length - 1, active.keyIndex + 1))
  );

  const dupBtn = document.createElement('button');
  dupBtn.type = 'button';
  dupBtn.className = 'tdock-mini-btn';
  dupBtn.innerHTML =
    '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="5.5" y="5.5" width="7.5" height="7.5" rx="1.5"/><path d="M10.5 5.5V3.8A1.3 1.3 0 0 0 9.2 2.5H3.8A1.3 1.3 0 0 0 2.5 3.8v5.4a1.3 1.3 0 0 0 1.3 1.3h1.7"/></svg>';
  dupBtn.setAttribute('aria-label', '复制当前帧');
  dupBtn.title = '复制当前帧到后方';
  dupBtn.disabled = locked;
  dupBtn.addEventListener('click', () => callbacks.onDuplicateKey(track.id, active.keyIndex));

  const delBtn = document.createElement('button');
  delBtn.type = 'button';
  delBtn.className = 'tdock-mini-btn danger';
  delBtn.innerHTML =
    '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4.5h10M6 4.5V3.2A.7.7 0 0 1 6.7 2.5h2.6a.7.7 0 0 1 .7.7v1.3M4.5 4.5l.7 8.4a1 1 0 0 0 1 .9h3.6a1 1 0 0 0 1-.9l.7-8.4"/></svg>';
  delBtn.setAttribute('aria-label', '删除关键帧');
  delBtn.title = track.keys.length <= 1 ? '轨道至少需保留 1 个关键帧' : '删除当前关键帧 (Delete)';
  delBtn.disabled = locked || track.keys.length <= 1;
  delBtn.addEventListener('click', () => callbacks.onDeleteSelected());

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'tdock-mini-btn';
  closeBtn.innerHTML =
    '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4.2 4.2 11.8 11.8M11.8 4.2 4.2 11.8"/></svg>';
  closeBtn.setAttribute('aria-label', '收起帧参数面板');
  closeBtn.title = '收起帧参数面板';
  closeBtn.addEventListener('click', () => callbacks.onClose());

  headOps.append(prevBtn, nextBtn, dupBtn, delBtn, closeBtn);
  head.append(titleGroup, headOps);

  const body = document.createElement('div');
  body.className = 'tdock-insp-body';

  // 2. Time Row
  const timeRow = document.createElement('div');
  timeRow.className = 'tdock-time-row';
  const timeField = makeScrubNumericField({
    label: '时间',
    value: Math.round(key.atMs),
    unit: 'ms',
    min: 0,
    max: Math.round(durationMs),
    step: 10,
    scrubScale: 2,
    disabled: locked,
    onCommit: (nextMs) => callbacks.onUpdateTime(track.id, active.keyIndex, Math.round(nextMs)),
  });
  const frameTag = document.createElement('span');
  frameTag.className = 'tdock-frame-tag';
  frameTag.textContent = `F ${timelineFrame(key.atMs, fps)}`;

  const snapPlayheadBtn = document.createElement('button');
  snapPlayheadBtn.type = 'button';
  snapPlayheadBtn.className = 'tdock-chip-btn';
  snapPlayheadBtn.textContent = '⌖ 对齐指针';
  snapPlayheadBtn.title = `移至当前播放头 (${Math.round(playheadMs)}ms)`;
  snapPlayheadBtn.disabled = locked || Math.abs(playheadMs - key.atMs) < 1;
  snapPlayheadBtn.addEventListener('click', () =>
    callbacks.onAlignToPlayhead(track.id, active.keyIndex)
  );
  timeRow.append(timeField.root, frameTag, snapPlayheadBtn);
  body.append(timeRow);

  // 3. Full Property Value Editor (all 11 properties across 5 categories!)
  const valSection = document.createElement('div');
  valSection.className = 'tdock-param-section';
  const valHead = document.createElement('div');
  valHead.className = 'tdock-section-row';
  const valTitle = document.createElement('span');
  valTitle.className = 'tdock-section-title';
  valTitle.textContent = `帧参数 · ${meta.label}`;
  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'tdock-link-btn';
  resetBtn.textContent = '↺ 归零';
  resetBtn.disabled = locked;
  resetBtn.title = '恢复为默认静止值';
  resetBtn.addEventListener('click', () =>
    callbacks.onUpdateValue(track.id, active.keyIndex, restValueForTrack(track), false)
  );
  valHead.append(valTitle, resetBtn);
  valSection.append(valHead);

  if (track.property === 'pose') {
    const curPose = structuredClone((key.value || {}) as TransformPoseValue);
    let draftPose: TransformPoseValue = {
      translate: curPose.translate ? [curPose.translate[0], curPose.translate[1]] : [0, 0],
      rotateDeg: curPose.rotateDeg ?? 0,
      scale: curPose.scale ? [curPose.scale[0], curPose.scale[1]] : [1, 1],
    };

    const grid = document.createElement('div');
    grid.className = 'tdock-param-grid';

    const pushPose = (previewOnly: boolean) => {
      callbacks.onUpdateValue(
        track.id,
        active.keyIndex,
        normalizePoseValue(draftPose),
        previewOnly
      );
    };

    const txField = makeScrubNumericField({
      label: 'X',
      value: draftPose.translate![0],
      step: 1,
      scrubScale: 0.5,
      disabled: locked,
      onCancelPreview: callbacks.onCancelPreview,
      onPreview: (v) => {
        draftPose = { ...draftPose, translate: [v, draftPose.translate![1]] };
        pushPose(true);
      },
      onCommit: (v) => {
        draftPose = { ...draftPose, translate: [v, draftPose.translate![1]] };
        pushPose(false);
      },
    });
    const tyField = makeScrubNumericField({
      label: 'Y',
      value: draftPose.translate![1],
      step: 1,
      scrubScale: 0.5,
      disabled: locked,
      onCancelPreview: callbacks.onCancelPreview,
      onPreview: (v) => {
        draftPose = { ...draftPose, translate: [draftPose.translate![0], v] };
        pushPose(true);
      },
      onCommit: (v) => {
        draftPose = { ...draftPose, translate: [draftPose.translate![0], v] };
        pushPose(false);
      },
    });
    const rotField = makeScrubNumericField({
      label: '旋转',
      value: draftPose.rotateDeg ?? 0,
      unit: '°',
      step: 1,
      scrubScale: 0.5,
      disabled: locked,
      onCancelPreview: callbacks.onCancelPreview,
      onPreview: (v) => {
        draftPose = { ...draftPose, rotateDeg: v };
        pushPose(true);
      },
      onCommit: (v) => {
        draftPose = { ...draftPose, rotateDeg: v };
        pushPose(false);
      },
    });
    const sxField = makeScrubNumericField({
      label: '缩放X',
      value: draftPose.scale![0],
      min: -20,
      max: 20,
      step: 0.05,
      scrubScale: 0.01,
      disabled: locked,
      onCancelPreview: callbacks.onCancelPreview,
      onPreview: (v) => {
        draftPose = { ...draftPose, scale: [v, draftPose.scale![1]] };
        pushPose(true);
      },
      onCommit: (v) => {
        draftPose = { ...draftPose, scale: [v, draftPose.scale![1]] };
        pushPose(false);
      },
    });
    const syField = makeScrubNumericField({
      label: '缩放Y',
      value: draftPose.scale![1],
      min: -20,
      max: 20,
      step: 0.05,
      scrubScale: 0.01,
      disabled: locked,
      onCancelPreview: callbacks.onCancelPreview,
      onPreview: (v) => {
        draftPose = { ...draftPose, scale: [draftPose.scale![0], v] };
        pushPose(true);
      },
      onCommit: (v) => {
        draftPose = { ...draftPose, scale: [draftPose.scale![0], v] };
        pushPose(false);
      },
    });

    grid.append(txField.root, tyField.root, rotField.root, sxField.root, syField.root);
    valSection.append(grid);
  } else if (
    track.property === 'opacity' ||
    track.property === 'strokeProgress' ||
    track.property === 'glowIntensity' ||
    track.property === 'affineClip'
  ) {
    const curVal = typeof key.value === 'number' ? key.value : 0;
    const sliderRow = document.createElement('div');
    sliderRow.className = 'tdock-slider-row';
    const range = document.createElement('input');
    range.type = 'range';
    range.min = '0';
    range.max = '1';
    range.step = '0.01';
    range.value = String(curVal);
    range.disabled = locked;
    const num = document.createElement('input');
    num.type = 'number';
    num.className = 'tdock-param-input compact';
    num.min = '0';
    num.max = '1';
    num.step = '0.05';
    num.value = String(Math.round(curVal * 100) / 100);
    num.disabled = locked;
    range.addEventListener('input', () => {
      const v = Math.max(0, Math.min(1, Number(range.value) || 0));
      num.value = String(Math.round(v * 100) / 100);
      callbacks.onUpdateValue(track.id, active.keyIndex, v, true);
    });
    range.addEventListener('change', () => {
      const v = Math.max(0, Math.min(1, Number(range.value) || 0));
      callbacks.onUpdateValue(track.id, active.keyIndex, v, false);
    });
    num.addEventListener('change', () => {
      const v = Math.max(0, Math.min(1, Number(num.value) || 0));
      range.value = String(v);
      num.value = String(Math.round(v * 100) / 100);
      callbacks.onUpdateValue(track.id, active.keyIndex, v, false);
    });
    sliderRow.append(range, num);
    valSection.append(sliderRow);
  } else if (track.property === 'visibility') {
    const curBool = Boolean(key.value);
    const seg = document.createElement('div');
    seg.className = 'tdock-bool-seg';
    const showBtn = document.createElement('button');
    showBtn.type = 'button';
    showBtn.textContent = '显示';
    showBtn.disabled = locked;
    showBtn.setAttribute('aria-pressed', String(curBool));
    showBtn.addEventListener('click', () => {
      if (!curBool) callbacks.onUpdateValue(track.id, active.keyIndex, true, false);
    });
    const hideBtn = document.createElement('button');
    hideBtn.type = 'button';
    hideBtn.textContent = '隐藏';
    hideBtn.disabled = locked;
    hideBtn.setAttribute('aria-pressed', String(!curBool));
    hideBtn.addEventListener('click', () => {
      if (curBool) callbacks.onUpdateValue(track.id, active.keyIndex, false, false);
    });
    seg.append(showBtn, hideBtn);
    valSection.append(seg);
  } else if (track.property === 'fill' || track.property === 'stroke') {
    const curHex =
      typeof key.value === 'string' && /^#[0-9a-fA-F]{6}$/.test(key.value) ? key.value : '#ffffff';
    const colorRow = document.createElement('div');
    colorRow.className = 'tdock-color-row';
    const picker = document.createElement('input');
    picker.type = 'color';
    picker.className = 'tdock-color-swatch';
    picker.value = curHex;
    picker.disabled = locked;
    const textInp = document.createElement('input');
    textInp.type = 'text';
    textInp.className = 'tdock-param-input text';
    textInp.value = String(key.value ?? '#ffffff');
    textInp.disabled = locked;
    picker.addEventListener('input', () => {
      textInp.value = picker.value;
      callbacks.onUpdateValue(track.id, active.keyIndex, picker.value, true);
    });
    picker.addEventListener('change', () => {
      callbacks.onUpdateValue(track.id, active.keyIndex, picker.value, false);
    });
    textInp.addEventListener('change', () => {
      const next = textInp.value.trim() || '#ffffff';
      if (/^#[0-9a-fA-F]{6}$/.test(next)) picker.value = next;
      callbacks.onUpdateValue(track.id, active.keyIndex, next, false);
    });
    colorRow.append(picker, textInp);
    valSection.append(colorRow);
  } else if (track.property === 'frameSwap') {
    const sel = document.createElement('select');
    sel.className = 'tdock-preset-select full';
    sel.disabled = locked;
    const noneOpt = document.createElement('option');
    noneOpt.value = '';
    noneOpt.textContent = '隐藏 (null)';
    sel.append(noneOpt);
    for (const fid of track.frameIds) {
      const o = document.createElement('option');
      o.value = fid;
      o.textContent = `#${fid}`;
      sel.append(o);
    }
    sel.value = typeof key.value === 'string' ? key.value : '';
    sel.addEventListener('change', () => {
      callbacks.onUpdateValue(track.id, active.keyIndex, sel.value || null, false);
    });
    valSection.append(sel);
  } else if (track.property === 'clipPath' || track.property === 'mask') {
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'tdock-param-input text';
    inp.placeholder = '留空 = 取消裁切/遮罩';
    inp.value = typeof key.value === 'string' ? key.value : '';
    inp.disabled = locked;
    inp.addEventListener('change', () => {
      const next = inp.value.trim();
      callbacks.onUpdateValue(track.id, active.keyIndex, next ? next : null, false);
    });
    valSection.append(inp);
  }

  body.append(valSection);

  // 4. Interactive Bezier Curve Editor (for continuous tracks)
  if (!isSteppedProperty(track.property)) {
    const currentEase = 'ease' in key ? key.ease : undefined;
    body.append(
      buildBezierEditor({
        ease: currentEase,
        degenerate: isDegenerateBezierSegment(track.keys, active.keyIndex),
        disabled: locked,
        onCommit: (nextEase) => callbacks.onUpdateEase(track.id, active.keyIndex, nextEase),
      })
    );
  }

  // 5. AI Todo Action Footer
  const aiBtn = document.createElement('button');
  aiBtn.type = 'button';
  aiBtn.className = 'tdock-ai-btn full';
  aiBtn.textContent = '✦ 让 AI 改此帧（免复制）';
  aiBtn.addEventListener('click', () => callbacks.onOpenAiTodo(aiBtn));
  body.append(aiBtn);

  panel.append(head, body);
  return panel;
}
