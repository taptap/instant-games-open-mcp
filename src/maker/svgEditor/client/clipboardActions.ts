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
import { getBoxGroupId, getSelectedBoxes, pushUndoSnapshot } from './canvasSelection.js';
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
import { clipboardOffset, sortNodesByAssemblyDependencies } from './clipboard.js';
import {
  mergeServerCanvasResponse,
  queueSave,
  refreshCanvasRevision,
  syncSummaryFromDoc,
} from './canvasPersistence.js';
import { renderAll, syncSelectionDom } from './editorView.js';

export function copySelected(): string {
  if (!state.doc || selectedIds.size === 0) return '';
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
      groupId: n.groupId,
    }));
  const copiedSet = new Set(boxes.map((b) => b.id));
  const edges = (state.doc.edges || [])
    .filter((e) => copiedSet.has(e.fromId) && copiedSet.has(e.toId))
    .map((e) => ({ ...e }));
  state.canvasClipboard = { sourceCanvasId: state.doc.id, nodeIds, nodeMeta, items, groups, edges };
  state.lastCanvasClipboardToken = `__MAKER_SVG_CLIPBOARD__:${makeItemId('copy')}`;
  try {
    localStorage.setItem(
      apiBase + ':clipboard',
      JSON.stringify({
        token: state.lastCanvasClipboardToken,
        data: state.canvasClipboard,
      })
    );
  } catch {
    // In-page canvas switching also works with storage disabled.
  }
  state.lastCopyAt = Date.now();
  if (!state.inCopyEvent) {
    try {
      document.execCommand('copy');
    } catch {
      /* Fallback below */
    }
  }
  try {
    void navigator.clipboard?.writeText?.(state.lastCanvasClipboardToken).catch(() => {});
  } catch {
    /* Handled synchronously via copy event when available */
  }
  showToast(`已复制 ${nodeIds.length + items.length} 个对象`);
  return state.lastCanvasClipboardToken;
}

async function cloneObjectsToCanvas(
  nodeIds: string[],
  sourceItems: SvgCanvasItem[],
  sourceGroups: SvgCanvasGroup[],
  clipboard?: NonNullable<typeof state.canvasClipboard>,
  sourceEdges?: SvgCanvasEdge[]
) {
  if (!state.doc || state.savingCount || nodeIds.length + sourceItems.length === 0) return;
  const targetId = state.doc.id;
  const sourceId = clipboard?.sourceCanvasId ?? targetId;
  const cross = targetId !== sourceId;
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
  const createdGroups = new Set<string>();
  const orderedNodes = sortNodesByAssemblyDependencies(nodes);
  state.savingCount += 1;
  setStatus('粘贴画布对象…', 'saving');
  try {
    pushUndoSnapshot();
    for (const node of orderedNodes) {
      if (state.doc?.id !== targetId) return;
      const groupId = mapped(node.groupId);
      const placement = { x: node.x + offset.x, y: node.y + offset.y, groupId };
      try {
        let result: { canvas: SvgCanvasDocument; node: SvgArtboardNode };
        if (cross) {
          const remappedParts =
            node.assembly && node.assembly.parts.every((p) => copiedNodeIds.has(p.sourceNodeId))
              ? node.assembly.parts.map((p) => ({
                  ...p,
                  sourceNodeId: copiedNodeIds.get(p.sourceNodeId)!,
                }))
              : null;
          if (node.assembly && remappedParts) {
            result = await post('/assemblies', {
              ...placement,
              title: node.title,
              width: node.assembly.width,
              height: node.assembly.height,
              parts: remappedParts,
              groups: node.assembly.groups,
              spec: node.spec?.source === 'explicit' ? node.spec : undefined,
              expectedRevision: state.doc.revision,
            });
          } else {
            const response = await fetch(
              `${apiBase}/canvases/${encodeURIComponent(sourceId)}/artboards/${encodeURIComponent(node.id)}/svg`
            );
            if (!response.ok) throw new Error('读取来源画板失败');
            const content = await response.text();
            if (state.doc?.id !== targetId) return;
            result = await post('/import', {
              ...placement,
              title: node.title,
              content,
              width: node.width,
              height: node.height,
              spec: node.spec,
              expectedRevision: state.doc.revision,
            });
          }
        } else {
          result = await post('/artboards/' + encodeURIComponent(node.id) + '/duplicate', {
            ...placement,
            expectedRevision: state.doc.revision,
          });
        }
        if (state.doc?.id !== targetId) return;
        mergeServerCanvasResponse(result.canvas, { addedNodeIds: [result.node.id] });
        copiedNodeIds.set(node.id, result.node.id);
        if (groupId) {
          createdGroups.add(groupId);
          pastedNodeGroups.set(result.node.id, groupId);
        }
        createdIds.push(result.node.id);
      } catch (error) {
        errors.push((error as Error).message);
      }
    }
    const copiedPlugins = new Map<string, string>();
    const copiedImages = new Map<string, string>();
    const copiedItemIds = new Map<string, string>();
    for (const item of sourceItems) {
      if (state.doc?.id !== targetId) return;
      const clone = structuredClone(item);
      clone.id = makeItemId(clone.type);
      delete clone.locked;
      clone.x += offset.x;
      clone.y += offset.y;
      clone.groupId = mapped(clone.groupId);
      copiedItemIds.set(item.id, clone.id);
      try {
        if (cross && clone.type === 'image') {
          const oldPath = clone.imagePath;
          let imagePath = copiedImages.get(oldPath);
          if (!imagePath) {
            ({ imagePath } = await post<{ imagePath: string }>('/images/copy', {
              sourceCanvasId: sourceId,
              imagePath: oldPath,
            }));
            copiedImages.set(oldPath, imagePath);
          }
          clone.imagePath = imagePath;
        } else if (cross && clone.type === 'sandbox') {
          if (clone.spec.pluginId) {
            const sourcePluginId = clone.spec.pluginId;
            let pluginId = copiedPlugins.get(sourcePluginId);
            if (!pluginId) {
              const result = await post<{ plugin: { id: string } }>('/plugins/copy', {
                sourceCanvasId: sourceId,
                sourcePluginId,
              });
              pluginId = result.plugin.id;
              copiedPlugins.set(sourcePluginId, pluginId);
            }
            clone.spec.pluginId = pluginId;
          }
          if (clone.spec.boundNodeIds) {
            clone.spec.boundNodeIds = clone.spec.boundNodeIds.flatMap((id) => {
              const cloned = copiedNodeIds.get(id);
              return cloned ? [cloned] : [];
            });
          }
        }
        if (clone.groupId) createdGroups.add(clone.groupId);
        createdItems.push(clone);
        createdIds.push(clone.id);
      } catch (error) {
        errors.push((error as Error).message);
      }
    }
    if (state.doc?.id !== targetId) return;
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
    if (createdItems.length || createdGroups.size || clonedEdges.length) {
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
      }
      queueSave();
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
  if (token && token !== state.lastCanvasClipboardToken) {
    try {
      const stored = JSON.parse(localStorage.getItem(apiBase + ':clipboard') ?? 'null') as {
        token: string;
        data: typeof state.canvasClipboard;
      } | null;
      if (stored?.token !== token || !stored.data) return;
      state.canvasClipboard = stored.data;
      state.lastCanvasClipboardToken = token;
    } catch {
      return;
    }
  }
  if (!state.canvasClipboard || !state.doc) return;
  const clipboard = state.canvasClipboard;
  await state.saveQueue;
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
  void state.saveQueue.then(() => cloneObjectsToCanvas(nodeIds, items, groups, undefined, edges));
}
