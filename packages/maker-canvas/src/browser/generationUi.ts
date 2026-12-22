import { refreshCanvasMedia } from './mediaVersions.js';
import { canvasCapabilityReason, type CanvasHostCapabilities } from './capabilities.js';
import { canvasImageTool } from '../features/imageModels.js';
import { matchesCutoutTargetVersion } from '../features/localImageResult.js';
import type { CanvasImageModels } from '../contracts.js';
declare const document: any;
import {
  mergeIconPrompt,
  mergeIconNeedsGeneration,
  configureMergeIcons,
} from '../features/mergeIcons.js';
import { editMergeIcons } from '../browser/mergeIconsUi.js';
import {
  framePairSources,
  setFramePairSource,
  validateFramePairVideo,
} from '../features/framePair.js';
import { canvasNeedsProcessing, invalidateCanvasDependents } from '../features/templateWorkflow.js';
import {
  canvasReferences,
  isCanvasNodeStale,
  isCanvasSourceCurrent,
  snapshotCanvasSource,
} from '../core/dependencies.js';
import { createPromptEditor, formatBuiltinPrompt } from '../browser/promptEditor.js';
import { selectedUiExtraction } from '../features/uiRecognition.js';
import { imageAllowsOutpaint } from '../features/imageFeatures.js';
import {
  IMAGE_OUTPUT_RATIOS,
  nearestOutputRatio,
  canvasOriginalImage,
  preservesUiDesignPixels,
  imageRatioInfo,
  resolveImageSize,
  imageResultWarning,
} from '../features/imageSizing.js';
import { createVideoPrompts } from '../features/videoPrompts.js';
import { videoTaskTiming } from '../features/videoTaskTiming.js';
import type { TemplateOutputDecision } from '../features/templateWorkflow.js';
import type {
  CanvasDocument,
  CanvasEdge,
  CanvasGenerationDraft,
  CanvasNode,
} from '../contracts.js';
import type { CanvasGenerationAttempt } from '../contracts.js';
import type { CanvasModelSettings } from '../contracts.js';
import { videoInputSources, videoAttemptMatchesSources } from '../features/videoInputs.js';
import { withCanvasTimeout } from '../browser/requestTimeout.js';
import { designPngData } from './designPng.js';
import { canvasComposerKey, canvasWebIconAction, openCanvasWebSlotChooser } from './webChrome.js';
import { isUiCutoutSource, uiCutoutPrompt, type UiCutoutColor } from '../features/uiCutout.js';

export interface CanvasWorkflowEdit {
  canSubmit: boolean;
  submit(execute: () => Promise<boolean>): Promise<void>;
}

export function imageEditSources(
  document: CanvasDocument,
  source: CanvasNode,
  targetId?: string
): CanvasNode[] {
  if (targetId !== source.id) return [source];
  const parents = document.edges
    .filter((edge) => edge.to === targetId && edge.kind === 'image-variant')
    .map((edge) =>
      document.nodes.find(
        (node) => node.id === edge.from && node.type === 'image' && node.assetPath
      )
    )
    .filter((node): node is CanvasNode => Boolean(node));
  return parents.length ? [...parents, source] : [source];
}

export interface CanvasGenerationUiOptions {
  /** Web composer: drops explanatory hints and adds the game-asset constraint pill. */
  web?: boolean;
  referencePreview?(source: CanvasNode): Promise<string | undefined>;
  prepareReferencePaths?(sources: CanvasNode[], references: string[]): Promise<string[]>;
  pickProjectImages?(): Promise<{ path: string; name: string; kind?: string }[]>;
  /** Ordinary duration choices in seconds; explicit saved durations still follow model limits. */
  videoDurationOptions?: readonly number[];
  detectUiCutoutColor(paths: string[], mediaUrl: (path: string) => string): Promise<UiCutoutColor>;
  videoPrompts?: ReturnType<typeof createVideoPrompts>;
  store: {
    mediaVersions?(paths: string[]): Promise<Record<string, string>>;
    capabilities?: CanvasHostCapabilities;
    modelSettings?(): Promise<CanvasModelSettings>;
    imageModels?(tool: 'generate_image' | 'edit_image'): Promise<CanvasImageModels>;
    importImage(
      canvasId: string,
      bytes: ArrayBuffer,
      contentType: string
    ): Promise<{ relativePath: string }>;
    mediaUrl(path: string): string;
    prepareMedia?(path: string, refresh?: boolean, timeoutMs?: number): Promise<void>;
    imageInfo?(path: string): Promise<{ width: number; height: number } | undefined>;
    listGeneration(canvasId: string): Promise<any[]>;
    videoHistory?(offset?: number, limit?: number): Promise<{ busy?: { reason?: string } }>;
    generateImage(
      canvasId: string,
      input: Record<string, unknown>,
      signal?: AbortSignal
    ): Promise<any>;
    createVideo(
      canvasId: string,
      input: Record<string, unknown>,
      signal?: AbortSignal
    ): Promise<any>;
    refreshGenerationResult?(canvasId: string, attemptId: string): Promise<{ applied: boolean }>;
    generationAction(
      canvasId: string,
      attemptId: string,
      action: 'query' | 'retry' | 'cancel',
      signal?: AbortSignal
    ): Promise<any>;
  };
  getDocument(): any;
  getSelected(): Set<string>;
  remember(): void;
  markDirty(): void;
  flush(): Promise<boolean>;
  render(): void;
  nextPlacement(type: string): { x: number; y: number };
  loadMedia(path: string): Promise<void>;
  requestImageImport(nodeId: string): void;
  requestVideoImport(nodeId: string): void;
  setError(message: string, level?: 'info' | 'warning' | 'error'): void;
  log?(message: string, level: 'info' | 'warning' | 'error', canvasId?: string): void;
  createId(): string;
  /**
   * Optional: id for a new result card of this attempt (e.g. derived from the attempt id, so two
   * pages filling the same result create the same card). Ignored when that id is already used.
   */
  resultNodeId?(attemptId: string): string;
  resolveTarget?(
    sourceId: string,
    type: 'image' | 'video',
    preferredTargetId?: string
  ): TemplateOutputDecision | undefined;
  onGenerated?(nodeId: string, kind: string): Promise<void>;
  onVideoCreated?(nodeId: string): void;
  onGenerateStart?(): void;
  referencesBlocked?(): boolean;
}

// Keep the submitted prompt stable so existing image-variant receipts can be recognized.
export function gptCutoutPrompt(): string {
  return '精确移除输入图片的全部背景，输出带完整干净 Alpha 透明通道的 PNG。严格保留原图主体的全部像素细节、轮廓、姿态、配色、五官、比例与构图，不得重绘、变形、裁切或改变主体外观；发丝、半透明光效与内部镂空边缘过渡自然干净，无任何背景残色或杂边。';
}

export function createCanvasGenerationUiWithHost(options: CanvasGenerationUiOptions): {
  render(
    card: any,
    node: any,
    nodes: any[],
    operationOverride?: 'outpaint',
    workflow?: CanvasWorkflowEdit
  ): void;
  restore(): Promise<void>;
  applyCutoutAttempt(
    attempt: CanvasGenerationAttempt,
    targetId: string | undefined,
    source: CanvasNode,
    targetVersion?: string
  ): CanvasNode | undefined;
  creditsLabel(node: any): string | undefined;
  imageParameters(node: any): CanvasGenerationDraft['parameters'] | undefined;
  runTemplateVideo(
    nodeId: string,
    duration: number,
    userConfirmed?: boolean,
    useSavedInput?: boolean
  ): Promise<boolean>;
  runTemplateImage(nodeId: string): Promise<boolean>;
  resetDraft(nodeId: string): void;
  hasInputDraft(): boolean;
  isNodeBusy(nodeId: string): boolean;
  taskFeedback?(canvasId: string): {
    pending: string[];
    tasks: { id: string; card: string; status: string }[];
  };
  canStopWaiting(nodeId: string): boolean;
  stopWaiting(nodeId: string): void;
  hasUnsettledResult(nodeId: string): boolean;
  /** Changes whenever composer-only view state does, so the page rebuilds instead of reusing it. */
  composerViewKey(): number;
  /** Original image behind a card; the 跟随原稿 hint must rebuild when it changes. */
  composerSourceKey(nodeId: string): string;
  recoverForRetry(
    nodeId: string,
    force?: boolean,
    allowChangedUnknown?: boolean
  ): Promise<'recovered' | 'released' | 'waiting' | 'blocked' | 'unknown'>;
  retryChangedImageOnce(nodeId: string): Promise<boolean>;
  nodeState(
    nodeId: string
  ): { status: string; canQuery: boolean; canRetry?: boolean; refreshResult?: boolean } | undefined;
  queueBlockReason(nodeId: string): string | undefined;
  failure(nodeId: string): string | undefined;
  retryableImage(nodeId: string): boolean;
  retryImage(nodeId: string): Promise<void>;
  queryNode(nodeId: string, throwOnError?: boolean): Promise<void>;
  recoverVideo(attempt: any): Promise<boolean>;
  imageTarget(node: any): string | undefined;
  imageSizing(nodeId: string):
    | (Pick<CanvasGenerationAttempt, 'referenceImages' | 'originalImage' | 'warnings'> & {
        requestedSize?: string;
        actual?: CanvasGenerationAttempt['resultImageInfo'];
      })
    | undefined;
  readonly isBusy: boolean;
} {
  const GAME_ASSET_CONSTRAINTS =
    '游戏素材约束：单个主体、完整不裁切、四周保留动作空间；背景均匀纯色；不出现地面、地砖、站台、展示台、底座、台阶、接触阴影、投影、反射、文字、Logo、水印或其他角色。';
  const videoPrompts = options.videoPrompts || createVideoPrompts();
  // Texts appended this session, so results of an edited constraint are still stripped on return.
  const sentConstraints = new Set<string>([GAME_ASSET_CONSTRAINTS]);
  let constraintPopover: string | undefined;
  // The page reuses a focused composer while its key is unchanged; this bumps that key.
  let composerView = 0;
  function setConstraintPopover(value: string | undefined): void {
    if (constraintPopover === value) return;
    constraintPopover = value;
    composerView++;
  }
  // Outside presses close it; otherwise it reopens whenever the same card is selected again.
  globalThis.document?.addEventListener?.(
    'pointerdown',
    (event: any) => {
      const target = event.target;
      if (constraintPopover && !target?.closest?.('.generation-asset-wrap'))
        setConstraintPopover(undefined);
    },
    true
  );

  /** Host-chosen id for a new result card; falls back to a fresh id when absent or taken. */
  function newResultNodeId(attemptId: string): string {
    const chosen = options.resultNodeId?.(attemptId);
    if (chosen && !options.getDocument()?.nodes.some((node: any) => node.id === chosen))
      return chosen;
    return options.createId();
  }

  /** The canvas-level edited text wins; blank or absent falls back to the built-in block. */
  function constraintText(): string {
    const value = options.getDocument()?.settings?.assetConstraintText;
    return typeof value === 'string' && value.trim() ? value.trim() : GAME_ASSET_CONSTRAINTS;
  }

  function constraintSuffix(prompt: string): string | undefined {
    const known = [constraintText(), ...sentConstraints].sort((a, b) => b.length - a.length);
    return known.find((text) => prompt.endsWith('\n\n' + text));
  }

  function withGameAssetConstraints(prompt: string): string {
    if (prompt.includes('游戏素材约束：') || constraintSuffix(prompt)) return prompt;
    const text = constraintText();
    sentConstraints.add(text);
    return prompt + '\n\n' + text;
  }

  /** The constraint block is request-only; cards store and show just the user's text. */
  function userPrompt(prompt: string): string {
    const suffix = constraintSuffix(prompt);
    return suffix ? prompt.slice(0, -(suffix.length + 2)) : prompt;
  }

  function samePrompt(left: unknown, right: unknown): boolean {
    return userPrompt(String(left ?? '')) === userPrompt(String(right ?? ''));
  }

  /** Saved choice wins; otherwise 1:1 generation defaults on (wide/tall ratios are usually scenes). */
  function assetConstraintsEnabled(node: any, operation: string): boolean {
    const settings = imageSettings.get(referenceKey(node));
    const saved =
      settings?.assetConstraints ??
      node.generationDraft?.parameters?.assetConstraints ??
      node.generation?.parameters?.assetConstraints;
    if (typeof saved === 'boolean') return saved;
    const stored = node.generationDraft?.prompt ?? node.generation?.prompt ?? '';
    if (String(stored).includes('游戏素材约束：')) return true;
    const ratio =
      settings?.aspectRatio ??
      node.generationDraft?.parameters?.aspectRatio ??
      node.generation?.parameters?.aspectRatio ??
      '1:1';
    // A result follows how it was made; reruns of edits stay unconstrained as before.
    const made = (node.assetPath && node.generation?.operation) || operation;
    // The default page has no switch, so only Web (where users can toggle) follows the ratio.
    return made === 'generate' && (!options.web || ratio === '1:1');
  }

  /** Visible summary of what 单体模式 adds; a custom text gets one generic tag. */
  function constraintTags(): HTMLElement {
    const tags = document.createElement('div');
    tags.className = 'generation-asset-tags';
    tags.setAttribute('aria-label', '单体模式效果');
    fillConstraintTags(tags);
    return tags;
  }

  function fillConstraintTags(tags: Element) {
    const labels =
      constraintText() === GAME_ASSET_CONSTRAINTS
        ? ['单个主体', '纯色背景', '无地面/阴影/文字']
        : ['自定义单体规范'];
    tags.replaceChildren(
      ...labels.map((label) => {
        const tag = document.createElement('span');
        tag.textContent = label;
        return tag;
      })
    );
  }

  /** The text is canvas-wide; editing it must not leave stale tags or pill titles until a re-render. */
  function refreshConstraintSummaries() {
    document.querySelectorAll('.generation-asset-tags').forEach(fillConstraintTags);
    document.querySelectorAll('.generation-asset-constraints').forEach((pill: Element) => {
      const enabled = pill.getAttribute('aria-pressed') === 'true';
      pill.setAttribute(
        'title',
        (enabled ? '单体模式已开启：' : '单体模式已关闭：') + constraintText()
      );
    });
  }

  function templateVideoPrompt(prompt: unknown): string {
    return videoPrompts.prepare(String(prompt || ''));
  }

  const attempts = new Map<string, any>();
  const retryableImages = new Set<string>();
  const unconfirmedImages = new Map<string, number>();
  /**
   * Unconfirmed image attempts the 015 run gave up on after querying them: a later submission
   * for the same card may proceed (it can cost one extra generation). Session-only.
   */
  const abandonedAttempts = new Set<string>();
  function isSupersededUnknown(attempt: any): boolean {
    return (
      attempt.kind === 'image' &&
      attempt.status === 'unknown' &&
      Boolean(options.getDocument()?.supersededImageAttemptIds?.includes(attempt.id))
    );
  }
  function imageSizeBlockReason(attempt: any): string | undefined {
    if (!attempt?.resultImageInfo) return;
    if (attempt.parameters?.preserveOriginalPixels)
      return imageResultWarning(attempt.resultImageInfo, attempt.parameters.targetSize, true);
    const plan = attempt.uiAtlasPlan;
    // An extra full-screen background has no pixel-bound slots; assembly fits it with cover.
    if (!plan?.nativeLayout && plan?.slots.length === 1 && plan.slots[0].role === 'background')
      return;
    const current = options.getDocument();
    if (
      attempt.cutoutColor &&
      current?.edges.some(
        (edge: CanvasEdge) => edge.from === attempt.targetNodeId && edge.kind === 'image-assets'
      ) &&
      !isUiCutoutSource(current, attempt.targetNodeId)
    )
      return;
    return imageResultWarning(
      attempt.resultImageInfo,
      attempt.parameters?.targetSize,
      attempt.parameters?.preserveOriginalPixels
    );
  }
  function recordAttempt(attempt: any) {
    attempts.set(attempt.id, attempt);
    const key = attempt.canvasId + ':' + attempt.targetNodeId;
    const started = unconfirmedImages.get(key);
    if (
      attempt.kind === 'image' &&
      started !== undefined &&
      Date.parse(attempt.createdAt) >= started
    )
      unconfirmedImages.delete(key);
  }
  const inFlight = new Set<string>();
  const retryingImages = new Set<string>();
  const imageFailures = new Map<string, string>();
  const drafts = new Map<string, { value: string; saved: string; attemptId?: string }>();
  const references = new Map<string, string[]>();
  const removedImageSources = new Map<string, Map<string, string>>();
  const inputBaselines = new Map<string, { node: any; canvasId: string; value: string }>();
  const importingReferences = new Set<string>();
  const videoWaits = new Map<string, () => void>();
  const imageWaits = new Map<string, () => void>();
  const stoppedVideos = new Set<string>();
  const stoppedImages = new Set<string>();
  const stoppedAttempts = new Set<string>();
  const videoKey = (canvasId: string, nodeId: string) => canvasId + ':' + nodeId;
  async function waitVideoRequest(
    request: Promise<any>,
    canvasId: string,
    nodeId: string,
    createdAt: string,
    attemptId?: string,
    controller?: AbortController
  ) {
    const key = videoKey(canvasId, nodeId);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    let stoppedAt = '';
    async function cancelAttempt(attempt: any, fromRequest = false) {
      if (attempt.kind !== 'video' || attempt.targetNodeId !== nodeId) return;
      if (!fromRequest) {
        if (attemptId ? attempt.id !== attemptId : attempt.createdAt < createdAt) return;
        if (!attemptId && attempt.createdAt >= stoppedAt) return;
      }
      stoppedAttempts.add(attempt.id);
      attempts.set(attempt.id, { ...attempt, localWaitCanceledAt: new Date().toISOString() });
      try {
        await options.store.generationAction(canvasId, attempt.id, 'cancel');
      } catch {
        options.setError('已停止本地等待，但停止标记保存失败；旧结果请从视频历史核实。', 'warning');
      }
    }
    const interrupted = new Promise<undefined>((resolve) => {
      const stop = () => {
        if (stopped) return;
        stopped = true;
        stoppedAt = new Date().toISOString();
        stoppedVideos.add(key);
        resolve(undefined);
        controller?.abort();
        void options.store
          .listGeneration(canvasId)
          .then(async (list: any[]) => {
            for (const attempt of list) await cancelAttempt(attempt);
            if (options.getDocument()?.id === canvasId) options.render();
          })
          .catch(() =>
            options.setError('已停止等待；历史暂时读取失败，请稍后刷新视频历史。', 'warning')
          );
      };
      videoWaits.set(key, stop);
      timer = setTimeout(stop, 5 * 60_000);
    });
    options.render();
    try {
      const result = await Promise.race([
        request.then((result) => {
          if (stopped && result?.id) void cancelAttempt(result, true);
          return result;
        }),
        interrupted,
      ]);
      if (!stopped && result !== undefined) return result;
      options.setError(
        '已结束本地等待；远端任务不会取消，结果可在视频历史中取回，也可明确发起新生成。',
        'warning'
      );
      return;
    } finally {
      clearTimeout(timer);
      videoWaits.delete(key);
    }
  }
  const imageSettings = new Map<
    string,
    { model: string; resolution: string; aspectRatio: string; assetConstraints?: boolean }
  >();
  const displayedImageModels = new Map<string, CanvasImageModels>();
  // Composer re-renders on every state tick; refetching per render made the model select flicker.
  const imageModelsByTool = new Map<string, CanvasImageModels>();
  const imageModelRequests = new Map<string, Promise<CanvasImageModels>>();
  function loadImageModels(tool: 'generate_image' | 'edit_image'): Promise<CanvasImageModels> {
    const pending = imageModelRequests.get(tool);
    if (pending) return pending;
    // Callers chain on the host promise itself, so the fill keeps its original microtask timing.
    const request = options.store.imageModels!(tool);
    imageModelRequests.set(tool, request);
    request.then(
      (available) => {
        if (imageModelRequests.get(tool) === request) imageModelsByTool.set(tool, available);
      },
      () => {
        if (imageModelRequests.get(tool) === request) imageModelRequests.delete(tool);
      }
    );
    return request;
  }
  const videoSettings = new Map<
    string,
    { model: string; resolution: string; duration: number; ratio: string; mode: string }
  >();

  function referenceKey(node: any): string {
    return options.getDocument().id + '/' + node.id;
  }
  function savedPrompt(node: CanvasNode): string {
    return node.generationDraft?.prompt ?? node.generation?.prompt ?? '';
  }

  function draftPrompt(node: CanvasNode): string {
    const draft = drafts.get(referenceKey(node));
    const saved = savedPrompt(node);
    return draft && draft.saved === saved && draft.attemptId === node.generation?.attemptId
      ? draft.value
      : saved;
  }

  function setDraftPrompt(node: CanvasNode, value: string): void {
    drafts.set(referenceKey(node), {
      value,
      saved: savedPrompt(node),
      attemptId: node.generation?.attemptId,
    });
  }

  function referencePaths(node: any): string[] {
    return references.get(referenceKey(node)) || node.generation?.referenceImagePaths || [];
  }
  function inputState(node: any): string {
    const image = node.type === 'image';
    const settings =
      (image ? imageSettings : videoSettings).get(referenceKey(node)) ||
      node.generationDraft?.parameters ||
      node.generation?.parameters ||
      {};
    const prompt = formatBuiltinPrompt(draftPrompt(node));
    return JSON.stringify({
      prompt: node.generationDraft
        ? undefined
        : image
          ? userPrompt(prompt)
          : videoPrompts.prepare(prompt),
      assetConstraints: image ? settings.assetConstraints : undefined,
      model: image && node.generationDraft ? undefined : settings.model || (image ? 'auto' : '2.0'),
      resolution: settings.resolution || (image ? '1K' : '720p'),
      ratio: image ? settings.aspectRatio || '1:1' : settings.ratio || 'adaptive',
      duration: image ? undefined : settings.duration || 4,
      mode: image ? undefined : currentVideoMode(node),
      references: referencePaths(node),
      removed: [...(removedImageSources.get(referenceKey(node)) || [])],
    });
  }
  function rememberInput(node: any): void {
    const key = referenceKey(node);
    if (!inputBaselines.has(key))
      inputBaselines.set(key, {
        node,
        canvasId: options.getDocument().id,
        value: inputState(node),
      });
  }
  function includesImageSource(node: any, source: any): boolean {
    return removedImageSources.get(referenceKey(node))?.get(source.id) !== source.assetPath;
  }
  function currentVideoMode(node: any): string {
    if (node.videoInputMode === 'first_last_frame') return 'first_last_frame';
    const count = referenceSources(node).length + referencePaths(node).length;
    // Web hosts accept prompt-only videos; any connected or imported image switches back to image modes.
    if (options.web && !count && !node.draftSourceId) return 'text_to_video';
    const saved =
      videoSettings.get(referenceKey(node))?.mode ||
      node.generationDraft?.parameters?.mode ||
      node.generation?.parameters?.mode;
    return (saved !== 'text_to_video' && saved) || (count === 1 ? 'first_frame' : 'select_mode');
  }

  function referenceLimit(node: any): number {
    if (node.type === 'image') {
      const available = displayedImageModels.get(referenceKey(node));
      const settings =
        imageSettings.get(referenceKey(node)) ||
        node.generationDraft?.parameters ||
        node.generation?.parameters;
      const selectedModel = node.generationDraft?.parameters?.model ?? settings?.model;
      const model =
        !selectedModel || selectedModel === 'auto' ? available?.defaultModel : selectedModel;
      return available?.models.find((item) => item.id === model)?.maxReferenceImages ?? 14;
    }
    const mode = currentVideoMode(node);
    const model =
      videoSettings.get(referenceKey(node))?.model ||
      node.generationDraft?.parameters?.model ||
      node.generation?.parameters?.model ||
      '2.0';
    return mode === 'first_frame' ? 1 : mode === 'first_last_frame' ? 2 : model === '2.5' ? 30 : 9;
  }

  async function importReferences(
    node: any,
    files: any[],
    canvasId: string,
    workflow?: CanvasWorkflowEdit
  ): Promise<void> {
    const current = options.getDocument();
    if (node.videoInputMode === 'first_last_frame') {
      options.setError('请在首帧、尾帧位置选择画布图片；更换文件请使用对应图片卡。');
      return;
    }
    if (
      !current ||
      !files.length ||
      current.id !== canvasId ||
      !current.nodes.some((item: any) => item.id === (node.draftSourceId || node.id))
    )
      return;
    const key = referenceKey(node);
    if (importingReferences.has(key) || inFlight.has(node.id)) return;
    const maxBytes = (node.type === 'image' ? 10 : 20) * 1024 * 1024;
    if (files.some((file) => file.size > maxBytes)) {
      options.setError('参考图片不能超过 ' + maxBytes / 1024 / 1024 + ' MiB。');
      return;
    }
    if (
      files.some(
        (file) => file.type && !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)
      )
    ) {
      options.setError('参考图只接受 PNG、JPEG 或 WebP。');
      return;
    }
    const implicitCount = referenceSources(node, Boolean(workflow)).length;
    const limit = referenceLimit(node);
    if (referencePaths(node).length + implicitCount + files.length > limit) {
      options.setError(
        '当前输入方式最多支持 ' +
          limit +
          ' 张图片（包含已连接的来源图），请调整输入方式或移除参考图。'
      );
      return;
    }
    importingReferences.add(key);
    options.render();
    try {
      for (const file of files) {
        const saved = await options.store.importImage(
          current.id,
          await file.arrayBuffer(),
          file.type || 'application/octet-stream'
        );
        if (
          options.getDocument()?.id !== current.id ||
          !options
            .getDocument()
            .nodes.some((item: any) => item.id === (node.draftSourceId || node.id))
        ) {
          options.setError('已离开原卡片，参考图未添加到其他卡片。');
          return;
        }
        rememberInput(node);
        references.set(key, [...referencePaths(node), saved.relativePath]);
      }
      options.setError('');
    } catch (error) {
      options.setError(error instanceof Error ? error.message : '参考图片导入失败，请重试。');
    } finally {
      importingReferences.delete(key);
      options.render();
    }
  }

  async function addReferencePaths(
    node: any,
    paths: string[],
    canvasId: string,
    workflow?: CanvasWorkflowEdit
  ) {
    const current = options.getDocument();
    if (
      !current ||
      current.id !== canvasId ||
      !current.nodes.some((item: any) => item.id === (node.draftSourceId || node.id))
    )
      return;
    const key = referenceKey(node);
    if (importingReferences.has(key) || inFlight.has(node.id)) return;
    const existing = referencePaths(node);
    const sources = referenceSources(node, Boolean(workflow));
    const added = [...new Set(paths)].filter(
      (path) => !existing.includes(path) && !sources.some((source) => source.assetPath === path)
    );
    if (sources.length + existing.length + added.length > referenceLimit(node)) {
      options.setError('参考图数量超过当前输入方式的上限，请先移除部分图片。');
      return;
    }
    importingReferences.add(key);
    options.render();
    try {
      for (const path of added) await options.loadMedia(path);
      if (
        options.getDocument() !== current ||
        !current.nodes.some((item: any) => item.id === (node.draftSourceId || node.id))
      )
        return;
      rememberInput(node);
      references.set(key, [...existing, ...added]);
      options.setError('');
    } catch (error) {
      options.setError(error instanceof Error ? error.message : '参考图读取失败。');
    } finally {
      importingReferences.delete(key);
      options.render();
    }
  }
  let cancelReferencePick: (() => void) | undefined;
  function pickCanvasReference(node: any, canvasId: string, workflow?: CanvasWorkflowEdit) {
    cancelReferencePick?.();
    const hint = document.createElement('div');
    hint.className = 'canvas-reference-pick-hint';
    hint.setAttribute('role', 'status');
    hint.textContent = '点击画布图片添加参考；Esc 或点击完成退出';
    const done = button('完成', () => cancel());
    hint.append(done);
    document.body.append(hint);
    function cancel() {
      hint.remove();
      document.removeEventListener('pointerdown', choose, true);
      document.removeEventListener('keydown', key, true);
      cancelReferencePick = undefined;
      options.setError('');
    }
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      cancel();
    };
    let adding = false;
    const choose = (event: PointerEvent) => {
      if (event.button !== 0 || hint.contains(event.target as Node)) return;
      const current = options.getDocument();
      if (current?.id !== canvasId) {
        cancel();
        return;
      }
      const card = (event.target as Element)?.closest?.('.card[data-id]');
      if (!card) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const source = current.nodes.find((item: any) => item.id === card.getAttribute('data-id'));
      if (!source || source.type !== 'image' || !source.assetPath || source.id === node.id) {
        options.setError('请选择另一张已有图片的卡片。');
        return;
      }
      if (adding || inFlight.has(node.id)) {
        options.setError('参考图处理中，请稍候再选下一张。');
        return;
      }
      adding = true;
      void (async () => {
        try {
          const paths = options.prepareReferencePaths
            ? await options.prepareReferencePaths([source], [])
            : [source.assetPath];
          await addReferencePaths(node, paths, canvasId, workflow);
        } catch (error) {
          options.setError(error instanceof Error ? error.message : '参考图添加失败。');
        } finally {
          adding = false;
        }
      })();
    };
    cancelReferencePick = cancel;
    document.addEventListener('pointerdown', choose, true);
    document.addEventListener('keydown', key, true);
  }

  function referenceSources(node: any, reuseTarget = false): any[] {
    const current = options.getDocument();
    const draftSourceIds = node.generationDraft?.sourceImageIds?.length
      ? node.generationDraft.sourceImageIds
      : [];
    if (draftSourceIds.length) {
      return draftSourceIds
        .map((id: string) => current.nodes.find((item: any) => item.id === id))
        .filter((source: any) => source?.type === 'image' && source.assetPath)
        .filter((source: any) => includesImageSource(node, source));
    }
    if (node.referenceInput) {
      const sources = videoInputSources(current, node);
      if (
        node.type === 'image' &&
        node.referenceInput.includeSelf &&
        node.assetPath &&
        !sources.some((source) => source.id === node.id)
      )
        sources.push(node);
      return sources.filter((source) => includesImageSource(node, source));
    }
    if (node.type !== 'image')
      return videoInputSources(current, node).filter((source) => includesImageSource(node, source));
    if (usesResultInputs(node))
      return resultInputSources(node).filter((source) => includesImageSource(node, source));
    const sourceId =
      node.draftSourceId ||
      node.generationDraft?.sourceImageId ||
      node.generation?.sourceImageId ||
      current.edges.find((edge: any) => edge.to === node.id)?.from;
    const source =
      node.type === 'image' && node.assetPath
        ? node
        : current.nodes.find((item: any) => item.id === sourceId);
    const decision =
      node.type === 'image'
        ? reuseTarget
          ? { kind: 'reuse', nodeId: node.id }
          : options.resolveTarget?.(source?.id || node.id, 'image', node.id)
        : undefined;
    return source?.assetPath
      ? imageEditSources(
          current,
          source,
          decision?.kind === 'reuse' ? decision.nodeId : undefined
        ).filter((item) => includesImageSource(node, item))
      : [];
  }

  function renderReferences(
    panel: any,
    node: any,
    busy: boolean,
    workflow?: CanvasWorkflowEdit
  ): void {
    const key = referenceKey(node);
    const sources = referenceSources(node, Boolean(workflow));
    const paths = referencePaths(node);
    const mode = node.type === 'image' ? undefined : currentVideoMode(node);
    const strip = document.createElement('div');
    strip.className = 'generation-references';
    function thumbnail(path: string, labelText: string, index?: number, source?: any): void {
      const tile = document.createElement('div');
      tile.className = 'generation-reference';
      const preview = document.createElement('img');
      const status = document.createElement('span');
      status.className = 'generation-reference-status';
      status.setAttribute('role', 'status');
      function showStatus(message: string) {
        preview.style.display = message ? 'none' : '';
        status.hidden = !message;
        status.textContent = message;
      }
      function showUnavailable() {
        showStatus('无法预览');
        tile.title = '参考图无法预览，请检查素材文件后重新选择。';
      }
      preview.addEventListener('error', showUnavailable);
      const cachedUrl = options.store.mediaUrl(path);
      if (cachedUrl && !(source && options.referencePreview)) {
        showStatus('');
        preview.src = cachedUrl;
      } else {
        showStatus('加载中');
        void (async () => {
          if (!cachedUrl) await options.store.prepareMedia?.(path, false, 15000);
          const annotatedUrl = source ? await options.referencePreview?.(source) : undefined;
          const url = annotatedUrl || options.store.mediaUrl(path);
          if (!tile.isConnected) return;
          if (!url) {
            showUnavailable();
            return;
          }
          if (annotatedUrl) tile.title = '包含图片区域内的标注';
          showStatus('');
          preview.src = url;
        })().catch(() => {
          if (tile.isConnected) showUnavailable();
        });
      }
      preview.alt = labelText;
      const label = document.createElement('small');
      label.textContent = labelText;
      // Web hides the caption under 44px thumbnails, so video frames keep their role as a badge.
      if (options.web && node.type !== 'image') tile.dataset.role = labelText.split(' · ')[0];
      tile.append(preview, status, label);
      if (index !== undefined || source) {
        const removeLabel = source ? '移除' + labelText + '参考' : '移除参考图 ' + (index! + 1);
        const remove = button(
          '×',
          () => {
            rememberInput(node);
            if (source) {
              const removed = removedImageSources.get(key) || new Map<string, string>();
              removed.set(source.id, source.assetPath);
              removedImageSources.set(key, removed);
            } else {
              references.set(
                key,
                referencePaths(node).filter((_, position) => position !== index)
              );
            }
            options.render();
          },
          {
            className: 'generation-reference-remove',
            title: removeLabel,
            disabled: busy,
          }
        );
        remove.setAttribute('aria-label', removeLabel);
        tile.append(remove);
      }
      strip.append(tile);
    }
    function referenceLabel(position: number): string {
      return mode === 'first_last_frame'
        ? position === 0
          ? '首帧'
          : position === 1
            ? '尾帧'
            : '多余参考图'
        : mode === 'first_frame'
          ? '首帧'
          : '参考图 ' + (position + 1);
    }
    if (node.videoInputMode === 'first_last_frame') {
      const current = options.getDocument();
      const frames = framePairSources(current, node.id);
      for (const [role, label] of [
        ['first', '首帧'],
        ['last', '尾帧'],
      ] as const) {
        const source = frames[role];
        const field = selectControl(
          label + '图片',
          [
            '',
            ...current.nodes
              .filter((item: any) => item.type === 'image' && item.assetPath)
              .map((item: any) => item.id),
          ],
          source?.id || ''
        );
        field.querySelector('span').textContent = label + ' · 必填';
        const select = field.querySelector('select');
        for (const option of Array.from(select.options) as any[])
          option.textContent =
            current.nodes.find((item: any) => item.id === option.value)?.title || '请选择' + label;
        select.disabled = busy || options.referencesBlocked?.() || frameReferenceBlocked(node.id);
        if (source?.assetPath) {
          thumbnail(source.assetPath, label);
          field.prepend(strip.lastChild);
        }
        select.addEventListener('change', async () => {
          if (
            options.getDocument() !== current ||
            inFlight.has(node.id) ||
            importingReferences.has(key) ||
            options.referencesBlocked?.() ||
            frameReferenceBlocked(node.id)
          )
            return;
          try {
            const chosen = current.nodes.find((item: any) => item.id === select.value);
            if (
              chosen &&
              (canvasNeedsProcessing(current, chosen) || frameReferenceBlocked(chosen.id))
            )
              throw new Error('请先完成参考图片的生成或处理。');
            const next = { ...current, edges: current.edges.slice() };
            setFramePairSource(next, node.id, role, select.value || undefined, options.createId);
            options.remember();
            current.edges = next.edges;
            if (node.sectionId) node.templatePending = true;
            invalidateCanvasDependents(current, node.id);
            options.markDirty();
            importingReferences.add(key);
            options.render();
            if (!(await options.flush()))
              throw new Error('首尾帧设置尚未保存，请保存画布后再生成。');
            options.setError('');
          } catch (error) {
            options.setError((error as Error).message);
          } finally {
            importingReferences.delete(key);
            options.render();
          }
        });
        strip.append(field);
      }
      panel.append(strip);
      return;
    }
    sources.forEach((item: any, index: number) => {
      if (item.assetPath)
        thumbnail(
          item.assetPath,
          node.type === 'image'
            ? item.id === node.id
              ? '当前图片'
              : '来源图片 · ' + item.title
            : referenceLabel(index) + ' · ' + item.title,
          undefined,
          node.type === 'image' ? item : undefined
        );
    });
    paths.forEach((path, index) =>
      thumbnail(
        path,
        node.type === 'image' ? '参考图 ' + (index + 1) : referenceLabel(sources.length + index),
        index
      )
    );
    const full = sources.length + paths.length >= referenceLimit(node);
    const add = button(
      '+',
      () => {
        const canvasId = options.getDocument().id;
        const upload = () => {
          const picker = document.createElement('input');
          picker.type = 'file';
          picker.accept = 'image/png,image/jpeg,image/webp';
          picker.multiple = true;
          picker.addEventListener('change', () => {
            void importReferences(node, Array.from(picker.files || []), canvasId, workflow);
          });
          picker.click();
        };
        if (!options.web) {
          upload();
          return;
        }
        openCanvasWebSlotChooser({
          anchor: add,
          label: '添加参考图',
          restoreFocus: () => add.focus(),
          items: [
            { label: '上传本地图片', icon: 'image', run: upload },
            ...(options.pickProjectImages
              ? [
                  {
                    label: '从素材库选择',
                    icon: 'image' as const,
                    run: () => {
                      void options.pickProjectImages!()
                        .then((items) =>
                          addReferencePaths(
                            node,
                            items
                              .filter((item) => !item.kind || item.kind === 'image')
                              .map((item) => item.path),
                            canvasId,
                            workflow
                          )
                        )
                        .catch((error) =>
                          options.setError(
                            error instanceof Error ? error.message : '素材库读取失败。'
                          )
                        );
                    },
                  },
                ]
              : []),
            {
              label: '从画布选择',
              icon: 'image',
              run: () => pickCanvasReference(node, canvasId, workflow),
            },
          ],
        });
      },
      {
        className: 'generation-reference-add',
        title: full ? '已达到当前模式的参考图上限' : '添加参考图（可多选）',
        disabled: busy || full,
      }
    );
    add.setAttribute('aria-label', '导入参考图');
    strip.append(add);
    panel.append(strip);
    if (node.type === 'image' && !sources.length && !paths.length && !options.web) {
      const hint = document.createElement('small');
      hint.className = 'generation-reference-hint';
      hint.textContent = '未使用参考图，将仅根据提示词生成。';
      panel.append(hint);
    }
    if (importingReferences.has(key)) {
      const status = document.createElement('small');
      status.textContent = '参考图导入中…';
      strip.append(status);
    }
  }

  function frameReferenceBlocked(nodeId: string): boolean {
    return (
      inFlight.has(nodeId) ||
      [...attempts.values()].some(
        (attempt) =>
          attempt.canvasId === options.getDocument()?.id &&
          attempt.targetNodeId === nodeId &&
          !isSupersededUnknown(attempt) &&
          !explicitPreExecutionRejection(attempt) &&
          ['pending', 'running', 'unknown', 'canceled'].includes(attempt.status)
      )
    );
  }

  function button(
    label: string,
    handler: () => unknown,
    buttonOptions: { className?: string; title?: string; disabled?: boolean } = {}
  ): any {
    const element = document.createElement('button');
    element.type = 'button';
    element.textContent = label;
    element.className = buttonOptions.className || 'generation-action';
    if (buttonOptions.title) element.title = buttonOptions.title;
    element.disabled = Boolean(buttonOptions.disabled);
    element.addEventListener('click', (event: any) => {
      event.stopPropagation();
      void handler();
    });
    return element;
  }

  function startGeneration(): void {
    // Sending commits the constraint choice, so the popover should not reopen with the result.
    setConstraintPopover(undefined);
    options.onGenerateStart?.();
  }
  /** Web 素材规范 popover: per-card switch plus the canvas-wide editable constraint text. */
  function constraintPopoverPanel(enabled: boolean, toggle: () => void): HTMLElement {
    const panel = document.createElement('div');
    panel.className = 'generation-asset-popover';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', '单体模式');
    const head = document.createElement('div');
    head.className = 'generation-asset-head';
    const label = document.createElement('b');
    label.textContent = '单体模式';
    const toggleSwitch = button('', toggle, { className: 'generation-asset-switch' });
    toggleSwitch.setAttribute('role', 'switch');
    toggleSwitch.setAttribute('aria-checked', String(enabled));
    toggleSwitch.setAttribute('aria-label', enabled ? '关闭单体模式' : '开启单体模式');
    head.append(label, toggleSwitch);
    const hint = document.createElement('p');
    hint.className = 'generation-asset-hint';
    hint.textContent =
      '只画一个完整主体、纯色背景，去掉场景、地面、阴影和文字，方便抠图放进游戏。要生成场景图、海报时请关闭。';
    const text = document.createElement('textarea');
    text.className = 'generation-asset-text';
    text.rows = 5;
    text.maxLength = 2000;
    text.value = constraintText();
    text.setAttribute('aria-label', '单体模式约束内容');
    const reset = button('恢复默认', () => write(GAME_ASSET_CONSTRAINTS), {
      className: 'generation-asset-reset',
    });
    let remembered = false;
    function write(value: string) {
      const current = options.getDocument();
      if (!current) return;
      if (!remembered) {
        options.remember();
        remembered = true;
      }
      const settings = { ...(current.settings || {}) };
      // The built-in text is the default, so storing it again would only pin today's wording.
      if (!value.trim() || value.trim() === GAME_ASSET_CONSTRAINTS)
        delete settings.assetConstraintText;
      else settings.assetConstraintText = value;
      if (Object.keys(settings).length) current.settings = settings;
      else delete current.settings;
      if (text.value !== value) text.value = value;
      reset.disabled = constraintText() === GAME_ASSET_CONSTRAINTS;
      refreshConstraintSummaries();
      options.markDirty();
    }
    reset.disabled = constraintText() === GAME_ASSET_CONSTRAINTS;
    text.addEventListener('focus', () => (remembered = false));
    text.addEventListener('input', () => write(text.value));
    panel.addEventListener('keydown', (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      setConstraintPopover(undefined);
      options.render();
    });
    panel.append(head, hint, text, reset);
    return panel;
  }

  function promptField(node: any, placeholder: string): any {
    const input = document.createElement('textarea');
    input.rows = 4;
    input.value = formatBuiltinPrompt(draftPrompt(node));
    if (node.type !== 'image') input.value = videoPrompts.prepare(input.value);
    else input.value = userPrompt(input.value);
    input.placeholder = placeholder;
    input.className = 'generation-prompt';
    input.addEventListener('pointerdown', (event: any) => event.stopPropagation());
    const canvasId = options.getDocument().id;
    input.addEventListener('input', () => {
      const current = options.getDocument();
      const live =
        current?.id === canvasId &&
        (current.nodes.find((item: CanvasNode) => item.id === node.id) ||
          (node.draftSourceId && node));
      if (!live) return;
      if (!live.generationDraft) rememberInput(live);
      if (live.generationDraft) {
        live.generationDraft.prompt = input.value;
        options.markDirty();
      }
      setDraftPrompt(live, input.value);
    });
    return input;
  }

  function selectControl(label: string, values: string[], current: string): any {
    const wrapper = document.createElement('label');
    wrapper.className = 'generation-field';
    const caption = document.createElement('span');
    caption.textContent = label;
    const select = document.createElement('select');
    select.className = 'generation-mode';
    select.setAttribute('aria-label', label);
    values.forEach((value) => {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = value === 'source' ? '跟随原稿' : value;
      option.selected = value === current;
      select.append(option);
    });
    select.addEventListener('pointerdown', (event: any) => event.stopPropagation());
    wrapper.append(caption, select);
    Object.defineProperty(wrapper, 'value', { get: () => select.value });
    return wrapper;
  }

  function promptFor(
    node: any,
    input: any,
    operation: 'generate' | 'variant' | 'outpaint'
  ): string {
    const defaults: Record<string, string> = {
      generate:
        '生成一个用于游戏的二次元角色、道具或怪物素材，主体完整，结构清晰，适合后续动作生成和序列帧抽取',
      variant:
        '保持参考图中的游戏素材身份、主要外观和构图，只根据输入要求生成一个可用于游戏的变体，主体完整不裁切',
      outpaint:
        '保持游戏角色主体、武器和比例不变，扩展战斗场景与背景空间，补全动作和道具区域，主体不出画面',
    };
    const value = userPrompt(
      input.value.trim() ||
        node.generationDraft?.prompt ||
        node.generation?.prompt ||
        defaults[operation]
    );
    // Only the request carries the constraint block; the card keeps the user's text.
    const constrained = assetConstraintsEnabled(node, operation);
    input.value = value;
    setDraftPrompt(node, value);
    return constrained ? withGameAssetConstraints(value) : value;
  }

  function generationParameters(attempt: any, node?: any) {
    const { model, resolution, aspectRatio, ratio, duration, mode } =
      attempt.parameters || node?.generation?.parameters || {};
    return Object.fromEntries(
      Object.entries({ model, resolution, aspectRatio, ratio, duration, mode }).filter(
        ([, value]) => value !== undefined
      )
    );
  }

  /** Mivo's slot rule: a card holding an AI result is regenerated into itself; imported images branch. */
  function regeneratesInPlace(node: any): boolean {
    return Boolean(
      options.web &&
        node.type === 'image' &&
        node.assetPath &&
        node.generation &&
        !node.mergeIcons &&
        !node.uiAtlasPrelayout
    );
  }
  /** Web AI results must resend the inputs that produced them, not their own output. */
  function usesResultInputs(node: any): boolean {
    const current = options.getDocument();
    return Boolean(
      !node.referenceInput &&
        regeneratesInPlace(node) &&
        !current?.nodes.some((item: any) => item.id === node.sectionId && item.templateId)
    );
  }
  function resultInputSources(node: any): any[] {
    const current = options.getDocument();
    const image = (id: string) =>
      id !== node.id
        ? current.nodes.find(
            (item: any) => item.id === id && item.type === 'image' && item.assetPath
          )
        : undefined;
    const wired = current.edges
      .filter((edge: any) => edge.to === node.id && edge.kind === 'image-variant')
      .map((edge: any) => image(edge.from));
    // Wires are the editable truth; the recorded ids only cover results whose wires were deleted.
    const ids = wired.some(Boolean)
      ? []
      : node.generation?.sourceImageIds?.length
        ? node.generation.sourceImageIds
        : [node.generation?.sourceImageId];
    return [...new Set([...wired, ...ids.filter(Boolean).map(image)].filter(Boolean))];
  }
  function applyAttempt(attempt: any, persist = true, replace = false): boolean {
    const documentState = options.getDocument();
    if (
      !documentState ||
      attempt.backfill ||
      attempt.status !== 'succeeded' ||
      !attempt.resultAssetPath
    )
      return false;
    if (documentState.deletedGenerationIds?.includes(attempt.id)) return false;
    if (
      attempt.targetNodeId &&
      !documentState.nodes.some((node: any) => node.id === attempt.targetNodeId)
    )
      return false;
    if (documentState.nodes.some((node: any) => node.generation?.attemptId === attempt.id))
      return false;
    if (attempt.kind === 'image') {
      const targetNode = attempt.targetNodeId
        ? documentState.nodes.find(
            (node: any) => node.id === attempt.targetNodeId && node.type === 'image'
          )
        : undefined;
      if (targetNode && targetNode.assetPath && !replace) return false;
      if (persist) options.remember();
      const point = options.nextPlacement('image');
      const resultNodeId = targetNode?.id || newResultNodeId(attempt.id);
      const sourceImageIds = (
        attempt.sourceImageIds?.length
          ? attempt.sourceImageIds
          : attempt.sourceImageId
            ? [attempt.sourceImageId]
            : []
      ).filter((id: string) => id !== resultNodeId);
      const resultNode = targetNode || {
        id: resultNodeId,
        type: 'image',
        x: point.x,
        y: point.y,
        width: 260,
        height: 220,
        title: '生图结果',
        ...(sourceImageIds.length &&
        documentState.nodes.find((node: any) => node.id === sourceImageIds[0])?.sectionId
          ? {
              sectionId: documentState.nodes.find((node: any) => node.id === sourceImageIds[0])
                .sectionId,
            }
          : {}),
      };
      const templateTarget =
        targetNode?.sectionId &&
        documentState.nodes.some(
          (node: CanvasNode) => node.id === targetNode.sectionId && node.templateId
        );
      // Web AI slots regenerate in place: same card, title and wiring; the old image stays in undo/assets.
      const inPlace = Boolean(
        replace && !templateTarget && targetNode?.assetPath && regeneratesInPlace(targetNode)
      );
      if (!templateTarget && !inPlace)
        resultNode.title = resultNode.uiAtlasPrelayout
          ? 'Bbox 预排参考图'
          : resultNode.mergeIcons
            ? '二合图标 · 已保存结果'
            : attempt.operation === 'variant'
              ? '图片变体 · 已保存结果'
              : attempt.operation === 'outpaint'
                ? '扩展画面 · 已保存结果'
                : '生图结果';
      resultNode.assetPath = attempt.resultAssetPath;
      resultNode.imageInfo = attempt.resultImageInfo;
      if (resultNode.referenceInput)
        resultNode.referenceInput = {
          includeSelf: (attempt.sourceImageIds || [attempt.sourceImageId]).includes(resultNodeId),
        };
      delete resultNode.templatePending;
      delete resultNode.generationDraft;
      const sentPrompt = String(attempt.prompt || '');
      const constrained =
        sentPrompt.includes('游戏素材约束：') || userPrompt(sentPrompt) !== sentPrompt;
      resultNode.generation = {
        prompt: userPrompt(sentPrompt),
        ...(attempt.uiAtlasPlan ? { uiAtlasPlan: structuredClone(attempt.uiAtlasPlan) } : {}),
        ...(attempt.cutoutColor ? { cutoutColor: attempt.cutoutColor } : {}),
        referenceImagePaths: attempt.referenceImagePaths || [],
        parameters: {
          ...generationParameters(attempt, resultNode),
          // Recovered from what was sent, so hosts need not echo the toggle.
          ...(constrained || (attempt.operation || 'generate') === 'generate'
            ? { assetConstraints: constrained }
            : {}),
        },
        operation: attempt.operation || 'generate',
        attemptId: attempt.id,
        sourceImageId: sourceImageIds[0],
        sourceImageIds: sourceImageIds.length ? sourceImageIds : undefined,
      };
      resultNode.sourceSnapshot =
        attempt.sourceSnapshot?.nodeId === sourceImageIds[0]
          ? attempt.sourceSnapshot
          : snapshotCanvasSource(
              sourceImageIds.length
                ? documentState.nodes.find((node: any) => node.id === sourceImageIds[0])
                : undefined
            );
      resultNode.sourceSnapshots = sourceImageIds
        .map(
          (id: string) =>
            attempt.sourceSnapshots?.find((snapshot: any) => snapshot.nodeId === id) ||
            (attempt.sourceSnapshot?.nodeId === id ? attempt.sourceSnapshot : undefined) ||
            snapshotCanvasSource(documentState.nodes.find((node: any) => node.id === id))
        )
        .filter(Boolean);
      if (!targetNode) documentState.nodes.push(resultNode);
      else if (!inPlace)
        documentState.edges = documentState.edges.filter(
          (edge: any) =>
            edge.to !== resultNodeId ||
            edge.kind !== 'image-variant' ||
            (resultNode.referenceInput && sourceImageIds.includes(edge.from))
        );
      for (const sourceId of sourceImageIds) {
        if (
          documentState.edges.some(
            (edge: any) =>
              edge.to === resultNodeId && edge.from === sourceId && edge.kind === 'image-variant'
          )
        )
          continue;
        documentState.edges.push({
          id: options.createId(),
          from: sourceId,
          to: resultNodeId,
          kind: 'image-variant',
        });
      }
    } else if (attempt.sourceImageId || attempt.parameters?.mode === 'text_to_video') {
      const source = documentState.nodes.find((node: any) => node.id === attempt.sourceImageId);
      const sourceImageIds = Array.from(
        new Set<string>([attempt.sourceImageId, ...(attempt.sourceImageIds || [])].filter(Boolean))
      );
      const sourceSnapshots = sourceImageIds.map((id, index) => {
        const recorded = attempt.sourceSnapshots?.find((snapshot: any) => snapshot.nodeId === id);
        if (recorded) return recorded;
        if (attempt.sourceSnapshot?.nodeId === id) return attempt.sourceSnapshot;
        const originalPath =
          attempt.sourceImagePaths?.[index] || (index === 0 ? attempt.sourceImagePath : undefined);
        return {
          nodeId: id,
          version: originalPath ? 'image|' + originalPath + '|manual-asset' : 'unknown-input',
        };
      });
      const point = source
        ? { x: source.x + source.width + 48, y: source.y }
        : options.nextPlacement('video-source');
      const resultNode = attempt.targetNodeId
        ? documentState.nodes.find(
            (node: any) =>
              node.id === attempt.targetNodeId &&
              (node.type === 'video' || node.type === 'video-source')
          )
        : undefined;
      const videoId = resultNode?.id || newResultNodeId(attempt.id);
      if (persist) options.remember();
      if (resultNode) {
        if (resultNode.type === 'video') {
          resultNode.width = 300;
          resultNode.height = 250;
        }
        resultNode.type = 'video-source';
        resultNode.title = '视频结果';
        resultNode.assetPath = attempt.resultAssetPath;
        delete resultNode.generationDraft;
        delete resultNode.templatePending;
        delete resultNode.videoInfo;
        resultNode.generation = {
          prompt: attempt.prompt,
          parameters: generationParameters(attempt, resultNode),
          taskId: attempt.taskId,
          attemptId: attempt.id,
          sourceImageId: attempt.sourceImageId,
          sourceImageIds,
          referenceImagePaths: attempt.referenceImagePaths || [],
        };
        resultNode.sourceSnapshot = sourceSnapshots[0];
        resultNode.sourceSnapshots = sourceSnapshots;
      } else {
        documentState.nodes.push({
          id: videoId,
          type: 'video-source',
          x: point.x,
          y: point.y,
          width: 300,
          height: 250,
          title: '视频结果',
          assetPath: attempt.resultAssetPath,
          generation: {
            prompt: attempt.prompt,
            parameters: generationParameters(attempt),
            taskId: attempt.taskId,
            attemptId: attempt.id,
            sourceImageId: attempt.sourceImageId,
            sourceImageIds,
            referenceImagePaths: attempt.referenceImagePaths || [],
          },
          sourceSnapshot: sourceSnapshots[0],
          sourceSnapshots,
        });
      }
      if (resultNode) {
        if (resultNode.referenceInput)
          documentState.edges = documentState.edges.filter(
            (edge: any) =>
              edge.to !== videoId ||
              !['first-frame', 'image-to-video'].includes(edge.kind) ||
              sourceImageIds.includes(edge.from)
          );
        for (const edge of documentState.edges) {
          if (edge.to === videoId && edge.kind === 'first-frame') edge.kind = 'image-to-video';
        }
      }
      for (const sourceId of resultNode ? [] : sourceImageIds) {
        if (
          !documentState.nodes.some(
            (node: any) => node.id === sourceId && node.type === 'image' && node.assetPath
          )
        )
          continue;
        documentState.edges.push({
          id: options.createId(),
          from: sourceId,
          to: videoId,
          kind: 'image-to-video',
        });
      }
    }
    const output = documentState.nodes.find(
      (item: CanvasNode) => item.generation?.attemptId === attempt.id
    );
    if (output && attempt.kind === 'image' && attempt.resultImageInfo) {
      output.imageInfo = attempt.resultImageInfo;
      const warning = imageResultWarning(
        attempt.resultImageInfo,
        attempt.parameters?.targetSize,
        attempt.parameters?.preserveOriginalPixels
      );
      if (warning) {
        if (imageSizeBlockReason(attempt)) {
          if (output.sectionId) output.templatePending = true;
          options.setError(warning);
        } else options.log?.(warning, 'warning');
      }
    }
    void options.loadMedia(attempt.resultAssetPath).then(() => options.render());
    if (persist) options.markDirty();
    if (persist) options.render();
    return true;
  }

  async function runImage(
    node: any,
    input: any,
    operation: 'generate' | 'variant' | 'outpaint' = 'generate',
    settings: {
      model?: string;
      resolution?: string;
      aspectRatio?: string;
      refreshSource?: boolean;
      templateRun?: boolean;
      retryOf?: string;
    } = {}
  ): Promise<string | undefined> {
    const unavailable =
      !node.uiAtlasPrelayout && canvasCapabilityReason(options.store, 'imageGeneration');
    if (unavailable) {
      options.setError(unavailable);
      return;
    }
    let documentState = options.getDocument();
    if (!documentState || inFlight.has(node.id) || importingReferences.has(referenceKey(node)))
      return;
    if (
      !settings.templateRun &&
      !node.uiAtlasPrelayout &&
      !displayedImageModels.has(referenceKey(node))
    ) {
      options.setError('生图模型信息尚未就绪，请等待加载或重新打开参数。');
      return;
    }
    if (node.type === 'image' && !imageAllowsOutpaint(node) && operation === 'outpaint') {
      options.setError('二合图标卡用于阶段图集生成，不支持扩展画面；请使用普通图片卡。');
      return;
    }
    let selectedOperation = node.mergeIcons
      ? 'generate'
      : node.generationDraft?.operation || operation;
    const refreshUpstream = Boolean(
      node.uiAtlasPrelayout || (settings.templateRun && settings.refreshSource)
    );
    const explicitInputs = Boolean(node.referenceInput) || usesResultInputs(node);
    const sourceImageId = explicitInputs
      ? referenceSources(node)[0]?.id
      : node.assetPath && !refreshUpstream
        ? node.id
        : node.generationDraft?.sourceImageId ||
          node.generation?.sourceImageId ||
          (selectedOperation !== 'generate' ? node.id : undefined);
    const source = sourceImageId
      ? documentState.nodes.find((item: any) => item.id === sourceImageId && item.type === 'image')
      : node;
    const decision = settings.templateRun
      ? { kind: 'reuse' as const, nodeId: node.id }
      : options.resolveTarget?.(source?.id || node.id, 'image', node.id);
    if (decision?.kind === 'blocked') {
      options.setError(decision.message);
      return;
    }
    const targetId =
      node.mergeIcons || node.uiAtlasPrelayout
        ? node.id
        : decision?.kind === 'reuse'
          ? decision.nodeId
          : !node.assetPath || regeneratesInPlace(node)
            ? node.id
            : undefined;
    let sourceNodes = (
      explicitInputs
        ? referenceSources(node)
        : refreshUpstream
          ? canvasReferences(documentState, node.id).length
            ? canvasReferences(documentState, node.id).filter(
                (source) => source.type === 'image' && source.assetPath
              )
            : selectedOperation !== 'generate' && source?.assetPath
              ? imageEditSources(documentState, source, targetId)
              : []
          : referenceSources(node, Boolean(settings.templateRun))
    ).filter((source) => includesImageSource(node, source));
    if (!sourceNodes.length && (explicitInputs || removedImageSources.has(referenceKey(node)))) {
      selectedOperation = 'generate';
    }
    if (selectedOperation !== 'generate' && !sourceNodes.length) {
      options.setError('变体或扩展画面需要一张已保存的来源图片。');
      return;
    }
    if (node.mergeIcons && !sourceNodes.length && !referencePaths(node).length) {
      options.setError('二合图标需要一张风格参考图，请先引用或导入图片。');
      return;
    }
    let prompt = node.mergeIcons
      ? mergeIconPrompt(node.mergeIcons)
      : promptFor(node, input, selectedOperation);
    const displayedModel = displayedImageModels.get(referenceKey(node));
    const requestKey = documentState.id + ':' + targetId;
    const inputKey = (doc: CanvasDocument) =>
      [node.id, targetId, ...sourceNodes.map((source) => source.id)]
        .map((id) => {
          const item = doc.nodes.find((candidate) => candidate.id === id);
          if (!item) return null;
          // The preview decoder can populate a thumbnail while the material is loading.
          const imageInfo = item.imageInfo
            ? { ...item.imageInfo, thumbhash: undefined }
            : undefined;
          return canvasComposerKey(doc, { ...item, imageInfo }, [savedPrompt(item)]);
        })
        .join('|');
    let expectedInputs = inputKey(documentState);
    function checkInputs() {
      const current = options.getDocument();
      if (current?.id !== documentState.id) throw new Error('画布已切换，未提交生成。');
      if (inputKey(current) !== expectedInputs)
        throw new Error('图片卡或参考素材已变化，请核对后再发送；本次未提交。');
      if (current === documentState) return;
      documentState = current;
      sourceNodes = sourceNodes.map((source) =>
        current.nodes.find((item: CanvasNode) => item.id === source.id)
      );
      const live = current.nodes.find((item: CanvasNode) => item.id === node.id);
      if (live) node = live;
    }
    let requestStarted: number | undefined;
    inFlight.add(node.id);
    if (targetId) inFlight.add(targetId);
    options.render();
    try {
      const versionsChanged = await refreshCanvasMedia(
        documentState,
        options.store,
        sourceNodes,
        true,
        () => {
          checkInputs();
          return documentState;
        }
      );
      if (versionsChanged) {
        expectedInputs = inputKey(documentState);
        options.markDirty();
      }
      checkInputs();
      let available: CanvasImageModels | undefined;
      if (!node.uiAtlasPrelayout) {
        if (!options.store.imageModels) throw new Error('宿主未提供生图模型信息，不能提交。');
        const tool = canvasImageTool(
          documentState,
          targetId,
          sourceNodes.map((source) => source.id),
          new Set([...sourceNodes.map((source) => source.assetPath), ...referencePaths(node)]).size
        );
        available = await options.store.imageModels(tool);
        // Submission always reads fresh; refreshing the cache lets a reopened composer show the change.
        imageModelsByTool.set(tool, available);
        imageModelRequests.set(tool, Promise.resolve(available));
        checkInputs();
        if (
          displayedModel &&
          JSON.stringify(displayedModel.provider) !== JSON.stringify(available.provider)
        )
          throw new Error('生图来源或模型配置已变化，请重新打开图片参数后确认；本次未提交。');
        if (available.provider.source === 'local')
          throw new Error('当前 AI 客户端仅支持通过 CLI 生图并导入，画布不会改用 Maker MCP。');
        if (available.provider.source === 'custom') {
          if (!available.provider.model) throw new Error('请先在设置中选择已保存的生图 API。');
          settings.model = undefined;
        } else {
          const model =
            !settings.model || settings.model === 'auto' ? available.defaultModel : settings.model;
          const choice = available.models.find((item) => item.id === model);
          if (model && !choice)
            throw new Error('此图片操作不支持已保存的模型 ' + model + '，请重新选择。');
          const count = new Set([
            ...sourceNodes.map((source) => source.assetPath),
            ...referencePaths(node),
          ]).size;
          if (count > (choice?.maxReferenceImages ?? 14))
            throw new Error(
              '当前模型最多支持 ' + choice!.maxReferenceImages + ' 张输入图片（含来源图）。'
            );
          settings.model = model;
        }
      }
      const original = canvasOriginalImage(documentState, node);
      const paths = [
        ...new Set([
          ...sourceNodes.map((item) => item.assetPath!),
          ...referencePaths(node),
          ...(original?.assetPath ? [original.assetPath] : []),
        ]),
      ];
      const sizes = new Map<string, { width: number; height: number }>();
      for (const path of paths) {
        const info = options.store.imageInfo
          ? await options.store.imageInfo(path)
          : documentState.nodes.find((item: CanvasNode) => item.assetPath === path)?.imageInfo;
        if (info) {
          sizes.set(path, info);
          const warning = imageRatioInfo(info).warning;
          if (warning) {
            options.log?.(warning, 'warning');
            options.setError(warning, 'warning');
          }
        }
      }
      const originalInfo = original?.assetPath
        ? sizes.get(original.assetPath)
        : paths.length === 1
          ? sizes.get(paths[0])
          : undefined;
      let outputSize = resolveImageSize(
        settings.aspectRatio || '1:1',
        settings.resolution,
        originalInfo,
        preservesUiDesignPixels(documentState, node)
      );
      checkInputs();
      let cutoutColor: UiCutoutColor | undefined =
        node.generation?.cutoutColor === 'transparent' ? 'transparent' : undefined;
      const correction = (node.generationDraft?.prompt || node.generation?.prompt || '')
        .split(String.fromCharCode(10))
        .find((line: string) => line.startsWith('输出排版校正：'));
      const extraction = selectedUiExtraction(documentState, node);
      if (extraction) {
        node.uiBaselinePrompt ??= prompt;
        prompt = extraction.prompt + (correction ? String.fromCharCode(10) + correction : '');
      } else if (node.uiExtraction && node.uiBaselinePrompt) prompt = node.uiBaselinePrompt;
      const atlasPlan = selectedUiAtlasPlan(documentState, node);
      if (atlasPlan?.nativeLayout) {
        const { width, height } = atlasPlan.nativeLayout;
        settings.aspectRatio = imageRatioInfo({ width, height }).common;
        settings.resolution = Math.max(width, height) <= 1024 ? '1K' : '2K';
        outputSize = {
          aspectRatio: settings.aspectRatio!,
          width,
          height,
          targetSize: width + 'x' + height,
        };
      }
      const usesPrelayout =
        !node.uiAtlasPrelayout && sourceNodes.some((source) => source.uiAtlasPrelayout);
      // The fixed 015 background card keeps its own prompt; only batch cards are rewritten.
      if (atlasPlan && !node.uiBackground && (node.uiAtlasGroup || atlasPlan.nativeLayout)) {
        node.uiBaselinePrompt ??= prompt;
        prompt = atlasPlan.nativeLayout
          ? uiNativeAtlasPrompt() + (correction ? String.fromCharCode(10) + correction : '')
          : uiBatchAtlasPrompt(node.uiAtlasGroup!, usesPrelayout);
      } else if (node.uiAtlasGroup && node.uiBaselinePrompt) prompt = node.uiBaselinePrompt;
      if (atlasPlan)
        prompt =
          prompt.split('UI 槽位绑定：')[0].trim() +
          '\n' +
          uiAtlasOrderPrompt(atlasPlan, outputSize.width / outputSize.height, usesPrelayout);
      if (retryingImages.has(node.id) && atlasPlan?.nativeLayout && node.uiAtlasGroup) {
        const original = latestNodeAttempt(node.id);
        const baseline = node.generationDraft?.prompt || node.generation?.prompt;
        const bound = [
          baseline,
          uiAtlasOrderPrompt(atlasPlan, outputSize.width / outputSize.height, usesPrelayout),
        ].join(String.fromCharCode(10));
        if (original?.status === 'unknown' && samePrompt(bound, original.prompt)) prompt = bound;
      }
      if (targetId && isUiCutoutSource(documentState, targetId)) {
        cutoutColor = 'transparent';
        prompt = uiCutoutPrompt(prompt, cutoutColor);
        const inputField = node.assetPath ? 'generation' : 'generationDraft';
        node[inputField] = {
          ...node[inputField],
          operation: selectedOperation,
          prompt,
          parameters: {
            ...node.generation?.parameters,
            ...node.generationDraft?.parameters,
            model: settings.model,
            resolution: settings.resolution,
            aspectRatio: settings.aspectRatio,
          },
        };
        setDraftPrompt(node, prompt);
        input.value = prompt;
        options.markDirty();
      } else if (
        targetId &&
        documentState.edges.some(
          (edge: CanvasEdge) => edge.from === targetId && edge.kind === 'image-assets'
        )
      ) {
        cutoutColor = node.generation?.cutoutColor;
      }
      // Web in-place regeneration: save what is sent, so a reload can still match and apply the
      // result (recovery compares the card's saved prompt and parameters with the attempt).
      // Like a stored result, keep only the user text and record the constraint switch.
      if (
        targetId === node.id &&
        regeneratesInPlace(node) &&
        !isUiCutoutSource(documentState, targetId) &&
        !documentState.nodes.some((item: any) => item.id === node.sectionId && item.templateId)
      ) {
        const constrained = prompt.includes('游戏素材约束：') || userPrompt(prompt) !== prompt;
        node.generation = {
          ...node.generation,
          prompt: userPrompt(prompt),
          parameters: {
            ...node.generation?.parameters,
            model: available?.provider.source === 'maker' ? settings.model : undefined,
            resolution: settings.resolution,
            aspectRatio: settings.aspectRatio,
            ...(constrained || selectedOperation === 'generate'
              ? { assetConstraints: constrained }
              : {}),
          },
        };
        options.markDirty();
      }
      expectedInputs = inputKey(documentState);
      if (!(await options.flush())) {
        options.setError('画布尚未保存，保存成功后再生成。');
        return;
      }
      checkInputs();
      // Art-text prelayout crops the original design locally; Node reads PNG only.
      const designPng =
        node.uiAtlasPrelayout && sourceNodes.length === 1 && sourceNodes[0].assetPath
          ? await designPngData(options.store, sourceNodes[0].assetPath)
          : undefined;
      const referenceSnapshotPaths = options.prepareReferencePaths
        ? await options.prepareReferencePaths(sourceNodes, [...referencePaths(node)])
        : undefined;
      checkInputs();
      options.log?.(node.title + '：开始生成图片', 'info', documentState.id);
      requestStarted = Date.now();
      if (targetId) unconfirmedImages.set(requestKey, requestStarted);
      const imageKey = videoKey(documentState.id, node.id);
      const controller = new AbortController();
      imageWaits.set(imageKey, () => {
        stoppedImages.add(imageKey);
        controller.abort();
      });
      options.render();
      const attempt = await withCanvasTimeout(
        (signal) =>
          options.store.generateImage(
            documentState.id,
            {
              prompt,
              cutoutColor,
              operation: selectedOperation,
              targetNodeId: targetId,
              provider: available?.provider,
              model: available?.provider.source === 'maker' ? settings.model : undefined,
              resolution: settings.resolution,
              aspectRatio: settings.aspectRatio,
              targetSize: outputSize.targetSize,
              referenceImagePaths: [...referencePaths(node)],
              ...(referenceSnapshotPaths ? { referenceSnapshotPaths } : {}),
              ...(designPng ? { designPng } : {}),
              ...(!sourceNodes.length
                ? {}
                : {
                    sourceImageId: sourceNodes[0].id,
                    sourceImagePath: sourceNodes[0].assetPath,
                    sourceImageIds: sourceNodes.map((source) => source.id),
                    sourceImagePaths: sourceNodes.map((source) => source.assetPath),
                  }),
            },
            signal
          ),
        5 * 60_000,
        controller.signal
      );
      if (stoppedImages.has(imageKey)) return;
      if (unconfirmedImages.get(requestKey) === requestStarted)
        unconfirmedImages.delete(requestKey);
      attempts.set(attempt.id, attempt);
      if (options.getDocument()?.id !== documentState.id) return;
      if (attempt.status !== 'failed' || attempt.taskId) inputBaselines.delete(referenceKey(node));
      if (attempt.backfill) {
        const message =
          attempt.backfill === 'skipped'
            ? '图片已生成，但未写入卡片。'
            : '图片已生成，但暂未确认卡片更新。';
        options.log?.(node.title + '：' + message + ' ' + attempt.id, 'warning', documentState.id);
        if (nodeState(node.id)?.refreshResult)
          options.setError(message + '可在卡片上刷新结果。', 'warning');
        return;
      }
      if (attempt.status === 'succeeded') {
        options.log?.(node.title + '：图片生成完成 · ' + attempt.id, 'info', documentState.id);
        const applied = applyAttempt(attempt, true, Boolean(node.assetPath));
        if (applied && settings.retryOf && attempt.targetNodeId === node.id) {
          // Save the replacement and its explicit retry decision together.
          documentState.supersededImageAttemptIds = [
            ...new Set([...(documentState.supersededImageAttemptIds || []), settings.retryOf]),
          ];
        }
        for (const warning of attempt.warnings || []) options.log?.(warning, 'warning');
        const mismatch = imageSizeBlockReason(attempt);
        if (mismatch) {
          const result = documentState.nodes.find(
            (item: CanvasNode) => item.generation?.attemptId === attempt.id
          );
          if (result?.sectionId) result.templatePending = true;
          options.setError(mismatch);
          options.markDirty();
          await options.flush();
          return;
        }
        if (await options.flush()) {
          imageFailures.delete(node.id);
          retryableImages.delete(node.id);
          const current = options.getDocument();
          const result =
            current?.id === documentState.id
              ? current.nodes.find((item: CanvasNode) => item.generation?.attemptId === attempt.id)
              : undefined;
          inFlight.delete(node.id);
          if (targetId) inFlight.delete(targetId);
          if (result?.assetPath)
            options.log?.(
              node.title + '：图片已回填并保存 · ' + result.assetPath,
              'info',
              documentState.id
            );
          if (result) {
            await options.onGenerated?.(result.id, 'image');
            return attempt.id;
          }
        }
      } else {
        if (
          attempt.kind === 'image' &&
          attempt.status === 'failed' &&
          attempt.failureStage !== 'download' &&
          !attempt.rejectedInput &&
          attempt.remoteStatus !== 'succeeded' &&
          attempt.executionState !== 'unknown' &&
          (attempt.executionState === 'not_executed' || attempt.remoteStatus === 'failed')
        )
          retryableImages.add(node.id);
        imageFailures.set(node.id, attempt.error || '图片生成未完成，请检查任务状态。');
        options.setError(
          attempt.error || '图片生成未完成，请检查任务状态。',
          attempt.status === 'unknown' ? 'warning' : 'error'
        );
        options.render();
      }
    } catch (error) {
      const imageKey = documentState && videoKey(documentState.id, node.id);
      if (imageKey && stoppedImages.has(imageKey)) {
        imageFailures.set(node.id, '已停止本地等待；原图片任务可能仍在运行，请查询原结果。');
        options.setError('已停止本地等待；原图片任务可能仍在运行，请查询原结果。', 'warning');
      } else {
        imageFailures.set(node.id, error instanceof Error ? error.message : String(error));
        const rejection = error as { code?: string; executionState?: string } | undefined;
        if (
          rejection?.code === 'CANVAS_IMAGE_NOT_SUBMITTED' &&
          rejection.executionState === 'not_executed' &&
          requestStarted !== undefined &&
          unconfirmedImages.get(requestKey) === requestStarted
        )
          unconfirmedImages.delete(requestKey);
        options.setError(error instanceof Error ? error.message : String(error));
      }
    } finally {
      if (documentState) {
        const imageKey = videoKey(documentState.id, node.id);
        imageWaits.delete(imageKey);
        stoppedImages.delete(imageKey);
      }
      inFlight.delete(node.id);
      if (targetId) inFlight.delete(targetId);
      options.render();
    }
  }

  async function runVideo(
    node: any,
    input: any,
    settings: {
      model?: string;
      resolution?: string;
      duration?: number;
      ratio?: string;
      userConfirmed?: boolean;
      nonInteractive?: boolean;
      templateRun?: boolean;
      mode?: string;
    } = {}
  ): Promise<boolean> {
    const unavailable = canvasCapabilityReason(options.store, 'videoGeneration');
    if (unavailable) {
      options.setError(unavailable);
      return false;
    }
    const documentState = options.getDocument();
    const inputKey = documentState && referenceKey(node);
    if (!documentState || inFlight.has(node.id)) return false;
    // The Web host runs its own cost confirmation before submitting, so only other hosts ask here.
    const estimatedCredits = (settings.duration || 4) * (settings.model === '2.5' ? 300 : 200);
    if (estimatedCredits > 1000 && settings.userConfirmed !== true && !options.web) {
      if (settings.nonInteractive) {
        options.setError(
          '本次视频预计消耗 ' + estimatedCredits + ' 积分；请取得用户授权后通过 --allow-paid 执行。'
        );
        return false;
      }
      if (
        !window.confirm(
          '本次视频预计消耗 ' +
            estimatedCredits +
            ' 积分，实际以平台扣费为准。确认按当前参数开始生成？'
        )
      )
        return false;
      settings.userConfirmed = true;
    }
    const prompt = videoPrompts.prepare(input.value);
    if (!prompt.trim()) {
      options.setError('请填写视频动作描述；不会自动添加隐藏提示词。');
      return false;
    }
    input.value = prompt;
    setDraftPrompt(node, prompt);
    const sources = referenceSources(node);
    const source = sources[0];
    const importedReferences = [...referencePaths(node)];
    const mode = settings.mode || currentVideoMode(node);
    try {
      validateFramePairVideo(
        documentState,
        node.id,
        mode,
        sources.map((source) => source.id),
        importedReferences
      );
    } catch (error) {
      options.setError((error as Error).message);
      return false;
    }
    const textOnly = mode === 'text_to_video';
    if (textOnly && (sources.length || importedReferences.length || !options.web)) {
      options.setError('文生视频不能附带图片；请移除引用或改用首帧等输入方式。');
      return false;
    }
    if (!textOnly && !['first_frame', 'first_last_frame', 'multi_modal_reference'].includes(mode)) {
      options.setError('这张视频有多张来源图，但没有保存输入方式；请先选择首尾帧或多图参考。');
      return false;
    }
    const imageCount = sources.length + importedReferences.length;
    const maxImages = settings.model === '2.5' ? 30 : 9;
    if (mode === 'multi_modal_reference' && imageCount > maxImages) {
      options.setError('当前视频模型最多支持 ' + maxImages + ' 张参考图，请移除多余引用。');
      return false;
    }
    if (
      (mode === 'first_frame' && imageCount !== 1) ||
      (mode === 'first_last_frame' && imageCount !== 2)
    ) {
      options.setError(
        mode === 'first_last_frame'
          ? '首尾帧模式需要两张图片，按首帧、尾帧顺序排列。'
          : '首帧模式只能使用一张图片，请切换为首尾帧或多图参考模式。'
      );
      return false;
    }
    if (!textOnly && (!sources.length || sources.some((item) => !item.assetPath))) {
      options.setError('请先把一张已保存的图片连接到视频卡。');
      inFlight.delete(node.id);
      options.render();
      return false;
    }
    const requesterId = node.id;
    const decision = settings.templateRun
      ? { kind: 'reuse' as const, nodeId: node.id }
      : source
        ? options.resolveTarget?.(source.id, 'video', node.draftSourceId ? undefined : node.id)
        : undefined;
    if (decision?.kind === 'blocked') {
      options.setError(decision.message);
      return false;
    }
    if (decision?.kind === 'reuse') {
      const target = documentState.nodes.find((item: any) => item.id === decision.nodeId);
      if (!target || inFlight.has(target.id)) return false;
      if (
        target.id !== node.id &&
        (JSON.stringify(videoInputSources(documentState, target).map((item) => item.id)) !==
          JSON.stringify(sources.map((item) => item.id)) ||
          currentVideoMode(target) !== mode ||
          JSON.stringify(referencePaths(target)) !== JSON.stringify(importedReferences))
      ) {
        options.setError(
          '待处理视频卡的引用或输入方式与当前面板不同，请选择该视频卡「调整参数」后生成；不会新增卡片或覆盖原结果。'
        );
        return false;
      }
      node = target;
      setDraftPrompt(node, prompt);
    } else if (node.draftSourceId || decision?.kind === 'create') {
      const constrained = node.videoInputMode === 'first_last_frame';
      options.remember();
      node = {
        id: options.createId(),
        type: 'video',
        x: source.x + source.width + 48,
        y: source.y,
        width: 360,
        height: 240,
        title: '视频生成',
        ...(constrained ? { videoInputMode: 'first_last_frame' } : {}),
        ...(node.videoFrameBackground ? { videoFrameBackground: node.videoFrameBackground } : {}),
        ...(source.sectionId ? { sectionId: source.sectionId } : {}),
      };
      setDraftPrompt(node, prompt);
      documentState.nodes.push(node);
      for (const inputSource of sources)
        documentState.edges.push({
          id: options.createId(),
          from: inputSource.id,
          to: node.id,
          kind: constrained
            ? inputSource.id === sources[0].id
              ? 'frame-first'
              : 'frame-last'
            : 'first-frame',
        });
      options.markDirty();
    }
    options.onVideoCreated?.(node.id);
    inFlight.add(requesterId);
    inFlight.add(node.id);
    stoppedVideos.delete(videoKey(documentState.id, node.id));
    options.render();
    try {
      if (await refreshCanvasMedia(documentState, options.store, sources, true))
        options.markDirty();
      if (!(await options.flush())) {
        options.setError('画布尚未保存，保存成功后再生成。');
        return false;
      }
      if (options.getDocument()?.id !== documentState.id) {
        options.setError('画布已切换，未提交生成。');
        return false;
      }
      if (stoppedVideos.has(videoKey(documentState.id, node.id))) return false;
      options.log?.(node.title + '：开始生成视频', 'info', documentState.id);
      const submittedAt = new Date(Date.now()).toISOString();
      const controller = new AbortController();
      const attempt = await waitVideoRequest(
        options.store.createVideo(
          documentState.id,
          {
            prompt,
            ...(textOnly
              ? {}
              : {
                  sourceImagePath: source.assetPath,
                  sourceImageId: source.id,
                  sourceImageIds: sources.map((item) => item.id),
                  sourceImagePaths: sources.map((item) => item.assetPath),
                  referenceImagePaths: importedReferences,
                }),
            mode,
            targetNodeId: node.id,
            duration: settings.duration || 4,
            model: settings.model || '2.0',
            resolution: settings.resolution || '720p',
            ratio: settings.ratio || (textOnly ? '16:9' : 'adaptive'),
            userConfirmed: settings.userConfirmed === true,
          },
          controller.signal
        ),
        documentState.id,
        node.id,
        submittedAt,
        undefined,
        controller
      );
      if (!attempt) return false;
      attempts.set(attempt.id, attempt);
      if (options.getDocument()?.id !== documentState.id) return false;
      if ((attempt.status !== 'failed' || attempt.taskId) && inputKey)
        inputBaselines.delete(inputKey);
      if (attempt.status === 'succeeded') {
        options.log?.(node.title + '：视频生成完成 · ' + attempt.id, 'info', documentState.id);
        if (await recoverVideo(attempt)) {
          const result = documentState.nodes.find(
            (item: CanvasNode) => item.generation?.attemptId === attempt.id
          );
          if (result?.assetPath)
            options.log?.(
              node.title + '：视频已回填并保存 · ' + result.assetPath,
              'info',
              documentState.id
            );
          inFlight.delete(requesterId);
          inFlight.delete(node.id);
          await options.onGenerated?.(node.id, 'video');
          return true;
        }
        options.setError('视频已保存本地；当前卡片或引用已变化，未覆盖或推进后续流程。', 'info');
      } else {
        options.setError(
          attempt.error ||
            (['pending', 'running'].includes(attempt.status)
              ? '视频正在生成，可查询原任务。'
              : '视频未完成，请检查任务状态。'),
          attempt.status === 'failed' ? 'error' : attempt.status === 'unknown' ? 'warning' : 'info'
        );
        options.render();
      }
    } catch (error) {
      options.setError(error instanceof Error ? error.message : String(error));
    } finally {
      inFlight.delete(requesterId);
      inFlight.delete(node.id);
      options.render();
    }
    return false;
  }

  async function runTemplateImage(nodeId: string, retryOf?: string): Promise<boolean> {
    imageFailures.delete(nodeId);
    retryableImages.delete(nodeId);
    const current = options.getDocument();
    const node = current?.nodes.find((item: any) => item.id === nodeId);
    if (!node || node.type !== 'image') return false;
    const list = await options.store.listGeneration(current.id);
    if (options.getDocument() !== current) return false;
    for (const attempt of list) recordAttempt(attempt);
    if (
      unconfirmedImages.has(current.id + ':' + nodeId) ||
      list.some(
        (attempt: any) =>
          attempt.targetNodeId === nodeId &&
          !abandonedAttempts.has(attempt.id) &&
          !isSupersededUnknown(attempt) &&
          !(attempt.id === retryOf && attempt.status === 'unknown' && !attempt.taskId) &&
          ['pending', 'running', 'unknown', 'canceled'].includes(attempt.status) &&
          !explicitPreExecutionRejection(attempt)
      )
    ) {
      options.setError('图片存在未确认任务，请先核查原任务，不会重复生成。');
      return false;
    }
    const previous = node.generation?.attemptId;
    const latest = latestNodeAttempt(nodeId);
    if (
      latest?.status === 'succeeded' &&
      samePrompt(latest.prompt, node.generationDraft?.prompt || node.generation?.prompt)
    ) {
      if (recoverImage(latest, list)) {
        const saved = await options.flush();
        return saved && !imageSizeBlockReason(latest);
      }
      if (latest.id !== previous) {
        options.setError('原图片已生成，但卡片或输入已变化，未覆盖当前内容，也未重复生成。');
        return false;
      }
    }
    const recorded = list.find(
      (attempt: any) => attempt.id === previous && attempt.targetNodeId === nodeId
    );
    if (!references.has(referenceKey(node)))
      references.set(referenceKey(node), [
        ...(node.generation?.referenceImagePaths ||
          (node.referenceInput ? [] : recorded?.referenceImagePaths || [])),
      ]);
    const prompt = node.mergeIcons
      ? mergeIconPrompt(node.mergeIcons)
      : node.generation?.prompt || node.generationDraft?.prompt;
    if (!prompt?.trim()) {
      options.setError('此图片没有已保存的提示词，请先编辑提示词。');
      return false;
    }
    const generated = await runImage(
      node,
      { value: prompt },
      node.generation?.operation || 'variant',
      {
        ...generationParameters(recorded || {}, node),
        ...node.generation?.parameters,
        ...node.generationDraft?.parameters,
        refreshSource: true,
        templateRun: true,
        retryOf,
      }
    );
    return Boolean(
      generated &&
        generated !== previous &&
        !imageSizeBlockReason(attempts.get(generated)) &&
        (await options.flush())
    );
  }

  function changedUnknownRetryReason(nodeId: string, list: any[]): string | undefined {
    const current = options.getDocument();
    const node = current?.nodes.find((item: any) => item.id === nodeId);
    if (!current || !node || node.type !== 'image') return '此操作只适用于图片卡。';
    const latest = latestNodeAttempt(nodeId);
    if (latest?.kind !== 'image' || latest.status !== 'unknown')
      return '此图片没有待处理的 unknown 任务，不会重新生成。';
    if (latest.taskId) return '原图片任务已有编号；请先查询原任务，不能用新请求覆盖。';
    const prompt = node.generationDraft?.prompt || node.generation?.prompt;
    if (!prompt || !samePrompt(prompt, latest.prompt)) {
      const plan = node.uiAtlasGroup && selectedUiAtlasPlan(current, node);
      if (
        !plan?.nativeLayout ||
        !prompt ||
        !samePrompt(
          [
            prompt,
            uiAtlasOrderPrompt(plan, plan.nativeLayout.width / plan.nativeLayout.height, true),
          ].join(String.fromCharCode(10)),
          latest.prompt
        )
      )
        return '图片提示词已变化；请先核对当前任务与新提示词，不自动重试。';
    }
    const upstream = canvasReferences(current, nodeId).filter(
      (source) => source.type === 'image' && source.assetPath
    );
    const sources =
      node.referenceInput || usesResultInputs(node)
        ? referenceSources(node)
        : upstream.length
          ? upstream
          : referenceSources(node, true);
    const ids = latest.sourceImageIds || (latest.sourceImageId ? [latest.sourceImageId] : []);
    const paths =
      latest.sourceImagePaths || (latest.sourceImagePath ? [latest.sourceImagePath] : []);
    const snapshots =
      latest.sourceSnapshots || (latest.sourceSnapshot ? [latest.sourceSnapshot] : []);
    const inputChanged =
      ids.length > 0 &&
      paths.length === ids.length &&
      sources.length > 0 &&
      (sources.length !== ids.length ||
        sources.some(
          (source: any, index: number) =>
            source.id !== ids[index] || source.assetPath !== paths[index]
        ) ||
        snapshots.some(
          (snapshot: any) =>
            !isCanvasSourceCurrent(
              snapshot,
              sources.find((source: any) => source.id === snapshot.nodeId)
            )
        ));
    if (!inputChanged)
      return '原图片任务的输入没有变化或缺少可核实记录；请先更换或更新参考图片，再执行单次重试。';
    if (
      inFlight.has(nodeId) ||
      list.some(
        (attempt: any) =>
          attempt.targetNodeId === nodeId && ['pending', 'running'].includes(attempt.status)
      )
    )
      return '原图片任务仍在执行，未提交新请求。';
  }

  /** One explicit retry after an unknown result, allowed only after its source image changed. */
  async function retryChangedImageOnce(nodeId: string): Promise<boolean> {
    if (inFlight.has(nodeId) || retryingImages.has(nodeId)) {
      options.setError('此图片正在执行，未提交新请求。');
      return false;
    }
    retryingImages.add(nodeId);
    try {
      const current = options.getDocument();
      if (!current) return false;
      const list = await options.store.listGeneration(current.id);
      if (options.getDocument() !== current) {
        options.setError('画布已切换，请重新 inspect。');
        return false;
      }
      for (const attempt of list) recordAttempt(attempt);
      const reason = changedUnknownRetryReason(nodeId, list);
      if (reason) {
        options.setError(reason);
        return false;
      }
      const original = latestNodeAttempt(nodeId);
      imageFailures.delete(nodeId);
      retryableImages.delete(nodeId);
      return await runTemplateImage(nodeId, original.id);
    } finally {
      retryingImages.delete(nodeId);
    }
  }

  async function runTemplateVideo(
    nodeId: string,
    duration: number,
    userConfirmed = false,
    useSavedInput = false
  ): Promise<boolean> {
    const current = options.getDocument();
    if (current) stoppedVideos.delete(videoKey(current.id, nodeId));
    const node = current?.nodes.find((item: any) => item.id === nodeId);
    const sources = current && node ? referenceSources(node) : [];
    if (!node || !sources.length || sources.some((item) => !item.assetPath))
      throw new Error('视频缺少有效的来源图片，请检查引用连线。');
    const snapshots = sources.map((item) => snapshotCanvasSource(item)!);
    const mode = currentVideoMode(node);
    const referenceImages = [...referencePaths(node)];
    const matchesInputs = (item: any) =>
      videoAttemptMatchesSources(item, sources) &&
      (mode === 'select_mode' ||
        (item.parameters?.mode ||
          ((item.sourceImagePaths?.length || 1) + (item.referenceImagePaths?.length || 0) === 1
            ? 'first_frame'
            : 'multi_modal_reference')) === mode) &&
      JSON.stringify(item.referenceImagePaths || []) === JSON.stringify(referenceImages);
    const list = await options.store.listGeneration(current.id);
    if (stoppedVideos.has(videoKey(current.id, nodeId))) return false;
    if (
      options.getDocument() !== current ||
      snapshots.some(
        (snapshot) =>
          !isCanvasSourceCurrent(
            snapshot,
            current.nodes.find((item: any) => item.id === snapshot.nodeId)
          )
      ) ||
      JSON.stringify(referenceSources(node).map((item) => item.id)) !==
        JSON.stringify(sources.map((item) => item.id))
    )
      return false;
    for (const item of list) attempts.set(item.id, item);
    if (
      list.some(
        (item: any) =>
          item.targetNodeId === nodeId &&
          (['pending', 'running', 'unknown', 'canceled'].includes(item.status) ||
            (item.status === 'failed' && item.taskId)) &&
          !matchesInputs(item)
      )
    ) {
      options.setError('旧来源仍有未确认的视频任务，请先查询原任务，不会重复生成。');
      return false;
    }
    const relevant = list.filter(
      (attempt: any) =>
        attempt.kind === 'video' && attempt.targetNodeId === nodeId && matchesInputs(attempt)
    );
    let attempt = relevant
      .sort((left: any, right: any) => left.createdAt.localeCompare(right.createdAt))
      .pop();
    const recorded = list.find(
      (item: any) => item.id === node.generation?.attemptId && item.targetNodeId === nodeId
    );
    if (
      !attempt ||
      (attempt.status === 'failed' && !attempt.taskId) ||
      (attempt.status === 'succeeded' && attempt.id === node.generation?.attemptId)
    ) {
      const prompt = templateVideoPrompt(
        !useSavedInput && attempt?.status === 'failed'
          ? attempt.prompt || node.generation?.prompt
          : node.generationDraft?.prompt || node.generation?.prompt
      );
      if (
        await runVideo(
          node,
          { value: prompt },
          {
            duration,
            model: '2.0',
            resolution: '720p',
            ratio: 'adaptive',
            ...generationParameters(recorded || {}, node),
            ...node.generation?.parameters,
            ...node.generationDraft?.parameters,
            ...(!useSavedInput && attempt?.status === 'failed'
              ? generationParameters(attempt)
              : {}),
            templateRun: true,
            userConfirmed,
            nonInteractive: useSavedInput,
          }
        )
      )
        return true;
      if (stoppedVideos.has(videoKey(current.id, nodeId))) return false;
      attempt = Array.from(attempts.values())
        .filter(
          (item: any) =>
            item.canvasId === current.id && item.targetNodeId === nodeId && matchesInputs(item)
        )
        .pop();
      if (!attempt) return false;
    }
    if (
      userConfirmed &&
      attempt &&
      ['unknown', 'failed', 'canceled'].includes(attempt.status) &&
      !unsentLocalVideoFailure(attempt)
    ) {
      options.setError(
        '视频结果未确认或已失败，已暂停队列；请在视频历史核实原任务，不自动查询或重新生成。',
        'warning'
      );
      return false;
    }
    if (attempt?.status === 'failed' && attempt.taskId) {
      const next = await waitVideoRequest(
        options.store.generationAction(current.id, attempt.id, 'query'),
        current.id,
        nodeId,
        attempt.createdAt,
        attempt.id
      );
      if (!next) return false;
      attempt = next;
      attempts.set(attempt.id, attempt);
    }
    while (
      attempt &&
      ['pending', 'running', 'canceled', 'unknown'].includes(attempt.status) &&
      attempt.taskId
    ) {
      if (videoTaskTiming(attempt).queryExpired) break;
      options.setError('视频正在生成，完成后自动处理序列帧；请保持页面打开。');
      let delay: ReturnType<typeof setTimeout> | undefined;
      try {
        await waitVideoRequest(
          new Promise((resolve) => {
            delay = setTimeout(() => resolve(true), 120000);
          }),
          current.id,
          nodeId,
          attempt.createdAt,
          attempt.id
        );
      } finally {
        clearTimeout(delay);
      }
      if (stoppedVideos.has(videoKey(current.id, nodeId))) return false;
      if (options.getDocument()?.id !== current.id) return false;
      if (videoTaskTiming(attempt).queryExpired) break;
      const next = await waitVideoRequest(
        options.store.generationAction(current.id, attempt.id, 'query'),
        current.id,
        nodeId,
        attempt.createdAt,
        attempt.id
      );
      if (!next) return false;
      attempt = next;
      attempts.set(attempt.id, attempt);
      if (attempt.status === 'unknown' || attempt.status === 'failed') break;
    }
    if (attempt?.status !== 'succeeded') {
      options.setError(
        attempt?.error || '视频尚未完成，已停止后续流程；可继续查询原任务，不会自动重新生成。'
      );
      return false;
    }
    if (options.getDocument()?.id !== current.id) return false;
    if (!(await recoverVideo(attempt))) {
      options.setError('视频已保存本地；当前卡片或引用已变化，未覆盖或推进后续流程。', 'info');
      return false;
    }
    options.setError('');
    return true;
  }

  /**
   * Retry only the local download/import of an image the server already generated.
   * `download`: the import failed again; `changed`: the canvas or card inputs moved on and the
   * result was not applied; `save`: the result is on the card but the canvas save failed.
   */
  async function recoverLocalImageDownload(
    attempt: any,
    list: any[]
  ): Promise<
    | { ok: true; attempt: any }
    | { ok: false; reason: 'download' | 'changed' | 'save'; error?: string }
  > {
    const documentState = options.getDocument();
    const next = await options.store.generationAction(attempt.canvasId, attempt.id, 'retry');
    attempts.set(next.id, next);
    if (next.status !== 'succeeded') return { ok: false, reason: 'download', error: next.error };
    if (options.getDocument() !== documentState) return { ok: false, reason: 'changed' };
    if (!recoverImage(next, [...list.filter((item) => item.id !== next.id), next]))
      return { ok: false, reason: 'changed' };
    return (await options.flush()) ? { ok: true, attempt: next } : { ok: false, reason: 'save' };
  }

  async function action(
    attempt: any,
    actionName: 'query' | 'retry' | 'cancel',
    throwOnError = false
  ): Promise<void> {
    const videoRetry = actionName === 'retry' && attempt.kind === 'video';
    const mergeTarget = options
      .getDocument()
      ?.nodes.find((node: any) => node.id === attempt.targetNodeId && node.mergeIcons);
    if (
      actionName === 'retry' &&
      mergeTarget &&
      attempt.executionState === 'not_executed' &&
      attempt.failureStage !== 'download'
    ) {
      if (attempt.prompt !== mergeIconPrompt(mergeTarget.mergeIcons)) {
        options.setError('阶段设置已变更，请按新设置生成图集，不会重试旧提示词。');
        return;
      }
      await runTemplateImage(mergeTarget.id);
      return;
    }
    const targetId =
      attempt.kind === 'video' && actionName !== 'cancel' ? attempt.targetNodeId : undefined;
    if (targetId && inFlight.has(targetId)) return;
    if (targetId) {
      inFlight.add(targetId);
      options.onGenerateStart?.();
      options.render();
    }
    try {
      if (
        actionName === 'retry' &&
        attempt.kind === 'image' &&
        attempt.remoteStatus === 'succeeded' &&
        attempt.failureStage === 'download'
      ) {
        const current = options.getDocument();
        const list = current ? await options.store.listGeneration(current.id) : [];
        const recovered = await recoverLocalImageDownload(attempt, list);
        if (recovered.ok) {
          imageFailures.delete(attempt.targetNodeId);
          retryableImages.delete(attempt.targetNodeId);
          const result = options
            .getDocument()
            ?.nodes.find((node: any) => node.generation?.attemptId === recovered.attempt.id);
          if (result) await options.onGenerated?.(result.id, 'image');
        } else if (recovered.reason === 'download') {
          // The server error already says the image will not be regenerated and how to retry.
          options.setError(
            recovered.error
              ? '本地导入仍未完成：' + recovered.error
              : '本地导入仍未完成；原图片已生成，不会重新生成，可稍后再点“重试本地导入”。',
            'warning'
          );
        } else if (recovered.reason === 'changed') {
          options.setError('图片已取回，但卡片或输入已变化，未覆盖当前内容。', 'info');
        }
        // `save`: the page already reports why saving failed; keep that message visible.
        options.render();
        return;
      }
      if (actionName === 'query' && videoTaskTiming(attempt).queryExpired)
        throw new Error('已超过提交后 6 小时的查询期限；历史记录和本地结果仍保留。');
      const startedAt = new Date(Date.now()).toISOString();
      const controller = videoRetry ? new AbortController() : undefined;
      const request = controller
        ? options.store.generationAction(
            attempt.canvasId,
            attempt.id,
            actionName,
            controller.signal
          )
        : options.store.generationAction(attempt.canvasId, attempt.id, actionName);
      if (targetId) stoppedVideos.delete(videoKey(attempt.canvasId, targetId));
      const next = targetId
        ? await waitVideoRequest(
            request,
            attempt.canvasId,
            targetId,
            startedAt,
            videoRetry ? undefined : attempt.id,
            controller
          )
        : await request;
      if (!next) {
        if (throwOnError) throw new Error('本地查询等待已停止，远端结果尚未确认。');
        return;
      }
      attempts.set(next.id, next);
      if (options.getDocument()?.id !== attempt.canvasId) return;
      if (next.kind === 'video') {
        const applied = await recoverVideo(next);
        if (next.status === 'succeeded' && !applied)
          options.setError(
            '视频已保存到本地；当前卡片或引用已变化，未覆盖画布，请在视频记录中查看。',
            'info'
          );
        else if (next.error) options.setError(next.error, 'warning');
        if (videoRetry && applied && next.targetNodeId) {
          if (targetId) inFlight.delete(targetId);
          await options.onGenerated?.(next.targetNodeId, 'video');
        }
        options.render();
        return;
      }
      if (next.status === 'succeeded') {
        const target = next.targetNodeId
          ? options.getDocument()?.nodes.find((node: any) => node.id === next.targetNodeId)
          : undefined;
        if (isCutoutAttempt(next)) recoverCutout(next, true);
        else applyAttempt(next, true, Boolean(target?.assetPath));
        if (await options.flush()) {
          const result = options
            .getDocument()
            .nodes.find((node: any) => node.generation?.attemptId === next.id);
          if (result) await options.onGenerated?.(result.id, next.kind);
        }
      } else options.render();
    } catch (error) {
      options.setError(error instanceof Error ? error.message : String(error));
      if (throwOnError) throw error;
    } finally {
      if (targetId) {
        inFlight.delete(targetId);
        options.render();
      }
    }
  }

  function renderAttemptStatus(container: any, node: any): void {
    const relevant = [...attempts.values()]
      .filter(
        (attempt) =>
          attempt.targetNodeId === node.id ||
          attempt.sourceImageId === node.id ||
          attempt.sourceImageIds?.includes(node.id)
      )
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0];
    if (inFlight.has(node.id)) {
      const status = document.createElement('small');
      status.className = 'generation-status generation-status-running';
      status.textContent = '正在提交…';
      container.append(status);
      return;
    }
    if (!relevant || relevant.status === 'succeeded') return;
    const status = document.createElement('small');
    status.className = 'generation-status generation-status-' + relevant.status;
    status.textContent =
      relevant.status === 'pending' || relevant.status === 'running'
        ? '生成中…'
        : relevant.status === 'unknown'
          ? '结果未知，需查询原任务'
          : relevant.status === 'failed'
            ? relevant.kind === 'image' && relevant.failureStage === 'download'
              ? '本地导入未完成'
              : '生成失败'
            : relevant.status === 'canceled'
              ? '已停止本地等待'
              : '已完成';
    container.append(status);
    if (relevant.error) {
      const detail = document.createElement('small');
      detail.className = 'generation-error';
      detail.textContent = relevant.error;
      container.append(detail);
    }
    if (relevant.kind === 'video' && relevant.taskId)
      container.append(
        button(
          videoTaskTiming(relevant).queryExpired ? '已超过查询期限' : '查询并取回',
          () => action(relevant, 'query'),
          { disabled: videoTaskTiming(relevant).queryExpired }
        )
      );
    if (
      relevant.status === 'failed' &&
      !relevant.rejectedInput &&
      (relevant.kind !== 'video' || !relevant.taskId || relevant.remoteStatus === 'failed')
    )
      container.append(
        button(
          relevant.kind === 'image' && relevant.failureStage === 'download'
            ? '重试本地导入'
            : '重新生成',
          () => action(relevant, 'retry')
        )
      );
  }

  function render(
    card: any,
    node: any,
    _nodes: any[],
    operationOverride?: 'outpaint',
    workflow?: CanvasWorkflowEdit
  ): void {
    if (node.type !== 'image' && node.type !== 'video' && node.type !== 'video-source') return;
    if (node.uiAtlasPrelayout) {
      const panel = document.createElement('div');
      panel.className = 'generation-panel';
      const hint = document.createElement('small');
      hint.textContent = '按当前 Bbox 和批次坐标预排。本地处理，不调用 AI。';
      panel.append(
        hint,
        button(
          '执行预排',
          async () => {
            try {
              await runTemplateImage(node.id);
            } catch (error) {
              options.setError((error as Error).message);
            }
          },
          { disabled: inFlight.has(node.id) || Boolean(workflow && !workflow.canSubmit) }
        )
      );
      renderAttemptStatus(panel, node);
      card.append(panel);
      return;
    }
    const stale = isCanvasNodeStale(node, canvasReferences(options.getDocument(), node.id));
    const panel = document.createElement('div');
    panel.className =
      node.type === 'image' ? 'generation-panel' : 'generation-panel generation-panel-video';
    const busy = inFlight.has(node.id) || importingReferences.has(referenceKey(node));
    const frames =
      node.videoInputMode === 'first_last_frame'
        ? framePairSources(options.getDocument(), node.id)
        : undefined;
    const missingFrame = Boolean(frames && (!frames.first?.assetPath || !frames.last?.assetPath));
    const operation =
      operationOverride ||
      node.generationDraft?.operation ||
      (node.assetPath ? 'variant' : 'generate');
    const input = promptField(
      node,
      node.type === 'image'
        ? operation === 'outpaint'
          ? '描述要扩展的游戏场景、背景或道具空间…'
          : operation === 'variant'
            ? '描述角色动作、武器、技能或外观变化…'
            : '描述要生成的游戏角色、道具或怪物…'
        : '描述游戏角色动作、镜头和特效…'
    );
    if (node.mergeIcons) {
      input.value = mergeIconPrompt(node.mergeIcons);
      input.readOnly = true;
      panel.append(
        button(
          '编辑升级阶段',
          () => {
            const current = options.getDocument();
            editMergeIcons(node.mergeIcons, async (settings) => {
              if (
                options.getDocument() !== current ||
                !current.nodes.includes(node) ||
                inFlight.has(node.id) ||
                options.referencesBlocked?.()
              )
                throw new Error('画布或任务状态已变化，请关闭后重新编辑。');
              if (JSON.stringify(settings) === JSON.stringify(node.mergeIcons)) {
                if (!(await options.flush())) throw new Error('阶段设置尚未保存，请重试保存。');
                return;
              }
              options.remember();
              configureMergeIcons(node, settings);
              drafts.delete(referenceKey(node));
              inputBaselines.delete(referenceKey(node));
              invalidateCanvasDependents(current, node.id);
              options.markDirty();
              options.render();
              if (!(await options.flush()))
                throw new Error('阶段设置尚未保存，旧素材仍保留，请重试保存。');
            });
          },
          {
            disabled:
              busy ||
              Boolean(options.referencesBlocked?.()) ||
              ['pending', 'running', 'unknown', 'canceled'].includes(
                latestNodeAttempt(node.id)?.status
              ),
          }
        )
      );
      const details = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent =
        node.mergeIcons.series.length +
        '个系列 × ' +
        node.mergeIcons.stageCount +
        '阶段 · 查看提示词';
      details.append(summary, input);
      panel.append(details);
    } else panel.append(createPromptEditor(input));
    if (options.web)
      panel.addEventListener('paste', (event: ClipboardEvent) => {
        const files = Array.from(event.clipboardData?.items || [])
          .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
          .map((item) => item.getAsFile())
          .filter((file): file is File => Boolean(file));
        if (!files.length) return;
        event.preventDefault();
        event.stopPropagation();
        if (!busy) void importReferences(node, files, options.getDocument().id, workflow);
      });
    renderReferences(panel, node, busy, workflow);
    const unavailable =
      node.type === 'image'
        ? !node.uiAtlasPrelayout && canvasCapabilityReason(options.store, 'imageGeneration')
        : canvasCapabilityReason(options.store, 'videoGeneration');
    if (unavailable) {
      const hint = document.createElement('small');
      hint.textContent = unavailable;
      panel.append(hint);
    }
    let imageModel: any;
    let imageResolution: any;
    let imageRatio: any;
    let videoModel: any;
    let videoResolution: any;
    let videoDuration: any;
    let videoRatio: any;
    let videoMode: any;
    if (node.type === 'image') {
      const fields = document.createElement('div');
      fields.className = 'generation-fields';
      const settingsKey = referenceKey(node);
      const saved =
        imageSettings.get(settingsKey) ||
        node.generationDraft?.parameters ||
        node.generation?.parameters;
      imageModel = selectControl('模型', [''], '');
      const modelSelect = imageModel.querySelector('select') as HTMLSelectElement;
      panel.dataset.draftModel = node.generationDraft?.parameters?.model ?? '';
      modelSelect.disabled = true;
      modelSelect.options[0].textContent = '正在读取模型…';
      const providerLabel = document.createElement('small') as HTMLElement;
      if (!options.web) fields.append(providerLabel);
      imageResolution = selectControl('分辨率', ['1K', '2K'], saved?.resolution || '1K');
      imageRatio = selectControl(
        '比例',
        ['source', ...IMAGE_OUTPUT_RATIOS],
        saved?.aspectRatio || '1:1'
      );
      fields.addEventListener('change', (event: Event) => {
        const provider = displayedImageModels.get(settingsKey)?.provider;
        if (event.target === modelSelect && provider?.source === 'maker' && node.generationDraft) {
          options.remember();
          node.generationDraft.parameters = {
            ...node.generationDraft.parameters,
            model: modelSelect.value,
          };
          panel.dataset.draftModel = modelSelect.value;
          options.markDirty();
          return;
        }
        rememberInput(node);
        const latest =
          imageSettings.get(settingsKey) ||
          node.generationDraft?.parameters ||
          node.generation?.parameters;
        imageSettings.set(settingsKey, {
          model:
            provider?.source === 'maker'
              ? imageModel.value
              : provider?.source === 'custom'
                ? 'auto'
                : latest?.model || 'auto',
          resolution: imageResolution.value,
          aspectRatio: imageRatio.value,
          assetConstraints: imageSettings.get(settingsKey)?.assetConstraints,
        });
      });
      fields.append(imageModel, imageResolution, imageRatio);
      if (options.web) {
        // Maker only accepts preset ratios, so 跟随原稿 is sent as the nearest one.
        const ratioHint = document.createElement('small');
        ratioHint.className = 'generation-ratio-hint';
        const showRatioHint = () => {
          const info =
            imageRatio.value === 'source'
              ? canvasOriginalImage(options.getDocument(), node)?.imageInfo
              : undefined;
          const nearest = info && nearestOutputRatio(info);
          ratioHint.hidden = !info;
          ratioHint.textContent = !info
            ? ''
            : nearest
              ? '按 ' + nearest + ' 生成（原图 ' + info.width + '×' + info.height + '）'
              : '原图 ' + info.width + '×' + info.height + ' 不在支持的比例内，请手动选择比例';
        };
        showRatioHint();
        fields.addEventListener('change', (event: Event) => {
          if (event.target === imageRatio.querySelector('select')) showRatioHint();
        });
        fields.append(ratioHint);
      }
      if (options.web && !node.mergeIcons && !workflow) {
        let enabled = assetConstraintsEnabled(node, operation);
        const toggleConstraints = () => {
          rememberInput(node);
          const latest =
            imageSettings.get(settingsKey) ||
            node.generationDraft?.parameters ||
            node.generation?.parameters;
          imageSettings.set(settingsKey, {
            model: latest?.model || 'auto',
            resolution: latest?.resolution || imageResolution.value,
            aspectRatio: latest?.aspectRatio || imageRatio.value,
            assetConstraints: !enabled,
          });
          // Drafts persist on the card; results record the effective choice when they land.
          if (node.generationDraft) {
            node.generationDraft.parameters = {
              ...node.generationDraft.parameters,
              assetConstraints: !enabled,
            };
            options.markDirty();
          }
          composerView++;
          options.render();
        };
        const wrap = document.createElement('span');
        wrap.className = 'generation-asset-wrap';
        const open = constraintPopover === settingsKey;
        const pill = button(
          '单体模式',
          () => {
            setConstraintPopover(open ? undefined : settingsKey);
            options.render();
          },
          {
            className: 'generation-asset-constraints',
            title: (enabled ? '单体模式已开启：' : '单体模式已关闭：') + constraintText(),
            disabled: busy,
          }
        );
        pill.setAttribute('aria-pressed', String(enabled));
        pill.setAttribute('aria-haspopup', 'dialog');
        pill.setAttribute('aria-expanded', String(open));
        wrap.append(pill);
        let popover = open && !busy ? constraintPopoverPanel(enabled, toggleConstraints) : null;
        if (popover) wrap.append(popover);
        fields.append(wrap);
        let tags = enabled ? constraintTags() : null;
        if (tags) panel.append(tags);
        fields.addEventListener('change', (event: Event) => {
          if (event.target !== imageRatio.querySelector('select')) return;
          const next = assetConstraintsEnabled(node, operation);
          if (enabled === next) return;
          enabled = next;
          pill.setAttribute('aria-pressed', String(enabled));
          pill.title = (enabled ? '单体模式已开启：' : '单体模式已关闭：') + constraintText();
          if (enabled) {
            tags = constraintTags();
            panel.append(tags);
          } else {
            tags?.remove();
            tags = null;
          }
          if (popover) {
            const updated = constraintPopoverPanel(enabled, toggleConstraints);
            popover.replaceWith(updated);
            popover = updated;
          }
        });
      }
      const sources = referenceSources(node, Boolean(workflow));
      const tool = canvasImageTool(
        options.getDocument(),
        workflow || !node.assetPath || regeneratesInPlace(node) ? node.id : undefined,
        sources.map((source) => source.id),
        new Set([...sources.map((source) => source.assetPath), ...referencePaths(node)]).size
      );
      displayedImageModels.delete(settingsKey);
      if (node.uiAtlasPrelayout) {
        modelSelect.options[0].textContent = '本地预排（无需模型）';
      } else if (unavailable) {
        modelSelect.options[0].textContent = unavailable;
      } else if (options.store.imageModels) {
        const fill = (available: CanvasImageModels) => {
          displayedImageModels.set(settingsKey, available);
          providerLabel.textContent = available.label;
          modelSelect.replaceChildren();
          const add = (value: string, label: string) => {
            const option = document.createElement('option') as HTMLOptionElement;
            option.value = value;
            option.textContent = label;
            modelSelect.append(option);
          };
          if (available.provider.source === 'maker') {
            add('auto', '自动（服务默认）');
            for (const model of available.models)
              if (model.id !== available.defaultModel) add(model.id, model.label);
            const latest =
              imageSettings.get(settingsKey) ||
              node.generationDraft?.parameters ||
              node.generation?.parameters;
            const model = node.generationDraft?.parameters?.model ?? latest?.model;
            const selected = !model || model === available.defaultModel ? 'auto' : model;
            if (![...modelSelect.options].some((option) => option.value === selected))
              add(selected, selected + '（当前操作已不支持，请重新选择）');
            modelSelect.value = selected;
            modelSelect.disabled = busy;
            if (available.description && !options.web) {
              const details = document.createElement('details') as HTMLDetailsElement;
              const summary = document.createElement('summary') as HTMLElement;
              summary.textContent = '服务模型说明';
              const text = document.createElement('p') as HTMLElement;
              text.textContent = available.description;
              details.append(summary, text);
              fields.append(details);
            }
          } else if (available.provider.source === 'custom') {
            add('', available.provider.model || '请先配置生图 API');
          } else add('', '当前 AI 客户端 · 仅 CLI 生图并导入');
        };
        const cached = imageModelsByTool.get(tool);
        if (cached) fill(cached);
        else
          void loadImageModels(tool)
            .then((available) => {
              if (panel.isConnected) fill(available);
            })
            .catch((error: Error) => {
              if (!panel.isConnected) return;
              modelSelect.options[0].textContent = '模型读取失败';
              modelSelect.title = error.message;
              providerLabel.textContent = error.message;
            });
      } else modelSelect.options[0].textContent = '宿主未提供模型信息';
      panel.append(fields);
    } else {
      const fields = document.createElement('div');
      fields.className = 'generation-fields';
      const saved =
        videoSettings.get(referenceKey(node)) ||
        node.generationDraft?.parameters ||
        node.generation?.parameters;
      const textOnly = currentVideoMode(node) === 'text_to_video';
      videoMode = selectControl(
        '输入方式',
        textOnly
          ? ['text_to_video']
          : node.videoInputMode === 'first_last_frame'
            ? ['first_last_frame']
            : ['select_mode', 'first_frame', 'first_last_frame', 'multi_modal_reference'],
        currentVideoMode(node)
      );
      const modeLabels: Record<string, string> = {
        select_mode: '请选择输入方式',
        first_frame: '首帧',
        first_last_frame: '首尾帧',
        multi_modal_reference: '多图参考',
        text_to_video: '文生视频',
      };
      if (node.videoInputMode === 'first_last_frame')
        videoMode.querySelector('select').disabled = true;
      for (const option of Array.from(videoMode.querySelector('select').options) as any[])
        option.textContent = modeLabels[option.value];
      videoModel = selectControl('模型', ['2.0', '2.5'], saved?.model || '2.0');
      videoResolution = selectControl('分辨率', ['720p', '480p'], saved?.resolution || '720p');
      const durationValues = (model: string, current: number): string[] => {
        const maximum = model === '2.5' ? 30 : 15;
        const values =
          options.videoDurationOptions ||
          Array.from({ length: maximum - 3 }, (_, index) => index + 4);
        // Preserve an explicit long duration when reopening a saved card or switching models.
        return [...new Set([...values, current])]
          .filter((value) => Number.isInteger(value) && value >= 4 && value <= maximum)
          .sort((left, right) => left - right)
          .map(String);
      };
      videoDuration = selectControl(
        '时长（秒）',
        durationValues(videoModel.value, saved?.duration || 4),
        String(saved?.duration || 4)
      );
      const durationSelect = videoDuration.querySelector('select');
      videoModel.querySelector('select').addEventListener('change', () => {
        const previous = Number(durationSelect.value);
        const maximum = videoModel.value === '2.5' ? 30 : 15;
        durationSelect.replaceChildren();
        const current = Math.min(previous, maximum);
        for (const seconds of durationValues(videoModel.value, current)) {
          const option = document.createElement('option');
          option.value = seconds;
          option.textContent = seconds + (options.web ? ' 秒' : '');
          option.style.color = Number(seconds) > 5 ? '#ef6464' : '';
          durationSelect.append(option);
        }
        durationSelect.value = String(current);
        durationSelect.style.color = current > 5 ? '#ef6464' : '';
      });
      durationSelect.style.color = Number(durationSelect.value) > 5 ? '#ef6464' : '';
      Array.from(durationSelect.options).forEach((option: any) => {
        if (Number(option.value) > 5) option.style.color = '#ef6464';
      });
      durationSelect.addEventListener('change', () => {
        durationSelect.style.color = Number(durationSelect.value) > 5 ? '#ef6464' : '';
      });
      // Adaptive ratio follows an input image, so prompt-only videos pick a fixed ratio (16:9 first).
      const ratios = textOnly ? ['16:9', '9:16', '1:1'] : ['adaptive', '16:9', '9:16', '1:1'];
      videoRatio = selectControl(
        '比例',
        ratios,
        ratios.includes(saved?.ratio) ? saved.ratio : ratios[0]
      );
      if (options.web) {
        // Pills hide their field labels, so the chosen text alone has to say what it sets.
        for (const option of Array.from(durationSelect.options) as any[])
          option.textContent = option.value + ' 秒';
        for (const option of Array.from(videoRatio.querySelector('select').options) as any[])
          if (option.value === 'adaptive') option.textContent = '自适应比例';
        for (const option of Array.from(videoModel.querySelector('select').options) as any[])
          option.textContent = '模型 ' + option.value;
      }
      fields.addEventListener('change', () => {
        rememberInput(node);
        videoSettings.set(referenceKey(node), {
          model: videoModel.value,
          resolution: videoResolution.value,
          duration: Number(videoDuration.value),
          ratio: videoRatio.value,
          mode: videoMode.value,
        });
        panel.querySelector('.generation-references')?.remove();
        renderReferences(panel, node, busy, workflow);
        panel.insertBefore(panel.querySelector('.generation-references'), fields);
      });
      // With no image there is only one input mode, so its pill would carry no choice.
      if (textOnly) fields.append(videoModel, videoResolution, videoDuration, videoRatio);
      else fields.append(videoMode, videoModel, videoResolution, videoDuration, videoRatio);
      panel.append(fields);
    }
    const capabilityHint = document.createElement('small');
    capabilityHint.className = 'generation-status';
    capabilityHint.textContent =
      node.type === 'image'
        ? '分辨率与比例是生成目标，模型可能返回不同尺寸，请以实际图片为准。'
        : node.videoInputMode === 'first_last_frame'
          ? '首帧、尾帧均为必填，只使用这两张图片；更换文件请使用对应图片卡的导入入口。'
          : currentVideoMode(node) === 'text_to_video'
            ? '未连接图片时只按提示词生成视频；连接或导入图片后改用首帧等输入方式。'
            : '已连接图片与导入参考图按显示顺序提交；首帧需1张，首尾帧需2张，多图参考按模型限制。';
    if (!(options.web && node.type === 'image')) panel.append(capabilityHint);
    const composerCanvasId = options.getDocument().id;
    async function submitGeneration(): Promise<void> {
      const current = options.getDocument();
      const live =
        current?.id === composerCanvasId &&
        current.nodes.find((item: CanvasNode) => item.id === node.id);
      if (current?.id !== composerCanvasId || (!live && !node.draftSourceId)) {
        options.setError('画布或卡片已变化，请重新打开生成面板；本次未提交。');
        return;
      }
      const submitNode = live || node;
      if (workflow && !workflow.canSubmit) return;
      if (
        node.type === 'image' &&
        !node.uiAtlasPrelayout &&
        !displayedImageModels.has(referenceKey(node))
      ) {
        options.setError('生图模型信息尚未就绪，请等待加载或重新打开参数。');
        return;
      }
      const execute = async () => {
        if (node.type !== 'image') {
          const completed = await runVideo(submitNode, input, {
            model: videoModel?.value,
            resolution: videoResolution?.value,
            duration: Number(videoDuration?.value || 4),
            ratio: videoRatio?.value,
            mode: videoMode?.value,
            templateRun: Boolean(workflow),
          });
          const attempt = latestNodeAttempt(node.id);
          if (
            !completed &&
            workflow &&
            attempt?.taskId &&
            ['pending', 'running'].includes(attempt.status)
          )
            return runTemplateVideo(node.id, Number(videoDuration?.value || 4));
          return completed;
        }
        const previous = submitNode.generation?.attemptId;
        const generated = await runImage(submitNode, input, operation, {
          model: imageModel?.value === 'auto' ? undefined : imageModel?.value,
          resolution: imageResolution?.value,
          aspectRatio: imageRatio?.value,
          templateRun: Boolean(workflow),
        });
        return Boolean(generated && generated !== previous && (await options.flush()));
      };
      startGeneration();
      if (workflow) await workflow.submit(execute);
      else await execute();
    }
    if (workflow) {
      const hint = document.createElement('small');
      hint.textContent = workflow.canSubmit
        ? '更新当前卡片，不新增卡片；成功后继续后续待处理步骤。'
        : '等待上游完成；当前可调整参数，暂不能生成。';
      panel.append(hint);
    }
    if (node.assetPath && stale && !workflow) {
      const staleMessage = document.createElement('small');
      staleMessage.className = 'generation-status generation-status-stale';
      staleMessage.textContent = '来源已变化，当前结果仍保留';
      panel.append(staleMessage);
      panel.append(
        button(
          '刷新结果',
          () =>
            node.type === 'image'
              ? runImage(node, input, node.generation?.operation || 'variant', {
                  model: imageModel?.value === 'auto' ? undefined : imageModel?.value,
                  resolution: imageResolution?.value,
                  aspectRatio: imageRatio?.value,
                  refreshSource: true,
                })
              : runVideo(node, input, {
                  model: videoModel?.value,
                  resolution: videoResolution?.value,
                  duration: Number(videoDuration?.value || 4),
                  ratio: videoRatio?.value,
                }),
          {
            className: 'generation-action generation-action-primary',
            disabled: Boolean(unavailable) || busy || missingFrame,
          }
        )
      );
    } else if (node.type === 'image') {
      const actions = document.createElement('div');
      actions.className = 'generation-actions';
      actions.append(
        button(workflow ? '应用并继续' : '生成', submitGeneration, {
          className: 'generation-action generation-action-primary',
          title: '在当前图片槽中生成结果',
          disabled: Boolean(unavailable) || busy || Boolean(workflow && !workflow.canSubmit),
        })
      );
      panel.append(actions);
    } else {
      const actions = document.createElement('div');
      actions.className = 'generation-actions';
      if (node.type === 'video' && !node.draftSourceId && !workflow) {
        const importVideo = button('导入视频', () => options.requestVideoImport(node.id), {
          className: 'generation-action',
          title: '导入视频；选图片时这张卡改为图片卡',
          disabled: busy,
        });
        if (options.web) canvasWebIconAction(importVideo, 'upload');
        actions.append(importVideo);
      }
      actions.append(
        button(workflow ? '应用并继续' : '生成视频', submitGeneration, {
          className: 'generation-action generation-action-primary',
          title:
            currentVideoMode(node) === 'text_to_video'
              ? '按提示词生成视频'
              : '从已连接图片创建视频结果',
          disabled:
            Boolean(unavailable) ||
            busy ||
            missingFrame ||
            Boolean(workflow && !workflow.canSubmit),
        })
      );
      panel.append(actions);
    }
    if (options.web) {
      input.addEventListener('keydown', (event: KeyboardEvent) => {
        if (
          event.defaultPrevented ||
          event.key !== 'Enter' ||
          event.isComposing ||
          event.keyCode === 229 ||
          event.shiftKey ||
          event.ctrlKey ||
          event.metaKey ||
          event.altKey
        )
          return;
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) panel.querySelector('.generation-action-primary')?.click();
      });
    }
    renderAttemptStatus(panel, node);
    card.append(panel);
  }

  async function restore(): Promise<void> {
    const documentState = options.getDocument();
    if (!documentState) return;
    const list = await options.store.listGeneration(documentState.id);
    if (options.getDocument()?.id !== documentState.id) return;
    list.forEach((attempt) => attempts.set(attempt.id, attempt));
    let restored = false;
    const recoveredImages: string[] = [];
    for (const node of documentState.nodes) {
      const recorded = list.find(
        (attempt) => attempt.id === node.generation?.attemptId && attempt.targetNodeId === node.id
      );
      if (!recorded) continue;
      if (!node.generation.parameters && recorded.parameters) {
        node.generation.parameters = generationParameters(recorded);
        restored = true;
      }
      if (!node.generation.referenceImagePaths && recorded.referenceImagePaths) {
        node.generation.referenceImagePaths = [...recorded.referenceImagePaths];
        restored = true;
      }
    }
    const targets = new Set<string>();
    const newest = list
      .slice()
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
    for (const attempt of newest) {
      if (attempt.targetNodeId) {
        if (targets.has(attempt.targetNodeId)) continue;
        targets.add(attempt.targetNodeId);
      }
      if (['failed', 'unknown', 'pending', 'running', 'canceled'].includes(attempt.status)) {
        const title =
          documentState.nodes.find((node: any) => node.id === attempt.targetNodeId)?.title ||
          '生成任务';
        options.log?.(
          title +
            '：' +
            (attempt.error ||
              (attempt.status === 'unknown'
                ? '结果待确认，请核查原任务'
                : attempt.status === 'failed'
                  ? '处理失败'
                  : '原任务尚未完成')),
          attempt.status === 'failed'
            ? 'error'
            : attempt.status === 'unknown' || attempt.status === 'canceled'
              ? 'warning'
              : 'info'
        );
      }
      const flow = documentState.templateFlow;
      if (
        flow &&
        [flow.imageId, flow.videoId].includes(attempt.targetNodeId) &&
        !isCutoutAttempt(attempt)
      )
        continue;
      if (
        attempt.kind === 'video' &&
        (attempt.localWaitCanceledAt || stoppedAttempts.has(attempt.id))
      )
        continue;
      const recovered =
        attempt.kind === 'video'
          ? await recoverVideo(attempt, list, false)
          : recoverImage(attempt, list, false);
      if (recovered && attempt.kind === 'image') recoveredImages.push(attempt.targetNodeId);
      restored = recovered || restored;
    }
    if (restored && (await options.flush())) {
      for (const nodeId of recoveredImages) {
        imageFailures.delete(nodeId);
        retryableImages.delete(nodeId);
      }
    }
    options.render();
  }

  function explicitPreExecutionRejection(attempt: any): boolean {
    if (!attempt || attempt.taskId) return false;
    return attempt.status === 'failed' && attempt.executionState === 'not_executed';
  }
  function unsentLocalVideoFailure(attempt: any): boolean {
    return Boolean(
      attempt &&
        attempt.kind === 'video' &&
        attempt.executionState === 'not_executed' &&
        !attempt.taskId &&
        attempt.status === 'failed'
    );
  }
  function latestNodeAttempt(nodeId: string) {
    const canvasId = options.getDocument()?.id;
    return [...attempts.values()]
      .filter(
        (attempt) =>
          attempt.canvasId === canvasId &&
          attempt.targetNodeId === nodeId &&
          !abandonedAttempts.has(attempt.id) &&
          !isSupersededUnknown(attempt)
      )
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0];
  }

  function isCutoutAttempt(attempt: any): boolean {
    return (
      attempt.kind === 'image' &&
      attempt.operation === 'variant' &&
      attempt.cutoutColor === 'transparent' &&
      attempt.prompt === gptCutoutPrompt()
    );
  }

  function imageAttemptApplied(attempt: any, node: CanvasNode | undefined): boolean {
    return Boolean(
      node?.generation?.attemptId === attempt.id ||
        (node &&
          isCutoutAttempt(attempt) &&
          node.id === attempt.targetNodeId &&
          node.id === attempt.sourceImageId &&
          attempt.resultAssetPath &&
          node.assetPath === attempt.resultAssetPath)
    );
  }

  function applyCutoutResult(
    attempt: any,
    source: CanvasNode,
    persist: boolean,
    targetVersion: string | undefined
  ) {
    const current: CanvasDocument | undefined = options.getDocument();
    if (
      !current ||
      current.id !== attempt.canvasId ||
      attempt.backfill ||
      attempt.status !== 'succeeded' ||
      !attempt.resultAssetPath ||
      current.deletedGenerationIds?.includes(attempt.id) ||
      current.supersededImageAttemptIds?.includes(attempt.id)
    )
      return;
    const target = current.nodes.find((node) => node.id === attempt.targetNodeId);
    if (
      attempt.targetNodeId &&
      (target?.type !== 'image' || latestNodeAttempt(target.id)?.id !== attempt.id)
    )
      return;
    if (imageAttemptApplied(attempt, target)) return;
    if (
      target &&
      target.id !== source.id &&
      (!matchesCutoutTargetVersion(current, target, targetVersion) ||
        !current.edges.some(
          (edge) =>
            edge.kind === 'image-variant' && edge.from === source.id && edge.to === target.id
        ))
    )
      return;

    const title = (source.title + ' · GPT精抠').slice(0, 80);
    let result: CanvasNode | undefined;
    if (target?.id === source.id) {
      if (persist) options.remember();
      // In-place cutout edits the pixels. The atlas still belongs to its original generation.
      target.assetPath = attempt.resultAssetPath;
      target.imageInfo = attempt.resultImageInfo;
      result = target;
      void options.loadMedia(attempt.resultAssetPath).then(() => options.render());
    } else {
      if (!applyAttempt(attempt, persist, Boolean(target?.assetPath))) return;
      result = target || current.nodes.find((node) => node.generation?.attemptId === attempt.id);
      if (!result) return;
      if (!target) {
        Object.assign(result, {
          x: source.x + source.width + 48,
          y: source.y,
          width: source.width,
          height: source.height,
        });
      }
    }
    result.title = title;
    invalidateCanvasDependents(current, result.id);
    if (persist) {
      options.markDirty();
      options.render();
    }
    return result;
  }

  function recoverCutout(attempt: any, persist: boolean): boolean {
    const current: CanvasDocument | undefined = options.getDocument();
    if (!current || current.id !== attempt.canvasId) return false;
    const source = current.nodes.find((node) => node.id === attempt.sourceImageId);
    const sourceSnapshot = attempt.sourceSnapshots?.[0] || attempt.sourceSnapshot;
    if (
      source?.type !== 'image' ||
      !source.assetPath ||
      source.assetPath !== attempt.sourceImagePath ||
      (sourceSnapshot
        ? !isCanvasSourceCurrent(sourceSnapshot, source)
        : source.assetVersion?.path === source.assetPath) ||
      (source.mergeIcons && (source.templatePending || mergeIconNeedsGeneration(source)))
    )
      return false;
    return Boolean(applyCutoutResult(attempt, source, persist, attempt.cutoutTargetVersion));
  }

  function recoverImage(attempt: any, list: any[], persist = true): boolean {
    const current = options.getDocument();
    if (
      current?.id !== attempt.canvasId ||
      attempt.kind !== 'image' ||
      attempt.status !== 'succeeded' ||
      !attempt.resultAssetPath
    )
      return false;
    if (isCutoutAttempt(attempt)) return recoverCutout(attempt, persist);
    const target = current.nodes.find((node: any) => node.id === attempt.targetNodeId);
    if (!target?.assetPath) return applyAttempt(attempt, persist);
    const applied = target.generation?.attemptId === attempt.id;
    if (
      applied &&
      (!target.templatePending ||
        !attempt.resultImageInfo ||
        !imageResultWarning(
          attempt.resultImageInfo,
          attempt.parameters?.targetSize,
          attempt.parameters?.preserveOriginalPixels
        ) ||
        imageSizeBlockReason(attempt))
    )
      return false;
    if (target.type !== 'image' || latestNodeAttempt(target.id)?.id !== attempt.id) return false;
    // Legacy image attempts lack target snapshots; only a still-pending, unchanged
    // prior generated result can be replaced by their completed successor.
    const prior = list.find((item: any) => item.id === target.generation?.attemptId);
    const targetPath =
      (applied ? attempt.resultAssetPath : attempt.targetAssetPath) ??
      (target.templatePending &&
      prior?.targetNodeId === target.id &&
      prior.createdAt < attempt.createdAt
        ? prior.resultAssetPath
        : undefined);
    if (targetPath !== target.assetPath) return false;
    if (!samePrompt(target.generationDraft?.prompt || target.generation?.prompt, attempt.prompt))
      return false;
    if (
      Object.entries(
        generationParameters({
          parameters: { ...target.generation?.parameters, ...target.generationDraft?.parameters },
        })
      ).some(([key, value]) => {
        const recorded = generationParameters(attempt)[key];
        return key === 'model' ? (recorded || 'auto') !== (value || 'auto') : recorded !== value;
      })
    )
      return false;
    // Template generation reads connected inputs, even while the target shows an old example.
    // Match that same ordered input list before accepting its late receipt.
    const upstream =
      target.templatePending &&
      !target.referenceInput &&
      current.nodes.some((node: CanvasNode) => node.id === target.sectionId && node.templateId)
        ? canvasReferences(current, target.id)
        : [];
    const sources = upstream.length
      ? upstream.filter(
          (source) =>
            source.type === 'image' && source.assetPath && includesImageSource(target, source)
        )
      : referenceSources(target);
    const ids = attempt.sourceImageIds || (attempt.sourceImageId ? [attempt.sourceImageId] : []);
    const paths =
      attempt.sourceImagePaths || (attempt.sourceImagePath ? [attempt.sourceImagePath] : []);
    if (
      sources.length !== ids.length ||
      sources.some((source, index) => source.id !== ids[index] || source.assetPath !== paths[index])
    )
      return false;
    const snapshots =
      attempt.sourceSnapshots || (attempt.sourceSnapshot ? [attempt.sourceSnapshot] : []);
    if (
      snapshots.some(
        (snapshot: any) =>
          !isCanvasSourceCurrent(
            snapshot,
            sources.find((source) => source.id === snapshot.nodeId)
          )
      )
    )
      return false;
    if (
      JSON.stringify(referencePaths(target)) !== JSON.stringify(attempt.referenceImagePaths || [])
    )
      return false;
    if (applied) {
      if (persist) options.remember();
      delete target.templatePending;
      if (persist) {
        options.markDirty();
        options.render();
      }
      return true;
    }
    return applyAttempt(attempt, persist, true);
  }

  async function recoverVideo(attempt: any, knownList?: any[], persist = true): Promise<boolean> {
    attempts.set(attempt.id, attempt);
    const current = options.getDocument();
    if (current?.id !== attempt.canvasId || attempt.kind !== 'video') return false;
    if (attempt.status !== 'succeeded' || !attempt.resultAssetPath) {
      options.render();
      return false;
    }
    const list = knownList || (await options.store.listGeneration(current.id));
    if (options.getDocument() !== current) return false;
    const latest = list
      .filter((item: any) => item.targetNodeId === attempt.targetNodeId)
      .sort((left: any, right: any) => right.createdAt.localeCompare(left.createdAt))[0];
    const target = current.nodes.find((node: any) => node.id === attempt.targetNodeId);
    if (!target || latest?.id !== attempt.id || !['video', 'video-source'].includes(target.type))
      return false;
    if (target.generation?.attemptId === attempt.id) return true;
    if ((target.assetPath || '') !== (attempt.targetAssetPath ?? '')) return false;
    const sources = referenceSources(target);
    if (!videoAttemptMatchesSources(attempt, sources)) return false;
    if (
      JSON.stringify(referencePaths(target)) !== JSON.stringify(attempt.referenceImagePaths || [])
    )
      return false;
    if (attempt.parameters?.mode && currentVideoMode(target) !== attempt.parameters.mode)
      return false;
    // Prompt-only videos have no sources, so an absent snapshot must count as none rather than one.
    const snapshots = attempt.sourceSnapshots?.length
      ? attempt.sourceSnapshots
      : attempt.sourceSnapshot
        ? [attempt.sourceSnapshot]
        : [];
    if (
      snapshots.length !== sources.length ||
      snapshots.some(
        (snapshot: any) =>
          !snapshot ||
          !isCanvasSourceCurrent(
            snapshot,
            sources.find((source: any) => source.id === snapshot.nodeId)
          )
      )
    )
      return false;
    if (!applyAttempt(attempt, persist, Boolean(target.assetPath))) return false;
    return persist ? options.flush() : true;
  }

  function queueBlockReason(nodeId: string) {
    const state = nodeState(nodeId);
    if (!state || !['failed', 'unknown', 'timedout', 'canceled'].includes(state.status)) return;
    const latest = latestNodeAttempt(nodeId);
    if (unsentLocalVideoFailure(latest) || explicitPreExecutionRejection(latest)) return;
    return '卡片结果未确认或已失败，请先在卡片或视频历史中处理，再继续队列。';
  }
  /** Rejected parameters would fail the same way; the user must change them and send again. */
  function imageRetryAllowed(attempt: CanvasGenerationAttempt | undefined): boolean {
    return attempt?.kind === 'image' && attempt.status === 'failed' && !attempt.rejectedInput;
  }

  function nodeState(nodeId: string) {
    if (unconfirmedImages.has(options.getDocument()?.id + ':' + nodeId))
      return { status: 'unknown', canQuery: true };
    const attempt = latestNodeAttempt(nodeId);
    if (!attempt) return;
    const target = options.getDocument()?.nodes.find((item: any) => item.id === nodeId);
    if (attempt.kind === 'image' && attempt.backfill) {
      if (target?.type === 'image' && !target.assetPath && options.store.refreshGenerationResult)
        return { status: 'result-ready', canQuery: true, refreshResult: true };
      return;
    }
    // A result explicitly supplied through the canvas replaces the completed generation.
    // Keep unresolved requests visible; importing pixels must not hide an unknown charge.
    if (
      attempt.kind === 'image' &&
      attempt.status === 'succeeded' &&
      target?.assetPath &&
      target.generation?.origin === 'agent' &&
      !target.generation.attemptId
    )
      return;
    const stopped =
      attempt.kind === 'video' &&
      Boolean(attempt.localWaitCanceledAt || stoppedAttempts.has(attempt.id));
    if (
      attempt.status === 'succeeded' &&
      (attempt.kind !== 'image' || imageAttemptApplied(attempt, target)) &&
      (!stopped || target?.generation?.attemptId === attempt.id)
    )
      return;
    if (attempt.status === 'failed') {
      const current = options.getDocument();
      const target = current?.nodes.find((item: any) => item.id === nodeId);
      if (
        attempt.kind === 'video' &&
        target &&
        !videoAttemptMatchesSources(attempt, videoInputSources(current, target))
      )
        return;
      const source = current?.nodes.find((node: any) => node.id === attempt.sourceImageId);
      if (source && attempt.sourceImagePath && source.assetPath !== attempt.sourceImagePath) return;
      if (
        source &&
        attempt.sourceSnapshot &&
        !isCanvasSourceCurrent(attempt.sourceSnapshot, source)
      )
        return;
    }
    return {
      status: stopped ? 'canceled' : attempt.status,
      ...(imageRetryAllowed(attempt) ? { canRetry: true } : {}),
      canQuery:
        (attempt.kind === 'image' &&
          ['running', 'pending', 'unknown', 'succeeded'].includes(attempt.status)) ||
        (attempt.kind === 'video' &&
          Boolean(attempt.taskId) &&
          !videoTaskTiming(attempt).queryExpired &&
          (stopped ||
            ['running', 'pending', 'unknown', 'canceled', 'failed'].includes(attempt.status))),
    };
  }

  return {
    render,
    restore,
    applyCutoutAttempt(attempt, targetId, source, targetVersion) {
      if (attempt.kind !== 'image' || attempt.targetNodeId !== targetId) return;
      // The caller has just revalidated the source and any explicit replacement target.
      attempts.set(attempt.id, attempt);
      return applyCutoutResult(attempt, source, true, targetVersion);
    },
    imageSizing(nodeId: string) {
      const current = options.getDocument();
      const node = current?.nodes.find((item: CanvasNode) => item.id === nodeId);
      const attempt = attempts.get(node?.generation?.attemptId);
      if (!attempt || attempt.kind !== 'image' || attempt.canvasId !== current?.id) return;
      return {
        requestedSize: attempt.parameters?.targetSize,
        referenceImages: attempt.referenceImages,
        originalImage: attempt.originalImage,
        actual: attempt.resultImageInfo,
        warnings: attempt.warnings || [],
      };
    },
    imageTarget(node: any) {
      const attempt = attempts.get(node.generation?.attemptId);
      if (attempt?.canvasId !== options.getDocument()?.id) return;
      return attempt.parameters?.targetSize;
    },
    recoverVideo,
    creditsLabel(node: any) {
      if (!node.assetPath || !node.generation?.attemptId) return;
      const attempt = attempts.get(node.generation.attemptId);
      const credits =
        node.generation.credits ??
        (attempt?.canvasId === options.getDocument()?.id ? attempt.credits : undefined);
      return typeof credits === 'number' && Number.isFinite(credits) && credits >= 0
        ? '积分：' + credits.toLocaleString('zh-CN')
        : '积分：未返回';
    },
    imageParameters(node: any) {
      if (node?.type !== 'image') return;
      // Unsaved pill edits live only in imageSettings, so they must win over what the card stored.
      const merged: Record<string, unknown> = {
        ...node.generation?.parameters,
        ...node.generationDraft?.parameters,
        ...imageSettings.get(referenceKey(node)),
      };
      const draftModel = node.generationDraft?.parameters?.model;
      if (draftModel !== undefined) merged.model = draftModel;
      const operation = node.generationDraft?.operation || node.generation?.operation || 'generate';
      merged.assetConstraints = assetConstraintsEnabled(node, operation);
      return Object.fromEntries(
        Object.entries(merged).filter(([, value]) => value !== undefined)
      ) as CanvasGenerationDraft['parameters'];
    },
    runTemplateVideo,
    runTemplateImage,
    retryChangedImageOnce,
    hasInputDraft() {
      if (cancelReferencePick) return true;
      const current = options.getDocument();
      return Boolean(
        current &&
          [...inputBaselines.values()].some(
            (entry) =>
              entry.canvasId === current.id &&
              current.nodes.some(
                (node: any) => node.id === (entry.node.draftSourceId || entry.node.id)
              ) &&
              entry.value !== inputState(entry.node)
          )
      );
    },
    resetDraft(nodeId: string) {
      const node = options.getDocument()?.nodes.find((node: any) => node.id === nodeId);
      const canvasId = options.getDocument()?.id;
      if (canvasId) drafts.delete(canvasId + '/' + nodeId);
      if (node) {
        inputBaselines.delete(referenceKey(node));
        imageSettings.delete(referenceKey(node));
        videoSettings.delete(referenceKey(node));
        references.delete(referenceKey(node));
        removedImageSources.delete(referenceKey(node));
      }
    },
    queueBlockReason,
    failure: (nodeId: string) => imageFailures.get(nodeId) || latestNodeAttempt(nodeId)?.error,
    retryableImage(nodeId: string) {
      return retryableImages.has(nodeId);
    },
    /** Card-level retry for a failed image; same host action as the panel's retry button. */
    retryImage(nodeId: string): Promise<void> {
      const attempt = latestNodeAttempt(nodeId);
      if (!imageRetryAllowed(attempt) || inFlight.has(nodeId)) return Promise.resolve();
      return action(attempt, 'retry');
    },
    nodeState,
    canStopWaiting(nodeId: string) {
      const key = videoKey(options.getDocument()?.id, nodeId);
      return videoWaits.has(key) || imageWaits.has(key);
    },
    stopWaiting(nodeId: string) {
      const key = videoKey(options.getDocument()?.id, nodeId);
      stoppedVideos.add(key);
      videoWaits.get(key)?.();
      imageWaits.get(key)?.();
    },
    async queryNode(nodeId: string, throwOnError = false) {
      const documentState = options.getDocument();
      if (documentState?.nodes.some((node: any) => node.id === nodeId && node.type === 'image')) {
        const original = latestNodeAttempt(nodeId);
        if (original?.backfill) {
          if (!nodeState(nodeId)?.refreshResult || !options.store.refreshGenerationResult) return;
          try {
            if (!(await options.flush())) throw new Error('请先保存画布，再刷新结果。');
            const current = options.getDocument();
            const target = current?.nodes.find((node: CanvasNode) => node.id === nodeId);
            if (current?.id !== documentState.id || !target || target.assetPath) return;
            const result = await options.store.refreshGenerationResult(current.id, original.id);
            if (options.getDocument()?.id !== current.id) return;
            const live = options.getDocument().nodes.find((node: CanvasNode) => node.id === nodeId);
            if (!result.applied && live && !live.assetPath)
              options.setError('暂时无法回填原结果，卡片或参考图可能已变化。', 'warning');
          } catch (error) {
            options.setError(error instanceof Error ? error.message : String(error));
            if (throwOnError) throw error;
          }
          return;
        }

        try {
          const list = await options.store.listGeneration(documentState.id);
          if (options.getDocument() !== documentState)
            throw new Error('画布已切换，请重新 inspect。');
          for (const item of list) recordAttempt(item);
          if (unconfirmedImages.has(documentState.id + ':' + nodeId))
            throw new Error('原图片请求尚未核实，请稍后查询；不会重新生成。');
          const image = latestNodeAttempt(nodeId);
          if (!image) throw new Error('此卡片没有原图片生成记录。');
          if (image.backfill) {
            options.render();
            return;
          }
          if (recoverImage(image, list)) {
            if (!(await options.flush())) throw new Error('图片已取回，但画布保存失败，请先保存。');
          } else if (image.status !== 'succeeded') {
            throw new Error(image.error || '原图片任务尚未完成，请稍后查询；不会重新生成。');
          } else if (
            !imageAttemptApplied(
              image,
              documentState.nodes.find((node: CanvasNode) => node.id === nodeId)
            )
          ) {
            throw new Error('原图片已保存，但卡片或输入已变化，未覆盖当前内容。');
          }
          imageFailures.delete(nodeId);
          retryableImages.delete(nodeId);
          options.render();
        } catch (error) {
          options.setError(error instanceof Error ? error.message : String(error));
          if (throwOnError) throw error;
        }
        return;
      }
      if (throwOnError) {
        const current = options.getDocument();
        if (!current) throw new Error('当前没有打开的画布。');
        const list = await options.store.listGeneration(current.id);
        if (options.getDocument() !== current) throw new Error('画布已切换，请重新 inspect。');
        for (const item of list) attempts.set(item.id, item);
        if (!nodeState(nodeId)?.canQuery)
          throw new Error('此卡片没有可查询的原视频任务；任务尚未返回 ID 时请稍后再查。');
      }
      const attempt = latestNodeAttempt(nodeId);
      if (attempt?.kind === 'video' && attempt.taskId) await action(attempt, 'query', throwOnError);
    },
    /**
     * Automatic recovery for an unattended run: query the card's original task first and keep
     * a result that did arrive. A task the server still reports as pending/running is left
     * alone ('waiting'); force only ends the local wait. Unknown results remain blocked.
     * Only a confirmed remote failure or pre-execution rejection permits another submission.
     */
    async recoverForRetry(
      nodeId: string,
      force = false,
      allowChangedUnknown = false
    ): Promise<'recovered' | 'released' | 'waiting' | 'blocked' | 'unknown'> {
      const documentState = options.getDocument();
      if (!documentState) return 'released';
      const list = await options.store.listGeneration(documentState.id);
      if (options.getDocument() !== documentState) return 'released';
      for (const item of list) recordAttempt(item);
      const latest = latestNodeAttempt(nodeId);
      if (latest?.status === 'succeeded' && imageSizeBlockReason(latest)) {
        options.setError(imageSizeBlockReason(latest)!);
        return 'blocked';
      }
      // The remote image already exists; retry only the local download/import path.
      if (
        latest?.kind === 'image' &&
        latest.status === 'failed' &&
        latest.remoteStatus === 'succeeded' &&
        latest.failureStage === 'download'
      ) {
        try {
          if (!(await recoverLocalImageDownload(latest, list)).ok) {
            options.render();
            return 'blocked';
          }
        } catch {
          options.render();
          return 'blocked';
        }
        const recovered = attempts.get(latest.id);
        if (recovered?.status === 'succeeded') {
          imageFailures.delete(nodeId);
          retryableImages.delete(nodeId);
          options.render();
          return 'recovered';
        }
        options.render();
        return 'blocked';
      }
      if (latest?.status === 'succeeded' && recoverImage(latest, list) && (await options.flush())) {
        imageFailures.delete(nodeId);
        retryableImages.delete(nodeId);
        options.render();
        return 'recovered';
      }
      const live = (attempt: any) =>
        attempt.canvasId === documentState.id &&
        attempt.targetNodeId === nodeId &&
        !abandonedAttempts.has(attempt.id) &&
        ['pending', 'running'].includes(attempt.status);
      let changedUnknown = false;
      if (
        unconfirmedImages.has(documentState.id + ':' + nodeId) ||
        [...attempts.values()].some(
          (attempt) =>
            attempt.canvasId === documentState.id &&
            attempt.targetNodeId === nodeId &&
            !abandonedAttempts.has(attempt.id) &&
            !isSupersededUnknown(attempt) &&
            attempt.status === 'unknown'
        )
      ) {
        if (!allowChangedUnknown || changedUnknownRetryReason(nodeId, list)) return 'unknown';
        changedUnknown = true;
      }
      if ([...attempts.values()].some(live)) {
        if (!force) return 'waiting';
        options.setError('原图片任务仍在执行，已停止本地等待；查询原结果后再继续，不会重新提交。');
        return 'blocked';
      }
      if (
        latest &&
        !changedUnknown &&
        !explicitPreExecutionRejection(latest) &&
        latest.remoteStatus !== 'failed'
      ) {
        options.setError(
          latest.error || '原图片结果尚未确认，已暂停；核对原任务后再继续，不会自动重新提交。'
        );
        return 'blocked';
      }
      for (const attempt of attempts.values())
        if (
          attempt.canvasId === documentState.id &&
          attempt.targetNodeId === nodeId &&
          ['pending', 'running', 'unknown', 'canceled', 'failed'].includes(attempt.status)
        )
          abandonedAttempts.add(attempt.id);
      unconfirmedImages.delete(documentState.id + ':' + nodeId);
      imageFailures.delete(nodeId);
      retryableImages.delete(nodeId);
      options.render();
      return 'released';
    },
    hasUnsettledResult(nodeId: string) {
      return (
        unconfirmedImages.has(options.getDocument()?.id + ':' + nodeId) ||
        [...attempts.values()].some(
          (attempt) =>
            attempt.canvasId === options.getDocument()?.id &&
            attempt.targetNodeId === nodeId &&
            !abandonedAttempts.has(attempt.id) &&
            !isSupersededUnknown(attempt) &&
            !explicitPreExecutionRejection(attempt) &&
            attempt.kind !== 'video' &&
            ['pending', 'running', 'unknown', 'canceled'].includes(attempt.status)
        )
      );
    },
    composerViewKey() {
      return composerView;
    },
    composerSourceKey(nodeId: string) {
      const doc = options.getDocument();
      const node = doc?.nodes.find((item: CanvasNode) => item.id === nodeId);
      const original = doc && node && canvasOriginalImage(doc, node);
      if (!original) return '';
      const { width, height } = original.imageInfo || {};
      return [original.id, original.assetPath, width, height].join(':');
    },
    taskFeedback(canvasId: string) {
      const latest = new Map<
        string,
        { id: string; card: string; status: string; createdAt: string }
      >();
      for (const item of attempts.values()) {
        if (
          item.canvasId !== canvasId ||
          abandonedAttempts.has(item.id) ||
          isSupersededUnknown(item)
        )
          continue;
        const card = item.targetNodeId || item.sourceImageId;
        if (!card || (latest.get(card)?.createdAt ?? '') > item.createdAt) continue;
        const stopped = item.localWaitCanceledAt || stoppedAttempts.has(item.id);
        latest.set(card, {
          id: item.id,
          card,
          createdAt: item.createdAt,
          status: stopped ? 'canceled' : item.status,
        });
      }
      return { pending: [...inFlight], tasks: [...latest.values()] };
    },
    isNodeBusy(nodeId: string) {
      return (
        inFlight.has(nodeId) ||
        videoWaits.has(videoKey(options.getDocument()?.id, nodeId)) ||
        imageWaits.has(videoKey(options.getDocument()?.id, nodeId)) ||
        importingReferences.has(referenceKey({ id: nodeId }))
      );
    },
    get isBusy() {
      return inFlight.size > 0 || videoWaits.size > 0 || imageWaits.size > 0;
    },
  };
}
import {
  selectedUiAtlasPlan,
  uiAtlasOrderPrompt,
  uiBatchAtlasPrompt,
  uiNativeAtlasPrompt,
} from '../features/uiAssetBindings.js';
