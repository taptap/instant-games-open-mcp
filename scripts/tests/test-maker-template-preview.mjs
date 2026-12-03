import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-template-preview-'));
let browser, server, page;
let paidRequests = 0;
const browserErrors = [];
try {
  const root = execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim();
  const playwright = await import(
    process.env.PLAYWRIGHT_MODULE || pathToFileURL(path.join(root, 'playwright/index.mjs')).href
  );
  const previewClient = await build({
    entryPoints: [path.join(repo, 'src/maker/canvas/modelPreviewClient.ts')],
    bundle: true,
    platform: 'browser',
    format: 'iife',
    write: false,
  });
  const bundle = path.join(temporary, 'harness.mjs');
  await build({
    stdin: {
      contents:
        'export { startConsoleServer } from "./src/maker/console/server.ts"; export { ConsoleProjects } from "./src/maker/console/projects.ts"; export { MakerCanvasFiles } from "./src/maker/canvas/files.ts"; export { snapshotCanvasSource } from "./src/maker/canvas/dependencies.ts";',
      resolveDir: repo,
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: bundle,
    define: { __MAKER_MODEL_PREVIEW_SCRIPT__: JSON.stringify(previewClient.outputFiles[0].text) },
    external: ['./native/index.js'],
    logLevel: 'silent',
    banner: {
      js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);',
    },
  });
  const { startConsoleServer, ConsoleProjects, MakerCanvasFiles, snapshotCanvasSource } =
    await import(pathToFileURL(bundle).href);
  const project = path.join(temporary, 'project');
  fs.mkdirSync(path.join(project, '.maker-mcp'), { recursive: true });
  fs.mkdirSync(path.join(project, '.project'), { recursive: true });
  fs.writeFileSync(
    path.join(project, '.maker-mcp/config.json'),
    JSON.stringify({ project_id: 'canvas-ui-test' })
  );
  fs.writeFileSync(
    path.join(project, '.project/project.json'),
    JSON.stringify({ taptap_publish: { title: '画布自动验收' } })
  );
  fs.writeFileSync(path.join(project, '.gitignore'), '.maker' + String.fromCharCode(10));
  execFileSync('git', ['init'], { cwd: project, stdio: 'ignore' });
  const registry = new ConsoleProjects(path.join(temporary, 'registry.json'));
  const entry = registry.add(project);
  server = await startConsoleServer({
    registry,
    execute: async () => {
      throw new Error('验收不执行项目任务');
    },
    html: '',
    version: 'ui-test',
    remoteProxyManager: {
      listTools: async () => [],
      closeAll: async () => {},
      callTool: async () => {
        paidRequests++;
        throw new Error('验收禁止远端生成');
      },
    },
  });
  const files = new MakerCanvasFiles(project);
  const canvas = await files.create('画布自动验收');
  await files.setActiveCanvasId(canvas.id);
  browser = await playwright.chromium.launch({
    headless: true,
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
      : {}),
  });
  page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  // Exercise the browser download path without opening the native save dialog.
  await page.addInitScript(() => { window.showSaveFilePicker = undefined; });
  page.setDefaultTimeout(7000);
  page.on('pageerror', (error) => browserErrors.push(error.message));
  const template = files.getTemplate('7e1cb6ad-732f-4dc3-a951-000000000015');
  const prepared = await files.prepareTemplate(template.id, canvas.id);
  const custom = await files.saveTemplate({
    ...prepared,
    id: randomUUID(),
    revision: 0,
    name: 'Preview custom fixture',
  });
  const original = JSON.stringify(await files.load(canvas.id));
  await page.goto(server.origin + '/canvas?project=' + entry.key);
  await page.locator('#add-template').click();
  await page.locator('.workflow-template-row').first().waitFor();
  const writes = [];
  page.on('request', (request) => {
    if (
      request.method() !== 'GET' &&
      !request.url().includes('/cover?') &&
      !request.url().includes('/automation/')
    )
      writes.push(request.url());
  });
  const preview = page.getByRole('dialog', { name: '模板流程预览', exact: true });
  async function open(id) {
    await page.locator('[data-template-id="' + id + '"] .template-preview').click();
    await preview.locator('.template-preview-card').first().waitFor();
  }
  await page.locator('.template-search').fill(template.name);
  const skillLink = page.locator(
    '[data-template-id="7e1cb6ad-732f-4dc3-a951-000000000015"] .template-card-metadata a'
  );
  assert.equal(await skillLink.innerText(), 'Skill · maker-ui-bbox-workflow');
  assert.equal(await skillLink.getAttribute('target'), '_blank');
  const skillUrl = new URL(await skillLink.getAttribute('href'), server.origin);
  assert.equal(skillUrl.searchParams.get('project'), entry.key);
  assert.equal(skillUrl.searchParams.get('skill'), 'maker-ui-bbox-workflow');
  assert.equal(skillUrl.searchParams.get('page'), 'documents');

  await open(template.id);
  const panelBounds = await preview.boundingBox();
  const close = preview.getByRole('button', { name: '关闭', exact: true });
  assert.equal(await close.innerText(), '×');
  const closeBounds = await close.boundingBox();
  assert(closeBounds.y - panelBounds.y < 32);
  assert(panelBounds.x + panelBounds.width - closeBounds.x - closeBounds.width < 32);
  const bundled = template.edges.filter((edge) => edge.kind === 'resource-bundle');
  assert.equal(await preview.locator('.template-preview-card').count(), template.nodes.length - bundled.length);
  assert.equal(await preview.locator('.template-preview-category').count(), bundled.length);
  assert.equal(
    await preview.locator('.template-preview-wires path').count(),
    template.edges.length - bundled.length
  );
  assert.equal(
    await preview
      .locator('.template-preview-card button, .template-preview-card input, video, iframe')
      .count(),
    0
  );
  await page.waitForFunction(() => {
    const cards = [...document.querySelectorAll('.template-preview-content:not(.template-preview-assets)')];
    return cards.length && cards.every((el) => el.querySelector('img')?.naturalWidth) &&
      document.querySelector('.template-preview-asset img')?.naturalWidth;
  });
  const viewport = preview.locator('.template-preview-viewport');
  const transform = () =>
    preview.locator('.template-preview-world').evaluate((el) => el.style.transform);
  const initial = await transform();
  await preview.getByRole('button', { name: '放大', exact: true }).click();
  assert.notEqual(await transform(), initial);
  const box = await viewport.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 50, box.y + box.height / 2 + 30);
  await page.mouse.up();
  await preview.getByRole('button', { name: '全景', exact: true }).click();
  assert.equal(await transform(), initial);
  await page.keyboard.press('Delete');
  await page.keyboard.press('Control+z');
  await preview.getByRole('button', { name: '铺满窗口' }).click();
  await preview.getByRole('button', { name: '还原窗口' }).click();
  await page.screenshot({ path: '/tmp/maker-template-preview.png' });
  await page.keyboard.press('Escape');
  await preview.waitFor({ state: 'detached' });
  assert.equal(await page.locator('.template-search').inputValue(), template.name);
  await page.locator('.template-search').fill(custom.name);
  await open(custom.id);
  await preview.getByRole('button', { name: '关闭', exact: true }).click();
  await page.route('**/preview-image?**', (route) => route.fulfill({ status: 404 }));
  await open(custom.id);
  const retry = preview.getByRole('button', { name: '图片未能显示 · 重试' }).first();
  await retry.waitFor();
  await page.unroute('**/preview-image?**');
  await retry.click();
  await preview.locator('.template-preview-content img').first().waitFor();
  await preview.getByRole('button', { name: '关闭', exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await open(custom.id);
  const bounds = await preview.boundingBox();
  assert(bounds.width <= 390 && bounds.height <= 844);
  await page.screenshot({ path: '/tmp/maker-template-preview-mobile.png' });
  await preview.getByRole('button', { name: '关闭', exact: true }).click();
  assert.equal(JSON.stringify(await files.load(canvas.id)), original);
  assert.deepEqual(writes, []);
  assert.equal(paidRequests, 0);
  assert.deepEqual(browserErrors, []);
  await page.unroute('**/preview-image?**');
  await page.setViewportSize({ width: 1440, height: 1000 });
  const customRow = page.locator('[data-template-id="' + custom.id + '"]');
  await customRow.locator('.template-more summary').click();
  const downloadPromise = page.waitForEvent('download');
  await customRow.getByRole('button', { name: '导出 ZIP', exact: true }).click();
  const download = await downloadPromise;
  assert(download.suggestedFilename().endsWith('.maker-template.zip'));
  const zipPath = path.join(temporary, 'shared-template.zip');
  await download.saveAs(zipPath);
  await page.getByRole('button', { name: '导入 ZIP', exact: true }).click();
  await page.getByLabel('模板 ZIP 文件', { exact: true }).setInputFiles(zipPath);
  await page.getByRole('button', { name: '导入', exact: true }).click();
  await page.locator('.template-library').waitFor();
  const imported = (await files.listTemplatePage()).items.find((item) => item.id !== custom.id);
  assert(imported);
  assert.equal(imported.name, custom.name);
  assert.deepEqual(imported.skills, custom.skills);
  await open(imported.id);
  await page.waitForFunction(() =>
    [...document.querySelectorAll('.template-workflow-preview img')].every(
      (img) => img.complete && img.naturalWidth > 0
    )
  );
  assert.equal(await preview.locator('.template-preview-card').count(), custom.nodes.length);
  assert.equal(JSON.stringify(await files.load(canvas.id)), original);
  assert.equal(writes.filter((url) => url.endsWith('/templates/import')).length, 1);
  assert.equal(paidRequests, 0);
  assert.deepEqual(browserErrors, []);
  await preview.getByRole('button', { name: '关闭', exact: true }).click();
  await page.locator('.template-search').fill('');
  await page.getByRole('button', { name: '全部', exact: true }).click();
  for (const suffix of [
    '000001',
    '000002',
    '000003',
    '000004',
    '000005',
    '000006',
    '000008',
    '000009',
    '000010',
    '000011',
    '000014',
  ]) {
    await open('7e1cb6ad-732f-4dc3-a951-000000' + suffix);
    // Additional cutouts load only after their category is expanded and scrolled into view.
    for (const summary of await preview.locator('.template-preview-category summary').all()) await summary.click();
    for (const asset of await preview.locator('.template-preview-asset').all()) {
      await asset.scrollIntoViewIfNeeded();
      await asset.locator('img').waitFor();
    }
    if (suffix === '000004') {
      const frame = preview.locator('iframe');
      await frame.waitFor();
      await frame.contentFrame().locator('canvas').waitFor();
      await page.waitForFunction(
        () => {
          const frame = document.querySelector('.template-workflow-preview iframe');
          return frame?.contentDocument?.body.dataset.state === 'ready';
        },
        undefined,
        { timeout: 15000 }
      );
      assert(!(await preview.innerText()).includes('暂无多视图示例'));
    } else if (['000001', '000002', '000003'].includes(suffix)) {
      const expected = suffix === '000002' ? 4 : 1;
      await page.waitForFunction((count) => {
        const covers = [...document.querySelectorAll('.template-preview-content canvas')];
        return (
          covers.length === count &&
          covers.every((canvas) =>
            canvas
              .getContext('2d')
              .getImageData(0, 0, canvas.width, canvas.height)
              .data.some((value) => value > 0)
          )
        );
      }, expected);
      assert.equal(await preview.getByText('视频 · 抽帧预览', { exact: true }).count(), expected);
      assert.equal(await preview.locator('video').count(), 0);
    } else {
      await page.waitForFunction(() => {
        const images = [...document.querySelectorAll('.template-workflow-preview img')];
        return (
          images.length > 0 &&
          images.every((img) => img.complete && img.naturalWidth > 0) &&
          !document.querySelector('.template-workflow-preview').textContent.includes('图片加载中')
        );
      });
      assert.equal(await preview.getByText('图片不可用', { exact: true }).count(), 0);
    }
    assert(
      !(await preview.innerText()).includes('暂无'),
      'Official template is missing example assets: ' + suffix
    );
    await page.waitForFunction(
      () => {
        const dialog = document.querySelector('.template-workflow-preview');
        return (
          !dialog.textContent.includes('图片加载中') &&
          [...dialog.querySelectorAll('img')].every((img) => img.complete && img.naturalWidth > 0)
        );
      },
      undefined,
      { timeout: 30000 }
    );
    assert.equal(await preview.getByText('图片不可用', { exact: true }).count(), 0);
    await page.screenshot({ path: '/tmp/maker-template-preview-' + suffix + '.png' });
    await preview.getByRole('button', { name: '关闭', exact: true }).click();
  }
  assert.equal(paidRequests, 0);
  assert.deepEqual(browserErrors, []);
  console.log(
    'PASS: custom ZIP download -> upload -> new template -> preview, original canvas unchanged'
  );
  const restoredCanvas = await files.create('Restored UI workflow');
  await files.setActiveCanvasId(restoredCanvas.id);
  await page.goto(server.origin + '/canvas?project=' + entry.key);
  await page.locator('#add-template').click();
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith('/canvases/' + restoredCanvas.id) &&
      response.request().method() === 'PUT'
  );
  await page
    .locator('[data-template-id="7e1cb6ad-732f-4dc3-a951-000000000015"] .template-add')
    .click();
  await page.waitForFunction(() => !document.querySelector('.template-library[open]'));
  assert.equal((await saved).status(), 200);
  const restored = await files.load(restoredCanvas.id);
  const recognition = restored.nodes.find((node) => node.uiRecognition?.inputRole === 'design');
  assert.equal(recognition.type, 'image');
  assert(recognition.assetPath);
  const cut = restored.nodes.find((node) => node.uiRecognition?.inputRole === 'text-free');
  assert.equal(cut.uiRecognition.results.length, 0);
  assert.equal(cut.templatePending, true);
  assert.equal(restored.nodes.length, 5);
  assert.deepEqual(restored.nodes.filter((node) => node.uiAtlasGroup).map((node) => node.uiAtlasGroup), ['background']);
  assert.equal(restored.nodes.find((node) => node.type === 'section').templateCliOnly, true);
  assert.equal(paidRequests, 0);
  assert.deepEqual(browserErrors, []);
  console.log(
    'PASS: adding the UI preset retains example images and edges, and requires fresh recognition'
  );
  console.log(
    'PASS: builtin/custom preview, images, wires, zoom/pan/fit, modal lifecycle, missing images, mobile, no canvas writes or generation'
  );
} catch (error) {
  console.error(browserErrors, await page?.locator('body').innerText());
  throw error;
} finally {
  await browser?.close();
  await server?.close();
  fs.rmSync(temporary, { recursive: true, force: true });
}
