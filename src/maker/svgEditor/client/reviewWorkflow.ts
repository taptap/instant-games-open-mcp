import type {
  SvgArtboardNode,
  SvgCanvasDocument,
  SvgPendingReviewAnnotation,
  SvgReviewMode,
  SvgReviewStatus,
  SvgStampItem,
  SvgStampReview,
  SvgWorldRect,
} from '../model.js';
import {
  camera,
  ensureItems,
  makeItemId,
  projectKey,
  setSingleSelection,
  STAMP_PRESETS,
  state,
  timelinePlayers,
} from './editorState.js';
import { canvas, reviewPopover, reviewQueueBtn, reviewQueuePanel } from './editorDom.js';
import { ensureCanvas, markLayoutEdited, queueSave } from './canvasPersistence.js';
import { pushUndoSnapshot } from './canvasSelection.js';
import { focusNodeAt, originX, originY } from './camera.js';
import { flashButtonCopied, showToast } from './api.js';
import { buildBatchReviewPrompt, buildReviewPrompt } from './qaPromptBuilder.js';
import { renderAll, syncSelectionDom } from './editorView.js';

export const REVIEW_QUICK_TAGS: readonly string[] = [
  '层级遮挡',
  '部件不全',
  '动效问题',
  '比例构图',
  '配色风格',
  'UI 对齐',
];

let activeReviewStampId: string | null = null;
let reviewQueueOpen = false;
let renderedPopoverKey = '';
let commentSaveTimer: number | undefined;

function flushPendingCommentSave() {
  if (commentSaveTimer !== undefined) {
    window.clearTimeout(commentSaveTimer);
    commentSaveTimer = undefined;
    queueSave();
  }
}

function scheduleCommentSave() {
  if (commentSaveTimer !== undefined) window.clearTimeout(commentSaveTimer);
  commentSaveTimer = window.setTimeout(() => {
    commentSaveTimer = undefined;
    queueSave();
  }, 260);
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, Math.round(value * 1000) / 1000));
}

function rectsOverlap(a: SvgWorldRect, b: SvgWorldRect): boolean {
  return (
    a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height
  );
}

/** Find the topmost artboard containing (or within 48px of) a world point. */
export function findTargetNodeForPoint(
  doc: SvgCanvasDocument | null | undefined,
  wx: number,
  wy: number,
  margin = 48
): SvgArtboardNode | undefined {
  if (!doc?.nodes.length) return undefined;
  let inside: SvgArtboardNode | undefined;
  let nearest: SvgArtboardNode | undefined;
  let bestDist = Infinity;
  for (let i = doc.nodes.length - 1; i >= 0; i -= 1) {
    const node = doc.nodes[i];
    if (wx >= node.x && wx <= node.x + node.width && wy >= node.y && wy <= node.y + node.height) {
      inside = node;
      break;
    }
    const dx = Math.max(0, node.x - wx, wx - (node.x + node.width));
    const dy = Math.max(0, node.y - wy, wy - (node.y + node.height));
    const dist = Math.hypot(dx, dy);
    if (dist <= margin && dist < bestDist) {
      bestDist = dist;
      nearest = node;
    }
  }
  return inside ?? nearest;
}

/** Hit-test the most specific foreground layer bbox on an artboard for normalized [rx, ry] in [0..1]. */
export function hitTestNodeLayer(
  node: SvgArtboardNode,
  rx: number,
  ry: number
): { id: string; label?: string } | undefined {
  const layers = node.layers;
  const vb = node.viewBox;
  if (!layers?.length || !vb || vb.width <= 0 || vb.height <= 0) return undefined;
  const sx = vb.minX + rx * vb.width;
  const sy = vb.minY + ry * vb.height;
  const vbArea = vb.width * vb.height;
  let hit: { id: string; label?: string; depth: number; area: number; isBg: boolean } | undefined;
  for (const layer of layers) {
    const b = layer.bbox;
    if (!b || b.width <= 0 || b.height <= 0) continue;
    if (sx < b.x || sx > b.x + b.width || sy < b.y || sy > b.y + b.height) continue;
    const area = b.width * b.height;
    const isBg = area >= vbArea * 0.72;
    if (
      !hit ||
      (hit.isBg && !isBg) ||
      (hit.isBg === isBg && (area < hit.area || (area === hit.area && layer.depth > hit.depth)))
    ) {
      hit = { id: layer.id, label: layer.label, depth: layer.depth, area, isBg };
    }
  }
  return hit ? { id: hit.id, label: hit.label } : undefined;
}

/** Collect nearby red boxes, arrows, notes, texts and pen marks on the same artboard. */
export function collectNearbyReviewAnnotations(
  doc: SvgCanvasDocument,
  node: SvgArtboardNode
): SvgPendingReviewAnnotation[] {
  const out: SvgPendingReviewAnnotation[] = [];
  const vb = node.viewBox;
  for (const item of doc.items ?? []) {
    if (
      item.type === 'frame' ||
      item.type === 'image' ||
      item.type === 'sandbox' ||
      item.type === 'stamp'
    ) {
      continue;
    }
    const box: SvgWorldRect =
      item.type === 'arrow'
        ? {
            x: item.x + Math.min(item.from[0], item.to[0]),
            y: item.y + Math.min(item.from[1], item.to[1]),
            width: Math.max(1, Math.abs(item.to[0] - item.from[0])),
            height: Math.max(1, Math.abs(item.to[1] - item.from[1])),
          }
        : { x: item.x, y: item.y, width: item.width, height: item.height };
    const dx = Math.max(0, node.x - (box.x + box.width), box.x - (node.x + node.width));
    const dy = Math.max(0, node.y - (box.y + box.height), box.y - (node.y + node.height));
    if (Math.hypot(dx, dy) > 160) continue;

    const relBounds: SvgWorldRect | undefined =
      node.width > 0 && node.height > 0
        ? {
            x: clamp01((box.x - node.x) / node.width),
            y: clamp01((box.y - node.y) / node.height),
            width: clamp01(box.width / node.width),
            height: clamp01(box.height / node.height),
          }
        : undefined;

    let hitLayerIds: string[] | undefined;
    if (relBounds && vb && vb.width > 0 && vb.height > 0 && node.layers?.length) {
      const svgRect: SvgWorldRect = {
        x: vb.minX + relBounds.x * vb.width,
        y: vb.minY + relBounds.y * vb.height,
        width: Math.max(1, relBounds.width * vb.width),
        height: Math.max(1, relBounds.height * vb.height),
      };
      const hits = node.layers
        .filter((l) => l.bbox && rectsOverlap(l.bbox, svgRect))
        .slice(0, 6)
        .map((l) => l.id);
      if (hits.length > 0) hitLayerIds = hits;
    }

    const summary =
      item.type === 'note' || item.type === 'text'
        ? item.text.trim() || (item.type === 'note' ? '便签批注' : '文字批注')
        : item.type === 'arrow'
          ? item.label?.trim() || '指向箭头'
          : item.type === 'pen'
            ? `手绘圈注（${item.points.length} 点）`
            : '框选标记';

    out.push({
      itemId: item.id,
      itemType: item.type,
      summary: summary.slice(0, 200),
      ...(relBounds ? { relBounds } : {}),
      ...(hitLayerIds ? { hitLayerIds } : {}),
    });
  }
  return out;
}

export function createBoundReviewForStamp(
  doc: SvgCanvasDocument,
  stampId: string,
  wx: number,
  wy: number
): SvgStampReview | undefined {
  const target = findTargetNodeForPoint(doc, wx, wy);
  if (!target) return undefined;
  const rx = target.width > 0 ? clamp01((wx - target.x) / target.width) : 0.5;
  const ry = target.height > 0 ? clamp01((wy - target.y) / target.height) : 0.5;
  const hit = hitTestNodeLayer(target, rx, ry);
  const status: SvgReviewStatus = stampId === 'approve' ? 'approved' : 'open';
  const mode: SvgReviewMode = stampId === 'revise' ? 'branch' : 'in-place';
  return {
    targetNodeId: target.id,
    status,
    mode,
    round: 1,
    relPoint: [rx, ry],
    ...(hit ? { hitLayerId: hit.id, ...(hit.label ? { hitLayerLabel: hit.label } : {}) } : {}),
    updatedAt: new Date().toISOString(),
  };
}

export function getNodeReviewStatus(
  doc: SvgCanvasDocument | null | undefined,
  nodeId: string
): { status: SvgReviewStatus; stampId: string; count: number } | undefined {
  if (!doc?.items?.length) return undefined;
  let openStamp: SvgStampItem | undefined;
  let revisedStamp: SvgStampItem | undefined;
  let approvedStamp: SvgStampItem | undefined;
  let openCount = 0;
  let revisedCount = 0;
  for (const item of doc.items) {
    if (item.type !== 'stamp' || item.review?.targetNodeId !== nodeId) continue;
    if (item.review.status === 'open') {
      openStamp ??= item;
      openCount += 1;
    } else if (item.review.status === 'revised') {
      revisedStamp ??= item;
      revisedCount += 1;
    } else if (item.review.status === 'approved') {
      approvedStamp ??= item;
    }
  }
  if (openStamp) return { status: 'open', stampId: openStamp.id, count: openCount };
  if (revisedStamp) return { status: 'revised', stampId: revisedStamp.id, count: revisedCount };
  if (approvedStamp) return { status: 'approved', stampId: approvedStamp.id, count: 1 };
  return undefined;
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

export function isReviewPopoverOpen(): boolean {
  return Boolean(activeReviewStampId && reviewPopover && !reviewPopover.hidden);
}

export function closeReviewPopover() {
  flushPendingCommentSave();
  activeReviewStampId = null;
  renderedPopoverKey = '';
  if (reviewPopover) reviewPopover.hidden = true;
}

export function setReviewQueueOpen(open: boolean) {
  reviewQueueOpen = open;
  if (reviewQueuePanel) reviewQueuePanel.hidden = !open;
  if (reviewQueueBtn) reviewQueueBtn.setAttribute('aria-expanded', String(open));
}

function positionReviewPopover(stamp: SvgStampItem, node?: SvgArtboardNode) {
  if (!reviewPopover) return;
  const hostRect = canvas.getBoundingClientRect();
  const popW = 336;
  const popH = Math.min(440, Math.max(240, reviewPopover.offsetHeight || 310));
  const anchorEl =
    (node
      ? canvas.querySelector<HTMLElement>(`.artboard[data-node-id="${CSS.escape(node.id)}"]`)
      : null) ??
    canvas.querySelector<HTMLElement>(`.canvas-item[data-item-id="${CSS.escape(stamp.id)}"]`);

  let screenLeft: number;
  let screenRight: number;
  let screenTop: number;
  if (anchorEl) {
    const rect = anchorEl.getBoundingClientRect();
    screenLeft = rect.left - hostRect.left;
    screenRight = rect.right - hostRect.left;
    screenTop = rect.top - hostRect.top;
  } else {
    const anchorRightWorld = node ? node.x + node.width : stamp.x + stamp.width;
    const anchorLeftWorld = node ? node.x : stamp.x;
    const anchorTopWorld = node ? node.y : stamp.y;
    screenRight = anchorRightWorld * camera.scale + originX();
    screenLeft = anchorLeftWorld * camera.scale + originX();
    screenTop = anchorTopWorld * camera.scale + originY();
  }

  let left = screenRight + 16;
  if (left + popW > hostRect.width - 16) {
    left = screenLeft - popW - 16;
  }
  left = Math.max(16, Math.min(hostRect.width - popW - 16, left));
  const top = Math.max(68, Math.min(hostRect.height - popH - 20, screenTop));
  reviewPopover.style.left = `${Math.round(left)}px`;
  reviewPopover.style.top = `${Math.round(top)}px`;
}

export function openReviewPopover(stampItemId: string, focusComment = false) {
  if (!reviewPopover || !state.doc) return;
  const stamp = state.doc.items?.find(
    (entry): entry is SvgStampItem => entry.type === 'stamp' && entry.id === stampItemId
  );
  if (!stamp) {
    closeReviewPopover();
    return;
  }
  // Auto-bind to nearest artboard if stamp wasn't bound yet
  if (!stamp.review) {
    const cx = stamp.x + stamp.width / 2;
    const cy = stamp.y + stamp.height / 2;
    const bound = createBoundReviewForStamp(state.doc, stamp.stampId, cx, cy);
    if (bound) {
      stamp.review = bound;
      queueSave();
    }
  }
  activeReviewStampId = stamp.id;
  renderedPopoverKey = '';
  setReviewQueueOpen(false);
  renderReviewPopoverContent(stamp, focusComment);
}

function getLiveStamp(stampId: string): SvgStampItem | undefined {
  return state.doc?.items?.find(
    (entry): entry is SvgStampItem => entry.type === 'stamp' && entry.id === stampId
  );
}

function writeLiveComment(
  stampId: string,
  rawText: string
): { stamp?: SvgStampItem; review?: SvgStampReview } {
  const liveStamp = getLiveStamp(stampId);
  if (!liveStamp?.review) return {};
  const nextVal = rawText.trim().slice(0, 800);
  liveStamp.review.comment = nextVal || undefined;
  liveStamp.review.updatedAt = new Date().toISOString();
  markLayoutEdited();
  return { stamp: liveStamp, review: liveStamp.review };
}

function mutateStampReview(
  stampId: string,
  updater: (stamp: SvgStampItem, review: SvgStampReview) => void
) {
  if (!state.doc) return;
  const stamp = getLiveStamp(stampId);
  if (!stamp?.review) return;
  pushUndoSnapshot();
  updater(stamp, stamp.review);
  stamp.review.updatedAt = new Date().toISOString();
  markLayoutEdited();
  renderedPopoverKey = '';
  renderAll();
  syncSelectionDom();
  queueSave();
}

function renderReviewPopoverContent(stamp: SvgStampItem, focusComment = false) {
  if (!reviewPopover || !state.doc) return;
  const review = stamp.review;
  const node = review ? state.doc.nodes.find((n) => n.id === review.targetNodeId) : undefined;
  const doc = state.doc;

  const stateKey = JSON.stringify([
    doc.id,
    stamp.id,
    stamp.stampId,
    review?.status,
    review?.mode,
    review?.round,
    review?.comment,
    review?.tags,
    review?.resolvedByNodeId,
    review?.resolutionSummary,
    node?.title,
  ]);
  if (!reviewPopover.hidden && renderedPopoverKey === stateKey) {
    positionReviewPopover(stamp, node);
    return;
  }
  renderedPopoverKey = stateKey;

  reviewPopover.replaceChildren();
  reviewPopover.hidden = false;

  const head = document.createElement('div');
  head.className = 'review-pop-head';
  const headInfo = document.createElement('div');
  headInfo.className = 'review-pop-title-group';
  const badge = document.createElement('span');
  badge.className = 'review-status-pill';
  const status = review?.status ?? 'open';
  badge.dataset.status = status;
  badge.textContent =
    status === 'revised'
      ? `已修改 · 待复审`
      : status === 'approved'
        ? `已通过`
        : `待返修 · R${review?.round ?? 1}`;
  const title = document.createElement('strong');
  title.className = 'review-pop-target';
  title.textContent = node ? node.title : '未绑定画板';
  headInfo.append(badge, title);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'mini-icon-btn';
  closeBtn.setAttribute('aria-label', '关闭评审面板');
  closeBtn.textContent = '✕';
  closeBtn.addEventListener('click', () => closeReviewPopover());
  head.append(headInfo, closeBtn);
  reviewPopover.append(head);

  if (!review || !node) {
    const empty = document.createElement('div');
    empty.className = 'review-pop-empty';
    empty.textContent = '将贴纸放到任意 SVG 画板上，即可绑定该画板并记录评审意见。';
    reviewPopover.append(empty);
    positionReviewPopover(stamp, node);
    return;
  }

  const body = document.createElement('div');
  body.className = 'review-pop-body';

  const annotations = collectNearbyReviewAnnotations(doc, node);
  if (review.hitLayerId || annotations.length > 0) {
    const metaRow = document.createElement('div');
    metaRow.className = 'review-meta-row';
    if (review.hitLayerId) {
      const chip = document.createElement('span');
      chip.className = 'review-meta-chip';
      chip.textContent = `图层：${review.hitLayerLabel || review.hitLayerId}`;
      metaRow.append(chip);
    }
    if (annotations.length > 0) {
      const chip = document.createElement('span');
      chip.className = 'review-meta-chip';
      chip.textContent = `已关联 ${annotations.length} 处框选/箭头批注`;
      metaRow.append(chip);
    }
    body.append(metaRow);
  }

  if (status === 'revised') {
    const summaryCard = document.createElement('div');
    summaryCard.className = 'review-revised-box';
    if (review.comment) {
      const orig = document.createElement('div');
      orig.className = 'review-orig-quote';
      orig.textContent = `原意见：${review.comment}`;
      summaryCard.append(orig);
    }
    const aiNote = document.createElement('div');
    aiNote.className = 'review-ai-note';
    aiNote.textContent = `AI 反馈：${review.resolutionSummary || '已完成返修，请复核画板效果。'}`;
    summaryCard.append(aiNote);
    body.append(summaryCard);

    const footer = document.createElement('div');
    footer.className = 'review-pop-footer';
    const resolvedNode =
      review.resolvedByNodeId && review.resolvedByNodeId !== node.id
        ? doc.nodes.find((n) => n.id === review.resolvedByNodeId)
        : undefined;
    if (resolvedNode) {
      const jumpBtn = document.createElement('button');
      jumpBtn.type = 'button';
      jumpBtn.className = 'pill-btn';
      jumpBtn.textContent = '查看新版 →';
      jumpBtn.addEventListener('click', () => {
        setSingleSelection(resolvedNode.id);
        focusNodeAt(resolvedNode);
        syncSelectionDom();
      });
      footer.append(jumpBtn);
    }
    const rejectBtn = document.createElement('button');
    rejectBtn.type = 'button';
    rejectBtn.className = 'pill-btn';
    rejectBtn.textContent = '继续打回';
    rejectBtn.addEventListener('click', () => {
      mutateStampReview(stamp.id, (s, r) => {
        const preset = STAMP_PRESETS.find((p) => p.id === 'revise') || STAMP_PRESETS[1];
        s.stampId = preset.id;
        s.label = preset.label;
        s.color = preset.color;
        r.status = 'open';
        r.round = (r.round || 1) + 1;
        delete r.resolutionSummary;
      });
      openReviewPopover(stamp.id, true);
    });
    const approveBtn = document.createElement('button');
    approveBtn.type = 'button';
    approveBtn.className = 'pill-btn primary';
    approveBtn.textContent = '✓ 通过';
    approveBtn.addEventListener('click', () => {
      mutateStampReview(stamp.id, (s, r) => {
        const preset = STAMP_PRESETS.find((p) => p.id === 'approve') || STAMP_PRESETS[0];
        const cx = s.x + s.width / 2;
        const cy = s.y + s.height / 2;
        s.stampId = preset.id;
        s.label = preset.label;
        s.color = preset.color;
        s.width = preset.w;
        s.height = preset.h;
        s.x = Math.round(cx - preset.w / 2);
        s.y = Math.round(cy - preset.h / 2);
        r.status = 'approved';
      });
      closeReviewPopover();
      showToast(`已通过「${node.title}」评审`);
    });
    footer.append(rejectBtn, approveBtn);
    reviewPopover.append(body, footer);
    positionReviewPopover(stamp, node);
    return;
  }

  if (status === 'approved') {
    const okBox = document.createElement('div');
    okBox.className = 'review-revised-box';
    okBox.textContent = review.comment
      ? `已通过（第 ${review.round} 轮）：${review.comment}`
      : `该画板已标记通过（第 ${review.round} 轮）。`;
    body.append(okBox);
    const footer = document.createElement('div');
    footer.className = 'review-pop-footer';
    const reopenBtn = document.createElement('button');
    reopenBtn.type = 'button';
    reopenBtn.className = 'pill-btn';
    reopenBtn.textContent = '重新打回返修';
    reopenBtn.addEventListener('click', () => {
      mutateStampReview(stamp.id, (s, r) => {
        const preset = STAMP_PRESETS.find((p) => p.id === 'revise') || STAMP_PRESETS[1];
        s.stampId = preset.id;
        s.label = preset.label;
        s.color = preset.color;
        r.status = 'open';
        r.round = (r.round || 1) + 1;
      });
      openReviewPopover(stamp.id, true);
    });
    footer.append(reopenBtn);
    reviewPopover.append(body, footer);
    positionReviewPopover(stamp, node);
    return;
  }

  // status === 'open': mode switch + quick tags + human comment textarea + copy prompt
  const modeRow = document.createElement('div');
  modeRow.className = 'seg-group review-mode-switch';
  modeRow.setAttribute('role', 'radiogroup');
  modeRow.setAttribute('aria-label', '返修方式');
  const modes: Array<[SvgReviewMode, string]> = [
    ['branch', '衍生新板 · 自动连线'],
    ['in-place', '原地返修原板'],
  ];
  for (const [m, label] of modes) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'seg-btn';
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(review.mode === m));
    btn.setAttribute('aria-pressed', String(review.mode === m));
    btn.textContent = label;
    btn.addEventListener('click', () => {
      const live = getLiveStamp(stamp.id);
      if (!live?.review || live.review.mode === m) return;
      mutateStampReview(stamp.id, (_s, r) => {
        r.mode = m;
      });
      const updated = getLiveStamp(stamp.id);
      if (updated) renderReviewPopoverContent(updated, false);
    });
    modeRow.append(btn);
  }
  body.append(modeRow);

  const tagsWrap = document.createElement('div');
  tagsWrap.className = 'review-tags-wrap';
  const activeTags = new Set(review.tags ?? []);
  for (const tag of REVIEW_QUICK_TAGS) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'review-tag-btn';
    chip.setAttribute('aria-pressed', String(activeTags.has(tag)));
    chip.textContent = tag;
    chip.addEventListener('click', () => {
      mutateStampReview(stamp.id, (_s, r) => {
        const next = new Set(r.tags ?? []);
        if (next.has(tag)) next.delete(tag);
        else next.add(tag);
        r.tags = next.size > 0 ? Array.from(next) : undefined;
      });
      const updated = getLiveStamp(stamp.id);
      if (updated) renderReviewPopoverContent(updated, false);
    });
    tagsWrap.append(chip);
  }
  body.append(tagsWrap);

  const textarea = document.createElement('textarea');
  textarea.className = 'review-comment-input';
  textarea.rows = 3;
  textarea.maxLength = 800;
  textarea.placeholder = '写下不通过的原因或想改的地方（⌘/Ctrl+Enter 一键复制给 AI）…';
  textarea.value = review.comment || '';
  textarea.addEventListener('input', () => {
    writeLiveComment(stamp.id, textarea.value);
    renderedPopoverKey = '';
    scheduleCommentSave();
  });
  textarea.addEventListener('blur', () => {
    flushPendingCommentSave();
  });
  body.append(textarea);

  const footer = document.createElement('div');
  footer.className = 'review-pop-footer';
  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.className = 'pill-btn';
  saveBtn.textContent = '仅保存';
  saveBtn.addEventListener('click', () => {
    writeLiveComment(stamp.id, textarea.value);
    if (commentSaveTimer !== undefined) {
      window.clearTimeout(commentSaveTimer);
      commentSaveTimer = undefined;
    }
    renderAll();
    queueSave();
    closeReviewPopover();
  });

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'pill-btn primary';
  const copySpan = document.createElement('span');
  copySpan.textContent = '复制给 AI';
  copyBtn.append(copySpan);

  const triggerCopy = async () => {
    const live = writeLiveComment(stamp.id, textarea.value);
    const liveDoc = state.doc ?? doc;
    const liveStamp = live.stamp ?? stamp;
    const liveReview = live.review ?? review;
    const liveNode = liveDoc.nodes.find((n) => n.id === liveReview.targetNodeId) ?? node;
    queueSave();
    const livePlayer = timelinePlayers.get(liveNode.id);
    const prompt = buildReviewPrompt({
      canvasId: liveDoc.id,
      canvasTitle: liveDoc.title,
      projectKey: projectKey || undefined,
      node: liveNode,
      stamp: liveStamp,
      review: liveReview,
      annotations: collectNearbyReviewAnnotations(liveDoc, liveNode),
      preview: livePlayer?.available
        ? {
            timeMs: livePlayer.displayTime,
            segmentId: livePlayer.segment?.id,
            segmentLabel: livePlayer.segment?.label,
            basePreviewMode: livePlayer.basePreviewMode,
          }
        : undefined,
    });
    const ok = await copyText(prompt);
    if (ok) {
      flashButtonCopied(copyBtn, '已复制提示词');
    } else {
      showToast('剪贴板不可用，请手动复制', 'error');
    }
  };
  copyBtn.addEventListener('click', () => void triggerCopy());
  textarea.addEventListener('keydown', (ev) => {
    if ((ev.metaKey || ev.ctrlKey) && ev.key === 'Enter') {
      ev.preventDefault();
      void triggerCopy();
    } else if (ev.key === 'Escape') {
      ev.stopPropagation();
      closeReviewPopover();
    }
  });

  footer.append(saveBtn, copyBtn);
  reviewPopover.append(body, footer);
  positionReviewPopover(stamp, node);

  if (focusComment) {
    window.setTimeout(() => textarea.focus(), 0);
  }
}

export function syncReviewPopover() {
  if (!activeReviewStampId || !reviewPopover || reviewPopover.hidden) return;
  const doc = state.doc;
  const stamp = doc?.items?.find(
    (entry): entry is SvgStampItem => entry.type === 'stamp' && entry.id === activeReviewStampId
  );
  if (!stamp) {
    closeReviewPopover();
    return;
  }
  if (document.activeElement && reviewPopover.contains(document.activeElement)) {
    const node = stamp.review
      ? doc?.nodes.find((n) => n.id === stamp.review!.targetNodeId)
      : undefined;
    positionReviewPopover(stamp, node);
    return;
  }
  renderReviewPopoverContent(stamp, false);
}

export function renderReviewQueue() {
  if (!reviewQueueBtn || !reviewQueuePanel) return;
  const doc = state.doc;
  const pending: Array<{ stamp: SvgStampItem; review: SvgStampReview; node: SvgArtboardNode }> = [];
  if (doc?.items?.length) {
    for (const item of doc.items) {
      if (item.type !== 'stamp' || !item.review) continue;
      if (item.review.status === 'approved') continue;
      const node = doc.nodes.find((n) => n.id === item.review!.targetNodeId);
      if (!node) continue;
      pending.push({ stamp: item, review: item.review, node });
    }
  }
  if (pending.length === 0) {
    reviewQueueBtn.hidden = true;
    setReviewQueueOpen(false);
    return;
  }
  const openCount = pending.filter((p) => p.review.status === 'open').length;
  const revisedCount = pending.filter((p) => p.review.status === 'revised').length;
  reviewQueueBtn.hidden = false;
  reviewQueueBtn.dataset.hasRevised = String(revisedCount > 0);
  reviewQueueBtn.textContent =
    revisedCount > 0 && openCount > 0
      ? `待修 ${openCount} · 待复审 ${revisedCount}`
      : revisedCount > 0
        ? `待复审 ${revisedCount}`
        : `待修 ${openCount}`;

  reviewQueuePanel.replaceChildren();
  const header = document.createElement('div');
  header.className = 'review-queue-head';
  const title = document.createElement('span');
  title.textContent = `评审清单（${pending.length}）`;
  header.append(title);
  if (openCount > 0) {
    const copyAllBtn = document.createElement('button');
    copyAllBtn.type = 'button';
    copyAllBtn.className = 'pill-btn primary compact';
    const labelSpan = document.createElement('span');
    labelSpan.textContent = `复制全部待修 (${openCount})`;
    copyAllBtn.append(labelSpan);
    copyAllBtn.addEventListener('click', async () => {
      const openEntries = pending
        .filter((p) => p.review.status === 'open')
        .map((p) => ({
          ...p,
          annotations: collectNearbyReviewAnnotations(doc!, p.node),
        }));
      const text = buildBatchReviewPrompt({
        canvasId: doc!.id,
        canvasTitle: doc!.title,
        projectKey: projectKey || undefined,
        entries: openEntries,
      });
      if (await copyText(text)) flashButtonCopied(copyAllBtn, '已复制');
    });
    header.append(copyAllBtn);
  }
  reviewQueuePanel.append(header);

  const list = document.createElement('div');
  list.className = 'review-queue-list';
  for (const { stamp, review, node } of pending) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'review-queue-item';
    const dot = document.createElement('span');
    dot.className = 'review-dot';
    dot.dataset.status = review.status;
    const textWrap = document.createElement('div');
    textWrap.className = 'review-queue-text';
    const nameEl = document.createElement('strong');
    nameEl.textContent = `${node.title} · ${review.status === 'revised' ? '待复审' : `R${review.round}`}`;
    const subEl = document.createElement('span');
    subEl.textContent =
      review.status === 'revised'
        ? review.resolutionSummary || 'AI 已修改，点击复核'
        : review.comment || review.tags?.join(' / ') || stamp.label;
    textWrap.append(nameEl, subEl);
    row.append(dot, textWrap);
    row.addEventListener('click', () => {
      setReviewQueueOpen(false);
      setSingleSelection(stamp.id);
      focusNodeAt(node);
      syncSelectionDom();
      openReviewPopover(stamp.id, review.status === 'open');
    });
    list.append(row);
  }
  reviewQueuePanel.append(list);
}

/** Shortcut helper: drop a review stamp onto an artboard's top-right corner and open the popover. */
export async function quickStampArtboard(nodeId: string, stampId = 'revise') {
  await ensureCanvas();
  if (!state.doc) return;
  const node = state.doc.nodes.find((n) => n.id === nodeId);
  if (!node) return;
  const existing = state.doc.items?.find(
    (entry): entry is SvgStampItem =>
      entry.type === 'stamp' &&
      entry.review?.targetNodeId === node.id &&
      entry.review.status !== 'approved'
  );
  if (existing) {
    setSingleSelection(existing.id);
    syncSelectionDom();
    openReviewPopover(existing.id, existing.review?.status === 'open');
    return;
  }
  const preset = STAMP_PRESETS.find((s) => s.id === stampId) || STAMP_PRESETS[1];
  const wx = node.x + Math.max(24, node.width - preset.w * 0.65);
  const wy = node.y + Math.min(44, node.height * 0.2);
  pushUndoSnapshot();
  const items = ensureItems();
  const created: SvgStampItem = {
    id: makeItemId('stamp'),
    type: 'stamp',
    x: Math.round(wx - preset.w / 2),
    y: Math.round(wy - preset.h / 2),
    width: preset.w,
    height: preset.h,
    stampId: preset.id,
    label: preset.label,
    color: preset.color,
    rotation: -4,
    review: createBoundReviewForStamp(state.doc, preset.id, wx, wy),
  };
  items.push(created);
  setSingleSelection(created.id);
  renderAll();
  syncSelectionDom();
  queueSave();
  if (created.review?.status === 'open') {
    openReviewPopover(created.id, true);
  }
}

export function toggleReviewQueue() {
  setReviewQueueOpen(!reviewQueueOpen);
}
