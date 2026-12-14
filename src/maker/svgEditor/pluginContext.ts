import type { SvgCanvasDocument, SvgArtboardNode } from './model.js';
import type { SvgBoardReviewState, SvgBoardChange, SvgPluginArtboard } from './pluginProtocol.js';

export function summarizeBoardReviews(
  items: SvgCanvasDocument['items']
): Map<string, SvgBoardReviewState> {
  const byNode = new Map<string, SvgBoardReviewState>();
  for (const item of items ?? []) {
    if (item.type !== 'stamp' || !item.review) continue;
    const { targetNodeId, status, comment, round, updatedAt } = item.review;
    const timestamp = updatedAt;
    const state = byNode.get(targetNodeId) ?? emptyBoardReview();
    if (status === 'open') state.openCount++;
    if (status === 'revised') state.revisedCount++;
    if (status === 'approved') state.approvedCount++;
    if (!state.latestStamp || (timestamp ?? '') >= (state.latestStamp.updatedAt ?? '')) {
      state.latestStatus = status;
      state.latestStamp = {
        id: item.id,
        label: item.label,
        status,
        comment,
        round,
        updatedAt: timestamp,
      };
    }
    byNode.set(targetNodeId, state);
  }
  return byNode;
}

export function emptyBoardReview(): SvgBoardReviewState {
  return { latestStatus: null, openCount: 0, revisedCount: 0, approvedCount: 0 };
}

export function describePluginBoard(
  node: SvgArtboardNode,
  svgUrl: string,
  reviewState = emptyBoardReview()
): SvgPluginArtboard {
  return {
    id: node.id,
    title: node.title,
    role: node.capabilities?.kind || 'generic',
    width: node.width,
    height: node.height,
    svgUrl,
    controls: node.spec?.controls ?? [],
    assetKind: node.assetKind ?? 'general',
    tags: node.tags ?? [],
    mutationRevision: node.mutationRevision ?? 0,
    contentHash: node.contentHash,
    hasTimeline: Boolean(node.spec?.timeline),
    animationIds: node.spec?.timeline?.animations?.map(({ id }) => id) ?? [],
    reviewState,
  };
}

export type PluginBoardFingerprint = Record<SvgBoardChange, string>;
const specFingerprints = new WeakMap<NonNullable<SvgArtboardNode['spec']>, string>();

export function fingerprintPluginBoard(
  node: SvgArtboardNode,
  board: SvgPluginArtboard
): PluginBoardFingerprint {
  let spec = node.spec ? specFingerprints.get(node.spec) : '';
  if (spec === undefined && node.spec) {
    spec = JSON.stringify(node.spec);
    specFingerprints.set(node.spec, spec);
  }
  return {
    svg: board.contentHash,
    spec: spec ?? '',
    review: JSON.stringify(board.reviewState),
    meta: JSON.stringify([
      board.title,
      board.role,
      board.width,
      board.height,
      board.assetKind,
      board.tags,
      node.locked,
      node.generationPending,
    ]),
  };
}

export function changedPluginBoard(
  previous: PluginBoardFingerprint | undefined,
  current: PluginBoardFingerprint
): SvgBoardChange[] {
  const parts: SvgBoardChange[] = ['svg', 'spec', 'review', 'meta'];
  if (!previous) return parts;
  const changed = parts.filter((part) => current[part] !== previous[part]);
  return changed;
}
