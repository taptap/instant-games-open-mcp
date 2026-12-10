import {
  SVG_IMAGE_DELIVERY_STATES,
  SVG_IMAGE_EXECUTION_STATES,
  SVG_IMAGE_OPERATIONS,
  SVG_IMAGE_PROVIDERS,
  SVG_IMAGE_REFERENCE_ROLES,
  type SvgImageCropRect,
  type SvgImageOutpaintPads,
  type SvgImageReferenceSnapshot,
  type SvgImageRegionMask,
  type SvgImageSlotDraft,
} from './imageContract.js';
import {
  MAX_SVG_CANVAS_ITEMS,
  type SvgCanvasDocument,
  type SvgImageItem,
  type SvgImageGenerationMeta,
  type SvgImageAdjustments,
} from './model.js';
import { REVIEW_ITEM_ID, reviewText } from './reviews.js';

export const SAFE_IMAGE_NAME_PATTERN = /^[a-zA-Z0-9_-]{4,64}\.(png|jpg|jpeg|webp|gif)$/i;
export const IMAGE_ARTIFACT_ID_PATTERN =
  /^(?:mask|annotated|outpaint)_[a-f0-9]{32}\.(?:png|jpg|webp|gif)$/;

function record(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === 'object' && !Array.isArray(value))
    return value as Record<string, unknown>;
}

function itemId(value: unknown): string | undefined {
  if (typeof value === 'string' && REVIEW_ITEM_ID.test(value)) return value;
}

function boundedNumber(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

function boundedInteger(value: unknown, min: number, max: number): number | undefined {
  if (boundedNumber(value, min, max) && Number.isInteger(value)) return value;
}

function aspectRatio(value: unknown): string | undefined {
  if (typeof value === 'string' && /^(?:[1-9]|[1-9]\d):(?:[1-9]|[1-9]\d)$/.test(value))
    return value;
}

function timestamp(value: unknown): string | undefined {
  if (typeof value === 'string' && value.length <= 64 && Number.isFinite(Date.parse(value)))
    return new Date(value).toISOString();
}

export function normalizeImageAssetHash(value: unknown): string | undefined {
  if (typeof value === 'string' && /^[a-f\d]{64}$/i.test(value)) return value.toLowerCase();
}

export function normalizeImageCrop(value: unknown): SvgImageCropRect | undefined {
  const { x, y, width, height } = record(value) ?? {};
  const limit = 32768;
  if (
    boundedNumber(x, 0, limit) &&
    boundedNumber(y, 0, limit) &&
    boundedNumber(width, Number.MIN_VALUE, limit) &&
    boundedNumber(height, Number.MIN_VALUE, limit) &&
    x + width <= limit &&
    y + height <= limit
  )
    return { x, y, width, height };
}

export function normalizeImageOutpaint(value: unknown): SvgImageOutpaintPads | undefined {
  const raw = record(value);
  if (!raw) return;
  const top = boundedInteger(raw.top, 0, 8192);
  const right = boundedInteger(raw.right, 0, 8192);
  const bottom = boundedInteger(raw.bottom, 0, 8192);
  const left = boundedInteger(raw.left, 0, 8192);
  if (top === undefined || right === undefined || bottom === undefined || left === undefined)
    return;
  const targetAspectRatio = aspectRatio(raw.targetAspectRatio);
  return { top, right, bottom, left, ...(targetAspectRatio ? { targetAspectRatio } : {}) };
}

export function normalizeImageRegionMask(value: unknown): SvgImageRegionMask | undefined {
  const raw = record(value);
  const bbox = normalizeImageCrop(raw?.bbox);
  if (!raw || !bbox) return;
  const sourceWidth = boundedInteger(raw.sourceWidth, 1, 32768);
  const sourceHeight = boundedInteger(raw.sourceHeight, 1, 32768);
  if (
    (sourceWidth && bbox.x + bbox.width > sourceWidth) ||
    (sourceHeight && bbox.y + bbox.height > sourceHeight)
  )
    return;
  const region: SvgImageRegionMask = { bbox };
  for (const key of ['maskArtifactId', 'annotatedArtifactId'] as const) {
    const id = raw[key];
    if (typeof id === 'string' && IMAGE_ARTIFACT_ID_PATTERN.test(id)) region[key] = id;
  }
  const polygonCount = boundedInteger(raw.polygonCount, 0, 10_000);
  if (polygonCount !== undefined) region.polygonCount = polygonCount;
  const mode = (['native-mask', 'region-annotated', 'bbox-prompt'] as const).find(
    (entry) => entry === raw.mode
  );
  if (mode) region.mode = mode;
  if (sourceWidth) region.sourceWidth = sourceWidth;
  if (sourceHeight) region.sourceHeight = sourceHeight;
  return region;
}

export function normalizeImageReferences(value: unknown): SvgImageReferenceSnapshot[] | undefined {
  if (!Array.isArray(value) || value.length > MAX_SVG_CANVAS_ITEMS) return;
  const refs: SvgImageReferenceSnapshot[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    const raw = record(entry);
    if (!raw) continue;
    const id = itemId(raw.itemId);
    const order = boundedInteger(raw.order, 0, MAX_SVG_CANVAS_ITEMS - 1);
    const role = SVG_IMAGE_REFERENCE_ROLES.find((entry) => entry === raw.role);
    if (!id || order === undefined || !role || seen.has(id)) continue;
    seen.add(id);
    const imagePath =
      typeof raw.imagePath === 'string' && SAFE_IMAGE_NAME_PATTERN.test(raw.imagePath)
        ? raw.imagePath
        : undefined;
    const assetHash = normalizeImageAssetHash(raw.assetHash);
    const naturalWidth = boundedInteger(raw.naturalWidth, 1, 16384);
    const naturalHeight = boundedInteger(raw.naturalHeight, 1, 16384);
    const crop = normalizeImageCrop(raw.crop);
    refs.push({
      itemId: id,
      order,
      role,
      ...(imagePath ? { imagePath } : {}),
      ...(assetHash ? { assetHash } : {}),
      ...(naturalWidth ? { naturalWidth } : {}),
      ...(naturalHeight ? { naturalHeight } : {}),
      ...(crop ? { crop } : {}),
    });
  }
  return refs.sort((a, b) => a.order - b.order);
}

function normalizeImageSettings(raw: Record<string, unknown>) {
  const settings: SvgImageSlotDraft = {};
  for (const [key, max] of [
    ['prompt', 4000],
    ['negativePrompt', 2000],
    ['model', 120],
    ['quality', 80],
    ['targetSize', 80],
  ] as const) {
    const normalized = reviewText(raw[key], max);
    if (normalized) settings[key] = normalized;
  }
  const ratio = aspectRatio(raw.aspectRatio);
  const provider = SVG_IMAGE_PROVIDERS.find((entry) => entry === raw.provider);
  const operation = SVG_IMAGE_OPERATIONS.find((entry) => entry === raw.operation);
  const outpaint = normalizeImageOutpaint(raw.outpaint);
  const regionMask = normalizeImageRegionMask(raw.regionMask);
  if (ratio) settings.aspectRatio = ratio;
  if (provider) settings.provider = provider;
  if (operation) settings.operation = operation;
  if (outpaint) settings.outpaint = outpaint;
  if (regionMask) settings.regionMask = regionMask;
  if (typeof raw.transparent === 'boolean') settings.transparent = raw.transparent;
  return settings;
}

export function normalizeImageSlotDraft(value: unknown): SvgImageSlotDraft | undefined {
  const raw = record(value);
  if (!raw) return;
  const draft = normalizeImageSettings(raw);
  const count = boundedInteger(raw.count, 1, MAX_SVG_CANVAS_ITEMS);
  const updatedAt = timestamp(raw.updatedAt);
  if (count) draft.count = count;
  if (updatedAt) draft.updatedAt = updatedAt;
  if (Array.isArray(raw.referenceItemIds) && raw.referenceItemIds.length <= MAX_SVG_CANVAS_ITEMS) {
    draft.referenceItemIds = [
      ...new Set(raw.referenceItemIds.map(itemId).filter((id): id is string => id !== undefined)),
    ];
  }
  return Object.keys(draft).length ? draft : undefined;
}

export function normalizeImageGeneration(value: unknown): SvgImageGenerationMeta | undefined {
  const raw = record(value);
  if (!raw) return;
  const meta: SvgImageGenerationMeta = normalizeImageSettings(raw);
  for (const [key, max] of [
    ['agentId', 80],
    ['error', 500],
    ['providerFingerprint', 256],
  ] as const) {
    const normalized = reviewText(raw[key], max);
    if (normalized) meta[key] = normalized;
  }
  for (const key of ['sourceItemId', 'attemptId', 'jobId', 'batchId'] as const) {
    const id = itemId(raw[key]);
    if (id) meta[key] = id;
  }
  if (typeof raw.requestId === 'string' && /^[a-zA-Z0-9_.:-]{1,128}$/.test(raw.requestId))
    meta.requestId = raw.requestId;
  for (const key of ['startedAt', 'updatedAt'] as const) {
    const time = timestamp(raw[key]);
    if (time) meta[key] = time;
  }
  const batchSize = boundedInteger(raw.batchSize, 1, MAX_SVG_CANVAS_ITEMS);
  const batchIndex = boundedInteger(raw.batchIndex, 0, (batchSize ?? MAX_SVG_CANVAS_ITEMS) - 1);
  if (batchSize) meta.batchSize = batchSize;
  if (batchIndex !== undefined) meta.batchIndex = batchIndex;
  const refs = normalizeImageReferences(raw.refs);
  const maskBbox = normalizeImageCrop(raw.maskBbox);
  const executionState = SVG_IMAGE_EXECUTION_STATES.find((entry) => entry === raw.executionState);
  const deliveryState = SVG_IMAGE_DELIVERY_STATES.find((entry) => entry === raw.deliveryState);
  if (refs) meta.refs = refs;
  if (maskBbox) meta.maskBbox = maskBbox;
  if (executionState) meta.executionState = executionState;
  if (deliveryState) meta.deliveryState = deliveryState;
  if (typeof raw.recoverable === 'boolean') meta.recoverable = raw.recoverable;
  if (typeof raw.stopWaiting === 'boolean') meta.stopWaiting = raw.stopWaiting;
  return Object.keys(meta).length ? meta : undefined;
}

export function normalizeImageAdjustments(value: unknown): SvgImageAdjustments | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const raw = value as Record<string, unknown>;
  const adjustments: SvgImageAdjustments = {};
  for (const key of ['brightness', 'contrast', 'saturate', 'hueRotate'] as const) {
    const rawValue = raw[key];
    if (typeof rawValue === 'number' && Number.isFinite(rawValue))
      adjustments[key] =
        key === 'hueRotate' ? ((rawValue % 360) + 360) % 360 : Math.min(400, Math.max(0, rawValue));
  }
  for (const key of ['flipX', 'flipY'] as const)
    if (typeof raw[key] === 'boolean') adjustments[key] = raw[key];
  const rotateDeg = ([0, 90, 180, 270] as const).find((entry) => entry === raw.rotateDeg);
  const backdrop = (['none', 'checker', 'dark', 'light'] as const).find(
    (entry) => entry === raw.backdrop
  );
  if (rotateDeg !== undefined) adjustments.rotateDeg = rotateDeg;
  if (backdrop) adjustments.backdrop = backdrop;
  return Object.keys(adjustments).length ? adjustments : undefined;
}

export function summarizeActiveAgents(doc: SvgCanvasDocument) {
  const agents = new Map<
    string | undefined,
    Array<{ id: string; kind: 'svg' | 'image'; title: string }>
  >();
  const add = (
    agentId: string | undefined,
    task: typeof agents extends Map<unknown, Array<infer T>> ? T : never
  ) => {
    const tasks = agents.get(agentId) ?? [];
    tasks.push(task);
    agents.set(agentId, tasks);
  };
  for (const node of doc.nodes)
    if (node.generationPending) add(node.agentId, { id: node.id, title: node.title, kind: 'svg' });
  for (const item of doc.items ?? [])
    if (item.type === 'image' && item.status === 'generating')
      add(item.generation?.agentId, { id: item.id, title: item.name ?? '图片', kind: 'image' });
  return [...agents].map(([agentId, tasks]) => ({
    agentId: agentId ?? null,
    count: tasks.length,
    tasks,
  }));
}

export function pendingImageJobs(doc: SvgCanvasDocument) {
  return (doc.items ?? [])
    .filter(
      (item): item is SvgImageItem =>
        item.type === 'image' && item.status === 'generating' && item.generation?.provider === 'mcp'
    )
    .map(({ id, generation }) => ({ itemId: id, ...generation }));
}
