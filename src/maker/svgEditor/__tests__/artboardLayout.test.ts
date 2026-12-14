import {
  auditUiLayerLayout,
  buildBlankArtboardSvg,
  computeAnchorReflowPlan,
  computeGameSafeArea,
  computeLayerSmartSnap,
  GAME_RESOLUTION_PRESETS,
} from '../client/artboardLayout.js';

describe('Game UI multi-resolution presets, Safe Area, Smart Guides, and Anchor Reflow', () => {
  test('ships standard 4:3, 16:9, 20:9 landscape, portrait, and 1:1 presets', () => {
    expect(GAME_RESOLUTION_PRESETS.map((p) => p.id)).toEqual([
      '16:9',
      '20:9',
      '4:3',
      '9:16',
      '9:20',
      '1:1',
    ]);
    const blank = buildBlankArtboardSvg(1600, 720);
    expect(blank).toContain('viewBox="0 0 1600 720"');
  });

  test('computeGameSafeArea computes ultra-wide notch margins and 4:3 core action band', () => {
    const wide = computeGameSafeArea({ minX: 0, minY: 0, width: 1600, height: 720 });
    expect(wide.aspectLabel).toContain('20:9');
    expect(wide.safeRect.x).toBeCloseTo(88, 0);
    expect(wide.core4x3Rect).not.toBeNull();
    expect(wide.core4x3Rect!.width).toBeCloseTo(960, 0);
    expect(wide.core4x3Rect!.x).toBeCloseTo(320, 0);

    const square = computeGameSafeArea({ minX: 0, minY: 0, width: 960, height: 720 });
    expect(square.aspectLabel).toContain('4:3');
    expect(square.core4x3Rect).toBeNull();
  });

  test('auditUiLayerLayout flags undersized touch targets and safe-area spillover but ignores full-bleed backgrounds', () => {
    const vb = { minX: 0, minY: 0, width: 1280, height: 720 };
    expect(auditUiLayerLayout({ x: 0, y: 0, width: 1280, height: 720 }, vb, 'bg-sky')).toEqual([]);

    const tinyEdgeBtn = auditUiLayerLayout({ x: 6, y: 6, width: 32, height: 30 }, vb, 'btn-close');
    expect(tinyEdgeBtn.length).toBe(2);
    expect(tinyEdgeBtn[0]).toContain('触控热区偏小');
    expect(tinyEdgeBtn[1]).toContain('安全区');

    const healthyBtn = auditUiLayerLayout(
      { x: 100, y: 100, width: 140, height: 56 },
      vb,
      'btn-play'
    );
    expect(healthyBtn).toEqual([]);
  });

  test('computeLayerSmartSnap snaps to artboard center, Safe Area, sibling layers, and mapped ruler guides', () => {
    const vb = { minX: 0, minY: 0, width: 1280, height: 720 };
    // Moving button close to horizontal center (640) and sibling top (520)
    const snap = computeLayerSmartSnap({
      moving: { x: 562, y: 517, width: 160, height: 60 },
      vb,
      siblings: [{ id: 'btn-shop', x: 960, y: 520, width: 120, height: 60 }],
      rulerGuides: [],
      threshold: 8,
    });
    // Center of moving is 562+80=642 -> snaps -2 to 640; top is 517 -> snaps +3 to sibling top 520
    expect(snap.dx).toBe(-2);
    expect(snap.dy).toBe(3);
    expect(snap.guides.some((g) => g.axis === 'x' && g.kind === 'center')).toBe(true);
    expect(snap.guides.some((g) => g.axis === 'y' && g.kind === 'sibling')).toBe(true);

    // Ruler guide snap
    const guideSnap = computeLayerSmartSnap({
      moving: { x: 204, y: 150, width: 100, height: 50 },
      vb,
      siblings: [],
      rulerGuides: [{ axis: 'x', position: 200 }],
      threshold: 8,
    });
    expect(guideSnap.dx).toBe(-4);
    expect(guideSnap.guides.some((g) => g.kind === 'guide')).toBe(true);
  });

  test('computeAnchorReflowPlan pins HUD corners, centers hero, and cover-scales background across 16:9 -> 20:9 and 4:3', () => {
    const oldVb = { minX: 0, minY: 0, width: 1280, height: 720 };
    const layers = [
      { index: 0, rect: { x: 0, y: 0, width: 1280, height: 720 } }, // full-bleed background
      { index: 1, rect: { x: 540, y: 220, width: 200, height: 280 } }, // center hero
      { index: 2, rect: { x: 48, y: 36, width: 180, height: 64 } }, // top-left HP HUD
      { index: 3, rect: { x: 1060, y: 590, width: 160, height: 76 } }, // bottom-right Play CTA
    ];

    // 16:9 (1280x720) -> 20:9 (1600x720): +320px wider
    const to20x9 = computeAnchorReflowPlan(layers, oldVb, 1600, 720, 'anchor');
    expect(to20x9[0].anchorTag).toBe('cover-bg');
    expect(to20x9[0].scale).toBeCloseTo(1.25, 2);
    expect(to20x9[1]).toMatchObject({ dx: 160, dy: 0, scale: 1, anchorTag: 'center' });
    expect(to20x9[2]).toMatchObject({ dx: 0, dy: 0, scale: 1, anchorTag: 'left' });
    expect(to20x9[3]).toMatchObject({ dx: 320, dy: 0, scale: 1, anchorTag: 'right' });

    // 16:9 (1280x720) -> 4:3 (960x720): -320px narrower
    const to4x3 = computeAnchorReflowPlan(layers, oldVb, 960, 720, 'anchor');
    expect(to4x3[1]).toMatchObject({ dx: -160, dy: 0, anchorTag: 'center' });
    expect(to4x3[2]).toMatchObject({ dx: 0, dy: 0, anchorTag: 'left' });
    expect(to4x3[3]).toMatchObject({ dx: -320, dy: 0, anchorTag: 'right' });
  });
});
