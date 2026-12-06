import { subscribeFrame, unsubscribeFrame } from './frameTicker.js';
import { nativeMotionDuration } from '../animationDuration.js';

export interface TimelineSegment {
  id: string;
  label: string;
  startMs: number;
  endMs: number;
  loop?: boolean;
  nextSegmentId?: string;
}

export interface TimelineSpec {
  fps?: number;
  durationMs?: number;
  defaultSegmentId?: string;
  segments?: TimelineSegment[];
}

export function advanceTimeline(time: number, start: number, end: number, loop: boolean) {
  if (time < end) return { time, ended: false };
  return loop && end > start
    ? { time: start + ((time - start) % (end - start)), ended: false }
    : { time: end, ended: true };
}

export function timelineFrame(ms: number, fps = 60) {
  return Math.round((ms * fps) / 1000);
}

const SPEEDS = [0.25, 0.5, 1, 2];
const DEFAULT_DURATION = 1000;
let nextPlayerInstanceId = 0;

export class NativeTimelinePlayer {
  readonly segments: TimelineSegment[];
  readonly fps: number;
  readonly available: boolean;
  readonly duration: number;
  readonly smil: boolean;
  readonly animations: Animation[];
  readonly naturalLoop: boolean;
  segment?: TimelineSegment;
  time: number;
  speed = 1;
  playing = true;
  private active = false;
  private frozen = false;
  private startedAt: number | undefined;
  private readonly tickerKey = `tl:${++nextPlayerInstanceId}`;
  private listeners = new Set<() => void>();
  private customCoverTime?: number | null;
  onSeek?: (time: number) => void;

  constructor(
    private readonly svg: SVGSVGElement,
    spec?: TimelineSpec,
    coverTime?: number | null,
    declaredDuration = 0
  ) {
    this.animations = svg.getAnimations?.({ subtree: true }) ?? [];
    const smilElements = Array.from(
      svg.querySelectorAll('animate, animateTransform, animateMotion, set')
    );
    this.smil = smilElements.length > 0 && typeof svg.setCurrentTime === 'function';
    this.available = Boolean(spec || this.animations.length || this.smil || declaredDuration > 0);
    this.fps = spec?.fps && spec.fps > 0 ? spec.fps : 60;
    this.segments =
      spec?.segments?.filter((seg) => seg.startMs >= 0 && seg.endMs > seg.startMs) ?? [];
    this.segment = this.segments.find((seg) => seg.id === spec?.defaultSegmentId);
    this.customCoverTime = coverTime;
    this.time = this.start;
    this.displayTime = this.start;

    const timings = this.animations.map((animation) => animation.effect?.getComputedTiming());
    this.duration = Math.max(
      spec?.durationMs ||
        declaredDuration ||
        nativeMotionDuration(svg, this.animations) ||
        DEFAULT_DURATION,
      ...this.segments.map((seg) => seg.endMs)
    );
    this.naturalLoop =
      !spec?.durationMs &&
      (timings.some((timing) => timing?.iterations === Infinity) ||
        smilElements.some((el) => el.getAttribute('repeatCount') === 'indefinite') ||
        (!this.animations.length && !this.smil && declaredDuration > 0));
    if (this.available) this.syncMedia(this.coverTime);
  }

  get start() {
    return this.segment?.startMs ?? 0;
  }
  get coverTime() {
    return this.customCoverTime ?? this.duration / 2;
  }

  get hasCustomCover() {
    return this.customCoverTime != null;
  }

  setCoverTime(time?: number | null) {
    if ((this.customCoverTime ?? null) === (time ?? null)) return;
    this.customCoverTime = time;
    if (!this.active && this.available) this.syncMedia(this.coverTime);
    for (const listener of this.listeners) listener();
  }
  get end() {
    return this.segment?.endMs ?? this.duration;
  }
  get loop() {
    return this.segment ? Boolean(this.segment.loop) : this.naturalLoop;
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
    this.playing = !this.playing;
    if (this.playing && this.time >= this.end) this.time = this.start;
    this.reconcile();
  }

  replay(segmentId?: string) {
    if (segmentId !== undefined) {
      const segment = this.segments.find((candidate) => candidate.id === segmentId);
      if (!segment) return false;
      this.segment = segment;
    }
    this.time = this.start;
    this.playing = true;
    this.reconcile();
    return true;
  }

  seek(time: number) {
    this.playing = false;
    this.time = Math.max(this.start, Math.min(this.end, time));
    this.reconcile();
    this.onSeek?.(this.time);
  }

  dispose() {
    unsubscribeFrame(this.tickerKey);
    this.listeners.clear();
  }

  private resolveChainedSegment(): TimelineSegment | undefined {
    const nextId = this.segment?.nextSegmentId;
    if (!nextId) return undefined;
    return this.segments.find((s) => s.id === nextId && s.id !== this.segment?.id);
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
    const running = this.active && !this.frozen && this.playing;
    this.syncMedia(this.active ? this.time : this.coverTime, running);
    this.emit();
    if (!running) return;
    this.startedAt = performance.now();
    subscribeFrame(this.tickerKey, this.tick);
  }

  private readonly tick = (now: number) => {
    if (this.startedAt === undefined) return;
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
      this.reconcile();
      return;
    }
    if (next.time !== elapsed) {
      this.time = next.time;
      this.playing = true;
      this.reconcile();
      return;
    }
    if (this.smil && this.speed !== 1) this.svg.setCurrentTime(next.time / 1000);
    this.emit(next.time);
  };

  private syncMedia(time: number, running = false) {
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
  transport.append(play, replayBtn);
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
  const scrub = document.createElement('input');
  scrub.type = 'range';
  scrub.step = 'any';
  scrub.setAttribute('aria-label', '动效进度');
  scrub.addEventListener('input', () => player.seek(scrub.valueAsNumber));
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
  panel.append(transport, scrub, readout);
  if (cover) panel.append(coverActions);
  if (segments.length) panel.append(segmentList);
  host.append(panel);
  const draw = () => {
    if (!panel.isConnected) {
      unsubscribe();
      return;
    }
    play.textContent = player.playing ? '⏸ 暂停' : '▶ 播放';
    play.setAttribute('aria-pressed', String(player.playing));
    rateButtons.forEach((button, i) => {
      const active = player.speed === SPEEDS[i];
      button.setAttribute('aria-checked', String(active));
      button.setAttribute('aria-pressed', String(active));
    });
    segments.forEach((button, i) =>
      button.setAttribute('aria-pressed', String(player.segment === player.segments[i]))
    );
    scrub.min = String(player.start);
    scrub.max = String(player.end);
    scrub.value = String(player.displayTime);
    readout.value = `F ${timelineFrame(player.displayTime, player.fps)} / ${timelineFrame(player.end, player.fps)} · ${Math.round(player.displayTime)}ms`;
    clearCover.hidden = !player.hasCustomCover;
    coverStatus.textContent = player.hasCustomCover
      ? `封面 ${Math.round(player.coverTime)} ms`
      : '封面 · 自动取中间帧';
  };
  const unsubscribe = player.subscribe(draw);
  draw();
  return unsubscribe;
}
