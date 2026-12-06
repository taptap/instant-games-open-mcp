import { isCanvasPerformanceEnabled, recordCanvasPerformance } from './performanceMetrics.js';

/**
 * Single unified requestAnimationFrame metronome for the entire SVG canvas.
 * Ensures all timeline players, declarative sway animations, and spring camera transitions
 * tick in lockstep within a single rAF callback per display frame, and automatically pauses
 * when the browser tab/window is hidden.
 */

export type FrameSubscriber = (now: number, dtMs: number) => void;

const subscribers = new Map<string, FrameSubscriber>();
let rafId: number | undefined;
let lastFrameTime: number | undefined;
let running = false;

function isDocumentHidden(): boolean {
  return typeof document !== 'undefined' && document.hidden === true;
}

function scheduleIfNeeded() {
  if (running || rafId !== undefined || subscribers.size === 0 || isDocumentHidden()) return;
  if (typeof requestAnimationFrame !== 'function') return;
  rafId = requestAnimationFrame(runFrame);
}

function stopLoop() {
  if (rafId !== undefined && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(rafId);
  }
  rafId = undefined;
  lastFrameTime = undefined;
}

function runFrame(now: number) {
  rafId = undefined;
  if (isDocumentHidden() || subscribers.size === 0) {
    lastFrameTime = undefined;
    return;
  }
  const rawDt = lastFrameTime === undefined ? 16.67 : Math.max(0, now - lastFrameTime);
  const dtMs = Math.min(64, rawDt);
  lastFrameTime = now;

  running = true;
  try {
    if (isCanvasPerformanceEnabled()) {
      let timelineTime = 0;
      let hasTimeline = false;
      for (const [key, fn] of Array.from(subscribers.entries())) {
        if (key === 'canvas-performance') continue;
        const start = performance.now();
        fn(now, dtMs);
        if (key.startsWith('tl:')) {
          timelineTime += performance.now() - start;
          hasTimeline = true;
        } else if (key === 'declarative-anim') {
          recordCanvasPerformance('SVG 声明式动效 / 帧', '', performance.now() - start);
        }
      }
      if (hasTimeline) recordCanvasPerformance('SVG 时间轴 / 帧', '', timelineTime);
      subscribers.get('canvas-performance')?.(now, dtMs);
    } else {
      for (const fn of Array.from(subscribers.values())) fn(now, dtMs);
    }
  } finally {
    running = false;
  }

  if (subscribers.size > 0 && !isDocumentHidden()) {
    scheduleIfNeeded();
  } else {
    lastFrameTime = undefined;
  }
}

export function subscribeFrame(key: string, fn: FrameSubscriber): () => void {
  subscribers.set(key, fn);
  scheduleIfNeeded();
  return () => {
    subscribers.delete(key);
    if (subscribers.size === 0) stopLoop();
  };
}

export function unsubscribeFrame(key: string) {
  subscribers.delete(key);
  if (subscribers.size === 0) stopLoop();
}

export function notifyVisibilityChanged() {
  if (isDocumentHidden()) {
    stopLoop();
  } else {
    scheduleIfNeeded();
  }
}

export function activeFrameSubscriberCount(): number {
  return subscribers.size;
}
