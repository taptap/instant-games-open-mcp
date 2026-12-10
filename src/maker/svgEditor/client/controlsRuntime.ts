import {
  actionPulses,
  animatedArtboards,
  type ArtboardRuntime,
  camera,
  type NodeQaState,
  type PivotDriver,
  qaStates,
  runtimes,
  selectedIds,
  state,
  timelinePlayers,
} from './editorState.js';
import type { SvgArtboardNode } from '../model.js';
import type { SvgActionControl } from '../controls.js';
import { canvas, world } from './editorDom.js';
import { getViewportWorldRect } from './camera.js';
import { subscribeFrame, unsubscribeFrame } from './frameTicker.js';
import {
  SVG_NS,
  activeBoardBindings,
  applyBoardControls,
  applyBoardDeclarativePose,
  captureOriginal,
  findElementByLayerKey,
  queryByOrigId,
  resolveBoardPresetLayerId,
  restoreBaselineTransforms,
  syncControlValues,
} from '../boardControls.js';
export {
  SVG_NS,
  buildArtboardRuntime,
  getLayerOverrideKey,
  getRenderableSvgChildren,
  getScopedOrigId,
  isSvgNamespaceElement,
  NON_RENDERABLE_SVG_TAGS,
  queryByOrigId,
  readInitialDisplayHidden,
  syncControlValues,
  svgLocalName,
} from '../boardControls.js';

export function resolvePresetLayerId(node: SvgArtboardNode, rawId: string) {
  return resolveBoardPresetLayerId(node, rawId, runtimes.get(node.id));
}

export function getQaState(nodeId: string): NodeQaState {
  let state = qaStates.get(nodeId);
  if (!state) {
    state = {
      bg: 'checker',
      outline: 'none',
      flipped: false,
      showOverlay: false,
      basePreviewMode: false,
      playbackSpeed: 1,
      values: {},
      hiddenLayers: new Set(),
      shownLayers: new Set(),
      collapsedLayers: new Set(),
      layerFilter: '',
      soloLayerId: null,
      selectedLayerPath: null,
      selectedLayerOrigId: null,
      showShapeNodes: false,
    };
    qaStates.set(nodeId, state);
  }
  return state;
}

function projectPointToSvgRoot(
  svg: SVGSVGElement,
  el: Element,
  x: number,
  y: number
): [number, number] {
  try {
    const svgCtm = typeof svg.getScreenCTM === 'function' ? svg.getScreenCTM() : null;
    const elCtm =
      typeof (el as SVGGraphicsElement).getScreenCTM === 'function'
        ? (el as SVGGraphicsElement).getScreenCTM()
        : null;
    if (svgCtm && elCtm) {
      const m = svgCtm.inverse().multiply(elCtm);
      const rx = m.a * x + m.c * y + m.e;
      const ry = m.b * x + m.d * y + m.f;
      if (Number.isFinite(rx) && Number.isFinite(ry)) return [rx, ry];
    }
  } catch {
    /* Fallback to raw local coordinates in headless/test DOM without CTM */
  }
  return [x, y];
}

export function refreshPivotBoneOverlay(
  runtime: ArtboardRuntime,
  node: SvgArtboardNode,
  qa: NodeQaState
) {
  const overlayGroup = runtime.overlayGroup;
  if (!overlayGroup) return;
  if (!qa.showOverlay) {
    if (overlayGroup.childNodes?.length && typeof overlayGroup.replaceChildren === 'function') {
      overlayGroup.replaceChildren();
    } else if (Array.isArray(overlayGroup.children) && overlayGroup.children.length) {
      overlayGroup.textContent = '';
    }
    if (overlayGroup.style) overlayGroup.style.display = 'none';
    if (overlayGroup.parentNode && typeof overlayGroup.remove === 'function') overlayGroup.remove();
    return;
  }
  const ns = SVG_NS;
  if (
    (!overlayGroup.isConnected || overlayGroup.parentNode !== runtime.svg) &&
    typeof runtime.svg.append === 'function'
  ) {
    runtime.svg.append(overlayGroup);
  }
  if (overlayGroup.style) overlayGroup.style.display = '';
  if (typeof overlayGroup.replaceChildren === 'function') overlayGroup.replaceChildren();
  else overlayGroup.textContent = '';

  // Compute screen-constant unit in SVG viewBox space so joints/crosshairs stay crisp at any zoom
  const vbW = Math.max(1, node.viewBox.width || node.width || 100);
  const vbH = Math.max(1, node.viewBox.height || node.height || 100);
  const screenPxW = Math.max(1, (node.width || vbW) * Math.max(0.1, camera.scale || 1));
  const svgUnitsPerScreenPx = Math.max(vbW / screenPxW, Math.min(vbW, vbH) / 480);
  const rBase = Math.max(2.2, Math.min(Math.max(vbW, vbH) / 28, svgUnitsPerScreenPx * 5.2));
  const strokeW = Math.max(0.7, rBase * 0.28);

  const selectedId = qa.selectedLayerOrigId;
  const driverByEl = new Map<Element, PivotDriver>();
  const rootPosByEl = new Map<Element, [number, number]>();
  for (const p of runtime.pivotDrivers) {
    driverByEl.set(p.el, p);
    rootPosByEl.set(p.el, projectPointToSvgRoot(runtime.svg, p.el, p.px, p.py));
  }

  // Determine nearest pivoted ancestor for every pivoted element
  const parentDriverByEl = new Map<Element, PivotDriver>();
  const selectedEl = selectedId ? queryByOrigId(runtime.svg, selectedId) : null;
  const chainEls = new Set<Element>();
  for (const p of runtime.pivotDrivers) {
    let anc: Element | null = p.el.parentElement;
    while (anc && anc !== runtime.svg) {
      const ancDriver = driverByEl.get(anc);
      if (ancDriver) {
        parentDriverByEl.set(p.el, ancDriver);
        break;
      }
      anc = anc.parentElement;
    }
    if (
      selectedEl &&
      (p.el === selectedEl || p.el.contains(selectedEl) || selectedEl.contains(p.el))
    ) {
      chainEls.add(p.el);
    }
  }
  const hasChainFocus = chainEls.size > 0;

  // 1. Bone hierarchy lines (drawn underneath pivot joints)
  for (const p of runtime.pivotDrivers) {
    const parentDriver = parentDriverByEl.get(p.el);
    if (!parentDriver) continue;
    const from = rootPosByEl.get(parentDriver.el);
    const to = rootPosByEl.get(p.el);
    if (!from || !to) continue;
    const onChain = chainEls.has(p.el) && chainEls.has(parentDriver.el);
    const bone = document.createElementNS(ns, 'line');
    bone.setAttribute('x1', from[0].toFixed(2));
    bone.setAttribute('y1', from[1].toFixed(2));
    bone.setAttribute('x2', to[0].toFixed(2));
    bone.setAttribute('y2', to[1].toFixed(2));
    bone.setAttribute('stroke', onChain ? '#38bdf8' : '#94a3b8');
    bone.setAttribute('stroke-opacity', onChain ? '0.92' : hasChainFocus ? '0.26' : '0.58');
    bone.setAttribute('stroke-width', (onChain ? strokeW * 1.35 : strokeW).toFixed(2));
    bone.setAttribute(
      'stroke-dasharray',
      onChain ? '' : `${(rBase * 0.9).toFixed(1)} ${(rBase * 0.6).toFixed(1)}`
    );
    bone.setAttribute('stroke-linecap', 'round');
    overlayGroup.append(bone);
  }

  // 2. Pivot crosshairs & rings
  for (const p of runtime.pivotDrivers) {
    const pos = rootPosByEl.get(p.el);
    if (!pos) continue;
    const [cx, cy] = pos;
    const isExactSelected = Boolean(selectedEl && p.el === selectedEl);
    const isChain = chainEls.has(p.el);
    const opacity = isExactSelected ? '1' : isChain ? '0.9' : hasChainFocus ? '0.32' : '0.82';
    const r = isExactSelected ? rBase * 1.25 : rBase;
    const g = document.createElementNS(ns, 'g');
    const origId = p.el.getAttribute('data-orig-id');
    if (origId) g.setAttribute('data-overlay-pivot-id', origId);
    g.setAttribute('opacity', opacity);

    const arm = r * 1.55;
    const hLine = document.createElementNS(ns, 'line');
    hLine.setAttribute('x1', (cx - arm).toFixed(2));
    hLine.setAttribute('y1', cy.toFixed(2));
    hLine.setAttribute('x2', (cx + arm).toFixed(2));
    hLine.setAttribute('y2', cy.toFixed(2));
    hLine.setAttribute('stroke', '#ffffff');
    hLine.setAttribute('stroke-width', (strokeW * 0.9).toFixed(2));
    const vLine = document.createElementNS(ns, 'line');
    vLine.setAttribute('x1', cx.toFixed(2));
    vLine.setAttribute('y1', (cy - arm).toFixed(2));
    vLine.setAttribute('x2', cx.toFixed(2));
    vLine.setAttribute('y2', (cy + arm).toFixed(2));
    vLine.setAttribute('stroke', '#ffffff');
    vLine.setAttribute('stroke-width', (strokeW * 0.9).toFixed(2));

    const ring = document.createElementNS(ns, 'circle');
    ring.setAttribute('cx', cx.toFixed(2));
    ring.setAttribute('cy', cy.toFixed(2));
    ring.setAttribute('r', r.toFixed(2));
    ring.setAttribute('fill', isExactSelected ? '#ff4d8d' : isChain ? '#38bdf8' : '#ff6b9d');
    ring.setAttribute('stroke', '#ffffff');
    ring.setAttribute('stroke-width', strokeW.toFixed(2));
    g.append(hLine, vLine, ring);
    overlayGroup.append(g);
  }

  // 3. Seal guides for affine-clip drivers
  for (const clip of runtime.clipDrivers) {
    const p1 = projectPointToSvgRoot(runtime.svg, clip.parent, clip.leftX, clip.sealL);
    const p2 = projectPointToSvgRoot(runtime.svg, clip.parent, clip.rightX, clip.sealR);
    const line = document.createElementNS(ns, 'line');
    line.setAttribute('x1', p1[0].toFixed(2));
    line.setAttribute('y1', p1[1].toFixed(2));
    line.setAttribute('x2', p2[0].toFixed(2));
    line.setAttribute('y2', p2[1].toFixed(2));
    line.setAttribute('stroke', '#38e8d5');
    line.setAttribute('stroke-width', (strokeW * 1.2).toFixed(2));
    line.setAttribute(
      'stroke-dasharray',
      `${(rBase * 1.1).toFixed(1)} ${(rBase * 0.7).toFixed(1)}`
    );
    overlayGroup.append(line);
  }
}

function replayTrackAdapterAfterControls(
  node: SvgArtboardNode,
  runtime: ArtboardRuntime,
  state: NodeQaState,
  skipTrackReplay?: boolean
) {
  if (!runtime.trackAdapter || skipTrackReplay) return;
  runtime.trackAdapter.invalidateCache();
  if (!state.basePreviewMode && !state.soloLayerId) {
    const player = timelinePlayers.get(node.id);
    if (player?.available) {
      runtime.trackAdapter.applyAt(player.displayTime);
    }
  }
}

export function applyControls(
  node: SvgArtboardNode,
  runtime: ArtboardRuntime,
  state: NodeQaState,
  pulseOverrides?: Record<string, number>,
  options: { skipTrackReplay?: boolean; trackOverrides?: Record<string, number> } = {}
) {
  applyBoardControls(node, runtime, state, pulseOverrides, {
    ...options,
    actions: actionPulses.get(node.id)?.values(),
  });
  replayTrackAdapterAfterControls(node, runtime, state, options.skipTrackReplay);
}

function activeAnimatedBindings(node: SvgArtboardNode, state: NodeQaState) {
  return activeBoardBindings(node, state, runtimes.get(node.id));
}

function applyDeclarativePose(
  node: SvgArtboardNode,
  runtime: ArtboardRuntime,
  st: NodeQaState,
  bindings: ReturnType<typeof activeAnimatedBindings>,
  seconds: number
) {
  applyBoardDeclarativePose(node, runtime, bindings, seconds, (overrides) =>
    applyControls(node, runtime, st, overrides)
  );
}

export function resetRuntimeLayerVisibility(node: SvgArtboardNode) {
  const st = getQaState(node.id);
  st.hiddenLayers.clear();
  st.shownLayers.clear();
  st.soloLayerId = null;
  st.viewPreset = undefined;
  for (const ctrl of node.spec?.controls ?? []) {
    if (ctrl.type !== 'toggle' || ctrl.bindings.length !== 1) continue;
    if (ctrl.bindings[0].kind === 'visibility') {
      st.values[ctrl.id] = ctrl.defaultValue;
    }
  }
  applyNodeQaVisuals(node);
}

export function applyNodeQaVisuals(node: SvgArtboardNode) {
  const state = getQaState(node.id);
  syncControlValues(node, state);

  const el = world.querySelector<HTMLElement>(`.artboard[data-node-id="${node.id}"]`);
  if (el) {
    const frame = el.querySelector<HTMLElement>('.artboard-frame');
    const host = el.querySelector<HTMLElement>('.artboard-svg-host');
    const coldImg = el.querySelector<HTMLElement>('.artboard-cold-img');
    if (frame) frame.dataset.bg = state.bg;
    if (host) {
      host.dataset.outline = state.outline;
      host.dataset.flipped = String(state.flipped);
    }
    if (coldImg) {
      coldImg.dataset.outline = state.outline;
      coldImg.dataset.flipped = String(state.flipped);
    }
  }

  const runtime = runtimes.get(node.id);
  if (!runtime) return;

  refreshPivotBoneOverlay(runtime, node, state);

  const isolated = state.soloLayerId ? findElementByLayerKey(runtime.svg, state.soloLayerId) : null;
  if (isolated) {
    restoreBaselineTransforms(runtime);
    runtime.trackAdapter?.invalidateCache();
    for (const layerEl of Array.from(
      runtime.svg.querySelectorAll<SVGElement>('[data-layer-path]')
    )) {
      captureOriginal(runtime, layerEl);
      const keep = layerEl.contains(isolated) || isolated.contains(layerEl);
      if (keep && layerEl.getAttribute('display')?.toLowerCase() === 'none') {
        layerEl.removeAttribute('display');
      }
      layerEl.style.display = keep
        ? layerEl.style.display === 'none' || layerEl.getAttribute('data-source-hidden') === 'true'
          ? 'inline'
          : layerEl.style.display
        : 'none';
    }
  } else {
    applyControls(node, runtime, state);
  }

  ensureAnimationLoop();
}

export function triggerAction(node: SvgArtboardNode, control: SvgActionControl) {
  if (control.targetSegmentId && timelinePlayers.get(node.id)?.replay(control.targetSegmentId))
    return;
  if (!control.bindings?.length) return;
  let pulses = actionPulses.get(node.id);
  if (!pulses) actionPulses.set(node.id, (pulses = new Map()));
  pulses.set(control.id, { control, elapsed: 0 });
  ensureAnimationLoop();
}

function isArtboardVisibleInViewport(id: string): boolean {
  const rect = typeof getViewportWorldRect === 'function' ? getViewportWorldRect(0) : null;
  if (!rect || !state.doc) return true;
  const node = state.doc.nodes.find((entry) => entry.id === id);
  if (!node) return false;
  return (
    node.x + node.width >= rect.x &&
    node.x <= rect.x + rect.width &&
    node.y + node.height >= rect.y &&
    node.y <= rect.y + rect.height
  );
}

export function refreshVisiblePivotOverlays() {
  if (!state.doc) return;
  for (const [id, runtime] of runtimes) {
    const qa = qaStates.get(id);
    if (!qa?.showOverlay) continue;
    const node = state.doc.nodes.find((entry) => entry.id === id);
    if (node) refreshPivotBoneOverlay(runtime, node, qa);
  }
}

function motionActive(id: string) {
  if (!(state.globalMotion || selectedIds.has(id) || state.hoveredArtboard === id)) return false;
  if (qaStates.get(id)?.basePreviewMode) return false;
  return isArtboardVisibleInViewport(id);
}

export function wakeDeclarativeAnimationLoop() {
  ensureAnimationLoop();
}

function motionFrozen() {
  return (
    Boolean(state.interaction) ||
    state.wheelFrozen ||
    document.hidden ||
    Boolean(canvas?.hasAttribute?.('data-stage-active'))
  );
}

export function syncAnimationSelection() {
  const frozen = motionFrozen();
  for (const [id, player] of timelinePlayers) player.setActivity(motionActive(id), frozen);
  for (const id of animatedArtboards.keys()) {
    if (motionActive(id)) continue;
    const node = state.doc?.nodes.find((entry) => entry.id === id);
    const runtime = runtimes.get(id);
    const qa = qaStates.get(id);
    if (node && runtime && qa && !qa.soloLayerId) {
      actionPulses.delete(id);
      applyControls(node, runtime, qa);
    }
    animatedArtboards.delete(id);
  }
  ensureAnimationLoop();
}

const DECLARATIVE_TICKER_KEY = 'declarative-anim';

function ensureAnimationLoop() {
  if (motionFrozen()) {
    unsubscribeFrame(DECLARATIVE_TICKER_KEY);
    state.animRafId = state.previousAnimationTime = undefined;
    return;
  }
  if (state.animRafId !== undefined) return;
  const active = state.doc?.nodes.some((node) => {
    const state = qaStates.get(node.id);
    if (!motionActive(node.id) || !state || state.soloLayerId || !runtimes.has(node.id))
      return false;
    const { sway, pulses } = activeAnimatedBindings(node, state);
    return Boolean(sway.length || pulses.length || actionPulses.get(node.id)?.size);
  });
  if (active) {
    state.previousAnimationTime = performance.now();
    state.animRafId = 1;
    subscribeFrame(DECLARATIVE_TICKER_KEY, tickDeclarativeAnimation);
  }
}

export function seekDeclarativeMotion(node: SvgArtboardNode, time: number) {
  const runtime = runtimes.get(node.id);
  const st = qaStates.get(node.id);
  if (!runtime || !st || st.soloLayerId) return;
  const bindings = activeAnimatedBindings(node, st);
  if (!bindings.sway.length && !bindings.pulses.length) return;
  animatedArtboards.set(node.id, time / (st.playbackSpeed || 1));
  applyDeclarativePose(node, runtime, st, bindings, time / 1000);
}

function tickDeclarativeAnimation(now: number) {
  if (!state.doc || motionFrozen()) {
    unsubscribeFrame(DECLARATIVE_TICKER_KEY);
    state.animRafId = undefined;
    state.previousAnimationTime = undefined;
    return;
  }
  const elapsed = Math.max(0, now - (state.previousAnimationTime ?? now));
  state.previousAnimationTime = now;
  let needsNextFrame = false;
  for (const node of state.doc.nodes) {
    if (!motionActive(node.id)) continue;
    const st = qaStates.get(node.id);
    const runtime = runtimes.get(node.id);
    if (!st || !runtime || st.soloLayerId) continue;
    const { sway, pulses } = activeAnimatedBindings(node, st);
    const actions = actionPulses.get(node.id);
    if (!sway.length && !pulses.length && !actions?.size) continue;
    const player = timelinePlayers.get(node.id);
    if (player?.available && !player.playing && !actions?.size) {
      continue;
    }
    const time = (animatedArtboards.get(node.id) || 0) + elapsed;
    animatedArtboards.set(node.id, time);
    const tSec = (time / 1000) * (st.playbackSpeed || 1);
    for (const [id, pulse] of actions ?? []) {
      pulse.elapsed += elapsed;
      if (pulse.elapsed >= (pulse.control.pulseMs ?? 320)) actions?.delete(id);
    }
    if (actions && !actions.size) actionPulses.delete(node.id);
    needsNextFrame ||= Boolean(sway.length || pulses.length || actions?.size);

    applyDeclarativePose(node, runtime, st, { sway, pulses }, tSec);
  }
  if (!needsNextFrame) {
    unsubscribeFrame(DECLARATIVE_TICKER_KEY);
    state.animRafId = undefined;
    state.previousAnimationTime = undefined;
  }
}
