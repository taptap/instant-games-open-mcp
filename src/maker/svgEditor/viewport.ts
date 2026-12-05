import { buildCharacterRigLinkedSway, selectCharacterRigPivotSway } from './presets.js';

const RESOURCE_CONTAINERS = 'defs, clipPath, mask, pattern, symbol, marker';

/**
 * Domain-agnostic default pivot sway selector.
 * Excludes non-renderable SVG resource subtrees and delegates optional
 * preset-specific rig heuristics to presets.ts.
 */
export function selectDefaultPivotSway<
  Driver extends { el: Element; phase: number; ampScale: number },
>(svg: SVGSVGElement, drivers: Driver[]): Driver[] {
  const available = drivers.filter(({ el }) => !el.closest(RESOURCE_CONTAINERS));
  const presetSelection = selectCharacterRigPivotSway(svg, available);
  return presetSelection !== undefined ? presetSelection : available;
}

/**
 * Domain-agnostic linked pivot sway entry point; delegates optional
 * character-rig preset linking to presets.ts.
 */
export function buildLinkedPivotSway<Driver extends { el: Element; px: number; py: number }>(
  svg: SVGSVGElement,
  drivers: Driver[]
) {
  return buildCharacterRigLinkedSway(svg, drivers);
}
