import type {
  SvgArtboardNode,
  SvgCanvasDocument,
  SvgCanvasEdge,
  SvgEdgeSide,
  SvgWorldRect,
} from '../model.js';
import {
  camera,
  ensureEdges,
  makeItemId,
  selectedIds,
  setSingleSelection,
  state,
} from './editorState.js';
import { canvas, world } from './editorDom.js';
import { getAllBoxes, getGroupBoundingBox, pushUndoSnapshot } from './canvasSelection.js';
import {
  ensureCanvas,
  mergeServerCanvasResponse,
  queueSave,
  runSerializedMutation,
} from './canvasPersistence.js';
import { apiJson, setStatus, showToast } from './api.js';
import {
  buildBezierCurveBetweenPoints,
  collectConnectedChainEdgeIds,
  computeEdgeCurve,
  computeFrameSideAnchor,
  oppositeEdgeSide,
  pickNaturalEdgeSides,
  pickNearestEdgeSide,
} from './wireGeometry.js';
import { renderAll, syncSelectionDom } from './editorView.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function ensureWiresDom(): { svgLayer: SVGSVGElement; uiLayer: HTMLElement } {
  let svgLayer = world.querySelector<SVGSVGElement>('#wires-layer');
  if (!svgLayer) {
    svgLayer = document.createElementNS(SVG_NS, 'svg');
    svgLayer.id = 'wires-layer';
    svgLayer.setAttribute('class', 'wires-layer');
    svgLayer.setAttribute('aria-hidden', 'true');
    world.insertBefore(svgLayer, world.firstChild);
  }
  let uiLayer = world.querySelector<HTMLElement>('#wires-ui');
  if (!uiLayer) {
    uiLayer = document.createElement('div');
    uiLayer.id = 'wires-ui';
    uiLayer.className = 'wires-ui';
    world.append(uiLayer);
  }
  return { svgLayer, uiLayer };
}

export function isConnectableBox(box: { kind: 'node' | 'item'; item?: { type: string } }): boolean {
  if (box.kind === 'node') return true;
  const t = box.item?.type;
  return t === 'image' || t === 'sandbox' || t === 'note' || t === 'frame';
}

export function getConnectableRectById(id: string): SvgWorldRect | null {
  const box = getAllBoxes().find((b) => b.id === id);
  if (box) return box;
  return getGroupBoundingBox(id);
}

export function attachConnectionPorts(hostEl: HTMLElement, objectId: string) {
  if (hostEl.querySelector('.wire-port')) return;
  for (const side of ['top', 'right', 'bottom', 'left'] as const) {
    const port = document.createElement('button');
    port.type = 'button';
    port.className = 'wire-port';
    port.dataset.side = side;
    port.dataset.portOwner = objectId;
    port.tabIndex = -1;
    port.setAttribute(
      'aria-label',
      side === 'right' ? '拖出连线或衍生新画板' : `从${side}侧拖出连线`
    );
    port.dataset.tooltip =
      side === 'right'
        ? '拖拽连接目标，或拖至空白处衍生新画板'
        : '拖拽连接目标（支持上下左右 4 向）';
    if (side === 'right') {
      port.textContent = '+';
    }
    hostEl.append(port);
  }
}

const ALL_WIRE_SIDES: readonly SvgEdgeSide[] = ['top', 'right', 'bottom', 'left'];

export function findConnectableTargetAt(
  wx: number,
  wy: number,
  excludeId: string
): { id: string; box: SvgWorldRect; side: SvgEdgeSide } | null {
  const boxes = getAllBoxes();
  const portSnapRadius = 15 / Math.max(0.25, camera.scale);
  const allCandidates: Array<{ id: string; box: SvgWorldRect; tier: number }> = [];
  for (let i = boxes.length - 1; i >= 0; i -= 1) {
    const b = boxes[i];
    if (b.id === excludeId || !isConnectableBox(b)) continue;
    allCandidates.push({ id: b.id, box: b, tier: b.item?.type === 'frame' ? 1 : 0 });
  }
  for (const grp of state.doc?.groups || []) {
    if (grp.id === excludeId) continue;
    const gb = getGroupBoundingBox(grp.id);
    if (gb) allCandidates.push({ id: grp.id, box: gb, tier: 2 });
  }

  // Pass 1: Direct hit on any visible 4-side port anchor wins immediately (so container ports are never stolen)
  let bestPortHit: { id: string; box: SvgWorldRect; side: SvgEdgeSide; dist: number } | null = null;
  for (const c of allCandidates) {
    for (const side of ALL_WIRE_SIDES) {
      const anchor = computeFrameSideAnchor(c.box, side);
      const dist = Math.hypot(wx - anchor.x, wy - anchor.y);
      if (dist <= portSnapRadius && (!bestPortHit || dist < bestPortHit.dist)) {
        bestPortHit = { id: c.id, box: c.box, side, dist };
      }
    }
  }
  if (bestPortHit) {
    return { id: bestPortHit.id, box: bestPortHit.box, side: bestPortHit.side };
  }

  // Pass 2: Box hit ordered by tier (concrete board/card > frame > group envelope), nearest edge segment
  const pad = 12;
  for (const tier of [0, 1, 2]) {
    for (const c of allCandidates) {
      if (c.tier !== tier) continue;
      if (
        wx >= c.box.x - pad &&
        wx <= c.box.x + c.box.width + pad &&
        wy >= c.box.y - pad &&
        wy <= c.box.y + c.box.height + pad
      ) {
        return { id: c.id, box: c.box, side: pickNearestEdgeSide(c.box, { x: wx, y: wy }) };
      }
    }
  }
  return null;
}

export function pruneDanglingEdges() {
  if (!state.doc?.edges?.length) return;
  const valid = new Set<string>([
    ...state.doc.nodes.map((n) => n.id),
    ...(state.doc.items || []).map((i) => i.id),
    ...(state.doc.groups || []).map((g) => g.id),
  ]);
  state.doc.edges = state.doc.edges.filter(
    (e) => e.fromId !== e.toId && valid.has(e.fromId) && valid.has(e.toId)
  );
}

export function connectCanvasNodes(
  fromId: string,
  toId: string,
  options: { fromSide?: SvgEdgeSide; toSide?: SvgEdgeSide; label?: string } = {}
): SvgCanvasEdge | null {
  if (!state.doc || fromId === toId) return null;
  const edges = ensureEdges();
  const existing = edges.find((e) => e.fromId === fromId && e.toId === toId);
  if (existing) {
    if (options.fromSide) existing.fromSide = options.fromSide;
    if (options.toSide) existing.toSide = options.toSide;
    if (options.label !== undefined) existing.label = options.label;
    renderWires();
    queueSave();
    return existing;
  }
  pushUndoSnapshot();
  const edge: SvgCanvasEdge = {
    id: makeItemId('edge'),
    fromId,
    toId,
    ...(options.fromSide ? { fromSide: options.fromSide } : {}),
    ...(options.toSide ? { toSide: options.toSide } : {}),
    ...(options.label ? { label: options.label } : {}),
  };
  edges.push(edge);
  renderWires();
  queueSave();
  showToast('已建立连线');
  return edge;
}

export function removeCanvasEdge(edgeId: string) {
  if (!state.doc?.edges?.length) return;
  const idx = state.doc.edges.findIndex((e) => e.id === edgeId);
  if (idx < 0) return;
  pushUndoSnapshot();
  state.doc.edges.splice(idx, 1);
  if (state.hoveredEdgeId === edgeId) state.hoveredEdgeId = undefined;
  if (state.editingEdgeId === edgeId) state.editingEdgeId = undefined;
  renderWires();
  queueSave();
  showToast('已断开连线');
}

async function spawnDerivedArtboardAndLink(
  fromId: string,
  fromSide: SvgEdgeSide,
  wx: number,
  wy: number
) {
  const doc = await ensureCanvas();
  const sourceBox = getAllBoxes().find((b) => b.id === fromId);
  const srcNode = sourceBox?.node;
  const width = srcNode ? srcNode.width : 280;
  const height = srcNode ? srcNode.height : 280;
  const vbW = srcNode ? srcNode.viewBox.width : width;
  const vbH = srcNode ? srcNode.viewBox.height : height;
  const vbMinX = srcNode ? srcNode.viewBox.minX : 0;
  const vbMinY = srcNode ? srcNode.viewBox.minY : 0;
  const x = Math.round(
    fromSide === 'left' ? wx - width : fromSide === 'right' ? wx : wx - width / 2
  );
  const y = Math.round(
    fromSide === 'top' ? wy - height : fromSide === 'bottom' ? wy : wy - height / 2
  );
  const baseTitle = srcNode?.title || sourceBox?.item?.type === 'image' ? '衍生画板' : '新建画板';
  const title = srcNode ? `${srcNode.title} · 衍生` : baseTitle;
  const blankSvg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vbMinX} ${vbMinY} ${vbW} ${vbH}">`,
    '  <g id="layer-1" data-label="图层 1"></g>',
    '</svg>',
    '',
  ].join('\n');

  const canvasId = doc.id;
  try {
    await runSerializedMutation(canvasId, '创建衍生画板…', async () => {
      if (!state.doc || state.doc.id !== canvasId) return;
      const result = await apiJson<{
        canvas: SvgCanvasDocument;
        node: SvgArtboardNode;
        edge?: SvgCanvasEdge;
      }>('/canvases/' + encodeURIComponent(canvasId) + '/artboards', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.slice(0, 100),
          x,
          y,
          width,
          height,
          content: blankSvg,
          expectedRevision: state.doc.revision,
          linkFrom: {
            fromId,
            fromSide,
            toSide: oppositeEdgeSide(fromSide),
          },
        }),
      });
      if (state.doc?.id !== canvasId) return;
      pushUndoSnapshot();
      mergeServerCanvasResponse(result.canvas, {
        addedNodeIds: [result.node.id],
        ...(result.edge ? { addedEdgeIds: [result.edge.id] } : {}),
      });
      setSingleSelection(result.node.id);
      renderAll();
      syncSelectionDom();
      setStatus(
        state.layoutDirty ? '存在待保存本地改动…' : '已保存到 ' + state.editorInfo.storageHint,
        state.layoutDirty ? 'saving' : 'saved'
      );
      showToast('已衍生新画板并建立连线');
    });
  } catch (err) {
    setStatus('衍生画板失败', 'error');
    showToast((err as Error).message || '衍生画板失败', 'error');
  }
}

export function updateWireDragPreview() {
  const { svgLayer } = ensureWiresDom();
  let previewGroup = svgLayer.querySelector<SVGGElement>('#wire-drag-preview');
  const drag = state.interaction?.kind === 'wire-drag' ? state.interaction : null;

  for (const prevSnap of Array.from(
    world.querySelectorAll<HTMLElement>('[data-wire-snap="true"]')
  )) {
    delete prevSnap.dataset.wireSnap;
  }

  if (!drag) {
    previewGroup?.remove();
    return;
  }

  const fromBox = getConnectableRectById(drag.fromId);
  if (!fromBox) {
    previewGroup?.remove();
    return;
  }

  if (!previewGroup) {
    previewGroup = document.createElementNS(SVG_NS, 'g');
    previewGroup.id = 'wire-drag-preview';
    previewGroup.setAttribute('class', 'wire-drag-preview');
    svgLayer.append(previewGroup);
  }

  const p0 = computeFrameSideAnchor(fromBox, drag.fromSide);
  let p1 = { x: drag.currentWorldX, y: drag.currentWorldY };
  let toSide: SvgEdgeSide = oppositeEdgeSide(drag.fromSide);

  if (drag.snapTargetId) {
    const tgtBox = getConnectableRectById(drag.snapTargetId);
    if (tgtBox) {
      const natural = pickNaturalEdgeSides(fromBox, tgtBox);
      toSide = drag.snapTargetSide ?? natural.toSide;
      p1 = computeFrameSideAnchor(tgtBox, toSide);
      const domEl =
        world.querySelector<HTMLElement>(
          `.artboard[data-node-id="${CSS.escape(drag.snapTargetId)}"]`
        ) ||
        world.querySelector<HTMLElement>(
          `.canvas-item[data-item-id="${CSS.escape(drag.snapTargetId)}"]`
        ) ||
        world.querySelector<HTMLElement>(
          `.group-envelope[data-group-id="${CSS.escape(drag.snapTargetId)}"]`
        );
      if (domEl) domEl.dataset.wireSnap = 'true';
    }
  }

  const curve = buildBezierCurveBetweenPoints(p0, drag.fromSide, p1, toSide);
  previewGroup.replaceChildren();
  const halo = document.createElementNS(SVG_NS, 'path');
  halo.setAttribute('d', curve.d);
  halo.setAttribute('class', 'wire-preview-halo');
  const stroke = document.createElementNS(SVG_NS, 'path');
  stroke.setAttribute('d', curve.d);
  stroke.setAttribute('class', 'wire-preview-stroke');
  const arrow = document.createElementNS(SVG_NS, 'polyline');
  arrow.setAttribute('points', curve.arrowPoints);
  arrow.setAttribute('class', 'wire-preview-arrow');
  previewGroup.append(halo, stroke, arrow);
}

export function finishWireDrag() {
  if (state.interaction?.kind !== 'wire-drag') return;
  const drag = state.interaction;
  state.interaction = undefined;
  canvas.toggleAttribute('data-wiring', false);
  updateWireDragPreview();

  if (drag.snapTargetId && drag.snapTargetId !== drag.fromId) {
    connectCanvasNodes(drag.fromId, drag.snapTargetId, {
      fromSide: drag.fromSide,
      toSide: drag.snapTargetSide,
    });
    return;
  }

  const dist = Math.hypot(
    drag.currentWorldX - drag.startWorldX,
    drag.currentWorldY - drag.startWorldY
  );
  if (dist >= 42) {
    void spawnDerivedArtboardAndLink(
      drag.fromId,
      drag.fromSide,
      drag.currentWorldX,
      drag.currentWorldY
    );
  }
}

let hoverClearTimer: number | undefined;

export function renderWires() {
  const { svgLayer, uiLayer } = ensureWiresDom();
  pruneDanglingEdges();
  const edges = state.doc?.edges ?? [];

  const preview = svgLayer.querySelector('#wire-drag-preview');
  svgLayer.replaceChildren();
  uiLayer.replaceChildren();
  if (preview) svgLayer.append(preview);

  for (const linked of Array.from(world.querySelectorAll<HTMLElement>('[data-wire-linked]'))) {
    delete linked.dataset.wireLinked;
  }

  if (edges.length === 0) return;

  if (state.hoveredEdgeId) {
    const hovered = edges.find((e) => e.id === state.hoveredEdgeId);
    if (hovered) {
      for (const endpointId of [hovered.fromId, hovered.toId]) {
        const el =
          world.querySelector<HTMLElement>(`.artboard[data-node-id="${CSS.escape(endpointId)}"]`) ||
          world.querySelector<HTMLElement>(
            `.canvas-item[data-item-id="${CSS.escape(endpointId)}"]`
          );
        if (el) el.dataset.wireLinked = 'true';
      }
    }
  }

  const boxMap = new Map<string, SvgWorldRect>();
  for (const b of getAllBoxes()) {
    boxMap.set(b.id, b);
  }
  for (const grp of state.doc?.groups || []) {
    const gb = getGroupBoundingBox(grp.id);
    if (gb) boxMap.set(grp.id, gb);
  }

  const activeChainIds = collectConnectedChainEdgeIds(edges, selectedIds);

  for (const edge of edges) {
    const fromBox = boxMap.get(edge.fromId);
    const toBox = boxMap.get(edge.toId);
    if (!fromBox || !toBox) continue;

    const curve = computeEdgeCurve(fromBox, toBox, edge);
    const isHovered = state.hoveredEdgeId === edge.id;
    const isEditing = state.editingEdgeId === edge.id;
    const isChainActive = activeChainIds.has(edge.id) || isHovered || isEditing;

    const edgeExt = edge as SvgCanvasEdge & { kind?: string; order?: number };
    const group = document.createElementNS(SVG_NS, 'g');
    group.setAttribute('class', 'wire-edge-group');
    group.dataset.edgeId = edge.id;
    group.dataset.active = String(isChainActive);
    if (edgeExt.kind) group.dataset.edgeKind = edgeExt.kind;

    // Wide invisible hit path for effortless hover & click
    const hit = document.createElementNS(SVG_NS, 'path');
    hit.setAttribute('d', curve.d);
    hit.setAttribute('class', 'wire-hit-path');
    hit.addEventListener('pointerenter', () => {
      window.clearTimeout(hoverClearTimer);
      if (state.hoveredEdgeId !== edge.id) {
        state.hoveredEdgeId = edge.id;
        renderWires();
      }
    });
    hit.addEventListener('pointerleave', () => {
      hoverClearTimer = window.setTimeout(() => {
        if (state.hoveredEdgeId === edge.id && state.editingEdgeId !== edge.id) {
          state.hoveredEdgeId = undefined;
          renderWires();
        }
      }, 220);
    });
    hit.addEventListener('dblclick', (ev) => {
      ev.stopPropagation();
      state.editingEdgeId = edge.id;
      renderWires();
    });

    const line = document.createElementNS(SVG_NS, 'path');
    line.setAttribute('d', curve.d);
    line.setAttribute('class', 'wire-stroke');

    const head = document.createElementNS(SVG_NS, 'polyline');
    head.setAttribute('points', curve.arrowPoints);
    head.setAttribute('class', 'wire-arrow');

    group.append(hit, line, head);
    svgLayer.append(group);

    // Midpoint label or hover controls (scissors disconnect + optional concise note)
    if (edge.label || isHovered || isEditing) {
      const midCtrl = document.createElement('div');
      midCtrl.className = 'wire-mid-ctrl';
      midCtrl.style.left = `${Math.round(curve.mid.x)}px`;
      midCtrl.style.top = `${Math.round(curve.mid.y)}px`;
      midCtrl.addEventListener('pointerenter', () => {
        window.clearTimeout(hoverClearTimer);
        state.hoveredEdgeId = edge.id;
      });
      midCtrl.addEventListener('pointerleave', () => {
        hoverClearTimer = window.setTimeout(() => {
          if (state.hoveredEdgeId === edge.id && state.editingEdgeId !== edge.id) {
            state.hoveredEdgeId = undefined;
            renderWires();
          }
        }, 200);
      });
      midCtrl.addEventListener('pointerdown', (ev) => {
        if (ev.button === 0) ev.stopPropagation();
      });

      if (isEditing) {
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'wire-label-input';
        input.maxLength = 48;
        input.placeholder = '连线备注（回车保存）';
        input.value = edge.label || '';
        const commit = () => {
          if (state.editingEdgeId !== edge.id) return;
          state.editingEdgeId = undefined;
          const next = input.value.trim();
          if (next !== (edge.label || '')) {
            pushUndoSnapshot();
            if (next) edge.label = next;
            else delete edge.label;
            queueSave();
          }
          renderWires();
        };
        input.addEventListener('keydown', (ke) => {
          ke.stopPropagation();
          if (ke.key === 'Enter') {
            ke.preventDefault();
            commit();
          } else if (ke.key === 'Escape') {
            ke.preventDefault();
            state.editingEdgeId = undefined;
            renderWires();
          }
        });
        input.addEventListener('blur', commit);
        midCtrl.append(input);
        uiLayer.append(midCtrl);
        window.requestAnimationFrame(() => {
          input.focus();
          input.select();
        });
        continue;
      }

      if (edge.label) {
        const lblBtn = document.createElement('button');
        lblBtn.type = 'button';
        lblBtn.className = 'wire-label-pill';
        lblBtn.textContent = edge.label;
        lblBtn.title = '点击修改连线备注';
        lblBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          state.editingEdgeId = edge.id;
          renderWires();
        });
        midCtrl.append(lblBtn);
      } else if (isHovered) {
        const addNoteBtn = document.createElement('button');
        addNoteBtn.type = 'button';
        addNoteBtn.className = 'wire-note-btn';
        addNoteBtn.textContent = '备注';
        addNoteBtn.title = '添加连线说明';
        addNoteBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          state.editingEdgeId = edge.id;
          renderWires();
        });
        midCtrl.append(addNoteBtn);
      }

      if (isHovered) {
        const cutBtn = document.createElement('button');
        cutBtn.type = 'button';
        cutBtn.className = 'wire-cut-btn';
        cutBtn.setAttribute('aria-label', '断开连线');
        cutBtn.dataset.tooltip = '断开连线';
        cutBtn.innerHTML =
          '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6" cy="6" r="3"/><path d="M8.12 8.12 12 12"/><path d="M20 4 8.12 15.88"/><circle cx="6" cy="18" r="3"/><path d="M14.8 14.8 20 20"/></svg>';
        cutBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          removeCanvasEdge(edge.id);
        });
        midCtrl.append(cutBtn);
      }

      uiLayer.append(midCtrl);
    }
  }
}
