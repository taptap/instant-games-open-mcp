import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// @ts-expect-error pngjs does not ship declarations.
import pngjs from 'pngjs';
import { evaluateAutoPulseNormalized, resolveSliderNormalizedValue } from '../controlEval.js';
import { validateSvgAssetSpec } from '../controls.js';
import { SvgCanvasFiles } from '../files.js';
import { renderArtboardCover, renderSvgSnapshot } from '../render.js';
import { embedSvgSpec, inspectSvgContent } from '../svgInfo.js';
import {
  compileTimelineTracks,
  evaluateCubicBezier,
  formatTrackDeltaTransform,
  sampleCompiledTracks,
  sliceTrackForSegment,
  validateTracksAgainstSvg,
} from '../trackSampler.js';

const basic =
  '<svg viewBox="0 0 64 32"><defs><clipPath id="cut"><rect width="32" height="32"/></clipPath><mask id="veil"><rect width="64" height="32" fill="white"/></mask></defs><g id="arm" data-pivot="4 5"><rect id="face" width="12" height="10"/><g id="flash"><circle id="one" r="2"/><circle id="two" r="1"/></g><g id="halo"><circle id="light" opacity="0" r="2"/></g><path id="line" d="M0 1H10" stroke="white"/><g id="eye"><path id="lid" data-seal="2,2" d="M0 0 C1 0 3 0 4 0 C4 1 4 3 4 4 C3 4 1 4 0 4 C0 3 0 1 0 0 Z"/></g></g></svg>';
const controls = [
  {
    id: 'blink',
    type: 'slider',
    label: 'Blink',
    min: 0,
    max: 1,
    bindings: [{ kind: 'affine-clip', targetSelector: '#lid' }],
  },
];
const lanes = [
  {
    id: 'pose',
    kind: 'transform',
    targetId: 'arm',
    property: 'pose',
    keys: [
      { atMs: 0, value: {} },
      { atMs: 100, value: { translate: [10, 4], rotateDeg: 360 } },
    ],
  },
  {
    id: 'visible',
    kind: 'appearance',
    targetId: 'flash',
    property: 'visibility',
    keys: [
      { atMs: 0, value: false },
      { atMs: 50, value: true },
    ],
  },
  {
    id: 'opacity',
    kind: 'appearance',
    targetId: 'flash',
    property: 'opacity',
    keys: [
      { atMs: 0, value: 0 },
      { atMs: 100, value: 1 },
    ],
  },
  {
    id: 'swap',
    kind: 'appearance',
    targetId: 'flash',
    property: 'frameSwap',
    frameIds: ['one', 'two'],
    keys: [
      { atMs: 0, value: null },
      { atMs: 50, value: 'two' },
    ],
  },
  {
    id: 'trim',
    kind: 'trimPath',
    targetId: 'line',
    property: 'strokeProgress',
    keys: [
      { atMs: 0, value: 0 },
      { atMs: 100, value: 1 },
    ],
  },
  {
    id: 'fill',
    kind: 'paint',
    targetId: 'face',
    property: 'fill',
    keys: [
      { atMs: 0, value: '#000000' },
      { atMs: 100, value: '#FFFFFF' },
    ],
  },
  {
    id: 'stroke',
    kind: 'paint',
    targetId: 'face',
    property: 'stroke',
    keys: [{ atMs: 0, value: '#cc3200ff' }],
  },
  {
    id: 'glow',
    kind: 'paint',
    targetId: 'halo',
    glowLayerId: 'light',
    property: 'glowIntensity',
    keys: [{ atMs: 0, value: 0.4 }],
  },
  {
    id: 'clip',
    kind: 'clipMask',
    targetId: 'face',
    property: 'clipPath',
    keys: [
      { atMs: 0, value: null },
      { atMs: 50, value: 'cut' },
    ],
  },
  {
    id: 'mask',
    kind: 'clipMask',
    targetId: 'face',
    property: 'mask',
    keys: [{ atMs: 0, value: 'veil' }],
  },
  {
    id: 'affine',
    kind: 'clipMask',
    controlId: 'blink',
    property: 'affineClip',
    keys: [
      { atMs: 0, value: 0 },
      { atMs: 100, value: 1 },
    ],
  },
];
const sourceSpec = { schema: 1, timeline: { durationMs: 100, tracks: lanes }, controls };

test('auto-pulse keeps the opening pose and peaks at the end of the cycle', () => {
  expect(evaluateAutoPulseNormalized(0, 3, 0.5)).toBe(0);
  expect(evaluateAutoPulseNormalized(0.25, 3, 0.5)).toBe(0);
  expect(evaluateAutoPulseNormalized(2.5, 3, 0.5)).toBe(0);
  expect(evaluateAutoPulseNormalized(2.75, 3, 0.5)).toBeCloseTo(1);
  expect(evaluateAutoPulseNormalized(-0.25, 3, 0.5)).toBeCloseTo(1);
  expect(evaluateAutoPulseNormalized(3, 3, 0.5)).toBe(0);
  expect(evaluateAutoPulseNormalized(1, 2, 3)).toBeCloseTo(1);
  expect(evaluateAutoPulseNormalized(1, 0, 0.5)).toBe(0);
  expect(evaluateAutoPulseNormalized(1, 3, 0)).toBe(0);
});

test('a finite track value overrides both the slider and the pulse', () => {
  const input = { min: 10, max: 30, value: 25 };
  expect(resolveSliderNormalizedValue(input)).toBe(0.75);
  expect(resolveSliderNormalizedValue({ ...input, pulseNormalized: 0.9 })).toBe(0.9);
  const pulsed = { ...input, pulseNormalized: 0.9 };
  expect(resolveSliderNormalizedValue({ ...pulsed, trackNormalized: 0.2 })).toBe(0.2);
  expect(resolveSliderNormalizedValue({ ...pulsed, trackNormalized: -1 })).toBe(0);
  expect(resolveSliderNormalizedValue({ ...pulsed, trackNormalized: 2 })).toBe(1);
  expect(resolveSliderNormalizedValue({ ...pulsed, trackNormalized: Infinity })).toBe(0.9);
});

test('validates and samples every frozen track property', () => {
  const spec = validateSvgAssetSpec(sourceSpec);
  const compiled = compileTimelineTracks(spec, validateTracksAgainstSvg(basic, spec));
  expect(sampleCompiledTracks(compiled, 50)).toMatchObject({
    atMs: 50,
    elements: {
      arm: { pivot: [4, 5], deltaTransform: { translate: [5, 2], rotateDeg: 180 } },
      face: { fill: '#808080', stroke: '#cc3200ff', clipPath: 'cut', mask: 'veil' },
      flash: { visibility: true, opacity: 0.5 },
      line: { strokeProgress: 0.5 },
    },
    affineClipValues: { blink: 0.5 },
    frameSwaps: { swap: { containerId: 'flash', activeFrameId: 'two' } },
    glowIntensities: { glow: { glowLayerId: 'light', intensity: 0.4 } },
  });
  expect(sampleCompiledTracks(compiled, 49).frameSwaps.swap.activeFrameId).toBeNull();
  expect(
    formatTrackDeltaTransform({ translate: [1, 2], scale: [2, 3], rotateDeg: 12 }, [4, 5])
  ).toBe('translate(1 2) translate(4 5) rotate(12) scale(2 3) translate(-4 -5)');
  expect(inspectSvgContent(embedSvgSpec(basic, spec)).capabilities).toMatchObject({
    timelineTracksV1: true,
    hasTracks: true,
    trackCount: 11,
    hasAnimation: true,
  });
});

test('rejects invalid values, unknown fields, duplicate key times and caps with field paths', () => {
  for (const [edit, errorPath] of [
    [{ ...lanes[2], keys: [{ atMs: 0, value: 1.1 }] }, 'timeline.tracks[0].keys[0].value'],
    [
      {
        ...lanes[2],
        keys: [
          { atMs: 0, value: 0 },
          { atMs: 0, value: 1 },
        ],
      },
      'timeline.tracks[0].keys[1].atMs',
    ],
    [
      { ...lanes[2], keys: [{ atMs: 0, value: 0, ease: { cubicBezier: [2, 0, 0.5, 1] } }] },
      'timeline.tracks[0].keys[0].ease.cubicBezier[0]',
    ],
    [{ ...lanes[2], frameIds: ['two'] }, 'timeline.tracks[0].frameIds'],
    [
      { ...lanes[5], keys: [{ atMs: 0, value: 'url(#color)' }] },
      'timeline.tracks[0].keys[0].value',
    ],
    [{ ...lanes[10], controlId: 'missing' }, 'timeline.tracks[0].controlId'],
  ] as const) {
    expect(() => validateSvgAssetSpec({ ...sourceSpec, timeline: { tracks: [edit] } })).toThrow(
      expect.objectContaining({ code: 'INVALID_SPEC', details: { path: errorPath } })
    );
  }
  expect(() =>
    validateSvgAssetSpec({ ...sourceSpec, timeline: { tracks: Array(97).fill(lanes[0]) } })
  ).toThrow(expect.objectContaining({ details: { path: 'timeline.tracks' } }));
});

test('clips overshooting cubic curves with matching absolute-time samples and retained holds', () => {
  const spec = validateSvgAssetSpec({
    timeline: {
      tracks: [
        {
          ...lanes[2],
          keys: [
            { atMs: 0, value: 0.2, ease: { cubicBezier: [0.15, 2, 0.8, -1] } },
            { atMs: 100, value: 0.8, ease: 'hold' },
            { atMs: 150, value: 0.4 },
          ],
        },
      ],
    },
  });
  const original = spec.timeline!.tracks![0];
  const sliced = sliceTrackForSegment(original, 17, 120);
  expect(sliced.keys.map(({ atMs }) => atMs)).toEqual(expect.arrayContaining([17, 100, 120]));
  expect(evaluateCubicBezier([0, 0, 1, 1], 0.37)).toBeCloseTo(0.37, 10);
  for (let t = 17; t <= 120; t += 1.3) {
    const get = (track: typeof original) =>
      sampleCompiledTracks(compileTimelineTracks({ timeline: { tracks: [track] } }), t).elements
        .flash.opacity;
    expect(get(sliced)).toBeCloseTo(get(original)!, 8);
  }
});

test('detects missing targets, absent pivots, aliases and conflicts with CSS, SMIL and controls', () => {
  const check =
    (svg: string, tracks: unknown[], extras: unknown[] = []) =>
    () =>
      validateTracksAgainstSvg(
        svg,
        validateSvgAssetSpec({ timeline: { tracks }, controls: extras })
      );
  expect(check(basic, [{ ...lanes[0], targetId: 'missing' }])).toThrow(
    expect.objectContaining({ code: 'TRACK_TARGET_NOT_FOUND' })
  );
  expect(check(basic.replace(' data-pivot="4 5"', ''), [lanes[0]])).toThrow(
    expect.objectContaining({ code: 'TRACK_PIVOT_REQUIRED' })
  );
  for (const input of [
    check(basic.replace('id="arm"', 'id="arm" data-orig-id="alias"'), [
      lanes[0],
      { ...lanes[0], id: 'duplicate', targetId: 'alias' },
    ]),
    check(
      basic.replace(
        '<defs>',
        '<style>@keyframes turn{to{transform:rotate(2deg)}}#arm{animation:turn 2s}</style><defs>'
      ),
      [lanes[0]]
    ),
    check(
      basic.replace(
        '<rect id="face"',
        '<animateTransform attributeName="transform" type="rotate" to="3" dur="1s"/><rect id="face"'
      ),
      [lanes[0]]
    ),
    check(
      basic,
      [lanes[0]],
      [{ ...controls[0], bindings: [{ kind: 'transform', targetIds: ['arm'], rotate: [0, 2] }] }]
    ),
  ])
    expect(input).toThrow(
      expect.objectContaining({
        code: 'TRACK_PROPERTY_CONFLICT',
        details: expect.objectContaining({
          targetId: expect.any(String),
          property: 'transform',
          source: expect.any(String),
          suggestion: expect.any(String),
        }),
      })
    );
  expect(
    check(
      basic.replace(
        '<defs>',
        '<style>@keyframes flash{to{opacity:0}}#arm{animation:flash 2s}</style><defs>'
      ),
      [lanes[0]]
    )
  ).not.toThrow();
});

test('old schema projection is unchanged and baked track ids skip double sampling', () => {
  expect(
    validateSvgAssetSpec({ schema: 1, timeline: { fps: 30, durationMs: 100, ignored: 'old' } })
  ).toEqual({
    schema: 1,
    source: 'explicit',
    controls: [],
    timeline: { fps: 30, durationMs: 100 },
  });
  const baked = {
    profile: 'web-css',
    compilerVersion: 1,
    startMs: 0,
    endMs: 100,
    loop: true,
    compiledTrackIds: ['pose'],
  };
  const spec = validateSvgAssetSpec({ ...sourceSpec, baked });
  expect(spec.baked).toEqual(baked);
  expect(sampleCompiledTracks(compileTimelineTracks(spec), 50).elements.arm).toBeUndefined();
});

const fixtureDir = process.env.MAKER_SVG_V2_FIXTURES;
(fixtureDir ? test : test.skip)(
  'reads the three anonymous V2 fixtures and keeps authored lanes independent',
  () => {
    for (const name of ['tracked-weapon', 'ctm-stress']) {
      const svg = fs.readFileSync(path.join(fixtureDir!, name + '.svg'), 'utf8');
      const spec = validateSvgAssetSpec(
        JSON.parse(fs.readFileSync(path.join(fixtureDir!, name + '.spec.json'), 'utf8'))
      );
      const compiled = compileTimelineTracks(spec, validateTracksAgainstSvg(svg, spec));
      expect(compiled).toHaveLength(name === 'tracked-weapon' ? 8 : 2);
      const sample = sampleCompiledTracks(compiled, 350);
      expect(sample.elements[name === 'tracked-weapon' ? 'arm' : 'gear-child'].pivot).toBeDefined();
    }
    const svg = fs.readFileSync(path.join(fixtureDir!, 'native-css-smil.svg'), 'utf8');
    expect(inspectSvgContent(svg).capabilities).toMatchObject({
      hasAnimation: true,
      hasTracks: false,
    });
    for (const id of ['core-orb', 'smil-ring']) {
      const spec = validateSvgAssetSpec({
        timeline: {
          tracks: [
            {
              ...lanes[0],
              targetId: id,
              pivot: [120, 120],
            },
          ],
        },
      });
      expect(() => validateTracksAgainstSvg(svg, spec)).toThrow(
        expect.objectContaining({
          code: 'TRACK_PROPERTY_CONFLICT',
          details: expect.objectContaining({ targetId: id, property: 'transform' }),
        })
      );
    }
  }
);

describe('persisted tracks and no-head rendering', () => {
  let temp: string;
  let store: SvgCanvasFiles;
  beforeEach(() => {
    temp = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-svg-track-'));
    store = new SvgCanvasFiles({ mode: 'standalone', baseDir: path.join(temp, 'canvases') });
  });
  afterEach(() => fs.rmSync(temp, { recursive: true, force: true }));

  test('freeze hash and spec survive saves, inline round trips and composition', async () => {
    const canvas = await store.create();
    const spec = validateSvgAssetSpec(sourceSpec);
    const a = await store.importSvgContent(canvas.id, { content: basic, spec });
    const b = await store.importSvgContent(canvas.id, { content: embedSvgSpec(basic, spec) });
    const snapshot = b.document;
    const saved = await store.save(canvas.id, {
      revision: snapshot.revision,
      nodes: snapshot.nodes.map((node) =>
        node.id === a.node.id ? { ...node, baseFrozenHash: node.contentHash } : node
      ),
    });
    expect((await store.get(canvas.id)).nodes[0]).toMatchObject({
      baseFrozenHash: a.node.contentHash,
      spec,
    });
    expect((await store.get(canvas.id)).nodes[0].locked).not.toBe(true);
    const composition = await store.createAssemblyArtboard(canvas.id, {
      width: 100,
      height: 100,
      parts: [
        { id: 'left', sourceNodeId: a.node.id, x: 0, y: 0 },
        { id: 'right', sourceNodeId: b.node.id, x: 0, y: 0 },
      ],
      expectedRevision: saved.revision,
    });
    expect(composition.node.spec?.timeline?.tracks).toHaveLength(22);
    expect(composition.node.spec?.timeline?.tracks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          targetId: 'right::flash',
          frameIds: ['right::one', 'right::two'],
        }),
        expect.objectContaining({ targetId: 'left::halo', glowLayerId: 'left::light' }),
        expect.objectContaining({
          property: 'affineClip',
          controlId: expect.stringMatching(/blink/),
        }),
      ])
    );
    await store.save(canvas.id, {
      revision: composition.document.revision,
      nodes: composition.document.nodes.map((node) =>
        node.id === a.node.id ? { ...node, baseFrozenHash: null } : node
      ),
    });
    expect((await store.get(canvas.id)).nodes[0].baseFrozenHash).toBeNull();
  });

  const edge = path.join(
    process.env['ProgramFiles(x86)'] ?? '',
    'Microsoft/Edge/Application/msedge.exe'
  );
  const browserTest = fs.existsSync(edge) ? test : test.skip;
  browserTest(
    'renders moved paint from pure Node samples and reports cover time',
    async () => {
      const svg =
        '<svg viewBox="0 0 64 32"><rect id="chip" x="2" y="2" width="8" height="8" fill="#ff0000"/></svg>';
      const spec = validateSvgAssetSpec({
        timeline: {
          durationMs: 100,
          tracks: [
            {
              ...lanes[0],
              targetId: 'chip',
              keys: [
                { atMs: 0, value: {} },
                { atMs: 100, value: { translate: [20, 0] } },
              ],
            },
            {
              ...lanes[5],
              targetId: 'chip',
              keys: [
                { atMs: 0, value: '#ff0000' },
                { atMs: 100, value: '#0000ff' },
              ],
            },
          ],
        },
      });
      const out = path.join(temp, 'frame.png');
      await renderSvgSnapshot(svg, { out, spec, timeMs: 100 });
      const frame = pngjs.PNG.sync.read(fs.readFileSync(out));
      const pixel = (x: number, y: number) =>
        Array.from(frame.data.subarray((y * frame.width + x) * 4, (y * frame.width + x) * 4 + 4));
      expect(pixel(4, 4)[3]).toBe(0);
      expect(pixel(24, 4)).toEqual([0, 0, 255, 255]);
      const canvas = await store.create();
      const { node } = await store.importSvgContent(canvas.id, { content: svg, spec });
      expect((await renderArtboardCover(node, svg)).resolvedTimeMs).toBe(50);
    },
    30_000
  );
});
