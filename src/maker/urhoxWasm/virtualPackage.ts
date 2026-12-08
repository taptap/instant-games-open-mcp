import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import * as zlib from 'node:zlib';
import type { SvgAssetSpec } from '../svgEditor/controls.js';
import { exportUrhoXParticlePackage } from '../svgEditor/urhoxParticleExport.js';
import {
  contentTypeForPath,
  getBaselineEngineResEntries,
  LOCAL_WASM_CDN_ROUTE_PREFIX,
  type EngineResManifestEntry,
} from './cdnProxy.js';
import { buildParticleStageLua } from './stageLua.js';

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
  tempDir?: string;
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
  includePaths?: string[];
  params?: Record<string, string | number | boolean>;
}

export type CreateWasmSessionInput =
  | CreateSvgBoardWasmSessionInput
  | CreateProjectEffectsWasmSessionInput
  | CreateProjectEntryWasmSessionInput;

const MAX_SESSIONS = 12;
const MAX_VIRTUAL_FILES = 2000;
const MAX_VIRTUAL_BYTES = 128 * 1024 * 1024;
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
  '.ogg',
  '.wav',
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

function isSafeSubpath(root: string, candidate: string): boolean {
  const resolved = path.resolve(root, candidate);
  return resolved === root || resolved.startsWith(root + path.sep);
}

function collectProjectFiles(
  projectRoot: string,
  relPaths: string[],
  out: Array<{ fsPath: string; filePath: string }>
): void {
  const seen = new Set<string>();
  let totalBytes = 0;
  const walk = (absDir: string, prefixDir: 'assets' | 'scripts', baseDir: string, depth: number) => {
    if (depth > 16 || out.length >= MAX_VIRTUAL_FILES) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(absDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue;
      const full = path.join(absDir, entry.name);
      if (entry.isDirectory()) {
        walk(full, prefixDir, baseDir, depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;
      if (entry.name.endsWith('.meta')) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!ALLOWED_ASSET_EXTS.has(ext)) continue;
      const st = fs.statSync(full);
      totalBytes += st.size;
      if (totalBytes > MAX_VIRTUAL_BYTES || out.length >= MAX_VIRTUAL_FILES) return;
      const fsPath = normalizeRelFsPath(path.relative(baseDir, full));
      if (!fsPath || seen.has(fsPath)) continue;
      seen.add(fsPath);
      out.push({ fsPath, filePath: full });
    }
  };

  for (const rawRel of relPaths) {
    const clean = normalizeRelFsPath(rawRel);
    if (!clean || clean.includes('..')) continue;
    const abs = path.resolve(projectRoot, clean);
    if (!isSafeSubpath(projectRoot, clean) || !fs.existsSync(abs)) continue;
    const st = fs.lstatSync(abs);
    if (st.isSymbolicLink()) continue;
    const top = clean.split('/')[0];
    const prefixDir: 'assets' | 'scripts' = top === 'scripts' ? 'scripts' : 'assets';
    const baseDir = path.join(projectRoot, prefixDir);
    if (!fs.existsSync(baseDir)) continue;
    if (st.isDirectory()) {
      walk(abs, prefixDir, baseDir, 0);
    } else if (st.isFile()) {
      const ext = path.extname(abs).toLowerCase();
      if (!ALLOWED_ASSET_EXTS.has(ext)) continue;
      const fsPath = normalizeRelFsPath(path.relative(baseDir, abs));
      if (fsPath && !fsPath.startsWith('..') && !seen.has(fsPath)) {
        seen.add(fsPath);
        out.push({ fsPath, filePath: abs });
      }
    }
  }
}

function buildLuaParamsPrelude(params: Record<string, string | number | boolean>): string {
  const entries = Object.entries(params).map(([key, value]) => {
    const k = JSON.stringify(key);
    const v =
      typeof value === 'boolean' || typeof value === 'number'
        ? String(value)
        : JSON.stringify(String(value));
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
    const session = this.sessions.get(id);
    if (!session) return;
    this.sessions.delete(id);
    if (session.tempDir) {
      try {
        fs.rmSync(session.tempDir, { recursive: true, force: true });
      } catch {
        // Best-effort cleanup of isolated preview staging directory.
      }
    }
  }

  disposeAll(): void {
    for (const id of Array.from(this.sessions.keys())) {
      this.delete(id);
    }
  }

  async create(input: CreateWasmSessionInput): Promise<VirtualWasmSession> {
    this.evictIfNeeded();
    const id = randomUUID().replace(/-/g, '').slice(0, 16);
    const version = '1.0.0';
    const engineResEntries: EngineResManifestEntry[] = await getBaselineEngineResEntries();

    const fileEntries: VirtualPackageFileEntry[] = [];
    const assetsByKey = new Map<string, { buffer?: Buffer; filePath?: string; contentType: string }>();
    let tempDir: string | undefined;
    let entryLuaPath = 'MakerParticleStage.lua';
    let effects: Array<{ id: string; label: string; path: string }> = [];
    let title = input.title || 'UrhoX WASM 预览';
    let cameraMode: '2d' | '3d' = '2d';
    let orbitMotion = false;

    const addBufferFile = (fsPath: string, buffer: Buffer, uuid?: string) => {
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
      tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-wasm-svg-'));
      fs.mkdirSync(path.join(tempDir, 'assets'), { recursive: true });
      const exported = await exportUrhoXParticlePackage(input.svg, input.spec, {
        projectRoot: tempDir,
        targetDir: 'assets/Effects/Preview',
        overwrite: true,
        writeMeta: false,
        includeShaders: true,
        skipProjectLock: true,
      });
      const collected: Array<{ fsPath: string; filePath: string }> = [];
      collectProjectFiles(tempDir, ['assets/Effects/Preview', 'assets/Shaders'], collected);
      for (const item of collected) {
        addDiskFile(item.fsPath, item.filePath);
      }
      effects = exported.effects.map((e) => ({
        id: e.id,
        label:
          input.spec?.particle?.effects.find((item) => item.id === e.id)?.label ?? e.id,
        path: normalizeRelFsPath(e.path.replace(/^assets\//, '')),
      }));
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
        throw new Error('所选项目目录中未找到 .effect 粒子文件。');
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
      const cleanEntry = normalizeRelFsPath(input.entry.replace(/^scripts\//, ''));
      const absEntry = path.resolve(root, 'scripts', cleanEntry);
      if (!isSafeSubpath(path.join(root, 'scripts'), cleanEntry) || !fs.existsSync(absEntry)) {
        throw new Error(`找不到入口脚本：scripts/${cleanEntry}`);
      }
      entryLuaPath = cleanEntry;
      const includePaths = input.includePaths?.length
        ? input.includePaths
        : ['scripts', 'assets/Shaders', 'assets/Effects'];
      const collected: Array<{ fsPath: string; filePath: string }> = [];
      collectProjectFiles(root, includePaths, collected);
      const entryFound = collected.some((item) => item.fsPath === cleanEntry);
      if (!entryFound) collected.unshift({ fsPath: cleanEntry, filePath: absEntry });
      for (const item of collected) {
        if (item.fsPath === cleanEntry && input.params && Object.keys(input.params).length > 0) {
          const orig = fs.readFileSync(item.filePath, 'utf8');
          const injected = Buffer.from(buildLuaParamsPrelude(input.params) + orig, 'utf8');
          addBufferFile(item.fsPath, injected, tryReadMetaUuid(item.filePath));
        } else {
          addDiskFile(item.fsPath, item.filePath);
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
      tempDir,
    };
    this.sessions.set(id, session);
    return session;
  }
}
