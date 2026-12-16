import type { CanvasDocument, CanvasNode } from '../contracts.js';
import { fnv1a128 } from '../core/fnv1a128.js';
import {
  canvasNodeVersion,
  isCanvasSourceCurrent,
  snapshotCanvasSource,
} from '../core/dependencies.js';

export function applyLocalImageResult(
  document: CanvasDocument,
  source: Readonly<CanvasNode>,
  path: string,
  targetId: string | undefined,
  createId: () => string
): CanvasNode {
  const current = document.nodes.find((node) => node.id === source.id);
  if (!current || current.assetPath !== source.assetPath)
    throw new Error('来源图片已变更，未覆盖卡片；本地结果仍保留。');
  let target = targetId ? document.nodes.find((node) => node.id === targetId) : undefined;
  if (targetId && (!target || target.type !== 'image')) throw new Error('目标图片卡已变更。');
  // A save retry may reuse this source's own result, never another instance's same-path card.
  if (!targetId) {
    const saved = document.nodes.find(
      (node) =>
        node.type === 'image' &&
        node.assetPath === path &&
        node.sectionId === current.sectionId &&
        isCanvasSourceCurrent(node.sourceSnapshot, current) &&
        document.edges.some(
          (edge) => edge.from === current.id && edge.to === node.id && edge.kind === 'image-variant'
        )
    );
    if (saved) return saved;
  }
  if (!target) {
    target = {
      id: createId(),
      type: 'image',
      title: source.title + ' · 本地编辑',
      x: source.x + source.width + 48,
      y: source.y,
      width: source.width,
      height: source.height,
      ...(source.sectionId ? { sectionId: source.sectionId } : {}),
    };
    document.nodes.push(target);
  }
  target.assetPath = path;
  delete target.templatePending;
  if (target.generation) {
    delete target.generation.attemptId;
    delete target.generation.taskId;
  }
  if (target.id !== source.id) {
    target.sourceSnapshot = snapshotCanvasSource(current);
    target.sourceSnapshots = target.sourceSnapshot ? [target.sourceSnapshot] : undefined;
    if (!document.edges.some((edge) => edge.from === source.id && edge.to === target!.id))
      document.edges.push({
        id: createId(),
        from: source.id,
        to: target.id,
        kind: 'image-variant',
      });
  }
  return target;
}

/** Keep the task mapping bounded even when the reused target has a long prompt. */
export function cutoutTargetVersion(
  document: CanvasDocument,
  target: CanvasNode,
  legacy = false
): string {
  const inputs = document.edges
    .filter((edge) => edge.to === target.id && edge.kind !== 'workflow-step')
    .map((edge) => JSON.stringify([edge.from, edge.kind]))
    .sort();
  const serialized = JSON.stringify(
    [
      target.id,
      canvasNodeVersion(target),
      target.sectionId,
      Boolean(target.templatePending),
      target.generation,
      target.generationDraft,
      target.referenceInput,
      target.mergeIcons,
      inputs,
    ],
    (_key, value) =>
      value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(
            Object.keys(value)
              .sort()
              .map((key) => [key, value[key]])
          )
        : value
  );
  return legacy ? serialized : 'fnv1a128:' + fnv1a128(serialized);
}

export function matchesCutoutTargetVersion(
  document: CanvasDocument,
  target: CanvasNode,
  expected: string | undefined
): boolean {
  if (!expected) return false;
  // Versions saved by 0.3.1 contain the serialized target itself.
  return expected === cutoutTargetVersion(document, target, expected.startsWith('['));
}
