import {
  actionPulses,
  type AffineClipDriver,
  animatedArtboards,
  type ArtboardRuntime,
  camera,
  type NodeQaState,
  type PivotDriver,
  qaStates,
  runtimes,
  selectedIds,
  state,
  timelinePlayers,
} from './editorState.js';
import type { SvgArtboardNode } from '../model.js';
import { buildLinkedPivotSway, selectDefaultPivotSway } from '../viewport.js';
import { evaluateAutoPulseNormalized, resolveSliderNormalizedValue } from '../controlEval.js';
import type {
  SvgActionControl,
  SvgAffineClipBinding,
  SvgSelectControl,
  SvgSliderControl,
  SvgTransformBinding,
} from '../controls.js';
import { pulseWeight } from './controlState.js';
import { canvas, world } from './editorDom.js';
import { getViewportWorldRect } from './camera.js';
import { subscribeFrame, unsubscribeFrame } from './frameTicker.js';
import { decodeCssEscapes, rewriteInlineCssDeclarations } from '../cssScope.js';

export const SVG_NS = 'http://www.w3.org/2000/svg';

export function svgLocalName(el: Element): string {
  const raw = (el as { localName?: string }).localName || el.tagName || '';
  const colon = raw.indexOf(':');
  return (colon >= 0 ? raw.slice(colon + 1) : raw).toLowerCase();
}

export function isSvgNamespaceElement(el: Element): boolean {
  const ns = (el as { namespaceURI?: string | null }).namespaceURI;
  return !ns || ns === SVG_NS;
}

export function getQaState(nodeId: string): NodeQaState {
  let state = qaStates.get(nodeId);
  if (!state) {
    state = {
      bg: 'checker',
      outline: 'none',
      flipped: false,
      showOverlay: false,
      basePreviewMode: false,
      playbackSpeed: 1,
      values: {},
      hiddenLayers: new Set(),
      shownLayers: new Set(),
      collapsedLayers: new Set(),
      layerFilter: '',
      soloLayerId: null,
      selectedLayerPath: null,
      selectedLayerOrigId: null,
      showShapeNodes: false,
    };
    qaStates.set(nodeId, state);
  }
  return state;
}

export function syncControlValues(node: SvgArtboardNode, state: NodeQaState) {
  const controls = node.spec?.controls || [];
  for (const control of controls) {
    const current = state.values[control.id];
    if (control.type === 'select') {
      if (typeof current !== 'string' || !control.options.some((opt) => opt.value === current)) {
        state.values[control.id] = control.defaultValue;
      }
    } else if (control.type === 'toggle') {
      if (typeof current !== 'boolean') {
        state.values[control.id] = control.defaultValue;
      }
    } else if (control.type === 'slider') {
      if (typeof current !== 'number' || !Number.isFinite(current)) {
        state.values[control.id] = control.defaultValue;
      } else {
        state.values[control.id] = Math.max(control.min, Math.min(control.max, current));
      }
    }
  }
}

function closestSlotAncestor(el: Element, stopAt: Element): Element | null {
  let cur = el.parentElement;
  while (cur && cur !== stopAt) {
    if (cur.hasAttribute('data-assembly-slot')) return cur;
    cur = cur.parentElement;
  }
  return null;
}

export function queryByOrigId(root: Element, origId: string): Element | null {
  if (origId.includes('::')) {
    const segments = origId.split('::');
    const leaf = segments.pop() ?? '';
    let scope: Element | null = root;
    for (const slot of segments) {
      const escapedSlot = slot.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      let nextScope: Element | null = null;
      for (const candidate of Array.from(
        scope.querySelectorAll(`[data-assembly-slot="${escapedSlot}"]`)
      )) {
        if (closestSlotAncestor(candidate, scope) === null) {
          nextScope = candidate;
          break;
        }
      }
      if (!nextScope) return null;
      scope = nextScope;
    }
    const escapedLeaf = leaf.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    for (const candidate of Array.from(scope.querySelectorAll(`[data-orig-id="${escapedLeaf}"]`))) {
      if (closestSlotAncestor(candidate, scope) === null) return candidate;
    }
    return null;
  }
  const escaped = origId.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  for (const candidate of Array.from(root.querySelectorAll(`[data-orig-id="${escaped}"]`))) {
    if (closestSlotAncestor(candidate, root) === null) return candidate;
  }
  return root.querySelector(`[data-orig-id="${escaped}"]`);
}

function parsePivotCoords(raw: string | null): [number, number] | undefined {
  if (!raw) return undefined;
  const nums = raw
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  if (nums.length >= 2 && Number.isFinite(nums[0]) && Number.isFinite(nums[1])) {
    return [nums[0], nums[1]];
  }
  return undefined;
}

export const NON_RENDERABLE_SVG_TAGS = new Set([
  'defs',
  'style',
  'title',
  'desc',
  'metadata',
  'script',
  'clippath',
  'mask',
  'filter',
  'lineargradient',
  'radialgradient',
  'pattern',
  'symbol',
]);

export function getRenderableSvgChildren(parent: Element): Element[] {
  return Array.from(parent.children).filter(
    (ch) =>
      isSvgNamespaceElement(ch) &&
      !NON_RENDERABLE_SVG_TAGS.has(svgLocalName(ch)) &&
      !ch.hasAttribute('data-qa-overlay')
  );
}

export function getLayerOverrideKey(el: Element): string {
  const scopedId = getScopedOrigId(el);
  if (scopedId) return scopedId;
  return 'path:' + (el.getAttribute('data-layer-path') || '');
}

const VALID_CSS_DISPLAY_VALUES = new Set([
  'none',
  'inline',
  'block',
  'inline-block',
  'flow-root',
  'flex',
  'inline-flex',
  'grid',
  'inline-grid',
  'ruby',
  'ruby-base',
  'ruby-text',
  'ruby-base-container',
  'ruby-text-container',
  'table',
  'inline-table',
  'table-row-group',
  'table-header-group',
  'table-footer-group',
  'table-row',
  'table-cell',
  'table-column-group',
  'table-column',
  'table-caption',
  'list-item',
  'contents',
  'run-in',
  'initial',
  'inherit',
  'unset',
  'revert',
  'revert-layer',
]);

function isValidCssDisplayValue(value: string): boolean {
  if (!value) return false;
  if (VALID_CSS_DISPLAY_VALUES.has(value)) return true;
  if (typeof CSS !== 'undefined' && typeof CSS.supports === 'function') {
    try {
      return CSS.supports('display', value);
    } catch {
      return false;
    }
  }
  return false;
}

const CSS_DISPLAY_IDENT_RE =
  /(?:[A-Za-z_\u0080-\uFFFF-]|\\(?:[0-9a-fA-F]{1,6}(?:\r\n|[\t\n\f\r ])?|[^\n\f\r]))(?:[\w\u0080-\uFFFF-]|\\(?:[0-9a-fA-F]{1,6}(?:\r\n|[\t\n\f\r ])?|[^\n\f\r]))*/y;

function tokenizeCssDisplayValue(
  rawValue: string
): Array<{ kind: 'ident' | 'delim'; value: string }> | undefined {
  const tokens: Array<{ kind: 'ident' | 'delim'; value: string }> = [];
  for (let i = 0; i < rawValue.length; ) {
    const ch = rawValue[i];
    if (/[\t\n\f\r ]/.test(ch)) {
      i += 1;
      continue;
    }
    // Comments act as token separators in CSS (so `n/**/one` yields two idents `n` and `one`, never `none`).
    if (ch === '/' && rawValue[i + 1] === '*') {
      const end = rawValue.indexOf('*/', i + 2);
      i = end < 0 ? rawValue.length : end + 2;
      continue;
    }
    if (ch === '!') {
      tokens.push({ kind: 'delim', value: '!' });
      i += 1;
      continue;
    }
    CSS_DISPLAY_IDENT_RE.lastIndex = i;
    const match = CSS_DISPLAY_IDENT_RE.exec(rawValue);
    if (!match) return undefined;
    const decoded = decodeCssEscapes(match[0]).toLowerCase();
    tokens.push({ kind: 'ident', value: decoded });
    i = CSS_DISPLAY_IDENT_RE.lastIndex;
  }
  return tokens;
}

function parseInlineDisplayDeclaration(
  declaration: string
): { value: string; important: boolean } | undefined {
  for (let i = 0; i < declaration.length; ) {
    if (declaration[i] === '/' && declaration[i + 1] === '*') {
      const end = declaration.indexOf('*/', i + 2);
      i = end < 0 ? declaration.length : end + 2;
      continue;
    }
    if (declaration[i] === ':') {
      const rawValue = declaration.slice(i + 1);
      const tokens = tokenizeCssDisplayValue(rawValue);
      if (!tokens || tokens.length === 0) return undefined;
      let important = false;
      let end = tokens.length;
      if (
        end >= 2 &&
        tokens[end - 2].kind === 'delim' &&
        tokens[end - 2].value === '!' &&
        tokens[end - 1].kind === 'ident' &&
        tokens[end - 1].value === 'important'
      ) {
        important = true;
        end -= 2;
      }
      if (end === 0) return undefined;
      const valueTokens = tokens.slice(0, end);
      if (valueTokens.some((tok) => tok.kind !== 'ident')) return undefined;
      const normalized = valueTokens.map((tok) => tok.value).join(' ');
      if (!isValidCssDisplayValue(normalized)) return undefined;
      return { value: normalized, important };
    }
    i += 1;
  }
  return undefined;
}

export function readInitialDisplayHidden(el: Element): boolean {
  const style = el.getAttribute('style') || '';
  let winner: { value: string; important: boolean } | undefined;
  if (style) {
    rewriteInlineCssDeclarations(style, (declaration, name) => {
      if (name === 'display') {
        const parsed = parseInlineDisplayDeclaration(declaration);
        if (parsed && (!winner || parsed.important || !winner.important)) {
          winner = parsed;
        }
      }
      return declaration;
    });
  }
  if (winner !== undefined) return winner.value === 'none';
  return (el.getAttribute('display') || '').trim().toLowerCase() === 'none';
}

function stampRenderableBaseline(svg: SVGSVGElement) {
  const walk = (parent: Element, prefix: string) => {
    const kids = getRenderableSvgChildren(parent);
    for (let i = 0; i < kids.length; i += 1) {
      const el = kids[i];
      const path = prefix ? `${prefix}.${i}` : String(i);
      el.setAttribute('data-layer-path', path);
      if (readInitialDisplayHidden(el)) {
        el.setAttribute('data-source-hidden', 'true');
      } else {
        el.removeAttribute('data-source-hidden');
      }
      walk(el, path);
    }
  };
  walk(svg, '');
}

function captureOriginal(runtime: ArtboardRuntime, el: Element) {
  if (!runtime.origTransforms.has(el)) {
    runtime.origTransforms.set(el, el.getAttribute('transform') || '');
  }
  if (!runtime.origOpacities.has(el)) {
    runtime.origOpacities.set(el, (el as SVGElement).style.opacity || '');
  }
  if (!runtime.origDisplays.has(el)) {
    runtime.origDisplays.set(el, (el as SVGElement).style.display || '');
  }
  if (!runtime.origDisplayAttrs.has(el)) {
    runtime.origDisplayAttrs.set(el, el.getAttribute('display'));
  }
}

const XLINK_NS = 'http://www.w3.org/1999/xlink';

function getSvgUseHref(el: Element): string | null {
  const direct = el.getAttribute('href');
  if (direct !== null) return direct;
  if (typeof el.getAttributeNS === 'function') {
    const nsHref = el.getAttributeNS(XLINK_NS, 'href');
    if (nsHref !== null && nsHref !== '') return nsHref;
  }
  const attrs = (el as { attributes?: ArrayLike<Attr> }).attributes;
  if (attrs) {
    for (let i = 0; i < attrs.length; i += 1) {
      const attr = attrs[i];
      if (!attr) continue;
      const local = (attr.localName || attr.name.split(':').pop() || '').toLowerCase();
      if (attr.namespaceURI === XLINK_NS && local === 'href') {
        return attr.value;
      }
    }
  }
  return el.getAttribute('xlink:href');
}

function findSvgDescendantsByLocalName(root: Element, localName: string): Element[] {
  const out: Element[] = [];
  const walk = (parent: Element) => {
    for (const child of Array.from(parent.children)) {
      if (isSvgNamespaceElement(child) && svgLocalName(child) === localName) {
        out.push(child);
      }
      walk(child);
    }
  };
  walk(root);
  return out;
}

export function buildArtboardRuntime(svg: SVGSVGElement, node: SvgArtboardNode): ArtboardRuntime {
  stampRenderableBaseline(svg);
  const ns = SVG_NS;
  const defs =
    findSvgDescendantsByLocalName(svg, 'defs')[0] ||
    svg.insertBefore(document.createElementNS(ns, 'defs'), svg.firstChild);

  const clipDrivers: AffineClipDriver[] = [];
  const sealPaths = findSvgDescendantsByLocalName(svg, 'path').filter((el) =>
    el.hasAttribute('data-seal')
  );
  for (const white of sealPaths) {
    const parent = white.parentElement;
    if (!parent) continue;
    const d = white.getAttribute('d') || '';
    const parts = d
      .trim()
      .replace(/^M/i, '')
      .replace(/Z$/i, '')
      .split(/C/i)
      .map((segment) =>
        segment
          .trim()
          .split(/[\s,]+/)
          .map(Number)
      );
    if (parts.length < 5 || parts[0].length < 2) continue;
    const sealRaw = (white.getAttribute('data-seal') || '')
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    if (sealRaw.length < 2 || !sealRaw.every(Number.isFinite)) continue;
    const start: [number, number] = [parts[0][0], parts[0][1]];
    const upper = parts.slice(1, 3);
    const lower = parts.slice(3, 5);
    const rightX = upper[1]?.[4] ?? start[0] + 1;
    const [sealL, sealR] = sealRaw;
    const sealSlope = (sealR - sealL) / (rightX - start[0] || 1);
    const sealOffset = sealL - sealSlope * start[0];

    // If SVG doesn't already clip via <use href="#whiteId">, inject a dedicated clipPath
    let clipPathEl: Element | undefined;
    const whiteId = white.getAttribute('id') || '';
    const hasUseClip =
      Boolean(whiteId) &&
      findSvgDescendantsByLocalName(parent, 'clippath').some((clipEl) =>
        findSvgDescendantsByLocalName(clipEl, 'use').some(
          (useEl) => getSvgUseHref(useEl) === `#${whiteId}`
        )
      );
    if (!hasUseClip) {
      const clipId = `qa_clip_${node.id.slice(0, 8)}_${clipDrivers.length}`;
      const clip = document.createElementNS(ns, 'clipPath');
      clip.id = clipId;
      const cp = document.createElementNS(ns, 'path');
      cp.setAttribute('d', d);
      clip.append(cp);
      defs.append(clip);
      const childGroup =
        findSvgDescendantsByLocalName(parent, 'g').find((el) =>
          (el.getAttribute('data-orig-id') || '').includes('iris')
        ) ||
        Array.from(parent.children).find(
          (child) => isSvgNamespaceElement(child) && svgLocalName(child) === 'g'
        );
      if (childGroup) childGroup.setAttribute('clip-path', `url(#${clipId})`);
      clipPathEl = cp;
    }

    const lash = findSvgDescendantsByLocalName(parent, 'path').find((p) =>
      (p.getAttribute('data-orig-id') || '').toLowerCase().includes('lash')
    );

    clipDrivers.push({
      parent,
      white,
      clipPath: clipPathEl,
      lash,
      origD: d,
      origLashTransform: lash?.getAttribute('transform') || '',
      start,
      upper,
      lower,
      sealSlope,
      sealOffset,
      leftX: start[0],
      rightX,
      sealL,
      sealR,
    });
  }

  const pivotDrivers: PivotDriver[] = [];
  let idx = 0;
  for (const el of Array.from(svg.querySelectorAll('[data-pivot]'))) {
    const coords = parsePivotCoords(el.getAttribute('data-pivot'));
    if (!coords) continue;
    pivotDrivers.push({
      el,
      px: coords[0],
      py: coords[1],
      phase: idx * 0.85,
      ampScale: 0.8 + (idx % 3) * 0.35,
      origTransform: el.getAttribute('transform'),
    });
    idx += 1;
  }

  // Lazily populated QA overlay (zero child DOM nodes while closed)
  const overlayGroup = document.createElementNS(ns, 'g');
  overlayGroup.setAttribute('data-qa-overlay', 'true');
  overlayGroup.style.display = 'none';
  overlayGroup.style.pointerEvents = 'none';

  const linkedSway = buildLinkedPivotSway(svg, pivotDrivers);
  return {
    svg,
    clipDrivers,
    pivotDrivers,
    defaultSwayDrivers: selectDefaultPivotSway(svg, pivotDrivers).filter(
      ({ el }) => !linkedSway?.elements.has(el)
    ),
    linkedSway,
    overlayGroup,
    origTransforms: new Map(),
    origOpacities: new Map(),
    origDisplays: new Map(),
    origDisplayAttrs: new Map(),
  };
}

function projectPointToSvgRoot(
  svg: SVGSVGElement,
  el: Element,
  x: number,
  y: number
): [number, number] {
  try {
    const svgCtm = typeof svg.getScreenCTM === 'function' ? svg.getScreenCTM() : null;
    const elCtm =
      typeof (el as SVGGraphicsElement).getScreenCTM === 'function'
        ? (el as SVGGraphicsElement).getScreenCTM()
        : null;
    if (svgCtm && elCtm) {
      const m = svgCtm.inverse().multiply(elCtm);
      const rx = m.a * x + m.c * y + m.e;
      const ry = m.b * x + m.d * y + m.f;
      if (Number.isFinite(rx) && Number.isFinite(ry)) return [rx, ry];
    }
  } catch {
    /* Fallback to raw local coordinates in headless/test DOM without CTM */
  }
  return [x, y];
}

export function refreshPivotBoneOverlay(
  runtime: ArtboardRuntime,
  node: SvgArtboardNode,
  qa: NodeQaState
) {
  const overlayGroup = runtime.overlayGroup;
  if (!overlayGroup) return;
  if (!qa.showOverlay) {
    if (overlayGroup.childNodes?.length && typeof overlayGroup.replaceChildren === 'function') {
      overlayGroup.replaceChildren();
    } else if (Array.isArray(overlayGroup.children) && overlayGroup.children.length) {
      overlayGroup.textContent = '';
    }
    if (overlayGroup.style) overlayGroup.style.display = 'none';
    if (overlayGroup.parentNode && typeof overlayGroup.remove === 'function') overlayGroup.remove();
    return;
  }
  const ns = SVG_NS;
  if (
    (!overlayGroup.isConnected || overlayGroup.parentNode !== runtime.svg) &&
    typeof runtime.svg.append === 'function'
  ) {
    runtime.svg.append(overlayGroup);
  }
  if (overlayGroup.style) overlayGroup.style.display = '';
  if (typeof overlayGroup.replaceChildren === 'function') overlayGroup.replaceChildren();
  else overlayGroup.textContent = '';

  // Compute screen-constant unit in SVG viewBox space so joints/crosshairs stay crisp at any zoom
  const vbW = Math.max(1, node.viewBox.width || node.width || 100);
  const vbH = Math.max(1, node.viewBox.height || node.height || 100);
  const screenPxW = Math.max(1, (node.width || vbW) * Math.max(0.1, camera.scale || 1));
  const svgUnitsPerScreenPx = Math.max(vbW / screenPxW, Math.min(vbW, vbH) / 480);
  const rBase = Math.max(2.2, Math.min(Math.max(vbW, vbH) / 28, svgUnitsPerScreenPx * 5.2));
  const strokeW = Math.max(0.7, rBase * 0.28);

  const selectedId = qa.selectedLayerOrigId;
  const driverByEl = new Map<Element, PivotDriver>();
  const rootPosByEl = new Map<Element, [number, number]>();
  for (const p of runtime.pivotDrivers) {
    driverByEl.set(p.el, p);
    rootPosByEl.set(p.el, projectPointToSvgRoot(runtime.svg, p.el, p.px, p.py));
  }

  // Determine nearest pivoted ancestor for every pivoted element
  const parentDriverByEl = new Map<Element, PivotDriver>();
  const selectedEl = selectedId ? queryByOrigId(runtime.svg, selectedId) : null;
  const chainEls = new Set<Element>();
  for (const p of runtime.pivotDrivers) {
    let anc: Element | null = p.el.parentElement;
    while (anc && anc !== runtime.svg) {
      const ancDriver = driverByEl.get(anc);
      if (ancDriver) {
        parentDriverByEl.set(p.el, ancDriver);
        break;
      }
      anc = anc.parentElement;
    }
    if (
      selectedEl &&
      (p.el === selectedEl || p.el.contains(selectedEl) || selectedEl.contains(p.el))
    ) {
      chainEls.add(p.el);
    }
  }
  const hasChainFocus = chainEls.size > 0;

  // 1. Bone hierarchy lines (drawn underneath pivot joints)
  for (const p of runtime.pivotDrivers) {
    const parentDriver = parentDriverByEl.get(p.el);
    if (!parentDriver) continue;
    const from = rootPosByEl.get(parentDriver.el);
    const to = rootPosByEl.get(p.el);
    if (!from || !to) continue;
    const onChain = chainEls.has(p.el) && chainEls.has(parentDriver.el);
    const bone = document.createElementNS(ns, 'line');
    bone.setAttribute('x1', from[0].toFixed(2));
    bone.setAttribute('y1', from[1].toFixed(2));
    bone.setAttribute('x2', to[0].toFixed(2));
    bone.setAttribute('y2', to[1].toFixed(2));
    bone.setAttribute('stroke', onChain ? '#38bdf8' : '#94a3b8');
    bone.setAttribute('stroke-opacity', onChain ? '0.92' : hasChainFocus ? '0.26' : '0.58');
    bone.setAttribute('stroke-width', (onChain ? strokeW * 1.35 : strokeW).toFixed(2));
    bone.setAttribute(
      'stroke-dasharray',
      onChain ? '' : `${(rBase * 0.9).toFixed(1)} ${(rBase * 0.6).toFixed(1)}`
    );
    bone.setAttribute('stroke-linecap', 'round');
    overlayGroup.append(bone);
  }

  // 2. Pivot crosshairs & rings
  for (const p of runtime.pivotDrivers) {
    const pos = rootPosByEl.get(p.el);
    if (!pos) continue;
    const [cx, cy] = pos;
    const isExactSelected = Boolean(selectedEl && p.el === selectedEl);
    const isChain = chainEls.has(p.el);
    const opacity = isExactSelected ? '1' : isChain ? '0.9' : hasChainFocus ? '0.32' : '0.82';
    const r = isExactSelected ? rBase * 1.25 : rBase;
    const g = document.createElementNS(ns, 'g');
    const origId = p.el.getAttribute('data-orig-id');
    if (origId) g.setAttribute('data-overlay-pivot-id', origId);
    g.setAttribute('opacity', opacity);

    const arm = r * 1.55;
    const hLine = document.createElementNS(ns, 'line');
    hLine.setAttribute('x1', (cx - arm).toFixed(2));
    hLine.setAttribute('y1', cy.toFixed(2));
    hLine.setAttribute('x2', (cx + arm).toFixed(2));
    hLine.setAttribute('y2', cy.toFixed(2));
    hLine.setAttribute('stroke', '#ffffff');
    hLine.setAttribute('stroke-width', (strokeW * 0.9).toFixed(2));
    const vLine = document.createElementNS(ns, 'line');
    vLine.setAttribute('x1', cx.toFixed(2));
    vLine.setAttribute('y1', (cy - arm).toFixed(2));
    vLine.setAttribute('x2', cx.toFixed(2));
    vLine.setAttribute('y2', (cy + arm).toFixed(2));
    vLine.setAttribute('stroke', '#ffffff');
    vLine.setAttribute('stroke-width', (strokeW * 0.9).toFixed(2));

    const ring = document.createElementNS(ns, 'circle');
    ring.setAttribute('cx', cx.toFixed(2));
    ring.setAttribute('cy', cy.toFixed(2));
    ring.setAttribute('r', r.toFixed(2));
    ring.setAttribute('fill', isExactSelected ? '#ff4d8d' : isChain ? '#38bdf8' : '#ff6b9d');
    ring.setAttribute('stroke', '#ffffff');
    ring.setAttribute('stroke-width', strokeW.toFixed(2));
    g.append(hLine, vLine, ring);
    overlayGroup.append(g);
  }

  // 3. Seal guides for affine-clip drivers
  for (const clip of runtime.clipDrivers) {
    const p1 = projectPointToSvgRoot(runtime.svg, clip.parent, clip.leftX, clip.sealL);
    const p2 = projectPointToSvgRoot(runtime.svg, clip.parent, clip.rightX, clip.sealR);
    const line = document.createElementNS(ns, 'line');
    line.setAttribute('x1', p1[0].toFixed(2));
    line.setAttribute('y1', p1[1].toFixed(2));
    line.setAttribute('x2', p2[0].toFixed(2));
    line.setAttribute('y2', p2[1].toFixed(2));
    line.setAttribute('stroke', '#38e8d5');
    line.setAttribute('stroke-width', (strokeW * 1.2).toFixed(2));
    line.setAttribute(
      'stroke-dasharray',
      `${(rBase * 1.1).toFixed(1)} ${(rBase * 0.7).toFixed(1)}`
    );
    overlayGroup.append(line);
  }
}

function applyTransformBinding(runtime: ArtboardRuntime, binding: SvgTransformBinding, t: number) {
  const lerp = (pair: [number, number]) => pair[0] + (pair[1] - pair[0]) * t;
  const clampedT = Math.max(0, Math.min(1, t));
  const lerpC = (pair: [number, number]) => pair[0] + (pair[1] - pair[0]) * clampedT;

  for (const targetId of binding.targetIds) {
    const el = queryByOrigId(runtime.svg, targetId);
    if (!el) continue;
    captureOriginal(runtime, el);
    const pivot = binding.pivot || parsePivotCoords(el.getAttribute('data-pivot')) || [0, 0];
    const ops: string[] = [];

    if (binding.translateX || binding.translateY) {
      const tx = binding.translateX ? lerp(binding.translateX) : 0;
      const ty = binding.translateY ? lerp(binding.translateY) : 0;
      if (Math.abs(tx) > 1e-4 || Math.abs(ty) > 1e-4) {
        ops.push(`translate(${tx.toFixed(2)} ${ty.toFixed(2)})`);
      }
    }
    if (binding.rotate) {
      const deg = lerp(binding.rotate);
      if (Math.abs(deg) > 1e-4) {
        ops.push(`rotate(${deg.toFixed(2)} ${pivot[0]} ${pivot[1]})`);
      }
    }
    if (binding.scaleX || binding.scaleY) {
      const sx = binding.scaleX ? lerp(binding.scaleX) : 1;
      const sy = binding.scaleY ? lerp(binding.scaleY) : 1;
      if (Math.abs(sx - 1) > 1e-4 || Math.abs(sy - 1) > 1e-4) {
        if (pivot[0] !== 0 || pivot[1] !== 0) {
          ops.push(
            `translate(${pivot[0]} ${pivot[1]}) scale(${sx.toFixed(3)} ${sy.toFixed(3)}) translate(${-pivot[0]} ${-pivot[1]})`
          );
        } else {
          ops.push(`scale(${sx.toFixed(3)} ${sy.toFixed(3)})`);
        }
      }
    }

    if (ops.length > 0) {
      const current = el.getAttribute('transform') || '';
      el.setAttribute('transform', current ? `${current} ${ops.join(' ')}` : ops.join(' '));
    }

    if (binding.opacity) {
      (el as SVGElement).style.opacity = String(Math.max(0, Math.min(1, lerpC(binding.opacity))));
    }
  }
}

function applyAffineClipBinding(
  runtime: ArtboardRuntime,
  node: SvgArtboardNode,
  state: NodeQaState,
  _control: SvgSliderControl,
  binding: SvgAffineClipBinding,
  norm: number
) {
  const clampedNorm = Math.max(0, Math.min(1, norm));

  let openness = 1.0;
  let posedClosed = false;
  let activeSelectShowIds = new Set<string>();
  if (binding.linkedSelectId && node.spec) {
    const linked = node.spec.controls.find(
      (c): c is SvgSelectControl => c.type === 'select' && c.id === binding.linkedSelectId
    );
    if (linked) {
      const selectedVal = String(state.values[linked.id] ?? linked.defaultValue);
      const opt = linked.options.find((o) => o.value === selectedVal) || linked.options[0];
      if (opt) {
        if (typeof opt.clipOpenness === 'number') openness = opt.clipOpenness;
        posedClosed = opt.clipClosed === true;
        activeSelectShowIds = new Set(opt.showIds || []);
      }
    }
  }

  const progress = posedClosed ? 0 : clampedNorm;
  const fadeStart = binding.crossfadeStart ?? 0.76;
  const fadeEnd = binding.crossfadeEnd ?? 0.95;
  const fadeSpan = Math.max(0.01, fadeEnd - fadeStart);
  const closedBlend = Math.max(0, Math.min(1, (progress - fadeStart) / fadeSpan));
  const smoothClosed = closedBlend * closedBlend * (3 - 2 * closedBlend);

  if (binding.crossfadeTargetGroup) {
    const closedGroup = queryByOrigId(
      runtime.svg,
      binding.crossfadeTargetGroup
    ) as SVGElement | null;
    if (closedGroup) {
      closedGroup.style.display = posedClosed || smoothClosed > 0 ? 'inline' : 'none';
      const suffix = binding.crossfadeSuffix || '';
      for (const child of Array.from(closedGroup.children) as SVGElement[]) {
        const origId = child.getAttribute('data-orig-id') || '';
        const matchPosed = posedClosed && activeSelectShowIds.has(origId);
        const matchFade =
          !posedClosed && smoothClosed > 0 && Boolean(suffix) && origId.endsWith(suffix);
        child.style.display = matchPosed || matchFade ? 'inline' : 'none';
        child.style.opacity = matchPosed ? '1' : String(smoothClosed);
      }
    }
  }

  const lidMotion = (clip: AffineClipDriver, scale: number) => ({
    scale,
    shear: clip.sealSlope * (1 - scale),
    offset: clip.sealOffset * (1 - scale),
  });
  const lidY = (m: { scale: number; shear: number; offset: number }, x: number, y: number) =>
    m.scale * y + m.shear * x + m.offset;

  const targetSet =
    binding.targetSelector && binding.targetSelector !== 'path[data-seal]'
      ? new Set(Array.from(runtime.svg.querySelectorAll(binding.targetSelector)))
      : null;

  for (const clip of runtime.clipDrivers) {
    if (targetSet && !targetSet.has(clip.white)) continue;
    const parentEl = clip.parent as SVGElement;
    if (posedClosed || smoothClosed >= 1) {
      parentEl.style.opacity = '0';
      continue;
    }
    parentEl.style.opacity = String(1 - smoothClosed);
    const uScale = Math.max(0.02, openness * (1 - progress));
    const lScale = 1 - 0.18 * (1 - Math.min(1, uScale));
    const u = lidMotion(clip, uScale);
    const l = lidMotion(clip, lScale);
    const sx = clip.start[0];
    const sy = lidY(u, sx, clip.start[1]);
    let d = `M ${sx} ${sy}`;
    for (const seg of clip.upper) {
      d += ` C ${seg[0]} ${lidY(u, seg[0], seg[1])} ${seg[2]} ${lidY(u, seg[2], seg[3])} ${seg[4]} ${lidY(u, seg[4], seg[5])}`;
    }
    clip.lower.forEach((seg, index) => {
      const endY = index === clip.lower.length - 1 ? sy : lidY(l, seg[4], seg[5]);
      d += ` C ${seg[0]} ${lidY(l, seg[0], seg[1])} ${seg[2]} ${lidY(l, seg[2], seg[3])} ${seg[4]} ${endY}`;
    });
    d += ' Z';
    clip.white.setAttribute('d', d);
    if (clip.clipPath) clip.clipPath.setAttribute('d', d);
    if (clip.lash) {
      const m = lidMotion(clip, uScale);
      clip.lash.setAttribute(
        'transform',
        `matrix(1 ${m.shear} 0 ${m.scale} 0 ${m.offset})${clip.origLashTransform ? ' ' + clip.origLashTransform : ''}`
      );
    }
  }
}

function restoreBaselineTransforms(runtime: ArtboardRuntime) {
  for (const [el, orig] of runtime.origTransforms.entries()) {
    if (orig) el.setAttribute('transform', orig);
    else el.removeAttribute('transform');
  }
  for (const [el, orig] of runtime.origOpacities.entries()) {
    (el as SVGElement).style.opacity = orig;
  }
  for (const [el, origAttr] of runtime.origDisplayAttrs.entries()) {
    if (origAttr !== null) el.setAttribute('display', origAttr);
    else el.removeAttribute('display');
  }
  for (const [el, orig] of runtime.origDisplays) {
    (el as SVGElement).style.display = orig;
  }
  runtime.linkedSway?.restore();
  for (const p of runtime.pivotDrivers) {
    if (runtime.linkedSway?.elements.has(p.el)) continue;
    if (p.origTransform !== null) p.el.setAttribute('transform', p.origTransform);
    else p.el.removeAttribute('transform');
  }
}

function replayTrackAdapterAfterControls(
  node: SvgArtboardNode,
  runtime: ArtboardRuntime,
  state: NodeQaState,
  skipTrackReplay?: boolean
) {
  if (!runtime.trackAdapter || skipTrackReplay) return;
  runtime.trackAdapter.invalidateCache();
  if (!state.basePreviewMode && !state.soloLayerId) {
    const player = timelinePlayers.get(node.id);
    if (player?.available) {
      runtime.trackAdapter.applyAt(player.displayTime);
    }
  }
}

export function applyControls(
  node: SvgArtboardNode,
  runtime: ArtboardRuntime,
  state: NodeQaState,
  pulseOverrides?: Record<string, number>,
  options: { skipTrackReplay?: boolean; trackOverrides?: Record<string, number> } = {}
) {
  const spec = node.spec;
  restoreBaselineTransforms(runtime);
  if (!spec?.controls.length) {
    applyLayerVisibilityOverrides(runtime, state);
    replayTrackAdapterAfterControls(node, runtime, state, options.skipTrackReplay);
    return;
  }

  syncControlValues(node, state);
  const overrides = { ...pulseOverrides };
  const actions = Array.from(actionPulses.get(node.id)?.values() ?? []);
  for (const { control, elapsed } of actions) {
    const weight = pulseWeight(elapsed, control.pulseMs);
    for (const binding of control.bindings ?? []) {
      if (binding.kind !== 'auto-pulse' || !weight) continue;
      const slider = spec.controls.find((item) => item.id === binding.targetControlId);
      if (slider?.type !== 'slider') continue;
      const value = slider.min + weight * (slider.max - slider.min);
      overrides[slider.id] = Math.max(overrides[slider.id] ?? slider.min, value);
    }
  }

  // 1. Select controls (visibility switching across option sets)
  for (const control of spec.controls) {
    if (control.type !== 'select') continue;
    const val = String(state.values[control.id] ?? control.defaultValue);
    const active = control.options.find((o) => o.value === val) || control.options[0];
    const managed = new Set<string>(control.managedIds || []);
    for (const opt of control.options) {
      for (const id of opt.showIds || []) managed.add(id);
      for (const id of opt.hideIds || []) managed.add(id);
    }
    for (const id of managed) {
      const el = queryByOrigId(runtime.svg, id) as SVGElement | null;
      if (!el) continue;
      captureOriginal(runtime, el);
      el.style.display = 'none';
    }
    if (active) {
      for (const id of active.showIds || []) {
        const el = queryByOrigId(runtime.svg, id) as SVGElement | null;
        if (!el) continue;
        captureOriginal(runtime, el);
        if (el.getAttribute('display')?.toLowerCase() === 'none') el.removeAttribute('display');
        el.style.display = 'inline';
      }
      for (const id of active.hideIds || []) {
        const el = queryByOrigId(runtime.svg, id) as SVGElement | null;
        if (!el) continue;
        captureOriginal(runtime, el);
        el.style.display = 'none';
      }
    }
  }

  // 2. Toggle visibility + transform bindings
  for (const control of spec.controls) {
    if (control.type !== 'toggle') continue;
    const active = state.values[control.id] === true;
    for (const binding of control.bindings) {
      if (binding.kind === 'visibility') {
        const hide = binding.mode === 'hide' ? active : !active;
        for (const id of binding.targetIds) {
          const el = queryByOrigId(runtime.svg, id) as SVGElement | null;
          if (!el) continue;
          captureOriginal(runtime, el);
          if (!hide && el.getAttribute('display')?.toLowerCase() === 'none') {
            el.removeAttribute('display');
          }
          el.style.display = hide ? 'none' : 'inline';
        }
      } else if (binding.kind === 'transform') {
        applyTransformBinding(runtime, binding, active ? 1 : 0);
      }
    }
  }

  // 3. Slider transform & affine-clip bindings
  for (const control of spec.controls) {
    if (control.type !== 'slider') continue;
    const baseVal = Number(state.values[control.id] ?? control.defaultValue);
    const span = control.max - control.min;
    const pulseNorm =
      overrides[control.id] !== undefined && span > 0
        ? (overrides[control.id] - control.min) / span
        : undefined;
    const trackVal = options.trackOverrides?.[control.id];
    const trackNorm =
      trackVal !== undefined && span > 0 ? (trackVal - control.min) / span : undefined;
    const t = resolveSliderNormalizedValue({
      value: baseVal,
      min: control.min,
      max: control.max,
      pulseNormalized: pulseNorm,
      trackNormalized: trackNorm,
    });
    for (const binding of control.bindings) {
      if (binding.kind === 'transform') {
        applyTransformBinding(runtime, binding, t);
      } else if (binding.kind === 'affine-clip') {
        applyAffineClipBinding(runtime, node, state, control, binding, t);
      }
    }
  }
  for (const { control, elapsed } of actions) {
    const weight = pulseWeight(elapsed, control.pulseMs);
    if (!weight) continue;
    for (const binding of control.bindings ?? []) {
      if (binding.kind === 'transform') {
        applyTransformBinding(runtime, binding, weight);
      } else if (binding.kind === 'visibility') {
        for (const id of binding.targetIds) {
          const el = queryByOrigId(runtime.svg, id) as SVGElement | null;
          if (!el) continue;
          captureOriginal(runtime, el);
          el.style.display = binding.mode === 'hide' ? 'none' : 'inline';
        }
      } else if (binding.kind === 'affine-clip') {
        const slider: SvgSliderControl = {
          id: control.id,
          type: 'slider',
          label: control.label,
          min: 0,
          max: 1,
          defaultValue: 0,
          bindings: [],
        };
        applyAffineClipBinding(runtime, node, state, slider, binding, weight);
      } else if (binding.kind === 'pivot-sway') {
        const selector = binding.targetSelector?.trim();
        const drivers =
          selector && selector !== '[data-pivot]'
            ? runtime.pivotDrivers.filter(({ el }) => matchesOriginalSelector(el, selector))
            : runtime.defaultSwayDrivers;
        for (const pivot of drivers) {
          const angle = weight * (binding.amplitude ?? 2) * pivot.ampScale;
          const prev = pivot.el.getAttribute('transform');
          const rotation = `rotate(${angle.toFixed(2)} ${pivot.px} ${pivot.py})`;
          pivot.el.setAttribute('transform', prev ? prev + ' ' + rotation : rotation);
        }
      }
    }
  }
  applyLayerVisibilityOverrides(runtime, state);
  replayTrackAdapterAfterControls(node, runtime, state, options.skipTrackReplay);
}

function matchesOriginalSelector(el: Element, selector: string) {
  return selector.split(',').some((part) => {
    const query = part.trim();
    if (/^#[A-Za-z_][\w:-]*$/.test(query))
      return el.getAttribute('data-orig-id') === query.slice(1) || el.id === query.slice(1);
    try {
      return el.matches(query);
    } catch {
      return false;
    }
  });
}

function findElementByLayerKey(svg: SVGSVGElement, key: string): Element | null {
  if (key.startsWith('path:')) {
    const p = key.slice(5);
    return svg.querySelector(`[data-layer-path="${CSS.escape(p)}"]`);
  }
  return queryByOrigId(svg, key);
}

export function getScopedOrigId(el: Element): string {
  const origId = (el.getAttribute('data-orig-id') || el.getAttribute('id') || '').trim();
  if (!origId) return '';
  const slots: string[] = [];
  let cursor = el.parentElement;
  while (cursor) {
    const slot = cursor.getAttribute('data-assembly-slot');
    if (slot) slots.unshift(slot);
    cursor = cursor.parentElement;
  }
  return slots.length ? `${slots.join('::')}::${origId}` : origId;
}

export function resolvePresetLayerId(node: SvgArtboardNode, rawId: string): string {
  const runtime = runtimes.get(node.id);
  if (runtime) {
    const el = queryByOrigId(runtime.svg, rawId);
    const id = el?.getAttribute('id')?.trim();
    if (id) return id;
  }
  if (!rawId.includes('::')) return rawId;
  const layers = node.layers ?? [];
  const segments = rawId.split('::');
  const leaf = segments.pop() ?? '';
  let scopeParentId: string | undefined;
  for (const slot of segments) {
    const slotLayerId = `part_${slot}`;
    const found = layers.find((layer) => {
      if (layer.id !== slotLayerId) return false;
      if (!scopeParentId) return true;
      let parent = layer.parentId;
      while (parent) {
        if (parent === scopeParentId) return true;
        parent = layers.find((candidate) => candidate.id === parent)?.parentId;
      }
      return false;
    });
    if (!found) return rawId;
    scopeParentId = found.id;
  }
  if (!scopeParentId) return rawId;
  const inScope = (layerId: string): boolean => {
    let parent = layers.find((candidate) => candidate.id === layerId)?.parentId;
    while (parent) {
      if (parent === scopeParentId) return true;
      parent = layers.find((candidate) => candidate.id === parent)?.parentId;
    }
    return false;
  };
  const exact = layers.find(
    (layer) => inScope(layer.id) && (layer.id === leaf || layer.id.endsWith(`_${leaf}`))
  );
  return exact ? exact.id : rawId;
}

function applyLayerVisibilityOverrides(runtime: ArtboardRuntime, state: NodeQaState) {
  if (!state.hiddenLayers.size && !state.shownLayers.size) return;
  for (const el of Array.from(runtime.svg.querySelectorAll<SVGElement>('[data-layer-path]'))) {
    const key = getLayerOverrideKey(el);
    const origId = (el.getAttribute('data-orig-id') || el.getAttribute('id') || '').trim();
    const scopedId = getScopedOrigId(el);
    const isHidden =
      state.hiddenLayers.has(key) ||
      Boolean(scopedId && state.hiddenLayers.has(scopedId)) ||
      Boolean(origId && !scopedId.includes('::') && state.hiddenLayers.has(origId));
    const isShown =
      state.shownLayers.has(key) ||
      Boolean(scopedId && state.shownLayers.has(scopedId)) ||
      Boolean(origId && !scopedId.includes('::') && state.shownLayers.has(origId));
    if (isHidden) {
      captureOriginal(runtime, el);
      el.style.display = 'none';
    } else if (isShown) {
      captureOriginal(runtime, el);
      if (el.getAttribute('display')?.toLowerCase() === 'none') {
        el.removeAttribute('display');
      }
      if (el.style.display === 'none' || el.getAttribute('data-source-hidden') === 'true') {
        el.style.display = 'inline';
      }
    }
  }
}

export function resetRuntimeLayerVisibility(node: SvgArtboardNode) {
  const st = getQaState(node.id);
  st.hiddenLayers.clear();
  st.shownLayers.clear();
  st.soloLayerId = null;
  st.viewPreset = undefined;
  for (const ctrl of node.spec?.controls ?? []) {
    if (ctrl.type !== 'toggle' || ctrl.bindings.length !== 1) continue;
    if (ctrl.bindings[0].kind === 'visibility') {
      st.values[ctrl.id] = ctrl.defaultValue;
    }
  }
  applyNodeQaVisuals(node);
}

export function applyNodeQaVisuals(node: SvgArtboardNode) {
  const state = getQaState(node.id);
  syncControlValues(node, state);

  const el = world.querySelector<HTMLElement>(`.artboard[data-node-id="${node.id}"]`);
  if (el) {
    const frame = el.querySelector<HTMLElement>('.artboard-frame');
    const host = el.querySelector<HTMLElement>('.artboard-svg-host');
    const coldImg = el.querySelector<HTMLElement>('.artboard-cold-img');
    if (frame) frame.dataset.bg = state.bg;
    if (host) {
      host.dataset.outline = state.outline;
      host.dataset.flipped = String(state.flipped);
    }
    if (coldImg) {
      coldImg.dataset.outline = state.outline;
      coldImg.dataset.flipped = String(state.flipped);
    }
  }

  const runtime = runtimes.get(node.id);
  if (!runtime) return;

  refreshPivotBoneOverlay(runtime, node, state);

  const isolated = state.soloLayerId ? findElementByLayerKey(runtime.svg, state.soloLayerId) : null;
  if (isolated) {
    restoreBaselineTransforms(runtime);
    runtime.trackAdapter?.invalidateCache();
    for (const layerEl of Array.from(
      runtime.svg.querySelectorAll<SVGElement>('[data-layer-path]')
    )) {
      captureOriginal(runtime, layerEl);
      const keep = layerEl.contains(isolated) || isolated.contains(layerEl);
      if (keep && layerEl.getAttribute('display')?.toLowerCase() === 'none') {
        layerEl.removeAttribute('display');
      }
      layerEl.style.display = keep
        ? layerEl.style.display === 'none' || layerEl.getAttribute('data-source-hidden') === 'true'
          ? 'inline'
          : layerEl.style.display
        : 'none';
    }
  } else {
    applyControls(node, runtime, state);
  }

  ensureAnimationLoop();
}

function activeAnimatedBindings(node: SvgArtboardNode, state: NodeQaState) {
  const controls = node.spec?.controls || [];
  const runtime = runtimes.get(node.id);
  const sway: Array<{ targetSelector?: string; amplitude: number; speed: number }> = [];
  const pulses: Array<{ targetControlId: string; intervalSec: number; pulseSec: number }> = [];
  for (const control of controls) {
    if (control.type !== 'toggle' || state.values[control.id] !== true) continue;
    for (const b of control.bindings) {
      if (b.kind === 'pivot-sway') {
        const targetSelector = b.targetSelector?.trim();
        if (
          (!targetSelector || targetSelector === '[data-pivot]') &&
          !runtime?.defaultSwayDrivers.length &&
          !runtime?.linkedSway
        ) {
          continue;
        }
        sway.push({
          targetSelector,
          amplitude: b.amplitude ?? 2.0,
          speed: b.speed ?? 2.4,
        });
      } else if (b.kind === 'auto-pulse') {
        pulses.push({
          targetControlId: b.targetControlId,
          intervalSec: b.intervalSec ?? 3.4,
          pulseSec: b.pulseSec ?? 0.28,
        });
      }
    }
  }
  return { sway, pulses };
}

export function triggerAction(node: SvgArtboardNode, control: SvgActionControl) {
  if (control.targetSegmentId && timelinePlayers.get(node.id)?.replay(control.targetSegmentId))
    return;
  if (!control.bindings?.length) return;
  let pulses = actionPulses.get(node.id);
  if (!pulses) actionPulses.set(node.id, (pulses = new Map()));
  pulses.set(control.id, { control, elapsed: 0 });
  ensureAnimationLoop();
}

function isArtboardVisibleInViewport(id: string): boolean {
  const rect = typeof getViewportWorldRect === 'function' ? getViewportWorldRect(0) : null;
  if (!rect || !state.doc) return true;
  const node = state.doc.nodes.find((entry) => entry.id === id);
  if (!node) return false;
  return (
    node.x + node.width >= rect.x &&
    node.x <= rect.x + rect.width &&
    node.y + node.height >= rect.y &&
    node.y <= rect.y + rect.height
  );
}

export function refreshVisiblePivotOverlays() {
  if (!state.doc) return;
  for (const [id, runtime] of runtimes) {
    const qa = qaStates.get(id);
    if (!qa?.showOverlay) continue;
    const node = state.doc.nodes.find((entry) => entry.id === id);
    if (node) refreshPivotBoneOverlay(runtime, node, qa);
  }
}

function motionActive(id: string) {
  if (!(state.globalMotion || selectedIds.has(id) || state.hoveredArtboard === id)) return false;
  if (qaStates.get(id)?.basePreviewMode) return false;
  return isArtboardVisibleInViewport(id);
}

export function wakeDeclarativeAnimationLoop() {
  ensureAnimationLoop();
}

function motionFrozen() {
  return (
    Boolean(state.interaction) ||
    state.wheelFrozen ||
    document.hidden ||
    Boolean(canvas?.hasAttribute?.('data-stage-active'))
  );
}

export function syncAnimationSelection() {
  const frozen = motionFrozen();
  for (const [id, player] of timelinePlayers) player.setActivity(motionActive(id), frozen);
  for (const id of animatedArtboards.keys()) {
    if (motionActive(id)) continue;
    const node = state.doc?.nodes.find((entry) => entry.id === id);
    const runtime = runtimes.get(id);
    const qa = qaStates.get(id);
    if (node && runtime && qa && !qa.soloLayerId) {
      actionPulses.delete(id);
      applyControls(node, runtime, qa);
    }
    animatedArtboards.delete(id);
  }
  ensureAnimationLoop();
}

const DECLARATIVE_TICKER_KEY = 'declarative-anim';

function ensureAnimationLoop() {
  if (motionFrozen()) {
    unsubscribeFrame(DECLARATIVE_TICKER_KEY);
    state.animRafId = state.previousAnimationTime = undefined;
    return;
  }
  if (state.animRafId !== undefined) return;
  const active = state.doc?.nodes.some((node) => {
    const state = qaStates.get(node.id);
    if (!motionActive(node.id) || !state || state.soloLayerId || !runtimes.has(node.id))
      return false;
    const { sway, pulses } = activeAnimatedBindings(node, state);
    return Boolean(sway.length || pulses.length || actionPulses.get(node.id)?.size);
  });
  if (active) {
    state.previousAnimationTime = performance.now();
    state.animRafId = 1;
    subscribeFrame(DECLARATIVE_TICKER_KEY, tickDeclarativeAnimation);
  }
}

export function seekDeclarativeMotion(node: SvgArtboardNode, time: number) {
  const runtime = runtimes.get(node.id);
  const st = qaStates.get(node.id);
  if (!runtime || !st || st.soloLayerId) return;
  const bindings = activeAnimatedBindings(node, st);
  if (!bindings.sway.length && !bindings.pulses.length) return;
  animatedArtboards.set(node.id, time / (st.playbackSpeed || 1));
  applyDeclarativePose(node, runtime, st, bindings, time / 1000);
}

function applyDeclarativePose(
  node: SvgArtboardNode,
  runtime: ArtboardRuntime,
  st: NodeQaState,
  { sway, pulses }: ReturnType<typeof activeAnimatedBindings>,
  tSec: number
) {
  const pulseOverrides: Record<string, number> = {};
  for (const p of pulses) {
    const target = node.spec?.controls.find(
      (c): c is SvgSliderControl => c.type === 'slider' && c.id === p.targetControlId
    );
    if (!target) continue;
    const wave = evaluateAutoPulseNormalized(tSec, p.intervalSec, p.pulseSec);
    if (wave > 0) {
      const val = target.min + wave * (target.max - target.min);
      pulseOverrides[target.id] = Math.max(pulseOverrides[target.id] ?? target.min, val);
    }
  }

  applyControls(node, runtime, st, pulseOverrides);

  let linkedSwayApplied = false;
  for (const s of sway) {
    let matchSet: Set<Element> | null = null;
    if (s.targetSelector && s.targetSelector !== '[data-pivot]') {
      matchSet = new Set<Element>();
      for (const rawPart of s.targetSelector.split(',')) {
        const part = rawPart.trim();
        if (!part) continue;
        if (/^#[A-Za-z_][\w:-]*$/.test(part)) {
          const found = queryByOrigId(runtime.svg, part.slice(1));
          if (found) matchSet.add(found);
        } else {
          try {
            for (const el of Array.from(runtime.svg.querySelectorAll(part))) {
              matchSet.add(el);
            }
          } catch {
            /* ignore invalid selector */
          }
        }
      }
    }
    const drivers = matchSet ? runtime.pivotDrivers : runtime.defaultSwayDrivers;
    if (!matchSet && !linkedSwayApplied && runtime.linkedSway) {
      runtime.linkedSway.apply(tSec * s.speed);
      linkedSwayApplied = true;
    }
    for (const p of drivers) {
      if (matchSet && !matchSet.has(p.el)) continue;
      const angle = Math.sin(tSec * s.speed + p.phase) * s.amplitude * p.ampScale;
      const rot = `rotate(${angle.toFixed(2)} ${p.px} ${p.py})`;
      const current = p.el.getAttribute('transform') || '';
      p.el.setAttribute('transform', current ? `${current} ${rot}` : rot);
    }
  }
}

function tickDeclarativeAnimation(now: number) {
  if (!state.doc || motionFrozen()) {
    unsubscribeFrame(DECLARATIVE_TICKER_KEY);
    state.animRafId = undefined;
    state.previousAnimationTime = undefined;
    return;
  }
  const elapsed = Math.max(0, now - (state.previousAnimationTime ?? now));
  state.previousAnimationTime = now;
  let needsNextFrame = false;
  for (const node of state.doc.nodes) {
    if (!motionActive(node.id)) continue;
    const st = qaStates.get(node.id);
    const runtime = runtimes.get(node.id);
    if (!st || !runtime || st.soloLayerId) continue;
    const { sway, pulses } = activeAnimatedBindings(node, st);
    const actions = actionPulses.get(node.id);
    if (!sway.length && !pulses.length && !actions?.size) continue;
    const player = timelinePlayers.get(node.id);
    if (player?.available && !player.playing && !actions?.size) {
      continue;
    }
    const time = (animatedArtboards.get(node.id) || 0) + elapsed;
    animatedArtboards.set(node.id, time);
    const tSec = (time / 1000) * (st.playbackSpeed || 1);
    for (const [id, pulse] of actions ?? []) {
      pulse.elapsed += elapsed;
      if (pulse.elapsed >= (pulse.control.pulseMs ?? 320)) actions?.delete(id);
    }
    if (actions && !actions.size) actionPulses.delete(node.id);
    needsNextFrame ||= Boolean(sway.length || pulses.length || actions?.size);

    applyDeclarativePose(node, runtime, st, { sway, pulses }, tSec);
  }
  if (!needsNextFrame) {
    unsubscribeFrame(DECLARATIVE_TICKER_KEY);
    state.animRafId = undefined;
    state.previousAnimationTime = undefined;
  }
}
