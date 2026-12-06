import type { SvgArtboardNode } from '../model.js';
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
  animatedArtboards,
  apiBase,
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
  applyNodeQaVisuals,
  buildArtboardRuntime,
  getQaState,
  seekDeclarativeMotion,
  syncAnimationSelection,
} from './controlsRuntime.js';
import { NativeTimelinePlayer } from './timelinePlayer.js';
import { findSvgPathByOrigId, syncSelectedLayerHighlight } from './layers.js';
import { renderInspector, setInspectorOpen } from './inspector.js';
import { getVisualZIndex, pushUndoSnapshot } from './canvasSelection.js';
import { queueSave, syncSummaryFromDoc } from './canvasPersistence.js';
import { renderAll } from './editorView.js';
import { renderCanvasMenu, setCanvasMenuOpen } from './canvasMenu.js';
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

import { createCardFeedback, type CardFeedback } from './cardFeedback.js';
import {
  getArtboardNotice,
  resolveArtboardFeedback,
  setArtboardNotice,
} from './artboardFeedback.js';
import { isBlankArtboardPlaceholder } from './layerHelpers.js';

const artboardFeedback = new WeakMap<HTMLElement, CardFeedback>();
const previewErrors = new WeakMap<HTMLElement, string>();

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
        repairSummary: node.repairTask?.summary,
        awaitingGeneratedPreview: el.hasAttribute('data-awaiting-generated-preview'),
        awaitingActivityPreview: waitingForPreview,
        preview,
        hasPreview: Boolean(visible),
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
  const head = el.querySelector<HTMLElement>('.artboard-head')!;
  artboardFeedback.get(el)?.show(feedback, visible || result?.highlight ? head : undefined);
}

const inFlightInline = new Map<
  string,
  Promise<{ contentHash: string; specSig: string; svg: string }>
>();
const pendingColdPreviews = new WeakMap<HTMLImageElement, { key: string }>();
const pendingLivePreviews = new WeakMap<HTMLElement, { key: string; token: symbol }>();
const retainedColdPreviews = new Set<HTMLImageElement>();
const MAX_RETAINED_COLD_PREVIEWS = 12;
let hoverPromoteTimer: number | undefined;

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
  return node.spec ? JSON.stringify(node.spec) : '';
}

export function resetArtboardLodState() {
  inFlightInline.clear();
  retainedColdPreviews.clear();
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
  if (host) {
    mounts.delete(host);
    pendingLivePreviews.delete(host);
    if (host.shadowRoot?.firstChild) host.shadowRoot.replaceChildren();
  }
  runtimes.delete(nodeId);
  timelinePlayers.get(nodeId)?.dispose();
  timelinePlayers.delete(nodeId);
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
      node.spec?.timeline ||
      declaredMotionDuration(node.spec) > 0;
    let ready = false;
    if (animated) {
      const at = node.coverTimeMs ?? 'auto';
      nextImg.src =
        rawSvgUrl(canvasId, node).replace('/svg?v=', '/cover.png?v=') +
        '&at=' +
        encodeURIComponent(at);
      ready = await decodeColdImageSafely(nextImg, 12_000);
      if (!current()) return finish?.('cancelled');
    }
    if (!ready) {
      const cached = await fetchInlineArtboardSvg(canvasId, node);
      if (!current()) return finish?.('cancelled');
      nextImg.src = getOrCreateVectorBlobUrl(node.id, key, cached.svg);
      ready = await decodeColdImageSafely(nextImg);
      if (!current()) return finish?.('cancelled');
    }
    if (!ready) throw new Error('SVG preview could not be decoded');
    nextImg.dataset.previewKey = key;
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
    const adopted = installShadowSvg(host, cached.svg);
    if (!adopted) throw new Error('Invalid inline SVG');
    adopted.setAttribute('data-rendered-content-hash', cached.contentHash);
    // CSS animations do not exist while the host is display:none.
    host.hidden = false;
    const runtime = buildArtboardRuntime(adopted, node);
    runtimes.set(node.id, runtime);
    timelinePlayers.get(node.id)?.dispose();
    const player = new NativeTimelinePlayer(
      adopted,
      node.spec?.timeline,
      node.coverTimeMs,
      declaredMotionDuration(node.spec)
    );
    player.onSeek = (time) => {
      const current = state.doc?.nodes.find((entry) => entry.id === node.id);
      if (current && state.doc?.id === canvasId) seekDeclarativeMotion(current, time);
    };
    timelinePlayers.set(node.id, player);
    artboardEl.dataset.mountedHash = cached.contentHash;
    artboardEl.dataset.mountedSpecSig = cached.specSig;
    artboardEl.removeAttribute('data-awaiting-generated-preview');
    coldImg.hidden = true;
    syncArtboardFeedback(
      artboardEl,
      state.doc?.nodes.find((current) => current.id === node.id) ?? node
    );
    applyNodeQaVisuals(node);
    syncAnimationSelection();
    const qa = getQaState(node.id);
    if (qa.selectedLayerOrigId) {
      const path = findSvgPathByOrigId(adopted, qa.selectedLayerOrigId);
      if (path) qa.selectedLayerPath = path;
    }
    syncSelectedLayerHighlight(node);
    if (state.selectedId === node.id && !inspectorPanel.hidden) renderInspector();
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
    editingAssemblyId: state.editingAssemblyId,
    hotLruIds: state.hotLruIds,
    globalMotion: state.globalMotion,
  });
  state.hotLruIds = plan.nextHotLruIds;

  for (const node of nodes) {
    const el = world.querySelector<HTMLElement>(`.artboard[data-node-id="${node.id}"]`);
    if (!el) continue;
    const previousTier = el.dataset.lod;
    let tier = plan.tiers.get(node.id) ?? 'cold-img';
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
      if (coldImg.dataset.previewKey === key) {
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
      inlineCache.delete(id);
      qaStates.delete(id);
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
      const lockBadge = document.createElement('span');
      lockBadge.className = 'artboard-lock-badge';
      lockBadge.title = '已锁定（Shift+L 解锁）';
      lockBadge.append(makeSvgIcon('lock'));
      lockBadge.hidden = true;
      const titleEl = document.createElement('span');
      titleEl.className = 'artboard-title';
      const metaEl = document.createElement('span');
      metaEl.className = 'artboard-meta';
      const kindEl = document.createElement('span');
      kindEl.className = 'artboard-kind';
      const qaDot = document.createElement('span');
      qaDot.className = 'qa-dot';
      head.append(lockBadge, titleEl, metaEl, kindEl, qaDot);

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

    const frame = el.querySelector<HTMLElement>('.artboard-frame')!;
    frame.title = node.deliveredAssetPath
      ? '已交付：' + node.deliveredAssetPath
      : node.sourceAssetPath
        ? '来源：' + node.sourceAssetPath
        : node.svgPath;

    const placeholder = el.querySelector<HTMLElement>('.artboard-placeholder')!;
    el.toggleAttribute('data-generation-pending', Boolean(node.generationPending));
    if (node.generationPending || node.workStatus) {
      placeholder.hidden = true;
    } else if (isBlankArtboardPlaceholder(node)) {
      placeholder.hidden = false;
      placeholder.textContent = `空白 SVG · ${formatViewBox(node)}`;
    } else {
      placeholder.hidden = true;
    }

    renderAssemblyEditOverlay(node, frame);
  }

  reconcileArtboardLod();
}
