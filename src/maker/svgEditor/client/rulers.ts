import type { SvgCanvasGuide, SvgWorldRect } from '../model.js';
import { originX, originY } from './camera.js';
import { queueSave } from './canvasPersistence.js';
import { getAllBoxes, pushUndoSnapshot } from './canvasSelection.js';
import { canvas } from './editorDom.js';
import { camera, state } from './editorState.js';
import { alignmentAnchors, closestAlignment } from './resizeSnap.js';
import { getStudioViewportInsets } from './workbenchShell.js';

const RULER_SIZE = 20;
type Axis = SvgCanvasGuide['axis'];

export function rulerTicks(origin: number, scale: number, length: number) {
  if (!Number.isFinite(origin) || !Number.isFinite(scale) || scale <= 0 || length <= 0) return [];
  const minimum = 66 / scale;
  const magnitude = 10 ** Math.floor(Math.log10(minimum));
  const major = ([1, 2, 5, 10].find((factor) => factor * magnitude >= minimum) ?? 10) * magnitude;
  const step = major / 5;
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

interface GuideDrag {
  canvasId: string;
  pointerId: number;
  axis: Axis;
  guideId?: string;
  offset: number;
  position: number;
  show: boolean;
  clientX: number;
  clientY: number;
  moved: boolean;
}

let rulers:
  | {
      top: HTMLCanvasElement;
      left: HTMLCanvasElement;
      layer: HTMLElement;
      preview: HTMLElement;
      lines: Map<string, HTMLButtonElement>;
    }
  | undefined;
let drag: GuideDrag | undefined;
const paintKeys = new WeakMap<HTMLCanvasElement, string>();

function paintRuler(
  el: HTMLCanvasElement,
  length: number,
  origin: number,
  scale: number,
  vertical: boolean
) {
  const dpr = window.devicePixelRatio || 1;
  const dark = document.documentElement.dataset.theme !== 'light';
  const key = [length, origin, scale, dpr, dark].join('/');
  if (paintKeys.get(el) === key) return;
  const width = Math.round((vertical ? RULER_SIZE : length) * dpr);
  const height = Math.round((vertical ? length : RULER_SIZE) * dpr);
  if (el.width !== width) el.width = width;
  if (el.height !== height) el.height = height;
  const context = el.getContext('2d');
  if (!context) return;
  paintKeys.set(el, key);
  context.setTransform(dpr, 0, 0, dpr, 0, 0);
  context.clearRect(0, 0, width / dpr, height / dpr);
  context.strokeStyle = dark ? '#777b87' : '#747a86';
  context.fillStyle = dark ? '#bfc3cf' : '#4f5664';
  context.font = '9px system-ui';
  context.beginPath();
  for (const tick of rulerTicks(origin, scale, length)) {
    const offset = Math.round(tick.offset) + 0.5;
    const edge = RULER_SIZE - (tick.label === undefined ? 4 : 8);
    if (vertical) {
      context.moveTo(edge, offset);
      context.lineTo(RULER_SIZE, offset);
      if (tick.label !== undefined) {
        context.save();
        context.translate(11, offset + 3);
        context.rotate(Math.PI / 2);
        context.fillText(tick.label, 0, 0);
        context.restore();
      }
    } else {
      context.moveTo(offset, edge);
      context.lineTo(offset, RULER_SIZE);
      if (tick.label !== undefined) context.fillText(tick.label, offset + 3, 9);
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
  const { top, left, layer, preview, lines } = rulers;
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
  if (currentDrag?.show) {
    positionLine(preview, currentDrag.axis, currentDrag.position, ox, oy, scale, insets.top);
  }
  const cw = viewportW ?? canvas.clientWidth;
  const ch = viewportH ?? canvas.clientHeight;
  paintRuler(
    top,
    Math.max(0, cw - RULER_SIZE - insets.right),
    Math.round(ox) - RULER_SIZE,
    scale,
    false
  );
  paintRuler(
    left,
    Math.max(0, ch - RULER_SIZE - insets.top - insets.bottom),
    Math.round(oy) - RULER_SIZE - insets.top,
    scale,
    true
  );
}

export function bindRulers() {
  const top = canvas.querySelector<HTMLCanvasElement>('#canvas-ruler-top')!;
  const left = canvas.querySelector<HTMLCanvasElement>('#canvas-ruler-left')!;
  const layer = canvas.querySelector<HTMLElement>('#canvas-ruler-guides')!;
  const preview = document.createElement('div');
  preview.className = 'canvas-ruler-guide';
  preview.dataset.preview = '';
  preview.hidden = true;
  layer.append(preview);
  rulers = { top, left, layer, preview, lines: new Map() };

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
    const { x, y, bounds } = point(event);
    const destination = rulerDrop(drag.axis, x, y, bounds.width, bounds.height);
    const position = worldPosition(drag.axis, x, y) + drag.offset;
    drag.position = event.altKey
      ? Math.round(position)
      : snapGuidePosition(drag.axis, position, getAllBoxes(), 6 / camera.scale);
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
}
