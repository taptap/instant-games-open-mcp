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
  const controller = createCanvasUiSplitController({
    current: () => doc,
    blocked,
    paused,
    store: { readUiSplitProgress, prepareMedia },
    host: {},
    save,
    changed: jest.fn(),
    render: jest.fn(),
    remember,
    createId: () => 'node-' + ++id,
    error,
  });
  return { doc, group, progress, controller, save, remember, error, readUiSplitProgress };
}

test('UI slicing sync keeps moved and dismissed results and does not write unchanged progress', async () => {
  const { doc, controller, save } = fixture();
  await controller.sync();
  expect(doc.nodes).toHaveLength(3);
  doc.nodes[1].x = 900;
  await controller.sync();
  expect(doc.nodes[1].x).toBe(900);
  const writes = save.mock.calls.length;
  await controller.sync();
  expect(save).toHaveBeenCalledTimes(writes);
  controller.dismiss([doc.nodes[1].id]);
  doc.nodes.splice(1, 1);
  await controller.sync();
  expect(doc.nodes).toHaveLength(2);
});

test('UI slicing rejects cross-run paths and mismatched original designs', async () => {
  const { controller, progress, doc } = fixture();
  progress.artifacts[0].path = 'assets/image/ui-split/other/cut.png';
  await expect(controller.sync()).rejects.toThrow('路径无效');
  expect(doc.nodes).toHaveLength(1);
  progress.design.path = 'assets/image/other.png';
  await expect(controller.sync()).rejects.toThrow('原稿不匹配');
});

test('UI slicing adopts the source once and centers it with the text-free card across batches', async () => {
  const { doc, group, progress, controller, save } = fixture();
  const source = {
    id: 'design',
    type: 'image',
    assetPath: group.uiSplit.sourcePath,
    x: -400,
    y: -100,
    width: 320,
    height: 320,
  };
  doc.nodes.push(source);
  for (let index = 0; index < 4; index++) {
    progress.artifacts.push({
      key: 'prelayout-' + index,
      title: 'reference',
      path: 'assets/image/ui-split/inventory/prelayout-' + index + '.png',
    });
  }

  await controller.sync();
  const cut = doc.nodes.find((node: any) => node.mirror?.key === 'cut');
  const refs = doc.nodes.filter((node: any) => node.mirror?.key.startsWith('prelayout-'));
  const center = (card: { y: number; height: number }) => card.y + card.height / 2;
  expect(doc.nodes.filter((node: any) => node.assetPath === source.assetPath)).toEqual([source]);
  expect(source).toMatchObject({ sectionId: group.id });
  expect(center(source)).toBe(center(cut));
  expect(center(cut)).toBe((center(refs[0]) + center(refs[3])) / 2);
  expect(doc.edges).toContainEqual(expect.objectContaining({ from: source.id, to: cut.id }));
  await controller.sync();
  expect(save).toHaveBeenCalledTimes(1);
});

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
    expect(doc.nodes.map((node: any) => node.mirror?.key)).toEqual([undefined, 'original']);
    expect(controller.needsSync()).toBe(true);
    late();
    await Promise.resolve();
    expect(doc.nodes).toHaveLength(2);
    await controller.sync();
    expect(doc.nodes).toHaveLength(3);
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
    const card = doc.nodes.find((node: any) => node.mirror?.key === 'cut');
    const oldPath = card.assetPath;
    card.x = 900;
    progress.artifacts[1].path = 'assets/image/ui-split/inventory/replacement.png';
    await controller.sync();
    expect(card.assetPath).toBe(oldPath);
    expect(controller.needsSync()).toBe(true);
    available = true;
    jest.setSystemTime(Date.now() + 10000);
    await controller.sync();
    expect(card).toMatchObject({ x: 900, assetPath: progress.artifacts[1].path });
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
      expect(doc.nodes).toHaveLength(3);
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
  expect(doc.nodes.map((node: any) => node.mirror?.key)).toEqual([undefined, 'original', 'cut']);
});

test('UI slicing leaves a full canvas unchanged until a card slot is available', async () => {
  const { doc, group, controller, save, remember, error } = fixture();
  const original = { id: 'source', type: 'image', assetPath: group.uiSplit.sourcePath };
  doc.nodes.push(original);
  for (let i = doc.nodes.length; i < 400; i++)
    doc.nodes.push({ type: 'image', id: 'existing-' + i });
  const before = JSON.stringify(doc);

  await controller.sync();
  expect(error).toHaveBeenCalledWith(expect.stringContaining('400'));
  expect(JSON.stringify(doc)).toBe(before);
  await expect(controller.sync('group')).rejects.toThrow('400');
  expect(remember).not.toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();

  doc.nodes.pop();
  await controller.sync();
  expect(doc.nodes).toHaveLength(400);
  expect(original).toHaveProperty('sectionId', group.id);
  expect(save).toHaveBeenCalledTimes(1);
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
  expect(doc.nodes.some((node: any) => node.mirror?.key === 'cut')).toBe(false);

  prepareMedia.mockResolvedValue(undefined);
  await controller.refresh();
  expect(doc.nodes.some((node: any) => node.mirror?.key === 'cut')).toBe(true);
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
  expect(doc.nodes.some((node: any) => node.mirror?.key === 'late')).toBe(true);
  expect(controller.needsPoll()).toBe(false);
});
