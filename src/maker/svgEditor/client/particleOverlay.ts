import {
  collectHiddenParticleSourceLayerIds,
  resolveEffectiveParticleSpec,
  type SvgParticleEffectEntry,
  type SvgParticleLayerOrder,
  type SvgParticleSpec,
} from '../particleContract.js';
import {
  createParticleRenderer,
  type ParticleRenderer,
} from '../particleRenderer.js';
import {
  CascadeParticleSimulator,
  type CascadePose,
  type CascadeSimOverrides,
  type CascadeSimStats,
} from '../particleSim.js';
import { ParticleTextureAtlas } from '../particleTextureAtlas.js';
import type { SvgArtboardNode } from '../model.js';
import { subscribeFrame, unsubscribeFrame } from './frameTicker.js';
import { inlineCache, state, timelinePlayers } from './editorState.js';

function getFrameSvgRoot(frameEl: HTMLElement): SVGSVGElement | null {
  return (
    frameEl
      .querySelector<HTMLElement>('.artboard-svg-host')
      ?.shadowRoot?.querySelector<SVGSVGElement>('svg') ?? null
  );
}

export interface ParticlePreviewOptions {
  enabled: boolean;
  effectId?: string;
  showSources: boolean;
  dragAnchor: boolean;
  layerOrderOverride?: SvgParticleLayerOrder;
  customPoint?: { x: number; y: number };
  overrides: CascadeSimOverrides;
  emitterOverrides: Record<string, boolean>;
  playing: boolean;
}

interface ActiveParticleOverlay {
  nodeId: string;
  frameEl: HTMLElement;
  canvas: HTMLCanvasElement;
  renderer: ParticleRenderer;
  atlas: ParticleTextureAtlas;
  sim: CascadeParticleSimulator;
  spec: SvgParticleSpec;
  effect: SvgParticleEffectEntry;
  tickerKey: string;
  lastTs: number;
  lastSvgTimeMs: number | null;
  dragging: boolean;
  warnings: string[];
  statsListener?: () => void;
  cleanupPointer?: () => void;
}

const previewOptionsByNode = new Map<string, ParticlePreviewOptions>();
const activeOverlays = new Map<string, ActiveParticleOverlay>();
const hiddenSourceRecords = new WeakMap<
  Element,
  { attrDisplay: string | null; styleDisplay: string; stylePriority: string }
>();
const statsListeners = new Map<string, Set<() => void>>();

let overlaySeq = 0;

function defaultOptions(): ParticlePreviewOptions {
  return {
    enabled: true,
    showSources: false,
    dragAnchor: false,
    overrides: { rateScale: 1, sizeScale: 1, speedScale: 1, gravityScale: 1 },
    emitterOverrides: {},
    playing: true,
  };
}

export function getParticlePreviewOptions(nodeId: string): ParticlePreviewOptions {
  let opts = previewOptionsByNode.get(nodeId);
  if (!opts) {
    opts = defaultOptions();
    previewOptionsByNode.set(nodeId, opts);
  }
  return opts;
}

export function patchParticlePreviewOptions(
  nodeId: string,
  patch: Partial<ParticlePreviewOptions>
): ParticlePreviewOptions {
  const prev = getParticlePreviewOptions(nodeId);
  const next: ParticlePreviewOptions = {
    ...prev,
    ...patch,
    overrides: patch.overrides ? { ...prev.overrides, ...patch.overrides } : prev.overrides,
    emitterOverrides: patch.emitterOverrides
      ? { ...prev.emitterOverrides, ...patch.emitterOverrides }
      : prev.emitterOverrides,
  };
  previewOptionsByNode.set(nodeId, next);
  return next;
}

export function subscribeParticleStats(nodeId: string, listener: () => void): () => void {
  let set = statsListeners.get(nodeId);
  if (!set) {
    set = new Set();
    statsListeners.set(nodeId, set);
  }
  set.add(listener);
  return () => {
    set?.delete(listener);
    if (set && set.size === 0) statsListeners.delete(nodeId);
  };
}

function notifyStats(nodeId: string) {
  const set = statsListeners.get(nodeId);
  if (!set) return;
  for (const fn of set) fn();
}

export function getActiveParticleSnapshot(nodeId: string): {
  backend: 'webgl2' | 'canvas2d';
  stats: CascadeSimStats;
  warnings: string[];
  effectId: string;
} | null {
  const entry = activeOverlays.get(nodeId);
  if (!entry) return null;
  return {
    backend: entry.renderer.backend,
    stats: entry.sim.getStats(),
    warnings: [...entry.warnings],
    effectId: entry.effect.id,
  };
}

export function getRawNodeSvg(node: SvgArtboardNode): string | undefined {
  const cached = inlineCache.get(node.id);
  return cached?.svg;
}

export function resolveNodeParticleSpec(node: SvgArtboardNode): SvgParticleSpec | undefined {
  return resolveEffectiveParticleSpec(node.spec?.particle, getRawNodeSvg(node));
}

function findSvgLayer(svg: SVGSVGElement, layerId: string): SVGGraphicsElement | null {
  const byOrig = svg.querySelector(`[data-orig-id="${CSS.escape(layerId)}"]`);
  if (byOrig && 'getBBox' in byOrig) return byOrig as SVGGraphicsElement;
  const byId = svg.getElementById?.(layerId);
  if (byId && 'getBBox' in byId) return byId as SVGGraphicsElement;
  return null;
}

function syncHiddenParticleSourceLayers(
  frameEl: HTMLElement,
  spec: SvgParticleSpec | undefined,
  hideSources: boolean
) {
  const svg = getFrameSvgRoot(frameEl);
  if (!svg) return;

  // Restore any previously hidden source layers first.
  const prevHidden = Array.from(svg.querySelectorAll('[data-particle-source-hidden="1"]'));
  for (const el of prevHidden) {
    const record = hiddenSourceRecords.get(el);
    if (!record || record.attrDisplay === null) {
      el.removeAttribute('display');
    } else {
      el.setAttribute('display', record.attrDisplay);
    }
    const style = (el as unknown as { style?: CSSStyleDeclaration }).style;
    if (style) {
      if (record && record.styleDisplay) {
        style.setProperty('display', record.styleDisplay, record.stylePriority);
      } else {
        style.removeProperty('display');
      }
    }
    el.removeAttribute('data-particle-source-hidden');
  }

  if (!spec || !hideSources) return;
  const ids = collectHiddenParticleSourceLayerIds(spec);
  for (const id of ids) {
    const target = findSvgLayer(svg, id);
    if (!target) continue;
    const style = (target as unknown as { style?: CSSStyleDeclaration }).style;
    hiddenSourceRecords.set(target, {
      attrDisplay: target.getAttribute('display'),
      styleDisplay: style?.getPropertyValue('display') ?? '',
      stylePriority: style?.getPropertyPriority('display') ?? '',
    });
    target.setAttribute('display', 'none');
    style?.setProperty('display', 'none', 'important');
    target.setAttribute('data-particle-source-hidden', '1');
  }
}

function parseAnchorCoords(raw: string | null): [number, number] | null {
  if (!raw) return null;
  const parts = raw.trim().split(/[\s,]+/).map(Number);
  if (parts.length !== 2 || !parts.every(Number.isFinite)) return null;
  return [parts[0], parts[1]];
}

function computeLayerAnchorPose(
  frameEl: HTMLElement,
  width: number,
  height: number,
  layerId: string,
  anchorName?: string
): CascadePose | null {
  const svg = getFrameSvgRoot(frameEl);
  if (!svg) return null;
  const target = findSvgLayer(svg, layerId);
  if (!target) return null;

  try {
    const vb = svg.viewBox?.baseVal;
    const vbX = vb && vb.width > 0 ? vb.x : 0;
    const vbY = vb && vb.height > 0 ? vb.y : 0;
    const vbW = vb && vb.width > 0 ? vb.width : width;
    const vbH = vb && vb.height > 0 ? vb.height : height;

    let localPt: [number, number] | null = null;
    if (anchorName && anchorName !== 'pivot') {
      localPt = parseAnchorCoords(target.getAttribute(`data-anchor-${anchorName}`));
    }
    if (!localPt) {
      localPt = parseAnchorCoords(target.getAttribute('data-pivot'));
    }
    if (!localPt) {
      const box = target.getBBox();
      localPt = [box.x + box.width * 0.5, box.y + box.height * 0.5];
    }

    const svgCtm = svg.getScreenCTM();
    const targetCtm = target.getScreenCTM();
    let x = localPt[0];
    let y = localPt[1];
    let angle = 0;

    if (svgCtm && targetCtm) {
      const rel = svgCtm.inverse().multiply(targetCtm);
      x = rel.a * localPt[0] + rel.c * localPt[1] + rel.e;
      y = rel.b * localPt[0] + rel.d * localPt[1] + rel.f;
      angle = Math.atan2(rel.b, rel.a);
    }

    return {
      x: ((x - vbX) / Math.max(1e-4, vbW)) * width,
      y: ((y - vbY) / Math.max(1e-4, vbH)) * height,
      angle,
      scale: 1,
    };
  } catch {
    return null;
  }
}

function resolveEffectEntry(
  spec: SvgParticleSpec,
  preferredId?: string
): SvgParticleEffectEntry {
  return (
    (preferredId ? spec.effects.find((e) => e.id === preferredId) : undefined) ??
    (spec.defaultEffectId
      ? spec.effects.find((e) => e.id === spec.defaultEffectId)
      : undefined) ??
    spec.effects[0]
  );
}

function computePose(
  entry: ActiveParticleOverlay,
  opts: ParticlePreviewOptions,
  width: number,
  height: number
): CascadePose {
  if (opts.customPoint && opts.dragAnchor) {
    return { x: opts.customPoint.x, y: opts.customPoint.y, angle: 0, scale: 1 };
  }
  const mount = entry.effect.mount;
  if (mount?.mode === 'layer-anchor' && mount.layerId) {
    const anchored = computeLayerAnchorPose(
      entry.frameEl,
      width,
      height,
      mount.layerId,
      mount.anchorName
    );
    if (anchored) return anchored;
  }
  if (mount?.mode === 'point' && mount.x !== undefined && mount.y !== undefined) {
    return { x: mount.x, y: mount.y, angle: 0, scale: 1 };
  }
  return { x: width * 0.5, y: height * 0.5, angle: 0, scale: 1 };
}

function applyCanvasLayerOrder(canvas: HTMLCanvasElement, order: SvgParticleLayerOrder) {
  canvas.dataset.layerOrder = order;
  canvas.style.zIndex = order === 'back' ? '0' : '4';
}

export function disposeParticleOverlay(nodeId: string): void {
  const existing = activeOverlays.get(nodeId);
  if (!existing) return;
  activeOverlays.delete(nodeId);
  unsubscribeFrame(existing.tickerKey);
  existing.cleanupPointer?.();
  syncHiddenParticleSourceLayers(existing.frameEl, existing.spec, false);
  existing.atlas.dispose();
  existing.renderer.dispose();
  existing.canvas.remove();
}

export function disposeAllParticleOverlays(exceptNodeId?: string): void {
  for (const nodeId of Array.from(activeOverlays.keys())) {
    if (exceptNodeId && nodeId === exceptNodeId) continue;
    disposeParticleOverlay(nodeId);
  }
}

export function resetParticleOverlay(nodeId: string): void {
  const entry = activeOverlays.get(nodeId);
  if (!entry) return;
  entry.sim.reset();
  entry.lastSvgTimeMs = null;
  const width = Math.max(1, entry.frameEl.clientWidth || 512);
  const height = Math.max(1, entry.frameEl.clientHeight || 512);
  const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
  entry.renderer.render(entry.sim.collectDrawFrame(entry.atlas.getMaterials(), width, height, dpr));
  notifyStats(nodeId);
}

export function syncParticleOverlayForArtboard(
  node: SvgArtboardNode,
  frameEl: HTMLElement
): void {
  const rawSvg = getRawNodeSvg(node);
  const spec = resolveEffectiveParticleSpec(node.spec?.particle, rawSvg);
  const isForeground = state.selectedId === node.id;

  if (!spec || !rawSvg) {
    disposeParticleOverlay(node.id);
    syncHiddenParticleSourceLayers(frameEl, undefined, false);
    return;
  }

  const opts = getParticlePreviewOptions(node.id);
  if (!opts.enabled || !isForeground) {
    // Keep only the active foreground artboard holding a live WebGL context (60 FPS budget).
    disposeParticleOverlay(node.id);
    syncHiddenParticleSourceLayers(frameEl, spec, opts.enabled && !opts.showSources);
    return;
  }

  // Release any other artboard's WebGL context before activating this one.
  disposeAllParticleOverlays(node.id);

  const effect = resolveEffectEntry(spec, opts.effectId);
  const layerOrder = opts.layerOrderOverride ?? effect.mount?.layerOrder ?? 'front';
  const existing = activeOverlays.get(node.id);

  if (existing && existing.frameEl === frameEl && existing.canvas.isConnected) {
    const effectChanged = existing.effect.id !== effect.id || existing.effect.xml !== effect.xml;
    existing.spec = spec;
    existing.effect = effect;
    if (effectChanged) {
      const width = Math.max(1, frameEl.clientWidth || node.width || 512);
      const height = Math.max(1, frameEl.clientHeight || node.height || 512);
      existing.sim = new CascadeParticleSimulator(effect.xml, {
        ppm: spec.ppm ?? 100,
        pose: computePose(existing, opts, width, height),
      });
    } else {
      existing.sim.setPpm(spec.ppm ?? 100);
    }
    existing.sim.setOverrides(opts.overrides);
    for (const [name, enabled] of Object.entries(opts.emitterOverrides)) {
      existing.sim.setEmitterEnabled(name, enabled);
    }
    const signature = `${node.contentHash}:${JSON.stringify(spec.textures)}`;
    existing.warnings = existing.atlas.sync(rawSvg, spec, signature);
    applyCanvasLayerOrder(existing.canvas, layerOrder);
    existing.canvas.style.pointerEvents = opts.dragAnchor ? 'auto' : 'none';
    existing.canvas.style.cursor = opts.dragAnchor ? 'crosshair' : '';
    syncHiddenParticleSourceLayers(frameEl, spec, !opts.showSources);
    notifyStats(node.id);
    return;
  }

  disposeParticleOverlay(node.id);

  const canvas = document.createElement('canvas');
  canvas.className = 'artboard-particle-canvas';
  canvas.style.cssText =
    'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;';
  applyCanvasLayerOrder(canvas, layerOrder);
  frameEl.append(canvas);

  const renderer = createParticleRenderer(canvas);
  const width = Math.max(1, frameEl.clientWidth || node.width || 512);
  const height = Math.max(1, frameEl.clientHeight || node.height || 512);
  const initialPose: CascadePose = { x: width * 0.5, y: height * 0.5, angle: 0, scale: 1 };
  const sim = new CascadeParticleSimulator(effect.xml, {
    ppm: spec.ppm ?? 100,
    pose: initialPose,
  });
  sim.setOverrides(opts.overrides);
  for (const [name, enabled] of Object.entries(opts.emitterOverrides)) {
    sim.setEmitterEnabled(name, enabled);
  }

  const tickerKey = `particle:${node.id}:${++overlaySeq}`;
  const entry: ActiveParticleOverlay = {
    nodeId: node.id,
    frameEl,
    canvas,
    renderer,
    atlas: new ParticleTextureAtlas(() => {
      if (!activeOverlays.has(node.id)) return;
      const curW = Math.max(1, frameEl.clientWidth || node.width || 512);
      const curH = Math.max(1, frameEl.clientHeight || node.height || 512);
      const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
      renderer.render(entry.sim.collectDrawFrame(entry.atlas.getMaterials(), curW, curH, dpr));
    }),
    sim,
    spec,
    effect,
    tickerKey,
    lastTs: 0,
    lastSvgTimeMs: null,
    dragging: false,
    warnings: [],
  };

  entry.sim.setPose(computePose(entry, opts, width, height));
  entry.warnings = entry.atlas.sync(
    rawSvg,
    spec,
    `${node.contentHash}:${JSON.stringify(spec.textures)}`
  );

  // Interactive pointer drag for testing ribbons & emitters directly on the canvas.
  const updateFromPointer = (ev: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = ((ev.clientX - rect.left) / rect.width) * (frameEl.clientWidth || node.width || 512);
    const y = ((ev.clientY - rect.top) / rect.height) * (frameEl.clientHeight || node.height || 512);
    patchParticlePreviewOptions(node.id, { customPoint: { x, y } });
  };
  const onPointerDown = (ev: PointerEvent) => {
    const curOpts = getParticlePreviewOptions(node.id);
    if (!curOpts.dragAnchor) return;
    ev.stopPropagation();
    entry.dragging = true;
    canvas.setPointerCapture?.(ev.pointerId);
    updateFromPointer(ev);
  };
  const onPointerMove = (ev: PointerEvent) => {
    if (!entry.dragging) return;
    ev.stopPropagation();
    updateFromPointer(ev);
  };
  const onPointerUp = (ev: PointerEvent) => {
    if (!entry.dragging) return;
    ev.stopPropagation();
    entry.dragging = false;
    try {
      canvas.releasePointerCapture?.(ev.pointerId);
    } catch {
      // Ignore if pointer capture already ended.
    }
  };
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  entry.cleanupPointer = () => {
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', onPointerUp);
    canvas.removeEventListener('pointercancel', onPointerUp);
  };

  canvas.style.pointerEvents = opts.dragAnchor ? 'auto' : 'none';
  canvas.style.cursor = opts.dragAnchor ? 'crosshair' : '';
  syncHiddenParticleSourceLayers(frameEl, spec, !opts.showSources);

  activeOverlays.set(node.id, entry);

  let statsFrameCount = 0;
  subscribeFrame(tickerKey, (now) => {
    if (activeOverlays.get(node.id) !== entry || !canvas.isConnected) {
      disposeParticleOverlay(node.id);
      return;
    }
    const curOpts = getParticlePreviewOptions(node.id);
    const curW = Math.max(1, frameEl.clientWidth || node.width || 512);
    const curH = Math.max(1, frameEl.clientHeight || node.height || 512);
    const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));

    const player = timelinePlayers.get(node.id);
    const trigger = entry.effect.trigger;
    const pose = computePose(entry, curOpts, curW, curH);
    entry.sim.setPose(pose);

    const speed = player?.available ? player.speed : 1;
    const dtWall = entry.lastTs > 0 ? Math.min(0.1, (now - entry.lastTs) / 1000) : 1 / 60;
    entry.lastTs = now;

    if (player?.available && trigger?.mode === 'timeline-segment') {
      const seg = trigger.segmentId
        ? player.segments.find((s) => s.id === trigger.segmentId)
        : undefined;
      const startMs = trigger.startMs ?? seg?.startMs ?? 0;
      const endMs = trigger.endMs ?? seg?.endMs ?? player.duration;
      const tMs = player.displayTime;
      const inRange = tMs >= startMs && tMs <= endMs;
      entry.sim.setActive(inRange);
      if (!player.playing) {
        if (entry.lastSvgTimeMs !== tMs) {
          entry.lastSvgTimeMs = tMs;
          entry.sim.seek(Math.max(0, tMs - startMs) / 1000);
        }
      } else {
        if (entry.lastSvgTimeMs !== null && tMs < entry.lastSvgTimeMs - 20) {
          entry.sim.reset();
        }
        entry.lastSvgTimeMs = tMs;
        if (curOpts.playing) entry.sim.step(dtWall * speed);
      }
    } else {
      entry.sim.setActive(true);
      const shouldStep = curOpts.playing && (!player?.available || player.playing);
      if (shouldStep) {
        entry.sim.step(dtWall * speed);
      } else if (player?.available && entry.lastSvgTimeMs !== player.displayTime) {
        entry.lastSvgTimeMs = player.displayTime;
        entry.sim.seek(Math.max(0, player.displayTime) / 1000);
      }
    }

    renderer.render(entry.sim.collectDrawFrame(entry.atlas.getMaterials(), curW, curH, dpr));
    statsFrameCount++;
    if (statsFrameCount % 12 === 0) notifyStats(node.id);
  });

  notifyStats(node.id);
}
