import { Script } from 'node:vm';
import { getCanvasPageHtml } from '../page.js';
import { canvasEditorLayout } from '../../../../packages/maker-canvas/src/browser/editorLifecycle.js';
import { canvasGroupNodes } from '../../../../packages/maker-canvas/src/features/documentCommands.js';
import type { CanvasDocument } from '../../../../packages/maker-canvas/src/contracts.js';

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
  };
  call(name: string, ...args: unknown[]): any;
  tick(): Promise<void>;
  render: jest.Mock;
}

function runtime(host: Record<string, unknown>, document = doc()): Runtime {
  const names = [
    'hostGesture',
    'queueHostSync',
    'flushHostSync',
    'reportViewport',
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
    'const host = env.host; const board = env.board; const render = env.render;',
    'const groupQueue = null; const imageAssetsUi = null; const modelUi = null;',
    'function setError() {} function syncAllSprites() {} function loadMedia() {}',
    'function markDirty() { queueHostSync(); }',
    'function dirty() { return layout(documentState) !== savedKey; }',
    hookLines(),
    ...names.map(pageFunction),
    'const state = {',
    ...['documentState', 'past', 'future', 'drag', 'savedKey', 'fileBaseline', 'keptViewport'].map(
      (key) => `  get ${key}() { return ${key}; }, set ${key}(value) { ${key} = value; },`
    ),
    '  selected,',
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

test('without hooks the page keeps its own history and reports nothing', async () => {
  const page = runtime({});
  page.state.past.push(doc({ title: 'before' }));
  page.state.documentState.title = 'after';
  page.call('queueHostSync');
  await page.tick();
  expect(page.state.past).toHaveLength(1);
  expect(page.call('undoEdit')).toBe(true);
  expect(page.state.documentState.title).toBe('before');
  expect(page.state.future[0].title).toBe('after');
  expect(page.call('redoEdit')).toBe(true);
  expect(page.state.documentState.title).toBe('after');
  expect(page.call('undoEdit')).toBe(true);
  expect(page.call('undoEdit')).toBeUndefined();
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

test('applyExternalDocument keeps local view, selection and dragged boxes without echoing', async () => {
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
  page.state.drag = null;
  await page.tick();
  page.call('queueHostSync');
  await page.tick();
  expect(onDocumentChange).not.toHaveBeenCalled();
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
