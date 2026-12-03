/**
 * 模板封面与模板模型（共享入口）
 *
 * 只导出封面与模板模型相关的构建函数，供宿主生成模板列表和预览。
 */

export {
  templateCoverNode,
  templateCoverSource,
  templateCoverFrame,
  templateCoverAnimation,
  isBuiltinCanvasTemplate,
  createCanvasTemplateModel,
} from './browser/templates.js';
export type {
  CanvasTemplateCoverAnimation,
  CanvasTemplateSummary,
  CanvasTemplatePage,
} from './contracts.js';
