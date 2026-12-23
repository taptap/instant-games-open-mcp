import { CanvasStoreError } from '../model.js';
import {
  createBrowserCanvasDocumentStore,
  dispatchCanvasStoreRequest,
  MemoryCanvasDocumentStore,
} from '../store.js';

describe('CanvasDocumentStore port', () => {
  test('template media end local waiting on timeout or cancellation without replay', async () => {
    jest.useFakeTimers();
    const fetcher = jest.fn(() => new Promise<Response>(() => undefined));
    const store = createBrowserCanvasDocumentStore('project', fetcher);
    try {
      const get = store.templates.getCover('example', 1);
      const failed = expect(get).rejects.toMatchObject({ code: 'CANVAS_REQUEST_TIMEOUT' });
      await jest.advanceTimersByTimeAsync(60_000);
      await failed;
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(true);
      const controller = new AbortController();
      const cache = store.templates.saveCover('example', 1, new Blob(), controller.signal);
      const cancelled = expect(cache).rejects.toMatchObject({ code: 'CANVAS_REQUEST_CANCELED' });
      controller.abort();
      await cancelled;
      expect(fetcher).toHaveBeenCalledTimes(2);
      const preview = store.templates.getPreviewImage!('example', 1, 'result');
      const timedOut = expect(preview).rejects.toMatchObject({ code: 'CANVAS_REQUEST_TIMEOUT' });
      await jest.advanceTimersByTimeAsync(60_000);
      await timedOut;
      expect(fetcher).toHaveBeenCalledTimes(3);
      expect(fetcher.mock.calls[2][1]?.signal?.aborted).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });
  test('only display URLs opt into relocation; processing URLs keep their content versions', async () => {
    const hash = 'a'.repeat(64);
    const store = createBrowserCanvasDocumentStore(
      'project',
      async () => new Response(JSON.stringify({ version: hash }))
    );
    const reference = 'assets/image/canvas-00000000-0000-4000-8000-000000000000.png';
    await store.mediaVersions!([reference]);
    const display = new URL(store.previewMediaUrl!(reference), 'http://localhost');
    const processing = new URL(store.mediaUrl(reference), 'http://localhost');
    expect(display.searchParams.get('path')).toBe(reference);
    expect(display.searchParams.get('preview')).toBe('1');
    expect(processing.searchParams.has('preview')).toBe(false);
    expect(processing.searchParams.get('version')).toBe(hash);
  });
  test('resolves model settings using the canvas project', async () => {
    const fetcher = jest.fn(
      async () => new Response(JSON.stringify({ vision: { source: 'server' } }))
    );
    const store = createBrowserCanvasDocumentStore('project-a', fetcher);
    expect(await store.modelSettings!()).toMatchObject({ vision: { source: 'server' } });
    expect(fetcher).toHaveBeenCalledWith('/api/settings/models?project=project-a');
  });
  test('routes resource PNGs separately from project image imports', async () => {
    const memory = new MemoryCanvasDocumentStore();
    const canvas = await memory.create();
    const imported = jest.spyOn(memory, 'importImage');
    const fetcher = jest.fn(async (url: string, options?: RequestInit) =>
      dispatchCanvasStoreRequest(memory, url.slice(url.indexOf('/canvases/')), options)
    );
    const store = createBrowserCanvasDocumentStore('project', fetcher as typeof fetch);
    const bytes = new ArrayBuffer(16);
    await store.importImage(canvas.id, bytes, 'image/png', 'resource');
    expect(fetcher.mock.calls[0][0]).toContain('/resource-images');
    expect(imported).toHaveBeenLastCalledWith(canvas.id, bytes, 'image/png', 'resource');
    await store.importImage(canvas.id, bytes, 'image/png');
    expect(fetcher.mock.calls[1][0]).toContain('/images');
    expect(imported).toHaveBeenLastCalledWith(canvas.id, bytes, 'image/png', undefined);
  });

  test('forwards local abort signals without adding them to paid generation parameters', async () => {
    const fetcher = jest.fn(async () => ({
      ok: true,
      json: async () => ({}),
    })) as unknown as jest.MockedFunction<typeof fetch>;
    const store = createBrowserCanvasDocumentStore('project', fetcher);
    const controller = new AbortController();
    const input = { prompt: '原地跑步', sourceImagePath: 'assets/image/head.png' };
    await store.createVideo('canvas', input, controller.signal);
    await store.generationAction('canvas', 'attempt', 'retry', controller.signal);
    expect(fetcher.mock.calls[0][1]?.signal).toBe(controller.signal);
    expect(fetcher.mock.calls[0][1]?.body).toBe(JSON.stringify(input));
    expect(fetcher.mock.calls[1][1]?.signal).toBe(controller.signal);
    controller.abort();
    expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });

  test('dispatches create, load, save, and active-canvas operations through the port', async () => {
    const store = new MemoryCanvasDocumentStore();
    const createdResponse = await dispatchCanvasStoreRequest(store, '/canvases', {
      method: 'POST',
      body: JSON.stringify({ title: '测试画布' }),
    });
    expect(createdResponse.status).toBe(201);
    const created = await createdResponse.json();
    expect(created).toMatchObject({ title: '测试画布', revision: 0 });

    const document = created as { id: string; title: string; revision: number };
    await dispatchCanvasStoreRequest(store, '/canvases/active', {
      method: 'PUT',
      body: JSON.stringify({ canvasId: document.id }),
    });
    const active = await dispatchCanvasStoreRequest(store, '/canvases/active');
    expect(await active.json()).toEqual({ canvasId: document.id });

    const loaded = await dispatchCanvasStoreRequest(store, '/canvases/' + document.id);
    expect(await loaded.json()).toEqual(created);
  });

  test('keeps revision conflicts at the store boundary', async () => {
    const store = new MemoryCanvasDocumentStore();
    const created = await store.create('冲突');
    const saved = await store.save({ ...created, title: '新版本' });
    expect(saved.revision).toBe(1);
    await expect(store.save(created)).rejects.toMatchObject({
      status: 409,
      code: 'CONFLICT',
    } satisfies Partial<CanvasStoreError>);
    expect((await store.load(created.id)).title).toBe('新版本');
    const overwritten = await store.save({ ...created, title: '覆盖', overwrite: true });
    expect(overwritten).toMatchObject({ title: '覆盖', revision: 2 });
    expect(overwritten).not.toHaveProperty('overwrite');
    expect((await store.load(created.id)).title).toBe('覆盖');
  });

  test('rejects the same revision when the saved content changed', async () => {
    const store = new MemoryCanvasDocumentStore();
    const created = await store.create('内容');
    const saved = await store.save({ ...created, title: '已保存' });
    const rest = { ...saved } as { revision?: number; title: string; id: string };
    delete rest.revision;
    const baseline = JSON.stringify(Object.fromEntries(Object.entries(rest).reverse()));
    const next = await store.save({ ...saved, title: '继续', baseLayout: baseline });
    expect(next).toMatchObject({ title: '继续', revision: 2 });
    expect(next).not.toHaveProperty('baseLayout');
    await expect(
      store.save({ ...next, title: '基于旧内容', baseLayout: baseline })
    ).rejects.toMatchObject({ status: 409, code: 'CONFLICT' });
    expect((await store.load(created.id)).title).toBe('继续');
    const overwritten = await store.save({
      ...saved,
      title: '覆盖',
      baseLayout: baseline,
      overwrite: true,
    });
    expect(overwritten).toMatchObject({ title: '覆盖', revision: 3 });
    expect(overwritten).not.toHaveProperty('baseLayout');
    expect(overwritten).not.toHaveProperty('overwrite');
  });

  test('enables fetch keepalive on small saves while the page is hiding or hidden', async () => {
    const calls: Array<RequestInit | undefined> = [];
    const fetcher = jest.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      calls.push(init);
      return new Response(
        JSON.stringify({
          id: '00000000-0000-4000-8000-000000000001',
          title: '测试',
          revision: 1,
          viewport: { x: 0, y: 0, scale: 1 },
          nodes: [],
          edges: [],
        })
      );
    });
    const store = createBrowserCanvasDocumentStore('project', fetcher);
    const baseDoc = {
      id: '00000000-0000-4000-8000-000000000001',
      title: '测试',
      revision: 0,
      viewport: { x: 0, y: 0, scale: 1 },
      nodes: [],
      edges: [],
    };
    const globals = globalThis as { __makerCanvasPageHiding?: boolean };
    try {
      globals.__makerCanvasPageHiding = false;
      await store.save(baseDoc);
      expect(calls[0]?.keepalive).toBeUndefined();

      globals.__makerCanvasPageHiding = true;
      await store.save(baseDoc);
      expect(calls[1]?.keepalive).toBe(true);

      await store.save({
        ...baseDoc,
        nodes: [
          {
            id: '00000000-0000-4000-8000-000000000002',
            type: 'note',
            x: 0,
            y: 0,
            width: 240,
            height: 180,
            title: '大便签',
            text: 'x'.repeat(70 * 1024),
          },
        ],
      });
      expect(calls[2]?.keepalive).toBeUndefined();
    } finally {
      delete globals.__makerCanvasPageHiding;
    }
  });
});
