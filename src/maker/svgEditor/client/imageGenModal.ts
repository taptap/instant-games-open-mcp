/**
 * Capability-Driven, Slot-Draft-Persisted AI Image Generation / Edit Composer Popover.
 *
 * Features:
 *  - Operation-aware capability discovery (`ImageCapabilitiesResponse` + `providerFingerprint`)
 *    without overwriting user's preferred provider during probe loading.
 *  - Persisted slot draft (session + `slotDraft` on existing slot items) so closing never loses work.
 *  - Ordered multi-reference orchestration (`图1`, `图2`, …) synced with `kind: 'reference'` edges.
 *  - Batch generation (`count`: 1–4), quality/resolution, transparent toggle, negative prompt.
 *  - Stable `requestId` idempotency + async `202` job receipt + background job watcher.
 *  - Network-interruption recovery banner (never silently re-enables blind double-charge submit).
 */

import type {
  ImageCapabilitiesResponse,
  ImageJobReceipt,
  ImageJobRecord,
  SvgImageOperation,
  SvgImageProviderKind,
  SvgImageSlotDraft,
} from '../imageContract.js';
import type { SvgCanvasDocument, SvgImageItem } from '../model.js';
import { apiJson, showToast } from './api.js';
import { mergeServerCanvasResponse } from './canvasPersistence.js';
import { getCanvasPreference } from './canvasSettings.js';
import { canvas } from './editorDom.js';
import { apiBase, selectedIds, setSingleSelection, state } from './editorState.js';
import { renderAll, syncSelectionDom } from './editorView.js';
import { canvasImageUrl } from './imageCard.js';
import {
  createStableRequestId,
  listCanvasImageJobs,
  probeCanvasImageProviders,
  refreshCanvasAndJobs,
  resolveOperationCapability,
  watchCanvasImageJobs,
} from './imageJobsClient.js';
import { fitWorldRectInCanvas } from './navigation.js';

export { probeCanvasImageProviders };

const DEFAULT_ASPECT_RATIOS = ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'] as const;
const BATCH_COUNTS = [1, 2, 3, 4] as const;

type ComposerDraftState = {
  prompt: string;
  negativePrompt: string;
  provider: SvgImageProviderKind;
  model: string;
  aspectRatio: string;
  quality: string;
  transparent: boolean;
  count: number;
  operation: SvgImageOperation;
  referenceItemIds: string[];
};

const sessionDraftStore = new Map<string, ComposerDraftState>();
let activePopoverCleanup: (() => void) | null = null;

export function closeImageGenPopover(): void {
  if (!activePopoverCleanup) return;
  const fn = activePopoverCleanup;
  activePopoverCleanup = null;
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

function formatFriendlyImageName(img: SvgImageItem): string {
  const raw = (img.name || '').trim();
  if (!raw) return `图片 #${img.id.slice(-5)}`;
  if (/^[0-9a-f_-]{24,}$/i.test(raw)) {
    return `图片 #${raw.slice(-6)}`;
  }
  return raw;
}

function formatImageDims(img: SvgImageItem): string {
  const w = Math.round(img.naturalWidth || img.width || 0);
  const h = Math.round(img.naturalHeight || img.height || 0);
  return w > 0 && h > 0 ? `${w}×${h}` : '';
}

function resolveInitialReferences(
  doc: SvgCanvasDocument,
  options?: {
    referenceItem?: SvgImageItem;
    referenceItems?: SvgImageItem[];
    slotItem?: SvgImageItem;
  }
): string[] {
  const readyById = new Map(getReadyCanvasImages(doc).map((img) => [img.id, img]));
  const ids: string[] = [];
  const pushUnique = (id?: string) => {
    if (!id || !readyById.has(id) || ids.includes(id)) return;
    ids.push(id);
  };
  if (options?.referenceItems?.length) {
    for (const ref of options.referenceItems) pushUnique(ref.id);
  }
  if (options?.referenceItem) {
    pushUnique(options.referenceItem.id);
  }
  if (options?.slotItem) {
    const slotExt = options.slotItem as SvgImageItem & {
      slotDraft?: SvgImageSlotDraft;
      generation?: { refs?: Array<{ itemId: string }>; sourceItemId?: string };
    };
    for (const id of slotExt.slotDraft?.referenceItemIds ?? []) pushUnique(id);
    for (const r of slotExt.generation?.refs ?? []) pushUnique(r.itemId);
    if (slotExt.generation?.sourceItemId) pushUnique(slotExt.generation.sourceItemId);
    // Also pick up ordered incoming reference edges on this slot
    const incoming = (doc.edges || [])
      .filter((e) => e.toId === options.slotItem!.id && (e.kind === 'reference' || !e.kind))
      .sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
    for (const edge of incoming) pushUnique(edge.fromId);
  }
  if (ids.length === 0 && !options?.slotItem) {
    // If multiple ready images are currently selected on canvas, use them in order!
    for (const sid of selectedIds) {
      if (readyById.has(sid)) pushUnique(sid);
    }
  }
  return ids;
}

export function openImageGenModal(options?: {
  referenceItem?: SvgImageItem;
  referenceItems?: SvgImageItem[];
  slotItem?: SvgImageItem;
  operation?: 'generate' | 'edit' | 'variant';
  anchorEl?: HTMLElement | null;
}): void {
  if (!state.doc) return;
  closeImageGenPopover();

  const originCanvasId = state.doc.id;
  const slotItem = options?.slotItem as
    | (SvgImageItem & {
        slotDraft?: SvgImageSlotDraft;
        generation?: {
          prompt?: string;
          negativePrompt?: string;
          provider?: SvgImageProviderKind;
          model?: string;
          aspectRatio?: string;
          quality?: string;
          transparent?: boolean;
          operation?: SvgImageOperation;
        };
      })
    | undefined;
  const draftKey = `${originCanvasId}:${slotItem?.id || 'composer'}`;
  const savedSession = sessionDraftStore.get(draftKey);
  const initialRefIds = resolveInitialReferences(state.doc, options);

  let activeOperation: 'generate' | 'edit' | 'variant' =
    options?.operation === 'generate' ||
    options?.operation === 'edit' ||
    options?.operation === 'variant'
      ? options.operation
      : slotItem?.slotDraft?.operation === 'generate' ||
          slotItem?.slotDraft?.operation === 'edit' ||
          slotItem?.slotDraft?.operation === 'variant'
        ? slotItem.slotDraft.operation
        : initialRefIds.length > 0
          ? 'edit'
          : 'generate';

  const preferredProvider =
    (slotItem?.slotDraft?.provider as SvgImageProviderKind | undefined) ??
    (slotItem?.generation?.provider as SvgImageProviderKind | undefined) ??
    savedSession?.provider ??
    getCanvasPreference('defaultImageProvider') ??
    'maker';

  const draft: ComposerDraftState = {
    prompt:
      slotItem?.slotDraft?.prompt ?? slotItem?.generation?.prompt ?? savedSession?.prompt ?? '',
    negativePrompt:
      slotItem?.slotDraft?.negativePrompt ??
      slotItem?.generation?.negativePrompt ??
      savedSession?.negativePrompt ??
      '',
    provider: preferredProvider === 'local' ? 'maker' : preferredProvider,
    model: slotItem?.slotDraft?.model ?? slotItem?.generation?.model ?? savedSession?.model ?? '',
    aspectRatio:
      slotItem?.slotDraft?.aspectRatio ??
      slotItem?.generation?.aspectRatio ??
      savedSession?.aspectRatio ??
      getCanvasPreference('defaultAspectRatio') ??
      '1:1',
    quality:
      slotItem?.slotDraft?.quality ?? slotItem?.generation?.quality ?? savedSession?.quality ?? '',
    transparent:
      slotItem?.slotDraft?.transparent ??
      slotItem?.generation?.transparent ??
      savedSession?.transparent ??
      false,
    count: Math.max(1, Math.min(4, slotItem?.slotDraft?.count ?? savedSession?.count ?? 1)),
    operation: activeOperation,
    referenceItemIds:
      initialRefIds.length > 0 ? initialRefIds : (savedSession?.referenceItemIds ?? []),
  };

  let caps: ImageCapabilitiesResponse | null = null;
  let probing = true;
  let probeError: string | null = null;
  let disposed = false;
  let requestId = createStableRequestId();
  let interruptedRequestId: string | null = null;
  let draftSaveTimer: number | undefined;

  const persistDraft = () => {
    draft.operation = activeOperation;
    sessionDraftStore.set(draftKey, { ...draft, referenceItemIds: [...draft.referenceItemIds] });
    if (slotItem && state.doc?.id === originCanvasId) {
      window.clearTimeout(draftSaveTimer);
      draftSaveTimer = window.setTimeout(() => {
        if (disposed || state.doc?.id !== originCanvasId) return;
        const payload: SvgImageSlotDraft = {
          prompt: draft.prompt,
          negativePrompt: draft.negativePrompt || undefined,
          provider: draft.provider,
          model: draft.model || undefined,
          aspectRatio: draft.aspectRatio,
          quality: draft.quality || undefined,
          transparent: draft.transparent || undefined,
          count: draft.count,
          operation: activeOperation,
          referenceItemIds: draft.referenceItemIds,
          updatedAt: new Date().toISOString(),
        };
        void apiJson<{ canvas: SvgCanvasDocument }>(
          '/canvases/' +
            encodeURIComponent(originCanvasId) +
            '/images/' +
            encodeURIComponent(slotItem.id),
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              slotDraft: payload,
              referenceItemIds: draft.referenceItemIds,
              expectedRevision: state.doc?.revision,
            }),
          }
        )
          .then((res) => {
            if (!disposed && state.doc?.id === originCanvasId && res?.canvas) {
              mergeServerCanvasResponse(res.canvas);
            }
          })
          .catch(() => {
            /* best-effort draft sync */
          });
      }, 360);
    }
  };

  const resetSubmissionIntent = () => {
    if (!interruptedRequestId) {
      requestId = createStableRequestId();
    }
    persistDraft();
  };

  const opLabels: Record<typeof activeOperation, string> = {
    generate: 'AI 生图',
    edit: 'AI 改图',
    variant: '衍生变体',
  };

  const pop = document.createElement('section');
  pop.className = 'chrome popover image-gen-popover image-composer-popover';
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', opLabels[activeOperation]);

  // Header + Operation mode switch
  const head = document.createElement('div');
  head.className = 'popover-head';
  const title = document.createElement('h2');
  title.textContent = slotItem
    ? `槽位草稿 · ${slotItem.name || '生图卡'}`
    : opLabels[activeOperation];
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'mini-icon-btn';
  closeBtn.setAttribute('aria-label', '关闭');
  closeBtn.innerHTML =
    '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg>';
  head.append(title, closeBtn);

  const body = document.createElement('div');
  body.className = 'popover-body image-gen-body';

  // Operation strip
  const opStrip = document.createElement('div');
  opStrip.className = 'seg-group compact image-composer-ops';
  const opBtns: Array<{ id: typeof activeOperation; btn: HTMLButtonElement }> = [];
  for (const [id, label] of [
    ['generate', '文生图'],
    ['edit', '参考改图'],
    ['variant', '衍生变体'],
  ] as const) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'seg-btn';
    b.textContent = label;
    b.addEventListener('click', () => {
      activeOperation = id;
      title.textContent = slotItem ? `槽位草稿 · ${slotItem.name || '生图卡'}` : opLabels[id];
      confirmCb.checked = false;
      resetSubmissionIntent();
      syncAllUi();
    });
    opBtns.push({ id, btn: b });
    opStrip.append(b);
  }

  // Ordered Multi-Reference Strip (图1, 图2, ...) + Visual Thumbnail Picker
  const refSection = document.createElement('div');
  refSection.className = 'image-composer-refs';
  const refHead = document.createElement('div');
  refHead.className = 'image-composer-refs-head';
  const refLabel = document.createElement('span');
  refLabel.className = 'image-gen-inline-label';
  const refPickerToggle = document.createElement('button');
  refPickerToggle.type = 'button';
  refPickerToggle.className = 'image-ref-toggle-btn';
  refPickerToggle.setAttribute('aria-expanded', 'false');
  refHead.append(refLabel, refPickerToggle);
  const refChips = document.createElement('div');
  refChips.className = 'image-ref-chips';
  const refGallery = document.createElement('div');
  refGallery.className = 'image-ref-gallery';
  refGallery.hidden = true;
  let refGalleryOpen = activeOperation !== 'generate' && draft.referenceItemIds.length === 0;
  refSection.append(refHead, refChips, refGallery);

  // Prompt + Negative Prompt
  const promptInput = document.createElement('textarea');
  promptInput.className = 'image-mask-prompt';
  promptInput.rows = 3;
  promptInput.value = draft.prompt;
  promptInput.placeholder = '描述主体、画风、光影与构图（可引用“图1”“图2”对应上方顺序）…';
  promptInput.addEventListener('input', () => {
    draft.prompt = promptInput.value;
    resetSubmissionIntent();
  });

  const negDetails = document.createElement('details');
  negDetails.className = 'image-neg-details';
  if (draft.negativePrompt) negDetails.open = true;
  const negSummary = document.createElement('summary');
  negSummary.textContent = '反向提示词（可选）';
  const negInput = document.createElement('input');
  negInput.type = 'text';
  negInput.className = 'image-neg-input';
  negInput.value = draft.negativePrompt;
  negInput.placeholder = '排除元素，例如：文字水印、模糊、多余手指…';
  negInput.addEventListener('input', () => {
    draft.negativePrompt = negInput.value;
    resetSubmissionIntent();
  });
  negDetails.append(negSummary, negInput);

  // Aspect ratio row
  const ratioRow = document.createElement('div');
  ratioRow.className = 'image-gen-inline-row';
  const ratioLbl = document.createElement('span');
  ratioLbl.className = 'image-gen-inline-label';
  ratioLbl.textContent = '比例';
  const ratioPills = document.createElement('div');
  ratioPills.className = 'image-gen-pills';
  ratioRow.append(ratioLbl, ratioPills);

  // Quality & Batch row
  const extraRow = document.createElement('div');
  extraRow.className = 'image-gen-inline-row image-gen-extra-row';
  const countLbl = document.createElement('span');
  countLbl.className = 'image-gen-inline-label';
  countLbl.textContent = '张数';
  const countPills = document.createElement('div');
  countPills.className = 'image-gen-pills';
  const countBtns: HTMLButtonElement[] = [];
  for (const n of BATCH_COUNTS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'image-gen-pill';
    b.textContent = `${n}张`;
    b.addEventListener('click', () => {
      draft.count = n;
      confirmCb.checked = false;
      resetSubmissionIntent();
      syncAllUi();
    });
    countBtns.push(b);
    countPills.append(b);
  }
  const qualitySelect = document.createElement('select');
  qualitySelect.className = 'image-gen-select image-quality-select';
  qualitySelect.setAttribute('aria-label', '清晰度/质量');
  qualitySelect.addEventListener('change', () => {
    draft.quality = qualitySelect.value;
    resetSubmissionIntent();
    syncConfirmText();
  });
  const transparentWrap = document.createElement('label');
  transparentWrap.className = 'image-transparent-toggle';
  const transparentCb = document.createElement('input');
  transparentCb.type = 'checkbox';
  transparentCb.checked = draft.transparent;
  transparentCb.addEventListener('change', () => {
    draft.transparent = transparentCb.checked;
    resetSubmissionIntent();
  });
  transparentWrap.append(transparentCb, document.createTextNode('透明底'));
  extraRow.append(countLbl, countPills, qualitySelect, transparentWrap);

  // Provider mode row
  const modeRow = document.createElement('div');
  modeRow.className = 'image-gen-inline-row';
  const modeLbl = document.createElement('span');
  modeLbl.className = 'image-gen-inline-label';
  modeLbl.textContent = '渠道';
  const modeSeg = document.createElement('div');
  modeSeg.className = 'seg-group compact';
  const modeBtns: Array<{ id: SvgImageProviderKind; btn: HTMLButtonElement }> = [];
  for (const [id, label, tip] of [
    ['maker', '内置生图', '直接调用 Maker 在线生图/改图模型'],
    ['custom', '自定义 API', '调用你在控制台配置的自定义图片接口'],
    ['mcp', '仅建待办', '不调用在线模型，仅在画布创建待办卡槽等待外部 AI Agent 回填'],
  ] as const) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'seg-btn';
    b.textContent = label;
    b.title = tip;
    b.addEventListener('click', () => {
      draft.provider = id;
      confirmCb.checked = false;
      resetSubmissionIntent();
      syncAllUi();
    });
    modeBtns.push({ id, btn: b });
    modeSeg.append(b);
  }
  modeRow.append(modeLbl, modeSeg);

  // Model selector row
  const modelRow = document.createElement('div');
  modelRow.className = 'image-gen-inline-row';
  const modelLbl = document.createElement('span');
  modelLbl.className = 'image-gen-inline-label';
  modelLbl.textContent = '模型';
  const modelSelect = document.createElement('select');
  modelSelect.className = 'image-gen-select';
  modelSelect.addEventListener('change', () => {
    draft.model = modelSelect.value;
    confirmCb.checked = false;
    resetSubmissionIntent();
    syncAllUi();
  });
  modelRow.append(modelLbl, modelSelect);

  const hintEl = document.createElement('div');
  hintEl.className = 'image-gen-hint';

  // Probe retry bar (shown only if capability probe fails)
  const retryProbeBtn = document.createElement('button');
  retryProbeBtn.type = 'button';
  retryProbeBtn.className = 'img-insp-link-btn';
  retryProbeBtn.textContent = '重新探测渠道';
  retryProbeBtn.hidden = true;

  // Network-interruption recovery banner (prevents double charge!)
  const recoveryBanner = document.createElement('div');
  recoveryBanner.className = 'image-recovery-banner';
  recoveryBanner.hidden = true;
  const recoveryMsg = document.createElement('div');
  recoveryMsg.className = 'image-recovery-msg';
  const recoveryActions = document.createElement('div');
  recoveryActions.className = 'image-recovery-actions';
  const checkJobBtn = document.createElement('button');
  checkJobBtn.type = 'button';
  checkJobBtn.className = 'img-insp-flat-btn';
  checkJobBtn.textContent = '查询原任务状态';
  const clearInterruptBtn = document.createElement('button');
  clearInterruptBtn.type = 'button';
  clearInterruptBtn.className = 'img-insp-link-btn';
  clearInterruptBtn.textContent = '已核实未扣费，解锁新提交';
  recoveryActions.append(checkJobBtn, clearInterruptBtn);
  recoveryBanner.append(recoveryMsg, recoveryActions);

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
  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'img-insp-flat-btn';
  copyBtn.textContent = '复制提示词';
  const submitBtn = document.createElement('button');
  submitBtn.type = 'button';
  submitBtn.className = 'image-gen-submit';
  footer.append(copyBtn, submitBtn);

  body.append(
    opStrip,
    refSection,
    promptInput,
    negDetails,
    ratioRow,
    extraRow,
    modeRow,
    modelRow,
    hintEl,
    retryProbeBtn,
    recoveryBanner,
    confirmWrap,
    footer
  );
  pop.append(head, body);

  const renderReferencesUi = (maxRefs: number) => {
    const ready = getReadyCanvasImages(state.doc);
    const readyById = new Map(ready.map((img) => [img.id, img]));
    draft.referenceItemIds = draft.referenceItemIds.filter((id) => readyById.has(id));
    if (maxRefs > 0 && draft.referenceItemIds.length > maxRefs) {
      draft.referenceItemIds = draft.referenceItemIds.slice(0, maxRefs);
    }

    refLabel.textContent =
      maxRefs > 0
        ? `参考图 (${draft.referenceItemIds.length}/${maxRefs})`
        : `参考图 (${draft.referenceItemIds.length})`;

    const atCap = maxRefs > 0 && draft.referenceItemIds.length >= maxRefs;
    refPickerToggle.disabled = ready.length === 0;
    refPickerToggle.setAttribute('aria-expanded', String(refGalleryOpen && ready.length > 0));
    refPickerToggle.textContent =
      ready.length === 0
        ? '画布暂无可用图片'
        : refGalleryOpen
          ? `收起图库 (${ready.length})`
          : atCap
            ? `管理已选 (${draft.referenceItemIds.length}/${maxRefs})`
            : `+ 选择画布图片 (${ready.length})`;

    refGallery.hidden = !refGalleryOpen || ready.length === 0;
    refGallery.replaceChildren();
    if (!refGallery.hidden) {
      for (const img of ready) {
        const selectedIdx = draft.referenceItemIds.indexOf(img.id);
        const isSelected = selectedIdx >= 0;
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'image-ref-card';
        card.dataset.selected = String(isSelected);
        card.disabled = !isSelected && atCap;
        const friendly = formatFriendlyImageName(img);
        const dims = formatImageDims(img);
        card.title = `${img.name || friendly}${dims ? ` (${dims})` : ''} · 点击${isSelected ? '取消' : '添加'}`;

        const thumbWrap = document.createElement('div');
        thumbWrap.className = 'image-ref-card-thumb-wrap';
        const thumb = document.createElement('img');
        thumb.src = canvasImageUrl(apiBase, originCanvasId, img.imagePath);
        thumb.alt = friendly;
        thumb.loading = 'lazy';
        thumb.className = 'image-ref-card-thumb';
        thumbWrap.append(thumb);
        if (isSelected) {
          const badge = document.createElement('span');
          badge.className = 'image-ref-card-badge';
          badge.textContent = `图${selectedIdx + 1}`;
          thumbWrap.append(badge);
        }

        const meta = document.createElement('div');
        meta.className = 'image-ref-card-meta';
        const nameSpan = document.createElement('span');
        nameSpan.className = 'image-ref-card-name';
        nameSpan.textContent = friendly;
        meta.append(nameSpan);
        if (dims) {
          const dimSpan = document.createElement('span');
          dimSpan.className = 'image-ref-card-dim';
          dimSpan.textContent = dims;
          meta.append(dimSpan);
        }

        card.append(thumbWrap, meta);
        card.addEventListener('click', () => {
          if (isSelected) {
            draft.referenceItemIds = draft.referenceItemIds.filter((x) => x !== img.id);
          } else {
            if (maxRefs > 0 && draft.referenceItemIds.length >= maxRefs) return;
            draft.referenceItemIds.push(img.id);
            if (activeOperation === 'generate') activeOperation = 'edit';
          }
          resetSubmissionIntent();
          syncAllUi();
        });
        refGallery.append(card);
      }
    }

    refChips.replaceChildren();
    if (draft.referenceItemIds.length === 0) {
      const empty = document.createElement('span');
      empty.className = 'image-ref-empty';
      empty.textContent =
        activeOperation === 'generate'
          ? '未选参考图（纯文生图）'
          : '请从上方图库点击选择至少 1 张画布参考图';
      refChips.append(empty);
      return;
    }

    draft.referenceItemIds.forEach((id, idx) => {
      const img = readyById.get(id);
      if (!img) return;
      const friendly = formatFriendlyImageName(img);
      const chip = document.createElement('div');
      chip.className = 'image-ref-chip';
      chip.title = img.name || friendly;
      const thumb = document.createElement('img');
      thumb.src = canvasImageUrl(apiBase, originCanvasId, img.imagePath);
      thumb.alt = friendly;
      thumb.className = 'image-ref-thumb';
      const tag = document.createElement('span');
      tag.className = 'image-ref-tag';
      tag.textContent = `图${idx + 1}`;
      const nm = document.createElement('span');
      nm.className = 'image-ref-name';
      nm.textContent = friendly;
      chip.append(thumb, tag, nm);

      if (idx > 0) {
        const up = document.createElement('button');
        up.type = 'button';
        up.className = 'image-ref-act';
        up.title = '前移';
        up.textContent = '←';
        up.addEventListener('click', () => {
          const arr = draft.referenceItemIds;
          [arr[idx - 1], arr[idx]] = [arr[idx], arr[idx - 1]];
          resetSubmissionIntent();
          syncAllUi();
        });
        chip.append(up);
      }
      if (idx < draft.referenceItemIds.length - 1) {
        const down = document.createElement('button');
        down.type = 'button';
        down.className = 'image-ref-act';
        down.title = '后移';
        down.textContent = '→';
        down.addEventListener('click', () => {
          const arr = draft.referenceItemIds;
          [arr[idx + 1], arr[idx]] = [arr[idx], arr[idx + 1]];
          resetSubmissionIntent();
          syncAllUi();
        });
        chip.append(down);
      }
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'image-ref-act';
      rm.title = '移除';
      rm.textContent = '×';
      rm.addEventListener('click', () => {
        draft.referenceItemIds = draft.referenceItemIds.filter((x) => x !== id);
        resetSubmissionIntent();
        syncAllUi();
      });
      chip.append(rm);
      refChips.append(chip);
    });
  };

  refPickerToggle.addEventListener('click', () => {
    refGalleryOpen = !refGalleryOpen;
    syncAllUi();
  });

  const syncConfirmText = () => {
    const paid = draft.provider === 'maker' || draft.provider === 'custom';
    confirmWrap.hidden = !paid;
    if (!paid) {
      confirmCb.checked = false;
      return;
    }
    const provLabel = draft.provider === 'maker' ? '内置生图' : '自定义 API';
    const modelLabel = draft.model || modelSelect.value || '默认模型';
    const refPart = draft.referenceItemIds.length
      ? ` · ${draft.referenceItemIds.length}张参考`
      : '';
    const qualPart = draft.quality ? ` · ${draft.quality}` : '';
    confirmTxt.textContent = `确认计费提交：${provLabel} · ${modelLabel} · ${draft.aspectRatio}${qualPart} · ${draft.count}张${refPart}`;
  };

  const syncAllUi = () => {
    for (const { id, btn } of opBtns) {
      btn.setAttribute('aria-pressed', String(id === activeOperation));
    }
    for (const { id, btn } of modeBtns) {
      btn.setAttribute('aria-pressed', String(id === draft.provider));
    }

    const paid = draft.provider === 'maker' || draft.provider === 'custom';
    const opCap = resolveOperationCapability(caps, draft.provider, activeOperation);
    const models = opCap?.models ?? [];

    // Models select
    modelSelect.replaceChildren();
    for (const m of models) {
      const opt = document.createElement('option');
      opt.value = m.id;
      opt.textContent = m.label || m.id;
      modelSelect.append(opt);
    }
    if (models.length > 0) {
      if (!models.some((m) => m.id === draft.model)) {
        draft.model =
          opCap?.defaultModel && models.some((m) => m.id === opCap.defaultModel)
            ? opCap.defaultModel
            : models[0].id;
      }
      modelSelect.value = draft.model;
    }
    modelRow.hidden = !paid || models.length === 0;

    // Active model reference limit
    const activeModelMeta = models.find((m) => m.id === draft.model);
    const maxRefs = paid
      ? (activeModelMeta?.maxReferenceImages ?? opCap?.maxReferenceImages ?? 14)
      : 14;
    renderReferencesUi(maxRefs);

    // Aspect ratios from capability or default
    const allowedRatios =
      paid && opCap?.aspectRatio?.values?.length
        ? opCap.aspectRatio.values
        : [...DEFAULT_ASPECT_RATIOS];
    if (!allowedRatios.includes(draft.aspectRatio)) {
      draft.aspectRatio = allowedRatios[0] || '1:1';
    }
    ratioPills.replaceChildren();
    for (const r of allowedRatios) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'image-gen-pill';
      b.textContent = r;
      b.setAttribute('aria-pressed', String(draft.aspectRatio === r));
      b.addEventListener('click', () => {
        draft.aspectRatio = r;
        resetSubmissionIntent();
        syncAllUi();
      });
      ratioPills.append(b);
    }

    // Batch count limit
    const maxBatch = paid ? Math.max(1, Math.min(4, opCap?.maxBatchCount ?? 4)) : 4;
    if (draft.count > maxBatch) draft.count = maxBatch;
    countBtns.forEach((b, idx) => {
      const n = BATCH_COUNTS[idx];
      b.disabled = n > maxBatch;
      b.setAttribute('aria-pressed', String(draft.count === n));
    });

    // Quality options
    const qualities = paid ? (opCap?.quality ?? []) : [];
    qualitySelect.replaceChildren();
    if (qualities.length > 0) {
      qualitySelect.hidden = false;
      for (const q of qualities) {
        const opt = document.createElement('option');
        opt.value = q;
        opt.textContent = q;
        qualitySelect.append(opt);
      }
      if (!qualities.includes(draft.quality)) draft.quality = qualities[0];
      qualitySelect.value = draft.quality;
    } else {
      qualitySelect.hidden = true;
      draft.quality = '';
    }

    // Transparent option
    const supportsTrans = Boolean(
      !paid || activeModelMeta?.supportsTransparent || opCap?.supportsTransparent
    );
    transparentWrap.hidden = !supportsTrans;
    if (!supportsTrans) draft.transparent = false;
    transparentCb.checked = draft.transparent;

    retryProbeBtn.hidden = !probeError;
    recoveryBanner.hidden = !interruptedRequestId;

    // Capability & validation message
    const needsRef = activeOperation !== 'generate';
    let blockedReason: string | null = null;
    if (interruptedRequestId) {
      blockedReason = '上次付费请求结果未知，请先查询原任务状态，禁止直接重投。';
    } else if (paid && probing) {
      blockedReason = '正在探测渠道能力，请稍候…（不会重置你的首选渠道）';
    } else if (paid && probeError) {
      blockedReason = `渠道探测失败：${probeError}`;
    } else if (paid && !opCap?.available) {
      blockedReason = opCap?.reason || '当前渠道暂不可用，请检查配置或切换渠道。';
    } else if (needsRef && draft.referenceItemIds.length === 0) {
      blockedReason = '当前操作至少需要选择 1 张画布参考图。';
    }

    if (blockedReason) {
      hintEl.textContent = blockedReason;
      hintEl.dataset.tone = interruptedRequestId || probeError ? 'error' : 'info';
    } else if (paid) {
      hintEl.textContent =
        draft.count > 1
          ? `异步批量提交 ${draft.count} 张结果，支持后台刷新、停止等待与原结果恢复。`
          : '异步提交并立即创建生图卡槽，可在画布与侧栏实时跟踪与恢复原结果。';
      delete hintEl.dataset.tone;
    } else {
      hintEl.textContent =
        '注意：此模式不会调用在线生图模型，仅在画布创建待办卡槽，等待外部 AI Agent 回填图片。';
      delete hintEl.dataset.tone;
    }

    syncConfirmText();
    submitBtn.textContent = paid
      ? draft.count > 1
        ? `提交 ${draft.count} 张${opLabels[activeOperation]}`
        : `提交${opLabels[activeOperation]}`
      : draft.count > 1
        ? `创建 ${draft.count} 个待办卡槽`
        : '加入画布待办';
    submitBtn.disabled = Boolean(blockedReason);
  };

  const runProbe = () => {
    probing = true;
    probeError = null;
    syncAllUi();
    void probeCanvasImageProviders(originCanvasId)
      .then((res) => {
        if (disposed || state.doc?.id !== originCanvasId) return;
        caps = res;
        probing = false;
        probeError = null;
        syncAllUi();
      })
      .catch((err) => {
        if (disposed || state.doc?.id !== originCanvasId) return;
        probing = false;
        probeError = (err as Error).message || '无法连接本地控制台';
        syncAllUi();
      });
  };
  retryProbeBtn.addEventListener('click', runProbe);

  checkJobBtn.addEventListener('click', async () => {
    if (!interruptedRequestId) return;
    checkJobBtn.disabled = true;
    try {
      const jobs = await refreshCanvasAndJobs(originCanvasId);
      const matched = jobs.filter(
        (j) =>
          j.requestId === interruptedRequestId || j.requestId.startsWith(interruptedRequestId + ':')
      );
      if (matched.length > 0) {
        const j = matched[0];
        recoveryMsg.textContent = `已找到原任务（执行态: ${j.executionState}，交付态: ${j.deliveryState}）。请在画布卡片上查看或恢复原结果。`;
        if (j.executionState === 'running' || j.executionState === 'queued') {
          watchCanvasImageJobs(originCanvasId);
        }
        showToast('已同步原任务状态到画布');
      } else {
        const direct = await listCanvasImageJobs(originCanvasId, {
          requestId: interruptedRequestId,
        }).catch(() => []);
        if (direct.length > 0) {
          recoveryMsg.textContent = `找到原任务：${direct[0].executionState}，已刷新画布。`;
        } else {
          recoveryMsg.textContent =
            '服务端账本中未找到该 requestId（请求可能未到达本机服务端）。若已确认未扣费，可点击右侧按钮解锁。';
        }
      }
    } catch (err) {
      showToast((err as Error).message || '查询任务失败', 'error');
    } finally {
      if (!disposed) checkJobBtn.disabled = false;
    }
  });

  clearInterruptBtn.addEventListener('click', () => {
    interruptedRequestId = null;
    requestId = createStableRequestId();
    confirmCb.checked = false;
    syncAllUi();
  });

  copyBtn.addEventListener('click', () => {
    const p = promptInput.value.trim();
    if (!p) {
      promptInput.focus();
      showToast('请先输入画面描述');
      return;
    }
    const text = `[${opLabels[activeOperation]} · 比例 ${draft.aspectRatio} · ${draft.count}张] ${p}`;
    void navigator.clipboard?.writeText(text).then(
      () => showToast('已复制生图提示词'),
      () => showToast('复制失败，请手动复制输入框内容', 'error')
    );
  });

  // Mount & anchor near triggering button
  canvas.append(pop);
  syncAllUi();
  runProbe();

  const anchor = options?.anchorEl;
  const popW = Math.min(400, Math.max(320, window.innerWidth - 28));
  pop.style.width = `${popW}px`;
  if (anchor && anchor.isConnected) {
    const r = anchor.getBoundingClientRect();
    const left = Math.max(
      12,
      Math.min(window.innerWidth - popW - 12, r.left + r.width / 2 - popW / 2)
    );
    const preferBelow = r.bottom + 420 < window.innerHeight;
    if (preferBelow) {
      pop.style.top = `${Math.round(r.bottom + 8)}px`;
    } else {
      pop.style.bottom = `${Math.max(12, Math.round(window.innerHeight - r.top + 8))}px`;
    }
    pop.style.left = `${Math.round(left)}px`;
  } else {
    pop.style.top = '56px';
    pop.style.left = `${Math.max(12, Math.round((window.innerWidth - popW) / 2))}px`;
  }

  const onKeyDown = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      closeImageGenPopover();
    }
  };
  const onPointerDown = (ev: PointerEvent) => {
    const t = ev.target as Node | null;
    if (!t || pop.contains(t) || (anchor && anchor.contains(t))) return;
    closeImageGenPopover();
  };
  const onExternalClose = () => closeImageGenPopover();
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('pointerdown', onPointerDown, true);
  window.addEventListener('maker-canvas-switch', onExternalClose);
  window.addEventListener('maker-overlay-open', onExternalClose);

  activePopoverCleanup = () => {
    disposed = true;
    window.clearTimeout(draftSaveTimer);
    persistDraft();
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('pointerdown', onPointerDown, true);
    window.removeEventListener('maker-canvas-switch', onExternalClose);
    window.removeEventListener('maker-overlay-open', onExternalClose);
    pop.remove();
  };
  closeBtn.addEventListener('click', () => closeImageGenPopover());

  submitBtn.addEventListener('click', async () => {
    if (!state.doc || state.doc.id !== originCanvasId || interruptedRequestId) return;
    const prompt = promptInput.value.trim();
    if (!prompt) {
      promptInput.focus();
      showToast('请输入画面描述');
      return;
    }
    const paid = draft.provider === 'maker' || draft.provider === 'custom';
    if (paid && !confirmCb.checked) {
      confirmWrap.classList.add('warn');
      showToast('请先勾选计费确认');
      return;
    }

    const [rw, rh] = draft.aspectRatio.split(':').map(Number);
    const safeRw = Number.isFinite(rw) && rw > 0 ? rw : 1;
    const safeRh = Number.isFinite(rh) && rh > 0 ? rh : 1;
    const cardW = safeRw >= safeRh ? 320 : Math.round((320 * safeRw) / safeRh);
    const cardH = Math.round((cardW * safeRh) / safeRw);

    const readyById = new Map(getReadyCanvasImages(state.doc).map((img) => [img.id, img]));
    const firstRef = draft.referenceItemIds[0]
      ? readyById.get(draft.referenceItemIds[0])
      : undefined;
    const cardTitle = firstRef
      ? `${firstRef.name || '图片'} · ${opLabels[activeOperation]}`
      : prompt.slice(0, 14);
    const placeX = firstRef
      ? Math.round(firstRef.x + firstRef.width + 64)
      : Math.round(
          Math.max(
            0,
            ...(state.doc.nodes || []).map((n) => n.x + n.width),
            ...(state.doc.items || []).map((i) => i.x + i.width)
          ) + 72
        );
    const placeY = firstRef ? Math.round(firstRef.y) : 0;

    const opCap = resolveOperationCapability(caps, draft.provider, activeOperation);
    const providerFingerprint =
      opCap?.providerFingerprint ??
      (draft.provider === 'maker'
        ? caps?.maker?.providerFingerprint
        : draft.provider === 'custom'
          ? caps?.custom?.providerFingerprint
          : undefined);

    submitBtn.disabled = true;
    submitBtn.textContent = '提交中…';

    try {
      if (!paid) {
        // Reserve N todo slots
        let lastDoc = state.doc;
        let firstCreated: SvgImageItem | undefined;
        for (let i = 0; i < draft.count; i += 1) {
          const res = await apiJson<{ canvas: SvgCanvasDocument; item: SvgImageItem }>(
            '/canvases/' + encodeURIComponent(originCanvasId) + '/images/reserve',
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                name: draft.count > 1 ? `${cardTitle} #${i + 1}` : cardTitle,
                prompt,
                negativePrompt: draft.negativePrompt || undefined,
                provider: 'mcp',
                aspectRatio: draft.aspectRatio,
                operation: activeOperation,
                sourceItemId: draft.referenceItemIds[0],
                referenceItemIds: draft.referenceItemIds,
                linkFrom: firstRef
                  ? { fromId: firstRef.id, label: opLabels[activeOperation] }
                  : undefined,
                linkRefs: draft.referenceItemIds.map((fromId, idx) => ({
                  fromId,
                  order: idx + 1,
                  kind: 'reference' as const,
                  label: `图${idx + 1}`,
                })),
                x: placeX + (i % 2) * (cardW + 24),
                y: placeY + Math.floor(i / 2) * (cardH + 32),
                width: cardW,
                height: cardH,
                expectedRevision: lastDoc.revision,
              }),
            }
          );
          lastDoc = res.canvas;
          if (!firstCreated) firstCreated = res.item;
        }
        if (state.doc?.id === originCanvasId && mergeServerCanvasResponse(lastDoc)) {
          if (firstCreated) {
            setSingleSelection(firstCreated.id);
            fitWorldRectInCanvas(firstCreated, true);
          }
          renderAll();
          syncSelectionDom();
          closeImageGenPopover();
          showToast(
            draft.count > 1
              ? `已加入 ${draft.count} 个画布生图待办`
              : `已加入画布生图待办「${cardTitle}」`
          );
        }
        return;
      }

      const res = await apiJson<{
        canvas: SvgCanvasDocument;
        item: SvgImageItem;
        items?: SvgImageItem[];
        job?: ImageJobRecord;
        jobs?: ImageJobRecord[];
        receipt?: ImageJobReceipt;
        remoteStatus?: string;
      }>('/canvases/' + encodeURIComponent(originCanvasId) + '/images/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: cardTitle,
          prompt,
          negativePrompt: draft.negativePrompt || undefined,
          provider: draft.provider,
          providerFingerprint,
          model: !modelRow.hidden ? modelSelect.value : undefined,
          aspectRatio: draft.aspectRatio,
          quality: draft.quality || undefined,
          transparent: draft.transparent || undefined,
          operation: activeOperation,
          sourceItemId: draft.referenceItemIds[0],
          referenceItemIds: draft.referenceItemIds,
          linkFrom: firstRef
            ? { fromId: firstRef.id, label: opLabels[activeOperation] }
            : undefined,
          count: draft.count,
          x: placeX,
          y: placeY,
          width: cardW,
          height: cardH,
          requestId,
          async: true,
          confirmed: true,
          expectedRevision: state.doc.revision,
        }),
      });

      const merged = mergeServerCanvasResponse(res.canvas);
      if (merged && !disposed && state.doc?.id === originCanvasId) {
        setSingleSelection(res.item.id);
        renderAll();
        syncSelectionDom();
        fitWorldRectInCanvas(res.item, true);
        watchCanvasImageJobs(originCanvasId);
        // Clear session prompt after successful dispatch so next new card starts clean
        if (!slotItem) sessionDraftStore.delete(draftKey);
        closeImageGenPopover();
      }
      if (res.remoteStatus === 'unknown') {
        showToast('远端状态未知，请先查看卡片状态，勿重复提交', 'error');
      } else if (res.receipt?.deduplicated) {
        showToast('已复用同一请求的任务记录（未重复扣费）');
      } else if (res.remoteStatus === 'queued' || res.remoteStatus === 'running') {
        showToast(
          draft.count > 1
            ? `已提交 ${draft.count} 张批量任务，后台生成中`
            : `已提交「${cardTitle}」，后台生成中`
        );
      } else if (res.item.status === 'failed' || res.remoteStatus === 'failed') {
        showToast(res.item.generation?.error || '生图请求未完成，请核实后重试', 'error');
      } else {
        showToast(`已完成「${cardTitle}」`);
      }
    } catch (err) {
      const msg = (err as Error).message || '提交失败';
      const isKnownValidationReject =
        /400|409|413|422|PROVIDER_CHANGED|INVALID_ARGS|缺少|上限|不支持|确认/i.test(msg);
      if (paid && !isKnownValidationReject) {
        // Network/timeout interruption: lock blind re-submit and show recovery banner!
        interruptedRequestId = requestId;
        recoveryMsg.textContent = `提交中断（requestId: ${requestId.slice(0, 8)}…），远端是否已扣费未知。请先点击「查询原任务状态」，切勿盲目重复提交。`;
        showToast('请求中断，远端执行状态未知；请先查询原任务', 'error');
      } else {
        showToast(msg, 'error');
      }
      if (!disposed) {
        confirmCb.checked = false;
        syncAllUi();
      }
    }
  });

  window.setTimeout(() => promptInput.focus({ preventScroll: true }), 40);
}
