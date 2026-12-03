/**
 * 3D 模型预览（共享入口）
 *
 * 展示页由构建期的自包含浏览器脚本产出，`dist/model-preview.mjs` 不需要额外依赖
 * 就能拼出完整页面。
 */

export { readCanvasModelMesh } from './modelPreview/modelMesh.js';
export type { CanvasModelMesh } from './modelPreview/modelMesh.js';
export { getCanvasModelPreviewHtml } from './modelPreview/modelPreviewPage.js';
export {
  readBuiltinTemplateModel,
  readVoxelExampleImage,
} from './modelPreview/templateModelPreview.js';
export type { TemplateModelPreviewDeps } from './modelPreview/templateModelPreview.js';
