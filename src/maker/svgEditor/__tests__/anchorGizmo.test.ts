import { emptySvgCanvas, type SvgArtboardNode } from '../model.js';
import { apiJson } from '../client/api.js';
import { redo, registerSvgUndoCommitter, undo } from '../client/canvasSelection.js';
import { redoStack, runtimes, state, undoStack } from '../client/editorState.js';
import { world } from '../client/editorDom.js';
import { subscribeFrame } from '../client/frameTicker.js';
import { setAnchorGizmoEnabled, syncAnchorGizmo } from '../client/poseGizmo.js';

jest.mock('../client/api.js', () => ({ apiJson: jest.fn(), showToast: jest.fn() }));
jest.mock('../client/editorState.js', () => ({
  state: { doc: null, historySeq: 0 },
  runtimes: new Map(),
  undoStack: [],
  redoStack: [],
}));
jest.mock('../client/editorDom.js', () => ({
  world: { querySelector: jest.fn() },
  undoBtn: {},
  redoBtn: {},
}));
jest.mock('../client/canvasPersistence.js', () => ({
  runSerializedMutation: (_id: string, _label: string, action: () => unknown) => action(),
  mergeServerCanvasResponse: jest.fn(),
}));
jest.mock('../client/editorView.js', () => ({ renderAll: jest.fn() }));
jest.mock('../client/frameTicker.js', () => ({ subscribeFrame: jest.fn(() => jest.fn()) }));
jest.mock('../client/assembly.js', () => ({}));
jest.mock('../client/camera.js', () => ({}));
jest.mock('../client/clipboardActions.js', () => ({}));
jest.mock('../client/controlsRuntime.js', () => ({}));
jest.mock('../client/inspector.js', () => ({}));
jest.mock('../client/stage.js', () => ({}));
jest.mock('../client/toolbar.js', () => ({}));
jest.mock('../client/workbenchShell.js', () => ({}));

function matrix(scale: number, x: number, y: number) {
  return {
    a: scale,
    b: 0,
    c: 0,
    d: scale,
    e: x,
    f: y,
    inverse: () => matrix(1 / scale, -x / scale, -y / scale),
  };
}

class FakeSvg extends EventTarget {
  attrs = new Map<string, string>();
  children: FakeSvg[] = [];
  style = { display: '' };
  isConnected = true;
  classList = { add: jest.fn() };
  transform = matrix(1, 0, 0);
  get attributes() {
    return [...this.attrs].map(([name, value]) => ({ name, value }));
  }
  getAttribute(key: string) {
    return this.attrs.get(key) ?? null;
  }
  setAttribute(key: string, value: string) {
    this.attrs.set(key, value);
  }
  getScreenCTM() {
    return this.transform;
  }
  querySelectorAll() {
    return this.children;
  }
  closest() {
    return null;
  }
  append(child: FakeSvg) {
    this.children.push(child);
  }
  remove() {
    this.isConnected = false;
  }
  setPointerCapture() {}
}

test('anchor dragging follows live CTMs and undo/redo replays the committed SVG', async () => {
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElementNS: () => new FakeSvg() },
  });
  const flush = async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };
  const doc = emptySvgCanvas('canvas-test', 'Canvas');
  const node = {
    id: 'anchor-board',
    mutationRevision: 7,
    contentHash: 'a'.repeat(64),
    viewBox: { minX: 0, minY: 0, width: 100, height: 100 },
  } as SvgArtboardNode;
  doc.nodes.push(node);
  state.doc = doc;
  const svg = new FakeSvg();
  svg.setAttribute('data-rendered-content-hash', node.contentHash);
  const layer = new FakeSvg();
  layer.setAttribute('data-orig-id', 'layer');
  layer.setAttribute('data-anchor-pin', '10 20');
  svg.append(layer);
  runtimes.set(node.id, { svg } as unknown as typeof runtimes extends Map<string, infer Runtime>
    ? Runtime
    : never);
  const artboard = new FakeSvg();
  jest.mocked(world.querySelector).mockReturnValue(artboard as unknown as Element);
  const beforeXml = '<svg><g data-anchor-pin="10 20"/></svg>';
  const afterXml = '<svg><g data-anchor-pin="15 25"/></svg>';
  let complete!: (response: unknown) => void;
  jest.mocked(apiJson).mockImplementation(
    () =>
      new Promise((resolve) => {
        complete = resolve;
      })
  );
  const commit = jest.fn(async () => true);
  registerSvgUndoCommitter(commit);
  try {
    setAnchorGizmoEnabled(node.id, true);
    syncAnchorGizmo(node);
    const handle = artboard.children[0].children[0];
    expect(handle.getAttribute('cx')).toBe('10');
    layer.transform = matrix(2, 30, 40);
    const refresh = jest.mocked(subscribeFrame).mock.calls[0][1];
    refresh(0, 0);
    expect([handle.getAttribute('cx'), handle.getAttribute('cy')]).toEqual(['50', '80']);
    const pointer = (type: string, x: number, y: number) =>
      handle.dispatchEvent(
        Object.assign(new Event(type), { pointerId: 1, button: 0, clientX: x, clientY: y })
      );
    pointer('pointerdown', 50, 80);
    layer.transform = matrix(3, 40, 50);
    pointer('pointermove', 85, 125);
    pointer('pointerup', 85, 125);
    undo();
    expect(commit).not.toHaveBeenCalled();
    complete({ canvas: doc, node, beforeXml, afterXml });
    await flush();
    const request = jest.mocked(apiJson).mock.calls[0][1];
    const body = JSON.parse(String(request?.body));
    expect(body).toMatchObject({
      expectedMutationRevision: 7,
      expectedContentHash: node.contentHash,
      anchors: [{ layerId: 'layer', name: 'pin' }],
    });
    expect(body.anchors[0].point[0]).toBeCloseTo(15);
    expect(body.anchors[0].point[1]).toBeCloseTo(25);
    expect(redoStack.at(-1)).toMatchObject({
      kind: 'svg-content',
      nodeId: node.id,
      beforeXml,
      afterXml,
    });
    expect(commit).toHaveBeenNthCalledWith(
      1,
      doc.id,
      node.id,
      beforeXml,
      undefined,
      expect.any(String)
    );
    expect(redoStack).toHaveLength(1);
    redo();
    await flush();
    expect(commit).toHaveBeenNthCalledWith(
      2,
      doc.id,
      node.id,
      afterXml,
      undefined,
      expect.any(String)
    );
    expect(undoStack).toHaveLength(1);
  } finally {
    setAnchorGizmoEnabled(node.id, false);
    syncAnchorGizmo(null);
    if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});
