import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { runSvgCli } from '../cli.js';
import { SvgCanvasFiles } from '../files.js';
import {
  MAX_SVG_CANVAS_BUNDLE_BYTES,
  MAX_SVG_CANVAS_PLUGIN_BYTES,
  validatePluginId,
  validatePluginRelPath,
} from '../pluginProtocol.js';
import { handleStandaloneSvgEditorRoute } from '../routes.js';
import { getSvgEditorPageHtml } from '../page.js';
import {
  normalizeBoundNodeId,
  normalizeSandboxSpec,
  validateSandboxSpecStrict,
} from '../sandbox.js';
import {
  isBroken044TutorialCanvas,
  openOrRestoreTutorialCanvas,
  repairBrokenTutorialCanvasIfNeeded,
  TUTORIAL_CANVAS_TITLE,
} from '../tutorialCanvas.js';
import tutorialCanvasBundle from '../tutorialCanvasBundle.json';

describe('SVG review window shell', () => {
  it('normalizes UUID bindings before deduplication and preserves case-sensitive legacy keys', () => {
    const upper = '12345678-ABCD-4ABC-8ABC-123456789ABC';
    const lower = upper.toLowerCase();
    expect(normalizeBoundNodeId(upper)).toBe(lower);
    expect(
      validateSandboxSpecStrict({
        boundNodeIds: [upper, lower, 'Legacy_Node', 'legacy_node', 'Legacy_Node'],
      }).boundNodeIds
    ).toEqual([lower, 'Legacy_Node', 'legacy_node']);
    expect(validateSandboxSpecStrict({ actor: { actorNodeId: upper } }).boundNodeIds).toEqual([
      lower,
    ]);
  });
  it('offers the default tutorial in the canvas menu and empty state', () => {
    const page = getSvgEditorPageHtml();
    expect(page).toMatch(
      /id="new-canvas-btn"[\s\S]*?<\/button>\s*<button[^>]+id="open-tutorial-canvas-btn"/
    );
    expect(page).toMatch(
      /id="empty-state"[\s\S]*?id="empty-tutorial-canvas-btn"[\s\S]*?<\/section>/
    );
  });

  it('defers iframe creation and starts with the stage inspector closed', () => {
    const page = getSvgEditorPageHtml();
    const markup = page.split(/<script\b/i)[0];
    expect(markup).toMatch(/id="stage-modal-web"[^>]*><\/div>/);
    expect(markup).not.toMatch(/<iframe\b/);
    expect(markup).not.toContain('scene-create-popover');
    expect(markup).toMatch(/id="stage-modal"[^>]*role="dialog"/);
    expect(markup).toMatch(/id="stage-modal-info-btn"[^>]*aria-pressed="false"/);
    expect(markup).toMatch(/id="stage-modal-inspector"[^>]*hidden/);
    expect(markup).toMatch(/id="stage-minimized-dock"[^>]*hidden/);
  });
});

const PLUGIN = {
  id: 'review',
  name: '角色验收',
  version: '2.1.0',
  entry: 'ui/workbench.html',
  author: 'Maker',
  capabilities: ['canvas-read'],
  files: {
    'ui/workbench.html': '<!doctype html><script src="../main.mjs"></script>',
    'main.mjs': 'export const version = 2;',
    'ui/theme.css': 'body { color: black; }',
    'data/default.json': '{"speed":5}',
    'art/icon.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>',
    'readme.txt': 'Maker',
  },
};
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle r="6"/></svg>';
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

describe('SVG canvas plugin storage and portable bundles', () => {
  let workspace: string;
  let store: SvgCanvasFiles;

  beforeEach(() => {
    workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-svg-bundle-'));
    store = new SvgCanvasFiles({
      mode: 'standalone',
      baseDir: path.join(workspace, 'svg-canvases'),
    });
  });

  afterEach(() => {
    fs.rmSync(workspace, { recursive: true, force: true });
  });

  it('removes a deleted stage’s last bound plugin and restores it with a session undo', async () => {
    const canvas = await store.create('Stage deletion');
    await store.savePlugin(canvas.id, PLUGIN, { bindStage: {} });
    await store.savePlugin(canvas.id, { ...PLUGIN, id: 'independent' });
    const current = await store.get(canvas.id);
    const first = current.items![0];
    const second = { ...first, id: 'stage-copy' };
    const withShared = await store.save(canvas.id, {
      revision: current.revision,
      nodes: [],
      items: [first, second],
    });
    await expect(
      store.deletePlugin(canvas.id, PLUGIN.id, withShared.revision, true)
    ).rejects.toMatchObject({ code: 'PLUGIN_IN_USE' });
    const one = await store.save(canvas.id, {
      revision: withShared.revision,
      nodes: [],
      items: [second],
    });
    expect((await store.listPlugins(canvas.id)).map((entry) => entry.id)).toContain(PLUGIN.id);
    const empty = await store.save(canvas.id, { revision: one.revision, nodes: [], items: [] });
    expect((await store.listPlugins(canvas.id)).map((entry) => entry.id)).toEqual(['independent']);
    await expect(store.readPluginFile(canvas.id, PLUGIN.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(Object.keys((await store.exportCanvasBundle(canvas.id)).plugins)).toEqual([
      'independent',
    ]);
    await store.save(canvas.id, { revision: empty.revision, nodes: [], items: [second] });
    expect((await store.listPlugins(canvas.id)).map((entry) => entry.id)).toContain(PLUGIN.id);
    expect((await store.readPluginFile(canvas.id, PLUGIN.id)).content.toString()).toBe(
      PLUGIN.files['ui/workbench.html']
    );
  });

  it('imports the built-in tutorial with SVGs, readable WebP references and only the active plugins', async () => {
    expect(await store.list()).toEqual([]);
    const result = await openOrRestoreTutorialCanvas(store);
    expect(result.reused).toBe(false);
    const { canvas } = result;
    expect(canvas.title).toBe(TUTORIAL_CANVAS_TITLE);
    expect(canvas.nodes).toHaveLength(6);
    const packed = JSON.stringify(await store.exportCanvasBundle(canvas.id));
    expect(packed).not.toMatch(/customParams|weaponAssetId|characterPreset|seed-showcase/i);
    for (const node of canvas.nodes) {
      expect((await store.readArtboardSvg(canvas.id, node.id)).content.toString()).toContain(
        '<svg'
      );
    }
    const images = (canvas.items ?? []).filter((item) => item.type === 'image');
    expect(new Set(images.map((item) => item.imagePath)).size).toBe(7);
    for (const item of images) {
      expect(item.imagePath).toMatch(/\.webp$/);
      const { content, mimeType } = await store.readCanvasImage(canvas.id, item.imagePath);
      expect(mimeType).toBe('image/webp');
      expect(content.toString('ascii', 0, 4)).toBe('RIFF');
      expect(content.readUInt32LE(4) + 8).toBe(content.length);
      expect(content.toString('ascii', 8, 12)).toBe('WEBP');
      const extended = content.toString('ascii', 12, 16) === 'VP8X';
      if (!extended) {
        expect(content.toString('ascii', 12, 16)).toBe('VP8 ');
        expect(content.subarray(23, 26)).toEqual(Buffer.from([0x9d, 0x01, 0x2a]));
      }
      const dimensions = extended
        ? [content.readUIntLE(24, 3) + 1, content.readUIntLE(27, 3) + 1]
        : [content.readUInt16LE(26) & 0x3fff, content.readUInt16LE(28) & 0x3fff];
      expect(dimensions).toEqual([item.naturalWidth, item.naturalHeight]);
    }
    const plugins = await store.listPlugins(canvas.id);
    expect(plugins.map((plugin) => plugin.id).sort()).toEqual([
      'humanoid-walk-review',
      'visual-qa-workbench-template',
    ]);
    for (const plugin of plugins) {
      expect((await store.readPluginFile(canvas.id, plugin.id)).content.toString()).toContain(
        '<html'
      );
    }
  });

  it('deduplicates concurrent opens and reuses a renamed and edited tutorial without overwriting it', async () => {
    const [created, concurrent] = await Promise.all([
      openOrRestoreTutorialCanvas(store),
      openOrRestoreTutorialCanvas(store),
    ]);
    expect(created.reused).toBe(false);
    expect(concurrent).toEqual({ canvas: created.canvas, reused: true });
    const edited = await store.save(created.canvas.id, {
      title: '我修改过的教程',
      revision: created.canvas.revision,
      nodes: created.canvas.nodes,
      camera: { left: 12, top: 34, scale: 0.75 },
    });
    expect(await openOrRestoreTutorialCanvas(store)).toEqual({ canvas: edited, reused: true });
    expect(await store.list()).toHaveLength(1);
  });

  it('keeps ordinary canvas creation empty without installing tutorial assets', async () => {
    const empty = await store.create('未命名画布');
    expect(empty.title).toBe('未命名画布');
    expect(empty.nodes).toHaveLength(0);
    expect(empty.items ?? []).toHaveLength(0);
    expect(await store.listPlugins(empty.id)).toEqual([]);
  });

  it('auto-repairs a 0.0.44 placeholder tutorial in place while preserving user edits and deduplicating concurrency', async () => {
    const originalId = '5873857c-f601-423b-8320-abd16a08a6bc';
    const editedId = '584054b2-9cb5-4023-83ce-929e7447a184';
    const placeholderIds = [originalId, editedId];
    const originalSvg = fs.readFileSync(
      path.join(__dirname, 'fixtures/tutorial-044-placeholder.svg'),
      'utf8'
    );
    const editedSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64"/></svg>';
    const brokenBundle = JSON.parse(JSON.stringify(tutorialCanvasBundle)) as Record<
      string,
      unknown
    >;
    const brokenDoc = brokenBundle.document as {
      nodes: Array<Record<string, unknown>>;
      items: Array<Record<string, unknown>>;
    };
    const brokenSvgs = brokenBundle.svgs as Record<string, string>;
    const [existingRef, otherRef] = tutorialCanvasBundle.document.items.filter(
      (item) => item.type === 'image'
    );
    const images = tutorialCanvasBundle.images as Record<
      string,
      { mimeType: string; dataBase64: string }
    >;
    brokenBundle.images = {
      [existingRef.imagePath!]: images[otherRef.imagePath!],
      'custom.webp': images[otherRef.imagePath!],
    };

    brokenDoc.items = brokenDoc.items
      .filter((item) => item.type !== 'image')
      .map((item) => {
        if (item.id === 'text_mx8lqgyg_itkjn') {
          return { ...item, x: 100, width: 222, text: 'Image2.6 · 构图示意' };
        }
        if (item.id === 'text_mx8lrfum_vvzlg') {
          return { ...item, x: 365, width: 222, text: 'Banana · 重绘示意' };
        }
        if (item.id === 'txt_mx8uyfhw_dxmaa') {
          return { ...item, text: '用户自己改过的表情说明' };
        }
        return item;
      });
    brokenDoc.items.push(
      { ...existingRef, x: 753 },
      { ...otherRef, id: 'custom_image', imagePath: 'custom.webp' }
    );
    for (const id of placeholderIds) {
      brokenDoc.nodes.push({
        id,
        type: 'svg',
        title: '占位示意',
        x: 0,
        y: 0,
        width: 120,
        height: 120,
        svgPath: `placeholder/svgs/${id}.svg`,
      });
      brokenSvgs[id] = id === originalId ? originalSvg : editedSvg;
    }

    const legacy = await store.importCanvasBundle(brokenBundle);
    expect(isBroken044TutorialCanvas(legacy)).toBe(true);
    expect(legacy.nodes).toHaveLength(8);
    expect((legacy.items ?? []).filter((item) => item.type === 'image')).toHaveLength(2);

    // User renamed the tutorial, moved camera, and added their own custom SVG artboard.
    const { document: withCustomBoard, node: customNode } = await store.importSvgContent(
      legacy.id,
      {
        content:
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="10"/></svg>',
        title: '我的自定义画板',
        expectedRevision: legacy.revision,
      }
    );
    const customized = await store.save(legacy.id, {
      title: '我在 0.0.44 改过的教程',
      revision: withCustomBoard.revision,
      nodes: withCustomBoard.nodes,
      camera: { left: 42, top: 84, scale: 0.6 },
    });
    expect(isBroken044TutorialCanvas(customized)).toBe(true);
    const canvasBaseDir = path.join(workspace, 'svg-canvases');
    const placeholderSvgFile = path.join(
      canvasBaseDir,
      customized.id,
      'svgs',
      `${placeholderIds[0]}.svg`
    );
    expect(fs.existsSync(placeholderSvgFile)).toBe(true);

    // Concurrent repair calls apply only once and preserve canvas ID & user edits.
    const [repairedA, repairedB] = await Promise.all([
      repairBrokenTutorialCanvasIfNeeded(store, customized),
      repairBrokenTutorialCanvasIfNeeded(store, customized),
    ]);
    expect(repairedA.id).toBe(customized.id);
    expect(repairedB.id).toBe(customized.id);
    expect(repairedA.revision).toBe(customized.revision + 1);
    expect(repairedB.revision).toBe(repairedA.revision);
    expect(isBroken044TutorialCanvas(repairedA)).toBe(false);
    expect(repairedA.title).toBe('我在 0.0.44 改过的教程');
    expect(repairedA.camera).toEqual({ left: 42, top: 84, scale: 0.6 });
    expect(repairedA.nodes).toHaveLength(8);
    expect(repairedA.nodes.some((node) => node.id === customNode.id)).toBe(true);
    expect(repairedA.nodes.some((node) => node.id === editedId)).toBe(true);
    expect(
      fs.readFileSync(path.join(canvasBaseDir, customized.id, 'svgs', editedId + '.svg'), 'utf8')
    ).toBe(editedSvg);
    expect(repairedA.nodes.some((node) => node.id === originalId)).toBe(false);
    expect(fs.existsSync(placeholderSvgFile)).toBe(false);
    const restoredImages = (repairedA.items ?? []).filter((item) => item.type === 'image');
    expect(restoredImages).toHaveLength(9);
    expect(new Set(restoredImages.map((item) => item.imagePath)).size).toBe(8);
    expect(restoredImages.find((item) => item.id === existingRef.id)?.x).toBe(753);
    expect(
      (await store.readCanvasImage(repairedA.id, existingRef.imagePath!)).content.toString('base64')
    ).toBe(images[otherRef.imagePath!].dataBase64);
    for (const item of restoredImages) {
      const { mimeType, content } = await store.readCanvasImage(repairedA.id, item.imagePath);
      expect(mimeType).toBe('image/webp');
      expect(content.toString('ascii', 8, 12)).toBe('WEBP');
    }
    expect(repairedA.items?.find((item) => item.id === 'text_mx8lqgyg_itkjn')).toMatchObject({
      text: 'Image2.6',
      x: 117,
      width: 111,
    });
    expect(repairedA.items?.find((item) => item.id === 'text_mx8lrfum_vvzlg')).toMatchObject({
      text: 'Banana重绘',
      x: 384,
      width: 135,
    });
    // User-modified text item is preserved untouched.
    expect(repairedA.items?.find((item) => item.id === 'txt_mx8uyfhw_dxmaa')).toMatchObject({
      text: '用户自己改过的表情说明',
    });
    // Subsequent seed-tutorial reuses the already-repaired canvas without bumping revision again.
    const userSave = await store.save(repairedA.id, {
      revision: repairedA.revision,
      nodes: repairedA.nodes,
      items: repairedA.items?.filter((item) => item.id !== existingRef.id),
    });
    expect(await openOrRestoreTutorialCanvas(store)).toEqual({ canvas: userSave, reused: true });
  });

  it('automatically repairs a 0.0.44 broken tutorial when loaded via HTTP GET /canvases/:id', async () => {
    const placeholderId = '5873857c-f601-423b-8320-abd16a08a6bc';
    const brokenBundle = JSON.parse(JSON.stringify(tutorialCanvasBundle)) as Record<
      string,
      unknown
    >;
    const brokenDoc = brokenBundle.document as {
      nodes: Array<Record<string, unknown>>;
      items: Array<Record<string, unknown>>;
    };
    const brokenSvgs = brokenBundle.svgs as Record<string, string>;
    brokenBundle.images = {};
    brokenDoc.items = brokenDoc.items.filter((item) => item.type !== 'image');
    brokenDoc.nodes.push({
      id: placeholderId,
      type: 'svg',
      title: 'Q 版角色 · 构图示意',
      x: 0,
      y: 0,
      width: 120,
      height: 120,
      svgPath: `placeholder/svgs/${placeholderId}.svg`,
    });
    brokenSvgs[placeholderId] = fs.readFileSync(
      path.join(__dirname, 'fixtures/tutorial-044-placeholder.svg'),
      'utf8'
    );
    const previousHome = process.env.TAPTAP_MAKER_HOME;
    const standaloneHome = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-svg-tutorial-http-'));
    process.env.TAPTAP_MAKER_HOME = standaloneHome;
    const standaloneStore = new SvgCanvasFiles({
      mode: 'standalone',
      baseDir: path.join(standaloneHome, 'svg-canvases'),
    });
    const legacy = await standaloneStore.importCanvasBundle(brokenBundle);

    const editedPath = path.join(
      standaloneHome,
      'svg-canvases',
      legacy.id,
      'svgs',
      placeholderId + '.svg'
    );
    const editedSvg = '<svg xmlns="http://www.w3.org/2000/svg"><circle r="12"/></svg>';
    fs.writeFileSync(editedPath, editedSvg);

    const server = http.createServer((request, response) => {
      void handleStandaloneSvgEditorRoute({
        request,
        response,
        method: request.method || '',
        pathname: request.url || '',
      })
        .then((handled) => {
          if (!handled) response.writeHead(404).end();
        })
        .catch(() => {
          response.writeHead(500).end();
        });
    });
    try {
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('Expected TCP server');
      const res = await fetch(
        `http://127.0.0.1:${address.port}/api/svg-editor/canvases/${encodeURIComponent(legacy.id)}`
      );
      expect(res.status).toBe(200);
      const { canvas } = await res.json();
      expect(canvas.id).toBe(legacy.id);
      expect(canvas.revision).toBe(legacy.revision + 1);
      expect(canvas.nodes).toHaveLength(7);
      expect(fs.readFileSync(editedPath, 'utf8')).toBe(editedSvg);
      const images = (canvas.items ?? []).filter((item: { type: string }) => item.type === 'image');
      expect(new Set(images.map((item: { imagePath: string }) => item.imagePath)).size).toBe(7);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      if (previousHome === undefined) delete process.env.TAPTAP_MAKER_HOME;
      else process.env.TAPTAP_MAKER_HOME = previousHome;
      fs.rmSync(standaloneHome, { recursive: true, force: true });
    }
  });

  it('saves, lists, resolves nested and default files, replaces and deletes plugins', async () => {
    const { id } = await store.create();
    expect(await store.listPlugins(id)).toEqual([]);
    await expect(store.savePlugin(id, PLUGIN)).resolves.toMatchObject({
      id: PLUGIN.id,
      version: PLUGIN.version,
      entry: PLUGIN.entry,
      capabilities: PLUGIN.capabilities,
    });
    expect(await store.listPlugins(id)).toHaveLength(1);
    expect(await store.readPluginFile(id, PLUGIN.id)).toEqual({
      content: Buffer.from(PLUGIN.files['ui/workbench.html']),
      contentType: 'text/html; charset=utf-8',
    });
    for (const [name, contentType] of [
      ['main.mjs', 'application/javascript; charset=utf-8'],
      ['ui/theme.css', 'text/css; charset=utf-8'],
      ['data/default.json', 'application/json; charset=utf-8'],
      ['art/icon.svg', 'image/svg+xml'],
    ]) {
      expect((await store.readPluginFile(id, PLUGIN.id, name)).contentType).toBe(contentType);
    }
    await expect(
      store.savePlugin(id, { ...PLUGIN, files: { 'main.mjs': 'missing entry' } })
    ).rejects.toMatchObject({ status: 400 });
    expect((await store.readPluginFile(id, PLUGIN.id, 'main.mjs')).content.toString()).toContain(
      'version'
    );
    await store.savePlugin(id, {
      id: PLUGIN.id,
      name: 'Replacement',
      files: { 'index.html': 'OK' },
    });
    expect(await store.listPlugins(id)).toEqual([
      { id: PLUGIN.id, name: 'Replacement', version: '1.0.0', entry: 'index.html' },
    ]);
    await expect(store.readPluginFile(id, PLUGIN.id, 'main.mjs')).rejects.toThrow('插件文件不存在');
    await store.deletePlugin(id, PLUGIN.id);
    expect(await store.listPlugins(id)).toEqual([]);
  });

  it('rejects traversal, reserved paths, case aliases and linked paths', async () => {
    const { id } = await store.create();
    for (const invalid of [
      '../escape.css',
      'ui/../main.js',
      '/index.html',
      'C:/root.js',
      'ui\\main.js',
      'ui//main.js',
      'ui/./main.js',
      'ui/%2e%2e/main.js',
      'ui/con.txt',
      'data.bin',
      'a'.repeat(250) + '.js',
    ]) {
      expect(validatePluginRelPath(invalid)).toBe(false);
      await expect(
        store.savePlugin(id, { ...PLUGIN, files: { ...PLUGIN.files, [invalid]: 'blocked' } })
      ).rejects.toMatchObject({ status: 400 });
    }
    for (const invalid of ['../review', 'mixedCase', 'con', 'a'.repeat(49)]) {
      expect(validatePluginId(invalid)).toBe(false);
    }
    for (const invalid of ['manifest.json', 'Manifest.JSON', 'UI/alias.js', 'main.mjs/child.js']) {
      await expect(
        store.savePlugin(id, { ...PLUGIN, files: { ...PLUGIN.files, [invalid]: 'blocked' } })
      ).rejects.toMatchObject({ status: 400 });
    }
    await store.savePlugin(id, PLUGIN);
    const outside = path.join(workspace, 'outside');
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside, 'index.html'), 'outside');
    const folder = path.join(workspace, 'svg-canvases', id, 'plugins');
    fs.symlinkSync(outside, path.join(folder, PLUGIN.id, 'linked'), 'junction');
    await expect(store.readPluginFile(id, PLUGIN.id, 'linked/index.html')).rejects.toThrow(
      '插件文件路径无效'
    );
    await expect(store.exportCanvasBundle(id)).rejects.toMatchObject({ code: 'UNSAFE_PATH' });
    fs.symlinkSync(outside, path.join(folder, 'linked'), 'junction');
    await expect(store.deletePlugin(id, 'linked')).rejects.toMatchObject({ code: 'UNSAFE_PATH' });
    expect(fs.readFileSync(path.join(outside, 'index.html'), 'utf8')).toBe('outside');
  });

  it('limits plugin size and count without affecting existing plugins', async () => {
    const { id } = await store.create();
    await expect(
      store.savePlugin(id, {
        ...PLUGIN,
        files: { ...PLUGIN.files, 'oversize.js': 'a'.repeat(MAX_SVG_CANVAS_PLUGIN_BYTES) },
      })
    ).rejects.toMatchObject({ status: 413 });
    for (let number = 0; number < 24; number += 1) {
      await store.savePlugin(id, { ...PLUGIN, id: 'plugin-' + number });
    }
    await expect(store.savePlugin(id, PLUGIN)).rejects.toMatchObject({ status: 413 });
    await expect(store.listPlugins(id)).resolves.toHaveLength(24);
  });

  it('copies the whole plugin with canonical canvas paths and unique or reused IDs', async () => {
    const source = await store.create();
    const target = await store.create();
    const sourceId = source.id.toUpperCase();
    const targetId = target.id.toUpperCase();
    await store.savePlugin(source.id, PLUGIN);
    expect(await store.copyPluginFromCanvas(sourceId, PLUGIN.id, targetId)).toMatchObject({
      id: PLUGIN.id,
      author: 'Maker',
    });
    expect(await store.copyPluginFromCanvas(sourceId, PLUGIN.id, targetId)).toMatchObject({
      id: PLUGIN.id + '-2',
    });
    expect(
      await store.copyPluginFromCanvas(sourceId, PLUGIN.id, targetId, PLUGIN.id)
    ).toMatchObject({
      id: PLUGIN.id,
    });
    expect(await store.copyPluginFromCanvas(targetId, PLUGIN.id, target.id)).toMatchObject({
      id: PLUGIN.id + '-3',
    });
    await store.deletePlugin(sourceId, PLUGIN.id);
    expect(
      (
        await store.readPluginFile(target.id, PLUGIN.id + '-2', 'data/default.json')
      ).content.toString()
    ).toBe(PLUGIN.files['data/default.json']);
    expect((await store.listPlugins(targetId)).map(({ id }) => id)).toEqual([
      PLUGIN.id,
      PLUGIN.id + '-2',
      PLUGIN.id + '-3',
    ]);
  });

  it('round-trips original SVG, reference image, groups, stage and plugin into an independent canvas', async () => {
    const source = await store.create('共享画布');
    const { node } = await store.importSvgContent(source.id, {
      content: SVG,
      title: 'Art',
    });
    const photo = await store.saveCanvasImage(source.id, {
      mimeType: 'image/png',
      dataBase64: PNG,
    });
    await store.savePlugin(source.id, PLUGIN);
    const revision = (await store.get(source.id)).revision;
    const placement = { x: 32, y: 48, width: 360, height: 280, groupId: 'group-shared' };
    const spec = normalizeSandboxSpec({
      sceneType: 'plugin-iframe',
      pluginId: PLUGIN.id,
      pluginEntry: PLUGIN.entry,
      pluginState: { speed: 5, toggles: [true, false] },
      boundNodeIds: [node.id],
    });
    const saved = await store.save(source.id, {
      revision,
      nodes: [{ ...node, groupId: placement.groupId }],
      groups: [{ id: placement.groupId, name: 'Shared group' }],
      items: [
        {
          ...placement,
          id: 'image-ref',
          type: 'image',
          imagePath: photo.imagePath,
          naturalWidth: 1,
          naturalHeight: 1,
        },
        { ...placement, id: 'stage-plugin', type: 'sandbox', spec },
      ],
    });
    const bundle = await store.exportCanvasBundle(source.id);
    expect(bundle.svgs[node.id]).toBe(SVG);
    expect(bundle.images[photo.imagePath]).toEqual({ mimeType: 'image/png', dataBase64: PNG });
    expect(bundle.plugins[PLUGIN.id].files).toEqual(PLUGIN.files);
    await expect(
      store.importCanvasBundle({
        ...bundle,
        images: { [photo.imagePath]: { mimeType: 'image/png', dataBase64: '===!' } },
      })
    ).rejects.toMatchObject({ code: 'INVALID_BUNDLE' });
    await expect(store.importCanvasBundle({ ...bundle, plugins: {} })).rejects.toMatchObject({
      code: 'INVALID_BUNDLE',
    });
    await expect(
      store.importCanvasBundle({
        ...bundle,
        title: 'x'.repeat(MAX_SVG_CANVAS_BUNDLE_BYTES),
      })
    ).rejects.toMatchObject({ status: 413 });
    expect(await store.list()).toHaveLength(1);
    const imported = await store.importCanvasBundle(JSON.parse(JSON.stringify(bundle)));
    expect(imported.id).not.toBe(source.id);
    expect(imported.revision).toBe(1);
    expect(imported.groups).toEqual(saved.groups);
    const stripMutationRevision = (items: typeof saved.items) =>
      items?.map((item) =>
        item.type === 'image' ? { ...item, mutationRevision: undefined } : item
      );
    expect(stripMutationRevision(imported.items)).toEqual(stripMutationRevision(saved.items));
    expect(imported.items?.[0]).toMatchObject({ type: 'image', mutationRevision: 1 });
    expect(imported.nodes[0]).toMatchObject({ id: node.id, groupId: placement.groupId });
    expect(imported.nodes[0].svgPath).not.toBe(node.svgPath);
    await store.deleteCanvas(source.id);
    expect((await store.readArtboardSvg(imported.id, node.id)).content.toString()).toBe(SVG);
    expect(
      (await store.readCanvasImage(imported.id, photo.imagePath)).content.toString('base64')
    ).toBe(PNG);
    expect(
      (await store.readPluginFile(imported.id, PLUGIN.id, 'main.mjs')).content.toString()
    ).toBe(PLUGIN.files['main.mjs']);
  });

  it('normalizes plugin IDs, entry defaults and JSON-only state with a UTF-8 size limit', () => {
    const input = { sceneType: 'plugin-iframe', pluginId: 'review', pluginEntry: '../index.html' };
    expect(
      normalizeSandboxSpec({ ...input, pluginState: { levels: [1, null, '正常'] } })
    ).toMatchObject({
      sceneType: 'plugin-iframe',
      pluginId: 'review',
      pluginEntry: 'index.html',
      pluginState: { levels: [1, null, '正常'] },
    });
    for (const pluginState of [
      [],
      { incomplete: undefined },
      { nonFinite: Infinity },
      { unicode: '中'.repeat(23_000) },
    ]) {
      expect(normalizeSandboxSpec({ ...input, pluginState }).pluginState).toBeUndefined();
    }
    const cycle: Record<string, unknown> = {};
    cycle.self = cycle;
    expect(normalizeSandboxSpec({ ...input, pluginState: cycle }).pluginState).toBeUndefined();
    expect(
      normalizeSandboxSpec({ ...input, pluginId: '../review', pluginState: {} }).pluginId
    ).toBeUndefined();
  });

  it('installs a local plugin folder with a stage through the CLI and enforces expected revisions', async () => {
    const canvas = await store.create();
    const folder = path.join(workspace, 'plugin-review');
    fs.mkdirSync(path.join(folder, 'ui'), { recursive: true });
    fs.writeFileSync(
      path.join(folder, 'index.html'),
      '<html><script src="ui/main.js"></script></html>'
    );
    fs.writeFileSync(path.join(folder, 'ui', 'main.js'), 'document.body.textContent = "ready";');
    const previousHome = process.env.TAPTAP_MAKER_HOME;
    const previousCode = process.exitCode;
    process.env.TAPTAP_MAKER_HOME = workspace;
    const stdout = jest.spyOn(process.stdout, 'write').mockReturnValue(true);
    const options = { standalone: true, canvas_id: canvas.id, json: true };
    const read = () => JSON.parse(String(stdout.mock.calls[stdout.mock.calls.length - 1]?.[0]));
    try {
      await runSvgCli(
        'plugin',
        {
          ...options,
          dir: folder,
          bind_stage: true,
          stage_id: 'review_stage',
          stage_title: '初稿验收',
          plugin_id: 'review',
        },
        ['push']
      );
      expect(read()).toMatchObject({
        ok: true,
        revision: 2,
        plugin: { id: 'review' },
        stage: {
          id: 'review_stage',
          spec: { sceneType: 'plugin-iframe', pluginId: 'review', title: '初稿验收' },
        },
      });
      expect(
        (await store.readPluginFile(canvas.id, 'review', 'ui/main.js')).content.toString()
      ).toContain('ready');
      await runSvgCli('plugin', options, ['list']);
      expect(read()).toMatchObject({ plugins: [{ id: 'review' }] });
      await runSvgCli('plugin', { ...options, plugin_id: 'review', expected_revision: '1' }, [
        'remove',
      ]);
      expect(read()).toMatchObject({ code: 'REVISION_CONFLICT', revision: 2 });
      await runSvgCli('plugin', { ...options, plugin_id: 'review', expected_revision: '2' }, [
        'remove',
      ]);
      expect(read()).toMatchObject({ ok: true, revision: 3 });
      expect((await store.get(canvas.id)).items?.[0]).not.toHaveProperty('spec.pluginId');
    } finally {
      stdout.mockRestore();
      process.exitCode = previousCode;
      if (previousHome === undefined) delete process.env.TAPTAP_MAKER_HOME;
      else process.env.TAPTAP_MAKER_HOME = previousHome;
    }
  });

  it('serves HTTP plugin and bundle routes with safe defaults and headers', async () => {
    const source = await store.create('便携分享');
    const target = await store.create();
    const previous = process.env.TAPTAP_MAKER_HOME;
    process.env.TAPTAP_MAKER_HOME = workspace;
    const eventStream = new AbortController();
    const server = http.createServer((request, response) => {
      void handleStandaloneSvgEditorRoute({
        request,
        response,
        method: request.method || '',
        pathname: request.url || '',
      })
        .then((handled) => {
          if (!handled) response.writeHead(404).end();
        })
        .catch(() => {
          response.writeHead(500).end();
        });
    });
    try {
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('Expected TCP server');
      const base = 'http://127.0.0.1:' + address.port + '/api/svg-editor/canvases/';
      const seed = await fetch(base + 'seed-tutorial', { method: 'POST' });
      expect(seed.status).toBe(201);
      const seeded = await seed.json();
      expect(seeded).toMatchObject({ canvas: { title: TUTORIAL_CANVAS_TITLE }, reused: false });
      const reopen = await fetch(base + 'seed-tutorial', { method: 'POST' });
      expect(reopen.status).toBe(200);
      expect(await reopen.json()).toMatchObject({ canvas: { id: seeded.canvas.id }, reused: true });
      const sourceBase = base + source.id;
      const targetBase = base + target.id.toUpperCase();
      const pluginUrl = sourceBase + '/plugins/review';
      const jsonRequest = (method: string, payload: unknown): RequestInit => ({
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      expect((await fetch(pluginUrl, jsonRequest('PUT', PLUGIN))).status).toBe(200);
      const listed = await (await fetch(sourceBase + '/plugins')).json();
      expect(listed.plugins[0].entry).toBe(PLUGIN.entry);
      const entry = await fetch(pluginUrl);
      expect(entry.headers.get('content-type')).toBe('text/html; charset=utf-8');
      expect(entry.headers.get('x-content-type-options')).toBe('nosniff');
      expect(entry.headers.get('content-security-policy')).toContain('sandbox allow-scripts');
      expect(entry.headers.get('content-security-policy')).not.toContain('allow-same-origin');
      expect(await entry.text()).toContain('/plugins/review/ui/">');
      expect(await (await fetch(pluginUrl + '/ui/theme.css')).text()).toBe(
        PLUGIN.files['ui/theme.css']
      );
      expect((await fetch(pluginUrl + '/ui/%2e%2e%2fmain.mjs')).status).toBe(400);
      expect((await fetch(pluginUrl + '/%ZZ')).status).toBe(400);
      const copied = await fetch(
        targetBase + '/plugins/copy',
        jsonRequest('POST', {
          sourceCanvasId: source.id.toUpperCase(),
          sourcePluginId: PLUGIN.id,
        })
      );
      expect(copied.status).toBe(200);
      const uploaded = await (
        await fetch(
          sourceBase + '/images',
          jsonRequest('POST', { mimeType: 'image/png', dataBase64: PNG })
        )
      ).json();
      const photo = await (
        await fetch(
          targetBase + '/images/copy',
          jsonRequest('POST', {
            sourceCanvasId: source.id,
            imagePath: uploaded.imagePath,
          })
        )
      ).json();
      expect(photo).toMatchObject({
        naturalWidth: 1,
        naturalHeight: 1,
        byteSize: Buffer.from(PNG, 'base64').length,
      });
      expect(
        Buffer.from(
          await (await fetch(targetBase + '/images/' + photo.imagePath)).arrayBuffer()
        ).toString('base64')
      ).toBe(PNG);
      expect(
        (
          await fetch(
            targetBase + '/images/copy',
            jsonRequest('POST', {
              sourceCanvasId: source.id,
              imagePath: '../outside.png',
            })
          )
        ).status
      ).toBe(400);

      const eventResponse = await fetch(targetBase + '/events', { signal: eventStream.signal });
      expect(eventResponse.headers.get('content-type')).toContain('text/event-stream');
      const events = eventResponse.body!.getReader();
      expect(Buffer.from((await events.read()).value!).toString()).toContain(': connected');
      const camera = { left: 12, top: 16, scale: 2 };
      expect(
        await (await fetch(targetBase + '/camera', jsonRequest('POST', { camera }))).json()
      ).toMatchObject({ camera, revision: target.revision + 1 });
      const spec = { schema: 1, timeline: { durationMs: 1000 }, controls: [] };
      const created = await (
        await fetch(
          targetBase + '/artboards',
          jsonRequest('POST', {
            content: SVG,
            width: 190,
            height: 148,
            spec,
            groupId: 'copied-group',
          })
        )
      ).json();
      expect(created).toMatchObject({
        node: {
          width: 190,
          height: 148,
          groupId: 'copied-group',
          spec: { timeline: { durationMs: 1000 } },
        },
      });
      const importedSvg = await (
        await fetch(
          targetBase + '/import',
          jsonRequest('POST', {
            content: SVG,
            width: 170,
            height: 158,
            spec,
            groupId: 'copied-group',
          })
        )
      ).json();
      expect(importedSvg).toMatchObject({
        node: { width: 170, height: 158, groupId: 'copied-group' },
      });
      const event = Buffer.from((await events.read()).value!).toString();
      expect(event).toMatch(/event: canvas-updated/);
      expect(event).toContain(target.id);
      expect(event).toContain('"revision":');
      await events.cancel();
      expect(
        (await fetch(targetBase + '/artboards/' + created.node.id, { method: 'DELETE' })).status
      ).toBe(200);
      expect(store.activeCanvasId()).toBe(target.id);

      const exported = await fetch(targetBase + '/export-bundle');
      expect(exported.headers.get('content-disposition')).toContain('.smc');
      const imported = await fetch(
        base + 'import-bundle',
        jsonRequest('POST', await exported.json())
      );
      expect(imported.status).toBe(201);
      expect((await imported.json()).canvas.id).not.toBe(target.id);
      const oversize = await fetch(
        base + 'import-bundle',
        jsonRequest('POST', { title: 'x'.repeat(MAX_SVG_CANVAS_BUNDLE_BYTES) })
      );
      expect(oversize.status).toBe(413);
      expect(await oversize.json()).toMatchObject({ code: 'PAYLOAD_TOO_LARGE' });
      expect((await fetch(pluginUrl, { method: 'DELETE' })).status).toBe(200);
      expect((await fetch(pluginUrl)).status).toBe(404);
    } finally {
      eventStream.abort();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      if (previous === undefined) delete process.env.TAPTAP_MAKER_HOME;
      else process.env.TAPTAP_MAKER_HOME = previous;
    }
  });
});
