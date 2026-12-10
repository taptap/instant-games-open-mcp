import {
  apiBase,
  camera,
  ensureEdges,
  ensureItems,
  makeItemId,
  selectedIds,
  state,
  syncPrimarySelectedId,
} from './editorState.js';
import {
  computeUnifiedZOrder,
  getBoxGroupId,
  getSelectedBoxes,
  pushUndoSnapshot,
} from './canvasSelection.js';
import { MAX_SVG_CANVAS_ITEMS } from '../model.js';
import type {
  SvgArtboardNode,
  SvgCanvasDocument,
  SvgCanvasEdge,
  SvgCanvasGroup,
  SvgCanvasItem,
} from '../model.js';
import { apiJson, setStatus, showToast } from './api.js';
import { canvas } from './editorDom.js';
import { clientToWorld } from './camera.js';
import { renderCanvasMenu, setCanvasMenuOpen } from './canvasMenu.js';
import { clipboardOffset, sortNodesByAssemblyDependencies } from './clipboard.js';
import {
  activateCanvas,
  beginCanvasNavigation,
  flushCanvasBeforeNavigation,
  mergeServerCanvasResponse,
  queueSave,
  refreshCanvasRevision,
  syncSummaryFromDoc,
} from './canvasPersistence.js';
import { renderAll, syncSelectionDom } from './editorView.js';

const TOKEN_PREFIX = '__MAKER_SVG_CLIPBOARD__:';

export function isCanvasClipboardToken(value: string) {
  return value.startsWith(TOKEN_PREFIX) && value.length > TOKEN_PREFIX.length;
}

function readStoredClipboard() {
  try {
    const stored = JSON.parse(localStorage.getItem(apiBase + ':clipboard') ?? 'null') as {
      token: string;
      data?: typeof state.canvasClipboard;
      canvas?: typeof state.wholeCanvasClipboard;
    } | null;
    if (
      typeof stored?.token === 'string' &&
      isCanvasClipboardToken(stored.token) &&
      (stored.data || stored.canvas)
    )
      return stored;
  } catch {
    // The active page can still use its in-memory clipboard.
  }
}

export function hasCanvasClipboard() {
  return Boolean(state.canvasClipboard || state.wholeCanvasClipboard || readStoredClipboard());
}

export function clipboardContainsWholeCanvas() {
  const stored = readStoredClipboard();
  return Boolean(stored ? stored.canvas : state.wholeCanvasClipboard);
}

export function copySelected(clipboardData?: DataTransfer): string {
  if (!state.doc || selectedIds.size === 0) return '';
  const boxes = getSelectedBoxes();
  const nodeIds = boxes.filter((b) => b.kind === 'node').map((b) => b.id);
  const items = boxes
    .filter((b) => b.item)
    .map((b) => JSON.parse(JSON.stringify(b.item!)) as SvgCanvasItem);
  if (!nodeIds.length && !items.length) return '';
  const gids = new Set<string>();
  for (const b of boxes) {
    const gid = getBoxGroupId(b);
    if (gid) gids.add(gid);
  }
  const groups = (state.doc.groups || []).filter((g) => gids.has(g.id)).map((g) => ({ ...g }));
  const nodeMeta = nodeIds
    .map((nid) => state.doc!.nodes.find((n) => n.id === nid))
    .filter((n): n is SvgArtboardNode => Boolean(n))
    .map((n) => ({
      id: n.id,
      title: n.title,
      x: n.x,
      y: n.y,
      width: n.width,
      height: n.height,
      spec: n.spec ? structuredClone(n.spec) : undefined,
      assembly: n.assembly ? structuredClone(n.assembly) : undefined,
      coverTimeMs: n.coverTimeMs,
      groupId: n.groupId,
    }));
  const copiedSet = new Set(boxes.map((b) => b.id));
  const edges = (state.doc.edges || [])
    .filter((e) => copiedSet.has(e.fromId) && copiedSet.has(e.toId))
    .map((e) => ({ ...e }));
  const zOrder = computeUnifiedZOrder(state.doc).filter((id) => copiedSet.has(id));
  state.canvasClipboard = {
    sourceCanvasId: state.doc.id,
    nodeIds,
    nodeMeta,
    items,
    groups,
    edges,
    zOrder,
  };
  state.wholeCanvasClipboard = null;
  const token = writeCanvasClipboard(clipboardData);
  showToast(`已复制 ${nodeIds.length + items.length} 个对象`);
  return token;
}

export async function copyWholeCanvas() {
  if (!state.doc) return;
  const { id } = state.doc;
  const generation = state.canvasNavGen;
  const priorToken = state.lastCanvasClipboardToken;
  setCanvasMenuOpen(false);
  if (
    state.savingCount ||
    state.layoutDirty ||
    state.hasDirtyLocalEdits ||
    state.nudgeSaveTimer !== undefined
  ) {
    if (!(await flushCanvasBeforeNavigation(generation)) || state.doc?.id !== id) return;
    if ((state.layoutDirty || state.hasDirtyLocalEdits) && !(await queueSave())) return;
  }
  if (
    state.doc?.id !== id ||
    generation !== state.canvasNavGen ||
    priorToken !== state.lastCanvasClipboardToken
  )
    return;
  state.canvasClipboard = null;
  state.wholeCanvasClipboard = { sourceCanvasId: id, revision: state.doc.revision };
  writeCanvasClipboard();
  showToast('已复制整张画布');
}

function writeCanvasClipboard(clipboardData?: DataTransfer) {
  const token = TOKEN_PREFIX + makeItemId('copy');
  state.lastCanvasClipboardToken = token;
  try {
    localStorage.setItem(
      apiBase + ':clipboard',
      JSON.stringify({
        token,
        data: state.canvasClipboard,
        canvas: state.wholeCanvasClipboard,
      })
    );
  } catch {
    // In-page canvas switching also works with storage disabled.
  }
  if (clipboardData) {
    clipboardData.setData('text/plain', token);
  } else {
    const copyToken = (event: ClipboardEvent) => {
      if (!event.clipboardData) return;
      event.clipboardData.setData('text/plain', token);
      event.preventDefault();
    };
    window.addEventListener('copy', copyToken, true);
    try {
      if (!document.execCommand('copy')) {
        void navigator.clipboard?.writeText(token).catch(() => {});
      }
    } catch {
      void navigator.clipboard?.writeText(token).catch(() => {});
    } finally {
      window.removeEventListener('copy', copyToken, true);
    }
  }
  return token;
}

let pastingWholeCanvas = false;

async function pasteWholeCanvas(clipboard: NonNullable<typeof state.wholeCanvasClipboard>) {
  if (pastingWholeCanvas) return;
  pastingWholeCanvas = true;
  const generation = beginCanvasNavigation();
  try {
    if (!(await flushCanvasBeforeNavigation(generation))) return;
    setStatus('正在粘贴整张画布…', 'saving');
    const { canvas: pasted } = await apiJson<{ canvas: SvgCanvasDocument }>(
      '/canvases/' + encodeURIComponent(clipboard.sourceCanvasId) + '/copy-bundle',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedRevision: clipboard.revision }),
      }
    );
    if (generation === state.canvasNavGen) {
      activateCanvas(pasted, false);
      if (typeof window !== 'undefined' && window.location) {
        const url = new URL(window.location.href);
        url.searchParams.set('canvasId', pasted.id);
        window.history.replaceState(window.history.state, '', url);
      }
    }
    syncSummaryFromDoc(pasted);
    renderCanvasMenu();
    if (generation === state.canvasNavGen) showToast('已粘贴为新画布「' + pasted.title + '」');
  } catch (error) {
    const err = error as Error & { code?: string };
    if (generation !== state.canvasNavGen) return;
    setStatus('画布粘贴失败', 'error');
    showToast(
      err.code === 'REVISION_CONFLICT' ? '源画布已更新，请重新复制整张画布。' : err.message,
      'error'
    );
  } finally {
    pastingWholeCanvas = false;
  }
}

async function cloneObjectsToCanvas(
  nodeIds: string[],
  sourceItems: SvgCanvasItem[],
  sourceGroups: SvgCanvasGroup[],
  clipboard?: NonNullable<typeof state.canvasClipboard>,
  sourceEdges?: SvgCanvasEdge[],
  sourceZOrder?: string[]
) {
  if (!state.doc || nodeIds.length + sourceItems.length === 0) return;
  if (state.savingCount) {
    showToast('画布正在保存，请稍后粘贴。', 'error');
    return;
  }
  const targetId = state.doc.id;
  const sourceId = clipboard?.sourceCanvasId ?? targetId;
  const cross = targetId !== sourceId;
  if ((state.doc.items?.length ?? 0) + sourceItems.length > MAX_SVG_CANVAS_ITEMS) {
    showToast('画布对象数量已达上限。', 'error');
    return;
  }
  const nodes = clipboard?.nodeMeta ?? state.doc.nodes.filter((node) => nodeIds.includes(node.id));
  const rect = canvas.getBoundingClientRect();
  const [x, y] = clientToWorld(rect.left, rect.top);
  const offset = clipboard
    ? clipboardOffset(
        [...nodes, ...sourceItems],
        {
          x,
          y,
          width: rect.width / camera.scale,
          height: rect.height / camera.scale,
        },
        cross
      )
    : { x: 28, y: 28 };
  const groups = new Map(
    sourceGroups.map((g) => [g.id, { ...g, id: makeItemId('grp'), name: g.name + ' 副本' }])
  );
  const mapped = (groupId?: string) => (groupId ? groups.get(groupId)?.id : undefined);
  const route = '/canvases/' + encodeURIComponent(targetId);
  const post = <T>(path: string, body: object) =>
    apiJson<T>(route + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  const createdIds: string[] = [];
  const errors: string[] = [];
  const createdItems: SvgCanvasItem[] = [];
  const copiedNodeIds = new Map<string, string>();
  const pastedNodeGroups = new Map<string, string>();
  const pastedCoverTimes = new Map<string, number | null>();
  const createdGroups = new Set<string>();
  state.savingCount += 1;
  setStatus('粘贴画布对象…', 'saving');
  try {
    let source: SvgCanvasDocument | undefined;
    if (cross && nodes.length) {
      try {
        ({ canvas: source } = await apiJson<{ canvas: SvgCanvasDocument }>(
          '/canvases/' + encodeURIComponent(sourceId)
        ));
      } catch (error) {
        if (state.doc?.id === targetId) {
          setStatus('粘贴失败', 'error');
          showToast((error as Error).message, 'error');
        }
        return;
      }
    }
    if (state.doc?.id !== targetId) return;
    const sourceNodes = new Map(source?.nodes.map((node) => [node.id, node]));
    const orderedNodes = sortNodesByAssemblyDependencies(
      nodes.map((node) => ({
        ...node,
        assembly: source ? sourceNodes.get(node.id)?.assembly : node.assembly,
      }))
    );
    pushUndoSnapshot();
    for (const node of orderedNodes) {
      if (state.doc?.id !== targetId) return;
      const groupId = mapped(node.groupId);
      const placement = { x: node.x + offset.x, y: node.y + offset.y, groupId };
      try {
        let result: { canvas: SvgCanvasDocument; node: SvgArtboardNode };
        if (source) {
          result = await post('/artboards/' + encodeURIComponent(node.id) + '/duplicate', {
            ...placement,
            sourceCanvasId: source.id,
            expectedSourceRevision: source.revision,
            expectedRevision: state.doc.revision,
            copiedNodeIds: Object.fromEntries(copiedNodeIds),
          });
        } else {
          const remappedParts = node.assembly?.parts.map((part) => ({
            ...part,
            sourceNodeId: copiedNodeIds.get(part.sourceNodeId) ?? part.sourceNodeId,
          }));
          if (
            node.assembly &&
            remappedParts &&
            node.assembly.parts.some((part) => copiedNodeIds.has(part.sourceNodeId))
          ) {
            result = await post('/assemblies', {
              ...placement,
              title: clipboard ? node.title : node.title + ' 副本',
              width: node.assembly.width,
              height: node.assembly.height,
              parts: remappedParts,
              groups: node.assembly.groups,
              spec: node.spec?.source === 'explicit' ? node.spec : undefined,
              expectedRevision: state.doc.revision,
            });
          } else {
            result = await post('/artboards/' + encodeURIComponent(node.id) + '/duplicate', {
              ...placement,
              ...(clipboard ? { title: node.title } : {}),
              expectedRevision: state.doc.revision,
            });
          }
        }
        if (state.doc?.id !== targetId) return;
        mergeServerCanvasResponse(result.canvas, { addedNodeIds: [result.node.id] });
        copiedNodeIds.set(node.id, result.node.id);
        if (
          !source &&
          node.coverTimeMs !== undefined &&
          node.coverTimeMs !== result.node.coverTimeMs
        ) {
          pastedCoverTimes.set(result.node.id, node.coverTimeMs);
        }
        if (groupId) {
          createdGroups.add(groupId);
          pastedNodeGroups.set(result.node.id, groupId);
        }
        createdIds.push(result.node.id);
      } catch (error) {
        const err = error as Error & { code?: string };
        errors.push(
          source && err.code === 'REVISION_CONFLICT'
            ? '源画布或目标画布在粘贴期间更新，请重试粘贴。'
            : err.message
        );
      }
    }
    const copiedPlugins = new Map<string, string>();
    const copiedImages = new Map<string, string>();
    const copiedVideos = new Map<string, { videoPath: string; assetHash: string }>();
    const copyImage = async (imagePath: string) => {
      const existing = copiedImages.get(imagePath);
      if (existing) return existing;
      const copied = await post<{ imagePath: string }>('/images/copy', {
        sourceCanvasId: sourceId,
        imagePath,
      });
      copiedImages.set(imagePath, copied.imagePath);
      return copied.imagePath;
    };
    const copiedItemIds = new Map<string, string>();
    for (const item of sourceItems) {
      if (state.doc?.id !== targetId) return;
      const clone = structuredClone(item);
      clone.id = makeItemId(clone.type);
      delete clone.locked;
      clone.x += offset.x;
      clone.y += offset.y;
      clone.groupId = mapped(clone.groupId);
      try {
        if (clone.type === 'image') {
          // Strip transient in-flight job metadata so duplicating never creates orphan generating cards.
          const gen = clone.generation as Record<string, unknown> | undefined;
          if (gen) {
            for (const k of [
              'attemptId',
              'jobId',
              'requestId',
              'batchId',
              'batchIndex',
              'batchSize',
              'executionState',
              'deliveryState',
              'recoverable',
              'stopWaiting',
              'error',
              'startedAt',
            ]) {
              delete gen[k];
            }
          }
          if (!clone.imagePath) {
            if (clone.status === 'generating') clone.status = 'stopped';
          } else if (cross) {
            clone.imagePath = await copyImage(clone.imagePath);
            clone.status = 'ready';
          } else if (clone.status === 'generating') {
            clone.status = 'ready';
          }
        } else if (clone.type === 'video') {
          if (cross && clone.videoPath) {
            const sourcePath = clone.videoPath;
            const copied =
              copiedVideos.get(sourcePath) ??
              (await post<{ videoPath: string; assetHash: string }>('/videos/copy', {
                sourceCanvasId: sourceId,
                videoPath: sourcePath,
              }));
            copiedVideos.set(sourcePath, copied);
            Object.assign(clone, copied, { status: 'ready' });
          }
          if (cross && clone.posterPath) clone.posterPath = await copyImage(clone.posterPath);
          const gen = clone.generation as Record<string, unknown> | undefined;
          if (gen) {
            for (const k of [
              'attemptId',
              'taskId',
              'requestId',
              'executionState',
              'stopWaiting',
              'error',
              'startedAt',
              'remoteStatus',
              'lastQueriedAt',
            ]) {
              delete gen[k];
            }
          }
          if (!clone.videoPath && clone.status === 'generating') {
            clone.status = 'stopped';
          }
        } else if (clone.type === 'sandbox') {
          if (cross && clone.spec.pluginId) {
            const sourcePluginId = clone.spec.pluginId;
            let pluginId = copiedPlugins.get(sourcePluginId);
            if (!pluginId) {
              const result = await post<{ plugin: { id: string }; canvas?: SvgCanvasDocument }>(
                '/plugins/copy',
                {
                  sourceCanvasId: sourceId,
                  sourcePluginId,
                }
              );
              // The copy writes a revision even though the current route returns only the manifest.
              const latest =
                result.canvas ?? (await apiJson<{ canvas: SvgCanvasDocument }>(route)).canvas;
              if (state.doc?.id !== targetId) return;
              if (latest.id !== targetId || !mergeServerCanvasResponse(latest)) {
                throw new Error('无法同步插件复制后的目标画布版本。');
              }
              pluginId = result.plugin.id;
              copiedPlugins.set(sourcePluginId, pluginId);
            }
            clone.spec.pluginId = pluginId;
          }
          const remapBoardIds = (ids?: string[]) =>
            ids?.flatMap((id) => {
              const cloned = copiedNodeIds.get(id);
              return cloned ? [cloned] : cross ? [] : [id];
            });
          clone.spec.boundNodeIds = remapBoardIds(clone.spec.boundNodeIds);
          if (clone.spec.bindingRule) {
            const binding = clone.spec.bindingRule;
            binding.includeNodeIds = remapBoardIds(binding.includeNodeIds);
            binding.excludeNodeIds = remapBoardIds(binding.excludeNodeIds);
          }
        }
        if (clone.groupId) createdGroups.add(clone.groupId);
        copiedItemIds.set(item.id, clone.id);
        createdItems.push(clone);
        createdIds.push(clone.id);
      } catch (error) {
        errors.push((error as Error).message);
      }
    }
    if (state.doc?.id !== targetId) return;
    const mapItem = (id: string) => copiedItemIds.get(id) ?? (cross ? undefined : id);
    for (const item of createdItems) {
      if (item.type === 'stamp' && item.review) {
        const review = item.review;
        const target =
          copiedNodeIds.get(review.targetNodeId) ?? (cross ? undefined : review.targetNodeId);
        if (!target) delete item.review;
        else {
          review.targetNodeId = target;
          if (review.resolvedByNodeId) {
            review.resolvedByNodeId =
              copiedNodeIds.get(review.resolvedByNodeId) ??
              (cross ? undefined : review.resolvedByNodeId);
          }
        }
      }
      if (item.type !== 'image' && item.type !== 'video') continue;
      delete item.mutationRevision;
      if (item.slotDraft?.referenceItemIds) {
        item.slotDraft.referenceItemIds = item.slotDraft.referenceItemIds.flatMap(
          (id) => mapItem(id) ?? []
        );
      }
      const generation = item.generation;
      if (generation?.sourceItemId) generation.sourceItemId = mapItem(generation.sourceItemId);
      if (item.type === 'image' && item.generation?.refs) {
        item.generation.refs = item.generation.refs.flatMap((ref) => {
          const itemId = mapItem(ref.itemId);
          if (!itemId) return [];
          const imagePath =
            cross && ref.imagePath ? copiedImages.get(ref.imagePath) : ref.imagePath;
          return [{ ...ref, itemId, imagePath }];
        });
      }
    }
    const rawEdges = sourceEdges ?? clipboard?.edges ?? [];
    const idMap = new Map<string, string>([...copiedNodeIds, ...copiedItemIds]);
    const clonedEdges: SvgCanvasEdge[] = rawEdges.flatMap((e) => {
      const fromId = idMap.get(e.fromId);
      const toId = idMap.get(e.toId);
      if (!fromId || !toId || fromId === toId) return [];
      return [
        {
          ...e,
          id: makeItemId('edge'),
          fromId,
          toId,
        },
      ];
    });
    const originalZOrder = sourceZOrder ?? clipboard?.zOrder;
    if (
      createdItems.length ||
      createdGroups.size ||
      clonedEdges.length ||
      pastedCoverTimes.size ||
      (originalZOrder && copiedNodeIds.size > 1)
    ) {
      ensureItems().push(...createdItems);
      if (clonedEdges.length) ensureEdges().push(...clonedEdges);
      const groupRecords = [...groups.values()].filter((group) => createdGroups.has(group.id));
      const byId = new Map((state.doc.groups ?? []).map((group) => [group.id, group]));
      for (const group of groupRecords) byId.set(group.id, group);
      state.doc.groups = [...byId.values()];
      // Use the response from the import even if a later duplicate normalized a pending group.
      for (const node of state.doc.nodes) {
        const groupId = pastedNodeGroups.get(node.id);
        if (groupId) node.groupId = groupId;
        if (pastedCoverTimes.has(node.id)) node.coverTimeMs = pastedCoverTimes.get(node.id);
      }
      if (originalZOrder) {
        const pastedIds = new Set(idMap.values());
        const order = computeUnifiedZOrder(state.doc);
        const pastedOrder = originalZOrder.flatMap((id) => idMap.get(id) ?? []);
        state.doc.zOrder = [
          ...new Set([...order.filter((id) => !pastedIds.has(id)), ...pastedOrder, ...order]),
        ];
      }
      if ((await queueSave()) === false) {
        renderAll();
        syncSelectionDom();
        showToast('部分对象尚未保存。请在画布状态栏核对后重试保存。', 'error');
        return;
      }
      if (state.doc?.id !== targetId) return;
    }
    if (createdIds.length) {
      selectedIds.clear();
      for (const id of createdIds) selectedIds.add(id);
      syncPrimarySelectedId();
      syncSummaryFromDoc(state.doc);
      renderAll();
      syncSelectionDom();
    }
    if (errors.length) {
      setStatus('部分对象粘贴失败', 'error');
      showToast(`已粘贴 ${createdIds.length} 项，失败 ${errors.length} 项：${errors[0]}`, 'error');
    } else {
      showToast(`已粘贴 ${createdIds.length} 个对象`);
      if (!createdItems.length && !createdGroups.size) setStatus('已保存', 'saved');
    }
  } finally {
    state.savingCount = Math.max(0, state.savingCount - 1);
    if (state.pendingRemoteRevision) void refreshCanvasRevision();
  }
}

export async function pasteCanvasClipboard(token?: string) {
  const stored = readStoredClipboard();
  if (token && token !== (stored?.token ?? state.lastCanvasClipboardToken)) {
    showToast('当前画布作用域找不到这次复制的对象。', 'error');
    return;
  }
  if (stored && stored.token !== state.lastCanvasClipboardToken) {
    state.canvasClipboard = stored.data ?? null;
    state.wholeCanvasClipboard = stored.canvas ?? null;
    state.lastCanvasClipboardToken = stored.token;
  }
  if (state.wholeCanvasClipboard) return pasteWholeCanvas(state.wholeCanvasClipboard);
  if (!state.canvasClipboard || !state.doc) return;
  const clipboard = state.canvasClipboard;
  const targetId = state.doc.id;
  await state.saveQueue;
  if (state.doc?.id !== targetId) return;
  await cloneObjectsToCanvas(clipboard.nodeIds, clipboard.items, clipboard.groups, clipboard);
}

export function duplicateSelected() {
  if (!state.doc || selectedIds.size === 0) return;
  const boxes = getSelectedBoxes();
  const nodeIds = boxes.filter((b) => b.kind === 'node').map((b) => b.id);
  const items = boxes
    .filter((b) => b.item)
    .map((b) => JSON.parse(JSON.stringify(b.item!)) as SvgCanvasItem);
  const gids = new Set<string>();
  for (const b of boxes) {
    const gid = getBoxGroupId(b);
    if (gid) gids.add(gid);
  }
  const groups = (state.doc.groups || []).filter((g) => gids.has(g.id)).map((g) => ({ ...g }));
  const copiedSet = new Set(boxes.map((b) => b.id));
  const edges = (state.doc.edges || [])
    .filter((e) => copiedSet.has(e.fromId) && copiedSet.has(e.toId))
    .map((e) => ({ ...e }));
  const zOrder = computeUnifiedZOrder(state.doc).filter((id) => copiedSet.has(id));
  const targetId = state.doc.id;
  void state.saveQueue.then(() => {
    if (state.doc?.id === targetId)
      return cloneObjectsToCanvas(nodeIds, items, groups, undefined, edges, zOrder);
  });
}
