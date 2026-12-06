import { evaluateAutoPulseNormalized, resolveSliderNormalizedValue } from '../controlEval.js';
import { validateSvgAssetSpec } from '../controls.js';
import { buildKeyframeRepairPrompt, buildReviewPrompt } from '../client/qaPromptBuilder.js';
import {
  chooseRulerStepMs,
  EASE_OPTIONS,
  easeToSelectValue,
  formatEaseShort,
  selectValueToTrackEase,
} from '../client/timelineDockUtils.js';
import { NativeTimelinePlayer } from '../client/timelinePlayer.js';
import { createTrackRuntimeAdapter } from '../client/trackRuntime.js';
import type { SvgArtboardNode } from '../model.js';
import type { SvgTimelineTrack } from '../tracksContract.js';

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

  test('qaPromptBuilder emits valid ease/svg/out_path and mutually exclusive frozen-board review paths (S6 #1 & #6)', () => {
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
    expect(kfPrompt).toContain('不要传 `svg`');
    expect(kfPrompt).not.toContain('不要传 `content`');
    expect(kfPrompt).toContain('out_path:');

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
    expect(reviewPrompt).toContain('路径 A');
    expect(reviewPrompt).toContain('路径 B');
    expect(reviewPrompt).toContain('不要调用整板 `repair: "begin"`');
    expect(reviewPrompt).not.toContain('2. **先在原板启动返修**');
  });
});
