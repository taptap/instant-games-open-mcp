import { isDegenerateBezierSegment } from './trackSampler.js';
import { createHash } from 'node:crypto';

import {
  isMakerSvgMetadata,
  parseInlineSvgSpec,
  validateSvgAssetSpec,
  type SvgAssetSpec,
} from './controls.js';
import {
  asciiLower,
  rewriteCssSelectorIds,
  rewriteCssUrlIds,
  rewriteInlineCssDeclarations,
  rewriteInlineCssValues,
  rewriteCssKeyframeName,
  rewriteCssAnimationValue,
} from './cssScope.js';
import type {
  SvgArtboardKind,
  SvgCapabilities,
  SvgLayerSummary,
  SvgQaIssue,
  SvgQaSummary,
  SvgViewBox,
  SvgWorldRect,
  SvgDeliveryReadiness,
  SvgValidationProfile,
} from './model.js';
import { SvgStoreError } from './model.js';
import {
  SVG_NS,
  XLINK_NS,
  INVALID_XML_CHAR,
  invalidSvg,
  isSvgElement,
  parseSvgXml,
  xmlValue,
  type SvgXml,
  type XmlElement,
  type XmlSpan,
  type XmlAttribute,
} from './svgXml.js';
import { inferBuiltinPresetSpec } from './presets.js';
import { findSvgDeclarativeDriver, validateTracksAgainstSvg } from './trackSampler.js';
import {
  applyPoint,
  formatSvgMatrix,
  identity,
  invert,
  multiply,
  parseSvgTransform,
  transformRect,
} from './affine2d.js';
import {
  TRACK_ERROR_CODES,
  type ReparentLayerRequest,
  type ReparentLayerResult,
  type SetPivotChange,
  type SetPivotEdit,
  type SvgLayerGeometryAnchor,
  type Vec2,
} from './tracksContract.js';

export const MAX_SVG_BYTES = 5 * 1024 * 1024;
const MAX_LAYERS = 240;
const MAX_LAYER_DEPTH = 8;
const MAX_QA_ISSUES = 40;

export interface ParsedSvgInfo {
  viewBox: SvgViewBox;
  displayWidth: number;
  displayHeight: number;
  byteSize: number;
  contentHash: string;
  layers: SvgLayerSummary[];
  capabilities: SvgCapabilities;
  qa: SvgQaSummary;
  inferredSpec?: SvgAssetSpec;
  spec?: SvgAssetSpec;
  hasExplicitViewBox: boolean;
}

export function buildCapabilitiesWithSpec(
  base: SvgCapabilities,
  spec?: SvgAssetSpec,
  partCount?: number
): SvgCapabilities {
  const controlCount = spec?.controls.length ?? 0;
  const trackCount = spec?.timeline?.tracks?.length ?? 0;
  const specOrigin = !spec
    ? 'none'
    : spec.source === 'auto' || spec.source === 'preset'
      ? 'auto'
      : (spec.source ?? 'explicit');
  const hasControls = (specOrigin === 'explicit' || specOrigin === 'inline') && controlCount > 0;
  const isAssembly = typeof partCount === 'number' && partCount > 0;
  const kind: SvgArtboardKind = isAssembly
    ? 'assembly'
    : controlCount > 0 ||
        spec?.timeline ||
        base.hasAnimation ||
        base.hasAffineClip ||
        base.hasPivots
      ? 'interactive'
      : base.hasLayers
        ? 'layered'
        : 'static';
  return {
    ...base,
    kind,
    hasControls,
    hasAutoControls: specOrigin === 'auto' && controlCount > 0,
    specOrigin,
    controlCount,
    trackCount,
    hasTracks: trackCount > 0,
    timelineTracksV1: true,
    ...(trackCount ? { hasAnimation: true } : {}),
    ...(isAssembly ? { partCount } : {}),
  };
}

function parseLength(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  const match = trimmed.match(/^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(px|pt|pc|mm|cm|in)?$/i);
  if (!match) return undefined;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value <= 0) return undefined;
  const unit = (match[2] || 'px').toLowerCase();
  const factor =
    unit === 'pt'
      ? 96 / 72
      : unit === 'pc'
        ? 16
        : unit === 'in'
          ? 96
          : unit === 'cm'
            ? 96 / 2.54
            : unit === 'mm'
              ? 96 / 25.4
              : 1;
  return value * factor;
}

function parseViewBox(raw: string | undefined): SvgViewBox | undefined {
  if (!raw) return undefined;
  const parts = raw
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return undefined;
  const [minX, minY, width, height] = parts;
  if (width <= 0 || height <= 0) return undefined;
  return { minX, minY, width, height };
}

export function computeArtboardDisplaySize(viewBox: SvgViewBox): { width: number; height: number } {
  const aspect = viewBox.width / viewBox.height;
  const safeAspect =
    Number.isFinite(aspect) && aspect > 0 ? Math.min(8, Math.max(0.125, aspect)) : 1;
  const maxSide = Math.max(viewBox.width, viewBox.height);
  const targetMax = maxSide < 180 ? 360 : maxSide > 560 ? 520 : Math.round(maxSide);
  if (safeAspect >= 1) {
    const width = Math.max(140, Math.min(560, Math.round(targetMax)));
    const height = Math.max(96, Math.round(width / safeAspect));
    return { width, height };
  }
  const height = Math.max(140, Math.min(560, Math.round(targetMax)));
  const width = Math.max(96, Math.round(height * safeAspect));
  return { width, height };
}

type Point = [number, number];
type AxisTransform = [number, number, number, number];

const SVG_NUMBER = /[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi;
const PATH_TOKEN = /[a-df-z]|[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi;

function numberList(value: string): number[] {
  return (value.match(SVG_NUMBER) ?? []).map(Number);
}

class GeometryBounds {
  private left = Infinity;
  private top = Infinity;
  private right = -Infinity;
  private bottom = -Infinity;

  add(x: number, y: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    this.left = Math.min(this.left, x);
    this.top = Math.min(this.top, y);
    this.right = Math.max(this.right, x);
    this.bottom = Math.max(this.bottom, y);
  }

  include(rect?: SvgWorldRect): void {
    if (!rect) return;
    this.add(rect.x, rect.y);
    this.add(rect.x + rect.width, rect.y + rect.height);
  }

  rectangle(): SvgWorldRect | undefined {
    if (!Number.isFinite(this.left)) return undefined;
    const width = this.right - this.left;
    const height = this.bottom - this.top;
    if (!Number.isFinite(width) || !Number.isFinite(height)) return undefined;
    return { x: this.left, y: this.top, width, height };
  }
}

function axisTransform(value: string): AxisTransform {
  let sx = 1,
    sy = 1,
    tx = 0,
    ty = 0;
  for (const [, name, args] of value.matchAll(/([a-z]+)\s*\(([^)]*)\)/gi)) {
    const numbers = numberList(args);
    if (numbers.length < 1 || numbers.length > 2 || !numbers.every(Number.isFinite)) continue;
    const [x, y] = numbers;
    if (name === 'translate') {
      tx += sx * x;
      ty += sy * (y ?? 0);
    } else if (name === 'scale') {
      sx *= x;
      sy *= y ?? x;
    }
  }
  return [sx, sy, tx, ty];
}

function transformPoint([x, y]: Point, [sx, sy, tx, ty]: AxisTransform): Point {
  return [x * sx + tx, y * sy + ty];
}

function transformBounds(rect: SvgWorldRect, transform: AxisTransform): SvgWorldRect | undefined {
  const bounds = new GeometryBounds();
  bounds.add(...transformPoint([rect.x, rect.y], transform));
  bounds.add(...transformPoint([rect.x + rect.width, rect.y + rect.height], transform));
  return bounds.rectangle();
}

function curveExtrema(points: number[]): number[] {
  const [p0, p1, p2, p3] = points;
  if (p3 === undefined) {
    const divisor = p0 - 2 * p1 + p2;
    return divisor ? [(p0 - p1) / divisor] : [];
  }
  const a = -p0 + 3 * p1 - 3 * p2 + p3;
  const b = 2 * (p0 - 2 * p1 + p2);
  const c = p1 - p0;
  if (!a) return b ? [-c / b] : [];
  const d = b * b - 4 * a * c;
  if (d < 0) return [];
  return [(-b + Math.sqrt(d)) / (2 * a), (-b - Math.sqrt(d)) / (2 * a)];
}

function includeCurve(bounds: GeometryBounds, points: Point[]): void {
  const evaluate = (t: number): Point => {
    let values = points;
    while (values.length > 1) {
      values = values
        .slice(0, -1)
        .map(([x, y], index) => [
          x + t * (values[index + 1][0] - x),
          y + t * (values[index + 1][1] - y),
        ]);
    }
    return values[0];
  };
  for (const axis of [0, 1]) {
    for (const t of curveExtrema(points.map((p) => p[axis]))) {
      if (t > 0 && t < 1) bounds.add(...evaluate(t));
    }
  }
}

function includeArc(bounds: GeometryBounds, from: Point, to: Point, args: number[]): void {
  let rx = Math.abs(args[0]),
    ry = Math.abs(args[1]);
  if (!rx || !ry || (from[0] === to[0] && from[1] === to[1])) return;
  const angle = ((args[2] % 360) * Math.PI) / 180;
  const cos = Math.cos(angle),
    sin = Math.sin(angle);
  const dx = (from[0] - to[0]) / 2,
    dy = (from[1] - to[1]) / 2;
  const x = cos * dx + sin * dy,
    y = -sin * dx + cos * dy;
  const ratio = Math.hypot(x / rx, y / ry);
  if (ratio > 1) {
    rx *= ratio;
    ry *= ratio;
  }
  const xx = (x / rx) ** 2,
    yy = (y / ry) ** 2;
  const scale = (args[3] === args[4] ? -1 : 1) * Math.sqrt(Math.max(0, (1 - xx - yy) / (xx + yy)));
  const px = (scale * rx * y) / ry,
    py = (-scale * ry * x) / rx;
  const cx = cos * px - sin * py + (from[0] + to[0]) / 2;
  const cy = sin * px + cos * py + (from[1] + to[1]) / 2;
  const start = Math.atan2((y - py) / ry, (x - px) / rx);
  const end = Math.atan2((-y - py) / ry, (-x - px) / rx);
  const tau = 2 * Math.PI;
  const wrap = (value: number) => ((value % tau) + tau) % tau;
  const sweep = args[4] ? 1 : -1;
  const span = wrap(sweep * (end - start));
  const extremumX = Math.atan2(-ry * sin, rx * cos);
  const extremumY = Math.atan2(ry * cos, rx * sin);
  for (const t of [extremumX, extremumX + Math.PI, extremumY, extremumY + Math.PI]) {
    if (wrap(sweep * (t - start)) <= span + 1e-10) {
      bounds.add(
        cx + rx * cos * Math.cos(t) - ry * sin * Math.sin(t),
        cy + rx * sin * Math.cos(t) + ry * cos * Math.sin(t)
      );
    }
  }
}

const PATH_ARITY: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7 };

function pathBounds(path: string): SvgWorldRect | undefined {
  const bounds = new GeometryBounds();
  const tokens = path.match(PATH_TOKEN) ?? [];
  let command = '';
  let current: Point = [0, 0];
  let first: Point = [0, 0];
  let previous = '';
  let handle: Point = [0, 0];
  for (let i = 0; i < tokens.length; ) {
    if (/^[a-z]$/i.test(tokens[i])) {
      command = tokens[i++];
      if (command.toUpperCase() === 'Z') {
        bounds.add(...current);
        bounds.add(...first);
        current = first;
        previous = 'Z';
        command = '';
        continue;
      }
    }
    const op = command.toUpperCase();
    const arity = PATH_ARITY[op];
    if (!arity || (i === tokens.length && op !== 'Z')) break;
    const args: number[] = [];
    for (let slot = 0; slot < arity && i < tokens.length; slot += 1) {
      const token = tokens[i];
      if (op === 'A' && (slot === 3 || slot === 4) && /^[01]/.test(token)) {
        args.push(Number(token[0]));
        if (token.length === 1) i += 1;
        else tokens[i] = token.slice(1);
      } else {
        const n = Number(token);
        if (!Number.isFinite(n)) break;
        args.push(n);
        i += 1;
      }
    }
    if (args.length !== arity) break;
    const offset = command === op ? [0, 0] : current;
    const point = (slot: number): Point => [args[slot] + offset[0], args[slot + 1] + offset[1]];
    const reflect = (): Point => [2 * current[0] - handle[0], 2 * current[1] - handle[1]];
    let target: Point;
    if (op === 'H') target = [args[0] + offset[0], current[1]];
    else if (op === 'V') target = [current[0], args[0] + offset[1]];
    else target = point(arity - 2);
    if (op === 'M') {
      first = target;
      command = command === 'M' ? 'L' : 'l';
    } else {
      bounds.add(...current);
      bounds.add(...target);
      if (op === 'C' || op === 'S') {
        const entering =
          op === 'C' ? point(0) : ['C', 'S'].includes(previous) ? reflect() : current;
        handle = point(arity - 4);
        includeCurve(bounds, [current, entering, handle, target]);
      } else if (op === 'Q' || op === 'T') {
        handle = op === 'Q' ? point(0) : ['Q', 'T'].includes(previous) ? reflect() : current;
        includeCurve(bounds, [current, handle, target]);
      } else if (op === 'A') {
        includeArc(bounds, current, target, args);
      }
    }
    current = target;
    previous = op;
  }
  return bounds.rectangle();
}

const GEOMETRY_TAGS = new Set([
  'rect',
  'circle',
  'ellipse',
  'line',
  'polygon',
  'polyline',
  'image',
  'text',
  'path',
]);

function primitiveBounds(tag: string, element: XmlElement): SvgWorldRect | undefined {
  const n = (name: string, fallback = 0) => {
    const raw = xmlValue(element, name);
    const match = raw?.trim().match(/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?(?:px)?$/i);
    const value = match ? Number(match[0].replace(/px$/i, '')) : NaN;
    return Number.isFinite(value) ? value : fallback;
  };
  const bounds = new GeometryBounds();
  if (tag === 'path') return pathBounds(xmlValue(element, 'd') ?? '');
  if (tag === 'rect' || tag === 'image') {
    const width = n('width'),
      height = n('height');
    if (width < 0 || height < 0) return undefined;
    bounds.add(n('x'), n('y'));
    bounds.add(n('x') + width, n('y') + height);
  } else if (tag === 'circle' || tag === 'ellipse') {
    const rx = tag === 'circle' ? n('r') : n('rx');
    const ry = tag === 'circle' ? rx : n('ry');
    if (rx < 0 || ry < 0) return undefined;
    bounds.add(n('cx') - rx, n('cy') - ry);
    bounds.add(n('cx') + rx, n('cy') + ry);
  } else if (tag === 'line') {
    bounds.add(n('x1'), n('y1'));
    bounds.add(n('x2'), n('y2'));
  } else if (tag === 'polygon' || tag === 'polyline') {
    const points = numberList(xmlValue(element, 'points') ?? '');
    for (let i = 1; i < points.length; i += 2) bounds.add(points[i - 1], points[i]);
  } else if (tag === 'text') {
    const content = element.text?.join('').trim();
    if (!content) return undefined;
    const size = n('font-size', 16);
    const width =
      [...content].reduce((sum, char) => sum + (char.codePointAt(0)! > 0xff ? 1 : 0.6), 0) * size;
    const anchor = xmlValue(element, 'text-anchor');
    const x = n('x') - width * (anchor === 'middle' ? 0.5 : anchor === 'end' ? 1 : 0);
    bounds.add(x, n('y') - size * 0.8);
    bounds.add(x + width, n('y') + size * 0.2);
  }
  return bounds.rectangle();
}

export interface SvgLayerPatch {
  label?: string | null;
  pivot?: [number, number];
  clearPivot?: boolean;
  transform?: string | null;
  display?: 'none' | 'inline' | 'clear';
  replaceXml?: string;
}

function stripInlineStyleDisplay(style: string): string | undefined {
  const remaining = rewriteInlineCssDeclarations(style, (declaration, name) =>
    name === 'display' ? undefined : declaration
  );
  return remaining === style ? style : remaining.trim() || undefined;
}

export function patchSvgLayer(svg: string, layerId: string, patch: SvgLayerPatch): string {
  return patchSvgLayerWithTarget(svg, layerId, patch).content;
}

export function patchSvgLayerWithTarget(
  svg: string,
  layerId: string,
  patch: SvgLayerPatch
): { content: string; replacesRoot: boolean } {
  const document = parseSvgXml(svg);
  const target = uniqueLayerTarget(layerIdentityIndex(document).byId, layerId);
  if (patch.clearPivot && patch.pivot !== undefined) {
    throw new SvgStoreError('pivot 和 clearPivot 只能选一个。', 400, 'INVALID_ARGS');
  }
  if (
    patch.pivot !== undefined &&
    (!Array.isArray(patch.pivot) ||
      patch.pivot.length !== 2 ||
      !patch.pivot.every((n) => typeof n === 'number' && Number.isFinite(n)))
  ) {
    throw new SvgStoreError('pivot 必须包含两个有限数字。', 400, 'INVALID_ARGS');
  }
  for (const field of [patch.label, patch.transform, patch.replaceXml]) {
    if (field != null && (typeof field !== 'string' || INVALID_XML_CHAR.test(field))) {
      throw new SvgStoreError('图层属性包含无效文本。', 400, 'INVALID_ARGS');
    }
  }
  if (patch.display !== undefined && !['none', 'inline', 'clear'].includes(patch.display)) {
    throw new SvgStoreError('display 必须为 none、inline 或 clear。', 400, 'INVALID_ARGS');
  }
  if (patch.replaceXml !== undefined && typeof patch.replaceXml !== 'string') {
    throw new SvgStoreError('replaceXml 必须是有效的 SVG 文本。', 400, 'INVALID_LAYER_XML');
  }
  const replacement = patch.replaceXml?.trim();
  const updates = new Map<string, string | undefined>();
  let source = svg;
  let edited = target;
  if (replacement !== undefined) {
    const parentNamespaces = parseSvgXml(svg, target.start).layerParentNamespaces;
    const namespaces = [...(parentNamespaces ?? [])]
      .filter(([prefix]) => prefix !== 'xml')
      .map(
        ([prefix, namespace]) =>
          ' xmlns' + (prefix ? ':' + prefix : '') + '="' + escapeXmlAttribute(namespace) + '"'
      );
    // The wrapper uses its own prefix so the replacement inherits the original default namespace.
    let wrapperPrefix = 'maker';
    while (parentNamespaces?.has(wrapperPrefix)) wrapperPrefix += '_';
    const wrapper =
      '<' +
      wrapperPrefix +
      ':svg xmlns:' +
      wrapperPrefix +
      '="' +
      SVG_NS +
      '"' +
      namespaces.join('') +
      '>';
    source = wrapper + replacement + '</' + wrapperPrefix + ':svg>';
    const invalidReplacement = () =>
      new SvgStoreError('替换内容须为一个有效且受支持的 SVG 元素。', 400, 'INVALID_LAYER_XML');
    try {
      const fragment = parseSvgXml(source);
      const element = fragment.elements[1];
      if (
        !element ||
        element.start !== wrapper.length ||
        element.end !== wrapper.length + replacement.length ||
        (target === document.root && element.localName !== 'svg') ||
        fragment.elements
          .slice(1)
          .some(
            (item) =>
              isUnsafeElement(item) ||
              [...item.attrs.values()].some(
                (attr) =>
                  isEventAttribute(attr.localName) ||
                  (isHrefAttribute(attr) && isUnsafeHref(attr.value))
              )
          )
      ) {
        throw invalidReplacement();
      }
      edited = element;
    } catch (error) {
      if (error instanceof SvgStoreError && error.code === 'INVALID_LAYER_XML') throw error;
      throw invalidReplacement();
    }
    updates.set('id', xmlValue(target, 'id') ?? layerId);
    updates.set('data-orig-id', xmlValue(target, 'data-orig-id'));
  }
  if (patch.label !== undefined) updates.set('data-label', patch.label?.trim() || undefined);
  if (patch.pivot !== undefined || patch.clearPivot)
    updates.set('data-pivot', patch.pivot?.join(' '));
  if (patch.transform !== undefined) updates.set('transform', patch.transform?.trim() || undefined);
  if (patch.display !== undefined) {
    updates.set('display', patch.display === 'clear' ? undefined : patch.display);
    const style = xmlValue(edited, 'style');
    if (style !== undefined) {
      const nextStyle = stripInlineStyleDisplay(style);
      if (nextStyle !== style) updates.set('style', nextStyle);
    }
  }
  const result =
    svg.slice(0, target.start) +
    renderXmlOpen(source, edited, updates) +
    source.slice(edited.openEnd, edited.end) +
    svg.slice(target.end);
  if (replacement !== undefined) {
    try {
      parseSvgXml(result);
    } catch {
      throw new SvgStoreError('替换后 SVG 文档无效。', 400, 'INVALID_LAYER_XML');
    }
  }
  return { content: result, replacesRoot: replacement !== undefined && target === document.root };
}

function hasDuplicatedHiddenFrames(elements: XmlElement[]): boolean {
  const signatures = new Map<XmlElement, { count: number; hash: number }>();
  const siblingGroups = new Map<XmlElement, Map<number, number>>();
  for (let i = elements.length - 1; i >= 0; i--) {
    const el = elements[i];
    const nested = signatures.get(el) ?? { count: 0, hash: 0 };
    const tagHash = [...el.localName].reduce(
      (sum, char) => Math.imul(sum, 31) + char.charCodeAt(0),
      0
    );
    const hash = (nested.hash + Math.imul(31, tagHash)) | 0;
    if (el.parent) {
      const parent = signatures.get(el.parent) ?? { count: 0, hash: 0 };
      parent.count += nested.count + 1;
      parent.hash = (Math.imul(parent.hash, 31) + hash) | 0;
      signatures.set(el.parent, parent);
      if (
        el.localName === 'g' &&
        nested.count >= 24 &&
        (xmlValue(el, 'display') === 'none' ||
          /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0)(?=\s*(?:!important|;|$))/i.test(
            xmlValue(el, 'style') ?? ''
          ) ||
          xmlValue(el, 'visibility') === 'hidden' ||
          xmlValue(el, 'opacity') === '0')
      ) {
        const siblings = siblingGroups.get(el.parent) ?? new Map<number, number>();
        const count = (siblings.get(hash) ?? 0) + 1;
        if (count >= 4) return true;
        siblings.set(hash, count);
        siblingGroups.set(el.parent, siblings);
      }
    }
  }
  return false;
}

function analyzeStructure(
  document: SvgXml,
  hasExplicitViewBox: boolean,
  byteSize: number
): {
  layers: SvgLayerSummary[];
  capabilities: SvgCapabilities;
  qa: SvgQaSummary;
  inferredSpec?: SvgAssetSpec;
  hiddenLayers: SvgLayerSummary[];
  hasArtwork: boolean;
} {
  const { root } = document;
  const elements = document.elements.filter((element) => isSvgElement(element, root));
  const styles = elements
    .filter((element) => element.localName === 'style')
    .map((element) => xmlElementText(element).replace(/\/\*[\s\S]*?\*\//g, ''));
  let animationCount = elements.filter(({ localName }) =>
    ['animate', 'animateTransform', 'animateMotion'].includes(localName)
  ).length;
  for (const style of styles) {
    rewriteCssSelectorIds(style, () => undefined, undefined, {
      atRule(name, prelude) {
        if (name === 'keyframes' || name === '-webkit-keyframes') animationCount += 1;
        return prelude;
      },
    });
  }
  const hasAnimation = animationCount > 0;
  const issues: SvgQaIssue[] = [];
  const pushIssue = (issue: SvgQaIssue) => {
    if (issues.length < MAX_QA_ISSUES) issues.push(issue);
  };

  if (byteSize > 256 * 1024)
    pushIssue({
      level: 'warn',
      code: 'SVG_HEAVY_BYTES',
      message:
        byteSize > 1024 * 1024 ? '画板超过 1 MiB，解析与渲染开销很高。' : '画板超过 256 KiB。',
    });
  if (elements.length > 800)
    pushIssue({
      level: 'warn',
      code: 'SVG_HEAVY_DOM',
      message: '画板包含 ' + elements.length + ' 个 SVG 元素。',
    });
  if (
    styles.some((css) =>
      [...css.matchAll(/@(?:-webkit-)?keyframes\s+[^{]+\{(?:[^{}]|\{[^{}]*\})*\}/gi)].some(
        ([rule]) => (rule.match(/\b(?:\d+(?:\.\d+)?%|from|to)\s*(?=[,{])/gi)?.length ?? 0) > 60
      )
    )
  ) {
    pushIssue({
      level: 'warn',
      code: 'SVG_EXCESSIVE_KEYFRAMES',
      message: '单段 CSS 动画超过 60 个采样点。优先保留关键姿势并用缓动插值。',
    });
  }
  if (hasDuplicatedHiddenFrames(elements))
    pushIssue({
      level: 'warn',
      code: 'SVG_DUPLICATED_FRAME_ANTIPATTERN',
      message: '检测到同级的多个大型同结构隐藏图层。请检查是否逐帧复制了主体。',
    });

  if (!hasExplicitViewBox) {
    pushIssue({
      level: 'warn',
      code: 'MISSING_VIEWBOX',
      message: '根 <svg> 缺少 viewBox，建议显式声明以保证跨引擎缩放一致。',
    });
  }

  if (
    document.elements.some(
      (element) =>
        isUnsafeElement(element) ||
        [...element.attrs.values()].some((attr) => isEventAttribute(attr.localName))
    )
  ) {
    pushIssue({
      level: 'warn',
      code: 'UNSAFE_MARKUP',
      message: '检测到脚本、事件属性或 foreignObject，画布预览时将自动剥离。',
    });
  }

  if (styles.some((style) => /@property\b|:has\s*\(/i.test(style))) {
    pushIssue({
      level: 'warn',
      code: 'MAIN_THREAD_CSS_ANIMATION',
      message:
        '语法扫描检测到 @property 或 :has()，建议先实测流畅度与兼容性，有需要时再改用可合成的 transform/opacity 动画或声明式控件。',
    });
  }
  const complexFilter = elements.some(
    (element) => element.filterPrimitives !== undefined && element.filterPrimitives > 3
  );
  if (
    hasAnimation &&
    (elements.some(({ localName }) => localName === 'feGaussianBlur') ||
      complexFilter ||
      elements.filter(({ localName }) => localName === 'mask').length > 6)
  ) {
    pushIssue({
      level: 'warn',
      code: 'HEAVY_SVG_EFFECT',
      message: '动画 SVG 使用模糊、复杂滤镜或超过 6 个遮罩，请复核渲染开销。',
    });
  }
  const paths = elements.filter(({ localName }) => localName === 'path');
  if (
    (byteSize > 600 * 1024 && paths.length > 300) ||
    paths.some((element) => (xmlValue(element, 'd')?.length ?? 0) > 16000)
  ) {
    pushIssue({
      level: 'warn',
      code: 'SUSPECTED_AUTO_TRACE',
      message: 'SVG 路径或文件过大，疑似自动描摹。请复核路径与分层质量。',
    });
  }

  const layers: SvgLayerSummary[] = [];
  const elementIds = new Set<string>();
  const controlLayers: SvgLayerSummary[] = [];
  let hiddenLayerCount = 0;
  const groupStack: Array<{
    end: number;
    id?: string;
    scopedId?: string;
    slot?: string;
    layer?: SvgLayerSummary;
    bounds: GeometryBounds;
    transform: AxisTransform;
  }> = [];
  const finish = (
    local: SvgWorldRect | undefined,
    transform: AxisTransform,
    layer?: SvgLayerSummary
  ) => {
    if (!local) return;
    const bbox = transformBounds(local, transform);
    if (!bbox) return;
    if (layer) {
      layer.bbox = bbox;
      if (layer.pivot && (bbox.width || bbox.height)) {
        const [x, y] = transformPoint(layer.pivot, transform);
        const dx = Math.max(0, bbox.x - x, x - bbox.x - bbox.width);
        const dy = Math.max(0, bbox.y - y, y - bbox.y - bbox.height);
        if (Math.hypot(dx, dy) > Math.max(24, Math.max(bbox.width, bbox.height) * 0.65)) {
          const cx = Number((local.x + local.width / 2).toFixed(2));
          const cy = Number((local.y + local.height / 2).toFixed(2));
          pushIssue({
            level: 'warn',
            code: 'DISLOCATED_PIVOT',
            targetId: layer.id,
            message:
              '图层 ' +
              layer.id +
              ' 的枢轴偏离几何范围，建议检查中心坐标 (' +
              cx +
              ', ' +
              cy +
              ')。',
          });
        }
      }
    }
    groupStack[groupStack.length - 1]?.bounds.include(bbox);
  };
  let pivotCount = 0;
  let sealCount = 0;
  let rasterCount = 0;

  const finishGroup = () => {
    const group = groupStack.pop()!;
    finish(group.bounds.rectangle(), group.transform, group.layer);
  };
  let ignoredUntil = -1;
  let artworkIgnoredUntil = -1;
  let hasArtwork = false;
  for (const element of elements) {
    if (element.start < ignoredUntil) continue;
    while (groupStack.length && groupStack[groupStack.length - 1].end <= element.start)
      finishGroup();
    const tag = element.localName;
    if (!hasArtwork && element.start >= artworkIgnoredUntil) {
      if (NON_RENDERABLE_SVG_TAGS.has(tag.toLowerCase())) artworkIgnoredUntil = element.end;
      else hasArtwork = GEOMETRY_TAGS.has(tag) || tag === 'use';
    }
    if (tag === 'defs' || tag === 'style' || isMakerMetadataElement(element, root)) {
      ignoredUntil = element.end;
      continue;
    }
    const isSelfClose = element.selfClosing;

    if (tag === 'image') {
      rasterCount += 1;
    }

    const slotAttr = xmlValue(element, 'data-assembly-slot')?.trim();
    const id = xmlValue(element, 'data-orig-id')?.trim() || xmlValue(element, 'id')?.trim();
    const activeSlots = groupStack
      .map((entry) => entry.slot)
      .filter((value): value is string => Boolean(value));
    const scopedId = id && activeSlots.length > 0 ? `${activeSlots.join('::')}::${id}` : undefined;
    const pivotAttr = xmlValue(element, 'data-pivot')?.trim();
    const sealAttr = xmlValue(element, 'data-seal')?.trim();
    const displayAttr = xmlValue(element, 'display')?.trim().toLowerCase();

    if (id) {
      elementIds.add(id);
      if (id.includes('--')) {
        pushIssue({
          level: 'error',
          code: 'DOUBLE_DASH_ID',
          message: `节点 ID "${id}" 包含保留分隔符 "--"（用于 group--part 显隐键）。`,
          targetId: id,
        });
      }
    }
    let pivot: [number, number] | undefined;
    if (pivotAttr !== undefined) {
      const nums = pivotAttr.split(/[\s,]+/).map(Number);
      if (nums.length === 2 && nums.every(Number.isFinite) && !/^[,]|[,]$/.test(pivotAttr)) {
        pivot = [nums[0], nums[1]];
        pivotCount += 1;
      } else {
        pushIssue({
          level: 'warn',
          code: 'INVALID_PIVOT',
          message: `节点 ${id || tag} 的 data-pivot="${pivotAttr}" 格式无效。`,
          targetId: id,
        });
      }
    }
    if (sealAttr) {
      const nums = sealAttr.split(/[\s,]+/).map(Number);
      if (nums.length >= 2 && nums.every(Number.isFinite)) {
        sealCount += 1;
      } else {
        pushIssue({
          level: 'warn',
          code: 'INVALID_SEAL',
          message: `节点 ${id || tag} 的 data-seal="${sealAttr}" 格式无效。`,
          targetId: id,
        });
      }
    }

    const initialHidden = displayAttr === 'none';
    if (initialHidden) hiddenLayerCount += 1;
    let layer: SvgLayerSummary | undefined;
    if (
      (tag === 'g' || GEOMETRY_TAGS.has(tag) || pivot || initialHidden || sealAttr) &&
      tag !== 'svg'
    ) {
      const depth = groupStack.length;
      const parentEntry = [...groupStack].reverse().find((entry) => entry.id);
      const parentId = parentEntry?.id;
      const parentScopedId = parentEntry?.scopedId;
      const label =
        xmlValue(element, 'data-label')?.trim() || xmlValue(element, 'inkscape:label')?.trim();
      if (id || label || initialHidden || pivot) {
        layer = {
          id: id || 'anonymous-' + element.start,
          ...(scopedId ? { scopedId } : {}),
          ...(label ? { label } : {}),
          ...(parentId ? { parentId } : {}),
          ...(parentScopedId ? { parentScopedId } : {}),
          tag,
          depth,
          ...(pivot ? { hasPivot: true, pivot } : {}),
          ...(sealAttr ? { hasSeal: true } : {}),
          ...(initialHidden ? { initialHidden: true } : {}),
        };
        if (depth < MAX_LAYER_DEPTH && layers.length < MAX_LAYERS) layers.push(layer);
        if (initialHidden || pivot) controlLayers.push(layer);
      }
    }
    const transform = axisTransform(xmlValue(element, 'transform') ?? '');
    if (tag === 'g' && !isSelfClose)
      groupStack.push({
        end: element.end,
        id,
        scopedId,
        slot: slotAttr,
        layer,
        bounds: new GeometryBounds(),
        transform,
      });
    else if (GEOMETRY_TAGS.has(tag)) finish(primitiveBounds(tag, element), transform, layer);
  }
  while (groupStack.length) finishGroup();

  if (rasterCount > 0) {
    pushIssue({
      level: 'error',
      code: 'EMBEDDED_RASTER',
      message: `检测到 ${rasterCount} 个嵌入位图 <image> 元素，不符合纯矢量分层 SVG 规范。`,
    });
  }

  const hasLayers = layers.length > 0;
  const hasPivots = pivotCount > 0;
  const hasAffineClip = sealCount > 0;
  const inferredSpec = inferBuiltinPresetSpec({
    elementIds,
    layers: [...new Set([...layers, ...controlLayers])],
    pivotCount,
    sealCount,
  });
  const baseCapabilities: SvgCapabilities = {
    kind: hasAffineClip || hasPivots ? 'interactive' : hasLayers ? 'layered' : 'static',
    hasLayers,
    hasPivots,
    hasAffineClip,
    hasControls: false,
    pivotCount,
    sealCount,
    controlCount: 0,
    hasAnimation,
    animationCount,
    hiddenLayerCount,
  };
  const capabilities = buildCapabilitiesWithSpec(baseCapabilities, inferredSpec);

  const errorCount = issues.filter((item) => item.level === 'error').length;
  const warnCount = issues.filter((item) => item.level === 'warn').length;
  const qa: SvgQaSummary = {
    status: errorCount > 0 ? 'fail' : warnCount > 0 ? 'warn' : 'pass',
    errorCount,
    warnCount,
    issues,
  };

  return {
    layers,
    hasArtwork,
    hiddenLayers: controlLayers.filter((layer) => layer.initialHidden),
    capabilities,
    qa,
    ...(inferredSpec ? { inferredSpec } : {}),
  };
}

interface SvgStructure extends ParsedSvgInfo {
  hasArtwork: boolean;
  hiddenLayers: SvgLayerSummary[];
  readonly inlineSpec?: SvgAssetSpec;
}

// Matches getRenderableSvgChildren in client/controlsRuntime.ts.
const NON_RENDERABLE_SVG_TAGS = new Set([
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
const RAW_LAYER_PATH_ATTRIBUTE = 'data-raw-layer-path';
export interface SvgGeometryOptions {
  layerIds?: string[];
  neighbors?: boolean;
  maxDepth?: number;
}

type GeometryEntry = {
  element: XmlElement;
  parent?: GeometryEntry;
  children: GeometryEntry[];
  depth: number;
  scope: string[];
  blocked: boolean;
  anchor: SvgLayerGeometryAnchor;
  local: GeometryBounds;
  root: GeometryBounds;
};

const NON_PAINTED = new Set([
  'defs',
  'mask',
  'clipPath',
  'pattern',
  'marker',
  'symbol',
  'filter',
  'metadata',
  'title',
  'desc',
  'style',
]);
const CSS_GEOMETRY =
  /(?:^|[;{])\s*(?:transform(?:-origin|-box)?|translate|rotate|scale|d|x|y|width|height|cx|cy|r|rx|ry)\s*:/i;

function geometryStyles(document: SvgXml) {
  const css = document.elements
    .filter(({ localName }) => localName === 'style')
    .map((element) => element.text?.join('') ?? '')
    .join('\n')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  const staticRules = css.replace(
    /@(?:-webkit-)?keyframes\s+[\w-]+\s*\{(?:[^{}]|\{[^{}]*\})*\}/gi,
    ''
  );
  const rules = [...staticRules.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
  const simple =
    !/[{}]/.test(staticRules.replace(/[^{}]+\{[^{}]*\}/g, '')) &&
    !staticRules.replace(/[^{}]+\{[^{}]*\}/g, '').trim() &&
    rules.every((match) =>
      match[1].split(',').every((selector) => /^[.#][\w-]+$/.test(selector.trim()))
    );
  const forElement = (element: XmlElement) => {
    const id = xmlValue(element, 'id');
    const classes = new Set(xmlValue(element, 'class')?.split(/\s+/));
    return rules
      .filter((rule) =>
        rule[1].split(',').some((value) => {
          const selector = value.trim();
          return selector.startsWith('#')
            ? selector.slice(1) === id
            : selector.startsWith('.') && classes.has(selector.slice(1));
        })
      )
      .map((rule) => rule[2])
      .join(';');
  };
  const styledIds = new Set(
    rules
      .flatMap((rule) => rule[1].split(','))
      .map((selector) => selector.trim())
      .filter((selector) => selector.startsWith('#'))
      .map((selector) => selector.slice(1))
  );
  return {
    simple,
    forElement,
    styledIds,
    uncertainTransform: !simple && CSS_GEOMETRY.test(staticRules),
  };
}

function layerIdentityIndex(document: SvgXml) {
  const identities = new Map<XmlElement, { id: string; scopedId?: string; scope: string[] }>();
  const byId = new Map<string, Set<XmlElement>>();
  for (const element of document.elements) {
    const xmlId = xmlValue(element, 'id') ?? '';
    const id = xmlValue(element, 'data-orig-id') || xmlId;
    const scope = (element.parent && identities.get(element.parent)?.scope) ?? [];
    const slot = xmlValue(element, 'data-assembly-slot');
    const scopedId = scope.length && id ? scope.join('::') + '::' + id : undefined;
    identities.set(element, { id, scopedId, scope: slot ? [...scope, slot] : scope });
    for (const key of new Set([id, xmlId, scopedId])) {
      if (!key) continue;
      const matches = byId.get(key) ?? new Set();
      matches.add(element);
      byId.set(key, matches);
    }
  }
  return { identities, byId };
}

function geometryIndex(svg: string) {
  const document = parseSvgXml(svg);
  const styles = geometryStyles(document);
  const entries = new Map<XmlElement, GeometryEntry>();
  const { identities, byId } = layerIdentityIndex(document);
  for (const element of document.elements) {
    const parent = element.parent && entries.get(element.parent);
    const tag = element.localName;
    const { id, scopedId, scope } = identities.get(element)!;
    const { matrix, approximate } = parseSvgTransform(xmlValue(element, 'transform'));
    const parentToRoot = parent?.anchor.localToRoot ?? identity();
    let localToRoot = multiply(parentToRoot, matrix);
    const invalidCtm = !Object.values(localToRoot).every(Number.isFinite);
    if (invalidCtm) localToRoot = parentToRoot;
    const style = (xmlValue(element, 'style') ?? '') + ';' + styles.forElement(element);
    const ownReason = !isSvgElement(element, document.root)
      ? 'foreign-namespace'
      : element !== document.root && tag === 'svg'
        ? 'nested-svg-viewport'
        : tag === 'use'
          ? 'use-instance'
          : approximate || invalidCtm
            ? 'unsupported-transform'
            : styles.uncertainTransform || CSS_GEOMETRY.test(style)
              ? 'computed-css-geometry'
              : undefined;
    const basisReason =
      ownReason ?? (parent?.anchor.basis === 'approximate' ? parent.anchor.basisReason : undefined);
    const rawPivot = xmlValue(element, 'data-pivot')?.trim();
    const coordinates =
      rawPivot && /^[-+\d.eE]+(?:\s*,\s*|\s+)[-+\d.eE]+$/.test(rawPivot)
        ? rawPivot.split(/\s*,\s*|\s+/).map(Number)
        : [];
    const pivotLocal: Vec2 | undefined =
      coordinates.length === 2 && coordinates.every(Number.isFinite)
        ? [coordinates[0], coordinates[1]]
        : undefined;
    const pivotRoot = pivotLocal && applyPoint(localToRoot, pivotLocal);
    const anchor: SvgLayerGeometryAnchor = {
      id,
      ...(scopedId ? { scopedId } : {}),
      tag,
      ...(parent?.anchor.id ? { parentId: parent.anchor.scopedId ?? parent.anchor.id } : {}),
      siblingIndex: parent?.children.length ?? 0,
      localToParent: matrix,
      parentToRoot,
      localToRoot,
      ...(pivotLocal ? { pivotLocal } : {}),
      ...(pivotRoot?.every(Number.isFinite) ? { pivotRoot } : {}),
      boundsSource: 'none',
      basis: basisReason ? 'approximate' : 'exact',
      ...(basisReason ? { basisReason } : {}),
    };
    const entry: GeometryEntry = {
      element,
      parent,
      children: [],
      depth: parent ? parent.depth + 1 : 0,
      scope,
      blocked: Boolean(parent?.blocked || NON_PAINTED.has(tag)),
      anchor,
      local: new GeometryBounds(),
      root: new GeometryBounds(),
    };
    entries.set(element, entry);
    parent?.children.push(entry);
  }
  const reversed = [...entries.values()].reverse();
  for (const entry of reversed) {
    const { element, anchor, parent } = entry;
    if (entry.blocked) continue;
    const rect = primitiveBounds(anchor.tag, element);
    if (rect) {
      entry.local.include(rect);
      entry.root.include(transformRect(anchor.localToRoot, rect));
    }
    const local = entry.local.rectangle();
    const root = entry.root.rectangle();
    if (local && root) {
      anchor.bboxLocal = local;
      anchor.bboxRoot = root;
      anchor.boundsSource =
        ['rect', 'image', 'line'].includes(anchor.tag) &&
        anchor.localToRoot.b === 0 &&
        anchor.localToRoot.c === 0
          ? 'geometry'
          : 'envelope';
      if (parent && !parent.blocked) {
        parent.local.include(transformRect(anchor.localToParent, local));
        parent.root.include(root);
      }
    }
    // Descendant bounds can be incomplete even when this node's own matrix is exact.
    if (anchor.basis === 'approximate' || anchor.tag === 'text') {
      if (parent && parent.anchor.basis === 'exact') {
        parent.anchor.basis = 'approximate';
        parent.anchor.basisReason = 'descendant-geometry';
      }
      if (anchor.tag === 'text' && anchor.basis === 'exact') {
        anchor.basis = 'approximate';
        anchor.basisReason = 'estimated-text-bounds';
      }
    }
  }
  return { document, entries, byId, styles };
}

function uniqueLayerTarget(byId: ReadonlyMap<string, Set<XmlElement>>, id: string): XmlElement {
  const matches = byId.get(id);
  if (!matches || matches.size !== 1) {
    throw new SvgStoreError(
      matches ? '图层标识有多个匹配项，请使用作用域标识。' : 'SVG 图层不存在。',
      matches ? 409 : 404,
      matches ? 'LAYER_AMBIGUOUS' : 'LAYER_NOT_FOUND',
      { layerId: id }
    );
  }
  return matches.values().next().value!;
}

function geometryTarget(index: ReturnType<typeof geometryIndex>, id: string): GeometryEntry {
  return index.entries.get(uniqueLayerTarget(index.byId, id))!;
}

function geometryOutput(entry: GeometryEntry): SvgLayerGeometryAnchor {
  const siblings =
    entry.parent?.children.filter((sibling) => !sibling.blocked && sibling.anchor.id) ?? [];
  const index = siblings.indexOf(entry);
  const id = (other?: GeometryEntry) => other?.anchor.scopedId ?? other?.anchor.id;
  return {
    ...entry.anchor,
    prevSiblingId: id(siblings[index - 1]),
    nextSiblingId: id(siblings[index + 1]),
  };
}

export function inspectSvgGeometryAnchors(
  svg: string,
  options: SvgGeometryOptions = {}
): SvgLayerGeometryAnchor[] {
  const { layerIds, maxDepth, neighbors } = options;
  if (
    (layerIds !== undefined &&
      (!Array.isArray(layerIds) ||
        layerIds.length > MAX_LAYERS ||
        layerIds.some((id) => typeof id !== 'string' || !id.trim()))) ||
    (maxDepth !== undefined && (!Number.isSafeInteger(maxDepth) || maxDepth < 0 || maxDepth > 128))
  ) {
    throw new SvgStoreError('图层标识或几何查询深度无效。', 400, 'INVALID_ARGS');
  }
  const index = geometryIndex(svg);
  const selected = layerIds ? new Set(layerIds.map((id) => geometryTarget(index, id))) : undefined;
  if (selected && neighbors) {
    for (const entry of [...selected]) {
      const { prevSiblingId, nextSiblingId } = geometryOutput(entry);
      for (const id of [prevSiblingId, nextSiblingId]) {
        const matches = id && index.byId.get(id);
        if (matches && matches.size === 1)
          selected.add(index.entries.get(matches.values().next().value!)!);
      }
    }
  }
  return [...index.entries.values()]
    .filter(
      (entry) =>
        entry.anchor.id &&
        !entry.blocked &&
        (!selected || selected.has(entry)) &&
        entry.depth <= (maxDepth ?? (selected ? Infinity : MAX_LAYER_DEPTH))
    )
    .slice(0, MAX_LAYERS)
    .map(geometryOutput);
}

function applyXmlMicroEdits(svg: string, edits: Array<XmlSpan & { value: string }>): string {
  const parts: string[] = [];
  let offset = 0;
  for (const edit of edits.sort(
    (left, right) => left.start - right.start || left.end - right.end
  )) {
    parts.push(svg.slice(offset, edit.start), edit.value);
    offset = edit.end;
  }
  parts.push(svg.slice(offset));
  return parts.join('');
}

export function batchSetBoardAnchors(
  svg: string,
  edits: import('./pluginProtocol.js').SvgBoardAnchorEdit[]
): string {
  const index = geometryIndex(svg);
  const updates = new Map<XmlElement, Map<string, string>>();
  for (const edit of edits) {
    const entry = geometryTarget(index, edit.layerId);
    const attribute =
      !edit.name || edit.name === 'pivot' ? 'data-pivot' : 'data-anchor-' + edit.name;
    const attributes = updates.get(entry.element) ?? new Map<string, string>();
    if (entry.blocked || attributes.has(attribute)) {
      throw new SvgStoreError('锚点目标重复或不属于绘制图层。', 400, 'INVALID_BOARD_WRITEBACK');
    }
    attributes.set(attribute, edit.point.join(' '));
    updates.set(entry.element, attributes);
  }
  return applyXmlMicroEdits(
    svg,
    [...updates].map(([element, attributes]) => ({
      start: element.start,
      end: element.openEnd,
      value: renderXmlOpen(svg, element, attributes),
    }))
  );
}

export function batchSetSvgPivots(
  svg: string,
  edits: SetPivotEdit[]
): { svg: string; changes: SetPivotChange[] } {
  if (!Array.isArray(edits) || !edits.length || edits.length > MAX_LAYERS) {
    throw new SvgStoreError('枢轴编辑需要 1 至 ' + MAX_LAYERS + ' 项。', 400, 'INVALID_ARGS');
  }
  const index = geometryIndex(svg);
  const seen = new Set<GeometryEntry>();
  const changes: SetPivotChange[] = [];
  const updates = edits.map((edit) => {
    if (
      !edit ||
      typeof edit.layerId !== 'string' ||
      (edit.space !== undefined && edit.space !== 'local' && edit.space !== 'root') ||
      (edit.point !== null &&
        (!Array.isArray(edit.point) ||
          edit.point.length !== 2 ||
          !edit.point.every((value) => typeof value === 'number' && Number.isFinite(value))))
    ) {
      throw new SvgStoreError(
        '枢轴需使用 local 或 root 坐标与两个有限数字，传 null 清除。',
        400,
        'INVALID_ARGS'
      );
    }
    const entry = geometryTarget(index, edit.layerId);
    if (entry.blocked || seen.has(entry))
      throw new SvgStoreError('枢轴目标重复或不属于绘制图层。', 400, 'INVALID_ARGS', {
        layerId: edit.layerId,
      });
    seen.add(entry);
    const anchor = entry.anchor;
    let nextLocal: Vec2 | null = edit.point;
    if (nextLocal && edit.space === 'root') {
      if (hasApproximateMatrix(anchor)) {
        throw new SvgStoreError(
          '目标根矩阵仅为近似值，请改用局部坐标。',
          400,
          TRACK_ERROR_CODES.UNSUPPORTED_FEATURE,
          { layerId: edit.layerId, reason: anchor.basisReason }
        );
      }
      nextLocal = applyPoint(invert(anchor.localToRoot), nextLocal);
    }
    const nextRoot = nextLocal && applyPoint(anchor.localToRoot, nextLocal);
    if (
      (nextLocal && !nextLocal.every(Number.isFinite)) ||
      (nextRoot && !nextRoot.every(Number.isFinite))
    ) {
      throw new SvgStoreError('枢轴转换超出有限数值范围。', 400, 'INVALID_ARGS');
    }
    changes.push({
      layerId: edit.layerId,
      previousLocal: anchor.pivotLocal ?? null,
      nextLocal,
      nextRoot: hasApproximateMatrix(anchor) ? undefined : nextRoot,
      bboxLocal: anchor.bboxLocal,
      bboxRoot: anchor.bboxRoot,
    });
    const element = entry.element;
    return {
      start: element.start,
      end: element.openEnd,
      value: renderXmlOpen(svg, element, new Map([['data-pivot', nextLocal?.join(' ')]])),
    };
  });
  return { svg: applyXmlMicroEdits(svg, updates), changes };
}

function hasApproximateMatrix(anchor: SvgLayerGeometryAnchor): boolean {
  return (
    anchor.basis !== 'exact' &&
    anchor.basisReason !== 'descendant-geometry' &&
    anchor.basisReason !== 'estimated-text-bounds'
  );
}

function unsafeReparent(reason: string, suggestion: string, details?: object): never {
  throw new SvgStoreError('无法安全调整 SVG 图层父级。', 409, TRACK_ERROR_CODES.REPARENT_UNSAFE, {
    reason,
    suggestion,
    ...details,
  });
}

function belongsTo(entry: GeometryEntry, ancestor: GeometryEntry): boolean {
  return entry.element.start >= ancestor.element.start && entry.element.end <= ancestor.element.end;
}

function groupName(element: XmlElement): string {
  const colon = element.name.indexOf(':');
  return colon >= 0 ? element.name.slice(0, colon + 1) + 'g' : 'g';
}

export function reparentSvgLayer(
  svg: string,
  req: ReparentLayerRequest,
  spec?: SvgAssetSpec
): ReparentLayerResult & { svg: string } {
  if (
    !req ||
    typeof req.layerId !== 'string' ||
    !req.layerId ||
    (req.parentId !== undefined && (typeof req.parentId !== 'string' || !req.parentId)) ||
    Boolean(req.parentId) === Boolean(req.wrap) ||
    (req.beforeId !== undefined && typeof req.beforeId !== 'string') ||
    (req.afterId !== undefined && typeof req.afterId !== 'string') ||
    (req.beforeId !== undefined && req.afterId !== undefined) ||
    (req.wrap && (req.beforeId !== undefined || req.afterId !== undefined)) ||
    (req.allowOrderChange !== undefined && typeof req.allowOrderChange !== 'boolean') ||
    (req.dryRun !== undefined && typeof req.dryRun !== 'boolean')
  ) {
    throw new SvgStoreError(
      '请选择一个新父级或包装组，并至多指定一个兄弟位置。',
      400,
      'INVALID_ARGS'
    );
  }
  const index = geometryIndex(svg);
  const target = geometryTarget(index, req.layerId);
  const effectiveSpec = spec ?? readInlineSvgSpec(index.document);
  const oldParent = target.parent;
  if (
    !oldParent ||
    target.blocked ||
    !['svg', 'g'].includes(oldParent.anchor.tag) ||
    (target.anchor.tag !== 'g' &&
      !GEOMETRY_TAGS.has(target.anchor.tag) &&
      target.anchor.tag !== 'use')
  ) {
    unsafeReparent('unsupported-source', '选择可绘制图层，避免移动文档根、资源定义和非绘制结构。');
  }
  const parent = req.parentId === undefined ? oldParent : geometryTarget(index, req.parentId);
  if (parent.blocked || (parent.anchor.tag !== 'g' && parent.element !== index.document.root)) {
    unsafeReparent(
      'unsupported-parent',
      '请选择文档根内普通 SVG 分组，避免 defs、mask、clipPath 和嵌套视口。'
    );
  }
  if (belongsTo(parent, target)) unsafeReparent('parent-cycle', '请选择目标自身和子树以外的分组。');
  const sourceNodes = [...index.entries.values()];
  const moving = new Set([target]);
  if (req.wrap) {
    const { id, label, siblings } = req.wrap;
    if (
      typeof id !== 'string' ||
      !/^[A-Za-z_][\w.-]{0,127}$/.test(id) ||
      id.includes('--') ||
      (label !== undefined && (typeof label !== 'string' || INVALID_XML_CHAR.test(label))) ||
      (siblings !== undefined &&
        (!Array.isArray(siblings) ||
          siblings.length > MAX_LAYERS ||
          siblings.some((id) => typeof id !== 'string')))
    ) {
      throw new SvgStoreError('包装组 ID、标签或兄弟图层无效。', 400, 'INVALID_ARGS');
    }
    const wrapId = oldParent.scope.length ? oldParent.scope.join('::') + '::' + id : id;
    if (index.byId.has(id) || index.byId.has(wrapId) || index.styles.styledIds.has(id))
      unsafeReparent('duplicate-group-id', '为包装组选用未使用的稳定 ID。');
    for (const siblingId of siblings ?? []) {
      const sibling = geometryTarget(index, siblingId);
      if (sibling.parent !== oldParent || sibling.blocked) {
        unsafeReparent('wrap-non-sibling', '请选择同一父级下连续的绘制图层。');
      }
      moving.add(sibling);
    }
  }
  const moved = oldParent.children.filter((entry) => moving.has(entry));
  if (
    moved.length > 1 &&
    moved.at(-1)!.anchor.siblingIndex - moved[0].anchor.siblingIndex + 1 !== moved.length
  ) {
    unsafeReparent('wrap-noncontiguous', '连续图层可原地包组，分散图层请先明确期望的绘制顺序。');
  }
  if (!index.styles.simple) {
    unsafeReparent('structural-css', '将层级相关的 CSS 固定到明确的元素 ID 或独立类名后再换父。');
  }
  for (const entry of [...moving, parent, oldParent]) {
    if (hasApproximateMatrix(entry.anchor))
      unsafeReparent(
        'approximate-matrix',
        '把嵌套视口、use 或计算样式整理为可求值的 SVG 属性变换。'
      );
  }
  const subtree = sourceNodes.filter((entry) => moved.some((root) => belongsTo(entry, root)));
  if (
    subtree.some(
      (entry) =>
        entry.anchor.tag === 'svg' ||
        entry.anchor.tag === 'use' ||
        hasApproximateMatrix(entry.anchor)
    )
  ) {
    unsafeReparent('approximate-subtree', '先展开 use 或整理嵌套 SVG 及 CSS 变换，再调整父级。');
  }
  const ids = new Set(subtree.map(({ element }) => xmlValue(element, 'id')).filter(Boolean));
  for (const { element } of sourceNodes) {
    const href = [...element.attrs.values()].find(isHrefAttribute)?.value;
    if (element.localName === 'use' && href?.startsWith('#') && ids.has(href.slice(1))) {
      unsafeReparent('referenced-use', '先分离依赖此图层的 use 实例，再进行骨骼换父。');
    }
  }
  const animationOn = (entry: GeometryEntry) =>
    /(?:^|;)\s*(?:-webkit-)?animation(?:-[\w-]+)?\s*:/i.test(
      (xmlValue(entry.element, 'style') ?? '') + ';' + index.styles.forElement(entry.element)
    ) ||
    entry.children.some(({ element }) =>
      SVG_ANIMATION_ELEMENTS.has(element.localName.toLowerCase())
    ) ||
    sourceNodes.some(
      ({ element }) =>
        SVG_ANIMATION_ELEMENTS.has(element.localName.toLowerCase()) &&
        [...element.attrs.values()].some(
          (attr) => isHrefAttribute(attr) && attr.value === '#' + xmlValue(entry.element, 'id')
        )
    );
  for (const start of [oldParent, parent]) {
    const other = start === oldParent ? parent : oldParent;
    for (
      let entry: GeometryEntry | undefined = start;
      entry && !belongsTo(other, entry);
      entry = entry.parent
    ) {
      if (effectiveSpec) {
        const driver = findSvgDeclarativeDriver(
          entry.element,
          effectiveSpec,
          index.document.elements,
          index.byId
        );
        if (driver) {
          const ancestorId = entry.anchor.scopedId || entry.anchor.id || entry.anchor.tag;
          unsafeReparent(
            'declarative-ancestor-animation',
            '请保留原父链，或先将该轨道或控件移到不参与换父的图层。',
            { ancestorId, ...driver }
          );
        }
      }
      const contextual = [...entry.element.attrs.keys()].some(
        (name) =>
          name !== 'id' && name !== 'class' && name !== 'transform' && !name.startsWith('data-')
      );
      if (
        entry.anchor.tag !== 'g' ||
        contextual ||
        index.styles.forElement(entry.element) ||
        animationOn(entry)
      ) {
        unsafeReparent(
          'ancestor-render-context',
          '保留原渲染上下文，或将移动路径上的继承样式、裁切和父级动画拆到安全层。'
        );
      }
    }
  }
  if (oldParent.scope.join('::') !== parent.scope.join('::')) {
    unsafeReparent('assembly-scope', '在原部件画板调整层级，避免改变 Scoped ID。');
  }
  let compensationMatrix;
  try {
    invert(oldParent.anchor.localToRoot);
    for (const entry of moving) invert(entry.anchor.localToRoot);
    compensationMatrix = multiply(invert(parent.anchor.localToRoot), oldParent.anchor.localToRoot);
    invert(compensationMatrix);
  } catch {
    unsafeReparent('singular-matrix', '移除零比例或病态变换后重新检查几何锚点。');
  }
  const warnings: string[] = [];
  let nextSvg: string;
  let usedWrapper = false;
  if (req.wrap) {
    const { id, label } = req.wrap;
    const start = moved[0].element.start;
    const end = moved.at(-1)!.element.end;
    const name = groupName(oldParent.element);
    const opening =
      '<' +
      name +
      ' id="' +
      escapeXmlAttribute(id) +
      '"' +
      (label ? ' data-label="' + escapeXmlAttribute(label) + '"' : '') +
      '>';
    nextSvg = applyXmlMicroEdits(svg, [
      { start, end, value: opening + svg.slice(start, end) + '</' + name + '>' },
    ]);
    usedWrapper = true;
  } else {
    const siblingId = req.beforeId ?? req.afterId;
    const sibling = siblingId === undefined ? undefined : geometryTarget(index, siblingId);
    if (sibling && (sibling.parent !== parent || sibling === target || sibling.blocked)) {
      unsafeReparent('invalid-insertion-sibling', '请选择新父级下另一直接绘制图层作为插入位置。');
    }
    const element = target.element;
    const insertAt = sibling
      ? req.beforeId !== undefined
        ? sibling.element.start
        : sibling.element.end
      : parent.element.selfClosing
        ? parent.element.openEnd - 2
        : parent.element.closeStart;
    if (insertAt > element.start && insertAt < element.end) {
      unsafeReparent('parent-cycle', '请选择目标子树外的插入位置。');
    }
    const reordered = sourceNodes.some(
      (entry) =>
        !entry.blocked &&
        (GEOMETRY_TAGS.has(entry.anchor.tag) ||
          ['use', 'foreignObject', 'svg'].includes(entry.anchor.tag)) &&
        (insertAt < element.start
          ? entry.element.start >= insertAt && entry.element.start < element.start
          : entry.element.start >= element.end && entry.element.start < insertAt)
    );
    if (reordered && !req.allowOrderChange) {
      unsafeReparent('paint-order', '选择保序的兄弟插入点，或明确允许改变 SVG 绘制顺序。');
    }
    if (reordered) warnings.push('已按请求改变绘制顺序，请复核遮挡关系。');
    let fragment = svg.slice(element.start, element.end);
    if (oldParent !== parent) {
      if (animationOn(target)) {
        const name = groupName(parent.element);
        fragment =
          '<' +
          name +
          ' transform="' +
          formatSvgMatrix(compensationMatrix) +
          '">' +
          fragment +
          '</' +
          name +
          '>';
        usedWrapper = true;
        warnings.push('已保留目标动画与静止姿态，请抽查运动极限。');
      } else {
        const matrix = multiply(compensationMatrix, target.anchor.localToParent);
        fragment =
          renderXmlOpen(svg, element, new Map([['transform', formatSvgMatrix(matrix)]])) +
          svg.slice(element.openEnd, element.end);
      }
    }
    const insertion = parent.element.selfClosing
      ? {
          start: insertAt,
          end: parent.element.openEnd,
          value: '>' + fragment + '</' + parent.element.name + '>',
        }
      : { start: insertAt, end: insertAt, value: fragment };
    nextSvg = applyXmlMicroEdits(svg, [
      { start: element.start, end: element.end, value: '' },
      insertion,
    ]);
  }
  const after = geometryTarget(geometryIndex(nextSvg), target.anchor.scopedId ?? target.anchor.id);
  return {
    svg: nextSvg,
    dryRun: req.dryRun === true,
    layerId: req.layerId,
    previousParentId: oldParent.anchor.scopedId ?? (oldParent.anchor.id || undefined),
    nextParentId: req.wrap?.id ?? req.parentId!,
    compensationMatrix,
    usedWrapper,
    beforeRootBbox: target.anchor.bboxRoot,
    afterRootBbox: after.anchor.bboxRoot,
    warnings,
  };
}

function escapeXmlAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\t/g, '&#9;')
    .replace(/\n/g, '&#10;')
    .replace(/\r/g, '&#13;');
}

function renderXmlOpen(
  source: string,
  element: XmlElement,
  updates: ReadonlyMap<string, string | undefined>
): string {
  if (updates.size === 0) return source.slice(element.start, element.openEnd);
  const parts = [source.slice(element.start, element.start + element.name.length + 1)];
  let pos = element.start + element.name.length + 1;
  const writeAttr = (name: string, value: string | undefined) => {
    if (value !== undefined) parts.push(' ', name, '="', escapeXmlAttribute(value), '"');
  };
  for (const [name, attr] of element.attrs) {
    if (updates.has(name)) writeAttr(name, updates.get(name));
    else parts.push(source.slice(attr.start, attr.end));
    if (name === 'id' && !element.attrs.has('data-orig-id')) {
      writeAttr('data-orig-id', updates.get('data-orig-id'));
    }
    pos = attr.end;
  }
  for (const [name, value] of updates) {
    if (!element.attrs.has(name) && !(name === 'data-orig-id' && element.attrs.has('id'))) {
      writeAttr(name, value);
    }
  }
  parts.push(source.slice(pos, element.openEnd));
  return parts.join('');
}

const BLOCKED_SVG_ELEMENTS = new Set([
  'script',
  'foreignobject',
  'iframe',
  'object',
  'embed',
  'applet',
]);
const SVG_ANIMATION_ELEMENTS = new Set([
  'animate',
  'animatetransform',
  'animatemotion',
  'animatecolor',
  'set',
]);
const isEventAttribute = (name: string) => /^on[a-z]/i.test(name);
const isHrefAttribute = (attribute: XmlAttribute) =>
  attribute.localName.toLowerCase() === 'href' &&
  (!attribute.namespace || attribute.namespace === XLINK_NS);

function isUnsafeHref(value: string): boolean {
  return /^(?:javascript:|vbscript:|data:[\t\n\r ]*text\/html)/i.test(
    value.trim().replace(/[\t\n\r]/g, '')
  );
}

function xmlElementText(element: XmlElement): string {
  return element.text?.join('') ?? '';
}

function isMakerMetadataElement(element: XmlElement, root: XmlElement): boolean {
  return (
    element.localName === 'metadata' &&
    isSvgElement(element, root) &&
    isMakerSvgMetadata(xmlValue(element, 'id'), xmlValue(element, 'type'))
  );
}

function readInlineSvgSpec({ elements, root }: SvgXml): SvgAssetSpec | undefined {
  const metadata = elements.find((element) => isMakerMetadataElement(element, root));
  return metadata && parseInlineSvgSpec(xmlElementText(metadata));
}

export function extractInlineSvgSpec(svgText: string): SvgAssetSpec | undefined {
  return readInlineSvgSpec(parseSvgXml(svgText));
}

function replaceMakerMetadata(svgText: string, metadata: XmlElement[], replacement = ''): string {
  const output: string[] = [];
  let cursor = 0;
  for (const element of metadata) {
    if (element.start < cursor) continue;
    output.push(svgText.slice(cursor, element.start), replacement);
    replacement = '';
    cursor = element.end;
  }
  output.push(svgText.slice(cursor));
  return output.join('');
}

export function stripInlineSvgSpec(svgText: string): string {
  const { elements, root } = parseSvgXml(svgText);
  return replaceMakerMetadata(
    svgText,
    elements.filter((element) => isMakerMetadataElement(element, root))
  );
}

/** Replace the first Maker spec, or insert one using the root's SVG namespace. */
export function embedSvgSpec(svgText: string, spec: SvgAssetSpec): string {
  const { elements, root } = parseSvgXml(svgText);
  const metadata = elements.filter((element) => isMakerMetadataElement(element, root));
  const json = JSON.stringify(validateSvgAssetSpec(spec));
  const xmlSafeJson = json.replace(
    /[\uFFFE\uFFFF]/g,
    (char) => '\\u' + char.charCodeAt(0).toString(16)
  );
  const body = '<![CDATA[' + xmlSafeJson.replace(/\]\]>/g, ']]]]><![CDATA[>') + ']]>';
  const first = metadata[0];
  if (first) {
    const open = first.selfClosing
      ? svgText.slice(first.start, first.openEnd - 2) + '>'
      : svgText.slice(first.start, first.openEnd);
    const close = first.selfClosing
      ? '</' + first.name + '>'
      : svgText.slice(first.closeStart, first.end);
    return replaceMakerMetadata(svgText, metadata, open + body + close);
  }
  const name = root.name.slice(0, -root.localName.length) + 'metadata';
  const node = '<' + name + ' id="maker-spec">' + body + '</' + name + '>';
  if (root.selfClosing) {
    const open = svgText.slice(0, root.openEnd - 2) + '>';
    return open + node + '</' + root.name + '>' + svgText.slice(root.end);
  }
  return svgText.slice(0, root.closeStart) + node + svgText.slice(root.closeStart);
}

function rootDimensions(root: XmlElement): { viewBox: SvgViewBox; parsedViewBox?: SvgViewBox } {
  const parsedViewBox = parseViewBox(xmlValue(root, 'viewBox'));
  return {
    parsedViewBox,
    viewBox: parsedViewBox ?? {
      minX: 0,
      minY: 0,
      width: parseLength(xmlValue(root, 'width')) ?? 256,
      height: parseLength(xmlValue(root, 'height')) ?? 256,
    },
  };
}

function isUnsafeElement(element: XmlElement): boolean {
  const tag = element.localName.toLowerCase();
  if (BLOCKED_SVG_ELEMENTS.has(tag)) return true;
  if (!SVG_ANIMATION_ELEMENTS.has(tag)) return false;
  const target = xmlValue(element, 'attributeName')?.trim().split(':').pop()?.toLowerCase();
  return target !== undefined && (target === 'href' || isEventAttribute(target));
}

export function inspectSvgStructure(raw: string): SvgStructure {
  if (typeof raw !== 'string') {
    throw new SvgStoreError('SVG 内容必须是文本。', 400, 'INVALID_SVG');
  }
  const byteSize = Buffer.byteLength(raw, 'utf8');
  if (byteSize > MAX_SVG_BYTES) {
    throw new SvgStoreError('SVG 文件超过 5 MiB 限制。', 413, 'STORAGE_LIMIT');
  }
  const document = parseSvgXml(raw);
  const { viewBox, parsedViewBox } = rootDimensions(document.root);
  const display = computeArtboardDisplaySize(viewBox);
  const contentHash = createHash('sha256').update(raw, 'utf8').digest('hex');
  let inlineSpec: SvgAssetSpec | undefined;
  let inlineError: unknown;
  try {
    inlineSpec = readInlineSvgSpec(document);
  } catch (error) {
    inlineError = error;
  }
  return {
    viewBox,
    displayWidth: display.width,
    displayHeight: display.height,
    byteSize,
    contentHash,
    ...analyzeStructure(document, Boolean(parsedViewBox), byteSize),
    hasExplicitViewBox: Boolean(parsedViewBox),
    get inlineSpec() {
      if (inlineError) throw inlineError;
      return inlineSpec;
    },
  };
}

export function applySvgSpec(
  structure: SvgStructure,
  declaredSpec?: SvgAssetSpec,
  partCount?: number,
  sourceSvg?: string
): ParsedSvgInfo {
  const { viewBox, displayWidth, displayHeight, byteSize, contentHash, layers, inferredSpec } =
    structure;
  const { hasExplicitViewBox } = structure;
  const spec = declaredSpec ?? structure.inlineSpec ?? inferredSpec;
  if (sourceSvg !== undefined && spec?.timeline?.tracks?.length)
    validateTracksAgainstSvg(sourceSvg, spec);
  const capabilities = buildCapabilitiesWithSpec(structure.capabilities, spec, partCount);
  const deliberate = capabilities.specOrigin === 'explicit' || capabilities.specOrigin === 'inline';
  const shownIds = new Set<string>();
  const recordShown = (id: string) => {
    shownIds.add(id);
    if (id.includes('::')) {
      const leaf = id.slice(id.lastIndexOf('::') + 2);
      if (leaf) shownIds.add(leaf);
    }
  };
  const reachabilitySpec = deliberate || spec === inferredSpec ? spec : undefined;
  for (const control of reachabilitySpec?.controls ?? []) {
    // Generic fallback toggles do not establish that a preset exposes this state.
    if (!deliberate && control.group === '隐藏层快切') continue;
    if (control.type === 'select') {
      for (const option of control.options) {
        for (const id of option.showIds ?? []) recordShown(id);
      }
    } else {
      for (const binding of control.bindings ?? []) {
        if (binding.kind === 'visibility') {
          for (const id of binding.targetIds) recordShown(id);
        } else if (binding.kind === 'affine-clip' && binding.crossfadeTargetGroup) {
          recordShown(binding.crossfadeTargetGroup);
        }
      }
    }
  }
  const issues = structure.qa.issues.slice();
  const trackLists = [
    spec?.timeline?.tracks ?? [],
    ...(spec?.timeline?.animations?.map((clip) => clip.tracks ?? []) ?? []),
  ];
  const degenerate = trackLists.reduce(
    (count, tracks) =>
      count +
      tracks.reduce(
        (sum, track) =>
          sum +
          track.keys.filter((_, index) => isDegenerateBezierSegment(track.keys, index)).length,
        0
      ),
    0
  );
  if (degenerate)
    issues.push({
      level: 'warn',
      code: 'TIMELINE_DEGENERATE_BEZIER',
      message: '发现 ' + degenerate + ' 个退化为线性的贝塞尔关键帧。',
    });
  if (capabilities.hasAnimation && (!deliberate || !spec?.timeline?.segments?.length)) {
    issues.push({
      level: 'warn',
      code: 'ANIMATED_SVG_NO_TIMELINE',
      message:
        '检测到 SVG 动画，尚未声明原生命名分段 timeline.segments（毫秒制 startMs/endMs）。如需按段验收可补充，并注意避免与已有自定义播放控件冲突。',
    });
  }
  const hidden = structure.hiddenLayers.filter((layer) => !shownIds.has(layer.id));
  if (hidden.length) {
    issues.push({
      level: 'warn',
      code: 'UNREACHABLE_HIDDEN_LAYER',
      targetId: hidden[0].id,
      message: `${hidden.length} 个初始隐藏图层缺少显式或内联显隐控件：${hidden
        .slice(0, 8)
        .map((layer) => layer.id)
        .join('、')}。`,
    });
  }
  const errorCount = issues.filter((issue) => issue.level === 'error').length;
  const warnCount = issues.length - errorCount;
  const qa: SvgQaSummary = {
    status: errorCount ? 'fail' : warnCount ? 'warn' : 'pass',
    errorCount,
    warnCount,
    issues,
  };
  return {
    viewBox,
    displayWidth,
    displayHeight,
    byteSize,
    contentHash,
    layers,
    hasExplicitViewBox,
    capabilities,
    qa,
    ...(inferredSpec ? { inferredSpec } : {}),
    ...(spec ? { spec } : {}),
  };
}

export function inspectSvgContent(raw: string, spec?: SvgAssetSpec): ParsedSvgInfo {
  return applySvgSpec(inspectSvgStructure(raw), spec, undefined, raw);
}

export function svgDeliveryReadiness(
  node: { layers?: SvgLayerSummary[]; capabilities?: SvgCapabilities; spec?: SvgAssetSpec },
  mountedOnCanvas: boolean
): SvgDeliveryReadiness {
  const layers = node.layers ?? [];
  return {
    mountedOnCanvas,
    layerCount: layers.length,
    hasSemanticLayers: layers.some((layer) => !layer.id.startsWith('anonymous-')),
    controlCount: node.capabilities?.controlCount ?? node.spec?.controls.length ?? 0,
    pivotCount: node.capabilities?.pivotCount ?? 0,
    hasTimelineSegments: Boolean(node.spec?.timeline?.segments?.length),
    hasAnimation: Boolean(node.capabilities?.hasAnimation),
  };
}

export function svgProfileIssues(
  info: ParsedSvgInfo,
  profile: SvgValidationProfile,
  readiness: SvgDeliveryReadiness
): SvgQaIssue[] {
  const error = (code: string, message: string): SvgQaIssue => ({ level: 'error', code, message });
  if (!info.hasExplicitViewBox)
    return [error('PROFILE_REQUIRES_VIEWBOX', '显式校验需要有效的 viewBox。')];
  if (profile === 'layered' && readiness.layerCount < 2)
    return [error('PROFILE_REQUIRES_LAYERS', '分层档位至少需要两个图层。')];
  if (profile === 'rigged' && !readiness.controlCount && !readiness.pivotCount)
    return [error('PROFILE_REQUIRES_RIG_CONTROLS', '枢轴档位需要声明式控件或有效枢轴。')];
  if (
    profile === 'animated' &&
    (!readiness.hasAnimation || (!readiness.hasTimelineSegments && !readiness.controlCount))
  )
    return [error('PROFILE_REQUIRES_ANIMATION', '动画档位需要动画以及时间轴片段或控件。')];
  return [];
}

/**
 * Sanitize an SVG for safe inline DOM rendering and scope all internal IDs so
 * multiple artboards on the same canvas never collide on gradients/clipPaths/uses.
 * Preserves each element's original ID in `data-orig-id` for live layer & rig controls.
 * Preview paths point into the source tree. Omit them when reusing markup in a new SVG.
 */
export function sanitizeAndScopeSvg(
  raw: string,
  scopeKey: string,
  { includeRawLayerPaths = true }: { includeRawLayerPaths?: boolean } = {}
): string {
  if (typeof raw !== 'string') invalidSvg('SVG 内容必须是文本。');
  if (Buffer.byteLength(raw, 'utf8') > MAX_SVG_BYTES) {
    throw new SvgStoreError('SVG 文件超过 5 MiB 限制。', 413, 'STORAGE_LIMIT');
  }
  const document = parseSvgXml(raw);
  const { root } = document;
  const prefix = 'ab_' + scopeKey.replace(/[^a-zA-Z0-9]/g, '').slice(0, 12) + '_';
  const retained: Array<{ element: XmlElement; rawLayerPath?: string }> = [];
  const parents: Array<{ end: number; path?: string; nextChildIndex: number }> = [];
  const skipped = document.omitted.slice();
  const ids = new Set<string>();
  const caseInsensitiveIds = new Map<string, string[]>();
  const styles = new Map<XmlElement, string>();
  const keyframes = new Map<string, string>();
  let removeThrough = -1;
  for (const element of document.elements) {
    if (element.start < removeThrough) continue;
    while (parents.length && element.start >= parents[parents.length - 1].end) parents.pop();
    const parent = parents[parents.length - 1];
    let rawLayerPath: string | undefined;
    // Count raw siblings before removing unsafe elements to preserve their index slots.
    if (
      parent?.path !== undefined &&
      (!element.namespace || element.namespace === SVG_NS) &&
      !NON_RENDERABLE_SVG_TAGS.has(element.localName.toLowerCase()) &&
      !element.attrs.has('data-qa-overlay')
    ) {
      const index = parent.nextChildIndex++;
      rawLayerPath = parent.path ? parent.path + '.' + index : String(index);
    }
    if (isUnsafeElement(element) || isMakerMetadataElement(element, root)) {
      skipped.push(element);
      removeThrough = element.end;
      continue;
    }
    retained.push({ element, rawLayerPath });
    if (includeRawLayerPaths && !element.selfClosing) {
      parents.push({
        end: element.end,
        path: element === root ? '' : rawLayerPath,
        nextChildIndex: 0,
      });
    }
    const id = xmlValue(element, 'id');
    if (id && !ids.has(id)) {
      ids.add(id);
      const key = asciiLower(id);
      const targets = caseInsensitiveIds.get(key);
      if (targets) targets.push(prefix + id);
      else caseInsensitiveIds.set(key, [prefix + id]);
    }
    if (element.localName === 'style' && isSvgElement(element, root) && !element.selfClosing) {
      const css = xmlElementText(element);
      styles.set(element, css);
      rewriteCssSelectorIds(css, () => undefined, undefined, {
        atRule(name, prelude) {
          if (name === 'keyframes' || name === '-webkit-keyframes') {
            rewriteCssKeyframeName(prelude, (keyframe) => {
              keyframes.set(keyframe, prefix + keyframe);
              return undefined;
            });
          }
          return prelude;
        },
      });
    }
  }

  const scopeId = (id: string) => (ids.has(id) ? prefix + id : undefined);
  const scopeAnimation = (name: string, value: string) =>
    /^(?:-webkit-)?animation(?:-name)?$/.test(name) && keyframes.size > 0
      ? rewriteCssAnimationValue(value, (keyframe) => keyframes.get(keyframe))
      : value;

  const edits: Array<XmlSpan & { output: string }> = skipped.map(({ start, end }) => ({
    start,
    end,
    output: '',
  }));
  if (raw.startsWith('\uFEFF')) edits.push({ start: 0, end: 1, output: '' });
  for (const { element, rawLayerPath } of retained) {
    const updates = new Map<string, string | undefined>();
    if (rawLayerPath !== undefined || element.attrs.has(RAW_LAYER_PATH_ATTRIBUTE)) {
      updates.set(RAW_LAYER_PATH_ATTRIBUTE, rawLayerPath);
    }
    const id = xmlValue(element, 'id');
    if (id) {
      updates.set('id', scopeId(id));
      if (!element.attrs.has('data-orig-id')) updates.set('data-orig-id', id);
    }
    for (const [name, attr] of element.attrs) {
      if (isEventAttribute(attr.localName)) {
        updates.set(name, undefined);
        continue;
      }
      const value = attr.value;
      let scoped = value;
      if (isHrefAttribute(attr)) {
        if (isUnsafeHref(value)) {
          updates.set(name, undefined);
          continue;
        }
        const href = value.trim();
        const mapped = href.startsWith('#') ? scopeId(href.slice(1)) : undefined;
        if (mapped !== undefined) scoped = '#' + mapped;
      } else if (name === 'style') {
        scoped = rewriteInlineCssValues(value, scopeId, scopeAnimation);
      } else if (SVG_URL_ATTRIBUTES.has(name) && value.includes('(')) {
        scoped = rewriteCssUrlIds(value, scopeId);
      }
      if (scoped !== value) updates.set(name, scoped);
    }
    if (element === root) {
      if (!root.namespace) updates.set('xmlns', SVG_NS);
      if (root.attrs.has('width')) updates.set('width', undefined);
      if (root.attrs.has('height')) updates.set('height', undefined);
      if (!root.attrs.has('viewBox')) {
        const { viewBox: vb } = rootDimensions(root);
        updates.set('viewBox', [vb.minX, vb.minY, vb.width, vb.height].join(' '));
      }
      if (!root.attrs.has('preserveAspectRatio'))
        updates.set('preserveAspectRatio', 'xMidYMid meet');
    }
    if (updates.size > 0) {
      edits.push({
        start: element.start,
        end: element.openEnd,
        output: renderXmlOpen(raw, element, updates),
      });
    }
    const style = styles.get(element);
    if (style !== undefined && element.openEnd < element.closeStart) {
      const css = rewriteCssSelectorIds(style, scopeId, scopeId, {
        mapCaseInsensitiveId: (id) => caseInsensitiveIds.get(id),
        atRule(name, prelude) {
          return name === 'keyframes' || name === '-webkit-keyframes'
            ? rewriteCssKeyframeName(prelude, (keyframe) => keyframes.get(keyframe))
            : prelude;
        },
        declaration: scopeAnimation,
      });
      const output = element.hasCdata
        ? '<![CDATA[' + css.replace(/\]\]>/g, ']]]]><![CDATA[>') + ']]>'
        : css.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\]\]>/g, ']]&gt;');
      edits.push({ start: element.openEnd, end: element.closeStart, output });
    }
  }

  edits.sort((a, b) => a.start - b.start || b.end - a.end);
  const output: string[] = [];
  let cursor = 0;
  for (const edit of edits) {
    if (edit.start < cursor) continue;
    output.push(raw.slice(cursor, edit.start), edit.output);
    cursor = edit.end;
  }
  output.push(raw.slice(cursor));
  return output.join('').trim();
}

const SVG_URL_ATTRIBUTES = new Set([
  'fill',
  'stroke',
  'filter',
  'clip-path',
  'mask',
  'marker',
  'marker-start',
  'marker-mid',
  'marker-end',
  'cursor',
  'color-profile',
]);

export function createBlankSvgContent(width = 256, height = 256): string {
  const safeW = Math.max(16, Math.min(4096, Math.round(width)));
  const safeH = Math.max(16, Math.min(4096, Math.round(height)));
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${safeW} ${safeH}" width="${safeW}" height="${safeH}">`,
    '  <g id="layer-1" data-label="图层 1"></g>',
    '</svg>',
    '',
  ].join('\n');
}
