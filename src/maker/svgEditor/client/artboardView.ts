import type { SvgArtboardNode } from '../model.js';
import { getArtboardSvgRoot, installShadowSvg } from './shadowSvg.js';
import {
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
  state,
  timelinePlayers,
} from './editorState.js';
import { apiJson, showToast } from './api.js';
import {
  applyNodeQaVisuals,
  buildArtboardRuntime,
  getQaState,
  syncAnimationSelection,
} from './controlsRuntime.js';
import { NativeTimelinePlayer } from './timelinePlayer.js';
import { findSvgPathByOrigId, syncSelectedLayerHighlight } from './layers.js';
import { renderInspector } from './inspector.js';
import { getVisualZIndex, pushUndoSnapshot } from './canvasSelection.js';
import { queueSave, syncSummaryFromDoc } from './canvasPersistence.js';
import { renderAll } from './editorView.js';
import { renderCanvasMenu, setCanvasMenuOpen } from './canvasMenu.js';
import { renderAssemblyEditOverlay } from './assembly.js';
import { getViewportWorldRect } from './camera.js';
import {
  computeArtboardLodPlan,
  getOrCreateVectorBlobUrl,
  releaseVectorBlobUrl,
  VIEWPORT_OVERSCAN_PX,
} from './vectorLod.js';
import { attachConnectionPorts } from './wires.js';

import { isBlankArtboardPlaceholder } from './layerHelpers.js';

const inFlightInline = new Map<
  string,
  Promise<{ contentHash: string; specSig: string; svg: string }>
>();
const coldTokens = new WeakMap<HTMLImageElement, symbol>();
let hoverPromoteTimer: number | undefined;

async function decodeColdImageSafely(img: HTMLImageElement): Promise<boolean> {
  if (typeof img.decode !== 'function') {
    return img.complete && img.naturalWidth > 0;
  }
  try {
    const decoded = await Promise.race<boolean>([
      img.decode().then(() => true),
      new Promise<boolean>((resolve) => window.setTimeout(() => resolve(false), 1500)),
    ]);
    return decoded || (img.complete && img.naturalWidth > 0);
  } catch {
    return img.complete && img.naturalWidth > 0;
  }
}

function nodeSpecSignature(node: SvgArtboardNode): string {
  return node.spec ? JSON.stringify(node.spec) : '';
}

export function resetArtboardLodState() {
  inFlightInline.clear();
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
  const key = `${canvasId}:${node.id}:${node.contentHash}:${specSig.length}`;
  let pending = inFlightInline.get(key);
  if (!pending) {
    pending = apiJson<{ contentHash: string; svg: string }>(
      '/canvases/' +
        encodeURIComponent(canvasId) +
        '/artboards/' +
        encodeURIComponent(node.id) +
        '/inline?v=' +
        encodeURIComponent(
          (node.contentHash || String(state.doc?.revision ?? 1)) + '-' + specSig.length
        )
    )
      .then((payload) => {
        const entry = { contentHash: payload.contentHash, specSig, svg: payload.svg };
        if (state.doc?.id === canvasId && state.doc.nodes.some((n) => n.id === node.id)) {
          inlineCache.set(node.id, entry);
        }
        return entry;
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
    if (host.shadowRoot) host.shadowRoot.replaceChildren();
  }
  runtimes.delete(nodeId);
  timelinePlayers.get(nodeId)?.dispose();
  timelinePlayers.delete(nodeId);
  actionPulses.delete(nodeId);
  animatedArtboards.delete(nodeId);
}

async function mountColdVectorImg(
  canvasId: string,
  node: SvgArtboardNode,
  coldImg: HTMLImageElement,
  host: HTMLElement,
  artboardEl: HTMLElement
) {
  const token = Symbol();
  coldTokens.set(coldImg, token);
  try {
    artboardEl.dataset.loading = 'true';
    const cached = await fetchInlineArtboardSvg(canvasId, node);
    if (
      !artboardEl.isConnected ||
      state.doc?.id !== canvasId ||
      coldTokens.get(coldImg) !== token ||
      artboardEl.dataset.lod !== 'cold-img'
    ) {
      return;
    }
    const blobSig = `${cached.contentHash}:${cached.specSig.length}`;
    const url = getOrCreateVectorBlobUrl(node.id, blobSig, cached.svg);
    let ready = coldImg.getAttribute('src') === url && coldImg.dataset.decodedUrl === url;
    if (!ready) {
      delete coldImg.dataset.decodedUrl;
      coldImg.src = url;
      ready = await decodeColdImageSafely(coldImg);
    }
    if (
      !artboardEl.isConnected ||
      state.doc?.id !== canvasId ||
      coldTokens.get(coldImg) !== token ||
      artboardEl.dataset.lod !== 'cold-img'
    ) {
      return;
    }
    delete artboardEl.dataset.loading;
    if (!ready) {
      artboardEl.dataset.loadError = 'true';
      return;
    }
    coldImg.dataset.decodedUrl = url;
    delete artboardEl.dataset.loadError;
    coldImg.hidden = false;
    disposeLiveArtboard(node.id, host);
    host.hidden = true;
    delete artboardEl.dataset.mountedHash;
    delete artboardEl.dataset.mountedSpecSig;
    applyNodeQaVisuals(node);
  } catch {
    if (coldTokens.get(coldImg) === token) delete artboardEl.dataset.loading;
  }
}

async function mountInlineSvg(
  canvasId: string,
  node: SvgArtboardNode,
  host: HTMLElement,
  coldImg: HTMLImageElement,
  artboardEl: HTMLElement
) {
  try {
    const token = Symbol();
    mounts.set(host, token);
    const cached = await fetchInlineArtboardSvg(canvasId, node);
    if (
      !host.isConnected ||
      state.doc?.id !== canvasId ||
      mounts.get(host) !== token ||
      artboardEl.dataset.lod !== 'hot-live'
    ) {
      return;
    }
    const adopted = installShadowSvg(host, cached.svg);
    if (!adopted) return;
    adopted.setAttribute('data-rendered-content-hash', cached.contentHash);
    const runtime = buildArtboardRuntime(adopted, node);
    runtimes.set(node.id, runtime);
    timelinePlayers.get(node.id)?.dispose();
    const player = new NativeTimelinePlayer(adopted, node.spec?.timeline);
    timelinePlayers.set(node.id, player);
    artboardEl.dataset.mountedHash = cached.contentHash;
    artboardEl.dataset.mountedSpecSig = cached.specSig;
    delete artboardEl.dataset.loading;
    host.hidden = false;
    coldImg.hidden = true;
    applyNodeQaVisuals(node);
    syncAnimationSelection();
    const qa = getQaState(node.id);
    if (qa.selectedLayerOrigId) {
      const path = findSvgPathByOrigId(adopted, qa.selectedLayerOrigId);
      if (path) qa.selectedLayerPath = path;
    }
    syncSelectedLayerHighlight(node);
    if (state.selectedId === node.id && !inspectorPanel.hidden) renderInspector();
  } catch {
    delete artboardEl.dataset.loading;
  }
}

export function reconcileArtboardLod() {
  if (!state.doc) return;
  const nodes = state.doc.nodes;
  const viewportWorld = getViewportWorldRect(VIEWPORT_OVERSCAN_PX);
  const plan = computeArtboardLodPlan({
    nodes,
    viewportWorld,
    selectedIds,
    hoveredId: state.hoveredArtboard,
    editingAssemblyId: state.editingAssemblyId,
    hotLruIds: state.hotLruIds,
    globalMotion: state.globalMotion,
  });
  state.hotLruIds = plan.nextHotLruIds;

  for (const node of nodes) {
    const el = world.querySelector<HTMLElement>(`.artboard[data-node-id="${node.id}"]`);
    if (!el) continue;
    const tier = plan.tiers.get(node.id) ?? 'cold-img';
    el.dataset.lod = tier;
    const coldImg = el.querySelector<HTMLImageElement>('.artboard-cold-img');
    const host = el.querySelector<HTMLElement>('.artboard-svg-host');
    if (!coldImg || !host) continue;

    if (isBlankArtboardPlaceholder(node)) {
      disposeLiveArtboard(node.id, host);
      coldImg.hidden = true;
      host.hidden = true;
      continue;
    }

    const specSig = nodeSpecSignature(node);
    if (tier === 'culled') {
      coldTokens.delete(coldImg);
      disposeLiveArtboard(node.id, host);
      delete el.dataset.mountedHash;
      delete el.dataset.mountedSpecSig;
      coldImg.hidden = true;
      coldImg.removeAttribute('src');
      delete coldImg.dataset.decodedUrl;
      host.hidden = true;
      continue;
    }

    if (tier === 'cold-img') {
      const cached = inlineCache.get(node.id);
      if (cached && cached.contentHash === node.contentHash && cached.specSig === specSig) {
        const blobSig = `${cached.contentHash}:${cached.specSig.length}`;
        const url = getOrCreateVectorBlobUrl(node.id, blobSig, cached.svg);
        if (coldImg.getAttribute('src') !== url || coldImg.dataset.decodedUrl !== url) {
          void mountColdVectorImg(state.doc.id, node, coldImg, host, el);
        } else {
          coldImg.hidden = false;
          disposeLiveArtboard(node.id, host);
          host.hidden = true;
          delete el.dataset.mountedHash;
          delete el.dataset.mountedSpecSig;
          applyNodeQaVisuals(node);
        }
      } else {
        void mountColdVectorImg(state.doc.id, node, coldImg, host, el);
      }
      continue;
    }

    // Tier 2: hot-live (capped at MAX_HOT_ARTBOARDS = 3 via LRU, or 12 in globalMotion)
    if (
      runtimes.has(node.id) &&
      el.dataset.mountedHash === node.contentHash &&
      el.dataset.mountedSpecSig === specSig
    ) {
      host.hidden = false;
      coldImg.hidden = true;
      applyNodeQaVisuals(node);
    } else {
      void mountInlineSvg(state.doc.id, node, host, coldImg, el);
    }
  }
}

export function scheduleLodReconcile() {
  if (state.lodTimer !== undefined) return;
  const delay = state.interaction?.kind === 'pan' || state.wheelFrozen ? 56 : 16;
  state.lodTimer = window.setTimeout(() => {
    state.lodTimer = undefined;
    reconcileArtboardLod();
  }, delay);
}

export function startInlineArtboardRename(node: SvgArtboardNode, titleEl: HTMLElement) {
  if (node.locked) {
    showToast('画板已锁定，请先解锁后再重命名');
    return;
  }
  if (titleEl.querySelector('input')) return;
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'artboard-title-input';
  input.value = node.title;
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
    const next = input.value.trim() || node.title;
    if (next !== node.title) {
      pushUndoSnapshot();
      node.title = next;
      queueSave();
    }
    titleEl.textContent = node.title;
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
      titleEl.textContent = node.title;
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
    if (isBlankArtboardPlaceholder(node)) {
      placeholder.hidden = false;
      placeholder.textContent = `空白 SVG · ${formatViewBox(node)}`;
    } else {
      placeholder.hidden = true;
    }

    renderAssemblyEditOverlay(node, frame);
  }

  reconcileArtboardLod();
}
