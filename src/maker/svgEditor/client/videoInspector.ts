/**
 * Right-Sidebar Inspector & Utility Actions for Canvas Video Cards (`SvgVideoItem`).
 */

import type { SvgCanvasDocument, SvgImageItem, SvgVideoItem } from '../model.js';
import { apiJson, showToast } from './api.js';
import { markLayoutEdited, mergeServerCanvasResponse, queueSave } from './canvasPersistence.js';
import { createCardTypeBadge } from './cardRegistry.js';
import { world } from './editorDom.js';
import { apiBase, setSingleSelection, state } from './editorState.js';
import { renderAll, syncSelectionDom } from './editorView.js';
import { fitWorldRectInCanvas } from './navigation.js';
import {
  canvasVideoUrl,
  captureVideoFrameAsPngBase64,
  getMountedVideoElement,
} from './videoCard.js';
import { buildExternalVideoAgentPrompt, openVideoGenModal } from './videoGenModal.js';

export function selectedVideoItem(): SvgVideoItem | null {
  if (!state.doc || !state.selectedId) return null;
  const item = (state.doc.items || []).find((i) => i.id === state.selectedId);
  return item?.type === 'video' ? item : null;
}

export async function uploadLocalVideoFile(
  file: File,
  options?: { itemId?: string; x?: number; y?: number }
): Promise<SvgVideoItem | null> {
  if (!state.doc) return null;
  const originCanvasId = state.doc.id;
  const qs = new URLSearchParams();
  qs.set('name', file.name.replace(/\.[^.]+$/, '').slice(0, 64) || '视频素材');
  if (options?.itemId) {
    qs.set('itemId', options.itemId);
    qs.set('expectedRevision', String(state.doc.revision));
  }
  if (typeof options?.x === 'number' && Number.isFinite(options.x))
    qs.set('x', String(Math.round(options.x)));
  if (typeof options?.y === 'number' && Number.isFinite(options.y))
    qs.set('y', String(Math.round(options.y)));
  const res = await fetch(
    apiBase + '/canvases/' + encodeURIComponent(originCanvasId) + '/videos/upload?' + qs.toString(),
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
    if (!options?.itemId) fitWorldRectInCanvas(data.item, true);
    showToast(options?.itemId ? '已替换视频素材' : `已导入视频「${data.item.name || file.name}」`);
    return data.item;
  }
  return null;
}

export function triggerReplaceVideoPicker(item: SvgVideoItem): void {
  if (!state.doc || item.locked) return;
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov';
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    if (!file) return;
    void uploadLocalVideoFile(file, { itemId: item.id }).catch((err) =>
      showToast((err as Error).message || '替换视频失败', 'error')
    );
  });
  input.click();
}

export async function extractCurrentFrameToImageCard(item: SvgVideoItem): Promise<void> {
  if (!state.doc || !item.videoPath) return;
  const originCanvasId = state.doc.id;
  const box = world.querySelector<HTMLElement>(
    `.canvas-item[data-item-id="${CSS.escape(item.id)}"] .item-video-box`
  );
  const video = getMountedVideoElement(box);
  if (!video || video.readyState < 2) {
    showToast('请先等待视频首帧加载完成后再抽帧', 'error');
    return;
  }
  try {
    const captured = captureVideoFrameAsPngBase64(video);
    const scale = Math.min(1, 460 / Math.max(1, captured.width, captured.height));
    const secLabel = `${Math.round(video.currentTime * 10) / 10}s`;
    const res = await apiJson<{ canvas: SvgCanvasDocument; item: SvgImageItem }>(
      '/canvases/' + encodeURIComponent(originCanvasId) + '/images/new/complete',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `${item.name || '视频'} · 抽帧 ${secLabel}`,
          dataBase64: captured.dataBase64,
          mimeType: 'image/png',
          provider: 'local',
          operation: 'edit',
          linkFrom: { fromId: item.id, label: `抽帧 ${secLabel}` },
          x: Math.round(item.x + item.width + 64),
          y: Math.round(item.y),
          width: Math.max(80, Math.round(captured.width * scale)),
          height: Math.max(60, Math.round(captured.height * scale)),
          expectedRevision: state.doc.revision,
        }),
      }
    );
    if (state.doc?.id === originCanvasId && mergeServerCanvasResponse(res.canvas)) {
      setSingleSelection(res.item.id);
      renderAll();
      syncSelectionDom();
      fitWorldRectInCanvas(res.item, true);
      showToast(`已抽取当前帧（${captured.width}×${captured.height}）为图片卡`);
    }
  } catch (err) {
    showToast((err as Error).message || '抽取视频帧失败', 'error');
  }
}

export function renderVideoInspector(host: HTMLElement, item: SvgVideoItem): void {
  if (!state.doc) return;
  const canvasId = state.doc.id;
  const getLive = (): SvgVideoItem | undefined => {
    const found = (state.doc?.items || []).find((i) => i.id === item.id);
    return found?.type === 'video' ? found : undefined;
  };
  const getVideoEl = (): HTMLVideoElement | null => {
    const box = world.querySelector<HTMLElement>(
      `.canvas-item[data-item-id="${CSS.escape(item.id)}"] .item-video-box`
    );
    return getMountedVideoElement(box);
  };

  const headSec = document.createElement('div');
  headSec.className = 'img-insp-section';
  const headRow = document.createElement('div');
  headRow.className = 'img-insp-head';
  const badge = createCardTypeBadge('video', { size: 13 });
  const nameEl = document.createElement('span');
  nameEl.className = 'img-insp-name';
  nameEl.textContent = item.name || '视频素材';
  const dimEl = document.createElement('span');
  dimEl.className = 'img-insp-dim';
  const dimStr = `${Math.round(item.naturalWidth || item.width)}×${Math.round(item.naturalHeight || item.height)}`;
  dimEl.textContent = item.durationSec ? `${dimStr} · ${item.durationSec}s` : dimStr;
  headRow.append(badge, nameEl, dimEl);
  headSec.append(headRow);

  const gen = item.generation;
  if (gen?.prompt) {
    const promptEl = document.createElement('div');
    promptEl.className = 'img-insp-prompt';
    promptEl.textContent = gen.prompt;
    headSec.append(promptEl);
  }

  // Meta pills
  if (gen?.provider || gen?.model || gen?.mode || gen?.taskId) {
    const pills = document.createElement('div');
    pills.className = 'img-insp-meta-pills';
    const addPill = (txt: string) => {
      const p = document.createElement('span');
      p.className = 'mk-pill';
      p.textContent = txt;
      pills.append(p);
    };
    if (gen.provider === 'maker') addPill(`Maker ${gen.model || '2.0'}`);
    else if (gen.provider === 'mcp') addPill(`外部 MCP (${gen.externalSource || 'Mivo'})`);
    if (gen.mode) {
      const modeMap = {
        text_to_video: '文生视频',
        first_frame: '图生视频',
        first_last_frame: '首尾帧',
        multi_modal_reference: '多图参考',
      };
      addPill(modeMap[gen.mode] || gen.mode);
    }
    if (gen.resolution) addPill(gen.resolution);
    if (gen.ratio) addPill(gen.ratio);
    headSec.append(pills);
  }

  const isGenerating = item.status === 'generating';
  const isMcpTodo = isGenerating && gen?.provider === 'mcp' && !gen?.taskId;
  const isUnknown = gen?.executionState === 'unknown';
  const isStopped = item.status === 'stopped' || gen?.executionState === 'stopped';
  const isFailed = item.status === 'failed';

  const canRestore = item.status === 'ready' && gen?.paidAttemptId && gen.taskId;
  if (isGenerating || isFailed || isStopped || isUnknown || !item.videoPath || canRestore) {
    const box = document.createElement('div');
    box.className = 'img-insp-job-card';
    box.dataset.state = canRestore
      ? 'ready'
      : isUnknown
        ? 'unknown'
        : isMcpTodo
          ? 'todo'
          : isGenerating
            ? 'running'
            : isStopped
              ? 'stopped'
              : 'failed';

    const title = document.createElement('div');
    title.className = 'img-insp-job-title';
    title.textContent = canRestore
      ? '当前使用手动上传的视频，取回原任务将替换此视频'
      : isMcpTodo
        ? '外部 MCP 视频待办（等待 Mivo / Agent 回填）'
        : isUnknown
          ? '远端视频状态未知（禁自动重投）'
          : isGenerating
            ? gen?.taskId
              ? `Maker 后台生成中（taskId: ${gen.taskId.slice(0, 12)}…）`
              : '正在提交 Maker 视频任务…'
            : isStopped
              ? '已停止本地等待（远端任务仍可查询）'
              : '视频生成未完成';
    box.append(title);

    if (isMcpTodo) {
      const note = document.createElement('div');
      note.className = 'img-insp-job-error';
      note.textContent =
        '未调用 Maker 在线模型。可复制下方指令交给 Mivo / 外部 Agent 生成并自动推回画布，或直接上传本地 MP4/WebM。';
      box.append(note);
    } else if (gen?.error) {
      const errEl = document.createElement('div');
      errEl.className = 'img-insp-job-error';
      errEl.textContent = gen.error;
      box.append(errEl);
    }

    const actions = document.createElement('div');
    actions.className = 'img-insp-btn-row';

    if (isMcpTodo) {
      const copyCmdBtn = document.createElement('button');
      copyCmdBtn.type = 'button';
      copyCmdBtn.className = 'img-insp-flat-btn primary';
      copyCmdBtn.textContent = '复制 Mivo/Agent 指令';
      copyCmdBtn.addEventListener('click', () => {
        const refIds = (gen?.refs ?? []).map((r) => r.itemId);
        const refs = (state.doc?.items || []).filter(
          (i): i is SvgImageItem => i.type === 'image' && refIds.includes(i.id)
        );
        const cmd = buildExternalVideoAgentPrompt(canvasId, item, refs);
        void navigator.clipboard?.writeText(cmd).then(
          () => showToast('已复制 Mivo / Agent 视频回填指令'),
          () => showToast('复制失败', 'error')
        );
      });
      const uploadBtn = document.createElement('button');
      uploadBtn.type = 'button';
      uploadBtn.className = 'img-insp-flat-btn';
      uploadBtn.textContent = '上传本地视频';
      uploadBtn.addEventListener('click', () => triggerReplaceVideoPicker(item));

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'img-insp-flat-btn';
      removeBtn.textContent = '移除待办';
      removeBtn.addEventListener('click', () => {
        removeBtn.disabled = true;
        void apiJson<{ canvas: SvgCanvasDocument }>(
          '/canvases/' +
            encodeURIComponent(canvasId) +
            '/videos/' +
            encodeURIComponent(item.id) +
            '/cancel',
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
            if (state.doc?.id === canvasId && mergeServerCanvasResponse(res.canvas)) {
              renderAll();
              syncSelectionDom();
              showToast('已移除视频待办');
            }
          })
          .catch((err) => showToast((err as Error).message || '移除失败', 'error'))
          .finally(() => {
            removeBtn.disabled = false;
          });
      });
      actions.append(copyCmdBtn, uploadBtn, removeBtn);
    } else {
      if (gen?.taskId) {
        const queryBtn = document.createElement('button');
        queryBtn.type = 'button';
        queryBtn.className = 'img-insp-flat-btn primary';
        queryBtn.textContent = canRestore ? '取回原任务并替换' : '查询远端状态';
        queryBtn.addEventListener('click', () => {
          queryBtn.disabled = true;
          void apiJson<{ canvas: SvgCanvasDocument }>(
            '/canvases/' +
              encodeURIComponent(canvasId) +
              '/videos/' +
              encodeURIComponent(item.id) +
              '/query',
            { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }
          )
            .then((res) => {
              if (state.doc?.id === canvasId && mergeServerCanvasResponse(res.canvas)) {
                renderAll();
                syncSelectionDom();
                showToast('已查询最新远端视频状态');
              }
            })
            .catch((err) => showToast((err as Error).message || '查询失败', 'error'))
            .finally(() => {
              queryBtn.disabled = false;
            });
        });
        actions.append(queryBtn);
      }
      if (isGenerating) {
        const stopBtn = document.createElement('button');
        stopBtn.type = 'button';
        stopBtn.className = 'img-insp-flat-btn';
        stopBtn.textContent = '停止等待';
        stopBtn.addEventListener('click', () => {
          stopBtn.disabled = true;
          void apiJson<{ canvas: SvgCanvasDocument }>(
            '/canvases/' +
              encodeURIComponent(canvasId) +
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
              if (state.doc?.id === canvasId && mergeServerCanvasResponse(res.canvas)) {
                renderAll();
                syncSelectionDom();
                showToast('已停止本地等待（保留原 taskId，可随时查询）');
              }
            })
            .catch((err) => showToast((err as Error).message || '操作失败', 'error'))
            .finally(() => {
              stopBtn.disabled = false;
            });
        });
        actions.append(stopBtn);
      }
      if (!isGenerating && !isUnknown) {
        const retryNewBtn = document.createElement('button');
        retryNewBtn.type = 'button';
        retryNewBtn.className = 'img-insp-flat-btn';
        retryNewBtn.textContent = '复用参数重开';
        retryNewBtn.addEventListener('click', () =>
          openVideoGenModal({ slotItem: item, anchorEl: retryNewBtn })
        );
        actions.append(retryNewBtn);
      }
    }

    box.append(actions);
    headSec.append(box);
    host.append(headSec);
    if (!item.videoPath) return;
  }

  // Ready video controls & actions
  const toolsRow = document.createElement('div');
  toolsRow.className = 'img-insp-btn-row img-insp-quick-tools';

  const frameBtn = document.createElement('button');
  frameBtn.type = 'button';
  frameBtn.className = 'img-insp-flat-btn primary';
  frameBtn.textContent = '抽当前帧为图卡';
  frameBtn.addEventListener('click', () => {
    const live = getLive();
    if (live) void extractCurrentFrameToImageCard(live);
  });

  const replaceBtn = document.createElement('button');
  replaceBtn.type = 'button';
  replaceBtn.className = 'img-insp-flat-btn';
  replaceBtn.textContent = '替换视频';
  replaceBtn.disabled = Boolean(item.locked);
  replaceBtn.addEventListener('click', () => {
    const live = getLive();
    if (live) triggerReplaceVideoPicker(live);
  });

  const dlBtn = document.createElement('button');
  dlBtn.type = 'button';
  dlBtn.className = 'img-insp-flat-btn';
  dlBtn.textContent = '下载原视频';
  dlBtn.addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = canvasVideoUrl(apiBase, canvasId, item.videoPath);
    a.download = `${item.name || 'video'}.${item.videoPath.split('.').pop() || 'mp4'}`;
    a.click();
  });

  toolsRow.append(frameBtn, replaceBtn, dlBtn);
  headSec.append(toolsRow);
  host.append(headSec);

  // Playback settings section
  const playSec = document.createElement('div');
  playSec.className = 'img-insp-section';
  const secTitle = document.createElement('div');
  secTitle.className = 'img-insp-label';
  secTitle.textContent = '播放控制';

  const toggleRow = document.createElement('div');
  toggleRow.className = 'img-insp-btn-row';

  const loopBtn = document.createElement('button');
  loopBtn.type = 'button';
  loopBtn.className = 'img-insp-flat-btn';
  loopBtn.textContent = item.loop !== false ? '循环：开' : '循环：关';
  loopBtn.addEventListener('click', () => {
    const live = getLive();
    if (!live || live.locked) return;
    live.loop = live.loop === false ? true : false;
    const v = getVideoEl();
    if (v) v.loop = live.loop !== false;
    loopBtn.textContent = live.loop !== false ? '循环：开' : '循环：关';
    markLayoutEdited();
    void queueSave();
  });

  const muteBtn = document.createElement('button');
  muteBtn.type = 'button';
  muteBtn.className = 'img-insp-flat-btn';
  muteBtn.textContent = item.muted ? '静音：开' : '静音：关';
  muteBtn.addEventListener('click', () => {
    const live = getLive();
    if (!live || live.locked) return;
    live.muted = !live.muted;
    const v = getVideoEl();
    if (v) v.muted = Boolean(live.muted);
    muteBtn.textContent = live.muted ? '静音：开' : '静音：关';
    markLayoutEdited();
    void queueSave();
  });

  const speedRow = document.createElement('div');
  speedRow.className = 'img-insp-btn-row';
  for (const rate of [0.5, 1, 1.5, 2]) {
    const sb = document.createElement('button');
    sb.type = 'button';
    sb.className = 'img-insp-flat-btn';
    sb.textContent = `${rate}x`;
    sb.addEventListener('click', () => {
      const v = getVideoEl();
      if (v) {
        v.playbackRate = rate;
        showToast(`视频倍速已设为 ${rate}x`);
      }
    });
    speedRow.append(sb);
  }

  toggleRow.append(loopBtn, muteBtn);
  playSec.append(secTitle, toggleRow, speedRow);
  host.append(playSec);
}
