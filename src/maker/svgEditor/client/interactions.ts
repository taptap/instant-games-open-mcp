import {
  canvas,
  canvasMenu,
  canvasSettingsPanel,
  composePanel,
  confirmBackdrop,
  deliverPanel,
  importPanel,
  marqueeBox,
  shortcutsPanel,
  specDocBackdrop,
  world,
} from './editorDom.js';
import {
  camera,
  ensureItems,
  makeItemId,
  type MoveEntry,
  selectedIds,
  setSingleSelection,
  state,
} from './editorState.js';
import { hideTooltip } from './editorInput.js';
import {
  cancelCameraAnimation,
  clientToWorld,
  finishCameraGesture,
  scheduleCameraView,
  startCameraGesture,
  zoomBy,
} from './camera.js';
import { syncAnimationSelection } from './controlsRuntime.js';
import { setCanvasMenuOpen } from './canvasMenu.js';
import { setCanvasSettingsOpen } from './canvasSettings.js';
import { setImportOpen } from './importExport.js';
import {
  exitAssemblyEditMode,
  liveUpdateAssemblyGroupDom,
  liveUpdateAssemblyPartDom,
  scheduleAssemblySave,
  setComposeOpen,
} from './assembly.js';
import { setShortcutsOpen, setTool } from './toolbar.js';
import { renderInspector } from './inspector.js';
import { selectLayerOnArtboardByPath } from './layers.js';
import { handleSvgLayerEditPointerDown } from './svgLayerEdit.js';
import { reconcileArtboardLod } from './artboardView.js';
import { renderAll, syncSelectionDom } from './editorView.js';
import { renderCanvasItems, spawnCanvasItemAt } from './canvasItems.js';
import { ensureCanvas, queueSave, refreshCanvasRevision } from './canvasPersistence.js';
import {
  clearGuides,
  computeSnapAndDrawGuides,
  dragLockedAxis,
  getAllBoxes,
  getBoxGroupId,
  getGroupMemberIds,
  isBoxLocked,
  positionSelectionBar,
  pushUndoSnapshot,
  renderGroupOutlines,
  snapResizeAndDrawGuides,
} from './canvasSelection.js';
import { showToast } from './api.js';
import type { SvgEdgeSide } from '../model.js';
import { computeWheelZoomFactor, createAdaptiveWheelClassifier } from './spring.js';
import {
  findConnectableTargetAt,
  finishWireDrag,
  getConnectableRectById,
  renderWires,
  updateWireDragPreview,
} from './wires.js';
import { computeFrameSideAnchor } from './wireGeometry.js';

import { hitTestArtboardLayerPath } from './layerHelpers.js';
import { subscribeFrame, unsubscribeFrame } from './frameTicker.js';

const INTERACTION_FRAME_KEY = 'interaction-pointer-move';
type PendingPointerFrame = {
  kind: 'marquee' | 'move';
  clientX: number;
  clientY: number;
  shiftKey: boolean;
  altKey: boolean;
};
let pendingPointerFrame: PendingPointerFrame | null = null;
let cachedDragDom: Map<string, HTMLElement> | null = null;

function applyMarqueeFrame(clientX: number, clientY: number) {
  if (!state.doc || state.interaction?.kind !== 'marquee') return;
  const left = Math.min(state.interaction.startClientX, clientX);
  const top = Math.min(state.interaction.startClientY, clientY);
  const width = Math.abs(clientX - state.interaction.startClientX);
  const height = Math.abs(clientY - state.interaction.startClientY);
  marqueeBox.style.left = left + 'px';
  marqueeBox.style.top = top + 'px';
  marqueeBox.style.width = width + 'px';
  marqueeBox.style.height = height + 'px';

  const [wx1, wy1] = clientToWorld(left, top);
  const [wx2, wy2] = clientToWorld(left + width, top + height);
  const nextSelected = new Set<string>();
  if (state.interaction.additive) {
    for (const id of state.interaction.priorSelection) nextSelected.add(id);
  }
  for (const b of getAllBoxes()) {
    if (b.x + b.width >= wx1 && b.x <= wx2 && b.y + b.height >= wy1 && b.y <= wy2) {
      nextSelected.add(b.id);
    }
  }
  let changed = nextSelected.size !== selectedIds.size;
  if (!changed) {
    for (const id of nextSelected) {
      if (!selectedIds.has(id)) {
        changed = true;
        break;
      }
    }
  }
  if (!changed) return;
  selectedIds.clear();
  for (const id of nextSelected) selectedIds.add(id);
  syncSelectionDom();
}

function applyMoveFrame(clientX: number, clientY: number, shiftKey: boolean, altKey: boolean) {
  if (!state.doc || state.interaction?.kind !== 'move') return;
  const cur = state.interaction;
  const rawDx = (clientX - cur.startClientX) / camera.scale;
  const rawDy = (clientY - cur.startClientY) / camera.scale;
  const lockedAxis = dragLockedAxis(rawDx, rawDy, shiftKey);
  const dx = lockedAxis === 'x' ? 0 : rawDx;
  const dy = lockedAxis === 'y' ? 0 : rawDy;
  const threshold = cur.shiftClickIds ? 3 / camera.scale : 1;
  if (Math.abs(dx) > threshold || Math.abs(dy) > threshold) {
    if (!cur.moved) {
      pushUndoSnapshot();
      cur.moved = true;
      if (cur.shiftClickIds) {
        for (const id of cur.shiftClickIds) selectedIds.add(id);
        syncSelectionDom();
      }
      positionSelectionBar();
    }
  }
  if (!cur.moved) return;

  if (!cachedDragDom) {
    cachedDragDom = new Map();
    for (const entry of cur.entries) {
      const sel =
        entry.kind === 'node'
          ? `.artboard[data-node-id="${entry.id}"]`
          : `.canvas-item[data-item-id="${entry.id}"]`;
      const el = world.querySelector<HTMLElement>(sel);
      if (el) cachedDragDom.set(entry.id, el);
    }
  }

  const movingIds = new Set(cur.entries.map((e) => e.id));
  const { snapDx, snapDy } = computeSnapAndDrawGuides(
    movingIds,
    cur.boxMinX + dx,
    cur.boxMinY + dy,
    cur.boxMaxX + dx,
    cur.boxMaxY + dy,
    altKey,
    lockedAxis
  );
  const finalDx = dx + snapDx;
  const finalDy = dy + snapDy;

  for (const entry of cur.entries) {
    const nextX = Math.round(entry.startX + finalDx);
    const nextY = Math.round(entry.startY + finalDy);
    if (entry.kind === 'node') {
      const node = state.doc.nodes.find((n) => n.id === entry.id);
      if (node) {
        node.x = nextX;
        node.y = nextY;
      }
    } else {
      const item = (state.doc.items || []).find((i) => i.id === entry.id);
      if (item) {
        item.x = nextX;
        item.y = nextY;
      }
    }
    const el = cachedDragDom.get(entry.id);
    if (el) {
      el.dataset.dragging = 'true';
      el.style.left = nextX + 'px';
      el.style.top = nextY + 'px';
    }
  }
  const movingGroupIds = new Set<string>();
  for (const n of state.doc.nodes) {
    if (movingIds.has(n.id) && n.groupId) movingGroupIds.add(n.groupId);
  }
  for (const i of state.doc.items || []) {
    if (movingIds.has(i.id) && i.groupId) movingGroupIds.add(i.groupId);
  }
  if (movingGroupIds.size > 0) {
    renderGroupOutlines();
  }
  if (
    state.doc.edges?.some(
      (e) =>
        movingIds.has(e.fromId) ||
        movingIds.has(e.toId) ||
        movingGroupIds.has(e.fromId) ||
        movingGroupIds.has(e.toId)
    )
  ) {
    renderWires();
  }
}

function flushPendingPointerFrame() {
  unsubscribeFrame(INTERACTION_FRAME_KEY);
  const next = pendingPointerFrame;
  pendingPointerFrame = null;
  if (!next) return;
  if (next.kind === 'marquee') {
    applyMarqueeFrame(next.clientX, next.clientY);
  } else {
    applyMoveFrame(next.clientX, next.clientY, next.shiftKey, next.altKey);
  }
}

function schedulePendingPointerFrame(frame: PendingPointerFrame) {
  pendingPointerFrame = frame;
  if (typeof requestAnimationFrame !== 'function') {
    flushPendingPointerFrame();
    return;
  }
  subscribeFrame(INTERACTION_FRAME_KEY, flushPendingPointerFrame);
}

function endInteraction(event: PointerEvent) {
  if (
    !state.interaction ||
    state.interaction.pointerId !== event.pointerId ||
    state.interaction.kind === 'dock-drag'
  ) {
    return;
  }
  flushPendingPointerFrame();
  cachedDragDom = null;
  if (state.interaction.kind === 'wire-drag') {
    if (event.type === 'pointerup') {
      finishWireDrag();
    } else {
      state.interaction = undefined;
      canvas.toggleAttribute('data-wiring', false);
      updateWireDragPreview();
    }
    syncAnimationSelection();
    if (state.pendingRemoteRevision) void refreshCanvasRevision();
    positionSelectionBar();
    return;
  }
  const finished = state.interaction;
  state.interaction = undefined;
  syncAnimationSelection();
  if (state.pendingRemoteRevision) void refreshCanvasRevision();
  canvas.toggleAttribute('data-panning', false);
  clearGuides();

  if (finished.kind === 'pan') {
    finishCameraGesture();
    return;
  }
  if (finished.kind === 'marquee') {
    marqueeBox.hidden = true;
    positionSelectionBar();
    return;
  }
  if (finished.kind === 'draw-box' || finished.kind === 'draw-arrow') {
    setTool('select');
    renderAll();
    queueSave();
    return;
  }
  if (finished.kind === 'draw-pen') {
    renderAll();
    queueSave();
    return;
  }
  if (finished.kind === 'move') {
    if (!finished.moved && finished.shiftClickIds && event.type === 'pointerup') {
      const deselect = finished.shiftClickIds.every((id) => selectedIds.has(id));
      for (const id of finished.shiftClickIds) {
        if (deselect) selectedIds.delete(id);
        else selectedIds.add(id);
      }
      syncSelectionDom();
      return;
    }
    for (const entry of finished.entries) {
      const sel =
        entry.kind === 'node'
          ? `.artboard[data-node-id="${entry.id}"]`
          : `.canvas-item[data-item-id="${entry.id}"]`;
      const el = world.querySelector<HTMLElement>(sel);
      if (el) delete el.dataset.dragging;
    }
    renderGroupOutlines();
    positionSelectionBar();
    if (finished.moved) queueSave();
    return;
  }
  if (
    finished.kind === 'part-move' ||
    finished.kind === 'part-resize' ||
    finished.kind === 'part-group-move'
  ) {
    if (finished.moved && state.doc) {
      const node = state.doc.nodes.find((n) => n.id === finished.assemblyNodeId);
      if (node?.assembly) {
        scheduleAssemblySave(node.id, node.assembly, true);
      }
    }
    return;
  }
  if (finished.kind === 'resize') {
    const sel =
      finished.targetKind === 'node'
        ? `.artboard[data-node-id="${finished.targetId}"]`
        : `.canvas-item[data-item-id="${finished.targetId}"]`;
    const el = world.querySelector<HTMLElement>(sel);
    if (el) delete el.dataset.dragging;
    renderGroupOutlines();
    positionSelectionBar();
    if (finished.moved) queueSave();
    return;
  }
  if (finished.kind === 'multi-resize') {
    for (const entry of finished.entries) {
      const sel =
        entry.kind === 'node'
          ? `.artboard[data-node-id="${entry.id}"]`
          : `.canvas-item[data-item-id="${entry.id}"]`;
      const el = world.querySelector<HTMLElement>(sel);
      if (el) delete el.dataset.dragging;
    }
    renderAll();
    positionSelectionBar();
    if (finished.moved) queueSave();
  }
}

export function bindInteractions() {
  const classifyWheel = createAdaptiveWheelClassifier();

  // Capture-phase middle-mouse native autoscroll blockers (Windows/Linux Chrome & Edge)
  canvas.addEventListener(
    'mousedown',
    (event) => {
      if (event.button === 1) {
        event.preventDefault();
      }
    },
    true
  );

  canvas.addEventListener(
    'auxclick',
    (event) => {
      if (event.button === 1) {
        event.preventDefault();
      }
    },
    true
  );

  // Capture-phase middle-mouse & Space+Left pan takeover so dense artboards/notes/titles never block panning
  canvas.addEventListener(
    'pointerdown',
    (event) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (
        target.closest(
          '.chrome, .canvas-header, .studio-header-bar, .inspector-dock, .studio-inspector-dock, #inspector-panel, .studio-inspector-panel, .studio-workbench-dock, #workbench-dock, .studio-status-bar, .modal-backdrop, .modal-card, .custom-select-popover, .context-menu, .canvas-ruler, .canvas-ruler-guide'
        )
      ) {
        return;
      }
      const activeTool = state.spaceHeld ? 'hand' : canvas.dataset.tool || 'select';
      const isMiddlePan = event.button === 1;
      const isHandPan = event.button === 0 && activeTool === 'hand';
      if (!isMiddlePan && !isHandPan) return;
      if (state.interaction) return;
      event.preventDefault();
      event.stopPropagation();
      hideTooltip();
      cancelCameraAnimation();
      canvas.focus({ preventScroll: true });
      state.interaction = {
        kind: 'pan',
        pointerId: event.pointerId,
        clientX: event.clientX,
        clientY: event.clientY,
      };
      canvas.toggleAttribute('data-panning', true);
      startCameraGesture();
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        /* Ignore synthetic pointer capture error */
      }
      syncAnimationSelection();
    },
    true
  );

  canvas.addEventListener(
    'wheel',
    (event) => {
      if (
        !specDocBackdrop.hidden ||
        !confirmBackdrop.hidden ||
        state.searchOpen ||
        state.regionOverviewOpen ||
        state.activeCustomSelectPopover ||
        (event.target as Element).closest(
          '.chrome, .canvas-header, .studio-header-bar, .inspector-dock, .studio-inspector-dock, #inspector-panel, .studio-inspector-panel, .studio-workbench-dock, #workbench-dock, .studio-status-bar, .modal-backdrop, .modal-card, .custom-select-popover'
        )
      ) {
        return;
      }
      event.preventDefault();
      if (!state.wheelFrozen) {
        hideTooltip();
        cancelCameraAnimation();
        state.wheelFrozen = true;
        startCameraGesture();
        syncAnimationSelection();
      }
      window.clearTimeout(state.wheelTimer);
      state.wheelTimer = window.setTimeout(() => {
        state.wheelFrozen = false;
        finishCameraGesture();
        syncAnimationSelection();
      }, 160);
      const mode = classifyWheel(event);
      if (mode === 'pan') {
        const unit = event.deltaMode === 1 ? 16 : 1;
        const dx = event.shiftKey && event.deltaX === 0 ? event.deltaY * unit : event.deltaX * unit;
        const dy = event.shiftKey && event.deltaX === 0 ? 0 : event.deltaY * unit;
        camera.left -= dx;
        camera.top -= dy;
        scheduleCameraView();
      } else {
        const bounds = canvas.getBoundingClientRect();
        zoomBy(
          computeWheelZoomFactor(event),
          event.clientX - bounds.left,
          event.clientY - bounds.top,
          false,
          true
        );
      }
    },
    { passive: false }
  );

  canvas.addEventListener('pointerdown', (event) => {
    queueMicrotask(syncAnimationSelection);
    hideTooltip();
    const target = event.target as HTMLElement;
    if (!target.closest('.canvas-header') && !canvasMenu.hidden) {
      setCanvasMenuOpen(false);
    }

    // Connection port drag-out (`A -> B` or drag to blank space to spawn derived artboard)
    const portEl = target.closest<HTMLElement>('.wire-port');
    if (portEl && event.button === 0 && !state.interaction && state.doc) {
      const fromId = portEl.dataset.portOwner || '';
      const fromSide = (portEl.dataset.side as SvgEdgeSide) || 'right';
      const box = getConnectableRectById(fromId);
      if (box) {
        event.preventDefault();
        event.stopPropagation();
        const [wx, wy] = clientToWorld(event.clientX, event.clientY);
        const anchor = computeFrameSideAnchor(box, fromSide);
        state.interaction = {
          kind: 'wire-drag',
          pointerId: event.pointerId,
          fromId,
          fromSide,
          startWorldX: anchor.x,
          startWorldY: anchor.y,
          currentWorldX: wx,
          currentWorldY: wy,
        };
        canvas.toggleAttribute('data-wiring', true);
        positionSelectionBar();
        updateWireDragPreview();
        try {
          canvas.setPointerCapture(event.pointerId);
        } catch {
          /* Ignore synthetic pointer capture error */
        }
        return;
      }
    }
    if (
      target.closest('.chrome') ||
      target.closest('.canvas-header') ||
      target.closest('.studio-header-bar') ||
      target.closest('.inspector-dock') ||
      target.closest('.studio-inspector-dock') ||
      target.closest('#inspector-panel') ||
      target.closest('.studio-inspector-panel') ||
      target.closest('.studio-workbench-dock') ||
      target.closest('#workbench-dock') ||
      target.closest('.studio-status-bar') ||
      target.closest('.empty-actions') ||
      target.closest('.modal-backdrop') ||
      target.closest('.modal-card') ||
      target.closest('select, input, textarea, button, label')
    ) {
      return;
    }
    if (
      target.closest('.item-note-editor') ||
      target.closest('.item-text-editor') ||
      target.closest('.item-frame-input') ||
      target.closest('.artboard-title-input') ||
      target.closest('.canvas-title-input') ||
      target.closest('.part-name-input') ||
      target.closest('[contenteditable="true"]')
    ) {
      return;
    }
    canvas.focus({ preventScroll: true });

    const activeTool = state.spaceHeld ? 'hand' : canvas.dataset.tool || 'select';
    const shouldPan = event.button === 1 || (event.button === 0 && activeTool === 'hand');
    if (shouldPan) {
      if (state.interaction) return;
      event.preventDefault();
      cancelCameraAnimation();
      state.interaction = {
        kind: 'pan',
        pointerId: event.pointerId,
        clientX: event.clientX,
        clientY: event.clientY,
      };
      canvas.toggleAttribute('data-panning', true);
      return;
    }

    if (event.button !== 0 || state.interaction) return;

    if (!importPanel.hidden) setImportOpen(false);
    if (!deliverPanel.hidden) deliverPanel.hidden = true;
    if (!composePanel.hidden) setComposeOpen(false);
    if (!shortcutsPanel.hidden) setShortcutsOpen(false);
    if (!canvasSettingsPanel.hidden) setCanvasSettingsOpen(false);

    // Direct On-Canvas Merged-SVG Layer Layout Editing Mode
    if (state.editingSvgLayoutNodeId && handleSvgLayerEditPointerDown(event)) {
      return;
    }

    // Direct On-Canvas Assembly Part & Group Editing Mode
    if (state.editingAssemblyId && state.doc) {
      const asmNode = state.doc.nodes.find((n) => n.id === state.editingAssemblyId);
      const partBox = target.closest<HTMLElement>('.assembly-part-box');
      if (asmNode?.assembly && partBox) {
        if (partBox.dataset.isGroup === 'true' && partBox.dataset.groupId) {
          const grp = (asmNode.assembly.groups || []).find((g) => g.id === partBox.dataset.groupId);
          if (grp && !grp.locked) {
            event.preventDefault();
            event.stopPropagation();
            state.activeAssemblyGroupId = grp.id;
            state.activeAssemblyPartIndex = null;
            state.interaction = {
              kind: 'part-group-move',
              pointerId: event.pointerId,
              assemblyNodeId: asmNode.id,
              groupId: grp.id,
              startClientX: event.clientX,
              startClientY: event.clientY,
              startX: grp.x ?? 0,
              startY: grp.y ?? 0,
              moved: false,
            };
            renderInspector();
            return;
          }
        }
        const idx = Number(partBox.dataset.partIndex);
        const part = asmNode.assembly.parts[idx];
        const partGrp = part?.groupId
          ? (asmNode.assembly.groups || []).find((g) => g.id === part.groupId)
          : undefined;
        if (part && !part.locked && !partGrp?.locked) {
          event.preventDefault();
          event.stopPropagation();
          state.activeAssemblyGroupId = null;
          state.activeAssemblyPartIndex = idx;
          const allBoxes = world.querySelectorAll<HTMLElement>(
            `.artboard[data-node-id="${asmNode.id}"] .assembly-part-box`
          );
          allBoxes.forEach((b) => {
            b.dataset.active = String(
              b.dataset.isGroup !== 'true' && Number(b.dataset.partIndex) === idx
            );
          });
          const partHandle = target.closest<HTMLElement>('.resize-handle[data-part-corner]');
          const srcNode = state.doc.nodes.find((n) => n.id === part.sourceNodeId);
          const partVbW = srcNode?.viewBox.width || 100;
          const partVbH = srcNode?.viewBox.height || 100;
          if (partHandle?.dataset.partCorner) {
            state.interaction = {
              kind: 'part-resize',
              pointerId: event.pointerId,
              assemblyNodeId: asmNode.id,
              partIndex: idx,
              corner: partHandle.dataset.partCorner,
              startClientX: event.clientX,
              startClientY: event.clientY,
              startX: part.x,
              startY: part.y,
              startScale: part.scale ?? 1,
              partVbW,
              partVbH,
              moved: false,
            };
          } else {
            state.interaction = {
              kind: 'part-move',
              pointerId: event.pointerId,
              assemblyNodeId: asmNode.id,
              partIndex: idx,
              startClientX: event.clientX,
              startClientY: event.clientY,
              startX: part.x,
              startY: part.y,
              moved: false,
            };
          }
          renderInspector();
          return;
        }
      }
      const clickedEditingArtboard = target.closest<HTMLElement>(
        `.artboard[data-node-id="${state.editingAssemblyId}"]`
      );
      if (!clickedEditingArtboard) {
        exitAssemblyEditMode();
      }
      return;
    }

    const [wx, wy] = clientToWorld(event.clientX, event.clientY);

    if (activeTool === 'stamp') {
      const itemId = target.closest<HTMLElement>('.canvas-item')?.dataset.itemId;
      if (itemId && state.doc?.items?.some((item) => item.id === itemId && item.type === 'stamp')) {
        event.preventDefault();
        setSingleSelection(itemId);
        setTool('select');
        syncSelectionDom();
        return;
      }
    }

    // Creation tools: text, note, stamp (click-to-place)
    if (activeTool === 'text' || activeTool === 'note' || activeTool === 'stamp') {
      event.preventDefault();
      void spawnCanvasItemAt(activeTool, wx, wy);
      return;
    }

    if (['frame', 'rectangle', 'pen', 'arrow'].includes(activeTool)) {
      event.preventDefault();
      const startDraw = async () => {
        await ensureCanvas();
        if (!state.doc) return;
        pushUndoSnapshot();
        const items = ensureItems();
        if (activeTool === 'frame' || activeTool === 'rectangle') {
          const id = makeItemId(activeTool);
          const position = {
            x: Math.round(wx),
            y: Math.round(wy),
          };
          items.push(
            activeTool === 'frame'
              ? {
                  id,
                  type: 'frame',
                  title: '分区 ' + (items.filter((i) => i.type === 'frame').length + 1),
                  ...position,
                  width: 80,
                  height: 60,
                  color: state.activeFrameColor,
                }
              : {
                  id,
                  type: 'rectangle',
                  ...position,
                  width: 8,
                  height: 8,
                  color: state.activeDrawColor,
                  strokeWidth: state.activeStrokeWidth,
                }
          );
          setSingleSelection(id);
          renderAll();
          state.interaction = {
            kind: 'draw-box',
            pointerId: event.pointerId,
            itemId: id,
            startWorldX: wx,
            startWorldY: wy,
          };
        } else if (activeTool === 'pen') {
          const id = makeItemId('pen');
          items.push({
            id,
            type: 'pen',
            x: Math.round(wx),
            y: Math.round(wy),
            width: 8,
            height: 8,
            points: [
              [0, 0],
              [1, 1],
            ],
            color: state.activeDrawColor,
            strokeWidth: state.activeStrokeWidth,
          });
          setSingleSelection(id);
          renderAll();
          state.interaction = {
            kind: 'draw-pen',
            pointerId: event.pointerId,
            itemId: id,
            worldPoints: [[wx, wy]],
          };
        } else {
          const id = makeItemId('arrow');
          items.push({
            id,
            type: 'arrow',
            x: Math.round(wx),
            y: Math.round(wy),
            width: 12,
            height: 12,
            from: [0, 0],
            to: [12, 0],
            color: state.activeDrawColor,
            strokeWidth: state.activeStrokeWidth,
            style: state.activeArrowStyle,
          });
          setSingleSelection(id);
          renderAll();
          state.interaction = {
            kind: 'draw-arrow',
            pointerId: event.pointerId,
            itemId: id,
            startWorldX: wx,
            startWorldY: wy,
          };
        }
        try {
          canvas.setPointerCapture(event.pointerId);
        } catch {
          /* Ignore if pointer already released */
        }
      };
      void startDraw();
      return;
    }

    // Multi-selection bounding box proportional resize handle
    const multiHandleEl = target.closest<HTMLElement>('.multi-resize-handle');
    if (multiHandleEl?.dataset.corner && state.doc) {
      const entries: MoveEntry[] = getAllBoxes()
        .filter((b) => selectedIds.has(b.id) && !isBoxLocked(b))
        .map((b) => ({
          id: b.id,
          kind: b.kind,
          startX: b.x,
          startY: b.y,
          width: b.width,
          height: b.height,
        }));
      if (entries.length > 0) {
        event.preventDefault();
        event.stopPropagation();
        pushUndoSnapshot();
        const boxMinX = Math.min(...entries.map((e) => e.startX));
        const boxMinY = Math.min(...entries.map((e) => e.startY));
        const boxMaxX = Math.max(...entries.map((e) => e.startX + e.width));
        const boxMaxY = Math.max(...entries.map((e) => e.startY + e.height));
        state.interaction = {
          kind: 'multi-resize',
          pointerId: event.pointerId,
          corner: multiHandleEl.dataset.corner,
          entries,
          startClientX: event.clientX,
          startClientY: event.clientY,
          boxMinX,
          boxMinY,
          boxMaxX,
          boxMaxY,
          moved: false,
        };
        return;
      }
    }

    // Select / move / resize existing SVG artboard or universal canvas item
    const handleEl = target.closest<HTMLElement>('.resize-handle');
    const artboardEl = target.closest<HTMLElement>('.artboard');
    const itemEl = target.closest<HTMLElement>('.canvas-item');
    const hitId = artboardEl?.dataset.nodeId || itemEl?.dataset.itemId || '';
    const hitKind: 'node' | 'item' | null = artboardEl ? 'node' : itemEl ? 'item' : null;

    // Direct on-canvas layer hit-testing: Cmd/Ctrl + Click on an artboard selects the exact clicked SVG layer
    if (
      hitKind === 'node' &&
      hitId &&
      !handleEl &&
      (event.metaKey || event.ctrlKey) &&
      !event.shiftKey &&
      artboardEl &&
      state.doc
    ) {
      const node = state.doc.nodes.find((n) => n.id === hitId);
      if (node) {
        event.preventDefault();
        event.stopPropagation();
        setSingleSelection(node.id);
        syncSelectionDom();
        reconcileArtboardLod();
        const host = artboardEl.querySelector<HTMLElement>('.artboard-svg-host');
        const hitPath = hitTestArtboardLayerPath(host, event.clientX, event.clientY);
        if (hitPath) {
          selectLayerOnArtboardByPath(node, hitPath);
          return;
        }
        // If the artboard was cold-img and just promoted to hot-live, retry hit-test after mount
        const cx = event.clientX;
        const cy = event.clientY;
        window.setTimeout(() => {
          const retryPath = hitTestArtboardLayerPath(host, cx, cy);
          if (retryPath && state.doc?.nodes.some((n) => n.id === node.id)) {
            selectLayerOnArtboardByPath(node, retryPath);
          }
        }, 120);
        return;
      }
    }

    if (hitId && hitKind && state.doc) {
      const box = getAllBoxes().find((b) => b.id === hitId);
      if (!box) return;
      const hitGroupId = !event.altKey ? getBoxGroupId(box) : undefined;
      const targetGroupIds = hitGroupId ? getGroupMemberIds(hitGroupId) : [hitId];
      const shiftClickIds = event.shiftKey && !handleEl ? targetGroupIds : undefined;
      if (!shiftClickIds && targetGroupIds.some((id) => !selectedIds.has(id))) {
        selectedIds.clear();
        for (const id of targetGroupIds) selectedIds.add(id);
        syncSelectionDom();
      }
      // Do NOT call preventDefault on double-clickable titles/text boxes or call setPointerCapture prematurely!
      if (
        !target.closest('.artboard-title') &&
        !target.closest('.item-text-box') &&
        !target.closest('.item-frame-head')
      ) {
        event.preventDefault();
      }

      if (handleEl?.dataset.corner) {
        if (isBoxLocked(box)) {
          showToast('对象已锁定，按 Shift+L 解锁后可调整尺寸');
          return;
        }
        event.preventDefault();
        pushUndoSnapshot();
        state.interaction = {
          kind: 'resize',
          pointerId: event.pointerId,
          targetId: hitId,
          targetKind: hitKind,
          corner: handleEl.dataset.corner,
          startClientX: event.clientX,
          startClientY: event.clientY,
          startX: box.x,
          startY: box.y,
          startW: box.width,
          startH: box.height,
          moved: false,
        };
      } else {
        // Build multi-move set (including objects enclosed inside any dragged Frame!)
        const moveSet = new Set<string>(selectedIds);
        for (const id of shiftClickIds ?? []) moveSet.add(id);
        if (!event.altKey) {
          const boxes = getAllBoxes();
          for (const b of boxes) {
            if (!moveSet.has(b.id) || b.item?.type !== 'frame' || isBoxLocked(b)) continue;
            for (const cand of boxes) {
              if (moveSet.has(cand.id) || cand.item?.type === 'frame' || isBoxLocked(cand))
                continue;
              const cx = cand.x + cand.width / 2;
              const cy = cand.y + cand.height / 2;
              if (cx >= b.x && cx <= b.x + b.width && cy >= b.y && cy <= b.y + b.height) {
                moveSet.add(cand.id);
              }
            }
          }
        }
        const entries: MoveEntry[] = getAllBoxes()
          .filter((b) => moveSet.has(b.id) && !isBoxLocked(b))
          .map((b) => ({
            id: b.id,
            kind: b.kind,
            startX: b.x,
            startY: b.y,
            width: b.width,
            height: b.height,
          }));
        if (entries.length === 0) {
          if (shiftClickIds) {
            const deselect = shiftClickIds.every((id) => selectedIds.has(id));
            for (const id of shiftClickIds) {
              if (deselect) selectedIds.delete(id);
              else selectedIds.add(id);
            }
            syncSelectionDom();
          }
          return;
        }
        const boxMinX = Math.min(...entries.map((e) => e.startX));
        const boxMinY = Math.min(...entries.map((e) => e.startY));
        const boxMaxX = Math.max(...entries.map((e) => e.startX + e.width));
        const boxMaxY = Math.max(...entries.map((e) => e.startY + e.height));
        state.interaction = {
          kind: 'move',
          pointerId: event.pointerId,
          entries,
          startClientX: event.clientX,
          startClientY: event.clientY,
          boxMinX,
          boxMinY,
          boxMaxX,
          boxMaxY,
          moved: false,
          shiftClickIds,
        };
      }
      return;
    }

    // Empty canvas drag in select tool -> Marquee box selection!
    event.preventDefault();
    const priorSelection = new Set(selectedIds);
    if (!event.shiftKey && selectedIds.size > 0) {
      setSingleSelection(null);
      deliverPanel.hidden = true;
      syncSelectionDom();
    }
    state.interaction = {
      kind: 'marquee',
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      additive: event.shiftKey,
      priorSelection,
    };
    marqueeBox.hidden = false;
    marqueeBox.style.left = event.clientX + 'px';
    marqueeBox.style.top = event.clientY + 'px';
    marqueeBox.style.width = '0px';
    marqueeBox.style.height = '0px';
  });

  window.addEventListener('pointermove', (event) => {
    if (!state.interaction || state.interaction.pointerId !== event.pointerId) return;
    if (state.interaction.kind === 'pan') {
      startCameraGesture();
      camera.left += event.clientX - state.interaction.clientX;
      camera.top += event.clientY - state.interaction.clientY;
      state.interaction.clientX = event.clientX;
      state.interaction.clientY = event.clientY;
      scheduleCameraView();
      return;
    }
    if (!state.doc) return;

    if (state.interaction.kind === 'wire-drag') {
      const [wx, wy] = clientToWorld(event.clientX, event.clientY);
      state.interaction.currentWorldX = wx;
      state.interaction.currentWorldY = wy;
      const hit = findConnectableTargetAt(wx, wy, state.interaction.fromId);
      state.interaction.snapTargetId = hit?.id;
      state.interaction.snapTargetSide = hit?.side;
      state.hoveredConnectableId = hit?.id;
      updateWireDragPreview();
      return;
    }

    if (state.interaction.kind === 'marquee') {
      schedulePendingPointerFrame({
        kind: 'marquee',
        clientX: event.clientX,
        clientY: event.clientY,
        shiftKey: event.shiftKey,
        altKey: event.altKey,
      });
      return;
    }

    const [wx, wy] = clientToWorld(event.clientX, event.clientY);

    if (state.interaction.kind === 'draw-box') {
      const cur = state.interaction;
      const item = (state.doc.items || []).find((i) => i.id === cur.itemId);
      if (!item || (item.type !== 'frame' && item.type !== 'rectangle')) return;
      const dx = wx - cur.startWorldX;
      const dy = wy - cur.startWorldY;
      const multiplier = event.altKey ? 2 : 1;
      const minWidth = item.type === 'frame' ? 80 : 8;
      const minHeight = item.type === 'frame' ? 60 : 8;
      const width = Math.max(minWidth, Math.round(Math.abs(dx) * multiplier));
      const height = Math.max(minHeight, Math.round(Math.abs(dy) * multiplier));
      item.width = Math.min(4096, event.shiftKey ? Math.max(width, height) : width);
      item.height = Math.min(4096, event.shiftKey ? Math.max(width, height) : height);
      item.x = Math.round(
        cur.startWorldX - (event.altKey ? item.width / 2 : dx < 0 ? item.width : 0)
      );
      item.y = Math.round(
        cur.startWorldY - (event.altKey ? item.height / 2 : dy < 0 ? item.height : 0)
      );
      renderCanvasItems();
      return;
    }

    if (state.interaction.kind === 'draw-pen') {
      const cur = state.interaction;
      const item = (state.doc.items || []).find((i) => i.id === cur.itemId);
      if (!item || item.type !== 'pen') return;
      const last = cur.worldPoints[cur.worldPoints.length - 1];
      const start = cur.worldPoints[0];
      if (Math.hypot(wx - last[0], wy - last[1]) >= 2 / camera.scale) {
        if (cur.worldPoints.length < 1000) cur.worldPoints.push([wx, wy]);
        else cur.worldPoints[cur.worldPoints.length - 1] = [wx, wy];
      }
      const points: Array<[number, number]> = event.shiftKey ? [start, [wx, wy]] : cur.worldPoints;
      const pad = Math.max(6, (item.strokeWidth || 3) * 2);
      const minX = Math.min(...points.map((p) => p[0])) - pad;
      const minY = Math.min(...points.map((p) => p[1])) - pad;
      const maxX = Math.max(...points.map((p) => p[0])) + pad;
      const maxY = Math.max(...points.map((p) => p[1])) + pad;
      item.x = Math.round(minX);
      item.y = Math.round(minY);
      item.width = Math.max(12, Math.round(maxX - minX));
      item.height = Math.max(12, Math.round(maxY - minY));
      item.points = (points.length >= 2 ? points : [start, [wx, wy]]).map(([px, py]) => [
        Math.round((px - item.x) * 10) / 10,
        Math.round((py - item.y) * 10) / 10,
      ]);
      renderCanvasItems();
      return;
    }

    if (state.interaction.kind === 'draw-arrow') {
      const cur = state.interaction;
      const item = (state.doc.items || []).find((i) => i.id === cur.itemId);
      if (!item || item.type !== 'arrow') return;
      let endX = wx;
      let endY = wy;
      if (event.shiftKey) {
        const dx = wx - cur.startWorldX;
        const dy = wy - cur.startWorldY;
        const step = Math.PI / 4;
        const angle = Math.round(Math.atan2(dy, dx) / step) * step;
        const distance = dx * Math.cos(angle) + dy * Math.sin(angle);
        endX = cur.startWorldX + Math.cos(angle) * distance;
        endY = cur.startWorldY + Math.sin(angle) * distance;
      }
      const pad = Math.max(16, (item.strokeWidth || 2.5) * 3);
      const minX = Math.min(cur.startWorldX, endX) - pad;
      const minY = Math.min(cur.startWorldY, endY) - pad;
      const maxX = Math.max(cur.startWorldX, endX) + pad;
      const maxY = Math.max(cur.startWorldY, endY) + pad;
      item.x = Math.round(minX);
      item.y = Math.round(minY);
      item.width = Math.max(24, Math.round(maxX - minX));
      item.height = Math.max(24, Math.round(maxY - minY));
      item.from = [
        Math.round((cur.startWorldX - item.x) * 10) / 10,
        Math.round((cur.startWorldY - item.y) * 10) / 10,
      ];
      item.to = [Math.round((endX - item.x) * 10) / 10, Math.round((endY - item.y) * 10) / 10];
      renderCanvasItems();
      return;
    }

    if (state.interaction.kind === 'move') {
      schedulePendingPointerFrame({
        kind: 'move',
        clientX: event.clientX,
        clientY: event.clientY,
        shiftKey: event.shiftKey,
        altKey: event.altKey,
      });
      return;
    }

    if (state.interaction.kind === 'part-move') {
      const cur = state.interaction;
      const node = state.doc.nodes.find((n) => n.id === cur.assemblyNodeId);
      const asm = node?.assembly;
      const part = asm?.parts[cur.partIndex];
      if (!node || !asm || !part) return;
      const dxSvg =
        ((event.clientX - cur.startClientX) / camera.scale) * (asm.width / Math.max(1, node.width));
      const dySvg =
        ((event.clientY - cur.startClientY) / camera.scale) *
        (asm.height / Math.max(1, node.height));
      if (Math.abs(dxSvg) > 0.5 || Math.abs(dySvg) > 0.5) cur.moved = true;
      if (!cur.moved) return;
      const lockedAxis = dragLockedAxis(dxSvg, dySvg, event.shiftKey);
      part.x = Math.round(cur.startX + (lockedAxis === 'x' ? 0 : dxSvg));
      part.y = Math.round(cur.startY + (lockedAxis === 'y' ? 0 : dySvg));
      liveUpdateAssemblyPartDom(node, cur.partIndex);
      return;
    }

    if (state.interaction.kind === 'part-group-move') {
      const cur = state.interaction;
      const node = state.doc.nodes.find((n) => n.id === cur.assemblyNodeId);
      const asm = node?.assembly;
      const grp = (asm?.groups || []).find((g) => g.id === cur.groupId);
      if (!node || !asm || !grp) return;
      const dxSvg =
        ((event.clientX - cur.startClientX) / camera.scale) * (asm.width / Math.max(1, node.width));
      const dySvg =
        ((event.clientY - cur.startClientY) / camera.scale) *
        (asm.height / Math.max(1, node.height));
      if (Math.abs(dxSvg) > 0.5 || Math.abs(dySvg) > 0.5) cur.moved = true;
      if (!cur.moved) return;
      const lockedAxis = dragLockedAxis(dxSvg, dySvg, event.shiftKey);
      grp.x = Math.round(cur.startX + (lockedAxis === 'x' ? 0 : dxSvg));
      grp.y = Math.round(cur.startY + (lockedAxis === 'y' ? 0 : dySvg));
      liveUpdateAssemblyGroupDom(node, cur.groupId);
      return;
    }

    if (state.interaction.kind === 'part-resize') {
      const cur = state.interaction;
      const node = state.doc.nodes.find((n) => n.id === cur.assemblyNodeId);
      const asm = node?.assembly;
      const part = asm?.parts[cur.partIndex];
      if (!node || !asm || !part) return;
      const dxSvg =
        ((event.clientX - cur.startClientX) / camera.scale) * (asm.width / Math.max(1, node.width));
      const dySvg =
        ((event.clientY - cur.startClientY) / camera.scale) *
        (asm.height / Math.max(1, node.height));
      if (Math.abs(dxSvg) > 0.5 || Math.abs(dySvg) > 0.5) cur.moved = true;
      if (!cur.moved) return;
      const dirX = cur.corner.includes('e') ? 1 : -1;
      const dirY = cur.corner.includes('s') ? 1 : -1;
      const startW = cur.partVbW * cur.startScale;
      const startH = cur.partVbH * cur.startScale;
      const multiplier = event.altKey ? 2 : 1;
      const ratioX = (startW + dxSvg * dirX * multiplier) / Math.max(1, startW);
      const ratioY = (startH + dySvg * dirY * multiplier) / Math.max(1, startH);
      const ratio = Math.abs(dxSvg) >= Math.abs(dySvg) ? ratioX : ratioY;
      const nextScale = Math.max(
        0.05,
        Math.min(8, Math.round(cur.startScale * ratio * 1000) / 1000)
      );
      const nextW = cur.partVbW * nextScale;
      const nextH = cur.partVbH * nextScale;
      part.scale = nextScale;
      part.x = Math.round(cur.startX + (startW - nextW) * (event.altKey ? 0.5 : dirX < 0 ? 1 : 0));
      part.y = Math.round(cur.startY + (startH - nextH) * (event.altKey ? 0.5 : dirY < 0 ? 1 : 0));
      liveUpdateAssemblyPartDom(node, cur.partIndex);
      return;
    }

    if (state.interaction.kind === 'resize') {
      const current = state.interaction;
      const dx = (event.clientX - current.startClientX) / camera.scale;
      const dy = (event.clientY - current.startClientY) / camera.scale;
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
        if (!current.moved) {
          current.moved = true;
          positionSelectionBar();
        }
      }
      if (!current.moved) return;
      const aspect = current.startW / Math.max(1, current.startH);
      const itemType =
        current.targetKind === 'item'
          ? (state.doc.items || []).find((i) => i.id === current.targetId)?.type
          : undefined;
      const keepAspect =
        current.targetKind === 'node' || itemType === 'image' ? !event.shiftKey : event.shiftKey;
      const dirX = current.corner.includes('e') ? 1 : -1;
      const dirY = current.corner.includes('s') ? 1 : -1;
      const minW =
        current.targetKind === 'node'
          ? 48
          : itemType === 'rectangle'
            ? 8
            : itemType === 'frame'
              ? 80
              : 36;
      const minH =
        current.targetKind === 'node'
          ? 48
          : itemType === 'rectangle'
            ? 8
            : itemType === 'frame'
              ? 60
              : 24;
      const multiplier = event.altKey ? 2 : 1;
      let nextW = Math.max(minW, Math.min(4096, current.startW + dx * dirX * multiplier));
      let nextH = Math.max(minH, Math.min(4096, current.startH + dy * dirY * multiplier));
      if (keepAspect) {
        if (Math.abs(dx) >= Math.abs(dy)) {
          nextH = Math.max(minH, Math.min(4096, nextW / aspect));
        } else {
          nextW = Math.max(minW, Math.min(4096, nextH * aspect));
        }
      }
      const snapped = snapResizeAndDrawGuides(
        {
          start: {
            x: current.startX,
            y: current.startY,
            width: current.startW,
            height: current.startH,
          },
          rawWidth: nextW,
          rawHeight: nextH,
          corner: current.corner,
          centered: event.altKey,
          keepAspect,
          minWidth: minW,
          minHeight: minH,
          maxWidth: 4096,
          maxHeight: 4096,
        },
        new Set([current.targetId])
      );
      const nextX = Math.round(snapped.x);
      const nextY = Math.round(snapped.y);
      nextW = Math.round(snapped.x + snapped.width) - nextX;
      nextH = Math.round(snapped.y + snapped.height) - nextY;

      if (current.targetKind === 'node') {
        const node = state.doc.nodes.find((item) => item.id === current.targetId);
        if (!node) return;
        node.width = nextW;
        node.height = nextH;
        node.x = nextX;
        node.y = nextY;
        const el = world.querySelector<HTMLElement>(`.artboard[data-node-id="${node.id}"]`);
        if (el) {
          el.dataset.dragging = 'true';
          el.style.left = node.x + 'px';
          el.style.top = node.y + 'px';
          el.style.width = node.width + 'px';
          el.style.height = node.height + 'px';
        }
      } else {
        const item = (state.doc.items || []).find((i) => i.id === current.targetId);
        if (!item) return;
        const scaleX = nextW / Math.max(1, item.width);
        const scaleY = nextH / Math.max(1, item.height);
        if (item.type === 'pen') {
          item.points = item.points.map(([px, py]) => [
            Math.round(px * scaleX * 10) / 10,
            Math.round(py * scaleY * 10) / 10,
          ]);
        } else if (item.type === 'arrow') {
          item.from = [
            Math.round(item.from[0] * scaleX * 10) / 10,
            Math.round(item.from[1] * scaleY * 10) / 10,
          ];
          item.to = [
            Math.round(item.to[0] * scaleX * 10) / 10,
            Math.round(item.to[1] * scaleY * 10) / 10,
          ];
        }
        item.width = nextW;
        item.height = nextH;
        item.x = nextX;
        item.y = nextY;
        renderCanvasItems();
      }
      if (state.doc.edges?.length) renderWires();
      return;
    }

    if (state.interaction.kind === 'multi-resize') {
      const cur = state.interaction;
      const dx = (event.clientX - cur.startClientX) / camera.scale;
      const dy = (event.clientY - cur.startClientY) / camera.scale;
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
        if (!cur.moved) {
          cur.moved = true;
          positionSelectionBar();
        }
      }
      if (!cur.moved) return;
      const startW = Math.max(16, cur.boxMaxX - cur.boxMinX);
      const startH = Math.max(16, cur.boxMaxY - cur.boxMinY);
      const dirX = cur.corner.includes('e') ? 1 : -1;
      const dirY = cur.corner.includes('s') ? 1 : -1;
      const anchorX = dirX > 0 ? cur.boxMinX : cur.boxMaxX;
      const anchorY = dirY > 0 ? cur.boxMinY : cur.boxMaxY;
      const rawScaleX = (startW + dx * dirX) / startW;
      const rawScaleY = (startH + dy * dirY) / startH;
      const rawScale = Math.abs(dx) >= Math.abs(dy) ? rawScaleX : rawScaleY;
      const minAllowedScale = Math.max(
        0.15,
        ...cur.entries.map((e) => Math.max(48 / Math.max(1, e.width), 48 / Math.max(1, e.height)))
      );
      const maxAllowedScale = Math.min(
        6,
        ...cur.entries.map((e) =>
          Math.min(4096 / Math.max(1, e.width), 4096 / Math.max(1, e.height))
        )
      );
      const clampedScale = Math.max(minAllowedScale, Math.min(maxAllowedScale, rawScale));
      const boundsWidth = cur.boxMaxX - cur.boxMinX;
      const boundsHeight = cur.boxMaxY - cur.boxMinY;
      const snapped = snapResizeAndDrawGuides(
        {
          start: { x: cur.boxMinX, y: cur.boxMinY, width: boundsWidth, height: boundsHeight },
          rawWidth: boundsWidth * clampedScale,
          rawHeight: boundsHeight * clampedScale,
          corner: cur.corner,
          keepAspect: true,
          minWidth: boundsWidth * minAllowedScale,
          minHeight: boundsHeight * minAllowedScale,
          maxWidth: boundsWidth * maxAllowedScale,
          maxHeight: boundsHeight * maxAllowedScale,
        },
        selectedIds
      );
      const scale = snapped.width / boundsWidth;

      for (const entry of cur.entries) {
        const nextX = Math.round(anchorX + (entry.startX - anchorX) * scale);
        const nextY = Math.round(anchorY + (entry.startY - anchorY) * scale);
        const nextRight = Math.round(anchorX + (entry.startX + entry.width - anchorX) * scale);
        const nextBottom = Math.round(anchorY + (entry.startY + entry.height - anchorY) * scale);
        const nextW = Math.max(32, nextRight - nextX);
        const nextH = Math.max(32, nextBottom - nextY);
        if (entry.kind === 'node') {
          const node = state.doc.nodes.find((n) => n.id === entry.id);
          if (node) {
            node.x = nextX;
            node.y = nextY;
            node.width = nextW;
            node.height = nextH;
          }
          const el = world.querySelector<HTMLElement>(`.artboard[data-node-id="${entry.id}"]`);
          if (el) {
            el.dataset.dragging = 'true';
            el.style.left = nextX + 'px';
            el.style.top = nextY + 'px';
            el.style.width = nextW + 'px';
            el.style.height = nextH + 'px';
          }
        } else {
          const item = (state.doc.items || []).find((i) => i.id === entry.id);
          if (item) {
            const relScaleX = nextW / Math.max(1, item.width);
            const relScaleY = nextH / Math.max(1, item.height);
            if (item.type === 'pen') {
              item.points = item.points.map(([px, py]) => [
                Math.round(px * relScaleX * 10) / 10,
                Math.round(py * relScaleY * 10) / 10,
              ]);
            } else if (item.type === 'arrow') {
              item.from = [
                Math.round(item.from[0] * relScaleX * 10) / 10,
                Math.round(item.from[1] * relScaleY * 10) / 10,
              ];
              item.to = [
                Math.round(item.to[0] * relScaleX * 10) / 10,
                Math.round(item.to[1] * relScaleY * 10) / 10,
              ];
            }
            item.x = nextX;
            item.y = nextY;
            item.width = nextW;
            item.height = nextH;
          }
        }
      }
      renderCanvasItems();
      renderGroupOutlines();
      if (state.doc.edges?.length) renderWires();
    }
  });

  window.addEventListener('pointerup', endInteraction);

  window.addEventListener('pointercancel', endInteraction);
}
