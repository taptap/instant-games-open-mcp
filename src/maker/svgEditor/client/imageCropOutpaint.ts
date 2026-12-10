/**
 * Interactive Crop & Outpaint Overlays for Image Cards (`SvgImageItem`).
 *
 * - Crop: interactive pixel-exact frame (free or locked ratio), commit as new linked card
 *   or replace current card via `/images/:itemId/replace` (preserving undo).
 * - Outpaint: directional pixel padding controls + aspect-ratio target presets + live
 *   padded preview, uploads padded base artifact, and submits durable async `outpaint` job.
 */

import type {
  ImageCapabilitiesResponse,
  ImageJobRecord,
  SvgImageCropRect,
  SvgImageOutpaintPads,
  SvgImageProviderKind,
} from '../imageContract.js';
import type { SvgCanvasDocument, SvgImageItem } from '../model.js';
import { apiJson, showToast } from './api.js';
import { mergeServerCanvasResponse } from './canvasPersistence.js';
import { pushUndoSnapshot } from './canvasSelection.js';
import { getCanvasPreference } from './canvasSettings.js';
import { apiBase, setSingleSelection, state } from './editorState.js';
import { renderAll, syncSelectionDom } from './editorView.js';
import { canvasImageUrl } from './imageCard.js';
import {
  createStableRequestId,
  probeCanvasImageProviders,
  replaceCanvasImageItem,
  resolveOperationCapability,
  uploadCanvasImageArtifact,
  watchCanvasImageJobs,
} from './imageJobsClient.js';
import { bakeImageCardToPngBase64, buildOutpaintCanvasPngBase64 } from './imageProcessEngine.js';
import { fitWorldRectInCanvas } from './navigation.js';

let activeOverlayCleanup: (() => void) | null = null;

export function closeImageCropOutpaintModal(): void {
  if (!activeOverlayCleanup) return;
  const fn = activeOverlayCleanup;
  activeOverlayCleanup = null;
  fn();
}

const CROP_RATIOS: Array<{ id: string; label: string; ratio: number | null }> = [
  { id: 'free', label: '自由', ratio: null },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
  { id: '9:16', label: '9:16', ratio: 9 / 16 },
  { id: '4:3', label: '4:3', ratio: 4 / 3 },
  { id: '3:4', label: '3:4', ratio: 3 / 4 },
];

function formatModalImageName(item: SvgImageItem): string {
  const raw = (item.name || '').trim();
  if (!raw) return '图片素材';
  if (/^[0-9a-f_-]{24,}$/i.test(raw)) return `图片 #${raw.slice(-6)}`;
  return raw;
}

export function openImageCropModal(item: SvgImageItem): void {
  if (!state.doc || !item.imagePath) return;
  closeImageCropOutpaintModal();

  const originCanvasId = state.doc.id;
  const sourceUrl = canvasImageUrl(apiBase, originCanvasId, item.imagePath);
  const natW = Math.max(1, Math.round(item.naturalWidth || item.width));
  const natH = Math.max(1, Math.round(item.naturalHeight || item.height));

  // Crop rect in normalized [0..1] coordinates
  let crop = { x: 0.08, y: 0.08, w: 0.84, h: 0.84 };
  let lockedRatio: number | null = null;
  let disposed = false;

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop img-tool-backdrop';
  const card = document.createElement('section');
  card.className = 'modal-card img-tool-modal';
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', '裁剪图片');

  const head = document.createElement('div');
  head.className = 'img-tool-head';
  const title = document.createElement('h3');
  title.textContent = `裁剪 · ${formatModalImageName(item)}`;
  title.title = item.name || '图片素材';
  const dimReadout = document.createElement('span');
  dimReadout.className = 'img-tool-dim';
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'mini-icon-btn';
  closeBtn.setAttribute('aria-label', '关闭');
  closeBtn.textContent = '×';
  head.append(title, dimReadout, closeBtn);

  // Aspect ratio strip
  const ratioBar = document.createElement('div');
  ratioBar.className = 'img-tool-ratios';
  const ratioBtns: HTMLButtonElement[] = [];

  const stage = document.createElement('div');
  stage.className = 'img-crop-stage';
  const imgWrap = document.createElement('div');
  imgWrap.className = 'img-crop-wrap';
  const previewImg = document.createElement('img');
  previewImg.src = sourceUrl;
  previewImg.alt = item.name || '裁剪预览';
  previewImg.draggable = false;
  previewImg.className = 'img-crop-img';

  const frame = document.createElement('div');
  frame.className = 'img-crop-frame';
  const handles: Array<{ pos: string; el: HTMLDivElement }> = [];
  for (const pos of ['nw', 'ne', 'sw', 'se'] as const) {
    const h = document.createElement('div');
    h.className = `img-crop-handle img-crop-handle-${pos}`;
    h.dataset.handle = pos;
    frame.append(h);
    handles.push({ pos, el: h });
  }
  imgWrap.append(previewImg, frame);
  stage.append(imgWrap);

  const clampCrop = () => {
    crop.w = Math.max(0.05, Math.min(1, crop.w));
    crop.h = Math.max(0.05, Math.min(1, crop.h));
    crop.x = Math.max(0, Math.min(1 - crop.w, crop.x));
    crop.y = Math.max(0, Math.min(1 - crop.h, crop.y));
  };

  const toPixelRect = (): SvgImageCropRect => ({
    x: Math.round(crop.x * natW),
    y: Math.round(crop.y * natH),
    width: Math.max(1, Math.round(crop.w * natW)),
    height: Math.max(1, Math.round(crop.h * natH)),
  });

  const syncFrame = () => {
    clampCrop();
    frame.style.left = `${(crop.x * 100).toFixed(2)}%`;
    frame.style.top = `${(crop.y * 100).toFixed(2)}%`;
    frame.style.width = `${(crop.w * 100).toFixed(2)}%`;
    frame.style.height = `${(crop.h * 100).toFixed(2)}%`;
    const px = toPixelRect();
    dimReadout.textContent = `${px.width} × ${px.height}px (${px.x}, ${px.y})`;
  };

  const applyRatioPreset = (ratio: number | null) => {
    lockedRatio = ratio;
    if (ratio !== null) {
      // Fit centered crop matching target pixel aspect ratio
      const imgAspect = natW / natH;
      const targetNormAspect = ratio / imgAspect;
      let w = crop.w;
      let h = w / targetNormAspect;
      if (h > 0.92) {
        h = 0.92;
        w = h * targetNormAspect;
      }
      if (w > 0.92) {
        w = 0.92;
        h = w / targetNormAspect;
      }
      crop = {
        x: Math.max(0, (1 - w) / 2),
        y: Math.max(0, (1 - h) / 2),
        w: Math.min(1, w),
        h: Math.min(1, h),
      };
    }
    syncFrame();
  };

  for (const preset of CROP_RATIOS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'image-gen-pill';
    b.textContent = preset.label;
    b.setAttribute('aria-pressed', String(preset.id === 'free'));
    b.addEventListener('click', () => {
      for (const other of ratioBtns) other.setAttribute('aria-pressed', String(other === b));
      applyRatioPreset(preset.ratio);
    });
    ratioBtns.push(b);
    ratioBar.append(b);
  }

  // Drag / resize interactions
  let dragMode: 'move' | 'nw' | 'ne' | 'sw' | 'se' | null = null;
  let dragStartX = 0;
  let dragStartY = 0;
  let startCrop = { ...crop };

  frame.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    const target = ev.target as HTMLElement | null;
    const h = target?.dataset.handle as 'nw' | 'ne' | 'sw' | 'se' | undefined;
    dragMode = h ?? 'move';
    dragStartX = ev.clientX;
    dragStartY = ev.clientY;
    startCrop = { ...crop };
    try {
      frame.setPointerCapture(ev.pointerId);
    } catch {
      /* ignore */
    }
  });

  frame.addEventListener('pointermove', (ev) => {
    if (!dragMode) return;
    const rect = imgWrap.getBoundingClientRect();
    if (rect.width <= 1 || rect.height <= 1) return;
    const dx = (ev.clientX - dragStartX) / rect.width;
    const dy = (ev.clientY - dragStartY) / rect.height;

    if (dragMode === 'move') {
      crop.x = Math.max(0, Math.min(1 - startCrop.w, startCrop.x + dx));
      crop.y = Math.max(0, Math.min(1 - startCrop.h, startCrop.y + dy));
      syncFrame();
      return;
    }

    let x1 = startCrop.x;
    let y1 = startCrop.y;
    let x2 = startCrop.x + startCrop.w;
    let y2 = startCrop.y + startCrop.h;
    if (dragMode === 'nw' || dragMode === 'sw') x1 = Math.max(0, Math.min(x2 - 0.05, x1 + dx));
    if (dragMode === 'ne' || dragMode === 'se') x2 = Math.min(1, Math.max(x1 + 0.05, x2 + dx));
    if (dragMode === 'nw' || dragMode === 'ne') y1 = Math.max(0, Math.min(y2 - 0.05, y1 + dy));
    if (dragMode === 'sw' || dragMode === 'se') y2 = Math.min(1, Math.max(y1 + 0.05, y2 + dy));

    if (lockedRatio !== null) {
      const targetNormAspect = lockedRatio / (natW / natH);
      const w = x2 - x1;
      const h = Math.max(0.05, Math.min(1, w / targetNormAspect));
      if (dragMode === 'nw' || dragMode === 'ne') y1 = Math.max(0, y2 - h);
      else y2 = Math.min(1, y1 + h);
      const actualH = y2 - y1;
      const actualW = actualH * targetNormAspect;
      if (dragMode === 'nw' || dragMode === 'sw') x1 = Math.max(0, x2 - actualW);
      else x2 = Math.min(1, x1 + actualW);
    }

    crop = { x: x1, y: y1, w: Math.max(0.05, x2 - x1), h: Math.max(0.05, y2 - y1) };
    syncFrame();
  });

  const endDrag = (ev: PointerEvent) => {
    if (!dragMode) return;
    dragMode = null;
    if (frame.hasPointerCapture(ev.pointerId)) frame.releasePointerCapture(ev.pointerId);
  };
  frame.addEventListener('pointerup', endDrag);
  frame.addEventListener('pointercancel', endDrag);

  const footer = document.createElement('div');
  footer.className = 'img-tool-footer';
  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'img-insp-flat-btn';
  cancelBtn.textContent = '取消';
  const replaceBtn = document.createElement('button');
  replaceBtn.type = 'button';
  replaceBtn.className = 'img-insp-flat-btn';
  replaceBtn.textContent = '原地替换';
  replaceBtn.disabled = Boolean(item.locked);
  const newCardBtn = document.createElement('button');
  newCardBtn.type = 'button';
  newCardBtn.className = 'image-gen-submit';
  newCardBtn.textContent = '输出为新图卡';
  footer.append(cancelBtn, replaceBtn, newCardBtn);

  card.append(head, ratioBar, stage, footer);
  backdrop.append(card);
  document.body.append(backdrop);
  syncFrame();

  const onKey = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      closeImageCropOutpaintModal();
    }
  };
  const onExternalClose = () => closeImageCropOutpaintModal();
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('maker-canvas-switch', onExternalClose);
  backdrop.addEventListener('pointerdown', (ev) => {
    if (ev.target === backdrop) closeImageCropOutpaintModal();
  });
  closeBtn.addEventListener('click', closeImageCropOutpaintModal);
  cancelBtn.addEventListener('click', closeImageCropOutpaintModal);

  activeOverlayCleanup = () => {
    disposed = true;
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('maker-canvas-switch', onExternalClose);
    backdrop.remove();
  };

  const runCrop = async (mode: 'new' | 'replace') => {
    if (!state.doc || state.doc.id !== originCanvasId) return;
    const pixelRect = toPixelRect();
    newCardBtn.disabled = true;
    replaceBtn.disabled = true;
    try {
      const baked = await bakeImageCardToPngBase64({
        sourceUrl,
        crop: pixelRect,
        maxDimension: 'original',
        format: 'png',
      });
      if (disposed || state.doc?.id !== originCanvasId) return;
      if (mode === 'replace') {
        pushUndoSnapshot();
        const res = await replaceCanvasImageItem(originCanvasId, item.id, {
          dataBase64: baked.dataBase64,
          mimeType: 'image/png',
          name: item.name,
          expectedRevision: state.doc.revision,
        });
        if (state.doc?.id === originCanvasId && mergeServerCanvasResponse(res.canvas)) {
          renderAll();
          syncSelectionDom();
          showToast(`已原地裁剪（${baked.width}×${baked.height}），可 Ctrl+Z 撤销`);
          closeImageCropOutpaintModal();
        }
      } else {
        const displayScale = Math.min(1, 460 / Math.max(1, baked.width, baked.height));
        const res = await apiJson<{ canvas: SvgCanvasDocument; item: SvgImageItem }>(
          '/canvases/' + encodeURIComponent(originCanvasId) + '/images/new/complete',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name: `${item.name || '图片'} · 裁剪`,
              dataBase64: baked.dataBase64,
              mimeType: 'image/png',
              provider: 'local',
              operation: 'edit',
              sourceItemId: item.id,
              linkFrom: { fromId: item.id, label: '裁剪' },
              x: Math.round(item.x + item.width + 64),
              y: Math.round(item.y),
              width: Math.max(48, Math.round(baked.width * displayScale)),
              height: Math.max(48, Math.round(baked.height * displayScale)),
              expectedRevision: state.doc.revision,
            }),
          }
        );
        if (state.doc?.id === originCanvasId && mergeServerCanvasResponse(res.canvas)) {
          setSingleSelection(res.item.id);
          renderAll();
          syncSelectionDom();
          fitWorldRectInCanvas(res.item, true);
          showToast(`已生成裁剪图卡（${baked.width}×${baked.height}）`);
          closeImageCropOutpaintModal();
        }
      }
    } catch (err) {
      showToast((err as Error).message || '裁剪失败', 'error');
      if (!disposed) {
        newCardBtn.disabled = false;
        replaceBtn.disabled = Boolean(item.locked);
      }
    }
  };

  newCardBtn.addEventListener('click', () => void runCrop('new'));
  replaceBtn.addEventListener('click', () => void runCrop('replace'));
}

export function openImageOutpaintModal(item: SvgImageItem): void {
  if (!state.doc || !item.imagePath) return;
  closeImageCropOutpaintModal();

  const originCanvasId = state.doc.id;
  const sourceUrl = canvasImageUrl(apiBase, originCanvasId, item.imagePath);
  const natW = Math.max(1, Math.round(item.naturalWidth || item.width));
  const natH = Math.max(1, Math.round(item.naturalHeight || item.height));
  let disposed = false;
  let requestId = createStableRequestId();

  const pads: SvgImageOutpaintPads = {
    top: 0,
    right: Math.round(natW * 0.25),
    bottom: 0,
    left: Math.round(natW * 0.25),
  };

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop img-tool-backdrop';
  const card = document.createElement('section');
  card.className = 'modal-card img-tool-modal img-outpaint-modal';
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', '扩图');

  const head = document.createElement('div');
  head.className = 'img-tool-head';
  const title = document.createElement('h3');
  title.textContent = `扩图 · ${formatModalImageName(item)}`;
  title.title = item.name || '图片素材';
  const dimReadout = document.createElement('span');
  dimReadout.className = 'img-tool-dim';
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'mini-icon-btn';
  closeBtn.setAttribute('aria-label', '关闭');
  closeBtn.textContent = '×';
  head.append(title, dimReadout, closeBtn);

  // Quick presets
  const presetBar = document.createElement('div');
  presetBar.className = 'img-tool-ratios';

  // Visual preview box showing original centered inside expanded frame
  const previewWrap = document.createElement('div');
  previewWrap.className = 'img-outpaint-preview';
  const outerBox = document.createElement('div');
  outerBox.className = 'img-outpaint-outer';
  const innerImg = document.createElement('img');
  innerImg.src = sourceUrl;
  innerImg.alt = item.name || '扩图预览';
  innerImg.draggable = false;
  innerImg.className = 'img-outpaint-inner';
  outerBox.append(innerImg);
  previewWrap.append(outerBox);

  // 4-side numeric pad inputs
  const padGrid = document.createElement('div');
  padGrid.className = 'img-outpaint-pads';
  const padInputs: Record<'top' | 'right' | 'bottom' | 'left', HTMLInputElement> = {} as Record<
    'top' | 'right' | 'bottom' | 'left',
    HTMLInputElement
  >;
  for (const [side, label] of [
    ['top', '上扩 (px)'],
    ['right', '右扩 (px)'],
    ['bottom', '下扩 (px)'],
    ['left', '左扩 (px)'],
  ] as const) {
    const cell = document.createElement('label');
    cell.className = 'img-outpaint-pad-field';
    const lbl = document.createElement('span');
    lbl.textContent = label;
    const inp = document.createElement('input');
    inp.type = 'number';
    inp.min = '0';
    inp.max = '2048';
    inp.step = '32';
    inp.value = String(pads[side]);
    inp.addEventListener('input', () => {
      pads[side] = Math.max(0, Math.min(2048, Math.round(Number(inp.value) || 0)));
      requestId = createStableRequestId();
      syncOutpaintPreview();
    });
    padInputs[side] = inp;
    cell.append(lbl, inp);
    padGrid.append(cell);
  }

  const syncOutpaintPreview = () => {
    const totalW = natW + pads.left + pads.right;
    const totalH = natH + pads.top + pads.bottom;
    const scale = Math.min(280 / Math.max(1, totalW), 160 / Math.max(1, totalH));
    outerBox.style.width = `${Math.max(48, Math.round(totalW * scale))}px`;
    outerBox.style.height = `${Math.max(48, Math.round(totalH * scale))}px`;
    innerImg.style.left = `${(pads.left / totalW) * 100}%`;
    innerImg.style.top = `${(pads.top / totalH) * 100}%`;
    innerImg.style.width = `${(natW / totalW) * 100}%`;
    innerImg.style.height = `${(natH / totalH) * 100}%`;
    dimReadout.textContent = `${natW}×${natH} → ${totalW}×${totalH}px`;
  };

  const applyOutpaintPreset = (next: {
    top: number;
    right: number;
    bottom: number;
    left: number;
    targetAspectRatio?: string;
  }) => {
    pads.top = Math.max(0, Math.round(next.top));
    pads.right = Math.max(0, Math.round(next.right));
    pads.bottom = Math.max(0, Math.round(next.bottom));
    pads.left = Math.max(0, Math.round(next.left));
    pads.targetAspectRatio = next.targetAspectRatio;
    padInputs.top.value = String(pads.top);
    padInputs.right.value = String(pads.right);
    padInputs.bottom.value = String(pads.bottom);
    padInputs.left.value = String(pads.left);
    requestId = createStableRequestId();
    syncOutpaintPreview();
  };

  const presets: Array<{ label: string; run: () => void }> = [
    {
      label: '左右 +25%',
      run: () =>
        applyOutpaintPreset({
          top: 0,
          bottom: 0,
          left: Math.round(natW * 0.25),
          right: Math.round(natW * 0.25),
        }),
    },
    {
      label: '四周 +25%',
      run: () =>
        applyOutpaintPreset({
          top: Math.round(natH * 0.25),
          bottom: Math.round(natH * 0.25),
          left: Math.round(natW * 0.25),
          right: Math.round(natW * 0.25),
        }),
    },
    {
      label: '扩为 16:9',
      run: () => {
        const targetW = Math.max(natW, Math.round((natH * 16) / 9));
        const targetH = Math.max(natH, Math.round((targetW * 9) / 16));
        applyOutpaintPreset({
          left: Math.floor((targetW - natW) / 2),
          right: Math.ceil((targetW - natW) / 2),
          top: Math.floor((targetH - natH) / 2),
          bottom: Math.ceil((targetH - natH) / 2),
          targetAspectRatio: '16:9',
        });
      },
    },
    {
      label: '扩为 9:16',
      run: () => {
        const targetH = Math.max(natH, Math.round((natW * 16) / 9));
        const targetW = Math.max(natW, Math.round((targetH * 9) / 16));
        applyOutpaintPreset({
          left: Math.floor((targetW - natW) / 2),
          right: Math.ceil((targetW - natW) / 2),
          top: Math.floor((targetH - natH) / 2),
          bottom: Math.ceil((targetH - natH) / 2),
          targetAspectRatio: '9:16',
        });
      },
    },
    {
      label: '扩为 1:1',
      run: () => {
        const side = Math.max(natW, natH);
        applyOutpaintPreset({
          left: Math.floor((side - natW) / 2),
          right: Math.ceil((side - natW) / 2),
          top: Math.floor((side - natH) / 2),
          bottom: Math.ceil((side - natH) / 2),
          targetAspectRatio: '1:1',
        });
      },
    },
  ];
  for (const p of presets) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'image-gen-pill';
    b.textContent = p.label;
    b.addEventListener('click', p.run);
    presetBar.append(b);
  }

  const promptInput = document.createElement('textarea');
  promptInput.className = 'image-mask-prompt';
  promptInput.rows = 2;
  promptInput.value = '自然延展周围画面背景与光影，保持原主体内容与风格完全一致';
  promptInput.placeholder = '描述延展区域的内容与氛围…';
  promptInput.addEventListener('input', () => {
    requestId = createStableRequestId();
  });

  // Provider + model + paid confirmation
  let caps: ImageCapabilitiesResponse | null = null;
  let probing = true;
  let activeProvider: SvgImageProviderKind = getCanvasPreference('defaultImageProvider') || 'maker';
  const modeRow = document.createElement('div');
  modeRow.className = 'image-gen-inline-row';
  const modeLbl = document.createElement('span');
  modeLbl.className = 'image-gen-inline-label';
  modeLbl.textContent = '方式';
  const modeSeg = document.createElement('div');
  modeSeg.className = 'seg-group compact';
  const modelSelect = document.createElement('select');
  modelSelect.className = 'image-gen-select';
  const probeNote = document.createElement('div');
  probeNote.className = 'image-gen-hint';
  probeNote.textContent = '正在探测渠道能力…';

  const confirmWrap = document.createElement('label');
  confirmWrap.className = 'image-mask-confirm';
  confirmWrap.hidden = true;
  const confirmCb = document.createElement('input');
  confirmCb.type = 'checkbox';
  const confirmText = document.createElement('span');
  confirmWrap.append(confirmCb, confirmText);

  const modeBtns: Array<{ id: SvgImageProviderKind; btn: HTMLButtonElement }> = [];
  for (const [id, label] of [
    ['maker', '内置生图'],
    ['custom', '自定义 API'],
    ['mcp', '画布待办'],
  ] as const) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'seg-btn';
    b.textContent = label;
    b.addEventListener('click', () => {
      activeProvider = id;
      confirmCb.checked = false;
      requestId = createStableRequestId();
      syncProviderUi();
    });
    modeBtns.push({ id, btn: b });
    modeSeg.append(b);
  }
  modeRow.append(modeLbl, modeSeg);

  const footer = document.createElement('div');
  footer.className = 'img-tool-footer';
  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'img-insp-flat-btn';
  cancelBtn.textContent = '取消';
  const submitBtn = document.createElement('button');
  submitBtn.type = 'button';
  submitBtn.className = 'image-gen-submit';
  submitBtn.textContent = '提交扩图';
  footer.append(cancelBtn, submitBtn);

  const syncProviderUi = () => {
    for (const { id, btn } of modeBtns) {
      btn.setAttribute('aria-pressed', String(id === activeProvider));
    }
    const paid = activeProvider === 'maker' || activeProvider === 'custom';
    const opCap = resolveOperationCapability(caps, activeProvider, 'outpaint');
    modelSelect.replaceChildren();
    const models = opCap?.models ?? [];
    for (const m of models) {
      const opt = document.createElement('option');
      opt.value = m.id;
      opt.textContent = m.label || m.id;
      modelSelect.append(opt);
    }
    if (opCap?.defaultModel && models.some((m) => m.id === opCap.defaultModel)) {
      modelSelect.value = opCap.defaultModel;
    }
    modelSelect.hidden = !paid || models.length === 0;
    confirmWrap.hidden = !paid;
    if (probing && paid) {
      probeNote.textContent = '正在探测渠道能力，请稍候…';
      submitBtn.disabled = true;
    } else if (paid && !opCap?.available) {
      probeNote.textContent = opCap?.reason || '当前渠道不可用，请切换渠道或使用画布待办。';
      submitBtn.disabled = true;
    } else {
      const totalW = natW + pads.left + pads.right;
      const totalH = natH + pads.top + pads.bottom;
      probeNote.textContent = paid
        ? `将上传补边底图并以「${modelSelect.value || '默认模型'}」异步执行扩图（${totalW}×${totalH}）。`
        : '在右侧生成扩图待办卡槽，由外部 Agent 回填。';
      confirmText.textContent = `确认计费提交扩图（${activeProvider === 'maker' ? '内置生图' : '自定义 API'} · ${modelSelect.value || '默认模型'}）`;
      submitBtn.disabled = false;
    }
  };

  void probeCanvasImageProviders(originCanvasId)
    .then((res) => {
      if (disposed) return;
      caps = res;
      probing = false;
      syncProviderUi();
    })
    .catch(() => {
      if (disposed) return;
      probing = false;
      probeNote.textContent = '渠道探测失败，可切换画布待办或稍后重试。';
      syncProviderUi();
    });

  card.append(
    head,
    presetBar,
    previewWrap,
    padGrid,
    promptInput,
    modeRow,
    modelSelect,
    probeNote,
    confirmWrap,
    footer
  );
  backdrop.append(card);
  document.body.append(backdrop);
  syncOutpaintPreview();
  syncProviderUi();

  const onKey = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      closeImageCropOutpaintModal();
    }
  };
  const onExternalClose = () => closeImageCropOutpaintModal();
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('maker-canvas-switch', onExternalClose);
  backdrop.addEventListener('pointerdown', (ev) => {
    if (ev.target === backdrop) closeImageCropOutpaintModal();
  });
  closeBtn.addEventListener('click', closeImageCropOutpaintModal);
  cancelBtn.addEventListener('click', closeImageCropOutpaintModal);

  activeOverlayCleanup = () => {
    disposed = true;
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('maker-canvas-switch', onExternalClose);
    backdrop.remove();
  };

  submitBtn.addEventListener('click', async () => {
    if (!state.doc || state.doc.id !== originCanvasId) return;
    if (pads.top + pads.right + pads.bottom + pads.left <= 0) {
      showToast('请至少设置一个方向的扩图边距', 'error');
      return;
    }
    const prompt = promptInput.value.trim();
    if (!prompt) {
      promptInput.focus();
      showToast('请输入扩图描述');
      return;
    }
    const paid = activeProvider === 'maker' || activeProvider === 'custom';
    if (paid && !confirmCb.checked) {
      confirmWrap.classList.add('warn');
      showToast('请先勾选计费确认');
      return;
    }
    submitBtn.disabled = true;
    submitBtn.textContent = '提交中…';
    try {
      const padded = await buildOutpaintCanvasPngBase64({ sourceUrl, pads });
      const artifact = await uploadCanvasImageArtifact(originCanvasId, item.id, {
        kind: 'outpaint',
        dataBase64: padded.dataBase64,
        mimeType: 'image/png',
      });
      if (disposed || state.doc?.id !== originCanvasId) return;

      const totalW = natW + pads.left + pads.right;
      const totalH = natH + pads.top + pads.bottom;
      const scale = Math.min(1, 384 / Math.max(1, totalW, totalH));
      const cardW = Math.max(80, Math.round(totalW * scale));
      const cardH = Math.max(80, Math.round(totalH * scale));
      const opCap = resolveOperationCapability(caps, activeProvider, 'outpaint');
      const endpoint = paid
        ? '/canvases/' + encodeURIComponent(originCanvasId) + '/images/generate'
        : '/canvases/' + encodeURIComponent(originCanvasId) + '/images/reserve';

      const res = await apiJson<{
        canvas: SvgCanvasDocument;
        item: SvgImageItem;
        job?: ImageJobRecord;
      }>(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `${item.name || '图片'} · 扩图`,
          prompt,
          provider: activeProvider,
          providerFingerprint:
            opCap?.providerFingerprint ??
            caps?.[activeProvider === 'custom' ? 'custom' : 'maker']?.providerFingerprint,
          model: paid && !modelSelect.hidden ? modelSelect.value : undefined,
          operation: 'outpaint',
          sourceItemId: item.id,
          referenceItemIds: [item.id],
          outpaint: padded.pads,
          outpaintBaseArtifactId: artifact.artifactId,
          aspectRatio: pads.targetAspectRatio,
          targetSize: `${padded.width}x${padded.height}`,
          linkFrom: { fromId: item.id, label: '扩图' },
          x: Math.round(item.x + item.width + 64),
          y: Math.round(item.y),
          width: cardW,
          height: cardH,
          requestId,
          async: paid ? true : undefined,
          confirmed: paid ? true : undefined,
          expectedRevision: state.doc.revision,
        }),
      });
      if (state.doc?.id === originCanvasId && mergeServerCanvasResponse(res.canvas)) {
        setSingleSelection(res.item.id);
        renderAll();
        syncSelectionDom();
        fitWorldRectInCanvas(res.item, true);
        if (paid) watchCanvasImageJobs(originCanvasId);
        closeImageCropOutpaintModal();
        showToast(paid ? '扩图任务已提交，正在后台执行' : '已创建扩图待办卡槽');
      }
    } catch (err) {
      showToast(
        paid
          ? '请求中断或失败：请先查看画布与任务记录，勿重复扣费'
          : (err as Error).message || '扩图提交失败',
        'error'
      );
      if (!disposed) {
        submitBtn.disabled = false;
        submitBtn.textContent = '提交扩图';
        confirmCb.checked = false;
      }
    }
  });
}
