import { createCanvasModelUi } from '../model3dUi.js';
import { canvasPresets } from '../presets.js';
import { canvasNodeVersion } from '../dependencies.js';
import { emptyDocument } from '../model.js';
import type { CanvasDocumentStore } from '../store.js';
import { appendCanvasModelNode, type CanvasModelAttempt } from '../model3d.js';

const windowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');
beforeEach(() => {
  Object.defineProperty(globalThis, 'window', { configurable: true, value: new EventTarget() });
});
afterEach(() => {
  if (windowDescriptor) Object.defineProperty(globalThis, 'window', windowDescriptor);
  else Reflect.deleteProperty(globalThis, 'window');
});

function fixture(createModel = false) {
  let current = emptyDocument();
  const template = canvasPresets().find((item) => item.name.includes('角色模型'))!;
  current.nodes = structuredClone(template.nodes);
  current.edges = structuredClone(template.edges);
  const character = current.nodes[0];
  character.assetPath = 'assets/image/example.jpg';
  const views = current.nodes[1];
  const model = current.nodes[2];
  const review: CanvasModelAttempt = {
    id: 'attempt',
    canvasId: current.id,
    nodeId: views.id,
    sourceId: character.id,
    sourceVersion: canvasNodeVersion(character)!,
    quality: 'balanced',
    status: 'review',
    phase: 'views',
    assetId: 'asset',
    stepId: 'multiview_review',
    reviewId: 'token',
    previews: [{ view: 'front', path: 'assets/image/review.jpg' }],
    createdAt: '',
    updatedAt: '',
  };
  const store = {
    listModels: jest.fn(async () => [review]),
    modelAction: jest.fn(async () => review),
    mediaUrl: (path: string) => path,
  };
  const options = {
    current: () => current,
    store: store as unknown as CanvasDocumentStore,
    save: jest.fn(async () => true),
    render: jest.fn(),
    error: jest.fn(),
    blocked: () => false,
    sourceBlocked: () => false,
    remember: jest.fn(),
    changed: jest.fn(),
    createModel: createModel
      ? (id: string) => appendCanvasModelNode(current, 'model', id).id
      : undefined,
  };
  if (createModel) {
    current.nodes = current.nodes.filter((node) => node.id !== model.id);
    current.edges = current.edges.filter((edge) => edge.to !== model.id);
  }
  const ui = createCanvasModelUi(options);
  return {
    ui,
    options,
    store,
    review,
    views,
    model,
    replaceDocument: () => (current = structuredClone(current)),
  };
}

test('starts multiview generation after realtime copies during media refresh and save', async () => {
  const { ui, options, store, views, replaceDocument } = fixture();
  const path = 'assets/image/example.jpg';
  options.store.mediaVersions = jest.fn(async () => {
    replaceDocument();
    return { [path]: 'content-hash' };
  });
  options.save.mockImplementationOnce(async () => {
    replaceDocument().revision = 12;
    return true;
  });

  await ui.execute(views.id, 'start');

  expect(options.current().nodes[0].assetVersion).toEqual({ path, version: 'content-hash' });
  expect(store.modelAction).toHaveBeenCalledTimes(1);
  expect(store.modelAction).toHaveBeenCalledWith(
    options.current().id,
    { nodeId: views.id, action: 'start', revision: 12 },
    expect.any(AbortSignal)
  );
});

test.each(['canvas', 'source', 'quality'] as const)(
  'does not start multiview generation when the %s changes during media refresh',
  async (changed) => {
    const { ui, options, store, views, replaceDocument } = fixture();
    const path = 'assets/image/example.jpg';
    options.current().nodes[0].assetVersion = { path, version: 'original' };
    options.store.mediaVersions = jest.fn(async () => {
      const doc = replaceDocument();
      if (changed === 'canvas') doc.id = 'other-canvas';
      if (changed === 'source') doc.nodes[0].assetVersion = { path, version: 'replacement' };
      if (changed === 'quality') doc.nodes[1].modelQuality = 'fast';
      return { [path]: 'original' };
    });

    await expect(ui.execute(views.id, 'start')).rejects.toThrow('未提交模型请求');
    expect(store.modelAction).not.toHaveBeenCalled();
  }
);

test('failed save prevents paid submission and releases local busy state', async () => {
  const { ui, options, store, views } = fixture();
  options.save.mockResolvedValue(false);
  await expect(ui.execute(views.id, 'start')).rejects.toThrow('未保存');
  expect(store.modelAction).not.toHaveBeenCalled();
  expect(ui.isBusy).toBe(false);
});

test('a character image replacement during save prevents paid submission', async () => {
  const { ui, options, store, views, replaceDocument } = fixture();
  options.save.mockImplementationOnce(async () => {
    replaceDocument().nodes[0].assetPath = 'assets/image/replacement.jpg';
    return true;
  });

  await expect(ui.execute(views.id, 'start')).rejects.toThrow('未提交模型请求');
  expect(store.modelAction).not.toHaveBeenCalled();
});

test('second request is blocked while first request is still saving', async () => {
  const { ui, options, store, views } = fixture();
  let release: (value: boolean) => void = () => {};
  options.save.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = resolve;
      })
  );
  const first = ui.execute(views.id, 'start');
  await expect(ui.execute(views.id, 'start')).rejects.toThrow('当前');
  release(true);
  await first;
  expect(store.modelAction).toHaveBeenCalledTimes(1);
});

test('late local status response does not overwrite newer generation result', async () => {
  const { ui, store, views } = fixture();
  let release: (value: CanvasModelAttempt[]) => void = () => {};
  store.listModels.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = resolve;
      })
  );
  const reading = ui.refresh();
  await ui.execute(views.id, 'start');
  release([]);
  await reading;
  expect(ui.state(views.id)?.assetId).toBe('asset');
});

test('stop during save prevents dispatch without canceling a remote task', async () => {
  const { ui, options, store, views } = fixture();
  let release: (value: boolean) => void = () => {};
  options.save.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = resolve;
      })
  );
  const first = ui.execute(views.id, 'start');
  ui.stop();
  release(true);
  await expect(first).rejects.toThrow('远端任务未取消');
  expect(ui.isBusy).toBe(false);
  expect(store.modelAction).not.toHaveBeenCalled();
});

test('query keeps the delivered result and does not advertise generation waiting', async () => {
  const { ui, options, store, review, model, replaceDocument } = fixture();
  review.phase = 'model';
  review.status = 'completed';
  review.modelPath = 'assets/model/asset/Meshes/model.mdl';
  await ui.refresh();
  let release!: (value: CanvasModelAttempt) => void;
  const response = new Promise<CanvasModelAttempt>((resolve) => {
    release = resolve;
  });
  store.modelAction.mockImplementationOnce(() => response);
  options.save.mockImplementationOnce(async () => {
    replaceDocument().revision = 12;
    return true;
  });
  const query = ui.execute(model.id, 'query');
  expect(ui.canStop(model.id)).toBe(false);
  expect(ui.state(model.id)?.status).toBe('completed');
  release(review);
  await query;
  expect(store.modelAction).toHaveBeenCalledWith(
    expect.any(String),
    { nodeId: model.id, action: 'query', revision: 12 },
    expect.any(AbortSignal)
  );
});

test('query asks to reopen status when the canvas actually changes', async () => {
  const { ui, options, store, model, replaceDocument } = fixture();
  options.save.mockImplementationOnce(async () => {
    replaceDocument().id = 'other-canvas';
    return true;
  });

  await expect(ui.execute(model.id, 'query')).rejects.toThrow('画布已切换，请重新查询状态。');
  expect(store.modelAction).not.toHaveBeenCalled();
});

test.each([
  { valid: true, createModel: false },
  { valid: false, createModel: false },
  { valid: true, createModel: true },
])(
  'confirmation checks preview decoding and keeps the target across sync: $valid, $createModel',
  async ({ valid, createModel }) => {
    const { ui, options, store, views, model, replaceDocument } = fixture(createModel);
    const globals = globalThis as any;
    const original = globals.Image;
    globals.Image = class {
      naturalWidth = valid ? 100 : 0;
      onload?: () => void;
      onerror?: () => void;
      set src(_value: string) {
        queueMicrotask(() => {
          replaceDocument();
          if (valid) this.onload?.();
          else this.onerror?.();
        });
      }
    };
    try {
      await ui.refresh();
      if (valid) {
        options.save.mockImplementationOnce(async () => {
          replaceDocument().revision = 12;
          return true;
        });
        await ui.execute(createModel ? views.id : model.id, 'confirm', 'token');
        expect(store.modelAction).toHaveBeenCalledTimes(1);
        const target = options.current().nodes.find((node) => node.type === 'model')!;
        expect(store.modelAction).toHaveBeenCalledWith(
          options.current().id,
          { nodeId: target.id, action: 'confirm', revision: 12, reviewId: 'token' },
          expect.any(AbortSignal)
        );
      } else {
        await expect(ui.execute(model.id, 'confirm', 'token')).rejects.toThrow('预览图片无法显示');
        expect(store.modelAction).not.toHaveBeenCalled();
      }
      expect(ui.isBusy).toBe(false);
    } finally {
      if (original === undefined) delete globals.Image;
      else globals.Image = original;
    }
  }
);

test.each([false, true])(
  'download refreshes the live source and blocks changed content: %s',
  async (sourceChanged) => {
    const { ui, options, review, model, replaceDocument } = fixture();
    const character = options.current().nodes[0];
    const path = character.assetPath!;
    character.assetVersion = { path, version: 'original' };
    review.sourceVersion = canvasNodeVersion(character)!;
    review.phase = 'model';
    review.status = 'completed';
    const blob = new Blob();
    const sink = jest.fn();
    const exportModel = jest.fn(async () => blob);
    options.store.exportModel = exportModel;
    options.store.mediaVersions = jest.fn(async () => {
      replaceDocument();
      return { [path]: sourceChanged ? 'replacement' : 'original' };
    });
    await ui.refresh();

    if (sourceChanged) {
      await expect(ui.download(model.id, sink)).rejects.toThrow('模型来源或结果已变化');
      expect(options.current().nodes[0].assetVersion?.version).toBe('replacement');
      expect(character.assetVersion.version).toBe('original');
      expect(exportModel).not.toHaveBeenCalled();
      expect(sink).not.toHaveBeenCalled();
    } else {
      await expect(ui.download(model.id, sink)).resolves.toEqual({ status: 'saved' });
      expect(exportModel).toHaveBeenCalledWith(options.current().id, model.id);
      expect(sink).toHaveBeenCalledWith(blob, expect.stringMatching(/\.zip$/));
    }
  }
);
