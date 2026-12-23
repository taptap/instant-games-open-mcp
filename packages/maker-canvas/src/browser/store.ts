import type { CanvasHostCapabilities } from './capabilities.js';
import type { CanvasPlatform } from '../contracts/platform.js';
import type { CanvasImageModels, CanvasUiDeliveryStatus } from '../contracts.js';
import type {
  CanvasAudioSegment,
  CanvasCreateTemplate,
  CanvasDocument,
  CanvasSummary,
  CanvasGenerationAttempt,
  CanvasModelAttempt,
  CanvasModelSettings,
  CanvasVideoHistory,
  CanvasRecognitionAttempt as RecognitionAttempt,
  CanvasTemplatePage,
  CanvasWorkflowTemplate,
  CanvasTemplateCoverAnimation,
} from '../contracts.js';

export type CanvasAudioJobOperation = 'text_sfx' | 'image_sfx' | 'separate' | 'text_music';

export interface CanvasAudioJobInput {
  requestId: string;
  operation: CanvasAudioJobOperation;
  sourceNodeId?: string;
  prompt?: string;
  imageAssetPath?: string;
  audioAssetPath?: string;
  /** Required by text_music; always false together with imageAssetPath. */
  instrumental?: boolean;
  /** Sound effects only: approximate target length in seconds. */
  durationSeconds?: number;
  /** Sound effects only: asks for a start and end that suit looping. */
  loop?: boolean;
}

export interface CanvasAudioJobTask extends CanvasAudioJobInput {
  id: string;
  canvasId: string;
  status: 'running' | 'succeeded' | 'failed' | 'unknown';
  assets: Array<{
    path: string;
    mimeType: string;
    size: number;
    outputKey: string;
    label?: string;
  }>;
  failedTracks?: number;
  credits?: number;
  errorCode?: string | null;
}

export interface CanvasAudioJobs {
  /** `true` means sound effects and separation; a list names every supported operation. */
  capabilities(): Promise<boolean | readonly CanvasAudioJobOperation[]>;
  /** Before dispatch, reject with operationNotStarted: true and a user-facing message. */
  submit(
    canvasId: string,
    input: CanvasAudioJobInput,
    signal?: AbortSignal
  ): Promise<CanvasAudioJobTask>;
  get(canvasId: string, taskId: string, signal?: AbortSignal): Promise<CanvasAudioJobTask>;
  /** Latest tasks first. With requestId, looks up that submission however old it is. */
  list(canvasId: string, signal?: AbortSignal, requestId?: string): Promise<CanvasAudioJobTask[]>;
}

export interface CanvasTemplateStore {
  exportTemplate?(id: string, revision: number): Promise<Blob>;
  importTemplate?(zip: Blob): Promise<CanvasWorkflowTemplate>;
  skillUrl?(name: string): string;
  getPreviewImage?(
    id: string,
    revision: number,
    nodeId: string,
    signal?: AbortSignal,
    itemIndex?: number
  ): Promise<Blob>;
  modelPreviewUrl?(id: string, revision: number): string;
  previewMediaUrl?(id: string, revision: number, nodeId: string, field?: 'avatar'): string;
  mediaUrl?(assetPath: string): string;
  /** `category` limits user templates to one library filter; hosts that ignore it list them all. */
  listTemplatePage(page: number, query: string, category?: string): Promise<CanvasTemplatePage>;
  getTemplate(id: string): Promise<CanvasWorkflowTemplate>;
  getCover(
    id: string,
    revision: number,
    signal?: AbortSignal,
    slot?: number
  ): Promise<{ blob: Blob; source: boolean; animation?: CanvasTemplateCoverAnimation }>;
  saveCover(
    id: string,
    revision: number,
    blob: Blob,
    signal?: AbortSignal,
    slot?: number
  ): Promise<void>;
  saveTemplate(template: CanvasWorkflowTemplate): Promise<CanvasWorkflowTemplate>;
  deleteTemplate(id: string, revision: number): Promise<void>;
  prepareTemplate?(id: string, canvasId: string): Promise<CanvasWorkflowTemplate>;
}

/**
 * Storage and service contract supplied by each canvas host.
 *
 * Members are grouped by platform ownership (`@platform both`, `@platform web`, `@platform local`)
 * so both Local and Web agents can identify required shared methods vs single-platform optional APIs.
 */
export interface CanvasDocumentStore {
  // ---------------------------------------------------------------------------
  // Shared platform identity, storage & core services (@platform both)
  // ---------------------------------------------------------------------------

  /** @platform both Explicitly declare `'local'` or `'web'`; drives platform feature gating. */
  platform?: CanvasPlatform;
  /** @platform both */
  capabilities?: CanvasHostCapabilities;
  /** @platform both */
  templates?: CanvasTemplateStore;
  /** @platform both */
  list(): Promise<CanvasSummary[]>;
  /** @platform both */
  load(canvasId: string): Promise<CanvasDocument>;
  /** @platform both */
  create(title?: string, template?: CanvasCreateTemplate): Promise<CanvasDocument>;
  /** @platform both */
  save(
    document: CanvasDocument & { overwrite?: boolean; baseLayout?: string }
  ): Promise<CanvasDocument>;
  /** @platform both */
  importImage(
    canvasId: string,
    bytes: ArrayBuffer,
    contentType: string,
    purpose?: 'resource'
  ): Promise<{ relativePath: string }>;
  /** @platform both */
  importVideo(canvasId: string, file: Blob, contentType: string): Promise<{ relativePath: string }>;
  /** @platform both */
  mediaUrl(assetPath: string): string;
  /** @platform both Optional display-only URL; may relocate missing images without changing document references. */
  previewMediaUrl?(assetPath: string): string;
  /** @platform both Refresh content identities and the media URLs used for the same bytes. */
  mediaVersions?(paths: string[]): Promise<Record<string, string>>;
  /** @platform both */
  imageInfo?(assetPath: string): Promise<{ width: number; height: number } | undefined>;
  /** @platform both */
  getActiveCanvasId(): Promise<string | undefined>;
  /** @platform both */
  setActiveCanvasId(canvasId: string): Promise<void>;
  /** @platform both */
  modelSettings?(): Promise<CanvasModelSettings>;
  /** @platform both */
  imageModels?(tool: 'generate_image' | 'edit_image'): Promise<CanvasImageModels>;
  /** @platform both */
  recognitionModels?(): Promise<
    Array<{ id: string; model: string; source?: 'local' | 'server' | 'custom' | 'chatgpt-web' }>
  >;
  /** @platform both */
  recognizeUi?(
    canvasId: string,
    input: {
      id: string;
      nodeId: string;
      model: string;
      revision: number;
      width: number;
      height: number;
      allowPaid: boolean;
      recover?: boolean;
    }
  ): Promise<RecognitionAttempt>;
  /** @platform both */
  recognitionStatus?(canvasId: string, id: string): Promise<RecognitionAttempt>;
  /** @platform both */
  modelPreviewUrl?(canvasId: string, nodeId: string): string;
  /** @platform both */
  listModels?(canvasId: string): Promise<CanvasModelAttempt[]>;
  /** @platform both */
  exportModel?(canvasId: string, nodeId: string): Promise<Blob>;
  /** @platform both */
  modelAction?(
    canvasId: string,
    input: {
      nodeId: string;
      action: 'start' | 'query' | 'confirm';
      revision?: number;
      reviewId?: string;
    },
    signal?: AbortSignal
  ): Promise<CanvasModelAttempt>;
  /** @platform both */
  videoHistory?(offset?: number, limit?: number): Promise<CanvasVideoHistory>;
  /** @platform both */
  listGeneration(canvasId: string): Promise<CanvasGenerationAttempt[]>;
  /** @platform both */
  generateImage(
    canvasId: string,
    input: {
      prompt: string;
      cutoutColor?: '#FF00FF' | '#00FF00' | 'transparent';
      name?: string;
      /** Provider from imageModels(); model is omitted for "auto" (host default) and custom APIs. */
      provider?: CanvasImageModels['provider'];
      model?: string;
      resolution?: string;
      targetSize?: string;
      aspectRatio?: string;
      operation?: 'generate' | 'variant' | 'outpaint';
      sourceImagePath?: string;
      sourceImageId?: string;
      sourceImagePaths?: string[];
      sourceImageIds?: string[];
      referenceImagePaths?: string[];
      /** @platform web Rasterized inputs; source paths still identify the editable image nodes. */
      referenceSnapshotPaths?: string[];
      targetNodeId?: string;
      /** Persist with the attempt and compare before backfilling a reused GPT cutout target. */
      cutoutTargetVersion?: string;
      /** Base64 PNG of a non-PNG design, sent inline for art-text prelayout only. */
      designPng?: string;
    },
    signal?: AbortSignal
  ): Promise<CanvasGenerationAttempt>;
  /** @platform both */
  createVideo(
    canvasId: string,
    input: {
      prompt: string;
      /** Absent for mode 'text_to_video', which sends no image fields at all. */
      sourceImagePath?: string;
      sourceImageId?: string;
      sourceImageIds?: string[];
      sourceImagePaths?: string[];
      referenceImagePaths?: string[];
      mode?: 'text_to_video' | 'first_frame' | 'first_last_frame' | 'multi_modal_reference';
      targetNodeId?: string;
      duration?: number;
      model?: string;
      resolution?: string;
      ratio?: string;
      userConfirmed?: boolean;
    },
    signal?: AbortSignal
  ): Promise<CanvasGenerationAttempt>;
  /** @platform both */
  refreshGenerationResult?(canvasId: string, attemptId: string): Promise<{ applied: boolean }>;
  generationAction(
    canvasId: string,
    attemptId: string,
    action: 'query' | 'retry' | 'cancel',
    signal?: AbortSignal
  ): Promise<CanvasGenerationAttempt>;

  // ---------------------------------------------------------------------------
  // Web-only mirror & async media preparation (@platform web)
  // ---------------------------------------------------------------------------

  /** @platform web Read published UI-split manifest used by `CANVAS_FEATURE_PLATFORMS.uiSplit`. */
  readUiSplitProgress?(name: string): Promise<unknown>;
  /**
   * @platform web
   * Optional: fetches media bytes so mediaUrl(path) can serve them (`refresh` re-reads changed
   * bytes). Rejects when the file is missing or not readable. The sprite mirror calls it for
   * `.build/sprite-gen/...`, `assets/sprites/...` and Agent candidate paths before showing a card.
   * If a timeout is supplied, abort the underlying request on expiry.
   */
  prepareMedia?(path: string, refresh?: boolean, timeoutMs?: number): Promise<void>;
  /**
   * @platform web
   * Optional, read-only: parsed JSON of a workspace-relative project file. Rejects with an Error
   * whose `status` is 404 when the file does not exist. Used by features.spriteGen for
   * `.build/sprite-gen/<name>/_progress.json`, `assets/sprites/<name>/sprite.json` and
   * `assets/sprites/<name>/<animId>/spritesheet.json`; the page never writes those trees.
   */
  readProjectJson?(path: string): Promise<unknown>;

  // ---------------------------------------------------------------------------
  // Local-only project UI delivery & workspace helpers (@platform local)
  // ---------------------------------------------------------------------------

  /** @platform web Project audio card references. Omit to use the audioFormats extension check. */
  isImportedMediaPath?(path: string, kind: 'audio'): boolean;
  /** @platform web Audio upload extensions accepted by this host. Defaults to MP3 and OGG. */
  audioFormats?: readonly ('mp3' | 'ogg' | 'wav' | 'm4a')[];
  /** @platform both Import an audio asset and read its waveform. */
  importAudio?(
    canvasId: string,
    file: Blob,
    contentType: string
  ): Promise<{
    relativePath: string;
    duration?: number;
    sampleRate?: number;
    lufs?: number;
    probeWarning?: string;
    peaks?: number[];
    segments?: CanvasAudioSegment[];
  }>;
  /** @platform web Enable project export as one new file per selected track via the 'export' action. */
  audioExport?: boolean;
  /** @platform web Optional paid audio tasks. The host owns transport and authorization. */
  audioJobs?: CanvasAudioJobs;
  /**
   * @platform both
   * Web supports 'probe' with { assetPath } and, when audioExport is enabled, 'export'
   * with { items: [{ nodeId, assetPath, title, category, edit }], normalizeLufs: false }.
   * The host saves each track to a new project path, preserves its source, and returns
   * { exported: [{ title, relativePath, sidecars: [] }] }. The relativePath identifies
   * the actual saved file. Hosts can include paths in an Error when a batch partly fails.
   */
  audioAction?<T = unknown>(
    canvasId: string,
    action: string,
    payload?: Record<string, unknown>,
    signal?: AbortSignal
  ): Promise<T>;
  /** @platform local Local UI delivery for a 015 resource bundle. Hosts without project files omit these. */
  uiDelivery?(canvasId: string, nodeId: string): Promise<CanvasUiDeliveryStatus>;
  /** @platform local Explicit user action: import, assemble, generate meta and check one archive version. */
  assembleUi?(
    canvasId: string,
    nodeId: string,
    newVersion?: boolean,
    /** Base64 PNG of a JPEG/WebP design, sent inline for the editor reference only. */
    designPng?: string,
    /** 'cli' when a CLI run drives this assembly; recorded on the delivery. */
    source?: 'canvas' | 'cli'
  ): Promise<CanvasUiDeliveryStatus>;
  /** @platform local Prepare the shared Maker Python environment needed by resource meta generation. */
  setupPython?(): Promise<{ ready: boolean; message?: string }>;
  /** @platform local Open a local project `.ui.json` file in the local UI editor. */
  uiEditorUrl?(file: string): string;
}

export interface CanvasStoreResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}

export async function dispatchCanvasStoreRequest(
  store: CanvasDocumentStore,
  requestPath: string,
  options?: RequestInit
): Promise<CanvasStoreResponse> {
  const success = (value: unknown, status = 200): CanvasStoreResponse => ({
    ok: true,
    status,
    json: async () => value,
  });
  const failure = (caught: unknown): CanvasStoreResponse => {
    const error = caught as Error & { status?: number };
    return { ok: false, status: error.status || 400, json: async () => ({ error: error.message }) };
  };
  try {
    const method = options?.method || 'GET';
    if (requestPath === '/canvases' && method === 'GET') return success(await store.list());
    if (requestPath === '/canvases' && method === 'POST') {
      const body = JSON.parse(String(options?.body || '{}')) as {
        title?: string;
        template?: CanvasCreateTemplate;
      };
      return success(await store.create(body.title, body.template), 201);
    }
    if (requestPath === '/canvases/active' && method === 'GET') {
      return success({ canvasId: await store.getActiveCanvasId() });
    }
    if (requestPath === '/canvases/active' && method === 'PUT') {
      const body = JSON.parse(String(options?.body || '{}')) as { canvasId?: string };
      if (body.canvasId) await store.setActiveCanvasId(body.canvasId);
      return success({ ok: true });
    }
    const match = requestPath.match(
      new RegExp('^/canvases/([0-9a-f-]{36})(/images|/resource-images|/videos)?$', 'i')
    );
    if (!match) throw Object.assign(new Error('Not found.'), { status: 404 });
    if (['/images', '/resource-images'].includes(match[2]) && method === 'POST') {
      if (!(options?.body instanceof ArrayBuffer)) throw new Error('图片内容无效。');
      const contentType = new Headers(options?.headers).get('content-type') || '';
      return success(
        await store.importImage(
          match[1],
          options.body,
          contentType,
          match[2] === '/resource-images' ? 'resource' : undefined
        ),
        201
      );
    }
    if (match[2] === '/videos' && method === 'POST') {
      if (!(options?.body instanceof Blob)) throw new Error('视频内容无效。');
      const contentType = new Headers(options?.headers).get('content-type') || options.body.type;
      return success(await store.importVideo(match[1], options.body, contentType), 201);
    }
    if (!match[2] && method === 'GET') return success(await store.load(match[1]));
    if (!match[2] && method === 'PUT') {
      return success(await store.save(JSON.parse(String(options?.body || '{}')) as CanvasDocument));
    }
    throw Object.assign(new Error('Not found.'), { status: 404 });
  } catch (caught) {
    return failure(caught);
  }
}
