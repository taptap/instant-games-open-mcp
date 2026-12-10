import { getCardTypeDefinition, listCardTypeDefinitions } from '../client/cardRegistry.js';
import {
  buildCssFilterString,
  buildImageTransformString,
  computeNormalizedMaskBbox,
  removeBackgroundInPlace,
  sampleCornerBackgroundRgb,
} from '../client/imageProcessEngine.js';
import { advanceTimeline, NativeTimelinePlayer } from '../client/timelinePlayer.js';
import { pickNearestEdgeSide } from '../client/wireGeometry.js';
import { getSvgEditorPageHtml } from '../page.js';

describe('Omni-Canvas multi-media card registry, image processing, workbench dock & timeline loop', () => {
  test('CardTypeRegistry defines distinct SVG, Image, Stage, and future Video cards', () => {
    const defs = listCardTypeDefinitions();
    expect(defs.map((d) => d.kind)).toEqual(['svg', 'image', 'sandbox', 'video']);
    expect(getCardTypeDefinition('svg').generatingTheme).toBe('svg-blueprint');
    expect(getCardTypeDefinition('image').generatingTheme).toBe('image-wash');
    expect(getCardTypeDefinition('sandbox').generatingTheme).toBe('stage-boot');
    expect(getCardTypeDefinition('video').generatingTheme).toBe('video-film');
    for (const def of defs) {
      expect(def.iconMarkup.length).toBeGreaterThan(10);
      expect(def.connectable).toBe(true);
    }
  });

  test('edge-connected cutout removes outer solid background while protecting interior highlights', () => {
    const w = 5;
    const h = 5;
    const data = new Uint8ClampedArray(w * h * 4);
    const setPx = (x: number, y: number, r: number, g: number, b: number, a = 255) => {
      const i = (y * w + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = a;
    };
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) setPx(x, y, 255, 255, 255, 255);
    }
    for (let y = 1; y <= 3; y += 1) {
      for (let x = 1; x <= 3; x += 1) setPx(x, y, 30, 40, 50, 255);
    }
    setPx(2, 2, 255, 255, 255, 255);

    expect(sampleCornerBackgroundRgb({ width: w, height: h, data })).toEqual([255, 255, 255]);

    const res = removeBackgroundInPlace(
      { width: w, height: h, data },
      { tolerance: 20, feather: 0, globalColorKey: false }
    );
    expect(res.removedPixels).toBe(16);
    expect(data[3]).toBe(0);
    expect(data[(1 * w + 1) * 4 + 3]).toBe(255);
    expect(data[(2 * w + 2) * 4 + 3]).toBe(255);

    const resGlobal = removeBackgroundInPlace(
      { width: w, height: h, data },
      { tolerance: 20, feather: 0, targetRgb: [255, 255, 255], globalColorKey: true }
    );
    expect(resGlobal.removedPixels).toBe(1);
    expect(data[(2 * w + 2) * 4 + 3]).toBe(0);
  });

  test('buildCssFilterString and buildImageTransformString serialize active non-destructive visual params', () => {
    expect(buildCssFilterString({})).toBe('');
    expect(
      buildCssFilterString({ brightness: 100, contrast: 100, saturate: 100, hueRotate: 0 })
    ).toBe('');
    expect(
      buildCssFilterString({ brightness: 115, contrast: 90, saturate: 140, hueRotate: -25 })
    ).toBe('brightness(115%) contrast(90%) saturate(140%) hue-rotate(-25deg)');
    expect(buildImageTransformString({ rotateDeg: 90, flipX: true })).toBe(
      'rotate(90deg) scale(-1, 1)'
    );
  });

  test('computeNormalizedMaskBbox ignores erase-only strokes and clamps paint strokes to [0..1]', () => {
    expect(computeNormalizedMaskBbox([], 400, 300)).toBeNull();
    expect(
      computeNormalizedMaskBbox(
        [{ radius: 15, mode: 'erase', points: [{ x: 50, y: 50 }] }],
        400,
        300
      )
    ).toBeNull();
    const bbox = computeNormalizedMaskBbox(
      [
        {
          radius: 20,
          mode: 'paint',
          points: [
            { x: 100, y: 60 },
            { x: 200, y: 150 },
          ],
        },
        {
          radius: 10,
          mode: 'erase',
          points: [{ x: 350, y: 260 }],
        },
      ],
      400,
      300
    );
    expect(bbox).toEqual({ x: 0.2, y: 0.133, width: 0.35, height: 0.433 });
  });

  test('NativeTimelinePlayer loops by default for V2 tracks animations even when durationMs is explicit and supports toggleLoop()', () => {
    const fakeSvg = {
      getAnimations: () => [],
      querySelectorAll: () => [],
    } as unknown as SVGSVGElement;
    const player = new NativeTimelinePlayer(fakeSvg, {
      durationMs: 1200,
      fps: 30,
      tracks: [
        {
          id: 't1',
          kind: 'appearance',
          targetId: 'part_arm',
          property: 'opacity',
          keys: [
            { atMs: 0, value: 0.4 },
            { atMs: 1200, value: 1 },
          ],
        },
      ],
    });
    expect(player.loop).toBe(true);
    expect(advanceTimeline(1350, 0, 1200, player.loop)).toEqual({ time: 150, ended: false });

    player.toggleLoop();
    expect(player.loop).toBe(false);
    expect(advanceTimeline(1350, 0, 1200, player.loop)).toEqual({ time: 1200, ended: true });

    player.setLoop(true);
    expect(player.loop).toBe(true);
    player.dispose();
  });

  test('pickNearestEdgeSide uses true segment distance on wide rectangles', () => {
    const wide = { x: 0, y: 0, width: 300, height: 100 };
    expect(pickNearestEdgeSide(wide, { x: 280, y: 1 })).toBe('top');
    expect(pickNearestEdgeSide(wide, { x: 298, y: 25 })).toBe('right');
    expect(pickNearestEdgeSide(wide, { x: 20, y: 98 })).toBe('bottom');
    expect(pickNearestEdgeSide(wide, { x: 2, y: 80 })).toBe('left');
  });

  test('SVG editor page ships unified Noto Sans SC typography, AI image gen button, loop style, and reference wire styles', () => {
    const html = getSvgEditorPageHtml();
    expect(html).toContain('"Noto Sans SC"');
    expect(html).toContain('id="studio-image-gen-btn"');
    expect(html).toContain('id="collab-agents-pill"');
    expect(html).toContain('id="pref-show-type-badges"');
    expect(html).toContain('id="pref-image-provider"');
    expect(html).toContain('id="pref-aspect-ratio"');
    expect(html).toContain('id="pref-image-backdrop"');
    expect(html).toContain('[data-generating-theme="svg-blueprint"]');
    expect(html).toContain('[data-generating-theme="image-wash"]');
    expect(html).toContain('[data-generating-theme="video-film"]');
    expect(html).toContain('.tdock-loop-btn[data-active="true"]');
    expect(html).toContain('.wire-edge-group[data-edge-kind="reference"]');
    expect(html).toContain('.img-crop-frame');
    expect(html).toContain('.img-outpaint-outer');
  });
});
