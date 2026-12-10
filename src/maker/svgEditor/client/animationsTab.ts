/**
 * Blockbench-inspired Right-Sidebar Animations ("动画") Inspector Tab.
 *
 * - Manages independent `spec.timeline.animations[]` clips (idle, walk, run, attack, ...),
 *   each with its own duration, fps, loop mode (`loop` | `once` | `hold`), and tracks from 0ms.
 * - Backward-compatible with legacy single-timeline `segments` and CSS `@keyframes` artboards:
 *   lists playable segments immediately and upgrades cleanly to `animations[]` on "+ 新建".
 * - Zero native browser dialogs (`prompt`/`confirm`/`alert`): all creation, editing, and delete
 *   confirmations happen inline inside the panel.
 */

import type { SvgAssetSpec } from '../controls.js';
import {
  resolveActiveAnimationTimeline,
  type SvgAnimationClip,
  type SvgAnimationLoopMode,
} from '../tracksContract.js';
import type { SvgArtboardNode } from '../model.js';
import { showToast } from './api.js';
import {
  canPreviewOnionSkin,
  getArtboardDebugPreview,
  setArtboardDebugPreview,
  switchArtboardAnimation,
} from './artboardView.js';
import { inspectorBody } from './editorDom.js';
import { activeAnimations, state, timelinePlayers } from './editorState.js';
import { renderInspector } from './inspector.js';
import { mutateNodeSpec, PLAYBACK_SPEEDS } from './timelineDock.js';
import { toggleWorkbenchDock } from './workbenchShell.js';

const ANIMATION_PRESETS: ReadonlyArray<{
  id: string;
  label: string;
  durationMs: number;
  loop: SvgAnimationLoopMode;
}> = [
  { id: 'idle', label: '待机', durationMs: 1600, loop: 'loop' },
  { id: 'walk', label: '走路', durationMs: 900, loop: 'loop' },
  { id: 'run', label: '跑步', durationMs: 650, loop: 'loop' },
  { id: 'attack', label: '攻击', durationMs: 550, loop: 'once' },
  { id: 'hit', label: '受击', durationMs: 360, loop: 'once' },
];

const LOOP_LABELS: Record<SvgAnimationLoopMode, string> = {
  loop: '循环',
  once: '单次',
  hold: '定格',
};

const LOOP_CYCLE: SvgAnimationLoopMode[] = ['loop', 'once', 'hold'];

let creatingForNodeId: string | null = null;
let pendingDeleteAnimKey: string | null = null;

function sanitizeAnimationId(raw: string, existingIds: Set<string>): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  const base = cleaned || 'anim';
  if (!existingIds.has(base)) return base;
  let idx = 2;
  while (existingIds.has(`${base}_${idx}`)) idx += 1;
  return `${base}_${idx}`;
}

function formatDurationShort(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0s';
  if (ms >= 1000) {
    const sec = Math.round((ms / 1000) * 100) / 100;
    return `${sec}s`;
  }
  return `${Math.round(ms)}ms`;
}

function ensureEditableSpec(liveSpec: SvgAssetSpec): SvgAssetSpec {
  if (!liveSpec.timeline) liveSpec.timeline = { fps: 60 };
  return liveSpec;
}

export function ensureAnimationsArray(liveSpec: SvgAssetSpec): SvgAnimationClip[] {
  const spec = ensureEditableSpec(liveSpec);
  const tl = spec.timeline!;
  if (!tl.animations?.length) {
    tl.animations = [];
    // Migrate legacy segments or single-timeline tracks cleanly so nothing is lost.
    if (tl.segments && tl.segments.length > 0) {
      for (const seg of tl.segments) {
        tl.animations.push({
          id: seg.id,
          label: seg.label,
          durationMs: Math.max(1, seg.endMs - seg.startMs),
          fps: tl.fps ?? 60,
          loop: seg.loop === false ? 'once' : 'loop',
          segmentId: seg.id,
        });
      }
      if (tl.defaultSegmentId && tl.animations.some((a) => a.id === tl.defaultSegmentId)) {
        tl.defaultAnimationId = tl.defaultSegmentId;
      }
    } else if (tl.tracks && tl.tracks.length > 0) {
      tl.animations.push({
        id: 'default',
        label: '主动画',
        durationMs: Math.max(100, Math.round(tl.durationMs ?? 1200)),
        fps: tl.fps ?? 60,
        loop: 'loop',
        tracks: structuredClone(tl.tracks),
      });
      tl.defaultAnimationId = 'default';
    }
  }
  return tl.animations;
}

function makeMiniSvg(inner: string, size = 12): string {
  return `<svg width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
}

const ICONS = {
  play: makeMiniSvg('<polygon points="4.5,3 13,8 4.5,13" fill="currentColor" stroke="none"/>', 11),
  pause: makeMiniSvg(
    '<rect x="4" y="3" width="2.8" height="10" rx="0.8" fill="currentColor" stroke="none"/><rect x="9.2" y="3" width="2.8" height="10" rx="0.8" fill="currentColor" stroke="none"/>',
    11
  ),
  plus: makeMiniSvg('<path d="M8 3v10M3 8h10"/>', 12),
  copy: makeMiniSvg(
    '<rect x="5.5" y="5.5" width="7.5" height="7.5" rx="1.4"/><path d="M10.5 5.5V4a1.4 1.4 0 0 0-1.4-1.4H4A1.4 1.4 0 0 0 2.6 4v5.1A1.4 1.4 0 0 0 4 10.5h1.5"/>',
    12
  ),
  trash: makeMiniSvg(
    '<path d="M3 4.5h10M6 4.5V3.2c0-.4.3-.7.7-.7h2.6c.4 0 .7.3.7.7v1.3M5 4.5l.6 8.2c0 .5.4.8.9.8h3c.5 0 .9-.3.9-.8l.6-8.2"/>',
    12
  ),
  timeline: makeMiniSvg(
    '<rect x="2" y="3" width="12" height="10" rx="1.6"/><path d="M2 8.5h12M6 10.8h2M10 10.8h2.5"/>',
    12
  ),
};

function createDebugBar(nodeId: string) {
  const bar = document.createElement('div');
  bar.className = 'anim-debug-bar';
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', '调试预览');
  const label = document.createElement('span');
  label.textContent = '调试预览';
  bar.append(label);

  const modes = [
    ['showPivots', '枢轴', '显示画板的关节枢轴与图层 ID'],
    ['onionSkin', '洋葱皮', '显示前后 120ms 的叠影'],
    ['flipX', '镜像', '水平翻转画板预览'],
  ] as const;
  for (const [mode, text, title] of modes) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'anim-ghost-btn';
    button.textContent = text;
    const update = () => {
      const noMotion = mode === 'onionSkin' && !canPreviewOnionSkin(nodeId);
      button.title = noMotion ? '当前画板没有可采样的轨道或动画' : title;
      button.setAttribute(
        'aria-pressed',
        String(!noMotion && Boolean(getArtboardDebugPreview(nodeId)[mode]))
      );
    };
    update();
    button.addEventListener('click', () => {
      if (mode === 'onionSkin' && !canPreviewOnionSkin(nodeId)) {
        showToast('当前画板没有可采样的轨道或动画');
        return;
      }
      setArtboardDebugPreview(nodeId, { [mode]: !getArtboardDebugPreview(nodeId)[mode] });
      update();
    });
    bar.append(button);
  }

  const player = timelinePlayers.get(nodeId);
  const speed = document.createElement('select');
  speed.className = 'anim-debug-speed';
  speed.setAttribute('aria-label', '播放倍速');
  speed.title = '播放倍速';
  speed.disabled = !player?.available;
  for (const rate of PLAYBACK_SPEEDS) {
    const option = document.createElement('option');
    option.value = String(rate);
    option.textContent = `${rate}×`;
    speed.append(option);
  }
  const syncSpeed = () => {
    const value = String(player?.speed ?? 1);
    if (speed.value !== value) speed.value = value;
  };
  syncSpeed();
  speed.addEventListener('change', () =>
    timelinePlayers.get(nodeId)?.setSpeed(Number(speed.value))
  );
  bar.append(speed);
  return { bar, unsubscribe: player?.subscribe(syncSpeed) };
}

export function renderAnimationsTab(node: SvgArtboardNode): (() => void) | undefined {
  const player = timelinePlayers.get(node.id);
  const resolved = resolveActiveAnimationTimeline(node.spec, activeAnimations.get(node.id) ?? null);
  const animations = resolved.animations;
  const legacySegments = node.spec?.timeline?.segments ?? player?.segments ?? [];
  const hasNativeCss = Boolean(player && (player.animations.length > 0 || player.smil));
  const locked = Boolean(node.locked);

  const root = document.createElement('div');
  root.className = 'anim-tab';
  const debug = createDebugBar(node.id);
  root.append(debug.bar);

  // ─── 1. Header Bar ───
  const head = document.createElement('div');
  head.className = 'anim-tab-head';
  const titleWrap = document.createElement('div');
  titleWrap.className = 'anim-tab-title-wrap';
  const titleEl = document.createElement('span');
  titleEl.className = 'anim-tab-title';
  titleEl.textContent = '动画列表';
  const countEl = document.createElement('span');
  countEl.className = 'anim-tab-count';
  countEl.textContent =
    animations.length > 0
      ? `${animations.length}`
      : legacySegments.length > 0
        ? `${legacySegments.length} 片段`
        : hasNativeCss
          ? 'CSS'
          : '0';
  titleWrap.append(titleEl, countEl);

  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'anim-ghost-btn accent';
  addBtn.innerHTML = `${ICONS.plus}<span>新建</span>`;
  addBtn.disabled = locked;
  addBtn.title = locked ? '画板已锁定，请先解锁' : '新建独立动画片段（如 待机 / 走路 / 攻击）';
  addBtn.addEventListener('click', () => {
    creatingForNodeId = creatingForNodeId === node.id ? null : node.id;
    renderInspector();
  });

  head.append(titleWrap, addBtn);
  root.append(head);

  // ─── 2. Inline Create Form (No Native Prompt!) ───
  if (creatingForNodeId === node.id && !locked) {
    const form = document.createElement('div');
    form.className = 'anim-create-card';

    const presetRow = document.createElement('div');
    presetRow.className = 'anim-preset-row';
    const labelInput = document.createElement('input');
    labelInput.type = 'text';
    labelInput.className = 'anim-input';
    labelInput.placeholder = '动画名称（如：待机 / 走路 / 攻击）';
    labelInput.maxLength = 32;

    const idInput = document.createElement('input');
    idInput.type = 'text';
    idInput.className = 'anim-input mono';
    idInput.placeholder = '导出标识（如：idle / walk）';
    idInput.maxLength = 48;

    const durInput = document.createElement('input');
    durInput.type = 'number';
    durInput.className = 'anim-input mono';
    durInput.min = '100';
    durInput.max = '60000';
    durInput.step = '50';
    durInput.value = '1200';

    let draftLoop: SvgAnimationLoopMode = 'loop';
    const loopSeg = document.createElement('div');
    loopSeg.className = 'anim-loop-seg';
    const loopBtns: Array<{ mode: SvgAnimationLoopMode; btn: HTMLButtonElement }> = [];
    for (const mode of LOOP_CYCLE) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'anim-seg-btn';
      b.textContent = LOOP_LABELS[mode];
      b.setAttribute('aria-pressed', String(mode === draftLoop));
      b.addEventListener('click', () => {
        draftLoop = mode;
        for (const item of loopBtns) {
          item.btn.setAttribute('aria-pressed', String(item.mode === draftLoop));
        }
      });
      loopBtns.push({ mode, btn: b });
      loopSeg.append(b);
    }

    for (const p of ANIMATION_PRESETS) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'anim-preset-chip';
      chip.textContent = p.label;
      chip.addEventListener('click', () => {
        labelInput.value = p.label;
        idInput.value = p.id;
        durInput.value = String(p.durationMs);
        draftLoop = p.loop;
        for (const item of loopBtns) {
          item.btn.setAttribute('aria-pressed', String(item.mode === draftLoop));
        }
        labelInput.focus();
      });
      presetRow.append(chip);
    }

    const row1 = document.createElement('div');
    row1.className = 'anim-form-grid';
    row1.append(labelInput, idInput);

    const row2 = document.createElement('div');
    row2.className = 'anim-form-row';
    const durWrap = document.createElement('label');
    durWrap.className = 'anim-mini-field';
    const durLbl = document.createElement('span');
    durLbl.textContent = '时长 ms';
    durWrap.append(durLbl, durInput);
    row2.append(durWrap, loopSeg);

    const formActions = document.createElement('div');
    formActions.className = 'anim-form-actions';
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'anim-ghost-btn';
    cancelBtn.textContent = '取消';
    cancelBtn.addEventListener('click', () => {
      creatingForNodeId = null;
      renderInspector();
    });

    const createBtn = document.createElement('button');
    createBtn.type = 'button';
    createBtn.className = 'anim-primary-btn';
    createBtn.textContent = '创建动画';

    const submitCreate = async () => {
      const label = labelInput.value.trim() || '新动画';
      const dur = Math.max(100, Math.min(60000, Math.round(Number(durInput.value) || 1200)));
      let createdId = '';
      createBtn.disabled = true;
      const res = await mutateNodeSpec(
        node.id,
        (liveSpec) => {
          const list = ensureAnimationsArray(liveSpec);
          const existingIds = new Set(list.map((a) => a.id));
          createdId = sanitizeAnimationId(idInput.value || label, existingIds);
          list.push({
            id: createdId,
            label: label.slice(0, 32),
            durationMs: dur,
            fps: liveSpec.timeline?.fps ?? 60,
            loop: draftLoop,
            tracks: [],
          });
          if (!liveSpec.timeline!.defaultAnimationId) {
            liveSpec.timeline!.defaultAnimationId = createdId;
          }
          return {};
        },
        `已创建动画「${label.slice(0, 32)}」`
      );
      createBtn.disabled = false;
      if (res.ok && createdId) {
        creatingForNodeId = null;
        switchArtboardAnimation(node.id, createdId, { autoPlay: true });
      }
    };

    createBtn.addEventListener('click', () => void submitCreate());
    labelInput.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        void submitCreate();
      } else if (ev.key === 'Escape') {
        creatingForNodeId = null;
        renderInspector();
      }
    });

    formActions.append(cancelBtn, createBtn);
    form.append(presetRow, row1, row2, formActions);
    root.append(form);
    window.setTimeout(() => labelInput.focus(), 0);
  }

  // ─── 3. Animations List (Blockbench Style) ───
  const listEl = document.createElement('div');
  listEl.className = 'anim-list';
  listEl.setAttribute('role', 'listbox');
  listEl.setAttribute('aria-label', '动画列表');

  if (animations.length > 0) {
    for (const clip of animations) {
      const isActive = resolved.activeAnimationId === clip.id;
      const isPlaying = Boolean(isActive && player?.playing);
      const isDefault = node.spec?.timeline?.defaultAnimationId === clip.id;
      const loopMode: SvgAnimationLoopMode = clip.loop ?? 'loop';
      const delKey = `${node.id}:${clip.id}`;

      const row = document.createElement('div');
      row.className = 'anim-row';
      row.dataset.active = String(isActive);
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', String(isActive));

      const playIconBtn = document.createElement('button');
      playIconBtn.type = 'button';
      playIconBtn.className = 'anim-row-play';
      playIconBtn.innerHTML = isPlaying ? ICONS.pause : ICONS.play;
      playIconBtn.title = isActive
        ? isPlaying
          ? '暂停预览'
          : '继续播放'
        : `切换并播放「${clip.label}」`;
      playIconBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (isActive && player) {
          player.toggle();
          renderInspector();
        } else {
          switchArtboardAnimation(node.id, clip.id, { autoPlay: true });
        }
      });

      const info = document.createElement('div');
      info.className = 'anim-row-info';
      const nameLine = document.createElement('div');
      nameLine.className = 'anim-row-name-line';
      const nameSpan = document.createElement('span');
      nameSpan.className = 'anim-row-name';
      nameSpan.textContent = clip.label;
      nameLine.append(nameSpan);
      if (isDefault) {
        const defTag = document.createElement('span');
        defTag.className = 'anim-row-tag';
        defTag.textContent = '默认';
        nameLine.append(defTag);
      }

      const subLine = document.createElement('div');
      subLine.className = 'anim-row-sub';
      const trackCnt = clip.tracks?.length ?? 0;
      subLine.textContent = `${clip.id} · ${formatDurationShort(clip.durationMs)}${trackCnt > 0 ? ` · ${trackCnt}轨` : clip.segmentId ? ' · 片段' : ''}`;
      info.append(nameLine, subLine);

      const loopPill = document.createElement('button');
      loopPill.type = 'button';
      loopPill.className = 'anim-loop-pill';
      loopPill.dataset.mode = loopMode;
      loopPill.textContent = LOOP_LABELS[loopMode];
      loopPill.disabled = locked;
      loopPill.title = '点击切换循环模式（循环 / 单次 / 定格）';
      loopPill.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        const nextMode = LOOP_CYCLE[(LOOP_CYCLE.indexOf(loopMode) + 1) % LOOP_CYCLE.length];
        const res = await mutateNodeSpec(
          node.id,
          (liveSpec) => {
            const target = liveSpec.timeline?.animations?.find((a) => a.id === clip.id);
            if (!target) return false;
            target.loop = nextMode;
            return {};
          },
          `「${clip.label}」已设为${LOOP_LABELS[nextMode]}`
        );
        if (res.ok && isActive) {
          switchArtboardAnimation(node.id, clip.id, { autoPlay: isPlaying });
        } else if (res.ok) {
          renderInspector();
        }
      });

      const ops = document.createElement('div');
      ops.className = 'anim-row-ops';

      const dupBtn = document.createElement('button');
      dupBtn.type = 'button';
      dupBtn.className = 'anim-row-op';
      dupBtn.innerHTML = ICONS.copy;
      dupBtn.disabled = locked;
      dupBtn.title = '复制此动画';
      dupBtn.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        let copyId = '';
        const res = await mutateNodeSpec(
          node.id,
          (liveSpec) => {
            const list = ensureAnimationsArray(liveSpec);
            const src = list.find((a) => a.id === clip.id);
            if (!src) return false;
            const existingIds = new Set(list.map((a) => a.id));
            copyId = sanitizeAnimationId(`${src.id}_copy`, existingIds);
            const cloned: SvgAnimationClip = structuredClone(src);
            cloned.id = copyId;
            cloned.label = `${src.label} 副本`.slice(0, 32);
            list.push(cloned);
            return {};
          },
          `已复制动画「${clip.label}」`
        );
        if (res.ok && copyId) {
          switchArtboardAnimation(node.id, copyId, { autoPlay: false });
        }
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className =
        pendingDeleteAnimKey === delKey ? 'anim-row-op danger confirm' : 'anim-row-op danger';
      delBtn.disabled = locked || animations.length <= 1;
      if (pendingDeleteAnimKey === delKey) {
        delBtn.textContent = '确认';
        delBtn.title = '再次点击确认删除该动画';
      } else {
        delBtn.innerHTML = ICONS.trash;
        delBtn.title = animations.length <= 1 ? '至少保留 1 个动画' : '删除动画';
      }
      delBtn.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        if (pendingDeleteAnimKey !== delKey) {
          pendingDeleteAnimKey = delKey;
          renderInspector();
          return;
        }
        pendingDeleteAnimKey = null;
        let fallbackId = '';
        const res = await mutateNodeSpec(
          node.id,
          (liveSpec) => {
            const list = liveSpec.timeline?.animations;
            if (!list || list.length <= 1) return false;
            const idx = list.findIndex((a) => a.id === clip.id);
            if (idx < 0) return false;
            list.splice(idx, 1);
            fallbackId = list[Math.max(0, idx - 1)]?.id ?? list[0].id;
            if (liveSpec.timeline?.defaultAnimationId === clip.id) {
              liveSpec.timeline.defaultAnimationId = fallbackId;
            }
            return {};
          },
          `已删除动画「${clip.label}」`
        );
        if (res.ok && fallbackId) {
          switchArtboardAnimation(node.id, fallbackId, { autoPlay: false });
        }
      });

      ops.append(dupBtn, delBtn);
      row.append(playIconBtn, info, loopPill, ops);

      row.addEventListener('click', () => {
        pendingDeleteAnimKey = null;
        if (!isActive) {
          switchArtboardAnimation(node.id, clip.id, { autoPlay: true });
        } else {
          toggleWorkbenchDock(true);
        }
      });
      listEl.append(row);
    }
  } else {
    // Legacy single-timeline / CSS-animated SVG: show playable full timeline + segments!
    const allActive = !player?.segment;
    const allRow = document.createElement('div');
    allRow.className = 'anim-row';
    allRow.dataset.active = String(allActive);
    const allPlay = document.createElement('button');
    allPlay.type = 'button';
    allPlay.className = 'anim-row-play';
    allPlay.innerHTML = allActive && player?.playing ? ICONS.pause : ICONS.play;
    allPlay.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (allActive && player) {
        player.toggle();
        renderInspector();
      } else {
        switchArtboardAnimation(node.id, '__all__', { autoPlay: true });
      }
    });
    const allInfo = document.createElement('div');
    allInfo.className = 'anim-row-info';
    const allName = document.createElement('div');
    allName.className = 'anim-row-name';
    allName.textContent = hasNativeCss ? 'CSS 主动画（全长）' : '主时间轴（全长）';
    const allSub = document.createElement('div');
    allSub.className = 'anim-row-sub';
    allSub.textContent = player
      ? `${formatDurationShort(player.duration)} · ${player.trackCount || player.animations.length} 轨`
      : '暂无关键帧';
    allInfo.append(allName, allSub);
    allRow.append(allPlay, allInfo);
    allRow.addEventListener('click', () => {
      switchArtboardAnimation(node.id, '__all__', { autoPlay: true });
    });
    listEl.append(allRow);

    for (const seg of legacySegments) {
      const segActive = player?.segment?.id === seg.id;
      const segRow = document.createElement('div');
      segRow.className = 'anim-row';
      segRow.dataset.active = String(segActive);
      const segPlay = document.createElement('button');
      segPlay.type = 'button';
      segPlay.className = 'anim-row-play';
      segPlay.innerHTML = segActive && player?.playing ? ICONS.pause : ICONS.play;
      segPlay.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (segActive && player) {
          player.toggle();
          renderInspector();
        } else {
          switchArtboardAnimation(node.id, seg.id, { autoPlay: true });
        }
      });
      const segInfo = document.createElement('div');
      segInfo.className = 'anim-row-info';
      const segName = document.createElement('div');
      segName.className = 'anim-row-name';
      segName.textContent = seg.label;
      const segSub = document.createElement('div');
      segSub.className = 'anim-row-sub';
      segSub.textContent = `片段 · ${seg.startMs}–${seg.endMs}ms (${formatDurationShort(seg.endMs - seg.startMs)})`;
      segInfo.append(segName, segSub);
      const segLoop = document.createElement('span');
      segLoop.className = 'anim-loop-pill static';
      segLoop.textContent = seg.loop === false ? '单次' : '循环';
      segRow.append(segPlay, segInfo, segLoop);
      segRow.addEventListener('click', () => {
        switchArtboardAnimation(node.id, seg.id, { autoPlay: true });
      });
      listEl.append(segRow);
    }
  }

  root.append(listEl);

  // ─── 4. Active Animation Properties (Blockbench Properties Box) ───
  const activeClip = resolved.activeClip;
  if (activeClip) {
    const props = document.createElement('div');
    props.className = 'anim-props-card';

    const pHead = document.createElement('div');
    pHead.className = 'anim-props-head';
    const pTitle = document.createElement('span');
    pTitle.textContent = '当前动画属性';
    const openDockBtn = document.createElement('button');
    openDockBtn.type = 'button';
    openDockBtn.className = 'anim-ghost-btn';
    openDockBtn.innerHTML = `${ICONS.timeline}<span>时间轴</span>`;
    openDockBtn.title = '在底部时间轴编辑此动画关键帧';
    openDockBtn.addEventListener('click', () => toggleWorkbenchDock(true));
    pHead.append(pTitle, openDockBtn);
    props.append(pHead);

    const nameField = document.createElement('label');
    nameField.className = 'anim-prop-row';
    const nameLbl = document.createElement('span');
    nameLbl.textContent = '名称';
    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.className = 'anim-input';
    nameInput.value = activeClip.label;
    nameInput.disabled = locked;
    const commitName = async () => {
      const next = nameInput.value.trim().slice(0, 32);
      if (!next || next === activeClip.label) {
        nameInput.value = activeClip.label;
        return;
      }
      const res = await mutateNodeSpec(
        node.id,
        (liveSpec) => {
          const target = liveSpec.timeline?.animations?.find((a) => a.id === activeClip.id);
          if (!target) return false;
          target.label = next;
          return {};
        },
        `已重命名为「${next}」`
      );
      if (res.ok) renderInspector();
    };
    nameInput.addEventListener('change', () => void commitName());
    nameField.append(nameLbl, nameInput);

    const idField = document.createElement('label');
    idField.className = 'anim-prop-row';
    const idLbl = document.createElement('span');
    idLbl.textContent = '标识';
    const idVal = document.createElement('input');
    idVal.type = 'text';
    idVal.className = 'anim-input mono';
    idVal.value = activeClip.id;
    idVal.disabled = locked;
    const commitId = async () => {
      const raw = idVal.value.trim();
      if (!raw || raw === activeClip.id) {
        idVal.value = activeClip.id;
        return;
      }
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(raw)) {
        showToast('标识仅支持字母、数字、下划线和连字符', 'error');
        idVal.value = activeClip.id;
        return;
      }
      if (animations.some((a) => a.id === raw && a.id !== activeClip.id)) {
        showToast(`动画标识「${raw}」已存在`, 'error');
        idVal.value = activeClip.id;
        return;
      }
      const res = await mutateNodeSpec(
        node.id,
        (liveSpec) => {
          const target = liveSpec.timeline?.animations?.find((a) => a.id === activeClip.id);
          if (!target) return false;
          if (liveSpec.timeline?.defaultAnimationId === activeClip.id) {
            liveSpec.timeline.defaultAnimationId = raw;
          }
          target.id = raw;
          return {};
        },
        `动画标识已更新为 ${raw}`
      );
      if (res.ok) {
        switchArtboardAnimation(node.id, raw, { autoPlay: Boolean(player?.playing) });
      }
    };
    idVal.addEventListener('change', () => void commitId());
    idField.append(idLbl, idVal);

    const timingRow = document.createElement('div');
    timingRow.className = 'anim-form-grid';

    const durField = document.createElement('label');
    durField.className = 'anim-mini-field';
    const durSpan = document.createElement('span');
    durSpan.textContent = '时长 (ms)';
    const durIn = document.createElement('input');
    durIn.type = 'number';
    durIn.className = 'anim-input mono';
    durIn.min = '100';
    durIn.max = '60000';
    durIn.step = '50';
    durIn.value = String(Math.round(activeClip.durationMs));
    durIn.disabled = locked;
    durIn.addEventListener('change', async () => {
      const nextDur = Math.max(
        100,
        Math.min(60000, Math.round(Number(durIn.value) || activeClip.durationMs))
      );
      if (nextDur === activeClip.durationMs) return;
      const res = await mutateNodeSpec(
        node.id,
        (liveSpec) => {
          const target = liveSpec.timeline?.animations?.find((a) => a.id === activeClip.id);
          if (!target) return false;
          target.durationMs = nextDur;
          return {};
        },
        `时长已调整为 ${nextDur}ms`
      );
      if (res.ok)
        switchArtboardAnimation(node.id, activeClip.id, { autoPlay: Boolean(player?.playing) });
    });
    durField.append(durSpan, durIn);

    const fpsField = document.createElement('label');
    fpsField.className = 'anim-mini-field';
    const fpsSpan = document.createElement('span');
    fpsSpan.textContent = '帧率 (FPS)';
    const fpsIn = document.createElement('input');
    fpsIn.type = 'number';
    fpsIn.className = 'anim-input mono';
    fpsIn.min = '1';
    fpsIn.max = '120';
    fpsIn.step = '1';
    fpsIn.value = String(Math.round(activeClip.fps ?? node.spec?.timeline?.fps ?? 60));
    fpsIn.disabled = locked;
    fpsIn.addEventListener('change', async () => {
      const nextFps = Math.max(1, Math.min(120, Math.round(Number(fpsIn.value) || 60)));
      const res = await mutateNodeSpec(
        node.id,
        (liveSpec) => {
          const target = liveSpec.timeline?.animations?.find((a) => a.id === activeClip.id);
          if (!target) return false;
          target.fps = nextFps;
          return {};
        },
        `帧率已设为 ${nextFps}fps`
      );
      if (res.ok)
        switchArtboardAnimation(node.id, activeClip.id, { autoPlay: Boolean(player?.playing) });
    });
    fpsField.append(fpsSpan, fpsIn);
    timingRow.append(durField, fpsField);

    const propFooter = document.createElement('div');
    propFooter.className = 'anim-props-footer';

    const setDefBtn = document.createElement('button');
    setDefBtn.type = 'button';
    setDefBtn.className = 'anim-ghost-btn';
    const alreadyDef = node.spec?.timeline?.defaultAnimationId === activeClip.id;
    setDefBtn.textContent = alreadyDef ? '已是默认动画' : '设为默认';
    setDefBtn.disabled = locked || alreadyDef;
    setDefBtn.addEventListener('click', async () => {
      const res = await mutateNodeSpec(
        node.id,
        (liveSpec) => {
          if (!liveSpec.timeline) return false;
          liveSpec.timeline.defaultAnimationId = activeClip.id;
          return {};
        },
        `已将「${activeClip.label}」设为默认动画`
      );
      if (res.ok) renderInspector();
    });

    const copyAiBtn = document.createElement('button');
    copyAiBtn.type = 'button';
    copyAiBtn.className = 'anim-ghost-btn accent';
    copyAiBtn.textContent = '复制 AI 制作此动作指令';
    copyAiBtn.addEventListener('click', () => {
      const layerIds = (node.layers ?? [])
        .map((l) => l.id)
        .filter(Boolean)
        .slice(0, 18)
        .join(', ');
      const prompt = [
        `请为画布 SVG 画板制作独立动画「${activeClip.label}」(id=${activeClip.id})：`,
        `- canvasId: ${state.doc?.id || ''}`,
        `- artboardId: ${node.id} (${node.title})`,
        `- 目标动画位置: spec.timeline.animations[id="${activeClip.id}"].tracks`,
        `- 时长/循环: ${activeClip.durationMs}ms / ${activeClip.loop ?? 'loop'} / ${activeClip.fps ?? 60}fps`,
        layerIds ? `- 可用部件图层 ID: ${layerIds}` : '',
        `要求：请仅写入该动画的 tracks（从 0ms 开始），不要覆盖 animations 数组里的其他动作。`,
      ]
        .filter(Boolean)
        .join('\n');
      void navigator.clipboard?.writeText(prompt).then(
        () => showToast(`已复制「${activeClip.label}」的 AI 动画制作指令`),
        () => showToast('复制失败', 'error')
      );
    });

    propFooter.append(setDefBtn, copyAiBtn);
    props.append(nameField, idField, timingRow, propFooter);
    root.append(props);
  } else {
    const tip = document.createElement('div');
    tip.className = 'anim-legacy-hint';
    tip.textContent =
      '当前画板尚未拆分独立动画。点击右上角「+ 新建」可添加待机、走路、攻击等独立动画，并在右栏直接切换预览与在底部时间轴分别编辑轨道。';
    root.append(tip);
  }

  inspectorBody.append(root);
  return debug.unsubscribe;
}
