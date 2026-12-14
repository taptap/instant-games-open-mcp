/**
 * Context-aware Right Inspector panel for Image Cards (`SvgImageItem`).
 *
 * Covers:
 *  - Durable task state, stop-wait,原结果恢复 (recover), unknown-state warning & slot draft reopen
 *  - Direct Replace Image (undo-safe), Crop, Outpaint triggers
 *  - Live 60fps Non-Destructive Adjustments (opacity, color, flip, rotate, backdrop)
 *  - Local Cutout with Edge-Connected vs Global Color Key mode + tolerance
 *  - Lossless Original Download + Explicit Spec Export (PNG/JPG, Original vs 2048px, with opacity)
 */

import type {
  SvgImageDeliveryState,
  SvgImageExecutionState,
  SvgImageOperation,
  SvgImageProviderKind,
  SvgImageRegionMask,
  SvgImageSlotDraft,
} from '../imageContract.js';
import type { SvgCanvasDocument, SvgImageItem } from '../model.js';
import { apiJson, showToast } from './api.js';
import { markLayoutEdited, mergeServerCanvasResponse, queueSave } from './canvasPersistence.js';
import { pushUndoSnapshot } from './canvasSelection.js';
import { getCanvasPreference } from './canvasSettings.js';
import { createCardTypeBadge } from './cardRegistry.js';
import { world } from './editorDom.js';
import { apiBase, setSingleSelection, state } from './editorState.js';
import { renderAll, syncSelectionDom } from './editorView.js';
import { canvasImageUrl } from './imageCard.js';
import { openImageCropModal, openImageOutpaintModal } from './imageCropOutpaint.js';
import { openImageGenModal } from './imageGenModal.js';
import {
  createStableRequestId,
  getCachedJobForItem,
  listCanvasImageJobs,
  refreshCanvasAndJobs,
  replaceCanvasImageItem,
  stopCanvasImageJobWait,
  triggerRecoverJobToast,
  watchCanvasImageJobs,
} from './imageJobsClient.js';
import { openImageMaskEditorModal } from './imageMaskEditor.js';
import {
  applyImageVisualAdjustments,
  bakeImageCardToBlob,
  bakeImageCardToPngBase64,
  type ImageAdjustmentParams,
} from './imageProcessEngine.js';

export type ExtendedImageItem = SvgImageItem & {
  status?: 'ready' | 'generating' | 'failed' | 'stopped';
  adjustments?: ImageAdjustmentParams;
  slotDraft?: SvgImageSlotDraft;
  generation?: {
    prompt?: string;
    negativePrompt?: string;
    provider?: SvgImageProviderKind;
    model?: string;
    aspectRatio?: string;
    quality?: string;
    operation?: SvgImageOperation;
    sourceItemId?: string;
    agentId?: string;
    maskBbox?: { x: number; y: number; width: number; height: number };
    regionMask?: SvgImageRegionMask;
    error?: string;
    attemptId?: string;
    jobId?: string;
    requestId?: string;
    batchId?: string;
    batchIndex?: number;
    batchSize?: number;
    executionState?: SvgImageExecutionState;
    deliveryState?: SvgImageDeliveryState;
    recoverable?: boolean;
    stopWaiting?: boolean;
  };
};

export function selectedImageItem(): ExtendedImageItem | null {
  if (!state.doc || !state.selectedId) return null;
  const item = (state.doc.items || []).find((i) => i.id === state.selectedId);
  return item?.type === 'image' ? (item as ExtendedImageItem) : null;
}

function defaultAdjustments(): Required<ImageAdjustmentParams> {
  return {
    brightness: 100,
    contrast: 100,
    saturate: 100,
    hueRotate: 0,
    flipX: false,
    flipY: false,
    rotateDeg: 0,
    backdrop: 'none',
  };
}

function readAdjustments(item: ExtendedImageItem): Required<ImageAdjustmentParams> {
  const merged = { ...defaultAdjustments(), ...(item.adjustments || {}) };
  if (merged.hueRotate > 180) merged.hueRotate = merged.hueRotate - 360;
  return merged;
}

function hasNonDefaultAdjustments(adj: Required<ImageAdjustmentParams>): boolean {
  return (
    adj.brightness !== 100 ||
    adj.contrast !== 100 ||
    adj.saturate !== 100 ||
    adj.hueRotate !== 0 ||
    adj.flipX ||
    adj.flipY ||
    adj.rotateDeg !== 0 ||
    adj.backdrop !== 'none'
  );
}

export async function submitImageOperation(options: {
  sourceItem: ExtendedImageItem;
  operation: 'inpaint' | 'variant' | 'upscale' | 'cutout' | 'edit';
  prompt: string;
  provider: 'mcp' | 'maker' | 'custom';
  confirmedPaid: boolean;
  maskBbox?: { x: number; y: number; width: number; height: number };
  regionMask?: SvgImageRegionMask;
  model?: string;
  providerFingerprint?: string;
  requestId?: string;
}): Promise<void> {
  if (!state.doc) return;
  const canvasId = state.doc.id;
  const baseName = options.sourceItem.name || '图片素材';
  const opLabel: Record<typeof options.operation, string> = {
    inpaint: '局部修改',
    variant: '衍生变体',
    upscale: '高清超分',
    cutout: 'AI 抠图',
    edit: 'AI 改图',
  };
  const nextTitle = `${baseName} · ${opLabel[options.operation]}`;
  const targetX = Math.round(options.sourceItem.x + options.sourceItem.width + 64);
  const targetY = Math.round(options.sourceItem.y);

  try {
    if (options.provider === 'mcp') {
      const res = await apiJson<{ canvas: SvgCanvasDocument; item: SvgImageItem }>(
        '/canvases/' + encodeURIComponent(canvasId) + '/images/reserve',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: nextTitle,
            prompt: options.prompt,
            provider: 'mcp',
            operation: options.operation,
            sourceItemId: options.sourceItem.id,
            referenceItemIds: [options.sourceItem.id],
            linkFrom: { fromId: options.sourceItem.id, label: opLabel[options.operation] },
            maskBbox: options.maskBbox,
            regionMask: options.regionMask,
            x: targetX,
            y: targetY,
            width: Math.round(options.sourceItem.width),
            height: Math.round(options.sourceItem.height),
            expectedRevision: state.doc.revision,
          }),
        }
      );
      if (state.doc?.id === canvasId && mergeServerCanvasResponse(res.canvas)) {
        setSingleSelection(res.item.id);
        renderAll();
        syncSelectionDom();
        showToast(`已创建「${opLabel[options.operation]}」待办，等待外部 Agent 回填`);
      }
      return;
    }

    if (!options.confirmedPaid) {
      showToast('请先确认计费后再提交', 'error');
      return;
    }

    const res = await apiJson<{
      canvas: SvgCanvasDocument;
      item: SvgImageItem;
      remoteStatus?: string;
    }>('/canvases/' + encodeURIComponent(canvasId) + '/images/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: nextTitle,
        prompt: options.prompt,
        provider: options.provider,
        providerFingerprint: options.providerFingerprint,
        model: options.model,
        operation: options.operation,
        sourceItemId: options.sourceItem.id,
        referenceItemIds: [options.sourceItem.id],
        maskBbox: options.maskBbox,
        regionMask: options.regionMask,
        linkFrom: { fromId: options.sourceItem.id, label: opLabel[options.operation] },
        x: targetX,
        y: targetY,
        width: Math.round(options.sourceItem.width),
        height: Math.round(options.sourceItem.height),
        requestId: options.requestId || createStableRequestId(),
        async: true,
        confirmed: true,
        expectedRevision: state.doc.revision,
      }),
    });
    if (state.doc?.id === canvasId && mergeServerCanvasResponse(res.canvas)) {
      setSingleSelection(res.item.id);
      renderAll();
      syncSelectionDom();
      watchCanvasImageJobs(canvasId);
    }
    if (res.remoteStatus === 'unknown') {
      showToast('远端状态未知，请查看卡片状态，勿重复提交', 'error');
    } else if (res.remoteStatus === 'queued' || res.remoteStatus === 'running') {
      showToast(`已提交「${opLabel[options.operation]}」，后台生成中`);
    } else if (res.item.status === 'failed') {
      showToast(res.item.generation?.error || '请求未完成', 'error');
    } else {
      showToast(`已完成「${opLabel[options.operation]}」`);
    }
  } catch (err) {
    showToast(
      options.provider === 'mcp'
        ? (err as Error).message || '创建待办失败'
        : '请求中断，远端执行状态未知；请先刷新画布确认原任务，勿直接重复提交',
      'error'
    );
    throw err;
  }
}

async function saveBakedImageAsNewCard(options: {
  originCanvasId: string;
  sourceItem: ExtendedImageItem;
  dataBase64: string;
  width: number;
  height: number;
  suffix: string;
  backdrop?: 'checker' | 'none';
}): Promise<void> {
  if (!state.doc || state.doc.id !== options.originCanvasId) return;
  const displayScale = Math.min(1, 460 / Math.max(1, options.width, options.height));
  const res = await apiJson<{ canvas: SvgCanvasDocument; item: SvgImageItem }>(
    '/canvases/' + encodeURIComponent(options.originCanvasId) + '/images/new/complete',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: `${options.sourceItem.name || '图片'} · ${options.suffix}`,
        dataBase64: options.dataBase64,
        mimeType: 'image/png',
        provider: 'local',
        operation: options.suffix === '透明抠图' ? 'cutout' : 'edit',
        sourceItemId: options.sourceItem.id,
        linkFrom: { fromId: options.sourceItem.id, label: options.suffix },
        x: Math.round(options.sourceItem.x + options.sourceItem.width + 64),
        y: Math.round(options.sourceItem.y),
        width: Math.max(48, Math.round(options.width * displayScale)),
        height: Math.max(48, Math.round(options.height * displayScale)),
        expectedRevision: state.doc.revision,
      }),
    }
  );
  if (state.doc?.id !== options.originCanvasId || !mergeServerCanvasResponse(res.canvas)) return;
  if (options.backdrop && options.backdrop !== 'none') {
    const live = (state.doc.items || []).find((i) => i.id === res.item.id) as
      | ExtendedImageItem
      | undefined;
    if (live) {
      live.adjustments = { ...(live.adjustments || {}), backdrop: options.backdrop };
      markLayoutEdited();
      void queueSave();
    }
  }
  setSingleSelection(res.item.id);
  renderAll();
  syncSelectionDom();
  showToast(`已生成「${options.suffix}」新图卡`);
}

export async function runLocalCutoutOnImageItem(
  item: ExtendedImageItem,
  tolerance = 34,
  globalColorKey = false
): Promise<void> {
  if (!state.doc || !item.imagePath) return;
  const originCanvasId = state.doc.id;
  const sourceUrl = canvasImageUrl(apiBase, originCanvasId, item.imagePath);
  const baked = await bakeImageCardToPngBase64({
    sourceUrl,
    adjustments: readAdjustments(item),
    opacity: item.opacity ?? 1,
    cutout: { tolerance, feather: 14, globalColorKey },
    maxDimension: 'original',
  });
  await saveBakedImageAsNewCard({
    originCanvasId,
    sourceItem: item,
    dataBase64: baked.dataBase64,
    width: baked.width,
    height: baked.height,
    suffix: '透明抠图',
    backdrop: 'checker',
  });
}

export function startInCanvasMaskInpaint(item: ExtendedImageItem): void {
  openImageMaskEditorModal({
    item,
    defaultProvider: getCanvasPreference('defaultImageProvider') || 'maker',
    onSubmit: async (sub) => {
      await submitImageOperation({
        sourceItem: item,
        operation: 'inpaint',
        prompt: sub.prompt,
        provider: sub.provider,
        confirmedPaid: sub.confirmedPaid,
        maskBbox: sub.maskBbox,
        regionMask: sub.regionMask,
        model: sub.model,
        providerFingerprint: sub.providerFingerprint,
        requestId: sub.requestId,
      });
    },
  });
}

export function triggerReplaceImagePicker(item: ExtendedImageItem): void {
  if (!state.doc || item.locked) return;
  const originCanvasId = state.doc.id;
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/png,image/jpeg,image/webp,image/gif';
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file || !state.doc || state.doc.id !== originCanvasId) return;
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('读取图片失败'));
        reader.readAsDataURL(file);
      });
      pushUndoSnapshot();
      const res = await replaceCanvasImageItem(originCanvasId, item.id, {
        dataBase64: dataUrl,
        mimeType: file.type || 'image/png',
        name: file.name.replace(/\.[^.]+$/, '').slice(0, 64) || item.name,
        expectedRevision: state.doc.revision,
      });
      if (state.doc?.id === originCanvasId && mergeServerCanvasResponse(res.canvas)) {
        renderAll();
        syncSelectionDom();
        showToast('已替换图片（支持 Ctrl+Z 撤销恢复原图）');
      }
    } catch (err) {
      showToast((err as Error).message || '替换图片失败', 'error');
    }
  });
  input.click();
}

function formatShortImageName(item: ExtendedImageItem): string {
  const raw = (item.name || '').trim();
  if (!raw) return '参考图';
  if (/^[0-9a-f_-]{24,}$/i.test(raw)) return `图片 #${raw.slice(-6)}`;
  return raw;
}

export async function createReferenceSvgFromImageItem(item: ExtendedImageItem): Promise<void> {
  if (!state.doc) return;
  const originCanvasId = state.doc.id;
  const shortName = formatShortImageName(item);
  const w = Math.max(240, Math.round(item.width));
  const h = Math.max(180, Math.round(item.height));
  const res = await apiJson<{ canvas: SvgCanvasDocument; node: { id: string } }>(
    '/canvases/' + encodeURIComponent(originCanvasId) + '/artboards',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: `${shortName} · SVG 稿`,
        generationPending: false,
        x: Math.round(item.x + item.width + 64),
        y: Math.round(item.y),
        width: w,
        height: h,
        linkFrom: { fromId: item.id, label: '参考生 SVG' },
        expectedRevision: state.doc.revision,
      }),
    }
  );
  if (state.doc?.id === originCanvasId && mergeServerCanvasResponse(res.canvas)) {
    setSingleSelection(res.node.id);
    renderAll();
    syncSelectionDom();
    const agentPrompt = `请参考画布中的图片绘制 SVG：canvasId=${originCanvasId}, sourceImageItemId=${item.id} (${shortName}, ${Math.round(item.naturalWidth || w)}×${Math.round(item.naturalHeight || h)}), targetArtboardId=${res.node.id}`;
    void navigator.clipboard?.writeText(agentPrompt).catch(() => {
      /* ignore clipboard deny */
    });
    showToast('已创建空白参考 SVG 画板并复制参数给 AI Agent（不会自动调用模型生成）');
  }
}

function makeInlineIcon(pathD: string): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '13');
  svg.setAttribute('height', '13');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.6');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = pathD;
  return svg;
}

export function renderImageInspector(host: HTMLElement, item: ExtendedImageItem): void {
  host.replaceChildren();
  const canvasId = state.doc?.id;
  if (!canvasId) return;

  const getLiveItem = () =>
    (state.doc?.items || []).find((i) => i.id === item.id) as ExtendedImageItem | undefined;

  // 1. Header Identity & Generation/Recovery State
  const headSec = document.createElement('div');
  headSec.className = 'img-insp-section';
  const headRow = document.createElement('div');
  headRow.className = 'img-insp-head';
  const badge = createCardTypeBadge('image', { size: 13 });
  const nameEl = document.createElement('span');
  nameEl.className = 'img-insp-name';
  nameEl.textContent = item.name || '图片素材';
  const dimEl = document.createElement('span');
  dimEl.className = 'img-insp-dim';
  dimEl.textContent =
    item.naturalWidth > 0
      ? `${Math.round(item.naturalWidth)}×${Math.round(item.naturalHeight)}`
      : `${Math.round(item.width)}×${Math.round(item.height)}`;
  headRow.append(badge, nameEl, dimEl);
  headSec.append(headRow);

  const gen = item.generation;
  if (gen?.prompt) {
    const promptEl = document.createElement('div');
    promptEl.className = 'img-insp-prompt';
    promptEl.textContent = gen.prompt;
    headSec.append(promptEl);
  }

  // Batch & Model meta pill row
  if (gen?.model || (gen?.batchSize && gen.batchSize > 1)) {
    const metaRow = document.createElement('div');
    metaRow.className = 'img-insp-meta-pills';
    if (gen.model) {
      const mp = document.createElement('span');
      mp.className = 'mk-pill';
      mp.textContent = gen.model;
      metaRow.append(mp);
    }
    if (gen.aspectRatio) {
      const rp = document.createElement('span');
      rp.className = 'mk-pill';
      rp.textContent = gen.aspectRatio;
      metaRow.append(rp);
    }
    if (gen.batchSize && gen.batchSize > 1) {
      const bp = document.createElement('span');
      bp.className = 'mk-pill';
      bp.textContent = `批次 ${(gen.batchIndex ?? 0) + 1}/${gen.batchSize}`;
      metaRow.append(bp);
    }
    headSec.append(metaRow);
  }

  const ledgerJob = getCachedJobForItem(canvasId, item.id);
  const effExec = ledgerJob?.executionState ?? gen?.executionState;
  const effDelivery = ledgerJob?.deliveryState ?? gen?.deliveryState;
  const effJobId = ledgerJob?.jobId ?? gen?.jobId;
  const effError = ledgerJob?.error ?? gen?.error;

  const isGenerating = item.status === 'generating';
  const isMcpTodo = isGenerating && gen?.provider === 'mcp' && !effJobId;
  const isUnknown = effExec === 'unknown';
  const isRecoverable =
    Boolean(ledgerJob?.recoverable) ||
    Boolean(gen?.recoverable) ||
    (effExec === 'succeeded' && effDelivery !== 'delivered');
  const isStopped = item.status === 'stopped' || effExec === 'stopped';
  const isFailed = item.status === 'failed';

  // If this card has a durable job or non-ready state and ledger isn't cached yet, fetch once in background.
  if (!ledgerJob && !isMcpTodo && (effJobId || isStopped || isFailed || isGenerating)) {
    void listCanvasImageJobs(canvasId, { itemId: item.id })
      .then((jobs) => {
        if (jobs.length > 0 && state.doc?.id === canvasId && state.selectedId === item.id) {
          const live = getLiveItem();
          if (live) renderImageInspector(host, live);
        }
      })
      .catch(() => {
        /* ignore transient poll error */
      });
  }

  if (isGenerating || isFailed || isStopped || isRecoverable || isUnknown) {
    const statusBox = document.createElement('div');
    statusBox.className = 'img-insp-job-card';
    statusBox.dataset.state = isRecoverable
      ? 'recoverable'
      : isUnknown
        ? 'unknown'
        : isMcpTodo
          ? 'todo'
          : isGenerating
            ? 'running'
            : isStopped
              ? 'stopped'
              : 'failed';

    const statusText = document.createElement('div');
    statusText.className = 'img-insp-job-title';
    statusText.textContent = isRecoverable
      ? '原结果已生成，等待恢复落盘'
      : isUnknown
        ? '远端执行状态未知（禁止自动重投）'
        : isMcpTodo
          ? '画布待办（未调用在线生图模型）'
          : isGenerating
            ? '后台生成中…'
            : isStopped
              ? '已停止本地等待（远端若稍后完成可恢复）'
              : '生成未完成';
    statusBox.append(statusText);

    if (isMcpTodo) {
      const noteEl = document.createElement('div');
      noteEl.className = 'img-insp-job-error';
      noteEl.textContent =
        '此卡片为 MCP 待办占位，正在等待外部 AI Agent 回填图片，不会自动调用在线模型。你可以改用内置生图直接执行，或复制指令给 Agent。';
      statusBox.append(noteEl);
    } else if (effError) {
      const errEl = document.createElement('div');
      errEl.className = 'img-insp-job-error';
      errEl.textContent = effError;
      statusBox.append(errEl);
    }

    const actions = document.createElement('div');
    actions.className = 'img-insp-btn-row';

    if (isMcpTodo) {
      const switchBtn = document.createElement('button');
      switchBtn.type = 'button';
      switchBtn.className = 'img-insp-flat-btn primary';
      switchBtn.textContent = '改用内置生图';
      switchBtn.addEventListener('click', () => {
        const live = getLiveItem();
        if (live) {
          openImageGenModal({
            slotItem: live,
            operation: gen?.operation === 'upscale' ? 'edit' : undefined,
            anchorEl: switchBtn,
          });
        }
      });
      const copyAgentBtn = document.createElement('button');
      copyAgentBtn.type = 'button';
      copyAgentBtn.className = 'img-insp-flat-btn';
      copyAgentBtn.textContent = '复制 Agent 指令';
      copyAgentBtn.addEventListener('click', () => {
        const cmd = `请使用 svg_canvas_push_image 回填画布待办图片：canvasId=${canvasId}, itemId=${item.id}${gen?.prompt ? `, 需求：${gen.prompt}` : ''}`;
        void navigator.clipboard?.writeText(cmd).then(
          () => showToast('已复制 Agent 回填指令'),
          () => showToast('复制失败', 'error')
        );
      });
      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'img-insp-flat-btn';
      removeBtn.textContent = '移除待办';
      removeBtn.addEventListener('click', () => {
        removeBtn.disabled = true;
        void apiJson<{ canvas: SvgCanvasDocument }>(
          '/canvases/' +
            encodeURIComponent(canvasId) +
            '/images/' +
            encodeURIComponent(item.id) +
            '/cancel',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              attemptId: gen?.attemptId,
              expectedRevision: state.doc?.revision,
            }),
          }
        )
          .then((res) => {
            if (state.doc?.id === canvasId && mergeServerCanvasResponse(res.canvas)) {
              renderAll();
              syncSelectionDom();
              showToast('已移除画布待办');
            }
          })
          .catch((err) => showToast((err as Error).message || '移除待办失败', 'error'))
          .finally(() => {
            removeBtn.disabled = false;
          });
      });
      actions.append(switchBtn, copyAgentBtn, removeBtn);
    } else {
      if (isRecoverable && effJobId) {
        const recBtn = document.createElement('button');
        recBtn.type = 'button';
        recBtn.className = 'img-insp-flat-btn primary';
        recBtn.textContent = '恢复原结果';
        recBtn.addEventListener('click', () => {
          recBtn.disabled = true;
          void triggerRecoverJobToast(canvasId, effJobId).finally(() => {
            recBtn.disabled = false;
          });
        });
        actions.append(recBtn);
      }

      if (isGenerating) {
        const stopBtn = document.createElement('button');
        stopBtn.type = 'button';
        stopBtn.className = 'img-insp-flat-btn';
        stopBtn.textContent = '停止等待';
        stopBtn.addEventListener('click', () => {
          stopBtn.disabled = true;
          void stopCanvasImageJobWait({
            canvasId,
            itemId: item.id,
            jobId: effJobId,
            attemptId: gen?.attemptId,
          })
            .then((res) => {
              if (state.doc?.id === canvasId && mergeServerCanvasResponse(res.canvas)) {
                renderAll();
                syncSelectionDom();
                showToast('已停止本地等待（任务记录已保留）');
              }
            })
            .catch((err) => showToast((err as Error).message || '停止等待失败', 'error'))
            .finally(() => {
              stopBtn.disabled = false;
            });
        });
        actions.append(stopBtn);
      }

      const refreshBtn = document.createElement('button');
      refreshBtn.type = 'button';
      refreshBtn.className = 'img-insp-flat-btn';
      refreshBtn.textContent = '刷新状态';
      refreshBtn.addEventListener('click', () => {
        refreshBtn.disabled = true;
        void refreshCanvasAndJobs(canvasId)
          .then(() => showToast('已刷新任务状态'))
          .catch((err) => showToast((err as Error).message || '刷新失败', 'error'))
          .finally(() => {
            refreshBtn.disabled = false;
          });
      });
      actions.append(refreshBtn);

      if (!isGenerating && !isUnknown) {
        const editDraftBtn = document.createElement('button');
        editDraftBtn.type = 'button';
        editDraftBtn.className = 'img-insp-flat-btn';
        editDraftBtn.textContent = '编辑草稿';
        editDraftBtn.addEventListener('click', () => {
          const live = getLiveItem();
          if (live) openImageGenModal({ slotItem: live, anchorEl: editDraftBtn });
        });
        actions.append(editDraftBtn);
      }
    }

    statusBox.append(actions);
    headSec.append(statusBox);
    if (!item.imagePath) {
      host.append(headSec);
      return;
    }
  }

  // Slot Draft Reopen & Pixel Tools Row (for ready image cards)
  const quickTools = document.createElement('div');
  quickTools.className = 'img-insp-btn-row img-insp-quick-tools';
  const replaceBtn = document.createElement('button');
  replaceBtn.type = 'button';
  replaceBtn.className = 'img-insp-flat-btn';
  replaceBtn.textContent = '替换图片';
  replaceBtn.disabled = Boolean(item.locked);
  replaceBtn.addEventListener('click', () => {
    const live = getLiveItem();
    if (live) triggerReplaceImagePicker(live);
  });
  const cropBtn = document.createElement('button');
  cropBtn.type = 'button';
  cropBtn.className = 'img-insp-flat-btn';
  cropBtn.textContent = '裁剪';
  cropBtn.addEventListener('click', () => {
    const live = getLiveItem();
    if (live) openImageCropModal(live);
  });
  const outpaintBtn = document.createElement('button');
  outpaintBtn.type = 'button';
  outpaintBtn.className = 'img-insp-flat-btn';
  outpaintBtn.textContent = '扩图';
  outpaintBtn.addEventListener('click', () => {
    const live = getLiveItem();
    if (live) openImageOutpaintModal(live);
  });
  const draftBtn = document.createElement('button');
  draftBtn.type = 'button';
  draftBtn.className = 'img-insp-flat-btn';
  draftBtn.textContent = '复用草稿';
  draftBtn.addEventListener('click', () => {
    const live = getLiveItem();
    if (live) openImageGenModal({ slotItem: live, referenceItem: live, anchorEl: draftBtn });
  });
  quickTools.append(replaceBtn, cropBtn, outpaintBtn, draftBtn);
  headSec.append(quickTools);
  host.append(headSec);

  if (!item.imagePath) return;

  const sourceUrl = canvasImageUrl(apiBase, canvasId, item.imagePath);
  const adj = readAdjustments(item);

  // 2. Live 60fps Non-Destructive Adjustments & Backdrop
  const adjSec = document.createElement('div');
  adjSec.className = 'img-insp-section';
  const adjHead = document.createElement('div');
  adjHead.className = 'img-insp-head-row';
  const adjTitle = document.createElement('span');
  adjTitle.className = 'img-insp-label';
  adjTitle.textContent = '色彩与几何参数';
  const resetAdjBtn = document.createElement('button');
  resetAdjBtn.type = 'button';
  resetAdjBtn.className = 'img-insp-link-btn';
  resetAdjBtn.textContent = '重置';
  resetAdjBtn.addEventListener('click', () => {
    const live = getLiveItem();
    if (!live || live.locked) return;
    pushUndoSnapshot();
    live.opacity = 1;
    delete live.adjustments;
    markLayoutEdited();
    renderAll();
    void queueSave();
  });
  adjHead.append(adjTitle, resetAdjBtn);
  adjSec.append(adjHead);

  let saveTimer: number | undefined;
  const applyLiveImageDom = (live: ExtendedImageItem) => {
    const el = world.querySelector<HTMLElement>(`.canvas-item[data-item-id="${live.id}"]`);
    const box = el?.querySelector<HTMLElement>('.item-image-box');
    if (!box) return;
    box.style.opacity = String(live.opacity ?? 1);
    const liveAdj = live.adjustments;
    const effectiveBg = liveAdj?.backdrop ?? getCanvasPreference('defaultImageBackdrop') ?? 'none';
    if (effectiveBg && effectiveBg !== 'none') box.dataset.backdrop = effectiveBg;
    else delete box.dataset.backdrop;
    const imgEl = box.querySelector<HTMLImageElement>('img');
    if (imgEl) applyImageVisualAdjustments(imgEl, liveAdj);
  };

  const commitAdjustment = (
    mutate: (live: ExtendedImageItem, nextAdj: Required<ImageAdjustmentParams>) => void,
    immediate = false
  ) => {
    const live = getLiveItem();
    if (!live || live.locked) return;
    const next = readAdjustments(live);
    mutate(live, next);
    live.adjustments = hasNonDefaultAdjustments(next) ? next : undefined;
    markLayoutEdited();
    if (immediate) renderAll();
    else applyLiveImageDom(live);
    window.clearTimeout(saveTimer);
    if (immediate) void queueSave();
    else saveTimer = window.setTimeout(() => void queueSave(), 240);
  };

  const addSlider = (
    label: string,
    min: number,
    max: number,
    value: number,
    unit: string,
    onChange: (v: number) => void
  ) => {
    const row = document.createElement('div');
    row.className = 'img-insp-slider-row';
    const lbl = document.createElement('span');
    lbl.textContent = label;
    const range = document.createElement('input');
    range.type = 'range';
    range.min = String(min);
    range.max = String(max);
    range.value = String(value);
    const val = document.createElement('span');
    val.className = 'img-insp-val';
    val.textContent = `${value}${unit}`;
    let pushedUndo = false;
    range.addEventListener('pointerdown', () => {
      pushedUndo = false;
    });
    range.addEventListener('input', () => {
      if (!pushedUndo) {
        pushUndoSnapshot();
        pushedUndo = true;
      }
      const num = Number(range.value);
      val.textContent = `${num}${unit}`;
      onChange(num);
    });
    row.append(lbl, range, val);
    adjSec.append(row);
  };

  addSlider('透明度', 5, 100, Math.round((item.opacity ?? 1) * 100), '%', (v) =>
    commitAdjustment((live) => {
      live.opacity = Math.round(v) / 100;
    })
  );
  addSlider('亮度', 50, 150, adj.brightness, '%', (v) =>
    commitAdjustment((_l, next) => {
      next.brightness = v;
    })
  );
  addSlider('对比度', 50, 150, adj.contrast, '%', (v) =>
    commitAdjustment((_l, next) => {
      next.contrast = v;
    })
  );
  addSlider('饱和度', 0, 200, adj.saturate, '%', (v) =>
    commitAdjustment((_l, next) => {
      next.saturate = v;
    })
  );
  addSlider('色相', -180, 180, adj.hueRotate, '°', (v) =>
    commitAdjustment((_l, next) => {
      next.hueRotate = v;
    })
  );

  // Flip & Rotate
  const geoRow = document.createElement('div');
  geoRow.className = 'img-insp-btn-row';
  const flipXBtn = document.createElement('button');
  flipXBtn.type = 'button';
  flipXBtn.className = 'img-insp-flat-btn';
  flipXBtn.textContent = '水平翻转';
  flipXBtn.setAttribute('aria-pressed', String(adj.flipX));
  flipXBtn.addEventListener('click', () => {
    pushUndoSnapshot();
    commitAdjustment((_l, n) => {
      n.flipX = !n.flipX;
    }, true);
  });
  const flipYBtn = document.createElement('button');
  flipYBtn.type = 'button';
  flipYBtn.className = 'img-insp-flat-btn';
  flipYBtn.textContent = '垂直翻转';
  flipYBtn.setAttribute('aria-pressed', String(adj.flipY));
  flipYBtn.addEventListener('click', () => {
    pushUndoSnapshot();
    commitAdjustment((_l, n) => {
      n.flipY = !n.flipY;
    }, true);
  });
  const rotBtn = document.createElement('button');
  rotBtn.type = 'button';
  rotBtn.className = 'img-insp-flat-btn';
  rotBtn.textContent = `旋转 (${adj.rotateDeg}°)`;
  rotBtn.addEventListener('click', () => {
    pushUndoSnapshot();
    commitAdjustment((_l, n) => {
      n.rotateDeg = (((n.rotateDeg || 0) + 90) % 360) as 0 | 90 | 180 | 270;
    }, true);
  });
  geoRow.append(flipXBtn, flipYBtn, rotBtn);
  adjSec.append(geoRow);

  // Backdrop
  const bgLbl = document.createElement('div');
  bgLbl.className = 'img-insp-label';
  bgLbl.textContent = '透明底色';
  const bgRow = document.createElement('div');
  bgRow.className = 'seg-group';
  for (const [id, label] of [
    ['none', '无底'],
    ['checker', '棋盘'],
    ['dark', '深底'],
    ['light', '浅底'],
  ] as const) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'seg-btn';
    b.setAttribute('aria-pressed', String(adj.backdrop === id));
    b.textContent = label;
    b.addEventListener('click', () => {
      pushUndoSnapshot();
      commitAdjustment((_l, n) => {
        n.backdrop = id;
      }, true);
    });
    bgRow.append(b);
  }
  adjSec.append(bgLbl, bgRow);
  host.append(adjSec);

  // 3. Local Cutout (Edge-connected vs Global Color Key) & Explicit Export
  const cutoutSec = document.createElement('div');
  cutoutSec.className = 'img-insp-section';
  const cutoutHead = document.createElement('div');
  cutoutHead.className = 'img-insp-label';
  cutoutHead.textContent = '本地去底';

  let globalColorKey = false;
  const cutoutModeRow = document.createElement('div');
  cutoutModeRow.className = 'seg-group compact';
  const edgeModeBtn = document.createElement('button');
  edgeModeBtn.type = 'button';
  edgeModeBtn.className = 'seg-btn';
  edgeModeBtn.textContent = '边缘连通';
  edgeModeBtn.setAttribute('aria-pressed', 'true');
  const globalModeBtn = document.createElement('button');
  globalModeBtn.type = 'button';
  globalModeBtn.className = 'seg-btn';
  globalModeBtn.textContent = '全局色键';
  globalModeBtn.setAttribute('aria-pressed', 'false');
  edgeModeBtn.addEventListener('click', () => {
    globalColorKey = false;
    edgeModeBtn.setAttribute('aria-pressed', 'true');
    globalModeBtn.setAttribute('aria-pressed', 'false');
  });
  globalModeBtn.addEventListener('click', () => {
    globalColorKey = true;
    edgeModeBtn.setAttribute('aria-pressed', 'false');
    globalModeBtn.setAttribute('aria-pressed', 'true');
  });
  cutoutModeRow.append(edgeModeBtn, globalModeBtn);

  const tolRow = document.createElement('div');
  tolRow.className = 'img-insp-slider-row';
  let cutoutTol = 34;
  const tolName = document.createElement('span');
  tolName.textContent = '容差';
  const tolRange = document.createElement('input');
  tolRange.type = 'range';
  tolRange.min = '8';
  tolRange.max = '96';
  tolRange.value = String(cutoutTol);
  const tolVal = document.createElement('span');
  tolVal.className = 'img-insp-val';
  tolVal.textContent = String(cutoutTol);
  tolRange.addEventListener('input', () => {
    cutoutTol = Number(tolRange.value) || 34;
    tolVal.textContent = String(cutoutTol);
  });
  tolRow.append(tolName, tolRange, tolVal);

  const cutoutActionRow = document.createElement('div');
  cutoutActionRow.className = 'img-insp-btn-row';
  const cutoutBtn = document.createElement('button');
  cutoutBtn.type = 'button';
  cutoutBtn.className = 'img-insp-flat-btn';
  cutoutBtn.append(
    makeInlineIcon(
      '<circle cx="5" cy="5" r="2"/><circle cx="5" cy="11" r="2"/><path d="M13 3 6.7 9.3M6.7 6.7 13 13"/>'
    ),
    document.createTextNode('执行去底')
  );
  cutoutBtn.addEventListener('click', () => {
    const live = getLiveItem();
    if (!live) return;
    cutoutBtn.disabled = true;
    void runLocalCutoutOnImageItem(live, cutoutTol, globalColorKey)
      .catch((err) => showToast((err as Error).message || '本地抠图失败', 'error'))
      .finally(() => {
        cutoutBtn.disabled = false;
      });
  });

  const bakeBtn = document.createElement('button');
  bakeBtn.type = 'button';
  bakeBtn.className = 'img-insp-flat-btn';
  bakeBtn.append(
    makeInlineIcon(
      '<rect x="2.5" y="2.5" width="11" height="11" rx="2"/><path d="M5.5 8h5M8 5.5v5"/>'
    ),
    document.createTextNode('存为新卡')
  );
  bakeBtn.addEventListener('click', () => {
    const live = getLiveItem();
    if (!live) return;
    bakeBtn.disabled = true;
    void bakeImageCardToPngBase64({
      sourceUrl,
      adjustments: readAdjustments(live),
      opacity: live.opacity ?? 1,
      maxDimension: 'original',
    })
      .then((baked) =>
        saveBakedImageAsNewCard({
          originCanvasId: canvasId,
          sourceItem: live,
          dataBase64: baked.dataBase64,
          width: baked.width,
          height: baked.height,
          suffix: '调色成品',
        })
      )
      .catch((err) => showToast((err as Error).message || '烘焙失败', 'error'))
      .finally(() => {
        bakeBtn.disabled = false;
      });
  });
  cutoutActionRow.append(cutoutBtn, bakeBtn);
  cutoutSec.append(cutoutHead, cutoutModeRow, tolRow, cutoutActionRow);
  host.append(cutoutSec);

  // 4. Explicit Export Section (Original lossless vs Baked PNG/JPG + Resolution selector)
  const expSec = document.createElement('div');
  expSec.className = 'img-insp-section';
  const expHead = document.createElement('div');
  expHead.className = 'img-insp-label';
  expHead.textContent = '导出规格';

  const specRow = document.createElement('div');
  specRow.className = 'img-insp-btn-row';
  const fmtSel = document.createElement('select');
  fmtSel.className = 'image-gen-select';
  fmtSel.setAttribute('aria-label', '导出格式');
  for (const [val, label] of [
    ['png', 'PNG（含透明）'],
    ['jpeg', 'JPG（白底压缩）'],
  ] as const) {
    const o = document.createElement('option');
    o.value = val;
    o.textContent = label;
    fmtSel.append(o);
  }
  const sizeSel = document.createElement('select');
  sizeSel.className = 'image-gen-select';
  sizeSel.setAttribute('aria-label', '导出尺寸');
  for (const [val, label] of [
    ['original', '原图尺寸'],
    ['2048', '限制 2048px'],
  ] as const) {
    const o = document.createElement('option');
    o.value = val;
    o.textContent = label;
    sizeSel.append(o);
  }
  specRow.append(fmtSel, sizeSel);

  const dlRow = document.createElement('div');
  dlRow.className = 'img-insp-btn-row';
  const rawDlBtn = document.createElement('button');
  rawDlBtn.type = 'button';
  rawDlBtn.className = 'img-insp-flat-btn';
  rawDlBtn.textContent = '下载原图';
  rawDlBtn.addEventListener('click', () => {
    const live = getLiveItem();
    if (!live || !live.imagePath) return;
    const ext = live.imagePath.split('.').pop() || 'png';
    const a = document.createElement('a');
    a.href = sourceUrl;
    a.download = `${(live.name || 'image').replace(/[\\/:*?"<>|]/g, '_')}.${ext}`;
    a.click();
    showToast('已开始下载原图');
  });

  const bakedDlBtn = document.createElement('button');
  bakedDlBtn.type = 'button';
  bakedDlBtn.className = 'img-insp-flat-btn';
  bakedDlBtn.append(
    makeInlineIcon('<path d="M8 2.5v8M5 7.5 8 10.5l3-3M3 13h10"/>'),
    document.createTextNode('导出成品')
  );
  bakedDlBtn.addEventListener('click', () => {
    const live = getLiveItem();
    if (!live) return;
    const fmt = (fmtSel.value === 'jpeg' ? 'jpeg' : 'png') as 'png' | 'jpeg';
    const maxDim = sizeSel.value === '2048' ? 2048 : 'original';
    bakedDlBtn.disabled = true;
    void bakeImageCardToBlob({
      sourceUrl,
      adjustments: readAdjustments(live),
      opacity: live.opacity ?? 1,
      format: fmt,
      maxDimension: maxDim,
    })
      .then((baked) => {
        const objUrl = URL.createObjectURL(baked.blob);
        const a = document.createElement('a');
        a.href = objUrl;
        a.download = `${(live.name || 'image').replace(/[\\/:*?"<>|]/g, '_')}.${fmt === 'jpeg' ? 'jpg' : 'png'}`;
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(objUrl), 4000);
        showToast(
          `已导出 ${fmt.toUpperCase()}（${baked.width}×${baked.height}${baked.downscaled ? '，已按规格缩放' : ''}）`
        );
      })
      .catch((err) => showToast((err as Error).message || '导出失败', 'error'))
      .finally(() => {
        bakedDlBtn.disabled = false;
      });
  });

  dlRow.append(rawDlBtn, bakedDlBtn);
  expSec.append(expHead, specRow, dlRow);
  host.append(expSec);
}
