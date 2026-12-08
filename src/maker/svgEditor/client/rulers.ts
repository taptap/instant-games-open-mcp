import type { SvgCanvasGuide, SvgWorldRect } from '../model.js';
import { originX, originY } from './camera.js';
import { queueSave } from './canvasPersistence.js';
import { getAllBoxes, pushUndoSnapshot } from './canvasSelection.js';
import { canvas } from './editorDom.js';
import { camera, state } from './editorState.js';
import { alignmentAnchors, closestAlignment } from './resizeSnap.js';
import { getStudioViewportInsets } from './workbenchShell.js';

const RULER_SIZE = 20;
const TICK_SNAP_STORAGE_KEY = 'maker.svgEditor.rulerTickSnap';
type Axis = SvgCanvasGuide['axis'];

export function rulerStep(scale: number): { major: number; minor: number } {
  if (!Number.isFinite(scale) || scale <= 0) return { major: 100, minor: 20 };
  const minimum = 66 / scale;
  const magnitude = 10 ** Math.floor(Math.log10(minimum));
  const major = ([1, 2, 5, 10].find((factor) => factor * magnitude >= minimum) ?? 10) * magnitude;
  return { major, minor: major / 5 };
}

export function rulerTicks(origin: number, scale: number, length: number) {
  if (!Number.isFinite(origin) || !Number.isFinite(scale) || scale <= 0 || length <= 0) return [];
  const { minor: step } = rulerStep(scale);
  const ticks: Array<{ offset: number; label?: string }> = [];
  const first = Math.ceil(-origin / scale / step);
  const count = Math.ceil(length / (step * scale)) + 1;
  for (let i = 0; i < count; i++) {
    const index = first + i;
    const position = index * step;
    const offset = position * scale + origin;
    if (offset > length) break;
    ticks.push({
      offset,
      ...(index % 5 === 0 ? { label: String(Number(position.toPrecision(12))) } : {}),
    });
  }
  return ticks;
}

export function rulerDrop(
  axis: Axis,
  x: number,
  y: number,
  width: number,
  height: number
): 'canvas' | 'ruler' | 'outside' {
  if (x < 0 || y < 0 || x >= width || y >= height) return 'outside';
  if ((axis === 'x' ? x : y) < RULER_SIZE) return 'ruler';
  return x >= RULER_SIZE && y >= RULER_SIZE ? 'canvas' : 'outside';
}

export function snapGuidePosition(
  axis: Axis,
  position: number,
  boxes: readonly SvgWorldRect[],
  threshold: number
) {
  const anchors = boxes.flatMap((box) =>
    axis === 'x' ? alignmentAnchors(box.x, box.width) : alignmentAnchors(box.y, box.height)
  );
  return closestAlignment([position], anchors, threshold)?.position ?? Math.round(position);
}

export function snapGuideWithTicks(
  axis: Axis,
  position: number,
  boxes: readonly SvgWorldRect[],
  threshold: number,
  scale: number,
  options?: { snapTicks?: boolean; free?: boolean }
): { position: number; source: 'free' | 'object' | 'tick' } {
  if (options?.free) {
    return { position: Math.round(position), source: 'free' };
  }
  const anchors = boxes.flatMap((box) =>
    axis === 'x' ? alignmentAnchors(box.x, box.width) : alignmentAnchors(box.y, box.height)
  );
  const objSnap = closestAlignment([position], anchors, threshold);
  if (options?.snapTicks) {
    const { minor } = rulerStep(scale);
    const nearestTick = Number((Math.round(position / minor) * minor).toPrecision(12));
    if (objSnap && Math.abs(objSnap.delta) <= Math.abs(nearestTick - position)) {
      return { position: objSnap.position, source: 'object' };
    }
    return { position: nearestTick, source: 'tick' };
  }
  if (objSnap) {
    return { position: objSnap.position, source: 'object' };
  }
  return { position: Math.round(position), source: 'free' };
}

interface GuideDrag {
  canvasId: string;
  pointerId: number;
  axis: Axis;
  guideId?: string;
  offset: number;
  position: number;
  snapSource: 'free' | 'object' | 'tick';
  show: boolean;
  clientX: number;
  clientY: number;
  moved: boolean;
}

let rulers:
  | {
      top: HTMLCanvasElement;
      left: HTMLCanvasElement;
      corner: HTMLElement | null;
      layer: HTMLElement;
      preview: HTMLElement;
      badge: HTMLElement;
      lines: Map<string, HTMLButtonElement>;
    }
  | undefined;
let drag: GuideDrag | undefined;
let defaultTickSnap = false;
const paintKeys = new WeakMap<HTMLCanvasElement, string>();

function loadTickSnapPref(): boolean {
  try {
    return window.localStorage.getItem(TICK_SNAP_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function saveTickSnapPref(next: boolean) {
  try {
    window.localStorage.setItem(TICK_SNAP_STORAGE_KEY, next ? '1' : '0');
  } catch {
    // Ignore storage failures
  }
}

function paintRuler(
  el: HTMLCanvasElement,
  length: number,
  origin: number,
  scale: number,
  vertical: boolean
) {
  const cssW = Math.max(1, Math.round(vertical ? RULER_SIZE : length));
  const cssH = Math.max(1, Math.round(vertical ? length : RULER_SIZE));
  const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
  const dark = document.documentElement.dataset.theme !== 'light';
  const key = [cssW, cssH, origin, scale, dpr, dark].join('/');
  if (paintKeys.get(el) === key) return;
  const width = Math.round(cssW * dpr);
  const height = Math.round(cssH * dpr);
  if (el.width !== width) el.width = width;
  if (el.height !== height) el.height = height;
  const context = el.getContext('2d');
  if (!context) return;
  paintKeys.set(el, key);
  context.setTransform(dpr, 0, 0, dpr, 0, 0);
  context.clearRect(0, 0, cssW, cssH);

  const minorStroke = dark ? 'rgba(148, 158, 178, 0.42)' : 'rgba(90, 102, 122, 0.36)';
  const majorStroke = dark ? 'rgba(196, 206, 224, 0.72)' : 'rgba(64, 74, 92, 0.68)';
  const labelInk = dark ? '#cfd6e4' : '#3d4554';
  const resolvedUiFont =
    (typeof document !== 'undefined'
      ? getComputedStyle(document.documentElement).getPropertyValue('--font-ui').trim()
      : '') ||
    '"PingFang SC", "Noto Sans SC", "HarmonyOS Sans SC", "Microsoft YaHei UI", sans-serif';
  context.font = `600 9.5px ${resolvedUiFont}`;
  context.textBaseline = 'top';
  context.lineWidth = 1 / dpr;

  const ticks = rulerTicks(origin, scale, vertical ? cssH : cssW);
  const snapPx = (v: number) => Math.round(v * dpr) / dpr + 0.5 / dpr;

  // Minor ticks pass
  context.strokeStyle = minorStroke;
  context.beginPath();
  for (const tick of ticks) {
    if (tick.label !== undefined) continue;
    const offset = snapPx(tick.offset);
    if (vertical) {
      context.moveTo(RULER_SIZE - 4.5, offset);
      context.lineTo(RULER_SIZE, offset);
    } else {
      context.moveTo(offset, RULER_SIZE - 4.5);
      context.lineTo(offset, RULER_SIZE);
    }
  }
  context.stroke();

  // Major ticks & crisp labels pass
  context.strokeStyle = majorStroke;
  context.fillStyle = labelInk;
  context.beginPath();
  for (const tick of ticks) {
    if (tick.label === undefined) continue;
    const offset = snapPx(tick.offset);
    if (vertical) {
      context.moveTo(RULER_SIZE - 8.5, offset);
      context.lineTo(RULER_SIZE, offset);
      context.save();
      context.translate(Math.round(11.5 * dpr) / dpr, Math.round((tick.offset + 3) * dpr) / dpr);
      context.rotate(Math.PI / 2);
      context.fillText(tick.label, 0, 0);
      context.restore();
    } else {
      context.moveTo(offset, RULER_SIZE - 8.5);
      context.lineTo(offset, RULER_SIZE);
      context.fillText(tick.label, Math.round((tick.offset + 3.5) * dpr) / dpr, 2.5);
    }
  }
  context.stroke();
}

function positionLine(
  el: HTMLElement,
  axis: Axis,
  position: number,
  ox: number,
  oy: number,
  scale: number,
  topInset = 0
) {
  if (el.dataset.axis !== axis) el.dataset.axis = axis;
  const origin = Math.round(axis === 'x' ? ox : oy);
  const layerOrigin = axis === 'x' ? RULER_SIZE : topInset + RULER_SIZE;
  const offset = Math.round(origin + position * scale) - layerOrigin;
  el.style.transform = axis === 'x' ? `translateX(${offset}px)` : `translateY(${offset}px)`;
}

export function renderRulers(
  ox: number,
  oy: number,
  scale: number,
  viewportW?: number,
  viewportH?: number
) {
  if (!rulers) return;
  const { top, left, layer, preview, badge, lines } = rulers;
  const insets = getStudioViewportInsets();
  const guides = state.doc?.guides ?? [];
  const currentDrag = drag?.canvasId === state.doc?.id ? drag : undefined;
  const live = new Set<string>();
  for (const guide of guides) {
    live.add(guide.id);
    let line = lines.get(guide.id);
    if (!line) {
      line = document.createElement('button');
      line.type = 'button';
      line.className = 'canvas-ruler-guide';
      line.dataset.guideId = guide.id;
      lines.set(guide.id, line);
      layer.append(line);
    }
    const label = `${guide.axis === 'x' ? '垂直' : '水平'}参考线 ${guide.position}`;
    if (line.getAttribute('aria-label') !== label) line.setAttribute('aria-label', label);
    line.hidden = currentDrag?.guideId === guide.id;
    positionLine(line, guide.axis, guide.position, ox, oy, scale, insets.top);
  }
  for (const [id, line] of lines) {
    if (live.has(id)) continue;
    line.remove();
    lines.delete(id);
  }
  preview.hidden = !currentDrag?.show;
  badge.hidden = !currentDrag?.show;
  if (currentDrag?.show) {
    positionLine(preview, currentDrag.axis, currentDrag.position, ox, oy, scale, insets.top);
    const snapText =
      currentDrag.snapSource === 'tick'
        ? ' · 吸附刻度'
        : currentDrag.snapSource === 'object'
          ? ' · 对齐画板'
          : '';
    badge.textContent = `${currentDrag.axis.toUpperCase()} ${currentDrag.position} px${snapText}`;
    badge.dataset.snap = currentDrag.snapSource;
    const origin = Math.round(currentDrag.axis === 'x' ? ox : oy);
    const layerOrigin = currentDrag.axis === 'x' ? RULER_SIZE : insets.top + RULER_SIZE;
    const lineOff = Math.round(origin + currentDrag.position * scale) - layerOrigin;
    const bounds = canvas.getBoundingClientRect();
    const curX = Math.max(
      12,
      Math.min(
        bounds.width - RULER_SIZE - insets.right - 140,
        currentDrag.clientX - bounds.left - RULER_SIZE + 12
      )
    );
    const curY = Math.max(
      12,
      Math.min(
        bounds.height - insets.top - RULER_SIZE - insets.bottom - 34,
        currentDrag.clientY - bounds.top - insets.top - RULER_SIZE + 12
      )
    );
    badge.style.left = (currentDrag.axis === 'x' ? Math.max(6, lineOff + 8) : curX) + 'px';
    badge.style.top = (currentDrag.axis === 'y' ? Math.max(6, lineOff + 8) : curY) + 'px';
  }
  const cw = viewportW ?? canvas.clientWidth;
  const ch = viewportH ?? canvas.clientHeight;
  const topLen = Math.max(
    0,
    Math.round(top.clientWidth > 0 ? top.clientWidth : cw - RULER_SIZE - insets.right)
  );
  const leftLen = Math.max(
    0,
    Math.round(
      left.clientHeight > 0 ? left.clientHeight : ch - RULER_SIZE - insets.top - insets.bottom
    )
  );
  paintRuler(top, topLen, Math.round(ox) - RULER_SIZE, scale, false);
  paintRuler(left, leftLen, Math.round(oy) - RULER_SIZE - insets.top, scale, true);
}

export function bindRulers() {
  const top = canvas.querySelector<HTMLCanvasElement>('#canvas-ruler-top')!;
  const left = canvas.querySelector<HTMLCanvasElement>('#canvas-ruler-left')!;
  const corner = canvas.querySelector<HTMLElement>('.canvas-ruler-corner');
  const layer = canvas.querySelector<HTMLElement>('#canvas-ruler-guides')!;
  const preview = document.createElement('div');
  preview.className = 'canvas-ruler-guide';
  preview.dataset.preview = '';
  preview.hidden = true;
  const badge = document.createElement('div');
  badge.className = 'canvas-ruler-badge';
  badge.hidden = true;
  layer.append(preview, badge);
  defaultTickSnap = loadTickSnapPref();
  const syncCornerUi = () => {
    if (!corner) return;
    corner.dataset.tickSnap = String(defaultTickSnap);
    corner.textContent = defaultTickSnap ? '⊞' : 'px';
    corner.title = defaultTickSnap
      ? '参考线默认吸附标尺刻度（已开启，点击关闭；拖拉时按 Alt 临时自由微调）'
      : '点击开启参考线默认吸附标尺刻度（拖拉时按住 Shift 也可临时吸附刻度，按 Alt 自由微调）';
  };
  if (corner) {
    corner.setAttribute('role', 'button');
    corner.tabIndex = 0;
    syncCornerUi();
    const toggleSnap = () => {
      defaultTickSnap = !defaultTickSnap;
      saveTickSnapPref(defaultTickSnap);
      syncCornerUi();
    };
    corner.addEventListener('click', toggleSnap);
    corner.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        toggleSnap();
      }
    });
  }
  rulers = { top, left, corner, layer, preview, badge, lines: new Map() };

  const menu = document.createElement('div');
  menu.className = 'chrome canvas-ruler-menu';
  menu.hidden = true;
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.textContent = '删除参考线';
  menu.append(remove);
  canvas.append(menu);
  let menuTarget: { canvasId: string; guideId: string } | undefined;

  function redraw() {
    renderRulers(originX(), originY(), camera.scale);
  }

  function updateGuide(canvasId: string, guideId: string, next?: SvgCanvasGuide) {
    const doc = state.doc;
    if (doc?.id !== canvasId) return;
    const guides = doc.guides ?? [];
    const current = guides.find((guide) => guide.id === guideId);
    if (next?.position === current?.position) return;
    pushUndoSnapshot();
    doc.guides =
      next && current
        ? guides.map((guide) => (guide.id === guideId ? next : guide))
        : next
          ? [...guides, next]
          : guides.filter((guide) => guide.id !== guideId);
    redraw();
    void queueSave();
  }

  function closeMenu() {
    menu.hidden = true;
    menuTarget = undefined;
  }

  function point(event: MouseEvent) {
    const bounds = canvas.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top, bounds };
  }

  function worldPosition(axis: Axis, x: number, y: number) {
    return (
      ((axis === 'x' ? x : y) - Math.round(axis === 'x' ? originX() : originY())) / camera.scale
    );
  }

  function guideAt(target: EventTarget | null) {
    const id = (target as Element | null)?.closest?.<HTMLElement>('[data-guide-id]')?.dataset
      .guideId;
    return state.doc?.guides?.find((guide) => guide.id === id);
  }

  function startDrag(event: PointerEvent, axis: Axis, guide?: SvgCanvasGuide) {
    if (event.button !== 0 || !state.doc || state.interaction || drag) return;
    event.preventDefault();
    event.stopPropagation();
    closeMenu();
    const { x, y } = point(event);
    const cursor = worldPosition(axis, x, y);
    drag = {
      canvasId: state.doc.id,
      pointerId: event.pointerId,
      axis,
      guideId: guide?.id,
      offset: guide ? guide.position - cursor : 0,
      position: guide?.position ?? cursor,
      snapSource: 'free',
      show: guide !== undefined,
      clientX: event.clientX,
      clientY: event.clientY,
      moved: false,
    };
    try {
      (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    } catch {
      // Window listeners also handle pointers that cannot be captured.
    }
    redraw();
  }

  function move(event: PointerEvent) {
    if (!drag || drag.pointerId !== event.pointerId || drag.canvasId !== state.doc?.id) return;
    drag.moved ||= Math.hypot(event.clientX - drag.clientX, event.clientY - drag.clientY) >= 2;
    if (!drag.moved) return;
    drag.clientX = event.clientX;
    drag.clientY = event.clientY;
    const { x, y, bounds } = point(event);
    const insets = getStudioViewportInsets();
    const destination = rulerDrop(
      drag.axis,
      x,
      y - insets.top,
      Math.max(0, bounds.width - insets.right),
      Math.max(0, bounds.height - insets.top - insets.bottom)
    );
    const position = worldPosition(drag.axis, x, y) + drag.offset;
    const snapped = snapGuideWithTicks(
      drag.axis,
      position,
      getAllBoxes(),
      6 / camera.scale,
      camera.scale,
      {
        free: event.altKey,
        snapTicks: event.shiftKey || defaultTickSnap,
      }
    );
    drag.position = snapped.position;
    drag.snapSource = snapped.source;
    drag.show = destination === 'canvas';
    redraw();
    return destination;
  }

  function endDrag(event: PointerEvent) {
    if (!drag || drag.pointerId !== event.pointerId) return;
    const destination = event.type === 'pointerup' ? move(event) : undefined;
    const { canvasId, axis, guideId, position } = drag;
    drag = undefined;
    if (destination === 'ruler' && guideId) updateGuide(canvasId, guideId);
    if (destination === 'canvas') {
      const id = guideId ?? crypto.randomUUID();
      updateGuide(canvasId, id, { id, axis, position });
    }
    redraw();
  }

  top.addEventListener('pointerdown', (event) => startDrag(event, 'y'));
  left.addEventListener('pointerdown', (event) => startDrag(event, 'x'));
  layer.addEventListener('pointerdown', (event) => {
    const guide = guideAt(event.target);
    if (!guide) return;
    event.stopPropagation();
    startDrag(event, guide.axis, guide);
  });
  for (const source of [top, left, layer]) source.addEventListener('lostpointercapture', endDrag);
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);
  layer.addEventListener('contextmenu', (event) => {
    const guide = guideAt(event.target);
    if (!guide || !state.doc) return;
    event.preventDefault();
    event.stopPropagation();
    const { x, y, bounds } = point(event);
    menuTarget = { canvasId: state.doc.id, guideId: guide.id };
    menu.hidden = false;
    menu.style.left = Math.max(0, Math.min(x, bounds.width - menu.offsetWidth)) + 'px';
    menu.style.top = Math.max(0, Math.min(y, bounds.height - menu.offsetHeight)) + 'px';
    remove.focus({ preventScroll: true });
  });
  remove.addEventListener('click', () => {
    if (menuTarget) updateGuide(menuTarget.canvasId, menuTarget.guideId);
    closeMenu();
  });
  window.addEventListener(
    'pointerdown',
    (event) => {
      if (menuTarget && !menu.contains(event.target as Node)) closeMenu();
    },
    true
  );
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape' && (drag || menuTarget)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        drag = undefined;
        closeMenu();
        redraw();
      } else if (event.key === 'Delete' || event.key === 'Backspace') {
        const guide = guideAt(event.target);
        if (guide && state.doc) {
          event.preventDefault();
          event.stopImmediatePropagation();
          updateGuide(state.doc.id, guide.id);
        }
      }
    },
    true
  );
  new MutationObserver(redraw).observe(document.documentElement, {
    attributeFilter: ['data-theme'],
  });
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => redraw());
    ro.observe(top);
    ro.observe(left);
  }
}
