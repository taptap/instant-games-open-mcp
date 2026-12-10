/**
 * Shared client API helpers & lightweight active-job watcher for SVG Workbench
 * image generation, job recovery, stop-wait, artifact uploads, and image replacement.
 */

import type {
  ImageArtifactUploadResult,
  ImageCapabilitiesResponse,
  ImageJobReceipt,
  ImageJobRecord,
  SvgImageOperation,
  SvgImageProviderKind,
} from '../imageContract.js';
import type { SvgCanvasDocument, SvgImageItem } from '../model.js';
import { apiJson, showToast } from './api.js';
import { mergeServerCanvasResponse } from './canvasPersistence.js';
import { state } from './editorState.js';
import { renderAll, syncSelectionDom } from './editorView.js';

export function createStableRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export async function probeCanvasImageProviders(
  canvasId: string
): Promise<ImageCapabilitiesResponse> {
  return await apiJson<ImageCapabilitiesResponse>(
    '/canvases/' + encodeURIComponent(canvasId) + '/image-providers'
  );
}

export function resolveOperationCapability(
  caps: ImageCapabilitiesResponse | null,
  provider: SvgImageProviderKind,
  operation: SvgImageOperation
) {
  if (!caps || (provider !== 'maker' && provider !== 'custom')) return null;
  const prov = caps[provider];
  if (!prov) return null;
  const opCap = prov.operations?.[operation];
  if (opCap) return opCap;
  // Fallback for edit-like operations if server only listed edit/generate
  if (operation === 'variant' || operation === 'inpaint' || operation === 'outpaint') {
    return prov.operations?.edit ?? null;
  }
  return prov.operations?.generate ?? null;
}

// Cache latest ledger jobs per canvas/item so stopped cards & inspector reflect recoverable/unknown states.
const latestJobsByCanvas = new Map<string, Map<string, ImageJobRecord>>();

function updateJobCache(canvasId: string, jobs: ImageJobRecord[]): boolean {
  let byItem = latestJobsByCanvas.get(canvasId);
  if (!byItem) {
    byItem = new Map<string, ImageJobRecord>();
    latestJobsByCanvas.set(canvasId, byItem);
  }
  let changed = false;
  for (const job of jobs) {
    const prev = byItem.get(job.itemId);
    if (
      !prev ||
      prev.updatedAt !== job.updatedAt ||
      prev.executionState !== job.executionState ||
      prev.deliveryState !== job.deliveryState ||
      prev.recoverable !== job.recoverable ||
      prev.stopWaiting !== job.stopWaiting
    ) {
      if (!prev || job.updatedAt >= prev.updatedAt || job.jobId === prev.jobId) {
        byItem.set(job.itemId, job);
        changed = true;
      }
    }
  }
  return changed;
}

export function getCachedJobForItem(canvasId: string, itemId: string): ImageJobRecord | undefined {
  return latestJobsByCanvas.get(canvasId)?.get(itemId);
}

export async function listCanvasImageJobs(
  canvasId: string,
  filter?: { itemId?: string; batchId?: string; requestId?: string }
): Promise<ImageJobRecord[]> {
  const qs = new URLSearchParams();
  if (filter?.itemId) qs.set('itemId', filter.itemId);
  if (filter?.batchId) qs.set('batchId', filter.batchId);
  if (filter?.requestId) qs.set('requestId', filter.requestId);
  const suffix = qs.toString() ? '?' + qs.toString() : '';
  const res = await apiJson<{ jobs: ImageJobRecord[] }>(
    '/canvases/' + encodeURIComponent(canvasId) + '/images/jobs' + suffix
  );
  const jobs = Array.isArray(res.jobs) ? res.jobs : [];
  updateJobCache(canvasId, jobs);
  return jobs;
}

export async function getCanvasImageJob(
  canvasId: string,
  jobId: string
): Promise<{ job: ImageJobRecord; canvas?: SvgCanvasDocument }> {
  return await apiJson<{ job: ImageJobRecord; canvas?: SvgCanvasDocument }>(
    '/canvases/' + encodeURIComponent(canvasId) + '/images/jobs/' + encodeURIComponent(jobId)
  );
}

export async function recoverCanvasImageJob(
  canvasId: string,
  jobId: string
): Promise<{
  canvas: SvgCanvasDocument;
  item: SvgImageItem;
  job: ImageJobRecord;
  receipt?: ImageJobReceipt;
}> {
  return await apiJson<{
    canvas: SvgCanvasDocument;
    item: SvgImageItem;
    job: ImageJobRecord;
    receipt?: ImageJobReceipt;
  }>(
    '/canvases/' +
      encodeURIComponent(canvasId) +
      '/images/jobs/' +
      encodeURIComponent(jobId) +
      '/recover',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expectedRevision: state.doc?.revision }),
    }
  );
}

export async function stopCanvasImageJobWait(options: {
  canvasId: string;
  itemId: string;
  jobId?: string;
  attemptId?: string;
}): Promise<{ canvas: SvgCanvasDocument; item?: SvgImageItem; job?: ImageJobRecord }> {
  const { canvasId, itemId, jobId, attemptId } = options;
  if (jobId) {
    return await apiJson<{ canvas: SvgCanvasDocument; item?: SvgImageItem; job?: ImageJobRecord }>(
      '/canvases/' +
        encodeURIComponent(canvasId) +
        '/images/jobs/' +
        encodeURIComponent(jobId) +
        '/stop-wait',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          attemptId,
          expectedRevision: state.doc?.revision,
        }),
      }
    );
  }
  return await apiJson<{ canvas: SvgCanvasDocument; item?: SvgImageItem }>(
    '/canvases/' +
      encodeURIComponent(canvasId) +
      '/images/' +
      encodeURIComponent(itemId) +
      '/cancel',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        attemptId,
        expectedRevision: state.doc?.revision,
      }),
    }
  );
}

export async function uploadCanvasImageArtifact(
  canvasId: string,
  itemId: string,
  payload: { kind: 'mask' | 'annotated' | 'outpaint'; dataBase64: string; mimeType?: string }
): Promise<ImageArtifactUploadResult> {
  return await apiJson<ImageArtifactUploadResult>(
    '/canvases/' +
      encodeURIComponent(canvasId) +
      '/images/' +
      encodeURIComponent(itemId) +
      '/artifacts',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: payload.kind,
        dataBase64: payload.dataBase64,
        mimeType: payload.mimeType ?? 'image/png',
      }),
    }
  );
}

export async function replaceCanvasImageItem(
  canvasId: string,
  itemId: string,
  payload: { dataBase64: string; mimeType: string; name?: string; expectedRevision?: number }
): Promise<{ canvas: SvgCanvasDocument; item: SvgImageItem; previousImagePath: string }> {
  return await apiJson<{
    canvas: SvgCanvasDocument;
    item: SvgImageItem;
    previousImagePath: string;
  }>(
    '/canvases/' +
      encodeURIComponent(canvasId) +
      '/images/' +
      encodeURIComponent(itemId) +
      '/replace',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
}

// Lightweight background watcher for active async image jobs in the current canvas.
const activeWatchers = new Map<string, number>();

export function stopWatchingCanvasImageJobs(canvasId?: string): void {
  if (canvasId) {
    const timer = activeWatchers.get(canvasId);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      activeWatchers.delete(canvasId);
    }
    return;
  }
  for (const timer of activeWatchers.values()) window.clearTimeout(timer);
  activeWatchers.clear();
}

export function watchCanvasImageJobs(canvasId: string): void {
  if (activeWatchers.has(canvasId)) return;
  let consecutiveErrors = 0;

  const poll = async () => {
    activeWatchers.delete(canvasId);
    if (!state.doc || state.doc.id !== canvasId) return;
    try {
      const prevMap = latestJobsByCanvas.get(canvasId);
      const prevSnapshot = prevMap
        ? new Map(
            [...prevMap.entries()].map(([k, v]) => [
              k,
              `${v.executionState}:${v.deliveryState}:${v.recoverable}:${v.updatedAt}`,
            ])
          )
        : new Map<string, string>();
      const jobs = await listCanvasImageJobs(canvasId);
      consecutiveErrors = 0;
      if (!state.doc || state.doc.id !== canvasId) return;

      const jobsChanged = jobs.some(
        (j) =>
          prevSnapshot.get(j.itemId) !==
          `${j.executionState}:${j.deliveryState}:${j.recoverable}:${j.updatedAt}`
      );
      const latest = await apiJson<{ canvas: SvgCanvasDocument }>(
        '/canvases/' + encodeURIComponent(canvasId)
      );
      let rendered = false;
      if (state.doc?.id === canvasId && latest?.canvas) {
        if (latest.canvas.revision !== state.doc.revision) {
          if (mergeServerCanvasResponse(latest.canvas)) {
            renderAll();
            syncSelectionDom();
            rendered = true;
          }
        }
      }
      if (!rendered && jobsChanged && state.doc?.id === canvasId) {
        renderAll();
        syncSelectionDom();
      }

      // Keep polling while upstream execution is still active, even after local stopWaiting,
      // so a late-completing paid job surfaces its "恢复原结果" button immediately!
      const stillActive = jobs.some(
        (j) => j.executionState === 'queued' || j.executionState === 'running'
      );
      if (stillActive && state.doc?.id === canvasId) {
        const timer = window.setTimeout(() => void poll(), 1800);
        activeWatchers.set(canvasId, timer);
      }
    } catch {
      consecutiveErrors += 1;
      if (consecutiveErrors <= 6 && state.doc?.id === canvasId) {
        const backoff = Math.min(12_000, 2000 * consecutiveErrors);
        const timer = window.setTimeout(() => void poll(), backoff);
        activeWatchers.set(canvasId, timer);
      }
    }
  };

  const timer = window.setTimeout(() => void poll(), 1200);
  activeWatchers.set(canvasId, timer);
}

export async function refreshCanvasAndJobs(canvasId: string): Promise<ImageJobRecord[]> {
  const [jobs, docRes] = await Promise.all([
    listCanvasImageJobs(canvasId).catch(() => []),
    apiJson<{ canvas: SvgCanvasDocument }>('/canvases/' + encodeURIComponent(canvasId)),
  ]);
  if (state.doc?.id === canvasId && docRes?.canvas) {
    if (mergeServerCanvasResponse(docRes.canvas)) {
      renderAll();
      syncSelectionDom();
    }
  }
  return jobs;
}

export function triggerRecoverJobToast(canvasId: string, jobId: string): Promise<boolean> {
  return recoverCanvasImageJob(canvasId, jobId)
    .then((res) => {
      if (res.job) updateJobCache(canvasId, [res.job]);
      if (state.doc?.id === canvasId && mergeServerCanvasResponse(res.canvas)) {
        renderAll();
        syncSelectionDom();
      }
      showToast('已恢复并落盘原结果（未重复扣费）');
      return true;
    })
    .catch((err) => {
      showToast((err as Error).message || '恢复原结果失败', 'error');
      return false;
    });
}
