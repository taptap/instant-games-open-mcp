import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { auditSvgPlugin, MAX_PLUGIN_AUDIT_WARNINGS } from '../pluginAudit.js';
import { scaffoldSvgPlugin } from '../pluginScaffold.js';
import { inspectSvgContent } from '../svgInfo.js';
import { isDegenerateBezier } from '../trackSampler.js';
import { SvgCanvasFiles } from '../files.js';
import {
  describePluginBoard,
  changedPluginBoard,
  fingerprintPluginBoard,
  summarizeBoardReviews,
} from '../pluginContext.js';
import { createTrackRuntimeAdapter } from '../boardRuntime.js';
import { createTrackRuntimeAdapter as nativeTrackAdapter } from '../client/trackRuntime.js';
import { normalizeSandboxSpec, resolveStageBoundNodeIds } from '../sandbox.js';
import { getSvgBoardRuntimeScript } from '../page.js';
import { MAKER_SVG_HOST_CAPABILITIES, MAKER_WASM_MOUNT_BOARDS_MAX } from '../pluginProtocol.js';
import { validateWasmMountBoards } from '../client/pluginHost.js';
import type { SvgArtboardNode, SvgCanvasItem } from '../model.js';

let root: string;
let store: SvgCanvasFiles;
const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g id="body" data-pivot="10,10"><rect width="40" height="40"/></g></svg>';
const board = {
  id: 'board-1',
  title: 'Source',
  contentHash: 'abc',
  mutationRevision: 2,
  width: 100,
  height: 100,
} as SvgArtboardNode;
const meta = (patch: object) => ({ type: 'maker:patch-board-meta', patch });
const anchors = (name?: string, point: number[] = [5, 7]) => ({
  type: 'maker:commit-board-anchors',
  anchors: [{ layerId: 'body', name, point }],
});

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-svg-contract-'));
  store = new SvgCanvasFiles({ mode: 'standalone', baseDir: path.join(root, 'canvases') });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

test('incremental fingerprints separate board review, meta, spec and SVG changes', () => {
  const stamp = (id: string, status: string, updatedAt: string) =>
    ({
      id,
      type: 'stamp',
      label: status,
      review: { targetNodeId: board.id, status, round: 2, updatedAt },
    }) as SvgCanvasItem;
  const reviews = summarizeBoardReviews([
    stamp('later', 'approved', '2026-01-03'),
    stamp('early', 'open', '2026-01-01'),
    stamp('middle', 'revised', '2026-01-02'),
  ]);
  const context = describePluginBoard(board, '/svg', reviews.get(board.id));
  expect(context.reviewState).toMatchObject({
    latestStatus: 'approved',
    openCount: 1,
    revisedCount: 1,
    approvedCount: 1,
    latestStamp: { id: 'later' },
  });
  const fingerprint = (node: SvgArtboardNode, reviewed = false) =>
    fingerprintPluginBoard(
      node,
      describePluginBoard(node, '/svg', reviewed ? reviews.get(node.id) : undefined)
    );
  expect(changedPluginBoard(fingerprint(board), fingerprint(board, true))).toEqual(['review']);
  expect(
    changedPluginBoard(
      fingerprint(board),
      fingerprint({ ...board, mutationRevision: 3, contentHash: 'def' })
    )
  ).toEqual(['svg']);
  expect(
    changedPluginBoard(fingerprint(board), fingerprint({ ...board, tags: ['sample'] }))
  ).toEqual(['meta']);
  expect(changedPluginBoard(fingerprint(board), fingerprint(board))).toEqual([]);
});

test('dynamic selectors match new boards and honor explicit overrides and the legacy empty list', () => {
  const initial = { nodes: [board, { ...board, id: 'board-2', assetKind: 'prop' as const }] };
  const rule = normalizeSandboxSpec({
    bindingRule: {
      mode: 'dynamic',
      assetKinds: ['prop', 'invalid'],
      tags: [' warm ', 'warm'],
      includeNodeIds: ['board-1'],
      excludeNodeIds: ['board-2'],
    },
  });
  expect(resolveStageBoundNodeIds(initial, rule)).toEqual(new Set(['board-1']));
  initial.nodes.push({ ...board, id: 'board-3', tags: ['warm'] });
  expect(resolveStageBoundNodeIds(initial, rule)).toEqual(new Set(['board-1', 'board-3']));
  expect(resolveStageBoundNodeIds(initial, normalizeSandboxSpec({ boundNodeIds: [] }))).toEqual(
    new Set()
  );
  expect(resolveStageBoundNodeIds(initial, normalizeSandboxSpec({})).size).toBe(3);
});

test('writeback is atomic and rejects stale, unbound, invalid or locked targets', async () => {
  const doc = await store.create('Canvas');
  const { node } = await store.importSvgContent(doc.id, {
    content: svg,
    spec: {
      schema: 1,
      controls: [
        {
          id: 'amount',
          type: 'slider',
          label: 'Amount',
          min: 0,
          max: 1,
          defaultValue: 0,
          bindings: [],
        },
      ],
    },
  });
  await store.savePlugin(
    doc.id,
    { id: 'demo', name: 'Demo', files: { 'index.html': '<p>Stage</p>' } },
    { bindStage: { id: 'stage-test' } }
  );
  const version = (current: SvgArtboardNode) => ({
    expectedPluginId: 'demo',
    expectedBundleVersion: docAfterInstall.pluginVersions?.demo,
    expectedMutationRevision: current.mutationRevision ?? 0,
    expectedContentHash: current.contentHash,
  });
  const docAfterInstall = await store.get(doc.id);
  const baseline = version(node);
  for (const mismatch of [
    { expectedPluginId: 'other' },
    { expectedBundleVersion: 'a'.repeat(12) },
    { expectedBundleVersion: undefined },
    { expectedMutationRevision: 0 },
    { expectedContentHash: 'a'.repeat(64) },
  ]) {
    await expect(
      store.commitBoardWriteback(
        doc.id,
        'stage-test',
        node.id,
        { ...baseline, ...mismatch },
        meta({ tags: ['stale'] })
      )
    ).rejects.toMatchObject({ status: 409 });
  }
  await expect(
    store.commitBoardWriteback(
      doc.id,
      'stage-test',
      node.id,
      { ...baseline, expectedMutationRevision: undefined },
      anchors()
    )
  ).rejects.toMatchObject({ code: 'INVALID_BOARD_BASELINE' });
  await expect(
    store.commitBoardWriteback(doc.id, 'unknown', node.id, baseline, anchors())
  ).rejects.toMatchObject({ code: 'BOARD_WRITEBACK_FORBIDDEN' });
  await expect(
    store.commitBoardWriteback(doc.id, 'stage-test', node.id, baseline, anchors('Bad Name'))
  ).rejects.toMatchObject({ code: 'INVALID_BOARD_WRITEBACK' });
  await expect(
    store.commitBoardWriteback(
      doc.id,
      'stage-test',
      node.id,
      baseline,
      anchors('attach', [Infinity, 3])
    )
  ).rejects.toMatchObject({ code: 'INVALID_BOARD_WRITEBACK' });
  const first = await store.commitBoardWriteback(
    doc.id,
    'stage-test',
    node.id,
    baseline,
    anchors('attach')
  );
  expect((await store.inspectNodeSnapshot(doc.id, node.id)).content.toString()).toContain(
    'data-anchor-attach="5 7"'
  );
  expect((await store.inspectNodeSnapshot(doc.id, node.id)).content.toString()).toContain(
    'data-pivot="10,10"'
  );
  await expect(
    store.commitBoardWriteback(doc.id, 'stage-test', node.id, baseline, anchors())
  ).rejects.toMatchObject({ code: 'ARTBOARD_CONTENT_CHANGED' });
  await expect(
    store.commitBoardWriteback(
      doc.id,
      'stage-test',
      node.id,
      version(first.node),
      meta({ controlDefaults: { amount: 5 } })
    )
  ).rejects.toMatchObject({ code: 'INVALID_BOARD_WRITEBACK' });
  const updated = await store.commitBoardWriteback(
    doc.id,
    'stage-test',
    node.id,
    version(first.node),
    meta({ tags: [' test ', 'test'], assetKind: 'prop', controlDefaults: { amount: 0.5 } })
  );
  expect(updated.node).toMatchObject({
    tags: ['test'],
    assetKind: 'prop',
    contentHash: first.node.contentHash,
    spec: { controls: [{ defaultValue: 0.5 }] },
  });
  await store.savePlugin(doc.id, {
    id: 'demo',
    name: 'Demo',
    files: { 'index.html': '<p>New version</p>' },
  });
  await expect(
    store.commitBoardWriteback(doc.id, 'stage-test', node.id, version(updated.node), anchors())
  ).rejects.toMatchObject({ status: 409, code: 'BOARD_WRITEBACK_FORBIDDEN' });
  docAfterInstall.pluginVersions = (await store.get(doc.id)).pluginVersions;
  const locked = await store.updateArtboardSvg(doc.id, node.id, { locked: true });
  await expect(
    store.commitBoardWriteback(doc.id, 'stage-test', node.id, version(locked.node), anchors())
  ).rejects.toMatchObject({ status: 409 });
});

test('native anchor history snapshots and exact version checks are atomic', async () => {
  const doc = await store.create('Anchor');
  const { node } = await store.importSvgContent(doc.id, { content: svg });
  const version = {
    expectedMutationRevision: node.mutationRevision ?? 0,
    baseContentHash: node.contentHash,
  };
  const change = anchors('pin').anchors;
  const result = await store.setArtboardAnchors(doc.id, node.id, change, version);
  expect(result.beforeXml).toBe(svg);
  expect(result.afterXml).toContain('data-anchor-pin="5 7"');
  expect((await store.readArtboardSvg(doc.id, node.id)).content.toString()).toBe(result.afterXml);
  await expect(
    store.setArtboardAnchors(doc.id, node.id, change, {
      ...version,
      baseContentHash: result.node.contentHash,
    })
  ).rejects.toMatchObject({ status: 409, code: 'ARTBOARD_CONTENT_CHANGED' });
  await expect(
    store.setArtboardAnchors(doc.id, node.id, change, {
      ...version,
      expectedMutationRevision: result.node.mutationRevision,
    })
  ).rejects.toMatchObject({ status: 409, code: 'ARTBOARD_CONTENT_CHANGED' });
});

test('scaffolds a single-file build, preserves existing files and reports SVG copies without blocking icons', () => {
  const result = scaffoldSvgPlugin(path.join(root, 'demo'), { pluginId: 'demo', name: '<Demo>' });
  const read = (name: string) => fs.readFileSync(path.join(result.directory, name), 'utf8');
  expect(JSON.parse(read('package.json')).scripts.build).toBe('tsc --noEmit && vite build');
  expect(read('index.html')).toContain('&lt;Demo&gt;');
  expect(read('index.html')).toContain('/api/maker/svg/runtime/svg-board-runtime.js');
  expect(read('bridge.ts')).toContain('maker:node-updated');
  for (const name of ['app.tsx', 'bridge.ts', 'vite.config.ts']) {
    const result = ts.transpileModule(read(name), {
      fileName: name,
      reportDiagnostics: true,
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX },
    });
    expect(result.diagnostics).toEqual([]);
  }
  expect(() => scaffoldSvgPlugin(result.directory, { pluginId: 'demo' })).toThrow();
  expect(scaffoldSvgPlugin(result.directory, { pluginId: 'demo', force: true }).files).toContain(
    'index.html'
  );
  expect(auditSvgPlugin({ 'index.html': '<svg><path d="M0 0"/></svg>' }).warnings).toEqual([]);
  const large = '<svg>' + '<path d="M0 0"/>'.repeat(340) + '</svg>';
  expect(
    auditSvgPlugin({ 'index.html': large.repeat(3) }).warnings.map(({ code }) => code)
  ).toEqual(expect.arrayContaining(['PLUGIN_INLINE_ARTWORK', 'PLUGIN_POSSIBLE_SVG_COPIES']));
});

test('scans truncated inline SVG in linear time and bounds warnings while keeping summaries', () => {
  const closed = '<SvG>' + '<path d="M0 0"/>'.repeat(340) + '</sVG >';
  const truncated = '<svg '.repeat(375_000);
  const started = performance.now();
  const report = auditSvgPlugin({
    'index.html': truncated + closed.repeat(80),
    'partial.js': '<svg>'.repeat(90_000),
  });
  expect(performance.now() - started).toBeLessThan(2500);
  expect(report.warnings).toHaveLength(MAX_PLUGIN_AUDIT_WARNINGS);
  expect(report.warnings.filter(({ code }) => code === 'PLUGIN_INLINE_ARTWORK')).toEqual(
    Array(MAX_PLUGIN_AUDIT_WARNINGS - 3).fill(expect.objectContaining({ path: 'index.html' }))
  );
  expect(report.warnings.map(({ code }) => code)).toEqual(
    expect.arrayContaining([
      'PLUGIN_LARGE_FILE',
      'PLUGIN_POSSIBLE_SVG_COPIES',
      'PLUGIN_LARGE_BUNDLE',
    ])
  );
  expect(auditSvgPlugin({ 'index.html': truncated }).warnings.map(({ code }) => code)).toEqual([
    'PLUGIN_LARGE_FILE',
    'PLUGIN_LARGE_BUNDLE',
  ]);
});

test('terminal Bézier easing has no sampled outgoing segment or diagnostic', () => {
  const easing = { cubicBezier: [0.2, 0.2, 0.8, 0.8] as [number, number, number, number] };
  const result = inspectSvgContent(svg, {
    schema: 1,
    controls: [],
    timeline: {
      tracks: [
        {
          id: 'fade',
          kind: 'appearance',
          targetId: 'body',
          property: 'opacity',
          keys: [
            { atMs: 0, value: 0 },
            { atMs: 100, value: 1, ease: easing },
          ],
        },
      ],
    },
  });
  expect(result.qa.issues.map(({ code }) => code)).not.toContain('TIMELINE_DEGENERATE_BEZIER');
});

test('flags SVG bytes, DOM, duplicated hidden groups, dense CSS and linear Bézier control points', () => {
  const frames = '<g display="none">' + '<rect width="1" height="1"/>'.repeat(25) + '</g>';
  const keyframes = Array.from({ length: 61 }, (_, i) => i + '%{opacity:1}').join('');
  const input = svg.replace(
    '</svg>',
    '<desc>' +
      ' '.repeat(260 * 1024) +
      '</desc><style>@keyframes dense{' +
      keyframes +
      '}</style>' +
      frames.repeat(36) +
      '</svg>'
  );
  const result = inspectSvgContent(input, {
    schema: 1,
    controls: [],
    timeline: {
      durationMs: 100,
      tracks: [
        {
          id: 'fade',
          kind: 'appearance',
          targetId: 'body',
          property: 'opacity',
          keys: [
            { atMs: 0, value: 0, ease: { cubicBezier: [0.2, 0.2, 0.8, 0.8] } },
            { atMs: 100, value: 1 },
          ],
        },
      ],
    },
  });
  expect(result.qa.issues.map(({ code }) => code)).toEqual(
    expect.arrayContaining([
      'SVG_HEAVY_BYTES',
      'SVG_HEAVY_DOM',
      'SVG_DUPLICATED_FRAME_ANTIPATTERN',
      'SVG_EXCESSIVE_KEYFRAMES',
      'TIMELINE_DEGENERATE_BEZIER',
    ])
  );
  expect(isDegenerateBezier({ cubicBezier: [0.2, 0.2015, 0.8, 0.8] })).toBe(false);
  expect(isDegenerateBezier('hold')).toBe(false);
});

test('the bundled runtime exposes the browser API and the exact native track adapter', () => {
  expect(createTrackRuntimeAdapter).toBe(nativeTrackAdapter);
  const browserWindow: Record<string, unknown> = {};
  new Function('window', getSvgBoardRuntimeScript())(browserWindow);
  expect(browserWindow.MakerSvgBoardRuntime).toEqual({
    version: 1,
    mountBoard: expect.any(Function),
  });
});

const browser =
  process.env.TAPTAP_MAKER_SVG_BROWSER ??
  path.join(process.env['ProgramFiles(x86)'] ?? '', 'Microsoft/Edge/Application/msedge.exe');
const browserTest = fs.existsSync(browser) ? test : test.skip;

browserTest(
  'the runtime samples wired CSS-only and mixed timelines with loop, once, hold and segments',
  () => {
    const file = path.join(root, 'playback.html');
    const markup =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><style>circle { animation: fade 2s linear infinite; } @keyframes fade { from { opacity: 0; } to { opacity: 1; } }</style><circle id="dot" r="8"/></svg>';
    function playbackFixture(svg: string) {
      const host = document.querySelector<HTMLElement>('#host')!;
      const runtime = (
        window as unknown as { MakerSvgBoardRuntime: typeof import('../boardRuntime.js') }
      ).MakerSvgBoardRuntime;
      const mount = (spec: Parameters<typeof runtime.mountBoard>[2]) =>
        runtime.mountBoard(host, svg, spec, { nodeId: 'probe' });
      const css = mount(null);
      css.seek(1000);
      const cssData = [
        css.durationMs,
        Number(getComputedStyle(css.svg.querySelector('circle')!).opacity),
      ];
      css.dispose();
      const track = {
        id: 'fade',
        kind: 'appearance',
        property: 'opacity',
        targetId: 'dot',
        keys: [
          { atMs: 0, value: 1 },
          { atMs: 700, value: 0 },
        ],
      } as const;
      const mixed = mount({
        schema: 1,
        controls: [],
        timeline: {
          tracks: [
            structuredClone(track) as unknown as import('../tracksContract.js').SvgTimelineTrack,
          ],
        },
      });
      const mixedDuration = mixed.durationMs;
      mixed.dispose();
      const clips = mount({
        schema: 1,
        controls: [],
        timeline: {
          animations: [
            { id: 'loop', label: 'Loop', durationMs: 1000, loop: 'loop' },
            { id: 'once', label: 'Once', durationMs: 1000, loop: 'once' },
            { id: 'hold', label: 'Hold', durationMs: 1000, loop: 'hold' },
          ],
        },
      });
      const sample = (id: string) => {
        clips.selectAnimation(id);
        clips.play();
        clips.advance(1250);
        return [clips.time, clips.playing];
      };
      const [loop, once, hold] = ['loop', 'once', 'hold'].map(sample);
      clips.dispose();
      const segment = mount({
        schema: 1,
        controls: [],
        timeline: {
          defaultSegmentId: 'start',
          segments: [
            { id: 'start', label: 'Start', startMs: 250, endMs: 500, nextSegmentId: 'end' },
            { id: 'end', label: 'End', startMs: 600, endMs: 800 },
          ],
        },
      });
      const start = segment.time;
      segment.play();
      segment.advance(251);
      const chained = [segment.time, segment.segmentId];
      segment.advance(200);
      document.querySelector('#result')!.textContent = JSON.stringify({
        css: cssData,
        mixed: mixedDuration,
        loop,
        once,
        hold,
        segment: [start, ...chained, segment.time, segment.playing],
      });
    }
    fs.writeFileSync(
      file,
      '<!doctype html><div id="host"></div><output id="result"></output><script>' +
        getSvgBoardRuntimeScript() +
        '</script><script>(' +
        playbackFixture.toString() +
        ')(' +
        JSON.stringify(markup) +
        ');</script>'
    );
    const output = execFileSync(
      browser,
      [
        '--headless=new',
        '--disable-gpu',
        '--no-first-run',
        '--user-data-dir=' + path.join(root, 'browser'),
        '--dump-dom',
        file,
      ],
      { encoding: 'utf8', timeout: 20_000, stdio: ['ignore', 'pipe', 'ignore'] }
    );
    const matched = /<output id="result">([^<]+)<\/output>/.exec(output);
    expect(matched?.[1]).toBeDefined();
    expect(JSON.parse(matched![1])).toEqual({
      css: [2000, 0.5],
      mixed: 2000,
      loop: [250, true],
      once: [1000, false],
      hold: [1000, false],
      segment: [250, 600, 'end', 800, false],
    });
  },
  30_000
);

test('the SVG CLI workflow guide names the timeline animation array', () => {
  const skills = fs.readFileSync(
    path.join(process.cwd(), 'skills/taptap-maker-local/references/svg-editor.md'),
    'utf8'
  );
  expect(skills).toContain('spec.timeline.animations[]');
});

test('the generated plugin mounts visibly and manually plays when autoPlay is off', () => {
  const { directory } = scaffoldSvgPlugin(path.join(root, 'manual'));
  const app = fs.readFileSync(path.join(directory, 'app.tsx'), 'utf8');
  const code = ts.transpileModule(app, {
    fileName: 'app.tsx',
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React },
  }).outputText;
  interface ElementNode {
    tag: unknown;
    props: Record<string, unknown>;
    children: unknown[];
  }
  const refs: Array<{ current: unknown }> = [];
  let refIndex = 0;
  let mounted: ElementNode;
  let onEffect: (() => void) | undefined;
  let appComponent: (() => ElementNode) | undefined;
  const render = () => {
    refIndex = 0;
    mounted = appComponent!();
  };
  const react = {
    createElement: (tag: unknown, props: Record<string, unknown>, ...children: unknown[]) => ({
      tag,
      props,
      children,
    }),
    useRef: (initial: unknown) => refs[refIndex++] ?? (refs[refIndex - 1] = { current: initial }),
    useState: (initial: unknown) => [initial, jest.fn()],
    useEffect: (effect: () => void) => {
      onEffect = effect;
    },
  };
  const frames: Array<(t: number) => void> = [];
  const instance = {
    time: 0,
    durationMs: 2000,
    playing: false,
    segments: [],
    play: jest.fn(() => {
      instance.playing = true;
    }),
    advance: jest.fn((elapsed: number) => {
      instance.time += elapsed;
    }),
    pause: jest.fn(),
    dispose: jest.fn(),
  };
  const mountBoard = jest.fn(() => instance);
  type Handlers = {
    context: (data: object) => void;
    active: (active: boolean) => void;
    source: (message: object) => void;
    snapshot: () => { playing: boolean; time: number };
  };
  let handlers!: Handlers;
  const read = jest.fn();
  const requireModule = (id: string) =>
    ({
      react: { ...react, default: react },
      'react-dom/client': {
        createRoot: () => ({
          render: (element: { tag: () => ElementNode }) => {
            appComponent = element.tag;
            render();
          },
        }),
      },
      './bridge': {
        connect: (value: Handlers) => {
          handlers = value;
          return { read };
        },
        requiredCapabilities: [],
      },
      './style.css': {},
    })[id];
  new Function(
    'require',
    'exports',
    'window',
    'document',
    'requestAnimationFrame',
    'cancelAnimationFrame',
    code
  )(
    requireModule,
    {},
    { MakerSvgBoardRuntime: { mountBoard }, setTimeout: jest.fn(), clearTimeout: jest.fn() },
    { getElementById: jest.fn() },
    (tick: (t: number) => void) => frames.push(tick),
    jest.fn()
  );
  const scene = mounted!.children[0] as ElementNode;
  const board = scene.children[0] as ElementNode;
  expect(board.props.hidden).toBeUndefined();
  const host = {};
  (board.props.ref as { current: unknown }).current = host;
  onEffect!();
  handlers.context({ spec: { autoPlay: false }, artboards: [{ id: 'board', animationIds: [] }] });
  handlers.active(true);
  expect(read).toHaveBeenCalledWith('board', '1');
  handlers.source({ nodeId: 'board', requestId: '1', ok: true, svg, spec: null });
  expect(mountBoard).toHaveBeenCalledWith(host, svg, null, { nodeId: 'board' });
  frames.shift()!(10);
  expect(handlers.snapshot().playing).toBe(false);
  expect(instance.play).not.toHaveBeenCalled();
  render();
  const button = (mounted!.children[2] as ElementNode).children.find(
    (child) => (child as ElementNode)?.tag === 'button'
  ) as ElementNode;
  expect(button.children).toEqual(['Play']);
  (button.props.onClick as () => void)();
  frames.shift()!(26);
  expect(instance.play).toHaveBeenCalledTimes(1);
  expect(handlers.snapshot()).toMatchObject({ playing: true, time: 16 });
});

test('validateWasmMountBoards enforces bound node authorization, prefix hygiene and caps', () => {
  expect(MAKER_SVG_HOST_CAPABILITIES).toContain('urhox-wasm-mount-boards');
  expect(MAKER_SVG_HOST_CAPABILITIES).toContain('urhox-wasm-bridge-v1');

  const allowed = new Set(['board-a', 'board-b']);
  expect(validateWasmMountBoards(undefined, allowed)).toEqual({});
  expect(
    validateWasmMountBoards(
      [
        { nodeId: 'board-a', fsPathPrefix: '/drafts\\hero_a/' },
        { nodeId: 'board-b', fsPathPrefix: 'drafts/item_b' },
      ],
      allowed
    )
  ).toEqual({
    boards: [
      { nodeId: 'board-a', fsPathPrefix: 'drafts/hero_a' },
      { nodeId: 'board-b', fsPathPrefix: 'drafts/item_b' },
    ],
  });

  // Unbound board is rejected
  expect(
    validateWasmMountBoards([{ nodeId: 'board-other', fsPathPrefix: 'drafts/other' }], allowed)
      .error
  ).toContain('未绑定');

  // Traversal, extension, hidden segment, control char and duplicates are rejected
  expect(
    validateWasmMountBoards([{ nodeId: 'board-a', fsPathPrefix: '../escape' }], allowed).error
  ).toBeDefined();
  expect(
    validateWasmMountBoards([{ nodeId: 'board-a', fsPathPrefix: 'drafts/file.svg' }], allowed).error
  ).toBeDefined();
  expect(
    validateWasmMountBoards([{ nodeId: 'board-a', fsPathPrefix: '.hidden/file' }], allowed).error
  ).toBeDefined();
  expect(
    validateWasmMountBoards([{ nodeId: 'board-a', fsPathPrefix: 'drafts/a\nb' }], allowed).error
  ).toBeDefined();
  expect(
    validateWasmMountBoards(
      [
        { nodeId: 'board-a', fsPathPrefix: 'drafts/same' },
        { nodeId: 'board-b', fsPathPrefix: 'drafts/same' },
      ],
      allowed
    ).error
  ).toContain('重复');

  // Max boards cap enforced
  const overCap = Array.from({ length: MAKER_WASM_MOUNT_BOARDS_MAX + 1 }, (_, i) => ({
    nodeId: 'board-a',
    fsPathPrefix: `drafts/b${i}`,
  }));
  expect(validateWasmMountBoards(overCap, allowed).error).toContain(
    String(MAKER_WASM_MOUNT_BOARDS_MAX)
  );
});
