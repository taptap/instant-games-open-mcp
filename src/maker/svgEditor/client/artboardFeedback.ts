import type { SvgArtboardNode, SvgCanvasDocument } from '../model.js';
import type { CardFeedbackState } from './cardFeedback.js';

export function resolveArtboardFeedback(input: {
  generationPending?: boolean;
  workStatus?: SvgArtboardNode['workStatus'];
  awaitingGeneratedPreview?: boolean;
  repairSummary?: string;
  awaitingActivityPreview?: boolean;
  preview?: 'loading' | 'failed';
  hasPreview: boolean;
}): CardFeedbackState | undefined {
  if (input.generationPending) return { label: '生成中', tone: 'active' };
  if (input.preview === 'failed') return { label: 'SVG 加载失败', tone: 'error' };
  if (input.preview === 'loading') {
    if (
      input.awaitingGeneratedPreview ||
      input.awaitingActivityPreview ||
      input.workStatus === 'review'
    ) {
      return { label: '正在呈现', tone: 'active' };
    }
    if (input.workStatus !== 'repairing' || !input.hasPreview) {
      return { label: '加载 SVG', tone: 'active' };
    }
  }
  if (input.workStatus === 'repairing') {
    const summary = input.repairSummary?.trim();
    return { label: summary ? '返修中 · ' + summary : '返修中', tone: 'active' };
  }
  if (input.workStatus === 'review') return { label: '待验收' };
  if (input.workStatus === 'failed') return { label: '制作未完成', tone: 'error' };
}

export interface ArtboardNotice {
  feedback: CardFeedbackState;
  highlight?: 'done' | 'failed' | 'cancelled';
  waitsForPreview?: boolean;
  expiresAt?: number;
}

const notices = new Map<string, Map<string, ArtboardNotice>>();

export function getArtboardNotice(canvasId: string, nodeId: string) {
  return notices.get(canvasId)?.get(nodeId);
}

export function setArtboardNotice(canvasId: string, nodeId: string, notice?: ArtboardNotice) {
  if (!notice) {
    notices.get(canvasId)?.delete(nodeId);
    return;
  }
  let byNode = notices.get(canvasId);
  if (!byNode) {
    byNode = new Map();
    notices.set(canvasId, byNode);
  }
  byNode.set(nodeId, notice);
}

export function clearArtboardNotices(canvasId: string) {
  notices.delete(canvasId);
}

export function captureRemoteArtboardFeedback(
  previous: SvgCanvasDocument,
  next: SvgCanvasDocument
) {
  const priorNodes = new Map(previous.nodes.map((node) => [node.id, node]));
  for (const node of next.nodes) {
    const prior = priorNodes.get(node.id);
    const activity = node.lastActivity;
    const activityChanged =
      activity && JSON.stringify(activity) !== JSON.stringify(prior?.lastActivity);
    const contentChanged = prior?.contentHash !== node.contentHash;
    const specChanged = JSON.stringify(prior?.spec) !== JSON.stringify(node.spec);
    if (node.generationPending || node.workStatus === 'repairing') {
      setArtboardNotice(next.id, node.id);
      continue;
    }
    const repairSettled = prior?.workStatus === 'repairing';
    const delivered =
      node.deliveredAssetPath && node.deliveredAssetPath !== prior?.deliveredAssetPath;
    if (
      !activityChanged &&
      !contentChanged &&
      !specChanged &&
      !prior?.generationPending &&
      !repairSettled &&
      !delivered
    )
      continue;
    const status = activityChanged
      ? activity.status
      : repairSettled && node.workStatus === 'failed'
        ? 'failed'
        : (prior?.generationPending && !contentChanged) ||
            (repairSettled && node.workStatus !== 'review')
          ? 'cancelled'
          : 'done';
    const label =
      activityChanged && activity.label.trim()
        ? activity.label
        : status === 'failed'
          ? '返修失败'
          : status === 'cancelled'
            ? repairSettled
              ? '已取消返修'
              : '已取消生成'
            : repairSettled
              ? '返修完成'
              : delivered
                ? '已交付 · ' + node.deliveredAssetPath
                : !prior
                  ? '已新增 SVG'
                  : contentChanged
                    ? '已更新 SVG'
                    : '已更新验收参数';
    setArtboardNotice(next.id, node.id, {
      feedback: {
        label,
        ...(activityChanged && activity.detail ? { detail: activity.detail } : {}),
        ...(status === 'failed' ? { tone: 'error' } : {}),
      },
      highlight: status,
      waitsForPreview: status === 'done' && (contentChanged || specChanged),
    });
  }
}
