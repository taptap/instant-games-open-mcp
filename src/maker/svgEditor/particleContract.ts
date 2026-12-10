import { SvgStoreError } from './model.js';

export const SVG_PARTICLE_SCHEMA = 'urhox-cascade-v2' as const;
export const SVG_PARTICLE_RUNTIME_PATH = '/api/maker/svg/runtime/cascade-particle-runtime.js';

export const PARTICLE_LIMITS = {
  maxTextures: 32,
  maxEffects: 16,
  maxXmlBytes: 256 * 1024,
  maxSubUvFrames: 64,
  maxGridAxis: 16,
  maxCellPx: 1024,
  maxTextureDimension: 2048,
  maxPadding: 64,
  minPpm: 1,
  maxPpm: 2000,
} as const;

export type SvgParticleBlendMode = 'alpha' | 'add';
export type SvgParticleMountMode = 'center' | 'point' | 'layer-anchor';
export type SvgParticleLayerOrder = 'front' | 'back';
export type SvgParticleTriggerMode = 'loop' | 'timeline-segment' | 'manual';

export interface SvgParticleLayerTextureSource {
  kind: 'layer';
  layerId: string;
  padding?: number;
  width?: number;
  height?: number;
  viewBox?: [number, number, number, number];
}

export interface SvgParticleSubUvTextureSource {
  kind: 'subuv';
  frameLayerIds: string[];
  grid: [number, number];
  cell: number;
  pivot: [number, number];
}

export type SvgParticleTextureSource =
  | SvgParticleLayerTextureSource
  | SvgParticleSubUvTextureSource;

export interface SvgParticleTextureBinding {
  material: string;
  source: SvgParticleTextureSource;
  blend: SvgParticleBlendMode;
  shader?: string;
  uvScroll?: [number, number];
  repeat?: boolean;
  hideSourceInPreview?: boolean;
}

export interface SvgParticleMount {
  mode: SvgParticleMountMode;
  x?: number;
  y?: number;
  layerId?: string;
  anchorName?: string;
  layerOrder?: SvgParticleLayerOrder;
}

export interface SvgParticleTrigger {
  mode: SvgParticleTriggerMode;
  segmentId?: string;
  startMs?: number;
  endMs?: number;
}

export interface SvgParticleEffectEntry {
  id: string;
  label: string;
  fileName?: string;
  xml: string;
  mount?: SvgParticleMount;
  trigger?: SvgParticleTrigger;
}

export interface SvgParticleSpec {
  schema: typeof SVG_PARTICLE_SCHEMA;
  ppm?: number;
  defaultEffectId?: string;
  textures: SvgParticleTextureBinding[];
  effects: SvgParticleEffectEntry[];
}

export interface UrhoXParticleExportOptions {
  targetDir: string;
  overwrite?: boolean;
  writeMeta?: boolean;
  includeShaders?: boolean;
  shaderDir?: string;
  effectIds?: string[];
}

export interface UrhoXParticleExportResult {
  targetDir: string;
  files: string[];
  effects: Array<{ id: string; fileName: string; path: string }>;
  materials: Array<{ material: string; path: string; texturePath: string }>;
  shaders: string[];
  meta?: Record<string, unknown> | null;
}

const ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;
const LAYER_ID_PATTERN = /^[a-zA-Z0-9_.:-]{1,128}$/;
const REL_ASSET_PATH_PATTERN = /^[a-zA-Z0-9_./-]{1,180}$/;
const EFFECT_FILENAME_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,79}\.effect$/;

function particleError(pathLabel: string, detail: string): never {
  throw new SvgStoreError(`particle.${pathLabel} ${detail}`, 400, 'INVALID_SPEC');
}

function assertCleanId(raw: unknown, pathLabel: string): string {
  if (typeof raw !== 'string' || !ID_PATTERN.test(raw.trim())) {
    particleError(pathLabel, '格式无效，仅允许字母、数字、下划线和连字符。');
  }
  return raw.trim();
}

function assertLayerId(raw: unknown, pathLabel: string): string {
  if (typeof raw !== 'string' || !LAYER_ID_PATTERN.test(raw.trim())) {
    particleError(pathLabel, '图层 ID 格式无效。');
  }
  return raw.trim();
}

function assertShortLabel(raw: unknown, pathLabel: string, fallback?: string): string {
  if (raw === undefined && fallback) return fallback;
  if (typeof raw !== 'string' || !raw.trim()) {
    particleError(pathLabel, '不能为空。');
  }
  return raw
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, 64);
}

function assertSafeAssetRef(raw: unknown, pathLabel: string): string {
  if (typeof raw !== 'string') particleError(pathLabel, '必须是字符串路径。');
  const normalized = raw.trim().replace(/\\/g, '/');
  if (
    !normalized ||
    !REL_ASSET_PATH_PATTERN.test(normalized) ||
    normalized.startsWith('/') ||
    normalized.includes('..') ||
    normalized.includes('//')
  ) {
    particleError(pathLabel, '包含非法路径字符。');
  }
  return normalized;
}

function assertFiniteNumber(raw: unknown, pathLabel: string, min: number, max: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < min || raw > max) {
    particleError(pathLabel, `必须是 ${min} 至 ${max} 之间的有限数值。`);
  }
  return raw;
}

function assertInteger(raw: unknown, pathLabel: string, min: number, max: number): number {
  const value = assertFiniteNumber(raw, pathLabel, min, max);
  if (!Number.isInteger(value)) {
    particleError(pathLabel, '必须是整数。');
  }
  return value;
}

function assertNumberPair(
  raw: unknown,
  pathLabel: string,
  min = -1e6,
  max = 1e6
): [number, number] {
  if (!Array.isArray(raw) || raw.length !== 2) {
    particleError(pathLabel, '必须是包含两个数值的数组。');
  }
  return [
    assertFiniteNumber(raw[0], `${pathLabel}[0]`, min, max),
    assertFiniteNumber(raw[1], `${pathLabel}[1]`, min, max),
  ];
}

function validateTextureSource(raw: unknown, pathLabel: string): SvgParticleTextureSource {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    particleError(pathLabel, '必须是对象。');
  }
  const obj = raw as Record<string, unknown>;
  if (obj.kind === 'layer') {
    const layerId = assertLayerId(obj.layerId, `${pathLabel}.layerId`);
    const padding =
      obj.padding === undefined
        ? undefined
        : assertInteger(obj.padding, `${pathLabel}.padding`, 0, PARTICLE_LIMITS.maxPadding);
    const width =
      obj.width === undefined
        ? undefined
        : assertInteger(obj.width, `${pathLabel}.width`, 1, PARTICLE_LIMITS.maxTextureDimension);
    const height =
      obj.height === undefined
        ? undefined
        : assertInteger(obj.height, `${pathLabel}.height`, 1, PARTICLE_LIMITS.maxTextureDimension);
    let viewBox: SvgParticleLayerTextureSource['viewBox'];
    if (obj.viewBox !== undefined) {
      if (!Array.isArray(obj.viewBox) || obj.viewBox.length !== 4) {
        particleError(`${pathLabel}.viewBox`, '须为 [x, y, width, height]。');
      }
      viewBox = [
        assertFiniteNumber(obj.viewBox[0], `${pathLabel}.viewBox[0]`, -1e6, 1e6),
        assertFiniteNumber(obj.viewBox[1], `${pathLabel}.viewBox[1]`, -1e6, 1e6),
        assertFiniteNumber(obj.viewBox[2], `${pathLabel}.viewBox[2]`, Number.MIN_VALUE, 1e6),
        assertFiniteNumber(obj.viewBox[3], `${pathLabel}.viewBox[3]`, Number.MIN_VALUE, 1e6),
      ];
    }
    return {
      kind: 'layer',
      layerId,
      ...(padding !== undefined ? { padding } : {}),
      ...(width !== undefined ? { width } : {}),
      ...(height !== undefined ? { height } : {}),
      ...(viewBox ? { viewBox } : {}),
    };
  }
  if (obj.kind === 'subuv') {
    if (
      !Array.isArray(obj.frameLayerIds) ||
      obj.frameLayerIds.length === 0 ||
      obj.frameLayerIds.length > PARTICLE_LIMITS.maxSubUvFrames
    ) {
      particleError(
        `${pathLabel}.frameLayerIds`,
        `须为 1 至 ${PARTICLE_LIMITS.maxSubUvFrames} 个图层 ID。`
      );
    }
    const frameLayerIds = obj.frameLayerIds.map((entry, idx) =>
      assertLayerId(entry, `${pathLabel}.frameLayerIds[${idx}]`)
    );
    if (!Array.isArray(obj.grid) || obj.grid.length !== 2) {
      particleError(`${pathLabel}.grid`, '须为 [cols, rows]。');
    }
    const cols = assertInteger(obj.grid[0], `${pathLabel}.grid[0]`, 1, PARTICLE_LIMITS.maxGridAxis);
    const rows = assertInteger(obj.grid[1], `${pathLabel}.grid[1]`, 1, PARTICLE_LIMITS.maxGridAxis);
    if (cols * rows !== frameLayerIds.length) {
      particleError(`${pathLabel}.grid`, '行列乘积必须等于 frameLayerIds 长度。');
    }
    const cell = assertInteger(obj.cell, `${pathLabel}.cell`, 1, PARTICLE_LIMITS.maxCellPx);
    if (cols * cell > 4096 || rows * cell > 4096) {
      particleError(`${pathLabel}.cell`, 'SubUV 图集总尺寸不能超过 4096px。');
    }
    const pivot = assertNumberPair(obj.pivot, `${pathLabel}.pivot`, -100000, 100000);
    return {
      kind: 'subuv',
      frameLayerIds,
      grid: [cols, rows],
      cell,
      pivot,
    };
  }
  particleError(pathLabel, 'kind 必须是 "layer" 或 "subuv"。');
}

function validateTextureBinding(raw: unknown, index: number): SvgParticleTextureBinding {
  const prefix = `textures[${index}]`;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    particleError(prefix, '必须是对象。');
  }
  const obj = raw as Record<string, unknown>;
  const material = assertSafeAssetRef(obj.material, `${prefix}.material`);
  const source = validateTextureSource(obj.source, `${prefix}.source`);
  const blend: SvgParticleBlendMode =
    obj.blend === undefined
      ? 'alpha'
      : obj.blend === 'alpha' || obj.blend === 'add'
        ? obj.blend
        : particleError(`${prefix}.blend`, '必须是 "alpha" 或 "add"。');
  const shader =
    obj.shader === undefined ? undefined : assertSafeAssetRef(obj.shader, `${prefix}.shader`);
  const uvScroll =
    obj.uvScroll === undefined ? undefined : assertNumberPair(obj.uvScroll, `${prefix}.uvScroll`);
  if (obj.repeat !== undefined && typeof obj.repeat !== 'boolean') {
    particleError(`${prefix}.repeat`, '必须是布尔值。');
  }
  if (obj.hideSourceInPreview !== undefined && typeof obj.hideSourceInPreview !== 'boolean') {
    particleError(`${prefix}.hideSourceInPreview`, '必须是布尔值。');
  }
  return {
    material,
    source,
    blend,
    ...(shader ? { shader } : {}),
    ...(uvScroll ? { uvScroll } : {}),
    ...(typeof obj.repeat === 'boolean' ? { repeat: obj.repeat } : {}),
    ...(typeof obj.hideSourceInPreview === 'boolean'
      ? { hideSourceInPreview: obj.hideSourceInPreview }
      : { hideSourceInPreview: true }),
  };
}

function validateMount(raw: unknown, prefix: string): SvgParticleMount {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    particleError(prefix, '必须是对象。');
  }
  const obj = raw as Record<string, unknown>;
  const mode = obj.mode;
  if (mode !== 'center' && mode !== 'point' && mode !== 'layer-anchor') {
    particleError(`${prefix}.mode`, '必须是 "center"、"point" 或 "layer-anchor"。');
  }
  const x = obj.x === undefined ? undefined : assertFiniteNumber(obj.x, `${prefix}.x`, -1e6, 1e6);
  const y = obj.y === undefined ? undefined : assertFiniteNumber(obj.y, `${prefix}.y`, -1e6, 1e6);
  const layerId =
    obj.layerId === undefined ? undefined : assertLayerId(obj.layerId, `${prefix}.layerId`);
  if (mode === 'layer-anchor' && !layerId) {
    particleError(`${prefix}.layerId`, 'layer-anchor 模式必须提供 layerId。');
  }
  const anchorName =
    obj.anchorName === undefined
      ? undefined
      : assertCleanId(obj.anchorName, `${prefix}.anchorName`);
  const layerOrder: SvgParticleLayerOrder | undefined =
    obj.layerOrder === undefined
      ? undefined
      : obj.layerOrder === 'front' || obj.layerOrder === 'back'
        ? obj.layerOrder
        : particleError(`${prefix}.layerOrder`, '必须是 "front" 或 "back"。');
  return {
    mode,
    ...(x !== undefined ? { x } : {}),
    ...(y !== undefined ? { y } : {}),
    ...(layerId ? { layerId } : {}),
    ...(anchorName ? { anchorName } : {}),
    ...(layerOrder ? { layerOrder } : {}),
  };
}

function validateTrigger(raw: unknown, prefix: string): SvgParticleTrigger {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    particleError(prefix, '必须是对象。');
  }
  const obj = raw as Record<string, unknown>;
  const mode = obj.mode;
  if (mode !== 'loop' && mode !== 'timeline-segment' && mode !== 'manual') {
    particleError(`${prefix}.mode`, '必须是 "loop"、"timeline-segment" 或 "manual"。');
  }
  const segmentId =
    obj.segmentId === undefined ? undefined : assertCleanId(obj.segmentId, `${prefix}.segmentId`);
  const startMs =
    obj.startMs === undefined
      ? undefined
      : assertFiniteNumber(obj.startMs, `${prefix}.startMs`, 0, Number.MAX_SAFE_INTEGER);
  const endMs =
    obj.endMs === undefined
      ? undefined
      : assertFiniteNumber(obj.endMs, `${prefix}.endMs`, 0, Number.MAX_SAFE_INTEGER);
  if (startMs !== undefined && endMs !== undefined && endMs <= startMs) {
    particleError(`${prefix}.endMs`, '必须大于 startMs。');
  }
  return {
    mode,
    ...(segmentId ? { segmentId } : {}),
    ...(startMs !== undefined ? { startMs } : {}),
    ...(endMs !== undefined ? { endMs } : {}),
  };
}

function validateEffectEntry(raw: unknown, index: number): SvgParticleEffectEntry {
  const prefix = `effects[${index}]`;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    particleError(prefix, '必须是对象。');
  }
  const obj = raw as Record<string, unknown>;
  const id = assertCleanId(obj.id, `${prefix}.id`);
  const label = assertShortLabel(obj.label, `${prefix}.label`, id);
  let fileName: string | undefined;
  if (obj.fileName !== undefined) {
    if (typeof obj.fileName !== 'string' || !EFFECT_FILENAME_PATTERN.test(obj.fileName.trim())) {
      particleError(`${prefix}.fileName`, '必须是合法的 .effect 文件名。');
    }
    fileName = obj.fileName.trim();
  }
  if (typeof obj.xml !== 'string' || !obj.xml.trim()) {
    particleError(`${prefix}.xml`, '必须是非空 XML 字符串。');
  }
  const xml = obj.xml.trim();
  if (new TextEncoder().encode(xml).length > PARTICLE_LIMITS.maxXmlBytes) {
    particleError(`${prefix}.xml`, `体积不能超过 ${PARTICLE_LIMITS.maxXmlBytes} 字节。`);
  }
  if (!/<ParticleSystem\b[^>]*\bversion\s*=\s*["']2["']/.test(xml)) {
    particleError(`${prefix}.xml`, '须包含 <ParticleSystem version="2"> 根节点。');
  }
  const mount = obj.mount === undefined ? undefined : validateMount(obj.mount, `${prefix}.mount`);
  const trigger =
    obj.trigger === undefined ? undefined : validateTrigger(obj.trigger, `${prefix}.trigger`);
  return {
    id,
    label,
    ...(fileName ? { fileName } : {}),
    xml,
    ...(mount ? { mount } : {}),
    ...(trigger ? { trigger } : {}),
  };
}

export function validateSvgParticleSpec(raw: unknown): SvgParticleSpec {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    particleError('', '必须是对象。');
  }
  const obj = raw as Record<string, unknown>;
  if (obj.schema !== SVG_PARTICLE_SCHEMA) {
    particleError('schema', `必须为 "${SVG_PARTICLE_SCHEMA}"。`);
  }
  const ppm =
    obj.ppm === undefined
      ? undefined
      : assertFiniteNumber(obj.ppm, 'ppm', PARTICLE_LIMITS.minPpm, PARTICLE_LIMITS.maxPpm);
  if (!Array.isArray(obj.textures) || obj.textures.length > PARTICLE_LIMITS.maxTextures) {
    particleError('textures', `必须是长度不超过 ${PARTICLE_LIMITS.maxTextures} 的数组。`);
  }
  const textures = obj.textures.map((item, idx) => validateTextureBinding(item, idx));
  const materialKeys = new Set<string>();
  for (const tex of textures) {
    const key = normalizeParticleMaterialKey(tex.material);
    if (materialKeys.has(key)) {
      particleError('textures', `材质映射重复：${tex.material}`);
    }
    materialKeys.add(key);
  }
  if (
    !Array.isArray(obj.effects) ||
    obj.effects.length === 0 ||
    obj.effects.length > PARTICLE_LIMITS.maxEffects
  ) {
    particleError('effects', `必须包含 1 至 ${PARTICLE_LIMITS.maxEffects} 个粒子条目。`);
  }
  const effects = obj.effects.map((item, idx) => validateEffectEntry(item, idx));
  const effectIds = new Set<string>();
  for (const effect of effects) {
    if (effectIds.has(effect.id)) {
      particleError('effects', `粒子 id 重复：${effect.id}`);
    }
    effectIds.add(effect.id);
  }
  const defaultEffectId =
    obj.defaultEffectId === undefined
      ? undefined
      : assertCleanId(obj.defaultEffectId, 'defaultEffectId');
  if (defaultEffectId && !effectIds.has(defaultEffectId)) {
    particleError('defaultEffectId', '必须引用已声明的粒子 id。');
  }
  return {
    schema: SVG_PARTICLE_SCHEMA,
    ...(ppm !== undefined ? { ppm } : {}),
    ...(defaultEffectId ? { defaultEffectId } : {}),
    textures,
    effects,
  };
}

/** Normalize a material path or file name for lookup across .effect XML and texture bindings. */
export function normalizeParticleMaterialKey(material: string): string {
  return material.trim().replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
}

/** Match a material reference in XML against bindings by exact normalized path or basename. */
export function findParticleTextureBinding(
  textures: readonly SvgParticleTextureBinding[],
  materialRef: string
): SvgParticleTextureBinding | undefined {
  const key = normalizeParticleMaterialKey(materialRef);
  const exact = textures.find((item) => normalizeParticleMaterialKey(item.material) === key);
  if (exact) return exact;
  const base = key.split('/').pop() ?? key;
  return textures.find((item) => {
    const itemBase = normalizeParticleMaterialKey(item.material).split('/').pop();
    return itemBase === base;
  });
}

/** Collect SVG layer IDs marked as particle texture sources that should stay hidden in preview. */
export function collectHiddenParticleSourceLayerIds(
  spec: SvgParticleSpec | undefined
): Set<string> {
  const hidden = new Set<string>();
  if (!spec) return hidden;
  for (const tex of spec.textures) {
    if (tex.hideSourceInPreview === false) continue;
    if (tex.source.kind === 'layer') {
      hidden.add(tex.source.layerId);
    } else {
      for (const frameId of tex.source.frameLayerIds) hidden.add(frameId);
    }
  }
  return hidden;
}

function unescapeXmlEntities(input: string): string {
  return input
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function readTagAttr(tagOpen: string, attr: string): string | undefined {
  const pattern = new RegExp(`\\b${attr}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const match = pattern.exec(tagOpen);
  if (!match) return undefined;
  return unescapeXmlEntities(match[1] ?? match[2] ?? '');
}

/**
 * Backward-compatible extractor for artboards using legacy inline
 * `<g id="urhox_atlas_sources" data-urhox-schema="cascade-v2">`.
 * Works without DOMParser so it can run identically in Node and browsers.
 */
export function extractLegacyCascadeParticleSpec(svgMarkup: string): SvgParticleSpec | undefined {
  if (!svgMarkup || !svgMarkup.includes('data-urhox-schema="cascade-v2"')) return undefined;
  const atlasOpenMatch = /<g\b[^>]*\bid\s*=\s*["']urhox_atlas_sources["'][^>]*>/i.exec(svgMarkup);
  if (!atlasOpenMatch) return undefined;
  const startIndex = atlasOpenMatch.index;
  const atlasOpenTag = atlasOpenMatch[0];
  if (readTagAttr(atlasOpenTag, 'data-urhox-schema') !== 'cascade-v2') return undefined;

  // Locate matching </g> for the atlas container.
  let depth = 0;
  let endIndex = svgMarkup.length;
  const tagRegex = /<\/?g\b[^>]*>/gi;
  tagRegex.lastIndex = startIndex;
  let tagMatch: RegExpExecArray | null;
  while ((tagMatch = tagRegex.exec(svgMarkup)) !== null) {
    const token = tagMatch[0];
    if (token.startsWith('</')) {
      depth--;
      if (depth <= 0) {
        endIndex = tagMatch.index + token.length;
        break;
      }
    } else if (!token.endsWith('/>')) {
      depth++;
    }
  }
  const atlasMarkup = svgMarkup.slice(startIndex, endIndex);
  const rawPpm = Number(readTagAttr(atlasOpenTag, 'data-urhox-ppm') ?? '100');
  const ppm = Number.isFinite(rawPpm) && rawPpm >= 1 && rawPpm <= 2000 ? rawPpm : 100;

  const textures: SvgParticleTextureBinding[] = [];
  const mappingRegex =
    /<(?:g|rect|path|image|use|metadata)\b[^>]*\bdata-urhox-material\s*=\s*(?:"[^"]*"|'[^']*')[^>]*>/gi;
  let mapMatch: RegExpExecArray | null;
  while ((mapMatch = mappingRegex.exec(atlasMarkup)) !== null) {
    const tag = mapMatch[0];
    const material = readTagAttr(tag, 'data-urhox-material')?.trim();
    if (!material) continue;
    const blendAttr = (readTagAttr(tag, 'data-urhox-blend') ?? 'alpha').toLowerCase();
    const blend: SvgParticleBlendMode = blendAttr === 'add' ? 'add' : 'alpha';
    const shader = readTagAttr(tag, 'data-urhox-shader')?.trim();
    const texFrom = readTagAttr(tag, 'data-urhox-tex-from')?.trim();
    const subuvFrames = readTagAttr(tag, 'data-urhox-subuv-frames')
      ?.trim()
      .split(/\s+/)
      .filter(Boolean);
    if (texFrom) {
      textures.push({
        material,
        source: { kind: 'layer', layerId: texFrom, padding: 2 },
        blend,
        ...(shader ? { shader } : {}),
        hideSourceInPreview: true,
      });
    } else if (subuvFrames && subuvFrames.length > 0) {
      const gridTokens = (readTagAttr(tag, 'data-subuv-grid') ?? '')
        .trim()
        .split(/[\s,]+/)
        .map(Number);
      const cell = Number(readTagAttr(tag, 'data-subuv-cell') ?? '128');
      const pivotTokens = (readTagAttr(tag, 'data-subuv-pivot') ?? '0 0')
        .trim()
        .split(/[\s,]+/)
        .map(Number);
      if (
        gridTokens.length === 2 &&
        gridTokens.every((n) => Number.isInteger(n) && n > 0) &&
        gridTokens[0] * gridTokens[1] === subuvFrames.length &&
        Number.isInteger(cell) &&
        cell > 0 &&
        pivotTokens.length === 2 &&
        pivotTokens.every((n) => Number.isFinite(n))
      ) {
        textures.push({
          material,
          source: {
            kind: 'subuv',
            frameLayerIds: subuvFrames,
            grid: [gridTokens[0], gridTokens[1]],
            cell,
            pivot: [pivotTokens[0], pivotTokens[1]],
          },
          blend,
          ...(shader ? { shader } : {}),
          hideSourceInPreview: true,
        });
      }
    }
  }

  const effects: SvgParticleEffectEntry[] = [];
  const effectRegex = /<metadata\b([^>]*)>([\s\S]*?)<\/metadata>/gi;
  let effectMatch: RegExpExecArray | null;
  while ((effectMatch = effectRegex.exec(atlasMarkup)) !== null) {
    const attrs = effectMatch[1];
    const effectRole = readTagAttr('<metadata ' + attrs + '>', 'data-urhox-effect')?.trim();
    if (!effectRole) continue;
    let body = effectMatch[2].trim();
    const cdata = /^<!\[CDATA\[([\s\S]*?)\]\]>$/.exec(body);
    if (cdata) body = cdata[1].trim();
    else if (!body.includes('<ParticleSystem')) body = unescapeXmlEntities(body);
    if (!/<ParticleSystem\b[^>]*\bversion\s*=\s*["']2["']/.test(body)) continue;
    const id =
      effectRole.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || `effect_${effects.length + 1}`;
    const label = readTagAttr('<metadata ' + attrs + '>', 'data-urhox-label')?.trim() || id;
    const fileName = readTagAttr('<metadata ' + attrs + '>', 'data-urhox-file')?.trim();
    const anchorLayer = readTagAttr('<metadata ' + attrs + '>', 'data-urhox-anchor-layer')?.trim();
    effects.push({
      id,
      label,
      ...(fileName && EFFECT_FILENAME_PATTERN.test(fileName) ? { fileName } : {}),
      xml: body,
      mount: anchorLayer
        ? { mode: 'layer-anchor', layerId: anchorLayer, layerOrder: 'front' }
        : { mode: 'center', layerOrder: 'front' },
      trigger: { mode: 'loop' },
    });
  }

  if (effects.length === 0) return undefined;
  try {
    return validateSvgParticleSpec({
      schema: SVG_PARTICLE_SCHEMA,
      ppm,
      defaultEffectId: effects[0].id,
      textures,
      effects,
    });
  } catch {
    return undefined;
  }
}

/** Resolve effective particle spec: explicit spec.particle takes precedence over legacy inline SVG atlas. */
export function resolveEffectiveParticleSpec(
  specParticle: SvgParticleSpec | undefined,
  svgMarkup?: string
): SvgParticleSpec | undefined {
  if (specParticle) return specParticle;
  return svgMarkup ? extractLegacyCascadeParticleSpec(svgMarkup) : undefined;
}
