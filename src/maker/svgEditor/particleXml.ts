import { SvgStoreError } from './model.js';
import { PARTICLE_LIMITS } from './particleContract.js';
import { INVALID_XML_CHAR } from './svgXml.js';

type CascadeValue = number | number[];
type CascadePoint = { inVal: number; outVal: CascadeValue; interpMode?: string };
type UniformCascadePoint =
  | CascadePoint
  | { inVal: number; min: CascadeValue; max: CascadeValue; interpMode?: string };

export type ParsedCascadeDistribution =
  | { type: 'Constant'; constant: CascadeValue }
  | { type: 'Uniform'; min: CascadeValue; max: CascadeValue }
  | { type: 'ConstantCurve'; points: CascadePoint[] }
  | { type: 'UniformCurve'; points: UniformCascadePoint[] };

export interface ParsedCascadeModule {
  type: string;
  enabled?: boolean;
  attributes: Record<string, string | number | boolean | number[]>;
  distributions: Record<string, ParsedCascadeDistribution>;
}

export interface ParsedCascadeEmitter {
  emitterName: string;
  enabled: boolean;
  required: { material: string } & OptionalAttributes<typeof requiredFields>;
  spawn?: {
    rate?: ParsedCascadeDistribution;
    rateScale?: ParsedCascadeDistribution;
    burstScale?: ParsedCascadeDistribution;
    bursts: { count: number; countLow?: number; time: number }[];
  };
  ribbon?: OptionalAttributes<typeof ribbonFields>;
  modules: ParsedCascadeModule[];
}

export interface ParsedCascadeEffect {
  version: 2;
  warmupTime?: number;
  warmupTickRate?: number;
  emitters: ParsedCascadeEmitter[];
}

export interface CascadeXmlDiagnostic {
  code: 'INVALID_PARTICLE_XML';
  severity: 'error';
  message: string;
  path: string;
}

interface Attribute {
  value: string;
  start: number;
  end: number;
}

interface Element {
  name: string;
  path: string;
  attrs: Map<string, Attribute>;
  children: Element[];
}

const numberPattern = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const identifier = /^[A-Za-z_][A-Za-z_0-9]*$/;
const entities = new Map([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
]);

function invalid(path: string, reason: string): never {
  const message = path + '：' + reason;
  const diagnostic: CascadeXmlDiagnostic = {
    code: 'INVALID_PARTICLE_XML',
    severity: 'error',
    message,
    path,
  };
  throw new SvgStoreError(message, 400, diagnostic.code, { diagnostics: [diagnostic] });
}

function decode(value: string, path: string): string {
  return value
    .replace(/\r\n?/g, '\n')
    .replace(/[\t\n]/g, ' ')
    .replace(/&(?:(amp|lt|gt|quot|apos|#\d+|#x[\da-fA-F]+);)?/g, (_, entity?: string) => {
      if (!entity) invalid(path, 'XML 实体无效。');
      if (!entity.startsWith('#')) return entities.get(entity)!;
      const code = entity.startsWith('#x')
        ? Number('0' + entity.slice(1))
        : Number(entity.slice(1));
      if (code > 0x10ffff) invalid(path, 'XML 字符引用超出范围。');
      const character = String.fromCodePoint(code);
      if (INVALID_XML_CHAR.test(character)) invalid(path, 'XML 字符引用无效。');
      return character;
    });
}

/** Read the XML subset used by Cascade, retaining attribute spans for material rewriting. */
function readDocument(xml: string): Element {
  if (
    typeof xml !== 'string' ||
    xml.length > PARTICLE_LIMITS.maxXmlBytes ||
    new TextEncoder().encode(xml).length > PARTICLE_LIMITS.maxXmlBytes ||
    INVALID_XML_CHAR.test(xml)
  ) {
    invalid('ParticleSystem', '粒子 XML 字符或长度无效。');
  }
  let pos = xml.startsWith('\uFEFF') ? 1 : 0;
  const ws = /[\t\n\r ]*/y;
  const open = /<([A-Za-z_][A-Za-z_0-9]*)/y;
  const close = /<\/([A-Za-z_][A-Za-z_0-9]*)[\t\n\r ]*>/y;
  const attr = /([A-Za-z_][A-Za-z_0-9]*)[\t\n\r ]*=[\t\n\r ]*(?:"([^"<]*)"|'([^'<]*)')/y;
  const declaration =
    /<\?xml\s+version\s*=\s*(?:"1\.0"|'1\.0')(?:\s+encoding\s*=\s*(?:"[Uu][Tt][Ff]-8"|'[Uu][Tt][Ff]-8'))?(?:\s+standalone\s*=\s*(?:"(?:yes|no)"|'(?:yes|no)'))?\s*\?>/y;
  const match = (pattern: RegExp) => {
    pattern.lastIndex = pos;
    const result = pattern.exec(xml);
    if (result) pos = pattern.lastIndex;
    return result;
  };
  match(declaration);
  const stack: Element[] = [];
  let root: Element | undefined;
  while (pos < xml.length) {
    match(ws);
    if (pos === xml.length) break;
    const parent = stack.at(-1);
    const location = parent?.path ?? 'ParticleSystem';
    if (xml.startsWith('<!--', pos)) {
      const end = xml.indexOf('--', pos + 4);
      if (end < 0 || xml[end + 2] !== '>') invalid(location, 'XML 注释格式无效。');
      pos = end + 3;
      continue;
    }
    const closed = match(close);
    if (closed) {
      if (closed[1] !== parent?.name) invalid(location, 'XML 标签闭合不匹配。');
      stack.pop();
      continue;
    }
    const opened = match(open);
    if (!opened) invalid(location, '此处需要 XML 元素。仅允许文档开头的 XML 声明与普通注释。');
    const name = opened[1];
    if ((!parent && root) || stack.length >= 16) invalid(location, 'XML 根节点重复或嵌套过深。');
    const element: Element = {
      name,
      path: parent ? location + '/' + name + '[' + (parent.children.length + 1) + ']' : name,
      attrs: new Map(),
      children: [],
    };
    for (;;) {
      const hasSpace = Boolean(match(ws)?.[0].length);
      if (xml.startsWith('/>', pos)) {
        pos += 2;
        break;
      }
      if (xml[pos] === '>') {
        pos += 1;
        stack.push(element);
        break;
      }
      const field = hasSpace && match(attr);
      if (!field) invalid(element.path, 'XML 属性格式无效。');
      if (element.attrs.has(field[1])) invalid(element.path, 'XML 属性重复：' + field[1]);
      const value = field[2] ?? field[3];
      const end = pos - 1;
      element.attrs.set(field[1], {
        value: decode(value, element.path),
        start: end - value.length,
        end,
      });
    }
    if (parent) parent.children.push(element);
    else root = element;
  }
  if (stack.length) invalid(stack.at(-1)!.path, 'XML 标签未闭合。');
  if (root?.name !== 'ParticleSystem') invalid('ParticleSystem', '缺少 ParticleSystem 根节点。');
  return root;
}

type Field = 'text' | 'enum' | 'bool' | 'number' | 'positive' | 'unsigned' | 'integer' | 'vector';
type FieldValue<F extends Field> = F extends 'text' | 'enum'
  ? string
  : F extends 'bool'
    ? boolean
    : F extends 'vector'
      ? number[]
      : number;
type Fields = Readonly<Record<string, Field>>;
type OptionalAttributes<T extends Fields> = { [K in keyof T]?: FieldValue<T[K]> };

function finite(raw: string, path: string): number {
  const value = Number(raw);
  if (!numberPattern.test(raw) || !Number.isFinite(value)) invalid(path, '属性必须为有限数值。');
  return value;
}

function numericValue(raw: string, path: string): CascadeValue {
  const tokens = raw.trim().split(/[\t\n\r ]+/, 9);
  if (tokens.length > 8) invalid(path, '分布值最多支持 8 个数值分量。');
  const values = tokens.map((token) => finite(token, path));
  return values.length === 1 ? values[0] : values;
}

function fieldValue(raw: string, field: Field, path: string): FieldValue<Field> {
  const value = raw.trim();
  if (field === 'text' || field === 'enum') {
    if (!value || (field === 'enum' && !identifier.test(value))) invalid(path, '属性值无效。');
    return value;
  }
  if (field === 'bool') {
    if (value === 'true' || value === '1') return true;
    if (value === 'false' || value === '0') return false;
    invalid(path, '属性必须为布尔值。');
  }
  if (field === 'vector') {
    const vector = numericValue(value, path);
    if (!Array.isArray(vector) || vector.length !== 3) invalid(path, '属性必须为三分量向量。');
    return vector;
  }
  const number = finite(value, path);
  if (
    (field === 'positive' && number <= 0) ||
    (field === 'unsigned' && number < 0) ||
    (field === 'integer' && (!Number.isSafeInteger(number) || number < 0))
  ) {
    invalid(path, '属性数值超出范围。');
  }
  return number;
}

function attrs<T extends Fields>(node: Element, fields: T): OptionalAttributes<T> {
  return Object.fromEntries(
    [...node.attrs].map(([name, attr]) => {
      if (!Object.prototype.hasOwnProperty.call(fields, name))
        invalid(node.path, '未知属性 ' + name + '。');
      return [name, fieldValue(attr.value, fields[name], node.path + '/@' + name)];
    })
  ) as OptionalAttributes<T>;
}

function required<T>(node: Element, name: string, value: T | undefined): T {
  if (value === undefined) invalid(node.path, '缺少属性 ' + name + '。');
  return value;
}

function children(node: Element, names: readonly string[], repeated = false): Map<string, Element> {
  const result = new Map<string, Element>();
  for (const child of node.children) {
    if (!names.includes(child.name)) invalid(child.path, '此处不支持该元素。');
    if (!repeated && result.has(child.name)) invalid(child.path, '元素重复。');
    result.set(child.name, child);
  }
  return result;
}

function dimension(value: CascadeValue): number {
  return Array.isArray(value) ? value.length : 1;
}

function distribution(node: Element): ParsedCascadeDistribution {
  const type = node.attrs.get('type')?.value;
  if (type === 'Constant') {
    const values = attrs(node, { type: 'enum', constant: 'text' });
    children(node, []);
    return { type, constant: numericValue(required(node, 'constant', values.constant), node.path) };
  }
  if (type === 'Uniform') {
    const values = attrs(node, { type: 'enum', min: 'text', max: 'text' });
    children(node, []);
    const min = numericValue(required(node, 'min', values.min), node.path);
    const max = numericValue(required(node, 'max', values.max), node.path);
    if (dimension(min) !== dimension(max)) invalid(node.path, '分布上下界的数值分量必须一致。');
    return { type, min, max };
  }
  if (type !== 'ConstantCurve' && type !== 'UniformCurve')
    invalid(node.path, '缺少或不支持分布类型。');
  attrs(node, { type: 'enum' });
  children(node, ['Point'], true);
  if (!node.children.length) invalid(node.path, '曲线至少需要一个 Point。');
  let previousIn = -Infinity;
  let previousShape: string | undefined;
  const parsePoint = (child: Element, allowRange: boolean): UniformCascadePoint => {
    const point = attrs(child, {
      inVal: 'number',
      outVal: 'text',
      interpMode: 'enum',
      min: 'text',
      max: 'text',
    });
    children(child, []);
    const inVal = required(child, 'inVal', point.inVal);
    const base = { inVal, ...(point.interpMode ? { interpMode: point.interpMode } : {}) };
    let result: UniformCascadePoint;
    if (point.min !== undefined || point.max !== undefined) {
      if (!allowRange) invalid(child.path, 'ConstantCurve 的 Point 只接受 outVal。');
      if (point.outVal !== undefined) invalid(child.path, '曲线区间与 outVal 不能同时声明。');
      const min = numericValue(required(child, 'min', point.min), child.path);
      const max = numericValue(required(child, 'max', point.max), child.path);
      if (dimension(min) !== dimension(max)) invalid(child.path, '曲线上下界的数值分量必须一致。');
      result = { ...base, min, max };
    } else {
      result = {
        ...base,
        outVal: numericValue(required(child, 'outVal', point.outVal), child.path),
      };
    }
    const shape =
      'outVal' in result ? 'values:' + dimension(result.outVal) : 'range:' + dimension(result.min);
    if (previousIn >= inVal || (previousShape && previousShape !== shape)) {
      invalid(child.path, '曲线输入须严格递增且输出格式须一致。');
    }
    previousIn = inVal;
    previousShape = shape;
    return result;
  };
  if (type === 'UniformCurve')
    return { type, points: node.children.map((point) => parsePoint(point, true)) };
  return { type, points: node.children.map((point) => parsePoint(point, false) as CascadePoint) };
}

const requiredFields = {
  useLocalSpace: 'bool',
  screenAlignment: 'enum',
  emitterDuration: 'unsigned',
  emitterLoops: 'integer',
  emitterDelay: 'unsigned',
  emitterDurationLow: 'unsigned',
  emitterDurationUseRange: 'bool',
  durationRecalcEachLoop: 'bool',
  emitterDelayLow: 'unsigned',
  emitterDelayUseRange: 'bool',
  delayFirstLoopOnly: 'bool',
  killOnDeactivate: 'bool',
  killOnCompleted: 'bool',
  useMaxDrawCount: 'bool',
  maxDrawCount: 'integer',
  subImagesHorizontal: 'integer',
  subImagesVertical: 'integer',
  interpolationMethod: 'enum',
  randomImageChanges: 'integer',
  emitterOrigin: 'vector',
  emitterRotation: 'vector',
} as const satisfies Fields;

const ribbonFields = {
  maxParticleInTrailCount: 'integer',
  renderAxis: 'enum',
  distanceTessellationStepSize: 'unsigned',
  maxTessellationBetweenParticles: 'integer',
  tilingDistance: 'unsigned',
  clipSourceSegement: 'bool',
  deadTrailsOnDeactivate: 'bool',
  spawnInitialParticle: 'bool',
} as const satisfies Fields;

const primitiveAttributes = {
  positiveX: 'bool',
  positiveY: 'bool',
  positiveZ: 'bool',
  negativeX: 'bool',
  negativeY: 'bool',
  negativeZ: 'bool',
  surfaceOnly: 'bool',
  velocity: 'bool',
  radialVelocity: 'bool',
  heightAxis: 'enum',
} as const satisfies Fields;
const primitiveDistributions = ['StartLocation', 'VelocityScale'];

const modules = new Map<
  string,
  { fields?: Fields; required?: readonly string[]; optional?: readonly string[] }
>([
  ['Lifetime', { required: ['Lifetime'] }],
  ['Size', { required: ['StartSize'] }],
  [
    'SizeMultiplyLife',
    {
      fields: { multiplyX: 'bool', multiplyY: 'bool', multiplyZ: 'bool' },
      required: ['LifeMultiplier'],
    },
  ],
  ['Location', { required: ['StartLocation'] }],
  [
    'LocationPrimitiveSphere',
    { fields: primitiveAttributes, required: ['StartRadius'], optional: primitiveDistributions },
  ],
  [
    'LocationPrimitiveCylinder',
    {
      fields: primitiveAttributes,
      required: ['StartRadius', 'StartHeight'],
      optional: primitiveDistributions,
    },
  ],
  [
    'LocationPrimitiveBox',
    { fields: primitiveAttributes, required: ['StartExtents'], optional: primitiveDistributions },
  ],
  [
    'Velocity',
    {
      fields: { inWorldSpace: 'bool', applyOwnerScale: 'bool' },
      required: ['StartVelocity'],
      optional: ['StartVelocityRadial'],
    },
  ],
  [
    'VelocityCone',
    {
      fields: { direction: 'vector', inWorldSpace: 'bool', applyOwnerScale: 'bool' },
      required: ['Angle', 'Velocity'],
    },
  ],
  [
    'VelocityOverLifetime',
    {
      fields: { absolute: 'bool', inWorldSpace: 'bool', applyOwnerScale: 'bool' },
      required: ['VelOverLife'],
    },
  ],
  [
    'Acceleration',
    { fields: { alwaysInWorldSpace: 'bool', applyOwnerScale: 'bool' }, required: ['Acceleration'] },
  ],
  [
    'ColorOverLife',
    { fields: { clampAlpha: 'bool' }, optional: ['ColorOverLife', 'AlphaOverLife'] },
  ],
  ['Color', { fields: { clampAlpha: 'bool' }, optional: ['StartColor', 'StartAlpha'] }],
  ['Rotation', { required: ['StartRotation'] }],
  ['RotationRate', { required: ['StartRotationRate'] }],
  ['SubUV', { fields: { useRealTime: 'bool' }, required: ['SubImageIndex'] }],
  [
    'SpawnPerUnit',
    {
      fields: {
        unitScalar: 'positive',
        movementTolerance: 'unsigned',
        maxFrameDistance: 'unsigned',
        ignoreSpawnRateWhenMoving: 'bool',
        processSpawnRate: 'bool',
        processBurstList: 'bool',
        ignoreMovementAlongX: 'bool',
        ignoreMovementAlongY: 'bool',
        ignoreMovementAlongZ: 'bool',
      },
      optional: ['SpawnPerUnit'],
    },
  ],
]);

function parseModule(node: Element): ParsedCascadeModule {
  const type = node.attrs.get('type')?.value;
  if (!type) invalid(node.path, '缺少模块类型。');
  const schema = modules.get(type);
  if (!schema) invalid(node.path, '不支持模块类型 ' + type + '。');
  const {
    enabled,
    type: validatedType,
    ...attributes
  } = attrs(node, { ...schema.fields, enabled: 'bool', type: 'enum' });
  const distributions = children(node, [...(schema.required ?? []), ...(schema.optional ?? [])]);
  for (const name of schema.required ?? []) {
    if (!distributions.has(name)) invalid(node.path, '缺少分布 ' + name + '。');
  }
  if (type === 'ColorOverLife' && !distributions.size) invalid(node.path, '缺少颜色或透明度分布。');
  return {
    type: validatedType!,
    enabled,
    attributes,
    distributions: Object.fromEntries(
      [...distributions].map(([name, item]) => [name, distribution(item)])
    ),
  };
}

function parseSpawn(node: Element): NonNullable<ParsedCascadeEmitter['spawn']> {
  attrs(node, {});
  const parts = children(node, ['Rate', 'RateScale', 'BurstScale', 'BurstList']);
  const pick = (name: string) => {
    const part = parts.get(name);
    return part && distribution(part);
  };
  const bursts = parts.get('BurstList');
  if (bursts) {
    attrs(bursts, {});
    children(bursts, ['Burst'], true);
  }
  return {
    rate: pick('Rate'),
    rateScale: pick('RateScale'),
    burstScale: pick('BurstScale'),
    bursts:
      bursts?.children.map((burst) => {
        children(burst, []);
        const fields = attrs(burst, { count: 'integer', countLow: 'integer', time: 'unsigned' });
        const count = required(burst, 'count', fields.count);
        if (fields.countLow !== undefined && fields.countLow > count)
          invalid(burst.path, 'countLow 须小于或等于 count。');
        return { count, countLow: fields.countLow, time: required(burst, 'time', fields.time) };
      }) ?? [],
  };
}

function parseDocument(xml: string) {
  const root = readDocument(xml);
  const { version, ...warmup } = attrs(root, {
    version: 'text',
    warmupTime: 'unsigned',
    warmupTickRate: 'positive',
  });
  if (version !== '2') invalid(root.path, 'ParticleSystem 的 version 必须为 2。');
  children(root, ['Emitter'], true);
  if (!root.children.length) invalid(root.path, '缺少 Emitter。');
  const materials: Attribute[] = [];
  const emitters = root.children.map((node): ParsedCascadeEmitter => {
    const { emitterName, enabled = true } = attrs(node, { emitterName: 'text', enabled: 'bool' });
    const name = required(node, 'emitterName', emitterName);
    const parts = children(node, ['Required', 'Spawn', 'TypeDataRibbon', 'Modules']);
    const requiredNode = parts.get('Required');
    if (!requiredNode) invalid(node.path, '缺少 Required 元素。');
    children(requiredNode, []);
    const { material, ...fields } = attrs(requiredNode, { ...requiredFields, material: 'text' });
    const materialRef = required(requiredNode, 'material', material);
    materials.push(requiredNode.attrs.get('material')!);
    const spawn = parts.get('Spawn');
    const ribbon = parts.get('TypeDataRibbon');
    const list = parts.get('Modules');
    if (ribbon) children(ribbon, []);
    if (list) {
      attrs(list, {});
      children(list, ['Module'], true);
    }
    return {
      emitterName: name,
      enabled,
      required: { material: materialRef, ...fields },
      ...(spawn ? { spawn: parseSpawn(spawn) } : {}),
      ...(ribbon ? { ribbon: attrs(ribbon, ribbonFields) } : {}),
      modules: list?.children.map(parseModule) ?? [],
    };
  });
  const effect: ParsedCascadeEffect = { version: 2, ...warmup, emitters };
  return { effect, materials };
}

export function parseCascadeEffectXml(xml: string): ParsedCascadeEffect {
  return parseDocument(xml).effect;
}

export function validateCascadeEffectXml(xml: string): {
  ok: boolean;
  diagnostics: CascadeXmlDiagnostic[];
  effect?: ParsedCascadeEffect;
} {
  try {
    return { ok: true, diagnostics: [], effect: parseCascadeEffectXml(xml) };
  } catch (error) {
    if (!(error instanceof SvgStoreError) || error.code !== 'INVALID_PARTICLE_XML') throw error;
    return {
      ok: false,
      diagnostics: (error.details as { diagnostics: CascadeXmlDiagnostic[] }).diagnostics,
    };
  }
}

export function rewriteCascadeEffectMaterialPaths(
  xml: string,
  resolveMaterial: (materialRef: string) => string
): string {
  const { materials } = parseDocument(xml);
  const parts: string[] = [];
  let cursor = 0;
  for (const { start, end, value } of materials) {
    const replacement = resolveMaterial(value.trim());
    if (
      typeof replacement !== 'string' ||
      !replacement.trim() ||
      INVALID_XML_CHAR.test(replacement)
    ) {
      invalid('ParticleSystem/Emitter/Required/@material', '重写后的材质路径无效。');
    }
    parts.push(
      xml.slice(cursor, start),
      replacement
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;')
        .replace(/\t/g, '&#9;')
        .replace(/\n/g, '&#10;')
        .replace(/\r/g, '&#13;')
    );
    cursor = end;
  }
  parts.push(xml.slice(cursor));
  return parts.join('');
}
