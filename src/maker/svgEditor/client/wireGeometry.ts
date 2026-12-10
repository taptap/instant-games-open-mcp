import type { SvgCanvasEdge, SvgEdgeSide, SvgWorldRect } from '../model.js';

export interface WirePoint {
  x: number;
  y: number;
}

export interface ComputedWireCurve {
  p0: WirePoint;
  cp1: WirePoint;
  cp2: WirePoint;
  p1: WirePoint;
  mid: WirePoint;
  d: string;
  arrowPoints: string;
  fromSide: SvgEdgeSide;
  toSide: SvgEdgeSide;
}

const SIDE_VECTORS: Record<SvgEdgeSide, [number, number]> = {
  left: [-1, 0],
  right: [1, 0],
  top: [0, -1],
  bottom: [0, 1],
};

/**
 * Anchors strictly to the content frame rect `{ x, y, width, height }`
 * (artboard titles sit outside above `y`, so `x..x+width, y..y+height` is the pure content frame).
 */
export function computeFrameSideAnchor(box: SvgWorldRect, side: SvgEdgeSide): WirePoint {
  switch (side) {
    case 'left':
      return { x: box.x, y: box.y + box.height / 2 };
    case 'right':
      return { x: box.x + box.width, y: box.y + box.height / 2 };
    case 'top':
      return { x: box.x + box.width / 2, y: box.y };
    case 'bottom':
      return { x: box.x + box.width / 2, y: box.y + box.height };
  }
}

export function oppositeEdgeSide(side: SvgEdgeSide): SvgEdgeSide {
  switch (side) {
    case 'left':
      return 'right';
    case 'right':
      return 'left';
    case 'top':
      return 'bottom';
    case 'bottom':
      return 'top';
  }
}

function distanceToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function pickNearestEdgeSide(box: SvgWorldRect, point: WirePoint): SvgEdgeSide {
  const x0 = box.x;
  const y0 = box.y;
  const x1 = box.x + box.width;
  const y1 = box.y + box.height;
  const candidates: Array<{ side: SvgEdgeSide; dist: number }> = [
    { side: 'top', dist: distanceToSegment(point.x, point.y, x0, y0, x1, y0) },
    { side: 'right', dist: distanceToSegment(point.x, point.y, x1, y0, x1, y1) },
    { side: 'bottom', dist: distanceToSegment(point.x, point.y, x0, y1, x1, y1) },
    { side: 'left', dist: distanceToSegment(point.x, point.y, x0, y0, x0, y1) },
  ];
  let best = candidates[0];
  for (let i = 1; i < candidates.length; i += 1) {
    if (candidates[i].dist < best.dist) best = candidates[i];
  }
  return best.side;
}

export function pickNaturalEdgeSides(
  fromBox: SvgWorldRect,
  toBox: SvgWorldRect
): { fromSide: SvgEdgeSide; toSide: SvgEdgeSide } {
  const fromCx = fromBox.x + fromBox.width / 2;
  const fromCy = fromBox.y + fromBox.height / 2;
  const toCx = toBox.x + toBox.width / 2;
  const toCy = toBox.y + toBox.height / 2;
  const dx = toCx - fromCx;
  const dy = toCy - fromCy;

  // Use vertical ports when boxes are stacked predominantly vertically with clear gap
  const verticalGap =
    dy >= 0 ? toBox.y - (fromBox.y + fromBox.height) : fromBox.y - (toBox.y + toBox.height);
  if (verticalGap > 36 && Math.abs(dy) > Math.abs(dx) * 1.25) {
    return dy >= 0 ? { fromSide: 'bottom', toSide: 'top' } : { fromSide: 'top', toSide: 'bottom' };
  }
  return dx >= 0 ? { fromSide: 'right', toSide: 'left' } : { fromSide: 'left', toSide: 'right' };
}

function fmt(n: number): string {
  return (Math.round(n * 10) / 10).toString();
}

export function buildBezierCurveBetweenPoints(
  p0: WirePoint,
  fromSide: SvgEdgeSide,
  p1: WirePoint,
  toSide: SvgEdgeSide
): ComputedWireCurve {
  const dist = Math.hypot(p1.x - p0.x, p1.y - p0.y);
  const reach = Math.min(180, Math.max(36, dist * 0.42));
  const [fx, fy] = SIDE_VECTORS[fromSide];
  const [tx, ty] = SIDE_VECTORS[toSide];

  const cp1: WirePoint = { x: p0.x + fx * reach, y: p0.y + fy * reach };
  const cp2: WirePoint = { x: p1.x + tx * reach, y: p1.y + ty * reach };

  // Exact midpoint of cubic Bezier at t = 0.5
  const mid: WirePoint = {
    x: 0.125 * p0.x + 0.375 * cp1.x + 0.375 * cp2.x + 0.125 * p1.x,
    y: 0.125 * p0.y + 0.375 * cp1.y + 0.375 * cp2.y + 0.125 * p1.y,
  };

  // Approach tangent vector at p1 (from cp2 -> p1, fallback to p0 -> p1)
  let vx = p1.x - cp2.x;
  let vy = p1.y - cp2.y;
  if (Math.hypot(vx, vy) < 0.5) {
    vx = p1.x - p0.x;
    vy = p1.y - p0.y;
  }
  const angle = Math.atan2(vy, vx);
  const headLen = 8.5;
  const wing = 0.48;
  const ax1 = p1.x - headLen * Math.cos(angle - wing);
  const ay1 = p1.y - headLen * Math.sin(angle - wing);
  const ax2 = p1.x - headLen * Math.cos(angle + wing);
  const ay2 = p1.y - headLen * Math.sin(angle + wing);

  const d = `M ${fmt(p0.x)} ${fmt(p0.y)} C ${fmt(cp1.x)} ${fmt(cp1.y)}, ${fmt(cp2.x)} ${fmt(cp2.y)}, ${fmt(p1.x)} ${fmt(p1.y)}`;
  const arrowPoints = `${fmt(ax1)},${fmt(ay1)} ${fmt(p1.x)},${fmt(p1.y)} ${fmt(ax2)},${fmt(ay2)}`;

  return {
    p0,
    cp1,
    cp2,
    p1,
    mid,
    d,
    arrowPoints,
    fromSide,
    toSide,
  };
}

export function computeEdgeCurve(
  fromBox: SvgWorldRect,
  toBox: SvgWorldRect,
  edge?: Pick<SvgCanvasEdge, 'fromSide' | 'toSide'>
): ComputedWireCurve {
  const natural = pickNaturalEdgeSides(fromBox, toBox);
  const fromSide = edge?.fromSide ?? natural.fromSide;
  const toSide = edge?.toSide ?? natural.toSide;
  const p0 = computeFrameSideAnchor(fromBox, fromSide);
  const p1 = computeFrameSideAnchor(toBox, toSide);
  return buildBezierCurveBetweenPoints(p0, fromSide, p1, toSide);
}

/**
 * Collects all edge IDs connected (upstream or downstream) to the active selection set
 * so selecting a node softly highlights its connected flow chain.
 */
export function collectConnectedChainEdgeIds(
  edges: readonly SvgCanvasEdge[],
  selectedIds: ReadonlySet<string>
): Set<string> {
  const active = new Set<string>();
  if (selectedIds.size === 0 || edges.length === 0) return active;

  // Walk downstream & upstream along connected chain (bounded BFS to stay cycle-safe)
  const forwardVisited = new Set<string>(selectedIds);
  const backwardVisited = new Set<string>(selectedIds);
  const fQueue = Array.from(selectedIds);
  const bQueue = Array.from(selectedIds);

  while (fQueue.length > 0) {
    const cur = fQueue.shift()!;
    for (const edge of edges) {
      if (edge.fromId === cur) {
        active.add(edge.id);
        if (!forwardVisited.has(edge.toId)) {
          forwardVisited.add(edge.toId);
          fQueue.push(edge.toId);
        }
      }
    }
  }
  while (bQueue.length > 0) {
    const cur = bQueue.shift()!;
    for (const edge of edges) {
      if (edge.toId === cur) {
        active.add(edge.id);
        if (!backwardVisited.has(edge.fromId)) {
          backwardVisited.add(edge.fromId);
          bQueue.push(edge.fromId);
        }
      }
    }
  }
  return active;
}
