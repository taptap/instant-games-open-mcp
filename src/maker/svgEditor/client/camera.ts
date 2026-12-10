import { canvas, world, zoomIn, zoomOut, zoomValue } from './editorDom.js';
import { camera, maxZoom, minZoom, state } from './editorState.js';
import { getAllBoxes, positionSelectionBar } from './canvasSelection.js';
import { scheduleCameraSave, scheduleSelectionSave } from './canvasPersistence.js';
import { scheduleLodReconcile } from './artboardView.js';
import { refreshVisiblePivotOverlays, syncAnimationSelection } from './controlsRuntime.js';
import { renderMinimap } from './navigation.js';
import { interpolateSpringProgress, prefersReducedMotion, sampleSpring } from './spring.js';
import { subscribeFrame, unsubscribeFrame } from './frameTicker.js';
import { beginCanvasPerformance } from './performanceMetrics.js';
import { renderRulers, rulerStep } from './rulers.js';
import { syncReviewPopover } from './reviewWorkflow.js';
import { getStudioViewportInsets } from './workbenchShell.js';
import type { SvgArtboardNode, SvgWorldRect } from '../model.js';

const CAMERA_SPRING_KEY = 'camera-spring';
const CAMERA_VIEW_KEY = 'camera-view';
const grid = canvas.querySelector<HTMLElement>('.canvas-grid')!;

let cachedViewportW = 0;
let cachedViewportH = 0;

function readViewportSize(): { width: number; height: number } {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  cachedViewportW = width;
  cachedViewportH = height;
  return { width, height };
}

export function originX() {
  const w = cachedViewportW > 0 ? cachedViewportW : canvas.clientWidth;
  return w / 2 + camera.left;
}

export function originY() {
  const h = cachedViewportH > 0 ? cachedViewportH : canvas.clientHeight;
  return h / 2 + camera.top;
}

export function clientToWorld(clientX: number, clientY: number): [number, number] {
  const rect = canvas.getBoundingClientRect();
  cachedViewportW = rect.width;
  cachedViewportH = rect.height;
  return [
    (clientX - rect.left - (rect.width / 2 + camera.left)) / camera.scale,
    (clientY - rect.top - (rect.height / 2 + camera.top)) / camera.scale,
  ];
}

export function getViewportWorldRect(overscanPx = 0): SvgWorldRect | null {
  const w = cachedViewportW > 0 ? cachedViewportW : canvas.clientWidth;
  const h = cachedViewportH > 0 ? cachedViewportH : canvas.clientHeight;
  if (w <= 0 || h <= 0) return null;
  const inv = 1 / Math.max(0.01, camera.scale);
  const ox = w / 2 + camera.left;
  const oy = h / 2 + camera.top;
  return {
    x: (-overscanPx - ox) * inv,
    y: (-overscanPx - oy) * inv,
    width: (w + overscanPx * 2) * inv,
    height: (h + overscanPx * 2) * inv,
  };
}

export function updateView() {
  unsubscribeFrame(CAMERA_VIEW_KEY);
  const activity =
    state.interaction?.kind === 'pan'
      ? '画布拖拽平移 / 帧'
      : state.wheelFrozen
        ? '画布滚轮手势 / 帧'
        : '更新画布视口';
  const finish = beginCanvasPerformance(activity, state.doc?.title);
  // Read phase first: capture viewport dimensions once before any DOM style writes to avoid layout thrash.
  const { width: vw, height: vh } = readViewportSize();
  const ox = vw / 2 + camera.left;
  const oy = vh / 2 + camera.top;
  const { major, minor } = rulerStep(camera.scale);
  const gap = minor * camera.scale;
  const majorGap = major * camera.scale;
  const moving = canvas.hasAttribute('data-camera-interacting');
  if (!moving) {
    world.style.setProperty('--canvas-zoom', String(camera.scale));
    const compact = String(camera.scale < 0.7);
    if (canvas.dataset.compactLabels !== compact) canvas.dataset.compactLabels = compact;
    positionSelectionBar();
    syncReviewPopover();
    refreshVisiblePivotOverlays();
    syncAnimationSelection();
  }
  const dense = String(gap < 14);
  if (canvas.dataset.denseGrid !== dense) canvas.dataset.denseGrid = dense;
  const rx = Math.round(ox);
  const ry = Math.round(oy);
  const posMod = (n: number, m: number) => (m > 0 ? ((n % m) + m) % m : 0);
  grid.style.setProperty('--grid-x', posMod(rx, majorGap) + 'px');
  grid.style.setProperty('--grid-y', posMod(ry, majorGap) + 'px');
  grid.style.setProperty('--grid-gap', gap + 'px');
  grid.style.setProperty('--grid-major', majorGap + 'px');
  world.style.transform = `translate3d(${rx}px, ${ry}px, 0) scale(${camera.scale})`;
  renderRulers(ox, oy, camera.scale, vw, vh);
  const zoomLabel = Math.round(camera.scale * 100) + '%';
  if (zoomValue.value !== zoomLabel) zoomValue.value = zoomLabel;
  if (zoomIn.disabled !== camera.scale >= maxZoom) zoomIn.disabled = camera.scale >= maxZoom;
  if (zoomOut.disabled !== camera.scale <= minZoom) zoomOut.disabled = camera.scale <= minZoom;
  renderMinimap();
  scheduleLodReconcile();
  if (!moving) {
    scheduleCameraSave();
    scheduleSelectionSave();
  }
  finish?.();
}

export function scheduleCameraView() {
  subscribeFrame(CAMERA_VIEW_KEY, updateView);
}

export function startCameraGesture() {
  canvas.toggleAttribute('data-camera-interacting', true);
}

export function finishCameraGesture() {
  if (state.interaction?.kind === 'pan' || state.wheelFrozen) return;
  if (!canvas.hasAttribute('data-camera-interacting')) return;
  canvas.removeAttribute('data-camera-interacting');
  updateView();
}

export function cancelCameraAnimation() {
  unsubscribeFrame(CAMERA_SPRING_KEY);
  if (state.cameraAnimRafId !== undefined) {
    window.cancelAnimationFrame(state.cameraAnimRafId);
    state.cameraAnimRafId = undefined;
  }
}

export function animateCameraTo(
  targetLeft: number,
  targetTop: number,
  targetScale: number,
  durationMs = 220
) {
  cancelCameraAnimation();
  if (prefersReducedMotion() || durationMs <= 0) {
    camera.left = targetLeft;
    camera.top = targetTop;
    camera.scale = targetScale;
    updateView();
    return;
  }
  const startLeft = camera.left;
  const startTop = camera.top;
  const startScale = camera.scale;
  const { frames } = sampleSpring(0, 1);
  if (frames.length <= 1) {
    camera.left = targetLeft;
    camera.top = targetTop;
    camera.scale = targetScale;
    updateView();
    return;
  }
  const startTime = performance.now();
  state.cameraAnimRafId = 1;
  subscribeFrame(CAMERA_SPRING_KEY, (now) => {
    const elapsed = Math.max(0, now - startTime);
    const { value: progress, done } = interpolateSpringProgress(frames, elapsed);
    camera.left = startLeft + (targetLeft - startLeft) * progress;
    camera.top = startTop + (targetTop - startTop) * progress;
    camera.scale = startScale + (targetScale - startScale) * progress;
    updateView();
    if (done) {
      camera.left = targetLeft;
      camera.top = targetTop;
      camera.scale = targetScale;
      updateView();
      cancelCameraAnimation();
    }
  });
}

export function zoomBy(
  factor: number,
  anchorX = canvas.clientWidth / 2,
  anchorY = canvas.clientHeight / 2,
  animate = false,
  deferView = false
) {
  cancelCameraAnimation();
  const next = Math.min(maxZoom, Math.max(minZoom, camera.scale * factor));
  const ratio = next / camera.scale;
  const nextOriginX = anchorX - (anchorX - originX()) * ratio;
  const nextOriginY = anchorY - (anchorY - originY()) * ratio;
  const nextLeft = nextOriginX - canvas.clientWidth / 2;
  const nextTop = nextOriginY - canvas.clientHeight / 2;
  if (animate) {
    animateCameraTo(nextLeft, nextTop, next, 180);
  } else {
    camera.left = nextLeft;
    camera.top = nextTop;
    camera.scale = next;
    if (deferView) scheduleCameraView();
    else updateView();
  }
}

export function resetZoomTo100() {
  const cx = canvas.clientWidth / 2;
  const cy = canvas.clientHeight / 2;
  zoomBy(1 / camera.scale, cx, cy, true);
}

export function focusNodeAt(node: SvgArtboardNode, targetScale?: number, animate = true) {
  const nextScale =
    typeof targetScale === 'number'
      ? Math.min(maxZoom, Math.max(minZoom, targetScale))
      : camera.scale;
  const cx = node.x + node.width / 2;
  const cy = node.y + node.height / 2;
  const insets = getStudioViewportInsets();
  const rightOffset = insets.right / 2;
  const verticalOffset = (insets.top - insets.bottom) / 2;
  const nextLeft = -cx * nextScale - rightOffset;
  const nextTop = -cy * nextScale + verticalOffset;
  animateCameraTo(nextLeft, nextTop, nextScale, animate ? 220 : 0);
}

export function fitBoxes(
  boxes: Array<{ x: number; y: number; width: number; height: number }>,
  animate = true
) {
  if (boxes.length === 0) {
    animateCameraTo(0, 0, 1, animate ? 200 : 0);
    return;
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const b of boxes) {
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.width);
    maxY = Math.max(maxY, b.y + b.height);
  }
  const contentW = Math.max(64, maxX - minX);
  const contentH = Math.max(64, maxY - minY);
  const insets = getStudioViewportInsets();
  const visibleW = Math.max(200, canvas.clientWidth - insets.right - insets.left);
  const visibleH = Math.max(180, canvas.clientHeight - insets.top - insets.bottom);
  const padX = Math.max(96, visibleW * 0.16);
  const padY = Math.max(96, visibleH * 0.18);
  const availW = Math.max(140, visibleW - padX);
  const availH = Math.max(140, visibleH - padY);
  const nextScale = Math.min(
    1.85,
    Math.max(minZoom, Math.min(availW / contentW, availH / contentH))
  );
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const nextLeft = -cx * nextScale - insets.right / 2;
  const nextTop = -cy * nextScale + (insets.top - insets.bottom) / 2;
  animateCameraTo(nextLeft, nextTop, nextScale, animate ? 240 : 0);
}

export function fitAllNodes(animate = true) {
  fitBoxes(getAllBoxes(), animate);
}
