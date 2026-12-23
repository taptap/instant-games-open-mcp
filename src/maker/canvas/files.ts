import {
  readDemoResource,
  demoResourceInfo,
  demoResourceReference,
  demoResourceIdFromReference,
  isDemoResourceReference,
  resolveDemoResourceFile,
} from '../demoResources.js';
import { isLocalCanvasImagePath } from './localMediaValidation.js';
import {
  exportTemplateArchive,
  readTemplateArchive,
  remapTemplateAssets,
  templateAssetPaths,
} from './templateArchive.js';
import { createHash, randomUUID } from 'node:crypto';
import { isFileIdReferenced, readRegistry, voiceContext } from '../audio/characterRegistry.js';
import { claimUiSaveLock } from '../uiEditor/saveLock.js';
import fs from 'node:fs';
import { validateUiAtlasPlan, validateUiAtlasGroup } from './uiAssetBindings.js';
import { readImageDimensions } from './imageDimensions.js';
import type { CanvasImageInfo } from './imageSizing.js';
import { validateFramePairGraph } from './framePair.js';
import path from 'node:path';
import { GitCommandError, runGit } from '../git/exec.js';
import {
  CanvasStoreError,
  CANVAS_JSON_LIMIT,
  emptyDocument,
  starterDocument,
  type CanvasCreateTemplate,
  type CanvasDocument,
  type CanvasEdge,
  type CanvasNode,
  type CanvasSummary,
  type CanvasVideoMode,
} from './model.js';
import { MAX_SEQUENCE_FRAMES } from './sequenceModel.js';
import { STARTER_IMAGE_BASE64 } from './starterImages.js';
import type { FrameSetInfo, SequenceSettings, VideoInfo } from './sequenceModel.js';
import { snapshotCanvasSource, type CanvasSourceSnapshot } from './dependencies.js';
import { parseTemplateFlow } from './templateWorkflow.js';
import { validateCanvasMark } from './marks.js';
import {
  createCanvasTemplateModel,
  isBuiltinCanvasTemplate,
  templateCoverSource,
  templateCoverAnimation,
  type CanvasWorkflowTemplate,
} from './templates.js';
import { builtinCanvasTemplates, canvasPresets } from './presets.js';
import { readVoxelExampleImage } from './templateModelPreview.js';
import { readTemplatePage } from './templateCatalog.js';
import { templateCategories } from './templatePresentation.js';
import {
  canvasSupportsPlatform,
  validateCanvasPlatforms,
} from '../../../packages/maker-canvas/src/contracts/platform.js';
import { validateImageAssetsInfo } from './imageAssets.js';
import { validateMergeIcons, mergeIconPrompt } from './mergeIcons.js';
import { validateUiRecognition, UI_ELEMENT_CATEGORIES } from './uiRecognition.js';
import { imageAtlasRegions } from './imageAtlasExport.js';
import {
  prepareUiWorkflowArchives,
  uiArchiveFingerprint,
  type UiWorkflowArchive,
} from './uiWorkflowArchive.js';
import { isCanvasThumbHash } from '../../../packages/maker-canvas/src/features/thumbhash.js';

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const RESOURCE_RELATIVE = new RegExp(
  '^[.]maker/canvases/[0-9a-f-]{36}/resources/[0-9a-f-]{36}[.]png$',
  'i'
);
const VIDEO_RELATIVE =
  /^(?:\.maker\/canvases\/[0-9a-f-]{36}\/videos\/video-[0-9a-f-]{36}|maker-demo\/[a-f0-9]{64})\.(?:mp4|mov|webm)$/i;
const AUDIO_RELATIVE =
  /^(?:\.maker\/canvases\/[0-9a-f-]{36}\/audio\/audio-[0-9a-f-]{36}|maker-demo\/[a-f0-9]{64})\.(?:mp3|wav|ogg|m4a)$/i;
const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
const MAX_AUDIO_BYTES = 50 * 1024 * 1024;

const UI015_ID = '7e1cb6ad-732f-4dc3-a951-000000000015';

/**
 * Keep the published 015 preset compatible while removing its duplicate recognition-input
 * image. The original is the only design card; the former copy becomes the black-background
 * UI work image, and the existing text-free card remains the recognition input. The published
 * background separation card is retained as the fourth fixed first-row output and is connected
 * directly to the original design.
 */
function normalizeUi015Template(template: CanvasWorkflowTemplate): void {
  if (template.id !== UI015_ID) return;
  const design = template.nodes.find(
    (node) => node.type === 'image' && node.title === '① 原始设计稿'
  );
  const work = template.nodes.find(
    (node) => node.type === 'image' && node.uiRecognition?.inputRole === 'design'
  );
  const cut = template.nodes.find(
    (node) => node.type === 'image' && node.uiRecognition?.inputRole === 'text-free'
  );
  const background = template.nodes.find(
    (node) => node.type === 'image' && node.uiAtlasGroup === 'background' && !node.uiAtlasPrelayout
  );
  if (!design || !work || !cut || !background) return;
  design.uiRecognition = { enabled: false, inputRole: 'design', results: [] };
  work.title = '② 去背景（黑底 UI）';
  work.assetPath = undefined;
  work.imageInfo = undefined;
  work.uiRecognition = { enabled: false, inputRole: 'work-image', results: [] };
  work.referenceInput = { includeSelf: false };
  delete work.generation;
  work.generationDraft = {
    operation: 'variant',
    parameters: { resolution: '2K', aspectRatio: 'source' },
    prompt:
      '任务：把原始游戏界面中的游戏场景替换为均匀纯黑 RGB(0,0,0)，只保留二维 UI。保留所有 UI 面板、半透明底板、渐变、边框、图标、装备插画、准星、锁定框、血条、指示线及其原位置、大小和透明度；删除天空、地形、建筑、飞机、人物、烟雾和其它游戏世界像素。叠在飞机或人物上的目标框、目标血条、目标名称、距离、友军标记、虚线引导线与箭头都是二维 HUD，必须完整保留，不能因删除背后的场景物体而一起删除；框内只移除场景像素。UI 内的文字、数字和符号全部保留，下一步再去文字。不要新增、重绘、合并或重排任何 UI；输出与原稿同尺寸、同画幅、无裁切的完整黑底工作图。',
  };
  cut.title = '③ 去文字与元素识别';
  cut.assetPath = undefined;
  cut.imageInfo = undefined;
  cut.uiRecognition = { enabled: true, inputRole: 'text-free', results: [] };
  cut.referenceInput = { includeSelf: false };
  delete cut.generation;
  cut.generationDraft = {
    operation: 'variant',
    parameters: { resolution: '2K', aspectRatio: 'source' },
    prompt:
      '任务：在黑底纯 UI 工作图上精准去除全部文字、数字和字形，保持所有非文字 UI 像素、半透明 Alpha、渐变、边框、图标、装备插画、准星、锁定框、血条和指示线的原位置、大小、颜色与透明度。补齐被文字遮挡的 UI 底板；不要删除任何图标或面板，不新增、不重排、不裁切，输出与输入同尺寸的黑底 UI 图，供后续 Bbox 识别和切图使用。',
  };
  background.title = '④ 独立背景图';
  background.x = cut.x + (work.x - design.x);
  background.y = design.y;
  background.width = design.width;
  background.height = design.height;
  background.assetPath = undefined;
  background.imageInfo = undefined;
  background.sourceSnapshot = undefined;
  background.sourceSnapshots = undefined;
  background.uiBaselinePrompt = undefined;
  background.uiBaselineGrid = undefined;
  background.uiAtlasPlan = undefined;
  background.uiBackground = true;
  background.uiAtlasGroup = 'background';
  background.uiAtlasBatch = 0;
  background.referenceInput = { includeSelf: false };
  delete background.generation;
  background.generationDraft = {
    operation: 'variant',
    parameters: { resolution: '2K', aspectRatio: 'source' },
    prompt:
      '任务：从原始游戏界面设计稿中提取完整环境背景，去除所有 UI 和文字，只保留游戏场景。删除全部面板、按钮、页签、边框、图标、装备、人物 HUD、准星、血条、指示线、数字和文字；在被 UI 遮挡的位置按周围场景的透视、材质、光影和颜色自然延展补全。完整保留游戏世界中的飞机、载具、人物、烟雾与光效，只删除其上叠加的二维 HUD；不要把准星引导虚线改画成曳光弹。保留原稿场景构图、视角、比例、位置和层次，不裁切、不拉伸、不重排；输出与原稿相同尺寸和相同画幅的完整背景图，作为 UI 编辑器最底层背景。',
  };
  const workEdge = template.edges.find((edge) => edge.to === work.id);
  if (workEdge) workEdge.from = design.id;
  const cutEdge = template.edges.find((edge) => edge.to === cut.id);
  if (cutEdge) cutEdge.from = work.id;
  for (let index = template.edges.length - 1; index >= 0; index--) {
    const edge = template.edges[index];
    if (edge.to === background.id || edge.from === background.id) template.edges.splice(index, 1);
  }
  template.edges.push({
    id: randomUUID(),
    from: design.id,
    to: background.id,
    kind: 'image-variant',
  });
  template.revision = Math.max(template.revision || 0, 14);
}

function fail(message: string, status: number, code: string): never {
  throw new CanvasStoreError(message, status, code);
}

function templateSkills(value: unknown): string[] | undefined {
  if (value === undefined) return;
  if (
    !Array.isArray(value) ||
    value.length > 8 ||
    value.some((name) => typeof name !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(name))
  )
    fail('模板 Skill 名称无效。', 400, 'INVALID_DOCUMENT');
  return [...new Set(value)] as string[];
}

/** A category this version lists; one saved by a newer version is ignored, not an error. */
function templateCategory(value: string): string | undefined {
  return (templateCategories.slice(1, -1) as readonly string[]).includes(value) ? value : undefined;
}

function inside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

function numberIn(value: unknown, min: number, max: number, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    fail(`${label}无效。`, 400, 'INVALID_DOCUMENT');
  }
  return value;
}

function text(value: unknown, max: number, label: string, fallback = ''): string {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || value.length > max)
    fail(`${label}无效。`, 400, 'INVALID_DOCUMENT');
  return value;
}

function canvasContentLayout(document: unknown): string {
  const copy = JSON.parse(JSON.stringify(document)) as {
    revision?: unknown;
    nodes?: Array<{ imageInfo?: unknown }>;
  };
  if (copy && typeof copy === 'object' && !Array.isArray(copy)) {
    delete copy.revision;
    if (Array.isArray(copy.nodes)) {
      for (const node of copy.nodes) if (node && typeof node === 'object') delete node.imageInfo;
    }
  }
  return JSON.stringify(sortCanvasContent(copy));
}

function sortCanvasContent(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortCanvasContent);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.keys(value as Record<string, unknown>)
      .sort()
      .map((key) => [key, sortCanvasContent((value as Record<string, unknown>)[key])])
  );
}
/** File dimensions, plus the page's blurred preview while the image keeps the same size. */
function keepThumbhash(
  info: CanvasImageInfo | undefined,
  submitted: unknown
): CanvasImageInfo | undefined {
  const previous = submitted as Partial<CanvasImageInfo> | null | undefined;
  if (
    !info ||
    !previous ||
    previous.width !== info.width ||
    previous.height !== info.height ||
    !isCanvasThumbHash(previous.thumbhash)
  )
    return info;
  return { width: info.width, height: info.height, thumbhash: previous.thumbhash };
}

export type AudioScope = ReturnType<typeof voiceContext>;
export type AudioProgress = { operationId: string; jobId?: string; scope?: AudioScope };
export interface AudioReceipt {
  scope?: AudioScope;
  draft?: { mode?: string; prompt?: string; category?: string; targetLanguage?: string };
  receiptId?: string;
  operationId?: string;
  jobId?: string;
  snapshot?: object;
  id: string;
  status: 'unconfirmed' | 'ready' | 'rejected' | 'failed';
  error?: string;
  result?: object;
}

function audioFailureMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : '音频任务失败。';
}

const inFlightCanvasSaves = new Map<string, Promise<unknown>>();

export class MakerCanvasFiles {
  readonly root: string;

  constructor(projectRoot: string) {
    const root = fs.realpathSync(projectRoot);
    if (!fs.statSync(root).isDirectory() || fs.lstatSync(projectRoot).isSymbolicLink()) {
      fail('项目路径无效。', 400, 'UNSAFE_PATH');
    }
    this.root = root;
  }

  assertWritable(): void {
    this.assertStorageShape();
  }

  /** Optional display hints; never part of the canvas document or its source versions. */
  readPreviewImageIndex(): unknown {
    try {
      const file = this.safeProjectFile('.maker/canvases/image-previews.json');
      if (fs.statSync(file).size > CANVAS_JSON_LIMIT) return {};
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      return {};
    }
  }

  async writePreviewImageIndex(value: unknown): Promise<void> {
    this.assertStorageShape();
    await this.assertIgnored();
    const bytes = Buffer.from(JSON.stringify(value));
    if (bytes.length > CANVAS_JSON_LIMIT) return;
    this.atomicWrite(this.canvasDir(true)!, 'image-previews.json', bytes);
  }

  async assertWritableForGeneration(): Promise<void> {
    this.assertStorageShape();
    await this.assertIgnored();
  }

  importGeneratedImage(sourceRelativePath: string): string {
    this.assertStorageShape();
    if (!/^assets\/image\/[^/]+\.(?:png|jpg|jpeg|webp)$/i.test(sourceRelativePath)) {
      fail('生成图片路径无效。', 400, 'UNSAFE_PATH');
    }
    const source = this.safeProjectFile(sourceRelativePath);
    const extension = path.extname(source).toLowerCase().slice(1) || 'png';
    const name = `canvas-${randomUUID()}.${extension === 'jpeg' ? 'jpg' : extension}`;
    const folder = this.ensureDir(path.join(this.root, '.maker', 'canvases', 'images'));
    this.atomicWrite(folder, name, fs.readFileSync(source));
    return `.maker/canvases/images/${name}`;
  }

  importGeneratedVideo(canvasId: string, sourceRelativePath: string): string {
    this.assertStorageShape();
    if (!/^assets\/video\/[^/]+\.(?:mp4|mov|webm)$/i.test(sourceRelativePath)) {
      fail('生成视频路径无效。', 400, 'UNSAFE_PATH');
    }
    const source = this.safeProjectFile(sourceRelativePath);
    if (!ID.test(canvasId)) fail('画布标识无效。', 400, 'INVALID_ID');
    const extension = path.extname(source).toLowerCase().slice(1);
    const folder = this.ensureDir(path.join(this.root, '.maker', 'canvases', canvasId, 'videos'));
    const name = `video-${randomUUID()}.${extension}`;
    this.atomicWrite(folder, name, fs.readFileSync(source));
    return `.maker/canvases/${canvasId}/videos/${name}`;
  }

  async list(): Promise<CanvasSummary[]> {
    const folder = this.canvasDir(false);
    if (!folder) return [];
    const names = fs.readdirSync(folder).filter((name) => name.endsWith('.json'));
    const rows: CanvasSummary[] = [];
    for (const name of names) {
      try {
        const id = name.slice(0, -5);
        const document = this.read(id, false);
        const stat = fs.statSync(this.file(id));
        rows.push({
          id: document.id,
          title: document.title,
          revision: document.revision,
          updatedAt: stat.mtime.toISOString(),
        });
      } catch {
        /* 损坏的单张画布不挡住其他画布。 */
      }
    }
    return rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
  }

  async listTemplates(): Promise<CanvasWorkflowTemplate[]> {
    this.assertStorageShape();
    const folder = this.ensureDir(path.join(this.root, '.maker', 'canvases', 'templates'));
    return [
      ...builtinCanvasTemplates(),
      ...fs
        .readdirSync(folder)
        .filter(
          (name) =>
            ID.test(name.slice(0, -5)) &&
            name.endsWith('.json') &&
            !isBuiltinCanvasTemplate(name.slice(0, -5))
        )
        .map((name) => this.readTemplate(name.slice(0, -5))),
    ].filter((template) => canvasSupportsPlatform(template, 'local'));
  }

  async prepareTemplate(id: string, canvasId: string): Promise<CanvasWorkflowTemplate> {
    this.assertStorageShape();
    await this.assertIgnored();
    await this.load(canvasId);
    const preset = canvasPresets().find((template) => template.id === id);
    if (!preset) fail('预设模板不存在。', 404, 'NOT_FOUND');
    // Retired presets remain readable for existing references, but are absent from the catalog.
    const { assets: _assets, ...definition } = preset;
    const template: CanvasWorkflowTemplate = { ...structuredClone(definition), builtin: true };
    normalizeUi015Template(template);
    if (!canvasSupportsPlatform(template, 'local'))
      fail('此模板不适用于本地端。', 400, 'UNSUPPORTED_PLATFORM');
    if (template.id === '7e1cb6ad-732f-4dc3-a951-000000000015') {
      template.nodes = template.nodes.filter(
        (node) =>
          (node.type === 'image' && !template.edges.some((edge) => edge.to === node.id)) ||
          Boolean(node.uiRecognition) ||
          Boolean(node.uiBackground)
      );
      const kept = new Set(template.nodes.map((node) => node.id));
      template.edges = template.edges.filter((edge) => kept.has(edge.from) && kept.has(edge.to));
    }
    const needed = new Set(templateAssetPaths(template));
    const paths = new Map<string, string>();
    for (const [source, asset] of Object.entries(preset.assets)) {
      if (!needed.has(source)) continue;
      await readDemoResource(asset.resourceId);
      paths.set(source, demoResourceReference(asset.resourceId));
    }
    remapTemplateAssets(template, paths);
    for (const node of template.nodes) {
      if (node.sourceSnapshot)
        node.sourceSnapshot = snapshotCanvasSource(
          template.nodes.find((source) => source.id === node.sourceSnapshot!.nodeId)
        );
      if (node.sourceSnapshots)
        node.sourceSnapshots = node.sourceSnapshots.flatMap((snapshot) => {
          const oldSource = preset.nodes.find((source) => source.id === snapshot.nodeId);
          const newSource = template.nodes.find((source) => source.id === snapshot.nodeId);
          const next = snapshotCanvasSource(newSource);
          return next
            ? [
                {
                  ...next,
                  version:
                    snapshot.version === snapshotCanvasSource(oldSource)?.version
                      ? next.version
                      : snapshot.version,
                },
              ]
            : [];
        });
    }
    const parsed = this.parseTemplate(template);
    this.assertAssets({ nodes: parsed.nodes } as CanvasDocument);
    return { ...parsed, builtin: true };
  }

  async listTemplatePage(page = 1, query = '', category = '') {
    this.assertStorageShape();
    const folder = this.ensureDir(path.join(this.root, '.maker', 'canvases', 'templates'));
    return readTemplatePage(
      folder,
      (id) => this.readTemplate(id),
      page,
      query.slice(0, 80),
      templateCategory(category) || ''
    );
  }

  getTemplate(id: string): CanvasWorkflowTemplate {
    this.assertStorageShape();
    const preset = canvasPresets().find((template) => template.id === id);
    if (!preset) return this.readTemplate(id);
    const { assets: _assets, ...template } = preset;
    return JSON.parse(JSON.stringify({ ...template, builtin: true }));
  }

  async readTemplatePreviewImage(id: string, revision: number, nodeId: string, itemIndex?: number) {
    const template = this.getTemplate(id);
    if (template.revision !== revision) fail('模板已更新，请刷新列表。', 409, 'CONFLICT');
    const node = template.nodes.find((item) => item.id === nodeId);
    if (
      template.modelExample === 'voxel' &&
      itemIndex === undefined &&
      (node?.type === 'model-views' || node?.type === 'model')
    )
      return readVoxelExampleImage(node.type);
    const assetPath =
      nodeId === 'workflow-overview' && itemIndex === undefined
        ? template.workflowOverview
        : itemIndex === undefined
          ? node && ['image', 'sequence', 'animation', 'model-views'].includes(node.type)
            ? node.assetPath
            : undefined
          : node?.type === 'image-assets' && Number.isInteger(itemIndex) && itemIndex >= 0
            ? node.imageAssetsInfo?.items[itemIndex]?.assetPath
            : undefined;
    if (!assetPath) fail('模板没有此预览图片。', 404, 'NOT_FOUND');
    if (template.builtin) {
      const asset = canvasPresets().find((preset) => preset.id === id)!.assets[assetPath];
      if (!asset) fail('模板没有此预览图片。', 404, 'NOT_FOUND');
      const resource = demoResourceInfo(asset.resourceId);
      const resourceId = resource.thumbnail || asset.resourceId;
      return { bytes: await readDemoResource(resourceId), type: demoResourceInfo(resourceId).type };
    }
    const media = this.readMedia(assetPath);
    if (!media.type.startsWith('image/')) fail('只支持图片预览。', 400, 'INVALID_IMAGE');
    if (fs.statSync(media.file).size > 20 * 1024 * 1024)
      fail('图片超过 20 MiB。', 413, 'STORAGE_LIMIT');
    return { bytes: fs.readFileSync(media.file), type: media.type };
  }

  async readTemplatePreviewMedia(
    id: string,
    revision: number,
    nodeId: string,
    field?: string
  ): Promise<{ bytes?: Buffer; file?: string; type: string }> {
    const template = this.getTemplate(id);
    if (template.revision !== revision) fail('模板已更新，请刷新列表。', 409, 'CONFLICT');
    const node = template.nodes.find((item) => item.id === nodeId);
    const assetPath =
      field === 'avatar'
        ? node?.voiceInfo?.avatarAssetPath
        : node && ['audio', 'voice', 'video', 'video-source'].includes(node.type)
          ? node.assetPath
          : undefined;
    if (!assetPath) fail('模板没有此预览媒体。', 404, 'NOT_FOUND');
    if (template.builtin) {
      const asset = canvasPresets().find((preset) => preset.id === id)!.assets[assetPath];
      if (!asset) fail('模板没有此预览媒体。', 404, 'NOT_FOUND');
      const resource = demoResourceInfo(asset.resourceId);
      return { bytes: await readDemoResource(asset.resourceId), type: resource.type };
    }
    const media = await this.loadMedia(assetPath);
    return { file: media.file, type: media.type };
  }

  async readTemplateCover(
    id: string,
    revision: number,
    slot = 0
  ): Promise<{
    bytes: Buffer;
    type: string;
    source: boolean;
    animation?: ReturnType<typeof templateCoverAnimation>;
  }> {
    const template = this.getTemplate(id);
    if (template.revision !== revision) fail('模板已更新，请刷新列表。', 409, 'CONFLICT');
    const sourcePath = templateCoverSource(template, slot);
    if (!sourcePath) fail('模板没有此预览图片。', 404, 'NOT_FOUND');
    const animation = templateCoverAnimation(template, false, slot);
    const relative =
      '.maker/canvases/templates/' + id + '-cover-v5-' + slot + '-' + revision + '.png';
    if (fs.existsSync(path.join(this.root, relative))) {
      const file = this.safeProjectFile(relative);
      if (fs.statSync(file).size > 10 * 1024 * 1024) fail('缩略图过大。', 413, 'STORAGE_LIMIT');
      return {
        bytes: fs.readFileSync(file),
        type: 'image/png',
        source: false,
        animation: templateCoverAnimation(template, true, slot),
      };
    }
    if (template.builtin) {
      const asset = canvasPresets().find((preset) => preset.id === id)!.assets[sourcePath];
      const resource = demoResourceInfo(asset.resourceId);
      const resourceId = (!animation && resource.thumbnail) || asset.resourceId;
      return {
        bytes: await readDemoResource(resourceId),
        type: demoResourceInfo(resourceId).type,
        source: true,
        animation,
      };
    }
    const media = this.readMedia(sourcePath);
    if (fs.statSync(media.file).size > 20 * 1024 * 1024)
      fail('图片超过 20 MiB。', 413, 'STORAGE_LIMIT');
    return { bytes: fs.readFileSync(media.file), type: media.type, source: true, animation };
  }

  saveTemplateCover(id: string, revision: number, bytes: Buffer, slot = 0): void {
    const template = this.getTemplate(id);
    if (template.revision !== revision) fail('模板已更新，请刷新列表。', 409, 'CONFLICT');
    if (!templateCoverSource(template, slot)) fail('模板没有此预览图片。', 404, 'NOT_FOUND');
    const animation = templateCoverAnimation(template, true, slot);
    const width = animation ? Math.min(8, animation.frames.length) * 128 : 768;
    const height = animation ? Math.ceil(animation.frames.length / 8) * 128 : 768;
    if (
      bytes.length < 24 ||
      bytes.length > 10 * 1024 * 1024 ||
      !bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
      bytes.toString('ascii', 12, 16) !== 'IHDR' ||
      bytes.readUInt32BE(16) < 1 ||
      bytes.readUInt32BE(16) > width ||
      bytes.readUInt32BE(20) < 1 ||
      bytes.readUInt32BE(20) > height ||
      (animation && (bytes.readUInt32BE(16) !== width || bytes.readUInt32BE(20) !== height))
    )
      fail('缩略图 PNG 尺寸或大小不符合预览规格。', 400, 'INVALID_IMAGE');
    const folder = this.ensureDir(path.join(this.root, '.maker', 'canvases', 'templates'));
    this.atomicWrite(folder, id + '-cover-v5-' + slot + '-' + revision + '.png', bytes);
  }

  private removeTemplateCover(id: string, revision: number): void {
    const markers = ['-cover-', '-cover-v2-'];
    for (const version of [3, 4, 5])
      for (let slot = 0; slot < 5; slot++) markers.push('-cover-v' + version + '-' + slot + '-');
    for (const marker of markers) {
      const relative = '.maker/canvases/templates/' + id + marker + revision + '.png';
      if (fs.existsSync(path.join(this.root, relative)))
        fs.unlinkSync(this.safeProjectFile(relative));
    }
  }

  private readTemplate(id: string): CanvasWorkflowTemplate {
    if (!ID.test(id)) fail('模板标识无效。', 400, 'INVALID_ID');
    const file = this.safeProjectFile('.maker/canvases/templates/' + id + '.json');
    if (fs.statSync(file).size > CANVAS_JSON_LIMIT) fail('模板过大。', 413, 'STORAGE_LIMIT');
    return this.parseTemplate(JSON.parse(fs.readFileSync(file, 'utf8')));
  }

  private parseTemplate(input: CanvasWorkflowTemplate): CanvasWorkflowTemplate {
    validateCanvasPlatforms(input?.platforms);
    if (!input || !ID.test(input.id)) fail('模板标识无效。', 400, 'INVALID_ID');
    const name = text(input.name, 80, '模板名称').trim();
    if (!name) fail('请输入模板名称。', 400, 'INVALID_DOCUMENT');
    const parsed = this.parse(
      { ...input, title: name, viewport: { x: 0, y: 0, scale: 1 } },
      input.id
    );
    const template = createCanvasTemplateModel(randomUUID).snapshot(
      parsed,
      parsed.nodes.map((node) => node.id),
      name
    );
    const skills = templateSkills(input.skills);
    if (input.cliOnly !== undefined && typeof input.cliOnly !== 'boolean')
      fail('模板执行标识无效。', 400, 'INVALID_DOCUMENT');
    const description = text(input.description, 120, '模板说明').trim();
    if (
      input.previewChapters !== undefined &&
      (!Array.isArray(input.previewChapters) ||
        input.previewChapters.length > 12 ||
        input.previewChapters.some(
          (label) => typeof label !== 'string' || !label.trim() || label.length > 24
        ))
    )
      fail('模板预览章节无效。', 400, 'INVALID_DOCUMENT');
    const category = templateCategory(text(input.category, 20, '模板分类'));
    if (
      input.workflowOverview !== undefined &&
      (typeof input.workflowOverview !== 'string' ||
        !isLocalCanvasImagePath(input.workflowOverview))
    )
      fail('模板流程总图路径无效。', 400, 'INVALID_DOCUMENT');
    if (
      input.coverNodeId !== undefined &&
      !template.nodes.some((node) => node.id === input.coverNodeId)
    )
      fail('模板封面卡片不存在，请重新选择。', 400, 'INVALID_DOCUMENT');
    if (
      input.coverAssetPath !== undefined &&
      (typeof input.coverAssetPath !== 'string' || !isLocalCanvasImagePath(input.coverAssetPath))
    )
      fail('模板封面图路径无效。', 400, 'INVALID_DOCUMENT');
    return {
      ...template,
      id: input.id,
      revision: parsed.revision,
      ...(input.platforms ? { platforms: [...input.platforms] } : {}),
      ...(skills?.length ? { skills } : {}),
      ...(input.cliOnly ? { cliOnly: true } : {}),
      ...(description ? { description } : {}),
      ...(category ? { category } : {}),
      ...(input.coverNodeId ? { coverNodeId: input.coverNodeId } : {}),
      ...(input.coverAssetPath ? { coverAssetPath: input.coverAssetPath } : {}),
      ...(input.modelExample === 'voxel' ? { modelExample: input.modelExample } : {}),
      ...(input.workflowOverview ? { workflowOverview: input.workflowOverview } : {}),
      ...(input.previewChapters?.length ? { previewChapters: [...input.previewChapters] } : {}),
    };
  }

  async exportTemplate(id: string, revision: number): Promise<Buffer> {
    if (isBuiltinCanvasTemplate(id))
      fail('请先保存为自定义模板再导出。', 400, 'READ_ONLY_TEMPLATE');
    const template = this.getTemplate(id);
    if (template.revision !== revision) fail('模板已更新，请刷新列表后导出。', 409, 'CONFLICT');
    return exportTemplateArchive(template, (relative) => this.loadMedia(relative));
  }

  async importTemplate(bytes: Buffer): Promise<CanvasWorkflowTemplate> {
    const archive = await readTemplateArchive(bytes);
    const template = this.parseTemplate({ ...archive.template, id: randomUUID(), revision: 0 });
    const references = templateAssetPaths(template);
    if (
      references.length !== archive.assets.size ||
      references.some((file) => !archive.assets.has(file))
    )
      fail('模板素材清单不完整或包含无关文件。', 400, 'INVALID_TEMPLATE_ARCHIVE');
    this.assertStorageShape();
    await this.assertIgnored();
    const imported: string[] = [];
    const paths = new Map<string, string>();
    try {
      for (const source of references) {
        const content = archive.assets.get(source)!;
        const video = VIDEO_RELATIVE.test(source);
        const audio = AUDIO_RELATIVE.test(source);
        const videoType = source.endsWith('.webm')
          ? 'video/webm'
          : source.endsWith('.mov')
            ? 'video/quicktime'
            : 'video/mp4';
        const audioType = source.endsWith('.wav')
          ? 'audio/wav'
          : source.endsWith('.ogg')
            ? 'audio/ogg'
            : source.endsWith('.m4a')
              ? 'audio/mp4'
              : 'audio/mpeg';
        const destination = video
          ? this.writeVideo(template.id, content, videoType).relativePath
          : audio
            ? this.writeAudio(template.id, content, audioType).relativePath
            : (await this.importImage(content)).relativePath;
        imported.push(destination);
        paths.set(source, destination);
      }
      remapTemplateAssets(template, paths);
      return await this.saveTemplate(template);
    } catch (error) {
      for (const relative of imported) fs.unlinkSync(this.safeProjectFile(relative));
      throw error;
    }
  }

  async saveTemplate(input: CanvasWorkflowTemplate): Promise<CanvasWorkflowTemplate> {
    if (isBuiltinCanvasTemplate(input?.id))
      fail('预设模板不能覆盖，请保存为新模板。', 403, 'READ_ONLY_TEMPLATE');
    this.assertStorageShape();
    await this.assertIgnored();
    const template = this.parseTemplate(input);
    const folder = this.ensureDir(path.join(this.root, '.maker', 'canvases', 'templates'));
    const exists = fs.existsSync(path.join(folder, template.id + '.json'));
    const revision = exists ? this.readTemplate(template.id).revision : 0;
    if (revision !== template.revision)
      fail('模板已被修改或删除，请重新打开模板列表。', 409, 'CONFLICT');
    this.assertAssets({ nodes: template.nodes } as CanvasDocument);
    if (template.workflowOverview && !this.imageInfo(template.workflowOverview))
      fail('模板流程总图不可读。', 400, 'INVALID_IMAGE');
    if (template.coverAssetPath && !this.imageInfo(template.coverAssetPath))
      fail('模板封面图不可读。', 400, 'INVALID_IMAGE');
    const saved = { ...template, revision: revision + 1 };
    const bytes = Buffer.from(JSON.stringify(saved));
    if (bytes.length > CANVAS_JSON_LIMIT) fail('模板过大。', 413, 'STORAGE_LIMIT');
    this.atomicWrite(folder, template.id + '.json', bytes);
    this.removeTemplateCover(template.id, revision);
    return saved;
  }

  async deleteTemplate(id: string, revision: number): Promise<void> {
    if (isBuiltinCanvasTemplate(id)) fail('预设模板不能删除。', 403, 'READ_ONLY_TEMPLATE');
    this.assertStorageShape();
    const template = this.readTemplate(id);
    if (template.revision !== revision) fail('模板已被修改，请重新打开模板列表。', 409, 'CONFLICT');
    fs.unlinkSync(this.safeProjectFile('.maker/canvases/templates/' + id + '.json'));
    this.removeTemplateCover(id, revision);
  }

  async create(title?: string, template: CanvasCreateTemplate = 'empty'): Promise<CanvasDocument> {
    this.assertStorageShape();
    await this.assertIgnored();
    const sequenceTemplate = template === 'sequence' ? this.findSequenceTemplate(title) : undefined;
    if (template === 'sequence' && !sequenceTemplate) {
      fail(
        '当前项目没有可复用的已保存序列帧示例，请先完成并保存一条序列帧流程。',
        409,
        'TEMPLATE_UNAVAILABLE'
      );
    }
    const document =
      sequenceTemplate ?? (template === 'empty' ? emptyDocument(title) : starterDocument(title));
    const folder =
      template === 'empty'
        ? undefined
        : this.ensureDir(path.join(this.root, '.maker', 'canvases', 'images'));
    const written: string[] = [];
    try {
      if (!sequenceTemplate && template !== 'empty') {
        document.nodes.forEach((node, index) => {
          const name = path.basename(node.assetPath!);
          node.assetPath = '.maker/canvases/images/' + name;
          this.atomicWrite(folder!, name, Buffer.from(STARTER_IMAGE_BASE64[index], 'base64'));
          written.push(path.join(folder!, name));
        });
      }
      for (const node of document.nodes)
        if (node.type === 'image' && node.assetPath)
          node.imageInfo = this.imageInfo(node.assetPath);
      this.write(document);
    } catch (error) {
      for (const filename of written) fs.rmSync(filename, { force: true });
      if (sequenceTemplate) {
        fs.rmSync(path.join(this.root, '.maker', 'canvases', document.id), {
          recursive: true,
          force: true,
        });
      }
      throw error;
    }
    return document;
  }

  private findSequenceTemplate(title?: string): CanvasDocument | undefined {
    const folder = this.canvasDir(false);
    if (!folder) return undefined;
    const candidates = fs
      .readdirSync(folder)
      .filter((name) => /^[0-9a-f-]{36}\.json$/i.test(name))
      .map((name) => {
        try {
          const id = name.slice(0, -5);
          const document = this.read(id);
          if (!document.nodes.some((node) => node.type === 'sequence')) return undefined;
          return { document, updatedAt: fs.statSync(path.join(folder, name)).mtimeMs };
        } catch {
          return undefined;
        }
      })
      .filter((value): value is { document: CanvasDocument; updatedAt: number } => Boolean(value))
      .sort((left, right) => right.updatedAt - left.updatedAt);
    const source = candidates[0]?.document;
    if (!source) return undefined;

    const sequenceNodes = source.nodes.filter((node) => node.type === 'sequence');
    const sequence = sequenceNodes
      .slice()
      .sort(
        (left, right) =>
          Number(Boolean(right.frameSetInfo && right.assetPath)) -
            Number(Boolean(left.frameSetInfo && left.assetPath)) ||
          left.y - right.y ||
          left.x - right.x ||
          left.id.localeCompare(right.id)
      )[0];
    if (!sequence?.sourceVideoId) return undefined;

    const sourceVideo = source.nodes.find(
      (node) => node.id === sequence.sourceVideoId && node.type === 'video-source'
    );
    if (!sourceVideo) return undefined;

    const keepIds = new Set<string>([sequence.id, sourceVideo.id]);
    const sourceImageIds = source.edges
      .filter((edge) => edge.kind === 'image-to-video' && edge.to === sourceVideo.id)
      .map((edge) => edge.from)
      .filter((id) => source.nodes.some((node) => node.id === id && node.type === 'image'));
    if (sourceVideo.generation?.sourceImageId)
      sourceImageIds.push(sourceVideo.generation.sourceImageId);
    const sourceImageId = sourceImageIds.find((id) =>
      source.nodes.some((node) => node.id === id && node.type === 'image')
    );
    for (const id of sourceImageIds) keepIds.add(id);

    const animationEdge = source.edges.find(
      (edge) => edge.kind === 'sequence-animation' && edge.from === sequence.id
    );
    if (
      animationEdge &&
      source.nodes.some((node) => node.id === animationEdge.to && node.type === 'animation')
    ) {
      keepIds.add(animationEdge.to);
    }

    const sectionIds = new Set(
      source.nodes
        .filter((node) => keepIds.has(node.id) && node.sectionId)
        .map((node) => node.sectionId!)
    );
    sectionIds.forEach((id) => {
      if (source.nodes.some((node) => node.id === id && node.type === 'section')) keepIds.add(id);
    });

    const canvasId = randomUUID();
    const ids = new Map([...keepIds].map((id) => [id, randomUUID()]));
    const videoFolder = this.ensureDir(
      path.join(this.root, '.maker', 'canvases', canvasId, 'videos')
    );
    const nodes = source.nodes
      .filter((node) => keepIds.has(node.id))
      .map((node) => {
        const copy: CanvasNode = JSON.parse(JSON.stringify(node));
        copy.id = ids.get(node.id)!;
        if (copy.sectionId) {
          copy.sectionId = ids.get(copy.sectionId);
          if (!copy.sectionId) delete copy.sectionId;
        }
        if (copy.sourceVideoId) copy.sourceVideoId = ids.get(copy.sourceVideoId);
        if (copy.generation?.sourceImageId) {
          copy.generation.sourceImageId = ids.get(copy.generation.sourceImageId);
          if (!copy.generation.sourceImageId) delete copy.generation.sourceImageId;
        }
        if (copy.generation?.sourceImageIds) {
          copy.generation.sourceImageIds = copy.generation.sourceImageIds.flatMap((id) => {
            const mapped = ids.get(id);
            return mapped ? [mapped] : [];
          });
        }
        if (copy.generationDraft?.sourceImageId) {
          copy.generationDraft.sourceImageId = ids.get(copy.generationDraft.sourceImageId);
          if (!copy.generationDraft.sourceImageId) delete copy.generationDraft.sourceImageId;
        }
        if (copy.generationDraft?.sourceImageIds) {
          copy.generationDraft.sourceImageIds = copy.generationDraft.sourceImageIds.flatMap(
            (id) => {
              const mapped = ids.get(id);
              return mapped ? [mapped] : [];
            }
          );
          if (!copy.generationDraft.sourceImageIds.length)
            delete copy.generationDraft.sourceImageIds;
        }
        if (copy.sourceSnapshot) {
          copy.sourceSnapshot.nodeId =
            ids.get(copy.sourceSnapshot.nodeId) || copy.sourceSnapshot.nodeId;
        }
        for (const snapshot of copy.sourceSnapshots || [])
          snapshot.nodeId = ids.get(snapshot.nodeId) || snapshot.nodeId;
        if (
          copy.type === 'video-source' &&
          copy.assetPath &&
          !isDemoResourceReference(copy.assetPath)
        ) {
          const sourceFile = this.readMedia(copy.assetPath).file;
          const extension = path.extname(sourceFile).toLowerCase().slice(1);
          const name = 'video-' + randomUUID() + '.' + extension;
          const destination = path.join(videoFolder, name);
          fs.copyFileSync(sourceFile, destination);
          copy.assetPath = '.maker/canvases/' + canvasId + '/videos/' + name;
          if (copy.assetVersion) copy.assetVersion = { ...copy.assetVersion, path: copy.assetPath };
        }
        return copy;
      });
    for (const copy of nodes) {
      for (const snapshot of [
        ...(copy.sourceSnapshots || []),
        ...(copy.sourceSnapshot ? [copy.sourceSnapshot] : []),
      ]) {
        const oldSource = source.nodes.find((node) => ids.get(node.id) === snapshot.nodeId);
        const newSource = nodes.find((node) => node.id === snapshot.nodeId);
        if (snapshot.version === snapshotCanvasSource(oldSource)?.version && newSource)
          snapshot.version = snapshotCanvasSource(newSource)!.version;
      }
    }
    const edges = source.edges
      .filter((edge) => keepIds.has(edge.from) && keepIds.has(edge.to))
      .map((edge) => ({
        ...edge,
        id: randomUUID(),
        from: ids.get(edge.from)!,
        to: ids.get(edge.to)!,
      }));
    return {
      id: canvasId,
      title: title?.slice(0, 80) || '序列帧模板画布',
      ...(sourceImageId
        ? {
            templateFlow: {
              imageId: ids.get(sourceImageId)!,
              videoId: ids.get(sourceVideo.id)!,
              sequenceId: ids.get(sequence.id)!,
              ...(animationEdge && ids.has(animationEdge.to)
                ? { animationId: ids.get(animationEdge.to)! }
                : {}),
              duration: Math.min(8, Math.max(4, Math.round(sourceVideo.videoInfo?.duration || 4))),
              stage: 'image' as const,
            },
          }
        : {}),
      revision: 0,
      viewport: { ...source.viewport },
      nodes,
      edges,
    };
  }

  private saveQueueKey(id: string): string {
    return `${path.resolve(this.root)}\0${id.toLowerCase()}`;
  }

  async load(id: string): Promise<CanvasDocument> {
    const pending = inFlightCanvasSaves.get(this.saveQueueKey(id));
    if (pending) await pending.catch(() => {});
    const document = this.read(id, false);
    for (const node of document.nodes)
      if (node.type === 'image' && node.assetPath)
        node.imageInfo = keepThumbhash(this.imageInfo(node.assetPath), node.imageInfo);
    return document;
  }

  imageInfo(assetPath: string): CanvasImageInfo | undefined {
    try {
      return readImageDimensions(this.readMedia(assetPath).file);
    } catch {
      return undefined;
    }
  }

  async getActiveCanvasId(): Promise<string | undefined> {
    const folder = this.canvasDir(false);
    if (!folder) return undefined;
    const filename = path.join(folder, 'active');
    if (!fs.existsSync(filename)) return undefined;
    if (fs.lstatSync(filename).isSymbolicLink())
      fail('活动画布记录不能是符号链接。', 400, 'UNSAFE_PATH');
    const id = fs.readFileSync(filename, 'utf8').trim();
    if (!ID.test(id)) return undefined;
    try {
      this.read(id, false);
      return id;
    } catch {
      return undefined;
    }
  }

  async setActiveCanvasId(id: string): Promise<void> {
    this.assertStorageShape();
    await this.assertIgnored();
    this.read(id, false);
    this.atomicWrite(this.canvasDir(true)!, 'active', Buffer.from(id));
  }

  private baselineMatches(current: CanvasDocument, baseLayout: string): boolean {
    let baseline: unknown;
    try {
      baseline = JSON.parse(baseLayout);
    } catch {
      return false;
    }
    if (!baseline || typeof baseline !== 'object' || Array.isArray(baseline)) return false;
    try {
      const normalized = this.parse(
        { ...(baseline as Record<string, unknown>), id: current.id, revision: current.revision },
        current.id,
        false
      );
      return canvasContentLayout(normalized) === canvasContentLayout(current);
    } catch {
      return false;
    }
  }
  async save(id: string, input: unknown, baseRevision: number): Promise<CanvasDocument> {
    const key = this.saveQueueKey(id);
    const previous = inFlightCanvasSaves.get(key);
    const run = (async () => {
      if (previous) await previous.catch(() => {});
      return this.saveUnlocked(id, input, baseRevision);
    })();
    inFlightCanvasSaves.set(key, run);
    try {
      return await run;
    } finally {
      if (inFlightCanvasSaves.get(key) === run) inFlightCanvasSaves.delete(key);
    }
  }

  private async saveUnlocked(
    id: string,
    input: unknown,
    baseRevision: number
  ): Promise<CanvasDocument> {
    this.assertStorageShape();
    await this.assertIgnored();
    const current = this.read(id);
    const submitted =
      input && typeof input === 'object' && !Array.isArray(input)
        ? { ...(input as Record<string, unknown>) }
        : null;
    const overwrite = submitted?.overwrite === true;
    const baseLayout =
      submitted && typeof submitted.baseLayout === 'string' && submitted.baseLayout
        ? submitted.baseLayout
        : undefined;
    if (submitted) {
      delete submitted.overwrite;
      delete submitted.baseLayout;
    }
    const base = overwrite ? current.revision : baseRevision;
    if (
      current.revision !== base ||
      (!overwrite && baseLayout !== undefined && !this.baselineMatches(current, baseLayout))
    ) {
      fail('画布已被其他保存更新。请保留当前编辑，刷新后再合并。', 409, 'CONFLICT');
    }
    const next = this.parse(submitted ?? input, id);
    next.revision = current.revision + 1;
    const unavailableImages = this.assertAssets(next, true, new Set(templateAssetPaths(current)));
    const archives =
      uiArchiveFingerprint(current) === uiArchiveFingerprint(next)
        ? []
        : await prepareUiWorkflowArchives(
            next,
            async (relative) => new Blob([fs.readFileSync(this.readMedia(relative).file)]),
            { skipUnavailableDemoResources: true, unavailableImages }
          );
    const latest = this.read(id);
    if (
      latest.revision !== base ||
      (!overwrite && baseLayout !== undefined && !this.baselineMatches(latest, baseLayout))
    )
      fail('画布已被其他保存更新。请保留当前编辑，刷新后再合并。', 409, 'CONFLICT');
    this.writeUiArchives(archives);
    this.write(next);
    return next;
  }

  listUiArchives(canvasId?: string): UiWorkflowArchive[] {
    this.assertStorageShape();
    if (canvasId && !ID.test(canvasId)) fail('画布标识无效。', 400, 'INVALID_ID');
    const relative = '.maker/canvases/ui-archives';
    const root = path.join(this.root, relative);
    if (!fs.existsSync(root)) return [];
    if (fs.lstatSync(root).isSymbolicLink())
      fail('UI 归档目录不能是符号链接。', 400, 'UNSAFE_PATH');
    const records: UiWorkflowArchive[] = [];
    for (const uiId of fs.readdirSync(root)) {
      if (
        !/^[a-f0-9-]{36}_[a-f0-9-]{36}$/i.test(uiId) ||
        (canvasId && !uiId.startsWith(canvasId + '_'))
      )
        continue;
      const uiFolder = path.join(root, uiId);
      if (fs.lstatSync(uiFolder).isSymbolicLink() || !fs.statSync(uiFolder).isDirectory())
        fail('UI 归档目录无效。', 400, 'UNSAFE_PATH');
      for (const revision of fs.readdirSync(uiFolder)) {
        if (!/^(bbox|assets)-[a-f0-9]{64}$/.test(revision)) continue;
        const directory = relative + '/' + uiId + '/' + revision;
        const marker = directory + '/workflow.json';
        if (!fs.existsSync(path.join(this.root, marker))) continue;
        if (fs.lstatSync(path.join(this.root, directory)).isSymbolicLink())
          fail('UI 归档不能是符号链接。', 400, 'UNSAFE_PATH');
        const record = JSON.parse(
          fs.readFileSync(this.safeProjectFile(marker), 'utf8')
        ) as UiWorkflowArchive;
        if (
          record.directory !== directory ||
          record.uiId !== uiId ||
          record.revision !== revision ||
          record.bboxPath !== directory + '/bbox.json' ||
          (record.bindingsPath && record.bindingsPath !== directory + '/bindings.json')
        )
          fail('UI 归档索引不匹配。', 400, 'INVALID_DOCUMENT');
        this.safeProjectFile(record.bboxPath);
        if (record.bindingsPath) this.safeProjectFile(record.bindingsPath);
        records.push({
          ...record,
          savedAt: record.savedAt || fs.statSync(this.safeProjectFile(marker)).mtime.toISOString(),
        });
      }
    }
    return records.sort((left, right) => right.savedAt!.localeCompare(left.savedAt!));
  }

  async archiveUi(canvasId: string): Promise<UiWorkflowArchive[]> {
    this.assertStorageShape();
    await this.assertIgnored();
    const document = this.read(canvasId);
    const archives = await prepareUiWorkflowArchives(
      document,
      async (relative) => new Blob([fs.readFileSync((await this.loadMedia(relative)).file)])
    );
    this.writeUiArchives(archives);
    return this.listUiArchives(canvasId);
  }

  private writeUiArchives(archives: Awaited<ReturnType<typeof prepareUiWorkflowArchives>>): void {
    for (const archive of archives) {
      const relative = archive.record.directory;
      const final = path.join(this.root, relative);
      const parent = this.ensureDir(path.dirname(final));
      if (fs.existsSync(final)) {
        if (fs.lstatSync(final).isSymbolicLink())
          fail('UI 归档不能是符号链接。', 400, 'UNSAFE_PATH');
        for (const file of archive.files) {
          if (!fs.readFileSync(this.safeProjectFile(relative + '/' + file.name)).equals(file.bytes))
            fail('已有 UI 归档被修改，不会覆盖：' + relative, 409, 'CONFLICT');
        }
        continue;
      }
      const staging = this.ensureDir(path.join(parent, randomUUID() + '.tmp'));
      try {
        for (const file of archive.files) {
          if (
            file.name.split('/').some((part) => !part || part === '.' || part === '..') ||
            /[\\:]/.test(file.name)
          )
            fail('UI 归档文件名无效。', 400, 'UNSAFE_PATH');
          const folder = this.ensureDir(path.join(staging, path.dirname(file.name)));
          this.atomicWrite(folder, path.basename(file.name), file.bytes);
        }
        this.atomicWrite(
          staging,
          'workflow.json',
          Buffer.from(
            JSON.stringify({ ...archive.record, savedAt: new Date().toISOString() }, null, 2)
          )
        );
        fs.renameSync(staging, final);
      } catch (error) {
        fs.rmSync(staging, { recursive: true, force: true });
        throw error;
      }
    }
  }

  async importImage(bytes: Buffer, resourceCanvasId?: string): Promise<{ relativePath: string }> {
    this.assertStorageShape();
    await this.assertIgnored();
    if (bytes.length < 12 || bytes.length > 20 * 1024 * 1024) {
      fail('图片为空或超过 20 MiB。', 413, 'STORAGE_LIMIT');
    }
    const extension = extensionOf(bytes);
    if (!extension) fail('只接受 PNG、JPEG 或 WebP。', 400, 'INVALID_IMAGE');
    if (resourceCanvasId !== undefined) {
      await this.load(resourceCanvasId);
      if (extension !== 'png') fail('资源包只接受 PNG。', 400, 'INVALID_IMAGE');
      const relativePath =
        '.maker/canvases/' + resourceCanvasId + '/resources/' + randomUUID() + '.png';
      const folder = this.ensureDir(path.dirname(path.join(this.root, relativePath)));
      this.atomicWrite(folder, path.basename(relativePath), bytes);
      return { relativePath };
    }
    const folder = this.ensureDir(path.join(this.root, '.maker', 'canvases', 'images'));
    const name = `canvas-${randomUUID()}.${extension}`;
    const relativePath = `.maker/canvases/images/${name}`;
    this.atomicWrite(folder, name, bytes);
    return { relativePath };
  }

  async importVideo(
    canvasId: string,
    bytes: Buffer,
    contentType: string
  ): Promise<{ relativePath: string }> {
    this.assertStorageShape();
    await this.assertIgnored();
    await this.load(canvasId);
    return this.writeVideo(canvasId, bytes, contentType);
  }

  /** Per-card local receipts keep paid results available after a tab or console closes. */
  private audioReceiptPath(canvasId: string, nodeId: unknown, action: unknown): string {
    if (
      !ID.test(canvasId) ||
      typeof nodeId !== 'string' ||
      !ID.test(nodeId) ||
      (action !== 'generate' && action !== 'separate' && action !== 'register-voice')
    )
      fail('缺少原音频卡标识。', 400, 'INVALID_ID');
    return '.maker/canvases/' + canvasId + '/audio-requests/' + nodeId + '-' + action + '.json';
  }

  private voiceReceiptPath(relative: string, scope: AudioScope): string {
    const key = createHash('sha256')
      .update(JSON.stringify([scope.env, scope.projectId]))
      .digest('hex');
    return relative.slice(0, -5) + '-' + key + '.json';
  }

  private readReceiptFile(relative: string): AudioReceipt | undefined {
    if (!fs.lstatSync(path.join(this.root, relative), { throwIfNoEntry: false })) return undefined;
    return JSON.parse(fs.readFileSync(this.safeProjectFile(relative), 'utf8')) as AudioReceipt;
  }

  readAudioReceipt(
    canvasId: string,
    nodeId: unknown,
    action: unknown,
    scope?: AudioScope
  ): AudioReceipt | undefined {
    const relative = this.audioReceiptPath(canvasId, nodeId, action);
    if (action !== 'register-voice') return this.readReceiptFile(relative);
    const owner = scope ?? voiceContext(this.root);
    const scoped = this.readReceiptFile(this.voiceReceiptPath(relative, owner));
    if (scoped) return scoped;
    const legacy = this.readReceiptFile(relative);
    if (!legacy || legacy.status !== 'ready') return legacy;
    const result = legacy.result as { fileId?: string } | undefined;
    if (!result?.fileId || !isFileIdReferenced(readRegistry(this.root), owner, result.fileId))
      return undefined;
    return { ...legacy, result: { ...result, ...owner } };
  }

  async recoverAudioRequest(
    canvasId: string,
    nodeId: unknown,
    action: unknown,
    recover: (record: AudioReceipt, jobId: string) => Promise<object | undefined>
  ): Promise<AudioReceipt | undefined> {
    const record = this.readAudioReceipt(canvasId, nodeId, action);
    if (record?.status !== 'unconfirmed' || !record.jobId || action === 'register-voice')
      return record;
    const relative = this.audioReceiptPath(canvasId, nodeId, action);
    const folder = this.ensureDir(path.dirname(path.join(this.root, relative)));
    const name = path.basename(relative);
    const release = await claimUiSaveLock(
      path.join(folder, name + '.lock'),
      () => new CanvasStoreError('原请求仍在执行。', 409, 'AUDIO_BUSY')
    ).catch((error) => {
      if (error instanceof CanvasStoreError && error.code === 'AUDIO_BUSY') return undefined;
      throw error;
    });
    if (!release) return this.readAudioReceipt(canvasId, nodeId, action);
    try {
      const current = this.readAudioReceipt(canvasId, nodeId, action);
      if (current?.id !== record.id || current.status !== 'unconfirmed' || !current.jobId)
        return current;
      try {
        const result = await recover(current, current.jobId);
        if (!result) return current;
        current.status = 'ready';
        current.result = { ...result, receiptId: current.id };
      } catch (error) {
        if (!(error as { terminalFailure?: boolean })?.terminalFailure) throw error;
        current.status = 'failed';
        current.error = audioFailureMessage(error);
      }
      this.atomicWrite(folder, name, Buffer.from(JSON.stringify(current)));
      return current;
    } finally {
      await release();
    }
  }

  async recordAudioRequest(
    canvasId: string,
    nodeId: unknown,
    action: unknown,
    previousId: unknown,
    run: (progress: (ids: AudioProgress) => void) => Promise<object>,
    snapshot?: object,
    draft?: AudioReceipt['draft'],
    scope?: AudioScope
  ) {
    let relative = this.audioReceiptPath(canvasId, nodeId, action);
    if (action === 'register-voice')
      relative = this.voiceReceiptPath(relative, scope ?? voiceContext(this.root));
    const folder = this.ensureDir(path.dirname(path.join(this.root, relative)));
    const name = path.basename(relative);
    const release = await claimUiSaveLock(
      path.join(folder, name + '.lock'),
      () => new CanvasStoreError('原请求仍在执行。稍后查看原结果。', 409, 'AUDIO_BUSY')
    );
    try {
      const previous = this.readAudioReceipt(canvasId, nodeId, action, scope);
      if ((previous?.id || null) !== (previousId || null))
        fail('已有新的请求记录，请先查看原结果。', 409, 'AUDIO_BUSY');
      const id = randomUUID();
      const write = (record: AudioReceipt) =>
        this.atomicWrite(folder, name, Buffer.from(JSON.stringify(record)));
      if (previous?.status === 'unconfirmed')
        fail('原请求尚未确认，请先核对原任务和积分。', 409, 'AUDIO_BUSY');
      if (previous?.status === 'ready') {
        const saved = await this.load(canvasId);
        const card = saved.nodes.find((node) => node.id === nodeId);
        const prior = previous.result as {
          fileId?: string;
          relativePath?: string;
          stems?: Array<{ relativePath: string }>;
        };
        const applied =
          action === 'register-voice'
            ? !!prior.fileId && card?.voiceInfo?.fileId === prior.fileId
            : action === 'separate'
              ? prior.stems?.every((stem) =>
                  saved.nodes.some((node) => node.assetPath === stem.relativePath)
                )
              : card?.audioInfo?.receiptId === previous.id ||
                (!previous.receiptId &&
                  !!prior.relativePath &&
                  card?.assetPath === prior.relativePath);
        if (!applied) fail('请先取回并保存原请求结果。', 409, 'AUDIO_BUSY');
      }
      const pending: AudioReceipt = {
        id,
        receiptId: id,
        status: 'unconfirmed',
        snapshot,
        draft,
        scope,
      };
      write(pending);
      let result: object;
      try {
        result = await run((ids) => {
          Object.assign(pending, ids);
          write(pending);
        });
      } catch (error) {
        const status = (error as { status?: number })?.status;
        const notStarted = (error as { operationNotStarted?: boolean })?.operationNotStarted;
        const terminalFailure = Boolean((error as { terminalFailure?: boolean })?.terminalFailure);
        if (terminalFailure) {
          write({
            ...pending,
            status: 'failed',
            error: audioFailureMessage(error),
          });
        } else if (
          !pending.jobId &&
          (notStarted === true ||
            (notStarted === undefined &&
              !pending.operationId &&
              status &&
              status >= 400 &&
              status < 500 &&
              status !== 408))
        ) {
          write({ ...pending, status: 'rejected' });
        }
        throw error;
      }
      const completed = { ...result, receiptId: id };
      write({ ...pending, status: 'ready', result: completed });
      return completed;
    } finally {
      await release();
    }
  }

  /** Allocate one basename for the clip and its sidecars, then append its project manifest entry. */
  async exportAudioAsset(
    category: string,
    basename: string,
    parts: Array<{ ext: string; bytes: Buffer }>,
    entry: Record<string, unknown>
  ) {
    if (
      !['sfx', 'voice', 'bgm', 'scene', 'stem'].includes(category) ||
      !basename ||
      /[/\\:]/u.test(basename) ||
      Array.from(basename).some((ch) => ch.charCodeAt(0) < 32) ||
      !parts.length ||
      parts.some((part) => !['.mp3', '.ogg', '.wav', '.m4a', '.jsonl', '.srt'].includes(part.ext))
    )
      fail('音频导出路径无效。', 400, 'UNSAFE_PATH');
    const lockDir = this.canvasDir(true)!;
    const release = await claimUiSaveLock(
      path.join(lockDir, 'audio-export.lock'),
      () => new CanvasStoreError('另一批音频正在导出，请稍后重试。', 409, 'AUDIO_EXPORT_BUSY')
    );
    const created: string[] = [];
    try {
      const folder = this.ensureDir(path.join(this.root, 'assets', 'audio', category));
      const manifestDir = path.dirname(folder);
      const manifestFile = path.join(manifestDir, 'audio-manifest.json');
      const manifest = fs.lstatSync(manifestFile, { throwIfNoEntry: false })
        ? JSON.parse(
            fs.readFileSync(this.safeProjectFile('assets/audio/audio-manifest.json'), 'utf8')
          )
        : { items: [] };
      if (!Array.isArray(manifest?.items))
        fail('音频清单格式无效，请检查已有清单。', 409, 'INVALID_MANIFEST');
      const prefix = 'assets/audio/' + category + '/';
      const used = new Set(
        fs.readdirSync(folder).map((name) => path.parse(name).name.toLowerCase())
      );
      for (const item of manifest.items)
        if (typeof item?.file === 'string' && item.file.startsWith(prefix))
          used.add(path.parse(item.file).name.toLowerCase());
      let name = basename;
      for (let version = 2; used.has(name.toLowerCase()); version++)
        name = basename + '-' + version;
      for (const part of parts) {
        const target = path.join(folder, name + part.ext);
        const fd = fs.openSync(target, 'wx', 0o600);
        created.push(target);
        try {
          fs.writeFileSync(fd, part.bytes);
        } finally {
          fs.closeSync(fd);
        }
      }
      const [relativePath, ...sidecars] = parts.map((p) => prefix + name + p.ext);
      manifest.items.push({ ...entry, file: relativePath, sidecars });
      this.atomicWrite(
        manifestDir,
        'audio-manifest.json',
        Buffer.from(JSON.stringify({ ...manifest, updatedAt: new Date().toISOString() }, null, 2))
      );
      return { relativePath, sidecars };
    } catch (error) {
      for (const file of created) fs.unlinkSync(file);
      throw error;
    } finally {
      await release();
    }
  }

  async importAudio(
    canvasId: string,
    bytes: Buffer,
    contentType: string
  ): Promise<{ relativePath: string }> {
    this.assertStorageShape();
    await this.assertIgnored();
    await this.load(canvasId);
    return this.writeAudio(canvasId, bytes, contentType);
  }

  private writeAudio(
    canvasId: string,
    bytes: Buffer,
    contentType: string
  ): { relativePath: string } {
    if (bytes.length < 16 || bytes.length > MAX_AUDIO_BYTES) {
      fail('音频为空或超过 50 MiB。', 413, 'STORAGE_LIMIT');
    }
    const extension = audioExtension(bytes, contentType);
    if (!extension) fail('只接受 MP3、WAV、OGG 或 M4A 音频。', 400, 'INVALID_AUDIO');
    const folder = this.ensureDir(path.join(this.root, '.maker', 'canvases', canvasId, 'audio'));
    const name = 'audio-' + randomUUID() + '.' + extension;
    const relativePath = path
      .relative(this.root, path.join(folder, name))
      .split(path.sep)
      .join('/');
    this.atomicWrite(folder, name, bytes);
    return { relativePath };
  }

  private writeVideo(
    canvasId: string,
    bytes: Buffer,
    contentType: string
  ): { relativePath: string } {
    if (bytes.length < 12 || bytes.length > MAX_VIDEO_BYTES) {
      fail('视频为空或超过 100 MiB。', 413, 'STORAGE_LIMIT');
    }
    const extension = videoExtension(bytes, contentType);
    if (!extension) fail('只接受 MP4、MOV 或 WebM 视频。', 400, 'INVALID_VIDEO');
    const folder = this.ensureDir(path.join(this.root, '.maker', 'canvases', canvasId, 'videos'));
    const name = 'video-' + randomUUID() + '.' + extension;
    const relativePath = path
      .relative(this.root, path.join(folder, name))
      .split(path.sep)
      .join('/');
    this.atomicWrite(folder, name, bytes);
    return { relativePath };
  }

  /** Restore only requested media; opening and autosaving documents never wait for downloads. */
  async loadMedia(relativePath: string): Promise<{ file: string; type: string }> {
    try {
      return this.readMedia(relativePath);
    } catch (error) {
      if (!(error instanceof CanvasStoreError) || error.code !== 'DEMO_RESOURCE_UNAVAILABLE')
        throw error;
      const resourceId = demoResourceIdFromReference(relativePath);
      if (!resourceId) throw error;
      try {
        await readDemoResource(resourceId);
      } catch {
        throw error;
      }
      return this.readMedia(relativePath);
    }
  }

  readMedia(relativePath: string): { file: string; type: string } {
    const demo = isDemoResourceReference(relativePath);
    if (
      !isLocalCanvasImagePath(relativePath) &&
      !VIDEO_RELATIVE.test(relativePath) &&
      !AUDIO_RELATIVE.test(relativePath) &&
      !RESOURCE_RELATIVE.test(relativePath)
    ) {
      fail('素材路径无效。', 400, 'UNSAFE_PATH');
    }
    if (relativePath.startsWith('maker-demo/') && !demo)
      fail('模板素材路径无效。', 400, 'UNSAFE_PATH');
    const cached = demo ? resolveDemoResourceFile(relativePath) : undefined;
    if (demo && !cached)
      fail(
        '模板素材缓存缺失或损坏。请联网后重试当前操作；已退役且无缓存的素材需重新导入。',
        404,
        'DEMO_RESOURCE_UNAVAILABLE'
      );
    const target = cached || path.join(this.root, relativePath);
    if (!fs.existsSync(target) || fs.lstatSync(target).isSymbolicLink()) {
      fail('素材不存在或不允许使用链接。', 404, 'UNSAFE_PATH');
    }
    const real = fs.realpathSync(target);
    if ((!demo && !inside(this.root, real)) || !fs.statSync(real).isFile()) {
      fail('素材超出当前项目。', 400, 'UNSAFE_PATH');
    }
    const lower = relativePath.toLowerCase();
    const type = lower.endsWith('.png')
      ? 'image/png'
      : lower.endsWith('.webp')
        ? 'image/webp'
        : lower.endsWith('.jpg')
          ? 'image/jpeg'
          : lower.endsWith('.mp3')
            ? 'audio/mpeg'
            : lower.endsWith('.wav')
              ? 'audio/wav'
              : lower.endsWith('.ogg')
                ? 'audio/ogg'
                : lower.endsWith('.m4a')
                  ? 'audio/mp4'
                  : lower.endsWith('.webm')
                    ? 'video/webm'
                    : lower.endsWith('.mov')
                      ? 'video/quicktime'
                      : 'video/mp4';
    return { file: real, type };
  }

  /** Read a user-provided PNG from the project without treating it as a canvas media reference. */
  readProjectPng(relativePath: string, maxBytes = 20 * 1024 * 1024): Buffer {
    if (
      !relativePath ||
      path.isAbsolute(relativePath) ||
      relativePath.includes('\\') ||
      relativePath.split('/').some((part) => !part || part === '.' || part === '..') ||
      !relativePath.toLowerCase().endsWith('.png')
    )
      fail('PNG 文件路径无效。', 400, 'UNSAFE_PATH');
    const file = this.safeProjectFile(relativePath);
    const fd = fs.openSync(file, 'r');
    let bytes: Buffer;
    try {
      const size = fs.fstatSync(fd).size;
      if (size > maxBytes) fail('PNG 文件类型、大小或尺寸无效。', 400, 'INVALID_IMAGE');
      bytes = Buffer.alloc(size);
      let offset = 0;
      while (offset < size) {
        const read = fs.readSync(fd, bytes, offset, size - offset, offset);
        if (read <= 0) fail('PNG 文件类型、大小或尺寸无效。', 400, 'INVALID_IMAGE');
        offset += read;
      }
      if (fs.fstatSync(fd).size > maxBytes)
        fail('PNG 文件类型、大小或尺寸无效。', 400, 'INVALID_IMAGE');
    } finally {
      fs.closeSync(fd);
    }
    let dimensions: ReturnType<typeof readImageDimensions>;
    try {
      dimensions = readImageDimensions(file);
    } catch {
      dimensions = undefined;
    }
    if (
      bytes.length < 8 ||
      bytes.length > maxBytes ||
      !bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
      !dimensions
    )
      fail('PNG 文件类型、大小或尺寸无效。', 400, 'INVALID_IMAGE');
    return bytes;
  }

  private safeProjectFile(relativePath: string): string {
    const target = path.join(this.root, relativePath);
    if (!fs.existsSync(target) || fs.lstatSync(target).isSymbolicLink()) {
      fail('生成素材不存在或不允许使用链接。', 404, 'UNSAFE_PATH');
    }
    const real = fs.realpathSync(target);
    if (!inside(this.root, real) || !fs.statSync(real).isFile()) {
      fail('生成素材超出当前项目。', 400, 'UNSAFE_PATH');
    }
    return real;
  }

  /** Resolve canvas-only references without copying them into game assets. */
  remoteImageReference(reference: string, maxBytes = 10 * 1024 * 1024): string {
    if (!reference.startsWith('maker-demo/') && !reference.startsWith('.maker/canvases/images/'))
      return reference;
    const media = this.readMedia(reference);
    if (!media.type.startsWith('image/')) fail('参考素材必须是图片。', 400, 'INVALID_IMAGE');
    const bytes = fs.readFileSync(media.file);
    if (bytes.length > maxBytes)
      fail('参考图片超过 ' + maxBytes / (1024 * 1024) + ' MiB。', 413, 'STORAGE_LIMIT');
    return 'data:' + media.type + ';base64,' + bytes.toString('base64');
  }

  private assertStorageShape(): void {
    for (const relative of [
      '.maker',
      path.join('.maker', 'canvases'),
      path.join('.maker', 'canvases', 'templates'),
      path.join('.maker', 'canvases', 'images'),
      path.join('assets', 'image'),
    ]) {
      const full = path.join(this.root, relative);
      if (fs.existsSync(full) && fs.lstatSync(full).isSymbolicLink()) {
        fail('画布或图片目录不能是符号链接。', 400, 'UNSAFE_PATH');
      }
    }
  }

  private async assertIgnored(): Promise<void> {
    let insideRepo = false;
    try {
      const { stdout } = await runGit(['rev-parse', '--is-inside-work-tree'], { cwd: this.root });
      insideRepo = stdout.trim() === 'true';
    } catch {
      return;
    }
    if (!insideRepo) return;
    try {
      await runGit(['check-ignore', '-q', '--', '.maker/canvases/check.json'], { cwd: this.root });
    } catch (error) {
      const code = error instanceof GitCommandError ? error.exitCode : undefined;
      if (code === 1) {
        fail(
          '当前项目的 .maker 目录未被 Git 忽略，已拒绝写入画布，避免本地画布被提交。请先忽略 .maker。画布不会自动修改 .gitignore。',
          409,
          'GITIGNORE_REQUIRED'
        );
      }
      fail('无法确认 .maker 是否被 Git 忽略，已拒绝写入。', 409, 'GITIGNORE_UNKNOWN');
    }
  }

  private canvasDir(create: boolean): string | undefined {
    const relative = path.join('.maker', 'canvases');
    const full = path.join(this.root, relative);
    if (!fs.existsSync(full)) {
      if (!create) return undefined;
      return this.ensureDir(full);
    }
    if (fs.lstatSync(full).isSymbolicLink()) fail('画布目录不能是符号链接。', 400, 'UNSAFE_PATH');
    const real = fs.realpathSync(full);
    if (!inside(this.root, real)) fail('画布目录超出当前项目。', 400, 'UNSAFE_PATH');
    return real;
  }

  private ensureDir(full: string): string {
    const relative = path.relative(this.root, full);
    if (relative.startsWith('..') || path.isAbsolute(relative))
      fail('目标目录超出当前项目。', 400, 'UNSAFE_PATH');
    let current = this.root;
    for (const part of relative.split(path.sep).filter(Boolean)) {
      current = path.join(current, part);
      if (fs.existsSync(current)) {
        if (fs.lstatSync(current).isSymbolicLink())
          fail('目标目录不能是符号链接。', 400, 'UNSAFE_PATH');
      } else {
        fs.mkdirSync(current);
      }
    }
    const real = fs.realpathSync(current);
    if (!inside(this.root, real) || fs.lstatSync(current).isSymbolicLink()) {
      fail('目标目录超出当前项目。', 400, 'UNSAFE_PATH');
    }
    return real;
  }

  private file(id: string): string {
    if (!ID.test(id)) fail('画布标识无效。', 400, 'INVALID_ID');
    const folder = this.canvasDir(false);
    if (!folder) fail('画布不存在。', 404, 'NOT_FOUND');
    const target = path.join(folder, `${id}.json`);
    if (!fs.existsSync(target) || fs.lstatSync(target).isSymbolicLink()) {
      fail('画布不存在。', 404, 'NOT_FOUND');
    }
    const real = fs.realpathSync(target);
    if (!inside(this.root, real)) fail('画布文件超出当前项目。', 400, 'UNSAFE_PATH');
    return real;
  }

  private read(id: string, includeImageInfo = true): CanvasDocument {
    const file = this.file(id);
    const raw = fs.readFileSync(file, 'utf8');
    if (Buffer.byteLength(raw) > CANVAS_JSON_LIMIT) fail('画布文档过大。', 413, 'STORAGE_LIMIT');
    return this.parse(JSON.parse(raw), id, includeImageInfo);
  }

  private write(document: CanvasDocument): void {
    const folder = this.canvasDir(true)!;
    const bytes = Buffer.from(JSON.stringify(document));
    if (bytes.length > CANVAS_JSON_LIMIT) fail('画布文档过大。', 413, 'STORAGE_LIMIT');
    this.atomicWrite(folder, `${document.id}.json`, bytes);
  }

  private atomicWrite(folder: string, name: string, bytes: Buffer): void {
    const finalPath = path.join(folder, name);
    if (fs.existsSync(finalPath) && fs.lstatSync(finalPath).isSymbolicLink()) {
      fail('不能覆盖符号链接。', 400, 'UNSAFE_PATH');
    }
    const temporary = path.join(folder, `${randomUUID()}.tmp`);
    fs.writeFileSync(temporary, bytes, { flag: 'wx', mode: 0o600 });
    try {
      fs.renameSync(temporary, finalPath);
    } catch (error) {
      fs.rmSync(temporary, { force: true });
      throw error;
    }
  }

  private isMissingImage(reference: string): boolean {
    if (
      reference.startsWith('maker-demo/') ||
      (!isLocalCanvasImagePath(reference) && !RESOURCE_RELATIVE.test(reference))
    )
      return false;
    let current = this.root;
    for (const part of reference.split('/')) {
      current = path.join(current, part);
      try {
        if (fs.lstatSync(current).isSymbolicLink()) return false;
      } catch (error) {
        return (error as NodeJS.ErrnoException).code === 'ENOENT';
      }
    }
    return false;
  }

  private assertAssets(
    document: CanvasDocument,
    allowUnavailableDemoResources = false,
    retainedReferences: ReadonlySet<string> = new Set()
  ): Set<string> {
    const unavailableImages = new Set<string>();
    for (const node of document.nodes) {
      const references = [
        ...(node.generation?.referenceImagePaths || []),
        ...(node.imageAssetsInfo?.items.map((item) => item.assetPath) || []),
        ...(node.assetPath ? [node.assetPath] : []),
      ];
      for (const reference of references) {
        try {
          this.readMedia(reference);
        } catch (error) {
          // Existing missing images must not prevent saving unrelated canvas edits.
          if (retainedReferences.has(reference) && this.isMissingImage(reference)) {
            unavailableImages.add(reference);
            continue;
          }
          if (
            !allowUnavailableDemoResources ||
            !(error instanceof CanvasStoreError) ||
            error.code !== 'DEMO_RESOURCE_UNAVAILABLE'
          )
            throw error;
        }
      }
    }
    return unavailableImages;
  }

  private parse(value: unknown, id: string, includeImageInfo = true): CanvasDocument {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      fail('画布文档无效。', 400, 'INVALID_DOCUMENT');
    }
    const input = value as Record<string, unknown>;
    if (input.id !== id) fail('画布标识不匹配。', 400, 'INVALID_DOCUMENT');
    const viewport = input.viewport as Record<string, unknown> | undefined;
    if (!viewport || !Array.isArray(input.nodes) || !Array.isArray(input.edges)) {
      fail('画布文档无效。', 400, 'INVALID_DOCUMENT');
    }
    if (input.nodes.length > 400 || input.edges.length > 800) {
      fail('画布节点过多。', 413, 'STORAGE_LIMIT');
    }
    const nodes = input.nodes.map((item) => this.parseNode(item));
    // Listing and selecting canvases only need document validation, not image file reads.
    for (const [index, node] of nodes.entries()) {
      if (node.type !== 'image' || !node.assetPath) continue;
      const submitted = (input.nodes[index] as { imageInfo?: unknown } | null)?.imageInfo;
      // Listing and selecting canvases only need document validation, not image file reads.
      if (includeImageInfo)
        node.imageInfo = keepThumbhash(this.imageInfo(node.assetPath), submitted);
      else if (isCanvasThumbHash((submitted as { thumbhash?: unknown } | undefined)?.thumbhash))
        node.imageInfo = keepThumbhash(submitted as CanvasImageInfo, submitted);
    }
    const nodeIds = new Set<string>();
    for (const node of nodes) {
      if (nodeIds.has(node.id)) fail('画布节点标识重复。', 400, 'INVALID_DOCUMENT');
      nodeIds.add(node.id);
    }
    for (const node of nodes) {
      if (!node.sectionId) continue;
      const section = nodes.find((candidate) => candidate.id === node.sectionId);
      if (!section || section.type !== 'section' || node.type === 'section') {
        fail('节点分区归属无效。', 400, 'INVALID_DOCUMENT');
      }
    }
    for (const node of nodes) {
      const sourceId = node.generationDraft?.sourceImageId;
      if (!sourceId) continue;
      const source = nodes.find((candidate) => candidate.id === sourceId);
      if (!source || source.type !== 'image' || !source.assetPath) {
        fail('图片生成草稿必须引用已保存的图片来源。', 400, 'INVALID_DOCUMENT');
      }
    }
    const edges = input.edges.map((item) => this.parseEdge(item, nodes));
    const seen = new Set<string>();
    const edgeIds = new Set<string>();
    for (const edge of edges) {
      if (edgeIds.has(edge.id)) fail('画布连线标识重复。', 400, 'INVALID_EDGE');
      edgeIds.add(edge.id);
      const connection = ['frame-first', 'frame-last'].includes(edge.kind)
        ? edge.to + ':' + edge.kind
        : [
              'image-to-video',
              'first-frame',
              'image-variant',
              'resource-bundle',
              'workflow-step',
              'audio-sync',
              'voice-ref',
              'audio-source',
              'audio-stem',
            ].includes(edge.kind)
          ? edge.to + ':' + edge.from
          : edge.to;
      if (seen.has(connection)) fail('画布来源连线不能重复。', 400, 'INVALID_EDGE');
      seen.add(connection);
    }
    try {
      validateFramePairGraph({ nodes, edges });
    } catch (error) {
      fail((error as Error).message, 400, 'INVALID_EDGE');
    }
    if (
      input.deletedGenerationIds !== undefined &&
      (!Array.isArray(input.deletedGenerationIds) ||
        input.deletedGenerationIds.some((value) => typeof value !== 'string' || !ID.test(value)))
    ) {
      fail('已删除生成记录标识无效。', 400, 'INVALID_DOCUMENT');
    }
    const superseded = input.supersededImageAttemptIds;
    if (
      superseded !== undefined &&
      (!Array.isArray(superseded) ||
        superseded.some((id) => typeof id !== 'string' || !ID.test(id)))
    )
      fail('被替代的图片任务标识无效。', 400, 'INVALID_DOCUMENT');
    const settings = input.settings as Record<string, unknown> | undefined;
    const constraintText = settings?.assetConstraintText;
    if (
      (settings !== undefined && (!settings || typeof settings !== 'object')) ||
      (constraintText !== undefined &&
        (typeof constraintText !== 'string' || constraintText.length > 2000))
    )
      fail('画布设置无效。', 400, 'INVALID_DOCUMENT');
    return {
      id,
      title: text(input.title, 80, '标题', '创作画布'),
      ...(Array.isArray(superseded) && superseded.length
        ? { supersededImageAttemptIds: [...new Set(superseded as string[])] }
        : {}),
      ...(Array.isArray(input.deletedGenerationIds) && input.deletedGenerationIds.length
        ? { deletedGenerationIds: [...new Set(input.deletedGenerationIds as string[])] }
        : {}),
      ...(typeof constraintText === 'string'
        ? { settings: { assetConstraintText: constraintText } }
        : {}),
      revision: numberIn(input.revision, 0, 1_000_000, 'revision'),
      ...(input.templateFlow === undefined
        ? {}
        : { templateFlow: parseTemplateFlow(input.templateFlow, { nodes, edges }) }),
      viewport: {
        x: numberIn(viewport.x, -100000, 100000, '视口'),
        y: numberIn(viewport.y, -100000, 100000, '视口'),
        scale: numberIn(viewport.scale, 0.15, 4, '缩放'),
      },
      nodes,
      edges,
    };
  }

  private parseNode(value: unknown): CanvasNode {
    if (!value || typeof value !== 'object') fail('节点无效。', 400, 'INVALID_DOCUMENT');
    const node = value as Record<string, unknown>;
    if (
      (node.uiAtlasPlan !== undefined ||
        node.uiAtlasGroup !== undefined ||
        node.uiAtlasPrelayout !== undefined) &&
      node.type !== 'image'
    )
      fail('只有图片卡可以配置 UI 槽位清单。', 400, 'INVALID_DOCUMENT');
    if (
      node.uiArtTextId !== undefined &&
      (node.type !== 'image' ||
        typeof node.uiArtTextId !== 'string' ||
        !/^[A-Za-z0-9_-]{1,80}$/.test(node.uiArtTextId))
    )
      fail('美术字标识无效。', 400, 'INVALID_DOCUMENT');
    if (node.uiAtlasPrelayout !== undefined && typeof node.uiAtlasPrelayout !== 'boolean')
      fail('Bbox 预排开关无效。', 400, 'INVALID_DOCUMENT');
    if (typeof node.id !== 'string' || !ID.test(node.id))
      fail('节点标识无效。', 400, 'INVALID_DOCUMENT');
    if (
      node.type !== 'image' &&
      node.type !== 'video' &&
      node.type !== 'note' &&
      node.type !== 'video-source' &&
      node.type !== 'sequence' &&
      node.type !== 'animation' &&
      node.type !== 'image-assets' &&
      node.type !== 'resource-bundle' &&
      node.type !== 'model-views' &&
      node.type !== 'model' &&
      node.type !== 'section' &&
      node.type !== 'mark' &&
      node.type !== 'audio' &&
      node.type !== 'voice'
    ) {
      fail('节点类型无效。', 400, 'INVALID_DOCUMENT');
    }
    const assetPath =
      node.assetPath === undefined ? undefined : text(node.assetPath, 240, '素材路径');
    if (
      node.videoInputMode !== undefined &&
      (node.videoInputMode !== 'first_last_frame' ||
        !['video', 'video-source'].includes(String(node.type)))
    )
      fail('首尾帧约束只能用于视频卡。', 400, 'INVALID_DOCUMENT');
    if (
      node.videoFrameBackground !== undefined &&
      (node.videoFrameBackground !== 'black' ||
        !['video', 'video-source'].includes(String(node.type)))
    )
      fail('视频首帧工作底无效。', 400, 'INVALID_DOCUMENT');
    let mergeIcons: CanvasNode['mergeIcons'];
    if (node.uiBaselineGrid !== undefined) {
      try {
        imageAtlasRegions(4096, 4096, node.uiBaselineGrid as any);
      } catch {
        fail('对照流程的原始网格无效。', 400, 'INVALID_DOCUMENT');
      }
    }
    if (
      node.uiEmpty !== undefined &&
      (typeof node.uiEmpty !== 'boolean' || !['image', 'image-assets'].includes(String(node.type)))
    )
      fail('空分类状态无效。', 400, 'INVALID_DOCUMENT');
    let uiRecognition: CanvasNode['uiRecognition'];
    if (
      node.uiRecognitionCard !== undefined &&
      (node.type !== 'image' || typeof node.uiRecognitionCard !== 'boolean')
    )
      fail('UI 识图卡标记无效。', 400, 'INVALID_DOCUMENT');
    if (node.uiRecognition !== undefined || node.uiRecognitionCard === true) {
      if (node.type !== 'image') fail('识图设置只能用于原稿图片卡。', 400, 'INVALID_DOCUMENT');
      try {
        uiRecognition = validateUiRecognition(
          node.uiRecognitionCard === true
            ? { ...(node.uiRecognition || { enabled: true, results: [] }), inputRole: 'design' }
            : node.uiRecognition
        );
      } catch (error) {
        fail((error as Error).message, 400, 'INVALID_DOCUMENT');
      }
    }
    if (
      node.uiRecognitionSourceId !== undefined &&
      (node.type !== 'note' ||
        typeof node.uiRecognitionSourceId !== 'string' ||
        !ID.test(node.uiRecognitionSourceId))
    )
      fail('识图清单便签的来源无效。', 400, 'INVALID_DOCUMENT');
    if (
      node.uiExtraction !== undefined &&
      (node.type !== 'image' || !UI_ELEMENT_CATEGORIES.includes(node.uiExtraction as any))
    )
      fail('切图分类无效。', 400, 'INVALID_DOCUMENT');
    if (
      node.uiAnnotation !== undefined &&
      (node.type !== 'image' ||
        !Array.isArray(node.uiAnnotation) ||
        !node.uiAnnotation.length ||
        node.uiAnnotation.length > 10 ||
        node.uiAnnotation.some((item) => !UI_ELEMENT_CATEGORIES.includes(item as any)))
    )
      fail('标注分类无效。', 400, 'INVALID_DOCUMENT');
    if (node.mergeIcons !== undefined) {
      if (node.type !== 'image') fail('二合图标设置只能用于图片卡。', 400, 'INVALID_DOCUMENT');
      try {
        mergeIcons = validateMergeIcons(node.mergeIcons);
        mergeIconPrompt(mergeIcons);
      } catch (error) {
        fail((error as Error).message, 400, 'INVALID_DOCUMENT');
      }
    }
    let imageAssetsInfo: CanvasNode['imageAssetsInfo'];
    if (node.imageAssetsInfo !== undefined) {
      if (node.type !== 'image-assets')
        fail('只有游戏资产卡可以保存素材列表。', 400, 'INVALID_DOCUMENT');
      try {
        imageAssetsInfo = validateImageAssetsInfo(node.imageAssetsInfo);
      } catch (error) {
        fail((error as Error).message, 400, 'INVALID_DOCUMENT');
      }
    }
    let mark: CanvasNode['mark'] | undefined;
    if (node.mark !== undefined || node.type === 'mark') {
      if (node.type !== 'mark') fail('只有标注可以使用圈或箭头样式。', 400, 'INVALID_DOCUMENT');
      try {
        mark = validateCanvasMark(node.mark);
      } catch (error) {
        fail((error as Error).message, 400, 'INVALID_DOCUMENT');
      }
    }
    if (node.type === 'video-source' && (!assetPath || !VIDEO_RELATIVE.test(assetPath))) {
      fail('视频素材卡必须引用本画布导入的视频。', 400, 'UNSAFE_PATH');
    }
    if (
      ['image', 'sequence', 'animation', 'model-views'].includes(String(node.type)) &&
      assetPath &&
      !isLocalCanvasImagePath(assetPath)
    ) {
      fail('图片素材必须引用画布工作目录或官方模板缓存。', 400, 'UNSAFE_PATH');
    }
    if (
      ['audio', 'voice'].includes(String(node.type)) &&
      assetPath &&
      !AUDIO_RELATIVE.test(assetPath)
    ) {
      fail('音频素材必须引用本画布导入的音频。', 400, 'UNSAFE_PATH');
    }
    if (
      node.type !== 'image' &&
      node.type !== 'video-source' &&
      node.type !== 'sequence' &&
      node.type !== 'animation' &&
      node.type !== 'model-views' &&
      node.type !== 'audio' &&
      node.type !== 'voice' &&
      assetPath
    ) {
      fail('当前节点类型不能保存素材路径。', 400, 'INVALID_DOCUMENT');
    }
    const sourceVideoId =
      node.sourceVideoId === undefined ? undefined : text(node.sourceVideoId, 36, '视频来源标识');
    if (
      node.modelQuality !== undefined &&
      (node.type !== 'model-views' ||
        !['fast', 'balanced', 'high_quality'].includes(String(node.modelQuality)))
    )
      fail('模型质量档位无效。', 400, 'INVALID_DOCUMENT');
    const sectionId =
      node.sectionId === undefined ? undefined : text(node.sectionId, 36, '分区标识');
    if (
      node.exportDirection !== undefined &&
      !['front', 'back', 'left', 'right'].includes(node.exportDirection as string)
    )
      fail('导出方向无效。', 400, 'INVALID_DOCUMENT');
    if (
      node.templateId !== undefined &&
      (node.type !== 'section' || typeof node.templateId !== 'string' || !ID.test(node.templateId))
    )
      fail('模板分组标识无效。', 400, 'INVALID_DOCUMENT');
    if (node.templateRevision !== undefined)
      numberIn(node.templateRevision, 1, 1_000_000, '模板版本');
    const skills = templateSkills(node.templateSkills);
    validateCanvasPlatforms(node.templatePlatforms);
    if (
      node.templateCliOnly !== undefined &&
      (typeof node.templateCliOnly !== 'boolean' || node.type !== 'section')
    )
      fail('模板执行标识只能用于分组。', 400, 'INVALID_DOCUMENT');
    if (node.workDurationMs !== undefined)
      numberIn(node.workDurationMs, 0, Number.MAX_SAFE_INTEGER, '工作耗时');
    if (node.workStartedAt !== undefined)
      numberIn(node.workStartedAt, 1, Number.MAX_SAFE_INTEGER, '流程起点');
    if (
      node.workTimingOpen !== undefined &&
      (typeof node.workTimingOpen !== 'boolean' || node.type !== 'section')
    )
      fail('流程计时状态无效。', 400, 'INVALID_DOCUMENT');
    if (node.workflowState !== undefined) {
      const state = node.workflowState as Record<string, unknown>;
      const phases = ['queued', 'running', 'waiting', 'paused', 'complete'];
      if (
        node.type !== 'section' ||
        !state ||
        typeof state !== 'object' ||
        Array.isArray(state) ||
        !phases.includes(String(state.phase)) ||
        typeof state.message !== 'string' ||
        state.message.length > 400 ||
        !Array.isArray(state.completed) ||
        !Array.isArray(state.pending) ||
        state.completed.some((id) => typeof id !== 'string' || !ID.test(id)) ||
        state.pending.some((id) => typeof id !== 'string' || !ID.test(id)) ||
        !state.failures ||
        typeof state.failures !== 'object' ||
        Array.isArray(state.failures) ||
        Object.entries(state.failures).some(
          ([id, message]) => !ID.test(id) || typeof message !== 'string' || message.length > 1000
        ) ||
        !state.retries ||
        typeof state.retries !== 'object' ||
        Array.isArray(state.retries) ||
        Object.entries(state.retries).some(
          ([id, count]) => !ID.test(id) || !Number.isInteger(count) || count < 0 || count > 2
        ) ||
        (state.pauseReason !== undefined &&
          (state.pauseReason !== 'prelayout-review' || state.phase !== 'paused'))
      )
        fail('流程恢复状态无效。', 400, 'INVALID_DOCUMENT');
      numberIn(state.updatedAt, 1, Number.MAX_SAFE_INTEGER, '流程更新时间');
    }
    const workflowState = node.workflowState as CanvasNode['workflowState'];
    const workflowLayoutOrigin = node.workflowLayoutOrigin as CanvasNode['workflowLayoutOrigin'];
    if (node.workflowLayoutOrigin !== undefined) {
      const origin = node.workflowLayoutOrigin as Record<string, unknown>;
      if (
        node.type !== 'section' ||
        !origin ||
        typeof origin !== 'object' ||
        Array.isArray(origin) ||
        typeof origin.x !== 'number' ||
        !Number.isFinite(origin.x) ||
        typeof origin.y !== 'number' ||
        !Number.isFinite(origin.y)
      )
        fail('流程排版起点无效。', 400, 'INVALID_DOCUMENT');
    }
    // A category has at most 120 slots; size grouping may place each slot in its own batch.
    if (node.uiAtlasBatch !== undefined) numberIn(node.uiAtlasBatch, 0, 119, '图集分批');
    if (
      node.uiBackground !== undefined &&
      (node.type !== 'image' || typeof node.uiBackground !== 'boolean')
    )
      fail('独立背景标记只能用于图片卡。', 400, 'INVALID_DOCUMENT');
    if (skills && node.type !== 'section')
      fail('Skill 只能关联模板分组。', 400, 'INVALID_DOCUMENT');
    if (
      node.templatePending !== undefined &&
      (typeof node.templatePending !== 'boolean' || node.type === 'section' || !sectionId)
    )
      fail('模板待处理状态无效。', 400, 'INVALID_DOCUMENT');
    let referenceInput: CanvasNode['referenceInput'];
    if (node.referenceInput !== undefined) {
      const input = node.referenceInput as Record<string, unknown>;
      if (
        !input ||
        typeof input !== 'object' ||
        Array.isArray(input) ||
        Object.keys(input).some((key) => key !== 'includeSelf') ||
        typeof input.includeSelf !== 'boolean' ||
        !['image', 'video', 'video-source'].includes(String(node.type)) ||
        (input.includeSelf && (node.type !== 'image' || !assetPath))
      )
        fail(
          '显式参考输入无效；仅图片或视频卡可设置，自身参考需要已保存的图片。',
          400,
          'INVALID_DOCUMENT'
        );
      referenceInput = { includeSelf: input.includeSelf as boolean };
    }
    let assetVersion: CanvasNode['assetVersion'];
    if (node.assetVersion !== undefined) {
      const value = node.assetVersion as Record<string, unknown>;
      if (
        !value ||
        typeof value !== 'object' ||
        Array.isArray(value) ||
        typeof value.path !== 'string' ||
        !value.path ||
        value.path.length > 240 ||
        typeof value.version !== 'string' ||
        !value.version ||
        value.version.length > 256
      )
        fail('素材内容版本无效。', 400, 'INVALID_DOCUMENT');
      if (value.path === assetPath) assetVersion = { path: value.path, version: value.version };
    }
    let sourceSnapshot: CanvasSourceSnapshot | undefined;
    if (node.sourceSnapshot !== undefined) {
      if (
        !node.sourceSnapshot ||
        typeof node.sourceSnapshot !== 'object' ||
        Array.isArray(node.sourceSnapshot) ||
        !['image', 'video-source', 'sequence', 'animation', 'image-assets'].includes(
          String(node.type)
        )
      ) {
        fail(
          '来源快照只能附在派生图片、视频、序列帧、动画或游戏资产卡上。',
          400,
          'INVALID_DOCUMENT'
        );
      }
      const input = node.sourceSnapshot as Record<string, unknown>;
      const nodeId = text(input.nodeId, 36, '来源节点标识');
      const version = text(input.version, 10000, '来源版本');
      if (!ID.test(nodeId) || !version) fail('来源快照无效。', 400, 'INVALID_DOCUMENT');
      sourceSnapshot = { nodeId, version };
    }
    let sourceSnapshots: CanvasSourceSnapshot[] | undefined;
    if (node.sourceSnapshots !== undefined) {
      if (
        !Array.isArray(node.sourceSnapshots) ||
        node.sourceSnapshots.length > 30 ||
        !['image', 'video-source', 'sequence', 'animation'].includes(String(node.type))
      )
        fail('来源快照列表无效。', 400, 'INVALID_DOCUMENT');
      sourceSnapshots = node.sourceSnapshots.map((value) => {
        if (!value || typeof value !== 'object') fail('来源快照无效。', 400, 'INVALID_DOCUMENT');
        const input = value as Record<string, unknown>;
        const nodeId = text(input.nodeId, 36, '来源节点标识');
        const version = text(input.version, 10000, '来源版本');
        if (!ID.test(nodeId) || !version) fail('来源快照无效。', 400, 'INVALID_DOCUMENT');
        return { nodeId, version };
      });
      if (
        new Set(sourceSnapshots.map((snapshot) => snapshot.nodeId)).size !== sourceSnapshots.length
      )
        fail('来源快照重复。', 400, 'INVALID_DOCUMENT');
    }
    const sequenceSettings =
      node.sequenceSettings === undefined
        ? undefined
        : this.parseSequenceSettings(node.sequenceSettings);
    const frameSetInfo =
      node.frameSetInfo === undefined ? undefined : this.parseFrameSetInfo(node.frameSetInfo);
    const videoInfo =
      node.videoInfo === undefined ? undefined : this.parseVideoInfo(node.videoInfo);
    let generation: CanvasNode['generation'];
    if (node.generation !== undefined) {
      if (
        !node.generation ||
        typeof node.generation !== 'object' ||
        Array.isArray(node.generation) ||
        !assetPath ||
        (node.type !== 'image' && node.type !== 'video-source')
      ) {
        fail('生成记录只能附在已有结果的图片或视频卡上。', 400, 'INVALID_DOCUMENT');
      }
      const input = node.generation as Record<string, unknown>;
      const sourceImageId =
        input.sourceImageId === undefined
          ? undefined
          : text(input.sourceImageId, 36, '图片来源标识');
      const sourceImageIds =
        input.sourceImageIds === undefined
          ? undefined
          : Array.isArray(input.sourceImageIds)
            ? input.sourceImageIds.map((sourceId) => text(sourceId, 36, '图片来源标识'))
            : fail('图片来源标识列表无效。', 400, 'INVALID_DOCUMENT');
      const operation =
        input.operation === undefined
          ? undefined
          : input.operation === 'generate' ||
              input.operation === 'variant' ||
              input.operation === 'outpaint'
            ? input.operation
            : fail('图片生成操作无效。', 400, 'INVALID_DOCUMENT');
      if (sourceImageId && !ID.test(sourceImageId)) {
        fail('图生视频图片来源无效。', 400, 'INVALID_DOCUMENT');
      }
      if (sourceImageIds && new Set(sourceImageIds).size !== sourceImageIds.length) {
        fail('图片来源标识不能重复。', 400, 'INVALID_DOCUMENT');
      }
      if (sourceImageIds?.some((id) => !ID.test(id))) {
        fail('图片来源标识列表无效。', 400, 'INVALID_DOCUMENT');
      }
      const referenceImagePaths = input.referenceImagePaths;
      // Image cards stay at 14. Video cards follow Seedance 2.5's 30-image limit;
      // createVideo still rejects a 2.0 request above 9 before any paid call.
      const referenceLimit = node.type === 'video-source' ? 30 : 14;
      if (
        referenceImagePaths !== undefined &&
        (!Array.isArray(referenceImagePaths) ||
          referenceImagePaths.length > referenceLimit ||
          referenceImagePaths.some(
            (value) =>
              typeof value !== 'string' || value.length > 240 || !isLocalCanvasImagePath(value)
          ))
      )
        fail('参考图片路径无效。', 400, 'UNSAFE_PATH');
      if (
        input.cutoutColor !== undefined &&
        !['#FF00FF', '#00FF00', 'transparent'].includes(String(input.cutoutColor))
      )
        fail('抠图底色无效。', 400, 'INVALID_DOCUMENT');
      generation = {
        prompt: text(input.prompt, 8000, '生成提示词'),
        ...(input.uiAtlasPlan === undefined
          ? {}
          : { uiAtlasPlan: validateUiAtlasPlan(input.uiAtlasPlan) }),
        ...(input.cutoutColor === undefined
          ? {}
          : { cutoutColor: input.cutoutColor as '#FF00FF' | '#00FF00' | 'transparent' }),
        ...(referenceImagePaths === undefined
          ? {}
          : { referenceImagePaths: [...(referenceImagePaths as string[])] }),
        ...(input.parameters === undefined
          ? {}
          : { parameters: this.parseGenerationParameters(input.parameters) }),
        ...(operation ? { operation } : {}),
        ...(input.taskId === undefined ? {} : { taskId: text(input.taskId, 160, '生成任务标识') }),
        ...(input.attemptId === undefined
          ? {}
          : { attemptId: text(input.attemptId, 36, '生成尝试标识') }),
        ...(sourceImageId ? { sourceImageId } : {}),
        ...(sourceImageIds?.length ? { sourceImageIds } : {}),
        // Set when an Agent placed the result with a prompt (import/fill-slot/replace-image).
        ...(input.origin === undefined
          ? {}
          : input.origin === 'agent'
            ? { origin: 'agent' as const }
            : fail('生成来源无效。', 400, 'INVALID_DOCUMENT')),
      };
    }
    let generationDraft: CanvasNode['generationDraft'];
    if (node.generationDraft !== undefined) {
      if (
        (node.type !== 'image' && node.type !== 'video') ||
        assetPath ||
        !node.generationDraft ||
        typeof node.generationDraft !== 'object' ||
        Array.isArray(node.generationDraft)
      ) {
        fail('生成草稿只能附在没有结果素材的图片或视频槽上。', 400, 'INVALID_DOCUMENT');
      }
      const input = node.generationDraft as Record<string, unknown>;
      const operation =
        input.operation === 'generate' ||
        input.operation === 'variant' ||
        input.operation === 'outpaint'
          ? input.operation
          : fail('图片生成草稿操作无效。', 400, 'INVALID_DOCUMENT');
      const sourceImageId =
        input.sourceImageId === undefined
          ? undefined
          : text(input.sourceImageId, 36, '图片来源标识');
      if (sourceImageId && !ID.test(sourceImageId))
        fail('图片生成草稿来源无效。', 400, 'INVALID_DOCUMENT');
      const sourceImageIds =
        input.sourceImageIds === undefined
          ? undefined
          : Array.isArray(input.sourceImageIds)
            ? input.sourceImageIds.map((sourceId) => text(sourceId, 36, '图片来源标识'))
            : fail('图片生成草稿来源列表无效。', 400, 'INVALID_DOCUMENT');
      if (sourceImageIds && new Set(sourceImageIds).size !== sourceImageIds.length)
        fail('图片生成草稿来源不能重复。', 400, 'INVALID_DOCUMENT');
      if (sourceImageIds?.some((id) => !ID.test(id)))
        fail('图片生成草稿来源列表无效。', 400, 'INVALID_DOCUMENT');
      const prompt =
        input.prompt === undefined ? undefined : text(input.prompt, 8000, '生成草稿提示词');
      generationDraft = {
        operation,
        ...(sourceImageId ? { sourceImageId } : {}),
        ...(sourceImageIds?.length ? { sourceImageIds } : {}),
        ...(prompt ? { prompt } : {}),
        ...(input.parameters === undefined
          ? {}
          : { parameters: this.parseGenerationParameters(input.parameters) }),
      };
    }
    if (videoInfo && node.type !== 'video-source')
      fail('只有视频素材卡可以保存视频信息。', 400, 'INVALID_DOCUMENT');
    if (node.type === 'sequence') {
      if (!sourceVideoId || !ID.test(sourceVideoId) || !sequenceSettings) {
        fail('拆帧卡缺少视频来源或处理参数。', 400, 'INVALID_DOCUMENT');
      }
      if (frameSetInfo && !assetPath) fail('帧集信息必须绑定图集文件。', 400, 'INVALID_DOCUMENT');
    } else if (node.type === 'animation') {
      if (!assetPath || !frameSetInfo || sourceVideoId || sequenceSettings) {
        fail('动画卡必须引用已保存的图集和帧索引，不能包含处理草稿。', 400, 'INVALID_DOCUMENT');
      }
    } else if (sourceVideoId || sequenceSettings || frameSetInfo) {
      fail('只有拆帧卡可以保存拆帧状态。', 400, 'INVALID_DOCUMENT');
    }
    return {
      id: node.id,
      type: node.type,
      x: numberIn(node.x, -100000, 100000, '坐标'),
      y: numberIn(node.y, -100000, 100000, '坐标'),
      width: numberIn(
        node.width,
        node.type === 'mark' ? 8 : 48,
        node.type === 'section' ? 100000 : node.type === 'mark' ? 8000 : 2000,
        '尺寸'
      ),
      height: numberIn(
        node.height,
        node.type === 'mark' ? 8 : 36,
        node.type === 'section' ? 100000 : node.type === 'mark' ? 8000 : 1600,
        '尺寸'
      ),
      title: text(node.title, 80, '标题', '未命名'),
      ...(node.modelQuality
        ? { modelQuality: node.modelQuality as CanvasNode['modelQuality'] }
        : {}),
      ...(sectionId ? { sectionId } : {}),
      ...(node.exportDirection
        ? { exportDirection: node.exportDirection as CanvasNode['exportDirection'] }
        : {}),
      ...(node.templateId ? { templateId: node.templateId as string } : {}),
      ...(node.templateRevision ? { templateRevision: node.templateRevision as number } : {}),
      ...(skills?.length ? { templateSkills: skills } : {}),
      ...(node.templatePlatforms ? { templatePlatforms: [...node.templatePlatforms] } : {}),
      ...(node.templateCliOnly ? { templateCliOnly: true } : {}),
      ...(node.templatePending ? { templatePending: true } : {}),
      ...(node.workStartedAt === undefined ? {} : { workStartedAt: node.workStartedAt as number }),
      ...(node.workTimingOpen ? { workTimingOpen: true } : {}),
      ...(node.workDurationMs === undefined
        ? {}
        : { workDurationMs: node.workDurationMs as number }),
      ...(workflowState
        ? {
            workflowState: {
              phase: workflowState.phase,
              message: workflowState.message,
              completed: [...workflowState.completed],
              pending: [...workflowState.pending],
              failures: { ...workflowState.failures },
              retries: { ...workflowState.retries },
              updatedAt: workflowState.updatedAt,
              ...(workflowState.pauseReason ? { pauseReason: workflowState.pauseReason } : {}),
            },
          }
        : {}),
      ...(workflowLayoutOrigin
        ? { workflowLayoutOrigin: { x: workflowLayoutOrigin.x, y: workflowLayoutOrigin.y } }
        : {}),
      ...(sourceSnapshot ? { sourceSnapshot } : {}),
      ...(sourceSnapshots ? { sourceSnapshots } : {}),
      ...(node.text === undefined ? {} : { text: text(node.text, 4000, '文字') }),
      ...(assetPath ? { assetPath } : {}),
      ...(assetVersion ? { assetVersion } : {}),
      ...(referenceInput ? { referenceInput } : {}),
      ...(videoInfo ? { videoInfo } : {}),
      ...(node.audioInfo && typeof node.audioInfo === 'object' && !Array.isArray(node.audioInfo)
        ? { audioInfo: structuredClone(node.audioInfo) as CanvasNode['audioInfo'] }
        : {}),
      ...(node.voiceInfo && typeof node.voiceInfo === 'object' && !Array.isArray(node.voiceInfo)
        ? { voiceInfo: structuredClone(node.voiceInfo) as CanvasNode['voiceInfo'] }
        : {}),
      ...(node.videoFrameBackground === 'black' ? { videoFrameBackground: 'black' as const } : {}),
      ...(node.videoInputMode === 'first_last_frame'
        ? { videoInputMode: 'first_last_frame' as const }
        : {}),
      ...(sourceVideoId ? { sourceVideoId } : {}),
      ...(sequenceSettings ? { sequenceSettings } : {}),
      ...(frameSetInfo ? { frameSetInfo } : {}),
      ...(imageAssetsInfo ? { imageAssetsInfo } : {}),
      ...(mergeIcons ? { mergeIcons } : {}),
      ...(generation ? { generation } : {}),
      ...(node.uiAtlasPlan === undefined
        ? {}
        : { uiAtlasPlan: validateUiAtlasPlan(node.uiAtlasPlan) }),
      ...(node.uiAtlasGroup === undefined
        ? {}
        : { uiAtlasGroup: validateUiAtlasGroup(node.uiAtlasGroup) }),
      ...(node.uiBackground === undefined ? {} : { uiBackground: node.uiBackground as boolean }),
      ...(node.uiAtlasPrelayout === undefined
        ? {}
        : { uiAtlasPrelayout: node.uiAtlasPrelayout as boolean }),
      ...(node.uiArtTextId ? { uiArtTextId: node.uiArtTextId as string } : {}),
      ...(node.uiAtlasBatch === undefined
        ? {}
        : { uiAtlasBatch: Math.floor(node.uiAtlasBatch as number) }),
      ...(generationDraft ? { generationDraft } : {}),
      ...(uiRecognition ? { uiRecognition } : {}),
      ...(node.uiBaselineGrid
        ? { uiBaselineGrid: structuredClone(node.uiBaselineGrid) as CanvasNode['uiBaselineGrid'] }
        : {}),
      ...(node.uiEmpty ? { uiEmpty: true } : {}),
      ...(node.uiBaselinePrompt === undefined
        ? {}
        : { uiBaselinePrompt: text(node.uiBaselinePrompt, 16000, '原始拆图提示词') }),
      ...(node.uiRecognitionSourceId
        ? { uiRecognitionSourceId: node.uiRecognitionSourceId as string }
        : {}),
      ...(node.uiExtraction
        ? { uiExtraction: node.uiExtraction as CanvasNode['uiExtraction'] }
        : {}),
      ...(node.uiAnnotation
        ? { uiAnnotation: node.uiAnnotation as CanvasNode['uiAnnotation'] }
        : {}),
      ...(mark ? { mark } : {}),
    };
  }

  private parseGenerationParameters(
    value: unknown
  ): NonNullable<CanvasNode['generation']>['parameters'] {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      fail('生成参数无效。', 400, 'INVALID_DOCUMENT');
    const input = value as Record<string, unknown>;
    // text_to_video is only produced by the Web appearance; accept it so those canvases still open.
    if (
      input.mode !== undefined &&
      !['text_to_video', 'first_frame', 'first_last_frame', 'multi_modal_reference'].includes(
        String(input.mode)
      )
    )
      fail('视频输入模式无效。', 400, 'INVALID_DOCUMENT');
    if (input.assetConstraints !== undefined && typeof input.assetConstraints !== 'boolean')
      fail('素材约束开关无效。', 400, 'INVALID_DOCUMENT');
    return {
      ...(input.mode === undefined ? {} : { mode: input.mode as CanvasVideoMode }),
      ...(input.model === undefined ? {} : { model: text(input.model, 80, '模型') }),
      ...(input.resolution === undefined
        ? {}
        : { resolution: text(input.resolution, 20, '分辨率') }),
      ...(input.aspectRatio === undefined
        ? {}
        : { aspectRatio: text(input.aspectRatio, 20, '图片比例') }),
      ...(input.ratio === undefined ? {} : { ratio: text(input.ratio, 20, '视频比例') }),
      ...(input.duration === undefined
        ? {}
        : { duration: numberIn(input.duration, 4, input.model === '2.5' ? 30 : 15, '视频时长') }),
      // Whether the game-asset constraint is appended to the request; the prompt no longer carries it.
      ...(input.assetConstraints === undefined
        ? {}
        : { assetConstraints: input.assetConstraints as boolean }),
    };
  }

  private parseSequenceSettings(value: unknown): SequenceSettings {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      fail('拆帧参数无效。', 400, 'INVALID_DOCUMENT');
    }
    const settings = value as Record<string, unknown>;
    if (
      (settings.sampling !== undefined &&
        !['uniform', 'adaptive'].includes(String(settings.sampling))) ||
      typeof settings.cutout !== 'boolean' ||
      typeof settings.pixel !== 'boolean' ||
      typeof settings.backgroundColor !== 'string' ||
      !/^#[0-9a-f]{6}$/i.test(settings.backgroundColor) ||
      (settings.fit !== 'contain' && settings.fit !== 'cover' && settings.fit !== 'stretch') ||
      (settings.cutoutMode !== undefined &&
        ![
          'smart-matte',
          'black-unpremultiply',
          'white-unpremultiply',
          'pixel-crisp',
          'connected',
          'chroma',
        ].includes(String(settings.cutoutMode)))
    ) {
      fail('拆帧参数无效。', 400, 'INVALID_DOCUMENT');
    }
    return {
      start: numberIn(settings.start, 0, 86400, '起始时间'),
      end: numberIn(settings.end, 0, 86400, '结束时间'),
      fps: numberIn(settings.fps, 1, 30, '帧率'),
      ...(settings.sampling === undefined
        ? {}
        : { sampling: settings.sampling as 'uniform' | 'adaptive' }),
      cutout: settings.cutout,
      ...(settings.cutoutMode === undefined
        ? {}
        : {
            cutoutMode: settings.cutoutMode as
              | 'smart-matte'
              | 'black-unpremultiply'
              | 'white-unpremultiply'
              | 'pixel-crisp'
              | 'connected'
              | 'chroma',
          }),
      backgroundColor: settings.backgroundColor,
      tolerance: numberIn(settings.tolerance, 0, 255, '抠图容差'),
      ...(settings.cutoutDespill === undefined
        ? {}
        : { cutoutDespill: numberIn(settings.cutoutDespill, 0, 1, '去溢色强度') }),
      ...(settings.cutoutChoke === undefined
        ? {}
        : { cutoutChoke: numberIn(settings.cutoutChoke, 0, 3, '边缘净边收缩') }),
      ...(settings.cutoutAlphaBlack === undefined
        ? {}
        : { cutoutAlphaBlack: numberIn(settings.cutoutAlphaBlack, 0, 0.95, 'Alpha黑场') }),
      ...(settings.cutoutAlphaWhite === undefined
        ? {}
        : { cutoutAlphaWhite: numberIn(settings.cutoutAlphaWhite, 0.05, 1, 'Alpha白场') }),
      ...(settings.cutoutAlphaGamma === undefined
        ? {}
        : { cutoutAlphaGamma: numberIn(settings.cutoutAlphaGamma, 0.25, 4, 'Alpha曲线') }),
      ...(settings.cutoutColorBrightness === undefined
        ? {}
        : {
            cutoutColorBrightness: numberIn(settings.cutoutColorBrightness, -0.5, 0.5, '亮度恢复'),
          }),
      ...(settings.cutoutColorSaturation === undefined
        ? {}
        : { cutoutColorSaturation: numberIn(settings.cutoutColorSaturation, -1, 1, '饱和度恢复') }),
      duplicateThreshold: numberIn(settings.duplicateThreshold, 0.8, 0.999, '重复帧阈值'),
      width: numberIn(settings.width, 1, 2048, '输出宽度'),
      height: numberIn(settings.height, 1, 2048, '输出高度'),
      fit: settings.fit,
      pixel: settings.pixel,
    };
  }

  private parseFrameSetInfo(value: unknown): FrameSetInfo {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      fail('帧集信息无效。', 400, 'INVALID_DOCUMENT');
    }
    const info = value as Record<string, unknown>;
    if (
      !Array.isArray(info.frames) ||
      info.frames.length < 1 ||
      info.frames.length > MAX_SEQUENCE_FRAMES
    ) {
      fail('帧集帧数无效。', 400, 'INVALID_DOCUMENT');
    }
    const frames = info.frames.map((value, index) => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        fail('帧集帧信息无效。', 400, 'INVALID_DOCUMENT');
      }
      const frame = value as Record<string, unknown>;
      if (frame.index !== index) fail('帧集帧序号无效。', 400, 'INVALID_DOCUMENT');
      return {
        index,
        time: numberIn(frame.time, 0, 86400, '帧时间'),
        ...(frame.duration === undefined
          ? {}
          : { duration: numberIn(frame.duration, Number.MIN_VALUE, 86400000, '单帧时长') }),
        x: numberIn(frame.x, 0, 4096, '帧横坐标'),
        y: numberIn(frame.y, 0, 4096, '帧纵坐标'),
        width: numberIn(frame.width, 1, 2048, '帧宽度'),
        height: numberIn(frame.height, 1, 2048, '帧高度'),
      };
    });
    const frameCount = numberIn(info.frameCount, 1, MAX_SEQUENCE_FRAMES, '帧集帧数');
    const width = numberIn(info.width, 1, 4096, '图集宽度');
    const height = numberIn(info.height, 1, 4096, '图集高度');
    if (
      frameCount !== frames.length ||
      frames.some((frame) => frame.x + frame.width > width || frame.y + frame.height > height)
    ) {
      fail('帧集元数据与图集尺寸不匹配。', 400, 'INVALID_DOCUMENT');
    }
    return {
      fps: numberIn(info.fps, 1, 30, '帧集帧率'),
      frameCount,
      width,
      height,
      columns: numberIn(info.columns, 1, 4096, '图集列数'),
      rows: numberIn(info.rows, 1, 4096, '图集行数'),
      frames,
      ...(info.autoPlay === true ? { autoPlay: true } : {}),
    };
  }

  private parseVideoInfo(value: unknown): VideoInfo {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      fail('视频信息无效。', 400, 'INVALID_DOCUMENT');
    }
    const info = value as Record<string, unknown>;
    return {
      duration: numberIn(info.duration, 0, 24 * 60 * 60, '视频时长'),
      width: numberIn(info.width, 1, 16384, '视频宽度'),
      height: numberIn(info.height, 1, 16384, '视频高度'),
    };
  }

  private parseEdge(value: unknown, nodes: CanvasNode[]): CanvasEdge {
    if (!value || typeof value !== 'object') fail('连线无效。', 400, 'INVALID_EDGE');
    const edge = value as Record<string, unknown>;
    if (
      edge.kind !== 'first-frame' &&
      edge.kind !== 'image-to-video' &&
      edge.kind !== 'image-variant' &&
      edge.kind !== 'sequence-source' &&
      edge.kind !== 'character-views' &&
      edge.kind !== 'views-model' &&
      edge.kind !== 'sequence-animation' &&
      edge.kind !== 'frame-first' &&
      edge.kind !== 'frame-last' &&
      edge.kind !== 'image-assets' &&
      edge.kind !== 'resource-bundle' &&
      edge.kind !== 'workflow-step' &&
      edge.kind !== 'audio-sync' &&
      edge.kind !== 'voice-ref' &&
      edge.kind !== 'audio-source' &&
      edge.kind !== 'audio-stem'
    ) {
      fail('画布连线类型无效。', 400, 'INVALID_EDGE');
    }
    if (
      typeof edge.id !== 'string' ||
      !ID.test(edge.id) ||
      typeof edge.from !== 'string' ||
      typeof edge.to !== 'string'
    ) {
      fail('连线无效。', 400, 'INVALID_EDGE');
    }
    if (edge.from === edge.to) fail('不能把卡片连到自身。', 400, 'INVALID_EDGE');
    const from = nodes.find((node) => node.id === edge.from);
    const to = nodes.find((node) => node.id === edge.to);
    if (edge.kind === 'workflow-step') {
      const media = ['image', 'video-source', 'animation'];
      if (!from || !to || !media.includes(from.type) || !media.includes(to.type))
        fail('流程线须连接素材卡。', 400, 'INVALID_EDGE');
    }
    if (
      edge.kind === 'resource-bundle' &&
      (from?.type !== 'image-assets' || to?.type !== 'resource-bundle')
    )
      fail('资源包只能汇总游戏资产卡。', 400, 'INVALID_EDGE');
    if (
      ['frame-first', 'frame-last'].includes(String(edge.kind)) &&
      (from?.type !== 'image' || to?.videoInputMode !== 'first_last_frame')
    )
      fail('首尾帧位置必须引用图片卡。', 400, 'INVALID_EDGE');
    if (edge.kind === 'image-assets' && (from?.type !== 'image' || to?.type !== 'image-assets'))
      fail('游戏资产来源必须为图片图集。', 400, 'INVALID_EDGE');
    if (
      (edge.kind === 'character-views' && (from?.type !== 'image' || to?.type !== 'model-views')) ||
      (edge.kind === 'views-model' && (from?.type !== 'model-views' || to?.type !== 'model'))
    )
      fail('模型依赖必须为角色图片、多视图、模型。', 400, 'INVALID_EDGE');
    if (
      edge.kind === 'first-frame' &&
      (!from?.assetPath || from.type !== 'image' || to?.type !== 'video')
    ) {
      fail('首帧线必须从已导入图片连到视频输入卡。', 400, 'INVALID_EDGE');
    }
    if (
      edge.kind === 'sequence-source' &&
      (from?.type !== 'video-source' || to?.type !== 'sequence' || to.sourceVideoId !== from.id)
    ) {
      fail('拆帧关系必须从视频素材卡连到对应流程卡。', 400, 'INVALID_EDGE');
    }
    if (
      edge.kind === 'image-to-video' &&
      (from?.type !== 'image' ||
        (!from.assetPath && !from.generationDraft?.sourceImageId) ||
        to?.type !== 'video-source' ||
        !to.assetPath)
    ) {
      fail('图生视频引用必须连接已保存图片或有来源的图片草稿与已保存视频卡。', 400, 'INVALID_EDGE');
    }
    // An edge into an existing image is a plain reference relation (page connect, linked slots,
    // Agent import with sourceId, fill-slot/replace-image keeping incoming edges): no generation
    // provenance is required. An edge into an empty slot must still match what the next
    // generation submits. Cycles and the 14-reference cap are enforced where edges are created.
    if (
      edge.kind === 'image-variant' &&
      (from?.type !== 'image' ||
        (!from.assetPath && !from.generationDraft) ||
        to?.type !== 'image' ||
        (!to.assetPath &&
          !to.referenceInput &&
          (to.generationDraft?.operation !== 'variant' ||
            to.generationDraft.sourceImageId !== from.id)))
    ) {
      fail(
        '图片参考关系必须从已有图片或图片槽连出；连到空图片槽时需带参考输入或对应草稿来源。',
        400,
        'INVALID_EDGE'
      );
    }
    if (
      edge.kind === 'sequence-animation' &&
      (from?.type !== 'sequence' || !from.frameSetInfo || to?.type !== 'animation')
    ) {
      fail('动画关系必须从已保存帧集连到动画卡。', 400, 'INVALID_EDGE');
    }
    let route: CanvasEdge['route'];
    if (edge.route !== undefined) {
      if (!edge.route || typeof edge.route !== 'object' || Array.isArray(edge.route))
        fail('连线位置无效。', 400, 'INVALID_EDGE');
      const offsets = edge.route as Record<string, unknown>;
      route = {
        x: numberIn(offsets.x, -100000, 100000, '连线横向偏移'),
        y: numberIn(offsets.y, -100000, 100000, '连线纵向偏移'),
      };
    }
    return {
      id: edge.id,
      from: edge.from,
      to: edge.to,
      kind: edge.kind,
      ...(route ? { route } : {}),
    };
  }
}

function extensionOf(bytes: Buffer): 'png' | 'jpg' | 'webp' | undefined {
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  if (bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP')
    return 'webp';
  return undefined;
}

function audioExtension(
  bytes: Buffer,
  contentType: string
): 'mp3' | 'wav' | 'ogg' | 'm4a' | undefined {
  const type = contentType.split(';', 1)[0].trim().toLowerCase();
  if (
    bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
    bytes.subarray(8, 12).toString('ascii') === 'WAVE'
  )
    return 'wav';
  if (bytes.subarray(0, 4).toString('ascii') === 'OggS') return 'ogg';
  if (bytes.subarray(4, 8).toString('ascii') === 'ftyp') return 'm4a';
  if (
    bytes.subarray(0, 3).toString('ascii') === 'ID3' ||
    (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)
  )
    return 'mp3';
  if (type === 'audio/mpeg' || type === 'audio/mp3') return 'mp3';
  if (type === 'audio/wav' || type === 'audio/x-wav' || type === 'audio/wave') return 'wav';
  if (type === 'audio/ogg') return 'ogg';
  if (type === 'audio/mp4' || type === 'audio/x-m4a' || type === 'audio/aac') return 'm4a';
  return undefined;
}

function videoExtension(bytes: Buffer, contentType: string): 'mp4' | 'mov' | 'webm' | undefined {
  const type = contentType.split(';', 1)[0].trim().toLowerCase();
  if (type && !['video/mp4', 'video/quicktime', 'video/webm'].includes(type)) return undefined;
  if (bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return 'webm';
  if (bytes.subarray(4, 8).toString() !== 'ftyp') return undefined;
  const brand = bytes.subarray(8, 12).toString();
  return type === 'video/quicktime' || brand === 'qt  ' ? 'mov' : 'mp4';
}
