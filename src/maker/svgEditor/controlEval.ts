/** Evaluate one blink pulse at the end of its cycle. Safe to serialize for CDP. */
export function evaluateAutoPulseNormalized(
  timeSec: number,
  intervalSec: number,
  pulseSec: number
): number {
  if (!(intervalSec > 0) || !(pulseSec > 0)) return 0;
  const clampedPulse = Math.min(pulseSec, intervalSec);
  const cycle = ((timeSec % intervalSec) + intervalSec) % intervalSec;
  const threshold = Math.max(0, intervalSec - clampedPulse);
  if (cycle <= threshold) return 0;
  return Math.sin(((cycle - threshold) / clampedPulse) * Math.PI);
}

/** Resolve the slider, pulse and track for a frame. Safe to serialize for CDP. */
export function resolveSliderNormalizedValue({
  value,
  min,
  max,
  pulseNormalized,
  trackNormalized,
}: {
  value: number;
  min: number;
  max: number;
  pulseNormalized?: number;
  trackNormalized?: number;
}): number {
  const normalized =
    typeof trackNormalized === 'number' && Number.isFinite(trackNormalized)
      ? trackNormalized
      : Math.max(max > min ? (value - min) / (max - min) : 0, pulseNormalized ?? 0);
  return Math.max(0, Math.min(1, normalized));
}
