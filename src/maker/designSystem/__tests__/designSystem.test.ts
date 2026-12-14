import {
  MAKER_DESIGN_TOKENS,
  MAKER_UI_ICONS,
  buildDesignSystemCss,
  getDesignSystemManifest,
  listMakerIconNames,
  renderMakerIcon,
} from '../index.js';
import { parseSvgXml, xmlValue } from '../../svgEditor/svgXml.js';

const families = ['blue', 'green', 'amber', 'coral', 'plum', 'crimson'] as const;
const themes = ['dark', 'light'] as const;
const solidHex = /^#[a-f0-9]{6}$/i;

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((start) => {
    const srgb = parseInt(hex.slice(start, start + 2), 16) / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

function contrast(foreground: string, background: string): number {
  const values = [luminance(foreground), luminance(background)].sort((a, b) => a - b);
  return (values[1] + 0.05) / (values[0] + 0.05);
}

test('defines a solid matte palette for both themes with readable label and action text', () => {
  const { typography, surfaces, palette, radii, spacing, zIndex } = MAKER_DESIGN_TOKENS;
  expect(typography.sizes).toEqual({
    xs: '10px',
    sm: '10.5px',
    md: '11.5px',
    base: '13px',
    lg: '15px',
  });
  expect(typography.weights).toEqual({ medium: 500, semibold: 600 });
  expect(typography.fontUi).toContain('"PingFang SC"');
  expect(typography.fontMono).toContain('monospace');
  expect(Object.keys(palette)).toEqual(families);
  expect(Object.keys(surfaces)).toEqual(themes);
  for (const theme of themes) {
    const colors = surfaces[theme];
    expect(Object.keys(colors)).toEqual([
      'page',
      'chrome',
      'card',
      'raised',
      'input',
      'hairline',
      'hairlineStrong',
      'actionBg',
      'actionInk',
      'inkEmphasis',
      'inkPrimary',
      'inkSecondary',
      'inkTertiary',
    ]);
    for (const color of Object.values(colors)) expect(color).toMatch(solidHex);
    expect(contrast(colors.actionInk, colors.actionBg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colors.inkTertiary, colors.raised)).toBeGreaterThanOrEqual(4.5);
    for (const family of families) {
      const { ink, bg, border, accent } = palette[family][theme];
      for (const color of [ink, bg, border, accent]) expect(color).toMatch(solidHex);
      expect(contrast(ink, bg)).toBeGreaterThanOrEqual(4.5);
    }
  }
  expect(radii.md).toBe('6px');
  expect(spacing.md).toBe('8px');
  expect(zIndex.dialog).toBeGreaterThan(zIndex.popover);
});

test('renders stable, self-contained decorative SVG icons', () => {
  const names = listMakerIconNames();
  expect(names).toEqual(Object.keys(MAKER_UI_ICONS));
  expect(names).toHaveLength(36);
  for (const name of names) {
    const { root, elements } = parseSvgXml(renderMakerIcon(name));
    expect(root.localName).toBe('svg');
    expect(xmlValue(root, 'viewBox')).toBe('0 0 16 16');
    expect(xmlValue(root, 'width')).toBe('16');
    expect(xmlValue(root, 'stroke')).toBe('currentColor');
    expect(xmlValue(root, 'stroke-width')).toBe('1.65');
    expect(xmlValue(root, 'stroke-linecap')).toBe('round');
    expect(xmlValue(root, 'stroke-linejoin')).toBe('round');
    expect(xmlValue(root, 'aria-hidden')).toBe('true');
    expect(elements.length).toBeGreaterThan(1);
    expect(
      elements.slice(1).every(({ localName }) => ['path', 'circle', 'rect'].includes(localName))
    ).toBe(true);
  }
  expect(renderMakerIcon('play', 20)).toContain('width="20" height="20"');
  expect(renderMakerIcon('play', Infinity)).toContain('width="16" height="16"');
  expect(renderMakerIcon('constructor')).toBe('');
});

test('generates namespaced variables, flat component styles and a small discovery manifest', () => {
  const css = buildDesignSystemCss();
  const dark = css.match(/:root\{([^}]*)\}/)?.[1];
  const light = css.match(/:root\[data-theme="light"\]\{([^}]*)\}/)?.[1];
  expect(dark).toContain('--mk-font-ui:' + MAKER_DESIGN_TOKENS.typography.fontUi + ';');
  expect(dark).toContain('--mk-text-md:11.5px;');
  expect(dark).toContain('--mk-page:' + MAKER_DESIGN_TOKENS.surfaces.dark.page + ';');
  expect(light).toContain('--mk-page:' + MAKER_DESIGN_TOKENS.surfaces.light.page + ';');
  for (const family of families) {
    expect(dark).toContain(
      '--mk-' + family + '-accent:' + MAKER_DESIGN_TOKENS.palette[family].dark.accent + ';'
    );
    expect(light).toContain(
      '--mk-' + family + '-accent:' + MAKER_DESIGN_TOKENS.palette[family].light.accent + ';'
    );
    expect(css).toContain('.mk-badge[data-tone="' + family + '"]');
  }
  for (const name of [
    'btn',
    'btn-primary',
    'icon-btn',
    'pill',
    'badge',
    'panel',
    'popover',
    'splitter',
    'empty',
  ])
    expect(css).toContain('.mk-' + name);
  expect(css).not.toMatch(/gradient|backdrop-filter|box-shadow/);
  expect(getDesignSystemManifest()).toEqual({
    source: 'src/maker/designSystem/',
    docs: 'docs/MAKER_UI_DESIGN_SYSTEM.md',
    style: 'flat-matte',
    themes,
    colorFamilies: families,
    iconCount: listMakerIconNames().length,
    iconNames: listMakerIconNames(),
  });
});
