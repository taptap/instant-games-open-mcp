import {
  CANVAS_BG_PRESETS,
  DEFAULT_CANVAS_BG,
  DEFAULT_CANVAS_BG_COLORS,
  mergeCanvasBackgroundPreferences,
  normalizeCanvasBg,
  normalizeHexColor,
  parseCanvasBackgroundPatch,
} from '../canvasBackgroundPreferences.js';
import {
  CANVAS_BG_COLORS_STORAGE_KEY,
  CANVAS_BG_STORAGE_KEY,
  computeCanvasBgPalette,
  loadLegacyCanvasBackground,
} from '../client/canvasBackground.js';
import { getSvgEditorPageHtml } from '../page.js';

test('normalizes canvas background presets and per-preset colors', () => {
  expect(CANVAS_BG_PRESETS).toEqual(['dots', 'studio', 'blueprint']);
  expect(normalizeCanvasBg('studio')).toBe('studio');
  expect(normalizeCanvasBg('blueprint')).toBe('blueprint');
  expect(normalizeCanvasBg('dots')).toBe('dots');
  expect(normalizeCanvasBg('unknown')).toBe(DEFAULT_CANVAS_BG);
  expect(normalizeCanvasBg(null)).toBe(DEFAULT_CANVAS_BG);
  expect(DEFAULT_CANVAS_BG_COLORS).toEqual({ studio: '#00d9c5', blueprint: '#00d9c5' });

  expect(normalizeHexColor('#ABC', '#000000')).toBe('#aabbcc');
  expect(normalizeHexColor('#2fb59b', '#000000')).toBe('#2fb59b');
  expect(normalizeHexColor('bad-color', '#5884e0')).toBe('#5884e0');

  const palette = computeCanvasBgPalette('#2fb59b', 'studio');
  expect(palette.hex).toBe('#2fb59b');
  expect(palette.darkBase).toMatch(/^#[0-9a-f]{6}$/);
  expect(palette.lightBase).toMatch(/^#[0-9a-f]{6}$/);
  expect(palette.rgb).toMatch(/^\d+, \d+, \d+$/);
  expect(palette.secRgb).not.toBe(palette.rgb);
});

test('reads previous browser preferences when available and rejects invalid color updates', () => {
  const backing = new Map<string, string>();
  const storage = { getItem: (key: string) => backing.get(key) ?? null };
  expect(loadLegacyCanvasBackground(storage)).toBeNull();
  backing.set(CANVAS_BG_STORAGE_KEY, 'blueprint');
  backing.set(CANVAS_BG_COLORS_STORAGE_KEY, '{"studio":"#8f70d6","blueprint":"#2fb59b"}');
  const legacy = loadLegacyCanvasBackground(storage);
  expect(legacy).toEqual({
    preset: 'blueprint',
    colors: { studio: '#8f70d6', blueprint: '#2fb59b' },
  });
  const patch = parseCanvasBackgroundPatch({ colors: { studio: '#123' } });
  expect(patch).toEqual({ colors: { studio: '#112233' } });
  expect(mergeCanvasBackgroundPreferences(legacy, patch!)).toEqual({
    preset: 'blueprint',
    colors: { studio: '#112233', blueprint: '#2fb59b' },
  });
  expect(parseCanvasBackgroundPatch({ colors: { studio: 'red' } })).toBeUndefined();
  expect(parseCanvasBackgroundPatch({ colors: { unexpected: '#fff' } })).toBeUndefined();
});

test('renders canvas settings color picker, presets, and draggable performance HUD markup', () => {
  const html = getSvgEditorPageHtml();
  expect(html).toContain('id="canvas-settings-btn"');
  expect(html).toContain('id="canvas-settings-panel"');
  expect(html).toContain('id="canvas-bg-color-input"');
  expect(html).toContain('id="canvas-bg-color-reset"');
  expect(html).toContain('data-bg-swatch="#00d9c5"');
  expect(html).toContain('data-canvas-bg="dots"');
  expect(html).toContain('data-canvas-bg="studio"');
  expect(html).toContain('data-canvas-bg="blueprint"');
  expect(html).toContain('id="canvas-performance-collapse"');
  expect(html).toContain('id="canvas-performance-spark"');
  expect(html).toContain('id="canvas-performance-export"');
  expect(html).toContain('id="stage-log-export"');
  expect(html).toContain('.canvas[data-canvas-bg="studio"]');
  expect(html).toContain('.canvas[data-canvas-bg="blueprint"]');
});
