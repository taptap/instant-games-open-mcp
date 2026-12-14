import type { SvgAssetSpec } from './controls.js';

export function declaredMotionDuration(spec?: SvgAssetSpec): number {
  const timeline = spec?.timeline;
  const segmentEnd = Math.max(0, ...(timeline?.segments ?? []).map((segment) => segment.endMs));
  let cycle = 0;
  for (const control of spec?.controls ?? []) {
    if (control.type !== 'toggle' || !control.defaultValue) continue;
    for (const binding of control.bindings) {
      if (binding.kind === 'pivot-sway')
        cycle = Math.max(cycle, (2000 * Math.PI) / Math.abs(binding.speed || 2.4));
      if (binding.kind === 'auto-pulse')
        cycle = Math.max(cycle, (binding.intervalSec ?? 3.4) * 1000);
    }
  }
  return Math.max(timeline?.durationMs ?? 0, segmentEnd, cycle);
}

/** Also runs in the isolated SVG renderer. Keep the clock parser local to this function. */
export function nativeMotionDuration(svg: SVGSVGElement, animations: readonly Animation[]): number {
  function clock(value: string): number | undefined {
    const text = value.trim();
    const match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(ms|s|min|h)?$/.exec(text);
    if (match) {
      const multiplier =
        match[2] === 'ms' ? 1 : match[2] === 'min' ? 60_000 : match[2] === 'h' ? 3_600_000 : 1000;
      return Number(match[1]) * multiplier;
    }
    if (/^\d+:\d{2}(?::\d{2})?(?:\.\d+)?$/.test(text)) {
      return text.split(':').reduce((seconds, part) => seconds * 60 + Number(part), 0) * 1000;
    }
    return undefined;
  }
  let duration = 0;
  for (const animation of animations) {
    const timing = animation.effect?.getComputedTiming();
    if (!timing) continue;
    const end = Number(timing.endTime);
    const oneCycle = Number(timing.duration) + (Number(timing.delay) || 0);
    const length = Number.isFinite(end) ? end : oneCycle;
    if (Number.isFinite(length)) duration = Math.max(duration, length);
  }
  for (const element of Array.from(
    svg.querySelectorAll('animate,animateTransform,animateMotion,set')
  )) {
    const begin = (element.getAttribute('begin') ?? '0')
      .split(';')
      .map(clock)
      .reduce<number | undefined>(
        (first, time) => (time === undefined ? first : Math.min(first ?? time, time)),
        undefined
      );
    if (begin === undefined) continue;
    const simple = clock(element.getAttribute('dur') ?? '');
    const repetitions = Number(element.getAttribute('repeatCount'));
    const total =
      simple === undefined
        ? Infinity
        : simple * (repetitions > 0 && Number.isFinite(repetitions) ? repetitions : 1);
    const repeatDuration = clock(element.getAttribute('repeatDur') ?? '');
    const explicitEnd = clock(element.getAttribute('end') ?? '');
    const length = Math.min(
      total,
      repeatDuration ?? Infinity,
      explicitEnd === undefined ? Infinity : explicitEnd - begin
    );
    if (Number.isFinite(length)) duration = Math.max(duration, begin + Math.max(0, length));
  }
  return duration;
}
