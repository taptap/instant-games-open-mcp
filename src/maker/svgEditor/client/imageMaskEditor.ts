/**
 * In-Canvas Direct Circle / Brush + Eraser Inpaint Editor ("画圈修改").
 *
 * Improvements:
 *  - Brush + Eraser modes (preserving interior holes & multiple disjoint regions)
 *  - Pixel-exact PNG mask & region-annotated preview artifacts uploaded before submit
 *  - Capability-aware provider & model selector (`native-mask` vs `region-annotated` vs `bbox-prompt`)
 *  - Stable `requestId` + `providerFingerprint` passed to submission
 */

import type {
  ImageCapabilitiesResponse,
  SvgImageCropRect,
  SvgImageRegionMask,
} from '../imageContract.js';
import type { SvgImageItem } from '../model.js';
import { showToast } from './api.js';
import { canvas, world } from './editorDom.js';
import { apiBase, setSingleSelection, state } from './editorState.js';
import { syncSelectionDom } from './editorView.js';
import { canvasImageUrl } from './imageCard.js';
import {
  createStableRequestId,
  probeCanvasImageProviders,
  resolveOperationCapability,
  uploadCanvasImageArtifact,
} from './imageJobsClient.js';
import {
  computeNormalizedMaskBbox,
  renderMaskArtifactsFromStrokes,
  type MaskStroke,
  type MaskStrokePoint,
  type NormalizedMaskBbox,
} from './imageProcessEngine.js';
import { fitWorldRectInCanvas } from './navigation.js';

export {
  computeNormalizedMaskBbox,
  type MaskStroke,
  type MaskStrokePoint,
  type NormalizedMaskBbox,
};

export interface ImageMaskSubmission {
  prompt: string;
  maskBbox: NormalizedMaskBbox;
  pixelBbox?: SvgImageCropRect;
  regionMask?: SvgImageRegionMask;
  provider: 'mcp' | 'maker' | 'custom';
  model?: string;
  providerFingerprint?: string;
  requestId: string;
  confirmedPaid: boolean;
}

interface ActiveInCanvasMaskSession {
  itemId: string;
  paintCanvas: HTMLCanvasElement;
  bar: HTMLElement;
  cleanup: () => void;
}

let activeMaskSession: ActiveInCanvasMaskSession | null = null;

export function isInCanvasMaskEditing(): boolean {
  return activeMaskSession !== null;
}

export function exitInCanvasImageMaskEdit(): void {
  if (!activeMaskSession) return;
  const cur = activeMaskSession;
  activeMaskSession = null;
  cur.cleanup();
}

export function openImageMaskEditorModal(options: {
  item: SvgImageItem;
  defaultProvider: 'mcp' | 'maker' | 'custom';
  onSubmit: (submission: ImageMaskSubmission) => Promise<void> | void;
}): () => void {
  exitInCanvasImageMaskEdit();

  const item = options.item;
  const originCanvasId = state.doc?.id || '';
  setSingleSelection(item.id);
  syncSelectionDom();

  const itemEl = world.querySelector<HTMLElement>(
    `.canvas-item[data-item-id="${CSS.escape(item.id)}"]`
  );
  const imageBox = itemEl?.querySelector<HTMLElement>('.item-image-box');
  if (!itemEl || !imageBox) {
    showToast('未找到图片卡片，请重新选中后再试', 'error');
    return () => {};
  }

  fitWorldRectInCanvas(item, true);
  canvas.dataset.imageMaskEdit = 'true';
  itemEl.dataset.editingMask = 'true';

  const drawW = Math.max(160, Math.round(item.width));
  const drawH = Math.max(120, Math.round(item.height));

  const paintCanvas = document.createElement('canvas');
  paintCanvas.className = 'image-mask-paint in-canvas-mask-paint';
  paintCanvas.width = drawW;
  paintCanvas.height = drawH;
  paintCanvas.setAttribute('aria-label', `画圈涂抹修改 · ${item.name || '图片'}`);
  imageBox.append(paintCanvas);

  const bar = document.createElement('div');
  bar.className = 'chrome in-canvas-mask-bar';
  bar.setAttribute('role', 'region');
  bar.setAttribute('aria-label', `画圈修改 · ${item.name || '图片'}`);

  let brushRadius = Math.max(10, Math.round(Math.min(drawW, drawH) * 0.07));
  let toolMode: 'paint' | 'erase' = 'paint';
  const strokes: MaskStroke[] = [];
  let activeStroke: MaskStroke | null = null;
  let activeProvider: 'mcp' | 'maker' | 'custom' = options.defaultProvider;
  let caps: ImageCapabilitiesResponse | null = null;
  let probing = true;
  let requestId = createStableRequestId();
  let disposed = false;

  const badgeEl = document.createElement('span');
  badgeEl.className = 'image-mask-region-badge';
  badgeEl.textContent = '在图片上涂抹圈选';

  // Brush / Eraser toggle (always inline horizontal)
  const toolGroup = document.createElement('div');
  toolGroup.className = 'seg-group compact in-canvas-mask-tools';
  const paintToolBtn = document.createElement('button');
  paintToolBtn.type = 'button';
  paintToolBtn.className = 'seg-btn';
  paintToolBtn.textContent = '涂抹';
  paintToolBtn.setAttribute('aria-pressed', 'true');
  const eraseToolBtn = document.createElement('button');
  eraseToolBtn.type = 'button';
  eraseToolBtn.className = 'seg-btn';
  eraseToolBtn.textContent = '橡皮';
  eraseToolBtn.setAttribute('aria-pressed', 'false');
  paintToolBtn.addEventListener('click', () => {
    toolMode = 'paint';
    paintToolBtn.setAttribute('aria-pressed', 'true');
    eraseToolBtn.setAttribute('aria-pressed', 'false');
  });
  eraseToolBtn.addEventListener('click', () => {
    toolMode = 'erase';
    paintToolBtn.setAttribute('aria-pressed', 'false');
    eraseToolBtn.setAttribute('aria-pressed', 'true');
  });
  toolGroup.append(paintToolBtn, eraseToolBtn);

  const sizeWrap = document.createElement('label');
  sizeWrap.className = 'in-canvas-mask-size';
  const sizeLbl = document.createElement('span');
  sizeLbl.textContent = '画笔';
  const sizeInput = document.createElement('input');
  sizeInput.type = 'range';
  sizeInput.min = '6';
  sizeInput.max = '48';
  sizeInput.value = String(brushRadius);
  const sizeVal = document.createElement('span');
  sizeVal.className = 'in-canvas-mask-size-val';
  sizeVal.textContent = `${brushRadius}px`;
  sizeInput.addEventListener('input', () => {
    brushRadius = Number(sizeInput.value) || 16;
    sizeVal.textContent = `${brushRadius}px`;
  });
  sizeWrap.append(sizeLbl, sizeInput, sizeVal);

  const undoBtn = document.createElement('button');
  undoBtn.type = 'button';
  undoBtn.className = 'svg-layout-bar-btn';
  undoBtn.textContent = '撤销';

  const clearBtn = document.createElement('button');
  clearBtn.type = 'button';
  clearBtn.className = 'svg-layout-bar-btn';
  clearBtn.textContent = '清空';

  const topSpacer = document.createElement('span');
  topSpacer.className = 'in-canvas-mask-spacer';

  const promptInput = document.createElement('input');
  promptInput.type = 'text';
  promptInput.className = 'in-canvas-mask-input';
  promptInput.placeholder = '输入圈选区域要修改的内容…';
  promptInput.addEventListener('input', () => {
    requestId = createStableRequestId();
  });

  const modeSelect = document.createElement('select');
  modeSelect.className = 'canvas-pref-select in-canvas-mask-mode';
  modeSelect.setAttribute('aria-label', '执行方式');

  const modelSelect = document.createElement('select');
  modelSelect.className = 'canvas-pref-select in-canvas-mask-model';
  modelSelect.setAttribute('aria-label', '改图模型');
  modelSelect.hidden = true;

  const capTag = document.createElement('span');
  capTag.className = 'image-mask-cap-tag';

  const confirmWrap = document.createElement('label');
  confirmWrap.className = 'image-mask-confirm';
  const confirmCb = document.createElement('input');
  confirmCb.type = 'checkbox';
  const confirmTxt = document.createElement('span');
  confirmTxt.textContent = '确认扣费';
  confirmWrap.append(confirmCb, confirmTxt);
  confirmWrap.hidden = true;

  const submitBtn = document.createElement('button');
  submitBtn.type = 'button';
  submitBtn.className = 'svg-layout-bar-btn primary';
  submitBtn.textContent = '提交修改';

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'svg-layout-bar-btn';
  copyBtn.textContent = '复制';
  copyBtn.title = '复制圈选区域修改提示词';

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'svg-layout-bar-btn in-canvas-mask-exit';
  cancelBtn.textContent = '退出 (Esc)';

  const syncModeUi = () => {
    const makerAvail = Boolean(resolveOperationCapability(caps, 'maker', 'inpaint')?.available);
    const customAvail = Boolean(resolveOperationCapability(caps, 'custom', 'inpaint')?.available);

    modeSelect.replaceChildren();
    const entries: Array<{ id: 'maker' | 'custom' | 'mcp'; label: string; enabled: boolean }> = [
      {
        id: 'maker',
        label: probing ? '内置生图（探测中…）' : makerAvail ? '内置生图改图' : '内置生图（未就绪）',
        enabled: probing || makerAvail,
      },
      {
        id: 'custom',
        label: probing
          ? '自定义 API（探测中…）'
          : customAvail
            ? '自定义 API 改图'
            : '自定义 API（未配置）',
        enabled: probing || customAvail,
      },
      { id: 'mcp', label: '仅建待办 (MCP)', enabled: true },
    ];
    for (const e of entries) {
      const opt = document.createElement('option');
      opt.value = e.id;
      opt.textContent = e.label;
      opt.disabled = !e.enabled;
      modeSelect.append(opt);
    }
    modeSelect.value = activeProvider;

    const paid = activeProvider === 'maker' || activeProvider === 'custom';
    const opCap = resolveOperationCapability(caps, activeProvider, 'inpaint');
    const models = opCap?.models ?? [];
    modelSelect.replaceChildren();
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

    if (!paid) {
      capTag.textContent = '待办占位 · 含蒙版';
      confirmWrap.hidden = true;
      confirmCb.checked = false;
      submitBtn.disabled = false;
      submitBtn.textContent = '创建待办';
      return;
    }

    confirmWrap.hidden = false;
    if (probing) {
      capTag.textContent = '探测能力中…';
      submitBtn.disabled = true;
      submitBtn.textContent = '探测中…';
      return;
    }
    if (!opCap?.available) {
      capTag.textContent = '渠道不可用';
      submitBtn.disabled = true;
      submitBtn.textContent = '渠道不可用';
      return;
    }
    const modeName =
      opCap.maskSupport === 'native'
        ? '原生蒙版'
        : opCap.maskSupport === 'region-annotated'
          ? '区域参考'
          : '描述改图';
    capTag.textContent = modeName;
    confirmTxt.textContent = '确认扣费';
    submitBtn.disabled = false;
    submitBtn.textContent = '执行改图';
  };

  modeSelect.addEventListener('change', () => {
    activeProvider = modeSelect.value as 'mcp' | 'maker' | 'custom';
    confirmCb.checked = false;
    requestId = createStableRequestId();
    syncModeUi();
  });
  modelSelect.addEventListener('change', () => {
    confirmCb.checked = false;
    requestId = createStableRequestId();
    syncModeUi();
  });

  const topRow = document.createElement('div');
  topRow.className = 'in-canvas-mask-row top';
  topRow.append(toolGroup, sizeWrap, undoBtn, clearBtn, badgeEl, topSpacer, capTag, cancelBtn);

  const bottomRow = document.createElement('div');
  bottomRow.className = 'in-canvas-mask-row bottom';
  bottomRow.append(promptInput, modeSelect, modelSelect, confirmWrap, copyBtn, submitBtn);

  bar.append(topRow, bottomRow);
  canvas.append(bar);

  syncModeUi();
  if (originCanvasId) {
    void probeCanvasImageProviders(originCanvasId)
      .then((info) => {
        if (disposed || state.doc?.id !== originCanvasId) return;
        caps = info;
        probing = false;
        syncModeUi();
      })
      .catch(() => {
        if (!disposed) {
          probing = false;
          syncModeUi();
        }
      });
  }

  const mapToOriginalImageBbox = (box: NormalizedMaskBbox): NormalizedMaskBbox => {
    const adj = item.adjustments;
    const rot = (((adj?.rotateDeg ?? 0) % 360) + 360) % 360;
    const natW = Math.max(1, item.naturalWidth || drawW);
    const natH = Math.max(1, item.naturalHeight || drawH);
    const effW = rot === 90 || rot === 270 ? natH : natW;
    const effH = rot === 90 || rot === 270 ? natW : natH;
    const scale = Math.min(drawW / effW, drawH / effH);
    const renW = effW * scale;
    const renH = effH * scale;
    const offX = (drawW - renW) / 2;
    const offY = (drawH - renH) / 2;
    const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
    const u1 = clamp01((box.x * drawW - offX) / Math.max(1, renW));
    const v1 = clamp01((box.y * drawH - offY) / Math.max(1, renH));
    const u2 = clamp01(((box.x + box.width) * drawW - offX) / Math.max(1, renW));
    const v2 = clamp01(((box.y + box.height) * drawH - offY) / Math.max(1, renH));
    const corners: Array<[number, number]> = [
      [u1, v1],
      [u2, v1],
      [u2, v2],
      [u1, v2],
    ].map(([u, v]) => {
      let x = adj?.flipX ? 1 - u : u;
      let y = adj?.flipY ? 1 - v : v;
      if (rot === 90) [x, y] = [y, 1 - x];
      else if (rot === 180) [x, y] = [1 - x, 1 - y];
      else if (rot === 270) [x, y] = [1 - y, x];
      return [clamp01(x), clamp01(y)];
    });
    const xs = corners.map((c) => c[0]);
    const ys = corners.map((c) => c[1]);
    return {
      x: Math.round(Math.min(...xs) * 1000) / 1000,
      y: Math.round(Math.min(...ys) * 1000) / 1000,
      width: Math.round(Math.max(0.01, Math.max(...xs) - Math.min(...xs)) * 1000) / 1000,
      height: Math.round(Math.max(0.01, Math.max(...ys) - Math.min(...ys)) * 1000) / 1000,
    };
  };

  const ctx = paintCanvas.getContext('2d');
  const redraw = () => {
    if (!ctx) return;
    ctx.clearRect(0, 0, drawW, drawH);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const s of strokes) {
      if (s.points.length === 0) continue;
      ctx.globalCompositeOperation = s.mode === 'erase' ? 'destination-out' : 'source-over';
      ctx.strokeStyle = 'rgba(21, 197, 206, 0.45)';
      ctx.fillStyle = 'rgba(21, 197, 206, 0.45)';
      ctx.lineWidth = s.radius * 2;
      if (s.points.length === 1) {
        ctx.beginPath();
        ctx.arc(s.points[0].x, s.points[0].y, s.radius, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(s.points[0].x, s.points[0].y);
        for (let i = 1; i < s.points.length; i += 1) ctx.lineTo(s.points[i].x, s.points[i].y);
        ctx.stroke();
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    const bbox = computeNormalizedMaskBbox(strokes, drawW, drawH);
    if (bbox) {
      ctx.strokeStyle = '#15c5ce';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(bbox.x * drawW, bbox.y * drawH, bbox.width * drawW, bbox.height * drawH);
      ctx.setLineDash([]);
      const mapped = mapToOriginalImageBbox(bbox);
      badgeEl.textContent = `已圈选 ${Math.round(mapped.width * 100)}%×${Math.round(mapped.height * 100)}%`;
      badgeEl.dataset.selected = 'true';
    } else {
      badgeEl.textContent = '在图片上涂抹圈选';
      delete badgeEl.dataset.selected;
    }
  };

  const toCanvasPoint = (ev: PointerEvent): MaskStrokePoint => {
    const rect = paintCanvas.getBoundingClientRect();
    return {
      x: ((ev.clientX - rect.left) / Math.max(1, rect.width)) * drawW,
      y: ((ev.clientY - rect.top) / Math.max(1, rect.height)) * drawH,
    };
  };

  paintCanvas.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    try {
      paintCanvas.setPointerCapture(ev.pointerId);
    } catch {
      /* ignore */
    }
    const pt = toCanvasPoint(ev);
    activeStroke = { points: [pt], radius: brushRadius, mode: toolMode };
    strokes.push(activeStroke);
    requestId = createStableRequestId();
    redraw();
  });

  paintCanvas.addEventListener('pointermove', (ev) => {
    if (!activeStroke) return;
    ev.preventDefault();
    const pt = toCanvasPoint(ev);
    const prev = activeStroke.points[activeStroke.points.length - 1];
    if (Math.hypot(pt.x - prev.x, pt.y - prev.y) < 1.5) return;
    activeStroke.points.push(pt);
    redraw();
  });

  const finishStroke = (ev: PointerEvent) => {
    if (!activeStroke) return;
    activeStroke = null;
    if (paintCanvas.hasPointerCapture(ev.pointerId)) {
      paintCanvas.releasePointerCapture(ev.pointerId);
    }
    redraw();
  };
  paintCanvas.addEventListener('pointerup', finishStroke);
  paintCanvas.addEventListener('pointercancel', finishStroke);

  undoBtn.addEventListener('click', () => {
    strokes.pop();
    requestId = createStableRequestId();
    redraw();
  });
  clearBtn.addEventListener('click', () => {
    strokes.length = 0;
    requestId = createStableRequestId();
    redraw();
  });

  copyBtn.addEventListener('click', () => {
    const rawBbox = computeNormalizedMaskBbox(strokes, drawW, drawH);
    const bbox = rawBbox ? mapToOriginalImageBbox(rawBbox) : null;
    const region = bbox
      ? `[局部修改区域 x=${Math.round(bbox.x * 100)}% y=${Math.round(bbox.y * 100)}% w=${Math.round(bbox.width * 100)}% h=${Math.round(bbox.height * 100)}%] `
      : '';
    const text = `${region}基于图片「${item.name || '图片'}」修改：${promptInput.value.trim() || '请按圈选区域重绘细节'}`;
    void navigator.clipboard?.writeText(text).then(
      () => showToast('已复制圈选修改提示词'),
      () => showToast('复制失败，请手动复制输入框内容', 'error')
    );
  });

  const onKeyDown = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      exitInCanvasImageMaskEdit();
    }
  };
  const onOutsidePointer = (ev: PointerEvent) => {
    const t = ev.target instanceof Node ? ev.target : null;
    if (!t || itemEl.contains(t) || bar.contains(t)) return;
    if (ev.button !== 0 || state.spaceHeld) return;
    exitInCanvasImageMaskEdit();
  };
  const onExternalClose = () => exitInCanvasImageMaskEdit();
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('pointerdown', onOutsidePointer, true);
  window.addEventListener('maker-canvas-switch', onExternalClose);
  window.addEventListener('maker-overlay-open', onExternalClose);

  const cleanup = () => {
    disposed = true;
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('pointerdown', onOutsidePointer, true);
    window.removeEventListener('maker-canvas-switch', onExternalClose);
    window.removeEventListener('maker-overlay-open', onExternalClose);
    paintCanvas.remove();
    bar.remove();
    delete itemEl.dataset.editingMask;
    delete canvas.dataset.imageMaskEdit;
    syncSelectionDom();
  };

  cancelBtn.addEventListener('click', () => exitInCanvasImageMaskEdit());

  submitBtn.addEventListener('click', async () => {
    const rawBbox = computeNormalizedMaskBbox(strokes, drawW, drawH);
    if (!rawBbox) {
      badgeEl.textContent = '请先在图片上涂抹区域';
      return;
    }
    const prompt = promptInput.value.trim();
    if (!prompt) {
      promptInput.focus();
      showToast('请输入圈选区域要修改的内容');
      return;
    }
    const paid = activeProvider === 'maker' || activeProvider === 'custom';
    if (paid && !confirmCb.checked) {
      confirmWrap.classList.add('warn');
      showToast('请先勾选「确认扣费」');
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = '生成蒙版并提交…';
    try {
      const sourceUrl = canvasImageUrl(apiBase, originCanvasId, item.imagePath);
      const rendered = await renderMaskArtifactsFromStrokes({
        sourceUrl,
        strokes,
        drawWidth: drawW,
        drawHeight: drawH,
        adjustments: item.adjustments,
      });
      const [maskArt, annArt] = await Promise.all([
        uploadCanvasImageArtifact(originCanvasId, item.id, {
          kind: 'mask',
          dataBase64: rendered.maskDataBase64,
        }),
        uploadCanvasImageArtifact(originCanvasId, item.id, {
          kind: 'annotated',
          dataBase64: rendered.annotatedDataBase64,
        }),
      ]);
      const opCap = resolveOperationCapability(caps, activeProvider, 'inpaint');
      const regionMask: SvgImageRegionMask = {
        bbox: rendered.pixelBbox,
        maskArtifactId: maskArt.artifactId,
        annotatedArtifactId: annArt.artifactId,
        polygonCount: strokes.filter((s) => s.mode !== 'erase').length,
        mode:
          opCap?.maskSupport === 'native'
            ? 'native-mask'
            : opCap?.maskSupport === 'region-annotated'
              ? 'region-annotated'
              : 'bbox-prompt',
        sourceWidth: rendered.sourceWidth,
        sourceHeight: rendered.sourceHeight,
      };
      await options.onSubmit({
        prompt,
        maskBbox: rendered.normalizedBbox,
        pixelBbox: rendered.pixelBbox,
        regionMask,
        provider: activeProvider,
        model: paid && !modelSelect.hidden ? modelSelect.value : undefined,
        providerFingerprint:
          opCap?.providerFingerprint ??
          (activeProvider === 'maker'
            ? caps?.maker?.providerFingerprint
            : activeProvider === 'custom'
              ? caps?.custom?.providerFingerprint
              : undefined),
        requestId,
        confirmedPaid: paid && confirmCb.checked,
      });
      exitInCanvasImageMaskEdit();
    } catch (err) {
      showToast((err as Error).message || '局部修改提交失败', 'error');
      if (!disposed) {
        confirmCb.checked = false;
        syncModeUi();
      }
    }
  });

  activeMaskSession = { itemId: item.id, paintCanvas, bar, cleanup };
  window.setTimeout(() => promptInput.focus({ preventScroll: true }), 80);
  return () => exitInCanvasImageMaskEdit();
}
