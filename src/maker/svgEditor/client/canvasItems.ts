import {
  apiBase,
  AUTO_DRAW_COLOR,
  ensureItems,
  makeItemId,
  selectedIds,
  setSingleSelection,
  STAMP_PRESETS,
  state,
} from './editorState.js';
import { world } from './editorDom.js';
import { getVisualZIndex, pushUndoSnapshot } from './canvasSelection.js';
import { ensureCanvas, queueSave } from './canvasPersistence.js';
import { canvasImageUrl, disposeImageCard, renderImageCard } from './imageCard.js';
import { canvasVideoUrl, disposeVideoCard, renderVideoCard } from './videoCard.js';
import { importImageFile } from './importExport.js';
import { pluginHost } from './stage.js';
import type { SvgCanvasDocument, SvgCanvasItem, SvgImageItem, SvgReviewStatus } from '../model.js';
import { setTool } from './toolbar.js';
import { renderAll, syncSelectionDom } from './editorView.js';
import { attachConnectionPorts } from './wires.js';
import { createBoundReviewForStamp, openReviewPopover } from './reviewWorkflow.js';
import { createCardTypeBadge } from './cardRegistry.js';
import { createCardFeedback, type CardFeedback } from './cardFeedback.js';
import { getCanvasPreference } from './canvasSettings.js';
import { applyImageVisualAdjustments } from './imageProcessEngine.js';
import {
  getCachedJobForItem,
  refreshCanvasAndJobs,
  stopCanvasImageJobWait,
  triggerRecoverJobToast,
  watchCanvasImageJobs,
} from './imageJobsClient.js';
import { openImageGenModal } from './imageGenModal.js';
import {
  buildExternalVideoAgentPrompt,
  openVideoGenModal,
  watchCanvasVideoJobs,
} from './videoGenModal.js';
import { extractCurrentFrameToImageCard } from './videoInspector.js';
import { mergeServerCanvasResponse } from './canvasPersistence.js';
import { apiJson, showToast } from './api.js';

const itemGeneratingFeedback = new WeakMap<HTMLElement, CardFeedback>();

function syncMediaItemHeader(
  el: HTMLElement,
  item: Extract<SvgCanvasItem, { type: 'image' | 'video' | 'sandbox' }>
) {
  let head = el.querySelector<HTMLElement>(':scope > .item-card-head');
  if (!head) {
    head = document.createElement('div');
    head.className = 'item-card-head';
    const left = document.createElement('div');
    left.className = 'item-card-head-left';
    const badge = createCardTypeBadge(
      item.type === 'image' ? 'image' : item.type === 'video' ? 'video' : 'sandbox',
      { size: 11 }
    );
    const title = document.createElement('span');
    title.className = 'item-card-title';
    const meta = document.createElement('span');
    meta.className = 'item-card-meta';
    left.append(badge, title, meta);

    const status = document.createElement('span');
    status.className = 'item-card-status';
    status.hidden = true;
    head.append(left, status);
    el.prepend(head);

    if (item.type === 'image' || item.type === 'video') {
      title.addEventListener('pointerdown', (ev) => {
        if (ev.detail >= 2) ev.stopPropagation();
      });
      title.addEventListener('dblclick', (ev) => {
        ev.stopPropagation();
        const live = state.doc?.items?.find((i) => i.id === item.id);
        if (!live || (live.type !== 'image' && live.type !== 'video') || live.locked) return;
        const inp = document.createElement('input');
        inp.type = 'text';
        inp.className = 'artboard-title-input';
        inp.value = live.name || (live.type === 'video' ? '视频素材' : '图片素材');
        inp.maxLength = 60;
        title.replaceWith(inp);
        inp.focus();
        inp.select();
        let done = false;
        const commit = (save: boolean) => {
          if (done) return;
          done = true;
          const next = inp.value.trim();
          if (save && next && next !== live.name) {
            pushUndoSnapshot();
            live.name = next;
            void queueSave();
          }
          inp.replaceWith(title);
          renderCanvasItems();
        };
        inp.addEventListener('pointerdown', (e) => e.stopPropagation());
        inp.addEventListener('keydown', (e) => {
          e.stopPropagation();
          if (e.key === 'Enter') commit(true);
          else if (e.key === 'Escape') commit(false);
        });
        inp.addEventListener('blur', () => commit(true));
      });
    }
  }

  const titleEl = head.querySelector<HTMLElement>('.item-card-title');
  const metaEl = head.querySelector<HTMLElement>('.item-card-meta');
  const statusEl = head.querySelector<HTMLElement>('.item-card-status');
  if (item.type === 'image') {
    const ext = item as SvgCanvasItem & {
      status?: 'ready' | 'generating' | 'failed';
      generation?: { agentId?: string; aspectRatio?: string; provider?: string; error?: string };
    };
    if (titleEl) titleEl.textContent = item.name || '图片素材';
    if (metaEl) {
      metaEl.textContent =
        item.naturalWidth > 0 && item.naturalHeight > 0
          ? `${Math.round(item.naturalWidth)}×${Math.round(item.naturalHeight)}`
          : ext.generation?.aspectRatio || `${Math.round(item.width)}×${Math.round(item.height)}`;
    }
    if (statusEl) {
      if (ext.status === 'generating') {
        statusEl.hidden = false;
        statusEl.dataset.tone = 'brand';
        statusEl.textContent = '生成中';
      } else if (ext.status === 'failed') {
        statusEl.hidden = false;
        statusEl.dataset.tone = 'crimson';
        statusEl.textContent = '失败';
      } else {
        statusEl.hidden = true;
      }
    }
  } else if (item.type === 'video') {
    if (titleEl) titleEl.textContent = item.name || '视频素材';
    if (metaEl) {
      const dim =
        item.naturalWidth > 0 && item.naturalHeight > 0
          ? `${Math.round(item.naturalWidth)}×${Math.round(item.naturalHeight)}`
          : item.generation?.ratio || `${Math.round(item.width)}×${Math.round(item.height)}`;
      const dur =
        item.durationSec && item.durationSec > 0
          ? ` · ${item.durationSec.toFixed(1)}s`
          : item.generation?.durationSec
            ? ` · ${item.generation.durationSec}s`
            : '';
      metaEl.textContent = `${dim}${dur}`;
    }
    if (statusEl) {
      const isMcpTodo =
        item.status === 'generating' &&
        item.generation?.provider === 'mcp' &&
        !item.generation?.taskId;
      if (isMcpTodo) {
        statusEl.hidden = false;
        statusEl.dataset.tone = 'amber';
        statusEl.textContent = '待回填';
      } else if (item.status === 'generating') {
        statusEl.hidden = false;
        statusEl.dataset.tone = 'brand';
        statusEl.textContent = '生成中';
      } else if (item.status === 'stopped') {
        statusEl.hidden = false;
        statusEl.dataset.tone = 'amber';
        statusEl.textContent = '已停止';
      } else if (item.status === 'failed') {
        statusEl.hidden = false;
        statusEl.dataset.tone = 'crimson';
        statusEl.textContent = '失败';
      } else {
        statusEl.hidden = true;
      }
    }
  } else {
    if (titleEl) titleEl.textContent = item.spec.title || '项目验收台';
    if (metaEl) metaEl.textContent = `${Math.round(item.width)}×${Math.round(item.height)}`;
    if (statusEl) statusEl.hidden = true;
  }
}

export function buildStampSvg(
  stampId: string,
  customColor?: string,
  reviewStatus?: SvgReviewStatus
): SVGSVGElement {
  const preset = STAMP_PRESETS.find((s) => s.id === stampId) || STAMP_PRESETS[0];
  const color = reviewStatus === 'revised' ? '#00d9c5' : customColor || preset.color;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('aria-hidden', 'true');

  const uiFont = '"PingFang SC","Noto Sans SC",ui-sans-serif,system-ui,sans-serif';
  const monoFont = '"JetBrains Mono",ui-monospace,Menlo,monospace';

  if (reviewStatus === 'revised') {
    svg.setAttribute('viewBox', '0 0 140 70');
    svg.innerHTML = [
      `<rect x="3" y="3" width="134" height="64" rx="12" fill="rgba(12,24,26,0.88)" stroke="${color}" stroke-width="2.6"/>`,
      `<rect x="8.5" y="8.5" width="123" height="53" rx="7.5" fill="none" stroke="${color}" stroke-width="1.1" stroke-dasharray="4 3" opacity="0.65"/>`,
      `<path d="M22 36 A9 9 0 1 1 31 44 M22 29 V36 H29" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`,
      `<text x="86" y="36" text-anchor="middle" fill="${color}" font-size="16.5" font-weight="800" letter-spacing="1.6" font-family='${uiFont}'>待复审</text>`,
      `<text x="86" y="52" text-anchor="middle" fill="${color}" font-size="8.2" font-weight="700" letter-spacing="1.8" opacity="0.82" font-family='${monoFont}'>REVISED</text>`,
    ].join('');
    return svg;
  }

  if (stampId === 'approve') {
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.innerHTML = [
      `<circle cx="50" cy="50" r="46" fill="rgba(16,22,20,0.82)" stroke="${color}" stroke-width="3.2"/>`,
      `<circle cx="50" cy="50" r="39" fill="none" stroke="${color}" stroke-width="1.3" stroke-dasharray="3.5 3"/>`,
      `<path d="M34 45 L45 56 L67 34" fill="none" stroke="${color}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`,
      `<text x="50" y="75" text-anchor="middle" fill="${color}" font-size="11.5" font-weight="800" letter-spacing="1.6" font-family='${uiFont}'>通过</text>`,
    ].join('');
  } else if (stampId === 'pick') {
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.innerHTML = [
      `<polygon points="50,4 61,15 76,12 81,27 95,35 90,50 95,65 81,73 76,88 61,85 50,96 39,85 24,88 19,73 5,65 10,50 5,35 19,27 24,12 39,15" fill="rgba(28,22,10,0.86)" stroke="${color}" stroke-width="2.6" stroke-linejoin="round"/>`,
      `<circle cx="50" cy="50" r="34" fill="none" stroke="${color}" stroke-width="1.2" opacity="0.65"/>`,
      `<polygon points="50,24 55,36 68,37 58,45 61,58 50,51 39,58 42,45 32,37 45,36" fill="${color}"/>`,
      `<text x="50" y="75" text-anchor="middle" fill="${color}" font-size="12" font-weight="800" letter-spacing="1.8" font-family='${uiFont}'>优选</text>`,
    ].join('');
  } else {
    svg.setAttribute('viewBox', '0 0 140 70');
    const iconPath =
      stampId === 'revise'
        ? `<path d="M22 25 L36 39 M36 25 L22 39" stroke="${color}" stroke-width="4" stroke-linecap="round"/>`
        : stampId === 'todo'
          ? `<path d="M31 19 L21 35 H29 L27 49 L39 32 H31 Z" fill="${color}"/>`
          : stampId === 'hot'
            ? `<path d="M30 19 C35 26 39 30 39 37 A9 9 0 0 1 21 37 C21 32 24 29 26 26 C26 29 28 31 30 30 C30 26 29 22 30 19 Z" fill="${color}"/>`
            : `<path d="M20 24 a10 8 0 1 1 6 14 l-6 3 2-5 a8 8 0 0 1 -2-12 Z" fill="none" stroke="${color}" stroke-width="2.8" stroke-linejoin="round"/>`;
    svg.innerHTML = [
      `<rect x="3" y="3" width="134" height="64" rx="12" fill="rgba(18,18,22,0.86)" stroke="${color}" stroke-width="3"/>`,
      `<rect x="8.5" y="8.5" width="123" height="53" rx="7.5" fill="none" stroke="${color}" stroke-width="1.2" stroke-dasharray="4 3" opacity="0.72"/>`,
      iconPath,
      `<text x="84" y="36" text-anchor="middle" fill="${color}" font-size="18" font-weight="800" letter-spacing="2.2" font-family='${uiFont}'>${preset.label}</text>`,
      `<text x="84" y="52" text-anchor="middle" fill="${color}" font-size="8.5" font-weight="700" letter-spacing="2" opacity="0.82" font-family='${monoFont}'>${preset.sub}</text>`,
    ].join('');
  }
  return svg;
}

function smoothStrokePath(points: Array<[number, number]>): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0][0]} ${points[0][1]}`;
  let d = `M ${points[0][0].toFixed(1)} ${points[0][1].toFixed(1)}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const mx = ((points[i][0] + points[i + 1][0]) / 2).toFixed(1);
    const my = ((points[i][1] + points[i + 1][1]) / 2).toFixed(1);
    d += ` Q ${points[i][0].toFixed(1)} ${points[i][1].toFixed(1)} ${mx} ${my}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last[0].toFixed(1)} ${last[1].toFixed(1)}`;
  return d;
}

export function renderCanvasItems() {
  const canvasId = state.doc?.id;
  const items = state.doc?.items ?? [];
  const validIds = new Set(items.map((item) => item.id));
  for (const existing of Array.from(world.querySelectorAll<HTMLElement>('.canvas-item'))) {
    if (validIds.has(existing.dataset.itemId || '')) continue;
    const box = existing.querySelector<HTMLElement>('.item-box');
    if (box?.classList.contains('item-image-box')) {
      const fb = itemGeneratingFeedback.get(box);
      if (fb) {
        fb.dispose();
        itemGeneratingFeedback.delete(box);
      }
      disposeImageCard(box);
    }
    if (box?.classList.contains('item-video-box')) {
      const fb = itemGeneratingFeedback.get(box);
      if (fb) {
        fb.dispose();
        itemGeneratingFeedback.delete(box);
      }
      disposeVideoCard(box);
    }
    if (box?.classList.contains('item-iframe-stage')) pluginHost.disposeCover(box);
    existing.remove();
  }
  const ns = 'http://www.w3.org/2000/svg';

  for (const item of items) {
    let el = world.querySelector<HTMLElement>(`.canvas-item[data-item-id="${item.id}"]`);
    const isEditing =
      el &&
      (document.activeElement === el.querySelector('.item-note-editor') ||
        document.activeElement === el.querySelector('.item-text-editor') ||
        document.activeElement === el.querySelector('.item-frame-input'));
    if (!el) {
      el = document.createElement('div');
      el.className = 'canvas-item';
      el.dataset.itemId = item.id;
      el.dataset.itemType = item.type;

      const box = document.createElement('div');
      box.className = 'item-box';
      el.append(box);
      for (const corner of ['nw', 'ne', 'sw', 'se']) {
        const handle = document.createElement('div');
        handle.className = 'resize-handle';
        handle.dataset.corner = corner;
        el.append(handle);
      }
      if (
        item.type === 'image' ||
        item.type === 'video' ||
        item.type === 'sandbox' ||
        item.type === 'note' ||
        item.type === 'frame'
      ) {
        attachConnectionPorts(el, item.id);
      }
      world.append(el);
    }

    el.dataset.selected = String(selectedIds.has(item.id));
    el.dataset.locked = String(Boolean(item.locked));
    el.dataset.connectable = String(
      item.type === 'image' ||
        item.type === 'video' ||
        item.type === 'sandbox' ||
        item.type === 'note' ||
        item.type === 'frame'
    );
    el.style.zIndex = String(state.doc ? getVisualZIndex(state.doc, item.id, item.type) : 1000);
    el.style.left = item.x + 'px';
    el.style.top = item.y + 'px';
    el.style.width = item.width + 'px';
    el.style.height = item.height + 'px';

    if (isEditing) continue;

    const box = el.querySelector<HTMLElement>('.item-box')!;
    if (item.type === 'frame') {
      box.className = 'item-box item-frame-box';
      const accent = item.color || '#4c8df6';
      box.style.setProperty('--item-accent', accent);
      box.style.setProperty('--item-bg', accent + '14');
      box.replaceChildren();
      const head = document.createElement('div');
      head.className = 'item-frame-head';
      head.title = item.locked ? `${item.title} · 已锁定` : `${item.title} · 双击重命名分区`;
      const titleSpan = document.createElement('span');
      titleSpan.textContent = item.title;
      head.append(titleSpan);
      head.addEventListener('dblclick', (ev) => {
        ev.stopPropagation();
        if (item.locked) return;
        const input = document.createElement('input');
        input.className = 'item-frame-input';
        input.value = item.title;
        head.replaceChildren(input);
        input.focus();
        input.select();
        const commit = () => {
          const next = input.value.trim() || '分区';
          if (next !== item.title) {
            pushUndoSnapshot();
            item.title = next;
            queueSave();
          }
          renderCanvasItems();
        };
        input.addEventListener('blur', commit);
        input.addEventListener('keydown', (ke) => {
          if (ke.key === 'Enter') input.blur();
        });
      });
      box.append(head);
    } else if (item.type === 'text') {
      box.className = 'item-box item-text-box';
      box.style.setProperty('--item-color', item.color ?? AUTO_DRAW_COLOR);
      box.style.fontSize = (item.fontSize || 18) + 'px';
      box.replaceChildren();
      const display = document.createElement('div');
      display.className = 'item-text-display';
      display.dataset.empty = String(!item.text);
      display.textContent = item.text || '双击输入文本';
      box.append(display);

      const currentTextItem = () => {
        const doc = state.doc;
        if (!doc || doc.id !== canvasId) return;
        const current = doc.items?.find((candidate) => candidate.id === item.id);
        if (current?.type === 'text' && !current.locked) return current;
      };
      const openTextEditor = () => {
        const current = currentTextItem();
        if (!current || box.querySelector('.item-text-editor')) return;
        const initialText = current.text;
        const ta = document.createElement('textarea');
        ta.className = 'item-text-editor';
        ta.value = initialText;
        ta.placeholder = '输入文本…';
        ta.addEventListener('pointerdown', (ev) => ev.stopPropagation());
        ta.addEventListener('click', (ev) => ev.stopPropagation());
        let committed = false;
        const commit = () => {
          if (committed) return;
          committed = true;
          // Saving or refreshing the canvas may replace item objects while the editor has focus.
          const current = currentTextItem();
          const next = ta.value;
          if (current && next !== initialText && next !== current.text) {
            pushUndoSnapshot();
            current.text = next;
            const lines = Math.max(1, next.split('\n').length);
            const lineH = Math.round((current.fontSize || 18) * 1.45);
            current.height = Math.max(current.height, lines * lineH + 12);
            queueSave();
          }
          renderCanvasItems();
        };
        ta.addEventListener('blur', commit);
        ta.addEventListener('keydown', (ke) => {
          ke.stopPropagation();
          if (ke.key === 'Escape' || ((ke.metaKey || ke.ctrlKey) && ke.key === 'Enter')) {
            ta.blur();
          }
        });
        box.append(ta);
        display.style.visibility = 'hidden';
        ta.focus();
        ta.setSelectionRange(ta.value.length, ta.value.length);
      };
      box.onpointerdown = (ev) => {
        if (ev.detail >= 2) {
          ev.stopPropagation();
          ev.preventDefault();
          openTextEditor();
        }
      };
      box.ondblclick = (ev) => {
        ev.stopPropagation();
        openTextEditor();
      };
      (box as unknown as { __openEditor?: () => void }).__openEditor = openTextEditor;
    } else if (item.type === 'note') {
      box.className = 'item-box item-note-box';
      box.style.setProperty('--item-color', item.color || '#fef3c7');
      let editor = box.querySelector<HTMLTextAreaElement>('.item-note-editor');
      if (!editor) {
        box.replaceChildren();
        const bar = document.createElement('div');
        bar.className = 'item-note-bar';
        bar.textContent = '评审便签';
        editor = document.createElement('textarea');
        editor.className = 'item-note-editor';
        editor.placeholder = '写下评审或 AI 返修意见…';
        editor.addEventListener('pointerdown', (ev) => ev.stopPropagation());
        editor.addEventListener('change', () => {
          if (item.locked) {
            editor!.value = item.text;
            return;
          }
          pushUndoSnapshot();
          item.text = editor!.value;
          queueSave();
        });
        box.append(bar, editor);
      }
      editor.readOnly = Boolean(item.locked);
      editor.value = item.text;
    } else if (item.type === 'pen') {
      box.className = 'item-box item-vector-box';
      box.replaceChildren();
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('viewBox', `0 0 ${Math.max(1, item.width)} ${Math.max(1, item.height)}`);
      const path = document.createElementNS(ns, 'path');
      path.setAttribute('d', smoothStrokePath(item.points));
      path.setAttribute('fill', 'none');
      path.style.stroke = item.color ?? AUTO_DRAW_COLOR;
      path.setAttribute('stroke-width', String(item.strokeWidth || 3));
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('stroke-linejoin', 'round');
      svg.append(path);
      box.append(svg);
    } else if (item.type === 'rectangle') {
      box.className = 'item-box item-rectangle-box';
      box.replaceChildren();
      box.style.setProperty('--rectangle-stroke-width', `${item.strokeWidth || 3}px`);
      box.style.setProperty('--item-color', item.color ?? AUTO_DRAW_COLOR);
    } else if (item.type === 'arrow') {
      box.className = 'item-box item-vector-box';
      box.replaceChildren();
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('viewBox', `0 0 ${Math.max(1, item.width)} ${Math.max(1, item.height)}`);
      const color = item.color ?? AUTO_DRAW_COLOR;
      const sw = item.strokeWidth || 2.5;
      const [x1, y1] = item.from;
      const [x2, y2] = item.to;
      const headLen = Math.max(10, sw * 4.2);
      const style = item.style ?? 'open';

      const line = document.createElementNS(ns, 'line');
      line.setAttribute('x1', String(x1));
      line.setAttribute('y1', String(y1));
      line.setAttribute('x2', String(x2));
      line.setAttribute('y2', String(y2));
      line.style.stroke = color;
      line.setAttribute('stroke-width', String(sw));
      line.setAttribute('stroke-linecap', 'round');
      if (style === 'dashed') line.setAttribute('stroke-dasharray', `${sw * 3} ${sw * 2}`);
      svg.append(line);

      const appendHead = (tipX: number, tipY: number, angle: number) => {
        const head = document.createElementNS(ns, style === 'filled' ? 'polygon' : 'polyline');
        const wing = (offset: number) =>
          `${(tipX - headLen * Math.cos(angle + offset)).toFixed(1)},${(tipY - headLen * Math.sin(angle + offset)).toFixed(1)}`;
        head.setAttribute('points', `${wing(-Math.PI / 6)} ${tipX},${tipY} ${wing(Math.PI / 6)}`);
        head.style.fill = style === 'filled' ? color : 'none';
        head.style.stroke = color;
        head.setAttribute('stroke-width', String(sw));
        head.setAttribute('stroke-linecap', 'round');
        head.setAttribute('stroke-linejoin', 'round');
        svg.append(head);
      };
      const angle = Math.atan2(y2 - y1, x2 - x1);
      if (style !== 'line') appendHead(x2, y2, angle);
      if (style === 'double') appendHead(x1, y1, angle + Math.PI);
      box.append(svg);
    } else if (item.type === 'stamp') {
      box.className = 'item-box item-stamp-box';
      box.style.transform = `rotate(${item.rotation ?? -5}deg)`;
      const rStatus = item.review?.status;
      if (rStatus) el.dataset.reviewStatus = rStatus;
      else delete el.dataset.reviewStatus;
      const nodes: Node[] = [buildStampSvg(item.stampId, item.color, rStatus)];
      if (item.review && rStatus !== 'approved' && (item.review.comment || rStatus === 'revised')) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'stamp-review-pill';
        chip.dataset.status = rStatus || 'open';
        chip.textContent =
          rStatus === 'revised'
            ? `已修改 · 点击复审`
            : item.review.comment
              ? item.review.comment.slice(0, 18) + (item.review.comment.length > 18 ? '…' : '')
              : `R${item.review.round}`;
        chip.addEventListener('pointerdown', (ev) => ev.stopPropagation());
        chip.addEventListener('click', (ev) => {
          ev.stopPropagation();
          setSingleSelection(item.id);
          openReviewPopover(item.id, item.review?.status === 'open');
        });
        nodes.push(chip);
      }
      box.replaceChildren(...nodes);
      box.ondblclick = (ev) => {
        ev.stopPropagation();
        setSingleSelection(item.id);
        openReviewPopover(item.id, item.review?.status !== 'revised');
      };
    } else if (item.type === 'image') {
      syncMediaItemHeader(el, item);
      box.className = 'item-box item-image-box';
      box.style.transform = '';
      box.style.opacity = String(item.opacity ?? 1);
      const ext = item as typeof item & {
        status?: 'ready' | 'generating' | 'failed' | 'stopped';
        adjustments?: {
          brightness?: number;
          contrast?: number;
          saturate?: number;
          hueRotate?: number;
          flipX?: boolean;
          flipY?: boolean;
          rotateDeg?: number;
          backdrop?: 'none' | 'checker' | 'dark' | 'light';
        };
        generation?: {
          prompt?: string;
          provider?: string;
          operation?: string;
          agentId?: string;
          error?: string;
          attemptId?: string;
          jobId?: string;
          batchIndex?: number;
          batchSize?: number;
          executionState?: string;
          deliveryState?: string;
          recoverable?: boolean;
          stopWaiting?: boolean;
        };
      };
      const adj = item.adjustments;
      const effectiveBackdrop =
        adj?.backdrop ?? getCanvasPreference('defaultImageBackdrop') ?? 'none';
      if (effectiveBackdrop && effectiveBackdrop !== 'none') {
        box.dataset.backdrop = effectiveBackdrop;
      } else {
        delete box.dataset.backdrop;
      }

      // Show batch badge in card header when part of a multi-image batch
      const cardHead = el.querySelector<HTMLElement>(':scope > .item-card-head');
      if (cardHead) {
        let batchPill = cardHead.querySelector<HTMLElement>('.item-batch-pill');
        if (ext.generation?.batchSize && ext.generation.batchSize > 1) {
          if (!batchPill) {
            batchPill = document.createElement('span');
            batchPill.className = 'item-batch-pill';
            cardHead.append(batchPill);
          }
          batchPill.textContent = `${(ext.generation.batchIndex ?? 0) + 1}/${ext.generation.batchSize}`;
        } else {
          batchPill?.remove();
        }
      }

      const activeCanvasId = state.doc!.id;
      const ledgerJob = getCachedJobForItem(activeCanvasId, item.id);
      const effExec = ledgerJob?.executionState ?? ext.generation?.executionState;
      const effDelivery = ledgerJob?.deliveryState ?? ext.generation?.deliveryState;
      const effJobId = ledgerJob?.jobId ?? ext.generation?.jobId;
      const effError = ledgerJob?.error ?? ext.generation?.error;

      const isRecoverable =
        Boolean(ledgerJob?.recoverable) ||
        Boolean(ext.generation?.recoverable) ||
        (effExec === 'succeeded' && effDelivery !== 'delivered');
      const isUnknown = effExec === 'unknown';
      const isStopped = ext.status === 'stopped' || effExec === 'stopped';

      if (
        ext.status === 'generating' ||
        ext.status === 'failed' ||
        isStopped ||
        isRecoverable ||
        isUnknown ||
        !item.imagePath
      ) {
        disposeImageCard(box);
        el.dataset.generationPending = String(ext.status === 'generating');
        let fb = itemGeneratingFeedback.get(box);
        if (!fb) {
          box.replaceChildren();
          fb = createCardFeedback(box);
          itemGeneratingFeedback.set(box, fb);
        }
        if (isRecoverable && effJobId) {
          fb.show({
            label: '原图已生成（待恢复落盘）',
            sublabel: '无需重新扣费，点击直接取回原结果',
            tone: 'error',
            action: {
              label: '恢复原结果',
              run: () => void triggerRecoverJobToast(activeCanvasId, effJobId),
            },
          });
        } else if (isUnknown) {
          fb.show({
            label: '远端状态未知（禁重投）',
            sublabel: effError || '请刷新核实原任务，避免重复扣费',
            tone: 'error',
            action: {
              label: '刷新状态',
              run: () =>
                void refreshCanvasAndJobs(activeCanvasId).then(() =>
                  showToast('已刷新任务状态')
                ),
            },
          });
        } else if (isStopped) {
          if (effJobId) watchCanvasImageJobs(activeCanvasId);
          fb.show({
            label: '已停止本地等待',
            sublabel: '任务记录已保留；若远端稍后成功将自动提示恢复',
            action: {
              label: '编辑草稿',
              run: () => openImageGenModal({ slotItem: item }),
            },
            secondaryAction: {
              label: '刷新状态',
              run: () =>
                void refreshCanvasAndJobs(activeCanvasId).then(() =>
                  showToast('已刷新任务状态')
                ),
            },
          });
        } else if (ext.status === 'failed') {
          fb.show({
            label: '图片生成失败',
            sublabel: effError || '请检查参数后重试',
            tone: 'error',
            action: {
              label: '编辑草稿',
              run: () => openImageGenModal({ slotItem: item }),
            },
          });
        } else if (ext.generation?.provider === 'mcp' && !effJobId) {
          delete el.dataset.generationPending;
          const op = ext.generation?.operation;
          const opLabel =
            op === 'inpaint' || op === 'edit'
              ? '改图待办'
              : op === 'outpaint'
                ? '扩图待办'
                : op === 'cutout'
                  ? '抠图待办'
                  : op === 'upscale'
                    ? '超分待办'
                    : op === 'variant'
                      ? '变体待办'
                      : '生图待办';
          const promptSnippet = ext.generation?.prompt?.trim().slice(0, 40);
          fb.show({
            label: `${opLabel} · 等待外部 Agent 回填`,
            sublabel: promptSnippet
              ? `未调用在线生图模型 · ${promptSnippet}`
              : '未调用在线生图模型，可改用内置生图直接执行或移除',
            action: {
              label: '改用内置生图',
              run: () =>
                openImageGenModal({
                  slotItem: item,
                  operation: op === 'upscale' ? 'edit' : undefined,
                }),
            },
            secondaryAction: {
              label: '移除待办',
              run: () => {
                void apiJson<{ canvas: SvgCanvasDocument }>(
                  '/canvases/' +
                    encodeURIComponent(activeCanvasId) +
                    '/images/' +
                    encodeURIComponent(item.id) +
                    '/cancel',
                  {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      attemptId: ext.generation?.attemptId,
                      expectedRevision: state.doc?.revision,
                    }),
                  }
                )
                  .then((res) => {
                    if (state.doc?.id === activeCanvasId && mergeServerCanvasResponse(res.canvas)) {
                      renderAll();
                      syncSelectionDom();
                      showToast('已移除画布待办');
                    }
                  })
                  .catch((err) => showToast((err as Error).message || '移除待办失败', 'error'));
              },
            },
          });
        } else {
          if (
            effJobId ||
            ext.generation?.provider === 'maker' ||
            ext.generation?.provider === 'custom'
          ) {
            watchCanvasImageJobs(activeCanvasId);
          }
          const op = ext.generation?.operation;
          const shortStatus =
            op === 'inpaint' || op === 'edit'
              ? '重绘中'
              : op === 'outpaint'
                ? '扩图中'
                : op === 'cutout'
                  ? '抠图中'
                  : op === 'upscale'
                    ? '超分中'
                    : op === 'variant'
                      ? '变体中'
                      : '生成中';
          const promptSnippet = ext.generation?.prompt?.trim().slice(0, 48);
          fb.show({
            label: shortStatus,
            sublabel: promptSnippet || undefined,
            tone: 'active',
            generatingTheme: 'image-wash',
            action: {
              label: '停止等待',
              run: () => {
                void stopCanvasImageJobWait({
                  canvasId: activeCanvasId,
                  itemId: item.id,
                  jobId: effJobId,
                  attemptId: ext.generation?.attemptId,
                })
                  .then((res) => {
                    if (state.doc?.id === activeCanvasId && mergeServerCanvasResponse(res.canvas)) {
                      renderAll();
                      syncSelectionDom();
                      showToast('已停止本地等待（任务记录已保留）');
                    }
                  })
                  .catch((err) => showToast((err as Error).message || '停止等待失败', 'error'));
              },
            },
          });
        }
      } else {
        delete el.dataset.generationPending;
        const fb = itemGeneratingFeedback.get(box);
        if (fb) {
          fb.dispose();
          itemGeneratingFeedback.delete(box);
        }
        const url = canvasImageUrl(apiBase, state.doc!.id, item.imagePath);
        renderImageCard(
          box,
          url,
          item.name || '图片素材',
          (file) => importImageFile(file, file.name, undefined, undefined, item.id),
          (imgEl) => applyImageVisualAdjustments(imgEl, adj)
        );
      }
    } else if (item.type === 'video') {
      syncMediaItemHeader(el, item);
      box.className = 'item-box item-video-box';
      box.style.transform = '';
      box.style.opacity = '1';
      const activeCanvasId = state.doc!.id;
      const gen = item.generation;
      const isMcpTodo =
        item.status === 'generating' && gen?.provider === 'mcp' && !gen?.taskId;
      const isUnknown = gen?.executionState === 'unknown';
      const isStopped = item.status === 'stopped' || gen?.executionState === 'stopped';
      const isFailed = item.status === 'failed';
      const isGenerating = item.status === 'generating';

      const runQueryVideo = () => {
        void apiJson<{ canvas: SvgCanvasDocument; remoteStatus?: string; error?: string }>(
          '/canvases/' +
            encodeURIComponent(activeCanvasId) +
            '/videos/' +
            encodeURIComponent(item.id) +
            '/query',
          { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }
        )
          .then((res) => {
            if (state.doc?.id === activeCanvasId && mergeServerCanvasResponse(res.canvas)) {
              renderAll();
              syncSelectionDom();
            }
            if (res.remoteStatus === 'succeeded') showToast('视频已生成并落盘');
            else if (res.error) showToast(res.error, 'error');
            else showToast(`当前远端状态：${res.remoteStatus || '处理中'}`);
          })
          .catch((err) => showToast((err as Error).message || '查询视频状态失败', 'error'));
      };

      const runStopOrCancel = (label: string) => {
        void apiJson<{ canvas: SvgCanvasDocument }>(
          '/canvases/' +
            encodeURIComponent(activeCanvasId) +
            '/videos/' +
            encodeURIComponent(item.id) +
            '/stop-wait',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              attemptId: gen?.attemptId,
              expectedRevision: state.doc?.revision,
            }),
          }
        )
          .then((res) => {
            if (state.doc?.id === activeCanvasId && mergeServerCanvasResponse(res.canvas)) {
              renderAll();
              syncSelectionDom();
              showToast(label);
            }
          })
          .catch((err) => showToast((err as Error).message || '操作失败', 'error'));
      };

      if (isGenerating || isFailed || isStopped || isUnknown || !item.videoPath) {
        disposeVideoCard(box);
        if (isGenerating && !isMcpTodo) {
          el.dataset.generationPending = 'true';
        } else {
          delete el.dataset.generationPending;
        }
        let fb = itemGeneratingFeedback.get(box);
        if (!fb) {
          box.replaceChildren();
          fb = createCardFeedback(box);
          itemGeneratingFeedback.set(box, fb);
        }
        if (isUnknown) {
          fb.show({
            label: '远端视频状态未知（禁重投）',
            sublabel: gen?.error || '请点击查询核实原任务，避免重复扣费',
            tone: 'error',
            action: { label: '查询状态', run: runQueryVideo },
          });
        } else if (isStopped) {
          fb.show({
            label: '已停止本地等待',
            sublabel: gen?.taskId
              ? '远端任务记录已保留，可随时重新查询状态'
              : '可重新编辑参数或导入本地视频',
            action: gen?.taskId
              ? { label: '查询状态', run: runQueryVideo }
              : { label: '编辑草稿', run: () => openVideoGenModal({ slotItem: item }) },
            secondaryAction: {
              label: '编辑草稿',
              run: () => openVideoGenModal({ slotItem: item }),
            },
          });
        } else if (isFailed) {
          fb.show({
            label: '视频生成失败',
            sublabel: gen?.error || '请检查参数后重试',
            tone: 'error',
            action: {
              label: '编辑草稿',
              run: () => openVideoGenModal({ slotItem: item }),
            },
            secondaryAction: {
              label: '移除',
              run: () => runStopOrCancel('已移除失败视频卡'),
            },
          });
        } else if (isMcpTodo) {
          const promptSnippet = gen?.prompt?.trim().slice(0, 44);
          fb.show({
            label: '外部 MCP 视频待办 · 等待 Mivo / Agent 回填',
            sublabel: promptSnippet
              ? `未调用 Maker 在线模型 · ${promptSnippet}`
              : '复制指令发给 Mivo / Agent 生成后将自动推回此视频卡',
            action: {
              label: '复制 Mivo 指令',
              run: () => {
                const refIds = (gen?.refs || []).map((r) => r.itemId);
                const refs = (state.doc?.items || []).filter(
                  (i): i is SvgImageItem => i.type === 'image' && refIds.includes(i.id)
                );
                const cmd = buildExternalVideoAgentPrompt(activeCanvasId, item, refs);
                if (navigator.clipboard?.writeText) {
                  void navigator.clipboard
                    .writeText(cmd)
                    .then(() => showToast('已复制 Mivo / Agent 回填指令'));
                }
              },
            },
            secondaryAction: {
              label: '移除待办',
              run: () => runStopOrCancel('已移除视频待办'),
            },
          });
        } else {
          if (gen?.provider === 'maker') {
            watchCanvasVideoJobs(activeCanvasId);
          }
          const promptSnippet = gen?.prompt?.trim().slice(0, 48);
          fb.show({
            label: gen?.taskId ? 'Maker 视频生成中' : '提交视频任务中',
            sublabel: promptSnippet || (gen?.model ? `Seedance ${gen.model}` : undefined),
            tone: 'active',
            generatingTheme: 'video-film',
            action: {
              label: '查询状态',
              run: runQueryVideo,
            },
            secondaryAction: {
              label: '停止等待',
              run: () => runStopOrCancel('已停止本地等待（远端任务记录已保留）'),
            },
          });
        }
      } else {
        delete el.dataset.generationPending;
        const fb = itemGeneratingFeedback.get(box);
        if (fb) {
          fb.dispose();
          itemGeneratingFeedback.delete(box);
        }
        const url = canvasVideoUrl(apiBase, activeCanvasId, item.videoPath);
        renderVideoCard(box, url, item, {
          onMetadata: (meta) => {
            if (
              (!item.naturalWidth && meta.width > 0) ||
              (!item.naturalHeight && meta.height > 0) ||
              (!item.durationSec && meta.durationSec > 0)
            ) {
              item.naturalWidth = meta.width;
              item.naturalHeight = meta.height;
              if (meta.durationSec > 0) item.durationSec = meta.durationSec;
              syncMediaItemHeader(el, item);
              void queueSave();
            }
          },
          onExtractFrame: () => void extractCurrentFrameToImageCard(item),
          onToggleMute: (muted) => {
            item.muted = muted;
            void queueSave();
          },
        });
      }
    } else if (item.type === 'sandbox') {
      syncMediaItemHeader(el, item);
      pluginHost.renderCover(box, item);
    }
  }
}

export async function spawnCanvasItemAt(tool: 'text' | 'note' | 'stamp', wx: number, wy: number) {
  await ensureCanvas();
  if (!state.doc) return;
  pushUndoSnapshot();
  const items = ensureItems();
  let created: SvgCanvasItem;
  if (tool === 'text') {
    created = {
      id: makeItemId('txt'),
      type: 'text',
      x: Math.round(wx - 60),
      y: Math.round(wy - 16),
      width: 180,
      height: 36,
      text: '',
      fontSize: 20,
      color: state.activeDrawColor,
    };
  } else if (tool === 'note') {
    created = {
      id: makeItemId('note'),
      type: 'note',
      x: Math.round(wx - 100),
      y: Math.round(wy - 75),
      width: 200,
      height: 150,
      text: '',
      color: state.activeNoteColor,
    };
  } else {
    const preset = STAMP_PRESETS.find((s) => s.id === state.activeStampId) || STAMP_PRESETS[0];
    const tilt = Math.round((Math.random() * 12 - 6) * 10) / 10;
    const review = createBoundReviewForStamp(state.doc, preset.id, wx, wy);
    created = {
      id: makeItemId('stamp'),
      type: 'stamp',
      x: Math.round(wx - preset.w / 2),
      y: Math.round(wy - preset.h / 2),
      width: preset.w,
      height: preset.h,
      stampId: preset.id,
      label: preset.label,
      color: preset.color,
      rotation: tilt,
      ...(review ? { review } : {}),
    };
  }
  items.push(created);
  setSingleSelection(created.id);
  const autoOpenReview =
    created.type === 'stamp' && created.review && created.review.status === 'open';
  if (tool !== 'stamp' || autoOpenReview) setTool('select');
  renderAll();
  queueSave();

  if (autoOpenReview) {
    window.setTimeout(() => openReviewPopover(created.id, true), 0);
  } else if (tool === 'text') {
    window.setTimeout(() => {
      const box = world.querySelector<HTMLElement>(
        `.canvas-item[data-item-id="${created.id}"] .item-text-box`
      );
      (box as unknown as { __openEditor?: () => void } | null)?.__openEditor?.();
    }, 0);
  } else if (tool === 'note') {
    window.setTimeout(() => {
      const editor = world.querySelector<HTMLTextAreaElement>(
        `.canvas-item[data-item-id="${created.id}"] .item-note-editor`
      );
      if (editor) editor.focus();
    }, 0);
  }
}
