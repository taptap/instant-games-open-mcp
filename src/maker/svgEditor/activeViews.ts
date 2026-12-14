import { SvgStoreError } from './model.js';

const TTL_MS = 15_000;
const MAX_VIEWS = 128;
const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

export interface SvgActiveView {
  viewId: string;
  canvasId: string;
  sequence: number;
  visible: boolean;
  focused: boolean;
  selectedNodeIds: string[];
}

interface RegisteredView extends SvgActiveView {
  scope: string;
  observedAt: number;
}

export class SvgActiveViews {
  private readonly views = new Map<string, RegisteredView>();

  private expire(now: number) {
    for (const [id, view] of this.views) {
      if (now - view.observedAt >= TTL_MS) this.views.delete(id);
    }
  }

  publish(scope: string, raw: Record<string, unknown>, now = Date.now()) {
    const { viewId, canvasId, sequence, visible, focused, selectedNodeIds } = raw;
    if (
      typeof viewId !== 'string' ||
      !UUID.test(viewId) ||
      typeof canvasId !== 'string' ||
      !UUID.test(canvasId) ||
      typeof sequence !== 'number' ||
      !Number.isSafeInteger(sequence) ||
      sequence < 1 ||
      typeof visible !== 'boolean' ||
      typeof focused !== 'boolean' ||
      !Array.isArray(selectedNodeIds) ||
      selectedNodeIds.length > 240 ||
      selectedNodeIds.some((id) => typeof id !== 'string' || !UUID.test(id))
    )
      throw new SvgStoreError('无效的画布在线视图。', 400, 'INVALID_ACTIVE_VIEW');
    this.expire(now);
    const id = [scope, viewId].join('\0');
    const prior = this.views.get(id);
    if (prior && prior.sequence >= sequence) return;
    this.views.delete(id);
    this.views.set(id, {
      viewId,
      canvasId: canvasId.toLowerCase(),
      sequence,
      visible,
      focused: visible && focused,
      selectedNodeIds: [...new Set(selectedNodeIds.map((nodeId: string) => nodeId.toLowerCase()))],
      scope,
      observedAt: now,
    });
    if (this.views.size > MAX_VIEWS) this.views.delete(this.views.keys().next().value!);
  }

  resolve(scope: string, now = Date.now()) {
    this.expire(now);
    const visibleViews = [...this.views.values()].filter((view) => view.visible);
    const focusedViews = visibleViews.filter((view) => view.focused);
    const relevant = focusedViews.length ? focusedViews : visibleViews;
    const scoped = relevant.filter((view) => view.scope === scope);
    const candidates = scoped.map(({ canvasId, selectedNodeIds, observedAt, focused }) => ({
      canvasId,
      selectedNodeIds,
      observedAt,
      focused,
    }));
    if (relevant.some((view) => view.scope !== scope)) {
      return { status: 'scope-conflict' as const, candidates };
    }
    if (candidates.length === 0) return { status: 'none' as const, candidates };
    const candidate = candidates[0];
    const sameCanvas = candidates.every((view) => view.canvasId === candidate.canvasId);
    if (!sameCanvas) return { status: 'ambiguous' as const, candidates };
    const selectionKey = (ids: string[]) => [...ids].sort().join(',');
    const sameSelection = candidates.every(
      (view) => selectionKey(view.selectedNodeIds) === selectionKey(candidate.selectedNodeIds)
    );
    return {
      status: 'active' as const,
      canvasId: candidate.canvasId,
      selectedNodeIds: sameSelection ? candidate.selectedNodeIds : [],
      selectionAmbiguous: !sameSelection,
      focused: Boolean(focusedViews.length),
      observedAt: Math.max(...candidates.map((view) => view.observedAt)),
    };
  }
}
