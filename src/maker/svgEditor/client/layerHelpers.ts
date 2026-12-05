import type { SvgAssetSpec } from '../controls.js';
import {
  type CssCaseInsensitiveIdMapper,
  rewriteCssSelector,
  rewriteCssSelectorIds,
  rewriteCssUrlIds,
  rewriteInlineCssValues,
} from '../cssScope.js';
import type { SvgArtboardNode } from '../model.js';

export type TransformOrderToken =
  | { kind: 'translate' }
  | { kind: 'rotate' }
  | { kind: 'scale' }
  | { kind: 'raw'; raw: string };

export interface ParsedLayerTransform {
  tx: number;
  ty: number;
  rot: number;
  rotCx?: number;
  rotCy?: number;
  sx: number;
  sy: number;
  extraSegments: string[];
  /** Preserves original relative segment order when present so matrix/skew/TRS multiplication order is never altered. */
  orderedTokens?: TransformOrderToken[];
}

export function parseLayerTransformString(rawInput: string): ParsedLayerTransform {
  const raw = rawInput.trim();
  const out: ParsedLayerTransform = {
    tx: 0,
    ty: 0,
    rot: 0,
    sx: 1,
    sy: 1,
    extraSegments: [],
    orderedTokens: [],
  };
  if (!raw) return out;
  const segments = raw.match(/[a-zA-Z]+\s*\([^)]*\)/g);
  if (!segments) {
    out.extraSegments.push(raw);
    out.orderedTokens!.push({ kind: 'raw', raw });
    return out;
  }
  let sawTranslate = false;
  let sawRotate = false;
  let sawScale = false;
  for (const seg of segments) {
    const trMatch = !sawTranslate
      ? seg.match(/^translate\(\s*([+-]?[\d.eE+-]+)(?:[\s,]+([+-]?[\d.eE+-]+))?\s*\)$/i)
      : null;
    if (trMatch) {
      sawTranslate = true;
      out.tx = Number(trMatch[1]) || 0;
      out.ty = trMatch[2] !== undefined ? Number(trMatch[2]) || 0 : 0;
      out.orderedTokens!.push({ kind: 'translate' });
      continue;
    }
    const rotMatch = !sawRotate
      ? seg.match(
          /^rotate\(\s*([+-]?[\d.eE+-]+)(?:[\s,]+([+-]?[\d.eE+-]+)[\s,]+([+-]?[\d.eE+-]+))?\s*\)$/i
        )
      : null;
    if (rotMatch) {
      sawRotate = true;
      out.rot = Number(rotMatch[1]) || 0;
      if (rotMatch[2] !== undefined && rotMatch[3] !== undefined) {
        out.rotCx = Number(rotMatch[2]);
        out.rotCy = Number(rotMatch[3]);
      }
      out.orderedTokens!.push({ kind: 'rotate' });
      continue;
    }
    const scMatch = !sawScale
      ? seg.match(/^scale\(\s*([+-]?[\d.eE+-]+)(?:[\s,]+([+-]?[\d.eE+-]+))?\s*\)$/i)
      : null;
    if (scMatch) {
      sawScale = true;
      out.sx = Number(scMatch[1]);
      if (!Number.isFinite(out.sx)) out.sx = 1;
      out.sy = scMatch[2] !== undefined ? Number(scMatch[2]) : out.sx;
      if (!Number.isFinite(out.sy)) out.sy = out.sx;
      out.orderedTokens!.push({ kind: 'scale' });
      continue;
    }
    const trimmed = seg.trim();
    out.extraSegments.push(trimmed);
    out.orderedTokens!.push({ kind: 'raw', raw: trimmed });
  }
  return out;
}

export function formatLayerTransform(tf: ParsedLayerTransform): string {
  const fmt = (n: number) => {
    const r = Math.round(n * 1000) / 1000;
    return Object.is(r, -0) ? '0' : String(r);
  };
  const renderTranslate = (): string | null =>
    Math.abs(tf.tx) > 0.0005 || Math.abs(tf.ty) > 0.0005
      ? `translate(${fmt(tf.tx)} ${fmt(tf.ty)})`
      : null;
  const renderRotate = (): string | null => {
    if (Math.abs(tf.rot) <= 0.0005) return null;
    if (Number.isFinite(tf.rotCx) && Number.isFinite(tf.rotCy)) {
      return `rotate(${fmt(tf.rot)} ${fmt(tf.rotCx!)} ${fmt(tf.rotCy!)})`;
    }
    return `rotate(${fmt(tf.rot)})`;
  };
  const renderScale = (): string | null => {
    if (Math.abs(tf.sx - 1) <= 0.0005 && Math.abs(tf.sy - 1) <= 0.0005) return null;
    return Math.abs(tf.sx - tf.sy) < 0.0005
      ? `scale(${fmt(tf.sx)})`
      : `scale(${fmt(tf.sx)} ${fmt(tf.sy)})`;
  };

  if (tf.orderedTokens && tf.orderedTokens.length > 0) {
    const parts: string[] = [];
    const seen = new Set<'translate' | 'rotate' | 'scale'>();
    for (const token of tf.orderedTokens) {
      if (token.kind === 'translate') {
        seen.add('translate');
        const rendered = renderTranslate();
        if (rendered) parts.push(rendered);
      } else if (token.kind === 'rotate') {
        seen.add('rotate');
        const rendered = renderRotate();
        if (rendered) parts.push(rendered);
      } else if (token.kind === 'scale') {
        seen.add('scale');
        const rendered = renderScale();
        if (rendered) parts.push(rendered);
      } else if (token.raw.trim()) {
        parts.push(token.raw.trim());
      }
    }
    // Any newly edited TRS component that wasn't originally present gets prepended in standard order.
    const added: string[] = [];
    if (!seen.has('translate')) {
      const rendered = renderTranslate();
      if (rendered) added.push(rendered);
    }
    if (!seen.has('rotate')) {
      const rendered = renderRotate();
      if (rendered) added.push(rendered);
    }
    if (!seen.has('scale')) {
      const rendered = renderScale();
      if (rendered) added.push(rendered);
    }
    return [...added, ...parts].join(' ');
  }

  const parts: string[] = [];
  const tr = renderTranslate();
  if (tr) parts.push(tr);
  const rot = renderRotate();
  if (rot) parts.push(rot);
  const sc = renderScale();
  if (sc) parts.push(sc);
  for (const extra of tf.extraSegments) {
    if (extra.trim()) parts.push(extra.trim());
  }
  return parts.join(' ');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function asciiLower(value: string): string {
  return value.replace(/[A-Z]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) + 32));
}

export function buildCaseInsensitiveRenameMapper(
  oldId: string,
  newId: string,
  allEls?: readonly Element[]
): CssCaseInsensitiveIdMapper {
  const targetLower = asciiLower(oldId);
  const targets: string[] = [newId];
  if (allEls) {
    for (const el of allEls) {
      const eid = (el.getAttribute('id') || '').trim();
      if (!eid || eid === oldId || eid === newId) continue;
      if (asciiLower(eid) === targetLower && !targets.includes(eid)) {
        targets.push(eid);
      }
    }
  }
  return (lowerId: string) => (lowerId === targetLower ? targets : undefined);
}

/**
 * Rewrites `#oldId` ONLY in CSS selector preludes (including CSS Nesting selectors like `.outer { & #old { ... } }`,
 * while preserving hex colors like `#fff` in declarations) and rewrites `url(#oldId)` inside declaration blocks.
 */
function rewriteStyleCssIdReferences(
  cssText: string,
  oldId: string,
  newId: string,
  mapCaseInsensitiveId?: CssCaseInsensitiveIdMapper
): string {
  return rewriteCssSelectorIds(
    cssText,
    (id) => (id === oldId ? newId : undefined),
    (id) => (id === oldId ? newId : undefined),
    mapCaseInsensitiveId ? { mapCaseInsensitiveId } : undefined
  );
}

const SVG_URL_PRESENTATION_ATTRS = new Set([
  'fill',
  'stroke',
  'clip-path',
  'mask',
  'filter',
  'marker',
  'marker-start',
  'marker-mid',
  'marker-end',
  'shape-inside',
  'shape-subtract',
  'cursor',
]);

function localElementName(node: Element): string {
  const raw = node.localName || node.tagName || '';
  const colon = raw.indexOf(':');
  return (colon >= 0 ? raw.slice(colon + 1) : raw).toLowerCase();
}

export function rewriteSvgReferencesForIdRename(
  svgEl: Element,
  oldId: string,
  newId: string
): void {
  if (!oldId || !newId || oldId === newId) return;
  const escapedOld = escapeRegExp(oldId);
  const mapRenamedId = (id: string) => (id === oldId ? newId : undefined);
  const smilTimingRe = new RegExp(`(^|[;\\s])${escapedOld}(?=\\.)`, 'g');
  const allEls = [svgEl, ...Array.from(svgEl.querySelectorAll('*'))];
  const mapCaseInsensitiveId = buildCaseInsensitiveRenameMapper(oldId, newId, allEls);
  for (const node of allEls) {
    for (const attr of Array.from(node.attributes)) {
      const name = attr.name.toLowerCase();
      const attrLocal = (attr.localName || name.split(':').pop() || '').toLowerCase();
      const val = attr.value;
      if (
        name === 'href' ||
        name === 'xlink:href' ||
        (attr.namespaceURI === 'http://www.w3.org/1999/xlink' && attrLocal === 'href')
      ) {
        if (val.trim() === `#${oldId}`) {
          node.setAttribute(attr.name, `#${newId}`);
        }
      } else if (name === 'begin' || name === 'end') {
        const replaced = val.replace(smilTimingRe, `$1${newId}`);
        if (replaced !== val) node.setAttribute(attr.name, replaced);
      } else if (name === 'style') {
        const replaced = rewriteInlineCssValues(val, mapRenamedId, (_prop, v) => v);
        if (replaced !== val) node.setAttribute(attr.name, replaced);
      } else if (SVG_URL_PRESENTATION_ATTRS.has(name)) {
        const replaced = rewriteCssUrlIds(val, mapRenamedId);
        if (replaced !== val) node.setAttribute(attr.name, replaced);
      }
    }
    const tag = localElementName(node);
    if (tag === 'style' && node.textContent) {
      const rewritten = rewriteStyleCssIdReferences(
        node.textContent,
        oldId,
        newId,
        mapCaseInsensitiveId
      );
      if (rewritten !== node.textContent) {
        node.textContent = rewritten;
      }
    } else if (
      tag === 'metadata' &&
      (node.getAttribute('id') === 'maker-spec' ||
        node.getAttribute('type') === 'application/maker-svg-spec+json') &&
      node.textContent
    ) {
      try {
        const parsed = JSON.parse(node.textContent) as SvgAssetSpec;
        const rewritten = rewriteSpecLayerId(parsed, oldId, newId, mapCaseInsensitiveId);
        if (rewritten?.changed) {
          node.textContent = JSON.stringify(rewritten.spec);
        }
      } catch {
        // Keep invalid metadata untouched
      }
    }
  }
}

export function rewriteSpecLayerId(
  spec: SvgAssetSpec | undefined,
  oldId: string,
  newId: string,
  mapCaseInsensitiveId?: CssCaseInsensitiveIdMapper
): { spec: SvgAssetSpec; changed: boolean } | undefined {
  if (!spec || !oldId || !newId || oldId === newId) return undefined;
  let changed = false;
  const ciMapper = mapCaseInsensitiveId ?? buildCaseInsensitiveRenameMapper(oldId, newId);
  const mapId = (id: string) => {
    if (id === oldId) {
      changed = true;
      return newId;
    }
    return id;
  };
  const mapIds = (ids?: string[]) => ids?.map(mapId);
  const mapSelector = (sel?: string) => {
    if (!sel) return sel;
    const next = rewriteCssSelector(sel, (id) => (id === oldId ? newId : undefined), ciMapper);
    if (next !== sel) changed = true;
    return next;
  };
  const nextSpec: SvgAssetSpec = {
    ...spec,
    controls: spec.controls.map((control) => {
      if (control.type === 'select') {
        return {
          ...control,
          ...(control.managedIds ? { managedIds: mapIds(control.managedIds) } : {}),
          options: control.options.map((opt) => ({
            ...opt,
            ...(opt.showIds ? { showIds: mapIds(opt.showIds) } : {}),
            ...(opt.hideIds ? { hideIds: mapIds(opt.hideIds) } : {}),
          })),
        };
      }
      if ('bindings' in control && control.bindings) {
        return {
          ...control,
          bindings: control.bindings.map((b) => {
            if (b.kind === 'visibility' || b.kind === 'transform') {
              return { ...b, targetIds: mapIds(b.targetIds) ?? [] };
            }
            if (b.kind === 'affine-clip') {
              return {
                ...b,
                ...(b.targetSelector ? { targetSelector: mapSelector(b.targetSelector) } : {}),
                ...(b.crossfadeTargetGroup
                  ? { crossfadeTargetGroup: mapId(b.crossfadeTargetGroup) }
                  : {}),
              };
            }
            if (b.kind === 'pivot-sway' && b.targetSelector) {
              return { ...b, targetSelector: mapSelector(b.targetSelector) };
            }
            return b;
          }),
        };
      }
      return control;
    }),
    ...(spec.viewPresets
      ? {
          viewPresets: spec.viewPresets.map((vp) => ({
            ...vp,
            ...(vp.hideLayerIds ? { hideLayerIds: mapIds(vp.hideLayerIds) } : {}),
            ...(vp.showOnlyLayerIds ? { showOnlyLayerIds: mapIds(vp.showOnlyLayerIds) } : {}),
          })),
        }
      : {}),
  };
  return changed ? { spec: nextSpec, changed: true } : undefined;
}

export function isBlankArtboardPlaceholder(
  node: Pick<SvgArtboardNode, 'byteSize' | 'layers' | 'assembly' | 'capabilities'>
): boolean {
  if (node.assembly || node.capabilities?.hasAnimation) return false;
  if (node.byteSize > 220) return false;
  const layers = node.layers ?? [];
  if (
    layers.length === 1 &&
    layers[0].id === 'layer-1' &&
    layers[0].tag === 'g' &&
    !layers[0].bbox
  ) {
    return true;
  }
  return false;
}

export function hitTestArtboardLayerPath(
  host: {
    style?: { pointerEvents: string };
    shadowRoot?: {
      elementsFromPoint?: (x: number, y: number) => Element[];
      querySelector?: (sel: string) => Element | null;
    } | null;
  } | null,
  clientX: number,
  clientY: number
): string | null {
  const shadow = host?.shadowRoot;
  if (!shadow || typeof shadow.elementsFromPoint !== 'function') return null;
  const prevHostPe = host?.style?.pointerEvents;
  const svgEl = shadow.querySelector?.('svg') as
    | (Element & { style?: { pointerEvents: string } })
    | null;
  const prevSvgPe = svgEl?.style?.pointerEvents;
  if (host?.style) host.style.pointerEvents = 'auto';
  if (svgEl?.style) svgEl.style.pointerEvents = 'auto';
  try {
    const hits = shadow.elementsFromPoint(clientX, clientY);
    for (const el of hits) {
      if (el.closest('[data-qa-overlay]')) continue;
      const layerEl = el.closest('[data-layer-path]');
      const path = layerEl?.getAttribute('data-layer-path');
      if (path) return path;
    }
    return null;
  } finally {
    if (host?.style && prevHostPe !== undefined) host.style.pointerEvents = prevHostPe;
    if (svgEl?.style && prevSvgPe !== undefined) svgEl.style.pointerEvents = prevSvgPe;
  }
}
