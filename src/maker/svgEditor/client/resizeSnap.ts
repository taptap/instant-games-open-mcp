import type { SvgCanvasGuide, SvgWorldRect } from '../model.js';

type Axis = 'x' | 'y';

interface ResizeSnapOptions {
  start: SvgWorldRect;
  rawWidth: number;
  rawHeight: number;
  corner: string;
  centered?: boolean;
  keepAspect: boolean;
  minWidth: number;
  minHeight: number;
  maxWidth: number;
  maxHeight: number;
  threshold: number;
}

export function alignmentAnchors(position: number, size: number) {
  return [position, position + size / 2, position + size];
}

export function closestAlignment(
  moving: readonly number[],
  targets: readonly number[],
  threshold: number
) {
  let distance = threshold;
  let best: { position: number; delta: number } | undefined;
  for (const position of targets) {
    for (const anchor of moving) {
      const delta = position - anchor;
      if (Math.abs(delta) > distance || (best && Math.abs(delta) === distance)) continue;
      distance = Math.abs(delta);
      best = { position, delta };
    }
  }
  return best;
}

export function snapResize(
  options: ResizeSnapOptions,
  targets: readonly SvgWorldRect[],
  rulerGuides: readonly SvgCanvasGuide[] = []
) {
  const { start, corner, rawWidth, rawHeight, centered, keepAspect, threshold } = options;
  const right = corner.includes('e');
  const bottom = corner.includes('s');
  const xFactor = (right ? 1 : -1) * (centered ? 0.5 : 1);
  const yFactor = (bottom ? 1 : -1) * (centered ? 0.5 : 1);
  const startEdgeX = start.x + (right ? start.width : 0);
  const startEdgeY = start.y + (bottom ? start.height : 0);
  const rawEdgeX = startEdgeX + (rawWidth - start.width) * xFactor;
  const rawEdgeY = startEdgeY + (rawHeight - start.height) * yFactor;
  const ratio = start.width / start.height;
  let width = rawWidth;
  let height = rawHeight;
  const guides: Partial<Record<Axis, { position: number; target?: SvgWorldRect }>> = {};
  const best = { x: Infinity, y: Infinity };

  function trySnap(axis: Axis, position: number, target?: SvgWorldRect) {
    const delta = position - (axis === 'x' ? rawEdgeX : rawEdgeY);
    if (Math.abs(delta) > threshold) return;
    let nextWidth = axis === 'x' ? rawWidth + delta / xFactor : rawWidth;
    let nextHeight = axis === 'y' ? rawHeight + delta / yFactor : rawHeight;
    if (keepAspect) {
      if (axis === 'x') nextHeight = nextWidth / ratio;
      else nextWidth = nextHeight * ratio;
    }
    if (
      nextWidth < options.minWidth - 1e-8 ||
      nextWidth > options.maxWidth + 1e-8 ||
      nextHeight < options.minHeight - 1e-8 ||
      nextHeight > options.maxHeight + 1e-8
    ) {
      return;
    }
    const distance = Math.max(
      Math.abs((nextWidth - rawWidth) * xFactor),
      Math.abs((nextHeight - rawHeight) * yFactor)
    );
    if (distance > threshold || distance >= best[axis]) return;
    if (keepAspect) {
      width = nextWidth;
      height = nextHeight;
      best.x = best.y = distance;
      delete guides.x;
      delete guides.y;
    } else if (axis === 'x') {
      width = nextWidth;
    } else {
      height = nextHeight;
    }
    best[axis] = distance;
    guides[axis] = { position, ...(target ? { target } : {}) };
  }

  for (const guide of rulerGuides) trySnap(guide.axis, guide.position);
  for (const target of targets) {
    for (const x of alignmentAnchors(target.x, target.width)) trySnap('x', x, target);
    for (const y of alignmentAnchors(target.y, target.height)) trySnap('y', y, target);
  }

  return {
    x: start.x + (start.width - width) * (centered ? 0.5 : right ? 0 : 1),
    y: start.y + (start.height - height) * (centered ? 0.5 : bottom ? 0 : 1),
    width,
    height,
    guides,
  };
}
