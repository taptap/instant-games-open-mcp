import { createPluginHost } from './pluginHost.js';
import { mountCustomSelect } from './customSelect.js';
import { canvas } from './editorDom.js';
import {
  apiBase,
  ensureItems,
  makeItemId,
  selectedIds,
  stageCoverId,
  setSingleSelection,
  state,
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
import type { SvgSandboxItem } from '../model.js';

export const pluginHost = createPluginHost({
  canvas,
  apiBase,
  renderCoverOnly: Boolean(stageCoverId),
  getDocument: () => state.doc,
  onStageActivity: (active) => {
    if (canvas.hasAttribute('data-stage-active') === active) return;
    canvas.toggleAttribute('data-stage-active', active);
    syncAnimationSelection();
  },
  rawSvgUrl,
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
