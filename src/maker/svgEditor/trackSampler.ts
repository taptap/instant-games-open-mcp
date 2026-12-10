import type { SvgAffineClipBinding, SvgAssetSpec } from './controls.js';
import { SvgStoreError } from './model.js';
import { parseSvgXml, isSvgElement, xmlValue, type XmlElement } from './svgXml.js';
import {
  TRACK_ERROR_CODES,
  type CubicBezier,
  type SvgTimelineTrack,
  type TrackEase,
  type TrackSampleResult,
  type TransformPoseValue,
  type Vec2,
} from './tracksContract.js';

type KeyValue = SvgTimelineTrack['keys'][number]['value'];
type Key = { atMs: number; value: KeyValue; ease?: TrackEase };
type CompiledTrack = { track: SvgTimelineTrack; pivot?: Vec2 };
export interface CompileTimelineTracksOptions {
  resolvePivot?: (targetId: string) => Vec2 | undefined;
  tracksOverride?: readonly SvgTimelineTrack[];
}

function cubic(a: number, b: number, u: number): number {
  return 3 * (1 - u) ** 2 * u * a + 3 * (1 - u) * u ** 2 * b + u ** 3;
}

function parameterAt([x1, , x2]: CubicBezier, x: number): number {
  if (x <= 0 || x >= 1) return Math.max(0, Math.min(1, x));
  let low = 0,
    high = 1;
  for (let i = 0; i < 42; i++) {
    const mid = (low + high) / 2;
    if (cubic(x1, x2, mid) < x) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

export function isDegenerateBezier(ease: TrackEase | undefined): boolean {
  if (!ease || typeof ease !== 'object') return false;
  const [x1, y1, x2, y2] = ease.cubicBezier;
  return Math.abs(x1 - y1) < 1e-3 && Math.abs(x2 - y2) < 1e-3;
}

export function isDegenerateBezierSegment(
  keys: readonly { ease?: TrackEase }[] | SvgTimelineTrack['keys'],
  index: number
): boolean {
  const key = keys[index];
  return index < keys.length - 1 && Boolean(key && 'ease' in key && isDegenerateBezier(key.ease));
}

export function evaluateCubicBezier(bezier: CubicBezier, t: number): number {
  return cubic(bezier[1], bezier[3], parameterAt(bezier, t));
}

const mix = (a: number, b: number, t: number) => (1 - t) * a + t * b;
const unit = (t: number) => Math.min(1, Math.max(0, t));
const mixPoint = (a: Vec2, b: Vec2, t: number): Vec2 => [mix(a[0], b[0], t), mix(a[1], b[1], t)];
function lerpColor(a: string, b: string, t: number): string {
  const color = (v: string) =>
    (v.length === 7 ? v + 'ff' : v)
      .slice(1)
      .match(/../g)!
      .map((p) => parseInt(p, 16));
  const left = color(a),
    right = color(b);
  return (
    '#' +
    left
      .slice(0, a.length === 7 && b.length === 7 ? 3 : 4)
      .map((v, i) =>
        Math.max(0, Math.min(255, Math.round(mix(v, right[i], t))))
          .toString(16)
          .padStart(2, '0')
      )
      .join('')
  );
}

function lerpValue(track: SvgTimelineTrack, a: KeyValue, b: KeyValue, t: number): KeyValue {
  if (track.property === 'pose') {
    const left = a as TransformPoseValue,
      right = b as TransformPoseValue;
    return {
      translate: mixPoint(left.translate ?? [0, 0], right.translate ?? [0, 0], t),
      rotateDeg: mix(left.rotateDeg ?? 0, right.rotateDeg ?? 0, t),
      scale: mixPoint(left.scale ?? [1, 1], right.scale ?? [1, 1], t),
    };
  }
  if (typeof a === 'number' && typeof b === 'number') return mix(a, b, t);
  if (track.property === 'fill' || track.property === 'stroke')
    return lerpColor(a as string, b as string, t);
  return a;
}

function keyIndex(keys: readonly Key[], atMs: number): number {
  let left = 0,
    right = keys.length;
  while (left + 1 < right) {
    const mid = (left + right) >>> 1;
    if (keys[mid].atMs <= atMs) left = mid;
    else right = mid;
  }
  return left;
}

function readTrack(track: SvgTimelineTrack, time: number): KeyValue {
  const keys: readonly Key[] = track.keys;
  const i = keyIndex(keys, time);
  const a = keys[i],
    b = keys[i + 1];
  if (!b || time <= a.atMs || a.ease === 'hold') return a.value;
  const t = (time - a.atMs) / (b.atMs - a.atMs);
  return lerpValue(
    track,
    a.value,
    b.value,
    typeof a.ease === 'object' ? evaluateCubicBezier(a.ease.cubicBezier, t) : t
  );
}

export function compileTimelineTracks(
  spec: Pick<SvgAssetSpec, 'timeline' | 'baked'> | undefined,
  options: CompileTimelineTracksOptions = {}
): CompiledTrack[] {
  const baked = new Set(spec?.baked?.compiledTrackIds ?? []);
  const sourceTracks = options.tracksOverride ?? spec?.timeline?.tracks ?? [];
  return sourceTracks
    .filter(({ id }) => !baked.has(id))
    .map((track) => ({
      track,
      ...(track.property === 'pose'
        ? {
            pivot:
              typeof track.pivot === 'object'
                ? track.pivot
                : options.resolvePivot?.(track.targetId),
          }
        : {}),
    }));
}

export function sampleCompiledTracks(
  compiled: readonly CompiledTrack[],
  atMs: number
): TrackSampleResult {
  const result: TrackSampleResult = {
    atMs,
    elements: Object.create(null),
    affineClipValues: Object.create(null),
    frameSwaps: Object.create(null),
    glowIntensities: Object.create(null),
  };
  for (const { track, pivot } of compiled) {
    const value = readTrack(track, atMs);
    if (track.property === 'affineClip')
      result.affineClipValues[track.controlId] = unit(value as number);
    else if (track.property === 'frameSwap')
      result.frameSwaps[track.id] = {
        containerId: track.targetId,
        frameIds: track.frameIds,
        activeFrameId: value as string | null,
      };
    else if (track.property === 'glowIntensity')
      result.glowIntensities[track.id] = {
        targetId: track.targetId,
        glowLayerId: track.glowLayerId,
        intensity: unit(value as number),
      };
    else {
      const element = (result.elements[track.targetId] ??= { targetId: track.targetId });
      switch (track.property) {
        case 'pose':
          element.deltaTransform = value as TransformPoseValue;
          if (pivot) element.pivot = pivot;
          break;
        case 'visibility':
          element.visibility = value as boolean;
          break;
        case 'opacity':
          element.opacity = unit(value as number);
          break;
        case 'strokeProgress':
          element.strokeProgress = unit(value as number);
          break;
        case 'fill':
          element.fill = value as string;
          break;
        case 'stroke':
          element.stroke = value as string;
          break;
        case 'clipPath':
          element.clipPath = value as string | null;
          break;
        case 'mask':
          element.mask = value as string | null;
          break;
      }
    }
  }
  return result;
}

export function formatTrackDeltaTransform(pose: TransformPoseValue, pivot: Vec2 = [0, 0]): string {
  const [dx, dy] = pose.translate ?? [0, 0];
  const [x, y] = pivot;
  const [sx, sy] = pose.scale ?? [1, 1];
  return (
    'translate(' +
    dx +
    ' ' +
    dy +
    ') translate(' +
    x +
    ' ' +
    y +
    ') rotate(' +
    (pose.rotateDeg ?? 0) +
    ') scale(' +
    sx +
    ' ' +
    sy +
    ') translate(' +
    -x +
    ' ' +
    -y +
    ')'
  );
}

function splitCurve(
  points: readonly [Vec2, Vec2, Vec2, Vec2],
  t: number
): [[Vec2, Vec2, Vec2, Vec2], [Vec2, Vec2, Vec2, Vec2]] {
  const [a, b, c, d] = points;
  const ab = mixPoint(a, b, t),
    bc = mixPoint(b, c, t),
    cd = mixPoint(c, d, t);
  const left = mixPoint(ab, bc, t),
    right = mixPoint(bc, cd, t);
  const middle = mixPoint(left, right, t);
  return [
    [a, ab, left, middle],
    [middle, right, cd, d],
  ];
}

function extrema([, a, , b]: CubicBezier): number[] {
  const qa = 1 + 3 * a - 3 * b,
    qb = 2 * (b - 2 * a),
    qc = a;
  if (Math.abs(qa) < 1e-14) return qb === 0 ? [] : [-qc / qb];
  const discriminant = qb ** 2 - 4 * qa * qc;
  if (discriminant < 0) return [];
  const root = Math.sqrt(discriminant);
  return [(-qb - root) / (2 * qa), (-qb + root) / (2 * qa)];
}

/** Retains absolute millisecond key times. Exporters rebase to their segment clock. */
export function sliceTrackForSegment<T extends SvgTimelineTrack>(
  track: T,
  startMs: number,
  endMs: number
): T {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs)
    throw new SvgStoreError('轨道裁切起止时间无效。', 400, 'INVALID_ARGS');
  const keys: readonly Key[] = track.keys;
  const times = [
    startMs,
    ...keys.filter(({ atMs }) => atMs > startMs && atMs < endMs).map(({ atMs }) => atMs),
    endMs,
  ];
  const cut: Key[] = [];
  for (let i = 0; i < times.length - 1; i++) {
    const time = times[i],
      nextTime = times[i + 1];
    const index = keyIndex(keys, time);
    const a = keys[index],
      b = keys[index + 1];
    const ease = time >= a.atMs && b ? a.ease : undefined;
    if (typeof ease !== 'object' || (time === a.atMs && nextTime === b?.atMs)) {
      cut.push({
        atMs: time,
        value: readTrack(track, time),
        ...(ease !== undefined ? { ease } : {}),
      });
      continue;
    }
    const bezier = ease.cubicBezier;
    const duration = b.atMs - a.atMs;
    const u0 = parameterAt(bezier, (time - a.atMs) / duration);
    const u1 = parameterAt(bezier, (nextTime - a.atMs) / duration);
    const points: [Vec2, Vec2, Vec2, Vec2] = [
      [0, 0],
      [bezier[0], bezier[1]],
      [bezier[2], bezier[3]],
      [1, 1],
    ];
    const extremaInside = [
      ...new Set(extrema(bezier).filter((u) => u > u0 + 1e-10 && u < u1 - 1e-10)),
    ].sort((x, y) => x - y);
    const boundaries = [u0, ...extremaInside, u1];
    for (let j = 0; j < boundaries.length - 1; j++) {
      const u = boundaries[j],
        v = boundaries[j + 1];
      const [prefix] = splitCurve(points, v);
      const [, [p, q, r, s]] = splitCurve(prefix, u / v);
      const dx = s[0] - p[0],
        dy = s[1] - p[1];
      cut.push({
        atMs: j === 0 ? time : a.atMs + p[0] * duration,
        value: lerpValue(track, a.value, b.value, p[1]),
        ease:
          Math.abs(dy) < 1e-14
            ? 'linear'
            : {
                cubicBezier: [
                  unit((q[0] - p[0]) / dx),
                  (q[1] - p[1]) / dy,
                  unit((r[0] - p[0]) / dx),
                  (r[1] - p[1]) / dy,
                ],
              },
      });
    }
  }
  cut.push({ atMs: endMs, value: readTrack(track, endMs) });
  return { ...track, keys: cut } as T;
}

function physical(property: string): string {
  const name = property.toLowerCase();
  if (
    ['translate', 'scale', 'rotate', 'transform-origin', 'transform-box', 'transform'].includes(
      name
    )
  )
    return 'transform';
  if (name === 'display' || name === 'visibility') return 'visibility';
  return name;
}

function declarations(css: string): Array<[string, string]> {
  return [...css.matchAll(/(?:^|[;{])\s*([\w-]+)\s*:\s*([^;{}]*)/g)].map((match) => [
    match[1].toLowerCase(),
    match[2],
  ]);
}

// A selector we cannot prove irrelevant is conservatively treated as a possible match.
function matchesSelector(element: XmlElement, selector: string): boolean {
  const compounds = selector.trim().split(/\s+(?![^[]*\])/);
  const matches = (node: XmlElement, compound: string) => {
    const pattern = /([.#])([\w-]+)|\[([\w:-]+)(?:\s*=\s*["']?([^"'\]]+)["']?)?\]|(^[\w-]+|^\*)/g;
    const tokens = [...compound.matchAll(pattern)];
    if (tokens.map((token) => token[0]).join('') !== compound) return true;
    return tokens.every(([, prefix, token, attr, value, tag]) => {
      if (prefix === '#')
        return xmlValue(node, 'id') === token || xmlValue(node, 'data-orig-id') === token;
      if (prefix === '.') return xmlValue(node, 'class')?.split(/\s+/).includes(token);
      if (attr)
        return value === undefined ? node.attrs.has(attr) : xmlValue(node, attr) === value.trim();
      return tag === '*' || node.localName === tag;
    });
  };
  if (!matches(element, compounds.pop() ?? '')) return false;
  let parent = element.parent;
  while (compounds.length) {
    const compound = compounds.pop()!;
    if (compound === '>' || compound === '+' || compound === '~') return true;
    while (parent && !matches(parent, compound)) parent = parent.parent;
    if (!parent) return false;
    parent = parent.parent;
  }
  return true;
}

function matchesSelectors(element: XmlElement, selectors: string): boolean {
  return selectors.split(',').some((selector) => matchesSelector(element, selector));
}

function affineClipTargets(elements: readonly XmlElement[], binding: SvgAffineClipBinding) {
  return elements.filter((el) => {
    if (
      el.localName !== 'path' ||
      !matchesSelectors(el, binding.targetSelector ?? 'path[data-seal]')
    )
      return false;
    const seal = xmlValue(el, 'data-seal')
      ?.trim()
      .split(/[\s,]+/)
      .map(Number);
    const path = xmlValue(el, 'd')
      ?.trim()
      .replace(/^M/i, '')
      .replace(/Z$/i, '')
      .split(/C/i)
      .map((segment) =>
        segment
          .trim()
          .split(/[\s,]+/)
          .map(Number)
      );
    return (
      seal?.length === 2 &&
      seal.every(Number.isFinite) &&
      path !== undefined &&
      path.length >= 5 &&
      path
        .slice(0, 5)
        .every((part, i) => part.length === (i === 0 ? 2 : 6) && part.every(Number.isFinite))
    );
  });
}

function visitAffineClipWrites(
  elements: readonly XmlElement[],
  targets: ReadonlyMap<string, ReadonlySet<XmlElement>>,
  binding: SvgAffineClipBinding,
  apply: (el: XmlElement, prop: string) => void
) {
  for (const el of affineClipTargets(elements, binding)) {
    const parent = el.parent;
    if (parent) {
      apply(el, 'd');
      apply(parent, 'opacity');
      const descendants = elements.filter(
        (item) => item.start > parent.start && item.end < parent.end
      );
      const originalId = xmlValue(el, 'id');
      const reusedClip =
        originalId &&
        descendants.some(
          (item) =>
            item.localName === 'use' &&
            (xmlValue(item, 'href') ?? xmlValue(item, 'xlink:href')) === '#' + originalId
        );
      const original = (item: XmlElement) =>
        xmlValue(item, 'data-orig-id') ?? xmlValue(item, 'id') ?? '';
      const iris =
        descendants.find((item) => item.localName === 'g' && original(item).includes('iris')) ??
        descendants.find((item) => item.localName === 'g' && item.parent === parent);
      if (!reusedClip && iris) apply(iris, 'clip-path');
      const lash = descendants.find(
        (item) => item.localName === 'path' && /lash/i.test(original(item))
      );
      if (lash) apply(lash, 'transform');
    }
  }
  if (binding.crossfadeTargetGroup) {
    for (const group of targets.get(binding.crossfadeTargetGroup) ?? []) {
      apply(group, 'visibility');
      for (const child of elements) {
        if (child.parent !== group) continue;
        apply(child, 'visibility');
        apply(child, 'opacity');
      }
    }
  }
}

/** Return the first declared writer on an ancestor whose contribution would change on reparent. */
export function findSvgDeclarativeDriver(
  element: XmlElement,
  spec: SvgAssetSpec,
  elements: readonly XmlElement[],
  targets: ReadonlyMap<string, ReadonlySet<XmlElement>>
): { trackId: string } | { controlId: string; controlLabel: string } | undefined {
  const hasTarget = (id: string) => targets.get(id)?.has(element) === true;
  for (const track of spec.timeline?.tracks ?? []) {
    if (track.property === 'affineClip') {
      const control = spec.controls.find(({ id }) => id === track.controlId);
      if (control?.type === 'slider' && control.bindings[0]?.kind === 'affine-clip') {
        let driven = false;
        visitAffineClipWrites(elements, targets, control.bindings[0], (target) => {
          driven ||= target === element;
        });
        if (driven) return { trackId: track.id };
      }
    } else if (
      hasTarget(track.targetId) ||
      (track.property === 'frameSwap' && track.frameIds.some(hasTarget)) ||
      (track.property === 'glowIntensity' && hasTarget(track.glowLayerId))
    )
      return { trackId: track.id };
  }
  for (const control of spec.controls) {
    const drives =
      control.type === 'select'
        ? (control.managedIds ?? []).some(hasTarget) ||
          control.options.some(
            (option) =>
              (option.showIds ?? []).some(hasTarget) || (option.hideIds ?? []).some(hasTarget)
          )
        : (control.bindings ?? []).some((binding) => {
            if (binding.kind === 'visibility' || binding.kind === 'transform')
              return binding.targetIds.some(hasTarget);
            if (binding.kind === 'pivot-sway')
              return matchesSelectors(element, binding.targetSelector ?? '[data-pivot]');
            if (binding.kind === 'affine-clip') {
              let driven = false;
              visitAffineClipWrites(elements, targets, binding, (target) => {
                driven ||= target === element;
              });
              return driven;
            }
            return false; // Auto-pulse is covered by the referenced slider's bindings.
          });
    if (drives) return { controlId: control.id, controlLabel: control.label };
  }
  return undefined;
}

export function validateTracksAgainstSvg(
  svg: string,
  spec: SvgAssetSpec
): CompileTimelineTracksOptions {
  if (!compileTimelineTracks(spec).length) return {};
  const document = parseSvgXml(svg);
  const elements = document.elements.filter((element) => isSvgElement(element, document.root));
  const scopes = new Map<XmlElement, string>();
  const targets = new Map<string, Set<XmlElement>>();
  const pivots = new Map<string, Vec2>();
  for (const element of elements) {
    const parentScope = (element.parent && scopes.get(element.parent)) || '';
    const slot = xmlValue(element, 'data-assembly-slot');
    scopes.set(element, slot ? parentScope + slot + '::' : parentScope);
    const id = xmlValue(element, 'id');
    const original = xmlValue(element, 'data-orig-id') ?? id;
    for (const name of new Set([id, original && parentScope + original])) {
      if (!name) continue;
      const matches = targets.get(name) ?? new Set<XmlElement>();
      matches.add(element);
      targets.set(name, matches);
    }
  }
  const target = (id: string, source: string, tag?: string): XmlElement => {
    const matches = targets.get(id);
    const el = matches?.size === 1 ? matches.values().next().value : undefined;
    if (!el || (tag && el.localName !== tag))
      throw new SvgStoreError(
        '轨道目标不存在、存在歧义或元素类型不符。',
        400,
        TRACK_ERROR_CODES.TARGET_NOT_FOUND,
        { targetId: id, source, ...(tag ? { expectedTag: tag } : {}) }
      );
    return el;
  };
  const writes = new Map<XmlElement, Map<string, string>>();
  const affineControls = new Set<string>();
  const conflict = (el: XmlElement, property: string, writer: string, source: string): never => {
    throw new SvgStoreError(
      'SVG 同一属性存在多个动效写入者。',
      409,
      TRACK_ERROR_CODES.PROPERTY_CONFLICT,
      {
        targetId: xmlValue(el, 'data-orig-id') ?? xmlValue(el, 'id'),
        property,
        writer,
        source,
        suggestion: '保留原作者动画，将新轨道换到独立包装层或不同属性。',
      }
    );
  };
  const claim = (el: XmlElement, property: string, source: string) => {
    const map = writes.get(el) ?? new Map();
    const previous = map.get(property);
    if (previous) conflict(el, property, previous, source);
    map.set(property, source);
    writes.set(el, map);
  };
  const check = (el: XmlElement, property: string, source: string) => {
    const normalized = physical(property);
    const writer = writes.get(el)?.get(normalized);
    if (writer) conflict(el, normalized, writer, source);
  };
  const checkId = (id: string | undefined, property: string, source: string) => {
    for (const el of (id ? targets.get(id) : undefined) ?? []) check(el, property, source);
  };
  for (const { track } of compileTimelineTracks(spec)) {
    const source = 'track:' + track.id;
    if (track.property === 'affineClip') {
      if (affineControls.has(track.controlId)) {
        throw new SvgStoreError(
          '同一眼睑滑块被多个轨道驱动。',
          409,
          TRACK_ERROR_CODES.PROPERTY_CONFLICT,
          {
            property: 'affineClip',
            targetId: track.controlId,
            source,
            suggestion: '合并为一条眼睑轨道。',
          }
        );
      }
      affineControls.add(track.controlId);
      const control = spec.controls.find(({ id }) => id === track.controlId);
      if (control?.type === 'slider' && control.bindings[0]?.kind === 'affine-clip') {
        const binding = control.bindings[0];
        if (!affineClipTargets(elements, binding).length) {
          throw new SvgStoreError(
            '眼睑轨道找不到路径目标。',
            400,
            TRACK_ERROR_CODES.TARGET_NOT_FOUND,
            { targetId: track.controlId, source }
          );
        }
        const claimed = new Map<XmlElement, Set<string>>();
        visitAffineClipWrites(elements, targets, binding, (el, property) => {
          const props = claimed.get(el) ?? new Set<string>();
          if (!props.has(property)) claim(el, property, source);
          props.add(property);
          claimed.set(el, props);
        });
      }
      continue;
    }
    const el = target(
      track.targetId,
      source,
      track.property === 'strokeProgress' ? 'path' : undefined
    );
    switch (track.property) {
      case 'pose': {
        const raw = xmlValue(el, 'data-pivot')
          ?.trim()
          .split(/[\s,]+/)
          .map(Number);
        const pivot =
          typeof track.pivot === 'object'
            ? track.pivot
            : raw?.length === 2 && raw.every(Number.isFinite)
              ? ([raw[0], raw[1]] as const)
              : undefined;
        if (
          !pivot &&
          track.keys.some(
            ({ value }) =>
              (value.rotateDeg ?? 0) !== 0 || value.scale?.some((factor) => factor !== 1)
          )
        )
          throw new SvgStoreError(
            '旋转或缩放轨道需要 data-pivot 或显式枢轴。',
            400,
            TRACK_ERROR_CODES.PIVOT_REQUIRED,
            { targetId: track.targetId, source }
          );
        if (pivot) pivots.set(track.targetId, pivot);
        claim(el, 'transform', source);
        break;
      }
      case 'frameSwap':
        for (const id of track.frameIds) {
          const child = target(id, source);
          if (child.parent !== el)
            throw new SvgStoreError(
              '切帧图层须是目标的直接子元素。',
              400,
              TRACK_ERROR_CODES.TARGET_NOT_FOUND,
              { targetId: id, source, containerId: track.targetId }
            );
          claim(child, 'visibility', source);
        }
        break;
      case 'glowIntensity': {
        const glow = target(track.glowLayerId, source);
        if (glow === el || glow.start <= el.start || glow.end > el.end)
          throw new SvgStoreError(
            '发光轨道需要容器内的独立发光层。',
            400,
            TRACK_ERROR_CODES.TARGET_NOT_FOUND,
            { targetId: track.glowLayerId, source }
          );
        claim(glow, 'opacity', source);
        break;
      }
      case 'strokeProgress':
        if ((xmlValue(el, 'd')?.match(/[Mm]/g)?.length ?? 0) !== 1) {
          throw new SvgStoreError(
            '描边推进须作用于单一连续路径。',
            400,
            TRACK_ERROR_CODES.UNSUPPORTED_FEATURE,
            { targetId: track.targetId, source }
          );
        }
        for (const property of ['stroke-dasharray', 'stroke-dashoffset']) {
          claim(el, property, source);
          if (xmlValue(el, property) && xmlValue(el, property) !== 'none')
            check(el, property, 'SVG ' + property);
        }
        break;
      case 'clipPath':
      case 'mask':
        for (const { value } of track.keys)
          if (value !== null) target(value, source, track.property);
        claim(el, track.property === 'clipPath' ? 'clip-path' : 'mask', source);
        break;
      default:
        claim(el, track.property, source);
    }
  }
  const animations = new Map<string, Set<string>>();
  const sheets = elements
    .filter((el) => el.localName === 'style')
    .map((el) => (el.text ?? []).join('').replace(/\/\*[\s\S]*?\*\//g, ''));
  const keyframes = /@(?:-webkit-)?keyframes\s+([\w-]+)\s*\{((?:[^{}]|\{[^{}]*\})*)\}/gi;
  for (const sheet of sheets)
    for (const [, id, body] of sheet.matchAll(keyframes))
      animations.set(
        id,
        new Set([...(animations.get(id) ?? []), ...declarations(body).map(([name]) => name)])
      );
  const checkCss = (el: XmlElement, css: string, source: string) => {
    for (const [name, value] of declarations(css)) {
      if (name === 'animation' || name === 'animation-name' || name === '-webkit-animation') {
        const list = value.match(/[\w-]+/g) ?? [];
        for (const word of list)
          for (const property of animations.get(word) ?? [])
            check(el, property, source + ' @keyframes ' + word);
      } else if (name.startsWith('transition')) {
        for (const word of value.match(/[\w-]+/g) ?? []) {
          if (word === 'all')
            for (const property of writes.get(el)?.keys() ?? []) check(el, property, source);
          else check(el, word, source);
        }
      } else check(el, name, source);
    }
  };
  for (const el of writes.keys()) {
    checkCss(el, xmlValue(el, 'style') ?? '', 'SVG inline style');
    for (const sheet of sheets) {
      const rules = sheet.replace(keyframes, '');
      for (const [, selector, css] of rules.matchAll(/([^{}]+)\{([^{}]*)\}/g))
        if (matchesSelectors(el, selector)) checkCss(el, css, 'SVG CSS ' + selector.trim());
    }
  }
  for (const el of elements) {
    if (
      !['animate', 'animateTransform', 'animateMotion', 'animateColor', 'set'].includes(
        el.localName
      )
    )
      continue;
    const property = ['animateTransform', 'animateMotion'].includes(el.localName)
      ? 'transform'
      : xmlValue(el, 'attributeName');
    if (!property) continue;
    const href = xmlValue(el, 'href') ?? xmlValue(el, 'xlink:href');
    if (href?.startsWith('#')) checkId(href.slice(1), property, 'SVG SMIL');
    else if (el.parent) check(el.parent, property, 'SVG SMIL');
  }
  for (const control of spec.controls) {
    const source = 'control:' + control.id;
    if (control.type === 'select') {
      for (const id of [
        ...(control.managedIds ?? []),
        ...control.options.flatMap((option) => [
          ...(option.showIds ?? []),
          ...(option.hideIds ?? []),
        ]),
      ])
        checkId(id, 'visibility', source);
      continue;
    }
    for (const binding of control.bindings ?? []) {
      if (binding.kind === 'visibility')
        for (const id of binding.targetIds) checkId(id, 'visibility', source);
      else if (binding.kind === 'transform') {
        for (const id of binding.targetIds) {
          if (binding.opacity) checkId(id, 'opacity', source);
          if (
            binding.translateX ||
            binding.translateY ||
            binding.rotate ||
            binding.scaleX ||
            binding.scaleY
          )
            checkId(id, 'transform', source);
        }
      } else if (binding.kind === 'pivot-sway') {
        for (const el of writes.keys())
          if (matchesSelectors(el, binding.targetSelector ?? '[data-pivot]'))
            check(el, 'transform', source);
      } else if (binding.kind === 'affine-clip' && !affineControls.has(control.id)) {
        visitAffineClipWrites(elements, targets, binding, (el, property) =>
          check(el, property, source)
        );
      } else if (binding.kind === 'auto-pulse' && affineControls.has(binding.targetControlId)) {
        throw new SvgStoreError(
          '滑块同时由轨道和自动触发驱动。',
          409,
          TRACK_ERROR_CODES.PROPERTY_CONFLICT,
          {
            targetId: binding.targetControlId,
            property: 'affineClip',
            source,
            suggestion: '移除该滑块的自动触发绑定，或将其改为独立控件。',
          }
        );
      }
    }
  }
  return { resolvePivot: (id) => pivots.get(id) };
}
