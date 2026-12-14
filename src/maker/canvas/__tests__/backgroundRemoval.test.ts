import {
  createBackgroundRemoval,
  stableBackgroundColor,
  type BackgroundOptions,
} from '../backgroundRemoval.js';

const removal = createBackgroundRemoval();
const defaults: BackgroundOptions = {
  automatic: true,
  tolerance: 24,
  softness: 16,
  despill: 0.5,
  mode: 'all',
};
function fixture() {
  const data = new Uint8ClampedArray(20 * 20 * 4);
  for (let pixel = 0; pixel < 400; pixel++) data.set([237, 98, 168, 255], pixel * 4);
  for (let row = 5; row < 15; row++)
    for (let column = 5; column < 15; column++)
      data.set([20, 180, 220, 255], (row * 20 + column) * 4);
  data.set([237, 98, 168, 255], (10 * 20 + 10) * 4);
  return data;
}
describe('automatic solid background removal', () => {
  test('detects the actual pink instead of a preset or a corner sample', () => {
    const data = fixture();
    data.set([20, 180, 220, 255], 0);
    expect(removal.detect(data, 20, 20)?.color).toEqual([237, 98, 168]);
  });
  test('all-color mode removes enclosed background without changing foreground', () => {
    const data = fixture();
    removal.process(data, 20, 20, defaults);
    expect(data[3]).toBe(0);
    expect(data[(10 * 20 + 10) * 4 + 3]).toBe(0);
    expect([...data.slice((8 * 20 + 8) * 4, (8 * 20 + 8) * 4 + 4)]).toEqual([20, 180, 220, 255]);
  });
  test('connected mode preserves the enclosed region', () => {
    const data = fixture();
    removal.process(data, 20, 20, { ...defaults, mode: 'connected' });
    expect(data[3]).toBe(0);
    expect(data[(10 * 20 + 10) * 4 + 3]).toBe(255);
  });
  test('does not guess on a transparent sprite or a complex background and reports distinct reasons', () => {
    const data = fixture();
    for (let pixel = 0; pixel < 400; pixel++) if (data[pixel * 4] === 237) data[pixel * 4 + 3] = 0;
    const before = data.slice();
    let transparentError: (Error & { code?: string }) | undefined;
    try {
      removal.process(data, 20, 20, defaults);
    } catch (error) {
      transparentError = error as Error & { code?: string };
    }
    expect(transparentError?.message).toContain('未可靠识别');
    expect(transparentError?.message).toContain('已是透明背景');
    expect(transparentError?.code).toBe('BACKGROUND_ALREADY_TRANSPARENT');
    expect(data).toEqual(before);

    const noise = new Uint8ClampedArray(400 * 4);
    for (let pixel = 0; pixel < 400; pixel++)
      noise.set([pixel % 256, (pixel * 13) % 256, (pixel * 37) % 256, 255], pixel * 4);
    expect(removal.detect(noise, 20, 20)).toBeUndefined();
    const noiseBefore = noise.slice();
    let complexError: (Error & { code?: string }) | undefined;
    try {
      removal.process(noise, 20, 20, defaults);
    } catch (error) {
      complexError = error as Error & { code?: string };
    }
    expect(complexError?.message).toContain('未可靠识别');
    expect(complexError?.message).toContain('背景过于复杂');
    expect(complexError?.code).toBe('BACKGROUND_NOT_DETECTED');
    expect(noise).toEqual(noiseBefore);

    // Translucent photo (e.g. 90% opacity) is not an already-transparent background.
    const translucentNoise = new Uint8ClampedArray(400 * 4);
    for (let pixel = 0; pixel < 400; pixel++)
      translucentNoise.set([pixel % 256, (pixel * 13) % 256, (pixel * 37) % 256, 230], pixel * 4);
    let translucentError: (Error & { code?: string }) | undefined;
    try {
      removal.process(translucentNoise, 20, 20, defaults);
    } catch (error) {
      translucentError = error as Error & { code?: string };
    }
    expect(translucentError?.code).toBe('BACKGROUND_NOT_DETECTED');
    expect(translucentError?.message).toContain('背景过于复杂');
  });
  test('matches small per-frame shifts but rejects a different background', () => {
    expect(() =>
      removal.process(fixture(), 20, 20, { ...defaults, color: [235, 100, 170] })
    ).not.toThrow();
    expect(() => removal.process(fixture(), 20, 20, { ...defaults, color: [0, 255, 0] })).toThrow(
      '差异较大'
    );
  });
  test('edge transition changes only near-background colors and supports no despill', () => {
    const data = fixture();
    data.set([207, 98, 168, 255], 0);
    removal.process(data, 20, 20, { ...defaults, despill: 0 });
    expect([...data.slice(0, 3)]).toEqual([207, 98, 168]);
    expect(data[3]).toBeGreaterThan(0);
    expect(data[3]).toBeLessThan(255);
  });
});

test('stable background ignores a leading flash and small frame-to-frame shifts', () => {
  expect(
    stableBackgroundColor([
      [253, 251, 252],
      [153, 3, 84],
      [151, 4, 82],
      [149, 2, 80],
    ])
  ).toEqual([151, 3, 82]);
  expect(
    stableBackgroundColor([
      [10, 20, 30],
      [200, 10, 40],
    ])
  ).toEqual([200, 10, 40]);
});

describe('upgraded multi-mode cutout engine', () => {
  test('smart-matte removes shaded green screen and enclosed armpit holes without punching cyan foreground', () => {
    const w = 24;
    const h = 24;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        // Shaded green screen (luma varies from 180 to 255, hue stays green)
        const g = x < 12 ? 250 : 195;
        data.set([10, g, 12, 255], (y * w + x) * 4);
      }
    }
    // Draw a ring-shaped subject (outer box with a 4x4 enclosed green hole inside)
    for (let y = 5; y < 19; y++) {
      for (let x = 5; x < 19; x++) {
        const isHole = x >= 10 && x <= 13 && y >= 10 && y <= 13;
        if (!isHole) data.set([220, 70, 50, 255], (y * w + x) * 4);
      }
    }
    removal.process(data, w, h, {
      automatic: true,
      mode: 'smart-matte',
      tolerance: 28,
      softness: 16,
      despill: 0.8,
      removeHoles: true,
    });
    // Both bright and shaded exterior green removed
    expect(data[3]).toBe(0);
    expect(data[(2 * w + 20) * 4 + 3]).toBe(0);
    // Enclosed green hole cleared cleanly
    expect(data[(11 * w + 11) * 4 + 3]).toBe(0);
    // Solid foreground untouched
    expect(data[(7 * w + 7) * 4 + 3]).toBe(255);
  });

  test('black-unpremultiply preserves translucent glow color and avoids NaN when softness/despill omitted', () => {
    const data = new Uint8ClampedArray(4 * 4 * 4);
    for (let i = 0; i < 16; i++) data.set([0, 0, 0, 255], i * 4);
    // Half-translucent warm orange flame pixel over black: [128, 64, 0]
    data.set([128, 64, 0, 255], (1 * 4 + 1) * 4);
    removal.process(data, 4, 4, {
      automatic: false,
      mode: 'black-unpremultiply',
      tolerance: 8,
      softness: 0,
      despill: 1,
    });
    expect(data[3]).toBe(0); // pure black removed
    const flameOff = (1 * 4 + 1) * 4;
    expect(data[flameOff + 3]).toBeGreaterThan(100);
    expect(data[flameOff + 3]).toBeLessThan(150);
    // Recovered RGB unmixed back toward vivid orange (R near 255, G near 128)
    expect(data[flameOff]).toBeGreaterThan(220);
    expect(data[flameOff + 1]).toBeGreaterThan(100);
  });

  test('pixel-crisp enforces strict binary alpha and protects 1px dark outline', () => {
    const w = 16;
    const h = 16;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) data.set([255, 0, 255, 255], i * 4);
    // 6x6 sprite with 1px black outline and cyan fill + 1 isolated speck
    for (let y = 5; y <= 10; y++) {
      for (let x = 5; x <= 10; x++) {
        const border = x === 5 || x === 10 || y === 5 || y === 10;
        data.set(border ? [18, 16, 22, 255] : [40, 200, 230, 255], (y * w + x) * 4);
      }
    }
    data.set([40, 200, 230, 255], (1 * w + 1) * 4); // isolated 1px speck
    removal.process(data, w, h, {
      automatic: true,
      mode: 'pixel-crisp',
      tolerance: 28,
      softness: 20,
      despill: 0.5,
    });
    for (let i = 0; i < w * h; i++) {
      const a = data[i * 4 + 3];
      expect(a === 0 || a === 255).toBe(true);
    }
    expect(data[(5 * w + 5) * 4 + 3]).toBe(255); // dark outline preserved
    expect(data[(1 * w + 1) * 4 + 3]).toBe(0); // isolated speck cleaned
  });

  test('portraitMatte protects pure black hair/pupils inside opaque portrait core', () => {
    const w = 24;
    const h = 24;
    const refData = new Uint8ClampedArray(w * h * 4);
    // Transparent outer border, opaque portrait center [6..17] with pure black pupil at (12,12)
    for (let y = 6; y <= 17; y++) {
      for (let x = 6; x <= 17; x++) {
        const isPupil = x >= 11 && x <= 13 && y >= 11 && y <= 13;
        refData.set(isPupil ? [2, 2, 2, 255] : [230, 190, 170, 255], (y * w + x) * 4);
      }
    }
    const matte = removal.createPortraitMatte({ width: w, height: h, data: refData });
    // Video frame on black backdrop: background is black, pupil is also pure black
    const frameData = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) frameData.set([0, 0, 0, 255], i * 4);
    for (let y = 6; y <= 17; y++) {
      for (let x = 6; x <= 17; x++) {
        const isPupil = x >= 11 && x <= 13 && y >= 11 && y <= 13;
        frameData.set(isPupil ? [2, 2, 2, 255] : [230, 190, 170, 255], (y * w + x) * 4);
      }
    }
    matte({ width: w, height: h, data: frameData }, 8);
    expect(frameData[3]).toBe(0); // outer black backdrop removed
    expect(frameData[(12 * w + 12) * 4 + 3]).toBe(255); // black pupil NOT punched transparent!
  });

  test('stabilizeSequenceAlpha suppresses single-frame compression alpha flicker', () => {
    const f0 = new Uint8ClampedArray([100, 100, 100, 255]);
    const f1 = new Uint8ClampedArray([100, 100, 100, 20]); // single-frame dropout flicker
    const f2 = new Uint8ClampedArray([100, 100, 100, 250]);
    removal.stabilizeSequenceAlpha([f0, f1, f2], 1, 1);
    expect(f1[3]).toBeGreaterThan(240);
  });

  test('diagnoseCutoutResult warns and suggests GPT cutout when image is barely removed or over-removed', () => {
    const allOpaque = new Uint8ClampedArray(100 * 4);
    for (let i = 0; i < 100; i++) allOpaque.set([120, 110, 90, 255], i * 4);
    const diag = removal.diagnoseCutoutResult(allOpaque, 10, 10);
    expect(diag.status).toBe('warn');
    expect(diag.suggestGpt).toBe(true);
  });

  test('smart-matte eliminates green-screen fur fringe and compressed enclosed leg slits', () => {
    const w = 24;
    const h = 24;
    const data = new Uint8ClampedArray(w * h * 4);
    // Vivid green backdrop [0, 228, 6]
    for (let i = 0; i < w * h; i++) data.set([0, 228, 6, 255], i * 4);
    // Dark gray monster body [6..17] with 1px green-blended fur fringe around perimeter
    // and a 2x4 YUV-darkened enclosed green slit inside [11..12, 10..13]
    for (let y = 5; y <= 18; y++) {
      for (let x = 5; x <= 18; x++) {
        const isFringe = x === 5 || x === 18 || y === 5 || y === 18;
        const isSlit = x >= 11 && x <= 12 && y >= 10 && y <= 13;
        if (isFringe) {
          // 50% mix of fur + green screen (formerly stayed opaque green!)
          data.set([58, 148, 64, 255], (y * w + x) * 4);
        } else if (isSlit) {
          // Compressed dark green gap between limbs
          data.set([30, 130, 35, 255], (y * w + x) * 4);
        } else {
          data.set([72, 70, 76, 255], (y * w + x) * 4);
        }
      }
    }
    removal.process(data, w, h, {
      automatic: true,
      mode: 'smart-matte',
      tolerance: 28,
      softness: 20,
      despill: 0.75,
      removeHoles: true,
    });
    // Fringe pixel should have zero green dominance and softened alpha
    const fringeOffset = (5 * w + 10) * 4;
    expect(
      data[fringeOffset + 1] - Math.max(data[fringeOffset], data[fringeOffset + 2])
    ).toBeLessThanOrEqual(8);
    expect(data[fringeOffset + 3]).toBeLessThan(200);
    // Enclosed compressed green slit should be cleared transparent
    const slitOffset = (11 * w + 11) * 4;
    expect(data[slitOffset + 3]).toBeLessThan(40);
    // Solid body remains opaque neutral gray
    const bodyOffset = (8 * w + 8) * 4;
    expect(data[bodyOffset + 3]).toBe(255);
  });
});

describe('black video with a transparent first frame', () => {
  test('recovers translucent hair and preserves dark fabric even after it moves', () => {
    const width = 80;
    const reference = new Uint8ClampedArray(width * 4);
    for (let x = 0; x < 20; x++) reference.set([255, 255, 255, 64], x * 4);
    for (let x = 30; x < 50; x++) reference.set([64, 64, 64, 255], x * 4);
    reference.set([24, 32, 64, 255], 40 * 4);
    const matte = removal.createPortraitMatte({ width, height: 1, data: reference });
    const frame = new Uint8ClampedArray(width * 4).fill(255);
    frame.set([64, 64, 64, 255], 10 * 4);
    frame.set([64, 64, 64, 255], 44 * 4);
    frame.set([24, 32, 64, 255], 76 * 4);
    frame.set([4, 4, 4, 255], 79 * 4);
    matte({ width, height: 1, data: frame }, 8);
    const pixel = (x: number) => Array.from(frame.slice(x * 4, x * 4 + 4));
    expect(pixel(10)).toEqual([255, 255, 255, 64]);
    expect(pixel(44)).toEqual([64, 64, 64, 255]);
    expect(pixel(76)).toEqual([24, 32, 64, 255]);
    expect(pixel(79)[3]).toBe(0);
    expect(() => matte({ width: 40, height: 2, data: frame }, 8)).toThrow('比例不一致');
  });

  test('clears exposed border-connected black backdrop when a limb moves while protecting enclosed black pupils', () => {
    const w = 16;
    const h = 16;
    const ref = new Uint8ClampedArray(w * h * 4);
    // Opaque body occupies [3..12, 3..12] in reference frame
    for (let y = 3; y <= 12; y++) {
      for (let x = 3; x <= 12; x++) {
        ref.set([180, 140, 120, 255], (y * w + x) * 4);
      }
    }
    const matte = removal.createPortraitMatte({ width: w, height: h, data: ref });
    // Current frame: left arm [3..6, 6..10] moved away exposing black backdrop connected to left border;
    // right eye pupil at (9, 8) is black but enclosed inside the character body [7..12, 3..12]
    const frame = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) frame.set([0, 0, 0, 255], i * 4);
    for (let y = 3; y <= 12; y++) {
      for (let x = 7; x <= 12; x++) {
        frame.set([180, 140, 120, 255], (y * w + x) * 4);
      }
    }
    // Black pupil inside enclosed body
    frame.set([2, 2, 2, 255], (8 * w + 9) * 4);
    matte({ width: w, height: h, data: frame }, 8);
    // Exposed area inside frame-0 coreMask (5, 8) must become transparent (no black ghost)
    expect(frame[(8 * w + 5) * 4 + 3]).toBe(0);
    // Enclosed black pupil inside current body (9, 8) stays opaque
    expect(frame[(8 * w + 9) * 4 + 3]).toBe(255);
  });

  test('preserves black hair/coat touching outer black backdrop when present in reference portrait', () => {
    const w = 16;
    const h = 16;
    const ref = new Uint8ClampedArray(w * h * 4);
    // Opaque black hair at top [4..11, 2..5] directly bordering outer transparent black backdrop,
    // and bright face below [4..11, 6..12]
    for (let y = 2; y <= 5; y++) {
      for (let x = 4; x <= 11; x++) ref.set([4, 4, 5, 255], (y * w + x) * 4);
    }
    for (let y = 6; y <= 12; y++) {
      for (let x = 4; x <= 11; x++) ref.set([200, 170, 150, 255], (y * w + x) * 4);
    }
    const matte = removal.createPortraitMatte({ width: w, height: h, data: ref });
    const frame = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) frame.set([0, 0, 0, 255], i * 4);
    for (let y = 2; y <= 5; y++) {
      for (let x = 4; x <= 11; x++) frame.set([4, 4, 5, 255], (y * w + x) * 4);
    }
    for (let y = 6; y <= 12; y++) {
      for (let x = 4; x <= 11; x++) frame.set([200, 170, 150, 255], (y * w + x) * 4);
    }
    matte({ width: w, height: h, data: frame }, 8);
    // Outer black backdrop is transparent
    expect(frame[(0 * w + 0) * 4 + 3]).toBe(0);
    // Black hair bordering outer black backdrop stays opaque (not flooded away)
    expect(frame[(3 * w + 7) * 4 + 3]).toBe(255);
    expect(frame[(2 * w + 7) * 4 + 3]).toBe(255);
  });

  test('stabilizeSequenceAlpha preserves moving thin details and never turns cleared pixels opaque black', () => {
    const w = 6;
    const h = 6;
    const makeFrame = () => new Uint8ClampedArray(w * h * 4);
    const f0 = makeFrame();
    const f1 = makeFrame();
    const f2 = makeFrame();
    // 1. Moving thin 3px weapon stroke only present in f1 at row y=1, x=1..3 (0, 255, 0)
    for (let x = 1; x <= 3; x++) f1.set([220, 220, 240, 255], (1 * w + x) * 4);
    // 2. Real cleared gap in f1 at (4, 4) where f0 & f2 were opaque red (255, 0, 255)
    f0.set([200, 40, 40, 255], (4 * w + 4) * 4);
    f2.set([200, 40, 40, 255], (4 * w + 4) * 4);
    // 3. Isolated 1px semi-transparent flicker speck at (0, 5) in f1 only
    f1.set([90, 90, 90, 120], (5 * w + 0) * 4);
    removal.stabilizeSequenceAlpha([f0, f1, f2], w, h);
    // Moving connected weapon stroke must stay opaque
    expect(f1[(1 * w + 2) * 4 + 3]).toBe(255);
    // Cleared gap must stay transparent (never opaque black [0, 0, 0, 255])
    expect(f1[(4 * w + 4) * 4 + 3]).toBe(0);
    // Isolated 1px flicker speck is suppressed
    expect(f1[(5 * w + 0) * 4 + 3]).toBe(0);
  });
});
