import type { SvgAssetSpec } from './controls.js';
import type { SvgVideoGenerationMeta, SvgVideoSlotDraft } from './videoContract.js';
import type {
  SvgImageCropRect,
  SvgImageDeliveryState,
  SvgImageExecutionState,
  SvgImageOperation,
  SvgImageOutpaintPads,
  SvgImageProviderKind,
  SvgImageReferenceSnapshot,
  SvgImageRegionMask,
  SvgImageSlotDraft,
} from './imageContract.js';
import type { SvgSandboxSpec } from './sandbox.js';

export const SVG_CANVAS_SCHEMA = 1;
export const SVG_CANVAS_JSON_LIMIT = 32 * 1024 * 1024;
export const MAX_SVG_CANVAS_NODES = 240;
export const MAX_SVG_CANVAS_ITEMS = 500;
export const MAX_SVG_CANVAS_EDGES = 400;
export const MAX_SVG_TITLE_LENGTH = 120;

export interface SvgWorldRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SvgCanvasItemBase {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color?: string;
  groupId?: string;
  locked?: boolean;
}

export interface SvgFrameItem extends SvgCanvasItemBase {
  type: 'frame';
  title: string;
}

export interface SvgTextItem extends SvgCanvasItemBase {
  type: 'text';
  text: string;
  fontSize?: number;
}

export interface SvgNoteItem extends SvgCanvasItemBase {
  type: 'note';
  text: string;
}

export interface SvgPenItem extends SvgCanvasItemBase {
  type: 'pen';
  points: Array<[number, number]>;
  strokeWidth?: number;
}

export const SVG_ARROW_STYLES = ['open', 'filled', 'double', 'dashed', 'line'] as const;
export type SvgArrowStyle = (typeof SVG_ARROW_STYLES)[number];

export interface SvgArrowItem extends SvgCanvasItemBase {
  type: 'arrow';
  from: [number, number];
  to: [number, number];
  strokeWidth?: number;
  label?: string;
  style?: SvgArrowStyle;
}

export interface SvgRectangleItem extends SvgCanvasItemBase {
  type: 'rectangle';
  strokeWidth?: number;
}

export const SVG_REVIEW_STATUSES = ['open', 'revised', 'approved'] as const;
export type SvgReviewStatus = (typeof SVG_REVIEW_STATUSES)[number];

export const SVG_REVIEW_MODES = ['in-place', 'branch'] as const;
export type SvgReviewMode = (typeof SVG_REVIEW_MODES)[number];

export const SVG_ASSET_KINDS = [
  'general',
  'interactive-object',
  'character',
  'prop',
  'ui',
  'scene',
  'vfx',
  'icon',
] as const;
export type SvgAssetKind = (typeof SVG_ASSET_KINDS)[number];

export function normalizeSvgTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return [
    ...new Set(
      raw
        .filter((tag): tag is string => typeof tag === 'string')
        .map((tag) => tag.trim().slice(0, 48))
        .filter(Boolean)
    ),
  ].slice(0, 16);
}

export interface SvgTimelineReviewTarget {
  trackIds: string[];
  animationId?: string;
  animationLabel?: string;
  atMs?: number;
  rangeMs?: [number, number];
  segmentId?: string;
  intent?: string;
}

export interface SvgStampReview {
  targetNodeId: string;
  status: SvgReviewStatus;
  mode: SvgReviewMode;
  comment?: string;
  tags?: string[];
  relPoint?: [number, number];
  hitLayerId?: string;
  hitLayerLabel?: string;
  timelineTarget?: SvgTimelineReviewTarget;
  round: number;
  resolvedByNodeId?: string;
  resolutionSummary?: string;
  revisedAtRevision?: number;
  updatedAt?: string;
}

export interface SvgStampItem extends SvgCanvasItemBase {
  type: 'stamp';
  stampId: string;
  label: string;
  rotation?: number;
  review?: SvgStampReview;
}

export type SvgMediaKind = 'svg' | 'image' | 'sandbox' | 'video';

export interface SvgImageAdjustments {
  brightness?: number;
  contrast?: number;
  saturate?: number;
  hueRotate?: number;
  flipX?: boolean;
  flipY?: boolean;
  rotateDeg?: 0 | 90 | 180 | 270;
  backdrop?: 'none' | 'checker' | 'dark' | 'light';
}

export interface SvgImageGenerationMeta {
  prompt?: string;
  negativePrompt?: string;
  provider?: SvgImageProviderKind;
  model?: string;
  aspectRatio?: string;
  operation?: SvgImageOperation;
  sourceItemId?: string;
  agentId?: string;
  maskBbox?: SvgImageCropRect;
  startedAt?: string;
  updatedAt?: string;
  error?: string;
  attemptId?: string;
  jobId?: string;
  requestId?: string;
  batchId?: string;
  batchIndex?: number;
  batchSize?: number;
  quality?: string;
  targetSize?: string;
  transparent?: boolean;
  providerFingerprint?: string;
  refs?: SvgImageReferenceSnapshot[];
  regionMask?: SvgImageRegionMask;
  outpaint?: SvgImageOutpaintPads;
  executionState?: SvgImageExecutionState;
  deliveryState?: SvgImageDeliveryState;
  recoverable?: boolean;
  stopWaiting?: boolean;
}

export interface SvgImageItem extends SvgCanvasItemBase {
  type: 'image';
  imagePath: string;
  name?: string;
  naturalWidth: number;
  naturalHeight: number;
  opacity?: number;
  status?: 'ready' | 'generating' | 'failed' | 'stopped';
  assetHash?: string;
  crop?: SvgImageCropRect;
  slotDraft?: SvgImageSlotDraft;
  adjustments?: SvgImageAdjustments;
  generation?: SvgImageGenerationMeta;
  mutationRevision?: number;
}

export interface SvgSandboxItem extends SvgCanvasItemBase {
  type: 'sandbox';
  spec: SvgSandboxSpec;
}

export interface SvgVideoItem extends SvgCanvasItemBase {
  type: 'video';
  videoPath: string;
  posterPath?: string;
  name?: string;
  naturalWidth: number;
  naturalHeight: number;
  durationSec?: number;
  muted?: boolean;
  loop?: boolean;
  status?: 'ready' | 'generating' | 'failed' | 'stopped';
  assetHash?: string;
  slotDraft?: SvgVideoSlotDraft;
  generation?: SvgVideoGenerationMeta;
  mutationRevision?: number;
}

export type SvgCanvasItem =
  | SvgFrameItem
  | SvgTextItem
  | SvgNoteItem
  | SvgPenItem
  | SvgArrowItem
  | SvgRectangleItem
  | SvgStampItem
  | SvgImageItem
  | SvgVideoItem
  | SvgSandboxItem;

export interface SvgCanvasGroup {
  id: string;
  name: string;
  color?: string;
  collapsed?: boolean;
  locked?: boolean;
}

export interface SvgViewBox {
  minX: number;
  minY: number;
  width: number;
  height: number;
}

export interface SvgLayerSummary {
  id: string;
  /** Full assembly-scoped path key (`slot1::slot2::origId`) when inside an assembly slot. */
  scopedId?: string;
  label?: string;
  parentId?: string;
  /** Full assembly-scoped parent key when inside an assembly slot. */
  parentScopedId?: string;
  tag: string;
  depth: number;
  hasPivot?: boolean;
  pivot?: [number, number];
  hasSeal?: boolean;
  initialHidden?: boolean;
  bbox?: SvgWorldRect;
}

export type SvgArtboardKind = 'static' | 'layered' | 'interactive' | 'assembly';

export type SvgBlendMode = 'normal' | 'multiply' | 'screen' | 'overlay' | 'darken' | 'lighten';

export interface SvgAssemblyPartGroup {
  id: string;
  name: string;
  x?: number;
  y?: number;
  scale?: number;
  rotation?: number;
  opacity?: number;
  blendMode?: SvgBlendMode;
  visible?: boolean;
  locked?: boolean;
  collapsed?: boolean;
}

export interface SvgAssemblyPart {
  id: string;
  label?: string;
  sourceNodeId: string;
  groupId?: string;
  x: number;
  y: number;
  scale?: number;
  rotation?: number;
  opacity?: number;
  blendMode?: SvgBlendMode;
  visible?: boolean;
  locked?: boolean;
  flipX?: boolean;
}

export interface SvgAssemblyConfig {
  width: number;
  height: number;
  parts: SvgAssemblyPart[];
  groups?: SvgAssemblyPartGroup[];
}

export interface SvgCapabilities {
  kind: SvgArtboardKind;
  hasLayers: boolean;
  hasPivots: boolean;
  hasAffineClip: boolean;
  hasControls: boolean;
  pivotCount: number;
  sealCount: number;
  controlCount: number;
  partCount?: number;
  hasAnimation?: boolean;
  animationCount?: number;
  specOrigin?: 'explicit' | 'inline' | 'auto' | 'none';
  hasAutoControls?: boolean;
  hiddenLayerCount?: number;
  hasTracks?: boolean;
  trackCount?: number;
  timelineTracksV1?: boolean;
}

export interface SvgLinkedAnnotation {
  itemId: string;
  itemType: 'note' | 'arrow' | 'rectangle' | 'stamp' | 'text' | 'pen';
  targetNodeId: string;
  distancePx: number;
  summary: string;
}

export interface SvgQaIssue {
  level: 'error' | 'warn';
  code: string;
  message: string;
  targetId?: string;
}

export interface SvgQaSummary {
  status: 'pass' | 'warn' | 'fail';
  errorCount: number;
  warnCount: number;
  issues: SvgQaIssue[];
}

export const SVG_EDGE_SIDES = ['left', 'right', 'top', 'bottom'] as const;
export type SvgEdgeSide = (typeof SVG_EDGE_SIDES)[number];

export interface SvgCanvasEdge {
  id: string;
  fromId: string;
  toId: string;
  fromSide?: SvgEdgeSide;
  toSide?: SvgEdgeSide;
  label?: string;
  kind?: 'reference' | 'derived' | 'flow';
  order?: number;
}

export const SVG_VALIDATION_PROFILES = ['static', 'layered', 'rigged', 'animated'] as const;
export type SvgValidationProfile = (typeof SVG_VALIDATION_PROFILES)[number];

export interface SvgDeliveryReadiness {
  mountedOnCanvas: boolean;
  layerCount: number;
  hasSemanticLayers: boolean;
  controlCount: number;
  pivotCount: number;
  hasTimelineSegments: boolean;
  hasAnimation: boolean;
  motionVerified?: boolean;
  motionPixelDiffRatio?: number;
}

export interface SvgCanvasSelectionState {
  canvasId: string;
  updatedAt: string;
  selectedNodeIds: string[];
  selectedItemIds: string[];
  selectedLayerId?: string | null;
  selectedFrameId?: string | null;
  viewport?: SvgWorldRect;
}

export const SVG_REPAIR_PHASES = ['begin', 'complete', 'cancel', 'fail'] as const;

export type SvgArtboardWorkStatus = 'repairing' | 'review' | 'failed';

export interface SvgPendingReviewAnnotation {
  itemId: string;
  itemType: SvgLinkedAnnotation['itemType'];
  summary: string;
  relBounds?: SvgWorldRect;
  hitLayerIds?: string[];
}

export interface SvgPendingReviewSummary {
  reviewId: string;
  stampId: string;
  label: string;
  targetNodeId: string;
  targetNodeTitle: string;
  status: SvgReviewStatus;
  mode: SvgReviewMode;
  round: number;
  comment?: string;
  tags?: string[];
  relPoint?: [number, number];
  hitLayerId?: string;
  hitLayerLabel?: string;
  timelineTarget?: SvgTimelineReviewTarget;
  resolvedByNodeId?: string;
  resolutionSummary?: string;
  annotations?: SvgPendingReviewAnnotation[];
}

export interface SvgArtboardRepairTask {
  id: string;
  baseContentHash: string;
  /** A layer patch changed the baseline after the repair began. */
  requiresBaseConfirmation?: true;
  previousStatus?: 'review' | 'failed';
  summary?: string;
  reviewId?: string;
  /** Review round at the time this repair began. */
  reviewRound?: number;
}

export interface SvgArtboardRepairRequest {
  phase: (typeof SVG_REPAIR_PHASES)[number];
  baseContentHash?: string;
  taskId?: string;
  summary?: string;
  reviewId?: string;
}

export type SvgArtboardActivityKind =
  | 'generate'
  | 'repair'
  | 'patch_layer'
  | 'update_spec'
  | 'compose'
  | 'deliver'
  | 'import';

export interface SvgArtboardActivity {
  kind: SvgArtboardActivityKind;
  label: string;
  status: 'done' | 'failed' | 'cancelled';
  at: string;
  revision: number;
  detail?: string;
}

export interface SvgArtboardNode {
  id: string;
  type: 'svg';
  title: string;
  x: number;
  y: number;
  width: number;
  height: number;
  svgPath: string;
  sourceAssetPath?: string;
  deliveredAssetPath?: string;
  viewBox: SvgViewBox;
  byteSize: number;
  contentHash: string;
  /** The board is reserved for a pending SVG generation. Cleared by completion or cancellation. */
  generationPending?: true;
  agentId?: string;
  mutationRevision?: number;
  /** Review stamp item ID linked to a pending branch reservation; cleared on complete/cancel. */
  pendingReviewId?: string;
  /** Review round at the time this branch was reserved. */
  pendingReviewRound?: number;
  /** Optional asset kind recorded on reservation to tailor completion quality hints. */
  assetKind?: SvgAssetKind;
  tags?: string[];
  workStatus?: SvgArtboardWorkStatus;
  repairTask?: SvgArtboardRepairTask;
  lastActivity?: SvgArtboardActivity;
  /** Milliseconds on the animation timeline, or automatic when unset. */
  coverTimeMs?: number | null;
  /** Optional frozen base SVG contentHash; independent of node.locked. */
  baseFrozenHash?: string | null;
  layers?: SvgLayerSummary[];
  capabilities?: SvgCapabilities;
  qa?: SvgQaSummary;
  spec?: SvgAssetSpec;
  assembly?: SvgAssemblyConfig;
  groupId?: string;
  locked?: boolean;
}

export interface SvgCanvasCamera {
  left: number;
  top: number;
  scale: number;
}

export interface SvgCanvasGuide {
  id: string;
  axis: 'x' | 'y';
  position: number;
}

export interface SvgCanvasDocument {
  schema: 1;
  id: string;
  title: string;
  revision: number;
  updatedAt: string;
  camera: SvgCanvasCamera;
  nodes: SvgArtboardNode[];
  /** Retain subsequent user edits after the one-time 0.0.44 tutorial repair. */
  tutorialReferencesRestored?: true;
  /** Server-owned content versions for installed iframe plugins. */
  pluginVersions?: Record<string, string>;
  items?: SvgCanvasItem[];
  groups?: SvgCanvasGroup[];
  edges?: SvgCanvasEdge[];
  guides?: SvgCanvasGuide[];
  /** Unified bottom-to-top visual stacking order across SVG artboards and non-frame canvas items. */
  zOrder?: string[];
}

export interface SvgCanvasSummary {
  id: string;
  title: string;
  revision: number;
  nodeCount: number;
  updatedAt: string;
}

export interface ProjectSvgEntry {
  path: string;
  name: string;
  byteSize: number;
  updatedAt: string;
}

export class SvgStoreError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(
    message: string,
    status = 400,
    code = 'BAD_REQUEST',
    readonly details?: object
  ) {
    super(message);
    this.name = 'SvgStoreError';
    this.status = status;
    this.code = code;
  }
}

export function sanitizeSvgTitle(raw: unknown, fallback = '未命名画布'): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[\r\n\t]+/g, ' ').trim();
  if (!cleaned) return fallback;
  return cleaned.slice(0, MAX_SVG_TITLE_LENGTH);
}

export function normalizeCamera(raw: unknown): SvgCanvasCamera {
  const input = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const left = typeof input.left === 'number' && Number.isFinite(input.left) ? input.left : 0;
  const top = typeof input.top === 'number' && Number.isFinite(input.top) ? input.top : 0;
  const scaleRaw =
    typeof input.scale === 'number' && Number.isFinite(input.scale) ? input.scale : 1;
  const scale = Math.min(4, Math.max(0.25, scaleRaw));
  return { left, top, scale };
}

export function emptySvgCanvas(id: string, title?: string): SvgCanvasDocument {
  return {
    schema: SVG_CANVAS_SCHEMA,
    id,
    title: sanitizeSvgTitle(title, '未命名画布'),
    revision: 1,
    updatedAt: new Date().toISOString(),
    camera: { left: 0, top: 0, scale: 1 },
    nodes: [],
  };
}
