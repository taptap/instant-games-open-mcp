import { normalizeSvgTags, SVG_ASSET_KINDS, SvgStoreError } from './model.js';
import type { SvgAssetSpec } from './controls.js';
import type { SvgArtboardNode } from './model.js';
import type { SvgBoardVersion, SvgBoardWriteback } from './pluginProtocol.js';

const record = (raw: unknown): raw is Record<string, unknown> =>
  Boolean(
    raw &&
      typeof raw === 'object' &&
      !Array.isArray(raw) &&
      [Object.prototype, null].includes(Object.getPrototypeOf(raw))
  );
export const SVG_ANCHOR_NAME = /^[a-z][a-z0-9-]{0,31}$/;

export function parseBoardVersion(raw: Record<string, unknown>): SvgBoardVersion {
  const { expectedMutationRevision, expectedContentHash } = raw;
  if (
    typeof expectedMutationRevision !== 'number' ||
    !Number.isSafeInteger(expectedMutationRevision) ||
    expectedMutationRevision < 0 ||
    (expectedContentHash !== undefined &&
      (typeof expectedContentHash !== 'string' || !/^[a-f0-9]{64}$/.test(expectedContentHash)))
  ) {
    throw new SvgStoreError(
      '请从画板读取结果提供有效的 expectedMutationRevision 和可选 expectedContentHash。',
      400,
      'INVALID_BOARD_BASELINE'
    );
  }
  return { expectedMutationRevision, expectedContentHash };
}

export function matchesBoardVersion(node: SvgArtboardNode, version: SvgBoardVersion): boolean {
  return (
    (node.mutationRevision ?? 0) === version.expectedMutationRevision &&
    (version.expectedContentHash === undefined || node.contentHash === version.expectedContentHash)
  );
}

export function parseBoardWriteback(raw: unknown): SvgBoardWriteback {
  const invalid = () => new SvgStoreError('画板回写参数无效。', 400, 'INVALID_BOARD_WRITEBACK');
  if (!record(raw)) throw invalid();
  const note = typeof raw.note === 'string' ? raw.note.trim().slice(0, 240) : undefined;
  if (raw.type === 'maker:commit-board-anchors') {
    if (!Array.isArray(raw.anchors) || !raw.anchors.length || raw.anchors.length > 128)
      throw invalid();
    const anchors = raw.anchors.map((entry: unknown) => {
      if (
        !record(entry) ||
        typeof entry.layerId !== 'string' ||
        !entry.layerId.trim() ||
        entry.layerId.length > 240 ||
        (entry.name !== undefined &&
          (typeof entry.name !== 'string' || !SVG_ANCHOR_NAME.test(entry.name))) ||
        !Array.isArray(entry.point) ||
        entry.point.length !== 2 ||
        !entry.point.every(
          (n: unknown) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 1e9
        )
      )
        throw invalid();
      return {
        layerId: entry.layerId,
        name: entry.name,
        point: [entry.point[0], entry.point[1]] as [number, number],
      };
    });
    return { type: raw.type, anchors, note };
  }
  if (raw.type !== 'maker:patch-board-meta' || !record(raw.patch)) throw invalid();
  const { tags, assetKind, controlDefaults } = raw.patch;
  const kind = SVG_ASSET_KINDS.find((entry) => entry === assetKind);
  if (
    (assetKind !== undefined && !kind) ||
    (tags !== undefined &&
      (!Array.isArray(tags) ||
        tags.length > 128 ||
        tags.some((tag) => typeof tag !== 'string' || tag.length > 240)))
  )
    throw invalid();
  let defaults: Record<string, string | boolean | number> | undefined;
  if (controlDefaults !== undefined) {
    if (!record(controlDefaults)) throw invalid();
    const entries = Object.entries(controlDefaults);
    if (entries.length > 128) throw invalid();
    defaults = Object.fromEntries(
      entries.map(([id, value]) => {
        if (
          !/^[A-Za-z0-9_-]{1,64}$/.test(id) ||
          !(
            typeof value === 'boolean' ||
            (typeof value === 'number' && Number.isFinite(value)) ||
            (typeof value === 'string' && value.length <= 240)
          )
        )
          throw invalid();
        return [id, value];
      })
    );
  }
  if (tags === undefined && !kind && !Object.keys(defaults ?? {}).length) throw invalid();
  return {
    type: raw.type,
    patch: {
      tags: tags === undefined ? undefined : normalizeSvgTags(tags),
      assetKind: kind,
      controlDefaults: defaults,
    },
    note,
  };
}

export function patchBoardControlDefaults(
  spec: SvgAssetSpec | undefined,
  defaults: Record<string, string | boolean | number> | undefined
): SvgAssetSpec | undefined {
  if (!defaults || !Object.keys(defaults).length) return undefined;
  const controls = new Map(spec?.controls.map((control) => [control.id, control]));
  for (const [id, value] of Object.entries(defaults)) {
    const control = controls.get(id);
    if (
      control?.type === 'slider' &&
      typeof value === 'number' &&
      value >= control.min &&
      value <= control.max
    ) {
      controls.set(id, { ...control, defaultValue: value });
    } else if (control?.type === 'toggle' && typeof value === 'boolean') {
      controls.set(id, { ...control, defaultValue: value });
    } else if (
      control?.type === 'select' &&
      typeof value === 'string' &&
      control.options.some((option) => option.value === value)
    ) {
      controls.set(id, { ...control, defaultValue: value });
    } else {
      throw new SvgStoreError('控件默认值无效：' + id, 400, 'INVALID_BOARD_WRITEBACK');
    }
  }
  return { ...spec!, controls: [...controls.values()] };
}
