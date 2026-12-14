/**
 * Video Generation, Query, Stop-Wait & External MCP Integration Routes for SVG Workbench Canvas.
 *
 * Supports:
 *  - Maker built-in video (`create_video_task` / `query_video_task`, Seedance 2.0 & 2.5)
 *  - External MCP video (e.g. Mivo / any external Agent via `taptap-maker svg video reserve|push`)
 *  - Local MP4 / WebM / MOV upload & playback
 */

import fs from 'node:fs';
import { callRemoteProxyTool } from '../server/mcp.js';
import {
  getRemoteProxyExecutionState,
  RemoteProxyToolCallError,
  RemoteProxyToolResultError,
} from '../server/proxyAssets.js';
import type { MakerRemoteProxyManager } from '../server/remoteProxyManager.js';
import type { SvgCanvasFiles } from './files.js';
import { SvgStoreError, type SvgVideoItem } from './model.js';
import type {
  SvgVideoMode,
  SvgVideoProviderKind,
  VideoCapabilitiesResponse,
  VideoModelCapability,
} from './videoContract.js';
import { downloadRemoteVideo } from './videoMedia.js';

const SIX_HOURS_MS = 6 * 60 * 60 * 1000;
const INITIAL_QUERY_COOLDOWN_MS = 120_000;
const POLL_INTERVAL_MS = 20_000;
const MAX_BG_POLL_MS = 15 * 60 * 1000;

const activeVideoPollers = new Map<string, { cancelled: boolean; timer?: NodeJS.Timeout }>();

const MAKER_VIDEO_MODELS: VideoModelCapability[] = [
  {
    id: '2.0',
    label: 'Seedance 2.0',
    minDurationSec: 4,
    maxDurationSec: 15,
    creditsPerSec: 200,
    resolutions: ['480p', '720p'],
    ratios: ['adaptive', '16:9', '9:16', '1:1', '4:3', '3:4', '21:9'],
    modes: ['first_frame', 'first_last_frame', 'multi_modal_reference'],
    maxReferenceImages: 9,
    requiresAdaptiveRatioForFrameModes: false,
  },
  {
    id: '2.5',
    label: 'Seedance 2.5',
    minDurationSec: 4,
    maxDurationSec: 30,
    creditsPerSec: 300,
    resolutions: ['480p', '720p'],
    ratios: ['adaptive', '16:9', '9:16', '1:1', '4:3', '3:4', '21:9'],
    modes: ['first_frame', 'first_last_frame', 'multi_modal_reference'],
    maxReferenceImages: 30,
    requiresAdaptiveRatioForFrameModes: true,
  },
];

function asObj(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
}

function strField(raw: unknown): string | undefined {
  return typeof raw === 'string' && raw.trim() ? raw.trim() : undefined;
}

function extractToolPayload(raw: unknown): Record<string, unknown> {
  const obj = asObj(raw);
  if (obj.structuredContent && typeof obj.structuredContent === 'object') {
    return asObj(obj.structuredContent);
  }
  if (Array.isArray(obj.content)) {
    for (const part of obj.content) {
      const p = asObj(part);
      if (typeof p.text === 'string') {
        try {
          const parsed = JSON.parse(p.text);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            return parsed as Record<string, unknown>;
          }
        } catch {
          /* ignore non-JSON text */
        }
      }
    }
  }
  return obj;
}

function extractVideoError(
  payload: Record<string, unknown>,
  fallback?: string
): string | undefined {
  const direct =
    strField(payload.error) ??
    strField(payload.message) ??
    strField(payload.error_message) ??
    strField(payload.detail);
  return direct ?? fallback;
}

export function svgVideoProviders(
  store: SvgCanvasFiles,
  manager: MakerRemoteProxyManager | undefined
): VideoCapabilitiesResponse {
  const hasMaker = store.mode === 'project' && Boolean(store.projectRoot) && Boolean(manager);
  return {
    maker: hasMaker
      ? {
          available: true,
          defaultModel: '2.0',
          models: MAKER_VIDEO_MODELS,
        }
      : {
          available: false,
          reason: 'Maker 内置视频生成需要在已绑定的项目模式下运行。',
          models: [],
        },
    mcp: {
      available: true,
      modes: ['text_to_video', 'first_frame', 'first_last_frame', 'multi_modal_reference'],
    },
  };
}

export interface GenerateSvgVideoInput {
  prompt: string;
  provider?: SvgVideoProviderKind;
  mode?: SvgVideoMode;
  model?: string;
  durationSec?: number;
  ratio?: string;
  resolution?: string;
  name?: string;
  referenceItemIds?: string[];
  confirmedPaid?: boolean;
  requestId?: string;
  externalSource?: string;
  expectedRevision?: number;
}

function stopBgPoller(key: string) {
  const existing = activeVideoPollers.get(key);
  if (!existing) return;
  existing.cancelled = true;
  if (existing.timer) clearTimeout(existing.timer);
  activeVideoPollers.delete(key);
}

async function settleMakerVideoResult(
  store: SvgCanvasFiles,
  canvasId: string,
  itemId: string,
  attemptId: string | undefined,
  rawResult: unknown,
  recoverStoppedRevision?: number
): Promise<{ settled: boolean; pending: boolean; taskId?: string; nextQueryAt?: string }> {
  const payload = extractToolPayload(rawResult);
  const execState = getRemoteProxyExecutionState(rawResult);
  const taskId = strField(payload.task_id);
  const status = strField(payload.status)?.toLowerCase();
  const credits =
    typeof payload.credits === 'number' && Number.isFinite(payload.credits)
      ? payload.credits
      : undefined;

  if (execState === 'unknown') {
    await store.failVideo(
      canvasId,
      itemId,
      extractVideoError(payload, '远端视频响应状态未知，请勿重复提交，先查询原任务。')!,
      {
        attemptId,
        taskId,
        executionState: 'unknown',
        allowLocked: true,
      }
    );
    return { settled: true, pending: false, taskId };
  }

  if (status === 'failed' || status === 'canceled' || status === 'cancelled') {
    await store.failVideo(canvasId, itemId, extractVideoError(payload, '远端视频任务执行失败。')!, {
      attemptId,
      taskId,
      remoteStatus: 'failed',
      executionState: 'failed',
      allowLocked: true,
    });
    return { settled: true, pending: false, taskId };
  }

  if (status === 'succeeded' || status === 'completed') {
    // Remember the task even if the download fails, and skip automatic delivery after stop.
    if (taskId && recoverStoppedRevision === undefined) {
      const saved = await store.updateVideoGeneration(canvasId, itemId, { attemptId, taskId });
      if (
        saved.item.status === 'stopped' ||
        saved.item.generation?.stopWaiting ||
        saved.item.generation?.attemptId !== attemptId
      ) {
        return { settled: true, pending: false, taskId };
      }
    }
    const localPath = strField(payload.localPath);
    const remoteUrl = strField(payload.video_url) ?? strField(payload.url);
    if (localPath && localPath.startsWith('assets/video/')) {
      const absFile = store.resolveProjectVideoPath(localPath);
      const bytes = fs.readFileSync(absFile);
      await store.pushVideo(canvasId, {
        itemId,
        attemptId,
        taskId,
        recoverStoppedRevision,
        bytes,
        allowLocked: true,
      });
      return { settled: true, pending: false, taskId };
    }
    if (remoteUrl) {
      const downloaded = await downloadRemoteVideo(remoteUrl);
      await store.pushVideo(canvasId, {
        itemId,
        attemptId,
        taskId,
        recoverStoppedRevision,
        bytes: downloaded.bytes,
        mimeType: downloaded.mimeType,
        allowLocked: true,
      });
      return { settled: true, pending: false, taskId };
    }
    await store.updateVideoGeneration(canvasId, itemId, {
      attemptId,
      ...(taskId ? { taskId } : {}),
      remoteStatus: 'succeeded',
      executionState: 'succeeded',
      deliveryState: 'failed',
      recoverable: true,
      ...(credits !== undefined ? { credits } : {}),
      error: '远端视频已生成，但本地未拉取到文件；请点击查询原任务重新取回，切勿重投。',
      status: 'failed',
      allowLocked: true,
    });
    return { settled: true, pending: false, taskId };
  }

  const nextQueryAt = new Date(Date.now() + INITIAL_QUERY_COOLDOWN_MS).toISOString();
  const updated = await store.updateVideoGeneration(canvasId, itemId, {
    attemptId,
    ...(taskId ? { taskId } : {}),
    ...(credits !== undefined ? { credits } : {}),
    remoteStatus: 'pending',
    executionState: 'pending',
    nextQueryAt,
    status: 'generating',
    allowLocked: true,
  });
  if (
    updated.item.status === 'stopped' ||
    updated.item.generation?.stopWaiting ||
    updated.item.generation?.attemptId !== attemptId
  ) {
    return { settled: true, pending: false, taskId };
  }
  return { settled: false, pending: true, taskId, nextQueryAt };
}

function scheduleMakerVideoPoll(
  store: SvgCanvasFiles,
  canvasId: string,
  itemId: string,
  taskId: string,
  attemptId: string | undefined,
  manager: MakerRemoteProxyManager,
  delayMs: number,
  startedAtMs: number
) {
  const key = `${canvasId}:${itemId}`;
  stopBgPoller(key);
  const state = { cancelled: false } as { cancelled: boolean; timer?: NodeJS.Timeout };
  activeVideoPollers.set(key, state);

  state.timer = setTimeout(() => {
    void (async () => {
      if (state.cancelled) return;
      if (Date.now() - startedAtMs > MAX_BG_POLL_MS) {
        stopBgPoller(key);
        return;
      }
      try {
        const doc = await store.get(canvasId, { refreshSvgMeta: false });
        const item = doc.items?.find((e) => e.id === itemId);
        if (
          item?.type !== 'video' ||
          item.status === 'ready' ||
          item.status === 'stopped' ||
          item.generation?.stopWaiting
        ) {
          stopBgPoller(key);
          return;
        }
        const raw = await callRemoteProxyTool({
          targetDir: store.projectRoot!,
          name: 'query_video_task',
          manager,
          args: { task_id: taskId, suppress_preview_links: true },
        });
        if (state.cancelled) return;
        const settled = await settleMakerVideoResult(store, canvasId, itemId, attemptId, raw);
        if (!settled.settled && settled.pending && !state.cancelled) {
          scheduleMakerVideoPoll(
            store,
            canvasId,
            itemId,
            taskId,
            attemptId,
            manager,
            POLL_INTERVAL_MS,
            startedAtMs
          );
        } else {
          stopBgPoller(key);
        }
      } catch (err) {
        if (state.cancelled) return;
        const msg = err instanceof Error ? err.message : String(err);
        await store
          .updateVideoGeneration(canvasId, itemId, {
            attemptId,
            error: `后台查询暂未完成：${msg}（可稍后手动点击查询原任务）`,
            allowLocked: true,
          })
          .catch(() => {
            /* ignore */
          });
        stopBgPoller(key);
      }
    })();
  }, delayMs);
}

export async function generateSvgCanvasVideo(
  store: SvgCanvasFiles,
  canvasId: string,
  input: GenerateSvgVideoInput,
  manager: MakerRemoteProxyManager | undefined,
  trackOperation?: <T>(promise: Promise<T>) => Promise<T>
) {
  const prompt = (input.prompt ?? '').trim();
  if (!prompt) {
    throw new SvgStoreError('请输入视频画面与动作描述。', 400, 'INVALID_ARGS');
  }
  const provider: SvgVideoProviderKind = input.provider ?? 'maker';
  const refIds = Array.isArray(input.referenceItemIds)
    ? input.referenceItemIds.filter(
        (id): id is string => typeof id === 'string' && Boolean(id.trim())
      )
    : [];
  const mode: SvgVideoMode =
    input.mode ??
    (refIds.length === 0
      ? 'text_to_video'
      : refIds.length === 1
        ? 'first_frame'
        : refIds.length === 2
          ? 'first_last_frame'
          : 'multi_modal_reference');

  const durationSec = Math.round(Number(input.durationSec ?? 4));
  const ratio = (input.ratio || 'adaptive').trim();
  const resolution = input.resolution?.trim() || '720p';

  // External MCP (Mivo / external Agent) todo slot: zero paid calls, instant 201!
  if (provider === 'mcp') {
    const reserved = await store.reserveVideo(canvasId, {
      name: input.name || prompt.slice(0, 24),
      prompt,
      provider: 'mcp',
      mode,
      durationSec: Math.max(1, Math.min(60, durationSec || 4)),
      ratio,
      resolution,
      referenceItemIds: refIds,
      externalSource: input.externalSource || 'mcp',
      expectedRevision: input.expectedRevision,
    });
    return {
      statusCode: 201 as const,
      canvas: reserved.document,
      item: reserved.item,
    };
  }

  if (provider !== 'maker') {
    throw new SvgStoreError('不支持的视频生成渠道。', 400, 'INVALID_PROVIDER');
  }
  if (store.mode !== 'project' || !store.projectRoot || !manager) {
    throw new SvgStoreError(
      'Maker 内置视频生成需要在已绑定项目的控制台模式下使用；或切换为外部 MCP（如 Mivo）待办模式。',
      400,
      'PROVIDER_UNAVAILABLE'
    );
  }
  if (mode === 'text_to_video') {
    throw new SvgStoreError(
      'Maker 内置视频（Seedance）当前需要至少 1 张首帧/参考图；纯文生视频请切到「外部 MCP（Mivo）」或先选一张画布图片作为首帧。',
      400,
      'MODE_REQUIRES_REFERENCE'
    );
  }

  const model = input.model === '2.5' ? '2.5' : '2.0';
  const modelMeta = MAKER_VIDEO_MODELS.find((m) => m.id === model)!;
  if (
    !Number.isInteger(durationSec) ||
    durationSec < modelMeta.minDurationSec ||
    durationSec > modelMeta.maxDurationSec
  ) {
    throw new SvgStoreError(
      `Seedance ${model} 视频时长须在 ${modelMeta.minDurationSec}–${modelMeta.maxDurationSec} 秒之间。`,
      400,
      'INVALID_ARGS'
    );
  }
  if (!modelMeta.resolutions.includes(resolution)) {
    throw new SvgStoreError('视频分辨率仅支持 480p 或 720p。', 400, 'INVALID_ARGS');
  }
  const effectiveRatio =
    model === '2.5' && (mode === 'first_frame' || mode === 'first_last_frame') ? 'adaptive' : ratio;
  if (!modelMeta.ratios.includes(effectiveRatio)) {
    throw new SvgStoreError('视频画幅比例无效。', 400, 'INVALID_ARGS');
  }
  if (mode === 'first_frame' && refIds.length !== 1) {
    throw new SvgStoreError('首帧图生视频模式需要且仅需要 1 张画布图片。', 400, 'INVALID_ARGS');
  }
  if (mode === 'first_last_frame' && refIds.length !== 2) {
    throw new SvgStoreError(
      '首尾帧视频模式需要 2 张画布图片（顺序为首帧、尾帧）。',
      400,
      'INVALID_ARGS'
    );
  }
  if (
    mode === 'multi_modal_reference' &&
    (refIds.length < 1 || refIds.length > modelMeta.maxReferenceImages)
  ) {
    throw new SvgStoreError(
      `多图参考模式需要 1–${modelMeta.maxReferenceImages} 张画布图片。`,
      400,
      'INVALID_ARGS'
    );
  }
  if (input.confirmedPaid !== true) {
    const estimated = durationSec * modelMeta.creditsPerSec;
    throw new SvgStoreError(
      `提交 Maker 视频生成预计消耗 ${estimated} 积分，请先勾选确认扣费。`,
      400,
      'CONFIRMATION_REQUIRED'
    );
  }

  // Snapshot all referenced images up front before creating the card
  const snapped = await store.snapshotImageReferences(canvasId, refIds);
  const imagesArg = snapped.map((ref, idx) => ({
    url: `data:${ref.mimeType};base64,${ref.content.toString('base64')}`,
    role:
      mode === 'first_frame'
        ? 'first_frame'
        : mode === 'first_last_frame'
          ? idx === 0
            ? 'first_frame'
            : 'last_frame'
          : 'reference_image',
  }));

  const reserved = await store.reserveVideo(canvasId, {
    name: input.name || prompt.slice(0, 24),
    prompt,
    provider: 'maker',
    mode,
    model,
    durationSec,
    ratio: effectiveRatio,
    resolution,
    referenceItemIds: refIds,
    requestId: input.requestId,
    expectedRevision: input.expectedRevision,
  });

  if (reserved.reused) {
    return { statusCode: 202 as const, canvas: reserved.document, item: reserved.item };
  }
  const itemId = reserved.item.id;
  const attemptId = reserved.item.generation?.attemptId;
  const startedAtMs = Date.now();
  const estimatedCredits = durationSec * modelMeta.creditsPerSec;

  // Run submission asynchronously so HTTP returns 202 immediately and never blocks UI
  const bg = (async () => {
    try {
      const raw = await callRemoteProxyTool({
        targetDir: store.projectRoot!,
        name: 'create_video_task',
        manager,
        retryExpiredAuth: false,
        args: {
          mode,
          prompt,
          images: imagesArg,
          duration: durationSec,
          ratio: effectiveRatio,
          model,
          resolution,
          ...(estimatedCredits > 1000 ? { user_confirmed: true } : {}),
          return_last_frame: false,
        },
      });
      const res = await settleMakerVideoResult(store, canvasId, itemId, attemptId, raw);
      if (!res.settled && res.pending && res.taskId) {
        scheduleMakerVideoPoll(
          store,
          canvasId,
          itemId,
          res.taskId,
          attemptId,
          manager,
          INITIAL_QUERY_COOLDOWN_MS,
          startedAtMs
        );
      }
    } catch (error) {
      if (error instanceof RemoteProxyToolResultError) {
        await settleMakerVideoResult(store, canvasId, itemId, attemptId, error.result).catch(() => {
          /* ignore */
        });
        return;
      }
      const execState =
        error instanceof RemoteProxyToolCallError && error.executionState === 'unknown'
          ? 'unknown'
          : 'failed';
      const message = error instanceof Error ? error.message : String(error);
      await store
        .failVideo(canvasId, itemId, message, {
          attemptId,
          executionState: execState,
          allowLocked: true,
        })
        .catch(() => {
          /* ignore */
        });
    }
  })();

  if (trackOperation) void trackOperation(bg).catch(() => {});
  else void bg.catch(() => {});

  return {
    statusCode: 202 as const,
    canvas: reserved.document,
    item: reserved.item,
  };
}

export async function querySvgCanvasVideo(
  store: SvgCanvasFiles,
  canvasId: string,
  itemId: string,
  manager: MakerRemoteProxyManager | undefined
) {
  if (store.mode !== 'project' || !store.projectRoot || !manager) {
    throw new SvgStoreError(
      '当前不在项目模式，无法查询 Maker 远端视频任务。',
      400,
      'PROVIDER_UNAVAILABLE'
    );
  }
  const doc = await store.get(canvasId, { refreshSvgMeta: false });
  const item = doc.items?.find((e) => e.id === itemId);
  if (item?.type !== 'video') {
    throw new SvgStoreError('目标视频卡不存在。', 404, 'NOT_FOUND');
  }
  const gen = item.generation;
  if (!gen?.taskId) {
    throw new SvgStoreError('此视频卡没有可查询的远端 taskId。', 400, 'NO_TASK_ID');
  }
  const startedMs = gen.startedAt ? Date.parse(gen.startedAt) : 0;
  if (startedMs > 0 && Date.now() - startedMs > SIX_HOURS_MS) {
    throw new SvgStoreError('已超过提交后 6 小时查询有效期。', 410, 'QUERY_EXPIRED');
  }
  if (
    gen.nextQueryAt &&
    Date.parse(gen.nextQueryAt) > Date.now() &&
    gen.remoteStatus === 'pending'
  ) {
    const waitSec = Math.ceil((Date.parse(gen.nextQueryAt) - Date.now()) / 1000);
    throw new SvgStoreError(
      `首次查询需等待冷却期，请在 ${waitSec} 秒后再查询原任务。`,
      429,
      'QUERY_COOLDOWN'
    );
  }
  const raw = await callRemoteProxyTool({
    targetDir: store.projectRoot,
    name: 'query_video_task',
    manager,
    args: { task_id: gen.taskId, suppress_preview_links: true },
  });
  if (gen.paidAttemptId && item.status === 'ready') {
    const payload = extractToolPayload(raw);
    const status = strField(payload.status)?.toLowerCase();
    if (
      getRemoteProxyExecutionState(raw) === 'unknown' ||
      (status !== 'succeeded' && status !== 'completed') ||
      !(payload.localPath || payload.video_url || payload.url)
    ) {
      throw new SvgStoreError(
        extractVideoError(payload, '原任务暂无可取回的视频，已保留手动上传的文件。')!,
        409,
        'VIDEO_NOT_AVAILABLE'
      );
    }
  }
  await settleMakerVideoResult(
    store,
    canvasId,
    itemId,
    gen.attemptId,
    raw,
    gen.stopWaiting || item.status === 'stopped' ? item.mutationRevision : undefined
  );
  const updated = await store.get(canvasId, { refreshSvgMeta: false });
  const updatedItem = updated.items?.find(
    (e): e is SvgVideoItem => e.id === itemId && e.type === 'video'
  );
  return { canvas: updated, item: updatedItem };
}

export async function stopSvgCanvasVideoWait(
  store: SvgCanvasFiles,
  canvasId: string,
  itemId: string,
  options: { attemptId?: string; expectedRevision?: number } = {}
) {
  stopBgPoller(`${canvasId}:${itemId}`);
  const result = await store.cancelVideo(canvasId, itemId, options);
  return { canvas: result.document, item: 'item' in result ? result.item : undefined };
}
