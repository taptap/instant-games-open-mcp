import {
  SVG_REVIEW_MODES,
  SVG_REVIEW_STATUSES,
  SvgStoreError,
  type SvgArtboardNode,
  type SvgCanvasDocument,
  type SvgCanvasItem,
  type SvgPendingReviewAnnotation,
  type SvgPendingReviewSummary,
  type SvgReviewMode,
  type SvgStampReview,
  type SvgTimelineReviewTarget,
  type SvgWorldRect,
} from './model.js';

export const REVIEW_ITEM_ID = /^[a-zA-Z0-9_-]{4,64}$/;

export function reviewText(value: unknown, limit: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  return (
    Array.from(value.replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim())
      .slice(0, limit)
      .join('') || undefined
  );
}

export function reviewRevision(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

function normalizeTimelineReviewTarget(
  value: unknown,
  legacyAnimationId?: unknown
): SvgTimelineReviewTarget | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const {
    trackIds,
    atMs,
    rangeMs,
    segmentId,
    intent,
    animationLabel,
    animationId = legacyAnimationId,
  } = value as Record<string, unknown>;
  if (!Array.isArray(trackIds)) return undefined;
  const ids = new Set<string>();
  for (const entry of trackIds) {
    const id = typeof entry === 'string' ? entry.trim() : '';
    if (/^[a-zA-Z0-9_-]{1,64}$/.test(id)) ids.add(id);
    if (ids.size === 32) break;
  }
  if (!ids.size) return undefined;
  const isTime = (time: unknown): time is number =>
    typeof time === 'number' && Number.isFinite(time) && time >= 0;
  const segment = reviewText(segmentId, 64);
  const note = reviewText(intent, 240);
  const clipLabel = reviewText(animationLabel, 80);
  return {
    trackIds: [...ids],
    ...(typeof animationId === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(animationId)
      ? { animationId }
      : {}),
    ...(clipLabel ? { animationLabel: clipLabel } : {}),
    ...(isTime(atMs) ? { atMs } : {}),
    ...(Array.isArray(rangeMs) && rangeMs.length === 2 && isTime(rangeMs[0]) && isTime(rangeMs[1])
      ? { rangeMs: [Math.min(rangeMs[0], rangeMs[1]), Math.max(rangeMs[0], rangeMs[1])] }
      : {}),
    ...(segment ? { segmentId: segment } : {}),
    ...(note ? { intent: note } : {}),
  };
}

export function normalizeStampReview(value: unknown): SvgStampReview | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const uuid = (id: unknown) =>
    typeof id === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)
      ? id.toLowerCase()
      : undefined;
  const targetNodeId = uuid(raw.targetNodeId);
  const status = SVG_REVIEW_STATUSES.find((entry) => entry === raw.status);
  const mode = SVG_REVIEW_MODES.find((entry) => entry === raw.mode);
  if (!targetNodeId || !status || !mode) return undefined;
  const tags = new Set<string>();
  if (Array.isArray(raw.tags)) {
    for (const value of raw.tags) {
      const tag = reviewText(value, 32);
      if (tag) tags.add(tag);
      if (tags.size === 8) break;
    }
  }
  const point = raw.relPoint;
  const relPoint: [number, number] | undefined =
    Array.isArray(point) &&
    point.length === 2 &&
    point.every(
      (coordinate) =>
        typeof coordinate === 'number' &&
        Number.isFinite(coordinate) &&
        coordinate >= 0 &&
        coordinate <= 1
    )
      ? [point[0], point[1]]
      : undefined;
  const comment = reviewText(raw.comment, 800);
  const hitLayerId = reviewText(raw.hitLayerId, 256);
  const hitLayerLabel = reviewText(raw.hitLayerLabel, 120);
  const timelineTarget = normalizeTimelineReviewTarget(raw.timelineTarget, raw.animationId);
  const resolvedByNodeId = uuid(raw.resolvedByNodeId);
  const resolutionSummary = reviewText(raw.resolutionSummary, 120);
  const revisedAtRevision = reviewRevision(raw.revisedAtRevision);
  const updatedAt =
    typeof raw.updatedAt === 'string' && Number.isFinite(Date.parse(raw.updatedAt))
      ? new Date(raw.updatedAt).toISOString()
      : undefined;
  return {
    targetNodeId,
    status,
    mode,
    round: reviewRevision(raw.round) ?? 1,
    ...(comment ? { comment } : {}),
    ...(tags.size ? { tags: [...tags] } : {}),
    ...(relPoint ? { relPoint } : {}),
    ...(hitLayerId ? { hitLayerId } : {}),
    ...(hitLayerLabel ? { hitLayerLabel } : {}),
    ...(timelineTarget ? { timelineTarget } : {}),
    ...(resolvedByNodeId ? { resolvedByNodeId } : {}),
    ...(resolutionSummary ? { resolutionSummary } : {}),
    ...(revisedAtRevision ? { revisedAtRevision } : {}),
    ...(updatedAt ? { updatedAt } : {}),
  };
}

export function reconcileStampReview(previous: SvgCanvasItem, incoming: SvgCanvasItem): void {
  if (previous.type !== 'stamp' || incoming.type !== 'stamp' || !previous.review) return;
  const prior = previous.review;
  const next = incoming.review;
  if (next && next.round > prior.round) {
    if (next.status === 'open') {
      delete next.resolvedByNodeId;
      delete next.resolutionSummary;
      delete next.revisedAtRevision;
    }
    return;
  }
  if (
    next?.round === prior.round &&
    next.targetNodeId === prior.targetNodeId &&
    next.status === 'approved'
  ) {
    incoming.review = { ...prior, status: 'approved', updatedAt: new Date().toISOString() };
    if (prior.status === 'approved') incoming.review = prior;
    return;
  }
  if (!next || next.round < prior.round || prior.status !== 'open') {
    incoming.review = prior;
    if (prior.status !== 'open') {
      incoming.label = previous.label;
      incoming.stampId = previous.stampId;
    }
  }
}

function reviewBinding(document: SvgCanvasDocument, id: string) {
  if (!REVIEW_ITEM_ID.test(id))
    throw new SvgStoreError('评审贴标识无效。', 400, 'INVALID_REVIEW_ID');
  const stamp = document.items?.find((item) => item.id === id);
  if (stamp?.type !== 'stamp' || !stamp.review) {
    throw new SvgStoreError('评审贴不存在。', 404, 'REVIEW_NOT_FOUND', { reviewId: id });
  }
  const { review } = stamp;
  const target = document.nodes.find((node) => node.id === review.targetNodeId);
  if (!target) {
    throw new SvgStoreError('评审原画板已不存在。', 404, 'REVIEW_TARGET_NOT_FOUND', {
      reviewId: id,
    });
  }
  return { stamp, review, target };
}

function reviewConflict(id: string): SvgStoreError {
  return new SvgStoreError('评审状态、轮次或画板已变化，请重新读取评审。', 409, 'REVIEW_CONFLICT', {
    reviewId: id,
  });
}

export function requireOpenReview(
  document: SvgCanvasDocument,
  id: string,
  mode: SvgReviewMode,
  targetNodeId?: string,
  round?: number
) {
  const binding = reviewBinding(document, id);
  const { review, target } = binding;
  if (
    review.status !== 'open' ||
    review.mode !== mode ||
    (round !== undefined && round !== review.round) ||
    (targetNodeId !== undefined && targetNodeId !== target.id)
  ) {
    throw reviewConflict(id);
  }
  return binding;
}

export function requireSpecReview(document: SvgCanvasDocument, id: string, targetNodeId: string) {
  const binding = reviewBinding(document, id);
  const { review, target } = binding;
  if (review.status === 'approved' || target.id !== targetNodeId) {
    throw reviewConflict(id);
  }
  if (!review.timelineTarget?.trackIds.length) {
    throw new SvgStoreError(
      '仅带有效时间轴选区的待办支持通过 Spec 提交。',
      400,
      'TIMELINE_REVIEW_TARGET_REQUIRED',
      { reviewId: id }
    );
  }
  return { ...binding, timelineTarget: review.timelineTarget };
}

export function branchReviewLabel(round: number): string {
  return 'v' + (round + 1) + ' · 返修';
}

function annotationBounds(item: SvgCanvasItem): SvgWorldRect {
  if (item.type === 'arrow')
    return { x: item.x + item.to[0], y: item.y + item.to[1], width: 0, height: 0 };
  if (item.type !== 'pen') return item;
  const x = item.points.map(([px]) => px + item.x);
  const y = item.points.map(([, py]) => py + item.y);
  return {
    x: Math.min(...x),
    y: Math.min(...y),
    width: Math.max(...x) - Math.min(...x),
    height: Math.max(...y) - Math.min(...y),
  };
}

function gap(a: SvgWorldRect, b: SvgWorldRect): number {
  return Math.hypot(
    Math.max(0, a.x - b.x - b.width, b.x - a.x - a.width),
    Math.max(0, a.y - b.y - b.height, b.y - a.y - a.height)
  );
}

function layerHits(node: SvgArtboardNode, bounds: SvgWorldRect): string[] {
  const view = node.viewBox;
  const svg = {
    x: view.minX + bounds.x * view.width,
    y: view.minY + bounds.y * view.height,
    width: bounds.width * view.width,
    height: bounds.height * view.height,
  };
  return (node.layers ?? [])
    .filter((layer) => layer.bbox && gap(layer.bbox, svg) === 0)
    .map((layer) => layer.scopedId ?? layer.id);
}

function reviewAnnotations(
  document: SvgCanvasDocument,
  reviewTargets: ReadonlySet<string>
): Map<string, SvgPendingReviewAnnotation[]> {
  const result = new Map<string, SvgPendingReviewAnnotation[]>();
  for (const item of document.items ?? []) {
    if (
      item.type !== 'rectangle' &&
      item.type !== 'arrow' &&
      item.type !== 'note' &&
      item.type !== 'text' &&
      item.type !== 'pen'
    )
      continue;
    const box = annotationBounds(item);
    let target: SvgArtboardNode | undefined;
    let distance = Infinity;
    for (const node of document.nodes) {
      const candidate = gap(node, box);
      if (candidate < distance) {
        target = node;
        distance = candidate;
      }
    }
    if (!target || distance > 260 || !reviewTargets.has(target.id)) continue;
    const relBounds = {
      x: (box.x - target.x) / target.width,
      y: (box.y - target.y) / target.height,
      width: box.width / target.width,
      height: box.height / target.height,
    };
    const summary =
      item.type === 'note' || item.type === 'text'
        ? item.text
        : item.type === 'arrow'
          ? (item.label ?? '箭头')
          : item.type === 'pen'
            ? '画笔（' + item.points.length + ' 点）'
            : '矩形批注';
    const annotations = result.get(target.id) ?? [];
    annotations.push({
      itemId: item.id,
      itemType: item.type,
      summary: summary.slice(0, 300),
      relBounds,
      hitLayerIds: layerHits(target, relBounds),
    });
    result.set(target.id, annotations);
  }
  return result;
}

/** Relative bounds are artboard fractions; nearby annotations can fall outside 0..1. */
export function pendingReviewSummaries<T>(
  document: SvgCanvasDocument,
  nextAction: (review: SvgPendingReviewSummary, node: SvgArtboardNode) => T,
  options: { targetIds?: ReadonlySet<string>; includeAnnotations?: boolean } = {}
): {
  pendingReviewCount: number;
  pendingReviews: Array<SvgPendingReviewSummary & { nextAction?: T }>;
} {
  const nodes = new Map(document.nodes.map((node) => [node.id, node]));
  const pendingReviews: Array<SvgPendingReviewSummary & { nextAction?: T }> = [];
  for (const item of document.items ?? []) {
    if (item.type !== 'stamp' || !item.review || item.review.status === 'approved') continue;
    const node = nodes.get(item.review.targetNodeId);
    if (!node || (options.targetIds && !options.targetIds.has(node.id))) continue;
    const { revisedAtRevision: _revision, updatedAt: _time, ...review } = item.review;
    const summary: SvgPendingReviewSummary = {
      ...review,
      reviewId: item.id,
      stampId: item.stampId,
      label: item.label,
      targetNodeTitle: node.title,
    };
    pendingReviews.push({
      ...summary,
      ...(review.status === 'open' ? { nextAction: nextAction(summary, node) } : {}),
    });
  }
  if (options.includeAnnotations && pendingReviews.length) {
    const targets = new Set(pendingReviews.map(({ targetNodeId }) => targetNodeId));
    const annotations = reviewAnnotations(document, targets);
    for (const review of pendingReviews)
      review.annotations = annotations.get(review.targetNodeId) ?? [];
  }
  return { pendingReviewCount: pendingReviews.length, pendingReviews };
}

/**
 * True when an artboard has an approved review stamp, no remaining open/revised
 * review stamps, and the approval is not older than the artboard's latest work activity.
 */
export function isArtboardReviewApproved(
  node: Pick<SvgArtboardNode, 'id' | 'lastActivity'>,
  items?: readonly SvgCanvasItem[]
): boolean {
  if (!items?.length) return false;
  let hasApproved = false;
  let latestApprovedAt = '';
  for (const item of items) {
    if (item.type !== 'stamp' || item.review?.targetNodeId !== node.id) continue;
    if (item.review.status === 'open' || item.review.status === 'revised') return false;
    if (item.review.status === 'approved') {
      hasApproved = true;
      if (item.review.updatedAt && item.review.updatedAt > latestApprovedAt) {
        latestApprovedAt = item.review.updatedAt;
      }
    }
  }
  if (!hasApproved) return false;
  const activityAt = node.lastActivity?.at;
  if (activityAt && latestApprovedAt && latestApprovedAt < activityAt) return false;
  return true;
}
