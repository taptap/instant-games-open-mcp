import {
  type EditorInfo,
  type InspectorTab,
  assemblyDraftNodes,
  dirtyCanvasDrafts,
  params,
  selectedNode,
  stageCoverId,
  setSingleSelection,
  state,
} from './editorState.js';
import { closeCustomSelectPopover, customSelectMap } from './customSelect.js';
import { openImageCropModal, openImageOutpaintModal } from './imageCropOutpaint.js';
import { openImageGenModal } from './imageGenModal.js';
import { openVideoGenModal } from './videoGenModal.js';
import {
  runLocalCutoutOnImageItem,
  startInCanvasMaskInpaint,
  triggerReplaceImagePicker,
} from './imageInspector.js';
import { extractCurrentFrameToImageCard, triggerReplaceVideoPicker } from './videoInspector.js';
import { getMountedVideoElement } from './videoCard.js';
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
  toolsDock,
  downloadSvgBtn,
  duplicateArtboardBtn,
  editAssemblyBtn,
  editLayoutArtboardBtn,
  aspectArtboardBtn,
  safeAreaArtboardBtn,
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
  reviewArtboardBtn,
  reviewPopover,
  reviewQueueBtn,
  reviewQueuePanel,
  searchJumpBtn,
  studioBackpackBtn,
  studioImageGenBtn,
  studioVideoGenBtn,
  shortcutsBtn,
  shortcutsPanel,
  specDocBackdrop,
  specDocCloseBtn,
  specDocCode,
  specDocCopyBtn,
  specDocDownloadBtn,
  specDocMaximizeBtn,
  specDocModal,
  tools,
  undoBtn,
  world,
  zoomIn,
  zoomOut,
} from './editorDom.js';
import { closeSpecDocModal, openSpecDocModal, settleConfirm } from './dialogs.js';
import {
  enterSvgLayerEditMode,
  openArtboardAspectPopover,
  toggleSafeAreaOverlay,
} from './svgLayerEdit.js';
import { apiJson, flashButtonCopied, setStatus, showToast } from './api.js';
import {
  closeReviewPopover,
  quickStampArtboard,
  setReviewQueueOpen,
  toggleReviewQueue,
} from './reviewWorkflow.js';
import { createCardFeedback } from './cardFeedback.js';
import { bindEditorInput, hideTooltip, showTooltipFor } from './editorInput.js';
import {
  applyDockEdge,
  computeDockDragPlacement,
  loadSavedToolsDockPlacement,
  setShortcutsOpen,
  setTool,
  updateToolIndicator,
  updateToolsDockPosition,
} from './toolbar.js';
import { setInspectorOpen } from './inspector.js';
import {
  bindWorkbenchShell,
  onWorkbenchLayoutChange,
  registerWorkbenchDockModule,
  setWorkbenchInspectorBridge,
  syncWorkbenchShell,
} from './workbenchShell.js';
import { createSpecUndoCommitter, createSvgTimelineDockModule } from './timelineDock.js';
import { getQaState } from './controlsRuntime.js';
import { markLayoutEdited, queueSave } from './canvasPersistence.js';
import {
  pushUndoSnapshot,
  registerImageToolbarHandlers,
  registerSpecUndoCommitter,
  registerVideoToolbarHandlers,
} from './canvasSelection.js';
import { timelinePlayers } from './editorState.js';
import { renderInspector } from './inspector.js';
import { renderArtboards } from './artboardView.js';
import { setCanvasMenuOpen } from './canvasMenu.js';
import { positionSelectionBar, redo, toggleLockSelected, undo } from './canvasSelection.js';
import { clientToWorld, fitAllNodes, focusNodeAt, updateView, zoomBy } from './camera.js';
import { notifyVisibilityChanged } from './frameTicker.js';
import { openSearchPalette, toggleMinimap, toggleRegionOverview } from './navigation.js';
import { reconcileArtboardLod } from './artboardView.js';
import {
  createNewCanvas,
  loadCanvas,
  openTutorialCanvas,
  pollExternalUpdates,
  pollExternalUpdatesIfNeeded,
  subscribeToCanvas,
} from './canvasPersistence.js';
import {
  confirmDeliver,
  createBlankSvg,
  deleteSelectedArtboard,
  downloadSelectedSvg,
  exportCurrentCanvasBundleAction,
  importCanvasBundleFile,
  importLocalFiles,
  isCanvasImportFile,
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
import { createSandboxStageAt, pluginHost } from './stage.js';
import { copyWholeCanvas } from './clipboardActions.js';
import { renderAll, syncSelectionDom } from './editorView.js';
import { syncAnimationSelection } from './controlsRuntime.js';
import type { SvgCanvasSummary } from '../model.js';
import { bindInteractions } from './interactions.js';
import { bindRulers } from './rulers.js';
import { bindEditorShortcuts } from './editorShortcuts.js';
import { initCanvasSettings } from './canvasSettings.js';
import { beginCanvasPerformance } from './performanceMetrics.js';

const finishDockDrag = (event: PointerEvent) => {
  if (
    !state.interaction ||
    state.interaction.kind !== 'dock-drag' ||
    state.interaction.pointerId !== event.pointerId
  ) {
    return;
  }
  const edge = state.interaction.targetEdge;
  const offsetRatio = state.interaction.offsetRatio;
  state.interaction = undefined;
  delete toolsDock.dataset.dragging;
  dockSnapPreview.hidden = true;
  applyDockEdge(edge, true, offsetRatio);
};

async function init() {
  document.addEventListener('maker-svg-editor-before-detach', (event) => {
    if (
      state.savingCount ||
      state.layoutDirty ||
      state.hasDirtyLocalEdits ||
      state.nudgeSaveTimer !== undefined ||
      assemblyDraftNodes.size ||
      dirtyCanvasDrafts.size
    )
      event.preventDefault();
  });
  const requestedCanvasId = params.get('canvasId');
  state.unavailableCanvasLink = requestedCanvasId !== null;
  const savedDock = loadSavedToolsDockPlacement();
  if (savedDock.edge) {
    applyDockEdge(savedDock.edge, false, savedDock.offsetRatio);
  } else {
    updateToolsDockPosition();
  }
  window.addEventListener('resize', () => updateToolsDockPosition());
  updateToolIndicator();
  updateView();
  const opening = document.createElement('div');
  opening.className = 'canvas-opening-feedback';
  canvas.append(opening);
  const feedback = createCardFeedback(opening);
  feedback.show({ label: '正在打开画布', tone: 'active' });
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
  } finally {
    feedback.dispose();
    opening.remove();
  }
  document.addEventListener('visibilitychange', () => {
    notifyVisibilityChanged();
    syncAnimationSelection();
    if (!document.hidden) void pollExternalUpdates();
  });
  window.setInterval(() => {
    void pollExternalUpdatesIfNeeded();
  }, 1500);
}

export function mountSvgCanvas(markdownNodes: (tokens: unknown[]) => DocumentFragment) {
  const coverCanvasId = params.get('canvasId');
  if (stageCoverId && coverCanvasId) {
    canvas.dataset.renderStageCover = 'true';
    void apiJson<{ canvas: NonNullable<typeof state.doc> }>(
      '/canvases/' + encodeURIComponent(coverCanvasId)
    )
      .then(({ canvas: canvasDoc }) => {
        const stage = canvasDoc.items?.find(
          (item) => item.id === stageCoverId && item.type === 'sandbox'
        );
        if (
          stage?.type !== 'sandbox' ||
          stage.spec.sceneType !== 'plugin-iframe' ||
          !stage.spec.pluginId
        )
          return;
        state.doc = canvasDoc;
        pluginHost.openModal(stage.id);
        if (params.get('captureStageCover') === '1') return;
        const badge = document.createElement('span');
        badge.setAttribute('role', 'status');
        badge.style.cssText =
          'position:absolute;right:6px;bottom:6px;z-index:2;pointer-events:none;padding:2px 5px;border-radius:4px;background:#20232b;color:#eee;font-size:10px;opacity:.75';
        canvas.querySelector('#stage-modal')?.append(badge);
        const syncStatus = canvas.querySelector<HTMLElement>('#sync-status');
        const paintSync = () => {
          const label =
            syncStatus?.dataset.state === 'error'
              ? '同步中断'
              : state.pendingRemoteRevision > (state.doc?.revision ?? 0)
                ? '同步中…'
                : state.eventStream?.readyState === 1
                  ? '实时同步'
                  : '轮询同步';
          if (badge.textContent !== label) badge.textContent = label;
        };
        const sync = () => {
          paintSync();
          void pollExternalUpdatesIfNeeded().finally(paintSync);
        };
        subscribeToCanvas();
        document.addEventListener('visibilitychange', sync);
        window.setInterval(sync, 1500);
        paintSync();
      })
      .catch(() => {});
    return;
  }
  state.markdownNodes = markdownNodes;

  document.addEventListener('pointerdown', (ev) => {
    const t = ev.target as Element | null;
    if (
      reviewQueuePanel &&
      !reviewQueuePanel.hidden &&
      !t?.closest('#review-queue-panel') &&
      !t?.closest('#review-queue-btn')
    ) {
      setReviewQueueOpen(false);
    }
    if (
      reviewPopover &&
      !reviewPopover.hidden &&
      !t?.closest('#review-popover') &&
      !t?.closest('.stamp-review-pill') &&
      !t?.closest('.artboard-review-dot') &&
      !t?.closest('#selection-bar')
    ) {
      closeReviewPopover();
    }
    if (!state.activeCustomSelectPopover) return;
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

  const toggleSpecDocMaximize = () => {
    const maximized = specDocModal.dataset.maximized !== 'true';
    specDocModal.dataset.maximized = String(maximized);
    specDocMaximizeBtn.setAttribute('aria-pressed', String(maximized));
    specDocMaximizeBtn.setAttribute('aria-label', maximized ? '还原' : '最大化');
    specDocMaximizeBtn.title = maximized ? '还原' : '最大化';
  };
  specDocMaximizeBtn.addEventListener('click', toggleSpecDocMaximize);

  let specDocDrag: { pointerId: number; dx: number; dy: number } | undefined;
  for (const grip of Array.from(
    specDocModal.querySelectorAll<HTMLElement>('.spec-doc-topbar, .spec-doc-sidebar-head')
  )) {
    grip.addEventListener('dblclick', (ev: MouseEvent) => {
      if ((ev.target as Element).closest('button')) return;
      toggleSpecDocMaximize();
    });
    grip.addEventListener('pointerdown', (ev: PointerEvent) => {
      if (
        ev.button !== 0 ||
        (ev.target as Element).closest('button') ||
        specDocModal.dataset.maximized === 'true'
      ) {
        return;
      }
      const rect = specDocModal.getBoundingClientRect();
      specDocModal.dataset.positioned = 'true';
      specDocModal.style.left = `${rect.left}px`;
      specDocModal.style.top = `${rect.top}px`;
      specDocDrag = {
        pointerId: ev.pointerId,
        dx: ev.clientX - rect.left,
        dy: ev.clientY - rect.top,
      };
      grip.setPointerCapture(ev.pointerId);
    });
    grip.addEventListener('pointermove', (ev: PointerEvent) => {
      const activeDrag = specDocDrag;
      if (!activeDrag || activeDrag.pointerId !== ev.pointerId) return;
      const left = Math.max(
        0,
        Math.min(window.innerWidth - specDocModal.offsetWidth, ev.clientX - activeDrag.dx)
      );
      const top = Math.max(
        0,
        Math.min(window.innerHeight - specDocModal.offsetHeight, ev.clientY - activeDrag.dy)
      );
      specDocModal.style.left = `${left}px`;
      specDocModal.style.top = `${top}px`;
    });
    const endSpecDocDrag = (ev: PointerEvent) => {
      if (specDocDrag?.pointerId !== ev.pointerId) return;
      specDocDrag = undefined;
      if (grip.hasPointerCapture(ev.pointerId)) grip.releasePointerCapture(ev.pointerId);
    };
    grip.addEventListener('pointerup', endSpecDocDrag);
    grip.addEventListener('pointercancel', endSpecDocDrag);
  }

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

  reviewQueueBtn?.addEventListener('click', () => toggleReviewQueue());

  undoBtn.addEventListener('click', () => undo());

  redoBtn.addEventListener('click', () => redo());

  searchJumpBtn.addEventListener('click', () => openSearchPalette());

  studioBackpackBtn?.addEventListener('click', () => toggleRegionOverview());

  studioImageGenBtn?.addEventListener('click', () =>
    openImageGenModal({ anchorEl: studioImageGenBtn })
  );

  studioVideoGenBtn?.addEventListener('click', () =>
    openVideoGenModal({ anchorEl: studioVideoGenBtn })
  );

  registerImageToolbarHandlers({
    startMaskInpaint: (item) => startInCanvasMaskInpaint(item),
    runLocalCutout: (item, tol) => runLocalCutoutOnImageItem(item, tol),
    openImageGen: (opts) => openImageGenModal(opts),
    openVideoGen: (opts) => openVideoGenModal(opts),
    openCrop: (item) => openImageCropModal(item),
    openOutpaint: (item) => openImageOutpaintModal(item),
    replaceImage: (item) => triggerReplaceImagePicker(item),
  });

  registerVideoToolbarHandlers({
    togglePlay: (item) => {
      const box = world.querySelector<HTMLElement>(
        `.canvas-item[data-item-id="${CSS.escape(item.id)}"] .item-video-box`
      );
      const vid = getMountedVideoElement(box);
      if (!vid) return;
      if (vid.paused) void vid.play().catch(() => {});
      else vid.pause();
    },
    extractFrame: (item) => extractCurrentFrameToImageCard(item),
    replaceVideo: (item) => triggerReplaceVideoPicker(item),
    openVideoGen: (opts) => openVideoGenModal(opts),
  });

  editLayoutArtboardBtn?.addEventListener('click', () => {
    const node = selectedNode();
    if (node) enterSvgLayerEditMode(node.id);
  });

  aspectArtboardBtn?.addEventListener('click', () => {
    const node = selectedNode();
    if (node) openArtboardAspectPopover(node, aspectArtboardBtn);
  });

  safeAreaArtboardBtn?.addEventListener('click', () => {
    const node = selectedNode();
    if (!node) return;
    const next = toggleSafeAreaOverlay(node.id);
    safeAreaArtboardBtn?.setAttribute('aria-pressed', String(next));
    renderInspector();
  });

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

  reviewArtboardBtn?.addEventListener('click', () => {
    const node = selectedNode();
    if (node) void quickStampArtboard(node.id, 'revise');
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
      flashButtonCopied(copyCanvasIdBtn, '已复制 ID');
    } catch {
      showToast('复制失败，请从地址栏复制 canvasId', 'error');
    }
  });

  exportCanvasBundleBtn.addEventListener('click', () => void exportCurrentCanvasBundleAction());
  canvas
    .querySelector('#copy-whole-canvas-btn')
    ?.addEventListener('click', () => void copyWholeCanvas());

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
    const { edge: targetEdge, offsetRatio } = computeDockDragPlacement(
      event.clientX,
      event.clientY
    );
    state.interaction = {
      kind: 'dock-drag',
      pointerId: event.pointerId,
      targetEdge,
      offsetRatio,
    };
    dockSnapPreview.hidden = true;
    toolsDock.dataset.dragging = 'true';
    applyDockEdge(targetEdge, false, offsetRatio);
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
    const { edge, offsetRatio } = computeDockDragPlacement(event.clientX, event.clientY);
    state.interaction.targetEdge = edge;
    state.interaction.offsetRatio = offsetRatio;
    applyDockEdge(edge, false, offsetRatio);
  });

  dockGrip.addEventListener('pointerup', finishDockDrag);

  dockGrip.addEventListener('pointercancel', finishDockDrag);

  dockGrip.addEventListener('lostpointercapture', finishDockDrag);

  window.addEventListener('pointerup', finishDockDrag);

  window.addEventListener('pointercancel', finishDockDrag);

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
    void importLocalFiles(files);
  });

  canvas.addEventListener(
    'drop',
    (event) => {
      if (canvas.hasAttribute('data-stage-active')) return;
      const files = Array.from(event.dataTransfer?.files || []).filter(isCanvasImportFile);
      if (!files.length) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      delete canvas.dataset.dropActive;
      const [x, y] = clientToWorld(event.clientX, event.clientY);
      void importLocalFiles(files, x, y);
    },
    true
  );
  window.addEventListener(
    'paste',
    (event) => {
      if (canvas.hasAttribute('data-stage-active')) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest?.('input, textarea, [contenteditable="true"]')) return;
      const data = event.clipboardData;
      if (!data || data.getData('text/plain').trim().startsWith('__MAKER_SVG_CLIPBOARD__:')) return;
      const files = Array.from(data.files).filter(isCanvasImportFile);
      if (files.length < 2) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      void importLocalFiles(files);
    },
    true
  );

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
    const finish = beginCanvasPerformance('打开 SVG 验收', node.title);
    if (node.assembly) {
      enterAssemblyEditMode(node.id);
      finish?.();
      return;
    }
    setSingleSelection(node.id);
    setInspectorOpen(true, 'qa');
    syncSelectionDom();
    const defaultZoom =
      node.spec?.viewPresets?.find((p) => typeof p.zoom === 'number')?.zoom ??
      (node.capabilities?.hasAffineClip ? 2.2 : 1.6);
    focusNodeAt(node, defaultZoom);
    finish?.();
  });

  globalMotionBtn.addEventListener('click', () => {
    state.globalMotion = !state.globalMotion;
    globalMotionBtn.setAttribute('aria-checked', String(state.globalMotion));
    reconcileArtboardLod();
    syncAnimationSelection();
  });

  setWorkbenchInspectorBridge((open) => setInspectorOpen(open));
  registerSpecUndoCommitter(
    createSpecUndoCommitter(() => {
      renderArtboards();
      reconcileArtboardLod();
      syncWorkbenchShell();
      renderInspector();
    })
  );
  registerWorkbenchDockModule(
    createSvgTimelineDockModule({
      onCoverSave: (node, time) => {
        const canvasId = state.doc?.id;
        const current = state.doc?.nodes.find((entry) => entry.id === node.id);
        const player = timelinePlayers.get(node.id);
        if (!current || current.locked || (current.coverTimeMs ?? null) === time) return;
        pushUndoSnapshot();
        markLayoutEdited();
        current.coverTimeMs = time;
        player?.setCoverTime(time);
        void queueSave().then((saved) => {
          if (saved && state.doc?.id === canvasId) {
            showToast(time === null ? '已恢复自动封面' : '已设为画板封面');
          }
        });
      },
      onSpecMutated: () => {
        renderArtboards();
        reconcileArtboardLod();
        renderInspector();
      },
      onSelectLayerInInspector: (nodeId, origId) => {
        const qa = getQaState(nodeId);
        qa.selectedLayerOrigId = origId;
        qa.selectedLayerPath = null;
      },
    })
  );
  bindWorkbenchShell();
  onWorkbenchLayoutChange(() => {
    updateView();
    renderInspector();
  });

  initCanvasSettings();

  bindEditorInput();

  bindInteractions();
  bindRulers();

  bindEditorShortcuts();

  void init();
}
