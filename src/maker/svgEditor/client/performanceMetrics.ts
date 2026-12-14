type Outcome = 'done' | 'failed' | 'cancelled';
export type EndPerformanceSpan = (outcome?: Outcome, target?: string) => void;

export interface FrameSample {
  fps: number;
  p95: number;
  worst: number;
}

interface Measurement {
  target: string;
  activity: string;
  ms: number;
  peak: number;
  count: number;
  outcome: Outcome;
  endedAtMs: number;
}

const measurements = new Map<string, Measurement>();
const slowMeasurements: Array<
  Pick<Measurement, 'activity' | 'target' | 'ms' | 'outcome' | 'endedAtMs'>
> = [];
const iframeHistory: Array<{ title: string; sample: FrameSample; receivedAt: number }> = [];
const listeners = new Set<(enabled: boolean) => void>();
let enabled = false;
let generation = 0;
let iframeSample: { title: string; sample: FrameSample; receivedAt: number } | undefined;

export function summarizeCanvasFrames(intervals: number[]): FrameSample | undefined {
  if (!intervals.length) return;
  const ordered = [...intervals].sort((a, b) => a - b);
  const total = ordered.reduce((sum, interval) => sum + interval, 0);
  if (total <= 0) return;
  return {
    fps: (1000 * ordered.length) / total,
    p95: ordered[Math.ceil(ordered.length * 0.95) - 1],
    worst: ordered[ordered.length - 1],
  };
}

export function isCanvasPerformanceEnabled() {
  return enabled;
}

export function setCanvasPerformanceEnabled(next: boolean) {
  if (next === enabled) return;
  enabled = next;
  clearCanvasPerformance();
  for (const listener of listeners) listener(next);
}

export function onCanvasPerformanceToggle(listener: (enabled: boolean) => void) {
  listeners.add(listener);
}

export function recordCanvasPerformance(
  activity: string,
  target: string,
  ms: number,
  outcome: Outcome = 'done',
  endedAtMs = performance.now()
) {
  if (!enabled || !Number.isFinite(ms) || ms < 0) return;
  const key = activity + '\0' + target;
  const prior = measurements.get(key);
  measurements.delete(key);
  measurements.set(key, {
    target,
    activity,
    ms,
    outcome,
    peak: Math.max(prior?.peak ?? 0, ms),
    count: (prior?.count ?? 0) + 1,
    endedAtMs,
  });
  if (measurements.size > 48) measurements.delete(measurements.keys().next().value!);
  if (ms >= 16 || outcome === 'failed') {
    slowMeasurements.push({ activity, target, ms, outcome, endedAtMs });
    if (slowMeasurements.length > 96) slowMeasurements.shift();
  }
}

export function beginCanvasPerformance(
  activity: string,
  target = ''
): EndPerformanceSpan | undefined {
  if (!enabled) return;
  const start = performance.now();
  const epoch = generation;
  let finished = false;
  return (outcome = 'done', label = target) => {
    if (finished || epoch !== generation) return;
    finished = true;
    const end = performance.now();
    recordCanvasPerformance(activity, label, end - start, outcome, end);
  };
}

export function clearCanvasPerformance() {
  generation += 1;
  measurements.clear();
  slowMeasurements.length = 0;
  iframeHistory.length = 0;
  iframeSample = undefined;
}

export function setIframePerformanceSample(title: string, sample?: FrameSample) {
  iframeSample = enabled && sample ? { title, sample, receivedAt: performance.now() } : undefined;
  if (iframeSample) {
    iframeHistory.push(iframeSample);
    if (iframeHistory.length > 48) iframeHistory.shift();
  }
}

export function getCanvasPerformance() {
  return {
    measurements: Array.from(measurements.values()).reverse(),
    iframe:
      iframeSample && performance.now() - iframeSample.receivedAt < 2200 ? iframeSample : undefined,
  };
}

export function getCanvasPerformanceHistory() {
  return { slowMeasurements, iframeHistory };
}
