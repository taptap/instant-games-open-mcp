import {
  CANVAS_BG_PRESETS,
  DEFAULT_CANVAS_BG_COLORS,
  normalizeCanvasBg,
  normalizeHexColor,
  type CanvasBackgroundPatch,
  type CanvasBackgroundPreferences,
  type CanvasBgColorMap,
  type CanvasBgPreset,
  type CustomizableCanvasBgPreset,
} from '../canvasBackgroundPreferences.js';
import { computeCanvasBgPalette, loadLegacyCanvasBackground } from './canvasBackground.js';
import { showToast } from './api.js';
import {
  canvas,
  canvasSettingsBtn,
  canvasSettingsPanel,
  closeCanvasSettingsPanelBtn,
  composePanel,
  deliverPanel,
  importPanel,
  shortcutsPanel,
} from './editorDom.js';
import { setCanvasMenuOpen } from './canvasMenu.js';
import { positionSelectionBar } from './canvasSelection.js';
import { state } from './editorState.js';
import { initCanvasPerformancePanel } from './performancePanel.js';

export interface CanvasPreferences {
  showTypeBadges: boolean;
  autoOpenInspector: boolean;
  defaultImageProvider: 'mcp' | 'maker' | 'custom';
  defaultAspectRatio: '1:1' | '16:9' | '9:16' | '4:3' | '3:4';
  defaultImageBackdrop: 'checker' | 'none' | 'dark' | 'light';
}

const PREFS_STORAGE_KEY = 'maker-canvas-prefs-v2';
const LEGACY_PREFS_STORAGE_KEY = 'maker-canvas-prefs-v1';

const DEFAULT_CANVAS_PREFS: CanvasPreferences = {
  showTypeBadges: true,
  autoOpenInspector: true,
  defaultImageProvider: 'maker',
  defaultAspectRatio: '1:1',
  defaultImageBackdrop: 'checker',
};

let canvasPrefs: CanvasPreferences = { ...DEFAULT_CANVAS_PREFS };

function loadCanvasPreferences(): CanvasPreferences {
  try {
    const rawV2 = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (rawV2) {
      const parsed = JSON.parse(rawV2) as Partial<CanvasPreferences>;
      return {
        showTypeBadges:
          typeof parsed.showTypeBadges === 'boolean'
            ? parsed.showTypeBadges
            : DEFAULT_CANVAS_PREFS.showTypeBadges,
        autoOpenInspector:
          typeof parsed.autoOpenInspector === 'boolean'
            ? parsed.autoOpenInspector
            : DEFAULT_CANVAS_PREFS.autoOpenInspector,
        defaultImageProvider:
          parsed.defaultImageProvider === 'maker' ||
          parsed.defaultImageProvider === 'custom' ||
          parsed.defaultImageProvider === 'mcp'
            ? parsed.defaultImageProvider
            : DEFAULT_CANVAS_PREFS.defaultImageProvider,
        defaultAspectRatio:
          parsed.defaultAspectRatio === '16:9' ||
          parsed.defaultAspectRatio === '9:16' ||
          parsed.defaultAspectRatio === '4:3' ||
          parsed.defaultAspectRatio === '3:4' ||
          parsed.defaultAspectRatio === '1:1'
            ? parsed.defaultAspectRatio
            : DEFAULT_CANVAS_PREFS.defaultAspectRatio,
        defaultImageBackdrop:
          parsed.defaultImageBackdrop === 'none' ||
          parsed.defaultImageBackdrop === 'dark' ||
          parsed.defaultImageBackdrop === 'light' ||
          parsed.defaultImageBackdrop === 'checker'
            ? parsed.defaultImageBackdrop
            : DEFAULT_CANVAS_PREFS.defaultImageBackdrop,
      };
    }
    const rawV1 = window.localStorage.getItem(LEGACY_PREFS_STORAGE_KEY);
    if (!rawV1) return { ...DEFAULT_CANVAS_PREFS };
    const parsed = JSON.parse(rawV1) as Partial<CanvasPreferences>;
    return {
      showTypeBadges:
        typeof parsed.showTypeBadges === 'boolean'
          ? parsed.showTypeBadges
          : DEFAULT_CANVAS_PREFS.showTypeBadges,
      autoOpenInspector:
        typeof parsed.autoOpenInspector === 'boolean'
          ? parsed.autoOpenInspector
          : DEFAULT_CANVAS_PREFS.autoOpenInspector,
      // Migrate legacy v1 default ('mcp') to 'maker'; keep explicit 'custom' choice.
      defaultImageProvider:
        parsed.defaultImageProvider === 'custom'
          ? 'custom'
          : DEFAULT_CANVAS_PREFS.defaultImageProvider,
      defaultAspectRatio:
        parsed.defaultAspectRatio === '16:9' ||
        parsed.defaultAspectRatio === '9:16' ||
        parsed.defaultAspectRatio === '4:3' ||
        parsed.defaultAspectRatio === '3:4' ||
        parsed.defaultAspectRatio === '1:1'
          ? parsed.defaultAspectRatio
          : DEFAULT_CANVAS_PREFS.defaultAspectRatio,
      defaultImageBackdrop:
        parsed.defaultImageBackdrop === 'none' ||
        parsed.defaultImageBackdrop === 'dark' ||
        parsed.defaultImageBackdrop === 'light' ||
        parsed.defaultImageBackdrop === 'checker'
          ? parsed.defaultImageBackdrop
          : DEFAULT_CANVAS_PREFS.defaultImageBackdrop,
    };
  } catch {
    return { ...DEFAULT_CANVAS_PREFS };
  }
}

function saveCanvasPreferences() {
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(canvasPrefs));
  } catch {
    // Ignore restricted storage environments
  }
}

function applyCanvasPreferencesToDom() {
  canvas.toggleAttribute('data-hide-type-badges', !canvasPrefs.showTypeBadges);
  canvas.dataset.defaultImageBackdrop = canvasPrefs.defaultImageBackdrop;
}

export function getCanvasPreference<K extends keyof CanvasPreferences>(
  key: K
): CanvasPreferences[K] {
  return canvasPrefs[key];
}

export function setCanvasPreference<K extends keyof CanvasPreferences>(
  key: K,
  value: CanvasPreferences[K]
) {
  canvasPrefs = { ...canvasPrefs, [key]: value };
  applyCanvasPreferencesToDom();
  saveCanvasPreferences();
}

let currentBg: CanvasBgPreset = 'dots';
let customColors: CanvasBgColorMap = { ...DEFAULT_CANVAS_BG_COLORS };
let writes = Promise.resolve();
let editCount = 0;

function saveBackground(patch: CanvasBackgroundPatch, ifUnset = false) {
  const edit = ifUnset ? editCount : ++editCount;
  writes = writes.then(async () => {
    try {
      const response = await fetch('/api/console-preferences/svg-canvas-background', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...patch, ifUnset }),
        keepalive: true,
      });
      if (!response.ok) throw new Error('Could not save background preferences');
      if (ifUnset && edit === editCount) {
        const { background } = (await response.json()) as {
          background: CanvasBackgroundPreferences;
        };
        if (edit !== editCount) return;
        customColors = background.colors;
        applyPaletteVars();
        applyCanvasBg(background.preset);
      }
    } catch {
      showToast('画布背景设置保存失败，请重新选择后再试', 'error');
    }
  });
}

function getBgButtons(): HTMLButtonElement[] {
  return Array.from(
    canvasSettingsPanel.querySelectorAll<HTMLButtonElement>('button[data-canvas-bg]')
  );
}

function getSwatchButtons(): HTMLButtonElement[] {
  return Array.from(
    canvasSettingsPanel.querySelectorAll<HTMLButtonElement>('button[data-bg-swatch]')
  );
}

function applyPaletteVars() {
  const studio = computeCanvasBgPalette(customColors.studio, 'studio');
  const bp = computeCanvasBgPalette(customColors.blueprint, 'blueprint');

  canvas.style.setProperty('--studio-base-dark', studio.darkBase);
  canvas.style.setProperty('--studio-base-light', studio.lightBase);
  canvas.style.setProperty('--studio-glow-a', studio.rgb);
  canvas.style.setProperty('--studio-glow-b', studio.secRgb);
  canvas.style.setProperty('--studio-dot-dark', studio.darkInkRgb);
  canvas.style.setProperty('--studio-dot-light', studio.lightInkRgb);

  canvas.style.setProperty('--bp-base-dark', bp.darkBase);
  canvas.style.setProperty('--bp-base-light', bp.lightBase);
  canvas.style.setProperty('--bp-glow', bp.rgb);
  canvas.style.setProperty('--bp-line-dark', bp.darkInkRgb);
  canvas.style.setProperty('--bp-line-light', bp.lightInkRgb);
}

function syncColorControls() {
  const row = canvasSettingsPanel.querySelector<HTMLElement>('#canvas-bg-color-row');
  const colorInput = canvasSettingsPanel.querySelector<HTMLInputElement>('#canvas-bg-color-input');
  const colorDot = canvasSettingsPanel.querySelector<HTMLElement>('#canvas-bg-color-dot');
  const hexLabel = canvasSettingsPanel.querySelector<HTMLElement>('#canvas-bg-color-hex');
  const resetBtn = canvasSettingsPanel.querySelector<HTMLButtonElement>('#canvas-bg-color-reset');
  if (!row || !colorInput || !colorDot || !hexLabel || !resetBtn) return;

  const preset = currentBg;
  row.hidden = preset === 'dots';
  if (preset === 'dots') return;
  const activeHex = customColors[preset];
  const defaultHex = DEFAULT_CANVAS_BG_COLORS[preset];

  colorInput.value = activeHex;
  colorDot.style.background = activeHex;
  hexLabel.textContent = activeHex.toUpperCase();
  resetBtn.hidden = activeHex === defaultHex;

  let matchedSwatch = false;
  for (const btn of getSwatchButtons()) {
    const isMatch = (btn.dataset.bgSwatch ?? '').toLowerCase() === activeHex;
    btn.setAttribute('aria-pressed', String(isMatch));
    if (isMatch) matchedSwatch = true;
  }
  const customPicker = colorInput.closest<HTMLElement>('.bg-color-picker');
  customPicker?.setAttribute('data-custom-active', String(!matchedSwatch));
}

function applyCanvasBgColor(preset: CustomizableCanvasBgPreset, hex: string, persist = false) {
  const next = normalizeHexColor(hex, DEFAULT_CANVAS_BG_COLORS[preset]);
  customColors = { ...customColors, [preset]: next };
  applyPaletteVars();
  syncColorControls();
  if (persist) {
    saveBackground({ colors: { [preset]: next } });
  }
}

function applyCanvasBg(preset: unknown, persist = false) {
  const next = normalizeCanvasBg(preset);
  currentBg = next;
  canvas.dataset.canvasBg = next;
  for (const btn of getBgButtons()) {
    const active = btn.dataset.canvasBg === next;
    btn.setAttribute('aria-checked', String(active));
    btn.setAttribute('aria-pressed', String(active));
    btn.tabIndex = active ? 0 : -1;
  }
  syncColorControls();
  if (persist) {
    saveBackground({ preset: next });
  }
}

export function setCanvasSettingsOpen(open: boolean) {
  canvasSettingsPanel.hidden = !open;
  canvasSettingsBtn.setAttribute('aria-expanded', String(open));
  if (open) {
    importPanel.hidden = true;
    deliverPanel.hidden = true;
    composePanel.hidden = true;
    shortcutsPanel.hidden = true;
    setCanvasMenuOpen(false);
  }
  positionSelectionBar();
}

export function initCanvasSettings() {
  const { canvasBg, savedStudioColor, savedBlueprintColor } = canvas.dataset;
  const legacy = savedStudioColor ? null : loadLegacyCanvasBackground();
  customColors = legacy?.colors ?? {
    studio: normalizeHexColor(savedStudioColor, DEFAULT_CANVAS_BG_COLORS.studio),
    blueprint: normalizeHexColor(savedBlueprintColor, DEFAULT_CANVAS_BG_COLORS.blueprint),
  };
  applyPaletteVars();
  applyCanvasBg(legacy?.preset ?? canvasBg);
  if (legacy) saveBackground(legacy, true);
  initCanvasPerformancePanel(canvas, () => state.doc);

  canvasSettingsBtn.addEventListener('click', () => {
    setCanvasSettingsOpen(canvasSettingsPanel.hidden);
  });

  closeCanvasSettingsPanelBtn.addEventListener('click', () => {
    setCanvasSettingsOpen(false);
  });

  const buttons = getBgButtons();
  for (const btn of buttons) {
    btn.addEventListener('click', () => {
      applyCanvasBg(btn.dataset.canvasBg, true);
    });
    btn.addEventListener('keydown', (event) => {
      const idx = CANVAS_BG_PRESETS.indexOf(normalizeCanvasBg(btn.dataset.canvasBg));
      if (idx < 0) return;
      let nextIdx = -1;
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
        nextIdx = (idx + 1) % CANVAS_BG_PRESETS.length;
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
        nextIdx = (idx - 1 + CANVAS_BG_PRESETS.length) % CANVAS_BG_PRESETS.length;
      }
      if (nextIdx < 0) return;
      event.preventDefault();
      const targetPreset = CANVAS_BG_PRESETS[nextIdx];
      applyCanvasBg(targetPreset, true);
      buttons.find((item) => item.dataset.canvasBg === targetPreset)?.focus();
    });
  }

  for (const swatch of getSwatchButtons()) {
    swatch.addEventListener('click', () => {
      if (currentBg !== 'studio' && currentBg !== 'blueprint') return;
      const hex = swatch.dataset.bgSwatch;
      if (hex) applyCanvasBgColor(currentBg, hex, true);
    });
  }

  const colorInput = canvasSettingsPanel.querySelector<HTMLInputElement>('#canvas-bg-color-input');
  colorInput?.addEventListener('input', () => {
    if (currentBg !== 'studio' && currentBg !== 'blueprint') return;
    applyCanvasBgColor(currentBg, colorInput.value, false);
  });
  colorInput?.addEventListener('change', () => {
    if (currentBg !== 'studio' && currentBg !== 'blueprint') return;
    applyCanvasBgColor(currentBg, colorInput.value, true);
  });

  const resetBtn = canvasSettingsPanel.querySelector<HTMLButtonElement>('#canvas-bg-color-reset');
  resetBtn?.addEventListener('click', () => {
    if (currentBg !== 'studio' && currentBg !== 'blueprint') return;
    applyCanvasBgColor(currentBg, DEFAULT_CANVAS_BG_COLORS[currentBg], true);
  });

  canvasPrefs = loadCanvasPreferences();
  applyCanvasPreferencesToDom();

  const badgesCb = canvasSettingsPanel.querySelector<HTMLInputElement>('#pref-show-type-badges');
  if (badgesCb) {
    badgesCb.checked = canvasPrefs.showTypeBadges;
    badgesCb.addEventListener('change', () => {
      setCanvasPreference('showTypeBadges', badgesCb.checked);
    });
  }
  const autoInspCb = canvasSettingsPanel.querySelector<HTMLInputElement>(
    '#pref-auto-open-inspector'
  );
  if (autoInspCb) {
    autoInspCb.checked = canvasPrefs.autoOpenInspector;
    autoInspCb.addEventListener('change', () => {
      setCanvasPreference('autoOpenInspector', autoInspCb.checked);
    });
  }
  const provSel = canvasSettingsPanel.querySelector<HTMLSelectElement>('#pref-image-provider');
  if (provSel) {
    provSel.value = canvasPrefs.defaultImageProvider;
    provSel.addEventListener('change', () => {
      setCanvasPreference(
        'defaultImageProvider',
        provSel.value as CanvasPreferences['defaultImageProvider']
      );
    });
  }
  const ratioSel = canvasSettingsPanel.querySelector<HTMLSelectElement>('#pref-aspect-ratio');
  if (ratioSel) {
    ratioSel.value = canvasPrefs.defaultAspectRatio;
    ratioSel.addEventListener('change', () => {
      setCanvasPreference(
        'defaultAspectRatio',
        ratioSel.value as CanvasPreferences['defaultAspectRatio']
      );
    });
  }
  const bgSel = canvasSettingsPanel.querySelector<HTMLSelectElement>('#pref-image-backdrop');
  if (bgSel) {
    bgSel.value = canvasPrefs.defaultImageBackdrop;
    bgSel.addEventListener('change', () => {
      setCanvasPreference(
        'defaultImageBackdrop',
        bgSel.value as CanvasPreferences['defaultImageBackdrop']
      );
    });
  }
}
