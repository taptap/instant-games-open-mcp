/**
 * Canvas Video Card Renderer (`SvgVideoItem`).
 *
 * - Explicit loading state while video metadata/frames buffer (no blank waiting)
 * - Error recovery with one-click retry
 * - Inline play/pause, mute/unmute, seek scrub bar, duration readout, and frame capture
 */

import type { SvgVideoItem } from '../model.js';

export function canvasVideoUrl(apiBase: string, canvasId: string, videoPath: string): string {
  return (
    apiBase +
    '/canvases/' +
    encodeURIComponent(canvasId) +
    '/videos/' +
    encodeURIComponent(videoPath)
  );
}

function formatClock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

interface MountedVideoCard {
  url: string;
  video: HTMLVideoElement;
  dispose: () => void;
}

const mountedVideos = new WeakMap<HTMLElement, MountedVideoCard>();

export function getMountedVideoElement(box: HTMLElement | null): HTMLVideoElement | null {
  if (!box) return null;
  return mountedVideos.get(box)?.video ?? box.querySelector('video');
}

export function disposeVideoCard(box: HTMLElement): void {
  const mounted = mountedVideos.get(box);
  if (!mounted) return;
  mounted.dispose();
  mountedVideos.delete(box);
}

export function captureVideoFrameAsPngBase64(video: HTMLVideoElement): {
  dataBase64: string;
  width: number;
  height: number;
} {
  const width = Math.max(1, video.videoWidth || Math.round(video.clientWidth) || 640);
  const height = Math.max(1, video.videoHeight || Math.round(video.clientHeight) || 360);
  const off = document.createElement('canvas');
  off.width = width;
  off.height = height;
  const ctx = off.getContext('2d');
  if (!ctx) throw new Error('无法创建画布上下文以抽取视频帧');
  ctx.drawImage(video, 0, 0, width, height);
  const dataUrl = off.toDataURL('image/png');
  return { dataBase64: dataUrl, width, height };
}

export function renderVideoCard(
  box: HTMLElement,
  url: string,
  item: SvgVideoItem,
  callbacks: {
    onMetadata?: (meta: { width: number; height: number; durationSec: number }) => void;
    onExtractFrame?: () => void;
    onToggleMute?: (muted: boolean) => void;
  } = {}
): void {
  const existing = mountedVideos.get(box);
  if (existing && existing.url === url) {
    existing.video.loop = item.loop !== false;
    existing.video.muted = Boolean(item.muted);
    return;
  }
  disposeVideoCard(box);
  box.replaceChildren();

  const wrap = document.createElement('div');
  wrap.className = 'video-card-stage';

  const video = document.createElement('video');
  video.className = 'video-card-media';
  video.src = url;
  video.playsInline = true;
  video.preload = 'metadata';
  video.loop = item.loop !== false;
  video.muted = Boolean(item.muted);

  const loadingOverlay = document.createElement('div');
  loadingOverlay.className = 'video-card-loading';
  loadingOverlay.innerHTML =
    '<span class="video-card-spinner" aria-hidden="true"></span><span>加载视频中…</span>';

  const errorOverlay = document.createElement('div');
  errorOverlay.className = 'video-card-error';
  errorOverlay.hidden = true;
  const errMsg = document.createElement('span');
  errMsg.textContent = '视频加载失败';
  const retryBtn = document.createElement('button');
  retryBtn.type = 'button';
  retryBtn.className = 'img-insp-flat-btn';
  retryBtn.textContent = '重试';
  errorOverlay.append(errMsg, retryBtn);

  const centerPlayBtn = document.createElement('button');
  centerPlayBtn.type = 'button';
  centerPlayBtn.className = 'video-card-center-play';
  centerPlayBtn.setAttribute('aria-label', '播放视频');
  centerPlayBtn.innerHTML =
    '<svg width="20" height="20" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><polygon points="4.5,2.5 13.5,8 4.5,13.5"/></svg>';

  const controls = document.createElement('div');
  controls.className = 'video-card-controls';

  const playBtn = document.createElement('button');
  playBtn.type = 'button';
  playBtn.className = 'video-ctrl-btn';
  playBtn.setAttribute('aria-label', '播放/暂停');

  const scrub = document.createElement('input');
  scrub.type = 'range';
  scrub.className = 'video-ctrl-scrub';
  scrub.min = '0';
  scrub.max = '1000';
  scrub.value = '0';
  scrub.setAttribute('aria-label', '视频进度');

  const timeEl = document.createElement('span');
  timeEl.className = 'video-ctrl-time';
  timeEl.textContent = `0:00 / ${formatClock(item.durationSec ?? 0)}`;

  const muteBtn = document.createElement('button');
  muteBtn.type = 'button';
  muteBtn.className = 'video-ctrl-btn';
  muteBtn.title = '静音 / 取消静音';

  const frameBtn = document.createElement('button');
  frameBtn.type = 'button';
  frameBtn.className = 'video-ctrl-btn';
  frameBtn.title = '抽取当前帧为图片卡';
  frameBtn.innerHTML =
    '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="3" width="12" height="10" rx="1.6"/><circle cx="8" cy="8" r="2.2"/></svg>';

  controls.append(playBtn, scrub, timeEl, muteBtn, frameBtn);
  wrap.append(video, loadingOverlay, errorOverlay, centerPlayBtn, controls);
  box.append(wrap);

  let scrubbing = false;
  let loadTimer: number | undefined;

  const syncIcons = () => {
    const playing = !video.paused && !video.ended;
    wrap.dataset.playing = String(playing);
    centerPlayBtn.hidden = playing || !errorOverlay.hidden || !loadingOverlay.hidden;
    playBtn.innerHTML = playing
      ? '<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="3.5" y="2.5" width="3.2" height="11" rx="0.8"/><rect x="9.3" y="2.5" width="3.2" height="11" rx="0.8"/></svg>'
      : '<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><polygon points="4.5,2.5 13.5,8 4.5,13.5"/></svg>';
    muteBtn.innerHTML = video.muted
      ? '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M2.5 6v4h2.8l3.2 2.6V3.4L5.3 6H2.5Z"/><path d="M11 6l3 4M14 6l-3 4"/></svg>'
      : '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M2.5 6v4h2.8l3.2 2.6V3.4L5.3 6H2.5Z"/><path d="M11 5.5a3.5 3.5 0 0 1 0 5"/></svg>';
  };

  const syncTime = () => {
    const dur =
      Number.isFinite(video.duration) && video.duration > 0
        ? video.duration
        : (item.durationSec ?? 0);
    const cur = Number.isFinite(video.currentTime) ? video.currentTime : 0;
    if (!scrubbing && dur > 0) {
      scrub.value = String(Math.round((cur / dur) * 1000));
    }
    timeEl.textContent = `${formatClock(cur)} / ${formatClock(dur)}`;
  };

  const togglePlay = () => {
    if (video.paused || video.ended) {
      void video.play().catch(() => {
        // Fallback: retry muted if autoplay policy blocks unmuted playback
        video.muted = true;
        void video.play().catch(() => {});
      });
    } else {
      video.pause();
    }
  };

  const startLoadTimeout = () => {
    window.clearTimeout(loadTimer);
    loadTimer = window.setTimeout(() => {
      if (video.readyState < 2) {
        loadingOverlay.hidden = true;
        errMsg.textContent = '视频加载超时';
        errorOverlay.hidden = false;
        syncIcons();
      }
    }, 20_000);
  };

  const onCanPlay = () => {
    window.clearTimeout(loadTimer);
    loadingOverlay.hidden = true;
    errorOverlay.hidden = true;
    syncTime();
    syncIcons();
  };
  const onLoadedMeta = () => {
    syncTime();
    if (video.videoWidth > 0 && video.videoHeight > 0) {
      callbacks.onMetadata?.({
        width: video.videoWidth,
        height: video.videoHeight,
        durationSec: Number.isFinite(video.duration) ? Math.round(video.duration * 100) / 100 : 0,
      });
    }
  };
  const onWaiting = () => {
    if (video.readyState < 2) loadingOverlay.hidden = false;
  };
  const onError = () => {
    window.clearTimeout(loadTimer);
    loadingOverlay.hidden = true;
    errMsg.textContent = '视频加载失败';
    errorOverlay.hidden = false;
    syncIcons();
  };

  video.addEventListener('loadedmetadata', onLoadedMeta);
  video.addEventListener('loadeddata', onCanPlay);
  video.addEventListener('canplay', onCanPlay);
  video.addEventListener('waiting', onWaiting);
  video.addEventListener('error', onError);
  video.addEventListener('play', syncIcons);
  video.addEventListener('pause', syncIcons);
  video.addEventListener('ended', syncIcons);
  video.addEventListener('timeupdate', syncTime);

  const stopBubble = (ev: Event) => ev.stopPropagation();
  controls.addEventListener('pointerdown', stopBubble);
  controls.addEventListener('click', stopBubble);
  centerPlayBtn.addEventListener('pointerdown', stopBubble);
  centerPlayBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    togglePlay();
  });
  playBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    togglePlay();
  });
  muteBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    video.muted = !video.muted;
    syncIcons();
    callbacks.onToggleMute?.(video.muted);
  });
  frameBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    callbacks.onExtractFrame?.();
  });
  scrub.addEventListener('pointerdown', () => {
    scrubbing = true;
  });
  scrub.addEventListener('input', () => {
    const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    if (dur > 0) {
      video.currentTime = (Number(scrub.value) / 1000) * dur;
      syncTime();
    }
  });
  scrub.addEventListener('change', () => {
    scrubbing = false;
  });
  retryBtn.addEventListener('pointerdown', stopBubble);
  retryBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    errorOverlay.hidden = true;
    loadingOverlay.hidden = false;
    const sep = url.includes('?') ? '&' : '?';
    video.src = `${url}${sep}retry=${Date.now()}`;
    video.load();
    startLoadTimeout();
  });

  startLoadTimeout();
  syncIcons();

  mountedVideos.set(box, {
    url,
    video,
    dispose: () => {
      window.clearTimeout(loadTimer);
      video.pause();
      video.removeAttribute('src');
      video.load();
    },
  });
}
