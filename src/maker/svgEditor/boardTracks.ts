import type { SvgArtboardNode } from './model.js';
import type { TrackRuntimeAdapter } from './client/editorState.js';
import {
  compileTimelineTracks,
  formatTrackDeltaTransform,
  sampleCompiledTracks,
} from './trackSampler.js';
import { resolveActiveAnimationTimeline, type Vec2 } from './tracksContract.js';

export interface CreateTrackRuntimeOptions {
  resolveTarget?: (root: Element, origId: string) => Element | null;
  onAffineClipOverrides?: (overrides: Record<string, number>) => void;
  animationId?: string | null;
}

function defaultResolveTarget(root: Element, origId: string): Element | null {
  const escaped = origId.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return root.querySelector(`[data-orig-id="${escaped}"]`);
}

function resolveLiveDomId(
  svg: SVGSVGElement,
  resolveTarget: (root: Element, origId: string) => Element | null,
  origRefId: string
): string {
  const target = resolveTarget(svg, origRefId);
  const liveId = target?.getAttribute('id')?.trim();
  return liveId || origRefId;
}

interface ElementBaseline {
  el: Element;
  transform: string | null;
  opacityAttr: string | null;
  opacityStyle: string;
  baseOpacityNum: number;
  displayStyle: string;
  displayAttr: string | null;
  sourceHidden: boolean;
  fill: string | null;
  stroke: string | null;
  pathLength: string | null;
  strokeDasharray: string | null;
  strokeDashoffset: string | null;
  strokeOpacity: string | null;
  clipPath: string | null;
  mask: string | null;
  lastTransform?: string;
  lastOpacity?: string;
  lastVisible?: boolean;
  lastStrokeProgress?: number;
  lastFill?: string;
  lastStroke?: string;
  lastClipPath?: string | null;
  lastMask?: string | null;
}

function parsePivotAttr(el: Element | null): Vec2 | undefined {
  const raw = el?.getAttribute('data-pivot');
  if (!raw) return undefined;
  const nums = raw
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  if (nums.length >= 2 && Number.isFinite(nums[0]) && Number.isFinite(nums[1])) {
    return [nums[0], nums[1]];
  }
  return undefined;
}

function captureElementBaseline(el: Element): ElementBaseline {
  const style = (el as SVGElement).style;
  const rawOpacity = style?.opacity || el.getAttribute('opacity');
  const parsedOpacity = rawOpacity !== null && rawOpacity !== '' ? Number(rawOpacity) : 1;
  const displayAttr = el.getAttribute('display');
  const displayStyle = style?.display ?? '';
  const sourceHidden =
    displayStyle.toLowerCase() === 'none' ||
    displayAttr?.toLowerCase() === 'none' ||
    el.getAttribute('data-source-hidden') === 'true';
  return {
    el,
    transform: el.getAttribute('transform'),
    opacityAttr: el.getAttribute('opacity'),
    opacityStyle: style?.opacity ?? '',
    baseOpacityNum: Number.isFinite(parsedOpacity) ? Math.max(0, Math.min(1, parsedOpacity)) : 1,
    displayStyle,
    displayAttr,
    sourceHidden,
    fill: el.getAttribute('fill'),
    stroke: el.getAttribute('stroke'),
    pathLength: el.getAttribute('pathLength'),
    strokeDasharray: el.getAttribute('stroke-dasharray'),
    strokeDashoffset: el.getAttribute('stroke-dashoffset'),
    strokeOpacity: el.getAttribute('stroke-opacity'),
    clipPath: el.getAttribute('clip-path'),
    mask: el.getAttribute('mask'),
  };
}

function clearHandleCache(b: ElementBaseline) {
  b.lastTransform = undefined;
  b.lastOpacity = undefined;
  b.lastVisible = undefined;
  b.lastStrokeProgress = undefined;
  b.lastFill = undefined;
  b.lastStroke = undefined;
  b.lastClipPath = undefined;
  b.lastMask = undefined;
}

function applyElementVisibility(b: ElementBaseline, visible: boolean) {
  if (b.lastVisible === visible) return;
  b.lastVisible = visible;
  const { el } = b;
  const style = (el as SVGElement).style;
  if (!visible) {
    if (style) style.display = 'none';
    else el.setAttribute('display', 'none');
    return;
  }
  if (b.displayAttr?.toLowerCase() === 'none') {
    el.removeAttribute('display');
  } else if (b.displayAttr !== null) {
    el.setAttribute('display', b.displayAttr);
  }
  const visibleDisplay = b.sourceHidden ? 'inline' : b.displayStyle;
  if (style) style.display = visibleDisplay;
  else if (b.sourceHidden) el.setAttribute('display', 'inline');
}

function restoreElementBaseline(b: ElementBaseline) {
  const { el } = b;
  const style = (el as SVGElement).style;
  if (b.transform === null) el.removeAttribute('transform');
  else el.setAttribute('transform', b.transform);

  if (b.opacityAttr === null) el.removeAttribute('opacity');
  else el.setAttribute('opacity', b.opacityAttr);
  if (style) style.opacity = b.opacityStyle;

  if (b.displayAttr === null) el.removeAttribute('display');
  else el.setAttribute('display', b.displayAttr);
  if (style) style.display = b.displayStyle;

  if (b.fill === null) el.removeAttribute('fill');
  else el.setAttribute('fill', b.fill);
  if (b.stroke === null) el.removeAttribute('stroke');
  else el.setAttribute('stroke', b.stroke);

  if (b.pathLength === null) el.removeAttribute('pathLength');
  else el.setAttribute('pathLength', b.pathLength);
  if (b.strokeDasharray === null) el.removeAttribute('stroke-dasharray');
  else el.setAttribute('stroke-dasharray', b.strokeDasharray);
  if (b.strokeDashoffset === null) el.removeAttribute('stroke-dashoffset');
  else el.setAttribute('stroke-dashoffset', b.strokeDashoffset);
  if (b.strokeOpacity === null) el.removeAttribute('stroke-opacity');
  else el.setAttribute('stroke-opacity', b.strokeOpacity);

  if (b.clipPath === null) el.removeAttribute('clip-path');
  else el.setAttribute('clip-path', b.clipPath);
  if (b.mask === null) el.removeAttribute('mask');
  else el.setAttribute('mask', b.mask);

  clearHandleCache(b);
}

/**
 * Creates a pre-resolved, zero-layout-read DOM adapter for opt-in declarative tracks.
 * Returns undefined for ordinary SVGs with no tracks (zero runtime overhead).
 */
export function createTrackRuntimeAdapter(
  svg: SVGSVGElement,
  node: SvgArtboardNode,
  options: CreateTrackRuntimeOptions = {}
): TrackRuntimeAdapter | undefined {
  const resolved = resolveActiveAnimationTimeline(node.spec, options.animationId);
  const rawTracks = resolved.tracks;
  if (!rawTracks?.length) return undefined;

  const resolveTarget = options.resolveTarget ?? defaultResolveTarget;
  const warnings: string[] = [];
  let conflictCount = 0;

  const baselines = new Map<string, ElementBaseline>();
  const resolvedRefIds = new Map<string, string>();
  const ensureHandle = (id: string): ElementBaseline | undefined => {
    const existing = baselines.get(id);
    if (existing) return existing;
    const el = resolveTarget(svg, id);
    if (!el) return undefined;
    const captured = captureElementBaseline(el);
    baselines.set(id, captured);
    return captured;
  };
  const getLiveRefId = (origRefId: string): string => {
    const cached = resolvedRefIds.get(origRefId);
    if (cached !== undefined) return cached;
    const live = resolveLiveDomId(svg, resolveTarget, origRefId);
    resolvedRefIds.set(origRefId, live);
    return live;
  };

  // Pre-resolve every referenced target handle and sanitized clip/mask ID once on mount
  for (const track of rawTracks) {
    if (track.property === 'affineClip') continue;
    const handle = ensureHandle(track.targetId);
    if (!handle) {
      warnings.push(`未找到轨道「${track.id}」的目标图层 #${track.targetId}`);
      conflictCount += 1;
      continue;
    }
    if (track.property === 'frameSwap') {
      for (const frameId of track.frameIds) {
        if (!ensureHandle(frameId)) {
          warnings.push(`未找到切帧轨道「${track.id}」的子帧 #${frameId}`);
        }
      }
    } else if (track.property === 'glowIntensity') {
      if (!ensureHandle(track.glowLayerId)) {
        warnings.push(`未找到光晕轨道「${track.id}」的光晕层 #${track.glowLayerId}`);
      }
    } else if (track.property === 'clipPath' || track.property === 'mask') {
      for (const key of track.keys) {
        if (typeof key.value === 'string' && key.value) {
          getLiveRefId(key.value);
        }
      }
    }
  }

  const compiled = compileTimelineTracks(node.spec, {
    tracksOverride: rawTracks,
    resolvePivot: (targetId) => parsePivotAttr(baselines.get(targetId)?.el ?? null),
  });

  if (!compiled.length) {
    return {
      trackCount: 0,
      conflictCount,
      warnings,
      applyAt: () => {},
      invalidateCache: () => {},
      restoreBase: () => {},
      dispose: () => {},
    };
  }

  const lastAffineValues: Record<string, number> = {};
  let disposed = false;
  let mutedTrackIds = new Set<string>();
  let soloTrackId: string | null = null;
  let activeCompiled = compiled;

  const invalidateCache = () => {
    for (const handle of baselines.values()) clearHandleCache(handle);
    for (const key of Object.keys(lastAffineValues)) delete lastAffineValues[key];
  };

  const applyAt = (timeMs: number) => {
    if (disposed) return;
    const sample = sampleCompiledTracks(activeCompiled, timeMs);

    // Apply affineClip slider overrides FIRST (controls -> tracks order), since applyControls resets baseline transforms.
    const affineIds = Object.keys(sample.affineClipValues);
    if (affineIds.length > 0) {
      let affineChanged = false;
      const overrides: Record<string, number> = {};
      for (const controlId of affineIds) {
        const ctrl = node.spec?.controls.find((c) => c.type === 'slider' && c.id === controlId);
        if (!ctrl || ctrl.type !== 'slider') continue;
        const norm = sample.affineClipValues[controlId];
        const mapped = ctrl.min + norm * (ctrl.max - ctrl.min);
        overrides[controlId] = mapped;
        if (lastAffineValues[controlId] !== mapped) {
          lastAffineValues[controlId] = mapped;
          affineChanged = true;
        }
      }
      if (affineChanged && options.onAffineClipOverrides) {
        options.onAffineClipOverrides(overrides);
        for (const handle of baselines.values()) clearHandleCache(handle);
      }
    }

    for (const targetId of Object.keys(sample.elements)) {
      const pose = sample.elements[targetId];
      const handle = baselines.get(targetId);
      if (!handle) continue;
      const style = (handle.el as SVGElement).style;

      if (pose.deltaTransform) {
        const deltaStr = formatTrackDeltaTransform(pose.deltaTransform, pose.pivot ?? [0, 0]);
        const nextTransform = handle.transform ? `${handle.transform} ${deltaStr}` : deltaStr;
        if (handle.lastTransform !== nextTransform) {
          handle.lastTransform = nextTransform;
          handle.el.setAttribute('transform', nextTransform);
        }
      }

      if (pose.visibility !== undefined) {
        applyElementVisibility(handle, pose.visibility);
      }

      if (pose.opacity !== undefined) {
        const effective = Math.max(0, Math.min(1, handle.baseOpacityNum * pose.opacity));
        const nextOpacity = effective.toFixed(4);
        if (handle.lastOpacity !== nextOpacity) {
          handle.lastOpacity = nextOpacity;
          if (style) style.opacity = nextOpacity;
          else handle.el.setAttribute('opacity', nextOpacity);
        }
      }

      if (pose.strokeProgress !== undefined) {
        const p = Math.max(0, Math.min(1, pose.strokeProgress));
        if (handle.lastStrokeProgress !== p) {
          handle.lastStrokeProgress = p;
          handle.el.setAttribute('pathLength', '1');
          handle.el.setAttribute('stroke-dasharray', '1 1');
          handle.el.setAttribute('stroke-dashoffset', (1 - p).toFixed(4));
          if (p <= 0.0001) {
            handle.el.setAttribute('stroke-opacity', '0');
          } else if (handle.strokeOpacity === null) {
            handle.el.removeAttribute('stroke-opacity');
          } else {
            handle.el.setAttribute('stroke-opacity', handle.strokeOpacity);
          }
        }
      }

      if (pose.fill !== undefined && handle.lastFill !== pose.fill) {
        handle.lastFill = pose.fill;
        handle.el.setAttribute('fill', pose.fill);
      }

      if (pose.stroke !== undefined && handle.lastStroke !== pose.stroke) {
        handle.lastStroke = pose.stroke;
        handle.el.setAttribute('stroke', pose.stroke);
      }

      if (pose.clipPath !== undefined && handle.lastClipPath !== pose.clipPath) {
        handle.lastClipPath = pose.clipPath;
        if (pose.clipPath === null) handle.el.removeAttribute('clip-path');
        else handle.el.setAttribute('clip-path', `url(#${getLiveRefId(pose.clipPath)})`);
      }

      if (pose.mask !== undefined && handle.lastMask !== pose.mask) {
        handle.lastMask = pose.mask;
        if (pose.mask === null) handle.el.removeAttribute('mask');
        else handle.el.setAttribute('mask', `url(#${getLiveRefId(pose.mask)})`);
      }
    }

    for (const trackId of Object.keys(sample.frameSwaps)) {
      const swap = sample.frameSwaps[trackId];
      for (const frameId of swap.frameIds) {
        const fh = baselines.get(frameId);
        if (!fh) continue;
        applyElementVisibility(fh, swap.activeFrameId === frameId);
      }
    }

    for (const trackId of Object.keys(sample.glowIntensities)) {
      const glow = sample.glowIntensities[trackId];
      const gh = baselines.get(glow.glowLayerId);
      if (!gh) continue;
      const nextOpacity = Math.max(0, Math.min(1, glow.intensity)).toFixed(4);
      if (gh.lastOpacity !== nextOpacity) {
        gh.lastOpacity = nextOpacity;
        const style = (gh.el as SVGElement).style;
        if (style) style.opacity = nextOpacity;
        else gh.el.setAttribute('opacity', nextOpacity);
      }
    }
  };

  const restoreBase = () => {
    for (const handle of baselines.values()) restoreElementBaseline(handle);
    for (const key of Object.keys(lastAffineValues)) delete lastAffineValues[key];
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    restoreBase();
    baselines.clear();
    resolvedRefIds.clear();
  };

  const setTrackMuteSolo = (muted: ReadonlySet<string>, nextSolo: string | null) => {
    const hadAffine = Object.keys(lastAffineValues).length > 0;
    mutedTrackIds = new Set(muted);
    soloTrackId = nextSolo;
    activeCompiled = soloTrackId
      ? compiled.filter((c) => c.track.id === soloTrackId)
      : mutedTrackIds.size > 0
        ? compiled.filter((c) => !mutedTrackIds.has(c.track.id))
        : compiled;
    restoreBase();
    invalidateCache();
    if (hadAffine && options.onAffineClipOverrides) {
      options.onAffineClipOverrides({});
      for (const handle of baselines.values()) clearHandleCache(handle);
    }
  };

  const getTrackMuteSolo = () => ({
    muted: mutedTrackIds as ReadonlySet<string>,
    soloTrackId,
  });

  const getBaseTransform = (targetId: string): string | null => {
    return baselines.get(targetId)?.transform ?? null;
  };

  return {
    trackCount: compiled.length,
    conflictCount,
    warnings,
    applyAt,
    invalidateCache,
    restoreBase,
    setTrackMuteSolo,
    getTrackMuteSolo,
    getBaseTransform,
    dispose,
  };
}
