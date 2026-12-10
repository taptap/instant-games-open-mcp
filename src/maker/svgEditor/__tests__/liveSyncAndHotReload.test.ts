import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { runMakerCli } from '../../cli/commands.js';
import { runSvgCli } from '../cli.js';
import { SvgCanvasFiles } from '../files.js';
import { runSvgCliForTest as cli } from '../cliTestHelper.js';
import {
  emptySvgCanvas,
  type SvgArtboardNode,
  type SvgAssemblyConfig,
  type SvgSandboxItem,
} from '../model.js';
import { handleStandaloneSvgEditorRoute } from '../routes.js';
import { MAKER_SVG_PLUGIN_PROTOCOL as protocol } from '../pluginProtocol.js';
import { apiJson, setStatus } from '../client/api.js';
import {
  mergeServerCanvasDoc,
  queueSave,
  refreshCanvasRevision,
} from '../client/canvasPersistence.js';
import {
  assemblyBaseByNode,
  assemblyDraftNodes,
  assemblyEditGenByNode,
  dirtyCanvasBaselines,
  dirtyCanvasConflicts,
  state,
} from '../client/editorState.js';
import { scheduleAssemblySave } from '../client/assembly.js';
import { createPluginHost } from '../client/pluginHost.js';
// @ts-expect-error pngjs does not ship declarations.
import pngjs from 'pngjs';

jest.mock('../client/api.js', () => ({
  apiJson: jest.fn(),
  setStatus: jest.fn(),
  showToast: jest.fn(),
}));
jest.mock('../client/editorState.js', () => ({
  assemblyBaseByNode: new Map(),
  assemblyDraftNodes: new Set(),
  assemblyEditGenByNode: new Map(),
  dirtyCanvasBaselines: new Map(),
  dirtyCanvasConflicts: new Map(),
  dirtyCanvasDrafts: new Map(),
  dirtyCanvasAssemblyDraftNodes: new Map(),
  selectedIds: new Set(),
  inlineCache: new Map(),
  state: {},
  setSingleSelection: jest.fn(),
  syncPrimarySelectedId: jest.fn(),
  redoStack: [],
  undoStack: [],
}));
jest.mock('../client/artboardView.js', () => ({}));
jest.mock('../client/camera.js', () => ({}));
jest.mock('../client/canvasMenu.js', () => ({ renderCanvasMenu: jest.fn() }));
jest.mock('../client/canvasSelection.js', () => ({
  syncUndoButtons: jest.fn(),
  pushAssemblyUndo: jest.fn(),
  registerAssemblyUndoCommitter: jest.fn(),
}));
jest.mock('../client/editorDom.js', () => ({}));
jest.mock('../client/editorView.js', () => ({ renderAll: jest.fn(), syncSelectionDom: jest.fn() }));
jest.mock('../client/stage.js', () => ({ pluginHost: { broadcast: jest.fn() } }));
jest.mock('../client/toolbar.js', () => ({}));
jest.mock('../client/inspector.js', () => ({}));
jest.mock('../client/controlsRuntime.js', () => ({}));
jest.mock('../client/customSelect.js', () => ({}));
jest.mock('../client/cardFeedback.js', () => ({
  createCardFeedback: () => ({ show: jest.fn(), dispose: jest.fn() }),
}));

const bundle = {
  id: 'review',
  name: 'Review',
  files: { 'index.html': '<p>Stage</p>', 'assets/main.js': '1;' },
};
const cleanups: Array<() => void> = [];

function useGlobal(name: string, value: unknown) {
  const original = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  cleanups.push(() => {
    if (original) Object.defineProperty(globalThis, name, original);
    else Reflect.deleteProperty(globalThis, name);
  });
}

function fixtureStore() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-svg-live-sync-'));
  const previousHome = process.env.TAPTAP_MAKER_HOME;
  process.env.TAPTAP_MAKER_HOME = root;
  cleanups.push(() => {
    fs.rmSync(root, { recursive: true, force: true });
    if (previousHome === undefined) delete process.env.TAPTAP_MAKER_HOME;
    else process.env.TAPTAP_MAKER_HOME = previousHome;
  });
  return {
    root,
    store: new SvgCanvasFiles({ mode: 'standalone', baseDir: path.join(root, 'svg-canvases') }),
  };
}

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
  jest.restoreAllMocks();
  jest.clearAllMocks();
  jest.useRealTimers();
  assemblyDraftNodes.clear();
  assemblyEditGenByNode.clear();
});

async function editableAssembly() {
  const { store } = fixtureStore();
  const canvas = await store.create('Assembly rebase');
  const source = await store.importSvgContent(canvas.id, {
    content: '<svg viewBox="0 0 32 32"><circle r="8"/></svg>',
  });
  const { document: base, node } = await store.createAssemblyArtboard(canvas.id, {
    width: 120,
    height: 120,
    parts: [{ id: 'source', sourceNodeId: source.node.id }],
  });
  const assembly = node.assembly!;
  const nodeFromDraft = () => state.doc!.nodes.find(({ id }) => id === node.id)!;
  const schedule = (width: number, immediate = false) =>
    scheduleAssemblySave(node.id, { ...nodeFromDraft().assembly!, width }, immediate);
  dirtyCanvasBaselines.set(canvas.id, base);
  assemblyBaseByNode.set(node.id, assembly);
  Object.assign(state, {
    doc: structuredClone(base),
    summaries: [],
    savingCount: 0,
    saveQueue: Promise.resolve(),
    layoutEditGen: 1,
    layoutDirty: false,
    hasDirtyLocalEdits: false,
    pendingRemoteRevision: 0,
    editorInfo: { storageHint: 'test' },
    historySeq: 0,
  });
  useGlobal('window', { setTimeout, clearTimeout });
  const update = (input: SvgAssemblyConfig & { expectedRevision?: number }) =>
    store.updateAssemblyArtboard(canvas.id, node.id, input);
  return { store, canvas, node, assembly, schedule, nodeFromDraft, update };
}

test('assembly debounce submits the rebased 130×160 dimensions and discards a superseded queued edit', async () => {
  jest.useFakeTimers();
  const { canvas, node, assembly, schedule, update, store } = await editableAssembly();
  const remote = await update({ ...assembly, height: 160 });
  const api = jest.mocked(apiJson).mockImplementation(async (_path, init) => {
    if (init?.method !== 'PUT') return { canvas: remote.document };
    const result = await update(JSON.parse(String(init.body)));
    return { canvas: result.document, node: result.node };
  });
  schedule(130);
  state.pendingRemoteRevision = remote.document.revision;
  await refreshCanvasRevision();
  expect(state.doc?.nodes.find(({ id }) => id === node.id)?.assembly).toMatchObject({
    width: 130,
    height: 160,
  });
  jest.advanceTimersByTime(220);
  await state.saveQueue;
  expect(JSON.parse(String(api.mock.calls.at(-1)?.[1]?.body))).toMatchObject({
    width: 130,
    height: 160,
  });
  expect(
    (await store.get(canvas.id)).nodes.find(({ id }) => id === node.id)?.assembly
  ).toMatchObject({ width: 130, height: 160 });

  schedule(135, true);
  schedule(145);
  await state.saveQueue;
  expect(api.mock.calls.filter(([, init]) => init?.method === 'PUT')).toHaveLength(1);
  jest.advanceTimersByTime(220);
  await state.saveQueue;
  expect(JSON.parse(String(api.mock.calls.at(-1)?.[1]?.body))).toMatchObject({
    width: 145,
    height: 160,
  });
});

test('confirming an assembly conflict clears it only after both writes succeed and preserves the draft on failure', async () => {
  const { store, canvas, node, assembly, update, schedule, nodeFromDraft } =
    await editableAssembly();
  const remote = await update({ ...assembly, width: 140, height: 160 });
  const putRoutes: string[] = [];
  let failAssembly = true;
  jest.mocked(apiJson).mockImplementation(async (route, init) => {
    if (init?.method !== 'PUT') return { canvas: remote.document };
    putRoutes.push(route);
    const input = JSON.parse(String(init.body));
    expect(dirtyCanvasConflicts.get(canvas.id)).toHaveLength(1);
    if (route.includes('/assemblies/')) {
      expect(input).toMatchObject({ width: 130, height: 160 });
      if (failAssembly) throw new Error('Temporary assembly save failure');
      const result = await update(input);
      return { canvas: result.document, node: result.node };
    }
    expect(input.nodes.find(({ id }: { id: string }) => id === node.id).assembly).toMatchObject({
      width: 140,
      height: 160,
    });
    return { canvas: await store.save(canvas.id, input) };
  });
  schedule(130);
  window.clearTimeout(state.assemblySaveTimer);
  state.pendingRemoteRevision = remote.document.revision;
  await refreshCanvasRevision();
  const confirm = async () => {
    const action = jest
      .mocked(setStatus)
      .mock.calls.filter(([, , candidate]) => candidate?.label === '确认保存合并稿')
      .at(-1)?.[2];
    expect(action).toBeDefined();
    action!.run();
    await state.saveQueue;
    await new Promise<void>((resolve) => setImmediate(resolve));
    await state.saveQueue;
    await new Promise<void>((resolve) => setImmediate(resolve));
  };
  await confirm();
  expect(putRoutes).toEqual([
    '/canvases/' + canvas.id,
    '/canvases/' + canvas.id + '/assemblies/' + node.id,
  ]);
  expect(dirtyCanvasConflicts.get(canvas.id)).toHaveLength(1);
  expect(nodeFromDraft().assembly).toMatchObject({ width: 130, height: 160 });
  failAssembly = false;
  await confirm();
  expect(dirtyCanvasConflicts.has(canvas.id)).toBe(false);
  expect(
    (await store.get(canvas.id)).nodes.find(({ id }) => id === node.id)?.assembly
  ).toMatchObject({ width: 130, height: 160 });
  state.pendingAssemblyFlush?.();
  await state.saveQueue;
});

test('rebinding a stage keeps the remote binding group on conflicts with the old plugin state', () => {
  const base = emptySvgCanvas('canvas', 'Stage');
  const stage: SvgSandboxItem = {
    type: 'sandbox',
    id: 'stage',
    width: 100,
    height: 80,
    x: 0,
    y: 0,
    spec: {
      schema: 1,
      sceneType: 'plugin-iframe',
      title: 'Stage',
      pluginId: 'plugin-a',
      pluginEntry: 'a.html',
      pluginState: { aValue: 1 },
    },
  };
  base.items = [stage];
  const changedState = { ...stage.spec, pluginState: { aValue: 2 } };
  const rebound = {
    ...stage.spec,
    pluginId: 'plugin-b',
    pluginEntry: 'b.html',
    pluginState: { bValue: 2 },
  };
  const detached = {
    ...stage.spec,
    sceneType: 'custom-url' as const,
    pluginId: undefined,
    pluginEntry: undefined,
    pluginState: undefined,
  };
  for (const [local, remote] of [
    [changedState, rebound],
    [rebound, changedState],
    [changedState, detached],
  ]) {
    const conflicts: NonNullable<
      NonNullable<Parameters<typeof mergeServerCanvasDoc>[3]>['conflictsOut']
    > = [];
    const result = mergeServerCanvasDoc(
      { ...base, items: [{ ...stage, spec: local }] },
      { ...base, revision: 2, items: [{ ...stage, spec: remote }] },
      true,
      { baseDoc: base, conflictsOut: conflicts }
    );
    expect(result.items![0]).toEqual({
      ...stage,
      spec:
        remote.sceneType === 'custom-url'
          ? { schema: 1, sceneType: 'custom-url', title: 'Stage' }
          : remote,
    });
    expect(conflicts).toEqual([
      expect.objectContaining({
        entityType: 'item',
        id: stage.id,
        kind: 'concurrent-field-edit',
        field: 'spec.pluginBinding',
      }),
    ]);
  }
});

test('versioned HTML and dependent resources keep the same bundle across pushes and expire together', async () => {
  const { store } = fixtureStore();
  const canvas = await store.create('Pinned startup');
  const publish = async (label: string) => {
    await store.savePlugin(canvas.id, {
      ...bundle,
      entry: 'ui/start.html',
      files: {
        'ui/start.html': '<script type="module" src="../main.mjs"></script>' + label,
        'main.mjs': 'import "./nested/child.mjs"; export const version = ' + JSON.stringify(label),
        'nested/child.mjs': 'export default ' + JSON.stringify(label),
      },
    });
    return (await store.get(canvas.id)).pluginVersions!.review;
  };
  const first = await publish('first');
  const server = http.createServer((request, response) => {
    const pathname = new URL(request.url!, 'http://127.0.0.1').pathname;
    void handleStandaloneSvgEditorRoute({ request, response, pathname, method: request.method! })
      .then((handled) => {
        if (!handled) response.writeHead(404).end();
      })
      .catch(() => response.writeHead(500).end());
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('missing server address');
    const root =
      'http://127.0.0.1:' +
      address.port +
      '/api/svg-editor/canvases/' +
      canvas.id +
      '/plugins/review';
    const html = await fetch(root + '/ui/start.html?v=' + first);
    expect(html.headers.get('x-maker-plugin-version')).toBe(first);
    const base = (await html.text()).match(/<base href="([^"]+)"/)?.[1];
    expect(base).toContain('/.versions/' + first + '/ui/');
    const moduleUrl = new URL('../main.mjs', new URL(base!, root));
    await publish('second');
    expect(await (await fetch(moduleUrl)).text()).toContain('"first"');
    await publish('third');
    expect(await (await fetch(new URL('./nested/child.mjs', moduleUrl))).text()).toContain(
      '"first"'
    );
    const latest = await publish('fourth');
    const expired = await fetch(moduleUrl);
    expect(expired.status).toBe(409);
    await expect(expired.json()).resolves.toMatchObject({
      code: 'PLUGIN_VERSION_MISMATCH',
      details: { bundleVersion: latest },
    });
    expect((await fetch(root + '/main.mjs?v=')).status).toBe(409);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('plugin copy increments the revision and a stale layout PUT rebases and retains the server version map', async () => {
  const { store } = fixtureStore();
  const source = await store.create('Source');
  await store.savePlugin(source.id, bundle);
  const target = await store.create('Target');
  await store.copyPluginFromCanvas(source.id, bundle.id, target.id);
  const copied = await store.get(target.id);
  expect(copied.revision).toBe(target.revision + 1);
  expect(copied.pluginVersions?.review).toMatch(/^[a-f0-9]{12}$/);
  dirtyCanvasBaselines.set(target.id, target);
  Object.assign(state, {
    doc: { ...target, title: 'Local draft' },
    summaries: [],
    saveQueue: Promise.resolve(),
    savingCount: 0,
    pendingRemoteRevision: 0,
    layoutEditGen: 1,
    editorInfo: { storageHint: 'test' },
  });
  const api = jest.mocked(apiJson).mockImplementation(async (_path, init) => {
    if (init?.method !== 'PUT') return { canvas: await store.get(target.id) };
    return { canvas: await store.save(target.id, JSON.parse(String(init.body))) };
  });
  await expect(queueSave()).resolves.toBe(true);
  expect(api.mock.calls.map(([, init]) => init?.method ?? 'GET')).toEqual(['PUT', 'GET', 'PUT']);
  expect(state.doc).toMatchObject({
    title: 'Local draft',
    pluginVersions: copied.pluginVersions,
    revision: copied.revision + 1,
  });
});

test('sandbox and assembly drafts retain remote fields and require confirmation on a same-field conflict', async () => {
  const { store } = fixtureStore();
  const initial = await store.create('Merge');
  const svg = await store.importSvgContent(initial.id, {
    content: '<svg viewBox="0 0 32 32"><circle r="8"/></svg>',
  });
  const { node } = await store.createAssemblyArtboard(initial.id, {
    width: 120,
    height: 120,
    parts: [{ id: 'source', sourceNodeId: svg.node.id }],
  });
  await store.savePlugin(initial.id, bundle, { bindStage: {} });
  const base = await store.get(initial.id);
  const stage = base.items![0];
  if (stage.type !== 'sandbox') throw new Error('missing stage');
  stage.spec.pluginState = { knobs: { shared: 0, left: 0, right: 0 } };
  const local = structuredClone(base);
  const latest = structuredClone(base);
  latest.revision++;
  const localStage = local.items![0];
  const remoteStage = latest.items![0];
  if (localStage.type !== 'sandbox' || remoteStage.type !== 'sandbox')
    throw new Error('missing stage');
  localStage.spec.title = 'Local title';
  localStage.spec.pluginState = { knobs: { shared: 1, left: 1, right: 0 } };
  remoteStage.spec.pluginEntry = 'new.html';
  remoteStage.spec.pluginState = { knobs: { shared: 2, left: 0, right: 2 } };
  local.nodes.find(({ id }) => id === node.id)!.assembly!.width = 130;
  latest.nodes.find(({ id }) => id === node.id)!.assembly!.width = 140;
  latest.nodes.find(({ id }) => id === node.id)!.assembly!.height = 160;
  const conflicts: NonNullable<Parameters<typeof mergeServerCanvasDoc>[3]>['conflictsOut'] = [];
  const merged = mergeServerCanvasDoc(local, latest, true, {
    baseDoc: base,
    draftAssemblyNodeIds: new Set([node.id]),
    conflictsOut: conflicts,
  });
  expect(merged.items![0]).toMatchObject({
    spec: {
      title: 'Local title',
      pluginEntry: 'new.html',
      pluginState: { knobs: { shared: 1, left: 1, right: 2 } },
    },
  });
  expect(merged.nodes.find(({ id }) => id === node.id)!.assembly).toMatchObject({
    width: 130,
    height: 160,
  });
  expect(conflicts.map((conflict) => 'field' in conflict && conflict.field)).toEqual([
    'assembly.width',
    'spec.pluginState.knobs.shared',
  ]);
  Object.assign(state, {
    doc: local,
    summaries: [],
    savingCount: 0,
    layoutDirty: true,
    hasDirtyLocalEdits: true,
    pendingRemoteRevision: latest.revision,
  });
  dirtyCanvasBaselines.set(base.id, base);
  const api = jest.mocked(apiJson).mockResolvedValueOnce({ canvas: latest });
  await refreshCanvasRevision();
  await expect(queueSave()).resolves.toBe(false);
  expect(dirtyCanvasConflicts.get(base.id)).toHaveLength(1);
  expect(api).toHaveBeenCalledTimes(1);
  expect(setStatus).toHaveBeenCalledWith(
    expect.stringContaining('spec.pluginState.knobs.shared'),
    'error',
    expect.objectContaining({ label: '确认保存合并稿' })
  );
});

test('bundle versions are deterministic, server-owned and follow stage deletion and restore', async () => {
  const { store } = fixtureStore();
  const initial = await store.create('Stage');
  await store.savePlugin(initial.id, bundle, { bindStage: {} });
  const installed = await store.get(initial.id);
  const version = installed.pluginVersions?.review;
  expect(version).toMatch(/^[0-9a-f]{12}$/);
  await store.savePlugin(initial.id, {
    ...bundle,
    files: Object.fromEntries(Object.entries(bundle.files).reverse()),
  });
  const ordered = await store.get(initial.id);
  expect(ordered.pluginVersions?.review).toBe(version);

  const forged = { ...ordered, pluginVersions: { review: 'aaaaaaaaaaaa' } };
  const saved = await store.save(initial.id, forged);
  expect(saved.pluginVersions?.review).toBe(version);
  const removed = await store.save(initial.id, { ...saved, items: [] });
  expect(removed.pluginVersions?.review).toBeUndefined();
  const restored = await store.save(initial.id, { ...removed, items: saved.items });
  expect(restored.pluginVersions?.review).toBe(version);
  await store.savePlugin(initial.id, {
    ...bundle,
    files: { ...bundle.files, 'assets/main.js': '2;' },
  });
  expect((await store.get(initial.id)).pluginVersions?.review).not.toBe(version);
  await store.deletePlugin(initial.id, 'review');
  expect((await store.get(initial.id)).pluginVersions?.review).toBeUndefined();
});

test('remote changes rebase over a dirty layout and zoom while focused text temporarily defers', async () => {
  const { store } = fixtureStore();
  const canvas = await store.create('Live');
  const { document: base, node } = await store.importSvgContent(canvas.id, {
    content: '<svg viewBox="0 0 32 32"><circle r="8"/></svg>',
  });
  const activeElement = { closest: jest.fn().mockReturnValue({}) };
  useGlobal('document', { activeElement });
  const nextNode = { ...node, id: 'new-svg', x: 50 };
  const next = {
    ...base,
    revision: base.revision + 1,
    nodes: [{ ...node, contentHash: 'new' }, nextNode],
    pluginVersions: { review: '123456789abc' },
  };
  dirtyCanvasBaselines.set(base.id, base);
  Object.assign(state, {
    doc: { ...base, nodes: [{ ...node, x: 999 }] },
    summaries: [],
    layoutDirty: true,
    hasDirtyLocalEdits: true,
    wheelFrozen: true,
    pendingRemoteRevision: next.revision,
    canvasNavGen: 1,
  });
  const request = jest.mocked(apiJson).mockResolvedValue({ canvas: next });
  await refreshCanvasRevision();
  expect(request).not.toHaveBeenCalled();
  activeElement.closest.mockReturnValue(null);
  await refreshCanvasRevision();
  expect(state.doc?.nodes[0]).toMatchObject({ x: 999, contentHash: 'new' });
  expect(state.doc?.nodes[1]).toEqual(nextNode);
  expect(state.doc?.pluginVersions).toEqual(next.pluginVersions);
  expect(state.layoutDirty).toBe(true);
  expect(state.pendingRemoteRevision).toBe(0);
});

class ElementFixture extends EventTarget {
  readonly dataset: Record<string, string> = {};
  readonly style: Record<string, string> = {};
  readonly contentWindow = {};
  private readonly elements = new Map<string, ElementFixture>();
  hidden = true;
  src = '';
  isConnected = true;
  querySelector(selector: string) {
    const node = this.elements.get(selector) ?? new ElementFixture();
    this.elements.set(selector, node);
    return node;
  }
  setAttribute() {}
  removeAttribute() {}
  focus() {}
  append() {}
  replaceChildren() {}
  remove() {
    this.isConnected = false;
  }
}

test('authorized iframe hands state to the newest bundle, validates feedback, and recovers from a stale startup', async () => {
  jest.useFakeTimers();
  const frames: ElementFixture[] = [];
  const window = Object.assign(new EventTarget(), { setTimeout, clearTimeout });
  useGlobal('window', window);
  useGlobal('location', { href: 'http://127.0.0.1:61201/svg-editor' });
  useGlobal('HTMLElement', ElementFixture);
  useGlobal(
    'document',
    Object.assign(new EventTarget(), {
      documentElement: new ElementFixture(),
      createElement: (tag: string) => {
        const el = new ElementFixture();
        if (tag === 'iframe') frames.push(el);
        return el;
      },
    })
  );
  const doc = emptySvgCanvas('c1', 'Canvas');
  doc.items = [
    {
      id: 'stage',
      type: 'sandbox',
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      spec: {
        schema: 1,
        title: 'QA',
        sceneType: 'plugin-iframe',
        pluginId: 'review',
        autoPlay: false,
      },
    },
  ];
  doc.nodes = [
    {
      id: 'board-a',
      type: 'svg',
      title: 'Bound',
      width: 100,
      height: 100,
      contentHash: 'first',
      mutationRevision: 1,
    },
  ] as SvgArtboardNode[];
  const stage = doc.items[0];
  if (stage.type !== 'sandbox') throw new Error('Missing test stage');
  const flush = async () => {
    for (let i = 0; i < 8; i++) await Promise.resolve();
  };
  useGlobal(
    'fetch',
    jest.fn(async () => ({
      ok: true,
      headers: new Headers({ etag: '"' + doc.nodes[0].contentHash + '"' }),
      text: async () => '<svg/>',
    }))
  );
  const confirmWriteback = jest.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
  const writeback = jest.fn(async () => 3);
  doc.pluginVersions = { review: '000000000001' };
  const toast = jest.fn();
  const host = createPluginHost({
    canvas: new ElementFixture() as unknown as HTMLElement,
    apiBase: '/api/svg-editor',
    getDocument: () => doc,
    rawSvgUrl: () => '',
    confirmWriteback,
    writeback,
    listPlugins: async () => [],
    update: jest.fn(),
    guide: jest.fn(),
    toast,
  });
  const handshake = (frame: ElementFixture) => {
    const port = {
      onmessage: null as ((event: { data: unknown }) => void) | null,
      postMessage: jest.fn(),
      close: jest.fn(),
    };
    const launchToken = new URLSearchParams(new URL(frame.src).hash.slice(1)).get('makerLaunch');
    window.dispatchEvent(
      Object.assign(new Event('message'), {
        origin: 'null',
        source: frame.contentWindow,
        ports: [port],
        data: { protocol, stageId: 'stage', type: 'maker:ready', launchToken },
      })
    );
    return port;
  };
  host.openModal('stage');
  const old = handshake(frames[0]);
  const pin = jest.fn();
  const knobs = jest.fn();
  window.addEventListener('maker-stage-pin-feedback', pin);
  window.addEventListener('maker-stage-knobs-commit', knobs);
  const send = (type: string, fields: object) =>
    old.onmessage?.({ data: { protocol, stageId: 'stage', type, ...fields } });
  expect(old.postMessage).toHaveBeenCalledWith(
    expect.objectContaining({
      type: 'maker:init',
      hostCapabilities: expect.arrayContaining(['board-spec-v1', 'incremental-node-updates']),
      artboards: [
        expect.objectContaining({ id: 'board-a', contentHash: 'first', mutationRevision: 1 }),
      ],
    })
  );
  expect(old.postMessage).toHaveBeenCalledWith(
    expect.objectContaining({ type: 'maker:lifecycle', active: true })
  );
  old.postMessage.mockClear();
  doc.nodes[0] = { ...doc.nodes[0], contentHash: 'next', mutationRevision: 2 };
  host.broadcast();
  expect(old.postMessage).toHaveBeenCalledWith(
    expect.objectContaining({
      type: 'maker:node-updated',
      nodeId: 'board-a',
      changed: ['svg'],
      contentHash: 'next',
    })
  );
  send('maker:request-svg', { nodeId: 'board-a', requestId: 'read' });
  await flush();
  expect(old.postMessage).toHaveBeenCalledWith(
    expect.objectContaining({ type: 'maker:svg-response', ok: true, mutationRevision: 2 })
  );
  const edit = {
    nodeId: 'board-a',
    expectedMutationRevision: 2,
    anchors: [{ layerId: 'body', point: [2, 3] }],
  };
  for (const [id, version] of [
    ['missing', { expectedMutationRevision: undefined }],
    ['stale-revision', { expectedMutationRevision: 1 }],
    ['stale-hash', { expectedContentHash: 'a'.repeat(64) }],
  ] as const) {
    send('maker:commit-board-anchors', { ...edit, ...version, requestId: id });
    expect(old.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'maker:writeback-result',
        requestId: id,
        ok: false,
        error: expect.any(String),
      })
    );
  }
  send('maker:commit-board-anchors', { ...edit, nodeId: 'other', requestId: 'forbidden' });
  expect(confirmWriteback).not.toHaveBeenCalled();
  send('maker:commit-board-anchors', { ...edit, requestId: 'cancel' });
  await Promise.resolve();
  expect(writeback).not.toHaveBeenCalled();
  expect(old.postMessage).toHaveBeenCalledWith(
    expect.objectContaining({
      type: 'maker:writeback-result',
      requestId: 'cancel',
      cancelled: true,
    })
  );
  send('maker:commit-board-anchors', { ...edit, requestId: 'accept' });
  await Promise.resolve();
  await Promise.resolve();
  expect(writeback).toHaveBeenCalledWith(
    expect.objectContaining({
      nodeId: 'board-a',
      version: {
        expectedMutationRevision: 2,
        expectedContentHash: 'next',
        expectedPluginId: 'review',
        expectedBundleVersion: '000000000001',
      },
    })
  );
  expect(old.postMessage).toHaveBeenCalledWith(
    expect.objectContaining({
      type: 'maker:writeback-result',
      requestId: 'accept',
      ok: true,
      mutationRevision: 3,
    })
  );
  for (const [id, drift, restore] of [
    [
      'plugin',
      () => {
        stage.spec.pluginId = 'other';
      },
      () => {
        stage.spec.pluginId = 'review';
      },
    ],
    [
      'version',
      () => {
        doc.pluginVersions!.review = '000000000002';
      },
      () => {
        doc.pluginVersions!.review = '000000000001';
      },
    ],
    [
      'binding',
      () => {
        stage.spec.boundNodeIds = [];
      },
      () => {
        delete stage.spec.boundNodeIds;
      },
    ],
    [
      'revision',
      () => {
        doc.nodes[0].mutationRevision = 3;
      },
      () => {
        doc.nodes[0].mutationRevision = 2;
      },
    ],
    [
      'hash',
      () => {
        doc.nodes[0].contentHash = 'changed';
      },
      () => {
        doc.nodes[0].contentHash = 'next';
      },
    ],
  ] as const) {
    let confirm!: (accepted: boolean) => void;
    confirmWriteback.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          confirm = resolve;
        })
    );
    send('maker:patch-board-meta', { ...edit, patch: { tags: ['sample'] }, requestId: id });
    drift();
    confirm(true);
    await flush();
    expect(writeback).toHaveBeenCalledTimes(1);
    expect(old.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'maker:writeback-result',
        requestId: id,
        ok: false,
        error: expect.any(String),
      })
    );
    restore();
  }
  send('maker:pin-feedback', { canvasId: 'spoofed', xPct: 0.25, targetId: 'body' });
  send('maker:knobs-commit', { params: { speed: 2 } });
  const cycle: Record<string, unknown> = {};
  cycle.self = cycle;
  send('maker:knobs-commit', { params: { invalid: BigInt(1) } });
  send('maker:pin-feedback', { animState: cycle });
  send('maker:pin-feedback', { note: '中'.repeat(12_000) });
  expect(pin).toHaveBeenCalledTimes(1);
  expect(knobs).toHaveBeenCalledTimes(1);
  expect(toast).toHaveBeenCalledTimes(3);
  expect(toast).toHaveBeenCalledWith(expect.stringContaining('32 KiB'), 'error');
  expect(pin).toHaveBeenCalledWith(
    expect.objectContaining({
      detail: expect.objectContaining({
        canvasId: 'c1',
        stageId: 'stage',
        pluginId: 'review',
        title: 'QA',
        xPct: 0.25,
        targetId: 'body',
      }),
    })
  );
  expect(knobs).toHaveBeenCalledWith(
    expect.objectContaining({ detail: expect.objectContaining({ params: { speed: 2 } }) })
  );
  doc.pluginVersions.review = '000000000002';
  host.broadcast();
  expect(old.postMessage).toHaveBeenCalledWith(
    expect.objectContaining({ type: 'maker:prepare-reload', nextBundleVersion: '000000000002' })
  );
  doc.pluginVersions.review = '000000000003';
  host.broadcast();
  expect(frames).toHaveLength(1);
  send('maker:state-snapshot', { state: { time: 750, zoom: 2 } });
  expect(old.close).toHaveBeenCalledTimes(1);
  expect(new URL(frames[1].src).searchParams.get('v')).toBe('000000000003');
  const updated = handshake(frames[1]);
  expect(updated.postMessage).toHaveBeenCalledWith(
    expect.objectContaining({
      type: 'maker:init',
      bundleVersion: '000000000003',
      hotReloadState: { time: 750, zoom: 2 },
    })
  );
  doc.pluginVersions.review = '000000000004';
  host.broadcast();
  jest.advanceTimersByTime(179);
  expect(frames).toHaveLength(2);
  jest.advanceTimersByTime(1);
  expect(frames).toHaveLength(3);
  const request = jest.fn().mockResolvedValue(new Response(null, { status: 409 }));
  useGlobal('fetch', request);
  const mismatch = jest.fn(() => {
    doc.pluginVersions!.review = '000000000005';
    host.syncWindow();
  });
  window.addEventListener('maker-stage-plugin-version-mismatch', mismatch);
  frames[2].dispatchEvent(new Event('load'));
  await Promise.resolve();
  expect(request).toHaveBeenCalledWith(
    expect.stringContaining('/.versions/000000000004/'),
    expect.objectContaining({ method: 'HEAD' })
  );
  expect(mismatch).toHaveBeenCalledTimes(1);
  expect(new URL(frames[3].src).searchParams.get('v')).toBe('000000000005');
  const finalPort = handshake(frames[3]);
  useGlobal(
    'fetch',
    jest.fn(async () => ({
      ok: true,
      headers: new Headers({ etag: '"next"' }),
      text: async () => '<svg/>',
    }))
  );
  const sendFinal = (type: string, fields: object) =>
    finalPort.onmessage?.({ data: { protocol, stageId: 'stage', type, ...fields } });
  sendFinal('maker:request-svg', { nodeId: 'board-a', requestId: 'last-read' });
  await flush();
  let confirm!: (accepted: boolean) => void;
  confirmWriteback.mockImplementationOnce(
    () =>
      new Promise<boolean>((resolve) => {
        confirm = resolve;
      })
  );
  sendFinal('maker:commit-board-anchors', { ...edit, requestId: 'closed' });
  host.closeModal(false);
  confirm(true);
  await flush();
  expect(writeback).toHaveBeenCalledTimes(1);
  expect(finalPort.postMessage).toHaveBeenCalledWith(
    expect.objectContaining({
      type: 'maker:writeback-result',
      requestId: 'closed',
      ok: false,
      error: expect.any(String),
    })
  );
});

test('plugin watch pushes nested saves at the latest revision and exits on signal', async () => {
  const { root, store } = fixtureStore();
  const canvas = await store.create('Watch');
  const dir = path.join(root, 'plugin');
  const nested = path.join(dir, 'assets');
  fs.mkdirSync(nested, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), 'stage');
  const file = path.join(nested, 'main.js');
  fs.writeFileSync(file, '0');
  const lines: Array<{ event: string; revision?: number }> = [];
  jest.spyOn(process.stdout, 'write').mockImplementation((value) => {
    lines.push(JSON.parse(String(value)));
    return true;
  });
  const watch = runSvgCli(
    'plugin',
    { standalone: true, canvas_id: canvas.id, dir, bind_stage: true },
    ['watch']
  );
  const waitForPushes = async (count: number) => {
    for (let i = 0; i < 100 && lines.filter((line) => line.event === 'pushed').length < count; i++)
      await delay(25);
    expect(lines.filter((line) => line.event === 'pushed')).toHaveLength(count);
  };
  try {
    await waitForPushes(1);
    const prior = await store.get(canvas.id);
    await store.save(canvas.id, { ...prior, title: 'Concurrent edit' });
    fs.writeFileSync(file, '1');
    fs.writeFileSync(file, '2');
    fs.writeFileSync(path.join(nested, '.scratch.js'), 'ignored');
    await waitForPushes(2);
    expect(lines[2]).toMatchObject({ event: 'pushed', revision: prior.revision + 2 });
    expect(
      (await store.readPluginFile(canvas.id, 'plugin', 'assets/main.js')).content.toString()
    ).toBe('2');
    expect((await store.get(canvas.id)).title).toBe('Concurrent edit');
    const replacement = path.join(root, 'replacement');
    fs.mkdirSync(path.join(replacement, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(replacement, 'index.html'), 'replacement');
    fs.writeFileSync(path.join(replacement, 'assets', 'main.js'), '3');
    fs.renameSync(dir, path.join(root, 'original'));
    fs.renameSync(replacement, dir);
    await waitForPushes(3);
    fs.writeFileSync(file, '4');
    await waitForPushes(4);
    expect(
      (await store.readPluginFile(canvas.id, 'plugin', 'assets/main.js')).content.toString()
    ).toBe('4');
  } finally {
    process.emit('SIGTERM');
    await watch;
  }
  expect(lines.at(-1)).toMatchObject({ event: 'stopped' });
});

const edge = path.join(
  process.env['ProgramFiles(x86)'] ?? '',
  'Microsoft/Edge/Application/msedge.exe'
);
const browserTest = fs.existsSync(process.env.TAPTAP_MAKER_SVG_BROWSER ?? edge) ? test : test.skip;
test.each([true, false])(
  'clip review targets the correct track scope (explicit clip: %s)',
  async (explicit) => {
    const { store } = fixtureStore();
    const canvas = await store.create('Clip review');
    const spec = (idle: number, run: number) => ({
      schema: 1,
      controls: [],
      timeline: {
        animations: [
          { id: 'idle', value: idle },
          { id: 'run', value: run },
        ].map(({ id, value }) => ({
          id,
          label: id,
          durationMs: 300,
          tracks: [
            {
              id: 'fade',
              kind: 'appearance',
              property: 'opacity',
              targetId: 'dot',
              keys: [
                { atMs: 0, value: 1 },
                { atMs: 300, value },
              ],
            },
          ],
        })),
      },
    });
    const { document, node } = await store.importSvgContent(canvas.id, {
      content: '<svg viewBox="0 0 32 32"><circle id="dot" r="8"/></svg>',
      spec: spec(0.5, 0.5),
    });
    const reviewId = 'clip_review';
    const saved = await store.save(canvas.id, {
      ...document,
      items: [
        {
          id: reviewId,
          type: 'stamp',
          stampId: 'revise',
          label: 'Review',
          x: 0,
          y: 0,
          width: 80,
          height: 30,
          review: {
            targetNodeId: node.id,
            mode: 'in-place',
            status: 'open',
            round: 1,
            timelineTarget: {
              trackIds: ['fade'],
              ...(explicit
                ? { animationId: 'run', animationLabel: '   ' + '奔'.repeat(82) + '   ' }
                : {}),
            },
          },
        },
      ],
    });
    if (explicit)
      expect((await store.get(canvas.id)).items![0]).toMatchObject({
        review: { timelineTarget: { animationId: 'run', animationLabel: '奔'.repeat(80) } },
      });
    const args = [
      'svg',
      'update',
      '--standalone',
      '--canvas-id',
      canvas.id,
      '--node-id',
      node.id,
      '--review-id',
      reviewId,
      '--expected-revision',
      String(saved.revision),
      '--json',
    ];
    await expect(
      cli([...args, '--spec', JSON.stringify(spec(explicit ? 0.25 : 0.5, 0.5))])
    ).resolves.toMatchObject({ ok: false, code: 'TIMELINE_REVIEW_TRACKS_UNCHANGED' });
    await expect(cli([...args, '--spec', JSON.stringify(spec(0.5, 0.25))])).resolves.toMatchObject({
      ok: true,
    });
  }
);

browserTest(
  'failed image-card insertion removes only the new snapshot and leaves the output path retryable',
  async () => {
    const { root, store } = fixtureStore();
    const canvas = await store.create('Snapshots');
    const { node } = await store.importSvgContent(canvas.id, {
      content: '<svg viewBox="0 0 32 32"><circle r="8"/></svg>',
    });
    const outputPath = path.join(root, 'retry.png');
    const push = jest.spyOn(store, 'pushImage').mockRejectedValueOnce(new Error('Image slot full'));
    const options = { width: 16, outputPath, pushAsImageCard: true };
    await expect(store.snapshotDiff(canvas.id, node.id, options)).rejects.toThrow(
      'Image slot full'
    );
    expect(fs.existsSync(outputPath)).toBe(false);
    expect(push).toHaveBeenCalledTimes(1);
    await expect(store.snapshotDiff(canvas.id, node.id, options)).resolves.toMatchObject({
      outputPath,
      item: { type: 'image' },
    });
  },
  15_000
);

browserTest(
  'snapshot-diff samples SVG motion, crops both rows and persists an image card',
  async () => {
    const { root, store } = fixtureStore();
    const canvas = await store.create('Snapshots');
    const { node: first } = await store.importSvgContent(canvas.id, {
      content:
        '<svg viewBox="0 0 40 40"><rect width="20" height="40" fill="red"><animate attributeName="x" from="0" to="20" dur="1s" fill="freeze"/></rect></svg>',
    });
    const { node: second } = await store.importSvgContent(canvas.id, {
      content: '<svg viewBox="0 0 40 40"><rect width="40" height="40" fill="blue"/></svg>',
    });
    const output = path.join(root, 'comparison.png');
    const args = [
      'svg',
      'snapshot-diff',
      '--standalone',
      '--canvas-id',
      canvas.id,
      '--node-id',
      first.id,
      '--compare-node-id',
      second.id,
      '--crop',
      '{"x":0.5,"y":0,"width":0.5,"height":1}',
      '--width',
      '20',
      '--output-path',
      output,
      '--push-as-image-card=true',
      '--json',
    ];
    const result = await cli([...args, '--times-ms', '0,1000']);
    expect(result).toMatchObject({
      ok: true,
      width: 40,
      height: 80,
      outputPath: output,
      item: { type: 'image', status: 'ready' },
    });
    const png = pngjs.PNG.sync.read(fs.readFileSync(output));
    const rgba = (x: number, y: number) => [
      ...png.data.subarray((y * png.width + x) * 4, (y * png.width + x + 1) * 4),
    ];
    expect(rgba(10, 20)).toEqual([0, 0, 0, 0]);
    expect(rgba(30, 20)).toEqual([255, 0, 0, 255]);
    expect(rgba(10, 60)).toEqual([0, 0, 255, 255]);
    expect((await store.get(canvas.id)).items).toHaveLength(1);
    await expect(cli([...args, '--times-ms', '0,1000'])).resolves.toMatchObject({
      ok: false,
      code: 'OUTPUT_EXISTS',
    });
    await expect(
      cli([...args, '--times-ms', JSON.stringify(Array(9).fill(0))])
    ).resolves.toMatchObject({ ok: false, code: 'INVALID_ARGS' });

    const cliOutput = path.join(root, 'single-row.png');
    const stdout = jest.spyOn(process.stdout, 'write').mockReturnValue(true);
    await runMakerCli([
      'svg',
      'snapshot-diff',
      '--standalone',
      '--canvas-id',
      canvas.id,
      '--node-id',
      first.id,
      '--times-ms',
      '0,1000',
      '--width',
      '20',
      '--output-path',
      cliOutput,
      '--push-as-image-card=false',
      '--json',
    ]);
    expect(JSON.parse(String(stdout.mock.calls.at(-1)?.[0]))).toMatchObject({
      ok: true,
      width: 40,
      height: 20,
      outputPath: cliOutput,
    });
    expect((await store.get(canvas.id)).items).toHaveLength(1);
  },
  20_000
);
