/**
 * 示例资源清单的纯数据访问（共享实现）
 *
 * 只读取同目录的 demoResources.json，不依赖 node:fs / node:path，可在 Node 与浏览器中直接使用。
 * 资源字节的下载、缓存与校验由宿主负责（本地见 src/maker/demoResources.ts）。
 */

import manifest from './demoResources.json';

export interface DemoResource {
  file: string;
  size: number;
  sha256: string;
  type: string;
  cdn?: string;
  thumbnail?: string;
}

export const demoResources = manifest.resources as Record<string, DemoResource>;

const resourceIdsByFile = new Map(
  Object.entries(demoResources).map(([id, entry]) => [entry.file, id])
);

export function demoResourceReference(id: string): string {
  return 'maker-demo/' + demoResourceInfo(id).file;
}

export function demoResourceIdFromReference(reference: string): string | undefined {
  if (!isDemoResourceReference(reference)) return;
  return resourceIdsByFile.get(reference.slice('maker-demo/'.length));
}

export function isDemoResourceReference(reference: string): boolean {
  return /^maker-demo\/[a-f0-9]{64}\.(?:png|jpg|webp|mp4|mov|webm|mp3|wav|ogg|m4a)$/.test(
    reference
  );
}

export function demoResourceInfo(id: string): DemoResource {
  const entry = Object.prototype.hasOwnProperty.call(demoResources, id)
    ? demoResources[id]
    : undefined;
  if (!entry || !/^[a-f0-9]{64}\.[a-z0-9]+$/.test(entry.file)) throw new Error('示例资源不存在。');
  return entry;
}
