import fs from 'node:fs';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import * as consoleCli from '../../console/cli.js';
import * as modelDiscovery from '../../console/canvasImageModels.js';
import * as proxy from '../../server/mcp.js';
import type { MakerRemoteProxyManager } from '../../server/remoteProxyManager.js';
import { getProjectConfigPath } from '../../storage.js';
import { SvgCanvasFiles } from '../files.js';
import { generateSvgCanvasImage, svgImageProviders } from '../imageRoutes.js';
import { runSvgCliForTest as cli } from '../cliTestHelper.js';

const png =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==';
const svg = '<svg viewBox="0 0 20 20"><rect id="shape" width="10" height="10"/></svg>';

describe('Maker SVG CLI workflow', () => {
  let homeDir: string;
  let prevHome: string | undefined;
  let store: SvgCanvasFiles;

  beforeEach(() => {
    homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-svg-cli-test-'));
    prevHome = process.env.TAPTAP_MAKER_HOME;
    process.env.TAPTAP_MAKER_HOME = homeDir;
    store = new SvgCanvasFiles({ mode: 'standalone', baseDir: path.join(homeDir, 'svg-canvases') });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (prevHome === undefined) delete process.env.TAPTAP_MAKER_HOME;
    else process.env.TAPTAP_MAKER_HOME = prevHome;
    fs.rmSync(homeDir, { recursive: true, force: true });
  });

  test('advertises media commands and design-system discovery', async () => {
    expect(await cli(['svg', 'capabilities', '--json'])).toMatchObject({
      ok: true,
      commands: expect.arrayContaining([
        'image reserve',
        'image push',
        'image fail',
        'image cancel',
        'video reserve',
        'video push',
        'video fail',
        'video cancel',
        'snapshot-diff',
        'deliver',
        'plugin watch',
        'stage',
      ]),
      designSystem: {
        source: 'src/maker/designSystem/',
        iconNames: expect.arrayContaining(['play', 'group', 'frame', 'link']),
      },
    });
  });

  test('publishes live image slots and round-trips guarded reserve, push, fail and cancel receipts', async () => {
    const canvas = await store.create();
    const scope = ['--standalone', '--canvas-id', canvas.id, '--json'];
    const artboard = await cli([
      'svg',
      'push',
      ...scope,
      '--placeholder',
      '--agent-id',
      'vector-agent',
    ]);
    const reserve = (...args: string[]) => cli(['svg', 'image', 'reserve', ...scope, ...args]);
    const external = await reserve(
      '--prompt',
      'Remove background',
      '--agent-id',
      'image-agent',
      '--operation',
      'cutout',
      '--aspect-ratio',
      '3:4',
      '--mask-bbox',
      JSON.stringify({ x: 1, y: 2, width: 3, height: 4 }),
      '--link-from',
      JSON.stringify({ from_id: artboard.node.id, from_side: 'right', to_side: 'left' })
    );
    expect(external).toMatchObject({
      ok: true,
      item: { status: 'generating' },
      edge: { fromId: artboard.node.id, fromSide: 'right', toSide: 'left' },
    });
    jest
      .spyOn(consoleCli, 'svgEditorContext')
      .mockResolvedValue({ status: 'active', canvasId: canvas.id } as unknown as Awaited<
        ReturnType<typeof consoleCli.svgEditorContext>
      >);
    for (const args of [
      ['context', '--standalone', '--json'],
      ['inspect', ...scope],
    ]) {
      expect(await cli(['svg', ...args])).toMatchObject({
        activeAgents: expect.arrayContaining([
          { agentId: 'vector-agent', count: 1, tasks: expect.any(Array) },
          {
            agentId: 'image-agent',
            count: 1,
            tasks: [
              {
                id: external.item.id,
                kind: 'image',
                title: expect.any(String),
              },
            ],
          },
        ]),
        pendingImageJobs: [
          {
            itemId: external.item.id,
            prompt: 'Remove background',
            operation: 'cutout',
            aspectRatio: '3:4',
            maskBbox: { x: 1, y: 2, width: 3, height: 4 },
          },
        ],
      });
    }
    const file = path.join(homeDir, 'fixture.png');
    fs.writeFileSync(file, Buffer.from(png, 'base64'));
    const pushArgs = external.nextAction.args.map((arg: string) => (arg === 'PATH' ? file : arg));
    expect(await cli(pushArgs)).toMatchObject({
      ok: true,
      item: { id: external.item.id, status: 'ready', generation: { provider: 'mcp' } },
    });
    expect(await cli(pushArgs)).toMatchObject({
      ok: false,
      code: expect.stringMatching(/ATTEMPT|CONFLICT|READY/),
    });
    const failedSlot = await reserve('--name', 'Fixture');
    expect(
      await cli(
        failedSlot.failAction.args.map((arg: string) => (arg === 'MESSAGE' ? 'Fixture error' : arg))
      )
    ).toMatchObject({
      ok: true,
      item: { status: 'failed', generation: { error: 'Fixture error' } },
    });
    const canceledSlot = await reserve('--name', 'Cancel fixture');
    expect(await cli(canceledSlot.cancelAction.args)).toMatchObject({
      ok: true,
      item: { id: canceledSlot.item.id },
    });
    expect((await store.get(canvas.id)).items?.some(({ id }) => id === canceledSlot.item.id)).toBe(
      false
    );
    expect(await cli(['svg', 'inspect', ...scope])).toMatchObject({ pendingImageJobs: [] });
    expect(
      await cli([
        'svg',
        'image',
        'push',
        ...scope,
        '--data-base64',
        png,
        '--mime-type',
        'image/png',
      ])
    ).toMatchObject({ ok: true, item: { status: 'ready' } });
    expect(await reserve('--source-url', 'https://example.invalid/a.png')).toMatchObject({
      ok: false,
      code: 'INVALID_ARGS',
    });
  });

  test('preserves project scope and existing asset import', async () => {
    const project = path.join(homeDir, 'project with spaces');
    const marker = getProjectConfigPath(project);
    fs.mkdirSync(path.dirname(marker), { recursive: true });
    fs.writeFileSync(marker, '{"project_id":"local-fixture"}');
    fs.mkdirSync(path.join(project, 'assets'));
    const file = path.join(project, 'assets', 'source.svg');
    fs.writeFileSync(file, svg);
    const projectStore = new SvgCanvasFiles({ mode: 'project', projectRoot: project });
    const canvas = await projectStore.create();
    jest
      .spyOn(consoleCli, 'svgEditorContext')
      .mockResolvedValue({ status: 'active', canvasId: canvas.id } as unknown as Awaited<
        ReturnType<typeof consoleCli.svgEditorContext>
      >);
    const context = await cli(['svg', 'context', '--target-dir', project, '--json']);
    expect(context).toMatchObject({
      recommendedScope: ['--target-dir', fs.realpathSync(project), '--canvas-id', canvas.id],
    });
    expect(
      await cli(['svg', 'push', ...context.recommendedScope, '--file', file, '--json'])
    ).toMatchObject({ ok: true, mode: 'project' });
    expect(
      await cli(['svg', 'inspect', '--standalone', '--canvas-id', canvas.id, '--json'])
    ).toMatchObject({ ok: false, code: 'NOT_FOUND' });
  });

  test('rejects existing render output before writing it', async () => {
    const canvas = await store.create();
    const { node } = await store.importSvgContent(canvas.id, { content: svg });
    const output = path.join(homeDir, 'existing.png');
    fs.writeFileSync(output, 'preserve me');
    expect(
      await cli([
        'svg',
        'render',
        '--standalone',
        '--canvas-id',
        canvas.id,
        '--node-id',
        node.id,
        '--out',
        output,
        '--json',
      ])
    ).toMatchObject({ ok: false, code: 'FILE_EXISTS' });
    expect(fs.readFileSync(output, 'utf8')).toBe('preserve me');
  });

  test('creates an ordinary empty board and filters inspection by saved selection', async () => {
    const canvas = await store.create();
    const scope = ['--standalone', '--canvas-id', canvas.id, '--json'];
    const empty = await cli(['svg', 'push', ...scope, '--empty', '--title', 'Empty board']);
    expect(empty).toMatchObject({ ok: true, node: { title: 'Empty board' } });
    expect(empty.node).not.toHaveProperty('generationPending');
    expect(await cli(['svg', 'inspect', ...scope, '--selected-only=true'])).toMatchObject({
      ok: true,
      canvas: { nodes: [] },
    });
    expect(await cli(['svg', 'push', ...scope, '--empty', '--placeholder'])).toMatchObject({
      ok: false,
      code: 'INVALID_ARGS',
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
    const result = await cli([
      'svg',
      'inspect',
      '--standalone',
      '--canvas-id',
      canvas.id,
      '--node-id',
      node.id,
      '--include-svg=true',
      '--geometry=true',
      '--json',
    ]);
    expect(injected).toBe(true);
    expect(result).toMatchObject({
      ok: true,
      revision: committed.revision,
      node: { contentHash, title: newNode.title, byteSize: Buffer.byteLength(second) },
      svg: second,
      geometry: expect.any(Array),
    });
  });
});
