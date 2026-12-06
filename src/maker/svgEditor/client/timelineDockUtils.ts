import type { TrackEase } from '../tracksContract.js';

export const EASE_OPTIONS: ReadonlyArray<{ value: string; label: string; ease: TrackEase }> = [
  { value: 'linear', label: '线性 linear', ease: 'linear' },
  { value: 'ease-out', label: '缓出 ease-out', ease: { cubicBezier: [0, 0, 0.2, 1] } },
  { value: 'ease-in', label: '缓入 ease-in', ease: { cubicBezier: [0.4, 0, 1, 1] } },
  { value: 'ease-in-out', label: '缓入缓出', ease: { cubicBezier: [0.4, 0, 0.2, 1] } },
  { value: 'hold', label: '阶跃 hold', ease: 'hold' },
];

function cubicMatches(
  a: readonly [number, number, number, number],
  b: readonly [number, number, number, number]
): boolean {
  return (
    Math.abs(a[0] - b[0]) < 1e-3 &&
    Math.abs(a[1] - b[1]) < 1e-3 &&
    Math.abs(a[2] - b[2]) < 1e-3 &&
    Math.abs(a[3] - b[3]) < 1e-3
  );
}

export function easeToSelectValue(ease: TrackEase | undefined): string {
  if (!ease || ease === 'linear') return 'linear';
  if (ease === 'hold') return 'hold';
  for (const opt of EASE_OPTIONS) {
    if (typeof opt.ease === 'object' && cubicMatches(ease.cubicBezier, opt.ease.cubicBezier)) {
      return opt.value;
    }
  }
  return 'custom';
}

export function selectValueToTrackEase(value: string): TrackEase | null {
  const found = EASE_OPTIONS.find((opt) => opt.value === value);
  if (!found) return null;
  return typeof found.ease === 'object'
    ? { cubicBezier: [...found.ease.cubicBezier] as [number, number, number, number] }
    : found.ease;
}

export function formatEaseShort(ease: TrackEase | undefined): string {
  if (!ease || ease === 'linear') return 'linear';
  if (ease === 'hold') return 'hold';
  const preset = easeToSelectValue(ease);
  if (preset !== 'custom') return preset;
  return `bezier(${ease.cubicBezier.map((n) => Math.round(n * 100) / 100).join(',')})`;
}

export function chooseRulerStepMs(durationMs: number, timelineWidthPx: number): number {
  const safeDur = Math.max(1, Number.isFinite(durationMs) ? durationMs : 1000);
  const safeWidth = Math.max(240, Number.isFinite(timelineWidthPx) ? timelineWidthPx : 640);
  const pxPerMs = safeWidth / safeDur;
  const minMs = Math.max(10, 72 / Math.max(1e-9, pxPerMs));
  const mag = 10 ** Math.floor(Math.log10(minMs));
  for (const factor of [1, 2, 2.5, 5, 10]) {
    const candidate = Math.round(factor * mag);
    if (candidate >= minMs) return candidate;
  }
  return Math.ceil(minMs);
}

export function formatRulerTick(ms: number, stepMs: number): string {
  if (stepMs >= 60_000) {
    const mins = ms / 60_000;
    return `${Number.isInteger(mins) ? mins : mins.toFixed(1)}m`;
  }
  if (stepMs >= 10_000) {
    const secs = ms / 1000;
    return `${Number.isInteger(secs) ? secs : secs.toFixed(1)}s`;
  }
  return `${Math.round(ms)}ms`;
}
