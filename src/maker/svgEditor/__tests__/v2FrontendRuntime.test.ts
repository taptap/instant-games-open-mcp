import { evaluateAutoPulseNormalized, resolveSliderNormalizedValue } from '../controlEval.js';
import { resolveActiveAnimationTimeline, validateSvgAssetSpec } from '../controls.js';
import {
  buildBatchReviewPrompt,
  buildKeyframeRepairPrompt,
  buildReviewPrompt,
} from '../client/qaPromptBuilder.js';
import {
  applySeamlessLoopToTracks,
  chooseRulerStepMs,
  chooseRulerTicks,
  EASE_OPTIONS,
  TRACK_PROP_META,
  easeToSelectValue,
  formatEaseShort,
  normalizePoseValue,
  reverseSelectedKeys,
  sampleValueForTrackAt,
  selectValueToTrackEase,
  shiftSelectedKeys,
  stretchSelectedKeys,
  tryReverseSelectedKeys,
  tryShiftSelectedKeys,
  tryStretchSelectedKeys,
} from '../client/timelineDockUtils.js';
import { NativeTimelinePlayer } from '../client/timelinePlayer.js';
import { createTrackRuntimeAdapter } from '../client/trackRuntime.js';
import {
  buildBezierCurveBetweenPoints,
  computeFrameSideAnchor,
  oppositeEdgeSide,
  pickNearestEdgeSide,
} from '../client/wireGeometry.js';
import { getSvgEditorPageHtml } from '../page.js';
import type { SvgArtboardNode } from '../model.js';
import type { SvgTimelineTrack } from '../tracksContract.js';
import { compileTimelineTracks, sampleCompiledTracks } from '../trackSampler.js';

interface MockEl {
  attrs: Map<string, string>;
  style: Record<string, string>;
  parentElement: MockEl | null;
  setAttributeCount: number;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  hasAttribute(name: string): boolean;
  querySelectorAll(sel: string): MockEl[];
  querySelector(sel: string): MockEl | null;
}

function makeMockEl(initial: Record<string, string> = {}, parent: MockEl | null = null): MockEl {
  const attrs = new Map<string, string>(Object.entries(initial));
  const el: MockEl = {
    attrs,
    style: { opacity: '', display: '' },
    parentElement: parent,
    setAttributeCount: 0,
    getAttribute: (name) => (attrs.has(name) ? attrs.get(name)! : null),
    setAttribute: (name, value) => {
      el.setAttributeCount += 1;
      attrs.set(name, value);
    },
    removeAttribute: (name) => {
      attrs.delete(name);
    },
    hasAttribute: (name) => attrs.has(name),
    querySelectorAll: () => [],
    querySelector: () => null,
  };
  return el;
}

function makeFakeSvg(): SVGSVGElement {
  return {
    getAnimations: () => [],
    querySelectorAll: () => [],
    pauseAnimations: () => {},
    unpauseAnimations: () => {},
    setCurrentTime: () => {},
  } as unknown as SVGSVGElement;
}

test('adding an animation preserves playback of every linked legacy segment', () => {
  let migrate!: typeof import('../client/animationsTab.js').ensureAnimationsArray;
  jest.isolateModules(() => {
    for (const name of [
      'api',
      'artboardView',
      'editorDom',
      'editorState',
      'inspector',
      'timelineDock',
      'workbenchShell',
    ]) {
      jest.doMock('../client/' + name + '.js', () => ({}));
    }
    ({ ensureAnimationsArray: migrate } = require('../client/animationsTab.js'));
  });
  const legacy = validateSvgAssetSpec({
    schema: 1,
    controls: [],
    timeline: {
      animations: [],
      fps: 30,
      defaultSegmentId: 'second',
      segments: [
        {
          id: 'first',
          label: 'First',
          startMs: 20.5,
          endMs: 90,
          loop: false,
          nextSegmentId: 'second',
        },
        { id: 'second', label: 'Second', startMs: 125, endMs: 210, loop: true },
      ],
      tracks: [
        {
          id: 'move',
          kind: 'transform',
          targetId: 'shape',
          property: 'pose',
          pivot: [4, 6],
          keys: [
            { atMs: 0, value: { translate: [0, 0] }, ease: { cubicBezier: [0.4, 0.1, 0.62, 1] } },
            { atMs: 250, value: { translate: [40, 20] } },
          ],
        },
        {
          id: 'swap',
          kind: 'appearance',
          targetId: 'frames',
          property: 'frameSwap',
          frameIds: ['a', 'b'],
          keys: [
            { atMs: 0, value: 'a' },
            { atMs: 150, value: 'b' },
          ],
        },
        {
          id: 'glow',
          kind: 'paint',
          targetId: 'shape',
          property: 'glowIntensity',
          glowLayerId: 'halo',
          keys: [
            { atMs: 0, value: 0.25, ease: 'hold' },
            { atMs: 250, value: 0.8 },
          ],
        },
      ],
    },
  });
  const draft = structuredClone(legacy);
  migrate(draft).push({ id: 'new', label: 'New', durationMs: 200, tracks: [] });
  const saved = validateSvgAssetSpec(draft);
  const before = compileTimelineTracks(legacy);
  expect(resolveActiveAnimationTimeline(saved).activeAnimationId).toBe('second');
  expect(resolveActiveAnimationTimeline(saved, 'new').tracks).toEqual([]);
  for (const segment of legacy.timeline!.segments!) {
    const resolved = resolveActiveAnimationTimeline(saved, segment.id);
    const player = new NativeTimelinePlayer(makeFakeSvg(), resolved.timelineSpec);
    expect(player.segment).toEqual(segment);
    expect([player.start, player.end, player.loop]).toEqual([
      segment.startMs,
      segment.endMs,
      segment.loop,
    ]);
    expect(resolved.durationMs).toBe(segment.endMs - segment.startMs);
    const compiled = compileTimelineTracks({ timeline: resolved.timelineSpec });
    player.setPoseSink((atMs) => {
      expect(sampleCompiledTracks(compiled, atMs)).toEqual(sampleCompiledTracks(before, atMs));
    });
    player.setActivity(true, false);
    for (const fraction of [0, 0.1, 0.5, 0.9, 1]) {
      player.seek(segment.startMs + fraction * (segment.endMs - segment.startMs));
    }
    player.dispose();
  }
});

describe('SVG V2 frontend NativeTimelinePlayer runtime', () => {
  test('derives availability and duration from tracks and emits pose on sync & tick', () => {
    const tracks: SvgTimelineTrack[] = [
      {
        id: 'recoil',
        kind: 'transform',
        targetId: 'arm',
        property: 'pose',
        pivot: 'data-pivot',
        keys: [
          { atMs: 0, value: {} },
          { atMs: 900, value: { rotateDeg: -10 } },
        ],
      },
    ];
    const svg = makeFakeSvg();
    const player = new NativeTimelinePlayer(svg, {
      fps: 30,
      segments: [
        { id: 'idle', label: '待机', startMs: 0, endMs: 300, loop: true },
        { id: 'fire', label: '开火', startMs: 300, endMs: 900, loop: false, nextSegmentId: 'idle' },
      ],
      defaultSegmentId: 'idle',
      tracks,
    });

    expect(player.available).toBe(true);
    expect(player.hasTracks).toBe(true);
    expect(player.duration).toBe(900);

    const poses: Array<{ time: number; reason: string }> = [];
    player.setPoseSink((time, reason) => poses.push({ time, reason }));
    expect(poses.length).toBe(1);
    expect(poses[0]).toEqual({ time: 450, reason: 'sync' });

    // Cold auto cover time alignment works while inactive when customCoverTime is unset
    player.setResolvedAutoCoverTime(225);
    expect(player.coverTime).toBe(225);
    expect(poses[poses.length - 1]).toEqual({ time: 225, reason: 'sync' });

    // Activate player and seek updates pose synchronously
    player.setActivity(true, false);
    player.seek(120);
    expect(poses[poses.length - 1]).toEqual({ time: 120, reason: 'sync' });

    // Base preview mode suppresses pose emission and restores segment/time on exit
    const baseEvents: boolean[] = [];
    player.onBasePreviewChange = (flag) => baseEvents.push(flag);
    player.setBasePreviewMode(true);
    expect(player.basePreviewMode).toBe(true);
    expect(baseEvents).toEqual([true]);
    const countWhileBase = poses.length;

    player.setBasePreviewMode(false);
    expect(player.basePreviewMode).toBe(false);
    expect(baseEvents).toEqual([true, false]);
    expect(poses.length).toBeGreaterThan(countWhileBase);
    expect(poses[poses.length - 1].time).toBe(120);

    // Explicit custom cover overrides resolved auto cover
    player.setActivity(false, false);
    player.setCoverTime(380);
    expect(player.coverTime).toBe(380);
    expect(player.hasCustomCover).toBe(true);
    expect(poses[poses.length - 1]).toEqual({ time: 380, reason: 'sync' });

    player.dispose();
  });

  test('fires onPlayStateChange on toggle, replay, and seek', () => {
    const svg = makeFakeSvg();
    const player = new NativeTimelinePlayer(svg, { durationMs: 600 });
    const changes: boolean[] = [];
    player.onPlayStateChange = (playing) => changes.push(playing);

    player.toggle();
    player.toggle();
    player.seek(200);
    player.replay();

    expect(changes).toEqual([false, true, false, true]);
    player.dispose();
  });

  test('createTrackRuntimeAdapter applies 5 channels, skips redundant DOM writes, and restores base pose', () => {
    const root = makeMockEl();
    const arm = makeMockEl(
      { 'data-orig-id': 'arm', 'data-pivot': '96 108', transform: 'translate(2 0)' },
      root
    );
    const flash = makeMockEl({ 'data-orig-id': 'flash' }, root);
    const flash1 = makeMockEl({ 'data-orig-id': 'flash-1' }, flash);
    const flash2 = makeMockEl({ 'data-orig-id': 'flash-2' }, flash);
    const ring = makeMockEl({ 'data-orig-id': 'charge-ring' }, root);
    const accent = makeMockEl({ 'data-orig-id': 'accent', fill: '#8074dd' }, root);
    const halo = makeMockEl({ 'data-orig-id': 'halo' }, root);
    const haloSoft = makeMockEl({ 'data-orig-id': 'halo-soft', opacity: '0' }, halo);

    const byId: Record<string, MockEl> = {
      arm,
      flash,
      'flash-1': flash1,
      'flash-2': flash2,
      'charge-ring': ring,
      accent,
      halo,
      'halo-soft': haloSoft,
    };
    root.querySelectorAll = (sel: string) => {
      const m = /\[data-orig-id="([^"]+)"\]/.exec(sel);
      return m && byId[m[1]] ? [byId[m[1]]] : [];
    };
    root.querySelector = (sel: string) => root.querySelectorAll(sel)[0] ?? null;

    const node: SvgArtboardNode = {
      id: 'node-weapon',
      type: 'svg',
      title: 'Weapon',
      svgPath: 'weapon.svg',
      x: 0,
      y: 0,
      width: 320,
      height: 200,
      viewBox: { minX: 0, minY: 0, width: 320, height: 200 },
      byteSize: 1000,
      contentHash: 'hash-1',
      spec: {
        schema: 1,
        controls: [],
        timeline: {
          fps: 30,
          durationMs: 900,
          tracks: [
            {
              id: 'recoil',
              kind: 'transform',
              targetId: 'arm',
              property: 'pose',
              pivot: 'data-pivot',
              keys: [
                { atMs: 0, value: { translate: [0, 0], rotateDeg: 0 } },
                { atMs: 400, value: { translate: [-10, 0], rotateDeg: -12 } },
              ],
            },
            {
              id: 'flash-vis',
              kind: 'appearance',
              targetId: 'flash',
              property: 'visibility',
              keys: [
                { atMs: 0, value: false },
                { atMs: 300, value: true },
              ],
            },
            {
              id: 'flash-swap',
              kind: 'appearance',
              targetId: 'flash',
              property: 'frameSwap',
              frameIds: ['flash-1', 'flash-2'],
              keys: [
                { atMs: 0, value: null },
                { atMs: 300, value: 'flash-1' },
                { atMs: 360, value: 'flash-2' },
              ],
            },
            {
              id: 'charge',
              kind: 'trimPath',
              targetId: 'charge-ring',
              property: 'strokeProgress',
              keys: [
                { atMs: 0, value: 0 },
                { atMs: 400, value: 0.5 },
              ],
            },
            {
              id: 'accent-fill',
              kind: 'paint',
              targetId: 'accent',
              property: 'fill',
              keys: [
                { atMs: 0, value: '#8074dd' },
                { atMs: 400, value: '#ffffff' },
              ],
            },
            {
              id: 'glow',
              kind: 'paint',
              targetId: 'halo',
              property: 'glowIntensity',
              glowLayerId: 'halo-soft',
              keys: [
                { atMs: 0, value: 0 },
                { atMs: 400, value: 1 },
              ],
            },
            {
              id: 'clip-sw',
              kind: 'clipMask',
              targetId: 'accent',
              property: 'clipPath',
              keys: [
                { atMs: 0, value: null },
                { atMs: 300, value: 'clip-a' },
              ],
            },
          ],
        },
      },
    };

    const adapter = createTrackRuntimeAdapter(root as unknown as SVGSVGElement, node);
    expect(adapter).toBeDefined();
    expect(adapter!.trackCount).toBe(7);
    expect(adapter!.warnings).toEqual([]);

    // At t=0: strokeProgress=0 hides stroke-opacity, flash hidden, clip absent
    adapter!.applyAt(0);
    expect(flash.style.display).toBe('none');
    expect(ring.getAttribute('stroke-opacity')).toBe('0');
    expect(flash1.style.display).toBe('none');
    expect(flash2.style.display).toBe('none');

    // Re-applying identical t=0 must perform ZERO redundant setAttribute writes
    const writesAfterFirst =
      arm.setAttributeCount + ring.setAttributeCount + accent.setAttributeCount;
    adapter!.applyAt(0);
    expect(arm.setAttributeCount + ring.setAttributeCount + accent.setAttributeCount).toBe(
      writesAfterFirst
    );

    // At t=400: recoil applied after base transform, flash-2 active, stroke revealed, glow=1, clip-a bound
    adapter!.applyAt(400);
    expect(arm.getAttribute('transform')).toContain('translate(2 0)');
    expect(arm.getAttribute('transform')).toContain('rotate(-12)');
    expect(arm.getAttribute('transform')).toContain('translate(96 108)');
    expect(flash.style.display).toBe('');
    expect(flash1.style.display).toBe('none');
    expect(flash2.style.display).toBe('');
    expect(ring.getAttribute('stroke-dashoffset')).toBe('0.5000');
    expect(ring.getAttribute('stroke-opacity')).toBeNull();
    expect(accent.getAttribute('fill')).toBe('#ffffff');
    expect(accent.getAttribute('clip-path')).toBe('url(#clip-a)');
    expect(haloSoft.style.opacity).toBe('1.0000');

    // restoreBase restores exact original baseline
    adapter!.restoreBase();
    expect(arm.getAttribute('transform')).toBe('translate(2 0)');
    expect(accent.getAttribute('fill')).toBe('#8074dd');
    expect(accent.getAttribute('clip-path')).toBeNull();
    expect(ring.getAttribute('stroke-dasharray')).toBeNull();

    adapter!.dispose();
  });

  test('resolves sanitized clip/mask IDs, reveals source-hidden layers, and reapplies after cache invalidation', () => {
    const root = makeMockEl();
    const cutDef = makeMockEl({ 'data-orig-id': 'cut', id: 'ab_live_cut' }, root);
    const maskDef = makeMockEl({ 'data-orig-id': 'vis-mask', id: 'ab_live_mask' }, root);
    const hiddenLayer = makeMockEl(
      { 'data-orig-id': 'hidden-fx', display: 'none', 'data-source-hidden': 'true' },
      root
    );
    const frameHidden = makeMockEl(
      { 'data-orig-id': 'f-hidden', display: 'none', 'data-source-hidden': 'true' },
      root
    );
    const pivoted = makeMockEl({ 'data-orig-id': 'pivoted', 'data-pivot': '10 20' }, root);

    const byId: Record<string, MockEl> = {
      cut: cutDef,
      'vis-mask': maskDef,
      'hidden-fx': hiddenLayer,
      'f-hidden': frameHidden,
      pivoted,
    };
    root.querySelectorAll = (sel: string) => {
      const m = /\[data-orig-id="([^"]+)"\]/.exec(sel);
      return m && byId[m[1]] ? [byId[m[1]]] : [];
    };
    root.querySelector = (sel: string) => root.querySelectorAll(sel)[0] ?? null;

    const node: SvgArtboardNode = {
      id: 'node-r9',
      type: 'svg',
      title: 'R9 Parity',
      svgPath: 'r9.svg',
      x: 0,
      y: 0,
      width: 200,
      height: 200,
      viewBox: { minX: 0, minY: 0, width: 200, height: 200 },
      byteSize: 500,
      contentHash: 'hash-r9',
      spec: {
        schema: 1,
        controls: [],
        timeline: {
          fps: 30,
          durationMs: 600,
          tracks: [
            {
              id: 'clip-sanitized',
              kind: 'clipMask',
              targetId: 'pivoted',
              property: 'clipPath',
              keys: [{ atMs: 0, value: 'cut' }],
            },
            {
              id: 'mask-sanitized',
              kind: 'clipMask',
              targetId: 'pivoted',
              property: 'mask',
              keys: [{ atMs: 0, value: 'vis-mask' }],
            },
            {
              id: 'reveal-hidden',
              kind: 'appearance',
              targetId: 'hidden-fx',
              property: 'visibility',
              keys: [{ atMs: 0, value: true }],
            },
            {
              id: 'swap-hidden',
              kind: 'appearance',
              targetId: 'pivoted',
              property: 'frameSwap',
              frameIds: ['f-hidden'],
              keys: [{ atMs: 0, value: 'f-hidden' }],
            },
            {
              id: 'pose-45',
              kind: 'transform',
              targetId: 'pivoted',
              property: 'pose',
              pivot: 'data-pivot',
              keys: [{ atMs: 0, value: { rotateDeg: 45 } }],
            },
          ],
        },
      },
    };

    const adapter = createTrackRuntimeAdapter(root as unknown as SVGSVGElement, node)!;
    adapter.applyAt(0);

    // 1. Sanitized live DOM IDs used for clip-path & mask
    expect(pivoted.getAttribute('clip-path')).toBe('url(#ab_live_cut)');
    expect(pivoted.getAttribute('mask')).toBe('url(#ab_live_mask)');

    // 2. Source-hidden layers cleanly revealed (matching headless render.ts)
    expect(hiddenLayer.getAttribute('display')).toBeNull();
    expect(hiddenLayer.style.display).toBe('inline');
    expect(frameHidden.getAttribute('display')).toBeNull();
    expect(frameHidden.style.display).toBe('inline');

    // 3. Simulating QA baseline reset + invalidateCache reapplies identical timestamp pose
    pivoted.removeAttribute('transform');
    adapter.invalidateCache();
    adapter.applyAt(0);
    expect(pivoted.getAttribute('transform')).toContain('rotate(45)');

    // 4. restoreBase restores source display="none"
    adapter.restoreBase();
    expect(hiddenLayer.getAttribute('display')).toBe('none');
    expect(frameHidden.getAttribute('display')).toBe('none');

    adapter.dispose();
  });

  test('applies affineClip control override before pose track so baseline reset never erases pose', () => {
    const root = makeMockEl();
    const arm = makeMockEl({ 'data-orig-id': 'arm', 'data-pivot': '20 30' }, root);
    root.querySelectorAll = (sel: string) => (sel.includes('"arm"') ? [arm] : []);
    root.querySelector = (sel: string) => root.querySelectorAll(sel)[0] ?? null;

    const node: SvgArtboardNode = {
      id: 'node-affine-pose',
      type: 'svg',
      title: 'Affine + Pose',
      svgPath: 'ap.svg',
      x: 0,
      y: 0,
      width: 200,
      height: 200,
      viewBox: { minX: 0, minY: 0, width: 200, height: 200 },
      byteSize: 400,
      contentHash: 'hash-ap',
      spec: {
        schema: 1,
        controls: [
          {
            id: 'blink',
            type: 'slider',
            label: '眼睑',
            min: 0,
            max: 1,
            defaultValue: 0,
            bindings: [{ kind: 'affine-clip', targetSelector: '#lid' }],
          },
        ],
        timeline: {
          fps: 30,
          durationMs: 600,
          tracks: [
            {
              id: 'arm-pose',
              kind: 'transform',
              targetId: 'arm',
              property: 'pose',
              pivot: 'data-pivot',
              keys: [{ atMs: 0, value: { rotateDeg: 45 } }],
            },
            {
              id: 'lid-track',
              kind: 'clipMask',
              controlId: 'blink',
              property: 'affineClip',
              keys: [
                { atMs: 0, value: 0 },
                { atMs: 300, value: 1 },
              ],
            },
          ],
        },
      },
    };

    const overrideCalls: Array<Record<string, number>> = [];
    const adapter = createTrackRuntimeAdapter(root as unknown as SVGSVGElement, node, {
      onAffineClipOverrides: (overrides) => {
        overrideCalls.push(overrides);
        // Simulate applyControls calling restoreBaselineTransforms()
        arm.removeAttribute('transform');
      },
    })!;

    adapter.applyAt(0);
    expect(overrideCalls.length).toBe(1);
    expect(arm.getAttribute('transform')).toContain('rotate(45)');

    // Second frame with new affineClip value resets baseline inside callback, pose MUST still survive
    adapter.applyAt(300);
    expect(overrideCalls.length).toBe(2);
    expect(overrideCalls[1].blink).toBe(1);
    expect(arm.getAttribute('transform')).toContain('rotate(45)');

    adapter.dispose();
  });

  test('basePreviewMode exits cleanly on seek/toggle and notifies listener for QA state sync (R2)', () => {
    const svg = {
      getAnimations: () => [],
      querySelectorAll: () => [],
    } as unknown as SVGSVGElement;
    const player = new NativeTimelinePlayer(svg, {
      fps: 30,
      durationMs: 1000,
      tracks: [
        {
          id: 't1',
          kind: 'transform',
          targetId: 'arm',
          property: 'pose',
          keys: [
            { atMs: 0, value: { rotateDeg: 0 } },
            { atMs: 500, value: { rotateDeg: 30 } },
            { atMs: 1000, value: { rotateDeg: 0 } },
          ],
        },
        {
          id: 't2',
          kind: 'appearance',
          targetId: 'arm',
          property: 'opacity',
          keys: [
            { atMs: 500, value: 0.5 },
            { atMs: 1000, value: 1 },
          ],
        },
      ],
    });

    // F2 keyframe ticks deduplicated and sorted
    expect(player.trackCount).toBe(2);
    expect(player.keyframeTicks.map((k) => k.atMs)).toEqual([0, 500, 1000]);
    expect(player.keyframeTicks[1].summary).toContain('arm.pose');
    expect(player.keyframeTicks[1].summary).toContain('arm.opacity');

    const baseChanges: boolean[] = [];
    player.onBasePreviewChange = (flag) => baseChanges.push(flag);

    player.setBasePreviewMode(true);
    expect(player.basePreviewMode).toBe(true);
    expect(baseChanges).toEqual([true]);

    // Seeking while in base mode must notify listener to exit base mode
    player.seek(500);
    expect(player.basePreviewMode).toBe(false);
    expect(baseChanges).toEqual([true, false]);

    // Toggling play from base mode must also notify listener
    player.setBasePreviewMode(true);
    player.toggle();
    expect(player.basePreviewMode).toBe(false);
    expect(baseChanges).toEqual([true, false, true, false]);

    player.dispose();
  });

  test('controlEval aligns auto-pulse phase at end of cycle and gives track priority over slider default (R3)', () => {
    // At t=0 eyes are open (0), peak occurs mid-pulse near end of interval (3.4 - 0.14 = 3.26s)
    expect(evaluateAutoPulseNormalized(0, 3.4, 0.28)).toBe(0);
    expect(evaluateAutoPulseNormalized(1.5, 3.4, 0.28)).toBe(0);
    expect(evaluateAutoPulseNormalized(3.26, 3.4, 0.28)).toBeCloseTo(1, 5);

    // Track value lower than slider default still wins (matches headless CDP render.ts)
    expect(
      resolveSliderNormalizedValue({
        value: 0.8,
        min: 0,
        max: 1,
        trackNormalized: 0.2,
        pulseNormalized: 0.9,
      })
    ).toBeCloseTo(0.2, 6);

    // Without track override, auto-pulse takes max with slider value
    expect(
      resolveSliderNormalizedValue({
        value: 0.3,
        min: 0,
        max: 1,
        pulseNormalized: 0.75,
      })
    ).toBeCloseTo(0.75, 6);
  });

  test('timelineDock TrackEase presets validate against controls schema and preserve custom cubicBezier (S6 #1)', () => {
    for (const opt of EASE_OPTIONS) {
      const ease = selectValueToTrackEase(opt.value);
      expect(ease).not.toBeNull();
      expect(easeToSelectValue(ease!)).toBe(opt.value);
      const checked = validateSvgAssetSpec({
        schema: 1,
        controls: [],
        timeline: {
          durationMs: 900,
          fps: 30,
          tracks: [
            {
              id: `tr-${opt.value}`,
              kind: 'transform',
              targetId: 'arm',
              property: 'pose',
              keys: [
                { atMs: 0, value: { rotateDeg: 0 }, ease: ease! },
                { atMs: 900, value: { rotateDeg: 15 } },
              ],
            },
          ],
        },
      });
      expect(checked.timeline?.tracks?.[0].keys[0]).toMatchObject({ ease: ease! });
    }

    const customEase = { cubicBezier: [0.22, 1, 0.36, 1] as const };
    expect(easeToSelectValue(customEase)).toBe('custom');
    expect(formatEaseShort(customEase)).toBe('bezier(0.22,1,0.36,1)');
  });

  test('chooseRulerStepMs stays bounded for long legal durations up to 24h (S6 #7)', () => {
    const dayMs = 86_400_000;
    const stepDay = chooseRulerStepMs(dayMs, 900);
    expect(Math.floor(dayMs / stepDay) + 1).toBeLessThanOrEqual(40);

    const stepZoomed = chooseRulerStepMs(dayMs, 3600);
    expect(Math.floor(dayMs / stepZoomed) + 1).toBeLessThanOrEqual(60);

    const stepShort = chooseRulerStepMs(900, 800);
    expect(stepShort).toBeGreaterThanOrEqual(50);
    expect(Math.floor(900 / stepShort) + 1).toBeLessThanOrEqual(20);
  });

  test('muting an affineClip track clears stale override callback cleanly (S6 #10)', () => {
    const root = makeMockEl();
    const node: SvgArtboardNode = {
      id: 'node-affine-mute',
      type: 'svg',
      title: 'Affine Mute',
      svgPath: 'am.svg',
      x: 0,
      y: 0,
      width: 200,
      height: 200,
      viewBox: { minX: 0, minY: 0, width: 200, height: 200 },
      byteSize: 300,
      contentHash: 'hash-am',
      spec: {
        schema: 1,
        controls: [
          {
            id: 'blink',
            type: 'slider',
            label: '眼睑',
            min: 0,
            max: 1,
            defaultValue: 0,
            bindings: [{ kind: 'affine-clip', targetSelector: '#lid' }],
          },
        ],
        timeline: {
          fps: 30,
          durationMs: 600,
          tracks: [
            {
              id: 'lid-track',
              kind: 'clipMask',
              controlId: 'blink',
              property: 'affineClip',
              keys: [
                { atMs: 0, value: 0 },
                { atMs: 300, value: 1 },
              ],
            },
          ],
        },
      },
    };

    const overrideHistory: Array<Record<string, number>> = [];
    const adapter = createTrackRuntimeAdapter(root as unknown as SVGSVGElement, node, {
      onAffineClipOverrides: (ov) => overrideHistory.push({ ...ov }),
    })!;

    adapter.applyAt(300);
    expect(overrideHistory[overrideHistory.length - 1]).toEqual({ blink: 1 });

    adapter.setTrackMuteSolo?.(new Set(['lid-track']), null);
    expect(overrideHistory[overrideHistory.length - 1]).toEqual({});

    adapter.dispose();
  });

  test('qaPromptBuilder emits easing, Spec-only CLI updates, and the frozen-board repair guard', () => {
    const track: SvgTimelineTrack = {
      id: 'arm-recoil',
      kind: 'transform',
      targetId: 'arm',
      property: 'pose',
      keys: [
        { atMs: 0, value: { rotateDeg: 0 }, ease: { cubicBezier: [0, 0, 0.2, 1] } },
        { atMs: 400, value: { rotateDeg: -12 } },
      ],
    };
    const frozenNode: SvgArtboardNode = {
      id: 'node-frozen',
      type: 'svg',
      title: 'Frozen Sword',
      svgPath: 'sword.svg',
      x: 0,
      y: 0,
      width: 320,
      height: 200,
      viewBox: { minX: 0, minY: 0, width: 320, height: 200 },
      byteSize: 800,
      contentHash: 'hash-live',
      baseFrozenHash: 'hash-frozen',
      spec: {
        schema: 1,
        controls: [],
        timeline: { durationMs: 900, fps: 30, tracks: [track] },
      },
    };

    const kfPrompt = buildKeyframeRepairPrompt({
      canvasId: 'canvas-1',
      canvasTitle: 'Weapons',
      node: frozenNode,
      track,
      keyIndex: 0,
      atMs: 0,
    });
    expect(kfPrompt).toContain('ease: {"cubicBezier":[0,0,0.2,1]}');
    expect(kfPrompt).not.toContain('easing:');
    const target = '--standalone --canvas-id "canvas-1" --node-id node-frozen';
    expect(kfPrompt).toContain(`\`taptap-maker svg inspect ${target} --geometry=true --json\``);
    expect(kfPrompt).toContain('只编辑轨道 `spec.timeline.tracks`');
    expect(kfPrompt).toContain(`\`taptap-maker svg update ${target} --spec SPEC.json --json\``);
    expect(kfPrompt).toContain(
      `\`taptap-maker svg render ${target} --out FRAME.png --time-ms 0 --json\``
    );
    expect(kfPrompt).not.toContain('--file');

    const reviewPrompt = buildReviewPrompt({
      canvasId: 'canvas-1',
      canvasTitle: 'Weapons',
      node: frozenNode,
      stamp: {
        id: 'st-1',
        type: 'stamp',
        label: '需修改',
        stampId: 'revise',
        x: 10,
        y: 10,
        width: 24,
        height: 24,
      },
      review: {
        targetNodeId: frozenNode.id,
        status: 'open',
        mode: 'in-place',
        round: 1,
        comment: '抬手节奏太慢',
      },
    });
    expect(reviewPrompt).toContain('`svg patch-layer` 改命中层、`svg set-pivots` 调枢轴');
    expect(reviewPrompt).toContain('`svg update --spec` 改动效或控件，原板热同步');
    expect(reviewPrompt).toContain('底稿已冻结，整板返修须经用户确认。');
    expect(reviewPrompt).not.toContain('--repair begin');
    expect(reviewPrompt).not.toContain('--placeholder');
  });

  test('batch shift, proportional time stretch, reverse, seamless loop, and interpolated sampling work accurately (Pro Workbench)', () => {
    const tracks: SvgTimelineTrack[] = [
      {
        id: 'arm-pose',
        kind: 'transform',
        targetId: 'arm',
        property: 'pose',
        keys: [
          { atMs: 0, value: { translate: [0, 0], rotateDeg: 0 } },
          { atMs: 200, value: { translate: [-10, 4], rotateDeg: -20 } },
          { atMs: 400, value: { translate: [-20, 8], rotateDeg: -40 } },
        ],
      },
      {
        id: 'alpha',
        kind: 'appearance',
        targetId: 'arm',
        property: 'opacity',
        keys: [
          { atMs: 0, value: 0.2 },
          { atMs: 400, value: 1 },
        ],
      },
    ];

    // Interpolated mid-frame sampling for +Key / Auto-Key
    const midPose = sampleValueForTrackAt(tracks[0], 100) as {
      translate?: [number, number];
      rotateDeg?: number;
    };
    expect(midPose.translate?.[0]).toBeCloseTo(-5, 1);
    expect(midPose.rotateDeg).toBeCloseTo(-10, 1);
    expect(normalizePoseValue({ translate: [0, 0], rotateDeg: 0, scale: [1, 1] })).toEqual({});

    // Batch shift moves selected keys across tracks cleanly
    const shifted = shiftSelectedKeys(
      tracks,
      [
        { trackId: 'arm-pose', keyIndex: 1 },
        { trackId: 'arm-pose', keyIndex: 2 },
      ],
      100,
      900
    );
    expect(shifted.length).toBe(2);
    expect(tracks[0].keys.map((k) => k.atMs)).toEqual([0, 300, 500]);

    // Proportional Time Stretch compresses [300, 500] to 50% anchored at 300 => [300, 400]
    const stretched = stretchSelectedKeys(tracks, shifted, 300, 0.5, 900);
    expect(tracks[0].keys.map((k) => k.atMs)).toEqual([0, 300, 400]);

    // Reverse mirrors selected timestamps in-place
    reverseSelectedKeys(tracks, stretched);
    expect(tracks[0].keys[1].atMs).toBe(300);
    expect((tracks[0].keys[1].value as { rotateDeg?: number }).rotateDeg).toBe(-40);
    expect((tracks[0].keys[2].value as { rotateDeg?: number }).rotateDeg).toBe(-20);

    // Seamless loop syncs start value (t=0) to end (t=900)
    const touched = applySeamlessLoopToTracks(tracks, 0, 900);
    expect(touched).toBe(2);
    expect(tracks[1].keys[tracks[1].keys.length - 1]).toEqual({ atMs: 900, value: 0.2 });

    // Ruler major + minor ticks stay well-formed
    const { majorTicks, minorTicks } = chooseRulerTicks(900, 800);
    expect(majorTicks[0]).toBe(0);
    expect(majorTicks.length).toBeLessThanOrEqual(20);
    expect(minorTicks.length).toBeGreaterThan(majorTicks.length);
  });

  test('NativeTimelinePlayer supports temporary workRange loop and previewFps throttle', () => {
    const svg = makeFakeSvg();
    const player = new NativeTimelinePlayer(svg, {
      fps: 60,
      durationMs: 1000,
      segments: [{ id: 'idle', label: '待机', startMs: 0, endMs: 1000, loop: false }],
      defaultSegmentId: 'idle',
    });

    player.setWorkRange({ startMs: 200, endMs: 450 });
    expect(player.start).toBe(200);
    expect(player.end).toBe(450);
    expect(player.loop).toBe(true);

    player.setPreviewFps(15);
    expect(player.previewFps).toBe(15);

    player.setWorkRange(null);
    expect(player.start).toBe(0);
    expect(player.end).toBe(1000);
    expect(player.loop).toBe(false);

    // replay(segmentId) clears temporary workRange and full-range seek stays unclamped by workRange
    player.setActivity(true, false);
    player.setWorkRange({ startMs: 200, endMs: 450 });
    player.seek(800);
    expect(player.displayTime).toBe(800);
    expect(player.replay('idle')).toBe(true);
    expect(player.workRange).toBeNull();
    expect(player.start).toBe(0);
    expect(player.end).toBe(1000);
    player.dispose();
  });

  test('review fixes: preserves mirror scale, rejects key collisions, mirrors bezier on reverse, anchors both loop ends, and emits timelineTarget spec-only prompts', () => {
    // 1. Negative mirror scale [-1, 1] is preserved cleanly
    expect(normalizePoseValue({ translate: [12, 0], scale: [-1, 1] })).toEqual({
      translate: [12, 0],
      scale: [-1, 1],
    });

    // 2. Shift/stretch/reverse reject collisions without swallowing keys or mutating untouched fractional keys
    const tracks: SvgTimelineTrack[] = [
      {
        id: 't1',
        kind: 'appearance',
        targetId: 'part',
        property: 'opacity',
        keys: [
          { atMs: 12.5, value: 0.1 },
          { atMs: 100, value: 0.4, ease: { cubicBezier: [0.2, 0.8, 0.4, 1] } },
          { atMs: 200, value: 0.9 },
          { atMs: 250, value: 1 },
        ],
      },
    ];
    const shiftCollision = tryShiftSelectedKeys(tracks, [{ trackId: 't1', keyIndex: 2 }], 50, 500);
    expect(shiftCollision.ok).toBe(false);
    expect(tracks[0].keys.map((k) => k.atMs)).toEqual([12.5, 100, 200, 250]);

    const stretchCollision = tryStretchSelectedKeys(
      tracks,
      [
        { trackId: 't1', keyIndex: 1 },
        { trackId: 't1', keyIndex: 2 },
      ],
      100,
      1.5,
      500
    );
    expect(stretchCollision.ok).toBe(false);
    expect(tracks[0].keys.length).toBe(4);

    // Reverse mirrors outgoing cubicBezier [x1, y1, x2, y2] -> [1-x2, 1-y2, 1-x1, 1-y1]
    const revOk = tryReverseSelectedKeys(tracks, [
      { trackId: 't1', keyIndex: 1 },
      { trackId: 't1', keyIndex: 2 },
    ]);
    expect(revOk.ok).toBe(true);
    expect(tracks[0].keys[0].atMs).toBe(12.5);
    expect((tracks[0].keys[1] as { ease?: { cubicBezier?: number[] } }).ease).toEqual({
      cubicBezier: [0.6, 0, 0.8, 0.2],
    });

    // 3. Mid-range seamless loop anchors BOTH rangeStartMs and rangeEndMs with pre-mutation start value
    const loopTracks: SvgTimelineTrack[] = [
      {
        id: 'op',
        kind: 'appearance',
        targetId: 'part',
        property: 'opacity',
        keys: [
          { atMs: 0, value: 0 },
          { atMs: 100, value: 1 },
        ],
      },
    ];
    applySeamlessLoopToTracks(loopTracks, 25, 75);
    const kStart = loopTracks[0].keys.find((k) => k.atMs === 25);
    const kEnd = loopTracks[0].keys.find((k) => k.atMs === 75);
    expect(kStart?.value).toBeCloseTo(0.25, 3);
    expect(kEnd?.value).toBeCloseTo(0.25, 3);

    // 4. Timeline-targeted reviews update the Spec on the original artboard.
    const node: SvgArtboardNode = {
      id: 'node-tt',
      type: 'svg',
      title: 'Weapon Board',
      svgPath: 'w.svg',
      x: 0,
      y: 0,
      width: 320,
      height: 200,
      viewBox: { minX: 0, minY: 0, width: 320, height: 200 },
      byteSize: 500,
      contentHash: 'hash-tt',
      baseFrozenHash: 'hash-tt',
    };
    const stamp = {
      id: 'st-tt',
      type: 'stamp' as const,
      label: '动效待修',
      stampId: 'revise',
      x: 10,
      y: 10,
      width: 24,
      height: 24,
    };
    const review = {
      targetNodeId: node.id,
      status: 'open' as const,
      mode: 'in-place' as const,
      round: 1,
      comment: '补一点回弹过冲',
      timelineTarget: { trackIds: ['arm-pose'], rangeMs: [150, 450] as [number, number] },
    };
    const singlePrompt = buildReviewPrompt({
      canvasId: 'c1',
      canvasRevision: 7,
      node,
      stamp,
      review,
    });
    const batchPrompt = buildBatchReviewPrompt({
      canvasId: 'c1',
      canvasRevision: 7,
      entries: [{ node, stamp, review }],
    });
    for (const prompt of [singlePrompt, batchPrompt]) {
      expect(prompt).toContain(
        '`taptap-maker svg update --standalone --canvas-id "c1" --node-id "node-tt" ' +
          '--review-id "st-tt" --expected-revision 7 --spec SPEC.json --summary "<轨道调整>" --json`'
      );
      expect(prompt).toContain('提交完整 Spec，仅改 `spec.timeline.tracks`，原板热同步');
      expect(prompt).toContain('时间轴 `arm-pose` · 150–450ms');
      expect(prompt).not.toContain('--repair begin');
      expect(prompt).not.toContain('--base-content-hash');
      expect(prompt).not.toContain('--placeholder');
      expect(prompt).not.toContain('--file');
    }
  });

  test('4-side edge geometry selects nearest port side and routes vertical/horizontal Bezier paths cleanly', () => {
    expect(oppositeEdgeSide('left')).toBe('right');
    expect(oppositeEdgeSide('right')).toBe('left');
    expect(oppositeEdgeSide('top')).toBe('bottom');
    expect(oppositeEdgeSide('bottom')).toBe('top');

    const box = { x: 100, y: 100, width: 200, height: 100 };
    expect(pickNearestEdgeSide(box, { x: 200, y: 80 })).toBe('top');
    expect(pickNearestEdgeSide(box, { x: 200, y: 220 })).toBe('bottom');
    expect(pickNearestEdgeSide(box, { x: 70, y: 150 })).toBe('left');
    expect(pickNearestEdgeSide(box, { x: 330, y: 150 })).toBe('right');

    const upper = { x: 100, y: 0, width: 200, height: 120 };
    const lower = { x: 100, y: 260, width: 200, height: 120 };
    const p0 = computeFrameSideAnchor(upper, 'bottom');
    const p1 = computeFrameSideAnchor(lower, 'top');
    const geom = buildBezierCurveBetweenPoints(p0, 'bottom', p1, 'top');
    expect(geom.fromSide).toBe('bottom');
    expect(geom.toSide).toBe('top');
    expect(geom.p0).toEqual({ x: 200, y: 120 });
    expect(geom.p1).toEqual({ x: 200, y: 260 });
    expect(geom.d).toContain('M 200 120 C ');
  });

  test('SVG editor page injects shared design system tokens, backpack trigger, animations tab, and stage isolation CSS', () => {
    const html = getSvgEditorPageHtml();
    expect(html).toContain('--mk-page');
    expect(html).toContain('id="studio-backpack-btn"');
    expect(html).toContain('data-tab="animations"');
    expect(html).toContain('.canvas[data-stage-active] :is(');
    expect(html).toContain('.studio-header-bar');
    expect(html).toContain('.backpack-modal');
    expect(html).toContain('.group-envelope');
  });

  test('timeline.animations validates independent clips and resolves active animation cleanly', () => {
    const spec = validateSvgAssetSpec({
      schema: 1,
      controls: [],
      timeline: {
        fps: 60,
        defaultAnimationId: 'walk',
        animations: [
          {
            id: 'idle',
            label: '待机',
            durationMs: 1600,
            loop: 'loop',
            tracks: [
              {
                id: 'idle_body',
                kind: 'transform',
                targetId: 'body',
                property: 'pose',
                keys: [
                  { atMs: 0, value: { translate: [0, 0] } },
                  { atMs: 800, value: { translate: [0, -3] } },
                  { atMs: 1600, value: { translate: [0, 0] } },
                ],
              },
            ],
          },
          {
            id: 'walk',
            label: '走路',
            durationMs: 900,
            loop: 'once',
            tracks: [
              {
                id: 'walk_leg',
                kind: 'transform',
                targetId: 'leg_l',
                property: 'pose',
                keys: [
                  { atMs: 0, value: { rotateDeg: -15 } },
                  { atMs: 900, value: { rotateDeg: 15 } },
                ],
              },
            ],
          },
        ],
      },
    });

    const def = resolveActiveAnimationTimeline(spec);
    expect(def.isMultiClip).toBe(true);
    expect(def.activeAnimationId).toBe('walk');
    expect(def.loopMode).toBe('once');
    expect(def.tracks.map((t) => t.id)).toEqual(['walk_leg']);

    const picked = resolveActiveAnimationTimeline(spec, 'idle');
    expect(picked.activeAnimationId).toBe('idle');
    expect(picked.loopMode).toBe('loop');
    expect(picked.durationMs).toBe(1600);
    expect(picked.tracks.map((t) => t.id)).toEqual(['idle_body']);

    expect(() =>
      validateSvgAssetSpec({
        schema: 1,
        controls: [],
        timeline: {
          defaultAnimationId: 'missing',
          animations: [{ id: 'idle', label: '待机', durationMs: 1000 }],
        },
      })
    ).toThrow(/defaultAnimationId/);
  });
});

test('timeline property and shared easing labels use general motion terms', () => {
  expect(TRACK_PROP_META.affineClip.label).toBe('仿射裁切');
  expect(EASE_OPTIONS.map(({ label }) => label)).toEqual(
    expect.arrayContaining(['急停 Snap', '预备回弹 Back'])
  );
});
