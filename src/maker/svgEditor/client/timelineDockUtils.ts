import type {
  CubicBezier,
  SvgTimelineTrack,
  TrackEase,
  TransformPoseValue,
} from '../tracksContract.js';
import {
  compileTimelineTracks,
  evaluateCubicBezier,
  sampleCompiledTracks,
} from '../trackSampler.js';

export interface EasePresetOption {
  value: string;
  label: string;
  shortLabel: string;
  ease: TrackEase;
}

export const EASE_OPTIONS: ReadonlyArray<EasePresetOption> = [
  { value: 'linear', label: '线性 Linear', shortLabel: '线性', ease: 'linear' },
  {
    value: 'easeOut',
    label: '缓出 Ease Out',
    shortLabel: '缓出',
    ease: { cubicBezier: [0, 0, 0.2, 1] },
  },
  {
    value: 'ease-in',
    label: '缓入 Ease In',
    shortLabel: '缓入',
    ease: { cubicBezier: [0.4, 0, 1, 1] },
  },
  {
    value: 'ease-in-out',
    label: '缓入缓出',
    shortLabel: '缓入缓出',
    ease: { cubicBezier: [0.4, 0, 0.2, 1] },
  },
  {
    value: 'snappy',
    label: '急停 Snap',
    shortLabel: '急停',
    ease: { cubicBezier: [0.16, 1, 0.3, 1] },
  },
  {
    value: 'overshoot',
    label: '过冲回弹 Overshoot',
    shortLabel: '过冲',
    ease: { cubicBezier: [0.34, 1.56, 0.64, 1] },
  },
  {
    value: 'anticipation',
    label: '预备回弹 Back',
    shortLabel: '预备回弹',
    ease: { cubicBezier: [0.68, -0.55, 0.27, 1.55] },
  },
  {
    value: 'breathe',
    label: '柔和呼吸 Sine',
    shortLabel: '呼吸',
    ease: { cubicBezier: [0.37, 0, 0.63, 1] },
  },
  { value: 'hold', label: '顿帧阶跃 Hold', shortLabel: '阶跃', ease: 'hold' },
];

export const TRACK_PROP_META: Record<
  string,
  { label: string; channel: string; stepped?: boolean; channelLabel: string }
> = {
  pose: { label: '位姿', channel: 'transform', channelLabel: '变换' },
  opacity: { label: '透明度', channel: 'appearance', channelLabel: '外观' },
  visibility: { label: '显隐', channel: 'appearance', stepped: true, channelLabel: '外观' },
  frameSwap: { label: '切帧', channel: 'appearance', stepped: true, channelLabel: '外观' },
  strokeProgress: { label: '进度', channel: 'trimPath', channelLabel: '描边' },
  fill: { label: '填色', channel: 'paint', channelLabel: '色彩' },
  stroke: { label: '描边色', channel: 'paint', channelLabel: '色彩' },
  glowIntensity: { label: '发光', channel: 'paint', channelLabel: '色彩' },
  clipPath: { label: '裁切', channel: 'clipMask', stepped: true, channelLabel: '裁切' },
  mask: { label: '遮罩', channel: 'clipMask', stepped: true, channelLabel: '裁切' },
  affineClip: { label: '仿射裁切', channel: 'clipMask', channelLabel: '裁切' },
};

export interface KeySelectionItem {
  trackId: string;
  keyIndex: number;
}

export function keySelectionId(trackId: string, keyIndex: number): string {
  return `${trackId}::${keyIndex}`;
}

export function isSteppedProperty(property: string): boolean {
  return Boolean(TRACK_PROP_META[property]?.stepped);
}

function cubicMatches(a: CubicBezier, b: CubicBezier): boolean {
  return (
    Math.abs(a[0] - b[0]) < 1e-3 &&
    Math.abs(a[1] - b[1]) < 1e-3 &&
    Math.abs(a[2] - b[2]) < 1e-3 &&
    Math.abs(a[3] - b[3]) < 1e-3
  );
}

export function easeToSelectValue(ease: TrackEase | undefined): string {
  if (!ease || ease === 'linear') return 'linear';
  if (ease === 'hold') return 'hold';
  for (const opt of EASE_OPTIONS) {
    if (typeof opt.ease === 'object' && cubicMatches(ease.cubicBezier, opt.ease.cubicBezier)) {
      return opt.value;
    }
  }
  return 'custom';
}

export function selectValueToTrackEase(value: string): TrackEase | null {
  const found = EASE_OPTIONS.find((opt) => opt.value === value);
  if (!found) return null;
  return typeof found.ease === 'object'
    ? { cubicBezier: [...found.ease.cubicBezier] as [number, number, number, number] }
    : found.ease;
}

export function easeToCubicBezier(ease: TrackEase | undefined): [number, number, number, number] {
  if (!ease || ease === 'linear') return [0.25, 0.25, 0.75, 0.75];
  if (ease === 'hold') return [1, 0, 1, 0];
  return [ease.cubicBezier[0], ease.cubicBezier[1], ease.cubicBezier[2], ease.cubicBezier[3]];
}

export function clampCubicBezier(
  raw: readonly [number, number, number, number]
): [number, number, number, number] {
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const x1 = Math.max(0, Math.min(1, Number.isFinite(raw[0]) ? raw[0] : 0.25));
  const y1 = Math.max(-2, Math.min(3, Number.isFinite(raw[1]) ? raw[1] : 0.25));
  const x2 = Math.max(0, Math.min(1, Number.isFinite(raw[2]) ? raw[2] : 0.75));
  const y2 = Math.max(-2, Math.min(3, Number.isFinite(raw[3]) ? raw[3] : 0.75));
  return [round2(x1), round2(y1), round2(x2), round2(y2)];
}

export function evaluateEaseProgress(ease: TrackEase | undefined, t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  if (!ease || ease === 'linear') return clamped;
  if (ease === 'hold') return clamped >= 1 ? 1 : 0;
  return evaluateCubicBezier(ease.cubicBezier, clamped);
}

export function formatEaseShort(ease: TrackEase | undefined): string {
  if (!ease || ease === 'linear') return 'linear';
  if (ease === 'hold') return 'hold';
  const preset = easeToSelectValue(ease);
  if (preset !== 'custom') {
    return EASE_OPTIONS.find((o) => o.value === preset)?.shortLabel ?? preset;
  }
  return `bezier(${ease.cubicBezier.map((n) => Math.round(n * 100) / 100).join(',')})`;
}

export function chooseRulerStepMs(durationMs: number, timelineWidthPx: number): number {
  const safeDur = Math.max(1, Number.isFinite(durationMs) ? durationMs : 1000);
  const safeWidth = Math.max(240, Number.isFinite(timelineWidthPx) ? timelineWidthPx : 640);
  const pxPerMs = safeWidth / safeDur;
  const minMs = Math.max(10, 76 / Math.max(1e-9, pxPerMs));
  const mag = 10 ** Math.floor(Math.log10(minMs));
  for (const factor of [1, 2, 2.5, 5, 10]) {
    const candidate = Math.round(factor * mag);
    if (candidate >= minMs) return candidate;
  }
  return Math.ceil(minMs);
}

export function chooseRulerTicks(
  durationMs: number,
  timelineWidthPx: number
): { stepMs: number; majorTicks: number[]; minorTicks: number[] } {
  const safeDur = Math.max(1, Number.isFinite(durationMs) ? durationMs : 1000);
  const stepMs = chooseRulerStepMs(safeDur, timelineWidthPx);
  const majorTicks: number[] = [];
  const minorTicks: number[] = [];
  const subCount = stepMs >= 20 ? 4 : 2;
  const minorStep = stepMs / subCount;
  const maxSteps = 200;
  for (let i = 0; i <= maxSteps; i += 1) {
    const ms = i * stepMs;
    if (ms > safeDur + 0.001) break;
    majorTicks.push(Math.round(ms));
    for (let j = 1; j < subCount; j += 1) {
      const subMs = ms + j * minorStep;
      if (subMs < safeDur - 0.001) minorTicks.push(Math.round(subMs));
    }
  }
  return { stepMs, majorTicks, minorTicks };
}

export function formatRulerTick(ms: number, stepMs: number): string {
  if (stepMs >= 60_000) {
    const mins = ms / 60_000;
    return `${Number.isInteger(mins) ? mins : mins.toFixed(1)}m`;
  }
  if (stepMs >= 10_000) {
    const secs = ms / 1000;
    return `${Number.isInteger(secs) ? secs : secs.toFixed(1)}s`;
  }
  return `${Math.round(ms)}ms`;
}

export function formatKeyValueSummary(track: SvgTimelineTrack, value: unknown): string {
  if (track.property === 'pose' && value && typeof value === 'object') {
    const p = value as TransformPoseValue;
    const parts: string[] = [];
    if (p.rotateDeg !== undefined && Math.abs(p.rotateDeg) > 1e-4) {
      parts.push(`rot ${Math.round(p.rotateDeg * 10) / 10}°`);
    }
    if (p.translate && (Math.abs(p.translate[0]) > 1e-4 || Math.abs(p.translate[1]) > 1e-4)) {
      parts.push(
        `pos ${Math.round(p.translate[0] * 10) / 10},${Math.round(p.translate[1] * 10) / 10}`
      );
    }
    if (p.scale && (Math.abs(p.scale[0] - 1) > 1e-4 || Math.abs(p.scale[1] - 1) > 1e-4)) {
      parts.push(
        `scale ${Math.round(p.scale[0] * 100) / 100}×${Math.round(p.scale[1] * 100) / 100}`
      );
    }
    return parts.join(' · ') || '静止 (0)';
  }
  if (typeof value === 'number') return String(Math.round(value * 1000) / 1000);
  if (typeof value === 'boolean') return value ? '显示' : '隐藏';
  if (value === null) return '无';
  return String(value);
}

export function normalizePoseValue(raw: TransformPoseValue): TransformPoseValue {
  const out: TransformPoseValue = {};
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const clampScale = (v: number) => {
    const safe = Number.isFinite(v) ? v : 1;
    // Preserve negative mirror scales (e.g. [-1, 1]) while avoiding singular 0 scale
    const clamped = Math.max(-20, Math.min(20, safe));
    if (Math.abs(clamped) < 0.01) return clamped < 0 ? -0.01 : 0.01;
    return round2(clamped);
  };
  if (raw.translate) {
    const tx = round2(Number.isFinite(raw.translate[0]) ? raw.translate[0] : 0);
    const ty = round2(Number.isFinite(raw.translate[1]) ? raw.translate[1] : 0);
    if (Math.abs(tx) > 1e-4 || Math.abs(ty) > 1e-4) out.translate = [tx, ty];
  }
  if (raw.rotateDeg !== undefined && Number.isFinite(raw.rotateDeg)) {
    const rot = round2(raw.rotateDeg);
    if (Math.abs(rot) > 1e-4) out.rotateDeg = rot;
  }
  if (raw.scale) {
    const sx = clampScale(raw.scale[0]);
    const sy = clampScale(raw.scale[1]);
    if (Math.abs(sx - 1) > 1e-4 || Math.abs(sy - 1) > 1e-4) out.scale = [sx, sy];
  }
  return out;
}

export function restValueForTrack(track: SvgTimelineTrack): unknown {
  switch (track.property) {
    case 'pose':
      return {};
    case 'visibility':
      return true;
    case 'opacity':
      return 1;
    case 'strokeProgress':
      return 1;
    case 'glowIntensity':
      return 0;
    case 'affineClip':
      return 0;
    case 'fill':
      return '#ffffff';
    case 'stroke':
      return '#ffffff';
    case 'frameSwap':
      return track.frameIds[0] ?? null;
    case 'clipPath':
    case 'mask':
      return null;
  }
}

export function sampleValueForTrackAt(track: SvgTimelineTrack, atMs: number): unknown {
  if (!track.keys.length) return restValueForTrack(track);
  const compiled = compileTimelineTracks({ timeline: { tracks: [track] } });
  const sampled = sampleCompiledTracks(compiled, atMs);
  if (track.property === 'affineClip') {
    return sampled.affineClipValues[track.controlId] ?? 0;
  }
  if (track.property === 'frameSwap') {
    return sampled.frameSwaps[track.id]?.activeFrameId ?? null;
  }
  if (track.property === 'glowIntensity') {
    return sampled.glowIntensities[track.id]?.intensity ?? 0;
  }
  const el = sampled.elements[track.targetId];
  if (!el) return restValueForTrack(track);
  switch (track.property) {
    case 'pose':
      return normalizePoseValue(el.deltaTransform ?? {});
    case 'visibility':
      return el.visibility ?? true;
    case 'opacity':
      return el.opacity ?? 1;
    case 'strokeProgress':
      return el.strokeProgress ?? 1;
    case 'fill':
      return el.fill ?? '#ffffff';
    case 'stroke':
      return el.stroke ?? '#ffffff';
    case 'clipPath':
      return el.clipPath ?? null;
    case 'mask':
      return el.mask ?? null;
  }
}

export interface BatchKeyMutationResult {
  ok: boolean;
  selection: KeySelectionItem[];
  conflictReason?: string;
}

function mirrorTrackEase(ease: TrackEase | undefined): TrackEase | undefined {
  if (!ease || ease === 'linear' || ease === 'hold') return ease;
  const [x1, y1, x2, y2] = ease.cubicBezier;
  return {
    cubicBezier: clampCubicBezier([1 - x2, 1 - y2, 1 - x1, 1 - y1]),
  };
}

function sortTrackKeysPreservingPrecision(track: SvgTimelineTrack) {
  track.keys.sort((a, b) => a.atMs - b.atMs);
}

function checkTrackTimestampCollisions(track: SvgTimelineTrack): boolean {
  const sorted = [...track.keys].sort((a, b) => a.atMs - b.atMs);
  for (let i = 1; i < sorted.length; i += 1) {
    if (Math.abs(sorted[i].atMs - sorted[i - 1].atMs) < 1e-6) return true;
  }
  return false;
}

export function shiftSelectedKeys(
  tracks: SvgTimelineTrack[],
  selection: readonly KeySelectionItem[],
  deltaMs: number,
  durationMs: number
): KeySelectionItem[] {
  const res = tryShiftSelectedKeys(tracks, selection, deltaMs, durationMs);
  return res.selection;
}

export function tryShiftSelectedKeys(
  tracks: SvgTimelineTrack[],
  selection: readonly KeySelectionItem[],
  deltaMs: number,
  durationMs: number
): BatchKeyMutationResult {
  const byTrack = new Map<string, Set<number>>();
  let minSel = Infinity;
  let maxSel = -Infinity;
  for (const item of selection) {
    const tr = tracks.find((t) => t.id === item.trackId);
    const k = tr?.keys[item.keyIndex];
    if (!k) continue;
    minSel = Math.min(minSel, k.atMs);
    maxSel = Math.max(maxSel, k.atMs);
    let set = byTrack.get(item.trackId);
    if (!set) {
      set = new Set();
      byTrack.set(item.trackId, set);
    }
    set.add(item.keyIndex);
  }
  if (!byTrack.size) return { ok: false, selection: [] };

  // Clamp delta rigidly across the whole selection so keys never pile up on 0 or durationMs
  const clampedDelta = Math.max(-minSel, Math.min(durationMs - maxSel, Math.round(deltaMs)));
  if (clampedDelta === 0) return { ok: false, selection: [...selection] };

  // Validate zero collision with untouched keys before mutating
  for (const track of tracks) {
    const indices = byTrack.get(track.id);
    if (!indices || !indices.size) continue;
    const proposed = track.keys.map((k, idx) => ({
      atMs: indices.has(idx) ? k.atMs + clampedDelta : k.atMs,
    }));
    proposed.sort((a, b) => a.atMs - b.atMs);
    for (let i = 1; i < proposed.length; i += 1) {
      if (Math.abs(proposed[i].atMs - proposed[i - 1].atMs) < 1e-6) {
        return {
          ok: false,
          selection: [...selection],
          conflictReason: '目标时刻已存在同轨关键帧，已取消平移以避免覆盖',
        };
      }
    }
  }

  const nextSelection: KeySelectionItem[] = [];
  for (const track of tracks) {
    const indices = byTrack.get(track.id);
    if (!indices || !indices.size) continue;
    const movedRefs = new Set<object>();
    for (const idx of indices) {
      const k = track.keys[idx];
      if (!k) continue;
      k.atMs = Math.max(0, Math.min(durationMs, k.atMs + clampedDelta));
      movedRefs.add(k);
    }
    sortTrackKeysPreservingPrecision(track);
    track.keys.forEach((k, idx) => {
      if (movedRefs.has(k)) nextSelection.push({ trackId: track.id, keyIndex: idx });
    });
  }
  return { ok: true, selection: nextSelection };
}

export function stretchSelectedKeys(
  tracks: SvgTimelineTrack[],
  selection: readonly KeySelectionItem[],
  anchorMs: number,
  scaleFactor: number,
  durationMs: number
): KeySelectionItem[] {
  const res = tryStretchSelectedKeys(tracks, selection, anchorMs, scaleFactor, durationMs);
  return res.selection;
}

export function tryStretchSelectedKeys(
  tracks: SvgTimelineTrack[],
  selection: readonly KeySelectionItem[],
  anchorMs: number,
  scaleFactor: number,
  durationMs: number
): BatchKeyMutationResult {
  const safeScale = Math.max(0.05, Math.min(20, Number.isFinite(scaleFactor) ? scaleFactor : 1));
  const byTrack = new Map<string, Set<number>>();
  for (const item of selection) {
    let set = byTrack.get(item.trackId);
    if (!set) {
      set = new Set();
      byTrack.set(item.trackId, set);
    }
    set.add(item.keyIndex);
  }
  if (!byTrack.size) return { ok: false, selection: [] };

  // Validate bounds and collisions across all affected tracks before mutating
  for (const track of tracks) {
    const indices = byTrack.get(track.id);
    if (!indices || !indices.size) continue;
    const proposed = track.keys.map((k, idx) => {
      if (!indices.has(idx)) return k.atMs;
      const nextAt = Math.round(anchorMs + (k.atMs - anchorMs) * safeScale);
      return nextAt;
    });
    if (proposed.some((t) => t < 0 || t > durationMs)) {
      return {
        ok: false,
        selection: [...selection],
        conflictReason: '拉伸结果超出画板总时长，已取消以避免边界堆叠',
      };
    }
    const sorted = [...proposed].sort((a, b) => a - b);
    for (let i = 1; i < sorted.length; i += 1) {
      if (Math.abs(sorted[i] - sorted[i - 1]) < 1e-6) {
        return {
          ok: false,
          selection: [...selection],
          conflictReason: '缩放比例过小导致同轨关键帧重叠，已取消以避免吞帧',
        };
      }
    }
  }

  const nextSelection: KeySelectionItem[] = [];
  for (const track of tracks) {
    const indices = byTrack.get(track.id);
    if (!indices || !indices.size) continue;
    const movedRefs = new Set<object>();
    for (const idx of indices) {
      const k = track.keys[idx];
      if (!k) continue;
      k.atMs = Math.round(anchorMs + (k.atMs - anchorMs) * safeScale);
      movedRefs.add(k);
    }
    sortTrackKeysPreservingPrecision(track);
    track.keys.forEach((k, idx) => {
      if (movedRefs.has(k)) nextSelection.push({ trackId: track.id, keyIndex: idx });
    });
  }
  return { ok: true, selection: nextSelection };
}

export function reverseSelectedKeys(
  tracks: SvgTimelineTrack[],
  selection: readonly KeySelectionItem[]
): KeySelectionItem[] {
  const res = tryReverseSelectedKeys(tracks, selection);
  return res.selection;
}

export function tryReverseSelectedKeys(
  tracks: SvgTimelineTrack[],
  selection: readonly KeySelectionItem[]
): BatchKeyMutationResult {
  const times: number[] = [];
  const byTrack = new Map<string, Set<number>>();
  for (const item of selection) {
    const tr = tracks.find((t) => t.id === item.trackId);
    const k = tr?.keys[item.keyIndex];
    if (!k) continue;
    times.push(k.atMs);
    let set = byTrack.get(item.trackId);
    if (!set) {
      set = new Set();
      byTrack.set(item.trackId, set);
    }
    set.add(item.keyIndex);
  }
  if (times.length < 2) return { ok: false, selection: [...selection] };
  const minMs = Math.min(...times);
  const maxMs = Math.max(...times);
  if (maxMs <= minMs) return { ok: false, selection: [...selection] };

  // Collision check before mutating
  for (const track of tracks) {
    const indices = byTrack.get(track.id);
    if (!indices || !indices.size) continue;
    const proposed = track.keys.map((k, idx) =>
      indices.has(idx) ? minMs + (maxMs - k.atMs) : k.atMs
    );
    proposed.sort((a, b) => a - b);
    for (let i = 1; i < proposed.length; i += 1) {
      if (Math.abs(proposed[i] - proposed[i - 1]) < 1e-6) {
        return {
          ok: false,
          selection: [...selection],
          conflictReason: '倒放后与未选中关键帧时刻重合，已取消以避免吞帧',
        };
      }
    }
  }

  const nextSelection: KeySelectionItem[] = [];
  for (const track of tracks) {
    const indices = byTrack.get(track.id);
    if (!indices || !indices.size) continue;
    const orderedIdx = Array.from(indices).sort((a, b) => a - b);
    const origEases = orderedIdx.map((idx) => {
      const k = track.keys[idx];
      return k && 'ease' in k ? k.ease : undefined;
    });
    const movedRefs = new Set<object>();
    for (const idx of orderedIdx) {
      const k = track.keys[idx];
      if (!k) continue;
      k.atMs = minMs + (maxMs - k.atMs);
      movedRefs.add(k);
    }
    sortTrackKeysPreservingPrecision(track);
    // Transfer and mirror outgoing segment easing onto the reversed outgoing keys
    const reversedOrdered = track.keys.filter((k) => movedRefs.has(k));
    if (!isSteppedProperty(track.property) && reversedOrdered.length >= 2) {
      for (let i = 0; i < reversedOrdered.length - 1; i += 1) {
        const srcSegIdx = orderedIdx.length - 2 - i;
        const mirrored = mirrorTrackEase(origEases[srcSegIdx]);
        const dst = reversedOrdered[i] as { ease?: TrackEase };
        if (mirrored !== undefined) dst.ease = mirrored;
        else delete dst.ease;
      }
    }
    track.keys.forEach((k, idx) => {
      if (movedRefs.has(k)) nextSelection.push({ trackId: track.id, keyIndex: idx });
    });
  }
  return { ok: true, selection: nextSelection };
}

export function applySeamlessLoopToTracks(
  tracks: SvgTimelineTrack[],
  rangeStartMs: number,
  rangeEndMs: number,
  targetTrackIds?: ReadonlySet<string>
): number {
  const start = Math.max(0, Math.round(rangeStartMs));
  const end = Math.max(start + 1, Math.round(rangeEndMs));
  let touched = 0;
  for (const track of tracks) {
    if (targetTrackIds && targetTrackIds.size > 0 && !targetTrackIds.has(track.id)) continue;
    if (!track.keys.length) continue;
    // Sample start boundary value BEFORE mutating so both start & end anchor identically
    const startVal = structuredClone(sampleValueForTrackAt(track, start));
    const existingStart = track.keys.find((k) => Math.abs(k.atMs - start) <= 1e-4);
    if (!existingStart) {
      track.keys.push({ atMs: start, value: structuredClone(startVal) } as never);
    }
    const existingEnd = track.keys.find((k) => Math.abs(k.atMs - end) <= 1e-4);
    if (existingEnd) {
      (existingEnd as { value: unknown }).value = startVal;
      existingEnd.atMs = end;
    } else {
      track.keys.push({ atMs: end, value: startVal } as never);
    }
    sortTrackKeysPreservingPrecision(track);
    if (!checkTrackTimestampCollisions(track)) {
      touched += 1;
    }
  }
  return touched;
}
