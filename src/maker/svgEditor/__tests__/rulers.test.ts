import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  rulerDrop,
  rulerStep,
  rulerTicks,
  snapGuidePosition,
  snapGuideWithTicks,
} from '../client/rulers.js';
import { closestAlignment, snapResize } from '../client/resizeSnap.js';
import { SvgCanvasFiles } from '../files.js';

jest.mock('../client/camera.js', () => ({}));
jest.mock('../client/canvasPersistence.js', () => ({}));
jest.mock('../client/canvasSelection.js', () => ({}));
jest.mock('../client/editorDom.js', () => ({}));
jest.mock('../client/editorState.js', () => ({}));
jest.mock('../client/workbenchShell.js', () => ({
  getStudioViewportInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

test('ruler marks retain world coordinates as the viewport pans or zooms', () => {
  expect(rulerTicks(10, 1, 220).filter((tick) => tick.label)).toEqual([
    { offset: 10, label: '0' },
    { offset: 110, label: '100' },
    { offset: 210, label: '200' },
  ]);
  expect(rulerTicks(-20, 2, 220).filter((tick) => tick.label)).toEqual([
    { offset: 80, label: '50' },
    { offset: 180, label: '100' },
  ]);
  expect(rulerTicks(110, 1, 220).filter((tick) => tick.label)).toContainEqual({
    offset: 10,
    label: '-100',
  });
});

test('only dropping on the originating ruler removes an existing guide', () => {
  expect(rulerDrop('x', 12, 150, 900, 600)).toBe('ruler');
  expect(rulerDrop('y', 150, 12, 900, 600)).toBe('ruler');
  expect(rulerDrop('x', 150, 12, 900, 600)).toBe('outside');
  expect(rulerDrop('y', 12, 150, 900, 600)).toBe('outside');
  expect(rulerDrop('y', 150, -40, 900, 600)).toBe('outside');
  expect(rulerDrop('x', 150, 130, 900, 600)).toBe('canvas');
});

test('guides snap to the closest object edge or center on their own axis', () => {
  const boxes = [{ x: 10, y: 100, width: 61, height: 80 }];
  expect(snapGuidePosition('x', 43.4, boxes, 3)).toBe(40.5);
  expect(snapGuidePosition('y', 178, boxes, 3)).toBe(180);
  expect(snapGuidePosition('x', 178.2, boxes, 3)).toBe(178);
});

test('rulerStep aligns major/minor steps and snapGuideWithTicks snaps to ruler ticks on Shift', () => {
  expect(rulerStep(1)).toEqual({ major: 100, minor: 20 });
  expect(rulerStep(2)).toEqual({ major: 50, minor: 10 });
  expect(rulerStep(0.5)).toEqual({ major: 200, minor: 40 });

  // Open space with snapTicks=true snaps directly to minor ruler tick (multiples of 20 at scale=1)
  expect(snapGuideWithTicks('x', 137.2, [], 6, 1, { snapTicks: true })).toEqual({
    position: 140,
    source: 'tick',
  });
  // Alt / free mode ignores snapping
  expect(snapGuideWithTicks('x', 137.2, [], 6, 1, { snapTicks: true, free: true })).toEqual({
    position: 137,
    source: 'free',
  });
  // Object anchor wins when closer than tick
  const boxes = [{ x: 136, y: 0, width: 100, height: 100 }];
  expect(snapGuideWithTicks('x', 137.2, boxes, 6, 1, { snapTicks: true })).toEqual({
    position: 136,
    source: 'object',
  });
});

test('a ruler guide can align an object even if there are no neighboring objects', () => {
  expect(closestAlignment([35, 85, 135], [138], 6)).toEqual({ position: 138, delta: 3 });
  expect(
    snapResize(
      {
        start: { x: 35, y: 35, width: 100, height: 50 },
        rawWidth: 105,
        rawHeight: 52.5,
        corner: 'se',
        keepAspect: true,
        minWidth: 36,
        minHeight: 24,
        maxWidth: 4096,
        maxHeight: 4096,
        threshold: 6,
      },
      [],
      [{ id: 'guide-1', axis: 'x', position: 142 }]
    )
  ).toMatchObject({ x: 35, y: 35, width: 107, height: 53.5, guides: { x: { position: 142 } } });
});

test('guides persist in a canvas and its bundle and can be removed', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-rulers-'));
  try {
    const store = new SvgCanvasFiles({ mode: 'standalone', baseDir: dir });
    const canvas = await store.create('标尺');
    expect(canvas.guides).toBeUndefined();
    const guides = [
      { id: 'guide-x', axis: 'x', position: 42.5 },
      { id: 'guide-y', axis: 'y', position: -20 },
    ];
    const saved = await store.save(canvas.id, { revision: canvas.revision, nodes: [], guides });
    expect((await store.get(canvas.id)).guides).toEqual(guides);
    const imported = await store.importCanvasBundle(await store.exportCanvasBundle(canvas.id));
    expect(imported.guides).toEqual(guides);
    await store.save(canvas.id, { revision: saved.revision, nodes: [], guides: [] });
    expect((await store.get(canvas.id)).guides).toBeUndefined();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
