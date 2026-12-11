/** Carve a native-size four-view PNG with shared ground and height axes into horizontal RGBA layers. */
export interface CarSpec {
  w: number;
  length: number;
  height: number;
  scale?: number;
}
export function createCarFactory() {
  function surface(width: number, h: number) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = h;
    return canvas;
  }
  function cut(sheet: HTMLCanvasElement, spec: CarSpec) {
    const { w, length, height } = spec;
    const boxes = [
      [0, 0, w, length],
      [w + 4, 0, length, height],
      [w + length + 8, 0, w, height],
      [2 * w + length + 12, 0, w, height],
    ];
    const sheetW = 3 * w + length + 12,
      sheetH = Math.max(length, height);
    if (sheet.width !== sheetW || sheet.height !== sheetH)
      throw Error('四视图需要 ' + sheetW + ' × ' + sheetH + ' px，请沿用下载原图的布局。');
    const views = boxes.map(([x, y, width, h]) =>
      sheet.getContext('2d')!.getImageData(x, y, width, h)
    );
    if (
      views.some(
        (v) =>
          !v.data.some((a, i) => i % 4 === 3 && a > 0) ||
          !v.data.some((a, i) => i % 4 === 3 && a === 0)
      )
    )
      throw Error('每个视图都需要可见主体与透明背景。');
    const atlas = surface(w * height, length),
      g = atlas.getContext('2d')!,
      layers: HTMLCanvasElement[] = [];
    const occupied = new Uint8Array(w * length * height);
    const offset = (z: number, y: number, x: number) => (z * length + y) * w + x;
    for (let z = 0; z < height; z++)
      for (let y = 0; y < length; y++)
        for (let x = 0; x < w; x++) {
          const row = height - 1 - z,
            top = (y * w + x) * 4,
            side = (row * length + length - 1 - y) * 4;
          occupied[offset(z, y, x)] = Number(
            Boolean(
              views[0].data[top + 3] &&
                views[1].data[side + 3] &&
                (views[2].data[(row * w + x) * 4 + 3] ||
                  views[3].data[(row * w + w - 1 - x) * 4 + 3])
            )
          );
        }
    if (!occupied.some(Boolean)) throw Error('四个轮廓没有交集，请检查顺序与地面线。');
    // Fill downwards so a broad, covered surface inherits the paint directly above it.
    let upper: ImageData | undefined;
    for (let z = height - 1; z >= 0; z--) {
      const cell = surface(w, length),
        paint = cell.getContext('2d')!,
        pixels = paint.createImageData(w, length);
      for (let y = 0; y < length; y++)
        for (let x = 0; x < w; x++) {
          if (!occupied[offset(z, y, x)]) continue;
          const row = height - 1 - z,
            dest = 4 * (y * w + x);
          let data = views[0].data,
            src = dest;
          const filled = (px: number, py: number) =>
            px >= 0 && px < w && py >= 0 && py < length && occupied[offset(z, py, px)];
          const sideEdge = !filled(x - 1, y) || !filled(x + 1, y);
          const frontEdge = !filled(x, y + 1),
            backEdge = !filled(x, y - 1);
          if (upper?.data[dest + 3]) {
            data = upper.data;
            if (sideEdge) {
              data = views[1].data;
              src = 4 * (row * length + length - 1 - y);
            } else if (frontEdge || backEdge) {
              const which = frontEdge ? 2 : 3,
                index = frontEdge ? x : w - 1 - x;
              const edgeSrc = 4 * (row * w + index);
              if (views[which].data[edgeSrc + 3]) {
                data = views[which].data;
                src = edgeSrc;
              }
            }
          }
          pixels.data.set(data.subarray(src, src + 4), dest);
        }
      paint.putImageData(pixels, 0, 0);
      g.drawImage(cell, z * w, 0);
      layers[z] = cell;
      upper = pixels;
    }
    return { sheet, atlas, layers, boxes, spec };
  }
  return { cut, surface };
}
export type CarAsset = ReturnType<ReturnType<typeof createCarFactory>['cut']>;
