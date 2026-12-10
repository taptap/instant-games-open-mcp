import type { SvgArtboardNode, SvgCanvasDocument } from '../model.js';
import { matchesBoardVersion } from '../boardWriteback.js';
import { pushSvgContentUndo, trackPendingSvgHistory } from './canvasSelection.js';
import { subscribeFrame } from './frameTicker.js';
import { SVG_ANCHOR_NAME } from '../boardWriteback.js';
import { getScopedOrigId, parsePivotCoords } from '../boardControls.js';
import { apiJson, showToast } from './api.js';
import { mergeServerCanvasResponse, runSerializedMutation } from './canvasPersistence.js';
import { renderAll } from './editorView.js';
import type { SvgTransformPoseTrack, TransformPoseValue } from '../tracksContract.js';
import {
  compileTimelineTracks,
  formatTrackDeltaTransform,
  sampleCompiledTracks,
} from '../trackSampler.js';
import { queryByOrigId } from './controlsRuntime.js';
import { runtimes, state, timelinePlayers } from './editorState.js';
import { world } from './editorDom.js';
import { normalizePoseValue } from './timelineDockUtils.js';

let anchorBoardId: string | undefined;
let anchorOverlay: SVGSVGElement | undefined;
let draggingAnchor = false;
let stopAnchorSync: (() => void) | undefined;
export const anchorGizmoEnabled = (nodeId: string) => anchorBoardId === nodeId;
export function setAnchorGizmoEnabled(nodeId: string, enabled: boolean) {
  anchorBoardId = enabled ? nodeId : undefined;
}

export function anchorPointFromClient(
  layer: SVGGraphicsElement,
  x: number,
  y: number
): [number, number] | undefined {
  const inverse = safeInvert(layer.getScreenCTM?.() ?? null);
  if (!inverse) return;
  return applyMatrixPoint(inverse, x, y);
}

export function syncAnchorGizmo(node: SvgArtboardNode | null) {
  if (draggingAnchor) return;
  stopAnchorSync?.();
  stopAnchorSync = undefined;
  anchorOverlay?.remove();
  anchorOverlay = undefined;
  if (!node || !anchorGizmoEnabled(node.id)) return;
  const artboard = world.querySelector('.artboard[data-node-id="' + node.id + '"] .artboard-frame');
  const runtime = runtimes.get(node.id);
  if (!artboard || !runtime) return;
  const overlay = document.createElementNS(SVG_NS, 'svg');
  overlay.classList.add('pose-gizmo-overlay', 'board-anchor-overlay');
  const { minX, minY, width, height } = node.viewBox;
  overlay.setAttribute('viewBox', [minX, minY, width, height].join(' '));
  artboard.append(overlay);
  anchorOverlay = overlay;
  const positionHandles: Array<(inverse: DOMMatrix) => void> = [];
  const size = Math.max(width, height) / 100;
  const canvasId = state.doc?.id;
  const readonly =
    !canvasId || node.locked || node.assembly || node.generationPending || node.repairTask;
  for (const layer of [
    runtime.svg,
    ...Array.from(runtime.svg.querySelectorAll<SVGGraphicsElement>('[data-orig-id], [id]')),
  ]) {
    const id = getScopedOrigId(layer);
    if (!id || layer.closest('defs, clipPath, mask, pattern, symbol, marker')) continue;

    for (const attr of Array.from(layer.attributes)) {
      const name =
        attr.name === 'data-pivot'
          ? 'pivot'
          : attr.name.startsWith('data-anchor-')
            ? attr.name.slice(12)
            : '';
      const point = parsePivotCoords(attr.value);
      if (!SVG_ANCHOR_NAME.test(name) || !point) continue;
      const handle = document.createElementNS(SVG_NS, 'circle');
      const title = document.createElementNS(SVG_NS, 'title');
      title.textContent = id + ' / ' + (name === 'pivot' ? '枢轴' : name);
      handle.append(title);
      handle.classList.add('board-anchor-handle');
      handle.setAttribute('r', String(size));
      let pointer: number | undefined;
      let draft: [number, number] | undefined;
      let mappedX: number | undefined;
      let mappedY: number | undefined;
      const place = (inverse: DOMMatrix) => {
        const screen = layer.getScreenCTM?.();
        const display = screen ? '' : 'none';
        if (handle.style.display !== display) handle.style.display = display;
        if (!screen) return;
        const [x, y] = applyMatrixPoint(inverse, ...applyMatrixPoint(screen, ...(draft ?? point)));
        if (mappedX !== x || mappedY !== y) {
          mappedX = x;
          mappedY = y;
          handle.setAttribute('cx', String(x));
          handle.setAttribute('cy', String(y));
        }
      };
      positionHandles.push(place);
      if (!readonly) {
        handle.classList.add('is-editable');
        const version = {
          expectedMutationRevision: node.mutationRevision ?? 0,
          expectedContentHash: node.contentHash,
        };
        let startClient: [number, number] | undefined;
        handle.addEventListener('pointerdown', (event) => {
          if (event.button !== 0 || draggingAnchor) return;
          event.stopPropagation();
          event.preventDefault();
          const current = state.doc?.nodes.find((board) => board.id === node.id);
          if (
            !current ||
            state.doc?.id !== canvasId ||
            !matchesBoardVersion(current, version) ||
            runtime.svg.getAttribute('data-rendered-content-hash') !== node.contentHash ||
            !anchorPointFromClient(layer, event.clientX, event.clientY)
          )
            return;
          startClient = [event.clientX, event.clientY];
          pointer = event.pointerId;
          draggingAnchor = true;
          handle.setPointerCapture(pointer);
        });
        handle.addEventListener('pointermove', (event) => {
          if (pointer !== event.pointerId) return;
          draft = anchorPointFromClient(layer, event.clientX, event.clientY);
          const inverse = safeInvert(overlay.getScreenCTM());
          if (inverse) place(inverse);
        });
        const cancel = () => {
          if (pointer === undefined) return;
          pointer = undefined;
          draggingAnchor = false;
          draft = undefined;
          const inverse = safeInvert(overlay.getScreenCTM());
          if (inverse) place(inverse);
        };
        handle.addEventListener('lostpointercapture', cancel);
        handle.addEventListener('pointercancel', cancel);
        handle.addEventListener('pointerup', (event) => {
          if (pointer !== event.pointerId) return;
          const moved = startClient?.[0] !== event.clientX || startClient?.[1] !== event.clientY;
          const next = moved
            ? anchorPointFromClient(layer, event.clientX, event.clientY)
            : undefined;
          cancel();
          if (!next || (next[0] === point[0] && next[1] === point[1])) return;
          const initSeq = ++state.historySeq;
          const saving = runSerializedMutation(canvasId, '保存画板锚点…', async () => {
            const res = await apiJson<{
              canvas: SvgCanvasDocument;
              node: SvgArtboardNode;
              beforeXml: string;
              afterXml: string;
              beforeSpec?: SvgArtboardNode['spec'];
            }>(
              '/canvases/' +
                encodeURIComponent(canvasId) +
                '/artboards/' +
                encodeURIComponent(node.id) +
                '/layers/set-anchors',
              {
                method: 'POST',
                body: JSON.stringify({ ...version, anchors: [{ layerId: id, name, point: next }] }),
              }
            );
            if (state.doc?.id !== canvasId) return;
            mergeServerCanvasResponse(res.canvas, { updatedNodeIds: [node.id] });
            pushSvgContentUndo(
              canvasId,
              node.id,
              res.beforeXml,
              res.afterXml,
              res.beforeSpec,
              res.node.spec,
              initSeq
            );
            renderAll();
          });
          trackPendingSvgHistory(canvasId, saving);
          void saving.catch((error: unknown) => {
            showToast((error as Error).message, 'error');
          });
        });
      }
      overlay.append(handle);
    }
  }
  if (!positionHandles.length) return;
  const syncPositions = () => {
    if (!overlay.isConnected) {
      stopAnchorSync?.();
      stopAnchorSync = undefined;
      draggingAnchor = false;
      return;
    }
    const inverse = safeInvert(overlay.getScreenCTM());
    if (inverse) for (const place of positionHandles) place(inverse);
  };
  syncPositions();
  stopAnchorSync = subscribeFrame('board-anchor-overlay', syncPositions);
}

const SVG_NS = 'http://www.w3.org/2000/svg';

export interface PoseGizmoOptions {
  node: SvgArtboardNode;
  track: SvgTransformPoseTrack | null;
  activeKeyIndex: number | null;
  playheadMs: number;
  autoKey: boolean;
  ghosting: boolean;
  locked: boolean;
  onSelectKeyAt: (trackId: string, keyIndex: number) => void;
  onLivePosePreview: (trackId: string, pose: TransformPoseValue) => void;
  onCommitPose: (
    trackId: string,
    targetAtMs: number,
    pose: TransformPoseValue,
    insertNew: boolean
  ) => void;
}

function hasExplicitPivot(el: Element | null, track: SvgTransformPoseTrack): boolean {
  if (Array.isArray(track.pivot) && track.pivot.length === 2) {
    return Number.isFinite(track.pivot[0]) && Number.isFinite(track.pivot[1]);
  }
  const attr = el?.getAttribute('data-pivot');
  if (!attr) return false;
  const parts = attr
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  return parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1]);
}

function parsePivotAttr(el: Element | null, track: SvgTransformPoseTrack): [number, number] {
  if (Array.isArray(track.pivot) && track.pivot.length === 2) {
    return [track.pivot[0], track.pivot[1]];
  }
  const attr = el?.getAttribute('data-pivot');
  if (attr) {
    const parts = attr
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
      return [parts[0], parts[1]];
    }
  }
  if (el && 'getBBox' in el && typeof (el as SVGGraphicsElement).getBBox === 'function') {
    try {
      const b = (el as SVGGraphicsElement).getBBox();
      if (b.width > 0 || b.height > 0) return [b.x + b.width / 2, b.y + b.height / 2];
    } catch {
      /* ignore */
    }
  }
  return [0, 0];
}

function stripIdsRecursively(el: Element) {
  el.removeAttribute('id');
  el.removeAttribute('data-orig-id');
  el.removeAttribute('data-qa-highlight');
  for (const child of Array.from(el.children)) {
    stripIdsRecursively(child);
  }
}

function buildDeltaMatrix(pose: TransformPoseValue, pivot: [number, number]): DOMMatrix | null {
  if (typeof DOMMatrix === 'undefined') return null;
  const [dx, dy] = pose.translate ?? [0, 0];
  const [px, py] = pivot;
  const deg = pose.rotateDeg ?? 0;
  const [sx, sy] = pose.scale ?? [1, 1];
  if (Math.abs(sx) < 1e-6 || Math.abs(sy) < 1e-6) return null;
  return new DOMMatrix()
    .translate(dx, dy)
    .translate(px, py)
    .rotate(deg)
    .scale(sx, sy)
    .translate(-px, -py);
}

function toDomMatrix(m: DOMMatrix | SVGMatrix | null | undefined): DOMMatrix | null {
  if (!m || typeof DOMMatrix === 'undefined') return null;
  return new DOMMatrix([m.a, m.b, m.c, m.d, m.e, m.f]);
}

function safeInvert(m: DOMMatrix | null): DOMMatrix | null {
  if (!m) return null;
  const det = m.a * m.d - m.b * m.c;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-9) return null;
  try {
    return m.inverse();
  } catch {
    return null;
  }
}

function applyMatrixPoint(m: DOMMatrix | null, x: number, y: number): [number, number] {
  if (!m) return [x, y];
  return [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f];
}

export function createPoseGizmoController() {
  let mountedNodeId: string | null = null;
  let overlaySvg: SVGSVGElement | null = null;
  let hudEl: HTMLDivElement | null = null;
  let ghostGroup: SVGGElement | null = null;
  let draggingNow = false;
  let activePointerId: number | null = null;

  const clearGhost = () => {
    if (ghostGroup) {
      ghostGroup.remove();
      ghostGroup = null;
    }
  };

  const unmount = () => {
    draggingNow = false;
    activePointerId = null;
    clearGhost();
    if (overlaySvg) {
      overlaySvg.remove();
      overlaySvg = null;
    }
    if (hudEl) {
      hudEl.remove();
      hudEl = null;
    }
    mountedNodeId = null;
  };

  const updateGhosting = (
    node: SvgArtboardNode,
    track: SvgTransformPoseTrack | null,
    playheadMs: number,
    enabled: boolean
  ) => {
    clearGhost();
    if (!enabled || !track || track.keys.length < 2) return;
    const rt = runtimes.get(node.id);
    if (!rt) return;
    const targetEl = queryByOrigId(rt.svg, track.targetId);
    if (!targetEl) return;
    const pivot = parsePivotAttr(targetEl, track);
    const baseTransform = rt.trackAdapter?.getBaseTransform?.(track.targetId) ?? '';

    let prevKey = null as SvgTransformPoseTrack['keys'][number] | null;
    let nextKey = null as SvgTransformPoseTrack['keys'][number] | null;
    for (const k of track.keys) {
      if (k.atMs < playheadMs - 4) prevKey = k;
      else if (k.atMs > playheadMs + 4 && !nextKey) nextKey = k;
    }
    if (!prevKey && !nextKey) return;

    const g = document.createElementNS(SVG_NS, 'g');
    g.setAttribute('data-pose-ghost-layer', 'true');
    g.setAttribute('pointer-events', 'none');

    const appendClone = (pose: TransformPoseValue, color: string, opacity: number) => {
      const clone = targetEl.cloneNode(true) as Element;
      stripIdsRecursively(clone);
      const delta = formatTrackDeltaTransform(pose, pivot);
      const combined = [baseTransform, delta].filter(Boolean).join(' ');
      if (combined) clone.setAttribute('transform', combined);
      else clone.removeAttribute('transform');
      clone.setAttribute('opacity', String(opacity));
      clone.setAttribute('style', `filter: drop-shadow(0 0 1.2px ${color}); pointer-events: none;`);
      g.append(clone);
    };

    if (prevKey) appendClone(prevKey.value, '#4c8df6', 0.28);
    if (nextKey) appendClone(nextKey.value, '#c9a25e', 0.26);

    // Mount inside targetEl's parent so ancestor transforms, flips, and clips match 1:1
    if (targetEl.parentNode) {
      targetEl.parentNode.insertBefore(g, targetEl);
    } else {
      rt.svg.append(g);
    }
    ghostGroup = g;
  };

  const sync = (opts: PoseGizmoOptions) => {
    if (draggingNow) return;
    const { node, track, activeKeyIndex, playheadMs, autoKey, ghosting, locked } = opts;

    if (!track) {
      unmount();
      return;
    }

    const artboardEl = world.querySelector<HTMLElement>(`.artboard[data-node-id="${node.id}"]`);
    const frameEl = artboardEl?.querySelector<HTMLElement>('.artboard-frame');
    const rt = runtimes.get(node.id);
    if (!frameEl || !rt) {
      unmount();
      return;
    }

    updateGhosting(node, track, playheadMs, ghosting);

    const targetEl = queryByOrigId(rt.svg, track.targetId);
    const pivot = parsePivotAttr(targetEl, track);
    const canRotateOrScale = hasExplicitPivot(targetEl, track);
    const vb = node.viewBox;

    if (mountedNodeId !== node.id || !overlaySvg || overlaySvg.parentElement !== frameEl) {
      unmount();
      mountedNodeId = node.id;
      overlaySvg = document.createElementNS(SVG_NS, 'svg');
      overlaySvg.setAttribute('class', 'pose-gizmo-overlay');
      hudEl = document.createElement('div');
      hudEl.className = 'pose-gizmo-hud';
      hudEl.hidden = true;
      frameEl.append(overlaySvg, hudEl);
      updateGhosting(node, track, playheadMs, ghosting);
    }

    overlaySvg.setAttribute('viewBox', `${vb.minX} ${vb.minY} ${vb.width} ${vb.height}`);
    overlaySvg.replaceChildren();

    const unitScale = Math.max(vb.width, vb.height) / 320;
    const strokeW = 1.4 * unitScale;

    const compiled = compileTimelineTracks({ timeline: { tracks: [track] } });
    const sampledNow =
      sampleCompiledTracks(compiled, playheadMs).elements[track.targetId]?.deltaTransform ?? {};
    const curPose: TransformPoseValue = {
      translate: sampledNow.translate ? [sampledNow.translate[0], sampledNow.translate[1]] : [0, 0],
      rotateDeg: sampledNow.rotateDeg ?? 0,
      scale: sampledNow.scale ? [sampledNow.scale[0], sampledNow.scale[1]] : [1, 1],
    };

    // Resolve exact transform between targetEl's delta-local space (where pivot + translate live)
    // and both screen coordinates and overlaySvg viewBox coordinates.
    const resolveSpaceMatrices = () => {
      const overlayCtm = toDomMatrix(overlaySvg?.getScreenCTM?.());
      const invOverlay = safeInvert(overlayCtm);
      let localToScreen: DOMMatrix | null = null;
      const targetGraphics = targetEl as SVGGraphicsElement | null;
      const targetCtm = toDomMatrix(targetGraphics?.getScreenCTM?.());
      const deltaInv = safeInvert(buildDeltaMatrix(curPose, pivot));
      if (targetCtm && deltaInv) {
        localToScreen = targetCtm.multiply(deltaInv);
      } else {
        const parentGraphics = targetEl?.parentElement as SVGGraphicsElement | null;
        localToScreen =
          toDomMatrix(parentGraphics?.getScreenCTM?.()) ??
          toDomMatrix(rt.svg.getScreenCTM?.()) ??
          overlayCtm;
      }
      const screenToLocal = safeInvert(localToScreen);
      const localToOverlay =
        invOverlay && localToScreen ? invOverlay.multiply(localToScreen) : null;
      return { localToScreen, screenToLocal, localToOverlay };
    };

    const initialSpace = resolveSpaceMatrices();
    const localToOverlayPt = (lx: number, ly: number): [number, number] =>
      applyMatrixPoint(initialSpace.localToOverlay, lx, ly);

    if (track.keys.length >= 2) {
      const startMs = track.keys[0].atMs;
      const endMs = track.keys[track.keys.length - 1].atMs;
      const steps = 24;
      const pts: Array<[number, number]> = [];
      let totalMove = 0;
      for (let i = 0; i <= steps; i += 1) {
        const t = startMs + ((endMs - startMs) * i) / steps;
        const p = sampleCompiledTracks(compiled, t).elements[track.targetId]?.deltaTransform;
        const [x, y] = localToOverlayPt(
          pivot[0] + (p?.translate?.[0] ?? 0),
          pivot[1] + (p?.translate?.[1] ?? 0)
        );
        if (pts.length > 0) {
          totalMove += Math.hypot(x - pts[pts.length - 1][0], y - pts[pts.length - 1][1]);
        }
        pts.push([x, y]);
      }

      if (totalMove > 0.5) {
        const path = document.createElementNS(SVG_NS, 'path');
        path.setAttribute(
          'd',
          pts
            .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt[0].toFixed(2)} ${pt[1].toFixed(2)}`)
            .join(' ')
        );
        path.setAttribute('class', 'pose-motion-path');
        path.setAttribute('stroke-width', String(strokeW));
        path.setAttribute('stroke-dasharray', `${4 * unitScale} ${3 * unitScale}`);
        overlaySvg.append(path);
      }

      track.keys.forEach((k, idx) => {
        const [kx, ky] = localToOverlayPt(
          pivot[0] + (k.value.translate?.[0] ?? 0),
          pivot[1] + (k.value.translate?.[1] ?? 0)
        );
        const dot = document.createElementNS(SVG_NS, 'circle');
        dot.setAttribute('cx', kx.toFixed(2));
        dot.setAttribute('cy', ky.toFixed(2));
        dot.setAttribute('r', String((idx === activeKeyIndex ? 4.8 : 3.4) * unitScale));
        dot.setAttribute('class', 'pose-path-key-dot');
        dot.dataset.active = String(idx === activeKeyIndex);
        dot.setAttribute('stroke-width', String(1.2 * unitScale));
        const tip = document.createElementNS(SVG_NS, 'title');
        tip.textContent = `关键帧 #${idx + 1} @ ${Math.round(k.atMs)}ms（点击跳转）`;
        dot.append(tip);
        dot.addEventListener('pointerdown', (ev) => {
          ev.stopPropagation();
          ev.preventDefault();
          opts.onSelectKeyAt(track.id, idx);
        });
        overlaySvg!.append(dot);
      });
    }

    const localCenterX = pivot[0] + curPose.translate![0];
    const localCenterY = pivot[1] + curPose.translate![1];
    const [cx, cy] = localToOverlayPt(localCenterX, localCenterY);
    const rotRad = ((curPose.rotateDeg ?? 0) * Math.PI) / 180;
    const ringR = 26 * unitScale;

    const ring = document.createElementNS(SVG_NS, 'circle');
    ring.setAttribute('cx', cx.toFixed(2));
    ring.setAttribute('cy', cy.toFixed(2));
    ring.setAttribute('r', String(ringR));
    ring.setAttribute('class', 'pose-gizmo-ring');
    ring.setAttribute('stroke-width', String(1.3 * unitScale));

    const moveKnob = document.createElementNS(SVG_NS, 'circle');
    moveKnob.setAttribute('cx', cx.toFixed(2));
    moveKnob.setAttribute('cy', cy.toFixed(2));
    moveKnob.setAttribute('r', String(7 * unitScale));
    moveKnob.setAttribute('class', 'pose-gizmo-handle pose-gizmo-move');
    moveKnob.setAttribute('stroke-width', String(1.6 * unitScale));
    const moveTitle = document.createElementNS(SVG_NS, 'title');
    moveTitle.textContent = canRotateOrScale
      ? '拖动修改位移 X/Y（按住 Shift 锁轴）'
      : '拖动修改位移 X/Y（未设置枢轴，旋转/缩放已隐藏）';
    moveKnob.append(moveTitle);

    let rotStem: SVGLineElement | null = null;
    let rotKnob: SVGCircleElement | null = null;
    let scaleKnob: SVGRectElement | null = null;

    if (canRotateOrScale) {
      const rotHandleX = cx + Math.sin(rotRad) * ringR;
      const rotHandleY = cy - Math.cos(rotRad) * ringR;
      rotStem = document.createElementNS(SVG_NS, 'line');
      rotStem.setAttribute('x1', cx.toFixed(2));
      rotStem.setAttribute('y1', cy.toFixed(2));
      rotStem.setAttribute('x2', rotHandleX.toFixed(2));
      rotStem.setAttribute('y2', rotHandleY.toFixed(2));
      rotStem.setAttribute('class', 'pose-gizmo-stem');
      rotStem.setAttribute('stroke-width', String(1.2 * unitScale));

      rotKnob = document.createElementNS(SVG_NS, 'circle');
      rotKnob.setAttribute('cx', rotHandleX.toFixed(2));
      rotKnob.setAttribute('cy', rotHandleY.toFixed(2));
      rotKnob.setAttribute('r', String(5.2 * unitScale));
      rotKnob.setAttribute('class', 'pose-gizmo-handle pose-gizmo-rot');
      rotKnob.setAttribute('stroke-width', String(1.4 * unitScale));
      const rotTitle = document.createElementNS(SVG_NS, 'title');
      rotTitle.textContent = '拖动旋转（按住 Shift 每 15° 吸附）';
      rotKnob.append(rotTitle);

      const scaleDist = ringR * 1.15;
      const scaleX = cx + Math.cos(Math.PI / 4 + rotRad) * scaleDist;
      const scaleY = cy + Math.sin(Math.PI / 4 + rotRad) * scaleDist;
      scaleKnob = document.createElementNS(SVG_NS, 'rect');
      const sq = 7.6 * unitScale;
      scaleKnob.setAttribute('x', (scaleX - sq / 2).toFixed(2));
      scaleKnob.setAttribute('y', (scaleY - sq / 2).toFixed(2));
      scaleKnob.setAttribute('width', sq.toFixed(2));
      scaleKnob.setAttribute('height', sq.toFixed(2));
      scaleKnob.setAttribute('rx', String(1.5 * unitScale));
      scaleKnob.setAttribute('class', 'pose-gizmo-handle pose-gizmo-scale');
      scaleKnob.setAttribute('stroke-width', String(1.3 * unitScale));
      const scaleTitle = document.createElementNS(SVG_NS, 'title');
      scaleTitle.textContent = '拖动等比缩放（按住 Alt 非等比缩放）';
      scaleKnob.append(scaleTitle);
    }

    const clientToLocal = (
      clientX: number,
      clientY: number,
      screenToLocal: DOMMatrix | null
    ): [number, number] => {
      if (screenToLocal) return applyMatrixPoint(screenToLocal, clientX, clientY);
      const rect = overlaySvg!.getBoundingClientRect();
      const x = vb.minX + ((clientX - rect.left) / Math.max(1, rect.width)) * vb.width;
      const y = vb.minY + ((clientY - rect.top) / Math.max(1, rect.height)) * vb.height;
      return [x, y];
    };

    const resolveTargetTiming = (): { atMs: number; insertNew: boolean } => {
      const exactIdx = track.keys.findIndex((k) => Math.abs(k.atMs - playheadMs) <= 8);
      if (exactIdx >= 0) return { atMs: track.keys[exactIdx].atMs, insertNew: false };
      if (autoKey) return { atMs: Math.max(0, Math.round(playheadMs)), insertNew: true };
      if (activeKeyIndex !== null && track.keys[activeKeyIndex]) {
        return { atMs: track.keys[activeKeyIndex].atMs, insertNew: false };
      }
      let best = track.keys[0]?.atMs ?? 0;
      let bestDist = Infinity;
      for (const k of track.keys) {
        const d = Math.abs(k.atMs - playheadMs);
        if (d < bestDist) {
          bestDist = d;
          best = k.atMs;
        }
      }
      return { atMs: best, insertNew: false };
    };

    const showHud = (text: string) => {
      if (!hudEl) return;
      hudEl.textContent = text;
      hudEl.hidden = false;
    };
    const hideHud = () => {
      if (hudEl) hudEl.hidden = true;
    };

    const bindGizmoDrag = (handle: Element, mode: 'move' | 'rotate' | 'scale') => {
      if (locked) return;
      let startLocal: [number, number] = [0, 0];
      let dragSpace = initialSpace;
      let startPose: TransformPoseValue = structuredClone(curPose);
      let draftPose: TransformPoseValue = structuredClone(curPose);
      let moved = false;

      handle.addEventListener('pointerdown', (ev) => {
        const pe = ev as PointerEvent;
        if (pe.button !== 0 || draggingNow) return;
        pe.preventDefault();
        pe.stopPropagation();
        draggingNow = true;
        activePointerId = pe.pointerId;
        moved = false;
        dragSpace = resolveSpaceMatrices();
        startLocal = clientToLocal(pe.clientX, pe.clientY, dragSpace.screenToLocal);
        startPose = structuredClone(curPose);
        draftPose = structuredClone(curPose);
        const player = timelinePlayers.get(node.id);
        if (player?.playing) player.toggle();
        try {
          handle.setPointerCapture(pe.pointerId);
        } catch {
          /* ignore */
        }
      });

      handle.addEventListener('pointermove', (ev) => {
        const pe = ev as PointerEvent;
        if (!draggingNow || pe.pointerId !== activePointerId) return;
        pe.stopPropagation();
        const curLocal = clientToLocal(pe.clientX, pe.clientY, dragSpace.screenToLocal);
        const dx = curLocal[0] - startLocal[0];
        const dy = curLocal[1] - startLocal[1];
        if (!moved && Math.hypot(dx, dy) < 0.8 * unitScale) return;
        moved = true;

        if (mode === 'move') {
          let nx = (startPose.translate?.[0] ?? 0) + dx;
          let ny = (startPose.translate?.[1] ?? 0) + dy;
          if (pe.shiftKey) {
            if (Math.abs(dx) >= Math.abs(dy)) ny = startPose.translate?.[1] ?? 0;
            else nx = startPose.translate?.[0] ?? 0;
          }
          draftPose = {
            ...startPose,
            translate: [Math.round(nx * 10) / 10, Math.round(ny * 10) / 10],
          };
          const [ncx, ncy] = applyMatrixPoint(
            dragSpace.localToOverlay,
            pivot[0] + draftPose.translate![0],
            pivot[1] + draftPose.translate![1]
          );
          moveKnob.setAttribute('cx', ncx.toFixed(2));
          moveKnob.setAttribute('cy', ncy.toFixed(2));
          ring.setAttribute('cx', ncx.toFixed(2));
          ring.setAttribute('cy', ncy.toFixed(2));
          showHud(`位移 X ${draftPose.translate![0]} · Y ${draftPose.translate![1]}`);
        } else if (mode === 'rotate') {
          const pcx = pivot[0] + (startPose.translate?.[0] ?? 0);
          const pcy = pivot[1] + (startPose.translate?.[1] ?? 0);
          const a0 = Math.atan2(startLocal[0] - pcx, -(startLocal[1] - pcy));
          const a1 = Math.atan2(curLocal[0] - pcx, -(curLocal[1] - pcy));
          let deg = (startPose.rotateDeg ?? 0) + ((a1 - a0) * 180) / Math.PI;
          if (pe.shiftKey) deg = Math.round(deg / 15) * 15;
          else deg = Math.round(deg * 10) / 10;
          draftPose = { ...startPose, rotateDeg: deg };
          const r = (deg * Math.PI) / 180;
          const rx = cx + Math.sin(r) * ringR;
          const ry = cy - Math.cos(r) * ringR;
          rotKnob?.setAttribute('cx', rx.toFixed(2));
          rotKnob?.setAttribute('cy', ry.toFixed(2));
          rotStem?.setAttribute('x2', rx.toFixed(2));
          rotStem?.setAttribute('y2', ry.toFixed(2));
          showHud(`旋转 ${deg}°`);
        } else {
          const pcx = pivot[0] + (startPose.translate?.[0] ?? 0);
          const pcy = pivot[1] + (startPose.translate?.[1] ?? 0);
          const d0 = Math.max(4, Math.hypot(startLocal[0] - pcx, startLocal[1] - pcy));
          const d1 = Math.max(2, Math.hypot(curLocal[0] - pcx, curLocal[1] - pcy));
          const ratio = d1 / d0;
          const bsx = startPose.scale?.[0] ?? 1;
          const bsy = startPose.scale?.[1] ?? 1;
          const signX = bsx < 0 ? -1 : 1;
          const signY = bsy < 0 ? -1 : 1;
          let sx =
            signX * Math.max(0.1, Math.min(8, Math.round(Math.abs(bsx) * ratio * 100) / 100));
          let sy =
            signY * Math.max(0.1, Math.min(8, Math.round(Math.abs(bsy) * ratio * 100) / 100));
          if (pe.altKey) {
            const rx = Math.abs(curLocal[0] - pcx) / Math.max(4, Math.abs(startLocal[0] - pcx));
            const ry = Math.abs(curLocal[1] - pcy) / Math.max(4, Math.abs(startLocal[1] - pcy));
            sx = signX * Math.max(0.1, Math.min(8, Math.round(Math.abs(bsx) * rx * 100) / 100));
            sy = signY * Math.max(0.1, Math.min(8, Math.round(Math.abs(bsy) * ry * 100) / 100));
          }
          draftPose = { ...startPose, scale: [sx, sy] };
          showHud(`缩放 ${sx}×${sy}`);
        }

        if (targetEl) {
          const baseT = rt.trackAdapter?.getBaseTransform?.(track.targetId) ?? '';
          const delta = formatTrackDeltaTransform(draftPose, pivot);
          const combined = [baseT, delta].filter(Boolean).join(' ');
          if (combined) targetEl.setAttribute('transform', combined);
          else targetEl.removeAttribute('transform');
          rt.trackAdapter?.invalidateCache();
        }
        opts.onLivePosePreview(track.id, normalizePoseValue(draftPose));
      });

      handle.addEventListener('pointerup', (ev) => {
        const pe = ev as PointerEvent;
        if (!draggingNow || pe.pointerId !== activePointerId) return;
        pe.stopPropagation();
        draggingNow = false;
        activePointerId = null;
        hideHud();
        if (!moved) return;
        const timing = resolveTargetTiming();
        opts.onCommitPose(track.id, timing.atMs, normalizePoseValue(draftPose), timing.insertNew);
      });

      const cancelDrag = (ev: Event) => {
        const pe = ev as PointerEvent;
        if (!draggingNow || (pe.pointerId !== undefined && pe.pointerId !== activePointerId))
          return;
        ev.stopPropagation();
        draggingNow = false;
        activePointerId = null;
        hideHud();
        rt.trackAdapter?.invalidateCache();
        rt.trackAdapter?.applyAt(playheadMs);
        sync(opts);
      };
      handle.addEventListener('pointercancel', cancelDrag);
      handle.addEventListener('lostpointercapture', cancelDrag);
    };

    bindGizmoDrag(moveKnob, 'move');
    if (rotKnob) bindGizmoDrag(rotKnob, 'rotate');
    if (scaleKnob) bindGizmoDrag(scaleKnob, 'scale');

    overlaySvg.append(ring);
    if (rotStem) overlaySvg.append(rotStem);
    if (rotKnob) overlaySvg.append(rotKnob);
    if (scaleKnob) overlaySvg.append(scaleKnob);
    overlaySvg.append(moveKnob);
  };

  return {
    sync,
    unmount,
    isDragging: () => draggingNow,
  };
}
