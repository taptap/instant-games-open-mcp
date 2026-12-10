import childProcess from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import WebSocket from 'ws';
import type { ConsoleProjects } from '../../console/projects.js';
import { checkMakerPythonEnvironmentAsync } from '../../system/python.js';
import { bakeSvgArtboard } from '../baker.js';
import { validateSvgAssetSpec } from '../controls.js';
import { SvgCanvasFiles } from '../files.js';
import {
  closeCaptureBrowser,
  configureCaptureBrowserKeepAlive,
  renderArtboardCover,
  renderSvgSnapshot,
  withTransparentSvgFrames,
} from '../render.js';
import { handleProjectSvgEditorRoute, handleStandaloneSvgEditorRoute } from '../routes.js';
import { extractInlineSvgSpec } from '../svgInfo.js';
import { compileTimelineTracks } from '../trackSampler.js';
import { exportUrhoXSpriteSheet, spriteFrameTimes } from '../urhoxSpriteExport.js';
// @ts-expect-error pngjs does not ship declarations.
import pngjs from 'pngjs';

jest.mock('../../system/python.js', () => ({
  ...jest.requireActual('../../system/python.js'),
  checkMakerPythonEnvironmentAsync: jest.fn(),
}));
// Windows can reserve the hash-selected loopback ports. The subprocess and official generator still run.
jest.mock('../../system/recoveryMutex.js', () => ({
  ...jest.requireActual('../../system/recoveryMutex.js'),
  claimRecoveryMutex: jest.fn(async () => async () => {}),
}));

const svg =
  '<svg viewBox="-16 -8 64 32"><g id="arm" transform="translate(2 0)" data-pivot="-2 2"><rect x="-5" y="0" width="8" height="8" fill="#f00"/></g><path id="charge" d="M 1 15 H 12" stroke="#00ff00" stroke-width="3" stroke-linecap="round"/><circle id="native" cx="32" cy="12" r="3"><animate attributeName="fill" values="red;blue" dur="1s" repeatCount="indefinite"/></circle></svg>';
const spec = validateSvgAssetSpec({
  schema: 1,
  timeline: {
    fps: 30,
    durationMs: 200,
    defaultSegmentId: 'idle',
    segments: [
      { id: 'idle', label: 'Idle', startMs: 0, endMs: 100, loop: true },
      { id: 'run', label: 'Run', startMs: 100, endMs: 200, loop: false },
    ],
    tracks: [
      {
        id: 'move',
        kind: 'transform',
        property: 'pose',
        targetId: 'arm',
        keys: [
          { atMs: 0, value: {} },
          { atMs: 200, value: { translate: [13, 4], rotateDeg: 90 } },
        ],
      },
      {
        id: 'progress',
        kind: 'trimPath',
        property: 'strokeProgress',
        targetId: 'charge',
        keys: [
          { atMs: 0, value: 0 },
          { atMs: 200, value: 1 },
        ],
      },
    ],
  },
});
const clipSvg =
  '<svg viewBox="0 0 48 16"><rect id="chip" x="2" y="4" width="4" height="4" fill="red"/></svg>';
const namedClipSpec = validateSvgAssetSpec({
  schema: 1,
  timeline: {
    defaultAnimationId: 'dash',
    animations: [
      { id: 'idle', label: 'Idle', durationMs: 100 },
      {
        id: 'dash',
        label: 'Dash',
        durationMs: 200,
        fps: 20,
        loop: 'once',
        tracks: [
          {
            id: 'dash-pose',
            kind: 'transform',
            property: 'pose',
            targetId: 'chip',
            keys: [
              { atMs: 0, value: {} },
              { atMs: 200, value: { translate: [32, 0] } },
            ],
          },
        ],
      },
    ],
  },
});
const fixtures = process.env.MAKER_SVG_V2_FIXTURES;
const weaponFixture = () =>
  fixtures
    ? {
        content: fs.readFileSync(path.join(fixtures, 'tracked-weapon.svg'), 'utf8'),
        spec: validateSvgAssetSpec(
          JSON.parse(fs.readFileSync(path.join(fixtures, 'tracked-weapon.spec.json'), 'utf8'))
        ),
      }
    : {
        content:
          '<svg><defs><clipPath id="cut"><rect width="8" height="8"/></clipPath></defs><rect id="plate" width="10" height="10"/></svg>',
        spec: validateSvgAssetSpec({
          timeline: {
            durationMs: 900,
            tracks: [
              {
                id: 'clip',
                kind: 'clipMask',
                property: 'clipPath',
                targetId: 'plate',
                keys: [
                  { atMs: 0, value: null },
                  { atMs: 310, value: 'cut' },
                ],
              },
            ],
          },
        }),
      };

test('warns that native animation retains the document clock on a cropped web bake', () => {
  const { content } = weaponFixture();
  const withSmil = content.replace(
    '</svg>',
    '<g opacity="1"><animate attributeName="opacity" values="1;0" dur="900ms"/></g></svg>'
  );
  const timeline = validateSvgAssetSpec({
    timeline: {
      durationMs: 900,
      segments: [
        { id: 'fire', label: 'Fire', startMs: 300, endMs: 900 },
        { id: 'intro', label: 'Intro', startMs: 0, endMs: 300 },
        { id: 'whole', label: 'Whole', startMs: 0, endMs: 900 },
      ],
    },
  });
  const {
    svg: baked,
    diagnostics,
    metadata,
  } = bakeSvgArtboard(withSmil, timeline, {
    profile: 'web-css',
    segmentId: 'fire',
  });
  expect(baked).toContain('<animate attributeName="opacity"');
  expect(diagnostics).toContainEqual(
    expect.objectContaining({
      severity: 'warning',
      code: 'SVG_BAKE_NATIVE_CLOCK_DRIFT',
      message: expect.stringMatching(/300.*0 ms.*UI\.Sprite/),
    })
  );
  expect(metadata.warnings).toContain(
    diagnostics.find((entry) => entry.code === 'SVG_BAKE_NATIVE_CLOCK_DRIFT')?.message
  );
  const codes = (segmentId: string) =>
    bakeSvgArtboard(withSmil, timeline, { profile: 'web-css', segmentId }).diagnostics.map(
      ({ code }) => code
    );
  expect(codes('intro')).toContain('SVG_BAKE_NATIVE_CLOCK_DRIFT');
  expect(codes('whole')).not.toContain('SVG_BAKE_NATIVE_CLOCK_DRIFT');
});

test('web-css bakes a single segment, preserves native motion and marks compiled tracks in metadata', () => {
  const input = fixtures ? fs.readFileSync(path.join(fixtures, 'tracked-weapon.svg'), 'utf8') : svg;
  const effective = fixtures
    ? validateSvgAssetSpec(
        JSON.parse(fs.readFileSync(path.join(fixtures, 'tracked-weapon.spec.json'), 'utf8'))
      )
    : spec;
  const segmentId = fixtures ? 'fire' : 'run';
  const baked = bakeSvgArtboard(input, effective, { profile: 'web-css', segmentId });
  expect(baked.svg).toContain('@keyframes');
  expect(baked.svg).toContain('1 forwards');
  expect(baked.svg).toContain('pathLength="1"');
  expect(baked.svg).not.toMatch(/<script\b/i);
  expect(baked.metadata).toMatchObject({
    profile: 'web-css',
    compilerVersion: 1,
    segmentId,
    loop: false,
  });
  const reloaded = extractInlineSvgSpec(baked.svg);
  expect(reloaded?.baked).toEqual(baked.metadata);
  expect(compileTimelineTracks(reloaded).map(({ track }) => track.property)).toEqual(
    fixtures ? ['clipPath'] : []
  );
  if (fixtures)
    expect(baked.diagnostics).toEqual(
      expect.arrayContaining([expect.objectContaining({ severity: 'warning', targetId: 'accent' })])
    );
  else expect(baked.svg).toContain('<animate attributeName="fill"');
  expect(
    bakeSvgArtboard(input, effective, { profile: 'web-css', includeMetadata: false }).svg
  ).not.toContain('maker-spec');
});

test('bakes named animation tracks and uses the selected animation as the embedded default', () => {
  const baked = bakeSvgArtboard(clipSvg, namedClipSpec, { profile: 'web-css' });
  expect(baked.metadata).toMatchObject({
    endMs: 200,
    loop: false,
    compiledTrackIds: ['dash-pose'],
  });
  expect(baked.svg).toContain('@keyframes');
  expect(bakeSvgArtboard(clipSvg, namedClipSpec, { profile: 'urhox-svg' }).diagnostics).toEqual([
    expect.objectContaining({ code: 'URHOX_SVG_UNSUPPORTED' }),
  ]);

  const idle = bakeSvgArtboard(clipSvg, namedClipSpec, { profile: 'web-css', animationId: 'idle' });
  expect(idle.metadata).toMatchObject({ endMs: 100, loop: true, compiledTrackIds: [] });
  expect(extractInlineSvgSpec(idle.svg)?.timeline?.defaultAnimationId).toBe('idle');

  const firstClip = bakeSvgArtboard(
    clipSvg,
    { ...namedClipSpec, timeline: { ...namedClipSpec.timeline, defaultAnimationId: undefined } },
    { profile: 'web-css' }
  );
  expect(firstClip.metadata.endMs).toBe(100);
});

test('strips executable markup and rejects external dependencies', () => {
  const source =
    '<svg onload="something()"><script>painting()</script><rect width="4" height="5"/></svg>';
  const result = bakeSvgArtboard(source, undefined, { profile: 'web-css' });
  expect(result.svg).not.toMatch(/<script|onload=/i);
  expect(result.diagnostics[0]).toMatchObject({ code: 'SVG_BAKE_ACTIVE_CONTENT_REMOVED' });
  expect(() =>
    bakeSvgArtboard('<svg><image href="https://example.org/asset.png"/></svg>', undefined, {
      profile: 'web-css',
    })
  ).toThrow(expect.objectContaining({ code: 'SVG_BAKE_EXTERNAL_DEPENDENCY' }));
});

test('urhox-svg reports filters, masks, CSS animation and tracks without claiming playback', () => {
  const input = fixtures
    ? fs.readFileSync(path.join(fixtures, 'ctm-stress.svg'), 'utf8')
    : '<svg viewBox="0 0 64 32"><defs><mask id="m"/><filter id="f"/></defs><g id="arm" data-pivot="0 0"><rect width="4" height="5"/></g></svg>';
  const result = bakeSvgArtboard(input, undefined, { profile: 'urhox-svg' });
  expect(result.diagnostics.map(({ message }) => message).join(' ')).toMatch(
    /filter.*mask|mask.*filter/
  );
  expect(
    result.diagnostics.every(
      ({ severity, message }) => severity === 'error' && message.includes('UI.Sprite')
    )
  ).toBe(true);
  expect(
    bakeSvgArtboard('<svg><rect width="1" height="1"/></svg>', undefined, { profile: 'urhox-svg' })
      .diagnostics
  ).toEqual([]);
  expect(
    bakeSvgArtboard(svg, spec, { profile: 'urhox-svg' })
      .diagnostics.map(({ message }) => message)
      .join(' ')
  ).toContain('timeline.tracks');
});

test('samples half-open clips and retains integer millisecond duration totals', () => {
  expect(spriteFrameTimes(300, 400, 30).map(({ duration }) => duration)).toEqual([33, 34, 33]);
  const sampled = spriteFrameTimes(15, 256, 30);
  expect(sampled.every(({ timeMs }) => timeMs >= 15 && timeMs < 256)).toBe(true);
  expect(sampled.reduce((sum, frame) => sum + frame.duration, 0)).toBe(241);
});

describe('production delivery', () => {
  let temp: string;
  let root: string;
  let previousHome: string | undefined;
  beforeEach(() => {
    temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'maker-svg-baker-')));
    root = path.join(temp, 'game');
    fs.mkdirSync(path.join(root, '.project'), { recursive: true });
    fs.writeFileSync(
      path.join(root, '.project', 'project.json'),
      JSON.stringify({
        id: 'isolated-svg-export-fixture',
        author: { id: 'svg-export-test' },
      })
    );
    previousHome = process.env.TAPTAP_MAKER_HOME;
    process.env.TAPTAP_MAKER_HOME = path.join(temp, 'maker-home');
    const python =
      process.env.TAPTAP_MAKER_PYTHON_BIN ?? (process.platform === 'win32' ? 'python' : 'python3');
    jest
      .mocked(checkMakerPythonEnvironmentAsync)
      .mockResolvedValue({ python, ready: true } as Awaited<
        ReturnType<typeof checkMakerPythonEnvironmentAsync>
      >);
  });
  afterEach(() => {
    if (previousHome === undefined) delete process.env.TAPTAP_MAKER_HOME;
    else process.env.TAPTAP_MAKER_HOME = previousHome;
    fs.rmSync(temp, { recursive: true, force: true });
  });

  test('SVG delivery preserves source bytes and refuses incompatible UrhoX animation', async () => {
    const store = new SvgCanvasFiles({ mode: 'project', projectRoot: root });
    const canvas = await store.create();
    const original = await store.importSvgContent(canvas.id, { content: svg, spec });
    const delivered = await store.deliverArtboard(canvas.id, original.node.id, {
      targetPath: 'assets/svg/hero.svg',
      profile: 'web-css',
    });
    expect(fs.readFileSync(path.join(root, delivered.assetPath), 'utf8')).toContain('@keyframes');
    expect((await store.inspectNodeSnapshot(canvas.id, original.node.id)).content.toString()).toBe(
      svg
    );
    await expect(
      store.deliverArtboard(canvas.id, original.node.id, { profile: 'urhox-svg' })
    ).rejects.toMatchObject({ code: 'URHOX_SVG_UNSUPPORTED' });
  });

  test('HTTP bake returns the preview payload and does not write to the canvas', async () => {
    const store = new SvgCanvasFiles({
      mode: 'standalone',
      baseDir: path.join(process.env.TAPTAP_MAKER_HOME!, 'svg-canvases'),
    });
    const canvas = await store.create();
    const { node, document } = await store.importSvgContent(canvas.id, { content: svg, spec });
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
      const url =
        'http://127.0.0.1:' +
        address.port +
        '/api/svg-editor/canvases/' +
        canvas.id +
        '/artboards/' +
        node.id +
        '/bake';
      const result = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profile: 'web-css', segmentId: 'run', includeMetadata: false }),
      });
      expect(result.status).toBe(200);
      expect(await result.json()).toMatchObject({
        svg: expect.stringContaining('@keyframes'),
        metadata: { profile: 'web-css', segmentId: 'run' },
        diagnostics: [expect.objectContaining({ code: 'SVG_BAKE_NATIVE_CLOCK_DRIFT' })],
      });
      expect((await store.get(canvas.id)).revision).toBe(document.revision);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  test('HTTP deliver returns baked profile, diagnostics and metadata with the official response shape', async () => {
    const store = new SvgCanvasFiles({ mode: 'project', projectRoot: root });
    const canvas = await store.create();
    const { node } = await store.importSvgContent(canvas.id, weaponFixture());
    const registry = {
      resolve: (key: string) => {
        expect(key).toBe('fixture');
        return { path: root };
      },
    } as unknown as ConsoleProjects;
    const suffix = 'svg-editor/canvases/' + canvas.id + '/artboards/' + node.id + '/deliver';
    const server = http.createServer((request, response) => {
      void handleProjectSvgEditorRoute({
        request,
        response,
        key: 'fixture',
        registry,
        suffix,
        method: request.method ?? '',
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
      const result = await fetch('http://127.0.0.1:' + address.port + '/' + suffix, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profile: 'web-css', targetPath: 'assets/svg/weapon.svg' }),
      });
      expect(result.status).toBe(200);
      const receipt = await result.json();
      expect(receipt).toMatchObject({
        assetPath: 'assets/svg/weapon.svg',
        bakedProfile: 'web-css',
        diagnostics: expect.arrayContaining([
          expect.objectContaining({ code: 'SVG_BAKE_TRACK_SKIPPED', severity: 'warning' }),
        ]),
        metadata: { profile: 'web-css', warnings: expect.arrayContaining([expect.any(String)]) },
      });
      const exported = fs.readFileSync(path.join(root, receipt.assetPath), 'utf8');
      expect(receipt.metadata).toEqual(extractInlineSvgSpec(exported)?.baked);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  test('HTTP sprite export rejects a stale canvas revision before creating any assets', async () => {
    const store = new SvgCanvasFiles({ mode: 'project', projectRoot: root });
    const canvas = await store.create();
    const { node, document } = await store.importSvgContent(canvas.id, { content: svg, spec });
    const registry = { resolve: () => ({ path: root }) } as unknown as ConsoleProjects;
    const suffix =
      'svg-editor/canvases/' + canvas.id + '/artboards/' + node.id + '/export-urhox-sprite';
    const server = http.createServer((request, response) => {
      void handleProjectSvgEditorRoute({
        request,
        response,
        key: 'fixture',
        registry,
        suffix,
        method: request.method ?? '',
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
      const result = await fetch('http://127.0.0.1:' + address.port + '/' + suffix, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          expectedRevision: canvas.revision,
          targetDir: 'assets/sprites/stale',
        }),
      });
      expect(result.status).toBe(409);
      expect(await result.json()).toMatchObject({
        code: 'REVISION_CONFLICT',
        revision: document.revision,
        expectedRevision: canvas.revision,
      });
      expect(fs.existsSync(path.join(root, 'assets'))).toBe(false);
    } finally {
      configureCaptureBrowserKeepAlive(0);
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  test('removes the capture workspace and rethrows a synchronous spawn error', async () => {
    await closeCaptureBrowser();
    const previous = process.env.TAPTAP_MAKER_SVG_BROWSER;
    process.env.TAPTAP_MAKER_SVG_BROWSER = process.execPath;
    const error = new Error('spawn UNKNOWN');
    const spawn = jest.spyOn(childProcess, 'spawn').mockImplementation(() => {
      throw error;
    });
    const mkdtemp = jest.spyOn(fs, 'mkdtempSync');
    try {
      await expect(
        withTransparentSvgFrames(clipSvg, undefined, 48, 16, (render) => render([0]))
      ).rejects.toBe(error);
      const workspace = mkdtemp.mock.results[0]?.value;
      expect(workspace).toBeDefined();
      expect(fs.existsSync(workspace)).toBe(false);
    } finally {
      mkdtemp.mockRestore();
      spawn.mockRestore();
      if (previous === undefined) delete process.env.TAPTAP_MAKER_SVG_BROWSER;
      else process.env.TAPTAP_MAKER_SVG_BROWSER = previous;
    }
  });

  const edge = path.join(
    process.env['ProgramFiles(x86)'] ?? '',
    'Microsoft/Edge/Application/msedge.exe'
  );
  const browserTest = fs.existsSync(process.env.TAPTAP_MAKER_SVG_BROWSER ?? edge)
    ? test
    : test.skip;
  browserTest(
    'renders the named clip through frame capture and the sprite atlas',
    async () => {
      const [first, middle] = await withTransparentSvgFrames(
        clipSvg,
        namedClipSpec,
        48,
        16,
        (render) => render([0, 100])
      ).then((frames) => frames.map((frame) => pngjs.PNG.sync.read(frame)));
      const alpha = (image: { width: number; data: Buffer }, x: number, y: number) =>
        image.data[(y * image.width + x) * 4 + 3];
      expect([alpha(first, 3, 5), alpha(middle, 3, 5), alpha(middle, 19, 5)]).toEqual([
        255, 0, 255,
      ]);

      const result = await exportUrhoXSpriteSheet(clipSvg, namedClipSpec, {
        projectRoot: root,
        targetDir: 'assets/clip',
        width: 48,
        height: 16,
        writeMeta: false,
      });
      const manifestPath = path.join(root, result.entryJson);
      const sheet = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      expect(sheet.animations[0]).toMatchObject({ name: 'dash', fps: 20, repeat: 1 });
      expect(sheet.animations[0].frames).toHaveLength(4);
      const png = pngjs.PNG.sync.read(
        fs.readFileSync(path.join(path.dirname(manifestPath), sheet.meta.image))
      );
      const { x, y } = sheet.frames[sheet.animations[0].frames[2]].frame;
      expect([alpha(png, x + 3, y + 5), alpha(png, x + 19, y + 5)]).toEqual([0, 255]);

      const out = path.join(temp, 'idle.png');
      await renderSvgSnapshot(clipSvg, {
        spec: namedClipSpec,
        animationId: 'idle',
        timeMs: 100,
        out,
      });
      const idle = pngjs.PNG.sync.read(fs.readFileSync(out));
      expect([alpha(idle, 3, 5), alpha(idle, 19, 5)]).toEqual([255, 0]);
    },
    30_000
  );

  browserTest(
    'hot frames match independent SVG mounts through forward and backward seeks',
    async () => {
      const content = `<svg viewBox="0 0 64 32">
        <defs><clipPath id="crop"><rect x="20" width="4" height="8"/></clipPath></defs>
        <style>@keyframes sparkle { from { opacity: 0.2 } to { opacity: 1 } }
          #spark { animation: sparkle 1s linear infinite }</style>
        <g id="arm" transform="translate(1 0)" data-pivot="2 2">
          <rect width="8" height="8" fill="#ff0000"/>
        </g>
        <rect id="plate" x="20" width="8" height="8" fill="#00ff00"/>
        <g id="swap"><rect id="left" x="32" width="8" height="8" fill="#0000ff"/>
          <rect id="right" x="42" width="8" height="8" fill="#ff00ff"/></g>
        <g transform="translate(2 12)" opacity="0.9">
          <path id="lid" data-seal="5,5" fill="#fff"
            d="M 0 5 C 2 0 5 0 7 0 C 9 0 12 0 14 5 C 12 10 9 10 7 10 C 5 10 2 10 0 5 Z"/>
          <g id="iris"><rect width="14" height="10" fill="#00ffff"/></g>
          <path id="lash" d="M 0 4 H 12" stroke="#fff"/>
        </g>
        <rect id="spark" x="30" y="14" width="8" height="8" fill="white"/>
        <rect x="44" y="14" width="8" height="8" fill="white"><animate attributeName="opacity"
          values="0.2;1" dur="1s" repeatCount="indefinite"/></rect>
      </svg>`;
      const controls = [
        {
          id: 'blink',
          type: 'slider',
          label: 'Blink',
          min: 0,
          max: 1,
          defaultValue: 0.5,
          bindings: [{ kind: 'affine-clip', targetSelector: '#lid' }],
        },
        {
          id: 'auto',
          type: 'toggle',
          label: 'Auto',
          defaultValue: true,
          bindings: [
            { kind: 'auto-pulse', targetControlId: 'blink', intervalSec: 1, pulseSec: 0.4 },
          ],
        },
      ];
      const tracks = [
        {
          id: 'pose',
          kind: 'transform',
          property: 'pose',
          targetId: 'arm',
          keys: [
            { atMs: 0, value: {} },
            { atMs: 800, value: { translate: [10, 0] } },
          ],
        },
        {
          id: 'frame',
          kind: 'appearance',
          property: 'frameSwap',
          targetId: 'swap',
          frameIds: ['left', 'right'],
          keys: [
            { atMs: 0, value: 'left' },
            { atMs: 800, value: 'right' },
          ],
        },
        {
          id: 'crop-track',
          kind: 'clipMask',
          property: 'clipPath',
          targetId: 'plate',
          keys: [
            { atMs: 0, value: null },
            { atMs: 800, value: 'crop' },
          ],
        },
        {
          id: 'blink-track',
          kind: 'clipMask',
          property: 'affineClip',
          controlId: 'blink',
          keys: [
            { atMs: 0, value: 0 },
            { atMs: 800, value: 0.65 },
            { atMs: 900, value: 1 },
          ],
        },
      ];
      const tracked = validateSvgAssetSpec({
        controls: [controls[0]],
        timeline: { durationMs: 1000, tracks },
      });
      const coldAndHot = await withTransparentSvgFrames(
        content,
        tracked,
        64,
        32,
        async (render) => {
          const hot = await render([0, 800, 900, 0, 800]);
          const cold: Buffer[] = [];
          for (const time of [0, 800, 900]) cold.push((await render([time]))[0]);
          return { hot, cold };
        }
      );
      const decode = (frame: Buffer) => pngjs.PNG.sync.read(frame).data as Buffer;
      const hot = coldAndHot.hot.map(decode);
      const cold = coldAndHot.cold.map(decode);
      hot.forEach((frame, index) => expect(frame.equals(cold[index % 3])).toBe(true));
      const alpha = (frame: Buffer, x: number, y: number) => frame[(y * 64 + x) * 4 + 3];
      expect([alpha(hot[0], 3, 3), alpha(hot[1], 3, 3), alpha(hot[1], 13, 3)]).toEqual([
        255, 0, 255,
      ]);
      expect([alpha(hot[0], 25, 3), alpha(hot[1], 25, 3)]).toEqual([255, 0]);
      expect([alpha(hot[0], 34, 3), alpha(hot[1], 34, 3), alpha(hot[1], 44, 3)]).toEqual([
        255, 0, 255,
      ]);
      expect(alpha(hot[0], 9, 13)).toBeGreaterThan(alpha(hot[1], 9, 13));
      expect(alpha(hot[1], 9, 17)).toBeGreaterThan(alpha(hot[2], 9, 17));
      for (const x of [33, 47]) {
        expect(alpha(hot[0], x, 17)).toBe(51);
        expect(alpha(hot[1], x, 17)).toBeGreaterThan(180);
      }

      const pulsed = validateSvgAssetSpec({
        controls: [{ ...controls[0], defaultValue: 0 }, controls[1]],
      });
      const [open, early, closed] = await withTransparentSvgFrames(
        content,
        pulsed,
        64,
        32,
        (render) => render([0, 200, 800])
      ).then((frames) => frames.map(decode));
      expect(alpha(open, 9, 17)).toBeGreaterThan(200);
      expect(alpha(early, 9, 17)).toBe(alpha(open, 9, 17));
      expect(alpha(closed, 9, 17)).toBe(0);
    },
    30_000
  );

  browserTest(
    'keeps one capture browser warm, closes it explicitly, and expires an idle replacement',
    async () => {
      const mkdtemp = jest.spyOn(fs, 'mkdtempSync');
      const send = jest.spyOn(WebSocket.prototype, 'send');
      const profiles = () =>
        mkdtemp.mock.calls.flatMap(([prefix], index) =>
          prefix.endsWith('maker-svg-render-') ? [String(mkdtemp.mock.results[index].value)] : []
        );
      try {
        const store = new SvgCanvasFiles({ mode: 'project', projectRoot: root });
        const canvas = await store.create();
        const content =
          '<svg viewBox="0 0 12 12"><rect width="12" height="12" opacity="0"><set attributeName="opacity" to="1" begin="700ms" dur="300ms"/></rect></svg>';
        const { node } = await store.importSvgContent(canvas.id, { content });
        configureCaptureBrowserKeepAlive(5000);
        expect((await renderArtboardCover(node, content)).resolvedTimeMs).toBe(750);
        const requests = send.mock.calls
          .filter(([data]) => typeof data === 'string')
          .map(([data]): { method: string; params?: { expression?: string } } =>
            JSON.parse(data as string)
          );
        expect(requests.filter(({ method }) => method === 'Target.createTarget')).toHaveLength(1);
        expect(requests.filter(({ method }) => method === 'Target.closeTarget')).toHaveLength(1);
        const frameScripts = requests
          .filter(({ method }) => method === 'Runtime.evaluate')
          .map(({ params }) => params?.expression);
        expect(frameScripts).toHaveLength(2);
        expect(frameScripts[0]).toContain('DOMParser');
        expect(frameScripts[1]).not.toContain('DOMParser');
        expect(frameScripts[1]).not.toContain('<svg');
        expect((await renderArtboardCover(node, content)).resolvedTimeMs).toBe(750);
        expect(profiles()).toHaveLength(1);
        expect(fs.existsSync(profiles()[0])).toBe(true);
        await closeCaptureBrowser();
        await closeCaptureBrowser();
        expect(fs.existsSync(profiles()[0])).toBe(false);

        configureCaptureBrowserKeepAlive(50);
        await withTransparentSvgFrames(content, undefined, 12, 12, (render) => render([800]));
        expect(profiles()).toHaveLength(2);
        expect(fs.existsSync(profiles()[1])).toBe(true);
        for (let i = 0; i < 100 && fs.existsSync(profiles()[1]); i++) await delay(25);
        expect(fs.existsSync(profiles()[1])).toBe(false);

        configureCaptureBrowserKeepAlive(0);
        await withTransparentSvgFrames(content, undefined, 12, 12, (render) => render([800]));
        expect(profiles()).toHaveLength(3);
        expect(fs.existsSync(profiles()[2])).toBe(false);
      } finally {
        configureCaptureBrowserKeepAlive(0);
        await closeCaptureBrowser();
        mkdtemp.mockRestore();
        send.mockRestore();
      }
    },
    30_000
  );

  browserTest(
    'transparent sheet output has valid PNG, multiple clips, and official preserved .meta',
    async () => {
      const options = {
        projectRoot: root,
        targetDir: 'assets/sprites/example',
        width: 64,
        height: 32,
      };
      const result = await exportUrhoXSpriteSheet(svg, spec, options);
      expect(result.entryJson).toBe('assets/sprites/example/sprite.json');
      const read = (asset: string) => fs.readFileSync(path.join(root, asset));
      const entry = JSON.parse(read(result.entryJson).toString());
      expect(entry.meta.relatedMultiPacks).toHaveLength(2);
      for (const [index, related] of entry.meta.relatedMultiPacks.entries()) {
        const sheetPath = result.assetDir + '/' + related;
        const sheet = JSON.parse(read(sheetPath).toString());
        const frames = sheet.animations[0].frames.map((key: string) => sheet.frames[key]);
        expect(sheet.animations[0]).toMatchObject({
          name: index ? 'run' : 'idle',
          repeat: index ? 1 : 0,
          fps: 30,
        });
        expect(frames.map(({ duration }: { duration: number }) => duration)).toEqual([33, 34, 33]);
        expect(frames[0]).toMatchObject({
          frame: { x: 2, y: 2, w: 64, h: 32 },
          sourceSize: { w: 64, h: 32 },
        });
        const png = pngjs.PNG.sync.read(
          read(path.posix.join(path.posix.dirname(sheetPath), sheet.meta.image))
        );
        expect(png.width).toBe(sheet.meta.size.w);
        expect(png.data[3]).toBe(0);
        expect(png.data.some((value: number, index: number) => index % 4 === 3 && value > 0)).toBe(
          true
        );
        expect(JSON.parse(read(sheetPath + '.meta').toString()).uuid).toMatch(
          /^[A-Za-z0-9_-]{24}$/
        );
      }
      expect(result.metaSummary).toMatchObject({ success: true });
      await expect(exportUrhoXSpriteSheet(svg, spec, options)).rejects.toMatchObject({
        code: 'TARGET_EXISTS',
      });
      const original = read(result.entryJson + '.meta');
      await exportUrhoXSpriteSheet(svg, spec, { ...options, overwrite: true });
      expect(read(result.entryJson + '.meta')).toEqual(original);
    },
    60_000
  );

  browserTest(
    'browser SVG at the selected local clock matches the sampled position with a negative viewBox',
    async () => {
      const baked = bakeSvgArtboard(svg, spec, {
        profile: 'web-css',
        segmentId: 'run',
        includeMetadata: false,
      });
      const mask = (file: string) => {
        const frame = pngjs.PNG.sync.read(fs.readFileSync(file));
        const indexes: number[] = [];
        for (let i = 0; i < frame.data.length; i += 4) {
          if (
            frame.data[i] > 230 &&
            frame.data[i + 1] < 10 &&
            frame.data[i + 3] > 240 &&
            (i / 4) % frame.width < 35
          )
            indexes.push(i / 4);
        }
        return indexes;
      };
      for (const timeMs of [0, 53]) {
        const rawFile = path.join(temp, 'raw-' + timeMs + '.png');
        const bakedFile = path.join(temp, 'baked-' + timeMs + '.png');
        await renderSvgSnapshot(svg, { spec, timeMs: 100 + timeMs, out: rawFile });
        await renderSvgSnapshot(baked.svg, { timeMs, out: bakedFile });
        expect(mask(rawFile).length).toBeGreaterThan(20);
        expect(mask(bakedFile)).toEqual(mask(rawFile));
      }
    },
    30_000
  );
});
