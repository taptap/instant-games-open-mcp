import type { SvgCanvasGroup, SvgFrameItem, SvgWorldRect } from '../model.js';
import {
  apiBase,
  camera,
  maxZoom,
  minZoom,
  selectedIds,
  setSingleSelection,
  state,
} from './editorState.js';
import { canvas, inspectorPanel } from './editorDom.js';
import {
  animateCameraTo,
  fitAllNodes,
  focusNodeAt,
  getViewportWorldRect,
  updateView,
} from './camera.js';
import {
  convertFrameToGroup,
  convertGroupToFrame,
  getAllBoxes,
  getGroupMemberIds,
  pushUndoSnapshot,
  renameCanvasGroup,
  resolveGroupAccentColor,
} from './canvasSelection.js';
import { createCardTypeBadge } from './cardRegistry.js';
import { renderAll, syncSelectionDom } from './editorView.js';
import { loadCanvas, markLayoutEdited, queueSave } from './canvasPersistence.js';
import { rawSvgUrl } from './artboardView.js';
import { canvasImageUrl } from './imageCard.js';
import { openInlineNameEditor } from './inspector.js';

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
      if (ke.isComposing) return;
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

let overviewTab: 'backpack' | 'regions' = 'backpack';
let overviewFilter: 'all' | 'animated' | 'controls' | 'frozen' | 'todo' = 'all';
let overviewSort: 'default' | 'name' | 'tracks' | 'controls' | 'todo' = 'default';
let overviewQuery = '';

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
  card.className = 'modal-card region-overview-card backpack-modal';
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  card.setAttribute('aria-label', '画布资产预览与分组导览');

  // Unified browser-style window title bar matching stage-modal & spec-doc-modal
  const head = document.createElement('header');
  head.className = 'stage-modal-head backpack-head';

  const headLeft = document.createElement('div');
  headLeft.className = 'stage-modal-title-group';
  const dot = document.createElement('span');
  dot.className = 'stage-modal-dot';
  dot.setAttribute('aria-hidden', 'true');

  const tabsWrap = document.createElement('div');
  tabsWrap.className = 'backpack-tabs';
  tabsWrap.setAttribute('role', 'tablist');

  const tabBackpack = document.createElement('button');
  tabBackpack.type = 'button';
  tabBackpack.className = 'backpack-tab';
  tabBackpack.setAttribute('role', 'tab');

  const tabRegions = document.createElement('button');
  tabRegions.type = 'button';
  tabRegions.className = 'backpack-tab';
  tabRegions.setAttribute('role', 'tab');

  tabsWrap.append(tabBackpack, tabRegions);
  headLeft.append(dot, tabsWrap);

  const headRight = document.createElement('div');
  headRight.className = 'stage-window-actions';
  if (state.priorWorkCamera) {
    const backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.className = 'stage-window-btn';
    backBtn.textContent = '退回原视角';
    backBtn.addEventListener('click', () => {
      closeRegionOverview();
      returnToPriorWorkView();
    });
    headRight.append(backBtn);
  }
  const fitBtn = document.createElement('button');
  fitBtn.type = 'button';
  fitBtn.className = 'stage-window-btn';
  fitBtn.textContent = '全局总览';
  fitBtn.addEventListener('click', () => {
    state.priorWorkCamera = snapshotBeforeOpen;
    if (returnPillEl) returnPillEl.hidden = false;
    closeRegionOverview();
    fitAllNodes(true);
  });
  const sep = document.createElement('span');
  sep.className = 'stage-head-sep';
  sep.setAttribute('aria-hidden', 'true');
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'stage-window-btn stage-window-icon stage-window-close backpack-close-btn';
  closeBtn.setAttribute('aria-label', '关闭');
  closeBtn.innerHTML =
    '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg>';
  closeBtn.addEventListener('click', () => closeRegionOverview());
  headRight.append(fitBtn, sep, closeBtn);
  head.append(headLeft, headRight);
  card.append(head);

  const toolbar = document.createElement('div');
  toolbar.className = 'backpack-toolbar';

  const searchInput = document.createElement('input');
  searchInput.type = 'search';
  searchInput.className = 'backpack-search';
  searchInput.value = overviewQuery;

  const filterRow = document.createElement('div');
  filterRow.className = 'backpack-filters';
  const filterDefs: Array<{ id: typeof overviewFilter; label: string }> = [
    { id: 'all', label: '全部' },
    { id: 'animated', label: '含动效' },
    { id: 'controls', label: '含控件' },
    { id: 'frozen', label: '已冻结' },
    { id: 'todo', label: '有待办' },
  ];
  const filterButtons = new Map<typeof overviewFilter, HTMLButtonElement>();
  for (const f of filterDefs) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'backpack-filter-pill';
    btn.textContent = f.label;
    filterButtons.set(f.id, btn);
    filterRow.append(btn);
  }

  const sortSel = document.createElement('select');
  sortSel.className = 'backpack-sort-select';
  sortSel.setAttribute('aria-label', '排序方式');
  const sorts: Array<{ id: typeof overviewSort; label: string }> = [
    { id: 'default', label: '默认排序' },
    { id: 'name', label: '按名称 A–Z' },
    { id: 'tracks', label: '按轨道数' },
    { id: 'controls', label: '按控件数' },
    { id: 'todo', label: '待办优先' },
  ];
  for (const s of sorts) {
    const opt = document.createElement('option');
    opt.value = s.id;
    opt.textContent = s.label;
    sortSel.append(opt);
  }
  sortSel.value = overviewSort;
  toolbar.append(searchInput, filterRow, sortSel);
  card.append(toolbar);

  const bodyHost = document.createElement('div');
  bodyHost.className = 'backpack-body';
  card.append(bodyHost);

  const foot = document.createElement('div');
  foot.className = 'region-overview-foot';
  foot.textContent = 'Tab 开关资产预览 · 双击画布上的分组标签即可改名 · 打组与区域框均支持四向连线';
  card.append(foot);
  regionBackdropEl!.append(card);

  let imeComposing = false;

  const renderBody = () => {
    const liveDoc = state.doc;
    if (!liveDoc) return;
    bodyHost.replaceChildren();

    const frames = (liveDoc.items || []).filter((i): i is SvgFrameItem => i.type === 'frame');
    const groups = liveDoc.groups || [];
    const images = (liveDoc.items || []).filter((i) => i.type === 'image');
    const videos = (liveDoc.items || []).filter((i) => i.type === 'video');
    const stages = (liveDoc.items || []).filter((i) => i.type === 'sandbox');
    const allBoxes = getAllBoxes().filter((b) => b.item?.type !== 'frame');
    const totalAssets = liveDoc.nodes.length + images.length + videos.length + stages.length;
    const totalRegions = frames.length + groups.length;

    tabBackpack.textContent = `资产预览 (${totalAssets})`;
    tabBackpack.setAttribute('aria-selected', String(overviewTab === 'backpack'));
    tabRegions.textContent = `分组与区域 (${totalRegions})`;
    tabRegions.setAttribute('aria-selected', String(overviewTab === 'regions'));
    searchInput.placeholder =
      overviewTab === 'backpack' ? '搜索画板名、图片、控件或分组…' : '搜索分组名或区域名…';
    filterRow.hidden = overviewTab !== 'backpack';
    sortSel.hidden = overviewTab !== 'backpack';
    for (const [fid, btn] of filterButtons.entries()) {
      btn.setAttribute('aria-pressed', String(overviewFilter === fid));
    }

    const pendingTodoByNode = new Map<string, number>();
    for (const item of liveDoc.items || []) {
      if (item.type === 'stamp' && item.review && item.review.status !== 'approved') {
        const nid = item.review.targetNodeId;
        pendingTodoByNode.set(nid, (pendingTodoByNode.get(nid) ?? 0) + 1);
      }
    }
    const groupById = new Map<string, SvgCanvasGroup>();
    groups.forEach((g) => groupById.set(g.id, g));

    const q = overviewQuery.trim().toLowerCase();

    if (overviewTab === 'backpack') {
      const grid = document.createElement('div');
      grid.className = 'backpack-grid';

      interface BackpackEntry {
        id: string;
        kind: 'svg' | 'image' | 'video' | 'sandbox';
        title: string;
        meta: string;
        thumbUrl?: string;
        status?: 'ready' | 'generating' | 'failed' | 'stopped';
        trackCount: number;
        controlCount: number;
        frozen: boolean;
        todoCount: number;
        groupName?: string;
        groupColor?: string;
        rect: SvgWorldRect;
        order: number;
        onJump: () => void;
      }

      const entries: BackpackEntry[] = [];
      liveDoc.nodes.forEach((node, idx) => {
        const trackCount = node.spec?.timeline?.tracks?.length ?? 0;
        const controlCount = node.capabilities?.controlCount ?? node.spec?.controls?.length ?? 0;
        const frozen = Boolean(node.baseFrozenHash);
        const todoCount = pendingTodoByNode.get(node.id) ?? 0;
        const grp = node.groupId ? groupById.get(node.groupId) : undefined;
        entries.push({
          id: node.id,
          kind: 'svg',
          title: node.title,
          meta: `${Math.round(node.viewBox.width)}×${Math.round(node.viewBox.height)}`,
          thumbUrl: rawSvgUrl(liveDoc.id, node),
          trackCount,
          controlCount,
          frozen,
          todoCount,
          groupName: grp?.name,
          groupColor: grp?.color,
          rect: node,
          order: idx,
          onJump: () => {
            state.priorWorkCamera = snapshotBeforeOpen;
            if (returnPillEl) returnPillEl.hidden = false;
            closeRegionOverview();
            setSingleSelection(node.id);
            syncSelectionDom();
            focusNodeAt(node);
          },
        });
      });

      images.forEach((img, idx) => {
        if (img.type !== 'image') return;
        const grp = img.groupId ? groupById.get(img.groupId) : undefined;
        entries.push({
          id: img.id,
          kind: 'image',
          title: img.name || '图片素材',
          meta: `${Math.round(img.naturalWidth)}×${Math.round(img.naturalHeight)}`,
          thumbUrl: img.imagePath ? canvasImageUrl(apiBase, liveDoc.id, img.imagePath) : undefined,
          status: img.status,
          trackCount: 0,
          controlCount: 0,
          frozen: false,
          todoCount: 0,
          groupName: grp?.name,
          groupColor: grp?.color,
          rect: img,
          order: 1000 + idx,
          onJump: () => {
            state.priorWorkCamera = snapshotBeforeOpen;
            if (returnPillEl) returnPillEl.hidden = false;
            closeRegionOverview();
            setSingleSelection(img.id);
            syncSelectionDom();
            fitWorldRectInCanvas(img, true);
          },
        });
      });

      videos.forEach((vid, idx) => {
        if (vid.type !== 'video') return;
        const grp = vid.groupId ? groupById.get(vid.groupId) : undefined;
        const dim =
          vid.naturalWidth > 0 && vid.naturalHeight > 0
            ? `${Math.round(vid.naturalWidth)}×${Math.round(vid.naturalHeight)}`
            : vid.generation?.ratio || `${Math.round(vid.width)}×${Math.round(vid.height)}`;
        const dur =
          vid.durationSec && vid.durationSec > 0 ? ` · ${vid.durationSec.toFixed(1)}s` : '';
        entries.push({
          id: vid.id,
          kind: 'video',
          title: vid.name || '视频素材',
          meta: `${dim}${dur}`,
          status: vid.status,
          trackCount: 0,
          controlCount: 0,
          frozen: false,
          todoCount: 0,
          groupName: grp?.name,
          groupColor: grp?.color,
          rect: vid,
          order: 1500 + idx,
          onJump: () => {
            state.priorWorkCamera = snapshotBeforeOpen;
            if (returnPillEl) returnPillEl.hidden = false;
            closeRegionOverview();
            setSingleSelection(vid.id);
            syncSelectionDom();
            fitWorldRectInCanvas(vid, true);
          },
        });
      });

      stages.forEach((st, idx) => {
        if (st.type !== 'sandbox') return;
        entries.push({
          id: st.id,
          kind: 'sandbox',
          title: st.spec.title || '项目验收台',
          meta: '独立验收台',
          trackCount: 0,
          controlCount: 0,
          frozen: false,
          todoCount: 0,
          rect: st,
          order: 2000 + idx,
          onJump: () => {
            state.priorWorkCamera = snapshotBeforeOpen;
            if (returnPillEl) returnPillEl.hidden = false;
            closeRegionOverview();
            setSingleSelection(st.id);
            syncSelectionDom();
            fitWorldRectInCanvas(st, true);
          },
        });
      });

      const filtered = entries.filter((e) => {
        if (overviewFilter === 'animated' && e.trackCount === 0) return false;
        if (overviewFilter === 'controls' && e.controlCount === 0) return false;
        if (overviewFilter === 'frozen' && !e.frozen) return false;
        if (overviewFilter === 'todo' && e.todoCount === 0) return false;
        if (!q) return true;
        return (
          e.title.toLowerCase().includes(q) ||
          (e.groupName?.toLowerCase().includes(q) ?? false) ||
          e.meta.toLowerCase().includes(q)
        );
      });

      filtered.sort((a, b) => {
        if (overviewSort === 'name') return a.title.localeCompare(b.title, 'zh-CN');
        if (overviewSort === 'tracks') return b.trackCount - a.trackCount || a.order - b.order;
        if (overviewSort === 'controls')
          return b.controlCount - a.controlCount || a.order - b.order;
        if (overviewSort === 'todo') return b.todoCount - a.todoCount || a.order - b.order;
        return a.order - b.order;
      });

      for (const entry of filtered) {
        const tile = document.createElement('button');
        tile.type = 'button';
        tile.className = 'backpack-card';
        tile.dataset.selected = String(selectedIds.has(entry.id));

        const thumb = document.createElement('div');
        thumb.className = 'backpack-thumb';
        if (entry.thumbUrl) {
          const img = document.createElement('img');
          img.src = entry.thumbUrl;
          img.alt = entry.title;
          img.loading = 'lazy';
          img.decoding = 'async';
          img.addEventListener('error', () => {
            img.remove();
            const errPh = document.createElement('span');
            errPh.className = 'backpack-thumb-stage';
            errPh.textContent = '加载失败';
            thumb.append(errPh);
          });
          thumb.append(img);
        } else {
          const ph = document.createElement('span');
          ph.className = 'backpack-thumb-stage';
          ph.textContent =
            entry.kind === 'sandbox'
              ? '验收台'
              : entry.kind === 'video'
                ? entry.status === 'failed'
                  ? '生成失败'
                  : entry.status === 'generating'
                    ? '生成中'
                    : '视频'
                : entry.status === 'failed'
                  ? '生成失败'
                  : '生成中';
          thumb.append(ph);
        }
        if (entry.todoCount > 0) {
          const todoDot = document.createElement('span');
          todoDot.className = 'backpack-todo-pill';
          todoDot.textContent = `待办 ${entry.todoCount}`;
          thumb.append(todoDot);
        }

        const info = document.createElement('div');
        info.className = 'backpack-card-info';
        const titleRow = document.createElement('div');
        titleRow.className = 'backpack-card-title-row';
        const typeIcon = createCardTypeBadge(entry.kind, { size: 12 });
        const titleEl = document.createElement('span');
        titleEl.className = 'backpack-card-title';
        titleEl.textContent = entry.title;
        titleEl.title = entry.title;
        titleRow.append(typeIcon, titleEl);

        const metaParts: string[] = [entry.meta];
        if (entry.trackCount > 0) metaParts.push(`${entry.trackCount} 轨`);
        if (entry.controlCount > 0) metaParts.push(`${entry.controlCount} 控`);
        if (entry.frozen) metaParts.push('已冻结');
        if (entry.groupName) metaParts.push(entry.groupName);
        const metaLine = document.createElement('div');
        metaLine.className = 'backpack-card-meta';
        metaLine.textContent = metaParts.join(' · ');

        info.append(titleRow, metaLine);
        tile.append(thumb, info);
        tile.addEventListener('click', entry.onJump);
        grid.append(tile);
      }

      if (grid.children.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'nav-empty';
        empty.textContent =
          entries.length === 0
            ? '当前画布暂无画板资产'
            : '当前筛选条件下没有匹配的画板，尝试清空筛选';
        bodyHost.append(empty);
      } else {
        bodyHost.append(grid);
      }
    } else {
      const grid = document.createElement('div');
      grid.className = 'region-overview-grid';

      groups.forEach((grp, grpIndex) => {
        if (q && !grp.name.toLowerCase().includes(q)) return;
        const memberIds = new Set(getGroupMemberIds(grp.id));
        const members = allBoxes.filter((b) => memberIds.has(b.id));
        if (members.length === 0) return;
        const minX = Math.min(...members.map((m) => m.x));
        const minY = Math.min(...members.map((m) => m.y));
        const maxX = Math.max(...members.map((m) => m.x + m.width));
        const maxY = Math.max(...members.map((m) => m.y + m.height));
        const color = resolveGroupAccentColor(grp.color, grpIndex);

        const tile = document.createElement('div');
        tile.className = 'region-tile';
        tile.style.setProperty('--tile-accent', color);

        const jumpBtn = document.createElement('button');
        jumpBtn.type = 'button';
        jumpBtn.className = 'region-tile-main';
        jumpBtn.innerHTML = `<span class="region-tile-bar"></span><div class="region-tile-text"><span class="region-tile-title"></span><span class="region-tile-meta"></span></div>`;
        jumpBtn.querySelector('.region-tile-title')!.textContent = grp.name;
        jumpBtn.querySelector('.region-tile-meta')!.textContent = `打组 · ${members.length} 个成员`;
        jumpBtn.addEventListener('click', () => {
          state.priorWorkCamera = snapshotBeforeOpen;
          if (returnPillEl) returnPillEl.hidden = false;
          closeRegionOverview();
          selectedIds.clear();
          for (const id of memberIds) selectedIds.add(id);
          syncSelectionDom();
          fitWorldRectInCanvas({ x: minX, y: minY, width: maxX - minX, height: maxY - minY }, true);
        });

        const ops = document.createElement('div');
        ops.className = 'region-tile-ops';
        const renBtn = document.createElement('button');
        renBtn.type = 'button';
        renBtn.className = 'region-tile-op';
        renBtn.textContent = '改名';
        renBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          openInlineNameEditor(
            renBtn,
            { label: '重命名分组', value: grp.name, maxLength: 40 },
            (name) => {
              if (renameCanvasGroup(grp.id, name)) renderBody();
            }
          );
        });
        const convBtn = document.createElement('button');
        convBtn.type = 'button';
        convBtn.className = 'region-tile-op';
        convBtn.textContent = '转区域';
        convBtn.title = '转为可自由拖入拖出的区域框（保留连线）';
        convBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          if (convertGroupToFrame(grp.id)) renderBody();
        });
        ops.append(renBtn, convBtn);

        tile.append(jumpBtn, ops);
        grid.append(tile);
      });

      for (const frame of frames) {
        if (q && !frame.title.toLowerCase().includes(q)) continue;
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
        const color = resolveGroupAccentColor(frame.color, 0);

        const tile = document.createElement('div');
        tile.className = 'region-tile';
        tile.style.setProperty('--tile-accent', color);

        const jumpBtn = document.createElement('button');
        jumpBtn.type = 'button';
        jumpBtn.className = 'region-tile-main';
        jumpBtn.innerHTML = `<span class="region-tile-bar"></span><div class="region-tile-text"><span class="region-tile-title"></span><span class="region-tile-meta"></span></div>`;
        jumpBtn.querySelector('.region-tile-title')!.textContent = frame.title;
        jumpBtn.querySelector('.region-tile-meta')!.textContent =
          `区域框 · ${insideCount} 个对象 · ${Math.round(frame.width)}×${Math.round(frame.height)}`;
        jumpBtn.addEventListener('click', () => {
          state.priorWorkCamera = snapshotBeforeOpen;
          if (returnPillEl) returnPillEl.hidden = false;
          closeRegionOverview();
          setSingleSelection(frame.id);
          syncSelectionDom();
          fitWorldRectInCanvas(frame, true);
        });

        const ops = document.createElement('div');
        ops.className = 'region-tile-ops';
        const renBtn = document.createElement('button');
        renBtn.type = 'button';
        renBtn.className = 'region-tile-op';
        renBtn.textContent = '改名';
        renBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const canvasId = state.doc?.id;
          openInlineNameEditor(
            renBtn,
            { label: '重命名区域框', value: frame.title, maxLength: 40 },
            (name) => {
              if (state.doc?.id !== canvasId) return;
              const current = state.doc?.items?.find(
                (item): item is SvgFrameItem => item.type === 'frame' && item.id === frame.id
              );
              if (!current || current.title === name) return;
              pushUndoSnapshot();
              current.title = name;
              markLayoutEdited();
              renderAll();
              void queueSave();
              renderBody();
            }
          );
        });
        const convBtn = document.createElement('button');
        convBtn.type = 'button';
        convBtn.className = 'region-tile-op';
        convBtn.textContent = '转打组';
        convBtn.title = '把框内对象合并为强绑定打组（保留连线）';
        convBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          if (convertFrameToGroup(frame.id)) renderBody();
        });
        ops.append(renBtn, convBtn);

        tile.append(jumpBtn, ops);
        grid.append(tile);
      }

      if (grid.children.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'nav-empty';
        empty.textContent =
          '当前画布暂无分组或区域框（框选多个画板按 Ctrl+G 打组，或按 F 拉区域框）';
        bodyHost.append(empty);
      } else {
        bodyHost.append(grid);
      }
    }
  };

  tabBackpack.addEventListener('click', () => {
    overviewTab = 'backpack';
    renderBody();
  });
  tabRegions.addEventListener('click', () => {
    overviewTab = 'regions';
    renderBody();
  });
  searchInput.addEventListener('compositionstart', () => {
    imeComposing = true;
  });
  searchInput.addEventListener('compositionend', () => {
    imeComposing = false;
    overviewQuery = searchInput.value;
    renderBody();
  });
  searchInput.addEventListener('input', () => {
    if (imeComposing) return;
    overviewQuery = searchInput.value;
    renderBody();
  });
  for (const [fid, btn] of filterButtons.entries()) {
    btn.addEventListener('click', () => {
      overviewFilter = fid;
      renderBody();
    });
  }
  sortSel.addEventListener('change', () => {
    overviewSort = sortSel.value as typeof overviewSort;
    renderBody();
  });

  renderBody();
  window.dispatchEvent(
    new CustomEvent('maker-overlay-open', { detail: { source: 'asset-preview' } })
  );
  window.requestAnimationFrame(() => searchInput.focus({ preventScroll: true }));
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
