import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { handleStandaloneSvgEditorRoute } from '../routes.js';
import os from 'node:os';
import path from 'node:path';
import { SvgCanvasFiles } from '../files.js';
import * as videoMedia from '../videoMedia.js';
import { runSvgCliForTest as cli } from '../cliTestHelper.js';
import { getSvgEditorPageHtml } from '../page.js';
import { validateVideoBytes } from '../videoMedia.js';
import {
  generateSvgCanvasVideo,
  querySvgCanvasVideo,
  stopSvgCanvasVideoWait,
  svgVideoProviders,
} from '../videoRoutes.js';
import * as proxy from '../../server/mcp.js';
import type { MakerRemoteProxyManager } from '../../server/remoteProxyManager.js';
import { getProjectConfigPath } from '../../storage.js';

function makeMinimalMp4Bytes(): Buffer {
  // Minimal ISO Base Media File Format header: 20-byte ftyp box ('isom') + 8-byte mdat box
  const buf = Buffer.alloc(32);
  buf.writeUInt32BE(20, 0);
  buf.write('ftyp', 4, 'ascii');
  buf.write('isom', 8, 'ascii');
  buf.writeUInt32BE(0, 12);
  buf.write('isom', 16, 'ascii');
  buf.writeUInt32BE(12, 20);
  buf.write('mdat', 24, 'ascii');
  return buf;
}

function makeMinimalWebmBytes(): Buffer {
  // EBML header magic 0x1A 0x45 0xDF 0xA3 + padding
  return Buffer.from([
    0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0xf7, 0x81, 0x01, 0x42, 0xf2, 0x81,
  ]);
}

function makeMinimalMovBytes(): Buffer {
  const buf = Buffer.alloc(24);
  buf.writeUInt32BE(20, 0);
  buf.write('ftyp', 4, 'ascii');
  buf.write('qt  ', 8, 'ascii');
  return buf;
}

describe('SVG Canvas Video Workflow (Maker + External MCP / Mivo + Local)', () => {
  let homeDir: string;
  let prevHome: string | undefined;

  beforeEach(() => {
    homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-svg-video-test-'));
    prevHome = process.env.TAPTAP_MAKER_HOME;
    process.env.TAPTAP_MAKER_HOME = homeDir;
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (prevHome === undefined) delete process.env.TAPTAP_MAKER_HOME;
    else process.env.TAPTAP_MAKER_HOME = prevHome;
    fs.rmSync(homeDir, { recursive: true, force: true });
  });

  test('validateVideoBytes accepts MP4, WebM and MOV magic bytes and rejects invalid payloads', () => {
    expect(validateVideoBytes(makeMinimalMp4Bytes())).toMatchObject({
      mimeType: 'video/mp4',
      ext: 'mp4',
    });
    expect(validateVideoBytes(makeMinimalWebmBytes())).toMatchObject({
      mimeType: 'video/webm',
      ext: 'webm',
    });
    expect(validateVideoBytes(makeMinimalMovBytes())).toMatchObject({
      mimeType: 'video/quicktime',
      ext: 'mov',
    });
    expect(() => validateVideoBytes(Buffer.from('not a video at all'))).toThrow();
    expect(() => validateVideoBytes(Buffer.alloc(0))).toThrow();
  });

  test('store reserveVideo, pushVideo, stat/read and cancelVideo preserve paid taskId slots', async () => {
    const store = new SvgCanvasFiles({
      mode: 'standalone',
      baseDir: path.join(homeDir, 'svg-editor'),
    });
    const doc = await store.create('视频测试画布');

    // 1. Zero-cost external MCP todo can be reserved and pushed
    const reserved = await store.reserveVideo(doc.id, {
      name: 'Mivo 演示片段',
      prompt: '赛博霓虹街道缓慢推镜',
      provider: 'mcp',
      mode: 'text_to_video',
      durationSec: 5,
      ratio: '16:9',
      externalSource: 'mivo',
    });
    expect(reserved.item.type).toBe('video');
    expect(reserved.item.status).toBe('generating');
    expect(reserved.item.generation?.provider).toBe('mcp');
    expect(reserved.item.generation?.externalSource).toBe('mivo');

    const mp4 = makeMinimalMp4Bytes();
    const pushed = await store.pushVideo(doc.id, {
      itemId: reserved.item.id,
      attemptId: reserved.item.generation?.attemptId,
      bytes: mp4,
      durationSec: 5,
      naturalWidth: 1280,
      naturalHeight: 720,
    });
    expect(pushed.item.status).toBe('ready');
    expect(pushed.item.videoPath).toMatch(/\.mp4$/);
    expect(pushed.item.durationSec).toBe(5);
    expect(pushed.item.naturalWidth).toBe(1280);

    const stat = await store.statCanvasVideo(doc.id, pushed.item.videoPath);
    expect(stat.byteSize).toBe(mp4.length);
    expect(stat.mimeType).toBe('video/mp4');
    const readBack = await store.readCanvasVideo(doc.id, pushed.item.videoPath);
    expect(readBack.content.equals(mp4)).toBe(true);

    // 2. Canceling an unpaid MCP todo deletes the slot
    const todo2 = await store.reserveVideo(doc.id, {
      name: '待取消待办',
      provider: 'mcp',
      mode: 'text_to_video',
    });
    const canceledTodo = await store.cancelVideo(doc.id, todo2.item.id, {
      attemptId: todo2.item.generation?.attemptId,
    });
    expect('removedItemId' in canceledTodo && canceledTodo.removedItemId).toBe(todo2.item.id);
    expect(canceledTodo.document.items?.some((i) => i.id === todo2.item.id)).toBe(false);

    // 3. Canceling a Maker slot with a paid remote taskId keeps the card as 'stopped'
    const paidSlot = await store.reserveVideo(doc.id, {
      name: 'Maker 付费任务',
      provider: 'maker',
      mode: 'first_frame',
      model: '2.0',
    });
    await store.updateVideoGeneration(doc.id, paidSlot.item.id, {
      taskId: 'vid-task-12345',
      remoteStatus: 'pending',
      executionState: 'pending',
    });
    const stoppedPaid = await store.cancelVideo(doc.id, paidSlot.item.id);
    expect('removedItemId' in stoppedPaid).toBe(false);
    const livePaid = stoppedPaid.document.items?.find((i) => i.id === paidSlot.item.id);
    expect(livePaid?.type === 'video' && livePaid.status).toBe('stopped');
    expect(livePaid?.type === 'video' && livePaid.generation?.taskId).toBe('vid-task-12345');
  });

  test.each(
    ['pending', 'succeeded', 'failed', 'unknown'].flatMap((status) =>
      [false, true].map((replace) => ({ status, replace }))
    )
  )(
    'deduplicates paid requests and keeps the original task on late $status (manual upload: $replace)',
    async ({ status, replace }) => {
      const projectRoot = path.join(homeDir, 'project');
      const marker = getProjectConfigPath(projectRoot);
      fs.mkdirSync(path.dirname(marker), { recursive: true });
      fs.writeFileSync(marker, '{"project_id":"video-test"}');
      const store = new SvgCanvasFiles({ mode: 'project', projectRoot });
      const { id } = await store.create();
      const reference = await store.pushImage(id, {
        dataBase64:
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=',
        mimeType: 'image/png',
      });
      const manager = {} as MakerRemoteProxyManager;
      const input = {
        requestId: 'video-retry',
        confirmedPaid: true,
        prompt: 'test',
        referenceItemIds: [reference.item.id],
        expectedRevision: reference.document.revision,
      };
      let release!: () => void;
      const wait = new Promise<void>((resolve) => {
        release = resolve;
      });
      const localPath = 'assets/video/test.mp4';
      const remote = jest
        .spyOn(proxy, 'callRemoteProxyTool')
        .mockImplementation(async ({ name }) => {
          if (name === 'create_video_task') await wait;
          return {
            content: [],
            structuredContent: {
              task_id: 'task-one',
              localPath,
              ...(name === 'query_video_task'
                ? { status: 'succeeded' }
                : status === 'unknown'
                  ? { execution_state: 'unknown' }
                  : { status }),
            },
          };
        });
      const tasks: Promise<unknown>[] = [];
      const submit = () =>
        generateSvgCanvasVideo(store, id, input, manager, (task) => {
          tasks.push(task);
          return task;
        });
      const [first, retry] = await Promise.all([submit(), submit()]);
      expect(first.item.id).toBe(retry.item.id);
      expect(remote).toHaveBeenCalledTimes(1);
      await stopSvgCanvasVideoWait(store, id, first.item.id);
      const upload = () =>
        store.pushVideo(id, {
          itemId: first.item.id,
          manualUpload: true,
          provider: 'local',
          bytes: makeMinimalWebmBytes(),
        });
      if (replace) await upload();
      const manual = replace ? await upload() : undefined;
      release();
      await Promise.all(tasks);
      const after = await submit();
      expect(remote).toHaveBeenCalledTimes(1);
      if (manual) {
        expect(after.item).toMatchObject({
          status: 'ready',
          videoPath: manual.item.videoPath,
          generation: {
            ...manual.item.generation,
            taskId: 'task-one',
            executionState: 'succeeded',
          },
        });
        expect((await store.readCanvasVideo(id, after.item.videoPath)).content).toEqual(
          makeMinimalWebmBytes()
        );
        await expect(
          store.updateVideoGeneration(id, first.item.id, {
            attemptId: 'unrelated',
            taskId: 'wrong',
          })
        ).rejects.toMatchObject({ code: 'ATTEMPT_MISMATCH' });
        const duplicate = await store.updateVideoGeneration(id, first.item.id, {
          attemptId: first.item.generation?.attemptId,
          taskId: 'other',
          status: 'generating',
        });
        expect(duplicate.item).toEqual(after.item);
        remote.mockResolvedValueOnce({
          content: [],
          structuredContent: { task_id: 'task-one', status: 'pending' },
        });
        await expect(querySvgCanvasVideo(store, id, first.item.id, manager)).rejects.toMatchObject({
          code: 'VIDEO_NOT_AVAILABLE',
        });
      } else {
        expect(after.item).toMatchObject({
          id: first.item.id,
          status: 'stopped',
          videoPath: '',
          generation: { taskId: 'task-one', stopWaiting: true, executionState: 'stopped' },
        });
        expect(after.canvas.items?.filter((item) => item.type === 'video')).toHaveLength(1);
        const late = await store.pushVideo(id, {
          itemId: first.item.id,
          attemptId: first.item.generation?.attemptId,
          bytes: makeMinimalMp4Bytes(),
          allowLocked: true,
        });
        expect(late.item.status).toBe('stopped');
        expect(late.document.revision).toBe(after.canvas.revision);
      }
      fs.mkdirSync(path.dirname(path.join(projectRoot, localPath)), { recursive: true });
      fs.writeFileSync(path.join(projectRoot, localPath), makeMinimalMp4Bytes());
      const recovered = await querySvgCanvasVideo(store, id, first.item.id, manager);
      expect(recovered.item?.status).toBe('ready');
      expect(recovered.item?.videoPath).toMatch(/.mp4$/);
      expect(recovered.item?.generation?.paidAttemptId).toBeUndefined();
      expect(recovered.item?.generation?.stopWaiting).toBeUndefined();
      expect(remote.mock.calls.map(([call]) => call.name)).toEqual([
        'create_video_task',
        ...(manual ? ['query_video_task'] : []),
        'query_video_task',
      ]);
    }
  );

  test.each(['cli', 'binary', 'json'])(
    'manual %s upload replaces a stopped video and fences old replies',
    async (kind) => {
      const store = new SvgCanvasFiles({
        mode: 'standalone',
        baseDir: path.join(homeDir, 'svg-canvases'),
      });
      const { id } = await store.create();
      const slot = await store.reserveVideo(id, { provider: 'maker', requestId: 'original' });
      const itemId = slot.item.id;
      const attemptId = slot.item.generation!.attemptId!;
      const stopped = await store.cancelVideo(id, itemId);
      const bytes = makeMinimalMp4Bytes();
      const dataBase64 = bytes.toString('base64');
      const upload = async (expectedRevision?: number) => {
        if (kind === 'cli')
          return cli([
            'svg',
            'video',
            'push',
            '--standalone',
            '--canvas-id',
            id,
            '--item-id',
            itemId,
            '--data-base64',
            dataBase64,
            '--mime-type',
            'video/mp4',
            '--json',
            ...(expectedRevision ? ['--expected-revision', String(expectedRevision)] : []),
          ]);
        const pathname = '/api/svg-editor/canvases/' + id + '/videos/upload';
        const binary = kind === 'binary';
        const request = Readable.from([
          binary
            ? bytes
            : Buffer.from(
                JSON.stringify({ itemId, expectedRevision, dataBase64, mimeType: 'video/mp4' })
              ),
        ]) as IncomingMessage;
        request.headers = { 'content-type': binary ? 'video/mp4' : 'application/json' };
        request.url =
          pathname +
          '?itemId=' +
          itemId +
          (expectedRevision ? '&expectedRevision=' + expectedRevision : '');
        const response = { writeHead: jest.fn(), end: jest.fn() };
        expect(
          await handleStandaloneSvgEditorRoute({
            request,
            response: response as unknown as ServerResponse,
            method: 'POST',
            pathname,
          })
        ).toBe(true);
        expect(response.writeHead.mock.calls[0][0]).toBe(expectedRevision ? 409 : 201);
        return JSON.parse(response.end.mock.calls[0][0]);
      };
      expect(await upload(slot.document.revision)).toMatchObject({ code: 'REVISION_CONFLICT' });
      expect((await store.get(id)).revision).toBe(stopped.document.revision);
      const result = await upload();
      expect(result.item).toMatchObject({
        id: itemId,
        status: 'ready',
        videoPath: expect.stringMatching(/.mp4$/),
      });
      expect(result.item.generation.stopWaiting).toBeUndefined();
      expect((await store.readCanvasVideo(id, result.item.videoPath)).content).toEqual(bytes);
      await expect(
        store.pushVideo(id, { itemId, attemptId, bytes: makeMinimalWebmBytes(), allowLocked: true })
      ).rejects.toMatchObject({ code: 'ATTEMPT_MISMATCH' });
      await expect(store.failVideo(id, itemId, 'late', { attemptId })).rejects.toMatchObject({
        code: 'ATTEMPT_MISMATCH',
      });
      const retry = await store.reserveVideo(id, { provider: 'maker', requestId: 'original' });
      expect(retry.reused).toBe(true);
      expect(retry.item.videoPath).toBe(result.item.videoPath);
    }
  );

  test('CLI video receipts support file, Base64, HTTPS, failure and cancellation', async () => {
    const store = new SvgCanvasFiles({
      mode: 'standalone',
      baseDir: path.join(homeDir, 'svg-canvases'),
    });
    const { id } = await store.create();
    const scope = ['--standalone', '--canvas-id', id, '--json'];
    const reserve = () =>
      cli([
        'svg',
        'video',
        'reserve',
        ...scope,
        '--mode',
        'text_to_video',
        '--external-source',
        'mivo',
        '--duration-sec',
        '4',
        '--aspect-ratio',
        '16:9',
      ]);
    const reserved = await reserve();
    expect(reserved).toMatchObject({
      ok: true,
      item: {
        status: 'generating',
        generation: { externalSource: 'mivo', durationSec: 4, ratio: '16:9' },
      },
    });
    expect(await cli(['svg', 'inspect', ...scope])).toMatchObject({
      pendingVideoJobs: [{ itemId: reserved.item.id, externalSource: 'mivo' }],
    });
    const file = path.join(homeDir, 'mivo-out.mp4');
    fs.writeFileSync(file, makeMinimalMp4Bytes());
    expect(
      await cli(reserved.nextAction.args.map((arg: string) => (arg === 'PATH' ? file : arg)))
    ).toMatchObject({
      ok: true,
      item: { id: reserved.item.id, status: 'ready', videoPath: expect.stringMatching(/\.mp4$/) },
    });
    expect(
      await cli([
        'svg',
        'video',
        'push',
        ...scope,
        '--data-base64',
        makeMinimalWebmBytes().toString('base64'),
        '--mime-type',
        'video/webm',
      ])
    ).toMatchObject({
      ok: true,
      item: { status: 'ready', videoPath: expect.stringMatching(/\.webm$/) },
    });
    expect(
      await cli([
        'svg',
        'video',
        'push',
        ...scope,
        '--source-url',
        'http://example.invalid/video.mp4',
      ])
    ).toMatchObject({ ok: false, code: 'INVALID_VIDEO_URL' });
    const download = jest
      .spyOn(videoMedia, 'downloadRemoteVideo')
      .mockResolvedValueOnce(validateVideoBytes(makeMinimalMp4Bytes()));
    try {
      expect(
        await cli([
          'svg',
          'video',
          'push',
          ...scope,
          '--source-url',
          'https://example.invalid/video.mp4',
        ])
      ).toMatchObject({ ok: true, item: { status: 'ready' } });
      expect(download).toHaveBeenCalledWith('https://example.invalid/video.mp4');
    } finally {
      download.mockRestore();
    }
    const failed = await reserve();
    expect(
      await cli(
        failed.failAction.args.map((arg: string) => (arg === 'MESSAGE' ? '外部服务超时' : arg))
      )
    ).toMatchObject({
      ok: true,
      item: { id: failed.item.id, status: 'failed', generation: { error: '外部服务超时' } },
    });
    const canceled = await reserve();
    expect(await cli(canceled.cancelAction.args)).toMatchObject({
      ok: true,
      removedItemId: canceled.item.id,
    });
  });

  test('generateSvgCanvasVideo enforces Maker mode & paid confirmation and creates MCP todo slots', async () => {
    const store = new SvgCanvasFiles({
      mode: 'standalone',
      baseDir: path.join(homeDir, 'svg-editor'),
    });
    const doc = await store.create('视频路由测试');

    const caps = await svgVideoProviders(store, undefined);
    expect(caps.maker.available).toBe(false);
    expect(caps.mcp.available).toBe(true);
    expect(caps.mcp.modes).toContain('text_to_video');

    const mcpRes = await generateSvgCanvasVideo(
      store,
      doc.id,
      {
        prompt: '星际战舰跃迁特效',
        provider: 'mcp',
        mode: 'text_to_video',
        durationSec: 6,
        ratio: '16:9',
        externalSource: 'mivo',
      },
      undefined
    );
    expect(mcpRes.statusCode).toBe(201);
    expect(mcpRes.item.generation?.provider).toBe('mcp');
    expect(mcpRes.item.generation?.mode).toBe('text_to_video');

    await expect(
      generateSvgCanvasVideo(
        store,
        doc.id,
        {
          prompt: '纯文生视频',
          provider: 'maker',
          mode: 'text_to_video',
          confirmedPaid: true,
        },
        undefined
      )
    ).rejects.toThrow();
  });

  test('SVG editor HTML and browser client bundle build cleanly with video UI', () => {
    const html = getSvgEditorPageHtml();
    expect(html).toContain('id="studio-video-gen-btn"');
    expect(html).toContain('.video-card-stage');
    expect(html).toContain('.video-params-grid');
  });
});
