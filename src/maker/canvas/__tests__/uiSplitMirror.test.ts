import {
  uiSplitRedoPrompt,
  uiSplitSteps,
} from '../../../../packages/maker-canvas/src/browser/uiSplitStudio.js';
import {
  readCutProgress,
  uiSplitArrivals,
  uiSplitGridRank,
  type CutView,
} from '../../../../packages/maker-canvas/src/browser/uiSplitView.js';
import { createCanvasUiSplitController } from '../../../../packages/maker-canvas/src/browser/uiSplit.js';

function fixture(
  prepareMedia: (path: string) => Promise<unknown> = async () => undefined,
  blocked: () => boolean = () => false,
  paused: () => boolean = () => false
) {
  const group = {
    id: 'group',
    type: 'section',
    x: 0,
    y: 0,
    width: 360,
    height: 420,
    uiSplit: {
      name: 'inventory',
      sourcePath: 'assets/image/design.png',
      dismissed: [] as string[],
    },
  };
  const doc: any = { id: 'canvas', nodes: [group], edges: [] };
  const progress = {
    version: 1,
    name: 'inventory',
    phase: 'review',
    design: { path: group.uiSplit.sourcePath },
    artifacts: [
      { key: 'original', title: '原稿', path: group.uiSplit.sourcePath },
      { key: 'cut', title: '去文字', path: 'assets/image/ui-split/inventory/cut.png' },
    ],
  };
  const readUiSplitProgress = jest.fn(async (): Promise<unknown> => progress);
  const save = jest.fn(async () => true);
  const remember = jest.fn();
  const error = jest.fn();
  let id = 0;
  const options = {
    current: () => doc,
    blocked,
    paused,
    store: { readUiSplitProgress, prepareMedia },
    host: { startUiSplit: jest.fn(async () => ({ chatId: 'chat' })) },
    save,
    changed: jest.fn(),
    render: jest.fn(),
    remember,
    createId: () => 'node-' + ++id,
    error,
  };
  const controller = createCanvasUiSplitController(options);
  return { doc, group, progress, controller, options, save, remember, error, readUiSplitProgress };
}

function replica(client: string) {
  const f = fixture();
  let next = 0;
  f.options.createId = () => client + '-' + ++next;
  Object.assign(f.group.uiSplit, { layout: 'group', sourceId: 'original', chatId: 'chat' });
  f.doc.nodes.push({
    id: 'original',
    type: 'image',
    assetPath: f.group.uiSplit.sourcePath,
    sectionId: f.group.id,
    x: 28,
    y: 68,
    width: 300,
    height: 400,
  });
  return f;
}

test('independent replicas derive the same member and edge IDs across separate progress updates', async () => {
  const a = replica('A'),
    b = replica('B');
  a.progress.phase = 'remove_text';
  await a.controller.sync();
  expect(a.doc.nodes).toHaveLength(3);
  a.progress.phase = 'review';
  await Promise.all([a.controller.sync(), b.controller.sync()]);
  expect(a.doc.nodes).toEqual(b.doc.nodes);
  expect(a.doc.edges).toEqual(b.doc.edges);
  const [, source, split, composed] = a.doc.nodes;
  expect([split.uiSplitRole, composed.uiSplitRole]).toEqual(['split', 'composed']);
  expect(a.doc.edges.map((e: any) => [e.from, e.to])).toEqual([
    [source.id, split.id],
    [split.id, composed.id],
  ]);
  const ids = [split.id, composed.id, ...a.doc.edges.map((e: any) => e.id)];
  expect(new Set(ids).size).toBe(4);
  for (const id of ids)
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test.each(['split', 'composed'])('deleting %s survives polling, reload and tidy', async (role) => {
  const { controller, group, doc, options } = replica('delete');
  await controller.sync();
  const card = doc.nodes.find((n: any) => n.uiSplitRole === role);
  Reflect.deleteProperty(group.uiSplit, 'dismissed');
  controller.dismiss([card.id]);
  controller.dismiss([card.id]);
  doc.nodes = doc.nodes.filter((n: any) => n !== card);
  doc.edges = doc.edges.filter((e: any) => e.from !== card.id && e.to !== card.id);
  const remaining = JSON.parse(JSON.stringify(doc.edges));
  await controller.sync(undefined, true);
  const reopened = createCanvasUiSplitController(options);
  await reopened.sync(group.id);
  expect(group.uiSplit.dismissed).toEqual(['role:' + role]);
  expect(doc.nodes.filter((n: any) => n.uiSplitRole)).toHaveLength(1);
  expect(doc.nodes).not.toContainEqual(card);
  expect(doc.edges).toEqual(remaining);
});

test('a split dismissed before review does not suppress the later composed card or bypass the split', async () => {
  const { controller, progress, doc } = replica('late');
  progress.phase = 'separate';
  await controller.sync();
  const split = doc.nodes.find((n: any) => n.uiSplitRole === 'split');
  controller.dismiss([split.id]);
  doc.nodes = doc.nodes.filter((n: any) => n !== split);
  doc.edges = [];
  progress.phase = 'review';
  await controller.refresh();
  expect(doc.nodes.map((n: any) => n.uiSplitRole).filter(Boolean)).toEqual(['composed']);
  expect(doc.edges).toEqual([]);
});

test.each([0, 1])('deleted edge %i stays removed until explicit tidy', async (index) => {
  const { controller, doc, group, options } = replica('unlink');
  await controller.sync();
  const [edge] = doc.edges.splice(index, 1);
  await controller.sync(undefined, true);
  expect(doc.edges).toHaveLength(1);
  const reopened = createCanvasUiSplitController(options);
  await reopened.refresh();
  expect(doc.edges).not.toContainEqual(edge);
  await reopened.sync(group.id);
  expect(doc.edges).toHaveLength(2);
  expect(doc.edges).toContainEqual(edge);
});

test('role dismissal does not change legacy mirror keys or unrelated notes', () => {
  const { controller, group, doc } = fixture();
  doc.nodes.push(
    { id: 'mirror', sectionId: group.id, mirror: { source: 'ui-split', key: 'prelayout-0' } },
    { id: 'note', sectionId: group.id, type: 'note' }
  );
  controller.dismiss(['mirror', 'note']);
  expect(group.uiSplit.dismissed).toEqual(['prelayout-0']);
});

test('ID collisions preserve unrelated items; legacy duplicates do not gain extra edges', async () => {
  const first = replica('A');
  await first.controller.sync();
  const f = replica('B');
  const occupied = { ...f.doc.nodes[1], sectionId: undefined, id: first.doc.nodes[2].id };
  f.doc.nodes.push(occupied);
  await f.controller.sync();
  expect(f.doc.nodes[2]).toEqual(occupied);
  const split = f.doc.nodes[3],
    composed = f.doc.nodes[4];
  expect(split.id).toBe('B-1');
  const originalEdge = f.doc.edges.shift();
  const unrelated = { ...originalEdge, from: occupied.id, to: f.doc.nodes[1].id };
  f.doc.edges.push(unrelated);
  f.doc.nodes.push({ ...split, id: 'old-duplicate' }, { ...composed, id: 'another-duplicate' });
  await f.controller.refresh();
  expect(f.doc.edges).toHaveLength(2);
  await f.controller.sync(f.group.id);
  expect(f.doc.edges).toHaveLength(3);
  expect(f.doc.edges).toContainEqual(unrelated);
  expect(f.doc.edges).toContainEqual({ ...originalEdge, id: 'B-2' });
  expect(f.doc.edges.some((e: any) => [e.from, e.to].some((id) => id.includes('duplicate')))).toBe(
    false
  );
});

test('start wraps only the source; the first published stage grows the native group', async () => {
  const { doc, group, progress, controller, readUiSplitProgress } = fixture();
  const source = {
    id: 'design',
    type: 'image',
    assetPath: group.uiSplit.sourcePath,
    x: 0,
    y: 0,
    width: 300,
    height: 400,
  };
  const neighbor = {
    ...source,
    id: 'existing',
    x: 365,
    y: 10,
    assetPath: 'assets/image/other.png',
  };
  doc.nodes = [source, neighbor];
  const neighborBefore = { ...neighbor };
  await controller.start(source.id, 'inventory');
  const task = doc.nodes[2];
  expect(doc.nodes).toHaveLength(3);
  expect(doc.edges).toHaveLength(0);
  expect(task).toMatchObject({ x: -28, y: -68, width: 356, height: 496 });
  expect(source).toMatchObject({ x: 0, y: 0, sectionId: task.id });
  readUiSplitProgress.mockRejectedValueOnce(Object.assign(new Error('missing'), { status: 404 }));
  await controller.sync();
  expect(controller.view(task)).toBeUndefined();
  progress.phase = 'init';
  await controller.refresh();
  expect(doc.nodes).toHaveLength(3);
  expect(neighbor).toEqual(neighborBefore);
  progress.phase = 'remove_text';
  await controller.sync();
  const split = doc.nodes[3];
  expect(doc.edges.map((e: any) => [e.from, e.to])).toEqual([[source.id, split.id]]);
  expect(neighbor.x).toBe(task.x + task.width + 32);
  const firstPush = neighbor.x;
  progress.phase = 'review';
  await controller.sync();
  const composed = doc.nodes[4];
  expect(neighbor.x).toBe(task.x + task.width + 32);
  expect(neighbor.x).toBeGreaterThan(firstPush);
  expect(source).toMatchObject({ x: 0, y: 0 });
  expect(task).toMatchObject({
    type: 'section',
    uiSplit: { layout: 'group', chatId: 'chat', sourceId: source.id },
  });
  expect([source, split, composed].map((n) => n.sectionId)).toEqual([task.id, task.id, task.id]);
  expect([split, composed].map((n) => [n.type, n.uiSplitRole, n.uiSplit])).toEqual([
    ['note', 'split', undefined],
    ['note', 'composed', undefined],
  ]);
  expect(task.y).toBe(-68);
  expect(split.x).toBe(source.x + source.width + 32);
  expect(composed.x).toBe(split.x + split.width + 32);
  expect(doc.edges.map((e: any) => [e.from, e.to])).toEqual([
    [source.id, split.id],
    [split.id, composed.id],
  ]);
  split.x = 999;
  controller.fitGroups();
  expect(task.x + task.width).toBe(split.x + split.width + 28);
  await controller.sync();
  expect(split.x).toBe(999);
  expect(readUiSplitProgress).toHaveBeenCalledTimes(5);
  expect(controller.view(task)?.progress.phase).toBe('review');
  await controller.sync(task.id);
  expect(split.x).toBe(source.x + source.width + 32);
  await controller.start(source.id, 'second');
  const next = doc.nodes.find((n: any) => n.uiSplit?.name === 'second');
  expect(doc.nodes.filter((n: any) => n.sectionId === next.id)).toHaveLength(1);
  expect(next.x).toBeGreaterThan(task.x + task.width);
  expect(next.uiSplit.sourceId).not.toBe(source.id);
  expect(doc.nodes.filter((n: any) => n.sectionId === task.id)).toHaveLength(3);
});

test.each(['same task', 'other canvas', 'removed', 'other source', 'already linked'])(
  'binds the chat only to the original live task after the host refreshes (%s)',
  async (scenario) => {
    const { doc, controller, options } = fixture();
    let active = doc;
    doc.nodes = [
      {
        id: 'source',
        type: 'image',
        assetPath: 'assets/image/design.png',
        x: 0,
        y: 0,
        width: 100,
        height: 100,
      },
    ];
    options.current = () => active;
    options.save.mockImplementationOnce(async () => {
      active = JSON.parse(JSON.stringify(active));
      return true;
    });
    options.host.startUiSplit.mockImplementationOnce(async () => {
      active = JSON.parse(JSON.stringify(active));
      if (scenario === 'other canvas') active.id = 'elsewhere';
      if (scenario === 'removed') active.nodes.splice(1);
      if (scenario === 'other source') active.nodes[1].uiSplit.sourceId = 'other';
      if (scenario === 'already linked') active.nodes[1].uiSplit.chatId = 'existing';
      return { chatId: 'created' };
    });
    await controller.start('source', 'inventory');
    expect(options.host.startUiSplit).toHaveBeenCalledTimes(1);
    expect(active.nodes[1]?.uiSplit?.chatId).toBe(
      scenario === 'same task' ? 'created' : scenario === 'already linked' ? 'existing' : undefined
    );
    expect(options.save).toHaveBeenCalledTimes(scenario === 'same task' ? 2 : 1);
  }
);

test.each([
  ['separate', '分离与切图'],
  ['review', '待对话确认'],
  ['done', '已完成'],
])('projects %s without saving unchanged progress', async (phase, label) => {
  const { controller, save, group, progress } = fixture();
  progress.phase = phase;
  await controller.sync();
  await controller.sync();
  expect(group.uiSplit).toHaveProperty('phase', label);
  expect(save).toHaveBeenCalledTimes(1);
});

test('UI slicing rejects cross-run paths and mismatched original designs', async () => {
  const { controller, progress, doc } = fixture();
  progress.artifacts[0].path = 'assets/image/ui-split/other/cut.png';
  await expect(controller.sync()).rejects.toThrow('路径无效');
  expect(doc.nodes).toHaveLength(1);
  progress.design.path = 'assets/image/other.png';
  await expect(controller.sync()).rejects.toThrow('原稿不匹配');
});

test('tidy removes pristine legacy mirrors and preserves edited mirrors and user edge endpoints', async () => {
  const { doc, group, progress, controller } = fixture();
  function sheet(i: number) {
    const key = 'prelayout-' + i,
      path = 'assets/image/ui-split/inventory/' + key + '.png';
    progress.artifacts.push({ key, path, title: key });
    return {
      id: key,
      type: 'image',
      assetPath: path,
      width: 224,
      height: 264,
      title: '预排参考图 · 批次 ' + (i + 1),
      x: 820,
      y: 68 + 328 * i,
      sectionId: group.id,
      mirror: {
        source: 'ui-split',
        name: 'inventory',
        key,
        placed: { x: 820, y: 68 + 328 * i },
        linked: true,
      },
    };
  }
  const sheets = Array.from({ length: 7 }, (_, i) => sheet(i));
  sheets[1].width++;
  sheets[2].title = '我的批注';
  sheets[3].x++;
  const separated = {
    ...sheets[0],
    id: 'separated-0',
    x: 1108,
    title: '分离图 · 批次 1',
    assetPath: 'assets/image/ui-split/inventory/result.png',
    mirror: { ...sheets[0].mirror, key: 'separated-0', placed: { x: 1108, y: 68 } },
  };
  Object.assign(progress, { batches: [{ slots: [], result: { path: separated.assetPath } }] });
  doc.nodes.push(
    ...sheets,
    separated,
    { id: 'ordinary', type: 'image', sectionId: group.id },
    { id: 'outside', type: 'note' }
  );
  const edge = (from: string, to: string) => ({ from, to, kind: 'image-variant' });
  const userEdges = [
    edge(sheets[4].id, 'ordinary'),
    edge('outside', sheets[5].id),
    edge(sheets[6].id, sheets[1].id),
  ];
  doc.edges.push(edge(sheets[0].id, separated.id), ...userEdges);
  group.uiSplit.dismissed.push('removed');
  await controller.sync();
  expect(doc.nodes).toHaveLength(11);
  await controller.sync(group.id);
  expect(doc.nodes.map((n: any) => n.id)).toEqual([
    'group',
    ...sheets.slice(1).map((n) => n.id),
    'ordinary',
    'outside',
  ]);
  expect(doc.edges).toEqual(userEdges);
  expect(group.uiSplit.dismissed).toEqual(['removed']);
});

test.each([
  [397, 798, true],
  [398, 798, true],
  [399, 798, true],
  [398, 799, true],
  [397, 799, true],
  [397, 800, true],
  [400, 800, false],
])(
  'each stage checks its actual node and edge cost (%i nodes, %i edges)',
  async (nodes, edges, allowed) => {
    const { doc, controller, options } = fixture();
    const source = {
      id: 'source',
      type: 'image',
      assetPath: 'assets/image/design.png',
      x: 0,
      y: 0,
      width: 200,
      height: 200,
    };
    doc.nodes = [
      source,
      ...Array.from({ length: Number(nodes) - 1 }, (_, i) => ({ id: 'other' + i, type: 'note' })),
    ];
    doc.edges = Array.from({ length: Number(edges) }, (_, i) => ({
      id: 'e' + i,
      kind: 'image-variant',
      from: 'a',
      to: 'b',
    }));
    if (allowed) {
      await controller.start('source', 'inventory');
      await controller.sync();
      const canSplit = Number(nodes) <= 398 && Number(edges) <= 799;
      const canExtend = Number(nodes) <= 397 && Number(edges) <= 798;
      expect(doc.edges).toHaveLength(Number(edges) + Number(canSplit) + Number(canExtend));
      expect(doc.nodes).toHaveLength(Number(nodes) + 1 + Number(canSplit) + Number(canExtend));
      expect(doc.nodes.some((n: any) => n.uiSplitRole === 'composed')).toBe(canExtend);
    } else {
      await expect(controller.start('source', 'inventory')).rejects.toThrow('容量');
      expect(doc.edges).toHaveLength(Number(edges));
      expect(doc.nodes).toHaveLength(Number(nodes));
      expect(options.host.startUiSplit).not.toHaveBeenCalled();
    }
  }
);

test('a replacement binding retains its last readable preview until ready, independently per state', async () => {
  const path = (name: string) => 'assets/image/ui-split/inventory/' + name + '.png';
  let missing = true;
  const { controller, progress, group } = fixture(async (p) => {
    if (p === path('new') && missing) throw Object.assign(new Error('missing'), { status: 404 });
  });
  const normal = { elementId: 'E001', state: 'normal', width: 80, height: 80, path: path('old') };
  const pressed = { ...normal, state: 'pressed', path: path('pressed') };
  Object.assign(progress, { revision: 1, bindings: [normal, pressed] });
  await controller.sync();
  const replacement = { ...normal, path: path('new'), width: 100 };
  Object.assign(progress, { revision: 2, bindings: [replacement, pressed] });
  await controller.sync();
  const view = controller.view(group)!;
  expect(view.progress.bindings[0]).toEqual(replacement);
  expect(view.previews.get('E001-normal')).toEqual(normal);
  expect(view.ready.has(normal.path)).toBe(true);
  expect(view.previews.get('E001-pressed')).toEqual(pressed);
  missing = false;
  await controller.refresh();
  expect(controller.view(group)?.previews.get('E001-normal')).toEqual(replacement);
  expect(controller.view(group)?.ready.has(normal.path)).toBe(false);
  Object.assign(progress, { revision: 3, bindings: [pressed] });
  await controller.sync();
  expect(controller.view(group)?.previews.has('E001-normal')).toBe(false);
});

test('copy creates an editable native image from a ready binding', async () => {
  const { doc, group, progress, controller } = fixture();
  const binding = {
    elementId: 'E001',
    path: progress.artifacts[1].path,
    state: 'normal',
    width: 80,
    height: 80,
  };
  Object.assign(progress, { bindings: [binding] });
  await controller.sync();
  await controller.copy(group, controller.view(group)!.progress.bindings[0]);
  expect(doc.nodes[1]).toMatchObject({ type: 'image', assetPath: binding.path });
  expect(doc.nodes[1]).not.toHaveProperty('mirror');
});

test.each(['../outside.png', 'bad.svg', 'part%2fother.png'])(
  'rejects invalid binding paths %s',
  async (suffix) => {
    const { progress, controller } = fixture();
    Object.assign(progress, {
      bindings: [
        {
          elementId: 'E001',
          state: 'normal',
          width: 100,
          height: 100,
          path: 'assets/image/ui-split/inventory/' + suffix,
        },
      ],
    });
    await expect(controller.sync()).rejects.toThrow('路径无效');
  }
);

test('a stalled file cannot hold other results or a queued tidy; late completion cannot add a card', async () => {
  jest.useFakeTimers();
  try {
    let late!: () => void;
    const stall = new Promise<void>((resolve) => {
      late = resolve;
    });
    const { controller, doc } = fixture((path) =>
      path.endsWith('/cut.png') ? stall : Promise.resolve()
    );
    const sync = controller.sync();
    const tidy = controller.sync('group');
    await jest.advanceTimersByTimeAsync(24001);
    await Promise.all([sync, tidy]);
    expect(controller.view(doc.nodes[0])?.ready.size).toBe(1);
    expect(controller.needsSync()).toBe(true);
    late();
    await Promise.resolve();
    expect(doc.nodes).toHaveLength(1);
    await controller.sync();
    expect(controller.view(doc.nodes[0])?.ready.size).toBe(2);
  } finally {
    jest.useRealTimers();
  }
});

test('a missing replacement keeps the existing card and retries without moving it', async () => {
  jest.useFakeTimers();
  try {
    let available = false;
    const { controller, doc, progress } = fixture(async (path) => {
      if (path.endsWith('replacement.png') && !available)
        throw Object.assign(new Error('not found'), { status: 404 });
    });
    await controller.sync();
    const replacement = 'assets/image/ui-split/inventory/replacement.png';
    progress.artifacts[1].path = replacement;
    await controller.sync();
    expect(controller.view(doc.nodes[0])?.ready.has(replacement)).toBe(false);
    expect(controller.needsSync()).toBe(true);
    available = true;
    jest.setSystemTime(Date.now() + 10000);
    await controller.sync();
    expect(controller.view(doc.nodes[0])?.ready.has(replacement)).toBe(true);
    expect(controller.needsSync()).toBe(false);
  } finally {
    jest.useRealTimers();
  }
});

test.each(['delete', 'drag'])(
  'a late sync cannot apply while the user performs %s',
  async (action) => {
    let dragging = false;
    let resolve!: () => void;
    const pending = new Promise<void>((done) => {
      resolve = done;
    });
    const { controller, doc } = fixture(
      () => pending,
      () => dragging
    );
    const sync = controller.sync();
    await Promise.resolve();
    if (action === 'delete') doc.nodes.splice(0, 1);
    else dragging = true;
    resolve();
    await sync;
    expect(doc.nodes).toHaveLength(action === 'delete' ? 0 : 1);
    if (action === 'drag') {
      expect(controller.needsSync()).toBe(true);
      dragging = false;
      await controller.sync();
      expect(controller.view(doc.nodes[0])?.ready.size).toBe(2);
    }
  }
);

test('UI slicing still mirrors results when the host has no prepareMedia', async () => {
  const group = {
    id: 'group',
    type: 'section',
    x: 0,
    y: 0,
    width: 360,
    height: 420,
    uiSplit: {
      name: 'inventory',
      sourcePath: 'assets/image/design.png',
      dismissed: [] as string[],
    },
  };
  const doc: any = { id: 'canvas', nodes: [group], edges: [] };
  const controller = createCanvasUiSplitController({
    current: () => doc,
    store: {
      readUiSplitProgress: async () => ({
        version: 1,
        name: 'inventory',
        phase: 'review',
        design: { path: group.uiSplit.sourcePath },
        artifacts: [
          { key: 'original', title: '原稿', path: group.uiSplit.sourcePath },
          { key: 'cut', title: '去文字', path: 'assets/image/ui-split/inventory/cut.png' },
        ],
      }),
    },
    host: {},
    save: jest.fn(async () => true),
    changed: jest.fn(),
    render: jest.fn(),
    remember: jest.fn(),
    createId: () => 'node-cut',
    error: jest.fn(),
  });
  await controller.sync();
  expect(controller.view(group)?.ready.size).toBe(2);
  expect(doc.nodes).toHaveLength(1);
});

test('sync reads all assets even on a full canvas', async () => {
  const { doc, controller, group } = fixture();
  while (doc.nodes.length < 400) doc.nodes.push({ id: 'other-' + doc.nodes.length, type: 'note' });
  await controller.sync();
  expect(controller.view(group)?.ready.size).toBe(2);
  expect(doc.nodes).toHaveLength(400);
});

test.each([404, 503, undefined])(
  'UI progress backs off after %s and resumes only when visible',
  async (status) => {
    jest.useFakeTimers();
    try {
      let hidden = false;
      const { group, controller, readUiSplitProgress } = fixture(
        undefined,
        undefined,
        () => hidden
      );
      Object.assign(group.uiSplit, { chatId: 'chat' });
      readUiSplitProgress.mockRejectedValue(Object.assign(new Error('read failed'), { status }));
      await controller.sync(undefined, true);
      for (const delay of [10000, 20000, 40000, 60000, 60000]) {
        const calls = readUiSplitProgress.mock.calls.length;
        jest.setSystemTime(Date.now() + delay - 1);
        await controller.sync();
        expect(readUiSplitProgress).toHaveBeenCalledTimes(calls);
        hidden = true;
        jest.setSystemTime(Date.now() + 1);
        await controller.sync(undefined, true);
        expect(readUiSplitProgress).toHaveBeenCalledTimes(calls);
        hidden = false;
        await controller.sync(undefined, true);
        expect(readUiSplitProgress).toHaveBeenCalledTimes(calls + 1);
      }
    } finally {
      jest.useRealTimers();
    }
  }
);

test.each([undefined, '已完成'])(
  'UI progress stops on a 404 for a missing or finished task (%s)',
  async (phase) => {
    const { group, controller, readUiSplitProgress } = fixture();
    Object.assign(group.uiSplit, { phase, chatId: phase ? 'chat' : undefined });
    readUiSplitProgress.mockRejectedValue(Object.assign(new Error('not found'), { status: 404 }));
    await controller.sync(undefined, true);
    expect(controller.needsPoll()).toBe(false);
    await controller.sync(undefined, true);
    expect(readUiSplitProgress).toHaveBeenCalledTimes(1);
  }
);

test('a timed-out UI manifest read stays single-flight until the underlying request settles', async () => {
  jest.useFakeTimers();
  try {
    const { group, controller, readUiSplitProgress, progress } = fixture();
    Object.assign(group.uiSplit, { chatId: 'chat' });
    let resolve!: (value: unknown) => void;
    readUiSplitProgress.mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      })
    );
    const first = controller.sync();
    expect(controller.sync()).toBe(first);
    await jest.advanceTimersByTimeAsync(20000);
    await first;
    const retry = controller.sync();
    await jest.advanceTimersByTimeAsync(20000);
    await retry;
    expect(readUiSplitProgress).toHaveBeenCalledTimes(1);
    resolve(progress);
    await jest.advanceTimersByTimeAsync(0);
    await controller.sync();
    expect(readUiSplitProgress).toHaveBeenCalledTimes(2);
  } finally {
    jest.useRealTimers();
  }
});

test('host UI sync recovers a finished manifest and its late asset after polling stops', async () => {
  const notFound = Object.assign(new Error('not found'), { status: 404 });
  const prepareMedia = jest.fn(async (_path: string): Promise<void> => undefined);
  const { group, progress, doc, controller, readUiSplitProgress } = fixture(prepareMedia);
  Object.assign(group.uiSplit, { phase: '已完成' });
  progress.phase = 'done';
  readUiSplitProgress.mockRejectedValueOnce(notFound);
  await controller.sync(undefined, true);
  expect(controller.needsPoll()).toBe(false);

  prepareMedia.mockImplementation(async (path) => {
    if (path.endsWith('/cut.png')) throw notFound;
  });
  await controller.refresh();
  expect(readUiSplitProgress).toHaveBeenCalledTimes(2);
  expect(controller.needsPoll()).toBe(false);
  expect(controller.view(doc.nodes[0])?.ready.has(progress.artifacts[1].path)).toBe(false);

  prepareMedia.mockResolvedValue(undefined);
  await controller.refresh();
  expect(controller.view(doc.nodes[0])?.ready.has(progress.artifacts[1].path)).toBe(true);
  expect(controller.needsPoll()).toBe(false);
});

test('host refresh during a force sync rereads the latest manifest after it settles', async () => {
  let release!: () => void;
  const firstMedia = new Promise<void>((resolve) => {
    release = resolve;
  });
  const prepareMedia = jest
    .fn<Promise<void>, [string]>()
    .mockReturnValueOnce(firstMedia)
    .mockResolvedValue(undefined);
  const { controller, doc, progress, readUiSplitProgress } = fixture(prepareMedia);
  progress.phase = 'done';
  const initial = controller.refresh();
  while (prepareMedia.mock.calls.length === 0) await Promise.resolve();

  readUiSplitProgress.mockResolvedValueOnce({
    ...progress,
    revision: 2,
    artifacts: [
      ...progress.artifacts,
      { key: 'late', path: 'assets/image/ui-split/inventory/late.png' },
    ],
  });
  const queued = controller.refresh();
  expect(controller.refresh()).toBe(queued);
  expect(readUiSplitProgress).toHaveBeenCalledTimes(1);
  release();
  await Promise.all([initial, queued]);
  expect(readUiSplitProgress).toHaveBeenCalledTimes(2);
  expect(controller.view(doc.nodes[0])?.ready.has('assets/image/ui-split/inventory/late.png')).toBe(
    true
  );
  expect(controller.needsPoll()).toBe(false);
});

test('large grids show the newest available batch before active and queued slots', () => {
  const ranks = [
    uiSplitGridRank(true, 5, 6, 9),
    uiSplitGridRank(true, 0, 6, 9),
    uiSplitGridRank(true, -1, 6, 9),
    uiSplitGridRank(false, 6, 6, 9),
    uiSplitGridRank(false, 8, 6, 9),
  ];
  expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
});

test('a replacement group continues revealing only newly readable paths on each card', () => {
  const task = { name: 'inventory', sourcePath: 'assets/image/design.png' };
  const view: CutView = {
    progress: {
      phase: 'separate',
      design: { path: task.sourcePath },
      artifacts: [],
      batches: [],
      bindings: [],
    },
    ready: new Set(),
    previews: new Map(),
  };
  const binding = { elementId: 'E001', state: 'normal', path: 'first.png', width: 4, height: 4 };
  const cache = new Map<string, Set<string>>();
  view.previews.set('E001-normal', binding);
  for (const role of ['split', 'composed'])
    expect([...uiSplitArrivals(cache, task, role, view)]).toEqual(['first.png']);
  view.previews.set('E002-normal', { ...binding, elementId: 'E002', path: 'second.png' });
  for (const role of ['split', 'composed']) {
    expect([...uiSplitArrivals(cache, { ...task }, role, view)]).toEqual(['second.png']);
    expect(uiSplitArrivals(cache, { ...task }, role, view).size).toBe(0);
  }
});

test.each([
  [2720, 1530, 520, 420, 520, 420],
  [1752, 2336, 420, 520, 380, 520],
])(
  'uses original image proportions for %i x %i delivery cards',
  async (width, height, sw, sh, cw, ch) => {
    const { doc, group, controller } = fixture();
    const source = {
      id: 'source',
      type: 'image',
      assetPath: group.uiSplit.sourcePath,
      imageInfo: { width, height },
      x: 20,
      y: 42,
      width: 300,
      height: 360,
    };
    doc.nodes = [source];
    await controller.start(source.id, 'inventory');
    await controller.sync();
    expect(doc.nodes[2]).toMatchObject({ uiSplitRole: 'split', width: sw, height: sh });
    expect(doc.nodes[3]).toMatchObject({ uiSplitRole: 'composed', width: cw, height: ch });
    expect(source).toMatchObject({ width: 300, height: 360 });
  }
);

test.each(['review', 'done'])(
  'appends inline at %s and pushes a neighboring group with its children, preserving the result across redo',
  async (phase) => {
    const { doc, group, controller, progress } = fixture();
    const source = {
      id: 'source',
      type: 'image',
      assetPath: group.uiSplit.sourcePath,
      x: 10,
      y: 10,
      width: 240,
      height: 320,
    };
    doc.nodes = [source];
    await controller.start(source.id, 'inventory');
    const task = doc.nodes[1];
    const neighbor = {
      id: 'neighbor',
      type: 'section',
      x: task.x + task.width + 32,
      y: source.y,
      width: 220,
      height: 150,
    };
    const child = {
      id: 'child',
      type: 'note',
      sectionId: neighbor.id,
      x: neighbor.x + 28,
      y: neighbor.y + 68,
      width: 120,
      height: 50,
    };
    doc.nodes.push(neighbor, child);
    for (const phase of ['remove_text', 'recognize_elements', 'recognize_text', 'separate']) {
      progress.phase = phase;
      await controller.sync();
      expect(doc.nodes.filter((n: any) => n.sectionId === task.id)).toHaveLength(2);
    }
    progress.phase = phase;
    await controller.sync();
    const composed = doc.nodes.find((n: any) => n.uiSplitRole === 'composed');
    const split = doc.nodes.find((n: any) => n.uiSplitRole === 'split');
    expect(composed).toMatchObject({
      x: split.x + split.width + 32,
      y: split.y,
      height: split.height,
    });
    expect(task.x + task.width).toBeLessThanOrEqual(neighbor.x);
    expect(child.x).toBe(neighbor.x + 28);
    expect(child.y).toBe(neighbor.y + 68);
    expect(doc.edges).toHaveLength(2);
    for (const next of ['separate', 'review', 'done']) {
      progress.phase = next;
      await controller.sync();
      expect(doc.nodes.filter((n: any) => n.uiSplitRole === 'composed')).toEqual([composed]);
      expect(doc.nodes.find((n: any) => n.id === composed.id)).toBe(composed);
      expect(doc.edges).toHaveLength(2);
    }
  }
);

describe('studio progress steps', () => {
  test.each([
    [undefined, undefined, 'pending pending pending pending pending'],
    ['init', undefined, 'pending pending pending pending pending'],
    ['remove_text', undefined, 'running pending pending pending pending'],
    ['recognize_elements', undefined, 'done running pending pending pending'],
    ['recognize_text', undefined, 'done done running pending pending'],
    ['separate', undefined, 'done done done running pending'],
    ['review', undefined, 'done done done done review'],
    ['done', undefined, 'done done done done done'],
    ['separate', 'failed', 'done done done error pending'],
    ['review', 'failed', 'done done done done error'],
    ['done', 'failed', 'done done done done error'],
    [undefined, 'failed', 'error pending pending pending pending'],
    ['unknown', 'failed', 'error pending pending pending pending'],
  ])('projects %s / %s to %s', (phase, error, expected) => {
    const steps = uiSplitSteps(phase, error);
    expect(steps.map((s) => s.state).join(' ')).toBe(expected);
    expect(steps.filter((s) => s.link === 'leading')).toEqual(
      steps.slice(1).filter((s) => s.state === 'running')
    );
    expect(steps.filter((s) => s.link)).toHaveLength(4);
  });
});

test('redo quotes the inspection verbatim after the zero-based command', () => {
  const inspection = '第 0 批大白按钮切断、页签切图串格，另有部分图标粘底';
  expect(uiSplitRedoPrompt({ index: 0, inspection: '  ' + inspection + '\n' })).toBe(
    '请重新生成第 0 批（--redo-batch 0），已确认重新生成。\n反馈问题：' + inspection
  );
  expect(uiSplitRedoPrompt({ index: 3, inspection: '切片待复核，请检查本批结果。' })).toBe(
    '请重新生成第 3 批（--redo-batch 3），已确认重新生成。\n反馈问题：切片待复核，请检查本批结果。'
  );
});

test.each([undefined, '', ' \n '])('redo omits an empty inspection (%p)', (inspection) => {
  expect(uiSplitRedoPrompt({ index: 8, inspection })).toBe(
    '请重新生成第 8 批（--redo-batch 8），已确认重新生成。'
  );
});

test('batch inspection keeps diagnostics on the matching batch and state', () => {
  const source = 'assets/image/design.png';
  const slot = { elementId: 'E001', state: 'normal' };
  const raw = {
    version: 1,
    name: 'inventory',
    phase: 'separate',
    design: { path: source },
    artifacts: [],
    batch: 1,
    error: 'Empty slot',
    pending: { rejected_result: true },
    batches: [
      { slots: [slot], review_issue: ['低对比度', '低对比度'], inspection: '图标粘底' },
      { slots: [slot] },
      { slots: [slot] },
      { slots: [{ ...slot, state: 'pressed' }] },
    ],
    bindings: [
      {
        ...slot,
        state: 'pressed',
        review: 'rejected',
        width: 10,
        height: 10,
        path: 'assets/image/ui-split/inventory/pressed.png',
      },
    ],
  };
  const read = (r: typeof raw) =>
    readCutProgress(r, 'inventory', source).batches.map((b) => b.inspection);
  expect(read(raw)).toEqual([
    '低对比度、图标粘底',
    'Empty slot',
    undefined,
    '切片待复核，请检查本批结果。',
  ]);
  expect(read({ ...raw, error: '第 3 批识别失败' })[3]).toBe('第 3 批识别失败');
  const batches = readCutProgress(
    {
      ...raw,
      error: '第 0 批识别失败',
      pending: undefined,
      batches: [{ index: 8, slots: [slot] }, { index: 0, slots: [slot] }, { slots: [slot] }],
    },
    'inventory',
    source
  ).batches;
  expect(batches.map((b) => b.index)).toEqual([8, 0, 2]);
  expect(batches.map((b) => b.inspection)).toEqual([undefined, '第 0 批识别失败', undefined]);
});

test.each(['button', 'tab'])(
  'editor requires approval even when every %s state is readable',
  async (type) => {
    const { controller, group, progress, options } = replica('editor');
    const open = jest.fn();
    Object.assign(options.host, { openUiSplitEditor: open });
    const design = { ...progress.design, width: 720, height: 1080, sha256: 'a'.repeat(64) };
    const element = { id: 'E001', type, name: '确认', parent: null, bbox: [20, 50, 120, 40] };
    const bbox = {
      version: 1,
      coordinateSpace: 'design-pixels',
      bboxFormat: 'xywh',
      design,
      cutSource: { ...design, path: 'assets/image/ui-split/inventory/cut.png' },
      elements: [
        element,
        { ...element, id: 'E002', name: '副本', bbox: [20, 110, 120, 40], duplicateOf: 'E001' },
      ],
      texts: [],
    };
    const bindings = ['normal', 'pressed'].map((state) => ({
      elementId: element.id,
      state,
      path: 'assets/image/ui-split/inventory/' + state + '.png',
      width: 120,
      height: 40,
    }));
    Object.assign(progress, { bbox, bindings: bindings.slice(0, 1), phase: 'separate' });
    await controller.sync();
    expect(controller.actions(group)?.editor).toBeUndefined();
    await controller.openEditor(group.id);
    expect(open).not.toHaveBeenCalled();
    Object.assign(progress, { bindings });
    for (const phase of ['review', 'separate', 'review']) {
      progress.phase = phase;
      await controller.refresh();
      expect(controller.actions(group)?.editor).toBeUndefined();
      await controller.openEditor(group.id);
      expect(open).not.toHaveBeenCalled();
    }
    progress.phase = 'done';
    await controller.refresh();
    expect(controller.actions(group)?.editor).toEqual({ disabled: false });
    await controller.openEditor(group.id);
    expect(open).toHaveBeenCalledWith(progress.name, progress.design.path);
    const replacement = 'assets/image/ui-split/inventory/pressed-new.png';
    options.store.prepareMedia = async (path) => {
      if (path === replacement) throw new Error('unavailable');
    };
    Object.assign(progress, {
      phase: 'separate',
      bindings: [bindings[0], { ...bindings[1], path: replacement }],
    });
    await controller.refresh();
    expect(controller.view(group)?.previews.get('E001-pressed')?.path).toBe(bindings[1].path);
    expect(controller.actions(group)?.editor).toBeUndefined();
    await controller.openEditor(group.id);
    expect(open).toHaveBeenCalledTimes(1);
  }
);

test.each(['E002', 'E001'])(
  'missing and cyclic parents are rejected before preview (%s)',
  (parent) => {
    const { progress } = fixture();
    const design = { ...progress.design, width: 720, height: 1080, sha256: 'a'.repeat(64) };
    const bbox = {
      version: 1,
      coordinateSpace: 'design-pixels',
      bboxFormat: 'xywh',
      design,
      cutSource: design,
      elements: [{ id: 'E001', name: 'icon', type: 'icon', bbox: [0, 0, 100, 100], parent }],
      texts: [],
    };
    expect(() => readCutProgress({ ...progress, bbox }, progress.name, design.path)).toThrow(
      '父级缺失或存在循环'
    );
    expect(() =>
      readCutProgress({ ...progress, bbox }, progress.name, 'assets/image/sub/design.png')
    ).toThrow('原稿不匹配');
  }
);
