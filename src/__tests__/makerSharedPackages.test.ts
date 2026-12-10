/**
 * Maker 共享包（maker-canvas / maker-ui-editor）的静态契约与产物检查。
 *
 * 静态部分（package.json、exports、源码边界）总是执行，保证 `npm test` 在未构建 dist 时
 * 也能稳定通过。产物部分只在 dist 存在时执行全量冒烟与 .d.ts 快照断言；
 * `npm run maker:shared:build` 会在构建后强制执行同样的严格校验。
 */

import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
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
  return execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: root,
    encoding: 'utf8',
  });
}

describe('maker-canvas package contract', () => {
  const manifest = readJson(path.join(canvasRoot, 'package.json'));

  test('publishes only dist, license notices, README and CHANGELOG', () => {
    expect(manifest.files).toEqual([
      'dist/',
      'LICENSE',
      'THIRD_PARTY_NOTICES.md',
      'README.md',
      'CHANGELOG.md',
    ]);
    expect(manifest.license).toBe('MIT');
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

  test('publishes only dist, license notices, README and CHANGELOG', () => {
    expect(manifest.files).toEqual([
      'dist/',
      'LICENSE',
      'THIRD_PARTY_NOTICES.md',
      'README.md',
      'CHANGELOG.md',
    ]);
    expect(manifest.license).toBe('MIT');
    expect(manifest.private).toBe(true);
    expect(manifest.type).toBe('module');
  });

  test('declares separate page, browser assembly, and Node tool entries', () => {
    expect(manifest.exports['.'].import).toBe('./dist/page/index.mjs');
    expect(manifest.exports['./page'].import).toBe('./dist/page/index.mjs');
    expect(manifest.exports['./ui-assembly'].import).toBe('./dist/node/ui-assembly.mjs');
    expect(manifest.exports['./ui-assembly/browser']).toEqual({
      types: './dist/types/ui-assembly-browser.d.ts',
      import: './dist/browser/ui-assembly.mjs',
    });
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
      import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
      import { tmpdir } from 'node:os';
      import path from 'node:path';
      const { verifySnapshots } = await import('./scripts/maker-api-surface.mjs');
      const rootDir = mkdtempSync(path.join(tmpdir(), 'stale-snapshot-'));
      try {
        // Self-contained fixture so npm test passes even before shared dist/ is built.
        mkdirSync(path.join(rootDir, 'pkg'), { recursive: true });
        writeFileSync(path.join(rootDir, 'pkg', 'index.d.ts'), 'export declare function demo(): void;' + String.fromCharCode(10));
        const snapshots = [{ output: 'stale.txt', packageRoot: 'pkg', declarations: ['index.d.ts'] }];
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
      } finally {
        rmSync(rootDir, { recursive: true, force: true });
      }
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

  maybe.each(['string', 'object', 'escaped host script'])(
    'builds the 3D preview with %s input',
    (kind) => {
      runNode(`
        import assert from 'node:assert/strict';
        import { Script } from 'node:vm';
        const { getCanvasModelPreviewHtml } = await import('./packages/maker-canvas/dist/model-preview.mjs');
        const scripts = (html) => [...html.matchAll(/<script>([\\s\\S]*?)<\\/script>/gi)].map((match) => match[1]);
        const [client] = scripts(getCanvasModelPreviewHtml());
        assert.ok(client.length > 1000, 'expected the bundled three client');
        new Script(client);
        const hostScript = 'window.modelHost = {};';
        const script = 'window.customPreview = true;';
        switch (${JSON.stringify(kind)}) {
          case 'string':
            assert.deepEqual(scripts(getCanvasModelPreviewHtml(script)), [script]);
            assert.equal(getCanvasModelPreviewHtml(''), getCanvasModelPreviewHtml());
            break;
          case 'object':
            assert.deepEqual(scripts(getCanvasModelPreviewHtml({ hostScript })), [hostScript, client]);
            assert.deepEqual(scripts(getCanvasModelPreviewHtml({ hostScript, script })), [hostScript, script]);
            break;
          case 'escaped host script': {
            const unsafe = 'window.modelHost = "</ScRiPt><script>payload</script>";';
            const safe = 'window.modelHost = "<' + String.fromCharCode(92) + '/script><script>payload<' + String.fromCharCode(92) + '/script>";';
            assert.deepEqual(scripts(getCanvasModelPreviewHtml({ hostScript: unsafe })), [safe, client]);
            assert.deepEqual(scripts(getCanvasModelPreviewHtml(unsafe)), [safe]);
          }
        }
      `);
    }
  );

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

  maybe('assembles identical UI in the browser and Node and validates resource references', () => {
    runNode(`
      import assert from 'node:assert/strict';
      import { webcrypto } from 'node:crypto';
      import { readFileSync } from 'node:fs';
      const node = await import('./packages/maker-ui-editor/dist/node/ui-assembly.mjs');
      const browserFile = './packages/maker-ui-editor/dist/browser/ui-assembly.mjs';
      assert.ok(!/['"]node:|pngjs/.test(readFileSync(browserFile, 'utf8')), 'unexpected Node dependency');
      const browser = await import(browserFile);
      const design = { path: 'assets/design.png', sha256: 'a'.repeat(64), width: 400, height: 800 };
      const bbox = {
        version: 1, coordinateSpace: 'design-pixels', bboxFormat: 'xywh', design,
        cutSource: { ...design, path: 'assets/cut.png' },
        elements: [{ id: 'E001', type: 'button', bbox: [40, 80, 100, 50], parent: null }],
        texts: [{ id: 'T001', text: '购买', bbox: [50, 90, 80, 30], parentId: 'E001',
          align: 'center', color: '#FFFFFF', bold: true, cutout: false }],
      };
      const input = {
        bbox, ui: { id: 'shop', bboxSha256: node.digest(JSON.stringify(bbox)) },
        assets: [{ id: 'button', path: 'assets/button.png', role: 'bound',
          width: 100, height: 50, sha256: 'b'.repeat(64) }],
        bindings: [{ elementId: 'E001', assetId: 'button' }],
        confirmed: true, adaptation: { mode: 'screen', logicalShortSide: 720, safeArea: true },
      };
      const nodeLayout = node.layoutFromBbox(input);
      const nodeResult = node.assemble(nodeLayout);
      Object.defineProperty(globalThis, 'crypto', { value: webcrypto });
      Object.hasOwn = undefined; // The Chrome 74 WebView lacks this API.
      const layout = await browser.layoutFromBbox(input);
      assert.deepEqual(layout, nodeLayout);
      const result = await browser.assemble(layout);
      assert.deepEqual(result, nodeResult);
      const paddedAssets = [{ ...input.assets[0], contentRect: [5, 6, 50, 30] }];
      const cropRequired = /Crop the asset and update its path, dimensions and SHA-256.*button/;
      await assert.rejects(browser.layoutFromBbox({ ...input, assets: paddedAssets }), cropRequired);
      await assert.rejects(browser.assemble({ ...layout, assets: paddedAssets }), cropRequired);
      const fullImageAssets = [{ ...input.assets[0], contentRect: [0, 0, 100, 50] }];
      const fullImageLayout = await browser.layoutFromBbox({ ...input, assets: fullImageAssets });
      assert.deepEqual(await browser.assemble(fullImageLayout), node.assemble(fullImageLayout));
      const valid = browser.checkDocument({ tree: result.ui, resourceExists: (path) => path === 'button.png' });
      assert.equal(valid.errors, 0, JSON.stringify(valid.diagnostics));
      const invalid = browser.checkDocument({ tree: result.ui, resourceExists: () => false });
      assert.equal(invalid.errors, 1);
      assert.ok(invalid.diagnostics.some((item) =>
        item.severity === 'error' && item.pointer.endsWith('/backgroundImage')));
    `);
  });

  maybe('keeps the export snapshots in sync with the declarations', () => {
    const output = runNode(
      `
      import { readFileSync } from 'node:fs';
      const { renderSnapshot, SNAPSHOTS } = await import('./scripts/maker-api-surface.mjs');
      const stale = SNAPSHOTS.filter((snapshot) => {
        return readFileSync(snapshot.output, 'utf8').replace(/\\r\\n/g, '\\n') !== renderSnapshot(snapshot);
      }).map((snapshot) => snapshot.output);
      console.log(JSON.stringify(stale));
    `.replace(/\n\s+/g, '\n')
    );
    expect(JSON.parse(output)).toEqual([]);
  });

  maybe('packs self-contained declarations that pass strict tsc without skipLibCheck', () => {
    const sandbox = mkdtempSync(path.join(os.tmpdir(), 'maker-shared-tgz-tsc-'));
    const resolveNpmCli = (): string | null => {
      const fromEnv = process.env.npm_execpath;
      if (fromEnv && /npm-cli\.js$/i.test(fromEnv) && existsSync(fromEnv)) return fromEnv;
      const nodeDir = path.dirname(process.execPath);
      const candidates = [
        path.join(nodeDir, 'node_modules/npm/bin/npm-cli.js'),
        path.resolve(nodeDir, '../lib/node_modules/npm/bin/npm-cli.js'),
      ];
      return candidates.find((candidate) => existsSync(candidate)) ?? null;
    };
    const packToSandbox = (pkgDir: string): string => {
      const npmCli = resolveNpmCli();
      const args = ['pack', '--silent', '--pack-destination', sandbox];
      const output = npmCli
        ? execFileSync(process.execPath, [npmCli, ...args], { cwd: pkgDir, encoding: 'utf8' })
        : process.platform === 'win32'
          ? execFileSync(
              process.env.ComSpec || 'cmd.exe',
              ['/d', '/s', '/c', `npm.cmd pack --silent --pack-destination "${sandbox}"`],
              { cwd: pkgDir, encoding: 'utf8' }
            )
          : execFileSync('npm', args, { cwd: pkgDir, encoding: 'utf8' });
      return output.trim().split(/\r?\n/).pop()!;
    };
    try {
      const tarballs = new Map<string, string>();
      for (const [pkgDir, pkgName] of [
        [canvasRoot, '@taptap/maker-canvas'],
        [uiEditorRoot, '@taptap/maker-ui-editor'],
      ] as const) {
        const tgzName = packToSandbox(pkgDir);
        const tgzPath = path.join(sandbox, tgzName);
        tarballs.set(pkgName, tgzPath);
        const installDir = path.join(sandbox, 'node_modules', ...pkgName.split('/'));
        mkdirSync(installDir, { recursive: true });
        execFileSync(
          'tar',
          ['-xzf', tgzName, '--strip-components=1', '-C', path.posix.join('node_modules', pkgName)],
          {
            cwd: sandbox,
            stdio: 'pipe',
          }
        );
      }

      expect(tarballs.size).toBe(2);

      const canvasLicense = readFileSync(
        path.join(sandbox, 'node_modules/@taptap/maker-canvas/LICENSE'),
        'utf8'
      );
      const canvasNotices = readFileSync(
        path.join(sandbox, 'node_modules/@taptap/maker-canvas/THIRD_PARTY_NOTICES.md'),
        'utf8'
      );
      expect(canvasLicense).toContain('MIT License');
      expect(canvasNotices).toContain('three.js authors');

      const uiEditorLicense = readFileSync(
        path.join(sandbox, 'node_modules/@taptap/maker-ui-editor/LICENSE'),
        'utf8'
      );
      const uiEditorNotices = readFileSync(
        path.join(sandbox, 'node_modules/@taptap/maker-ui-editor/THIRD_PARTY_NOTICES.md'),
        'utf8'
      );
      expect(uiEditorLicense).toContain('MIT License');
      expect(uiEditorNotices).toContain('Facebook, Inc.');

      // Verify every public entry from packed tarballs resolves cleanly under strict tsc
      // with skipLibCheck: false, preserving field shapes without resolveJsonModule or @types/node.
      writeFileSync(
        path.join(sandbox, 'consumer.ts'),
        [
          "import { getCanvasPageHtml, type CanvasPageHost } from '@taptap/maker-canvas';",
          "import { getCanvasPageHtml as getCanvasPageHtmlBrowser } from '@taptap/maker-canvas/browser';",
          "import { executeDocumentCommand } from '@taptap/maker-canvas/domain';",
          "import type { CanvasDocument } from '@taptap/maker-canvas/contracts';",
          "import { canvasSupportsPlatform } from '@taptap/maker-canvas/contracts/platform';",
          "import { canvasPresets, demoResources, demoResourcesManifest, demoResourceReference, templateModelData, presetData, assetPresetData, modelPresetData, type DemoResource } from '@taptap/maker-canvas/presets';",
          "import { getCanvasModelPreviewHtml, type CanvasModelMesh } from '@taptap/maker-canvas/model-preview';",
          "import { templateCoverNode } from '@taptap/maker-canvas/template-cover';",
          "import { buildUiEditorPageHtml, type UiEditorPageInput } from '@taptap/maker-ui-editor/page';",
          "import { layoutFromBbox, assemble, checkDocument, type UiAssemblyAsset, type UiAssemblyLayout, type AssembledUi } from '@taptap/maker-ui-editor/ui-assembly/browser';",
          'export async function checkUi(input: Parameters<typeof layoutFromBbox>[0]) {',
          '  const layout: UiAssemblyLayout = await layoutFromBbox(input);',
          '  const assets: UiAssemblyAsset[] = layout.assets;',
          '  const { ui }: { ui: AssembledUi } = await assemble(layout);',
          "  return checkDocument({ tree: ui, resourceExists: (path) => assets.some((asset) => asset.path === 'assets/' + path) });",
          '}',
          'export const presetId: string = presetData[0].id;',
          'export const presetNodeId: string = presetData[0].nodes[0].id;',
          'export const assetPresetName: string = assetPresetData[0].name;',
          'export const assetEdgeFrom: string = assetPresetData[0].edges[0].from;',
          'export const modelAssetCopy = { ...modelPresetData.asset };',
          'export const modelViewsAssetCopy = { ...modelPresetData.viewsAsset };',
          'export const modelGenPrompt: string = modelPresetData.generation.prompt;',
          'export const characterModelPath: string = templateModelData.character.model;',
          'export const voxelViewsResourceId: string = templateModelData.voxel.views.resourceId;',
          'export const manifestVersion: number = demoResourcesManifest.version;',
          'export const mutablePresetList: Array<{ id: string }> = presetData;',
          'export const mutableAssetPresetList: Array<{ name: string }> = assetPresetData;',
          'export const refs = [getCanvasPageHtml, getCanvasPageHtmlBrowser, executeDocumentCommand, canvasSupportsPlatform, canvasPresets, demoResources, demoResourcesManifest, demoResourceReference, templateModelData, presetData, assetPresetData, modelPresetData, getCanvasModelPreviewHtml, templateCoverNode, buildUiEditorPageHtml];',
          'export type Types = [CanvasPageHost, CanvasDocument, DemoResource, CanvasModelMesh, UiEditorPageInput];',
        ].join('\n'),
        'utf8'
      );

      writeFileSync(
        path.join(sandbox, 'tsconfig.json'),
        JSON.stringify(
          {
            compilerOptions: {
              noEmit: true,
              strict: true,
              skipLibCheck: false,
              module: 'esnext',
              moduleResolution: 'bundler',
              target: 'ES2022',
              lib: ['ES2022', 'DOM'],
              types: [],
            },
            include: ['consumer.ts'],
          },
          null,
          2
        ),
        'utf8'
      );

      try {
        execFileSync(
          process.execPath,
          [
            path.join(root, 'node_modules/typescript/bin/tsc'),
            '-p',
            path.join(sandbox, 'tsconfig.json'),
          ],
          { cwd: sandbox, encoding: 'utf8', stdio: 'pipe' }
        );
      } catch (error) {
        const execError = error as { stdout?: string; stderr?: string; message?: string };
        const details = [execError.stdout, execError.stderr].filter(Boolean).join('\n').trim();
        throw new Error(details || execError.message || String(error));
      }
    } finally {
      rmSync(sandbox, { recursive: true, force: true });
    }
  });
});
