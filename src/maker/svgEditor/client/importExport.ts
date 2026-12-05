import {
  canvas,
  composePanel,
  deliverPanel,
  deliverPathInput,
  importPanel,
  importSvgBtn,
  projectSvgFilter,
  projectSvgList,
  projectSvgSection,
  refreshProjectSvgsBtn,
  shortcutsPanel,
} from './editorDom.js';
import { renderCanvasMenu, setCanvasMenuOpen } from './canvasMenu.js';
import { deleteSelected, positionSelectionBar, pushUndoSnapshot } from './canvasSelection.js';
import {
  activateCanvas,
  beginCanvasNavigation,
  ensureCanvas,
  flushCanvasBeforeNavigation,
  mergeServerCanvasResponse,
  queueSave,
  runSerializedMutation,
} from './canvasPersistence.js';
import {
  apiBase,
  ensureItems,
  makeItemId,
  selectedNode,
  setSingleSelection,
  state,
} from './editorState.js';
import { apiJson, setStatus, showToast } from './api.js';
import type {
  ProjectSvgEntry,
  SvgArtboardNode,
  SvgCanvasDocument,
  SvgImageItem,
} from '../model.js';
import { renderAll } from './editorView.js';
import { clientToWorld, fitAllNodes, focusNodeAt } from './camera.js';
import { formatBytes, rawSvgUrl } from './artboardView.js';
import { askConfirm } from './dialogs.js';

export function setImportOpen(open: boolean) {
  importPanel.hidden = !open;
  importSvgBtn.dataset.open = String(open);
  if (open) {
    deliverPanel.hidden = true;
    composePanel.hidden = true;
    shortcutsPanel.hidden = true;
    setCanvasMenuOpen(false);
  }
  positionSelectionBar();
}

export async function createBlankSvg() {
  try {
    const current = await ensureCanvas();
    const canvasId = current.id;
    await runSerializedMutation(canvasId, '保存中…', async () => {
      if (!state.doc || state.doc.id !== canvasId) return;
      const title = '新建 SVG ' + (state.doc.nodes.length + 1);
      const result = await apiJson<{ canvas: SvgCanvasDocument; node: SvgArtboardNode }>(
        '/canvases/' + encodeURIComponent(canvasId) + '/artboards',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title,
            width: 256,
            height: 256,
            expectedRevision: state.doc.revision,
          }),
        }
      );
      if (state.doc?.id !== canvasId) return;
      mergeServerCanvasResponse(result.canvas, { addedNodeIds: [result.node.id] });
      setSingleSelection(result.node.id);
      renderAll();
      focusNodeAt(result.node);
      setStatus(
        state.layoutDirty ? '存在待保存本地改动…' : '已保存到 ' + state.editorInfo.storageHint,
        state.layoutDirty ? 'saving' : 'saved'
      );
      showToast('已新建画板：' + result.node.title);
    });
  } catch (error) {
    setStatus('创建失败', 'error');
    showToast((error as Error).message || '新建 SVG 失败。', 'error');
  }
}

async function importFromProject(assetPath: string) {
  try {
    const current = await ensureCanvas();
    const canvasId = current.id;
    await runSerializedMutation(canvasId, '导入中…', async () => {
      if (!state.doc || state.doc.id !== canvasId) return;
      const result = await apiJson<{ canvas: SvgCanvasDocument; node: SvgArtboardNode }>(
        '/canvases/' + encodeURIComponent(canvasId) + '/import',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ assetPath, expectedRevision: state.doc.revision }),
        }
      );
      if (state.doc?.id !== canvasId) return;
      mergeServerCanvasResponse(result.canvas, { addedNodeIds: [result.node.id] });
      setSingleSelection(result.node.id);
      setImportOpen(false);
      renderAll();
      focusNodeAt(result.node);
      setStatus(
        state.layoutDirty ? '存在待保存本地改动…' : '已保存到 ' + state.editorInfo.storageHint,
        state.layoutDirty ? 'saving' : 'saved'
      );
      showToast('已导入 ' + assetPath);
    });
  } catch (error) {
    setStatus('导入失败', 'error');
    showToast((error as Error).message || '导入项目 SVG 失败。', 'error');
  }
}

export async function importImageFile(
  file: File | Blob,
  nameHint?: string,
  dropX?: number,
  dropY?: number
) {
  try {
    const mime = file.type || 'image/png';
    if (!/^image\/(png|jpeg|jpg|webp|gif)$/i.test(mime)) {
      showToast('仅支持 PNG、JPG、WebP 或 GIF 图片。', 'error');
      return;
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('读取图片失败。'));
      reader.readAsDataURL(file);
    });
    const dims = await new Promise<{ w: number; h: number }>((resolve) => {
      const probe = new Image();
      probe.onload = () => resolve({ w: probe.naturalWidth || 320, h: probe.naturalHeight || 320 });
      probe.onerror = () => resolve({ w: 320, h: 320 });
      probe.src = dataUrl;
    });
    const current = await ensureCanvas();
    state.savingCount += 1;
    setStatus('上传参考图…', 'saving');
    const saved = await apiJson<{ imagePath: string }>(
      '/canvases/' + encodeURIComponent(current.id) + '/images',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dataBase64: dataUrl,
          mimeType: mime,
          name: nameHint || (file instanceof File ? file.name : '粘贴参考图'),
        }),
      }
    );
    if (state.doc?.id !== current.id) return;
    const maxEdge = 460;
    const scale = Math.min(1, maxEdge / Math.max(1, dims.w, dims.h));
    const w = Math.max(48, Math.round(dims.w * scale));
    const h = Math.max(48, Math.round(dims.h * scale));
    const [cx, cy] =
      typeof dropX === 'number' && typeof dropY === 'number'
        ? [dropX, dropY]
        : clientToWorld(
            canvas.getBoundingClientRect().left + canvas.clientWidth / 2,
            canvas.getBoundingClientRect().top + canvas.clientHeight / 2
          );
    const item: SvgImageItem = {
      id: makeItemId('img'),
      type: 'image',
      x: Math.round(cx - w / 2),
      y: Math.round(cy - h / 2),
      width: w,
      height: h,
      imagePath: saved.imagePath,
      name: (nameHint || (file instanceof File ? file.name : '参考图')).slice(0, 64),
      naturalWidth: dims.w,
      naturalHeight: dims.h,
    };
    pushUndoSnapshot();
    ensureItems().push(item);
    setSingleSelection(item.id);
    setImportOpen(false);
    renderAll();
    queueSave();
    setStatus('已保存到 ' + state.editorInfo.storageHint, 'saved');
    showToast('已添加参考图片：' + (item.name || '参考图'));
  } catch (error) {
    setStatus('导入图片失败', 'error');
    showToast((error as Error).message || '导入图片失败。', 'error');
  } finally {
    state.savingCount = Math.max(0, state.savingCount - 1);
  }
}

export async function importLocalFile(file: File, dropX?: number, dropY?: number) {
  if (
    !/\.svg$/i.test(file.name) &&
    file.type !== 'image/svg+xml' &&
    /^image\/(png|jpeg|jpg|webp|gif)$/i.test(file.type)
  ) {
    await importImageFile(file, file.name, dropX, dropY);
    return;
  }
  try {
    const content = await file.text();
    const current = await ensureCanvas();
    const canvasId = current.id;
    await runSerializedMutation(canvasId, '导入中…', async () => {
      if (!state.doc || state.doc.id !== canvasId) return;
      const result = await apiJson<{ canvas: SvgCanvasDocument; node: SvgArtboardNode }>(
        '/canvases/' + encodeURIComponent(canvasId) + '/import',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            filename: file.name,
            content,
            expectedRevision: state.doc.revision,
            ...(typeof dropX === 'number' ? { x: Math.round(dropX) } : {}),
            ...(typeof dropY === 'number' ? { y: Math.round(dropY) } : {}),
          }),
        }
      );
      if (state.doc?.id !== canvasId) return;
      mergeServerCanvasResponse(result.canvas, { addedNodeIds: [result.node.id] });
      setSingleSelection(result.node.id);
      setImportOpen(false);
      renderAll();
      if (typeof dropX !== 'number') focusNodeAt(result.node);
      setStatus(
        state.layoutDirty ? '存在待保存本地改动…' : '已保存到 ' + state.editorInfo.storageHint,
        state.layoutDirty ? 'saving' : 'saved'
      );
      showToast('已导入 ' + file.name);
    });
  } catch (error) {
    setStatus('导入失败', 'error');
    showToast((error as Error).message || '导入本地文件失败。', 'error');
  }
}

export function renderProjectSvgList() {
  const query = projectSvgFilter.value.trim().toLowerCase();
  const filtered = query
    ? state.projectSvgs.filter((item) => item.path.toLowerCase().includes(query))
    : state.projectSvgs;
  projectSvgList.replaceChildren();
  if (filtered.length === 0) {
    const p = document.createElement('p');
    p.className = 'layer-empty';
    p.textContent =
      state.projectSvgs.length === 0 ? '项目 assets/ 中暂未发现 .svg 文件' : '没有匹配的 SVG 文件';
    projectSvgList.append(p);
    return;
  }
  for (const item of filtered) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'project-svg-item';

    const lastSlash = item.path.lastIndexOf('/');
    const dir = lastSlash >= 0 ? item.path.slice(0, lastSlash) : '';
    const main = document.createElement('span');
    main.className = 'project-svg-main';
    const nameSpan = document.createElement('span');
    nameSpan.className = 'project-svg-name';
    nameSpan.textContent = item.name;
    const dirSpan = document.createElement('span');
    dirSpan.className = 'project-svg-dir';
    dirSpan.textContent = dir;
    main.append(nameSpan, dirSpan);

    const sizeSpan = document.createElement('span');
    sizeSpan.className = 'project-svg-size';
    sizeSpan.textContent = formatBytes(item.byteSize);

    btn.append(main, sizeSpan);
    btn.addEventListener('click', () => {
      void importFromProject(item.path);
    });
    projectSvgList.append(btn);
  }
}

export async function refreshProjectSvgs() {
  if (state.editorInfo.mode !== 'project') return;
  try {
    const result = await apiJson<{ files: ProjectSvgEntry[] }>('/project-svgs');
    state.projectSvgs = result.files;
    state.projectSvgsLoaded = true;
    renderProjectSvgList();
  } catch (error) {
    showToast((error as Error).message || '读取项目 SVG 列表失败。', 'error');
  }
}

export function openImportPanel() {
  const next = importPanel.hidden;
  setImportOpen(next);
  if (next && state.editorInfo.mode === 'project') {
    projectSvgSection.hidden = false;
    refreshProjectSvgsBtn.hidden = false;
    if (!state.projectSvgsLoaded) void refreshProjectSvgs();
    else renderProjectSvgList();
    projectSvgFilter.focus();
  }
}

export function openDeliverPanel() {
  const node = selectedNode();
  if (!node || state.editorInfo.mode !== 'project') return;
  setImportOpen(false);
  setCanvasMenuOpen(false);
  const defaultSlug =
    node.title
      .replace(/\.svg$/i, '')
      .replace(/[^\p{L}\p{N}_-]+/gu, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '') || 'untitled';
  deliverPathInput.value = node.deliveredAssetPath || `assets/svg/${defaultSlug}.svg`;
  deliverPanel.hidden = false;
  positionSelectionBar();
  deliverPathInput.focus();
  deliverPathInput.select();
}

export async function confirmDeliver(overwrite = false) {
  const node = selectedNode();
  if (!state.doc || !node) return;
  const targetPath = deliverPathInput.value.trim();
  if (!targetPath) {
    showToast('请输入目标路径，例如 assets/svg/icon.svg', 'error');
    return;
  }
  const canvasId = state.doc.id;
  try {
    await runSerializedMutation(canvasId, '交付中…', async () => {
      if (!state.doc || state.doc.id !== canvasId) return;
      const result = await apiJson<{
        canvas: SvgCanvasDocument;
        node: SvgArtboardNode;
        assetPath: string;
      }>(
        '/canvases/' +
          encodeURIComponent(canvasId) +
          '/artboards/' +
          encodeURIComponent(node.id) +
          '/deliver',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ targetPath, overwrite }),
        }
      );
      if (state.doc?.id !== canvasId) return;
      mergeServerCanvasResponse(result.canvas, { updatedNodeIds: [node.id] });
      deliverPanel.hidden = true;
      renderAll();
      setStatus(
        state.layoutDirty ? '存在待保存本地改动…' : '已保存到 ' + state.editorInfo.storageHint,
        state.layoutDirty ? 'saving' : 'saved'
      );
      showToast('已交付到 ' + result.assetPath);
    });
  } catch (error) {
    const err = error as Error & { code?: string };
    if (err.code === 'TARGET_EXISTS' && !overwrite) {
      setStatus('待确认', 'idle');
      const ok = await askConfirm({
        title: '覆盖目标文件',
        message: `目标文件 ${targetPath} 已存在，确认覆盖写入吗？`,
        confirmLabel: '确认覆盖',
        danger: true,
      });
      if (ok) {
        void confirmDeliver(true);
      }
      return;
    }
    setStatus('交付失败', 'error');
    showToast(err.message || '交付 SVG 失败。', 'error');
  }
}

export async function downloadSelectedSvg() {
  const node = selectedNode();
  if (!state.doc || !node) return;
  try {
    const response = await fetch(rawSvgUrl(state.doc.id, node));
    if (!response.ok) throw new Error('读取 SVG 失败。');
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = (node.title.replace(/\.svg$/i, '') || 'untitled') + '.svg';
    document.body.append(link);
    try {
      link.click();
    } finally {
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    }
  } catch (error) {
    showToast((error as Error).message || '下载 SVG 失败。', 'error');
  }
}

export async function copySelectedArtboardPng() {
  const node = selectedNode();
  if (!state.doc || !node) return;
  try {
    const response = await fetch(rawSvgUrl(state.doc.id, node));
    if (!response.ok) throw new Error('读取 SVG 失败。');
    const svgText = await response.text();
    const svgBlob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    const svgUrl = URL.createObjectURL(svgBlob);
    try {
      const img = new Image();
      img.decoding = 'async';
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('SVG 栅格化失败。'));
        img.src = svgUrl;
      });
      const dprScale = Math.min(2, Math.max(1, window.devicePixelRatio || 2));
      const maxDim = Math.max(1, node.viewBox.width, node.viewBox.height);
      const scale = Math.min(dprScale, 4096 / maxDim);
      const w = Math.max(1, Math.round(node.viewBox.width * scale));
      const h = Math.max(1, Math.round(node.viewBox.height * scale));
      const offscreen = document.createElement('canvas');
      offscreen.width = w;
      offscreen.height = h;
      const ctx = offscreen.getContext('2d');
      if (!ctx) throw new Error('无法初始化 PNG 绘制上下文。');
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      const pngBlob = await new Promise<Blob>((resolve, reject) => {
        offscreen.toBlob((blob) => {
          if (blob) resolve(blob);
          else reject(new Error('生成透明 PNG 失败。'));
        }, 'image/png');
      });
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        try {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
          showToast(`已复制透明 PNG（${w}×${h}）`);
          return;
        } catch {
          // Clipboard permission or activation rejected: fall through to download the generated PNG blob.
        }
      }
      const pngUrl = URL.createObjectURL(pngBlob);
      const link = document.createElement('a');
      link.href = pngUrl;
      link.download = (node.title.replace(/\.svg$/i, '') || 'untitled') + '.png';
      document.body.append(link);
      try {
        link.click();
      } finally {
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(pngUrl), 60_000);
      }
      showToast(`剪贴板不可用，已下载透明 PNG（${w}×${h}）`);
    } finally {
      URL.revokeObjectURL(svgUrl);
    }
  } catch (error) {
    showToast((error as Error).message || '复制透明 PNG 失败。', 'error');
  }
}

export function deleteSelectedArtboard() {
  deleteSelected();
}

export async function exportCurrentCanvasBundleAction() {
  if (!state.doc) return;
  setCanvasMenuOpen(false);
  try {
    setStatus('打包分享画布…', 'saving');
    const res = await fetch(
      apiBase + '/canvases/' + encodeURIComponent(state.doc.id) + '/export-bundle'
    );
    if (!res.ok) throw new Error('导出画布分享包失败');
    const text = await res.text();
    const blob = new Blob([text], { type: 'application/json; charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const safeName = (state.doc.title || 'maker-canvas')
      .replace(/[\\/:*?"<>|]+/g, '-')
      .slice(0, 48);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeName}.smc`;
    document.body.append(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    setStatus('已保存到 ' + state.editorInfo.storageHint, 'saved');
    showToast('已导出便携画布 .smc 文件（含全部 SVG、布局与内嵌 iframe 插件）');
  } catch (error) {
    setStatus('导出失败', 'error');
    showToast((error as Error).message || '导出画布 .smc 失败。', 'error');
  }
}

export async function importCanvasBundleFile(file: File) {
  setCanvasMenuOpen(false);
  const navGen = beginCanvasNavigation();
  try {
    const ok = await flushCanvasBeforeNavigation(navGen);
    if (!ok) return;
    setStatus('导入 .smc 画布…', 'saving');
    const text = await file.text();
    const parsed = JSON.parse(text) as Record<string, unknown>;
    const result = await apiJson<{ canvas: SvgCanvasDocument }>('/canvases/import-bundle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(parsed),
    });
    if (navGen !== state.canvasNavGen) {
      renderCanvasMenu();
      return;
    }
    activateCanvas(result.canvas, true);
    renderCanvasMenu();
    fitAllNodes(false);
    showToast(`已导入画布「${result.canvas.title}」（含内嵌 SVG 与 iframe 插件）`);
  } catch (error) {
    setStatus('导入失败', 'error');
    showToast(
      (error as Error).message || '导入画布失败，请确认为有效的 .smc / JSON 文件。',
      'error'
    );
  }
}
