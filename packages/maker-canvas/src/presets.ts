/**
 * 内置画布模板与示例资源清单（共享入口）
 *
 * 模板定义、资源清单和模型示例数据都由本包维护；本地宿主与 Web 读取同一份来源。
 * JSON 数据经本地 const 重导出，由 tsc 直接派生自包含的 dist/types/presets.d.ts，
 * 既与原 JSON 结构 100% 等价，又不依赖未随包发布的原始 .json 相对路径。
 */

import demoResourcesManifestJson from './presets/demoResources.json';
import templateModelDataJson from './presets/templateModelData.json';
import presetDataJson from './presets/presetData.json';
import assetPresetDataJson from './presets/assetPresetData.json';
import modelPresetDataJson from './presets/modelPresetData.json';

export { canvasPresets, builtinCanvasTemplates } from './presets/presets.js';
export type { CanvasPreset } from './presets/presets.js';
export { createAssetPresets } from './presets/assetPresets.js';
export {
  demoResources,
  demoResourceReference,
  demoResourceIdFromReference,
  isDemoResourceReference,
  demoResourceInfo,
} from './presets/demoResources.js';
export type { DemoResource } from './presets/demoResources.js';

export const demoResourcesManifest = demoResourcesManifestJson;
export const templateModelData = templateModelDataJson;
export const presetData = presetDataJson;
export const assetPresetData = assetPresetDataJson;
export const modelPresetData = modelPresetDataJson;
