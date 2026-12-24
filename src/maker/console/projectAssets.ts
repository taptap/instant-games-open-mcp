import { execFile } from 'node:child_process';
import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import { readImageDimensions } from '../canvas/imageDimensions.js';
import { DEV_KIT_MANAGED_ENTRY_CANDIDATES } from '../cli/devKit.js';
import { ConsoleError } from './types.js';

export type ProjectAssetKind = 'folder' | 'image' | 'code' | 'model' | 'audio' | 'video' | 'other';

export interface ProjectAssetEntry {
  name: string;
  path: string;
  isDir: boolean;
  kind: ProjectAssetKind;
  ext: string;
  size: number;
  mtimeMs: number;
  hasMeta: boolean;
  readonly: boolean;
  hasChildren?: boolean;
  previewable: boolean;
  width?: number;
  height?: number;
}

export interface ProjectAssetListResult {
  dir: string;
  dirReadOnly: boolean;
  total: number;
  offset: number;
  limit: number;
  hasMore: boolean;
  truncated?: boolean;
  sortFallback?: boolean;
  items: ProjectAssetEntry[];
}

export interface ProjectAssetTextResult {
  path: string;
  size: number;
  mtimeMs: number;
  ext: string;
  readonly: boolean;
  binary: boolean;
  content: string;
  truncated: boolean;
  previewBytes: number;
  lineCount: number;
}

const MAX_LIST_LIMIT = 200;
const DEFAULT_LIST_LIMIT = 100;
const MAX_DIR_SCAN_ENTRIES = 10_000;
const MAX_SORT_STAT_ENTRIES = 2_000;
const MAX_BATCH_PATHS = 200;
const MAX_IMAGE_BYTES = 16 * 1024 * 1024;
const MAX_IMAGE_PIXELS = 16_777_216;
const MAX_VECTOR_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_TEXT_PREVIEW_BYTES = 256 * 1024;
const MAX_MODEL_FILES = 121;
const MAX_MODEL_VISITED = 256;
const MAX_MODEL_TOTAL_BYTES = 128 * 1024 * 1024;
const MAX_MODEL_TEXT_BYTES = 1024 * 1024;

const IMAGE_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.avif': 'image/avif',
};

const RASTER_HEADER_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);

const AUDIO_MIME: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.flac': 'audio/flac',
  '.aac': 'audio/aac',
};

const VIDEO_MIME: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.m4v': 'video/mp4',
};

const EXTRA_IMAGE_EXTS = new Set(['.tga', '.ktx', '.dds', '.psd']);
const MODEL_EXTS = new Set(['.mdl', '.glb', '.gltf', '.obj', '.fbx']);
const CODE_EXTS = new Set([
  '.lua',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.xml',
  '.prefab',
  '.yaml',
  '.yml',
  '.md',
  '.txt',
  '.css',
  '.html',
  '.htm',
  '.ini',
  '.toml',
  '.sh',
  '.py',
  '.shader',
  '.glsl',
  '.hlsl',
  '.meta',
  '.csv',
  '.log',
  '.gitignore',
  '.editorconfig',
]);

// eslint-disable-next-line no-control-regex
const INVALID_NAME_CHARS = /[<>:"/\\|?*\u0000-\u001f]/;

export function classifyAssetKind(name: string, isDir: boolean): ProjectAssetKind {
  if (isDir) return 'folder';
  const lower = name.toLowerCase();
  const ext = path.posix.extname(lower);
  if (ext in IMAGE_MIME || EXTRA_IMAGE_EXTS.has(ext)) return 'image';
  if (ext in AUDIO_MIME) return 'audio';
  if (ext in VIDEO_MIME) return 'video';
  if (MODEL_EXTS.has(ext)) return 'model';
  if (CODE_EXTS.has(ext) || lower === 'makefile' || lower === 'license' || lower === 'readme')
    return 'code';
  return 'other';
}

export function normalizeRelativePath(raw: unknown, allowEmpty = false): string {
  if (typeof raw !== 'string') throw new ConsoleError('路径参数无效。', 400);
  if (raw === '') {
    if (allowEmpty) return '';
    throw new ConsoleError('路径不能为空。', 400);
  }
  if (raw.includes('\\') || raw.includes('\0') || raw.startsWith('/') || raw.endsWith('/')) {
    throw new ConsoleError('路径格式无效。', 400);
  }
  const parts = raw.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..')) {
    throw new ConsoleError('路径包含非法片段。', 400);
  }
  return parts.join('/');
}

export function validateEntryName(raw: unknown): string {
  if (typeof raw !== 'string') throw new ConsoleError('名称无效。', 400);
  const name = raw.trim();
  if (
    !name ||
    name === '.' ||
    name === '..' ||
    name.length > 255 ||
    INVALID_NAME_CHARS.test(name) ||
    name.endsWith('.')
  ) {
    throw new ConsoleError('名称包含不支持的字符或格式无效。', 400);
  }
  return name;
}

const FALLBACK_DEV_KIT_ENTRIES = [
  '.claude',
  '.cli',
  '.codex',
  '.cursor',
  '.emmylua',
  '.gemini',
  '.installer',
  'AGENTS.md',
  'CLAUDE.md',
  'engine-docs',
  'examples',
  'schemas',
  'skills',
  'templates',
  'tools',
  'urhox-libs',
];

const EXTRA_READONLY_TOP_LEVEL = [
  '.agents',
  '.build',
  '.DS_Store',
  '.framecrate',
  '.gitignore',
  '.maker',
  '.maker-mcp',
  '.maker-preview',
  '.opencode',
  '.sce',
  '.tmp',
  '.vscode',
  '.workbuddy',
  'dist',
  'logs',
  'lua-tools',
  'node_modules',
];

const MAX_GITIGNORE_BYTES = 64 * 1024;

export function isBlockedSystemPath(rel: string): boolean {
  return (
    rel === '.git' || rel.startsWith('.git/') || rel === '.project' || rel.startsWith('.project/')
  );
}

export function isProtectedAssetPath(rel: string): boolean {
  return rel === '' || isBlockedSystemPath(rel);
}

export function loadReadOnlyPrefixes(rootReal: string): Set<string> {
  const devKitEntries = Array.isArray(DEV_KIT_MANAGED_ENTRY_CANDIDATES)
    ? DEV_KIT_MANAGED_ENTRY_CANDIDATES
    : FALLBACK_DEV_KIT_ENTRIES;
  const prefixes = new Set<string>(
    [...devKitEntries, ...EXTRA_READONLY_TOP_LEVEL].map((entry) => entry.toLowerCase())
  );
  const gitignorePath = path.join(rootReal, '.gitignore');
  try {
    const lstat = fs.lstatSync(gitignorePath);
    if (!lstat.isSymbolicLink() && lstat.isFile() && lstat.size <= MAX_GITIGNORE_BYTES) {
      const content = fs.readFileSync(gitignorePath, 'utf8');
      for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#') || line.startsWith('!')) continue;
        if (/[*?[\]\\]/.test(line)) continue;
        const normalized = line.replace(/^\/+/, '').replace(/\/+$/, '');
        if (
          !normalized ||
          normalized.split('/').some((part) => !part || part === '.' || part === '..')
        )
          continue;
        prefixes.add(normalized.toLowerCase());
      }
    }
  } catch {
    // Missing or unreadable .gitignore falls back to static dev-kit / local-only rules.
  }
  return prefixes;
}

export function isReadOnlyAssetPath(rel: string, prefixes: ReadonlySet<string>): boolean {
  if (!rel) return false;
  if (isBlockedSystemPath(rel)) return true;
  const parts = rel.toLowerCase().split('/');
  if (prefixes.has(parts[0])) return true;
  let acc = parts[0];
  for (let i = 1; i < parts.length; i++) {
    acc += '/' + parts[i];
    if (prefixes.has(acc)) return true;
  }
  return false;
}

function containsReadOnlyDescendant(dirRel: string, prefixes: ReadonlySet<string>): boolean {
  const folderPrefix = dirRel.toLowerCase() + '/';
  for (const prefix of prefixes) {
    if (prefix.startsWith(folderPrefix)) return true;
  }
  return false;
}

function isSameFsEntry(a: string, b: string): boolean {
  try {
    const sa = fs.lstatSync(a, { bigint: true });
    const sb = fs.lstatSync(b, { bigint: true });
    return sa.dev === sb.dev && sa.ino === sb.ino;
  } catch {
    return false;
  }
}

function realRoot(root: string): string {
  try {
    return fs.realpathSync.native(root);
  } catch {
    throw new ConsoleError('项目目录不可用。', 404);
  }
}

export function resolveExisting(rootReal: string, rel: string): string {
  const abs = rel ? path.join(rootReal, ...rel.split('/')) : rootReal;
  let resolved: string;
  try {
    resolved = fs.realpathSync.native(abs);
  } catch {
    throw new ConsoleError('目标路径不存在。', 404);
  }
  if (resolved !== abs) {
    throw new ConsoleError('不支持访问符号链接或项目目录外路径。', 403);
  }
  if (resolved !== rootReal && !resolved.startsWith(rootReal + path.sep)) {
    throw new ConsoleError('路径超出项目目录范围。', 403);
  }
  return abs;
}

function isRegularExistingNonSymlink(abs: string, rootReal: string): boolean {
  try {
    const lstat = fs.lstatSync(abs);
    if (lstat.isSymbolicLink() || !lstat.isFile()) return false;
    const resolved = fs.realpathSync.native(abs);
    return resolved === abs && resolved.startsWith(rootReal + path.sep);
  } catch {
    return false;
  }
}

function pathExists(abs: string): boolean {
  try {
    fs.lstatSync(abs);
    return true;
  } catch {
    return false;
  }
}

function peekFolderHasChildren(
  absDir: string,
  dirRel: string,
  readOnlyPrefixes: ReadonlySet<string>,
  showMeta: boolean,
  showHidden: boolean,
  showReadOnly: boolean,
  dirsOnly: boolean
): boolean {
  let handle: fs.Dir | undefined;
  const dirReadOnly = isReadOnlyAssetPath(dirRel, readOnlyPrefixes);
  try {
    handle = fs.opendirSync(absDir);
    let dirent: fs.Dirent | null;
    while ((dirent = handle.readSync()) !== null) {
      if (dirent.isSymbolicLink()) continue;
      const childRel = dirRel ? dirRel + '/' + dirent.name : dirent.name;
      if (isBlockedSystemPath(childRel)) continue;
      if (!showHidden && dirent.name.startsWith('.')) continue;
      if (!showReadOnly && !dirReadOnly && isReadOnlyAssetPath(childRel, readOnlyPrefixes))
        continue;
      if (dirsOnly && !dirent.isDirectory()) continue;
      if (!showMeta && !dirent.isDirectory() && dirent.name.toLowerCase().endsWith('.meta'))
        continue;
      return true;
    }
    return false;
  } catch {
    return false;
  } finally {
    try {
      handle?.closeSync();
    } catch {
      // Ignore close failure on read-only peek.
    }
  }
}

function inspectEntry(
  absDir: string,
  dirRel: string,
  dirent: fs.Dirent,
  metaNames: Set<string>,
  readOnlyPrefixes: ReadonlySet<string>,
  showMeta: boolean,
  showHidden: boolean,
  showReadOnly: boolean,
  dirsOnly: boolean,
  preStat?: fs.Stats
): ProjectAssetEntry {
  const name = dirent.name;
  const isDir = dirent.isDirectory();
  const rel = dirRel ? dirRel + '/' + name : name;
  const abs = path.join(absDir, name);
  const ext = isDir ? '' : path.posix.extname(name).toLowerCase();
  const kind = classifyAssetKind(name, isDir);
  let size = 0;
  let mtimeMs = 0;
  try {
    const stat = preStat ?? fs.statSync(abs);
    size = isDir ? 0 : stat.size;
    mtimeMs = Math.trunc(stat.mtimeMs);
  } catch {
    // Keep zero metadata if file disappeared during directory read.
  }

  let width: number | undefined;
  let height: number | undefined;
  let previewable = false;

  if (!isDir) {
    if (ext in IMAGE_MIME) {
      if (RASTER_HEADER_EXTS.has(ext)) {
        if (size > 0 && size <= MAX_IMAGE_BYTES) {
          try {
            const dims = readImageDimensions(abs);
            if (dims && dims.width > 0 && dims.height > 0) {
              width = dims.width;
              height = dims.height;
              previewable = width * height <= MAX_IMAGE_PIXELS;
            }
          } catch {
            previewable = false;
          }
        }
      } else {
        previewable = size > 0 && size <= MAX_VECTOR_IMAGE_BYTES;
      }
    } else if (ext in AUDIO_MIME || ext in VIDEO_MIME || kind === 'code' || ext === '.mdl') {
      previewable = true;
    }
  }

  const entry: ProjectAssetEntry = {
    name,
    path: rel,
    isDir,
    kind,
    ext,
    size,
    mtimeMs,
    hasMeta: !isDir && !name.toLowerCase().endsWith('.meta') && metaNames.has(name + '.meta'),
    readonly: isReadOnlyAssetPath(rel, readOnlyPrefixes),
    previewable,
  };
  if (isDir)
    entry.hasChildren = peekFolderHasChildren(
      abs,
      rel,
      readOnlyPrefixes,
      showMeta,
      showHidden,
      showReadOnly,
      dirsOnly
    );
  if (width !== undefined && height !== undefined) {
    entry.width = width;
    entry.height = height;
  }
  return entry;
}

export function listProjectAssets(root: string, params: URLSearchParams): ProjectAssetListResult {
  const rootReal = realRoot(root);
  const dir = normalizeRelativePath(params.get('dir') ?? '', true);
  if (isBlockedSystemPath(dir)) {
    throw new ConsoleError('不支持浏览受保护的项目系统目录。', 403);
  }
  const absDir = resolveExisting(rootReal, dir);
  if (!fs.statSync(absDir).isDirectory()) {
    throw new ConsoleError('目标路径不是目录。', 400);
  }

  const rawOffset = Number(params.get('offset') ?? '0');
  const rawLimit = Number(params.get('limit') ?? String(DEFAULT_LIST_LIMIT));
  const offset = Number.isSafeInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0;
  const limit =
    Number.isSafeInteger(rawLimit) && rawLimit >= 1
      ? Math.min(rawLimit, MAX_LIST_LIMIT)
      : DEFAULT_LIST_LIMIT;
  const query = (params.get('q') ?? '').trim().toLowerCase();
  const kindFilter = (params.get('kind') ?? 'all').trim().toLowerCase();
  const requestedSort = (params.get('sort') ?? 'name').trim().toLowerCase();
  const order = (params.get('order') ?? 'asc').trim().toLowerCase() === 'desc' ? -1 : 1;
  const showMeta = params.get('showMeta') === '1';
  const showHidden = params.get('showHidden') === '1';
  const showReadOnly = params.get('showReadOnly') === '1';
  const dirsOnly = params.get('dirsOnly') === '1';
  const readOnlyPrefixes = loadReadOnlyPrefixes(rootReal);
  const dirReadOnly = isReadOnlyAssetPath(dir, readOnlyPrefixes);

  const dirents: fs.Dirent[] = [];
  let truncated = false;
  const handle = fs.opendirSync(absDir);
  try {
    let next: fs.Dirent | null;
    while ((next = handle.readSync()) !== null) {
      if (dirents.length >= MAX_DIR_SCAN_ENTRIES) {
        truncated = true;
        break;
      }
      dirents.push(next);
    }
  } finally {
    handle.closeSync();
  }

  const metaNames = new Set<string>();
  for (const dirent of dirents) {
    if (
      !dirent.isDirectory() &&
      !dirent.isSymbolicLink() &&
      dirent.name.toLowerCase().endsWith('.meta')
    ) {
      metaNames.add(dirent.name);
    }
  }

  const candidates: Array<{ dirent: fs.Dirent; kind: ProjectAssetKind; stat?: fs.Stats }> = [];
  for (const dirent of dirents) {
    if (dirent.isSymbolicLink()) continue;
    const childRel = dir ? dir + '/' + dirent.name : dirent.name;
    if (isBlockedSystemPath(childRel)) continue;
    if (!showHidden && dirent.name.startsWith('.')) continue;
    if (!showReadOnly && !dirReadOnly && isReadOnlyAssetPath(childRel, readOnlyPrefixes)) continue;
    const isDir = dirent.isDirectory();
    if (dirsOnly && !isDir) continue;
    if (!showMeta && !isDir && dirent.name.toLowerCase().endsWith('.meta')) continue;
    const kind = classifyAssetKind(dirent.name, isDir);
    if (kindFilter !== 'all' && kindFilter !== '' && kind !== kindFilter) continue;
    if (query && !dirent.name.toLowerCase().includes(query)) continue;
    candidates.push({ dirent, kind });
  }

  // Cap upfront full-directory stat calls to keep large directories responsive.
  let sort = requestedSort;
  let sortFallback = false;
  if (sort === 'size' || sort === 'mtime') {
    if (candidates.length > MAX_SORT_STAT_ENTRIES) {
      sort = 'name';
      sortFallback = true;
    } else {
      for (const item of candidates) {
        try {
          item.stat = fs.statSync(path.join(absDir, item.dirent.name));
        } catch {
          // Ignore entries removed concurrently.
        }
      }
    }
  }

  const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });
  candidates.sort((left, right) => {
    const leftDir = left.dirent.isDirectory() ? 0 : 1;
    const rightDir = right.dirent.isDirectory() ? 0 : 1;
    if (leftDir !== rightDir) return leftDir - rightDir;
    let cmp = 0;
    if (sort === 'size') {
      const ls = left.dirent.isDirectory() ? 0 : (left.stat?.size ?? 0);
      const rs = right.dirent.isDirectory() ? 0 : (right.stat?.size ?? 0);
      cmp = ls - rs;
    } else if (sort === 'mtime') {
      cmp = (left.stat?.mtimeMs ?? 0) - (right.stat?.mtimeMs ?? 0);
    } else if (sort === 'type') {
      cmp = left.kind.localeCompare(right.kind);
    }
    if (cmp === 0) cmp = collator.compare(left.dirent.name, right.dirent.name);
    return cmp * order;
  });

  const total = candidates.length;
  const page = candidates.slice(offset, offset + limit);
  const items = page.map((item) =>
    inspectEntry(
      absDir,
      dir,
      item.dirent,
      metaNames,
      readOnlyPrefixes,
      showMeta,
      showHidden,
      showReadOnly,
      dirsOnly,
      item.stat
    )
  );

  return {
    dir,
    dirReadOnly,
    total,
    offset,
    limit,
    hasMore: offset + items.length < total,
    ...(truncated ? { truncated: true } : {}),
    ...(sortFallback ? { sortFallback: true } : {}),
    items,
  };
}

export function serveProjectAssetFile(
  root: string,
  rawPath: string | null,
  request: http.IncomingMessage,
  response: http.ServerResponse
): Promise<void> {
  const rootReal = realRoot(root);
  const rel = normalizeRelativePath(rawPath ?? '', false);
  if (isBlockedSystemPath(rel)) {
    throw new ConsoleError('不支持访问受保护的项目系统目录。', 403);
  }
  const abs = resolveExisting(rootReal, rel);
  const stat = fs.statSync(abs);
  if (!stat.isFile()) throw new ConsoleError('目标路径不是文件。', 400);

  const ext = path.posix.extname(rel).toLowerCase();
  const mime = IMAGE_MIME[ext] ?? AUDIO_MIME[ext] ?? VIDEO_MIME[ext];
  if (!mime) throw new ConsoleError('当前文件格式不支持媒体流预览。', 415);

  if (ext in IMAGE_MIME) {
    if (RASTER_HEADER_EXTS.has(ext)) {
      if (stat.size > MAX_IMAGE_BYTES) {
        throw new ConsoleError('此图超过 16 MiB 预览上限，请在本地图片工具中查看。', 413);
      }
      const dims = readImageDimensions(abs);
      if (!dims || dims.width * dims.height > MAX_IMAGE_PIXELS) {
        throw new ConsoleError('此图超过像素预览上限，请在本地图片工具中查看。', 413);
      }
    } else if (stat.size > MAX_VECTOR_IMAGE_BYTES) {
      throw new ConsoleError('此图超过预览上限，请在本地图片工具中查看。', 413);
    }
  }

  const etag = `"${stat.size}-${Math.trunc(stat.mtimeMs)}"`;
  const baseHeaders: Record<string, string | number> = {
    ETag: etag,
    'Cache-Control': 'private, no-cache',
    'X-Content-Type-Options': 'nosniff',
    'Accept-Ranges': 'bytes',
  };
  if (ext === '.svg') {
    baseHeaders['Content-Security-Policy'] = "default-src 'none'; sandbox";
  }

  const rangeHeader = typeof request.headers.range === 'string' ? request.headers.range : '';
  if (!rangeHeader && request.headers['if-none-match'] === etag) {
    response.writeHead(304, baseHeaders);
    response.end();
    return Promise.resolve();
  }

  let start = 0;
  let end = stat.size - 1;
  let statusCode = 200;

  if (rangeHeader && stat.size > 0) {
    const match = rangeHeader.match(/^bytes=(\d*)-(\d*)$/);
    if (!match || (!match[1] && !match[2])) {
      response.writeHead(416, { ...baseHeaders, 'Content-Range': `bytes */${stat.size}` });
      response.end();
      return Promise.resolve();
    }
    if (!match[1]) {
      const suffix = Number(match[2]);
      start = Math.max(stat.size - suffix, 0);
      end = stat.size - 1;
    } else {
      start = Number(match[1]);
      end = match[2] ? Math.min(Number(match[2]), stat.size - 1) : stat.size - 1;
    }
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start > end ||
      start >= stat.size
    ) {
      response.writeHead(416, { ...baseHeaders, 'Content-Range': `bytes */${stat.size}` });
      response.end();
      return Promise.resolve();
    }
    statusCode = 206;
    baseHeaders['Content-Range'] = `bytes ${start}-${end}/${stat.size}`;
  }

  const contentLength = stat.size === 0 ? 0 : end - start + 1;
  response.writeHead(statusCode, {
    ...baseHeaders,
    'Content-Type': mime,
    'Content-Length': contentLength,
  });

  if (contentLength === 0) {
    response.end();
    return Promise.resolve();
  }

  return new Promise<void>((resolve, reject) => {
    const stream = fs.createReadStream(abs, { start, end });
    let settled = false;
    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      request.off('close', onAbort);
      response.off('close', onAbort);
      response.off('finish', onFinish);
      response.off('error', onAbort);
      if (!stream.destroyed) stream.destroy();
      if (err) reject(err);
      else resolve();
    };
    const onAbort = () => finish();
    const onFinish = () => finish();
    request.once('close', onAbort);
    response.once('close', onAbort);
    response.once('finish', onFinish);
    response.once('error', onAbort);
    stream.once('error', (error) => {
      if (!response.headersSent) finish(new ConsoleError('文件读取失败。', 500));
      else {
        response.destroy(error);
        finish();
      }
    });
    stream.pipe(response);
  });
}

export function readProjectAssetText(root: string, rawPath: string | null): ProjectAssetTextResult {
  const rootReal = realRoot(root);
  const rel = normalizeRelativePath(rawPath ?? '', false);
  if (isBlockedSystemPath(rel)) {
    throw new ConsoleError('不支持读取受保护的项目系统目录。', 403);
  }
  const abs = resolveExisting(rootReal, rel);
  const stat = fs.statSync(abs);
  if (!stat.isFile()) throw new ConsoleError('目标路径不是文件。', 400);

  const ext = path.posix.extname(rel).toLowerCase();
  const toRead = Math.min(stat.size, MAX_TEXT_PREVIEW_BYTES);
  const buffer = Buffer.alloc(toRead);
  let bytesRead = 0;
  if (toRead > 0) {
    const fd = fs.openSync(abs, 'r');
    try {
      bytesRead = fs.readSync(fd, buffer, 0, toRead, 0);
    } finally {
      fs.closeSync(fd);
    }
  }
  const readonly = isReadOnlyAssetPath(rel, loadReadOnlyPrefixes(rootReal));
  const slice = buffer.subarray(0, bytesRead);
  if (slice.includes(0)) {
    return {
      path: rel,
      size: stat.size,
      mtimeMs: Math.trunc(stat.mtimeMs),
      ext,
      readonly,
      binary: true,
      content: '',
      truncated: false,
      previewBytes: 0,
      lineCount: 0,
    };
  }
  const content = slice.toString('utf8');
  const lineCount = content.length === 0 ? 0 : content.split('\n').length;
  return {
    path: rel,
    size: stat.size,
    mtimeMs: Math.trunc(stat.mtimeMs),
    ext,
    readonly,
    binary: false,
    content,
    truncated: stat.size > bytesRead,
    previewBytes: bytesRead,
    lineCount,
  };
}

export function getProjectModelPreview(root: string, rawPath: string | null) {
  const rootReal = realRoot(root);
  const rel = normalizeRelativePath(rawPath ?? '', false);
  if (isBlockedSystemPath(rel)) {
    throw new ConsoleError('不支持预览受保护的项目系统目录。', 403);
  }
  if (!rel.toLowerCase().endsWith('.mdl')) {
    throw new ConsoleError('仅支持预览 UrhoX .mdl 模型文件。', 400);
  }
  const abs = resolveExisting(rootReal, rel);
  if (!fs.statSync(abs).isFile()) throw new ConsoleError('目标路径不是文件。', 400);

  const dirRel = path.posix.dirname(rel) === '.' ? '' : path.posix.dirname(rel);
  const files: Array<{ path: string; size: number }> = [];
  let total = 0;
  let visited = 0;

  const visit = (currentRel: string) => {
    if (++visited > MAX_MODEL_VISITED) {
      throw new ConsoleError('模型所在目录文件过多，请单独整理后再预览。', 413);
    }
    const currentAbs = resolveExisting(rootReal, currentRel);
    const stat = fs.statSync(currentAbs);
    if (stat.isDirectory()) {
      for (const dirent of fs
        .readdirSync(currentAbs, { withFileTypes: true })
        .sort((a, b) => a.name.localeCompare(b.name))) {
        if (dirent.isSymbolicLink()) continue;
        const childRel = currentRel ? currentRel + '/' + dirent.name : dirent.name;
        if (isBlockedSystemPath(childRel)) continue;
        visit(childRel);
      }
    } else if (stat.isFile() && /\.(mdl|xml|prefab|meta|png|jpg|jpeg|webp)$/i.test(currentRel)) {
      total += stat.size;
      if (total > MAX_MODEL_TOTAL_BYTES || files.length >= MAX_MODEL_FILES) {
        throw new ConsoleError('模型预览超过资源容量上限（128 MiB / 121 个文件）。', 413);
      }
      if (/\.(xml|prefab|meta)$/i.test(currentRel) && stat.size > MAX_MODEL_TEXT_BYTES) {
        return;
      }
      const relativeToDir = dirRel ? currentRel.slice(dirRel.length + 1) : currentRel;
      files.push({ path: relativeToDir, size: stat.size });
    }
  };

  visit(dirRel);
  const model = dirRel ? rel.slice(dirRel.length + 1) : rel;
  if (!files.some((item) => item.path === model)) {
    throw new ConsoleError('未在目录中找到可预览的模型文件。', 404);
  }
  return { dirRel, model, files };
}

export function readProjectModelPreviewFile(
  root: string,
  rawModelPath: string | null,
  rawFile: string | null
) {
  const rootReal = realRoot(root);
  const preview = getProjectModelPreview(root, rawModelPath);
  const requested = normalizeRelativePath(rawFile ?? '', false);
  const allowed = preview.files.find((item) => item.path === requested);
  if (!allowed) throw new ConsoleError('文件不属于此模型预览。', 404);
  const fullRel = preview.dirRel ? preview.dirRel + '/' + allowed.path : allowed.path;
  const abs = resolveExisting(rootReal, fullRel);
  const bytes = fs.readFileSync(abs);
  if (bytes.length !== allowed.size) {
    throw new ConsoleError('模型文件发生变化，请重新打开预览。', 409);
  }
  const ext = path.posix.extname(requested).toLowerCase();
  const mime = IMAGE_MIME[ext] ?? 'application/octet-stream';
  return { bytes, mime };
}

export function createProjectFolder(
  root: string,
  input: { dir?: unknown; name?: unknown }
): { path: string } {
  const rootReal = realRoot(root);
  const dir = normalizeRelativePath(input.dir ?? '', true);
  if (isBlockedSystemPath(dir)) {
    throw new ConsoleError('不支持在受保护的项目系统目录中新建文件夹。', 403);
  }
  const readOnlyPrefixes = loadReadOnlyPrefixes(rootReal);
  if (isReadOnlyAssetPath(dir, readOnlyPrefixes)) {
    throw new ConsoleError(
      '该目录为只读目录（AI Dev Kit / 远端忽略目录），不允许添加文件夹。',
      403
    );
  }
  const absDir = resolveExisting(rootReal, dir);
  if (!fs.statSync(absDir).isDirectory()) {
    throw new ConsoleError('目标位置不是目录。', 400);
  }
  const name = validateEntryName(input.name);
  if (name === '.git' || name === '.project') {
    throw new ConsoleError('不能使用受保护的名称。', 400);
  }
  const nextRel = dir ? dir + '/' + name : name;
  if (isReadOnlyAssetPath(nextRel, readOnlyPrefixes)) {
    throw new ConsoleError('不能创建只读或远端忽略的保留目录名。', 403);
  }
  const targetAbs = path.join(absDir, name);
  if (pathExists(targetAbs)) {
    throw new ConsoleError(`已存在同名文件或文件夹：${name}`, 409);
  }
  fs.mkdirSync(targetAbs);
  return { path: nextRel };
}

export function renameProjectAsset(
  root: string,
  input: { path?: unknown; newName?: unknown; withMeta?: unknown }
): { from: string; to: string; metaRenamed: boolean } {
  const rootReal = realRoot(root);
  const rel = normalizeRelativePath(input.path ?? '', false);
  const readOnlyPrefixes = loadReadOnlyPrefixes(rootReal);
  if (isProtectedAssetPath(rel) || isReadOnlyAssetPath(rel, readOnlyPrefixes)) {
    throw new ConsoleError('只读或受保护的项目文件/目录不允许重命名。', 403);
  }
  const newName = validateEntryName(input.newName);
  if (newName === '.git' || newName === '.project') {
    throw new ConsoleError('不能重命名为受保护的名称。', 400);
  }
  const srcAbs = resolveExisting(rootReal, rel);
  const stat = fs.statSync(srcAbs);
  if (stat.isDirectory() && containsReadOnlyDescendant(rel, readOnlyPrefixes)) {
    throw new ConsoleError('目录内包含只读或远端忽略子路径，不允许重命名该目录。', 403);
  }
  const parentRel = path.posix.dirname(rel) === '.' ? '' : path.posix.dirname(rel);
  const parentAbs = parentRel ? path.join(rootReal, ...parentRel.split('/')) : rootReal;
  const dstRel = parentRel ? parentRel + '/' + newName : newName;
  if (isReadOnlyAssetPath(dstRel, readOnlyPrefixes)) {
    throw new ConsoleError('不能重命名为只读或远端忽略的保留名称。', 403);
  }
  const dstAbs = path.join(parentAbs, newName);

  if (dstRel === rel) {
    return { from: rel, to: dstRel, metaRenamed: false };
  }
  const caseOnlyChange = dstRel.toLowerCase() === rel.toLowerCase();
  const sameTargetEntry = caseOnlyChange && isSameFsEntry(srcAbs, dstAbs);
  if (pathExists(dstAbs) && !sameTargetEntry) {
    throw new ConsoleError(`目标名称已存在：${newName}`, 409);
  }

  const withMeta = input.withMeta !== false;
  const srcMetaAbs = srcAbs + '.meta';
  const dstMetaAbs = dstAbs + '.meta';
  const hasMeta =
    withMeta &&
    stat.isFile() &&
    !rel.toLowerCase().endsWith('.meta') &&
    isRegularExistingNonSymlink(srcMetaAbs, rootReal);

  const sameMetaEntry = caseOnlyChange && isSameFsEntry(srcMetaAbs, dstMetaAbs);
  if (hasMeta && pathExists(dstMetaAbs) && !sameMetaEntry) {
    throw new ConsoleError(`目标配对 .meta 已存在：${newName}.meta`, 409);
  }

  fs.renameSync(srcAbs, dstAbs);
  let metaRenamed = false;
  if (hasMeta) {
    try {
      fs.renameSync(srcMetaAbs, dstMetaAbs);
      metaRenamed = true;
    } catch (error) {
      // Roll back primary rename to keep resource and .meta paired.
      try {
        fs.renameSync(dstAbs, srcAbs);
      } catch {
        // Best-effort rollback.
      }
      throw new ConsoleError(
        `配对 .meta 重命名失败：${error instanceof Error ? error.message : '未知错误'}`,
        500
      );
    }
  }
  return { from: rel, to: dstRel, metaRenamed };
}

function collapseNestedPaths(rawPaths: unknown): string[] {
  if (!Array.isArray(rawPaths) || rawPaths.length === 0) {
    throw new ConsoleError('请至少选择一个文件或文件夹。', 400);
  }
  if (rawPaths.length > MAX_BATCH_PATHS) {
    throw new ConsoleError(`单次批量操作最多支持 ${MAX_BATCH_PATHS} 项。`, 400);
  }
  const unique = Array.from(new Set(rawPaths.map((item) => normalizeRelativePath(item, false))));
  unique.sort((a, b) => a.length - b.length || a.localeCompare(b));
  const result: string[] = [];
  for (const item of unique) {
    if (result.some((ancestor) => item.startsWith(ancestor + '/'))) continue;
    result.push(item);
  }
  return result;
}

export function moveProjectAssets(
  root: string,
  input: { paths?: unknown; targetDir?: unknown; withMeta?: unknown }
): {
  moved: Array<{ from: string; to: string; metaMoved: boolean }>;
  errors: Array<{ path: string; error: string }>;
} {
  const rootReal = realRoot(root);
  const paths = collapseNestedPaths(input.paths);
  const targetDir = normalizeRelativePath(input.targetDir ?? '', true);
  const readOnlyPrefixes = loadReadOnlyPrefixes(rootReal);
  if (isBlockedSystemPath(targetDir) || isReadOnlyAssetPath(targetDir, readOnlyPrefixes)) {
    throw new ConsoleError('目标目录为只读目录（AI Dev Kit / 远端忽略目录），不允许移入。', 403);
  }
  const targetAbsDir = resolveExisting(rootReal, targetDir);
  if (!fs.statSync(targetAbsDir).isDirectory()) {
    throw new ConsoleError('目标位置不是目录。', 400);
  }
  const withMeta = input.withMeta !== false;

  const moved: Array<{ from: string; to: string; metaMoved: boolean }> = [];
  const errors: Array<{ path: string; error: string }> = [];

  for (const rel of paths) {
    try {
      if (isProtectedAssetPath(rel) || isReadOnlyAssetPath(rel, readOnlyPrefixes)) {
        throw new ConsoleError('只读或受保护的项目文件/目录不允许移动。', 403);
      }
      const srcAbs = resolveExisting(rootReal, rel);
      const stat = fs.statSync(srcAbs);
      if (stat.isDirectory() && containsReadOnlyDescendant(rel, readOnlyPrefixes)) {
        throw new ConsoleError('目录内包含只读或远端忽略子路径，不允许移动该目录。', 403);
      }
      const parentRel = path.posix.dirname(rel) === '.' ? '' : path.posix.dirname(rel);
      if (parentRel === targetDir) {
        throw new ConsoleError('已在目标目录中，无需移动。', 400);
      }
      if (stat.isDirectory() && (targetDir === rel || targetDir.startsWith(rel + '/'))) {
        throw new ConsoleError('不能将文件夹移动到自身或子目录中。', 400);
      }
      const name = path.posix.basename(rel);
      const dstRel = targetDir ? targetDir + '/' + name : name;
      if (isReadOnlyAssetPath(dstRel, readOnlyPrefixes)) {
        throw new ConsoleError('目标路径属于只读或远端忽略目录，不允许移动。', 403);
      }
      const dstAbs = path.join(targetAbsDir, name);
      if (pathExists(dstAbs)) {
        throw new ConsoleError(`目标目录已存在同名项：${name}`, 409);
      }

      const srcMetaAbs = srcAbs + '.meta';
      const dstMetaAbs = dstAbs + '.meta';
      const hasMeta =
        withMeta &&
        stat.isFile() &&
        !rel.toLowerCase().endsWith('.meta') &&
        isRegularExistingNonSymlink(srcMetaAbs, rootReal);
      if (hasMeta && pathExists(dstMetaAbs)) {
        throw new ConsoleError(`目标目录已存在同名 .meta：${name}.meta`, 409);
      }

      fs.renameSync(srcAbs, dstAbs);
      let metaMoved = false;
      if (hasMeta) {
        try {
          fs.renameSync(srcMetaAbs, dstMetaAbs);
          metaMoved = true;
        } catch (error) {
          try {
            fs.renameSync(dstAbs, srcAbs);
          } catch {
            // Best-effort rollback.
          }
          throw new ConsoleError(
            `配对 .meta 移动失败：${error instanceof Error ? error.message : '未知错误'}`,
            500
          );
        }
      }
      moved.push({ from: rel, to: dstRel, metaMoved });
    } catch (error) {
      errors.push({
        path: rel,
        error: error instanceof Error ? error.message : '移动失败。',
      });
    }
  }

  return { moved, errors };
}

export function deleteProjectAssets(
  root: string,
  input: { paths?: unknown; withMeta?: unknown }
): {
  deleted: Array<{ path: string; metaDeleted: boolean }>;
  errors: Array<{ path: string; error: string }>;
} {
  const rootReal = realRoot(root);
  const paths = collapseNestedPaths(input.paths);
  const readOnlyPrefixes = loadReadOnlyPrefixes(rootReal);
  const withMeta = input.withMeta !== false;

  const deleted: Array<{ path: string; metaDeleted: boolean }> = [];
  const errors: Array<{ path: string; error: string }> = [];

  for (const rel of paths) {
    try {
      if (isProtectedAssetPath(rel) || isReadOnlyAssetPath(rel, readOnlyPrefixes)) {
        throw new ConsoleError('只读或受保护的项目文件/目录不允许删除。', 403);
      }
      const abs = resolveExisting(rootReal, rel);
      const stat = fs.statSync(abs);
      const isDir = stat.isDirectory();
      if (isDir && containsReadOnlyDescendant(rel, readOnlyPrefixes)) {
        throw new ConsoleError('目录内包含只读或远端忽略子路径，不允许整目录删除。', 403);
      }
      const metaAbs = abs + '.meta';
      const hasMeta =
        withMeta &&
        stat.isFile() &&
        !rel.toLowerCase().endsWith('.meta') &&
        isRegularExistingNonSymlink(metaAbs, rootReal);

      fs.rmSync(abs, { recursive: isDir, force: false });
      let metaDeleted = false;
      if (hasMeta) {
        try {
          fs.unlinkSync(metaAbs);
          metaDeleted = true;
        } catch (metaError) {
          errors.push({
            path: rel + '.meta',
            error: `主文件已删除，但配对 .meta 删除失败：${metaError instanceof Error ? metaError.message : '未知错误'}`,
          });
        }
      }
      deleted.push({ path: rel, metaDeleted });
    } catch (error) {
      errors.push({
        path: rel,
        error: error instanceof Error ? error.message : '删除失败。',
      });
    }
  }

  return { deleted, errors };
}

export async function revealProjectAsset(
  root: string,
  rawPath: unknown,
  platform: NodeJS.Platform = process.platform
): Promise<{ ok: true }> {
  const rootReal = realRoot(root);
  const rel = normalizeRelativePath(rawPath ?? '', true);
  if (isBlockedSystemPath(rel)) {
    throw new ConsoleError('不支持定位受保护的项目系统目录。', 403);
  }
  const abs = resolveExisting(rootReal, rel);

  let command: string;
  let args: string[];
  if (platform === 'darwin') {
    command = '/usr/bin/open';
    args = rel ? ['-R', abs] : [abs];
  } else if (platform === 'win32') {
    command = path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'explorer.exe');
    args = rel ? ['/select,' + abs] : [abs];
  } else {
    throw new ConsoleError('当前系统暂不支持在文件管理器中定位。', 422);
  }

  return new Promise((resolve, reject) => {
    execFile(command, args, { windowsHide: true, timeout: 10_000 }, (error) => {
      // explorer.exe often exits with code 1 even after successfully opening the folder.
      if (error && platform !== 'win32') {
        reject(new ConsoleError('无法打开系统文件管理器。', 500));
        return;
      }
      resolve({ ok: true });
    });
  });
}

export async function handleProjectAssetsRoute(options: {
  request: http.IncomingMessage;
  response: http.ServerResponse;
  method: string;
  suffix: string;
  searchParams: URLSearchParams;
  root: string;
  readBody: () => Promise<Record<string, unknown>>;
  sendJson: (status: number, body: unknown) => void;
}): Promise<boolean> {
  const { request, response, method, suffix, searchParams, root, readBody, sendJson } = options;

  if (method === 'GET' && suffix === 'assets/list') {
    sendJson(200, listProjectAssets(root, searchParams));
    return true;
  }
  if (method === 'GET' && suffix === 'assets/file') {
    await serveProjectAssetFile(root, searchParams.get('path'), request, response);
    return true;
  }
  if (method === 'GET' && suffix === 'assets/text') {
    sendJson(200, readProjectAssetText(root, searchParams.get('path')));
    return true;
  }
  if (method === 'GET' && suffix === 'assets/model-preview') {
    if (searchParams.has('file')) {
      const file = readProjectModelPreviewFile(
        root,
        searchParams.get('path'),
        searchParams.get('file')
      );
      response.writeHead(200, {
        'Content-Type': file.mime,
        'Content-Length': file.bytes.length,
        'X-Content-Type-Options': 'nosniff',
      });
      response.end(file.bytes);
    } else {
      const { dirRel: _dirRel, ...manifest } = getProjectModelPreview(
        root,
        searchParams.get('path')
      );
      sendJson(200, manifest);
    }
    return true;
  }
  if (method === 'POST' && suffix === 'assets/mkdir') {
    const body = await readBody();
    sendJson(201, createProjectFolder(root, body));
    return true;
  }
  if (method === 'POST' && suffix === 'assets/rename') {
    const body = await readBody();
    sendJson(200, renameProjectAsset(root, body));
    return true;
  }
  if (method === 'POST' && suffix === 'assets/move') {
    const body = await readBody();
    sendJson(200, moveProjectAssets(root, body));
    return true;
  }
  if (method === 'POST' && suffix === 'assets/delete') {
    const body = await readBody();
    sendJson(200, deleteProjectAssets(root, body));
    return true;
  }
  if (method === 'POST' && suffix === 'assets/reveal') {
    const body = await readBody();
    sendJson(200, await revealProjectAsset(root, body.path));
    return true;
  }
  return false;
}
