export const CANVAS_BG_PRESETS = ['dots', 'studio', 'blueprint'] as const;

export type CanvasBgPreset = (typeof CANVAS_BG_PRESETS)[number];
export type CustomizableCanvasBgPreset = Exclude<CanvasBgPreset, 'dots'>;
export type CanvasBgColorMap = Record<CustomizableCanvasBgPreset, string>;

export interface CanvasBackgroundPreferences {
  preset: CanvasBgPreset;
  colors: CanvasBgColorMap;
}

export interface CanvasBackgroundPatch {
  preset?: CanvasBgPreset;
  colors?: Partial<CanvasBgColorMap>;
}

const TAPTAP_COLOR = '#00d9c5';
export const DEFAULT_CANVAS_BG: CanvasBgPreset = 'dots';
export const DEFAULT_CANVAS_BG_COLORS: Readonly<CanvasBgColorMap> = {
  studio: TAPTAP_COLOR,
  blueprint: TAPTAP_COLOR,
};

export const CANVAS_BG_SWATCHES = [
  { hex: TAPTAP_COLOR, label: 'TapTap 青' },
  { hex: '#5884e0', label: '海雾蓝' },
  { hex: '#8f70d6', label: '星雾紫' },
  { hex: '#2fb59b', label: '青玉绿' },
  { hex: '#d98a4a', label: '琥珀暖' },
  { hex: '#d46b8a', label: '绯樱粉' },
] as const;

export function isCanvasBgPreset(value: unknown): value is CanvasBgPreset {
  return value === 'dots' || value === 'studio' || value === 'blueprint';
}

export function normalizeCanvasBg(value: unknown): CanvasBgPreset {
  return isCanvasBgPreset(value) ? value : DEFAULT_CANVAS_BG;
}

export function normalizeHexColor(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(trimmed)) return trimmed;
  if (/^#[0-9a-f]{3}$/.test(trimmed)) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return fallback;
}

export function mergeCanvasBackgroundPreferences(
  current: CanvasBackgroundPreferences | null,
  patch: CanvasBackgroundPatch
): CanvasBackgroundPreferences {
  return {
    preset: patch.preset ?? current?.preset ?? DEFAULT_CANVAS_BG,
    colors: { ...DEFAULT_CANVAS_BG_COLORS, ...current?.colors, ...patch.colors },
  };
}

export function parseCanvasBackgroundPatch(value: unknown): CanvasBackgroundPatch | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const { preset, colors, ...rest } = value as Record<string, unknown>;
  if (Object.keys(rest).length || (preset !== undefined && !isCanvasBgPreset(preset))) return;
  const patch: CanvasBackgroundPatch = isCanvasBgPreset(preset) ? { preset } : {};
  if (colors !== undefined) {
    if (!colors || typeof colors !== 'object' || Array.isArray(colors)) return;
    patch.colors = {};
    for (const [key, color] of Object.entries(colors)) {
      const hex = normalizeHexColor(color, '');
      if ((key !== 'studio' && key !== 'blueprint') || !hex) return;
      patch.colors[key] = hex;
    }
  }
  if (patch.preset || Object.keys(patch.colors ?? {}).length) return patch;
}
