import { validateUiBboxStructure } from '../features/uiBbox.js';
import type { UiBboxDocument } from '../contracts/ui.js';

export interface CutBinding {
  elementId: string;
  state: string;
  path: string;
  width: number;
  height: number;
}
export interface CutProgress {
  phase: string;
  revision?: number | string;
  bbox?: UiBboxDocument;
  bindings: CutBinding[];
  artifacts: { key: string; path: string; title?: string }[];
  batches: {
    slots: { elementId: string; state: string }[];
    result?: { path: string };
    label?: string;
  }[];
  design: { path: string };
  error?: string;
}
export interface CutView {
  progress: CutProgress;
  ready: Set<string>;
  previews: Map<string, CutBinding>;
}
export function readCutProgress(raw: any, name: string, source: string): CutProgress {
  if (
    raw?.version !== 1 ||
    raw.name !== name ||
    raw.design?.path !== source ||
    !Array.isArray(raw.artifacts)
  )
    throw new Error('UI 切分进度格式或原稿不匹配。');
  const list = (items: any, max: number) => {
    if (items === undefined) return [];
    if (!Array.isArray(items) || items.length > max) throw new Error('UI 切分清单超限或格式无效。');
    return items;
  };
  const path = (p: unknown, allowSource = false) => {
    if (
      typeof p !== 'string' ||
      !/^assets\/image\/.+\.(png|jpe?g|webp)$/i.test(p) ||
      /[\\?#%:]/.test(p) ||
      p.split('/').some((x) => !x || x === '.' || x === '..') ||
      (!(allowSource && p === source) && !p.startsWith('assets/image/ui-split/' + name + '/'))
    )
      throw new Error('UI 切分产物路径无效。');
    return p;
  };
  const artifacts = list(raw.artifacts, 500).map((a) => ({
    key: a.key,
    path: path(a.path, true),
    title: a.title,
  }));
  if (artifacts.some((a) => typeof a.key !== 'string')) throw new Error('UI 切分产物路径无效。');
  const batches = list(raw.batches, 100).map((b) => ({
    label: typeof b.label === 'string' ? b.label : undefined,
    slots: list(b.slots, 500).filter(
      (s) => s && !s.reserve && typeof s.elementId === 'string' && typeof s.state === 'string'
    ),
    result: b.result?.path ? { path: path(b.result.path) } : undefined,
  }));
  const bindings = list(raw.bindings, 1000).map((b) => {
    if (
      !/^E[0-9]{3,}$/.test(b.elementId) ||
      !['normal', 'pressed'].includes(b.state) ||
      ![b.width, b.height].every((n) => Number.isInteger(n) && n > 0 && n <= 16384)
    )
      throw new Error('UI 切分绑定无效。');
    return { ...b, path: path(b.path) };
  });
  let bbox: UiBboxDocument | undefined;
  if (raw.bbox) {
    if (raw.bbox.design?.path !== source) throw new Error('UI 切分原稿不匹配。');
    path(raw.bbox.cutSource?.path, true);
    bbox = validateUiBboxStructure(raw.bbox);
  }
  return {
    phase: raw.phase,
    revision: raw.revision,
    design: { path: path(source, true) },
    artifacts,
    batches,
    bindings,
    bbox,
    error: raw.error ? String(raw.error) : undefined,
  };
}
export function uiSplitVacancy(
  nodes: { x: number; y: number; width: number; height: number }[],
  source: { x: number; y: number; width: number },
  w: number,
  h: number
) {
  const x = source.x + source.width + 64;
  let y = source.y;
  for (const n of nodes.slice().sort((a, b) => a.y - b.y)) {
    if (n.x < x + w + 32 && n.x + n.width + 32 > x && n.y < y + h + 32 && n.y + n.height + 32 > y)
      y = n.y + n.height + 32;
  }
  return { x, y };
}

export function uiSplitArrivals(
  cache: Map<string, Set<string>>,
  task: { name: string; sourcePath: string },
  role: string | undefined,
  view?: CutView
) {
  const key = JSON.stringify([task.name, task.sourcePath, role]);
  const seen = cache.get(key) || new Set<string>();
  const arrivals = new Set<string>();
  for (const binding of view?.previews.values() || []) {
    if (!seen.has(binding.path) && view?.progress.phase === 'separate') arrivals.add(binding.path);
    seen.add(binding.path);
  }
  cache.set(key, seen);
  return arrivals;
}

export function uiSplitGridSize(count: number) {
  const columns = count > 9 ? 4 : 3;
  const visibleCount = count > 16 ? 15 : count;
  const rows = Math.max(1, Math.ceil((visibleCount + Number(visibleCount < count)) / columns));
  return { columns, rows, visibleCount };
}

/** Rank folded running cards by the newest readable batch, then by the active queue. */
export function uiSplitGridRank(
  ready: boolean,
  batch: number,
  current: number | undefined,
  total: number
) {
  if (ready) return total - batch;
  return total + (batch === current ? 2 : 3);
}
