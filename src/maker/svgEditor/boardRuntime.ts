import type { SvgAssetSpec } from './controls.js';
import type { SvgArtboardNode } from './model.js';
import type { NodeQaState } from './client/editorState.js';
import type { ControlValues } from './client/controlState.js';
import {
  activeBoardBindings,
  applyBoardControls,
  applyBoardDeclarativePose,
  buildArtboardRuntime,
  queryByOrigId,
  restoreBaselineTransforms,
  syncControlValues,
} from './boardControls.js';
import { createTrackRuntimeAdapter } from './boardTracks.js';
import {
  resolveActiveAnimationTimeline,
  type SvgAnimationLoopMode,
  type SvgTimelineTrack,
} from './tracksContract.js';
import { declaredMotionDuration, nativeMotionDuration } from './animationDuration.js';

export { createTrackRuntimeAdapter } from './boardTracks.js';
export const SVG_BOARD_RUNTIME_PATH = '/api/maker/svg/runtime/svg-board-runtime.js';

export interface TimelineSegment {
  id: string;
  label: string;
  startMs: number;
  endMs: number;
  loop?: boolean;
  nextSegmentId?: string;
}

export function captureCssAnimations(svg: SVGSVGElement): Animation[] {
  return svg.getAnimations?.({ subtree: true }) ?? [];
}

export function resolveTimelineSegments(segments?: TimelineSegment[]): TimelineSegment[] {
  return (
    segments?.filter((segment) => segment.startMs >= 0 && segment.endMs > segment.startMs) ?? []
  );
}

export function resolveSegment(segments: readonly TimelineSegment[], id?: string) {
  return segments.find((segment) => segment.id === id);
}

export function resolveDurationMs(
  svg: SVGSVGElement,
  animations: readonly Animation[],
  options: {
    durationMs?: number;
    tracks?: SvgTimelineTrack[];
    segments?: TimelineSegment[];
    declaredDuration?: number;
    fallback?: number;
  }
): number {
  let trackEnd = 0;
  for (const track of options.tracks ?? []) {
    for (const key of track.keys) {
      if (Number.isFinite(key.atMs)) trackEnd = Math.max(trackEnd, key.atMs);
    }
  }
  const inferred = Math.max(options.declaredDuration ?? 0, nativeMotionDuration(svg, animations));
  return Math.max(
    options.durationMs || inferred || trackEnd || options.fallback || 0,
    trackEnd,
    ...(options.segments ?? []).map(({ endMs }) => endMs)
  );
}

export function resolveLoopMode(
  svg: SVGSVGElement,
  animations: readonly Animation[],
  options: {
    mode?: SvgAnimationLoopMode;
    tracks?: SvgTimelineTrack[];
    declaredOnly?: boolean;
  }
): SvgAnimationLoopMode {
  if (options.mode) return options.mode;
  return options.tracks?.length ||
    options.declaredOnly ||
    animations.some(
      (animation) => animation.effect?.getComputedTiming()?.iterations === Infinity
    ) ||
    Array.from(svg.querySelectorAll('animate, animateTransform, animateMotion, set')).some(
      (element) => element.getAttribute('repeatCount') === 'indefinite'
    )
    ? 'loop'
    : 'once';
}

/** One clock step. Once and hold both settle on the terminal pose in the native editor. */
export function advanceTime(
  time: number,
  start: number,
  end: number,
  mode: SvgAnimationLoopMode,
  reverse = false
) {
  if (end <= start) return { time: start, ended: true };
  if (reverse ? time > start : time < end) return { time, ended: false };
  if (mode === 'loop') {
    const length = end - start;
    const remainder = (((time - start) % length) + length) % length;
    return { time: reverse && remainder === 0 ? end : start + remainder, ended: false };
  }
  return { time: reverse ? start : end, ended: true };
}

/** Mount an inline SVG from a trusted Maker svg-response (format: runtime). */
export function mountBoard(
  host: HTMLElement,
  svgMarkup: string,
  spec: SvgAssetSpec | null,
  options: { nodeId: string; animationId?: string; controls?: ControlValues }
) {
  const doc = host.ownerDocument;
  const parsed = new DOMParser().parseFromString(svgMarkup, 'image/svg+xml');
  if (
    parsed.documentElement.localName !== 'svg' ||
    parsed.documentElement.namespaceURI !== 'http://www.w3.org/2000/svg'
  )
    throw new Error('Invalid board SVG');
  const svg = doc.importNode(parsed.documentElement, true) as unknown as SVGSVGElement;
  const shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
  const style = doc.createElement('style');
  style.textContent = ':host > svg { display:block; width:100%; height:100%; overflow:visible }';
  shadow.replaceChildren(style, svg);
  const node = { id: options.nodeId, spec: spec ?? undefined } as SvgArtboardNode;
  const state = {
    values: { ...options.controls },
    hiddenLayers: new Set(),
    shownLayers: new Set(),
  } as NodeQaState;
  const runtime = buildArtboardRuntime(svg, node);
  let time = 0;
  let active = resolveActiveAnimationTimeline(spec ?? undefined, options.animationId);
  let trackOverrides: Record<string, number> = {};
  let adapter: ReturnType<typeof createTrackRuntimeAdapter>;
  let disposed = false;
  const nativeAnimations = captureCssAnimations(svg);
  const declaredDuration = declaredMotionDuration(spec ?? undefined);
  let segments: TimelineSegment[] = [];
  let segment: TimelineSegment | undefined;
  let durationMs = 0;
  let mode: SvgAnimationLoopMode = 'once';
  let playing = false;
  const range = () => ({ start: segment?.startMs ?? 0, end: segment?.endMs ?? durationMs });
  for (const animation of nativeAnimations) animation.pause();
  svg.pauseAnimations?.();
  const resolveTarget = (root: Element, id: string) =>
    queryByOrigId(root, id) ??
    Array.from(root.querySelectorAll('[id]')).find((el) => el.id === id) ??
    null;
  const apply = (pulse?: Record<string, number>) => {
    applyBoardControls(node, runtime, state, pulse, { trackOverrides });
    adapter?.invalidateCache();
    adapter?.applyAt(time);
  };
  const sample = (timeMs: number) => {
    if (disposed || !Number.isFinite(timeMs)) return;
    time = Math.max(0, Math.min(durationMs, timeMs));
    for (const animation of nativeAnimations) animation.currentTime = time;
    svg.setCurrentTime?.(time / 1000);
    syncControlValues(node, state);
    applyBoardDeclarativePose(
      node,
      runtime,
      activeBoardBindings(node, state, runtime),
      time / 1000,
      apply
    );
  };
  const selectAnimation = (id?: string) => {
    if (disposed || (id && !spec?.timeline?.animations?.some((clip) => clip.id === id)))
      return false;
    adapter?.dispose();
    restoreBaselineTransforms(runtime);
    trackOverrides = {};
    active = resolveActiveAnimationTimeline(spec ?? undefined, id);
    state.values = { ...options.controls, ...active.activeClip?.controlOverrides };
    adapter = createTrackRuntimeAdapter(svg, node, {
      animationId: active.activeAnimationId,
      resolveTarget,
      onAffineClipOverrides: (values) => {
        trackOverrides = values;
        applyBoardControls(node, runtime, state, undefined, { trackOverrides });
      },
    });
    const timeline = active.timelineSpec;
    segments = resolveTimelineSegments(timeline?.segments);
    segment = resolveSegment(segments, timeline?.defaultSegmentId);
    durationMs = resolveDurationMs(svg, nativeAnimations, {
      ...timeline,
      segments,
      declaredDuration,
    });
    mode = resolveLoopMode(svg, nativeAnimations, {
      mode: active.loopMode,
      tracks: timeline?.tracks,
      declaredOnly:
        !timeline?.durationMs &&
        !nativeAnimations.length &&
        !svg.querySelectorAll('animate, animateTransform, animateMotion, set').length &&
        declaredDuration > 0,
    });
    sample(range().start);
    return true;
  };
  selectAnimation(options.animationId);
  return {
    svg,
    seek(timeMs: number) {
      if (!Number.isFinite(timeMs)) return;
      playing = false;
      sample(timeMs);
    },
    play(speed = 1) {
      const { start, end } = range();
      if (disposed || end <= start) return;
      if (speed < 0 ? time <= start || time > end : time < start || time >= end)
        sample(speed < 0 ? end : start);
      playing = true;
    },
    pause() {
      playing = false;
    },
    advance(elapsedMs: number, speed = 1) {
      if (!playing || !Number.isFinite(elapsedMs) || !Number.isFinite(speed) || speed === 0) return;
      const { start, end } = range();
      const next = advanceTime(
        time + Math.max(0, elapsedMs) * speed,
        start,
        end,
        segment ? (segment.loop ? 'loop' : 'once') : mode,
        speed < 0
      );
      const chained =
        next.ended && speed > 0 && segment?.nextSegmentId !== segment?.id
          ? resolveSegment(segments, segment?.nextSegmentId)
          : undefined;
      if (chained) {
        segment = chained;
        sample(chained.startMs);
      } else {
        playing = !next.ended;
        sample(next.time);
      }
    },
    selectSegment(id?: string) {
      const next = resolveSegment(segments, id);
      if (id !== undefined && !next) return false;
      segment = next;
      sample(range().start);
      return true;
    },
    get segments(): readonly TimelineSegment[] {
      return segments;
    },
    get segmentId() {
      return segment?.id;
    },
    get time() {
      return time;
    },
    get playing() {
      return playing;
    },
    selectAnimation,
    get animationId() {
      return active.activeAnimationId;
    },
    get durationMs() {
      return durationMs;
    },
    setControls(values: ControlValues) {
      Object.assign(state.values, values);
      sample(time);
    },
    dispose() {
      playing = false;
      disposed = true;
      adapter?.dispose();
      if (svg.parentNode === shadow) shadow.replaceChildren();
    },
  };
}
