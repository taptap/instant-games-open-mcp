import {
  ARROW_APPEARANCE,
  AUTO_DRAW_COLOR,
  FRAME_COLORS,
  NOTE_COLORS,
  STAMP_PRESETS,
  state,
  STROKE_COLORS,
} from './editorState.js';
import {
  canvas,
  canvasSettingsBtn,
  canvasSettingsPanel,
  composePanel,
  deliverPanel,
  importPanel,
  makeSvgIcon,
  shortcutsPanel,
  toolIndicator,
  toolOptionsBar,
  tools,
  toolsDock,
} from './editorDom.js';
import type { SvgArrowStyle } from '../model.js';
import { buildStampSvg } from './canvasItems.js';
import { setCanvasMenuOpen } from './canvasMenu.js';
import { positionSelectionBar } from './canvasSelection.js';

export function updateToolIndicator() {
  const activeTool = state.spaceHeld ? 'hand' : canvas.dataset.tool || 'select';
  const activeBtn = tools.find((btn) => btn.dataset.tool === activeTool) || tools[0];
  if (activeBtn) {
    toolIndicator.style.transform = `translate3d(${activeBtn.offsetLeft - 6}px, ${activeBtn.offsetTop - 6}px, 0)`;
  }
}

const TOOLS_DOCK_EDGE_KEY = 'maker-svg-tools-dock';
const TOOLS_DOCK_OFFSET_KEY = 'maker-svg-tools-dock-offset';

function readCanvasPxVar(name: string, fallback: number): number {
  try {
    const raw = window.getComputedStyle(canvas).getPropertyValue(name).trim();
    const parsed = parseFloat(raw);
    return Number.isFinite(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function getSafeCanvasBounds() {
  const rect = canvas.getBoundingClientRect();
  const headerH = readCanvasPxVar('--studio-header-h', 42);
  const statusH = readCanvasPxVar('--studio-status-h', 26);
  const dockH = readCanvasPxVar('--studio-dock-h', 0);
  const inspectorW = readCanvasPxVar('--studio-inspector-w', 0);
  const rulerInset = canvas.dataset.rulers === 'off' ? 0 : 20;
  const pad = 12;
  const safeTop = headerH + rulerInset + pad;
  const safeBottom = Math.max(safeTop + 80, rect.height - statusH - dockH - pad);
  const safeLeft = rulerInset + pad;
  const safeRight = Math.max(safeLeft + 120, rect.width - inspectorW - pad);
  return { rect, headerH, statusH, dockH, inspectorW, safeTop, safeBottom, safeLeft, safeRight };
}

export function updateToolsDockPosition() {
  if (!toolsDock || !canvas) return;
  const edge = state.dockEdge;
  const ratio = Math.max(
    0,
    Math.min(1, Number.isFinite(state.dockOffsetRatio) ? state.dockOffsetRatio : 0.5)
  );
  const { rect, statusH, dockH, safeTop, safeBottom, safeLeft, safeRight } = getSafeCanvasBounds();
  const maxAvailH = Math.max(120, Math.floor(safeBottom - safeTop));
  const maxAvailW = Math.max(180, Math.floor(safeRight - safeLeft));

  if (edge === 'left' || edge === 'right') {
    toolsDock.style.maxHeight = `${maxAvailH}px`;
    toolsDock.style.maxWidth = '';
    const measuredH = Math.min(maxAvailH, toolsDock.scrollHeight || toolsDock.offsetHeight || 420);
    const availH = Math.max(0, safeBottom - safeTop - measuredH);
    const topPx = Math.round(safeTop + availH * ratio);
    toolsDock.style.top = `${topPx}px`;
    toolsDock.style.bottom = 'auto';
    toolsDock.style.transform = 'none';
    if (edge === 'left') {
      toolsDock.style.left = `${Math.round(safeLeft)}px`;
      toolsDock.style.right = 'auto';
    } else {
      toolsDock.style.right = `${Math.round(rect.width - safeRight)}px`;
      toolsDock.style.left = 'auto';
    }
  } else {
    toolsDock.style.maxWidth = `${maxAvailW}px`;
    toolsDock.style.maxHeight = '';
    const measuredW = Math.min(maxAvailW, toolsDock.scrollWidth || toolsDock.offsetWidth || 420);
    const availW = Math.max(0, safeRight - safeLeft - measuredW);
    const leftPx = Math.round(safeLeft + availW * ratio);
    toolsDock.style.left = `${leftPx}px`;
    toolsDock.style.right = 'auto';
    toolsDock.style.transform = 'none';
    if (edge === 'top') {
      toolsDock.style.top = `${Math.round(safeTop)}px`;
      toolsDock.style.bottom = 'auto';
    } else {
      toolsDock.style.bottom = `${Math.round(statusH + dockH + 12)}px`;
      toolsDock.style.top = 'auto';
    }
  }
}

export function computeDockDragPlacement(
  clientX: number,
  clientY: number,
  previewEl?: HTMLElement | null
): { edge: 'bottom' | 'left' | 'right' | 'top'; offsetRatio: number } {
  const { rect, safeTop, safeBottom, safeLeft, safeRight } = getSafeCanvasBounds();
  const localX = clientX - rect.left;
  const localY = clientY - rect.top;
  const safeW = Math.max(1, safeRight - safeLeft);
  const safeH = Math.max(1, safeBottom - safeTop);
  const relX = Math.max(0, Math.min(1, (localX - safeLeft) / safeW));
  const relY = Math.max(0, Math.min(1, (localY - safeTop) / safeH));
  const distLeft = relX;
  const distRight = 1 - relX;
  const distTop = relY;
  const distBottom = 1 - relY;
  const minDist = Math.min(distLeft, distRight, distTop, distBottom);
  const edge: 'bottom' | 'left' | 'right' | 'top' =
    minDist === distLeft
      ? 'left'
      : minDist === distRight
        ? 'right'
        : minDist === distTop
          ? 'top'
          : 'bottom';

  const pillLong = Math.min(
    edge === 'left' || edge === 'right' ? safeH : safeW,
    Math.max(toolsDock.scrollWidth, toolsDock.scrollHeight, 360)
  );
  const pillShort = 52;
  let offsetRatio = 0.5;

  if (edge === 'left' || edge === 'right') {
    const availH = Math.max(1, safeH - pillLong);
    const desiredTop = localY - pillLong / 2;
    offsetRatio = Math.max(0, Math.min(1, (desiredTop - safeTop) / availH));
    if (previewEl) {
      const clampedTop = Math.round(rect.top + safeTop + availH * offsetRatio);
      previewEl.dataset.edge = edge;
      previewEl.style.width = `${pillShort}px`;
      previewEl.style.height = `${Math.round(pillLong)}px`;
      previewEl.style.top = `${clampedTop}px`;
      previewEl.style.bottom = 'auto';
      previewEl.style.transform = 'none';
      if (edge === 'left') {
        previewEl.style.left = `${Math.round(rect.left + safeLeft)}px`;
        previewEl.style.right = 'auto';
      } else {
        previewEl.style.left = `${Math.round(rect.left + safeRight - pillShort)}px`;
        previewEl.style.right = 'auto';
      }
    }
  } else {
    const availW = Math.max(1, safeW - pillLong);
    const desiredLeft = localX - pillLong / 2;
    offsetRatio = Math.max(0, Math.min(1, (desiredLeft - safeLeft) / availW));
    if (previewEl) {
      const clampedLeft = Math.round(rect.left + safeLeft + availW * offsetRatio);
      previewEl.dataset.edge = edge;
      previewEl.style.width = `${Math.round(pillLong)}px`;
      previewEl.style.height = `${pillShort}px`;
      previewEl.style.left = `${clampedLeft}px`;
      previewEl.style.right = 'auto';
      previewEl.style.transform = 'none';
      if (edge === 'top') {
        previewEl.style.top = `${Math.round(rect.top + safeTop)}px`;
        previewEl.style.bottom = 'auto';
      } else {
        previewEl.style.top = `${Math.round(rect.top + safeBottom - pillShort)}px`;
        previewEl.style.bottom = 'auto';
      }
    }
  }

  return { edge, offsetRatio: Math.round(offsetRatio * 1000) / 1000 };
}

export function loadSavedToolsDockPlacement(): {
  edge: 'bottom' | 'left' | 'right' | 'top' | null;
  offsetRatio: number;
} {
  try {
    const rawEdge = window.localStorage.getItem(TOOLS_DOCK_EDGE_KEY);
    const edge =
      rawEdge === 'bottom' || rawEdge === 'left' || rawEdge === 'right' || rawEdge === 'top'
        ? rawEdge
        : null;
    const rawOff = Number(window.localStorage.getItem(TOOLS_DOCK_OFFSET_KEY));
    const offsetRatio = Number.isFinite(rawOff) ? Math.max(0, Math.min(1, rawOff)) : 0.5;
    return { edge, offsetRatio };
  } catch {
    return { edge: null, offsetRatio: 0.5 };
  }
}

export function applyDockEdge(
  edge: 'bottom' | 'left' | 'right' | 'top',
  persist = true,
  offsetRatio?: number
) {
  state.dockEdge = edge;
  if (typeof offsetRatio === 'number' && Number.isFinite(offsetRatio)) {
    state.dockOffsetRatio = Math.max(0, Math.min(1, offsetRatio));
  }
  toolsDock.dataset.dock = edge;
  canvas.dataset.toolsDock = edge;
  const tipPlace = edge === 'left' ? 'right' : edge === 'right' ? 'left' : '';
  for (const btn of Array.from(toolsDock.querySelectorAll<HTMLElement>('[data-tooltip]'))) {
    if (tipPlace) btn.dataset.tooltipPlacement = tipPlace;
    else delete btn.dataset.tooltipPlacement;
  }
  if (persist) {
    try {
      window.localStorage.setItem(TOOLS_DOCK_EDGE_KEY, edge);
      window.localStorage.setItem(TOOLS_DOCK_OFFSET_KEY, String(state.dockOffsetRatio));
    } catch {
      /* Ignore storage errors */
    }
  }
  updateToolsDockPosition();
  window.requestAnimationFrame(() => {
    updateToolsDockPosition();
    updateToolIndicator();
  });
}

export function appendArrowStyles(
  container: HTMLElement,
  selected: SvgArrowStyle,
  onSelect: (style: SvgArrowStyle) => void,
  disabled = false
) {
  const group = document.createElement('div');
  group.className = 'seg-group compact arrow-style-options';
  group.setAttribute('role', 'radiogroup');
  group.setAttribute('aria-label', '箭头样式');
  for (const [style, [glyph, label]] of Object.entries(ARROW_APPEARANCE) as [
    SvgArrowStyle,
    [string, string],
  ][]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.disabled = disabled;
    button.className = 'seg-btn';
    button.setAttribute('role', 'radio');
    button.textContent = glyph;
    button.title = label;
    button.setAttribute('aria-label', label);
    const active = style === selected;
    button.setAttribute('aria-checked', String(active));
    button.setAttribute('aria-pressed', String(active));
    button.addEventListener('click', () => onSelect(style));
    group.append(button);
  }
  container.append(group);
}

function renderToolOptionsBar() {
  const activeTool = canvas.dataset.tool || 'select';
  toolOptionsBar.replaceChildren();
  if (!['frame', 'rectangle', 'text', 'note', 'pen', 'arrow', 'stamp'].includes(activeTool)) {
    toolOptionsBar.hidden = true;
    return;
  }
  toolOptionsBar.hidden = false;

  if (activeTool === 'stamp') {
    for (const sp of STAMP_PRESETS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'stamp-chip-btn';
      btn.setAttribute('aria-pressed', String(state.activeStampId === sp.id));
      btn.append(buildStampSvg(sp.id, sp.color), document.createTextNode(sp.label));
      btn.addEventListener('click', () => {
        state.activeStampId = sp.id;
        renderToolOptionsBar();
      });
      toolOptionsBar.append(btn);
    }
    return;
  }

  const palette =
    activeTool === 'note' ? NOTE_COLORS : activeTool === 'frame' ? FRAME_COLORS : STROKE_COLORS;
  const currentHex =
    activeTool === 'note'
      ? state.activeNoteColor
      : activeTool === 'frame'
        ? state.activeFrameColor
        : state.activeDrawColor;

  for (const hex of palette) {
    const dot = document.createElement('button');
    dot.type = 'button';
    dot.className = 'swatch-dot';
    dot.style.background = hex ?? AUTO_DRAW_COLOR;
    dot.title = hex ?? '自动（跟随主题）';
    dot.setAttribute('aria-label', dot.title);
    dot.setAttribute('aria-pressed', String(currentHex === hex));
    dot.addEventListener('click', () => {
      if (activeTool === 'note') state.activeNoteColor = hex ?? NOTE_COLORS[0];
      else if (activeTool === 'frame') state.activeFrameColor = hex ?? FRAME_COLORS[0];
      else state.activeDrawColor = hex;
      renderToolOptionsBar();
    });
    toolOptionsBar.append(dot);
  }

  if (activeTool === 'pen' || activeTool === 'arrow' || activeTool === 'rectangle') {
    const sep = document.createElement('span');
    sep.className = 'separator';
    toolOptionsBar.append(sep);
    const widthGroup = document.createElement('div');
    widthGroup.className = 'seg-group compact stroke-width-options';
    widthGroup.setAttribute('role', 'radiogroup');
    widthGroup.setAttribute('aria-label', '笔画粗细');
    for (const [w, label, icon] of [
      [2, '细线', 'strokeThin'],
      [4, '中线', 'strokeMedium'],
      [7, '粗线', 'strokeThick'],
    ] as const) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'seg-btn';
      btn.setAttribute('role', 'radio');
      const active = state.activeStrokeWidth === w;
      btn.setAttribute('aria-checked', String(active));
      btn.setAttribute('aria-pressed', String(active));
      btn.setAttribute('aria-label', label);
      btn.dataset.tooltip = label;
      btn.append(makeSvgIcon(icon));
      btn.addEventListener('click', () => {
        state.activeStrokeWidth = w;
        renderToolOptionsBar();
      });
      widthGroup.append(btn);
    }
    toolOptionsBar.append(widthGroup);
  }
  if (activeTool === 'arrow') {
    appendArrowStyles(toolOptionsBar, state.activeArrowStyle, (style) => {
      if (state.activeArrowStyle === style) return;
      state.activeArrowStyle = style;
      renderToolOptionsBar();
    });
  }
}

export function setTool(tool: string) {
  canvas.dataset.tool = tool;
  for (const button of tools) {
    button.setAttribute('aria-pressed', String(button.dataset.tool === tool));
  }
  updateToolIndicator();
  renderToolOptionsBar();
}

export function setShortcutsOpen(open: boolean) {
  shortcutsPanel.hidden = !open;
  if (open) {
    importPanel.hidden = true;
    deliverPanel.hidden = true;
    composePanel.hidden = true;
    canvasSettingsPanel.hidden = true;
    canvasSettingsBtn.setAttribute('aria-expanded', 'false');
    setCanvasMenuOpen(false);
  }
  positionSelectionBar();
}

export function setSpaceHeld(held: boolean) {
  state.spaceHeld = held;
  canvas.toggleAttribute('data-space', held);
  updateToolIndicator();
}
