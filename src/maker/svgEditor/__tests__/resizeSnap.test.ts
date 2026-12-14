import { snapResize } from '../client/resizeSnap.js';

const options = {
  start: { x: 40, y: 30, width: 160, height: 80 },
  rawWidth: 196,
  rawHeight: 98,
  corner: 'se',
  keepAspect: true,
  minWidth: 36,
  minHeight: 24,
  maxWidth: 4096,
  maxHeight: 4096,
  threshold: 6,
};

test('snaps a proportional resize to a neighboring edge and preserves the opposite corner', () => {
  const target = { x: 240, y: 151, width: 300, height: 150 };
  expect(snapResize(options, [target])).toMatchObject({
    x: 40,
    y: 30,
    width: 200,
    height: 100,
    guides: { x: { position: 240, target } },
  });
});

test('snaps each dragged edge independently on a free north-west resize', () => {
  const target = { x: -80, y: -90, width: 120, height: 100 };
  expect(
    snapResize({ ...options, corner: 'nw', rawWidth: 225, rawHeight: 97, keepAspect: false }, [
      target,
    ])
  ).toMatchObject({
    x: -20,
    y: 10,
    width: 220,
    height: 100,
    guides: { x: { position: -20 }, y: { position: 10 } },
  });
});

test('keeps the center fixed during a centered resize against a horizontal edge', () => {
  const target = { x: 600, y: 121, width: 80, height: 100 };
  expect(
    snapResize({ ...options, centered: true, rawWidth: 200, rawHeight: 100 }, [target])
  ).toMatchObject({
    x: 18,
    y: 19,
    width: 204,
    height: 102,
    guides: { y: { position: 121, target } },
  });
});

test('leaves the raw size when alignment would exceed the configured maximum or tolerance', () => {
  const target = { x: 240, y: 151, width: 300, height: 150 };
  for (const limits of [{ maxWidth: 198 }, { threshold: 3 }]) {
    expect(snapResize({ ...options, ...limits }, [target])).toMatchObject({
      width: 196,
      height: 98,
    });
    expect(snapResize({ ...options, ...limits }, [target]).guides).toEqual({});
  }
});
