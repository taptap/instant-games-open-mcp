import {
  extractLegacyCascadeParticleSpec,
  resolveEffectiveParticleSpec,
  type SvgParticleEffectEntry,
  type SvgParticleSpec,
} from './particleContract.js';
import {
  createParticleRenderer,
  type ParticleRenderer,
} from './particleRenderer.js';
import {
  CascadeParticleSimulator,
  compileCascadeEffectXml,
  type CascadePose,
  type CascadeSimOverrides,
  type CascadeSimStats,
} from './particleSim.js';
import { ParticleTextureAtlas } from './particleTextureAtlas.js';

export const PARTICLE_RUNTIME_VERSION = 1;

export interface MountParticlesOptions {
  effectId?: string;
  width?: number;
  height?: number;
  dpr?: number;
  autoPlay?: boolean;
  pose?: CascadePose;
  preferCanvas2D?: boolean;
  seed?: number;
}

export interface MountedParticleController {
  readonly backend: 'webgl2' | 'canvas2d';
  readonly canvas: HTMLCanvasElement;
  readonly spec: SvgParticleSpec;
  readonly warnings: string[];
  play(): void;
  pause(): void;
  reset(seed?: number): void;
  seek(timeMs: number): void;
  advance(deltaMs: number): void;
  setPose(pose: CascadePose): void;
  setViewport(width: number, height: number, dpr?: number): void;
  selectEffect(effectId: string): boolean;
  setEmitterEnabled(name: string, enabled: boolean): void;
  setOverrides(overrides: CascadeSimOverrides): void;
  updateSource(svgMarkup: string, spec?: SvgParticleSpec | null): string[];
  getStats(): CascadeSimStats;
  dispose(): void;
}

function resolveEffect(spec: SvgParticleSpec, effectId?: string): SvgParticleEffectEntry {
  return (
    (effectId ? spec.effects.find((e) => e.id === effectId) : undefined) ??
    (spec.defaultEffectId
      ? spec.effects.find((e) => e.id === spec.defaultEffectId)
      : undefined) ??
    spec.effects[0]
  );
}

const activeControllersByHost = new WeakMap<HTMLElement, MountedParticleController>();

export function mountParticles(
  host: HTMLElement,
  svgMarkup: string,
  specInput: SvgParticleSpec | null | undefined,
  options?: MountParticlesOptions
): MountedParticleController {
  const effective = resolveEffectiveParticleSpec(specInput ?? undefined, svgMarkup);
  if (!effective) {
    throw new Error('当前画板未配置粒子效果（spec.particle）。');
  }

  activeControllersByHost.get(host)?.dispose();

  let hasExplicitSpec = Boolean(specInput);
  let spec = effective;
  let activeEffect = resolveEffect(spec, options?.effectId);
  let width = Math.max(1, options?.width ?? (host.clientWidth || 512));
  let height = Math.max(1, options?.height ?? (host.clientHeight || 512));
  let dpr = Math.max(1, Math.min(2, options?.dpr ?? (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1)));

  const canvas = host.ownerDocument.createElement('canvas');
  canvas.style.cssText = 'display:block;width:100%;height:100%;pointer-events:none;';
  host.replaceChildren(canvas);

  const renderer: ParticleRenderer = createParticleRenderer(canvas, {
    preferCanvas2D: options?.preferCanvas2D,
  });

  let pose: CascadePose = options?.pose ?? {
    x: activeEffect.mount?.x ?? width * 0.5,
    y: activeEffect.mount?.y ?? height * 0.5,
    angle: 0,
    scale: 1,
  };
  let sim = new CascadeParticleSimulator(activeEffect.xml, {
    ppm: spec.ppm ?? 100,
    pose,
    seed: options?.seed ?? 1337,
  });

  const renderNow = () => {
    if (disposed) return;
    renderer.render(sim.collectDrawFrame(atlas.getMaterials(), width, height, dpr));
  };

  const atlas = new ParticleTextureAtlas(renderNow);
  let warnings = atlas.sync(svgMarkup, spec, `${svgMarkup.length}:${spec.textures.length}`);

  let playing = false;
  let rafId = 0;
  let lastTs = 0;
  let disposed = false;

  const pause = () => {
    playing = false;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    pause();
    if (activeControllersByHost.get(host) === controller) {
      activeControllersByHost.delete(host);
    }
    atlas.dispose();
    renderer.dispose();
    canvas.remove();
  };

  const loop = (ts: number) => {
    if (disposed || !playing) return;
    if (!canvas.isConnected) {
      dispose();
      return;
    }
    const dt = lastTs > 0 ? Math.min(0.1, (ts - lastTs) / 1000) : 1 / 60;
    lastTs = ts;
    sim.step(dt);
    renderNow();
    rafId = requestAnimationFrame(loop);
  };

  const play = () => {
    if (disposed || playing) return;
    playing = true;
    lastTs = 0;
    rafId = requestAnimationFrame(loop);
  };

  const controller: MountedParticleController = {
    get backend() {
      return renderer.backend;
    },
    canvas,
    get spec() {
      return spec;
    },
    get warnings() {
      return warnings;
    },
    play,
    pause,
    reset(seed?: number) {
      if (disposed) return;
      sim.reset(seed);
      renderNow();
    },
    seek(timeMs: number) {
      if (disposed) return;
      sim.seek(Math.max(0, timeMs) / 1000);
      renderNow();
    },
    advance(deltaMs: number) {
      if (disposed) return;
      sim.step(Math.max(0, deltaMs) / 1000);
      renderNow();
    },
    setPose(nextPose: CascadePose) {
      if (disposed) return;
      pose = { ...nextPose };
      sim.setPose(pose);
    },
    setViewport(nextW: number, nextH: number, nextDpr?: number) {
      if (disposed) return;
      width = Math.max(1, nextW);
      height = Math.max(1, nextH);
      if (nextDpr && Number.isFinite(nextDpr)) dpr = Math.max(1, Math.min(2, nextDpr));
      renderNow();
    },
    selectEffect(effectId: string) {
      if (disposed) return false;
      const found = spec.effects.find((e) => e.id === effectId);
      if (!found) return false;
      activeEffect = found;
      sim = new CascadeParticleSimulator(activeEffect.xml, {
        ppm: spec.ppm ?? 100,
        pose,
        seed: options?.seed ?? 1337,
      });
      renderNow();
      return true;
    },
    setEmitterEnabled(name: string, enabled: boolean) {
      if (disposed) return;
      sim.setEmitterEnabled(name, enabled);
    },
    setOverrides(overrides: CascadeSimOverrides) {
      if (disposed) return;
      sim.setOverrides(overrides);
    },
    updateSource(nextSvg: string, nextSpec?: SvgParticleSpec | null) {
      if (disposed) return [];
      let resolved: SvgParticleSpec | undefined;
      if (nextSpec) {
        hasExplicitSpec = true;
        resolved = nextSpec;
      } else if (nextSpec === null || !hasExplicitSpec) {
        hasExplicitSpec = false;
        resolved = extractLegacyCascadeParticleSpec(nextSvg) ?? spec;
      } else {
        resolved = resolveEffectiveParticleSpec(spec, nextSvg);
      }
      if (resolved) {
        spec = resolved;
        const matched = resolveEffect(spec, activeEffect.id);
        if (matched.xml !== activeEffect.xml || matched.id !== activeEffect.id) {
          activeEffect = matched;
          sim = new CascadeParticleSimulator(activeEffect.xml, {
            ppm: spec.ppm ?? 100,
            pose,
            seed: options?.seed ?? 1337,
          });
        } else {
          sim.setPpm(spec.ppm ?? 100);
        }
        warnings = atlas.sync(nextSvg, spec, `${nextSvg.length}:${Date.now()}`);
        renderNow();
      }
      return warnings;
    },
    getStats() {
      return sim.getStats();
    },
    dispose,
  };

  activeControllersByHost.set(host, controller);
  if (options?.autoPlay !== false) play();
  else renderNow();

  return controller;
}

export const MakerCascadeParticleRuntimeApi = Object.freeze({
  version: PARTICLE_RUNTIME_VERSION,
  mountParticles,
  compileCascadeEffectXml,
  CascadeParticleSimulator,
  createParticleRenderer,
  ParticleTextureAtlas,
  resolveEffectiveParticleSpec,
});

if (typeof window !== 'undefined') {
  Object.defineProperty(window, 'MakerCascadeParticleRuntime', {
    configurable: true,
    value: MakerCascadeParticleRuntimeApi,
  });
}
