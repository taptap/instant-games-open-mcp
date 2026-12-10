import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable, PassThrough } from 'node:stream';
import { EventEmitter } from 'node:events';
import type { ClientRequest, IncomingMessage, ServerResponse } from 'node:http';
import type { RequestOptions } from 'node:https';
// @ts-expect-error pngjs has no bundled declarations.
import pngjs from 'pngjs';
import * as modelDiscovery from '../../console/canvasImageModels.js';
import * as customImageApi from '../../console/customImageApi.js';
import * as settings from '../../console/visionSettings.js';
import * as proxy from '../../server/mcp.js';
import { RemoteProxyToolCallError } from '../../server/proxyAssets.js';
import type { MakerRemoteProxyManager } from '../../server/remoteProxyManager.js';
import { getProjectConfigPath } from '../../storage.js';
import { SvgCanvasFiles } from '../files.js';
import { ImageJobLedger } from '../imageJobLedger.js';
import {
  downloadSvgImage,
  generateSvgCanvasImage,
  getSvgCanvasImageJob,
  imagePlacement,
  listSvgCanvasImageJobs,
  recoverSvgCanvasImageJob,
  stopSvgCanvasImageJob,
  svgImageProviders,
} from '../imageRoutes.js';
import { handleStandaloneSvgEditorRoute } from '../routes.js';

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==',
  'base64'
);
const manager = {} as MakerRemoteProxyManager;
const request = {
  requestId: 'request-one',
  confirmed: true,
  provider: 'maker',
  prompt: 'Fixture',
  aspectRatio: '1:1',
};
const result = {
  structuredContent: { success: true, dataBase64: png.toString('base64') },
  content: [],
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const pending = new Promise<T>((finish) => {
    resolve = finish;
  });
  return { pending, resolve };
}

describe('SVG image job routes', () => {
  let home: string;
  let previousHome: string | undefined;
  let store: SvgCanvasFiles;
  let canvasId: string;

  beforeEach(async () => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'svg-image-jobs-'));
    previousHome = process.env.TAPTAP_MAKER_HOME;
    process.env.TAPTAP_MAKER_HOME = home;
    const project = path.join(home, 'project');
    const marker = getProjectConfigPath(project);
    fs.mkdirSync(path.dirname(marker), { recursive: true });
    fs.writeFileSync(marker, '{"project_id":"image-jobs-fixture"}');
    store = new SvgCanvasFiles({ mode: 'project', projectRoot: project });
    canvasId = (await store.create()).id;
    jest
      .spyOn(modelDiscovery, 'canvasImageModels')
      .mockImplementation(async (_root, _manager, tool) => ({
        provider: { source: 'maker', identity: 'fixture' },
        label: 'Fixture',
        origin: 'mcp',
        tool,
        models: [{ id: 'fixture', label: 'Fixture', maxReferenceImages: 2 }],
        defaultModel: 'fixture',
        aspectRatio: { required: false, values: ['1:1', '16:9'] },
        quality: ['high'],
      }));
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (previousHome === undefined) delete process.env.TAPTAP_MAKER_HOME;
    else process.env.TAPTAP_MAKER_HOME = previousHome;
    // Remove only the directory created by this test.
    fs.rmSync(home, { recursive: true, force: true });
  });

  test('conditional image reads return 304 without reading the image bytes', async () => {
    const standalone = new SvgCanvasFiles({
      mode: 'standalone',
      baseDir: path.join(home, 'svg-canvases'),
    });
    const { id } = await standalone.create();
    const { imagePath } = await standalone.saveCanvasImage(id, {
      dataBase64: png.toString('base64'),
      mimeType: 'image/png',
    });
    const { etag } = await standalone.statCanvasImage(id, imagePath);
    const stat = jest.spyOn(SvgCanvasFiles.prototype, 'statCanvasImage');
    const read = jest.spyOn(SvgCanvasFiles.prototype, 'readCanvasImage');
    const pathname = '/api/svg-editor/canvases/' + id + '/images/' + imagePath;
    const get = async (ifNoneMatch: string) => {
      const request = { headers: { 'if-none-match': ifNoneMatch } } as IncomingMessage;
      const response = { writeHead: jest.fn(), end: jest.fn() };
      expect(
        await handleStandaloneSvgEditorRoute({
          request,
          response: response as unknown as ServerResponse,
          method: 'GET',
          pathname,
        })
      ).toBe(true);
      return response;
    };

    const cached = await get(etag);
    expect(stat).toHaveBeenCalledWith(id, imagePath);
    expect(cached.writeHead).toHaveBeenCalledWith(304, expect.objectContaining({ ETag: etag }));
    expect(cached.end).toHaveBeenCalledWith();
    expect(read).not.toHaveBeenCalled();

    const stale = await get('W/"stale"');
    expect(read).toHaveBeenCalledTimes(1);
    expect(stale.writeHead).toHaveBeenCalledWith(200, expect.objectContaining({ ETag: etag }));
    expect(stale.end).toHaveBeenCalledWith(png);
  });

  test('client placements drop server-owned task fields in direct and nested metadata', () => {
    const authoritative = {
      jobId: 'fixture-job',
      requestId: 'fixture-request',
      attemptId: 'fixture-attempt',
      batchId: 'fixture-batch',
      batchIndex: 0,
      batchSize: 2,
      executionState: 'succeeded',
      deliveryState: 'delivered',
      recoverable: true,
      stopWaiting: true,
      error: 'injected',
      startedAt: '2026-12-07T00:00:00Z',
      updatedAt: '2026-12-07T00:00:00Z',
    };
    const placement = imagePlacement({
      ...authoritative,
      prompt: 'Fixture',
      generation: { ...authoritative, provider: 'mcp' },
    });
    expect(placement).toMatchObject({ prompt: 'Fixture', generation: { provider: 'mcp' } });
    for (const key of Object.keys(authoritative)) {
      expect(placement).not.toHaveProperty(key);
      expect(placement.generation).not.toHaveProperty(key);
    }
  });

  test('deduplicates concurrent requests and replays from a new store instance', async () => {
    const upstream = jest.spyOn(proxy, 'callRemoteProxyTool').mockResolvedValue(result);
    const attempts = await Promise.all([
      generateSvgCanvasImage(store, canvasId, request, manager),
      generateSvgCanvasImage(store, canvasId, request, manager),
    ]);
    const resumedStore = new SvgCanvasFiles({ mode: 'project', projectRoot: store.projectRoot! });
    const replay = await generateSvgCanvasImage(resumedStore, canvasId, request, manager);
    expect(upstream).toHaveBeenCalledTimes(1);
    expect(attempts.map(({ job }) => job.jobId)).toEqual([replay.job.jobId, replay.job.jobId]);
    expect(attempts.filter(({ receipt }) => receipt.deduplicated)).toHaveLength(1);
    expect(replay.receipt).toMatchObject({
      deduplicated: true,
      executionState: 'succeeded',
      deliveryState: 'delivered',
    });
    expect(replay.document.items).toHaveLength(1);
  });

  test('HTTP 202 reserves before responding and keeps the drain promise pending through delivery', async () => {
    const profile = {
      id: 'fixture',
      name: 'Fixture',
      baseUrl: 'https://example.com',
      model: 'fixture',
      apiKey: 'fixture',
    };
    jest.spyOn(settings, 'generationProvider').mockReturnValue({ source: 'custom', profile });
    const output = deferred<{ bytes: Buffer }>();
    const upstream = jest
      .spyOn(customImageApi, 'generateCustomImage')
      .mockReturnValue(output.pending);
    const standalone = new SvgCanvasFiles({
      mode: 'standalone',
      baseDir: path.join(home, 'svg-canvases'),
    });
    const { id } = await standalone.create();
    const pathname = '/api/svg-editor/canvases/' + id + '/images/generate';
    const httpRequest = Object.assign(
      Readable.from([JSON.stringify({ ...request, provider: 'custom', async: true })]),
      { headers: { 'content-type': 'application/json' }, url: pathname }
    ) as unknown as IncomingMessage;
    const response = { writeHead: jest.fn(), end: jest.fn() };
    let tracked: Promise<unknown> | undefined;
    const trackOperation = <T>(pending: Promise<T>) => {
      tracked = pending;
      return pending;
    };
    try {
      expect(
        await handleStandaloneSvgEditorRoute({
          request: httpRequest,
          response: response as unknown as ServerResponse,
          method: 'POST',
          pathname,
          trackOperation,
        })
      ).toBe(true);
      expect(response.writeHead.mock.calls[0][0]).toBe(202);
      const receipt = JSON.parse(response.end.mock.calls[0][0]);
      expect(receipt).toMatchObject({
        remoteStatus: 'running',
        item: { status: 'generating' },
        job: { executionState: 'queued', deliveryState: 'pending' },
      });
      expect(tracked).toBeDefined();
      const early = await Promise.race([
        tracked!.then(() => 'settled'),
        Promise.resolve('pending'),
      ]);
      expect(early).toBe('pending');
      output.resolve({ bytes: png });
      await tracked;
      expect(upstream).toHaveBeenCalledTimes(1);
      expect(await getSvgCanvasImageJob(standalone, id, receipt.job.jobId)).toMatchObject({
        job: { deliveryState: 'delivered' },
        canvas: { items: [{ status: 'ready' }] },
      });
    } finally {
      output.resolve({ bytes: png });
      await tracked?.catch(() => {});
    }
  });

  test('a staging write failure preserves response bytes and recovery delivers to the original slot', async () => {
    const upstream = jest.spyOn(proxy, 'callRemoteProxyTool').mockResolvedValue(result);
    const stage = jest.spyOn(ImageJobLedger.prototype, 'stage').mockImplementation(() => {
      throw new Error('fixture staging failure');
    });
    const submit = await generateSvgCanvasImage(store, canvasId, request, manager);
    expect(submit.job).toMatchObject({
      executionState: 'succeeded',
      deliveryState: 'failed',
      recoverable: true,
    });
    expect(submit.item?.status).toBe('failed');
    stage.mockRestore();
    const recovery = await recoverSvgCanvasImageJob(store, canvasId, submit.job.jobId);
    expect(recovery).toMatchObject({
      item: { id: submit.item!.id, status: 'ready' },
      job: { executionState: 'succeeded', deliveryState: 'delivered', recoverable: false },
    });
    expect(fs.readdirSync(path.join(store.getCanvasDataDir(canvasId), 'image-staged'))).toEqual([
      submit.job.jobId + '.png',
    ]);
    expect(upstream).toHaveBeenCalledTimes(1);
  });

  test('an unknown result blocks recovery and a replay only returns the original receipt', async () => {
    const upstream = jest
      .spyOn(proxy, 'callRemoteProxyTool')
      .mockRejectedValue(new Error('transport disconnected'));
    const first = await generateSvgCanvasImage(store, canvasId, request, manager);
    expect(first.remoteStatus).toBe('unknown');
    await expect(recoverSvgCanvasImageJob(store, canvasId, first.job.jobId)).rejects.toMatchObject({
      status: 409,
      code: 'IMAGE_RESULT_UNKNOWN',
      details: { automaticRetry: false },
    });
    const replay = await generateSvgCanvasImage(store, canvasId, request, manager);
    expect(replay.receipt).toMatchObject({
      jobId: first.job.jobId,
      deduplicated: true,
      executionState: 'unknown',
    });
    expect(upstream).toHaveBeenCalledTimes(1);
  });

  test('stop waiting retains the card and allows recovery when the provider eventually succeeds', async () => {
    const output = deferred<typeof result>();
    const entered = deferred<void>();
    const upstream = jest.spyOn(proxy, 'callRemoteProxyTool').mockImplementation(async () => {
      entered.resolve();
      return output.pending;
    });
    let tracked: Promise<unknown> | undefined;
    const track = <T>(pending: Promise<T>) => {
      tracked = pending;
      return pending;
    };
    try {
      const first = await generateSvgCanvasImage(
        store,
        canvasId,
        { ...request, async: true },
        manager,
        track
      );
      await entered.pending;
      const stopped = await stopSvgCanvasImageJob(store, canvasId, first.job.jobId);
      expect(stopped).toMatchObject({
        item: { id: first.item!.id, status: 'stopped' },
        job: { stopWaiting: true, executionState: 'running' },
      });
      output.resolve(result);
      await tracked;
      const [job] = listSvgCanvasImageJobs(store, canvasId, { itemId: first.item!.id });
      expect(job).toMatchObject({
        stopWaiting: true,
        executionState: 'succeeded',
        recoverable: true,
      });
      expect((await store.get(canvasId)).items).toEqual([
        expect.objectContaining({ status: 'stopped' }),
      ]);
      const recovered = await recoverSvgCanvasImageJob(store, canvasId, job.jobId);
      expect(recovered.item).toMatchObject({ id: first.item!.id, status: 'ready' });
      expect(upstream).toHaveBeenCalledTimes(1);
    } finally {
      output.resolve(result);
      await tracked?.catch(() => {});
    }
  });

  test('detects a stale fingerprint before reservation or billing', async () => {
    const upstream = jest.spyOn(proxy, 'callRemoteProxyTool').mockResolvedValue(result);
    const capabilities = await svgImageProviders(store, manager);
    expect(capabilities.maker.operations).toMatchObject({
      generate: { tool: 'generate_image', defaultModel: 'fixture', supportsBatch: true },
      edit: { tool: 'edit_image', maskSupport: 'region-annotated' },
      upscale: { available: false },
    });
    await expect(
      generateSvgCanvasImage(
        store,
        canvasId,
        {
          ...request,
          providerFingerprint: 'stale',
        },
        manager
      )
    ).rejects.toMatchObject({ status: 409, code: 'PROVIDER_CHANGED' });
    expect(listSvgCanvasImageJobs(store, canvasId)).toEqual([]);
    expect(upstream).not.toHaveBeenCalled();
  });

  test('batch tracks each result independently and limits simultaneous upstream calls', async () => {
    let running = 0;
    let maxRunning = 0;
    let calls = 0;
    const twoRunning = deferred<void>();
    const release = deferred<void>();
    jest.spyOn(proxy, 'callRemoteProxyTool').mockImplementation(async () => {
      const call = calls++;
      maxRunning = Math.max(++running, maxRunning);
      if (running === 2) twoRunning.resolve();
      try {
        await release.pending;
        if (call === 1)
          throw new RemoteProxyToolCallError(
            'generate_image',
            'not_executed',
            new Error('bad request')
          );
        return result;
      } finally {
        running--;
      }
    });
    const pending = generateSvgCanvasImage(store, canvasId, { ...request, count: 4 }, manager);
    try {
      await twoRunning.pending;
      expect(calls).toBe(2);
      release.resolve();
      const submission = await pending;
      expect(submission.jobs).toHaveLength(4);
      expect(submission.jobs?.map(({ requestId, batchIndex }) => [requestId, batchIndex])).toEqual(
        Array.from({ length: 4 }, (_, i) => [request.requestId + ':' + i, i])
      );
      expect(submission.jobs?.map(({ executionState }) => executionState).sort()).toEqual([
        'failed',
        'succeeded',
        'succeeded',
        'succeeded',
      ]);
      expect(listSvgCanvasImageJobs(store, canvasId, { batchId: submission.batchId })).toHaveLength(
        4
      );
      expect(maxRunning).toBe(2);
      expect(calls).toBe(4);
    } finally {
      release.resolve();
      await pending.catch(() => {});
    }
  });

  test('a stale in-flight record becomes unknown without dispatching it on replay', async () => {
    const upstream = jest
      .spyOn(proxy, 'callRemoteProxyTool')
      .mockRejectedValue(new Error('disconnect'));
    const first = await generateSvgCanvasImage(store, canvasId, request, manager);
    const file = path.join(store.getCanvasDataDir(canvasId), 'image-jobs.json');
    const [stored] = JSON.parse(fs.readFileSync(file, 'utf8'));
    fs.writeFileSync(
      file,
      JSON.stringify([{ ...stored, executionState: 'running', worker: undefined }])
    );
    const replay = await generateSvgCanvasImage(store, canvasId, request, manager);
    expect(replay.receipt).toMatchObject({
      jobId: first.job.jobId,
      deduplicated: true,
      executionState: 'unknown',
    });
    expect(upstream).toHaveBeenCalledTimes(1);
  });

  test('Maker validates size and limits ordered references before any paid call', async () => {
    const upstream = jest.spyOn(proxy, 'callRemoteProxyTool').mockResolvedValue(result);
    const refs = await Promise.all(
      ['source', 'style', 'extra'].map(
        async (name) =>
          (
            await store.pushImage(canvasId, {
              name,
              dataBase64: png.toString('base64'),
              mimeType: 'image/png',
            })
          ).item.id
      )
    );
    const body = { ...request, operation: 'edit', referenceItemIds: [refs[1], refs[0]] };
    await expect(
      generateSvgCanvasImage(store, canvasId, { ...body, targetSize: '99999x99999' }, manager)
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      generateSvgCanvasImage(store, canvasId, { ...body, referenceItemIds: refs }, manager)
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      generateSvgCanvasImage(store, canvasId, { ...body, operation: 'upscale' }, manager)
    ).rejects.toMatchObject({ status: 400, code: 'IMAGE_OPERATION_UNSUPPORTED' });
    expect(upstream).not.toHaveBeenCalled();
    const submitted = await generateSvgCanvasImage(
      store,
      canvasId,
      {
        ...body,
        targetSize: '1536x1024',
        quality: 'high',
        transparent: true,
      },
      manager
    );
    expect(submitted.job.references).toEqual([
      expect.objectContaining({ itemId: refs[1], order: 0, role: 'source' }),
      expect.objectContaining({ itemId: refs[0], order: 1, role: 'reference' }),
    ]);
    expect(upstream).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'edit_image',
        args: expect.objectContaining({
          target_size: '1536x1024',
          quality: 'high',
          transparent: true,
          image: expect.stringMatching(/^data:image\/png;base64,/),
          reference_images: [expect.stringMatching(/^data:image\/png;base64,/)],
        }),
      })
    );
  });

  test('custom inpaint flips canvas mask alpha for its edit protocol', async () => {
    const profile = {
      id: 'fixture',
      name: 'Fixture',
      baseUrl: 'https://example.com',
      model: 'fixture',
      apiKey: 'fixture',
    };
    jest.spyOn(settings, 'generationProvider').mockReturnValue({ source: 'custom', profile });
    const content = pngjs.PNG.sync.write({
      width: 2,
      height: 1,
      data: Buffer.from([255, 255, 255, 255, 255, 255, 255, 0]),
    }) as Buffer;
    const { item } = await store.pushImage(canvasId, {
      dataBase64: content.toString('base64'),
      mimeType: 'image/png',
    });
    const mask = await store.saveImageArtifact(canvasId, {
      kind: 'mask',
      dataBase64: content.toString('base64'),
      mimeType: 'image/png',
    });
    const upstream = jest
      .spyOn(customImageApi, 'generateCustomImage')
      .mockResolvedValue({ bytes: png });
    await generateSvgCanvasImage(
      store,
      canvasId,
      {
        ...request,
        provider: 'custom',
        operation: 'inpaint',
        sourceItemId: item.id,
        regionMask: {
          bbox: { x: 0, y: 0, width: 1, height: 1 },
          sourceWidth: 2,
          sourceHeight: 1,
          maskArtifactId: mask.artifactId,
        },
      },
      manager
    );
    const forwarded = pngjs.PNG.sync.read(upstream.mock.calls[0][1].mask!.bytes).data as Buffer;
    expect([forwarded[3], forwarded[7]]).toEqual([0, 255]);
  });
});

describe('SVG image downloader', () => {
  test.each([
    '127.0.0.1',
    '192.0.2.1',
    '169.254.169.254',
    '100.64.1.1',
    '[::ffff:7f00:1]',
    '[fe80::1]',
    '[2001:db8::1]',
  ])('rejects a non-public literal %s before opening a socket', async (host) => {
    const request = jest.fn();
    await expect(downloadSvgImage('https://' + host + '/image.png', { request })).rejects.toThrow(
      '已拦截'
    );
    expect(request).not.toHaveBeenCalled();
  });

  test('pins the DNS answer to the socket and retains TLS hostname verification', async () => {
    const lookup = jest.fn().mockResolvedValue([{ address: '1.1.1.1', family: 4 }]);
    const pinned = jest.fn();
    const request = jest.fn(
      (options: RequestOptions, callback: (response: IncomingMessage) => void) => {
        expect(options).toMatchObject({
          hostname: 'example.com',
          servername: 'example.com',
          agent: false,
          rejectUnauthorized: true,
        });
        options.lookup!('example.com', { family: 4 }, pinned);
        return Object.assign(new EventEmitter(), {
          end() {
            const stream = Object.assign(new PassThrough(), { statusCode: 200, headers: {} });
            callback(stream as unknown as IncomingMessage);
            stream.end(png);
          },
        }) as unknown as ClientRequest;
      }
    );
    expect(await downloadSvgImage('https://example.com/image.png', { lookup, request })).toEqual(
      png
    );
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(pinned).toHaveBeenCalledWith(null, '1.1.1.1', 4);
  });

  test('rejects mixed DNS results, credentials, and redirects', async () => {
    const request = jest.fn();
    const lookup = jest.fn().mockResolvedValue([
      { address: '1.1.1.1', family: 4 },
      { address: '10.0.0.1', family: 4 },
    ]);
    await expect(
      downloadSvgImage('https://example.com/image.png', { lookup, request })
    ).rejects.toThrow('已拦截');
    await expect(
      downloadSvgImage('https://user:pass@example.com/image.png', { lookup, request })
    ).rejects.toThrow('内联凭证');
    expect(request).not.toHaveBeenCalled();
    const redirect = jest.fn(
      (_options: RequestOptions, callback: (response: IncomingMessage) => void) =>
        Object.assign(new EventEmitter(), {
          end() {
            callback(
              Object.assign(new PassThrough(), {
                statusCode: 302,
                headers: { location: 'https://1.1.1.1/private.png' },
              }) as unknown as IncomingMessage
            );
          },
        }) as unknown as ClientRequest
    );
    await expect(
      downloadSvgImage('https://1.1.1.1/image.png', { request: redirect })
    ).rejects.toThrow('重定向');
    expect(redirect).toHaveBeenCalledTimes(1);
  });
});
