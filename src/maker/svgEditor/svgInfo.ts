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
import { inferBuiltinPresetSpec } from './presets.js';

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
  const document = parseSvgXml(svg, layerId);
  const target = document.elements.find(
    (element) =>
      xmlValue(element, 'id') === layerId || xmlValue(element, 'data-orig-id') === layerId
  );
  if (!target) throw new SvgStoreError('SVG 图层不存在。', 404, 'LAYER_NOT_FOUND', { layerId });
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
    const namespaces = [...(document.layerParentNamespaces ?? [])]
      .filter(([prefix]) => prefix !== 'xml')
      .map(
        ([prefix, namespace]) =>
          ' xmlns' + (prefix ? ':' + prefix : '') + '="' + escapeXmlAttribute(namespace) + '"'
      );
    // The wrapper uses its own prefix so the replacement inherits the original default namespace.
    let wrapperPrefix = 'maker';
    while (document.layerParentNamespaces?.has(wrapperPrefix)) wrapperPrefix += '_';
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
  return result;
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

const SVG_NS = 'http://www.w3.org/2000/svg';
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
const XML_NS = 'http://www.w3.org/XML/1998/namespace';
const XMLNS_NS = 'http://www.w3.org/2000/xmlns/';
const XLINK_NS = 'http://www.w3.org/1999/xlink';
const XML_SPACE = /[\t\n\r ]/;
const XML_NONSPACE = /[^\t\n\r ]/;
const INVALID_XML_CHAR = /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u;
const XML_NAME_START =
  ':A-Z_a-z\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u02FF\\u0370-\\u037D\\u037F-\\u1FFF\\u200C-\\u200D\\u2070-\\u218F\\u2C00-\\u2FEF\\u3001-\\uD7FF\\uF900-\\uFDCF\\uFDF0-\\uFFFD\\u{10000}-\\u{EFFFF}';
const XML_NAME = new RegExp(
  '[' +
    XML_NAME_START +
    '](?:[' +
    XML_NAME_START +
    '.0-9\\u00B7\\u203F-\\u2040-]|[\\u0300-\\u036F])*',
  'uy'
);
const XML_ENTITY = /&(?:(amp|lt|gt|quot|apos)|#([0-9]+)|#x([0-9a-fA-F]+));/y;
const XML_DECLARATION =
  /^[\t\n\r ]+version[\t\n\r ]*=[\t\n\r ]*(?:"1\.[0-9]+"|'1\.[0-9]+')(?:[\t\n\r ]+encoding[\t\n\r ]*=[\t\n\r ]*(?:"[A-Za-z][A-Za-z0-9._-]*"|'[A-Za-z][A-Za-z0-9._-]*'))?(?:[\t\n\r ]+standalone[\t\n\r ]*=[\t\n\r ]*(?:"(?:yes|no)"|'(?:yes|no)'))?[\t\n\r ]*$/;
const XML_EXTERNAL_ID =
  /(?:SYSTEM[\t\n\r ]+(?:"[^"]*"|'[^']*')|PUBLIC[\t\n\r ]+(?:"[ \r\n\w'()+,./:=?;!*#@$_%-]*"|'[ \r\n\w()+,./:=?;!*#@$_%-]*')[\t\n\r ]+(?:"[^"]*"|'[^']*'))/y;
const XML_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

interface XmlSpan {
  start: number;
  end: number;
}

interface XmlAttribute extends XmlSpan {
  value: string;
  localName: string;
  namespace: string;
}

interface XmlElement extends XmlSpan {
  name: string;
  localName: string;
  namespace: string;
  attrs: ReadonlyMap<string, XmlAttribute>;
  openEnd: number;
  closeStart: number;
  selfClosing: boolean;
  text?: string[];
  filterPrimitives?: number;
  hasCdata?: boolean;
}

interface SvgXml {
  root: XmlElement;
  elements: XmlElement[];
  omitted: XmlSpan[];
  layerParentNamespaces?: ReadonlyMap<string, string>;
}

function invalidSvg(message: string): never {
  throw new SvgStoreError(message, 400, 'INVALID_SVG');
}

function readXmlName(source: string, start: number): string | undefined {
  XML_NAME.lastIndex = start;
  return XML_NAME.exec(source)?.[0];
}

function splitXmlName(name: string): [prefix: string, local: string] {
  const colon = name.indexOf(':');
  if (colon < 0) return ['', name];
  const local = name.slice(colon + 1);
  if (colon === 0 || local.includes(':') || readXmlName(local, 0) !== local) {
    invalidSvg('SVG 文档包含非法的命名空间限定名。');
  }
  return [name.slice(0, colon), local];
}

function skipXmlSpace(source: string, start: number): number {
  while (start < source.length && XML_SPACE.test(source[start])) start += 1;
  return start;
}

function decodeXmlText(text: string, attribute = false): string {
  // XML normalizes physical line ends before resolving character references.
  const normalized = attribute ? text.replace(/\r\n|[\t\n\r]/g, ' ') : text.replace(/\r\n?/g, '\n');
  if (!normalized.includes('&')) return normalized;
  const parts: string[] = [];
  let start = 0;
  for (let amp = normalized.indexOf('&'); amp !== -1; amp = normalized.indexOf('&', start)) {
    XML_ENTITY.lastIndex = amp;
    const match = XML_ENTITY.exec(normalized);
    if (!match) invalidSvg('SVG 文档包含未定义或非法的 XML 实体引用。');
    const [, named, decimal, hex] = match;
    let char: string;
    if (named) char = XML_ENTITIES[named];
    else {
      const code = decimal ? Number.parseInt(decimal, 10) : Number.parseInt(hex, 16);
      if (code > 0x10ffff) invalidSvg('SVG 文档包含非法的数字字符引用。');
      char = String.fromCodePoint(code);
      if (INVALID_XML_CHAR.test(char)) invalidSvg('SVG 文档包含非法的数字字符引用。');
    }
    parts.push(normalized.slice(start, amp), char);
    start = amp + match[0].length;
  }
  parts.push(normalized.slice(start));
  return parts.join('');
}

function readXmlComment(source: string, start: number): number {
  const firstDoubleDash = source.indexOf('--', start + 4);
  if (firstDoubleDash < 0 || source[firstDoubleDash + 2] !== '>') {
    invalidSvg('SVG 包含未闭合或非法的 XML 注释。');
  }
  return firstDoubleDash + 3;
}

function readXmlDoctype(source: string, start: number): { name: string; end: number } {
  let pos = skipXmlSpace(source, start + 9);
  const name = readXmlName(source, pos);
  if (pos === start + 9 || !name) invalidSvg('SVG DOCTYPE 声明格式无效。');
  splitXmlName(name);
  pos += name.length;
  const beforeSpace = pos;
  pos = skipXmlSpace(source, pos);
  XML_EXTERNAL_ID.lastIndex = pos;
  if (pos > beforeSpace && XML_EXTERNAL_ID.exec(source))
    pos = skipXmlSpace(source, XML_EXTERNAL_ID.lastIndex);
  if (source[pos] === '[') {
    pos = skipXmlSpace(source, pos + 1);
    while (source.startsWith('<!--', pos)) pos = skipXmlSpace(source, readXmlComment(source, pos));
    if (source[pos] !== ']') {
      // Custom declarations can change how another XML reader interprets the same source.
      throw new SvgStoreError('不支持包含 XML 实体或其他内部声明的 SVG 文件。', 400, 'UNSAFE_SVG');
    }
    pos = skipXmlSpace(source, pos + 1);
  }
  if (source[pos] !== '>') invalidSvg('SVG 包含未闭合或非法的 DOCTYPE 声明。');
  return { name, end: pos + 1 };
}

function readXmlAttributes(
  source: string,
  start: number
): {
  attrs: Map<string, XmlAttribute>;
  end: number;
  selfClosing: boolean;
} {
  const attrs = new Map<string, XmlAttribute>();
  for (let pos = start; pos < source.length; ) {
    const attributeStart = pos;
    pos = skipXmlSpace(source, pos);
    if (source.startsWith('/>', pos)) return { attrs, end: pos + 2, selfClosing: true };
    if (source[pos] === '>') return { attrs, end: pos + 1, selfClosing: false };
    const name = readXmlName(source, pos);
    if (!name || attributeStart === pos) break;
    if (attrs.has(name)) invalidSvg('SVG 元素包含重复属性 "' + name + '"。');
    const [, localName] = splitXmlName(name);
    pos = skipXmlSpace(source, pos + name.length);
    if (source[pos] !== '=') break;
    pos = skipXmlSpace(source, pos + 1);
    const quote = source[pos];
    if (quote !== '"' && quote !== "'") break;
    const end = source.indexOf(quote, pos + 1);
    if (end < 0) break;
    const raw = source.slice(pos + 1, end);
    if (raw.includes('<')) break;
    pos = end + 1;
    attrs.set(name, {
      value: decodeXmlText(raw, true),
      localName,
      namespace: '',
      start: attributeStart,
      end: pos,
    });
  }
  return invalidSvg('SVG 元素包含格式无效的属性或未闭合的标签。');
}

function namespaceFor(bindings: ReadonlyMap<string, string>, prefix: string): string {
  const namespace = bindings.get(prefix);
  if (prefix && namespace === undefined) invalidSvg('SVG XML 前缀 "' + prefix + '" 未声明。');
  return namespace ?? '';
}

function applyXmlNamespaces(
  attrs: Map<string, XmlAttribute>,
  bindings: Map<string, string>
): Map<string, string | undefined> {
  const previous = new Map<string, string | undefined>();
  for (const [name, attr] of attrs) {
    if (name !== 'xmlns' && !name.startsWith('xmlns:')) continue;
    const prefix = name === 'xmlns' ? '' : attr.localName;
    const ns = attr.value;
    if (
      prefix === 'xmlns' ||
      ns === XMLNS_NS ||
      (prefix === 'xml') !== (ns === XML_NS) ||
      (prefix !== '' && ns === '') ||
      XML_SPACE.test(ns)
    ) {
      invalidSvg('SVG 命名空间声明 "' + name + '" 无效。');
    }
    previous.set(prefix, bindings.get(prefix));
    bindings.set(prefix, ns);
    attr.namespace = XMLNS_NS;
  }
  const expandedNames = new Set<string>();
  for (const [name, attr] of attrs) {
    if (attr.namespace === XMLNS_NS) continue;
    const [prefix] = splitXmlName(name);
    attr.namespace = prefix ? namespaceFor(bindings, prefix) : '';
    const expanded = attr.namespace + '\0' + attr.localName;
    if (expandedNames.has(expanded)) invalidSvg('SVG 元素包含重复命名空间属性 "' + name + '"。');
    expandedNames.add(expanded);
  }
  return previous;
}

function restoreXmlNamespaces(
  bindings: Map<string, string>,
  previous: Map<string, string | undefined>
): void {
  for (const [prefix, namespace] of previous) {
    if (namespace === undefined) bindings.delete(prefix);
    else bindings.set(prefix, namespace);
  }
}

/** XML validation, source spans and namespace resolution share a single lexical traversal. */
function parseSvgXml(source: string, targetLayerId?: string): SvgXml {
  if (INVALID_XML_CHAR.test(source)) invalidSvg('SVG 文档包含非法的 XML 字符。');
  const stack: Array<{
    element: XmlElement;
    namespaces: Map<string, string | undefined>;
    text?: XmlElement;
  }> = [];
  const bindings = new Map<string, string>([['xml', XML_NS]]);
  const elements: XmlElement[] = [];
  const omitted: XmlSpan[] = [];
  let root: XmlElement | undefined;
  let layerParentNamespaces: ReadonlyMap<string, string> | undefined;
  let doctype: string | undefined;
  const start = source.charCodeAt(0) === 0xfeff ? 1 : 0;

  for (let pos = start; pos < source.length; ) {
    const frame = stack[stack.length - 1];
    const element = frame?.element;
    const textTarget = frame?.text;
    if (source[pos] !== '<') {
      const nextTag = source.indexOf('<', pos);
      const end = nextTag < 0 ? source.length : nextTag;
      const plain = source.slice(pos, end);
      if (!element && XML_NONSPACE.test(plain)) invalidSvg('SVG 根元素之外包含非法文本内容。');
      if (plain.includes(']]>')) invalidSvg('SVG 文本包含非法的 CDATA 结束标记。');
      const text = decodeXmlText(plain);
      textTarget?.text?.push(text);
      pos = end;
      continue;
    }
    if (source.startsWith('<!--', pos)) {
      const end = readXmlComment(source, pos);
      omitted.push({ start: pos, end });
      pos = end;
      continue;
    }
    if (source.startsWith('<![CDATA[', pos)) {
      if (!element) invalidSvg('SVG 根元素之外不允许出现 CDATA 区块。');
      const end = source.indexOf(']]>', pos + 9);
      if (end < 0) invalidSvg('SVG 包含未闭合的 CDATA 区块。');
      if (textTarget) {
        textTarget.hasCdata = true;
        textTarget.text?.push(source.slice(pos + 9, end).replace(/\r\n?/g, '\n'));
      }
      pos = end + 3;
      continue;
    }
    if (source.startsWith('<?', pos)) {
      const target = readXmlName(source, pos + 2);
      const end = source.indexOf('?>', pos + 2);
      if (!target || end < 0) invalidSvg('SVG 包含未闭合或非法的处理指令。');
      const dataStart = pos + 2 + target.length;
      if (target.toLowerCase() === 'xml') {
        if (
          pos !== start ||
          target !== 'xml' ||
          !XML_DECLARATION.test(source.slice(dataStart, end))
        ) {
          invalidSvg('XML 声明格式无效或未出现在文档开头。');
        }
      } else if (dataStart !== end && !XML_SPACE.test(source[dataStart])) {
        invalidSvg('SVG 处理指令格式无效。');
      }
      omitted.push({ start: pos, end: end + 2 });
      pos = end + 2;
      continue;
    }
    if (source.startsWith('<!DOCTYPE', pos)) {
      if (root || doctype) invalidSvg('DOCTYPE 仅允许在根元素之前出现一次。');
      const declaration = readXmlDoctype(source, pos);
      doctype = declaration.name;
      omitted.push({ start: pos, end: declaration.end });
      pos = declaration.end;
      continue;
    }
    if (source.startsWith('</', pos)) {
      const name = readXmlName(source, pos + 2);
      if (!name || element?.name !== name) invalidSvg('SVG 标签闭合不匹配。');
      const end = skipXmlSpace(source, pos + 2 + name.length);
      if (source[end] !== '>') invalidSvg('SVG 闭合标签格式无效。');
      element.closeStart = pos;
      element.end = end + 1;
      restoreXmlNamespaces(bindings, stack.pop()!.namespaces);
      pos = end + 1;
      continue;
    }

    const name = readXmlName(source, pos + 1);
    if (!name) invalidSvg('SVG 文档包含非法或未闭合的 XML 标记。');
    if (element?.localName === 'style') invalidSvg('SVG <style> 只能包含文本或 CDATA。');
    const [prefix, localName] = splitXmlName(name);
    const { attrs, end, selfClosing } = readXmlAttributes(source, pos + 1 + name.length);
    if (
      targetLayerId !== undefined &&
      !layerParentNamespaces &&
      (attrs.get('id')?.value === targetLayerId ||
        attrs.get('data-orig-id')?.value === targetLayerId)
    ) {
      layerParentNamespaces = new Map(bindings);
    }
    const namespaces = applyXmlNamespaces(attrs, bindings);
    const namespace = namespaceFor(bindings, prefix);
    const opened: XmlElement = {
      name,
      localName,
      namespace,
      attrs,
      start: pos,
      end,
      openEnd: end,
      closeStart: end,
      selfClosing,
    };
    if (!element) {
      if (root) invalidSvg('SVG 文档只能包含一个根元素。');
      if (localName !== 'svg') invalidSvg('文件内容不是有效的 SVG 文档。');
      if (namespace !== SVG_NS && (prefix || attrs.has('xmlns'))) {
        invalidSvg(
          'SVG 根节点 ' + (prefix ? 'xmlns:' + prefix : 'xmlns') + ' 必须为 ' + SVG_NS + '。'
        );
      }
      if (doctype && doctype !== name) invalidSvg('SVG DOCTYPE 与根元素名称不匹配。');
      root = opened;
    } else {
      if (
        element.filterPrimitives !== undefined &&
        /^fe[A-Z]/.test(localName) &&
        namespace === element.namespace
      ) {
        element.filterPrimitives += 1;
      }
    }
    if (localName === 'filter') opened.filterPrimitives = 0;
    elements.push(opened);
    if (selfClosing) restoreXmlNamespaces(bindings, namespaces);
    else {
      if (['style', 'metadata', 'text'].includes(localName)) opened.text = [];
      stack.push({ element: opened, namespaces, text: opened.text ? opened : textTarget });
    }
    pos = end;
  }
  if (!root || stack.length) invalidSvg('SVG 文档存在未闭合或无效的 XML 标记。');
  return { root, elements, omitted, layerParentNamespaces };
}

function isSvgElement(element: XmlElement, root: XmlElement): boolean {
  return element.namespace === SVG_NS || (root.namespace === '' && element.namespace === '');
}

function xmlValue(element: XmlElement, name: string): string | undefined {
  return element.attrs.get(name)?.value;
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
  partCount?: number
): ParsedSvgInfo {
  const { viewBox, displayWidth, displayHeight, byteSize, contentHash, layers, inferredSpec } =
    structure;
  const { hasExplicitViewBox } = structure;
  const spec = declaredSpec ?? structure.inlineSpec ?? inferredSpec;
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
  return applySvgSpec(inspectSvgStructure(raw), spec);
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
