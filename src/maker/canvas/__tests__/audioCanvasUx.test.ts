import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { getCanvasPageHtml } from '../page';
import { getCanvasPageHtml as getSharedCanvasPageHtml } from '../../../../packages/maker-canvas/src/browser/page';
import { CANVAS_COMMAND_ACTIONS } from '../../../../packages/maker-canvas/src/features/automation';
import { canvasCommandInputFields } from '../../../../packages/maker-canvas/src/features/documentCommands';
import { MakerCanvasFiles } from '../files';

function createFakeElement(tag: string) {
  const listeners = new Map<string, Array<(...args: unknown[]) => void>>();
  const attrs = new Map<string, string>();
  const classSet = new Set<string>();
  const children: ReturnType<typeof createFakeElement>[] = [];
  const el: any = {
    tagName: tag.toUpperCase(),
    children,
    childNodes: children,
    dataset: {},
    style: {},
    hidden: false,
    textContent: '',
    title: '',
    clientWidth: 300,
    offsetWidth: 200,
    offsetHeight: 140,
    isConnected: true,
    classList: {
      add: (...names: string[]) => names.forEach((n) => classSet.add(n)),
      remove: (...names: string[]) => names.forEach((n) => classSet.delete(n)),
      toggle: (n: string, force?: boolean) => {
        const next = force === undefined ? !classSet.has(n) : Boolean(force);
        if (next) classSet.add(n);
        else classSet.delete(n);
        return next;
      },
      contains: (n: string) => classSet.has(n),
    },
    get className() {
      return Array.from(classSet).join(' ');
    },
    set className(val: string) {
      classSet.clear();
      String(val || '')
        .split(/\s+/)
        .filter(Boolean)
        .forEach((n) => classSet.add(n));
    },
    setAttribute: (k: string, v: string) => attrs.set(k, String(v)),
    getAttribute: (k: string) => attrs.get(k) ?? null,
    append: (...nodes: any[]) => {
      for (const n of nodes) {
        if (n) {
          n.parentElement = el;
          children.push(n);
        }
      }
    },
    insertBefore: (node: any, ref: any) => {
      node.parentElement = el;
      const idx = ref ? children.indexOf(ref) : -1;
      if (idx >= 0) children.splice(idx, 0, node);
      else children.push(node);
    },
    remove: () => {
      const parent = el.parentElement;
      if (!parent) return;
      const idx = parent.children.indexOf(el);
      if (idx >= 0) parent.children.splice(idx, 1);
    },
    replaceChildren: (...nodes: any[]) => {
      children.length = 0;
      el.append(...nodes);
    },
    addEventListener: (type: string, fn: (...args: unknown[]) => void) => {
      const list = listeners.get(type) || [];
      list.push(fn);
      listeners.set(type, list);
    },
    removeEventListener: (type: string, fn: (...args: unknown[]) => void) => {
      const list = listeners.get(type) || [];
      listeners.set(
        type,
        list.filter((f) => f !== fn)
      );
    },
    dispatchEvent: (event: any) => {
      const list = listeners.get(event.type) || [];
      for (const fn of list) fn(event);
      if (event.type === 'click' && typeof el.onclick === 'function') el.onclick(event);
    },
    click: () => {
      const ev = { type: 'click', stopPropagation() {}, preventDefault() {} };
      el.dispatchEvent(ev);
    },
    querySelectorAll: (selector: string): any[] => {
      const out: any[] = [];
      const match = (node: any) => {
        if (selector === '.ma-ctx-item, .ma-ctx-sep') {
          return node.classList.contains('ma-ctx-item') || node.classList.contains('ma-ctx-sep');
        }
        if (selector === '[data-menu-scope="card"]')
          return node.getAttribute('data-menu-scope') === 'card';
        if (selector === '[data-canvas-action="duplicate"]')
          return node.getAttribute('data-canvas-action') === 'duplicate';
        if (selector === '.selection-actions') return node.classList.contains('selection-actions');
        if (selector === '.canvas-card-content')
          return node.classList.contains('canvas-card-content');
        if (selector === '.ma-play-dot') return node.classList.contains('ma-play-dot');
        if (selector === '.ma-trim-handle-l') return node.classList.contains('ma-trim-handle-l');
        if (selector === '.ma-trim-handle-r') return node.classList.contains('ma-trim-handle-r');
        if (selector === 'button') return node.tagName === 'BUTTON';
        return false;
      };
      const walk = (parent: any) => {
        for (const c of parent.children) {
          if (match(c)) out.push(c);
          walk(c);
        }
      };
      walk(el);
      return out;
    },
    querySelector: (selector: string) => el.querySelectorAll(selector)[0] || null,
    getBoundingClientRect: () => ({
      left: 0,
      top: 0,
      width: el.clientWidth,
      height: 52,
      right: el.clientWidth,
      bottom: 52,
    }),
    getContext: () => null,
  };
  return el;
}

function bootAudioController(options: { doc: any; selected: Set<string>; audioAction: jest.Mock }) {
  const html = getCanvasPageHtml();
  const start = html.indexOf('function createCanvasAudioUi(ctx)');
  const end = html.indexOf('  const canvasAudioUi = canvasFeatureEnabled');
  const source = html.slice(start, end) + '\ncreateCanvasAudioUi;';

  const audioInstances: any[] = [];
  class FakeAudio {
    src: string;
    paused = true;
    loop = false;
    currentTime = 0;
    volume = 1;
    duration = 5;
    readyState = 2;
    constructor(src: string) {
      this.src = src;
      audioInstances.push(this);
    }
    play() {
      this.paused = false;
      return Promise.resolve();
    }
    pause() {
      this.paused = true;
    }
    addEventListener() {}
  }

  const fakeDoc: any = {
    hidden: false,
    activeElement: null,
    createElement: (tag: string) => createFakeElement(tag),
    addEventListener: () => {},
    querySelector: () => null,
    getElementById: () => null,
  };
  let nextFrame: (() => void) | undefined;
  const fakeWin: any = {
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    addEventListener: () => {},
    Audio: FakeAudio,
    document: fakeDoc,
    crypto: { randomUUID: () => '11111111-1111-4111-8111-111111111111' },
    requestAnimationFrame: (callback: () => void) => {
      nextFrame = callback;
      return 1;
    },
    cancelAnimationFrame: () => {
      nextFrame = undefined;
    },
    queueMicrotask: (fn: () => void) => fn(),
  };
  const sandbox: any = {
    window: fakeWin,
    document: fakeDoc,
    Audio: FakeAudio,
    crypto: fakeWin.crypto,
    requestAnimationFrame: fakeWin.requestAnimationFrame,
    cancelAnimationFrame: fakeWin.cancelAnimationFrame,
    queueMicrotask: fakeWin.queueMicrotask,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    WeakMap,
    JSON,
    Error,
    Promise,
  };
  const factory = vm.runInNewContext(source, sandbox);
  const errors: string[] = [];
  let rememberCount = 0;
  const board = createFakeElement('div');
  const world = createFakeElement('div');
  const controller = factory({
    save: async () => true,
    store: { audioAction: options.audioAction, mediaUrl: (p: string) => '/media/' + p },
    importFiles: async () => {},
    current: () => options.doc,
    remember: () => {
      rememberCount += 1;
    },
    markDirty: () => {},
    render: () => {},
    setError: (msg: string) => errors.push(msg),
    select: (ids: string[]) => {
      options.selected.clear();
      ids.forEach((id) => options.selected.add(id));
    },
    getSelected: () => options.selected,
    getDrag: () => null,
    isHandMode: () => false,
    isSpace: () => false,
    hideContextMenu: () => {},
    contextMenuEl: () => null,
    board,
    world,
    nextPlacement: () => ({ x: 100, y: 100 }),
  });
  return {
    controller,
    errors,
    audioInstances,
    advanceFrame() {
      const callback = nextFrame;
      nextFrame = undefined;
      callback?.();
    },
    world,
    getRememberCount: () => rememberCount,
    createFakeElement,
  };
}

describe('Audio canvas minimalist UX invariants and runtime controller behavior', () => {
  const localHtml = getCanvasPageHtml();
  const sharedHtml = getSharedCanvasPageHtml({
    hostScript: 'function createCanvasHost() { return {}; }',
  });

  it('adds zero extra buttons or file inputs to the canvas top header', () => {
    const localHeader = localHtml.match(/<header>[\s\S]*?<\/header>/i)?.[0] || '';
    const sharedHeader = sharedHtml.match(/<header>[\s\S]*?<\/header>/i)?.[0] || '';
    expect(localHeader).toBe(sharedHeader);
    expect(localHtml).not.toContain('id="add-audio"');
    expect(localHtml).not.toContain('id="add-voice"');
    expect(localHtml).not.toContain('id="import-audio"');
    expect(localHtml).not.toContain('id="audio-file"');
  });

  it('contains zero audio dialogs, prompt/confirm calls, or card form inputs inside the audio controller', () => {
    const start = localHtml.indexOf('function createCanvasAudioUi(ctx)');
    const end = localHtml.indexOf('  const canvasAudioUi = canvasFeatureEnabled');
    const controller = localHtml.slice(start, end);
    expect(controller).not.toMatch(/createElement\(['"`](input|textarea|select|dialog)['"`]\)/i);
    expect(controller).not.toMatch(/window\.(prompt|confirm)\s*\(/);
    expect(controller).not.toContain('showModal(');
  });

  it('registers audio-create-audition-set and extended draft/apply fields in shared command schema', () => {
    expect(CANVAS_COMMAND_ACTIONS).toContain('audio-create-draft');
    expect(CANVAS_COMMAND_ACTIONS).toContain('audio-create-audition-set');
    expect(CANVAS_COMMAND_ACTIONS).toContain('audio-apply-result');
    const fields = canvasCommandInputFields();
    expect(fields['audio-create-audition-set']).toEqual(
      expect.arrayContaining(['name', 'sampleText', 'candidates', 'aliases'])
    );
    expect(fields['audio-create-draft']).toEqual(
      expect.arrayContaining(['characterId', 'voiceRevision', 'prompt', 'mode', 'sourceId'])
    );
    expect(fields['audio-apply-result']).toEqual(
      expect.arrayContaining(['nodeId', 'receiptId', 'operation'])
    );
  });

  it('generates pure-ASCII characterId for Chinese character names and refuses blind 409 overwrite', async () => {
    const voiceId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const audId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const doc = {
      id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      revision: 1,
      nodes: [
        {
          id: voiceId,
          type: 'voice',
          title: '灰港守夜人',
          voiceInfo: { name: '灰港守夜人', aliases: ['守夜人'], source: 'sample', voiceUri: '' },
        },
        {
          id: audId,
          type: 'audio',
          title: '灰港守夜人 · 试音 A',
          assetPath: '.maker/canvases/c/audio/audio-1.mp3',
          audioInfo: {
            category: 'voice',
            duration: 4.5,
            auditionForVoiceId: voiceId,
            auditionState: 'candidate',
          },
        },
      ],
      edges: [],
    };
    const audioAction = jest.fn(async (_cid: string, action: string, body: any) => {
      if (action === 'request-status') return { record: null };
      if (action === 'register-voice')
        return { fileId: 'file-v-123', env: 'rnd', projectId: 'proj-1' };
      if (action === 'characters')
        return { env: 'rnd', projectId: 'proj-1', revision: 2, characters: [] };
      if (action === 'save-character') {
        expect(body.id).toMatch(/^[a-zA-Z0-9_-]{1,128}$/);
        expect(body.record.id).toBe(body.id);
        expect(body.record.name).toBe('灰港守夜人');
        throw new Error('409 revision 冲突');
      }
      return {};
    });

    const { controller, errors } = bootAudioController({
      doc,
      selected: new Set([audId]),
      audioAction,
    });
    const menu = createFakeElement('div');
    const cardEl = createFakeElement('article');
    cardEl.dataset.id = audId;
    controller.contextMenu(menu, cardEl, new Set([audId]));
    const bindBtn = menu
      .querySelectorAll('button')
      .find((b: any) => b.textContent.includes('设为「灰港守夜人」音色'));
    expect(bindBtn).toBeTruthy();
    bindBtn.click(); // arm 2-step confirmation
    bindBtn.click(); // confirm
    await new Promise((r) => setTimeout(r, 20));

    // Exactly 1 save-character call (NO blind 409 retry!)
    const saveCalls = audioAction.mock.calls.filter((c) => c[1] === 'save-character');
    expect(saveCalls).toHaveLength(1);
    expect(errors.some((e) => e.includes('409'))).toBe(true);
  });

  it('sends exact title, top-level normalizeLufs, and timeline fields on export', async () => {
    const audId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const doc = {
      id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      revision: 1,
      nodes: [
        {
          id: audId,
          type: 'audio',
          title: '战斗 · 影刃大招',
          assetPath: '.maker/canvases/c/audio/audio-1.mp3',
          audioInfo: {
            category: 'voice',
            duration: 5.7,
            segments: [{ id: 's1', start: 0, end: 2, label: '起音' }],
            words: [{ char: '影', start: 0, end: 0.2 }],
            srt: '1\n00:00:00,000 --> 00:00:02,000\n影刃出鞘',
            edit: { gainDb: 1.5, speed: 1.2, loop: true, syncOffsetMs: 40 },
          },
        },
      ],
      edges: [],
    };
    const audioAction = jest.fn(async () => ({ exported: [{ title: '战斗 · 影刃大招' }] }));
    const { controller } = bootAudioController({ doc, selected: new Set([audId]), audioAction });
    const menu = createFakeElement('div');
    const cardEl = createFakeElement('article');
    cardEl.dataset.id = audId;
    controller.contextMenu(menu, cardEl, new Set([audId]));
    const expBtn = menu
      .querySelectorAll('button')
      .find((b: any) => b.textContent.includes('导出到游戏'));
    expBtn.click();
    await new Promise((r) => setTimeout(r, 10));

    expect(audioAction).toHaveBeenCalledWith(
      doc.id,
      'export',
      expect.objectContaining({
        normalizeLufs: true,
        items: [
          expect.objectContaining({
            nodeId: audId,
            title: '战斗 · 影刃大招',
            srt: '1\n00:00:00,000 --> 00:00:02,000\n影刃出鞘',
            segments: [{ id: 's1', start: 0, end: 2, label: '起音' }],
            words: [{ char: '影', start: 0, end: 0.2 }],
          }),
        ],
      })
    );
  });

  it('preserves speed, loop, and syncOffsetMs when committing trim edits', () => {
    const audId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const doc = {
      id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      revision: 1,
      nodes: [
        {
          id: audId,
          type: 'audio',
          title: '旧卡',
          assetPath: '.maker/canvases/c/audio/audio-1.mp3',
          audioInfo: {
            category: 'sfx',
            duration: 6.0,
            edit: { trimStart: 0.5, speed: 1.25, loop: true, syncOffsetMs: 120 },
          },
        },
      ],
      edges: [],
    };
    const selected = new Set([audId]);
    const { controller } = bootAudioController({ doc, selected, audioAction: jest.fn() });
    const menu = createFakeElement('div');
    const cardEl = createFakeElement('article');
    cardEl.dataset.id = audId;
    controller.contextMenu(menu, cardEl, selected);
    const trimBtn = menu
      .querySelectorAll('button')
      .find((b: any) => b.textContent.includes('裁切与调音'));
    trimBtn.click();

    const selMenu = createFakeElement('div');
    const selToolbar = createFakeElement('div');
    controller.handleSelection([doc.nodes[0]], selMenu, selToolbar);
    const doneBtn = selToolbar
      .querySelectorAll('button')
      .find((b: any) => b.textContent === '完成');
    doneBtn.click();

    expect(doc.nodes[0].audioInfo.edit).toEqual({
      trimStart: 0.5,
      speed: 1.25,
      loop: true,
      syncOffsetMs: 120,
    });
  });

  it('drops old edits only when applying a new recording', async () => {
    const node = {
      id: 'line',
      type: 'audio',
      assetPath: 'old.mp3',
      audioInfo: { category: 'voice', duration: 5, receiptId: 'old', edit: { trimStart: 3 } },
    };
    const doc = { id: 'doc', nodes: [node], edges: [] };
    const audioAction = jest.fn(async () => ({
      record: { id: 'new', status: 'ready', result: { relativePath: 'new.mp3', duration: 2 } },
    }));
    const { controller } = bootAudioController({ doc, selected: new Set(), audioAction });
    const apply = () =>
      controller.audioCommand('audio-apply-result', { nodeId: node.id, receiptId: 'new' });
    await apply();
    expect(node.audioInfo.edit).toBeUndefined();
    node.audioInfo.edit = { trimStart: 0.3 };
    await apply();
    expect(node.audioInfo.edit).toEqual({ trimStart: 0.3 });
  });

  async function startVideoPreview(edit: Record<string, number>) {
    const nodes = [
      { id: 'clip', type: 'video-source', assetPath: 'clip.mp4' },
      {
        id: 'line',
        type: 'audio',
        assetPath: 'line.mp3',
        audioInfo: { duration: 5, edit },
      },
    ];
    const selected = new Set(['clip', 'line']);
    const { controller, world, audioInstances, advanceFrame, errors } = bootAudioController({
      doc: { id: 'doc', nodes, edges: [] },
      selected,
      audioAction: jest.fn(),
    });
    const video = {
      isConnected: true,
      currentTime: 0,
      paused: false,
      ended: false,
      seeking: false,
      readyState: 4,
      muted: false,
      play: async () => {},
      pause: jest.fn(),
    };
    const menu = createFakeElement('div');
    controller.handleSelection(nodes, menu, createFakeElement('div'));
    world.querySelector = () => ({ querySelector: () => video });
    menu
      .querySelectorAll('button')
      .find((button: any) => button.textContent === '音画同播')
      .click();
    await Promise.resolve();
    return { audio: audioInstances[0], video, advanceFrame, errors };
  }

  it.each([-400, 0, 400])(
    'follows video pauses, seeks and buffering at offset %i',
    async (syncOffsetMs) => {
      const { audio, video, advanceFrame } = await startVideoPreview({ speed: 1.25, syncOffsetMs });
      expect(audio.playbackRate).toBe(1.25);
      expect(audio.muted).toBe(syncOffsetMs > 0);
      expect(audio.currentTime).toBeCloseTo(syncOffsetMs < 0 ? 0.5 : 0);
      video.currentTime = 1;
      advanceFrame();
      expect(audio.paused).toBe(false);
      expect(audio.muted).toBe(false);
      for (const state of [{ paused: true }, { readyState: 2 }, { seeking: true }]) {
        const before = audio.currentTime;
        Object.assign(video, state);
        video.currentTime += 0.5;
        advanceFrame();
        expect(audio.paused).toBe(true);
        expect(audio.currentTime).toBe(before);
        Object.assign(video, { paused: false, readyState: 4, seeking: false });
        advanceFrame();
        expect(audio.paused).toBe(false);
        expect(audio.currentTime).toBeCloseTo((video.currentTime - syncOffsetMs / 1000) * 1.25);
      }
      video.ended = true;
      advanceFrame();
      expect(audio.paused).toBe(true);
      expect(video.muted).toBe(false);
    }
  );

  it('aligns short offsets and restores video sound after a media error', async () => {
    const { audio, video, advanceFrame, errors } = await startVideoPreview({ syncOffsetMs: -40 });
    expect(audio.currentTime).toBeCloseTo(0.04);
    Object.assign(video, { error: { code: 3 } });
    advanceFrame();
    expect(audio.paused).toBe(true);
    expect(video.muted).toBe(false);
    expect(errors).toHaveLength(1);
  });

  it.each([0.5, 2])('times both fades in output seconds at speed %f', async (speed) => {
    const { audio, video, advanceFrame } = await startVideoPreview({
      speed,
      trimStart: 1,
      trimEnd: 5,
      fadeIn: 0.8,
      fadeOut: 0.8,
    });
    for (const elapsed of [0.4, 4 / speed - 0.4]) {
      video.currentTime = elapsed;
      audio.currentTime = 1 + elapsed * speed;
      advanceFrame();
      expect(audio.volume).toBeCloseTo(0.5);
    }
  });

  it('throws from audio-apply-result when receipt is unconfirmed or failed instead of false-succeeding', async () => {
    const audId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const doc = {
      id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      revision: 1,
      nodes: [
        { id: audId, type: 'audio', title: '草稿', audioInfo: { category: 'voice', duration: 0 } },
      ],
      edges: [],
    };
    const audioAction = jest.fn(async () => ({
      record: { id: 'rcpt-1', status: 'unconfirmed' },
    }));
    const { controller } = bootAudioController({ doc, selected: new Set(), audioAction });
    await expect(
      controller.audioCommand('audio-apply-result', { nodeId: audId, receiptId: 'rcpt-1' })
    ).rejects.toThrow(/待核对/);
  });

  it('stops multi-track mix playback when selection switches to an unrelated note card', () => {
    const secId = '11111111-1111-4111-8111-111111111110';
    const a1 = '22222222-2222-4222-8222-222222222221';
    const a2 = '22222222-2222-4222-8222-222222222222';
    const noteId = '33333333-3333-4333-8333-333333333333';
    const doc = {
      id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      revision: 1,
      nodes: [
        { id: secId, type: 'section', title: '分轨组' },
        {
          id: a1,
          type: 'audio',
          sectionId: secId,
          title: '轨1',
          assetPath: 'a1.mp3',
          audioInfo: { category: 'stem', duration: 3 },
        },
        {
          id: a2,
          type: 'audio',
          sectionId: secId,
          title: '轨2',
          assetPath: 'a2.mp3',
          audioInfo: { category: 'stem', duration: 3 },
        },
        { id: noteId, type: 'note', title: '便签', text: 'hello' },
      ],
      edges: [],
    };
    const selected = new Set([secId]);
    const { controller, audioInstances } = bootAudioController({
      doc,
      selected,
      audioAction: jest.fn(),
    });
    const selMenu = createFakeElement('div');
    const selToolbar = createFakeElement('div');
    controller.handleSelection([doc.nodes[0]], selMenu, selToolbar);
    const mixBtn = selMenu
      .querySelectorAll('button')
      .find((b: any) => b.textContent.includes('同步合播'));
    mixBtn.click();
    expect(audioInstances).toHaveLength(2);
    expect(audioInstances.every((a) => !a.paused)).toBe(true);

    // Switch selection to unrelated note card -> mix playback must stop!
    selected.clear();
    selected.add(noteId);
    controller.beforeRender(doc);
    expect(audioInstances.every((a) => a.paused)).toBe(true);
  });

  it('marks definitive upstream terminalFailure as failed receipt (allowing retry) while keeping unknown errors unconfirmed', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-audio-receipt-'));
    try {
      const files = new MakerCanvasFiles(tmpDir);
      const created = await files.create('receipt-test');
      const nodeId = '44444444-4444-4444-8444-444444444444';

      await expect(
        files.recordAudioRequest(created.id, nodeId, 'generate', null, async (progress) => {
          progress({ operationId: 'op-1', jobId: 'job-1' });
          throw Object.assign(new Error('upstream model rejected prompt'), {
            status: 502,
            terminalFailure: true,
          });
        })
      ).rejects.toThrow('upstream model rejected prompt');

      const failedReceipt = files.readAudioReceipt(created.id, nodeId, 'generate');
      expect(failedReceipt?.status).toBe('failed');

      // Retry with previousId = failedReceipt.id is allowed!
      const retried = await files.recordAudioRequest(
        created.id,
        nodeId,
        'generate',
        failedReceipt!.id,
        async () => ({ relativePath: '.maker/canvases/x/audio/audio-ok.mp3' })
      );
      expect((retried as any).receiptId).toBeTruthy();

      // Network drop (non-terminal) stays unconfirmed and blocks blind replay
      const nodeId2 = '55555555-5555-4555-8555-555555555555';
      await expect(
        files.recordAudioRequest(created.id, nodeId2, 'generate', null, async (progress) => {
          progress({ operationId: 'op-2', jobId: 'job-2' });
          throw new Error('ECONNRESET');
        })
      ).rejects.toThrow('ECONNRESET');
      const unconfirmed = files.readAudioReceipt(created.id, nodeId2, 'generate');
      expect(unconfirmed?.status).toBe('unconfirmed');
      await expect(
        files.recordAudioRequest(created.id, nodeId2, 'generate', unconfirmed!.id, async () => ({}))
      ).rejects.toThrow(/尚未确认/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
