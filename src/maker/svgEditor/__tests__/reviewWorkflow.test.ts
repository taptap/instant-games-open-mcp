import type { SvgArtboardNode, SvgStampItem, SvgStampReview } from '../model.js';
import {
  buildBatchReviewPrompt,
  buildReviewPrompt,
  UNIVERSAL_SVG_INTEGRITY_RULES,
} from '../client/qaPromptBuilder.js';
import { getSvgEditorPageHtml } from '../page.js';
import { svgCanvasStyles } from '../styles.js';

function makeNode(overrides: Partial<SvgArtboardNode> = {}): SvgArtboardNode {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    type: 'svg',
    title: '角色立绘',
    x: 100,
    y: 120,
    width: 320,
    height: 400,
    svgPath: 'svgs/11111111-1111-4111-8111-111111111111.svg',
    viewBox: { minX: 0, minY: 0, width: 320, height: 400 },
    byteSize: 2048,
    contentHash: 'a'.repeat(64),
    ...overrides,
  };
}

function makeStamp(review: SvgStampReview, overrides: Partial<SvgStampItem> = {}): SvgStampItem {
  return {
    id: 'stamp-review-1',
    type: 'stamp',
    x: 240,
    y: 160,
    width: 112,
    height: 56,
    stampId: 'revise',
    label: '待改',
    review,
    ...overrides,
  };
}

describe('SVG review workflow prompts & UI polish contracts', () => {
  test('buildReviewPrompt reserves a linked branch with the review ID, annotations, and 5 universal rules', () => {
    const node = makeNode();
    const review: SvgStampReview = {
      targetNodeId: node.id,
      status: 'open',
      mode: 'branch',
      round: 1,
      comment: '抬腿的时候鞋子只画了一半，动起来直接穿帮了',
      tags: ['部件不全', '层级遮挡'],
      relPoint: [0.42, 0.85],
      hitLayerId: 'left-shoe',
      hitLayerLabel: '左鞋',
    };
    const stamp = makeStamp(review);
    const prompt = buildReviewPrompt({
      canvasId: '22222222-2222-4222-8222-222222222222',
      canvasTitle: '主角动作集',
      node,
      stamp,
      review,
      annotations: [
        {
          itemId: 'rect-1',
          itemType: 'rectangle',
          summary: '框选标记',
          relBounds: { x: 0.3, y: 0.75, width: 0.25, height: 0.2 },
          hitLayerIds: ['left-shoe', 'left-leg'],
        },
      ],
    });

    expect(prompt).toContain(
      '`taptap-maker svg push --standalone --canvas-id "22222222-2222-4222-8222-222222222222" ' +
        `--placeholder --review-id "${stamp.id}" --title "角色立绘 · v2 · 返修" --link-from "${node.id}" --json\``
    );
    expect(prompt).toContain('按回执 nextAction 在占位板交稿');
    expect(prompt).toContain('抬腿的时候鞋子只画了一半');
    expect(prompt).toContain('部件不全 / 层级遮挡');
    expect(prompt).toContain('左鞋（`left-shoe`）');
    expect(prompt).toContain('`left-shoe`、`left-leg`');
    expect(UNIVERSAL_SVG_INTEGRITY_RULES).toHaveLength(5);
    for (const rule of UNIVERSAL_SVG_INTEGRITY_RULES) {
      expect(prompt).toContain(rule);
    }
  });

  test('buildReviewPrompt includes a project-scoped repair command with the content hash and review ID', () => {
    const node = makeNode();
    const review: SvgStampReview = {
      targetNodeId: node.id,
      status: 'open',
      mode: 'in-place',
      round: 2,
      comment: '导弹发射时尾部缺失，补全尾翼与尾焰',
    };
    const stamp = makeStamp(review);
    const prompt = buildReviewPrompt({
      canvasId: '22222222-2222-4222-8222-222222222222',
      projectKey: 'proj-key-1',
      node,
      stamp,
      review,
    });

    expect(prompt).toContain(
      '只有需要整份 SVG 替换时才用 `taptap-maker svg update --target-dir "<对应项目根目录>" ' +
        '--canvas-id "22222222-2222-4222-8222-222222222222" ' +
        `--node-id "${node.id}" --repair begin --base-content-hash ${node.contentHash} ` +
        `--review-id "${stamp.id}" --json\``
    );
    expect(prompt).not.toContain('--placeholder');
    expect(prompt).toContain('导弹发射时尾部缺失');
  });

  test('buildBatchReviewPrompt aggregates multiple open reviews with distinct modes', () => {
    const n1 = makeNode({ id: '11111111-1111-4111-8111-111111111111', title: '按钮A' });
    const n2 = makeNode({ id: '33333333-3333-4333-8333-333333333333', title: '宝箱B' });
    const r1: SvgStampReview = {
      targetNodeId: n1.id,
      status: 'open',
      mode: 'in-place',
      round: 1,
      comment: '按钮图标与文字重叠',
    };
    const r2: SvgStampReview = {
      targetNodeId: n2.id,
      status: 'open',
      mode: 'branch',
      round: 1,
      comment: '宝箱打开后内部是空的',
    };
    const prompt = buildBatchReviewPrompt({
      canvasId: '22222222-2222-4222-8222-222222222222',
      canvasTitle: 'UI与道具',
      entries: [
        { node: n1, stamp: makeStamp(r1, { id: 'stamp-a' }), review: r1 },
        { node: n2, stamp: makeStamp(r2, { id: 'stamp-b' }), review: r2 },
      ],
    });
    expect(prompt).toContain('2 条待返修评审');
    expect(prompt).toContain('按钮A');
    expect(prompt).toContain('宝箱B');
    expect(prompt).toContain(
      `--node-id "${n1.id}" --repair begin --base-content-hash ${n1.contentHash} --review-id "stamp-a"`
    );
    expect(prompt).toContain(
      `--placeholder --review-id "stamp-b" --title "宝箱B · v2 · 返修" --link-from "${n2.id}"`
    );
  });

  test('editor page & styles include review surfaces, docked options bar fix, and stage glass pill', () => {
    const html = getSvgEditorPageHtml();
    expect(html).toContain('id="review-popover"');
    expect(html).toContain('id="review-queue-btn"');
    expect(html).toContain('id="review-queue-panel"');
    expect(html).toContain('id="review-artboard-btn"');

    expect(svgCanvasStyles).toContain('.canvas[data-tools-dock="left"] .tool-options-bar');
    expect(svgCanvasStyles).toContain('left: 74px;');
    expect(svgCanvasStyles).toContain('.canvas[data-tools-dock="right"] .tool-options-bar');
    expect(svgCanvasStyles).toContain('right: 74px;');
    expect(svgCanvasStyles).toContain('.stage-floating-pill');
    expect(svgCanvasStyles).toContain('.artboard-review-dot');
    expect(svgCanvasStyles).toContain('[data-wire-linked="true"]');
  });
});
