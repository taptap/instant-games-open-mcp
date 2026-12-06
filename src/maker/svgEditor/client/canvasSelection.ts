import type {
  SvgArtboardNode,
  SvgAssemblyConfig,
  SvgCanvasDocument,
  SvgCanvasEdge,
  SvgCanvasGroup,
  SvgCanvasItem,
  SvgTextItem,
} from '../model.js';
import type { SvgAssetSpec } from '../controls.js';
import { getStudioViewportInsets } from './workbenchShell.js';
import {
  AUTO_DRAW_COLOR,
  camera,
  FRAME_COLORS,
  type HistorySnapshot,
  makeItemId,
  NOTE_COLORS,
  redoStack,
  selectedIds,
  STAMP_PRESETS,
  state,
  STROKE_COLORS,
  syncPrimarySelectedId,
  undoStack,
} from './editorState.js';
import {
  canvas,
  composePanel,
  deleteArtboardBtn,
  deliverPanel,
  deliverSvgBtn,
  editAssemblyBtn,
  guidesLayer,
  importPanel,
  lockArtboardBtn,
  makeSvgIcon,
  redoBtn,
  selectionBar,
  selectionBarDynamic,
  selectionBarSingle,
  shortcutsPanel,
  undoBtn,
  world,
} from './editorDom.js';
import { renderAll } from './editorView.js';
import { openReviewPopover } from './reviewWorkflow.js';
import { markLayoutEdited, queueSave } from './canvasPersistence.js';
import { showToast } from './api.js';
import { exitAssemblyEditMode, openComposePanel } from './assembly.js';
import { setInspectorOpen } from './inspector.js';
import { pluginHost } from './stage.js';
import { askConfirm, openSpecDocModal } from './dialogs.js';
import { duplicateSelected } from './clipboardActions.js';
import { appendArrowStyles } from './toolbar.js';
import { originX, originY } from './camera.js';
import { alignmentAnchors, closestAlignment, snapResize } from './resizeSnap.js';

interface CanvasBoxRef {
  id: string;
  kind: 'node' | 'item';
  x: number;
  y: number;
  width: number;
  height: number;
  node?: SvgArtboardNode;
  item?: SvgCanvasItem;
}

export function getAllBoxes(): CanvasBoxRef[] {
  if (!state.doc) return [];
  const boxes: CanvasBoxRef[] = [];
  for (const node of state.doc.nodes) {
    boxes.push({
      id: node.id,
      kind: 'node',
      x: node.x,
      y: node.y,
      width: node.width,
      height: node.height,
      node,
    });
  }
  for (const item of state.doc.items || []) {
    boxes.push({
      id: item.id,
      kind: 'item',
      x: item.x,
      y: item.y,
      width: item.width,
      height: item.height,
      item,
    });
  }
  return boxes;
}

export function getSelectedBoxes(): CanvasBoxRef[] {
  if (!state.doc || selectedIds.size === 0) return [];
  return getAllBoxes().filter((b) => selectedIds.has(b.id));
}

export function syncUndoButtons() {
  undoBtn.disabled = undoStack.length === 0;
  redoBtn.disabled = redoStack.length === 0;
}

export function isBoxLocked(box: CanvasBoxRef): boolean {
  return Boolean(box.node?.locked || box.item?.locked);
}

export function toggleLockSelected() {
  if (!state.doc || selectedIds.size === 0) return;
  const boxes = getSelectedBoxes();
  if (boxes.length === 0) return;
  const nextLocked = !boxes.every(isBoxLocked);
  pushUndoSnapshot();
  for (const b of boxes) {
    if (b.node) {
      b.node.locked = nextLocked;
    } else if (b.item) {
      b.item.locked = nextLocked;
    }
  }
  renderAll();
  queueSave();
  showToast(nextLocked ? '已锁定选中对象' : '已解锁选中对象');
}

export function computeUnifiedZOrder(doc: SvgCanvasDocument): string[] {
  const validNonFrame = new Set<string>([
    ...doc.nodes.map((node) => node.id),
    ...(doc.items || []).filter((item) => item.type !== 'frame').map((item) => item.id),
  ]);
  const ordered: string[] = [];
  const seen = new Set<string>();
  for (const id of doc.zOrder || []) {
    if (!validNonFrame.has(id) || seen.has(id)) continue;
    seen.add(id);
    ordered.push(id);
  }
  for (const node of doc.nodes) {
    if (!seen.has(node.id)) {
      seen.add(node.id);
      ordered.push(node.id);
    }
  }
  for (const item of doc.items || []) {
    if (item.type === 'frame' || seen.has(item.id)) continue;
    seen.add(item.id);
    ordered.push(item.id);
  }
  return ordered;
}

export function getVisualZIndex(
  doc: SvgCanvasDocument,
  id: string,
  itemType?: SvgCanvasItem['type']
): number {
  if (itemType === 'frame') {
    const frames = (doc.items || []).filter((item) => item.type === 'frame');
    const idx = frames.findIndex((item) => item.id === id);
    return 10 + Math.max(0, idx);
  }
  const order = computeUnifiedZOrder(doc);
  const rank = order.indexOf(id);
  return 1000 + Math.max(0, rank);
}

type SvgContentCommitter = (
  canvasId: string,
  nodeId: string,
  xml: string,
  spec: SvgAssetSpec | undefined,
  toastMsg: string
) => Promise<boolean>;
// Omit `= null` initializers so esbuild circular module hoisting can never
// clobber top-level register*UndoCommitter() calls made from layers.ts / assembly.ts.
let svgContentCommitter: SvgContentCommitter | undefined;

export function registerSvgUndoCommitter(committer: SvgContentCommitter) {
  svgContentCommitter = committer;
}

type AssemblyCommitter = (
  canvasId: string,
  nodeId: string,
  assembly: SvgAssemblyConfig,
  toastMsg: string
) => Promise<boolean>;
let assemblyCommitter: AssemblyCommitter | undefined;

export function registerAssemblyUndoCommitter(committer: AssemblyCommitter) {
  assemblyCommitter = committer;
}

type SpecCommitter = (
  canvasId: string,
  nodeId: string,
  spec: SvgAssetSpec | undefined,
  toastMsg: string
) => Promise<boolean>;
let specCommitter: SpecCommitter | undefined;

export function registerSpecUndoCommitter(committer: SpecCommitter) {
  specCommitter = committer;
}

function insertHistoryInOrder(entry: HistorySnapshot) {
  const seq = entry.seq ?? ++state.historySeq;
  entry.seq = seq;
  let idx = undoStack.length;
  while (idx > 0 && (undoStack[idx - 1].seq ?? 0) > seq) {
    idx -= 1;
  }
  undoStack.splice(idx, 0, entry);
  if (undoStack.length > 50) undoStack.shift();
  redoStack.length = 0;
  syncUndoButtons();
}

function captureLayoutSnapshot(
  doc: SvgCanvasDocument
): Extract<HistorySnapshot, { kind: 'layout' }> {
  return {
    kind: 'layout',
    canvasId: doc.id,
    seq: ++state.historySeq,
    nodes: JSON.parse(JSON.stringify(doc.nodes)) as SvgArtboardNode[],
    items: JSON.parse(JSON.stringify(doc.items || [])) as SvgCanvasItem[],
    groups: JSON.parse(JSON.stringify(doc.groups || [])) as SvgCanvasGroup[],
    edges: JSON.parse(JSON.stringify(doc.edges || [])) as SvgCanvasEdge[],
    zOrder: computeUnifiedZOrder(doc),
    guides: structuredClone(doc.guides ?? []),
  };
}

export function pushUndoSnapshot() {
  if (!state.doc) return;
  markLayoutEdited();
  insertHistoryInOrder(captureLayoutSnapshot(state.doc));
}

export function pushSvgContentUndo(
  canvasId: string,
  nodeId: string,
  beforeXml: string,
  afterXml: string,
  beforeSpec?: SvgAssetSpec,
  afterSpec?: SvgAssetSpec,
  initSeq?: number
) {
  if (!state.doc || state.doc.id !== canvasId) return;
  if (
    beforeXml === afterXml &&
    JSON.stringify(beforeSpec ?? null) === JSON.stringify(afterSpec ?? null)
  ) {
    return;
  }
  insertHistoryInOrder({
    kind: 'svg-content',
    canvasId,
    seq: initSeq ?? ++state.historySeq,
    nodeId,
    beforeXml,
    afterXml,
    ...(beforeSpec ? { beforeSpec: structuredClone(beforeSpec) } : {}),
    ...(afterSpec ? { afterSpec: structuredClone(afterSpec) } : {}),
  });
}

export function pushAssemblyUndo(
  canvasId: string,
  nodeId: string,
  beforeAssembly: SvgAssemblyConfig,
  afterAssembly: SvgAssemblyConfig,
  initSeq?: number
) {
  if (!state.doc || state.doc.id !== canvasId) return;
  if (JSON.stringify(beforeAssembly) === JSON.stringify(afterAssembly)) return;
  insertHistoryInOrder({
    kind: 'assembly',
    canvasId,
    seq: initSeq ?? ++state.historySeq,
    nodeId,
    beforeAssembly: structuredClone(beforeAssembly),
    afterAssembly: structuredClone(afterAssembly),
  });
}

export function pushSpecUndo(
  canvasId: string,
  nodeId: string,
  beforeSpec?: SvgAssetSpec,
  afterSpec?: SvgAssetSpec,
  initSeq?: number
) {
  if (!state.doc || state.doc.id !== canvasId) return;
  if (JSON.stringify(beforeSpec ?? null) === JSON.stringify(afterSpec ?? null)) return;
  insertHistoryInOrder({
    kind: 'artboard-spec',
    canvasId,
    seq: initSeq ?? ++state.historySeq,
    nodeId,
    ...(beforeSpec ? { beforeSpec: structuredClone(beforeSpec) } : {}),
    ...(afterSpec ? { afterSpec: structuredClone(afterSpec) } : {}),
  });
}

function applyLayoutSnapshotLocally(snap: Extract<HistorySnapshot, { kind: 'layout' }>) {
  if (!state.doc || state.doc.id !== snap.canvasId) return;
  markLayoutEdited();
  const liveById = new Map(state.doc.nodes.map((node) => [node.id, node]));
  const restoredNodes = (JSON.parse(JSON.stringify(snap.nodes)) as SvgArtboardNode[]).map(
    (snapNode) => {
      const live = liveById.get(snapNode.id);
      if (!live) {
        return {
          ...snapNode,
          locked: Boolean(snapNode.locked),
        };
      }
      // Keep newer server-authoritative SVG content, controls spec, QA, and assembly metadata intact;
      // layout undo/redo must only revert layout fields on surviving artboards.
      const merged: SvgArtboardNode = {
        ...live,
        title: snapNode.title,
        x: snapNode.x,
        y: snapNode.y,
        width: snapNode.width,
        height: snapNode.height,
        locked: Boolean(snapNode.locked),
      };
      if (snapNode.groupId !== undefined) {
        merged.groupId = snapNode.groupId;
      } else {
        delete merged.groupId;
      }
      return merged;
    }
  );
  const restoredItems = (JSON.parse(JSON.stringify(snap.items)) as SvgCanvasItem[]).map((item) => ({
    ...item,
    locked: Boolean(item.locked),
  }));
  state.doc = {
    ...state.doc,
    nodes: restoredNodes,
    items: restoredItems,
    groups: JSON.parse(JSON.stringify(snap.groups || [])) as SvgCanvasGroup[],
    edges: JSON.parse(JSON.stringify(snap.edges || [])) as SvgCanvasEdge[],
    zOrder: snap.zOrder ? [...snap.zOrder] : [],
    guides: structuredClone(snap.guides ?? []),
  };
  const valid = new Set<string>([
    ...state.doc.nodes.map((n) => n.id),
    ...(state.doc.items || []).map((i) => i.id),
  ]);
  for (const id of Array.from(selectedIds)) {
    if (!valid.has(id)) selectedIds.delete(id);
  }
  syncPrimarySelectedId();
  renderAll();
}

function runHistoryStep(direction: 'undo' | 'redo') {
  const sourceStack = direction === 'undo' ? undoStack : redoStack;
  const targetStack = direction === 'undo' ? redoStack : undoStack;
  if (!state.doc || state.undoInFlight || sourceStack.length === 0) return;
  const activeCanvasId = state.doc.id;
  const entry = sourceStack.pop()!;
  if (entry.canvasId !== activeCanvasId) {
    syncUndoButtons();
    return;
  }
  if (entry.kind === 'svg-content') {
    if (!svgContentCommitter) {
      sourceStack.push(entry);
      return;
    }
    state.undoInFlight = true;
    syncUndoButtons();
    const xml = direction === 'undo' ? entry.beforeXml : entry.afterXml;
    const spec = direction === 'undo' ? entry.beforeSpec : entry.afterSpec;
    const msg = direction === 'undo' ? '已撤销图层修改' : '已重做图层修改';
    void svgContentCommitter(entry.canvasId, entry.nodeId, xml, spec, msg)
      .then((ok) => {
        if (state.doc?.id !== activeCanvasId) return;
        if (ok) targetStack.push(entry);
        else sourceStack.push(entry);
      })
      .finally(() => {
        state.undoInFlight = false;
        syncUndoButtons();
      });
    return;
  }
  if (entry.kind === 'assembly') {
    if (!assemblyCommitter) {
      sourceStack.push(entry);
      return;
    }
    state.undoInFlight = true;
    syncUndoButtons();
    const targetAssembly = direction === 'undo' ? entry.beforeAssembly : entry.afterAssembly;
    const msg = direction === 'undo' ? '已撤销组合修改' : '已重做组合修改';
    void assemblyCommitter(entry.canvasId, entry.nodeId, targetAssembly, msg)
      .then((ok) => {
        if (state.doc?.id !== activeCanvasId) return;
        if (ok) targetStack.push(entry);
        else sourceStack.push(entry);
      })
      .finally(() => {
        state.undoInFlight = false;
        syncUndoButtons();
      });
    return;
  }
  if (entry.kind === 'artboard-spec') {
    if (!specCommitter) {
      sourceStack.push(entry);
      return;
    }
    state.undoInFlight = true;
    syncUndoButtons();
    const targetSpec = direction === 'undo' ? entry.beforeSpec : entry.afterSpec;
    const msg = direction === 'undo' ? '已撤销轨道修改' : '已重做轨道修改';
    void specCommitter(entry.canvasId, entry.nodeId, targetSpec, msg)
      .then((ok) => {
        if (state.doc?.id !== activeCanvasId) return;
        if (ok) targetStack.push(entry);
        else sourceStack.push(entry);
      })
      .finally(() => {
        state.undoInFlight = false;
        syncUndoButtons();
      });
    return;
  }
  const previousSnapshot = captureLayoutSnapshot(state.doc);
  const previousDoc = structuredClone(state.doc);
  const prevLayoutDirty = state.layoutDirty;
  const prevDirtyFlag = state.hasDirtyLocalEdits;
  const prevSelected = new Set(selectedIds);
  const prevPrimaryId = state.selectedId;
  state.undoInFlight = true;
  syncUndoButtons();
  applyLayoutSnapshotLocally(entry);
  const undoGen = state.layoutEditGen;
  void queueSave()
    .then((ok) => {
      if (state.doc?.id !== activeCanvasId) return;
      if (ok) {
        targetStack.push(previousSnapshot);
        showToast(direction === 'undo' ? '已撤销' : '已重做');
      } else {
        sourceStack.push(entry);
        // Only restore previousDoc if user did NOT perform newer local edits while the undo PUT was in flight!
        if (state.layoutEditGen === undoGen) {
          state.doc = previousDoc;
          state.layoutDirty = prevLayoutDirty;
          state.hasDirtyLocalEdits = prevDirtyFlag;
          selectedIds.clear();
          for (const id of prevSelected) selectedIds.add(id);
          state.selectedId = prevPrimaryId;
          renderAll();
        }
      }
    })
    .finally(() => {
      state.undoInFlight = false;
      syncUndoButtons();
    });
}

export function undo() {
  runHistoryStep('undo');
}

export function redo() {
  runHistoryStep('redo');
}

export function clearGuides() {
  guidesLayer.replaceChildren();
}

function drawGuide(x1: number, y1: number, x2: number, y2: number) {
  const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
  line.setAttribute('class', 'guide-line');
  line.setAttribute('x1', String(x1));
  line.setAttribute('y1', String(y1));
  line.setAttribute('x2', String(x2));
  line.setAttribute('y2', String(y2));
  guidesLayer.append(line);
}

export function snapResizeAndDrawGuides(
  options: Omit<Parameters<typeof snapResize>[0], 'threshold'>,
  resizingIds: ReadonlySet<string>
) {
  clearGuides();
  const rect = snapResize(
    { ...options, threshold: 6 / camera.scale },
    getAllBoxes().filter((box) => !resizingIds.has(box.id)),
    state.doc?.guides
  );
  const pad = 20 / camera.scale;
  const vertical = rect.guides.x;
  if (vertical) {
    const { position, target } = vertical;
    drawGuide(
      position,
      Math.min(rect.y, target?.y ?? rect.y) - pad,
      position,
      Math.max(rect.y + rect.height, target ? target.y + target.height : rect.y) + pad
    );
  }
  const horizontal = rect.guides.y;
  if (horizontal) {
    const { position, target } = horizontal;
    drawGuide(
      Math.min(rect.x, target?.x ?? rect.x) - pad,
      position,
      Math.max(rect.x + rect.width, target ? target.x + target.width : rect.x) + pad,
      position
    );
  }
  return rect;
}

export function dragLockedAxis(dx: number, dy: number, constrain: boolean): 'x' | 'y' | undefined {
  return constrain ? (Math.abs(dx) >= Math.abs(dy) ? 'y' : 'x') : undefined;
}

export function computeSnapAndDrawGuides(
  movingIds: ReadonlySet<string>,
  rawMinX: number,
  rawMinY: number,
  rawMaxX: number,
  rawMaxY: number,
  bypass: boolean,
  lockedAxis?: 'x' | 'y'
): { snapDx: number; snapDy: number } {
  clearGuides();
  if (bypass || !state.doc) return { snapDx: 0, snapDy: 0 };
  const threshold = 6 / camera.scale;
  const others = getAllBoxes().filter((b) => !movingIds.has(b.id));

  const dragXs = alignmentAnchors(rawMinX, rawMaxX - rawMinX);
  const dragYs = alignmentAnchors(rawMinY, rawMaxY - rawMinY);

  let bestDx = 0;
  let bestDistX = threshold + 0.001;
  let guideX: { x: number; y1: number; y2: number } | null = null;

  let bestDy = 0;
  let bestDistY = threshold + 0.001;
  let guideY: { y: number; x1: number; x2: number } | null = null;
  const rulerGuides = state.doc.guides ?? [];
  const pad = 20 / camera.scale;
  const xSnap = closestAlignment(
    dragXs,
    rulerGuides.filter((guide) => guide.axis === 'x').map((guide) => guide.position),
    threshold
  );
  if (xSnap) {
    bestDx = xSnap.delta;
    bestDistX = Math.abs(bestDx);
    guideX = { x: xSnap.position, y1: rawMinY - pad, y2: rawMaxY + pad };
  }
  const ySnap = closestAlignment(
    dragYs,
    rulerGuides.filter((guide) => guide.axis === 'y').map((guide) => guide.position),
    threshold
  );
  if (ySnap) {
    bestDy = ySnap.delta;
    bestDistY = Math.abs(bestDy);
    guideY = { y: ySnap.position, x1: rawMinX - pad, x2: rawMaxX + pad };
  }

  for (const o of others) {
    const oXs = alignmentAnchors(o.x, o.width);
    const oYs = alignmentAnchors(o.y, o.height);
    for (const dxVal of dragXs) {
      for (const ox of oXs) {
        const d = Math.abs(ox - dxVal);
        if (d < bestDistX) {
          bestDistX = d;
          bestDx = ox - dxVal;
          guideX = {
            x: ox,
            y1: Math.min(rawMinY, o.y) - 20 / camera.scale,
            y2: Math.max(rawMaxY, o.y + o.height) + 20 / camera.scale,
          };
        }
      }
    }
    for (const dyVal of dragYs) {
      for (const oy of oYs) {
        const d = Math.abs(oy - dyVal);
        if (d < bestDistY) {
          bestDistY = d;
          bestDy = oy - dyVal;
          guideY = {
            y: oy,
            x1: Math.min(rawMinX, o.x) - 20 / camera.scale,
            x2: Math.max(rawMaxX, o.x + o.width) + 20 / camera.scale,
          };
        }
      }
    }
  }

  if (guideX && lockedAxis !== 'x') {
    drawGuide(guideX.x, guideX.y1 + bestDy, guideX.x, guideX.y2 + bestDy);
  }
  if (guideY && lockedAxis !== 'y') {
    drawGuide(guideY.x1 + bestDx, guideY.y, guideY.x2 + bestDx, guideY.y);
  }
  return { snapDx: lockedAxis === 'x' ? 0 : bestDx, snapDy: lockedAxis === 'y' ? 0 : bestDy };
}

export function applyBoxCoords(box: CanvasBoxRef, x: number, y: number) {
  if (isBoxLocked(box)) return;
  markLayoutEdited();
  const rx = Math.round(x);
  const ry = Math.round(y);
  if (box.node) {
    box.node.x = rx;
    box.node.y = ry;
  } else if (box.item) {
    box.item.x = rx;
    box.item.y = ry;
  }
}

function alignSelected(mode: 'left' | 'centerX' | 'right' | 'top' | 'centerY' | 'bottom') {
  const boxes = getSelectedBoxes();
  const movable = boxes.filter((b) => !isBoxLocked(b));
  if (boxes.length < 2 || movable.length === 0) {
    if (boxes.length >= 2) showToast('所选对象均已锁定，无法对齐');
    return;
  }
  pushUndoSnapshot();
  const minX = Math.min(...boxes.map((b) => b.x));
  const maxX = Math.max(...boxes.map((b) => b.x + b.width));
  const minY = Math.min(...boxes.map((b) => b.y));
  const maxY = Math.max(...boxes.map((b) => b.y + b.height));
  const midX = (minX + maxX) / 2;
  const midY = (minY + maxY) / 2;
  for (const b of movable) {
    if (mode === 'left') applyBoxCoords(b, minX, b.y);
    else if (mode === 'centerX') applyBoxCoords(b, midX - b.width / 2, b.y);
    else if (mode === 'right') applyBoxCoords(b, maxX - b.width, b.y);
    else if (mode === 'top') applyBoxCoords(b, b.x, minY);
    else if (mode === 'centerY') applyBoxCoords(b, b.x, midY - b.height / 2);
    else if (mode === 'bottom') applyBoxCoords(b, b.x, maxY - b.height);
  }
  renderAll();
  queueSave();
}

function distributeSelected(axis: 'horizontal' | 'vertical') {
  const boxes = getSelectedBoxes().filter((b) => !isBoxLocked(b));
  if (boxes.length < 3) {
    if (getSelectedBoxes().length >= 3) showToast('需要至少 3 个未锁定对象才能等距分布');
    return;
  }
  pushUndoSnapshot();
  if (axis === 'horizontal') {
    const sorted = boxes.slice().sort((a, b) => a.x - b.x);
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const totalW = sorted.reduce((sum, b) => sum + b.width, 0);
    const span = last.x + last.width - first.x;
    const gap = (span - totalW) / (sorted.length - 1);
    let cursor = first.x;
    for (const b of sorted) {
      applyBoxCoords(b, cursor, b.y);
      cursor += b.width + gap;
    }
  } else {
    const sorted = boxes.slice().sort((a, b) => a.y - b.y);
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const totalH = sorted.reduce((sum, b) => sum + b.height, 0);
    const span = last.y + last.height - first.y;
    const gap = (span - totalH) / (sorted.length - 1);
    let cursor = first.y;
    for (const b of sorted) {
      applyBoxCoords(b, b.x, cursor);
      cursor += b.height + gap;
    }
  }
  renderAll();
  queueSave();
}

function tidySelectedGrid() {
  const boxes = getSelectedBoxes().filter((b) => !isBoxLocked(b));
  if (boxes.length < 2) {
    if (getSelectedBoxes().length >= 2) showToast('需要至少 2 个未锁定对象才能网格整理');
    return;
  }
  pushUndoSnapshot();
  const sorted = boxes.slice().sort((a, b) => a.y - b.y || a.x - b.x);
  const cols = Math.ceil(Math.sqrt(sorted.length));
  const startX = Math.min(...sorted.map((b) => b.x));
  const startY = Math.min(...sorted.map((b) => b.y));
  const gap = 36;
  let rowY = startY;
  for (let r = 0; r < sorted.length; r += cols) {
    const row = sorted.slice(r, r + cols);
    let cursorX = startX;
    let maxH = 0;
    for (const b of row) {
      applyBoxCoords(b, cursorX, rowY);
      cursorX += b.width + gap;
      maxH = Math.max(maxH, b.height);
    }
    rowY += maxH + gap;
  }
  renderAll();
  queueSave();
  showToast('已按网格整齐排列');
}

export function getBoxGroupId(box: CanvasBoxRef): string | undefined {
  return box.node ? box.node.groupId : box.item?.groupId;
}

export function getGroupMemberIds(groupId: string): string[] {
  if (!state.doc) return [];
  const ids: string[] = [];
  for (const n of state.doc.nodes) {
    if (n.groupId === groupId) ids.push(n.id);
  }
  for (const i of state.doc.items || []) {
    if (i.groupId === groupId) ids.push(i.id);
  }
  return ids;
}

function pruneEmptyCanvasGroups() {
  if (!state.doc || !state.doc.groups || state.doc.groups.length === 0) return;
  const used = new Set<string>();
  for (const n of state.doc.nodes) if (n.groupId) used.add(n.groupId);
  for (const i of state.doc.items || []) if (i.groupId) used.add(i.groupId);
  state.doc.groups = state.doc.groups.filter((g) => used.has(g.id));
}

export function groupSelected() {
  if (!state.doc) return;
  const boxes = getSelectedBoxes();
  if (boxes.length < 2) {
    showToast('请至少框选或 Shift 多选 2 个对象再打组');
    return;
  }
  const unlocked = boxes.filter((b) => !isBoxLocked(b));
  const lockedCount = boxes.length - unlocked.length;
  if (unlocked.length < 2) {
    showToast('所选对象包含已锁定项，至少需要 2 个未锁定对象才能打组');
    return;
  }
  pushUndoSnapshot();
  if (!Array.isArray(state.doc.groups)) state.doc.groups = [];
  const groupId = makeItemId('grp');
  const name = `分组 ${state.doc.groups.length + 1}`;
  state.doc.groups.push({ id: groupId, name });
  for (const b of unlocked) {
    if (b.node) b.node.groupId = groupId;
    else if (b.item) b.item.groupId = groupId;
  }
  pruneEmptyCanvasGroups();
  renderAll();
  queueSave();
  showToast(
    lockedCount > 0
      ? `已打组：${name}（${unlocked.length} 项，跳过 ${lockedCount} 个已锁定对象）`
      : `已打组：${name}（${unlocked.length} 项）`
  );
}

export function ungroupSelected() {
  if (!state.doc) return;
  const boxes = getSelectedBoxes();
  const candidateGids = new Set<string>();
  for (const b of boxes) {
    const gid = getBoxGroupId(b);
    if (gid) candidateGids.add(gid);
  }
  if (candidateGids.size === 0) return;
  const lockedGids = new Set<string>();
  for (const n of state.doc.nodes) {
    if (n.groupId && candidateGids.has(n.groupId) && n.locked) lockedGids.add(n.groupId);
  }
  for (const i of state.doc.items || []) {
    if (i.groupId && candidateGids.has(i.groupId) && i.locked) lockedGids.add(i.groupId);
  }
  const gids = new Set(Array.from(candidateGids).filter((gid) => !lockedGids.has(gid)));
  if (gids.size === 0) {
    showToast('分组内包含已锁定对象，请先解锁后再取消打组');
    return;
  }
  pushUndoSnapshot();
  for (const n of state.doc.nodes) {
    if (n.groupId && gids.has(n.groupId)) delete n.groupId;
  }
  for (const i of state.doc.items || []) {
    if (i.groupId && gids.has(i.groupId)) delete i.groupId;
  }
  state.doc.groups = (state.doc.groups || []).filter((g) => !gids.has(g.id));
  renderAll();
  queueSave();
  showToast(lockedGids.size > 0 ? '已取消未锁定分组（跳过含锁定对象的分组）' : '已取消打组');
}

export function renderGroupOutlines() {
  for (const old of Array.from(world.querySelectorAll('.group-outline-box, .multi-select-box'))) {
    old.remove();
  }
  if (!state.doc || state.editingAssemblyId) return;

  if (state.doc.groups && state.doc.groups.length > 0) {
    const activeGroupIds = new Set<string>();
    for (const b of getSelectedBoxes()) {
      const gid = getBoxGroupId(b);
      if (gid) activeGroupIds.add(gid);
    }
    for (const gid of activeGroupIds) {
      const grp = state.doc.groups.find((g) => g.id === gid);
      if (!grp) continue;
      const members = getAllBoxes().filter((b) => getBoxGroupId(b) === gid);
      if (members.length < 2) continue;
      const pad = 10;
      const minX = Math.min(...members.map((m) => m.x)) - pad;
      const minY = Math.min(...members.map((m) => m.y)) - pad;
      const maxX = Math.max(...members.map((m) => m.x + m.width)) + pad;
      const maxY = Math.max(...members.map((m) => m.y + m.height)) + pad;
      const box = document.createElement('div');
      box.className = 'group-outline-box';
      box.style.left = minX + 'px';
      box.style.top = minY + 'px';
      box.style.width = maxX - minX + 'px';
      box.style.height = maxY - minY + 'px';
      const tag = document.createElement('span');
      tag.className = 'group-outline-tag';
      tag.textContent = `${grp.name} · ${members.length} 项`;
      tag.title = tag.textContent;
      box.append(tag);
      world.append(box);
    }
  }

  const selected = getSelectedBoxes();
  const resizable = selected.filter((b) => !isBoxLocked(b));
  if (selected.length >= 2 && resizable.length >= 1) {
    const minX = Math.min(...resizable.map((b) => b.x));
    const minY = Math.min(...resizable.map((b) => b.y));
    const maxX = Math.max(...resizable.map((b) => b.x + b.width));
    const maxY = Math.max(...resizable.map((b) => b.y + b.height));
    const multiBox = document.createElement('div');
    multiBox.className = 'multi-select-box';
    multiBox.style.left = minX + 'px';
    multiBox.style.top = minY + 'px';
    multiBox.style.width = Math.max(16, maxX - minX) + 'px';
    multiBox.style.height = Math.max(16, maxY - minY) + 'px';
    for (const corner of ['nw', 'ne', 'sw', 'se']) {
      const handle = document.createElement('div');
      handle.className = 'multi-resize-handle';
      handle.dataset.corner = corner;
      multiBox.append(handle);
    }
    world.append(multiBox);
  }
}

export function reorderSelectedZ(direction: 'front' | 'back') {
  if (!state.doc || selectedIds.size === 0) return;
  pushUndoSnapshot();
  const selNodes = state.doc.nodes.filter((n) => selectedIds.has(n.id));
  const restNodes = state.doc.nodes.filter((n) => !selectedIds.has(n.id));
  state.doc.nodes =
    direction === 'front' ? [...restNodes, ...selNodes] : [...selNodes, ...restNodes];
  if (Array.isArray(state.doc.items) && state.doc.items.length > 0) {
    const selItems = state.doc.items.filter((i) => selectedIds.has(i.id));
    const restItems = state.doc.items.filter((i) => !selectedIds.has(i.id));
    state.doc.items =
      direction === 'front' ? [...restItems, ...selItems] : [...selItems, ...restItems];
  }
  const unified = computeUnifiedZOrder(state.doc);
  const selUnified = unified.filter((id) => selectedIds.has(id));
  const restUnified = unified.filter((id) => !selectedIds.has(id));
  state.doc.zOrder =
    direction === 'front' ? [...restUnified, ...selUnified] : [...selUnified, ...restUnified];
  renderAll();
  queueSave();
  showToast(direction === 'front' ? '已置于顶层' : '已置于底层');
}

export async function deleteSelected() {
  if (!state.doc || selectedIds.size === 0) return;
  const canvasId = state.doc.id;
  const requestedIds = new Set(selectedIds);
  const stages = getSelectedBoxes().filter(
    (box) => box.item?.type === 'sandbox' && !isBoxLocked(box)
  );
  if (stages.length) {
    const confirmed = await askConfirm({
      title: '删除验收台',
      message:
        (stages.length === 1 && stages[0].item?.type === 'sandbox'
          ? `确定删除「${stages[0].item.spec.title || '项目验收台'}」？`
          : `确定删除选中的 ${stages.length} 个验收台？`) +
        ' 当前会话可撤销，重新打开编辑器后无法找回。',
      confirmLabel: '确认删除',
      danger: true,
    });
    canvas.focus({ preventScroll: true });
    if (!confirmed || state.doc?.id !== canvasId) return;
  }
  const boxes = getAllBoxes().filter(
    (box) =>
      requestedIds.has(box.id) &&
      (!stages.length ||
        box.item?.type !== 'sandbox' ||
        stages.some((stage) => stage.id === box.id))
  );
  const lockedCount = boxes.filter(isBoxLocked).length;
  const unlockedIds = new Set(boxes.filter((b) => !isBoxLocked(b)).map((b) => b.id));
  if (unlockedIds.size === 0) {
    showToast('对象已锁定，按 Shift+L 解锁后可删除');
    return;
  }
  const survivingNodes = state.doc.nodes.filter((n) => !unlockedIds.has(n.id));
  const inUseIds = new Set<string>();
  for (const dep of survivingNodes) {
    for (const part of dep.assembly?.parts ?? []) {
      if (unlockedIds.has(part.sourceNodeId)) {
        inUseIds.add(part.sourceNodeId);
      }
    }
  }
  const deletableIds = new Set(Array.from(unlockedIds).filter((id) => !inUseIds.has(id)));
  if (deletableIds.size === 0) {
    showToast('该画板正被组合画板引用，请先从组合中移除后再删除', 'error');
    return;
  }
  const count = deletableIds.size;
  pushUndoSnapshot();
  state.doc = {
    ...state.doc,
    nodes: state.doc.nodes.filter((n) => !deletableIds.has(n.id)),
    items: (state.doc.items || []).filter((i) => !deletableIds.has(i.id)),
    edges: (state.doc.edges || []).filter(
      (e) => !deletableIds.has(e.fromId) && !deletableIds.has(e.toId)
    ),
  };
  pruneEmptyCanvasGroups();
  for (const id of deletableIds) selectedIds.delete(id);
  syncPrimarySelectedId();
  deliverPanel.hidden = true;
  renderAll();
  queueSave();
  if (inUseIds.size > 0) {
    showToast(`已删除 ${count} 个对象（跳过 ${inUseIds.size} 个被组合引用的源画板）`);
  } else if (lockedCount > 0) {
    showToast(`已删除 ${count} 个对象（跳过 ${lockedCount} 个已锁定对象）`);
  } else {
    showToast(count > 1 ? `已删除 ${count} 个对象` : '已删除');
  }
}

let singleItemToolbarKey: string | undefined;

function changeSelectedItem<Type extends SvgCanvasItem['type']>(
  canvasId: string,
  itemId: string,
  type: Type,
  patch: (
    item: Extract<SvgCanvasItem, { type: Type }>
  ) => Partial<Extract<SvgCanvasItem, { type: Type }>>
) {
  const doc = state.doc;
  if (!doc || doc.id !== canvasId || selectedIds.size !== 1 || !selectedIds.has(itemId)) return;
  const item = doc.items?.find(
    (candidate): candidate is Extract<SvgCanvasItem, { type: Type }> =>
      candidate.id === itemId && candidate.type === type
  );
  if (!item || item.locked) return;
  const updates = patch(item);
  if (!Object.entries(updates).some(([key, value]) => item[key as keyof typeof item] !== value))
    return;
  pushUndoSnapshot();
  Object.assign(item, updates);
  renderAll();
  queueSave();
}

function adjustTextSize(item: SvgTextItem, amount: number): Partial<SvgTextItem> {
  const previousSize = item.fontSize || 18;
  const fontSize = Math.min(72, Math.max(12, previousSize + amount));
  if (fontSize === previousSize) return {};
  const display = world.querySelector<HTMLElement>(
    `.canvas-item[data-item-id="${CSS.escape(item.id)}"] .item-text-display`
  );
  const contentHeight = (size: number) => {
    if (!display) return Math.ceil(item.text.split('\n').length * size * 1.38) + 8;
    const { height, fontSize } = display.style;
    display.style.height = 'auto';
    display.style.fontSize = size + 'px';
    const measured = display.scrollHeight + 8;
    display.style.height = height;
    display.style.fontSize = fontSize;
    return measured;
  };
  const nextHeight = contentHeight(fontSize);
  const extraRoom = Math.max(0, item.height - contentHeight(previousSize));
  return { fontSize, height: Math.min(4096, nextHeight + extraRoom) };
}

function renderSelectionBar() {
  const boxes = getSelectedBoxes();
  const selectedItem =
    boxes.length === 1 && state.editingAssemblyId === null ? boxes[0].item : undefined;
  const key = selectedItem
    ? JSON.stringify([
        state.doc?.id,
        selectedItem.id,
        selectedItem.type,
        selectedItem.locked,
        selectedItem.color,
        selectedItem.type === 'image' && selectedItem.opacity,
        selectedItem.type === 'arrow' && selectedItem.style,
      ])
    : undefined;
  if (key !== undefined && key === singleItemToolbarKey) return;
  singleItemToolbarKey = key;
  selectionBarDynamic.replaceChildren();
  if (boxes.length === 0) return;

  // Keep contextual selection bar alive even while editing assembly parts!
  if (state.editingAssemblyId !== null) {
    selectionBarSingle.hidden = true;
    selectionBarDynamic.hidden = false;
    const doneBtn = document.createElement('button');
    doneBtn.type = 'button';
    doneBtn.className = 'qb-btn primary';
    doneBtn.textContent = '✓ 完成调整';
    doneBtn.addEventListener('click', () => exitAssemblyEditMode());
    const detailBtn = document.createElement('button');
    detailBtn.type = 'button';
    detailBtn.className = 'qb-btn';
    detailBtn.textContent = '详细面板';
    detailBtn.addEventListener('click', () => {
      state.inspectorManuallyClosed = false;
      setInspectorOpen(true, 'qa');
    });
    selectionBarDynamic.append(doneBtn, detailBtn);
    return;
  }

  // Single SVG artboard -> keep crisp built-in single SVG bar
  if (boxes.length === 1 && boxes[0].kind === 'node') {
    const node = boxes[0].node!;
    const isLocked = Boolean(node.locked);
    selectionBarSingle.hidden = false;
    selectionBarDynamic.hidden = true;
    editAssemblyBtn.hidden = !node.assembly || isLocked;
    deliverSvgBtn.hidden = state.editorInfo.mode !== 'project';
    lockArtboardBtn.setAttribute('aria-pressed', String(isLocked));
    const lockLabel = isLocked ? '解锁画板' : '锁定画板';
    if (lockArtboardBtn.dataset.tooltip !== lockLabel) {
      lockArtboardBtn.dataset.tooltip = lockLabel;
      lockArtboardBtn.setAttribute('aria-label', lockLabel);
      lockArtboardBtn.replaceChildren(makeSvgIcon(isLocked ? 'unlock' : 'lock'));
    }
    deleteArtboardBtn.disabled = isLocked;
    return;
  }

  selectionBarSingle.hidden = true;
  selectionBarDynamic.hidden = false;

  const addBtn = (
    label: string,
    title: string,
    onClick: () => void,
    primary = false,
    disabled = false
  ) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = primary ? 'qb-btn primary' : 'qb-btn';
    btn.textContent = label;
    btn.dataset.tooltip = title;
    btn.disabled = disabled;
    btn.addEventListener('click', onClick);
    selectionBarDynamic.append(btn);
  };
  const addSep = () => {
    const s = document.createElement('span');
    s.className = 'separator';
    s.setAttribute('aria-hidden', 'true');
    selectionBarDynamic.append(s);
  };
  const addIconBtn = (
    icon: Parameters<typeof makeSvgIcon>[0],
    label: string,
    onClick: () => void,
    key?: string
  ) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'qb-btn icon-only';
    btn.dataset.tooltip = label;
    if (key) btn.dataset.tooltipKey = key;
    btn.setAttribute('aria-label', label);
    btn.append(makeSvgIcon(icon));
    btn.addEventListener('click', onClick);
    selectionBarDynamic.append(btn);
    return btn;
  };
  const addSelectionActions = (locked: boolean, copyLabel = '复制', deleteLabel = '删除') => {
    addSep();
    const lock = addIconBtn(
      locked ? 'unlock' : 'lock',
      locked ? '解锁' : '锁定',
      toggleLockSelected,
      '⇧L'
    );
    lock.setAttribute('aria-pressed', String(locked));
    addIconBtn('copy', copyLabel, duplicateSelected, '⌘D');
    addIconBtn('trash', deleteLabel, () => deleteSelected(), 'Del').disabled = locked;
  };

  if (boxes.length === 1 && boxes[0].item) {
    const item = boxes[0].item;
    const { id, type } = item;
    const canvasId = state.doc!.id;
    if (item.type === 'sandbox') {
      addBtn('打开验收台', '弹出项目 iframe 验收窗', () => pluginHost.openModal(id), true);
      addBtn(
        'AI 接入指引',
        '查看 iframe 接入协议',
        () => void openSpecDocModal('iframe-plugin-sdk')
      );
      addSelectionActions(Boolean(item.locked), '复制验收台卡片');
      return;
    }
    if (item.type === 'image') {
      for (const op of [1, 0.7, 0.4, 0.2]) {
        addBtn(
          `${Math.round(op * 100)}%`,
          `参考图不透明度 ${Math.round(op * 100)}%`,
          () =>
            changeSelectedItem(canvasId, id, 'image', () => ({
              opacity: op === 1 ? undefined : op,
            })),
          (item.opacity ?? 1) === op,
          item.locked
        );
      }
      addSelectionActions(Boolean(item.locked));
      return;
    }
    const palette =
      item.type === 'note'
        ? NOTE_COLORS
        : item.type === 'frame'
          ? FRAME_COLORS
          : item.type === 'stamp'
            ? STROKE_COLORS.slice(1)
            : STROKE_COLORS;
    for (const hex of palette) {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'swatch-dot';
      dot.style.background = hex ?? AUTO_DRAW_COLOR;
      dot.title = hex ?? '自动（跟随主题）';
      dot.setAttribute('aria-label', dot.title);
      const currentColor =
        item.color ?? (item.type === 'note' || item.type === 'frame' ? palette[0] : undefined);
      dot.setAttribute('aria-pressed', String(currentColor === hex));
      dot.disabled = Boolean(item.locked);
      dot.addEventListener('click', () =>
        changeSelectedItem(canvasId, id, type, () => ({ color: hex }))
      );
      selectionBarDynamic.append(dot);
    }
    if (item.type === 'text') {
      addSep();
      addBtn(
        'A-',
        '缩小字号',
        () => changeSelectedItem(canvasId, id, 'text', (current) => adjustTextSize(current, -4)),
        false,
        item.locked
      );
      addBtn(
        'A+',
        '增大字号',
        () => changeSelectedItem(canvasId, id, 'text', (current) => adjustTextSize(current, 4)),
        false,
        item.locked
      );
    } else if (item.type === 'stamp') {
      addSep();
      const revStatus = item.review?.status;
      addBtn(
        revStatus === 'revised' ? '复审' : '评审意见',
        revStatus === 'revised' ? '查看 AI 修改并复审通过或继续打回' : '填写评审意见并复制给 AI',
        () => openReviewPopover(id, revStatus !== 'revised'),
        revStatus === 'revised' || revStatus === 'open',
        item.locked
      );
      addSep();
      for (const sp of STAMP_PRESETS.slice(0, 4)) {
        addBtn(
          sp.label,
          sp.label,
          () =>
            changeSelectedItem(canvasId, id, 'stamp', (current) => ({
              stampId: sp.id,
              label: sp.label,
              color: sp.color,
              ...(current.review
                ? {
                    review: {
                      ...current.review,
                      status: sp.id === 'approve' ? 'approved' : 'open',
                      updatedAt: new Date().toISOString(),
                    },
                  }
                : {}),
            })),
          false,
          item.locked
        );
      }
    }
    if (item.type === 'arrow') {
      addSep();
      appendArrowStyles(
        selectionBarDynamic,
        item.style ?? 'open',
        (style) =>
          changeSelectedItem(canvasId, id, 'arrow', (current) =>
            (current.style ?? 'open') === style ? {} : { style }
          ),
        item.locked
      );
    }
    addSelectionActions(Boolean(item.locked));
    return;
  }

  // Multi-selection alignment, grouping & composition bar
  addIconBtn('alignLeft', '左对齐', () => alignSelected('left'));
  addIconBtn('alignCenterX', '水平居中', () => alignSelected('centerX'));
  addIconBtn('alignRight', '右对齐', () => alignSelected('right'));
  addSep();
  addIconBtn('alignTop', '顶对齐', () => alignSelected('top'));
  addIconBtn('alignCenterY', '垂直居中', () => alignSelected('centerY'));
  addIconBtn('alignBottom', '底对齐', () => alignSelected('bottom'));
  if (boxes.length >= 3) {
    addSep();
    addIconBtn('distributeX', '水平等距分布', () => distributeSelected('horizontal'));
    addIconBtn('distributeY', '垂直等距分布', () => distributeSelected('vertical'));
  }
  addSep();
  addIconBtn('grid', '整齐网格排列', () => tidySelectedGrid());
  const anyGrouped = boxes.some((b) => Boolean(getBoxGroupId(b)));
  addIconBtn('group', '打组', () => groupSelected(), '⌘G');
  if (anyGrouped) {
    addIconBtn('ungroup', '解组', () => ungroupSelected(), '⌘⇧G');
  }
  const selectedSvgs = boxes.filter((b) => b.kind === 'node');
  if (selectedSvgs.length >= 2) {
    addIconBtn('compose', '将选中 SVG 组合成装配画板', () =>
      openComposePanel(selectedSvgs.map((b) => b.id))
    );
  }
  addSelectionActions(boxes.every(isBoxLocked), '复制选中', '删除选中');
}

export function positionSelectionBar() {
  const boxes = getSelectedBoxes();
  if (
    boxes.length === 0 ||
    !importPanel.hidden ||
    !deliverPanel.hidden ||
    !composePanel.hidden ||
    !shortcutsPanel.hidden ||
    state.interaction?.kind === 'move' ||
    state.interaction?.kind === 'resize' ||
    state.interaction?.kind === 'marquee' ||
    state.interaction?.kind === 'wire-drag'
  ) {
    selectionBar.hidden = true;
    return;
  }
  renderSelectionBar();
  selectionBar.hidden = false;
  const minX = Math.min(...boxes.map((b) => b.x));
  const minY = Math.min(...boxes.map((b) => b.y));
  const maxX = Math.max(...boxes.map((b) => b.x + b.width));
  const maxY = Math.max(...boxes.map((b) => b.y + b.height));

  const ox = originX();
  const oy = originY();
  const nodeLeft = ox + minX * camera.scale;
  const nodeTop = oy + minY * camera.scale;
  const nodeWidth = (maxX - minX) * camera.scale;
  const nodeHeight = (maxY - minY) * camera.scale;

  const insets = getStudioViewportInsets();
  const barW = selectionBar.offsetWidth || 220;
  const barH = selectionBar.offsetHeight || 38;
  const leftPad = (state.dockEdge === 'left' ? 74 : 24) + insets.left;
  const rightPad = (state.dockEdge === 'right' ? 74 : 16) + insets.right;
  const topPad = (state.dockEdge === 'top' ? 84 : 28) + insets.top;
  const bottomPad = (state.dockEdge === 'bottom' ? 76 : 16) + insets.bottom;
  const centerX = nodeLeft + nodeWidth / 2;
  const clampedX = Math.max(
    leftPad + barW / 2,
    Math.min(canvas.clientWidth - rightPad - barW / 2, centerX)
  );

  let top = nodeTop - 32 - barH - 8;
  if (top < topPad) {
    top = nodeTop + nodeHeight + 12;
  }
  const maxBottom = Math.max(topPad, canvas.clientHeight - bottomPad - barH);
  top = Math.max(topPad, Math.min(maxBottom, top));

  selectionBar.style.transform = `translate3d(${Math.round(clampedX - barW / 2)}px, ${Math.round(top)}px, 0)`;
}
