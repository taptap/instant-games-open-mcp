/**
 * Lazy-invoked Client Image Processing Engine:
 *  - Edge-connected flood-fill or global chroma-key background cutout (zero-cost offline matting)
 *  - Non-destructive adjustment baking (opacity/brightness/contrast/saturate/hue/flip/rotate -> PNG/JPEG/WebP)
 *  - Pixel-exact cropping & outpaint padded-canvas generation
 *  - Pixel-exact brush/eraser mask & region-annotated PNG artifact export
 *  - SVG-to-PNG rasterizer for seamless SVG -> Image Card conversion
 *
 * Pure algorithms (no heavy initialization until user triggers an action).
 */

import type { SvgImageCropRect, SvgImageOutpaintPads } from '../imageContract.js';

export interface ImageAdjustmentParams {
  brightness?: number;
  contrast?: number;
  saturate?: number;
  hueRotate?: number;
  flipX?: boolean;
  flipY?: boolean;
  rotateDeg?: 0 | 90 | 180 | 270;
  backdrop?: 'none' | 'checker' | 'dark' | 'light';
}

export interface CutoutOptions {
  /** Euclidean RGB distance tolerance (0..200, default 34). */
  tolerance?: number;
  /** Soft alpha ramp width beyond tolerance (default 14). */
  feather?: number;
  /** Optional explicit background RGB [r, g, b]; if omitted, sampled from the 4 corners. */
  targetRgb?: readonly [number, number, number];
  /** Remove interior holes matching background color too (default false = edge-connected flood fill). */
  globalColorKey?: boolean;
}

export interface PixelBufferLike {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

const MAX_BROWSER_CANVAS_EDGE = 8192;

export function sampleCornerBackgroundRgb(buf: PixelBufferLike): [number, number, number] {
  const { width, height, data } = buf;
  if (width <= 0 || height <= 0) return [255, 255, 255];
  const coords: Array<[number, number]> = [
    [0, 0],
    [width - 1, 0],
    [0, height - 1],
    [width - 1, height - 1],
  ];
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let count = 0;
  for (const [x, y] of coords) {
    const idx = (y * width + x) * 4;
    if (data[idx + 3] < 16) continue;
    rSum += data[idx];
    gSum += data[idx + 1];
    bSum += data[idx + 2];
    count += 1;
  }
  if (count === 0) return [255, 255, 255];
  return [Math.round(rSum / count), Math.round(gSum / count), Math.round(bSum / count)];
}

/**
 * Removes background pixels in-place from an RGBA pixel buffer.
 * Defaults to edge-connected flood-fill from all 4 borders so interior highlights matching
 * the background color remain protected (unlike naive global chroma keying).
 */
export function removeBackgroundInPlace(
  buf: PixelBufferLike,
  options: CutoutOptions = {}
): { removedPixels: number; backgroundRgb: [number, number, number] } {
  const { width, height, data } = buf;
  const total = width * height;
  if (total <= 0) return { removedPixels: 0, backgroundRgb: [255, 255, 255] };

  const tolerance = Math.max(2, Math.min(200, options.tolerance ?? 34));
  const feather = Math.max(0, Math.min(60, options.feather ?? 14));
  const [bgR, bgG, bgB] = options.targetRgb
    ? ([options.targetRgb[0], options.targetRgb[1], options.targetRgb[2]] as [
        number,
        number,
        number,
      ])
    : sampleCornerBackgroundRgb(buf);

  const maxDist = tolerance + feather;
  const colorDist = (pixelIdx: number) => {
    const off = pixelIdx * 4;
    const dr = data[off] - bgR;
    const dg = data[off + 1] - bgG;
    const db = data[off + 2] - bgB;
    return Math.sqrt(dr * dr + dg * dg + db * db);
  };

  let removedPixels = 0;

  if (options.globalColorKey) {
    for (let p = 0; p < total; p += 1) {
      const off = p * 4;
      if (data[off + 3] === 0) continue;
      const dist = colorDist(p);
      if (dist <= tolerance) {
        data[off + 3] = 0;
        removedPixels += 1;
      } else if (feather > 0 && dist < maxDist) {
        const ratio = (dist - tolerance) / feather;
        data[off + 3] = Math.round(data[off + 3] * ratio);
      }
    }
    return { removedPixels, backgroundRgb: [bgR, bgG, bgB] };
  }

  // Edge-connected BFS flood fill starting from all 4 image edges
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const enqueueIfCandidate = (x: number, y: number) => {
    const p = y * width + x;
    if (visited[p]) return;
    const off = p * 4;
    if (data[off + 3] === 0 || colorDist(p) <= maxDist) {
      visited[p] = 1;
      queue[tail++] = p;
    }
  };

  for (let x = 0; x < width; x += 1) {
    enqueueIfCandidate(x, 0);
    if (height > 1) enqueueIfCandidate(x, height - 1);
  }
  for (let y = 1; y < height - 1; y += 1) {
    enqueueIfCandidate(0, y);
    if (width > 1) enqueueIfCandidate(width - 1, y);
  }

  while (head < tail) {
    const p = queue[head++];
    const off = p * 4;
    const dist = colorDist(p);
    if (dist <= tolerance) {
      if (data[off + 3] > 0) {
        data[off + 3] = 0;
        removedPixels += 1;
      }
      const x = p % width;
      const y = (p - x) / width;
      if (x > 0) enqueueIfCandidate(x - 1, y);
      if (x + 1 < width) enqueueIfCandidate(x + 1, y);
      if (y > 0) enqueueIfCandidate(x, y - 1);
      if (y + 1 < height) enqueueIfCandidate(x, y + 1);
    } else if (feather > 0 && dist < maxDist && data[off + 3] > 0) {
      const ratio = (dist - tolerance) / feather;
      data[off + 3] = Math.round(data[off + 3] * ratio);
    }
  }

  return { removedPixels, backgroundRgb: [bgR, bgG, bgB] };
}

export function buildCssFilterString(adj?: ImageAdjustmentParams): string {
  if (!adj) return '';
  const parts: string[] = [];
  if (adj.brightness !== undefined && adj.brightness !== 100) {
    parts.push(`brightness(${adj.brightness}%)`);
  }
  if (adj.contrast !== undefined && adj.contrast !== 100) {
    parts.push(`contrast(${adj.contrast}%)`);
  }
  if (adj.saturate !== undefined && adj.saturate !== 100) {
    parts.push(`saturate(${adj.saturate}%)`);
  }
  if (adj.hueRotate !== undefined && adj.hueRotate !== 0) {
    parts.push(`hue-rotate(${adj.hueRotate}deg)`);
  }
  return parts.join(' ');
}

export function buildImageTransformString(adj?: ImageAdjustmentParams): string {
  if (!adj) return '';
  const transforms: string[] = [];
  if (adj.rotateDeg) transforms.push(`rotate(${adj.rotateDeg}deg)`);
  if (adj.flipX || adj.flipY) {
    transforms.push(`scale(${adj.flipX ? -1 : 1}, ${adj.flipY ? -1 : 1})`);
  }
  return transforms.join(' ');
}

export function applyImageVisualAdjustments(
  imgEl: HTMLImageElement,
  adj?: ImageAdjustmentParams
): void {
  imgEl.style.filter = buildCssFilterString(adj);
  imgEl.style.transform = buildImageTransformString(adj);
}

export function loadImageElementFromUrl(
  url: string,
  options?: { timeoutMs?: number; signal?: AbortSignal }
): Promise<HTMLImageElement> {
  const timeoutMs = options?.timeoutMs ?? 20_000;
  return new Promise((resolve, reject) => {
    if (options?.signal?.aborted) {
      reject(new Error('图片读取已取消。'));
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    let settled = false;
    const finish = (cb: () => void) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      options?.signal?.removeEventListener('abort', onAbort);
      cb();
    };
    const onAbort = () => {
      img.src = '';
      finish(() => reject(new Error('图片读取已取消。')));
    };
    options?.signal?.addEventListener('abort', onAbort, { once: true });
    const timer = window.setTimeout(() => {
      img.src = '';
      finish(() => reject(new Error('读取源图片超时，请稍后重试。')));
    }, timeoutMs);
    img.onload = () => finish(() => resolve(img));
    img.onerror = () =>
      finish(() => reject(new Error('无法读取源图片像素，请检查图片是否已加载完成。')));
    img.src = url;
  });
}

function canvasToBlobAsync(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality?: number
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error('浏览器导出图片数据失败。'));
        },
        mimeType,
        quality
      );
      return;
    }
    try {
      const dataUrl = canvas.toDataURL(mimeType, quality);
      const b64 = dataUrl.split(',')[1] || '';
      const bin = atob(b64);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) arr[i] = bin.charCodeAt(i);
      resolve(new Blob([arr], { type: mimeType }));
    } catch {
      reject(new Error('浏览器导出图片数据失败。'));
    }
  });
}

export async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('图片编码失败。'));
    reader.readAsDataURL(blob);
  });
}

export interface BakeImageOptions {
  sourceUrl: string;
  adjustments?: ImageAdjustmentParams;
  opacity?: number;
  cutout?: CutoutOptions;
  /** Explicit pixel cap or 'original' (default 'original', capped only at browser safety limit 8192). */
  maxDimension?: number | 'original';
  format?: 'png' | 'jpeg' | 'webp';
  quality?: number;
  /** Optional source-pixel crop applied before adjustments. */
  crop?: SvgImageCropRect;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export async function bakeImageCardToBlob(options: BakeImageOptions): Promise<{
  blob: Blob;
  mimeType: string;
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
  downscaled: boolean;
  removedPixels?: number;
}> {
  const img = await loadImageElementFromUrl(options.sourceUrl, {
    timeoutMs: options.timeoutMs,
    signal: options.signal,
  });
  const natW = Math.max(1, img.naturalWidth || img.width);
  const natH = Math.max(1, img.naturalHeight || img.height);

  const cropX = options.crop ? Math.max(0, Math.min(natW - 1, Math.round(options.crop.x))) : 0;
  const cropY = options.crop ? Math.max(0, Math.min(natH - 1, Math.round(options.crop.y))) : 0;
  const cropW = options.crop
    ? Math.max(1, Math.min(natW - cropX, Math.round(options.crop.width)))
    : natW;
  const cropH = options.crop
    ? Math.max(1, Math.min(natH - cropY, Math.round(options.crop.height)))
    : natH;

  const requestedMax =
    options.maxDimension === undefined || options.maxDimension === 'original'
      ? MAX_BROWSER_CANVAS_EDGE
      : Math.max(64, Math.min(MAX_BROWSER_CANVAS_EDGE, Math.round(options.maxDimension)));
  const scale = Math.min(1, requestedMax / Math.max(cropW, cropH));
  const downscaled = scale < 1;
  const srcW = Math.max(1, Math.round(cropW * scale));
  const srcH = Math.max(1, Math.round(cropH * scale));

  const rot = options.adjustments?.rotateDeg ?? 0;
  const swapped = rot === 90 || rot === 270;
  const outW = swapped ? srcH : srcW;
  const outH = swapped ? srcW : srcH;

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d', { willReadFrequently: Boolean(options.cutout) });
  if (!ctx) throw new Error('浏览器不支持 2D Canvas 图像处理。');

  const format = options.format ?? 'png';
  const mimeType =
    format === 'jpeg' ? 'image/jpeg' : format === 'webp' ? 'image/webp' : 'image/png';

  if (format === 'jpeg') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outW, outH);
  }

  const filterStr = buildCssFilterString(options.adjustments);
  if (filterStr) ctx.filter = filterStr;
  const alpha =
    typeof options.opacity === 'number' && Number.isFinite(options.opacity)
      ? Math.max(0.05, Math.min(1, options.opacity))
      : 1;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(outW / 2, outH / 2);
  if (rot) ctx.rotate((rot * Math.PI) / 180);
  if (options.adjustments?.flipX || options.adjustments?.flipY) {
    ctx.scale(options.adjustments.flipX ? -1 : 1, options.adjustments.flipY ? -1 : 1);
  }
  ctx.drawImage(img, cropX, cropY, cropW, cropH, -srcW / 2, -srcH / 2, srcW, srcH);
  ctx.restore();
  ctx.filter = 'none';

  let removedPixels: number | undefined;
  if (options.cutout) {
    const imgData = ctx.getImageData(0, 0, outW, outH);
    const result = removeBackgroundInPlace(imgData, options.cutout);
    removedPixels = result.removedPixels;
    ctx.putImageData(imgData, 0, 0);
  }

  const blob = await canvasToBlobAsync(
    canvas,
    mimeType,
    format === 'png' ? undefined : (options.quality ?? 0.92)
  );
  canvas.width = 0;
  canvas.height = 0;
  return {
    blob,
    mimeType,
    width: outW,
    height: outH,
    originalWidth: swapped ? cropH : cropW,
    originalHeight: swapped ? cropW : cropH,
    downscaled,
    removedPixels,
  };
}

export async function bakeImageCardToPngBase64(options: BakeImageOptions): Promise<{
  dataBase64: string;
  mimeType: string;
  width: number;
  height: number;
  downscaled: boolean;
  removedPixels?: number;
}> {
  const result = await bakeImageCardToBlob(options);
  const dataBase64 = await blobToBase64(result.blob);
  return {
    dataBase64,
    mimeType: result.mimeType,
    width: result.width,
    height: result.height,
    downscaled: result.downscaled,
    removedPixels: result.removedPixels,
  };
}

/**
 * Builds an outpaint padded PNG with the original image positioned at (pads.left, pads.top)
 * and transparent outer regions ready for outpaint submission.
 */
export async function buildOutpaintCanvasPngBase64(options: {
  sourceUrl: string;
  pads: SvgImageOutpaintPads;
  maxDimension?: number;
  signal?: AbortSignal;
}): Promise<{
  dataBase64: string;
  width: number;
  height: number;
  pads: SvgImageOutpaintPads;
}> {
  const img = await loadImageElementFromUrl(options.sourceUrl, { signal: options.signal });
  const natW = Math.max(1, img.naturalWidth || img.width);
  const natH = Math.max(1, img.naturalHeight || img.height);
  const top = Math.max(0, Math.round(options.pads.top));
  const right = Math.max(0, Math.round(options.pads.right));
  const bottom = Math.max(0, Math.round(options.pads.bottom));
  const left = Math.max(0, Math.round(options.pads.left));
  const rawW = natW + left + right;
  const rawH = natH + top + bottom;
  const cap = Math.min(MAX_BROWSER_CANVAS_EDGE, options.maxDimension ?? 2048);
  const scale = Math.min(1, cap / Math.max(rawW, rawH));
  const outW = Math.max(1, Math.round(rawW * scale));
  const outH = Math.max(1, Math.round(rawH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('浏览器不支持 2D Canvas 扩图合成。');
  ctx.clearRect(0, 0, outW, outH);
  ctx.drawImage(
    img,
    Math.round(left * scale),
    Math.round(top * scale),
    Math.max(1, Math.round(natW * scale)),
    Math.max(1, Math.round(natH * scale))
  );
  const blob = await canvasToBlobAsync(canvas, 'image/png');
  const dataBase64 = await blobToBase64(blob);
  canvas.width = 0;
  canvas.height = 0;
  return {
    dataBase64,
    width: outW,
    height: outH,
    pads: {
      top,
      right,
      bottom,
      left,
      ...(options.pads.targetAspectRatio
        ? { targetAspectRatio: options.pads.targetAspectRatio }
        : {}),
    },
  };
}

export async function rasterizeSvgUrlToPngBase64(
  svgUrl: string,
  width: number,
  height: number
): Promise<{ dataBase64: string; width: number; height: number }> {
  const outW = Math.max(64, Math.min(4096, Math.round(width)));
  const outH = Math.max(64, Math.min(4096, Math.round(height)));
  const img = await loadImageElementFromUrl(svgUrl);
  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('浏览器不支持 2D Canvas 栅格化。');
  ctx.drawImage(img, 0, 0, outW, outH);
  const blob = await canvasToBlobAsync(canvas, 'image/png');
  const dataBase64 = await blobToBase64(blob);
  canvas.width = 0;
  canvas.height = 0;
  return { dataBase64, width: outW, height: outH };
}

export interface MaskStrokePoint {
  x: number;
  y: number;
}

export interface MaskStroke {
  points: MaskStrokePoint[];
  radius: number;
  mode?: 'paint' | 'erase';
}

export interface NormalizedMaskBbox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function computeNormalizedMaskBbox(
  strokes: readonly MaskStroke[],
  width: number,
  height: number
): NormalizedMaskBbox | null {
  const paintStrokes = strokes.filter((s) => s.mode !== 'erase' && s.points.length > 0);
  if (paintStrokes.length === 0 || width <= 0 || height <= 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const s of paintStrokes) {
    const r = Math.max(1, s.radius);
    for (const p of s.points) {
      if (p.x - r < minX) minX = p.x - r;
      if (p.y - r < minY) minY = p.y - r;
      if (p.x + r > maxX) maxX = p.x + r;
      if (p.y + r > maxY) maxY = p.y + r;
    }
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  const nx1 = clamp(minX / width);
  const ny1 = clamp(minY / height);
  const nx2 = clamp(maxX / width);
  const ny2 = clamp(maxY / height);
  const nw = Math.max(0.01, nx2 - nx1);
  const nh = Math.max(0.01, ny2 - ny1);
  return {
    x: Math.round(nx1 * 1000) / 1000,
    y: Math.round(ny1 * 1000) / 1000,
    width: Math.round(nw * 1000) / 1000,
    height: Math.round(nh * 1000) / 1000,
  };
}

/**
 * Renders brush + eraser strokes into pixel-exact source-image-space mask PNG
 * (white opaque region on transparent background, preserving holes and multiple regions)
 * AND a region-annotated preview PNG over the source image.
 */
export async function renderMaskArtifactsFromStrokes(options: {
  sourceUrl: string;
  strokes: readonly MaskStroke[];
  drawWidth: number;
  drawHeight: number;
  adjustments?: ImageAdjustmentParams;
}): Promise<{
  maskDataBase64: string;
  annotatedDataBase64: string;
  sourceWidth: number;
  sourceHeight: number;
  pixelBbox: SvgImageCropRect;
  normalizedBbox: NormalizedMaskBbox;
}> {
  const img = await loadImageElementFromUrl(options.sourceUrl);
  const natW = Math.max(1, img.naturalWidth || img.width);
  const natH = Math.max(1, img.naturalHeight || img.height);
  const cap = 2048;
  const exportScale = Math.min(1, cap / Math.max(natW, natH));
  const outW = Math.max(1, Math.round(natW * exportScale));
  const outH = Math.max(1, Math.round(natH * exportScale));

  const rot = options.adjustments?.rotateDeg ?? 0;
  const effW = rot === 90 || rot === 270 ? natH : natW;
  const effH = rot === 90 || rot === 270 ? natW : natH;
  const containScale = Math.min(options.drawWidth / effW, options.drawHeight / effH);
  const renW = effW * containScale;
  const renH = effH * containScale;
  const offX = (options.drawWidth - renW) / 2;
  const offY = (options.drawHeight - renH) / 2;

  const mapPointToSourcePx = (pt: MaskStrokePoint): [number, number] => {
    const u = Math.max(0, Math.min(1, (pt.x - offX) / Math.max(1, renW)));
    const v = Math.max(0, Math.min(1, (pt.y - offY) / Math.max(1, renH)));
    let sx = options.adjustments?.flipX ? 1 - u : u;
    let sy = options.adjustments?.flipY ? 1 - v : v;
    if (rot === 90) [sx, sy] = [sy, 1 - sx];
    else if (rot === 180) [sx, sy] = [1 - sx, 1 - sy];
    else if (rot === 270) [sx, sy] = [1 - sy, sx];
    return [sx * outW, sy * outH];
  };

  const radiusScale = outW / Math.max(1, rot === 90 || rot === 270 ? renH : renW);

  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = outW;
  maskCanvas.height = outH;
  const mctx = maskCanvas.getContext('2d', { willReadFrequently: true });
  if (!mctx) throw new Error('浏览器不支持 2D Canvas 蒙版渲染。');
  mctx.lineCap = 'round';
  mctx.lineJoin = 'round';

  for (const s of options.strokes) {
    if (s.points.length === 0) continue;
    const r = Math.max(1, s.radius * radiusScale);
    mctx.globalCompositeOperation = s.mode === 'erase' ? 'destination-out' : 'source-over';
    mctx.fillStyle = '#ffffff';
    mctx.strokeStyle = '#ffffff';
    mctx.lineWidth = r * 2;
    const pts = s.points.map(mapPointToSourcePx);
    if (pts.length === 1) {
      mctx.beginPath();
      mctx.arc(pts[0][0], pts[0][1], r, 0, Math.PI * 2);
      mctx.fill();
    } else {
      mctx.beginPath();
      mctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i += 1) mctx.lineTo(pts[i][0], pts[i][1]);
      mctx.stroke();
    }
  }
  mctx.globalCompositeOperation = 'source-over';

  // Compute exact non-transparent pixel bbox after erasers
  const maskPixels = mctx.getImageData(0, 0, outW, outH).data;
  let minX = outW;
  let minY = outH;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < outH; y += 1) {
    for (let x = 0; x < outW; x += 1) {
      if (maskPixels[(y * outW + x) * 4 + 3] > 16) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) {
    maskCanvas.width = 0;
    maskCanvas.height = 0;
    throw new Error('圈选区域为空，请先在图片上涂抹需要修改的区域。');
  }

  const invScale = 1 / exportScale;
  const pixelBbox: SvgImageCropRect = {
    x: Math.max(0, Math.round(minX * invScale)),
    y: Math.max(0, Math.round(minY * invScale)),
    width: Math.max(1, Math.min(natW, Math.round((maxX - minX + 1) * invScale))),
    height: Math.max(1, Math.min(natH, Math.round((maxY - minY + 1) * invScale))),
  };
  const normalizedBbox: NormalizedMaskBbox = {
    x: Math.round((pixelBbox.x / natW) * 1000) / 1000,
    y: Math.round((pixelBbox.y / natH) * 1000) / 1000,
    width: Math.round(Math.max(0.01, pixelBbox.width / natW) * 1000) / 1000,
    height: Math.round(Math.max(0.01, pixelBbox.height / natH) * 1000) / 1000,
  };

  // Build annotated image: original image + teal translucent mask tint + crisp outline
  const annCanvas = document.createElement('canvas');
  annCanvas.width = outW;
  annCanvas.height = outH;
  const actx = annCanvas.getContext('2d');
  if (!actx) throw new Error('浏览器不支持 2D Canvas 标注合成。');
  actx.drawImage(img, 0, 0, outW, outH);

  // Tint overlay using temporary canvas
  const tintCanvas = document.createElement('canvas');
  tintCanvas.width = outW;
  tintCanvas.height = outH;
  const tctx = tintCanvas.getContext('2d');
  if (tctx) {
    tctx.drawImage(maskCanvas, 0, 0);
    tctx.globalCompositeOperation = 'source-in';
    tctx.fillStyle = 'rgba(21, 197, 206, 0.36)';
    tctx.fillRect(0, 0, outW, outH);
    actx.drawImage(tintCanvas, 0, 0);
    tintCanvas.width = 0;
    tintCanvas.height = 0;
  }
  actx.strokeStyle = '#15c5ce';
  actx.lineWidth = Math.max(2, Math.round(Math.min(outW, outH) * 0.004));
  actx.setLineDash([8, 6]);
  actx.strokeRect(minX, minY, maxX - minX + 1, maxY - minY + 1);
  actx.setLineDash([]);

  const [maskBlob, annBlob] = await Promise.all([
    canvasToBlobAsync(maskCanvas, 'image/png'),
    canvasToBlobAsync(annCanvas, 'image/png'),
  ]);
  const [maskDataBase64, annotatedDataBase64] = await Promise.all([
    blobToBase64(maskBlob),
    blobToBase64(annBlob),
  ]);
  maskCanvas.width = 0;
  maskCanvas.height = 0;
  annCanvas.width = 0;
  annCanvas.height = 0;

  return {
    maskDataBase64,
    annotatedDataBase64,
    sourceWidth: natW,
    sourceHeight: natH,
    pixelBbox,
    normalizedBbox,
  };
}
