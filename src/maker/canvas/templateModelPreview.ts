/**
 * 兼容入口：实现已迁到 packages/maker-canvas/src/modelPreview。
 *
 * 共享实现返回 `Uint8Array`，本地调用方沿用 `Buffer`（HTTP 路由直接写字节、
 * 测试用 `toString()` 读 JSON），因此这里转换回 Buffer 并保持原签名。
 */

import {
  readBuiltinTemplateModel as readSharedTemplateModel,
  readVoxelExampleImage as readSharedVoxelExampleImage,
  type TemplateModelPreviewDeps,
} from '../../../packages/maker-canvas/src/modelPreview.js';
import { readDemoResource, demoResourceInfo } from '../demoResources.js';

const deps: TemplateModelPreviewDeps = {
  readDemoResource: (resourceId) => readDemoResource(resourceId),
  demoResourceInfo: (resourceId) => demoResourceInfo(resourceId),
};

export async function readVoxelExampleImage(type: 'model-views' | 'model') {
  const result = await readSharedVoxelExampleImage(type, deps);
  return { ...result, bytes: Buffer.from(result.bytes) };
}

export async function readBuiltinTemplateModel(
  id: string,
  filename: string | null,
  example?: 'voxel'
) {
  const result = await readSharedTemplateModel(id, filename, deps, example);
  return { ...result, bytes: Buffer.from(result.bytes) };
}
