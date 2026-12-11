export interface BackgroundOptions {
  tolerance: number;
  softness: number;
  despill: number;
  mode: 'all' | 'connected';
  automatic: boolean;
  color?: [number, number, number];
  edgeDespill?: boolean;
}

/** Initial 去背景 editor settings; one-click cutout applies the same values. */
export const CANVAS_BACKGROUND_DEFAULTS: BackgroundOptions = {
  automatic: true,
  tolerance: 32,
  softness: 24,
  despill: 0.5,
  mode: 'connected',
};
export function backgroundColorsDiffer(
  left: [number, number, number],
  right: [number, number, number],
  limit = 60
): boolean {
  return left.some((channel, index) => Math.abs(channel - right[index]) > limit);
}

export function stableBackgroundColor(
  colors: Array<[number, number, number] | undefined>,
  limit = 60
): [number, number, number] | undefined {
  const groups: {
    anchor: [number, number, number];
    sum: [number, number, number];
    count: number;
    last: number;
  }[] = [];
  colors.forEach((color, index) => {
    if (!color) return;
    const group = groups.find((item) => !backgroundColorsDiffer(item.anchor, color, limit));
    if (!group) {
      groups.push({ anchor: color, sum: [...color], count: 1, last: index });
      return;
    }
    group.count += 1;
    group.last = index;
    color.forEach((channel, channelIndex) => {
      group.sum[channelIndex] += channel;
    });
  });
  groups.sort((left, right) => right.count - left.count || right.last - left.last);
  const chosen = groups[0];
  if (!chosen) return;
  return chosen.sum.map((channel) => Math.round(channel / chosen.count)) as [
    number,
    number,
    number,
  ];
}

export function createBackgroundRemoval() {
  function analyze(data: Uint8ClampedArray, width: number, height: number) {
    const buckets = new Map<string, { count: number; color: number[] }>();
    const stride = Math.max(1, Math.floor(Math.sqrt((width * height) / 16000)));
    let samples = 0;
    let transparentSamples = 0;
    const transparentAlphaThreshold = 16;
    for (let row = 0; row < height; row += stride) {
      for (let column = 0; column < width; column += stride) {
        samples++;
        const offset = (row * width + column) * 4;
        const alpha = data[offset + 3];
        if (alpha <= transparentAlphaThreshold) transparentSamples++;
        if (alpha < 240) continue;
        const color = Array.from(data.slice(offset, offset + 3));
        const key = color.map((channel) => Math.round(channel / 24)).join(',');
        const bucket = buckets.get(key) || { count: 0, color: [0, 0, 0] };
        bucket.count++;
        color.forEach((channel, index) => (bucket.color[index] += channel));
        buckets.set(key, bucket);
      }
    }
    const edgeTotals = [0, 0, 0, 0];
    const edgeTransparent = [0, 0, 0, 0];
    for (let index = 0; index < Math.max(width, height); index += stride) {
      const pixels = [
        index < width ? index : -1,
        index < width ? (height - 1) * width + index : -1,
        index < height ? index * width : -1,
        index < height ? index * width + width - 1 : -1,
      ];
      pixels.forEach((pixel, side) => {
        if (pixel < 0) return;
        edgeTotals[side]++;
        if (data[pixel * 4 + 3] <= transparentAlphaThreshold) edgeTransparent[side]++;
      });
    }
    const transparentEdges = edgeTransparent.filter(
      (count, side) => edgeTotals[side] > 0 && count / edgeTotals[side] >= 0.5
    ).length;
    const isTransparentBackground =
      transparentSamples === samples ||
      (samples > 0 && transparentSamples / samples >= 0.5) ||
      (samples > 0 && transparentSamples / samples >= 0.15 && transparentEdges >= 2);
    const largest = [...buckets.values()].sort((left, right) => right.count - left.count)[0];
    if (!largest || largest.count / samples < 0.15) {
      return {
        color: undefined,
        coverage: 0,
        reason: isTransparentBackground ? ('transparent' as const) : ('complex' as const),
      };
    }
    const color = largest.color.map((channel) => Math.round(channel / largest.count)) as [
      number,
      number,
      number,
    ];
    const sides = [0, 0, 0, 0];
    for (let index = 0; index < Math.max(width, height); index += stride) {
      const pixels = [
        index < width ? index : -1,
        index < width ? (height - 1) * width + index : -1,
        index < height ? index * width : -1,
        index < height ? index * width + width - 1 : -1,
      ];
      pixels.forEach((pixel, side) => {
        if (pixel < 0) return;
        if (
          data[pixel * 4 + 3] >= 240 &&
          color.every((channel, component) => Math.abs(data[pixel * 4 + component] - channel) <= 30)
        )
          sides[side]++;
      });
    }
    if (
      sides.filter((count, side) => edgeTotals[side] > 0 && count / edgeTotals[side] >= 0.3)
        .length < 2
    ) {
      return {
        color: undefined,
        coverage: 0,
        reason: isTransparentBackground ? ('transparent' as const) : ('complex' as const),
      };
    }
    return { color, coverage: largest.count / samples, reason: undefined };
  }

  function detect(data: Uint8ClampedArray, width: number, height: number) {
    const result = analyze(data, width, height);
    return result.color ? { color: result.color, coverage: result.coverage } : undefined;
  }

  function process(
    data: Uint8ClampedArray,
    width: number,
    height: number,
    settings: BackgroundOptions
  ) {
    if (data.length !== width * height * 4 || width < 1 || height < 1)
      throw new Error('帧像素尺寸无效。');
    const analyzed = settings.automatic ? analyze(data, width, height) : undefined;
    const color = settings.automatic ? analyzed?.color : settings.color;
    if (!color) {
      const transparent = analyzed?.reason === 'transparent';
      const error = new Error(
        transparent
          ? '未可靠识别到大面积纯色背景：当前图片已是透明背景；原帧未改变。'
          : '未可靠识别到大面积纯色背景：背景过于复杂或非纯色；原帧未改变。'
      ) as Error & { code?: string };
      error.code = transparent ? 'BACKGROUND_ALREADY_TRANSPARENT' : 'BACKGROUND_NOT_DETECTED';
      throw error;
    }
    if (
      settings.automatic &&
      settings.color &&
      color.some((channel, index) => Math.abs(channel - settings.color![index]) > 60)
    )
      throw new Error('该帧背景与预览帧差异较大，已停止批量处理，原帧集未改变。');
    const tolerance = Math.max(0, Math.min(150, settings.tolerance));
    const softness = Math.max(0, Math.min(80, settings.softness));
    const despill = Math.max(0, Math.min(1, settings.despill));
    const distance = (pixel: number) =>
      Math.max(...color.map((channel, index) => Math.abs(data[pixel * 4 + index] - channel)));
    let mask: Uint8Array | undefined;
    if (settings.mode === 'connected') {
      mask = new Uint8Array(width * height);
      const queue = new Int32Array(width * height);
      let read = 0;
      let write = 0;
      const visit = (pixel: number) => {
        if (mask![pixel] || (data[pixel * 4 + 3] && distance(pixel) > tolerance + softness)) return;
        mask![pixel] = 1;
        queue[write++] = pixel;
      };
      for (let column = 0; column < width; column++) {
        visit(column);
        visit((height - 1) * width + column);
      }
      for (let row = 0; row < height; row++) {
        visit(row * width);
        visit(row * width + width - 1);
      }
      while (read < write) {
        const pixel = queue[read++];
        if (pixel % width) visit(pixel - 1);
        if (pixel % width < width - 1) visit(pixel + 1);
        if (pixel >= width) visit(pixel - width);
        if (pixel + width < width * height) visit(pixel + width);
      }
    }
    for (let pixel = 0; pixel < width * height; pixel++) {
      if ((mask && !mask[pixel]) || !data[pixel * 4 + 3]) continue;
      const difference = distance(pixel);
      const alpha =
        difference <= tolerance
          ? 0
          : softness
            ? Math.min(1, (difference - tolerance) / softness)
            : 1;
      if (alpha === 1) continue;
      for (let channel = 0; channel < 3; channel++) {
        const original = data[pixel * 4 + channel];
        const cleaned = alpha > 0.01 ? (original - color[channel] * (1 - alpha)) / alpha : 0;
        data[pixel * 4 + channel] = alpha
          ? Math.max(0, Math.min(255, original + (cleaned - original) * despill))
          : 0;
      }
      data[pixel * 4 + 3] = Math.round(data[pixel * 4 + 3] * alpha);
    }
    if (settings.edgeDespill) {
      const high = [0, 1, 2].filter((channel) => color[channel] >= 128);
      const low = [0, 1, 2].filter((channel) => color[channel] < 128);
      const keyDifference =
        high.length && low.length
          ? Math.min(...high.map((channel) => color[channel])) -
            Math.max(...low.map((channel) => color[channel]))
          : 0;
      if (keyDifference >= 128) {
        const alphaMask = Uint8Array.from(
          { length: width * height },
          (_, pixel) => data[pixel * 4 + 3]
        );
        for (let pixel = 0; pixel < width * height; pixel++) {
          if (!alphaMask[pixel]) continue;
          const offset = pixel * 4;
          const difference =
            Math.min(...high.map((channel) => data[offset + channel])) -
            Math.max(...low.map((channel) => data[offset + channel]));
          const spill = Math.max(0, Math.min(1, difference / keyDifference));
          if (!spill) continue;
          const column = pixel % width;
          const row = Math.floor(pixel / width);
          let edge = alphaMask[pixel] < 255;
          for (
            let nearRow = Math.max(0, row - 4);
            !edge && nearRow <= Math.min(height - 1, row + 4);
            nearRow++
          ) {
            for (
              let nearColumn = Math.max(0, column - 4);
              nearColumn <= Math.min(width - 1, column + 4);
              nearColumn++
            ) {
              if (!alphaMask[nearRow * width + nearColumn]) {
                edge = true;
                break;
              }
            }
          }
          if (!edge) continue;
          const alpha = 1 - spill;
          for (let channel = 0; channel < 3; channel++) {
            data[offset + channel] =
              alpha > 0.01
                ? Math.max(
                    0,
                    Math.min(255, (data[offset + channel] - color[channel] * spill) / alpha)
                  )
                : 0;
          }
          data[offset + 3] = Math.round(data[offset + 3] * alpha);
        }
      }
    }
    return color;
  }

  async function read(blob: Blob, maxSide = Infinity) {
    const bitmap = await createImageBitmap(blob);
    try {
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error('无法读取帧像素。');
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return { canvas, context, image: context.getImageData(0, 0, canvas.width, canvas.height) };
    } finally {
      bitmap.close();
    }
  }

  async function identify(blob: Blob) {
    const { image } = await read(blob);
    return detect(image.data, image.width, image.height);
  }

  // A black video pixel alone cannot distinguish a dark costume from translucent light hair.
  // Match its color on black to nearby samples of the actual first-frame RGBA portrait.
  async function portraitMatte(reference: Blob) {
    const { image } = await read(reference, 384);
    return createPortraitMatte(image);
  }

  function createPortraitMatte(image: Pick<ImageData, 'width' | 'height' | 'data'>) {
    const { width, height } = image;
    const data = image.data.slice();
    const paletteAlpha = new Float64Array(32768);
    const paletteCount = new Uint32Array(32768);
    const bin = (r: number, g: number, b: number) => ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    for (let i = 0; i < data.length; i += 4) {
      const alpha = data[i + 3] / 255;
      for (let channel = 0; channel < 3; channel++) data[i + channel] *= alpha;
      const bucket = bin(data[i], data[i + 1], data[i + 2]);
      paletteAlpha[bucket] += data[i + 3];
      paletteCount[bucket]++;
    }
    return (frame: Pick<ImageData, 'width' | 'height' | 'data'>, tolerance: number) => {
      if (Math.abs(frame.width / frame.height / (width / height) - 1) > 0.02)
        throw new Error('视频与透明首图比例不一致，无法对齐立绘。');
      const cache = new Map<number, number>();
      const pixels = frame.data;
      for (let row = 0; row < frame.height; row++) {
        const y = Math.min(height - 1, Math.round((row * height) / frame.height / 2) * 2);
        for (let col = 0; col < frame.width; col++) {
          const i = (row * frame.width + col) * 4;
          const red = pixels[i],
            green = pixels[i + 1],
            blue = pixels[i + 2];
          const peak = Math.max(red, green, blue);
          if (peak <= tolerance) {
            pixels[i + 3] = 0;
            continue;
          }
          const x = Math.min(width - 1, Math.round((col * width) / frame.width / 2) * 2);
          const key =
            (y * width + x) * 262144 + ((red >> 2) << 12) + ((green >> 2) << 6) + (blue >> 2);
          let alpha = cache.get(key);
          if (alpha === undefined) {
            let bestCost = Infinity;
            let weightedAlpha = 0,
              weights = 0;
            // Fixed-camera idle motion stays local. Average plausible matches to absorb H.264 noise.
            for (let sy = Math.max(0, y - 10); sy <= Math.min(height - 1, y + 10); sy += 2) {
              for (let sx = Math.max(0, x - 10); sx <= Math.min(width - 1, x + 10); sx += 2) {
                const ref = (sy * width + sx) * 4;
                const cost =
                  12 +
                  (red - data[ref]) ** 2 +
                  (green - data[ref + 1]) ** 2 +
                  (blue - data[ref + 2]) ** 2 +
                  4 * ((x - sx) ** 2 + (y - sy) ** 2);
                bestCost = Math.min(bestCost, cost);
                const weight = 1 / (cost * cost * cost);
                weightedAlpha += weight * data[ref + 3];
                weights += weight;
              }
            }
            alpha = weightedAlpha / weights;
            // Loose fabric can move beyond the local window. Use the portrait's palette
            // when no nearby reference sample explains that color.
            const bucket = bin(red, green, blue);
            if (paletteCount[bucket] && bestCost > 100) {
              const blend = Math.min(1, (bestCost - 100) / 400);
              alpha += blend * (paletteAlpha[bucket] / paletteCount[bucket] - alpha);
            }
            alpha = Math.round(alpha);
            cache.set(key, alpha);
          }
          alpha = Math.max(peak, alpha);
          for (let channel = 0; channel < 3; channel++) pixels[i + channel] *= 255 / alpha;
          pixels[i + 3] = alpha;
        }
      }
    };
  }

  async function apply(
    blob: Blob,
    settings: BackgroundOptions,
    signal?: AbortSignal,
    matte?: (image: ImageData, tolerance: number) => void
  ) {
    if (signal?.aborted) throw new DOMException('处理已取消。', 'AbortError');
    const { canvas, context, image } = await read(blob);
    const color =
      matte && settings.color
        ? settings.color
        : process(image.data, image.width, image.height, settings);
    if (matte) matte(image, settings.tolerance);
    context.putImageData(image, 0, 0);
    const result = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (value) => (value ? resolve(value) : reject(new Error('无法生成透明帧。'))),
        'image/png'
      )
    );
    if (signal?.aborted) throw new DOMException('处理已取消。', 'AbortError');
    return { blob: result, color };
  }
  return { detect, process, identify, apply, portraitMatte, createPortraitMatte };
}
