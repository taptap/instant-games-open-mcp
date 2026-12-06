import type { SvgArtboardNode, SvgImageItem } from '../model.js';
import { apiJson, showToast } from './api.js';
import { apiBase, selectedIds, state } from './editorState.js';
import { canvasImageUrl } from './imageCard.js';

export function systemCopyAction(id: string) {
  const doc = state.doc;
  if (!doc) return;
  const node = doc.nodes.find((candidate) => candidate.id === id);
  if (node) return { label: '复制 SVG 文件', run: () => copyArtboardSvg(doc.id, node) };
  const item = doc.items?.find((candidate) => candidate.id === id);
  if (item?.type === 'image') {
    return { label: '复制图片', run: () => copyCanvasImage(doc.id, item) };
  }
  if (item?.type === 'sandbox') return { label: '复制验收台 ID', run: () => copyStageId(item.id) };
}

export function copySingleSelectionToSystemClipboard() {
  if (selectedIds.size !== 1) return false;
  const id = selectedIds.values().next().value;
  const action = id && systemCopyAction(id);
  if (!action) return false;
  void action.run();
  return true;
}

export async function copyStageId(stageId: string) {
  try {
    await navigator.clipboard.writeText(stageId);
    showToast('已复制验收台 ID');
  } catch {
    showToast('无法写入系统剪贴板。', 'error');
  }
}

async function readAsset(url: string, failure: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(failure);
  return response.blob();
}

export async function copyArtboardSvg(canvasId: string, node: SvgArtboardNode) {
  try {
    await apiJson(
      '/canvases/' +
        encodeURIComponent(canvasId) +
        '/artboards/' +
        encodeURIComponent(node.id) +
        '/copy-file',
      { method: 'POST' }
    );
    showToast('已复制 .svg 文件到系统剪贴板');
  } catch (error) {
    showToast((error as Error).message || '复制 SVG 文件失败。', 'error');
  }
}

export async function imageAsPng(blob: Blob, size?: { width: number; height: number }) {
  if (blob.type === 'image/png' && !size) return blob;
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const surface = document.createElement('canvas');
    surface.width = size?.width ?? image.naturalWidth;
    surface.height = size?.height ?? image.naturalHeight;
    const ctx = surface.getContext('2d');
    if (!ctx) throw new Error('无法初始化 PNG 绘制上下文。');
    ctx.drawImage(image, 0, 0, surface.width, surface.height);
    return await new Promise<Blob>((resolve, reject) => {
      surface.toBlob((png) => {
        if (png) resolve(png);
        else reject(new Error('生成 PNG 失败。'));
      }, 'image/png');
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function copyCanvasImage(canvasId: string, item: SvgImageItem) {
  try {
    if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
      throw new Error('当前浏览器无法写入图片剪贴板。');
    }
    const png = readAsset(canvasImageUrl(apiBase, canvasId, item.imagePath), '读取图片失败。').then(
      (blob) => imageAsPng(blob)
    );
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
    showToast('已复制图片到系统剪贴板');
  } catch (error) {
    showToast('复制图片失败。' + ((error as Error).message || ''), 'error');
  }
}
