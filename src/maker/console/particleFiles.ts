import fs from 'node:fs';
import path from 'node:path';
import yauzl from 'yauzl';
import {
  normalizeRelativePath,
  validateEntryName,
  resolveExisting,
  loadReadOnlyPrefixes,
  isReadOnlyAssetPath,
} from './projectAssets.js';
import { ConsoleError } from './types.js';

const allowed = /\.(effect|material|shader|shaderinc|mdl|xml|png|jpe?g|webp|dds|ktx|tga)$/i;
const maxBytes = 64 * 1024 * 1024;
export interface ParticleBundle {
  entry: string;
  files: Map<string, Buffer>;
  duration: number;
}

function validFile(name: string) {
  try {
    return (
      allowed.test(name) &&
      normalizeRelativePath(name)
        .split('/')
        .every(
          (part) =>
            !part.startsWith('.') &&
            validateEntryName(part) === part &&
            !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part)
        )
    );
  } catch (error) {
    if (error instanceof ConsoleError) return false;
    throw error;
  }
}

export async function unpackParticle(
  bytes: Buffer,
  entry: string,
  duration: number
): Promise<ParticleBundle> {
  const files = new Map<string, Buffer>();
  const names = new Set<string>();
  const zip = await yauzl.fromBufferPromise(bytes, {
    lazyEntries: true,
    strictFileNames: true,
    validateEntrySizes: true,
  });
  let total = 0;
  try {
    for await (const item of zip.eachEntry()) {
      const name = item.fileName;
      if (name.endsWith('/')) continue;
      const mode = (item.externalFileAttributes >>> 16) & 0xf000;
      const key = name.normalize().toLowerCase();
      if (
        !validFile(name) ||
        names.has(key) ||
        (mode && mode !== 0x8000) ||
        item.generalPurposeBitFlag & 1
      )
        throw new ConsoleError('粒子包包含非法文件、重复路径或链接。');
      names.add(key);
      total += item.uncompressedSize;
      if (files.size >= 500 || total > maxBytes || item.uncompressedSize > 50 * 1024 * 1024)
        throw new ConsoleError('粒子资源数量或大小超限。');
      const chunks: Buffer[] = [];
      for await (const chunk of await zip.openReadStreamPromise(item)) chunks.push(chunk);
      files.set(name, Buffer.concat(chunks));
    }
  } finally {
    zip.close();
  }
  if (!/\.effect$/i.test(entry) || !files.has(entry))
    throw new ConsoleError('粒子包缺少入口文件。');
  return { entry, files, duration };
}

const xmlEntities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

// One pass keeps literal entity-like filenames such as "&amp;" intact.
function decodeXmlReference(value: string): string {
  return value.replace(/&(amp|lt|gt|quot|apos|#[0-9]+|#x[0-9a-fA-F]+);/g, (entity, key: string) => {
    if (key[0] !== '#') return xmlEntities[key];
    const code = key[1] === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1));
    return code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
      ? String.fromCodePoint(code)
      : entity;
  });
}

// Keep preview dependency discovery and import path rewriting on the same UrhoX reference rules.
function mapReferences(name: string, data: Buffer, map: (ref: string) => string): Buffer {
  if (/\.shader(inc)?$/i.test(name)) {
    return Buffer.from(
      data
        .toString()
        .replace(
          /\/\*[\s\S]*?\*\/|\/\/[^\n]*|(#\s*include\s*")([^"\r\n]+)"/g,
          (full, prefix, ref) => (prefix ? prefix + map(ref) + '"' : full)
        )
    );
  }
  if (!/\.(effect|material)$/i.test(name)) return data;
  return Buffer.from(
    data.toString().replace(/<!--[\s\S]*?-->|<([\w:-]+)\b[^>]*>/g, (full, tag) => {
      if (!tag) return full;
      return full.replace(
        /(\s)(material|mesh|ref|name|surface|texture)(\s*=\s*)(["'])(.*?)\4/g,
        (attr, space, key, eq, quote, ref) => {
          if (
            key !== 'surface' &&
            ![
              'Required.material',
              'TypeDataMesh.mesh',
              'Material.ref',
              'surfaceshader.name',
              'surfacetexture.texture',
              'texture.name',
            ].includes(tag + '.' + key)
          )
            return attr;
          const decoded = decodeXmlReference(ref);
          const mapped = map(decoded);
          if (mapped === decoded) return attr;
          const escaped = mapped
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&apos;');
          return space + key + eq + quote + escaped + quote;
        }
      );
    })
  );
}

export function checkParticleSlug(slug: unknown): asserts slug is string {
  if (
    typeof slug !== 'string' ||
    !/^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/.test(slug) ||
    /^(con|prn|aux|nul|com\d|lpt\d)$/.test(slug)
  )
    throw new ConsoleError('目录名限 1–64 位小写字母、数字和中间的短横线，请避开系统保留名。');
}

export function importParticle(root: string, slug: string, bundle: ParticleBundle) {
  checkParticleSlug(slug);
  const readOnly = loadReadOnlyPrefixes(root);
  for (const name of bundle.files.keys()) {
    if (isReadOnlyAssetPath('assets/particle/' + slug + '/' + name, readOnly))
      throw new ConsoleError('目标路径为只读，无法导入。', 403);
  }
  for (const parent of ['assets', 'assets/particle']) {
    const dir = path.join(root, parent);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir);
    resolveExisting(root, parent);
  }
  const prefix = 'particle/' + slug + '/';
  const parent = path.join(root, 'assets/particle');
  const dest = path.join(parent, slug);
  const staging = fs.mkdtempSync(path.join(parent, '.import-'));
  try {
    for (const [name, data] of bundle.files) {
      if (!validFile(name)) throw new ConsoleError('粒子文件路径无效。');
      const file = path.join(staging, name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const output = mapReferences(name, data, (ref) => {
        const normalized = path.posix.normalize(ref);
        if (
          /\.shader(inc)?$/i.test(name) &&
          (name.includes('/') || ref.startsWith('./')) &&
          bundle.files.has(path.posix.join(path.posix.dirname(name), ref))
        )
          return ref;
        return bundle.files.has(normalized) ? prefix + normalized : ref;
      });
      fs.writeFileSync(file, output, { flag: 'wx' });
    }
    if (fs.lstatSync(dest, { throwIfNoEntry: false }) || fs.existsSync(dest + '.meta'))
      throw new ConsoleError('该目录已存在，请修改目录名后再导入。', 409);
    fs.renameSync(staging, dest);
  } catch (error) {
    fs.rmSync(staging, { recursive: true, force: true });
    throw error;
  }
  return { path: 'assets/' + prefix + bundle.entry, count: bundle.files.size };
}

export function listProjectParticles(root: string) {
  const effects: string[] = [];
  const dirs = ['assets'];
  let truncated = false;
  root = fs.realpathSync.native(root);
  if (!fs.lstatSync(path.join(root, 'assets'), { throwIfNoEntry: false })?.isDirectory())
    return { effects, truncated };
  for (let i = 0; i < dirs.length; i++) {
    const dir = dirs[i];
    const entries = fs.readdirSync(resolveExisting(root, dir), { withFileTypes: true });
    if (entries.length > 2000) truncated = true;
    for (const child of entries.slice(0, 2000)) {
      if (child.name.startsWith('.') || child.isSymbolicLink()) continue;
      const rel = dir + '/' + child.name;
      if (child.isDirectory()) {
        if (dirs.length < 200 && dir.split('/').length <= 8) dirs.push(rel);
        else truncated = true;
      } else if (child.isFile() && /\.effect$/i.test(child.name)) {
        effects.push(rel);
        if (effects.length >= 500) return { effects, truncated: true };
      }
    }
  }
  return { effects, truncated };
}

export function projectParticleBundle(root: string, raw: string): ParticleBundle {
  root = fs.realpathSync.native(root);
  const rel = normalizeRelativePath(raw);
  if (!rel.startsWith('assets/') || !/\.effect$/i.test(rel))
    throw new ConsoleError('请选择 assets 下的 .effect 文件。');
  const entry = rel.slice('assets/'.length);
  const files = new Map<string, Buffer>();
  let total = 0;
  // Resolve dependencies component by component. Use the disk spelling in MEMFS and
  // in the rewritten reference, even on a case-insensitive project filesystem.
  const directories = new Map<string, Map<string, string | null>>();
  function dependency(candidate: string) {
    let dir = 'assets';
    for (const part of candidate.split('/')) {
      let entries = directories.get(dir);
      if (!entries) {
        const base = resolveExisting(root, dir);
        if (!fs.statSync(base).isDirectory()) return;
        entries = new Map();
        for (const item of fs.readdirSync(base, { withFileTypes: true })) {
          const key = item.name.toLowerCase();
          entries.set(key, entries.has(key) || item.isSymbolicLink() ? null : item.name);
        }
        directories.set(dir, entries);
      }
      const actual = entries.get(part.toLowerCase());
      if (!actual) return;
      dir += '/' + actual;
    }
    return dir.slice('assets/'.length);
  }
  function add(candidate: string, required = false): string | undefined {
    if (!validFile(candidate)) return;
    const name = required ? candidate : dependency(candidate);
    if (!name) return;
    if (files.has(name)) return name;
    const file = resolveExisting(root, 'assets/' + name);
    const stat = fs.statSync(file);
    if (!stat.isFile()) return;
    total += stat.size;
    if (files.size >= 256 || total > maxBytes || stat.size > 16 * 1024 * 1024)
      throw new ConsoleError('项目粒子预览资源超限。');
    files.set(name, fs.readFileSync(file));
    if (/\.(png|jpe?g|webp|dds|ktx|tga)$/i.test(name)) add(name.replace(/\.[^.]+$/, '.xml'));
    return name;
  }
  if (!add(entry, true)) throw new ConsoleError('找不到粒子文件，请刷新项目列表。', 404);
  for (const [name, data] of files) {
    files.set(
      name,
      mapReferences(name, data, (ref) => {
        const resource = ref.replace(/\\/g, '/');
        if (resource.startsWith('/') || resource.includes(':')) return ref;
        const dir = path.posix.dirname(name);
        const absolute = path.posix.normalize(resource);
        const sibling = path.posix.join(dir, resource);
        if (/\.shader(inc)?$/i.test(name)) {
          const include = add(sibling);
          return include ? path.posix.relative(dir, include) : add(absolute) || ref;
        }
        return add(absolute) || add(sibling) || ref;
      })
    );
  }
  return { entry, files, duration: 0 };
}
