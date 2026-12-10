/**
 * Frozen V2 shared contracts for Maker SVG declarative tracks, 2D affine geometry,
 * micro-editing tools, shared headless sampling, SVG Baker, and UrhoX SpriteSheet export.
 *
 * Zero runtime dependencies: safe to import from both Node backend and browser client.
 */

export const TIMELINE_TRACKS_CAPABILITY = 'timelineTracksV1' as const;
export const TRACK_SAMPLER_VERSION = 1 as const;

export const TRACK_LIMITS = {
  maxTracksPerBoard: 96,
  maxKeysPerTrack: 128,
  maxTotalKeysPerBoard: 4096,
  /** Pilot/AI-prompt soft budget for rigid-pose first batch. */
  aiRecommendedMaxLayers: 6,
  aiRecommendedMaxTracksPerLayer: 3,
  aiRecommendedMaxKeysPerSegment: 4,
} as const;

export const TRACK_ERROR_CODES = {
  PROPERTY_CONFLICT: 'TRACK_PROPERTY_CONFLICT',
  PIVOT_REQUIRED: 'TRACK_PIVOT_REQUIRED',
  TARGET_NOT_FOUND: 'TRACK_TARGET_NOT_FOUND',
  UNSUPPORTED_FEATURE: 'TRACK_UNSUPPORTED_FEATURE',
  SOURCE_HASH_MISMATCH: 'TRACK_SOURCE_HASH_MISMATCH',
  MATRIX_SINGULAR: 'MATRIX_SINGULAR',
  REPARENT_UNSAFE: 'REPARENT_UNSAFE',
} as const;

export type TrackErrorCode = (typeof TRACK_ERROR_CODES)[keyof typeof TRACK_ERROR_CODES];

export type Vec2 = readonly [number, number];
export type CubicBezier = readonly [number, number, number, number];
export type TrackEase = 'linear' | 'hold' | { cubicBezier: CubicBezier };

export interface TrackKey<V> {
  atMs: number;
  value: V;
  ease?: TrackEase;
}

export interface HoldTrackKey<V> {
  atMs: number;
  value: V;
}

export interface TrackLaneBase<K extends string, P extends string, V> {
  id: string;
  kind: K;
  targetId: string;
  property: P;
  keys: TrackKey<V>[];
}

export interface DiscreteTrackLaneBase<K extends string, P extends string, V> {
  id: string;
  kind: K;
  targetId: string;
  property: P;
  keys: HoldTrackKey<V>[];
}

export interface TransformPoseValue {
  translate?: Vec2;
  rotateDeg?: number;
  scale?: Vec2;
}

export type SvgTransformPoseTrack = TrackLaneBase<'transform', 'pose', TransformPoseValue> & {
  pivot?: 'data-pivot' | Vec2;
};

export type SvgVisibilityTrack = DiscreteTrackLaneBase<'appearance', 'visibility', boolean>;
export type SvgOpacityTrack = TrackLaneBase<'appearance', 'opacity', number>;
export type SvgFrameSwapTrack = DiscreteTrackLaneBase<'appearance', 'frameSwap', string | null> & {
  frameIds: string[];
};

export type SvgStrokeProgressTrack = TrackLaneBase<'trimPath', 'strokeProgress', number>;

export type SvgPaintColorTrack = TrackLaneBase<'paint', 'fill' | 'stroke', string>;
export type SvgGlowIntensityTrack = TrackLaneBase<'paint', 'glowIntensity', number> & {
  glowLayerId: string;
};

export type SvgClipMaskRefTrack = DiscreteTrackLaneBase<
  'clipMask',
  'clipPath' | 'mask',
  string | null
>;
export type SvgAffineClipTrack = Omit<
  TrackLaneBase<'clipMask', 'affineClip', number>,
  'targetId'
> & {
  controlId: string;
};

export type SvgTimelineTrack =
  | SvgTransformPoseTrack
  | SvgVisibilityTrack
  | SvgOpacityTrack
  | SvgFrameSwapTrack
  | SvgStrokeProgressTrack
  | SvgPaintColorTrack
  | SvgGlowIntensityTrack
  | SvgClipMaskRefTrack
  | SvgAffineClipTrack;

export type SvgAnimationLoopMode = 'loop' | 'once' | 'hold';

export interface SvgAnimationClip {
  id: string;
  label: string;
  durationMs: number;
  fps?: number;
  loop?: SvgAnimationLoopMode;
  /** Linked legacy segment. Without explicit clip tracks, it uses the board's global tracks. */
  segmentId?: string;
  controlOverrides?: Record<string, string | number | boolean>;
  tracks?: SvgTimelineTrack[];
}

export interface ResolvedAnimationTimeline {
  animations: SvgAnimationClip[];
  activeClip?: SvgAnimationClip;
  activeAnimationId?: string;
  timelineSpec?: {
    fps?: number;
    durationMs?: number;
    defaultSegmentId?: string;
    segments?: Array<{
      id: string;
      label: string;
      startMs: number;
      endMs: number;
      loop?: boolean;
      nextSegmentId?: string;
    }>;
    tracks?: SvgTimelineTrack[];
    defaultAnimationId?: string;
    animations?: SvgAnimationClip[];
  };
  tracks: SvgTimelineTrack[];
  durationMs?: number;
  fps?: number;
  loopMode?: SvgAnimationLoopMode;
  isMultiClip: boolean;
}

export function resolveActiveAnimationTimeline(
  spec?: {
    timeline?: {
      fps?: number;
      durationMs?: number;
      defaultSegmentId?: string;
      segments?: Array<{
        id: string;
        label: string;
        startMs: number;
        endMs: number;
        loop?: boolean;
        nextSegmentId?: string;
      }>;
      tracks?: SvgTimelineTrack[];
      defaultAnimationId?: string;
      animations?: SvgAnimationClip[];
    };
  },
  requestedAnimationId?: string | null
): ResolvedAnimationTimeline {
  const tl = spec?.timeline;
  const animations = tl?.animations ?? [];
  if (animations.length > 0) {
    const activeClip =
      (requestedAnimationId ? animations.find((a) => a.id === requestedAnimationId) : undefined) ??
      (tl?.defaultAnimationId
        ? animations.find((a) => a.id === tl.defaultAnimationId)
        : undefined) ??
      animations[0];
    const fps = activeClip.fps ?? tl?.fps;
    const loopMode: SvgAnimationLoopMode = activeClip.loop ?? 'loop';
    const linkedSegment = activeClip.segmentId
      ? tl?.segments?.find((s) => s.id === activeClip.segmentId)
      : undefined;
    const tracks = activeClip.tracks ?? (linkedSegment ? tl?.tracks : undefined) ?? [];
    const effectiveSpec = {
      fps,
      durationMs: linkedSegment ? tl?.durationMs : activeClip.durationMs,
      ...(linkedSegment
        ? {
            segments: tl?.segments,
            defaultSegmentId: linkedSegment.id,
          }
        : {}),
      tracks,
      defaultAnimationId: activeClip.id,
      animations,
    };
    return {
      animations,
      activeClip,
      activeAnimationId: activeClip.id,
      timelineSpec: effectiveSpec,
      tracks,
      durationMs: activeClip.durationMs,
      fps,
      loopMode,
      isMultiClip: true,
    };
  }
  return {
    animations: [],
    activeClip: undefined,
    activeAnimationId: undefined,
    timelineSpec: tl,
    tracks: tl?.tracks ?? [],
    durationMs: tl?.durationMs,
    fps: tl?.fps,
    loopMode: undefined,
    isMultiClip: false,
  };
}

export type SvgBakedProfile = 'web-css' | 'urhox-svg';

export interface SvgBakedMetadata {
  profile: SvgBakedProfile;
  compilerVersion: number;
  segmentId?: string;
  startMs: number;
  endMs: number;
  loop: boolean;
  compiledTrackIds: string[];
  sourceContentHash?: string;
  specHash?: string;
  warnings?: string[];
}

/**
 * 2D column-vector affine matrix:
 * | a c e |   | x |   | a*x + c*y + e |
 * | b d f | * | y | = | b*x + d*y + f |
 * | 0 0 1 |   | 1 |   |       1       |
 */
export interface AffineMatrix2D {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

export interface Rect2D {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type GeometryBasis = 'exact' | 'approximate' | 'unavailable';

export interface SvgLayerGeometryAnchor {
  id: string;
  scopedId?: string;
  tag: string;
  parentId?: string;
  siblingIndex: number;
  prevSiblingId?: string;
  nextSiblingId?: string;
  bboxLocal?: Rect2D;
  bboxRoot?: Rect2D;
  localToParent: AffineMatrix2D;
  parentToRoot: AffineMatrix2D;
  localToRoot: AffineMatrix2D;
  pivotLocal?: Vec2;
  pivotRoot?: Vec2;
  boundsSource: 'geometry' | 'envelope' | 'rendered' | 'none';
  basis: GeometryBasis;
  basisReason?: string;
}

export interface SetPivotEdit {
  layerId: string;
  /** Pass null to explicitly clear data-pivot. */
  point: Vec2 | null;
  space?: 'local' | 'root';
}

export interface SetPivotsRequest {
  edits: SetPivotEdit[];
  expectedRevision?: number;
  baseContentHash?: string;
}

export interface SetPivotChange {
  layerId: string;
  previousLocal?: Vec2 | null;
  nextLocal?: Vec2 | null;
  nextRoot?: Vec2 | null;
  bboxLocal?: Rect2D;
  bboxRoot?: Rect2D;
}

export interface ReparentWrapSpec {
  id: string;
  label?: string;
  siblings?: string[];
}

export interface ReparentLayerRequest {
  layerId: string;
  parentId?: string;
  wrap?: ReparentWrapSpec;
  beforeId?: string;
  afterId?: string;
  expectedRevision?: number;
  baseContentHash?: string;
  dryRun?: boolean;
  allowOrderChange?: boolean;
}

export interface ReparentLayerResult {
  dryRun: boolean;
  layerId: string;
  previousParentId?: string;
  nextParentId: string;
  compensationMatrix?: AffineMatrix2D;
  usedWrapper?: boolean;
  beforeRootBbox?: Rect2D;
  afterRootBbox?: Rect2D;
  warnings: string[];
  revision?: number;
  contentHash?: string;
  undoPath?: string;
}

export interface TrackSampledElementPose {
  targetId: string;
  /** Effective delta matrix D = T(translate) * T(p) * R(rot) * S(scale) * T(-p). */
  deltaTransform?: TransformPoseValue;
  pivot?: Vec2;
  visibility?: boolean;
  opacity?: number;
  strokeProgress?: number;
  fill?: string;
  stroke?: string;
  clipPath?: string | null;
  mask?: string | null;
}

export interface TrackSampleResult {
  atMs: number;
  elements: Record<string, TrackSampledElementPose>;
  affineClipValues: Record<string, number>;
  frameSwaps: Record<
    string,
    { containerId: string; frameIds: string[]; activeFrameId: string | null }
  >;
  glowIntensities: Record<string, { targetId: string; glowLayerId: string; intensity: number }>;
}

export interface BakeSvgOptions {
  profile: SvgBakedProfile;
  segmentId?: string;
  controlValues?: Record<string, string | number | boolean>;
  includeMetadata?: boolean;
}

export interface BakeSvgResult {
  svg: string;
  metadata: SvgBakedMetadata;
  diagnostics: Array<{
    severity: 'warning' | 'error';
    code: string;
    message: string;
    targetId?: string;
  }>;
}

export interface UrhoXSpriteExportOptions {
  segmentIds?: string[];
  fps?: number;
  width?: number;
  height?: number;
  padding?: number;
  pivot?: { x: number; y: number };
  assetName?: string;
  writeMeta?: boolean;
}
