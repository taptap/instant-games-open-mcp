import { canvasImageModels, canvasImageProviderIdentity } from './canvasImageModels.js';
import { canvasImageTool } from '../../../packages/maker-canvas/src/features/imageModels.js';
import { matchesCutoutTargetVersion } from '../../../packages/maker-canvas/src/features/localImageResult.js';
import type { CanvasGenerationAttempt } from '../../../packages/maker-canvas/src/contracts.js';
export type {
  CanvasGenerationKind,
  CanvasGenerationStatus,
  CanvasGenerationAttempt,
} from '../../../packages/maker-canvas/src/contracts.js';
import fs from 'node:fs';
// @ts-expect-error pngjs does not ship declarations.
import pngjs from 'pngjs';
import { assertUiAtlasSources, prepareUiAtlasReference } from './uiAtlasPrelayout.js';
import { generationProvider } from './visionSettings.js';
import { generateCustomImage, ImageApiResponseError, readImageResponse } from './customImageApi.js';
import { selectedUiAtlasPlan, uiAtlasOrderPrompt } from '../canvas/uiAssetBindings.js';
import { validateFramePairVideo } from '../canvas/framePair.js';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { selectedUiRecognition, uiRecognitionSource } from '../canvas/uiRecognition.js';
import {
  canvasOriginalImage,
  preservesUiDesignPixels,
  imageRatioInfo,
  resolveImageSize,
  imageResultWarning,
} from '../canvas/imageSizing.js';
import { callRemoteProxyTool } from '../server/mcp.js';
import {
  type RemoteProxyExecutionState,
  RemoteProxyToolCallError,
  RemoteProxyToolResultError,
  getRemoteProxyExecutionState,
} from '../server/proxyAssets.js';
import type { MakerRemoteProxyManager } from '../server/remoteProxyManager.js';
import { MakerCanvasFiles } from '../canvas/files.js';
import { snapshotCanvasSource, isCanvasNodeStale } from '../canvas/dependencies.js';
import { ConsoleError } from './types.js';
import { videoTaskTiming } from '../canvas/videoTaskTiming.js';
import {
  acquireVideoSubmission,
  releaseVideoSubmission,
  unfinishedVideo,
  type CanvasVideoBusy,
} from './canvasVideoGate.js';

const videoOperations = new Set<string>();
const imageRecoveries = new Set<string>();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringField(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function blackPortraitFrame(files: MakerCanvasFiles, source: string): string {
  const media = files.readMedia(source);
  const size = files.imageInfo(source);
  if (
    media.type !== 'image/png' ||
    !size ||
    size.width * size.height > 4096 * 4096 ||
    fs.statSync(media.file).size > 30 * 1024 * 1024
  )
    throw new Error('立绘视频首帧需要透明 PNG（最多 4096 × 4096 的像素总量、30 MiB）。');
  const image = pngjs.PNG.sync.read(fs.readFileSync(media.file));
  // A pinhole in an opaque sheet (or a few specks on a blank sheet) isn't a portrait matte.
  const minimumPixels = Math.ceil(image.width * image.height * 0.01);
  let clearPixels = 0;
  let subjectPixels = 0;
  for (let offset = 3; offset < image.data.length; offset += 4) {
    const alpha = image.data[offset];
    if (alpha === 0) clearPixels++;
    if (alpha >= 128) subjectPixels++;
    if (clearPixels >= minimumPixels && subjectPixels >= minimumPixels) break;
  }
  if (clearPixels < minimumPixels || subjectPixels < minimumPixels)
    throw new Error('首图缺少透明背景或可见主体，请更换带真实 Alpha 的角色立绘后再生成视频。');
  const bytes = pngjs.PNG.sync.write(image, {
    colorType: 2,
    bgColor: { red: 0, green: 0, blue: 0 },
  });
  if (bytes.length > 30 * 1024 * 1024) throw new Error('黑底视频首帧超过 30 MiB，请缩小首图。');
  return 'data:image/png;base64,' + bytes.toString('base64');
}

function returnedCredits(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function videoTaskError(payload: Record<string, unknown>): string | undefined {
  return (
    stringField(payload.error) ||
    (isRecord(payload.error) ? stringField(payload.error.message) : undefined) ||
    (payload.status === 'failed'
      ? stringField(payload.agent_instruction) || '视频生成失败。'
      : undefined)
  );
}

function resultPayload(result: unknown): Record<string, unknown> {
  if (!isRecord(result)) return {};
  const response = result as { structuredContent?: unknown; content?: unknown };
  const structured = response.structuredContent;
  if (isRecord(structured)) return structured;
  for (const item of Array.isArray(response.content) ? response.content : []) {
    if (!isRecord(item) || item.type !== 'text' || typeof item.text !== 'string') continue;
    try {
      const parsed = JSON.parse(item.text);
      if (isRecord(parsed)) return parsed;
    } catch {
      continue;
    }
  }
  return {};
}

function executionError(error: unknown): {
  message: string;
  state?: RemoteProxyExecutionState;
} {
  if (error instanceof RemoteProxyToolCallError)
    return { message: error.message, state: error.executionState };
  if (error instanceof RemoteProxyToolResultError)
    return {
      message: error.message,
      state: getRemoteProxyExecutionState(error.result) ?? 'unknown',
    };
  return { message: error instanceof Error ? error.message : String(error) };
}

export class CanvasGenerationService {
  private readonly attemptsDir: string;

  constructor(
    private readonly projectRoot: string,
    private readonly remoteProxyManager: MakerRemoteProxyManager
  ) {
    this.attemptsDir = path.join(projectRoot, '.maker', 'canvases', 'attempts');
  }

  async generateImage(options: {
    canvasId: string;
    prompt: string;
    cutoutColor?: '#FF00FF' | '#00FF00' | 'transparent';
    name?: string;
    targetSize?: string;
    aspectRatio?: string;
    provider?: unknown;
    model?: string;
    resolution?: string;
    operation?: 'generate' | 'variant' | 'outpaint';
    sourceImagePath?: string;
    sourceImageId?: string;
    sourceImagePaths?: string[];
    sourceImageIds?: string[];
    referenceImagePaths?: string[];
    targetNodeId?: string;
    cutoutTargetVersion?: string;
    /** In-memory PNG of a non-PNG design; used only by the local art-text prelayout. */
    designPng?: Buffer;
  }): Promise<CanvasGenerationAttempt> {
    let attemptCreated = false;
    try {
      const provider = generationProvider();
      const files = new MakerCanvasFiles(this.projectRoot);
      if (
        options.cutoutColor !== undefined &&
        !['#FF00FF', '#00FF00', 'transparent'].includes(options.cutoutColor)
      )
        throw new Error('抠图底色无效。');
      await files.assertWritableForGeneration();
      const document = await files.load(options.canvasId);
      const localPrelayout = document.nodes.some(
        (node) => node.id === options.targetNodeId && node.uiAtlasPrelayout
      );
      const sourceImagePaths = options.sourceImagePaths?.length
        ? options.sourceImagePaths
        : options.sourceImagePath
          ? [options.sourceImagePath]
          : [];
      const sourceImageIds = options.sourceImageIds?.length
        ? options.sourceImageIds
        : options.sourceImageId
          ? [options.sourceImageId]
          : [];
      const operation = options.operation || (sourceImagePaths.length ? 'variant' : 'generate');
      if (operation !== 'generate' && sourceImagePaths.length === 0) {
        throw new Error('图片变体或扩展画面必须提供来源图片。');
      }
      const referenceImagePaths = options.referenceImagePaths || [];
      if (sourceImagePaths.length + referenceImagePaths.length > 14 || sourceImageIds.length > 14) {
        throw new Error('图片生成最多支持 14 张参考图。');
      }
      if (options.resolution && !['1K', '2K'].includes(options.resolution))
        throw new Error('图片分辨率无效。');
      if (options.targetSize && !/^[1-9]\d{0,3}x[1-9]\d{0,3}$/.test(options.targetSize))
        throw new Error('图片目标尺寸无效。');
      await this.assertImageSources(document, sourceImageIds, sourceImagePaths, files);
      for (const referencePath of referenceImagePaths) {
        if (!(await files.loadMedia(referencePath)).type.startsWith('image/'))
          throw new Error('参考图必须是项目内的图片素材。');
      }
      const remoteReferences = [...new Set([...sourceImagePaths, ...referenceImagePaths])];
      if (options.targetNodeId) {
        const target = document.nodes.find((node) => node.id === options.targetNodeId);
        if (!target || target.type !== 'image') {
          throw new Error('图片生成目标卡不存在或不是图片卡。');
        }
        const original = uiRecognitionSource(document, target);
        if (
          original?.uiRecognition?.enabled &&
          !original.uiRecognition.optional &&
          original.id !== target.id
        ) {
          const recognition = selectedUiRecognition(original);
          if (
            !recognition ||
            !original.assetPath ||
            createHash('sha256')
              .update(fs.readFileSync((await files.loadMedia(original.assetPath)).file))
              .digest('hex') !== recognition.sourceSha256
          )
            throw new Error('原稿识图清单缺失或已过期，请重新识图后再生成。');
        }
      }
      const target = document.nodes.find((node) => node.id === options.targetNodeId);
      if (
        options.cutoutTargetVersion !== undefined &&
        (!target || !matchesCutoutTargetVersion(document, target, options.cutoutTargetVersion))
      )
        throw new ConsoleError('目标图片卡设置已变化，本次未提交精抠。', 409);
      const uiAtlasPlan = target && selectedUiAtlasPlan(document, target);
      const prelayoutSource = sourceImageIds
        .map((id) => document.nodes.find((node) => node.id === id))
        .find((node) => node?.uiAtlasPrelayout);
      const usesPrelayout = Boolean(prelayoutSource && !localPrelayout);
      if (
        usesPrelayout &&
        (!prelayoutSource ||
          sourceImageIds.length !== 1 ||
          referenceImagePaths.length ||
          prelayoutSource.templatePending ||
          JSON.stringify(prelayoutSource.generation?.uiAtlasPlan) !== JSON.stringify(uiAtlasPlan) ||
          isCanvasNodeStale(
            prelayoutSource,
            document.edges
              .filter((edge) => edge.to === prelayoutSource.id)
              .map((edge) => document.nodes.find((node) => node.id === edge.from)!)
          ))
      )
        throw new Error('预排参考图已过期或槽位不匹配，请先重新执行预排。');
      const recognitionSource = target && uiRecognitionSource(document, target);
      const recognition =
        recognitionSource &&
        !recognitionSource.uiRecognition?.optional &&
        recognitionSource.id !== target?.id
          ? selectedUiRecognition(recognitionSource)
          : undefined;
      const seed =
        target && document.edges.some((edge) => edge.to === target.id)
          ? target
          : sourceImageIds.length === 1
            ? document.nodes.find((node) => node.id === sourceImageIds[0])
            : undefined;
      const originalNode = seed ? canvasOriginalImage(document, seed) : undefined;
      const originalPath =
        originalNode?.assetPath ||
        (remoteReferences.length === 1 ? remoteReferences[0] : undefined);
      if (originalPath?.startsWith('maker-demo/')) await files.loadMedia(originalPath);
      const originalInfo = originalPath ? files.imageInfo(originalPath) : undefined;
      const originalImage =
        originalPath && originalInfo
          ? { assetPath: originalPath, nodeId: originalNode?.id, ...originalInfo }
          : undefined;
      const requestedPixels = options.targetSize?.split('x').map(Number);
      const requestedRatio =
        options.aspectRatio ||
        (requestedPixels
          ? imageRatioInfo({ width: requestedPixels[0], height: requestedPixels[1] }).ratio
          : '1:1');
      const preserveOriginalPixels = preservesUiDesignPixels(document, target);
      const size = resolveImageSize(
        requestedRatio,
        options.resolution,
        originalInfo,
        preserveOriginalPixels
      );
      const targetSize =
        preserveOriginalPixels || options.aspectRatio === 'source'
          ? size.targetSize
          : options.targetSize || size.targetSize;
      const [targetWidth, targetHeight] = targetSize.split('x').map(Number);
      if (
        uiAtlasPlan?.nativeLayout &&
        (targetWidth !== uiAtlasPlan.nativeLayout.width ||
          targetHeight !== uiAtlasPlan.nativeLayout.height)
      )
        throw new Error('输出尺寸与原尺寸预排记录不一致；尚未提交生图。');
      if (usesPrelayout) {
        await assertUiAtlasSources(files, uiAtlasPlan!);
        const preparedInfo =
          prelayoutSource?.assetPath && files.imageInfo(prelayoutSource.assetPath);
        if (
          !preparedInfo ||
          Math.abs(preparedInfo.width / preparedInfo.height / (targetWidth / targetHeight) - 1) >
            0.01
        )
          throw new Error('输出比例与预排图不一致，请使用相同比例或重新预排；尚未提交生图。');
      }
      if (imageResultWarning({ width: targetWidth, height: targetHeight }, size.targetSize))
        throw new Error('目标尺寸与输出比例冲突，请检查生成参数；尚未提交生图。');
      if (
        uiAtlasPlan &&
        !options.prompt.includes(
          uiAtlasOrderPrompt(uiAtlasPlan, size.width / size.height, usesPrelayout)
        )
      )
        throw new Error('UI 槽位清单或提示词已变化，请重新确认后生成。');
      let preparedPath: string | undefined;
      if (localPrelayout) {
        if (!uiAtlasPlan)
          throw new Error('Bbox 预排需要当前识图清单，请先完成识图；尚未提交生图。');
        if (
          operation === 'outpaint' ||
          remoteReferences.length !== 1 ||
          remoteReferences[0] !==
            (uiAtlasPlan.slots.every((slot) => slot.role === 'text' || slot.role === 'background')
              ? uiAtlasPlan.bbox.design.path
              : uiAtlasPlan.bbox.cutSource.path)
        )
          throw new Error(
            'Bbox 预排必须引用对应来源：美术字和环境背景使用原稿，UI 素材使用工作图。'
          );
        preparedPath = await prepareUiAtlasReference(
          files,
          uiAtlasPlan,
          targetWidth,
          targetHeight,
          options.cutoutColor || 'transparent',
          options.designPng
        );
      }
      const references = remoteReferences.flatMap((assetPath) => {
        const info = files.imageInfo(assetPath);
        return info ? [{ assetPath, ...info }] : [];
      });
      const warnings = [
        ...new Set(
          [...references, ...(originalImage ? [originalImage] : [])].flatMap(
            (info) => imageRatioInfo(info).warning || []
          )
        ),
      ];
      const sizingPrompt = [
        ...references.map(
          (info) =>
            '参考图' +
            (remoteReferences.indexOf(info.assetPath) + 1) +
            '实际尺寸：' +
            info.width +
            '×' +
            info.height +
            '，比例 ' +
            imageRatioInfo(info).ratio +
            '。'
        ),
        ...(originalImage
          ? ['原设计稿实际尺寸：' + originalImage.width + '×' + originalImage.height + '。']
          : []),
        ...(recognition && !usesPrelayout
          ? [
              '元素清单坐标基准为去文字识别输入图：' +
                recognition.width +
                '×' +
                recognition.height +
                '；参考图若尺寸不同，请按比例对应位置，不以原设计稿尺寸或图集格子坐标代替。',
            ]
          : []),
        '本次输出尺寸：' +
          targetSize +
          '，比例 ' +
          (options.aspectRatio
            ? size.aspectRatio
            : imageRatioInfo({ width: targetWidth, height: targetHeight }).ratio) +
          '。',
        ...(options.aspectRatio === 'source'
          ? ['保持原设计稿方向、构图和元素自身比例，不旋转、拉伸、裁去界面内容。']
          : []),
      ].join('\n');
      const toolName = canvasImageTool(
        document,
        options.targetNodeId,
        sourceImageIds,
        remoteReferences.length
      );
      let model: string | undefined;
      let remoteAspectRatio: string | undefined;
      let quality: string | undefined;
      let thinkingLevel: string | undefined;
      if (!localPrelayout) {
        if (provider.source === 'local')
          throw new ConsoleError(
            '当前使用本地模型（仅限 CLI 调用）。请让 Codex 等客户端读取 canvas model-settings，使用自身生图能力生成并通过 canvas import 导入图片；本次未提交生图，不会改用 Maker MCP。'
          );
        if (provider.source === 'custom' && !provider.profile)
          throw new ConsoleError('请在设置中选择已保存的生图 API。');
        const available = await canvasImageModels(
          this.projectRoot,
          this.remoteProxyManager,
          toolName,
          provider
        );
        if (
          options.provider !== undefined &&
          (!isRecord(options.provider) ||
            options.provider.source !== available.provider.source ||
            options.provider.profileId !== available.provider.profileId ||
            options.provider.model !== available.provider.model ||
            options.provider.identity !== available.provider.identity)
        )
          throw new ConsoleError(
            '生图来源或模型配置已变化，请重新打开图片参数后确认；本次未提交。',
            409
          );
        if (canvasImageProviderIdentity() !== canvasImageProviderIdentity(provider))
          throw new ConsoleError('生图来源或模型配置已变化，请重新确认后提交。', 409);
        if (provider.source === 'maker') {
          // Keep the tested scene/HUD extraction settings scoped to four-card 015 groups.
          // Ordinary UI templates and other image operations retain provider defaults.
          const sceneWork =
            target &&
            (preservesUiDesignPixels(document, target) ||
              (uiAtlasPlan &&
                document.nodes.some(
                  (node) =>
                    node.sectionId === target.sectionId &&
                    node.uiRecognition?.inputRole === 'work-image'
                )));
          if (sceneWork) {
            if (available.quality?.includes('high')) quality = 'high';
            if (available.thinkingLevel?.includes('high')) thinkingLevel = 'high';
          }
          const ratio = available.aspectRatio;
          if (ratio) {
            const [ratioWidth, ratioHeight] = size.aspectRatio.split(':').map(Number);
            const candidates = [
              size.aspectRatio,
              imageRatioInfo({ width: ratioWidth, height: ratioHeight }).ratio,
            ];
            remoteAspectRatio = ratio.values
              ? candidates.find((value) => value !== undefined && ratio.values!.includes(value))
              : size.aspectRatio;
            if (!remoteAspectRatio && ratio.required)
              throw new ConsoleError(
                '当前 Maker MCP 要求 aspect_ratio，但未声明支持输出比例 ' +
                  size.aspectRatio +
                  '；本次未提交，请调整输出比例。'
              );
          }
          model =
            !options.model || options.model === 'auto' ? available.defaultModel : options.model;
          const choice = available.models.find((item) => item.id === model);
          if (model && !choice)
            throw new ConsoleError(
              '当前 Maker MCP 图片操作不支持模型 ' + model + '，请重新选择；本次未提交。'
            );
          if (remoteReferences.length > (choice?.maxReferenceImages ?? 14))
            throw new ConsoleError(
              '当前模型最多支持 ' +
                choice!.maxReferenceImages +
                ' 张输入图片（含来源图）；本次未提交。'
            );
        }
      }
      const attempt = this.createAttempt({
        canvasId: options.canvasId,
        kind: 'image',
        toolName: localPrelayout
          ? 'prepare_ui_atlas'
          : provider.source === 'maker'
            ? toolName
            : 'generate_image',
        prompt: options.prompt,
        uiAtlasPlan,
        cutoutColor: options.cutoutColor,
        operation,
        sourceImagePath: options.sourceImagePath || sourceImagePaths[0],
        sourceImageId: options.sourceImageId || sourceImageIds[0],
        sourceImagePaths,
        sourceImageIds,
        referenceImagePaths,
        targetNodeId: options.targetNodeId,
      });
      attemptCreated = true;
      attempt.sourceSnapshot = snapshotCanvasSource(
        document.nodes.find((node) => node.id === sourceImageIds[0])
      );
      attempt.sourceSnapshots = sourceImageIds.flatMap((id) => {
        const snapshot = snapshotCanvasSource(document.nodes.find((node) => node.id === id));
        return snapshot ? [snapshot] : [];
      });
      attempt.targetAssetPath = target?.assetPath || '';
      if (options.cutoutTargetVersion !== undefined)
        attempt.cutoutTargetVersion = options.cutoutTargetVersion;
      attempt.parameters = {
        model: provider.source === 'custom' ? provider.profile?.model : model,
        ...(quality ? { quality } : {}),
        ...(thinkingLevel ? { thinkingLevel } : {}),
        resolution: options.resolution,
        targetSize,
        preserveOriginalPixels,
        aspectRatio: requestedRatio,
      };
      attempt.provider = localPrelayout ? 'local' : provider.source;
      if (!localPrelayout && provider.source === 'custom') {
        attempt.apiProfileId = provider.profile!.id;
        attempt.apiModel = provider.profile!.model;
      }
      attempt.referenceImages = references;
      attempt.originalImage = originalImage;
      attempt.warnings = warnings;
      attempt.submittedPrompt = options.prompt + '\n' + sizingPrompt;
      if (preparedPath) {
        attempt.deliveredAssetPath = preparedPath;
        attempt.resultAssetPath = preparedPath;
        this.finishImageDelivery(attempt, files);
        return attempt;
      }
      this.writeAttempt(attempt);
      try {
        if (provider.source === 'custom') {
          const result = await generateCustomImage(provider.profile!, {
            prompt: attempt.submittedPrompt,
            references: remoteReferences,
            files,
            targetSize,
            transparent: options.cutoutColor === 'transparent',
          });
          attempt.remoteStatus = 'succeeded';
          attempt.failureStage = 'download';
          if (result.url) {
            attempt.remoteAssetUrl = result.url;
            this.writeAttempt(attempt);
            attempt.deliveredAssetPath = await this.downloadRemoteImage(result.url);
          } else {
            // Keep paid bytes independently of the assets directory before attempting import.
            this.cacheImageResponse(attempt, result.bytes!);
            attempt.deliveredAssetPath = (await files.importImage(result.bytes!)).relativePath;
          }
          attempt.resultAssetPath = attempt.deliveredAssetPath;
          this.writeAttempt(attempt);
          this.finishImageDelivery(attempt, files);
          return attempt;
        }
        const result = await callRemoteProxyTool({
          targetDir: this.projectRoot,
          name: attempt.toolName === 'edit_image' ? 'edit_image' : 'generate_image',
          manager: this.remoteProxyManager,
          args: {
            prompt: attempt.submittedPrompt,
            name: options.name || 'canvas-image',
            ...(quality ? { quality } : {}),
            ...(thinkingLevel ? { thinking_level: thinkingLevel } : {}),
            target_size: targetSize,
            ...(remoteAspectRatio ? { aspect_ratio: remoteAspectRatio } : {}),
            ...(model ? { model } : {}),
            ...(options.resolution ? { resolution: options.resolution } : {}),
            ...(options.cutoutColor === 'transparent' ? { transparent: true } : {}),
            ...(attempt.toolName === 'edit_image'
              ? { image: files.remoteImageReference(remoteReferences[0]) }
              : remoteReferences.length
                ? {
                    reference_images: remoteReferences.map((reference) =>
                      files.remoteImageReference(reference)
                    ),
                  }
                : {}),
          },
        });
        const payload = resultPayload(result);
        const source = stringField(payload.localPath);
        const remoteAssetUrl = stringField(payload.previewUrl);
        const download = isRecord(payload.download) ? payload.download : undefined;
        attempt.credits = returnedCredits(payload.credits);
        if (!source || !source.startsWith('assets/image/')) {
          const downloadError = stringField(download?.error);
          const recoverable = payload.success === true && Boolean(remoteAssetUrl);
          if (recoverable) {
            // Persist the paid URL before failing so a crash cannot drop it.
            attempt.remoteStatus = 'succeeded';
            attempt.remoteAssetUrl = remoteAssetUrl;
            attempt.status = 'failed';
            attempt.failureStage = 'download';
            this.writeAttempt(attempt);
          }
          throw new Error(
            recoverable
              ? '图片已生成，本地下载未完成' +
                (downloadError ? '：' + downloadError : '') +
                '。已保留原地址，可重试本地下载，不会重新生成。'
              : 'Maker MCP 已返回，但没有可用于画布的本地图片素材。'
          );
        }
        attempt.remoteStatus = 'succeeded';
        attempt.deliveredAssetPath = source;
        attempt.failureStage = 'download';
        this.writeAttempt(attempt);
        this.finishImageDelivery(attempt, files);
        return attempt;
      } catch (error) {
        this.failAttempt(attempt, error);
        if (
          error instanceof ImageApiResponseError &&
          [400, 401, 403, 404, 422].includes(error.status)
        ) {
          attempt.status = 'failed';
          this.writeAttempt(attempt);
        }
        return attempt;
      }
    } catch (error) {
      if (!attemptCreated && error instanceof Error)
        Object.assign(error, {
          code: 'CANVAS_IMAGE_NOT_SUBMITTED',
          executionState: 'not_executed',
        });
      throw error;
    }
  }

  async createVideo(
    options: {
      canvasId: string;
      prompt: string;
      sourceImagePath: string;
      sourceImageId?: string;
      targetNodeId?: string;
      duration?: number;
      model?: string;
      resolution?: string;
      ratio?: string;
      userConfirmed?: boolean;
      sourceImagePaths?: string[];
      sourceImageIds?: string[];
      referenceImagePaths?: string[];
      mode?: string;
    },
    signal?: AbortSignal
  ): Promise<CanvasGenerationAttempt> {
    signal?.throwIfAborted();
    const files = new MakerCanvasFiles(this.projectRoot);
    await files.assertWritableForGeneration();
    signal?.throwIfAborted();
    const document = await files.load(options.canvasId);
    signal?.throwIfAborted();
    const sourceImagePaths = options.sourceImagePaths?.length
      ? options.sourceImagePaths
      : [options.sourceImagePath];
    const sourceImageIds = options.sourceImageIds?.length
      ? options.sourceImageIds
      : options.sourceImageId
        ? [options.sourceImageId]
        : [];
    const model = options.model || '2.0';
    const referenceImagePaths = options.referenceImagePaths || [];
    const imagePaths = [...sourceImagePaths, ...referenceImagePaths];
    const mode =
      options.mode || (imagePaths.length === 1 ? 'first_frame' : 'multi_modal_reference');
    if (!['first_frame', 'first_last_frame', 'multi_modal_reference'].includes(mode))
      throw new Error('视频输入模式无效。');
    if (mode === 'first_frame' && imagePaths.length !== 1)
      throw new Error('首帧模式需要一张图片。');
    if (mode === 'first_last_frame' && imagePaths.length !== 2)
      throw new Error('首尾帧模式需要两张图片，顺序为首帧、尾帧。');
    const duration = options.duration ?? 4;
    const ratio = options.ratio || 'adaptive';
    if (!['2.0', '2.5'].includes(model)) throw new Error('视频模型无效。');
    if (options.resolution && !['480p', '720p'].includes(options.resolution))
      throw new Error('视频分辨率无效。');
    if (!Number.isInteger(duration) || duration < 4 || duration > (model === '2.5' ? 30 : 15))
      throw new Error('视频时长超出当前模型支持范围。');
    if (!['adaptive', '16:9', '4:3', '1:1', '3:4', '9:16', '21:9'].includes(ratio))
      throw new Error('视频比例无效。');
    if (model === '2.5' && mode !== 'multi_modal_reference' && ratio !== 'adaptive')
      throw new Error('Seedance 2.5 首帧生成只能使用自动比例。');
    const estimatedCredits = duration * (model === '2.5' ? 300 : 200);
    if (estimatedCredits > 1000 && options.userConfirmed !== true)
      throw new Error(
        '预计消耗 ' +
          estimatedCredits +
          ' 积分，实际以平台扣费为准。请先确认按当前参数执行视频生成。'
      );
    if (!imagePaths.length || imagePaths.length > (model === '2.5' ? 30 : 9))
      throw new Error('视频参考图数量超出当前模型支持范围。');
    await this.assertImageSources(document, sourceImageIds, sourceImagePaths, files);
    for (const referencePath of referenceImagePaths) {
      if (!(await files.loadMedia(referencePath)).type.startsWith('image/'))
        throw new Error('视频参考素材必须是图片。');
    }
    let portraitFrame: string | undefined;
    if (options.targetNodeId) {
      const target = document.nodes.find((node) => node.id === options.targetNodeId);
      if (!target || (target.type !== 'video' && target.type !== 'video-source')) {
        throw new Error('视频生成目标卡不存在或不是视频输入卡。');
      }
      validateFramePairVideo(document, target.id, mode, sourceImageIds, referenceImagePaths);
      if (mode === 'first_frame' && target.videoFrameBackground === 'black')
        portraitFrame = blackPortraitFrame(files, sourceImagePaths[0]);
    }
    const attempt = this.createAttempt({
      canvasId: options.canvasId,
      kind: 'video',
      toolName: 'create_video_task',
      prompt: options.prompt,
      sourceImagePath: options.sourceImagePath,
      sourceImageId: options.sourceImageId,
      sourceImagePaths,
      sourceImageIds,
      referenceImagePaths,
      targetNodeId: options.targetNodeId,
    });
    attempt.sourceImagePath = sourceImagePaths[0];
    attempt.sourceImageId = sourceImageIds[0];
    attempt.sourceSnapshot = snapshotCanvasSource(
      document.nodes.find((node) => node.id === sourceImageIds[0])
    );
    attempt.sourceSnapshots = sourceImageIds.flatMap((id) => {
      const snapshot = snapshotCanvasSource(document.nodes.find((node) => node.id === id));
      return snapshot ? [snapshot] : [];
    });
    attempt.parameters = {
      mode: mode as 'first_frame' | 'first_last_frame' | 'multi_modal_reference',
      model,
      resolution: options.resolution,
      duration,
      ratio,
      userConfirmed: options.userConfirmed,
    };
    attempt.targetAssetPath =
      document.nodes.find((node) => node.id === options.targetNodeId)?.assetPath || '';
    const operationKey = this.operationKey(attempt.id);
    const releaseSubmission = acquireVideoSubmission(this.projectRoot, attempt);
    try {
      this.writeAttempt(attempt);
    } catch (error) {
      releaseSubmission();
      throw error;
    }
    videoOperations.add(operationKey);
    let cancelError: unknown;
    const cancelLocalWait = () => {
      try {
        this.cancel(attempt.id, attempt.canvasId);
      } catch (error) {
        cancelError = error;
      }
    };
    signal?.addEventListener('abort', cancelLocalWait, { once: true });
    try {
      const result = await callRemoteProxyTool({
        targetDir: this.projectRoot,
        name: 'create_video_task',
        manager: this.remoteProxyManager,
        onRawResult: (raw) => this.captureVideoResult(attempt, raw),
        retryExpiredAuth: false,
        args: {
          mode,
          prompt: options.prompt,
          images: imagePaths.map((url, index) => ({
            url: portraitFrame ?? files.remoteImageReference(url, 30 * 1024 * 1024),
            role:
              mode === 'first_frame'
                ? 'first_frame'
                : mode === 'first_last_frame'
                  ? index === 0
                    ? 'first_frame'
                    : 'last_frame'
                  : 'reference_image',
          })),
          duration,
          ratio,
          model,
          ...(options.resolution ? { resolution: options.resolution } : {}),
          ...(options.userConfirmed === true ? { user_confirmed: true } : {}),
          return_last_frame: false,
        },
      });
      this.finishVideoResult(attempt, result, files);
    } catch (error) {
      this.failVideoAttempt(attempt, error, false);
    } finally {
      signal?.removeEventListener('abort', cancelLocalWait);
      videoOperations.delete(operationKey);
      releaseSubmission();
    }
    if (cancelError) throw cancelError;
    return attempt;
  }

  private async recoverImageDownload(
    previous: CanvasGenerationAttempt,
    signal?: AbortSignal
  ): Promise<CanvasGenerationAttempt> {
    const operationKey = this.operationKey(previous.id);
    if (imageRecoveries.has(operationKey)) {
      throw new ConsoleError('该图片正在恢复本地下载，请等待当前操作完成。', 409);
    }
    imageRecoveries.add(operationKey);
    try {
      const current = this.readAttemptForCanvas(previous.id, previous.canvasId);
      if (current.status === 'succeeded' && current.resultAssetPath) return current;
      const files = new MakerCanvasFiles(this.projectRoot);
      await files.assertWritableForGeneration();
      await files.load(current.canvasId);
      signal?.throwIfAborted();
      try {
        if (!current.deliveredAssetPath && current.cachedImage) {
          current.deliveredAssetPath = (
            await files.importImage(fs.readFileSync(this.imageResponseFile(current.id)))
          ).relativePath;
          this.writeAttempt(current);
        }
        if (!current.deliveredAssetPath && current.remoteAssetUrl) {
          current.deliveredAssetPath = await this.downloadRemoteImage(current.remoteAssetUrl);
          this.writeAttempt(current);
        }
        this.finishImageDelivery(current, files);
      } catch (error) {
        const saved = this.readAttempt(current.id);
        if (saved.status === 'succeeded' && saved.resultAssetPath) return saved;
        this.failAttempt(current, error);
        return current;
      }
      return current;
    } finally {
      imageRecoveries.delete(operationKey);
    }
  }

  async queryVideo(attemptId: string, canvasId?: string): Promise<CanvasGenerationAttempt> {
    const attempt = this.readAttemptForCanvas(attemptId, canvasId);
    if (attempt.kind !== 'video' || !attempt.taskId)
      throw new Error('该尝试没有可查询的视频任务。');
    if (videoTaskTiming(attempt).queryExpired)
      throw new ConsoleError(
        '已超过提交后 6 小时的查询期限，不能继续查询；历史记录和本地结果仍保留。',
        410
      );
    if (
      (attempt.status === 'pending' || attempt.status === 'canceled') &&
      attempt.nextQueryAt &&
      Date.parse(attempt.nextQueryAt) > Date.now()
    )
      throw new ConsoleError(
        '首次 pending 后需等待 120 秒再查询，请于 ' + attempt.nextQueryAt + ' 后查询原任务。',
        429
      );
    const operationKey = this.operationKey(attempt.id);
    if (videoOperations.has(operationKey))
      throw new ConsoleError('该视频正在提交或查询，请等待当前操作完成。', 409);
    videoOperations.add(operationKey);
    const files = new MakerCanvasFiles(this.projectRoot);
    try {
      await files.assertWritableForGeneration();
      const result = await callRemoteProxyTool({
        targetDir: this.projectRoot,
        name: 'query_video_task',
        manager: this.remoteProxyManager,
        onRawResult: (raw) => this.captureVideoResult(attempt, raw),
        args: { task_id: attempt.taskId, suppress_preview_links: true },
      });
      this.finishVideoResult(attempt, result, files);
      return attempt;
    } catch (error) {
      this.failVideoAttempt(attempt, error, true);
      return attempt;
    } finally {
      videoOperations.delete(operationKey);
    }
  }

  async retry(
    attemptId: string,
    canvasId?: string,
    signal?: AbortSignal
  ): Promise<CanvasGenerationAttempt> {
    signal?.throwIfAborted();
    const previous = this.readAttemptForCanvas(attemptId, canvasId);
    if (
      previous.kind === 'image' &&
      previous.remoteStatus === 'succeeded' &&
      previous.failureStage === 'download' &&
      (previous.deliveredAssetPath || previous.remoteAssetUrl || previous.cachedImage)
    ) {
      return this.recoverImageDownload(previous, signal);
    }
    if (previous.kind === 'video' && unfinishedVideo(previous))
      throw new Error(
        '结果未取得或未知，不能自动重试生成；有 taskId 可在提交后 6 小时内查询，也可明确生成新视频。'
      );
    if (previous.status === 'unknown') {
      throw new Error('结果未知，不能自动重试；视频任务请先查询原 taskId。');
    }
    if (previous.status !== 'failed') {
      throw new Error('只有明确失败的生成尝试可以重试。');
    }
    if (previous.kind === 'image') {
      if (previous.executionState !== 'not_executed')
        throw new Error('无法确认原图片请求未执行，请先核实原结果；不能重试生成。');
      if ((previous.provider || 'maker') !== generationProvider().source)
        throw new Error('生图方式已改变，不能用新渠道重试旧任务；请确认后发起新的生成。');
      return this.generateImage({
        canvasId: previous.canvasId,
        prompt: previous.prompt,
        cutoutColor: previous.cutoutColor,
        operation: previous.operation,
        sourceImagePath: previous.sourceImagePath,
        sourceImageId: previous.sourceImageId,
        sourceImagePaths: previous.sourceImagePaths,
        sourceImageIds: previous.sourceImageIds,
        referenceImagePaths: previous.referenceImagePaths,
        targetNodeId: previous.targetNodeId,
        cutoutTargetVersion: previous.cutoutTargetVersion,
        ...previous.parameters,
      });
    }
    if (!previous.sourceImagePath) throw new Error('视频重试缺少来源图片。');
    const operationKey = this.operationKey(previous.id);
    if (videoOperations.has(operationKey))
      throw new ConsoleError('该视频正在操作，请等待完成。', 409);
    videoOperations.add(operationKey);
    try {
      return await this.createVideo(
        {
          canvasId: previous.canvasId,
          prompt: previous.prompt,
          sourceImagePath: previous.sourceImagePath,
          sourceImageId: previous.sourceImageId,
          targetNodeId: previous.targetNodeId,
          sourceImagePaths: previous.sourceImagePaths,
          sourceImageIds: previous.sourceImageIds,
          referenceImagePaths: previous.referenceImagePaths,
          ...previous.parameters,
        },
        signal
      );
    } finally {
      videoOperations.delete(operationKey);
    }
  }

  cancel(attemptId: string, canvasId?: string): CanvasGenerationAttempt {
    const attempt = this.readAttemptForCanvas(attemptId, canvasId);
    const querying = attempt.kind === 'video' && videoOperations.has(this.operationKey(attempt.id));
    const completed = attempt.status === 'succeeded' || attempt.status === 'failed';
    if (completed && attempt.kind !== 'video') return attempt;
    if (attempt.kind === 'video') attempt.localWaitCanceledAt = new Date().toISOString();
    if (querying || !completed) {
      attempt.status = 'canceled';
      attempt.error = attempt.taskId
        ? '已停止本地等待；远端任务可能仍在运行，可使用原 taskId 查询。'
        : '已在本地取消，未确认远端是否已派发。';
    }
    this.touch(attempt);
    this.writeAttempt(attempt);
    if (attempt.kind === 'video') releaseVideoSubmission(this.projectRoot, attempt);
    return attempt;
  }

  list(canvasId?: string): CanvasGenerationAttempt[] {
    if (!fs.existsSync(this.attemptsDir)) return [];
    return fs
      .readdirSync(this.attemptsDir)
      .filter((name) => name.endsWith('.json'))
      .flatMap((name) => {
        try {
          const value = JSON.parse(
            fs.readFileSync(path.join(this.attemptsDir, name), 'utf8')
          ) as CanvasGenerationAttempt;
          return !canvasId || value.canvasId === canvasId ? [this.normalizeAttempt(value)] : [];
        } catch {
          return [];
        }
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  history(
    offset = 0,
    limit = 30
  ): { items: CanvasGenerationAttempt[]; total: number; busy?: CanvasVideoBusy } {
    if (
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      limit > 50
    )
      throw new ConsoleError('历史分页参数无效；limit 必须为 1～50。');
    const attempts = this.list().filter((attempt) => attempt.kind === 'video');
    return {
      items: attempts.slice(offset, offset + limit),
      total: attempts.length,
    };
  }

  private operationKey(id: string): string {
    return path.join(fs.realpathSync(this.projectRoot), id);
  }

  private captureVideoResult(attempt: CanvasGenerationAttempt, result: unknown): void {
    const payload = resultPayload(result);
    const executionState = getRemoteProxyExecutionState(result);
    const taskId = stringField(payload.task_id)?.trim() || undefined;
    if (taskId && attempt.taskId && taskId !== attempt.taskId)
      throw new Error('上游返回的 taskId 与当前视频不一致；保留原 taskId，请人工核实。');
    if (taskId) attempt.taskId = taskId;
    attempt.credits = returnedCredits(payload.credits) ?? attempt.credits;
    if (executionState === 'unknown') {
      attempt.remoteStatus = undefined;
      attempt.executionState = 'unknown';
    } else if (payload.status === 'succeeded' || payload.status === 'failed') {
      attempt.remoteStatus = payload.status;
      attempt.executionState = executionState;
      attempt.nextQueryAt = undefined;
    } else if (
      ['pending', 'running', 'queued', 'processing', 'submitted'].includes(String(payload.status))
    ) {
      attempt.remoteStatus = 'pending';
      attempt.executionState = executionState;
      attempt.nextQueryAt ??= new Date(Date.now() + 120_000).toISOString();
    }
    if (executionState) attempt.executionState = executionState;
    attempt.status =
      attempt.executionState === 'unknown'
        ? 'unknown'
        : attempt.remoteStatus === 'failed'
          ? 'failed'
          : attempt.taskId
            ? 'pending'
            : 'unknown';
    attempt.failureStage = attempt.remoteStatus === 'failed' ? 'remote' : undefined;
    attempt.error = videoTaskError(payload);
    if (!attempt.taskId && attempt.status !== 'failed')
      attempt.error = '响应未返回 taskId，无法查询；可明确生成新视频，不自动重试。';
    this.writeVideoAttempt(attempt);
  }

  private finishVideoResult(
    attempt: CanvasGenerationAttempt,
    result: unknown,
    files: MakerCanvasFiles
  ): void {
    this.captureVideoResult(attempt, result);
    if (attempt.remoteStatus === 'succeeded') {
      if (!attempt.resultAssetPath) {
        const source = stringField(resultPayload(result).localPath);
        if (!source || !source.startsWith('assets/video/'))
          throw new Error('远端视频已完成，但未取得本地素材；请查询原任务重新下载，不能重提生成。');
        attempt.resultAssetPath = files.importGeneratedVideo(attempt.canvasId, source);
      }
      attempt.status = 'succeeded';
      attempt.error = undefined;
      attempt.failureStage = undefined;
      this.writeVideoAttempt(attempt);
    }
  }

  private failVideoAttempt(
    attempt: CanvasGenerationAttempt,
    error: unknown,
    querying: boolean
  ): void {
    if (error instanceof RemoteProxyToolResultError) this.captureVideoResult(attempt, error.result);
    const detail = executionError(error);
    if (error instanceof RemoteProxyToolCallError) attempt.executionState = error.executionState;
    if (attempt.executionState === 'unknown') attempt.remoteStatus = undefined;
    attempt.failureStage =
      attempt.remoteStatus === 'succeeded'
        ? 'download'
        : attempt.remoteStatus === 'failed'
          ? 'remote'
          : querying
            ? 'query'
            : 'submission';
    attempt.status =
      attempt.executionState === 'unknown'
        ? 'unknown'
        : attempt.remoteStatus === 'failed' ||
            (attempt.executionState === 'not_executed' && !attempt.taskId)
          ? 'failed'
          : 'unknown';
    attempt.error =
      detail.message +
      (!attempt.taskId && attempt.status === 'unknown'
        ? ' 未取得 taskId，无法查询；可明确生成新视频，不自动重试。'
        : '');
    this.writeVideoAttempt(attempt);
  }

  private writeVideoAttempt(attempt: CanvasGenerationAttempt): void {
    const current = this.readAttempt(attempt.id);
    attempt.localWaitCanceledAt = current.localWaitCanceledAt;
    if (attempt.localWaitCanceledAt && attempt.status === 'pending') attempt.status = 'canceled';
    this.touch(attempt);
    this.writeAttempt(attempt);
  }

  private createAttempt(
    input: Pick<
      CanvasGenerationAttempt,
      | 'canvasId'
      | 'kind'
      | 'toolName'
      | 'prompt'
      | 'cutoutColor'
      | 'uiAtlasPlan'
      | 'operation'
      | 'sourceImagePath'
      | 'sourceImageId'
      | 'sourceImagePaths'
      | 'sourceImageIds'
      | 'referenceImagePaths'
      | 'targetNodeId'
    >
  ): CanvasGenerationAttempt {
    const now = new Date().toISOString();
    return { id: randomUUID(), ...input, status: 'running', createdAt: now, updatedAt: now };
  }

  private touch(attempt: CanvasGenerationAttempt): void {
    attempt.updatedAt = new Date().toISOString();
  }

  private async downloadRemoteImage(url: string): Promise<string> {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new Error('原图片地址无效。');
    }
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password)
      throw new Error('原图片地址无效。');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);
    try {
      const response = await fetch(parsed.href, { signal: controller.signal, redirect: 'error' });
      if (!response.ok) throw new Error(`原图片下载失败：HTTP ${response.status}`);
      const bytes = await readImageResponse(response, 20 * 1024 * 1024);
      if (bytes.length === 0 || bytes.length > 20 * 1024 * 1024)
        throw new Error('原图片下载失败：文件大小无效。');
      return (await new MakerCanvasFiles(this.projectRoot).importImage(bytes)).relativePath;
    } finally {
      clearTimeout(timer);
    }
  }

  private finishImageDelivery(attempt: CanvasGenerationAttempt, files: MakerCanvasFiles): void {
    if (!attempt.resultAssetPath) {
      const delivered = attempt.deliveredAssetPath!;
      if (delivered.startsWith('.maker/canvases/images/')) {
        files.readMedia(delivered);
        attempt.resultAssetPath = delivered;
      } else {
        attempt.resultAssetPath = files.importGeneratedImage(delivered);
      }
    }
    attempt.resultImageInfo = files.imageInfo(attempt.resultAssetPath);
    const warning = attempt.resultImageInfo
      ? imageResultWarning(
          attempt.resultImageInfo,
          attempt.parameters?.targetSize,
          attempt.parameters?.preserveOriginalPixels
        )
      : '生成图片尺寸暂无法读取，请核对实际文件。';
    if (warning) attempt.warnings = [...new Set([...(attempt.warnings || []), warning])];
    attempt.status = 'succeeded';
    attempt.failureStage = undefined;
    attempt.error = undefined;
    this.touch(attempt);
    this.writeAttempt(attempt);
  }

  private failAttempt(attempt: CanvasGenerationAttempt, error: unknown, queryFailed = false): void {
    const detail = executionError(error);
    const delivered = attempt.kind === 'image' && attempt.remoteStatus === 'succeeded';
    const canRecoverLocally = Boolean(
      attempt.deliveredAssetPath || attempt.remoteAssetUrl || attempt.cachedImage
    );
    attempt.status = delivered
      ? canRecoverLocally
        ? 'failed'
        : 'unknown'
      : queryFailed || detail.state !== 'not_executed'
        ? 'unknown'
        : 'failed';
    if (delivered) attempt.failureStage = 'download';
    attempt.executionState = detail.state;
    attempt.error =
      detail.message +
      (delivered
        ? ' 图片请求已返回，不会重新生成；' +
          (attempt.deliveredAssetPath || attempt.cachedImage
            ? '可重试本地导入。'
            : attempt.remoteAssetUrl
              ? '已保留原图片地址，可重试本地下载。'
              : '请先核实原图片结果。')
        : '');
    this.touch(attempt);
    this.writeAttempt(attempt);
  }

  private readAttempt(id: string): CanvasGenerationAttempt {
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error('生成尝试标识无效。');
    const filename = path.join(this.attemptsDir, id + '.json');
    if (!fs.existsSync(filename) || fs.lstatSync(filename).isSymbolicLink())
      throw new Error('生成尝试不存在。');
    const value = JSON.parse(fs.readFileSync(filename, 'utf8')) as CanvasGenerationAttempt;
    if (value.id !== id) throw new Error('生成尝试标识不匹配。');
    return this.normalizeAttempt(value);
  }

  private normalizeAttempt(value: CanvasGenerationAttempt): CanvasGenerationAttempt {
    if (
      value.kind === 'image' &&
      value.provider === 'custom' &&
      fs.existsSync(this.imageResponseFile(value.id))
    ) {
      value.cachedImage = true;
      value.remoteStatus = 'succeeded';
      if (value.status !== 'succeeded') value.failureStage = 'download';
    }
    if (
      value.kind === 'image' &&
      value.status === 'running' &&
      (value.deliveredAssetPath || value.cachedImage)
    )
      return {
        ...value,
        status: 'failed',
        failureStage: 'download',
        error: '图片已交付，本地导入未完成，可重试本地导入，不会重新生成。',
      };
    if (value.kind === 'video' && value.executionState === 'unknown')
      return { ...value, status: 'unknown', remoteStatus: undefined };
    if (
      value.kind === 'video' &&
      !value.nextQueryAt &&
      (value.status === 'pending' || value.status === 'canceled') &&
      Number.isFinite(Date.parse(value.createdAt))
    )
      value = {
        ...value,
        nextQueryAt: new Date(Date.parse(value.createdAt) + 120_000).toISOString(),
      };
    if (
      value.kind === 'video' &&
      value.status === 'running' &&
      !videoOperations.has(this.operationKey(value.id))
    )
      return {
        ...value,
        status: 'unknown',
        error: value.error || '本地等待已中断；有 taskId 可在提交后 6 小时内查询，不自动重试生成。',
      };
    const marker = value.error?.indexOf('remote_result:') ?? -1;
    if (value.status === 'failed' && marker >= 0) {
      try {
        const result = JSON.parse(value.error!.slice(marker + 'remote_result:'.length));
        if (getRemoteProxyExecutionState(result) === 'unknown')
          return {
            ...value,
            status: 'unknown',
            executionState: 'unknown',
            remoteStatus: undefined,
          };
      } catch {
        return value;
      }
    }
    return value;
  }

  private readAttemptForCanvas(id: string, canvasId?: string): CanvasGenerationAttempt {
    const attempt = this.readAttempt(id);
    if (canvasId && attempt.canvasId !== canvasId) {
      throw new Error('生成尝试不属于当前画布。');
    }
    return attempt;
  }

  private async assertImageSources(
    document: Awaited<ReturnType<MakerCanvasFiles['load']>>,
    sourceImageIds: string[],
    sourceImagePaths: string[],
    files: MakerCanvasFiles
  ): Promise<void> {
    if (sourceImageIds.length !== sourceImagePaths.length) {
      throw new Error('图生任务的来源节点和素材数量不一致。');
    }
    if (new Set(sourceImageIds).size !== sourceImageIds.length) {
      throw new Error('图生任务的来源图片不能重复。');
    }
    for (const [index, sourceImagePath] of sourceImagePaths.entries()) {
      const media = await files.loadMedia(sourceImagePath);
      if (!media.type.startsWith('image/')) {
        throw new Error('图生任务的来源必须是图片素材。');
      }
      const source = document.nodes.find((node) => node.id === sourceImageIds[index]);
      if (!source || source.type !== 'image' || source.assetPath !== sourceImagePath) {
        throw new Error('来源图片与画布节点不匹配。');
      }
      if (
        source.assetVersion?.path === sourceImagePath &&
        source.assetVersion.version !==
          createHash('sha256').update(fs.readFileSync(media.file)).digest('hex')
      )
        throw new Error('来源图片内容已变化，请刷新素材并确认参数后再生成。');
    }
  }

  private writeAttempt(attempt: CanvasGenerationAttempt): void {
    fs.mkdirSync(this.attemptsDir, { recursive: true, mode: 0o700 });
    const filename = path.join(this.attemptsDir, attempt.id + '.json');
    const temporary = filename + '.' + randomUUID() + '.tmp';
    fs.writeFileSync(temporary, JSON.stringify(attempt), { flag: 'wx', mode: 0o600 });
    fs.renameSync(temporary, filename);
  }

  private imageResponseFile(id: string): string {
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error('生成尝试标识无效。');
    let file = this.projectRoot;
    for (const part of ['.maker', 'canvases', 'attempts', id + '.image']) {
      file = path.join(file, part);
      if (fs.existsSync(file) && fs.lstatSync(file).isSymbolicLink())
        throw new Error('图片恢复路径不能是符号链接。');
    }
    return file;
  }

  private cacheImageResponse(attempt: CanvasGenerationAttempt, bytes: Buffer): void {
    const filename = this.imageResponseFile(attempt.id);
    const temporary = filename + '.' + randomUUID() + '.tmp';
    try {
      fs.writeFileSync(temporary, bytes, { flag: 'wx', mode: 0o600 });
      fs.renameSync(temporary, filename);
    } finally {
      fs.rmSync(temporary, { force: true });
    }
    attempt.cachedImage = true;
    this.writeAttempt(attempt);
  }
}
