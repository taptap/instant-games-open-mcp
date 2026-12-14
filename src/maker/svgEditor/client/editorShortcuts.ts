import {
  canvas,
  canvasMenu,
  canvasSettingsPanel,
  composePanel,
  confirmBackdrop,
  contextMenuEl,
  deliverPanel,
  importPanel,
  inspectorPanel,
  reviewQueuePanel,
  shortcutsPanel,
  specDocBackdrop,
  stageModalBackdrop,
} from './editorDom.js';
import {
  clientToWorld,
  fitAllNodes,
  fitBoxes,
  focusNodeAt,
  resetZoomTo100,
  updateView,
  zoomBy,
} from './camera.js';
import { createBlankSvg, importImageFile, importLocalFile, setImportOpen } from './importExport.js';
import { uploadLocalVideoFile } from './videoInspector.js';
import {
  selectedIds,
  selectedNode,
  setSingleSelection,
  state,
  timelinePlayers,
} from './editorState.js';
import {
  copySelected,
  duplicateSelected,
  isCanvasClipboardToken,
  pasteCanvasClipboard,
} from './clipboardActions.js';
import { setCanvasSettingsOpen } from './canvasSettings.js';
import {
  ensureCanvas,
  mergeServerCanvasResponse,
  queueSave,
  runSerializedMutation,
} from './canvasPersistence.js';
import { apiJson, setStatus, showToast } from './api.js';
import type { SvgArtboardNode, SvgCanvasDocument } from '../model.js';
import { renderAll, syncSelectionDom } from './editorView.js';
import { closeSpecDocModal, settleConfirm } from './dialogs.js';
import { closeCustomSelectPopover } from './customSelect.js';
import { createSandboxStageAt, pluginHost } from './stage.js';
import { closeContextMenu, hideTooltip } from './editorInput.js';
import {
  closeReviewPopover,
  isReviewPopoverOpen,
  quickStampArtboard,
  setReviewQueueOpen,
} from './reviewWorkflow.js';
import {
  exitAssemblyEditMode,
  liveUpdateAssemblyGroupDom,
  liveUpdateAssemblyPartDom,
  openComposePanel,
  scheduleAssemblySave,
  setComposeOpen,
} from './assembly.js';
import { setShortcutsOpen, setSpaceHeld, setTool } from './toolbar.js';
import {
  applyBoxCoords,
  deleteSelected,
  getSelectedBoxes,
  groupSelected,
  isBoxLocked,
  positionSelectionBar,
  pushUndoSnapshot,
  redo,
  reorderSelectedZ,
  toggleLockSelected,
  undo,
  ungroupSelected,
} from './canvasSelection.js';
import { setCanvasMenuOpen } from './canvasMenu.js';
import { applyNodeQaVisuals, getQaState } from './controlsRuntime.js';
import { renderInspector, setInspectorOpen } from './inspector.js';
import { getTimelineDockShortcutBridge } from './timelineDock.js';
import {
  getWorkspaceMode,
  isWorkbenchDockOpen,
  toggleWorkbenchDock,
  toggleWorkbenchDockMaximized,
} from './workbenchShell.js';
import {
  closeRegionOverview,
  closeSearchPalette,
  openSearchPalette,
  toggleMinimap,
  toggleRegionOverview,
} from './navigation.js';
import { nextTabConsumeState } from './spring.js';

export function bindEditorShortcuts() {
  let peekBasePlayerId: string | null = null;
  const releasePeekBase = () => {
    if (!peekBasePlayerId) return;
    const player = timelinePlayers.get(peekBasePlayerId);
    peekBasePlayerId = null;
    if (player?.basePreviewMode) player.setBasePreviewMode(false);
  };

  canvas.addEventListener('dragover', (event) => {
    if (event.dataTransfer?.types.includes('Files')) {
      event.preventDefault();
      canvas.dataset.dropActive = 'true';
    }
  });

  canvas.addEventListener('dragleave', (event) => {
    if (event.target === canvas) {
      delete canvas.dataset.dropActive;
    }
  });

  canvas.addEventListener('drop', (event) => {
    delete canvas.dataset.dropActive;
    const isVideoFile = (item: File) =>
      /^video\/(mp4|webm|quicktime)$/i.test(item.type) || /\.(mp4|webm|mov)$/i.test(item.name);
    const files = Array.from(event.dataTransfer?.files || []).filter(
      (item) =>
        /\.svg$/i.test(item.name) ||
        item.type === 'image/svg+xml' ||
        /^image\/(png|jpeg|jpg|webp|gif)$/i.test(item.type) ||
        /\.(png|jpe?g|webp|gif)$/i.test(item.name) ||
        isVideoFile(item)
    );
    if (files.length === 0) return;
    event.preventDefault();
    const [wx, wy] = clientToWorld(event.clientX, event.clientY);
    files.forEach((file, idx) => {
      if (isVideoFile(file)) {
        void uploadLocalVideoFile(file, { x: wx + idx * 32, y: wy + idx * 32 }).catch((err) =>
          showToast((err as Error).message || '导入视频失败', 'error')
        );
      } else {
        void importLocalFile(file, wx + idx * 32, wy + idx * 32);
      }
    });
  });

  window.addEventListener('copy', (event) => {
    if (event.defaultPrevented) return;
    if (!stageModalBackdrop.hidden || canvas.hasAttribute('data-stage-active')) return;
    const target = event.target as HTMLElement | null;
    const tag = target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable) return;
    const dockFocused = Boolean(
      target?.closest?.('#workbench-dock') ||
        (document.activeElement as HTMLElement | null)?.closest?.('#workbench-dock')
    );
    if (dockFocused && getTimelineDockShortcutBridge()?.hasActiveKeySelection()) return;
    if (selectedIds.size === 0 || window.getSelection()?.toString()) return;
    if (event.clipboardData && copySelected(event.clipboardData)) event.preventDefault();
  });

  window.addEventListener('paste', (event) => {
    if (!stageModalBackdrop.hidden || canvas.hasAttribute('data-stage-active')) return;
    const target = event.target as HTMLElement | null;
    const tag = target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable) return;
    const dockFocused = Boolean(
      target?.closest?.('#workbench-dock') ||
        (document.activeElement as HTMLElement | null)?.closest?.('#workbench-dock')
    );
    if (dockFocused && getTimelineDockShortcutBridge()?.hasActiveKeySelection()) return;

    const dt = event.clipboardData;
    if (dt) {
      const text = dt.getData('text/plain')?.trim() || '';
      if (isCanvasClipboardToken(text)) {
        event.preventDefault();
        void pasteCanvasClipboard(text);
        return;
      }
      const svgFiles = Array.from(dt.files).filter(
        (file) => file.type === 'image/svg+xml' || /\.svg$/i.test(file.name)
      );
      if (svgFiles.length) {
        event.preventDefault();
        void (async () => {
          for (const file of svgFiles) await importLocalFile(file);
        })();
        return;
      }
      // 2. Pasted image blob (fresh screenshot / copied image from design tools, browser, explorer)
      const isRaster = (type: string) => /^image\/(png|jpeg|jpg|webp|gif)$/i.test(type);
      const imgItem = Array.from(dt.items || []).find((it) => isRaster(it.type));
      const image =
        imgItem?.getAsFile() ?? Array.from(dt.files).find((file) => isRaster(file.type));
      if (image) {
        event.preventDefault();
        void importImageFile(image, image.name || '粘贴参考图');
        return;
      }
      // 3. Pasted raw <svg>...</svg> markup
      if (/^<(?:!DOCTYPE\s+svg|\?xml[^>]*>\s*<svg|svg[\s>])/i.test(text) && /<\/svg>/i.test(text)) {
        event.preventDefault();
        void (async () => {
          try {
            const current = await ensureCanvas();
            const canvasId = current.id;
            await runSerializedMutation(canvasId, '粘贴 SVG…', async () => {
              if (!state.doc || state.doc.id !== canvasId) return;
              const res = await apiJson<{ canvas: SvgCanvasDocument; node: SvgArtboardNode }>(
                '/canvases/' + encodeURIComponent(canvasId) + '/import',
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    title: '粘贴的 SVG',
                    content: text,
                    expectedRevision: state.doc.revision,
                  }),
                }
              );
              if (state.doc?.id !== canvasId) return;
              mergeServerCanvasResponse(res.canvas, { addedNodeIds: [res.node.id] });
              setSingleSelection(res.node.id);
              renderAll();
              focusNodeAt(res.node);
              setStatus(
                state.layoutDirty
                  ? '存在待保存本地改动…'
                  : '已保存到 ' + state.editorInfo.storageHint,
                state.layoutDirty ? 'saving' : 'saved'
              );
              showToast('已粘贴 SVG 画板');
            });
          } catch (err) {
            showToast((err as Error).message || '粘贴 SVG 失败。', 'error');
          }
        })();
        return;
      }
    }
  });

  window.addEventListener('keydown', (event) => {
    if (!confirmBackdrop.hidden) {
      if (event.key === 'Escape') {
        event.preventDefault();
        settleConfirm(false);
      } else if (event.key === 'Enter') {
        event.preventDefault();
        settleConfirm(true);
      }
      return;
    }
    if (state.activeCustomSelectPopover && event.key === 'Escape') {
      event.preventDefault();
      closeCustomSelectPopover();
      return;
    }
    if (!specDocBackdrop.hidden && event.key === 'Escape') {
      event.preventDefault();
      closeSpecDocModal();
      return;
    }
    if (!stageModalBackdrop.hidden || canvas.hasAttribute('data-stage-active')) {
      if (event.key === 'Escape') {
        event.preventDefault();
        pluginHost.closeModal();
      }
      return;
    }
    const target = event.target as HTMLElement | null;
    const tag = target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
      if (event.key === 'Escape') {
        target?.blur();
        if (state.regionOverviewOpen) closeRegionOverview();
        if (reviewQueuePanel && !reviewQueuePanel.hidden) {
          setReviewQueueOpen(false);
        }
        closeContextMenu();
        setImportOpen(false);
        setComposeOpen(false);
        setShortcutsOpen(false);
        deliverPanel.hidden = true;
        positionSelectionBar();
        canvas.focus();
      }
      return;
    }

    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();

    if (mod) {
      if (key === 'k') {
        event.preventDefault();
        if (state.searchOpen) closeSearchPalette();
        else openSearchPalette();
        return;
      }
      if (key === 'z') {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
        return;
      }
      if (key === 'y') {
        event.preventDefault();
        redo();
        return;
      }
      if (key === 'a' && state.doc && !state.editingAssemblyId) {
        event.preventDefault();
        selectedIds.clear();
        for (const n of state.doc.nodes) selectedIds.add(n.id);
        for (const i of state.doc.items || []) selectedIds.add(i.id);
        syncSelectionDom();
        return;
      }
      if (key === 'c') {
        const dockFocused = Boolean(
          (document.activeElement as HTMLElement | null)?.closest?.('#workbench-dock')
        );
        const bridge = getTimelineDockShortcutBridge();
        if (dockFocused && bridge?.hasActiveKeySelection()) {
          event.preventDefault();
          bridge.copySelectedKeys();
          return;
        }
      }
      if (key === 'v') {
        const dockFocused = Boolean(
          (document.activeElement as HTMLElement | null)?.closest?.('#workbench-dock')
        );
        const bridge = getTimelineDockShortcutBridge();
        if (dockFocused && bridge?.pasteCopiedKeys()) {
          event.preventDefault();
          return;
        }
      }
      if (key === 'd' && selectedIds.size > 0) {
        event.preventDefault();
        duplicateSelected();
        return;
      }
      if (key === 'g' && selectedIds.size > 0) {
        event.preventDefault();
        if (event.shiftKey) ungroupSelected();
        else groupSelected();
        return;
      }
      if (key === '0') {
        event.preventDefault();
        fitAllNodes(true);
        return;
      }
      if (key === '1') {
        event.preventDefault();
        resetZoomTo100();
        return;
      }
      if (event.key === '=' || event.key === '+') {
        event.preventDefault();
        zoomBy(1.25, canvas.clientWidth / 2, canvas.clientHeight / 2, true);
        return;
      }
      if (event.key === '-') {
        event.preventDefault();
        zoomBy(0.8, canvas.clientWidth / 2, canvas.clientHeight / 2, true);
        return;
      }
      return;
    }

    if (event.altKey) {
      if (event.key === '[' || event.key === ']') {
        const bridge = getTimelineDockShortcutBridge();
        if (bridge?.jumpKeyframe(event.key === ']' ? 1 : -1)) {
          event.preventDefault();
        }
      }
      return;
    }

    if (event.key === 'Tab') {
      event.preventDefault();
      if (event.repeat || state.heldTabState === 'consumed') return;
      state.heldTabState = nextTabConsumeState('consume');
      toggleRegionOverview();
      return;
    }

    if (event.key === 'Escape') {
      if (state.searchOpen) closeSearchPalette();
      else if (state.regionOverviewOpen) closeRegionOverview();
      else if (reviewQueuePanel && !reviewQueuePanel.hidden) {
        setReviewQueueOpen(false);
      } else if (!contextMenuEl.hidden) closeContextMenu();
      else if (isReviewPopoverOpen()) closeReviewPopover();
      else if (!canvasSettingsPanel.hidden) setCanvasSettingsOpen(false);
      else if (!shortcutsPanel.hidden) setShortcutsOpen(false);
      else if (!canvasMenu.hidden) setCanvasMenuOpen(false);
      else if (!importPanel.hidden) setImportOpen(false);
      else if (!composePanel.hidden) setComposeOpen(false);
      else if (!deliverPanel.hidden) {
        deliverPanel.hidden = true;
        positionSelectionBar();
      } else if (state.editingAssemblyId) {
        exitAssemblyEditMode();
      } else if ((canvas.dataset.tool || 'select') !== 'select') {
        setTool('select');
      } else if (selectedIds.size > 0) {
        setSingleSelection(null);
        syncSelectionDom();
      }
      return;
    }

    if (event.key === '?') {
      event.preventDefault();
      setShortcutsOpen(shortcutsPanel.hidden);
      return;
    }

    const workbenchActive = getWorkspaceMode() === 'studio' || isWorkbenchDockOpen();
    const dockFocused = Boolean(
      (document.activeElement as HTMLElement | null)?.closest?.('#workbench-dock')
    );

    if (event.code === 'Space') {
      event.preventDefault();
      if (workbenchActive) {
        const node = selectedNode();
        const player = node ? timelinePlayers.get(node.id) : undefined;
        if (player?.available) {
          if (!event.repeat) player.toggle();
          return;
        }
      }
      setSpaceHeld(true);
      return;
    }

    if (workbenchActive && (event.key === 'Home' || event.key === 'End')) {
      const node = selectedNode();
      const player = node ? timelinePlayers.get(node.id) : undefined;
      if (player?.available) {
        event.preventDefault();
        player.seek(event.key === 'Home' ? player.start : player.end);
        return;
      }
    }

    if (workbenchActive && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      const node = selectedNode();
      const player = node ? timelinePlayers.get(node.id) : undefined;
      if (player?.available && !state.editingAssemblyId) {
        event.preventDefault();
        if (event.altKey) {
          getTimelineDockShortcutBridge()?.jumpKeyframe(event.key === 'ArrowRight' ? 1 : -1);
          return;
        }
        const frameMs = 1000 / Math.max(1, player.fps);
        const stepMs = event.shiftKey ? frameMs * 5 : frameMs;
        const dir = event.key === 'ArrowRight' ? 1 : -1;
        player.seek(player.displayTime + dir * stepMs);
        return;
      }
    }

    // When focus is inside the timeline dock, prevent single-letter canvas drawing tools from hijacking keys.
    if (
      dockFocused &&
      !event.shiftKey &&
      ['f', 'r', 't', 's', 'p', 'a', 'e', 'n', 'g'].includes(key)
    ) {
      return;
    }

    if (event.shiftKey && (event.code === 'Digit2' || event.key === '@' || event.key === '2')) {
      const sel = getSelectedBoxes();
      if (sel.length > 0) {
        event.preventDefault();
        fitBoxes(sel, true);
        return;
      }
    }

    if (key === 'v') setTool('select');
    else if (key === 'h' && event.shiftKey) {
      const node = selectedNode();
      if (node) {
        const st = getQaState(node.id);
        st.flipped = !st.flipped;
        applyNodeQaVisuals(node);
        renderInspector();
      }
    } else if (key === 'h') setTool('hand');
    else if (key === 'f' && event.shiftKey) {
      event.preventDefault();
      toggleWorkbenchDockMaximized();
    } else if (key === 'f') setTool('frame');
    else if (key === 'r' && event.shiftKey) {
      const node = selectedNode();
      if (node) {
        event.preventDefault();
        void quickStampArtboard(node.id, 'revise');
      }
    } else if (key === 'r') setTool('rectangle');
    else if (key === 't' && event.shiftKey) {
      event.preventDefault();
      if (toggleWorkbenchDock()) renderInspector();
    } else if (key === 't') setTool('text');
    else if (key === 's') setTool('note');
    else if (key === 'p') setTool('pen');
    else if (key === 'a') setTool('arrow');
    else if (key === 'e') setTool('stamp');
    else if (key === 'n') {
      event.preventDefault();
      void createBlankSvg();
    } else if (key === 'c') {
      event.preventDefault();
      openComposePanel();
    } else if (key === 'g') {
      event.preventDefault();
      if (!event.repeat) void createSandboxStageAt();
    } else if (event.key === ']') {
      event.preventDefault();
      reorderSelectedZ('front');
    } else if (event.key === '[') {
      event.preventDefault();
      reorderSelectedZ('back');
    } else if (key === 'i') {
      const willOpen = inspectorPanel.hidden;
      state.inspectorManuallyClosed = !willOpen;
      setInspectorOpen(willOpen);
    } else if (key === 'l' && event.shiftKey) {
      event.preventDefault();
      toggleLockSelected();
    } else if (key === 'l') {
      state.inspectorManuallyClosed = false;
      setInspectorOpen(true, 'layers');
    } else if (key === 'm') {
      event.preventDefault();
      toggleMinimap();
    } else if (key === 'k') {
      const node = selectedNode();
      const player = node ? timelinePlayers.get(node.id) : undefined;
      if (player?.available) {
        event.preventDefault();
        player.toggle();
      }
    } else if (event.code === 'Comma' || event.code === 'Period') {
      const node = selectedNode();
      const player = node ? timelinePlayers.get(node.id) : undefined;
      if (player?.available) {
        event.preventDefault();
        const frameMs = 1000 / Math.max(1, player.fps);
        const stepMs = event.shiftKey ? frameMs * 5 : frameMs;
        const dir = event.code === 'Period' ? 1 : -1;
        player.seek(player.displayTime + dir * stepMs);
      }
    } else if (key === 'b' && event.shiftKey) {
      const node = selectedNode();
      const player = node ? timelinePlayers.get(node.id) : undefined;
      if (player?.available) {
        event.preventDefault();
        player.setBasePreviewMode(!player.basePreviewMode);
      }
    } else if (key === 'b' && !event.shiftKey && !event.repeat) {
      const node = selectedNode();
      const player = node ? timelinePlayers.get(node.id) : undefined;
      if (player?.available && !player.basePreviewMode) {
        event.preventDefault();
        peekBasePlayerId = node!.id;
        player.setBasePreviewMode(true);
      }
    } else if (key === 'j') {
      const node = selectedNode();
      const player = node ? timelinePlayers.get(node.id) : undefined;
      if (player?.available) {
        event.preventDefault();
        const speeds = [0.25, 0.5, 1, 2];
        const idx = speeds.indexOf(player.speed);
        player.setSpeed(speeds[Math.max(0, (idx < 0 ? 2 : idx) - 1)]);
      }
    } else if (key === 'o') {
      const node = selectedNode();
      if (node) {
        const st = getQaState(node.id);
        st.showOverlay = !st.showOverlay;
        applyNodeQaVisuals(node);
        renderInspector();
      }
    } else if (
      (event.key === 'ArrowUp' ||
        event.key === 'ArrowDown' ||
        event.key === 'ArrowLeft' ||
        event.key === 'ArrowRight') &&
      (state.editingAssemblyId !== null || selectedIds.size > 0)
    ) {
      event.preventDefault();
      const step = event.shiftKey ? 10 : 1;
      const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
      const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
      if (state.editingAssemblyId && state.doc) {
        const asmNode = state.doc.nodes.find((n) => n.id === state.editingAssemblyId);
        if (!asmNode || asmNode.locked) return;
        if (asmNode.assembly && state.activeAssemblyGroupId) {
          const grp = (asmNode.assembly.groups || []).find(
            (g) => g.id === state.activeAssemblyGroupId
          );
          if (grp && !grp.locked) {
            grp.x = Math.round((grp.x ?? 0) + dx);
            grp.y = Math.round((grp.y ?? 0) + dy);
            liveUpdateAssemblyGroupDom(asmNode, grp.id);
            scheduleAssemblySave(asmNode.id, asmNode.assembly, false);
          }
          return;
        }
        const part =
          state.activeAssemblyPartIndex !== null
            ? asmNode.assembly?.parts[state.activeAssemblyPartIndex]
            : undefined;
        const parentGroup = part?.groupId
          ? (asmNode.assembly?.groups || []).find((g) => g.id === part.groupId)
          : undefined;
        if (
          asmNode.assembly &&
          part &&
          state.activeAssemblyPartIndex !== null &&
          !part.locked &&
          !parentGroup?.locked
        ) {
          part.x = Math.round(part.x + dx);
          part.y = Math.round(part.y + dy);
          liveUpdateAssemblyPartDom(asmNode, state.activeAssemblyPartIndex);
          scheduleAssemblySave(asmNode.id, asmNode.assembly, false);
        }
        return;
      }
      const movable = getSelectedBoxes().filter((b) => !isBoxLocked(b));
      if (movable.length === 0) return;
      pushUndoSnapshot();
      for (const b of movable) {
        applyBoxCoords(b, b.x + dx, b.y + dy);
      }
      renderAll();
      window.clearTimeout(state.nudgeSaveTimer);
      state.nudgeSaveTimer = window.setTimeout(() => queueSave(), 250);
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      const bridge = getTimelineDockShortcutBridge();
      if ((dockFocused || workbenchActive) && bridge?.hasActiveKeySelection()) {
        event.preventDefault();
        bridge.deleteSelectedKeys();
        return;
      }
      if (dockFocused) return;
      if (selectedIds.size > 0) {
        if (state.editingAssemblyId) return;
        event.preventDefault();
        deleteSelected();
      }
    }
  });

  window.addEventListener('keyup', (event) => {
    if (event.code === 'Space') setSpaceHeld(false);
    if (event.key.toLowerCase() === 'b') releasePeekBase();
    if (event.key === 'Tab') state.heldTabState = nextTabConsumeState('keyup');
  });

  window.addEventListener('blur', () => {
    setSpaceHeld(false);
    releasePeekBase();
    state.heldTabState = nextTabConsumeState('blur');
    hideTooltip();
    closeContextMenu();
  });

  window.addEventListener('resize', () => updateView());
}
