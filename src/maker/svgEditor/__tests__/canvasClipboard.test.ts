import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { ConsoleProjects } from '../../console/projects.js';
import { SvgCanvasFiles } from '../files.js';
import type { SvgCanvasDocument } from '../model.js';
import { handleProjectSvgEditorRoute } from '../routes.js';

const svg = '<svg viewBox="0 0 44 44"><circle id="dot" r="8"/></svg>';
const png =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQAAAABJRU5ErkJggg==';
const videoBytes = Buffer.from('00000018667479706d703432000000006d70343269736f6d', 'hex');
const spec = { schema: 1, controls: [], timeline: { durationMs: 500, fps: 30 } };
const projectApi = '/api/projects/test-project/svg-editor';

async function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-svg-clipboard-'));
  execFileSync('git', ['init', '-q', root]);
  fs.writeFileSync(path.join(root, '.gitignore'), '.maker/\n');
  const store = new SvgCanvasFiles({ mode: 'project', projectRoot: root });
  const server = http.createServer((request, response) => {
    const pathname = new URL(request.url!, 'http://127.0.0.1').pathname;
    if (!pathname.startsWith(projectApi + '/')) return response.writeHead(404).end();
    void handleProjectSvgEditorRoute({
      request,
      response,
      method: request.method!,
      suffix: pathname.slice('/api/projects/test-project/'.length),
      key: 'test-project',
      registry: { resolve: () => ({ path: root }) } as unknown as ConsoleProjects,
    })
      .then((handled) => {
        if (!handled) response.writeHead(404).end();
      })
      .catch((error) => response.writeHead(500).end(JSON.stringify({ error: String(error) })));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Fixture server has no port');
  return {
    store,
    origin: 'http://127.0.0.1:' + address.port,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}

class PageEvents extends EventTarget {
  getSelection() {
    return null;
  }
}

function clipboardEvent(type: string, data: Partial<DataTransfer>) {
  return Object.assign(new Event(type, { cancelable: true }), { clipboardData: data });
}

function setGlobal(name: string, value: unknown) {
  const initial = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  return () => {
    if (initial) Object.defineProperty(globalThis, name, initial);
    else Reflect.deleteProperty(globalThis, name);
  };
}

function mountPage(doc: SvgCanvasDocument, origin: string, apiBase = projectApi) {
  const page = new PageEvents();
  const selectedIds = new Set<string>();
  const state = {
    doc: structuredClone(doc),
    editorInfo: { storageHint: 'test' },
    layoutDirty: false,
    savingCount: 0,
    saveQueue: Promise.resolve(),
    canvasClipboard: null,
    wholeCanvasClipboard: null,
    canvasNavGen: 0,
    lastCanvasClipboardToken: '',
    pendingRemoteRevision: 0,
    summaries: [],
    layoutEditGen: 0,
    hasDirtyLocalEdits: false,
  };
  const canvas = Object.assign(new EventTarget(), {
    hasAttribute: () => false,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
  });
  const api = async <T>(route: string, init?: RequestInit): Promise<T> => {
    const response = await fetch(origin + apiBase + route, init);
    const body = await response.json();
    if (!response.ok)
      throw Object.assign(new Error(body.error), { code: body.code, status: response.status });
    return body as T;
  };
  const toast = jest.fn();
  const localImport = jest.fn();
  const imageImport = jest.fn();
  let clipboard!: typeof import('../client/clipboardActions.js');
  let bind!: () => void;
  let systemCopy!: typeof import('../client/systemClipboard.js').systemCopyAction;
  jest.isolateModules(() => {
    for (const module of [
      'assembly',
      'canvasSettings',
      'controlsRuntime',
      'customSelect',
      'dialogs',
      'editorInput',
      'inspector',
      'navigation',
      'reviewWorkflow',
      'timelineDock',
      'toolbar',
      'videoInspector',
      'workbenchShell',
    ]) {
      jest.doMock('../client/' + module + '.js', () => ({}));
    }
    jest.doMock('../client/editorState.js', () => ({
      state,
      selectedIds,
      apiBase,
      camera: { scale: 1 },
      ensureItems: () => (state.doc.items ??= []),
      ensureEdges: () => (state.doc.edges ??= []),
      makeItemId: (prefix: string) => prefix + '-' + crypto.randomUUID(),
      syncPrimarySelectedId: jest.fn(),
      assemblyDraftNodes: new Set(),
      assemblyBaseByNode: new Map(),
      dirtyCanvasConflicts: new Map(),
      dirtyCanvasBaselines: new Map([[doc.id, structuredClone(doc)]]),
      dirtyCanvasDrafts: new Map(),
      dirtyCanvasAssemblyDraftNodes: new Map(),
    }));
    jest.doMock('../client/editorDom.js', () => ({ canvas, stageModalBackdrop: { hidden: true } }));
    jest.doMock('../client/canvasMenu.js', () => ({
      renderCanvasMenu: jest.fn(),
      setCanvasMenuOpen: jest.fn(),
    }));
    jest.doMock('../client/canvasSelection.js', () => ({
      computeUnifiedZOrder: (doc: SvgCanvasDocument) => [
        ...new Set([
          ...(doc.zOrder ?? []),
          ...doc.nodes.map(({ id }) => id),
          ...(doc.items ?? []).map(({ id }) => id),
        ]),
      ],
      getSelectedBoxes: () => [
        ...state.doc.nodes
          .filter(({ id }) => selectedIds.has(id))
          .map((node) => ({ ...node, kind: 'node' })),
        ...(state.doc.items ?? [])
          .filter(({ id }) => selectedIds.has(id))
          .map((item) => ({ ...item, kind: 'item', item })),
      ],
      getBoxGroupId: (box: { groupId?: string }) => box.groupId,
      pushUndoSnapshot: jest.fn(),
    }));
    jest.doMock('../client/api.js', () => ({
      apiJson: api,
      setStatus: jest.fn(),
      showToast: toast,
    }));
    jest.doMock('../client/camera.js', () => ({ clientToWorld: () => [0, 0] }));
    jest.doMock('../client/editorView.js', () => ({
      renderAll: jest.fn(),
      syncSelectionDom: jest.fn(),
    }));
    jest.doMock('../client/stage.js', () => ({ pluginHost: { broadcast: jest.fn() } }));
    jest.doMock('../client/artboardView.js', () => ({}));
    jest.doMock('../client/canvasPersistence.js', () => ({
      ...jest.requireActual('../client/canvasPersistence.js'),
      beginCanvasNavigation: () => ++state.canvasNavGen,
      activateCanvas: (doc: SvgCanvasDocument) => {
        state.doc = doc;
      },
    }));
    jest.doMock('../client/activeCanvasView.js', () => ({}));
    jest.doMock('../client/vectorLod.js', () => ({}));
    jest.doMock('../client/importExport.js', () => ({
      importLocalFile: localImport,
      importImageFile: imageImport,
    }));
    clipboard = require('../client/clipboardActions.js');
    ({ bindEditorShortcuts: bind } = require('../client/editorShortcuts.js'));
    ({ systemCopyAction: systemCopy } = require('../client/systemClipboard.js'));
  });
  const restore = setGlobal('window', page);
  try {
    bind();
  } finally {
    restore();
  }
  const copy = (...ids: string[]) => {
    selectedIds.clear();
    ids.forEach((id) => selectedIds.add(id));
    let copied = '';
    const event = clipboardEvent('copy', {
      setData: (_format, text) => {
        copied = text;
      },
    });
    const reset = setGlobal('window', page);
    try {
      page.dispatchEvent(event);
    } finally {
      reset();
    }
    expect(event.defaultPrevented).toBe(true);
    expect(clipboard.isCanvasClipboardToken(copied)).toBe(true);
    return copied;
  };
  return { clipboard, copy, page, state, toast, systemCopy, localImport, imageImport };
}

test('pasting a copied board uses the latest SVG and metadata from one source revision', async () => {
  const { store, origin, close } = await fixture();
  const storage = new Map<string, string>();
  const restoreStorage = setGlobal('localStorage', {
    setItem: (key: string, value: string) => storage.set(key, value),
    getItem: (key: string) => storage.get(key),
  });
  const restoreDocument = setGlobal('document', { activeElement: null, addEventListener() {} });
  try {
    const source = await store.create('Source');
    const original = await store.importSvgContent(source.id, { content: svg, spec });
    const token = mountPage(original.document, origin).copy(original.node.id);
    const content = svg.replace('r="8"', 'r="12"');
    const updated = await store.updateArtboardSvg(source.id, original.node.id, {
      content,
      spec: { ...spec, timeline: { durationMs: 900, fps: 24 } },
      title: 'Updated board',
      coverTimeMs: 210,
      assetKind: 'icon',
      tags: ['updated'],
    });
    await store.save(source.id, {
      ...updated.document,
      nodes: [{ ...updated.node, width: 180, height: 120 }],
    });
    const target = await store.create('Target');
    const page = mountPage(target, origin);
    await page.clipboard.pasteCanvasClipboard(token);
    const [pasted] = (await store.get(target.id)).nodes;
    expect(pasted).toMatchObject({
      contentHash: updated.node.contentHash,
      spec: updated.node.spec,
      title: 'Updated board',
      width: 180,
      height: 120,
      coverTimeMs: 210,
      assetKind: 'icon',
      tags: ['updated'],
    });
    expect((await store.readArtboardSvg(target.id, pasted.id)).content.toString()).toBe(content);

    const conflict = await fetch(
      origin +
        projectApi +
        '/canvases/' +
        target.id +
        '/artboards/' +
        original.node.id +
        '/duplicate',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceCanvasId: source.id,
          expectedSourceRevision: original.document.revision,
        }),
      }
    );
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toMatchObject({ code: 'REVISION_CONFLICT' });
    expect((await store.get(target.id)).nodes).toHaveLength(1);
  } finally {
    restoreDocument();
    restoreStorage();
    await close();
  }
}, 30_000);

test('same-project copy tokens restore single cards and mixed relationships across pages and persist the plugin revision', async () => {
  const { store, origin, close } = await fixture();
  const nativeFetch = globalThis.fetch;
  const storage = new Map<string, string>();
  const restore = [
    setGlobal('document', { activeElement: null, addEventListener() {} }),
    setGlobal('localStorage', {
      setItem: (key: string, value: string) => storage.set(key, value),
      getItem: (key: string) => storage.get(key),
    }),
    setGlobal('fetch', (url: string, init?: RequestInit) =>
      nativeFetch(new URL(url, origin), init)
    ),
  ];
  try {
    const source = await store.create('Source');
    const { node } = await store.importSvgContent(source.id, { content: svg, spec });
    const assembly = await store.createAssemblyArtboard(source.id, {
      width: 80,
      height: 100,
      parts: [{ id: 'part', sourceNodeId: node.id }],
    });
    const { item: image } = await store.pushImage(source.id, {
      dataBase64: png,
      mimeType: 'image/png',
    });
    const { item: video } = await store.pushVideo(source.id, {
      bytes: videoBytes,
      mimeType: 'video/mp4',
      name: 'Motion',
    });
    await store.savePlugin(
      source.id,
      {
        id: 'review',
        name: 'Review',
        files: { 'index.html': '<script src="asset.js"></script>', 'asset.js': 'const state = 1;' },
      },
      { bindStage: {} }
    );
    const doc = await store.get(source.id);
    const stage = doc.items?.find((item) => item.type === 'sandbox');
    if (stage?.type !== 'sandbox') throw new Error('Fixture missing stage');
    stage.spec.boundNodeIds = [node.id, assembly.node.id];
    stage.spec.bindingRule = {
      mode: 'dynamic',
      includeNodeIds: [node.id, 'uncopied-include'],
      excludeNodeIds: [assembly.node.id, 'uncopied-exclude'],
    };
    stage.spec.pluginState = { value: 5 };
    const group = 'source-group';
    const saved = await store.save(source.id, {
      ...doc,
      nodes: doc.nodes.map((entry) => ({
        ...entry,
        groupId: group,
        coverTimeMs: entry.id === node.id ? 120 : undefined,
      })),
      items: doc.items!.map((item) =>
        item.type === 'video'
          ? { ...item, groupId: group, muted: true }
          : { ...item, groupId: group }
      ),
      groups: [{ id: group, name: 'Source group' }],
      edges: [
        { id: 'source-edge', fromId: image.id, toId: node.id, label: 'reference' },
        { id: 'video-edge', fromId: image.id, toId: video.id, kind: 'reference' },
      ],
      zOrder: [image.id, node.id, stage.id, assembly.node.id, video.id],
    });
    const sourcePage = mountPage(saved, origin);
    expect(sourcePage.systemCopy(node.id)?.label).toBe('复制 SVG 文件');
    expect(sourcePage.systemCopy(image.id)?.label).toBe('复制图片到系统剪贴板');
    expect(sourcePage.systemCopy(stage.id)?.label).toBe('复制验收台 ID');
    for (const ids of [
      [node.id],
      [image.id],
      [stage.id],
      [video.id],
      [node.id, assembly.node.id, image.id, stage.id, video.id],
    ]) {
      const token = sourcePage.copy(...ids);
      const target = await store.create('Target');
      await store.savePlugin(target.id, {
        id: 'review',
        name: 'Collision',
        files: { 'index.html': 'Target plugin' },
      });
      const targetPage = mountPage(await store.get(target.id), origin);
      expect(targetPage.clipboard.hasCanvasClipboard()).toBe(true);
      await targetPage.clipboard.pasteCanvasClipboard(token);
      const reloaded = await store.get(target.id);
      const board = reloaded.nodes.find((entry) => entry.spec?.timeline?.durationMs === 500);
      const picture = reloaded.items?.find((item) => item.type === 'image');
      const review = reloaded.items?.find((item) => item.type === 'sandbox');
      const combo = reloaded.nodes.find((entry) => entry.assembly);
      const motion = reloaded.items?.find((item) => item.type === 'video');
      expect(Boolean(board)).toBe(ids.includes(node.id));
      expect(Boolean(picture)).toBe(ids.includes(image.id));
      expect(Boolean(review)).toBe(ids.includes(stage.id));
      expect(Boolean(motion)).toBe(ids.includes(video.id));
      if (board) {
        expect(board.coverTimeMs).toBe(120);
        expect((await store.readArtboardSvg(target.id, board.id)).content.toString()).toBe(svg);
      }
      if (picture?.type === 'image') {
        expect(picture.imagePath).not.toBe(image.imagePath);
        expect(
          (await store.readCanvasImage(target.id, picture.imagePath)).content.toString('base64')
        ).toBe(png);
      }
      if (review?.type === 'sandbox') {
        expect(review.spec).toMatchObject({
          pluginId: 'review-2',
          pluginState: { value: 5 },
          boundNodeIds: board && combo ? [board.id, combo.id] : [],
          bindingRule: {
            mode: 'dynamic',
            includeNodeIds: board ? [board.id] : [],
            excludeNodeIds: combo ? [combo.id] : [],
          },
        });
        expect(reloaded.pluginVersions?.['review-2']).toMatch(/^[a-f0-9]{12}$/);
        expect(
          (await store.readPluginFile(target.id, 'review-2', 'asset.js')).content.toString()
        ).toBe('const state = 1;');
      }
      if (motion?.type === 'video') {
        expect(motion).toMatchObject({ status: 'ready', muted: true, assetHash: video.assetHash });
        expect(motion.videoPath).not.toBe(video.videoPath);
        expect((await store.readCanvasVideo(target.id, motion.videoPath)).content).toEqual(
          videoBytes
        );
      }
      if (board && combo && picture && review && motion) {
        expect(combo.assembly?.parts[0]?.sourceNodeId).toBe(board.id);
        expect(reloaded.edges).toEqual([
          expect.objectContaining({ fromId: picture.id, toId: board.id }),
          expect.objectContaining({ fromId: picture.id, toId: motion.id, kind: 'reference' }),
        ]);
        expect(
          [...reloaded.nodes, ...(reloaded.items ?? [])].every(
            (entry) => entry.groupId === reloaded.groups?.[0]?.id
          )
        ).toBe(true);
        expect(reloaded.zOrder).toEqual([picture.id, board.id, review.id, combo.id, motion.id]);
      }
    }
    const otherPage = mountPage(saved, origin, '/api/projects/other/svg-editor');
    expect(otherPage.clipboard.hasCanvasClipboard()).toBe(false);
    await otherPage.clipboard.pasteCanvasClipboard(sourcePage.copy(stage.id));
    expect(otherPage.toast).toHaveBeenCalledWith(expect.stringContaining('作用域'), 'error');

    const target = await store.create('Unchanged canvas');
    const targetPage = mountPage(target, origin);
    const oldToken = sourcePage.copy(stage.id);
    await targetPage.clipboard.pasteCanvasClipboard(oldToken);
    const targetRevisionAfterCardPaste = (await store.get(target.id)).revision;
    const restoreWindow = setGlobal('window', sourcePage.page);
    const restoreNavigator = setGlobal('navigator', { clipboard: { writeText: async () => {} } });
    try {
      await sourcePage.clipboard.copyWholeCanvas();
    } finally {
      restoreNavigator();
      restoreWindow();
    }
    const token = sourcePage.state.lastCanvasClipboardToken;
    expect(targetPage.clipboard.clipboardContainsWholeCanvas()).toBe(true);
    await targetPage.clipboard.pasteCanvasClipboard(oldToken);
    expect(targetPage.toast).toHaveBeenLastCalledWith(expect.stringContaining('作用域'), 'error');
    expect((await store.get(target.id)).revision).toBe(targetRevisionAfterCardPaste);
    await targetPage.clipboard.pasteCanvasClipboard(token);
    const clone = await store.get(targetPage.state.doc.id);
    expect(clone).toMatchObject({
      title: 'Source 副本',
      revision: 1,
      groups: saved.groups,
      zOrder: saved.zOrder,
      edges: saved.edges,
    });
    expect(clone.id).not.toBe(saved.id);
    expect(clone.id).not.toBe(target.id);
    expect((await store.get(target.id)).revision).toBe(targetRevisionAfterCardPaste);
    expect(clone.nodes.find((entry) => entry.id === node.id)?.spec).toEqual(
      saved.nodes.find((entry) => entry.id === node.id)?.spec
    );
    expect((await store.readCanvasVideo(clone.id, video.videoPath)).content).toEqual(videoBytes);
    expect(
      (await store.readCanvasImage(clone.id, image.imagePath)).content.toString('base64')
    ).toBe(png);
    expect((await store.readPluginFile(clone.id, 'review', 'asset.js')).content.toString()).toBe(
      'const state = 1;'
    );
    const newListSize = (await store.list()).length;
    await store.save(source.id, { ...saved, title: 'Changed after copy' });
    await targetPage.clipboard.pasteCanvasClipboard();
    expect(targetPage.toast).toHaveBeenLastCalledWith(
      expect.stringContaining('源画布已更新'),
      'error'
    );
    expect(await store.list()).toHaveLength(newListSize);
  } finally {
    restore.reverse().forEach((reset) => reset());
    await close();
  }
});

test('portable bundles carry validated video bytes and preserve a stopped card from older bundles', async () => {
  const { store, close } = await fixture();
  try {
    const source = await store.create('Portable video');
    const { item } = await store.pushVideo(source.id, { bytes: videoBytes, mimeType: 'video/mp4' });
    const bundle = await store.exportCanvasBundle(source.id);
    expect(bundle.videos?.[item.videoPath]?.dataBase64).toBe(videoBytes.toString('base64'));
    const imported = await store.importCanvasBundle(bundle);
    expect((await store.get(imported.id)).items?.[0]).toMatchObject({
      type: 'video',
      videoPath: item.videoPath,
      status: 'ready',
    });
    expect((await store.readCanvasVideo(imported.id, item.videoPath)).content).toEqual(videoBytes);
    await expect(store.importCanvasBundle({ ...bundle, videos: {} })).rejects.toMatchObject({
      code: 'INVALID_BUNDLE',
    });
    const legacy = await store.importCanvasBundle({ ...bundle, videos: undefined });
    expect((await store.get(legacy.id)).items?.[0]).toMatchObject({
      type: 'video',
      status: 'stopped',
      videoPath: '',
    });
  } finally {
    await close();
  }
});

test('same-scope whole-canvas copy keeps videos beyond the portable bundle budget', async () => {
  const { store, close } = await fixture();
  try {
    const source = await store.create('Large video');
    const bytes = Buffer.alloc(19 * 1024 * 1024);
    videoBytes.copy(bytes);
    const { document, item } = await store.pushVideo(source.id, { bytes, mimeType: 'video/mp4' });
    await expect(store.exportCanvasBundle(source.id)).rejects.toMatchObject({
      code: 'STORAGE_LIMIT',
    });
    const clone = await store.copyCanvasBundle(source.id, document.revision);
    const media = await store.statCanvasVideo(clone.id, item.videoPath);
    expect(media.byteSize).toBe(bytes.length);
    expect(clone.id).not.toBe(source.id);
  } finally {
    await close();
  }
});

test('keyboard paste recognizes external SVG and image files and ignores unrelated clipboard text', async () => {
  const doc: SvgCanvasDocument = {
    id: 'target',
    title: 'Target',
    schema: 1,
    revision: 1,
    updatedAt: '',
    camera: { left: 0, top: 0, scale: 1 },
    nodes: [],
  };
  const { page, localImport, imageImport } = mountPage(doc, 'http://127.0.0.1');
  const restore = setGlobal('document', { activeElement: null });
  try {
    const svgFile = { type: 'image/svg+xml', name: 'drawing.svg' } as File;
    const image = { type: 'image/png', name: 'reference.png' } as File;
    const files = (file: File) => [file] as unknown as FileList;
    const svgEvent = clipboardEvent('paste', { files: files(svgFile), getData: () => '' });
    const imageEvent = clipboardEvent('paste', { files: files(image), getData: () => '' });
    const textEvent = clipboardEvent('paste', {
      files: [] as unknown as FileList,
      getData: () => 'stage-id',
    });
    for (const event of [svgEvent, imageEvent, textEvent]) page.dispatchEvent(event);
    expect(localImport).toHaveBeenCalledWith(svgFile);
    expect(imageImport).toHaveBeenCalledWith(image, 'reference.png');
    expect(svgEvent.defaultPrevented && imageEvent.defaultPrevented).toBe(true);
    expect(textEvent.defaultPrevented).toBe(false);
  } finally {
    restore();
  }
});
