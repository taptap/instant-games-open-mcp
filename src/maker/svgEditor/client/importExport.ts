import {
  canvas,
  canvasSettingsBtn,
  canvasSettingsPanel,
  confirmDeliverBtn,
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
  world,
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
import { formatBytes, rawSvgUrl, renderArtboards } from './artboardView.js';
import { askConfirm } from './dialogs.js';
import { setArtboardNotice } from './artboardFeedback.js';
import { createCardFeedback } from './cardFeedback.js';
import { imageAsPng } from './systemClipboard.js';

export function setImportOpen(open: boolean) {
  importPanel.hidden = !open;
  importSvgBtn.dataset.open = String(open);
  if (open) {
    deliverPanel.hidden = true;
    composePanel.hidden = true;
    shortcutsPanel.hidden = true;
    canvasSettingsPanel.hidden = true;
    canvasSettingsBtn.setAttribute('aria-expanded', 'false');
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
  dropY?: number,
  replaceId?: string,
  batch = false
) {
  let pending: HTMLElement | undefined;
  let disposeFeedback: (() => void) | undefined;
  let uploading = false;
  const startedCanvasId = state.doc?.id;
  try {
    const mime = file.type || 'image/png';
    if (!/^image\/(png|jpeg|jpg|webp|gif)$/i.test(mime)) {
      if (batch) throw new Error('不支持此图片格式');
      showToast('仅支持 PNG、JPG、WebP 或 GIF 图片。', 'error');
      return false;
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('读取图片失败。'));
      reader.readAsDataURL(file);
    });
    const dims = await new Promise<{ w: number; h: number }>((resolve, reject) => {
      const probe = new Image();
      probe.onload = () => resolve({ w: probe.naturalWidth || 320, h: probe.naturalHeight || 320 });
      probe.onerror = () => reject(new Error('无法解码这张图片'));
      probe.src = dataUrl;
    });
    if (state.doc?.id !== startedCanvasId) return false;
    const current = await ensureCanvas();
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
    if (startedCanvasId && current.id !== startedCanvasId) return false;
    if (!replaceId && !batch) {
      pending = document.createElement('div');
      pending.className = 'item-image-box image-upload-preview';
      Object.assign(pending.style, {
        left: Math.round(cx - w / 2) + 'px',
        top: Math.round(cy - h / 2) + 'px',
        width: w + 'px',
        height: h + 'px',
      });
      world.append(pending);
      const feedback = createCardFeedback(pending);
      feedback.show({ label: '上传参考图', tone: 'active' });
      disposeFeedback = feedback.dispose;
    }
    state.savingCount += 1;
    uploading = true;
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
    if (state.doc?.id !== current.id) return false;
    const prior = replaceId
      ? state.doc.items?.find((entry) => entry.id === replaceId && entry.type === 'image')
      : undefined;
    if (replaceId && !prior) return false;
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
    if (prior?.type === 'image') {
      prior.imagePath = item.imagePath;
      prior.name = item.name;
      prior.naturalWidth = item.naturalWidth;
      prior.naturalHeight = item.naturalHeight;
    } else {
      ensureItems().push(item);
      setSingleSelection(item.id);
    }
    setImportOpen(false);
    renderAll();
    queueSave();
    setStatus('已保存到 ' + state.editorInfo.storageHint, 'saved');
    if (!batch) showToast(prior ? '已替换参考图' : '已添加参考图');
    return true;
  } catch (error) {
    if (batch) throw error;
    setStatus('导入图片失败', 'error');
    showToast('导入图片失败，请检查图片后重试。', 'error');
    return false;
  } finally {
    disposeFeedback?.();
    pending?.remove();
    if (uploading) state.savingCount = Math.max(0, state.savingCount - 1);
  }
}

async function readLocalFile(file: File, dropX?: number, dropY?: number, batch = false) {
  if (
    !/\.svg$/i.test(file.name) &&
    file.type !== 'image/svg+xml' &&
    /^image\/(png|jpeg|jpg|webp|gif)$/i.test(file.type)
  ) {
    return importImageFile(file, file.name, dropX, dropY, undefined, batch);
  }
  const startedCanvasId = state.doc?.id;
  try {
    const content = await file.text();
    if (state.doc?.id !== startedCanvasId) return false;
    const current = await ensureCanvas();
    const canvasId = current.id;
    return (
      (await runSerializedMutation(canvasId, '导入 SVG…', async () => {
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
        if (!batch) showToast('已导入 ' + file.name);
        return true;
      })) === true
    );
  } catch (error) {
    if (batch) throw error;
    setStatus('导入失败', 'error');
    showToast((error as Error).message || '导入本地文件失败。', 'error');
    return false;
  }
}

export function isCanvasImportFile(file: File) {
  return (
    /\.(svg|png|jpe?g|webp|gif)$/i.test(file.name) ||
    /^image\/(svg\+xml|png|jpeg|jpg|webp|gif)$/i.test(file.type)
  );
}

export async function importLocalFiles(files: readonly File[], dropX?: number, dropY?: number) {
  if (!files.length) return;
  const expectedCanvas = state.doc?.id;
  const canvasId = (
    await ensureCanvas().catch((error: Error) => {
      showToast(error.message || '无法打开导入目标画布', 'error');
      return null;
    })
  )?.id;
  if (!canvasId || state.doc?.id !== canvasId || (expectedCanvas && expectedCanvas !== canvasId))
    return;
  const viewport = canvas.getBoundingClientRect();
  const [x, y] =
    typeof dropX === 'number' && typeof dropY === 'number'
      ? [dropX, dropY]
      : clientToWorld(viewport.left + viewport.width / 2, viewport.top + viewport.height / 2);
  const report = document.createElement('div');
  report.className = 'batch-import-report';
  report.setAttribute('role', 'status');
  canvas.append(report);
  const outcomes = new Map<number, { success: boolean; title: string }>();
  function summarize() {
    const failed = [...outcomes.values()]
      .filter((entry) => !entry.success)
      .map((entry) => entry.title);
    const done = outcomes.size - failed.length;
    const waiting = files.length - outcomes.size;
    const message =
      `导入成功 ${done} 项 · 失败 ${failed.length} 项` + (waiting ? ` · 等待 ${waiting} 项` : '');
    report.textContent = failed.length ? message + ' · ' + failed.join('、') : message;
    report.title = report.textContent;
    if (!waiting && !failed.length) {
      window.setTimeout(() => report.remove(), 4200);
    }
  }
  const tasks = files.map((file, index) => {
    const left = Math.round(x + ((index % 3) - 1) * 225);
    const top = Math.round(y + Math.floor(index / 3) * 120);
    const surface = document.createElement('div');
    surface.className = 'canvas-import-preview';
    surface.style.left = left + 'px';
    surface.style.top = top + 'px';
    world.append(surface);
    const feedback = createCardFeedback(surface);
    const dispose = () => {
      feedback.dispose();
      surface.remove();
    };
    const run = async () => {
      if (state.doc?.id !== canvasId || !surface.isConnected) return dispose();
      outcomes.delete(index);
      summarize();
      feedback.show({ label: '正在导入 · ' + file.name, tone: 'active' });
      try {
        let usableFile = file;
        if (!file.type && /\.(png|jpe?g|webp|gif)$/i.test(file.name)) {
          const ext = file.name.split('.').at(-1)!.toLowerCase();
          usableFile = new File([file], file.name, {
            type: 'image/' + (ext === 'jpg' ? 'jpeg' : ext),
          });
        }
        const picture = /^image\/(png|jpeg|jpg|webp|gif)$/i.test(usableFile.type);
        if (
          !(await readLocalFile(
            usableFile,
            picture ? left + 100 : left,
            picture ? top + 50 : top,
            true
          ))
        )
          throw new Error('导入未完成');
        outcomes.set(index, { success: true, title: file.name });
        dispose();
      } catch (error) {
        if (state.doc?.id !== canvasId || !surface.isConnected) return dispose();
        const title = file.name;
        outcomes.set(index, { success: false, title });
        feedback.show({
          label: '导入失败 · ' + title,
          detail: error instanceof Error ? error.message : undefined,
          tone: 'error',
          action: { label: '重试', run: () => void run() },
          secondaryAction: {
            label: '移除',
            run: () => {
              dispose();
              if (!world.querySelector('.canvas-import-preview')) report.remove();
            },
          },
        });
      } finally {
        if (state.doc?.id === canvasId) summarize();
        else report.remove();
      }
    };
    return run();
  });
  await Promise.all(tasks);
  if (state.doc?.id === canvasId && !state.layoutDirty)
    setStatus(report.textContent || '导入结束', 'idle');
}

export async function importLocalFile(file: File, dropX?: number, dropY?: number) {
  await importLocalFiles([file], dropX, dropY);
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
  if (!state.doc || !node || confirmDeliverBtn.disabled) return;
  const targetPath = deliverPathInput.value.trim();
  if (!targetPath) {
    showToast('请输入目标路径，例如 assets/svg/icon.svg', 'error');
    return;
  }
  const canvasId = state.doc.id;
  confirmDeliverBtn.disabled = true;
  setArtboardNotice(canvasId, node.id, { feedback: { label: '交付中…', tone: 'active' } });
  renderArtboards();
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
      setArtboardNotice(canvasId, node.id, {
        feedback: { label: '已交付 · ' + result.assetPath },
        highlight: 'done',
      });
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
      setArtboardNotice(canvasId, node.id);
      renderArtboards();
      const ok = await askConfirm({
        title: '覆盖目标文件',
        message: `目标文件 ${targetPath} 已存在，确认覆盖写入吗？`,
        confirmLabel: '确认覆盖',
        danger: true,
      });
      if (
        state.doc?.id !== canvasId ||
        selectedNode()?.id !== node.id ||
        deliverPathInput.value.trim() !== targetPath
      )
        return;
      if (ok) {
        confirmDeliverBtn.disabled = false;
        return await confirmDeliver(true);
      } else {
        setArtboardNotice(canvasId, node.id, {
          feedback: { label: '已取消交付' },
          highlight: 'cancelled',
        });
        renderArtboards();
      }
      return;
    }
    if (state.doc?.id !== canvasId) return;
    setArtboardNotice(canvasId, node.id, {
      feedback: {
        label: '交付失败',
        tone: 'error',
        detail: err.message,
        action: {
          label: '重试',
          run: () => {
            if (selectedNode()?.id === node.id && deliverPathInput.value.trim() === targetPath)
              void confirmDeliver(overwrite);
          },
        },
      },
      highlight: 'failed',
    });
    renderArtboards();
    setStatus('交付失败', 'error');
    showToast(err.message || '交付 SVG 失败。', 'error');
  } finally {
    confirmDeliverBtn.disabled = false;
  }
}

const artboardExports = new Set<string>();

export async function downloadSelectedSvg() {
  const node = selectedNode();
  if (state.doc && node) await downloadArtboardSvg(state.doc.id, node);
}

async function downloadArtboardSvg(canvasId: string, node: SvgArtboardNode) {
  if (state.doc?.id !== canvasId || !state.doc.nodes.some((entry) => entry.id === node.id)) return;
  if (artboardExports.has(node.id)) return;
  artboardExports.add(node.id);
  setArtboardNotice(canvasId, node.id, { feedback: { label: '正在导出 SVG…', tone: 'active' } });
  renderArtboards();
  try {
    const response = await fetch(rawSvgUrl(canvasId, node));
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
    if (state.doc?.id === canvasId) {
      setArtboardNotice(canvasId, node.id, {
        feedback: { label: '已下载 · ' + link.download },
        highlight: 'done',
      });
      showToast('已下载 ' + link.download);
    }
  } catch (error) {
    if (state.doc?.id === canvasId) {
      setArtboardNotice(canvasId, node.id, {
        feedback: {
          label: '下载 SVG 失败',
          tone: 'error',
          action: {
            label: '重试',
            run: () => {
              void downloadArtboardSvg(canvasId, node);
            },
          },
        },
        highlight: 'failed',
      });
      showToast((error as Error).message || '下载 SVG 失败。', 'error');
    }
  } finally {
    artboardExports.delete(node.id);
    if (state.doc?.id === canvasId) renderArtboards();
  }
}

export async function copySelectedArtboardPng(canvasId: string, node: SvgArtboardNode) {
  try {
    const dprScale = Math.min(2, Math.max(1, window.devicePixelRatio || 2));
    const maxDim = Math.max(1, node.viewBox.width, node.viewBox.height);
    const scale = Math.min(dprScale, 4096 / maxDim);
    const w = Math.max(1, Math.round(node.viewBox.width * scale));
    const h = Math.max(1, Math.round(node.viewBox.height * scale));
    const png = fetch(rawSvgUrl(canvasId, node)).then(async (response) => {
      if (!response.ok) throw new Error('读取 SVG 失败。');
      return imageAsPng(await response.blob(), { width: w, height: h });
    });
    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
        showToast(`已复制透明 PNG（${w}×${h}）`);
        return;
      } catch {
        // The generated image remains available for download if the clipboard is unavailable.
      }
    }
    const pngUrl = URL.createObjectURL(await png);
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
  } catch (error) {
    showToast((error as Error).message || '复制透明 PNG 失败。', 'error');
  }
}

export function deleteSelectedArtboard() {
  deleteSelected();
}

const bundleExports = new Set<string>();

export async function exportCurrentCanvasBundleAction() {
  if (!state.doc) return;
  const doc = state.doc;
  if (bundleExports.has(doc.id)) return;
  bundleExports.add(doc.id);
  setCanvasMenuOpen(false);
  try {
    setStatus('打包分享画布…', 'saving');
    const res = await fetch(apiBase + '/canvases/' + encodeURIComponent(doc.id) + '/export-bundle');
    if (!res.ok) throw new Error('导出画布分享包失败');
    const text = await res.text();
    const blob = new Blob([text], { type: 'application/json; charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const safeName = (doc.title || 'maker-canvas').replace(/[\\/:*?"<>|]+/g, '-').slice(0, 48);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeName}.smc`;
    document.body.append(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    setStatus('已保存到 ' + state.editorInfo.storageHint, 'saved');
    showToast('已导出 ' + a.download);
  } catch (error) {
    setStatus('打包失败', 'error', {
      label: '重试',
      run: () => {
        if (state.doc?.id === doc.id) void exportCurrentCanvasBundleAction();
      },
    });
    showToast((error as Error).message || '导出画布 .smc 失败。', 'error');
  } finally {
    bundleExports.delete(doc.id);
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
