import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildSync } from 'esbuild';
import {
  executeDocumentCommand,
  type CanvasDocumentCommandDeps,
} from '../../../../packages/maker-canvas/src/features/documentCommands.js';
import type {
  CanvasDocument,
  CanvasNode,
} from '../../../../packages/maker-canvas/src/contracts.js';

const repo = path.resolve(__dirname, '../../../..');

function card(id: string, extra: Partial<CanvasNode> = {}): CanvasNode {
  return {
    id,
    type: 'image',
    title: id,
    x: 0,
    y: 0,
    width: 200,
    height: 200,
    ...extra,
  } as CanvasNode;
}

function documentWith(nodes: CanvasNode[], edges: CanvasDocument['edges'] = []): CanvasDocument {
  return {
    id: 'canvas-1',
    title: '画布',
    revision: 3,
    viewport: { x: 0, y: 0, scale: 1 },
    nodes,
    edges,
  };
}

function command(action: string, input: Record<string, unknown> = {}) {
  return { requestId: 'r1', pageId: 'server', canvasId: 'canvas-1', revision: 3, action, input };
}

function ids(prefix = 'id') {
  let next = 0;
  return () => prefix + '-' + ++next;
}

test('duplicate and group respect node capacity while joining an existing group remains possible', async () => {
  const nodes = Array.from({ length: 399 }, (_, index) => card('node-' + index));
  const createId = jest.fn(ids());
  const almostFull = documentWith(nodes);
  const full = documentWith([...nodes, card('section', { type: 'section' })]);
  await expect(
    executeDocumentCommand(almostFull, command('duplicate', { ids: ['node-0', 'node-1'] }), {
      createId,
    })
  ).rejects.toThrow('容量限制');
  await expect(
    executeDocumentCommand(full, command('duplicate', { ids: ['node-0'] }), { createId })
  ).rejects.toThrow('容量限制');
  await expect(
    executeDocumentCommand(full, command('group', { ids: ['node-0', 'node-1'] }), { createId })
  ).rejects.toThrow('容量限制');
  expect(createId).not.toHaveBeenCalled();

  const joined = await executeDocumentCommand(
    full,
    command('group', { ids: ['section', 'node-0'] })
  );
  expect(joined.document.nodes).toHaveLength(400);
  expect(joined.document.nodes[0].sectionId).toBe('section');
});

test('returns a new document and leaves the input untouched', async () => {
  const doc = documentWith([card('a', { assetPath: 'a.png' })]);
  const before = JSON.stringify(doc);
  const outcome = await executeDocumentCommand(doc, command('add-node', { type: 'note' }), {
    createId: ids(),
  });
  expect(JSON.stringify(doc)).toBe(before);
  expect(outcome.document).not.toBe(doc);
  expect(outcome.changed).toBe(true);
  const note = outcome.document.nodes.find((node) => node.id === 'id-1')!;
  // Default placement: aligned with the left-most card, 32px below the lowest one.
  expect(note).toMatchObject({ type: 'note', text: '便签', x: 0, y: 232, width: 180 });
  expect(outcome.selectedIds).toEqual(['id-1']);
});

test('add-node uses the injected placement and writes an image slot like the page', async () => {
  const outcome = await executeDocumentCommand(
    documentWith([]),
    command('add-node', { type: 'image', width: 300 }),
    { createId: ids(), place: () => ({ x: 10, y: 20 }) }
  );
  expect(outcome.document.nodes[0]).toMatchObject({
    id: 'id-1',
    x: 10,
    y: 20,
    width: 300,
    title: '图片生成槽 · 待生成',
    generationDraft: { operation: 'generate' },
  });
});

test('add-node mark falls back to a default box and validates geometry', async () => {
  const outcome = await executeDocumentCommand(
    documentWith([]),
    command('add-node', { type: 'mark', shape: 'arrow' }),
    { createId: ids() }
  );
  expect(outcome.document.nodes[0]).toMatchObject({ type: 'mark', width: 180, height: 80 });
  await expect(
    executeDocumentCommand(documentWith([]), command('add-node', { type: 'note', width: 1 }))
  ).rejects.toMatchObject({ code: 'INVALID_ARGS' });
});

test('derived model and sequence cards link to their source', async () => {
  const doc = documentWith([
    card('hero', { assetPath: 'hero.png' }),
    card('clip', {
      type: 'video-source',
      assetPath: 'clip.mp4',
      videoInfo: { duration: 2, width: 640, height: 360 },
    } as Partial<CanvasNode>),
  ]);
  const deps: CanvasDocumentCommandDeps = { createId: ids(), place: () => ({ x: 1, y: 2 }) };
  const views = await executeDocumentCommand(
    doc,
    command('add-node', { type: 'model-views', sourceId: 'hero' }),
    deps
  );
  expect(views.document.edges).toEqual([
    { id: 'id-2', from: 'hero', to: 'id-1', kind: 'character-views' },
  ]);
  const sequence = await executeDocumentCommand(
    doc,
    command('add-node', { type: 'sequence', sourceId: 'clip' }),
    deps
  );
  const created = sequence.document.nodes.find((node) => node.type === 'sequence')!;
  expect(created).toMatchObject({ sourceVideoId: 'clip', x: 1, y: 2 });
  expect(sequence.document.edges[0]).toMatchObject({ from: 'clip', kind: 'sequence-source' });
  // A template rule may refuse.
  await expect(
    executeDocumentCommand(doc, command('add-node', { type: 'sequence', sourceId: 'clip' }), {
      resolveTarget: () => ({ kind: 'blocked', message: '模板流程未就绪' }),
    })
  ).rejects.toThrow('模板流程未就绪');
});

test('update-nodes applies validated patches and requires recognition checks', async () => {
  const doc = documentWith([card('a', { assetPath: 'a.png' })]);
  const outcome = await executeDocumentCommand(
    doc,
    command('update-nodes', { nodes: [{ id: 'a', title: '新标题', x: 50 }] })
  );
  expect(outcome.document.nodes[0]).toMatchObject({ title: '新标题', x: 50 });
  await expect(
    executeDocumentCommand(doc, command('update-nodes', { nodes: [{ id: 'missing', x: 1 }] }))
  ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(
    executeDocumentCommand(doc, command('update-nodes', { nodes: [{ id: 'a', x: 1 }] }), {
      nodeBlocked: () => true,
    })
  ).rejects.toMatchObject({ code: 'INVALID_ARGS' });
});

test('headless deletion expands only UI split outputs, preserving ordinary members and explicit IDs', async () => {
  const group = card('ui', {
    type: 'section',
    uiSplit: { layout: 'group', name: 'hero', sourcePath: 'assets/image/a.png', dismissed: [] },
  });
  const doc = documentWith(
    [
      group,
      card('source', { assetPath: 'assets/image/a.png', sectionId: 'ui' }),
      card('result', { type: 'note', uiSplitRole: 'split', sectionId: 'ui' }),
      card('plain', { type: 'section' }),
      card('other', { sectionId: 'plain' }),
    ],
    [{ id: 'edge', from: 'source', to: 'result', kind: 'image-variant' }]
  );
  const remove = async (...ids: string[]) =>
    (await executeDocumentCommand(doc, command('delete-nodes', { ids }))).document;
  const detached = await remove('ui', 'plain');
  expect(detached.nodes.map((n) => n.id)).toEqual(['source', 'other']);
  expect(detached.edges).toEqual([]);
  expect((await remove('ui', 'source', 'plain')).nodes.map((n) => n.id)).toEqual(['other']);
  expect((await remove('result')).nodes[0].uiSplit?.dismissed).toEqual(['role:split']);
  expect(group.uiSplit?.dismissed).toEqual([]);
  await expect(
    executeDocumentCommand(doc, command('delete-nodes', { ids: ['ui'] }), {
      nodeBlocked: (id) => id === 'result',
    })
  ).rejects.toMatchObject({ code: 'INVALID_ARGS' });
});

test('delete, duplicate and group follow the page rules', async () => {
  const doc = documentWith(
    [card('a', { assetPath: 'a.png' }), card('b', { x: 300, assetPath: 'b.png' })],
    [{ id: 'e', from: 'a', to: 'b', kind: 'image-variant' }]
  );
  const removed = await executeDocumentCommand(doc, command('delete-nodes', { ids: ['a'] }));
  expect(removed.document.nodes.map((node) => node.id)).toEqual(['b']);
  expect(removed.document.edges).toEqual([]);
  expect(removed.selectedIds).toEqual([]);

  const copied = await executeDocumentCommand(doc, command('duplicate', { ids: ['a'] }), {
    createId: ids('copy'),
  });
  expect(copied.document.nodes[2]).toMatchObject({ id: 'copy-1', x: 36, y: 36 });
  expect(copied.selectedIds).toEqual(['copy-1']);

  const grouped = await executeDocumentCommand(doc, command('group', { ids: ['a', 'b'] }), {
    createId: ids('group'),
  });
  const section = grouped.document.nodes.find((node) => node.type === 'section')!;
  expect(section).toMatchObject({ id: 'group-1', x: -28, y: -56, title: '新分区' });
  expect(grouped.document.nodes.filter((node) => node.sectionId === 'group-1')).toHaveLength(2);

  // Joining: a selected group absorbs the other cards and grows.
  const outside = card('c', { x: 600, y: 0, assetPath: 'c.png' });
  const joined = await executeDocumentCommand(
    { ...grouped.document, nodes: [...grouped.document.nodes, outside] },
    command('group', { ids: ['group-1', 'c'] })
  );
  const grown = joined.document.nodes.find((node) => node.id === 'group-1')!;
  expect(joined.document.nodes.find((node) => node.id === 'c')!.sectionId).toBe('group-1');
  expect(grown.x + grown.width).toBe(600 + 200 + 28);
  await expect(
    executeDocumentCommand(grouped.document, command('group', { ids: ['group-1'] }))
  ).rejects.toThrow('请再选中要加入这个分组的卡片。');

  const model = documentWith([card('m', { type: 'model' } as Partial<CanvasNode>)]);
  await expect(executeDocumentCommand(model, command('duplicate', { ids: ['m'] }))).rejects.toThrow(
    '模型卡片'
  );
});

test('connect wires images with reference rules; disconnect follows the appearance', async () => {
  const doc = documentWith([
    card('source', { assetPath: 'source.png' }),
    card('slot', { x: 300, generationDraft: { operation: 'generate' } } as Partial<CanvasNode>),
  ]);
  const connected = await executeDocumentCommand(
    doc,
    command('connect', { from: 'source', to: 'slot' }),
    { createId: ids('edge') }
  );
  expect(connected.document.edges).toEqual([
    { id: 'edge-1', from: 'source', to: 'slot', kind: 'image-variant' },
  ]);
  expect(connected.document.nodes[1].referenceInput).toEqual({ includeSelf: false });
  await expect(
    executeDocumentCommand(doc, command('connect', { from: 'slot', to: 'source' }))
  ).rejects.toMatchObject({ code: 'INVALID_ARGS', message: expect.stringContaining('生成或上传') });

  const wired = documentWith(
    [
      card('source', { assetPath: 'source.png' }),
      card('result', {
        assetPath: 'result.png',
        generation: { prompt: 'p' },
        sourceSnapshots: [{ nodeId: 'source', version: 'v' }],
      } as Partial<CanvasNode>),
    ],
    [{ id: 'e', from: 'source', to: 'result', kind: 'image-variant' }]
  );
  const web = await executeDocumentCommand(wired, command('disconnect', { edgeId: 'e' }), {
    appearance: 'web',
  });
  expect(web.document.edges).toEqual([]);
  expect(web.document.nodes[1].sourceSnapshots).toBeUndefined();
  expect(web.document.nodes[1].referenceInput).toEqual({ includeSelf: false });
  const local = await executeDocumentCommand(wired, command('disconnect', { edgeId: 'e' }));
  expect(local.document.nodes[1].sourceSnapshots).toEqual([{ nodeId: 'source', version: 'v' }]);
});

test('import, fill-slot and replace-image need a media provider and record agent prompts', async () => {
  const doc = documentWith([
    card('source', { assetPath: 'source.png' }),
    card('slot', { x: 400, y: 400 }),
  ]);
  await expect(
    executeDocumentCommand(doc, command('import', { assetPath: 'assets/a.png' }))
  ).rejects.toMatchObject({ code: 'INVALID_ARGS' });
  const prepareMedia: CanvasDocumentCommandDeps['prepareMedia'] = async (input) =>
    ({
      id: 'prepared',
      type: input.kind === 'video' ? 'video-source' : 'image',
      title: input.title,
      assetPath: input.assetPath,
      x: 0,
      y: 0,
      width: 300,
      height: 300,
      imageInfo: { width: 100, height: 50 },
    }) as CanvasNode;
  const imported = await executeDocumentCommand(
    doc,
    command('import', { assetPath: 'assets/new.png', sourceId: 'source', prompt: '更亮' }),
    { createId: ids(), prepareMedia }
  );
  const created = imported.document.nodes.find((node) => node.assetPath === 'assets/new.png')!;
  expect(created).toMatchObject({ id: 'id-1', title: 'new', x: 248, y: 0 });
  expect(created.generation).toMatchObject({
    prompt: '更亮',
    operation: 'variant',
    origin: 'agent',
  });
  expect(imported.document.edges).toEqual([
    { id: 'id-2', from: 'source', to: 'id-1', kind: 'image-variant' },
  ]);
  expect(imported.log).toBe('导入图片：new · assets/new.png');

  const filled = await executeDocumentCommand(
    doc,
    command('fill-slot', {
      id: 'slot',
      assetPath: 'assets/canvas-00000000-0000-4000-8000-000000000001.png',
    }),
    { prepareMedia }
  );
  const slot = filled.document.nodes[1];
  expect(slot).toMatchObject({ title: '图片', imageInfo: { width: 100, height: 50 } });
  // Height follows the image ratio, width stays.
  expect(slot.width).toBeCloseTo(200);
  expect(filled.resetDraftIds).toEqual(['slot']);
  await expect(
    executeDocumentCommand(doc, command('replace-image', { id: 'slot', assetPath: 'x.png' }), {
      prepareMedia,
    })
  ).rejects.toThrow('fill-slot');
  await expect(
    executeDocumentCommand(doc, command('fill-slot', { id: 'slot', assetPath: 'x.png' }), {
      prepareMedia: async () => {
        throw new Error('decode failed');
      },
    })
  ).rejects.toMatchObject({ code: 'INVALID_ARGS', message: 'decode failed' });
});

test('inspect selects from the document snapshot or an injected live snapshot', async () => {
  const doc = documentWith([card('a', { assetPath: 'a.png' })]);
  const outcome = await executeDocumentCommand(doc, command('inspect', { id: 'a' }));
  expect(outcome.changed).toBe(false);
  expect(outcome.result).toMatchObject({ id: 'canvas-1', revision: 3 });
  await expect(
    executeDocumentCommand(doc, command('inspect', { id: 'missing' }))
  ).rejects.toMatchObject({ code: 'NOT_FOUND' });
});

test('page-only actions, other canvases and unknown fields are rejected before anything runs', async () => {
  const doc = documentWith([card('a')]);
  await expect(executeDocumentCommand(doc, command('run', { id: 'a' }))).rejects.toMatchObject({
    code: 'INVALID_ARGS',
  });
  await expect(
    executeDocumentCommand(doc, { ...command('inspect'), canvasId: 'other' })
  ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(
    executeDocumentCommand(doc, command('delete-nodes', { ids: ['a'], extra: true }))
  ).rejects.toMatchObject({ code: 'INVALID_ARGS' });
});

test('runs in plain Node without any browser globals', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-canvas-domain-'));
  try {
    const bundle = path.join(dir, 'domain.mjs');
    buildSync({
      entryPoints: [path.join(repo, 'packages/maker-canvas/src/domain.ts')],
      bundle: true,
      platform: 'neutral',
      format: 'esm',
      outfile: bundle,
      logLevel: 'silent',
    });
    const script = path.join(dir, 'run.mjs');
    fs.writeFileSync(
      script,
      [
        "for (const name of ['window', 'document', 'localStorage', 'Image', 'HTMLCanvasElement', 'createImageBitmap'])",
        "  if (!Reflect.deleteProperty(globalThis, name)) throw new Error('cannot remove browser global ' + name);",
        "const { executeDocumentCommand } = await import('./domain.mjs');",
        "const doc = { id: 'c', title: 't', revision: 1, viewport: { x: 0, y: 0, scale: 1 }, nodes: [], edges: [] };",
        "const base = { requestId: 'r', pageId: 'p', canvasId: 'c', revision: 1 };",
        "const added = await executeDocumentCommand(doc, { ...base, action: 'add-node', input: { type: 'note' } });",
        'const id = added.document.nodes[0].id;',
        "const copied = await executeDocumentCommand(added.document, { ...base, action: 'duplicate', input: { ids: [id] } });",
        "const grouped = await executeDocumentCommand(copied.document, { ...base, action: 'group', input: { ids: copied.document.nodes.map((n) => n.id) } });",
        "const inspected = await executeDocumentCommand(grouped.document, { ...base, action: 'inspect', input: {} });",
        'console.log(JSON.stringify({ nodes: grouped.document.nodes.length, original: doc.nodes.length, inspected: inspected.result.nodes.length }));',
      ].join('\n')
    );
    const output = execFileSync(process.execPath, [script], { cwd: dir, encoding: 'utf8' });
    expect(JSON.parse(output)).toEqual({ nodes: 3, original: 0, inspected: 3 });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
