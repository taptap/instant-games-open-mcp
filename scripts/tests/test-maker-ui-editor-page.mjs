// Browser check of the single-page UI editor with a stub host (no console server).
//   node scripts/tests/test-maker-ui-editor-page.mjs   (Playwright as in test-maker-ui-editor.mjs)
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { Script } from 'node:vm';
import { pathToFileURL } from 'node:url';
import { buildUiEditorPageHtml } from '../build-maker-ui-editor-page.mjs';

const hostScript = `
var verifyDocumentLoading = new URLSearchParams(location.search).has("document-loading");
window.UrhoxHost = {
  layout: { inspectorOnSelection: verifyDocumentLoading },
  fileRoot: "/files?path=",
  initialUi: "assets/ui/main.ui.json",
  assetUrl: function (assetRoot, encoded, options) {
    window.__lastAssetRevision = options && options.revision ? options.revision : 0;
    return assetRoot + encoded + (options && options.revision ? "&rev=" + options.revision : "");
  },
  subscribeExternalChanges: function (listener) {
    window.__emitExternalChange = listener;
    return function () { window.__externalUnsubscribed = true; };
  },
  manifest: async function () {
    function item(p, kind) {
      return { path: "/files?path=" + p.split("/").map(encodeURIComponent).join("/"), name: p.split("/").pop(),
        dir: p.split("/").slice(0, -1).join("/"), kind: kind, ref: p.replace(/^assets\\//, ""),
        assetRoot: "/files?path=assets/", hasMeta: true };
    }
    var ui = [item("assets/ui/main.ui.json", "ui")];
    if (verifyDocumentLoading) {
      ui.push(item("assets/ui/next.ui.json", "ui"));
      await new Promise(resolve => { window.__finishManifest = resolve; });
    }
    return { name: "page", ui: ui,
      assets: [item("assets/image/a b.png", "image"), item("assets/ui/main.reference.png", "image")],
      config: { orientation: "portrait" } };
  },
  readText: async function (url) {
    if (verifyDocumentLoading && url.endsWith("next.ui.json")) {
      return new Promise((resolve, reject) => { window.__finishDocument = { resolve, reject }; });
    }
    var response = await fetch(url, { cache: "no-store" });
    if (!response.ok) throw new Error("HTTP " + response.status);
    return response.text();
  },
  save: async function (path, text, expectedText) {
    window.__saved = { path: path, text: text, expectedText: expectedText };
    return { ok: true };
  },
};`;
const html = await buildUiEditorPageHtml({ hostScript, themeStyles: ':root{--bg:#121516}' });
for (const match of html.matchAll(/<script>([\s\S]*?)<\/script>/gi)) new Script(match[1]);
assert.doesNotMatch(html, /type="module"|<script src=|href="src\//);
assert.doesNotMatch(html, /console-theme/);

{
  const buildSource = readFileSync(
    new URL('../maker-ui-editor-page-core.mjs', import.meta.url),
    'utf8'
  );
  const match = /prototype\.roundRect = function \(x, y, w, h, r\) \{(.*?)return this;/.exec(buildSource);
  assert.ok(match, 'roundRect polyfill');
  const calls = [];
  const ctx = {
    moveTo() { calls.push(['moveTo', ...arguments]); },
    arcTo() { calls.push(['arcTo', ...arguments]); },
    closePath() { calls.push(['close']); },
  };
  new Function('x', 'y', 'w', 'h', 'r', match[1]).call(ctx, 0, 0, 30, 20, 100);
  assert.deepEqual(calls[0], ['moveTo', 10, 0]);
  assert.equal(calls[1][5], 10);
  assert.equal(calls[4][5], 10);
}


const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
  'base64'
);
const documentText = JSON.stringify({
  type: 'Panel',
  width: 400,
  height: 800,
  children: [
    {
      type: 'Panel',
      id: 'hero',
      position: 'absolute',
      left: 0,
      top: 0,
      backgroundImage: 'image/a b.png',
      width: 100,
      height: 100,
    },
    {
      type: 'Panel',
      id: 'second',
      position: 'absolute',
      left: 120,
      top: 0,
      width: 100,
      height: 100,
    },
    {
      type: 'NanoVG',
      id: 'vector',
      width: 80,
      height: 80,
      viewBox: [0, 0, 80, 80],
      commands: [['beginPath'], ['rect', 0, 0, 20, 20], ['fillColor', '#ff0000'], ['fill']],
    },
  ],
});
let liveDocumentText = documentText;
const requested = [];
const server = http.createServer((request, response) => {
  const url = new URL(request.url, 'http://localhost');
  if (url.pathname === '/') {
    response.setHeader('Content-Type', 'text/html; charset=utf-8');
    return response.end(html);
  }
  const file = url.pathname === '/files' ? url.searchParams.get('path') : null;
  if (file) requested.push(file);
  if (file === 'assets/ui/main.ui.json') {
    response.setHeader('Content-Type', 'application/json');
    return response.end(liveDocumentText);
  }
  if (file === 'assets/image/a b.png' || file === 'assets/ui/main.reference.png') {
    response.setHeader('Content-Type', 'image/png');
    return response.end(png);
  }
  response.statusCode = 404;
  response.end();
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const modulePath =
  process.env.PLAYWRIGHT_MODULE ||
  path.join(
    execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim(),
    'playwright/index.mjs'
  );
const { chromium } = await import(pathToFileURL(modulePath));
const browser = await chromium.launch({
  headless: true,
  ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
    ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
    : {}),
});
try {
  const loadingPage = await browser.newPage();
  const loading = loadingPage.locator('#documentLoading');
  await loadingPage.goto('http://127.0.0.1:' + server.address().port + '/?document-loading');
  await loading.waitFor({ state: 'visible' });
  assert.match(await loading.textContent(), /正在查找 UI 文档/);
  await loadingPage.evaluate(() => window.__finishManifest());
  await loading.waitFor({ state: 'hidden' });
  const inspector = loadingPage.locator('.inspector');
  assert.equal(await inspector.isVisible(), false);
  const pick = index => loadingPage.evaluate(index => {
    const preview = window.UrhoxPreview;
    preview.selectNode(preview.tree.children[index], true);
  }, index);
  await pick(0);
  assert.equal(await inspector.isVisible(), true);
  await loadingPage.locator('[data-toggle="right"]').click();
  await pick(0);
  assert.equal(await inspector.isVisible(), false);
  await pick(1);
  assert.equal(await inspector.isVisible(), true);
  // Auto-opening the inspector narrows the preview. Selecting a node near the old right edge
  // must pan the canvas (without changing zoom) instead of leaving the node clipped.
  const keepVisible = await loadingPage.evaluate(() => {
    const preview = document.getElementById('preview');
    const canvas = document.getElementById('stage');
    const toggle = () => document.querySelector('[data-toggle="right"]').click();
    const view = window.UrhoxView;
    const api = window.UrhoxPreview;
    const screenBox = () => {
      const bounds = api.selectionBounds();
      if (!bounds) return null;
      const fit = api.contentTransform();
      const v = view.getView();
      const originX = Number(canvas.dataset.originX || 0);
      return {
        left: v.panX + (originX + fit.x + bounds.x * fit.scale) * v.zoom,
        right: v.panX + (originX + fit.x + (bounds.x + bounds.w) * fit.scale) * v.zoom,
        zoom: v.zoom,
      };
    };
    // children[1] is selected and the inspector is open at this point.
    toggle();
    const wideWidth = preview.clientWidth;
    const parked = screenBox();
    // Park the node just inside the wide viewport, then clear the selection so the next pick
    // counts as a new selection and re-opens the inspector.
    view.panBy(wideWidth - 8 - parked.right, 0);
    const parkedBox = screenBox();
    api.selectNode(null, true);
    api.selectNode(api.tree.children[1], true);
    return {
      wideWidth,
      parkedRight: parkedBox.right,
      parkedZoom: parkedBox.zoom,
      after: screenBox(),
      afterWidth: preview.clientWidth,
    };
  });
  assert.ok(
    keepVisible.parkedRight > keepVisible.wideWidth - 40,
    `fixture should park the node near the right edge, got ${String(keepVisible.parkedRight)}/${String(keepVisible.wideWidth)}`
  );
  assert.ok(keepVisible.afterWidth < keepVisible.wideWidth, "inspector should narrow the preview");
  assert.ok(
    keepVisible.after.right <= keepVisible.afterWidth,
    `selected node stayed clipped: ${String(keepVisible.after.right)} > ${String(keepVisible.afterWidth)}`
  );
  assert.ok(keepVisible.after.left >= 0, "selected node left the canvas");
  assert.equal(keepVisible.after.zoom, keepVisible.parkedZoom, "auto-opening must not reset zoom");
  for (const status of [500, 200]) {
    assert.equal(await loadingPage.evaluate(() => {
      const project = window.UrhoxProject;
      return project.openUiPath(project.listDocuments().find(file => file.name === 'next.ui.json').path);
    }), true);
    await loading.waitFor({ state: 'visible', timeout: 5000 });
    assert.match(await loading.textContent(), /正在打开「next.ui.json」/);
    await loadingPage.evaluate(({ status, documentText }) => {
      if (status === 500) window.__finishDocument.reject(new Error('HTTP 500'));
      else window.__finishDocument.resolve(documentText);
    }, { status, documentText });
    await loading.waitFor({ state: 'hidden' });
    assert.equal(await inspector.isVisible(), status === 500);
    assert.match(await loadingPage.locator('#currentDocument').textContent(), status === 500 ? /main.ui.json/ : /next.ui.json/);
  }
  await loadingPage.close();

  // Dragging must not count the auto-open pan as node movement: the pointerdown used to be
  // measured before the inspector opened, so the first pointermove shifted the node by the pan.
  const dragPage = await browser.newPage();
  await dragPage.goto('http://127.0.0.1:' + server.address().port + '/?document-loading');
  const dragLoading = dragPage.locator('#documentLoading');
  await dragLoading.waitFor({ state: 'visible' });
  await dragPage.evaluate(() => window.__finishManifest());
  await dragLoading.waitFor({ state: 'hidden' });
  await dragPage.waitForFunction(() => window.UrhoxPreview && window.UrhoxPreview.tree, null, {
    timeout: 15000,
  });
  const dragDelta = await dragPage.evaluate(async () => {
    const canvas = document.getElementById('stage');
    const preview = document.getElementById('preview');
    const view = window.UrhoxView;
    const api = window.UrhoxPreview;
    // Fixture geometry: the second element sits at design rect (120, 0, 100, 100).
    const nodeLeft = 120;
    const nodeTop = 0;
    const nodeWidth = 100;
    const nodeHeight = 100;
    const originX = Number(canvas.dataset.originX || 0);
    const originY = Number(canvas.dataset.originY || 0);
    const fit = api.contentTransform();
    // Park the node just inside the collapsed-inspector preview, then drop the selection.
    view.setView({
      zoom: 1,
      panX: preview.clientWidth - 8 - (originX + fit.x + (nodeLeft + nodeWidth) * fit.scale),
      panY: 24,
    });
    api.selectNode(null, true);
    const v = view.getView();
    const rect = canvas.getBoundingClientRect();
    const screenScale = rect.width / canvas.width;
    const startX = rect.left + (originX + fit.x + (nodeLeft + nodeWidth / 2) * fit.scale) * screenScale;
    const startY = rect.top + (originY + fit.y + (nodeTop + nodeHeight / 2) * fit.scale) * screenScale;
    const before = api.tree.children[1];
    const beforeRect = { ...before._layout };
    const capture = canvas.setPointerCapture;
    canvas.setPointerCapture = () => {};
    const fire = (type, x, y) => canvas.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0,
      buttons: type === 'pointerup' ? 0 : 1, pointerId: 1,
    }));
    fire('pointerdown', startX, startY);
    const inspectorOpened = !document.documentElement.classList.contains('panel-right-hidden');
    fire('pointermove', startX + 5, startY + 5);
    fire('pointerup', startX + 5, startY + 5);
    canvas.setPointerCapture = capture;
    const node = before._layout || {};
    return {
      inspectorOpened,
      dx: (node.x ?? 0) - (beforeRect.x ?? 0),
      dy: (node.y ?? 0) - (beforeRect.y ?? 0),
      zoom: v.zoom,
    };
  });
  await dragPage.close();
  assert.equal(dragDelta.inspectorOpened, true, "drag should auto-open the inspector");
  assert.ok(
    Math.abs(dragDelta.dx - 5 / dragDelta.zoom) < 2 && Math.abs(dragDelta.dy - 5 / dragDelta.zoom) < 2,
    `drag delta should follow the pointer only, got ${JSON.stringify(dragDelta)}`
  );

  // Alt-drag duplicates an already-selected node without calling selectNode; the copy's
  // setSelection must not expand the collapsed inspector mid-drag either.
  const altPage = await browser.newPage();
  await altPage.goto('http://127.0.0.1:' + server.address().port + '/?document-loading');
  const altLoading = altPage.locator('#documentLoading');
  await altLoading.waitFor({ state: 'visible' });
  await altPage.evaluate(() => window.__finishManifest());
  await altLoading.waitFor({ state: 'hidden' });
  await altPage.waitForFunction(() => window.UrhoxPreview && window.UrhoxPreview.tree, null, {
    timeout: 15000,
  });
  const altDrag = await altPage.evaluate(() => {
    const canvas = document.getElementById('stage');
    const api = window.UrhoxPreview;
    const originX = Number(canvas.dataset.originX || 0);
    const originY = Number(canvas.dataset.originY || 0);
    const fit = api.contentTransform();
    const nodeLeft = 120;
    const nodeTop = 0;
    const nodeWidth = 100;
    const nodeHeight = 100;
    // Pin the view so a screen delta maps 1:1 to design pixels.
    window.UrhoxView.setView({ zoom: 1, panX: 24, panY: 24 });
    api.selectNode(api.tree.children[1], true);
    document.querySelector('[data-toggle="right"]').click();
    const collapsed = document.documentElement.classList.contains('panel-right-hidden');
    const rect = canvas.getBoundingClientRect();
    const screenScale = rect.width / canvas.width;
    const startX = rect.left + (originX + fit.x + (nodeLeft + nodeWidth / 2) * fit.scale) * screenScale;
    const startY = rect.top + (originY + fit.y + (nodeTop + nodeHeight / 2) * fit.scale) * screenScale;
    const before = api.selectionBounds();
    const capture = canvas.setPointerCapture;
    canvas.setPointerCapture = () => {};
    const fire = (type, x, y, extra) => canvas.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0,
      buttons: type === 'pointerup' ? 0 : 1, pointerId: 1, ...extra,
    }));
    fire('pointerdown', startX, startY, { altKey: true });
    const openedMidDrag = !document.documentElement.classList.contains('panel-right-hidden');
    fire('pointermove', startX + 5, startY + 5, { altKey: true });
    fire('pointerup', startX + 5, startY + 5, { altKey: true });
    canvas.setPointerCapture = capture;
    const openedAfterDrag = !document.documentElement.classList.contains('panel-right-hidden');
    const after = api.selectionBounds();
    return {
      collapsed,
      openedMidDrag,
      openedAfterDrag,
      dx: after ? after.x - before.x : null,
      dy: after ? after.y - before.y : null,
    };
  });
  await altPage.close();
  assert.equal(altDrag.collapsed, true, "fixture should start with the inspector collapsed");
  assert.equal(altDrag.openedMidDrag, false, "the inspector must not open mid-drag");
  assert.equal(altDrag.openedAfterDrag, true, "the inspector should open once the duplicate drag ends");
  assert.ok(
    Math.abs(altDrag.dx - 5) < 2 && Math.abs(altDrag.dy - 5) < 2,
    `duplicate should follow the pointer only, got ${JSON.stringify(altDrag)}`
  );

  // Marquee keeps its own rule: an empty marquee must not open a collapsed inspector.
  const marqueePage = await browser.newPage();
  await marqueePage.goto('http://127.0.0.1:' + server.address().port + '/?document-loading');
  const marqueeLoading = marqueePage.locator('#documentLoading');
  await marqueeLoading.waitFor({ state: 'visible' });
  await marqueePage.evaluate(() => window.__finishManifest());
  await marqueeLoading.waitFor({ state: 'hidden' });
  await marqueePage.waitForFunction(() => window.UrhoxPreview && window.UrhoxPreview.tree, null, {
    timeout: 15000,
  });
  const marqueeResult = await marqueePage.evaluate(() => {
    const canvas = document.getElementById('stage');
    const api = window.UrhoxPreview;
    const originX = Number(canvas.dataset.originX || 0);
    const originY = Number(canvas.dataset.originY || 0);
    window.UrhoxView.setView({ zoom: 1, panX: 24, panY: 24 });
    api.selectNode(api.tree.children[1], true);
    document.querySelector('[data-toggle="right"]').click();
    const collapsedBefore = document.documentElement.classList.contains('panel-right-hidden');
    const fit = api.contentTransform();
    const rect = canvas.getBoundingClientRect();
    const screenScale = rect.width / canvas.width;
    const at = (x, y) => ({
      x: rect.left + (originX + fit.x + x * fit.scale) * screenScale,
      y: rect.top + (originY + fit.y + y * fit.scale) * screenScale,
    });
    const capture = canvas.setPointerCapture;
    canvas.setPointerCapture = () => {};
    const fire = (type, x, y) => canvas.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0,
      buttons: type === 'pointerup' ? 0 : 1, pointerId: 1,
    }));
    // Sweep over a node, then shrink back to empty and release. The final selection is empty,
    // so a collapsed panel must stay collapsed even though an intermediate selection existed.
    const from = at(250, 300);
    const over = at(110, 0);
    const back = at(240, 290);
    fire('pointerdown', from.x, from.y);
    fire('pointermove', over.x, over.y);
    const pickedMidDrag = api.getSelection().length > 0;
    fire('pointermove', back.x, back.y);
    fire('pointerup', back.x, back.y);
    canvas.setPointerCapture = capture;
    return {
      collapsedBefore,
      pickedMidDrag,
      emptySelection: api.getSelection().length === 0,
      collapsedAfterEmpty: document.documentElement.classList.contains('panel-right-hidden'),
    };
  });
  await marqueePage.close();
  assert.equal(marqueeResult.collapsedBefore, true, "fixture should start with the inspector collapsed");
  assert.equal(marqueeResult.pickedMidDrag, true, "fixture should sweep over a node first");
  assert.equal(marqueeResult.emptySelection, true, "the empty marquee should clear the selection");
  assert.equal(marqueeResult.collapsedAfterEmpty, true, "an empty marquee must not open the inspector");

  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.goto('http://127.0.0.1:' + server.address().port + '/');
  await page.waitForFunction(() => window.UrhoxPreview && window.UrhoxPreview.tree, null, {
    timeout: 15000,
  });
  await page.waitForFunction(() =>
    document.getElementById('currentDocument').textContent.includes('main')
  );
  const state = await page.evaluate(async () => ({
    files: window.UrhoxProject.get().files.length,
    current: document.getElementById('currentDocument').textContent,
    saved: await window.UrhoxSave.write(
      window.UrhoxProject.get().files[0].path,
      '{"type":"Panel"}',
      'base'
    ),
    host: window.__saved,
  }));
  assert.deepEqual(errors, []);
  assert.equal(state.files, 1);
  assert.match(state.current, /assets\/ui\/main\.ui\.json/);
  assert.deepEqual(state.saved, { ok: true, mode: 'maker' });
  assert.deepEqual(state.host, {
    path: 'assets/ui/main.ui.json',
    text: '{"type":"Panel"}',
    expectedText: 'base',
  });
  const importedIds = await page.evaluate(() => {
    const api = window.UrhoxPreview;
    for (let i = 0; i < 3; i++) api.placeImage('image/a b.png');
    const images = api.tree.children.slice(-3);
    return { ids: images.map(node => node.id), refs: images.map(node => node.backgroundImage),
      errors: window.UrhoxUICheck.checkDocument({ tree: api.getJSON() }).errors };
  });
  assert.deepEqual(importedIds.ids, ['image', 'image_2', 'image_3']);
  assert.deepEqual(importedIds.refs, Array(3).fill('image/a b.png'));
  assert.equal(importedIds.errors, 0);
  await page.evaluate(() => {
    const api = window.UrhoxPreview;
    api.undo(); api.undo(); api.undo();
  });
  await page.evaluate(() => window.UrhoxPreview.selectNode(window.UrhoxPreview.tree.children[0]));
  const nodeName = page.locator('[data-field="id"] input');
  await nodeName.fill('second');
  await nodeName.press('Tab');
  await page.waitForSelector('#checkUiBtn.has-ui-errors');
  assert.match(await page.locator('#checkUiBtn').getAttribute('aria-label'), /个错误/);
  await page.click('#checkUiBtn');
  assert.match(await page.locator('#uiCheckSummary').textContent(), /[1-9] 个错误/);
  await page.click('#closeCheckReport');
  await nodeName.fill('hero');
  await nodeName.press('Tab');
  await page.waitForSelector('#checkUiBtn:not(.has-ui-errors)');
  assert.equal(await page.locator('#checkUiBtn').getAttribute('aria-label'), '检查 UI');
  await page.evaluate(() => {
    window.__originalSave = window.UrhoxConfig.save;
    window.__originalNotify = window.UrhoxDialogs.notify;
    window.UrhoxDialogs.notify = () => {};
    window.UrhoxConfig.save = () => new Promise(resolve => { window.__finishSave = resolve; });
    window.UrhoxPreview.nudge(1, 0);
  });
  await page.click('#saveBtn');
  await page.waitForSelector('#saveStatus[data-state="saving"]');
  assert.equal(await page.locator('#saveBtn').getAttribute('aria-busy'), 'true');
  await page.evaluate(() => window.__finishSave({ ok: false, error: 'temporary save error' }));
  await page.waitForSelector('#saveStatus[data-state="error"]');
  assert.equal(await page.locator('#saveStatus').textContent(), '保存失败');
  assert.equal(await page.locator('#saveBtn').isEnabled(), true);
  await page.click('#saveBtn');
  await page.waitForSelector('#saveStatus[data-state="saving"]');
  await page.evaluate(() => window.__finishSave({ ok: true }));
  await page.waitForSelector('#saveStatus[data-state="clean"]');
  assert.equal(await page.locator('#saveBtn').getAttribute('aria-busy'), 'false');
  await page.evaluate(() => {
    window.UrhoxConfig.save = window.__originalSave;
    window.UrhoxDialogs.notify = window.__originalNotify;
  });
  const transforms = await page.evaluate(() => {
    const api = window.UrhoxPreview;
    const input = document.getElementById('selectionRotation');
    const defaultToolbar = !!input.closest('.transform-toolbar');
    window.UrhoxHost.layout = { inspectorTransforms: true };
    api.selectNode(api.tree.children[0], true);
    const inRect = input.closest('.insp-group').textContent.includes('Rect Transform');
    const enabled = !input.disabled;
    input.value = '20';
    input.dispatchEvent(new Event('change', { bubbles: true }));
    const rotation = Number(input.value);
    api.selectNode(null);
    const parked = !!input.closest('.transform-toolbar') && input.disabled;
    api.selectNode(api.tree.children[0], true);
    api.selectNode(api.tree.children[1], true, true);
    const multi =
      !input.disabled && input.closest('.insp-group').textContent.includes('Rect Transform');
    const scale = document.getElementById('selectionScale');
    scale.value = '150';
    scale.dispatchEvent(new Event('change', { bubbles: true }));
    return {
      defaultToolbar,
      inRect,
      enabled,
      rotation,
      parked,
      multi,
      sameInput: input === document.getElementById('selectionRotation'),
      scale: api.tree.children[0].scale,
    };
  });
  assert.deepEqual(transforms, {
    defaultToolbar: true,
    inRect: true,
    enabled: true,
    rotation: 20,
    parked: true,
    multi: true,
    sameInput: true,
    scale: 1.5,
  });
  assert.deepEqual(errors, []);
  await page.evaluate(() => window.UrhoxPreview.selectNode(window.UrhoxPreview.tree.children[0], true));
  const positionBefore = await page.evaluate(() => {
    const n = window.UrhoxPreview.selected;
    return { left: n.left, top: n.top, width: n.width, height: n.height };
  });
  await page.locator('[data-field="visible"] input').uncheck();
  assert.equal(await page.locator('#selectionRotation').isEnabled(), true);
  assert.equal(await page.locator('#selectionScale').isEnabled(), true);
  assert.equal(await page.locator('#transformStatus').textContent(), '');
  await page.evaluate(() => {
    for (const [id, value] of [['selectionRotation', '45'], ['selectionScale', '125']]) {
      const input = document.getElementById(id);
      input.value = value;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
  assert.deepEqual(await page.evaluate(() => {
    const n = window.UrhoxPreview.selected;
    return { left: n.left, top: n.top, width: n.width, height: n.height, rotate: n.rotate, scale: n.scale, visible: n.visible };
  }), { ...positionBefore, rotate: 45, scale: 1.25, visible: false });
  await page.evaluate(() => window.UrhoxPreview.undo());
  assert.equal(await page.locator('#selectionScale').inputValue(), '150');
  await page.evaluate(() => window.UrhoxPreview.redo());
  assert.equal(await page.locator('#selectionScale').inputValue(), '125');
  await page.locator('[data-field="visible"] input').check();
  assert.equal(await page.locator('#selectionRotation').isEnabled(), true);
  const snapshot = await page.evaluate(() => {
    const before = window.UrhoxProject.listDocuments();
    before[0].name = 'mutated';
    return window.UrhoxProject.listDocuments()[0];
  });
  assert.equal(snapshot.name, 'main.ui.json');
  assert.equal(snapshot.displayPath, 'assets/ui/main.ui.json');
  await page.evaluate(() =>
    window.UrhoxPreview.selectNode(window.UrhoxPreview.tree.children[2], true)
  );
  const commands = page.locator('[data-field="commands"] textarea');
  await page.getByText('4 条指令', { exact: true }).click();
  const changedCommands = JSON.stringify([
    ['beginPath'],
    ['rect', 0, 0, 30, 30],
    ['fillColor', '#ff0000'],
    ['fill'],
    ['beginPath'],
  ]);
  await commands.fill(changedCommands);
  // Blur must not rebuild and swallow the click intended for another tree row.
  await page.locator('.tree-row').nth(1).click();
  assert.equal(await page.evaluate(() => window.UrhoxPreview.selected.id), 'hero');
  assert.equal(await page.evaluate(() => window.UrhoxPreview.tree.children[2].commands.length), 5);
  await page.evaluate(() => window.UrhoxPreview.undo());
  assert.equal(await page.evaluate(() => window.UrhoxPreview.tree.children[2].commands.length), 4);
  await page.evaluate(() => window.UrhoxPreview.redo());
  assert.equal(await page.evaluate(() => window.UrhoxPreview.tree.children[2].commands.length), 5);
  await page.evaluate(() =>
    window.UrhoxPreview.selectNode(window.UrhoxPreview.tree.children[2], true)
  );
  await page.getByText('5 条指令', { exact: true }).click();
  await commands.fill('[bad json');
  await commands.press('Tab');
  assert.equal(await page.evaluate(() => window.UrhoxPreview.selected.commands.length), 5);
  assert.match(
    await page.locator('[data-field="commands"] [role="status"]').textContent(),
    /未应用/
  );
  await commands.press('Escape');
  await commands.fill('[["unknownCommand"]]');
  await commands.press('Tab');
  assert.equal(await page.evaluate(() => window.UrhoxPreview.selected.commands.length), 5);
  assert.match(
    await page.locator('[data-field="commands"] [role="status"]').textContent(),
    /未应用/
  );
  await commands.press('Escape');
  const safeFit = await page.evaluate(() => {
    const preview = document.getElementById('preview');
    window.UrhoxHost.previewViewport = () => ({
      left: 100,
      top: 20,
      width: preview.clientWidth - 100,
      height: preview.clientHeight - 60,
    });
    window.UrhoxView.fit();
    const canvas = document.getElementById('stage');
    const box = canvas.getBoundingClientRect(),
      area = preview.getBoundingClientRect();
    const z = window.UrhoxView.getZoom();
    const left = box.left + Number(canvas.dataset.originX || 0) * z;
    const top = box.top + Number(canvas.dataset.originY || 0) * z;
    const right = box.right - Number(canvas.dataset.originX || 0) * z;
    const bottom = box.bottom - Number(canvas.dataset.originY || 0) * z;
    return (
      left >= area.left + 100 &&
      top >= area.top + 20 &&
      right <= area.right &&
      bottom <= area.bottom - 40
    );
  });
  assert.equal(safeFit, true);
  const edgeGestures = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 500;
    canvas.style.cssText = 'position:fixed;left:0;top:0;width:500px;height:500px';
    document.body.appendChild(canvas);
    canvas.setPointerCapture = () => {};
    const selected = { type: 'Panel', position: 'absolute', left: 100, top: 100,
      width: 300, height: 300, _layout: { x: 100, y: 100, w: 300, h: 300 } };
    const app = { canvas, tree: { type: 'Panel', children: [selected] }, selected,
      selectedNodes: [selected], beginHistory() {},
      origin: () => ({ x: 0, y: 0 }), contentTransform: () => ({ x: 0, y: 0, scale: 1 }) };
    window.UrhoxInput.bind(app);
    const modes = [];
    const rotate = window.UrhoxTransform.handles(app).find(handle => handle.id === 'rotate');
    // Quarter-edge positions are deliberately away from midpoint handles.
    for (const [x, y] of [[175, 100], [400, 175], [175, 400], [100, 175], [100, 100], [250, 100], [rotate.x, rotate.y]]) {
      app.drag = null;
      canvas.dispatchEvent(new PointerEvent('pointerdown', { clientX: x, clientY: y, button: 0, pointerId: 1 }));
      modes.push(app.drag && app.drag.mode);
    }
    app.drag = null;
    canvas.remove();
    return modes;
  });
  assert.deepEqual(edgeGestures, ['n', 'e', 's', 'w', 'nw', 'n', 'rotate']);
  const marquee = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 100;
    canvas.style.cssText = 'position:absolute;left:0;top:0;width:100px;height:100px';
    document.getElementById('preview').appendChild(canvas);
    const app = { canvas, ctx: canvas.getContext('2d'),
      tree: { type: 'Panel', width: 100, height: 100, _layout: { x: 0, y: 0, w: 100, h: 100 } },
      screen: { width: 100, height: 100 }, device: { bezel: 0 },
      origin: () => ({ x: 0, y: 0 }), contentTransform: () => ({ x: 0, y: 0, scale: 1 }),
      selectedNodes: [], marquee: { x: 20, y: 20, w: 200, h: 200 } };
    document.documentElement.style.setProperty('--editor-selection-width', '2');
    app.inViewport = () => app.editMode !== "prefab";
    app.designSize = () => window.UrhoxDoc.designSize(app.tree);
    window.UrhoxCanvas.draw(app);
    const rect = app.marqueeLayer.firstChild;
    const result = { width: rect.getBoundingClientRect().width,
      stageWidth: canvas.getBoundingClientRect().width, stroke: rect.getAttribute('stroke-width') };
    app.marquee = null;
    app.inViewport = () => app.editMode !== "prefab";
    app.designSize = () => window.UrhoxDoc.designSize(app.tree);
    window.UrhoxCanvas.draw(app);
    result.hidden = app.marqueeLayer.style.display === 'none';
    app.marqueeLayer.remove();
    canvas.remove();
    document.documentElement.style.removeProperty('--editor-selection-width');
    return result;
  });
  assert.equal(marquee.width, 200);
  assert.equal(marquee.stageWidth, 100);
  assert.equal(marquee.stroke, '2');
  assert.equal(marquee.hidden, true);
  const frames = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1400;
    const ctx = canvas.getContext('2d');
    const tree = { type: 'Panel', width: 1000, height: 1000, _layout: { x: 0, y: 0, w: 1000, h: 1000 } };
    const app = { canvas, ctx, tree, screen: { width: 1000, height: 1000 }, device: { bezel: 24 },
      origin: () => ({ x: 200, y: 200 }), contentTransform: () => ({ x: 0, y: 0, scale: 1 }), selectedNodes: [] };
    const pixel = (x, y) => Array.from(ctx.getImageData(x, y, 1, 1).data);
    app.inViewport = () => app.editMode !== "prefab";
    app.designSize = () => window.UrhoxDoc.designSize(app.tree);
    window.UrhoxCanvas.draw(app);
    const defaults = { center: pixel(700, 700), bezel: pixel(190, 700) };
    const vars = { '--editor-screen-bg': 'white', '--editor-frame-line': 'rgba(0,0,0,.08)',
      '--editor-frame-shadow': 'rgba(0,0,0,.1)', '--editor-bezel': '0' };
    for (const [key, value] of Object.entries(vars)) document.documentElement.style.setProperty(key, value);
    const samples = [];
    for (const mode of ['page', 'prefab']) {
      app.editMode = mode;
      for (const zoom of [0.25, 1, 2]) {
        window.UrhoxView.setZoom(zoom);
        app.inViewport = () => app.editMode !== "prefab";
    app.designSize = () => window.UrhoxDoc.designSize(app.tree);
    window.UrhoxCanvas.draw(app);
        samples.push({ mode, zoom, center: pixel(700, 700),
          shadow: pixel(200 - Math.round(4 / zoom), 700),
          clear: ctx.shadowBlur === 0 && ctx.shadowOffsetY === 0 });
      }
    }
    for (const key of Object.keys(vars)) document.documentElement.style.removeProperty(key);
    window.UrhoxView.fit();
    return { defaults, samples };
  });
  assert.equal(frames.defaults.center[3], 0);
  assert.ok(frames.defaults.bezel[3] > 100);
  for (const sample of frames.samples) {
    assert.deepEqual(sample.center, [255, 255, 255, 255]);
    assert.ok(sample.shadow[3] > 0 && sample.shadow[3] < 100);
    assert.equal(sample.clear, true);
  }
  assert.ok(Math.abs(frames.samples[0].shadow[3] - frames.samples[2].shadow[3]) <= 3);
  assert.deepEqual(errors, []);
  for (let tries = 0; tries < 50 && requested.length < 3; tries++) await page.waitForTimeout(100);
  assert.ok(requested.includes('assets/image/a b.png'), 'host asset URL resolves encoded paths');
  assert.ok(requested.includes('assets/ui/main.reference.png'), 'reference image loads');

  // Dual-platform refresh on Web host: push subscription auto-reloads clean doc and preserves selection,
  // while dirty doc shows external-change banner without overwriting user edits; canvas context menu refreshes + bumps asset revision.
  await page.evaluate(async () => {
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    if (window.UrhoxProject.isDirty()) await window.UrhoxProject.saveCurrent();
    window.UrhoxPreview.selectNode(window.UrhoxPreview.tree.children[0], true);
  });
  await page.waitForFunction(() => !window.UrhoxProject.isDirty() && !window.UrhoxProject.isBusy());
  const pushedDoc = JSON.parse(documentText);
  pushedDoc.children[0].left = 42;
  liveDocumentText = JSON.stringify(pushedDoc);
  await page.evaluate(() => window.__emitExternalChange({ assetsChanged: true }));
  await page.waitForFunction(() => window.UrhoxPreview.tree.children[0].left === 42);
  assert.equal(await page.evaluate(() => window.UrhoxPreview.selected?.id), 'hero');
  assert.ok(await page.evaluate(() => window.__lastAssetRevision >= 1), 'asset revision bumped on asset change');

  assert.equal(await page.locator('#openProjectBtn').count(), 0, 'legacy bottom refresh button removed');
  assert.equal(await page.locator('#canvasRefreshBtn').isVisible(), true, 'canvas toolbar refresh button visible');
  assert.equal(await page.locator('#treeRefreshBtn').isVisible(), true, 'tree panel refresh icon visible');

  const btnDoc = JSON.parse(documentText);
  btnDoc.children[0].left = 48;
  liveDocumentText = JSON.stringify(btnDoc);
  const revBeforeBtn = await page.evaluate(() => window.__lastAssetRevision);
  await page.locator('#canvasRefreshBtn').click();
  await page.waitForFunction(
    () => window.UrhoxPreview.tree.children[0].left === 48 && !window.UrhoxProject.isBusy()
  );
  assert.ok(
    (await page.evaluate(() => window.__lastAssetRevision)) > revBeforeBtn,
    'canvas toolbar refresh button bumps asset revision'
  );

  const treeBtnDoc = JSON.parse(documentText);
  treeBtnDoc.children[0].left = 51;
  liveDocumentText = JSON.stringify(treeBtnDoc);
  await page.evaluate(() => window.UrhoxPreview.selectNode(window.UrhoxPreview.tree, true));
  await page.locator('#treeRefreshBtn').click();
  await page.waitForFunction(
    () => window.UrhoxPreview.tree.children[0].left === 51 && !window.UrhoxProject.isBusy()
  );
  assert.equal(
    await page.evaluate(() => window.UrhoxPreview.selected === window.UrhoxPreview.tree),
    true,
    'root node selection is preserved across refresh'
  );

  const menuDoc = JSON.parse(documentText);
  menuDoc.children[0].left = 55;
  liveDocumentText = JSON.stringify(menuDoc);
  const revBeforeMenu = await page.evaluate(() => window.__lastAssetRevision);
  await page.locator('#preview').click({ button: 'right', position: { x: 12, y: 12 } });
  await page.getByRole('menuitem', { name: '刷新', exact: true }).click();
  await page.waitForFunction(
    () => window.UrhoxPreview.tree.children[0].left === 55 && !window.UrhoxProject.isBusy()
  );
  assert.ok(
    (await page.evaluate(() => window.__lastAssetRevision)) > revBeforeMenu,
    'manual canvas refresh bumps asset revision'
  );

  // Bottom UI document right-click menu no longer includes legacy reload-from-disk item.
  await page.locator('.file-item').filter({ hasText: 'main.ui.json' }).click({ button: 'right' });
  assert.equal(
    await page.getByRole('menuitem', { name: '重新从磁盘加载', exact: true }).count(),
    0,
    'legacy reload-from-disk menu item removed'
  );
  await page.keyboard.press('Escape');

  // Asset update arriving while dirty is preserved and automatically flushed once the document is saved.
  await page.evaluate(() => {
    window.UrhoxPreview.selectNode(window.UrhoxPreview.tree.children[0], true);
    window.UrhoxPreview.nudge(5, 0);
  });
  await page.waitForFunction(() => window.UrhoxProject.isDirty());
  const revBeforeDirtyAsset = await page.evaluate(() => window.__lastAssetRevision);
  await page.evaluate(() => window.__emitExternalChange({ assetsChanged: true }));
  await page.waitForTimeout(450);
  assert.equal(await page.evaluate(() => window.UrhoxPreview.tree.children[0].left), 60);
  assert.equal(
    await page.evaluate(() => window.__lastAssetRevision),
    revBeforeDirtyAsset,
    'asset refresh waits while document is dirty'
  );
  const savedDirtyDoc = JSON.parse(documentText);
  savedDirtyDoc.children[0].left = 60;
  liveDocumentText = JSON.stringify(savedDirtyDoc);
  await page.evaluate(() => window.UrhoxProject.saveCurrent());
  await page.waitForFunction(
    (rev) => !window.UrhoxProject.isDirty() && window.__lastAssetRevision > rev,
    revBeforeDirtyAsset,
    { timeout: 5000 }
  );

  // Dirty edits are never overwritten by external push; external-change banner appears instead.
  await page.evaluate(() => {
    window.UrhoxPreview.selectNode(window.UrhoxPreview.tree.children[0], true);
    window.UrhoxPreview.nudge(10, 0);
  });
  await page.waitForFunction(() => window.UrhoxProject.isDirty());
  const conflictDoc = JSON.parse(documentText);
  conflictDoc.children[0].left = 99;
  liveDocumentText = JSON.stringify(conflictDoc);
  await page.evaluate(() => window.__emitExternalChange({ assetsChanged: false }));
  await page.locator('.external-change').waitFor({ state: 'visible' });
  assert.equal(await page.evaluate(() => window.UrhoxPreview.tree.children[0].left), 70);

  // Multi-select opacity scrubbing supports live preview, Esc cancel, and single-step undo.
  const multiScrub = await page.evaluate(() => {
    const api = window.UrhoxPreview;
    api.selectNode(api.tree.children[0], true);
    api.selectNode(api.tree.children[1], true, true);
    const caption = Array.from(document.querySelectorAll('#inspector .insp-key')).find(
      (el) => el.textContent === '透明度'
    );
    const hasScrub = !!(caption && caption.classList.contains('scrubbable'));
    const orig0 = api.tree.children[0].opacity;
    const orig1 = api.tree.children[1].opacity;
    if (caption) {
      caption.dispatchEvent(new PointerEvent('pointerdown', { button: 0, buttons: 1, clientX: 100, pointerId: 7, pointerType: 'mouse', bubbles: true }));
      window.dispatchEvent(new PointerEvent('pointermove', { buttons: 1, clientX: 80, pointerId: 7, pointerType: 'mouse', bubbles: true }));
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    }
    const afterEsc0 = api.tree.children[0].opacity;
    const afterEsc1 = api.tree.children[1].opacity;
    if (caption) {
      caption.dispatchEvent(new PointerEvent('pointerdown', { button: 0, buttons: 1, clientX: 100, pointerId: 8, pointerType: 'mouse', bubbles: true }));
      window.dispatchEvent(new PointerEvent('pointermove', { buttons: 1, clientX: 60, pointerId: 8, pointerType: 'mouse', bubbles: true }));
      window.dispatchEvent(new PointerEvent('pointerup', { buttons: 0, clientX: 60, pointerId: 8, pointerType: 'mouse', bubbles: true }));
    }
    const committed0 = api.tree.children[0].opacity;
    const committed1 = api.tree.children[1].opacity;
    api.undo();
    return {
      hasScrub,
      escRestored: afterEsc0 === orig0 && afterEsc1 === orig1,
      committedBoth: committed0 === committed1 && committed0 < 1,
      undoneBoth: api.tree.children[0].opacity === orig0 && api.tree.children[1].opacity === orig1,
    };
  });
  assert.deepEqual(multiScrub, {
    hasScrub: true,
    escRestored: true,
    committedBoth: true,
    undoneBoth: true,
  });

  // Unified chrome opt-in avoids horizontal overflow at 592px, removes hidden sources from Tab order,
  // syncs disabled state to proxy controls, and yields when legacy .web-view-controls already exists.
  const unifiedHtml = await buildUiEditorPageHtml({
    hostScript: hostScript.replace('inspectorOnSelection: verifyDocumentLoading', 'unifiedChrome: true'),
    themeStyles: ':root{--bg:#121516;--top:#181b1e;--soft:#23272c;--border:#2d3138;--text:#eee;--muted:#9aa0a6;--primary:#10a37f;--on-primary:#fff}',
  });
  const unifiedPage = await browser.newPage({ viewport: { width: 592, height: 760 } });
  const unifiedErrors = [];
  unifiedPage.on('pageerror', (e) => unifiedErrors.push(e.message));
  await unifiedPage.route('http://127.0.0.1:' + server.address().port + '/unified', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: unifiedHtml })
  );
  await unifiedPage.goto('http://127.0.0.1:' + server.address().port + '/unified');
  await unifiedPage.waitForFunction(() => window.UrhoxPreview && window.UrhoxPreview.tree && window.UrhoxChrome && window.UrhoxChrome.active);
  const unifiedState = await unifiedPage.evaluate(() => {
    const dev = document.getElementById('deviceSelect');
    const radios = Array.from(document.querySelectorAll('input[name="orientation"]'));
    dev.disabled = true;
    radios.forEach((r) => { r.disabled = true; });
    const vc = document.querySelector('.ui-view-controls');
    const pane = document.querySelector('.canvas-pane');
    const vcRect = vc && vc.getBoundingClientRect();
    const paneRect = pane && pane.getBoundingClientRect();
    const lastVcChild = vc && vc.lastElementChild && vc.lastElementChild.getBoundingClientRect();
    const alignBtn = document.querySelector('[data-align="left"]');
    const distBtn = document.querySelector('[data-dist="x"]');
    const shortcutsText = (document.getElementById('editorShortcuts') || {}).textContent || '';
    const firstChild = window.UrhoxPreview.tree.children[0];
    window.UrhoxPreview.selectNode(firstChild);
    const prevPos = firstChild.position;
    const posSelect = document.querySelector('#inspector [data-field="position"] select');
    let undoFromNonTextControl = false;
    if (posSelect) {
      const nextVal = posSelect.value === 'absolute' ? 'relative' : 'absolute';
      posSelect.value = nextVal;
      posSelect.dispatchEvent(new Event('change', { bubbles: true }));
      const liveSelect = document.querySelector('#inspector [data-field="position"] select') || document.body;
      liveSelect.focus();
      liveSelect.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true, cancelable: true }));
      undoFromNonTextControl = window.UrhoxPreview.tree.children[0].position === prevPos;
    }
    return new Promise((resolve) => setTimeout(() => {
      resolve({
        noOverflow: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        vcFits: !!(vcRect && paneRect && lastVcChild && vcRect.right <= paneRect.right + 1 && lastVcChild.right <= vcRect.right + 1),
        rulersOn: document.documentElement.classList.contains('ui-rulers-on'),
        alignHintOk: !!(alignBtn && alignBtn.disabled && alignBtn.title.includes('≥2')),
        distHintOk: !!(distBtn && distBtn.disabled && distBtn.title.includes('≥3')),
        shortcutsDocOk: shortcutsText.includes('对齐') && shortcutsText.includes('Shift + R'),
        undoFromNonTextControl,
        selectTabIndex: dev.tabIndex,
        radiosTabIndexOk: radios.every((r) => r.tabIndex === -1),
        screenProxyDisabled: document.querySelector('.ui-screen-toggle').disabled,
        orientProxyDisabled: document.getElementById('orientationToggleBtn').disabled,
      });
    }, 30));
  });
  assert.deepEqual(unifiedState, {
    noOverflow: true,
    vcFits: true,
    rulersOn: true,
    alignHintOk: true,
    distHintOk: true,
    shortcutsDocOk: true,
    undoFromNonTextControl: true,
    selectTabIndex: -1,
    radiosTabIndexOk: true,
    screenProxyDisabled: true,
    orientProxyDisabled: true,
  });

  // Verify topbar popovers are unclipped on document.body, tree click preserves focus and context menu,
  // unifiedChrome-only hosts keep transform inputs visible, and scrubbing after unblurred edit updates live input.
  await unifiedPage.locator('.ui-doc-toggle').click();
  const docMenuHit = await unifiedPage.evaluate(() => {
    const item = document.querySelector('.ui-doc-menu .ui-doc-item');
    if (!item) return false;
    const r = item.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!(r.height > 10 && hit && item.contains(hit));
  });
  await unifiedPage.keyboard.press('Escape');
  await unifiedPage.locator('.ui-more-toggle').click();
  const moreMenuHit = await unifiedPage.evaluate(() => {
    const item = document.querySelector('.ui-more-menu #resetLayoutBtn');
    if (!item) return false;
    const r = item.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!(r.height > 10 && hit && item.contains(hit));
  });
  await unifiedPage.keyboard.press('Escape');
  assert.equal(docMenuHit, true, 'document switcher popover must not be clipped by .chrome');
  assert.equal(moreMenuHit, true, 'more-tools popover must not be clipped by .chrome');

  await unifiedPage.locator('.tree-row').nth(1).click();
  const leftBeforeArrow = await unifiedPage.evaluate(() => ({
    focusedRow: !!(document.activeElement && document.activeElement.classList.contains('tree-row')),
    left: window.UrhoxPreview.tree.children[0].left,
  }));
  await unifiedPage.keyboard.press('ArrowRight');
  const leftAfterArrow = await unifiedPage.evaluate(() => window.UrhoxPreview.tree.children[0].left);
  assert.equal(leftBeforeArrow.focusedRow, true, 'clicking a tree row must keep focus on the rebuilt row');
  assert.equal(leftAfterArrow, leftBeforeArrow.left, 'ArrowRight in focused tree row must not nudge canvas');

  await unifiedPage.locator('.tree-row').nth(1).click({ button: 'right' });
  const treeContextMenuVisible = await unifiedPage.locator('.context-menu').isVisible();
  await unifiedPage.keyboard.press('Escape');
  assert.equal(treeContextMenuVisible, true, 'right-clicking a tree row must open node context menu');

  const transformVisibleInUnified = await unifiedPage.evaluate(() => {
    const rot = document.getElementById('selectionRotation');
    const scale = document.getElementById('selectionScale');
    return !!(
      rot &&
      scale &&
      rot.getBoundingClientRect().width > 20 &&
      scale.getBoundingClientRect().width > 20
    );
  });
  assert.equal(transformVisibleInUnified, true, 'unifiedChrome-only host must keep rotation/scale inputs visible');

  const leftInput = unifiedPage.locator('#inspector [data-field="left"] input');
  await leftInput.click();
  await leftInput.fill('50');
  const scrubAfterTyping = await unifiedPage.evaluate(() => {
    const label = document.querySelector('#inspector [data-field="left"] .insp-key');
    label.dispatchEvent(new PointerEvent('pointerdown', { button: 0, buttons: 1, clientX: 100, pointerId: 11, pointerType: 'mouse', bubbles: true }));
    window.dispatchEvent(new PointerEvent('pointermove', { buttons: 1, clientX: 120, pointerId: 11, pointerType: 'mouse', bubbles: true }));
    const liveInput = document.querySelector('#inspector [data-field="left"] input');
    const midValue = liveInput ? liveInput.value : null;
    const midModel = window.UrhoxPreview.tree.children[0].left;
    window.dispatchEvent(new PointerEvent('pointerup', { buttons: 0, clientX: 120, pointerId: 11, pointerType: 'mouse', bubbles: true }));
    return { midValue, midModel, finalModel: window.UrhoxPreview.tree.children[0].left };
  });
  assert.deepEqual(scrubAfterTyping, { midValue: '60', midModel: 60, finalModel: 60 });

  assert.deepEqual(unifiedErrors, []);
  await unifiedPage.close();

  const legacyCoexistHtml = await buildUiEditorPageHtml({
    hostScript:
      'var stub=document.createElement("div");stub.className="web-view-controls";document.body.appendChild(stub);\n' +
      hostScript.replace('inspectorOnSelection: verifyDocumentLoading', 'unifiedChrome: true'),
    themeStyles: ':root{--bg:#121516}',
  });
  const legacyPage = await browser.newPage();
  await legacyPage.route('http://127.0.0.1:' + server.address().port + '/legacy-coexist', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: legacyCoexistHtml })
  );
  await legacyPage.goto('http://127.0.0.1:' + server.address().port + '/legacy-coexist');
  await legacyPage.waitForFunction(() => window.UrhoxChrome !== undefined);
  assert.equal(await legacyPage.evaluate(() => window.UrhoxChrome.active), false);
  await legacyPage.close();

  assert.deepEqual(errors, []);
  console.log(
    'PASS: single-page host, document loading and recovery, inspector visibility, document snapshots, inspector transforms, NanoVG blur/validation/undo, safe fit, asset URLs, dual-platform auto-sync, unified chrome & context-menu refresh'
  );
} finally {
  await browser.close();
  server.close();
}
