import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { getMakerEnvironment, type MakerEnvironment } from '../config.js';
import { loadProjectConfig } from '../storage.js';
import { claimUiSaveLock } from '../uiEditor/saveLock.js';
export interface CharacterVoiceRecord {
  id: string;
  name: string;
  aliases: string[];
  persona?: string;
  legacyElevenLabsName?: string;
  voiceRevision: number;
  binding:
    | { kind: 'preset'; speaker: string }
    | { kind: 'registered'; env: MakerEnvironment; projectId: string; fileId: string };
}
interface Registry {
  schemaVersion: 1;
  revision: number;
  primaryRouteByEnv: Partial<Record<MakerEnvironment, 'doubao' | 'legacy'>>;
  characters: Record<string, CharacterVoiceRecord>;
}
const filename = 'doubao-voices.json';
function safe(root: string, ...parts: string[]) {
  if (!path.isAbsolute(root) || fs.lstatSync(root).isSymbolicLink())
    throw new Error('项目路径无效');
  let target = fs.realpathSync(root);
  for (const part of parts) {
    target = path.join(target, part);
    if (fs.lstatSync(target, { throwIfNoEntry: false })?.isSymbolicLink())
      throw new Error('角色文件不允许符号链接');
  }
  return target;
}
function dict(value: unknown) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function label(value: unknown): value is string {
  return typeof value === 'string' && value.trim() === value && !!value && value.length <= 256;
}
function key(value: unknown): value is string {
  return label(value) && /^[a-zA-Z0-9_-]{1,128}$/.test(value) && !(value in Object.prototype);
}
function check(data: Registry) {
  if (
    !data ||
    data.schemaVersion !== 1 ||
    !Number.isSafeInteger(data.revision) ||
    data.revision < 0 ||
    !dict(data.primaryRouteByEnv) ||
    Object.entries(data.primaryRouteByEnv).some(
      ([env, route]) =>
        !['production', 'rnd'].includes(env) || !['legacy', 'doubao'].includes(route)
    ) ||
    !dict(data.characters)
  )
    throw new Error('角色档案格式无效');
  for (const [id, record] of Object.entries(data.characters)) {
    const binding = record?.binding;
    if (
      !key(id) ||
      record?.id !== id ||
      !label(record.name) ||
      !Array.isArray(record.aliases) ||
      !record.aliases.every(label) ||
      !Number.isSafeInteger(record.voiceRevision) ||
      record.voiceRevision < 1 ||
      (record.persona !== undefined && typeof record.persona !== 'string') ||
      (record.legacyElevenLabsName !== undefined && !label(record.legacyElevenLabsName)) ||
      Object.keys(record).some(
        (field) =>
          ![
            'id',
            'name',
            'aliases',
            'persona',
            'legacyElevenLabsName',
            'voiceRevision',
            'binding',
          ].includes(field)
      ) ||
      !binding ||
      !(binding.kind === 'preset'
        ? Object.keys(binding).length === 2 && key(binding.speaker)
        : binding.kind === 'registered' &&
          Object.keys(binding).length === 4 &&
          ['rnd', 'production'].includes(binding.env) &&
          label(binding.projectId) &&
          key(binding.fileId))
    )
      throw new Error('角色绑定无效');
  }
  return data;
}
export function readRegistry(root: string): Registry {
  const file = safe(root, '.project', filename);
  if (!fs.existsSync(file))
    return { schemaVersion: 1, revision: 0, primaryRouteByEnv: {}, characters: {} };
  try {
    return check(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch {
    throw new Error('角色档案损坏，请修复后重试');
  }
}
export function voiceContext(root: string) {
  return {
    env: getMakerEnvironment(undefined, root),
    projectId: loadProjectConfig(root)?.project_id?.trim() || '',
  };
}
export function resolveVoice(
  record: CharacterVoiceRecord,
  context: ReturnType<typeof voiceContext>
) {
  const binding = record.binding;
  if (binding.kind === 'preset') return 'speaker://' + binding.speaker;
  if (binding.env !== context.env || binding.projectId !== context.projectId)
    throw new Error('音色所属环境或项目不匹配，请重新定声');
  return 'file://' + binding.fileId;
}
export function isFileIdReferenced(
  data: Registry,
  context: ReturnType<typeof voiceContext>,
  fileId: string
) {
  return Object.values(data.characters).some(
    ({ binding }) =>
      binding.kind === 'registered' &&
      binding.env === context.env &&
      binding.projectId === context.projectId &&
      binding.fileId === fileId
  );
}
export async function withRegistryLock<Result>(
  root: string,
  run: (data: Registry) => Promise<Result>
) {
  const release = await claimUiSaveLock(
    safe(root, '.project', filename + '.lock'),
    () => new Error('角色档案正在更新')
  );
  try {
    return await run(readRegistry(root));
  } finally {
    await release();
  }
}
export function updateRegistry(
  root: string,
  revision: unknown,
  change: { route: 'legacy' | 'doubao' } | { id: string; record?: CharacterVoiceRecord }
) {
  return withRegistryLock(root, async (data) => {
    if (data.revision !== revision)
      throw Object.assign(new Error('角色版本冲突，请刷新'), { status: 409 });
    const context = voiceContext(root);
    if ('route' in change) data.primaryRouteByEnv[context.env] = change.route;
    else {
      const { id, record } = change;
      if (!key(id)) throw new Error('角色 ID 无效');
      if (!record) delete data.characters[id];
      else {
        const previous = data.characters[id];
        data.characters[id] = {
          ...record,
          id,
          voiceRevision:
            (previous?.voiceRevision || 0) +
            (previous && JSON.stringify(previous.binding) === JSON.stringify(record.binding)
              ? 0
              : 1),
        };
        check(data);
        resolveVoice(data.characters[id], context);
      }
    }
    data.revision++;
    check(data);
    const target = safe(root, '.project', filename);
    const tmp = target + '.' + randomUUID() + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    try {
      fs.renameSync(tmp, target);
    } finally {
      fs.rmSync(tmp, { force: true });
    }
    return data;
  });
}
export function findDoubleTableCollision(data: Registry, name: string) {
  return Object.values(data.characters).find((record) =>
    [record.id, record.name, ...record.aliases, record.legacyElevenLabsName].includes(name.trim())
  );
}
export function listLinesFromSavedCanvases(root: string, characterId: string) {
  const dir = safe(root, '.maker', 'canvases');
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => /^[0-9a-f-]{36}\.json$/i.test(name))
    .flatMap((name) => {
      const doc = JSON.parse(fs.readFileSync(safe(root, '.maker', 'canvases', name), 'utf8'));
      if (doc.id !== name.slice(0, -5) || !Array.isArray(doc.nodes))
        throw new Error('画布数据无效');
      return doc.nodes
        .filter(
          (node: { type: string; audioInfo?: { characterId?: string } }) =>
            node.type === 'audio' && node.audioInfo?.characterId === characterId
        )
        .map(
          (node: {
            id: string;
            title: string;
            audioInfo: { sceneTag?: string; prompt?: string };
          }) => ({
            canvasId: doc.id,
            nodeId: node.id,
            title: node.title,
            sceneTag: node.audioInfo.sceneTag || '',
            text: node.audioInfo.prompt || '',
          })
        );
    });
}
export function queryCharacters(root: string, query = '', withLines = false) {
  const data = readRegistry(root);
  const context = voiceContext(root);
  const term = query.trim();
  const old = safe(root, '.project', 'elevenlabs-voice-mapping.json');
  let legacy: string[] = [];
  if (fs.existsSync(old)) {
    const mapping = JSON.parse(fs.readFileSync(old, 'utf8'));
    if (mapping?.provider !== 'elevenlabs' || !dict(mapping.characters))
      throw new Error('旧音色档案无效');
    legacy = Object.keys(mapping.characters);
  }
  const records = Object.values(data.characters);
  const exact = records.find((record) => record.id === term);
  const matches = exact
    ? [exact]
    : records.filter(
        (record) =>
          !term || [record.name, ...record.aliases, record.legacyElevenLabsName].includes(term)
      );
  const legacyNames = legacy.filter(
    (name) =>
      (!term || name === term) &&
      !exact &&
      !records.some((record) => record.legacyElevenLabsName === name)
  );
  const ambiguous = !!term && matches.length + legacyNames.length > 1;
  const characters = matches.map((record) => {
    if (term && !ambiguous) resolveVoice(record, context);
    return {
      ...record,
      ...(withLines ? { lines: listLinesFromSavedCanvases(root, record.id) } : {}),
    };
  });
  return {
    ...context,
    revision: data.revision,
    primaryRoute: data.primaryRouteByEnv[context.env] || 'legacy',
    status: !term
      ? 'list'
      : ambiguous
        ? 'ambiguous'
        : matches.length
          ? 'ready_doubao'
          : legacyNames.length
            ? 'legacy_elevenlabs_only'
            : 'not_found',
    characters,
    legacyNames,
  };
}
