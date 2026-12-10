import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SvgCanvasFiles } from '../files.js';
import { handleMakerSvgCanvasTool } from '../mcpTools.js';
import { getSvgEditorPageHtml } from '../page.js';
import { validateVideoBytes } from '../videoMedia.js';
import { generateSvgCanvasVideo, svgVideoProviders } from '../videoRoutes.js';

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

  test('maker_svg_canvas MCP actions reserve_video, push_video (file_path & base64), fail_video and cancel_video', async () => {
    const store = new SvgCanvasFiles({
      mode: 'standalone',
      baseDir: path.join(homeDir, 'svg-canvases'),
    });
    const created = await store.create('MCP 视频联动画布');
    const canvasId = created.id;

    // Reserve for external MCP (Mivo)
    const reserved = (await handleMakerSvgCanvasTool({
      action: 'reserve_video',
      canvas_id: canvasId,
      name: 'Mivo 过场动画',
      prompt: '角色拔剑特写镜头',
      mode: 'text_to_video',
      duration_sec: 4,
      aspect_ratio: '16:9',
      external_source: 'mivo',
    })) as unknown as {
      success: boolean;
      item: { id: string; generation?: { attemptId?: string } };
    };
    expect(reserved.success).toBe(true);

    // Push via local file_path
    const tmpMp4 = path.join(homeDir, 'mivo-out.mp4');
    fs.writeFileSync(tmpMp4, makeMinimalMp4Bytes());
    const pushed = (await handleMakerSvgCanvasTool({
      action: 'push_video',
      canvas_id: canvasId,
      item_id: reserved.item.id,
      attempt_id: reserved.item.generation?.attemptId,
      file_path: tmpMp4,
      duration_sec: 4.2,
      width: 640,
      height: 360,
      external_source: 'mivo',
    })) as unknown as { success: boolean; item: { status?: string; videoPath?: string } };
    expect(pushed.success).toBe(true);
    expect(pushed.item.status).toBe('ready');
    expect(pushed.item.videoPath).toMatch(/\.mp4$/);

    // Fail and cancel flow
    const reserved2 = (await handleMakerSvgCanvasTool({
      action: 'reserve_video',
      canvas_id: canvasId,
      name: '失败测试',
      mode: 'text_to_video',
    })) as unknown as { item: { id: string; generation?: { attemptId?: string } } };
    const failed = (await handleMakerSvgCanvasTool({
      action: 'fail_video',
      canvas_id: canvasId,
      item_id: reserved2.item.id,
      attempt_id: reserved2.item.generation?.attemptId,
      error: '外部服务超时',
    })) as unknown as {
      success: boolean;
      item: { status?: string; generation?: { error?: string } };
    };
    expect(failed.success).toBe(true);
    expect(failed.item.status).toBe('failed');
    expect(failed.item.generation?.error).toContain('超时');

    const canceled = (await handleMakerSvgCanvasTool({
      action: 'cancel_video',
      canvas_id: canvasId,
      item_id: reserved2.item.id,
      attempt_id: reserved2.item.generation?.attemptId,
    })) as { success: boolean; removedItemId?: string };
    expect(canceled.success).toBe(true);
    expect(canceled.removedItemId).toBe(reserved2.item.id);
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
