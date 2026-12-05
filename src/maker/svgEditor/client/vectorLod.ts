import type { SvgArtboardNode, SvgWorldRect } from '../model.js';

export type ArtboardLodTier = 'culled' | 'cold-img' | 'hot-live';

export const MAX_HOT_ARTBOARDS = 3;
export const GLOBAL_MOTION_HOT_CAP = 12;
export const VIEWPORT_OVERSCAN_PX = 360;

export interface LodPlanInput {
  nodes: readonly Pick<SvgArtboardNode, 'id' | 'x' | 'y' | 'width' | 'height'>[];
  viewportWorld: SvgWorldRect | null;
  selectedIds: ReadonlySet<string>;
  hoveredId?: string;
  editingAssemblyId?: string | null;
  hotLruIds: readonly string[];
  globalMotion?: boolean;
}

export interface LodPlanResult {
  tiers: Map<string, ArtboardLodTier>;
  nextHotLruIds: string[];
  visibleCount: number;
  hotCount: number;
  culledCount: number;
}

export function rectsIntersect(a: SvgWorldRect, b: SvgWorldRect): boolean {
  return (
    a.x + a.width >= b.x && b.x + b.width >= a.x && a.y + a.height >= b.y && b.y + b.height >= a.y
  );
}

/**
 * Pure 3-tier LOD planner:
 * - Preserves strict document order while classifying every artboard into:
 *   1. `culled`: outside viewport + overscan -> 0 internal DOM nodes
 *   2. `cold-img`: inside viewport, rendered as a single crisp vector Blob `<img>` -> 1 DOM node
 *   3. `hot-live`: active/selected/hovered artboards (capped at MAX_HOT_ARTBOARDS = 3 via LRU) -> full ShadowRoot `<svg>`
 */
export function computeArtboardLodPlan(input: LodPlanInput): LodPlanResult {
  const {
    nodes,
    viewportWorld,
    selectedIds,
    hoveredId,
    editingAssemblyId,
    hotLruIds,
    globalMotion,
  } = input;

  const validIds = new Set(nodes.map((n) => n.id));
  const inViewport = new Set<string>();
  for (const node of nodes) {
    if (!viewportWorld || rectsIntersect(node, viewportWorld)) {
      inViewport.add(node.id);
    }
  }
  if (editingAssemblyId && validIds.has(editingAssemblyId)) {
    inViewport.add(editingAssemblyId);
  }

  // Build prioritized candidate list for hot-live ShadowRoot promotion
  const cap = globalMotion ? GLOBAL_MOTION_HOT_CAP : MAX_HOT_ARTBOARDS;
  const prioritized: string[] = [];
  const pushUnique = (id: string | undefined | null) => {
    if (!id || !validIds.has(id) || prioritized.includes(id)) return;
    prioritized.push(id);
  };

  pushUnique(editingAssemblyId);
  if (hoveredId && inViewport.has(hoveredId)) {
    pushUnique(hoveredId);
  }
  // Selected artboards (most recently touched in LRU first, then remaining selected)
  const recentSelected = [...hotLruIds].reverse().filter((id) => selectedIds.has(id));
  for (const id of recentSelected) {
    if (inViewport.has(id) || selectedIds.size <= cap) pushUnique(id);
  }
  for (const id of selectedIds) {
    if (inViewport.has(id) || selectedIds.size <= cap) pushUnique(id);
  }
  if (globalMotion) {
    for (const node of nodes) {
      if (inViewport.has(node.id)) pushUnique(node.id);
    }
  }

  const hotSet = new Set(prioritized.slice(0, cap));
  const nextHotLruIds = [
    ...hotLruIds.filter((id) => hotSet.has(id)),
    ...Array.from(hotSet).filter((id) => !hotLruIds.includes(id)),
  ];

  const tiers = new Map<string, ArtboardLodTier>();
  let visibleCount = 0;
  let hotCount = 0;
  let culledCount = 0;

  for (const node of nodes) {
    if (hotSet.has(node.id)) {
      tiers.set(node.id, 'hot-live');
      hotCount += 1;
      visibleCount += 1;
    } else if (inViewport.has(node.id)) {
      tiers.set(node.id, 'cold-img');
      visibleCount += 1;
    } else {
      tiers.set(node.id, 'culled');
      culledCount += 1;
    }
  }

  return {
    tiers,
    nextHotLruIds,
    visibleCount,
    hotCount,
    culledCount,
  };
}

/**
 * Injects a pause rule into raw/inline SVG markup for Tier-1 cold vector `<img>` blobs
 * so animated SVGs rest cleanly on their cover frame with zero CPU tick while remaining 100% vector-sharp.
 */
export function buildPausedVectorSvgMarkup(svgMarkup: string): string {
  const pauseTag = '<style>*,*::before,*::after{animation-play-state:paused!important}</style>';
  const openTagMatch = svgMarkup.match(/<svg\b[^>]*>/i);
  if (!openTagMatch || openTagMatch.index === undefined) return svgMarkup;
  const insertPos = openTagMatch.index + openTagMatch[0].length;
  return svgMarkup.slice(0, insertPos) + pauseTag + svgMarkup.slice(insertPos);
}

const vectorBlobPool = new Map<string, { sig: string; url: string }>();

export function getOrCreateVectorBlobUrl(nodeId: string, sig: string, svgMarkup: string): string {
  const existing = vectorBlobPool.get(nodeId);
  if (existing && existing.sig === sig) return existing.url;
  if (existing && typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(existing.url);
  }
  const paused = buildPausedVectorSvgMarkup(svgMarkup);
  const blob = new Blob([paused], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  vectorBlobPool.set(nodeId, { sig, url });
  return url;
}

export function releaseVectorBlobUrl(nodeId: string) {
  const existing = vectorBlobPool.get(nodeId);
  if (!existing) return;
  if (typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(existing.url);
  }
  vectorBlobPool.delete(nodeId);
}

export function clearVectorBlobPool() {
  if (typeof URL.revokeObjectURL === 'function') {
    for (const entry of vectorBlobPool.values()) {
      URL.revokeObjectURL(entry.url);
    }
  }
  vectorBlobPool.clear();
}
