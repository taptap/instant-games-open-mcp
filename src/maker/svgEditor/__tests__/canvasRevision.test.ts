import type { SvgArtboardNode, SvgCanvasDocument } from '../model.js';
import { apiJson } from '../client/api.js';
import {
  mergeServerCanvasDoc,
  pollExternalUpdatesIfNeeded,
  refreshCanvasRevision,
  subscribeToCanvas,
} from '../client/canvasPersistence.js';
import { camera, selectedIds, state } from '../client/editorState.js';

jest.mock('../client/api.js', () => ({
  apiJson: jest.fn(),
  setStatus: jest.fn(),
}));
jest.mock('../client/editorState.js', () => ({
  apiBase: '/api/svg-editor',
  assemblyBaseByNode: new Map(),
  assemblyDraftNodes: new Set(),
  camera: { left: 74, top: -15, scale: 1.5 },
  dirtyCanvasBaselines: new Map(),
  selectedIds: new Set(),
  state: {},
  syncPrimarySelectedId: jest.fn(),
  redoStack: [],
  undoStack: [],
}));
jest.mock('../client/artboardView.js', () => ({}));
jest.mock('../client/camera.js', () => ({}));
jest.mock('../client/canvasMenu.js', () => ({ renderCanvasMenu: jest.fn() }));
jest.mock('../client/canvasSelection.js', () => ({ syncUndoButtons: jest.fn() }));
jest.mock('../client/editorDom.js', () => ({}));
jest.mock('../client/editorView.js', () => ({ renderAll: jest.fn(), syncSelectionDom: jest.fn() }));
jest.mock('../client/stage.js', () => ({ pluginHost: { broadcast: jest.fn() } }));

class FakeEventSource extends EventTarget {
  static readonly OPEN = 1;
  readyState = FakeEventSource.OPEN;
  close() {}
}

const api = jest.mocked(apiJson);
const originalDocument = globalThis.document;
const originalEventSource = globalThis.EventSource;

const node: SvgArtboardNode = {
  id: 'node',
  type: 'svg',
  title: 'Fixture',
  x: 130,
  y: 80,
  width: 200,
  height: 160,
  svgPath: 'canvas/svgs/node.svg',
  viewBox: { minX: 0, minY: 0, width: 200, height: 160 },
  byteSize: 120,
  contentHash: 'placeholder',
  generationPending: true,
};

function doc(revision: number): SvgCanvasDocument {
  return {
    schema: 1,
    id: 'canvas',
    revision,
    title: 'Fixture',
    updatedAt: '2026-01-01T00:00:00Z',
    camera: { left: 0, top: 0, scale: 1 },
    nodes: [node],
  };
}

function summary(canvas: SvgCanvasDocument) {
  return {
    id: canvas.id,
    revision: canvas.revision,
    updatedAt: canvas.updatedAt,
    title: canvas.title,
    nodeCount: canvas.nodes.length,
  };
}

beforeEach(() => {
  Object.defineProperty(globalThis, 'document', { value: { hidden: false }, configurable: true });
  Object.defineProperty(globalThis, 'EventSource', { value: FakeEventSource, configurable: true });
  Object.assign(state, {
    doc: doc(1),
    eventCanvasId: undefined,
    eventStream: undefined,
    summaries: [],
    pendingRemoteRevision: 0,
    lastExternalPollAt: Number.NEGATIVE_INFINITY,
    polling: false,
    refreshingCanvas: false,
    layoutDirty: false,
    hasDirtyLocalEdits: false,
    interaction: undefined,
    canvasNavGen: 1,
  });
  api.mockReset();
  selectedIds.clear();
  selectedIds.add(node.id);
  subscribeToCanvas();
});

afterAll(() => {
  Object.defineProperty(globalThis, 'document', { value: originalDocument, configurable: true });
  Object.defineProperty(globalThis, 'EventSource', {
    value: originalEventSource,
    configurable: true,
  });
});

test('a healthy connection missing all SSE notifications catches up without changing selection or camera', async () => {
  const finished = doc(2);
  finished.nodes = [{ ...node, generationPending: undefined, contentHash: 'finished' }];
  const discovered = { ...summary(doc(1)), id: 'another-canvas' };
  api.mockResolvedValueOnce({ canvases: [summary(finished), discovered] });
  api.mockResolvedValueOnce({ canvas: finished });

  await pollExternalUpdatesIfNeeded();
  expect(state.doc?.nodes[0]).toMatchObject({ id: node.id, contentHash: 'finished' });
  expect(state.doc?.nodes[0].generationPending).toBeUndefined();
  expect([...selectedIds]).toEqual([node.id]);
  expect(camera).toEqual({ left: 74, top: -15, scale: 1.5 });
  expect(state.summaries).toContainEqual(discovered);
  await pollExternalUpdatesIfNeeded();
  expect(api.mock.calls.map(([path]) => path)).toEqual(['/canvases', '/canvases/canvas']);
});

test('a revision learned while dragging or editing waits until the draft is saved', async () => {
  const next = doc(2);
  state.interaction = { kind: 'pan', pointerId: 1, clientX: 0, clientY: 0 };
  api.mockResolvedValueOnce({ canvases: [summary(next)] });
  await pollExternalUpdatesIfNeeded();
  expect(state.doc?.revision).toBe(1);
  expect(state.pendingRemoteRevision).toBe(2);
  state.interaction = undefined;
  state.hasDirtyLocalEdits = true;
  await pollExternalUpdatesIfNeeded();
  expect(api).toHaveBeenCalledTimes(1);
  expect(state.doc?.revision).toBe(1);

  state.hasDirtyLocalEdits = false;
  api.mockResolvedValueOnce({ canvas: next });
  await pollExternalUpdatesIfNeeded();
  expect(state.doc?.revision).toBe(2);
  expect(state.pendingRemoteRevision).toBe(0);
});

test('an event during a read triggers an immediate second fetch for the newer revision', async () => {
  state.pendingRemoteRevision = 2;
  let finish!: (response: { canvas: SvgCanvasDocument }) => void;
  api.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  api.mockResolvedValueOnce({ canvas: doc(3) });
  const refresh = refreshCanvasRevision();
  state.eventStream?.dispatchEvent(
    new MessageEvent('canvas-updated', {
      data: JSON.stringify({ revision: 3, canvasId: 'canvas' }),
    })
  );
  finish({ canvas: doc(2) });
  await refresh;
  expect(state.doc?.revision).toBe(3);
  expect(api).toHaveBeenCalledTimes(2);
});

test('a late revision response cannot replace a newly opened canvas', async () => {
  state.pendingRemoteRevision = 2;
  let finish!: (response: { canvas: SvgCanvasDocument }) => void;
  api.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  const refresh = refreshCanvasRevision();
  state.canvasNavGen += 1;
  state.doc = { ...doc(1), id: 'different-canvas' };
  state.pendingRemoteRevision = 0;
  finish({ canvas: doc(2) });
  await refresh;
  expect(state.doc.id).toBe('different-canvas');
  expect(state.doc.revision).toBe(1);
});

test('rebasing unsaved layout changes keeps a moved board and remote generation result together', () => {
  const base = doc(1);
  const local = { ...base, nodes: [{ ...node, x: 700, y: -50 }] };
  const complete = {
    ...doc(2),
    nodes: [{ ...node, generationPending: undefined, contentHash: 'finished' }],
  };
  const merged = mergeServerCanvasDoc(local, complete, true, { baseDoc: base });
  expect(merged.nodes[0]).toMatchObject({ id: node.id, x: 700, y: -50, contentHash: 'finished' });
  expect(merged.nodes[0].generationPending).toBeUndefined();
});
