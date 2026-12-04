/**
 * 内置画布模板与示例资源清单（共享入口）
 *
 * 模板定义、资源清单和模型示例数据都由本包维护；本地宿主与 Web 读取同一份来源。
 */

export { canvasPresets, builtinCanvasTemplates } from './presets/presets.js';
export type { CanvasPreset } from './presets/presets.js';
export { createAssetPresets } from './presets/assetPresets.js';
export { default as demoResourcesManifest } from './presets/demoResources.json';
export {
  demoResources,
  demoResourceReference,
  demoResourceIdFromReference,
  isDemoResourceReference,
  demoResourceInfo,
} from './presets/demoResources.js';
export type { DemoResource } from './presets/demoResources.js';
export { default as templateModelData } from './presets/templateModelData.json';
export { default as presetData } from './presets/presetData.json';
export { default as assetPresetData } from './presets/assetPresetData.json';
export { default as modelPresetData } from './presets/modelPresetData.json';
