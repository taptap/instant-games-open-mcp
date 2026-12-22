import {
  canvasSupportsPlatform,
  type CanvasPlatform,
  type CanvasPlatformScope,
} from '../contracts/platform.js';

export type CanvasCapability =
  | 'imageGeneration'
  | 'videoGeneration'
  | 'recognition'
  | 'model'
  | 'templateExchange'
  | 'uiArchive';

/** Omitted entries retain the existing host behavior; unavailable never implies fallback. */
export type CanvasHostCapabilities = Partial<
  Record<CanvasCapability, CanvasPlatformScope & { available: boolean; reason?: string }>
>;

export function canvasCapabilityReason(
  host: { platform?: CanvasPlatform; capabilities?: CanvasHostCapabilities },
  capability: CanvasCapability
): string | undefined {
  const value = host.capabilities?.[capability];
  if (value && !canvasSupportsPlatform(value, host.platform))
    return value.reason || '此功能不适用于当前平台。';
  return value?.available === false ? value.reason || '当前宿主尚未接入此能力。' : undefined;
}
/** Presentation only: commands are not filtered, so hosts exposing execute must whitelist them. */
export type CanvasPageFeature =
  | 'templates'
  | 'uiRecognition'
  | 'video'
  | 'sequence'
  | 'model3d'
  | 'uiEditor'
  | 'resourceExport'
  | 'sections'
  | 'imageEditing'
  | 'cutout'
  | 'connectors'
  | 'spriteGen'
  | 'imageTools'
  | 'uiSplit'
  | 'winter'
  | 'audio';

/**
 * Single source of truth for each page feature's platform scope.
 * Omitted `platforms` means both `'local'` and `'web'`.
 * Features scoped to `['web']` are automatically blocked on `'local'` hosts without
 * needing ad-hoc `if (canvasWeb)` or per-host boilerplate.
 */
export const CANVAS_FEATURE_PLATFORMS: Record<CanvasPageFeature, CanvasPlatformScope> = {
  winter: {},
  templates: {},
  uiRecognition: {},
  video: {},
  sequence: {},
  model3d: {},
  uiEditor: {},
  resourceExport: {},
  sections: {},
  imageEditing: {},
  cutout: {},
  connectors: {},
  spriteGen: { platforms: ['web'] },
  imageTools: { platforms: ['web'] },
  // TODO(web): Enable audio once the Web host provides audio import and editing.
  audio: { platforms: ['local'] },
  uiSplit: { platforms: ['web'] },
};

/**
 * Omitted keeps the current page; false hides an entry. connectors, spriteGen, imageTools, winter and audio are
 * opt-in (true). Web-only entries declared in CANVAS_FEATURE_PLATFORMS (`spriteGen`, `imageTools`,
 * `uiSplit`) are automatically disabled when `host.platform` / `host.store.platform` is `'local'`.
 */
export type CanvasPageFeatures = Partial<Record<CanvasPageFeature, boolean>>;
export function canvasFeatureEnabled(
  host: {
    platform?: CanvasPlatform;
    store?: { platform?: CanvasPlatform };
    features?: CanvasPageFeatures;
  },
  feature: CanvasPageFeature
): boolean {
  const platform = host.platform ?? host.store?.platform;
  const scope = CANVAS_FEATURE_PLATFORMS[feature];
  if (scope?.platforms && platform !== undefined && !canvasSupportsPlatform(scope, platform))
    return false;
  const value = host.features?.[feature];
  // Cutout used to ride on imageEditing; hosts that never set it keep that coupling.
  if (feature === 'cutout' && value === undefined)
    return canvasFeatureEnabled(host, 'imageEditing');
  return feature === 'connectors' ||
    feature === 'spriteGen' ||
    feature === 'imageTools' ||
    feature === 'winter' ||
    feature === 'audio'
    ? value === true
    : value !== false;
}
