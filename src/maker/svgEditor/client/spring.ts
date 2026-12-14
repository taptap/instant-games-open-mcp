export interface SpringFrame {
  x: number;
  v: number;
}

export const SPRING_DEFAULTS = { stiffness: 380, damping: 27 } as const;
const STEP_SECONDS = 1 / 120;
const MAX_SECONDS = 1.2;

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * 120Hz critically-damped physical spring sampler for viewport and UI motion.
 */
export function sampleSpring(
  from: number,
  to: number,
  options: { stiffness?: number; damping?: number } = {}
): { frames: SpringFrame[]; durationMs: number } {
  const stiffness = options.stiffness ?? SPRING_DEFAULTS.stiffness;
  const damping = options.damping ?? SPRING_DEFAULTS.damping;
  const span = Math.abs(to - from);
  if (span < 1e-5) {
    return { frames: [{ x: to, v: 0 }], durationMs: 0 };
  }
  const posEps = Math.min(0.12, span * 0.0015);
  const velEps = Math.min(3.5, span * 0.02);
  const frames: SpringFrame[] = [];
  let x = from;
  let v = 0;
  for (let t = 0; t < MAX_SECONDS; t += STEP_SECONDS) {
    frames.push({ x, v });
    const a = -stiffness * (x - to) - damping * v;
    v += a * STEP_SECONDS;
    x += v * STEP_SECONDS;
    if (Math.abs(x - to) < posEps && Math.abs(v) < velEps) break;
  }
  frames.push({ x: to, v: 0 });
  return { frames, durationMs: frames.length * STEP_SECONDS * 1000 };
}

export function interpolateSpringProgress(
  frames: readonly SpringFrame[],
  elapsedMs: number
): { value: number; done: boolean } {
  if (frames.length <= 1) {
    return { value: frames[0]?.x ?? 1, done: true };
  }
  const exactIndex = elapsedMs / (STEP_SECONDS * 1000);
  const idx = Math.floor(exactIndex);
  if (idx >= frames.length - 1) {
    return { value: frames[frames.length - 1].x, done: true };
  }
  const frac = exactIndex - idx;
  const a = frames[idx].x;
  const b = frames[idx + 1].x;
  return { value: a + (b - a) * frac, done: false };
}

/**
 * Adaptive wheel vs trackpad gesture classifier:
 * - Ctrl/Meta + wheel -> zoom (with 2.5x pinch boost for small pixel deltas)
 * - Shift + wheel -> horizontal pan
 * - Smooth two-finger pixel deltas -> 2D trackpad pan
 * - Notched mouse wheel (|deltaY| >= 40 integer or line/page mode) -> zoom
 */
export function createAdaptiveWheelClassifier() {
  let trackpadUntil = 0;
  return function classifyWheel(
    event: {
      deltaX: number;
      deltaY: number;
      deltaMode: number;
      ctrlKey?: boolean;
      metaKey?: boolean;
      shiftKey?: boolean;
    },
    now = Date.now()
  ): 'pan' | 'zoom' {
    if (event.ctrlKey || event.metaKey) return 'zoom';
    if (event.shiftKey || (event.deltaX !== 0 && event.deltaY === 0)) return 'pan';
    if (event.deltaMode !== 0) return 'zoom';
    const smooth =
      event.deltaX !== 0 || !Number.isInteger(event.deltaY) || Math.abs(event.deltaY) < 40;
    if (smooth || now < trackpadUntil) {
      trackpadUntil = now + 280;
      return 'pan';
    }
    return 'zoom';
  };
}

export function computeWheelZoomFactor(event: {
  deltaY: number;
  deltaMode: number;
  ctrlKey?: boolean;
  metaKey?: boolean;
}): number {
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 800 : 1;
  const isPinch =
    Boolean(event.ctrlKey || event.metaKey) && event.deltaMode === 0 && Math.abs(event.deltaY) < 50;
  return Math.exp(-event.deltaY * unit * (isPinch ? 0.0048 : 0.0018));
}

export type TabConsumeState = 'idle' | 'consumed';
export type TabReleaseReason = 'keyup' | 'blur' | 'scene-reset';

export function nextTabConsumeState(action: 'consume' | TabReleaseReason): TabConsumeState {
  return action === 'consume' ? 'consumed' : 'idle';
}
