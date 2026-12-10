import { createPluginHost } from './pluginHost.js';
import { mountCustomSelect } from './customSelect.js';
import { canvas } from './editorDom.js';
import {
  apiBase,
  ensureItems,
  makeItemId,
  params,
  selectedIds,
  stageCoverId,
  setSingleSelection,
  state,
  timelinePlayers,
} from './editorState.js';
import { rawSvgUrl } from './artboardView.js';
import { apiJson, showToast } from './api.js';
import { renderCanvasItems } from './canvasItems.js';
import { ensureCanvas, queueSave, runSerializedMutation } from './canvasPersistence.js';
import { askConfirm, openSpecDocModal } from './dialogs.js';
import { clientToWorld } from './camera.js';
import { pushUndoSnapshot } from './canvasSelection.js';
import { renderAll, syncSelectionDom } from './editorView.js';
import { syncAnimationSelection } from './controlsRuntime.js';
import { setReviewQueueOpen } from './reviewWorkflow.js';
import type { SvgArtboardNode, SvgSandboxItem } from '../model.js';

const pausedByStagePlayerIds = new Set<string>();

export const pluginHost = createPluginHost({
  canvas,
  apiBase,
  renderCoverOnly: Boolean(stageCoverId),
  captureCover: Boolean(stageCoverId) && params.get('captureStageCover') === '1',
  getDocument: () => state.doc,
  onStageActivity: (active) => {
    if (canvas.hasAttribute('data-stage-active') === active) return;
    canvas.toggleAttribute('data-stage-active', active);
    if (active) {
      // Freeze active canvas timelines without losing user's play state across Stage modal
      pausedByStagePlayerIds.clear();
      for (const [id, player] of timelinePlayers.entries()) {
        if (player.playing) {
          pausedByStagePlayerIds.add(id);
          player.toggle();
        }
      }
      setReviewQueueOpen(false);
      window.dispatchEvent(
        new CustomEvent('maker-overlay-open', { detail: { source: 'stage-modal' } })
      );
    } else if (pausedByStagePlayerIds.size > 0) {
      for (const id of pausedByStagePlayerIds) {
        const player = timelinePlayers.get(id);
        if (player?.available && !player.playing) player.toggle();
      }
      pausedByStagePlayerIds.clear();
    }
    syncAnimationSelection();
  },
  rawSvgUrl,
  confirmWriteback: (title, summary) =>
    askConfirm({
      title: '回写画板「' + title + '」',
      message: '写回画板权威源，不影响舞台预览状态，也不会直接同步到游戏工程。\n\n' + summary,
      confirmLabel: '写回画板',
    }),
  writeback: async ({ canvasId, stageId, nodeId, version, change, stillActive, onDispatch }) => {
    const result = await runSerializedMutation(canvasId, '回写画板…', async () => {
      if (!stillActive()) throw new Error('验收台、画板版本或绑定已变更，请重新读取并确认。');
      onDispatch();
      const receipt = await apiJson<{ node: SvgArtboardNode; canvas: { revision: number } }>(
        '/canvases/' +
          [canvasId, 'stages', stageId, 'boards', nodeId, 'writeback']
            .map(encodeURIComponent)
            .join('/'),
        { method: 'POST', body: JSON.stringify({ ...version, change }) }
      );
      state.pendingRemoteRevision = Math.max(state.pendingRemoteRevision, receipt.canvas.revision);
      return receipt.node.mutationRevision ?? 0;
    });
    if (result === null || result === undefined) throw new Error('画板回写已取消。');
    return result;
  },
  listPlugins: async (id) =>
    (
      await apiJson<{
        plugins: Array<{ id: string; name: string; version: string; entry: string }>;
      }>('/canvases/' + encodeURIComponent(id) + '/plugins')
    ).plugins,
  removeUnusedPlugin: async (canvasId, plugin) => {
    if (
      !(await askConfirm({
        title: '删除未绑定插件',
        message: `确定删除「${plugin.name}」？此插件没有验收台绑定，删除后无法撤销。`,
        confirmLabel: '确认删除',
        danger: true,
      }))
    )
      return false;
    try {
      return Boolean(
        await runSerializedMutation(canvasId, '删除插件…', async () => {
          const revision = state.doc!.revision;
          await apiJson(
            '/canvases/' +
              encodeURIComponent(canvasId) +
              '/plugins/' +
              encodeURIComponent(plugin.id) +
              '?onlyUnused=true&expectedRevision=' +
              revision,
            { method: 'DELETE' }
          );
          state.pendingRemoteRevision = Math.max(state.pendingRemoteRevision, revision + 1);
          showToast('已删除未绑定插件');
          return true;
        })
      );
    } catch (error) {
      showToast((error as Error).message, 'error');
      return false;
    }
  },
  update: () => {
    renderCanvasItems();
    queueSave();
  },
  guide: () => void openSpecDocModal('iframe-plugin-sdk'),
  toast: showToast,
  mountSelect: mountCustomSelect,
});

export async function createSandboxStageAt(x?: number, y?: number) {
  try {
    const current = await ensureCanvas();
    const [cx, cy] = clientToWorld(
      canvas.getBoundingClientRect().left + canvas.clientWidth / 2,
      canvas.getBoundingClientRect().top + canvas.clientHeight / 2
    );
    pushUndoSnapshot();
    const id = makeItemId('stage');
    ensureItems().push({
      id,
      type: 'sandbox',
      x: x ?? cx - 220,
      y: y ?? cy - 140,
      width: 440,
      height: 280,
      spec: {
        schema: 1,
        title: '项目验收台',
        sceneType: 'plugin-iframe',
        background: 'studio-dark',
      },
    });
    if (state.doc !== current) return;
    setSingleSelection(id);
    renderAll();
    syncSelectionDom();
    queueSave();
  } catch (error) {
    showToast((error as Error).message, 'error');
  }
}

export function selectedSandboxItem(): SvgSandboxItem | undefined {
  if (!state.doc || selectedIds.size !== 1) return undefined;
  const onlyId = Array.from(selectedIds)[0];
  return (state.doc.items || []).find(
    (i): i is SvgSandboxItem => i.type === 'sandbox' && i.id === onlyId
  );
}
