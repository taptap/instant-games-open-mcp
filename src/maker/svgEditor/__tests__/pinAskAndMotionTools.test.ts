import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  buildBatchReviewPrompt,
  buildKeyframeRepairPrompt,
  buildLiveKnobsCommitPrompt,
  buildReviewPrompt,
  buildStagePinPrompt,
  getTimelineReviewClipContext,
  originalPreviewId,
  reviewBranchTitle,
  safeJsonStringify,
  type TimelineReviewTarget,
} from '../client/qaPromptBuilder.js';
import { svgCanvasStyles } from '../styles.js';
import type { SvgArtboardNode, SvgCanvasDocument, SvgStampItem, SvgStampReview } from '../model.js';

jest.mock('../client/editorState.js', () => ({ qaStates: new Map(), state: { doc: null } }));
jest.mock('../client/editorDom.js', () => ({}));
jest.mock('../client/canvasPersistence.js', () => ({}));
jest.mock('../client/canvasSelection.js', () => ({
  getVisualZIndex: (doc: SvgCanvasDocument, id: string) => (doc.zOrder ?? []).indexOf(id),
}));
jest.mock('../client/camera.js', () => ({}));
jest.mock('../client/api.js', () => ({ showToast: jest.fn() }));
jest.mock('../client/editorView.js', () => ({}));
jest.mock('../client/workbenchShell.js', () => ({}));
jest.mock('../client/artboardView.js', () => ({}));

function readClientSource(file: string): string {
  return readFileSync(resolve(__dirname, '../client', file), 'utf8');
}

function clientSourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(directory, entry.name);
    return entry.isDirectory()
      ? clientSourceFiles(path)
      : /\.[jt]sx?$/.test(entry.name)
        ? [path]
        : [];
  });
}

function layerAttributes(attributes: Record<string, string>): Element {
  return { getAttribute: (name: string) => attributes[name] ?? null } as Element;
}

const node: SvgArtboardNode = {
  id: 'board-1',
  type: 'svg',
  title: '示例 · v3 · 返修 · v3 · 返修',
  x: 0,
  y: 0,
  width: 100,
  height: 100,
  viewBox: { minX: 0, minY: 0, width: 100, height: 100 },
  svgPath: 'svgs/board-1.svg',
  byteSize: 100,
  contentHash: 'a'.repeat(64),
};
const stamp: SvgStampItem = {
  id: 'review-1',
  type: 'stamp',
  stampId: 'revise',
  label: '返修',
  x: 15,
  y: 20,
  width: 20,
  height: 10,
};
const review: SvgStampReview = {
  targetNodeId: node.id,
  status: 'open',
  mode: 'in-place',
  round: 3,
  hitLayerId: 'lower-arm',
  relPoint: [0.125, 0.438],
  comment: '缩小手臂摆幅',
};

describe('SVG pin and parameter prompts', () => {
  test('an in-place prompt fits the pin evidence and edit path in a few lines', () => {
    const prompt = buildReviewPrompt({
      canvasId: 'canvas-1',
      canvasRevision: 16,
      node,
      stamp,
      review,
      hitLayerChain: ['figure', 'arm', 'lower-arm'],
      preview: { segmentId: 'walk', segmentLabel: '走路', timeMs: 240, speed: 0.25 },
      controlValues: { amplitude: 12, sway: false },
    });

    expect(prompt.split('\n').length).toBeLessThanOrEqual(9);
    expect(prompt.length).toBeLessThan(1000);
    expect(prompt).toContain('(12.5%, 43.8%)');
    expect(prompt).toContain('figure → arm → lower-arm');
    expect(prompt).toContain('走路 (walk) · 240ms · 0.25×');
    expect(prompt).toContain('{"amplitude":12,"sway":false}');
    expect(prompt).toContain('svg patch-layer');
    expect(prompt).toContain('svg set-pivots');
    expect(prompt).toContain('svg update --spec');
    expect(prompt).not.toContain('--placeholder');
  });

  test('only branch mode reserves a linked board and the output title has one suffix', () => {
    const branchReview: SvgStampReview = { ...review, mode: 'branch' };
    const entries = [{ node, stamp, review: branchReview }];
    const single = buildReviewPrompt(entries[0]);
    const batch = buildBatchReviewPrompt({ entries });

    expect(reviewBranchTitle('示例 · v3 · 返修 · 返修', 3)).toBe('示例 · v4 · 返修');
    expect(reviewBranchTitle('示例 · 返修说明', 3)).toBe('示例 · 返修说明 · v4 · 返修');
    for (const prompt of [single, batch]) {
      expect(prompt).toContain(
        'taptap-maker svg push --standalone --canvas-id "<画布ID>" --placeholder ' +
          '--review-id "review-1" --title "示例 · v4 · 返修" --link-from "board-1" --json'
      );
    }
  });

  test('formats the plugin host pin detail with zero coordinates and arbitrary animation state', () => {
    const prompt = buildStagePinPrompt({
      canvasId: 'canvas-1',
      stageId: 'stage-1',
      pluginId: 'preview-lab',
      xPct: 0,
      yPct: 0.625,
      targetId: 'joint',
      ancestorChain: ['figure', 'joint'],
      animState: { clip: 'walk', timeMs: 432, speed: 1.5 },
      params: { bounce: 0 },
      note: '保留此时亮度',
    });

    expect(prompt).toContain('canvas_id: canvas-1 · stage_id: stage-1 · plugin_id: preview-lab');
    expect(prompt).toContain('(0%, 62.5%) · joint · figure → joint');
    expect(prompt).toContain('{"clip":"walk","timeMs":432,"speed":1.5}');
    expect(prompt).toContain('{"bounce":0}');
    expect(prompt).toContain('保留此时亮度');
  });

  test('targets artboard defaults and stage defaults without losing false, zero, or empty values', () => {
    const artboard = buildLiveKnobsCommitPrompt({
      canvasId: 'canvas-1',
      nodeId: 'board-1',
      controls: { blink: false, pitch: 0, expression: '' },
    });
    expect(artboard).toContain('node_id: board-1');
    expect(artboard).toContain('controls {"blink":false,"pitch":0,"expression":""}');
    expect(artboard).toContain('spec.controls');

    const stage = buildLiveKnobsCommitPrompt({
      canvasId: 'canvas-1',
      stageId: 'stage-1',
      pluginId: 'preview-lab',
      params: { speed: 0.25 },
      note: '作为舞台初始状态',
    });
    expect(stage).toContain('stage_id: stage-1 · plugin_id: preview-lab');
    expect(stage).toContain('params {"speed":0.25}');
    expect(stage).toContain('作为舞台初始状态');
  });

  test('preview IDs recover source names and overlays are pointer transparent', () => {
    expect(originalPreviewId(layerAttributes({ id: 'ab_12aB34_lower-arm' }), '12aB-34')).toBe(
      'lower-arm'
    );
    expect(originalPreviewId(layerAttributes({ id: 'ab_group_lower-arm' }), '12aB-34')).toBe(
      'ab_group_lower-arm'
    );
    expect(
      originalPreviewId(
        layerAttributes({ id: 'ab_12aB34_ab_123_arm', 'data-orig-id': 'ab_123_arm' }),
        '12aB-34'
      )
    ).toBe('ab_123_arm');
    expect(svgCanvasStyles).toMatch(
      /\.artboard-onion-layer,\s+\.artboard-pivot-overlay\s*\{[^}]*pointer-events: none/
    );
    expect(svgCanvasStyles).toContain('[data-preview-flip-x="true"]');
    expect(svgCanvasStyles).toContain('scaleX(-1)');
  });
});

describe('SVG workbench review fixes', () => {
  let workflow: typeof import('../client/reviewWorkflow.js');
  let qaStates: Map<string, { values: Record<string, string | number | boolean> }>;
  const windowEvents = new EventTarget();

  beforeAll(() => {
    const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    Object.defineProperty(globalThis, 'window', { configurable: true, value: windowEvents });
    try {
      // The browser registers event listeners while evaluating the module.
      workflow = jest.requireActual('../client/reviewWorkflow.js');
      ({ qaStates } = jest.requireMock('../client/editorState.js'));
    } finally {
      if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
      else Reflect.deleteProperty(globalThis, 'window');
    }
  });

  test('rename actions share a keyboard and blur input and the entire client avoids native dialogs', () => {
    const dock = readClientSource('timelineDock.ts');
    const inspector = readClientSource('inspector.ts');
    const navigation = readClientSource('navigation.ts');
    const files = clientSourceFiles(resolve(__dirname, '../client'));
    expect(
      files.filter((file) => /\b(?:prompt|alert|confirm)\s*\(/.test(readFileSync(file, 'utf8')))
    ).toEqual([]);
    expect(dock).toMatch(/openInlineNameEditor\(\s*band,/);
    expect(dock).toMatch(/openInlineNameEditor\(\s*addSegBtn,/);
    expect(inspector).toMatch(/openInlineNameEditor\(\s*renameBtn,/);
    expect(navigation.match(/openInlineNameEditor\(\s*renBtn,/g)).toHaveLength(2);
    expect(inspector).toContain("finish(event.key === 'Enter', true)");
    expect(inspector).toContain("input.addEventListener('blur', () => finish(true))");
  });

  test('an overlapping pin picks the rendered top board even when its array entry is first', () => {
    const below = { ...node, id: 'behind' };
    const doc = { nodes: [node, below], zOrder: [below.id, node.id] } as SvgCanvasDocument;
    expect(workflow.findTargetNodeForPoint(doc, 40, 40)?.id).toBe(node.id);
    expect(workflow.findTargetNodeForPoint(doc, 110, 40)?.id).toBe(node.id);
  });

  test('the selected clip ID follows the pending review and both prompts when tracks share IDs', () => {
    const track = {
      id: 'pose',
      kind: 'transform',
      property: 'pose',
      targetId: 'arm',
      keys: [],
    } as const;
    const clipNode: SvgArtboardNode = {
      ...node,
      spec: {
        schema: 1,
        controls: [],
        timeline: {
          defaultAnimationId: 'idle',
          animations: [
            { id: 'idle', label: '待机', durationMs: 1000, tracks: [{ ...track, keys: [] }] },
            { id: 'walk', label: '行走', durationMs: 1000, tracks: [{ ...track, keys: [] }] },
          ],
        },
      },
    };
    const clip = getTimelineReviewClipContext(clipNode, 'walk');
    const timelineTarget: TimelineReviewTarget = { trackIds: ['pose'], atMs: 150, ...clip };
    expect(JSON.parse(JSON.stringify(timelineTarget))).toMatchObject({
      animationId: 'walk',
      animationLabel: '行走',
    });
    const queued = buildReviewPrompt({
      node: clipNode,
      stamp,
      review: { ...review, timelineTarget },
    });
    const copied = buildKeyframeRepairPrompt({
      node: clipNode,
      track: { ...track, keys: [] },
      keyIndex: 0,
      atMs: 150,
      ...clip,
    });
    for (const prompt of [queued, copied]) {
      expect(prompt).toContain('行走');
      expect(prompt).toContain('spec.timeline.animations[id="walk"].tracks');
      expect(prompt).not.toContain('id="idle"');
    }
    expect(getTimelineReviewClipContext(node, undefined)).toEqual({});
    const dock = readClientSource('timelineDock.ts');
    expect(dock).toMatch(
      /const timelineTarget: TimelineReviewTarget = \{[\s\S]*?\.\.\.clipContext/
    );
    expect(dock).toMatch(
      /const basePrompt = buildKeyframeRepairPrompt\(\{[\s\S]*?\.\.\.clipContext/
    );
  });

  test('only overrides are copied and project-scoped prompts include the current canvas and --target-dir', () => {
    const controlled: SvgArtboardNode = {
      ...node,
      spec: {
        schema: 1,
        controls: [
          { type: 'toggle', id: 'blink', label: 'Blink', defaultValue: true, bindings: [] },
          {
            type: 'slider',
            id: 'pan',
            label: 'Pan',
            defaultValue: 0,
            min: -1,
            max: 1,
            bindings: [],
          },
        ],
      },
    };
    qaStates.set(node.id, { values: { blink: false, pan: 0 } });
    try {
      const controls = workflow.snapshotControlValues(controlled, true);
      expect(controls).toEqual({ blink: false });
      expect(workflow.snapshotControlValues(controlled)).toEqual({ blink: false, pan: 0 });
      const scope = { canvasTitle: '参数画布', canvasId: 'canvas-1', projectKey: 'project-1' };
      const pins = buildStagePinPrompt({ ...scope, stageId: 'stage-1', params: controls });
      const knobs = buildLiveKnobsCommitPrompt({ ...scope, nodeId: node.id, controls });
      for (const prompt of [pins, knobs]) {
        expect(prompt).toContain('canvas_id: canvas-1');
        expect(prompt).toContain(
          '参数画布 · 项目画布 project-1（使用 --target-dir 指定对应项目根目录）'
        );
        expect(prompt).not.toContain('"pan"');
      }
      const standalone = buildStagePinPrompt({ stageId: 'stage-1' });
      expect(standalone).toContain('独立画布（使用 --standalone）');
      expect(standalone).not.toContain('--target-dir');
      expect(readClientSource('inspector.ts')).toContain('snapshotControlValues(current, true)');
    } finally {
      qaStates.delete(node.id);
    }
  });

  test('stage parameter serialization tolerates cycles, BigInt, repeated objects and oversized snapshots', () => {
    const shared = { speed: 0.25 };
    const params: Record<string, unknown> = { serial: 9007199254740993n, shared, repeated: shared };
    params.self = params;
    expect(JSON.parse(safeJsonStringify(params))).toEqual({
      serial: '9007199254740993',
      shared,
      repeated: shared,
      self: '[循环引用]',
    });
    expect(buildStagePinPrompt({ stageId: 'stage', params, animState: params })).toContain(
      '[循环引用]'
    );
    expect(buildLiveKnobsCommitPrompt({ stageId: 'stage', params })).toContain('9007199254740993');
    const large = safeJsonStringify({ payload: 'x'.repeat(5000) });
    expect(large.length).toBeLessThanOrEqual(4000);
    expect(large).toContain('[已截断]');
    expect(
      safeJsonStringify({
        get hidden() {
          throw new Error('failed getter');
        },
      })
    ).toContain('[无法序列化]');
  });

  test('pin and knobs prompts preserve complete JSON at 6 KiB and at the 32 KiB limit', () => {
    const overhead = Buffer.byteLength(JSON.stringify({ label: '', payload: '' }), 'utf8');
    for (const bytes of [6 * 1024, 32 * 1024]) {
      const params = { label: '动作', payload: 'x'.repeat(bytes - overhead - 6) };
      expect(Buffer.byteLength(JSON.stringify(params), 'utf8')).toBe(bytes);
      const pin = buildStagePinPrompt({ stageId: 'stage', params, animState: params });
      const knobs = buildLiveKnobsCommitPrompt({ stageId: 'stage', params });
      const controls = buildLiveKnobsCommitPrompt({ nodeId: 'board', controls: params });
      for (const [prompt, prefix] of [
        [pin, '参数 '],
        [pin, '预览 '],
        [knobs, 'params '],
        [controls, 'controls '],
      ]) {
        const json = prompt
          .split('\n')
          .find((line) => line.startsWith(prefix))
          ?.slice(prefix.length);
        expect(JSON.parse(json ?? '')).toEqual(params);
      }
    }
  });

  test('over-limit UTF-8 feedback is rejected before copying or reporting success', () => {
    const params = { payload: '动'.repeat(11 * 1024) };
    expect(JSON.stringify(params).length).toBeLessThan(32 * 1024);
    expect(Buffer.byteLength(JSON.stringify(params), 'utf8')).toBeGreaterThan(32 * 1024);
    expect(() => buildStagePinPrompt({ stageId: 'stage', params })).toThrow(/超过 32 KiB/);
    expect(() => buildStagePinPrompt({ stageId: 'stage', animState: params })).toThrow(
      /超过 32 KiB/
    );
    expect(() => buildLiveKnobsCommitPrompt({ stageId: 'stage', params })).toThrow(/超过 32 KiB/);
    expect(() => buildLiveKnobsCommitPrompt({ nodeId: 'board', controls: params })).toThrow(
      /超过 32 KiB/
    );

    const { showToast } = jest.requireMock('../client/api.js');
    const writeText = jest.fn();
    const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { clipboard: { writeText } },
    });
    try {
      for (const name of ['maker-stage-pin-feedback', 'maker-stage-knobs-commit']) {
        const event = new Event(name);
        Object.defineProperty(event, 'detail', { value: { stageId: 'stage', params } });
        windowEvents.dispatchEvent(event);
      }
      expect(writeText).not.toHaveBeenCalled();
      expect(showToast.mock.calls).toEqual([
        [expect.stringContaining('32 KiB'), 'error'],
        [expect.stringContaining('32 KiB'), 'error'],
      ]);
    } finally {
      if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator);
      else Reflect.deleteProperty(globalThis, 'navigator');
    }
  });

  test('LOD disposal writes playback rate before deleting the player and promotion reuses it', () => {
    const view = readClientSource('artboardView.ts');
    const dispose = view.slice(
      view.indexOf('function disposeLiveArtboard'),
      view.indexOf('function unloadColdPreview')
    );
    const mount = view.slice(
      view.indexOf('async function mountInlineSvg'),
      view.indexOf('export function reconcileArtboardLod')
    );
    expect(dispose).toMatch(/playbackRate: player\.speed[\s\S]*?timelinePlayers\.delete\(nodeId\)/);
    expect(mount).toMatch(
      /getArtboardDebugPreview\(node\.id\)\.playbackRate[\s\S]*?player\.setSpeed\(playbackRate\)/
    );
  });
});
