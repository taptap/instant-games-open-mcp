import type {
  SvgAssetSpec,
  SvgControlBinding,
  SvgControlSpec,
  SvgTimelineSegment,
  SvgViewPreset,
} from './controls.js';
import {
  SvgStoreError,
  type SvgAssemblyConfig,
  type SvgAssemblyPart,
  type SvgAssemblyPartGroup,
  type SvgBlendMode,
  type SvgViewBox,
} from './model.js';
import { sanitizeAndScopeSvg } from './svgInfo.js';
import { TRACK_LIMITS, type SvgTimelineTrack } from './tracksContract.js';

const MAX_ASSEMBLY_PARTS = 32;
const MAX_ASSEMBLY_GROUPS = 16;
const SLOT_ID_PATTERN = /^[a-zA-Z0-9_-]{1,48}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const VALID_BLEND_MODES = new Set<SvgBlendMode>([
  'normal',
  'multiply',
  'screen',
  'overlay',
  'darken',
  'lighten',
]);

function parseBlendMode(raw: unknown): SvgBlendMode | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim().toLowerCase() as SvgBlendMode;
  return VALID_BLEND_MODES.has(trimmed) && trimmed !== 'normal' ? trimmed : undefined;
}

function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function validateAssemblyConfig(
  raw: unknown,
  availableNodeIds?: ReadonlySet<string>,
  selfNodeId?: string
): SvgAssemblyConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new SvgStoreError('组合装配配置必须是 JSON 对象。', 400, 'INVALID_ASSEMBLY');
  }
  const obj = raw as Record<string, unknown>;
  const width =
    typeof obj.width === 'number' && Number.isFinite(obj.width)
      ? Math.max(32, Math.min(4096, Math.round(obj.width)))
      : 420;
  const height =
    typeof obj.height === 'number' && Number.isFinite(obj.height)
      ? Math.max(32, Math.min(4096, Math.round(obj.height)))
      : 420;

  if (!Array.isArray(obj.parts) || obj.parts.length === 0) {
    throw new SvgStoreError('组合装配至少需要 1 个部件。', 400, 'INVALID_ASSEMBLY');
  }
  if (obj.parts.length > MAX_ASSEMBLY_PARTS) {
    throw new SvgStoreError(
      `组合装配最多包含 ${MAX_ASSEMBLY_PARTS} 个部件。`,
      400,
      'INVALID_ASSEMBLY'
    );
  }

  const groups: SvgAssemblyPartGroup[] = [];
  const validGroupIds = new Set<string>();
  if (Array.isArray(obj.groups)) {
    for (let i = 0; i < Math.min(MAX_ASSEMBLY_GROUPS, obj.groups.length); i += 1) {
      const entry = obj.groups[i];
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
      const g = entry as Record<string, unknown>;
      const rawId = typeof g.id === 'string' && g.id.trim() ? g.id.trim() : `grp-${i + 1}`;
      if (!SLOT_ID_PATTERN.test(rawId) || rawId.includes('--') || validGroupIds.has(rawId)) {
        continue;
      }
      validGroupIds.add(rawId);
      const name =
        typeof g.name === 'string' && g.name.trim()
          ? g.name
              .replace(/[\r\n\t]+/g, ' ')
              .trim()
              .slice(0, 64)
          : `组 ${groups.length + 1}`;
      const gx =
        typeof g.x === 'number' && Number.isFinite(g.x)
          ? round2(Math.max(-8192, Math.min(8192, g.x)))
          : 0;
      const gy =
        typeof g.y === 'number' && Number.isFinite(g.y)
          ? round2(Math.max(-8192, Math.min(8192, g.y)))
          : 0;
      const gscale =
        typeof g.scale === 'number' && Number.isFinite(g.scale)
          ? round2(Math.max(0.05, Math.min(10, g.scale)))
          : 1;
      const grot =
        typeof g.rotation === 'number' && Number.isFinite(g.rotation)
          ? round2(
              ((g.rotation % 360) + 360) % 360 > 180
                ? (((g.rotation % 360) + 360) % 360) - 360
                : ((g.rotation % 360) + 360) % 360
            )
          : 0;
      const gopacity =
        typeof g.opacity === 'number' && Number.isFinite(g.opacity)
          ? round2(Math.max(0, Math.min(1, g.opacity)))
          : 1;
      const gblend = parseBlendMode(g.blendMode);
      groups.push({
        id: rawId,
        name,
        ...(gx !== 0 ? { x: gx } : {}),
        ...(gy !== 0 ? { y: gy } : {}),
        ...(gscale !== 1 ? { scale: gscale } : {}),
        ...(grot !== 0 ? { rotation: grot } : {}),
        ...(gopacity !== 1 ? { opacity: gopacity } : {}),
        ...(gblend ? { blendMode: gblend } : {}),
        ...(g.visible === false ? { visible: false } : {}),
        ...(g.locked === true ? { locked: true } : {}),
        ...(g.collapsed === true ? { collapsed: true } : {}),
      });
    }
  }

  const seenSlots = new Set<string>();
  const parts: SvgAssemblyPart[] = [];
  for (let i = 0; i < obj.parts.length; i += 1) {
    const item = obj.parts[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new SvgStoreError('装配部件定义必须是对象。', 400, 'INVALID_ASSEMBLY');
    }
    const p = item as Record<string, unknown>;
    const rawId = typeof p.id === 'string' && p.id.trim() ? p.id.trim() : `slot-${i + 1}`;
    if (!SLOT_ID_PATTERN.test(rawId) || rawId.includes('--')) {
      throw new SvgStoreError(
        `部件槽位 ID "${rawId}" 格式无效（仅允许字母/数字/下划线/短横线，且不能含 "--"）。`,
        400,
        'INVALID_ASSEMBLY'
      );
    }
    if (seenSlots.has(rawId)) {
      throw new SvgStoreError(`部件槽位 ID 重复：${rawId}`, 400, 'INVALID_ASSEMBLY');
    }
    seenSlots.add(rawId);

    if (
      typeof p.sourceNodeId !== 'string' ||
      p.sourceNodeId.length !== 36 ||
      !UUID_PATTERN.test(p.sourceNodeId)
    ) {
      throw new SvgStoreError(`部件 ${rawId} 缺少有效的 sourceNodeId。`, 400, 'INVALID_ASSEMBLY');
    }
    const sourceNodeId = p.sourceNodeId.toLowerCase();
    if (selfNodeId && sourceNodeId === selfNodeId.toLowerCase()) {
      throw new SvgStoreError('组合画板不能引用自身作为部件。', 400, 'INVALID_ASSEMBLY');
    }
    if (availableNodeIds && !availableNodeIds.has(sourceNodeId)) {
      throw new SvgStoreError(
        `部件 ${rawId} 引用的画板 ${p.sourceNodeId} 不在当前画布中。`,
        404,
        'PART_NOT_FOUND'
      );
    }

    const x =
      typeof p.x === 'number' && Number.isFinite(p.x)
        ? round2(Math.max(-8192, Math.min(8192, p.x)))
        : 0;
    const y =
      typeof p.y === 'number' && Number.isFinite(p.y)
        ? round2(Math.max(-8192, Math.min(8192, p.y)))
        : 0;
    const scale =
      typeof p.scale === 'number' && Number.isFinite(p.scale)
        ? round2(Math.max(0.05, Math.min(10, p.scale)))
        : 1;
    const rotation =
      typeof p.rotation === 'number' && Number.isFinite(p.rotation)
        ? round2(
            ((p.rotation % 360) + 360) % 360 > 180
              ? (((p.rotation % 360) + 360) % 360) - 360
              : ((p.rotation % 360) + 360) % 360
          )
        : 0;
    const opacity =
      typeof p.opacity === 'number' && Number.isFinite(p.opacity)
        ? round2(Math.max(0, Math.min(1, p.opacity)))
        : 1;
    const visible = p.visible !== false;
    const flipX = p.flipX === true;
    const locked = p.locked === true;
    const blendMode = parseBlendMode(p.blendMode);
    const groupId =
      typeof p.groupId === 'string' && validGroupIds.has(p.groupId.trim())
        ? p.groupId.trim()
        : undefined;
    const label =
      typeof p.label === 'string' && p.label.trim()
        ? p.label
            .replace(/[\r\n\t]+/g, ' ')
            .trim()
            .slice(0, 64)
        : undefined;

    parts.push({
      id: rawId,
      ...(label ? { label } : {}),
      sourceNodeId,
      ...(groupId ? { groupId } : {}),
      x,
      y,
      ...(scale !== 1 ? { scale } : {}),
      ...(rotation !== 0 ? { rotation } : {}),
      ...(opacity !== 1 ? { opacity } : {}),
      ...(blendMode ? { blendMode } : {}),
      ...(visible === false ? { visible: false } : {}),
      ...(locked ? { locked: true } : {}),
      ...(flipX ? { flipX: true } : {}),
    });
  }

  // Normalize non-contiguous group members to sit contiguously at each group's first occurrence
  // so parts[] order, UI panel order, and composed <svg> paint order are strictly identical.
  const orderedParts: SvgAssemblyPart[] = [];
  const emittedGroups = new Set<string>();
  for (const part of parts) {
    if (!part.groupId) {
      orderedParts.push(part);
      continue;
    }
    if (emittedGroups.has(part.groupId)) continue;
    emittedGroups.add(part.groupId);
    for (const member of parts) {
      if (member.groupId === part.groupId) orderedParts.push(member);
    }
  }

  return {
    width,
    height,
    parts: orderedParts,
    ...(groups.length > 0 ? { groups } : {}),
  };
}

export interface ResolvedAssemblyPart {
  part: SvgAssemblyPart;
  title: string;
  rawSvg: string;
  viewBox: SvgViewBox;
  spec?: SvgAssetSpec;
}

/**
 * Compose multiple SVG artboards into a single valid, self-contained pure-vector SVG.
 * Each slot is wrapped in `<g id="part_<slotId>">` with a nested SVG preserving
 * its root name, viewBox and uniquely scoped internal IDs while keeping `data-orig-id` intact
 * for live interactive controls and collapsible layer inspection.
 */
export function composeAssemblySvg(
  config: SvgAssemblyConfig,
  resolvedParts: ResolvedAssemblyPart[]
): string {
  const lines: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${config.width} ${config.height}" width="${config.width}" height="${config.height}">`,
  ];

  const renderPartLines = (
    resolved: ResolvedAssemblyPart,
    index: number,
    indent: string
  ): string[] => {
    const { part, title, rawSvg, viewBox } = resolved;
    const vb = viewBox;
    const scoped = sanitizeAndScopeSvg(rawSvg, `p${index}_${part.id}`, {
      includeRawLayerPaths: false,
    });
    // The sanitizer validates the namespaces and removes the prolog before the root.
    const nested = scoped.replace(
      /^<((?:[^\s:<>/]+:)?svg)((?:[^'"<>]|"[^"]*"|'[^']*')*?)(\/?)>/,
      (_full, name: string, attrs: string, closingSlash: string) => {
        const kept = attrs.replace(
          /\s+([^\s=]+)\s*=\s*(?:"[^"]*"|'[^']*')/g,
          (attribute, key: string) => (/^(?:x|y|width|height|overflow)$/.test(key) ? '' : attribute)
        );
        return `<${name}${kept.trimEnd()} x="0" y="0" width="${round2(vb.width)}" height="${round2(vb.height)}" overflow="visible"${closingSlash}>`;
      }
    );

    const scale = part.scale ?? 1;
    const rotation = part.rotation ?? 0;
    const cx = round2((vb.width * scale) / 2);
    const cy = round2((vb.height * scale) / 2);
    const transforms: string[] = [];
    if (part.x !== 0 || part.y !== 0) {
      transforms.push(`translate(${round2(part.x)} ${round2(part.y)})`);
    }
    if (rotation !== 0) {
      transforms.push(`rotate(${round2(rotation)} ${cx} ${cy})`);
    }
    if (scale !== 1) {
      transforms.push(`scale(${round2(scale)})`);
    }
    if (part.flipX) {
      transforms.push(`translate(${round2(vb.width)} 0) scale(-1 1)`);
    }

    const attrs: string[] = [
      `id="part_${escapeXmlAttr(part.id)}"`,
      `data-label="${escapeXmlAttr(part.label || title)}"`,
      `data-assembly-slot="${escapeXmlAttr(part.id)}"`,
    ];
    if (transforms.length > 0) {
      attrs.push(`transform="${transforms.join(' ')}"`);
    }
    if (part.opacity !== undefined && part.opacity < 1) {
      attrs.push(`opacity="${round2(part.opacity)}"`);
    }
    if (part.blendMode && part.blendMode !== 'normal') {
      attrs.push(`style="mix-blend-mode:${part.blendMode}"`);
    }
    if (part.visible === false) {
      attrs.push('display="none"');
    }

    return [`${indent}<g ${attrs.join(' ')}>`, `${indent}  ${nested}`, `${indent}</g>`];
  };

  const groupMap = new Map((config.groups || []).map((g) => [g.id, g]));
  const emittedGroups = new Set<string>();

  for (let i = 0; i < resolvedParts.length; i += 1) {
    const resolved = resolvedParts[i];
    const gid = resolved.part.groupId;
    if (!gid || !groupMap.has(gid)) {
      lines.push(...renderPartLines(resolved, i, '  '));
      continue;
    }
    if (emittedGroups.has(gid)) continue;
    emittedGroups.add(gid);
    const group = groupMap.get(gid)!;
    const members = resolvedParts
      .map((item, idx) => ({ item, idx }))
      .filter((entry) => entry.item.part.groupId === gid);

    const gTransforms: string[] = [];
    const gx = group.x ?? 0;
    const gy = group.y ?? 0;
    const gScale = group.scale ?? 1;
    const gRot = group.rotation ?? 0;
    if (gx !== 0 || gy !== 0) gTransforms.push(`translate(${round2(gx)} ${round2(gy)})`);
    if (gRot !== 0)
      gTransforms.push(
        `rotate(${round2(gRot)} ${round2(config.width / 2)} ${round2(config.height / 2)})`
      );
    if (gScale !== 1) gTransforms.push(`scale(${round2(gScale)})`);

    const gAttrs: string[] = [
      `id="grp_${escapeXmlAttr(group.id)}"`,
      `data-label="${escapeXmlAttr(group.name)}"`,
      `data-assembly-group="${escapeXmlAttr(group.id)}"`,
    ];
    if (gTransforms.length > 0) gAttrs.push(`transform="${gTransforms.join(' ')}"`);
    if (group.opacity !== undefined && group.opacity < 1) {
      gAttrs.push(`opacity="${round2(group.opacity)}"`);
    }
    if (group.blendMode && group.blendMode !== 'normal') {
      gAttrs.push(`style="mix-blend-mode:${group.blendMode}"`);
    }
    if (group.visible === false) gAttrs.push('display="none"');

    lines.push(`  <g ${gAttrs.join(' ')}>`);
    for (const m of members) {
      lines.push(...renderPartLines(m.item, m.idx, '    '));
    }
    lines.push('  </g>');
  }

  lines.push('</svg>');
  return lines.join('\n') + '\n';
}

/**
 * Merge sub-part declarative specs into a unified preset spec for the assembled artboard
 * when the assembly does not declare its own explicit spec.
 */
export function mergeAssemblySpecs(
  resolvedParts: ResolvedAssemblyPart[]
): SvgAssetSpec | undefined {
  const controls: SvgControlSpec[] = [];
  const viewPresets: SvgViewPreset[] = [];
  const usedControlIds = new Set<string>();
  const segments: SvgTimelineSegment[] = [];
  const tracks: SvgTimelineTrack[] = [];
  let durationMs = 0;
  let defaultSegmentId: string | undefined;
  const usedPresetIds = new Set<string>();

  for (const { part, title, spec } of resolvedParts) {
    if (!spec) continue;
    const partLabel = part.label || title;
    const scopeTargetId = (id: string) => `${part.id}::${id}`;
    const scopeTargetIds = (ids?: string[]) => ids?.map(scopeTargetId);
    const scopeSelector = (selector: string | undefined, defaultSelector: string) => {
      const trimmed = (selector?.trim() || defaultSelector).trim();
      return trimmed
        .split(',')
        .map((entry) => {
          const translated = entry
            .trim()
            .replace(/#([a-zA-Z0-9_-]+)/g, (_m, id: string) => `[data-orig-id="${id}"]`);
          return `[data-assembly-slot="${part.id}"] ${translated}`;
        })
        .join(', ');
    };
    const idMap = new Map<string, string>();
    const segmentIds = new Map<string, string>();
    const partSegments = spec.timeline?.segments ?? [];
    const addedSegments: Array<{ raw: SvgTimelineSegment; mappedId: string }> = [];
    for (const segment of partSegments) {
      if (segments.length + addedSegments.length >= 64) break;
      const id = 'part_' + (segments.length + addedSegments.length) + '_' + segment.id.slice(0, 48);
      segmentIds.set(segment.id, id);
      addedSegments.push({ raw: segment, mappedId: id });
      durationMs = Math.max(durationMs, segment.endMs, spec.timeline?.durationMs ?? 0);
    }
    for (const { raw, mappedId } of addedSegments) {
      const nextSegmentId = raw.nextSegmentId ? segmentIds.get(raw.nextSegmentId) : undefined;
      const nextSeg: SvgTimelineSegment = {
        ...raw,
        id: mappedId,
        label: (partLabel + ' · ' + raw.label).slice(0, 64),
      };
      if (nextSegmentId) nextSeg.nextSegmentId = nextSegmentId;
      else delete nextSeg.nextSegmentId;
      segments.push(nextSeg);
    }
    if (!defaultSegmentId && spec.timeline?.defaultSegmentId) {
      defaultSegmentId = segmentIds.get(spec.timeline.defaultSegmentId);
    }

    for (const c of spec.controls) {
      let nextId = c.id;
      if (usedControlIds.has(nextId)) {
        nextId = `${part.id}_${c.id}`.slice(0, 64);
      }
      if (usedControlIds.has(nextId)) continue;
      usedControlIds.add(nextId);
      idMap.set(c.id, nextId);
    }

    const scopeBinding = (b: SvgControlBinding): SvgControlBinding => {
      if (b.kind === 'visibility' || b.kind === 'transform') {
        return { ...b, targetIds: scopeTargetIds(b.targetIds) ?? [] };
      }
      if (b.kind === 'auto-pulse') {
        return { ...b, targetControlId: idMap.get(b.targetControlId) ?? b.targetControlId };
      }
      if (b.kind === 'affine-clip') {
        return {
          ...b,
          targetSelector: scopeSelector(b.targetSelector, '[data-seal]'),
          ...(b.crossfadeTargetGroup
            ? { crossfadeTargetGroup: scopeTargetId(b.crossfadeTargetGroup) }
            : {}),
          ...(b.linkedSelectId
            ? { linkedSelectId: idMap.get(b.linkedSelectId) ?? b.linkedSelectId }
            : {}),
        };
      }
      if (b.kind === 'pivot-sway') {
        return {
          ...b,
          targetSelector: scopeSelector(b.targetSelector, '[data-pivot]'),
        };
      }
      return b;
    };

    for (const c of spec.controls) {
      const mappedId = idMap.get(c.id);
      if (!mappedId) continue;
      const group = c.group ? `${partLabel} · ${c.group}`.slice(0, 64) : partLabel.slice(0, 64);
      if (c.type === 'select') {
        controls.push({
          ...c,
          id: mappedId,
          group,
          ...(c.managedIds ? { managedIds: scopeTargetIds(c.managedIds) } : {}),
          options: c.options.map((opt) => ({
            ...opt,
            ...(opt.showIds ? { showIds: scopeTargetIds(opt.showIds) } : {}),
            ...(opt.hideIds ? { hideIds: scopeTargetIds(opt.hideIds) } : {}),
          })),
        });
      } else if (c.type === 'toggle') {
        controls.push({
          ...c,
          id: mappedId,
          group,
          bindings: c.bindings.map((b) => scopeBinding(b)),
        });
      } else if (c.type === 'action') {
        const mappedSegment = c.targetSegmentId ? segmentIds.get(c.targetSegmentId) : undefined;
        if (!mappedSegment && !c.bindings?.length) continue;
        controls.push({
          ...c,
          id: mappedId,
          group,
          targetSegmentId: mappedSegment,
          bindings: c.bindings?.map((b) => scopeBinding(b)),
        });
      } else if (c.type === 'slider') {
        controls.push({
          ...c,
          id: mappedId,
          group,
          bindings: c.bindings.map((b) => scopeBinding(b)),
        });
      }
    }

    const bakedIds = new Set(spec.baked?.compiledTrackIds ?? []);
    for (const track of spec.timeline?.tracks ?? []) {
      if (bakedIds.has(track.id)) continue;
      const id = 'part_' + tracks.length + '_' + track.id.slice(0, 48);
      const scope = {
        id,
        ...('targetId' in track ? { targetId: scopeTargetId(track.targetId) } : {}),
      };
      if (track.property === 'affineClip') {
        const controlId = idMap.get(track.controlId);
        if (!controlId) throw new SvgStoreError('组合轨道缺少关联滑块。', 400, 'INVALID_SPEC');
        tracks.push({ ...track, id, controlId });
      } else if (track.property === 'frameSwap') {
        tracks.push({
          ...track,
          ...scope,
          frameIds: track.frameIds.map(scopeTargetId),
          keys: track.keys.map((key) => ({
            ...key,
            value: key.value === null ? null : scopeTargetId(key.value),
          })),
        });
      } else if (track.property === 'glowIntensity') {
        tracks.push({ ...track, ...scope, glowLayerId: scopeTargetId(track.glowLayerId) });
      } else if (track.property === 'clipPath' || track.property === 'mask') {
        tracks.push({
          ...track,
          ...scope,
          keys: track.keys.map((key) => ({
            ...key,
            value: key.value === null ? null : scopeTargetId(key.value),
          })),
        });
      } else tracks.push({ ...track, ...scope });
      durationMs = Math.max(
        durationMs,
        track.keys.at(-1)?.atMs ?? 0,
        spec.timeline?.durationMs ?? 0
      );
    }
    for (const vp of spec.viewPresets || []) {
      const nextId = usedPresetIds.has(vp.id) ? `${part.id}_${vp.id}`.slice(0, 64) : vp.id;
      if (usedPresetIds.has(nextId)) continue;
      usedPresetIds.add(nextId);
      viewPresets.push({
        ...vp,
        id: nextId,
        ...(vp.hideLayerIds ? { hideLayerIds: scopeTargetIds(vp.hideLayerIds) } : {}),
        ...(vp.showOnlyLayerIds ? { showOnlyLayerIds: scopeTargetIds(vp.showOnlyLayerIds) } : {}),
      });
    }
  }

  if (
    tracks.length > TRACK_LIMITS.maxTracksPerBoard ||
    tracks.reduce((count, track) => count + track.keys.length, 0) >
      TRACK_LIMITS.maxTotalKeysPerBoard
  )
    throw new SvgStoreError('组合后的 timeline.tracks 超出轨道或关键帧限额。', 400, 'INVALID_SPEC');
  if (
    controls.length === 0 &&
    viewPresets.length === 0 &&
    segments.length === 0 &&
    tracks.length === 0
  )
    return undefined;
  return {
    schema: 1,
    source: 'auto',
    presetId: 'assembly-merged',
    controls,
    ...(segments.length || tracks.length
      ? {
          timeline: {
            ...(durationMs > 0 ? { durationMs } : {}),
            ...(defaultSegmentId ? { defaultSegmentId } : {}),
            ...(segments.length ? { segments } : {}),
            ...(tracks.length ? { tracks } : {}),
          },
        }
      : {}),
    ...(viewPresets.length > 0 ? { viewPresets: viewPresets.slice(0, 16) } : {}),
  };
}
