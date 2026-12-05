import type { SvgAssetSpec, SvgControlSpec, SvgViewPreset } from './controls.js';
import type { SvgLayerSummary } from './model.js';

export interface PresetDetectionInput {
  elementIds: ReadonlySet<string>;
  layers: SvgLayerSummary[];
  pivotCount: number;
  sealCount: number;
}

const NON_GARMENT_PATTERN =
  /(?:^|[-_])(head|face|hair|fringe|crown|rear|nape|sides|eye|brow|mouth|cheek|skin|ear|leg|shoe|foot|hand|arm)(?:$|[-_])/i;
const GARMENT_PATTERN =
  /(?:^|[-_])(pocket-body|outfit|jacket|shorts|bib|hood|sleeve|cuff|collar|garment|dress|shirt|coat)(?:$|[-_])/i;

/**
 * Optional built-in preset adapters that emit standard declarative `SvgAssetSpec`
 * when an SVG does not supply its own explicit `.spec.json`.
 *
 * Notice: all domain-specific conventions (such as the svg-character-rig-studio
 * face/hair/garment conventions) stay strictly isolated here — never hardcoded
 * inside the generic SVG canvas renderer or inspector UI.
 */
export function inferBuiltinPresetSpec(input: PresetDetectionInput): SvgAssetSpec | undefined {
  const { elementIds, layers, sealCount } = input;
  const controls: SvgControlSpec[] = [];
  const viewPresets: SvgViewPreset[] = [];
  const presetTags: string[] = [];

  // 1. Optional adapter for svg-character-rig-studio facial conventions
  const moodDefs: Array<{
    value: string;
    label: string;
    openness: number;
    closed?: boolean;
    extraSuffix?: string;
  }> = [
    { value: 'default', label: '默认', openness: 1.0 },
    { value: 'smile', label: '甜笑', openness: 0, closed: true },
    { value: 'focus', label: '专注', openness: 0.78 },
    { value: 'excited', label: '兴奋', openness: 1.08, extraSuffix: '-star' },
    { value: 'shy', label: '害羞', openness: 0.84, extraSuffix: '-hatch' },
    { value: 'hit', label: '吃痛', openness: 0, closed: true, extraSuffix: '-tear' },
    { value: 'sleepy', label: '犯困', openness: 0.49, extraSuffix: '-tear' },
  ];
  const presentMoods = moodDefs.filter((m) => elementIds.has(`mouth-${m.value}`));
  const hasClosedEyes = elementIds.has('closed-eyes');

  if (presentMoods.length >= 2) {
    presetTags.push('character-face');
    const allIds = Array.from(elementIds);
    const suffixIds = (suffix: string) => allIds.filter((id) => id.endsWith(suffix));
    const allManaged = new Set<string>();
    const options = presentMoods.map((m) => {
      const showIds: string[] = [`mouth-${m.value}`];
      allManaged.add(`mouth-${m.value}`);
      if (m.extraSuffix) {
        for (const id of suffixIds(m.extraSuffix)) {
          showIds.push(id);
          allManaged.add(id);
        }
      }
      if (m.closed && hasClosedEyes) {
        for (const id of suffixIds(`-${m.value}`)) {
          if (id !== `mouth-${m.value}`) {
            showIds.push(id);
            allManaged.add(id);
          }
        }
      }
      return {
        value: m.value,
        label: m.label,
        showIds,
        clipOpenness: m.openness,
        ...(m.closed ? { clipClosed: true } : {}),
      };
    });

    controls.push({
      id: 'expression',
      type: 'select',
      label: '表情切换',
      group: '角色表情预设',
      defaultValue: options[0].value,
      options,
      managedIds: Array.from(allManaged),
    });
  }

  if (sealCount > 0) {
    if (!presetTags.includes('character-face')) presetTags.push('affine-clip');
    controls.push({
      id: 'blink',
      type: 'slider',
      label: '眼睑闭合',
      group: presentMoods.length >= 2 ? '角色表情预设' : '仿射遮罩',
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      defaultValue: 0,
      presets: [0, 40, 65, 76, 92, 100],
      bindings: [
        {
          kind: 'affine-clip',
          targetSelector: 'path[data-seal]',
          ...(hasClosedEyes
            ? { crossfadeTargetGroup: 'closed-eyes', crossfadeSuffix: '-blink' }
            : {}),
          crossfadeStart: 0.76,
          crossfadeEnd: 0.95,
          ...(presentMoods.length >= 2 ? { linkedSelectId: 'expression' } : {}),
        },
      ],
    });
    controls.push({
      id: 'auto-blink',
      type: 'toggle',
      label: '自动眨眼',
      group: presentMoods.length >= 2 ? '角色表情预设' : '仿射遮罩',
      defaultValue: false,
      bindings: [
        {
          kind: 'auto-pulse',
          targetControlId: 'blink',
          intervalSec: 3.4,
          pulseSec: 0.28,
        },
      ],
    });
    viewPresets.push({ id: 'face-closeup', label: '2.4× 脸部精查', zoom: 2.4 });
  }

  const usedIds = new Set(controls.map((control) => control.id));
  const uniqueId = (raw: string) => {
    const base = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 58) || 'layer';
    let id = base;
    let suffix = 1;
    while (usedIds.has(id)) id = `${base}_${suffix++}`;
    usedIds.add(id);
    return id;
  };
  const drivenLayers = layers.filter((layer) => layer.pivot && elementIds.has(layer.id));
  const managedIds = new Set(
    controls.flatMap((control) => (control.type === 'select' ? (control.managedIds ?? []) : []))
  );
  for (const layer of drivenLayers) {
    controls.push({
      id: uniqueId(layer.id),
      type: 'slider',
      label: (layer.label ?? layer.id).slice(0, 64),
      group: '关节与动件拨动',
      min: -45,
      max: 45,
      step: 1,
      unit: '°',
      defaultValue: 0,
      presets: [-30, -15, 0, 15, 30],
      bindings: [
        { kind: 'transform', targetIds: [layer.id], rotate: [-45, 45], pivot: layer.pivot },
      ],
    });
  }
  if (drivenLayers.length >= 2) {
    controls.push({
      id: uniqueId('pivot-sway'),
      type: 'toggle',
      label: '枢轴轻摆预览',
      group: '动态预览',
      defaultValue: false,
      bindings: [{ kind: 'pivot-sway', targetSelector: '[data-pivot]', amplitude: 2, speed: 2.4 }],
    });
  }
  for (const layer of layers) {
    if (!layer.initialHidden || !elementIds.has(layer.id) || managedIds.has(layer.id)) continue;
    controls.push({
      id: uniqueId(layer.id),
      type: 'toggle',
      label: (layer.label ?? layer.id).slice(0, 64),
      group: '隐藏层快切',
      defaultValue: false,
      bindings: [{ kind: 'visibility', targetIds: [layer.id], mode: 'show' }],
    });
  }

  // 3. Optional garment-isolation view preset when mixed body + garment layers are detected
  const hasGarment = layers.some((l) => GARMENT_PATTERN.test(l.id));
  const nonGarmentIds = layers.filter((l) => NON_GARMENT_PATTERN.test(l.id)).map((l) => l.id);
  if (hasGarment && nonGarmentIds.length > 0) {
    presetTags.push('garment-isolation');
    viewPresets.push({
      id: 'garment-only',
      label: '仅服装隔离',
      hideLayerIds: nonGarmentIds,
    });
  }

  if (controls.length === 0 && viewPresets.length === 0) return undefined;

  return {
    schema: 1,
    source: 'auto',
    presetId: presetTags.join('+'),
    controls,
    ...(viewPresets.length > 0 ? { viewPresets } : {}),
  };
}

/**
 * Optional character-rig pivot sway heuristics, isolated in presets.ts so
 * generic viewport / canvas physics stay 100% domain-agnostic.
 */
const CHARACTER_RIGID_PART_PATTERN =
  /(?:^|-)(?:head-(?:rig|base)|body-rig|pelvis|chest|torso|neck|ears?|eyes?|sclera|iris|pupil|brows?|nose|mouth|cheek|tear|lash|hip|knee|ankle|shoe|foot|feet|shoulder|elbow|wrist|hand|(?:fore|upper)?arm|thigh|shin|leg|bodice|skirt)(?:-|$)|^(?:body|head|face)$/;
const CHARACTER_FLEXIBLE_PART_PATTERN =
  /(?:^|-)(?:hair|ahoge|fringe|curl|ribbon|pin|sash|tail|hem|cape|cloak|scarf|wing|tassel|bow)(?:-|$)/;
const RESOURCE_CONTAINER_SELECTOR = 'defs, clipPath, mask, pattern, symbol, marker';

function normalizeRigNodeName(el: Element): string {
  return (el.getAttribute('data-orig-id') || el.id)
    .replace(/([a-z\d])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .replace(/[^a-z\d]+/g, '-');
}

export function selectCharacterRigPivotSway<
  Driver extends { el: Element; phase: number; ampScale: number },
>(svg: SVGSVGElement, available: Driver[]): Driver[] | undefined {
  const forced = (el: Element) => el.getAttribute('data-sway') === 'true';
  const secondary = available.filter(({ el }) => {
    const id = normalizeRigNodeName(el);
    return (
      forced(el) ||
      (id !== 'hair-back-mass' &&
        !CHARACTER_RIGID_PART_PATTERN.test(id) &&
        CHARACTER_FLEXIBLE_PART_PATTERN.test(id))
    );
  });
  if (!secondary.length) {
    const hasAnatomy = Array.from(svg.querySelectorAll('[id]')).some(
      (el) =>
        !el.closest(RESOURCE_CONTAINER_SELECTOR) &&
        CHARACTER_RIGID_PART_PATTERN.test(normalizeRigNodeName(el))
    );
    return hasAnatomy || svg.getAttribute('data-asset-role')?.trim().toLowerCase() === 'character'
      ? []
      : undefined;
  }

  return secondary
    .filter(
      ({ el }) => forced(el) || !secondary.some((child) => child.el !== el && el.contains(child.el))
    )
    .map((driver) => {
      const id = normalizeRigNodeName(driver.el);
      if (/(?:^|-)ahoge(?:-|$)/.test(id)) return { ...driver, phase: 0, ampScale: 0.55 };
      if (/(?:^|-)fringe(?:-|$)/.test(id)) return { ...driver, phase: -0.45, ampScale: 0.25 };
      if (/(?:^|-)side(?:-|$)/.test(id)) return { ...driver, phase: -0.9, ampScale: 0.45 };
      return { ...driver, phase: -1.35, ampScale: 0.65 };
    });
}

export function buildCharacterRigLinkedSway<Driver extends { el: Element; px: number; py: number }>(
  svg: SVGSVGElement,
  drivers: Driver[]
) {
  const name = (el: Element) => el.getAttribute('data-orig-id') || el.id;
  const chest = drivers.find(({ el }) => name(el) === 'chest');
  const head = drivers.find(({ el }) => name(el) === 'head-rig');
  if (!chest || !head || !chest.el.querySelector('[data-orig-id="torso-skin"], #torso-skin')) {
    return undefined;
  }
  const followers = Array.from(svg.querySelectorAll('[data-follow="head-rig"]')).filter(
    (el) =>
      el !== chest.el &&
      el !== head.el &&
      !el.contains(chest.el) &&
      !el.contains(head.el) &&
      !el.closest(RESOURCE_CONTAINER_SELECTOR)
  );
  if (!followers.length) return undefined;
  const arms = [
    { side: 'near', shoulderAmplitude: 1.1, delay: 0.24 },
    { side: 'far', shoulderAmplitude: 0.85, delay: 0.48 },
  ].flatMap(({ side, shoulderAmplitude, delay }) => {
    const shoulder = drivers.find(
      ({ el }) => el.parentElement === chest.el && name(el) === 'shoulder-' + side
    );
    if (!shoulder) return [];
    const elbow = drivers.find(
      ({ el }) => el.parentElement === shoulder.el && name(el) === 'elbow-' + side
    );
    return [
      { pivot: shoulder, amplitude: shoulderAmplitude, delay },
      ...(elbow ? [{ pivot: elbow, amplitude: 0.45, delay: delay + 0.29 }] : []),
    ];
  });
  const original = new Map(
    [chest.el, head.el, ...followers, ...arms.map(({ pivot }) => pivot.el)].map(
      (el) => [el, el.getAttribute('transform')] as const
    )
  );
  const add = (el: Element, ...rotations: string[]) => {
    const transform = [...rotations, el.getAttribute('transform')].filter(Boolean).join(' ');
    el.setAttribute('transform', transform);
  };
  return {
    elements: new Set(original.keys()),
    apply(phase: number) {
      if (!phase) return;
      const weight = Math.sin(phase);
      const breath = `rotate(${(weight * 2.2).toFixed(3)} ${chest.px} ${chest.py})`;
      const nod = `rotate(${weight.toFixed(3)} ${head.px} ${head.py})`;
      add(chest.el, breath);
      add(head.el, ...(chest.el.contains(head.el) ? [] : [breath]), nod);
      for (const el of followers) {
        if (
          head.el.contains(el) ||
          followers.some((parent) => parent !== el && parent.contains(el))
        )
          continue;
        add(el, ...(chest.el.contains(el) ? [] : [breath]), nod);
      }
      for (const {
        pivot: { el, px, py },
        amplitude,
        delay,
      } of arms) {
        const armAngle = Math.sin(phase - delay) * amplitude;
        const rotation = 'rotate(' + armAngle.toFixed(3) + ' ' + px + ' ' + py + ')';
        el.setAttribute(
          'transform',
          [el.getAttribute('transform'), rotation].filter(Boolean).join(' ')
        );
      }
    },
    restore() {
      for (const [el, transform] of original) {
        if (transform === null) el.removeAttribute('transform');
        else el.setAttribute('transform', transform);
      }
    },
  };
}
