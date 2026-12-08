import { MAKER_BRAND_SPARK_PATHS } from '../../console/brandSpark.js';
import { MAKER_BRAND_SVG } from '../../console/brandIcon.js';
import type { SvgArtboardNode, SvgCanvasDocument } from '../model.js';
import {
  captureRemoteArtboardFeedback,
  clearArtboardNotices,
  getArtboardNotice,
  resolveArtboardFeedback,
} from '../client/artboardFeedback.js';

test('retains generation feedback until the replacement SVG is ready', () => {
  expect(resolveArtboardFeedback({ generationPending: true })).toEqual({
    label: '生成中',
    tone: 'active',
  });
  expect(
    resolveArtboardFeedback({
      awaitingGeneratedPreview: true,
      preview: 'loading',
    })
  ).toEqual({ label: '正在呈现', tone: 'active' });
  expect(resolveArtboardFeedback({})).toBeUndefined();
});

test('ordinary SVG loading uses the shared active feedback', () => {
  expect(resolveArtboardFeedback({ preview: 'loading' })).toEqual({
    label: '加载 SVG',
    tone: 'active',
  });
});

test('repair keeps a short status and new content waits to present', () => {
  expect(
    resolveArtboardFeedback({
      workStatus: 'repairing',
    })
  ).toEqual({ label: '返修中', tone: 'active' });
  expect(
    resolveArtboardFeedback({
      awaitingActivityPreview: true,
      preview: 'loading',
    })
  ).toEqual({ label: '正在呈现', tone: 'active' });
});

test('remote results distinguish content, layout and terminal actions', () => {
  const prior = {
    id: 'node',
    x: 0,
    contentHash: 'before',
    workStatus: 'repairing',
  } as SvgArtboardNode;
  const doc = (node: SvgArtboardNode) =>
    ({ id: 'collaboration', nodes: [node] }) as SvgCanvasDocument;
  captureRemoteArtboardFeedback(doc(prior), doc({ ...prior, x: 5, title: '新名称' }));
  expect(getArtboardNotice('collaboration', 'node')).toBeUndefined();

  const complete: SvgArtboardNode = {
    ...prior,
    contentHash: 'after',
    workStatus: 'review',
    lastActivity: {
      kind: 'patch_layer',
      label: '已更新图层 · 更新发丝动效',
      status: 'done',
      at: '2026-01-01',
      revision: 2,
    },
  };
  captureRemoteArtboardFeedback(doc(prior), doc(complete));
  expect(getArtboardNotice('collaboration', 'node')).toMatchObject({
    feedback: { label: '已更新图层', detail: '更新发丝动效' },
    highlight: 'done',
    waitsForPreview: true,
  });

  captureRemoteArtboardFeedback(
    doc(complete),
    doc({
      ...complete,
      lastActivity: {
        kind: 'repair',
        label: '已取消返修',
        status: 'cancelled',
        at: '2026-01-02',
        revision: 3,
      },
    })
  );
  expect(getArtboardNotice('collaboration', 'node')).toMatchObject({
    feedback: { label: '已取消返修' },
    highlight: 'cancelled',
    waitsForPreview: false,
  });
  clearArtboardNotices('collaboration');
});

test('repair feedback takes priority during preview loading', () => {
  expect(
    resolveArtboardFeedback({ workStatus: 'repairing', preview: 'loading' })
  ).toEqual({ label: '返修中', tone: 'active' });
  expect(
    resolveArtboardFeedback({ workStatus: 'review', preview: 'loading' })
  ).toEqual({ label: '正在呈现', tone: 'active' });
  expect(resolveArtboardFeedback({ workStatus: 'review' })).toEqual({
    label: '待验收',
  });
  expect(
    resolveArtboardFeedback({ workStatus: 'review', reviewApproved: true })
  ).toBeUndefined();
  expect(
    resolveArtboardFeedback({
      workStatus: 'review',
      reviewApproved: true,
      preview: 'loading',
    })
  ).toEqual({ label: '加载 SVG', tone: 'active' });
});

test('load failure ends motion and cancellation leaves a regular blank SVG', () => {
  expect(
    resolveArtboardFeedback({
      workStatus: 'review',
      preview: 'failed',
    })
  ).toEqual({ label: 'SVG 加载失败', tone: 'error' });
  expect(resolveArtboardFeedback({ workStatus: 'failed' })).toEqual({
    label: '制作未完成',
    tone: 'error',
  });
  expect(resolveArtboardFeedback({})).toBeUndefined();
});

test('the waiting mark shares the four rays and two stars with the console mark', () => {
  expect(MAKER_BRAND_SPARK_PATHS.filter(({ part }) => part.startsWith('ray-'))).toHaveLength(4);
  expect(MAKER_BRAND_SPARK_PATHS.filter(({ part }) => part.startsWith('star-'))).toHaveLength(2);
  for (const { d } of MAKER_BRAND_SPARK_PATHS) {
    expect(MAKER_BRAND_SVG).toContain('<path d="' + d + '"');
  }
});
