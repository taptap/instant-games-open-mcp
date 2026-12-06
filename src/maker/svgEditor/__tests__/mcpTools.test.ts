import fs from 'node:fs';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import * as consoleCli from '../../console/cli.js';
import { getProjectConfigPath } from '../../storage.js';
import { validateSvgAssetSpec } from '../controls.js';
import { SvgCanvasFiles } from '../files.js';
import { handleMakerSvgCanvasTool, MAKER_SVG_CANVAS_TOOL } from '../mcpTools.js';

describe('Maker SVG native MCP tool (maker_svg_canvas)', () => {
  let homeDir: string;
  let prevHome: string | undefined;

  beforeEach(() => {
    homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-svg-mcp-test-'));
    prevHome = process.env.TAPTAP_MAKER_HOME;
    process.env.TAPTAP_MAKER_HOME = homeDir;
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (prevHome === undefined) delete process.env.TAPTAP_MAKER_HOME;
    else process.env.TAPTAP_MAKER_HOME = prevHome;
    fs.rmSync(homeDir, { recursive: true, force: true });
  });

  test('capabilities exposes the SVG spec contract and project scope parameter', async () => {
    const caps = await handleMakerSvgCanvasTool({ action: 'capabilities' });
    expect(caps).toMatchObject({
      success: true,
      mode: 'standalone',
      features: {
        requiresGenerationReservation: true,
        requiresRepairForContentReplacement: true,
      },
      specContract: {
        maxControls: 48,
        timelineUnits: 'ms',
        timelineExample: {
          durationMs: 1000,
          segments: [expect.objectContaining({ startMs: 0, endMs: 1000 })],
        },
        projectScopeParam: 'target_dir',
        fullCliCommand: 'taptap-maker svg capabilities --json',
      },
    });
    const { timelineExample } = caps.specContract as { timelineExample: unknown };
    expect(
      validateSvgAssetSpec({ schema: 1, controls: [], timeline: timelineExample }).timeline
    ).toEqual(timelineExample);
  });

  test('uses live project context as the write scope and imports confirmed project assets', async () => {
    const project = path.join(homeDir, 'project');
    const marker = getProjectConfigPath(project);
    fs.mkdirSync(path.dirname(marker), { recursive: true });
    fs.writeFileSync(marker, '{"project_id":"local-fixture"}');
    const filePath = 'assets/existing.svg';
    fs.mkdirSync(path.join(project, 'assets'));
    fs.writeFileSync(
      path.join(project, filePath),
      '<svg viewBox="0 0 32 32"><circle r="5"/></svg>'
    );
    const store = new SvgCanvasFiles({ mode: 'project', projectRoot: project });
    const canvas = await store.create();
    const scope = { target_dir: fs.realpathSync(project), canvas_id: canvas.id };
    const imported = await handleMakerSvgCanvasTool({
      action: 'push',
      ...scope,
      file_path: filePath,
    });
    expect(imported).toMatchObject({
      success: true,
      node: { sourceAssetPath: filePath, lastActivity: { kind: 'import', label: '已导入 SVG' } },
    });
    const selected = [(imported.node as { id: string }).id];
    const resolveContext = jest
      .spyOn(consoleCli, 'svgEditorContext')
      .mockImplementation(async () => {
        const context = { status: 'active', canvasId: canvas.id, selectedNodeIds: selected };
        return context as unknown as Awaited<ReturnType<typeof consoleCli.svgEditorContext>>;
      });
    await expect(
      handleMakerSvgCanvasTool({ action: 'context', target_dir: project })
    ).resolves.toMatchObject({
      success: true,
      ...scope,
      recommendedScope: scope,
      selectedNodeIds: selected,
    });
    expect(resolveContext).toHaveBeenCalledWith(scope.target_dir);
  });

  test('reserves and fills the same board after a layout edit with guarded completion', async () => {
    const store = new SvgCanvasFiles({
      mode: 'standalone',
      baseDir: path.join(homeDir, 'svg-canvases'),
    });
    const canvas = await store.create('Generation fixture');
    await store.saveSelection(canvas.id, { viewport: { x: 400, y: 200, width: 800, height: 500 } });
    const push = { action: 'push', canvas_id: canvas.id };
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 32"><rect width="48" height="32"/></svg>';
    const denied = await handleMakerSvgCanvasTool({ ...push, title: 'Fixture', svg_content: svg });
    expect(denied).toMatchObject({
      success: false,
      code: 'PLACEHOLDER_REQUIRED',
      details: {
        nextAction: {
          tool: 'maker_svg_canvas',
          arguments: { ...push, generation: 'reserve', title: 'Fixture' },
        },
      },
    });
    expect((await store.get(canvas.id)).revision).toBe(canvas.revision);
    const { nextAction } = denied.details as { nextAction: { arguments: Record<string, unknown> } };
    const reserved = await handleMakerSvgCanvasTool(nextAction.arguments);
    expect(reserved).toMatchObject({
      success: true,
      node: { generationPending: true, title: 'Fixture', x: 672, y: 322 },
    });
    const before = await store.get(canvas.id);
    const [node] = before.nodes;
    const scoped = { ...push, node_id: node.id };
    expect(reserved).toMatchObject({
      nextAction: { tool: 'maker_svg_canvas', arguments: { ...scoped, generation: 'complete' } },
      cancelAction: { tool: 'maker_svg_canvas', arguments: { ...scoped, generation: 'cancel' } },
    });
    await store.save(canvas.id, {
      revision: before.revision,
      nodes: [{ ...node, x: 620, y: 360, width: 400, height: 240 }],
    });
    await expect(
      handleMakerSvgCanvasTool({
        ...scoped,
        generation: 'complete',
        svg_content: svg,
        expected_revision: before.revision,
      })
    ).resolves.toMatchObject({ success: false, code: 'REVISION_CONFLICT' });
    await expect(
      handleMakerSvgCanvasTool({
        ...scoped,
        generation: 'complete',
        svg_content: '<svg viewBox="0 0 48 32"/>',
      })
    ).resolves.toMatchObject({ success: false, code: 'EMPTY_GENERATION' });
    expect((await store.get(canvas.id)).nodes[0].generationPending).toBe(true);
    const finished = await handleMakerSvgCanvasTool({
      ...(reserved.nextAction as { arguments: Record<string, unknown> }).arguments,
      svg_content: svg,
    });
    expect(finished).toMatchObject({
      success: true,
      node: {
        id: node.id,
        title: 'Fixture',
        x: 620,
        y: 360,
        width: 400,
        height: 240,
        lastActivity: {
          kind: 'generate',
          label: '已生成成稿',
          revision: finished.revision,
          status: 'done',
        },
      },
    });
    expect((await store.get(canvas.id)).nodes[0].generationPending).toBeUndefined();
    await expect(
      handleMakerSvgCanvasTool({
        ...scoped,
        generation: 'complete',
        svg_content: svg,
      })
    ).resolves.toMatchObject({ success: false, code: 'GENERATION_NOT_PENDING' });
    await expect(
      handleMakerSvgCanvasTool({
        action: 'inspect',
        canvas_id: canvas.id,
        node_id: node.id,
        include_svg: true,
      })
    ).resolves.toMatchObject({ success: true, svg });
  });

  test('leaves ordinary blank, locked, cancelled and removed boards protected', async () => {
    const store = new SvgCanvasFiles({
      mode: 'standalone',
      baseDir: path.join(homeDir, 'svg-canvases'),
    });
    const canvas = await store.create();
    const blank = await store.createSvgArtboard(canvas.id);
    expect(blank.node.generationPending).toBeUndefined();
    await expect(
      store.updateArtboardSvg(canvas.id, blank.node.id, { generation: 'cancel' })
    ).rejects.toMatchObject({ code: 'GENERATION_NOT_PENDING' });
    const reserved = await store.createSvgArtboard(canvas.id, { generationPending: true });
    const id = reserved.node.id;
    await store.updateArtboardSvg(canvas.id, id, { locked: true });
    await expect(
      store.updateArtboardSvg(canvas.id, id, { generation: 'cancel' })
    ).rejects.toMatchObject({ code: 'ARTBOARD_LOCKED' });
    await expect(
      store.updateArtboardSvg(canvas.id, id, { generation: 'cancel', force: true })
    ).rejects.toMatchObject({ code: 'INVALID_ARGS' });
    await store.updateArtboardSvg(canvas.id, id, { locked: false });
    const cancelled = await store.updateArtboardSvg(canvas.id, id, { generation: 'cancel' });
    expect(cancelled.node).toMatchObject({
      id,
      contentHash: reserved.node.contentHash,
      lastActivity: { kind: 'generate', label: '已取消生成', status: 'cancelled' },
    });
    expect(cancelled.node.generationPending).toBeUndefined();
    await store.deleteArtboard(canvas.id, id);
    await expect(
      store.updateArtboardSvg(canvas.id, id, { generation: 'cancel' })
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  test('guarded repair keeps the original visible, preserves moved layout, and clears failed or cancelled tasks', async () => {
    const store = new SvgCanvasFiles({
      mode: 'standalone',
      baseDir: path.join(homeDir, 'svg-canvases'),
    });
    const canvas = await store.create();
    const original = '<svg viewBox="0 0 30 30"><circle cx="15" cy="15" r="10"/></svg>';
    const updated = original.replace('r="10"', 'r="12"');
    const { node, document } = await store.createSvgArtboard(canvas.id, { content: original });
    const args = { action: 'push', canvas_id: canvas.id, node_id: node.id };
    const denied = await handleMakerSvgCanvasTool({ ...args, svg_content: updated });
    expect(denied).toMatchObject({
      success: false,
      code: 'REPAIR_BEGIN_REQUIRED',
      details: {
        base_content_hash: node.contentHash,
        nextAction: {
          arguments: { ...args, repair: 'begin', base_content_hash: node.contentHash },
        },
      },
    });
    expect((await store.get(canvas.id)).revision).toBe(document.revision);
    const { nextAction } = denied.details as { nextAction: { arguments: Record<string, unknown> } };
    const begin = () =>
      handleMakerSvgCanvasTool({ ...nextAction.arguments, summary: ' 更新发丝动效 ' });
    const started = await begin();
    expect(started).toMatchObject({
      success: true,
      node: {
        id: node.id,
        workStatus: 'repairing',
        contentHash: node.contentHash,
        repairTask: { summary: '更新发丝动效' },
      },
    });
    await expect(begin()).resolves.toMatchObject({ success: false, code: 'ARTBOARD_BUSY' });
    const task = (started.node as typeof node).repairTask!.id;
    expect(started).toMatchObject({
      nextAction: { arguments: { ...args, repair: 'complete', task_id: task } },
      failAction: { arguments: { ...args, repair: 'fail', task_id: task } },
      cancelAction: { arguments: { ...args, repair: 'cancel', task_id: task } },
    });
    const live = await store.get(canvas.id);
    await store.save(canvas.id, { revision: live.revision, nodes: [{ ...live.nodes[0], x: 124 }] });
    await expect(
      handleMakerSvgCanvasTool({
        ...args,
        repair: 'complete',
        task_id: canvas.id,
        svg_content: updated,
      })
    ).resolves.toMatchObject({ success: false, code: 'REPAIR_TASK_MISMATCH' });
    await expect(
      handleMakerSvgCanvasTool({
        ...(started.nextAction as { arguments: Record<string, unknown> }).arguments,
        svg_content: updated,
      })
    ).resolves.toMatchObject({
      success: true,
      node: {
        id: node.id,
        x: 124,
        workStatus: 'review',
        lastActivity: { kind: 'repair', status: 'done', label: '返修完成 · 更新发丝动效' },
      },
    });
    await expect(begin()).resolves.toMatchObject({
      success: false,
      code: 'ARTBOARD_CONTENT_CHANGED',
    });

    const repairAgain = async () =>
      store.updateArtboardSvg(canvas.id, node.id, {
        repair: {
          phase: 'begin',
          baseContentHash: (await store.get(canvas.id)).nodes[0].contentHash,
        },
      });
    const again = await repairAgain();
    await expect(
      store.updateArtboardSvg(canvas.id, node.id, {
        repair: {
          phase: 'fail',
          taskId: again.node.repairTask!.id,
        },
      })
    ).resolves.toMatchObject({
      node: { contentHash: again.node.contentHash, workStatus: 'failed' },
    });
    const retry = await repairAgain();
    const cancelled = await store.updateArtboardSvg(canvas.id, node.id, {
      repair: {
        phase: 'cancel',
        taskId: retry.node.repairTask!.id,
      },
    });
    expect(cancelled.node).toMatchObject({
      contentHash: retry.node.contentHash,
      workStatus: 'failed',
    });
    expect(cancelled.node.repairTask).toBeUndefined();
    const beforeEdit = await repairAgain();
    await store.updateArtboardSvg(canvas.id, node.id, { content: original });
    await expect(
      store.updateArtboardSvg(canvas.id, node.id, {
        content: updated,
        repair: {
          phase: 'complete',
          taskId: beforeEdit.node.repairTask!.id,
        },
      })
    ).rejects.toMatchObject({ code: 'REPAIR_TASK_MISMATCH' });
  });

  test('a requested comparison reserves a neighboring board and adds a wire in the same revision', async () => {
    const store = new SvgCanvasFiles({
      mode: 'standalone',
      baseDir: path.join(homeDir, 'svg-canvases'),
    });
    const canvas = await store.create();
    const { node: source, document } = await store.createSvgArtboard(canvas.id, {
      x: 20,
      y: 25,
      width: 60,
      height: 64,
    });
    const reserved = await handleMakerSvgCanvasTool({
      action: 'push',
      canvas_id: canvas.id,
      generation: 'reserve',
      link_from: { from_id: source.id, label: '衍生' },
    });
    const next = reserved.node as typeof source;
    expect(reserved).toMatchObject({
      success: true,
      revision: document.revision + 1,
      node: { x: 136, y: 25, generationPending: true },
      edge: { fromId: source.id, toId: next.id },
    });
    expect((await store.get(canvas.id)).nodes[0]).toMatchObject({
      id: source.id,
      contentHash: source.contentHash,
    });
  });

  test('keeps a repair active across concurrent layer patches and rejects stale full delivery', async () => {
    const store = new SvgCanvasFiles({
      mode: 'standalone',
      baseDir: path.join(homeDir, 'svg-canvases'),
    });
    const canvas = await store.create();
    const svg = '<svg viewBox="0 0 32 32"><g id="hair"><circle cx="12" cy="12" r="4"/></g></svg>';
    const { node } = await store.importSvgContent(canvas.id, { content: svg });
    const baseArgs = { canvas_id: canvas.id, node_id: node.id };
    const started = await handleMakerSvgCanvasTool({
      ...baseArgs,
      action: 'push',
      repair: 'begin',
      base_content_hash: node.contentHash,
      summary: '\u0000' + '发'.repeat(81),
    });
    const patched = await handleMakerSvgCanvasTool({
      ...baseArgs,
      action: 'patch_layer',
      layer_id: 'hair',
      label: '发梢',
    });
    const fromDisk = await store.get(canvas.id);
    expect(fromDisk.nodes[0]).toMatchObject({
      workStatus: 'repairing',
      repairTask: {
        id: (started.node as typeof node).repairTask!.id,
        baseContentHash: fromDisk.nodes[0].contentHash,
        summary: '发'.repeat(80),
      },
      lastActivity: {
        kind: 'patch_layer',
        label: '发梢 · 已更新图层',
        status: 'done',
        revision: patched.revision,
        at: fromDisk.updatedAt,
      },
    });
    const moved = await store.save(canvas.id, {
      revision: fromDisk.revision,
      nodes: [
        {
          ...fromDisk.nodes[0],
          x: 190,
          lastActivity: { ...fromDisk.nodes[0].lastActivity!, label: 'Untrusted' },
        },
      ],
    });
    expect((await store.get(canvas.id)).nodes[0].lastActivity).toEqual(
      fromDisk.nodes[0].lastActivity
    );
    const completion = (started.nextAction as { arguments: Record<string, unknown> }).arguments;
    await expect(
      handleMakerSvgCanvasTool({ ...completion, svg_content: svg })
    ).resolves.toMatchObject({
      code: 'ARTBOARD_CONTENT_CHANGED',
      details: { base_content_hash: fromDisk.nodes[0].contentHash },
    });
    await expect(
      handleMakerSvgCanvasTool({
        ...completion,
        svg_content: svg,
        base_content_hash: node.contentHash,
      })
    ).resolves.toMatchObject({ code: 'ARTBOARD_CONTENT_CHANGED' });
    expect((await store.get(canvas.id)).revision).toBe(moved.revision);
    const latest = await store.inspectNodeSnapshot(canvas.id, node.id);
    const merged = latest.content.toString('utf8').replace('r="4"', 'r="6"');
    await expect(
      handleMakerSvgCanvasTool({
        ...completion,
        svg_content: merged,
        base_content_hash: latest.node.contentHash,
      })
    ).resolves.toMatchObject({
      success: true,
      node: { id: node.id, x: 190, workStatus: 'review', lastActivity: { kind: 'repair' } },
    });
    expect((await store.inspectNodeSnapshot(canvas.id, node.id)).content.toString('utf8')).toBe(
      merged
    );
  });

  test('inspect returns one committed revision when a writer commits before the SVG read', async () => {
    const baseDir = path.join(homeDir, 'svg-canvases');
    const store = new SvgCanvasFiles({ mode: 'standalone', baseDir });
    const canvas = await store.create();
    const first = '<svg viewBox="0 0 20 20"><rect width="10" height="10"/></svg>';
    const second = first.replace('width="10"', 'width="18"');
    const { document, node } = await store.createSvgArtboard(canvas.id, { content: first });
    const docPath = path.join(baseDir, canvas.id + '.json');
    const txPath = path.join(baseDir, canvas.id + '.tx.json');
    const svgPath = path.join(baseDir, node.svgPath);
    const contentHash = createHash('sha256').update(second).digest('hex');
    const newNode = { ...node, title: 'Committed together', contentHash };
    const committed = { ...document, nodes: [newNode], revision: document.revision + 1 };
    const read = fs.readFileSync.bind(fs);
    let injected = false;
    jest.spyOn(fs, 'readFileSync').mockImplementation(((file, options) => {
      if (file === svgPath && !injected) {
        injected = true;
        expect(JSON.parse(read(docPath, 'utf8')).revision).toBe(document.revision);
        fs.writeFileSync(txPath, '{}');
        fs.writeFileSync(svgPath + '.next', second);
        fs.renameSync(svgPath + '.next', svgPath);
        fs.writeFileSync(docPath + '.next', JSON.stringify(committed));
        fs.renameSync(docPath + '.next', docPath);
        fs.unlinkSync(txPath);
      }
      return Reflect.apply(read, fs, [file, options]);
    }) as typeof fs.readFileSync);
    const result = await handleMakerSvgCanvasTool({
      action: 'inspect',
      canvas_id: canvas.id,
      node_id: node.id,
      include_svg: true,
    });
    expect(injected).toBe(true);
    expect(result).toMatchObject({
      success: true,
      revision: committed.revision,
      node: { contentHash, title: newNode.title, byteSize: Buffer.byteLength(second) },
      svg: second,
    });
  });

  test('exposes complete English schema and executes end-to-end canvas/layer/link/lock/delete flow', async () => {
    expect(MAKER_SVG_CANVAS_TOOL.name).toBe('maker_svg_canvas');
    expect(MAKER_SVG_CANVAS_TOOL.description).toMatch(/REVISION_CONFLICT/);
    expect(MAKER_SVG_CANVAS_TOOL.description).toMatch(/ARTBOARD_LOCKED/);

    const caps = await handleMakerSvgCanvasTool({ action: 'capabilities' });
    expect(caps).toMatchObject({ success: true, mode: 'standalone' });

    const store = new SvgCanvasFiles({
      mode: 'standalone',
      baseDir: path.join(homeDir, 'svg-canvases'),
    });
    const created = await store.create('MCP 验收画布');

    const listed = await handleMakerSvgCanvasTool({ action: 'list' });
    expect(listed.success).toBe(true);
    expect((listed.canvases as Array<{ id: string }>).map((c) => c.id)).toContain(created.id);

    // Push first artboard
    const svgA =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><g id="core" style="display:none; fill:#3b82f6"><circle cx="32" cy="32" r="20"/></g></svg>';
    const pushA = await handleMakerSvgCanvasTool({
      action: 'push',
      canvas_id: created.id,
      title: 'Icon A',
      source: 'import',
      svg_content: svgA,
      expected_revision: created.revision,
    });
    expect(pushA).toMatchObject({
      success: true,
      node: {
        lastActivity: {
          kind: 'import',
          label: '已导入 SVG',
          status: 'done',
          revision: pushA.revision,
        },
      },
    });
    const nodeA = pushA.node as { id: string };

    // Atomic push + link_from in single revision
    const svgB =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect x="8" y="8" width="48" height="48" fill="#10b981"/></svg>';
    const pushB = await handleMakerSvgCanvasTool({
      action: 'push',
      canvas_id: created.id,
      title: 'Icon B',
      source: 'import',
      svg_content: svgB,
      expected_revision: pushA.revision,
      link_from: { from_id: nodeA.id, from_side: 'right', to_side: 'left', label: '变体' },
    });
    expect(pushB.success).toBe(true);
    expect(pushB.revision).toBe((pushA.revision as number) + 1);
    expect(pushB.edge).toMatchObject({ fromId: nodeA.id, label: '变体' });

    // Patch layer clears inline style="display:none" when setting display=inline
    const patched = await handleMakerSvgCanvasTool({
      action: 'patch_layer',
      canvas_id: created.id,
      node_id: nodeA.id,
      layer_id: 'core',
      display: 'inline',
      expected_revision: pushB.revision,
    });
    expect(patched.success).toBe(true);

    const inspected = await handleMakerSvgCanvasTool({
      action: 'inspect',
      canvas_id: created.id,
      node_id: nodeA.id,
      include_svg: true,
    });
    expect(inspected.success).toBe(true);
    expect(String(inspected.svg)).toContain('display="inline"');
    expect(String(inspected.svg)).not.toMatch(/style="[^"]*display\s*:/i);

    // Lock, reject delete while locked, then unlock and delete
    const locked = await handleMakerSvgCanvasTool({
      action: 'lock',
      canvas_id: created.id,
      node_id: nodeA.id,
      locked: true,
      expected_revision: patched.revision,
    });
    expect(locked.success).toBe(true);

    const blockedDelete = await handleMakerSvgCanvasTool({
      action: 'delete',
      canvas_id: created.id,
      node_id: nodeA.id,
      expected_revision: locked.revision,
    });
    expect(blockedDelete).toMatchObject({ success: false, code: 'ARTBOARD_LOCKED' });

    const unlocked = await handleMakerSvgCanvasTool({
      action: 'lock',
      canvas_id: created.id,
      node_id: nodeA.id,
      locked: false,
      expected_revision: locked.revision,
    });
    expect(unlocked.success).toBe(true);

    const deleted = await handleMakerSvgCanvasTool({
      action: 'delete',
      canvas_id: created.id,
      node_id: nodeA.id,
      expected_revision: unlocked.revision,
    });
    expect(deleted.success).toBe(true);
  });

  test('J15/J16/J22: strict runtime validation, render overwrite refusal, empty selected_only, and frame_id+viewport intersection', async () => {
    // J15 + R16: bad arg types, unknown keys, and cross-action mismatched keys rejected
    const badLimit = await handleMakerSvgCanvasTool({
      action: 'list',
      limit: 'not-a-number',
    });
    expect(badLimit).toMatchObject({ success: false, code: 'INVALID_ARGS' });

    const unknownKey = await handleMakerSvgCanvasTool({
      action: 'list',
      extra_bogus: true,
    });
    expect(unknownKey).toMatchObject({ success: false, code: 'INVALID_ARGS' });

    const createWithLocked = await handleMakerSvgCanvasTool({
      action: 'push',
      canvas_id: '00000000-0000-4000-8000-000000000001',
      title: 'Locked On Create',
      source: 'import',
      svg_content: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"/>',
      locked: true,
    });
    expect(createWithLocked).toMatchObject({ success: false, code: 'INVALID_ARGS' });

    const badTarget = await handleMakerSvgCanvasTool({
      action: 'list',
      target_dir: homeDir,
    });
    expect(badTarget).toMatchObject({ success: false, code: 'PROJECT_NOT_BOUND' });

    // J22: inspect with selected_only: true on empty selection returns empty sets, and frame_id + viewport intersect
    const store = new SvgCanvasFiles({
      mode: 'standalone',
      baseDir: path.join(homeDir, 'svg-canvases'),
    });
    const created = await store.create('Filter Test');
    const canvasId = created.id;
    const pushed1 = await handleMakerSvgCanvasTool({
      action: 'push',
      canvas_id: canvasId,
      title: 'Inside',
      source: 'import',
      x: 20,
      y: 20,
      width: 100,
      height: 100,
      svg_content:
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="80" height="80" fill="#38bdf8"/></svg>',
    });
    const pushed2 = await handleMakerSvgCanvasTool({
      action: 'push',
      canvas_id: canvasId,
      title: 'Far',
      source: 'import',
      x: 500,
      y: 20,
      width: 100,
      height: 100,
      svg_content:
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="80" height="80" fill="#f97316"/></svg>',
    });
    expect(pushed1.success && pushed2.success).toBe(true);

    const emptySel = await handleMakerSvgCanvasTool({
      action: 'inspect',
      canvas_id: canvasId,
      selected_only: true,
    });
    expect(emptySel.success).toBe(true);
    const emptyCanvas = emptySel.canvas as { nodes: unknown[]; items: unknown[]; edges: unknown[] };
    expect(emptyCanvas.nodes).toEqual([]);
    expect(emptyCanvas.items).toEqual([]);
    expect(emptyCanvas.edges).toEqual([]);

    // Save a Frame covering BOTH nodes (0..700), then query with frame_id + narrow viewport (0..200) -> only Inside matches!
    const docNow = await store.get(canvasId);
    await store.save(canvasId, {
      revision: docNow.revision,
      nodes: docNow.nodes,
      items: [
        {
          id: 'frm-wide',
          type: 'frame',
          x: 0,
          y: 0,
          width: 700,
          height: 200,
          title: 'Wide Frame',
        },
      ],
    });
    const intersected = await handleMakerSvgCanvasTool({
      action: 'inspect',
      canvas_id: canvasId,
      frame_id: 'frm-wide',
      viewport: { x: 0, y: 0, width: 200, height: 200 },
    });
    expect(intersected.success).toBe(true);
    const intersectedCanvas = intersected.canvas as { nodes: Array<{ title: string }> };
    expect(intersectedCanvas.nodes.map((n) => n.title)).toEqual(['Inside']);

    // J16: render refuses overwriting an existing file by default
    const existingOut = path.join(homeDir, 'existing.png');
    fs.writeFileSync(existingOut, 'preexisting');
    const refused = await handleMakerSvgCanvasTool({
      action: 'render',
      canvas_id: canvasId,
      node_id: (pushed1.node as { id: string }).id,
      out_path: existingOut,
    });
    expect(refused).toMatchObject({ success: false, code: 'FILE_EXISTS' });
    expect(fs.readFileSync(existingOut, 'utf8')).toBe('preexisting');
  });
});
