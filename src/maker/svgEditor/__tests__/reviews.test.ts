import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { runMakerCli } from '../../cli/commands.js';
import * as consoleCli from '../../console/cli.js';
import { SvgCanvasFiles } from '../files.js';
import { handleMakerSvgCanvasTool } from '../mcpTools.js';
import type { SvgStampItem } from '../model.js';
import { isArtboardReviewApproved } from '../reviews.js';
import { handleStandaloneSvgEditorRoute } from '../routes.js';
import { UNIVERSAL_SVG_INVARIANTS } from '../workflowGuidance.js';

const svg =
  '<svg viewBox="-50 -50 100 100"><g id="focus"><rect x="-30" y="-30" width="20" height="20"/></g><g id="far" data-label="远景"><rect x="20" y="20" width="20" height="20"/></g></svg>';
const changedSvg = svg.replace('width="20"', 'width="22"');

async function cli(args: string[]) {
  const exitCode = process.exitCode;
  const out = jest.spyOn(process.stdout, 'write').mockReturnValue(true);
  try {
    await runMakerCli(args);
    return JSON.parse(out.mock.calls.map(([value]) => String(value)).join(''));
  } finally {
    out.mockRestore();
    process.exitCode = exitCode;
  }
}

function argumentsOf(receipt: unknown) {
  return (receipt as { arguments: Record<string, unknown> }).arguments;
}

describe('SVG artboard review workflow', () => {
  let home: string;
  let previousHome: string | undefined;
  let store: SvgCanvasFiles;

  beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-svg-review-test-'));
    previousHome = process.env.TAPTAP_MAKER_HOME;
    process.env.TAPTAP_MAKER_HOME = home;
    store = new SvgCanvasFiles({ mode: 'standalone', baseDir: path.join(home, 'svg-canvases') });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (previousHome === undefined) delete process.env.TAPTAP_MAKER_HOME;
    else process.env.TAPTAP_MAKER_HOME = previousHome;
    fs.rmSync(home, { recursive: true, force: true });
  });

  async function fixture(mode: 'branch' | 'in-place') {
    const canvas = await store.create();
    const { node, document } = await store.importSvgContent(canvas.id, {
      title: '示例画板',
      content: svg,
      x: 100,
      y: 200,
      width: 200,
      height: 200,
    });
    const stamp: SvgStampItem = {
      id: 'stamp_review',
      type: 'stamp',
      stampId: 'revise',
      label: '返修',
      x: 100,
      y: 200,
      width: 80,
      height: 30,
      review: {
        targetNodeId: node.id.toUpperCase(),
        status: 'open',
        mode,
        round: 1,
        comment: ' 补足连接处 ',
        tags: ['结构'],
        relPoint: [0.25, 0.25],
        hitLayerId: 'focus',
        hitLayerLabel: '主体',
      },
    };
    const saved = await store.save(canvas.id, {
      revision: document.revision,
      nodes: document.nodes,
      items: [
        stamp,
        { id: 'rect_mark', type: 'rectangle', x: 145, y: 245, width: 20, height: 20 },
        { id: 'far_note', type: 'note', x: 900, y: 900, width: 80, height: 80, text: '无关' },
      ],
    });
    return { canvas, node, stamp, saved };
  }

  test('validates review fields on reload and keeps normal stamps and orphaned review targets readable', async () => {
    const { canvas, node, stamp, saved } = await fixture('branch');
    const ordinary = { ...stamp, id: 'ordinary_stamp', review: undefined };
    await store.save(canvas.id, {
      revision: saved.revision,
      nodes: saved.nodes,
      items: [
        ordinary,
        { ...stamp, id: 'invalid_stamp', review: { ...stamp.review, status: 'unknown' } },
        {
          ...stamp,
          id: 'large_stamp',
          review: {
            ...stamp.review,
            comment: '修'.repeat(803),
            tags: Array.from({ length: 10 }, (_, i) => i + '-'.repeat(40)),
            round: 0,
            relPoint: [Infinity, -1],
            resolvedByNodeId: 'invalid',
            resolutionSummary: '改'.repeat(125),
            updatedAt: 'invalid',
            revisedAtRevision: -1,
          },
        },
      ],
    });
    const reloaded = await store.get(canvas.id);
    expect(reloaded.items?.[0]).not.toHaveProperty('review');
    expect(reloaded.items?.[1]).not.toHaveProperty('review');
    expect(reloaded.items?.[2]).toMatchObject({
      review: {
        targetNodeId: node.id,
        mode: 'branch',
        status: 'open',
        comment: '修'.repeat(800),
        round: 1,
        hitLayerId: 'focus',
        resolutionSummary: '改'.repeat(120),
      },
    });
    const review = (reloaded.items?.[2] as SvgStampItem).review!;
    expect(review.tags).toHaveLength(8);
    expect(review.tags?.every((tag) => tag.length === 32)).toBe(true);
    for (const field of ['relPoint', 'resolvedByNodeId', 'updatedAt', 'revisedAtRevision'])
      expect(review).not.toHaveProperty(field);
    await store.deleteArtboard(canvas.id, node.id);
    await expect(
      handleMakerSvgCanvasTool({
        action: 'push',
        canvas_id: canvas.id,
        generation: 'reserve',
        review_id: 'large_stamp',
      })
    ).resolves.toMatchObject({ success: false, code: 'REVIEW_TARGET_NOT_FOUND' });
    expect((await store.get(canvas.id)).items).toHaveLength(3);
  });

  test('MCP context and inspect expose a branch receipt, geometry, and layer hits; completion is atomic', async () => {
    const { canvas, node, stamp, saved } = await fixture('branch');
    const resolveContext = jest
      .spyOn(consoleCli, 'svgEditorContext')
      .mockImplementation(async () => {
        const context = { status: 'active', canvasId: canvas.id, selectedNodeIds: [node.id] };
        return context as unknown as Awaited<ReturnType<typeof consoleCli.svgEditorContext>>;
      });
    const context = await handleMakerSvgCanvasTool({ action: 'context' });
    expect(context).toMatchObject({
      pendingReviewCount: 1,
      pendingReviews: [
        { reviewId: stamp.id, status: 'open', mode: 'branch', nextAction: expect.any(Object) },
      ],
    });
    expect((context.pendingReviews as object[])[0]).not.toHaveProperty('annotations');
    expect(resolveContext).toHaveBeenCalledWith(undefined);

    const inspected = await handleMakerSvgCanvasTool({
      action: 'inspect',
      canvas_id: canvas.id,
      node_id: node.id,
    });
    expect(inspected).toMatchObject({
      pendingReviews: [
        {
          reviewId: stamp.id,
          targetNodeId: node.id,
          comment: '补足连接处',
          relPoint: [0.25, 0.25],
          annotations: [
            {
              itemId: 'rect_mark',
              itemType: 'rectangle',
              relBounds: { x: 0.225, y: 0.225, width: 0.1, height: 0.1 },
              hitLayerIds: ['focus'],
            },
          ],
          nextAction: {
            arguments: {
              generation: 'reserve',
              review_id: stamp.id,
              link_from: { from_id: node.id, label: 'v2 · 返修' },
            },
          },
        },
      ],
    });
    const [review] = inspected.pendingReviews as Array<{ nextAction: unknown }>;
    const { link_from: _link, ...reserve } = argumentsOf(review.nextAction);
    const reserved = await handleMakerSvgCanvasTool({ ...reserve, asset_kind: 'character' });
    const branch = reserved.node as typeof node;
    expect(reserved).toMatchObject({
      success: true,
      revision: saved.revision + 1,
      node: {
        x: node.x + node.width + 56,
        y: node.y,
        pendingReviewId: stamp.id,
        generationPending: true,
        assetKind: 'character',
      },
      edge: { fromId: node.id, toId: branch.id, label: 'v2 · 返修' },
      qualityChecklist: expect.arrayContaining([...UNIVERSAL_SVG_INVARIANTS]),
    });
    expect(reserved.qualityChecklist).toHaveLength(7);
    const fromDisk = await store.get(canvas.id);
    await store.save(canvas.id, {
      revision: fromDisk.revision,
      nodes: fromDisk.nodes.map((entry) =>
        entry.id === branch.id
          ? { ...entry, x: 450, pendingReviewId: undefined, assetKind: undefined }
          : entry
      ),
      items: fromDisk.items,
    });
    const completed = await handleMakerSvgCanvasTool({
      ...argumentsOf(reserved.nextAction),
      svg_content: changedSvg,
      summary: '补全关节轮廓',
    });
    expect(completed).toMatchObject({
      success: true,
      node: { x: 450, assetKind: 'character' },
      verifyAction: {
        tool: 'maker_svg_canvas',
        arguments: {
          action: 'render',
          node_id: branch.id,
          canvas_id: canvas.id,
          time_ms: 0,
        },
      },
      qualityHints: expect.arrayContaining([expect.stringContaining('data-label')]),
      deliveryReportHint: expect.stringContaining('验收'),
    });
    expect(completed.node).not.toHaveProperty('pendingReviewId');
    const ready = await store.get(canvas.id);
    expect(ready.items?.[0]).toMatchObject({
      label: '待复审',
      review: {
        status: 'revised',
        resolvedByNodeId: branch.id,
        resolutionSummary: '补全关节轮廓',
        revisedAtRevision: ready.revision,
        updatedAt: ready.updatedAt,
      },
    });
    const moved = await store.save(canvas.id, {
      revision: ready.revision,
      nodes: ready.nodes,
      items: [{ ...stamp, x: 222 }, ...(ready.items ?? []).slice(1)],
    });
    expect(moved.items?.[0]).toMatchObject({
      x: 222,
      label: '待复审',
      review: { status: 'revised' },
    });
    const waiting = await handleMakerSvgCanvasTool({ action: 'inspect', canvas_id: canvas.id });
    expect((waiting.pendingReviews as object[])[0]).not.toHaveProperty('nextAction');
    await store.save(canvas.id, {
      revision: moved.revision,
      nodes: moved.nodes,
      items: [
        { ...stamp, label: '已通过', review: { ...stamp.review, status: 'approved' } },
        ...(moved.items ?? []).slice(1),
      ],
    });
    const approved = await store.get(canvas.id);
    expect(approved.items?.[0]).toMatchObject({
      review: { status: 'approved', resolvedByNodeId: branch.id },
    });
    await expect(
      handleMakerSvgCanvasTool({ action: 'inspect', canvas_id: canvas.id })
    ).resolves.toMatchObject({ pendingReviewCount: 0, pendingReviews: [] });
    await expect(handleMakerSvgCanvasTool(reserve)).resolves.toMatchObject({
      code: 'REVIEW_CONFLICT',
    });
  });

  test('CLI follows an in-place receipt, reports render verification and keeps failures open', async () => {
    const { canvas, node, stamp } = await fixture('in-place');
    const scope = ['--standalone', '--canvas-id', canvas.id, '--json'];
    const inspected = await cli(['svg', 'inspect', ...scope, '--node-id', node.id]);
    const [review] = inspected.pendingReviews;
    expect(review).toMatchObject({
      reviewId: stamp.id,
      annotations: [{ hitLayerIds: ['focus'] }],
      nextAction: { command: expect.stringContaining('--repair begin') },
    });
    const started = await cli(review.nextAction.args);
    expect(started).toMatchObject({
      ok: true,
      node: {
        id: node.id,
        repairTask: { reviewId: stamp.id, summary: '补足连接处' },
      },
    });
    await cli(started.failAction.args);
    expect((await store.get(canvas.id)).items?.[0]).toMatchObject({ review: { status: 'open' } });
    const retried = await cli(review.nextAction.args);
    const file = path.join(home, 'revised.svg');
    fs.writeFileSync(file, changedSvg);
    const completed = await cli(
      retried.nextAction.args.map((arg: string) => (arg === 'PATH' ? file : arg))
    );
    expect(completed).toMatchObject({
      ok: true,
      node: { id: node.id },
      qualityHints: [expect.stringContaining('data-label')],
      verifyAction: {
        args: [
          'svg',
          'render',
          '--standalone',
          '--canvas-id',
          canvas.id,
          '--node-id',
          node.id,
          '--out',
          'PATH',
          '--time-ms',
          '0',
          '--json',
        ],
      },
    });
    expect((await store.get(canvas.id)).items?.[0]).toMatchObject({
      label: '待复审',
      review: {
        status: 'revised',
        resolvedByNodeId: node.id,
        resolutionSummary: '补足连接处',
      },
    });
  });

  test('new review rounds reject stale branch work; cancellation keeps the new round open', async () => {
    const { canvas, node, stamp } = await fixture('branch');
    const missing = await handleMakerSvgCanvasTool({
      action: 'push',
      canvas_id: canvas.id,
      generation: 'reserve',
      review_id: 'absent_stamp',
    });
    expect(missing).toMatchObject({ code: 'REVIEW_NOT_FOUND' });
    const reserved = await store.createSvgArtboard(canvas.id, {
      generationPending: true,
      reviewId: stamp.id,
    });
    const latest = await store.get(canvas.id);
    await store.save(canvas.id, {
      revision: latest.revision,
      nodes: latest.nodes,
      items: [
        { ...stamp, review: { ...stamp.review, round: 2, status: 'open' } },
        ...(latest.items ?? []).slice(1),
      ],
    });
    await expect(
      store.updateArtboardSvg(canvas.id, reserved.node.id, {
        generation: 'complete',
        content: changedSvg,
      })
    ).rejects.toMatchObject({ code: 'REVIEW_CONFLICT' });
    const cancelled = await store.updateArtboardSvg(canvas.id, reserved.node.id, {
      generation: 'cancel',
    });
    expect(cancelled.document.items?.[0]).toMatchObject({ review: { status: 'open', round: 2 } });
    expect(cancelled.node).not.toHaveProperty('pendingReviewId');
    expect((await store.inspectNodeSnapshot(canvas.id, node.id)).content.toString()).toBe(svg);
  });

  test('HTTP reserve and completion expose the persisted branch and review to the editor', async () => {
    const { canvas, node, stamp } = await fixture('branch');
    const server = http.createServer((request, response) => {
      void handleStandaloneSvgEditorRoute({
        request,
        response,
        method: request.method ?? '',
        pathname: new URL(request.url ?? '/', 'http://localhost').pathname,
      }).then(
        (handled) => {
          if (!handled) response.writeHead(404).end();
        },
        () => response.writeHead(500).end()
      );
    });
    try {
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('Loopback listener missing');
      const url = 'http://127.0.0.1:' + address.port + '/api/svg-editor/canvases/' + canvas.id;
      const call = (suffix: string, method: string, body: unknown) =>
        fetch(url + suffix, {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
      const reserved = await call('/artboards', 'POST', {
        generation: 'reserve',
        reviewId: stamp.id,
        assetKind: 'vfx',
      });
      expect(reserved.status).toBe(201);
      const branch = await reserved.json();
      expect(branch).toMatchObject({
        node: { generationPending: true, pendingReviewId: stamp.id, assetKind: 'vfx' },
        edge: { fromId: node.id, toId: branch.node.id, label: 'v2 · 返修' },
      });
      const completed = await call('/artboards/' + branch.node.id, 'PUT', {
        generation: 'complete',
        reviewId: stamp.id,
        content: changedSvg,
        summary: '调整消散',
      });
      expect(completed.status).toBe(200);
      const complete = await completed.json();
      expect(complete.canvas.items[0]).toMatchObject({
        label: '待复审',
        review: { status: 'revised', resolutionSummary: '调整消散' },
      });
      expect(complete.node).not.toHaveProperty('pendingReviewId');
      const approved = await call('', 'PUT', {
        revision: complete.canvas.revision,
        nodes: complete.canvas.nodes,
        items: complete.canvas.items.map((item: SvgStampItem) =>
          item.id === stamp.id
            ? { ...item, label: '已通过', review: { ...item.review, status: 'approved' } }
            : item
        ),
      });
      expect(approved.status).toBe(200);
      expect((await approved.json()).canvas.items[0].review.status).toBe('approved');
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  test('approving an artboard clears workStatus review while a newer repair re-arms it', async () => {
    const canvas = await store.create('Approve Clear');
    const reserved = await store.createSvgArtboard(canvas.id, {
      title: '示例武器',
      generationPending: true,
    });
    const completed = await store.updateArtboardSvg(canvas.id, reserved.node.id, {
      content: svg,
      generation: 'complete',
    });
    expect(completed.node.workStatus).toBe('review');

    const approvedAt = new Date(Date.now() + 1000).toISOString();
    const approveStamp: SvgStampItem = {
      id: 'stamp-approve-1',
      type: 'stamp',
      x: 40,
      y: 20,
      width: 96,
      height: 96,
      stampId: 'approve',
      label: '通过',
      color: '#34d399',
      review: {
        targetNodeId: reserved.node.id,
        status: 'approved',
        mode: 'in-place',
        round: 1,
        updatedAt: approvedAt,
      },
    };
    const saved = await store.save(canvas.id, {
      revision: completed.document.revision,
      nodes: completed.document.nodes,
      items: [approveStamp],
    });
    const approvedNode = saved.nodes.find((n) => n.id === reserved.node.id)!;
    expect(approvedNode.workStatus).toBeUndefined();
    expect(isArtboardReviewApproved(approvedNode, saved.items)).toBe(true);

    // An older approval must not suppress a newer repair completion.
    const newerActivityNode = {
      id: reserved.node.id,
      lastActivity: {
        kind: 'repair' as const,
        label: '返修完成',
        status: 'done' as const,
        at: new Date(Date.now() + 5000).toISOString(),
        revision: saved.revision + 1,
      },
    };
    expect(isArtboardReviewApproved(newerActivityNode, saved.items)).toBe(false);

    // A remaining open stamp prevents clearing review even if another stamp is approved.
    const openStamp: SvgStampItem = {
      ...approveStamp,
      id: 'stamp-open-2',
      stampId: 'revise',
      label: '待修改',
      review: {
        targetNodeId: reserved.node.id,
        status: 'open',
        mode: 'in-place',
        round: 2,
        updatedAt: new Date(Date.now() + 2000).toISOString(),
      },
    };
    expect(isArtboardReviewApproved(approvedNode, [approveStamp, openStamp])).toBe(false);
  });
});
