import {
  selectedIds,
  selectedNode,
  state,
  syncPrimarySelectedId,
  touchHotArtboard,
} from './editorState.js';
import { collabAgentsPill, inspectorPanel, world } from './editorDom.js';
import { pluginHost, selectedSandboxItem } from './stage.js';
import { renderInspector, setInspectorOpen } from './inspector.js';
import { selectedImageItem } from './imageInspector.js';
import { selectedVideoItem } from './videoInspector.js';
import { getCanvasPreference } from './canvasSettings.js';
import { createBrandSparkSvg } from './cardFeedback.js';
import { fitWorldRectInCanvas } from './navigation.js';
import { positionSelectionBar, renderGroupOutlines } from './canvasSelection.js';
import { syncAnimationSelection } from './controlsRuntime.js';
import { scheduleSelectionSave, subscribeToCanvas } from './canvasPersistence.js';
import { renderCanvasMenu } from './canvasMenu.js';
import {
  reconcileArtboardLod,
  renderArtboards,
  syncAllArtboardParticleOverlays,
} from './artboardView.js';
import { renderCanvasItems } from './canvasItems.js';
import { updateView } from './camera.js';
import { renderWires } from './wires.js';
import { renderMinimap } from './navigation.js';
import { beginCanvasPerformance } from './performanceMetrics.js';
import { renderReviewQueue, syncReviewPopover } from './reviewWorkflow.js';
import { getWorkspaceMode, syncWorkbenchShell } from './workbenchShell.js';

let collabFocusCursor = 0;

function syncCollabAgentsPill() {
  if (!collabAgentsPill || !state.doc) return;
  const activeTargets: Array<{
    id: string;
    rect: { x: number; y: number; width: number; height: number };
    agent?: string;
  }> = [];
  for (const n of state.doc.nodes) {
    if (n.generationPending) {
      activeTargets.push({ id: n.id, rect: n });
    }
  }
  for (const item of state.doc.items || []) {
    if (item.type === 'image') {
      const ext = item as typeof item & {
        status?: string;
        generation?: { agentId?: string; provider?: string; jobId?: string };
      };
      if (ext.status === 'generating' && !(ext.generation?.provider === 'mcp' && !ext.generation?.jobId)) {
        activeTargets.push({ id: item.id, rect: item, agent: ext.generation?.agentId });
      }
    } else if (item.type === 'video') {
      if (
        item.status === 'generating' &&
        !(item.generation?.provider === 'mcp' && !item.generation?.taskId)
      ) {
        activeTargets.push({ id: item.id, rect: item, agent: item.generation?.agentId });
      }
    }
  }
  if (activeTargets.length === 0) {
    collabAgentsPill.hidden = true;
    return;
  }
  const uniqueAgents = new Set(activeTargets.map((t) => t.agent).filter(Boolean));
  collabAgentsPill.hidden = false;
  collabAgentsPill.replaceChildren();
  const spark = createBrandSparkSvg('collab-spark-mini');
  const txt = document.createElement('span');
  txt.textContent =
    uniqueAgents.size > 1
      ? `${uniqueAgents.size} 个 Agent · ${activeTargets.length} 任务`
      : `${activeTargets.length} 个生成中`;
  collabAgentsPill.append(spark, txt);
  collabAgentsPill.onclick = () => {
    const pick = activeTargets[collabFocusCursor % activeTargets.length];
    collabFocusCursor += 1;
    selectedIds.clear();
    selectedIds.add(pick.id);
    syncSelectionDom();
    fitWorldRectInCanvas(pick.rect, true);
  };
}

export function syncSelectionDom() {
  syncPrimarySelectedId();
  if (state.selectedId) touchHotArtboard(state.selectedId);
  for (const el of Array.from(world.querySelectorAll<HTMLElement>('.artboard'))) {
    el.dataset.selected = String(selectedIds.has(el.dataset.nodeId || ''));
  }
  for (const el of Array.from(world.querySelectorAll<HTMLElement>('.canvas-item'))) {
    el.dataset.selected = String(selectedIds.has(el.dataset.itemId || ''));
  }
  // Auto-open detail inspector in Studio mode when selecting an artboard, image, or sandbox stage
  if (
    getWorkspaceMode() === 'studio' &&
    getCanvasPreference('autoOpenInspector') &&
    selectedIds.size > 0 &&
    !state.inspectorManuallyClosed &&
    inspectorPanel.hidden &&
    (Boolean(selectedNode()) ||
      Boolean(selectedImageItem()) ||
      Boolean(selectedVideoItem()) ||
      Boolean(selectedSandboxItem()))
  ) {
    setInspectorOpen(true, state.activeTab === 'boards' ? 'qa' : state.activeTab);
  }
  syncWorkbenchShell();
  reconcileArtboardLod();
  syncAllArtboardParticleOverlays();
  renderGroupOutlines();
  renderWires();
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
  renderGroupOutlines();
  renderWires();
  syncWorkbenchShell();
  syncCollabAgentsPill();
  renderInspector();
  renderReviewQueue();
  syncReviewPopover();
  pluginHost.syncWindow();
  syncAnimationSelection();
  updateView();
  finish?.();
}
