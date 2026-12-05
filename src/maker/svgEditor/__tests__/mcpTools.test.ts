import fs from 'node:fs';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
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
      svg_content: svgA,
      expected_revision: created.revision,
    });
    expect(pushA.success).toBe(true);
    const nodeA = pushA.node as { id: string };

    // Atomic push + link_from in single revision
    const svgB =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect x="8" y="8" width="48" height="48" fill="#10b981"/></svg>';
    const pushB = await handleMakerSvgCanvasTool({
      action: 'push',
      canvas_id: created.id,
      title: 'Icon B',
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
