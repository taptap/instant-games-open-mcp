import { WasmPreviewError } from './previewError.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import * as zlib from 'node:zlib';
import type { SvgAssetSpec } from '../svgEditor/controls.js';
import type { SvgWasmMountedParticleReceipt } from '../svgEditor/pluginProtocol.js';
import { configureCaptureBrowserKeepAlive } from '../svgEditor/render.js';
import { exportUrhoXParticlePackage } from '../svgEditor/urhoxParticleExport.js';
import { buildMakerWasmBridgeLua, MAKER_WASM_BRIDGE_FS_PATH } from './bridgeLua.js';
import {
  contentTypeForPath,
  getBaselineEngineResEntries,
  LOCAL_WASM_CDN_ROUTE_PREFIX,
  type EngineResManifestEntry,
} from './cdnProxy.js';
import { buildParticleStageLua, luaQuote } from './stageLua.js';

export interface VirtualPackageFileEntry {
  uuid: string;
  ext: string;
  hash: string;
  size: number;
  groups: string[];
  fs_path: string;
}

export interface VirtualWasmSession {
  id: string;
  title: string;
  createdAt: number;
  version: string;
  clientHash: string;
  engineHash: string;
  entry: string;
  effects: Array<{ id: string; label: string; path: string }>;
  cameraMode: '2d' | '3d';
  orbitMotion: boolean;
  latestJson: string;
  projectJson: string;
  engineJson: string;
  manifestJson: string;
  assetsByKey: Map<string, { buffer?: Buffer; filePath?: string; contentType: string }>;
  mountedParticles?: ReadonlyMap<string, SvgWasmMountedParticleReceipt>;
}

export interface CreateSvgBoardWasmSessionInput {
  mode: 'svg-board';
  origin: string;
  title: string;
  svg: string;
  spec?: SvgAssetSpec;
  defaultEffectId?: string;
  cameraMode?: '2d' | '3d';
  orbitMotion?: boolean;
}

export interface CreateProjectEffectsWasmSessionInput {
  mode: 'project-effects';
  origin: string;
  projectRoot: string;
  title?: string;
  effectDirs: string[];
  defaultEffectPath?: string;
  cameraMode?: '2d' | '3d';
  orbitMotion?: boolean;
}

export interface CreateProjectEntryWasmSessionInput {
  mode: 'project-entry';
  origin: string;
  projectRoot: string;
  title?: string;
  entry: string;
  includeDirs?: string[];
  includePaths?: string[];
  params?: Record<string, string | number | boolean>;
  extraFiles?: Array<{ fsPath: string; content: string }>;
  excludedBoardSpecs?: ReadonlySet<string>;
  boardParticles?: Array<{ fsPathPrefix: string; dir: string; svg: string; spec: SvgAssetSpec }>;
}

export type CreateWasmSessionInput =
  | CreateSvgBoardWasmSessionInput
  | CreateProjectEffectsWasmSessionInput
  | CreateProjectEntryWasmSessionInput;

const MAX_SESSIONS = 12;
const MAX_VIRTUAL_FILES = 1500;
const MAX_VIRTUAL_BYTES = 64 * 1024 * 1024;
const MAX_EXTRA_FILES = 64;
export const MAX_WASM_DRAFT_BYTES = 10 * 1024 * 1024;
const ALLOWED_ASSET_EXTS = new Set([
  '.lua',
  '.effect',
  '.material',
  '.shader',
  '.glsl',
  '.sc',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.ktx',
  '.xml',
  '.json',
  '.mdl',
  '.ani',
  '.ttf',
  '.otf',
  '.fnt',
  '.ogg',
  '.wav',
  '.mp3',
  '.svg',
  '.txt',
]);
const TEXT_ASSET_EXTS = new Set([
  '.lua',
  '.json',
  '.svg',
  '.xml',
  '.effect',
  '.material',
  '.shader',
  '.glsl',
  '.sc',
  '.fnt',
  '.txt',
]);

// Standard IEEE 802.3 CRC32 fallback for Node versions without zlib.crc32.
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function computeCrc32Hex(buffer: Buffer): string {
  const nativeCrc32 = (zlib as unknown as { crc32?: (data: Buffer) => number }).crc32;
  if (typeof nativeCrc32 === 'function') {
    return (nativeCrc32(buffer) >>> 0).toString(16).padStart(8, '0');
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc = CRC32_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return ((crc ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0');
}

function deterministicUuid(fsPath: string): string {
  return createHash('sha256')
    .update('maker-wasm-vpkg:' + fsPath)
    .digest('base64url')
    .slice(0, 24);
}

function tryReadMetaUuid(filePath: string): string | undefined {
  const metaPath = filePath + '.meta';
  try {
    const st = fs.lstatSync(metaPath);
    if (!st.isFile() || st.size > 32 * 1024) return undefined;
    const raw = fs.readFileSync(metaPath, 'utf8');
    const jsonMatch = /"uuid"\s*:\s*"([A-Za-z0-9_-]{8,64})"/.exec(raw);
    if (jsonMatch) return jsonMatch[1];
    const yamlMatch = /^\s*uuid\s*:\s*['"]?([A-Za-z0-9_-]{8,64})['"]?\s*$/m.exec(raw);
    if (yamlMatch) return yamlMatch[1];
  } catch {
    // Missing or unreadable .meta; fall back to deterministic UUID.
  }
  return undefined;
}

function normalizeRelFsPath(rel: string): string {
  return rel.replace(/\\/g, '/').replace(/^\/+/, '');
}

function safeRelativePath(raw: string): string {
  const clean = raw.replace(/\\/g, '/');
  if (
    clean.length > 1024 ||
    /[<>:"|?*\p{Cc}]/u.test(clean) ||
    clean
      .split('/')
      .some(
        (part) =>
          !part ||
          part.startsWith('.') ||
          /[ .]$/.test(part) ||
          /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(part)
      )
  )
    throw new WasmPreviewError('无效的虚拟资源相对路径。');
  return clean;
}

/** Check each component so an intermediate directory cannot redirect a package read. */
function projectResource(
  root: string,
  relative: string
): { file: string; stat: fs.Stats } | undefined {
  let current = root;
  let stat: fs.Stats | undefined;
  const parts = relative.split('/');
  for (const [index, part] of parts.entries()) {
    current = path.join(current, part);
    stat = fs.lstatSync(current, { throwIfNoEntry: false });
    if (!stat) return undefined;
    if (
      (index < parts.length - 1 ? !stat.isDirectory() : !stat.isDirectory() && !stat.isFile()) ||
      path.relative(current, fs.realpathSync(current))
    ) {
      throw new WasmPreviewError('虚拟资源路径必须位于项目的普通目录内。');
    }
  }
  return stat && { file: current, stat };
}

function collectProjectFiles(
  projectRoot: string,
  relPaths: string[],
  out: Array<{ fsPath: string; filePath: string }>
): void {
  const seen = new Set<string>();
  let totalBytes = 0;
  const add = (filePath: string, base: string, bytes: number) => {
    if (!ALLOWED_ASSET_EXTS.has(path.extname(filePath).toLowerCase())) return;
    const fsPath = safeRelativePath(path.relative(base, filePath));
    if (seen.has(fsPath)) return;
    totalBytes += bytes;
    if (out.length >= MAX_VIRTUAL_FILES || totalBytes > MAX_VIRTUAL_BYTES) {
      throw new WasmPreviewError('虚拟资源包超过 1500 个文件或 64 MiB。请缩小包含范围。');
    }
    seen.add(fsPath);
    out.push({ fsPath, filePath });
  };
  const walk = (absDir: string, baseDir: string, depth: number) => {
    if (depth > 24) throw new WasmPreviewError('虚拟资源目录嵌套过深。');
    for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue;
      const full = path.join(absDir, entry.name);
      const resource = projectResource(
        projectRoot,
        safeRelativePath(path.relative(projectRoot, full))
      );
      if (resource?.stat.isDirectory()) walk(full, baseDir, depth + 1);
      else if (resource?.stat.isFile()) add(full, baseDir, resource.stat.size);
    }
  };

  for (const rawRel of relPaths) {
    const clean = safeRelativePath(rawRel);
    const prefix = clean.split('/')[0];
    if (prefix !== 'assets' && prefix !== 'scripts')
      throw new WasmPreviewError('仅可包含 assets/ 或 scripts/ 内的资源。');
    const resource = projectResource(projectRoot, clean);
    if (!resource) continue;
    const base = path.join(projectRoot, prefix);
    if (resource.stat.isDirectory()) walk(resource.file, base, 0);
    else if (clean !== prefix) add(resource.file, base, resource.stat.size);
  }
}

export function readWasmExtraFiles(
  input: unknown,
  extras = new Map<string, string>()
): Map<string, string> {
  if (input === undefined) return extras;
  if (!Array.isArray(input) || input.length + extras.size > MAX_EXTRA_FILES)
    throw new WasmPreviewError(`extraFiles 最多包含 ${MAX_EXTRA_FILES} 个文件。`);
  let bytes = 0;
  for (const content of extras.values()) bytes += Buffer.byteLength(content);
  for (const item of input) {
    if (!item || typeof item.fsPath !== 'string' || typeof item.content !== 'string') {
      throw new WasmPreviewError('extraFiles 需要 fsPath 和文本 content。');
    }
    const fsPath = safeRelativePath(item.fsPath);
    if (!TEXT_ASSET_EXTS.has(path.extname(fsPath).toLowerCase()) || extras.has(fsPath)) {
      throw new WasmPreviewError('extraFiles 必须使用唯一的文本资源路径。');
    }
    bytes += Buffer.byteLength(item.content);
    if (bytes > MAX_WASM_DRAFT_BYTES)
      throw new WasmPreviewError('extraFiles 的文本总量不能超过 10 MiB。');
    extras.set(fsPath, item.content);
  }
  return extras;
}

/** Use the regular particle exporter in a disposable project, then package its outputs. */
async function buildBoardParticles(
  svg: string,
  spec: SvgAssetSpec | undefined,
  dir: string,
  addFile: (fsPath: string, buffer: Buffer, fallbackShader: boolean) => void
): Promise<SvgWasmMountedParticleReceipt> {
  configureCaptureBrowserKeepAlive();
  const tempDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'maker-wasm-svg-')));
  try {
    const exported = await exportUrhoXParticlePackage(svg, spec, {
      projectRoot: tempDir,
      targetDir: 'assets/' + dir,
      writeMeta: false,
      skipProjectLock: true,
    });
    const shaders = new Set(exported.shaders);
    const files: string[] = [];
    let bytes = 0;
    for (const file of exported.files) {
      const fsPath = safeRelativePath(file.slice('assets/'.length));
      const buffer = fs.readFileSync(path.join(tempDir, file));
      const fallbackShader = shaders.has(file);
      addFile(fsPath, buffer, fallbackShader);
      if (!fallbackShader) {
        files.push(fsPath);
        bytes += buffer.length;
      }
    }
    return {
      dir,
      files,
      bytes,
      effects: exported.effects.map(({ id, path }) => ({
        id,
        label: spec?.particle?.effects.find((effect) => effect.id === id)?.label ?? id,
        path: path.slice('assets/'.length),
      })),
    };
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

function buildLuaParamsPrelude(params: Record<string, string | number | boolean>): string {
  const entries = Object.entries(params).map(([key, value]) => {
    const k = luaQuote(key);
    const v = typeof value === 'string' ? luaQuote(value) : String(value);
    return `  [${k}] = ${v},`;
  });
  return `-- Injected by TapTap Maker WASM Preview\n_G.MAKER_WASM_PARAMS = {\n${entries.join('\n')}\n}\n`;
}

export class UrhoXWasmSessionManager {
  private readonly sessions = new Map<string, VirtualWasmSession>();

  private evictIfNeeded() {
    while (this.sessions.size >= MAX_SESSIONS) {
      const oldestKey = this.sessions.keys().next().value;
      if (!oldestKey) break;
      this.delete(oldestKey);
    }
  }

  get(id: string): VirtualWasmSession | undefined {
    return this.sessions.get(id);
  }

  delete(id: string): void {
    this.sessions.delete(id);
  }

  disposeAll(): void {
    for (const id of Array.from(this.sessions.keys())) {
      this.delete(id);
    }
  }

  async create(input: CreateWasmSessionInput): Promise<VirtualWasmSession> {
    const id = randomUUID().replace(/-/g, '').slice(0, 16);
    const version = '1.0.0';
    const engineResEntries: EngineResManifestEntry[] = await getBaselineEngineResEntries();

    const fileEntries: VirtualPackageFileEntry[] = [];
    const assetsByKey = new Map<
      string,
      { buffer?: Buffer; filePath?: string; contentType: string }
    >();
    let mountedParticles: Map<string, SvgWasmMountedParticleReceipt> | undefined;
    let entryLuaPath = 'MakerParticleStage.lua';
    let effects: Array<{ id: string; label: string; path: string }> = [];
    const title = input.title || 'UrhoX WASM 预览';
    let cameraMode: '2d' | '3d' = '2d';
    let orbitMotion = false;
    let virtualBytes = 0;

    const addBufferFile = (fsPath: string, buffer: Buffer, uuid?: string) => {
      virtualBytes += buffer.length;
      if (fileEntries.length >= MAX_VIRTUAL_FILES || virtualBytes > MAX_VIRTUAL_BYTES) {
        throw new WasmPreviewError('虚拟资源包超过 1500 个文件或 64 MiB。请缩小包含范围。');
      }
      const cleanPath = normalizeRelFsPath(fsPath);
      const ext = path.extname(cleanPath);
      const hash = computeCrc32Hex(buffer);
      const finalUuid = uuid || deterministicUuid(cleanPath);
      const assetKey = `${finalUuid}-${hash}${ext}`;
      fileEntries.push({
        uuid: finalUuid,
        ext,
        hash,
        size: buffer.length,
        groups: ['default', '#blocking'],
        fs_path: cleanPath,
      });
      assetsByKey.set(assetKey, {
        buffer,
        contentType: contentTypeForPath(cleanPath),
      });
    };

    const addDiskFile = (fsPath: string, filePath: string) => {
      const buffer = fs.readFileSync(filePath);
      const uuid = tryReadMetaUuid(filePath) ?? deterministicUuid(fsPath);
      addBufferFile(fsPath, buffer, uuid);
    };

    if (input.mode === 'svg-board') {
      cameraMode = input.cameraMode ?? '2d';
      orbitMotion = input.orbitMotion ?? false;
      const particle = await buildBoardParticles(
        input.svg,
        input.spec,
        'Effects/Preview',
        (fsPath, buffer) => addBufferFile(fsPath, buffer)
      );
      effects = particle.effects;
      const stageLua = buildParticleStageLua({
        title,
        effects,
        defaultEffectId: input.defaultEffectId ?? input.spec?.particle?.defaultEffectId,
        cameraMode,
        orbitMotion,
      });
      addBufferFile(entryLuaPath, Buffer.from(stageLua, 'utf8'));
    } else if (input.mode === 'project-effects') {
      cameraMode = input.cameraMode ?? '2d';
      orbitMotion = input.orbitMotion ?? false;
      const root = fs.realpathSync(input.projectRoot);
      const scanDirs = [...new Set([...input.effectDirs, 'assets/Shaders'])];
      const collected: Array<{ fsPath: string; filePath: string }> = [];
      collectProjectFiles(root, scanDirs, collected);
      for (const item of collected) {
        addDiskFile(item.fsPath, item.filePath);
        if (item.fsPath.toLowerCase().endsWith('.effect')) {
          const stem = path.basename(item.fsPath, '.effect');
          effects.push({ id: stem, label: stem, path: item.fsPath });
        }
      }
      if (effects.length === 0) {
        throw new WasmPreviewError('所选项目目录中未找到 .effect 粒子文件。');
      }
      const defaultEntry = input.defaultEffectPath
        ? effects.find(
            (e) =>
              e.path.toLowerCase() ===
              normalizeRelFsPath(input.defaultEffectPath!.replace(/^assets\//, '')).toLowerCase()
          )
        : effects[0];
      const stageLua = buildParticleStageLua({
        title,
        effects,
        defaultEffectId: defaultEntry?.id ?? effects[0].id,
        cameraMode,
        orbitMotion,
      });
      addBufferFile(entryLuaPath, Buffer.from(stageLua, 'utf8'));
    } else {
      const root = fs.realpathSync(input.projectRoot);
      const cleanEntry = safeRelativePath(input.entry).replace(/^scripts\//, '');
      const entryResource = projectResource(root, 'scripts/' + cleanEntry);
      if (!entryResource?.stat.isFile() || path.extname(cleanEntry).toLowerCase() !== '.lua') {
        throw new WasmPreviewError(`找不到入口脚本：scripts/${cleanEntry}`);
      }
      entryLuaPath = cleanEntry;
      const extras = new Map<string, Buffer>(
        Array.from(readWasmExtraFiles(input.extraFiles), ([fsPath, content]) => [
          fsPath,
          Buffer.from(content),
        ])
      );
      const includePaths = input.includeDirs ?? input.includePaths ?? ['scripts', 'assets'];
      const collected: Array<{ fsPath: string; filePath: string }> = [];
      collectProjectFiles(root, includePaths, collected);
      const entryIndex = collected.findIndex((item) => item.fsPath === cleanEntry);
      if (entryIndex < 0) collected.unshift({ fsPath: cleanEntry, filePath: entryResource.file });
      else collected[entryIndex].filePath = entryResource.file;
      if (input.boardParticles?.length) {
        const diskPaths = new Set(collected.map(({ fsPath }) => fsPath));
        let draftBytes = 0;
        for (const buffer of extras.values()) draftBytes += buffer.length;
        mountedParticles = new Map();
        for (const { fsPathPrefix, dir, svg, spec } of input.boardParticles) {
          const receipt = await buildBoardParticles(svg, spec, dir, (fsPath, buffer, shader) => {
            if (extras.has(fsPath) || input.excludedBoardSpecs?.has(fsPath)) {
              if (shader) return;
              throw new WasmPreviewError(`画板粒子挂载路径冲突：${fsPath}`);
            }
            if (shader && diskPaths.has(fsPath)) return;
            draftBytes += buffer.length;
            if (extras.size >= MAX_VIRTUAL_FILES || draftBytes > MAX_VIRTUAL_BYTES) {
              throw new WasmPreviewError('虚拟资源包超过 1500 个文件或 64 MiB。请缩小包含范围。');
            }
            extras.set(fsPath, buffer);
          });
          mountedParticles.set(fsPathPrefix, receipt);
        }
      }
      for (const item of collected) {
        if (input.excludedBoardSpecs?.has(item.fsPath)) continue;
        const draft = extras.get(item.fsPath);
        extras.delete(item.fsPath);
        if (item.fsPath === cleanEntry && input.params && Object.keys(input.params).length > 0) {
          const orig = draft?.toString('utf8') ?? fs.readFileSync(item.filePath, 'utf8');
          const injected = Buffer.from(buildLuaParamsPrelude(input.params) + orig, 'utf8');
          addBufferFile(item.fsPath, injected, tryReadMetaUuid(item.filePath));
        } else if (draft !== undefined) {
          addBufferFile(item.fsPath, draft, tryReadMetaUuid(item.filePath));
        } else {
          addDiskFile(item.fsPath, item.filePath);
        }
      }
      for (const [fsPath, content] of extras) addBufferFile(fsPath, content);
      if (!fileEntries.some((file) => file.fs_path === MAKER_WASM_BRIDGE_FS_PATH)) {
        addBufferFile(MAKER_WASM_BRIDGE_FS_PATH, Buffer.from(buildMakerWasmBridgeLua(), 'utf8'));
      }
      const filePaths = new Set(fileEntries.map((file) => file.fs_path));
      for (const fsPath of filePaths) {
        for (let slash = fsPath.indexOf('/'); slash >= 0; slash = fsPath.indexOf('/', slash + 1)) {
          if (filePaths.has(fsPath.slice(0, slash))) {
            throw new WasmPreviewError(`虚拟资源的文件与目录路径冲突：${fsPath}`);
          }
        }
      }
    }

    const origin = input.origin.replace(/\/+$/, '');
    const engineObj = {
      tag: 'stable',
      base_url: `${origin}${LOCAL_WASM_CDN_ROUTE_PREFIX}engine/`,
    };
    const engineJson = JSON.stringify(engineObj, null, 2);
    const engineHash = computeCrc32Hex(Buffer.from(engineJson, 'utf8'));

    const manifestObj = {
      format: 1,
      target: 'client',
      project_id: `maker-wasm-${id}`,
      sources: {
        'engine-res': {
          tag: 'stable',
          base_url: `${origin}${LOCAL_WASM_CDN_ROUTE_PREFIX}engine-res/`,
        },
      },
      asset_prefixes: ['assets', 'scripts'],
      entry: entryLuaPath,
      preload_groups: ['default', '#engine-res', '#blocking', 'default#refs', '#engine-res#refs'],
      files: [...fileEntries, ...engineResEntries],
    };
    const manifestJson = JSON.stringify(manifestObj);
    const clientHash = computeCrc32Hex(Buffer.from(manifestJson, 'utf8'));

    const latestJson = JSON.stringify({
      format: 1,
      version,
      build: 1,
      client: clientHash,
      server: clientHash,
      generated_at: new Date().toISOString(),
      engine: engineHash,
    });
    const projectJson = JSON.stringify({
      project_id: `maker-wasm-${id}`,
      version,
      author: { id: 'local-maker' },
    });

    const session: VirtualWasmSession = {
      id,
      title,
      createdAt: Date.now(),
      version,
      clientHash,
      engineHash,
      entry: entryLuaPath,
      effects,
      cameraMode,
      orbitMotion,
      latestJson,
      projectJson,
      engineJson,
      manifestJson,
      assetsByKey,
      mountedParticles,
    };
    this.evictIfNeeded();
    this.sessions.set(id, session);
    return session;
  }
}
