/**
 * 内置模板的模型预览数据（共享实现）
 *
 * 媒体读取由宿主注入：本地注入 Node 示例资源读取器，Web 注入自身资源服务。
 * 本文件不依赖 fs，也不依赖 src/maker。
 */

import samples from '../presets/templateModelData.json';
import { CanvasStoreError } from '../core/errors.js';

export interface TemplateModelPreviewDeps {
  readDemoResource: (resourceId: string) => Promise<Uint8Array>;
  demoResourceInfo: (resourceId: string) => { type: string; size: number };
}

const VOXEL_TEMPLATE_ID = '7e1cb6ad-732f-4dc3-a951-000000000004';

export async function readVoxelExampleImage(
  type: 'model-views' | 'model',
  deps: TemplateModelPreviewDeps
) {
  const { resourceId } = type === 'model-views' ? samples.voxel.views : samples.voxel.poster;
  return {
    bytes: await deps.readDemoResource(resourceId),
    type: deps.demoResourceInfo(resourceId).type,
  };
}

export async function readBuiltinTemplateModel(
  id: string,
  filename: string | null,
  deps: TemplateModelPreviewDeps,
  example?: 'voxel'
) {
  if (example !== 'voxel' && id !== VOXEL_TEMPLATE_ID)
    throw new CanvasStoreError('此模板没有模型预览。', 404, 'NOT_FOUND');
  const sample = example === 'voxel' ? samples.voxel : samples.character;
  const files: Record<string, string | { resourceId: string }> = sample.files;
  if (filename !== null) {
    if (!Object.prototype.hasOwnProperty.call(files, filename))
      throw new CanvasStoreError('文件不属于此模板的模型预览。', 404, 'NOT_FOUND');
    const file = files[filename];
    return {
      bytes:
        typeof file === 'string'
          ? decodeBase64(file)
          : await deps.readDemoResource(file.resourceId),
      type: filename.endsWith('.jpg')
        ? 'image/jpeg'
        : filename.endsWith('.png')
          ? 'image/png'
          : 'application/octet-stream',
    };
  }
  return {
    bytes: new TextEncoder().encode(
      JSON.stringify({
        model: sample.model,
        files: Object.entries(files).map(([path, data]) => ({
          path,
          size:
            typeof data === 'string'
              ? base64ByteLength(data)
              : deps.demoResourceInfo(data.resourceId).size,
        })),
      })
    ),
    type: 'application/json; charset=utf-8',
  };
}

function base64ByteLength(value: string): number {
  return decodeBase64(value).length;
}

/** 只依赖标准 `atob`：Node 18+ 与浏览器都提供，避免引入 Node 类型。 */
function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}
