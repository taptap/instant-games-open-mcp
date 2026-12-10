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
  activeAnimations,
  camera,
  ensureItems,
  makeItemId,
  projectKey,
  qaStates,
  setSingleSelection,
  STAMP_PRESETS,
  state,
  timelinePlayers,
} from './editorState.js';
import { canvas, reviewPopover, reviewQueueBtn, reviewQueuePanel, world } from './editorDom.js';
import { ensureCanvas, markLayoutEdited, queueSave } from './canvasPersistence.js';
import { getVisualZIndex, pushUndoSnapshot } from './canvasSelection.js';
import { focusNodeAt, originX, originY } from './camera.js';
import { flashButtonCopied, showToast } from './api.js';
import {
  buildBatchReviewPrompt,
  buildLiveKnobsCommitPrompt,
  buildReviewPrompt,
  buildStagePinPrompt,
  originalPreviewId,
  reviewBranchTitle,
  type LiveKnobsCommitPromptInput,
  type StagePinPromptInput,
  type TimelinePreviewContext,
  type TimelineReviewTarget,
} from './qaPromptBuilder.js';
import { switchArtboardAnimation } from './artboardView.js';
import { getArtboardSvgRoot } from './shadowSvg.js';
import { resolveActiveAnimationTimeline } from '../tracksContract.js';
import { renderAll, syncSelectionDom } from './editorView.js';
import { toggleWorkbenchDock } from './workbenchShell.js';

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
let reviewQueueFilter: 'all' | 'open' | 'revised' = 'all';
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
  const visualOrder = doc.nodes
    .map((node) => ({ node, zIndex: getVisualZIndex(doc, node.id) }))
    .sort((a, b) => b.zIndex - a.zIndex);
  for (const { node } of visualOrder) {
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

type LayerHit = { id: string; label?: string; chain?: string[] };

function layerHitFromElement(
  svg: SVGSVGElement,
  element: Element,
  nodeId: string
): LayerHit | undefined {
  const chain: string[] = [];
  let label: string | undefined;
  for (let cur: Element | null = element; cur && cur !== svg; cur = cur.parentElement) {
    const id = originalPreviewId(cur, nodeId);
    if (!id) continue;
    if (chain.length === 0) label = cur.getAttribute('data-label') || undefined;
    chain.unshift(id);
  }
  const id = chain.at(-1);
  return id ? { id, label, chain } : undefined;
}

const NON_RENDERING_SVG = 'defs, clipPath, mask, marker, pattern, symbol, [data-qa-overlay]';

function inScreenBounds(el: Element, x: number, y: number): boolean {
  const rect = el.getBoundingClientRect();
  return (
    rect.width > 0 &&
    rect.height > 0 &&
    x >= rect.left &&
    x <= rect.right &&
    y >= rect.top &&
    y <= rect.bottom
  );
}

function inspectPaint(el: Element, svg: SVGSVGElement) {
  const style = getComputedStyle(el);
  let visible = style.visibility === 'visible';
  let clipped = false;
  for (let cur: Element | null = el; cur; cur = cur.parentElement) {
    const css = cur === el ? style : getComputedStyle(cur);
    visible &&= css.display !== 'none' && Number(css.opacity) !== 0;
    clipped ||= css.clipPath !== 'none' || css.maskImage !== 'none';
    if (cur === svg) break;
  }
  return { style, visible, clipped };
}

function hitByGeometry(svg: SVGSVGElement, x: number, y: number): Element | undefined {
  const point = new DOMPoint(x, y);
  const candidates = svg.querySelectorAll<SVGGeometryElement>(
    'path, rect, circle, ellipse, line, polyline, polygon, text, use, image'
  );
  for (let i = candidates.length - 1; i >= 0; i -= 1) {
    const element = candidates[i];
    if (element.closest(NON_RENDERING_SVG) || !element.getClientRects().length) continue;
    const { style, visible, clipped } = inspectPaint(element, svg);
    if (!visible) continue;
    if (typeof element.isPointInFill !== 'function') {
      // Text and use bounds can cover empty space or clipped paint. Only native hit testing can resolve them.
      if (inScreenBounds(element, x, y)) return undefined;
      continue;
    }
    const matrix = element.getScreenCTM();
    if (!matrix) continue;
    const local = point.matrixTransform(matrix.inverse());
    if (!Number.isFinite(local.x) || !Number.isFinite(local.y)) continue;
    if (
      (style.fill !== 'none' && Number(style.fillOpacity) !== 0 && element.isPointInFill(local)) ||
      (style.stroke !== 'none' &&
        Number(style.strokeOpacity) !== 0 &&
        element.isPointInStroke(local))
    ) {
      return clipped ? undefined : element;
    }
  }
  return undefined;
}

function hitLiveSvgLayer(
  svg: SVGSVGElement,
  nodeId: string,
  x: number,
  y: number
): LayerHit | undefined {
  const shadow = svg.getRootNode() as ShadowRoot;
  const host = shadow.host as HTMLElement | undefined;
  if (!host) return undefined;
  const previous = host.style.getPropertyValue('pointer-events');
  const priority = host.style.getPropertyPriority('pointer-events');
  host.style.setProperty('pointer-events', 'visiblePainted', 'important');
  try {
    if (typeof shadow.elementsFromPoint === 'function') {
      for (const el of shadow.elementsFromPoint(x, y)) {
        if (el === svg || !svg.contains(el) || el.closest(NON_RENDERING_SVG)) continue;
        if (!inspectPaint(el, svg).visible) continue;
        const textOrUse = el.closest('text, use');
        if (textOrUse && !inScreenBounds(textOrUse, x, y)) continue;
        // The native painted hit already accounts for transforms, clip paths and reused symbols.
        return layerHitFromElement(svg, el, nodeId);
      }
      return undefined;
    }
    const hit = hitByGeometry(svg, x, y);
    return hit && layerHitFromElement(svg, hit, nodeId);
  } finally {
    if (previous) host.style.setProperty('pointer-events', previous, priority);
    else host.style.removeProperty('pointer-events');
  }
}

export function snapshotControlValues(
  node: SvgArtboardNode,
  changedOnly = false
): Record<string, unknown> {
  const values = qaStates.get(node.id)?.values;
  return Object.fromEntries(
    (node.spec?.controls ?? []).flatMap((control) => {
      if (control.type === 'action') return [];
      const value = Object.prototype.hasOwnProperty.call(values ?? {}, control.id)
        ? values?.[control.id]
        : control.defaultValue;
      return changedOnly && value === control.defaultValue ? [] : [[control.id, value]];
    })
  );
}

interface ReviewEvidence {
  hitLayerChain?: string[];
  preview?: TimelinePreviewContext;
  controlValues: Record<string, unknown>;
}

const pendingReviewEvidence = new WeakMap<SvgStampReview, ReviewEvidence>();
const reviewEvidence = new Map<string, ReviewEvidence>();
let evidenceCanvasId: string | undefined;

function rememberReviewEvidence(stamp: SvgStampItem) {
  const canvasId = state.doc?.id;
  if (evidenceCanvasId !== canvasId) {
    reviewEvidence.clear();
    evidenceCanvasId = canvasId;
  }
  const pending = stamp.review && pendingReviewEvidence.get(stamp.review);
  if (pending) reviewEvidence.set(stamp.id, pending);
}

function readReviewEvidence(stamp: SvgStampItem, node: SvgArtboardNode): ReviewEvidence {
  rememberReviewEvidence(stamp);
  return reviewEvidence.get(stamp.id) ?? captureReviewEvidence(node);
}

function captureReviewEvidence(node: SvgArtboardNode, chain?: string[]): ReviewEvidence {
  const player = timelinePlayers.get(node.id);
  const { activeClip } = resolveActiveAnimationTimeline(node.spec, activeAnimations.get(node.id));
  return {
    hitLayerChain: chain,
    preview:
      player?.available || activeClip
        ? {
            timeMs: player?.displayTime,
            segmentId: player?.segment?.id ?? activeClip?.id,
            segmentLabel: player?.segment?.label ?? activeClip?.label,
            speed: player?.speed ?? qaStates.get(node.id)?.playbackSpeed,
            basePreviewMode: player?.basePreviewMode ?? qaStates.get(node.id)?.basePreviewMode,
          }
        : undefined,
    controlValues: snapshotControlValues(node, true),
  };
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
      item.type === 'video' ||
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
  const rx = target.width > 0 ? (wx - target.x) / target.width : 0.5;
  const ry = target.height > 0 ? (wy - target.y) / target.height : 0.5;
  const svg = getArtboardSvgRoot(world, target.id);
  const frame = world.querySelector(
    `.artboard[data-node-id="${CSS.escape(target.id)}"] .artboard-frame`
  );
  const rect = frame?.getBoundingClientRect();
  const inside =
    wx >= target.x &&
    wx <= target.x + target.width &&
    wy >= target.y &&
    wy <= target.y + target.height;
  const liveHit =
    svg && rect && inside
      ? hitLiveSvgLayer(svg, target.id, rect.left + rect.width * rx, rect.top + rect.height * ry)
      : undefined;
  const status: SvgReviewStatus = stampId === 'approve' ? 'approved' : 'open';
  const review: SvgStampReview = {
    targetNodeId: target.id,
    status,
    mode: 'in-place',
    round: 1,
    relPoint: [clamp01(rx), clamp01(ry)],
    ...(liveHit
      ? { hitLayerId: liveHit.id, ...(liveHit.label ? { hitLayerLabel: liveHit.label } : {}) }
      : {}),
    updatedAt: new Date().toISOString(),
  };
  pendingReviewEvidence.set(review, captureReviewEvidence(target, liveHit?.chain));
  return review;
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
    try {
      return document.execCommand('copy');
    } finally {
      area.remove();
    }
  } catch {
    return false;
  }
}

async function copyFeedbackPrompt(build: () => string, success: string) {
  let prompt: string;
  try {
    prompt = build();
  } catch (error) {
    showToast(error instanceof Error ? error.message : '无法生成参数指令', 'error');
    return;
  }
  if (await copyText(prompt)) showToast(success);
  else showToast('复制失败，请检查浏览器剪贴板权限', 'error');
}

if (typeof window !== 'undefined')
  window.addEventListener('maker-stage-pin-feedback', (event) => {
    const detail = (event as CustomEvent<StagePinPromptInput>).detail;
    if (!detail?.stageId || (detail.canvasId && detail.canvasId !== state.doc?.id)) return;
    void copyFeedbackPrompt(
      () =>
        buildStagePinPrompt({
          ...detail,
          projectKey: projectKey || undefined,
          canvasTitle: state.doc?.title,
          canvasId: detail.canvasId ?? state.doc?.id,
        }),
      '已复制定位改图指令，可直接发给 AI'
    );
  });

if (typeof window !== 'undefined')
  window.addEventListener('maker-stage-knobs-commit', (event) => {
    const detail = (event as CustomEvent<LiveKnobsCommitPromptInput>).detail;
    if (
      !detail?.stageId ||
      (detail.canvasId && detail.canvasId !== state.doc?.id) ||
      (!detail.params && !detail.controls)
    )
      return;
    void copyFeedbackPrompt(
      () =>
        buildLiveKnobsCommitPrompt({
          ...detail,
          projectKey: projectKey || undefined,
          canvasTitle: state.doc?.title,
          canvasId: detail.canvasId ?? state.doc?.id,
        }),
      '已复制当前参数快照，发给 AI 即可固化'
    );
  });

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
  rememberReviewEvidence(stamp);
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
  modeRow.className = 'review-mode-switch';
  modeRow.setAttribute('role', 'radiogroup');
  modeRow.setAttribute('aria-label', '返修方式');
  const modes: Array<[SvgReviewMode, string]> = [
    ['in-place', '原地微创（默认）'],
    ['branch', '新开对照分支'],
  ];
  for (const [m, label] of modes) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'anim-ghost-btn';
    btn.setAttribute('role', 'radio');
    const checked = (review.mode ?? 'in-place') === m;
    btn.setAttribute('aria-checked', String(checked));
    btn.setAttribute('aria-pressed', String(checked));
    if (m === 'branch') btn.title = reviewBranchTitle(node.title, review.round);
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
    const prompt = buildReviewPrompt({
      canvasId: liveDoc.id,
      canvasTitle: liveDoc.title,
      canvasRevision: liveDoc.revision,
      projectKey: projectKey || undefined,
      node: liveNode,
      stamp: liveStamp,
      review: liveReview,
      annotations: collectNearbyReviewAnnotations(liveDoc, liveNode),
      ...readReviewEvidence(liveStamp, liveNode),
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
      rememberReviewEvidence(item);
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
  const labelText =
    revisedCount > 0 && openCount > 0
      ? `待办 ${openCount} · 复审 ${revisedCount}`
      : revisedCount > 0
        ? `待复审 ${revisedCount}`
        : `待办 ${openCount}`;
  reviewQueueBtn.innerHTML = `<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="2.5" width="10" height="11" rx="1.8"/><path d="M5.5 6.2h5M5.5 9.2h3.5"/></svg><span>${labelText}</span>`;

  if (reviewQueueFilter === 'open' && openCount === 0) reviewQueueFilter = 'all';
  if (reviewQueueFilter === 'revised' && revisedCount === 0) reviewQueueFilter = 'all';

  reviewQueuePanel.replaceChildren();
  const header = document.createElement('div');
  header.className = 'review-queue-head';
  const title = document.createElement('span');
  title.textContent = `画布任务清单 (${pending.length})`;
  header.append(title);
  if (openCount > 0) {
    const copyAllBtn = document.createElement('button');
    copyAllBtn.type = 'button';
    copyAllBtn.className = 'review-queue-copy-btn';
    copyAllBtn.textContent = `复制全部 (${openCount})`;
    copyAllBtn.title = '一键复制全部待办指令给 AI（兜底路径）';
    copyAllBtn.addEventListener('click', async () => {
      const openEntries = pending
        .filter((p) => p.review.status === 'open')
        .map((p) => ({
          ...p,
          annotations: collectNearbyReviewAnnotations(doc!, p.node),
          ...readReviewEvidence(p.stamp, p.node),
        }));
      const text = buildBatchReviewPrompt({
        canvasId: doc!.id,
        canvasTitle: doc!.title,
        canvasRevision: doc!.revision,
        projectKey: projectKey || undefined,
        entries: openEntries,
      });
      if (await copyText(text)) flashButtonCopied(copyAllBtn, '已复制');
    });
    header.append(copyAllBtn);
  }
  reviewQueuePanel.append(header);

  const filterBar = document.createElement('div');
  filterBar.className = 'review-queue-tabs';
  const filters: Array<{ id: 'all' | 'open' | 'revised'; label: string }> = [
    { id: 'all', label: `全部 ${pending.length}` },
    ...(openCount > 0 ? [{ id: 'open' as const, label: `待处理 ${openCount}` }] : []),
    ...(revisedCount > 0 ? [{ id: 'revised' as const, label: `待复审 ${revisedCount}` }] : []),
  ];
  for (const f of filters) {
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.className = 'review-queue-tab';
    tab.textContent = f.label;
    tab.setAttribute('aria-pressed', String(reviewQueueFilter === f.id));
    tab.addEventListener('click', () => {
      reviewQueueFilter = f.id;
      renderReviewQueue();
    });
    filterBar.append(tab);
  }
  reviewQueuePanel.append(filterBar);

  const visibleItems = pending.filter((p) =>
    reviewQueueFilter === 'all' ? true : p.review.status === reviewQueueFilter
  );

  const list = document.createElement('div');
  list.className = 'review-queue-list';
  for (const { stamp, review, node } of visibleItems) {
    const row = document.createElement('div');
    row.className = 'review-queue-row';

    const mainBtn = document.createElement('button');
    mainBtn.type = 'button';
    mainBtn.className = 'review-queue-item';
    const dot = document.createElement('span');
    dot.className = 'review-dot';
    dot.dataset.status = review.status;
    const textWrap = document.createElement('div');
    textWrap.className = 'review-queue-text';

    const topLine = document.createElement('div');
    topLine.className = 'review-queue-top';
    const nameEl = document.createElement('strong');
    nameEl.textContent = node.title;
    const kindBadge = document.createElement('span');
    kindBadge.className = 'review-queue-badge';
    if (review.timelineTarget) {
      const tt = review.timelineTarget;
      kindBadge.dataset.kind = 'timeline';
      kindBadge.textContent = tt.rangeMs
        ? `动效 ${Math.round(tt.rangeMs[0])}–${Math.round(tt.rangeMs[1])}ms`
        : typeof tt.atMs === 'number'
          ? `动效 ${Math.round(tt.atMs)}ms`
          : '动效轨道';
    } else {
      kindBadge.dataset.kind = review.status === 'revised' ? 'revised' : 'visual';
      kindBadge.textContent = review.status === 'revised' ? '待复审' : `R${review.round}`;
    }
    topLine.append(nameEl, kindBadge);

    const subEl = document.createElement('span');
    subEl.className = 'review-queue-desc';
    subEl.textContent =
      review.status === 'revised'
        ? review.resolutionSummary || 'AI 已修改，点击核对效果'
        : review.comment || review.tags?.join(' / ') || stamp.label;
    textWrap.append(topLine, subEl);
    mainBtn.append(dot, textWrap);
    mainBtn.addEventListener('click', () => {
      setReviewQueueOpen(false);
      if (review.timelineTarget) {
        setSingleSelection(node.id);
        focusNodeAt(node);
        toggleWorkbenchDock(true);
        syncSelectionDom();
        const tt: TimelineReviewTarget = review.timelineTarget;
        if (tt.animationId && activeAnimations.get(node.id) !== tt.animationId) {
          switchArtboardAnimation(node.id, tt.animationId, { autoPlay: false });
        }
        const segStart = tt.segmentId
          ? node.spec?.timeline?.segments?.find((s) => s.id === tt.segmentId)?.startMs
          : undefined;
        const seekTarget = tt.atMs ?? tt.rangeMs?.[0] ?? segStart;
        if (seekTarget !== undefined) {
          timelinePlayers.get(node.id)?.seek(seekTarget);
        }
      } else {
        setSingleSelection(stamp.id);
        focusNodeAt(node);
        syncSelectionDom();
        openReviewPopover(stamp.id, review.status === 'open');
      }
    });

    const ops = document.createElement('div');
    ops.className = 'review-queue-ops';

    const stampId = stamp.id;
    const nodeTitle = node.title;
    const doneBtn = document.createElement('button');
    doneBtn.type = 'button';
    doneBtn.className = 'review-queue-op ok';
    doneBtn.innerHTML =
      '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3.2 8.4 6.5 11.6 12.8 4.8"/></svg>';
    doneBtn.title = '标记完成（立即从待办列表隐藏）';
    doneBtn.setAttribute('aria-label', '标记完成');
    doneBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const liveStamp = state.doc?.items?.find(
        (entry): entry is SvgStampItem => entry.id === stampId && entry.type === 'stamp'
      );
      if (!liveStamp?.review) return;
      if (liveStamp.locked) {
        showToast('该待办图章已锁定，请先解锁', 'error');
        return;
      }
      const snapshot = structuredClone(liveStamp);
      pushUndoSnapshot();
      liveStamp.review.status = 'approved';
      liveStamp.review.updatedAt = new Date().toISOString();
      liveStamp.stampId = 'approve';
      liveStamp.label = '通过';
      liveStamp.color = '#4ea87a';
      markLayoutEdited();
      renderAll();
      syncSelectionDom();
      void queueSave().then((ok) => {
        if (ok) {
          showToast(`已完成「${nodeTitle}」待办并归档`);
        } else {
          const rollbackTarget = state.doc?.items?.find(
            (entry): entry is SvgStampItem => entry.id === stampId && entry.type === 'stamp'
          );
          if (rollbackTarget) Object.assign(rollbackTarget, snapshot);
          renderAll();
          syncSelectionDom();
          showToast('归档保存失败，已恢复原待办状态', 'error');
        }
      });
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'review-queue-op del';
    delBtn.innerHTML =
      '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4.2 4.2 11.8 11.8M11.8 4.2 4.2 11.8"/></svg>';
    delBtn.title = '删除此待办';
    delBtn.setAttribute('aria-label', '删除此待办');
    delBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (!state.doc?.items) return;
      const idx = state.doc.items.findIndex((entry) => entry.id === stampId);
      if (idx < 0) return;
      if (state.doc.items[idx].locked) {
        showToast('该待办图章已锁定，请先解锁', 'error');
        return;
      }
      pushUndoSnapshot();
      state.doc.items.splice(idx, 1);
      if (activeReviewStampId === stampId) closeReviewPopover();
      markLayoutEdited();
      renderAll();
      syncSelectionDom();
      void queueSave().then((ok) => {
        if (ok) showToast('已删除该画布待办');
        else showToast('删除保存失败，请刷新重试', 'error');
      });
    });

    ops.append(doneBtn, delBtn);
    row.append(mainBtn, ops);
    list.append(row);
  }
  reviewQueuePanel.append(list);

  const foot = document.createElement('div');
  foot.className = 'review-queue-foot';
  foot.textContent = '回对话说「处理画布待办」自动按条处理 · 点 ✓ 归档隐藏';
  reviewQueuePanel.append(foot);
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

export async function createTimelineReviewTodo(input: {
  nodeId: string;
  comment: string;
  timelineTarget: TimelineReviewTarget;
  tags?: string[];
}): Promise<SvgStampItem | null> {
  await ensureCanvas();
  if (!state.doc) return null;
  const node = state.doc.nodes.find((n) => n.id === input.nodeId);
  if (!node) return null;
  const preset = STAMP_PRESETS.find((s) => s.id === 'revise') || STAMP_PRESETS[1];
  const existingCount = (state.doc.items || []).filter(
    (entry) =>
      entry.type === 'stamp' &&
      entry.review?.targetNodeId === node.id &&
      entry.review.timelineTarget
  ).length;
  const wx = node.x + Math.max(24, node.width - preset.w * 0.65);
  const wy = node.y + Math.min(node.height - 24, 36 + existingCount * 28);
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
    label: '动效待修',
    color: '#8b5cf6',
    rotation: 0,
    review: {
      targetNodeId: node.id,
      status: 'open',
      mode: 'in-place',
      round: 1,
      comment: input.comment.trim() || '请按时间轴选定轨道与时间点微调动效（禁止重画底稿）',
      tags: input.tags?.length ? input.tags : ['动效节奏'],
      timelineTarget: input.timelineTarget,
      updatedAt: new Date().toISOString(),
    },
  };
  items.push(created);
  renderAll();
  syncSelectionDom();
  const saved = await queueSave();
  if (!saved) {
    if (state.doc?.items) {
      const idx = state.doc.items.findIndex((entry) => entry.id === created.id);
      if (idx >= 0) state.doc.items.splice(idx, 1);
    }
    renderAll();
    syncSelectionDom();
    return null;
  }
  return created;
}

export function toggleReviewQueue() {
  setReviewQueueOpen(!reviewQueueOpen);
}
