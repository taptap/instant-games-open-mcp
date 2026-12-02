import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  canvasThumbHashAspectRatio,
  canvasThumbHashDecode,
  canvasThumbHashEncode,
  isCanvasThumbHash,
} from '../../../../packages/maker-canvas/src/features/thumbhash.js';
import { MakerCanvasFiles } from '../files.js';

function image(w: number, h: number, pixel: (x: number, y: number) => number[]) {
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rgba.set(pixel(x, y), (y * w + x) * 4);
  return rgba;
}

test('a solid image round-trips to the same colour in a few dozen bytes', () => {
  const hash = canvasThumbHashEncode(
    40,
    30,
    image(40, 30, () => [200, 60, 30, 255])
  );
  expect(hash.length).toBeLessThanOrEqual(40);
  const base64 = Buffer.from(hash).toString('base64');
  expect(isCanvasThumbHash(base64)).toBe(true);
  const decoded = canvasThumbHashDecode(hash);
  expect(decoded.w).toBe(32);
  const [r, g, b, a] = decoded.rgba.slice(0, 4);
  expect(Math.abs(r - 200)).toBeLessThan(12);
  expect(Math.abs(g - 60)).toBeLessThan(12);
  expect(Math.abs(b - 30)).toBeLessThan(12);
  expect(a).toBe(255);
});

test('layout, aspect ratio and transparency survive encoding', () => {
  const split = canvasThumbHashDecode(
    canvasThumbHashEncode(
      60,
      30,
      image(60, 30, (x) => (x < 30 ? [255, 0, 0, 255] : [0, 0, 255, 255]))
    )
  );
  expect(
    canvasThumbHashAspectRatio(
      canvasThumbHashEncode(
        60,
        30,
        image(60, 30, () => [0, 0, 0, 255])
      )
    )
  ).toBeGreaterThan(1.5);
  expect(split.w).toBeGreaterThan(split.h);
  const row = (split.h >> 1) * split.w * 4;
  const left = split.rgba.slice(row, row + 4);
  const right = split.rgba.slice(row + (split.w - 1) * 4, row + split.w * 4);
  expect(left[0]).toBeGreaterThan(left[2]);
  expect(right[2]).toBeGreaterThan(right[0]);
  const faded = canvasThumbHashDecode(
    canvasThumbHashEncode(
      20,
      20,
      image(20, 20, (x) => [0, 200, 0, x < 10 ? 0 : 255])
    )
  );
  expect(faded.rgba[3]).toBeLessThan(faded.rgba[faded.w * 4 - 1]);
  expect(() => canvasThumbHashEncode(101, 10, new Uint8ClampedArray(101 * 40))).toThrow();
  expect(isCanvasThumbHash('not base64!')).toBe(false);
});

test('the local store keeps a thumbhash while the file keeps its size', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-thumbhash-'));
  try {
    const files = new MakerCanvasFiles(root);
    const created = await files.create(undefined, 'starter');
    const loaded = await files.load(created.id);
    const card = loaded.nodes.find((node) => node.type === 'image' && node.imageInfo)!;
    const hash = Buffer.from(
      canvasThumbHashEncode(
        4,
        4,
        image(4, 4, () => [9, 9, 9, 255])
      )
    ).toString('base64');
    card.imageInfo!.thumbhash = hash;
    const saved = await files.save(created.id, loaded, loaded.revision);
    expect(
      (await new MakerCanvasFiles(root).load(created.id)).nodes.find((node) => node.id === card.id)!
        .imageInfo!.thumbhash
    ).toBe(hash);
    // A hash recorded for other pixel dimensions belongs to other bytes and is dropped.
    const stale = structuredClone(saved);
    const other = stale.nodes.find((node) => node.id === card.id)!;
    other.imageInfo = {
      width: other.imageInfo!.width + 1,
      height: other.imageInfo!.height,
      thumbhash: hash,
    };
    await files.save(created.id, stale, saved.revision);
    expect(
      (await files.load(created.id)).nodes.find((node) => node.id === card.id)!.imageInfo!.thumbhash
    ).toBeUndefined();
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
