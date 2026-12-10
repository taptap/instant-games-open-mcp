import type { SvgArtboardNode, SvgCanvasDocument } from '../model.js';
import type { SvgAssetSpec } from '../controls.js';
import {
  resolveActiveAnimationTimeline,
  type SvgTimelineTrack,
  type SvgTransformPoseTrack,
  type TrackEase,
  type TransformPoseValue,
} from '../tracksContract.js';
import { apiJson, flashButtonCopied, setStatus, showToast } from './api.js';
import { mergeServerCanvasResponse, runSerializedMutation } from './canvasPersistence.js';
import { pushSpecUndo } from './canvasSelection.js';
import { getQaState, queryByOrigId } from './controlsRuntime.js';
import {
  activeAnimations,
  inlineCache,
  projectKey,
  runtimes,
  selectedNode,
  state,
  timelinePlayers,
} from './editorState.js';
import { subscribeFrame, unsubscribeFrame } from './frameTicker.js';
import { openInlineNameEditor, setInspectorOpen } from './inspector.js';
import { renderKeyframeInspectorPanel } from './keyframeInspector.js';
import { createPoseGizmoController } from './poseGizmo.js';
import {
  buildKeyframeRepairPrompt,
  getTimelineReviewClipContext,
  type TimelineReviewTarget,
} from './qaPromptBuilder.js';
import { createTimelineReviewTodo } from './reviewWorkflow.js';
import { formatTrackDeltaTransform, isDegenerateBezierSegment } from '../trackSampler.js';
import {
  applySeamlessLoopToTracks,
  chooseRulerTicks,
  formatEaseShort,
  formatKeyValueSummary,
  formatRulerTick,
  isSteppedProperty,
  keySelectionId,
  sampleValueForTrackAt,
  TRACK_PROP_META,
  tryReverseSelectedKeys,
  tryShiftSelectedKeys,
  tryStretchSelectedKeys,
  type KeySelectionItem,
} from './timelineDockUtils.js';
import { timelineFrame, type NativeTimelinePlayer } from './timelinePlayer.js';
import {
  isWorkbenchDockMaximized,
  toggleWorkbenchDock,
  toggleWorkbenchDockMaximized,
  type WorkbenchDockModule,
} from './workbenchShell.js';

export const PLAYBACK_SPEEDS = [0.25, 0.5, 1, 1.5, 2] as const;
const FPS_PREVIEW_OPTIONS: ReadonlyArray<{ value: string; label: string; fps: number | null }> = [
  { value: 'native', label: '原速', fps: null },
  { value: '30', label: '30fps', fps: 30 },
  { value: '15', label: '15fps', fps: 15 },
  { value: '12', label: '12fps', fps: 12 },
];
const CHANNEL_FILTERS: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'transform', label: '变换' },
  { id: 'appearance', label: '外观' },
  { id: 'paint', label: '色彩' },
  { id: 'clipMask', label: '裁切' },
];
const AI_INTENT_PRESETS: ReadonlyArray<{ id: string; label: string; text: string }> = [
  { id: 'overshoot', label: '补过冲回弹', text: '给这段动作补一点预备与过冲回弹曲线，更有弹性' },
  { id: 'secondary', label: '补次级随动', text: '补一点配件/子部件的延迟随动，减少僵硬感' },
  { id: 'timing', label: '调顺滑节奏', text: '优化这段关键帧的时间分布与缓动节奏，让起止更自然' },
  { id: 'fx-swap', label: '加切帧/发光', text: '在发力峰值附近配合现有图层补强闪光或切帧表现' },
];

const DOCK_SCRUB_TICKER = 'timeline-dock-scrub';
const DOCK_LEFT_WIDTH_KEY = 'maker.svgEditor.dockLeftWidth.v1';
const DOCK_INSP_WIDTH_KEY = 'maker.svgEditor.dockInspWidth.v1';
const MIN_LEFT_COL_W = 180;
const MAX_LEFT_COL_W = 380;
const DEFAULT_LEFT_COL_W = 232;
const MIN_INSP_DRAWER_W = 244;
const MAX_INSP_DRAWER_W = 400;
const DEFAULT_INSP_DRAWER_W = 284;

function loadClampedWidth(key: string, min: number, max: number, fallback: number): number {
  try {
    const raw = typeof localStorage !== 'undefined' ? Number(localStorage.getItem(key)) : NaN;
    if (Number.isFinite(raw) && raw >= min && raw <= max) return Math.round(raw);
  } catch {
    /* ignore */
  }
  return fallback;
}

function saveWidth(key: string, value: number) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, String(Math.round(value)));
  } catch {
    /* ignore */
  }
}

function makeDockIcon(body: string, size = 13): string {
  return `<svg class="tdock-svg-ico" width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

const TDOCK_ICONS = {
  play: makeDockIcon('<polygon points="4.5,3 13,8 4.5,13" fill="currentColor" stroke="none"/>', 12),
  pause: makeDockIcon(
    '<rect x="4" y="3" width="2.8" height="10" rx="0.8" fill="currentColor" stroke="none"/><rect x="9.2" y="3" width="2.8" height="10" rx="0.8" fill="currentColor" stroke="none"/>',
    12
  ),
  replay: makeDockIcon('<path d="M3.5 8a4.5 4.5 0 1 0 1.2-3.1"/><path d="M3.5 2.6v2.7h2.7"/>', 13),
  prevKey: makeDockIcon(
    '<path d="M4.2 4.5 1.8 8l2.4 3.5"/><polygon points="10.2,4.2 13.8,8 10.2,11.8 6.6,8" fill="currentColor" stroke="none"/>',
    13
  ),
  prevFrame: makeDockIcon(
    '<path d="M4.5 4v8"/><polygon points="12,4 6.5,8 12,12" fill="currentColor" stroke="none"/>',
    12
  ),
  nextFrame: makeDockIcon(
    '<path d="M11.5 4v8"/><polygon points="4,4 9.5,8 4,12" fill="currentColor" stroke="none"/>',
    12
  ),
  nextKey: makeDockIcon(
    '<polygon points="5.8,4.2 9.4,8 5.8,11.8 2.2,8" fill="currentColor" stroke="none"/><path d="M11.8 4.5 14.2 8l-2.4 3.5"/>',
    13
  ),
  addKey: makeDockIcon(
    '<polygon points="6.5,3.5 10,7 6.5,10.5 3,7"/><path d="M11.8 9v4M9.8 11h4"/>',
    13
  ),
  loop: makeDockIcon(
    '<path d="M3.2 8c0-1.6 1.2-2.6 2.6-2.6 1.6 0 2.6 2.6 4.4 2.6 1.4 0 2.6-1 2.6-2.6S11.6 2.8 10.2 2.8C8.4 2.8 7.4 5.4 5.8 5.4 4.4 5.4 3.2 6.4 3.2 8Z" transform="translate(0 2.5)"/>',
    13
  ),
  ghost: makeDockIcon(
    '<rect x="2.5" y="4.5" width="7" height="7" rx="1.5" opacity="0.5"/><rect x="6.5" y="4.5" width="7" height="7" rx="1.5"/>',
    13
  ),
  flag: makeDockIcon('<path d="M4 2.5v11"/><path d="M4 3.2h7.5l-1.7 2.8 1.7 2.8H4"/>', 12),
  zoomOut: makeDockIcon('<path d="M3.5 8h9"/>', 12),
  zoomIn: makeDockIcon('<path d="M8 3.5v9M3.5 8h9"/>', 12),
  maximize: makeDockIcon('<path d="M9.5 3H13v3.5M6.5 13H3V9.5M13 3 9.2 6.8M3 13l3.8-3.8"/>', 12),
  restore: makeDockIcon('<path d="M10 6h3V3M6 10H3v3M13 3 9.8 6.2M3 13l3.2-3.2"/>', 12),
  chevronDown: makeDockIcon('<path d="M4 6.2 8 10.2l4-4"/>', 12),
  target: makeDockIcon(
    '<circle cx="8" cy="8" r="4.5"/><circle cx="8" cy="8" r="1.4" fill="currentColor" stroke="none"/><path d="M8 1.8v1.7M8 12.5v1.7M1.8 8h1.7M12.5 8h1.7"/>',
    13
  ),
  chanAll: makeDockIcon(
    '<rect x="2.5" y="2.5" width="4.2" height="4.2" rx="1"/><rect x="9.3" y="2.5" width="4.2" height="4.2" rx="1"/><rect x="2.5" y="9.3" width="4.2" height="4.2" rx="1"/><rect x="9.3" y="9.3" width="4.2" height="4.2" rx="1"/>',
    12
  ),
  chanTransform: makeDockIcon(
    '<path d="M8 2.2v11.6M2.2 8h11.6M6 4.2 8 2.2l2 2M6 11.8 8 13.8l2-2M4.2 6 2.2 8l2 2M11.8 6 13.8 8l-2 2"/>',
    12
  ),
  chanAppearance: makeDockIcon(
    '<path d="M2 8s2.2-4 6-4 6 4 6 4-2.2 4-6 4-6-4-6-4Z"/><circle cx="8" cy="8" r="1.8"/>',
    12
  ),
  chanPaint: makeDockIcon('<path d="M8 2.4S4 6.8 4 9.6a4 4 0 0 0 8 0C12 6.8 8 2.4 8 2.4Z"/>', 12),
  chanClip: makeDockIcon('<path d="M5 2.5v8.5h8.5"/><path d="M2.5 5H11v8.5"/>', 12),
  overview: makeDockIcon('<polygon points="8,2.5 13.5,8 8,13.5 2.5,8"/>', 11),
  segLoop: makeDockIcon(
    '<path d="M3 7.5A4.2 4.2 0 0 1 11.2 6M13 8.5A4.2 4.2 0 0 1 4.8 10"/><path d="M9.6 6h2.2V3.8M6.4 10H4.2v2.2"/>',
    10
  ),
  segChain: makeDockIcon('<path d="M3 8h9.5M9.5 4.8 12.8 8l-3.3 3.2"/>', 10),
  eyeOn: makeDockIcon(
    '<path d="M2 8s2.2-3.6 6-3.6S14 8 14 8s-2.2 3.6-6 3.6S2 8 2 8Z"/><circle cx="8" cy="8" r="1.6" fill="currentColor" stroke="none"/>',
    12
  ),
  eyeOff: makeDockIcon(
    '<path d="M2.5 2.5 13.5 13.5M6.2 4.8A6.5 6.5 0 0 1 8 4.5c3.6 0 5.8 3.5 5.8 3.5a9.4 9.4 0 0 1-1.9 2.2M4.3 6A9.4 9.4 0 0 0 2.2 8s2.2 3.5 5.8 3.5c.8 0 1.5-.2 2.2-.4"/>',
    12
  ),
  plusKey: makeDockIcon('<path d="M8 3.2v9.6M3.2 8h9.6"/>', 11),
};

const CHANNEL_FILTER_ICONS: Record<string, string> = {
  all: TDOCK_ICONS.chanAll,
  transform: TDOCK_ICONS.chanTransform,
  appearance: TDOCK_ICONS.chanAppearance,
  paint: TDOCK_ICONS.chanPaint,
  clipMask: TDOCK_ICONS.chanClip,
};

interface TrackGroup {
  groupId: string;
  label: string;
  targetId?: string;
  tracks: SvgTimelineTrack[];
}

interface CopiedKeyPayload {
  trackId: string;
  offsetMs: number;
  value: unknown;
  ease?: TrackEase;
}

export interface TimelineDockShortcutBridge {
  jumpKeyframe: (dir: -1 | 1) => boolean;
  deleteSelectedKeys: () => boolean;
  copySelectedKeys: () => boolean;
  pasteCopiedKeys: () => boolean;
  hasActiveKeySelection: () => boolean;
}

let activeShortcutBridge: TimelineDockShortcutBridge | null = null;

export function getTimelineDockShortcutBridge(): TimelineDockShortcutBridge | null {
  return activeShortcutBridge;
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
  if (isSteppedProperty(track.property)) return 'step';
  const ease = 'ease' in key ? key.ease : undefined;
  if (ease === 'hold') return 'step';
  if (!ease || ease === 'linear') return 'linear';
  return 'ease';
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
  nextSelection?: KeySelectionItem[];
  seekMs?: number;
}

function getEditableTracks(
  spec: SvgAssetSpec | undefined,
  nodeId: string,
  ensure = false
): SvgTimelineTrack[] | undefined {
  const resolved = resolveActiveAnimationTimeline(spec, activeAnimations.get(nodeId) ?? null);
  if (resolved.activeClip?.segmentId && resolved.activeClip.tracks === undefined) {
    return spec?.timeline?.tracks;
  }
  if (resolved.isMultiClip && resolved.activeClip) {
    if (ensure && !resolved.activeClip.tracks) resolved.activeClip.tracks = [];
    return resolved.activeClip.tracks;
  }
  return spec?.timeline?.tracks;
}

export async function mutateNodeSpec(
  nodeId: string,
  mutator: (
    liveSpec: SvgAssetSpec
  ) => { nextSelection?: KeySelectionItem[]; seekMs?: number } | false,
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
      if (!liveNode || liveNode.locked || !liveNode.spec?.timeline) return;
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
        nextSelection: mutation.nextSelection,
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
        const prevPlayTime = timelinePlayers.get(nodeId)?.displayTime;
        mergeServerCanvasResponse(payload.canvas, { updatedNodeIds: [nodeId] });
        inlineCache.delete(nodeId);
        onAfterCommit(nodeId);
        if (prevPlayTime !== undefined && Number.isFinite(prevPlayTime)) {
          timelinePlayers.get(nodeId)?.seek(prevPlayTime);
        }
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
  let channelFilter = 'all';
  let onlySelectedLayer = false;
  let autoKey = true;
  let ghosting = false;
  const collapsedGroups = new Set<string>();
  let selectedKeys: KeySelectionItem[] = [];
  let selectedKeysNodeId: string | null = null;
  let activeTrackId: string | null = null;
  let copiedKeys: CopiedKeyPayload[] = [];
  let highlightedEl: Element | null = null;
  let activeTodoPopover: HTMLElement | null = null;
  let cleanupTodoListeners: (() => void) | null = null;

  const gizmo = createPoseGizmoController();

  let playBtn: HTMLButtonElement | null = null;
  let loopPlayBtn: HTMLButtonElement | null = null;
  let speedBtns: HTMLButtonElement[] = [];
  let segmentBands = new Map<string, HTMLElement>();
  let activeSegmentBand: HTMLElement | undefined;
  let readoutEl: HTMLOutputElement | null = null;
  let clearCoverBtn: HTMLButtonElement | null = null;
  let playheadEl: HTMLElement | null = null;
  let playheadHeadEl: HTMLElement | null = null;
  let coverFlagEl: HTMLElement | null = null;
  let lanesInnerEl: HTMLElement | null = null;
  let rightPaneEl: HTMLElement | null = null;
  let dragBadgeEl: HTMLElement | null = null;
  let timelineWidthPx = 640;
  let lastDurationMs = 1000;
  let lastRenderSig = '';
  let pendingScrubMs: number | null = null;
  let savedScrollLeft = 0;
  let savedScrollTop = 0;
  let lastDesiredPlayheadMs: number | null = null;
  let leftColWidthPx = loadClampedWidth(
    DOCK_LEFT_WIDTH_KEY,
    MIN_LEFT_COL_W,
    MAX_LEFT_COL_W,
    DEFAULT_LEFT_COL_W
  );
  let inspDrawerWidthPx = loadClampedWidth(
    DOCK_INSP_WIDTH_KEY,
    MIN_INSP_DRAWER_W,
    MAX_INSP_DRAWER_W,
    DEFAULT_INSP_DRAWER_W
  );

  const LANE_PAD_X = 18;
  const LANE_PAD_RIGHT = 42;

  const closeTodoPopover = () => {
    cleanupTodoListeners?.();
    cleanupTodoListeners = null;
    if (activeTodoPopover) {
      activeTodoPopover.remove();
      activeTodoPopover = null;
    }
  };

  const restoreConfirmedDom = (nodeId: string) => {
    const rt = runtimes.get(nodeId)?.trackAdapter;
    const pl = timelinePlayers.get(nodeId);
    rt?.invalidateCache();
    if (pl && !pl.basePreviewMode) {
      rt?.applyAt(pl.displayTime);
    }
  };

  const previewKeyValueOnDom = (node: SvgArtboardNode, trackId: string, nextVal: unknown) => {
    const rt = runtimes.get(node.id);
    if (!rt) return;
    const track = getEditableTracks(node.spec, node.id)?.find((t) => t.id === trackId);
    if (!track || track.property === 'affineClip') return;
    const targetEl = queryByOrigId(rt.svg, track.targetId);
    if (!targetEl) return;
    const style = (targetEl as SVGElement).style;
    if (track.property === 'pose' && nextVal && typeof nextVal === 'object') {
      const pivot: [number, number] =
        Array.isArray(track.pivot) && track.pivot.length === 2
          ? [track.pivot[0], track.pivot[1]]
          : (() => {
              const raw = targetEl.getAttribute('data-pivot');
              if (raw) {
                const nums = raw
                  .trim()
                  .split(/[\s,]+/)
                  .map(Number);
                if (nums.length >= 2 && Number.isFinite(nums[0]) && Number.isFinite(nums[1])) {
                  return [nums[0], nums[1]];
                }
              }
              return [0, 0];
            })();
      const baseT = rt.trackAdapter?.getBaseTransform?.(track.targetId) ?? '';
      const delta = formatTrackDeltaTransform(nextVal as TransformPoseValue, pivot);
      const combined = [baseT, delta].filter(Boolean).join(' ');
      if (combined) targetEl.setAttribute('transform', combined);
      else targetEl.removeAttribute('transform');
    } else if (track.property === 'opacity' && typeof nextVal === 'number') {
      const clamped = Math.max(0, Math.min(1, nextVal)).toFixed(4);
      if (style) style.opacity = clamped;
      else targetEl.setAttribute('opacity', clamped);
    } else if (track.property === 'strokeProgress' && typeof nextVal === 'number') {
      const p = Math.max(0, Math.min(1, nextVal));
      targetEl.setAttribute('pathLength', '1');
      targetEl.setAttribute('stroke-dasharray', '1 1');
      targetEl.setAttribute('stroke-dashoffset', (1 - p).toFixed(4));
    } else if (track.property === 'fill' && typeof nextVal === 'string') {
      targetEl.setAttribute('fill', nextVal);
    } else if (track.property === 'stroke' && typeof nextVal === 'string') {
      targetEl.setAttribute('stroke', nextVal);
    } else if (track.property === 'glowIntensity' && typeof nextVal === 'number') {
      const glowEl = queryByOrigId(rt.svg, track.glowLayerId);
      if (glowEl) {
        const clamped = Math.max(0, Math.min(1, nextVal)).toFixed(4);
        if ((glowEl as SVGElement).style) (glowEl as SVGElement).style.opacity = clamped;
        else glowEl.setAttribute('opacity', clamped);
      }
    }
    rt.trackAdapter?.invalidateCache();
  };

  const snapshotSelectionWithTimes = (
    tracks: readonly SvgTimelineTrack[],
    selection: readonly KeySelectionItem[]
  ): Array<{ trackId: string; keyIndex: number; atMs: number }> => {
    const out: Array<{ trackId: string; keyIndex: number; atMs: number }> = [];
    for (const s of selection) {
      const tr = tracks.find((t) => t.id === s.trackId);
      const k = tr?.keys[s.keyIndex];
      if (tr && k) out.push({ trackId: s.trackId, keyIndex: s.keyIndex, atMs: k.atMs });
    }
    return out;
  };

  const resolveSnapshotSelection = (
    liveTracks: readonly SvgTimelineTrack[],
    snap: ReadonlyArray<{ trackId: string; keyIndex: number; atMs: number }>
  ): KeySelectionItem[] => {
    const out: KeySelectionItem[] = [];
    const seen = new Set<string>();
    for (const item of snap) {
      const tr = liveTracks.find((t) => t.id === item.trackId);
      if (!tr) continue;
      const idx = locateKeyIndex(tr.keys, item.atMs, item.keyIndex);
      if (idx < 0) continue;
      const keyId = keySelectionId(tr.id, idx);
      if (seen.has(keyId)) continue;
      seen.add(keyId);
      out.push({ trackId: tr.id, keyIndex: idx });
    }
    return out;
  };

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

  const timeToPx = (ms: number): number => {
    const dur = Math.max(1, lastDurationMs);
    const usable = Math.max(1, timelineWidthPx - LANE_PAD_X - LANE_PAD_RIGHT);
    return LANE_PAD_X + Math.max(0, Math.min(usable, (ms / dur) * usable));
  };

  const pxToTime = (px: number): number => {
    const dur = Math.max(1, lastDurationMs);
    const usable = Math.max(1, timelineWidthPx - LANE_PAD_X - LANE_PAD_RIGHT);
    return Math.max(0, Math.min(dur, ((px - LANE_PAD_X) / usable) * dur));
  };

  const showDragBadge = (xPx: number, text: string) => {
    if (!dragBadgeEl) return;
    dragBadgeEl.textContent = text;
    dragBadgeEl.style.transform = `translate3d(${xPx.toFixed(1)}px, 0, 0)`;
    dragBadgeEl.hidden = false;
  };
  const hideDragBadge = () => {
    if (dragBadgeEl) dragBadgeEl.hidden = true;
  };

  const resolveActivePoseTrack = (
    node: SvgArtboardNode
  ): { track: SvgTransformPoseTrack | null; keyIndex: number | null } => {
    const tracks = getEditableTracks(node.spec, node.id) ?? [];
    if (selectedKeysNodeId === node.id && selectedKeys.length > 0) {
      const primary = selectedKeys[0];
      const tr = tracks.find((t) => t.id === primary.trackId);
      if (tr && tr.property === 'pose') return { track: tr, keyIndex: primary.keyIndex };
    }
    if (activeTrackId) {
      const tr = tracks.find((t) => t.id === activeTrackId);
      if (tr && tr.property === 'pose') return { track: tr, keyIndex: null };
    }
    return { track: null, keyIndex: null };
  };

  const syncPoseGizmo = (node: SvgArtboardNode | null) => {
    if (!node || !hostEl) {
      gizmo.unmount();
      return;
    }
    const player = timelinePlayers.get(node.id);
    if (player?.basePreviewMode) {
      gizmo.unmount();
      return;
    }
    const { track, keyIndex } = resolveActivePoseTrack(node);
    if (!track) {
      gizmo.unmount();
      return;
    }
    gizmo.sync({
      node,
      track,
      activeKeyIndex: keyIndex,
      playheadMs: player?.displayTime ?? 0,
      autoKey,
      ghosting,
      locked: Boolean(node.locked),
      onSelectKeyAt: (trackId, idx) => {
        selectedKeysNodeId = node.id;
        selectedKeys = [{ trackId, keyIndex: idx }];
        activeTrackId = trackId;
        const fresh = state.doc?.nodes.find((n) => n.id === node.id) ?? node;
        const k = getEditableTracks(fresh.spec, fresh.id)?.find((t) => t.id === trackId)?.keys[idx];
        if (k) timelinePlayers.get(node.id)?.seek(k.atMs);
        renderDock(fresh, true);
      },
      onLivePosePreview: (_trackId, _pose) => {
        // Live DOM transform applied at 60fps inside poseGizmo
      },
      onCommitPose: (trackId, targetAtMs, pose, insertNew) => {
        void commitPoseFromGizmo(node.id, trackId, targetAtMs, pose, insertNew);
      },
    });
  };

  const applyPostMutation = (nodeId: string, res: SpecMutationResult) => {
    if (!res.ok) return;
    callbacks.onSpecMutated(nodeId);
    if (selectedNode()?.id === nodeId && currentNode?.id === nodeId) {
      if (res.nextSelection) {
        selectedKeysNodeId = nodeId;
        selectedKeys = res.nextSelection;
        if (res.nextSelection[0]) activeTrackId = res.nextSelection[0].trackId;
      }
      const fresh = state.doc?.nodes.find((n) => n.id === nodeId);
      if (fresh) renderDock(fresh, true);
      if (res.seekMs !== undefined) timelinePlayers.get(nodeId)?.seek(res.seekMs);
    }
  };

  const commitPoseFromGizmo = async (
    nodeId: string,
    trackId: string,
    targetAtMs: number,
    pose: TransformPoseValue,
    insertNew: boolean
  ) => {
    const res = await mutateNodeSpec(
      nodeId,
      (liveSpec) => {
        const tr = getEditableTracks(liveSpec, nodeId)?.find((t) => t.id === trackId);
        if (!tr || tr.property !== 'pose') return false;
        const existingIdx = tr.keys.findIndex((k) => Math.abs(k.atMs - targetAtMs) <= 8);
        if (existingIdx >= 0 && !insertNew) {
          tr.keys[existingIdx].value = pose;
          return {
            nextSelection: [{ trackId, keyIndex: existingIdx }],
            seekMs: tr.keys[existingIdx].atMs,
          };
        }
        tr.keys.push({ atMs: Math.round(targetAtMs), value: pose });
        tr.keys.sort((a, b) => a.atMs - b.atMs);
        const nextIdx = tr.keys.findIndex((k) => Math.round(k.atMs) === Math.round(targetAtMs));
        return {
          nextSelection: [{ trackId, keyIndex: Math.max(0, nextIdx) }],
          seekMs: Math.round(targetAtMs),
        };
      },
      insertNew
        ? `已自动插入关键帧 @ ${Math.round(targetAtMs)}ms`
        : `已更新位姿关键帧 @ ${Math.round(targetAtMs)}ms`
    );
    applyPostMutation(nodeId, res);
  };

  const addKeyframeAtPlayhead = async (node: SvgArtboardNode, explicitTrackId?: string) => {
    const tracks = getEditableTracks(node.spec, node.id) ?? [];
    const targetTrackId =
      explicitTrackId ?? activeTrackId ?? selectedKeys[0]?.trackId ?? tracks[0]?.id;
    if (!targetTrackId) return;
    const atMs = Math.max(0, Math.min(lastDurationMs, Math.round(currentPlayer?.displayTime ?? 0)));
    const res = await mutateNodeSpec(
      node.id,
      (liveSpec) => {
        const tr = getEditableTracks(liveSpec, node.id)?.find((t) => t.id === targetTrackId);
        if (!tr) return false;
        const sampledVal = structuredClone(sampleValueForTrackAt(tr, atMs));
        const existingIdx = tr.keys.findIndex((k) => Math.abs(k.atMs - atMs) <= 2);
        if (existingIdx >= 0) {
          (tr.keys[existingIdx] as { value: unknown }).value = sampledVal;
          return { nextSelection: [{ trackId: tr.id, keyIndex: existingIdx }], seekMs: atMs };
        }
        tr.keys.push({ atMs, value: sampledVal } as never);
        tr.keys.sort((a, b) => a.atMs - b.atMs);
        const nextIdx = tr.keys.findIndex((k) => Math.round(k.atMs) === atMs);
        return {
          nextSelection: [{ trackId: tr.id, keyIndex: Math.max(0, nextIdx) }],
          seekMs: atMs,
        };
      },
      `已插入关键帧 @ ${atMs}ms`
    );
    applyPostMutation(node.id, res);
  };

  const deleteCurrentSelection = async (node: SvgArtboardNode): Promise<boolean> => {
    if (node.locked || selectedKeysNodeId !== node.id || !selectedKeys.length) return false;
    const snap = selectedKeys.map((s) => {
      const tr = getEditableTracks(node.spec, node.id)?.find((t) => t.id === s.trackId);
      return { trackId: s.trackId, keyIndex: s.keyIndex, atMs: tr?.keys[s.keyIndex]?.atMs ?? 0 };
    });
    const res = await mutateNodeSpec(
      node.id,
      (liveSpec) => {
        const tracks = getEditableTracks(liveSpec, node.id);
        if (!tracks) return false;
        let removed = 0;
        const byTrack = new Map<string, number[]>();
        for (const item of snap) {
          const arr = byTrack.get(item.trackId) ?? [];
          arr.push(item.atMs);
          byTrack.set(item.trackId, arr);
        }
        for (const [tid, times] of byTrack) {
          const tr = tracks.find((t) => t.id === tid);
          if (!tr) continue;
          for (const ms of times) {
            if (tr.keys.length <= 1) break;
            const idx = tr.keys.findIndex((k) => Math.round(k.atMs) === Math.round(ms));
            if (idx >= 0) {
              tr.keys.splice(idx, 1);
              removed += 1;
            }
          }
        }
        if (removed === 0) return false;
        return { nextSelection: [] };
      },
      '已删除选中的关键帧'
    );
    if (res.ok) {
      applyPostMutation(node.id, res);
      return true;
    }
    return false;
  };

  const copyCurrentSelection = (node: SvgArtboardNode): boolean => {
    if (selectedKeysNodeId !== node.id || !selectedKeys.length) return false;
    const tracks = getEditableTracks(node.spec, node.id) ?? [];
    const raw: Array<{ trackId: string; atMs: number; value: unknown; ease?: TrackEase }> = [];
    for (const s of selectedKeys) {
      const tr = tracks.find((t) => t.id === s.trackId);
      const k = tr?.keys[s.keyIndex];
      if (!tr || !k) continue;
      raw.push({
        trackId: tr.id,
        atMs: k.atMs,
        value: structuredClone(k.value),
        ease: 'ease' in k ? structuredClone(k.ease) : undefined,
      });
    }
    if (!raw.length) return false;
    const baseMs = Math.min(...raw.map((r) => r.atMs));
    copiedKeys = raw.map((r) => ({
      trackId: r.trackId,
      offsetMs: r.atMs - baseMs,
      value: r.value,
      ease: r.ease,
    }));
    showToast(`已复制 ${copiedKeys.length} 个关键帧（移动播放头后按 Ctrl+V 粘贴）`);
    return true;
  };

  const pasteCopiedKeysAtPlayhead = async (node: SvgArtboardNode): Promise<boolean> => {
    if (node.locked || !copiedKeys.length) return false;
    const requestedBaseMs = Math.max(0, Math.round(currentPlayer?.displayTime ?? 0));
    const snapshot = structuredClone(copiedKeys);
    const maxOffset = Math.max(0, ...snapshot.map((item) => item.offsetMs));
    if (maxOffset > lastDurationMs) {
      showToast('复制区间的跨度超过当前动画总时长，无法粘贴', 'error');
      return false;
    }
    const baseMs = Math.max(0, Math.min(Math.round(lastDurationMs - maxOffset), requestedBaseMs));
    let conflictMsg: string | null = null;
    const res = await mutateNodeSpec(
      node.id,
      (liveSpec) => {
        const tracks = getEditableTracks(liveSpec, node.id);
        if (!tracks) return false;
        const durationCap = Math.max(100, liveSpec.timeline?.durationMs ?? lastDurationMs);
        if (maxOffset > durationCap) {
          conflictMsg = '复制区间的跨度超过当前动画总时长，无法粘贴';
          return false;
        }
        const safeBase = Math.max(
          0,
          Math.min(Math.round(durationCap - maxOffset), requestedBaseMs)
        );
        const pendingByTrack = new Map<string, Set<number>>();
        for (const item of snapshot) {
          const tr = tracks.find((t) => t.id === item.trackId);
          if (!tr) continue;
          const atMs = Math.round(safeBase + item.offsetMs);
          if (atMs < 0 || atMs > durationCap) {
            conflictMsg = '粘贴位置超出时间轴范围，已取消以防吞帧';
            return false;
          }
          const seen = pendingByTrack.get(tr.id) ?? new Set<number>();
          if (seen.has(atMs) || tr.keys.some((k) => Math.round(k.atMs) === atMs)) {
            conflictMsg = `目标时刻 ${atMs}ms 已有关键帧，请移到空白时刻后再粘贴`;
            return false;
          }
          seen.add(atMs);
          pendingByTrack.set(tr.id, seen);
        }
        const nextSel: KeySelectionItem[] = [];
        const insertedTargets: Array<{ trackId: string; atMs: number }> = [];
        for (const item of snapshot) {
          const tr = tracks.find((t) => t.id === item.trackId);
          if (!tr) continue;
          const atMs = Math.round(safeBase + item.offsetMs);
          const newKey: Record<string, unknown> = { atMs, value: item.value };
          if (!isSteppedProperty(tr.property) && item.ease !== undefined) {
            newKey.ease = item.ease;
          }
          tr.keys.push(newKey as never);
          insertedTargets.push({ trackId: tr.id, atMs });
        }
        for (const tid of pendingByTrack.keys()) {
          const tr = tracks.find((t) => t.id === tid);
          tr?.keys.sort((a, b) => a.atMs - b.atMs);
        }
        for (const ins of insertedTargets) {
          const tr = tracks.find((t) => t.id === ins.trackId);
          const idx = tr?.keys.findIndex((k) => Math.round(k.atMs) === ins.atMs) ?? -1;
          if (idx >= 0) nextSel.push({ trackId: ins.trackId, keyIndex: idx });
        }
        return nextSel.length ? { nextSelection: nextSel, seekMs: safeBase } : false;
      },
      `已在 ${baseMs}ms 粘贴 ${snapshot.length} 个关键帧`
    );
    if (conflictMsg) {
      showToast(conflictMsg, 'error');
      return false;
    }
    if (res.ok) {
      applyPostMutation(node.id, res);
      return true;
    }
    return false;
  };

  const jumpKeyframe = (dir: -1 | 1): boolean => {
    if (!currentNode || !currentPlayer) return false;
    const tracks = getEditableTracks(currentNode.spec, currentNode.id) ?? [];
    const allTimes = Array.from(
      new Set(tracks.flatMap((t) => t.keys.map((k) => Math.round(k.atMs))))
    ).sort((a, b) => a - b);
    if (!allTimes.length) return false;
    const cur = Math.round(currentPlayer.displayTime);
    const target =
      dir > 0
        ? (allTimes.find((t) => t > cur + 1) ?? allTimes[allTimes.length - 1])
        : ([...allTimes].reverse().find((t) => t < cur - 1) ?? allTimes[0]);
    currentPlayer.seek(target);
    return true;
  };

  const openAiTodoPopover = (node: SvgArtboardNode, anchorEl: HTMLElement) => {
    closeTodoPopover();
    const tracks = getEditableTracks(node.spec, node.id) ?? [];
    const clipContext = getTimelineReviewClipContext(node, activeAnimations.get(node.id));
    const segment = currentPlayer?.segment;
    const selItems = selectedKeysNodeId === node.id ? selectedKeys : [];
    const trackIds = Array.from(
      new Set(
        selItems.length
          ? selItems.map((s) => s.trackId)
          : activeTrackId
            ? [activeTrackId]
            : tracks[0]
              ? [tracks[0].id]
              : []
      )
    );
    const times = selItems
      .map((s) => tracks.find((t) => t.id === s.trackId)?.keys[s.keyIndex]?.atMs)
      .filter((v): v is number => typeof v === 'number');
    const uniqTimes = Array.from(new Set(times.map((v) => Math.round(v)))).sort((a, b) => a - b);
    const isRange = uniqTimes.length >= 2;
    const singleAtMs =
      uniqTimes.length === 1 ? uniqTimes[0] : Math.round(currentPlayer?.displayTime ?? 0);
    const rangeMs: [number, number] | undefined = isRange
      ? [uniqTimes[0], uniqTimes[uniqTimes.length - 1]]
      : undefined;

    const pop = document.createElement('div');
    pop.className = 'tdock-ai-popover';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', '创建 AI 动效微调待办');

    const head = document.createElement('div');
    head.className = 'tdock-ai-pop-head';
    const title = document.createElement('strong');
    title.textContent = isRange
      ? `✦ AI 精修区间 · ${rangeMs![0]}–${rangeMs![1]}ms`
      : `✦ AI 精修此帧 · ${singleAtMs}ms`;
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'tdock-mini-btn';
    close.textContent = '×';
    close.addEventListener('click', closeTodoPopover);
    head.append(title, close);

    const sub = document.createElement('p');
    sub.className = 'tdock-ai-pop-sub';
    sub.textContent =
      '已锁定仅改轨道参数（绝不重画底稿 SVG）。加入待办后直接跟 AI 说「按画布待办修改」即可。';

    const chips = document.createElement('div');
    chips.className = 'tdock-ai-pop-chips';
    let pickedIntent = 'timing';

    const textarea = document.createElement('textarea');
    textarea.className = 'tdock-ai-pop-input';
    textarea.rows = 2;
    textarea.placeholder = '输入想改成的手感，例如：起手更快、落点带轻微回弹…';

    for (const p of AI_INTENT_PRESETS) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'tdock-chip-btn';
      chip.textContent = p.label;
      chip.addEventListener('click', () => {
        pickedIntent = p.id;
        textarea.value = p.text;
        textarea.focus();
      });
      chips.append(chip);
    }

    const actions = document.createElement('div');
    actions.className = 'tdock-ai-pop-actions';

    const saveTodoBtn = document.createElement('button');
    saveTodoBtn.type = 'button';
    saveTodoBtn.className = 'tdock-ai-btn';
    saveTodoBtn.textContent = '加入画布待办（免复制）';
    saveTodoBtn.addEventListener('click', async () => {
      saveTodoBtn.disabled = true;
      const timelineTarget: TimelineReviewTarget = {
        trackIds,
        ...(rangeMs ? { rangeMs } : { atMs: singleAtMs }),
        ...(segment ? { segmentId: segment.id } : {}),
        ...clipContext,
        intent: pickedIntent,
      };
      const created = await createTimelineReviewTodo({
        nodeId: node.id,
        comment:
          textarea.value.trim() ||
          (isRange
            ? `优化 ${rangeMs![0]}–${rangeMs![1]}ms 区间轨道动作节奏与缓动`
            : `精修 ${singleAtMs}ms 关键帧姿态与缓动`),
        timelineTarget,
        tags: ['动效轨道'],
      });
      if (!created) {
        saveTodoBtn.disabled = false;
        showToast('保存 AI 待办失败，请检查连接后重试', 'error');
        return;
      }
      closeTodoPopover();
      showToast('已加入 AI 待办：回对话直接说「处理画布待办」即可，零复制且不重画底稿');
      renderDock(state.doc?.nodes.find((n) => n.id === node.id) ?? node, true);
    });

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'tdock-chip-btn';
    copyBtn.textContent = '复制指令';
    copyBtn.addEventListener('click', () => {
      const doc = state.doc;
      const firstTrack = tracks.find((t) => t.id === trackIds[0]) ?? tracks[0];
      if (!doc || !firstTrack) return;
      const keyIdx = selItems[0]?.trackId === firstTrack.id ? selItems[0].keyIndex : 0;
      const basePrompt = buildKeyframeRepairPrompt({
        canvasId: doc.id,
        canvasTitle: doc.title,
        projectKey: projectKey || undefined,
        node,
        track: firstTrack,
        keyIndex: keyIdx,
        atMs: singleAtMs,
        segmentLabel: segment?.label,
        ...clipContext,
      });
      const extra = textarea.value.trim();
      const fullPrompt = extra ? `${basePrompt}\n\n### 用户补充期望\n- ${extra}` : basePrompt;
      void navigator.clipboard?.writeText(fullPrompt).catch(() => {});
      flashButtonCopied(copyBtn);
      showToast('已复制 V2 轨道精修指令（仅改轨道，严禁重画底稿）');
    });

    actions.append(saveTodoBtn, copyBtn);
    pop.append(head, sub, chips, textarea, actions);

    document.body.append(pop);
    const anchorRect = anchorEl.getBoundingClientRect();
    const popRect = pop.getBoundingClientRect();
    const popW = Math.max(240, popRect.width || 312);
    const popH = Math.max(140, popRect.height || 228);
    const left = Math.max(12, Math.min(window.innerWidth - popW - 12, anchorRect.right - popW));
    const aboveTop = anchorRect.top - popH - 8;
    const belowTop = anchorRect.bottom + 8;
    const preferredTop = aboveTop >= 54 ? aboveTop : belowTop;
    const top = Math.max(54, Math.min(window.innerHeight - popH - 12, preferredTop));
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
    activeTodoPopover = pop;

    const onDocKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        closeTodoPopover();
      }
    };
    const onDocPointerDown = (ev: PointerEvent) => {
      const target = ev.target as Node | null;
      if (target && (pop.contains(target) || anchorEl.contains(target))) return;
      closeTodoPopover();
    };
    window.addEventListener('keydown', onDocKeyDown, true);
    window.addEventListener('pointerdown', onDocPointerDown, true);
    cleanupTodoListeners = () => {
      window.removeEventListener('keydown', onDocKeyDown, true);
      window.removeEventListener('pointerdown', onDocPointerDown, true);
    };
    textarea.focus();
  };

  const syncPlayheadOnly = () => {
    if (!currentPlayer) return;
    const ms = currentPlayer.displayTime;
    lastDesiredPlayheadMs = ms;
    const x = timeToPx(ms);
    const tx = `translate3d(${x.toFixed(1)}px, 0, 0)`;
    if (playheadEl) playheadEl.style.transform = tx;
    if (playheadHeadEl) playheadHeadEl.style.transform = tx;
    if (readoutEl) {
      const text = `F ${timelineFrame(ms, currentPlayer.fps)} / ${timelineFrame(currentPlayer.end, currentPlayer.fps)} · ${Math.round(ms)}ms`;
      if (readoutEl.value !== text) readoutEl.value = text;
    }
    if (playBtn) {
      const playingNow = Boolean(currentPlayer.playing);
      if (playBtn.dataset.playing !== String(playingNow)) {
        playBtn.dataset.playing = String(playingNow);
        playBtn.innerHTML = `${playingNow ? TDOCK_ICONS.pause : TDOCK_ICONS.play}<span>${playingNow ? '暂停' : '播放'}</span>`;
        playBtn.setAttribute('aria-pressed', String(playingNow));
      }
    }
    if (loopPlayBtn) {
      const loopingNow = Boolean(currentPlayer.loop);
      if (loopPlayBtn.dataset.active !== String(loopingNow)) {
        loopPlayBtn.dataset.active = String(loopingNow);
        loopPlayBtn.setAttribute('aria-pressed', String(loopingNow));
        loopPlayBtn.title = loopingNow
          ? '循环播放：已开启（点击切为单次）'
          : '循环播放：已关闭（点击开启循环）';
      }
    }
    const nextSegmentBand = segmentBands.get(currentPlayer.segment?.id ?? '');
    if (activeSegmentBand !== nextSegmentBand) {
      if (activeSegmentBand) activeSegmentBand.dataset.active = 'false';
      if (nextSegmentBand) nextSegmentBand.dataset.active = 'true';
      activeSegmentBand = nextSegmentBand;
    }
    speedBtns.forEach((btn, i) => {
      const active = currentPlayer!.speed === PLAYBACK_SPEEDS[i];
      if (btn.getAttribute('aria-pressed') !== String(active)) {
        btn.setAttribute('aria-pressed', String(active));
        btn.setAttribute('aria-checked', String(active));
      }
    });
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
    if (currentNode && !currentPlayer.playing) {
      syncPoseGizmo(currentNode);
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
    const qaLayerId = getQaState(node.id).selectedLayerOrigId ?? null;
    const todoCount = (state.doc?.items ?? []).filter(
      (i) => i.type === 'stamp' && i.review?.targetNodeId === node.id && i.review.timelineTarget
    ).length;
    return JSON.stringify([
      node.id,
      node.contentHash,
      node.locked,
      node.coverTimeMs ?? null,
      node.spec?.timeline ?? null,
      player?.duration ?? 0,
      player?.fps ?? 60,
      player?.previewFps ?? null,
      player?.workRange ?? null,
      activeAnimations.get(node.id) ?? null,
      player?.segment?.id ?? null,
      Boolean(player?.animations.length || player?.smil),
      zoomScale,
      filterText,
      channelFilter,
      onlySelectedLayer,
      onlySelectedLayer ? qaLayerId : null,
      autoKey,
      ghosting,
      isWorkbenchDockMaximized(),
      Array.from(collapsedGroups),
      selectedKeysNodeId === node.id ? selectedKeys : [],
      activeTrackId,
      msState ? Array.from(msState.muted) : [],
      msState?.soloTrackId ?? null,
      todoCount,
    ]);
  };

  const renderDock = (node: SvgArtboardNode, force = false, focusDock = false) => {
    if (!hostEl) return;
    const player = timelinePlayers.get(node.id);
    const switchingNode = selectedKeysNodeId !== node.id;
    if (switchingNode) {
      closeTodoPopover();
      selectedKeys = [];
      selectedKeysNodeId = node.id;
      activeTrackId = null;
      savedScrollLeft = 0;
      savedScrollTop = 0;
      lastDesiredPlayheadMs = null;
    }

    const sig = computeRenderSig(node, player);
    if (!force && sig === lastRenderSig && currentPlayer === player) {
      syncPlayheadOnly();
      return;
    }
    if (!switchingNode && rightPaneEl && rightPaneEl.isConnected) {
      savedScrollLeft = rightPaneEl.scrollLeft;
      savedScrollTop = rightPaneEl.scrollTop;
    }
    const wasDockFocused =
      focusDock ||
      Boolean((document.activeElement as HTMLElement | null)?.closest?.('#workbench-dock'));

    lastRenderSig = sig;
    currentNode = node;

    if (currentPlayer !== player) {
      unsubscribePlayer?.();
      unsubscribePlayer = null;
      currentPlayer = player;
      if (player) {
        if (!player.playing) {
          let desiredMs: number | null = null;
          if (selectedKeysNodeId === node.id && selectedKeys.length > 0) {
            const primarySel = selectedKeys[0];
            const selKeyObj = getEditableTracks(node.spec, node.id)?.find(
              (t) => t.id === primarySel.trackId
            )?.keys[primarySel.keyIndex];
            if (selKeyObj) desiredMs = selKeyObj.atMs;
          }
          if (desiredMs === null && !switchingNode && lastDesiredPlayheadMs !== null) {
            desiredMs = lastDesiredPlayheadMs;
          }
          if (desiredMs !== null && Math.abs(player.displayTime - desiredMs) > 2) {
            player.seek(desiredMs);
          }
        }
        unsubscribePlayer = player.subscribe(syncPlayheadOnly);
      }
    }

    const resolvedAnim = resolveActiveAnimationTimeline(
      node.spec,
      activeAnimations.get(node.id) ?? null
    );
    const tracks = resolvedAnim.tracks;
    selectedKeys = selectedKeys.filter((s) => {
      const tr = tracks.find((t) => t.id === s.trackId);
      return Boolean(tr && tr.keys[s.keyIndex]);
    });
    const selectedSet = new Set(selectedKeys.map((s) => keySelectionId(s.trackId, s.keyIndex)));

    const segments = resolvedAnim.isMultiClip
      ? resolvedAnim.activeClip?.segmentId
        ? (node.spec?.timeline?.segments ?? [])
        : []
      : (node.spec?.timeline?.segments ?? player?.segments ?? []);
    const fps = player?.fps ?? resolvedAnim.fps ?? node.spec?.timeline?.fps ?? 60;
    const durationMs = Math.max(
      100,
      player?.duration ??
        resolvedAnim.durationMs ??
        node.spec?.timeline?.durationMs ??
        Math.max(0, ...tracks.flatMap((t) => t.keys.map((k) => k.atMs))) ??
        1000
    );
    lastDurationMs = durationMs;

    const inspectorOpen = selectedKeys.length > 0;
    const hostWidth = hostEl.clientWidth || 1080;
    const baseLaneWidth = Math.max(
      360,
      hostWidth - leftColWidthPx - (inspectorOpen ? inspDrawerWidthPx : 0) - 16
    );
    timelineWidthPx = Math.round(baseLaneWidth * zoomScale);

    const root = document.createElement('div');
    root.className = 'tdock-shell';
    root.tabIndex = -1;

    // ─── 1. 36px Studio Transport & Pro Actions Bar ───
    const bar = document.createElement('div');
    bar.className = 'tdock-bar';

    const leftCluster = document.createElement('div');
    leftCluster.className = 'tdock-bar-cluster';

    playBtn = document.createElement('button');
    playBtn.type = 'button';
    playBtn.className = 'tdock-play-btn';
    const isPlayingInit = Boolean(player?.playing);
    playBtn.dataset.playing = String(isPlayingInit);
    playBtn.innerHTML = `${isPlayingInit ? TDOCK_ICONS.pause : TDOCK_ICONS.play}<span>${isPlayingInit ? '暂停' : '播放'}</span>`;
    playBtn.setAttribute('aria-pressed', String(isPlayingInit));
    playBtn.title = '播放 / 暂停（快捷键 K）';
    playBtn.disabled = !player?.available;
    playBtn.addEventListener('click', () => player?.toggle());

    const replayBtn = document.createElement('button');
    replayBtn.type = 'button';
    replayBtn.className = 'tdock-icon-btn';
    replayBtn.innerHTML = TDOCK_ICONS.replay;
    replayBtn.setAttribute('aria-label', '从头重播');
    replayBtn.title = '从头重播';
    replayBtn.disabled = !player?.available;
    replayBtn.addEventListener('click', () => player?.replay());

    loopPlayBtn = document.createElement('button');
    loopPlayBtn.type = 'button';
    loopPlayBtn.className = 'tdock-icon-btn tdock-loop-btn';
    loopPlayBtn.innerHTML = TDOCK_ICONS.segLoop;
    const isLoopInit = Boolean(player?.loop);
    loopPlayBtn.dataset.active = String(isLoopInit);
    loopPlayBtn.setAttribute('aria-label', '循环播放');
    loopPlayBtn.setAttribute('aria-pressed', String(isLoopInit));
    loopPlayBtn.title = isLoopInit
      ? '循环播放：已开启（点击切为单次）'
      : '循环播放：已关闭（点击开启循环）';
    loopPlayBtn.disabled = !player?.available;
    loopPlayBtn.addEventListener('click', () => player?.toggleLoop());

    const sep1 = document.createElement('span');
    sep1.className = 'tdock-bar-sep';

    const prevKeyBtn = document.createElement('button');
    prevKeyBtn.type = 'button';
    prevKeyBtn.className = 'tdock-icon-btn';
    prevKeyBtn.innerHTML = TDOCK_ICONS.prevKey;
    prevKeyBtn.setAttribute('aria-label', '上一关键帧');
    prevKeyBtn.title = '跳到上一关键帧（Alt+[）';
    prevKeyBtn.disabled = !tracks.length;
    prevKeyBtn.addEventListener('click', () => jumpKeyframe(-1));

    const prevFrameBtn = document.createElement('button');
    prevFrameBtn.type = 'button';
    prevFrameBtn.className = 'tdock-icon-btn';
    prevFrameBtn.innerHTML = TDOCK_ICONS.prevFrame;
    prevFrameBtn.setAttribute('aria-label', '上一帧');
    prevFrameBtn.title = '上一帧（,）';
    prevFrameBtn.disabled = !player?.available;
    prevFrameBtn.addEventListener('click', () => {
      if (!player) return;
      player.seek(player.displayTime - 1000 / Math.max(1, player.fps));
    });

    const nextFrameBtn = document.createElement('button');
    nextFrameBtn.type = 'button';
    nextFrameBtn.className = 'tdock-icon-btn';
    nextFrameBtn.innerHTML = TDOCK_ICONS.nextFrame;
    nextFrameBtn.setAttribute('aria-label', '下一帧');
    nextFrameBtn.title = '下一帧（.）';
    nextFrameBtn.disabled = !player?.available;
    nextFrameBtn.addEventListener('click', () => {
      if (!player) return;
      player.seek(player.displayTime + 1000 / Math.max(1, player.fps));
    });

    const nextKeyBtn = document.createElement('button');
    nextKeyBtn.type = 'button';
    nextKeyBtn.className = 'tdock-icon-btn';
    nextKeyBtn.innerHTML = TDOCK_ICONS.nextKey;
    nextKeyBtn.setAttribute('aria-label', '下一关键帧');
    nextKeyBtn.title = '跳到下一关键帧（Alt+]）';
    nextKeyBtn.disabled = !tracks.length;
    nextKeyBtn.addEventListener('click', () => jumpKeyframe(1));

    const sep2 = document.createElement('span');
    sep2.className = 'tdock-bar-sep';

    const speedGroup = document.createElement('div');
    speedGroup.className = 'tdock-speed-group';
    speedGroup.setAttribute('role', 'radiogroup');
    speedGroup.setAttribute('aria-label', '播放倍速');
    speedBtns = PLAYBACK_SPEEDS.map((rate) => {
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

    const fpsSel = document.createElement('select');
    fpsSel.className = 'tdock-fps-select';
    fpsSel.title = '模拟抽帧帧率预览（用于评估精灵表帧数手感）';
    fpsSel.disabled = !player?.available;
    for (const opt of FPS_PREVIEW_OPTIONS) {
      const o = document.createElement('option');
      o.value = opt.value;
      o.textContent = opt.label;
      fpsSel.append(o);
    }
    fpsSel.value = player?.previewFps ? String(player.previewFps) : 'native';
    fpsSel.addEventListener('change', () => {
      const picked = FPS_PREVIEW_OPTIONS.find((o) => o.value === fpsSel.value);
      player?.setPreviewFps(picked?.fps ?? null);
    });

    readoutEl = document.createElement('output');
    readoutEl.className = 'tdock-readout';
    readoutEl.value = `F 0 / ${timelineFrame(durationMs, fps)} · 0ms`;

    const animSwitchBtn = document.createElement('button');
    animSwitchBtn.type = 'button';
    animSwitchBtn.className = 'tdock-action-btn tdock-anim-pill';
    const activeAnimName = resolvedAnim.activeClip
      ? resolvedAnim.activeClip.label
      : player?.segment
        ? player.segment.label
        : '主时间轴';
    const animDot = document.createElement('span');
    animDot.className = 'tdock-anim-dot';
    animDot.setAttribute('aria-hidden', 'true');
    const animLbl = document.createElement('span');
    animLbl.textContent = activeAnimName;
    animSwitchBtn.append(animDot, animLbl);
    animSwitchBtn.title = '点击在右侧「动画」栏切换或管理独立动画';
    animSwitchBtn.addEventListener('click', () => {
      state.inspectorManuallyClosed = false;
      setInspectorOpen(true, 'animations');
    });

    leftCluster.append(
      animSwitchBtn,
      playBtn,
      replayBtn,
      loopPlayBtn,
      sep1,
      prevKeyBtn,
      prevFrameBtn,
      nextFrameBtn,
      nextKeyBtn,
      sep2,
      speedGroup,
      fpsSel,
      readoutEl
    );

    const rightCluster = document.createElement('div');
    rightCluster.className = 'tdock-bar-cluster';

    const addKfBtn = document.createElement('button');
    addKfBtn.type = 'button';
    addKfBtn.className = 'tdock-action-btn';
    addKfBtn.innerHTML = `${TDOCK_ICONS.addKey}<span>插帧</span>`;
    addKfBtn.disabled = Boolean(node.locked || !tracks.length);
    addKfBtn.title = '在当前播放头采样姿态并插入新关键帧';
    addKfBtn.addEventListener('click', () => void addKeyframeAtPlayhead(node));

    const loopBtn = document.createElement('button');
    loopBtn.type = 'button';
    loopBtn.className = 'tdock-action-btn';
    loopBtn.innerHTML = `${TDOCK_ICONS.loop}<span>闭环</span>`;
    loopBtn.disabled = Boolean(node.locked || !tracks.length);
    loopBtn.title = '一键首尾无缝循环：将当前片段/全长首帧姿态同步到末帧';
    loopBtn.addEventListener('click', async () => {
      const rStart = player?.workRange?.startMs ?? player?.segment?.startMs ?? 0;
      const rEnd = player?.workRange?.endMs ?? player?.segment?.endMs ?? durationMs;
      const res = await mutateNodeSpec(
        node.id,
        (liveSpec) => {
          const trs = getEditableTracks(liveSpec, node.id);
          if (!trs?.length) return false;
          const touched = applySeamlessLoopToTracks(trs, rStart, rEnd);
          return touched > 0 ? {} : false;
        },
        `已同步 ${Math.round(rStart)}ms → ${Math.round(rEnd)}ms 首尾无缝循环`
      );
      applyPostMutation(node.id, res);
    });

    const autoKeyBtn = document.createElement('button');
    autoKeyBtn.type = 'button';
    autoKeyBtn.className = 'tdock-toggle-btn tdock-autokey-btn';
    autoKeyBtn.innerHTML =
      '<span class="tdock-rec-dot" aria-hidden="true"></span><span>自动</span>';
    autoKeyBtn.setAttribute('aria-pressed', String(autoKey));
    autoKeyBtn.title = '自动插帧：开启后播放头停在两帧中间拖动画板部件时自动插入新关键帧';
    autoKeyBtn.addEventListener('click', () => {
      autoKey = !autoKey;
      renderDock(node, true);
    });

    const ghostBtn = document.createElement('button');
    ghostBtn.type = 'button';
    ghostBtn.className = 'tdock-toggle-btn';
    ghostBtn.innerHTML = `${TDOCK_ICONS.ghost}<span>残影</span>`;
    ghostBtn.setAttribute('aria-pressed', String(ghosting));
    ghostBtn.title = '洋葱皮残影：在画板叠加当前位姿部件的上一帧与下一帧轮廓';
    ghostBtn.addEventListener('click', () => {
      ghosting = !ghosting;
      renderDock(node, true);
    });

    const sep3 = document.createElement('span');
    sep3.className = 'tdock-bar-sep';

    const setCoverBtn = document.createElement('button');
    setCoverBtn.type = 'button';
    setCoverBtn.className = 'tdock-icon-btn';
    setCoverBtn.innerHTML = TDOCK_ICONS.flag;
    setCoverBtn.setAttribute('aria-label', '设为封面帧');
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
    clearCoverBtn.textContent = '重置封面';
    clearCoverBtn.disabled = Boolean(node.locked);
    clearCoverBtn.hidden = !player?.hasCustomCover;
    clearCoverBtn.addEventListener('click', () => callbacks.onCoverSave(node, null));

    const zoomOutBtn = document.createElement('button');
    zoomOutBtn.type = 'button';
    zoomOutBtn.className = 'tdock-icon-btn';
    zoomOutBtn.innerHTML = TDOCK_ICONS.zoomOut;
    zoomOutBtn.setAttribute('aria-label', '缩小时间尺');
    zoomOutBtn.title = '缩小时间尺（Ctrl+滚轮）';
    zoomOutBtn.addEventListener('click', () => {
      zoomScale = Math.max(0.75, Math.round((zoomScale / 1.25) * 100) / 100);
      renderDock(node, true);
    });

    const zoomFitBtn = document.createElement('button');
    zoomFitBtn.type = 'button';
    zoomFitBtn.className = 'tdock-action-btn tdock-zoom-readout';
    zoomFitBtn.textContent = `${Math.round(zoomScale * 100)}%`;
    zoomFitBtn.title = '重置时间尺缩放';
    zoomFitBtn.addEventListener('click', () => {
      zoomScale = 1;
      renderDock(node, true);
    });

    const zoomInBtn = document.createElement('button');
    zoomInBtn.type = 'button';
    zoomInBtn.className = 'tdock-icon-btn';
    zoomInBtn.innerHTML = TDOCK_ICONS.zoomIn;
    zoomInBtn.setAttribute('aria-label', '放大时间尺');
    zoomInBtn.title = '放大时间尺（Ctrl+滚轮）';
    zoomInBtn.addEventListener('click', () => {
      zoomScale = Math.min(6, Math.round(zoomScale * 1.25 * 100) / 100);
      renderDock(node, true);
    });

    const maxBtn = document.createElement('button');
    maxBtn.type = 'button';
    maxBtn.className = 'tdock-icon-btn';
    maxBtn.innerHTML = isWorkbenchDockMaximized() ? TDOCK_ICONS.restore : TDOCK_ICONS.maximize;
    maxBtn.setAttribute('aria-label', '最大化/还原时间轴');
    maxBtn.title = '最大化 / 还原时间轴高度（Shift+F）';
    maxBtn.addEventListener('click', () => {
      toggleWorkbenchDockMaximized();
      renderDock(node, true);
    });

    const collapseBtn = document.createElement('button');
    collapseBtn.type = 'button';
    collapseBtn.className = 'tdock-icon-btn';
    collapseBtn.innerHTML = TDOCK_ICONS.chevronDown;
    collapseBtn.setAttribute('aria-label', '收起底部时间轴');
    collapseBtn.title = '收起底部多轨时间轴（Shift+T）';
    collapseBtn.addEventListener('click', () => toggleWorkbenchDock(false));

    rightCluster.append(
      addKfBtn,
      loopBtn,
      autoKeyBtn,
      ghostBtn,
      sep3,
      setCoverBtn,
      clearCoverBtn,
      zoomOutBtn,
      zoomFitBtn,
      zoomInBtn,
      maxBtn,
      collapseBtn
    );
    bar.append(leftCluster, rightCluster);
    root.append(bar);

    // ─── 2. 3-Column Body: Left Track Tree (resizable) | Center Dopesheet (1fr) | Right Drawer (resizable) ───
    const body = document.createElement('div');
    body.className = 'tdock-body';
    body.dataset.inspectorOpen = String(inspectorOpen);
    body.style.setProperty('--tdock-left-w', `${leftColWidthPx}px`);
    body.style.setProperty('--tdock-insp-w', `${inspDrawerWidthPx}px`);

    // LEFT PANE: 48px exact header + rows + draggable right-edge splitter
    const leftPane = document.createElement('div');
    leftPane.className = 'tdock-tree-pane';

    const leftSplitter = document.createElement('div');
    leftSplitter.className = 'tdock-col-splitter';
    leftSplitter.title = '左右拖动调节轨道列表宽度';
    leftSplitter.setAttribute('role', 'separator');
    leftSplitter.setAttribute('aria-orientation', 'vertical');
    {
      let resizingLeft = false;
      let startX = 0;
      let startW = leftColWidthPx;
      leftSplitter.addEventListener('pointerdown', (ev) => {
        if (ev.button !== 0) return;
        ev.preventDefault();
        ev.stopPropagation();
        resizingLeft = true;
        startX = ev.clientX;
        startW = leftColWidthPx;
        leftSplitter.dataset.active = 'true';
        try {
          leftSplitter.setPointerCapture(ev.pointerId);
        } catch {
          /* ignore */
        }
      });
      leftSplitter.addEventListener('pointermove', (ev) => {
        if (!resizingLeft) return;
        const nextW = Math.round(
          Math.max(MIN_LEFT_COL_W, Math.min(MAX_LEFT_COL_W, startW + (ev.clientX - startX)))
        );
        if (nextW === leftColWidthPx) return;
        leftColWidthPx = nextW;
        body.style.setProperty('--tdock-left-w', `${leftColWidthPx}px`);
      });
      const finishLeft = () => {
        if (!resizingLeft) return;
        resizingLeft = false;
        delete leftSplitter.dataset.active;
        saveWidth(DOCK_LEFT_WIDTH_KEY, leftColWidthPx);
        renderDock(node, true);
      };
      leftSplitter.addEventListener('pointerup', finishLeft);
      leftSplitter.addEventListener('pointercancel', finishLeft);
    }

    const treeHead = document.createElement('div');
    treeHead.className = 'tdock-tree-head';

    const treeTopRow = document.createElement('div');
    treeTopRow.className = 'tdock-tree-head-row';

    const treeTitle = document.createElement('span');
    treeTitle.className = 'tdock-tree-title';
    treeTitle.textContent = tracks.length > 0 ? `轨道 · ${tracks.length}` : '时间轴';

    const onlySelBtn = document.createElement('button');
    onlySelBtn.type = 'button';
    onlySelBtn.className = 'tdock-head-icon-btn';
    onlySelBtn.innerHTML = TDOCK_ICONS.target;
    onlySelBtn.setAttribute('aria-label', '仅看选中图层轨道');
    onlySelBtn.setAttribute('aria-pressed', String(onlySelectedLayer));
    onlySelBtn.title = '仅显示当前选中图层的轨道';
    onlySelBtn.addEventListener('click', () => {
      onlySelectedLayer = !onlySelectedLayer;
      renderDock(node, true);
    });

    const rtAdapter = runtimes.get(node.id)?.trackAdapter;
    const muteSolo = rtAdapter?.getTrackMuteSolo?.() ?? {
      muted: new Set<string>(),
      soloTrackId: null,
    };

    treeTopRow.append(treeTitle, onlySelBtn);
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
      treeTopRow.append(clearMsBtn);
    }

    const treeBotRow = document.createElement('div');
    treeBotRow.className = 'tdock-tree-head-row';

    const filterInput = document.createElement('input');
    filterInput.type = 'search';
    filterInput.className = 'tdock-filter-input';
    filterInput.placeholder = '筛选图层…';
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

    const chanWrap = document.createElement('div');
    chanWrap.className = 'tdock-chan-pills';
    for (const cf of CHANNEL_FILTERS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tdock-chan-pill';
      b.innerHTML = CHANNEL_FILTER_ICONS[cf.id] ?? TDOCK_ICONS.chanAll;
      b.setAttribute('aria-label', `筛选通道：${cf.label}`);
      b.title = `筛选通道：${cf.label}`;
      b.setAttribute('aria-pressed', String(channelFilter === cf.id));
      b.addEventListener('click', () => {
        channelFilter = cf.id;
        renderDock(node, true);
      });
      chanWrap.append(b);
    }

    treeBotRow.append(filterInput, chanWrap);
    treeHead.append(treeTopRow, treeBotRow);

    const treeRows = document.createElement('div');
    treeRows.className = 'tdock-tree-rows';
    leftPane.append(treeHead, treeRows, leftSplitter);

    // CENTER PANE: 48px Sticky Ruler (22px Segments + 26px Calibrated Ticks) + Lanes
    rightPaneEl = document.createElement('div');
    rightPaneEl.className = 'tdock-lanes-pane';

    rightPaneEl.addEventListener(
      'wheel',
      (ev) => {
        if (ev.ctrlKey || ev.metaKey) {
          ev.preventDefault();
          const factor = ev.deltaY < 0 ? 1.18 : 1 / 1.18;
          const nextZoom = Math.max(0.75, Math.min(6, Math.round(zoomScale * factor * 100) / 100));
          if (nextZoom !== zoomScale) {
            zoomScale = nextZoom;
            renderDock(node, true);
          }
        } else if (ev.shiftKey && Math.abs(ev.deltaY) > 0) {
          ev.preventDefault();
          rightPaneEl!.scrollLeft += ev.deltaY;
        }
      },
      { passive: false }
    );

    lanesInnerEl = document.createElement('div');
    lanesInnerEl.className = 'tdock-lanes-inner';
    lanesInnerEl.style.width = `${timelineWidthPx}px`;

    const rulerWrap = document.createElement('div');
    rulerWrap.className = 'tdock-ruler-wrap';

    const segBandRow = document.createElement('div');
    segBandRow.className = 'tdock-segment-bands';
    segmentBands = new Map();
    activeSegmentBand = undefined;

    segments.forEach((seg, idx) => {
      const band = document.createElement('div');
      band.className = 'tdock-segment-band';
      band.tabIndex = 0;
      segmentBands.set(seg.id, band);
      band.dataset.tone = String(idx % 4);
      band.dataset.active = String(player?.segment?.id === seg.id);
      if (player?.segment?.id === seg.id) activeSegmentBand = band;
      const x1 = timeToPx(seg.startMs);
      const x2 = timeToPx(seg.endMs);
      band.style.left = `${x1.toFixed(1)}px`;
      band.style.width = `${Math.max(36, x2 - x1).toFixed(1)}px`;
      band.title = `${seg.label} (${seg.startMs}–${seg.endMs}ms) · 单击播放 · 双击改名 · 拖左右边缘调时长`;

      if (seg.loop || seg.nextSegmentId) {
        const ico = document.createElement('span');
        ico.className = 'tdock-seg-ico';
        ico.innerHTML = seg.loop ? TDOCK_ICONS.segLoop : TDOCK_ICONS.segChain;
        band.append(ico);
      }
      const lbl = document.createElement('span');
      lbl.className = 'tdock-segment-label';
      lbl.textContent = seg.label;
      band.append(lbl);

      band.addEventListener('click', (ev) => {
        if ((ev.target as HTMLElement)?.closest('.tdock-seg-edge')) return;
        ev.stopPropagation();
        if (ev.detail <= 1) player?.replay(seg.id);
      });
      const renameSegment = () => {
        if (node.locked) return;
        openInlineNameEditor(
          band,
          { label: '重命名动画片段', value: seg.label, maxLength: 32 },
          (label) => {
            void mutateNodeSpec(
              node.id,
              (liveSpec) => {
                const target = liveSpec.timeline?.segments?.find((s) => s.id === seg.id);
                if (!target) return false;
                target.label = label;
                return {};
              },
              `片段已改名为「${label}」`
            ).then((res) => applyPostMutation(node.id, res));
          }
        );
      };
      band.addEventListener('dblclick', (ev) => {
        if ((ev.target as HTMLElement)?.closest('.tdock-seg-edge')) return;
        ev.stopPropagation();
        renameSegment();
      });
      band.addEventListener('keydown', (ev) => {
        if (ev.key !== 'F2' && ev.key !== 'Enter') return;
        ev.preventDefault();
        ev.stopPropagation();
        if (ev.key === 'F2') renameSegment();
        else player?.replay(seg.id);
      });

      if (!node.locked) {
        const makeEdge = (edge: 'start' | 'end') => {
          const h = document.createElement('span');
          h.className = `tdock-seg-edge ${edge}`;
          h.title = edge === 'start' ? '拖动调整片段起点' : '拖动调整片段终点';
          let dragging = false;
          let origStart = seg.startMs;
          let origEnd = seg.endMs;
          let draftStart = seg.startMs;
          let draftEnd = seg.endMs;
          let startX = 0;
          h.addEventListener('pointerdown', (ev) => {
            if (ev.button !== 0) return;
            ev.stopPropagation();
            ev.preventDefault();
            dragging = true;
            startX = ev.clientX;
            origStart = seg.startMs;
            origEnd = seg.endMs;
            draftStart = origStart;
            draftEnd = origEnd;
            try {
              h.setPointerCapture(ev.pointerId);
            } catch {
              /* ignore */
            }
          });
          h.addEventListener('pointermove', (ev) => {
            if (!dragging) return;
            const dx = ev.clientX - startX;
            const dMs = pxToTime(LANE_PAD_X + Math.abs(dx)) * Math.sign(dx);
            const minSpan = Math.min(40, Math.max(10, origEnd - origStart));
            if (edge === 'start') {
              draftStart = Math.max(
                0,
                Math.min(origEnd - minSpan, Math.round((origStart + dMs) / 10) * 10)
              );
            } else {
              draftEnd = Math.max(
                origStart + minSpan,
                Math.min(durationMs, Math.round((origEnd + dMs) / 10) * 10)
              );
            }
            const nx1 = timeToPx(draftStart);
            const nx2 = timeToPx(draftEnd);
            band.style.left = `${nx1.toFixed(1)}px`;
            band.style.width = `${Math.max(36, nx2 - nx1).toFixed(1)}px`;
            showDragBadge(edge === 'start' ? nx1 : nx2, `${draftStart}–${draftEnd}ms`);
          });
          const finishEdge = async () => {
            if (!dragging) return;
            dragging = false;
            hideDragBadge();
            if (draftStart === origStart && draftEnd === origEnd) return;
            const res = await mutateNodeSpec(
              node.id,
              (liveSpec) => {
                const target = liveSpec.timeline?.segments?.find((s) => s.id === seg.id);
                if (!target) return false;
                target.startMs = draftStart;
                target.endMs = draftEnd;
                return {};
              },
              `已更新片段「${seg.label}」范围：${draftStart}–${draftEnd}ms`
            );
            applyPostMutation(node.id, res);
          };
          h.addEventListener('pointerup', () => void finishEdge());
          h.addEventListener('pointercancel', () => {
            dragging = false;
            hideDragBadge();
            renderDock(node, true);
          });
          return h;
        };
        band.append(makeEdge('start'), makeEdge('end'));
      }
      segBandRow.append(band);
    });

    if (!node.locked) {
      const addSegBtn = document.createElement('button');
      addSegBtn.type = 'button';
      addSegBtn.className = 'tdock-add-seg-btn';
      addSegBtn.textContent = segments.length ? '+' : '+ 新建片段';
      addSegBtn.title = '在当前时间区间新建命名动画片段';
      addSegBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        openInlineNameEditor(
          addSegBtn,
          { label: '新建动画片段', placeholder: '输入片段名称', maxLength: 32 },
          (label) => {
            const wr = player?.workRange;
            const sMs = wr ? wr.startMs : 0;
            const eMs = wr ? wr.endMs : durationMs;
            const id = `seg-${Date.now().toString(36)}`;
            void mutateNodeSpec(
              node.id,
              (liveSpec) => {
                liveSpec.timeline = liveSpec.timeline ?? { durationMs, fps, segments: [] };
                liveSpec.timeline.segments = liveSpec.timeline.segments ?? [];
                liveSpec.timeline.segments.push({
                  id,
                  label,
                  startMs: sMs,
                  endMs: eMs,
                  loop: true,
                });
                return {};
              },
              `已新增片段「${label}」`
            ).then((res) => applyPostMutation(node.id, res));
          }
        );
      });
      segBandRow.append(addSegBtn);
    }

    const rulerTicks = document.createElement('div');
    rulerTicks.className = 'tdock-ruler-ticks';

    if (player?.workRange) {
      const wrEl = document.createElement('div');
      wrEl.className = 'tdock-work-range';
      const wx1 = timeToPx(player.workRange.startMs);
      const wx2 = timeToPx(player.workRange.endMs);
      wrEl.style.left = `${wx1.toFixed(1)}px`;
      wrEl.style.width = `${Math.max(8, wx2 - wx1).toFixed(1)}px`;
      wrEl.title = `临时局部循环区间：${player.workRange.startMs}–${player.workRange.endMs}ms（双击标尺清除）`;
      rulerTicks.append(wrEl);
    }

    const { stepMs, majorTicks, minorTicks } = chooseRulerTicks(durationMs, timelineWidthPx);
    for (const ms of minorTicks) {
      const m = document.createElement('span');
      m.className = 'tdock-ruler-minor';
      m.style.left = `${timeToPx(ms).toFixed(1)}px`;
      rulerTicks.append(m);
    }
    for (const ms of majorTicks) {
      const tick = document.createElement('span');
      tick.className = 'tdock-ruler-tick';
      tick.style.left = `${timeToPx(ms).toFixed(1)}px`;
      tick.textContent = formatRulerTick(ms, stepMs);
      rulerTicks.append(tick);
    }

    const timelineTodos = (state.doc?.items ?? []).filter(
      (item) =>
        item.type === 'stamp' &&
        item.review?.targetNodeId === node.id &&
        item.review.status !== 'approved' &&
        item.review.timelineTarget
    );
    for (const todo of timelineTodos) {
      if (todo.type !== 'stamp' || !todo.review?.timelineTarget) continue;
      const tt = todo.review.timelineTarget;
      const pinMs = tt.atMs ?? tt.rangeMs?.[0] ?? 0;
      const pin = document.createElement('span');
      pin.className = 'tdock-ai-pin';
      pin.dataset.status = todo.review.status;
      pin.style.left = `${timeToPx(pinMs).toFixed(1)}px`;
      pin.textContent = '✦';
      pin.title = `AI 动效待办 (${todo.review.status === 'revised' ? '待复审' : '待修改'})：${todo.review.comment || ''}`;
      rulerTicks.append(pin);
    }

    coverFlagEl = document.createElement('span');
    coverFlagEl.className = 'tdock-cover-flag';
    coverFlagEl.textContent = '⚑';

    playheadHeadEl = document.createElement('div');
    playheadHeadEl.className = 'tdock-playhead-head';
    playheadHeadEl.innerHTML = '<span class="tdock-playhead-chevron"></span>';

    rulerTicks.append(coverFlagEl, playheadHeadEl);
    rulerWrap.append(segBandRow, rulerTicks);

    let scrubbingRuler = false;
    let settingWorkRange = false;
    let workRangeAnchorMs = 0;
    const seekFromPointer = (ev: PointerEvent) => {
      if (!lanesInnerEl) return;
      const rect = lanesInnerEl.getBoundingClientRect();
      const x = ev.clientX - rect.left;
      const t = pxToTime(x);
      if (settingWorkRange) {
        player?.setWorkRange({ startMs: workRangeAnchorMs, endMs: t });
        showDragBadge(
          timeToPx(t),
          `循环区间 ${Math.round(Math.min(workRangeAnchorMs, t))}–${Math.round(Math.max(workRangeAnchorMs, t))}ms`
        );
        return;
      }
      scheduleScrub(t);
    };
    rulerTicks.addEventListener('dblclick', () => {
      if (player?.workRange) {
        player.setWorkRange(null);
        showToast('已清除临时局部循环区间');
        renderDock(node, true);
      }
    });
    rulerTicks.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return;
      ev.preventDefault();
      scrubbingRuler = true;
      settingWorkRange = ev.shiftKey;
      if (settingWorkRange && lanesInnerEl) {
        const rect = lanesInnerEl.getBoundingClientRect();
        workRangeAnchorMs = pxToTime(ev.clientX - rect.left);
      }
      try {
        rulerTicks.setPointerCapture(ev.pointerId);
      } catch {
        /* ignore */
      }
      seekFromPointer(ev);
    });
    rulerTicks.addEventListener('pointermove', (ev) => {
      if (!scrubbingRuler) return;
      seekFromPointer(ev);
    });
    const endRulerScrub = () => {
      if (!scrubbingRuler) return;
      scrubbingRuler = false;
      if (settingWorkRange) {
        settingWorkRange = false;
        hideDragBadge();
        renderDock(node, true);
      } else {
        flushScrub();
      }
    };
    rulerTicks.addEventListener('pointerup', endRulerScrub);
    rulerTicks.addEventListener('pointercancel', endRulerScrub);

    const lanesRows = document.createElement('div');
    lanesRows.className = 'tdock-lanes-rows';

    const gridBg = document.createElement('div');
    gridBg.className = 'tdock-grid-lines';
    for (const ms of majorTicks) {
      const line = document.createElement('span');
      line.className = 'tdock-grid-line';
      line.style.left = `${timeToPx(ms).toFixed(1)}px`;
      gridBg.append(line);
    }
    lanesRows.append(gridBg);

    if (tracks.length > 0) {
      const ovRow = document.createElement('div');
      ovRow.className = 'tdock-row tdock-overview-row';
      ovRow.innerHTML = `<span class="tdock-ov-icon">${TDOCK_ICONS.overview}</span><span class="tdock-group-label">总览 · 全部关键帧</span>`;
      treeRows.append(ovRow);

      const ovLane = document.createElement('div');
      ovLane.className = 'tdock-lane tdock-overview-lane';
      const allTimes = Array.from(
        new Set(tracks.flatMap((t) => t.keys.map((k) => Math.round(k.atMs))))
      ).sort((a, b) => a - b);

      for (const tMs of allTimes) {
        const dot = document.createElement('button');
        dot.type = 'button';
        dot.className = 'tdock-kf tdock-kf-overview';
        dot.style.left = `${timeToPx(tMs).toFixed(1)}px`;
        dot.title = `总览 @ ${tMs}ms（点击跳转，左右拖动同步平移该时刻全部轨道关键帧）`;

        let draggingOv = false;
        let movedOv = false;
        let startX = 0;
        let draftDelta = 0;
        dot.addEventListener('pointerdown', (ev) => {
          if (ev.button !== 0) return;
          ev.stopPropagation();
          player?.seek(tMs);
          if (node.locked) return;
          draggingOv = true;
          movedOv = false;
          startX = ev.clientX;
          draftDelta = 0;
          try {
            dot.setPointerCapture(ev.pointerId);
          } catch {
            /* ignore */
          }
        });
        dot.addEventListener('pointermove', (ev) => {
          if (!draggingOv) return;
          const dx = ev.clientX - startX;
          if (!movedOv && Math.abs(dx) < 3) return;
          movedOv = true;
          const targetMs = Math.max(
            0,
            Math.min(durationMs, Math.round(pxToTime(timeToPx(tMs) + dx)))
          );
          draftDelta = targetMs - tMs;
          const nx = timeToPx(targetMs);
          dot.style.left = `${nx.toFixed(1)}px`;
          showDragBadge(nx, `整列 ${targetMs}ms (${draftDelta >= 0 ? '+' : ''}${draftDelta}ms)`);
          scheduleScrub(targetMs);
        });
        const finishOv = async () => {
          if (!draggingOv) return;
          draggingOv = false;
          hideDragBadge();
          flushScrub();
          if (!movedOv || draftDelta === 0) return;
          const colSnap = snapshotSelectionWithTimes(
            tracks,
            tracks.flatMap((tr) =>
              tr.keys
                .map((k, idx) =>
                  Math.round(k.atMs) === tMs ? { trackId: tr.id, keyIndex: idx } : null
                )
                .filter((x): x is KeySelectionItem => x !== null)
            )
          );
          const delta = draftDelta;
          let conflictMsg: string | null = null;
          const res = await mutateNodeSpec(
            node.id,
            (liveSpec) => {
              if (!getEditableTracks(liveSpec, node.id)) return false;
              const resolved = resolveSnapshotSelection(
                getEditableTracks(liveSpec, node.id) ?? [],
                colSnap
              );
              const shiftRes = tryShiftSelectedKeys(
                getEditableTracks(liveSpec, node.id) ?? [],
                resolved,
                delta,
                durationMs
              );
              if (!shiftRes.ok) {
                conflictMsg = shiftRes.conflictReason ?? '平移发生时间冲突，已取消';
                return false;
              }
              return { seekMs: Math.max(0, Math.min(durationMs, tMs + delta)) };
            },
            `已同步平移 ${tMs}ms 整列关键帧（${delta >= 0 ? '+' : ''}${delta}ms）`
          );
          if (conflictMsg) {
            showToast(conflictMsg, 'error');
            renderDock(state.doc?.nodes.find((n) => n.id === node.id) ?? node, true, true);
          } else {
            applyPostMutation(node.id, res);
          }
        };
        dot.addEventListener('pointerup', () => void finishOv());
        dot.addEventListener('pointercancel', () => {
          draggingOv = false;
          hideDragBadge();
          renderDock(node, true);
        });
        ovLane.append(dot);
      }
      lanesRows.append(ovLane);
    }

    const q = filterText.trim().toLowerCase();
    const qaSelectedLayer = getQaState(node.id).selectedLayerOrigId;
    const filteredTracks = tracks.filter((t) => {
      const meta = TRACK_PROP_META[t.property];
      if (channelFilter !== 'all') {
        const ch = meta?.channel === 'trimPath' ? 'paint' : meta?.channel;
        if (ch !== channelFilter && meta?.channel !== channelFilter) return false;
      }
      if (onlySelectedLayer && qaSelectedLayer) {
        if (t.property === 'affineClip' || t.targetId !== qaSelectedLayer) return false;
      }
      if (!q) return true;
      const targetStr = t.property === 'affineClip' ? t.controlId : t.targetId;
      return (
        targetStr.toLowerCase().includes(q) ||
        t.id.toLowerCase().includes(q) ||
        t.property.toLowerCase().includes(q) ||
        (meta?.label.toLowerCase().includes(q) ?? false)
      );
    });

    const groups = groupTracksByTarget(filteredTracks);
    const renderedKeyButtons: Array<{
      el: HTMLButtonElement;
      trackId: string;
      keyIndex: number;
    }> = [];

    for (const group of groups) {
      const collapsed = collapsedGroups.has(group.groupId);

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
        const meta = TRACK_PROP_META[track.property] ?? {
          label: track.property,
          channel: 'transform',
          channelLabel: '属性',
        };
        const isMuted = muteSolo.muted.has(track.id);
        const isSolo = muteSolo.soloTrackId === track.id;
        const dimmed = isMuted || (muteSolo.soloTrackId !== null && !isSolo);
        const isActiveRow = activeTrackId === track.id;

        const tRow = document.createElement('div');
        tRow.className = 'tdock-row tdock-track-row';
        tRow.dataset.channel = meta.channel;
        tRow.dataset.dimmed = String(dimmed);
        tRow.dataset.active = String(isActiveRow);
        tRow.addEventListener('pointerenter', () =>
          highlightTargetOnCanvas(node.id, group.targetId)
        );
        tRow.addEventListener('pointerleave', clearCanvasHighlight);
        tRow.addEventListener('click', () => {
          activeTrackId = track.id;
          renderDock(node, true);
        });

        const accentBar = document.createElement('span');
        accentBar.className = 'tdock-chan-bar';
        accentBar.dataset.channel = meta.channel;

        const propBadge = document.createElement('span');
        propBadge.className = 'tdock-prop-badge';
        propBadge.dataset.channel = meta.channel;
        propBadge.textContent = meta.label;
        propBadge.title = `${track.id} (${track.property})`;

        const spacer = document.createElement('span');
        spacer.className = 'tdock-row-spacer';

        const addKeyRowBtn = document.createElement('button');
        addKeyRowBtn.type = 'button';
        addKeyRowBtn.className = 'tdock-row-op tdock-addkf-op';
        addKeyRowBtn.innerHTML = TDOCK_ICONS.plusKey;
        addKeyRowBtn.setAttribute('aria-label', `在当前播放头为${meta.label}插帧`);
        addKeyRowBtn.disabled = Boolean(node.locked);
        addKeyRowBtn.title = `在当前播放头为「${meta.label}」插帧`;
        addKeyRowBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          activeTrackId = track.id;
          void addKeyframeAtPlayhead(node, track.id);
        });

        const soloBtn = document.createElement('button');
        soloBtn.type = 'button';
        soloBtn.className = 'tdock-row-op tdock-solo-btn';
        soloBtn.textContent = 'S';
        soloBtn.setAttribute('aria-pressed', String(isSolo));
        soloBtn.title = isSolo ? '退出独奏' : '独奏此轨道';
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
        muteBtn.innerHTML = isMuted ? TDOCK_ICONS.eyeOff : TDOCK_ICONS.eyeOn;
        muteBtn.setAttribute('aria-label', isMuted ? '取消静音' : '静音此轨道');
        muteBtn.setAttribute('aria-pressed', String(!isMuted));
        muteBtn.title = isMuted ? '取消静音' : '静音此轨道';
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

        tRow.append(accentBar, propBadge, spacer, addKeyRowBtn, soloBtn, muteBtn);
        treeRows.append(tRow);

        const tLane = document.createElement('div');
        tLane.className = 'tdock-lane tdock-track-lane';
        tLane.dataset.channel = meta.channel;
        tLane.dataset.dimmed = String(dimmed);
        tLane.dataset.active = String(isActiveRow);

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
          if (isDegenerateBezierSegment(track.keys, keyIndex)) {
            kfBtn.dataset.degenerate = 'true';
            kfBtn.setAttribute('aria-label', '贝塞尔已退化为线性的关键帧');
          }
          kfBtn.dataset.channel = meta.channel;
          kfBtn.dataset.shape = keyShapeFor(track, key);
          const isSel = selectedSet.has(keySelectionId(track.id, keyIndex));
          kfBtn.dataset.selected = String(isSel);
          kfBtn.style.left = `${timeToPx(key.atMs).toFixed(1)}px`;
          kfBtn.title = `${group.label}.${meta.label} @ ${Math.round(key.atMs)}ms · ${formatKeyValueSummary(track, key.value)}${'ease' in key && key.ease ? ` · ${formatEaseShort(key.ease)}` : ''}（点击选中，Shift 多选，左右拖改时间）`;

          renderedKeyButtons.push({ el: kfBtn, trackId: track.id, keyIndex });

          let dragging = false;
          let moved = false;
          let startX = 0;
          let origAtMs = key.atMs;
          let draftDeltaMs = 0;

          kfBtn.addEventListener('pointerdown', (ev) => {
            if (ev.button !== 0) return;
            ev.stopPropagation();
            selectedKeysNodeId = node.id;
            activeTrackId = track.id;
            if (ev.shiftKey || ev.ctrlKey || ev.metaKey) {
              const id = keySelectionId(track.id, keyIndex);
              if (selectedSet.has(id)) {
                selectedKeys = selectedKeys.filter(
                  (s) => !(s.trackId === track.id && s.keyIndex === keyIndex)
                );
              } else {
                selectedKeys = [...selectedKeys, { trackId: track.id, keyIndex }];
              }
            } else if (!isSel) {
              selectedKeys = [{ trackId: track.id, keyIndex }];
            }
            player?.seek(key.atMs);
            if (node.locked) {
              renderDock(node, true, true);
              return;
            }
            root.focus({ preventScroll: true });
            dragging = true;
            moved = false;
            startX = ev.clientX;
            origAtMs = key.atMs;
            draftDeltaMs = 0;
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
            const snapMs = ev.altKey ? Math.round(rawMs) : Math.round(rawMs / 10) * 10;
            const clamped = Math.max(0, Math.min(durationMs, snapMs));
            draftDeltaMs = clamped - Math.round(origAtMs);
            const nx = timeToPx(clamped);
            kfBtn.style.left = `${nx.toFixed(1)}px`;
            kfBtn.dataset.dragging = 'true';
            showDragBadge(
              nx,
              selectedKeys.length > 1
                ? `${selectedKeys.length} 帧 ${draftDeltaMs >= 0 ? '+' : ''}${draftDeltaMs}ms`
                : `${clamped}ms · F ${timelineFrame(clamped, fps)}`
            );
            scheduleScrub(clamped);
          });
          const finishDrag = async () => {
            if (!dragging) return;
            dragging = false;
            delete kfBtn.dataset.dragging;
            hideDragBadge();
            flushScrub();
            if (!moved || draftDeltaMs === 0) {
              if (selectedNode()?.id === node.id && currentNode?.id === node.id) {
                renderDock(node, true, true);
              }
              return;
            }
            const delta = draftDeltaMs;
            const dragSet =
              selectedKeys.length > 1 ? [...selectedKeys] : [{ trackId: track.id, keyIndex }];
            const dragSnap = snapshotSelectionWithTimes(tracks, dragSet);
            const sourceAtMs = origAtMs;
            let conflictMsg: string | null = null;
            const res = await mutateNodeSpec(
              node.id,
              (liveSpec) => {
                const liveTracks = getEditableTracks(liveSpec, node.id);
                if (!liveTracks) return false;
                if (dragSnap.length === 1) {
                  const targetTrack = liveTracks.find((t) => t.id === track.id);
                  if (!targetTrack) return false;
                  const liveIdx = locateKeyIndex(targetTrack.keys, sourceAtMs, keyIndex);
                  if (liveIdx < 0) return false;
                  const nextAt = Math.max(0, Math.min(durationMs, Math.round(sourceAtMs + delta)));
                  const collision = targetTrack.keys.some(
                    (k, idx) => idx !== liveIdx && Math.round(k.atMs) === nextAt
                  );
                  if (collision) {
                    conflictMsg = `目标时刻 ${nextAt}ms 已有关键帧，已取消移动以防覆盖`;
                    return false;
                  }
                  targetTrack.keys[liveIdx].atMs = nextAt;
                  targetTrack.keys.sort((a, b) => a.atMs - b.atMs);
                  const nextIndex = targetTrack.keys.findIndex(
                    (k) => Math.round(k.atMs) === nextAt
                  );
                  return {
                    nextSelection: [
                      { trackId: track.id, keyIndex: nextIndex >= 0 ? nextIndex : liveIdx },
                    ],
                    seekMs: nextAt,
                  };
                }
                const resolvedSel = resolveSnapshotSelection(liveTracks, dragSnap);
                const shiftRes = tryShiftSelectedKeys(liveTracks, resolvedSel, delta, durationMs);
                if (!shiftRes.ok) {
                  conflictMsg = shiftRes.conflictReason ?? '平移发生时间冲突，已取消';
                  return false;
                }
                return {
                  nextSelection: shiftRes.selection,
                  seekMs: Math.max(0, Math.min(durationMs, Math.round(sourceAtMs + delta))),
                };
              },
              dragSet.length > 1
                ? `已平移 ${dragSet.length} 个关键帧（${delta >= 0 ? '+' : ''}${delta}ms）`
                : `已移至 ${Math.max(0, Math.min(durationMs, Math.round(sourceAtMs + delta)))}ms`
            );
            if (conflictMsg) {
              showToast(conflictMsg, 'error');
              renderDock(state.doc?.nodes.find((n) => n.id === node.id) ?? node, true, true);
            } else if (res.ok) {
              applyPostMutation(node.id, res);
            } else {
              renderDock(state.doc?.nodes.find((n) => n.id === node.id) ?? node, true, true);
            }
          };
          kfBtn.addEventListener('pointerup', () => void finishDrag());
          kfBtn.addEventListener('pointercancel', () => {
            dragging = false;
            delete kfBtn.dataset.dragging;
            hideDragBadge();
            renderDock(node, true);
          });

          tLane.append(kfBtn);
        });

        lanesRows.append(tLane);
      }
    }

    if (player && (player.animations.length > 0 || player.smil)) {
      interface NativeCssTrackEntry {
        id: string;
        targetId: string;
        label: string;
        animName: string;
        delayMs: number;
        endMs: number;
        keyTimesMs: number[];
        totalKeyframes: number;
      }

      const nativeEntries: NativeCssTrackEntry[] = [];
      player.animations.forEach((anim, idx) => {
        const eff = anim.effect as KeyframeEffect | null;
        const targetEl = eff?.target instanceof Element ? eff.target : null;
        const rawTargetId = targetEl?.id || '';
        const targetId =
          targetEl?.getAttribute('data-svg-orig-id') ||
          rawTargetId.replace(/^ab_[0-9a-f]+_/, '') ||
          rawTargetId;
        const animName =
          'animationName' in anim && typeof (anim as CSSAnimation).animationName === 'string'
            ? (anim as CSSAnimation).animationName
            : '';
        const cleanAnimName = animName.replace(/^ab_[0-9a-f]+_/, '');
        const label =
          targetEl?.getAttribute('data-label') ||
          targetEl?.getAttribute('aria-label') ||
          targetId ||
          cleanAnimName ||
          `CSS 动画 #${idx + 1}`;
        if (onlySelectedLayer && qaSelectedLayer && targetId !== qaSelectedLayer) return;
        if (
          q &&
          !label.toLowerCase().includes(q) &&
          !targetId.toLowerCase().includes(q) &&
          !cleanAnimName.toLowerCase().includes(q)
        ) {
          return;
        }
        const timing = eff?.getComputedTiming?.();
        const rawDelay =
          typeof timing?.delay === 'number' && Number.isFinite(timing.delay) ? timing.delay : 0;
        const delayMs = Math.max(0, Math.min(durationMs, rawDelay));
        const iterDur =
          typeof timing?.duration === 'number' &&
          Number.isFinite(timing.duration) &&
          timing.duration > 0
            ? timing.duration
            : durationMs;
        const endMs = Math.max(delayMs + 16, Math.min(durationMs, delayMs + iterDur));
        const rawKfs = eff?.getKeyframes?.() ?? [];
        const keyTimesMs: number[] = [];
        for (const kf of rawKfs) {
          const off =
            typeof kf.computedOffset === 'number' && Number.isFinite(kf.computedOffset)
              ? kf.computedOffset
              : typeof kf.offset === 'number' && Number.isFinite(kf.offset)
                ? kf.offset
                : null;
          if (off === null) continue;
          const tMs = Math.max(0, Math.min(durationMs, Math.round(delayMs + off * iterDur)));
          if (keyTimesMs.length === 0 || keyTimesMs[keyTimesMs.length - 1] !== tMs) {
            keyTimesMs.push(tMs);
          }
        }
        nativeEntries.push({
          id: `native:${idx}:${targetId || animName}`,
          targetId,
          label,
          animName,
          delayMs,
          endMs,
          keyTimesMs,
          totalKeyframes: rawKfs.length,
        });
      });

      const nativeGroupId = '__native_css_animations__';
      const nativeCollapsed = collapsedGroups.has(nativeGroupId);

      const nGroupRow = document.createElement('div');
      nGroupRow.className = 'tdock-row tdock-group-row tdock-native-group-row';
      const nCaret = document.createElement('button');
      nCaret.type = 'button';
      nCaret.className = 'tdock-caret';
      nCaret.textContent = nativeCollapsed ? '▸' : '▾';
      nCaret.setAttribute('aria-expanded', String(!nativeCollapsed));
      nCaret.addEventListener('click', () => {
        if (collapsedGroups.has(nativeGroupId)) collapsedGroups.delete(nativeGroupId);
        else collapsedGroups.add(nativeGroupId);
        renderDock(node, true);
      });
      const nTitle = document.createElement('span');
      nTitle.className = 'tdock-group-label';
      nTitle.textContent =
        nativeEntries.length > 0
          ? `CSS 原生动画（只读）`
          : player.smil
            ? 'SMIL 原生动画（只读）'
            : 'CSS / SMIL 动画（只读）';
      nTitle.title =
        '此画板使用 SVG 内联 CSS @keyframes / SMIL 驱动（非 V2 声明式 tracks）；可展开查看各部件轨道并点击跳转定位';
      const nCount = document.createElement('span');
      nCount.className = 'tdock-group-count';
      nCount.textContent = `${nativeEntries.length || player.animations.length} 轨`;
      nGroupRow.append(nCaret, nTitle, nCount);
      treeRows.append(nGroupRow);

      const nGroupLane = document.createElement('div');
      nGroupLane.className = 'tdock-lane tdock-group-lane tdock-native-lane';
      const groupBar = document.createElement('span');
      groupBar.className = 'tdock-native-bar';
      nGroupLane.append(groupBar);
      lanesRows.append(nGroupLane);

      const renderNativeRow = (
        entry: NativeCssTrackEntry,
        displayLabel: string,
        indented: boolean
      ) => {
        const nRow = document.createElement('div');
        nRow.className = indented
          ? 'tdock-row tdock-native-row indented'
          : 'tdock-row tdock-native-row';
        if (entry.targetId) {
          nRow.addEventListener('pointerenter', () =>
            highlightTargetOnCanvas(node.id, entry.targetId)
          );
          nRow.addEventListener('pointerleave', clearCanvasHighlight);
        }

        const chan = document.createElement('span');
        chan.className = 'tdock-chan-bar';
        chan.dataset.channel = 'native';

        const lbl = document.createElement('span');
        lbl.className = 'tdock-native-label';
        lbl.textContent = displayLabel;
        lbl.title = entry.animName
          ? `${entry.label} · @keyframes ${entry.animName}（${entry.totalKeyframes} 帧，只读）`
          : `${entry.label}（${entry.totalKeyframes} 帧，只读）`;

        const kfBadge = document.createElement('span');
        kfBadge.className = 'tdock-group-count';
        kfBadge.textContent = `${entry.totalKeyframes}帧`;

        nRow.append(chan, lbl, kfBadge);
        if (entry.targetId) {
          const locBtn = document.createElement('button');
          locBtn.type = 'button';
          locBtn.className = 'tdock-row-op';
          locBtn.textContent = '⌖';
          locBtn.title = `在图层树中定位 #${entry.targetId}`;
          locBtn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            callbacks.onSelectLayerInInspector(node.id, entry.targetId);
            setInspectorOpen(true, 'layers');
          });
          nRow.append(locBtn);
        }
        treeRows.append(nRow);

        const nLane = document.createElement('div');
        nLane.className = 'tdock-lane tdock-native-lane';
        const x1 = timeToPx(entry.delayMs);
        const x2 = timeToPx(entry.endMs);
        const spanBar = document.createElement('div');
        spanBar.className = 'tdock-native-range';
        spanBar.style.left = `${x1.toFixed(1)}px`;
        spanBar.style.width = `${Math.max(8, x2 - x1).toFixed(1)}px`;
        spanBar.title = `${entry.label}${entry.animName ? ` (@keyframes ${entry.animName})` : ''} · ${Math.round(entry.delayMs)}–${Math.round(entry.endMs)}ms · 点击跳转播放头`;
        spanBar.addEventListener('click', (ev) => {
          const rect = nLane.getBoundingClientRect();
          const tMs = Math.max(0, Math.min(durationMs, pxToTime(ev.clientX - rect.left)));
          player.seek(tMs);
          if (entry.targetId) highlightTargetOnCanvas(node.id, entry.targetId);
        });
        nLane.append(spanBar);

        const maxTicks = 24;
        const stride =
          entry.keyTimesMs.length > maxTicks ? Math.ceil(entry.keyTimesMs.length / maxTicks) : 1;
        for (let i = 0; i < entry.keyTimesMs.length; i += stride) {
          const tMs = entry.keyTimesMs[i];
          const dot = document.createElement('button');
          dot.type = 'button';
          dot.className = 'tdock-kf tdock-kf-native';
          dot.style.left = `${timeToPx(tMs).toFixed(1)}px`;
          dot.title = `${entry.label} @ ${tMs}ms（CSS 只读帧，点击跳转）`;
          dot.addEventListener('click', (ev) => {
            ev.stopPropagation();
            player.seek(tMs);
            if (entry.targetId) highlightTargetOnCanvas(node.id, entry.targetId);
          });
          nLane.append(dot);
        }
        lanesRows.append(nLane);
      };

      if (!nativeCollapsed && nativeEntries.length > 0) {
        if (nativeEntries.length > 10) {
          const subGroups = new Map<
            string,
            Array<{ entry: NativeCssTrackEntry; childLabel: string }>
          >();
          for (const entry of nativeEntries) {
            const dotParts = entry.label.split(/\s*[·•:/]\s*/);
            const hasPrefix = dotParts.length >= 2 && dotParts[0].trim().length > 0;
            const grpName = hasPrefix ? dotParts[0].trim() : '其他部件';
            const childLabel = hasPrefix ? dotParts.slice(1).join(' · ').trim() : entry.label;
            const list = subGroups.get(grpName) ?? [];
            list.push({ entry, childLabel: childLabel || entry.label });
            subGroups.set(grpName, list);
          }
          for (const [grpName, members] of subGroups) {
            if (members.length === 1 && grpName !== '其他部件') {
              renderNativeRow(members[0].entry, members[0].entry.label, false);
              continue;
            }
            const subId = `__native_sub__:${grpName}`;
            const subCollapsed = collapsedGroups.has(subId);
            const sgRow = document.createElement('div');
            sgRow.className = 'tdock-row tdock-group-row tdock-native-subgroup-row';
            const sgCaret = document.createElement('button');
            sgCaret.type = 'button';
            sgCaret.className = 'tdock-caret';
            sgCaret.textContent = subCollapsed ? '▸' : '▾';
            sgCaret.setAttribute('aria-expanded', String(!subCollapsed));
            sgCaret.addEventListener('click', () => {
              if (collapsedGroups.has(subId)) collapsedGroups.delete(subId);
              else collapsedGroups.add(subId);
              renderDock(node, true);
            });
            const sgLabel = document.createElement('span');
            sgLabel.className = 'tdock-group-label';
            sgLabel.textContent = grpName;
            sgLabel.title = grpName;
            const sgCount = document.createElement('span');
            sgCount.className = 'tdock-group-count';
            sgCount.textContent = `${members.length}`;
            sgRow.append(sgCaret, sgLabel, sgCount);
            treeRows.append(sgRow);

            const sgLane = document.createElement('div');
            sgLane.className = 'tdock-lane tdock-group-lane tdock-native-lane';
            lanesRows.append(sgLane);

            if (!subCollapsed) {
              for (const m of members) {
                renderNativeRow(m.entry, m.childLabel, true);
              }
            }
          }
        } else {
          for (const entry of nativeEntries) {
            renderNativeRow(entry, entry.label, false);
          }
        }
      }
    }

    if (selectedKeys.length >= 2 && !node.locked) {
      const selTimes = selectedKeys
        .map((s) => tracks.find((t) => t.id === s.trackId)?.keys[s.keyIndex]?.atMs)
        .filter((v): v is number => typeof v === 'number');
      if (selTimes.length >= 2) {
        const minMs = Math.min(...selTimes);
        const maxMs = Math.max(...selTimes);
        if (maxMs - minMs >= 10) {
          const stretchBar = document.createElement('div');
          stretchBar.className = 'tdock-stretch-bar';
          const x1 = timeToPx(minMs);
          const x2 = timeToPx(maxMs);
          stretchBar.style.left = `${x1.toFixed(1)}px`;
          stretchBar.style.width = `${Math.max(12, x2 - x1).toFixed(1)}px`;

          const bindStretchHandle = (side: 'left' | 'right') => {
            const handle = document.createElement('button');
            handle.type = 'button';
            handle.className = `tdock-stretch-handle ${side}`;
            handle.title = '拖动等比压缩或拉长选中关键帧节奏（Time Stretch）';
            let draggingS = false;
            let startX = 0;
            let draftScale = 1;
            const anchorMs = side === 'right' ? minMs : maxMs;
            handle.addEventListener('pointerdown', (ev) => {
              if (ev.button !== 0) return;
              ev.stopPropagation();
              ev.preventDefault();
              draggingS = true;
              startX = ev.clientX;
              draftScale = 1;
              try {
                handle.setPointerCapture(ev.pointerId);
              } catch {
                /* ignore */
              }
            });
            handle.addEventListener('pointermove', (ev) => {
              if (!draggingS) return;
              const dx = ev.clientX - startX;
              const origPx = Math.max(8, x2 - x1);
              const nextPx = side === 'right' ? Math.max(8, origPx + dx) : Math.max(8, origPx - dx);
              draftScale = Math.max(0.15, Math.min(6, nextPx / origPx));
              if (side === 'right') {
                stretchBar.style.width = `${nextPx.toFixed(1)}px`;
              } else {
                stretchBar.style.left = `${(x2 - nextPx).toFixed(1)}px`;
                stretchBar.style.width = `${nextPx.toFixed(1)}px`;
              }
              showDragBadge(
                side === 'right' ? x1 + nextPx : x2 - nextPx,
                `节奏缩放 ${Math.round(draftScale * 100)}%`
              );
            });
            const finishS = async () => {
              if (!draggingS) return;
              draggingS = false;
              hideDragBadge();
              if (Math.abs(draftScale - 1) < 0.02) {
                renderDock(node, true);
                return;
              }
              const scale = draftScale;
              const snap = snapshotSelectionWithTimes(tracks, selectedKeys);
              let conflictMsg: string | null = null;
              const res = await mutateNodeSpec(
                node.id,
                (liveSpec) => {
                  if (!getEditableTracks(liveSpec, node.id)) return false;
                  const resolved = resolveSnapshotSelection(
                    getEditableTracks(liveSpec, node.id) ?? [],
                    snap
                  );
                  const stretchRes = tryStretchSelectedKeys(
                    getEditableTracks(liveSpec, node.id) ?? [],
                    resolved,
                    anchorMs,
                    scale,
                    durationMs
                  );
                  if (!stretchRes.ok) {
                    conflictMsg = stretchRes.conflictReason ?? '拉伸发生时间冲突，已取消';
                    return false;
                  }
                  return { nextSelection: stretchRes.selection };
                },
                `已等比缩放选区节奏至 ${Math.round(scale * 100)}%`
              );
              if (conflictMsg) {
                showToast(conflictMsg, 'error');
                renderDock(state.doc?.nodes.find((n) => n.id === node.id) ?? node, true, true);
              } else {
                applyPostMutation(node.id, res);
              }
            };
            handle.addEventListener('pointerup', () => void finishS());
            handle.addEventListener('pointercancel', () => {
              draggingS = false;
              hideDragBadge();
              renderDock(node, true);
            });
            return handle;
          };
          stretchBar.append(bindStretchHandle('left'), bindStretchHandle('right'));
          lanesRows.append(stretchBar);
        }
      }
    }

    const marqueeEl = document.createElement('div');
    marqueeEl.className = 'tdock-marquee';
    marqueeEl.hidden = true;
    lanesRows.append(marqueeEl);

    let marqueeActive = false;
    let mStartX = 0;
    let mStartY = 0;
    lanesRows.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return;
      if ((ev.target as HTMLElement)?.closest('.tdock-kf, .tdock-stretch-handle')) return;
      ev.preventDefault();
      root.focus({ preventScroll: true });
      marqueeActive = true;
      const rect = lanesRows.getBoundingClientRect();
      mStartX = ev.clientX - rect.left;
      mStartY = ev.clientY - rect.top;
      marqueeEl.style.left = `${mStartX}px`;
      marqueeEl.style.top = `${mStartY}px`;
      marqueeEl.style.width = '0px';
      marqueeEl.style.height = '0px';
      marqueeEl.hidden = false;
      try {
        lanesRows.setPointerCapture(ev.pointerId);
      } catch {
        /* ignore */
      }
    });
    lanesRows.addEventListener('pointermove', (ev) => {
      if (!marqueeActive) return;
      const rect = lanesRows.getBoundingClientRect();
      const curX = ev.clientX - rect.left;
      const curY = ev.clientY - rect.top;
      marqueeEl.style.left = `${Math.min(mStartX, curX)}px`;
      marqueeEl.style.top = `${Math.min(mStartY, curY)}px`;
      marqueeEl.style.width = `${Math.abs(curX - mStartX)}px`;
      marqueeEl.style.height = `${Math.abs(curY - mStartY)}px`;
    });
    const finishMarquee = (ev: PointerEvent) => {
      if (!marqueeActive) return;
      marqueeActive = false;
      marqueeEl.hidden = true;
      const rect = lanesRows.getBoundingClientRect();
      const curX = ev.clientX - rect.left;
      const curY = ev.clientY - rect.top;
      const w = Math.abs(curX - mStartX);
      const h = Math.abs(curY - mStartY);
      if (w < 6 && h < 6) {
        if (selectedKeys.length > 0) {
          selectedKeys = [];
          renderDock(node, true);
        }
        return;
      }
      const boxL = rect.left + Math.min(mStartX, curX);
      const boxR = boxL + w;
      const boxT = rect.top + Math.min(mStartY, curY);
      const boxB = boxT + h;
      const hits: KeySelectionItem[] = [];
      for (const kb of renderedKeyButtons) {
        const kr = kb.el.getBoundingClientRect();
        const cx = (kr.left + kr.right) / 2;
        const cy = (kr.top + kr.bottom) / 2;
        if (cx >= boxL && cx <= boxR && cy >= boxT && cy <= boxB) {
          hits.push({ trackId: kb.trackId, keyIndex: kb.keyIndex });
        }
      }
      selectedKeysNodeId = node.id;
      selectedKeys = hits;
      if (hits[0]) activeTrackId = hits[0].trackId;
      renderDock(node, true, true);
    };
    lanesRows.addEventListener('pointerup', finishMarquee);
    lanesRows.addEventListener('pointercancel', () => {
      marqueeActive = false;
      marqueeEl.hidden = true;
    });

    dragBadgeEl = document.createElement('div');
    dragBadgeEl.className = 'tdock-drag-badge';
    dragBadgeEl.hidden = true;

    playheadEl = document.createElement('div');
    playheadEl.className = 'tdock-playhead';
    lanesRows.append(playheadEl);

    lanesInnerEl.append(rulerWrap, lanesRows, dragBadgeEl);
    rightPaneEl.append(lanesInnerEl);

    let syncingScroll = false;
    rightPaneEl.addEventListener('scroll', () => {
      if (syncingScroll) return;
      syncingScroll = true;
      treeRows.scrollTop = rightPaneEl!.scrollTop;
      syncingScroll = false;
    });
    treeRows.addEventListener('scroll', () => {
      if (syncingScroll) return;
      syncingScroll = true;
      rightPaneEl!.scrollTop = treeRows.scrollTop;
      syncingScroll = false;
    });

    body.append(leftPane, rightPaneEl);

    if (inspectorOpen) {
      const inspEl = renderKeyframeInspectorPanel({
        node,
        tracks,
        selection: selectedKeys,
        fps,
        durationMs,
        playheadMs: player?.displayTime ?? 0,
        callbacks: {
          onSelectKey: (trackId, idx) => {
            selectedKeysNodeId = node.id;
            selectedKeys = [{ trackId, keyIndex: idx }];
            activeTrackId = trackId;
            const k = tracks.find((t) => t.id === trackId)?.keys[idx];
            if (k) player?.seek(k.atMs);
            renderDock(node, true, true);
          },
          onUpdateTime: (trackId, keyIdx, nextMs) => {
            const origAt = tracks.find((t) => t.id === trackId)?.keys[keyIdx]?.atMs ?? 0;
            const clamped = Math.max(0, Math.min(durationMs, Math.round(nextMs)));
            let conflictMsg: string | null = null;
            void mutateNodeSpec(
              node.id,
              (liveSpec) => {
                const tr = getEditableTracks(liveSpec, node.id)?.find((t) => t.id === trackId);
                if (!tr) return false;
                const li = locateKeyIndex(tr.keys, origAt, keyIdx);
                if (li < 0) return false;
                if (tr.keys.some((k, idx) => idx !== li && Math.round(k.atMs) === clamped)) {
                  conflictMsg = `目标时刻 ${clamped}ms 已有关键帧，已取消移动以防覆盖`;
                  return false;
                }
                tr.keys[li].atMs = clamped;
                tr.keys.sort((a, b) => a.atMs - b.atMs);
                const ni = tr.keys.findIndex((k) => Math.round(k.atMs) === clamped);
                return {
                  nextSelection: [{ trackId, keyIndex: ni >= 0 ? ni : li }],
                  seekMs: clamped,
                };
              },
              `关键帧时间已更新为 ${clamped}ms`
            ).then((res) => {
              if (conflictMsg) {
                showToast(conflictMsg, 'error');
                renderDock(state.doc?.nodes.find((n) => n.id === node.id) ?? node, true, true);
              } else {
                applyPostMutation(node.id, res);
              }
            });
          },
          onUpdateValue: (trackId, keyIdx, nextVal, previewOnly) => {
            const origAt = tracks.find((t) => t.id === trackId)?.keys[keyIdx]?.atMs ?? 0;
            if (previewOnly) {
              previewKeyValueOnDom(node, trackId, nextVal);
              return;
            }
            void mutateNodeSpec(
              node.id,
              (liveSpec) => {
                const tr = getEditableTracks(liveSpec, node.id)?.find((t) => t.id === trackId);
                if (!tr) return false;
                const li = locateKeyIndex(tr.keys, origAt, keyIdx);
                if (li < 0) return false;
                (tr.keys[li] as { value: unknown }).value = nextVal;
                return { nextSelection: [{ trackId, keyIndex: li }], seekMs: tr.keys[li].atMs };
              },
              '已更新关键帧参数'
            ).then((res) => {
              if (res.ok) applyPostMutation(node.id, res);
              else restoreConfirmedDom(node.id);
            });
          },
          onCancelPreview: () => {
            restoreConfirmedDom(node.id);
          },
          onUpdateEase: (trackId, keyIdx, nextEase) => {
            const origAt = tracks.find((t) => t.id === trackId)?.keys[keyIdx]?.atMs ?? 0;
            void mutateNodeSpec(
              node.id,
              (liveSpec) => {
                const tr = getEditableTracks(liveSpec, node.id)?.find((t) => t.id === trackId);
                if (!tr) return false;
                const li = locateKeyIndex(tr.keys, origAt, keyIdx);
                if (li < 0) return false;
                (tr.keys[li] as { ease?: TrackEase }).ease = nextEase;
                return { nextSelection: [{ trackId, keyIndex: li }] };
              },
              `已更新缓动曲线：${formatEaseShort(nextEase)}`
            ).then((res) => applyPostMutation(node.id, res));
          },
          onDuplicateKey: (trackId, keyIdx) => {
            const orig = tracks.find((t) => t.id === trackId)?.keys[keyIdx];
            if (!orig) return;
            let conflictMsg: string | null = null;
            let chosenMs = Math.min(durationMs, Math.round(orig.atMs + 100));
            void mutateNodeSpec(node.id, (liveSpec) => {
              const tr = getEditableTracks(liveSpec, node.id)?.find((t) => t.id === trackId);
              if (!tr) return false;
              const li = locateKeyIndex(tr.keys, orig.atMs, keyIdx);
              if (li < 0) return false;
              const occupied = new Set(tr.keys.map((k) => Math.round(k.atMs)));
              const candidates = [
                Math.min(durationMs, Math.round(orig.atMs + 100)),
                Math.min(durationMs, Math.round(orig.atMs + 50)),
                Math.max(0, Math.round(orig.atMs - 50)),
                Math.min(durationMs, Math.round(orig.atMs + 20)),
                Math.max(0, Math.round(orig.atMs - 20)),
              ];
              const freeMs = candidates.find((c) => !occupied.has(c));
              if (freeMs === undefined) {
                conflictMsg = '邻近时刻均已有关键帧，请先腾出空位再复制';
                return false;
              }
              chosenMs = freeMs;
              const dup = structuredClone(tr.keys[li]);
              dup.atMs = freeMs;
              tr.keys.push(dup as never);
              tr.keys.sort((a, b) => a.atMs - b.atMs);
              const ni = tr.keys.findIndex((k) => Math.round(k.atMs) === freeMs);
              return {
                nextSelection: [{ trackId, keyIndex: Math.max(0, ni) }],
                seekMs: freeMs,
              };
            }).then((res) => {
              if (conflictMsg) {
                showToast(conflictMsg, 'error');
              } else if (res.ok) {
                showToast(`已复制关键帧至 ${chosenMs}ms`);
                applyPostMutation(node.id, res);
              }
            });
          },
          onDeleteSelected: () => void deleteCurrentSelection(node),
          onReverseSelected: () => {
            const snap = snapshotSelectionWithTimes(tracks, selectedKeys);
            let conflictMsg: string | null = null;
            void mutateNodeSpec(
              node.id,
              (liveSpec) => {
                if (!getEditableTracks(liveSpec, node.id)) return false;
                const resolved = resolveSnapshotSelection(
                  getEditableTracks(liveSpec, node.id) ?? [],
                  snap
                );
                const revRes = tryReverseSelectedKeys(
                  getEditableTracks(liveSpec, node.id) ?? [],
                  resolved
                );
                if (!revRes.ok) {
                  conflictMsg = revRes.conflictReason ?? '倒放发生时间冲突，已取消';
                  return false;
                }
                return { nextSelection: revRes.selection };
              },
              `已倒放选中的 ${snap.length} 个关键帧`
            ).then((res) => {
              if (conflictMsg) showToast(conflictMsg, 'error');
              else applyPostMutation(node.id, res);
            });
          },
          onShiftSelected: (deltaMs) => {
            const snap = snapshotSelectionWithTimes(tracks, selectedKeys);
            let conflictMsg: string | null = null;
            void mutateNodeSpec(
              node.id,
              (liveSpec) => {
                if (!getEditableTracks(liveSpec, node.id)) return false;
                const resolved = resolveSnapshotSelection(
                  getEditableTracks(liveSpec, node.id) ?? [],
                  snap
                );
                const shiftRes = tryShiftSelectedKeys(
                  getEditableTracks(liveSpec, node.id) ?? [],
                  resolved,
                  deltaMs,
                  durationMs
                );
                if (!shiftRes.ok) {
                  conflictMsg = shiftRes.conflictReason ?? '平移发生时间冲突，已取消';
                  return false;
                }
                return { nextSelection: shiftRes.selection };
              },
              `已整体平移选区 ${deltaMs > 0 ? '+' : ''}${deltaMs}ms`
            ).then((res) => {
              if (conflictMsg) showToast(conflictMsg, 'error');
              else applyPostMutation(node.id, res);
            });
          },
          onCopySelected: () => void copyCurrentSelection(node),
          onAlignToPlayhead: (trackId, keyIdx) => {
            const targetMs = Math.max(
              0,
              Math.min(durationMs, Math.round(player?.displayTime ?? 0))
            );
            const origAt = tracks.find((t) => t.id === trackId)?.keys[keyIdx]?.atMs ?? 0;
            let conflictMsg: string | null = null;
            void mutateNodeSpec(
              node.id,
              (liveSpec) => {
                const tr = getEditableTracks(liveSpec, node.id)?.find((t) => t.id === trackId);
                if (!tr) return false;
                const li = locateKeyIndex(tr.keys, origAt, keyIdx);
                if (li < 0) return false;
                if (tr.keys.some((k, idx) => idx !== li && Math.round(k.atMs) === targetMs)) {
                  conflictMsg = `播放头时刻 ${targetMs}ms 已有关键帧，已取消对齐以防覆盖`;
                  return false;
                }
                tr.keys[li].atMs = targetMs;
                tr.keys.sort((a, b) => a.atMs - b.atMs);
                const ni = tr.keys.findIndex((k) => Math.round(k.atMs) === targetMs);
                return {
                  nextSelection: [{ trackId, keyIndex: ni >= 0 ? ni : li }],
                  seekMs: targetMs,
                };
              },
              `关键帧已对齐到播放头 (${targetMs}ms)`
            ).then((res) => {
              if (conflictMsg) showToast(conflictMsg, 'error');
              else applyPostMutation(node.id, res);
            });
          },
          onOpenAiTodo: (anchorEl) => openAiTodoPopover(node, anchorEl),
          onClose: () => {
            selectedKeys = [];
            renderDock(node, true, true);
          },
        },
      });
      if (inspEl) {
        const inspSplitter = document.createElement('div');
        inspSplitter.className = 'tdock-insp-splitter';
        inspSplitter.title = '左右拖动调节参数面板宽度';
        inspSplitter.setAttribute('role', 'separator');
        inspSplitter.setAttribute('aria-orientation', 'vertical');
        let resizingInsp = false;
        let startX = 0;
        let startW = inspDrawerWidthPx;
        inspSplitter.addEventListener('pointerdown', (ev) => {
          if (ev.button !== 0) return;
          ev.preventDefault();
          ev.stopPropagation();
          resizingInsp = true;
          startX = ev.clientX;
          startW = inspDrawerWidthPx;
          inspSplitter.dataset.active = 'true';
          try {
            inspSplitter.setPointerCapture(ev.pointerId);
          } catch {
            /* ignore */
          }
        });
        inspSplitter.addEventListener('pointermove', (ev) => {
          if (!resizingInsp) return;
          const nextW = Math.round(
            Math.max(MIN_INSP_DRAWER_W, Math.min(MAX_INSP_DRAWER_W, startW + (startX - ev.clientX)))
          );
          if (nextW === inspDrawerWidthPx) return;
          inspDrawerWidthPx = nextW;
          body.style.setProperty('--tdock-insp-w', `${inspDrawerWidthPx}px`);
        });
        const finishInsp = () => {
          if (!resizingInsp) return;
          resizingInsp = false;
          delete inspSplitter.dataset.active;
          saveWidth(DOCK_INSP_WIDTH_KEY, inspDrawerWidthPx);
          renderDock(node, true);
        };
        inspSplitter.addEventListener('pointerup', finishInsp);
        inspSplitter.addEventListener('pointercancel', finishInsp);
        inspEl.append(inspSplitter);
        body.append(inspEl);
      }
    }

    root.append(body);
    hostEl.replaceChildren(root);
    if (rightPaneEl) {
      rightPaneEl.scrollLeft = savedScrollLeft;
      rightPaneEl.scrollTop = savedScrollTop;
      treeRows.scrollTop = savedScrollTop;
    }
    if (wasDockFocused) {
      root.focus({ preventScroll: true });
    }
    syncPlayheadOnly();
    syncPoseGizmo(node);
  };

  activeShortcutBridge = {
    jumpKeyframe,
    deleteSelectedKeys: () => {
      if (!currentNode || selectedKeysNodeId !== currentNode.id || !selectedKeys.length) {
        return false;
      }
      void deleteCurrentSelection(currentNode);
      return true;
    },
    copySelectedKeys: () => {
      if (!currentNode || selectedKeysNodeId !== currentNode.id || !selectedKeys.length) {
        return false;
      }
      return copyCurrentSelection(currentNode);
    },
    pasteCopiedKeys: () => {
      if (!currentNode || !copiedKeys.length) return false;
      void pasteCopiedKeysAtPlayhead(currentNode);
      return true;
    },
    hasActiveKeySelection: () =>
      Boolean(currentNode && selectedKeysNodeId === currentNode.id && selectedKeys.length > 0),
  };

  return {
    id: 'svg-timeline-dopesheet',
    label: '多轨时间轴',
    supportsNode(node) {
      if (!node) return false;
      if (getEditableTracks(node.spec, node.id)?.length) return true;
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
      closeTodoPopover();
      gizmo.unmount();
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
      rightPaneEl = null;
      dragBadgeEl = null;
      playBtn = null;
      loopPlayBtn = null;
      readoutEl = null;
    },
  };
}
