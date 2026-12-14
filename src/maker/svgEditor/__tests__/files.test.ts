import fs from 'node:fs';
import { createHash } from 'node:crypto';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { execFileSync, spawn } from 'node:child_process';
import { extractInlineSvgSpec, validateSvgAssetSpec, type SvgAssetSpec } from '../controls.js';
import { SvgCanvasFiles } from '../files.js';
import {
  getAiPluginStarterPrompt,
  getCanvasGuideDocById,
  getCanvasGuideDocs,
  SVG_CHARACTER_RIG_STUDIO_GUIDE_ID,
} from '../pluginSdkDocs.js';
import { runSvgCli } from '../cli.js';
import { runMakerCli } from '../../cli/commands.js';
import * as svgRender from '../render.js';
import { handleStandaloneSvgEditorRoute } from '../routes.js';
import * as customImage from '../../console/customImageApi.js';
import * as visionSettings from '../../console/visionSettings.js';
import {
  inspectSvgContent,
  inspectSvgStructure,
  patchSvgLayer,
  sanitizeAndScopeSvg,
} from '../svgInfo.js';
import { buildLinkedPivotSway, selectDefaultPivotSway } from '../viewport.js';

const { PNG } = require('pngjs');

describe('default pivot-sway target selection', () => {
  function fixture(
    entries: Array<{ id: string; ancestors?: string[]; pivot?: boolean; sway?: boolean }>,
    role?: string
  ) {
    const elements = entries.map(({ id, ancestors = [], sway }) => ({
      id: 'scoped-' + id,
      ancestors,
      getAttribute: (attribute: string) => {
        if (attribute === 'data-orig-id') return id;
        return attribute === 'data-sway' && sway ? 'true' : null;
      },
      closest: () => (ancestors.includes('defs') ? {} : null),
      contains: (node: { ancestors: string[] }) => node.ancestors.includes(id),
    }));
    const svg = {
      querySelectorAll: () => elements,
      getAttribute: (attribute: string) => (attribute === 'data-asset-role' ? role : null),
    } as unknown as SVGSVGElement;
    const drivers = elements.flatMap((el, index) =>
      entries[index].pivot === false
        ? []
        : [{ el: el as unknown as Element, phase: index * 0.85, ampScale: 0.8 }]
    );
    return { svg, drivers };
  }

  test('keeps the whole character together and gives only independent secondary pieces four gentle phases', () => {
    const { svg, drivers } = fixture([
      ...[
        'body-rig',
        'pelvis',
        'chest',
        'neck',
        'head-rig',
        'head-base',
        'ear-near',
        'eye-near',
        'sclera-near',
        'iris-far',
        'pupil',
        'brow-near',
        'nose',
        'mouth-neutral',
        'cheek',
        'tear',
        'hip-near',
        'knee-near',
        'ankle',
        'shoe',
        'shoulder-near',
        'elbow',
        'wrist',
        'hand',
        'arm',
        'thigh',
        'shin',
        'leg',
        'bodice',
        'skirt-and-sash',
      ].map((id) => ({ id })),
      { id: 'hair-front' },
      { id: 'hair-ahoge', ancestors: ['hair-front'] },
      { id: 'hair-fringe-near', ancestors: ['hair-front'] },
      { id: 'hair-side-near', ancestors: ['hair-front'] },
      { id: 'hair-back' },
      { id: 'hair-back-mass', ancestors: ['hair-back'] },
      { id: 'hair-back-near', ancestors: ['hair-back'] },
      { id: 'hair-back-far', ancestors: ['hair-back'] },
      { id: 'sash-tail-far' },
      { id: 'rear-hem' },
      { id: 'unknown-detail' },
      { id: 'ribbon-in-defs', ancestors: ['defs'] },
    ]);
    const selected = selectDefaultPivotSway(svg, drivers);
    expect(
      selected.map(({ el, phase, ampScale }) => [el.getAttribute('data-orig-id'), phase, ampScale])
    ).toEqual([
      ['hair-ahoge', 0, 0.55],
      ['hair-fringe-near', -0.45, 0.25],
      ['hair-side-near', -0.9, 0.45],
      ['hair-back-near', -1.35, 0.65],
      ['hair-back-far', -1.35, 0.65],
      ['sash-tail-far', -1.35, 0.65],
      ['rear-hem', -1.35, 0.65],
    ]);
    expect(drivers.find(({ el }) => el.id === 'scoped-head-rig')).toBeDefined();
  });

  test('does not fall back to arbitrary pivots on a character with no flexible pieces', () => {
    const anatomy = fixture([{ id: 'head-rig', pivot: false }, { id: 'custom-joint' }]);
    const labeled = fixture([{ id: 'custom-joint' }], 'character');
    expect(selectDefaultPivotSway(anatomy.svg, anatomy.drivers)).toEqual([]);
    expect(selectDefaultPivotSway(labeled.svg, labeled.drivers)).toEqual([]);
  });

  test('honors an explicit data-sway opt-in without activating other rigid pivots', () => {
    const { svg, drivers } = fixture([
      { id: 'head-rig' },
      { id: 'shoulder-near', sway: true },
      { id: 'hair-front', sway: true },
      { id: 'hair-fringe-near', ancestors: ['hair-front'] },
    ]);
    expect(selectDefaultPivotSway(svg, drivers).map(({ el }) => el.id)).toEqual([
      'scoped-shoulder-near',
      'scoped-hair-front',
      'scoped-hair-fringe-near',
    ]);
  });

  test('preserves the original pivot timing and amplitudes for a generic prop', () => {
    const { svg, drivers } = fixture([{ id: 'hinge' }, { id: 'lever' }, { id: 'latch' }]);
    expect(selectDefaultPivotSway(svg, drivers)).toEqual(drivers);
  });

  test('links head and hair to the chest and adds delayed arm motion without local facial motion', () => {
    function element(id: string, transform?: string, parentElement?: Element) {
      const children: Element[] = [];
      const attrs = new Map(transform === undefined ? [] : [['transform', transform]]);
      const el = {
        id,
        parentElement,
        querySelector: () => children.find((child) => child.id === 'torso-skin'),
        closest: () => null,
        contains: (child: Element) => children.includes(child),
        getAttribute: (key: string) => attrs.get(key) ?? null,
        setAttribute: (key: string, value: string) => attrs.set(key, value),
        removeAttribute: (key: string) => attrs.delete(key),
      } as unknown as Element;
      return { el, children };
    }
    const chest = element('chest');
    const neck = element('torso-skin');
    const head = element('head-rig', '');
    const face = element('head-base', 'translate(1 0)');
    const eye = element('eye-near');
    const rear = element('hair-back');
    const nearShoulder = element('shoulder-near', '', chest.el);
    const nearElbow = element('elbow-near', 'translate(0 1)', nearShoulder.el);
    const farShoulder = element('shoulder-far', undefined, chest.el);
    const farElbow = element('elbow-far', undefined, farShoulder.el);
    const wrist = element('wrist-near', 'scale(1.2)', nearElbow.el);
    chest.children.push(neck.el);
    head.children.push(face.el, eye.el);
    const svg = { querySelectorAll: () => [rear.el] } as unknown as SVGSVGElement;
    const link = buildLinkedPivotSway(
      svg,
      [chest, head, face, eye, nearShoulder, nearElbow, farShoulder, farElbow, wrist].map(
        ({ el }, index) => ({
          el,
          px: 12,
          py: index === 0 ? 42 : 18,
        })
      )
    );
    expect(link).toBeDefined();
    link?.apply(-Math.PI / 2);
    expect(chest.el.getAttribute('transform')).toBe('rotate(-2.200 12 42)');
    const chain = 'rotate(-2.200 12 42) rotate(-1.000 12 18)';
    expect(head.el.getAttribute('transform')).toBe(chain);
    expect(rear.el.getAttribute('transform')).toBe(chain);
    expect(neck.el.getAttribute('transform')).toBeNull();
    expect(face.el.getAttribute('transform')).toBe('translate(1 0)');
    expect(eye.el.getAttribute('transform')).toBeNull();
    expect(nearShoulder.el.getAttribute('transform')).toBe('rotate(-1.068 12 18)');
    expect(nearElbow.el.getAttribute('transform')).toBe('translate(0 1) rotate(-0.388 12 18)');
    expect(farShoulder.el.getAttribute('transform')).toBe('rotate(-0.754 12 18)');
    expect(farElbow.el.getAttribute('transform')).toBe('rotate(-0.323 12 18)');
    expect(wrist.el.getAttribute('transform')).toBe('scale(1.2)');
    link?.restore();
    expect(chest.el.getAttribute('transform')).toBeNull();
    expect(head.el.getAttribute('transform')).toBe('');
    expect(rear.el.getAttribute('transform')).toBeNull();
    expect(nearShoulder.el.getAttribute('transform')).toBe('');
    expect(nearElbow.el.getAttribute('transform')).toBe('translate(0 1)');
    expect(farShoulder.el.getAttribute('transform')).toBeNull();
    expect(farElbow.el.getAttribute('transform')).toBeNull();
    link?.apply(Math.PI / 2);
    expect(chest.el.getAttribute('transform')).toBe('rotate(2.200 12 42)');
    expect(head.el.getAttribute('transform')).toBe('rotate(2.200 12 42) rotate(1.000 12 18)');
    expect(rear.el.getAttribute('transform')).toBe(head.el.getAttribute('transform'));
    expect(nearShoulder.el.getAttribute('transform')).toBe('rotate(1.068 12 18)');
    expect(farElbow.el.getAttribute('transform')).toBe('rotate(0.323 12 18)');
  });
});

const SAMPLE_SVG = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-26 -18 52 31">',
  '  <defs><linearGradient id="g"><stop offset="0" stop-color="#fff"/></linearGradient></defs>',
  '  <g id="pocket-body" data-label="袖珍机能夹克">',
  '    <g id="shorts" data-label="深靛短裤">',
  '      <path fill="#4E4868" d="M-6 0 L6 0 L6 5 L-6 5 Z"/>',
  '    </g>',
  '  </g>',
  '</svg>',
].join('\n');

const FACE_SVG = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">',
  '  <defs><linearGradient id="eye"><stop offset="0" stop-color="#fff"/></linearGradient></defs>',
  '  <g id="near-eye">',
  '    <path id="near-white" fill="url(#eye)" data-seal="50 48" d="M10 40 C20 30 30 30 40 40 C45 50 40 60 30 60 C20 60 10 50 10 40 Z"/>',
  '    <defs><clipPath id="near-win"><use href="#near-white"/></clipPath></defs>',
  '    <g clip-path="url(#near-win)"><circle id="near-iris" cx="25" cy="48" r="8"/></g>',
  '  </g>',
  '  <g id="mouth-default"><path d="M40 75 Q50 80 60 75"/></g>',
  '  <g id="mouth-smile" display="none"><path d="M40 75 Q50 84 60 75"/></g>',
  '  <g id="closed-eyes" display="none"><path id="near-blink" d="M10 50 Q25 52 40 48"/></g>',
  '</svg>',
].join('\n');

const DEVICE_SVG = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">',
  '  <g id="base" data-label="底座"><rect x="30" y="80" width="60" height="24" rx="4" fill="#334"/></g>',
  '  <g id="panel" data-label="主面板" data-pivot="60 66"><rect x="52" y="24" width="16" height="44" fill="#678"/></g>',
  '  <g id="theme-base"><circle cx="60" cy="66" r="8" fill="#5af"/></g>',
  '  <g id="theme-alt" display="none"><circle cx="60" cy="66" r="10" fill="#fa5"/></g>',
  '  <g id="accent-glow" display="none"><circle cx="60" cy="20" r="10" fill="#0ff"/></g>',
  '</svg>',
].join('\n');

const DEVICE_SPEC: SvgAssetSpec = {
  schema: 1,
  title: '组件验收',
  controls: [
    {
      id: 'tier',
      type: 'select',
      label: '升级档位',
      group: '装备形态',
      defaultValue: 'mk1',
      options: [
        { value: 'mk1', label: 'Mk.I 蓝芯', showIds: ['theme-base'] },
        { value: 'mk2', label: '暖色', showIds: ['theme-alt'] },
      ],
    },
    {
      id: 'offset',
      type: 'slider',
      label: '位移力',
      group: '动效测试',
      min: 0,
      max: 100,
      unit: '%',
      defaultValue: 0,
      presets: [0, 50, 100],
      bindings: [{ kind: 'transform', targetIds: ['panel'], translateY: [0, 12], rotate: [0, -8] }],
    },
    {
      id: 'accent',
      type: 'toggle',
      label: '指示光晕',
      group: '动效测试',
      defaultValue: false,
      bindings: [{ kind: 'visibility', targetIds: ['accent-glow'], mode: 'show' }],
    },
    {
      id: 'auto-fire',
      type: 'toggle',
      label: '循环预览',
      group: '动效测试',
      defaultValue: false,
      bindings: [
        { kind: 'auto-pulse', targetControlId: 'offset', intervalSec: 1.5, pulseSec: 0.3 },
      ],
    },
  ],
  viewPresets: [{ id: 'panel-only', label: '仅主面板', showOnlyLayerIds: ['panel'] }],
};

async function cliCall(
  action: string,
  args: Record<string, string | boolean>,
  operands: string[] = []
) {
  return captureCli(() => runSvgCli(action, { ...args, json: true }, operands));
}

async function captureCli(operation: () => Promise<void>) {
  const previousCode = process.exitCode;
  const stdout = jest.spyOn(process.stdout, 'write').mockReturnValue(true);
  try {
    await operation();
    return JSON.parse(stdout.mock.calls.map(([chunk]) => String(chunk)).join(''));
  } finally {
    stdout.mockRestore();
    process.exitCode = previousCode;
  }
}

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

describe('svgEditor storage, sanitization, capabilities and QA audit', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('persists and updates an SVG canvas above the former 8 MiB document limit', async () => {
    const baseDir = makeTempDir('svg-large-canvas-');
    dirs.push(baseDir);
    const store = new SvgCanvasFiles({ mode: 'standalone', baseDir });
    const canvas = await store.create();
    const xml =
      '<ParticleSystem version="2"><!--' +
      'x'.repeat(224 * 1024) +
      '--><Emitter emitterName="Sample"><Required material="sample.material"/></Emitter></ParticleSystem>';
    const spec = {
      schema: 1,
      particle: {
        schema: 'urhox-cascade-v2',
        textures: [{ material: 'sample.material', source: { kind: 'layer', layerId: 'body' } }],
        effects: Array.from({ length: 16 }, (_, index) => ({
          id: 'sample_' + index,
          label: 'Sample ' + index,
          xml,
        })),
      },
    };
    const content =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect id="body" width="10" height="10"/></svg>';
    const ids: string[] = [];
    for (let index = 0; index < 3; index += 1) {
      const { node } = await store.importSvgContent(canvas.id, { content, spec });
      ids.push(node.id);
    }
    expect(fs.statSync(path.join(baseDir, canvas.id + '.json')).size).toBeGreaterThan(
      8 * 1024 * 1024
    );
    const reopened = new SvgCanvasFiles({ mode: 'standalone', baseDir });
    await reopened.updateArtboardSvg(canvas.id, ids[0], { title: 'Updated' });
    const { document, nodes } = await reopened.readNodeSvgSnapshots(canvas.id, ids);
    expect(document.nodes).toHaveLength(3);
    expect(nodes.get(ids[0])?.node.title).toBe('Updated');
    expect(nodes.get(ids[2])?.node.spec?.particle?.effects[15].xml).toBe(xml);
  }, 20_000);

  test('normalizes group colors and removes only dangling group edges after deletion', async () => {
    const baseDir = makeTempDir('svg-group-edges-');
    dirs.push(baseDir);
    const store = new SvgCanvasFiles({ mode: 'standalone', baseDir });
    const canvas = await store.create();
    const artboard = await store.importSvgContent(canvas.id, { content: SAMPLE_SVG });
    const frame = { id: 'frame_main', type: 'frame', x: 0, y: 0, width: 500, height: 500 };
    const groups = [
      { id: 'group_hex', name: 'Hex', color: ' #4c8df6 ' },
      { id: 'group_named', name: 'Named', color: 'plum' },
      { id: 'group_invalid', name: 'Invalid', color: 'url(#tone)' },
      { id: 'group_long', name: 'Long', color: 'blue' + ' '.repeat(64) },
      { id: 'group_inherited', name: 'Inherited', color: 'constructor' },
      { id: 'group_alpha', name: 'Alpha hex', color: '#4c8df680' },
      { id: 'group_rgba', name: 'RGBA', color: 'rgba(76, 141, 246, 0.5)' },
    ];
    const expectedGroups = groups.map((group, index) =>
      index < 2
        ? { ...group, color: group.color.trim() }
        : index >= 5
          ? { ...group, color: '#4c8df6' }
          : { id: group.id, name: group.name }
    );
    const edges = [
      { id: 'group_frame', fromId: 'group_hex', toId: frame.id, fromSide: 'top', toSide: 'bottom' },
      { id: 'frame_group', fromId: frame.id, toId: 'group_hex', fromSide: 'left', toSide: 'right' },
      {
        id: 'frame_art',
        fromId: frame.id,
        toId: artboard.node.id,
        fromSide: 'right',
        toSide: 'left',
      },
    ] as const;
    const saved = await store.save(canvas.id, {
      revision: artboard.document.revision,
      nodes: [{ ...artboard.node, groupId: 'group_hex' }],
      items: [frame],
      groups,
      edges: [...edges],
    });
    expect(saved.groups).toEqual(expectedGroups);
    const reloaded = await new SvgCanvasFiles({ mode: 'standalone', baseDir }).get(canvas.id);
    expect(reloaded.groups).toEqual(expectedGroups);
    expect(reloaded.edges).toEqual(edges);
    await expect(
      store.save(canvas.id, {
        revision: reloaded.revision,
        nodes: reloaded.nodes,
        groups: Array.from({ length: 65 }, (_, i) => ({ id: 'group_' + i, name: 'Group' })),
      })
    ).rejects.toMatchObject({ status: 400, code: 'INVALID_DOCUMENT' });
    const relinked = await store.link(
      canvas.id,
      {
        fromId: 'group_hex',
        toId: frame.id,
        toSide: 'left',
        label: 'Updated',
      },
      reloaded.revision
    );
    expect(relinked.edge).toEqual({ ...edges[0], toSide: 'left', label: 'Updated' });

    await store.save(canvas.id, {
      revision: relinked.document.revision,
      nodes: reloaded.nodes,
      groups: groups.slice(1),
    });
    const withoutGroup = await store.get(canvas.id);
    expect(withoutGroup.groups).toEqual(expectedGroups.slice(1));
    expect(withoutGroup.nodes[0]).not.toHaveProperty('groupId');
    expect(withoutGroup.edges).toEqual([edges[2]]);
  });

  test('merges disjoint image and SVG writes while keeping target and layout conflicts strict', async () => {
    const baseDir = makeTempDir('svg-image-slots-');
    dirs.push(baseDir);
    const store = new SvgCanvasFiles({ mode: 'standalone', baseDir });
    const canvas = await store.create();
    const svg = await store.createSvgArtboard(canvas.id, {
      generationPending: true,
      agentId: 'svg-agent',
    });
    const revision = svg.document.revision;
    const [first, second] = await Promise.all([
      store.reserveImage(canvas.id, {
        name: 'Wide image',
        prompt: ' Test image ',
        provider: 'mcp',
        agentId: 'image-agent',
        aspectRatio: '16:9',
        maskBbox: { x: 0, y: 0, width: -10, height: 25 },
        linkFrom: { fromId: svg.node.id, fromSide: 'right', toSide: 'left' },
        expectedRevision: revision,
      }),
      store.reserveImage(canvas.id, {
        title: 'Second',
        provider: 'local',
        expectedRevision: revision,
      }),
    ]);
    expect([first, second].filter((result) => result.mergedFromRevision === revision)).toHaveLength(
      1
    );
    expect(first.item).toMatchObject({
      status: 'generating',
      imagePath: '',
      width: 384,
      height: 216,
      generation: { prompt: 'Test image', provider: 'mcp', agentId: 'image-agent' },
    });
    expect(first.item.generation).not.toHaveProperty('maskBbox');
    expect(second.item.x).not.toBe(first.item.x);
    expect(first.edge).toMatchObject({ fromId: svg.node.id, toId: first.item.id });
    const bundled = await store.exportCanvasBundle(canvas.id);
    expect(bundled.images).toEqual({});
    const current = await store.get(canvas.id);
    const payload = PNG.sync.write(new PNG({ width: 2, height: 2 })).toString('base64');
    await expect(
      store.pushImage(canvas.id, {
        itemId: first.item.id,
        dataBase64: 'aGVsbG8=',
        mimeType: 'image/png',
      })
    ).rejects.toMatchObject({ code: 'INVALID_IMAGE' });
    const completedSvg = await store.updateArtboardSvg(canvas.id, svg.node.id, {
      generation: 'complete',
      content: SAMPLE_SVG,
      expectedRevision: revision,
    });
    expect(completedSvg.mergedFromRevision).toBe(revision);
    const complete = await store.pushImage(canvas.id, {
      itemId: first.item.id,
      dataBase64: payload,
      mimeType: 'image/png',
      attemptId: first.item.generation?.attemptId,
      expectedRevision: current.revision,
    });
    expect(complete).toMatchObject({
      mergedFromRevision: current.revision,
      item: { status: 'ready', naturalWidth: 2, width: 384 },
    });
    expect(
      (await store.readCanvasImage(canvas.id, complete.item.imagePath)).content.toString('base64')
    ).toBe(payload);
    await expect(
      store.pushImage(canvas.id, {
        itemId: first.item.id,
        dataBase64: payload,
        expectedRevision: current.revision,
      })
    ).rejects.toMatchObject({ status: 409, code: 'REVISION_CONFLICT' });
    await expect(
      store.save(canvas.id, { revision: current.revision, nodes: current.nodes })
    ).rejects.toMatchObject({ code: 'REVISION_CONFLICT' });
    const moved = await store.updateImageItem(canvas.id, first.item.id, {
      name: ' Sharpened ',
      opacity: 3,
      adjustments: {
        brightness: -1,
        contrast: 500,
        saturate: 'bad',
        hueRotate: -10,
        flipX: true,
        rotateDeg: 17,
        backdrop: 'checker',
      },
      generation: {
        provider: 'invalid',
        agentId: ' editor ',
        prompt: ' x '.repeat(2500),
        attemptId: 'forged',
      },
    });
    expect(moved.item).toMatchObject({
      name: 'Sharpened',
      opacity: 1,
      adjustments: {
        brightness: 0,
        contrast: 400,
        hueRotate: 350,
        flipX: true,
        backdrop: 'checker',
      },
      generation: {
        provider: 'mcp',
        agentId: 'editor',
        attemptId: first.item.generation?.attemptId,
      },
    });
    expect(moved.item.adjustments).not.toHaveProperty('rotateDeg');
    expect(moved.item.generation?.prompt).toHaveLength(4000);
    const failed = await store.failImage(canvas.id, second.item.id, '\u0000 Invalid image ', {
      expectedRevision: current.revision,
    });
    expect(failed).toMatchObject({
      mergedFromRevision: current.revision,
      item: { status: 'failed', generation: { error: 'Invalid image' } },
    });
    const cancelled = await store.cancelImage(canvas.id, second.item.id);
    expect(cancelled.document.items?.map(({ id }) => id)).toEqual([first.item.id]);
  });

  test('inspectSvgContent parses negative viewBox, layers, capabilities and QA pass', () => {
    const info = inspectSvgContent(SAMPLE_SVG);
    expect(info.viewBox).toEqual({ minX: -26, minY: -18, width: 52, height: 31 });
    expect(info.displayWidth).toBe(360);
    expect(info.displayHeight).toBe(Math.round(360 / (52 / 31)));
    expect(info.capabilities.kind).toBe('layered');
    expect(info.qa.status).toBe('pass');
    expect(info.layers).toEqual([
      {
        id: 'pocket-body',
        label: '袖珍机能夹克',
        tag: 'g',
        depth: 0,
        bbox: { x: -6, y: 0, width: 12, height: 5 },
      },
      {
        id: 'shorts',
        label: '深靛短裤',
        parentId: 'pocket-body',
        tag: 'g',
        depth: 1,
        bbox: { x: -6, y: 0, width: 12, height: 5 },
      },
    ]);
  });

  test('inspectSvgContent infers built-in preset specs generically and audits QA violations', () => {
    const face = inspectSvgContent(FACE_SVG);
    expect(face.capabilities).toMatchObject({
      kind: 'interactive',
      hasAffineClip: true,
      hasControls: false,
      hasAutoControls: true,
      sealCount: 1,
    });
    expect(face.inferredSpec?.source).toBe('auto');
    expect(face.inferredSpec?.controls.map((c) => c.id)).toEqual([
      'expression',
      'blink',
      'auto-blink',
      'closed-eyes',
    ]);
    expect(face.qa.issues).toEqual([]);

    const badSvg =
      '<svg viewBox="0 0 64 64"><g id="head--bad"><image href="x.png" width="10" height="10"/></g></svg>';
    const audited = inspectSvgContent(badSvg);
    expect(audited.qa.status).toBe('fail');
    expect(audited.qa.issues.map((i) => i.code)).toEqual(
      expect.arrayContaining(['DOUBLE_DASH_ID', 'EMBEDDED_RASTER'])
    );
  });

  test('counts built-in expression and blink controls toward hidden-layer reachability', () => {
    const additionalExpressionLayers = [
      'mouth-focus',
      'mouth-excited',
      'mouth-shy',
      'mouth-hit',
      'mouth-sleepy',
      'near-star',
      'far-star',
      'cheek-hatch',
      'near-tear',
      'far-tear',
    ].map((id) => `<g id="${id}" display="none"><path d="M0 0 L1 1"/></g>`);
    const source = FACE_SVG.replace('</svg>', [...additionalExpressionLayers, '</svg>'].join('\n'));
    const face = inspectSvgContent(source);
    expect(face.capabilities).toMatchObject({ hiddenLayerCount: 12, specOrigin: 'auto' });
    expect(face.qa.issues).toEqual([]);

    const withExtra = inspectSvgContent(
      source.replace('</svg>', '<g id="extra-hidden" display="none"/></svg>')
    );
    expect(withExtra.capabilities.hiddenLayerCount).toBe(13);
    expect(withExtra.qa.issues).toEqual([
      expect.objectContaining({
        code: 'UNREACHABLE_HIDDEN_LAYER',
        targetId: 'extra-hidden',
        message: '1 个初始隐藏图层缺少显式或内联显隐控件：extra-hidden。',
      }),
    ]);

    const withExplicitOverride = inspectSvgContent(source, validateSvgAssetSpec({ controls: [] }));
    expect(withExplicitOverride.qa.issues).toEqual([
      expect.objectContaining({
        code: 'UNREACHABLE_HIDDEN_LAYER',
        message: expect.stringMatching(/^12 个初始隐藏图层/),
      }),
    ]);
  });

  test('validateSvgAssetSpec accepts custom controls and rejects invalid specs', () => {
    const valid = validateSvgAssetSpec(DEVICE_SPEC);
    expect(valid.source).toBe('explicit');
    expect(valid.controls).toHaveLength(4);
    expect(valid.viewPresets?.[0].id).toBe('panel-only');

    expect(() => validateSvgAssetSpec({ schema: 2, controls: [] })).toThrow(/schema/);
    expect(() =>
      validateSvgAssetSpec({
        schema: 1,
        controls: [
          {
            id: 'bad-slider',
            type: 'slider',
            label: '坏范围',
            min: 100,
            max: 10,
            defaultValue: 50,
            bindings: [],
          },
        ],
      })
    ).toThrow(/max 必须大于 min/);
  });

  test('explicit spec and companion .spec.json persist through import, update and inline read', async () => {
    const projectRoot = makeTempDir('svg-editor-spec-');
    dirs.push(projectRoot);
    fs.mkdirSync(path.join(projectRoot, 'assets', 'examples'), { recursive: true });
    fs.writeFileSync(
      path.join(projectRoot, 'assets', 'examples', 'device.svg'),
      DEVICE_SVG,
      'utf8'
    );
    fs.writeFileSync(
      path.join(projectRoot, 'assets', 'examples', 'device.spec.json'),
      JSON.stringify(DEVICE_SPEC),
      'utf8'
    );

    const store = new SvgCanvasFiles({ mode: 'project', projectRoot });
    const canvas = await store.create('通用资产画布');

    // Companion .spec.json is automatically loaded on importProjectSvg
    const imported = await store.importProjectSvg(canvas.id, {
      assetPath: 'assets/examples/device.svg',
    });
    expect(imported.node.spec?.source).toBe('explicit');
    expect(imported.node.spec?.controls.map((c) => c.id)).toEqual([
      'tier',
      'offset',
      'accent',
      'auto-fire',
    ]);
    expect(imported.node.capabilities).toMatchObject({
      kind: 'interactive',
      hasControls: true,
      controlCount: 4,
    });

    const inline1 = await store.readArtboardInline(canvas.id, imported.node.id);
    expect(inline1.spec?.title).toBe('组件验收');

    // Clearing explicit spec with null falls back to inferred pivot-sway preset
    const cleared = await store.updateArtboardSvg(canvas.id, imported.node.id, { spec: null });
    expect(cleared.node.spec?.source).toBe('auto');
    expect(cleared.node.spec?.controls.map((c) => c.id)).toEqual([
      'panel',
      'theme-alt',
      'accent-glow',
    ]);
    const inline2 = await store.readArtboardInline(canvas.id, imported.node.id);
    expect(inline2.etag).not.toBe(inline1.etag);
  });

  test('sanitizeAndScopeSvg strips unsafe tags/handlers and scopes IDs with data-orig-id', () => {
    const dirty =
      '<svg viewBox="0 0 100 100" onload="alert(1)"><script>evil()</script><defs><linearGradient id="eye"/></defs><g id="near-eye"><path id="near-white" fill="url(#eye)"/><use href="#near-white"/></g></svg>';
    const scoped = sanitizeAndScopeSvg(dirty, 'node1234abcd');
    expect(scoped).not.toMatch(/<script/i);
    expect(scoped).not.toMatch(/onload=/i);
    expect(scoped).toMatch(
      /<path(?=[^>]*\bid="ab_node1234abcd_near-white")(?=[^>]*\bdata-orig-id="near-white")[^>]*>/
    );
    expect(scoped).toContain('fill="url(#ab_node1234abcd_eye)"');
    expect(scoped).toContain('href="#ab_node1234abcd_near-white"');
  });

  test('inspectSvgContent rejects non-SVG and XML ENTITY declarations', () => {
    expect(() => inspectSvgContent('<div>not svg</div>')).toThrow(/有效/);
    expect(() =>
      inspectSvgContent('<!DOCTYPE svg [<!ENTITY xxe "bad">]><svg viewBox="0 0 10 10"></svg>')
    ).toThrow(/实体/);
  });

  test('project mode supports import, in-place update, inline read and delivery to assets/svg/', async () => {
    const projectRoot = makeTempDir('svg-editor-project-');
    dirs.push(projectRoot);
    fs.mkdirSync(path.join(projectRoot, 'assets', 'example'), { recursive: true });
    fs.writeFileSync(path.join(projectRoot, 'assets', 'example', 'pocket.svg'), SAMPLE_SVG, 'utf8');

    const store = new SvgCanvasFiles({ mode: 'project', projectRoot });
    const projectSvgs = await store.listProjectSvgs();
    expect(projectSvgs.map((item) => item.path)).toEqual(['assets/example/pocket.svg']);

    const created = await store.create('测试画布');
    const imported = await store.importProjectSvg(created.id, {
      assetPath: 'assets/example/pocket.svg',
    });
    expect(imported.node.sourceAssetPath).toBe('assets/example/pocket.svg');
    expect(imported.node.capabilities?.kind).toBe('layered');

    const inline = await store.readArtboardInline(created.id, imported.node.id);
    expect(inline.svg).toContain('data-orig-id="pocket-body"');

    const updated = await store.updateArtboardSvg(created.id, imported.node.id, {
      content: FACE_SVG,
      title: 'example-face',
    });
    expect(updated.document.revision).toBe(imported.document.revision + 1);
    expect(updated.node.title).toBe('example-face');
    expect(updated.node.capabilities?.kind).toBe('interactive');

    await expect(
      store.save(created.id, { revision: 1, nodes: updated.document.nodes })
    ).rejects.toMatchObject({ code: 'REVISION_CONFLICT', status: 409 });

    const delivered = await store.deliverArtboard(created.id, imported.node.id);
    expect(delivered.assetPath).toBe('assets/svg/example-face.svg');
    expect((await store.get(created.id)).nodes[0].lastActivity).toEqual({
      kind: 'deliver',
      label: '已交付 · assets/svg/example-face.svg',
      detail: 'assets/svg/example-face.svg',
      status: 'done',
      revision: delivered.document.revision,
      at: delivered.document.updatedAt,
    });
    expect(
      fs.readFileSync(path.join(projectRoot, 'assets', 'svg', 'example-face.svg'), 'utf8')
    ).toBe(FACE_SVG);

    await expect(store.deliverArtboard(created.id, imported.node.id)).rejects.toMatchObject({
      code: 'TARGET_EXISTS',
      status: 409,
    });
  });

  test('project mode refuses writes when .maker is not ignored by Git', async () => {
    const repo = makeTempDir('svg-editor-git-');
    dirs.push(repo);
    execFileSync('git', ['init'], { cwd: repo, stdio: 'ignore' });

    const store = new SvgCanvasFiles({ mode: 'project', projectRoot: repo });
    await expect(store.create('被拦截画布')).rejects.toMatchObject({
      code: 'GITIGNORE_REQUIRED',
      status: 409,
    });

    fs.writeFileSync(path.join(repo, '.gitignore'), '.maker/\n', 'utf8');
    const created = await store.create('允许画布');
    expect(created.title).toBe('允许画布');
  });

  test('standalone mode persists canvases and imported SVG content under baseDir', async () => {
    const baseDir = makeTempDir('svg-editor-standalone-');
    dirs.push(baseDir);
    const store = new SvgCanvasFiles({ mode: 'standalone', baseDir });
    const canvas = await store.create('本地画布');
    const imported = await store.importSvgContent(canvas.id, {
      filename: 'badge.svg',
      content: SAMPLE_SVG,
    });
    expect(imported.node.title).toBe('badge');
    expect(imported.node.svgPath).toBe(`${canvas.id}/svgs/${imported.node.id}.svg`);
    const read = await store.readArtboardSvg(canvas.id, imported.node.id);
    expect(read.content.toString('utf8')).toBe(SAMPLE_SVG);
    expect(await store.listProjectSvgs()).toEqual([]);
  });

  test('assembly composes multiple SVG parts, merges controls, and auto-syncs on source update', async () => {
    const baseDir = makeTempDir('svg-editor-assembly-');
    dirs.push(baseDir);
    const store = new SvgCanvasFiles({ mode: 'standalone', baseDir });
    const canvas = await store.create('装配测试画布');

    const body = await store.importSvgContent(canvas.id, {
      title: 'pocket',
      content: SAMPLE_SVG,
    });
    const face = await store.importSvgContent(canvas.id, {
      title: 'face',
      content: FACE_SVG,
    });

    const composed = await store.createAssemblyArtboard(canvas.id, {
      title: '完整组合',
      width: 320,
      height: 360,
      parts: [
        { id: 'body', label: '服饰', sourceNodeId: body.node.id, x: 120, y: 200, scale: 2 },
        { id: 'face', label: '脸部', sourceNodeId: face.node.id, x: 110, y: 60 },
      ],
    });

    expect(composed.node.capabilities).toMatchObject({
      kind: 'assembly',
      partCount: 2,
      hasControls: false,
      hasAutoControls: true,
    });
    expect(composed.node.lastActivity).toMatchObject({
      kind: 'compose',
      label: '已更新组合装配',
      status: 'done',
      revision: composed.document.revision,
    });
    expect(composed.node.assembly?.parts).toHaveLength(2);
    expect(composed.node.spec?.controls.map((c) => c.id)).toEqual(
      expect.arrayContaining(['expression', 'blink', 'auto-blink'])
    );
    expect(composed.node.layers?.map((l) => l.id)).toEqual(
      expect.arrayContaining(['part_body', 'pocket-body', 'part_face', 'mouth-default'])
    );

    const inlineBefore = await store.readArtboardInline(canvas.id, composed.node.id);
    expect(inlineBefore.svg).toContain('data-orig-id="mouth-default"');
    expect(inlineBefore.svg).not.toMatch(/data-orig-id="[^"]*"[^>]*data-orig-id=/);

    // Updating a source part automatically re-composes the dependent assembly
    const updatedFaceSvg = FACE_SVG.replace('Q50 80 60 75', 'Q50 88 60 75');
    const afterUpdate = await store.updateArtboardSvg(canvas.id, face.node.id, {
      content: updatedFaceSvg,
    });
    const syncedAssembly = afterUpdate.document.nodes.find((n) => n.id === composed.node.id);
    expect(syncedAssembly?.contentHash).not.toBe(composed.node.contentHash);
    const composedSvgText = (
      await store.readArtboardSvg(canvas.id, composed.node.id)
    ).content.toString('utf8');
    expect(composedSvgText).toContain('Q50 88 60 75');
  });

  test.each([
    { prefix: 'svg', selfClosing: false },
    { prefix: 's', selfClosing: true },
    { prefix: '图.shape', selfClosing: false },
  ])(
    'assembly sizes a $prefix-prefixed SVG root and preserves its namespace',
    async ({ prefix, selfClosing }) => {
      const baseDir = makeTempDir('svg-editor-qualified-assembly-');
      dirs.push(baseDir);
      const store = new SvgCanvasFiles({ mode: 'standalone', baseDir });
      const canvas = await store.create();
      const name = prefix + ':svg';
      const ns = 'http://www.w3.org/2000/svg';
      const label = `data-label='keep x="17" and width="13" >'`;
      const child = '<svg x="3" y="4" width="9" height="8"/>';
      const content =
        '<?xml version="1.0"?>\n<!-- source part -->\n' +
        `<${name} xmlns:${prefix}="${ns}" xmlns="${ns}" ${label} viewBox="2 4 30 40" ` +
        `preserveAspectRatio="none" x="11" y="12" width="300" height="400" overflow="hidden"` +
        (selfClosing ? ' />' : `>${child}</${name}>`);
      const source = await store.createSvgArtboard(canvas.id, { content });
      const assembly = await store.createAssemblyArtboard(canvas.id, {
        width: 192,
        height: 144,
        parts: [{ id: 'part', sourceNodeId: source.node.id, x: 0, y: 0 }],
      });
      const composed = (await store.readArtboardSvg(canvas.id, assembly.node.id)).content.toString(
        'utf8'
      );

      expect(composed).toContain('viewBox="0 0 192 144" width="192" height="144"');
      expect(composed.replace(' data-raw-layer-path="0"', '')).toContain(
        `<${name} xmlns:${prefix}="${ns}" xmlns="${ns}" ${label} viewBox="2 4 30 40" ` +
          'preserveAspectRatio="none" x="0" y="0" width="30" height="40" overflow="visible"' +
          (selfClosing ? '/>' : `>${child}</${name}>`)
      );
    }
  );

  test('canvas preserves annotation geometry and arrow styles through save and bundle import', async () => {
    const baseDir = makeTempDir('svg-editor-items-');
    dirs.push(baseDir);
    const store = new SvgCanvasFiles({ mode: 'standalone', baseDir });
    const canvas = await store.create('批注测试画布');

    const saved = await store.save(canvas.id, {
      revision: canvas.revision,
      nodes: [],
      items: [
        {
          id: 'frame_1',
          type: 'frame',
          title: '角色区',
          x: 0,
          y: 0,
          width: 400,
          height: 300,
          color: '#5aacfe',
        },
        {
          id: 'txt_1',
          type: 'text',
          x: 20,
          y: 20,
          width: 160,
          height: 36,
          text: '标题',
          fontSize: 22,
        },
        {
          id: 'note_1',
          type: 'note',
          x: 50,
          y: 80,
          width: 200,
          height: 140,
          text: '眼睛高光加强',
          color: '#fef08a',
        },
        {
          id: 'pen_1',
          type: 'pen',
          x: 100,
          y: 100,
          width: 80,
          height: 40,
          points: [
            [0, 0],
            [40, 20],
            [80, 10],
          ],
          color: '#f0756e',
          strokeWidth: 4,
        },
        {
          id: 'arrow_1',
          type: 'arrow',
          x: 10,
          y: 10,
          width: 120,
          height: 60,
          from: [10, 50],
          to: [110, 10],
          color: '#f0756e',
        },
        {
          id: 'styled_arrow',
          type: 'arrow',
          x: 10,
          y: 10,
          width: 120,
          height: 60,
          from: [10, 50],
          to: [110, 10],
          style: 'double',
        },
        {
          id: 'rect_1',
          type: 'rectangle',
          x: 18,
          y: 31,
          width: 32,
          height: 45,
          strokeWidth: 4,
        },
        {
          id: 'stamp_1',
          type: 'stamp',
          x: 220,
          y: 40,
          width: 116,
          height: 44,
          stampId: 'revise',
          label: '✕ 返修',
          color: '#f0756e',
          rotation: -4,
        },
      ],
    });

    expect(saved.items).toHaveLength(8);
    const reloaded = await store.get(canvas.id);
    expect(reloaded.items?.map((i) => i.type)).toEqual([
      'frame',
      'text',
      'note',
      'pen',
      'arrow',
      'arrow',
      'rectangle',
      'stamp',
    ]);
    expect(reloaded.items?.find((item) => item.id === 'arrow_1')).not.toHaveProperty('style');
    expect(reloaded.items?.find((item) => item.id === 'styled_arrow')).toHaveProperty(
      'style',
      'double'
    );
    const bundle = await store.exportCanvasBundle(canvas.id);
    const imported = await store.importCanvasBundle(JSON.parse(JSON.stringify(bundle)));
    expect(imported.items).toEqual(reloaded.items);
  });

  test('supports assembly part groups, blend modes, artboard duplication, canvas groups and reference images', async () => {
    const baseDir = makeTempDir('svg-editor-groups-img-');
    dirs.push(baseDir);
    const store = new SvgCanvasFiles({ mode: 'standalone', baseDir });
    const canvas = await store.create('分组与图片测试');

    const body = await store.importSvgContent(canvas.id, {
      title: 'pocket',
      content: SAMPLE_SVG,
    });
    const face = await store.importSvgContent(canvas.id, {
      title: 'face',
      content: FACE_SVG,
    });

    // 1. Assembly with part group, opacity, blendMode and lock
    const asm = await store.createAssemblyArtboard(canvas.id, {
      title: '分组装配',
      width: 300,
      height: 300,
      groups: [{ id: 'head', name: '头部组', x: 10, y: -4, opacity: 0.9, blendMode: 'multiply' }],
      parts: [
        { id: 'body', sourceNodeId: body.node.id, x: 20, y: 120 },
        {
          id: 'face',
          sourceNodeId: face.node.id,
          groupId: 'head',
          x: 40,
          y: 20,
          opacity: 0.85,
          blendMode: 'screen',
          locked: true,
        },
      ],
    });
    expect(asm.node.assembly?.groups).toHaveLength(1);
    expect(asm.node.assembly?.parts[1].groupId).toBe('head');
    expect(asm.node.assembly?.parts[1].locked).toBe(true);
    const asmSvg = (await store.readArtboardSvg(canvas.id, asm.node.id)).content.toString('utf8');
    expect(asmSvg).toContain('id="grp_head"');
    expect(asmSvg).toContain('mix-blend-mode:multiply');
    expect(asmSvg).toContain('mix-blend-mode:screen');

    // 2. Duplicate SVG artboard (deep copy with new UUID & independent svg file)
    const dup = await store.duplicateArtboard(canvas.id, asm.node.id, { x: 400, y: 80 });
    expect(dup.node.id).not.toBe(asm.node.id);
    expect(dup.node.title).toContain('副本');
    expect(dup.node.assembly?.groups?.[0].id).toBe('head');

    // 3. Save & read reference PNG image + persist image item and canvas group
    const tinyPngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const savedImg = await store.saveCanvasImage(canvas.id, {
      dataBase64: `data:image/png;base64,${tinyPngBase64}`,
      mimeType: 'image/png',
      name: 'ref.png',
    });
    expect(savedImg.imagePath).toMatch(/^img_.*\.png$/);
    const readImg = await store.readCanvasImage(canvas.id, savedImg.imagePath);
    expect(readImg.mimeType).toBe('image/png');
    expect(readImg.content.length).toBeGreaterThan(20);

    const latest = await store.get(canvas.id);
    const withGroupAndImg = await store.save(canvas.id, {
      revision: latest.revision,
      groups: [{ id: 'grp_main', name: '角色对比组' }],
      nodes: latest.nodes.map((n) =>
        n.id === body.node.id || n.id === face.node.id ? { ...n, groupId: 'grp_main' } : n
      ),
      items: [
        {
          id: 'img_item_1',
          type: 'image',
          imagePath: savedImg.imagePath,
          name: 'ref.png',
          x: 10,
          y: 10,
          width: 240,
          height: 240,
          naturalWidth: 480,
          naturalHeight: 480,
          opacity: 0.7,
          groupId: 'grp_main',
        },
      ],
    });
    expect(withGroupAndImg.groups).toHaveLength(1);
    expect(withGroupAndImg.nodes.filter((n) => n.groupId === 'grp_main')).toHaveLength(2);
    expect(withGroupAndImg.items?.[0].type).toBe('image');
    expect(withGroupAndImg.items?.[0].groupId).toBe('grp_main');
  });

  test('migrates legacy stage bindings and persists generic stage state', async () => {
    const baseDir = makeTempDir('svg-stage-');
    dirs.push(baseDir);
    const store = new SvgCanvasFiles({ mode: 'standalone', baseDir });
    const canvas = await store.create();
    const { document, node } = await store.importSvgContent(canvas.id, { content: SAMPLE_SVG });
    await store.save(canvas.id, {
      revision: document.revision,
      nodes: document.nodes,
      items: [
        {
          id: 'legacy_stage',
          type: 'sandbox',
          x: 10,
          y: 20,
          width: 500,
          height: 320,
          spec: {
            sceneType: 'character-review',
            background: 'grid-dark',
            pluginId: 'review',
            pluginState: { overlay: true, scale: 2 },
            autoPlay: false,
            actor: { actorNodeId: node.id },
            boundNodeIds: [node.id.toUpperCase(), node.id, 'Legacy_Key', 'legacy_key'],
          },
        },
      ],
    });
    const saved = await store.get(canvas.id);
    expect(saved.items?.[0]).toMatchObject({
      type: 'sandbox',
      spec: {
        sceneType: 'plugin-iframe',
        background: 'studio-dark',
        boundNodeIds: [node.id, 'Legacy_Key', 'legacy_key'],
        pluginState: { overlay: true, scale: 2 },
        autoPlay: false,
      },
    });
    expect(saved.items?.[0]).not.toHaveProperty('spec.actor');
    expect(
      JSON.parse(fs.readFileSync(path.join(baseDir, canvas.id + '.json'), 'utf8'))
    ).toMatchObject({
      items: [{ spec: { boundNodeIds: [node.id, 'Legacy_Key', 'legacy_key'] } }],
    });
  });

  test('validates inline timeline-only and action specs and isolates keyframe names', () => {
    const meta =
      '{"schema":1,"timeline":{"durationMs":800,"segments":[{"id":"pose","label":"Pose","startMs":100,"endMs":500}],"defaultSegmentId":"pose"},"controls":[]}';
    const source =
      '<svg viewBox="0 0 100 100"><metadata type="application/maker-svg-spec+json"><![CDATA[' +
      meta +
      ']]></metadata><metadata id="license">CC0</metadata>' +
      '<style>@keyframes drift{to{opacity:.2}} #arm{animation:300ms drift linear}</style>' +
      '<g id="arm" data-pivot="10,20" style="animation-name:drift"><animateMotion dur="1s"/></g></svg>';
    expect(extractInlineSvgSpec(source)).toMatchObject({
      source: 'inline',
      controls: [],
      timeline: { defaultSegmentId: 'pose' },
    });
    const info = inspectSvgContent(source);
    expect(info.capabilities).toMatchObject({
      hasAnimation: true,
      animationCount: 2,
      specOrigin: 'inline',
    });
    expect(info.qa.status).toBe('pass');
    expect(info.layers[0].pivot).toEqual([10, 20]);
    const scoped = sanitizeAndScopeSvg(source, 'scope-one');
    expect(scoped).toContain('@keyframes ab_scopeone_drift');
    expect(scoped).toContain('#ab_scopeone_arm{animation:300ms ab_scopeone_drift');
    expect(scoped).toContain('animation-name:ab_scopeone_drift');
    expect(scoped).not.toContain('application/maker-svg-spec');
    expect(scoped).toContain('<metadata id="ab_scopeone_license"');
    expect(sanitizeAndScopeSvg(source, 'scope-two')).toContain('@keyframes ab_scopetwo_drift');
    const action = {
      id: 'play',
      label: 'Play',
      type: 'action',
      targetSegmentId: 'pose',
      pulseMs: 100,
    };
    expect(validateSvgAssetSpec({ ...JSON.parse(meta), controls: [action] }).controls).toEqual([
      action,
    ]);
    expect(() => validateSvgAssetSpec({ controls: [action] })).toThrow(/片段/);
    expect(() =>
      extractInlineSvgSpec('<svg><metadata id="maker-spec">broken</metadata></svg>')
    ).toThrow(/JSON/);
    expect(validateSvgAssetSpec({ source: 'preset', controls: [] }).source).toBe('auto');
  });

  test('reports all five QA warnings and distinguishes author controls from auto controls', () => {
    const hidden = '<g id="secret" display="none"><path d="M 0 0"/></g>';
    const source =
      '<svg viewBox="0 0 100 100"><style><![CDATA[@property --angle{syntax:"<number>";inherits:false;initial-value:0} #arm:has(path){opacity:.5}]]></style>' +
      '<defs><filter><feGaussianBlur stdDeviation="4"/></filter></defs><g id="arm" data-pivot="10,20">' +
      '<animateTransform attributeName="transform" type="rotate" dur="1s"/><path id="part" data-pivot="12,23" d="M' +
      ' 1 0'.repeat(4001) +
      '"/></g>' +
      hidden +
      '</svg>';
    const auto = inspectSvgContent(source);
    expect(auto.capabilities).toMatchObject({
      specOrigin: 'auto',
      hasControls: false,
      hasAutoControls: true,
      hiddenLayerCount: 1,
    });
    expect(auto.spec?.controls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'arm',
          type: 'slider',
          group: '关节与动件拨动',
          min: -45,
          max: 45,
          step: 1,
          unit: '°',
          defaultValue: 0,
          presets: [-30, -15, 0, 15, 30],
          bindings: [{ kind: 'transform', targetIds: ['arm'], rotate: [-45, 45], pivot: [10, 20] }],
        }),
        expect.objectContaining({ id: 'part', type: 'slider' }),
        expect.objectContaining({ id: 'pivot-sway', type: 'toggle' }),
        expect.objectContaining({ id: 'secret', group: '隐藏层快切', type: 'toggle' }),
      ])
    );
    const codes = auto.qa.issues.map((issue) => issue.code);
    expect(codes).toEqual(
      expect.arrayContaining([
        'MAIN_THREAD_CSS_ANIMATION',
        'HEAVY_SVG_EFFECT',
        'SUSPECTED_AUTO_TRACE',
        'UNREACHABLE_HIDDEN_LAYER',
        'ANIMATED_SVG_NO_TIMELINE',
      ])
    );
    const spec = validateSvgAssetSpec({
      timeline: { segments: [{ id: 'play', label: 'Play', startMs: 0, endMs: 1000 }] },
      controls: [
        {
          id: 'secret',
          label: 'Reveal',
          type: 'toggle',
          bindings: [{ kind: 'visibility', targetIds: ['secret'] }],
        },
      ],
    });
    const checked = inspectSvgContent(source, spec);
    expect(checked.capabilities).toMatchObject({
      specOrigin: 'explicit',
      hasControls: true,
      hasAutoControls: false,
    });
    expect(checked.qa.issues.map((issue) => issue.code)).toEqual([
      'MAIN_THREAD_CSS_ANIMATION',
      'HEAVY_SVG_EFFECT',
      'SUSPECTED_AUTO_TRACE',
    ]);
    expect(
      inspectSvgContent('<svg viewBox="0 0 100 100"><g id="one" data-pivot="1,2"/></svg>').spec
        ?.controls
    ).toHaveLength(1);
  });

  test('serializes overlapping writes, leaves ordinary removals available to undo and supports permanent delete', async () => {
    const baseDir = makeTempDir('svg-concurrent-');
    dirs.push(baseDir);
    const one = new SvgCanvasFiles({ mode: 'standalone', baseDir });
    const two = new SvgCanvasFiles({ mode: 'standalone', baseDir });
    const doc = await one.create();
    const imports = await Promise.all([
      one.importSvgContent(doc.id, { content: SAMPLE_SVG }),
      two.importSvgContent(doc.id, { content: SAMPLE_SVG }),
    ]);
    expect(imports.map((entry) => entry.document.revision).sort()).toEqual([2, 3]);
    const before = await one.get(doc.id);
    const lock = path.join(baseDir, doc.id + '.lock');
    fs.writeFileSync(lock, String(process.pid));
    let unlocked: NodeJS.Timeout | undefined;
    try {
      unlocked = setTimeout(() => fs.unlinkSync(lock), 80);
      await two.saveCamera(doc.id, { left: 12, top: 34, scale: 2 });
    } finally {
      if (unlocked) clearTimeout(unlocked);
      fs.rmSync(lock, { force: true });
    }
    const node = before.nodes[0];
    const removed = await two.save(doc.id, {
      revision: before.revision,
      nodes: before.nodes.slice(1),
    });
    expect(removed.camera).toEqual({ left: 12, top: 34, scale: 2 });
    expect(two.activeCanvasId()).toBe(doc.id);
    expect(fs.existsSync(path.join(baseDir, node.svgPath))).toBe(true);
    expect(Object.keys((await two.exportCanvasBundle(doc.id)).svgs)).not.toContain(node.id);
    const undone = await two.save(doc.id, { revision: removed.revision, nodes: before.nodes });
    await expect(one.deleteArtboard(doc.id, node.id, removed.revision)).rejects.toMatchObject({
      code: 'REVISION_CONFLICT',
    });
    await one.deleteArtboard(doc.id, node.id, undone.revision);
    expect(fs.existsSync(path.join(baseDir, node.svgPath))).toBe(false);
    expect(fs.existsSync(lock)).toBe(false);
  });

  test('CLI validates scope and canvas selection and explains source precedence, annotations, and images', async () => {
    const home = makeTempDir('svg-cli-');
    dirs.push(home);
    const previousHome = process.env.TAPTAP_MAKER_HOME;
    process.env.TAPTAP_MAKER_HOME = home;
    try {
      const opts = { standalone: true, json: true } as const;
      const file = path.join(home, 'asset.svg');
      const sidecar = path.join(home, 'asset.spec.json');
      fs.writeFileSync(
        file,
        '<svg viewBox="0 0 32 32"><metadata id="maker-spec">{"schema":1,"title":"Inline","controls":[]}</metadata><g id="arm" data-pivot="5,6"><circle cx="5" cy="6" r="4"/></g></svg>'
      );
      fs.writeFileSync(sidecar, JSON.stringify({ schema: 1, title: 'Companion', controls: [] }));
      expect(await cliCall('list', {})).toMatchObject({ code: 'MISSING_SCOPE' });
      expect(await cliCall('list', { standalone: true, target_dir: home })).toMatchObject({
        code: 'CONFLICTING_SCOPE',
      });
      const caps = await cliCall('capabilities', {});
      expect(caps.templates.segmentedAnimation.split('\n')).toHaveLength(10);
      expect(inspectSvgContent(caps.templates.segmentedAnimation).qa.status).toBe('pass');
      expect(await cliCall('validate', { file })).toMatchObject({
        spec: { title: 'Companion' },
        specSummary: { origin: 'explicit' },
      });
      expect(
        await cliCall('validate', { file, spec: '{"schema":1,"title":"Explicit","controls":[]}' })
      ).toMatchObject({ spec: { title: 'Explicit' } });
      expect(await cliCall('push', { ...opts, file })).toMatchObject({
        code: 'MISSING_CANVAS_ID',
        canvases: [],
      });
      const pushed = await cliCall('push', {
        ...opts,
        file,
        source: 'import',
        create_canvas: true,
        x: '10',
        y: '20',
      });
      expect(pushed).toMatchObject({
        ok: true,
        node: { spec: { title: 'Companion' }, lastActivity: { kind: 'import', status: 'done' } },
      });
      const id = pushed.canvasId as string;
      const nodeId = pushed.node.id as string;
      const store = new SvgCanvasFiles({
        mode: 'standalone',
        baseDir: path.join(home, 'svg-canvases'),
      });
      const doc = await store.get(id);
      await store.saveCamera(id, { left: 1, top: 2, scale: 2 });
      expect((await cliCall('inspect', opts)).canvas.id).toBe(id);
      await store.create('Other');
      expect(await cliCall('inspect', opts)).toMatchObject({
        code: 'MISSING_CANVAS_ID',
        activeCanvasId: id,
        canvases: [{}, {}],
      });
      expect(await cliCall('push', { ...opts, file, create_canvas: true })).toMatchObject({
        code: 'MISSING_CANVAS_ID',
        activeCanvasId: id,
      });
      await store.save(id, {
        revision: doc.revision,
        nodes: doc.nodes,
        items: [
          {
            id: 'note_a',
            type: 'note',
            x: 35,
            y: 30,
            width: 165,
            height: 60,
            text: 'Check outline',
          },
          {
            id: 'arrow_a',
            type: 'arrow',
            x: -300,
            y: 15,
            width: 345,
            height: 20,
            from: [0, 0],
            to: [345, 20],
            label: 'Tip',
          },
          {
            id: 'pen_a',
            type: 'pen',
            x: 100,
            y: 60,
            width: 10,
            height: 12,
            points: [
              [0, 0],
              [10, 12],
            ],
          },
          {
            id: 'far_note',
            type: 'note',
            x: 2500,
            y: 0,
            width: 165,
            height: 60,
            text: 'Unrelated',
          },
        ],
      });
      fs.writeFileSync(sidecar, '{"schema":1,"title":"New companion","controls":[]}');
      const target = { ...opts, canvas_id: id, node_id: nodeId };
      expect(
        await cliCall('update', { ...target, file, expected_revision: String(doc.revision) })
      ).toMatchObject({ ok: true, mergedFromRevision: doc.revision });
      fs.appendFileSync(file, '\n');
      const denied = await cliCall('update', { ...target, file });
      expect(denied).toMatchObject({
        code: 'REPAIR_BEGIN_REQUIRED',
        base_content_hash: pushed.node.contentHash,
        nextAction: { command: expect.stringContaining('--repair begin') },
      });
      const started = await captureCli(() =>
        runMakerCli([...denied.nextAction.args, '--summary', '补齐发丝摆动'])
      );
      expect(started).toMatchObject({
        ok: true,
        node: { id: nodeId, workStatus: 'repairing', repairTask: { summary: '补齐发丝摆动' } },
        nextAction: { command: expect.stringContaining('--repair complete') },
        failAction: { command: expect.stringContaining('--repair fail') },
        cancelAction: { command: expect.stringContaining('--repair cancel') },
        nextSteps: expect.arrayContaining([expect.stringContaining('--repair complete')]),
      });
      const updated = await captureCli(() =>
        runMakerCli(started.nextAction.args.map((arg: string) => (arg === 'PATH' ? file : arg)))
      );
      expect(updated).toMatchObject({
        node: {
          spec: { title: 'Companion' },
          lastActivity: {
            kind: 'repair',
            label: '返修完成 · 补齐发丝摆动',
            at: expect.any(String),
            revision: updated.revision,
          },
        },
        linkedAnnotations: [
          { itemId: 'note_a', summary: 'Check outline', targetNodeId: nodeId },
          { itemId: 'arrow_a', distancePx: 0, targetNodeId: nodeId },
          { itemId: 'pen_a', itemType: 'pen', summary: '画笔（2 点）' },
        ],
      });
      expect(await cliCall('update', { ...target, clear_spec: true })).toMatchObject({
        specSummary: { origin: 'inline' },
        node: { lastActivity: { kind: 'update_spec', label: '已更新验收参数' } },
      });
      const inspected = await cliCall('inspect', target);
      expect(inspected.canvas.items[2]).toMatchObject({
        pointCount: 2,
        bounds: { x: 100, y: 60, width: 10, height: 12 },
      });
      expect(inspected.canvas.items[2]).not.toHaveProperty('points');
      expect(
        (await cliCall('inspect', { ...target, raw_items: true })).canvas.items[2].points
      ).toHaveLength(2);
      const imageFile = path.join(home, 'reference.png');
      fs.writeFileSync(imageFile, PNG.sync.write(new PNG({ width: 36, height: 44 })));
      const image = await cliCall('image', { ...target, file: imageFile, name: 'Reference' }, [
        'add',
      ]);
      expect(image).toMatchObject({ ok: true, image: { naturalWidth: 36, naturalHeight: 44 } });
      expect(fs.existsSync(image.image.filePath)).toBe(true);
      expect(await cliCall('image', target, ['list'])).toMatchObject({
        images: [{ filePath: image.image.filePath, byteSize: image.image.byteSize }],
      });
      expect(await cliCall('delete', target)).toMatchObject({ ok: true, nodeId });
    } finally {
      if (previousHome === undefined) delete process.env.TAPTAP_MAKER_HOME;
      else process.env.TAPTAP_MAKER_HOME = previousHome;
    }
  });

  test('validates directed edges, preserves locks in bundles, and deletes incident edges', async () => {
    const baseDir = makeTempDir('svg-edges-');
    try {
      const store = new SvgCanvasFiles({ mode: 'standalone', baseDir });
      const root = await store.create();
      const { node, document } = await store.importSvgContent(root.id, { content: SAMPLE_SVG });
      const items = [
        {
          id: 'note_link',
          type: 'note',
          text: 'Review',
          x: 60,
          y: 60,
          width: 88,
          height: 42,
          locked: true,
        },
      ];
      const edge = {
        id: 'edge_a',
        fromId: node.id,
        toId: 'note_link',
        fromSide: 'left' as const,
        toSide: 'right' as const,
        label: '  Review outline  ',
      };
      const input = { revision: document.revision, nodes: [{ ...node, locked: true }], items };
      await expect(
        store.save(root.id, { ...input, edges: [{ ...edge, toId: node.id }] })
      ).rejects.toMatchObject({ code: 'SELF_EDGE_FORBIDDEN' });
      await expect(
        store.save(root.id, { ...input, edges: [{ ...edge, fromSide: 'center' as never }] })
      ).rejects.toMatchObject({ code: 'INVALID_EDGE' });
      await expect(
        store.save(root.id, { ...input, edges: Array(401).fill(edge) })
      ).rejects.toMatchObject({ code: 'STORAGE_LIMIT' });
      const saved = await store.save(root.id, {
        ...input,
        edges: [edge, { ...edge, id: 'edge_b' }, { ...edge, id: 'edge_c', toId: 'nonexistent' }],
      });
      expect(saved.edges).toEqual([{ ...edge, label: 'Review outline' }]);
      expect(saved.nodes[0].locked).toBe(true);
      expect(saved.items?.[0].locked).toBe(true);
      const copied = await store.importCanvasBundle(await store.exportCanvasBundle(root.id));
      expect(copied.id).not.toBe(root.id);
      expect(copied.edges).toEqual(saved.edges);
      expect(copied.nodes[0].locked).toBe(true);
      expect(copied.items?.[0].locked).toBe(true);
      await expect(
        store.updateArtboardSvg(root.id, node.id, { title: 'Edit' })
      ).rejects.toMatchObject({ code: 'ARTBOARD_LOCKED' });
      await expect(store.deleteArtboard(root.id, node.id)).rejects.toMatchObject({
        code: 'ARTBOARD_LOCKED',
      });
      const removed = await store.deleteArtboard(root.id, node.id, saved.revision, true);
      expect(removed.edges).toEqual([]);
    } finally {
      fs.rmSync(baseDir, { recursive: true, force: true });
    }
  });

  test('reports human selection without changing canvas revision or SSE and rejects stale cursors', async () => {
    const home = makeTempDir('svg-selection-');
    const previousHome = process.env.TAPTAP_MAKER_HOME;
    process.env.TAPTAP_MAKER_HOME = home;
    let stop: (() => void) | undefined;
    try {
      const store = new SvgCanvasFiles({
        mode: 'standalone',
        baseDir: path.join(home, 'svg-canvases'),
      });
      const canvas = await store.create();
      const a = await store.importSvgContent(canvas.id, {
        content: SAMPLE_SVG,
        x: 10,
        y: 10,
        width: 42,
        height: 42,
        title: 'First',
      });
      const b = await store.importSvgContent(canvas.id, {
        content: SAMPLE_SVG,
        x: 65,
        y: 60,
        width: 42,
        height: 42,
        title: 'Second',
      });
      const saved = await store.save(canvas.id, {
        revision: b.document.revision,
        nodes: b.document.nodes,
        items: [
          { id: 'frame_a', type: 'frame', title: 'Area', x: 0, y: 0, width: 120, height: 120 },
          { id: 'note_a', type: 'note', text: 'Inside', x: 5, y: 60, width: 45, height: 44 },
          { id: 'note_b', type: 'note', text: 'Outside', x: 500, y: 500, width: 45, height: 44 },
        ],
      });
      const onChange = jest.fn();
      stop = await store.watchCanvas(canvas.id, onChange, onChange);
      const viewport = { x: -20, y: 60, width: 410, height: 200 };
      const selection = await store.saveSelection(canvas.id, {
        selectedNodeIds: [a.node.id, a.node.id, 'stale'],
        selectedItemIds: ['note_a', 'deleted'],
        selectedFrameId: 'frame_a',
        selectedLayerId: 'shorts',
        viewport,
      });
      await store.saveCamera(canvas.id, { left: 0, top: 5, scale: 2 });
      await new Promise((resolve) => setTimeout(resolve, 80));
      expect(onChange).not.toHaveBeenCalled();
      expect((await store.get(canvas.id)).revision).toBe(saved.revision);
      expect(selection).toMatchObject({
        selectedNodeIds: [a.node.id],
        selectedItemIds: ['note_a'],
        selectedLayerId: 'shorts',
        viewport,
      });
      expect(await cliCall('selection', { standalone: true })).toMatchObject({
        canvasId: canvas.id,
        revision: saved.revision,
        selection,
        selectedNodes: [{ id: a.node.id }],
        selectedItems: [{ id: 'note_a' }],
        selectedFrame: { id: 'frame_a' },
      });
      const args = { standalone: true, canvas_id: canvas.id, frame_id: 'frame_a', limit: '1' };
      const first = await cliCall('inspect', args);
      expect(first).toMatchObject({
        ok: true,
        truncated: true,
        canvas: { nodes: [{ id: a.node.id }], items: [] },
      });
      const second = await cliCall('inspect', { ...args, cursor: first.nextCursor });
      expect(second).toMatchObject({ canvas: { nodes: [{ id: b.node.id }] } });
      expect(await cliCall('inspect', { ...args, cursor: second.nextCursor })).toMatchObject({
        truncated: false,
        nextCursor: null,
        canvas: { nodes: [], items: [{ id: 'note_a' }] },
      });
      expect(
        await cliCall('inspect', { ...args, region: '40,40,12,12', cursor: first.nextCursor })
      ).toMatchObject({ code: 'STALE_CURSOR', currentRevision: saved.revision });
      const linked = await cliCall('link', {
        ...args,
        from: 'note_a',
        to: a.node.id,
        from_side: 'top',
        label: 'Needs review',
      });
      expect(linked).toMatchObject({
        ok: true,
        edge: { fromId: 'note_a', toId: a.node.id, fromSide: 'top' },
      });
      const inspected = await cliCall('inspect', {
        standalone: true,
        canvas_id: canvas.id,
        node_id: a.node.id,
      });
      expect(inspected).toMatchObject({
        upstreamEdges: [{ peer: { id: 'note_a', kind: 'note', title: 'Inside' } }],
        downstreamEdges: [],
        deliveryReadiness: { mountedOnCanvas: true },
      });
      expect(await cliCall('inspect', { ...args, cursor: first.nextCursor })).toMatchObject({
        code: 'STALE_CURSOR',
        currentRevision: linked.revision,
      });
      expect(await cliCall('unlink', { ...args, edge_id: linked.edge.id })).toMatchObject({
        ok: true,
        edge: linked.edge,
      });
    } finally {
      stop?.();
      if (previousHome === undefined) delete process.env.TAPTAP_MAKER_HOME;
      else process.env.TAPTAP_MAKER_HOME = previousHome;
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  test('accepts V2 lock, edge, selection and layer patch payloads through HTTP routes', async () => {
    const home = makeTempDir('svg-v2-routes-');
    const previous = process.env.TAPTAP_MAKER_HOME;
    process.env.TAPTAP_MAKER_HOME = home;
    const server = http.createServer((request, response) => {
      void handleStandaloneSvgEditorRoute({
        request,
        response,
        method: request.method ?? '',
        pathname: new URL(request.url ?? '/', 'http://localhost').pathname,
      })
        .then((handled) => {
          if (!handled) response.writeHead(404).end();
        })
        .catch(() => {
          response.writeHead(500).end();
        });
    });
    try {
      const store = new SvgCanvasFiles({
        mode: 'standalone',
        baseDir: path.join(home, 'svg-canvases'),
      });
      const canvas = await store.create();
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const address = server.address();
      if (!address || typeof address === 'string')
        throw new Error('Expected HTTP loopback listener');
      const root = 'http://127.0.0.1:' + address.port + '/api/svg-editor/canvases/' + canvas.id;
      const call = (route: string, method: string, body?: unknown) =>
        fetch(root + route, {
          method,
          ...(body
            ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
            : {}),
        });
      const imported = await call('/import', 'POST', { content: SAMPLE_SVG });
      expect(imported.status).toBe(201);
      const { node, canvas: document } = await imported.json();
      expect(node.lastActivity).toMatchObject({
        kind: 'import',
        status: 'done',
        revision: document.revision,
        at: document.updatedAt,
      });
      const edge = { id: 'edge-1', fromId: node.id, toId: 'note_1' };
      const items = [
        {
          id: 'note_1',
          type: 'note',
          text: 'Review',
          x: 1,
          y: 1,
          width: 100,
          height: 70,
          locked: true,
        },
      ];
      const result = await (
        await call('', 'PUT', {
          revision: document.revision,
          nodes: [{ ...node, locked: true }],
          items,
          edges: [edge],
        })
      ).json();
      expect(result).toMatchObject({
        canvas: { edges: [edge], nodes: [{ locked: true }], items: [{ locked: true }] },
      });
      const selection = await (
        await call('/selection', 'POST', { selectedNodeIds: [node.id] })
      ).json();
      expect(selection).toMatchObject({ ok: true, selection: { selectedNodeIds: [node.id] } });
      expect(await (await call('/selection', 'GET')).json()).toEqual({
        selection: selection.selection,
      });
      const board = '/artboards/' + node.id;
      const locked = await call(board + '/layers/shorts', 'PATCH', { label: 'Updated' });
      expect(locked.status).toBe(409);
      expect(await locked.json()).toMatchObject({ code: 'ARTBOARD_LOCKED', nodeId: node.id });
      const patched = await (
        await call(board + '/layers/shorts', 'PATCH', {
          label: 'Updated',
          summary: '改短裤标签',
          force: true,
          expectedRevision: result.canvas.revision,
        })
      ).json();
      expect(patched).toMatchObject({
        node: {
          lastActivity: { kind: 'patch_layer', label: '改短裤标签', status: 'done' },
          layers: expect.arrayContaining([
            expect.objectContaining({ id: 'shorts', label: 'Updated' }),
          ]),
        },
      });
      const reviewId = 'timeline_http';
      const stamp = {
        id: reviewId,
        type: 'stamp',
        stampId: 'revise',
        label: '返修',
        x: 0,
        y: 0,
        width: 80,
        height: 30,
        review: {
          targetNodeId: node.id,
          mode: 'in-place',
          status: 'open',
          round: 1,
          timelineTarget: {
            trackIds: ['', 1, 'bad id', ...Array.from({ length: 38 }, (_, i) => 'track_' + i)],
            atMs: -10,
            rangeMs: [200, -4],
            segmentId: 'S'.repeat(90),
            intent: ' \u0000' + '调'.repeat(250),
          },
        },
      };
      const opened = await call('', 'PUT', {
        revision: patched.canvas.revision,
        nodes: [{ ...patched.node, locked: false }],
        items: [
          ...patched.canvas.items,
          stamp,
          {
            ...stamp,
            id: 'empty_timeline',
            review: { ...stamp.review, timelineTarget: { trackIds: [' ', null] } },
          },
        ],
        edges: patched.canvas.edges,
      });
      expect(opened.status).toBe(200);
      const before = await store.inspectNodeSnapshot(canvas.id, node.id);
      const reviewStamp = before.document.items?.find((item) => item.id === reviewId);
      expect(reviewStamp?.type === 'stamp' && reviewStamp.review?.timelineTarget).toEqual({
        trackIds: Array.from({ length: 32 }, (_, i) => 'track_' + i),
        segmentId: 'S'.repeat(64),
        intent: '调'.repeat(240),
      });
      expect(
        before.document.items?.find((item) => item.id === 'empty_timeline')
      ).not.toHaveProperty('review.timelineTarget');
      const spec = {
        schema: 1,
        controls: [],
        timeline: {
          durationMs: 100,
          tracks: [
            {
              id: 'track_0',
              kind: 'appearance',
              property: 'opacity',
              targetId: 'shorts',
              keys: [
                { atMs: 0, value: 1 },
                { atMs: 100, value: 0.8 },
              ],
            },
          ],
        },
      };
      const withoutRevision = await call(board, 'PUT', { spec, reviewId });
      expect(withoutRevision.status).toBe(400);
      expect(await withoutRevision.json()).toMatchObject({ code: 'EXPECTED_REVISION_REQUIRED' });
      const update = {
        expectedRevision: before.document.revision,
        spec,
        reviewId,
        summary: '微调轨道',
      };
      const sideUpdate = await call(board, 'PUT', {
        ...update,
        freezeBase: false,
        coverTimeMs: 20,
      });
      expect(sideUpdate.status).toBe(400);
      expect(await sideUpdate.json()).toMatchObject({ code: 'TIMELINE_REVIEW_SPEC_ONLY' });
      const reply = await call(board, 'PUT', update);
      expect(reply.status).toBe(200);
      const after = await reply.json();
      expect(after.canvas.items).toContainEqual(
        expect.objectContaining({
          id: reviewId,
          review: expect.objectContaining({
            status: 'revised',
            resolutionSummary: '微调轨道',
            revisedAtRevision: before.document.revision + 1,
          }),
        })
      );
      expect(
        (await store.inspectNodeSnapshot(canvas.id, node.id)).content.equals(before.content)
      ).toBe(true);
      const provider = jest.spyOn(visionSettings, 'generationProvider').mockReturnValue({
        source: 'custom',
        profile: {
          id: 'fixture',
          name: 'Fixture',
          model: 'fixture-image',
          baseUrl: 'https://example.invalid/v1',
          apiKey: 'fixture-secret',
        },
      });
      const paid = jest.spyOn(customImage, 'generateCustomImage');
      try {
        const providers = await call('/image-providers', 'GET');
        expect(providers.status).toBe(200);
        const channels = await providers.json();
        expect(channels).toMatchObject({
          maker: { available: false },
          custom: { available: true, models: [{ id: 'fixture-image' }] },
          mcp: { available: true },
        });
        expect(JSON.stringify(channels)).not.toContain('fixture-secret');
        const unconfirmed = await call('/images/generate', 'POST', {
          provider: 'custom',
          prompt: 'Fixture art',
          confirmed: 'true',
        });
        expect(unconfirmed.status).toBe(400);
        expect(await unconfirmed.json()).toMatchObject({ code: 'CONFIRMATION_REQUIRED' });
        expect(paid).not.toHaveBeenCalled();

        const bytes = PNG.sync.write(new PNG({ width: 2, height: 3 }));
        paid.mockImplementationOnce(async () => {
          expect((await store.get(canvas.id)).items).toContainEqual(
            expect.objectContaining({ type: 'image', status: 'generating', imagePath: '' })
          );
          return { bytes };
        });
        const generated = await call('/images/generate', 'POST', {
          provider: 'custom',
          prompt: 'Fixture art',
          confirmed: true,
        });
        expect(generated.status).toBe(200);
        const completedJob = await generated.json();
        expect(completedJob).toMatchObject({
          remoteStatus: 'succeeded',
          item: { status: 'ready', naturalWidth: 2, naturalHeight: 3 },
        });
        paid.mockRejectedValueOnce(new Error('simulated timeout'));
        const interrupted = await call('/images/generate', 'POST', {
          provider: 'custom',
          prompt: 'Fixture art',
          confirmed: true,
        });
        expect(interrupted.status).toBe(200);
        expect(await interrupted.json()).toMatchObject({
          remoteStatus: 'unknown',
          item: { status: 'failed', imagePath: '', generation: { executionState: 'unknown' } },
        });
        expect(paid).toHaveBeenCalledTimes(2);

        const slot = await call('/images/reserve', 'POST', {
          provider: 'mcp',
          name: 'External job',
        });
        expect(slot.status).toBe(201);
        const { item: external } = await slot.json();
        const payload = await call('/images/' + external.id + '/complete', 'POST', {
          attemptId: external.generation.attemptId,
          dataBase64: bytes.toString('base64'),
          mimeType: 'image/png',
        });
        expect(payload.status).toBe(200);
        expect(await payload.json()).toMatchObject({ item: { id: external.id, status: 'ready' } });
      } finally {
        paid.mockRestore();
        provider.mockRestore();
      }
      expect((await call(board, 'PUT', { locked: true })).status).toBe(200);
      expect((await call(board, 'DELETE')).status).toBe(409);
      const deleted = await (await call(board + '?force=true', 'DELETE')).json();
      expect(deleted).toMatchObject({ canvas: { edges: [], nodes: [] } });
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      if (previous === undefined) delete process.env.TAPTAP_MAKER_HOME;
      else process.env.TAPTAP_MAKER_HOME = previous;
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  test('computes path extrema and groups translated and scaled geometry, warning about displaced pivots', () => {
    const svg =
      '<svg viewBox="0 0 300 200"><g id="panel" transform="translate(20 10)" data-pivot="120 120">' +
      '<rect id="shape" transform="scale(2 3)" x="1" y="2" width="10" height="4"/>' +
      '<path id="curves" d="M0 0 C0 20 10 20 10 0 s10 -20 10 0 Q30 20 40 0 t20 0"/>' +
      '<path id="arc" d="M0 0 A10 5 0 0 1 20 0 h5 v5 l-5 0z"/>' +
      '<circle id="circle" cx="12" cy="8" r="2"/><ellipse id="ellipse" cx="11" cy="10" rx="3" ry="4"/>' +
      '<line id="line" x1="-2" x2="-8" y1="1" y2="10"/><polygon id="polygon" points="0,0 4,2 2,6"/>' +
      '<polyline id="polyline" points="0,0 2,8 2,12"/><text id="text" x="1" y="15" font-size="10">ABC</text></g></svg>';
    const info = inspectSvgContent(svg);
    const boxes = Object.fromEntries(info.layers.map((layer) => [layer.id, layer.bbox]));
    expect(boxes.shape).toEqual({ x: 2, y: 6, width: 20, height: 12 });
    expect(boxes.curves).toEqual({ x: 0, y: -15, width: 60, height: 30 });
    expect(boxes.arc).toEqual({ x: 0, y: -5, width: 25, height: 10 });
    expect(boxes.text).toEqual({ x: 1, y: 7, width: 18, height: 10 });
    expect(boxes.panel).toEqual({ x: 12, y: -5, width: 68, height: 33 });
    expect(info.qa.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ level: 'warn', code: 'DISLOCATED_PIVOT', targetId: 'panel' }),
      ])
    );
  });

  test('applies a local layer patch with a recoverable previous SVG and observes locks', async () => {
    const home = makeTempDir('svg-layer-patch-');
    const previous = process.env.TAPTAP_MAKER_HOME;
    process.env.TAPTAP_MAKER_HOME = home;
    try {
      const store = new SvgCanvasFiles({
        mode: 'standalone',
        baseDir: path.join(home, 'svg-canvases'),
      });
      const canvas = await store.create();
      const untouched = "<g id='sibling' data-label='A &amp; B'><rect height='5' width='4'/></g>";
      const old =
        '<svg viewBox="0 0 60 60">\n  <!-- hold this -->\n  <g id="shape" data-orig-id="original" display="none"><circle cx="2" cy="3" r="2"/></g>\n  ' +
        untouched +
        '\n</svg>';
      const { node } = await store.importSvgContent(canvas.id, { content: old });
      const target = { standalone: true, canvas_id: canvas.id, node_id: node.id };
      const locked = await cliCall('lock', target);
      expect(locked.node.locked).toBe(true);
      const patch = {
        ...target,
        layer_id: 'original',
        label: 'A & B',
        transform: 'translate(3 4)',
        pivot: '10 20',
        display: 'inline',
      };
      expect(await cliCall('patch-layer', patch)).toMatchObject({ code: 'ARTBOARD_LOCKED' });
      expect(
        await cliCall('patch-layer', { ...patch, force: true, expected_revision: '1' })
      ).toMatchObject({ code: 'REVISION_CONFLICT' });
      expect(await cliCall('update', { ...target, title: 'Rename' })).toMatchObject({
        code: 'ARTBOARD_LOCKED',
      });
      expect(await cliCall('update', { ...target, force: true, title: 'Updated' })).toMatchObject({
        ok: true,
        node: { locked: true, title: 'Updated' },
      });
      const edited = await cliCall('patch-layer', { ...patch, force: true });
      expect(edited).toMatchObject({
        ok: true,
        node: {
          locked: true,
          layers: expect.arrayContaining([
            expect.objectContaining({ id: 'original', pivot: [10, 20], label: 'A & B' }),
          ]),
        },
      });
      const current = async () =>
        (await store.readArtboardSvg(canvas.id, node.id)).content.toString('utf8');
      expect(await current()).toBe(
        old.replace(
          '<g id="shape" data-orig-id="original" display="none">',
          '<g id="shape" data-orig-id="original" display="inline" data-label="A &amp; B" data-pivot="10 20" transform="translate(3 4)">'
        )
      );
      expect(fs.readFileSync(edited.undoPath, 'utf8')).toBe(old);
      expect(await cliCall('lock', { ...target, unlock: true })).toMatchObject({
        ok: true,
        node: { locked: false },
      });
      await expect(
        store.patchArtboardLayer(canvas.id, node.id, { layerId: 'missing', label: 'X' })
      ).rejects.toMatchObject({ code: 'LAYER_NOT_FOUND' });
      await expect(
        store.patchArtboardLayer(canvas.id, node.id, {
          layerId: 'shape',
          replaceXml: '<g/><circle/>',
        })
      ).rejects.toMatchObject({ code: 'INVALID_LAYER_XML' });
      const replacement = path.join(home, 'replacement.svg');
      fs.writeFileSync(replacement, '<ellipse id="discarded" rx="3" ry="2"/>', 'utf8');
      const replaced = await cliCall('patch-layer', {
        ...target,
        layer_id: 'original',
        replace_file: replacement,
        clear_pivot: true,
      });
      expect(replaced.ok).toBe(true);
      expect(await current()).toMatch(
        /<ellipse(?=[^>]*\bid="shape")(?=[^>]*\brx="3")(?=[^>]*\bry="2")(?=[^>]*\bdata-orig-id="original")[^>]*\/>/
      );
      expect(await current()).toContain(untouched);
    } finally {
      if (previous === undefined) delete process.env.TAPTAP_MAKER_HOME;
      else process.env.TAPTAP_MAKER_HOME = previous;
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  test('uses an explicitly requested validation profile and reports objectively derived readiness', async () => {
    const home = makeTempDir('svg-profiles-');
    try {
      const source = path.join(home, 'simple.svg');
      fs.writeFileSync(
        source,
        '<svg viewBox="0 0 40 40"><rect width="20" height="30"/></svg>',
        'utf8'
      );
      expect(await cliCall('validate', { file: source })).toMatchObject({
        ok: true,
        deliveryReadiness: { mountedOnCanvas: false },
      });
      expect(await cliCall('validate', { file: source, profile: 'static' })).toMatchObject({
        ok: true,
      });
      const codes = {
        layered: 'PROFILE_REQUIRES_LAYERS',
        rigged: 'PROFILE_REQUIRES_RIG_CONTROLS',
        animated: 'PROFILE_REQUIRES_ANIMATION',
      };
      for (const [profile, code] of Object.entries(codes)) {
        expect(await cliCall('validate', { file: source, profile })).toMatchObject({
          ok: false,
          code,
        });
      }
      fs.writeFileSync(source, '<svg width="40" height="40"/>', 'utf8');
      expect(await cliCall('validate', { file: source, profile: 'static' })).toMatchObject({
        ok: false,
        code: 'PROFILE_REQUIRES_VIEWBOX',
      });
      expect(await cliCall('validate', { file: source })).toMatchObject({ ok: true });
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  const edgePath = path.join(
    process.env['ProgramFiles(x86)'] ?? '',
    'Microsoft',
    'Edge',
    'Application',
    'msedge.exe'
  );
  const browserTest = fs.existsSync(edgePath) ? test : test.skip;
  test('renders a canvas node with the SVG and controls captured before a concurrent commit', async () => {
    const home = makeTempDir('svg-cli-render-snapshot-');
    dirs.push(home);
    const previousHome = process.env.TAPTAP_MAKER_HOME;
    process.env.TAPTAP_MAKER_HOME = home;
    const store = new SvgCanvasFiles({
      mode: 'standalone',
      baseDir: path.join(home, 'svg-canvases'),
    });
    const canvas = await store.create();
    const first = '<svg viewBox="0 0 20 20"><rect width="10" height="10"/></svg>';
    const second = first.replace('width="10"', 'width="18"');
    const { document, node } = await store.createSvgArtboard(canvas.id, {
      content: first,
      spec: { schema: 1, title: 'Original controls', controls: [] },
    });
    const out = path.join(home, 'frame.png');
    const inspect = SvgCanvasFiles.prototype.inspectNodeSnapshot;
    const snapshot = jest.spyOn(SvgCanvasFiles.prototype, 'inspectNodeSnapshot');
    snapshot.mockImplementationOnce(async function (this: SvgCanvasFiles, canvasId, nodeId) {
      const value = await inspect.call(this, canvasId, nodeId);
      await store.updateArtboardSvg(canvasId, nodeId, {
        content: second,
        spec: { schema: 1, title: 'Updated controls', controls: [] },
      });
      return value;
    });
    const render = jest.spyOn(svgRender, 'renderSvgSnapshot').mockResolvedValue({
      ok: true,
      outPath: out,
      outputPath: out,
      width: 20,
      height: 20,
      timeMs: 0,
      byteSize: 0,
      appliedControls: {},
    });
    try {
      expect(
        await cliCall('render', { standalone: true, canvas_id: canvas.id, node_id: node.id, out })
      ).toMatchObject({ ok: true });
      expect(snapshot).toHaveBeenCalledTimes(1);
      expect(render).toHaveBeenCalledWith(first, expect.objectContaining({ spec: node.spec }));
      const latest = await store.inspectNodeSnapshot(canvas.id, node.id);
      expect(latest.document.revision).toBe(document.revision + 1);
      expect(latest.node.spec?.title).toBe('Updated controls');
      expect(latest.content.toString('utf8')).toBe(second);
    } finally {
      render.mockRestore();
      snapshot.mockRestore();
      if (previousHome === undefined) delete process.env.TAPTAP_MAKER_HOME;
      else process.env.TAPTAP_MAKER_HOME = previousHome;
    }
  });

  browserTest(
    'renders transparent PNGs and seeks CSS and SMIL without mutating the source',
    async () => {
      const home = makeTempDir('svg-render-');
      dirs.push(home);
      const file = path.join(home, 'test.svg');
      const output = path.join(home, 'frame.png');
      const source =
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 80">' +
        '<style>@keyframes shift{to{transform:translateX(40px)}} #css{animation:shift 1s linear both}</style>' +
        '<rect id="css" x="5" y="5" width="8" height="8" fill="red"/>' +
        '<rect x="5" y="22" width="8" height="8" fill="green"><animate attributeName="x" from="5" to="45" dur="1s" fill="freeze"/></rect>' +
        '<g id="control" data-pivot="55,45"><rect x="60" y="45" width="12" height="8" fill="blue"/></g></svg>';
      fs.writeFileSync(file, source);
      const response = await cliCall('render', {
        file,
        out: output,
        time_ms: '500',
        set: 'control=45',
        background: 'transparent',
      });
      expect(response).toMatchObject({
        ok: true,
        width: 100,
        height: 80,
        appliedControls: { control: 45 },
        timeMs: 500,
      });
      const png = PNG.sync.read(fs.readFileSync(output));
      const pixel = (x: number, y: number) =>
        Array.from(png.data.subarray((y * png.width + x) * 4, (y * png.width + x) * 4 + 4));
      expect(pixel(0, 0)[3]).toBe(0);
      expect(pixel(28, 8)).toEqual([255, 0, 0, 255]);
      expect(pixel(28, 25)).toEqual([0, 128, 0, 255]);
      expect(pixel(58, 54)).toEqual([0, 0, 255, 255]);
      expect(fs.readFileSync(file, 'utf8')).toBe(source);
    },
    25_000
  );

  browserTest(
    'checks real pixel motion before saving and renders four timestamped frames',
    async () => {
      const home = makeTempDir('svg-animated-');
      const previous = process.env.TAPTAP_MAKER_HOME;
      process.env.TAPTAP_MAKER_HOME = home;
      try {
        const file = path.join(home, 'anim.svg');
        const output = path.join(home, 'strip.png');
        const animation = (selector: string) =>
          '<svg viewBox="0 0 96 64"><metadata id="maker-spec">{"schema":1,"controls":[],"timeline":{"segments":[{"id":"move","label":"Move","startMs":0,"endMs":900}]}}</metadata>' +
          '<style>@keyframes change{to{transform:translateX(60px)}} ' +
          selector +
          '{animation:change 900ms linear both}</style>' +
          '<rect id="panel" x="5" y="4" width="14" height="18" fill="#ff0000"/></svg>';
        fs.writeFileSync(file, animation('#absent'), 'utf8');
        const push = {
          standalone: true,
          create_canvas: true,
          file,
          source: 'import',
          profile: 'animated',
        };
        const rejected = await cliCall('push', push);
        expect(rejected).toMatchObject({
          ok: false,
          code: 'DEAD_ANIMATION_ZERO_MOTION',
          deliveryReadiness: { motionVerified: false, motionPixelDiffRatio: 0 },
        });
        const store = new SvgCanvasFiles({
          mode: 'standalone',
          baseDir: path.join(home, 'svg-canvases'),
        });
        expect(await store.list()).toHaveLength(0);
        fs.writeFileSync(file, animation('#panel'), 'utf8');
        const mounted = await cliCall('push', push);
        expect(mounted).toMatchObject({
          ok: true,
          deliveryReadiness: { mountedOnCanvas: true, motionVerified: true },
        });
        expect(mounted.deliveryReadiness.motionPixelDiffRatio).toBeGreaterThan(0.0005);
        const rendered = await cliCall('render', {
          file,
          out: output,
          strip: '4',
          duration_ms: '900',
          transparent: true,
        });
        expect(rendered).toMatchObject({
          ok: true,
          outputPath: output,
          width: 387,
          height: 78,
          stripFrames: 4,
          sampleTimestampsMs: [0, 300, 600, 900],
        });
        const png = PNG.sync.read(fs.readFileSync(output));
        const pixel = (x: number, y: number) =>
          Array.from(png.data.subarray((y * png.width + x) * 4, (y * png.width + x) * 4 + 4));
        expect(pixel(8, 8)).toEqual([255, 0, 0, 255]);
        expect(pixel(97 + 28, 8)).toEqual([255, 0, 0, 255]);
        expect(pixel(194 + 48, 8)).toEqual([255, 0, 0, 255]);
        expect(pixel(291 + 68, 8)).toEqual([255, 0, 0, 255]);
        expect(pixel(0, 0)[3]).toBe(0);
        expect(pixel(96, 32)[3]).toBeGreaterThan(0);
        expect(pixel(4, 68)[3]).toBeGreaterThan(0);
        fs.writeFileSync(file, animation('#absent'), 'utf8');
        const repair = await cliCall('update', {
          standalone: true,
          canvas_id: mounted.canvasId,
          node_id: mounted.node.id,
          repair: 'begin',
          base_content_hash: mounted.node.contentHash,
        });
        const updated = await cliCall('update', {
          standalone: true,
          canvas_id: mounted.canvasId,
          node_id: mounted.node.id,
          file,
          repair: 'complete',
          task_id: repair.node.repairTask.id,
          profile: 'animated',
        });
        expect(updated).toMatchObject({ code: 'DEAD_ANIMATION_ZERO_MOTION' });
        expect((await store.get(mounted.canvasId)).revision).toBe(repair.revision);
      } finally {
        if (previous === undefined) delete process.env.TAPTAP_MAKER_HOME;
        else process.env.TAPTAP_MAKER_HOME = previous;
        fs.rmSync(home, { recursive: true, force: true });
      }
    },
    30_000
  );

  test('CLI placeholder receipts round-trip through the argument parser', async () => {
    const home = makeTempDir('svg-cli-placeholders-');
    const previous = process.env.TAPTAP_MAKER_HOME;
    process.env.TAPTAP_MAKER_HOME = home;
    try {
      const store = new SvgCanvasFiles({
        mode: 'standalone',
        baseDir: path.join(home, 'svg-canvases'),
      });
      const canvas = await store.create();
      const prefix = ['svg', 'push', '--standalone', '--canvas-id', canvas.id, '--json'];
      const file = path.join(home, 'existing art.svg');
      fs.writeFileSync(file, SAMPLE_SVG);
      const denied = await captureCli(() =>
        runMakerCli([...prefix, '--file', file, '--title', '预留 草稿'])
      );
      expect(denied).toMatchObject({
        code: 'PLACEHOLDER_REQUIRED',
        nextAction: { command: expect.stringContaining('--placeholder') },
      });
      expect((await store.get(canvas.id)).revision).toBe(canvas.revision);
      const reserved = await captureCli(() => runMakerCli(denied.nextAction.args));
      expect(reserved).toMatchObject({
        ok: true,
        node: { title: '预留 草稿', generationPending: true },
        cancelAction: { command: expect.stringContaining('--cancel-placeholder') },
      });
      const finished = await captureCli(() =>
        runMakerCli(reserved.nextAction.args.map((arg: string) => (arg === 'PATH' ? file : arg)))
      );
      expect(finished).toMatchObject({
        ok: true,
        node: { id: reserved.node.id, lastActivity: { kind: 'generate', status: 'done' } },
      });
      const reserveAgain = await captureCli(() => runMakerCli([...prefix, '--placeholder']));
      const cancelled = await captureCli(() => runMakerCli(reserveAgain.cancelAction.args));
      expect(cancelled).toMatchObject({
        ok: true,
        node: { id: reserveAgain.node.id, lastActivity: { kind: 'generate', status: 'cancelled' } },
      });
      const imported = await captureCli(() =>
        runMakerCli([...prefix, '--file', file, '--source', 'import'])
      );
      expect(imported).toMatchObject({
        ok: true,
        node: { lastActivity: { kind: 'import', status: 'done' } },
      });
    } finally {
      if (previous === undefined) delete process.env.TAPTAP_MAKER_HOME;
      else process.env.TAPTAP_MAKER_HOME = previous;
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  test('exposes categorized built-in AI skill guides in canvas guides and CLI', async () => {
    const docs = getCanvasGuideDocs();
    expect(docs.map((doc) => doc.id)).toEqual([
      'canvas-handbook',
      'iframe-plugin-sdk',
      'svg-asset-foundation',
      SVG_CHARACTER_RIG_STUDIO_GUIDE_ID,
      'svg-prop-weapon-studio',
      'svg-scene-environment-studio',
      'svg-ui-interface-studio',
      'svg-stage-composition-guide',
    ]);
    expect(docs.every((doc) => doc.category && doc.categoryLabel)).toBe(true);
    expect(docs.filter((doc) => doc.category === 'tech').map((doc) => doc.id)).toEqual([
      'canvas-handbook',
      'iframe-plugin-sdk',
    ]);
    expect(docs.filter((doc) => doc.category === 'production').map((doc) => doc.id)).toEqual([
      'svg-asset-foundation',
      SVG_CHARACTER_RIG_STUDIO_GUIDE_ID,
      'svg-prop-weapon-studio',
      'svg-scene-environment-studio',
      'svg-ui-interface-studio',
    ]);
    expect(docs.filter((doc) => doc.category === 'integration').map((doc) => doc.id)).toEqual([
      'svg-stage-composition-guide',
    ]);

    const studioDoc = getCanvasGuideDocById(SVG_CHARACTER_RIG_STUDIO_GUIDE_ID);
    expect(studioDoc).toBeDefined();
    expect(studioDoc?.category).toBe('production');
    expect(studioDoc?.categoryLabel).toBe('资产制作');
    expect(studioDoc?.content).toContain('Stage 0');
    expect(studioDoc?.content).toContain('Stage 7');
    expect(studioDoc?.content).toContain('data-pivot');
    expect(studioDoc?.content).toContain('data-seal');
    for (const binding of [
      'pivot-sway',
      'transform',
      'affine-clip',
      'auto-pulse',
      'targetSegmentId',
    ]) {
      expect(studioDoc?.content).toContain(binding);
    }
    expect(getCanvasGuideDocById('canvas-handbook')?.content).toContain('先做原生验收');
    const foundationDoc = getCanvasGuideDocById('svg-asset-foundation');
    for (const token of [
      '通用高质量制作提示词骨架',
      '同画风 Few-shot',
      'timeline.tracks',
      '--profile animated',
      'warnCount === 0',
      'DEAD_ANIMATION_ZERO_MOTION',
      'TRACK_PROPERTY_CONFLICT',
      'svg snapshot-diff',
    ]) {
      expect(foundationDoc?.content).toContain(token);
    }
    const propWeaponDoc = getCanvasGuideDocById('svg-prop-weapon-studio');
    for (const token of [
      '同画风 Few-shot',
      'timeline.tracks',
      '--profile animated',
      'warnCount === 0',
      'DEAD_ANIMATION_ZERO_MOTION',
      'TRACK_PROPERTY_CONFLICT',
      'svg snapshot-diff',
      'svg link',
    ]) {
      expect(propWeaponDoc?.content).toContain(token);
    }
    expect(getAiPluginStarterPrompt({ kind: 'character' })).toContain(
      '同一 SVG 画板的 SvgAssetSpec'
    );

    const captureGuides = async (opts: Record<string, string | boolean>) => {
      const chunks: string[] = [];
      const writeSpy = jest.spyOn(process.stdout, 'write').mockImplementation(((chunk: string) => {
        chunks.push(String(chunk));
        return true;
      }) as typeof process.stdout.write);
      try {
        await runSvgCli('guides', opts, []);
      } finally {
        writeSpy.mockRestore();
      }
      return JSON.parse(chunks.join(''));
    };

    const parsed = (await captureGuides({
      id: SVG_CHARACTER_RIG_STUDIO_GUIDE_ID,
      json: true,
    })) as {
      ok: boolean;
      guide: { id: string; category: string; categoryLabel: string; content: string };
    };
    expect(parsed.ok).toBe(true);
    expect(parsed.guide.id).toBe(SVG_CHARACTER_RIG_STUDIO_GUIDE_ID);
    expect(parsed.guide.category).toBe('production');
    expect(parsed.guide.content).toContain('SVG Character Rig Studio');

    const prodOnly = (await captureGuides({
      category: 'production',
      json: true,
    })) as {
      ok: boolean;
      guides: Array<{ id: string; category: string }>;
    };
    expect(prodOnly.ok).toBe(true);
    expect(prodOnly.guides.map((g) => g.id)).toEqual([
      'svg-asset-foundation',
      SVG_CHARACTER_RIG_STUDIO_GUIDE_ID,
      'svg-prop-weapon-studio',
      'svg-scene-environment-studio',
      'svg-ui-interface-studio',
    ]);
  });

  test('enforces unlock persistence, locked node/item protection, and assembly reference guards in save()', async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-svg-lock-save-'));
    try {
      const store = new SvgCanvasFiles({ mode: 'standalone', baseDir });
      const doc = await store.create('Lock Guard');
      const a = await store.createSvgArtboard(doc.id, {
        title: 'Part A',
        content:
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle id="dot" cx="32" cy="32" r="16" fill="#3b82f6"/></svg>',
      });
      const asm = await store.createAssemblyArtboard(doc.id, {
        title: 'Asm B',
        width: 120,
        height: 120,
        parts: [{ id: 'slot-a', sourceNodeId: a.node.id, x: 10, y: 10 }],
      });

      const lockedDoc = await store.save(doc.id, {
        revision: asm.document.revision,
        nodes: asm.document.nodes.map((n) => (n.id === a.node.id ? { ...n, locked: true } : n)),
        items: [
          {
            id: 'note-1',
            type: 'note',
            x: 0,
            y: 0,
            width: 140,
            height: 100,
            text: 'hi',
            locked: true,
          },
        ],
      });
      expect(lockedDoc.nodes.find((n) => n.id === a.node.id)?.locked).toBe(true);
      expect(lockedDoc.items?.[0].locked).toBe(true);

      await expect(
        store.save(doc.id, {
          revision: lockedDoc.revision,
          nodes: lockedDoc.nodes.map((n) => (n.id === a.node.id ? { ...n, x: n.x + 50 } : n)),
          items: lockedDoc.items,
        })
      ).rejects.toMatchObject({ code: 'ARTBOARD_LOCKED' });

      await expect(
        store.save(doc.id, {
          revision: lockedDoc.revision,
          nodes: lockedDoc.nodes,
          items: [{ ...lockedDoc.items![0], x: 99 }],
        })
      ).rejects.toMatchObject({ code: 'ITEM_LOCKED' });

      await expect(
        store.save(doc.id, {
          revision: lockedDoc.revision,
          nodes: lockedDoc.nodes.filter((n) => n.id !== a.node.id),
          items: lockedDoc.items,
        })
      ).rejects.toMatchObject({ code: 'ARTBOARD_LOCKED' });

      const unlockedDoc = await store.save(doc.id, {
        revision: lockedDoc.revision,
        nodes: lockedDoc.nodes.map((n) => (n.id === a.node.id ? { ...n, locked: false } : n)),
        items: [{ ...lockedDoc.items![0], locked: false }],
      });
      expect(unlockedDoc.nodes.find((n) => n.id === a.node.id)?.locked).toBe(false);
      expect((await store.get(doc.id)).nodes.find((n) => n.id === a.node.id)?.locked).toBe(false);

      await expect(
        store.save(doc.id, {
          revision: unlockedDoc.revision,
          nodes: unlockedDoc.nodes.filter((n) => n.id !== a.node.id),
          items: unlockedDoc.items,
        })
      ).rejects.toMatchObject({ code: 'ARTBOARD_IN_USE' });

      const lockAsm = await store.updateArtboardSvg(doc.id, asm.node.id, { locked: true });
      await expect(
        store.updateAssemblyArtboard(doc.id, asm.node.id, {
          parts: [{ id: 'slot-a', sourceNodeId: a.node.id, x: 20, y: 20 }],
          expectedRevision: lockAsm.document.revision,
        })
      ).rejects.toMatchObject({ code: 'ARTBOARD_LOCKED' });
    } finally {
      fs.rmSync(baseDir, { recursive: true, force: true });
    }
  });

  test('preserves empty boundNodeIds: [] on stages and rejects malformed/mismatched SVG while supporting quoted >', async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-svg-sandbox-xml-'));
    try {
      const store = new SvgCanvasFiles({ mode: 'standalone', baseDir });
      const doc = await store.create('Sandbox & XML');

      const saved = await store.save(doc.id, {
        revision: doc.revision,
        nodes: [],
        items: [
          {
            id: 'stage-empty',
            type: 'sandbox',
            x: 0,
            y: 0,
            width: 480,
            height: 320,
            spec: { schema: 1, title: '空绑定舞台', sceneType: 'plugin-iframe', boundNodeIds: [] },
          },
        ],
      });
      const stage = saved.items?.[0];
      expect(stage?.type === 'sandbox' && stage.spec.boundNodeIds).toEqual([]);

      const quotedSvg =
        '<svg xmlns="http://www.w3.org/2000/svg" data-note="a>b" viewBox="0 0 96 48"><g id="&#x61;&#x62;" style="fill:#f59e0b; display:none"><rect width="40" height="20"/></g></svg>';
      const added = await store.createSvgArtboard(doc.id, { title: 'Quoted', content: quotedSvg });
      expect(added.node.viewBox).toEqual({ minX: 0, minY: 0, width: 96, height: 48 });

      const patched = await store.patchArtboardLayer(doc.id, added.node.id, {
        layerId: 'ab',
        display: 'inline',
        replaceXml:
          '<g id="ab" style="fill:#f59e0b; display:none"><!-- safe comment mentioning <script> --><circle cx="12" cy="12" r="8"/></g>',
      });
      const updatedSvg = (await store.readArtboardSvg(doc.id, patched.node.id)).content.toString(
        'utf8'
      );
      expect(updatedSvg).toContain('display="inline"');
      expect(updatedSvg).not.toMatch(/style="[^"]*display\s*:/i);

      await expect(
        store.createSvgArtboard(doc.id, {
          title: 'Broken',
          content:
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><g><rect width="10" height="10"/></p></svg>',
        })
      ).rejects.toMatchObject({ code: 'INVALID_SVG' });
    } finally {
      fs.rmSync(baseDir, { recursive: true, force: true });
    }
  });

  test('propagates multi-hop assemblies (A->B->C), rejects cycles, isolates same-name part controls, and reclaims stale dead-PID locks', async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-svg-dag-lock-'));
    try {
      const store = new SvgCanvasFiles({ mode: 'standalone', baseDir });
      const doc = await store.create('Multi-hop DAG');
      const partSvg = (color: string) =>
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><g id="body" data-label="主体"><rect width="40" height="40" fill="${color}"/></g></svg>`;
      const specWithToggle = {
        schema: 1,
        controls: [
          {
            id: 'show-body',
            type: 'toggle',
            label: '显示主体',
            defaultValue: true,
            bindings: [{ kind: 'visibility', targetIds: ['body'], mode: 'show' }],
          },
        ],
        timeline: {
          durationMs: 800,
          defaultSegmentId: 'intro',
          segments: [
            {
              id: 'intro',
              label: '开场',
              startMs: 0,
              endMs: 300,
              loop: false,
              nextSegmentId: 'idle',
            },
            { id: 'idle', label: '待机', startMs: 300, endMs: 800, loop: true },
          ],
        },
      };
      const a1 = await store.createSvgArtboard(doc.id, {
        title: 'Part 1',
        content: partSvg('#ef4444'),
        spec: specWithToggle,
      });
      const a2 = await store.createSvgArtboard(doc.id, {
        title: 'Part 2',
        content: partSvg('#3b82f6'),
        spec: specWithToggle,
      });
      const b = await store.createAssemblyArtboard(doc.id, {
        title: 'Mid Assembly B',
        width: 140,
        height: 140,
        parts: [
          { id: 'left', sourceNodeId: a1.node.id, x: 0, y: 0 },
          { id: 'right', sourceNodeId: a2.node.id, x: 70, y: 0 },
        ],
      });
      const toggleBindings = b.node.spec?.controls
        .filter((c) => c.type === 'toggle')
        .map((c) => c.bindings[0]);
      expect(toggleBindings).toEqual([
        { kind: 'visibility', targetIds: ['left::body'], mode: 'show' },
        { kind: 'visibility', targetIds: ['right::body'], mode: 'show' },
      ]);
      const segs = b.node.spec?.timeline?.segments ?? [];
      expect(segs[0].nextSegmentId).toBe(segs[1].id);
      expect(b.node.spec?.timeline?.defaultSegmentId).toBe(segs[0].id);

      const c = await store.createAssemblyArtboard(doc.id, {
        title: 'Top Assembly C',
        width: 200,
        height: 200,
        parts: [{ id: 'mid', sourceNodeId: b.node.id, x: 10, y: 10 }],
      });

      await expect(
        store.updateAssemblyArtboard(doc.id, b.node.id, {
          parts: [{ id: 'cycle', sourceNodeId: c.node.id, x: 0, y: 0 }],
        })
      ).rejects.toMatchObject({ code: 'ASSEMBLY_CYCLE' });

      await store.updateArtboardSvg(doc.id, a1.node.id, {
        content: partSvg('#22c55e'),
      });
      const cSvg = (await store.readArtboardSvg(doc.id, c.node.id)).content.toString('utf8');
      expect(cSvg).toContain('#22c55e');

      const lockFile = path.join(baseDir, doc.id + '.lock');
      fs.writeFileSync(lockFile, JSON.stringify({ pid: 99999999, createdAt: Date.now() - 10_000 }));
      const atomic = await store.createSvgArtboard(doc.id, {
        title: 'Derived',
        content: partSvg('#a855f7'),
        linkFrom: {
          fromId: a1.node.id.toUpperCase(),
          fromSide: 'right',
          toSide: 'left',
          label: '派生',
        },
      });
      expect(atomic.edge).toMatchObject({
        fromId: a1.node.id,
        toId: atomic.node.id,
        label: '派生',
      });
    } finally {
      fs.rmSync(baseDir, { recursive: true, force: true });
    }
  });

  test('J5/J6/J7/J8/J10/J11/J13/J17/J20/J21: enforces lock, UUID canonicalization, DAG guards, strict XML, CSS comments, group contiguity, and zOrder', async () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-svg-j-regress-'));
    try {
      const store = new SvgCanvasFiles({ mode: 'standalone', baseDir });
      const doc = await store.create('Judge Regression');
      const upperCanvasId = doc.id.toUpperCase();

      // J11: leading XML prolog + comment before <svg>, plus reject duplicate attrs & stray tags
      const commentedSvg =
        '<?xml version="1.0" encoding="UTF-8"?><!-- lead note --><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><g id="arm" style="fill:#fff; display /* hidden */: none; content: \'a;b\'" data-pivot="10,20"><path data-seal="10,12" d="M 4 10 C 8 6 12 6 16 10 C 12 14 8 14 4 10 Z"/></g></svg>';
      const a = await store.createSvgArtboard(upperCanvasId, {
        title: 'Part A',
        content: commentedSvg,
        spec: {
          schema: 1,
          controls: [
            {
              id: 'blink',
              type: 'slider',
              label: '眨眼',
              min: 0,
              max: 1,
              defaultValue: 0,
              bindings: [{ kind: 'affine-clip' }],
            },
            {
              id: 'sway',
              type: 'action',
              label: '轻摆',
              bindings: [{ kind: 'pivot-sway', targetSelector: '#arm' }],
            },
          ],
        },
      });
      expect(a.document.id).toBe(doc.id);

      await expect(
        store.createSvgArtboard(doc.id, {
          title: 'Dup Attr',
          content:
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><g id="a" id="b"/></svg>',
        })
      ).rejects.toMatchObject({ code: 'INVALID_SVG' });

      await expect(
        store.createSvgArtboard(doc.id, {
          title: 'Stray Tail',
          content: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"></svg></g>',
        })
      ).rejects.toMatchObject({ code: 'INVALID_SVG' });

      // J21: CSS declaration parser strips display /* hidden */: none cleanly while preserving quoted semicolon
      const patched = await store.patchArtboardLayer(doc.id, a.node.id, {
        layerId: 'arm',
        display: 'inline',
      });
      const afterCss = (await store.readArtboardSvg(doc.id, a.node.id)).content.toString('utf8');
      expect(afterCss).not.toMatch(/display\s*\/\*[^*]*\*\/\s*:/i);
      expect(afterCss).toContain("content: 'a;b'");

      // J5: duplicate clears lock on copied artboard
      const lockedSave = await store.save(doc.id, {
        revision: patched.document.revision,
        nodes: patched.document.nodes.map((n) => ({ ...n, locked: true })),
        items: [
          {
            id: 'note-locked',
            type: 'note',
            x: 10,
            y: 10,
            width: 120,
            height: 80,
            text: 'hi',
            groupId: 'grp-1',
            locked: true,
          },
          {
            id: 'stage-1',
            type: 'sandbox',
            x: 20,
            y: 20,
            width: 300,
            height: 200,
            spec: {
              schema: 1,
              title: 'Explicit Empty',
              sceneType: 'plugin-iframe',
              boundNodeIds: [],
              actor: a.node.id,
            } as unknown as import('../sandbox.js').SvgSandboxSpec,
          },
        ],
        groups: [{ id: 'grp-1', name: 'G1' }],
        zOrder: ['note-locked', a.node.id],
      });
      // J10: explicit boundNodeIds: [] wins over legacy actor field
      const stageItem = lockedSave.items?.find((i) => i.id === 'stage-1');
      expect(stageItem?.type === 'sandbox' && stageItem.spec.boundNodeIds).toEqual([]);
      // J20: zOrder persists
      expect(lockedSave.zOrder).toEqual(['note-locked', a.node.id]);

      // J6: omitting items while deleting group used by locked item MUST be rejected
      await expect(
        store.save(doc.id, {
          revision: lockedSave.revision,
          nodes: lockedSave.nodes,
          groups: [],
        })
      ).rejects.toMatchObject({ code: 'ITEM_LOCKED' });

      const dup = await store.duplicateArtboard(doc.id, a.node.id);
      expect(dup.node.locked).not.toBe(true);

      // J13 + J17: assembly scopes default affine-clip & #id selectors AND normalizes non-contiguous grouped parts
      const b = await store.createSvgArtboard(doc.id, {
        title: 'Part B',
        content:
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect id="r" width="20" height="20"/></svg>',
      });
      const asm = await store.createAssemblyArtboard(doc.id, {
        title: 'Grouped Asm',
        width: 200,
        height: 200,
        groups: [{ id: 'g1', name: 'Group 1' }],
        parts: [
          { id: 'p1', sourceNodeId: a.node.id, groupId: 'g1', x: 0, y: 0 },
          { id: 'p2', sourceNodeId: b.node.id, x: 20, y: 0 },
          { id: 'p3', sourceNodeId: dup.node.id, groupId: 'g1', x: 40, y: 0 },
        ],
      });
      expect(asm.node.assembly?.parts.map((p) => p.id)).toEqual(['p1', 'p3', 'p2']);
      const mergedBindings = asm.node.spec?.controls.flatMap((c) =>
        'bindings' in c && c.bindings ? c.bindings : []
      );
      expect(mergedBindings).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            kind: 'affine-clip',
            targetSelector: '[data-assembly-slot="p1"] path[data-seal]',
          }),
          expect.objectContaining({
            kind: 'pivot-sway',
            targetSelector: '[data-assembly-slot="p1"] [data-orig-id="arm"]',
          }),
        ])
      );

      // J8: ordinary updateArtboardSvg rejects overwriting assembly SVG directly
      await expect(
        store.updateArtboardSvg(doc.id, asm.node.id, {
          content: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"/>',
        })
      ).rejects.toMatchObject({ code: 'ASSEMBLY_EDIT_REQUIRED' });

      // R6/R7/R8/R9/R12/R14/R15/R18 regression checks
      // R12: reject unknown entity, root-before CDATA, body XML decl, wrong root xmlns; accept leading comment containing <style> + real <style>
      await expect(
        store.createSvgArtboard(doc.id, {
          title: 'Unknown Entity',
          content:
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><text>&unknown;</text></svg>',
        })
      ).rejects.toMatchObject({ code: 'INVALID_SVG' });
      await expect(
        store.createSvgArtboard(doc.id, {
          title: 'Leading CDATA',
          content: '<![CDATA[bad]]><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"/>',
        })
      ).rejects.toMatchObject({ code: 'INVALID_SVG' });
      await expect(
        store.createSvgArtboard(doc.id, {
          title: 'Body XML Decl',
          content:
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><?xml version="1.0"?></svg>',
        })
      ).rejects.toMatchObject({ code: 'INVALID_SVG' });
      await expect(
        store.createSvgArtboard(doc.id, {
          title: 'Wrong NS',
          content: '<svg xmlns="http://example.com/not-svg" viewBox="0 0 32 32"/>',
        })
      ).rejects.toMatchObject({ code: 'INVALID_SVG' });
      const commentStyle = await store.createSvgArtboard(doc.id, {
        title: 'Comment With Style',
        content:
          '<!-- example <style>.fake { fill: red; }</style> --><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><style>g > rect { fill: #fff; }</style><g id="c1" style="background:url(data:image/png;base64,a;b); /* a:b */ \\64 isplay: none"><rect width="10" height="10"/></g></svg>',
      });
      // R18: CSS url(data:...;base64,...) preserved verbatim, comment colon & CSS escaped \64 isplay stripped!
      await store.patchArtboardLayer(doc.id, commentStyle.node.id, {
        layerId: 'c1',
        display: 'inline',
      });
      const cssFixed = (await store.readArtboardSvg(doc.id, commentStyle.node.id)).content.toString(
        'utf8'
      );
      expect(cssFixed).toContain('background:url(data:image/png;base64,a;b)');
      expect(cssFixed).not.toContain('\\64 isplay');

      // R14: assembly layers carry distinct scopedId keys
      const latestDoc = await store.get(doc.id);
      const asmNode = latestDoc.nodes.find((n) => n.id === asm.node.id)!;
      expect(asmNode.layers?.some((l) => l.scopedId === 'p1::arm')).toBe(true);
      expect(asmNode.layers?.some((l) => l.scopedId === 'p3::arm')).toBe(true);

      // R7: duplicate item IDs rejected in save()
      await expect(
        store.save(doc.id, {
          revision: latestDoc.revision,
          nodes: latestDoc.nodes,
          items: [
            { id: 'dup-it', type: 'note', x: 0, y: 0, width: 80, height: 40, text: '1' },
            { id: 'dup-it', type: 'note', x: 10, y: 10, width: 80, height: 40, text: '2' },
          ],
        })
      ).rejects.toMatchObject({ code: 'INVALID_DOCUMENT' });

      // R6: deleting an assembly via save() and restoring it via save() (Undo) rebuilds its SVG cleanly!
      const withoutAsm = await store.save(doc.id, {
        revision: latestDoc.revision,
        nodes: latestDoc.nodes.filter((n) => n.id !== asm.node.id),
      });
      const restoredAsm = await store.save(doc.id, {
        revision: withoutAsm.revision,
        nodes: [...withoutAsm.nodes, asmNode],
      });
      expect(restoredAsm.nodes.some((n) => n.id === asm.node.id)).toBe(true);

      // R9: changing a source node's spec via save() propagates to downstream assembly!
      const updatedSourceSpec = await store.save(doc.id, {
        revision: restoredAsm.revision,
        nodes: restoredAsm.nodes.map((n) =>
          n.id === b.node.id
            ? {
                ...n,
                spec: {
                  schema: 1,
                  source: 'explicit' as const,
                  controls: [
                    {
                      id: 'toggle-r',
                      type: 'toggle' as const,
                      label: '显隐矩形',
                      defaultValue: true,
                      bindings: [
                        { kind: 'visibility' as const, targetIds: ['r'], mode: 'show' as const },
                      ],
                    },
                  ],
                },
              }
            : n
        ),
      });
      const propagatedAsm = updatedSourceSpec.nodes.find((n) => n.id === asm.node.id)!;
      expect(propagatedAsm.spec?.controls.some((c) => c.id.includes('toggle-r'))).toBe(true);

      // R8: uppercase canvasId + uppercase nodeId work on readArtboardSvg and saveSelection
      expect(
        (
          await store.readArtboardSvg(doc.id.toUpperCase(), b.node.id.toUpperCase())
        ).content.toString('utf8')
      ).toContain('id="r"');
      await store.saveSelection(doc.id.toUpperCase(), {
        selectedNodeIds: [b.node.id.toUpperCase()],
      });
      expect((await store.getSelection(doc.id.toUpperCase()))?.selectedNodeIds).toEqual([
        b.node.id,
      ]);

      // R15: corrupt JSON lock starting with '{' older than 5s is reclaimed cleanly
      const corruptLock = path.join(baseDir, doc.id + '.lock');
      fs.writeFileSync(corruptLock, '{broken-json');
      const oldTime = new Date(Date.now() - 10_000);
      fs.utimesSync(corruptLock, oldTime, oldTime);
      const afterCorruptLock = await store.saveCamera(doc.id.toUpperCase(), {
        left: 12,
        top: 34,
        scale: 1,
      });
      expect(afterCorruptLock.camera).toEqual({ left: 12, top: 34, scale: 1 });
    } finally {
      fs.rmSync(baseDir, { recursive: true, force: true });
    }
  });

  test('preserves XML and CSS boundaries in parsed, scoped, and patched SVG', () => {
    // T9: XML PI (xml-stylesheet), prefixed root <svg:svg>, style CDATA with literal </style>; reject empty <?xml?> & undeclared &bad; in <style>
    expect(() =>
      inspectSvgStructure(
        '<?xml-stylesheet type="text/css" href="a.css"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>'
      )
    ).not.toThrow();
    expect(() =>
      inspectSvgStructure(
        '<svg:svg xmlns:svg="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><svg:rect width="10" height="10"/></svg:svg>'
      )
    ).not.toThrow();
    expect(() =>
      inspectSvgStructure(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><style><![CDATA[/* </style> */ .a { fill: red; }]]></style><rect width="10" height="10"/></svg>'
      )
    ).not.toThrow();
    expect(() =>
      inspectSvgStructure('<?xml?><svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>')
    ).toThrow(/XML 声明/);
    expect(() =>
      inspectSvgStructure(
        '<svg viewBox="0 0 10 10"><style>.a { content: "&bad;"; }</style><rect width="10" height="10"/></svg>'
      )
    ).toThrow(/实体/);
    expect(() =>
      inspectSvgStructure(
        '<svg:svg xmlns:svg="http://example.com/other" viewBox="0 0 10 10"><svg:rect width="10" height="10"/></svg:svg>'
      )
    ).toThrow(/xmlns:svg/);

    // T10: sanitizeAndScopeSvg preserves hex #fff in declarations before CSS Nesting while scoping selector #fff
    const nestedHexSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">' +
      '<style><![CDATA[.outer { color: #fff; & #fff { fill: #fff; } }]]></style>' +
      '<rect id="fff" width="10" height="10"/></svg>';
    const scoped = sanitizeAndScopeSvg(nestedHexSvg, 'probe');
    expect(scoped).toContain('color: #fff;');
    expect(scoped).toMatch(/&(?:amp;)? #ab_probe_fff/);
    expect(scoped).toContain('fill: #fff;');
    expect(scoped).not.toContain('color: #ab_probe_fff');

    // T13: patchSvgLayer preserves --theme:{fg:red;display:none;bg:white} verbatim while clearing outer display:none
    const customPropSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">' +
      '<g id="hero" style="--theme:{fg:red;display:none;bg:white}; display:none; color:red"><rect width="5" height="5"/></g></svg>';
    const patched = patchSvgLayer(customPropSvg, 'hero', { display: 'inline' });
    expect(patched).toMatch(
      /<g id="hero" style="--theme:\{fg:red;display:none;bg:white\};\s*color:red" display="inline">/
    );
  });
});

describe('SVG canvas transaction recovery', () => {
  const oldSvg = '<svg viewBox="0 0 64 64"><rect id="r" width="10" height="10"/></svg>';
  const newSvg = '<svg viewBox="0 0 64 64"><rect id="r" width="44" height="44"/></svg>';
  const backupName = '.00000000-0000-4000-8000-000000000001.bak';
  const absentPid = 999_999_999;

  let baseDir: string;
  let store: SvgCanvasFiles;
  let canvasId: string;
  let nodeId: string;
  let revision: number;
  let docPath: string;
  let txPath: string;
  let svgDir: string;
  let svgPath: string;
  let lockPath: string;
  let reclaimPath: string;

  function fileError(code: string) {
    return Object.assign(new Error(code), { code });
  }

  function journal(entries: unknown[], id = canvasId) {
    fs.writeFileSync(
      txPath,
      JSON.stringify({ canvasId: id, targetRevision: revision + 1, entries })
    );
  }

  function dropLock(file: string, pid: number, token: string) {
    fs.writeFileSync(file, JSON.stringify({ pid, token, createdAt: Date.now() }));
  }

  function age(file: string, elapsed = 15_000) {
    const timestamp = new Date(Date.now() - elapsed);
    fs.utimesSync(file, timestamp, timestamp);
  }

  function generation(token: string, number = 0) {
    const targetKey = createHash('sha256').update(token).digest('hex');
    return [lockPath, 'reclaim', targetKey, number].join('.');
  }

  function watchReclaimClaims() {
    const claims: string[] = [];
    const prefix = reclaimPath.slice(0, -1);
    const open = fs.openSync.bind(fs);
    jest.spyOn(fs, 'openSync').mockImplementation((file, flags, mode) => {
      if (
        flags === 'wx' &&
        typeof file === 'string' &&
        file.startsWith(prefix) &&
        !file.includes('.abandoned.')
      ) {
        if (file !== reclaimPath) expect(fs.existsSync(reclaimPath)).toBe(true);
        claims.push(file);
      }
      return open(file, flags, mode);
    });
    return claims;
  }

  beforeEach(async () => {
    baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-svg-transaction-'));
    store = new SvgCanvasFiles({ mode: 'standalone', baseDir });
    canvasId = (await store.create('Recovery fixture')).id;
    const board = await store.createSvgArtboard(canvasId, { content: oldSvg });
    nodeId = board.node.id;
    revision = board.document.revision;
    docPath = path.join(baseDir, canvasId + '.json');
    txPath = path.join(baseDir, canvasId + '.tx.json');
    svgDir = path.join(baseDir, canvasId, 'svgs');
    svgPath = path.join(svgDir, nodeId + '.svg');
    lockPath = path.join(baseDir, canvasId + '.lock');
    reclaimPath = generation('dead-writer');
  });

  afterEach(() => {
    jest.restoreAllMocks();
    fs.rmSync(baseDir, { recursive: true, force: true });
  });

  test('ordinary reads stay lock-free without a pending transaction', async () => {
    dropLock(lockPath, process.pid, 'active-writer');
    const open = jest.spyOn(fs, 'openSync');
    expect((await store.get(canvasId)).revision).toBe(revision);
    expect((await store.readArtboardSvg(canvasId, nodeId)).content.toString()).toBe(oldSvg);
    expect((await store.exportCanvasBundle(canvasId)).svgs[nodeId]).toBe(oldSvg);
    expect((await store.list())[0].revision).toBe(revision);
    expect(
      open.mock.calls.some(([file, flags]) => String(file).startsWith(lockPath) && flags === 'wx')
    ).toBe(false);
  });

  test('rejects matching-hash SVG bytes when their length disagrees with the committed record', async () => {
    const document = JSON.parse(fs.readFileSync(docPath, 'utf8'));
    document.nodes[0].byteSize += 1;
    fs.writeFileSync(docPath, JSON.stringify(document));
    const link = jest.spyOn(fs, 'linkSync');
    await expect(store.inspectNodeSnapshot(canvasId, nodeId)).rejects.toMatchObject({
      code: 'SVG_CONTENT_MISMATCH',
    });
    expect(link.mock.calls.some(([, target]) => target === lockPath)).toBe(true);
  });

  test.each(['raw', 'inline', 'canvas', 'bundle'])(
    'rejects rolled-back SVG bytes in a lock-free %s read',
    async (entry) => {
      const read = fs.readFileSync.bind(fs);
      const document = read(docPath, 'utf8');
      const initialStat = fs.statSync(docPath);
      const backup = path.join(svgDir, backupName);
      const pending = path.join(svgDir, 'replacement');
      const link = jest.spyOn(fs, 'linkSync');
      let injected = false;
      jest.spyOn(fs, 'readFileSync').mockImplementation(((file, options) => {
        if (file !== svgPath || injected) return Reflect.apply(read, fs, [file, options]);
        injected = true;
        expect(fs.existsSync(txPath)).toBe(false);
        fs.writeFileSync(backup, read(svgPath));
        journal([{ subdir: 'svgs', fileName: nodeId + '.svg', existed: true, backupName }]);
        fs.writeFileSync(pending, newSvg);
        fs.renameSync(pending, svgPath);
        const intermediate = Reflect.apply(read, fs, [file, options]);
        expect(intermediate.toString()).toBe(newSvg);
        fs.renameSync(backup, svgPath);
        fs.unlinkSync(txPath);
        return intermediate;
      }) as typeof fs.readFileSync);

      const oldHash = createHash('sha256').update(oldSvg).digest('hex');
      if (entry === 'raw') {
        expect((await store.readArtboardSvg(canvasId, nodeId)).content.toString()).toBe(oldSvg);
      } else if (entry === 'inline') {
        expect(await store.readArtboardInline(canvasId, nodeId)).toMatchObject({
          contentHash: oldHash,
        });
      } else if (entry === 'canvas') {
        expect(await store.get(canvasId)).toMatchObject({
          revision,
          nodes: [{ contentHash: oldHash }],
        });
      } else {
        expect((await store.exportCanvasBundle(canvasId)).svgs[nodeId]).toBe(oldSvg);
      }
      expect(injected).toBe(true);
      expect(link.mock.calls.some(([, target]) => target === lockPath)).toBe(true);
      expect(read(docPath, 'utf8')).toBe(document);
      expect(fs.statSync(docPath)).toMatchObject({
        ino: initialStat.ino,
        mtimeMs: initialStat.mtimeMs,
        ctimeMs: initialStat.ctimeMs,
      });
      expect(fs.existsSync(txPath)).toBe(false);
    }
  );

  test('canvas, list, direct SVG, inline, export and preflight wait for a real writer to commit', async () => {
    const releasePath = path.join(baseDir, 'continue');
    const writerScript = [
      'const fs = require("node:fs");',
      'const { SvgCanvasFiles } = require("./src/maker/svgEditor/files.ts");',
      'const [baseDir, canvasId, nodeId, docPath, releasePath, content] = process.argv.slice(1);',
      'const rename = fs.renameSync;',
      'fs.renameSync = (from, to) => {',
      '  if (to === docPath) {',
      '    process.send("before-commit");',
      '    const limit = Date.now() + 6000;',
      '    const sleep = new Int32Array(new SharedArrayBuffer(4));',
      '    while (!fs.existsSync(releasePath)) {',
      '      if (Date.now() > limit) throw new Error("test did not release writer");',
      '      Atomics.wait(sleep, 0, 0, 10);',
      '    }',
      '  }',
      '  rename(from, to);',
      '};',
      'new SvgCanvasFiles({ mode: "standalone", baseDir })',
      '  .updateArtboardSvg(canvasId, nodeId, { content })',
      '  .then(() => process.disconnect(), error => { console.error(error); process.exit(1); });',
    ].join('\n');
    const writer = spawn(
      process.execPath,
      [
        '--require',
        'tsx/cjs',
        '-e',
        writerScript,
        '--',
        baseDir,
        canvasId,
        nodeId,
        docPath,
        releasePath,
        newSvg,
      ],
      { stdio: ['ignore', 'ignore', 'pipe', 'ipc'] }
    );
    let stderr = '';
    writer.stderr?.setEncoding('utf8').on('data', (message: string) => {
      stderr += message;
    });
    const exit = once(writer, 'exit');
    const waits: Promise<unknown>[] = [];
    try {
      expect(await Promise.race([once(writer, 'message'), exit])).toEqual(['before-commit']);
      expect(fs.existsSync(txPath)).toBe(true);
      expect(fs.readFileSync(svgPath, 'utf8')).toBe(newSvg);
      expect(JSON.parse(fs.readFileSync(docPath, 'utf8')).revision).toBe(revision);

      const preflight = jest.fn();
      const reads = [
        store.get(canvasId),
        store.list(),
        store.readArtboardSvg(canvasId, nodeId),
        store.readArtboardInline(canvasId, nodeId),
        store.exportCanvasBundle(canvasId),
        store.updateArtboardSvg(canvasId, nodeId, { title: 'After commit', preflight }),
      ] as const;
      let finished = 0;
      waits.push(
        ...reads.map((read) =>
          read.then(
            () => {
              finished++;
            },
            () => {
              finished++;
            }
          )
        )
      );
      await new Promise((resolve) => setTimeout(resolve, 70));
      expect(finished).toBe(0);
      expect(fs.readFileSync(svgPath, 'utf8')).toBe(newSvg);
      expect(fs.existsSync(txPath)).toBe(true);

      fs.writeFileSync(releasePath, '');
      const [document, summaries, svg, inline, bundle, updated] = await Promise.all(reads);
      expect(await exit).toEqual([0, null]);
      expect(stderr).toBe('');
      expect(document.revision).toBe(revision + 1);
      expect(summaries[0].revision).toBe(revision + 1);
      expect(svg.content.toString()).toBe(newSvg);
      expect(inline.svg).toContain('width="44"');
      expect(bundle.svgs[nodeId]).toBe(newSvg);
      expect(preflight).toHaveBeenCalledWith(newSvg, expect.anything());
      expect(updated.document.revision).toBe(revision + 2);
      expect(fs.existsSync(txPath)).toBe(false);
    } finally {
      if (writer.exitCode === null && writer.signalCode === null) writer.kill();
      await exit;
      await Promise.all(waits);
    }
  }, 10000);

  test.each([
    { artifact: 'journal', code: 'EPERM' },
    { artifact: 'backup', code: 'EBUSY' },
  ])(
    'reports the committed revision when removal of the $artifact fails with $code',
    async ({ artifact, code }) => {
      const rm = fs.rmSync.bind(fs);
      const remove = jest.spyOn(fs, 'rmSync').mockImplementation((target, options) => {
        if (artifact === 'journal' ? target === txPath : String(target).endsWith('.bak')) {
          throw fileError(code);
        }
        return rm(target, options);
      });
      const updated = await store.updateArtboardSvg(canvasId, nodeId, { content: newSvg });
      expect(updated.document.revision).toBe(revision + 1);
      const journalContents = fs.readFileSync(txPath, 'utf8');
      expect(JSON.parse(journalContents)).toMatchObject({
        canvasId,
        targetRevision: revision + 1,
        documentHash: expect.stringMatching(/^[0-9a-f]{64}$/),
        entries: [{ subdir: 'svgs', fileName: nodeId + '.svg', existed: true }],
      });
      expect((await store.get(canvasId)).revision).toBe(revision + 1);
      expect((await store.readArtboardSvg(canvasId, nodeId)).content.toString()).toBe(newSvg);
      await expect(store.saveCamera(canvasId, { left: 7 })).rejects.toMatchObject({
        code: 'CANVAS_BUSY',
      });
      expect(fs.readFileSync(txPath, 'utf8')).toBe(journalContents);
      remove.mockRestore();

      const restarted = new SvgCanvasFiles({ mode: 'standalone', baseDir });
      expect((await restarted.get(canvasId)).revision).toBe(revision + 1);
      expect((await restarted.readArtboardSvg(canvasId, nodeId)).content.toString()).toBe(newSvg);
      expect(fs.existsSync(txPath)).toBe(false);
      expect(fs.readdirSync(svgDir).filter((name) => name.endsWith('.bak'))).toEqual([]);
    }
  );

  test('keeps the journal and backup when both commit and rollback fail', async () => {
    const rename = fs.renameSync.bind(fs);
    let attemptedCommit = false;
    const fault = jest.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
      if (to === docPath) {
        attemptedCommit = true;
        throw fileError('EIO');
      }
      if (attemptedCommit && to === svgPath) throw fileError('EPERM');
      return rename(from, to);
    });
    await expect(
      store.updateArtboardSvg(canvasId, nodeId, { content: newSvg })
    ).rejects.toMatchObject({
      code: 'EIO',
    });
    expect(fs.readFileSync(svgPath, 'utf8')).toBe(newSvg);
    expect(JSON.parse(fs.readFileSync(docPath, 'utf8')).revision).toBe(revision);
    const tx = JSON.parse(fs.readFileSync(txPath, 'utf8'));
    expect(fs.readFileSync(path.join(svgDir, tx.entries[0].backupName), 'utf8')).toBe(oldSvg);
    await expect(store.get(canvasId)).rejects.toMatchObject({ code: 'EPERM' });
    expect(fs.existsSync(txPath)).toBe(true);
    fault.mockRestore();

    const restarted = new SvgCanvasFiles({ mode: 'standalone', baseDir });
    expect((await restarted.readArtboardSvg(canvasId, nodeId)).content.toString()).toBe(oldSvg);
    expect((await restarted.get(canvasId)).revision).toBe(revision);
    expect(fs.existsSync(txPath)).toBe(false);
  });

  test.each([
    'foreign-canvas',
    'absolute-target',
    'absolute-backup',
    'drive-relative',
    'traversal-target',
    'traversal-backup',
    'nested-directory',
    'linked-directory',
  ])('rejects a %s journal before touching any journaled targets', async (variant) => {
    const outside = path.join(baseDir, 'elsewhere');
    fs.mkdirSync(outside);
    const sentinel = path.join(outside, nodeId + '.svg');
    fs.writeFileSync(sentinel, 'outside bytes');
    const backup = path.join(svgDir, backupName);
    fs.writeFileSync(backup, oldSvg);
    fs.writeFileSync(svgPath, newSvg);
    const valid = { subdir: 'svgs', fileName: nodeId + '.svg', existed: true, backupName };
    const invalid = {
      'foreign-canvas': undefined,
      'absolute-target': { subdir: 'svgs', fileName: sentinel, existed: false },
      'absolute-backup': {
        subdir: 'undo',
        fileName: nodeId + '.svg',
        existed: true,
        backupName: sentinel,
      },
      'drive-relative': { subdir: 'svgs', fileName: 'C:' + nodeId + '.svg', existed: false },
      'traversal-target': {
        subdir: 'svgs',
        fileName: '../../../elsewhere/' + nodeId + '.svg',
        existed: false,
      },
      'traversal-backup': {
        subdir: 'undo',
        fileName: nodeId + '.svg',
        existed: true,
        backupName: '../' + backupName,
      },
      'nested-directory': { subdir: 'svgs/nested', fileName: nodeId + '.svg', existed: false },
      'linked-directory': { subdir: 'undo', fileName: nodeId + '.svg', existed: false },
    }[variant];
    if (variant === 'linked-directory') {
      fs.symlinkSync(outside, path.join(baseDir, canvasId, 'undo'), 'junction');
    }
    if (invalid) journal([valid, invalid]);
    else journal([valid], '00000000-0000-4000-8000-000000000000');

    await expect(store.get(canvasId)).rejects.toMatchObject({
      code: variant === 'linked-directory' ? 'UNSAFE_PATH' : 'INVALID_TRANSACTION',
    });
    expect(fs.readFileSync(svgPath, 'utf8')).toBe(newSvg);
    expect(fs.readFileSync(sentinel, 'utf8')).toBe('outside bytes');
    expect(fs.readFileSync(backup, 'utf8')).toBe(oldSvg);
    expect(fs.existsSync(txPath)).toBe(true);
  });

  test.each(['target', 'backup', 'journal'])(
    'rejects a symbolic link in the %s path',
    async (kind) => {
      const outside = path.join(baseDir, 'outside');
      fs.mkdirSync(outside);
      const sentinel = path.join(outside, 'keep');
      fs.writeFileSync(sentinel, 'outside bytes');
      const backup = path.join(svgDir, backupName);
      journal([{ subdir: 'svgs', fileName: nodeId + '.svg', existed: true, backupName }]);
      if (kind === 'backup') {
        fs.symlinkSync(outside, backup, 'junction');
      } else {
        const link = kind === 'target' ? svgPath : txPath;
        fs.unlinkSync(link);
        fs.symlinkSync(outside, link, 'junction');
      }
      await expect(store.readArtboardSvg(canvasId, nodeId)).rejects.toMatchObject({
        code: 'INVALID_TRANSACTION',
      });
      expect(fs.readFileSync(sentinel, 'utf8')).toBe('outside bytes');
      expect(
        fs
          .lstatSync(kind === 'journal' ? txPath : kind === 'target' ? svgPath : backup)
          .isSymbolicLink()
      ).toBe(true);
    }
  );

  test.each(['same-process', 'external'])(
    'waits for an active %s reclaim lease before advancing its generation',
    async (owner) => {
      const token = 'live-reclaimer';
      const externalPid = absentPid - 1;
      const sameProcess = owner === 'same-process';
      const checked = jest.fn();
      let active = true;
      if (sameProcess) {
        // Simulate an in-flight token at the scanner. Public writes share a per-path queue.
        const has = Set.prototype.has;
        jest.spyOn(Set.prototype, 'has').mockImplementation(function (this: Set<unknown>, value) {
          if (value !== token) return has.call(this, value);
          checked();
          return active;
        });
      } else {
        const kill = process.kill.bind(process);
        jest.spyOn(process, 'kill').mockImplementation((pid, signal) => {
          if (pid !== externalPid) return kill(pid, signal);
          checked();
          return true;
        });
      }
      dropLock(lockPath, absentPid, 'dead-writer');
      dropLock(reclaimPath, sameProcess ? process.pid : externalPid, token);
      const claims = watchReclaimClaims();
      const camera = { left: 3, top: 5, scale: 1 };
      const saved = store.saveCamera(canvasId, camera);
      try {
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(checked).toHaveBeenCalled();
        expect(claims).toEqual([]);
        expect(JSON.parse(fs.readFileSync(lockPath, 'utf8')).token).toBe('dead-writer');
      } finally {
        if (sameProcess) active = false;
        else age(reclaimPath, 60_000);
        await saved;
      }
      await expect(saved).resolves.toMatchObject({ camera });
      expect(claims).toEqual([generation('dead-writer', 1)]);
      expect(fs.readdirSync(baseDir).filter((name) => name.includes('.lock'))).toEqual([]);
    }
  );

  test('retries immediately after EBUSY and ENOSPC leave a same-process generation unmarked', async () => {
    dropLock(lockPath, absentPid, 'dead-writer');
    const staleMain = fs.readFileSync(lockPath, 'utf8');
    const claims = watchReclaimClaims();
    const unlink = fs.unlinkSync.bind(fs);
    const write = fs.writeFileSync.bind(fs);
    let busy = true;
    let outOfSpace = true;
    jest.spyOn(fs, 'unlinkSync').mockImplementation((file) => {
      if (file === lockPath && busy) {
        busy = false;
        throw fileError('EBUSY');
      }
      return unlink(file);
    });
    jest.spyOn(fs, 'writeFileSync').mockImplementation((file, data, options) => {
      if (outOfSpace && typeof file === 'string' && file.startsWith(reclaimPath + '.abandoned.')) {
        expect(busy).toBe(false);
        expect(options).toMatchObject({ flag: 'wx' });
        outOfSpace = false;
        throw fileError('ENOSPC');
      }
      return write(file, data, options);
    });

    const camera = { left: 3, top: 5, scale: 1 };
    await expect(store.saveCamera(canvasId, camera)).rejects.toMatchObject({ code: 'ENOSPC' });
    expect(claims).toEqual([reclaimPath]);
    expect(fs.readFileSync(lockPath, 'utf8')).toBe(staleMain);
    expect(JSON.parse(fs.readFileSync(reclaimPath, 'utf8')).pid).toBe(process.pid);
    expect(fs.readdirSync(baseDir).filter((name) => name.includes('.abandoned.'))).toEqual([]);

    await expect(store.saveCamera(canvasId, camera)).resolves.toMatchObject({ camera });
    expect(claims).toEqual([reclaimPath, generation('dead-writer', 1)]);
    expect(fs.readdirSync(baseDir).filter((name) => name.includes('.lock'))).toEqual([]);
  });

  test('abandons an expired claim before attempting to unlink the main lock', async () => {
    dropLock(lockPath, absentPid, 'dead-writer');
    const claims = watchReclaimClaims();
    const now = Date.now.bind(Date);
    const kill = process.kill.bind(process);
    const unlink = fs.unlinkSync.bind(fs);
    let paused = false;
    let firstRemoval: string[] | undefined;
    jest.spyOn(Date, 'now').mockImplementation(() => now() + (paused ? 60_000 : 0));
    jest.spyOn(process, 'kill').mockImplementation((pid, signal) => {
      if (pid === absentPid && fs.existsSync(reclaimPath)) paused = true;
      return kill(pid, signal);
    });
    jest.spyOn(fs, 'unlinkSync').mockImplementation((file) => {
      if (file === lockPath && !firstRemoval) firstRemoval = [...claims];
      return unlink(file);
    });

    const camera = { left: 3, top: 5, scale: 1 };
    await expect(store.saveCamera(canvasId, camera)).resolves.toMatchObject({ camera });
    expect(firstRemoval).toEqual([reclaimPath, generation('dead-writer', 1)]);
    expect(fs.readdirSync(baseDir).filter((name) => name.includes('.lock'))).toEqual([]);
  });

  test.each(['dead-owner', 'old-corrupt', 'young-corrupt'])(
    'recovers a %s reclaim record only when stale',
    async (state) => {
      dropLock(lockPath, absentPid, 'dead-writer');
      if (state === 'dead-owner') dropLock(reclaimPath, absentPid, 'dead-reclaimer');
      else fs.writeFileSync(reclaimPath, '{"pid":');
      if (state === 'old-corrupt') age(reclaimPath);

      const saved = store.saveCamera(canvasId, { left: 3, top: 5, scale: 1 });
      if (state === 'young-corrupt') {
        try {
          await new Promise((resolve) => setTimeout(resolve, 50));
          expect(fs.readFileSync(reclaimPath, 'utf8')).toBe('{"pid":');
        } finally {
          age(reclaimPath);
          await saved;
        }
      }
      await expect(saved).resolves.toMatchObject({ camera: { left: 3 } });
      expect(fs.existsSync(reclaimPath)).toBe(false);
      expect(fs.existsSync(lockPath)).toBe(false);
    }
  );

  test.each(['retained', 'externally removed'])(
    'advances after a failed reclaim with the abandoned generation record %s',
    async (record) => {
      const next = generation('dead-writer', 1);
      const prefix = path.basename(reclaimPath, '.0') + '.';
      dropLock(lockPath, absentPid, 'dead-writer');
      const staleMain = fs.readFileSync(lockPath, 'utf8');
      const open = fs.openSync.bind(fs);
      const unlink = fs.unlinkSync.bind(fs);
      const claims: string[] = [];
      jest.spyOn(fs, 'openSync').mockImplementation((file, flags, mode) => {
        if (flags === 'wx' && typeof file === 'string' && path.basename(file).startsWith(prefix)) {
          if (!file.includes('.abandoned.')) claims.push(file);
        }
        return open(file, flags, mode);
      });
      let removalAttempts = 0;
      jest.spyOn(fs, 'unlinkSync').mockImplementation((file) => {
        if (file === lockPath && ++removalAttempts === 1) throw fileError('EACCES');
        return unlink(file);
      });

      const camera = { left: 3, top: 5, scale: 1 };
      await expect(store.saveCamera(canvasId, camera)).rejects.toMatchObject({ code: 'EACCES' });
      expect(claims).toEqual([reclaimPath]);
      expect(fs.readFileSync(lockPath, 'utf8')).toBe(staleMain);
      expect(fs.existsSync(reclaimPath)).toBe(true);
      if (record === 'externally removed') unlink(reclaimPath);

      await expect(store.saveCamera(canvasId, camera)).resolves.toMatchObject({ camera });
      expect(claims).toEqual([reclaimPath, next]);
      expect(fs.readdirSync(baseDir).filter((name) => name.startsWith(prefix))).toEqual([]);
      expect(fs.existsSync(lockPath)).toBe(false);
    }
  );

  test('cleans a predecessor marker published during stale main lock removal', async () => {
    dropLock(lockPath, absentPid, 'dead-writer');
    dropLock(reclaimPath, absentPid, 'dead-reclaimer');
    const markerKey = createHash('sha256').update('dead-reclaimer').digest('hex');
    const marker = reclaimPath + '.abandoned.' + markerKey;
    const unlink = fs.unlinkSync.bind(fs);
    let published = false;
    jest.spyOn(fs, 'unlinkSync').mockImplementation((file) => {
      if (file === lockPath && !published) {
        fs.writeFileSync(marker, '', { flag: 'wx' });
        published = true;
      }
      return unlink(file);
    });

    const camera = { left: 3, top: 5, scale: 1 };
    await expect(store.saveCamera(canvasId, camera)).resolves.toMatchObject({ camera });
    expect(published).toBe(true);
    expect(fs.readdirSync(baseDir).filter((name) => name.includes('.lock'))).toEqual([]);
  });

  test('a delayed contender cannot unlink a new main lock or its recovery generation', async () => {
    const next = generation('dead-writer', 1);
    const newGeneration = generation('new-writer');
    const activePid = absentPid - 1;
    const historical = generation('historical-writer');
    dropLock(lockPath, absentPid, 'dead-writer');
    dropLock(reclaimPath, absentPid, 'dead-reclaimer');
    dropLock(historical, absentPid, 'dead-history');
    age(historical);
    const open = fs.openSync.bind(fs);
    const unlink = fs.unlinkSync.bind(fs);
    const kill = process.kill.bind(process);
    let injected = false;
    let newOwnerAlive = true;
    jest.spyOn(process, 'kill').mockImplementation((pid, signal) => {
      if (pid === activePid) {
        if (newOwnerAlive) return true;
        throw fileError('ESRCH');
      }
      return kill(pid, signal);
    });
    jest.spyOn(fs, 'openSync').mockImplementation((file, flags, mode) => {
      if (!injected && file === next && flags === 'wx') {
        injected = true;
        expect(fs.existsSync(reclaimPath)).toBe(true);
        // The second reclaimer advances the same target, removes it, and finishes
        // before the delayed contender is allowed to perform its exclusive open.
        execFileSync(
          process.execPath,
          [
            '--require',
            'tsx/cjs',
            '-e',
            'const { SvgCanvasFiles } = require("./src/maker/svgEditor/files.ts");' +
              'new SvgCanvasFiles({ mode: "standalone", baseDir: process.argv[1] })' +
              '.saveCamera(process.argv[2], { left: 11, top: 12, scale: 1 })' +
              '.catch(error => { console.error(error); process.exitCode = 1; });',
            '--',
            baseDir,
            canvasId,
          ],
          { timeout: 6000 }
        );
        expect(fs.existsSync(reclaimPath)).toBe(false);
        expect(fs.existsSync(next)).toBe(false);
        dropLock(lockPath, activePid, 'new-writer');
        dropLock(newGeneration, activePid, 'new-reclaimer');
      }
      return open(file, flags, mode);
    });
    jest.spyOn(fs, 'unlinkSync').mockImplementation((file) => {
      if (injected && newOwnerAlive) {
        expect(file).not.toBe(lockPath);
        expect(file).not.toBe(newGeneration);
      }
      return unlink(file);
    });

    const saved = store.saveCamera(canvasId, { left: 3, top: 5, scale: 1 });
    try {
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(injected).toBe(true);
      expect(JSON.parse(fs.readFileSync(lockPath, 'utf8')).token).toBe('new-writer');
      expect(JSON.parse(fs.readFileSync(newGeneration, 'utf8')).token).toBe('new-reclaimer');
    } finally {
      newOwnerAlive = false;
      await saved;
    }
    expect(fs.readdirSync(baseDir).filter((name) => name.includes('.lock'))).toEqual([]);
  }, 15_000);

  test.each(['writer', 'reclaimer'])(
    'release preserves the %s lock after its token changes',
    async (owner) => {
      const changedPath = owner === 'writer' ? lockPath : reclaimPath;
      const rename = fs.renameSync.bind(fs);
      const unlink = fs.unlinkSync.bind(fs);
      let replaced = false;
      if (owner === 'writer') {
        jest.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
          if (to === docPath) {
            dropLock(changedPath, process.pid, 'replacement');
            replaced = true;
          }
          return rename(from, to);
        });
      } else {
        dropLock(lockPath, absentPid, 'dead-writer');
        jest.spyOn(fs, 'unlinkSync').mockImplementation((file) => {
          if (file === lockPath && !replaced) {
            expect(JSON.parse(fs.readFileSync(reclaimPath, 'utf8'))).toEqual({
              pid: process.pid,
              token: expect.any(String),
              createdAt: expect.any(Number),
            });
            dropLock(changedPath, process.pid, 'replacement');
            replaced = true;
          }
          return unlink(file);
        });
      }
      await store.saveCamera(canvasId, { left: 3, top: 5, scale: 1 });
      expect(replaced).toBe(true);
      expect(JSON.parse(fs.readFileSync(changedPath, 'utf8')).token).toBe('replacement');
    }
  );
});
