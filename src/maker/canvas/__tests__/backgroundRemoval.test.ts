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
});
