import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

class El {
  tag: string;
  children: El[] = [];
  parent: El | null = null;
  isConnected = true;
  get parentElement() {
    return this.parent;
  }
  className = '';
  get classList() {
    return {
      add: (...names: string[]) => {
        const have = new Set(this.className.split(' ').filter(Boolean));
        for (const name of names) have.add(name);
        this.className = Array.from(have).join(' ');
      },
    };
  }
  textContent = '';
  dataset: Record<string, string> = {};
  disabled = false;
  type = '';
  value = '';
  style: Record<string, string> = {};
  listeners: Record<string, Array<(event: any) => void>> = {};
  attributes: Record<string, string> = {};
  constructor(tag: string) {
    this.tag = tag;
  }
  append(...nodes: El[]) {
    for (const node of nodes) {
      node.parent = this;
      this.children.push(node);
    }
  }
  after(node: El) {
    const parent = this.parent;
    if (!parent) throw new Error('no parent');
    node.parent = parent;
    const index = parent.children.indexOf(this);
    parent.children.splice(index + 1, 0, node);
  }
  closest(selector: string) {
    if (this.matches(selector)) return this;
    let current: El | null = this.parent;
    while (current) {
      if (current.matches(selector)) return current;
      current = current.parent;
    }
    return null;
  }
  matches(selector: string) {
    if (selector === '.card') return this.className.split(' ').includes('card');
    return false;
  }
  querySelector(selector: string) {
    const found = this.querySelectorAll(selector);
    return found[0] || null;
  }
  querySelectorAll(selector: string): El[] {
    const out: El[] = [];
    const visit = (node: El) => {
      if (match(node, selector)) out.push(node);
      for (const child of node.children) visit(child);
    };
    for (const child of this.children) visit(child);
    return out;
  }
  addEventListener(type: string, fn: (event: any) => void) {
    (this.listeners[type] ||= []).push(fn);
  }
  setAttribute(name: string, value: string) {
    this.attributes[name] = value;
    if (name === 'class') this.className = value;
  }
  getAttribute(name: string) {
    return this.attributes[name] ?? null;
  }
  remove() {
    this.parent?.children.splice(this.parent.children.indexOf(this), 1);
    this.parent = null;
  }
  click() {
    for (const fn of this.listeners.click || [])
      fn({ stopPropagation() {}, preventDefault() {}, key: 'Enter', isComposing: false });
  }
  getContext() {
    return { clearRect() {}, drawImage() {} };
  }
}
function match(node: El, selector: string) {
  if (selector === 'button') return node.tag === 'button';
  if (selector.startsWith(':scope > ')) return false;
  if (selector.includes('.canvas-group-state'))
    return node.className.split(' ').includes('canvas-group-state');
  if (selector === '.canvas-sprite-chat')
    return node.className.split(' ').includes('canvas-sprite-chat');
  if (selector === '.card') return node.className.split(' ').includes('card');
  return false;
}
function installDom() {
  const root = new El('div');
  (globalThis as any).document = {
    hidden: false,
    body: root,
    addEventListener() {},
    createElement: (tag: string) => new El(tag),
  };
  (globalThis as any).CSS = { escape: (value: string) => value };
  (globalThis as any).performance = { now: () => (globalThis as any).__now || 0 };
  const queued: Array<(now: number) => void> = [];
  (globalThis as any).__frames = queued;
  (globalThis as any).requestAnimationFrame = (fn: (now: number) => void) => {
    queued.push(fn);
    return queued.length;
  };
  (globalThis as any).cancelAnimationFrame = () => {
    queued.length = 0;
  };
  (globalThis as any).__step = () => {
    const fn = queued.shift();
    if (!fn) return;
    (globalThis as any).__now = ((globalThis as any).__now || 0) + 200;
    fn((globalThis as any).__now);
  };
  (globalThis as any).Image = class {
    onload: null | (() => void) = null;
    onerror: null | (() => void) = null;
    set src(_value: string) {
      queueMicrotask(() => this.onload?.());
    }
  };
  return root;
}

test('sprite preview opens paused on the first frame and re-renders keep playback', async () => {
  installDom();
  const { createAnimationCards } = await import('./src/browser/animation.ts');
  const frames = [0, 1, 2, 3].map(() => ({
    x: 0,
    y: 0,
    width: 8,
    height: 8,
    sourceWidth: 8,
    sourceHeight: 8,
    duration: 0,
  }));
  const node = {
    id: 'anim-1',
    type: 'animation',
    assetPath: 'assets/sprites/hero/sheet.png',
    frameSetInfo: { fps: 8, frames, frameCount: 4 },
  };
  const cards = createAnimationCards(() => 'blob:sheet');
  const card = new El('div');
  cards.beginRender([node as any]);
  cards.render(card as any, node as any);
  await new Promise((resolve) => setTimeout(resolve, 20));
  const buttons = () => card.querySelectorAll('button');
  const canvases = () => card.children.filter((child) => child.tag === 'canvas');
  const play = buttons()[buttons().length - 1];
  const canvas = canvases()[canvases().length - 1];
  assert.equal(play.textContent, '播放');
  assert.equal(canvas.dataset.frameIndex, '0');
  assert.equal((globalThis as any).__frames.length, 0);
  play.click();
  assert.equal(play.textContent, '暂停');
  assert.equal(canvas.dataset.frameIndex, '0');
  (globalThis as any).__step();
  assert.notEqual(canvas.dataset.frameIndex, '0');
  const held = canvas.dataset.frameIndex;
  cards.beginRender([node as any]);
  cards.render(card as any, node as any);
  const again = buttons()[buttons().length - 1];
  const canvas2 = canvases()[canvases().length - 1];
  assert.equal(again.textContent, '暂停');
  assert.equal(canvas2.dataset.frameIndex, held);
  again.click();
  assert.equal(again.textContent, '播放');
  const paused = canvas2.dataset.frameIndex;
  cards.beginRender([node as any]);
  cards.render(card as any, node as any);
  assert.equal(buttons()[buttons().length - 1].textContent, '播放');
  assert.equal(canvases()[canvases().length - 1].dataset.frameIndex, paused);
  const reopened = createAnimationCards(() => 'blob:sheet');
  const fresh = new El('div');
  reopened.beginRender([node as any]);
  reopened.render(fresh as any, node as any);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(fresh.querySelectorAll('button')[0].textContent, '播放');
  assert.equal(fresh.children.find((child) => child.tag === 'canvas')!.dataset.frameIndex, '0');
});

test('legacy ui split header follows the sprite cluster and keeps the editor out of it', async () => {
  installDom();
  const root = (globalThis as any).document.body as El;
  const { createCanvasUiSplitController } = await import('./src/browser/uiSplit.ts');
  const card = new El('div');
  card.className = 'card';
  card.dataset.id = 'group-1';
  card.attributes['data-id'] = 'group-1';
  const header = new El('div');
  header.className = 'canvas-card-header';
  const heading = new El('div');
  heading.className = 'canvas-card-heading';
  const title = new El('strong');
  title.className = 'canvas-card-title';
  title.textContent = 'UI 切分：inventory';
  const meta = new El('small');
  meta.className = 'canvas-card-meta';
  meta.textContent = '4 个节点';
  heading.append(title, meta);
  const badge = new El('span');
  badge.className = 'canvas-group-state';
  const menu = new El('button');
  menu.className = 'canvas-card-menu';
  menu.textContent = '⋯';
  header.append(heading, badge, menu);
  card.append(header);
  card.style.width = '960px';
  root.append(card);
  const original = root.querySelector.bind(root);
  root.querySelector = (selector: string) => {
    if (selector.includes('group-1') && selector.includes('canvas-group-state')) return badge;
    return original(selector);
  };
  root.querySelectorAll = (selector: string) => {
    if (selector === ':scope > .ui-split-actions')
      return card.children.filter((child) => child.className.includes('ui-split-actions'));
    if (selector === '.canvas-sprite-chat')
      return header.children.filter((child) =>
        child.className.split(' ').includes('canvas-sprite-chat')
      );
    return [];
  };
  card.querySelectorAll = root.querySelectorAll;
  header.querySelectorAll = (selector: string) =>
    selector === '.canvas-sprite-chat'
      ? header.children.filter((child) => child.className.split(' ').includes('canvas-sprite-chat'))
      : [];
  let renders = 0;
  const controller = createCanvasUiSplitController({
    current: () => ({
      id: 'canvas',
      title: '画布',
      nodes: [
        {
          id: 'group-1',
          type: 'section',
          uiSplit: {
            name: 'inventory',
            sourcePath: 'assets/a.png',
            phase: '已完成',
            chatId: 'chat-1',
          },
        },
        { id: 'old-mirror', sectionId: 'group-1' },
      ],
    }),
    store: {},
    host: { openSpriteChat() {}, openUiSplitEditor() {}, downloadUiSplit() {} },
    save: async () => true,
    changed() {},
    render() {
      renders += 1;
    },
    remember() {},
    createId: () => 'id',
    error() {},
  });
  controller.decorate(root as any);
  assert.deepEqual(
    header.children.map((child) => child.className.split(' ')[0]),
    ['canvas-card-heading', 'canvas-group-state', 'canvas-sprite-chat', 'canvas-card-menu']
  );
  assert.equal(header.children[1].textContent, '已完成');
  assert.equal(header.children[2].textContent, '打开会话');
  assert.equal(header.children[3].textContent, '⋯');
  assert.equal(card.className.includes('canvas-sprite-group'), true);
  assert.equal(
    header.children.some((child) => child.textContent === '重新整理'),
    false
  );
  assert.equal(
    header.children.some((child) => child.textContent === '打开 UI 编辑器'),
    false
  );
  const bar = card.children.find((child) => child.className.includes('ui-split-actions'));
  assert.ok(bar);
  assert.equal(bar!.parent, card);
  assert.notEqual(bar!.parent, header);
  const primary = bar!.children[0].children.find((button) =>
    button.className.includes('group-queue-primary')
  );
  assert.equal(primary?.textContent, '打开 UI 编辑器');
  const state = controller.actions({ id: 'group-1', uiSplit: { phase: '已完成' } });
  assert.equal(state.tidy.disabled, false);
  assert.equal(state.editor.disabled, false);
  assert.equal(renders, 0);
});

test('Web canvas syncs existing UI splits even when starting new runs is disabled', async () => {
  const { getCanvasPageHtml } = await import('./src/browser/page.ts');
  const { canvasFeatureEnabled } = await import('./src/browser/capabilities.ts');
  const html = getCanvasPageHtml({ hostScript: 'function createCanvasHost() {}' });
  const sync = html.match(/function uiSplitSync\(force\) \{[^\n]+/u)?.[0];
  assert.ok(sync);
  assert.match(html, /host\.startUiSplit && !host\.readOnly && !node\.mirror/u);

  let syncs = 0;
  const context: any = {
    canvasWeb: true,
    canvasFeatureEnabled,
    host: { readOnly: false, store: { platform: 'web' as const }, features: {} },
    store: { platform: 'web' as const, readUiSplitProgress() {} },
    uiSplitController: undefined,
    scheduleUiSplitPoll() {},
    flush() {},
    markDirty() {},
    renderUiSplit() {},
    uiSplitMediaNeedsRead() {},
    recoverUiSplitMedia() {},
    remember() {},
    setError(message: string) {
      assert.fail(message);
    },
    uiSplitFactory() {
      return {
        async sync() {
          syncs++;
        },
      };
    },
  };
  await runInNewContext(sync + '\nuiSplitSync();', context);
  assert.equal(syncs, 1);
  // Blocked on local platform or when uiSplit feature is explicitly disabled.
  context.host.store = { platform: 'local' };
  await runInNewContext(sync + '\nuiSplitSync();', context);
  assert.equal(syncs, 1);
  context.host.store = { platform: 'web' };
  context.host.features = { uiSplit: false };
  await runInNewContext(sync + '\nuiSplitSync();', context);
  assert.equal(syncs, 1);
  // Re-enabled on Web, then blocked by readOnly.
  context.host.features = {};
  await runInNewContext(sync + '\nuiSplitSync();', context);
  assert.equal(syncs, 2);
  context.host.readOnly = true;
  await runInNewContext(sync + '\nuiSplitSync();', context);
  assert.equal(syncs, 2);
});

test('canvas boots only once', async () => {
  const { getCanvasPageHtml } = await import('./src/browser/page.ts');
  const html = getCanvasPageHtml({ hostScript: 'function createCanvasHost() {}' });
  assert.equal(html.match(/void boot\(\)/gu)?.length, 1);
});

test('host sync requested while hidden resumes both mirrors on visibility', async () => {
  const { getCanvasPageHtml } = await import('./src/browser/page.ts');
  const html = getCanvasPageHtml({ hostScript: 'function createCanvasHost() {}' });
  const block = html.match(
    / {2}var uiSplitController;[^]*?(?= {2}function uiSplitSectionEntries)/u
  )?.[0];
  assert.ok(block);

  let visible = false;
  const calls: Array<[string, boolean]> = [];
  const controls = runInNewContext(block + '\n({ syncCanvasMirrors, resumeCanvasMirrorPolls });', {
    canvasPollVisible: () => visible,
    async syncAllSprites(force: boolean) {
      calls.push(['sprite', force]);
    },
    async uiSplitSync(force: boolean) {
      calls.push(['ui', force]);
    },
  });
  await controls.syncCanvasMirrors();
  assert.deepEqual(calls, []);
  visible = true;
  controls.resumeCanvasMirrorPolls();
  assert.deepEqual(calls, [
    ['sprite', true],
    ['ui', true],
  ]);
});

test('unload save reconciles after reload only when a save was in flight and still stale', async () => {
  const { getCanvasPageHtml } = await import('./src/browser/page.ts');
  const html = getCanvasPageHtml({ hostScript: 'function createCanvasHost() {}' });
  const block = html.match(
    / {2}const UNLOAD_SAVE_KEY = 'maker-canvas:unload-save';[^]*?(?= {2}function markDirty\(options\))/u
  )?.[0];
  assert.ok(block);
  assert.equal((html.match(/void boot\(\)\./gu) ?? []).length, 1);
  assert.match(html, /checkUnloadSaveAfterBoot\(\);/u);

  const storage = new Map<string, string>();
  const timers: Array<() => void> = [];
  let reconcileCalls = 0;
  let serverRevision = 2;
  let warning = '';
  const state = {
    documentState: { id: 'canvas-1', revision: 2 },
    dirty: false,
    saveConflict: false,
  };
  const controls = runInNewContext(
    block + '\n({ recordUnloadSave, checkUnloadSaveAfterBoot, readUnloadSave });',
    {
      Date,
      window: {
        sessionStorage: {
          getItem: (key: string) => storage.get(key) ?? null,
          setItem: (key: string, value: string) => storage.set(key, value),
          removeItem: (key: string) => storage.delete(key),
        },
      },
      setTimeout: (fn: () => void) => {
        timers.push(fn);
        return timers.length;
      },
      clearTimeout: () => {},
      get documentState() {
        return state.documentState;
      },
      dirty: () => state.dirty,
      get saveConflict() {
        return state.saveConflict;
      },
      setError(message: string) {
        warning = message;
      },
      reconcileCanvasFile: async () => {
        reconcileCalls += 1;
        state.documentState.revision = serverRevision;
      },
    }
  );

  // Normal boot without unload marker schedules zero extra fetches.
  controls.checkUnloadSaveAfterBoot();
  assert.equal(timers.length, 0);

  // Reload where initial GET already returned the new revision clears marker with zero fetches.
  controls.recordUnloadSave('canvas-1', 2);
  state.documentState = { id: 'canvas-1', revision: 3 };
  controls.checkUnloadSaveAfterBoot();
  assert.equal(timers.length, 0);
  assert.equal(controls.readUnloadSave(), null);

  // Reload where initial GET returned stale revision reconciles and stops once updated.
  controls.recordUnloadSave('canvas-1', 2);
  state.documentState = { id: 'canvas-1', revision: 2 };
  serverRevision = 2;
  controls.checkUnloadSaveAfterBoot();
  assert.equal(timers.length, 1);
  timers.shift()!();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(reconcileCalls, 1);
  assert.equal(timers.length, 1);

  serverRevision = 3;
  timers.shift()!();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(reconcileCalls, 2);
  assert.equal(state.documentState.revision, 3);
  assert.equal(timers.length, 0);

  controls.recordUnloadSave('canvas-1', 2, [], true);
  controls.checkUnloadSaveAfterBoot();
  assert.equal(timers.length, 1);
  serverRevision = 4;
  timers.shift()!();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(state.documentState.revision, 4);
  assert.equal(timers.length, 0);
  assert.equal(warning, '');
  controls.recordUnloadSave('canvas-1', 3, [], true);
  controls.checkUnloadSaveAfterBoot();
  for (let attempt = 0; attempt < 3; attempt++) {
    timers.shift()!();
    await Promise.resolve();
    await Promise.resolve();
  }
  assert.equal(timers.length, 0);
  assert.match(warning, /未确认/u);
});

test('pagehide submits pending text, additions and deletions only against the in-flight layout', async () => {
  const { getCanvasPageHtml } = await import('./src/browser/page.ts');
  const html = getCanvasPageHtml({ hostScript: 'function createCanvasHost() {}' });
  const helpers = html.slice(
    html.indexOf('  const UNLOAD_SAVE_KEY'),
    html.indexOf('  function markDirty(options)')
  );
  const handler = html.slice(
    html.indexOf("  window.addEventListener('pagehide'"),
    html.indexOf("  window.addEventListener('pageshow'")
  );
  const snapshot = {
    id: 'canvas',
    revision: 7,
    nodes: [{ id: 'note', text: '初稿' }, { id: 'removed' }],
  };
  const current = { ...snapshot, nodes: [{ id: 'note', text: '最终内容' }, { id: 'added' }] };
  const writes: unknown[] = [];
  let stored = '';
  const host = { readOnly: false };
  const context = {
    window: {
      addEventListener(_event: string, callback: (event: { persisted: boolean }) => void) {
        callback({ persisted: false });
        callback({ persisted: false });
      },
      sessionStorage: {
        setItem(_key: string, value: string) {
          stored = value;
        },
      },
    },
    host,
    store: {
      platform: 'local',
      async save(value: unknown) {
        writes.push(value);
      },
    },
    layout: JSON.stringify,
    structuredClone,
    keptViewport: null,
    documentState: current,
    inFlightSnapshot: snapshot,
    pendingSave: Promise.resolve(),
    saveConflict: false,
    peerBlock: () => '',
    clearTimeout() {},
    canvasSaveSchedule: { flushNow: () => false },
  };
  const hide = () =>
    runInNewContext(helpers + handler, { ...context, window: { ...context.window } });
  hide();
  assert.deepEqual(writes, [{ ...current, revision: 8, baseLayout: JSON.stringify(snapshot) }]);
  assert.equal(JSON.parse(stored).followUp, true);
  assert.ok(!stored.includes('最终内容'));
  host.readOnly = true;
  hide();
  host.readOnly = false;
  context.saveConflict = true;
  hide();
  context.saveConflict = false;
  context.store.platform = 'web';
  hide();
  context.store.platform = 'local';
  context.inFlightSnapshot = current;
  hide();
  assert.equal(writes.length, 1);
});

test('restore only unacknowledged card positions after the in-flight save lands', async () => {
  const { getCanvasPageHtml } = await import('./src/browser/page.ts');
  const html = getCanvasPageHtml({ hostScript: 'function createCanvasHost() {}' });
  const block = html.slice(
    html.indexOf('  const UNLOAD_SAVE_KEY'),
    html.indexOf('  function markDirty(options)')
  );
  const card = { id: 'image', type: 'image', x: 340, y: 50 };
  const submitted = { id: 'canvas', revision: 1, nodes: [card] };
  const latest = { ...submitted, nodes: [{ ...card, x: 395 }] };
  const loaded = { ...submitted, revision: 2, nodes: [{ ...card }] };
  let stored = '';
  const timers: Array<() => void> = [];
  const host = { readOnly: false };
  let dirty = false;
  const controls = runInNewContext(
    block + '\n({ pendingCanvasMoves, recordUnloadSave, checkUnloadSaveAfterBoot });',
    {
      window: {
        sessionStorage: {
          setItem: (_key: string, value: string) => {
            stored = value;
          },
          getItem: () => stored,
          removeItem: () => {
            stored = '';
          },
        },
      },
      documentState: loaded,
      host,
      dirty: () => dirty,
      setTimeout: (callback: () => void) => timers.push(callback),
      clearTimeout() {},
      async reconcileCanvasFile() {
        loaded.revision = 2;
        loaded.nodes[0].x = card.x;
      },
      saveConflict: false,
      peerReason: '',
      hostEditBlocked: () => false,
      setStatus() {},
      setError() {},
      render() {},
    }
  );
  const moves = controls.pendingCanvasMoves(submitted, latest);
  const reload = () => {
    controls.recordUnloadSave(submitted.id, submitted.revision, moves);
    controls.checkUnloadSaveAfterBoot();
  };
  reload();
  assert.equal(loaded.nodes[0].x, 395);
  assert.equal(stored, '');
  loaded.nodes[0].x = 480;
  reload();
  assert.equal(loaded.nodes[0].x, 480);
  loaded.nodes[0].x = card.x;
  host.readOnly = true;
  reload();
  assert.equal(loaded.nodes[0].x, 340);
  host.readOnly = false;
  dirty = true;
  reload();
  assert.equal(loaded.nodes[0].x, 340);
  dirty = false;
  loaded.revision = 3;
  reload();
  assert.equal(loaded.nodes[0].x, 340);
  loaded.revision = 1;
  loaded.nodes[0].x = 300;
  reload();
  assert.equal(timers.length, 1);
  timers.shift()!();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(loaded.nodes[0].x, 395);
  assert.equal(timers.length, 0);
});
