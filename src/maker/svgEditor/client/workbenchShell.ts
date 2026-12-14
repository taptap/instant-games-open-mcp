import type { SvgArtboardNode } from '../model.js';
import {
  canvas,
  inspectorPanel,
  inspectorToggle,
  statusBoardMeta,
  statusTimelineBtn,
  studioModeCanvasBtn,
  studioModeWorkbenchBtn,
  workbenchDock,
  workbenchDockBody,
  workbenchDockResize,
  workbenchDockToggleBtn,
} from './editorDom.js';
import { selectedNode, state, timelinePlayers } from './editorState.js';
import { updateToolsDockPosition } from './toolbar.js';

export async function showConsoleSessionNotice() {
  const notice = document.querySelector<HTMLElement>('#console-session-notice');
  if (!notice) return;
  try {
    const response = await fetch('/api/maker/console/status', { cache: 'no-store' });
    if (!response.ok) return;
    const status = (await response.json()) as {
      isPrimarySession?: boolean;
      isIsolatedHome?: boolean;
      port?: number;
      primaryOrigin?: string | null;
    };
    notice.hidden = !status.isIsolatedHome && status.isPrimarySession !== false;
    if (notice.hidden) return;
    const instance = status.isIsolatedHome ? '隔离 Home 控制台' : '临时控制台实例';
    notice.textContent =
      '当前为' +
      instance +
      '（端口 ' +
      status.port +
      '）。请核对操作目标。' +
      (status.primaryOrigin ? ' 主会话 ' + status.primaryOrigin : '');
  } catch {
    /* Older hosts may not expose their session identity. */
  }
}

export type WorkspaceMode = 'canvas' | 'studio';
export type TimelineDockPref = 'auto' | 'expanded' | 'collapsed';

export interface WorkspaceLensDefinition {
  id: string;
  label: string;
  available: boolean;
}

export interface WorkbenchDockModule {
  id: string;
  label: string;
  supportsNode: (node: SvgArtboardNode | null) => boolean;
  mount: (host: HTMLElement, node: SvgArtboardNode) => void;
  update: (node: SvgArtboardNode) => void;
  unmount: () => void;
  onResize?: (heightPx: number) => void;
}

export interface StudioViewportInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

const MODE_STORAGE_KEY = 'maker.svgEditor.workspaceMode.v1';
const DOCK_PREF_STORAGE_KEY = 'maker.svgEditor.timelineDockPref.v1';
const DOCK_HEIGHT_STORAGE_KEY = 'maker.svgEditor.timelineDockHeight.v1';
const INSPECTOR_WIDTH_STORAGE_KEY = 'maker.svgEditor.inspectorWidth.v1';

export const STUDIO_HEADER_HEIGHT = 42;
export const STUDIO_STATUS_HEIGHT = 26;
export const STUDIO_INSPECTOR_WIDTH = 296;
const MIN_INSPECTOR_WIDTH = 248;
const MAX_INSPECTOR_WIDTH = 480;
const MIN_DOCK_HEIGHT = 204;
const MAX_DOCK_HEIGHT = 540;
const DEFAULT_DOCK_HEIGHT = 308;

const registeredLenses = new Map<string, WorkspaceLensDefinition>();
const registeredDocks: WorkbenchDockModule[] = [];

let activeDockModule: WorkbenchDockModule | null = null;
let activeDockNodeId: string | null = null;
let workspaceMode: WorkspaceMode = loadWorkspaceMode();
let dockPref: TimelineDockPref = loadDockPref();
let dockHeightPx = loadDockHeight();
let inspectorWidthPx = loadInspectorWidth();
let dockMaximized = false;
let preMaxDockHeightPx = dockHeightPx;
const layoutListeners = new Set<() => void>();
let inspectorOpenBridge: ((open: boolean) => void) | null = null;

function readStorage(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, value);
  } catch {
    /* ignore storage quota / private mode */
  }
}

function loadWorkspaceMode(): WorkspaceMode {
  const saved = readStorage(MODE_STORAGE_KEY);
  return saved === 'canvas' || saved === 'studio' ? saved : 'studio';
}

function loadDockPref(): TimelineDockPref {
  const saved = readStorage(DOCK_PREF_STORAGE_KEY);
  return saved === 'auto' || saved === 'expanded' || saved === 'collapsed' ? saved : 'auto';
}

function loadDockHeight(): number {
  const raw = Number(readStorage(DOCK_HEIGHT_STORAGE_KEY));
  if (Number.isFinite(raw) && raw >= MIN_DOCK_HEIGHT && raw <= MAX_DOCK_HEIGHT) {
    return Math.round(raw);
  }
  return DEFAULT_DOCK_HEIGHT;
}

function loadInspectorWidth(): number {
  const raw = Number(readStorage(INSPECTOR_WIDTH_STORAGE_KEY));
  if (Number.isFinite(raw) && raw >= MIN_INSPECTOR_WIDTH && raw <= MAX_INSPECTOR_WIDTH) {
    return Math.round(raw);
  }
  return STUDIO_INSPECTOR_WIDTH;
}

export function registerWorkspaceLens(lens: WorkspaceLensDefinition) {
  registeredLenses.set(lens.id, lens);
}

export function listWorkspaceLenses(): WorkspaceLensDefinition[] {
  return Array.from(registeredLenses.values());
}

export function registerWorkbenchDockModule(mod: WorkbenchDockModule) {
  if (!registeredDocks.some((existing) => existing.id === mod.id)) {
    registeredDocks.push(mod);
  }
}

export function setWorkbenchInspectorBridge(fn: (open: boolean) => void) {
  inspectorOpenBridge = fn;
}

export function onWorkbenchLayoutChange(listener: () => void): () => void {
  layoutListeners.add(listener);
  return () => layoutListeners.delete(listener);
}

function notifyLayoutChange() {
  for (const fn of layoutListeners) fn();
}

export function getWorkspaceMode(): WorkspaceMode {
  return workspaceMode;
}

export function getTimelineDockPref(): TimelineDockPref {
  return dockPref;
}

export function isWorkbenchDockOpen(): boolean {
  return Boolean(workbenchDock && !workbenchDock.hidden && activeDockModule);
}

export function isWorkbenchDockMaximized(): boolean {
  return dockMaximized && isWorkbenchDockOpen();
}

export function toggleWorkbenchDockMaximized(): boolean {
  if (!isWorkbenchDockOpen()) {
    const opened = toggleWorkbenchDock(true);
    if (!opened) return false;
  }
  if (!dockMaximized) {
    preMaxDockHeightPx = dockHeightPx;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 900;
    dockHeightPx = Math.max(340, Math.min(MAX_DOCK_HEIGHT, Math.round(vh * 0.54)));
    dockMaximized = true;
  } else {
    dockHeightPx = Math.max(MIN_DOCK_HEIGHT, Math.min(MAX_DOCK_HEIGHT, preMaxDockHeightPx));
    dockMaximized = false;
  }
  if (workbenchDock) workbenchDock.style.height = `${dockHeightPx}px`;
  applyShellCssMetrics();
  activeDockModule?.onResize?.(dockHeightPx);
  notifyLayoutChange();
  return dockMaximized;
}

export function getStudioViewportInsets(): StudioViewportInsets {
  const inspectorOpen = Boolean(inspectorPanel && !inspectorPanel.hidden);
  const dockOpen = isWorkbenchDockOpen();
  return {
    top: STUDIO_HEADER_HEIGHT,
    right: inspectorOpen ? inspectorWidthPx : 0,
    bottom: STUDIO_STATUS_HEIGHT + (dockOpen ? dockHeightPx : 0),
    left: 0,
  };
}

function applyShellCssMetrics() {
  if (!canvas) return;
  const insets = getStudioViewportInsets();
  canvas.dataset.workspaceMode = workspaceMode;
  canvas.dataset.inspectorOpen = String(insets.right > 0);
  canvas.dataset.dockOpen = String(isWorkbenchDockOpen());
  canvas.style.setProperty('--studio-header-h', `${STUDIO_HEADER_HEIGHT}px`);
  canvas.style.setProperty('--studio-status-h', `${STUDIO_STATUS_HEIGHT}px`);
  canvas.style.setProperty('--studio-inspector-w', `${insets.right}px`);
  canvas.style.setProperty('--studio-dock-h', `${isWorkbenchDockOpen() ? dockHeightPx : 0}px`);
  updateToolsDockPosition();
}

function syncModeButtons() {
  const isStudio = workspaceMode === 'studio';
  if (studioModeCanvasBtn) {
    studioModeCanvasBtn.setAttribute('aria-checked', String(!isStudio));
    studioModeCanvasBtn.setAttribute('aria-pressed', String(!isStudio));
  }
  if (studioModeWorkbenchBtn) {
    studioModeWorkbenchBtn.setAttribute('aria-checked', String(isStudio));
    studioModeWorkbenchBtn.setAttribute('aria-pressed', String(isStudio));
  }
  const dockOpen = isWorkbenchDockOpen();
  if (workbenchDockToggleBtn) {
    workbenchDockToggleBtn.setAttribute('aria-pressed', String(dockOpen));
    workbenchDockToggleBtn.setAttribute('aria-expanded', String(dockOpen));
  }
  if (statusTimelineBtn) {
    statusTimelineBtn.setAttribute('aria-pressed', String(dockOpen));
  }
}

export function setWorkspaceMode(next: WorkspaceMode) {
  if (workspaceMode === next) return;
  workspaceMode = next;
  writeStorage(MODE_STORAGE_KEY, next);
  if (next === 'canvas') {
    state.inspectorManuallyClosed = true;
    inspectorOpenBridge?.(false);
    unmountActiveDock();
  } else {
    state.inspectorManuallyClosed = false;
    if (selectedNode()) inspectorOpenBridge?.(true);
    if (dockPref === 'collapsed') {
      dockPref = 'auto';
      writeStorage(DOCK_PREF_STORAGE_KEY, dockPref);
    }
  }
  syncWorkbenchShell();
  notifyLayoutChange();
}

export function toggleWorkbenchDock(force?: boolean) {
  const node = selectedNode();
  const candidate = node ? registeredDocks.find((mod) => mod.supportsNode(node)) : undefined;
  const wantOpen = force !== undefined ? force : !isWorkbenchDockOpen();
  if (wantOpen && !candidate) {
    return false;
  }
  if (wantOpen) {
    if (workspaceMode === 'canvas') {
      workspaceMode = 'studio';
      writeStorage(MODE_STORAGE_KEY, 'studio');
    }
    dockPref = 'expanded';
    writeStorage(DOCK_PREF_STORAGE_KEY, dockPref);
  } else {
    dockPref = 'collapsed';
    writeStorage(DOCK_PREF_STORAGE_KEY, dockPref);
  }
  syncWorkbenchShell();
  notifyLayoutChange();
  return true;
}

function unmountActiveDock() {
  if (activeDockModule) {
    activeDockModule.unmount();
    activeDockModule = null;
    activeDockNodeId = null;
  }
  if (workbenchDockBody) workbenchDockBody.replaceChildren();
  if (workbenchDock) workbenchDock.hidden = true;
}

function syncStatusBarReadout(node: SvgArtboardNode | null, dockCandidate?: WorkbenchDockModule) {
  if (statusBoardMeta) {
    const count = state.doc?.nodes.length ?? 0;
    if (node) {
      const w = Math.round(node.viewBox.width);
      const h = Math.round(node.viewBox.height);
      const trackCount = node.spec?.timeline?.tracks?.length ?? 0;
      statusBoardMeta.textContent =
        trackCount > 0
          ? `${node.title} · ${w}×${h} · ${trackCount} 轨`
          : `${node.title} · ${w}×${h}`;
    } else {
      statusBoardMeta.textContent = count > 0 ? `共 ${count} 块画板` : '空白画布';
    }
  }

  if (statusTimelineBtn) {
    const trackCount = node?.spec?.timeline?.tracks?.length ?? 0;
    const player = node ? timelinePlayers.get(node.id) : undefined;
    const hasMotion = Boolean(dockCandidate);
    statusTimelineBtn.hidden = !hasMotion;
    if (hasMotion) {
      const open = isWorkbenchDockOpen();
      const label =
        trackCount > 0 ? `多轨时间轴 · ${trackCount}轨` : player?.available ? '时间轴' : '时间轴';
      statusTimelineBtn.textContent = open ? `▾ ${label}` : `▴ ${label}`;
      statusTimelineBtn.title = open
        ? '收起底部多轨时间轴（Shift+T）'
        : '展开底部多轨时间轴（Shift+T）';
    }
  }

  if (workbenchDockToggleBtn) {
    workbenchDockToggleBtn.disabled = !dockCandidate;
    workbenchDockToggleBtn.title = dockCandidate
      ? '展开 / 收起多轨时间轴（Shift+T）'
      : '选中带动画或轨道的画板后可展开多轨时间轴（Shift+T）';
  }
}

export function syncWorkbenchShell() {
  const prevInsets = getStudioViewportInsets();
  const node = selectedNode() ?? null;
  const candidate = node ? registeredDocks.find((mod) => mod.supportsNode(node)) : undefined;

  const shouldShowDock = Boolean(
    candidate && node && workspaceMode === 'studio' && dockPref !== 'collapsed'
  );

  if (!shouldShowDock || !candidate || !node || !workbenchDock || !workbenchDockBody) {
    unmountActiveDock();
  } else {
    workbenchDock.hidden = false;
    workbenchDock.style.height = `${dockHeightPx}px`;
    if (activeDockModule !== candidate || activeDockNodeId !== node.id) {
      activeDockModule?.unmount();
      workbenchDockBody.replaceChildren();
      activeDockModule = candidate;
      activeDockNodeId = node.id;
      candidate.mount(workbenchDockBody, node);
    } else {
      candidate.update(node);
    }
  }

  applyShellCssMetrics();
  syncModeButtons();
  syncStatusBarReadout(node, candidate);

  const nextInsets = getStudioViewportInsets();
  if (
    prevInsets.top !== nextInsets.top ||
    prevInsets.right !== nextInsets.right ||
    prevInsets.bottom !== nextInsets.bottom
  ) {
    notifyLayoutChange();
  }
}

export function bindWorkbenchShell() {
  void showConsoleSessionNotice();
  registerWorkspaceLens({ id: 'svg', label: 'SVG 动效', available: true });

  studioModeCanvasBtn?.addEventListener('click', () => setWorkspaceMode('canvas'));
  studioModeWorkbenchBtn?.addEventListener('click', () => setWorkspaceMode('studio'));
  workbenchDockToggleBtn?.addEventListener('click', () => {
    toggleWorkbenchDock();
  });
  statusTimelineBtn?.addEventListener('click', () => {
    toggleWorkbenchDock();
  });

  const resizeHandle = workbenchDockResize;
  const dockEl = workbenchDock;
  if (resizeHandle && dockEl) {
    let resizing = false;
    let startY = 0;
    let startH = dockHeightPx;
    resizeHandle.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0 || !isWorkbenchDockOpen()) return;
      ev.preventDefault();
      ev.stopPropagation();
      resizing = true;
      startY = ev.clientY;
      startH = dockHeightPx;
      resizeHandle.dataset.active = 'true';
      try {
        resizeHandle.setPointerCapture(ev.pointerId);
      } catch {
        /* ignore */
      }
    });
    resizeHandle.addEventListener('pointermove', (ev) => {
      if (!resizing) return;
      const dy = startY - ev.clientY;
      const maxDynamic = Math.min(
        MAX_DOCK_HEIGHT,
        Math.max(MIN_DOCK_HEIGHT, window.innerHeight - 240)
      );
      const nextH = Math.round(Math.max(MIN_DOCK_HEIGHT, Math.min(maxDynamic, startH + dy)));
      if (nextH === dockHeightPx) return;
      dockHeightPx = nextH;
      dockEl.style.height = `${dockHeightPx}px`;
      applyShellCssMetrics();
      activeDockModule?.onResize?.(dockHeightPx);
      notifyLayoutChange();
    });
    const finishResize = () => {
      if (!resizing) return;
      resizing = false;
      delete resizeHandle.dataset.active;
      writeStorage(DOCK_HEIGHT_STORAGE_KEY, String(dockHeightPx));
    };
    resizeHandle.addEventListener('pointerup', finishResize);
    resizeHandle.addEventListener('pointercancel', finishResize);
  }

  // Mount draggable left-edge splitter on Right Studio Inspector sidebar
  if (inspectorPanel && !inspectorPanel.querySelector('.studio-inspector-resize')) {
    const inspHandle = document.createElement('div');
    inspHandle.className = 'studio-inspector-resize';
    inspHandle.title = '左右拖动调节侧边栏宽度';
    inspHandle.setAttribute('role', 'separator');
    inspHandle.setAttribute('aria-orientation', 'vertical');
    inspectorPanel.append(inspHandle);

    let resizingInsp = false;
    let inspStartX = 0;
    let inspStartW = inspectorWidthPx;
    inspHandle.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0 || inspectorPanel.hidden) return;
      ev.preventDefault();
      ev.stopPropagation();
      resizingInsp = true;
      inspStartX = ev.clientX;
      inspStartW = inspectorWidthPx;
      inspHandle.dataset.active = 'true';
      try {
        inspHandle.setPointerCapture(ev.pointerId);
      } catch {
        /* ignore */
      }
    });
    inspHandle.addEventListener('pointermove', (ev) => {
      if (!resizingInsp) return;
      const dx = inspStartX - ev.clientX;
      const maxDynamic = Math.min(
        MAX_INSPECTOR_WIDTH,
        Math.max(MIN_INSPECTOR_WIDTH, Math.round(window.innerWidth * 0.44))
      );
      const nextW = Math.round(
        Math.max(MIN_INSPECTOR_WIDTH, Math.min(maxDynamic, inspStartW + dx))
      );
      if (nextW === inspectorWidthPx) return;
      inspectorWidthPx = nextW;
      applyShellCssMetrics();
      notifyLayoutChange();
    });
    const finishInspResize = () => {
      if (!resizingInsp) return;
      resizingInsp = false;
      delete inspHandle.dataset.active;
      writeStorage(INSPECTOR_WIDTH_STORAGE_KEY, String(inspectorWidthPx));
      activeDockModule?.onResize?.(dockHeightPx);
    };
    inspHandle.addEventListener('pointerup', finishInspResize);
    inspHandle.addEventListener('pointercancel', finishInspResize);
  }

  // Keep inspector button aria-pressed synchronized
  if (inspectorToggle && inspectorPanel) {
    applyShellCssMetrics();
    syncModeButtons();
  }
}
