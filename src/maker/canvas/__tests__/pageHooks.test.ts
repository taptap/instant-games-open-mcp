import { Script } from 'node:vm';
import { getCanvasPageHtml } from '../page.js';
import { canvasEditorLayout } from '../../../../packages/maker-canvas/src/browser/editorLifecycle.js';
import { canvasGroupNodes } from '../../../../packages/maker-canvas/src/features/documentCommands.js';
import { canvasMediaPriority } from '../../../../packages/maker-canvas/src/browser/mediaLoading.js';
import { isCanvasThumbHash } from '../../../../packages/maker-canvas/src/features/thumbhash.js';
import { renderImageInfo } from '../../../../packages/maker-canvas/src/browser/imageInfo.js';
import { createImageAssetsUiWithHost } from '../../../../packages/maker-canvas/src/browser/imageAssetsUi.js';
import type {
  CanvasDocument,
  CanvasNode,
} from '../../../../packages/maker-canvas/src/contracts.js';

const html = getCanvasPageHtml();
const script = html.match(/<script>([\s\S]*?)<\/script>/i)![1];

/** Source of a page-level `function name(...) { ... }` (two-space indent), braces matched. */
function pageFunction(name: string): string {
  const plain = script.indexOf('\n  function ' + name + '(');
  const start = plain >= 0 ? plain : script.indexOf('\n  async function ' + name + '(');
  expect(start).toBeGreaterThan(0);
  let depth = 0;
  let quote = '';
  for (let index = script.indexOf('{', start); index < script.length; index++) {
    const char = script[index];
    if (quote) {
      if (char === '\\') index++;
      else if (char === quote) quote = '';
    } else if (char === '"' || char === "'" || char === '`') quote = char;
    else if (char === '{') depth++;
    else if (char === '}' && --depth === 0) return script.slice(start + 1, index + 1);
  }
  throw new Error('unterminated ' + name);
}

function hookLines(): string {
  const start = script.indexOf('  var hostSyncQueued = false;');
  const end = script.indexOf('\n', script.indexOf('  var reportedViewport', start));
  return script.slice(start, end);
}

function doc(extra: Partial<CanvasDocument> = {}): CanvasDocument {
  return {
    id: 'canvas',
    title: '画布',
    revision: 4,
    viewport: { x: 10, y: 20, scale: 2 },
    nodes: [
      { id: 'a', type: 'image', title: 'a', x: 0, y: 0, width: 100, height: 100 },
      { id: 'b', type: 'note', title: 'b', x: 200, y: 0, width: 100, height: 100 },
    ],
    edges: [],
    ...extra,
  };
}

interface Runtime {
  state: {
    documentState: CanvasDocument;
    past: CanvasDocument[];
    future: CanvasDocument[];
    drag: any;
    savedKey: string;
    fileBaseline: string;
    keptViewport: any;
    selected: Set<string>;
    metadataSaveSeq: number;
  };
  call(name: string, ...args: unknown[]): any;
  tick(): Promise<void>;
  render: jest.Mock;
}

function runtime(
  host: Record<string, unknown>,
  document = doc(),
  nodeBlocked = jest.fn((_: string) => false)
): Runtime {
  const names = [
    'hostGesture',
    'queueHostSync',
    'flushHostSync',
    'beginDocumentCommand',
    'reportViewport',
    'publishDirty',
    'queueHostCardState',
    'reportHostCardState',
    'showHostHistory',
    'worldToScreen',
    'screenToWorld',
    'applyExternalDocument',
    'layout',
    'undoEdit',
    'redoEdit',
  ];
  const render = jest.fn();
  const body = [
    'let documentState = env.document; let past = []; let future = []; let drag = null;',
    'let savedKey = ""; let fileBaseline = ""; const selected = new Set(); const media = {};',
    'let metadataSaveSeq = 0;',
    'const host = env.host; const board = env.board; const render = env.render;',
    'const groupQueue = null; const imageAssetsUi = null; const modelUi = null;',
    'const imageEditing = null; const videoHistory = null; const sequenceUi = null;',
    'const templateWorkflow = null; const generationUi = null; const pendingAssetImports = 0;',
    'const uiRecognitionUi = null; const wireUi = null; const resourceExport = null;',
    'const pendingExports = 0; const canvasAutomationBusy = false;',
    'const nodeBlocked = env.nodeBlocked;',
    'function setError() {} function resumeCanvasMirrorPolls() { env.host.onResume?.(); } function loadMedia() {}',
    'function markDirty() { queueHostSync(); }',
    'function dirty() { return layout(documentState) !== savedKey; }',
    hookLines(),
    ...names.map(pageFunction),
    'const state = {',
    ...['documentState', 'past', 'future', 'drag', 'savedKey', 'fileBaseline', 'keptViewport'].map(
      (key) => `  get ${key}() { return ${key}; }, set ${key}(value) { ${key} = value; },`
    ),
    '  selected, get metadataSaveSeq() { return metadataSaveSeq; }, set metadataSaveSeq(value) { metadataSaveSeq = value; },',
    '};',
    'return { state, call: function (name) { return ({' +
      names.map((name) => name + ': ' + name).join(', ') +
      '})[name].apply(null, Array.prototype.slice.call(arguments, 1)); } };',
  ].join('\n');
  const created = new Script('(function (env) {' + body + '})').runInNewContext({
    canvasEditorLayout,
    structuredClone,
    Promise,
    Object,
    Array,
    JSON,
  })({
    document,
    host,
    render,
    nodeBlocked,
    board: { getBoundingClientRect: () => ({ left: 5, top: 7 }) },
  });
  return {
    ...created,
    render,
    tick: () => new Promise((resolve) => setImmediate(resolve)),
  };
}

test('the page wires every hook into the shared edit path', () => {
  expect(script).toContain(
    "  function markDirty(options) {\n    queueHostSync();\n    setStatus('未保存');"
  );
  expect(script).toContain('resultNodeId: host.nodeIdFor ?');
  expect(script).toContain(
    'applyExternalDocument: applyExternalDocument, worldToScreen: worldToScreen, screenToWorld: screenToWorld,'
  );
  for (const call of [
    'canvasConnectNodes(documentState',
    'canvasConnectImages(documentState',
    'canvasDeleteNodes(documentState',
    'canvasDuplicateNodes(documentState',
    'canvasUnwireEdge(documentState',
    'canvasNewNode(type, point',
    'canvasPlaceImage(slot',
  ])
    expect(script).toContain(call);
});

test('a command commits one document change and defers external documents across awaits', async () => {
  const onDocumentChange = jest.fn();
  const page = runtime({ onDocumentChange });
  page.state.documentState.title = 'human';
  page.call('queueHostSync');
  const commit = jest.fn();
  const finish = page.call('beginDocumentCommand', commit);
  page.state.documentState.title = 'command';
  page.call('queueHostSync');
  await page.tick();
  expect(onDocumentChange.mock.calls).toEqual([[expect.objectContaining({ title: 'human' })]]);
  expect(page.call('applyExternalDocument', doc({ title: 'remote' }))).toBe(false);
  page.state.documentState.nodes.pop();
  finish();
  expect(commit).toHaveBeenCalledTimes(1);
  expect(commit).toHaveBeenCalledWith(
    expect.objectContaining({
      title: 'human',
      nodes: expect.arrayContaining([expect.objectContaining({ id: 'b' })]),
    }),
    expect.objectContaining({ title: 'command', nodes: [expect.objectContaining({ id: 'a' })] })
  );
  await page.tick();
  expect(onDocumentChange).toHaveBeenCalledTimes(1);
  expect(page.call('applyExternalDocument', doc({ title: 'remote' }))).toBe(true);
});

test('a synchronous commit refusal restores the document without a normal change report', async () => {
  const onDocumentChange = jest.fn();
  const page = runtime({ onDocumentChange });
  page.state.selected.add('a');
  const finish = page.call('beginDocumentCommand', () => {
    throw new Error('cannot queue command');
  });
  page.state.documentState.nodes.length = 0;
  page.state.selected.clear();
  page.call('queueHostSync');
  expect(finish).toThrow('cannot queue command');
  await page.tick();
  expect(page.state.documentState).toEqual(doc());
  expect(Array.from(page.state.selected)).toEqual(['a']);
  expect(onDocumentChange).toHaveBeenCalledTimes(1);
});

test.each(['undo', 'redo'])(
  'the command hook rejects host-owned %s before changing history',
  (action) => {
    const history = { undo: jest.fn(), redo: jest.fn() };
    const page = runtime({ history });
    const commit = jest.fn();
    expect(() => page.call('beginDocumentCommand', commit, action)).toThrow('宿主管理撤销历史');
    expect(history.undo).not.toHaveBeenCalled();
    expect(history.redo).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
  }
);

test('without hooks the page keeps its own history and reports nothing', async () => {
  const publishUnsaved = jest.fn();
  const nodeBlocked = jest.fn(() => false);
  const page = runtime({ publishUnsaved, publishActivity: jest.fn() }, doc(), nodeBlocked);
  page.state.past.push(doc({ title: 'before' }));
  page.state.documentState.title = 'after';
  page.call('queueHostSync');
  page.call('publishDirty');
  await page.tick();
  expect(publishUnsaved).toHaveBeenCalledWith(true);
  expect(nodeBlocked).not.toHaveBeenCalled();
  expect(page.state.past).toHaveLength(1);
  expect(page.call('undoEdit')).toBe(true);
  expect(page.state.documentState.title).toBe('before');
  expect(page.state.future[0].title).toBe('after');
  expect(page.call('redoEdit')).toBe(true);
  expect(page.state.documentState.title).toBe('after');
  expect(page.call('undoEdit')).toBe(true);
  expect(page.call('undoEdit')).toBeUndefined();
});

test('selection reports once per set, drops removed cards and resets on a canvas switch', async () => {
  const onSelectionChange = jest.fn();
  const nodeBlocked = jest.fn(() => false);
  const page = runtime(
    { onSelectionChange, publishUnsaved: jest.fn(), publishActivity: jest.fn() },
    doc(),
    nodeBlocked
  );
  page.call('publishDirty');
  await page.tick();
  expect(onSelectionChange.mock.calls).toEqual([[[]]]);

  page.state.selected.add('b');
  page.call('publishDirty');
  page.state.selected.add('a');
  page.call('publishDirty');
  await page.tick();
  expect(onSelectionChange).toHaveBeenLastCalledWith(['a', 'b']);

  page.state.selected.delete('b');
  page.state.selected.add('b');
  onSelectionChange.mock.calls[1][0].pop();
  page.call('publishDirty');
  await page.tick();
  expect(onSelectionChange).toHaveBeenCalledTimes(2);

  page.state.documentState.nodes.pop();
  page.call('publishDirty');
  await page.tick();
  expect(onSelectionChange).toHaveBeenLastCalledWith(['a']);
  page.state.documentState = doc({ id: 'next', nodes: page.state.documentState.nodes });
  page.call('publishDirty');
  await page.tick();
  expect(onSelectionChange).toHaveBeenCalledTimes(4);
  expect(onSelectionChange).toHaveBeenLastCalledWith(['a']);

  page.state.selected.clear();
  page.call('publishDirty');
  await page.tick();
  expect(onSelectionChange).toHaveBeenLastCalledWith([]);
  expect(nodeBlocked).not.toHaveBeenCalled();
});

test('busy snapshots track async controller changes without editing the document', async () => {
  const onBusyNodesChange = jest.fn();
  const blocked = new Set<string>(['b']);
  const nodeBlocked = jest.fn((id: string) => blocked.has(id));
  const page = runtime(
    { onBusyNodesChange, publishUnsaved: jest.fn(), publishActivity: jest.fn() },
    doc(),
    nodeBlocked
  );
  const document = page.state.documentState;
  page.call('publishDirty');
  await page.tick();
  expect(onBusyNodesChange).toHaveBeenLastCalledWith(['b']);
  expect(nodeBlocked.mock.calls).toEqual([['a'], ['b']]);

  blocked.add('a');
  blocked.delete('b');
  page.call('publishDirty');
  await page.tick();
  expect(onBusyNodesChange).toHaveBeenLastCalledWith(['a']);
  blocked.delete('a');
  page.call('publishDirty');
  await page.tick();
  expect(onBusyNodesChange.mock.calls).toEqual([[['b']], [['a']], [[]]]);
  expect(page.state.documentState).toBe(document);
  expect(document).toEqual(doc());

  page.call('publishDirty');
  await page.tick();
  expect(onBusyNodesChange).toHaveBeenCalledTimes(3);
});

test('onDocumentChange reports one copy per task, skips repeats and waits for a drag release', async () => {
  const onDocumentChange = jest.fn();
  const page = runtime({ onDocumentChange });
  page.state.documentState.title = 'one';
  page.call('queueHostSync');
  page.state.documentState.title = 'two';
  page.call('queueHostSync');
  await page.tick();
  expect(onDocumentChange).toHaveBeenCalledTimes(1);
  const reported = onDocumentChange.mock.calls[0][0];
  expect(reported.title).toBe('two');
  reported.title = 'host edit';
  expect(page.state.documentState.title).toBe('two');
  page.call('queueHostSync');
  await page.tick();
  expect(onDocumentChange).toHaveBeenCalledTimes(1);

  page.state.drag = { kind: 'move', positions: [{ id: 'a', x: 0, y: 0 }] };
  page.state.documentState.nodes[0].x = 40;
  page.call('queueHostSync');
  await page.tick();
  expect(onDocumentChange).toHaveBeenCalledTimes(1);
  page.state.drag = null;
  page.call('queueHostSync');
  await page.tick();
  expect(onDocumentChange).toHaveBeenCalledTimes(2);
  expect(onDocumentChange.mock.calls[1][0].nodes[0].x).toBe(40);
});

test('onDocumentChange reports thumbnail metadata even when the layout is unchanged', async () => {
  const onDocumentChange = jest.fn();
  const page = runtime({ onDocumentChange });
  page.call('queueHostSync');
  await page.tick();
  page.state.documentState.nodes[0].imageInfo = { width: 100, height: 100, thumbhash: 'hash' };
  page.state.metadataSaveSeq++;
  page.call('queueHostSync');
  await page.tick();
  expect(onDocumentChange).toHaveBeenCalledTimes(2);
  expect(onDocumentChange.mock.calls[1][0].nodes[0].imageInfo.thumbhash).toBe('hash');
});

test('an injected history records before/after pairs and serves undo and redo', async () => {
  const history = {
    record: jest.fn(),
    undo: jest.fn((current: CanvasDocument) => ({ ...current, title: 'undone', revision: 0 })),
    redo: jest.fn(() => null),
  };
  const page = runtime({ history });
  page.state.past.push(structuredClone(page.state.documentState));
  page.state.documentState.title = 'edited';
  page.call('queueHostSync');
  await page.tick();
  expect(history.record).toHaveBeenCalledTimes(1);
  expect(history.record.mock.calls[0][0].title).toBe('画布');
  expect(history.record.mock.calls[0][1].title).toBe('edited');
  expect(page.state.past).toHaveLength(0);

  page.state.documentState.viewport = { x: 1, y: 2, scale: 3 };
  expect(page.call('undoEdit')).toBe(true);
  expect(page.state.documentState.title).toBe('undone');
  // The page keeps its revision and view on the host's document.
  expect(page.state.documentState.revision).toBe(4);
  expect(page.state.documentState.viewport).toEqual({ x: 1, y: 2, scale: 3 });
  expect(page.call('redoEdit')).toBeUndefined();
  await page.tick();
  // Undo is a change, not a new step.
  expect(history.record).toHaveBeenCalledTimes(1);
});

test('restoring a task through realtime undo resumes mirror reads once', () => {
  const onResume = jest.fn();
  const page = runtime({ onResume });
  const restored = doc();
  restored.nodes.push({
    ...restored.nodes[0],
    id: 'group',
    type: 'section',
    uiSplit: { name: 'hero', sourcePath: 'assets/image/design.jpg', dismissed: [] },
  });
  page.call('applyExternalDocument', restored);
  page.call('applyExternalDocument', restored);
  expect(onResume).toHaveBeenCalledTimes(1);
});

test('applyExternalDocument keeps the local view and reports the held box once after release', async () => {
  const onDocumentChange = jest.fn();
  const page = runtime({ onDocumentChange });
  page.state.savedKey = page.call('layout', page.state.documentState);
  page.state.selected.add('a');
  page.state.selected.add('b');
  page.state.drag = { kind: 'move', positions: [{ id: 'a', x: 0, y: 0 }] };
  page.state.documentState.nodes[0].x = 55;
  const remote = doc({ title: 'remote', viewport: { x: 0, y: 0, scale: 1 } });
  remote.nodes = [{ ...remote.nodes[0], x: 999, title: 'renamed' }];
  expect(page.call('applyExternalDocument', { ...remote, id: 'other' })).toBe(false);
  expect(page.call('applyExternalDocument', remote)).toBe(true);
  const shown = page.state.documentState;
  expect(shown).not.toBe(remote);
  expect(shown.title).toBe('remote');
  expect(shown.viewport).toEqual({ x: 10, y: 20, scale: 2 });
  expect(shown.nodes[0]).toMatchObject({ title: 'renamed', x: 55 });
  expect([...page.state.selected]).toEqual(['a']);
  expect(page.render).toHaveBeenCalled();
  await page.tick();
  expect(onDocumentChange).not.toHaveBeenCalled();
  page.state.drag = null;
  page.call('queueHostSync');
  await page.tick();
  expect(onDocumentChange).toHaveBeenCalledTimes(1);
  expect(onDocumentChange.mock.calls[0][0].nodes[0]).toMatchObject({ title: 'renamed', x: 55 });
  page.call('queueHostSync');
  await page.tick();
  expect(onDocumentChange).toHaveBeenCalledTimes(1);
});

test('applyExternalDocument keeps the clean or unsaved state, or adopts a saved baseline', () => {
  const clean = runtime({});
  clean.state.savedKey = clean.call('layout', clean.state.documentState);
  clean.call('applyExternalDocument', doc({ title: 'remote' }));
  expect(clean.state.savedKey).toBe(clean.call('layout', clean.state.documentState));

  const dirty = runtime({});
  dirty.state.savedKey = 'older';
  dirty.call('applyExternalDocument', doc({ title: 'remote' }));
  expect(dirty.state.savedKey).toBe('older');
  dirty.call('applyExternalDocument', doc({ title: 'stored' }), { saved: true });
  expect(dirty.state.savedKey).toBe(dirty.call('layout', dirty.state.documentState));
  expect(dirty.state.fileBaseline).toBe(dirty.state.savedKey);
});

test('a saved external viewport does not echo back when the host keeps its own view', async () => {
  const onDocumentChange = jest.fn();
  const page = runtime({ persistViewport: false, onDocumentChange });
  page.state.keptViewport = { x: 1, y: 2, scale: 1 };
  page.state.savedKey = page.call('layout', page.state.documentState);
  page.call('queueHostSync');
  await page.tick();
  onDocumentChange.mockClear();

  const viewport = { x: 30, y: 40, scale: 3 };
  page.call('applyExternalDocument', doc({ viewport }), { saved: true });
  expect(page.state.keptViewport).toEqual(viewport);
  expect(page.state.documentState.viewport).toEqual({ x: 10, y: 20, scale: 2 });

  page.call('queueHostSync');
  await page.tick();
  expect(onDocumentChange).not.toHaveBeenCalled();
});

test('a saved external layout keeps a held resize outside both save baselines', async () => {
  const onDocumentChange = jest.fn();
  const page = runtime({ onDocumentChange });
  page.state.savedKey = page.call('layout', page.state.documentState);
  page.state.drag = { kind: 'resize', id: 'a' };
  page.state.documentState.nodes[0].width = 180;

  const remote = doc({ title: 'remote' });
  page.call('applyExternalDocument', remote, { saved: true });
  expect(page.state.documentState.nodes[0].width).toBe(180);
  expect(page.state.fileBaseline).toBe(page.call('layout', remote));
  expect(page.state.savedKey).toBe(page.state.fileBaseline);
  expect(page.call('layout', page.state.documentState)).not.toBe(page.state.savedKey);

  page.state.drag = null;
  page.call('queueHostSync');
  await page.tick();
  expect(onDocumentChange).toHaveBeenCalledTimes(1);
  expect(onDocumentChange.mock.calls[0][0].nodes[0].width).toBe(180);
});

test('viewport reports and coordinate conversion', () => {
  const onViewportChange = jest.fn();
  const page = runtime({ onViewportChange });
  page.call('reportViewport');
  page.call('reportViewport');
  expect(onViewportChange).toHaveBeenCalledTimes(1);
  expect(onViewportChange).toHaveBeenCalledWith({ x: 10, y: 20, scale: 2 });
  const screen = page.call('worldToScreen', { x: 3, y: 4 });
  expect(screen).toEqual({ x: 5 + 10 + 6, y: 7 + 20 + 8 });
  expect(page.call('screenToWorld', screen)).toEqual({ x: 3, y: 4 });
});

test('persistViewport: false compares and saves the opened viewport', () => {
  const page = runtime({ persistViewport: false });
  const before = page.call('layout', page.state.documentState);
  page.state.keptViewport = { x: 10, y: 20, scale: 2 };
  page.state.documentState.viewport = { x: -400, y: 300, scale: 0.5 };
  expect(page.call('layout', page.state.documentState)).toBe(before);
  page.state.keptViewport = null;
  expect(page.call('layout', page.state.documentState)).not.toBe(before);
  expect(script).toContain(
    "if (typeof keptViewport !== 'undefined' && keptViewport) snapshot.viewport = Object.assign({}, keptViewport);"
  );
  expect(script).toContain(
    'keptViewport = host.persistViewport === false ? Object.assign({}, loaded.viewport) : null;'
  );
});

test('the page group action and canvasGroupNodes give the same document', () => {
  function pageGroup(document: CanvasDocument, ids: string[]) {
    let next = 0;
    const source = pageFunction('joinSelectedSection') + '\n' + pageFunction('createSection');
    const run = new Script(
      '(function () {' + source + '; return createSection; })'
    ).runInNewContext({
      documentState: document,
      selected: new Set(ids),
      groupQueue: null,
      ui015Workflow: null,
      remember() {},
      setError(message: string) {
        throw new Error(message);
      },
      markDirty() {},
      render() {},
      crypto: { randomUUID: () => 'section-' + ++next },
      Math,
    })();
    run();
    return document;
  }
  const create = doc();
  const shared = structuredClone(create);
  pageGroup(create, ['a', 'b']);
  let next = 0;
  canvasGroupNodes(shared, ['a', 'b'], { createId: () => 'section-' + ++next });
  expect(shared).toEqual(create);

  const join = structuredClone(create);
  join.nodes.push({ id: 'c', type: 'note', title: 'c', x: 500, y: 300, width: 80, height: 80 });
  const joinShared = structuredClone(join);
  pageGroup(join, ['section-1', 'c']);
  canvasGroupNodes(joinShared, ['section-1', 'c'], { createId: () => 'unused' });
  expect(joinShared).toEqual(join);
});

describe('opening draws first and fills images in afterwards', () => {
  function mediaRuntime(store: Record<string, any>, nodes: any[], view = { x: 0, y: 0, scale: 1 }) {
    const names = [
      'mediaMissing',
      'scheduleMediaRender',
      'canvasCardMediaPaths',
      'enqueueCanvasMedia',
      'enqueueCanvasMediaPath',
      'canvasMediaWanted',
      'canvasNestedMedia',
      'startCanvasMediaLoad',
      'takeCanvasMedia',
      'pumpCanvasMedia',
      'refreshOpenedMediaVersions',
      'canvasMediaLoading',
      'markCanvasMediaLoading',
      'thumbhashKey',
      'attachThumbhash',
      'scheduleThumbhashSave',
      'canvasMediaDecoded',
      'dirty',
    ];
    const start = script.indexOf('  var CANVAS_BLANK_IMAGE');
    const vars = script.slice(start, script.indexOf('\n  function scheduleMediaRender', start));
    const env = {
      document: { id: 'canvas', viewport: view, nodes },
      store,
      render: jest.fn(),
      markDirty: jest.fn(),
      setError: jest.fn(),
    };
    const body = [
      'let documentState = env.document; const store = env.store; const host = {}; const media = {};',
      'const missingMedia = new Set(); const board = { clientWidth: 1000, clientHeight: 800 };',
      "const MEDIA_CARD_TYPES = ['image', 'video-source', 'sequence', 'animation'];",
      'const render = env.render; const markDirty = env.markDirty; const setError = env.setError;',
      'let savedKey = "same"; function layout() { return "same"; }',
      'function mediaUrl(path) { return store.mediaUrl(path); }',
      'function requestAnimationFrame(run) { setImmediate(run); return 1; }',
      'function setTimeout(run) { run(); return 1; } function clearTimeout() {}',
      'function canvasThumbHashDataUrl(hash) { return "data:thumb," + hash; }',
      'function canvasThumbHashFromImage() { return "AAAAAAAAAA=="; }',
      vars,
      script.slice(
        script.indexOf('  var thumbhashByImage'),
        script.indexOf('\n', script.indexOf('  var thumbhashByImage'))
      ),
      ...names.map(pageFunction),
      'return { media, missingMedia, decodedMedia, get seq() { return metadataSaveSeq; }, setView(next) { documentState.viewport = next; },',
      '  call: function (name) { return ({' +
        names.map((name) => name + ': ' + name).join(', ') +
        '})[name].apply(null, Array.prototype.slice.call(arguments, 1)); } };',
    ].join('\n');
    const api = new Script('(function (env) {' + body + '})').runInNewContext({
      Promise,
      Math,
      Map,
      Set,
      Object,
      Array,
      Infinity,
      String,
      Boolean,
      setImmediate,
      canvasMediaPriority,
      isCanvasThumbHash,
    })(env);
    api.env = env;
    return api;
  }
  const card = (id: string, x: number, extra: Record<string, unknown> = {}): any => ({
    id,
    type: 'image',
    title: id,
    x,
    y: 0,
    width: 200,
    height: 150,
    assetPath: 'assets/' + id + '.png',
    ...extra,
  });
  const flush = () => new Promise((resolve) => setImmediate(resolve));

  test('prepares visible cards first, four at a time, then reads versions once', async () => {
    const waiting = new Map<string, { resolve(): void; reject(error: Error): void }>();
    const store = {
      prepareMedia: jest.fn(
        (path: string) =>
          new Promise<void>((resolve, reject) => waiting.set(path, { resolve, reject }))
      ),
      mediaUrl: (path: string) => 'blob:' + path,
      mediaVersions: jest.fn(async (paths: string[]) =>
        Object.fromEntries(paths.map((path) => [path, 'v-' + path]))
      ),
    };
    // Cards 0-5 sit far to the right; cards "near" and "seen" are on the board.
    const nodes = [0, 1, 2, 3, 4, 5].map((index) => card('far' + index, 5000 + index * 400));
    nodes.push(card('seen', 100), card('near', 1300), card('right', 9000));
    const page = mediaRuntime(store, nodes);
    page.call('startCanvasMediaLoad', {});
    await flush();
    const order = () => store.prepareMedia.mock.calls.map(([path]) => path);
    expect(order()).toEqual([
      'assets/seen.png',
      'assets/near.png',
      'assets/far0.png',
      'assets/far1.png',
    ]);
    // Before an image is ready its card is loading, not missing.
    expect(page.call('canvasMediaLoading', nodes[0])).toBe(true);
    expect(page.call('mediaMissing', nodes[0])).toBe(false);
    // Panning to the far right moves those cards forward.
    page.setView({ x: -8600, y: 0, scale: 1 });
    waiting.get('assets/seen.png')!.resolve();
    await flush();
    await flush();
    expect(order()[4]).toBe('assets/right.png');
    expect(page.media['assets/seen.png']).toBe('blob:assets/seen.png');
    expect(page.env.render).toHaveBeenCalled();
    waiting.get('assets/near.png')!.reject(Object.assign(new Error('404'), { status: 404 }));
    await flush();
    expect(page.call('mediaMissing', nodes[7])).toBe(true);
    expect(page.call('canvasMediaLoading', nodes[7])).toBe(false);
    expect(store.mediaVersions).not.toHaveBeenCalled();
    for (let round = 0; round < 5; round++) {
      for (const [path, entry] of waiting) if (path !== 'assets/near.png') entry.resolve();
      await flush();
    }
    expect(store.prepareMedia).toHaveBeenCalledTimes(9);
    expect(store.mediaVersions).toHaveBeenCalledTimes(1);
    expect(store.mediaVersions.mock.calls[0][0]).toHaveLength(9);
  });

  test('without prepareMedia the URLs are set at once; one unreadable file keeps the other versions', async () => {
    const store = {
      mediaUrl: (path: string) => '/media?path=' + path,
      mediaVersions: jest.fn(async (paths: string[]) => {
        if (paths.includes('assets/gone.png')) throw new Error('Could not find assets/gone.png');
        return Object.fromEntries(paths.map((path) => [path, 'v2']));
      }),
    };
    const kept = card('kept', 0, {
      assetVersion: { path: 'assets/kept.png', version: 'v1' },
      imageInfo: { width: 320, height: 240, thumbhash: 'AAAAAAAAAA==' },
    });
    const page = mediaRuntime(store, [kept, card('gone', 300)]);
    page.call('startCanvasMediaLoad', {});
    expect(page.media['assets/kept.png']).toBe('/media?path=assets/kept.png');
    expect(page.media['assets/gone.png']).toBe('/media?path=assets/gone.png');
    for (let round = 0; round < 4; round++) await flush();
    expect(store.mediaVersions.mock.calls[0][0]).toEqual(['assets/kept.png', 'assets/gone.png']);
    expect(kept.assetVersion).toEqual({ path: 'assets/kept.png', version: 'v2' });
    expect(kept.imageInfo).toEqual({ width: 320, height: 240 });
    expect(page.env.setError).toHaveBeenCalledWith('Could not find assets/gone.png');
    // Not reported missing: only the browser's own load error marks a missing file here.
    expect(page.call('mediaMissing', kept)).toBe(false);
  });

  test('loading look, fade-in and a one-off thumbhash that forces one save', () => {
    const store = { mediaUrl: (path: string) => path };
    const hashed = card('hashed', 0, {
      imageInfo: { width: 320, height: 240, thumbhash: 'AAAAAAAAAA==' },
    });
    const plain = card('plain', 300, { imageInfo: { width: 320, height: 240 } });
    const page = mediaRuntime(store, [hashed, plain]);
    const element = () => {
      const classes = new Set<string>();
      const style = new Map<string, string>();
      return {
        tagName: 'IMG',
        dataset: {},
        classList: {
          add: (name: string) => classes.add(name),
          remove: (name: string) => classes.delete(name),
          contains: (name: string) => classes.has(name),
        },
        style: {
          setProperty: (name: string, value: string) => style.set(name, value),
          removeProperty: (name: string) => style.delete(name),
        },
        classes,
        styles: style,
      };
    };
    const first = element();
    page.call('markCanvasMediaLoading', first, hashed);
    expect([...first.classes]).toEqual(['media-loading']);
    expect(first.styles.get('--media-thumb')).toBe('url("data:thumb,AAAAAAAAAA==")');
    page.call('canvasMediaDecoded', first, hashed);
    expect([...first.classes]).toEqual(['media-fade']);
    expect(page.env.markDirty).not.toHaveBeenCalled();
    // Later renders of a decoded image skip the loading look.
    const again = element();
    page.call('markCanvasMediaLoading', again, hashed);
    expect(again.classes.size).toBe(0);
    expect(page.call('dirty')).toBe(false);
    page.call('canvasMediaDecoded', element(), plain);
    expect(plain.imageInfo.thumbhash).toBe('AAAAAAAAAA==');
    expect(page.seq).toBe(1);
    expect(page.env.markDirty).toHaveBeenCalledTimes(1);
    // imageInfo is outside the content layout, yet the page now counts as unsaved.
    expect(page.call('dirty')).toBe(true);
  });

  test('image-assets item thumbnails are prepared by the page, viewport first', async () => {
    const waiting = new Map<string, { resolve(): void; reject(error: Error): void }>();
    const store = {
      prepareMedia: jest.fn(
        (path: string) =>
          new Promise<void>((resolve, reject) => waiting.set(path, { resolve, reject }))
      ),
      mediaUrl: (path: string) => 'blob:' + path,
      mediaVersions: jest.fn(async (paths: string[]) =>
        Object.fromEntries(paths.map((path) => [path, 'v']))
      ),
    };
    const assets = card('assets', 100, {
      type: 'image-assets',
      assetPath: undefined,
      imageAssetsInfo: {
        grid: { columns: 2 },
        items: [
          { name: 'sword', assetPath: 'assets/image/sword.png' },
          { name: 'shield', assetPath: 'assets/image/shield.png' },
        ],
      },
    });
    const far = card('far', 9000);
    const page = mediaRuntime(store, [far, assets]);
    page.call('startCanvasMediaLoad', {});
    await flush();
    // The visible image-assets card goes before the far image card.
    expect(store.prepareMedia.mock.calls.map(([path]) => path)).toEqual([
      'assets/image/sword.png',
      'assets/image/shield.png',
      'assets/far.png',
    ]);
    expect(page.call('canvasNestedMedia', 'assets/image/sword.png', assets)).toBeUndefined();
    await flush();
    expect(store.prepareMedia).toHaveBeenCalledTimes(3);
    waiting.get('assets/image/sword.png')!.resolve();
    waiting
      .get('assets/image/shield.png')!
      .reject(Object.assign(new Error('404'), { status: 404 }));
    await flush();
    await flush();
    expect(page.call('canvasNestedMedia', 'assets/image/sword.png', assets)).toBe(
      'blob:assets/image/sword.png'
    );
    expect(page.call('canvasNestedMedia', 'assets/image/shield.png', assets)).toBeNull();
    expect(page.env.render).toHaveBeenCalled();
    // No duplicate request while a render asks again.
    page.call('canvasNestedMedia', 'assets/image/sword.png', assets);
    expect(store.prepareMedia).toHaveBeenCalledTimes(3);
    waiting.get('assets/far.png')!.resolve();
    for (let round = 0; round < 4; round++) await flush();
    // Versions stay a single batch of card assets.
    expect(store.mediaVersions).toHaveBeenCalledTimes(1);
    expect(store.mediaVersions.mock.calls[0][0]).toEqual(['assets/far.png']);
    expect(script).toContain(
      'imageAssetsUi.render(card, node, store.prepareMedia ? function (path) { return canvasNestedMedia(path, node); } : undefined); }'
    );
  });

  test('image-assets cards draw loading, ready and unreadable items from the resolver', () => {
    const made: any[] = [];
    const element = () => {
      const node: any = {
        children: [] as any[],
        dataset: {},
        style: {},
        classes: new Set<string>(),
        append(...items: any[]) {
          node.children.push(...items);
        },
        addEventListener(event: string, listener: () => void) {
          node[event] = listener;
        },
      };
      node.classList = { add: (name: string) => node.classes.add(name) };
      made.push(node);
      return node;
    };
    const previous = (globalThis as any).document;
    (globalThis as any).document = { createElement: element };
    try {
      const ui = createImageAssetsUiWithHost({
        store: { mediaUrl: (path: string) => 'url:' + path },
      } as any);
      const node: any = {
        id: 'assets',
        type: 'image-assets',
        imageAssetsInfo: {
          grid: { columns: 3 },
          items: ['ready', 'loading', 'gone'].map((name) => ({ name, assetPath: name + '.png' })),
        },
      };
      const states: Record<string, string | null | undefined> = {
        'ready.png': 'blob:ready',
        'loading.png': undefined,
        'gone.png': null,
      };
      ui.render(element() as any, node, (path) => states[path]);
      const images = made.filter((item) => 'alt' in item);
      expect(
        images.map((image) => [image.src || '', [...image.classes].join(), image.style.visibility])
      ).toEqual([
        ['blob:ready', '', undefined],
        [expect.stringMatching(/^data:image\/gif/), 'media-loading', undefined],
        ['', '', 'hidden'],
      ]);
      images[0].error();
      expect(images[0].style.visibility).toBe('hidden');
      expect(made.map((item) => item.textContent)).toEqual(
        expect.arrayContaining(['图片丢失：ready', '图片丢失：gone'])
      );
      // Hosts without the resolver keep the old direct URLs.
      made.length = 0;
      ui.render(element() as any, node);
      expect(made.filter((item) => 'alt' in item).map((image) => image.src)).toEqual([
        'url:ready.png',
        'url:loading.png',
        'url:gone.png',
      ]);
    } finally {
      (globalThis as any).document = previous;
    }
  });

  test('an unreadable image never changes imageInfo or gets a thumbhash', () => {
    const page = mediaRuntime({ mediaUrl: (path: string) => path }, []);
    const broken: any = card('broken', 0, { imageInfo: { width: 1024, height: 1024 } });
    page.env.document.nodes.push(broken);
    page.missingMedia.add(broken.assetPath);
    const failed = {
      tagName: 'IMG',
      naturalWidth: 1,
      naturalHeight: 1,
      dataset: { mediaFailed: '1' },
      addEventListener() {},
      classList: { add() {}, remove() {}, contains: () => false },
      style: { setProperty() {}, removeProperty() {} },
    };
    page.call('canvasMediaDecoded', failed, broken);
    const previous = (globalThis as any).document;
    (globalThis as any).document = { createElement: () => ({ hidden: false, textContent: '' }) };
    try {
      renderImageInfo({ querySelector: () => failed, append() {} } as any, undefined, broken);
    } finally {
      (globalThis as any).document = previous;
    }
    expect(broken.imageInfo).toEqual({ width: 1024, height: 1024 });
    expect(page.seq).toBe(0);
    expect(page.decodedMedia.has(broken.assetPath)).toBe(false);
    expect(page.env.markDirty).not.toHaveBeenCalled();
    expect(script).toContain(
      "world.addEventListener('error', function (event) { const element = event.target; if (element && element.tagName === 'IMG' && element.dataset) element.dataset.mediaFailed = '1'; }, true);"
    );
    expect(script).toContain("else if (mediaMissing(node)) img.dataset.mediaFailed = '1';");
  });

  test('keeps a known size label through placeholder and pending image redraws', () => {
    const node = card('known', 0, {
      width: 320,
      height: 320,
      imageInfo: { width: 1024, height: 1024, thumbhash: 'known-hash' },
    });
    const labels: { textContent?: string; hidden?: boolean }[] = [];
    const listeners = new Map<string, () => void>();
    const image = {
      complete: false,
      naturalWidth: 1,
      naturalHeight: 1,
      dataset: { mediaPlaceholder: '1' } as Record<string, string>,
      addEventListener: (event: string, listener: () => void) => listeners.set(event, listener),
    };
    const target = {
      querySelector: () => image,
      append: (label: HTMLElement) => labels.push(label),
    };
    const original = globalThis.document;
    const onSize = jest.fn();
    globalThis.document = { createElement: () => ({}) } as unknown as Document;
    try {
      renderImageInfo(target as unknown as HTMLElement, undefined, node, onSize);
      expect(listeners.size).toBe(0);
      delete image.dataset.mediaPlaceholder;
      renderImageInfo(target as unknown as HTMLElement, undefined, node, onSize);
      expect(labels.map(({ textContent, hidden }) => [textContent, hidden])).toEqual([
        ['实际尺寸：1024 × 1024 · 1:1', false],
        ['实际尺寸：1024 × 1024 · 1:1', false],
      ]);
      expect(onSize).not.toHaveBeenCalled();
      image.complete = true;
      image.naturalWidth = image.naturalHeight = 1024;
      listeners.get('load')!();
      expect(node.imageInfo).toEqual({ width: 1024, height: 1024, thumbhash: 'known-hash' });
      expect(onSize).toHaveBeenCalledTimes(1);
      listeners.get('error')!();
      expect(labels[1].hidden).toBe(true);
    } finally {
      globalThis.document = original;
    }
  });

  test('an img error after size observation starts prevents later metadata writes', () => {
    const node = card('broken', 0, { imageInfo: { width: 1024, height: 1024 } });
    const listeners = new Map<string, () => void>();
    const img = {
      complete: false,
      naturalWidth: 1,
      naturalHeight: 1,
      dataset: {} as Record<string, string>,
      addEventListener: (event: string, listener: () => void) => listeners.set(event, listener),
    };
    const previous = (globalThis as any).document;
    (globalThis as any).document = { createElement: () => ({}) };
    const onSize = jest.fn();
    try {
      renderImageInfo({ querySelector: () => img, append() {} } as any, undefined, node, onSize);
      img.complete = true;
      img.dataset.mediaFailed = '1';
      listeners.get('load')!();
      expect(node.imageInfo).toEqual({ width: 1024, height: 1024 });
      expect(onSize).not.toHaveBeenCalled();
    } finally {
      (globalThis as any).document = previous;
    }
  });

  test('the page saves a pending thumbhash even though the content layout is unchanged', () => {
    expect(script).toContain(
      "if (submittedLayout === savedKey && !(typeof metadataSaveSeq !== 'undefined' && metadataSubmitted !== metadataSavedSeq)) {"
    );
    expect(script).toContain(
      '    startCanvasMediaLoad(token);\n    const cleanOnArrival = !dirty();'
    );
    expect(script).not.toContain('if (node.assetPath) await loadMedia(node.assetPath);');
    expect(html).toContain('.card img.media-loading {');
  });
});

describe('mirror sync renders do not keep saving', () => {
  function decodeRuntime() {
    const names = [
      'thumbhashKey',
      'attachThumbhash',
      'scheduleThumbhashSave',
      'canvasMediaDecoded',
    ];
    const start = script.indexOf('  var CANVAS_BLANK_IMAGE');
    const vars = script.slice(start, script.indexOf('\n  function scheduleMediaRender', start));
    const cache = script.slice(
      script.indexOf('  var thumbhashByImage'),
      script.indexOf('\n', script.indexOf('  var thumbhashByImage'))
    );
    const env = {
      nodes: [] as any[],
      markDirty: jest.fn(),
      computed: jest.fn(() => 'AAAAAAAAAA=='),
      deferDecode: false,
    };
    const body = [
      'let documentState = { id: "canvas", nodes: env.nodes }; const host = {}; const markDirty = env.markDirty; const missingMedia = new Set();',
      'var timers = new Map(); var timerId = 0;',
      'function setTimeout(run, delay) { if (!delay && !env.deferDecode) { run(); return 0; } timers.set(++timerId, run); return timerId; }',
      'function clearTimeout(id) { timers.delete(id); }',
      'function canvasThumbHashFromImage() { return env.computed(); }',
      vars,
      cache,
      ...names.map(pageFunction),
      'return { get seq() { return metadataSaveSeq; }, decode: canvasMediaDecoded, switchCanvas: function (id, nodes) { documentState = { id, nodes }; }, flush: function () { const due = Array.from(timers.values()); timers.clear(); due.forEach(function (run) { run(); }); } };',
    ].join('\n');
    const api = new Script('(function (env) {' + body + '})').runInNewContext({ Map, Set, Object })(
      env
    );
    return { api, env };
  }
  function image(width: number, height: number, placeholder = false) {
    const classes = new Set<string>();
    return {
      tagName: 'IMG',
      naturalWidth: width,
      naturalHeight: height,
      dataset: placeholder ? { mediaPlaceholder: '1' } : {},
      title: '',
      addEventListener() {},
      classList: {
        add: (name: string) => classes.add(name),
        remove: (name: string) => classes.delete(name),
        contains: (name: string) => classes.has(name),
      },
      style: { setProperty() {}, removeProperty() {} },
    };
  }
  const previous = (globalThis as any).document;
  beforeEach(() => {
    (globalThis as any).document = { createElement: () => ({ hidden: false, textContent: '' }) };
  });
  afterEach(() => {
    (globalThis as any).document = previous;
  });

  test('reopening a canvas schedules a save when a cached hash fills missing metadata', () => {
    const { api, env } = decodeRuntime();
    const node = {
      id: 'image',
      type: 'image',
      assetPath: 'assets/image/a.png',
      imageInfo: { width: 320, height: 240 },
    };
    const reopened = structuredClone(node);
    env.nodes.push(node);
    api.decode(image(320, 240), node);
    api.switchCanvas('other', []);
    api.flush();
    expect(env.markDirty).not.toHaveBeenCalled();

    api.switchCanvas('canvas', [reopened]);
    api.decode(image(320, 240), reopened);
    api.decode(image(320, 240), reopened);
    api.flush();
    expect(reopened.imageInfo).toMatchObject({ thumbhash: 'AAAAAAAAAA==' });
    expect(env.computed).toHaveBeenCalledTimes(1);
    expect(env.markDirty).toHaveBeenCalledTimes(1);
  });

  test('first decode backfills ThumbHash after the size listener writes metadata', () => {
    const { api, env } = decodeRuntime();
    env.deferDecode = true;
    const node: CanvasNode = {
      id: 'image',
      type: 'image',
      title: 'image',
      x: 0,
      y: 0,
      width: 320,
      height: 240,
      assetPath: 'assets/image/a.png',
    };
    const img = image(320, 240);
    env.nodes.push(node);
    api.decode(img, node);
    expect(env.computed).not.toHaveBeenCalled();
    renderImageInfo({ querySelector: () => img, append() {} } as any, undefined, node);
    api.flush();
    api.flush();
    expect(node.imageInfo).toEqual({ width: 320, height: 240, thumbhash: 'AAAAAAAAAA==' });
    expect(env.computed).toHaveBeenCalledTimes(1);
    expect(env.markDirty).toHaveBeenCalledTimes(1);
  });

  test('ten sync cycles over mirror cards save the thumbhash once and keep it', () => {
    const { api, env } = decodeRuntime();
    const cards = ['sprite-gen', 'ui-split', undefined].map((source, index) => ({
      id: 'card-' + index,
      type: 'image',
      x: index * 300,
      y: 0,
      width: 220,
      height: 206,
      assetPath: 'assets/image/card-' + index + '.png',
      imageInfo: { width: 320, height: 240 },
      ...(source ? { mirror: { source, key: 'k' + index } } : {}),
    }));
    env.nodes.push(...cards);
    // Each sync re-renders: a new <img> per card, the page's load handler runs first (capture),
    // then the card's size label reads the same pixels.
    for (let cycle = 0; cycle < 10; cycle++)
      for (const card of cards) {
        const img = image(320, 240);
        api.decode(img, card);
        renderImageInfo({ querySelector: () => img, append() {} } as any, undefined, card as any);
      }
    api.flush();
    expect(api.seq).toBe(1);
    expect(env.markDirty).toHaveBeenCalledTimes(1);
    expect(env.computed).toHaveBeenCalledTimes(3);
    for (const card of cards)
      expect(card.imageInfo).toEqual({ width: 320, height: 240, thumbhash: 'AAAAAAAAAA==' });
  });

  test('a loading placeholder is never measured and a real size change drops the old hash', () => {
    const card: any = {
      id: 'card',
      type: 'image',
      width: 220,
      height: 206,
      assetPath: 'a.png',
      imageInfo: { width: 320, height: 240, thumbhash: 'AAAAAAAAAA==' },
    };
    renderImageInfo(
      { querySelector: () => image(1, 1, true), append() {} } as any,
      undefined,
      card
    );
    expect(card.imageInfo).toEqual({ width: 320, height: 240, thumbhash: 'AAAAAAAAAA==' });
    renderImageInfo({ querySelector: () => image(640, 480), append() {} } as any, undefined, card);
    expect(card.imageInfo).toEqual({ width: 640, height: 480 });
  });
});
