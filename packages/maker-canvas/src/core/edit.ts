import type { CanvasDocument, CanvasNode } from '../contracts.js';

export function nodeOf(document: CanvasDocument, id: string): CanvasNode | undefined {
  return document.nodes.find((node) => node.id === id);
}

// Only the explicit "delete group" command owns ordinary members. Keyboard
// deletion expands the selection just enough to avoid orphaning task outputs.
export function selectionDeletionIds(
  document: CanvasDocument,
  selected: ReadonlySet<string>,
  deleteGroup = false,
  uiSplitOnly = false
) {
  const ids = new Set(selected);
  const sections = new Map<string, CanvasNode>();
  for (const node of document.nodes) {
    if (node.type === 'section' && selected.has(node.id) && (!uiSplitOnly || node.uiSplit))
      sections.set(node.id, node);
  }
  if (!sections.size) return ids;
  for (const node of document.nodes) {
    const section = node.sectionId && sections.get(node.sectionId);
    if (!section) continue;
    const isSource =
      node.type === 'image' &&
      !node.mirror &&
      !node.uiSplitRole &&
      (section.spriteGen?.sourceId === node.id ||
        (section.uiSplit && node.assetPath === section.uiSplit.sourcePath));
    // Keep the existing sprite marquee safeguard. A UI split source is
    // protected only from implicit expansion, not an explicit selection.
    if (isSource) {
      if (section.spriteGen) ids.delete(node.id);
      continue;
    }
    if (
      deleteGroup ||
      (section.uiSplit && node.uiSplitRole) ||
      ((section.uiSplit || section.spriteGen) && node.mirror)
    )
      ids.add(node.id);
  }
  return ids;
}

export function dismissUiSplitMembers(document: CanvasDocument, nodeIds: readonly string[]) {
  const removed = new Set(nodeIds);
  for (const node of document.nodes) {
    if (!removed.has(node.id) || !node.sectionId || removed.has(node.sectionId)) continue;
    const key = node.uiSplitRole
      ? 'role:' + node.uiSplitRole
      : node.mirror?.source === 'ui-split'
        ? node.mirror.key
        : undefined;
    if (!key) continue;
    const run = document.nodes.find((item) => item.id === node.sectionId)?.uiSplit;
    if (!run) continue;
    const dismissed = Array.isArray(run.dismissed) ? run.dismissed : [];
    if (!dismissed.includes(key)) run.dismissed = [...dismissed, key];
  }
}

export function removeNodes(document: CanvasDocument, nodeIds: readonly string[]): CanvasDocument {
  const removed = new Set(nodeIds);
  const deletedGenerationIds = [
    ...new Set([
      ...(document.deletedGenerationIds || []),
      ...document.nodes.flatMap((node) => {
        if (!removed.has(node.id)) return [];
        return [
          ...(node.generation?.attemptId ? [node.generation.attemptId] : []),
          ...(node.audioInfo?.audioJobId ? ['audio:' + node.audioInfo.audioJobId] : []),
        ];
      }),
    ]),
  ];
  return {
    ...document,
    ...(deletedGenerationIds.length ? { deletedGenerationIds } : {}),
    viewport: { ...document.viewport },
    nodes: document.nodes
      .filter((node) => !removed.has(node.id))
      .map((node) => {
        const copy = { ...node };
        if (copy.sectionId && removed.has(copy.sectionId)) {
          delete copy.sectionId;
          delete copy.templatePending;
        }
        return copy;
      }),
    edges: document.edges
      .filter((edge) => !removed.has(edge.from) && !removed.has(edge.to))
      .map((edge) => ({ ...edge })),
  };
}

export function saveAcknowledgement(input: {
  currentId: string | null;
  currentLayout: string | null;
  submittedId: string;
  submittedLayout: string;
  savedRevision: number;
}): { apply: false } | { apply: true; revision: number; savedKey: string; pending: boolean } {
  if (input.currentId !== input.submittedId) return { apply: false };
  return {
    apply: true,
    revision: input.savedRevision,
    savedKey: input.submittedLayout,
    pending: input.currentLayout !== input.submittedLayout,
  };
}

export function nodesInMarquee(
  nodes: Array<{ id: string; x: number; y: number; width: number; height: number }>,
  viewport: { x: number; y: number; scale: number },
  box: { x1: number; y1: number; x2: number; y2: number }
): string[] {
  const x1 = Math.min(box.x1, box.x2);
  const y1 = Math.min(box.y1, box.y2);
  const x2 = Math.max(box.x1, box.x2);
  const y2 = Math.max(box.y1, box.y2);
  return nodes
    .filter((node) => {
      const left = viewport.x + node.x * viewport.scale;
      const top = viewport.y + node.y * viewport.scale;
      const right = left + node.width * viewport.scale;
      const bottom = top + node.height * viewport.scale;
      return left < x2 && right > x1 && top < y2 && bottom > y1;
    })
    .map((node) => node.id);
}

export const HISTORY_LIMIT = 60;

export function layoutKey(document: CanvasDocument): string {
  const { revision: _revision, ...rest } = document;
  return JSON.stringify(rest);
}

import { CanvasStoreError } from './errors.js';
export function connectFirstFrameWithId(
  document: CanvasDocument,
  fromId: string,
  toId: string,
  createId: () => string
): CanvasDocument {
  const from = document.nodes.find((node) => node.id === fromId);
  const to = document.nodes.find((node) => node.id === toId);
  if (!from || !to || fromId === toId) {
    throw new CanvasStoreError('不能连接不存在的卡片或卡片自身。', 400, 'INVALID_EDGE');
  }
  if (from.type !== 'image' || !from.assetPath) {
    throw new CanvasStoreError('只有已导入图片可以成为视频首帧。', 400, 'INVALID_EDGE');
  }
  if (to.type !== 'video') {
    throw new CanvasStoreError('首帧只能连到未提交的视频输入卡。', 400, 'INVALID_EDGE');
  }
  const edges = document.edges.filter((edge) => !(edge.from === fromId && edge.to === toId));
  edges.push({ id: createId(), from: fromId, to: toId, kind: 'first-frame' });
  return { ...document, edges };
}
