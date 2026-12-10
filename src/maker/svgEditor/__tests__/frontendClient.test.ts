import { createHash } from 'node:crypto';
import { Script } from 'node:vm';
import { getSvgEditorPageHtml } from '../page.js';
import { clipboardOffset, sortNodesByAssemblyDependencies } from '../client/clipboard.js';
import {
  clearControlVisibilityOverrides,
  flipLayerVisibility,
  isLayerHiddenState,
  pulseWeight,
  resetControls,
  toggleControl,
} from '../client/controlState.js';
import { advanceTimeline, NativeTimelinePlayer, timelineFrame } from '../client/timelinePlayer.js';
import {
  appendLaunchTokenToUrl,
  isStageNodeAllowed,
  resolveIframeSource,
} from '../client/pluginHost.js';
import { subscribeFrame, unsubscribeFrame } from '../client/frameTicker.js';
import {
  formatLayerTransform,
  hitTestArtboardLayerPath,
  isBlankArtboardPlaceholder,
  parseLayerTransformString,
  rewriteSpecLayerId,
  rewriteSvgReferencesForIdRename,
} from '../client/layerHelpers.js';
import { normalizeCustomStageUrl } from '../sandbox.js';
import {
  buildPausedVectorSvgMarkup,
  computeArtboardLodPlan,
  MAX_HOT_ARTBOARDS,
} from '../client/vectorLod.js';
import {
  computeWheelZoomFactor,
  createAdaptiveWheelClassifier,
  interpolateSpringProgress,
  nextTabConsumeState,
  sampleSpring,
} from '../client/spring.js';
import {
  collectConnectedChainEdgeIds,
  computeEdgeCurve,
  pickNaturalEdgeSides,
} from '../client/wireGeometry.js';
import type { SvgSandboxItem } from '../model.js';

test('bundles the modular client into one CSP-hashable script', () => {
  const inlineScripts = () =>
    Array.from(getSvgEditorPageHtml().matchAll(/<script>([\s\S]*?)<\/script>/gi));
  const scripts = inlineScripts();
  expect(scripts).toHaveLength(1);
  const source = scripts[0][1];
  expect(source).toContain('maker-svg-canvas-v1');
  expect(source).toContain('attachShadow');
  expect(source).toContain('canvas-updated');
  expect(source).not.toMatch(/__svgSandboxFactory|__MAKER_SVG_SCENE_SCRIPT__/);
  expect(source).not.toContain('\r');
  expect(() => new Script(source)).not.toThrow();
  const digest = (value: string) => createHash('sha256').update(value).digest('base64');
  expect(inlineScripts().map(([, script]) => digest(script))).toEqual([digest(source)]);
});

test('maps global timeline frames and clamps or wraps at segment boundaries', () => {
  expect(timelineFrame(400)).toBe(24);
  expect(timelineFrame(2000)).toBe(120);
  expect(timelineFrame(500, 24)).toBe(12);
  expect(advanceTimeline(500, 400, 800, true)).toEqual({ time: 500, ended: false });
  expect(advanceTimeline(800, 400, 800, true)).toEqual({ time: 400, ended: false });
  expect(advanceTimeline(1250, 400, 800, true)).toEqual({ time: 450, ended: false });
  expect(advanceTimeline(900, 400, 800, false)).toEqual({ time: 800, ended: true });
});

test('replays the same segment each time and freezes without resetting the requested playback', () => {
  jest.useFakeTimers();
  const request = jest.fn(() => 1);
  const cancel = jest.fn();
  Object.assign(globalThis, { requestAnimationFrame: request, cancelAnimationFrame: cancel });
  const animation = {
    currentTime: 200,
    playbackRate: 1,
    play: jest.fn(),
    pause: jest.fn(),
    effect: { getComputedTiming: () => ({ endTime: 2000 }) },
  };
  const svg = {
    getAnimations: jest.fn(() => [animation]),
    querySelectorAll: () => [],
  } as unknown as SVGSVGElement;
  try {
    const player = new NativeTimelinePlayer(svg, {
      defaultSegmentId: 'idle',
      segments: [{ id: 'idle', label: '循环', startMs: 400, endMs: 1200, loop: true }],
    });
    expect(svg.getAnimations).toHaveBeenCalledWith({ subtree: true });
    expect(animation.currentTime).toBe(1000);
    expect(animation.pause).toHaveBeenCalledTimes(1);
    player.setActivity(true, false);
    player.seek(840);
    expect(animation.currentTime).toBe(840);
    player.replay('idle');
    expect(animation.currentTime).toBe(400);
    player.seek(900);
    player.replay('idle');
    expect(animation.currentTime).toBe(400);
    player.setSpeed(0.5);
    expect(animation.playbackRate).toBe(0.5);
    jest.advanceTimersByTime(200);
    player.setActivity(true, true);
    expect(animation.currentTime).toBe(500);
    expect(player.playing).toBe(true);
    player.setActivity(false, false);
    expect(animation.currentTime).toBe(1000);
    player.setCoverTime(0);
    expect(animation.currentTime).toBe(0);
    player.setCoverTime(null);
    expect(animation.currentTime).toBe(1000);
    player.setActivity(true, false);
    expect(animation.currentTime).toBe(500);
    player.dispose();
    expect(cancel).toHaveBeenCalled();
  } finally {
    Reflect.deleteProperty(globalThis, 'requestAnimationFrame');
    Reflect.deleteProperty(globalThis, 'cancelAnimationFrame');
    jest.useRealTimers();
  }
});

test('centers mixed object bounds in the target viewport or nudges an in-view same-canvas copy', () => {
  const objects = [
    { x: -50, y: 20, width: 100, height: 80 },
    { x: 120, y: 50, width: 150, height: 160 },
    { x: -10, y: -20, width: 50, height: 100 },
  ];
  const viewport = { x: 400, y: -250, width: 1000, height: 600 };
  expect(clipboardOffset(objects, viewport, true)).toEqual({ x: 790, y: -45 });
  expect(clipboardOffset(objects, viewport, false)).toEqual({ x: 790, y: -45 });
  const local = { x: -200, y: -200, width: 600, height: 600 };
  expect(clipboardOffset(objects, local, false)).toEqual({ x: 28, y: 28 });
  expect(clipboardOffset(objects, local, true)).toEqual({ x: -10, y: 5 });
});

test('pulse returns to baseline, toggles alternate, and auto joints reset to zero', () => {
  expect(pulseWeight(0)).toBe(0);
  expect(pulseWeight(160)).toBe(1);
  expect(pulseWeight(320)).toBe(0);
  expect(pulseWeight(100, 200)).toBe(1);
  const values = { arm: 35, hidden: false };
  expect(toggleControl(values, 'hidden', false)).toBe(true);
  expect(toggleControl(values, 'hidden', false)).toBe(false);
  resetControls(
    values,
    [
      {
        id: 'arm',
        type: 'slider',
        label: '关节',
        min: -45,
        max: 45,
        defaultValue: 10,
        bindings: [],
      },
      { id: 'pulse', type: 'action', label: '触发' },
    ],
    true
  );
  expect(values).toEqual({ arm: 0, hidden: false });
});

test('resolves installed iframe entries and rejects non-HTTP custom addresses', () => {
  const stage: SvgSandboxItem = {
    id: 'demo',
    type: 'sandbox',
    x: 0,
    y: 0,
    width: 400,
    height: 240,
    spec: {
      schema: 1,
      sceneType: 'plugin-iframe',
      title: '演示',
      pluginId: 'demo',
      pluginEntry: 'dist/index.html',
    },
  };
  const url = (item: SvgSandboxItem) =>
    resolveIframeSource(
      '/api/svg-editor',
      'board',
      item,
      'modal',
      'http://127.0.0.1:3131/svg-editor/'
    );
  expect(url(stage)).toBe(
    'http://127.0.0.1:3131/api/svg-editor/canvases/board/plugins/demo/dist/index.html?stageId=demo&mode=modal'
  );
  stage.spec = {
    ...stage.spec,
    sceneType: 'custom-url',
    sceneUrl: 'http://127.0.0.1:43111/demo',
  };
  expect(url(stage)).toBe('http://127.0.0.1:43111/demo');
  stage.spec.sceneUrl = 'https://example.com/demo';
  expect(url(stage)).toBeUndefined();
  stage.spec.sceneUrl = 'javascript:void(0)';
  expect(url(stage)).toBeUndefined();
});

test('pastes an SVG and image as a new group, using the target image path', async () => {
  const spec = { schema: 1, controls: [], timeline: { fps: 30, durationMs: 2000 } };
  const node = {
    id: 'source-node',
    title: '海报',
    x: 30,
    y: 50,
    width: 180,
    height: 110,
    groupId: 'source-group',
    spec,
  };
  const document = {
    id: 'target',
    revision: 1,
    nodes: [] as unknown[],
    items: [] as unknown[],
    groups: [] as unknown[],
    edges: undefined as unknown[] | undefined,
  };
  const state = {
    doc: document,
    savingCount: 0,
    saveQueue: Promise.resolve(),
    canvasClipboard: {
      sourceCanvasId: 'source',
      nodeIds: [node.id],
      nodeMeta: [node],
      items: [
        {
          id: 'image',
          type: 'image',
          x: 230,
          y: 60,
          width: 80,
          height: 50,
          imagePath: 'old.png',
          groupId: 'source-group',
        },
      ],
      groups: [{ id: 'source-group', name: '海报素材' }],
      edges: [
        {
          id: 'edge-1',
          fromId: 'image',
          toId: 'source-node',
          label: '参考细化',
        },
      ],
    },
  };
  const requests: Array<[string, Record<string, unknown>]> = [];
  const apiJson = jest.fn(async (route: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    requests.push([route, body]);
    if (route.endsWith('/images/copy')) return { imagePath: 'new.png' };
    const imported = { ...node, ...body, id: 'new-node' };
    return { node: imported, canvas: { ...document, revision: 2, nodes: [imported] } };
  });
  const persist = jest.fn();
  const rawSvg = '<svg xmlns="http://www.w3.org/2000/svg"/>';
  const fetchSvg = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(rawSvg));
  try {
    let paste!: typeof import('../client/clipboardActions.js').pasteCanvasClipboard;
    jest.isolateModules(() => {
      jest.doMock('../client/editorState.js', () => ({
        state,
        apiBase: '/api/svg-editor',
        camera: { scale: 2 },
        ensureItems: () => state.doc.items,
        ensureEdges: () => (state.doc.edges ??= []),
        makeItemId: (prefix: string) => prefix + '-clone',
        selectedIds: new Set(),
        syncPrimarySelectedId: jest.fn(),
      }));
      jest.doMock('../client/editorDom.js', () => ({
        canvas: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }) },
      }));
      jest.doMock('../client/camera.js', () => ({ clientToWorld: () => [500, 700] }));
      jest.doMock('../client/canvasSelection.js', () => ({ pushUndoSnapshot: jest.fn() }));
      jest.doMock('../client/api.js', () => ({
        apiJson,
        setStatus: jest.fn(),
        showToast: jest.fn(),
      }));
      jest.doMock('../client/editorView.js', () => ({
        renderAll: jest.fn(),
        syncSelectionDom: jest.fn(),
      }));
      jest.doMock('../client/canvasPersistence.js', () => ({
        queueSave: persist,
        syncSummaryFromDoc: jest.fn(),
        mergeServerCanvasResponse: (serverDoc: typeof state.doc) => {
          state.doc = serverDoc;
          return true;
        },
      }));
      ({ pasteCanvasClipboard: paste } = require('../client/clipboardActions.js'));
    });
    await paste();
    expect(fetchSvg).toHaveBeenCalledWith(
      '/api/svg-editor/canvases/source/artboards/source-node/svg'
    );
    expect(requests).toEqual([
      [
        '/canvases/target/import',
        {
          content: rawSvg,
          title: '海报',
          x: 560,
          y: 795,
          width: 180,
          height: 110,
          spec,
          groupId: 'grp-clone',
          expectedRevision: 1,
        },
      ],
      ['/canvases/target/images/copy', { sourceCanvasId: 'source', imagePath: 'old.png' }],
    ]);
    expect(state.doc.items).toEqual([
      expect.objectContaining({ x: 760, y: 805, imagePath: 'new.png', groupId: 'grp-clone' }),
    ]);
    expect(state.doc.groups).toEqual([{ id: 'grp-clone', name: '海报素材 副本' }]);
    expect((state.doc as { edges?: unknown[] }).edges).toEqual([
      {
        id: 'edge-clone',
        fromId: 'image-clone',
        toId: 'new-node',
        label: '参考细化',
      },
    ]);
    expect(persist).toHaveBeenCalledTimes(1);
  } finally {
    fetchSvg.mockRestore();
  }
});

test('toggles normal, source-hidden, and child layers off and back on without sticking hidden', () => {
  const qa = {
    hiddenLayers: new Set<string>(),
    shownLayers: new Set<string>(),
    soloLayerId: 'arm' as string | null,
    values: { fx_toggle: false } as Record<string, string | boolean | number>,
  };
  const controls = [
    {
      id: 'fx_toggle',
      type: 'toggle' as const,
      label: '刀光',
      defaultValue: false,
      bindings: [{ kind: 'visibility' as const, targetIds: ['fx_slash'], mode: 'show' as const }],
    },
  ];

  // 1. Normal visible layer: hide -> live DOM becomes display:none -> show again -> visible!
  expect(
    flipLayerVisibility(qa, {
      key: 'hair_front',
      origId: 'hair_front',
      currentlyHidden: false,
      controls,
    })
  ).toBe(false);
  expect(qa.soloLayerId).toBeNull();
  expect(
    isLayerHiddenState({
      key: 'hair_front',
      origId: 'hair_front',
      sourceHidden: false,
      liveDisplayNone: true,
      hiddenLayers: qa.hiddenLayers,
      shownLayers: qa.shownLayers,
    })
  ).toBe(true);

  expect(
    flipLayerVisibility(qa, {
      key: 'hair_front',
      origId: 'hair_front',
      currentlyHidden: true,
      controls,
    })
  ).toBe(true);
  expect(
    isLayerHiddenState({
      key: 'hair_front',
      origId: 'hair_front',
      sourceHidden: false,
      liveDisplayNone: false,
      hiddenLayers: qa.hiddenLayers,
      shownLayers: qa.shownLayers,
    })
  ).toBe(false);

  // 2. Initially display="none" layer synced with 隐藏层快切 toggle: show -> hide -> show
  expect(
    flipLayerVisibility(qa, {
      key: 'fx_slash',
      origId: 'fx_slash',
      currentlyHidden: true,
      controls,
    })
  ).toBe(true);
  expect(qa.values.fx_toggle).toBe(true);
  expect(
    isLayerHiddenState({
      key: 'fx_slash',
      origId: 'fx_slash',
      sourceHidden: true,
      liveDisplayNone: false,
      hiddenLayers: qa.hiddenLayers,
      shownLayers: qa.shownLayers,
    })
  ).toBe(false);

  expect(
    flipLayerVisibility(qa, {
      key: 'fx_slash',
      origId: 'fx_slash',
      currentlyHidden: false,
      controls,
    })
  ).toBe(false);
  expect(qa.values.fx_toggle).toBe(false);

  // 3. Showing a child automatically clears runtime-hidden ancestors
  qa.hiddenLayers.add('upper_body');
  qa.hiddenLayers.add('arm_l');
  flipLayerVisibility(qa, {
    key: 'hand_l',
    origId: 'hand_l',
    ancestorKeys: ['arm_l', 'upper_body'],
    currentlyHidden: true,
  });
  expect(qa.hiddenLayers.has('upper_body')).toBe(false);
  expect(qa.hiddenLayers.has('arm_l')).toBe(false);

  clearControlVisibilityOverrides(qa, ['fx_slash', 'hair_front']);
  expect(qa.hiddenLayers.has('fx_slash')).toBe(false);
  expect(qa.shownLayers.has('hair_front')).toBe(false);
});

test('plans 3-tier vector LOD for 100 artboards with strict LRU hot cap and paused cold SVG blobs', () => {
  const nodes = Array.from({ length: 100 }, (_, idx) => ({
    id: `node_${idx}`,
    x: (idx % 10) * 360,
    y: Math.floor(idx / 10) * 360,
    width: 240,
    height: 240,
  }));
  // Viewport covers columns 0..3, rows 0..2 (12 artboards inside viewport)
  const viewportWorld = { x: 0, y: 0, width: 1200, height: 800 };
  const selectedIds = new Set(['node_0', 'node_1', 'node_2', 'node_3']);
  const plan = computeArtboardLodPlan({
    nodes,
    viewportWorld,
    selectedIds,
    hoveredId: 'node_11',
    hotLruIds: ['node_0', 'node_1', 'node_2', 'node_3'],
  });

  expect(plan.hotCount).toBe(MAX_HOT_ARTBOARDS);
  expect(plan.visibleCount).toBe(12);
  expect(plan.culledCount).toBe(88);
  // Hovered in-viewport artboard + two most recent LRU selected artboards win the 3 hot slots
  expect(plan.tiers.get('node_11')).toBe('hot-live');
  expect(plan.tiers.get('node_3')).toBe('hot-live');
  expect(plan.tiers.get('node_2')).toBe('hot-live');
  // Older selected artboards demote gracefully to sharp cold vector <img>
  expect(plan.tiers.get('node_0')).toBe('cold-img');
  expect(plan.tiers.get('node_1')).toBe('cold-img');
  // Offscreen artboards are culled
  expect(plan.tiers.get('node_99')).toBe('culled');

  const paused = buildPausedVectorSvgMarkup('<svg viewBox="0 0 64 64"><g id="icon"/></svg>');
  expect(paused).toContain('animation-play-state:paused!important');
  expect(paused.startsWith('<svg viewBox="0 0 64 64"><style>')).toBe(true);
});

test('samples 120Hz critically-damped springs, classifies mouse vs trackpad wheels, and latches Tab', () => {
  const norm = sampleSpring(0, 1);
  expect(norm.frames.length).toBeGreaterThan(10);
  expect(norm.frames[norm.frames.length - 1].x).toBe(1);
  const mid = interpolateSpringProgress(norm.frames, norm.durationMs * 0.5);
  expect(mid.value).toBeGreaterThan(0.7);
  expect(mid.done).toBe(false);
  expect(interpolateSpringProgress(norm.frames, norm.durationMs + 50)).toEqual({
    value: 1,
    done: true,
  });

  const classify = createAdaptiveWheelClassifier();
  // Notched mouse wheel -> zoom
  expect(classify({ deltaX: 0, deltaY: 100, deltaMode: 0 }, 1000)).toBe('zoom');
  // Trackpad smooth 2-finger scroll -> pan (and latches briefly for momentum tail)
  expect(classify({ deltaX: 4, deltaY: 12, deltaMode: 0 }, 2000)).toBe('pan');
  expect(classify({ deltaX: 0, deltaY: 48, deltaMode: 0 }, 2100)).toBe('pan');
  // Ctrl + wheel pinch -> zoom even during trackpad latch
  expect(classify({ deltaX: 0, deltaY: -8, deltaMode: 0, ctrlKey: true }, 2120)).toBe('zoom');
  // Shift + wheel -> horizontal pan
  expect(classify({ deltaX: 0, deltaY: 100, deltaMode: 0, shiftKey: true }, 3000)).toBe('pan');

  expect(computeWheelZoomFactor({ deltaY: -10, deltaMode: 0, ctrlKey: true })).toBeGreaterThan(
    computeWheelZoomFactor({ deltaY: -10, deltaMode: 0, ctrlKey: false })
  );

  expect(nextTabConsumeState('consume')).toBe('consumed');
  expect(nextTabConsumeState('keyup')).toBe('idle');
  expect(nextTabConsumeState('blur')).toBe('idle');
});

test('computes content-frame Bezier wires and highlights upstream/downstream chains cleanly', () => {
  const boxA = { x: 100, y: 200, width: 240, height: 240 };
  const boxB = { x: 500, y: 220, width: 240, height: 240 };
  const boxC = { x: 900, y: 200, width: 240, height: 240 };
  expect(pickNaturalEdgeSides(boxA, boxB)).toEqual({ fromSide: 'right', toSide: 'left' });
  const curve = computeEdgeCurve(boxA, boxB, { fromSide: 'right', toSide: 'left' });
  expect(curve.p0).toEqual({ x: 340, y: 320 });
  expect(curve.p1).toEqual({ x: 500, y: 340 });
  expect(curve.d).toMatch(/^M 340 320 C /);

  const edges = [
    { id: 'e_ab', fromId: 'a', toId: 'b' },
    { id: 'e_bc', fromId: 'b', toId: 'c' },
    { id: 'e_de', fromId: 'd', toId: 'e' },
  ];
  const highlighted = collectConnectedChainEdgeIds(edges, new Set(['b']));
  expect(Array.from(highlighted).sort()).toEqual(['e_ab', 'e_bc']);
  expect(highlighted.has('e_de')).toBe(false);
  void boxC;
});

test('auto-transitions from a one-shot timeline segment into nextSegmentId on completion', () => {
  let rafCallback: ((now: number) => void) | undefined;
  Object.assign(globalThis, {
    requestAnimationFrame: jest.fn((cb: (now: number) => void) => {
      rafCallback = cb;
      return 1;
    }),
    cancelAnimationFrame: jest.fn(),
  });
  const nowSpy = jest.spyOn(performance, 'now');
  nowSpy.mockReturnValue(1000);
  const animation = {
    currentTime: 0,
    playbackRate: 1,
    play: jest.fn(),
    pause: jest.fn(),
    effect: { getComputedTiming: () => ({ endTime: 1200 }) },
  };
  const svg = {
    getAnimations: () => [animation],
    querySelectorAll: () => [],
  } as unknown as SVGSVGElement;

  try {
    const player = new NativeTimelinePlayer(svg, {
      defaultSegmentId: 'intro',
      segments: [
        { id: 'intro', label: '展开', startMs: 0, endMs: 300, loop: false, nextSegmentId: 'loop' },
        { id: 'loop', label: '常驻', startMs: 300, endMs: 900, loop: true },
      ],
    });
    player.setActivity(true, false);
    expect(player.segment?.id).toBe('intro');
    nowSpy.mockReturnValue(1350);
    rafCallback?.(1350);
    expect(player.segment?.id).toBe('loop');
    expect(player.playing).toBe(true);
    expect(player.time).toBe(300);
    player.dispose();
  } finally {
    nowSpy.mockRestore();
    Reflect.deleteProperty(globalThis, 'requestAnimationFrame');
    Reflect.deleteProperty(globalThis, 'cancelAnimationFrame');
  }
});

test('frameTicker never schedules duplicate rAF loops when a subscriber re-subscribes inside a tick', () => {
  const scheduled: Array<(now: number) => void> = [];
  let nextId = 1;
  Object.assign(globalThis, {
    requestAnimationFrame: jest.fn((cb: (now: number) => void) => {
      scheduled.push(cb);
      return nextId++;
    }),
    cancelAnimationFrame: jest.fn(),
  });
  try {
    let ticks = 0;
    subscribeFrame('reentrant-a', () => {
      ticks += 1;
      if (ticks === 1) {
        unsubscribeFrame('reentrant-a');
        subscribeFrame('reentrant-b', () => {});
      }
    });
    expect(scheduled).toHaveLength(1);
    scheduled.shift()!(16);
    // Exactly ONE next rAF must be scheduled, never two parallel loops!
    expect(scheduled).toHaveLength(1);
    unsubscribeFrame('reentrant-b');
  } finally {
    unsubscribeFrame('reentrant-a');
    unsubscribeFrame('reentrant-b');
    Reflect.deleteProperty(globalThis, 'requestAnimationFrame');
    Reflect.deleteProperty(globalThis, 'cancelAnimationFrame');
  }
});

test('stage isolation distinguishes boundNodeIds: [] from undefined and enforces loopback custom URLs', () => {
  expect(isStageNodeAllowed(undefined, 'n1')).toBe(true);
  expect(isStageNodeAllowed([], 'n1')).toBe(false);
  expect(isStageNodeAllowed(['n2'], 'n1')).toBe(false);
  expect(isStageNodeAllowed(['n1', 'n2'], 'n1')).toBe(true);

  expect(normalizeCustomStageUrl('https://evil.example.com/stage')).toBeUndefined();
  expect(normalizeCustomStageUrl('//evil.example.com/stage')).toBeUndefined();
  expect(normalizeCustomStageUrl('http://127.0.0.1:8080/preview')).toBe(
    'http://127.0.0.1:8080/preview'
  );
  expect(normalizeCustomStageUrl('/local/stage.html')).toBe('/local/stage.html');

  const evilStage: SvgSandboxItem = {
    id: 'stage-evil',
    type: 'sandbox',
    x: 0,
    y: 0,
    width: 480,
    height: 320,
    spec: {
      schema: 1,
      title: '外部',
      sceneType: 'custom-url',
      sceneUrl: 'https://evil.example.com/embed',
    },
  };
  expect(
    resolveIframeSource('/api/svg-editor', 'c1', evilStage, 'modal', 'http://127.0.0.1:43111/')
  ).toBeUndefined();
});

test('layer helpers preserve complex transforms, rewrite spec IDs, render 111B icons, and hit-test shadow layers', () => {
  const tf = parseLayerTransformString(
    'translate(10 20) matrix(1 0.2 -0.2 1 5 6) skewX(12) rotate(15 32 32)'
  );
  expect(tf.tx).toBe(10);
  expect(tf.ty).toBe(20);
  expect(tf.rot).toBe(15);
  expect(tf.extraSegments).toEqual(['matrix(1 0.2 -0.2 1 5 6)', 'skewX(12)']);
  tf.tx = 25;
  expect(formatLayerTransform(tf)).toBe(
    'translate(25 20) matrix(1 0.2 -0.2 1 5 6) skewX(12) rotate(15 32 32)'
  );

  const rewritten = rewriteSpecLayerId(
    {
      schema: 1,
      source: 'explicit',
      controls: [
        {
          id: 'c1',
          type: 'toggle',
          label: '显隐',
          defaultValue: true,
          bindings: [{ kind: 'visibility', targetIds: ['old-id', 'other'], mode: 'show' }],
        },
      ],
      viewPresets: [{ id: 'vp1', label: '仅看', showOnlyLayerIds: ['old-id'] }],
    },
    'old-id',
    'new-id'
  );
  expect(rewritten?.changed).toBe(true);
  expect(rewritten?.spec.controls[0]).toMatchObject({
    bindings: [{ kind: 'visibility', targetIds: ['new-id', 'other'] }],
  });
  expect(rewritten?.spec.viewPresets?.[0].showOnlyLayerIds).toEqual(['new-id']);

  // 111-byte minimal valid icon SVG must NOT be treated as blank!
  expect(
    isBlankArtboardPlaceholder({
      byteSize: 111,
      layers: [],
      capabilities: {
        kind: 'static',
        hasLayers: false,
        hasPivots: false,
        hasAnimation: false,
        hasAffineClip: false,
        hasControls: false,
        hasAutoControls: false,
        pivotCount: 0,
        sealCount: 0,
        controlCount: 0,
        animationCount: 0,
        hiddenLayerCount: 0,
        specOrigin: 'none',
      },
    })
  ).toBe(false);

  // Genuine blank template SVG (empty <g id="layer-1">) IS a blank placeholder
  expect(
    isBlankArtboardPlaceholder({
      byteSize: 135,
      layers: [{ id: 'layer-1', tag: 'g', depth: 0, label: '图层 1' }],
      capabilities: {
        kind: 'static',
        hasLayers: true,
        hasPivots: false,
        hasAnimation: false,
        hasAffineClip: false,
        hasControls: false,
        hasAutoControls: false,
        pivotCount: 0,
        sealCount: 0,
        controlCount: 0,
        animationCount: 0,
        hiddenLayerCount: 0,
        specOrigin: 'none',
      },
    })
  ).toBe(true);

  // hitTestArtboardLayerPath skips [data-qa-overlay] and returns deepest [data-layer-path]
  const overlayEl = {
    closest: (sel: string) => (sel === '[data-qa-overlay]' ? overlayEl : null),
  } as unknown as Element;
  const leafEl = {
    closest: (sel: string) => (sel === '[data-layer-path]' ? leafEl : null),
    getAttribute: (name: string) => (name === 'data-layer-path' ? '0.2' : null),
  } as unknown as Element;
  expect(
    hitTestArtboardLayerPath(
      { shadowRoot: { elementsFromPoint: () => [overlayEl, leafEl] } },
      100,
      100
    )
  ).toBe('0.2');
});

test('J1/J9/J12/J20: preserves local layout on server merge, topologically sorts multi-hop assemblies, safely rewrites CSS/SMIL/spec IDs, and unifies Z-order', () => {
  // J12: transform relative order preserved when matrix precedes translate
  const tf = parseLayerTransformString('matrix(1 0.2 0 1 0 0) translate(10 20) skewX(5)');
  tf.tx = 30;
  expect(formatLayerTransform(tf)).toBe('matrix(1 0.2 0 1 0 0) translate(30 20) skewX(5)');

  // J12: CSS hex color #fff is NEVER corrupted when renaming id="fff" -> "hero", while selector, url(#fff), SMIL begin, and inline metadata spec ARE rewritten
  const makeFakeEl = (tagName: string, attrs: Record<string, string>, textContent = '') => {
    const map = new Map(Object.entries(attrs));
    return {
      tagName,
      textContent,
      get attributes() {
        return Array.from(map.entries()).map(([name, value]) => ({ name, value }));
      },
      getAttribute(name: string) {
        return map.get(name) ?? null;
      },
      setAttribute(name: string, value: string) {
        map.set(name, value);
      },
    };
  };
  const styleEl = makeFakeEl(
    'style',
    {},
    '#fff { fill: #fff; clip-path: url(#fff); } .outer { color: #fff; & #fff { fill: #fff; clip-path: url(#fff); } } @media (min-width: 1px) { #fff.active { stroke: #fff; } }'
  );
  const animEl = makeFakeEl('animate', { begin: 'fff.begin+0.2s; click', end: 'fff.end' });
  const metaEl = makeFakeEl(
    'metadata',
    { id: 'maker-spec' },
    JSON.stringify({
      schema: 1,
      controls: [
        {
          id: 'c1',
          type: 'slider',
          label: '眨眼',
          min: 0,
          max: 1,
          defaultValue: 0,
          bindings: [{ kind: 'affine-clip', targetSelector: '#fff', crossfadeTargetGroup: 'fff' }],
        },
      ],
    })
  );
  const prefixedStyleEl = makeFakeEl(
    'svg:style',
    {},
    '#\\66 ff, [id="fff"], [id="FFF" i], [id="FFF" s] { fill: #fff; mask: url("#fff" /*keep*/); } [data-id="fff"] { color: #fff; }'
  );
  const siblingVariantEl = makeFakeEl('g', { id: 'Fff' });
  const shapeEl = makeFakeEl('rect', {
    fill: 'url("#fff" /*keep*/)',
    style: 'clip-path: url("#fff" /*keep*/); --note: "url(#fff)"',
    'data-note': 'url(#fff)',
  });
  const rootEl = {
    tagName: 'svg',
    attributes: [],
    getAttribute: () => null,
    setAttribute: () => {},
    querySelectorAll: () => [styleEl, prefixedStyleEl, siblingVariantEl, shapeEl, animEl, metaEl],
  } as unknown as Element;
  rewriteSvgReferencesForIdRename(rootEl, 'fff', 'hero');
  expect(styleEl.textContent).toBe(
    '#hero { fill: #fff; clip-path: url(#hero); } .outer { color: #fff; & #hero { fill: #fff; clip-path: url(#hero); } } @media (min-width: 1px) { #hero.active { stroke: #fff; } }'
  );
  expect(prefixedStyleEl.textContent).toBe(
    '#hero, [id="hero"], :is([id="hero"], [id="Fff"]), [id="FFF" s] { fill: #fff; mask: url("#hero" /*keep*/); } [data-id="fff"] { color: #fff; }'
  );
  expect(shapeEl.getAttribute('fill')).toBe('url("#hero" /*keep*/)');
  expect(shapeEl.getAttribute('style')).toBe(
    'clip-path: url("#hero" /*keep*/); --note: "url(#fff)"'
  );
  expect(shapeEl.getAttribute('data-note')).toBe('url(#fff)');
  expect(animEl.getAttribute('begin')).toBe('hero.begin+0.2s; click');
  expect(animEl.getAttribute('end')).toBe('hero.end');
  expect(JSON.parse(metaEl.textContent)).toMatchObject({
    controls: [
      {
        bindings: [{ kind: 'affine-clip', targetSelector: '#hero', crossfadeTargetGroup: 'hero' }],
      },
    ],
  });

  // J9: multi-hop A -> B -> C topological dependency sort
  const ordered = sortNodesByAssemblyDependencies([
    { id: 'C', assembly: { parts: [{ sourceNodeId: 'B' }] } },
    { id: 'B', assembly: { parts: [{ sourceNodeId: 'A' }] } },
    { id: 'A' },
  ]);
  expect(ordered.map((n) => n.id)).toEqual(['A', 'B', 'C']);

  // J1 + J20: server merge preserves concurrent local drag AND unified Z-order places front artboard above image while keeping frames in background
  jest.isolateModules(() => {
    jest.dontMock('../client/canvasPersistence.js');
    jest.dontMock('../client/canvasSelection.js');
    jest.doMock('../client/editorState.js', () => ({
      apiBase: '/api/svg-editor',
      assemblyBaseByNode: new Map(),
      camera: { left: 0, top: 0, scale: 1 },
      dirtyCanvasAssemblyDraftNodes: new Map(),
      dirtyCanvasBaselines: new Map(),
      dirtyCanvasConflicts: new Map(),
      dirtyCanvasDrafts: new Map(),
      inlineCache: new Map(),
      qaStates: new Map(),
      rawSvgCache: new Map(),
      redoStack: [],
      runtimes: new Map(),
      selectedIds: new Set(),
      setSingleSelection: jest.fn(),
      state: { doc: null, summaries: [], editorInfo: { storageHint: 'test' } },
      syncPrimarySelectedId: jest.fn(),
      timelinePlayers: new Map(),
      undoStack: [],
    }));
    jest.doMock('../client/api.js', () => ({
      apiJson: jest.fn(),
      setStatus: jest.fn(),
      showToast: jest.fn(),
    }));
    jest.doMock('../client/canvasMenu.js', () => ({
      renderCanvasMenu: jest.fn(),
      setCanvasMenuOpen: jest.fn(),
    }));
    jest.doMock('../client/stage.js', () => ({
      pluginHost: { closeModal: jest.fn(), broadcast: jest.fn() },
    }));
    jest.doMock('../client/camera.js', () => ({
      cancelCameraAnimation: jest.fn(),
      fitAllNodes: jest.fn(),
      getViewportWorldRect: () => null,
      originX: () => 0,
      originY: () => 0,
    }));
    jest.doMock('../client/editorDom.js', () => ({
      emptyTutorialCanvasBtn: {},
      newCanvasBtn: {},
      openTutorialCanvasBtn: {},
      world: { querySelectorAll: () => [] },
    }));
    jest.doMock('../client/editorView.js', () => ({
      renderAll: jest.fn(),
      syncSelectionDom: jest.fn(),
    }));
    jest.doMock('../client/vectorLod.js', () => ({ clearVectorBlobPool: jest.fn() }));
    jest.doMock('../client/artboardView.js', () => ({ resetArtboardLodState: jest.fn() }));
    jest.doMock('../client/assembly.js', () => ({
      exitAssemblyEditMode: jest.fn(),
      openComposePanel: jest.fn(),
    }));
    jest.doMock('../client/inspector.js', () => ({ setInspectorOpen: jest.fn() }));
    jest.doMock('../client/dialogs.js', () => ({ openSpecDocModal: jest.fn() }));
    jest.doMock('../client/clipboardActions.js', () => ({ duplicateSelected: jest.fn() }));
    jest.doMock('../client/toolbar.js', () => ({ appendArrowStyles: jest.fn() }));
    const { mergeServerCanvasDoc } =
      require('../client/canvasPersistence.js') as typeof import('../client/canvasPersistence.js');
    const { getVisualZIndex } =
      require('../client/canvasSelection.js') as typeof import('../client/canvasSelection.js');

    const localDoc: import('../model.js').SvgCanvasDocument = {
      schema: 1,
      id: 'c1',
      title: 'T',
      revision: 3,
      updatedAt: '2026-01-01T00:00:00Z',
      camera: { left: 0, top: 0, scale: 1 },
      nodes: [
        {
          id: 'n1',
          type: 'svg',
          title: 'Dragged',
          x: 500,
          y: 300,
          width: 120,
          height: 120,
          svgPath: 'c1/svgs/n1.svg',
          viewBox: { minX: 0, minY: 0, width: 120, height: 120 },
          byteSize: 80,
          contentHash: 'old-hash',
        },
      ],
      items: [
        { id: 'frm-1', type: 'frame', x: 0, y: 0, width: 600, height: 400, title: 'F' },
        {
          id: 'img-1',
          type: 'image',
          x: 10,
          y: 10,
          width: 100,
          height: 100,
          imagePath: 'a.png',
          naturalWidth: 100,
          naturalHeight: 100,
        },
      ],
      zOrder: ['img-1', 'n1'],
    };
    const serverDoc: import('../model.js').SvgCanvasDocument = {
      ...localDoc,
      revision: 4,
      nodes: [
        { ...localDoc.nodes[0], x: 0, y: 0, contentHash: 'new-hash' },
        { ...localDoc.nodes[0], id: 'n2', x: 200, y: 0, contentHash: 'n2-hash' },
      ],
    };
    const merged = mergeServerCanvasDoc(localDoc, serverDoc, true, { addedNodeIds: ['n2'] });
    expect(merged.revision).toBe(4);
    expect(merged.nodes[0].x).toBe(500);
    expect(merged.nodes[0].y).toBe(300);
    expect(merged.nodes[0].contentHash).toBe('new-hash');
    expect(merged.nodes.map((n) => n.id)).toEqual(['n1', 'n2']);
    expect(getVisualZIndex(localDoc, 'n1')).toBeGreaterThan(
      getVisualZIndex(localDoc, 'img-1', 'image')
    );
    expect(getVisualZIndex(localDoc, 'frm-1', 'frame')).toBeLessThan(
      getVisualZIndex(localDoc, 'img-1', 'image')
    );
  });
});

test('T5: protects debounced assembly drafts from SSE refresh and rebases stashed conflict drafts on activateCanvas', async () => {
  const apiJsonMock = jest.fn();
  const setStatusMock = jest.fn();
  const showToastMock = jest.fn();
  const renderAllMock = jest.fn();
  const syncSelectionDomMock = jest.fn();
  const assemblyDraftNodes = new Set<string>();
  const assemblyBaseByNode = new Map<string, unknown>();
  const dirtyCanvasAssemblyDraftNodes = new Map<string, Set<string>>();
  const dirtyCanvasBaselines = new Map<string, import('../model.js').SvgCanvasDocument>();
  const dirtyCanvasConflicts = new Map<
    string,
    import('../client/editorState.js').CanvasMergeConflict[]
  >();
  const dirtyCanvasDrafts = new Map<string, import('../model.js').SvgCanvasDocument>();
  const stateObj: Record<string, unknown> = {
    doc: null,
    summaries: [],
    editorInfo: { storageHint: 'local' },
    canvasNavGen: 1,
    refreshingCanvas: false,
    savingCount: 0,
    layoutDirty: false,
    hasDirtyLocalEdits: false,
    interaction: null,
    pendingRemoteRevision: 0,
    layoutEditGen: 0,
    selectedId: null,
    lastCameraSignature: '',
    lastSelectionSignature: '',
    eventStream: null,
    saveQueue: Promise.resolve(),
  };

  let persistenceMod!: typeof import('../client/canvasPersistence.js');
  jest.isolateModules(() => {
    jest.dontMock('../client/canvasPersistence.js');
    jest.doMock('../client/editorState.js', () => ({
      apiBase: '/api/svg-editor',
      assemblyBaseByNode,
      assemblyDraftNodes,
      assemblyEditGenByNode: new Map(),
      camera: { left: 0, top: 0, scale: 1 },
      dirtyCanvasAssemblyDraftNodes,
      dirtyCanvasBaselines,
      dirtyCanvasConflicts,
      dirtyCanvasDrafts,
      inlineCache: new Map(),
      qaStates: new Map(),
      rawSvgCache: new Map(),
      redoStack: [],
      runtimes: new Map(),
      selectedIds: new Set<string>(),
      setSingleSelection: jest.fn((id: string | null) => {
        stateObj.selectedId = id;
      }),
      state: stateObj,
      syncPrimarySelectedId: jest.fn(),
      timelinePlayers: new Map(),
      undoStack: [],
    }));
    jest.doMock('../client/api.js', () => ({
      apiJson: apiJsonMock,
      setStatus: setStatusMock,
      showToast: showToastMock,
    }));
    jest.doMock('../client/canvasMenu.js', () => ({
      renderCanvasMenu: jest.fn(),
      setCanvasMenuOpen: jest.fn(),
    }));
    jest.doMock('../client/stage.js', () => ({
      pluginHost: { closeModal: jest.fn(), broadcast: jest.fn() },
    }));
    jest.doMock('../client/camera.js', () => ({
      cancelCameraAnimation: jest.fn(),
      fitAllNodes: jest.fn(),
      getViewportWorldRect: () => null,
    }));
    jest.doMock('../client/editorDom.js', () => ({
      emptyTutorialCanvasBtn: {},
      newCanvasBtn: {},
      openTutorialCanvasBtn: {},
      world: { querySelectorAll: () => [] },
    }));
    jest.doMock('../client/canvasSelection.js', () => ({
      syncUndoButtons: jest.fn(),
    }));
    jest.doMock('../client/editorView.js', () => ({
      renderAll: renderAllMock,
      syncSelectionDom: syncSelectionDomMock,
    }));
    jest.doMock('../client/vectorLod.js', () => ({ clearVectorBlobPool: jest.fn() }));
    jest.doMock('../client/artboardView.js', () => ({ resetArtboardLodState: jest.fn() }));
    persistenceMod =
      require('../client/canvasPersistence.js') as typeof import('../client/canvasPersistence.js');
  });

  const makeNode = (
    id: string,
    x: number,
    contentHash: string
  ): import('../model.js').SvgArtboardNode => ({
    id,
    type: 'svg',
    title: id,
    x,
    y: 0,
    width: 120,
    height: 120,
    svgPath: `c1/svgs/${id}.svg`,
    viewBox: { minX: 0, minY: 0, width: 120, height: 120 },
    byteSize: 100,
    contentHash,
  });

  const draftDoc: import('../model.js').SvgCanvasDocument = {
    schema: 1,
    id: 'c1',
    title: 'Canvas 1',
    revision: 2,
    updatedAt: '2026-01-01T00:00:00Z',
    camera: { left: 0, top: 0, scale: 1 },
    nodes: [
      {
        ...makeNode('asm1', 420, 'hash-old'),
        assembly: {
          width: 120,
          height: 120,
          parts: [{ id: 'p1', sourceNodeId: 'src1', x: 18, y: 24, scale: 1, rotation: 0 }],
        },
      },
    ],
    edges: [],
  };

  // Part 1: SSE refreshCanvasRevision must NOT clobber active debounced assemblyDraftNodes
  stateObj.doc = draftDoc;
  stateObj.pendingRemoteRevision = 5;
  assemblyDraftNodes.add('asm1');
  await persistenceMod.refreshCanvasRevision();
  expect(apiJsonMock).not.toHaveBeenCalled();
  expect((stateObj.doc as import('../model.js').SvgCanvasDocument).revision).toBe(2);
  expect(
    (stateObj.doc as import('../model.js').SvgCanvasDocument).nodes[0].assembly?.parts[0].x
  ).toBe(18);

  // Part 2: activateCanvas switching back to a canvas with a stashed older draft performs 3-way merge
  // preserving non-conflicting remote item additions/deletions alongside A's local artboard move!
  assemblyDraftNodes.clear();
  const baseDoc: import('../model.js').SvgCanvasDocument = {
    schema: 1,
    id: 'c1',
    title: 'Canvas 1',
    revision: 2,
    updatedAt: '2026-01-01T00:00:00Z',
    camera: { left: 0, top: 0, scale: 1 },
    nodes: [makeNode('asm1', 0, 'hash-old'), makeNode('removed-remotely', 100, 'hash-rm')],
    items: [
      {
        id: 'img-base',
        type: 'image',
        x: 10,
        y: 10,
        width: 80,
        height: 80,
        imagePath: 'base.png',
        naturalWidth: 80,
        naturalHeight: 80,
      },
      {
        id: 'note-local-del',
        type: 'note',
        x: 20,
        y: 20,
        width: 120,
        height: 80,
        text: 'To delete locally',
        color: '#fef08a',
      },
    ],
    edges: [],
  };
  const draftDocWithBase: import('../model.js').SvgCanvasDocument = {
    ...structuredClone(baseDoc),
    nodes: [
      {
        ...makeNode('asm1', 420, 'hash-old'),
        assembly: draftDoc.nodes[0].assembly,
      },
      makeNode('removed-remotely', 100, 'hash-rm'),
    ],
    // A deleted note-local-del locally and kept img-base untouched
    items: [baseDoc.items![0]],
  };
  dirtyCanvasBaselines.set('c1', structuredClone(baseDoc));
  dirtyCanvasDrafts.set('c1', structuredClone(draftDocWithBase));
  stateObj.doc = {
    ...draftDoc,
    id: 'c2',
    title: 'Canvas 2',
    nodes: [makeNode('other', 0, 'other-hash')],
  };
  stateObj.layoutDirty = false;
  stateObj.hasDirtyLocalEdits = false;
  const latestRemote: import('../model.js').SvgCanvasDocument = {
    schema: 1,
    id: 'c1',
    title: 'Canvas 1',
    revision: 6,
    updatedAt: '2026-01-02T00:00:00Z',
    camera: { left: 0, top: 0, scale: 1 },
    // B removed `removed-remotely`, updated asm1 contentHash, and added `remote-added`, `img-remote`, `sticky-remote`
    nodes: [makeNode('asm1', 0, 'hash-new'), makeNode('remote-added', 260, 'hash-remote')],
    items: [
      baseDoc.items![0],
      baseDoc.items![1],
      {
        id: 'img-remote',
        type: 'image',
        x: 300,
        y: 10,
        width: 120,
        height: 90,
        imagePath: 'remote.png',
        naturalWidth: 120,
        naturalHeight: 90,
      },
      {
        id: 'sticky-remote',
        type: 'note',
        x: 450,
        y: 10,
        width: 140,
        height: 90,
        text: 'Remote note',
        color: '#bfdbfe',
      },
    ],
    edges: [{ id: 'e-remote', fromId: 'asm1', toId: 'remote-added' }],
  };

  const prevEventSource = (globalThis as Record<string, unknown>).EventSource;
  (globalThis as Record<string, unknown>).EventSource = class {
    addEventListener() {}
    close() {}
  };
  try {
    persistenceMod.activateCanvas(latestRemote, false);
    const active = stateObj.doc as import('../model.js').SvgCanvasDocument;
    expect(active.revision).toBe(6);
    expect(active.nodes.find((n) => n.id === 'asm1')?.x).toBe(420);
    expect(active.nodes.find((n) => n.id === 'asm1')?.contentHash).toBe('hash-new');
    // Remote deletion of untouched node is respected; remote new node is kept
    expect(active.nodes.map((n) => n.id)).toEqual(['asm1', 'remote-added']);
    // Local deletion of untouched sticky is preserved; remote new image & sticky are preserved!
    expect((active.items ?? []).map((i) => i.id)).toEqual([
      'img-base',
      'img-remote',
      'sticky-remote',
    ]);
    expect(active.edges?.map((e) => e.id)).toEqual(['e-remote']);
    expect(stateObj.layoutDirty).toBe(true);
    expect(stateObj.hasDirtyLocalEdits).toBe(true);
    expect(dirtyCanvasDrafts.get('c1')?.revision).toBe(6);
    expect(dirtyCanvasBaselines.get('c1')?.revision).toBe(6);
    expect(setStatusMock).toHaveBeenCalledWith(
      '已基于远端最新版本合并本地草稿，可继续保存',
      'error'
    );
    expect(showToastMock).toHaveBeenCalled();

    // Part 3: T5 round-5 paths:
    // (a) A deletes item B while remote edits item B -> conflict intent persisted in dirtyCanvasConflicts
    // (b) A has uncommitted assembly offset stashed across canvas switch while remote only adds a note -> assembly offset preserved
    const baseAsmDoc: import('../model.js').SvgCanvasDocument = {
      schema: 1,
      id: 'c3',
      title: 'Canvas 3',
      revision: 1,
      updatedAt: '2026-01-01T00:00:00Z',
      camera: { left: 0, top: 0, scale: 1 },
      nodes: [
        {
          ...makeNode('asm3', 0, 'h3'),
          assembly: {
            width: 120,
            height: 120,
            parts: [{ id: 'p1', sourceNodeId: 'src', x: 0, y: 0, scale: 1, rotation: 0 }],
          },
        },
      ],
      items: [
        {
          id: 'note-conflict',
          type: 'note',
          x: 10,
          y: 10,
          width: 100,
          height: 80,
          text: 'Original',
          color: '#fef08a',
        },
      ],
    };
    const draftAsmDoc: import('../model.js').SvgCanvasDocument = {
      ...structuredClone(baseAsmDoc),
      nodes: [
        {
          ...baseAsmDoc.nodes[0],
          assembly: {
            width: 120,
            height: 120,
            parts: [{ id: 'p1', sourceNodeId: 'src', x: 77, y: 88, scale: 1, rotation: 0 }],
          },
        },
      ],
      items: [], // A deleted note-conflict
    };
    dirtyCanvasBaselines.set('c3', structuredClone(baseAsmDoc));
    dirtyCanvasDrafts.set('c3', structuredClone(draftAsmDoc));
    dirtyCanvasAssemblyDraftNodes.set('c3', new Set(['asm3']));
    const remoteAsmDoc: import('../model.js').SvgCanvasDocument = {
      ...structuredClone(baseAsmDoc),
      revision: 3,
      items: [
        {
          id: 'note-conflict',
          type: 'note',
          x: 10,
          y: 10,
          width: 100,
          height: 80,
          text: 'Edited on remote',
          color: '#fef08a',
        },
        {
          id: 'note-added',
          type: 'note',
          x: 200,
          y: 10,
          width: 100,
          height: 80,
          text: 'Added on remote',
          color: '#bfdbfe',
        },
      ],
    };
    persistenceMod.activateCanvas(remoteAsmDoc, false);
    const active3 = stateObj.doc as import('../model.js').SvgCanvasDocument;
    expect(active3.nodes[0].assembly?.parts[0].x).toBe(77);
    expect(assemblyDraftNodes.has('asm3')).toBe(true);
    expect((active3.items ?? []).map((i) => i.id)).toEqual(['note-conflict', 'note-added']);
    expect(dirtyCanvasConflicts.get('c3')).toEqual([
      {
        entityType: 'item',
        id: 'note-conflict',
        kind: 'local-delete-vs-remote-edit',
        localIntent: 'delete',
      },
    ]);

    // (c) Layout PUT deletes an item; before PUT resolves, A undoes the deletion locally ->
    // PUT response merges against sentDoc (not older server baseline) so the restored item survives!
    const preDeleteDoc: import('../model.js').SvgCanvasDocument = {
      schema: 1,
      id: 'c4',
      title: 'Canvas 4',
      revision: 1,
      updatedAt: '2026-01-01T00:00:00Z',
      camera: { left: 0, top: 0, scale: 1 },
      nodes: [makeNode('n4', 0, 'h4')],
      items: [
        {
          id: 'note-restore',
          type: 'note',
          x: 10,
          y: 10,
          width: 100,
          height: 80,
          text: 'Keep me',
          color: '#fef08a',
        },
      ],
    };
    assemblyDraftNodes.clear();
    dirtyCanvasDrafts.delete('c4');
    dirtyCanvasBaselines.set('c4', structuredClone(preDeleteDoc));
    stateObj.doc = { ...structuredClone(preDeleteDoc), items: [] };
    stateObj.layoutDirty = true;
    stateObj.hasDirtyLocalEdits = true;
    stateObj.layoutEditGen = 1;
    let resolvePut!: (v: { canvas: import('../model.js').SvgCanvasDocument }) => void;
    apiJsonMock.mockImplementationOnce(
      () =>
        new Promise<{ canvas: import('../model.js').SvgCanvasDocument }>((res) => {
          resolvePut = res;
        })
    );
    const putPromise = persistenceMod.queueSave();
    await Promise.resolve();
    // While PUT (with items: []) is in flight, A undoes the deletion and restores note-restore!
    (stateObj.doc as import('../model.js').SvgCanvasDocument).items = structuredClone(
      preDeleteDoc.items
    );
    stateObj.layoutEditGen = 2;
    resolvePut({ canvas: { ...structuredClone(preDeleteDoc), revision: 2, items: [] } });
    await putPromise;
    expect(
      ((stateObj.doc as import('../model.js').SvgCanvasDocument).items ?? []).map((i) => i.id)
    ).toEqual(['note-restore']);
  } finally {
    if (prevEventSource === undefined) {
      Reflect.deleteProperty(globalThis, 'EventSource');
    } else {
      (globalThis as Record<string, unknown>).EventSource = prevEventSource;
    }
  }
});

test('T6: StableLayerRef binds sourceContentHash so anonymous layers refuse reordered sibling edits after content change', () => {
  type MockEl = {
    tagName: string;
    attrs: Map<string, string>;
    children: MockEl[];
    parentElement: MockEl | null;
    getAttribute(name: string): string | null;
    hasAttribute(name: string): boolean;
    querySelector(sel: string): MockEl | null;
    querySelectorAll(sel: string): MockEl[];
  };
  const makeEl = (
    tagName: string,
    attrs: Record<string, string> = {},
    children: MockEl[] = []
  ): MockEl => {
    const map = new Map(Object.entries(attrs));
    const el: MockEl = {
      tagName,
      attrs: map,
      children,
      parentElement: null,
      getAttribute: (name) => map.get(name) ?? null,
      hasAttribute: (name) => map.has(name),
      querySelector(sel) {
        return this.querySelectorAll(sel)[0] ?? null;
      },
      querySelectorAll(sel) {
        const out: MockEl[] = [];
        const matchAttr = sel.match(/^\[([a-zA-Z0-9_-]+)="(.+)"\]$/);
        const walk = (node: MockEl) => {
          for (const child of node.children) {
            if (matchAttr) {
              const expected = matchAttr[2].replace(/\\"/g, '"').replace(/\\\\/g, '\\');
              if (child.getAttribute(matchAttr[1]) === expected) out.push(child);
            }
            walk(child);
          }
        };
        walk(this);
        return out;
      },
    };
    for (const c of children) c.parentElement = el;
    return el;
  };

  let layersMod!: typeof import('../client/layers.js');
  jest.isolateModules(() => {
    jest.dontMock('../client/layers.js');
    jest.dontMock('../client/controlsRuntime.js');
    jest.doMock('../client/editorDom.js', () => ({
      inspectorBody: {},
      makeSvgIcon: jest.fn(),
      world: { querySelector: () => null },
    }));
    jest.doMock('../client/artboardView.js', () => ({
      artboardSvg: jest.fn(),
      rawSvgUrl: jest.fn(),
      renderArtboards: jest.fn(),
    }));
    jest.doMock('../client/canvasPersistence.js', () => ({
      mergeServerCanvasResponse: jest.fn(),
      runSerializedMutation: jest.fn(),
      scheduleSelectionSave: jest.fn(),
    }));
    jest.doMock('../client/canvasSelection.js', () => ({
      pushSvgContentUndo: jest.fn(),
      registerSvgUndoCommitter: jest.fn(),
      undo: jest.fn(),
    }));
    jest.doMock('../client/inspector.js', () => ({
      applyViewPreset: jest.fn(),
      renderInspector: jest.fn(),
      setInspectorOpen: jest.fn(),
    }));
    jest.doMock('../client/api.js', () => ({
      apiJson: jest.fn(),
      setStatus: jest.fn(),
      showToast: jest.fn(),
    }));
    jest.doMock('../client/customSelect.js', () => ({ mountCustomSelect: jest.fn() }));
    layersMod = require('../client/layers.js') as typeof import('../client/layers.js');
  });

  const rectA = makeEl('rect', { 'data-tag': 'A', 'data-raw-layer-path': '0' });
  const rectB = makeEl('rect', { 'data-tag': 'B', 'data-raw-layer-path': '1' });
  const named = makeEl('g', { id: 'hero_head', 'data-orig-id': 'hero_head' });
  const svgV1 = makeEl('svg', {}, [rectA, rectB, named]);

  const anonRef = layersMod.captureStableLayerRef(
    {
      path: '0',
      id: '',
      tag: 'rect',
      el: rectA as unknown as Element,
      siblingCount: 3,
    },
    'hash-v1'
  );
  const namedRef = layersMod.captureStableLayerRef(
    {
      path: '2',
      id: 'hero_head',
      tag: 'g',
      el: named as unknown as Element,
      siblingCount: 3,
    },
    'hash-v1'
  );

  // Same contentHash + verified data-raw-layer-path -> anonymous rect resolves accurately
  expect(layersMod.resolveStableLayerElement(svgV1 as unknown as Element, anonRef, 'hash-v1')).toBe(
    rectA
  );

  // T6 round-5: sanitizer strips <foreignObject/> shifting Shadow DOM index of blue rect from 2.0 -> 1.0.
  // Verified data-raw-layer-path="2.0" resolves the BLUE rect (never red), while unverified Shadow DOM paths refuse!
  const rawFo = makeEl('foreignObject', {});
  const rawRedRect = makeEl('rect', { fill: 'red' });
  const rawRedGroup = makeEl('g', {}, [rawRedRect]);
  const rawBlueRect = makeEl('rect', { fill: 'blue' });
  const rawBlueGroup = makeEl('g', {}, [rawBlueRect]);
  const rawWithFo = makeEl('svg', {}, [rawFo, rawRedGroup, rawBlueGroup]);

  const shadowBlueVerified = makeEl('rect', { fill: 'blue', 'data-raw-layer-path': '2.0' });
  makeEl('g', {}, [shadowBlueVerified]);
  const verifiedBlueRef = layersMod.captureStableLayerRef(
    {
      path: '1.0',
      id: '',
      tag: 'rect',
      el: shadowBlueVerified as unknown as Element,
      siblingCount: 1,
    },
    'hash-fo'
  );
  expect(
    layersMod.resolveStableLayerElement(rawWithFo as unknown as Element, verifiedBlueRef, 'hash-fo')
  ).toBe(rawBlueRect);

  const shadowBlueUnverified = makeEl('rect', { fill: 'blue' });
  makeEl('g', {}, [shadowBlueUnverified]);
  const unverifiedBlueRef = layersMod.captureStableLayerRef(
    {
      path: '1.0',
      id: '',
      tag: 'rect',
      el: shadowBlueUnverified as unknown as Element,
      siblingCount: 1,
    },
    'hash-fo'
  );
  expect(
    layersMod.resolveStableLayerElement(
      rawWithFo as unknown as Element,
      unverifiedBlueRef,
      'hash-fo'
    )
  ).toBeNull();

  // Siblings reordered with same tag & siblingCount, producing a new contentHash -> anonymous ref MUST refuse
  const rectB2 = makeEl('rect', { 'data-tag': 'B' });
  const rectA2 = makeEl('rect', { 'data-tag': 'A' });
  const named2 = makeEl('g', { id: 'hero_head', 'data-orig-id': 'hero_head' });
  const svgV2 = makeEl('svg', {}, [rectB2, rectA2, named2]);

  expect(
    layersMod.resolveStableLayerElement(svgV2 as unknown as Element, anonRef, 'hash-v2')
  ).toBeNull();
  // Named layer still resolves reliably by stable ID across contentHash changes
  expect(
    layersMod.resolveStableLayerElement(svgV2 as unknown as Element, namedRef, 'hash-v2')
  ).toBe(named2);
});

test('T7: layout Undo preserves latest contentHash/spec/assembly on surviving nodes while restoring deleted nodes in full', async () => {
  const queueSaveMock = jest.fn().mockResolvedValue(true);
  const markLayoutEditedMock = jest.fn(() => {
    stateObj.layoutEditGen = (stateObj.layoutEditGen as number) + 1;
  });
  const undoStack: import('../client/editorState.js').HistorySnapshot[] = [];
  const redoStack: import('../client/editorState.js').HistorySnapshot[] = [];
  const selectedIds = new Set<string>(['n1']);
  const stateObj: Record<string, unknown> = {
    doc: null,
    historySeq: 0,
    undoInFlight: false,
    layoutEditGen: 0,
    layoutDirty: false,
    hasDirtyLocalEdits: false,
    selectedId: 'n1',
  };

  let selMod!: typeof import('../client/canvasSelection.js');
  jest.isolateModules(() => {
    jest.dontMock('../client/canvasSelection.js');
    jest.doMock('../client/editorState.js', () => ({
      AUTO_DRAW_COLOR: '#fff',
      camera: { left: 0, top: 0, scale: 1 },
      FRAME_COLORS: [],
      makeItemId: () => 'item-1',
      NOTE_COLORS: [],
      redoStack,
      selectedIds,
      STAMP_PRESETS: [],
      state: stateObj,
      STROKE_COLORS: [],
      syncPrimarySelectedId: jest.fn(),
      undoStack,
    }));
    jest.doMock('../client/editorDom.js', () => ({
      canvas: {},
      composePanel: {},
      deleteArtboardBtn: {},
      deliverPanel: {},
      deliverSvgBtn: {},
      editAssemblyBtn: {},
      guidesLayer: { replaceChildren: jest.fn() },
      importPanel: {},
      lockArtboardBtn: {},
      redoBtn: { disabled: true },
      selectionBar: {},
      selectionBarDynamic: {},
      selectionBarSingle: {},
      shortcutsPanel: {},
      undoBtn: { disabled: true },
      world: {},
    }));
    jest.doMock('../client/editorView.js', () => ({ renderAll: jest.fn() }));
    jest.doMock('../client/canvasPersistence.js', () => ({
      markLayoutEdited: markLayoutEditedMock,
      queueSave: queueSaveMock,
    }));
    jest.doMock('../client/api.js', () => ({ showToast: jest.fn() }));
    jest.doMock('../client/assembly.js', () => ({
      exitAssemblyEditMode: jest.fn(),
      openComposePanel: jest.fn(),
    }));
    jest.doMock('../client/inspector.js', () => ({ setInspectorOpen: jest.fn() }));
    jest.doMock('../client/stage.js', () => ({ pluginHost: { broadcast: jest.fn() } }));
    jest.doMock('../client/dialogs.js', () => ({ openSpecDocModal: jest.fn() }));
    jest.doMock('../client/clipboardActions.js', () => ({ duplicateSelected: jest.fn() }));
    jest.doMock('../client/toolbar.js', () => ({ appendArrowStyles: jest.fn() }));
    jest.doMock('../client/camera.js', () => ({ originX: () => 0, originY: () => 0 }));
    selMod =
      require('../client/canvasSelection.js') as typeof import('../client/canvasSelection.js');
  });

  const initialDoc: import('../model.js').SvgCanvasDocument = {
    schema: 1,
    id: 'c1',
    title: 'Canvas',
    revision: 1,
    updatedAt: '2026-01-01T00:00:00Z',
    camera: { left: 0, top: 0, scale: 1 },
    nodes: [
      {
        id: 'n1',
        type: 'svg',
        title: 'Hero Old',
        x: 10,
        y: 20,
        width: 100,
        height: 100,
        svgPath: 'c1/svgs/n1.svg',
        viewBox: { minX: 0, minY: 0, width: 100, height: 100 },
        byteSize: 80,
        contentHash: 'hash-old',
        spec: { schema: 1, controls: [] },
      },
      {
        id: 'n2',
        type: 'svg',
        title: 'Deleted Board',
        x: 200,
        y: 20,
        width: 100,
        height: 100,
        svgPath: 'c1/svgs/n2.svg',
        viewBox: { minX: 0, minY: 0, width: 100, height: 100 },
        byteSize: 90,
        contentHash: 'hash-n2',
        locked: false,
      },
    ],
    items: [],
    groups: [],
    edges: [],
  };

  stateObj.doc = structuredClone(initialDoc);
  // Capture layout snapshot BEFORE dragging n1 and deleting n2
  selMod.pushUndoSnapshot();

  // Mutate layout (move n1, delete n2) AND advance n1's authoritative SVG content/spec/assembly
  const doc = stateObj.doc as import('../model.js').SvgCanvasDocument;
  doc.nodes = [
    {
      ...doc.nodes[0],
      title: 'Hero Moved',
      x: 500,
      y: 400,
      contentHash: 'hash-latest',
      spec: {
        schema: 1,
        controls: [
          {
            id: 'blink',
            type: 'toggle',
            label: 'Blink',
            defaultValue: false,
            bindings: [{ kind: 'visibility', targetIds: ['eye'], mode: 'show' }],
          },
        ],
      },
      assembly: {
        width: 100,
        height: 100,
        parts: [{ id: 'p1', sourceNodeId: 'src', x: 5, y: 6, scale: 1, rotation: 0 }],
      },
    },
  ];

  selMod.undo();
  await Promise.resolve();

  const afterUndo = stateObj.doc as import('../model.js').SvgCanvasDocument;
  const n1 = afterUndo.nodes.find((n) => n.id === 'n1')!;
  const n2 = afterUndo.nodes.find((n) => n.id === 'n2')!;
  // Surviving node n1 reverts layout fields ONLY, preserving newer contentHash/spec/assembly
  expect(n1.x).toBe(10);
  expect(n1.y).toBe(20);
  expect(n1.title).toBe('Hero Old');
  expect(n1.contentHash).toBe('hash-latest');
  expect(n1.spec?.controls).toHaveLength(1);
  expect(n1.assembly?.parts[0].x).toBe(5);
  // Deleted node n2 is restored in full
  expect(n2).toBeDefined();
  expect(n2.contentHash).toBe('hash-n2');
  expect(n2.locked).toBe(false);
});

test('T8: pluginHost enforces per-document MessageChannel handshake and revokes immediately on secondary ready or navigation', async () => {
  type Listener = (event: Record<string, unknown>) => void;
  const winListeners = new Map<string, Listener[]>();
  const docListeners = new Map<string, Listener[]>();
  const createdIframes: Array<Record<string, unknown>> = [];

  const makeMockEl = (tag: string): Record<string, unknown> => {
    const listeners = new Map<string, Listener[]>();
    const el: Record<string, unknown> = {
      tagName: tag.toUpperCase(),
      hidden: false,
      className: '',
      textContent: '',
      dataset: {} as Record<string, string>,
      style: {} as Record<string, string>,
      isConnected: true,
      children: [] as unknown[],
      contentWindow: tag === 'iframe' ? { id: `win-${createdIframes.length}` } : null,
      addEventListener: (type: string, fn: Listener) => {
        const list = listeners.get(type) ?? [];
        list.push(fn);
        listeners.set(type, list);
      },
      dispatch: (type: string, ev: Record<string, unknown> = {}) => {
        for (const fn of listeners.get(type) ?? []) fn(ev);
      },
      setAttribute: jest.fn(),
      removeAttribute: jest.fn(),
      focus: jest.fn(),
      remove: jest.fn(() => {
        el.isConnected = false;
      }),
      replaceChildren: jest.fn((...items: unknown[]) => {
        el.children = items;
      }),
      append: jest.fn(),
      prepend: jest.fn(),
      querySelector: jest.fn(() => makeMockEl('div')),
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 300 }),
    };
    if (tag === 'iframe') createdIframes.push(el);
    return el;
  };

  const elementsById: Record<string, Record<string, unknown>> = {
    '#stage-modal-backdrop': makeMockEl('div'),
    '#stage-modal': makeMockEl('div'),
    '#stage-modal-title': makeMockEl('div'),
    '#stage-modal-web': makeMockEl('div'),
    '#stage-modal-inspector': { ...makeMockEl('div'), hidden: true },
    '#stage-minimized-dock': { ...makeMockEl('div'), hidden: true },
    '#stage-minimized-title': makeMockEl('div'),
  };
  const canvasMock = {
    querySelector: (sel: string) => elementsById[sel] ?? makeMockEl('button'),
  };

  const prevWindow = (globalThis as Record<string, unknown>).window;
  const prevDocument = (globalThis as Record<string, unknown>).document;
  const prevLocation = (globalThis as Record<string, unknown>).location;
  const prevFetch = (globalThis as Record<string, unknown>).fetch;
  const prevHTMLElement = (globalThis as Record<string, unknown>).HTMLElement;

  (globalThis as Record<string, unknown>).HTMLElement = class {};
  (globalThis as Record<string, unknown>).location = { href: 'http://127.0.0.1:61201/svg-editor' };
  (globalThis as Record<string, unknown>).window = {
    addEventListener: (type: string, fn: Listener) => {
      const list = winListeners.get(type) ?? [];
      list.push(fn);
      winListeners.set(type, list);
    },
  };
  (globalThis as Record<string, unknown>).document = {
    documentElement: { dataset: { theme: 'dark' } },
    activeElement: null,
    createElement: (tag: string) => makeMockEl(tag),
    createElementNS: (_namespace: string, tag: string) => makeMockEl(tag),
    addEventListener: (type: string, fn: Listener) => {
      const list = docListeners.get(type) ?? [];
      list.push(fn);
      docListeners.set(type, list);
    },
  };

  let resolveFetch!: (value: { ok: boolean; text: () => Promise<string> }) => void;
  (globalThis as Record<string, unknown>).fetch = jest.fn(
    () =>
      new Promise<{ ok: boolean; text: () => Promise<string> }>((resolve) => {
        resolveFetch = resolve;
      })
  );

  try {
    const { createPluginHost } =
      require('../client/pluginHost.js') as typeof import('../client/pluginHost.js');
    const toastMock = jest.fn();
    const update = jest.fn();
    const doc: import('../model.js').SvgCanvasDocument = {
      schema: 1,
      id: 'c1',
      title: 'Canvas',
      revision: 1,
      updatedAt: '2026-01-01T00:00:00Z',
      camera: { left: 0, top: 0, scale: 1 },
      nodes: [
        {
          id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
          type: 'svg',
          title: 'Board 1',
          x: 0,
          y: 0,
          width: 100,
          height: 100,
          svgPath: 'c1/svgs/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.svg',
          viewBox: { minX: 0, minY: 0, width: 100, height: 100 },
          byteSize: 40,
          contentHash: 'h1',
        },
      ],
      items: [
        {
          id: 'st1',
          type: 'sandbox',
          x: 0,
          y: 0,
          width: 400,
          height: 300,
          spec: {
            schema: 1,
            title: 'QA Stage',
            sceneType: 'plugin-iframe',
            pluginId: 'qa-plugin',
            pluginEntry: 'index.html',
            pluginState: { previous: '文'.repeat(12_000) },
            boundNodeIds: ['AAAAAAAA-BBBB-4CCC-8DDD-EEEEEEEEEEEE'],
          },
        },
      ],
    };

    const extractLaunchToken = (iframeEl: Record<string, unknown>) => {
      const src = String(iframeEl.src || '');
      const hash = src.includes('#') ? src.slice(src.indexOf('#') + 1) : '';
      return new URLSearchParams(hash).get('makerLaunch') || '';
    };

    const host = createPluginHost({
      canvas: canvasMock as unknown as HTMLElement,
      apiBase: '/api/svg-editor',
      getDocument: () => doc,
      rawSvgUrl: (canvasId, node) => `/api/svg-editor/canvases/${canvasId}/nodes/${node.id}/svg`,
      listPlugins: async () => [],
      update,
      guide: jest.fn(),
      toast: toastMock,
    });

    const messageListeners = winListeners.get('message') ?? [];
    const dispatchMessage = (ev: Record<string, unknown>) => {
      for (const fn of messageListeners) fn(ev);
    };

    // 0. T8 race: initial document completes first load WITHOUT handshaking, then navigated document sends
    // the VERY FIRST maker:ready + MessagePort before second load fires -> missing/wrong launchToken MUST be rejected with ZERO init!
    host.openModal('st1');
    expect(createdIframes).toHaveLength(1);
    const raceIframe = createdIframes[0];
    (raceIframe.dispatch as (type: string) => void)('load');
    const roguePort = {
      onmessage: null as ((ev: { data: unknown }) => void) | null,
      postMessage: jest.fn(),
      start: jest.fn(),
      close: jest.fn(),
    };
    dispatchMessage({
      origin: 'null',
      source: raceIframe.contentWindow,
      data: {
        protocol: 'maker-svg-canvas-v1',
        stageId: 'st1',
        type: 'maker:ready',
        launchToken: 'forged-or-missing-token',
      },
      ports: [roguePort],
    });
    expect(roguePort.postMessage).not.toHaveBeenCalled();
    expect(roguePort.close).toHaveBeenCalledTimes(1);

    // 1. Re-open modal: legacy maker:ready WITHOUT MessagePort is rejected and shows guidance toast
    host.closeModal(false);
    host.openModal('st1');
    expect(createdIframes).toHaveLength(2);
    const iframe = createdIframes[1];
    const validLaunchToken = extractLaunchToken(iframe);
    expect(validLaunchToken.length).toBeGreaterThanOrEqual(16);

    dispatchMessage({
      origin: 'null',
      source: iframe.contentWindow,
      data: {
        protocol: 'maker-svg-canvas-v1',
        stageId: 'st1',
        type: 'maker:ready',
        launchToken: validLaunchToken,
      },
      ports: [],
    });
    expect(toastMock).toHaveBeenCalledWith(expect.stringContaining('MessagePort'), 'info');

    // 2. Authorized handshake WITH matching launchToken + MessagePort delivers maker:init and maker:lifecycle via port
    const posted: unknown[] = [];
    const mockPort = {
      onmessage: null as ((ev: { data: unknown }) => void) | null,
      postMessage: jest.fn((msg: unknown) => posted.push(msg)),
      start: jest.fn(),
      close: jest.fn(),
    };
    dispatchMessage({
      origin: 'null',
      source: iframe.contentWindow,
      data: {
        protocol: 'maker-svg-canvas-v1',
        stageId: 'st1',
        type: 'maker:ready',
        launchToken: validLaunchToken,
      },
      ports: [mockPort],
    });
    expect(mockPort.start).toHaveBeenCalledTimes(1);
    const initMsg = posted.find((m) => (m as { type?: string }).type === 'maker:init') as
      | { artboards?: Array<{ id: string }> }
      | undefined;
    // T12: uppercase UUID in boundNodeIds matches lowercase node.id!
    expect(initMsg?.artboards?.map((a) => a.id)).toEqual(['aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee']);
    expect(posted.some((m) => (m as { type?: string }).type === 'maker:lifecycle')).toBe(true);

    const send = (type: string, fields: Record<string, unknown> = {}) =>
      mockPort.onmessage?.({
        data: { protocol: 'maker-svg-canvas-v1', stageId: 'st1', type, ...fields },
      });
    const stage = doc.items?.[0] as SvgSandboxItem;
    const previous = stage.spec.pluginState;
    send('maker:save-spec', { patch: { pluginState: { extra: '字'.repeat(12_000) } } });
    send('maker:save-spec', { patch: { pluginState: { invalid: new Map() } } });
    expect(stage.spec.pluginState).toBe(previous);
    expect(update).not.toHaveBeenCalled();
    send('maker:save-spec', { patch: { pluginState: { speed: 2 } } });
    expect(stage.spec.pluginState).toEqual({ ...previous, speed: 2 });
    expect(update).toHaveBeenCalledTimes(1);

    send('maker:wasm-mount', {
      requestId: 'wasm-loading',
      mode: 'svg-board',
      rect: { left: 0, top: 0, width: 100, height: 100 },
    });
    send('maker:wasm-command', { commandId: 'queued-for-unmount', payload: { playing: true } });
    send('maker:wasm-unmount');
    send('maker:wasm-unmount');
    expect(
      posted.filter((m) => (m as { commandId?: string }).commandId === 'queued-for-unmount')
    ).toEqual([
      expect.objectContaining({
        type: 'maker:wasm-command-ack',
        ok: true,
        delivered: false,
        queued: true,
      }),
      expect.objectContaining({
        type: 'maker:wasm-command-ack',
        ok: false,
        delivered: false,
        error: expect.any(String),
      }),
    ]);

    // 3. Start an async maker:request-svg (with uppercase UUID), then trigger secondary maker:ready before fetch resolves -> revoked immediately, zero data delivered
    const countBeforeReq = posted.length;
    mockPort.onmessage?.({
      data: {
        protocol: 'maker-svg-canvas-v1',
        stageId: 'st1',
        type: 'maker:request-svg',
        requestId: 'req-1',
        nodeId: 'AAAAAAAA-BBBB-4CCC-8DDD-EEEEEEEEEEEE',
      },
    });
    dispatchMessage({
      origin: 'null',
      source: iframe.contentWindow,
      data: {
        protocol: 'maker-svg-canvas-v1',
        stageId: 'st1',
        type: 'maker:ready',
        launchToken: validLaunchToken,
      },
      ports: [
        {
          onmessage: null,
          postMessage: jest.fn(),
          start: jest.fn(),
          close: jest.fn(),
        },
      ],
    });
    expect(mockPort.close).toHaveBeenCalledTimes(1);
    resolveFetch({ ok: true, text: async () => '<svg/>' });
    await Promise.resolve();
    await Promise.resolve();
    expect(posted).toHaveLength(countBeforeReq);

    // 4. Re-open modal, authorize with matching launchToken, complete initial load, then simulate secondary iframe load navigation -> revoked immediately
    host.closeModal(false);
    host.openModal('st1');
    expect(createdIframes).toHaveLength(3);
    const iframe2 = createdIframes[2];
    const token2 = extractLaunchToken(iframe2);
    expect(token2).not.toBe(validLaunchToken);
    const port2 = {
      onmessage: null as ((ev: { data: unknown }) => void) | null,
      postMessage: jest.fn(),
      start: jest.fn(),
      close: jest.fn(),
    };
    (iframe2.dispatch as (type: string) => void)('load');
    dispatchMessage({
      origin: 'null',
      source: iframe2.contentWindow,
      data: {
        protocol: 'maker-svg-canvas-v1',
        stageId: 'st1',
        type: 'maker:ready',
        launchToken: token2,
      },
      ports: [port2],
    });
    expect(port2.postMessage).toHaveBeenCalled();
    const sentBeforeNav = port2.postMessage.mock.calls.length;
    (iframe2.dispatch as (type: string) => void)('load');
    expect(port2.close).toHaveBeenCalledTimes(1);
    host.broadcast();
    expect(port2.postMessage).toHaveBeenCalledTimes(sentBeforeNav);

    // 5. T8 round-5: appendLaunchTokenToUrl strips duplicate makerLaunch keys AND custom-url never receives bridge auth
    const dedupUrl = appendLaunchTokenToUrl(
      'http://127.0.0.1:61201/review#makerLaunch=old&keep=1&makerLaunch=dup',
      'fresh_token_99'
    );
    const dedupParams = new URLSearchParams(dedupUrl.slice(dedupUrl.indexOf('#') + 1));
    expect(dedupParams.getAll('makerLaunch')).toEqual(['fresh_token_99']);
    expect(dedupParams.get('keep')).toBe('1');

    doc.items!.push({
      id: 'st-custom',
      type: 'sandbox',
      x: 0,
      y: 0,
      width: 400,
      height: 300,
      spec: {
        schema: 1,
        title: 'Custom URL Preview',
        sceneType: 'custom-url',
        sceneUrl: 'http://127.0.0.1:8080/preview#makerLaunch=preset',
        boundNodeIds: ['aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'],
      },
    });
    host.closeModal(false);
    host.openModal('st-custom');
    const customIframe = createdIframes[createdIframes.length - 1];
    expect(String(customIframe.src)).toBe('http://127.0.0.1:8080/preview#makerLaunch=preset');
    const customPort = {
      onmessage: null as ((ev: { data: unknown }) => void) | null,
      postMessage: jest.fn(),
      start: jest.fn(),
      close: jest.fn(),
    };
    dispatchMessage({
      origin: 'null',
      source: customIframe.contentWindow,
      data: {
        protocol: 'maker-svg-canvas-v1',
        stageId: 'st-custom',
        type: 'maker:ready',
        launchToken: 'preset',
      },
      ports: [customPort],
    });
    expect(customPort.postMessage).not.toHaveBeenCalled();
    expect(customPort.close).toHaveBeenCalledTimes(1);
  } finally {
    if (prevWindow === undefined) Reflect.deleteProperty(globalThis, 'window');
    else (globalThis as Record<string, unknown>).window = prevWindow;
    if (prevDocument === undefined) Reflect.deleteProperty(globalThis, 'document');
    else (globalThis as Record<string, unknown>).document = prevDocument;
    if (prevLocation === undefined) Reflect.deleteProperty(globalThis, 'location');
    else (globalThis as Record<string, unknown>).location = prevLocation;
    if (prevFetch === undefined) Reflect.deleteProperty(globalThis, 'fetch');
    else (globalThis as Record<string, unknown>).fetch = prevFetch;
    if (prevHTMLElement === undefined) Reflect.deleteProperty(globalThis, 'HTMLElement');
    else (globalThis as Record<string, unknown>).HTMLElement = prevHTMLElement;
  }
});

test('T11: getLayerOverrideKey scopes duplicate #body layers across assembly slots with zero cross-part leakage', () => {
  type MockSvgEl = {
    tagName: string;
    attrs: Map<string, string>;
    style: { display: string; opacity: string };
    children: MockSvgEl[];
    parentElement: MockSvgEl | null;
    getAttribute(name: string): string | null;
    setAttribute(name: string, val: string): void;
    removeAttribute(name: string): void;
    hasAttribute(name: string): boolean;
    querySelectorAll(sel: string): MockSvgEl[];
  };
  const makeNodeEl = (
    tagName: string,
    attrs: Record<string, string> = {},
    children: MockSvgEl[] = []
  ): MockSvgEl => {
    const map = new Map(Object.entries(attrs));
    const el: MockSvgEl = {
      tagName,
      attrs: map,
      style: { display: '', opacity: '' },
      children,
      parentElement: null,
      getAttribute: (name) => map.get(name) ?? null,
      setAttribute: (name, val) => {
        map.set(name, val);
      },
      removeAttribute: (name) => {
        map.delete(name);
      },
      hasAttribute: (name) => map.has(name),
      querySelectorAll(sel) {
        const out: MockSvgEl[] = [];
        const walk = (node: MockSvgEl) => {
          for (const child of node.children) {
            if (sel === '[data-layer-path]' && child.hasAttribute('data-layer-path')) {
              out.push(child);
            }
            walk(child);
          }
        };
        walk(this);
        return out;
      },
    };
    for (const c of children) c.parentElement = el;
    return el;
  };

  let controlsRuntimeMod!: typeof import('../client/controlsRuntime.js');
  const runtimesMap = new Map<string, unknown>();
  const qaStatesMap = new Map<string, import('../client/editorState.js').NodeQaState>();

  jest.isolateModules(() => {
    jest.dontMock('../client/controlsRuntime.js');
    jest.doMock('../client/editorState.js', () => ({
      actionPulses: new Map(),
      animatedArtboards: new Set(),
      qaStates: qaStatesMap,
      runtimes: runtimesMap,
      selectedIds: new Set(),
      state: { doc: null },
      timelinePlayers: new Map(),
    }));
    jest.doMock('../client/editorDom.js', () => ({
      world: { querySelector: () => null },
    }));
    jest.doMock('../client/frameTicker.js', () => ({
      subscribeFrame: jest.fn(),
      unsubscribeFrame: jest.fn(),
    }));
    controlsRuntimeMod =
      require('../client/controlsRuntime.js') as typeof import('../client/controlsRuntime.js');
  });

  const bodyA = makeNodeEl('g', {
    id: 'p_a_body',
    'data-orig-id': 'body',
    'data-layer-path': '0.0',
  });
  const slotA = makeNodeEl(
    'g',
    { id: 'part_a', 'data-assembly-slot': 'part_a', 'data-layer-path': '0' },
    [bodyA]
  );
  const bodyB = makeNodeEl('g', {
    id: 'p_b_body',
    'data-orig-id': 'body',
    'data-layer-path': '1.0',
  });
  const slotB = makeNodeEl(
    'g',
    { id: 'part_b', 'data-assembly-slot': 'part_b', 'data-layer-path': '1' },
    [bodyB]
  );
  const svg = makeNodeEl('svg', {}, [slotA, slotB]);

  const keyA = controlsRuntimeMod.getLayerOverrideKey(bodyA as unknown as Element);
  const keyB = controlsRuntimeMod.getLayerOverrideKey(bodyB as unknown as Element);
  expect(keyA).toBe('part_a::body');
  expect(keyB).toBe('part_b::body');

  const node: import('../model.js').SvgArtboardNode = {
    id: 'asm-1',
    type: 'svg',
    title: 'Assembly',
    x: 0,
    y: 0,
    width: 200,
    height: 200,
    svgPath: 'c1/svgs/asm-1.svg',
    viewBox: { minX: 0, minY: 0, width: 200, height: 200 },
    byteSize: 120,
    contentHash: 'h-asm',
  };
  runtimesMap.set(node.id, {
    svg,
    overlayGroup: { style: { display: 'none' } },
    clipDrivers: [],
    pivotDrivers: [],
    defaultSwayDrivers: [],
    origTransforms: new Map(),
    origOpacities: new Map(),
    origDisplays: new Map(),
    origDisplayAttrs: new Map(),
  });

  const prevDocument = (globalThis as Record<string, unknown>).document;
  (globalThis as Record<string, unknown>).document = { hidden: false };
  try {
    const qa = controlsRuntimeMod.getQaState(node.id);
    flipLayerVisibility(qa, {
      key: keyA,
      origId: keyA,
      currentlyHidden: false,
    });
    controlsRuntimeMod.applyNodeQaVisuals(node);

    expect(bodyA.style.display).toBe('none');
    expect(bodyB.style.display).toBe('');
  } finally {
    if (prevDocument === undefined) Reflect.deleteProperty(globalThis, 'document');
    else (globalThis as Record<string, unknown>).document = prevDocument;
  }
});

test('T9/T11/T13: layer tree traverses composed nested <svg> and prefixed <s:g> while readInitialDisplayHidden ignores custom properties', () => {
  type MockSvgEl = {
    tagName: string;
    localName?: string;
    namespaceURI?: string;
    attrs: Map<string, string>;
    style: { display: string; opacity: string };
    children: MockSvgEl[];
    parentElement: MockSvgEl | null;
    getAttribute(name: string): string | null;
    setAttribute(name: string, val: string): void;
    removeAttribute(name: string): void;
    hasAttribute(name: string): boolean;
    querySelectorAll(sel: string): MockSvgEl[];
  };
  const makeEl = (
    tagName: string,
    attrs: Record<string, string> = {},
    children: MockSvgEl[] = [],
    namespaceURI = 'http://www.w3.org/2000/svg'
  ): MockSvgEl => {
    const map = new Map(Object.entries(attrs));
    const colon = tagName.indexOf(':');
    const localName = colon >= 0 ? tagName.slice(colon + 1) : tagName;
    const el: MockSvgEl = {
      tagName,
      localName,
      namespaceURI,
      attrs: map,
      style: { display: '', opacity: '' },
      children,
      parentElement: null,
      getAttribute: (name) => map.get(name) ?? null,
      setAttribute: (name, val) => {
        map.set(name, val);
      },
      removeAttribute: (name) => {
        map.delete(name);
      },
      hasAttribute: (name) => map.has(name),
      querySelectorAll(sel) {
        const out: MockSvgEl[] = [];
        const walk = (n: MockSvgEl) => {
          for (const c of n.children) {
            if (sel === '[data-layer-path]' && c.hasAttribute('data-layer-path')) out.push(c);
            walk(c);
          }
        };
        walk(this);
        return out;
      },
    };
    for (const c of children) c.parentElement = el;
    return el;
  };

  let controlsRuntimeMod!: typeof import('../client/controlsRuntime.js');
  let layersMod!: typeof import('../client/layers.js');
  const playerMap = new Map<string, object>();
  const runtimesMap = new Map<string, unknown>();
  const qaStatesMap = new Map<string, import('../client/editorState.js').NodeQaState>();

  jest.isolateModules(() => {
    jest.dontMock('../client/controlsRuntime.js');
    jest.dontMock('../client/layers.js');
    jest.doMock('../client/editorState.js', () => ({
      actionPulses: new Map(),
      animatedArtboards: new Set(),
      inlineCache: new Map(),
      qaStates: qaStatesMap,
      rawSvgCache: new Map(),
      runtimes: runtimesMap,
      selectedIds: new Set(),
      state: { doc: null },
      timelinePlayers: playerMap,
      undoStack: [],
    }));
    jest.doMock('../client/editorDom.js', () => ({
      inspectorBody: {},
      makeSvgIcon: jest.fn(),
      world: { querySelector: () => null },
    }));
    jest.doMock('../client/artboardView.js', () => ({
      artboardSvg: jest.fn(),
      rawSvgUrl: jest.fn(),
      renderArtboards: jest.fn(),
    }));
    jest.doMock('../client/canvasPersistence.js', () => ({
      mergeServerCanvasResponse: jest.fn(),
      runSerializedMutation: jest.fn(),
      scheduleSelectionSave: jest.fn(),
    }));
    jest.doMock('../client/canvasSelection.js', () => ({
      pushSvgContentUndo: jest.fn(),
      registerSvgUndoCommitter: jest.fn(),
      undo: jest.fn(),
    }));
    jest.doMock('../client/inspector.js', () => ({
      applyViewPreset: jest.fn(),
      renderInspector: jest.fn(),
      setInspectorOpen: jest.fn(),
    }));
    jest.doMock('../client/api.js', () => ({
      apiJson: jest.fn(),
      setStatus: jest.fn(),
      showToast: jest.fn(),
    }));
    jest.doMock('../client/customSelect.js', () => ({ mountCustomSelect: jest.fn() }));
    jest.doMock('../client/frameTicker.js', () => ({
      subscribeFrame: jest.fn(),
      unsubscribeFrame: jest.fn(),
    }));
    controlsRuntimeMod =
      require('../client/controlsRuntime.js') as typeof import('../client/controlsRuntime.js');
    layersMod = require('../client/layers.js') as typeof import('../client/layers.js');
  });

  // T11: Real composed DOM wraps each part in nested <svg> inside <g data-assembly-slot>;
  // named shape layers like path#body and prefixed s:path#body MUST still appear when showShapeNodes is false!
  const bodyA = makeEl('path', { id: 'p_a_body', 'data-orig-id': 'body', d: 'M0 0h10v10z' });
  const nestedSvgA = makeEl('svg', {}, [bodyA]);
  const slotA = makeEl('g', { id: 'part_a', 'data-assembly-slot': 'part_a' }, [nestedSvgA]);
  const bodyB = makeEl('s:path', { id: 'p_b_body', 'data-orig-id': 'body', d: 'M0 0h10v10z' });
  const nestedSvgB = makeEl('s:svg', {}, [bodyB]);
  const slotB = makeEl('g', { id: 'part_b', 'data-assembly-slot': 'part_b' }, [nestedSvgB]);
  const composedSvg = makeEl('svg', {}, [slotA, slotB]);

  const qa = controlsRuntimeMod.getQaState('asm-real');
  expect(qa.showShapeNodes).toBe(false);
  const tree = layersMod.collectLiveLayerEntries(composedSvg as unknown as Element, qa);
  const bodyEntries = tree.entries.filter((e) => e.id === 'body');
  expect(bodyEntries.map((e) => e.key)).toEqual(['part_a::body', 'part_b::body']);
  expect(bodyEntries.map((e) => e.path)).toEqual(['0.0.0', '1.0.0']);

  const svgElement = composedSvg as unknown as Element;
  const board = {
    id: 'asm-real',
    contentHash: 'same',
    mutationRevision: 1,
  } as import('../model.js').SvgArtboardNode;
  const player = { activeAnimationId: 'shown', displayTime: 0, poseGeneration: 0 };
  playerMap.set(board.id, player);
  const visibility = () =>
    layersMod
      .readLiveLayerEntries(svgElement, board, qa)
      .entries.find((e) => e.key === 'part_a::body')?.currentlyHidden;
  expect(visibility()).toBe(false);
  bodyA.setAttribute('display', 'none');
  player.activeAnimationId = 'hidden';
  expect(visibility()).toBe(true);
  bodyA.removeAttribute('display');
  player.poseGeneration++;
  expect(visibility()).toBe(false);

  // Independently toggle part_a::body without affecting part_b::body
  runtimesMap.set('asm-real', {
    svg: composedSvg,
    overlayGroup: { style: { display: 'none' } },
    clipDrivers: [],
    pivotDrivers: [],
    defaultSwayDrivers: [],
    origTransforms: new Map(),
    origOpacities: new Map(),
    origDisplays: new Map(),
    origDisplayAttrs: new Map(),
  });
  const asmNode: import('../model.js').SvgArtboardNode = {
    id: 'asm-real',
    type: 'svg',
    title: 'Composed',
    x: 0,
    y: 0,
    width: 200,
    height: 200,
    svgPath: 'c1/svgs/asm-real.svg',
    viewBox: { minX: 0, minY: 0, width: 200, height: 200 },
    byteSize: 200,
    contentHash: 'h-composed',
  };
  const prevDoc = (globalThis as Record<string, unknown>).document;
  const createdNodes: MockSvgEl[] = [];
  (globalThis as Record<string, unknown>).document = {
    hidden: false,
    createElementNS: (_ns: string, tag: string) => {
      const el = makeEl(tag);
      Object.assign(el, {
        append: (...items: MockSvgEl[]) => {
          for (const item of items) {
            item.parentElement = el;
            el.children.push(item);
          }
        },
        set id(v: string) {
          el.setAttribute('id', v);
        },
        get id() {
          return el.getAttribute('id') || '';
        },
      });
      createdNodes.push(el);
      return el;
    },
  };
  try {
    flipLayerVisibility(qa, {
      key: bodyEntries[0].key,
      origId: bodyEntries[0].key,
      currentlyHidden: false,
    });
    controlsRuntimeMod.applyNodeQaVisuals(asmNode);
    expect(bodyA.style.display).toBe('none');
    expect(bodyB.style.display).toBe('');

    // T9 round-5: buildArtboardRuntime clips unnamed prefixed <s:g> sibling of data-seal <s:path>
    const sealPath = makeEl('s:path', {
      'data-seal': '10 10',
      d: 'M0 10 C 3 2 7 2 10 2 C 13 2 17 2 20 10 C 17 18 13 18 10 18 C 7 18 3 18 0 10 Z',
    });
    const prefixedSiblingG = makeEl('s:g', {});
    const eyeGroup = makeEl('s:g', {}, [sealPath, prefixedSiblingG]);
    const defsEl = makeEl('s:defs', {});
    Object.assign(defsEl, {
      append: (...items: MockSvgEl[]) => {
        for (const item of items) {
          item.parentElement = defsEl;
          defsEl.children.push(item);
        }
      },
    });
    const prefixedRoot = makeEl('s:svg', {}, [defsEl, eyeGroup]);
    Object.assign(prefixedRoot, {
      firstChild: defsEl,
      append: (...items: MockSvgEl[]) => {
        for (const item of items) {
          item.parentElement = prefixedRoot;
          prefixedRoot.children.push(item);
        }
      },
      insertBefore: (n: MockSvgEl) => n,
    });
    controlsRuntimeMod.buildArtboardRuntime(prefixedRoot as unknown as SVGSVGElement, asmNode);
    expect(prefixedSiblingG.getAttribute('clip-path')).toMatch(/^url\(#qa_clip_/);
  } finally {
    if (prevDoc === undefined) Reflect.deleteProperty(globalThis, 'document');
    else (globalThis as Record<string, unknown>).document = prevDoc;
  }

  // T13: readInitialDisplayHidden handles CSS !important cascade, invalid values, CSS escapes, and custom property blocks
  const themedEl = makeEl('g', { style: '--theme:{fg:red;display:none;bg:white}' });
  const overriddenEl = makeEl('g', { style: 'display:none; display:block' });
  const importantHiddenEl = makeEl('g', { style: 'display:none!important;display:inline' });
  const bogusOverrideEl = makeEl('g', { style: 'display:none;display:bogus' });
  const escapedValueHiddenEl = makeEl('g', { style: 'display:n\\6f ne' });
  const escapedHiddenEl = makeEl('g', {
    style: '--theme:{fg:red;display:block}; /* a:b */ d\\69 splay: none !important',
  });
  const attrHiddenEl = makeEl('g', { display: 'none' });
  expect(controlsRuntimeMod.readInitialDisplayHidden(themedEl as unknown as Element)).toBe(false);
  expect(controlsRuntimeMod.readInitialDisplayHidden(overriddenEl as unknown as Element)).toBe(
    false
  );
  expect(controlsRuntimeMod.readInitialDisplayHidden(importantHiddenEl as unknown as Element)).toBe(
    true
  );
  expect(controlsRuntimeMod.readInitialDisplayHidden(bogusOverrideEl as unknown as Element)).toBe(
    true
  );
  expect(
    controlsRuntimeMod.readInitialDisplayHidden(escapedValueHiddenEl as unknown as Element)
  ).toBe(true);
  expect(controlsRuntimeMod.readInitialDisplayHidden(escapedHiddenEl as unknown as Element)).toBe(
    true
  );
  expect(controlsRuntimeMod.readInitialDisplayHidden(attrHiddenEl as unknown as Element)).toBe(
    true
  );

  // T13 round-6: comments separate CSS idents so n/**/one and in/**/line are invalid display values
  const commentSplitNone = makeEl('g', { style: 'display:n/**/one' });
  const commentSplitInline = makeEl('g', { style: 'display:none;display:in/**/line' });
  expect(controlsRuntimeMod.readInitialDisplayHidden(commentSplitNone as unknown as Element)).toBe(
    false
  );
  expect(
    controlsRuntimeMod.readInitialDisplayHidden(commentSplitInline as unknown as Element)
  ).toBe(true);

  // T13 round-6: writeInlineStyleProp removes only top-level display without touching custom property block
  const themeDisplayEl = makeEl('g', {
    style: '--theme:{fg:red;display:none;bg:white};display:none',
  });
  layersMod.writeInlineStyleProp(themeDisplayEl as unknown as Element, 'display', null);
  expect(themeDisplayEl.getAttribute('style')).toContain('--theme:{fg:red;display:none;bg:white}');
  expect(controlsRuntimeMod.readInitialDisplayHidden(themeDisplayEl as unknown as Element)).toBe(
    false
  );

  // T11 round-6: nested <svg> containing only named path#body reports visibleChildCount=1 in showShapeNodes=false
  // so collapse caret stays available after toggling showShapeNodes on -> collapse -> off
  const nestedSvgEntry = tree.entryByPath.get('0.0')!;
  expect(nestedSvgEntry.tag).toBe('svg');
  expect(nestedSvgEntry.visibleChildCount).toBe(1);

  // T9 round-6: XLink namespace alias (link:href) on <s:use> reuses existing clipPath without duplicating defs
  const prevDoc2 = (globalThis as Record<string, unknown>).document;
  (globalThis as Record<string, unknown>).document = {
    hidden: false,
    createElementNS: (_ns: string, tag: string) => {
      const el = makeEl(tag);
      Object.assign(el, {
        append: (...items: MockSvgEl[]) => {
          for (const item of items) {
            item.parentElement = el;
            el.children.push(item);
          }
        },
        set id(v: string) {
          el.setAttribute('id', v);
        },
        get id() {
          return el.getAttribute('id') || '';
        },
      });
      return el;
    },
  };
  try {
    const seal2 = makeEl('s:path', {
      id: 'seal_alias',
      'data-seal': '10 10',
      d: 'M0 10 C 3 2 7 2 10 2 C 13 2 17 2 20 10 C 17 18 13 18 10 18 C 7 18 3 18 0 10 Z',
    });
    const useEl = makeEl('s:use', {});
    Object.assign(useEl, {
      getAttributeNS: (ns: string, local: string) =>
        ns === 'http://www.w3.org/1999/xlink' && local === 'href' ? '#seal_alias' : null,
      attributes: [
        {
          name: 'link:href',
          localName: 'href',
          namespaceURI: 'http://www.w3.org/1999/xlink',
          value: '#seal_alias',
        },
      ],
    });
    const existingClip = makeEl('s:clipPath', { id: 'existing_clip' }, [useEl]);
    const siblingG2 = makeEl('s:g', {});
    const eyeGroup2 = makeEl('s:g', {}, [existingClip, seal2, siblingG2]);
    const defs2 = makeEl('s:defs', {});
    Object.assign(defs2, {
      append: (...items: MockSvgEl[]) => {
        for (const item of items) {
          item.parentElement = defs2;
          defs2.children.push(item);
        }
      },
    });
    const root2 = makeEl('s:svg', {}, [defs2, eyeGroup2]);
    Object.assign(root2, {
      firstChild: defs2,
      append: (...items: MockSvgEl[]) => {
        for (const item of items) {
          item.parentElement = root2;
          root2.children.push(item);
        }
      },
      insertBefore: (n: MockSvgEl) => n,
    });
    controlsRuntimeMod.buildArtboardRuntime(root2 as unknown as SVGSVGElement, asmNode);
    expect(defs2.children).toHaveLength(0);
    expect(siblingG2.getAttribute('clip-path')).toBeNull();
  } finally {
    if (prevDoc2 === undefined) Reflect.deleteProperty(globalThis, 'document');
    else (globalThis as Record<string, unknown>).document = prevDoc2;
  }
});

test('T5/T10 round-6: assembly 409 preserves/rebases draft & queueSave commits it; explicit spec rename shares SVG node set', async () => {
  // Part A: T10 explicit spec uses actual SVG node set for [|id="BODY" i].marked multi-match preservation
  const { buildCaseInsensitiveRenameMapper } =
    require('../client/layerHelpers.js') as typeof import('../client/layerHelpers.js');
  const bodyEl = {
    getAttribute: (n: string) => (n === 'id' ? 'outline' : null),
  } as unknown as Element;
  const BodyEl = {
    getAttribute: (n: string) => (n === 'id' ? 'Body' : null),
  } as unknown as Element;
  const explicitSpec: import('../controls.js').SvgAssetSpec = {
    schema: 1,
    source: 'explicit',
    controls: [
      {
        id: 'sway',
        type: 'toggle',
        label: 'Sway',
        defaultValue: false,
        bindings: [{ kind: 'pivot-sway', targetSelector: '[|id="BODY" i].marked' }],
      },
    ],
  };
  const rewritten = rewriteSpecLayerId(
    explicitSpec,
    'body',
    'outline',
    buildCaseInsensitiveRenameMapper('body', 'outline', [bodyEl, BodyEl])
  );
  expect(rewritten?.changed).toBe(true);
  const firstCtrl = rewritten?.spec.controls[0];
  expect(
    firstCtrl?.type === 'toggle' && firstCtrl.bindings[0].kind === 'pivot-sway'
      ? firstCtrl.bindings[0].targetSelector
      : null
  ).toBe(':is([|id="outline"], [|id="Body"]).marked');

  // Part B: T5 real assembly 409 conflict preserves x=77, rebases onto rev 2, survives switch, and ordinary queueSave commits PUT /assemblies/asm1
  const apiCalls: Array<{ path: string; method: string; body?: unknown }> = [];
  const apiJsonMock = jest.fn();
  const assemblyBaseByNode = new Map<string, import('../model.js').SvgAssemblyConfig>();
  const assemblyDraftNodes = new Set<string>();
  const assemblyEditGenByNode = new Map<string, number>();
  const dirtyCanvasAssemblyDraftNodes = new Map<string, Set<string>>();
  const dirtyCanvasBaselines = new Map<string, import('../model.js').SvgCanvasDocument>();
  const dirtyCanvasConflicts = new Map<
    string,
    import('../client/editorState.js').CanvasMergeConflict[]
  >();
  const dirtyCanvasDrafts = new Map<string, import('../model.js').SvgCanvasDocument>();
  const stateObj: Record<string, unknown> = {
    doc: null,
    summaries: [],
    editorInfo: { storageHint: 'local' },
    canvasNavGen: 1,
    refreshingCanvas: false,
    savingCount: 0,
    layoutDirty: false,
    hasDirtyLocalEdits: false,
    interaction: null,
    pendingRemoteRevision: 0,
    layoutEditGen: 0,
    historySeq: 0,
    selectedId: null,
    lastCameraSignature: '',
    lastSelectionSignature: '',
    eventStream: null,
    saveQueue: Promise.resolve(),
    pendingAssemblyFlush: null,
    commitPendingAssemblyDrafts: null,
  };

  let persistenceMod!: typeof import('../client/canvasPersistence.js');
  let assemblyMod!: typeof import('../client/assembly.js');
  jest.isolateModules(() => {
    jest.dontMock('../client/canvasPersistence.js');
    jest.dontMock('../client/assembly.js');
    jest.doMock('../client/editorState.js', () => ({
      apiBase: '/api/svg-editor',
      assemblyBaseByNode,
      assemblyDraftNodes,
      assemblyEditGenByNode,
      camera: { left: 0, top: 0, scale: 1 },
      dirtyCanvasAssemblyDraftNodes,
      dirtyCanvasBaselines,
      dirtyCanvasConflicts,
      dirtyCanvasDrafts,
      inlineCache: new Map(),
      qaStates: new Map(),
      rawSvgCache: new Map(),
      redoStack: [],
      runtimes: new Map(),
      selectedAssemblyPartIds: new Set<string>(),
      selectedIds: new Set<string>(),
      setSingleSelection: jest.fn((id: string | null) => {
        stateObj.selectedId = id;
      }),
      state: stateObj,
      syncPrimarySelectedId: jest.fn(),
      timelinePlayers: new Map(),
      undoStack: [],
    }));
    jest.doMock('../client/api.js', () => ({
      apiJson: apiJsonMock,
      setStatus: jest.fn(),
      showToast: jest.fn(),
    }));
    jest.doMock('../client/canvasMenu.js', () => ({
      renderCanvasMenu: jest.fn(),
      setCanvasMenuOpen: jest.fn(),
    }));
    jest.doMock('../client/stage.js', () => ({
      pluginHost: { closeModal: jest.fn(), broadcast: jest.fn() },
    }));
    jest.doMock('../client/camera.js', () => ({
      cancelCameraAnimation: jest.fn(),
      fitAllNodes: jest.fn(),
      focusNodeAt: jest.fn(),
      getViewportWorldRect: () => null,
    }));
    jest.doMock('../client/editorDom.js', () => ({
      assemblyEditBanner: {},
      assemblyEditLabel: {},
      canvas: {},
      composeHeightInput: {},
      composeHint: {},
      composePanel: { hidden: true },
      composePartsList: {},
      composePreviewCanvas: {},
      composeSvgBtn: { dataset: {} },
      composeTitleInput: {},
      composeWidthInput: {},
      deliverPanel: { hidden: true },
      emptyTutorialCanvasBtn: {},
      importPanel: { hidden: true },
      inspectorBody: {},
      makeSvgIcon: jest.fn(),
      newCanvasBtn: {},
      openTutorialCanvasBtn: {},
      shortcutsPanel: { hidden: true },
      world: { querySelectorAll: () => [] },
    }));
    jest.doMock('../client/canvasSelection.js', () => ({
      positionSelectionBar: jest.fn(),
      pushAssemblyUndo: jest.fn(),
      registerAssemblyUndoCommitter: jest.fn(),
      syncUndoButtons: jest.fn(),
    }));
    jest.doMock('../client/editorView.js', () => ({
      renderAll: jest.fn(),
      syncSelectionDom: jest.fn(),
    }));
    jest.doMock('../client/toolbar.js', () => ({ setTool: jest.fn() }));
    jest.doMock('../client/inspector.js', () => ({
      renderInspector: jest.fn(),
      setInspectorOpen: jest.fn(),
    }));
    jest.doMock('../client/controlsRuntime.js', () => ({ queryByOrigId: jest.fn() }));
    jest.doMock('../client/customSelect.js', () => ({ mountCustomSelect: jest.fn() }));
    jest.doMock('../client/artboardView.js', () => ({
      formatViewBox: jest.fn(),
      rawSvgUrl: jest.fn(),
      resetArtboardLodState: jest.fn(),
    }));
    jest.doMock('../client/vectorLod.js', () => ({ clearVectorBlobPool: jest.fn() }));
    persistenceMod =
      require('../client/canvasPersistence.js') as typeof import('../client/canvasPersistence.js');
    assemblyMod = require('../client/assembly.js') as typeof import('../client/assembly.js');
  });

  const baseAsm: import('../model.js').SvgAssemblyConfig = {
    width: 120,
    height: 120,
    parts: [{ id: 'p1', sourceNodeId: 'src1', x: 0, y: 0, scale: 1, rotation: 0 }],
  };
  const editedAsm: import('../model.js').SvgAssemblyConfig = {
    width: 120,
    height: 120,
    parts: [{ id: 'p1', sourceNodeId: 'src1', x: 77, y: 0, scale: 1, rotation: 0 }],
  };
  const makeAsmDoc = (
    revision: number,
    asm: import('../model.js').SvgAssemblyConfig,
    items: import('../model.js').SvgCanvasItem[] = []
  ): import('../model.js').SvgCanvasDocument => ({
    schema: 1,
    id: 'c1',
    title: 'Asm Canvas',
    revision,
    updatedAt: '2026-01-01T00:00:00Z',
    camera: { left: 0, top: 0, scale: 1 },
    nodes: [
      {
        id: 'asm1',
        type: 'svg',
        title: 'Hero Asm',
        x: 0,
        y: 0,
        width: 120,
        height: 120,
        svgPath: 'c1/svgs/asm1.svg',
        viewBox: { minX: 0, minY: 0, width: 120, height: 120 },
        byteSize: 100,
        contentHash: 'h-asm',
        assembly: structuredClone(asm),
      },
    ],
    items,
    edges: [],
  });

  const remoteNote: import('../model.js').SvgCanvasItem = {
    id: 'note-b',
    type: 'note',
    x: 200,
    y: 20,
    width: 120,
    height: 80,
    text: 'Added by B',
    color: '#bfdbfe',
  };

  const prevWindow = (globalThis as Record<string, unknown>).window;
  const prevEventSource = (globalThis as Record<string, unknown>).EventSource;
  (globalThis as Record<string, unknown>).window = {
    clearTimeout: jest.fn(),
    setTimeout: jest.fn(),
  };
  (globalThis as Record<string, unknown>).EventSource = class {
    addEventListener() {}
    close() {}
  };

  try {
    const rev1 = makeAsmDoc(1, baseAsm);
    persistenceMod.activateCanvas(rev1, false);
    // A edits assembly part x: 0 -> 77
    (stateObj.doc as import('../model.js').SvgCanvasDocument).nodes[0].assembly =
      structuredClone(editedAsm);

    // First PUT /assemblies/asm1 hits 409 because B added note-b (rev 1 -> 2)
    apiJsonMock.mockImplementationOnce(
      async (path: string, init?: { method?: string; body?: string }) => {
        apiCalls.push({
          path,
          method: init?.method || 'GET',
          body: init?.body ? JSON.parse(init.body) : undefined,
        });
        const err = new Error('Conflict') as Error & { status?: number; code?: string };
        err.status = 409;
        err.code = 'REVISION_CONFLICT';
        throw err;
      }
    );
    // Conflict recovery GET /canvases/c1 returns rev 2 with note-b and old assembly x=0
    apiJsonMock.mockImplementationOnce(async (path: string) => {
      apiCalls.push({ path, method: 'GET' });
      return { canvas: makeAsmDoc(2, baseAsm, [remoteNote]) };
    });

    assemblyMod.scheduleAssemblySave('asm1', editedAsm, true);
    await stateObj.saveQueue;
    await Promise.resolve();
    await Promise.resolve();

    const after409 = stateObj.doc as import('../model.js').SvgCanvasDocument;
    expect(after409.revision).toBe(2);
    expect(after409.nodes[0].assembly?.parts[0].x).toBe(77);
    expect((after409.items ?? []).map((i) => i.id)).toEqual(['note-b']);
    expect(assemblyDraftNodes.has('asm1')).toBe(true);
    expect(dirtyCanvasAssemblyDraftNodes.get('c1')?.has('asm1')).toBe(true);

    // Switch away to c2 and switch back to c1 -> x=77 and assemblyDraftNodes are preserved
    persistenceMod.activateCanvas({ ...makeAsmDoc(1, baseAsm), id: 'c2', title: 'C2' }, false);
    persistenceMod.activateCanvas(makeAsmDoc(2, baseAsm, [remoteNote]), false);
    expect(
      (stateObj.doc as import('../model.js').SvgCanvasDocument).nodes[0].assembly?.parts[0].x
    ).toBe(77);
    expect(assemblyDraftNodes.has('asm1')).toBe(true);

    // Ordinary queueSave() commits layout PUT (rev 2 -> 3) AND then commits PUT /assemblies/asm1 (x=77, rev 3 -> 4)!
    apiJsonMock.mockImplementationOnce(
      async (path: string, init?: { method?: string; body?: string }) => {
        apiCalls.push({
          path,
          method: init?.method || 'GET',
          body: init?.body ? JSON.parse(init.body) : undefined,
        });
        return { canvas: makeAsmDoc(3, baseAsm, [remoteNote]) };
      }
    );
    apiJsonMock.mockImplementationOnce(
      async (path: string, init?: { method?: string; body?: string }) => {
        const parsed = init?.body ? JSON.parse(init.body) : undefined;
        apiCalls.push({ path, method: init?.method || 'GET', body: parsed });
        const committedDoc = makeAsmDoc(4, editedAsm, [remoteNote]);
        return { canvas: committedDoc, node: committedDoc.nodes[0] };
      }
    );

    const saved = await persistenceMod.queueSave();
    expect(saved).toBe(true);
    const asmPut = apiCalls.find(
      (c) =>
        c.path === '/canvases/c1/assemblies/asm1' &&
        c.method === 'PUT' &&
        (c.body as { expectedRevision?: number })?.expectedRevision === 3
    );
    expect(asmPut).toBeDefined();
    expect((asmPut?.body as { parts?: Array<{ x: number }> })?.parts?.[0].x).toBe(77);
    expect(assemblyDraftNodes.size).toBe(0);
    expect(dirtyCanvasAssemblyDraftNodes.has('c1')).toBe(false);
    expect((stateObj.doc as import('../model.js').SvgCanvasDocument).revision).toBe(4);
    expect(
      (stateObj.doc as import('../model.js').SvgCanvasDocument).nodes[0].assembly?.parts[0].x
    ).toBe(77);
  } finally {
    if (prevWindow === undefined) Reflect.deleteProperty(globalThis, 'window');
    else (globalThis as Record<string, unknown>).window = prevWindow;
    if (prevEventSource === undefined) Reflect.deleteProperty(globalThis, 'EventSource');
    else (globalThis as Record<string, unknown>).EventSource = prevEventSource;
  }
});

test('qaPromptBuilder produces human-friendly diagnostics and complete AI repair prompts', () => {
  const { buildQaRepairPrompt, describeQaIssueForHuman } =
    require('../client/qaPromptBuilder.js') as typeof import('../client/qaPromptBuilder.js');

  const hiddenIds = [
    'near-star',
    'far-star',
    'mouth-smile',
    'mouth-focus',
    'mouth-excited',
    'mouth-shy',
    'mouth-hit',
    'mouth-sleepy',
    'mouth-angry',
    'mouth-cry',
    'fx-glow',
    'fx-spark',
  ];
  const node: import('../model.js').SvgArtboardNode = {
    id: 'node-sample-character',
    type: 'svg',
    title: '角色示例',
    svgPath: 'node-sample-character.svg',
    x: 0,
    y: 0,
    width: 320,
    height: 320,
    viewBox: { minX: 0, minY: 0, width: 320, height: 320 },
    byteSize: 2048,
    contentHash: 'hash1',
    capabilities: {
      kind: 'interactive',
      hasLayers: true,
      hasPivots: true,
      hasAffineClip: false,
      hasControls: true,
      pivotCount: 3,
      sealCount: 0,
      controlCount: 2,
      hasAnimation: true,
      animationCount: 2,
      specOrigin: 'auto',
      hiddenLayerCount: hiddenIds.length,
    },
    layers: hiddenIds.map((id) => ({
      id,
      tag: 'g',
      depth: 1,
      initialHidden: true,
    })),
    qa: {
      status: 'warn',
      errorCount: 0,
      warnCount: 2,
      issues: [
        {
          level: 'warn',
          code: 'UNREACHABLE_HIDDEN_LAYER',
          targetId: 'near-star',
          message: `12 个初始隐藏图层缺少显式或内联显隐控件：${hiddenIds.slice(0, 8).join('、')}。`,
        },
        {
          level: 'warn',
          code: 'ANIMATED_SVG_NO_TIMELINE',
          message: '检测到 SVG 动画，请通过显式或内联 spec 声明 timeline.segments。',
        },
      ],
    },
  };

  const humanHidden = describeQaIssueForHuman(node.qa!.issues[0], node);
  expect(humanHidden.title).toContain('隐藏图层');
  expect(humanHidden.why).toContain('12 个');

  const humanAnim = describeQaIssueForHuman(node.qa!.issues[1], node);
  expect(humanAnim.title).toContain('时间轴分段');
  expect(humanAnim.why).toContain('timeline.segments');

  const prompt = buildQaRepairPrompt({
    canvasId: 'canvas-123',
    canvasTitle: '角色画布',
    projectKey: 'sample-project',
    node,
    issues: node.qa!.issues,
  });

  // Uses exact snake_case MCP args, project target_dir, millisecond timeline fields, 48-control limit, and ALL 12 hidden IDs
  expect(prompt).toContain('canvas_id: "canvas-123"');
  expect(prompt).toContain('node_id: "node-sample-character"');
  expect(prompt).toContain('include_svg: true');
  expect(prompt).toContain('target_dir');
  expect(prompt).not.toContain('includeSvg:');
  expect(prompt).toContain('maker_svg_canvas');
  expect(prompt).toContain('taptap-maker svg capabilities --json');
  expect(prompt).toContain('docs/MAKER_SVG_EDITOR.md');
  expect(prompt).toContain('taptap-maker svg guides --id svg-character-rig-studio --json');
  expect(prompt).toContain('同一画板的 `SvgAssetSpec` 与右侧「验收」');
  expect(prompt).toContain('repair: "begin"');
  for (const id of hiddenIds) {
    expect(prompt).toContain(`\`${id}\``);
  }
  expect(prompt).toContain('`mouth-*`');
  expect(prompt).toContain('durationMs');
  expect(prompt).toContain('startMs');
  expect(prompt).toContain('endMs');
  expect(prompt).toContain('48');
});
