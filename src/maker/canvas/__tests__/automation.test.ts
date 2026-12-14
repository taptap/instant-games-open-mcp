import { CanvasAutomationBridge } from '../automationBridge.js';
import { prepareCanvasNodeUpdates, validateCanvasCommand } from '../automation.js';
import { defaultSequenceSettings } from '../sequenceModel.js';
import { emptyDocument, type CanvasNode } from '../model.js';

function fixture() {
  let now = 1000;
  const bridge = new CanvasAutomationBridge(() => now);
  const document = emptyDocument();
  const page = bridge.exchange('project', { canvasId: document.id, revision: 1 });
  const command = {
    requestId: 'request-1',
    pageId: page.pageId,
    canvasId: document.id,
    revision: 1,
    action: 'add-node',
    input: { type: 'note' },
  };
  const exchange = (results?: unknown[]) =>
    bridge.exchange('project', {
      pageId: page.pageId,
      canvasId: document.id,
      revision: 1,
      received: [command.requestId],
      results,
    });
  return {
    bridge,
    command,
    exchange,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

test('commands are scoped to a connected project, page and canvas', () => {
  const { bridge, command } = fixture();
  expect(() => bridge.submit('other', command)).toThrow('未连接');
  expect(() => bridge.submit('project', { ...command, canvasId: 'other' })).toThrow('切换');
  expect(() => validateCanvasCommand({ ...command, revision: undefined })).toThrow('revision');
  expect(() => validateCanvasCommand({ ...command, action: 'eval' })).toThrow('不支持');
  expect(() => validateCanvasCommand({ ...command, script: 'alert(1)' })).toThrow('字段');
});

test('lost exchange does not replay a dispatched command; result acknowledgement is repeatable', () => {
  const { bridge, command, exchange } = fixture();
  expect(bridge.submit('project', command).status).toBe('queued');
  expect(exchange().commands).toEqual([command]);
  expect(exchange().commands).toEqual([]);
  expect(bridge.submit('project', command).status).toBe('running');
  const results = [{ id: command.requestId, status: 'succeeded', result: { revision: 2 } }];
  expect(exchange(results).acknowledged).toEqual([command.requestId]);
  expect(exchange(results).acknowledged).toEqual([command.requestId]);
  expect(bridge.status('project', command.requestId).status).toBe('succeeded');
  expect(() => bridge.submit('project', { ...command, input: { type: 'image' } })).toThrow(
    'requestId'
  );
  expect(() => bridge.status('other', command.requestId)).toThrow('不存在');
});

test('page rejection codes reach status only for failed results with a known code', () => {
  for (const [result, code] of [
    [{ status: 'failed', error: '卡片或分组不存在。', code: 'NOT_FOUND' }, 'NOT_FOUND'],
    [{ status: 'failed', error: 'revision 已过期', code: 'INVALID_ARGS' }, 'INVALID_ARGS'],
    [{ status: 'failed', error: '结果已留在页面，但保存失败。' }, undefined],
    [{ status: 'failed', error: 'x', code: 'EXECUTED_MAYBE' }, undefined],
    [{ status: 'succeeded', code: 'INVALID_ARGS' }, undefined],
  ] as const) {
    const { bridge, command, exchange } = fixture();
    bridge.submit('project', command);
    exchange();
    exchange([{ id: command.requestId, ...result }]);
    const operation = bridge.status('project', command.requestId);
    expect(operation.status).toBe(result.status);
    expect(operation.code).toBe(code);
    if ('error' in result) expect(operation.error).toBe(result.error);
  }
});

test('queued expiration proves not dispatched, running page loss is unknown and late results are accepted', () => {
  const stale = fixture();
  stale.bridge.submit('project', stale.command);
  stale.advance(11000);
  expect(stale.exchange().commands).toEqual([]);
  expect(stale.bridge.status('project', stale.command.requestId).status).toBe('failed');
  const active = fixture();
  active.bridge.submit('project', active.command);
  active.exchange();
  active.advance(16000);
  expect(active.bridge.status('project', active.command.requestId).status).toBe('unknown');
  active.exchange([{ id: active.command.requestId, status: 'succeeded' }]);
  expect(active.bridge.status('project', active.command.requestId).status).toBe('succeeded');
});

test('inspection and stop can be submitted during a long task but other changes cannot', () => {
  const { bridge, command, exchange } = fixture();
  bridge.submit('project', { ...command, action: 'run' });
  exchange();
  expect(() => bridge.submit('project', { ...command, requestId: 'edit' })).toThrow('未完成');
  expect(
    bridge.submit('project', { ...command, requestId: 'inspect', action: 'inspect' }).status
  ).toBe('queued');
  expect(bridge.submit('project', { ...command, requestId: 'stop', action: 'stop' }).status).toBe(
    'queued'
  );
});

test('lost delivery is reported unknown instead of permanently blocking the page', () => {
  const { bridge, command, exchange } = fixture();
  bridge.submit('project', command);
  exchange();
  const result = bridge.exchange('project', {
    pageId: command.pageId,
    canvasId: command.canvasId,
    revision: 1,
    received: [],
  });
  expect(result.commands).toEqual([]);
  expect(bridge.status('project', command.requestId).status).toBe('unknown');
});

test('a disconnected page with an unresolved command can report its result after a new page joins', () => {
  const { bridge, command, exchange, advance } = fixture();
  bridge.submit('project', { ...command, action: 'run', allowPaid: true });
  exchange();
  advance(61000);
  expect(bridge.status('project', command.requestId).status).toBe('unknown');
  bridge.exchange('project', { canvasId: command.canvasId, revision: 1 });
  expect(exchange().commands).toEqual([]);
  exchange([{ id: command.requestId, status: 'succeeded', result: { recovered: true } }]);
  expect(bridge.status('project', command.requestId)).toMatchObject({
    status: 'succeeded',
    result: { recovered: true },
  });
});

test('expired idle page identities return an actionable error rather than accepting another session', () => {
  const { bridge, command, advance } = fixture();
  advance(61000);
  bridge.exchange('project', { canvasId: command.canvasId, revision: 1 });
  try {
    bridge.exchange('project', { pageId: command.pageId, canvasId: command.canvasId, revision: 1 });
    throw new Error('expected rejection');
  } catch (error) {
    expect(error).toMatchObject({ code: 'CANVAS_PAGE_EXPIRED' });
  }
});

function documentFixture() {
  const document = emptyDocument();
  document.nodes = [
    {
      id: 'image',
      type: 'image',
      generation: { prompt: 'old' },
      assetPath: 'assets/image/old.png',
    },
    { id: 'sequence', type: 'sequence', sequenceSettings: defaultSequenceSettings() },
  ].map((node) => ({
    x: 0,
    y: 0,
    width: 240,
    height: 200,
    title: node.id,
    ...node,
  })) as CanvasNode[];
  return document;
}

test('export artifacts are bound to the originating operation, project and page', () => {
  const { bridge, command, exchange, advance } = fixture();
  bridge.submit('project', { ...command, action: 'export', input: { id: 'card', format: 'png' } });
  expect(() =>
    bridge.saveExport('project', command.requestId, command.pageId, Buffer.from('png'))
  ).toThrow('页面');
  exchange();
  expect(() =>
    bridge.saveExport('other', command.requestId, command.pageId, Buffer.from('png'))
  ).toThrow('不存在');
  expect(() =>
    bridge.saveExport('project', command.requestId, 'other-page', Buffer.from('png'))
  ).toThrow('页面');
  bridge.saveExport('project', command.requestId, command.pageId, Buffer.from('png'));
  expect(() => bridge.readExport('project', command.requestId)).toThrow('尚未');
  exchange([
    { id: command.requestId, status: 'succeeded', result: { export: { filename: 'image.png' } } },
  ]);
  expect(bridge.readExport('project', command.requestId).toString()).toBe('png');
  expect(() => bridge.readExport('other', command.requestId)).toThrow('不存在');
  advance(600001);
  expect(() => bridge.readExport('project', command.requestId)).toThrow('10分钟');
});

test('download release frees only matching export artifacts', () => {
  const { bridge, command, exchange } = fixture();
  bridge.submit('project', { ...command, action: 'export', input: { id: 'card', format: 'png' } });
  exchange();
  expect(() =>
    bridge.saveExport('project', command.requestId, command.pageId, Buffer.alloc(0))
  ).toThrow('128 MiB');
  bridge.saveExport('project', command.requestId, command.pageId, Buffer.from('png'));
  exchange([{ id: command.requestId, status: 'succeeded' }]);
  expect(() => bridge.releaseExport('other', command.requestId)).toThrow();
  bridge.releaseExport('project', command.requestId);
  expect(() => bridge.readExport('project', command.requestId)).toThrow('释放');
});

test('batch validation is atomic and preserves existing result paths and task identities', () => {
  const document = documentFixture();
  const before = JSON.stringify(document);
  expect(() =>
    prepareCanvasNodeUpdates(document, {
      nodes: [
        { id: 'image', prompt: 'cat' },
        { id: 'sequence', assetPath: '../secret' },
      ],
    })
  ).toThrow('字段');
  expect(JSON.stringify(document)).toBe(before);
  const updates = prepareCanvasNodeUpdates(document, {
    nodes: [{ id: 'image', prompt: 'cat', parameters: { model: 'gpt' } }],
  });
  expect(updates[0].node.assetPath).toBe('assets/image/old.png');
  expect(updates[0].node.templatePending).toBeUndefined();
  expect(updates[0].node.generation?.prompt).toBe('cat');
  expect(JSON.stringify(document)).toBe(before);
});

test('imported image parameters require a prompt before changing the document', () => {
  const document = documentFixture();
  delete document.nodes[0].generation;
  expect(() =>
    prepareCanvasNodeUpdates(document, { nodes: [{ id: 'image', parameters: { model: 'gpt' } }] })
  ).toThrow('prompt');
  expect(document.nodes[0].generation).toBeUndefined();
});

test('CLI resizes image cards proportionally without changing content, position or viewport', () => {
  const document = documentFixture();
  const source = document.nodes[0];
  source.imageInfo = { width: 1920, height: 1080 };
  source.sectionId = 'group';
  source.templatePending = false;
  const before = JSON.stringify(document);
  for (const patch of [{ width: 800 }, { height: 490.875 }, { width: 800, height: 490.875 }]) {
    const [update] = prepareCanvasNodeUpdates(document, { nodes: [{ id: source.id, ...patch }] });
    expect(update.contentChanged).toBe(false);
    expect(update.node).toEqual({ ...source, width: 800, height: 490.875 });
  }
  expect(JSON.stringify(document)).toBe(before);
  expect(() =>
    prepareCanvasNodeUpdates(document, {
      nodes: [{ id: source.id, width: 800, height: 800 }],
    })
  ).toThrow('原图比例');
});

test('CLI rejects invalid geometry atomically and accepts independent note dimensions', () => {
  const document = documentFixture();
  const before = JSON.stringify(document);
  for (const patch of [{ width: 0 }, { height: NaN }, { width: 2001 }, { height: 1601 }])
    expect(() =>
      prepareCanvasNodeUpdates(document, {
        nodes: [
          { id: 'image', title: 'changed' },
          { id: 'sequence', ...patch },
        ],
      })
    ).toThrow('卡片');
  expect(JSON.stringify(document)).toBe(before);
  document.nodes[1].type = 'note';
  expect(
    prepareCanvasNodeUpdates(document, {
      nodes: [{ id: 'sequence', width: 600, height: 300 }],
    })[0]
  ).toMatchObject({ node: { width: 600, height: 300 }, contentChanged: false });
});

test('CLI recognition settings cannot overwrite results or attach to unrelated cards', () => {
  const document = documentFixture();
  const patch = { id: 'image', uiRecognition: { enabled: true } };
  expect(() => prepareCanvasNodeUpdates(document, { nodes: [patch] })).toThrow('原稿卡');
  document.nodes[0].uiRecognition = { enabled: false, results: [] };
  for (const uiRecognition of [{ enabled: 'true' }, { results: [] }, { pendingId: 'new' }]) {
    expect(() =>
      prepareCanvasNodeUpdates(document, { nodes: [{ id: 'image', uiRecognition }] })
    ).toThrow('识图设置');
  }
  expect(document.nodes[0].uiRecognition.enabled).toBe(false);
});

test.each([
  { fps: 100 },
  { end: -1 },
  { width: 0 },
  { width: 12.5 },
  { end: 100 },
  { backgroundColor: 'transparent' },
  { cutout: 1 },
  { cutoutDespill: 'bad' },
  { cutoutDespill: 1.5 },
  { cutoutChoke: -0.1 },
  { cutoutAlphaGamma: null },
  { cutoutAlphaBlack: 0.99 },
  { cutoutAlphaWhite: 0.01 },
  { cutoutColorBrightness: 1 },
  { cutoutColorSaturation: -2 },
  { frames: [] },
  { duplicateThreshold: 0.9 },
])('sequence automation rejects invalid or unsupported settings %j', (settings) => {
  expect(() =>
    prepareCanvasNodeUpdates(documentFixture(), {
      nodes: [{ id: 'sequence', sequenceSettings: settings }],
    })
  ).toThrow();
});
