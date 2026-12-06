import type { SvgArtboardNode, SvgCanvasDocument } from '../model.js';
import type { SvgAssetSpec } from '../controls.js';
import type { SvgTimelineTrack, TrackEase } from '../tracksContract.js';
import { apiJson, flashButtonCopied, setStatus, showToast } from './api.js';
import { mergeServerCanvasResponse, runSerializedMutation } from './canvasPersistence.js';
import { pushSpecUndo } from './canvasSelection.js';
import { queryByOrigId } from './controlsRuntime.js';
import {
  inlineCache,
  projectKey,
  runtimes,
  selectedNode,
  state,
  timelinePlayers,
} from './editorState.js';
import { subscribeFrame, unsubscribeFrame } from './frameTicker.js';
import { setInspectorOpen } from './inspector.js';
import { buildKeyframeRepairPrompt } from './qaPromptBuilder.js';
import {
  chooseRulerStepMs,
  EASE_OPTIONS,
  easeToSelectValue,
  formatEaseShort,
  formatRulerTick,
  selectValueToTrackEase,
} from './timelineDockUtils.js';
import { timelineFrame, type NativeTimelinePlayer } from './timelinePlayer.js';
import { toggleWorkbenchDock, type WorkbenchDockModule } from './workbenchShell.js';

const SPEEDS = [0.25, 0.5, 1, 2];
const DOCK_SCRUB_TICKER = 'timeline-dock-scrub';

const PROP_META: Record<string, { label: string; channel: string; stepped?: boolean }> = {
  pose: { label: '位姿', channel: 'transform' },
  opacity: { label: '透明度', channel: 'appearance' },
  visibility: { label: '显隐', channel: 'appearance', stepped: true },
  frameSwap: { label: '切帧', channel: 'appearance', stepped: true },
  fill: { label: '填色', channel: 'paint' },
  stroke: { label: '描边', channel: 'paint' },
  glowIntensity: { label: '发光', channel: 'filter' },
  blurStdDev: { label: '模糊', channel: 'filter' },
  clipPath: { label: '裁切', channel: 'clipMask', stepped: true },
  mask: { label: '遮罩', channel: 'clipMask', stepped: true },
  affineClip: { label: '眼睑', channel: 'clipMask' },
};

interface SelectedKeyRef {
  nodeId: string;
  trackId: string;
  keyIndex: number;
}

interface TrackGroup {
  groupId: string;
  label: string;
  targetId?: string;
  tracks: SvgTimelineTrack[];
}

function groupTracksByTarget(tracks: readonly SvgTimelineTrack[]): TrackGroup[] {
  const map = new Map<string, TrackGroup>();
  for (const track of tracks) {
    const isAffine = track.property === 'affineClip';
    const key = isAffine ? `ctrl:${track.controlId}` : `layer:${track.targetId}`;
    let group = map.get(key);
    if (!group) {
      group = {
        groupId: key,
        label: isAffine ? `控件 · ${track.controlId}` : track.targetId,
        targetId: isAffine ? undefined : track.targetId,
        tracks: [],
      };
      map.set(key, group);
    }
    group.tracks.push(track);
  }
  return Array.from(map.values());
}

function keyShapeFor(
  track: SvgTimelineTrack,
  key: SvgTimelineTrack['keys'][number]
): 'step' | 'linear' | 'ease' {
  const meta = PROP_META[track.property];
  if (meta?.stepped) return 'step';
  const ease = 'ease' in key ? key.ease : undefined;
  if (ease === 'hold') return 'step';
  if (!ease || ease === 'linear') return 'linear';
  return 'ease';
}

function formatKeyValueSummary(track: SvgTimelineTrack, value: unknown): string {
  if (track.property === 'pose' && value && typeof value === 'object') {
    const p = value as { tx?: number; ty?: number; rotateDeg?: number; sx?: number; sy?: number };
    const parts: string[] = [];
    if (p.rotateDeg !== undefined) parts.push(`rot ${p.rotateDeg}°`);
    if (p.tx !== undefined || p.ty !== undefined) parts.push(`pos ${p.tx ?? 0},${p.ty ?? 0}`);
    if (p.sx !== undefined || p.sy !== undefined) parts.push(`scale ${p.sx ?? 1}×${p.sy ?? 1}`);
    return parts.join(' · ') || 'rest';
  }
  if (typeof value === 'number') return String(Math.round(value * 1000) / 1000);
  if (typeof value === 'boolean') return value ? '显示' : '隐藏';
  if (value === null) return '无';
  return String(value);
}

function locateKeyIndex(
  keys: readonly { atMs: number }[],
  origAtMs: number,
  fallbackIndex: number
): number {
  if (fallbackIndex >= 0 && fallbackIndex < keys.length) {
    if (Math.round(keys[fallbackIndex].atMs) === Math.round(origAtMs)) return fallbackIndex;
  }
  const byTime = keys.findIndex((k) => Math.round(k.atMs) === Math.round(origAtMs));
  if (byTime >= 0) return byTime;
  return fallbackIndex >= 0 && fallbackIndex < keys.length ? fallbackIndex : -1;
}

interface SpecMutationResult {
  ok: boolean;
  selectKey?: SelectedKeyRef;
  seekMs?: number;
}

async function mutateNodeSpec(
  nodeId: string,
  mutator: (liveSpec: SvgAssetSpec) => { selectKey?: SelectedKeyRef; seekMs?: number } | false,
  toastMsg?: string
): Promise<SpecMutationResult> {
  const canvasId = state.doc?.id;
  if (!canvasId || !state.doc) return { ok: false };
  const initSeq = ++state.historySeq;
  let outcome: SpecMutationResult = { ok: false };
  try {
    await runSerializedMutation(canvasId, '保存轨道调整…', async () => {
      if (!state.doc || state.doc.id !== canvasId) return;
      const liveNode = state.doc.nodes.find((n) => n.id === nodeId);
      if (!liveNode || liveNode.locked || !liveNode.spec?.timeline?.tracks) return;
      const beforeSpec = structuredClone(liveNode.spec);
      const nextSpec = structuredClone(liveNode.spec);
      const mutation = mutator(nextSpec);
      if (mutation === false) return;
      const payload = await apiJson<{ canvas: SvgCanvasDocument; node: SvgArtboardNode }>(
        '/canvases/' + encodeURIComponent(canvasId) + '/artboards/' + encodeURIComponent(nodeId),
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            spec: nextSpec,
            expectedRevision: state.doc.revision,
          }),
        }
      );
      if (state.doc?.id !== canvasId) return;
      mergeServerCanvasResponse(payload.canvas, { updatedNodeIds: [nodeId] });
      inlineCache.delete(nodeId);
      pushSpecUndo(canvasId, nodeId, beforeSpec, payload.node.spec ?? nextSpec, initSeq);
      setStatus(
        state.layoutDirty ? '存在待保存本地改动…' : '已保存',
        state.layoutDirty ? 'saving' : 'saved'
      );
      outcome = {
        ok: true,
        selectKey: mutation.selectKey,
        seekMs: mutation.seekMs,
      };
    });
    if (outcome.ok && toastMsg) showToast(toastMsg);
    return outcome;
  } catch (err) {
    setStatus((err as Error).message || '保存轨道修改失败。', 'error');
    showToast((err as Error).message || '保存轨道修改失败。', 'error');
    return { ok: false };
  }
}

export function createSpecUndoCommitter(onAfterCommit: (nodeId: string) => void) {
  return async (
    canvasId: string,
    nodeId: string,
    targetSpec: SvgAssetSpec | undefined,
    toastMsg: string
  ): Promise<boolean> => {
    try {
      const ok = await runSerializedMutation(canvasId, '恢复轨道修改…', async () => {
        if (!state.doc || state.doc.id !== canvasId) return false;
        const liveNode = state.doc.nodes.find((n) => n.id === nodeId);
        if (!liveNode || liveNode.locked) {
          if (liveNode?.locked) showToast('画板已锁定，请先解锁后再撤销');
          return false;
        }
        const payload = await apiJson<{ canvas: SvgCanvasDocument; node: SvgArtboardNode }>(
          '/canvases/' + encodeURIComponent(canvasId) + '/artboards/' + encodeURIComponent(nodeId),
          {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              spec: targetSpec ?? null,
              expectedRevision: state.doc.revision,
            }),
          }
        );
        if (state.doc?.id !== canvasId) return false;
        mergeServerCanvasResponse(payload.canvas, { updatedNodeIds: [nodeId] });
        inlineCache.delete(nodeId);
        onAfterCommit(nodeId);
        setStatus(
          state.layoutDirty ? '存在待保存本地改动…' : '已保存',
          state.layoutDirty ? 'saving' : 'saved'
        );
        if (toastMsg) showToast(toastMsg);
        return true;
      });
      return ok === true;
    } catch (err) {
      setStatus(err instanceof Error ? err.message : '恢复轨道修改失败', 'error');
      showToast(err instanceof Error ? err.message : '恢复轨道修改失败', 'error');
      return false;
    }
  };
}

export function createSvgTimelineDockModule(callbacks: {
  onCoverSave: (node: SvgArtboardNode, timeMs: number | null) => void;
  onSpecMutated: (nodeId: string) => void;
  onSelectLayerInInspector: (nodeId: string, origId: string) => void;
}): WorkbenchDockModule {
  let hostEl: HTMLElement | null = null;
  let currentNode: SvgArtboardNode | null = null;
  let currentPlayer: NativeTimelinePlayer | undefined;
  let unsubscribePlayer: (() => void) | null = null;
  let zoomScale = 1;
  let filterText = '';
  const collapsedGroups = new Set<string>();
  let selectedKey: SelectedKeyRef | null = null;
  let highlightedEl: Element | null = null;

  let playBtn: HTMLButtonElement | null = null;
  let speedBtns: HTMLButtonElement[] = [];
  let segmentBtns: Array<{ id: string; el: HTMLButtonElement }> = [];
  let readoutEl: HTMLOutputElement | null = null;
  let clearCoverBtn: HTMLButtonElement | null = null;
  let playheadEl: HTMLElement | null = null;
  let coverFlagEl: HTMLElement | null = null;
  let lanesInnerEl: HTMLElement | null = null;
  let timelineWidthPx = 640;
  let lastDurationMs = 1000;
  let lastRenderSig = '';
  let pendingScrubMs: number | null = null;

  const clearCanvasHighlight = () => {
    if (highlightedEl) {
      highlightedEl.removeAttribute('data-qa-highlight');
      highlightedEl = null;
    }
  };

  const highlightTargetOnCanvas = (nodeId: string, targetId?: string) => {
    clearCanvasHighlight();
    if (!targetId) return;
    const rt = runtimes.get(nodeId);
    if (!rt) return;
    const el = queryByOrigId(rt.svg, targetId);
    if (el) {
      el.setAttribute('data-qa-highlight', 'true');
      highlightedEl = el;
    }
  };

  const LANE_PAD_X = 18;
  const timeToPx = (ms: number): number => {
    const dur = Math.max(1, lastDurationMs);
    const usable = Math.max(1, timelineWidthPx - LANE_PAD_X * 2);
    return LANE_PAD_X + Math.max(0, Math.min(usable, (ms / dur) * usable));
  };

  const pxToTime = (px: number): number => {
    const dur = Math.max(1, lastDurationMs);
    const usable = Math.max(1, timelineWidthPx - LANE_PAD_X * 2);
    return Math.max(0, Math.min(dur, ((px - LANE_PAD_X) / usable) * dur));
  };

  const syncPlayheadOnly = () => {
    if (!currentPlayer) return;
    const ms = currentPlayer.displayTime;
    if (playheadEl) {
      const x = timeToPx(ms);
      playheadEl.style.transform = `translate3d(${x.toFixed(1)}px, 0, 0)`;
    }
    if (readoutEl) {
      const text = `F ${timelineFrame(ms, currentPlayer.fps)} / ${timelineFrame(currentPlayer.end, currentPlayer.fps)} · ${Math.round(ms)}ms`;
      if (readoutEl.value !== text) readoutEl.value = text;
    }
    if (playBtn) {
      const label = currentPlayer.playing ? '⏸ 暂停' : '▶ 播放';
      if (playBtn.textContent !== label) {
        playBtn.textContent = label;
        playBtn.setAttribute('aria-pressed', String(currentPlayer.playing));
      }
    }
    speedBtns.forEach((btn, i) => {
      const active = currentPlayer!.speed === SPEEDS[i];
      if (btn.getAttribute('aria-pressed') !== String(active)) {
        btn.setAttribute('aria-pressed', String(active));
        btn.setAttribute('aria-checked', String(active));
      }
    });
    for (const seg of segmentBtns) {
      const active = currentPlayer.segment?.id === seg.id;
      if (seg.el.getAttribute('aria-pressed') !== String(active)) {
        seg.el.setAttribute('aria-pressed', String(active));
      }
    }
    if (clearCoverBtn) {
      clearCoverBtn.hidden = !currentPlayer.hasCustomCover;
    }
    if (coverFlagEl) {
      const coverMs = currentPlayer.coverTime;
      coverFlagEl.style.transform = `translate3d(${timeToPx(coverMs).toFixed(1)}px, 0, 0)`;
      coverFlagEl.dataset.custom = String(currentPlayer.hasCustomCover);
      coverFlagEl.title = currentPlayer.hasCustomCover
        ? `自定义封面帧：${Math.round(coverMs)}ms`
        : `自动封面帧：${Math.round(coverMs)}ms`;
    }
  };

  const flushScrub = () => {
    unsubscribeFrame(DOCK_SCRUB_TICKER);
    if (pendingScrubMs === null || !currentPlayer) return;
    const target = pendingScrubMs;
    pendingScrubMs = null;
    currentPlayer.seek(target);
  };

  const scheduleScrub = (ms: number) => {
    pendingScrubMs = ms;
    if (typeof requestAnimationFrame !== 'function') {
      flushScrub();
      return;
    }
    subscribeFrame(DOCK_SCRUB_TICKER, flushScrub);
  };

  const computeRenderSig = (node: SvgArtboardNode, player?: NativeTimelinePlayer) => {
    const rt = runtimes.get(node.id)?.trackAdapter;
    const msState = rt?.getTrackMuteSolo?.();
    return JSON.stringify([
      node.id,
      node.contentHash,
      node.locked,
      node.coverTimeMs ?? null,
      node.spec?.timeline ?? null,
      player?.duration ?? 0,
      player?.fps ?? 60,
      Boolean(player?.animations.length || player?.smil),
      zoomScale,
      filterText,
      Array.from(collapsedGroups),
      selectedKey,
      msState ? Array.from(msState.muted) : [],
      msState?.soloTrackId ?? null,
    ]);
  };

  const renderDock = (node: SvgArtboardNode, force = false) => {
    if (!hostEl) return;
    const player = timelinePlayers.get(node.id);
    const sig = computeRenderSig(node, player);
    if (!force && sig === lastRenderSig && currentPlayer === player) {
      syncPlayheadOnly();
      return;
    }
    lastRenderSig = sig;
    currentNode = node;

    if (currentPlayer !== player) {
      unsubscribePlayer?.();
      unsubscribePlayer = null;
      currentPlayer = player;
      if (player) {
        unsubscribePlayer = player.subscribe(syncPlayheadOnly);
      }
    }

    const tracks = node.spec?.timeline?.tracks ?? [];
    const segments = player?.segments ?? node.spec?.timeline?.segments ?? [];
    const fps = player?.fps ?? node.spec?.timeline?.fps ?? 60;
    const durationMs = Math.max(
      100,
      player?.duration ??
        node.spec?.timeline?.durationMs ??
        Math.max(0, ...tracks.flatMap((t) => t.keys.map((k) => k.atMs))) ??
        1000
    );
    lastDurationMs = durationMs;

    const hostWidth = hostEl.clientWidth || 1080;
    const baseLaneWidth = Math.max(460, hostWidth - 264);
    timelineWidthPx = Math.round(baseLaneWidth * zoomScale);

    const root = document.createElement('div');
    root.className = 'tdock-shell';

    // 1. 34px Transport & Segment Top Bar
    const bar = document.createElement('div');
    bar.className = 'tdock-bar';

    const leftCluster = document.createElement('div');
    leftCluster.className = 'tdock-bar-cluster';

    playBtn = document.createElement('button');
    playBtn.type = 'button';
    playBtn.className = 'tdock-play-btn';
    playBtn.textContent = player?.playing ? '⏸ 暂停' : '▶ 播放';
    playBtn.title = '播放 / 暂停（快捷键 K）';
    playBtn.disabled = !player?.available;
    playBtn.addEventListener('click', () => player?.toggle());

    const replayBtn = document.createElement('button');
    replayBtn.type = 'button';
    replayBtn.className = 'tdock-icon-btn';
    replayBtn.textContent = '↺';
    replayBtn.title = '从头重播';
    replayBtn.disabled = !player?.available;
    replayBtn.addEventListener('click', () => player?.replay());

    const prevFrameBtn = document.createElement('button');
    prevFrameBtn.type = 'button';
    prevFrameBtn.className = 'tdock-icon-btn';
    prevFrameBtn.textContent = '◀';
    prevFrameBtn.title = '上一帧（快捷键 ,）';
    prevFrameBtn.disabled = !player?.available;
    prevFrameBtn.addEventListener('click', () => {
      if (!player) return;
      player.seek(player.displayTime - 1000 / Math.max(1, player.fps));
    });

    const nextFrameBtn = document.createElement('button');
    nextFrameBtn.type = 'button';
    nextFrameBtn.className = 'tdock-icon-btn';
    nextFrameBtn.textContent = '▶';
    nextFrameBtn.title = '下一帧（快捷键 .）';
    nextFrameBtn.disabled = !player?.available;
    nextFrameBtn.addEventListener('click', () => {
      if (!player) return;
      player.seek(player.displayTime + 1000 / Math.max(1, player.fps));
    });

    const speedGroup = document.createElement('div');
    speedGroup.className = 'tdock-speed-group';
    speedGroup.setAttribute('role', 'radiogroup');
    speedGroup.setAttribute('aria-label', '播放倍速');
    speedBtns = SPEEDS.map((rate) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tdock-speed-btn';
      b.setAttribute('role', 'radio');
      b.textContent = `${rate}×`;
      b.disabled = !player?.available;
      b.addEventListener('click', () => player?.setSpeed(rate));
      return b;
    });
    speedGroup.append(...speedBtns);

    readoutEl = document.createElement('output');
    readoutEl.className = 'tdock-readout';
    readoutEl.value = `F 0 / ${timelineFrame(durationMs, fps)} · 0ms`;

    leftCluster.append(playBtn, replayBtn, prevFrameBtn, nextFrameBtn, speedGroup, readoutEl);

    const centerCluster = document.createElement('div');
    centerCluster.className = 'tdock-bar-cluster tdock-segments';
    segmentBtns = segments.map((seg) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tdock-seg-chip';
      b.textContent = `${seg.loop ? '↻ ' : seg.nextSegmentId ? '↪ ' : ''}${seg.label}`;
      b.title = `${seg.startMs}–${seg.endMs}ms`;
      b.addEventListener('click', () => player?.replay(seg.id));
      centerCluster.append(b);
      return { id: seg.id, el: b };
    });

    const rightCluster = document.createElement('div');
    rightCluster.className = 'tdock-bar-cluster';

    const setCoverBtn = document.createElement('button');
    setCoverBtn.type = 'button';
    setCoverBtn.className = 'tdock-action-btn';
    setCoverBtn.textContent = '⚑ 设封面';
    setCoverBtn.disabled = Boolean(node.locked || !player?.available);
    setCoverBtn.title = '将当前停帧设为画板静态封面';
    setCoverBtn.addEventListener('click', () => {
      if (!player) return;
      const t = player.displayTime;
      player.seek(t);
      callbacks.onCoverSave(node, t);
    });

    clearCoverBtn = document.createElement('button');
    clearCoverBtn.type = 'button';
    clearCoverBtn.className = 'tdock-action-btn';
    clearCoverBtn.textContent = '自动封面';
    clearCoverBtn.disabled = Boolean(node.locked);
    clearCoverBtn.hidden = !player?.hasCustomCover;
    clearCoverBtn.addEventListener('click', () => callbacks.onCoverSave(node, null));

    const zoomOutBtn = document.createElement('button');
    zoomOutBtn.type = 'button';
    zoomOutBtn.className = 'tdock-icon-btn';
    zoomOutBtn.textContent = '−';
    zoomOutBtn.title = '缩小时间标尺';
    zoomOutBtn.addEventListener('click', () => {
      zoomScale = Math.max(0.75, Math.round((zoomScale / 1.25) * 100) / 100);
      renderDock(node, true);
    });

    const zoomFitBtn = document.createElement('button');
    zoomFitBtn.type = 'button';
    zoomFitBtn.className = 'tdock-action-btn';
    zoomFitBtn.textContent = `${Math.round(zoomScale * 100)}%`;
    zoomFitBtn.title = '重置时间尺缩放';
    zoomFitBtn.addEventListener('click', () => {
      zoomScale = 1;
      renderDock(node, true);
    });

    const zoomInBtn = document.createElement('button');
    zoomInBtn.type = 'button';
    zoomInBtn.className = 'tdock-icon-btn';
    zoomInBtn.textContent = '+';
    zoomInBtn.title = '放大时间标尺';
    zoomInBtn.addEventListener('click', () => {
      zoomScale = Math.min(4, Math.round(zoomScale * 1.25 * 100) / 100);
      renderDock(node, true);
    });

    const collapseBtn = document.createElement('button');
    collapseBtn.type = 'button';
    collapseBtn.className = 'tdock-action-btn';
    collapseBtn.textContent = '▾ 收起';
    collapseBtn.title = '收起底部多轨时间轴（Shift+T）';
    collapseBtn.addEventListener('click', () => toggleWorkbenchDock(false));

    rightCluster.append(setCoverBtn, clearCoverBtn, zoomOutBtn, zoomFitBtn, zoomInBtn, collapseBtn);
    bar.append(leftCluster, centerCluster, rightCluster);
    root.append(bar);

    // 2. Split Dopesheet Body: Left Track Tree + Right Ruler & Lanes
    const body = document.createElement('div');
    body.className = 'tdock-body';

    const leftPane = document.createElement('div');
    leftPane.className = 'tdock-tree-pane';

    const treeHead = document.createElement('div');
    treeHead.className = 'tdock-tree-head';
    const treeTitle = document.createElement('span');
    treeTitle.className = 'tdock-tree-title';
    treeTitle.textContent = tracks.length > 0 ? `轨道 (${tracks.length})` : '时间轴';

    const filterInput = document.createElement('input');
    filterInput.type = 'search';
    filterInput.className = 'tdock-filter-input';
    filterInput.placeholder = '筛选图层/轨道…';
    filterInput.value = filterText;
    filterInput.setAttribute('aria-label', '筛选轨道');
    filterInput.addEventListener('input', () => {
      filterText = filterInput.value;
      renderDock(node, true);
      const nextInput = hostEl?.querySelector<HTMLInputElement>('.tdock-filter-input');
      if (nextInput) {
        nextInput.focus();
        nextInput.setSelectionRange(nextInput.value.length, nextInput.value.length);
      }
    });

    const rtAdapter = runtimes.get(node.id)?.trackAdapter;
    const muteSolo = rtAdapter?.getTrackMuteSolo?.() ?? {
      muted: new Set<string>(),
      soloTrackId: null,
    };

    treeHead.append(treeTitle, filterInput);
    if (muteSolo.muted.size > 0 || muteSolo.soloTrackId) {
      const clearMsBtn = document.createElement('button');
      clearMsBtn.type = 'button';
      clearMsBtn.className = 'tdock-clear-ms';
      clearMsBtn.textContent = '全开';
      clearMsBtn.title = '清除所有静音与独奏';
      clearMsBtn.addEventListener('click', () => {
        rtAdapter?.setTrackMuteSolo?.(new Set(), null);
        if (player && !player.basePreviewMode) rtAdapter?.applyAt(player.displayTime);
        renderDock(node, true);
      });
      treeHead.append(clearMsBtn);
    }

    const treeRows = document.createElement('div');
    treeRows.className = 'tdock-tree-rows';

    leftPane.append(treeHead, treeRows);

    const rightPane = document.createElement('div');
    rightPane.className = 'tdock-lanes-pane';

    lanesInnerEl = document.createElement('div');
    lanesInnerEl.className = 'tdock-lanes-inner';
    lanesInnerEl.style.width = `${timelineWidthPx}px`;

    // Sticky Ruler + Segment Bands
    const rulerWrap = document.createElement('div');
    rulerWrap.className = 'tdock-ruler-wrap';

    const rulerTicks = document.createElement('div');
    rulerTicks.className = 'tdock-ruler-ticks';
    const stepMs = chooseRulerStepMs(durationMs, timelineWidthPx);
    for (let ms = 0; ms <= durationMs; ms += stepMs) {
      const tick = document.createElement('span');
      tick.className = 'tdock-ruler-tick';
      tick.style.left = `${timeToPx(ms).toFixed(1)}px`;
      tick.textContent = formatRulerTick(ms, stepMs);
      rulerTicks.append(tick);
    }

    const segBandRow = document.createElement('div');
    segBandRow.className = 'tdock-segment-bands';
    segments.forEach((seg, idx) => {
      const band = document.createElement('button');
      band.type = 'button';
      band.className = 'tdock-segment-band';
      band.dataset.tone = String(idx % 4);
      const x1 = timeToPx(seg.startMs);
      const x2 = timeToPx(seg.endMs);
      band.style.left = `${x1.toFixed(1)}px`;
      band.style.width = `${Math.max(18, x2 - x1).toFixed(1)}px`;
      band.textContent = seg.label;
      band.title = `${seg.label} (${seg.startMs}–${seg.endMs}ms) · 点击播放该片段`;
      band.addEventListener('click', (ev) => {
        ev.stopPropagation();
        player?.replay(seg.id);
      });
      segBandRow.append(band);
    });

    coverFlagEl = document.createElement('span');
    coverFlagEl.className = 'tdock-cover-flag';
    coverFlagEl.textContent = '⚑';

    rulerWrap.append(rulerTicks, segBandRow, coverFlagEl);

    // Ruler scrub drag
    let scrubbingRuler = false;
    const seekFromPointer = (ev: PointerEvent) => {
      if (!lanesInnerEl) return;
      const rect = lanesInnerEl.getBoundingClientRect();
      const x = ev.clientX - rect.left;
      scheduleScrub(pxToTime(x));
    };
    rulerWrap.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0 || (ev.target as HTMLElement)?.closest('.tdock-segment-band')) return;
      ev.preventDefault();
      scrubbingRuler = true;
      try {
        rulerWrap.setPointerCapture(ev.pointerId);
      } catch {
        /* ignore */
      }
      seekFromPointer(ev);
    });
    rulerWrap.addEventListener('pointermove', (ev) => {
      if (!scrubbingRuler) return;
      seekFromPointer(ev);
    });
    const endRulerScrub = () => {
      if (!scrubbingRuler) return;
      scrubbingRuler = false;
      flushScrub();
    };
    rulerWrap.addEventListener('pointerup', endRulerScrub);
    rulerWrap.addEventListener('pointercancel', endRulerScrub);

    const lanesRows = document.createElement('div');
    lanesRows.className = 'tdock-lanes-rows';

    // Grid vertical guide lines
    const gridBg = document.createElement('div');
    gridBg.className = 'tdock-grid-lines';
    for (let ms = 0; ms <= durationMs; ms += stepMs) {
      const line = document.createElement('span');
      line.className = 'tdock-grid-line';
      line.style.left = `${timeToPx(ms).toFixed(1)}px`;
      gridBg.append(line);
    }
    lanesRows.append(gridBg);

    // Build Grouped Track Rows + Dopesheet Lanes
    const q = filterText.trim().toLowerCase();
    const groups = groupTracksByTarget(tracks).filter((g) => {
      if (!q) return true;
      if (g.label.toLowerCase().includes(q)) return true;
      return g.tracks.some((t) => {
        const meta = PROP_META[t.property];
        return (
          t.id.toLowerCase().includes(q) ||
          t.property.toLowerCase().includes(q) ||
          (meta?.label.toLowerCase().includes(q) ?? false)
        );
      });
    });

    for (const group of groups) {
      const collapsed = collapsedGroups.has(group.groupId);

      // Parent Group Row (Left)
      const gRow = document.createElement('div');
      gRow.className = 'tdock-row tdock-group-row';
      gRow.addEventListener('pointerenter', () => highlightTargetOnCanvas(node.id, group.targetId));
      gRow.addEventListener('pointerleave', clearCanvasHighlight);

      const caret = document.createElement('button');
      caret.type = 'button';
      caret.className = 'tdock-caret';
      caret.textContent = collapsed ? '▸' : '▾';
      caret.setAttribute('aria-expanded', String(!collapsed));
      caret.addEventListener('click', () => {
        if (collapsedGroups.has(group.groupId)) collapsedGroups.delete(group.groupId);
        else collapsedGroups.add(group.groupId);
        renderDock(node, true);
      });

      const gLabel = document.createElement('span');
      gLabel.className = 'tdock-group-label';
      gLabel.textContent = group.label;
      gLabel.title = group.label;

      const gCount = document.createElement('span');
      gCount.className = 'tdock-group-count';
      gCount.textContent = `${group.tracks.length}`;

      gRow.append(caret, gLabel, gCount);
      if (group.targetId) {
        const locateBtn = document.createElement('button');
        locateBtn.type = 'button';
        locateBtn.className = 'tdock-row-op';
        locateBtn.textContent = '⌖';
        locateBtn.title = `在图层树中定位 #${group.targetId}`;
        locateBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          callbacks.onSelectLayerInInspector(node.id, group.targetId!);
          setInspectorOpen(true, 'layers');
        });
        gRow.append(locateBtn);
      }
      treeRows.append(gRow);

      // Parent Summary Lane (Right)
      const gLane = document.createElement('div');
      gLane.className = 'tdock-lane tdock-group-lane';
      const summaryTimes = new Set<number>();
      for (const tr of group.tracks) {
        for (const k of tr.keys) summaryTimes.add(Math.round(k.atMs));
      }
      for (const tMs of summaryTimes) {
        const sumDot = document.createElement('button');
        sumDot.type = 'button';
        sumDot.className = 'tdock-kf tdock-kf-summary';
        sumDot.style.left = `${timeToPx(tMs).toFixed(1)}px`;
        sumDot.title = `${group.label} @ ${tMs}ms（点击跳转）`;
        sumDot.addEventListener('click', () => player?.seek(tMs));
        gLane.append(sumDot);
      }
      lanesRows.append(gLane);

      if (collapsed) continue;

      for (const track of group.tracks) {
        const meta = PROP_META[track.property] ?? { label: track.property, channel: 'transform' };
        const isMuted = muteSolo.muted.has(track.id);
        const isSolo = muteSolo.soloTrackId === track.id;
        const dimmed = isMuted || (muteSolo.soloTrackId !== null && !isSolo);

        // Child Track Row (Left)
        const tRow = document.createElement('div');
        tRow.className = 'tdock-row tdock-track-row';
        tRow.dataset.channel = meta.channel;
        tRow.dataset.dimmed = String(dimmed);
        tRow.addEventListener('pointerenter', () =>
          highlightTargetOnCanvas(node.id, group.targetId)
        );
        tRow.addEventListener('pointerleave', clearCanvasHighlight);

        const dot = document.createElement('span');
        dot.className = 'tdock-channel-dot';
        dot.dataset.channel = meta.channel;

        const propEl = document.createElement('span');
        propEl.className = 'tdock-prop-name';
        propEl.textContent = meta.label;
        propEl.title = `${track.id} (${track.property})`;

        const soloBtn = document.createElement('button');
        soloBtn.type = 'button';
        soloBtn.className = 'tdock-row-op tdock-solo-btn';
        soloBtn.textContent = 'S';
        soloBtn.setAttribute('aria-pressed', String(isSolo));
        soloBtn.title = isSolo ? '退出独奏' : '独奏此轨道（仅预览该轨道）';
        soloBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const nextSolo = isSolo ? null : track.id;
          rtAdapter?.setTrackMuteSolo?.(muteSolo.muted, nextSolo);
          if (player && !player.basePreviewMode) rtAdapter?.applyAt(player.displayTime);
          renderDock(node, true);
        });

        const muteBtn = document.createElement('button');
        muteBtn.type = 'button';
        muteBtn.className = 'tdock-row-op tdock-mute-btn';
        muteBtn.textContent = isMuted ? '○' : '●';
        muteBtn.setAttribute('aria-pressed', String(!isMuted));
        muteBtn.title = isMuted ? '取消静音' : '临时静音此轨道（不改源数据）';
        muteBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const nextMuted = new Set(muteSolo.muted);
          if (nextMuted.has(track.id)) nextMuted.delete(track.id);
          else nextMuted.add(track.id);
          rtAdapter?.setTrackMuteSolo?.(
            nextMuted,
            muteSolo.soloTrackId === track.id ? null : muteSolo.soloTrackId
          );
          if (player && !player.basePreviewMode) rtAdapter?.applyAt(player.displayTime);
          renderDock(node, true);
        });

        tRow.append(dot, propEl, soloBtn, muteBtn);
        treeRows.append(tRow);

        // Child Track Lane (Right)
        const tLane = document.createElement('div');
        tLane.className = 'tdock-lane tdock-track-lane';
        tLane.dataset.channel = meta.channel;
        tLane.dataset.dimmed = String(dimmed);

        if (track.keys.length >= 2) {
          const firstMs = Math.min(...track.keys.map((k) => k.atMs));
          const lastMs = Math.max(...track.keys.map((k) => k.atMs));
          const spanBar = document.createElement('span');
          spanBar.className = 'tdock-track-span';
          spanBar.dataset.channel = meta.channel;
          const x1 = timeToPx(firstMs);
          const x2 = timeToPx(lastMs);
          spanBar.style.left = `${x1.toFixed(1)}px`;
          spanBar.style.width = `${Math.max(4, x2 - x1).toFixed(1)}px`;
          tLane.append(spanBar);
        }

        track.keys.forEach((key, keyIndex) => {
          const kfBtn = document.createElement('button');
          kfBtn.type = 'button';
          kfBtn.className = 'tdock-kf';
          kfBtn.dataset.channel = meta.channel;
          kfBtn.dataset.shape = keyShapeFor(track, key);
          const isSel =
            selectedKey?.nodeId === node.id &&
            selectedKey?.trackId === track.id &&
            selectedKey?.keyIndex === keyIndex;
          kfBtn.dataset.selected = String(isSel);
          kfBtn.style.left = `${timeToPx(key.atMs).toFixed(1)}px`;
          kfBtn.title = `${group.label}.${meta.label} @ ${Math.round(key.atMs)}ms · ${formatKeyValueSummary(track, key.value)}${'ease' in key && key.ease ? ` · ${formatEaseShort(key.ease)}` : ''}（点击选中，左右拖动改时间）`;

          let dragging = false;
          let moved = false;
          let startX = 0;
          let origAtMs = key.atMs;
          let draftAtMs = key.atMs;

          kfBtn.addEventListener('pointerdown', (ev) => {
            if (ev.button !== 0) return;
            ev.stopPropagation();
            selectedKey = { nodeId: node.id, trackId: track.id, keyIndex };
            player?.seek(key.atMs);
            if (node.locked) {
              renderDock(node, true);
              return;
            }
            dragging = true;
            moved = false;
            startX = ev.clientX;
            origAtMs = key.atMs;
            draftAtMs = key.atMs;
            try {
              kfBtn.setPointerCapture(ev.pointerId);
            } catch {
              /* ignore */
            }
          });
          kfBtn.addEventListener('pointermove', (ev) => {
            if (!dragging) return;
            const dx = ev.clientX - startX;
            if (!moved && Math.abs(dx) < 3) return;
            moved = true;
            const rawMs = pxToTime(timeToPx(origAtMs) + dx);
            const frameStep = 1000 / Math.max(1, fps);
            draftAtMs = ev.shiftKey ? Math.round(rawMs / frameStep) * frameStep : Math.round(rawMs);
            draftAtMs = Math.max(0, Math.min(durationMs, Math.round(draftAtMs)));
            kfBtn.style.left = `${timeToPx(draftAtMs).toFixed(1)}px`;
            kfBtn.dataset.dragging = 'true';
            scheduleScrub(draftAtMs);
          });
          const finishDrag = async () => {
            if (!dragging) return;
            dragging = false;
            delete kfBtn.dataset.dragging;
            flushScrub();
            if (!moved || draftAtMs === Math.round(origAtMs)) {
              if (selectedNode()?.id === node.id && currentNode?.id === node.id) {
                renderDock(node, true);
              }
              return;
            }
            const targetAtMs = draftAtMs;
            const sourceAtMs = origAtMs;
            const res = await mutateNodeSpec(
              node.id,
              (liveSpec) => {
                const targetTrack = liveSpec.timeline?.tracks?.find((t) => t.id === track.id);
                if (!targetTrack) return false;
                const liveIdx = locateKeyIndex(targetTrack.keys, sourceAtMs, keyIndex);
                if (liveIdx < 0) return false;
                targetTrack.keys[liveIdx].atMs = targetAtMs;
                targetTrack.keys.sort((a, b) => a.atMs - b.atMs);
                const nextIndex = targetTrack.keys.findIndex(
                  (k) => Math.round(k.atMs) === Math.round(targetAtMs)
                );
                return {
                  selectKey: {
                    nodeId: node.id,
                    trackId: track.id,
                    keyIndex: nextIndex >= 0 ? nextIndex : liveIdx,
                  },
                  seekMs: targetAtMs,
                };
              },
              `已调整关键帧 ${group.label}.${meta.label} 至 ${targetAtMs}ms`
            );
            if (res.ok) {
              callbacks.onSpecMutated(node.id);
              if (selectedNode()?.id === node.id && currentNode?.id === node.id) {
                if (res.selectKey) selectedKey = res.selectKey;
                const fresh = state.doc?.nodes.find((n) => n.id === node.id);
                if (fresh) renderDock(fresh, true);
                if (res.seekMs !== undefined) timelinePlayers.get(node.id)?.seek(res.seekMs);
              }
            } else if (selectedNode()?.id === node.id && currentNode?.id === node.id) {
              const fresh = state.doc?.nodes.find((n) => n.id === node.id) ?? node;
              renderDock(fresh, true);
            }
          };
          kfBtn.addEventListener('pointerup', () => void finishDrag());
          kfBtn.addEventListener('pointercancel', () => {
            dragging = false;
            delete kfBtn.dataset.dragging;
            renderDock(node, true);
          });

          tLane.append(kfBtn);
        });

        lanesRows.append(tLane);
      }
    }

    // Native CSS/SMIL indicator row when present
    if (player && (player.animations.length > 0 || player.smil)) {
      const nRow = document.createElement('div');
      nRow.className = 'tdock-row tdock-native-row';
      nRow.innerHTML = `<span class="tdock-channel-dot" data-channel="native"></span><span class="tdock-prop-name">原生 CSS / SMIL 动画</span><span class="tdock-group-count">只读</span>`;
      treeRows.append(nRow);

      const nLane = document.createElement('div');
      nLane.className = 'tdock-lane tdock-native-lane';
      const barSpan = document.createElement('span');
      barSpan.className = 'tdock-native-bar';
      nLane.append(barSpan);
      lanesRows.append(nLane);
    }

    // Single GPU Playhead Line spanning Ruler + All Lanes
    playheadEl = document.createElement('div');
    playheadEl.className = 'tdock-playhead';
    playheadEl.innerHTML = '<span class="tdock-playhead-head"></span>';
    lanesInnerEl.append(rulerWrap, lanesRows, playheadEl);
    rightPane.append(lanesInnerEl);

    // Sync vertical scrolling between tree and dopesheet
    let syncingScroll = false;
    rightPane.addEventListener('scroll', () => {
      if (syncingScroll) return;
      syncingScroll = true;
      treeRows.scrollTop = rightPane.scrollTop;
      syncingScroll = false;
    });
    treeRows.addEventListener('scroll', () => {
      if (syncingScroll) return;
      syncingScroll = true;
      rightPane.scrollTop = treeRows.scrollTop;
      syncingScroll = false;
    });

    body.append(leftPane, rightPane);
    root.append(body);

    // 3. Selected Keyframe Micro-Inspector Footer (32px, only when a keyframe is selected)
    if (selectedKey && selectedKey.nodeId === node.id) {
      const selTrack = tracks.find((t) => t.id === selectedKey!.trackId);
      const selKey = selTrack?.keys[selectedKey.keyIndex];
      if (selTrack && selKey) {
        const meta = PROP_META[selTrack.property] ?? {
          label: selTrack.property,
          channel: 'transform',
        };
        const foot = document.createElement('div');
        foot.className = 'tdock-kf-footer';

        const info = document.createElement('span');
        info.className = 'tdock-kf-info';
        const targetLabel =
          selTrack.property === 'affineClip' ? selTrack.controlId : selTrack.targetId;
        info.textContent = `${targetLabel} · ${meta.label} · ${formatKeyValueSummary(selTrack, selKey.value)}`;

        const controlsWrap = document.createElement('div');
        controlsWrap.className = 'tdock-kf-controls';

        const msLabel = document.createElement('label');
        msLabel.className = 'tdock-kf-field';
        msLabel.textContent = '时间';
        const msInput = document.createElement('input');
        msInput.type = 'number';
        msInput.min = '0';
        msInput.max = String(Math.round(durationMs));
        msInput.step = '10';
        msInput.value = String(Math.round(selKey.atMs));
        msInput.disabled = Boolean(node.locked);
        const origKeyAtMs = selKey.atMs;
        const origKeyIdx = selectedKey.keyIndex;
        msInput.addEventListener('change', async () => {
          const nextMs = Math.max(0, Math.min(durationMs, Math.round(Number(msInput.value) || 0)));
          const res = await mutateNodeSpec(
            node.id,
            (liveSpec) => {
              const tr = liveSpec.timeline?.tracks?.find((t) => t.id === selTrack.id);
              if (!tr) return false;
              const liveIdx = locateKeyIndex(tr.keys, origKeyAtMs, origKeyIdx);
              if (liveIdx < 0) return false;
              tr.keys[liveIdx].atMs = nextMs;
              tr.keys.sort((a, b) => a.atMs - b.atMs);
              const nextIndex = tr.keys.findIndex((k) => Math.round(k.atMs) === nextMs);
              return {
                selectKey: {
                  nodeId: node.id,
                  trackId: selTrack.id,
                  keyIndex: nextIndex >= 0 ? nextIndex : liveIdx,
                },
                seekMs: nextMs,
              };
            },
            `关键帧已移至 ${nextMs}ms`
          );
          if (res.ok) {
            callbacks.onSpecMutated(node.id);
            if (selectedNode()?.id === node.id && currentNode?.id === node.id) {
              if (res.selectKey) selectedKey = res.selectKey;
              const fresh = state.doc?.nodes.find((n) => n.id === node.id);
              if (fresh) renderDock(fresh, true);
              if (res.seekMs !== undefined) timelinePlayers.get(node.id)?.seek(res.seekMs);
            }
          }
        });
        const msUnit = document.createElement('span');
        msUnit.textContent = 'ms';
        msLabel.append(msInput, msUnit);
        controlsWrap.append(msLabel);

        if (!meta.stepped) {
          const easeLabel = document.createElement('label');
          easeLabel.className = 'tdock-kf-field';
          easeLabel.textContent = '缓动';
          const easeSel = document.createElement('select');
          easeSel.disabled = Boolean(node.locked);
          for (const opt of EASE_OPTIONS) {
            const o = document.createElement('option');
            o.value = opt.value;
            o.textContent = opt.label;
            easeSel.append(o);
          }
          const currentEase = 'ease' in selKey ? selKey.ease : undefined;
          const initialEaseValue = easeToSelectValue(currentEase);
          if (initialEaseValue === 'custom' && currentEase && typeof currentEase === 'object') {
            const customOpt = document.createElement('option');
            customOpt.value = 'custom';
            customOpt.textContent = `自定义 (${formatEaseShort(currentEase)})`;
            easeSel.append(customOpt);
          }
          easeSel.value = initialEaseValue;
          easeSel.addEventListener('change', async () => {
            const nextEase = selectValueToTrackEase(easeSel.value);
            const picked = EASE_OPTIONS.find((o) => o.value === easeSel.value);
            if (!nextEase || !picked) return;
            const res = await mutateNodeSpec(
              node.id,
              (liveSpec) => {
                const tr = liveSpec.timeline?.tracks?.find((t) => t.id === selTrack.id);
                if (!tr) return false;
                const liveIdx = locateKeyIndex(tr.keys, origKeyAtMs, origKeyIdx);
                const targetKey = liveIdx >= 0 ? (tr.keys[liveIdx] as { ease?: TrackEase }) : null;
                if (!targetKey) return false;
                targetKey.ease = nextEase;
                return {
                  selectKey: { nodeId: node.id, trackId: selTrack.id, keyIndex: liveIdx },
                };
              },
              `已更新缓动：${picked.label}`
            );
            if (res.ok) {
              callbacks.onSpecMutated(node.id);
              if (selectedNode()?.id === node.id && currentNode?.id === node.id) {
                if (res.selectKey) selectedKey = res.selectKey;
                const fresh = state.doc?.nodes.find((n) => n.id === node.id);
                if (fresh) renderDock(fresh, true);
              }
            }
          });
          easeLabel.append(easeSel);
          controlsWrap.append(easeLabel);
        }

        const aiBtn = document.createElement('button');
        aiBtn.type = 'button';
        aiBtn.className = 'tdock-ai-btn';
        aiBtn.textContent = '✦ AI 精修此帧';
        aiBtn.addEventListener('click', () => {
          const doc = state.doc;
          if (!doc) return;
          const prompt = buildKeyframeRepairPrompt({
            canvasId: doc.id,
            canvasTitle: doc.title,
            projectKey: projectKey || undefined,
            node,
            track: selTrack,
            keyIndex: selectedKey!.keyIndex,
            atMs: selKey.atMs,
            segmentLabel: player?.segment?.label,
          });
          void navigator.clipboard?.writeText(prompt).catch(() => {});
          flashButtonCopied(aiBtn);
          showToast(
            `已复制 ${targetLabel}.${meta.label} @ ${Math.round(selKey.atMs)}ms 的 V2 AI 精修指令`
          );
        });

        const closeFootBtn = document.createElement('button');
        closeFootBtn.type = 'button';
        closeFootBtn.className = 'tdock-icon-btn';
        closeFootBtn.textContent = '×';
        closeFootBtn.title = '取消选中关键帧';
        closeFootBtn.addEventListener('click', () => {
          selectedKey = null;
          renderDock(node, true);
        });

        controlsWrap.append(aiBtn, closeFootBtn);
        foot.append(info, controlsWrap);
        root.append(foot);
      }
    }

    hostEl.replaceChildren(root);
    syncPlayheadOnly();
  };

  return {
    id: 'svg-timeline-dopesheet',
    label: '多轨时间轴',
    supportsNode(node) {
      if (!node) return false;
      if (node.spec?.timeline?.tracks?.length) return true;
      if (node.spec?.timeline?.segments?.length) return true;
      if (node.capabilities?.hasAnimation || node.capabilities?.hasTracks) return true;
      return Boolean(timelinePlayers.get(node.id)?.available);
    },
    mount(host, node) {
      hostEl = host;
      lastRenderSig = '';
      renderDock(node, true);
    },
    update(node) {
      renderDock(node, false);
    },
    onResize() {
      if (currentNode) renderDock(currentNode, true);
    },
    unmount() {
      unsubscribeFrame(DOCK_SCRUB_TICKER);
      unsubscribePlayer?.();
      unsubscribePlayer = null;
      currentPlayer = undefined;
      currentNode = null;
      clearCanvasHighlight();
      hostEl = null;
      lastRenderSig = '';
      playheadEl = null;
      coverFlagEl = null;
      lanesInnerEl = null;
      playBtn = null;
      readoutEl = null;
    },
  };
}
