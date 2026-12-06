import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { runMakerCli } from '../../cli/commands.js';
import {
  applyPoint,
  formatSvgMatrix,
  identity,
  invert,
  multiply,
  parseSvgTransform,
  transformRect,
} from '../affine2d.js';
import { SvgCanvasFiles } from '../files.js';
import { handleMakerSvgCanvasTool } from '../mcpTools.js';
import { handleStandaloneSvgEditorRoute } from '../routes.js';
import { canvasHandbook } from '../guideDocsContent.js';
import {
  batchSetSvgPivots,
  inspectSvgGeometryAnchors,
  patchSvgLayer,
  reparentSvgLayer,
} from '../svgInfo.js';
import type { Rect2D } from '../tracksContract.js';

const inlineFixture = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-120 -80 320 240">
  <defs><mask id="visor-mask"><g id="mask-shapes"><rect width="320" height="240"/></g></mask></defs>
  <g id="back-cloak"><path d="M-40 -20 L80 -20 L95 110 L-55 110 Z"/></g>
  <g id="torso" data-pivot="10 30" transform="translate(10, 12) rotate(30) scale(0.7, 1.2)">
    <rect x="-28" y="-32" width="56" height="72"/>
    <g id="shoulder" data-pivot="24 -16" transform="translate(24, -16) rotate(-15)">
      <circle cx="0" cy="0" r="14"/>
      <g id="gear-child" data-pivot="18 6" transform="translate(18, 6)">
        <rect x="-10" y="-10" width="20" height="20"/>
      </g>
    </g>
  </g>
  <g id="front-shield"><rect x="-16" y="4" width="34" height="58"/></g>
</svg>`;
const fixturePath = process.env.MAKER_SVG_CTM_FIXTURE;
const fixture = fixturePath ? fs.readFileSync(fixturePath, 'utf8') : inlineFixture;

function expectRect(actual: Rect2D | undefined, expected: Rect2D | undefined) {
  expect(actual).toBeDefined();
  expect(expected).toBeDefined();
  for (const key of ['x', 'y', 'width', 'height'] as const)
    expect(actual?.[key]).toBeCloseTo(expected![key], 9);
}

test('full affine transforms, pivot rotation, rectangle corners and normalized inversion', () => {
  const parsed = parseSvgTransform(
    'translate(6, 3) rotate(90, 1, 2) scale(2 3) skewX(45) skewY(-45) matrix(1 0 .25 1 0 0)'
  );
  expect(parsed.approximate).toBe(false);
  expect(parseSvgTransform(formatSvgMatrix(parsed.matrix)).matrix).toEqual(parsed.matrix);
  const inverse = invert(parsed.matrix);
  const back = applyPoint(inverse, applyPoint(parsed.matrix, [7, -4]));
  expect(back[0]).toBeCloseTo(7);
  expect(back[1]).toBeCloseTo(-4);
  expect(multiply(invert(identity()), identity())).toEqual(identity());
  const fixedPivot = applyPoint(parseSvgTransform('rotate(45 2 3)').matrix, [2, 3]);
  expect(fixedPivot[0]).toBeCloseTo(2, 12);
  expect(fixedPivot[1]).toBeCloseTo(3, 12);
  expectRect(
    transformRect(parseSvgTransform('rotate(90)').matrix, { x: 0, y: 0, width: 3, height: 5 }),
    { x: -5, y: 0, width: 5, height: 3 }
  );
  for (const value of ['scale(0, 1)', 'matrix(1 1 1 1.00000000000001 0 0)']) {
    expect(() => invert(parseSvgTransform(value).matrix)).toThrow(
      expect.objectContaining({ code: 'MATRIX_SINGULAR' })
    );
  }
  expect(invert(parseSvgTransform('scale(1e-50)').matrix).a).toBeCloseTo(1e50, -37);
  expect(parseSvgTransform('unknown(1) translate(2)').approximate).toBe(true);
});

test('negative viewBox anchors identify root-space pivots and compact adjacent layers', () => {
  const [anchor] = inspectSvgGeometryAnchors(fixture, { layerIds: ['gear-child'] });
  expect(anchor).toMatchObject({
    id: 'gear-child',
    parentId: 'shoulder',
    basis: 'exact',
    localToParent: { e: 18, f: 6 },
    pivotLocal: [18, 6],
  });
  expect(anchor.localToRoot.b).not.toBe(0);
  expect(anchor.pivotRoot).toEqual(applyPoint(anchor.localToRoot, [18, 6]));
  expectRect(
    anchor.bboxRoot,
    transformRect(anchor.localToRoot, { x: -10, y: -10, width: 20, height: 20 })
  );
  const geometry = inspectSvgGeometryAnchors(fixture, {
    layerIds: ['torso'],
    neighbors: true,
    maxDepth: 1,
  });
  expect(geometry.map(({ id }) => id)).toEqual(expect.arrayContaining(['back-cloak', 'torso']));
  expect(geometry.find(({ id }) => id === 'torso')).toMatchObject({
    prevSiblingId: 'back-cloak',
    nextSiblingId: expect.any(String),
  });
  expect(JSON.stringify(geometry)).not.toContain('<path');
  expect(
    inspectSvgGeometryAnchors(
      '<svg><svg id="nested" x="1" viewBox="0 0 5 5"><use id="reference" href="#x"/></svg></svg>'
    )
  ).toMatchObject([
    { id: 'nested', basis: 'approximate' },
    { id: 'reference', basis: 'approximate' },
  ]);
});

test('pivot batch maps between local and root and clears specific pivots', () => {
  const [anchor] = inspectSvgGeometryAnchors(fixture, { layerIds: ['gear-child'] });
  const point = applyPoint(anchor.localToRoot, [4, 7]);
  const edited = batchSetSvgPivots(fixture, [
    { layerId: 'gear-child', point, space: 'root' },
    { layerId: 'torso', point: null },
  ]);
  expect(edited.changes[0].nextLocal?.[0]).toBeCloseTo(4, 10);
  expect(edited.changes[0].nextLocal?.[1]).toBeCloseTo(7, 10);
  expect(edited.changes[1]).toMatchObject({ previousLocal: [10, 30], nextLocal: null });
  expect(
    inspectSvgGeometryAnchors(edited.svg, { layerIds: ['torso'] })[0].pivotLocal
  ).toBeUndefined();
  expect(() =>
    batchSetSvgPivots(fixture, [
      { layerId: 'gear-child', point: [4, 7] },
      { layerId: 'missing', point: null },
    ])
  ).toThrow(expect.objectContaining({ code: 'LAYER_NOT_FOUND' }));
});

test('reparent preserves rest geometry and refuses cycles, defs, singular matrices and draw-order changes', () => {
  const moved = reparentSvgLayer(fixture, {
    layerId: 'gear-child',
    parentId: 'torso',
    dryRun: true,
  });
  expect(moved).toMatchObject({
    dryRun: true,
    previousParentId: 'shoulder',
    nextParentId: 'torso',
  });
  expectRect(moved.afterRootBbox, moved.beforeRootBbox);
  expect(inspectSvgGeometryAnchors(moved.svg, { layerIds: ['gear-child'] })[0].parentId).toBe(
    'torso'
  );
  const cyclic = { layerId: 'torso', parentId: 'gear-child' };
  for (const [source, request, reason] of [
    [fixture, cyclic, 'parent-cycle'],
    [inlineFixture, { layerId: 'gear-child', parentId: 'mask-shapes' }, 'unsupported-parent'],
    [
      fixture.replace('scale(0.7, 1.2)', 'scale(0, 1.2)'),
      { layerId: 'gear-child', parentId: 'torso' },
      'singular-matrix',
    ],
    [fixture, { layerId: 'gear-child', parentId: 'front-shield' }, 'paint-order'],
  ] as const) {
    expect(() => reparentSvgLayer(source, request)).toThrow(
      expect.objectContaining({
        code: 'REPARENT_UNSAFE',
        details: expect.objectContaining({ reason }),
      })
    );
  }
  const wrap = reparentSvgLayer(fixture, {
    layerId: 'gear-child',
    wrap: { id: 'new-group', label: '新增骨骼' },
  });
  expectRect(wrap.afterRootBbox, wrap.beforeRootBbox);
  expect(wrap.svg).toContain('id="new-group" data-label="新增骨骼"');
});

test('retains animated declarations using a structural compensation wrapper', () => {
  const source =
    '<svg><style>@keyframes sway{to{transform:rotate(9deg)}}#arm{animation:sway 1s infinite}</style><g id="body"><g id="joint" transform="rotate(15)"><g id="arm" transform="translate(5 2)"><rect width="5" height="9"/><animateTransform attributeName="transform" type="translate" values="5 2;8 3" dur="1s"/></g></g></g></svg>';
  const result = reparentSvgLayer(source, { layerId: 'arm', parentId: 'body' });
  expect(result.usedWrapper).toBe(true);
  expect(result.svg).toContain('<g id="arm" transform="translate(5 2)">');
  expect(result.svg).toContain('<animateTransform attributeName="transform"');
  expect(result.svg).toContain('#arm{animation:sway 1s infinite}');
  expectRect(result.beforeRootBbox, result.afterRootBbox);
});

const plates =
  '<svg xmlns="http://www.w3.org/2000/svg"><g data-assembly-slot="first"><rect id="first_plate" data-orig-id="plate"/></g><g data-assembly-slot="second" xmlns:v="http://www.w3.org/2000/svg"><rect id="second_plate" data-orig-id="plate"/></g></svg>';

test('scoped patch resolves the selected slot and inherits its namespace for replacement XML', () => {
  expect(patchSvgLayer(plates, 'second::plate', { label: 'Edited' })).toBe(
    plates.replace(
      'id="second_plate" data-orig-id="plate"',
      'id="second_plate" data-orig-id="plate" data-label="Edited"'
    )
  );
  expect(patchSvgLayer(plates, 'second::plate', { replaceXml: '<v:rect width="12"/>' })).toContain(
    '<v:rect width="12" id="second_plate" data-orig-id="plate"'
  );
  expect(() => patchSvgLayer(plates, 'plate', { label: 'Ambiguous' })).toThrow(
    expect.objectContaining({ code: 'LAYER_AMBIGUOUS', status: 409 })
  );
});

describe('geometry micro-edit transactions', () => {
  let home: string;
  let savedHome: string | undefined;
  let store: SvgCanvasFiles;

  beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-svg-geometry-'));
    savedHome = process.env.TAPTAP_MAKER_HOME;
    process.env.TAPTAP_MAKER_HOME = home;
    store = new SvgCanvasFiles({ mode: 'standalone', baseDir: path.join(home, 'svg-canvases') });
  });

  afterEach(() => {
    if (savedHome === undefined) delete process.env.TAPTAP_MAKER_HOME;
    else process.env.TAPTAP_MAKER_HOME = savedHome;
    fs.rmSync(home, { recursive: true, force: true });
  });

  async function createFixture() {
    const canvas = await store.create();
    return store.importSvgContent(canvas.id, {
      content: fixture,
      spec: { schema: 1, controls: [] },
    });
  }

  test('freezes existing SVG bytes while permitting metadata, track and guarded repair updates', async () => {
    const { document, node } = await createFixture();
    const update = (options: Parameters<SvgCanvasFiles['updateArtboardSvg']>[2]) =>
      store.updateArtboardSvg(document.id, node.id, options);
    const frozen = await update({ freezeBase: true });
    expect(frozen.node.baseFrozenHash).toBe(node.contentHash);
    const changed = fixture.replace('</svg>', '<rect width="4" height="4"/></svg>');
    const blocked = {
      code: 'BASE_FROZEN',
      status: 409,
      details: {
        baseFrozenHash: node.contentHash,
        contentHash: node.contentHash,
        recommendedActions: expect.arrayContaining([
          'patch_layer',
          'push(spec only without content)',
        ]),
        hint: expect.stringContaining('spec.timeline.tracks'),
      },
    };
    await expect(update({ content: changed })).rejects.toMatchObject(blocked);
    await expect(
      update({ content: changed, force: true, freezeBase: false })
    ).rejects.toMatchObject(blocked);
    const afterRejection = await store.inspectNodeSnapshot(document.id, node.id);
    expect(afterRejection.content.toString('utf8')).toBe(fixture);
    expect(afterRejection.document.revision).toBe(frozen.document.revision);

    const spec = {
      schema: 1,
      timeline: {
        durationMs: 100,
        tracks: [
          {
            id: 'move',
            kind: 'transform',
            property: 'pose',
            targetId: 'gear-child',
            keys: [
              { atMs: 0, value: {} },
              { atMs: 100, value: { translate: [2, 0] } },
            ],
          },
        ],
      },
    };
    const edited = await update({ spec });
    expect(edited.node).toMatchObject({
      contentHash: node.contentHash,
      baseFrozenHash: node.contentHash,
      spec: { timeline: { tracks: spec.timeline.tracks } },
    });
    await expect(
      update({ content: fixture, title: 'Named', coverTimeMs: 50 })
    ).resolves.toMatchObject({
      node: { title: 'Named', coverTimeMs: 50, baseFrozenHash: node.contentHash },
    });
    const started = await update({ repair: { phase: 'begin', baseContentHash: node.contentHash } });
    const repair = { phase: 'complete' as const, taskId: started.node.repairTask?.id };
    await expect(update({ content: changed, repair, preflight: jest.fn() })).rejects.toMatchObject(
      blocked
    );
    expect((await store.get(document.id)).revision).toBe(started.document.revision);
    expect((await store.get(document.id)).nodes[0].repairTask).toEqual(started.node.repairTask);
    const finished = await update({ content: changed, repair, allowFrozenBaseOverwrite: true });
    expect(finished.node.baseFrozenHash).toBe(node.contentHash);
    expect(finished.node.contentHash).not.toBe(node.contentHash);
    const synced = await update({ freezeBase: true });
    expect(synced.node.baseFrozenHash).toBe(finished.node.contentHash);
    expect((await update({ freezeBase: false })).node.baseFrozenHash).toBeNull();
  });

  test('MCP replies guide reserve, completion, frozen inspect and micro-edits', async () => {
    const canvas = await store.create();
    const canvas_id = canvas.id;
    const reserved = await handleMakerSvgCanvasTool({
      action: 'push',
      canvas_id,
      generation: 'reserve',
    });
    expect(reserved).toMatchObject({
      success: true,
      workflowHint: { stage: 'reserved' },
      nextAction: expect.any(Object),
    });
    const node_id = (await store.get(canvas.id)).nodes[0].id;
    const args = { canvas_id, node_id };
    const push = (options: Record<string, unknown>) =>
      handleMakerSvgCanvasTool({ ...args, action: 'push', ...options });
    await expect(
      push({
        generation: 'complete',
        svg_content: fixture,
        spec: { schema: 1, controls: [] },
      })
    ).resolves.toMatchObject({
      success: true,
      verifyAction: expect.any(Object),
      workflowHint: { stage: 'foundation', summary: expect.any(String) },
    });
    const frozen = await push({ freeze_base: true });
    expect(frozen).toMatchObject({
      success: true,
      workflowHint: {
        stage: 'frozen',
        recommendedActions: expect.arrayContaining(['patch_layer']),
      },
    });
    await expect(push({ svg_content: fixture + '\n' })).resolves.toMatchObject({
      success: false,
      code: 'BASE_FROZEN',
      details: { recommendedActions: expect.arrayContaining(['set_pivots']) },
    });
    await expect(push({ svg_content: fixture })).resolves.toMatchObject({ success: true });
    await expect(
      handleMakerSvgCanvasTool({ ...args, action: 'inspect', include_geometry: true })
    ).resolves.toMatchObject({
      success: true,
      workflowHint: {
        stage: 'frozen',
        nextCommands: expect.arrayContaining([
          expect.objectContaining({
            mcp: {
              tool: 'maker_svg_canvas',
              arguments: { action: 'bake', profile: 'web-css', ...args },
            },
          }),
        ]),
      },
    });
    await expect(
      handleMakerSvgCanvasTool({
        ...args,
        action: 'patch_layer',
        layer_id: 'gear-child',
        label: 'Gear',
      })
    ).resolves.toMatchObject({
      success: true,
      baseFrozenDrift: true,
      workflowHint: { stage: 'drifted' },
    });
    await expect(
      handleMakerSvgCanvasTool({
        ...args,
        action: 'set_pivots',
        edits: [{ layerId: 'gear-child', point: [2, 3] }],
      })
    ).resolves.toMatchObject({
      success: true,
      baseFrozenDrift: true,
      workflowHint: { stage: 'drifted' },
    });
    await expect(
      handleMakerSvgCanvasTool({
        ...args,
        action: 'reparent_layer',
        layer_id: 'gear-child',
        parent_id: 'torso',
        dry_run: true,
      })
    ).resolves.toMatchObject({
      success: true,
      dryRun: true,
      baseFrozenDrift: true,
      workflowHint: { stage: 'drifted' },
    });
  });

  test('root XML replacement cannot bypass frozen-base protection through layer patches', async () => {
    const canvas = await store.create();
    const content =
      '<svg id="root" viewBox="0 0 20 20"><rect id="chip" width="4" height="4"/></svg>';
    const { node } = await store.importSvgContent(canvas.id, { content });
    const frozen = await store.updateArtboardSvg(canvas.id, node.id, { freezeBase: true });
    const replaceRoot = () =>
      store.patchArtboardLayer(canvas.id, node.id, {
        layerId: 'root',
        replaceXml: '<svg viewBox="0 0 20 20"><circle r="2"/></svg>',
      });
    await expect(replaceRoot()).rejects.toMatchObject({
      code: 'BASE_FROZEN',
      status: 409,
      details: { contentHash: node.contentHash, baseFrozenHash: node.contentHash },
    });
    const current = await store.inspectNodeSnapshot(canvas.id, node.id);
    expect(current.content.toString('utf8')).toBe(content);
    expect(current.document.revision).toBe(frozen.document.revision);
    expect(fs.existsSync(path.join(home, 'svg-canvases', canvas.id, 'undo'))).toBe(false);

    const child = await store.patchArtboardLayer(canvas.id, node.id, {
      layerId: 'chip',
      replaceXml: '<circle r="3"/>',
    });
    expect(child).toMatchObject({
      baseFrozenDrift: true,
      node: { baseFrozenHash: node.contentHash },
    });
    const rootAttrs = await store.patchArtboardLayer(canvas.id, node.id, {
      layerId: 'root',
      label: 'Artboard',
    });
    expect(rootAttrs).toMatchObject({
      baseFrozenDrift: true,
      node: { baseFrozenHash: node.contentHash },
    });
    expect((await store.inspectNodeSnapshot(canvas.id, node.id)).content.toString('utf8')).toBe(
      '<svg id="root" viewBox="0 0 20 20" data-label="Artboard"><circle r="3" id="chip"/></svg>'
    );
    await store.updateArtboardSvg(canvas.id, node.id, { freezeBase: false });
    await expect(replaceRoot()).rejects.toMatchObject({
      status: 409,
      code: 'ROOT_REPLACE_REQUIRES_UPDATE',
    });
  });

  test('CLI freeze flags and geometry aliases work through the command parser', async () => {
    const { document, node } = await createFixture();
    const flags = ['--standalone', '--canvas-id', document.id, '--node-id', node.id, '--json'];
    const previousCode = process.exitCode;
    const stdout = jest.spyOn(process.stdout, 'write').mockReturnValue(true);
    const run = async (action: string, ...options: string[]) => {
      stdout.mockClear();
      await runMakerCli(['svg', action, ...flags, ...options]);
      return JSON.parse(stdout.mock.calls.map(([line]) => String(line)).join(''));
    };
    try {
      expect(await run('update', '--freeze-base=true')).toMatchObject({
        ok: true,
        node: { baseFrozenHash: node.contentHash },
        workflowHint: { stage: 'frozen' },
      });
      expect(await run('inspect', '--geometry=true')).toMatchObject({
        ok: true,
        geometry: expect.any(Array),
        workflowHint: { stage: 'frozen' },
      });
      const replacement = path.join(home, 'replacement.svg');
      fs.writeFileSync(replacement, fixture + '\n');
      expect(await run('update', '--file', replacement)).toMatchObject({
        ok: false,
        code: 'BASE_FROZEN',
        recommendedActions: expect.any(Array),
      });
      const started = await run(
        'update',
        '--repair',
        'begin',
        '--base-content-hash',
        node.contentHash
      );
      expect(started).toMatchObject({ ok: true });
      expect(
        await run(
          'update',
          '--repair',
          'complete',
          '--task-id',
          started.node.repairTask.id,
          '--file',
          replacement,
          '--allow-frozen-base-overwrite=true'
        )
      ).toMatchObject({
        ok: true,
        workflowHint: { stage: 'drifted' },
      });
      expect(await run('update', '--unfreeze-base=true')).toMatchObject({
        ok: true,
        node: { baseFrozenHash: null },
      });
    } finally {
      process.exitCode = previousCode;
      stdout.mockRestore();
    }
  });

  test('handbook and agent skill describe the V2 editing and delivery paths', () => {
    const skill = fs.readFileSync(
      path.resolve('.agents/skills/taptap-maker-svg-canvas/SKILL.md'),
      'utf8'
    );
    for (const term of [
      'BASE_FROZEN',
      'include_geometry=true',
      'set_pivots',
      'reparent_layer',
      'patch_layer',
      'timeline.tracks',
      'freeze_base',
      'allow_frozen_base_overwrite',
      'web-css',
      'export_urhox_sprite',
      'workflowHint',
    ]) {
      expect(canvasHandbook).toContain(term);
      expect(skill).toContain(term);
    }
  });

  test('ambiguous patch performs no canvas, SVG, or undo write', async () => {
    const canvas = await store.create();
    const { node, document } = await store.importSvgContent(canvas.id, { content: plates });
    await expect(
      store.patchArtboardLayer(canvas.id, node.id, { layerId: 'plate', label: 'Ambiguous' })
    ).rejects.toMatchObject({ status: 409, code: 'LAYER_AMBIGUOUS' });
    const current = await store.inspectNodeSnapshot(canvas.id, node.id);
    expect(current.content.toString('utf8')).toBe(plates);
    expect(current.document.revision).toBe(document.revision);
    expect(fs.existsSync(path.join(home, 'svg-canvases', canvas.id, 'undo'))).toBe(false);
    const edited = await store.patchArtboardLayer(canvas.id, node.id, {
      layerId: 'second::plate',
      label: 'Edited',
      geometry: true,
    });
    expect(edited.geometry).toMatchObject([{ scopedId: 'second::plate' }]);
  });

  test('moving out of a tracked ancestor or into a controlled ancestor is rejected before preview or write', async () => {
    const source = '<svg><g id="a"><rect id="part" width="12" height="8"/></g><g id="b"/></svg>';
    const canvas = await store.create();
    const { node, document } = await store.importSvgContent(canvas.id, {
      content: source,
      spec: {
        schema: 1,
        controls: [],
        timeline: {
          tracks: [
            {
              id: 'move-a',
              kind: 'transform',
              property: 'pose',
              targetId: 'a',
              keys: [
                { atMs: 0, value: {} },
                { atMs: 400, value: { translate: [20, 0] } },
              ],
            },
          ],
        },
      },
    });
    for (const dryRun of [true, false]) {
      await expect(
        store.reparentArtboardLayer(canvas.id, node.id, { layerId: 'part', parentId: 'b', dryRun })
      ).rejects.toMatchObject({
        code: 'REPARENT_UNSAFE',
        details: {
          reason: 'declarative-ancestor-animation',
          ancestorId: 'a',
          trackId: 'move-a',
        },
      });
    }
    const snapshot = await store.inspectNodeSnapshot(canvas.id, node.id);
    expect(snapshot.document.revision).toBe(document.revision);
    expect(snapshot.content.toString('utf8')).toBe(source);
    const controlled = await store.updateArtboardSvg(canvas.id, node.id, {
      spec: {
        schema: 1,
        controls: [
          {
            id: 'show-b',
            type: 'toggle',
            label: '显示目标组',
            bindings: [{ kind: 'visibility', targetIds: ['b'] }],
          },
        ],
      },
    });
    await expect(
      store.reparentArtboardLayer(canvas.id, node.id, {
        layerId: 'part',
        parentId: 'b',
        dryRun: true,
      })
    ).rejects.toMatchObject({
      code: 'REPARENT_UNSAFE',
      details: {
        ancestorId: 'b',
        controlId: 'show-b',
        controlLabel: '显示目标组',
      },
    });
    expect((await store.get(canvas.id)).revision).toBe(controlled.document.revision);
  });

  test('guards revision, hash and dry run, then restores an exact persisted preimage', async () => {
    const initial = await createFixture();
    const canvas = initial.document.id;
    const nodeId = initial.node.id;
    const edited = await store.setArtboardPivots(canvas, nodeId, {
      edits: [{ layerId: 'gear-child', point: [5, 8] }],
      expectedRevision: initial.document.revision,
      baseContentHash: initial.node.contentHash,
    });
    expect(JSON.parse(fs.readFileSync(edited.undoRecordPath, 'utf8'))).toMatchObject({
      nodeId,
      revision: edited.document.revision,
      beforeHash: initial.node.contentHash,
      afterHash: edited.node.contentHash,
      beforeSpec: { schema: 1 },
    });
    await expect(
      store.setArtboardPivots(canvas, nodeId, {
        edits: [],
        expectedRevision: initial.document.revision,
      })
    ).rejects.toMatchObject({ code: 'REVISION_CONFLICT' });
    await expect(
      store.patchArtboardLayer(canvas, nodeId, {
        layerId: 'gear-child',
        label: 'Changed',
        baseContentHash: initial.node.contentHash,
      })
    ).rejects.toMatchObject({ code: 'ARTBOARD_CONTENT_CHANGED' });
    const preview = await store.reparentArtboardLayer(canvas, nodeId, {
      layerId: 'gear-child',
      parentId: 'torso',
      dryRun: true,
    });
    expect(preview).not.toHaveProperty('undoPath');
    expect(preview.revision).toBe(edited.document.revision);
    expect((await store.get(canvas)).revision).toBe(edited.document.revision);
    const undone = await store.undoArtboardMicroEdit(canvas, nodeId, {
      baseContentHash: edited.node.contentHash,
    });
    expect(undone.node.contentHash).toBe(initial.node.contentHash);
    expect((await store.inspectNodeSnapshot(canvas, nodeId)).content.toString('utf8')).toBe(
      fixture
    );
    const moved = await store.reparentArtboardLayer(canvas, nodeId, {
      layerId: 'gear-child',
      parentId: 'torso',
      expectedRevision: undone.document.revision,
      baseContentHash: undone.node.contentHash,
    });
    expect(moved.revision).toBe(undone.document.revision + 1);
    expectRect(moved.afterRootBbox, moved.beforeRootBbox);
    const persisted = await store.inspectArtboardGeometry(canvas, nodeId, {
      layerIds: ['gear-child'],
    });
    expect(persisted.geometry[0].parentId).toBe('torso');
    const prefix = path.join(home, 'svg-canvases', canvas, 'undo', nodeId);
    fs.writeFileSync(prefix + '.svg', inlineFixture + '\n');
    await expect(store.undoArtboardMicroEdit(canvas, nodeId)).rejects.toMatchObject({
      code: 'MICRO_EDIT_UNDO_CONFLICT',
    });
  });

  test('MCP edits preserve the bound repair and return compact geometry', async () => {
    const initial = await createFixture();
    const { node } = initial;
    const canvas = initial.document.id;
    const opened = await store.save(canvas, {
      revision: initial.document.revision,
      nodes: initial.document.nodes,
      items: [
        {
          id: 'stamp_repair',
          type: 'stamp',
          stampId: 'revise',
          label: '返修',
          x: 0,
          y: 0,
          width: 120,
          height: 32,
          review: { targetNodeId: node.id, mode: 'in-place', status: 'open', round: 3 },
        },
      ],
    });
    const started = await store.updateArtboardSvg(canvas, node.id, {
      expectedRevision: opened.revision,
      repair: { phase: 'begin', baseContentHash: node.contentHash, reviewId: 'stamp_repair' },
    });
    const args = { canvas_id: canvas, node_id: node.id };
    const edited = await handleMakerSvgCanvasTool({
      ...args,
      action: 'patch_layer',
      layer_id: 'gear-child',
      label: 'Gear',
      geometry: true,
      base_content_hash: node.contentHash,
    });
    expect(edited).toMatchObject({
      success: true,
      geometry: [{ id: 'gear-child' }],
      node: {
        workStatus: 'repairing',
        repairTask: {
          id: started.node.repairTask?.id,
          reviewId: 'stamp_repair',
          reviewRound: 3,
          requiresBaseConfirmation: true,
        },
      },
    });
    expect((await store.get(canvas)).items?.[0]).toMatchObject({ review: { status: 'open' } });
    const inspected = await handleMakerSvgCanvasTool({
      ...args,
      action: 'inspect',
      layer_ids: ['gear-child'],
    });
    expect(inspected).toMatchObject({ success: true, geometry: [{ id: 'gear-child' }] });
    expect(inspected).not.toHaveProperty('svg');
    await expect(
      handleMakerSvgCanvasTool({
        ...args,
        action: 'set_pivots',
        edits: [{ layerId: 'gear-child', point: [2, 3] }],
      })
    ).resolves.toMatchObject({ success: true, changes: [{ nextLocal: [2, 3] }] });
    await expect(
      handleMakerSvgCanvasTool({
        ...args,
        action: 'reparent_layer',
        layer_id: 'gear-child',
        parent_id: 'torso',
        dry_run: true,
      })
    ).resolves.toMatchObject({ success: true, dryRun: true, nextParentId: 'torso' });
  });

  test('CLI and HTTP route serialize geometry and support non-writing previews', async () => {
    const { document, node } = await createFixture();
    const file = path.join(home, 'move.json');
    fs.writeFileSync(file, JSON.stringify({ layerId: 'gear-child', parentId: 'torso' }));
    const args = ['--standalone', '--canvas-id', document.id, '--node-id', node.id, '--json'];
    const stdout = jest.spyOn(process.stdout, 'write').mockReturnValue(true);
    try {
      await runMakerCli(['svg', 'reparent-layer', ...args, '--request', file, '--preview=true']);
      const receipt = JSON.parse(stdout.mock.calls.map(([value]) => String(value)).join(''));
      expect(receipt).toMatchObject({ ok: true, dryRun: true, revision: document.revision });
    } finally {
      stdout.mockRestore();
    }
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
      if (!address || typeof address === 'string') throw new Error('Loopback server missing');
      const boardRoute =
        'http://127.0.0.1:' +
        address.port +
        '/api/svg-editor/canvases/' +
        document.id +
        '/artboards/' +
        node.id;
      const route = boardRoute + '/layers/';
      const res = await fetch(route + 'geometry?layerIds=gear-child');
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({
        revision: document.revision,
        geometry: [{ id: 'gear-child' }],
      });
      const edited = await fetch(route + 'set-pivots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          edits: [{ layerId: 'gear-child', point: [1, 1] }],
          baseContentHash: node.contentHash,
          expectedRevision: document.revision,
        }),
      });
      expect(edited.status).toBe(200);
      expect(await edited.json()).toMatchObject({ changes: [{ nextLocal: [1, 1] }] });
      const put = (body: Record<string, unknown>) =>
        fetch(boardRoute, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
      const frozen = await put({ freezeBase: true });
      expect(frozen.status).toBe(200);
      const current = await store.inspectNodeSnapshot(document.id, node.id);
      const denied = await put({ content: fixture, expectedRevision: current.document.revision });
      expect(denied.status).toBe(409);
      expect(await denied.json()).toMatchObject({
        code: 'BASE_FROZEN',
        baseFrozenHash: current.node.contentHash,
        contentHash: current.node.contentHash,
      });
      expect((await store.get(document.id)).revision).toBe(current.document.revision);
      const override = await put({
        content: fixture,
        allowFrozenBaseOverwrite: true,
        freezeBase: false,
      });
      expect(override.status).toBe(200);
      expect(await override.json()).toMatchObject({ node: { baseFrozenHash: null } });
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
