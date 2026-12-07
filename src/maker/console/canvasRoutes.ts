import { LOCAL_CANVAS_AUDIO_ENABLED } from '../canvas/audioAvailability.js';
import { readCanvasMedia } from './canvasMedia.js';
import { canvasImagePreview } from './canvasImagePreview.js';
import { canvasImageModels } from './canvasImageModels.js';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { CANVAS_JSON_LIMIT, CanvasStoreError } from '../canvas/model.js';
import { MakerCanvasFiles } from '../canvas/files.js';
import { TEMPLATE_ARCHIVE_LIMIT } from '../canvas/templateArchive.js';
import { readBuiltinTemplateModel } from '../canvas/templateModelPreview.js';
import type { CanvasAutomationBridge } from '../canvas/automationBridge.js';
import { ConsoleError } from './types.js';
import type { ConsoleProjects } from './projects.js';
import { CanvasGenerationService } from './canvasGeneration.js';
import { CanvasModelService } from './canvasModels.js';
import { CanvasRecognitionService } from './canvasRecognition.js';
import { CanvasAudioService, SEED_AUDIO_PRESET_VOICES } from './canvasAudio.js';
import type { MakerRemoteProxyManager } from '../server/remoteProxyManager.js';
import {
  formatMakerPythonEnvironmentStatus,
  setupMakerPythonEnvironmentAsync,
} from '../system/python.js';

const DELIVERY_CODES = new Set([
  'ASSEMBLY_BUSY',
  'ASSETS_UNCONFIRMED',
  'BUNDLE_INCOMPLETE',
  'NON_PNG_SOURCE',
  'ART_TEXT_UNMAPPED',
  'ART_TEXT_ASSET_MISSING',
  'ARCHIVE_MISMATCH',
  'ARCHIVE_INCOMPLETE',
]);

/** Base64 of a ≤20 MiB PNG; only art-text prelayout and assembly send it. */
const DESIGN_PNG_BODY = 28 * 1024 * 1024;
const PNG_MAGIC = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

/**
 * PNG pixels of a JPEG/WebP design, converted by the canvas and sent inline so the project
 * never keeps a second copy of the design. Size is checked again where it is used.
 */
function designPngBytes(value: unknown): Buffer | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(value))
    throw new ConsoleError('designPng 必须是 base64 编码的 PNG。');
  const bytes = Buffer.from(value, 'base64');
  if (bytes.length > 20 * 1024 * 1024 || !bytes.subarray(0, 8).equals(PNG_MAGIC))
    throw new ConsoleError('designPng 不是 20 MiB 以内的 PNG。');
  return bytes;
}

async function readBytes(
  request: IncomingMessage,
  limit: number,
  tooLarge = 'Request body is too large.'
): Promise<Buffer> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw new ConsoleError(tooLarge, 413);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function send(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(value));
}

function stringList(value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string'))
    throw new ConsoleError('参考图列表无效。');
  return value;
}

export async function handleCanvasProjectRoute(options: {
  request: IncomingMessage;
  response: ServerResponse;
  method: string;
  suffix: string | undefined;
  searchParams: URLSearchParams;
  key: string;
  registry: ConsoleProjects;
  remoteProxyManager?: MakerRemoteProxyManager;
  automation?: CanvasAutomationBridge;
}): Promise<boolean> {
  const { request, response, method, suffix, searchParams, key, registry } = options;
  if (!suffix || (!suffix.startsWith('canvases') && suffix !== 'canvas-media')) return false;
  const project = registry.resolve(key);
  const files = new MakerCanvasFiles(project.path);
  try {
    if (suffix === 'canvases/media-version' && method === 'GET') {
      const media = await files.loadMedia(searchParams.get('path') || '');
      const { version } = await readCanvasMedia(media.file);
      response.setHeader('Cache-Control', 'no-store');
      send(response, 200, { version });
      return true;
    }
    if (suffix === 'canvases/image-info' && method === 'GET') {
      const assetPath = searchParams.get('path') || '';
      await files.loadMedia(assetPath);
      send(response, 200, files.imageInfo(assetPath) || null);
      return true;
    }
    const delivery = suffix.match(/^canvases\/([0-9a-f-]{36})\/ui-delivery$/i);
    if (delivery && (method === 'GET' || method === 'POST')) {
      // Loaded on demand: the assembly library is an ES module shared with the Skill CLI.
      const { UiDeliveryService } = await import('../canvas/uiDelivery.js');
      const service = new UiDeliveryService(project.path);
      if (method === 'GET') {
        send(response, 200, await service.status(delivery[1], searchParams.get('nodeId') || ''));
      } else {
        const body = JSON.parse(
          (await readBytes(request, 4096 + DESIGN_PNG_BODY)).toString('utf8') || '{}'
        ) as {
          nodeId?: unknown;
          newVersion?: unknown;
          source?: unknown;
          designPng?: unknown;
        };
        if (typeof body.nodeId !== 'string') throw new ConsoleError('缺少资源包卡片标识。');
        if (body.newVersion !== undefined && typeof body.newVersion !== 'boolean')
          throw new ConsoleError('newVersion 必须是布尔值。');
        if (body.source !== undefined && body.source !== 'cli' && body.source !== 'canvas')
          throw new ConsoleError('source 只能是 cli 或 canvas。');
        const designPng = designPngBytes(body.designPng);
        send(
          response,
          200,
          await service.assemble(delivery[1], body.nodeId, {
            newVersion: body.newVersion === true,
            source: body.source === 'cli' ? 'cli' : 'canvas',
            ...(designPng ? { designPng } : {}),
          })
        );
      }
      return true;
    }
    if (suffix === 'canvases/python/setup' && method === 'POST') {
      // Explicit user action; downloads the shared Maker Python runtime when it is missing.
      const result = await setupMakerPythonEnvironmentAsync();
      send(response, 200, {
        ready: result.environment.ready,
        ...(result.environment.ready
          ? {}
          : { message: formatMakerPythonEnvironmentStatus(result.environment) }),
      });
      return true;
    }
    if (suffix === 'canvases/recognition-models' && method === 'GET') {
      send(response, 200, await new CanvasRecognitionService(project.path).modelsForDisplay());
      return true;
    }
    const recognition = suffix.match(
      new RegExp('^canvases/([0-9a-f-]{36})/recognition(?:/([0-9a-f-]{36}))?$', 'i')
    );
    if (recognition) {
      await files.load(recognition[1]);
      const service = new CanvasRecognitionService(project.path);
      if (method === 'GET' && recognition[2])
        send(response, 200, await service.refresh(recognition[1], recognition[2]));
      else if (method === 'POST' && !recognition[2]) {
        const input = JSON.parse((await readBytes(request, 4096)).toString('utf8'));
        if (input.allowPaid !== true)
          throw new ConsoleError('识图请求缺少执行确认参数 allowPaid。');
        send(response, 200, await service.run(recognition[1], input));
      } else throw new ConsoleError('Unknown recognition route.', 404);
      return true;
    }
    if (suffix.startsWith('canvases/automation/')) {
      if (!options.automation) throw new ConsoleError('画布 CLI 桥接未启动。', 503);
      const action = suffix.slice('canvases/automation/'.length);
      if (action === 'sessions') {
        if (method === 'GET') send(response, 200, options.automation.listSessions(key));
        else if (method === 'POST') {
          const body = JSON.parse((await readBytes(request, 1024)).toString('utf8'));
          send(response, 200, options.automation.recordSession(key, body?.sessionId));
        } else throw new ConsoleError('Unknown canvas session method.', 405);
        return true;
      }
      const exported = action.match(/^exports\/([a-zA-Z0-9-]{1,80})$/);
      if (exported) {
        if (method === 'POST') {
          const pageId = searchParams.get('pageId') || '';
          options.automation.checkExport(key, exported[1], pageId);
          options.automation.saveExport(
            key,
            exported[1],
            pageId,
            await readBytes(request, 128 * 1024 * 1024)
          );
          send(response, 200, { ok: true });
        } else if (method === 'GET') {
          const bytes = options.automation.readExport(key, exported[1]);
          response.writeHead(200, {
            'Content-Type': 'application/octet-stream',
            'Content-Length': bytes.length,
            'X-Content-Type-Options': 'nosniff',
          });
          response.end(bytes);
        } else if (method === 'DELETE') {
          options.automation.releaseExport(key, exported[1]);
          send(response, 200, { ok: true });
        } else throw new ConsoleError('Unknown canvas export route.', 404);
        return true;
      }
      if (method === 'GET' && action === 'pages') send(response, 200, options.automation.list(key));
      else if (method === 'GET' && action === 'status')
        send(response, 200, options.automation.status(key, searchParams.get('id') || ''));
      else if (method === 'POST' && (action === 'submit' || action === 'exchange')) {
        const body = JSON.parse(
          (await readBytes(request, action === 'exchange' ? 4 * 1024 * 1024 : 128 * 1024)).toString(
            'utf8'
          )
        );
        send(
          response,
          200,
          action === 'submit'
            ? options.automation.submit(key, body)
            : options.automation.exchange(key, body)
        );
      } else throw new ConsoleError('Unknown canvas automation route.', 404);
      return true;
    }
    if (suffix === 'canvases/image-models' && method === 'GET') {
      if (!options.remoteProxyManager) throw new ConsoleError('画布生成能力尚未就绪。', 503);
      const tool = searchParams.get('tool');
      if (tool !== 'generate_image' && tool !== 'edit_image')
        throw new ConsoleError('图片操作无效。');
      send(response, 200, await canvasImageModels(project.path, options.remoteProxyManager, tool));
      return true;
    }
    if (suffix === 'canvases/video-history' && method === 'GET') {
      if (!options.remoteProxyManager) throw new ConsoleError('画布生成能力尚未就绪。', 503);
      send(
        response,
        200,
        new CanvasGenerationService(project.path, options.remoteProxyManager).history(
          Number(searchParams.get('offset') ?? 0),
          Number(searchParams.get('limit') ?? 30)
        )
      );
      return true;
    }
    if (suffix === 'canvases/templates' && method === 'GET') {
      send(
        response,
        200,
        await files.listTemplatePage(
          Number(searchParams.get('page') || 1),
          searchParams.get('q') || '',
          searchParams.get('category') || ''
        )
      );
      return true;
    }
    if (suffix === 'canvases/templates/import' && method === 'POST') {
      send(
        response,
        201,
        await files.importTemplate(await readBytes(request, TEMPLATE_ARCHIVE_LIMIT))
      );
      return true;
    }
    const exportedTemplate = suffix.match(/^canvases\/templates\/([0-9a-f-]{36})\/export$/i);
    if (exportedTemplate && method === 'GET') {
      const bytes = await files.exportTemplate(
        exportedTemplate[1],
        Number(searchParams.get('revision'))
      );
      response.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Length': bytes.length,
        'X-Content-Type-Options': 'nosniff',
      });
      response.end(bytes);
      return true;
    }
    const template = suffix.match(/^canvases\/templates\/([0-9a-f-]{36})$/i);
    const previewImage = suffix.match(/^canvases\/templates\/([0-9a-f-]{36})\/preview-image$/i);
    if (previewImage && method === 'GET') {
      const result = await files.readTemplatePreviewImage(
        previewImage[1],
        Number(searchParams.get('revision')),
        searchParams.get('node') || '',
        searchParams.has('item') ? Number(searchParams.get('item')) : undefined
      );
      response.writeHead(200, {
        'Content-Type': result.type,
        'Content-Length': result.bytes.length,
        'X-Content-Type-Options': 'nosniff',
      });
      response.end(result.bytes);
      return true;
    }
    const templateModel = suffix.match(/^canvases\/templates\/([0-9a-f-]{36})\/model-preview$/i);
    if (templateModel && method === 'GET') {
      const current = files.getTemplate(templateModel[1]);
      if (current.revision !== Number(searchParams.get('revision')))
        throw new ConsoleError('模板已更新，请刷新列表。', 409);
      const result = await readBuiltinTemplateModel(
        current.id,
        searchParams.get('file'),
        current.modelExample
      );
      response.writeHead(200, {
        'Content-Type': result.type,
        'Content-Length': result.bytes.length,
        'X-Content-Type-Options': 'nosniff',
      });
      response.end(result.bytes);
      return true;
    }
    const preset = suffix.match(/^canvases\/templates\/([0-9a-f-]{36})\/prepare$/i);
    if (preset && method === 'POST') {
      const body = JSON.parse((await readBytes(request, 4096)).toString('utf8'));
      if (!body || typeof body.canvasId !== 'string')
        throw new ConsoleError('请选择添加模板的画布。');
      send(response, 200, await files.prepareTemplate(preset[1], body.canvasId));
      return true;
    }
    const cover = suffix.match(/^canvases\/templates\/([0-9a-f-]{36})\/cover$/i);
    if (cover && (method === 'GET' || method === 'PUT')) {
      const revision = Number(searchParams.get('revision'));
      if (!Number.isSafeInteger(revision) || revision < 1) throw new ConsoleError('模板版本无效。');
      const slot = Number(searchParams.get('slot') || 0);
      if (!Number.isInteger(slot) || slot < 0 || slot > 4) throw new ConsoleError('预览位置无效。');
      if (method === 'GET') {
        const result = await files.readTemplateCover(cover[1], revision, slot);
        response.writeHead(200, {
          'Content-Type': result.type,
          'Content-Length': result.bytes.length,
          'X-Content-Type-Options': 'nosniff',
          'X-Template-Cover-Source': result.source ? '1' : '0',
          ...(result.animation
            ? { 'X-Template-Cover-Animation': JSON.stringify(result.animation) }
            : {}),
        });
        response.end(result.bytes);
      } else {
        files.saveTemplateCover(
          cover[1],
          revision,
          await readBytes(request, 10 * 1024 * 1024),
          slot
        );
        send(response, 200, { ok: true });
      }
      return true;
    }
    if (template && method === 'GET') {
      send(response, 200, files.getTemplate(template[1]));
      return true;
    }
    if (template && (method === 'PUT' || method === 'DELETE')) {
      const body = JSON.parse((await readBytes(request, CANVAS_JSON_LIMIT)).toString('utf8'));
      if (!body || typeof body !== 'object') throw new ConsoleError('模板内容无效。');
      if (method === 'PUT') {
        if (body.id !== template[1]) throw new ConsoleError('模板标识不匹配。');
        send(response, 200, await files.saveTemplate(body));
      } else {
        await files.deleteTemplate(template[1], body.revision);
        send(response, 200, { ok: true });
      }
      return true;
    }
    if (method === 'GET' && suffix === 'canvas-media') {
      const reference = searchParams.get('path') || '';
      const media: { file: string; type: string; bytes?: Buffer } =
        searchParams.get('preview') === '1'
          ? await canvasImagePreview(files).read(reference)
          : await files.loadMedia(reference);
      response.setHeader('Content-Type', media.type);
      response.setHeader('X-Content-Type-Options', 'nosniff');
      response.setHeader('Cache-Control', 'no-store');
      const expected = searchParams.get('version');
      let pinned: Buffer | undefined = media.bytes;
      if (expected) {
        if (!/^[a-f0-9]{64}$/.test(expected)) throw new ConsoleError('素材版本无效。', 400);
        const content = await readCanvasMedia(media.file);
        if (content.version !== expected)
          throw new ConsoleError('素材内容已变化，请刷新素材后重新操作。', 409);
        pinned = content.bytes;
      }
      const size = pinned ? pinned.length : statSync(media.file).size;
      response.setHeader('Accept-Ranges', 'bytes');
      const range = request.headers.range;
      if (range) {
        const match = /^bytes=([0-9]*)-([0-9]*)$/.exec(range);
        const start = match?.[1] ? Number(match[1]) : Math.max(0, size - Number(match?.[2]));
        const end = match?.[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
        if (
          !match ||
          (!match[1] && !match[2]) ||
          !Number.isSafeInteger(start) ||
          !Number.isSafeInteger(end) ||
          start < 0 ||
          start >= size ||
          end < start
        ) {
          response.writeHead(416, { 'Content-Range': 'bytes */' + size });
          response.end();
          return true;
        }
        response.writeHead(206, {
          'Content-Range': 'bytes ' + start + '-' + end + '/' + size,
          'Content-Length': end - start + 1,
        });
        if (pinned) response.end(pinned.subarray(start, end + 1));
        else await pipeline(createReadStream(media.file, { start, end }), response);
      } else {
        response.setHeader('Content-Length', size);
        if (pinned) response.end(pinned);
        else await pipeline(createReadStream(media.file), response);
      }
      return true;
    }
    if (method === 'GET' && suffix === 'canvases') {
      send(response, 200, await files.list());
      return true;
    }
    if (method === 'GET' && suffix === 'canvases/active') {
      send(response, 200, { canvasId: await files.getActiveCanvasId() });
      return true;
    }
    if (method === 'PUT' && suffix === 'canvases/active') {
      const body = JSON.parse((await readBytes(request, 4096)).toString('utf8')) as {
        canvasId?: unknown;
      };
      if (typeof body.canvasId !== 'string') throw new ConsoleError('缺少活动画布标识。');
      await files.setActiveCanvasId(body.canvasId);
      send(response, 200, { ok: true });
      return true;
    }
    if (method === 'POST' && suffix === 'canvases') {
      const body = JSON.parse((await readBytes(request, 16_384)).toString('utf8') || '{}') as {
        title?: string;
        template?: 'starter' | 'empty' | 'sequence';
      };
      if (
        body.template !== undefined &&
        !['starter', 'empty', 'sequence'].includes(body.template)
      ) {
        throw new ConsoleError('画布模板无效。');
      }
      send(
        response,
        201,
        await files.create(
          typeof body.title === 'string' ? body.title : undefined,
          body.template || 'empty'
        )
      );
      return true;
    }
    const generationList = suffix.match(/^canvases\/([0-9a-f-]{36})\/generation$/i);
    const models = suffix.match(/^canvases\/([0-9a-f-]{36})\/models$/i);
    const modelPreview = suffix.match(/^canvases\/([0-9a-f-]{36})\/models\/preview$/i);
    if (modelPreview && method === 'GET') {
      const service = new CanvasModelService(project.path);
      const nodeId = searchParams.get('nodeId') || '';
      if (searchParams.has('file')) {
        const file = await service.previewFile(
          modelPreview[1],
          nodeId,
          searchParams.get('attemptId') || '',
          searchParams.get('file') || ''
        );
        response.writeHead(200, { 'Content-Type': file.mime, 'Content-Length': file.bytes.length });
        response.end(file.bytes);
      } else {
        const { directory: _directory, ...manifest } = await service.preview(
          modelPreview[1],
          nodeId
        );
        send(response, 200, manifest);
      }
      return true;
    }
    const modelExport = suffix.match(/^canvases\/([0-9a-f-]{36})\/models\/export$/i);
    if (modelExport && method === 'GET') {
      const bytes = await new CanvasModelService(project.path).export(
        modelExport[1],
        searchParams.get('nodeId') || ''
      );
      response.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Length': bytes.length,
        'X-Content-Type-Options': 'nosniff',
      });
      response.end(bytes);
      return true;
    }
    if (models && (method === 'GET' || method === 'POST')) {
      const service = new CanvasModelService(project.path, options.remoteProxyManager);
      if (method === 'GET') send(response, 200, service.list(models[1]));
      else {
        if (!options.remoteProxyManager) throw new ConsoleError('模型生成能力尚未就绪。', 503);
        const body = JSON.parse((await readBytes(request, 4096)).toString('utf8'));
        if (
          !body ||
          typeof body !== 'object' ||
          Array.isArray(body) ||
          Object.keys(body).some(
            (field) => !['nodeId', 'action', 'revision', 'reviewId'].includes(field)
          )
        )
          throw new ConsoleError('模型操作参数无效。');
        send(response, 200, await service.execute(models[1], body));
      }
      return true;
    }
    if (generationList && method === 'GET') {
      if (!options.remoteProxyManager) throw new ConsoleError('画布生成能力尚未就绪。', 503);
      const service = new CanvasGenerationService(project.path, options.remoteProxyManager);
      send(response, 200, service.list(generationList[1]));
      return true;
    }
    const generationImage = suffix.match(/^canvases\/([0-9a-f-]{36})\/generation\/image$/i);
    if (generationImage && method === 'POST') {
      if (!options.remoteProxyManager) throw new ConsoleError('画布生成能力尚未就绪。', 503);
      const body = JSON.parse(
        (await readBytes(request, 64 * 1024 + DESIGN_PNG_BODY)).toString('utf8') || '{}'
      ) as Record<string, unknown>;
      if (typeof body.prompt !== 'string' || !body.prompt.trim())
        throw new ConsoleError('缺少图片生成提示词。');
      const designPng = designPngBytes(body.designPng);
      if (
        body.cutoutColor !== undefined &&
        !['#FF00FF', '#00FF00', 'transparent'].includes(String(body.cutoutColor))
      )
        throw new ConsoleError('抠图底色无效。');
      const attempt = await new CanvasGenerationService(
        project.path,
        options.remoteProxyManager
      ).generateImage({
        canvasId: generationImage[1],
        prompt: body.prompt,
        cutoutColor: body.cutoutColor as '#FF00FF' | '#00FF00' | 'transparent' | undefined,
        name: typeof body.name === 'string' ? body.name : undefined,
        targetSize: typeof body.targetSize === 'string' ? body.targetSize : undefined,
        aspectRatio: typeof body.aspectRatio === 'string' ? body.aspectRatio : undefined,
        provider: body.provider,
        model: typeof body.model === 'string' ? body.model : undefined,
        resolution: typeof body.resolution === 'string' ? body.resolution : undefined,
        operation:
          body.operation === 'generate' ||
          body.operation === 'variant' ||
          body.operation === 'outpaint'
            ? body.operation
            : undefined,
        sourceImagePath:
          typeof body.sourceImagePath === 'string' ? body.sourceImagePath : undefined,
        referenceImagePaths: stringList(body.referenceImagePaths),
        sourceImageId: typeof body.sourceImageId === 'string' ? body.sourceImageId : undefined,
        sourceImagePaths:
          body.sourceImagePaths === undefined
            ? undefined
            : Array.isArray(body.sourceImagePaths) &&
                body.sourceImagePaths.every((value) => typeof value === 'string')
              ? body.sourceImagePaths
              : (() => {
                  throw new ConsoleError('图片来源素材列表无效。');
                })(),
        sourceImageIds:
          body.sourceImageIds === undefined
            ? undefined
            : Array.isArray(body.sourceImageIds) &&
                body.sourceImageIds.every((value) => typeof value === 'string')
              ? body.sourceImageIds
              : (() => {
                  throw new ConsoleError('图片来源节点列表无效。');
                })(),
        targetNodeId: typeof body.targetNodeId === 'string' ? body.targetNodeId : undefined,
        designPng,
      });
      send(response, 200, attempt);
      return true;
    }
    const generationVideo = suffix.match(/^canvases\/([0-9a-f-]{36})\/generation\/video$/i);
    if (generationVideo && method === 'POST') {
      if (!options.remoteProxyManager) throw new ConsoleError('画布生成能力尚未就绪。', 503);
      const controller = new AbortController();
      const onClose = () => {
        if (!response.writableEnded) controller.abort();
      };
      response.once('close', onClose);
      if (response.destroyed) onClose();
      try {
        const body = JSON.parse(
          (await readBytes(request, 64 * 1024)).toString('utf8') || '{}'
        ) as Record<string, unknown>;
        if (typeof body.prompt !== 'string' || !body.prompt.trim())
          throw new ConsoleError('缺少视频生成提示词。');
        if (typeof body.sourceImagePath !== 'string') throw new ConsoleError('缺少视频来源图片。');
        const attempt = await new CanvasGenerationService(
          project.path,
          options.remoteProxyManager
        ).createVideo(
          {
            canvasId: generationVideo[1],
            prompt: body.prompt,
            sourceImagePath: body.sourceImagePath,
            sourceImageId: typeof body.sourceImageId === 'string' ? body.sourceImageId : undefined,
            targetNodeId: typeof body.targetNodeId === 'string' ? body.targetNodeId : undefined,
            duration: typeof body.duration === 'number' ? body.duration : undefined,
            model: typeof body.model === 'string' ? body.model : undefined,
            resolution: typeof body.resolution === 'string' ? body.resolution : undefined,
            ratio: typeof body.ratio === 'string' ? body.ratio : undefined,
            userConfirmed: body.userConfirmed === true,
            sourceImagePaths: stringList(body.sourceImagePaths),
            sourceImageIds: stringList(body.sourceImageIds),
            referenceImagePaths: stringList(body.referenceImagePaths),
            mode: typeof body.mode === 'string' ? body.mode : undefined,
          },
          controller.signal
        );
        if (!controller.signal.aborted) send(response, 200, attempt);
        return true;
      } catch (error) {
        if (controller.signal.aborted && response.destroyed) return true;
        throw error;
      } finally {
        response.removeListener('close', onClose);
      }
    }
    const generationAction = suffix.match(
      /^canvases\/([0-9a-f-]{36})\/generation\/([0-9a-f-]{36})\/(query|retry|cancel)$/i
    );
    if (generationAction && method === 'POST') {
      if (!options.remoteProxyManager) throw new ConsoleError('画布生成能力尚未就绪。', 503);
      const service = new CanvasGenerationService(project.path, options.remoteProxyManager);
      const action = generationAction[3].toLowerCase();
      const controller = action === 'retry' ? new AbortController() : undefined;
      const onClose = () => {
        if (!response.writableEnded) controller?.abort();
      };
      if (controller) {
        response.once('close', onClose);
        if (response.destroyed) onClose();
      }
      try {
        const attempt =
          action === 'query'
            ? await service.queryVideo(generationAction[2], generationAction[1])
            : action === 'retry'
              ? await service.retry(generationAction[2], generationAction[1], controller?.signal)
              : service.cancel(generationAction[2], generationAction[1]);
        if (!controller?.signal.aborted) send(response, 200, attempt);
        return true;
      } catch (error) {
        if (controller?.signal.aborted && response.destroyed) return true;
        throw error;
      } finally {
        if (controller) response.removeListener('close', onClose);
      }
    }
    const one = suffix.match(/^canvases\/([0-9a-f-]{36})$/i);
    if (one && method === 'GET') {
      send(response, 200, await files.load(one[1]));
      return true;
    }
    if (one && method === 'PUT') {
      // baseLayout repeats the previous content for the revision check. The stored
      // document is still capped by CANVAS_JSON_LIMIT after that field is removed.
      const input = JSON.parse(
        (
          await readBytes(
            request,
            CANVAS_JSON_LIMIT * 4,
            '画布保存请求过大，未保存。请把部分分组复制到新画布后删除，再保存。'
          )
        ).toString('utf8')
      );
      if (!input || typeof input !== 'object' || typeof input.revision !== 'number') {
        throw new ConsoleError('缺少画布 revision。');
      }
      send(response, 200, await files.save(one[1], input, input.revision));
      return true;
    }
    const image = suffix.match(/^canvases\/([0-9a-f-]{36})\/(images|resource-images)$/i);
    if (image && method === 'POST') {
      await files.load(image[1]);
      const saved = await files.importImage(
        await readBytes(request, 20 * 1024 * 1024),
        image[2] === 'resource-images' ? image[1] : undefined
      );
      send(response, 201, saved);
      return true;
    }
    const video = suffix.match(/^canvases\/([0-9a-f-]{36})\/videos$/i);
    if (video && method === 'POST') {
      await files.load(video[1]);
      const contentType =
        typeof request.headers['content-type'] === 'string' ? request.headers['content-type'] : '';
      const saved = await files.importVideo(
        video[1],
        await readBytes(request, 100 * 1024 * 1024),
        contentType
      );
      send(response, 201, saved);
      return true;
    }
    const audioRoute = suffix.match(
      /^canvases\/([0-9a-f-]{36})\/audio\/(import|probe|analyze-segments|apply-edit|generate|separate|register-voice|delete-voice|preset-voices|export|request-status)$/i
    );
    if (audioRoute && method === 'POST') {
      if (!LOCAL_CANVAS_AUDIO_ENABLED) throw new ConsoleError('当前版本已禁用画布音频卡。', 403);
      const canvasId = audioRoute[1];
      const action = audioRoute[2].toLowerCase();
      await files.load(canvasId);
      const service = new CanvasAudioService(files);
      if (action === 'import') {
        const contentType =
          typeof request.headers['content-type'] === 'string'
            ? request.headers['content-type']
            : 'audio/mpeg';
        const saved = await service.importAudioBytes(
          canvasId,
          await readBytes(request, 50 * 1024 * 1024),
          contentType
        );
        send(response, 201, saved);
        return true;
      }
      if (action === 'preset-voices') {
        send(response, 200, { presets: SEED_AUDIO_PRESET_VOICES });
        return true;
      }
      const body = JSON.parse(
        (await readBytes(request, 2 * 1024 * 1024)).toString('utf8') || '{}'
      ) as Record<string, unknown>;
      if (action === 'probe') {
        if (typeof body.assetPath !== 'string') throw new ConsoleError('缺少音频路径。');
        send(response, 200, await service.probe(body.assetPath));
        return true;
      }
      if (action === 'analyze-segments') {
        if (typeof body.assetPath !== 'string') throw new ConsoleError('缺少音频路径。');
        send(
          response,
          200,
          await service.analyzeSegments({
            assetPath: body.assetPath,
            title: typeof body.title === 'string' ? body.title : undefined,
            prompt: typeof body.prompt === 'string' ? body.prompt : undefined,
            srt: typeof body.srt === 'string' ? body.srt : undefined,
            category: typeof body.category === 'string' ? body.category : undefined,
            semantic: body.semantic === true,
          })
        );
        return true;
      }
      if (action === 'apply-edit') {
        if (typeof body.assetPath !== 'string') throw new ConsoleError('缺少音频路径。');
        send(
          response,
          200,
          await service.applyEdit(canvasId, {
            assetPath: body.assetPath,
            edit: (body.edit as Record<string, unknown>) || {},
            segments: Array.isArray(body.segments) ? body.segments : undefined,
            words: Array.isArray(body.words) ? body.words : undefined,
            srt: typeof body.srt === 'string' ? body.srt : undefined,
            sourceSrt: typeof body.sourceSrt === 'string' ? body.sourceSrt : undefined,
          })
        );
        return true;
      }
      if (action === 'request-status') {
        send(response, 200, {
          record: files.readAudioReceipt(canvasId, body.nodeId, body.operation) || null,
        });
        return true;
      }
      if (action === 'generate' || action === 'separate') {
        const run = async () => {
          if (action === 'generate') {
            const result = await service.generate(
              canvasId,
              body as Parameters<CanvasAudioService['generate']>[1]
            );
            return {
              ...result,
              draft: {
                mode: body.mode,
                prompt: body.prompt,
                category: body.category,
                targetLanguage: body.targetLanguage,
              },
            };
          }
          if (typeof body.assetPath !== 'string') throw new ConsoleError('缺少音频路径。');
          return service.separate(canvasId, {
            assetPath: body.assetPath,
            prompt: typeof body.prompt === 'string' ? body.prompt : undefined,
          });
        };
        // Legacy programmatic callers submit without a card. Canvas UI always binds a receipt.
        const result =
          body.nodeId === undefined
            ? await run()
            : await files.recordAudioRequest(canvasId, body.nodeId, action, body.previousId, run);
        send(response, 200, result);
        return true;
      }
      if (action === 'register-voice') {
        if (typeof body.assetPath !== 'string') throw new ConsoleError('缺少参考音频路径。');
        send(response, 200, await service.registerVoice(body.assetPath));
        return true;
      }
      if (action === 'delete-voice') {
        if (typeof body.fileId !== 'string') throw new ConsoleError('缺少音色 fileId。');
        send(response, 200, await service.deleteVoice(body.fileId));
        return true;
      }
      if (action === 'export') {
        send(
          response,
          200,
          await service.exportToProject(
            body as Parameters<CanvasAudioService['exportToProject']>[0]
          )
        );
        return true;
      }
    }
    throw new ConsoleError('Not found.', 404);
  } catch (error) {
    if (
      error instanceof Error &&
      (error as { code?: string }).code === 'CANVAS_IMAGE_NOT_SUBMITTED'
    ) {
      send(response, error instanceof ConsoleError ? error.status : 400, {
        code: 'CANVAS_IMAGE_NOT_SUBMITTED',
        executionState: 'not_executed',
        error: error.message,
      });
      return true;
    }
    if ((error as { code?: string }).code === 'CANVAS_PAGE_EXPIRED') {
      send(response, 409, { code: 'CANVAS_PAGE_EXPIRED', error: (error as Error).message });
      return true;
    }
    if (error instanceof CanvasStoreError && DELIVERY_CODES.has(error.code)) {
      send(response, error.status, { code: error.code, error: error.message });
      return true;
    }
    if (error instanceof CanvasStoreError) {
      throw new ConsoleError(error.message, error.status);
    }
    throw error;
  }
}
