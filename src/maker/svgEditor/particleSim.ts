import { normalizeParticleMaterialKey } from './particleContract.js';
import type {
  ParticleDrawRibbon,
  ParticleDrawSprite,
  ParticleMaterialVisual,
  ParticleRenderFrame,
  ParticleRibbonSample,
  ParticleVec2,
  ParticleVec3,
} from './particleRenderer.js';

export interface CascadePose {
  x: number;
  y: number;
  angle: number;
  scale?: number;
}

export interface CascadeSimOverrides {
  rateScale?: number;
  sizeScale?: number;
  speedScale?: number;
  gravityScale?: number;
}

export interface CascadeSimStats {
  activeParticles: number;
  activeRibbons: number;
  timeSec: number;
  emitters: Array<{
    name: string;
    enabled: boolean;
    kind: 'sprite' | 'ribbon';
    material: string;
    activeCount: number;
  }>;
}

type AnimationMethod = 'None' | 'Linear' | 'LinearBlend' | 'Random' | 'RandomBlend';
type Alignment =
  | 'Square'
  | 'Rectangle'
  | 'Velocity'
  | 'FacingCameraPosition'
  | 'FacingCameraDistanceBlend'
  | 'AwayFromCenter'
  | 'TypeSpecific';

interface CurvePoint {
  inVal: number;
  outVal: number[];
  interpMode: string;
}

interface ParsedDistribution {
  mode: 'Constant' | 'Uniform' | 'ConstantCurve' | 'UniformCurve';
  constant: number[];
  min: number[];
  max: number[];
  points: CurvePoint[];
  minPoints: CurvePoint[];
  maxPoints: CurvePoint[];
}

type DistributionSampler = (time: number, rand: () => number) => number[];

interface BurstEntry {
  time: number;
  count: number;
  low: number;
}

interface RibbonConfig {
  maxParticleInTrailCount: number;
  distanceTessellationStepSize: number;
  maxTessellationBetweenParticles: number;
  tilingDistance: number;
  clipSourceSegement: boolean;
  deadTrailsOnDeactivate: boolean;
  spawnInitialParticle: boolean;
}

interface RequiredConfig {
  material: string;
  materialKey: string;
  useLocalSpace: boolean;
  screenAlignment: Alignment;
  emitterDuration: number;
  emitterLoops: number;
  emitterDelay: number;
  killOnDeactivate: boolean;
  killOnCompleted: boolean;
  useMaxDrawCount: boolean;
  maxDrawCount: number;
  subImagesHorizontal: number;
  subImagesVertical: number;
  interpolationMethod: AnimationMethod;
  randomImageChanges: number;
  emitterOrigin: ParticleVec3;
  emitterRotation: ParticleVec3;
}

interface SpawnPerUnitConfig {
  amount: DistributionSampler;
  unit: number;
  movementTolerance: number;
  maxFrameDistance: number;
  ignoreSpawnRateWhenMoving: boolean;
  processSpawnRate: boolean;
  processBurstList: boolean;
}

interface SimParticle {
  point: ParticleVec3;
  baseVelocity: ParticleVec3;
  velocity: ParticleVec3;
  accelerations: Array<{ value: ParticleVec3; world: boolean }>;
  size: ParticleVec3;
  baseSize: ParticleVec3;
  color: ParticleVec3;
  baseColor: ParticleVec3;
  alpha: number;
  baseAlpha: number;
  rotation: number;
  rotationRate: number;
  age: number;
  life: number;
  frame: number | null;
  serial: number;
  seed: number;
}

interface SimModule {
  birth?: (p: SimParticle, ctx: SampleCtx) => void;
  update?: (p: SimParticle, ctx: SampleCtx) => void;
  spawnPerUnit?: SpawnPerUnitConfig;
}

interface SampleCtx {
  emitterTime: number;
  lifeFrac: number;
  dt: number;
  rand: () => number;
  pose: CascadePose;
  overrides: CascadeSimOverrides;
}

export interface CompiledCascadeEmitter {
  name: string;
  enabled: boolean;
  required: RequiredConfig;
  ribbon?: RibbonConfig;
  spawn: {
    rate: DistributionSampler;
    rateScale: DistributionSampler;
    burstScale: DistributionSampler;
    bursts: BurstEntry[];
  };
  modules: SimModule[];
}

export interface CompiledCascadeEffect {
  emitters: CompiledCascadeEmitter[];
  warmupTime: number;
  warmupTickRate: number;
}

interface XmlNode {
  tag: string;
  attrs: Record<string, string>;
  children: XmlNode[];
}

const TAU = Math.PI * 2;
const DEG2RAD = Math.PI / 180;
const MAX_PARTICLES_PER_EMITTER = 512;

function unescapeXml(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function parseSimpleXml(xml: string): XmlNode {
  const cleaned = xml
    .replace(/^\uFEFF/, '')
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '');
  const root: XmlNode = { tag: '__root__', attrs: {}, children: [] };
  const stack: XmlNode[] = [root];
  const tokenRe = /<(\/?)([A-Za-z_][\w:.-]*)([^>]*?)(\/?)>/g;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(cleaned)) !== null) {
    const [, closing, tag, attrSource, selfClosing] = match;
    if (closing) {
      if (stack.length > 1) stack.pop();
      continue;
    }
    const attrs: Record<string, string> = {};
    const attrRe = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let attrMatch: RegExpExecArray | null;
    while ((attrMatch = attrRe.exec(attrSource)) !== null) {
      attrs[attrMatch[1]] = unescapeXml(attrMatch[2] ?? attrMatch[3] ?? '');
    }
    const node: XmlNode = { tag, attrs, children: [] };
    stack[stack.length - 1].children.push(node);
    if (!selfClosing) stack.push(node);
  }
  const docRoot = root.children[0];
  if (!docRoot) throw new Error('UrhoX Cascade v2: XML 缺少根节点。');
  return docRoot;
}

function findChild(node: XmlNode | undefined, tag: string): XmlNode | undefined {
  return node?.children.find((c) => c.tag === tag);
}

function numAttr(node: XmlNode | undefined, key: string, fallback: number): number {
  const raw = node?.attrs[key];
  if (raw === undefined || raw.trim() === '') return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function boolAttr(node: XmlNode | undefined, key: string, fallback: boolean): boolean {
  const raw = node?.attrs[key];
  if (raw === undefined) return fallback;
  return raw.trim().toLowerCase() === 'true';
}

function vecAttr(node: XmlNode | undefined, key: string, fallback: number[]): number[] {
  const raw = node?.attrs[key];
  if (!raw || !raw.trim()) return [...fallback];
  const parts = raw.trim().split(/\s+/).map(Number);
  if (parts.length !== fallback.length || parts.some((n) => !Number.isFinite(n))) {
    return [...fallback];
  }
  return parts;
}

function parseDistribution(node: XmlNode | undefined, defaults: number[]): DistributionSampler {
  if (!node) return () => [...defaults];
  const dim = defaults.length;
  const modeRaw = (node.attrs.type ?? 'Constant') as ParsedDistribution['mode'];
  const constant = vecAttr(node, 'constant', defaults);
  const min = vecAttr(node, 'min', defaults);
  const max = vecAttr(node, 'max', defaults);

  const parsePoints = (nodes: XmlNode[], attr: string): CurvePoint[] =>
    nodes
      .filter((c) => c.tag === 'Point')
      .map((c) => ({
        inVal: numAttr(c, 'inVal', 0),
        outVal: vecAttr(c, attr, defaults),
        interpMode: c.attrs.interpMode ?? 'Linear',
      }))
      .sort((a, b) => a.inVal - b.inVal);

  const sampleCurve = (pts: CurvePoint[], t: number): number[] => {
    if (pts.length === 0) return [...defaults];
    if (pts.length === 1 || t <= pts[0].inVal) return [...pts[0].outVal];
    const last = pts[pts.length - 1];
    if (t >= last.inVal) return [...last.outVal];
    let idx = 0;
    while (idx < pts.length - 2 && pts[idx + 1].inVal < t) idx++;
    const a = pts[idx];
    const b = pts[idx + 1];
    const span = Math.max(1e-6, b.inVal - a.inVal);
    const u = Math.max(0, Math.min(1, (t - a.inVal) / span));
    if (a.interpMode === 'Constant') return [...a.outVal];
    // Smoothstep approximation for CurveAuto/CurveAutoClamped to stay overshoot-free.
    const smooth =
      a.interpMode === 'CurveAuto' || a.interpMode === 'CurveAutoClamped' ? u * u * (3 - 2 * u) : u;
    const out = new Array<number>(dim);
    for (let i = 0; i < dim; i++) {
      out[i] = a.outVal[i] + (b.outVal[i] - a.outVal[i]) * smooth;
    }
    return out;
  };

  if (modeRaw === 'Uniform') {
    return (_t, rand) => {
      const out = new Array<number>(dim);
      for (let i = 0; i < dim; i++) {
        out[i] = min[i] + (max[i] - min[i]) * rand();
      }
      return out;
    };
  }
  if (modeRaw === 'ConstantCurve') {
    const pts = parsePoints(node.children, 'outVal');
    return (t) => sampleCurve(pts, t);
  }
  if (modeRaw === 'UniformCurve') {
    const minPts = parsePoints(node.children, 'min');
    const maxPts = parsePoints(node.children, 'max');
    return (t, rand) => {
      const lo = sampleCurve(minPts, t);
      const hi = sampleCurve(maxPts, t);
      const out = new Array<number>(dim);
      for (let i = 0; i < dim; i++) {
        out[i] = lo[i] + (hi[i] - lo[i]) * rand();
      }
      return out;
    };
  }
  return () => [...constant];
}

function rotate2D(v: ParticleVec3, angle: number): ParticleVec3 {
  if (!angle) return [v[0], v[1], v[2]];
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  // Note: world +Y is up, screen +Y is down; clockwise screen rotation corresponds to -angle in world XY.
  return [v[0] * c + v[1] * s, -v[0] * s + v[1] * c, v[2]];
}

function compileModule(modNode: XmlNode): SimModule | null {
  const type = modNode.attrs.type;
  if (!type) return null;

  switch (type) {
    case 'Lifetime': {
      const dist = parseDistribution(findChild(modNode, 'Lifetime'), [1]);
      return {
        birth: (p, ctx) => {
          p.life = Math.max(0.01, dist(ctx.emitterTime, ctx.rand)[0]);
        },
      };
    }
    case 'Size': {
      const dist = parseDistribution(findChild(modNode, 'StartSize'), [0.2, 0.2, 0.2]);
      return {
        birth: (p, ctx) => {
          const s = dist(ctx.emitterTime, ctx.rand);
          const mult = ctx.overrides.sizeScale ?? 1;
          p.baseSize = [s[0] * mult, s[1] * mult, s[2] * mult];
          p.size = [...p.baseSize];
        },
      };
    }
    case 'SizeMultiplyLife': {
      const dist = parseDistribution(findChild(modNode, 'LifeMultiplier'), [1, 1, 1]);
      const mulX = boolAttr(modNode, 'multiplyX', true);
      const mulY = boolAttr(modNode, 'multiplyY', true);
      const mulZ = boolAttr(modNode, 'multiplyZ', true);
      return {
        update: (p, ctx) => {
          const m = dist(ctx.lifeFrac, ctx.rand);
          if (mulX) p.size[0] *= m[0];
          if (mulY) p.size[1] *= m[1];
          if (mulZ) p.size[2] *= m[2];
        },
      };
    }
    case 'Location': {
      const dist = parseDistribution(findChild(modNode, 'StartLocation'), [0, 0, 0]);
      return {
        birth: (p, ctx) => {
          const offset = rotate2D(dist(ctx.emitterTime, ctx.rand) as ParticleVec3, ctx.pose.angle);
          p.point[0] += offset[0];
          p.point[1] += offset[1];
          p.point[2] += offset[2];
        },
      };
    }
    case 'LocationPrimitiveSphere': {
      const radiusDist = parseDistribution(findChild(modNode, 'StartRadius'), [0.1]);
      const surfaceOnly = boolAttr(modNode, 'surfaceOnly', false);
      const velocity = boolAttr(modNode, 'velocity', false);
      const velScale = parseDistribution(findChild(modNode, 'VelocityScale'), [1]);
      return {
        birth: (p, ctx) => {
          const rMax = Math.max(0, radiusDist(ctx.emitterTime, ctx.rand)[0]);
          const theta = ctx.rand() * TAU;
          const r = surfaceOnly ? rMax : rMax * Math.sqrt(ctx.rand());
          const dx = Math.cos(theta) * r;
          const dy = Math.sin(theta) * r;
          p.point[0] += dx;
          p.point[1] += dy;
          if (velocity && r > 1e-5) {
            const scale = velScale(ctx.emitterTime, ctx.rand)[0] * (ctx.overrides.speedScale ?? 1);
            p.baseVelocity[0] += (dx / r) * scale;
            p.baseVelocity[1] += (dy / r) * scale;
            p.velocity[0] = p.baseVelocity[0];
            p.velocity[1] = p.baseVelocity[1];
          }
        },
      };
    }
    case 'LocationPrimitiveCylinder': {
      const radiusDist = parseDistribution(findChild(modNode, 'StartRadius'), [0.1]);
      const heightDist = parseDistribution(findChild(modNode, 'StartHeight'), [0.1]);
      const surfaceOnly = boolAttr(modNode, 'surfaceOnly', false);
      return {
        birth: (p, ctx) => {
          const rMax = Math.max(0, radiusDist(ctx.emitterTime, ctx.rand)[0]);
          const hMax = Math.max(0, heightDist(ctx.emitterTime, ctx.rand)[0]);
          const theta = ctx.rand() * TAU;
          const r = surfaceOnly ? rMax : rMax * Math.sqrt(ctx.rand());
          const local: ParticleVec3 = [
            Math.cos(theta) * r,
            (ctx.rand() - 0.5) * hMax,
            Math.sin(theta) * r,
          ];
          const offset = rotate2D(local, ctx.pose.angle);
          p.point[0] += offset[0];
          p.point[1] += offset[1];
          p.point[2] += offset[2];
        },
      };
    }
    case 'LocationPrimitiveBox': {
      const extents = parseDistribution(findChild(modNode, 'StartExtents'), [0.1, 0.1, 0.1]);
      return {
        birth: (p, ctx) => {
          const ext = extents(ctx.emitterTime, ctx.rand);
          const local: ParticleVec3 = [
            (ctx.rand() * 2 - 1) * ext[0],
            (ctx.rand() * 2 - 1) * ext[1],
            (ctx.rand() * 2 - 1) * ext[2],
          ];
          const offset = rotate2D(local, ctx.pose.angle);
          p.point[0] += offset[0];
          p.point[1] += offset[1];
          p.point[2] += offset[2];
        },
      };
    }
    case 'Velocity': {
      const startVel = parseDistribution(findChild(modNode, 'StartVelocity'), [0, 0, 0]);
      const startRadial = parseDistribution(findChild(modNode, 'StartVelocityRadial'), [0]);
      return {
        birth: (p, ctx) => {
          const v = startVel(ctx.emitterTime, ctx.rand) as ParticleVec3;
          const speedMult = ctx.overrides.speedScale ?? 1;
          const rot = rotate2D(
            [v[0] * speedMult, v[1] * speedMult, v[2] * speedMult],
            ctx.pose.angle
          );
          p.baseVelocity[0] += rot[0];
          p.baseVelocity[1] += rot[1];
          p.baseVelocity[2] += rot[2];
          const radial = startRadial(ctx.emitterTime, ctx.rand)[0] * speedMult;
          if (radial !== 0) {
            const len = Math.hypot(p.point[0], p.point[1]) || 1;
            p.baseVelocity[0] += (p.point[0] / len) * radial;
            p.baseVelocity[1] += (p.point[1] / len) * radial;
          }
          p.velocity = [...p.baseVelocity];
        },
      };
    }
    case 'Acceleration': {
      const acc = parseDistribution(findChild(modNode, 'Acceleration'), [0, 0, 0]);
      const world = boolAttr(modNode, 'alwaysInWorldSpace', false);
      return {
        birth: (p, ctx) => {
          const raw = acc(ctx.emitterTime, ctx.rand) as ParticleVec3;
          const gMult = ctx.overrides.gravityScale ?? 1;
          const scaled: ParticleVec3 = [raw[0] * gMult, raw[1] * gMult, raw[2] * gMult];
          p.accelerations.push({
            value: world ? scaled : rotate2D(scaled, ctx.pose.angle),
            world,
          });
        },
      };
    }
    case 'ColorOverLife': {
      const colorDist = parseDistribution(findChild(modNode, 'ColorOverLife'), [1, 1, 1]);
      const alphaDist = parseDistribution(findChild(modNode, 'AlphaOverLife'), [1]);
      const clampAlpha = boolAttr(modNode, 'clampAlpha', true);
      return {
        update: (p, ctx) => {
          const c = colorDist(ctx.lifeFrac, ctx.rand);
          const a = alphaDist(ctx.lifeFrac, ctx.rand)[0];
          p.color[0] *= c[0];
          p.color[1] *= c[1];
          p.color[2] *= c[2];
          p.alpha *= clampAlpha ? Math.max(0, Math.min(1, a)) : a;
        },
      };
    }
    case 'Color': {
      const colorDist = parseDistribution(findChild(modNode, 'StartColor'), [1, 1, 1]);
      const alphaDist = parseDistribution(findChild(modNode, 'StartAlpha'), [1]);
      return {
        birth: (p, ctx) => {
          const c = colorDist(ctx.emitterTime, ctx.rand);
          p.baseColor = [c[0], c[1], c[2]];
          p.baseAlpha = alphaDist(ctx.emitterTime, ctx.rand)[0];
        },
      };
    }
    case 'Rotation': {
      const dist = parseDistribution(findChild(modNode, 'StartRotation'), [0]);
      return {
        birth: (p, ctx) => {
          p.rotation += dist(ctx.emitterTime, ctx.rand)[0] * TAU;
        },
      };
    }
    case 'RotationRate': {
      const dist = parseDistribution(findChild(modNode, 'StartRotationRate'), [0]);
      return {
        birth: (p, ctx) => {
          p.rotationRate += dist(ctx.emitterTime, ctx.rand)[0] * TAU;
        },
      };
    }
    case 'SubUV': {
      const dist = parseDistribution(findChild(modNode, 'SubImageIndex'), [0]);
      return {
        update: (p, ctx) => {
          p.frame = dist(ctx.lifeFrac, ctx.rand)[0];
        },
      };
    }
    case 'SpawnPerUnit': {
      return {
        spawnPerUnit: {
          amount: parseDistribution(findChild(modNode, 'SpawnPerUnit'), [1]),
          unit: Math.max(1e-4, numAttr(modNode, 'unitScalar', 1)),
          movementTolerance: Math.max(0, numAttr(modNode, 'movementTolerance', 0.01)),
          maxFrameDistance: Math.max(0, numAttr(modNode, 'maxFrameDistance', 0)),
          ignoreSpawnRateWhenMoving: boolAttr(modNode, 'ignoreSpawnRateWhenMoving', false),
          processSpawnRate: boolAttr(modNode, 'processSpawnRate', true),
          processBurstList: boolAttr(modNode, 'processBurstList', true),
        },
      };
    }
    default:
      return null;
  }
}

export function compileCascadeEffectXml(xml: string): CompiledCascadeEffect {
  const root = parseSimpleXml(xml);
  if (root.tag !== 'ParticleSystem' || root.attrs.version !== '2') {
    throw new Error('UrhoX Cascade v2: 根节点必须是 <ParticleSystem version="2">。');
  }
  const warmupTime = Math.max(0, numAttr(root, 'warmupTime', 0));
  const warmupTickRate = Math.max(1, numAttr(root, 'warmupTickRate', 30));

  const emitters: CompiledCascadeEmitter[] = [];
  for (const emNode of root.children) {
    if (emNode.tag !== 'Emitter') continue;
    const reqNode = findChild(emNode, 'Required');
    if (!reqNode) continue;
    const material = (reqNode.attrs.material ?? '').trim();
    const required: RequiredConfig = {
      material,
      materialKey: normalizeParticleMaterialKey(material),
      useLocalSpace: boolAttr(reqNode, 'useLocalSpace', false),
      screenAlignment: (reqNode.attrs.screenAlignment as Alignment) || 'Square',
      emitterDuration: Math.max(0.01, numAttr(reqNode, 'emitterDuration', 1)),
      emitterLoops: Math.max(0, Math.floor(numAttr(reqNode, 'emitterLoops', 0))),
      emitterDelay: Math.max(0, numAttr(reqNode, 'emitterDelay', 0)),
      killOnDeactivate: boolAttr(reqNode, 'killOnDeactivate', false),
      killOnCompleted: boolAttr(reqNode, 'killOnCompleted', false),
      useMaxDrawCount: boolAttr(reqNode, 'useMaxDrawCount', false),
      maxDrawCount: Math.max(1, Math.floor(numAttr(reqNode, 'maxDrawCount', 500))),
      subImagesHorizontal: Math.max(1, Math.floor(numAttr(reqNode, 'subImagesHorizontal', 1))),
      subImagesVertical: Math.max(1, Math.floor(numAttr(reqNode, 'subImagesVertical', 1))),
      interpolationMethod: (reqNode.attrs.interpolationMethod as AnimationMethod) || 'None',
      randomImageChanges: Math.max(0, Math.floor(numAttr(reqNode, 'randomImageChanges', 0))),
      emitterOrigin: vecAttr(reqNode, 'emitterOrigin', [0, 0, 0]) as ParticleVec3,
      emitterRotation: vecAttr(reqNode, 'emitterRotation', [0, 0, 0]) as ParticleVec3,
    };

    const spawnNode = findChild(emNode, 'Spawn');
    const burstListNode = findChild(spawnNode, 'BurstList') ?? spawnNode;
    const bursts: BurstEntry[] = (burstListNode?.children ?? [])
      .filter((c) => c.tag === 'Burst')
      .map((b) => {
        const count = Math.max(0, Math.floor(numAttr(b, 'count', 0)));
        const lowRaw = numAttr(b, 'countLow', -1);
        return {
          time: Math.max(0, numAttr(b, 'time', 0)),
          count,
          low: lowRaw >= 0 ? Math.min(count, Math.floor(lowRaw)) : count,
        };
      });

    const ribbonNode = findChild(emNode, 'TypeDataRibbon');
    const ribbon: RibbonConfig | undefined = ribbonNode
      ? {
          maxParticleInTrailCount: Math.max(
            2,
            Math.floor(numAttr(ribbonNode, 'maxParticleInTrailCount', 32))
          ),
          distanceTessellationStepSize: Math.max(
            0,
            numAttr(ribbonNode, 'distanceTessellationStepSize', 0)
          ),
          maxTessellationBetweenParticles: Math.max(
            0,
            Math.floor(numAttr(ribbonNode, 'maxTessellationBetweenParticles', 8))
          ),
          tilingDistance: Math.max(0, numAttr(ribbonNode, 'tilingDistance', 0)),
          clipSourceSegement: boolAttr(ribbonNode, 'clipSourceSegement', false),
          deadTrailsOnDeactivate: boolAttr(ribbonNode, 'deadTrailsOnDeactivate', false),
          spawnInitialParticle: boolAttr(ribbonNode, 'spawnInitialParticle', true),
        }
      : undefined;

    const modulesNode = findChild(emNode, 'Modules');
    const modules: SimModule[] = [];
    for (const m of modulesNode?.children ?? []) {
      if (m.tag !== 'Module') continue;
      const compiled = compileModule(m);
      if (compiled) modules.push(compiled);
    }

    emitters.push({
      name: emNode.attrs.emitterName || `Emitter_${emitters.length + 1}`,
      enabled: boolAttr(emNode, 'enabled', true),
      required,
      ribbon,
      spawn: {
        rate: parseDistribution(findChild(spawnNode, 'Rate'), [0]),
        rateScale: parseDistribution(findChild(spawnNode, 'RateScale'), [1]),
        burstScale: parseDistribution(findChild(spawnNode, 'BurstScale'), [1]),
        bursts,
      },
      modules,
    });
  }

  return { emitters, warmupTime, warmupTickRate };
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface EmitterRuntimeState {
  emitter: CompiledCascadeEmitter;
  enabledOverride?: boolean;
  elapsed: number;
  loopCount: number;
  loopTime: number;
  spawnCarry: number;
  distanceCarry: number;
  firedBursts: Set<number>;
  particles: SimParticle[];
  nextSerial: number;
  spawnedInitial: boolean;
}

export class CascadeParticleSimulator {
  private readonly effect: CompiledCascadeEffect;
  private readonly states: EmitterRuntimeState[];
  private rand: () => number;
  private seed: number;
  private timeSec = 0;
  private pose: CascadePose;
  private prevPose: CascadePose;
  private ppm: number;
  private overrides: CascadeSimOverrides = {};
  private active = true;

  constructor(
    xmlOrCompiled: string | CompiledCascadeEffect,
    options?: { ppm?: number; pose?: CascadePose; seed?: number }
  ) {
    this.effect =
      typeof xmlOrCompiled === 'string' ? compileCascadeEffectXml(xmlOrCompiled) : xmlOrCompiled;
    this.ppm = Math.max(1, options?.ppm ?? 100);
    this.pose = options?.pose ? { ...options.pose } : { x: 0, y: 0, angle: 0, scale: 1 };
    this.prevPose = { ...this.pose };
    this.seed = options?.seed ?? 1337;
    this.rand = mulberry32(this.seed);
    this.states = this.effect.emitters.map((emitter) => ({
      emitter,
      elapsed: 0,
      loopCount: 0,
      loopTime: 0,
      spawnCarry: 0,
      distanceCarry: 0,
      firedBursts: new Set(),
      particles: [],
      nextSerial: 1,
      spawnedInitial: false,
    }));
    this.applyWarmup();
  }

  private applyWarmup() {
    if (this.effect.warmupTime <= 0) return;
    const dt = 1 / Math.max(10, this.effect.warmupTickRate);
    let remaining = this.effect.warmupTime;
    while (remaining > 1e-4) {
      const step = Math.min(dt, remaining);
      this.stepInternal(step);
      remaining -= step;
    }
  }

  setPpm(ppm: number): void {
    if (Number.isFinite(ppm) && ppm >= 1) this.ppm = ppm;
  }

  setPose(pose: CascadePose): void {
    this.pose = { ...pose };
  }

  setOverrides(overrides: CascadeSimOverrides): void {
    this.overrides = { ...this.overrides, ...overrides };
  }

  setActive(active: boolean): void {
    this.active = active;
  }

  setEmitterEnabled(name: string, enabled: boolean): void {
    const entry = this.states.find((s) => s.emitter.name === name);
    if (entry) entry.enabledOverride = enabled;
  }

  reset(seed = this.seed): void {
    this.seed = seed;
    this.rand = mulberry32(seed);
    this.timeSec = 0;
    this.prevPose = { ...this.pose };
    for (const s of this.states) {
      s.elapsed = 0;
      s.loopCount = 0;
      s.loopTime = 0;
      s.spawnCarry = 0;
      s.distanceCarry = 0;
      s.firedBursts.clear();
      s.particles.length = 0;
      s.nextSerial = 1;
      s.spawnedInitial = false;
    }
    this.applyWarmup();
  }

  seek(targetTimeSec: number, poseAtTime?: (timeSec: number) => CascadePose): void {
    const clamped = Math.max(0, targetTimeSec);
    if (clamped < this.timeSec - 1e-4) {
      this.reset(this.seed);
    }
    const baseDt = 1 / 60;
    const maxSteps = 600;
    let remaining = clamped - this.timeSec;
    const stepDt = remaining > maxSteps * baseDt ? remaining / maxSteps : baseDt;
    let safetySteps = 0;
    while (remaining > 1e-4 && safetySteps <= maxSteps) {
      const dt = Math.min(stepDt, remaining);
      if (poseAtTime) this.pose = poseAtTime(this.timeSec + dt);
      this.stepInternal(dt);
      remaining = clamped - this.timeSec;
      safetySteps++;
    }
  }

  step(dtSec: number): void {
    if (!Number.isFinite(dtSec) || dtSec <= 0) return;
    const clamped = Math.min(0.25, dtSec);
    const maxSub = 1 / 30;
    let remaining = clamped;
    while (remaining > 1e-5) {
      const sub = Math.min(maxSub, remaining);
      this.stepInternal(sub);
      remaining -= sub;
    }
  }

  private worldOriginForPose(pose: CascadePose, required: RequiredConfig): ParticleVec3 {
    const origin = rotate2D(required.emitterOrigin, pose.angle);
    if (required.useLocalSpace) {
      return [origin[0], origin[1], origin[2]];
    }
    return [pose.x / this.ppm + origin[0], -pose.y / this.ppm + origin[1], origin[2]];
  }

  private spawnOne(state: EmitterRuntimeState, emitterTime: number, pose: CascadePose): void {
    const cap = state.emitter.ribbon
      ? Math.min(MAX_PARTICLES_PER_EMITTER, state.emitter.ribbon.maxParticleInTrailCount)
      : state.emitter.required.useMaxDrawCount
        ? Math.min(MAX_PARTICLES_PER_EMITTER, state.emitter.required.maxDrawCount)
        : MAX_PARTICLES_PER_EMITTER;

    if (state.particles.length >= cap) {
      if (state.emitter.ribbon) {
        state.particles.shift();
      } else {
        return;
      }
    }

    const origin = this.worldOriginForPose(pose, state.emitter.required);
    const p: SimParticle = {
      point: [origin[0], origin[1], origin[2]],
      baseVelocity: [0, 0, 0],
      velocity: [0, 0, 0],
      accelerations: [],
      size: [0.2, 0.2, 0.2],
      baseSize: [0.2, 0.2, 0.2],
      color: [1, 1, 1],
      baseColor: [1, 1, 1],
      alpha: 1,
      baseAlpha: 1,
      rotation: state.emitter.required.emitterRotation[2] * DEG2RAD,
      rotationRate: 0,
      age: 0,
      life: 1,
      frame: null,
      serial: state.nextSerial++,
      seed: this.rand(),
    };

    const ctx: SampleCtx = {
      emitterTime,
      lifeFrac: 0,
      dt: 0,
      rand: this.rand,
      pose,
      overrides: this.overrides,
    };
    for (const mod of state.emitter.modules) {
      mod.birth?.(p, ctx);
    }
    this.updateParticleModules(p, state.emitter, 0, 0, pose);
    state.particles.push(p);
  }

  private updateParticleModules(
    p: SimParticle,
    emitter: CompiledCascadeEmitter,
    emitterTime: number,
    dt: number,
    pose: CascadePose
  ) {
    const lifeFrac = Math.max(0, Math.min(1, p.age / Math.max(1e-4, p.life)));
    p.size[0] = p.baseSize[0];
    p.size[1] = p.baseSize[1];
    p.size[2] = p.baseSize[2];
    p.color[0] = p.baseColor[0];
    p.color[1] = p.baseColor[1];
    p.color[2] = p.baseColor[2];
    p.alpha = p.baseAlpha;
    const ctx: SampleCtx = {
      emitterTime,
      lifeFrac,
      dt,
      rand: this.rand,
      pose,
      overrides: this.overrides,
    };
    for (const mod of emitter.modules) {
      mod.update?.(p, ctx);
    }
  }

  private stepInternal(dt: number): void {
    this.timeSec += dt;
    const dxPx = this.pose.x - this.prevPose.x;
    const dyPx = this.pose.y - this.prevPose.y;
    const movedWorld = Math.hypot(dxPx, dyPx) / this.ppm;

    for (const state of this.states) {
      const emitter = state.emitter;
      const enabled = state.enabledOverride ?? emitter.enabled;
      const req = emitter.required;

      // Advance existing particles first.
      const survivors: SimParticle[] = [];
      for (const p of state.particles) {
        p.age += dt;
        if (p.age >= p.life) continue;
        for (const acc of p.accelerations) {
          p.velocity[0] += acc.value[0] * dt;
          p.velocity[1] += acc.value[1] * dt;
          p.velocity[2] += acc.value[2] * dt;
        }
        p.point[0] += p.velocity[0] * dt;
        p.point[1] += p.velocity[1] * dt;
        p.point[2] += p.velocity[2] * dt;
        p.rotation += p.rotationRate * dt;
        this.updateParticleModules(p, emitter, state.loopTime / req.emitterDuration, dt, this.pose);
        survivors.push(p);
      }
      state.particles = survivors;

      if (!enabled || !this.active) continue;

      state.elapsed += dt;
      if (state.elapsed < req.emitterDelay) continue;

      const finiteLoops = req.emitterLoops > 0;
      if (finiteLoops && state.loopCount >= req.emitterLoops) continue;

      const prevLoopTime = state.loopTime;
      state.loopTime += dt;
      while (state.loopTime >= req.emitterDuration) {
        state.loopTime -= req.emitterDuration;
        state.loopCount++;
        state.firedBursts.clear();
        if (finiteLoops && state.loopCount >= req.emitterLoops) break;
      }
      if (finiteLoops && state.loopCount >= req.emitterLoops) continue;

      const eNorm = Math.max(0, Math.min(1, state.loopTime / req.emitterDuration));
      const rateMult = Math.max(0, this.overrides.rateScale ?? 1);

      if (emitter.ribbon?.spawnInitialParticle && !state.spawnedInitial) {
        state.spawnedInitial = true;
        this.spawnOne(state, eNorm, this.pose);
      }

      const spu = emitter.modules.find((m) => m.spawnPerUnit)?.spawnPerUnit;
      const moving = spu ? movedWorld > spu.movementTolerance : false;

      if (!spu || (spu.processSpawnRate && !(spu.ignoreSpawnRateWhenMoving && moving))) {
        const baseRate = Math.max(0, emitter.spawn.rate(eNorm, this.rand)[0]);
        const scale = Math.max(0, emitter.spawn.rateScale(eNorm, this.rand)[0]);
        state.spawnCarry += baseRate * scale * rateMult * dt;
        const count = Math.min(32, Math.floor(state.spawnCarry));
        state.spawnCarry -= count;
        for (let i = 0; i < count; i++) {
          const frac = count > 1 ? (i + 1) / count : 1;
          const interpPose: CascadePose = {
            x: this.prevPose.x + dxPx * frac,
            y: this.prevPose.y + dyPx * frac,
            angle: this.pose.angle,
            scale: this.pose.scale,
          };
          this.spawnOne(state, eNorm, interpPose);
        }
      }

      if (spu && moving) {
        const dist =
          spu.maxFrameDistance > 0 ? Math.min(movedWorld, spu.maxFrameDistance) : movedWorld;
        const perUnit = Math.max(0, spu.amount(eNorm, this.rand)[0]) * rateMult;
        state.distanceCarry += (dist / spu.unit) * perUnit;
        const count = Math.min(32, Math.floor(state.distanceCarry));
        state.distanceCarry -= count;
        for (let i = 0; i < count; i++) {
          const frac = (i + 1) / Math.max(1, count);
          const interpPose: CascadePose = {
            x: this.prevPose.x + dxPx * frac,
            y: this.prevPose.y + dyPx * frac,
            angle: this.pose.angle,
            scale: this.pose.scale,
          };
          this.spawnOne(state, eNorm, interpPose);
        }
      }

      if (!spu || spu.processBurstList) {
        const burstScale = Math.max(0, emitter.spawn.burstScale(eNorm, this.rand)[0]) * rateMult;
        for (let bIdx = 0; bIdx < emitter.spawn.bursts.length; bIdx++) {
          if (state.firedBursts.has(bIdx)) continue;
          const burst = emitter.spawn.bursts[bIdx];
          if (burst.time <= state.loopTime && (prevLoopTime <= burst.time || burst.time === 0)) {
            state.firedBursts.add(bIdx);
            const rawCount =
              burst.low < burst.count
                ? burst.low + Math.floor(this.rand() * (burst.count - burst.low + 1))
                : burst.count;
            const total = Math.min(128, Math.round(rawCount * burstScale));
            for (let i = 0; i < total; i++) {
              this.spawnOne(state, eNorm, this.pose);
            }
          }
        }
      }
    }

    this.prevPose = { ...this.pose };
  }

  private toScreenPoint(p: SimParticle, req: RequiredConfig): ParticleVec2 {
    const scale = this.pose.scale ?? 1;
    if (req.useLocalSpace) {
      const local = rotate2D(p.point, this.pose.angle);
      return {
        x: this.pose.x + local[0] * this.ppm * scale,
        y: this.pose.y - local[1] * this.ppm * scale,
      };
    }
    return {
      x: p.point[0] * this.ppm,
      y: -p.point[1] * this.ppm,
    };
  }

  private resolveSubUv(
    p: SimParticle,
    req: RequiredConfig
  ): { frameA: number; frameB: number; blend: number } {
    const total = req.subImagesHorizontal * req.subImagesVertical;
    if (total <= 1 || req.interpolationMethod === 'None') {
      return { frameA: -1, frameB: -1, blend: 0 };
    }
    const hasExplicitSubUv = p.frame !== null;
    const lifeFrac = Math.max(0, Math.min(0.9999, p.age / Math.max(1e-4, p.life)));
    if (req.interpolationMethod === 'Linear' || req.interpolationMethod === 'LinearBlend') {
      const exact = hasExplicitSubUv ? (p.frame as number) : lifeFrac * total;
      const clamped = Math.max(0, Math.min(total - 1, exact));
      const frameA = Math.floor(clamped);
      const frameB = Math.min(total - 1, frameA + 1);
      const blend = req.interpolationMethod === 'LinearBlend' ? clamped - frameA : 0;
      return { frameA, frameB, blend };
    }
    const changes = Math.max(1, req.randomImageChanges || 1);
    const bucket = Math.floor(lifeFrac * changes);
    const hash = Math.abs(Math.sin((p.seed * 127.1 + bucket * 311.7) * 43758.5453));
    const frameA = Math.floor(hash * total) % total;
    return { frameA, frameB: frameA, blend: 0 };
  }

  collectDrawFrame(
    materials: ReadonlyMap<string, ParticleMaterialVisual>,
    width: number,
    height: number,
    dpr = 1
  ): ParticleRenderFrame {
    const sprites: ParticleDrawSprite[] = [];
    const ribbons: ParticleDrawRibbon[] = [];
    const poseScale = this.pose.scale ?? 1;

    for (const state of this.states) {
      const req = state.emitter.required;
      const matKey = materials.has(req.materialKey)
        ? req.materialKey
        : (req.materialKey.split('/').pop() ?? req.materialKey);

      if (state.emitter.ribbon) {
        if (state.particles.length < 2) continue;
        const samples: ParticleRibbonSample[] = [];
        let accLen = 0;
        let prevPt: ParticleVec2 | undefined;
        for (const p of state.particles) {
          const pt = this.toScreenPoint(p, req);
          if (prevPt) accLen += Math.hypot(pt.x - prevPt.x, pt.y - prevPt.y);
          prevPt = pt;
          samples.push({
            x: pt.x,
            y: pt.y,
            width: Math.max(1, p.size[0] * this.ppm * poseScale),
            alpha: Math.max(0, Math.min(1, p.alpha)),
            color: [p.color[0], p.color[1], p.color[2]],
            length: accLen,
          });
        }
        ribbons.push({
          materialKey: matKey,
          samples,
          tilingDistance: state.emitter.ribbon.tilingDistance * this.ppm * poseScale,
        });
        continue;
      }

      for (const p of state.particles) {
        const pt = this.toScreenPoint(p, req);
        const w = Math.max(0, p.size[0] * this.ppm * poseScale);
        const h =
          req.screenAlignment === 'Square' ? w : Math.max(0, p.size[1] * this.ppm * poseScale);
        let angle = p.rotation;
        if (req.screenAlignment === 'Velocity') {
          const vx = p.velocity[0];
          const vy = -p.velocity[1];
          if (Math.hypot(vx, vy) > 1e-4) {
            angle += Math.atan2(vy, vx);
          }
        }
        const sub = this.resolveSubUv(p, req);
        sprites.push({
          materialKey: matKey,
          x: pt.x,
          y: pt.y,
          width: w,
          height: h,
          angle,
          color: [p.color[0], p.color[1], p.color[2]],
          alpha: Math.max(0, Math.min(1, p.alpha)),
          cols: req.subImagesHorizontal,
          rows: req.subImagesVertical,
          frameA: sub.frameA,
          frameB: sub.frameB,
          frameBlend: sub.blend,
        });
      }
    }

    return {
      width,
      height,
      dpr,
      timeSec: this.timeSec,
      sprites,
      ribbons,
      materials,
    };
  }

  getStats(): CascadeSimStats {
    let activeParticles = 0;
    let activeRibbons = 0;
    const emitters = this.states.map((s) => {
      const kind: 'sprite' | 'ribbon' = s.emitter.ribbon ? 'ribbon' : 'sprite';
      if (kind === 'ribbon') activeRibbons += s.particles.length >= 2 ? 1 : 0;
      else activeParticles += s.particles.length;
      return {
        name: s.emitter.name,
        enabled: s.enabledOverride ?? s.emitter.enabled,
        kind,
        material: s.emitter.required.material,
        activeCount: s.particles.length,
      };
    });
    return {
      activeParticles,
      activeRibbons,
      timeSec: this.timeSec,
      emitters,
    };
  }
}
