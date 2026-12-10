import { SvgStoreError } from './model.js';
import { validateSvgParticleSpec, type SvgParticleSpec } from './particleContract.js';
import {
  TRACK_LIMITS,
  type SvgAnimationClip,
  type SvgAnimationLoopMode,
  type SvgBakedMetadata,
  type SvgTimelineTrack,
} from './tracksContract.js';

export { embedSvgSpec, extractInlineSvgSpec, stripInlineSvgSpec } from './svgInfo.js';
export * from './tracksContract.js';
export * from './particleContract.js';

export interface SvgVisibilityBinding {
  kind: 'visibility';
  targetIds: string[];
  mode?: 'show' | 'hide';
}

export interface SvgTransformBinding {
  kind: 'transform';
  targetIds: string[];
  translateX?: [number, number];
  translateY?: [number, number];
  rotate?: [number, number];
  scaleX?: [number, number];
  scaleY?: [number, number];
  opacity?: [number, number];
  pivot?: [number, number];
}

export interface SvgAffineClipBinding {
  kind: 'affine-clip';
  targetSelector?: string;
  crossfadeTargetGroup?: string;
  crossfadeSuffix?: string;
  crossfadeStart?: number;
  crossfadeEnd?: number;
  linkedSelectId?: string;
}

export interface SvgPivotSwayBinding {
  kind: 'pivot-sway';
  targetSelector?: string;
  amplitude?: number;
  speed?: number;
}

export interface SvgAutoPulseBinding {
  kind: 'auto-pulse';
  targetControlId: string;
  intervalSec?: number;
  pulseSec?: number;
}

export type SvgControlBinding =
  | SvgVisibilityBinding
  | SvgTransformBinding
  | SvgAffineClipBinding
  | SvgPivotSwayBinding
  | SvgAutoPulseBinding;

export interface SvgSelectOption {
  value: string;
  label: string;
  showIds?: string[];
  hideIds?: string[];
  clipOpenness?: number;
  clipClosed?: boolean;
}

export interface SvgSelectControl {
  id: string;
  type: 'select';
  label: string;
  group?: string;
  defaultValue: string;
  options: SvgSelectOption[];
  managedIds?: string[];
}

export interface SvgToggleControl {
  id: string;
  type: 'toggle';
  label: string;
  group?: string;
  defaultValue: boolean;
  bindings: SvgControlBinding[];
}

export interface SvgSliderControl {
  id: string;
  type: 'slider';
  label: string;
  group?: string;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  defaultValue: number;
  presets?: number[];
  bindings: SvgControlBinding[];
}

export interface SvgTimelineSegment {
  id: string;
  label: string;
  startMs: number;
  endMs: number;
  loop?: boolean;
  nextSegmentId?: string;
}

export interface SvgTimelineSpec {
  fps?: number;
  durationMs?: number;
  defaultSegmentId?: string;
  segments?: SvgTimelineSegment[];
  tracks?: SvgTimelineTrack[];
  defaultAnimationId?: string;
  animations?: SvgAnimationClip[];
}

export interface SvgActionControl {
  id: string;
  type: 'action';
  label: string;
  group?: string;
  targetSegmentId?: string;
  pulseMs?: number;
  bindings?: SvgControlBinding[];
}

export type SvgControlSpec =
  | SvgSelectControl
  | SvgToggleControl
  | SvgSliderControl
  | SvgActionControl;
export type SvgSpecSource = 'explicit' | 'inline' | 'auto' | 'preset';

export interface SvgViewPreset {
  id: string;
  label: string;
  zoom?: number;
  hideLayerIds?: string[];
  showOnlyLayerIds?: string[];
}

export interface SvgAssetSpec {
  schema: 1;
  source?: SvgSpecSource;
  presetId?: string;
  title?: string;
  timeline?: SvgTimelineSpec;
  controls: SvgControlSpec[];
  viewPresets?: SvgViewPreset[];
  baked?: SvgBakedMetadata;
  particle?: SvgParticleSpec;
}

const MAX_CONTROLS = 48;
const MAX_VIEW_PRESETS = 16;
const MAX_OPTIONS = 24;
const MAX_IDS = 64;
const CONTROL_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

export function isMakerSvgMetadata(id: string | undefined, type: string | undefined): boolean {
  return id === 'maker-spec' || type === 'application/maker-svg-spec+json';
}

export function parseInlineSvgSpec(json: string): SvgAssetSpec {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new SvgStoreError('SVG 内联 maker-spec 必须是有效的 JSON。', 400, 'INVALID_SPEC');
  }
  return { ...validateSvgAssetSpec(raw), source: 'inline' };
}

function timelineNumber(raw: unknown, label: string, min: number, max: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < min || raw > max) {
    throw new SvgStoreError(`${label} 必须在 ${min} 至 ${max} 之间。`, 400, 'INVALID_SPEC');
  }
  return raw;
}

function validateTimeline(raw: unknown): SvgTimelineSpec {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new SvgStoreError('timeline 必须是对象。', 400, 'INVALID_SPEC');
  }
  const t = raw as Record<string, unknown>;
  const fps = t.fps === undefined ? undefined : timelineNumber(t.fps, 'timeline.fps', 1, 240);
  const durationMs =
    t.durationMs === undefined
      ? undefined
      : timelineNumber(t.durationMs, 'timeline.durationMs', 1, Number.MAX_SAFE_INTEGER);
  if (t.segments !== undefined && (!Array.isArray(t.segments) || t.segments.length > MAX_IDS)) {
    throw new SvgStoreError(
      `timeline.segments 必须是长度不超过 ${MAX_IDS} 的数组。`,
      400,
      'INVALID_SPEC'
    );
  }
  const ids = new Set<string>();
  const segments = (t.segments as unknown[] | undefined)?.map((rawSegment): SvgTimelineSegment => {
    if (!rawSegment || typeof rawSegment !== 'object' || Array.isArray(rawSegment)) {
      throw new SvgStoreError('时间轴片段必须是对象。', 400, 'INVALID_SPEC');
    }
    const s = rawSegment as Record<string, unknown>;
    const id = assertId(s.id, 'timeline segment id');
    if (ids.has(id)) throw new SvgStoreError(`时间轴片段 id 重复：${id}`, 400, 'INVALID_SPEC');
    ids.add(id);
    const startMs = timelineNumber(
      s.startMs,
      'segment.startMs',
      0,
      durationMs ?? Number.MAX_SAFE_INTEGER
    );
    const endMs = timelineNumber(
      s.endMs,
      'segment.endMs',
      0,
      durationMs ?? Number.MAX_SAFE_INTEGER
    );
    if (endMs <= startMs || (s.loop !== undefined && typeof s.loop !== 'boolean')) {
      throw new SvgStoreError(`时间轴片段 ${id} 的范围或 loop 无效。`, 400, 'INVALID_SPEC');
    }
    const nextSegmentId =
      s.nextSegmentId === undefined
        ? undefined
        : assertId(s.nextSegmentId, 'segment.nextSegmentId');
    return {
      id,
      label: shortText(s.label, 'segment.label'),
      startMs,
      endMs,
      ...(typeof s.loop === 'boolean' ? { loop: s.loop } : {}),
      ...(nextSegmentId ? { nextSegmentId } : {}),
    };
  });
  if (segments) {
    for (const seg of segments) {
      if (seg.nextSegmentId && !ids.has(seg.nextSegmentId)) {
        throw new SvgStoreError(
          `segment.nextSegmentId "${seg.nextSegmentId}" 必须引用已声明的片段。`,
          400,
          'INVALID_SPEC'
        );
      }
    }
  }
  const defaultSegmentId =
    t.defaultSegmentId === undefined
      ? undefined
      : assertId(t.defaultSegmentId, 'timeline.defaultSegmentId');
  if (defaultSegmentId && !ids.has(defaultSegmentId)) {
    throw new SvgStoreError(
      'timeline.defaultSegmentId 必须引用已声明的片段。',
      400,
      'INVALID_SPEC'
    );
  }
  if (
    t.animations !== undefined &&
    (!Array.isArray(t.animations) || t.animations.length > MAX_IDS)
  ) {
    throw new SvgStoreError(
      `timeline.animations 必须是长度不超过 ${MAX_IDS} 的数组。`,
      400,
      'INVALID_SPEC'
    );
  }
  const animIds = new Set<string>();
  const animations = (t.animations as unknown[] | undefined)?.map((rawAnim): SvgAnimationClip => {
    if (!rawAnim || typeof rawAnim !== 'object' || Array.isArray(rawAnim)) {
      throw new SvgStoreError('动画条目必须是对象。', 400, 'INVALID_SPEC');
    }
    const a = rawAnim as Record<string, unknown>;
    const id = assertId(a.id, 'animation.id');
    if (animIds.has(id)) throw new SvgStoreError(`动画 id 重复：${id}`, 400, 'INVALID_SPEC');
    animIds.add(id);
    const label = shortText(a.label, 'animation.label');
    const animDurationMs = timelineNumber(
      a.durationMs,
      `animation.${id}.durationMs`,
      1,
      Number.MAX_SAFE_INTEGER
    );
    const animFps =
      a.fps === undefined ? undefined : timelineNumber(a.fps, `animation.${id}.fps`, 1, 240);
    let loop: SvgAnimationLoopMode | undefined;
    if (a.loop !== undefined) {
      if (a.loop === 'loop' || a.loop === 'once' || a.loop === 'hold') loop = a.loop;
      else if (typeof a.loop === 'boolean') loop = a.loop ? 'loop' : 'once';
      else throw new SvgStoreError(`动画 ${id} 的 loop 无效。`, 400, 'INVALID_SPEC');
    }
    const segmentId =
      a.segmentId === undefined ? undefined : assertId(a.segmentId, `animation.${id}.segmentId`);
    if (segmentId && !ids.has(segmentId)) {
      throw new SvgStoreError(
        `animation.${id}.segmentId "${segmentId}" 必须引用已声明的片段。`,
        400,
        'INVALID_SPEC'
      );
    }
    let controlOverrides: Record<string, string | number | boolean> | undefined;
    if (a.controlOverrides !== undefined) {
      if (
        !a.controlOverrides ||
        typeof a.controlOverrides !== 'object' ||
        Array.isArray(a.controlOverrides)
      ) {
        throw new SvgStoreError(
          `animation.${id}.controlOverrides 必须是对象。`,
          400,
          'INVALID_SPEC'
        );
      }
      controlOverrides = {};
      for (const [k, v] of Object.entries(a.controlOverrides as Record<string, unknown>)) {
        if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
          controlOverrides[k] = v;
        }
      }
    }
    const animTracks =
      a.tracks !== undefined ? validateTracks(a.tracks, animDurationMs) : undefined;
    return {
      id,
      label,
      durationMs: animDurationMs,
      ...(animFps !== undefined ? { fps: animFps } : {}),
      ...(loop !== undefined ? { loop } : {}),
      ...(segmentId ? { segmentId } : {}),
      ...(controlOverrides && Object.keys(controlOverrides).length > 0 ? { controlOverrides } : {}),
      ...(animTracks ? { tracks: animTracks } : {}),
    };
  });
  const defaultAnimationId =
    t.defaultAnimationId === undefined
      ? undefined
      : assertId(t.defaultAnimationId, 'timeline.defaultAnimationId');
  if (defaultAnimationId && !animIds.has(defaultAnimationId)) {
    throw new SvgStoreError(
      'timeline.defaultAnimationId 必须引用已声明的动画。',
      400,
      'INVALID_SPEC'
    );
  }
  return {
    ...(fps !== undefined ? { fps } : {}),
    ...(durationMs !== undefined ? { durationMs } : {}),
    ...(defaultSegmentId ? { defaultSegmentId } : {}),
    ...(segments ? { segments } : {}),
    ...(t.tracks !== undefined ? { tracks: validateTracks(t.tracks, durationMs) } : {}),
    ...(defaultAnimationId ? { defaultAnimationId } : {}),
    ...(animations ? { animations } : {}),
  };
}

function trackError(path: string, reason: string): never {
  throw new SvgStoreError(path + ' ' + reason, 400, 'INVALID_SPEC', { path });
}

function fields(raw: unknown, path: string, keys: string): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) trackError(path, '须为对象。');
  const record = raw as Record<string, unknown>;
  for (const key of Object.keys(record))
    if (!keys.split(' ').includes(key)) trackError(path + '.' + key, '为未知字段。');
  return record;
}

function finiteTrackNumber(raw: unknown, path: string, min = -Infinity, max = Infinity): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < min || raw > max)
    trackError(path, '数值无效或超出允许范围。');
  return raw;
}

function layerRef(raw: unknown, path: string): string {
  if (
    typeof raw !== 'string' ||
    raw.length > 256 ||
    !/^[\p{L}\p{N}_.-]+(?:::[\p{L}\p{N}_.-]+)*$/u.test(raw)
  )
    trackError(path, '须为精确的 SVG 图层 ID 或 scopedId。');
  return raw;
}

function trackPoint(raw: unknown, path: string) {
  if (!Array.isArray(raw) || raw.length !== 2) trackError(path, '须为两个有限数字。');
  return [
    finiteTrackNumber(raw[0], path + '[0]'),
    finiteTrackNumber(raw[1], path + '[1]'),
  ] as const;
}

const trackKinds: Readonly<Record<string, string>> = {
  pose: 'transform',
  visibility: 'appearance',
  opacity: 'appearance',
  frameSwap: 'appearance',
  strokeProgress: 'trimPath',
  fill: 'paint',
  stroke: 'paint',
  glowIntensity: 'paint',
  clipPath: 'clipMask',
  mask: 'clipMask',
  affineClip: 'clipMask',
};

function validateTracks(raw: unknown, durationMs?: number): SvgTimelineTrack[] {
  if (!Array.isArray(raw) || raw.length > TRACK_LIMITS.maxTracksPerBoard)
    trackError('timeline.tracks', '须为最多 ' + TRACK_LIMITS.maxTracksPerBoard + ' 条轨道的数组。');
  const ids = new Set<string>();
  let totalKeys = 0;
  return raw.map((value, index) => {
    const path = 'timeline.tracks[' + index + ']';
    const t = fields(
      value,
      path,
      'id kind property targetId controlId pivot frameIds glowLayerId keys'
    );
    if (typeof t.id !== 'string' || !CONTROL_ID_PATTERN.test(t.id))
      trackError(path + '.id', '须为稳定轨道 ID。');
    const id = t.id;
    if (ids.has(id)) trackError(path + '.id', '轨道 ID 重复。');
    ids.add(id);
    const property = t.property;
    if (
      typeof property !== 'string' ||
      !Object.prototype.hasOwnProperty.call(trackKinds, property) ||
      t.kind !== trackKinds[property]
    )
      trackError(path + '.property', '轨道种类与属性不匹配。');
    const requiredField = property === 'affineClip' ? 'controlId' : 'targetId';
    const extraField =
      property === 'pose'
        ? 'pivot'
        : property === 'frameSwap'
          ? 'frameIds'
          : property === 'glowIntensity'
            ? 'glowLayerId'
            : undefined;
    for (const key of ['controlId', 'targetId', 'pivot', 'frameIds', 'glowLayerId']) {
      if (
        key !== requiredField &&
        key !== extraField &&
        Object.prototype.hasOwnProperty.call(t, key)
      )
        trackError(path + '.' + key, '不适用于此轨道。');
    }
    const target =
      property === 'affineClip'
        ? { controlId: assertId(t.controlId, path + '.controlId') }
        : { targetId: layerRef(t.targetId, path + '.targetId') };
    const pivot =
      property === 'pose' && t.pivot !== undefined
        ? t.pivot === 'data-pivot'
          ? t.pivot
          : trackPoint(t.pivot, path + '.pivot')
        : undefined;
    let frameIds: string[] | undefined;
    if (property === 'frameSwap') {
      if (!Array.isArray(t.frameIds) || !t.frameIds.length || t.frameIds.length > MAX_IDS)
        trackError(path + '.frameIds', '须为 1 至 ' + MAX_IDS + ' 个帧层 ID。');
      frameIds = t.frameIds.map((ref, i) => layerRef(ref, path + '.frameIds[' + i + ']'));
      if (new Set(frameIds).size !== frameIds.length)
        trackError(path + '.frameIds', '帧层不可重复。');
    }
    const glowLayerId =
      property === 'glowIntensity' ? layerRef(t.glowLayerId, path + '.glowLayerId') : undefined;
    if (!Array.isArray(t.keys) || !t.keys.length || t.keys.length > TRACK_LIMITS.maxKeysPerTrack)
      trackError(path + '.keys', '关键帧数量超过限制或为空。');
    totalKeys += t.keys.length;
    if (totalKeys > TRACK_LIMITS.maxTotalKeysPerBoard)
      trackError(path + '.keys', '整板关键帧总数超过限制。');
    let previous = -1;
    const discrete = ['visibility', 'frameSwap', 'clipPath', 'mask'].includes(property);
    const keys = t.keys.map((rawKey, index) => {
      const keyPath = path + '.keys[' + index + ']';
      const k = fields(rawKey, keyPath, discrete ? 'atMs value' : 'atMs value ease');
      const atMs = finiteTrackNumber(
        k.atMs,
        keyPath + '.atMs',
        0,
        durationMs ?? Number.MAX_SAFE_INTEGER
      );
      if (atMs <= previous) trackError(keyPath + '.atMs', '须严格递增且不可重复。');
      previous = atMs;
      const valuePath = keyPath + '.value';
      let v = k.value;
      switch (property) {
        case 'pose': {
          const pose = fields(v, valuePath, 'translate rotateDeg scale');
          v = {
            ...(pose.translate !== undefined
              ? { translate: trackPoint(pose.translate, valuePath + '.translate') }
              : {}),
            ...(pose.rotateDeg !== undefined
              ? { rotateDeg: finiteTrackNumber(pose.rotateDeg, valuePath + '.rotateDeg') }
              : {}),
            ...(pose.scale !== undefined
              ? { scale: trackPoint(pose.scale, valuePath + '.scale') }
              : {}),
          };
          break;
        }
        case 'visibility':
          if (typeof v !== 'boolean') trackError(valuePath, '须为布尔值。');
          break;
        case 'frameSwap':
          if (v !== null && (typeof v !== 'string' || !frameIds?.includes(v)))
            trackError(valuePath, '须引用 frameIds 内的帧或为 null。');
          break;
        case 'clipPath':
        case 'mask':
          if (v !== null) v = layerRef(v, valuePath);
          break;
        case 'fill':
        case 'stroke':
          if (typeof v !== 'string' || !/^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v))
            trackError(valuePath, '须为 #RRGGBB 或 #RRGGBBAA sRGB 色值。');
          v = v.toLowerCase();
          break;
        default:
          v = finiteTrackNumber(v, valuePath, 0, 1);
      }
      let ease = k.ease;
      if (ease !== undefined && ease !== 'linear' && ease !== 'hold') {
        const bezier = fields(ease, keyPath + '.ease', 'cubicBezier').cubicBezier;
        if (!Array.isArray(bezier) || bezier.length !== 4)
          trackError(keyPath + '.ease.cubicBezier', '须为 4 个有限数字。');
        ease = {
          cubicBezier: bezier.map((n, i) =>
            finiteTrackNumber(
              n,
              keyPath + '.ease.cubicBezier[' + i + ']',
              i % 2 ? -Infinity : 0,
              i % 2 ? Infinity : 1
            )
          ),
        };
      }
      return { atMs, value: v, ...(ease !== undefined ? { ease } : {}) };
    });
    return {
      id,
      kind: t.kind,
      property,
      ...target,
      keys,
      ...(pivot !== undefined ? { pivot } : {}),
      ...(frameIds ? { frameIds } : {}),
      ...(glowLayerId ? { glowLayerId } : {}),
    } as SvgTimelineTrack;
  });
}

function validateBaked(raw: unknown): SvgBakedMetadata {
  const b = fields(
    raw,
    'baked',
    'profile compilerVersion segmentId startMs endMs loop compiledTrackIds sourceContentHash specHash warnings'
  );
  if (b.profile !== 'web-css' && b.profile !== 'urhox-svg')
    trackError('baked.profile', '输出模式无效。');
  const compilerVersion = finiteTrackNumber(
    b.compilerVersion,
    'baked.compilerVersion',
    1,
    Number.MAX_SAFE_INTEGER
  );
  if (!Number.isInteger(compilerVersion)) trackError('baked.compilerVersion', '须为整数。');
  const startMs = finiteTrackNumber(b.startMs, 'baked.startMs', 0, Number.MAX_SAFE_INTEGER);
  const endMs = finiteTrackNumber(b.endMs, 'baked.endMs', startMs, Number.MAX_SAFE_INTEGER);
  if (
    typeof b.loop !== 'boolean' ||
    !Array.isArray(b.compiledTrackIds) ||
    b.compiledTrackIds.length > TRACK_LIMITS.maxTracksPerBoard
  )
    trackError('baked', '循环或已编译轨道字段无效。');
  const compiledTrackIds = b.compiledTrackIds.map((id, i) =>
    assertId(id, 'baked.compiledTrackIds[' + i + ']')
  );
  if (new Set(compiledTrackIds).size !== compiledTrackIds.length)
    trackError('baked.compiledTrackIds', '轨道 ID 重复。');
  for (const key of ['sourceContentHash', 'specHash'] as const) {
    const value = b[key];
    if (value !== undefined && (typeof value !== 'string' || !/^[0-9a-f]{64}$/.test(value)))
      trackError('baked.' + key, '须为 SHA-256。');
  }
  if (
    b.warnings !== undefined &&
    (!Array.isArray(b.warnings) ||
      b.warnings.length > 128 ||
      b.warnings.some((line) => typeof line !== 'string' || line.length > 1000))
  )
    trackError('baked.warnings', '警告文字超出格式限制。');
  return {
    ...b,
    compilerVersion,
    startMs,
    endMs,
    compiledTrackIds,
    ...(b.segmentId === undefined ? {} : { segmentId: assertId(b.segmentId, 'baked.segmentId') }),
  } as SvgBakedMetadata;
}

function assertId(raw: unknown, label: string): string {
  if (typeof raw !== 'string' || !CONTROL_ID_PATTERN.test(raw.trim())) {
    throw new SvgStoreError(`${label}格式无效。`, 400, 'INVALID_SPEC');
  }
  return raw.trim();
}

function shortText(raw: unknown, label: string, max = 64): string {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new SvgStoreError(`${label}不能为空。`, 400, 'INVALID_SPEC');
  }
  return raw
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, max);
}

function stringList(raw: unknown, label: string): string[] {
  if (!Array.isArray(raw) || raw.length > MAX_IDS) {
    throw new SvgStoreError(
      `${label}必须是长度不超过 ${MAX_IDS} 的字符串数组。`,
      400,
      'INVALID_SPEC'
    );
  }
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string' || !item.trim() || item.length > 128) {
      throw new SvgStoreError(`${label}包含无效的图层标识。`, 400, 'INVALID_SPEC');
    }
    out.push(item.trim());
  }
  return out;
}

function numPair(raw: unknown, label: string): [number, number] | undefined {
  if (raw === undefined) return undefined;
  if (
    !Array.isArray(raw) ||
    raw.length !== 2 ||
    typeof raw[0] !== 'number' ||
    typeof raw[1] !== 'number' ||
    !Number.isFinite(raw[0]) ||
    !Number.isFinite(raw[1])
  ) {
    throw new SvgStoreError(`${label}必须是包含两个有限数字的数组。`, 400, 'INVALID_SPEC');
  }
  return [raw[0], raw[1]];
}

function safeSelector(raw: unknown, fallback: string): string {
  if (raw === undefined) return fallback;
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 120) {
    throw new SvgStoreError('选择器格式无效。', 400, 'INVALID_SPEC');
  }
  const trimmed = raw.trim();
  if (!/^[a-zA-Z0-9_\-[\]="'.,\s#:*]+$/.test(trimmed)) {
    throw new SvgStoreError('选择器包含不允许的字符。', 400, 'INVALID_SPEC');
  }
  return trimmed;
}

function validateBinding(raw: unknown): SvgControlBinding {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new SvgStoreError('控件绑定必须是对象。', 400, 'INVALID_SPEC');
  }
  const obj = raw as Record<string, unknown>;
  const kind = obj.kind;
  if (kind === 'visibility') {
    const mode = obj.mode === 'hide' ? 'hide' : 'show';
    return {
      kind: 'visibility',
      targetIds: stringList(obj.targetIds, 'visibility.targetIds'),
      mode,
    };
  }
  if (kind === 'transform') {
    return {
      kind: 'transform',
      targetIds: stringList(obj.targetIds, 'transform.targetIds'),
      ...(numPair(obj.translateX, 'translateX')
        ? { translateX: numPair(obj.translateX, 'translateX') }
        : {}),
      ...(numPair(obj.translateY, 'translateY')
        ? { translateY: numPair(obj.translateY, 'translateY') }
        : {}),
      ...(numPair(obj.rotate, 'rotate') ? { rotate: numPair(obj.rotate, 'rotate') } : {}),
      ...(numPair(obj.scaleX, 'scaleX') ? { scaleX: numPair(obj.scaleX, 'scaleX') } : {}),
      ...(numPair(obj.scaleY, 'scaleY') ? { scaleY: numPair(obj.scaleY, 'scaleY') } : {}),
      ...(numPair(obj.opacity, 'opacity') ? { opacity: numPair(obj.opacity, 'opacity') } : {}),
      ...(numPair(obj.pivot, 'pivot') ? { pivot: numPair(obj.pivot, 'pivot') } : {}),
    };
  }
  if (kind === 'affine-clip') {
    const crossfadeStart =
      typeof obj.crossfadeStart === 'number' && Number.isFinite(obj.crossfadeStart)
        ? Math.max(0, Math.min(1, obj.crossfadeStart))
        : undefined;
    const crossfadeEnd =
      typeof obj.crossfadeEnd === 'number' && Number.isFinite(obj.crossfadeEnd)
        ? Math.max(0, Math.min(1, obj.crossfadeEnd))
        : undefined;
    return {
      kind: 'affine-clip',
      targetSelector: safeSelector(obj.targetSelector, 'path[data-seal]'),
      ...(typeof obj.crossfadeTargetGroup === 'string' && obj.crossfadeTargetGroup.trim()
        ? { crossfadeTargetGroup: obj.crossfadeTargetGroup.trim().slice(0, 128) }
        : {}),
      ...(typeof obj.crossfadeSuffix === 'string' && obj.crossfadeSuffix.trim()
        ? { crossfadeSuffix: obj.crossfadeSuffix.trim().slice(0, 64) }
        : {}),
      ...(crossfadeStart !== undefined ? { crossfadeStart } : {}),
      ...(crossfadeEnd !== undefined ? { crossfadeEnd } : {}),
      ...(typeof obj.linkedSelectId === 'string' && CONTROL_ID_PATTERN.test(obj.linkedSelectId)
        ? { linkedSelectId: obj.linkedSelectId }
        : {}),
    };
  }
  if (kind === 'pivot-sway') {
    const amplitude =
      typeof obj.amplitude === 'number' && Number.isFinite(obj.amplitude)
        ? Math.max(0.1, Math.min(45, obj.amplitude))
        : undefined;
    const speed =
      typeof obj.speed === 'number' && Number.isFinite(obj.speed)
        ? Math.max(0.1, Math.min(20, obj.speed))
        : undefined;
    return {
      kind: 'pivot-sway',
      targetSelector: safeSelector(obj.targetSelector, '[data-pivot]'),
      ...(amplitude !== undefined ? { amplitude } : {}),
      ...(speed !== undefined ? { speed } : {}),
    };
  }
  if (kind === 'auto-pulse') {
    const targetControlId = assertId(obj.targetControlId, 'auto-pulse.targetControlId');
    const intervalSec =
      typeof obj.intervalSec === 'number' && Number.isFinite(obj.intervalSec)
        ? Math.max(0.4, Math.min(30, obj.intervalSec))
        : undefined;
    const pulseSec =
      typeof obj.pulseSec === 'number' && Number.isFinite(obj.pulseSec)
        ? Math.max(0.08, Math.min(5, obj.pulseSec))
        : undefined;
    return {
      kind: 'auto-pulse',
      targetControlId,
      ...(intervalSec !== undefined ? { intervalSec } : {}),
      ...(pulseSec !== undefined ? { pulseSec } : {}),
    };
  }
  throw new SvgStoreError(`不支持的控件绑定类型：${String(kind)}`, 400, 'INVALID_SPEC');
}

export function validateSvgAssetSpec(raw: unknown): SvgAssetSpec {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new SvgStoreError('SVG 验收配置必须是 JSON 对象。', 400, 'INVALID_SPEC');
  }
  const obj = raw as Record<string, unknown>;
  if (obj.schema !== undefined && obj.schema !== 1) {
    throw new SvgStoreError(
      '不支持的控件配置 schema 版本（仅支持 schema: 1）。',
      400,
      'INVALID_SPEC'
    );
  }
  if (obj.controls !== undefined && !Array.isArray(obj.controls)) {
    throw new SvgStoreError('controls 必须是数组。', 400, 'INVALID_SPEC');
  }
  const rawControls = Array.isArray(obj.controls) ? obj.controls : [];
  const controlLimit = obj.source === 'auto' || obj.source === 'preset' ? 12000 : MAX_CONTROLS;
  if (rawControls.length > controlLimit) {
    throw new SvgStoreError(`验收控件数量不能超过 ${controlLimit}。`, 400, 'INVALID_SPEC');
  }
  const timeline = obj.timeline === undefined ? undefined : validateTimeline(obj.timeline);
  const baked = obj.baked === undefined ? undefined : validateBaked(obj.baked);

  const seenIds = new Set<string>();
  const controls: SvgControlSpec[] = [];
  for (const item of rawControls) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new SvgStoreError('控件定义必须是对象。', 400, 'INVALID_SPEC');
    }
    const c = item as Record<string, unknown>;
    const id = assertId(c.id, '控件 id');
    if (seenIds.has(id)) {
      throw new SvgStoreError(`控件 id 重复：${id}`, 400, 'INVALID_SPEC');
    }
    seenIds.add(id);
    const label = shortText(c.label, `控件 ${id} 的 label`);
    const group =
      typeof c.group === 'string' && c.group.trim() ? shortText(c.group, 'group') : undefined;

    if (c.type === 'select') {
      if (!Array.isArray(c.options) || c.options.length === 0 || c.options.length > MAX_OPTIONS) {
        throw new SvgStoreError(
          `select 控件 ${id} 需要 1–${MAX_OPTIONS} 个选项。`,
          400,
          'INVALID_SPEC'
        );
      }
      const options: SvgSelectOption[] = c.options.map((rawOpt) => {
        if (!rawOpt || typeof rawOpt !== 'object' || Array.isArray(rawOpt)) {
          throw new SvgStoreError(`select 控件 ${id} 存在无效选项。`, 400, 'INVALID_SPEC');
        }
        const opt = rawOpt as Record<string, unknown>;
        return {
          value: shortText(opt.value, 'option.value', 64),
          label: shortText(opt.label, 'option.label', 64),
          ...(opt.showIds !== undefined
            ? { showIds: stringList(opt.showIds, 'option.showIds') }
            : {}),
          ...(opt.hideIds !== undefined
            ? { hideIds: stringList(opt.hideIds, 'option.hideIds') }
            : {}),
          ...(typeof opt.clipOpenness === 'number' && Number.isFinite(opt.clipOpenness)
            ? { clipOpenness: Math.max(0, Math.min(2, opt.clipOpenness)) }
            : {}),
          ...(opt.clipClosed === true ? { clipClosed: true } : {}),
        };
      });
      const defaultValue =
        typeof c.defaultValue === 'string' && options.some((o) => o.value === c.defaultValue)
          ? c.defaultValue
          : options[0].value;
      controls.push({
        id,
        type: 'select',
        label,
        ...(group ? { group } : {}),
        defaultValue,
        options,
        ...(c.managedIds !== undefined
          ? { managedIds: stringList(c.managedIds, 'managedIds') }
          : {}),
      });
      continue;
    }

    if (c.type === 'toggle') {
      const rawBindings = Array.isArray(c.bindings) ? c.bindings : [];
      controls.push({
        id,
        type: 'toggle',
        label,
        ...(group ? { group } : {}),
        defaultValue: c.defaultValue === true,
        bindings: rawBindings.map(validateBinding),
      });
      continue;
    }

    if (c.type === 'slider') {
      const min = typeof c.min === 'number' && Number.isFinite(c.min) ? c.min : 0;
      const max = typeof c.max === 'number' && Number.isFinite(c.max) ? c.max : 100;
      if (max <= min) {
        throw new SvgStoreError(`slider 控件 ${id} 的 max 必须大于 min。`, 400, 'INVALID_SPEC');
      }
      const step =
        typeof c.step === 'number' && Number.isFinite(c.step) && c.step > 0 ? c.step : undefined;
      const defaultValue =
        typeof c.defaultValue === 'number' && Number.isFinite(c.defaultValue)
          ? Math.max(min, Math.min(max, c.defaultValue))
          : min;
      const presets = Array.isArray(c.presets)
        ? c.presets
            .filter(
              (n): n is number =>
                typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max
            )
            .slice(0, 12)
        : undefined;
      const rawBindings = Array.isArray(c.bindings) ? c.bindings : [];
      controls.push({
        id,
        type: 'slider',
        label,
        ...(group ? { group } : {}),
        min,
        max,
        ...(step !== undefined ? { step } : {}),
        ...(typeof c.unit === 'string' && c.unit.trim()
          ? { unit: c.unit.trim().slice(0, 12) }
          : {}),
        defaultValue,
        ...(presets && presets.length > 0 ? { presets } : {}),
        bindings: rawBindings.map(validateBinding),
      });
      continue;
    }

    if (c.type === 'action') {
      const targetSegmentId =
        c.targetSegmentId === undefined
          ? undefined
          : assertId(c.targetSegmentId, 'action.targetSegmentId');
      if (targetSegmentId && !timeline?.segments?.some((s) => s.id === targetSegmentId)) {
        throw new SvgStoreError(`action ${id} 必须引用已声明的时间轴片段。`, 400, 'INVALID_SPEC');
      }
      const pulseMs =
        c.pulseMs === undefined
          ? undefined
          : timelineNumber(c.pulseMs, 'action.pulseMs', 1, Number.MAX_SAFE_INTEGER);
      if (c.bindings !== undefined && !Array.isArray(c.bindings)) {
        throw new SvgStoreError('action.bindings 必须是数组。', 400, 'INVALID_SPEC');
      }
      controls.push({
        id,
        type: 'action',
        label,
        ...(group ? { group } : {}),
        ...(targetSegmentId ? { targetSegmentId } : {}),
        ...(pulseMs !== undefined ? { pulseMs } : {}),
        ...(Array.isArray(c.bindings) ? { bindings: c.bindings.map(validateBinding) } : {}),
      });
      continue;
    }
    throw new SvgStoreError(`不支持的控件类型：${String(c.type)}`, 400, 'INVALID_SPEC');
  }

  let viewPresets: SvgViewPreset[] | undefined;
  if (Array.isArray(obj.viewPresets)) {
    if (obj.viewPresets.length > MAX_VIEW_PRESETS) {
      throw new SvgStoreError(`视角预设数量不能超过 ${MAX_VIEW_PRESETS}。`, 400, 'INVALID_SPEC');
    }
    viewPresets = obj.viewPresets.map((rawPreset) => {
      if (!rawPreset || typeof rawPreset !== 'object' || Array.isArray(rawPreset)) {
        throw new SvgStoreError('视角预设必须是对象。', 400, 'INVALID_SPEC');
      }
      const p = rawPreset as Record<string, unknown>;
      return {
        id: assertId(p.id, 'viewPreset.id'),
        label: shortText(p.label, 'viewPreset.label'),
        ...(typeof p.zoom === 'number' && Number.isFinite(p.zoom)
          ? { zoom: Math.max(0.25, Math.min(4.5, p.zoom)) }
          : {}),
        ...(p.hideLayerIds !== undefined
          ? { hideLayerIds: stringList(p.hideLayerIds, 'viewPreset.hideLayerIds') }
          : {}),
        ...(p.showOnlyLayerIds !== undefined
          ? { showOnlyLayerIds: stringList(p.showOnlyLayerIds, 'viewPreset.showOnlyLayerIds') }
          : {}),
      };
    });
  }

  for (const [index, track] of (timeline?.tracks ?? []).entries()) {
    if (track.property !== 'affineClip') continue;
    const control = controls.find(({ id }) => id === track.controlId);
    if (
      control?.type !== 'slider' ||
      control.bindings.length !== 1 ||
      control.bindings[0].kind !== 'affine-clip'
    )
      trackError(
        'timeline.tracks[' + index + '].controlId',
        '须引用仅含一条 affine-clip 绑定的滑块。'
      );
  }
  const particle = obj.particle === undefined ? undefined : validateSvgParticleSpec(obj.particle);
  return {
    schema: 1,
    source:
      obj.source === 'auto' || obj.source === 'preset'
        ? 'auto'
        : obj.source === 'inline'
          ? 'inline'
          : 'explicit',
    ...(typeof obj.presetId === 'string' && obj.presetId.trim()
      ? { presetId: obj.presetId.trim().slice(0, 64) }
      : {}),
    ...(typeof obj.title === 'string' && obj.title.trim()
      ? { title: shortText(obj.title, 'title') }
      : {}),
    controls,
    ...(timeline ? { timeline } : {}),
    ...(baked ? { baked } : {}),
    ...(viewPresets && viewPresets.length > 0 ? { viewPresets } : {}),
    ...(particle ? { particle } : {}),
  };
}
