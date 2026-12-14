import { subscribeFrame } from './frameTicker.js';
import { cleanPluginDiagnostic } from '../pluginDiagnostics.js';
import { showToast } from './api.js';
import { downloadCanvasDiagnostics, getDiagnosticPageState } from './diagnosticExport.js';
import {
  clearCanvasPerformance,
  getCanvasPerformance,
  getCanvasPerformanceHistory,
  recordCanvasPerformance,
  setCanvasPerformanceEnabled,
  summarizeCanvasFrames,
  type FrameSample,
} from './performanceMetrics.js';

const STORAGE_KEY = 'maker-svg-canvas-performance';
const POS_STORAGE_KEY = 'maker-svg-canvas-performance-pos';
const COMPACT_STORAGE_KEY = 'maker-svg-canvas-performance-compact';
const SPARK_BAR_COUNT = 22;
const VIEWPORT_MARGIN = 12;

type HealthLevel = 'idle' | 'good' | 'warn' | 'bad';

interface SavedPosition {
  left: number;
  top: number;
}

interface TimedFrameSample extends FrameSample {
  sampledAt: string;
  windowStartedMs: number;
  canvasId: string | null;
  pageState: ReturnType<typeof getDiagnosticPageState>;
}

function classifyFps(sample?: FrameSample): { level: HealthLevel; label: string } {
  if (!sample) return { level: 'idle', label: '采样中' };
  if (sample.fps >= 54 && sample.p95 <= 22) return { level: 'good', label: '流畅' };
  if (sample.fps >= 36 && sample.p95 <= 42) return { level: 'warn', label: '偏慢' };
  return { level: 'bad', label: '卡顿' };
}

function classifyDuration(ms: number, outcome: string): 'good' | 'warn' | 'bad' {
  if (outcome === 'failed' || ms >= 50) return 'bad';
  if (ms >= 16) return 'warn';
  return 'good';
}

function loadSavedPosition(): SavedPosition | null {
  try {
    const raw = localStorage.getItem(POS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedPosition>;
    if (
      typeof parsed.left === 'number' &&
      Number.isFinite(parsed.left) &&
      typeof parsed.top === 'number' &&
      Number.isFinite(parsed.top)
    ) {
      return { left: parsed.left, top: parsed.top };
    }
  } catch {
    // Ignore storage read errors.
  }
  return null;
}

function savePosition(pos: SavedPosition) {
  try {
    localStorage.setItem(POS_STORAGE_KEY, JSON.stringify(pos));
  } catch {
    // Ignore storage write errors.
  }
}

export function initCanvasPerformancePanel(
  canvas: HTMLElement,
  getCanvas: () => { id: string; title: string } | null
) {
  const toggle = canvas.querySelector<HTMLInputElement>('#canvas-performance-toggle')!;
  const panel = canvas.querySelector<HTMLElement>('#canvas-performance-panel')!;
  const header = panel.querySelector<HTMLElement>('.perf-head')!;
  const stateBadge = panel.querySelector<HTMLElement>('#canvas-performance-state')!;
  const fpsEl = panel.querySelector<HTMLElement>('#canvas-performance-fps')!;
  const p95El = panel.querySelector<HTMLElement>('#canvas-performance-p95')!;
  const worstEl = panel.querySelector<HTMLElement>('#canvas-performance-worst')!;
  const framesEl = panel.querySelector<HTMLElement>('#canvas-performance-frames')!;
  const sparkEl = panel.querySelector<HTMLElement>('#canvas-performance-spark')!;
  const iframe = panel.querySelector<HTMLElement>('#canvas-performance-iframe')!;
  const rows = panel.querySelector<HTMLElement>('#canvas-performance-activities')!;
  const collapseBtn = panel.querySelector<HTMLButtonElement>('#canvas-performance-collapse')!;

  let observer: PerformanceObserver | undefined;
  let releaseFrame: (() => void) | undefined;
  let intervals: number[] = [];
  let priorFrame: number | undefined;
  let windowStarted: number | undefined;
  const frameHistory: TimedFrameSample[] = [];
  let customPos: SavedPosition | null = loadSavedPosition();
  let compact = false;

  try {
    compact = localStorage.getItem(COMPACT_STORAGE_KEY) === '1';
  } catch {
    compact = false;
  }

  function applyPanelPosition(pos: SavedPosition | null) {
    if (!pos) {
      panel.style.left = '';
      panel.style.top = '';
      panel.style.bottom = '';
      panel.style.right = '';
      return;
    }
    const maxLeft = Math.max(
      VIEWPORT_MARGIN,
      canvas.clientWidth - panel.offsetWidth - VIEWPORT_MARGIN
    );
    const maxTop = Math.max(
      VIEWPORT_MARGIN,
      canvas.clientHeight - panel.offsetHeight - VIEWPORT_MARGIN
    );
    const clampedLeft = Math.max(VIEWPORT_MARGIN, Math.min(maxLeft, Math.round(pos.left)));
    const clampedTop = Math.max(VIEWPORT_MARGIN, Math.min(maxTop, Math.round(pos.top)));
    panel.style.left = clampedLeft + 'px';
    panel.style.top = clampedTop + 'px';
    panel.style.bottom = 'auto';
    panel.style.right = 'auto';
  }

  function applyCompact(next: boolean, persist = false) {
    compact = next;
    panel.dataset.compact = String(next);
    collapseBtn.setAttribute('aria-pressed', String(next));
    collapseBtn.setAttribute('aria-label', next ? '展开性能监控' : '收起性能监控');
    collapseBtn.title = next ? '展开详情' : '收起为迷你条';
    if (persist) {
      try {
        localStorage.setItem(COMPACT_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage write errors.
      }
    }
    if (customPos && !panel.hidden) {
      requestAnimationFrame(() => applyPanelPosition(customPos));
    }
  }

  function renderSparkline() {
    const bars: HTMLElement[] = [];
    const pad = SPARK_BAR_COUNT - frameHistory.length;
    for (let i = 0; i < SPARK_BAR_COUNT; i += 1) {
      const bar = document.createElement('span');
      bar.className = 'perf-spark-bar';
      if (i < pad) {
        bar.style.height = '18%';
        bar.dataset.level = 'idle';
      } else {
        const { fps } = frameHistory[i - pad];
        const ratio = Math.max(0.16, Math.min(1, fps / 60));
        bar.style.height = `${Math.round(ratio * 100)}%`;
        bar.dataset.level = fps >= 54 ? 'good' : fps >= 36 ? 'warn' : 'bad';
      }
      bars.push(bar);
    }
    sparkEl.replaceChildren(...bars);
  }

  function render() {
    const activeSample = frameHistory.at(-1);
    const health = classifyFps(activeSample);
    panel.dataset.health = health.level;
    stateBadge.textContent = health.label;

    if (activeSample) {
      fpsEl.textContent = activeSample.fps.toFixed(0);
      p95El.textContent = `${activeSample.p95.toFixed(1)}ms`;
      worstEl.textContent = `${activeSample.worst.toFixed(1)}ms`;
      framesEl.textContent = `${activeSample.fps.toFixed(0)} FPS · P95 ${activeSample.p95.toFixed(1)} ms`;
    } else {
      fpsEl.textContent = '--';
      p95El.textContent = '--';
      worstEl.textContent = '--';
      framesEl.textContent = '等待采样';
    }
    renderSparkline();

    const data = getCanvasPerformance();
    if (data.iframe) {
      const stageHealth = classifyFps(data.iframe.sample);
      iframe.hidden = false;
      iframe.dataset.health = stageHealth.level;
      iframe.replaceChildren();
      const dot = document.createElement('span');
      dot.className = 'perf-dot';
      const title = document.createElement('span');
      title.className = 'perf-iframe-title';
      title.textContent = data.iframe.title;
      title.title = data.iframe.title;
      const metric = document.createElement('span');
      metric.className = 'perf-iframe-metric';
      metric.textContent = `${data.iframe.sample.fps.toFixed(0)} FPS · ${data.iframe.sample.p95.toFixed(1)}ms`;
      iframe.append(dot, title, metric);
    } else {
      iframe.hidden = true;
      iframe.replaceChildren();
    }

    if (data.measurements.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'perf-empty';
      empty.textContent = '操作画布后显示耗时';
      rows.replaceChildren(empty);
      return;
    }

    rows.replaceChildren(
      ...data.measurements.slice(0, 10).map((entry) => {
        const row = document.createElement('div');
        row.className = 'perf-row';
        const level = classifyDuration(entry.ms, entry.outcome);
        row.dataset.level = level;
        if (entry.outcome === 'failed' || entry.ms >= 50) row.dataset.slow = 'true';

        const top = document.createElement('div');
        top.className = 'perf-row-top';

        const left = document.createElement('span');
        left.className = 'perf-row-label';
        const act = document.createElement('span');
        act.className = 'perf-row-act';
        act.textContent = entry.activity;
        left.append(act);
        if (entry.target) {
          const tgt = document.createElement('span');
          tgt.className = 'perf-row-target';
          tgt.textContent = entry.target;
          left.append(tgt);
        }
        left.title = entry.target ? `${entry.activity} · ${entry.target}` : entry.activity;

        const value = document.createElement('span');
        value.className = 'perf-row-val';
        const statusSuffix =
          entry.outcome === 'failed' ? ' 失败' : entry.outcome === 'cancelled' ? ' 中止' : '';
        value.textContent = `${entry.ms.toFixed(1)}ms${statusSuffix}`;
        value.title = `共 ${entry.count} 次 · 最高 ${entry.peak.toFixed(1)} ms`;

        top.append(left, value);

        const track = document.createElement('div');
        track.className = 'perf-bar-track';
        const fill = document.createElement('span');
        fill.className = 'perf-bar-fill';
        const pct = Math.max(4, Math.min(100, (entry.ms / 60) * 100));
        fill.style.width = `${pct.toFixed(1)}%`;
        track.append(fill);

        row.append(top, track);
        return row;
      })
    );
  }

  function resetFrameWindow() {
    intervals = [];
    priorFrame = undefined;
    windowStarted = undefined;
  }

  function apply(enabled: boolean, persist = false) {
    setCanvasPerformanceEnabled(enabled);
    toggle.checked = enabled;
    panel.hidden = !enabled;
    if (persist) {
      try {
        localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0');
      } catch {
        /* Session only. */
      }
    }
    releaseFrame?.();
    releaseFrame = undefined;
    observer?.disconnect();
    observer = undefined;
    resetFrameWindow();
    frameHistory.length = 0;
    if (!enabled) return;

    applyCompact(compact, false);
    if (customPos) {
      requestAnimationFrame(() => applyPanelPosition(customPos));
    } else {
      applyPanelPosition(null);
    }

    releaseFrame = subscribeFrame('canvas-performance', (now) => {
      windowStarted ??= now;
      if (priorFrame !== undefined && intervals.length < 360) intervals.push(now - priorFrame);
      priorFrame = now;
      if (now - windowStarted < 750) return;
      const sample = summarizeCanvasFrames(intervals);
      if (sample) {
        frameHistory.push({
          ...sample,
          sampledAt: new Date(performance.timeOrigin + now).toISOString(),
          windowStartedMs: windowStarted,
          canvasId: getCanvas()?.id ?? null,
          pageState: getDiagnosticPageState(),
        });
        if (frameHistory.length > SPARK_BAR_COUNT) frameHistory.shift();
      }
      render();
      intervals = [];
      windowStarted = now;
    });
    if (
      typeof PerformanceObserver !== 'undefined' &&
      PerformanceObserver.supportedEntryTypes?.includes('longtask')
    ) {
      observer = new PerformanceObserver((list) => {
        if (document.hidden) return;
        for (const entry of list.getEntries()) {
          recordCanvasPerformance(
            '页面长任务',
            getCanvas()?.title ?? '',
            entry.duration,
            'done',
            entry.startTime + entry.duration
          );
        }
      });
      observer.observe({ type: 'longtask' });
    }
    render();
  }

  // Smooth drag-to-move by header (clamped within viewport & persisted)
  let dragState: {
    pointerId: number;
    offsetX: number;
    offsetY: number;
    moved: boolean;
  } | null = null;

  header.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest('button')) return;
    event.preventDefault();
    event.stopPropagation();
    const canvasRect = canvas.getBoundingClientRect();
    const panelRect = panel.getBoundingClientRect();
    dragState = {
      pointerId: event.pointerId,
      offsetX: event.clientX - panelRect.left,
      offsetY: event.clientY - panelRect.top,
      moved: false,
    };
    const initialLeft = panelRect.left - canvasRect.left;
    const initialTop = panelRect.top - canvasRect.top;
    customPos = { left: initialLeft, top: initialTop };
    applyPanelPosition(customPos);
    panel.dataset.dragging = 'true';
    try {
      header.setPointerCapture(event.pointerId);
    } catch {
      // Ignore synthetic events without active pointer capture.
    }
  });

  header.addEventListener('pointermove', (event) => {
    if (!dragState || event.pointerId !== dragState.pointerId) return;
    event.preventDefault();
    const canvasRect = canvas.getBoundingClientRect();
    const nextLeft = event.clientX - canvasRect.left - dragState.offsetX;
    const nextTop = event.clientY - canvasRect.top - dragState.offsetY;
    dragState.moved = true;
    customPos = { left: nextLeft, top: nextTop };
    applyPanelPosition(customPos);
  });

  const endDrag = (event: PointerEvent) => {
    if (!dragState || event.pointerId !== dragState.pointerId) return;
    const wasMoved = dragState.moved;
    dragState = null;
    delete panel.dataset.dragging;
    try {
      header.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore if already released.
    }
    if (wasMoved && customPos) {
      const canvasRect = canvas.getBoundingClientRect();
      const panelRect = panel.getBoundingClientRect();
      customPos = {
        left: Math.round(panelRect.left - canvasRect.left),
        top: Math.round(panelRect.top - canvasRect.top),
      };
      savePosition(customPos);
    }
  };

  header.addEventListener('pointerup', endDrag);
  header.addEventListener('pointercancel', endDrag);
  header.addEventListener('dblclick', (event) => {
    if ((event.target as HTMLElement).closest('button')) return;
    applyCompact(!compact, true);
  });

  // Prevent clicks inside the HUD from bubbling into canvas selection/panning
  panel.addEventListener('pointerdown', (event) => event.stopPropagation());

  window.addEventListener('resize', () => {
    if (!panel.hidden && customPos) {
      applyPanelPosition(customPos);
    }
  });

  toggle.addEventListener('change', () => apply(toggle.checked, true));
  collapseBtn.addEventListener('click', () => applyCompact(!compact, true));
  panel.querySelector('#canvas-performance-export')!.addEventListener('click', () => {
    const { iframe, measurements } = getCanvasPerformance();
    try {
      const { slowMeasurements, iframeHistory } = getCanvasPerformanceHistory();
      downloadCanvasDiagnostics('performance', getCanvas(), {
        canvasFrameSamples: frameHistory,
        iframeFrameSample: iframe
          ? {
              title: cleanPluginDiagnostic(iframe.title, ''),
              receivedAt: new Date(performance.timeOrigin + iframe.receivedAt).toISOString(),
              ...iframe.sample,
            }
          : null,
        measurements: measurements.map((entry) => ({
          ...entry,
          target: cleanPluginDiagnostic(entry.target, ''),
        })),
        slowMeasurements: slowMeasurements.map((entry) => ({
          ...entry,
          target: cleanPluginDiagnostic(entry.target, ''),
        })),
        iframeFrameSamples: iframeHistory.map(({ title, sample, receivedAt }) => ({
          title: cleanPluginDiagnostic(title, ''),
          receivedAtMs: receivedAt,
          ...sample,
        })),
      });
    } catch {
      showToast('导出性能报告失败', 'error');
    }
  });
  panel.querySelector('#canvas-performance-clear')!.addEventListener('click', () => {
    clearCanvasPerformance();
    frameHistory.length = 0;
    resetFrameWindow();
    render();
  });
  panel
    .querySelector('#canvas-performance-close')!
    .addEventListener('click', () => apply(false, true));
  document.addEventListener('visibilitychange', resetFrameWindow);
  window.addEventListener('focus', resetFrameWindow);
  window.addEventListener('blur', resetFrameWindow);

  let saved = false;
  try {
    saved = localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    /* Default off. */
  }
  apply(saved);
}
