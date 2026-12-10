import childProcess from 'node:child_process';
import fs from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { runMakerCli } from '../../cli/commands.js';
import * as consoleCli from '../../console/cli.js';
import * as modelDiscovery from '../../console/canvasImageModels.js';
import * as proxy from '../../server/mcp.js';
import type { MakerRemoteProxyManager } from '../../server/remoteProxyManager.js';
import { getProjectConfigPath } from '../../storage.js';
import { validateSvgAssetSpec } from '../controls.js';
import { SvgCanvasFiles } from '../files.js';
import { handleMakerSvgCanvasTool, MAKER_SVG_CANVAS_TOOL } from '../mcpTools.js';
import { generateSvgCanvasImage, svgImageProviders } from '../imageRoutes.js';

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
      designSystem: {
        source: 'src/maker/designSystem/',
        docs: 'docs/MAKER_UI_DESIGN_SYSTEM.md',
        style: 'flat-matte',
        themes: ['dark', 'light'],
        colorFamilies: ['blue', 'green', 'amber', 'coral', 'plum', 'crimson'],
        iconCount: 36,
        iconNames: expect.arrayContaining(['play', 'group', 'frame', 'link']),
      },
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

  test('MCP links, inspects and unlinks a group and a frame with four-way anchors', async () => {
    const store = new SvgCanvasFiles({
      mode: 'standalone',
      baseDir: path.join(homeDir, 'svg-canvases'),
    });
    const canvas = await store.create();
    const frame = { id: 'frame_main', type: 'frame', x: 0, y: 0, width: 140, height: 140 };
    const group = { id: 'group_main', name: 'Review', color: 'blue' };
    const initial = await store.save(canvas.id, {
      revision: canvas.revision,
      nodes: [],
      items: [
        frame,
        { id: 'note_main', type: 'note', text: 'Review', x: 10, y: 10, groupId: group.id },
      ],
      groups: [group],
    });
    const scope = { canvas_id: canvas.id };
    const first = await handleMakerSvgCanvasTool({
      action: 'link',
      ...scope,
      expected_revision: initial.revision,
      from_id: group.id,
      to_id: frame.id,
      from_side: 'top',
      to_side: 'bottom',
    });
    expect(first).toMatchObject({
      success: true,
      edge: { fromId: group.id, toId: frame.id, fromSide: 'top', toSide: 'bottom' },
    });
    const second = await handleMakerSvgCanvasTool({
      action: 'link',
      ...scope,
      expected_revision: first.revision,
      from_id: frame.id,
      to_id: group.id,
      from_side: 'left',
      to_side: 'right',
    });
    expect(second).toMatchObject({
      success: true,
      edge: { fromId: frame.id, toId: group.id, fromSide: 'left', toSide: 'right' },
    });
    for (const filter of [{}, { frame_id: frame.id }]) {
      await expect(
        handleMakerSvgCanvasTool({ action: 'inspect', ...scope, ...filter })
      ).resolves.toMatchObject({
        success: true,
        canvas: { groups: [group], edges: [first.edge, second.edge] },
      });
    }
    await expect(
      handleMakerSvgCanvasTool({
        action: 'unlink',
        ...scope,
        expected_revision: second.revision,
        from_id: frame.id,
        to_id: group.id,
      })
    ).resolves.toMatchObject({ success: true, edge: second.edge });
    expect((await store.get(canvas.id)).edges).toEqual([first.edge]);
  });

  test('MCP advertises external image jobs and supports their local lifecycle', async () => {
    const store = new SvgCanvasFiles({
      mode: 'standalone',
      baseDir: path.join(homeDir, 'svg-canvases'),
    });
    const canvas = await store.create();
    const scope = { canvas_id: canvas.id };
    const svg = await handleMakerSvgCanvasTool({
      action: 'push',
      ...scope,
      generation: 'reserve',
      agent_id: 'vector-agent',
    });
    const external = await handleMakerSvgCanvasTool({
      action: 'reserve_image',
      ...scope,
      expected_revision: svg.revision,
      prompt: 'Remove background',
      agent_id: 'image-agent',
      operation: 'cutout',
      aspect_ratio: '3:4',
      mask_bbox: { x: 1, y: 2, width: 3, height: 4 },
    });
    expect(external).toMatchObject({
      success: true,
      item: { status: 'generating' },
      nextAction: { arguments: { action: 'push_image' } },
    });
    const itemId = (external.item as { id: string }).id;
    jest.spyOn(consoleCli, 'svgEditorContext').mockResolvedValue({
      status: 'active',
      canvasId: canvas.id,
    } as unknown as Awaited<ReturnType<typeof consoleCli.svgEditorContext>>);
    for (const args of [{ action: 'context' }, { action: 'inspect', ...scope }]) {
      expect(await handleMakerSvgCanvasTool(args)).toMatchObject({
        activeAgents: [
          { agentId: 'vector-agent', count: 1 },
          { agentId: 'image-agent', count: 1, tasks: [{ id: itemId, kind: 'image' }] },
        ],
        pendingImageJobs: [
          {
            itemId,
            prompt: 'Remove background',
            operation: 'cutout',
            aspectRatio: '3:4',
            maskBbox: { x: 1, y: 2, width: 3, height: 4 },
          },
        ],
      });
    }
    const png =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==';
    const file = path.join(homeDir, 'fixture.png');
    fs.writeFileSync(file, Buffer.from(png, 'base64'));
    const reservedArgs = (external.nextAction as { arguments: Record<string, unknown> }).arguments;
    expect(await handleMakerSvgCanvasTool({ ...reservedArgs, file_path: file })).toMatchObject({
      success: true,
      item: { id: itemId, status: 'ready', generation: { provider: 'mcp' } },
    });
    const another = await handleMakerSvgCanvasTool({
      action: 'reserve_image',
      ...scope,
      prompt: 'Fixture',
    });
    const secondId = (another.item as { id: string }).id;
    expect(
      await handleMakerSvgCanvasTool({
        action: 'fail_image',
        ...scope,
        item_id: secondId,
        error: 'Fixture error',
      })
    ).toMatchObject({
      success: true,
      item: { status: 'failed', generation: { error: 'Fixture error' } },
    });
    expect(
      await handleMakerSvgCanvasTool({ action: 'cancel_image', ...scope, item_id: secondId })
    ).toMatchObject({ success: true });
    expect(await handleMakerSvgCanvasTool({ action: 'inspect', ...scope })).toMatchObject({
      pendingImageJobs: [],
    });
  });

  test('confirmed Maker generation uses the bound manager once with the provider-required dimensions', async () => {
    const project = path.join(homeDir, 'project');
    const marker = getProjectConfigPath(project);
    fs.mkdirSync(path.dirname(marker), { recursive: true });
    fs.writeFileSync(marker, '{"project_id":"local-fixture"}');
    const file = 'assets/image/fixture.png';
    fs.mkdirSync(path.dirname(path.join(project, file)), { recursive: true });
    fs.writeFileSync(
      path.join(project, file),
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==',
        'base64'
      )
    );
    const store = new SvgCanvasFiles({ mode: 'project', projectRoot: project });
    const canvas = await store.create();
    const manager = {} as MakerRemoteProxyManager;
    jest.spyOn(modelDiscovery, 'canvasImageModels').mockResolvedValue({
      provider: { source: 'maker', identity: 'test' },
      tool: 'generate_image',
      origin: 'mcp',
      label: 'Fixture',
      models: [{ id: 'fixture', label: 'Fixture' }],
      defaultModel: 'fixture',
      aspectRatio: { required: true, values: ['16:9'] },
    });
    const run = jest.spyOn(proxy, 'callRemoteProxyTool').mockResolvedValue({
      content: [{ type: 'text', text: JSON.stringify({ success: true, localPath: file }) }],
    });
    expect(await svgImageProviders(store, manager)).toMatchObject({
      maker: { available: true, models: [{ id: 'fixture' }] },
    });
    expect(run).not.toHaveBeenCalled();
    const receipt = await generateSvgCanvasImage(
      store,
      canvas.id,
      {
        confirmed: true,
        prompt: 'Fixture',
        provider: 'maker',
        aspectRatio: '16:9',
      },
      manager
    );
    expect(receipt).toMatchObject({
      remoteStatus: 'succeeded',
      item: { status: 'ready', generation: { provider: 'maker' } },
    });
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith(
      expect.objectContaining({
        manager,
        targetDir: store.projectRoot,
        name: 'generate_image',
        retryExpiredAuth: false,
        args: expect.objectContaining({ target_size: '1024x576', model: 'fixture' }),
      })
    );
  });

  test('discovers a timeline review and submits tracks on a frozen board without rewriting SVG', async () => {
    const store = new SvgCanvasFiles({
      mode: 'standalone',
      baseDir: path.join(homeDir, 'svg-canvases'),
    });
    const canvas = await store.create();
    const source = '<svg viewBox="0 0 30 30"><circle id="dot" r="5"/></svg>';
    const tracks = [
      {
        id: 'fade',
        kind: 'appearance',
        property: 'opacity',
        targetId: 'dot',
        keys: [
          { atMs: 0, value: 1 },
          { atMs: 300, value: 0.5 },
        ],
      },
    ];
    const spec = { schema: 1, controls: [], timeline: { durationMs: 300, tracks } };
    const { node } = await store.importSvgContent(canvas.id, { content: source, spec });
    const frozen = await store.updateArtboardSvg(canvas.id, node.id, { freezeBase: true });
    const assembly = await store.createAssemblyArtboard(canvas.id, {
      width: 120,
      height: 120,
      parts: [{ id: 'source', sourceNodeId: node.id }],
    });
    const stamp = {
      id: 'timeline_review',
      type: 'stamp',
      stampId: 'revise',
      label: '返修',
      x: 0,
      y: 0,
      width: 80,
      height: 30,
      review: {
        targetNodeId: node.id,
        status: 'open',
        mode: 'in-place',
        round: 1,
        timelineTarget: { trackIds: [' fade ', 'fade'], atMs: 180, rangeMs: [210, 150] },
      },
    };
    const saved = await store.save(canvas.id, {
      revision: assembly.document.revision,
      nodes: assembly.document.nodes,
      items: [
        stamp,
        { ...stamp, id: 'visual_review', review: { ...stamp.review, timelineTarget: undefined } },
      ],
    });
    // Model a saved repair task that predates the restriction on starting repairs on assemblies.
    const task = {
      id: randomUUID(),
      baseContentHash: assembly.node.contentHash,
      summary: '保留组合返修',
      reviewId: 'visual_review',
      reviewRound: 1,
      requiresBaseConfirmation: true,
    };
    fs.writeFileSync(
      path.join(homeDir, 'svg-canvases', canvas.id + '.json'),
      JSON.stringify({
        ...saved,
        nodes: saved.nodes.map((entry) =>
          entry.id === assembly.node.id
            ? { ...entry, workStatus: 'repairing', repairTask: task }
            : entry
        ),
      })
    );
    const previousAssembly = await store.inspectNodeSnapshot(canvas.id, assembly.node.id);
    expect(previousAssembly.node).toMatchObject({ repairTask: task, workStatus: 'repairing' });
    const oldTime = new Date('2025-01-01T00:00:00Z');
    fs.utimesSync(previousAssembly.file, oldTime, oldTime);
    const previousMtime = fs.statSync(previousAssembly.file).mtimeMs;
    const scope = { canvas_id: canvas.id, node_id: node.id };
    jest.spyOn(consoleCli, 'svgEditorContext').mockResolvedValue({
      status: 'active',
      canvasId: canvas.id,
      selectedNodeIds: [node.id],
    } as unknown as Awaited<ReturnType<typeof consoleCli.svgEditorContext>>);
    const expected = {
      reviewId: stamp.id,
      timelineTarget: { trackIds: ['fade'], atMs: 180, rangeMs: [150, 210] },
      nextAction: {
        tool: 'maker_svg_canvas',
        arguments: {
          action: 'push',
          ...scope,
          review_id: stamp.id,
          expected_revision: saved.revision,
          summary: expect.any(String),
        },
        requires: expect.stringMatching(/inspect\(include_geometry=true\).*spec\.timeline\.tracks/),
      },
    };
    await expect(handleMakerSvgCanvasTool({ action: 'context' })).resolves.toMatchObject({
      pendingReviews: [expected, { reviewId: 'visual_review' }],
    });
    const inspected = await handleMakerSvgCanvasTool({
      action: 'inspect',
      ...scope,
      include_geometry: true,
    });
    expect(inspected).toMatchObject({ pendingReviews: [expected, { reviewId: 'visual_review' }] });
    const [{ nextAction }] = inspected.pendingReviews as Array<{
      nextAction: { arguments: Record<string, unknown> };
    }>;
    for (const field of ['svg_content', 'file_path', 'repair', 'generation'])
      expect(nextAction.arguments).not.toHaveProperty(field);
    const cli = async (args: string[]) => {
      const stdout = jest.spyOn(process.stdout, 'write').mockReturnValue(true);
      const exitCode = process.exitCode;
      try {
        await runMakerCli(args);
        return JSON.parse(stdout.mock.calls.map(([line]) => String(line)).join(''));
      } finally {
        stdout.mockRestore();
        process.exitCode = exitCode;
      }
    };
    const cliInspect = await cli([
      'svg',
      'inspect',
      '--standalone',
      '--canvas-id',
      canvas.id,
      '--node-id',
      node.id,
      '--json',
    ]);
    const cliArgs = cliInspect.pendingReviews[0].nextAction.args as string[];
    expect(cliArgs).toEqual(
      expect.arrayContaining(['update', '--spec', 'SPEC.json', '--review-id', stamp.id])
    );
    expect(cliArgs).not.toContain('--repair');
    expect(cliArgs).not.toContain('--file');
    const withFade = (value: number) => ({
      ...spec,
      timeline: {
        ...spec.timeline,
        tracks: [
          {
            ...tracks[0],
            keys: [
              { atMs: 0, value: 1 },
              { atMs: 300, value },
            ],
          },
        ],
      },
    });
    const revisedSpec = withFade(0.8);
    const submission = { ...nextAction.arguments, spec: revisedSpec, summary: '放缓淡出' };
    await expect(
      handleMakerSvgCanvasTool({ ...submission, svg_content: source })
    ).resolves.toMatchObject({
      success: false,
      code: 'INVALID_ARGS',
    });
    const unrelatedSpec = {
      ...spec,
      timeline: {
        ...spec.timeline,
        tracks: [
          ...tracks,
          {
            id: 'move',
            targetId: 'dot',
            property: 'pose',
            kind: 'transform',
            keys: [{ atMs: 0, value: { translate: [1, 0] } }],
          },
        ],
      },
    };
    for (const [overrides, code] of [
      [{ review_id: 'visual_review' }, 'TIMELINE_REVIEW_TARGET_REQUIRED'],
      [{ expected_revision: undefined }, 'EXPECTED_REVISION_REQUIRED'],
      [{ freeze_base: false }, 'TIMELINE_REVIEW_SPEC_ONLY'],
      [{ title: '非轨道修改' }, 'TIMELINE_REVIEW_SPEC_ONLY'],
      [{ locked: false }, 'TIMELINE_REVIEW_SPEC_ONLY'],
      [{ spec }, 'TIMELINE_REVIEW_TRACKS_UNCHANGED'],
      [{ spec: unrelatedSpec }, 'TIMELINE_REVIEW_TRACKS_UNCHANGED'],
    ] as const) {
      await expect(
        handleMakerSvgCanvasTool({ ...submission, ...overrides })
      ).resolves.toMatchObject({
        success: false,
        code,
      });
    }
    const rejected = await store.get(canvas.id);
    expect(rejected.revision).toBe(saved.revision);
    expect(rejected.nodes[0].baseFrozenHash).toBe(frozen.node.contentHash);
    expect(rejected.items?.[0]).toMatchObject({ review: { status: 'open' } });
    await expect(
      store.updateArtboardSvg(canvas.id, node.id, {
        reviewId: stamp.id,
        spec: revisedSpec,
        preflight: jest.fn(),
      })
    ).rejects.toMatchObject({ code: 'EXPECTED_REVISION_REQUIRED' });
    const result = await handleMakerSvgCanvasTool(submission);
    expect(result).toMatchObject({
      success: true,
      revision: saved.revision + 1,
      node: {
        id: node.id,
        contentHash: node.contentHash,
        baseFrozenHash: node.contentHash,
        spec: revisedSpec,
      },
    });
    const snapshot = await store.inspectNodeSnapshot(canvas.id, node.id);
    expect(snapshot.content.equals(Buffer.from(source))).toBe(true);
    const currentAssembly = await store.inspectNodeSnapshot(canvas.id, assembly.node.id);
    expect(currentAssembly.content.equals(previousAssembly.content)).toBe(true);
    expect(fs.statSync(currentAssembly.file).mtimeMs).toBe(previousMtime);
    expect(currentAssembly.node).toMatchObject({
      workStatus: 'repairing',
      repairTask: task,
      spec: {
        timeline: {
          tracks: [
            {
              keys: [
                { atMs: 0, value: 1 },
                { atMs: 300, value: 0.8 },
              ],
            },
          ],
        },
      },
    });
    expect(snapshot.document.items?.[0]).toMatchObject({
      label: '待复审',
      review: {
        status: 'revised',
        resolvedByNodeId: node.id,
        revisedAtRevision: snapshot.document.revision,
        resolutionSummary: '放缓淡出',
        updatedAt: snapshot.document.updatedAt,
      },
    });
    const waiting = await handleMakerSvgCanvasTool({ action: 'inspect', ...scope });
    expect((waiting.pendingReviews as unknown[])[0]).not.toHaveProperty('nextAction');
    await expect(handleMakerSvgCanvasTool(submission)).resolves.toMatchObject({
      success: false,
      code: 'REVISION_CONFLICT',
    });
    await expect(
      handleMakerSvgCanvasTool({ ...submission, expected_revision: snapshot.document.revision })
    ).resolves.toMatchObject({
      success: false,
      code: 'TIMELINE_REVIEW_TRACKS_UNCHANGED',
    });
    await expect(
      handleMakerSvgCanvasTool({
        ...submission,
        spec: withFade(0.7),
        expected_revision: snapshot.document.revision,
      })
    ).resolves.toMatchObject({
      success: true,
      revision: snapshot.document.revision + 1,
    });
    const specFile = path.join(homeDir, 'motion.json');
    fs.writeFileSync(specFile, JSON.stringify(withFade(0.6)));
    expect(
      await cli(
        cliArgs.map((arg) =>
          arg === 'SPEC.json'
            ? specFile
            : arg === String(saved.revision)
              ? String(snapshot.document.revision + 1)
              : arg
        )
      )
    ).toMatchObject({ ok: true, revision: snapshot.document.revision + 2 });
    const beforeApproval = await store.get(canvas.id);
    const approved = await store.save(canvas.id, {
      revision: beforeApproval.revision,
      nodes: beforeApproval.nodes,
      items: [{ ...stamp, review: { ...stamp.review, status: 'approved' } }],
    });
    await expect(
      handleMakerSvgCanvasTool({ ...submission, expected_revision: approved.revision })
    ).resolves.toMatchObject({
      success: false,
      code: 'REVIEW_CONFLICT',
    });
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
    const spawn = jest.spyOn(childProcess, 'spawn');
    const refused = await handleMakerSvgCanvasTool({
      action: 'render',
      canvas_id: canvasId,
      node_id: (pushed1.node as { id: string }).id,
      out_path: existingOut,
    });
    expect(refused).toMatchObject({ success: false, code: 'FILE_EXISTS' });
    expect(spawn).not.toHaveBeenCalled();
    expect(fs.readFileSync(existingOut, 'utf8')).toBe('preexisting');
  });
});
