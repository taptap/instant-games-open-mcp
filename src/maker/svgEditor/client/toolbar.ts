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

export function applyDockEdge(edge: 'bottom' | 'left' | 'right' | 'top', persist = true) {
  state.dockEdge = edge;
  toolsDock.dataset.dock = edge;
  canvas.dataset.toolsDock = edge;
  const tipPlace = edge === 'left' ? 'right' : edge === 'right' ? 'left' : '';
  for (const btn of Array.from(toolsDock.querySelectorAll<HTMLElement>('[data-tooltip]'))) {
    if (tipPlace) btn.dataset.tooltipPlacement = tipPlace;
    else delete btn.dataset.tooltipPlacement;
  }
  if (persist) {
    try {
      window.localStorage.setItem('maker-svg-tools-dock', edge);
    } catch {
      /* Ignore storage errors */
    }
  }
  window.requestAnimationFrame(() => updateToolIndicator());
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
