import { SvgStoreError } from './model.js';

export { embedSvgSpec, extractInlineSvgSpec, stripInlineSvgSpec } from './svgInfo.js';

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
  return {
    ...(fps !== undefined ? { fps } : {}),
    ...(durationMs !== undefined ? { durationMs } : {}),
    ...(defaultSegmentId ? { defaultSegmentId } : {}),
    ...(segments ? { segments } : {}),
  };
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
    ...(viewPresets && viewPresets.length > 0 ? { viewPresets } : {}),
  };
}
