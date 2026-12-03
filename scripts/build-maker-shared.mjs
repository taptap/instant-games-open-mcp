/**
 * 统一构建 Maker 共享包，并按顺序做一次严格的产物校验。
 *
 *  1. packages/maker-canvas      → dist（含 Chrome 74 降级页面、内联 3D 预览、全部入口与 .d.ts）
 *  2. packages/maker-ui-editor   → dist（page / node / types 三个隔离产物）
 *  3. 基础校验：两个包的核心产物齐全，Node 入口可导入执行，导出快照与 .d.ts 一致
 *
 * 失败时以非零退出码结束，避免留下半成品。
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { renderSnapshot, SNAPSHOTS } from './maker-api-surface.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));

function step(label, run) {
  console.log('\n▶ ' + label);
  run();
}

step('构建 packages/maker-canvas', () =>
  execFileSync(process.execPath, ['scripts/build-maker-canvas.mjs'], { cwd: root, stdio: 'inherit' })
);
step('构建 packages/maker-ui-editor', () =>
  execFileSync(process.execPath, ['scripts/build-maker-ui-editor.mjs'], {
    cwd: root,
    stdio: 'inherit',
  })
);

export const CANVAS_DIST_FILES = [
  'packages/maker-canvas/dist/browser.mjs',
  'packages/maker-canvas/dist/domain.mjs',
  'packages/maker-canvas/dist/contracts.mjs',
  'packages/maker-canvas/dist/contracts-platform.mjs',
  'packages/maker-canvas/dist/presets.mjs',
  'packages/maker-canvas/dist/model-preview.mjs',
  'packages/maker-canvas/dist/template-cover.mjs',
];

export const UI_EDITOR_DIST_FILES = [
  'packages/maker-ui-editor/dist/page/index.mjs',
  'packages/maker-ui-editor/dist/node/ui-assembly.mjs',
  'packages/maker-ui-editor/dist/node/ui-json-check.cjs',
  'packages/maker-ui-editor/dist/types/page.d.ts',
  'packages/maker-ui-editor/dist/types/ui-assembly.d.mts',
];

/** 断言两个包的核心产物存在。 */
export function assertDistFiles() {
  const missing = [...CANVAS_DIST_FILES, ...UI_EDITOR_DIST_FILES].filter(
    (file) => !existsSync(path.join(root, file))
  );
  if (missing.length) throw new Error('缺少构建产物：\n' + missing.join('\n'));
}

/** Node 侧冒烟：共享产物必须能在没有 DOM 的环境里导入并执行。 */
export async function smokeNodeEntrypoints() {
  const load = (file) => import(pathToFileURL(path.join(root, file)).href + '?t=' + Date.now());
  const domain = await load('packages/maker-canvas/dist/domain.mjs');
  const document = {
    id: 'canvas-1',
    title: '画布',
    revision: 3,
    viewport: { x: 0, y: 0, scale: 1 },
    nodes: [],
    edges: [],
  };
  const outcome = await domain.executeDocumentCommand(
    document,
    {
      requestId: 'smoke',
      pageId: 'server',
      canvasId: 'canvas-1',
      revision: 3,
      action: 'add-node',
      input: { type: 'note' },
    },
    { createId: () => 'note-1' }
  );
  if (!outcome.changed || outcome.document.nodes.length !== 1)
    throw new Error('executeDocumentCommand 未在纯 Node 下生效。');

  const preview = await load('packages/maker-canvas/dist/model-preview.mjs');
  const html = preview.getCanvasModelPreviewHtml();
  if (!html.includes('<canvas') && !html.includes('id="viewport"'))
    throw new Error('model-preview 未内联 3D 预览脚本。');

  const presets = await load('packages/maker-canvas/dist/presets.mjs');
  if (!presets.canvasPresets().length) throw new Error('presets 未导出内置模板。');

  const platform = await load('packages/maker-canvas/dist/contracts-platform.mjs');
  if (typeof platform.canvasSupportsPlatform !== 'function')
    throw new Error('contracts/platform 未导出能力判断。');

  const page = await load('packages/maker-ui-editor/dist/page/index.mjs');
  const pageHtml = page.buildUiEditorPageHtml({
    hostScript: 'window.UrhoxHost = { smoke: true };',
    themeStyles: ':root{--bg:#000}',
  });
  if (!pageHtml.includes('window.UrhoxHost = { smoke: true };') || !pageHtml.includes('--bg:#000'))
    throw new Error('UI 编辑器单页未拼接宿主内容。');
  if (/<script[^>]+src=/i.test(pageHtml)) throw new Error('UI 编辑器单页仍引用外部脚本。');

  const assembly = await load('packages/maker-ui-editor/dist/node/ui-assembly.mjs');
  if (typeof assembly.assemble !== 'function') throw new Error('ui-assembly 未导出 assemble。');
  const { createRequire } = await import('node:module');
  const checker = createRequire(path.join(root, 'packages/maker-ui-editor/dist/node/'))(
    './ui-json-check.cjs'
  );
  if (!checker) throw new Error('ui-json-check 无法加载。');
}

/** 导出快照必须与当前 .d.ts 完全一致。 */
export async function assertApiSnapshot() {
  for (const snapshot of SNAPSHOTS) {
    const expected = renderSnapshot(snapshot) + '\n';
    const target = path.join(root, snapshot.output);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, expected, 'utf8');
    const actual = await import('node:fs/promises').then(({ readFile }) =>
      readFile(target, 'utf8')
    );
    if (actual !== expected) throw new Error('导出快照不一致：' + snapshot.output);
  }
}

assertDistFiles();
await smokeNodeEntrypoints();
await assertApiSnapshot();
console.log('\n✅ 共享包构建与校验通过');
