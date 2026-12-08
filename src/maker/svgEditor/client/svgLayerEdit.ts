/**
 * Direct WYSIWYG Merged-SVG Layer Layout Editor, Smart Guides, Game UI Safe-Area Overlay,
 * and Multi-Resolution Responsive Reflow actions.
 */

import type { SvgArtboardNode, SvgCanvasDocument } from '../model.js';
import { apiJson, showToast } from './api.js';
import { artboardSvg, renderArtboards } from './artboardView.js';
import { focusNodeAt } from './camera.js';
import { markLayoutEdited, mergeServerCanvasResponse, queueSave } from './canvasPersistence.js';
import { pushUndoSnapshot } from './canvasSelection.js';
import { getRenderableSvgChildren, getScopedOrigId, getQaState } from './controlsRuntime.js';
import { canvas, world } from './editorDom.js';
import { camera, setSingleSelection, state } from './editorState.js';
import { renderAll, syncSelectionDom } from './editorView.js';
import { renderInspector } from './inspector.js';
import { formatLayerTransform, parseLayerTransformString } from './layerHelpers.js';
import {
  fetchRawArtboardSvg,
  findSvgPathByOrigId,
  mutateArtboardSvg,
  resolveSvgElementByPath,
  syncSelectedLayerHighlight,
} from './layers.js';
import { setTool } from './toolbar.js';
import {
  applyResolutionReflowToSvgElement,
  auditUiLayerLayout,
  buildBlankArtboardSvg,
  computeAnchorReflowPlan,
  computeGameSafeArea,
  computeLayerSmartSnap,
  GAME_RESOLUTION_PRESETS,
  type GameResolutionPreset,
  type Rect2D,
  type ResolutionReflowMode,
  type SmartGuideLine,
  type SmartSnapCandidate,
  type ViewBoxRect,
} from './artboardLayout.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

const safeAreaEnabledNodes = state.safeAreaEnabledNodes;

interface LayerEditSession {
  nodeId: string;
  selectedPaths: Set<string>;
  hoverPath: string | null;
  activeGuides: SmartGuideLine[];
  floatingBar: HTMLElement | null;
  drag:
    | {
        kind: 'move';
        pointerId: number;
        startClientX: number;
        startClientY: number;
        items: Array<{
          path: string;
          el: Element;
          origTransform: string;
          startBox: Rect2D;
        }>;
        groupBox: Rect2D;
        siblings: SmartSnapCandidate[];
        dx: number;
        dy: number;
        moved: boolean;
      }
    | {
        kind: 'scale';
        pointerId: number;
        corner: 'nw' | 'ne' | 'sw' | 'se';
        startClientX: number;
        startClientY: number;
        path: string;
        el: Element;
        origTransform: string;
        startBox: Rect2D;
        anchorX: number;
        anchorY: number;
        scaleFactor: number;
        moved: boolean;
      }
    | null;
}

let session: LayerEditSession | null = null;
let nudgeTimer: number | undefined;
let pendingNudge: { nodeId: string; paths: string[]; dx: number; dy: number } | null = null;
let globalListenersBound = false;

export function isSafeAreaOverlayEnabled(nodeId: string): boolean {
  return safeAreaEnabledNodes.has(nodeId);
}

export function toggleSafeAreaOverlay(nodeId: string, force?: boolean): boolean {
  const next = typeof force === 'boolean' ? force : !safeAreaEnabledNodes.has(nodeId);
  if (next) safeAreaEnabledNodes.add(nodeId);
  else safeAreaEnabledNodes.delete(nodeId);
  const node = state.doc?.nodes.find((n) => n.id === nodeId);
  if (node) syncArtboardSafeAreaOverlay(node);
  return next;
}

function getArtboardStage(nodeId: string): HTMLElement | null {
  return world.querySelector<HTMLElement>(
    `.artboard[data-node-id="${CSS.escape(nodeId)}"] .artboard-frame`
  );
}

function getArtboardRoot(nodeId: string): HTMLElement | null {
  return world.querySelector<HTMLElement>(`.artboard[data-node-id="${CSS.escape(nodeId)}"]`);
}

function createSvgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

/**
 * Render/remove the non-interactive Game UI Safe Area & Rule-of-Thirds overlay on an artboard.
 */
export function syncArtboardSafeAreaOverlay(node: SvgArtboardNode): void {
  const stage = getArtboardStage(node.id);
  if (!stage) return;
  const existing = stage.querySelector<SVGSVGElement>(':scope > .artboard-safe-overlay');
  if (!safeAreaEnabledNodes.has(node.id)) {
    existing?.remove();
    return;
  }
  const vb = node.viewBox;
  const info = computeGameSafeArea(vb);
  const overlay = existing ?? document.createElementNS(SVG_NS, 'svg');
  overlay.setAttribute('class', 'artboard-safe-overlay');
  overlay.setAttribute('viewBox', `${vb.minX} ${vb.minY} ${vb.width} ${vb.height}`);
  overlay.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  overlay.setAttribute('aria-hidden', 'true');
  overlay.innerHTML = '';

  const u = Math.max(0.8, Math.min(vb.width, vb.height) / 360);
  const sr = info.safeRect;

  // Rule of thirds + center hairlines
  for (const x of [info.thirds.x1, info.thirds.x2]) {
    overlay.append(
      createSvgEl('line', {
        x1: x,
        y1: vb.minY,
        x2: x,
        y2: vb.minY + vb.height,
        stroke: 'rgba(148, 188, 248, 0.22)',
        'stroke-width': u * 0.75,
        'stroke-dasharray': `${u * 3} ${u * 3}`,
      })
    );
  }
  for (const y of [info.thirds.y1, info.thirds.y2]) {
    overlay.append(
      createSvgEl('line', {
        x1: vb.minX,
        y1: y,
        x2: vb.minX + vb.width,
        y2: y,
        stroke: 'rgba(148, 188, 248, 0.22)',
        'stroke-width': u * 0.75,
        'stroke-dasharray': `${u * 3} ${u * 3}`,
      })
    );
  }
  // Center crosshair
  const cross = u * 9;
  overlay.append(
    createSvgEl('path', {
      d: `M ${info.center.x - cross} ${info.center.y} H ${info.center.x + cross} M ${info.center.x} ${info.center.y - cross} V ${info.center.y + cross}`,
      stroke: 'rgba(95, 168, 255, 0.65)',
      'stroke-width': u * 1.1,
    })
  );

  // Optional 4:3 core action band on wide screens
  if (info.core4x3Rect) {
    const c = info.core4x3Rect;
    overlay.append(
      createSvgEl('rect', {
        x: c.x,
        y: c.y,
        width: c.width,
        height: c.height,
        fill: 'none',
        stroke: 'rgba(167, 139, 250, 0.48)',
        'stroke-width': u * 1.0,
        'stroke-dasharray': `${u * 5} ${u * 4}`,
      })
    );
    const coreLbl = createSvgEl('text', {
      x: c.x + u * 6,
      y: c.y + u * 14,
      fill: 'rgba(196, 181, 253, 0.9)',
      'font-size': u * 9.5,
      'font-weight': 600,
      'font-family': 'PingFang SC, Noto Sans SC, sans-serif',
    });
    coreLbl.textContent = '4:3 核心视野';
    overlay.append(coreLbl);
  }

  // Primary Safe Area border
  overlay.append(
    createSvgEl('rect', {
      x: sr.x,
      y: sr.y,
      width: sr.width,
      height: sr.height,
      fill: 'none',
      stroke: 'rgba(245, 158, 11, 0.78)',
      'stroke-width': u * 1.25,
      'stroke-dasharray': `${u * 6} ${u * 3.5}`,
    })
  );
  const safeLbl = createSvgEl('text', {
    x: sr.x + u * 6,
    y: sr.y + u * 14,
    fill: 'rgba(251, 191, 36, 0.95)',
    'font-size': u * 10,
    'font-weight': 600,
    'font-family': 'PingFang SC, Noto Sans SC, sans-serif',
  });
  safeLbl.textContent = info.aspectLabel;
  overlay.append(safeLbl);

  if (!existing) stage.append(overlay);
}

/**
 * Measure an SVG element's bounding box in its owner `<svg>` viewBox coordinate space.
 */
export function measureSvgElementInViewBox(svg: SVGSVGElement, el: Element): Rect2D | null {
  try {
    const graphics = el as SVGGraphicsElement;
    if (typeof graphics.getBBox === 'function') {
      const bb = graphics.getBBox();
      if (bb.width > 0 || bb.height > 0) {
        const elCtm = graphics.getCTM?.();
        const svgCtm = svg.getCTM?.();
        if (elCtm && svgCtm) {
          const rel = svgCtm.inverse().multiply(elCtm);
          const pts = [
            new DOMPoint(bb.x, bb.y).matrixTransform(rel),
            new DOMPoint(bb.x + bb.width, bb.y).matrixTransform(rel),
            new DOMPoint(bb.x, bb.y + bb.height).matrixTransform(rel),
            new DOMPoint(bb.x + bb.width, bb.y + bb.height).matrixTransform(rel),
          ];
          const minX = Math.min(...pts.map((p) => p.x));
          const maxX = Math.max(...pts.map((p) => p.x));
          const minY = Math.min(...pts.map((p) => p.y));
          const maxY = Math.max(...pts.map((p) => p.y));
          return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
        }
        return { x: bb.x, y: bb.y, width: bb.width, height: bb.height };
      }
    }
  } catch {
    // Fallback to screen bounding rect projection
  }
  const svgRect = svg.getBoundingClientRect();
  const elRect = el.getBoundingClientRect();
  const vb = svg.viewBox?.baseVal;
  if (
    !vb ||
    svgRect.width <= 0 ||
    svgRect.height <= 0 ||
    (elRect.width <= 0 && elRect.height <= 0)
  ) {
    return null;
  }
  return {
    x: vb.x + ((elRect.left - svgRect.left) / svgRect.width) * vb.width,
    y: vb.y + ((elRect.top - svgRect.top) / svgRect.height) * vb.height,
    width: (elRect.width / svgRect.width) * vb.width,
    height: (elRect.height / svgRect.height) * vb.height,
  };
}

/**
 * Determine the direct editable layer group root inside `<svg>`:
 * if `<svg>` has a single wrapper `<g>` containing multiple renderable children, step into it
 * so users directly pick scene layers (background / character / buttons) instead of the whole wrapper.
 */
function resolveEditableContainer(svg: Element): { container: Element; prefix: string } {
  const rootKids = getRenderableSvgChildren(svg);
  if (rootKids.length === 1 && rootKids[0].localName.toLowerCase() === 'g') {
    const inner = getRenderableSvgChildren(rootKids[0]);
    if (inner.length >= 2) {
      return { container: rootKids[0], prefix: '0' };
    }
  }
  return { container: svg, prefix: '' };
}

function listTopEditableLayers(
  svg: SVGSVGElement
): Array<{ path: string; el: Element; id: string }> {
  const { container, prefix } = resolveEditableContainer(svg);
  const kids = getRenderableSvgChildren(container);
  return kids.map((el, i) => ({
    // Prefer sanitizer-stamped data-raw-layer-path so stripped foreignObject/script nodes never shift raw XML indices
    path: el.getAttribute('data-raw-layer-path') || (prefix ? `${prefix}.${i}` : String(i)),
    el,
    id: getScopedOrigId(el) || el.getAttribute('id') || `layer-${i}`,
  }));
}

function computePathForElement(svg: Element, target: Element): string | null {
  const stamped = target.getAttribute('data-raw-layer-path');
  if (stamped) return stamped;
  const chain: number[] = [];
  let cur: Element | null = target;
  while (cur && cur !== svg) {
    const parent: Element | null = cur.parentElement;
    if (!parent) return null;
    const sibs = getRenderableSvgChildren(parent);
    const idx = sibs.indexOf(cur);
    if (idx < 0) return null;
    chain.push(idx);
    cur = parent;
  }
  if (cur !== svg || chain.length === 0) return null;
  return chain.reverse().join('.');
}

function resolveEventRealTarget(ev: Event): Element | null {
  const path = typeof ev.composedPath === 'function' ? ev.composedPath() : [];
  for (const entry of path) {
    if (entry instanceof Element) return entry;
  }
  return ev.target instanceof Element ? ev.target : null;
}

function clientPointToViewBox(
  svg: SVGSVGElement,
  node: SvgArtboardNode,
  clientX: number,
  clientY: number
): { x: number; y: number } | null {
  try {
    const ctm = svg.getScreenCTM?.();
    if (ctm) {
      const pt = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
      return { x: pt.x, y: pt.y };
    }
  } catch {
    // Fall back to bounding rect projection below
  }
  const svgRect = svg.getBoundingClientRect();
  if (svgRect.width <= 0 || svgRect.height <= 0) return null;
  return {
    x: node.viewBox.minX + ((clientX - svgRect.left) / svgRect.width) * node.viewBox.width,
    y: node.viewBox.minY + ((clientY - svgRect.top) / svgRect.height) * node.viewBox.height,
  };
}

function hitTestLayerByClientPoint(
  svg: SVGSVGElement,
  node: SvgArtboardNode,
  clientX: number,
  clientY: number
): { path: string; el: Element } | null {
  const pt = clientPointToViewBox(svg, node, clientX, clientY);
  if (!pt) return null;
  const { x: vx, y: vy } = pt;
  const layers = listTopEditableLayers(svg);
  // Reverse painter's order so foreground buttons/characters win over background
  for (let i = layers.length - 1; i >= 0; i -= 1) {
    const b = measureSvgElementInViewBox(svg, layers[i].el);
    if (!b) continue;
    if (vx >= b.x && vx <= b.x + b.width && vy >= b.y && vy <= b.y + b.height) {
      return { path: layers[i].path, el: layers[i].el };
    }
  }
  return null;
}

function pickLayerFromTarget(
  svg: SVGSVGElement,
  node: SvgArtboardNode,
  event: PointerEvent,
  deepPick: boolean
): { path: string; el: Element } | null {
  const target = resolveEventRealTarget(event);
  if (
    target &&
    svg.contains(target) &&
    target !== svg &&
    !target.closest('[data-qa-overlay="true"]')
  ) {
    if (deepPick) {
      let cur: Element | null = target;
      while (cur && cur !== svg) {
        const p = computePathForElement(svg, cur);
        if (p) return { path: p, el: cur };
        cur = cur.parentElement;
      }
    } else {
      const { container, prefix } = resolveEditableContainer(svg);
      const kids = getRenderableSvgChildren(container);
      for (let i = 0; i < kids.length; i += 1) {
        if (kids[i] === target || kids[i].contains(target)) {
          return { path: prefix ? `${prefix}.${i}` : String(i), el: kids[i] };
        }
      }
    }
  }
  return hitTestLayerByClientPoint(svg, node, event.clientX, event.clientY);
}

function computeUnionBox(boxes: readonly Rect2D[]): Rect2D | null {
  if (boxes.length === 0) return null;
  const minX = Math.min(...boxes.map((b) => b.x));
  const minY = Math.min(...boxes.map((b) => b.y));
  const maxX = Math.max(...boxes.map((b) => b.x + b.width));
  const maxY = Math.max(...boxes.map((b) => b.y + b.height));
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

function mapCanvasRulerGuidesToViewBox(
  node: SvgArtboardNode
): Array<{ axis: 'x' | 'y'; position: number }> {
  const guides = state.doc?.guides ?? [];
  if (guides.length === 0 || node.width <= 0 || node.height <= 0) return [];
  const vb = node.viewBox;
  return guides.map((g) => ({
    axis: g.axis,
    position:
      g.axis === 'x'
        ? vb.minX + ((g.position - node.x) / node.width) * vb.width
        : vb.minY + ((g.position - node.y) / node.height) * vb.height,
  }));
}

function renderLayerEditOverlay(): void {
  if (!session || !state.doc) return;
  const node = state.doc.nodes.find((n) => n.id === session!.nodeId);
  const stage = node ? getArtboardStage(node.id) : null;
  const svg = node ? artboardSvg(node.id) : null;
  if (!node || !stage || !svg) return;

  let overlay = stage.querySelector<SVGSVGElement>(':scope > .svg-layout-edit-overlay');
  if (!overlay) {
    overlay = document.createElementNS(SVG_NS, 'svg');
    overlay.setAttribute('class', 'svg-layout-edit-overlay');
    overlay.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    stage.append(overlay);
  }
  const vb = node.viewBox;
  overlay.setAttribute('viewBox', `${vb.minX} ${vb.minY} ${vb.width} ${vb.height}`);
  overlay.innerHTML = '';

  const u = Math.max(
    0.8,
    Math.min(vb.width, vb.height) / Math.max(160, Math.min(node.width, node.height) * camera.scale)
  );

  // Hover outline
  if (session.hoverPath && !session.selectedPaths.has(session.hoverPath)) {
    const hoverEl = resolveSvgElementByPath(svg, session.hoverPath);
    const hBox = hoverEl ? measureSvgElementInViewBox(svg, hoverEl) : null;
    if (hBox) {
      overlay.append(
        createSvgEl('rect', {
          x: hBox.x,
          y: hBox.y,
          width: hBox.width,
          height: hBox.height,
          fill: 'rgba(21, 197, 206, 0.06)',
          stroke: 'rgba(21, 197, 206, 0.72)',
          'stroke-width': u * 1.2,
          'stroke-dasharray': `${u * 4} ${u * 3}`,
          'pointer-events': 'none',
        })
      );
    }
  }

  // Selected layer boxes & handles
  const selBoxes: Rect2D[] = [];
  for (const path of session.selectedPaths) {
    const el = resolveSvgElementByPath(svg, path);
    const box = el ? measureSvgElementInViewBox(svg, el) : null;
    if (!box) continue;
    selBoxes.push(box);
    overlay.append(
      createSvgEl('rect', {
        x: box.x,
        y: box.y,
        width: box.width,
        height: box.height,
        fill: 'rgba(21, 197, 206, 0.08)',
        stroke: '#15c5ce',
        'stroke-width': u * 1.6,
        'pointer-events': 'none',
      })
    );
  }

  // Show 4 corner scale handles when single layer is selected
  if (session.selectedPaths.size === 1 && selBoxes.length === 1) {
    const b = selBoxes[0];
    const hs = u * 7.5;
    const corners: Array<{ id: 'nw' | 'ne' | 'sw' | 'se'; x: number; y: number; cursor: string }> =
      [
        { id: 'nw', x: b.x, y: b.y, cursor: 'nwse-resize' },
        { id: 'ne', x: b.x + b.width, y: b.y, cursor: 'nesw-resize' },
        { id: 'sw', x: b.x, y: b.y + b.height, cursor: 'nesw-resize' },
        { id: 'se', x: b.x + b.width, y: b.y + b.height, cursor: 'nwse-resize' },
      ];
    for (const c of corners) {
      const h = createSvgEl('rect', {
        x: c.x - hs / 2,
        y: c.y - hs / 2,
        width: hs,
        height: hs,
        rx: u * 1.5,
        fill: '#ffffff',
        stroke: '#15c5ce',
        'stroke-width': u * 1.5,
        class: 'svg-layout-scale-handle',
        'data-corner': c.id,
      });
      h.style.cursor = c.cursor;
      overlay.append(h);
    }
  }

  // Smart Guides lines & snap labels (Flat TapTap Teal + Warm Amber — zero neon)
  for (const g of session.activeGuides) {
    const color = g.kind === 'safe' ? '#d5b47d' : g.kind === 'guide' ? '#91aee0' : '#15c5ce';
    if (g.axis === 'x') {
      overlay.append(
        createSvgEl('line', {
          x1: g.pos,
          y1: g.from,
          x2: g.pos,
          y2: g.to,
          stroke: color,
          'stroke-width': u * 1.25,
          'stroke-dasharray': g.kind === 'center' ? `${u * 4} ${u * 2.5}` : 'none',
          'pointer-events': 'none',
        })
      );
      const lbl = createSvgEl('text', {
        x: g.pos + u * 4,
        y: (g.from + g.to) / 2,
        fill: color,
        'font-size': u * 10,
        'font-weight': 700,
        'font-family': 'PingFang SC, Noto Sans SC, sans-serif',
        'pointer-events': 'none',
      });
      lbl.textContent = g.label;
      overlay.append(lbl);
    } else {
      overlay.append(
        createSvgEl('line', {
          x1: g.from,
          y1: g.pos,
          x2: g.to,
          y2: g.pos,
          stroke: color,
          'stroke-width': u * 1.25,
          'stroke-dasharray': g.kind === 'center' ? `${u * 4} ${u * 2.5}` : 'none',
          'pointer-events': 'none',
        })
      );
      const lbl = createSvgEl('text', {
        x: (g.from + g.to) / 2,
        y: g.pos - u * 4,
        fill: color,
        'font-size': u * 10,
        'font-weight': 700,
        'font-family': 'PingFang SC, Noto Sans SC, sans-serif',
        'pointer-events': 'none',
      });
      lbl.textContent = g.label;
      overlay.append(lbl);
    }
  }
}

async function alignSelectedLayers(
  mode: 'left' | 'centerX' | 'right' | 'top' | 'centerY' | 'bottom' | 'safe'
): Promise<void> {
  if (!session || !state.doc || session.selectedPaths.size === 0) return;
  const node = state.doc.nodes.find((n) => n.id === session!.nodeId);
  const svg = node ? artboardSvg(node.id) : null;
  if (!node || !svg) return;

  const entries: Array<{ path: string; box: Rect2D }> = [];
  for (const p of session.selectedPaths) {
    const el = resolveSvgElementByPath(svg, p);
    const b = el ? measureSvgElementInViewBox(svg, el) : null;
    if (b) entries.push({ path: p, box: b });
  }
  if (entries.length === 0) return;

  const vb = node.viewBox;
  const safe = computeGameSafeArea(vb).safeRect;
  const refBox: Rect2D =
    mode === 'safe'
      ? safe
      : entries.length >= 2
        ? (computeUnionBox(entries.map((e) => e.box)) ?? {
            x: vb.minX,
            y: vb.minY,
            width: vb.width,
            height: vb.height,
          })
        : { x: vb.minX, y: vb.minY, width: vb.width, height: vb.height };

  const deltas = new Map<string, { dx: number; dy: number }>();
  for (const { path, box } of entries) {
    let dx = 0;
    let dy = 0;
    if (mode === 'left') dx = refBox.x - box.x;
    else if (mode === 'centerX') dx = refBox.x + refBox.width / 2 - (box.x + box.width / 2);
    else if (mode === 'right') dx = refBox.x + refBox.width - (box.x + box.width);
    else if (mode === 'top') dy = refBox.y - box.y;
    else if (mode === 'centerY') dy = refBox.y + refBox.height / 2 - (box.y + box.height / 2);
    else if (mode === 'bottom') dy = refBox.y + refBox.height - (box.y + box.height);
    else if (mode === 'safe') {
      if (box.x < safe.x) dx = safe.x - box.x;
      else if (box.x + box.width > safe.x + safe.width)
        dx = safe.x + safe.width - (box.x + box.width);
      if (box.y < safe.y) dy = safe.y - box.y;
      else if (box.y + box.height > safe.y + safe.height)
        dy = safe.y + safe.height - (box.y + box.height);
    }
    if (Math.abs(dx) >= 0.1 || Math.abs(dy) >= 0.1) {
      deltas.set(path, { dx: Math.round(dx * 10) / 10, dy: Math.round(dy * 10) / 10 });
    }
  }
  if (deltas.size === 0) {
    showToast(mode === 'safe' ? '选中图层已在安全区内' : '选中图层已对齐');
    return;
  }

  await mutateArtboardSvg(
    node,
    (svgEl) => {
      let changed = false;
      for (const [path, { dx, dy }] of deltas) {
        const el = resolveSvgElementByPath(svgEl, path);
        if (!el) continue;
        const parsed = parseLayerTransformString(el.getAttribute('transform') || '');
        const next = formatLayerTransform({
          ...parsed,
          tx: Math.round((parsed.tx + dx) * 100) / 100,
          ty: Math.round((parsed.ty + dy) * 100) / 100,
        });
        if (next) el.setAttribute('transform', next);
        changed = true;
      }
      return { changed };
    },
    mode === 'safe' ? '已收入安全区内' : '已对齐图层'
  );
  renderLayerEditOverlay();
  updateFloatingBar();
}

function updateFloatingBar(): void {
  if (!session || !state.doc) return;
  const node = state.doc.nodes.find((n) => n.id === session!.nodeId);
  if (!node) return;
  let bar = session.floatingBar;
  if (!bar) {
    bar = document.createElement('div');
    bar.className = 'chrome svg-layout-edit-bar';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'SVG 图层布局微调');
    canvas.append(bar);
    session.floatingBar = bar;
  }
  bar.innerHTML = '';

  const title = document.createElement('span');
  title.className = 'svg-layout-bar-title';
  const svg = artboardSvg(node.id);
  let selSummary = '点击画板内元素拖动微调（⌘/Ctrl 穿透子层）';
  let normWarnings: string[] = [];
  if (svg && session.selectedPaths.size === 1) {
    const p = Array.from(session.selectedPaths)[0];
    const el = resolveSvgElementByPath(svg, p);
    const label =
      (el ? getScopedOrigId(el) || el.getAttribute('id') || el.localName : '') || '图层';
    const b = el ? measureSvgElementInViewBox(svg, el) : null;
    selSummary = b
      ? `已选「${label}」(${Math.round(b.width)}×${Math.round(b.height)})`
      : `已选「${label}」`;
    if (b) normWarnings = auditUiLayerLayout(b, node.viewBox, label);
  } else if (session.selectedPaths.size > 1) {
    selSummary = `已选 ${session.selectedPaths.size} 个图层`;
  }
  title.textContent = selSummary;

  const alignGroup = document.createElement('div');
  alignGroup.className = 'svg-layout-align-group';
  const alignButtons: Array<[Parameters<typeof alignSelectedLayers>[0], string, string]> = [
    ['left', '左', '左对齐'],
    ['centerX', '中', '水平居中'],
    ['right', '右', '右对齐'],
    ['top', '顶', '顶对齐'],
    ['centerY', '央', '垂直居中'],
    ['bottom', '底', '底对齐'],
    ['safe', '入安全区', '将超出安全区的图层一键收入游戏 UI 安全区'],
  ];
  for (const [mode, text, tip] of alignButtons) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'svg-layout-bar-btn';
    b.textContent = text;
    b.title = tip;
    b.disabled = session.selectedPaths.size === 0;
    b.addEventListener('click', () => void alignSelectedLayers(mode));
    alignGroup.append(b);
  }

  const safeBtn = document.createElement('button');
  safeBtn.type = 'button';
  safeBtn.className = 'svg-layout-bar-btn';
  const safeOn = isSafeAreaOverlayEnabled(node.id);
  safeBtn.dataset.active = String(safeOn);
  safeBtn.textContent = safeOn ? '安全区：开' : '安全区：关';
  safeBtn.title = '切换游戏 UI 安全区、4:3 核心视野与三分构图参考线';
  safeBtn.addEventListener('click', () => {
    toggleSafeAreaOverlay(node.id);
    updateFloatingBar();
    renderInspector();
  });

  const doneBtn = document.createElement('button');
  doneBtn.type = 'button';
  doneBtn.className = 'svg-layout-bar-btn primary';
  doneBtn.textContent = '完成 (Esc)';
  doneBtn.addEventListener('click', () => exitSvgLayerEditMode());

  bar.append(title, alignGroup, safeBtn);
  if (normWarnings.length > 0) {
    const warn = document.createElement('span');
    warn.className = 'svg-layout-norm-warn';
    warn.textContent = `⚠ ${normWarnings[0]}`;
    warn.title = normWarnings.join('\n');
    bar.append(warn);
  }
  bar.append(doneBtn);
}

function flushPendingNudge(): void {
  if (!pendingNudge || !state.doc) return;
  const batch = pendingNudge;
  pendingNudge = null;
  window.clearTimeout(nudgeTimer);
  nudgeTimer = undefined;
  const node = state.doc.nodes.find((n) => n.id === batch.nodeId);
  if (!node) return;
  void mutateArtboardSvg(
    node,
    (svgEl) => {
      let changed = false;
      for (const path of batch.paths) {
        const el = resolveSvgElementByPath(svgEl, path);
        if (!el) continue;
        const parsed = parseLayerTransformString(el.getAttribute('transform') || '');
        const next = formatLayerTransform({
          ...parsed,
          tx: Math.round((parsed.tx + batch.dx) * 100) / 100,
          ty: Math.round((parsed.ty + batch.dy) * 100) / 100,
        });
        if (next) el.setAttribute('transform', next);
        changed = true;
      }
      return { changed };
    },
    `已微调图层 (${batch.dx >= 0 ? '+' : ''}${batch.dx}, ${batch.dy >= 0 ? '+' : ''}${batch.dy})`
  );
}

function ensureGlobalListeners(): void {
  if (globalListenersBound) return;
  globalListenersBound = true;

  window.addEventListener('pointermove', (ev) => {
    if (!session || !state.doc) return;
    const node = state.doc.nodes.find((n) => n.id === session!.nodeId);
    const svg = node ? artboardSvg(node.id) : null;
    if (!node || !svg) return;

    if (!session.drag) {
      const artEl = getArtboardRoot(node.id);
      const insideArtboard =
        ev.target instanceof Element && Boolean(artEl && artEl.contains(ev.target));
      const picked = insideArtboard
        ? pickLayerFromTarget(svg, node, ev, ev.metaKey || ev.ctrlKey)
        : null;
      const nextHover = picked?.path ?? null;
      if (nextHover !== session.hoverPath) {
        session.hoverPath = nextHover;
        renderLayerEditOverlay();
      }
      return;
    }

    if (session.drag.pointerId !== ev.pointerId) return;
    const svgRect = svg.getBoundingClientRect();
    if (svgRect.width <= 0 || svgRect.height <= 0) return;
    const scaleX = node.viewBox.width / svgRect.width;
    const scaleY = node.viewBox.height / svgRect.height;

    if (session.drag.kind === 'move') {
      let rawDx = (ev.clientX - session.drag.startClientX) * scaleX;
      let rawDy = (ev.clientY - session.drag.startClientY) * scaleY;
      if (
        !session.drag.moved &&
        Math.hypot(
          ev.clientX - session.drag.startClientX,
          ev.clientY - session.drag.startClientY
        ) >= 2.5
      ) {
        session.drag.moved = true;
      }
      if (!session.drag.moved) return;
      if (ev.shiftKey) {
        if (Math.abs(rawDx) >= Math.abs(rawDy)) rawDy = 0;
        else rawDx = 0;
      }

      let snapDx = 0;
      let snapDy = 0;
      if (!ev.altKey) {
        const movingBox: Rect2D = {
          x: session.drag.groupBox.x + rawDx,
          y: session.drag.groupBox.y + rawDy,
          width: session.drag.groupBox.width,
          height: session.drag.groupBox.height,
        };
        const snap = computeLayerSmartSnap({
          moving: movingBox,
          vb: node.viewBox,
          siblings: session.drag.siblings,
          rulerGuides: mapCanvasRulerGuidesToViewBox(node),
          threshold: Math.max(4, 7 * scaleX),
          includeSafeArea: true,
        });
        snapDx = snap.dx;
        snapDy = snap.dy;
        session.activeGuides = snap.guides;
      } else {
        session.activeGuides = [];
      }

      const finalDx = Math.round((rawDx + snapDx) * 10) / 10;
      const finalDy = Math.round((rawDy + snapDy) * 10) / 10;
      session.drag.dx = finalDx;
      session.drag.dy = finalDy;

      for (const item of session.drag.items) {
        const parsed = parseLayerTransformString(item.origTransform);
        const next = formatLayerTransform({
          ...parsed,
          tx: Math.round((parsed.tx + finalDx) * 100) / 100,
          ty: Math.round((parsed.ty + finalDy) * 100) / 100,
        });
        if (next) item.el.setAttribute('transform', next);
        else item.el.removeAttribute('transform');
      }
      renderLayerEditOverlay();
      return;
    }

    if (session.drag.kind === 'scale') {
      const d = session.drag;
      if (!d.moved && Math.hypot(ev.clientX - d.startClientX, ev.clientY - d.startClientY) >= 2.5) {
        d.moved = true;
      }
      if (!d.moved) return;
      const curX =
        node.viewBox.minX + ((ev.clientX - svgRect.left) / svgRect.width) * node.viewBox.width;
      const curY =
        node.viewBox.minY + ((ev.clientY - svgRect.top) / svgRect.height) * node.viewBox.height;
      const startW = Math.max(4, d.startBox.width);
      const startH = Math.max(4, d.startBox.height);
      const sx = Math.abs(curX - d.anchorX) / startW;
      const sy = Math.abs(curY - d.anchorY) / startH;
      const factor = Math.max(0.15, Math.min(6, Math.round(Math.max(sx, sy) * 1000) / 1000));
      d.scaleFactor = factor;

      const parsed = parseLayerTransformString(d.origTransform);
      const nextTx = d.anchorX + (parsed.tx - d.anchorX) * factor;
      const nextTy = d.anchorY + (parsed.ty - d.anchorY) * factor;
      const next = formatLayerTransform({
        ...parsed,
        tx: Math.round(nextTx * 100) / 100,
        ty: Math.round(nextTy * 100) / 100,
        sx: Math.round(parsed.sx * factor * 1000) / 1000,
        sy: Math.round(parsed.sy * factor * 1000) / 1000,
      });
      if (next) d.el.setAttribute('transform', next);
      renderLayerEditOverlay();
    }
  });

  const finishDrag = (ev: PointerEvent) => {
    if (!session?.drag || session.drag.pointerId !== ev.pointerId) return;
    const finished = session.drag;
    session.drag = null;
    session.activeGuides = [];
    const node = state.doc?.nodes.find((n) => n.id === session!.nodeId);
    if (!node || !finished.moved) {
      renderLayerEditOverlay();
      return;
    }

    if (
      finished.kind === 'move' &&
      (Math.abs(finished.dx) >= 0.1 || Math.abs(finished.dy) >= 0.1)
    ) {
      const movedItems = finished.items.map((it) => ({ path: it.path, orig: it.origTransform }));
      const { dx, dy } = finished;
      void mutateArtboardSvg(
        node,
        (svgEl) => {
          let changed = false;
          for (const it of movedItems) {
            const el = resolveSvgElementByPath(svgEl, it.path);
            if (!el) continue;
            const parsed = parseLayerTransformString(el.getAttribute('transform') || '');
            const next = formatLayerTransform({
              ...parsed,
              tx: Math.round((parsed.tx + dx) * 100) / 100,
              ty: Math.round((parsed.ty + dy) * 100) / 100,
            });
            if (next) el.setAttribute('transform', next);
            changed = true;
          }
          return { changed };
        },
        `已移动图层 (${dx >= 0 ? '+' : ''}${dx}, ${dy >= 0 ? '+' : ''}${dy})`
      ).then(() => {
        renderLayerEditOverlay();
        updateFloatingBar();
      });
    } else if (finished.kind === 'scale' && Math.abs(finished.scaleFactor - 1) >= 0.005) {
      const { path, anchorX, anchorY, scaleFactor } = finished;
      void mutateArtboardSvg(
        node,
        (svgEl) => {
          const el = resolveSvgElementByPath(svgEl, path);
          if (!el) return false;
          const parsed = parseLayerTransformString(el.getAttribute('transform') || '');
          const nextTx = anchorX + (parsed.tx - anchorX) * scaleFactor;
          const nextTy = anchorY + (parsed.ty - anchorY) * scaleFactor;
          const next = formatLayerTransform({
            ...parsed,
            tx: Math.round(nextTx * 100) / 100,
            ty: Math.round(nextTy * 100) / 100,
            sx: Math.round(parsed.sx * scaleFactor * 1000) / 1000,
            sy: Math.round(parsed.sy * scaleFactor * 1000) / 1000,
          });
          if (next) el.setAttribute('transform', next);
          return { changed: true };
        },
        `已缩放图层至 ${Math.round(scaleFactor * 100)}%`
      ).then(() => {
        renderLayerEditOverlay();
        updateFloatingBar();
      });
    }
  };
  window.addEventListener('pointerup', finishDrag);
  window.addEventListener('pointercancel', finishDrag);

  window.addEventListener(
    'keydown',
    (ev) => {
      if (!session || !state.doc) return;
      if (state.regionOverviewOpen || canvas.hasAttribute('data-stage-active')) return;
      const active = document.activeElement;
      if (
        active &&
        (active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          (active as HTMLElement).isContentEditable)
      ) {
        return;
      }
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopImmediatePropagation();
        exitSvgLayerEditMode();
        return;
      }
      if (
        session.selectedPaths.size > 0 &&
        (ev.key === 'ArrowLeft' ||
          ev.key === 'ArrowRight' ||
          ev.key === 'ArrowUp' ||
          ev.key === 'ArrowDown')
      ) {
        ev.preventDefault();
        ev.stopImmediatePropagation();
        const step = ev.shiftKey ? 10 : 1;
        const dx = ev.key === 'ArrowLeft' ? -step : ev.key === 'ArrowRight' ? step : 0;
        const dy = ev.key === 'ArrowUp' ? -step : ev.key === 'ArrowDown' ? step : 0;
        const node = state.doc.nodes.find((n) => n.id === session!.nodeId);
        const svg = node ? artboardSvg(node.id) : null;
        if (!node || !svg) return;
        const paths = Array.from(session.selectedPaths);
        for (const p of paths) {
          const el = resolveSvgElementByPath(svg, p);
          if (!el) continue;
          const parsed = parseLayerTransformString(el.getAttribute('transform') || '');
          const next = formatLayerTransform({
            ...parsed,
            tx: Math.round((parsed.tx + dx) * 100) / 100,
            ty: Math.round((parsed.ty + dy) * 100) / 100,
          });
          if (next) el.setAttribute('transform', next);
        }
        if (pendingNudge && pendingNudge.nodeId === node.id) {
          pendingNudge.dx += dx;
          pendingNudge.dy += dy;
          pendingNudge.paths = paths;
        } else {
          pendingNudge = { nodeId: node.id, paths, dx, dy };
        }
        window.clearTimeout(nudgeTimer);
        nudgeTimer = window.setTimeout(flushPendingNudge, 260);
        renderLayerEditOverlay();
        updateFloatingBar();
      }
    },
    true
  );

  window.addEventListener('maker-canvas-switch', () => {
    exitSvgLayerEditMode();
    closeArtboardAspectPopover();
  });
  window.addEventListener('maker-overlay-open', () => {
    exitSvgLayerEditMode();
    closeArtboardAspectPopover();
  });
}

/**
 * Intercept pointerdown on canvas when SVG Layer-Edit mode is active.
 * Returns `true` if handled (preventing outer artboard move).
 */
export function handleSvgLayerEditPointerDown(event: PointerEvent): boolean {
  if (!session || !state.doc) return false;
  if (event.button !== 0) return false;
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return false;
  if (session.floatingBar?.contains(target)) return false;

  const node = state.doc.nodes.find((n) => n.id === session!.nodeId);
  const artboardEl = node ? getArtboardRoot(node.id) : null;
  const svg = node ? artboardSvg(node.id) : null;
  if (!node || !artboardEl || !svg) {
    exitSvgLayerEditMode();
    return false;
  }

  // Clicking outside the edited artboard exits edit mode cleanly
  if (!artboardEl.contains(target)) {
    exitSvgLayerEditMode();
    return false;
  }

  // Scale handle hit?
  const handle = target.closest<SVGElement>('.svg-layout-scale-handle');
  if (handle && session.selectedPaths.size === 1) {
    const corner = handle.dataset.corner as 'nw' | 'ne' | 'sw' | 'se' | undefined;
    const path = Array.from(session.selectedPaths)[0];
    const el = resolveSvgElementByPath(svg, path);
    const box = el ? measureSvgElementInViewBox(svg, el) : null;
    if (corner && el && box) {
      event.preventDefault();
      event.stopPropagation();
      const anchorX = corner.includes('w') ? box.x + box.width : box.x;
      const anchorY = corner.includes('n') ? box.y + box.height : box.y;
      session.drag = {
        kind: 'scale',
        pointerId: event.pointerId,
        corner,
        startClientX: event.clientX,
        startClientY: event.clientY,
        path,
        el,
        origTransform: el.getAttribute('transform') || '',
        startBox: box,
        anchorX,
        anchorY,
        scaleFactor: 1,
        moved: false,
      };
      return true;
    }
  }

  const picked = pickLayerFromTarget(svg, node, event, event.metaKey || event.ctrlKey);
  if (!picked) {
    session.selectedPaths.clear();
    renderLayerEditOverlay();
    updateFloatingBar();
    event.preventDefault();
    event.stopPropagation();
    return true;
  }

  event.preventDefault();
  event.stopPropagation();

  if (event.shiftKey) {
    if (session.selectedPaths.has(picked.path)) {
      session.selectedPaths.delete(picked.path);
    } else {
      session.selectedPaths.add(picked.path);
    }
  } else if (!session.selectedPaths.has(picked.path)) {
    session.selectedPaths.clear();
    session.selectedPaths.add(picked.path);
  }

  // Sync first selected layer with Right Inspector Layer Tree
  const primaryPath = Array.from(session.selectedPaths)[0] ?? null;
  const st = getQaState(node.id);
  st.selectedLayerPath = primaryPath;
  const primaryEl = primaryPath ? resolveSvgElementByPath(svg, primaryPath) : null;
  st.selectedLayerOrigId = primaryEl ? getScopedOrigId(primaryEl) || null : null;
  syncSelectedLayerHighlight(node);

  // Prepare drag for all selected layers
  const dragItems: Array<{ path: string; el: Element; origTransform: string; startBox: Rect2D }> =
    [];
  for (const p of session.selectedPaths) {
    const el = resolveSvgElementByPath(svg, p);
    const box = el ? measureSvgElementInViewBox(svg, el) : null;
    if (el && box) {
      dragItems.push({
        path: p,
        el,
        origTransform: el.getAttribute('transform') || '',
        startBox: box,
      });
    }
  }
  const groupBox = computeUnionBox(dragItems.map((i) => i.startBox));
  if (groupBox && dragItems.length > 0) {
    const topLayers = listTopEditableLayers(svg);
    const siblings: SmartSnapCandidate[] = [];
    for (const layer of topLayers) {
      if (session.selectedPaths.has(layer.path)) continue;
      const b = measureSvgElementInViewBox(svg, layer.el);
      if (b && (b.width < node.viewBox.width * 0.92 || b.height < node.viewBox.height * 0.92)) {
        siblings.push({ id: layer.id, ...b });
      }
    }
    session.drag = {
      kind: 'move',
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      items: dragItems,
      groupBox,
      siblings,
      dx: 0,
      dy: 0,
      moved: false,
    };
  }

  renderLayerEditOverlay();
  updateFloatingBar();
  renderInspector();
  return true;
}

export function enterSvgLayerEditMode(nodeId: string, initialOrigId?: string | null): void {
  if (!state.doc) return;
  const node = state.doc.nodes.find((n) => n.id === nodeId);
  if (!node) return;
  if (node.locked) {
    showToast('画板已锁定，请先解锁后再微调内部图层');
    return;
  }
  if (node.baseFrozenHash) {
    showToast('当前画板已冻结底稿，请先点击「解冻底稿」后再调整内部布局');
    return;
  }
  if (session?.nodeId === nodeId) {
    renderLayerEditOverlay();
    updateFloatingBar();
    return;
  }
  exitSvgLayerEditMode();
  ensureGlobalListeners();

  state.editingSvgLayoutNodeId = nodeId;
  setSingleSelection(nodeId);
  setTool('select');
  renderArtboards();

  const selectedPaths = new Set<string>();
  const svg = artboardSvg(nodeId);
  if (svg && initialOrigId) {
    const p = findSvgPathByOrigId(svg, initialOrigId);
    if (p) selectedPaths.add(p);
  }
  session = {
    nodeId,
    selectedPaths,
    hoverPath: null,
    activeGuides: [],
    floatingBar: null,
    drag: null,
  };
  canvas.dataset.svgLayoutEdit = 'true';
  const artboardEl = getArtboardRoot(nodeId);
  if (artboardEl) artboardEl.dataset.editingLayout = 'true';

  // Auto-enable safe area reference on UI-sized screens (>= 480px) for immediate visual aid
  if (Math.max(node.viewBox.width, node.viewBox.height) >= 480) {
    safeAreaEnabledNodes.add(nodeId);
  }
  syncArtboardSafeAreaOverlay(node);
  renderLayerEditOverlay();
  updateFloatingBar();
  syncSelectionDom();
  focusNodeAt(node);
  renderInspector();
}

export function exitSvgLayerEditMode(): void {
  if (!session) return;
  flushPendingNudge();
  const prevId = session.nodeId;
  session.floatingBar?.remove();
  const stage = getArtboardStage(prevId);
  stage?.querySelector('.svg-layout-edit-overlay')?.remove();
  const artboardEl = getArtboardRoot(prevId);
  if (artboardEl) delete artboardEl.dataset.editingLayout;
  delete canvas.dataset.svgLayoutEdit;
  session = null;
  state.editingSvgLayoutNodeId = null;
  renderInspector();
}

export function syncSvgLayerEditAfterRender(): void {
  if (!state.doc) return;
  for (const node of state.doc.nodes) {
    if (safeAreaEnabledNodes.has(node.id)) {
      syncArtboardSafeAreaOverlay(node);
    }
  }
  if (!session) return;
  const node = state.doc.nodes.find((n) => n.id === session!.nodeId);
  if (!node) {
    exitSvgLayerEditMode();
    return;
  }
  const artboardEl = getArtboardRoot(node.id);
  if (artboardEl) artboardEl.dataset.editingLayout = 'true';
  renderLayerEditOverlay();
  updateFloatingBar();
}

/**
 * Resize an existing SVG artboard to a target game resolution with center or responsive anchor reflow.
 */
export async function applyArtboardResolutionPreset(
  node: SvgArtboardNode,
  targetW: number,
  targetH: number,
  mode: ResolutionReflowMode
): Promise<boolean> {
  if (!state.doc) return false;
  if (node.locked) {
    showToast('画板已锁定，请先解锁');
    return false;
  }
  if (node.assembly) {
    showToast('组合装配画板请通过部件装配调整画幅', 'error');
    return false;
  }
  const svg = artboardSvg(node.id);
  const oldVb: ViewBoxRect = { ...node.viewBox };
  const liveTopBoxes: Array<{ index: number; rect: Rect2D }> = [];
  if (svg) {
    const kids = getRenderableSvgChildren(svg);
    kids.forEach((el, domIdx) => {
      const rect = measureSvgElementInViewBox(svg, el);
      const rawPath = el.getAttribute('data-raw-layer-path');
      const rawIdx = rawPath && /^\d+$/.test(rawPath) ? Number(rawPath) : domIdx;
      if (rect) liveTopBoxes.push({ index: rawIdx, rect });
    });
  }
  const plan = computeAnchorReflowPlan(liveTopBoxes, oldVb, targetW, targetH, mode);

  const saved = await mutateArtboardSvg(
    node,
    (svgEl) => {
      const rawKids = getRenderableSvgChildren(svgEl);
      applyResolutionReflowToSvgElement(svgEl, rawKids, plan, targetW, targetH);
      return { changed: true };
    },
    `已切换画幅至 ${Math.round(targetW)}×${Math.round(targetH)}（${mode === 'anchor' ? '锚点智能适配' : '居中扩裁'}）`
  );
  if (!saved) return false;

  // Sync outer artboard box aspect ratio cleanly on canvas
  const liveNode = state.doc?.nodes.find((n) => n.id === node.id);
  if (liveNode) {
    pushUndoSnapshot();
    const displayH = Math.max(180, Math.min(480, liveNode.height || 320));
    liveNode.height = Math.round(displayH);
    liveNode.width = Math.round(displayH * (targetW / Math.max(1, targetH)));
    markLayoutEdited();
    renderArtboards();
    syncSelectionDom();
    await queueSave();
  }
  syncSvgLayerEditAfterRender();
  return true;
}

/**
 * Generate companion multi-device artboards (e.g. 4:3 + 20:9 from 16:9) using anchor reflow,
 * connected with clear lineage edges for side-by-side layout QA.
 */
export async function spawnMultiDeviceComparison(
  node: SvgArtboardNode,
  mode: ResolutionReflowMode = 'anchor'
): Promise<number> {
  if (!state.doc) return 0;
  const canvasId = state.doc.id;
  const vb = node.viewBox;
  const isPortrait = vb.height > vb.width * 1.1;
  const familyIds = isPortrait ? ['9:16', '9:20', '1:1'] : ['4:3', '16:9', '20:9'];
  const currentRatio = vb.width / Math.max(1, vb.height);
  const targets = GAME_RESOLUTION_PRESETS.filter(
    (p) => familyIds.includes(p.id) && Math.abs(p.width / p.height - currentRatio) > 0.08
  );
  if (targets.length === 0) return 0;

  const { xml: rawXml } = await fetchRawArtboardSvg(node);
  const svg = artboardSvg(node.id);
  const liveTopBoxes: Array<{ index: number; rect: Rect2D }> = [];
  if (svg) {
    const kids = getRenderableSvgChildren(svg);
    kids.forEach((el, index) => {
      const rect = measureSvgElementInViewBox(svg, el);
      if (rect) liveTopBoxes.push({ index, rect });
    });
  }

  let cursorX = Math.round(node.x + node.width + 88);
  const baseY = Math.round(node.y);
  const displayH = Math.max(200, Math.min(420, node.height || 260));
  let createdCount = 0;

  for (const preset of targets) {
    const parser = new DOMParser();
    const xmlDoc = parser.parseFromString(rawXml, 'image/svg+xml');
    if (xmlDoc.querySelector('parsererror') || !xmlDoc.documentElement) continue;
    const svgEl = xmlDoc.documentElement;
    const rawKids = getRenderableSvgChildren(svgEl);
    const plan = computeAnchorReflowPlan(liveTopBoxes, vb, preset.width, preset.height, mode);
    applyResolutionReflowToSvgElement(svgEl, rawKids, plan, preset.width, preset.height);
    const serialized = new XMLSerializer().serializeToString(xmlDoc);

    const cardW = Math.round(displayH * (preset.width / preset.height));
    const res = await apiJson<{ canvas: SvgCanvasDocument; node: SvgArtboardNode }>(
      '/canvases/' + encodeURIComponent(canvasId) + '/artboards',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: `${node.title} · ${preset.short}`,
          content: serialized,
          x: cursorX,
          y: baseY,
          width: cardW,
          height: displayH,
          linkFrom: {
            fromId: node.id,
            fromSide: 'right',
            toSide: 'left',
            label: `${preset.short} 适配`,
          },
          expectedRevision: state.doc?.revision,
        }),
      }
    );
    mergeServerCanvasResponse(res.canvas);
    safeAreaEnabledNodes.add(res.node.id);
    cursorX += cardW + 76;
    createdCount += 1;
  }

  if (createdCount > 0) {
    renderAll();
    syncSvgLayerEditAfterRender();
    showToast(`已生成 ${createdCount} 块多端适配对照画板并开启安全区参考`);
  }
  return createdCount;
}

/**
 * Create a blank game-resolution SVG artboard at a chosen preset (e.g. 16:9, 20:9, 4:3, 9:16).
 */
export async function createBlankPresetArtboard(
  preset: GameResolutionPreset
): Promise<SvgArtboardNode | null> {
  if (!state.doc) return null;
  const canvasId = state.doc.id;
  const maxRight = Math.max(
    0,
    ...(state.doc.nodes || []).map((n) => n.x + n.width),
    ...(state.doc.items || []).map((i) => i.x + i.width)
  );
  const displayH = preset.orientation === 'portrait' ? 380 : 280;
  const displayW = Math.round(displayH * (preset.width / preset.height));
  const res = await apiJson<{ canvas: SvgCanvasDocument; node: SvgArtboardNode }>(
    '/canvases/' + encodeURIComponent(canvasId) + '/artboards',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: `游戏画面 ${preset.short}`,
        content: buildBlankArtboardSvg(preset.width, preset.height),
        x: Math.round(maxRight + 80),
        y: 0,
        width: displayW,
        height: displayH,
        expectedRevision: state.doc.revision,
      }),
    }
  );
  mergeServerCanvasResponse(res.canvas);
  safeAreaEnabledNodes.add(res.node.id);
  setSingleSelection(res.node.id);
  renderAll();
  syncSelectionDom();
  syncSvgLayerEditAfterRender();
  focusNodeAt(res.node);
  showToast(`已新建 ${preset.label}（${preset.width}×${preset.height}）画板`);
  return res.node;
}

let aspectPopoverCleanup: (() => void) | null = null;

export function closeArtboardAspectPopover(): void {
  if (!aspectPopoverCleanup) return;
  const fn = aspectPopoverCleanup;
  aspectPopoverCleanup = null;
  fn();
}

/**
 * Compact anchored popover launched right beneath the SVG floating Toolbar "画幅" button.
 */
export function openArtboardAspectPopover(
  node: SvgArtboardNode,
  anchorEl?: HTMLElement | null
): void {
  closeArtboardAspectPopover();
  const pop = document.createElement('section');
  pop.className = 'chrome popover aspect-toolbar-popover';
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', '画幅与多端适配');

  const body = document.createElement('div');
  body.className = 'popover-body';

  let mode: ResolutionReflowMode = 'anchor';
  const modeGroup = document.createElement('div');
  modeGroup.className = 'seg-group';
  const modeBtns: HTMLButtonElement[] = [];
  for (const [m, lbl] of [
    ['anchor', '锚点智能适配'],
    ['center', '居中扩裁'],
  ] as const) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'seg-btn';
    b.textContent = lbl;
    b.setAttribute('aria-pressed', String(m === mode));
    b.addEventListener('click', () => {
      mode = m;
      for (const other of modeBtns) other.setAttribute('aria-pressed', String(other === b));
    });
    modeBtns.push(b);
    modeGroup.append(b);
  }

  const grid = document.createElement('div');
  grid.className = 'layout-preset-grid';
  const curRatio = node.viewBox.width / Math.max(1, node.viewBox.height);
  for (const preset of GAME_RESOLUTION_PRESETS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'layout-preset-btn';
    b.textContent = preset.short;
    b.title = `${preset.label}（${preset.width}×${preset.height}）`;
    if (Math.abs(preset.width / preset.height - curRatio) < 0.04) b.dataset.active = 'true';
    b.addEventListener('click', () => {
      closeArtboardAspectPopover();
      void applyArtboardResolutionPreset(node, preset.width, preset.height, mode);
    });
    grid.append(b);
  }

  const compareBtn = document.createElement('button');
  compareBtn.type = 'button';
  compareBtn.className = 'action-btn compact layout-compare-btn';
  compareBtn.textContent = '一键生成多端对照（4:3 / 16:9 / 20:9）';
  compareBtn.addEventListener('click', () => {
    closeArtboardAspectPopover();
    void spawnMultiDeviceComparison(node, mode);
  });

  body.append(modeGroup, grid, compareBtn);
  pop.append(body);
  canvas.append(pop);

  const canvasRect = canvas.getBoundingClientRect();
  const anchorRect = anchorEl?.getBoundingClientRect();
  const popW = 264;
  pop.style.width = `${popW}px`;
  if (anchorRect) {
    const left = Math.max(
      12,
      Math.min(canvasRect.width - popW - 12, anchorRect.left - canvasRect.left)
    );
    const top = Math.max(
      52,
      Math.min(canvasRect.height - 200, anchorRect.bottom - canvasRect.top + 8)
    );
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  } else {
    pop.style.left = '24px';
    pop.style.top = '88px';
  }

  const onKey = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      closeArtboardAspectPopover();
    }
  };
  const onDown = (ev: PointerEvent) => {
    const t = ev.target instanceof Node ? ev.target : null;
    if (!t || pop.contains(t) || anchorEl?.contains(t)) return;
    closeArtboardAspectPopover();
  };
  const onExternalClose = () => closeArtboardAspectPopover();
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('pointerdown', onDown, true);
  window.addEventListener('maker-canvas-switch', onExternalClose);
  window.addEventListener('maker-overlay-open', onExternalClose);
  aspectPopoverCleanup = () => {
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('pointerdown', onDown, true);
    window.removeEventListener('maker-canvas-switch', onExternalClose);
    window.removeEventListener('maker-overlay-open', onExternalClose);
    pop.remove();
  };
}
