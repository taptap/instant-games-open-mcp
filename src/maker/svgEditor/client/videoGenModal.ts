/**
 * Anchored AI Video Generation Composer Popover (`文生视频` / `首帧图生视频` / `首尾帧视频` / `多图参考`).
 *
 * Supports BOTH:
 *  - Maker built-in video (`create_video_task` / `query_video_task`, Seedance 2.0 & 2.5)
 *  - External MCP video (e.g. Mivo / external Agent via `svg video reserve` and `svg video push`)
 */

import type { SvgCanvasDocument, SvgImageItem, SvgVideoItem } from '../model.js';
import type {
  SvgVideoMode,
  SvgVideoProviderKind,
  VideoCapabilitiesResponse,
} from '../videoContract.js';
import { apiJson, showToast } from './api.js';
import { mergeServerCanvasResponse } from './canvasPersistence.js';
import { canvas } from './editorDom.js';
import { apiBase, projectKey, setSingleSelection, state } from './editorState.js';
import { renderAll, syncSelectionDom } from './editorView.js';
import { canvasImageUrl } from './imageCard.js';
import { createStableRequestId } from './imageJobsClient.js';
import { fitWorldRectInCanvas } from './navigation.js';

let activeVideoPopoverCleanup: (() => void) | null = null;
const videoWatchers = new Map<string, number>();

export function closeVideoGenPopover(): void {
  if (!activeVideoPopoverCleanup) return;
  const fn = activeVideoPopoverCleanup;
  activeVideoPopoverCleanup = null;
  fn();
}

function getReadyCanvasImages(doc: SvgCanvasDocument | null): SvgImageItem[] {
  if (!doc) return [];
  return (doc.items || []).filter(
    (entry): entry is SvgImageItem =>
      entry.type === 'image' &&
      Boolean(entry.imagePath) &&
      entry.status !== 'generating' &&
      entry.status !== 'failed' &&
      entry.status !== 'stopped'
  );
}

function formatShortImgName(img: SvgImageItem): string {
  const raw = (img.name || '').trim();
  if (!raw) return `图片 #${img.id.slice(-5)}`;
  if (/^[0-9a-f_-]{24,}$/i.test(raw)) return `图片 #${raw.slice(-6)}`;
  return raw;
}

export function buildExternalVideoAgentPrompt(
  canvasId: string,
  item: SvgVideoItem,
  refs: SvgImageItem[],
  projectKey?: string,
  revision?: number
): string {
  const gen = item.generation;
  const mode =
    gen?.mode ??
    (refs.length === 0 ? 'text_to_video' : refs.length === 2 ? 'first_last_frame' : 'first_frame');
  const scope = projectKey ? '--target-dir "<当前项目绝对路径>"' : '--standalone';
  const attempt = gen?.attemptId ? ` --attempt-id ${gen.attemptId}` : '';
  const version = revision === undefined ? '' : ` --expected-revision ${revision}`;
  const target = `${scope} --canvas-id ${canvasId} --item-id ${item.id}${attempt}${version}`;
  const lines = [
    '请使用外部视频生成工具（如 Mivo / mivo_run）生成视频，完成后回填到当前画布。',
    `- canvas_id: ${canvasId}`,
    `- item_id: ${item.id}`,
    gen?.attemptId ? `- attempt_id: ${gen.attemptId}` : '',
    `- 模式: ${mode} · 时长: ${gen?.durationSec ?? 4}s · 比例: ${gen?.ratio ?? '16:9'}`,
    gen?.prompt ? `- 提示词: ${gen.prompt}` : '',
    refs.length > 0
      ? `- 参考图片: ${refs.map((r, i) => `${mode === 'first_last_frame' ? (i === 0 ? '首帧' : '尾帧') : `图${i + 1}`}=${r.id}(${formatShortImgName(r)}, path=${r.imagePath})`).join(' ; ')}`
      : '',
    `回填命令：taptap-maker svg video push ${target} --external-source mivo --source-url "<生成的 HTTPS 视频链接>" --json`,
    '本地结果用 --file PATH 替换 --source-url。失败用 svg video fail，停止本地等待用 svg video cancel。',
  ];
  return lines.filter(Boolean).join('\n');
}

export function watchCanvasVideoJobs(canvasId: string): void {
  if (videoWatchers.has(canvasId)) return;
  const timer = window.setInterval(() => {
    if (state.doc?.id !== canvasId) {
      window.clearInterval(timer);
      videoWatchers.delete(canvasId);
      return;
    }
    const hasPendingMaker = (state.doc.items || []).some(
      (entry) =>
        entry.type === 'video' &&
        entry.status === 'generating' &&
        entry.generation?.provider === 'maker'
    );
    if (!hasPendingMaker) {
      window.clearInterval(timer);
      videoWatchers.delete(canvasId);
      return;
    }
    void apiJson<{ canvas: SvgCanvasDocument }>('/canvases/' + encodeURIComponent(canvasId))
      .then((res) => {
        if (state.doc?.id === canvasId && res?.canvas && mergeServerCanvasResponse(res.canvas)) {
          renderAll();
          syncSelectionDom();
        }
      })
      .catch(() => {
        /* ignore transient refresh error */
      });
  }, 5000);
  videoWatchers.set(canvasId, timer);
}

export function openVideoGenModal(options?: {
  firstFrameItem?: SvgImageItem;
  lastFrameItem?: SvgImageItem;
  referenceItems?: SvgImageItem[];
  slotItem?: SvgVideoItem;
  mode?: SvgVideoMode;
  anchorEl?: HTMLElement | null;
}): void {
  if (!state.doc) return;
  closeVideoGenPopover();

  const originCanvasId = state.doc.id;
  const readyImgs = getReadyCanvasImages(state.doc);
  const initialRefIds: string[] = [];
  if (options?.firstFrameItem) initialRefIds.push(options.firstFrameItem.id);
  if (options?.lastFrameItem && !initialRefIds.includes(options.lastFrameItem.id)) {
    initialRefIds.push(options.lastFrameItem.id);
  }
  if (options?.referenceItems?.length) {
    for (const ref of options.referenceItems) {
      if (!initialRefIds.includes(ref.id)) initialRefIds.push(ref.id);
    }
  }
  if (initialRefIds.length === 0 && options?.slotItem?.generation?.refs?.length) {
    for (const r of options.slotItem.generation.refs) {
      if (readyImgs.some((img) => img.id === r.itemId) && !initialRefIds.includes(r.itemId)) {
        initialRefIds.push(r.itemId);
      }
    }
  }

  let activeMode: SvgVideoMode =
    options?.mode ??
    options?.slotItem?.generation?.mode ??
    (initialRefIds.length > 2
      ? 'multi_modal_reference'
      : initialRefIds.length === 2
        ? 'first_last_frame'
        : initialRefIds.length === 1
          ? 'first_frame'
          : 'text_to_video');

  let activeProvider: SvgVideoProviderKind =
    options?.slotItem?.generation?.provider === 'mcp'
      ? 'mcp'
      : activeMode === 'text_to_video'
        ? 'mcp'
        : 'maker';

  let activeModel = options?.slotItem?.generation?.model || '2.0';
  let durationSec = options?.slotItem?.generation?.durationSec ?? 4;
  let ratio =
    options?.slotItem?.generation?.ratio || (activeMode === 'text_to_video' ? '16:9' : 'adaptive');
  let resolution = options?.slotItem?.generation?.resolution || '720p';
  let promptText = options?.slotItem?.generation?.prompt || '';
  let refIds = [...initialRefIds];
  let refGalleryOpen = activeMode !== 'text_to_video' && refIds.length === 0;
  let caps: VideoCapabilitiesResponse | null = null;
  let probing = true;
  let requestId = createStableRequestId();
  let disposed = false;

  const pop = document.createElement('section');
  pop.className = 'chrome popover image-gen-popover image-composer-popover video-composer-popover';
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'AI 生成视频');

  const head = document.createElement('div');
  head.className = 'popover-head';
  const title = document.createElement('h2');
  title.textContent = 'AI 生成视频';
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'mini-icon-btn';
  closeBtn.setAttribute('aria-label', '关闭');
  closeBtn.innerHTML =
    '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg>';
  head.append(title, closeBtn);

  const body = document.createElement('div');
  body.className = 'popover-body image-gen-body';

  // Mode strip
  const modeStrip = document.createElement('div');
  modeStrip.className = 'seg-group compact image-composer-ops';
  const modeBtns: Array<{ id: SvgVideoMode; btn: HTMLButtonElement }> = [];
  for (const [id, label] of [
    ['text_to_video', '文生视频'],
    ['first_frame', '图生视频'],
    ['first_last_frame', '首尾帧'],
    ['multi_modal_reference', '多图参考'],
  ] as const) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'seg-btn';
    b.textContent = label;
    b.addEventListener('click', () => {
      activeMode = id;
      if (id === 'text_to_video') {
        activeProvider = 'mcp';
        if (ratio === 'adaptive') ratio = '16:9';
      } else if (caps?.maker.available) {
        activeProvider = 'maker';
      }
      if (id !== 'text_to_video' && refIds.length === 0) refGalleryOpen = true;
      confirmCb.checked = false;
      requestId = createStableRequestId();
      syncAll();
    });
    modeBtns.push({ id, btn: b });
    modeStrip.append(b);
  }

  // Reference Frames Visual Picker
  const refSection = document.createElement('div');
  refSection.className = 'image-composer-refs';
  const refHead = document.createElement('div');
  refHead.className = 'image-composer-refs-head';
  const refLabel = document.createElement('span');
  refLabel.className = 'image-gen-inline-label';
  const refToggle = document.createElement('button');
  refToggle.type = 'button';
  refToggle.className = 'image-ref-toggle-btn';
  refHead.append(refLabel, refToggle);
  const refChips = document.createElement('div');
  refChips.className = 'image-ref-chips';
  const refGallery = document.createElement('div');
  refGallery.className = 'image-ref-gallery';
  refSection.append(refHead, refChips, refGallery);

  // Prompt
  const promptInput = document.createElement('textarea');
  promptInput.className = 'image-mask-prompt';
  promptInput.rows = 3;
  promptInput.value = promptText;
  promptInput.placeholder =
    '描述镜头运动、角色动作、光影与氛围（例如：镜头缓慢推近，角色轻眨眼，发丝随微风轻摆）…';
  promptInput.addEventListener('input', () => {
    promptText = promptInput.value;
    requestId = createStableRequestId();
  });

  // Channel row
  const provRow = document.createElement('div');
  provRow.className = 'image-gen-inline-row';
  const provLbl = document.createElement('span');
  provLbl.className = 'image-gen-inline-label';
  provLbl.textContent = '渠道';
  const provSeg = document.createElement('div');
  provSeg.className = 'seg-group compact';
  const provBtns: Array<{ id: SvgVideoProviderKind; btn: HTMLButtonElement }> = [];
  for (const [id, label, tip] of [
    ['maker', 'Maker 内置视频', '调用 Maker Seedance 2.0/2.5 生成图生视频/首尾帧视频'],
    ['mcp', '外部 MCP (Mivo)', '创建画布视频待办并复制 Mivo/Agent 指令（支持文生视频与图生视频）'],
  ] as const) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'seg-btn';
    b.textContent = label;
    b.title = tip;
    b.addEventListener('click', () => {
      activeProvider = id;
      confirmCb.checked = false;
      requestId = createStableRequestId();
      syncAll();
    });
    provBtns.push({ id, btn: b });
    provSeg.append(b);
  }
  provRow.append(provLbl, provSeg);

  // Params row (model / resolution / ratio / duration)
  const makerParamsRow = document.createElement('div');
  makerParamsRow.className = 'video-params-grid';

  const modelSelect = document.createElement('select');
  modelSelect.className = 'image-gen-select';
  modelSelect.setAttribute('aria-label', '视频模型');
  modelSelect.addEventListener('change', () => {
    activeModel = modelSelect.value;
    confirmCb.checked = false;
    syncAll();
  });

  const resSelect = document.createElement('select');
  resSelect.className = 'image-gen-select';
  resSelect.setAttribute('aria-label', '分辨率');
  for (const r of ['720p', '480p']) {
    const o = document.createElement('option');
    o.value = r;
    o.textContent = r;
    resSelect.append(o);
  }
  resSelect.value = resolution;
  resSelect.addEventListener('change', () => {
    resolution = resSelect.value;
  });

  const ratioSelect = document.createElement('select');
  ratioSelect.className = 'image-gen-select';
  ratioSelect.setAttribute('aria-label', '比例');
  for (const [val, txt] of [
    ['adaptive', '自动比例'],
    ['16:9', '16:9 横屏'],
    ['9:16', '9:16 竖屏'],
    ['1:1', '1:1 方形'],
    ['4:3', '4:3'],
    ['3:4', '3:4'],
    ['21:9', '21:9'],
  ]) {
    const o = document.createElement('option');
    o.value = val;
    o.textContent = txt;
    ratioSelect.append(o);
  }
  ratioSelect.addEventListener('change', () => {
    ratio = ratioSelect.value;
  });

  const durRow = document.createElement('div');
  durRow.className = 'image-gen-inline-row';
  const durLbl = document.createElement('span');
  durLbl.className = 'image-gen-inline-label';
  durLbl.textContent = '时长';
  const durPills = document.createElement('div');
  durPills.className = 'image-gen-pills';
  durRow.append(durLbl, durPills);

  makerParamsRow.append(modelSelect, resSelect, ratioSelect);

  const hintEl = document.createElement('div');
  hintEl.className = 'image-gen-hint';

  const quickSwitchBtn = document.createElement('button');
  quickSwitchBtn.type = 'button';
  quickSwitchBtn.className = 'img-insp-flat-btn primary image-upscale-fallback-btn';
  quickSwitchBtn.hidden = true;

  // Paid confirmation
  const confirmWrap = document.createElement('label');
  confirmWrap.className = 'image-mask-confirm image-gen-confirm';
  const confirmCb = document.createElement('input');
  confirmCb.type = 'checkbox';
  const confirmTxt = document.createElement('span');
  confirmWrap.append(confirmCb, confirmTxt);

  // Footer
  const footer = document.createElement('div');
  footer.className = 'image-gen-footer';
  const uploadLocalBtn = document.createElement('button');
  uploadLocalBtn.type = 'button';
  uploadLocalBtn.className = 'img-insp-flat-btn';
  uploadLocalBtn.textContent = '导入本地视频';
  const submitBtn = document.createElement('button');
  submitBtn.type = 'button';
  submitBtn.className = 'image-gen-submit';
  footer.append(uploadLocalBtn, submitBtn);

  body.append(
    modeStrip,
    refSection,
    promptInput,
    provRow,
    makerParamsRow,
    durRow,
    hintEl,
    quickSwitchBtn,
    confirmWrap,
    footer
  );
  pop.append(head, body);

  const renderRefs = () => {
    const ready = getReadyCanvasImages(state.doc);
    const readyById = new Map(ready.map((img) => [img.id, img]));
    refIds = refIds.filter((id) => readyById.has(id));
    if (activeMode === 'text_to_video') {
      refSection.hidden = true;
      return;
    }
    refSection.hidden = false;
    const maxRefs =
      activeMode === 'first_frame'
        ? 1
        : activeMode === 'first_last_frame'
          ? 2
          : activeModel === '2.5'
            ? 30
            : 9;
    if (refIds.length > maxRefs) refIds = refIds.slice(0, maxRefs);

    const roleName = (idx: number) =>
      activeMode === 'first_frame'
        ? '首帧'
        : activeMode === 'first_last_frame'
          ? idx === 0
            ? '首帧'
            : '尾帧'
          : `图${idx + 1}`;

    refLabel.textContent =
      activeMode === 'first_frame'
        ? `首帧参考 (${refIds.length}/1)`
        : activeMode === 'first_last_frame'
          ? `首尾帧 (${refIds.length}/2)`
          : `参考图 (${refIds.length}/${maxRefs})`;

    const atCap = refIds.length >= maxRefs;
    refToggle.disabled = ready.length === 0;
    refToggle.setAttribute('aria-expanded', String(refGalleryOpen && ready.length > 0));
    refToggle.textContent =
      ready.length === 0
        ? '画布暂无可用图片'
        : refGalleryOpen
          ? `收起图库 (${ready.length})`
          : `+ 选择画布图片 (${ready.length})`;

    refGallery.hidden = !refGalleryOpen || ready.length === 0;
    refGallery.replaceChildren();
    if (!refGallery.hidden) {
      for (const img of ready) {
        const selIdx = refIds.indexOf(img.id);
        const isSel = selIdx >= 0;
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'image-ref-card';
        card.dataset.selected = String(isSel);
        card.disabled = !isSel && atCap;
        const friendly = formatShortImgName(img);
        const w = Math.round(img.naturalWidth || img.width);
        const h = Math.round(img.naturalHeight || img.height);
        const thumbWrap = document.createElement('div');
        thumbWrap.className = 'image-ref-card-thumb-wrap';
        const thumb = document.createElement('img');
        thumb.src = canvasImageUrl(apiBase, originCanvasId, img.imagePath);
        thumb.alt = friendly;
        thumb.loading = 'lazy';
        thumb.className = 'image-ref-card-thumb';
        thumbWrap.append(thumb);
        if (isSel) {
          const badge = document.createElement('span');
          badge.className = 'image-ref-card-badge';
          badge.textContent = roleName(selIdx);
          thumbWrap.append(badge);
        }
        const meta = document.createElement('div');
        meta.className = 'image-ref-card-meta';
        const nm = document.createElement('span');
        nm.className = 'image-ref-card-name';
        nm.textContent = friendly;
        const dm = document.createElement('span');
        dm.className = 'image-ref-card-dim';
        dm.textContent = `${w}×${h}`;
        meta.append(nm, dm);
        card.append(thumbWrap, meta);
        card.addEventListener('click', () => {
          if (isSel) {
            refIds = refIds.filter((x) => x !== img.id);
          } else if (refIds.length < maxRefs) {
            refIds.push(img.id);
          }
          requestId = createStableRequestId();
          syncAll();
        });
        refGallery.append(card);
      }
    }

    refChips.replaceChildren();
    if (refIds.length === 0) {
      const empty = document.createElement('span');
      empty.className = 'image-ref-empty';
      empty.textContent =
        activeMode === 'first_last_frame'
          ? '请依次选择首帧与尾帧两张画布图片'
          : '请从上方图库点击选择画布图片作为首帧';
      refChips.append(empty);
      return;
    }
    refIds.forEach((id, idx) => {
      const img = readyById.get(id);
      if (!img) return;
      const chip = document.createElement('div');
      chip.className = 'image-ref-chip';
      const thumb = document.createElement('img');
      thumb.src = canvasImageUrl(apiBase, originCanvasId, img.imagePath);
      thumb.alt = formatShortImgName(img);
      thumb.className = 'image-ref-thumb';
      const tag = document.createElement('span');
      tag.className = 'image-ref-tag';
      tag.textContent = roleName(idx);
      const nm = document.createElement('span');
      nm.className = 'image-ref-name';
      nm.textContent = formatShortImgName(img);
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'image-ref-act';
      rm.textContent = '×';
      rm.title = '移除';
      rm.addEventListener('click', () => {
        refIds = refIds.filter((x) => x !== id);
        syncAll();
      });
      chip.append(thumb, tag, nm, rm);
      refChips.append(chip);
    });
  };

  refToggle.addEventListener('click', () => {
    refGalleryOpen = !refGalleryOpen;
    syncAll();
  });

  const syncAll = () => {
    for (const { id, btn } of modeBtns) {
      btn.setAttribute('aria-pressed', String(id === activeMode));
    }
    for (const { id, btn } of provBtns) {
      btn.setAttribute('aria-pressed', String(id === activeProvider));
    }
    renderRefs();

    const isMaker = activeProvider === 'maker';
    const models = caps?.maker.models ?? [];
    modelSelect.replaceChildren();
    for (const m of models) {
      const o = document.createElement('option');
      o.value = m.id;
      o.textContent = m.label;
      modelSelect.append(o);
    }
    if (models.length > 0 && !models.some((m) => m.id === activeModel)) {
      activeModel = caps?.maker.defaultModel || models[0].id;
    }
    modelSelect.value = activeModel;
    modelSelect.hidden = !isMaker || models.length === 0;
    resSelect.hidden = !isMaker;

    const activeModelMeta = models.find((m) => m.id === activeModel);
    const lockAdaptive = Boolean(
      isMaker &&
        activeModelMeta?.requiresAdaptiveRatioForFrameModes &&
        (activeMode === 'first_frame' || activeMode === 'first_last_frame')
    );
    if (lockAdaptive) ratio = 'adaptive';
    ratioSelect.value = ratio;
    ratioSelect.disabled = lockAdaptive;

    // Duration pills
    const durChoices = isMaker && activeModel === '2.5' ? [4, 6, 8, 12, 15] : [4, 5, 8, 10, 15];
    if (!durChoices.includes(durationSec)) durationSec = durChoices[0];
    durPills.replaceChildren();
    for (const sec of durChoices) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'image-gen-pill';
      b.textContent = `${sec}s`;
      b.setAttribute('aria-pressed', String(durationSec === sec));
      b.addEventListener('click', () => {
        durationSec = sec;
        confirmCb.checked = false;
        syncAll();
      });
      durPills.append(b);
    }

    // Validation & quick-switch guidance
    quickSwitchBtn.hidden = true;
    let blocked: string | null = null;
    if (isMaker && probing) {
      blocked = '正在探测 Maker 视频模型能力…';
    } else if (isMaker && !caps?.maker.available) {
      blocked = caps?.maker.reason || 'Maker 内置视频渠道暂不可用，请切换为「外部 MCP (Mivo)」。';
      quickSwitchBtn.hidden = false;
      quickSwitchBtn.textContent = '切到外部 MCP (Mivo)';
      quickSwitchBtn.onclick = () => {
        activeProvider = 'mcp';
        syncAll();
      };
    } else if (isMaker && activeMode === 'text_to_video') {
      blocked =
        'Maker Seedance 当前仅支持图生视频 / 首尾帧 / 多图参考；纯文生视频请切换「外部 MCP (Mivo)」或先选一张画布图片做首帧。';
      quickSwitchBtn.hidden = false;
      quickSwitchBtn.textContent = '切到外部 MCP (Mivo) 文生视频';
      quickSwitchBtn.onclick = () => {
        activeProvider = 'mcp';
        syncAll();
      };
    } else if (activeMode === 'first_frame' && refIds.length !== 1) {
      blocked = '请先选择 1 张画布图片作为首帧。';
    } else if (activeMode === 'first_last_frame' && refIds.length !== 2) {
      blocked = '首尾帧模式请依次选择 2 张画布图片（首帧、尾帧）。';
    } else if (activeMode === 'multi_modal_reference' && refIds.length === 0) {
      blocked = '请至少选择 1 张画布参考图。';
    }

    if (blocked) {
      hintEl.textContent = blocked;
      hintEl.dataset.tone = 'info';
    } else if (isMaker) {
      const credits = durationSec * (activeModelMeta?.creditsPerSec ?? 200);
      hintEl.textContent = `异步提交 Maker Seedance ${activeModel}，预计消耗 ${credits} 积分（实际以平台扣费为准）；后台自动轮询并支持断网恢复查询。`;
      delete hintEl.dataset.tone;
    } else {
      hintEl.textContent =
        '将在画布创建视频待办并自动复制 Mivo / 外部 MCP 执行与回填指令（不扣费），完成后由 Mivo / Agent 自动推回画布播放。';
      delete hintEl.dataset.tone;
    }

    confirmWrap.hidden = !isMaker || Boolean(blocked);
    if (isMaker) {
      const credits = durationSec * (activeModelMeta?.creditsPerSec ?? 200);
      confirmTxt.textContent = `确认扣费提交：Seedance ${activeModel} · ${durationSec}s · ${resolution} · 预计 ${credits} 积分`;
    } else {
      confirmCb.checked = false;
    }

    submitBtn.textContent = isMaker ? '提交 Maker 生成视频' : '创建待办并复制 Mivo 指令';
    submitBtn.disabled = Boolean(blocked);
  };

  uploadLocalBtn.addEventListener('click', () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov';
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      if (!file || !state.doc || state.doc.id !== originCanvasId) return;
      uploadLocalBtn.disabled = true;
      try {
        const res = await fetch(
          apiBase +
            '/canvases/' +
            encodeURIComponent(originCanvasId) +
            '/videos/upload?name=' +
            encodeURIComponent(file.name.replace(/\.[^.]+$/, '')),
          {
            method: 'POST',
            headers: { 'Content-Type': file.type || 'video/mp4' },
            body: file,
          }
        );
        const data = (await res.json()) as {
          canvas?: SvgCanvasDocument;
          item?: SvgVideoItem;
          error?: string;
        };
        if (!res.ok || !data.canvas || !data.item) {
          throw new Error(data.error || '导入视频失败');
        }
        if (state.doc?.id === originCanvasId && mergeServerCanvasResponse(data.canvas)) {
          setSingleSelection(data.item.id);
          renderAll();
          syncSelectionDom();
          fitWorldRectInCanvas(data.item, true);
          showToast(`已导入视频「${data.item.name || file.name}」`);
          closeVideoGenPopover();
        }
      } catch (err) {
        showToast((err as Error).message || '导入视频失败', 'error');
      } finally {
        if (!disposed) uploadLocalBtn.disabled = false;
      }
    });
    input.click();
  });

  submitBtn.addEventListener('click', async () => {
    if (!state.doc || state.doc.id !== originCanvasId) return;
    const p = promptInput.value.trim();
    if (!p) {
      promptInput.focus();
      showToast('请输入视频画面与动作描述');
      return;
    }
    const isMaker = activeProvider === 'maker';
    if (isMaker && !confirmCb.checked) {
      confirmWrap.classList.add('warn');
      showToast('请先勾选确认扣费后再提交 Maker 视频生成');
      return;
    }
    confirmWrap.classList.remove('warn');
    submitBtn.disabled = true;
    submitBtn.textContent = isMaker ? '正在提交…' : '创建待办…';
    try {
      const res = await apiJson<{ canvas: SvgCanvasDocument; item: SvgVideoItem }>(
        '/canvases/' + encodeURIComponent(originCanvasId) + '/videos/generate',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt: p,
            provider: activeProvider,
            mode: activeMode,
            model: isMaker ? activeModel : undefined,
            durationSec,
            ratio,
            resolution,
            referenceItemIds: activeMode === 'text_to_video' ? [] : refIds,
            confirmedPaid: isMaker,
            requestId,
            externalSource: isMaker ? undefined : 'mivo',
            expectedRevision: state.doc.revision,
          }),
        }
      );
      if (state.doc?.id === originCanvasId && mergeServerCanvasResponse(res.canvas)) {
        setSingleSelection(res.item.id);
        renderAll();
        syncSelectionDom();
        fitWorldRectInCanvas(res.item, true);
        if (isMaker) {
          watchCanvasVideoJobs(originCanvasId);
          showToast('已提交 Maker 视频任务，后台生成完成后将自动落盘播放');
        } else {
          const readyById = new Map(getReadyCanvasImages(state.doc).map((img) => [img.id, img]));
          const refs = refIds
            .map((id) => readyById.get(id))
            .filter((x): x is SvgImageItem => Boolean(x));
          const cmd = buildExternalVideoAgentPrompt(
            originCanvasId,
            res.item,
            refs,
            projectKey,
            res.canvas.revision
          );
          void navigator.clipboard?.writeText(cmd).catch(() => {});
          showToast('已创建视频待办并复制 Mivo / Agent 回填指令');
        }
        closeVideoGenPopover();
      }
    } catch (err) {
      showToast((err as Error).message || '提交视频生成失败', 'error');
      if (!disposed) syncAll();
    }
  });

  canvas.append(pop);
  syncAll();

  void apiJson<VideoCapabilitiesResponse>(
    '/canvases/' + encodeURIComponent(originCanvasId) + '/video-providers'
  )
    .then((info) => {
      if (disposed || state.doc?.id !== originCanvasId) return;
      caps = info;
      probing = false;
      if (!info.maker.available && activeProvider === 'maker') {
        activeProvider = 'mcp';
      }
      syncAll();
    })
    .catch(() => {
      if (!disposed) {
        probing = false;
        syncAll();
      }
    });

  const anchor = options?.anchorEl;
  const popW = Math.min(410, Math.max(330, window.innerWidth - 28));
  pop.style.width = `${popW}px`;
  if (anchor && anchor.isConnected) {
    const r = anchor.getBoundingClientRect();
    const left = Math.max(
      12,
      Math.min(window.innerWidth - popW - 12, r.left + r.width / 2 - popW / 2)
    );
    pop.style.left = `${Math.round(left)}px`;
    if (r.bottom + 420 < window.innerHeight) {
      pop.style.top = `${Math.round(r.bottom + 8)}px`;
    } else {
      pop.style.bottom = `${Math.round(Math.max(12, window.innerHeight - r.top + 8))}px`;
    }
  } else {
    pop.style.left = `${Math.round(Math.max(12, (window.innerWidth - popW) / 2))}px`;
    pop.style.top = '58px';
  }

  const onOutside = (ev: PointerEvent) => {
    if (!pop.contains(ev.target as Node) && (!anchor || !anchor.contains(ev.target as Node))) {
      closeVideoGenPopover();
    }
  };
  const onKey = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      closeVideoGenPopover();
    }
  };
  const onSwitch = () => closeVideoGenPopover();
  window.setTimeout(() => window.addEventListener('pointerdown', onOutside, true), 0);
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('maker-canvas-switch', onSwitch);
  closeBtn.addEventListener('click', closeVideoGenPopover);

  activeVideoPopoverCleanup = () => {
    disposed = true;
    window.removeEventListener('pointerdown', onOutside, true);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('maker-canvas-switch', onSwitch);
    pop.remove();
  };
}
