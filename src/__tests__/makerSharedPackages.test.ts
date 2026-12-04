/**
 * Maker 共享包（maker-canvas / maker-ui-editor）的静态契约与产物检查。
 *
 * 静态部分（package.json、exports、源码边界）总是执行，保证 `npm test` 在未构建 dist 时
 * 也能稳定通过。产物部分只在 dist 存在时执行全量冒烟与 .d.ts 快照断言；
 * `npm run maker:shared:build` 会在构建后强制执行同样的严格校验。
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '../..');
const canvasRoot = path.join(root, 'packages/maker-canvas');
const uiEditorRoot = path.join(root, 'packages/maker-ui-editor');

function readJson(file: string) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** dist 缺失时跳过产物断言，但不让测试失败。 */
const canvasBuilt = existsSync(path.join(canvasRoot, 'dist', 'domain.mjs'));
const uiEditorBuilt = existsSync(path.join(uiEditorRoot, 'dist', 'page', 'index.mjs'));
const built = canvasBuilt && uiEditorBuilt;

/** Jest 的 VM 环境不能 import 构建出的 .mjs，改由子进程 node 执行同一段检查。 */
function runNode(script: string): string {
  return execFileSync(process.execPath, ['-e', script], { cwd: root, encoding: 'utf8' });
}

describe('maker-canvas package contract', () => {
  const manifest = readJson(path.join(canvasRoot, 'package.json'));

  test('publishes only dist, README and CHANGELOG', () => {
    expect(manifest.files).toEqual(['dist/', 'README.md', 'CHANGELOG.md']);
    expect(manifest.private).toBe(true);
  });

  test('declares every documented export entry with matching types', () => {
    const entries = [
      '.',
      './browser',
      './domain',
      './contracts',
      './contracts/platform',
      './presets',
      './model-preview',
      './template-cover',
    ];
    expect(Object.keys(manifest.exports).sort()).toEqual([...entries].sort());
    for (const entry of entries) {
      const target = manifest.exports[entry];
      expect(target.types).toMatch(/^\.\/dist\/types\/.+\.d\.ts$/);
      expect(target.import).toMatch(/^\.\/dist\/.+\.mjs$/);
    }
  });

  test('does not declare three because the model preview inlines it', () => {
    // dist/model-preview.mjs bundles three and OrbitControls, so consumers need no runtime three.
    expect(manifest.peerDependencies?.three).toBeUndefined();
    expect(manifest.peerDependenciesMeta?.three).toBeUndefined();
    expect(manifest.dependencies?.three).toBeUndefined();
  });

  test('keeps three in the root package dependencies for the Node preview', () => {
    const rootManifest = readJson(path.join(root, 'package.json'));
    expect(rootManifest.dependencies.three).toBe('0.180.0');
    expect(rootManifest.devDependencies.three).toBeUndefined();
  });

  test('source never imports legacy or src/maker', () => {
    const sourceRoot = path.join(canvasRoot, 'src');
    const files = readdirSync(sourceRoot, { recursive: true })
      .map(String)
      .filter((file) => file.endsWith('.ts'));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const source = readFileSync(path.join(sourceRoot, file), 'utf8');
      expect({ file, legacy: /from\s+['"][^'"]*legacy\//.test(source) }).toEqual({
        file,
        legacy: false,
      });
      expect({ file, maker: /from\s+['"][^'"]*src\/maker\//.test(source) }).toEqual({
        file,
        maker: false,
      });
    }
  });

  test('old src/maker/canvas paths stay as thin re-exports', () => {
    const shims = [
      'src/maker/canvas/presets.ts',
      'src/maker/canvas/assetPresets.ts',
      'src/maker/canvas/modelMesh.ts',
      'src/maker/canvas/modelPreviewPage.ts',
      'src/maker/canvas/templateModelPreview.ts',
    ];
    for (const shim of shims) {
      const source = readFileSync(path.join(root, shim), 'utf8');
      expect({ shim, forwards: /packages\/maker-canvas\/src\//.test(source) }).toEqual({
        shim,
        forwards: true,
      });
    }
  });
});

describe('maker-ui-editor package contract', () => {
  const manifest = readJson(path.join(uiEditorRoot, 'package.json'));

  test('publishes only dist, README and CHANGELOG', () => {
    expect(manifest.files).toEqual(['dist/', 'README.md', 'CHANGELOG.md']);
    expect(manifest.private).toBe(true);
    expect(manifest.type).toBe('module');
  });

  test('separates the browser page from the two Node tools', () => {
    expect(manifest.exports['.'].import).toBe('./dist/page/index.mjs');
    expect(manifest.exports['./page'].import).toBe('./dist/page/index.mjs');
    expect(manifest.exports['./ui-assembly'].import).toBe('./dist/node/ui-assembly.mjs');
    expect(manifest.exports['./ui-json-check'].require).toBe('./dist/node/ui-json-check.cjs');
    expect(manifest.exports['./ui-json-check'].default).toBe('./dist/node/ui-json-check.cjs');
  });

  test('only depends on maker-canvas source, never the reverse', () => {
    // The page composition is shared with the console build, so the canvas imports live there.
    const core = readFileSync(path.join(root, 'scripts/maker-ui-editor-page-core.mjs'), 'utf8');
    expect(core).toContain('packages/maker-canvas/src/browser/webTooltip.ts');
    expect(core).toContain('packages/maker-canvas/src/browser/wheel.ts');

    const canvasSources = readdirSync(path.join(canvasRoot, 'src'), { recursive: true })
      .map(String)
      .filter((file) => file.endsWith('.ts'));
    for (const file of canvasSources) {
      const source = readFileSync(path.join(canvasRoot, 'src', file), 'utf8');
      // The package import is the boundary; `uiEditor` option names are unrelated.
      expect({ file, uiEditor: /maker-ui-editor/.test(source) }).toEqual({
        file,
        uiEditor: false,
      });
    }
  });

  test('keeps the shared build ordered and self-checking', () => {
    const script = readFileSync(path.join(root, 'scripts/build-maker-shared.mjs'), 'utf8');
    expect(script.indexOf('build-maker-canvas.mjs')).toBeLessThan(
      script.indexOf('build-maker-ui-editor.mjs')
    );
    expect(script).toContain('assertDistFiles');
    expect(script).toContain('smokeNodeEntrypoints');
    expect(script).toContain('assertApiSnapshot');
  });

  test('never rewrites the snapshot it verifies', () => {
    const gate = readFileSync(path.join(root, 'scripts/build-maker-shared.mjs'), 'utf8');
    expect(gate).not.toMatch(/writeFile/);
    expect(gate).not.toMatch(/writeSnapshots/);

    const surface = readFileSync(path.join(root, 'scripts/maker-api-surface.mjs'), 'utf8');
    const verify = surface.slice(
      surface.indexOf('export function verifySnapshots'),
      surface.indexOf('const invokedDirectly')
    );
    expect(verify).not.toMatch(/writeFileSync|writeSnapshots/);
  });

  test('fails a stale snapshot instead of silently accepting it', () => {
    const output = runNode(
      `
      import { mkdtempSync, writeFileSync } from 'node:fs';
      import { tmpdir } from 'node:os';
      import path from 'node:path';
      const { verifySnapshots } = await import('./scripts/maker-api-surface.mjs');
      const rootDir = mkdtempSync(path.join(tmpdir(), 'stale-snapshot-'));
      // A stale snapshot the gate must reject.
      const snapshots = [{ output: 'stale.txt', packageRoot: 'packages/maker-canvas',
        declarations: ['dist/types/domain.d.ts'] }];
      const results = {};
      try {
        verifySnapshots({ snapshots, rootDir });
        results.missing = 'accepted';
      } catch (error) {
        results.missing = /快照文件不存在/.test(error.message) ? 'rejected' : 'wrong-error';
      }
      writeFileSync(path.join(rootDir, 'stale.txt'), 'out-of-date' + String.fromCharCode(10));
      try {
        verifySnapshots({ snapshots, rootDir });
        results.stale = 'accepted';
      } catch (error) {
        results.stale = /不一致/.test(error.message) ? 'rejected' : 'wrong-error';
      }
      console.log(JSON.stringify(results));
    `.replace(/\n\s+/g, '\n')
    );
    expect(JSON.parse(output)).toEqual({ missing: 'rejected', stale: 'rejected' });
  });
});

describe('shared package build artifacts', () => {
  const maybe = built ? test : test.skip;

  maybe('runs executeDocumentCommand in pure Node', () => {
    const output = runNode(
      `
      const m = await import('./packages/maker-canvas/dist/domain.mjs');
      const document = { id: 'canvas-1', title: '画布', revision: 3,
        viewport: { x: 0, y: 0, scale: 1 }, nodes: [], edges: [] };
      const outcome = await m.executeDocumentCommand(document, {
        requestId: 'test', pageId: 'server', canvasId: 'canvas-1', revision: 3,
        action: 'add-node', input: { type: 'note' } }, { createId: () => 'note-1' });
      console.log(JSON.stringify({ changed: outcome.changed, nodes: outcome.document.nodes.length }));
    `.replace(/\n\s+/g, '\n')
    );
    expect(JSON.parse(output)).toEqual({ changed: true, nodes: 1 });
  });

  maybe('imports every canvas dist entry', () => {
    const output = runNode(
      `
      const preview = await import('./packages/maker-canvas/dist/model-preview.mjs');
      const presets = await import('./packages/maker-canvas/dist/presets.mjs');
      const platform = await import('./packages/maker-canvas/dist/contracts-platform.mjs');
      const cover = await import('./packages/maker-canvas/dist/template-cover.mjs');
      console.log(JSON.stringify({
        viewport: preview.getCanvasModelPreviewHtml().includes('id="viewport"'),
        presets: presets.canvasPresets().length,
        platform: typeof platform.canvasSupportsPlatform,
        cover: typeof cover.templateCoverNode,
      }));
    `.replace(/\n\s+/g, '\n')
    );
    const result = JSON.parse(output);
    // The 3D preview script is inlined: no extra file is needed to produce the page.
    expect(result.viewport).toBe(true);
    expect(result.presets).toBeGreaterThan(0);
    expect(result.platform).toBe('function');
    expect(result.cover).toBe('function');
  });

  maybe('builds the ui editor page with zero external file IO', () => {
    const output = runNode(
      `
      const page = await import('./packages/maker-ui-editor/dist/page/index.mjs');
      const html = page.buildUiEditorPageHtml({
        hostScript: 'window.UrhoxHost = {};', themeStyles: ':root{--bg:#101010}' });
      console.log(JSON.stringify({
        host: html.includes('window.UrhoxHost = {};'),
        theme: html.includes('--bg:#101010'),
        externalScript: /<script[^>]+src=/i.test(html),
        consoleTheme: html.includes('console-theme'),
      }));
    `.replace(/\n\s+/g, '\n')
    );
    expect(JSON.parse(output)).toEqual({
      host: true,
      theme: true,
      externalScript: false,
      consoleTheme: false,
    });
  });

  maybe('exposes demo resource helpers from ./presets in pure Node', () => {
    const output = runNode(`
      const presets = await import('./packages/maker-canvas/dist/presets.mjs');
      const id = Object.keys(presets.demoResources)[0];
      const reference = presets.demoResourceReference(id);
      console.log(JSON.stringify({
        count: Object.keys(presets.demoResources).length,
        info: presets.demoResourceInfo(id).file === presets.demoResources[id].file,
        reference: reference.startsWith('maker-demo/'),
        valid: presets.isDemoResourceReference(reference),
        roundTrip: presets.demoResourceIdFromReference(reference) === id,
        manifest: typeof presets.demoResourcesManifest.resources,
      }));
    `);
    const result = JSON.parse(output);
    expect(result.count).toBeGreaterThan(0);
    expect(result).toMatchObject({
      info: true,
      reference: true,
      valid: true,
      roundTrip: true,
      manifest: 'object',
    });
  });

  maybe('imports both Node tools', () => {
    const output = runNode(
      `
      import { createRequire } from 'node:module';
      const assembly = await import('./packages/maker-ui-editor/dist/node/ui-assembly.mjs');
      const require = createRequire(process.cwd() + '/packages/maker-ui-editor/dist/node/');
      const checker = require('./ui-json-check.cjs');
      console.log(JSON.stringify({
        assemble: typeof assembly.assembleUiInput,
        checker: typeof checker,
      }));
    `.replace(/\n\s+/g, '\n')
    );
    expect(JSON.parse(output).assemble).toBe('function');
    expect(JSON.parse(output).checker).not.toBe('undefined');
  });

  maybe('keeps the export snapshots in sync with the declarations', () => {
    const output = runNode(
      `
      import { readFileSync } from 'node:fs';
      const { renderSnapshot, SNAPSHOTS } = await import('./scripts/maker-api-surface.mjs');
      const stale = SNAPSHOTS.filter((snapshot) => {
        return readFileSync(snapshot.output, 'utf8') !== renderSnapshot(snapshot);
      }).map((snapshot) => snapshot.output);
      console.log(JSON.stringify(stale));
    `.replace(/\n\s+/g, '\n')
    );
    expect(JSON.parse(output)).toEqual([]);
  });
});
