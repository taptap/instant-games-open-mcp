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
  | 'audio';
/**
 * Omitted keeps the current page; false hides an entry. connectors, spriteGen, imageTools and audio
 * are opt-in (true). imageTools (Web appearance only) adds 裁剪 / 旋转 90° / 水平翻转 / 垂直翻转 to image cards.
 * spriteGen (Web appearance only) shows 「生成精灵」 when the host also provides startSpriteGen, and
 * mirrors sprite-gen progress into sprite groups through store.readProjectJson.
 * audio (Local host only) enables audio/voice cards, timeline segment visualization, trim editing,
 * sync-play, and local Seed Audio 1.5 workflows without affecting Web hosts.
 */
export type CanvasPageFeatures = Partial<Record<CanvasPageFeature, boolean>>;
export function canvasFeatureEnabled(
  host: { features?: CanvasPageFeatures },
  feature: CanvasPageFeature
): boolean {
  const value = host.features?.[feature];
  // Cutout used to ride on imageEditing; hosts that never set it keep that coupling.
  if (feature === 'cutout' && value === undefined)
    return canvasFeatureEnabled(host, 'imageEditing');
  return (
    feature === 'connectors' ||
    feature === 'spriteGen' ||
    feature === 'imageTools' ||
    feature === 'audio'
  )
    ? value === true
    : value !== false;
}
