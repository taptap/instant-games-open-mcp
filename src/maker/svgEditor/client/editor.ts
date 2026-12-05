import {
  type EditorInfo,
  type InspectorTab,
  params,
  selectedNode,
  setSingleSelection,
  state,
} from './editorState.js';
import { closeCustomSelectPopover, customSelectMap } from './customSelect.js';
import {
  addSandboxBtn,
  addSvgBtn,
  assemblyEditDoneBtn,
  canvas,
  canvasBundleInput,
  canvasMenu,
  canvasMenuTrigger,
  canvasTitleText,
  closeComposePanelBtn,
  closeDeliverPanelBtn,
  closeImportPanelBtn,
  closeShortcutsPanelBtn,
  composeSvgBtn,
  composeTitleInput,
  confirmBackdrop,
  confirmCancelBtn,
  confirmCloseBtn,
  confirmComposeBtn,
  confirmDeliverBtn,
  confirmOkBtn,
  copyCanvasIdBtn,
  deleteArtboardBtn,
  deliverPanel,
  deliverPathInput,
  deliverSvgBtn,
  dockGrip,
  dockSnapPreview,
  downloadSvgBtn,
  duplicateArtboardBtn,
  editAssemblyBtn,
  emptyImportBundleBtn,
  emptyImportSvgBtn,
  emptyNewSvgBtn,
  emptySdkGuideBtn,
  emptyTutorialCanvasBtn,
  exportCanvasBundleBtn,
  globalMotionBtn,
  importCanvasBundleBtn,
  importSvgBtn,
  inspectArtboardBtn,
  inspectorPanel,
  inspectorTabs,
  inspectorToggle,
  localSvgInput,
  lockArtboardBtn,
  menuSdkGuideBtn,
  minimapToggleBtn,
  newCanvasBtn,
  openSdkGuideBtn,
  openTutorialCanvasBtn,
  pickLocalSvgBtn,
  projectSvgFilter,
  redoBtn,
  refreshProjectSvgsBtn,
  resetViewBtn,
  searchJumpBtn,
  shortcutsBtn,
  shortcutsPanel,
  specDocBackdrop,
  specDocCloseBtn,
  specDocCode,
  specDocCopyBtn,
  specDocDownloadBtn,
  tools,
  undoBtn,
  zoomIn,
  zoomOut,
} from './editorDom.js';
import { closeSpecDocModal, openSpecDocModal, settleConfirm } from './dialogs.js';
import { apiJson, setStatus, showToast } from './api.js';
import { bindEditorInput, hideTooltip, showTooltipFor } from './editorInput.js';
import { applyDockEdge, setShortcutsOpen, setTool, updateToolIndicator } from './toolbar.js';
import { setInspectorOpen } from './inspector.js';
import { setCanvasMenuOpen } from './canvasMenu.js';
import { positionSelectionBar, redo, toggleLockSelected, undo } from './canvasSelection.js';
import { fitAllNodes, focusNodeAt, updateView, zoomBy } from './camera.js';
import { notifyVisibilityChanged } from './frameTicker.js';
import { openSearchPalette, toggleMinimap } from './navigation.js';
import { reconcileArtboardLod } from './artboardView.js';
import {
  createNewCanvas,
  loadCanvas,
  openTutorialCanvas,
  pollExternalUpdates,
} from './canvasPersistence.js';
import {
  confirmDeliver,
  createBlankSvg,
  deleteSelectedArtboard,
  downloadSelectedSvg,
  exportCurrentCanvasBundleAction,
  importCanvasBundleFile,
  importLocalFile,
  openDeliverPanel,
  openImportPanel,
  refreshProjectSvgs,
  renderProjectSvgList,
  setImportOpen,
} from './importExport.js';
import { renameCurrentCanvas } from './artboardView.js';
import {
  enterAssemblyEditMode,
  exitAssemblyEditMode,
  openComposePanel,
  setComposeOpen,
  submitCompose,
} from './assembly.js';
import { duplicateSelected } from './clipboardActions.js';
import { createSandboxStageAt } from './stage.js';
import { renderAll, syncSelectionDom } from './editorView.js';
import { syncAnimationSelection } from './controlsRuntime.js';
import type { SvgCanvasSummary } from '../model.js';
import { bindInteractions } from './interactions.js';
import { bindEditorShortcuts } from './editorShortcuts.js';

function pickDockEdge(clientX: number, clientY: number): 'bottom' | 'left' | 'right' | 'top' {
  const rect = canvas.getBoundingClientRect();
  const relX = (clientX - rect.left) / Math.max(1, rect.width);
  const relY = (clientY - rect.top) / Math.max(1, rect.height);
  const distLeft = relX;
  const distRight = 1 - relX;
  const distTop = relY;
  const distBottom = 1 - relY;
  const minDist = Math.min(distLeft, distRight, distTop, distBottom);
  if (minDist === distLeft) return 'left';
  if (minDist === distRight) return 'right';
  if (minDist === distTop) return 'top';
  return 'bottom';
}

const finishDockDrag = (event: PointerEvent) => {
  if (
    !state.interaction ||
    state.interaction.kind !== 'dock-drag' ||
    state.interaction.pointerId !== event.pointerId
  ) {
    return;
  }
  const edge = state.interaction.targetEdge;
  state.interaction = undefined;
  dockSnapPreview.hidden = true;
  applyDockEdge(edge, true);
};

async function init() {
  const requestedCanvasId = params.get('canvasId');
  state.unavailableCanvasLink = requestedCanvasId !== null;
  try {
    const savedDock = window.localStorage.getItem('maker-svg-tools-dock');
    if (
      savedDock === 'bottom' ||
      savedDock === 'left' ||
      savedDock === 'right' ||
      savedDock === 'top'
    ) {
      applyDockEdge(savedDock, false);
    }
  } catch {
    /* Ignore storage errors */
  }
  updateToolIndicator();
  updateView();
  try {
    const [info, list] = await Promise.all([
      apiJson<EditorInfo>('/info'),
      apiJson<{ canvases: SvgCanvasSummary[] }>('/canvases'),
    ]);
    state.editorInfo = info;
    state.summaries = list.canvases;
    if (requestedCanvasId !== null) {
      if (state.summaries.some((item) => item.id === requestedCanvasId)) {
        await loadCanvas(requestedCanvasId, true);
      } else {
        renderAll();
        setStatus('画布不在当前存储范围', 'error');
        showToast('找不到链接中的画布，请核对控制台或项目后再打开。', 'error');
      }
    } else if (state.summaries.length > 0) {
      await loadCanvas(state.summaries[0].id, true);
    } else {
      await openTutorialCanvas(true);
    }
  } catch (error) {
    renderAll();
    setStatus('加载失败', 'error');
    showToast((error as Error).message || '初始化 SVG 画布失败。', 'error');
  }
  document.addEventListener('visibilitychange', () => {
    notifyVisibilityChanged();
    syncAnimationSelection();
    if (!document.hidden) void pollExternalUpdates();
  });
  window.setInterval(() => {
    if (
      !state.eventStream ||
      state.eventStream.readyState !== EventSource.OPEN ||
      state.pendingRemoteRevision
    ) {
      void pollExternalUpdates();
    }
  }, 1500);
}

export function mountSvgCanvas(markdownNodes: (tokens: unknown[]) => DocumentFragment) {
  state.markdownNodes = markdownNodes;

  document.addEventListener('pointerdown', (ev) => {
    if (!state.activeCustomSelectPopover) return;
    const t = ev.target as Element | null;
    if (
      t?.closest('.custom-select-popover') ||
      (state.activeCustomSelectOwner &&
        t?.closest('.custom-select-trigger') ===
          customSelectMap.get(state.activeCustomSelectOwner)?.trigger)
    ) {
      return;
    }
    closeCustomSelectPopover();
  });

  window.addEventListener('resize', () => closeCustomSelectPopover());

  confirmCancelBtn.addEventListener('click', () => settleConfirm(false));

  confirmCloseBtn.addEventListener('click', () => settleConfirm(false));

  confirmOkBtn.addEventListener('click', () => settleConfirm(true));

  confirmBackdrop.addEventListener('pointerdown', (ev) => {
    if (ev.target === confirmBackdrop) settleConfirm(false);
  });

  specDocCloseBtn.addEventListener('click', () => closeSpecDocModal());

  specDocBackdrop.addEventListener('pointerdown', (ev) => {
    if (ev.target === specDocBackdrop) closeSpecDocModal();
  });

  specDocCopyBtn.addEventListener('click', () => {
    const val = specDocCode.value;
    if (!val) return;
    const copyFallback = () => {
      const field = specDocCode.hidden ? document.createElement('textarea') : specDocCode;
      if (field !== specDocCode) {
        field.value = val;
        field.readOnly = true;
        field.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
        specDocCopyBtn.parentElement?.append(field);
      }
      let copied = false;
      try {
        field.select();
        copied = document.execCommand('copy');
      } catch {
        /* Use the download button if clipboard access is blocked. */
      } finally {
        if (field !== specDocCode) field.remove();
        specDocCopyBtn.focus();
      }
      showToast(copied ? '已复制规范原文' : '复制失败，请下载原文件', copied ? undefined : 'error');
    };
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(val).then(() => showToast('已复制规范原文'), copyFallback);
    } else {
      copyFallback();
    }
  });

  specDocDownloadBtn.addEventListener('click', () => {
    const cur =
      state.cachedSpecDocs?.find((d) => d.id === state.activeSpecDocId) ||
      state.cachedSpecDocs?.[0];
    if (!cur) return;
    const textOut =
      typeof cur.content === 'string' ? cur.content : JSON.stringify(cur.content, null, 2) + '\n';
    const isText = typeof cur.content === 'string';
    const blob = new Blob([textOut], {
      type: isText ? 'text/markdown; charset=utf-8' : 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = cur.fileName;
    document.body.append(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  });

  canvas.addEventListener('pointerover', (event) => {
    const host = (event.target as Element | null)?.closest<HTMLElement>('[data-tooltip]');
    if (host) showTooltipFor(host);
  });

  canvas.addEventListener('pointerout', (event) => {
    const host = (event.target as Element | null)?.closest<HTMLElement>('[data-tooltip]');
    if (host) hideTooltip();
  });

  for (const button of tools) {
    button.addEventListener('click', () => setTool(button.dataset.tool!));
  }

  for (const tab of inspectorTabs) {
    tab.addEventListener('click', () => {
      state.inspectorManuallyClosed = false;
      state.activeTab = tab.dataset.tab as InspectorTab;
      setInspectorOpen(true, state.activeTab);
    });
  }

  canvasMenuTrigger.addEventListener('click', () => setCanvasMenuOpen(canvasMenu.hidden));

  undoBtn.addEventListener('click', () => undo());

  redoBtn.addEventListener('click', () => redo());

  searchJumpBtn.addEventListener('click', () => openSearchPalette());

  minimapToggleBtn.addEventListener('click', () => toggleMinimap());

  lockArtboardBtn.addEventListener('click', () => toggleLockSelected());

  inspectorToggle.addEventListener('click', () => {
    const willOpen = inspectorPanel.hidden;
    state.inspectorManuallyClosed = !willOpen;
    setInspectorOpen(willOpen);
  });

  inspectArtboardBtn.addEventListener('click', () => {
    state.inspectorManuallyClosed = false;
    setInspectorOpen(true, 'qa');
  });

  shortcutsBtn.addEventListener('click', () => setShortcutsOpen(shortcutsPanel.hidden));

  closeShortcutsPanelBtn.addEventListener('click', () => setShortcutsOpen(false));

  zoomIn.addEventListener('click', () =>
    zoomBy(1.25, canvas.clientWidth / 2, canvas.clientHeight / 2, true)
  );

  zoomOut.addEventListener('click', () =>
    zoomBy(0.8, canvas.clientWidth / 2, canvas.clientHeight / 2, true)
  );

  resetViewBtn.addEventListener('click', () => fitAllNodes(true));

  newCanvasBtn.addEventListener('click', () => void createNewCanvas());

  openTutorialCanvasBtn.addEventListener('click', () => void openTutorialCanvas());

  emptyTutorialCanvasBtn.addEventListener('click', () => void openTutorialCanvas());

  copyCanvasIdBtn.addEventListener('click', async () => {
    if (!state.doc) return;
    const canvasId = state.doc.id;
    try {
      await navigator.clipboard.writeText(canvasId);
      showToast('已复制画布 ID');
    } catch {
      showToast('复制失败，请从地址栏复制 canvasId', 'error');
    }
  });

  exportCanvasBundleBtn.addEventListener('click', () => void exportCurrentCanvasBundleAction());

  importCanvasBundleBtn.addEventListener('click', () => {
    setCanvasMenuOpen(false);
    canvasBundleInput.click();
  });

  emptyImportBundleBtn.addEventListener('click', () => canvasBundleInput.click());

  canvasBundleInput.addEventListener('change', () => {
    const file = canvasBundleInput.files?.[0];
    canvasBundleInput.value = '';
    if (file) void importCanvasBundleFile(file);
  });

  openSdkGuideBtn.addEventListener('click', () => void openSpecDocModal('canvas-handbook'));

  menuSdkGuideBtn.addEventListener('click', () => {
    setCanvasMenuOpen(false);
    void openSpecDocModal('iframe-plugin-sdk');
  });

  emptySdkGuideBtn.addEventListener('click', () => void openSpecDocModal('canvas-handbook'));

  canvasTitleText.addEventListener('dblclick', (event) => {
    event.stopPropagation();
    renameCurrentCanvas();
  });

  editAssemblyBtn.addEventListener('click', () => {
    const node = selectedNode();
    if (node?.assembly) enterAssemblyEditMode(node.id);
  });

  assemblyEditDoneBtn.addEventListener('click', () => exitAssemblyEditMode());

  duplicateArtboardBtn.addEventListener('click', () => duplicateSelected());

  dockGrip.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || state.interaction) return;
    event.preventDefault();
    event.stopPropagation();
    hideTooltip();
    const targetEdge = pickDockEdge(event.clientX, event.clientY);
    state.interaction = {
      kind: 'dock-drag',
      pointerId: event.pointerId,
      targetEdge,
    };
    dockSnapPreview.dataset.edge = targetEdge;
    dockSnapPreview.hidden = false;
    try {
      dockGrip.setPointerCapture(event.pointerId);
    } catch {
      /* Ignore capture errors */
    }
  });

  dockGrip.addEventListener('pointermove', (event) => {
    if (
      !state.interaction ||
      state.interaction.kind !== 'dock-drag' ||
      state.interaction.pointerId !== event.pointerId
    ) {
      return;
    }
    const edge = pickDockEdge(event.clientX, event.clientY);
    state.interaction.targetEdge = edge;
    dockSnapPreview.dataset.edge = edge;
  });

  dockGrip.addEventListener('pointerup', finishDockDrag);

  dockGrip.addEventListener('pointercancel', finishDockDrag);

  dockGrip.addEventListener('lostpointercapture', finishDockDrag);

  addSvgBtn.addEventListener('click', () => void createBlankSvg());

  emptyNewSvgBtn.addEventListener('click', () => void createBlankSvg());

  importSvgBtn.addEventListener('click', () => openImportPanel());

  emptyImportSvgBtn.addEventListener('click', () => openImportPanel());

  composeSvgBtn.addEventListener('click', () => openComposePanel());

  addSandboxBtn.addEventListener('click', () => void createSandboxStageAt());

  closeComposePanelBtn.addEventListener('click', () => setComposeOpen(false));

  confirmComposeBtn.addEventListener('click', () => void submitCompose());

  composeTitleInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void submitCompose();
    }
  });

  closeImportPanelBtn.addEventListener('click', () => setImportOpen(false));

  refreshProjectSvgsBtn.addEventListener('click', () => void refreshProjectSvgs());

  projectSvgFilter.addEventListener('input', () => renderProjectSvgList());

  pickLocalSvgBtn.addEventListener('click', () => localSvgInput.click());

  localSvgInput.addEventListener('change', () => {
    const files = Array.from(localSvgInput.files || []);
    localSvgInput.value = '';
    for (const file of files) void importLocalFile(file);
  });

  deliverSvgBtn.addEventListener('click', () => openDeliverPanel());

  closeDeliverPanelBtn.addEventListener('click', () => {
    deliverPanel.hidden = true;
    positionSelectionBar();
  });

  confirmDeliverBtn.addEventListener('click', () => void confirmDeliver(false));

  deliverPathInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void confirmDeliver(false);
    }
  });

  downloadSvgBtn.addEventListener('click', () => void downloadSelectedSvg());

  deleteArtboardBtn.addEventListener('click', () => deleteSelectedArtboard());

  canvas.addEventListener('dblclick', (event) => {
    const target = event.target as Element | null;
    if (target?.closest('.artboard-title') || target?.closest('.artboard-title-input')) return;
    const artboardEl = target?.closest<HTMLElement>('.artboard');
    if (!artboardEl || !state.doc) return;
    const node = state.doc.nodes.find((item) => item.id === artboardEl.dataset.nodeId);
    if (!node) return;
    if (node.assembly) {
      enterAssemblyEditMode(node.id);
      return;
    }
    setSingleSelection(node.id);
    setInspectorOpen(true, 'qa');
    syncSelectionDom();
    const defaultZoom =
      node.spec?.viewPresets?.find((p) => typeof p.zoom === 'number')?.zoom ??
      (node.capabilities?.hasAffineClip ? 2.2 : 1.6);
    focusNodeAt(node, defaultZoom);
  });

  globalMotionBtn.addEventListener('click', () => {
    state.globalMotion = !state.globalMotion;
    globalMotionBtn.setAttribute('aria-checked', String(state.globalMotion));
    reconcileArtboardLod();
    syncAnimationSelection();
  });

  bindEditorInput();

  bindInteractions();

  bindEditorShortcuts();

  void init();
}
