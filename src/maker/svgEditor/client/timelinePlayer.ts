import { subscribeFrame, unsubscribeFrame } from './frameTicker.js';
import {
  advanceTime,
  captureCssAnimations,
  resolveDurationMs,
  resolveLoopMode,
  resolveSegment,
  resolveTimelineSegments,
  type TimelineSegment,
} from '../boardRuntime.js';
export type { TimelineSegment } from '../boardRuntime.js';
import type { SvgTimelineTrack } from '../tracksContract.js';

export interface TimelineSpec {
  fps?: number;
  durationMs?: number;
  defaultSegmentId?: string;
  segments?: TimelineSegment[];
  tracks?: SvgTimelineTrack[];
  defaultAnimationId?: string;
}

export type TimelinePoseReason = 'sync' | 'tick';

function prefersReducedMotion(): boolean {
  try {
    return (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  } catch {
    return false;
  }
}

export function advanceTimeline(time: number, start: number, end: number, loop: boolean) {
  return advanceTime(time, start, end, loop ? 'loop' : 'once');
}

export function timelineFrame(ms: number, fps = 60) {
  return Math.round((ms * fps) / 1000);
}

const SPEEDS = [0.25, 0.5, 1, 2];
const DEFAULT_DURATION = 1000;
let nextPlayerInstanceId = 0;

export interface KeyframeTickSummary {
  atMs: number;
  summary: string;
}

function collectKeyframeTicks(tracks?: SvgTimelineTrack[]): KeyframeTickSummary[] {
  if (!tracks?.length) return [];
  const grouped = new Map<number, Set<string>>();
  for (const track of tracks) {
    const targetRef = track.property === 'affineClip' ? track.controlId : track.targetId;
    const label = `${targetRef}.${track.property}`;
    for (const key of track.keys) {
      if (!Number.isFinite(key.atMs)) continue;
      const t = Math.max(0, Math.round(key.atMs));
      let set = grouped.get(t);
      if (!set) {
        set = new Set();
        grouped.set(t, set);
      }
      set.add(label);
    }
  }
  return Array.from(grouped.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([atMs, labels]) => ({
      atMs,
      summary:
        Array.from(labels).slice(0, 4).join(' · ') +
        (labels.size > 4 ? ` +${labels.size - 4}` : ''),
    }));
}

export class NativeTimelinePlayer {
  readonly segments: TimelineSegment[];
  readonly fps: number;
  readonly available: boolean;
  readonly duration: number;
  readonly smil: boolean;
  readonly animations: Animation[];
  readonly naturalLoop: boolean;
  readonly activeAnimationId?: string;
  readonly hasTracks: boolean;
  readonly trackCount: number;
  readonly keyframeTicks: readonly KeyframeTickSummary[];
  segment?: TimelineSegment;
  time: number;
  poseGeneration = 0;
  speed = 1;
  playing = true;
  private active = false;
  get isActive(): boolean {
    return this.active;
  }
  private frozen = false;
  private _basePreviewMode = false;
  private startedAt: number | undefined;
  private readonly tickerKey = `tl:${++nextPlayerInstanceId}`;
  private listeners = new Set<() => void>();
  private customCoverTime?: number | null;
  private resolvedAutoCoverTime?: number | null;
  onSeek?: (time: number) => void;
  onPose?: (time: number, reason: TimelinePoseReason) => void;
  onPlayStateChange?: (playing: boolean) => void;
  onBasePreviewChange?: (baseMode: boolean) => void;

  constructor(
    private readonly svg: SVGSVGElement,
    spec?: TimelineSpec,
    coverTime?: number | null,
    declaredDuration = 0,
    loopMode?: 'loop' | 'once' | 'hold'
  ) {
    this.animations = captureCssAnimations(svg);
    const smilElements = Array.from(
      svg.querySelectorAll('animate, animateTransform, animateMotion, set')
    );
    this.smil = smilElements.length > 0 && typeof svg.setCurrentTime === 'function';
    this.activeAnimationId = spec?.defaultAnimationId;
    this.hasTracks = Boolean(spec?.tracks?.length);
    this.trackCount = spec?.tracks?.length ?? 0;
    this.keyframeTicks = collectKeyframeTicks(spec?.tracks);
    this.available = Boolean(
      spec || this.animations.length || this.smil || declaredDuration > 0 || this.hasTracks
    );
    this.fps = spec?.fps && spec.fps > 0 ? spec.fps : 60;
    this.segments = resolveTimelineSegments(spec?.segments);
    this.segment = resolveSegment(this.segments, spec?.defaultSegmentId);
    this.customCoverTime = coverTime;
    this.time = this.start;
    this.displayTime = this.start;
    if (prefersReducedMotion()) this.playing = false;

    this.duration = resolveDurationMs(svg, this.animations, {
      ...spec,
      segments: this.segments,
      declaredDuration,
      fallback: DEFAULT_DURATION,
    });
    this.naturalLoop =
      resolveLoopMode(svg, this.animations, {
        mode: loopMode,
        tracks: spec?.tracks,
        declaredOnly:
          !spec?.durationMs && !this.animations.length && !this.smil && declaredDuration > 0,
      }) === 'loop';
    if (this.available) this.syncMedia(this.coverTime);
  }

  private _previewFps: number | null = null;
  private _workRange: { startMs: number; endMs: number } | null = null;
  private _loopOverride: boolean | null = null;

  get previewFps(): number | null {
    return this._previewFps;
  }

  setPreviewFps(fps: number | null) {
    const next =
      typeof fps === 'number' && Number.isFinite(fps) && fps > 0 ? Math.round(fps) : null;
    if (this._previewFps === next) return;
    this._previewFps = next;
    for (const listener of this.listeners) listener();
  }

  get workRange(): { startMs: number; endMs: number } | null {
    return this._workRange;
  }

  setWorkRange(range: { startMs: number; endMs: number } | null) {
    if (range) {
      const a = Math.max(
        0,
        Math.min(this.duration, Math.round(Math.min(range.startMs, range.endMs)))
      );
      const b = Math.max(
        0,
        Math.min(this.duration, Math.round(Math.max(range.startMs, range.endMs)))
      );
      this._workRange = b - a >= 20 ? { startMs: a, endMs: b } : null;
    } else {
      this._workRange = null;
    }
    if (
      this._workRange &&
      (this.time < this._workRange.startMs || this.time > this._workRange.endMs)
    ) {
      this.time = this._workRange.startMs;
    }
    this.reconcile();
  }

  get start() {
    if (this._workRange) return this._workRange.startMs;
    return this.segment?.startMs ?? 0;
  }
  get coverTime() {
    return this.customCoverTime ?? this.resolvedAutoCoverTime ?? this.duration / 2;
  }

  get hasCustomCover() {
    return this.customCoverTime != null;
  }

  get basePreviewMode() {
    return this._basePreviewMode;
  }

  setBasePreviewMode(enabled: boolean) {
    if (this._basePreviewMode === enabled) return;
    if (enabled) this.captureTime();
    this._basePreviewMode = enabled;
    this.onBasePreviewChange?.(enabled);
    this.reconcile();
  }

  setResolvedAutoCoverTime(time?: number | null) {
    const next = typeof time === 'number' && Number.isFinite(time) ? time : null;
    if ((this.resolvedAutoCoverTime ?? null) === next) return;
    this.resolvedAutoCoverTime = next;
    if (!this.hasCustomCover && !this.active && this.available && !this._basePreviewMode) {
      this.syncMedia(this.coverTime);
    }
    this.emit(this.displayTime);
  }

  setCoverTime(time?: number | null) {
    if ((this.customCoverTime ?? null) === (time ?? null)) return;
    this.customCoverTime = time;
    if (!this.active && this.available && !this._basePreviewMode) this.syncMedia(this.coverTime);
    for (const listener of this.listeners) listener();
  }
  get end() {
    if (this._workRange) return this._workRange.endMs;
    return this.segment?.endMs ?? this.duration;
  }
  get loop() {
    if (this._workRange) return true;
    if (this._loopOverride !== null) return this._loopOverride;
    return this.segment ? Boolean(this.segment.loop) : this.naturalLoop;
  }

  setLoop(enabled: boolean) {
    this.captureTime();
    this._loopOverride = enabled;
    if (enabled && !this.playing && this.time >= this.end) {
      this.time = this.start;
      this.playing = true;
      this.onPlayStateChange?.(true);
    }
    this.reconcile();
    for (const listener of this.listeners) listener();
  }

  toggleLoop() {
    this.setLoop(!this.loop);
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  setActivity(active: boolean, frozen: boolean) {
    if (active === this.active && frozen === this.frozen) return;
    this.captureTime();
    this.active = active;
    this.frozen = frozen;
    this.reconcile();
  }

  setSpeed(speed: number) {
    this.captureTime();
    this.speed = speed;
    this.reconcile();
  }

  toggle() {
    this.captureTime();
    if (this._basePreviewMode) {
      this._basePreviewMode = false;
      this.onBasePreviewChange?.(false);
    }
    this.playing = !this.playing;
    if (this.playing && (this.time < this.start || this.time >= this.end)) this.time = this.start;
    this.onPlayStateChange?.(this.playing);
    this.reconcile();
  }

  pause() {
    this.captureTime();
    if (!this.playing) return;
    this.playing = false;
    this.onPlayStateChange?.(false);
    this.reconcile();
  }

  selectSegment(segmentId?: string) {
    this._workRange = null;
    if (segmentId === undefined) {
      this.segment = undefined;
    } else {
      const segment = resolveSegment(this.segments, segmentId);
      if (!segment) return false;
      this.segment = segment;
    }
    this.time = this.start;
    this.reconcile();
    return true;
  }

  replay(segmentId?: string) {
    if (segmentId !== undefined) {
      const segment = resolveSegment(this.segments, segmentId);
      if (!segment) return false;
      this._workRange = null;
      this.segment = segment;
    }
    if (this._basePreviewMode) {
      this._basePreviewMode = false;
      this.onBasePreviewChange?.(false);
    }
    this.time = this.start;
    this.playing = true;
    this.onPlayStateChange?.(true);
    this.reconcile();
    return true;
  }

  seek(time: number) {
    if (this._basePreviewMode) {
      this._basePreviewMode = false;
      this.onBasePreviewChange?.(false);
    }
    const wasPlaying = this.playing;
    this.playing = false;
    const maxEnd = Math.max(this.duration, this.end);
    this.time = Math.max(0, Math.min(maxEnd, time));
    if (wasPlaying) this.onPlayStateChange?.(false);
    this.reconcile();
    this.onSeek?.(this.time);
  }

  setPoseSink(sink?: (time: number, reason: TimelinePoseReason) => void) {
    this.onPose = sink;
    if (sink && this.available && !this._basePreviewMode) {
      sink(this.active ? this.time : this.coverTime, 'sync');
    }
  }

  dispose() {
    unsubscribeFrame(this.tickerKey);
    this.listeners.clear();
  }

  private resolveChainedSegment(): TimelineSegment | undefined {
    const nextId = this.segment?.nextSegmentId;
    if (!nextId) return undefined;
    return nextId === this.segment?.id ? undefined : resolveSegment(this.segments, nextId);
  }

  private captureTime() {
    if (this.startedAt === undefined) return;
    const next = advanceTimeline(
      this.time + Math.max(0, performance.now() - this.startedAt) * this.speed,
      this.start,
      this.end,
      this.loop
    );
    this.startedAt = undefined;
    if (next.ended) {
      const chained = this.resolveChainedSegment();
      if (chained) {
        this.segment = chained;
        this.time = chained.startMs;
        this.playing = true;
        return;
      }
      this.time = next.time;
      this.playing = false;
      return;
    }
    this.time = next.time;
  }

  private reconcile() {
    unsubscribeFrame(this.tickerKey);
    this.startedAt = undefined;
    if (!this.available) return;
    if (this._basePreviewMode) {
      this.syncMedia(0, false, true);
      this.emit(this.time);
      return;
    }
    const running = this.active && !this.frozen && this.playing;
    this.syncMedia(this.active ? this.time : this.coverTime, running);
    this.emit(this.active ? this.time : this.coverTime);
    if (!running) return;
    this.startedAt = performance.now();
    subscribeFrame(this.tickerKey, this.tick);
  }

  private readonly tick = (now: number) => {
    if (this.startedAt === undefined || this._basePreviewMode) return;
    const elapsed = this.time + Math.max(0, now - this.startedAt) * this.speed;
    const next = advanceTimeline(elapsed, this.start, this.end, this.loop);
    if (next.ended) {
      const chained = this.resolveChainedSegment();
      if (chained) {
        this.segment = chained;
        this.time = chained.startMs;
        this.playing = true;
        this.reconcile();
        return;
      }
      this.time = next.time;
      this.playing = false;
      this.onPlayStateChange?.(false);
      this.reconcile();
      return;
    }
    if (next.time !== elapsed) {
      this.time = next.time;
      this.playing = true;
      this.reconcile();
      return;
    }
    const poseTime =
      this._previewFps && this._previewFps > 0
        ? Math.floor(next.time / (1000 / this._previewFps)) * (1000 / this._previewFps)
        : next.time;
    if (this.smil && this.speed !== 1) this.svg.setCurrentTime(poseTime / 1000);
    this.poseGeneration++;
    this.onPose?.(poseTime, 'tick');
    this.emit(next.time);
  };

  private syncMedia(time: number, running = false, suppressPose = false) {
    this.poseGeneration++;
    for (const animation of this.animations) {
      animation.playbackRate = this.speed;
      if (running) animation.play();
      else animation.pause();
      animation.currentTime = time;
    }
    if (this.smil) {
      this.svg.pauseAnimations();
      this.svg.setCurrentTime(time / 1000);
      if (running && this.speed === 1) this.svg.unpauseAnimations();
    }
    if (!suppressPose) this.onPose?.(time, 'sync');
  }

  private emit(time = this.time) {
    this.displayTime = time;
    for (const listener of this.listeners) listener();
  }

  displayTime = 0;
}

export function renderNativeTimeline(
  host: HTMLElement,
  player?: NativeTimelinePlayer,
  cover?: { locked: boolean; icon: SVGSVGElement; save: (time: number | null) => void }
) {
  if (!player?.available) return;
  const panel = document.createElement('section');
  panel.className = 'qa-section native-timeline';
  panel.setAttribute('aria-label', '原生动效时间轴');
  const metaBar = document.createElement('div');
  metaBar.className = 'timeline-meta-bar';
  const metaPills = document.createElement('div');
  metaPills.className = 'timeline-meta-pills';
  const fpsPill = document.createElement('span');
  fpsPill.className = 'timeline-meta-pill';
  fpsPill.textContent = `${Math.round(player.fps)} fps`;
  metaPills.append(fpsPill);
  if (player.trackCount > 0) {
    const trackPill = document.createElement('span');
    trackPill.className = 'timeline-meta-pill accent';
    trackPill.textContent = `${player.trackCount} 轨道 · ${player.keyframeTicks.length} 关键帧`;
    metaPills.append(trackPill);
  }
  const shortcutHint = document.createElement('span');
  shortcutHint.className = 'timeline-shortcut-hint';
  shortcutHint.textContent = 'K 播/停 · ,/. 逐帧';
  shortcutHint.title = 'K：播放/暂停 · , / .：单帧步进（Shift 跳 5 帧）· Shift+B：切换底稿/动效';
  metaBar.append(metaPills, shortcutHint);

  const transport = document.createElement('div');
  transport.className = 'anim-bar';
  const makeButton = (label: string, action: () => void, klass = 'speed-pill') => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = klass;
    button.textContent = label;
    button.addEventListener('click', action);
    return button;
  };
  const play = makeButton('暂停', () => player.toggle(), 'anim-play-btn');
  play.title = '播放 / 暂停（快捷键 K）';
  const replayBtn = makeButton(
    '↺ 重播',
    () => {
      replayBtn.dataset.flash = 'true';
      window.setTimeout(() => {
        delete replayBtn.dataset.flash;
      }, 240);
      player.replay();
    },
    'action-btn compact'
  );
  const loopToggleBtn = makeButton('↻ 循环', () => player.toggleLoop(), 'action-btn compact');
  loopToggleBtn.title = '切换循环播放';
  transport.append(play, replayBtn, loopToggleBtn);
  const speeds = document.createElement('div');
  speeds.className = 'seg-group compact';
  speeds.setAttribute('role', 'radiogroup');
  speeds.setAttribute('aria-label', '播放倍速');
  const rateButtons = SPEEDS.map((rate) => {
    const b = makeButton(rate + '×', () => player.setSpeed(rate), 'seg-btn');
    b.setAttribute('role', 'radio');
    return b;
  });
  speeds.append(...rateButtons);
  transport.append(speeds);

  const scrubWrap = document.createElement('div');
  scrubWrap.className = 'timeline-scrub-wrap';
  const scrub = document.createElement('input');
  scrub.type = 'range';
  scrub.className = 'timeline-scrub-input';
  scrub.step = 'any';
  scrub.setAttribute('aria-label', '动效进度');
  scrub.title = '拖动定位时间 · 聚焦时可用 ←/→ 逐帧（Shift×5）';
  const scrubTickerKey = `tl-scrub:${++nextPlayerInstanceId}`;
  let pendingScrubMs: number | null = null;
  const flushScrub = () => {
    unsubscribeFrame(scrubTickerKey);
    if (pendingScrubMs === null) return;
    const target = pendingScrubMs;
    pendingScrubMs = null;
    player.seek(target);
  };
  scrub.addEventListener('input', () => {
    pendingScrubMs = scrub.valueAsNumber;
    if (typeof requestAnimationFrame !== 'function') {
      flushScrub();
      return;
    }
    subscribeFrame(scrubTickerKey, flushScrub);
  });
  scrub.addEventListener('change', flushScrub);
  scrub.addEventListener('pointerup', flushScrub);
  scrub.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      const frameMs = 1000 / Math.max(1, player.fps);
      const stepMs = event.shiftKey ? frameMs * 5 : frameMs;
      const dir = event.key === 'ArrowRight' ? 1 : -1;
      player.seek(player.displayTime + dir * stepMs);
    } else if (event.key === ' ') {
      event.preventDefault();
      player.toggle();
    }
  });
  const markerRail = document.createElement('div');
  markerRail.className = 'timeline-marker-rail';
  const coverPin = document.createElement('span');
  coverPin.className = 'timeline-cover-pin';
  coverPin.hidden = true;
  const kfLayer = document.createElement('div');
  kfLayer.className = 'timeline-kf-layer';
  markerRail.append(coverPin, kfLayer);
  scrubWrap.append(scrub, markerRail);

  panel.addEventListener('keydown', (event) => {
    if (event.key === ' ' && event.target === panel) {
      event.preventDefault();
      player.toggle();
    }
  });
  const readout = document.createElement('output');
  const coverActions = document.createElement('div');
  coverActions.className = 'timeline-cover-actions';
  const coverStatus = document.createElement('span');
  const saveCover = makeButton(
    '设当前帧为封面',
    () => {
      const current = player.displayTime;
      player.seek(current);
      cover?.save(current);
    },
    'action-btn compact'
  );
  if (cover) saveCover.prepend(cover.icon);
  saveCover.disabled = Boolean(cover?.locked);
  const clearCover = makeButton('恢复自动', () => cover?.save(null), 'action-btn compact');
  clearCover.disabled = Boolean(cover?.locked);
  coverActions.append(saveCover, clearCover, coverStatus);
  const segmentList = document.createElement('div');
  segmentList.className = 'chip-grid';
  const segments = player.segments.map((seg) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'segment-btn';
    const badge = document.createElement('span');
    badge.className = 'segment-mode';
    badge.textContent = seg.loop ? '↻' : seg.nextSegmentId ? '↪' : '⇥';
    if (seg.nextSegmentId) {
      const target = player.segments.find((s) => s.id === seg.nextSegmentId);
      if (target) b.title = `播完自动衔接：${target.label}`;
    }
    const lbl = document.createElement('span');
    lbl.textContent = seg.label;
    const ms = document.createElement('span');
    ms.className = 'segment-ms';
    ms.textContent = `${seg.startMs}–${seg.endMs}ms`;
    b.append(badge, lbl, ms);
    b.addEventListener('click', () => {
      b.dataset.flash = 'true';
      window.setTimeout(() => {
        delete b.dataset.flash;
      }, 240);
      player.replay(seg.id);
    });
    return b;
  });
  segmentList.append(...segments);
  panel.append(metaBar, transport, scrubWrap, readout);
  if (cover) panel.append(coverActions);
  if (segments.length) panel.append(segmentList);
  host.append(panel);
  let lastPlaying: boolean | undefined;
  let lastLoop: boolean | undefined;
  let lastSpeed: number | undefined;
  let lastSegment: TimelineSegment | undefined | null = null;
  let lastStart: number | undefined;
  let lastEnd: number | undefined;
  let lastHasCustomCover: boolean | undefined;
  let lastCoverMs: number | undefined;
  let lastReadout = '';
  let lastScrubVal = '';
  let lastScrubPct = '';
  const rebuildKeyframeTicks = (start: number, end: number) => {
    kfLayer.replaceChildren();
    const span = Math.max(1, end - start);
    const inRange = player.keyframeTicks.filter((kf) => kf.atMs >= start && kf.atMs <= end);
    const maxTicks = 60;
    const stride = inRange.length > maxTicks ? Math.ceil(inRange.length / maxTicks) : 1;
    for (let i = 0; i < inRange.length; i += stride) {
      const kf = inRange[i];
      const pct = Math.max(0, Math.min(100, ((kf.atMs - start) / span) * 100));
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'timeline-kf-marker';
      dot.style.left = `${pct.toFixed(2)}%`;
      dot.title = `关键帧 ${kf.atMs}ms · ${kf.summary}（点击跳转）`;
      dot.setAttribute('aria-label', `跳转到关键帧 ${kf.atMs} 毫秒`);
      dot.addEventListener('click', () => player.seek(kf.atMs));
      kfLayer.append(dot);
    }
  };
  const draw = () => {
    if (!panel.isConnected) {
      unsubscribeFrame(scrubTickerKey);
      unsubscribe();
      return;
    }
    if (lastPlaying !== player.playing) {
      lastPlaying = player.playing;
      play.textContent = player.playing ? '⏸ 暂停' : '▶ 播放';
      play.setAttribute('aria-pressed', String(player.playing));
    }
    if (lastLoop !== player.loop) {
      lastLoop = player.loop;
      loopToggleBtn.setAttribute('aria-pressed', String(player.loop));
      loopToggleBtn.dataset.active = String(player.loop);
      loopToggleBtn.textContent = player.loop ? '↻ 循环中' : '↻ 单次';
    }
    if (lastSpeed !== player.speed) {
      lastSpeed = player.speed;
      rateButtons.forEach((button, i) => {
        const active = player.speed === SPEEDS[i];
        button.setAttribute('aria-checked', String(active));
        button.setAttribute('aria-pressed', String(active));
      });
    }
    if (lastSegment !== player.segment) {
      lastSegment = player.segment;
      segments.forEach((button, i) =>
        button.setAttribute('aria-pressed', String(player.segment === player.segments[i]))
      );
    }
    const rangeChanged = lastStart !== player.start || lastEnd !== player.end;
    if (lastStart !== player.start) {
      lastStart = player.start;
      scrub.min = String(player.start);
    }
    if (lastEnd !== player.end) {
      lastEnd = player.end;
      scrub.max = String(player.end);
    }
    if (rangeChanged) {
      rebuildKeyframeTicks(player.start, player.end);
    }
    const nextScrub = String(player.displayTime);
    if (lastScrubVal !== nextScrub) {
      lastScrubVal = nextScrub;
      scrub.value = nextScrub;
    }
    const span = Math.max(1, player.end - player.start);
    const pct = Math.max(0, Math.min(100, ((player.displayTime - player.start) / span) * 100));
    const pctStr = `${pct.toFixed(2)}%`;
    if (lastScrubPct !== pctStr) {
      lastScrubPct = pctStr;
      scrubWrap.style.setProperty('--scrub-pct', pctStr);
    }
    const nextReadout = `F ${timelineFrame(player.displayTime, player.fps)} / ${timelineFrame(player.end, player.fps)} · ${Math.round(player.displayTime)}ms`;
    if (lastReadout !== nextReadout) {
      lastReadout = nextReadout;
      readout.value = nextReadout;
    }
    const coverMs = Math.round(player.coverTime);
    if (rangeChanged || lastHasCustomCover !== player.hasCustomCover || lastCoverMs !== coverMs) {
      lastHasCustomCover = player.hasCustomCover;
      lastCoverMs = coverMs;
      clearCover.hidden = !player.hasCustomCover;
      coverStatus.textContent = player.hasCustomCover
        ? `封面 ${coverMs} ms`
        : `封面 · 自动 (${coverMs} ms)`;
      const inCoverRange = coverMs >= player.start && coverMs <= player.end;
      coverPin.hidden = !inCoverRange;
      if (inCoverRange) {
        const coverPct = Math.max(0, Math.min(100, ((coverMs - player.start) / span) * 100));
        coverPin.style.left = `${coverPct.toFixed(2)}%`;
        coverPin.dataset.custom = String(player.hasCustomCover);
        coverPin.title = player.hasCustomCover
          ? `自定义封面帧：${coverMs}ms`
          : `自动封面帧：${coverMs}ms`;
      }
    }
  };
  const unsubscribe = player.subscribe(draw);
  draw();
  return () => {
    unsubscribeFrame(scrubTickerKey);
    unsubscribe();
  };
}
