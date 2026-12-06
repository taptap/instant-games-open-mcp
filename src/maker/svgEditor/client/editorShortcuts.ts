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
  shortcutsPanel,
  specDocBackdrop,
  stageModalBackdrop,
  stageWindow,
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
import {
  selectedIds,
  selectedNode,
  setSingleSelection,
  state,
  timelinePlayers,
} from './editorState.js';
import { copySelected, duplicateSelected, pasteCanvasClipboard } from './clipboardActions.js';
import { copySingleSelectionToSystemClipboard } from './systemClipboard.js';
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
import { closeReviewPopover, isReviewPopoverOpen, quickStampArtboard } from './reviewWorkflow.js';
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
import { toggleWorkbenchDock } from './workbenchShell.js';
import {
  closeRegionOverview,
  closeSearchPalette,
  openSearchPalette,
  toggleMinimap,
  toggleRegionOverview,
} from './navigation.js';
import { nextTabConsumeState } from './spring.js';

export function bindEditorShortcuts() {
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
    const files = Array.from(event.dataTransfer?.files || []).filter(
      (item) =>
        /\.svg$/i.test(item.name) ||
        item.type === 'image/svg+xml' ||
        /^image\/(png|jpeg|jpg|webp|gif)$/i.test(item.type) ||
        /\.(png|jpe?g|webp|gif)$/i.test(item.name)
    );
    if (files.length === 0) return;
    event.preventDefault();
    const [wx, wy] = clientToWorld(event.clientX, event.clientY);
    files.forEach((file, idx) => {
      void importLocalFile(file, wx + idx * 32, wy + idx * 32);
    });
  });

  window.addEventListener('copy', (event) => {
    const target = event.target as HTMLElement | null;
    const tag = target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable) return;
    if (selectedIds.size === 0 || window.getSelection()?.toString()) return;
    if (copySingleSelectionToSystemClipboard()) {
      event.preventDefault();
      return;
    }
    let tok = state.lastCanvasClipboardToken;
    if (!tok || Date.now() - state.lastCopyAt > 150) {
      state.inCopyEvent = true;
      try {
        tok = copySelected();
      } finally {
        state.inCopyEvent = false;
      }
    }
    if (tok && event.clipboardData) {
      event.clipboardData.setData('text/plain', tok);
      event.preventDefault();
    }
  });

  window.addEventListener('paste', (event) => {
    const target = event.target as HTMLElement | null;
    const tag = target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable) return;

    const dt = event.clipboardData;
    if (dt) {
      const text = dt.getData('text/plain')?.trim() || '';
      // 1. Internal canvas clipboard token ALWAYS wins over any stale OS clipboard screenshot!
      if (text.startsWith('__MAKER_SVG_CLIPBOARD__:') && state.doc) {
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
      const imgItem = Array.from(dt.items || []).find((it) =>
        /^image\/(png|jpeg|jpg|webp|gif)$/i.test(it.type)
      );
      if (imgItem) {
        const blob = imgItem.getAsFile();
        if (blob) {
          event.preventDefault();
          void importImageFile(blob, blob.name || '粘贴参考图');
          return;
        }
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

    // An unrelated clipboard value (such as a copied stage ID) must not paste an older object.
    if (!dt?.types.length && state.canvasClipboard && state.doc) {
      event.preventDefault();
      void pasteCanvasClipboard();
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
    if (
      !stageModalBackdrop.hidden &&
      event.target instanceof Node &&
      stageWindow.contains(event.target)
    ) {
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
      if (key === 'c' && selectedIds.size > 0) {
        if (window.getSelection()?.toString()) return;
        event.preventDefault();
        if (!copySingleSelectionToSystemClipboard()) copySelected();
        return;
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

    if (event.altKey) return;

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
      else if (!contextMenuEl.hidden) closeContextMenu();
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

    if (event.code === 'Space') {
      event.preventDefault();
      setSpaceHeld(true);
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
    else if (key === 'f') setTool('frame');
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
    } else if ((event.key === 'Delete' || event.key === 'Backspace') && selectedIds.size > 0) {
      if (state.editingAssemblyId) return;
      event.preventDefault();
      deleteSelected();
    }
  });

  window.addEventListener('keyup', (event) => {
    if (event.code === 'Space') setSpaceHeld(false);
    if (event.key === 'Tab') state.heldTabState = nextTabConsumeState('keyup');
  });

  window.addEventListener('blur', () => {
    setSpaceHeld(false);
    state.heldTabState = nextTabConsumeState('blur');
    hideTooltip();
    closeContextMenu();
  });

  window.addEventListener('resize', () => updateView());
}
