import {
  getCanvasPerformance,
  getCanvasPerformanceHistory,
  recordCanvasPerformance,
  setCanvasPerformanceEnabled,
  setIframePerformanceSample,
} from '../client/performanceMetrics.js';

afterEach(() => setCanvasPerformanceEnabled(false));

test('retains the timestamps of slow operations after faster repeats', () => {
  setCanvasPerformanceEnabled(true);
  recordCanvasPerformance('解码 SVG 预览', '画板', 94, 'done', 250);
  recordCanvasPerformance('解码 SVG 预览', '画板', 4, 'done', 400);

  expect(getCanvasPerformance().measurements).toMatchObject([
    { count: 2, ms: 4, peak: 94, endedAtMs: 400 },
  ]);
  expect(getCanvasPerformanceHistory().slowMeasurements).toMatchObject([
    { activity: '解码 SVG 预览', target: '画板', ms: 94, endedAtMs: 250 },
  ]);
});

test('keeps iframe samples in the export history after a stage closes', () => {
  setCanvasPerformanceEnabled(true);
  const sample = { fps: 42, p95: 33, worst: 50 };
  setIframePerformanceSample('验收台', sample);
  setIframePerformanceSample('');

  expect(getCanvasPerformance().iframe).toBeUndefined();
  expect(getCanvasPerformanceHistory().iframeHistory).toMatchObject([{ title: '验收台', sample }]);
  setCanvasPerformanceEnabled(false);
  expect(getCanvasPerformanceHistory().iframeHistory).toHaveLength(0);
});
