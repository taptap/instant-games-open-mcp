import type { SvgControlSpec } from '../controls.js';

export type ControlValues = Record<string, string | boolean | number>;

export function pulseWeight(elapsedMs: number, durationMs = 320) {
  if (elapsedMs < 0 || elapsedMs >= durationMs) return 0;
  return Math.sin((elapsedMs / durationMs) * Math.PI);
}

export function resetControls(values: ControlValues, controls: SvgControlSpec[], zero = false) {
  for (const control of controls) {
    if (control.type === 'action') continue;
    values[control.id] =
      zero && control.type === 'slider' && control.min <= 0 && control.max >= 0
        ? 0
        : control.defaultValue;
  }
}

export function toggleControl(values: ControlValues, id: string, fallback: boolean) {
  const current = values[id];
  return (values[id] = !(typeof current === 'boolean' ? current : fallback));
}

export interface LayerVisibilitySets {
  hiddenLayers: Set<string>;
  shownLayers: Set<string>;
  soloLayerId: string | null;
  values: ControlValues;
}

export function isLayerHiddenState(input: {
  key: string;
  origId?: string;
  sourceHidden: boolean;
  liveDisplayNone: boolean;
  hiddenLayers: ReadonlySet<string>;
  shownLayers: ReadonlySet<string>;
}): boolean {
  if (
    input.hiddenLayers.has(input.key) ||
    Boolean(input.origId && input.hiddenLayers.has(input.origId))
  ) {
    return true;
  }
  if (
    input.shownLayers.has(input.key) ||
    Boolean(input.origId && input.shownLayers.has(input.origId))
  ) {
    return false;
  }
  return input.liveDisplayNone || input.sourceHidden;
}

export function flipLayerVisibility(
  state: LayerVisibilitySets,
  input: {
    key: string;
    origId?: string;
    ancestorKeys?: readonly string[];
    currentlyHidden: boolean;
    controls?: SvgControlSpec[];
  }
): boolean {
  state.soloLayerId = null;
  const nextVisible = input.currentlyHidden;
  if (nextVisible) {
    state.hiddenLayers.delete(input.key);
    if (input.origId) state.hiddenLayers.delete(input.origId);
    state.shownLayers.add(input.key);
    if (input.origId) state.shownLayers.add(input.origId);
    for (const anc of input.ancestorKeys ?? []) {
      state.hiddenLayers.delete(anc);
    }
  } else {
    state.shownLayers.delete(input.key);
    if (input.origId) state.shownLayers.delete(input.origId);
    state.hiddenLayers.add(input.key);
    if (input.origId) state.hiddenLayers.add(input.origId);
  }
  if (input.origId && input.controls) {
    for (const ctrl of input.controls) {
      if (ctrl.type !== 'toggle' || ctrl.bindings.length !== 1) continue;
      const b = ctrl.bindings[0];
      if (b.kind !== 'visibility' || b.targetIds.length !== 1 || b.targetIds[0] !== input.origId) {
        continue;
      }
      state.values[ctrl.id] = b.mode === 'hide' ? !nextVisible : nextVisible;
    }
  }
  return nextVisible;
}

export function clearControlVisibilityOverrides(
  state: Pick<LayerVisibilitySets, 'hiddenLayers' | 'shownLayers'>,
  targetIds: readonly string[]
) {
  for (const id of targetIds) {
    state.hiddenLayers.delete(id);
    state.shownLayers.delete(id);
  }
}
