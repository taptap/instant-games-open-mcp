import type { SvgArtboardNode, SvgCanvasDocument } from '../model.js';
import { mergeServerCanvasResponse } from './canvasPersistence.js';
import { resolveActiveAnimationTimeline, TRACK_SAMPLER_VERSION } from '../tracksContract.js';
import { getArtboardSvgRoot, installShadowSvg } from './shadowSvg.js';
import {
  canvas,
  canvasTitleText,
  emptyState,
  inspectorPanel,
  KIND_LABELS,
  makeSvgIcon,
  world,
} from './editorDom.js';
import {
  actionPulses,
  activeAnimations,
  animatedArtboards,
  apiBase,
  type ArtboardRuntime,
  inlineCache,
  mounts,
  qaStates,
  runtimes,
  selectedIds,
  setSingleSelection,
  state,
  timelinePlayers,
} from './editorState.js';
import { apiJson, showToast } from './api.js';
import {
  applyControls,
  applyNodeQaVisuals,
  buildArtboardRuntime,
  getQaState,
  queryByOrigId,
  seekDeclarativeMotion,
  syncAnimationSelection,
  wakeDeclarativeAnimationLoop,
} from './controlsRuntime.js';
import { NativeTimelinePlayer } from './timelinePlayer.js';
import { createTrackRuntimeAdapter } from './trackRuntime.js';
import { findSvgPathByOrigId, syncSelectedLayerHighlight } from './layers.js';
import { renderInspector, setInspectorOpen } from './inspector.js';
import { syncWorkbenchShell } from './workbenchShell.js';
import { getVisualZIndex, pushUndoSnapshot } from './canvasSelection.js';
import { queueSave, syncSummaryFromDoc } from './canvasPersistence.js';
import { renderAll } from './editorView.js';
import { renderCanvasMenu, setCanvasMenuOpen } from './canvasMenu.js';
import { enterSvgLayerEditMode, syncSvgLayerEditAfterRender } from './svgLayerEdit.js';
import { renderAssemblyEditOverlay } from './assembly.js';
import { focusNodeAt, getViewportWorldRect } from './camera.js';
import {
  computeArtboardLodPlan,
  getOrCreateVectorBlobUrl,
  releaseVectorBlobUrl,
  VIEWPORT_OVERSCAN_PX,
} from './vectorLod.js';
import { attachConnectionPorts } from './wires.js';
import { beginCanvasPerformance } from './performanceMetrics.js';
import { declaredMotionDuration } from '../animationDuration.js';
import { isArtboardReviewApproved } from '../reviews.js';

import { createCardFeedback, type CardFeedback } from './cardFeedback.js';
import { createCardTypeBadge } from './cardRegistry.js';
import {
  getArtboardNotice,
  resolveArtboardFeedback,
  setArtboardNotice,
} from './artboardFeedback.js';
import { isBlankArtboardPlaceholder } from './layerHelpers.js';
import { getNodeReviewStatus, openReviewPopover } from './reviewWorkflow.js';
import { originalPreviewId } from './qaPromptBuilder.js';
import {
  disposeAllParticleOverlays,
  disposeParticleOverlay,
  syncParticleOverlayForArtboard,
} from './particleOverlay.js';

const artboardFeedback = new WeakMap<HTMLElement, CardFeedback>();
const previewErrors = new WeakMap<HTMLElement, string>();

interface ArtboardDebugPreview {
  showPivots?: boolean;
  onionSkin?: boolean;
  flipX?: boolean;
  playbackRate?: number;
}

const debugPreviewByNode = new Map<string, ArtboardDebugPreview>();
const debugPreviewHandles = new Map<string, { refresh(): void; dispose(): void }>();
const playerCanvasIds = new WeakMap<NativeTimelinePlayer, string>();
const SVG_NS = 'http://www.w3.org/2000/svg';
const DEBUG_PREVIEW_INTERVAL_MS = 120;
const ONION_OFFSET_MS = 120;

export function getArtboardDebugPreview(nodeId: string): Readonly<ArtboardDebugPreview> {
  return debugPreviewByNode.get(nodeId) ?? {};
}

export function syncAllArtboardParticleOverlays(): void {
  if (!state.doc) {
    disposeAllParticleOverlays();
    return;
  }
  const activeId = state.selectedId;
  disposeAllParticleOverlays(activeId ?? undefined);
  for (const node of state.doc.nodes) {
    const frame = world.querySelector<HTMLElement>(
      `.artboard[data-node-id="${CSS.escape(node.id)}"] .artboard-frame`
    );
    if (frame) syncParticleOverlayForArtboard(node, frame);
  }
}

export function canPreviewOnionSkin(nodeId: string): boolean {
  const player = timelinePlayers.get(nodeId);
  return Boolean(player && (player.hasTracks || player.animations.length || player.smil));
}

export function setArtboardDebugPreview(nodeId: string, patch: ArtboardDebugPreview): void {
  const previous = getArtboardDebugPreview(nodeId);
  debugPreviewByNode.set(nodeId, { ...previous, ...patch });
  const frame = world.querySelector<HTMLElement>(
    `.artboard[data-node-id="${CSS.escape(nodeId)}"] .artboard-frame`
  );
  const node = state.doc?.nodes.find((entry) => entry.id === nodeId);
  if (!frame || !node) return;
  applyDebugMirror(nodeId, frame);
  if (patch.showPivots !== undefined || patch.onionSkin !== undefined)
    mountDebugOverlays(node, frame);
  else refreshArtboardDebugPreview(nodeId);
}

export function refreshArtboardDebugPreview(nodeId: string): void {
  debugPreviewHandles.get(nodeId)?.refresh();
}

function applyDebugMirror(nodeId: string, frame: HTMLElement) {
  if (getArtboardDebugPreview(nodeId).flipX) frame.dataset.previewFlipX = 'true';
  else delete frame.dataset.previewFlipX;
}

function disposeDebugPreview(nodeId: string) {
  debugPreviewHandles.get(nodeId)?.dispose();
  debugPreviewHandles.delete(nodeId);
}

function createPivotOverlay(frame: HTMLElement, runtime: ArtboardRuntime, nodeId: string) {
  const overlay = document.createElementNS(SVG_NS, 'svg');
  overlay.classList.add('artboard-pivot-overlay');
  overlay.setAttribute('aria-hidden', 'true');
  const markers = runtime.pivotDrivers.map(({ el, px, py }) => {
    const group = document.createElementNS(SVG_NS, 'g');
    const cross = document.createElementNS(SVG_NS, 'path');
    cross.setAttribute('d', 'M-5 0H5M0-5V5');
    group.append(cross);
    const id = originalPreviewId(el, nodeId);
    if (id) {
      const label = document.createElementNS(SVG_NS, 'text');
      label.setAttribute('x', '8');
      label.setAttribute('y', '-5');
      label.textContent = id.length > 28 ? id.slice(0, 27) + '…' : id;
      group.append(label);
    }
    overlay.append(group);
    return { el: el as SVGGraphicsElement, px, py, group };
  });
  frame.append(overlay);
  return {
    overlay,
    render() {
      const rect = frame.getBoundingClientRect();
      const { clientWidth: width, clientHeight: height } = frame;
      if (!rect.width || !rect.height || !width || !height) return;
      overlay.setAttribute('viewBox', `0 0 ${width} ${height}`);
      for (const { el, px, py, group } of markers) {
        const matrix = el.getScreenCTM?.();
        group.style.display = matrix ? '' : 'none';
        if (!matrix) continue;
        const screen = new DOMPoint(px, py).matrixTransform(matrix);
        const x = ((screen.x - rect.left) / rect.width) * width;
        const y = ((screen.y - rect.top) / rect.height) * height;
        group.setAttribute('transform', `translate(${x} ${y})`);
      }
    },
  };
}

function createOnionLayer(
  frame: HTMLElement,
  node: SvgArtboardNode,
  player: NativeTimelinePlayer,
  source: string,
  side: 'before' | 'after'
) {
  const host = document.createElement('div');
  host.className = 'artboard-onion-layer';
  host.dataset.onionSide = side;
  host.setAttribute('aria-hidden', 'true');
  frame.append(host);
  const svg = installShadowSvg(host, source);
  if (!svg) {
    host.remove();
    return undefined;
  }
  const runtime = buildArtboardRuntime(svg, node);
  const qa = getQaState(node.id);
  const adapter = createTrackRuntimeAdapter(svg, node, {
    animationId: player.activeAnimationId ?? activeAnimations.get(node.id),
    resolveTarget: queryByOrigId,
    onAffineClipOverrides: (overrides) => {
      applyControls(node, runtime, qa, undefined, {
        skipTrackReplay: true,
        trackOverrides: overrides,
      });
    },
  });
  const animations = svg.getAnimations?.({ subtree: true }) ?? [];
  for (const animation of animations) animation.pause();
  if (player.smil) svg.pauseAnimations();
  const offset = side === 'before' ? -ONION_OFFSET_MS : ONION_OFFSET_MS;
  return {
    render() {
      host.hidden = player.basePreviewMode;
      if (host.hidden) return;
      const { start, end, loop, displayTime } = player;
      const sampleTime = displayTime + offset;
      const duration = end - start;
      const time =
        loop && duration > 0
          ? start + ((((sampleTime - start) % duration) + duration) % duration)
          : Math.max(start, Math.min(end, sampleTime));
      if (adapter) {
        const mix = runtimes.get(node.id)?.trackAdapter?.getTrackMuteSolo?.();
        if (mix) adapter.setTrackMuteSolo?.(mix.muted, mix.soloTrackId);
        adapter.restoreBase();
      }
      applyControls(node, runtime, qa, undefined, { skipTrackReplay: true });
      adapter?.invalidateCache();
      adapter?.applyAt(time);
      for (const animation of animations) animation.currentTime = time;
      if (player.smil) svg.setCurrentTime(time / 1000);
    },
    dispose() {
      adapter?.dispose();
      for (const animation of animations) animation.cancel();
      host.remove();
    },
  };
}

function mountDebugOverlays(node: SvgArtboardNode, frame: HTMLElement) {
  disposeDebugPreview(node.id);
  const { showPivots, onionSkin } = getArtboardDebugPreview(node.id);
  if (!showPivots && !onionSkin) return;
  const runtime = runtimes.get(node.id);
  const player = timelinePlayers.get(node.id);
  if (!runtime || !player) return;
  const source = inlineCache.get(node.id)?.svg;
  const ghosts =
    onionSkin && source && canPreviewOnionSkin(node.id)
      ? [
          createOnionLayer(frame, node, player, source, 'before'),
          createOnionLayer(frame, node, player, source, 'after'),
        ]
      : [];
  const pivots =
    showPivots && runtime.pivotDrivers.length ? createPivotOverlay(frame, runtime, node.id) : undefined;
  if (!ghosts.length && !pivots) return;
  let timer: number | undefined;
  let lastUpdate = -Infinity;
  const refresh = () => {
    if (timer !== undefined || document.hidden) return;
    timer = window.setTimeout(
      () => {
        timer = undefined;
        if (!frame.isConnected || document.hidden) return;
        lastUpdate = performance.now();
        pivots?.render();
        for (const ghost of ghosts) ghost?.render();
      },
      Math.max(0, DEBUG_PREVIEW_INTERVAL_MS - (performance.now() - lastUpdate))
    );
  };
  const unsubscribe = player.subscribe(refresh);
  const observer =
    pivots && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(refresh) : undefined;
  observer?.observe(frame);
  debugPreviewHandles.set(node.id, {
    refresh,
    dispose() {
      unsubscribe();
      observer?.disconnect();
      window.clearTimeout(timer);
      pivots?.overlay.remove();
      for (const ghost of ghosts) ghost?.dispose();
    },
  });
  refresh();
}

function syncArtboardFeedback(
  el: HTMLElement,
  node: SvgArtboardNode,
  preview?: 'loading' | 'failed'
) {
  const { doc } = state;
  const visible = el.querySelector(
    '.artboard-svg-host:not([hidden]), .artboard-cold-img:not([hidden])'
  );
  const notice = doc && getArtboardNotice(doc.id, node.id);
  const blank = isBlankArtboardPlaceholder(node);
  const waitingForPreview = Boolean(notice?.waitsForPreview && !blank && (preview || !visible));
  const showingNotice = Boolean(
    notice &&
      (notice.feedback.tone === 'active' ||
        (!waitingForPreview &&
          !preview &&
          !node.generationPending &&
          node.workStatus !== 'repairing'))
  );
  const result = showingNotice ? notice : undefined;
  if (result?.highlight) el.dataset.activity = result.highlight;
  else if (
    (waitingForPreview && notice && preview === 'loading') ||
    (node.workStatus === 'repairing' && preview !== 'failed') ||
    result?.feedback.tone === 'active'
  )
    el.dataset.activity = 'active';
  else delete el.dataset.activity;
  if (result?.highlight && !result.expiresAt && result.highlight !== 'failed' && doc) {
    result.expiresAt = Date.now() + 6500;
    window.setTimeout(() => {
      if (getArtboardNotice(doc.id, node.id) !== result) return;
      setArtboardNotice(doc.id, node.id);
      if (state.doc?.id === doc.id && el.isConnected) {
        const latest = state.doc.nodes.find((entry) => entry.id === node.id);
        if (latest) syncArtboardFeedback(el, latest);
      }
    }, 6500);
  }
  const feedback = result
    ? { ...result.feedback }
    : resolveArtboardFeedback({
        generationPending: node.generationPending,
        workStatus: node.workStatus,
        reviewApproved: isArtboardReviewApproved(node, doc?.items),
        awaitingGeneratedPreview: el.hasAttribute('data-awaiting-generated-preview'),
        awaitingActivityPreview: waitingForPreview,
        preview,
      });
  if (feedback && result?.highlight === 'failed' && !feedback.action) {
    feedback.action = {
      label: '查看验收',
      run: () => {
        setSingleSelection(node.id);
        focusNodeAt(node);
        setInspectorOpen(true, 'qa');
        renderAll();
      },
    };
  }
  if (feedback && preview === 'failed' && !result) {
    feedback.action = {
      label: '重试',
      run: () => {
        if (state.doc !== doc || !el.isConnected) return;
        previewErrors.delete(el);
        inlineCache.delete(node.id);
        releaseVectorBlobUrl(node.id);
        reconcileArtboardLod();
      },
    };
  }
  if (feedback && node.generationPending && !result && doc) {
    feedback.sublabel = feedback.sublabel || '等待外部 Agent 写入 SVG；若未在执行可直接移除';
    if (!feedback.action) {
      feedback.action = {
        label: '移除占位',
        run: () => {
          const canvasId = doc.id;
          void apiJson<{ canvas: SvgCanvasDocument }>(
            '/canvases/' +
              encodeURIComponent(canvasId) +
              '/artboards/' +
              encodeURIComponent(node.id),
            {
              method: 'DELETE',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ expectedRevision: state.doc?.revision }),
            }
          )
            .then((res) => {
              if (state.doc?.id === canvasId && mergeServerCanvasResponse(res.canvas)) {
                renderAll();
                showToast('已移除待生成占位画板');
              }
            })
            .catch((err) => showToast((err as Error).message || '移除占位失败', 'error'));
        },
      };
    }
  }
  const head = el.querySelector<HTMLElement>('.artboard-head')!;
  const showRepairOverlay = !result && node.workStatus === 'repairing' && preview !== 'failed';
  el.toggleAttribute('data-repair-overlay', showRepairOverlay);
  artboardFeedback
    .get(el)
    ?.show(feedback, !showRepairOverlay && (visible || result?.highlight) ? head : undefined);
}

const inFlightInline = new Map<
  string,
  Promise<{ contentHash: string; specSig: string; svg: string }>
>();
const pendingColdPreviews = new WeakMap<HTMLImageElement, { key: string }>();
const pendingLivePreviews = new WeakMap<HTMLElement, { key: string; token: symbol }>();
const retainedColdPreviews = new Set<HTMLImageElement>();
const MAX_RETAINED_COLD_PREVIEWS = 48;
let hoverPromoteTimer: number | undefined;
const specSignatureCache = new WeakMap<object, string>();

async function decodeColdImageSafely(img: HTMLImageElement, timeoutMs = 1500): Promise<boolean> {
  if (typeof img.decode !== 'function') {
    return img.complete && img.naturalWidth > 0;
  }
  let timeout: number | undefined;
  try {
    const decoded = await Promise.race<boolean>([
      img.decode().then(() => true),
      new Promise<boolean>((resolve) => {
        timeout = window.setTimeout(() => resolve(false), timeoutMs);
      }),
    ]);
    return decoded || (img.complete && img.naturalWidth > 0);
  } catch {
    return img.complete && img.naturalWidth > 0;
  } finally {
    window.clearTimeout(timeout);
  }
}

function nodeSpecSignature(node: SvgArtboardNode): string {
  const spec = node.spec;
  if (!spec) return '';
  let sig = specSignatureCache.get(spec);
  if (sig === undefined) {
    sig = JSON.stringify(spec);
    specSignatureCache.set(spec, sig);
  }
  return sig;
}

export function resetArtboardLodState() {
  for (const id of debugPreviewHandles.keys()) disposeDebugPreview(id);
  debugPreviewByNode.clear();
  inFlightInline.clear();
  retainedColdPreviews.clear();
  clearColdCoverCache();
  window.clearTimeout(hoverPromoteTimer);
  window.clearTimeout(state.lodTimer);
  state.lodTimer = undefined;
}

export function artboardSvg(nodeId: string) {
  return getArtboardSvgRoot(world, nodeId);
}

export function formatViewBox(node: SvgArtboardNode): string {
  const w = Math.round(node.viewBox.width * 10) / 10;
  const h = Math.round(node.viewBox.height * 10) / 10;
  return `${w}×${h}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return bytes + ' B';
  return (bytes / 1024).toFixed(1) + ' KB';
}

export function rawSvgUrl(canvasId: string, node: SvgArtboardNode): string {
  return (
    apiBase +
    '/canvases/' +
    encodeURIComponent(canvasId) +
    '/artboards/' +
    encodeURIComponent(node.id) +
    '/svg?v=' +
    encodeURIComponent(node.contentHash || String(state.doc?.revision ?? 1))
  );
}

async function fetchInlineArtboardSvg(
  canvasId: string,
  node: SvgArtboardNode
): Promise<{ contentHash: string; specSig: string; svg: string }> {
  const specSig = nodeSpecSignature(node);
  const cached = inlineCache.get(node.id);
  if (cached && cached.contentHash === node.contentHash && cached.specSig === specSig) {
    return cached;
  }
  const key = JSON.stringify([canvasId, node.id, node.contentHash, specSig]);
  let pending = inFlightInline.get(key);
  if (!pending) {
    const finish = beginCanvasPerformance('读取 SVG', node.title);
    pending = apiJson<{ contentHash: string; svg: string }>(
      '/canvases/' +
        encodeURIComponent(canvasId) +
        '/artboards/' +
        encodeURIComponent(node.id) +
        '/inline?v=' +
        encodeURIComponent(
          (node.contentHash || String(state.doc?.revision ?? 1)) + '-' + specSig.length
        ),
      { signal: AbortSignal.timeout(15_000) }
    )
      .then((payload) => {
        if (node.contentHash && payload.contentHash !== node.contentHash) {
          throw new Error('SVG revision changed while loading');
        }
        finish?.();
        const entry = { contentHash: payload.contentHash, specSig, svg: payload.svg };
        if (
          state.doc?.id === canvasId &&
          state.doc.nodes.some(
            (n) =>
              n.id === node.id &&
              n.contentHash === node.contentHash &&
              nodeSpecSignature(n) === specSig
          )
        ) {
          inlineCache.set(node.id, entry);
        }
        return entry;
      })
      .catch((error: unknown) => {
        finish?.('failed');
        throw error;
      })
      .finally(() => {
        inFlightInline.delete(key);
      });
    inFlightInline.set(key, pending);
  }
  return pending;
}

function disposeLiveArtboard(nodeId: string, host?: HTMLElement | null) {
  disposeDebugPreview(nodeId);
  disposeParticleOverlay(nodeId);
  if (host) {
    mounts.delete(host);
    pendingLivePreviews.delete(host);
    if (host.shadowRoot?.firstChild) host.shadowRoot.replaceChildren();
  }
  runtimes.get(nodeId)?.trackAdapter?.dispose();
  runtimes.delete(nodeId);
  const player = timelinePlayers.get(nodeId);
  if (player) {
    if (playerCanvasIds.get(player) === state.doc?.id) {
      const preview = getArtboardDebugPreview(nodeId);
      debugPreviewByNode.set(nodeId, { ...preview, playbackRate: player.speed });
    }
    player.dispose();
    timelinePlayers.delete(nodeId);
  }
  actionPulses.delete(nodeId);
  animatedArtboards.delete(nodeId);
}

function unloadColdPreview(img: HTMLImageElement) {
  img.removeAttribute('src');
  delete img.dataset.previewKey;
}

function retainColdPreview(img: HTMLImageElement) {
  if (!img.dataset.previewKey) {
    unloadColdPreview(img);
    return;
  }
  retainedColdPreviews.add(img);
  if (retainedColdPreviews.size <= MAX_RETAINED_COLD_PREVIEWS) return;
  const oldest = retainedColdPreviews.values().next().value!;
  retainedColdPreviews.delete(oldest);
  unloadColdPreview(oldest);
}

const resolvedAutoCoverTimes = new Map<string, number>();
const coldCoverBlobUrls = new Map<string, { key: string; url: string }>();
const MAX_CACHED_COLD_COVER_BLOBS = 64;
const fallbackRetryAfter = new Map<string, number>();
const MAX_CONCURRENT_COLD_COVERS = 4;
let activeColdCoverDownloads = 0;
const coldCoverWaiters: Array<() => void> = [];

async function withColdCoverSlot<T>(
  isCurrent: () => boolean,
  run: () => Promise<T>
): Promise<T | null> {
  if (!isCurrent()) return null;
  if (activeColdCoverDownloads >= MAX_CONCURRENT_COLD_COVERS) {
    await new Promise<void>((resolve) => {
      coldCoverWaiters.push(resolve);
    });
    if (!isCurrent()) {
      const next = coldCoverWaiters.shift();
      next?.();
      return null;
    }
  }
  activeColdCoverDownloads += 1;
  try {
    return await run();
  } finally {
    activeColdCoverDownloads = Math.max(0, activeColdCoverDownloads - 1);
    const next = coldCoverWaiters.shift();
    next?.();
  }
}

function autoCoverSig(canvasId: string, node: SvgArtboardNode): string {
  return `${canvasId}:${node.id}:${node.contentHash}:${nodeSpecSignature(node)}:${TRACK_SAMPLER_VERSION}`;
}

function getCachedColdCoverBlobUrl(nodeId: string, key: string): string | undefined {
  const entry = coldCoverBlobUrls.get(nodeId);
  if (!entry || entry.key !== key) return undefined;
  coldCoverBlobUrls.delete(nodeId);
  coldCoverBlobUrls.set(nodeId, entry);
  return entry.url;
}

function setColdCoverBlobUrl(nodeId: string, key: string, blob: Blob): string {
  const prev = coldCoverBlobUrls.get(nodeId);
  if (prev && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(prev.url);
  coldCoverBlobUrls.delete(nodeId);
  while (coldCoverBlobUrls.size >= MAX_CACHED_COLD_COVER_BLOBS) {
    const oldestKey = coldCoverBlobUrls.keys().next().value;
    if (!oldestKey) break;
    const oldest = coldCoverBlobUrls.get(oldestKey);
    if (oldest && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(oldest.url);
    coldCoverBlobUrls.delete(oldestKey);
  }
  const next = URL.createObjectURL(blob);
  coldCoverBlobUrls.set(nodeId, { key, url: next });
  return next;
}

function releaseColdCoverBlobUrl(nodeId: string) {
  const prev = coldCoverBlobUrls.get(nodeId);
  if (prev && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(prev.url);
  coldCoverBlobUrls.delete(nodeId);
  fallbackRetryAfter.delete(nodeId);
  const needle = `:${nodeId}:`;
  for (const sig of Array.from(resolvedAutoCoverTimes.keys())) {
    if (sig.includes(needle)) resolvedAutoCoverTimes.delete(sig);
  }
}

function clearColdCoverCache() {
  if (typeof URL.revokeObjectURL === 'function') {
    for (const entry of coldCoverBlobUrls.values()) {
      URL.revokeObjectURL(entry.url);
    }
  }
  coldCoverBlobUrls.clear();
  resolvedAutoCoverTimes.clear();
  fallbackRetryAfter.clear();
}

function parseCoverTimeHeader(res: Response): number | null {
  const raw = res.headers?.get?.('X-Maker-Cover-Time-Ms');
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

async function mountColdVectorImg(
  canvasId: string,
  node: SvgArtboardNode,
  coldImg: HTMLImageElement,
  host: HTMLElement,
  artboardEl: HTMLElement,
  key: string
) {
  if (pendingColdPreviews.get(coldImg)?.key === key) return;
  const pending = { key };
  pendingColdPreviews.set(coldImg, pending);
  const current = () =>
    artboardEl.isConnected &&
    state.doc?.id === canvasId &&
    pendingColdPreviews.get(coldImg) === pending &&
    artboardEl.dataset.lod === 'cold-img';
  const nextImg = coldImg.cloneNode() as HTMLImageElement;
  unloadColdPreview(nextImg);
  const finish = beginCanvasPerformance('解码 SVG 预览', node.title);
  try {
    const animated =
      node.capabilities?.hasAnimation ||
      node.capabilities?.hasTracks ||
      Boolean(node.spec?.timeline?.tracks?.length) ||
      node.spec?.timeline ||
      declaredMotionDuration(node.spec) > 0;
    let ready = false;
    let usedStaticFallback = false;
    if (animated) {
      const cachedCoverUrl = getCachedColdCoverBlobUrl(node.id, key);
      if (cachedCoverUrl) {
        nextImg.src = cachedCoverUrl;
        ready = await decodeColdImageSafely(nextImg, 12_000);
        if (!current()) return finish?.('cancelled');
      }
      if (!ready) {
        const at = node.coverTimeMs ?? 'auto';
        const coverUrl =
          rawSvgUrl(canvasId, node).replace('/svg?v=', '/cover.png?v=') +
          '&at=' +
          encodeURIComponent(at) +
          '&sv=' +
          TRACK_SAMPLER_VERSION;
        artboardEl.dataset.coverLoading = 'true';
        try {
          const downloaded = await withColdCoverSlot(current, async () => {
            const controller = typeof AbortController === 'function' ? new AbortController() : null;
            let coverTimer: number | undefined;
            try {
              return await new Promise<{ headerMs: number | null; blob: Blob } | null>(
                (resolve, reject) => {
                  coverTimer = window.setTimeout(() => {
                    controller?.abort();
                    reject(new Error('Cover download timed out'));
                  }, 12_000);
                  fetch(coverUrl, controller ? { signal: controller.signal } : undefined)
                    .then(async (res) => {
                      if (!res.ok) return resolve(null);
                      const headerMs = parseCoverTimeHeader(res);
                      const blob = await res.blob();
                      resolve({ headerMs, blob });
                    })
                    .catch(reject);
                }
              );
            } finally {
              if (coverTimer !== undefined) window.clearTimeout(coverTimer);
            }
          });
          if (!current()) return finish?.('cancelled');
          if (downloaded) {
            if (downloaded.headerMs !== null && node.coverTimeMs == null) {
              resolvedAutoCoverTimes.set(autoCoverSig(canvasId, node), downloaded.headerMs);
              timelinePlayers.get(node.id)?.setResolvedAutoCoverTime(downloaded.headerMs);
            }
            nextImg.src = setColdCoverBlobUrl(node.id, key, downloaded.blob);
            ready = await decodeColdImageSafely(nextImg, 12_000);
            if (!current()) return finish?.('cancelled');
          }
        } catch {
          /* Fall back cleanly to static SVG blob preview below */
        } finally {
          delete artboardEl.dataset.coverLoading;
        }
      }
    }
    if (!ready) {
      const cached = await fetchInlineArtboardSvg(canvasId, node);
      if (!current()) return finish?.('cancelled');
      nextImg.src = getOrCreateVectorBlobUrl(node.id, key, cached.svg);
      ready = await decodeColdImageSafely(nextImg);
      if (!current()) return finish?.('cancelled');
      if (animated) usedStaticFallback = true;
    }
    if (!ready) throw new Error('SVG preview could not be decoded');
    nextImg.dataset.previewKey = key;
    if (usedStaticFallback) {
      nextImg.dataset.previewFallback = 'static';
      fallbackRetryAfter.set(node.id, Date.now() + 8000);
    } else {
      delete nextImg.dataset.previewFallback;
      fallbackRetryAfter.delete(node.id);
    }
    nextImg.hidden = false;
    coldImg.replaceWith(nextImg);
    disposeLiveArtboard(node.id, host);
    host.hidden = true;
    delete artboardEl.dataset.mountedHash;
    delete artboardEl.dataset.mountedSpecSig;
    artboardEl.removeAttribute('data-awaiting-generated-preview');
    syncArtboardFeedback(
      artboardEl,
      state.doc?.nodes.find((current) => current.id === node.id) ?? node
    );
    applyNodeQaVisuals(node);
    finish?.();
  } catch {
    finish?.('failed');
    if (current()) {
      previewErrors.set(artboardEl, key);
      syncArtboardFeedback(
        artboardEl,
        state.doc?.nodes.find((current) => current.id === node.id) ?? node,
        'failed'
      );
    }
  } finally {
    if (pendingColdPreviews.get(coldImg) === pending) pendingColdPreviews.delete(coldImg);
  }
}

async function mountInlineSvg(
  canvasId: string,
  node: SvgArtboardNode,
  host: HTMLElement,
  coldImg: HTMLImageElement,
  artboardEl: HTMLElement,
  key: string
) {
  if (pendingLivePreviews.get(host)?.key === key) return;
  const token = Symbol();
  const pending = { key, token };
  pendingLivePreviews.set(host, pending);
  mounts.set(host, token);
  const current = () =>
    host.isConnected &&
    state.doc?.id === canvasId &&
    mounts.get(host) === token &&
    pendingLivePreviews.get(host) === pending &&
    artboardEl.dataset.lod === 'hot-live';
  let finish: ReturnType<typeof beginCanvasPerformance>;
  try {
    const cached = await fetchInlineArtboardSvg(canvasId, node);
    if (!current()) return;
    finish = beginCanvasPerformance('挂载 SVG 动效', node.title);
    disposeDebugPreview(node.id);
    const adopted = installShadowSvg(host, cached.svg);
    if (!adopted) throw new Error('Invalid inline SVG');
    adopted.setAttribute('data-rendered-content-hash', cached.contentHash);
    // CSS animations do not exist while the host is display:none.
    host.hidden = false;
    const runtime = buildArtboardRuntime(adopted, node);
    const resolvedAnim = resolveActiveAnimationTimeline(
      node.spec,
      activeAnimations.get(node.id) ?? null
    );
    if (resolvedAnim.activeAnimationId) {
      activeAnimations.set(node.id, resolvedAnim.activeAnimationId);
    }
    runtime.trackAdapter = createTrackRuntimeAdapter(adopted, node, {
      animationId: resolvedAnim.activeAnimationId,
      resolveTarget: queryByOrigId,
      onAffineClipOverrides: (overrides) => {
        const qa = getQaState(node.id);
        if (!qa.soloLayerId) {
          applyControls(node, runtime, qa, undefined, {
            skipTrackReplay: true,
            trackOverrides: overrides,
          });
        }
      },
    });
    const prevMuteSolo = runtimes.get(node.id)?.trackAdapter?.getTrackMuteSolo?.();
    if (prevMuteSolo && runtime.trackAdapter?.setTrackMuteSolo) {
      runtime.trackAdapter.setTrackMuteSolo(prevMuteSolo.muted, prevMuteSolo.soloTrackId);
    }
    runtimes.get(node.id)?.trackAdapter?.dispose();
    runtimes.set(node.id, runtime);
    const prevPlayer = timelinePlayers.get(node.id);
    const prevPlayerState = prevPlayer
      ? {
          active: prevPlayer.isActive,
          time: prevPlayer.displayTime,
          speed: prevPlayer.speed,
          previewFps: prevPlayer.previewFps,
          workRange: prevPlayer.workRange ? { ...prevPlayer.workRange } : null,
        }
      : null;
    prevPlayer?.dispose();
    const player = new NativeTimelinePlayer(
      adopted,
      resolvedAnim.timelineSpec,
      node.coverTimeMs,
      declaredMotionDuration(node.spec),
      resolvedAnim.loopMode
    );
    const coverSig = autoCoverSig(canvasId, node);
    const knownAutoMs = resolvedAutoCoverTimes.get(coverSig);
    if (knownAutoMs !== undefined) {
      player.setResolvedAutoCoverTime(knownAutoMs);
    } else if (player.available && node.coverTimeMs == null) {
      const coverProbeUrl =
        rawSvgUrl(canvasId, node).replace('/svg?v=', '/cover.png?v=') +
        '&at=auto&sv=' +
        TRACK_SAMPLER_VERSION;
      void fetch(coverProbeUrl)
        .then((res) => {
          if (!res.ok) return;
          const headerMs = parseCoverTimeHeader(res);
          if (headerMs === null) return;
          resolvedAutoCoverTimes.set(coverSig, headerMs);
          if (timelinePlayers.get(node.id) === player && state.doc?.id === canvasId) {
            player.setResolvedAutoCoverTime(headerMs);
          }
        })
        .catch(() => {
          /* Best-effort auto cover alignment */
        });
    }
    player.onSeek = (time) => {
      const current = state.doc?.nodes.find((entry) => entry.id === node.id);
      if (current && state.doc?.id === canvasId) seekDeclarativeMotion(current, time);
    };
    player.onPlayStateChange = (playing) => {
      if (playing) wakeDeclarativeAnimationLoop();
    };
    player.onBasePreviewChange = (baseMode) => {
      const qaState = getQaState(node.id);
      const changed = qaState.basePreviewMode !== baseMode;
      qaState.basePreviewMode = baseMode;
      if (baseMode) runtime.trackAdapter?.restoreBase();
      syncAnimationSelection();
      if (changed && state.selectedId === node.id && !inspectorPanel.hidden) {
        renderInspector();
      }
    };
    const initialQaState = getQaState(node.id);
    if (initialQaState.basePreviewMode) {
      player.setBasePreviewMode(true);
      runtime.trackAdapter?.restoreBase();
    }
    if (runtime.trackAdapter) {
      player.setPoseSink((time) => runtime.trackAdapter?.applyAt(time));
    }
    playerCanvasIds.set(player, canvasId);
    timelinePlayers.set(node.id, player);
    artboardEl.dataset.mountedHash = cached.contentHash;
    artboardEl.dataset.mountedSpecSig = cached.specSig;
    artboardEl.removeAttribute('data-awaiting-generated-preview');
    syncArtboardFeedback(
      artboardEl,
      state.doc?.nodes.find((current) => current.id === node.id) ?? node
    );
    applyNodeQaVisuals(node);
    coldImg.hidden = true;
    syncAnimationSelection();
    const playbackRate =
      prevPlayerState?.speed ?? getArtboardDebugPreview(node.id).playbackRate ?? 1;
    if (playbackRate !== 1) player.setSpeed(playbackRate);
    if (prevPlayerState) {
      if (prevPlayerState.previewFps !== null) player.setPreviewFps(prevPlayerState.previewFps);
      if (prevPlayerState.workRange) player.setWorkRange(prevPlayerState.workRange);
      if (prevPlayerState.active && Number.isFinite(prevPlayerState.time)) {
        player.seek(prevPlayerState.time);
      }
    }
    const qa = getQaState(node.id);
    if (qa.selectedLayerOrigId) {
      const path = findSvgPathByOrigId(adopted, qa.selectedLayerOrigId);
      if (path) qa.selectedLayerPath = path;
    }
    syncSelectedLayerHighlight(node);
    const frame = host.closest<HTMLElement>('.artboard-frame');
    if (frame) {
      mountDebugOverlays(node, frame);
      syncParticleOverlayForArtboard(node, frame);
    }
    if (state.selectedId === node.id) {
      syncWorkbenchShell();
      if (!inspectorPanel.hidden) renderInspector();
    }
    if (state.editingSvgLayoutNodeId === node.id) {
      syncSvgLayerEditAfterRender();
    }
    finish?.();
  } catch {
    finish?.('failed');
    if (current()) {
      previewErrors.set(artboardEl, key);
      syncArtboardFeedback(
        artboardEl,
        state.doc?.nodes.find((current) => current.id === node.id) ?? node,
        'failed'
      );
    }
  } finally {
    if (pendingLivePreviews.get(host) === pending) pendingLivePreviews.delete(host);
  }
}

export function reconcileArtboardLod() {
  if (!state.doc) return;
  const nodes = state.doc.nodes;
  const moving = canvas.hasAttribute('data-camera-interacting');
  const plan = computeArtboardLodPlan({
    nodes,
    viewportWorld: getViewportWorldRect(VIEWPORT_OVERSCAN_PX),
    selectedIds,
    hoveredId: moving ? undefined : state.hoveredArtboard,
    editingAssemblyId: state.editingAssemblyId ?? state.editingSvgLayoutNodeId,
    hotLruIds: state.hotLruIds,
    globalMotion: state.globalMotion,
  });
  state.hotLruIds = plan.nextHotLruIds;

  const artboardEls = new Map<string, HTMLElement>();
  for (const el of world.querySelectorAll<HTMLElement>('.artboard[data-node-id]')) {
    const id = el.dataset.nodeId;
    if (id) artboardEls.set(id, el);
  }

  for (const node of nodes) {
    const el = artboardEls.get(node.id);
    if (!el) continue;
    const previousTier = el.dataset.lod;
    let tier =
      state.editingSvgLayoutNodeId === node.id
        ? 'hot-live'
        : (plan.tiers.get(node.id) ?? 'cold-img');
    if (moving) {
      if (previousTier === 'hot-live') tier = previousTier;
      else if (tier === 'hot-live') tier = 'cold-img';
    }
    if (previousTier !== tier) el.dataset.lod = tier;
    const coldImg = el.querySelector<HTMLImageElement>('.artboard-cold-img');
    const host = el.querySelector<HTMLElement>('.artboard-svg-host');
    if (!coldImg || !host) continue;
    if (tier !== 'culled') retainedColdPreviews.delete(coldImg);

    const blank = isBlankArtboardPlaceholder(node);
    if (node.generationPending || blank || tier === 'culled') {
      pendingColdPreviews.delete(coldImg);
      if (!host.hidden || pendingLivePreviews.has(host)) disposeLiveArtboard(node.id, host);
      delete el.dataset.mountedHash;
      delete el.dataset.mountedSpecSig;
      coldImg.hidden = true;
      host.hidden = true;
      if (node.generationPending) el.setAttribute('data-awaiting-generated-preview', '');
      else if (blank) el.removeAttribute('data-awaiting-generated-preview');
      if (tier === 'culled' && previousTier !== tier) retainColdPreview(coldImg);
      syncArtboardFeedback(el, node);
      continue;
    }

    const specSig = nodeSpecSignature(node);
    const key = JSON.stringify([node.contentHash, specSig, node.coverTimeMs ?? null]);
    if (tier === 'cold-img') {
      pendingLivePreviews.delete(host);
      const fallbackExpired =
        coldImg.dataset.previewFallback === 'static' &&
        Date.now() >= (fallbackRetryAfter.get(node.id) ?? 0);
      if (coldImg.dataset.previewKey === key && !fallbackExpired) {
        if (coldImg.hidden || !host.hidden) {
          coldImg.hidden = false;
          disposeLiveArtboard(node.id, host);
          host.hidden = true;
          delete el.dataset.mountedHash;
          delete el.dataset.mountedSpecSig;
          applyNodeQaVisuals(node);
        }
      } else {
        const failed = previewErrors.get(el) === key;
        const hasCachedColdPreview = Boolean(getCachedColdCoverBlobUrl(node.id, key));
        if (moving && !hasCachedColdPreview) {
          if (!failed) syncArtboardFeedback(el, node, 'loading');
          continue;
        }
        syncArtboardFeedback(el, node, failed ? 'failed' : 'loading');
        if (!failed) void mountColdVectorImg(state.doc.id, node, coldImg, host, el, key);
        continue;
      }
    } else {
      pendingColdPreviews.delete(coldImg);
      if (
        runtimes.has(node.id) &&
        el.dataset.mountedHash === node.contentHash &&
        el.dataset.mountedSpecSig === specSig
      ) {
        timelinePlayers.get(node.id)?.setCoverTime(node.coverTimeMs);
        if (host.hidden || !coldImg.hidden) {
          host.hidden = false;
          coldImg.hidden = true;
          applyNodeQaVisuals(node);
        }
      } else {
        const failed = previewErrors.get(el) === key;
        syncArtboardFeedback(el, node, failed ? 'failed' : 'loading');
        if (!failed) void mountInlineSvg(state.doc.id, node, host, coldImg, el, key);
        continue;
      }
    }
    el.removeAttribute('data-awaiting-generated-preview');
    syncArtboardFeedback(el, node);
  }
}

export function scheduleLodReconcile() {
  if (state.lodTimer !== undefined) return;
  const delay = canvas.hasAttribute('data-camera-interacting') ? 96 : 16;
  state.lodTimer = window.setTimeout(() => {
    state.lodTimer = undefined;
    reconcileArtboardLod();
  }, delay);
}

export function startInlineArtboardRename(node: SvgArtboardNode, titleEl: HTMLElement) {
  const canvasId = state.doc?.id;
  const findCurrent = () =>
    state.doc?.id === canvasId ? state.doc?.nodes.find((entry) => entry.id === node.id) : undefined;
  const current = findCurrent();
  if (!current) return;
  if (current.locked) {
    showToast('画板已锁定，请先解锁后再重命名');
    return;
  }
  if (titleEl.querySelector('input')) return;
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'artboard-title-input';
  input.value = current.title;
  input.addEventListener('pointerdown', (ev) => ev.stopPropagation());
  input.addEventListener('click', (ev) => ev.stopPropagation());
  input.addEventListener('dblclick', (ev) => ev.stopPropagation());
  titleEl.replaceChildren(input);
  input.focus();
  input.select();
  let done = false;
  const commit = () => {
    if (done) return;
    done = true;
    const latest = findCurrent();
    if (!latest) return;
    const next = input.value.trim() || latest.title;
    if (!latest.locked && next !== latest.title) {
      pushUndoSnapshot();
      latest.title = next;
      queueSave();
    }
    titleEl.textContent = latest.title;
    renderAll();
  };
  input.addEventListener('blur', commit);
  input.addEventListener('keydown', (ke) => {
    ke.stopPropagation();
    if (ke.key === 'Enter') {
      ke.preventDefault();
      input.blur();
    } else if (ke.key === 'Escape') {
      ke.preventDefault();
      done = true;
      input.blur();
      titleEl.textContent = findCurrent()?.title ?? current.title;
      renderAll();
    }
  });
}

export function renameCurrentCanvas() {
  if (!state.doc) return;
  setCanvasMenuOpen(false);
  if (canvasTitleText.querySelector('input')) return;
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'canvas-title-input';
  input.value = state.doc.title;
  input.addEventListener('pointerdown', (ev) => ev.stopPropagation());
  input.addEventListener('click', (ev) => ev.stopPropagation());
  input.addEventListener('dblclick', (ev) => ev.stopPropagation());
  canvasTitleText.replaceChildren(input);
  input.focus();
  input.select();
  let done = false;
  const commit = () => {
    if (done || !state.doc) return;
    done = true;
    const next = input.value.trim().slice(0, 120);
    if (next && next !== state.doc.title) {
      state.doc.title = next;
      syncSummaryFromDoc(state.doc);
      queueSave();
      showToast('已重命名画布为：' + state.doc.title);
    }
    canvasTitleText.textContent = state.doc.title;
    renderCanvasMenu();
  };
  input.addEventListener('blur', commit);
  input.addEventListener('keydown', (ke) => {
    ke.stopPropagation();
    if (ke.key === 'Enter') {
      ke.preventDefault();
      input.blur();
    } else if (ke.key === 'Escape') {
      ke.preventDefault();
      done = true;
      input.blur();
      canvasTitleText.textContent = state.doc?.title || '未命名画布';
    }
  });
}

export function renderArtboards() {
  const nodes = state.doc?.nodes ?? [];
  const items = state.doc?.items ?? [];
  emptyState.hidden = nodes.length > 0 || items.length > 0;
  const validIds = new Set(nodes.map((n) => n.id));
  for (const existing of Array.from(world.querySelectorAll<HTMLElement>('.artboard'))) {
    const id = existing.dataset.nodeId || '';
    if (!validIds.has(id)) {
      const host = existing.querySelector<HTMLElement>('.artboard-svg-host');
      disposeLiveArtboard(id, host);
      releaseVectorBlobUrl(id);
      releaseColdCoverBlobUrl(id);
      inlineCache.delete(id);
      qaStates.delete(id);
      debugPreviewByNode.delete(id);
      if (state.doc) setArtboardNotice(state.doc.id, id);
      artboardFeedback.get(existing)?.dispose();
      existing.remove();
      if (state.hoveredArtboard === id) state.hoveredArtboard = undefined;
    }
  }
  if (!state.doc) return;

  for (const node of nodes) {
    let el = world.querySelector<HTMLElement>(`.artboard[data-node-id="${node.id}"]`);
    const specSig = nodeSpecSignature(node);
    if (!el) {
      el = document.createElement('div');
      el.className = 'artboard';
      el.dataset.nodeId = node.id;
      el.addEventListener('pointerenter', () => {
        window.clearTimeout(hoverPromoteTimer);
        hoverPromoteTimer = window.setTimeout(() => {
          if (!el?.isConnected || state.interaction) return;
          state.hoveredArtboard = node.id;
          reconcileArtboardLod();
          syncAnimationSelection();
        }, 90);
      });
      el.addEventListener('pointerleave', () => {
        window.clearTimeout(hoverPromoteTimer);
        if (state.hoveredArtboard === node.id) {
          state.hoveredArtboard = undefined;
          scheduleLodReconcile();
          syncAnimationSelection();
        }
      });

      const head = document.createElement('div');
      head.className = 'artboard-head';
      const headLeft = document.createElement('div');
      headLeft.className = 'artboard-head-left';
      const headRight = document.createElement('div');
      headRight.className = 'artboard-head-right';
      const typeBadge = createCardTypeBadge('svg', { size: 11 });
      const lockBadge = document.createElement('span');
      lockBadge.className = 'artboard-lock-badge';
      lockBadge.title = '已锁定（Shift+L 解锁）';
      lockBadge.append(makeSvgIcon('lock'));
      lockBadge.hidden = true;
      const titleEl = document.createElement('span');
      titleEl.className = 'artboard-title';
      const frozenBadge = document.createElement('span');
      frozenBadge.className = 'artboard-frozen-badge';
      frozenBadge.hidden = true;
      const metaEl = document.createElement('span');
      metaEl.className = 'artboard-meta';
      const kindEl = document.createElement('span');
      kindEl.className = 'artboard-kind';
      const qaDot = document.createElement('span');
      qaDot.className = 'qa-dot';
      const reviewDot = document.createElement('button');
      reviewDot.type = 'button';
      reviewDot.className = 'artboard-review-dot';
      reviewDot.hidden = true;
      reviewDot.addEventListener('pointerdown', (ev) => ev.stopPropagation());
      headLeft.append(typeBadge, lockBadge, titleEl, metaEl);
      headRight.append(frozenBadge, kindEl, reviewDot, qaDot);
      head.append(headLeft, headRight);

      const frame = document.createElement('div');
      frame.className = 'artboard-frame';

      const placeholder = document.createElement('div');
      placeholder.className = 'artboard-placeholder';
      const coldImg = document.createElement('img');
      coldImg.className = 'artboard-cold-img';
      coldImg.decoding = 'async';
      coldImg.draggable = false;
      coldImg.alt = '';
      coldImg.hidden = true;
      const host = document.createElement('div');
      host.className = 'artboard-svg-host';
      host.hidden = true;
      frame.append(placeholder, coldImg, host);
      artboardFeedback.set(el, createCardFeedback(frame));
      el.append(head, frame);

      for (const corner of ['nw', 'ne', 'sw', 'se']) {
        const handle = document.createElement('div');
        handle.className = 'resize-handle';
        handle.dataset.corner = corner;
        el.append(handle);
      }
      attachConnectionPorts(el, node.id);
      world.append(el);
    }

    el.dataset.selected = String(selectedIds.has(node.id));
    el.dataset.locked = String(Boolean(node.locked));
    el.dataset.editingAssembly = String(state.editingAssemblyId === node.id);
    el.dataset.contentHash = node.contentHash;
    el.dataset.specSig = specSig;
    el.style.zIndex = String(getVisualZIndex(state.doc, node.id));
    el.style.left = node.x + 'px';
    el.style.top = node.y + 'px';
    el.style.width = node.width + 'px';
    el.style.height = node.height + 'px';

    const lockBadge = el.querySelector<HTMLElement>('.artboard-lock-badge');
    if (lockBadge) lockBadge.hidden = !node.locked;

    const frozenBadge = el.querySelector<HTMLElement>('.artboard-frozen-badge');
    if (frozenBadge) {
      const hasFrozen = Boolean(node.baseFrozenHash);
      if (hasFrozen) {
        const stale = Boolean(node.contentHash && node.baseFrozenHash !== node.contentHash);
        frozenBadge.hidden = false;
        frozenBadge.dataset.state = stale ? 'stale' : 'frozen';
        frozenBadge.textContent = stale ? '新底稿' : '已冻结';
        frozenBadge.title = stale
          ? '源 SVG 字节已变化，可在右侧「验收」对照或同步轨道底稿'
          : '皮骨分离模式：底稿已冻结，可独立编辑轨道而不改动原画';
      } else {
        frozenBadge.hidden = true;
      }
    }

    const titleEl = el.querySelector<HTMLElement>('.artboard-title')!;
    if (!titleEl.querySelector('input')) {
      titleEl.textContent = node.title;
      titleEl.title = node.locked ? `${node.title} · 已锁定` : `${node.title} · 双击重命名画板`;
      titleEl.onpointerdown = (ev) => {
        if (ev.button === 0 && ev.detail >= 2 && !state.spaceHeld) {
          ev.stopPropagation();
          ev.preventDefault();
          startInlineArtboardRename(node, titleEl);
        }
      };
      titleEl.ondblclick = (ev) => {
        ev.stopPropagation();
        startInlineArtboardRename(node, titleEl);
      };
    }
    const metaEl = el.querySelector<HTMLElement>('.artboard-meta')!;
    metaEl.textContent = formatViewBox(node);
    const kind = node.capabilities?.kind || 'static';
    const kindEl = el.querySelector<HTMLElement>('.artboard-kind')!;
    kindEl.dataset.kind = kind;
    kindEl.textContent = KIND_LABELS[kind] || '静态';
    const qaDot = el.querySelector<HTMLElement>('.qa-dot')!;
    qaDot.dataset.status = node.qa?.status || 'pass';
    const reviewDot = el.querySelector<HTMLButtonElement>('.artboard-review-dot');
    if (reviewDot) {
      const rev = getNodeReviewStatus(state.doc, node.id);
      if (rev) {
        reviewDot.hidden = false;
        reviewDot.dataset.status = rev.status;
        const revLabel =
          rev.status === 'open'
            ? `待返修（${rev.count}）· 点击查看评审`
            : rev.status === 'revised'
              ? `已修改 · 点击复审`
              : `已通过评审`;
        reviewDot.dataset.tooltip = revLabel;
        reviewDot.setAttribute('aria-label', revLabel);
        reviewDot.onclick = (ev) => {
          ev.stopPropagation();
          setSingleSelection(rev.stampId);
          openReviewPopover(rev.stampId, rev.status === 'open');
        };
      } else {
        reviewDot.hidden = true;
        reviewDot.onclick = null;
      }
    }

    const frame = el.querySelector<HTMLElement>('.artboard-frame')!;
    applyDebugMirror(node.id, frame);
    frame.title = node.workStatus === 'repairing'
      ? ['返修中', node.repairTask?.summary].filter(Boolean).join(' · ')
      : node.deliveredAssetPath
        ? '已交付：' + node.deliveredAssetPath
        : node.sourceAssetPath
          ? '来源：' + node.sourceAssetPath
          : node.svgPath;

    const placeholder = el.querySelector<HTMLElement>('.artboard-placeholder')!;
    el.toggleAttribute('data-generation-pending', Boolean(node.generationPending));
    if (node.generationPending) {
      frame.dataset.generatingTheme = 'svg-blueprint';
    } else if (frame.dataset.generatingTheme === 'svg-blueprint') {
      delete frame.dataset.generatingTheme;
    }
    if (node.generationPending || node.workStatus) {
      placeholder.hidden = true;
    } else if (isBlankArtboardPlaceholder(node)) {
      placeholder.hidden = false;
      placeholder.textContent = `空白 SVG · ${formatViewBox(node)}`;
    } else {
      placeholder.hidden = true;
    }

    renderAssemblyEditOverlay(node, frame);
    frame.ondblclick = (ev) => {
      if (node.assembly || node.generationPending || state.editingAssemblyId) return;
      ev.stopPropagation();
      enterSvgLayerEditMode(node.id);
    };
  }

  reconcileArtboardLod();
  syncSvgLayerEditAfterRender();
}

export function switchArtboardAnimation(
  nodeId: string,
  animationId: string,
  options?: { autoPlay?: boolean }
): boolean {
  const doc = state.doc;
  if (!doc) return false;
  const node = doc.nodes.find((entry) => entry.id === nodeId);
  if (!node) return false;
  const canvasId = doc.id;
  const resolved = resolveActiveAnimationTimeline(node.spec, animationId);
  const autoPlay = options?.autoPlay ?? true;

  if (resolved.isMultiClip && resolved.activeAnimationId) {
    activeAnimations.set(nodeId, resolved.activeAnimationId);
    const runtime = runtimes.get(nodeId);
    if (runtime) {
      disposeDebugPreview(nodeId);
      const prevMuteSolo = runtime.trackAdapter?.getTrackMuteSolo?.();
      runtime.trackAdapter?.restoreBase();
      runtime.trackAdapter?.dispose();
      runtime.trackAdapter = createTrackRuntimeAdapter(runtime.svg, node, {
        animationId: resolved.activeAnimationId,
        resolveTarget: queryByOrigId,
        onAffineClipOverrides: (overrides) => {
          const qa = getQaState(node.id);
          if (!qa.soloLayerId) {
            applyControls(node, runtime, qa, undefined, {
              skipTrackReplay: true,
              trackOverrides: overrides,
            });
          }
        },
      });
      if (prevMuteSolo && runtime.trackAdapter?.setTrackMuteSolo) {
        runtime.trackAdapter.setTrackMuteSolo(prevMuteSolo.muted, prevMuteSolo.soloTrackId);
      }

      // Apply optional per-animation control presets (e.g. expression / pose state)
      if (resolved.activeClip?.controlOverrides) {
        const qa = getQaState(nodeId);
        for (const [k, v] of Object.entries(resolved.activeClip.controlOverrides)) {
          qa.values[k] = v;
        }
        applyControls(node, runtime, qa);
      }

      const prevPlayer = timelinePlayers.get(nodeId);
      const prevSpeed = prevPlayer?.speed ?? 1;
      const prevPreviewFps = prevPlayer?.previewFps ?? null;
      prevPlayer?.dispose();

      const player = new NativeTimelinePlayer(
        runtime.svg,
        resolved.timelineSpec,
        node.coverTimeMs,
        declaredMotionDuration(node.spec),
        resolved.loopMode
      );
      player.onSeek = (time) => {
        const current = state.doc?.nodes.find((entry) => entry.id === node.id);
        if (current && state.doc?.id === canvasId) seekDeclarativeMotion(current, time);
      };
      player.onPlayStateChange = (playing) => {
        if (playing) wakeDeclarativeAnimationLoop();
      };
      player.onBasePreviewChange = (baseMode) => {
        const qaState = getQaState(node.id);
        const changed = qaState.basePreviewMode !== baseMode;
        qaState.basePreviewMode = baseMode;
        if (baseMode) runtime.trackAdapter?.restoreBase();
        syncAnimationSelection();
        if (changed && state.selectedId === node.id && !inspectorPanel.hidden) {
          renderInspector();
        }
      };
      if (prevSpeed !== 1) player.setSpeed(prevSpeed);
      if (prevPreviewFps !== null) player.setPreviewFps(prevPreviewFps);
      if (runtime.trackAdapter) {
        player.setPoseSink((time) => runtime.trackAdapter?.applyAt(time));
      }
      playerCanvasIds.set(player, canvasId);
      timelinePlayers.set(nodeId, player);
      syncAnimationSelection();
      if (autoPlay) {
        player.replay(resolved.activeClip?.segmentId);
      } else {
        player.seek(player.start);
        player.pause();
      }
      const frame = (runtime.svg.getRootNode() as ShadowRoot).host?.closest<HTMLElement>(
        '.artboard-frame'
      );
      if (frame) mountDebugOverlays(node, frame);
    }
    syncWorkbenchShell();
    if (!inspectorPanel.hidden) renderInspector();
    return true;
  }

  // Legacy single-timeline / CSS-animated artboard: switch segment directly if matching!
  const player = timelinePlayers.get(nodeId);
  if (player) {
    if (animationId === '__all__') {
      player.selectSegment(undefined);
      if (autoPlay) player.replay();
      else {
        player.seek(0);
        player.pause();
      }
    } else if (player.segments.some((seg) => seg.id === animationId)) {
      if (autoPlay) player.replay(animationId);
      else {
        player.selectSegment(animationId);
        player.pause();
      }
    }
    syncWorkbenchShell();
    if (!inspectorPanel.hidden) renderInspector();
    return true;
  }
  return false;
}
