export type BackgroundMode =
  | 'smart-matte'
  | 'connected'
  | 'all'
  | 'black-unpremultiply'
  | 'white-unpremultiply'
  | 'pixel-crisp';

export interface BackgroundOptions {
  tolerance: number;
  softness: number;
  despill: number;
  mode: BackgroundMode;
  automatic: boolean;
  color?: [number, number, number];
  edgeDespill?: boolean;
  /** In smart-matte / pixel-crisp mode, also clear enclosed background holes (armpits, legs, loops). Default true. */
  removeHoles?: boolean;
  /** Optional edge choke / shrink in pixels [0..3] to trim 1px contaminated outer halo (default 0.5 on vivid chroma screens). */
  choke?: number;
  /** Optional alpha curve black point [0..0.95], default 0. */
  alphaBlack?: number;
  /** Optional alpha curve white point [0.05..1], default 1. */
  alphaWhite?: number;
  /** Optional alpha curve gamma [0.25..4], default 1. */
  alphaGamma?: number;
  /** Optional color recovery brightness [-0.5..0.5], default 0. */
  colorBrightness?: number;
  /** Optional color recovery saturation [-1..1], default 0. */
  colorSaturation?: number;
}

export interface CutoutQualityDiagnosis {
  status: 'good' | 'warn';
  transparentRatio: number;
  semiTransparentRatio: number;
  reason?: 'barely-removed' | 'over-removed' | 'heavy-spill';
  message?: string;
  suggestGpt?: boolean;
}

/** Initial 去背景 editor settings; one-click cutout applies the same values. */
export const CANVAS_BACKGROUND_DEFAULTS: BackgroundOptions = {
  automatic: true,
  tolerance: 28,
  softness: 20,
  despill: 0.75,
  mode: 'smart-matte',
  removeHoles: true,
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
  function rgbToYCbCr(r: number, g: number, b: number): [number, number, number] {
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
    const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
    return [y, cb, cr];
  }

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

  /** Fast O(N) box filter for Fast Guided Filter edge-preserving alpha refinement. */
  function boxFilter(
    src: Float32Array,
    width: number,
    height: number,
    radius: number
  ): Float32Array {
    const total = width * height;
    const tmp = new Float32Array(total);
    const dst = new Float32Array(total);
    // Horizontal pass
    for (let y = 0; y < height; y++) {
      const row = y * width;
      let sum = 0;
      let count = 0;
      for (let x = 0; x <= Math.min(width - 1, radius); x++) {
        sum += src[row + x];
        count++;
      }
      for (let x = 0; x < width; x++) {
        tmp[row + x] = sum / count;
        const addX = x + radius + 1;
        if (addX < width) {
          sum += src[row + addX];
          count++;
        }
        const remX = x - radius;
        if (remX >= 0) {
          sum -= src[row + remX];
          count--;
        }
      }
    }
    // Vertical pass
    for (let x = 0; x < width; x++) {
      let sum = 0;
      let count = 0;
      for (let y = 0; y <= Math.min(height - 1, radius); y++) {
        sum += tmp[y * width + x];
        count++;
      }
      for (let y = 0; y < height; y++) {
        dst[y * width + x] = sum / count;
        const addY = y + radius + 1;
        if (addY < height) {
          sum += tmp[addY * width + x];
          count++;
        }
        const remY = y - radius;
        if (remY >= 0) {
          sum -= tmp[remY * width + x];
          count--;
        }
      }
    }
    return dst;
  }

  /**
   * Edge-preserving Guided Filter applied only near alpha transitions (radius=2),
   * turning jagged matte edges into crisp anti-aliased contours without blurring interior pixels.
   */
  function refineEdgeAlphaGuided(
    data: Uint8ClampedArray,
    width: number,
    height: number,
    radius = 2,
    eps = 0.008
  ) {
    const total = width * height;
    if (total < 16) return;
    const guide = new Float32Array(total);
    const alpha = new Float32Array(total);
    const isEdge = new Uint8Array(total);

    for (let p = 0; p < total; p++) {
      const o = p * 4;
      guide[p] = (0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2]) / 255;
      alpha[p] = data[o + 3] / 255;
    }
    // Mark only pixels within 2px of an alpha transition so solid interior & background stay untouched
    let edgeCount = 0;
    for (let y = 1; y < height - 1; y++) {
      const row = y * width;
      for (let x = 1; x < width - 1; x++) {
        const p = row + x;
        const a = alpha[p];
        if (
          (a > 0.01 && a < 0.99) ||
          Math.abs(a - alpha[p - 1]) > 0.2 ||
          Math.abs(a - alpha[p + 1]) > 0.2 ||
          Math.abs(a - alpha[p - width]) > 0.2 ||
          Math.abs(a - alpha[p + width]) > 0.2
        ) {
          isEdge[p] = 1;
          edgeCount++;
        }
      }
    }
    if (!edgeCount) return;

    const meanI = boxFilter(guide, width, height, radius);
    const meanP = boxFilter(alpha, width, height, radius);
    const ii = new Float32Array(total);
    const ip = new Float32Array(total);
    for (let p = 0; p < total; p++) {
      ii[p] = guide[p] * guide[p];
      ip[p] = guide[p] * alpha[p];
    }
    const meanII = boxFilter(ii, width, height, radius);
    const meanIP = boxFilter(ip, width, height, radius);
    const aCoef = new Float32Array(total);
    const bCoef = new Float32Array(total);
    for (let p = 0; p < total; p++) {
      const varI = Math.max(0, meanII[p] - meanI[p] * meanI[p]);
      const covIP = meanIP[p] - meanI[p] * meanP[p];
      aCoef[p] = covIP / (varI + eps);
      bCoef[p] = meanP[p] - aCoef[p] * meanI[p];
    }
    const meanA = boxFilter(aCoef, width, height, radius);
    const meanB = boxFilter(bCoef, width, height, radius);

    for (let p = 0; p < total; p++) {
      // Never resurrect cleared [0,0,0,0] background/slit pixels as dark semi-transparent haze
      if (!isEdge[p] || alpha[p] === 0) continue;
      const refined = Math.max(0, Math.min(1, meanA[p] * guide[p] + meanB[p]));
      data[p * 4 + 3] = Math.round(refined * 255);
    }
  }

  /**
   * Boundary Vlahos chroma fringe matting + Keylight spill suppression (O(N) BFS).
   * Converts 1-4px green/magenta compression halos on fur/hair into clean semi-transparent feathering
   * and clamps excess screen-channel spill to neutral foreground channels so zero colored rim remains.
   */
  function applyChromaEdgeDespill(
    data: Uint8ClampedArray,
    width: number,
    height: number,
    color: readonly [number, number, number],
    strength: number,
    tolerance = 28,
    preserveAlpha = false
  ) {
    if (strength <= 0.01) return;
    const high = [0, 1, 2].filter((channel) => color[channel] >= 128);
    const low = [0, 1, 2].filter((channel) => color[channel] < 128);
    const keyDifference =
      high.length && low.length
        ? Math.min(...high.map((channel) => color[channel])) -
          Math.max(...low.map((channel) => color[channel]))
        : 0;
    if (keyDifference < 80) return;

    const total = width * height;
    const MAX_RING = 7;
    // O(N) multi-source BFS distance from transparent / near-transparent background pixels
    const distToBg = new Uint8Array(total);
    distToBg.fill(255);
    const bfsQueue = new Int32Array(total);
    let qHead = 0;
    let qTail = 0;
    for (let p = 0; p < total; p++) {
      if (data[p * 4 + 3] < 32) {
        distToBg[p] = 0;
        bfsQueue[qTail++] = p;
      }
    }
    while (qHead < qTail) {
      const p = bfsQueue[qHead++];
      const nextDist = distToBg[p] + 1;
      if (nextDist > MAX_RING) continue;
      const col = p % width;
      if (col > 0 && distToBg[p - 1] === 255) {
        distToBg[p - 1] = nextDist;
        bfsQueue[qTail++] = p - 1;
      }
      if (col + 1 < width && distToBg[p + 1] === 255) {
        distToBg[p + 1] = nextDist;
        bfsQueue[qTail++] = p + 1;
      }
      if (p >= width && distToBg[p - width] === 255) {
        distToBg[p - width] = nextDist;
        bfsQueue[qTail++] = p - width;
      }
      if (p + width < total && distToBg[p + width] === 255) {
        distToBg[p + width] = nextDist;
        bfsQueue[qTail++] = p + width;
      }
    }

    const keyGain = 1.15 + (Math.max(0, Math.min(150, tolerance)) / 150) * 0.55;
    for (let p = 0; p < total; p++) {
      const offset = p * 4;
      const aByte = data[offset + 3];
      if (!aByte) continue;
      const ring = distToBg[p];
      if (aByte >= 250 && ring > MAX_RING) continue;

      const highMin = Math.min(...high.map((channel) => data[offset + channel]));
      const lowMax = Math.max(...low.map((channel) => data[offset + channel]));
      const diff = highMin - lowMax;
      const spill = Math.max(0, Math.min(1, diff / keyDifference));
      if (spill <= 0.02) continue;

      let aNorm = aByte / 255;
      // Stage 1: Vlahos fringe alpha matting strictly on immediate 1-2px screen-contaminated fringe
      // (never erodes 3-4px into thin wires, small sprites, or warm gold/cyan details)
      if (!preserveAlpha && ring >= 1 && ring <= 2 && spill >= 0.2 && highMin > lowMax * 1.32) {
        const ringW = ring === 1 ? 1.0 : 0.72;
        const matteAlpha = Math.max(0, Math.min(1, 1 - (spill - 0.08) * keyGain));
        const nextAlpha = Math.min(aNorm, aNorm * (1 - ringW) + aNorm * matteAlpha * ringW);
        if (nextAlpha <= 0.05) {
          data[offset] = data[offset + 1] = data[offset + 2] = data[offset + 3] = 0;
          continue;
        }
        aNorm = nextAlpha;
        data[offset + 3] = Math.round(aNorm * 255);
      } else if (preserveAlpha && ring === 1 && spill >= 0.22 && highMin > lowMax * 1.32) {
        // In pixel-crisp mode, drop heavily screen-contaminated 1px outer jagged pixels cleanly
        // while protecting dark 1px pixel-art outlines
        const luma = 0.299 * data[offset] + 0.587 * data[offset + 1] + 0.114 * data[offset + 2];
        if (luma >= 45 || spill >= 0.35) {
          data[offset] = data[offset + 1] = data[offset + 2] = data[offset + 3] = 0;
          continue;
        }
      }

      // Stage 2: Industry-standard Keylight Spill Suppression:
      // - 1-channel screens (green/blue): triggered only when screen channel strictly exceeds both other channels,
      //   then clamps toward avgLow = (other1 + other2)/2 so cyan-green fringes (e.g. R40,G110,B95) disappear!
      // - 2-channel screens (magenta/cyan): subtracts shared screen excess `diff` so red/blue details stay rich!
      const ringDespill =
        aNorm < 0.98 || ring <= 3 ? 1.0 : ring <= 5 ? 0.88 : ring === 6 ? 0.68 : 0.48;
      const blend = Math.min(1, strength * 1.35 * ringDespill);
      if (high.length === 1 && low.length === 2) {
        const hiCh = high[0];
        const l0 = data[offset + low[0]];
        const l1 = data[offset + low[1]];
        const avgLow = (l0 + l1) * 0.5;
        const target = ring <= 2 || aNorm < 0.9 ? avgLow : avgLow * 0.7 + lowMax * 0.3;
        const origHi = data[offset + hiCh];
        if (origHi > target) {
          data[offset + hiCh] = Math.max(0, Math.round(origHi + (target - origHi) * blend));
        }
        // Neutralize slight cyan-blue bounce tint on semi-transparent green-screen fur/edges
        if (hiCh === 1 && (ring <= 2 || aNorm < 0.88) && data[offset + 2] > data[offset] + 10) {
          const cyanExcess = data[offset + 2] - data[offset];
          data[offset + 2] = Math.max(
            data[offset],
            Math.round(data[offset + 2] - cyanExcess * 0.45 * blend)
          );
        }
      } else {
        const remove = diff * blend;
        for (const channel of high) {
          data[offset + channel] = Math.max(0, Math.round(data[offset + channel] - remove));
        }
      }
    }
  }

  /**
   * Spill-aware edge choke (shrink): trims 0..3px of outer contaminated/semi-transparent halo
   * while preserving clean opaque thin foreground geometry (like 2px golden chandelier wires).
   */
  function applyEdgeChoke(
    data: Uint8ClampedArray,
    width: number,
    height: number,
    color: readonly [number, number, number],
    chokePx: number
  ) {
    const amount = Math.max(0, Math.min(3, chokePx));
    if (amount <= 0.01) return;
    const total = width * height;
    const high = [0, 1, 2].filter((channel) => color[channel] >= 128);
    const low = [0, 1, 2].filter((channel) => color[channel] < 128);
    const keySpan =
      high.length && low.length
        ? Math.min(...high.map((channel) => color[channel])) -
          Math.max(...low.map((channel) => color[channel]))
        : 0;
    const steps = Math.ceil(amount);
    const alphaSnap = new Uint8Array(total);
    for (let s = 0; s < steps; s++) {
      const stepW = s === steps - 1 ? amount - Math.floor(amount) || 1 : 1;
      for (let p = 0; p < total; p++) alphaSnap[p] = data[p * 4 + 3];
      for (let y = 0; y < height; y++) {
        const row = y * width;
        for (let x = 0; x < width; x++) {
          const p = row + x;
          const a = alphaSnap[p];
          if (!a) continue;
          let minN = a;
          if (x > 0 && alphaSnap[p - 1] < minN) minN = alphaSnap[p - 1];
          if (x + 1 < width && alphaSnap[p + 1] < minN) minN = alphaSnap[p + 1];
          if (y > 0 && alphaSnap[p - width] < minN) minN = alphaSnap[p - width];
          if (y + 1 < height && alphaSnap[p + width] < minN) minN = alphaSnap[p + width];
          if (minN >= a) continue;
          const o = p * 4;
          // At gentle choke (<=0.85px), only choke semi-transparent or chroma-tainted edges
          // so clean opaque thin foreground wires never break; stronger user-requested choke erodes uniformly.
          let eligible = amount > 0.85 || a < 248;
          if (!eligible && keySpan >= 80) {
            const hiMin = Math.min(...high.map((c) => data[o + c]));
            const loMax = Math.max(...low.map((c) => data[o + c]));
            if (hiMin - loMax > 10) eligible = true;
          }
          if (!eligible) continue;
          const nextA = Math.round(a * (1 - stepW) + minN * stepW);
          if (nextA < 14) {
            data[o] = data[o + 1] = data[o + 2] = data[o + 3] = 0;
          } else {
            data[o + 3] = nextA;
          }
        }
      }
    }
  }

  function applyPostTuning(data: Uint8ClampedArray, settings: BackgroundOptions) {
    const alphaBlack = Math.max(0, Math.min(0.95, settings.alphaBlack ?? 0));
    const alphaWhite = Math.max(alphaBlack + 0.02, Math.min(1, settings.alphaWhite ?? 1));
    const alphaGamma = Math.max(0.25, Math.min(4, settings.alphaGamma ?? 1));
    const brightness = Math.max(-0.5, Math.min(0.5, settings.colorBrightness ?? 0));
    const saturation = Math.max(-1, Math.min(1, settings.colorSaturation ?? 0));
    const tuneAlpha = alphaBlack > 0 || alphaWhite < 1 || Math.abs(alphaGamma - 1) > 1e-4;
    const tuneColor = Math.abs(brightness) > 1e-4 || Math.abs(saturation) > 1e-4;
    if (!tuneAlpha && !tuneColor) return;
    const span = Math.max(1e-4, alphaWhite - alphaBlack);
    const invGamma = 1 / alphaGamma;
    const brightDelta = brightness * 255;
    const satScale = 1 + saturation;
    for (let offset = 0; offset < data.length; offset += 4) {
      let alpha = data[offset + 3];
      if (!alpha) continue;
      if (tuneAlpha) {
        const norm = (alpha / 255 - alphaBlack) / span;
        const clamped = norm <= 0 ? 0 : norm >= 1 ? 1 : Math.pow(norm, invGamma);
        alpha = Math.round(clamped * 255);
        data[offset + 3] = alpha;
        if (!alpha) {
          data[offset] = data[offset + 1] = data[offset + 2] = 0;
          continue;
        }
      }
      if (tuneColor) {
        let r = data[offset] + brightDelta;
        let g = data[offset + 1] + brightDelta;
        let b = data[offset + 2] + brightDelta;
        if (Math.abs(saturation) > 1e-4) {
          const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          r = luma + (r - luma) * satScale;
          g = luma + (g - luma) * satScale;
          b = luma + (b - luma) * satScale;
        }
        data[offset] = Math.max(0, Math.min(255, Math.round(r)));
        data[offset + 1] = Math.max(0, Math.min(255, Math.round(g)));
        data[offset + 2] = Math.max(0, Math.min(255, Math.round(b)));
      }
    }
  }

  function process(
    data: Uint8ClampedArray,
    width: number,
    height: number,
    settings: BackgroundOptions
  ) {
    if (data.length !== width * height * 4 || width < 1 || height < 1)
      throw new Error('帧像素尺寸无效。');

    // Mode 1: Physical Black / White Unpremultiply (VFX, glow, fire, smoke, ink)
    if (settings.mode === 'black-unpremultiply' || settings.mode === 'white-unpremultiply') {
      const isWhite = settings.mode === 'white-unpremultiply';
      const tolerance = Math.max(0, Math.min(150, settings.tolerance ?? 18)) / 255;
      const softness = Math.max(0, Math.min(80, settings.softness ?? 12)) / 255;
      const despill = Math.max(0, Math.min(1, settings.despill ?? 1));
      const invSpan = 1 / Math.max(1e-5, 1 - tolerance);
      for (let offset = 0; offset < data.length; offset += 4) {
        const srcAlpha = data[offset + 3];
        if (!srcAlpha) continue;
        const r = data[offset] / 255;
        const g = data[offset + 1] / 255;
        const b = data[offset + 2] / 255;
        const peak = isWhite ? Math.max(1 - r, 1 - g, 1 - b) : Math.max(r, g, b);
        if (peak <= tolerance) {
          data[offset] = data[offset + 1] = data[offset + 2] = data[offset + 3] = 0;
          continue;
        }
        let alpha = Math.min(1, (peak - tolerance) * invSpan);
        if (softness > 0 && peak < tolerance + softness) {
          const t = (peak - tolerance) / softness;
          alpha *= t * t * (3 - 2 * t);
        }
        if (alpha <= 1e-4) {
          data[offset] = data[offset + 1] = data[offset + 2] = data[offset + 3] = 0;
          continue;
        }
        const channels = [r, g, b];
        for (let channel = 0; channel < 3; channel++) {
          const orig = channels[channel];
          const clean = isWhite
            ? Math.max(0, Math.min(1, 1 - (1 - orig) / alpha))
            : Math.max(0, Math.min(1, orig / alpha));
          const mixed = orig + (clean - orig) * despill;
          data[offset + channel] = Math.max(0, Math.min(255, Math.round(mixed * 255)));
        }
        data[offset + 3] = Math.max(0, Math.min(255, Math.round(srcAlpha * alpha)));
      }
      applyPostTuning(data, settings);
      return (isWhite ? [255, 255, 255] : [0, 0, 0]) as [number, number, number];
    }

    const analyzed = settings.automatic ? analyze(data, width, height) : undefined;
    const color = settings.automatic ? analyzed?.color : settings.color;
    if (!color) {
      const transparent = analyzed?.reason === 'transparent';
      const error = new Error(
        transparent
          ? '未可靠识别到大面积纯色背景：当前图片已是透明背景；原帧未改变。'
          : '未可靠识别到大面积纯色背景：背景过于复杂或非纯色；建议改用「GPT 智能精抠」或手动取色。'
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

    const tolerance = Math.max(0, Math.min(150, settings.tolerance ?? 28));
    const softness = Math.max(0, Math.min(80, settings.softness ?? 20));
    const despill = Math.max(0, Math.min(1, settings.despill ?? 0.75));
    const total = width * height;

    // Mode 2 & 3: Smart Chroma Matte (YCbCr + Smart Interior Hole Removal + Guided Filter)
    //             or Pixel-Crisp (zero-feather binary + 1px dark outline guard + speck cleanup)
    if (settings.mode === 'smart-matte' || settings.mode === 'pixel-crisp') {
      const isPixel = settings.mode === 'pixel-crisp';
      const [bgY, bgCb, bgCr] = rgbToYCbCr(color[0], color[1], color[2]);
      const bgChroma = Math.hypot(bgCb - 128, bgCr - 128);
      // Vivid chroma backdrop (green / magenta / blue) compares brightness-normalized chromaticity
      // (so shaded green/magenta shadows stay near 0 distance while neutral grays/blacks stay far away).
      // Near-neutral backdrop (white / black / gray) balances luma & chroma directly.
      const isChromaKey = bgChroma >= 26;
      const bgScale = Math.max(48, bgY);
      const bgNormCb = (bgCb - 128) / bgScale;
      const bgNormCr = (bgCr - 128) / bgScale;

      const distAt = (pixel: number) => {
        const o = pixel * 4;
        const [y, cb, cr] = rgbToYCbCr(data[o], data[o + 1], data[o + 2]);
        if (isChromaKey) {
          const pxScale = Math.max(48, y);
          const dNormCb = ((cb - 128) / pxScale - bgNormCb) * 145;
          const dNormCr = ((cr - 128) / pxScale - bgNormCr) * 145;
          const dy = (y - bgY) * 0.16;
          return Math.sqrt(dNormCb * dNormCb + dNormCr * dNormCr + dy * dy);
        }
        const dy = (y - bgY) * 0.85;
        const dcb = cb - bgCb;
        const dcr = cr - bgCr;
        return Math.sqrt(dy * dy + dcb * dcb + dcr * dcr);
      };

      const effSoftness = isPixel ? 0 : softness;
      const floodLimit = tolerance + effSoftness;

      // Step A: Exterior 4-connected flood fill from all image borders
      const bgMask = new Uint8Array(total);
      const queue = new Int32Array(total);
      let head = 0;
      let tail = 0;
      const tryVisit = (pixel: number) => {
        if (bgMask[pixel]) return;
        const a = data[pixel * 4 + 3];
        if (a === 0 || distAt(pixel) <= floodLimit) {
          bgMask[pixel] = 1;
          queue[tail++] = pixel;
        }
      };
      for (let col = 0; col < width; col++) {
        tryVisit(col);
        tryVisit((height - 1) * width + col);
      }
      for (let row = 0; row < height; row++) {
        tryVisit(row * width);
        tryVisit(row * width + width - 1);
      }
      while (head < tail) {
        const p = queue[head++];
        const col = p % width;
        if (col > 0) tryVisit(p - 1);
        if (col + 1 < width) tryVisit(p + 1);
        if (p >= width) tryVisit(p - width);
        if (p + width < total) tryVisit(p + width);
      }

      // Step B: Smart interior hole detection (clears armpit/leg/handle/lattice cutouts without punching clothes)
      if (settings.removeHoles !== false) {
        const holeSeen = new Uint8Array(total);
        // Tighter core threshold so only genuine flat backdrop holes get cleared
        const holeCoreLimit = Math.max(8, tolerance * (isChromaKey ? 0.92 : 0.68));
        const holeSoftLimit = holeCoreLimit + effSoftness * 0.85;
        const highCh = [0, 1, 2].filter((channel) => color[channel] >= 128);
        const lowCh = [0, 1, 2].filter((channel) => color[channel] < 128);
        const keySpan =
          isChromaKey && highCh.length && lowCh.length
            ? Math.min(...highCh.map((channel) => color[channel])) -
              Math.max(...lowCh.map((channel) => color[channel]))
            : 0;
        const isChromaSlit = (pixel: number) => {
          if (keySpan < 90) return false;
          const o = pixel * 4;
          const hiMin = Math.min(...highCh.map((channel) => data[o + channel]));
          const loMax = Math.max(...lowCh.map((channel) => data[o + channel]));
          const excess = hiMin - loMax;
          const spill = excess / keySpan;
          if (
            spill >= 0.24 &&
            hiMin > loMax * 1.32 &&
            distAt(pixel) <= Math.max(holeSoftLimit * 2.2, 118)
          ) {
            return true;
          }
          // Catch darkened olive-green / deep-magenta 1-2px crevices inside chains, rings, and limb gaps
          return excess >= 24 && hiMin > loMax * 1.44 && hiMin >= 52;
        };
        const compQueue = new Int32Array(total);
        for (let seed = 0; seed < total; seed++) {
          if (bgMask[seed] || holeSeen[seed] || data[seed * 4 + 3] === 0) continue;
          if (distAt(seed) > holeCoreLimit && !isChromaSlit(seed)) continue;
          let cHead = 0;
          let cTail = 0;
          holeSeen[seed] = 1;
          compQueue[cTail++] = seed;
          let coreCount = 0;
          let maxDist = 0;
          while (cHead < cTail) {
            const p = compQueue[cHead++];
            const d = distAt(p);
            if (d <= holeCoreLimit || isChromaSlit(p)) coreCount++;
            if (d > maxDist) maxDist = d;
            const col = p % width;
            const neighbors = [
              col > 0 ? p - 1 : -1,
              col + 1 < width ? p + 1 : -1,
              p >= width ? p - width : -1,
              p + width < total ? p + width : -1,
            ];
            for (let k = 0; k < 4; k++) {
              const nb = neighbors[k];
              if (nb < 0 || bgMask[nb] || holeSeen[nb] || data[nb * 4 + 3] === 0) continue;
              if (distAt(nb) <= holeSoftLimit || isChromaSlit(nb)) {
                holeSeen[nb] = 1;
                compQueue[cTail++] = nb;
              }
            }
          }
          // Accept as genuine background hole if majority matches tight backdrop color or vivid chroma slit
          // and component is not a 1px accidental specular dot inside foreground
          const coreRatio = coreCount / Math.max(1, cTail);
          if (
            (cTail >= 2 && coreRatio >= 0.55) ||
            (isChromaKey && cTail >= 1 && (maxDist <= holeCoreLimit * 0.65 || coreCount === cTail))
          ) {
            for (let i = 0; i < cTail; i++) {
              const p = compQueue[i];
              bgMask[p] = isChromaSlit(p) ? 2 : 1;
            }
          }
        }
      }

      // Step C: Apply alpha ramp & color unmix to background + transition pixels
      const highKey = [0, 1, 2].filter((channel) => color[channel] >= 128);
      const lowKey = [0, 1, 2].filter((channel) => color[channel] < 128);
      const keySpanC =
        isChromaKey && highKey.length && lowKey.length
          ? Math.min(...highKey.map((channel) => color[channel])) -
            Math.max(...lowKey.map((channel) => color[channel]))
          : 0;
      for (let p = 0; p < total; p++) {
        const o = p * 4;
        if (!data[o + 3]) continue;
        if (!bgMask[p]) continue;
        const d = distAt(p);
        if (isPixel) {
          // Protect dark 1px pixel-art outlines adjacent to foreground
          const luma = 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2];
          if (luma < 45 && bgY > 80 && d > tolerance * 0.55) continue;
          if (d <= tolerance || bgMask[p] === 2) {
            data[o] = data[o + 1] = data[o + 2] = data[o + 3] = 0;
          }
          continue;
        }
        let alpha =
          d <= tolerance ? 0 : effSoftness > 0 ? Math.min(1, (d - tolerance) / effSoftness) : 1;
        if (bgMask[p] === 2 && keySpanC >= 90) {
          const hiMin = Math.min(...highKey.map((channel) => data[o + channel]));
          const loMax = Math.max(...lowKey.map((channel) => data[o + channel]));
          const spill = Math.max(0, (hiMin - loMax) / keySpanC);
          const slitAlpha = Math.max(0, Math.min(1, 1 - (spill - 0.16) / 0.22));
          alpha = Math.min(alpha, slitAlpha);
        }
        if (alpha === 1) continue;
        if (alpha <= 0.01) {
          data[o] = data[o + 1] = data[o + 2] = data[o + 3] = 0;
          continue;
        }
        // Only run linear RGB unmixing on neutral achromatic backdrops (black/white/gray).
        // On vivid chroma keys (green/magenta), dividing by small alpha explodes complementary channels
        // (turning green edges neon-magenta and magenta edges neon-green); Keylight despill handles them cleanly!
        if (!isChromaKey) {
          const safeAlpha = Math.max(alpha, 0.25);
          for (let c = 0; c < 3; c++) {
            const orig = data[o + c];
            const cleaned = (orig - color[c] * (1 - alpha)) / safeAlpha;
            data[o + c] = Math.max(0, Math.min(255, Math.round(orig + (cleaned - orig) * despill)));
          }
        }
        data[o + 3] = Math.round(data[o + 3] * alpha);
      }

      if (isPixel) {
        // Remove isolated 1-2px background dust specks left floating outside foreground
        const alphaSnap = new Uint8Array(total);
        for (let p = 0; p < total; p++) alphaSnap[p] = data[p * 4 + 3] > 0 ? 1 : 0;
        for (let y = 1; y < height - 1; y++) {
          const row = y * width;
          for (let x = 1; x < width - 1; x++) {
            const p = row + x;
            if (!alphaSnap[p]) continue;
            const n4 =
              alphaSnap[p - 1] + alphaSnap[p + 1] + alphaSnap[p - width] + alphaSnap[p + width];
            if (n4 === 0) {
              const o = p * 4;
              data[o] = data[o + 1] = data[o + 2] = data[o + 3] = 0;
            }
          }
        }
        // RGB-only Keylight spill suppression keeps strict binary 0/255 alpha while removing green/magenta rim!
        applyChromaEdgeDespill(
          data,
          width,
          height,
          color,
          settings.edgeDespill === false ? 0 : despill,
          tolerance,
          true
        );
      } else {
        // Edge-preserving Guided Filter smoothing + Vlahos Fringe Matting & Keylight Spill Suppression
        if (effSoftness > 0) refineEdgeAlphaGuided(data, width, height, 2, 0.01);
        applyChromaEdgeDespill(
          data,
          width,
          height,
          color,
          settings.edgeDespill === false ? 0 : despill,
          tolerance,
          false
        );
        const effChoke = settings.choke ?? (isChromaKey ? 0.55 : 0);
        if (effChoke > 0.01) applyEdgeChoke(data, width, height, color, effChoke);
      }
      applyPostTuning(data, settings);
      return color;
    }

    // Legacy Mode 4 & 5: 'connected' and 'all' (preserved for 100% backward compatibility)
    const distance = (pixel: number) =>
      Math.max(...color.map((channel, index) => Math.abs(data[pixel * 4 + index] - channel)));
    let mask: Uint8Array | undefined;
    if (settings.mode === 'connected') {
      mask = new Uint8Array(total);
      const queue = new Int32Array(total);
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
        if (pixel + width < total) visit(pixel + width);
      }
    }
    for (let pixel = 0; pixel < total; pixel++) {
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
      applyChromaEdgeDespill(data, width, height, color, 1);
    }
    applyPostTuning(data, settings);
    return color;
  }

  /**
   * Lightweight quality diagnosis on cutout output to gently suggest switching modes
   * or using GPT Smart Cutout (paid credits) when local solid-color removal struggles.
   */
  function diagnoseCutoutResult(
    data: Uint8ClampedArray,
    width: number,
    height: number
  ): CutoutQualityDiagnosis {
    const total = width * height;
    if (!total) return { status: 'good', transparentRatio: 0, semiTransparentRatio: 0 };
    let transparent = 0;
    let semi = 0;
    let vividSpill = 0;
    let opaque = 0;
    for (let p = 0; p < total; p++) {
      const o = p * 4;
      const a = data[o + 3];
      if (a <= 10) {
        transparent++;
      } else {
        if (a < 245) semi++;
        else opaque++;
        const r = data[o],
          g = data[o + 1],
          b = data[o + 2];
        // Detect lingering pure magenta or pure green spill on opaque pixels
        const isGreenSpill = g > 200 && g - Math.max(r, b) > 90;
        const isMagentaSpill = r > 200 && b > 200 && Math.min(r, b) - g > 90;
        if (isGreenSpill || isMagentaSpill) vividSpill++;
      }
    }
    const transparentRatio = transparent / total;
    const semiTransparentRatio = semi / total;
    if (transparentRatio < 0.02) {
      return {
        status: 'warn',
        transparentRatio,
        semiTransparentRatio,
        reason: 'barely-removed',
        message:
          '几乎未抠除背景（可能是复杂非纯色背景），建议调高容差或切换「GPT 智能精抠（消耗少量积分）」。',
        suggestGpt: true,
      };
    }
    if (transparentRatio > 0.96) {
      return {
        status: 'warn',
        transparentRatio,
        semiTransparentRatio,
        reason: 'over-removed',
        message:
          '主体大部分区域被抠除（可能主体与背景撞色），建议降低容差、换模式或改用「GPT 智能精抠（消耗少量积分）」。',
        suggestGpt: true,
      };
    }
    if (opaque > 0 && vividSpill / opaque > 0.08) {
      return {
        status: 'warn',
        transparentRatio,
        semiTransparentRatio,
        reason: 'heavy-spill',
        message:
          '检测到较多绿幕/洋红残留，建议增大容差、提高去溢色或使用「GPT 智能精抠（消耗少量积分）」。',
        suggestGpt: true,
      };
    }
    return { status: 'good', transparentRatio, semiTransparentRatio };
  }

  /**
   * 3-frame temporal alpha stabilization for sprite sequences: suppresses single-frame
   * H.264 compression flicker along static silhouette boundaries without erasing moving
   * details or turning cleared background pixels opaque black.
   */
  function stabilizeSequenceAlpha(frames: Uint8ClampedArray[], width: number, height: number) {
    if (frames.length < 3) return;
    const originals = frames.map((buf) => new Uint8ClampedArray(buf));
    const countOpaqueNeighbors = (buf: Uint8ClampedArray, x: number, y: number) => {
      let n = 0;
      if (x > 0 && buf[(y * width + x - 1) * 4 + 3] >= 220) n++;
      if (x + 1 < width && buf[(y * width + x + 1) * 4 + 3] >= 220) n++;
      if (y > 0 && buf[((y - 1) * width + x) * 4 + 3] >= 220) n++;
      if (y + 1 < height && buf[((y + 1) * width + x) * 4 + 3] >= 220) n++;
      return n;
    };
    for (let f = 1; f < frames.length - 1; f++) {
      const prev = originals[f - 1];
      const curr = originals[f];
      const next = originals[f + 1];
      const out = frames[f];
      for (let y = 0; y < height; y++) {
        const row = y * width;
        for (let x = 0; x < width; x++) {
          const p = row + x;
          const idx = p * 4;
          const a0 = prev[idx + 3];
          const a1 = curr[idx + 3];
          const a2 = next[idx + 3];
          const target = Math.round((a0 + a2) * 0.5);
          if (Math.abs(a0 - a2) > 28 || Math.abs(a1 - target) < 48) continue;

          // Motion guard: if prev & next are both visible, require consistent RGB (static region)
          if (a0 > 20 && a2 > 20) {
            const rgbDiff =
              Math.abs(prev[idx] - next[idx]) +
              Math.abs(prev[idx + 1] - next[idx + 1]) +
              Math.abs(prev[idx + 2] - next[idx + 2]);
            if (rgbDiff > 45) continue;
          }

          if (a1 > target) {
            // Suppressing spike (e.g. 0, X, 0): preserve any connected foreground detail (weapons/thin lines)
            const opaqueNeighbors = countOpaqueNeighbors(curr, x, y);
            if (a1 >= 220 && opaqueNeighbors >= 1) continue;
            if (opaqueNeighbors >= 2) continue;
            out[idx + 3] = target;
            if (target === 0) {
              out[idx] = out[idx + 1] = out[idx + 2] = 0;
            }
          } else {
            // Restoring dropout (e.g. 255, X, 255): never turn a zeroed-RGB background pixel opaque black
            const rgbZeroed =
              a1 === 0 || (curr[idx] === 0 && curr[idx + 1] === 0 && curr[idx + 2] === 0);
            if (rgbZeroed) {
              // Only heal strict 1px interior pinholes completely surrounded by opaque foreground in curr
              if (countOpaqueNeighbors(curr, x, y) === 4 && a0 >= 220 && a2 >= 220) {
                out[idx] = (prev[idx] + next[idx]) >> 1;
                out[idx + 1] = (prev[idx + 1] + next[idx + 1]) >> 1;
                out[idx + 2] = (prev[idx + 2] + next[idx + 2]) >> 1;
                out[idx + 3] = target;
              }
              continue;
            }
            // Partially transparent pixel with valid RGB: confirm RGB agrees with static neighbors
            const distPrev =
              Math.abs(curr[idx] - prev[idx]) +
              Math.abs(curr[idx + 1] - prev[idx + 1]) +
              Math.abs(curr[idx + 2] - prev[idx + 2]);
            const distNext =
              Math.abs(curr[idx] - next[idx]) +
              Math.abs(curr[idx + 1] - next[idx + 1]) +
              Math.abs(curr[idx + 2] - next[idx + 2]);
            if (distPrev <= 60 && distNext <= 60) {
              out[idx + 3] = target;
            }
          }
        }
      }
    }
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

  // A black video pixel alone cannot distinguish a dark costume/hair from the black backdrop.
  // Match its color on black to nearby samples of the actual first-frame RGBA portrait,
  // AND protect dark opaque interior core pixels (hair, pupils, black outlines) from being punched out.
  async function portraitMatte(reference: Blob) {
    const { image } = await read(reference, 384);
    return createPortraitMatte(image);
  }

  function createPortraitMatte(image: Pick<ImageData, 'width' | 'height' | 'data'>) {
    const { width, height } = image;
    const total = width * height;
    const data = image.data.slice();
    const paletteAlpha = new Float64Array(32768);
    const paletteCount = new Uint32Array(32768);
    const bin = (r: number, g: number, b: number) => ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);

    // Build interior opaque core mask (pixels >= 3px away from any transparent pixel in reference portrait)
    const opaqueRef = new Uint8Array(total);
    for (let p = 0; p < total; p++) {
      const i = p * 4;
      const origA = data[i + 3];
      if (origA >= 235) opaqueRef[p] = 1;
      const alpha = origA / 255;
      for (let channel = 0; channel < 3; channel++) data[i + channel] *= alpha;
      const bucket = bin(data[i], data[i + 1], data[i + 2]);
      paletteAlpha[bucket] += origA;
      paletteCount[bucket]++;
    }
    const coreMask = new Uint8Array(total);
    const margin = 3;
    for (let y = margin; y < height - margin; y++) {
      const row = y * width;
      for (let x = margin; x < width - margin; x++) {
        const p = row + x;
        if (!opaqueRef[p]) continue;
        let solid = 1;
        for (let dy = -margin; dy <= margin && solid; dy++) {
          const rOff = (y + dy) * width;
          for (let dx = -margin; dx <= margin; dx++) {
            if (!opaqueRef[rOff + x + dx]) {
              solid = 0;
              break;
            }
          }
        }
        coreMask[p] = solid;
      }
    }

    return (frame: Pick<ImageData, 'width' | 'height' | 'data'>, tolerance: number) => {
      if (Math.abs(frame.width / frame.height / (width / height) - 1) > 0.02)
        throw new Error('视频与透明首图比例不一致，无法对齐立绘。');
      const fw = frame.width;
      const fh = frame.height;
      const fTotal = fw * fh;
      const pixels = frame.data;

      // Flood-fill current-frame outer black backdrop from transparent-reference border pixels
      // so moving limbs/garments exposing black background inside frame-0 coreMask never leave black ghosts.
      const frameBgMask = new Uint8Array(fTotal);
      const bfsQueue = new Int32Array(fTotal);
      let qHead = 0;
      let qTail = 0;
      const trySeedBg = (fx: number, fy: number) => {
        const fp = fy * fw + fx;
        if (frameBgMask[fp]) return;
        const fi = fp * 4;
        if (Math.max(pixels[fi], pixels[fi + 1], pixels[fi + 2]) > tolerance) return;
        const rx = Math.min(width - 1, Math.round((fx * width) / fw));
        const ry = Math.min(height - 1, Math.round((fy * height) / fh));
        if (opaqueRef[ry * width + rx]) return;
        frameBgMask[fp] = 1;
        bfsQueue[qTail++] = fp;
      };
      for (let fx = 0; fx < fw; fx++) {
        trySeedBg(fx, 0);
        trySeedBg(fx, fh - 1);
      }
      for (let fy = 1; fy < fh - 1; fy++) {
        trySeedBg(0, fy);
        trySeedBg(fw - 1, fy);
      }
      while (qHead < qTail) {
        const cur = bfsQueue[qHead++];
        const cx = cur % fw;
        const cy = (cur - cx) / fw;
        if (cx > 0) {
          const np = cur - 1;
          const ni = np * 4;
          if (
            !frameBgMask[np] &&
            Math.max(pixels[ni], pixels[ni + 1], pixels[ni + 2]) <= tolerance
          ) {
            frameBgMask[np] = 1;
            bfsQueue[qTail++] = np;
          }
        }
        if (cx + 1 < fw) {
          const np = cur + 1;
          const ni = np * 4;
          if (
            !frameBgMask[np] &&
            Math.max(pixels[ni], pixels[ni + 1], pixels[ni + 2]) <= tolerance
          ) {
            frameBgMask[np] = 1;
            bfsQueue[qTail++] = np;
          }
        }
        if (cy > 0) {
          const np = cur - fw;
          const ni = np * 4;
          if (
            !frameBgMask[np] &&
            Math.max(pixels[ni], pixels[ni + 1], pixels[ni + 2]) <= tolerance
          ) {
            frameBgMask[np] = 1;
            bfsQueue[qTail++] = np;
          }
        }
        if (cy + 1 < fh) {
          const np = cur + fw;
          const ni = np * 4;
          if (
            !frameBgMask[np] &&
            Math.max(pixels[ni], pixels[ni + 1], pixels[ni + 2]) <= tolerance
          ) {
            frameBgMask[np] = 1;
            bfsQueue[qTail++] = np;
          }
        }
      }

      const cache = new Map<number, number>();
      for (let row = 0; row < fh; row++) {
        const y = Math.min(height - 1, Math.round((row * height) / fh / 2) * 2);
        const refRow = Math.min(height - 1, Math.round((row * height) / fh));
        for (let col = 0; col < fw; col++) {
          const fp = row * fw + col;
          const i = fp * 4;
          const red = pixels[i],
            green = pixels[i + 1],
            blue = pixels[i + 2];
          const peak = Math.max(red, green, blue);
          const refCol = Math.min(width - 1, Math.round((col * width) / fw));
          if (peak <= tolerance) {
            // Protect dark hair / black pupils / dark costumes enclosed by current frame foreground,
            // while clearing any exposed black backdrop connected to the outer border.
            if (coreMask[refRow * width + refCol] && !frameBgMask[fp]) {
              pixels[i + 3] = 255;
            } else {
              pixels[i + 3] = 0;
            }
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

  return {
    detect,
    process,
    identify,
    apply,
    portraitMatte,
    createPortraitMatte,
    diagnoseCutoutResult,
    stabilizeSequenceAlpha,
  };
}
