import {
  selectedIds,
  selectedNode,
  state,
  syncPrimarySelectedId,
  touchHotArtboard,
} from './editorState.js';
import { inspectorPanel, world } from './editorDom.js';
import { pluginHost, selectedSandboxItem } from './stage.js';
import { renderInspector, setInspectorOpen } from './inspector.js';
import { positionSelectionBar, renderGroupOutlines } from './canvasSelection.js';
import { syncAnimationSelection } from './controlsRuntime.js';
import { scheduleSelectionSave, subscribeToCanvas } from './canvasPersistence.js';
import { renderCanvasMenu } from './canvasMenu.js';
import { reconcileArtboardLod, renderArtboards } from './artboardView.js';
import { renderCanvasItems } from './canvasItems.js';
import { updateView } from './camera.js';
import { renderWires } from './wires.js';
import { renderMinimap } from './navigation.js';
import { beginCanvasPerformance } from './performanceMetrics.js';
import { renderReviewQueue, syncReviewPopover } from './reviewWorkflow.js';
import { getWorkspaceMode, syncWorkbenchShell } from './workbenchShell.js';

export function syncSelectionDom() {
  syncPrimarySelectedId();
  if (state.selectedId) touchHotArtboard(state.selectedId);
  for (const el of Array.from(world.querySelectorAll<HTMLElement>('.artboard'))) {
    el.dataset.selected = String(selectedIds.has(el.dataset.nodeId || ''));
  }
  for (const el of Array.from(world.querySelectorAll<HTMLElement>('.canvas-item'))) {
    el.dataset.selected = String(selectedIds.has(el.dataset.itemId || ''));
  }
  // Auto-open detail inspector in Studio mode when selecting an artboard or sandbox stage (unless user explicitly closed it!)
  if (
    getWorkspaceMode() === 'studio' &&
    selectedIds.size > 0 &&
    !state.inspectorManuallyClosed &&
    inspectorPanel.hidden &&
    (Boolean(selectedNode()) || Boolean(selectedSandboxItem()))
  ) {
    setInspectorOpen(true, state.activeTab === 'boards' ? 'qa' : state.activeTab);
  }
  syncWorkbenchShell();
  reconcileArtboardLod();
  renderWires();
  renderGroupOutlines();
  positionSelectionBar();
  renderInspector();
  renderMinimap();
  syncAnimationSelection();
  scheduleSelectionSave();
}

export function renderAll() {
  const finish = beginCanvasPerformance('画布重绘', state.doc?.title);
  subscribeToCanvas();
  renderCanvasMenu();
  if (state.selectedId) touchHotArtboard(state.selectedId);
  renderArtboards();
  renderCanvasItems();
  renderWires();
  renderGroupOutlines();
  syncWorkbenchShell();
  renderInspector();
  renderReviewQueue();
  syncReviewPopover();
  pluginHost.syncWindow();
  syncAnimationSelection();
  updateView();
  finish?.();
}
