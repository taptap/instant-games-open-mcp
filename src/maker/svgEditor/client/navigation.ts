import type { SvgFrameItem, SvgWorldRect } from '../model.js';
import { camera, maxZoom, minZoom, selectedIds, setSingleSelection, state } from './editorState.js';
import { canvas, inspectorPanel } from './editorDom.js';
import {
  animateCameraTo,
  fitAllNodes,
  focusNodeAt,
  getViewportWorldRect,
  updateView,
} from './camera.js';
import { getAllBoxes, getGroupMemberIds } from './canvasSelection.js';
import { syncSelectionDom } from './editorView.js';
import { loadCanvas } from './canvasPersistence.js';

interface SearchCandidate {
  id: string;
  kind: 'node' | 'frame' | 'group' | 'canvas';
  title: string;
  subtitle: string;
  act: () => void;
}

let searchBackdropEl: HTMLElement | null = null;
let searchInputEl: HTMLInputElement | null = null;
let searchListEl: HTMLElement | null = null;
let searchActiveIndex = 0;
let currentCandidates: SearchCandidate[] = [];

let regionBackdropEl: HTMLElement | null = null;
let returnPillEl: HTMLElement | null = null;
let minimapCardEl: HTMLElement | null = null;
let minimapCanvasEl: HTMLCanvasElement | null = null;

function ensureNavigationOverlays() {
  if (!searchBackdropEl) {
    searchBackdropEl = document.createElement('div');
    searchBackdropEl.id = 'search-palette-backdrop';
    searchBackdropEl.className = 'modal-backdrop nav-backdrop';
    searchBackdropEl.hidden = true;
    searchBackdropEl.innerHTML = `
      <section class="chrome nav-palette-card" role="dialog" aria-modal="true" aria-label="快速搜索与跳转">
        <div class="nav-search-head">
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
          <input id="nav-search-input" class="nav-search-input" type="search" placeholder="搜索画板、分区、分组或切换画布…" autocomplete="off">
          <kbd class="nav-kbd">Esc</kbd>
        </div>
        <div id="nav-search-list" class="nav-search-list" role="listbox"></div>
      </section>
    `;
    searchBackdropEl.addEventListener('pointerdown', (ev) => {
      if (ev.target === searchBackdropEl) closeSearchPalette();
    });
    canvas.append(searchBackdropEl);
    searchInputEl = searchBackdropEl.querySelector<HTMLInputElement>('#nav-search-input')!;
    searchListEl = searchBackdropEl.querySelector<HTMLElement>('#nav-search-list')!;
    searchInputEl.addEventListener('input', () => {
      searchActiveIndex = 0;
      renderSearchCandidates();
    });
    searchInputEl.addEventListener('keydown', (ke) => {
      if (ke.key === 'ArrowDown') {
        ke.preventDefault();
        if (currentCandidates.length > 0) {
          searchActiveIndex = (searchActiveIndex + 1) % currentCandidates.length;
          renderSearchCandidates();
        }
      } else if (ke.key === 'ArrowUp') {
        ke.preventDefault();
        if (currentCandidates.length > 0) {
          searchActiveIndex =
            (searchActiveIndex - 1 + currentCandidates.length) % currentCandidates.length;
          renderSearchCandidates();
        }
      } else if (ke.key === 'Enter') {
        ke.preventDefault();
        const picked = currentCandidates[searchActiveIndex];
        if (picked) {
          closeSearchPalette();
          picked.act();
        }
      } else if (ke.key === 'Escape') {
        ke.preventDefault();
        ke.stopPropagation();
        closeSearchPalette();
      }
    });
  }

  if (!regionBackdropEl) {
    regionBackdropEl = document.createElement('div');
    regionBackdropEl.id = 'region-overview-backdrop';
    regionBackdropEl.className = 'modal-backdrop nav-backdrop';
    regionBackdropEl.hidden = true;
    regionBackdropEl.addEventListener('pointerdown', (ev) => {
      if (ev.target === regionBackdropEl) closeRegionOverview();
    });
    canvas.append(regionBackdropEl);
  }

  if (!returnPillEl) {
    returnPillEl = document.createElement('div');
    returnPillEl.id = 'return-work-view-pill';
    returnPillEl.className = 'chrome return-work-pill';
    returnPillEl.hidden = true;
    const backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.id = 'return-work-view-btn';
    backBtn.className = 'return-work-btn';
    backBtn.textContent = '↶ 退回原工作视角';
    backBtn.addEventListener('click', () => {
      returnToPriorWorkView();
    });
    const dismissBtn = document.createElement('button');
    dismissBtn.type = 'button';
    dismissBtn.className = 'return-work-dismiss';
    dismissBtn.setAttribute('aria-label', '关闭提示');
    dismissBtn.textContent = '×';
    dismissBtn.addEventListener('click', () => {
      state.priorWorkCamera = null;
      if (returnPillEl) returnPillEl.hidden = true;
    });
    returnPillEl.append(backBtn, dismissBtn);
    canvas.append(returnPillEl);
  }

  if (!minimapCardEl) {
    minimapCardEl = document.createElement('aside');
    minimapCardEl.id = 'minimap-card';
    minimapCardEl.className = 'chrome minimap-card';
    minimapCardEl.hidden = !state.minimapOpen;
    minimapCardEl.setAttribute('aria-label', '画布缩略导航');
    minimapCanvasEl = document.createElement('canvas');
    minimapCanvasEl.id = 'minimap-canvas';
    minimapCanvasEl.className = 'minimap-canvas';
    minimapCanvasEl.width = 312;
    minimapCanvasEl.height = 204;
    minimapCardEl.append(minimapCanvasEl);
    canvas.append(minimapCardEl);
    bindMinimapScrub(minimapCanvasEl);
  }
}

export function fitWorldRectInCanvas(rect: SvgWorldRect, animate = true) {
  const pad = 56;
  const rightInset = !inspectorPanel.hidden ? 150 : 0;
  const availW = Math.max(200, canvas.clientWidth - rightInset - pad * 2);
  const availH = Math.max(160, canvas.clientHeight - pad * 2);
  const scale = Math.min(
    maxZoom,
    Math.max(
      minZoom,
      Math.min(availW / Math.max(1, rect.width), availH / Math.max(1, rect.height), 2.2)
    )
  );
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  const targetLeft = -cx * scale - rightInset / 2;
  const targetTop = -cy * scale;
  if (animate) {
    animateCameraTo(targetLeft, targetTop, scale);
  } else {
    camera.left = targetLeft;
    camera.top = targetTop;
    camera.scale = scale;
    updateView();
  }
}

function buildSearchCandidates(query: string): SearchCandidate[] {
  const q = query.trim().toLowerCase();
  const list: SearchCandidate[] = [];
  const doc = state.doc;

  if (doc) {
    // 1. Frames (分区)
    const frames = (doc.items || []).filter((i): i is SvgFrameItem => i.type === 'frame');
    for (const frame of frames) {
      if (q && !frame.title.toLowerCase().includes(q) && !'分区 frame'.includes(q)) continue;
      list.push({
        id: frame.id,
        kind: 'frame',
        title: frame.title,
        subtitle: `分区 · ${Math.round(frame.width)}×${Math.round(frame.height)}`,
        act: () => {
          rememberPriorWorkView();
          setSingleSelection(frame.id);
          syncSelectionDom();
          fitWorldRectInCanvas(frame, true);
        },
      });
    }

    // 2. Groups (分组)
    for (const grp of doc.groups || []) {
      const members = getGroupMemberIds(grp.id);
      if (members.length === 0) continue;
      if (q && !grp.name.toLowerCase().includes(q) && !'分组 group'.includes(q)) continue;
      list.push({
        id: grp.id,
        kind: 'group',
        title: grp.name,
        subtitle: `分组 · ${members.length} 项`,
        act: () => {
          rememberPriorWorkView();
          selectedIds.clear();
          for (const id of members) selectedIds.add(id);
          syncSelectionDom();
          const boxes = getAllBoxes().filter((b) => selectedIds.has(b.id));
          if (boxes.length > 0) {
            const minX = Math.min(...boxes.map((b) => b.x));
            const minY = Math.min(...boxes.map((b) => b.y));
            const maxX = Math.max(...boxes.map((b) => b.x + b.width));
            const maxY = Math.max(...boxes.map((b) => b.y + b.height));
            fitWorldRectInCanvas(
              { x: minX, y: minY, width: maxX - minX, height: maxY - minY },
              true
            );
          }
        },
      });
    }

    // 3. SVG Artboards
    for (const node of doc.nodes) {
      if (
        q &&
        !node.title.toLowerCase().includes(q) &&
        !node.id.toLowerCase().includes(q) &&
        !(node.sourceAssetPath || '').toLowerCase().includes(q)
      ) {
        continue;
      }
      list.push({
        id: node.id,
        kind: 'node',
        title: node.title,
        subtitle: `画板 · ${Math.round(node.viewBox.width)}×${Math.round(node.viewBox.height)}${node.locked ? ' · 已锁定' : ''}`,
        act: () => {
          rememberPriorWorkView();
          setSingleSelection(node.id);
          syncSelectionDom();
          focusNodeAt(node, Math.max(camera.scale, 1));
        },
      });
    }
  }

  // 4. Other Canvases
  for (const sum of state.summaries) {
    if (sum.id === doc?.id) continue;
    if (q && !sum.title.toLowerCase().includes(q) && !'画布 canvas'.includes(q)) continue;
    list.push({
      id: sum.id,
      kind: 'canvas',
      title: sum.title,
      subtitle: `切换画布 · ${sum.nodeCount} 个画板`,
      act: () => {
        void loadCanvas(sum.id, false);
      },
    });
  }

  return list.slice(0, 48);
}

function renderSearchCandidates() {
  if (!searchListEl || !searchInputEl) return;
  currentCandidates = buildSearchCandidates(searchInputEl.value);
  if (searchActiveIndex >= currentCandidates.length) searchActiveIndex = 0;
  searchListEl.replaceChildren();

  if (currentCandidates.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'nav-empty';
    empty.textContent = '没有匹配的画板、分区或画布';
    searchListEl.append(empty);
    return;
  }

  const badgeLabels: Record<SearchCandidate['kind'], string> = {
    frame: '分区',
    group: '分组',
    node: '画板',
    canvas: '画布',
  };

  currentCandidates.forEach((cand, idx) => {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'nav-search-item';
    row.setAttribute('role', 'option');
    row.setAttribute('aria-selected', String(idx === searchActiveIndex));
    const left = document.createElement('div');
    left.className = 'nav-search-left';
    const tag = document.createElement('span');
    tag.className = 'nav-kind-tag';
    tag.dataset.kind = cand.kind;
    tag.textContent = badgeLabels[cand.kind];
    const title = document.createElement('span');
    title.className = 'nav-item-title';
    title.textContent = cand.title;
    left.append(tag, title);

    const sub = document.createElement('span');
    sub.className = 'nav-item-sub';
    sub.textContent = cand.subtitle;

    row.append(left, sub);
    row.addEventListener('pointerenter', () => {
      searchActiveIndex = idx;
      for (const sibling of Array.from(searchListEl!.children)) {
        sibling.setAttribute('aria-selected', String(sibling === row));
      }
    });
    row.addEventListener('click', () => {
      closeSearchPalette();
      cand.act();
    });
    searchListEl!.append(row);
  });
}

export function openSearchPalette() {
  ensureNavigationOverlays();
  closeRegionOverview();
  state.searchOpen = true;
  searchBackdropEl!.hidden = false;
  searchInputEl!.value = '';
  searchActiveIndex = 0;
  renderSearchCandidates();
  window.requestAnimationFrame(() => searchInputEl?.focus());
}

export function closeSearchPalette() {
  state.searchOpen = false;
  if (searchBackdropEl) searchBackdropEl.hidden = true;
  canvas.focus({ preventScroll: true });
}

export function rememberPriorWorkView() {
  ensureNavigationOverlays();
  state.priorWorkCamera = { left: camera.left, top: camera.top, scale: camera.scale };
  if (returnPillEl) returnPillEl.hidden = false;
}

export function returnToPriorWorkView(): boolean {
  if (!state.priorWorkCamera) return false;
  const target = state.priorWorkCamera;
  state.priorWorkCamera = null;
  if (returnPillEl) returnPillEl.hidden = true;
  animateCameraTo(target.left, target.top, target.scale);
  return true;
}

export function openRegionOverview() {
  ensureNavigationOverlays();
  closeSearchPalette();
  const doc = state.doc;
  if (!doc) return;

  const snapshotBeforeOpen = { left: camera.left, top: camera.top, scale: camera.scale };
  state.regionOverviewOpen = true;
  regionBackdropEl!.hidden = false;
  regionBackdropEl!.replaceChildren();

  const card = document.createElement('section');
  card.className = 'chrome region-overview-card';
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  card.setAttribute('aria-label', '分区快速导览');

  const head = document.createElement('div');
  head.className = 'popover-head';
  const h2 = document.createElement('h2');
  h2.textContent = '画布分区导览';
  const headRight = document.createElement('div');
  headRight.className = 'qa-inline-actions';
  if (state.priorWorkCamera) {
    const backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.className = 'action-btn compact accent';
    backBtn.textContent = '↶ 退回原工作视角';
    backBtn.addEventListener('click', () => {
      closeRegionOverview();
      returnToPriorWorkView();
    });
    headRight.append(backBtn);
  }
  const fitBtn = document.createElement('button');
  fitBtn.type = 'button';
  fitBtn.className = 'action-btn compact';
  fitBtn.textContent = '全局总览';
  fitBtn.addEventListener('click', () => {
    state.priorWorkCamera = snapshotBeforeOpen;
    if (returnPillEl) returnPillEl.hidden = false;
    closeRegionOverview();
    fitAllNodes(true);
  });
  headRight.append(fitBtn);
  head.append(h2, headRight);
  card.append(head);

  const grid = document.createElement('div');
  grid.className = 'region-overview-grid';

  const frames = (doc.items || []).filter((i): i is SvgFrameItem => i.type === 'frame');
  const allBoxes = getAllBoxes().filter((b) => b.item?.type !== 'frame');

  const addRegionTile = (
    title: string,
    meta: string,
    color: string,
    rect: SvgWorldRect,
    selectId?: string
  ) => {
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'region-tile';
    const dot = document.createElement('span');
    dot.className = 'region-tile-dot';
    dot.style.background = color;
    const textCol = document.createElement('div');
    textCol.className = 'region-tile-text';
    const tEl = document.createElement('span');
    tEl.className = 'region-tile-title';
    tEl.textContent = title;
    const mEl = document.createElement('span');
    mEl.className = 'region-tile-meta';
    mEl.textContent = meta;
    textCol.append(tEl, mEl);
    tile.append(dot, textCol);
    tile.addEventListener('click', () => {
      state.priorWorkCamera = snapshotBeforeOpen;
      if (returnPillEl) returnPillEl.hidden = false;
      closeRegionOverview();
      if (selectId) {
        setSingleSelection(selectId);
        syncSelectionDom();
      }
      fitWorldRectInCanvas(rect, true);
    });
    grid.append(tile);
  };

  for (const frame of frames) {
    const insideCount = allBoxes.filter((b) => {
      const cx = b.x + b.width / 2;
      const cy = b.y + b.height / 2;
      return (
        cx >= frame.x &&
        cx <= frame.x + frame.width &&
        cy >= frame.y &&
        cy <= frame.y + frame.height
      );
    }).length;
    addRegionTile(
      frame.title,
      `${insideCount} 个对象 · ${Math.round(frame.width)}×${Math.round(frame.height)}`,
      frame.color || '#5aacfe',
      frame,
      frame.id
    );
  }

  for (const grp of doc.groups || []) {
    const memberIds = new Set(getGroupMemberIds(grp.id));
    const members = allBoxes.filter((b) => memberIds.has(b.id));
    if (members.length === 0) continue;
    const minX = Math.min(...members.map((m) => m.x));
    const minY = Math.min(...members.map((m) => m.y));
    const maxX = Math.max(...members.map((m) => m.x + m.width));
    const maxY = Math.max(...members.map((m) => m.y + m.height));
    addRegionTile(grp.name, `分组 · ${members.length} 项`, '#3fb97c', {
      x: minX,
      y: minY,
      width: maxX - minX,
      height: maxY - minY,
    });
  }

  if (frames.length === 0 && (doc.groups || []).length === 0) {
    for (const node of doc.nodes.slice(0, 12)) {
      addRegionTile(
        node.title,
        `画板 · ${Math.round(node.viewBox.width)}×${Math.round(node.viewBox.height)}`,
        '#94a3b8',
        node,
        node.id
      );
    }
  }

  if (grid.children.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'nav-empty';
    empty.textContent = '当前画布暂无分区或画板（按 F 可创建分区框）';
    card.append(empty);
  } else {
    card.append(grid);
  }

  const foot = document.createElement('div');
  foot.className = 'region-overview-foot';
  foot.textContent = '提示：按 Tab 打开/关闭导览 · 按 ⌘K 搜索任意画板';
  card.append(foot);

  regionBackdropEl!.append(card);
}

export function closeRegionOverview() {
  state.regionOverviewOpen = false;
  if (regionBackdropEl) regionBackdropEl.hidden = true;
  canvas.focus({ preventScroll: true });
}

export function toggleRegionOverview() {
  if (state.regionOverviewOpen) closeRegionOverview();
  else openRegionOverview();
}

interface MinimapTransform {
  minX: number;
  minY: number;
  scale: number;
  offsetX: number;
  offsetY: number;
}

let lastMinimapTf: MinimapTransform | null = null;

function bindMinimapScrub(cvs: HTMLCanvasElement) {
  let scrubbing = false;
  const jumpAt = (ev: PointerEvent) => {
    if (!lastMinimapTf) return;
    const rect = cvs.getBoundingClientRect();
    const px = ev.clientX - rect.left;
    const py = ev.clientY - rect.top;
    const wx = (px - lastMinimapTf.offsetX) / lastMinimapTf.scale + lastMinimapTf.minX;
    const wy = (py - lastMinimapTf.offsetY) / lastMinimapTf.scale + lastMinimapTf.minY;
    camera.left = -wx * camera.scale;
    camera.top = -wy * camera.scale;
    updateView();
  };
  cvs.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    scrubbing = true;
    try {
      cvs.setPointerCapture(ev.pointerId);
    } catch {
      /* ignore */
    }
    jumpAt(ev);
  });
  cvs.addEventListener('pointermove', (ev) => {
    if (!scrubbing) return;
    jumpAt(ev);
  });
  const stop = () => {
    scrubbing = false;
  };
  cvs.addEventListener('pointerup', stop);
  cvs.addEventListener('pointercancel', stop);
}

export function toggleMinimap(force?: boolean) {
  ensureNavigationOverlays();
  state.minimapOpen = force !== undefined ? force : !state.minimapOpen;
  if (minimapCardEl) minimapCardEl.hidden = !state.minimapOpen;
  const btn = document.querySelector<HTMLButtonElement>('#minimap-toggle-btn');
  if (btn) btn.setAttribute('aria-pressed', String(state.minimapOpen));
  if (state.minimapOpen) renderMinimap();
}

export function renderMinimap() {
  if (!state.minimapOpen) return;
  ensureNavigationOverlays();
  if (!minimapCanvasEl || minimapCardEl?.hidden) return;
  const ctx = minimapCanvasEl.getContext('2d');
  if (!ctx) return;

  const cssW = 156;
  const cssH = 102;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (minimapCanvasEl.width !== cssW * dpr || minimapCanvasEl.height !== cssH * dpr) {
    minimapCanvasEl.width = cssW * dpr;
    minimapCanvasEl.height = cssH * dpr;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);

  const boxes = getAllBoxes();
  const vp = getViewportWorldRect(0);
  if (boxes.length === 0 && !vp) {
    lastMinimapTf = null;
    return;
  }

  const pad = 80;
  let rawMinX = Infinity;
  let rawMinY = Infinity;
  let rawMaxX = -Infinity;
  let rawMaxY = -Infinity;
  for (const r of boxes) {
    if (r.x < rawMinX) rawMinX = r.x;
    if (r.y < rawMinY) rawMinY = r.y;
    if (r.x + r.width > rawMaxX) rawMaxX = r.x + r.width;
    if (r.y + r.height > rawMaxY) rawMaxY = r.y + r.height;
  }
  if (vp) {
    if (vp.x < rawMinX) rawMinX = vp.x;
    if (vp.y < rawMinY) rawMinY = vp.y;
    if (vp.x + vp.width > rawMaxX) rawMaxX = vp.x + vp.width;
    if (vp.y + vp.height > rawMaxY) rawMaxY = vp.y + vp.height;
  }
  const minX = rawMinX - pad;
  const minY = rawMinY - pad;
  const maxX = rawMaxX + pad;
  const maxY = rawMaxY + pad;
  const spanW = Math.max(200, maxX - minX);
  const spanH = Math.max(150, maxY - minY);
  const scale = Math.min((cssW - 12) / spanW, (cssH - 12) / spanH);
  const offsetX = (cssW - spanW * scale) / 2;
  const offsetY = (cssH - spanH * scale) / 2;
  lastMinimapTf = { minX, minY, scale, offsetX, offsetY };

  const isLight = document.documentElement.dataset.theme === 'light';
  for (const b of boxes) {
    const rx = offsetX + (b.x - minX) * scale;
    const ry = offsetY + (b.y - minY) * scale;
    const rw = Math.max(2, b.width * scale);
    const rh = Math.max(2, b.height * scale);
    if (b.item?.type === 'frame') {
      ctx.strokeStyle = b.item.color || 'rgba(90, 172, 254, 0.45)';
      ctx.lineWidth = 1;
      ctx.strokeRect(rx, ry, rw, rh);
    } else {
      ctx.fillStyle = selectedIds.has(b.id)
        ? '#5aacfe'
        : b.kind === 'node'
          ? isLight
            ? 'rgba(20, 20, 20, 0.28)'
            : 'rgba(255, 255, 255, 0.34)'
          : isLight
            ? 'rgba(20, 20, 20, 0.14)'
            : 'rgba(255, 255, 255, 0.16)';
      ctx.fillRect(rx, ry, rw, rh);
    }
  }

  if (vp) {
    const vx = offsetX + (vp.x - minX) * scale;
    const vy = offsetY + (vp.y - minY) * scale;
    const vw = Math.max(6, vp.width * scale);
    const vh = Math.max(6, vp.height * scale);
    ctx.strokeStyle = '#5aacfe';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(vx, vy, vw, vh);
    ctx.fillStyle = 'rgba(90, 172, 254, 0.09)';
    ctx.fillRect(vx, vy, vw, vh);
  }
}
