import {
  expandStagePreviewViewport,
  fitStagePreview,
  STAGE_PREVIEW_VIEWPORT,
} from '../stagePreview.js';

describe('SVG stage preview sizing', () => {
  test('uses a desktop layout independent of the card and expands to the plugin document', () => {
    expect(expandStagePreviewViewport(STAGE_PREVIEW_VIEWPORT, { width: 750, height: 520 })).toEqual(
      STAGE_PREVIEW_VIEWPORT
    );
    expect(
      expandStagePreviewViewport(STAGE_PREVIEW_VIEWPORT, { width: 1400.5, height: 1130 })
    ).toEqual({ width: 1401, height: 1130 });
    expect(
      expandStagePreviewViewport(STAGE_PREVIEW_VIEWPORT, { width: NaN, height: 10_000 })
    ).toEqual({ width: 1280, height: 2048 });
  });

  test.each([
    { width: 750, height: 125 },
    { width: 156, height: 520 },
  ])('fits a full measured viewport inside a $width × $height playback card', (bounds) => {
    const viewport = { width: 1400, height: 1160 };
    const { scale, left, top } = fitStagePreview(bounds, viewport);
    expect(left).toBeGreaterThanOrEqual(0);
    expect(top).toBeGreaterThanOrEqual(0);
    expect(viewport.width * scale + 2 * left).toBeCloseTo(bounds.width);
    expect(viewport.height * scale + 2 * top).toBeCloseTo(bounds.height);
    expect(Math.min(left, top)).toBeCloseTo(0);
  });
});
