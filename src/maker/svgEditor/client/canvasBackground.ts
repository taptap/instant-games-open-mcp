import {
  DEFAULT_CANVAS_BG_COLORS,
  normalizeCanvasBg,
  normalizeHexColor,
  type CanvasBgColorMap,
  type CanvasBackgroundPreferences,
  type CustomizableCanvasBgPreset,
} from '../canvasBackgroundPreferences.js';

export const CANVAS_BG_STORAGE_KEY = 'maker.svgEditor.canvasBg';
export const CANVAS_BG_COLORS_STORAGE_KEY = 'maker.svgEditor.canvasBgColors';

export interface CanvasBgPalette {
  hex: string;
  rgb: string;
  secRgb: string;
  darkBase: string;
  lightBase: string;
  darkInkRgb: string;
  lightInkRgb: string;
}

function hexToRgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v)))
      .toString(16)
      .padStart(2, '0');
  return `#${clamp(r)}${clamp(g)}${clamp(b)}`;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
  else if (max === gn) h = ((bn - rn) / d + 2) * 60;
  else h = ((rn - gn) / d + 4) * 60;
  return [h, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hue = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - c / 2;
  let rn = 0;
  let gn = 0;
  let bn = 0;
  if (hue < 60) [rn, gn, bn] = [c, x, 0];
  else if (hue < 120) [rn, gn, bn] = [x, c, 0];
  else if (hue < 180) [rn, gn, bn] = [0, c, x];
  else if (hue < 240) [rn, gn, bn] = [0, x, c];
  else if (hue < 300) [rn, gn, bn] = [x, 0, c];
  else [rn, gn, bn] = [c, 0, x];
  return [Math.round((rn + m) * 255), Math.round((gn + m) * 255), Math.round((bn + m) * 255)];
}

function mixRgb(
  base: [number, number, number],
  tint: [number, number, number],
  weight: number
): [number, number, number] {
  return [
    Math.round(base[0] * (1 - weight) + tint[0] * weight),
    Math.round(base[1] * (1 - weight) + tint[1] * weight),
    Math.round(base[2] * (1 - weight) + tint[2] * weight),
  ];
}

export function computeCanvasBgPalette(
  inputHex: string,
  preset: CustomizableCanvasBgPreset = 'studio'
): CanvasBgPalette {
  const hex = normalizeHexColor(inputHex, DEFAULT_CANVAS_BG_COLORS[preset]);
  const [r, g, b] = hexToRgb(hex);
  const [h, s, l] = rgbToHsl(r, g, b);

  // Calibrate primary glow so very dark/light picks still produce crisp atmosphere
  const glowSat = Math.max(0.18, Math.min(0.82, s));
  const glowLight = Math.max(0.42, Math.min(0.68, l));
  const primaryGlow = hslToRgb(h, glowSat, glowLight);

  // Analogous secondary hue (+38 deg) for balanced two-point studio lighting
  const secGlow = hslToRgb(h + 38, Math.max(0.16, Math.min(0.72, s * 0.92)), glowLight);

  // Calibrated ink for dots & grid lines on dark vs light canvases
  const darkInk = hslToRgb(h, Math.min(0.75, s * 0.85), 0.78);
  const lightInk = hslToRgb(h, Math.min(0.52, s * 0.75), 0.32);

  // Subtle base tinting keeps cards popping without muddy backgrounds
  const darkAnchor: [number, number, number] = preset === 'blueprint' ? [13, 18, 25] : [16, 18, 23];
  const lightAnchor: [number, number, number] =
    preset === 'blueprint' ? [246, 245, 239] : [245, 244, 240];
  const darkBaseRgb = mixRgb(darkAnchor, primaryGlow, preset === 'blueprint' ? 0.06 : 0.055);
  const lightBaseRgb = mixRgb(lightAnchor, primaryGlow, 0.045);

  return {
    hex,
    rgb: `${primaryGlow[0]}, ${primaryGlow[1]}, ${primaryGlow[2]}`,
    secRgb: `${secGlow[0]}, ${secGlow[1]}, ${secGlow[2]}`,
    darkBase: rgbToHex(...darkBaseRgb),
    lightBase: rgbToHex(...lightBaseRgb),
    darkInkRgb: `${darkInk[0]}, ${darkInk[1]}, ${darkInk[2]}`,
    lightInkRgb: `${lightInk[0]}, ${lightInk[1]}, ${lightInk[2]}`,
  };
}

export function loadLegacyCanvasBackground(
  storage?: Pick<Storage, 'getItem'>
): CanvasBackgroundPreferences | null {
  try {
    const store = storage ?? window.localStorage;
    const preset = store.getItem(CANVAS_BG_STORAGE_KEY);
    const raw = store.getItem(CANVAS_BG_COLORS_STORAGE_KEY);
    if (preset === null && raw === null) return null;
    let colors: Partial<CanvasBgColorMap> = {};
    if (raw) {
      try {
        colors = (JSON.parse(raw) as Partial<CanvasBgColorMap>) ?? {};
      } catch {
        // Retain the previous preset if its color data is invalid.
      }
    }
    return {
      preset: normalizeCanvasBg(preset),
      colors: {
        studio: normalizeHexColor(colors.studio, DEFAULT_CANVAS_BG_COLORS.studio),
        blueprint: normalizeHexColor(colors.blueprint, DEFAULT_CANVAS_BG_COLORS.blueprint),
      },
    };
  } catch {
    return null;
  }
}
