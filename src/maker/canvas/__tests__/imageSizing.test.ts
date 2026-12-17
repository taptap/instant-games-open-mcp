import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  imageRatioInfo,
  nearestOutputRatio,
  resolveImageSize,
  canvasOriginalImage,
  preservesUiDesignPixels,
  imageResultWarning,
} from '../imageSizing.js';
import { readImageDimensions } from '../imageDimensions.js';
import { emptyDocument, type CanvasNode } from '../model.js';
import { MakerCanvasFiles } from '../files.js';

test.each([
  [1920, 1080, '16:9'],
  [1080, 1920, '9:16'],
  [1600, 1200, '4:3'],
  [1200, 1600, '3:4'],
  [2520, 1080, '21:9'],
  [1080, 2520, '9:21'],
  [1919, 1080, '16:9'],
])('classifies %ix%i without losing original pixels', (width, height, expected) => {
  const info = { width: Number(width), height: Number(height) };
  expect(imageRatioInfo(info).common).toBe(expected);
  expect(info).toEqual({ width, height });
});

test.each([
  [1920, 1081, '16:9'],
  [1344, 768, '16:9'],
  [1024, 1024, '1:1'],
  [1000, 300, undefined],
])('maps %ix%i to the nearest Maker Web preset', (width, height, expected) => {
  expect(nearestOutputRatio({ width: Number(width), height: Number(height) })).toBe(expected);
});

test('source sizing preserves uncommon and near-preset ratios while fixed presets remain available', () => {
  expect(imageRatioInfo({ width: 1700, height: 1000 }).warning).toContain('非常见');
  expect(resolveImageSize('source', '1K', { width: 1700, height: 1000 })).toMatchObject({
    aspectRatio: '17:10',
    targetSize: '1024x602',
  });
  expect(resolveImageSize('source', '1K', { width: 900, height: 2100 }).targetSize).toBe(
    '439x1024'
  );
  expect(resolveImageSize('source', '2K', { width: 1080, height: 2400 })).toMatchObject({
    aspectRatio: '9:20',
    targetSize: '922x2048',
  });
  expect(resolveImageSize('source', '2K', { width: 1919, height: 1080 }).targetSize).toBe(
    '2048x1153'
  );
  expect(resolveImageSize('16:9', '2K')).toMatchObject({ targetSize: '2048x1152' });
  expect(resolveImageSize('source', '2K', { width: 1080, height: 1920 }).targetSize).toBe(
    '1152x2048'
  );
  expect(resolveImageSize('21:9', '2K').targetSize).toBe('2048x878');
});

test('sizing rejects invalid input and outputs smaller than one pixel', () => {
  expect(() => resolveImageSize('source')).toThrow('跟随原稿需要');
  expect(() => resolveImageSize('source', '2K', { width: 0, height: 2400 })).toThrow('尺寸无效');
  expect(() => resolveImageSize('0:20')).toThrow('比例无效');
  expect(() => resolveImageSize('9:20', 'invalid')).toThrow('分辨率无效');
  expect(() => resolveImageSize('1:100000')).toThrow('不足 1 像素');
});

test('original stays anchored across generated intermediate images, and multiple roots are ambiguous', () => {
  const doc = emptyDocument();
  const make = (id: string): CanvasNode => ({
    id,
    type: 'image',
    title: id,
    x: 0,
    y: 0,
    width: 200,
    height: 200,
    assetPath: id + '.png',
  });
  const original = make('original'),
    clean = make('clean'),
    marked = make('marked');
  doc.nodes = [original, clean, marked];
  doc.edges = [
    { id: 'a', from: original.id, to: clean.id, kind: 'image-variant' },
    { id: 'b', from: clean.id, to: marked.id, kind: 'image-variant' },
  ];
  expect(canvasOriginalImage(doc, marked)).toBe(original);
  const other = make('other');
  doc.nodes.push(other);
  doc.edges.push({ id: 'c', from: other.id, to: marked.id, kind: 'image-variant' });
  expect(canvasOriginalImage(doc, marked)).toBeUndefined();
  expect(imageResultWarning({ width: 576, height: 1024 }, '1024x576')).toContain('比例');
  expect(imageResultWarning({ width: 1920, height: 1080 }, '1024x576')).toBeUndefined();
});

test('header dimensions handle PNG, rotated JPEG and WebP, and stored imageInfo cannot override files', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'canvas-size-'));
  try {
    const png = Buffer.alloc(24);
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(png);
    png.write('IHDR', 12);
    png.writeUInt32BE(1920, 16);
    png.writeUInt32BE(1080, 20);
    const filename = path.join(root, 'header.png');
    fs.writeFileSync(filename, png);
    expect(readImageDimensions(filename)).toEqual({ width: 1920, height: 1080 });
    const exif = Buffer.alloc(32);
    exif.write('Exif', 0);
    exif.write('II', 6);
    exif.writeUInt16LE(42, 8);
    exif.writeUInt32LE(8, 10);
    exif.writeUInt16LE(1, 14);
    exif.writeUInt16LE(0x112, 16);
    exif.writeUInt16LE(3, 18);
    exif.writeUInt32LE(1, 20);
    exif.writeUInt16LE(6, 24);
    const app = Buffer.from([255, 225, 0, 34]);
    const jpeg = Buffer.concat([
      Buffer.from([255, 216]),
      app,
      exif,
      Buffer.from([255, 192, 0, 7, 8, 4, 56, 7, 128, 255, 217]),
    ]);
    fs.writeFileSync(filename, jpeg);
    expect(readImageDimensions(filename)).toEqual({ width: 1080, height: 1920 });
    const webp = Buffer.alloc(30);
    webp.write('RIFF');
    webp.writeUInt32LE(22, 4);
    webp.write('WEBP', 8);
    webp.write('VP8X', 12);
    webp.writeUInt32LE(10, 16);
    webp.writeUIntLE(1919, 24, 3);
    webp.writeUIntLE(1079, 27, 3);
    fs.writeFileSync(filename, webp);
    expect(readImageDimensions(filename)).toEqual({ width: 1920, height: 1080 });
    const files = new MakerCanvasFiles(root);
    const doc = await files.create('size', 'empty');
    const media = await files.importImage(png);
    doc.nodes.push({
      id: crypto.randomUUID(),
      type: 'image',
      title: 'source',
      x: 0,
      y: 0,
      width: 200,
      height: 200,
      assetPath: media.relativePath,
      imageInfo: { width: 1, height: 1 },
    });
    expect((await files.save(doc.id, doc, doc.revision)).nodes[0].imageInfo).toEqual({
      width: 1920,
      height: 1080,
    });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('UI preparation preserves exact source pixels rather than a 2K long edge', () => {
  for (const original of [
    { width: 1920, height: 1080 },
    { width: 1080, height: 1920 },
    { width: 1919, height: 1080 },
    { width: 2560, height: 1440 },
  ]) {
    expect(resolveImageSize('source', '2K', original, true)).toMatchObject({
      ...original,
      targetSize: original.width + 'x' + original.height,
    });
  }
  expect(() => resolveImageSize('source', '2K', undefined, true)).toThrow('唯一');
  expect(imageResultWarning({ width: 2048, height: 1152 }, '1920x1080', true)).toContain(
    '像素尺寸'
  );
  expect(imageResultWarning({ width: 1920, height: 1080 }, '1920x1080', true)).toBeUndefined();
  expect(imageResultWarning({ width: 2048, height: 1152 }, '1920x1080')).toBeUndefined();
});

test('pixel preservation is limited to whole-screen UI preparation, never atlas layouts', () => {
  const doc = emptyDocument();
  const design: CanvasNode = {
    id: 'design',
    type: 'image',
    title: 'design',
    x: 0,
    y: 0,
    width: 200,
    height: 200,
    assetPath: 'design.png',
    uiRecognition: { enabled: false, inputRole: 'design', results: [] },
  };
  const work: CanvasNode = {
    ...design,
    id: 'work',
    uiRecognition: { enabled: false, inputRole: 'work-image', results: [] },
  };
  const cut: CanvasNode = {
    ...design,
    id: 'cut',
    uiRecognition: { enabled: true, inputRole: 'text-free', results: [] },
  };
  doc.nodes = [design, work, cut];
  doc.edges = [
    { id: 'a', from: design.id, to: work.id, kind: 'image-variant' },
    { id: 'b', from: work.id, to: cut.id, kind: 'image-variant' },
  ];
  expect(preservesUiDesignPixels(doc, design)).toBe(false);
  expect(preservesUiDesignPixels(doc, work)).toBe(true);
  expect(preservesUiDesignPixels(doc, cut)).toBe(true);
  expect(preservesUiDesignPixels(doc, { ...work, uiAtlasPrelayout: true })).toBe(false);
  expect(
    preservesUiDesignPixels(doc, { ...design, uiRecognition: undefined, uiAtlasGroup: 'icons' })
  ).toBe(false);
});
