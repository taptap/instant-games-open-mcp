import {
  normalizeSvgTags,
  SVG_ASSET_KINDS,
  SvgStoreError,
  type SvgAssetKind,
  type SvgCanvasDocument,
} from './model.js';
import { validatePluginId, validatePluginRelPath } from './pluginProtocol.js';

export type SvgSceneType = 'plugin-iframe' | 'custom-url';
export type SvgStageBackground = 'studio-dark' | 'studio-light' | 'checker' | 'transparent';

export interface SvgStageBindingRule {
  mode: 'manual' | 'dynamic';
  assetKinds?: SvgAssetKind[];
  tags?: string[];
  includeNodeIds?: string[];
  excludeNodeIds?: string[];
}

export interface SvgSandboxSpec {
  schema: 1;
  title: string;
  sceneType: SvgSceneType;
  pluginId?: string;
  pluginEntry?: string;
  pluginState?: Record<string, unknown>;
  sceneUrl?: string;
  boundNodeIds?: string[];
  bindingRule?: SvgStageBindingRule;
  background?: SvgStageBackground;
  stageZoom?: number;
  playbackSpeed?: number;
  autoPlay?: boolean;
}

export function defaultSandboxSpec(title = '交互验收舞台'): SvgSandboxSpec {
  return { schema: 1, title, sceneType: 'plugin-iframe', background: 'studio-dark' };
}

function record(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
}

function bounded(raw: unknown, min: number, max: number): number | undefined {
  return typeof raw === 'number' && Number.isFinite(raw)
    ? Math.max(min, Math.min(max, raw))
    : undefined;
}

export function normalizePluginState(raw: unknown): Record<string, unknown> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  try {
    const json = JSON.stringify(raw, (_key, value: unknown) => {
      if (
        value === null ||
        typeof value === 'string' ||
        typeof value === 'boolean' ||
        (typeof value === 'number' && Number.isFinite(value)) ||
        Array.isArray(value) ||
        (typeof value === 'object' &&
          [Object.prototype, null].includes(Object.getPrototypeOf(value)))
      ) {
        return value;
      }
      throw new TypeError('Plugin state must contain JSON values');
    });
    if (!json.startsWith('{') || new TextEncoder().encode(json).length > 64 * 1024) {
      return undefined;
    }
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

export function normalizeCustomStageUrl(raw: unknown): string | undefined {
  const url = typeof raw === 'string' ? raw.trim().slice(0, 512) : '';
  if (!url) return undefined;
  if (/^\/(?!\/)[a-zA-Z0-9_./?=&%-]+$/.test(url)) return url;
  try {
    const parsed = new URL(url);
    if (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost') &&
      !parsed.username &&
      !parsed.password
    ) {
      return url;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export function normalizeBoundNodeId(id: string): string {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)
    ? id.toLowerCase()
    : id;
}

function normalizeNodeIds(raw: unknown): string[] {
  return Array.isArray(raw)
    ? [
        ...new Set(
          raw
            .filter(
              (id): id is string => typeof id === 'string' && /^[a-zA-Z0-9_-]{4,64}$/.test(id)
            )
            .map(normalizeBoundNodeId)
        ),
      ]
    : [];
}

export function resolveStageBoundNodeIds(
  doc: Pick<SvgCanvasDocument, 'nodes'>,
  spec: SvgSandboxSpec
): Set<string> {
  const rule = spec.bindingRule;
  if (rule?.mode !== 'dynamic') {
    const bound = spec.boundNodeIds && new Set(spec.boundNodeIds.map(normalizeBoundNodeId));
    return new Set(
      doc.nodes.map((node) => normalizeBoundNodeId(node.id)).filter((id) => !bound || bound.has(id))
    );
  }
  const included = new Set(rule.includeNodeIds?.map(normalizeBoundNodeId));
  const excluded = new Set(rule.excludeNodeIds?.map(normalizeBoundNodeId));
  const tags = new Set(rule.tags);
  const kinds = new Set(rule.assetKinds);
  return new Set(
    doc.nodes.flatMap((node) => {
      const id = normalizeBoundNodeId(node.id);
      return !excluded.has(id) &&
        (included.has(id) ||
          kinds.has(node.assetKind ?? 'general') ||
          node.tags?.some((tag) => tags.has(tag)))
        ? [id]
        : [];
    })
  );
}

export function normalizeSandboxSpec(raw: unknown, fallbackTitle = '交互验收舞台'): SvgSandboxSpec {
  const obj = record(raw);
  const sceneUrl = normalizeCustomStageUrl(obj.sceneUrl);
  const sceneType =
    obj.sceneType === 'custom-url' || (obj.sceneType === undefined && sceneUrl)
      ? 'custom-url'
      : 'plugin-iframe';
  const background =
    obj.background === 'daylight'
      ? 'studio-light'
      : obj.background === 'studio-light' ||
          obj.background === 'transparent' ||
          obj.background === 'checker'
        ? obj.background
        : 'studio-dark';
  const hasExplicitBoundList = Array.isArray(obj.boundNodeIds);
  const legacyActorId = record(obj.actor).actorNodeId;
  const legacyWeaponId = record(obj.weapon).weaponNodeId;
  const rawBoundCandidates = hasExplicitBoundList
    ? (obj.boundNodeIds as unknown[])
    : [legacyActorId, legacyWeaponId];
  const boundNodeIds = normalizeNodeIds(rawBoundCandidates);
  const rule = record(obj.bindingRule);
  const assetKinds: unknown[] = Array.isArray(rule.assetKinds) ? rule.assetKinds : [];
  const bindingRule: SvgStageBindingRule | undefined =
    rule.mode === 'manual' || rule.mode === 'dynamic'
      ? {
          mode: rule.mode,
          assetKinds: SVG_ASSET_KINDS.filter((kind) => assetKinds.includes(kind)),
          tags: normalizeSvgTags(rule.tags),
          includeNodeIds: normalizeNodeIds(rule.includeNodeIds),
          excludeNodeIds: normalizeNodeIds(rule.excludeNodeIds),
        }
      : undefined;
  const pluginId = validatePluginId(obj.pluginId) ? obj.pluginId : undefined;
  const pluginEntry = validatePluginRelPath(obj.pluginEntry) ? obj.pluginEntry : 'index.html';
  const pluginState = normalizePluginState(obj.pluginState);
  const title =
    typeof obj.title === 'string'
      ? obj.title
          .replace(/[\r\n\t]+/g, ' ')
          .trim()
          .slice(0, 80)
      : '';
  const stageZoom = bounded(obj.stageZoom, 0.5, 4);
  const playbackSpeed = bounded(obj.playbackSpeed, 0.25, 2);
  return {
    schema: 1,
    title: title || fallbackTitle,
    sceneType,
    background,
    ...(pluginId ? { pluginId, pluginEntry } : {}),
    ...(pluginState ? { pluginState } : {}),
    ...(sceneUrl ? { sceneUrl } : {}),
    ...(hasExplicitBoundList || boundNodeIds.length > 0 ? { boundNodeIds } : {}),
    ...(bindingRule ? { bindingRule } : {}),
    ...(stageZoom !== undefined ? { stageZoom } : {}),
    ...(playbackSpeed !== undefined ? { playbackSpeed } : {}),
    ...(typeof obj.autoPlay === 'boolean' ? { autoPlay: obj.autoPlay } : {}),
  };
}

export function validateSandboxSpecStrict(raw: unknown): SvgSandboxSpec {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new SvgStoreError('舞台配置必须是 JSON 对象。', 400, 'INVALID_SANDBOX');
  }
  return normalizeSandboxSpec(raw);
}
