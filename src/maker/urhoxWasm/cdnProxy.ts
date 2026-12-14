import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { findInstalledWebRuntimeEngineAsset } from '../preview/webRuntime.js';
import { getMakerHome } from '../storage.js';

export const OFFICIAL_WASM_CDN_ORIGIN = 'https://tapcode-sce.spark.xd.com';
export const OFFICIAL_WASM_CDN_PREFIX = '/src/';
export const LOCAL_WASM_CDN_ROUTE_PREFIX = '/api/urhox-wasm/cdn/';

const ALLOWED_PATH_RE = /^[A-Za-z0-9_./@-]{1,260}$/;
const DYNAMIC_CACHE_TTL_MS = 60_000;
const FETCH_TIMEOUT_MS = 30_000;
const DEFAULT_CACHE_MAX_BYTES = 256 * 1024 * 1024;

export interface EngineResManifestEntry {
  uuid: string;
  ext: string;
  hash?: string;
  size?: number;
  groups?: string[];
  source: 'engine-res';
  refs?: string[];
  fs_path: string;
}

const MIME_BY_EXT: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.lua': 'text/plain; charset=utf-8',
  '.glsl': 'text/plain; charset=utf-8',
  '.shader': 'text/plain; charset=utf-8',
  '.data': 'application/octet-stream',
  '.pak': 'application/octet-stream',
  '.ktx': 'application/octet-stream',
  '.mdl': 'application/octet-stream',
  '.ani': 'application/octet-stream',
  '.ttf': 'font/ttf',
  '.ogg': 'audio/ogg',
};

export function contentTypeForPath(relPath: string): string {
  const ext = path.extname(relPath).toLowerCase();
  return MIME_BY_EXT[ext] ?? 'application/octet-stream';
}

export function sanitizeCdnRelPath(raw: string): string | null {
  const normalized = raw.replace(/^\/+/, '').replace(/\\/g, '/');
  if (
    !normalized ||
    !ALLOWED_PATH_RE.test(normalized) ||
    normalized.includes('..') ||
    normalized.includes('//') ||
    normalized.split('/').includes('.')
  ) {
    return null;
  }
  return normalized;
}

function isImmutableCdnAsset(relPath: string): boolean {
  return (
    relPath.includes('/assets/') ||
    /\/manifest-[a-f0-9]+\.json$/i.test(relPath) ||
    /\/engine-[a-f0-9]+\.json$/i.test(relPath) ||
    /\/\d+\.\d+\.\d+\//.test(relPath)
  );
}

export function getWasmCdnCacheRoot(): string {
  return path.join(getMakerHome(), 'cache', 'urhox-wasm');
}

const disk = fs.promises;

function cacheMaxBytes(): number {
  const value = process.env.TAPTAP_MAKER_URHOX_WASM_CACHE_MAX_BYTES;
  const bytes = value?.trim() ? Number(value) : NaN;
  return Number.isSafeInteger(bytes) && bytes >= 0 ? bytes : DEFAULT_CACHE_MAX_BYTES;
}

async function cacheDirectoryIsSafe(directory: string): Promise<boolean> {
  const stat = await disk.lstat(directory).catch(() => null);
  if (!stat?.isDirectory()) return false;
  const real = await disk.realpath(directory).catch(() => null);
  return real !== null && path.relative(directory, real) === '';
}

async function ensureCacheDirectory(root: string, directory: string): Promise<void> {
  const cacheParent = path.dirname(root);
  await disk.mkdir(path.dirname(cacheParent), { recursive: true });
  const segments = path.relative(cacheParent, directory).split(path.sep);
  let current = cacheParent;
  for (const segment of ['', ...segments]) {
    current = path.join(current, segment);
    await disk.mkdir(current).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'EEXIST') throw error;
    });
    if (!(await cacheDirectoryIsSafe(current))) throw new Error('Unsafe WASM CDN cache directory.');
  }
}

async function readCache(target: string, maxAgeMs: number): Promise<Buffer | null> {
  if (!(await cacheDirectoryIsSafe(path.dirname(target)))) return null;
  const stat = await disk.lstat(target).catch(() => null);
  if (!stat?.isFile() || stat.size === 0 || Date.now() - stat.mtimeMs >= maxAgeMs) return null;
  const file = await disk
    .open(target, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0))
    .catch(() => null);
  if (!file) return null;
  try {
    return await file.readFile();
  } catch {
    return null;
  } finally {
    await file.close().catch(() => {});
  }
}

interface CacheSweep {
  newest: string;
  maxBytes: number;
}

const pendingCacheSweeps = new Map<string, CacheSweep>();

async function evictCache(root: string, sweep: CacheSweep): Promise<void> {
  const files: { file: string; stat: fs.Stats }[] = [];
  const subdirectories: string[] = [];
  let totalBytes = 0;

  async function collect(directory: string): Promise<void> {
    if (!(await cacheDirectoryIsSafe(directory))) return;
    const entries = await disk.readdir(directory, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        subdirectories.push(file);
        await collect(file);
      } else if (entry.isFile() && !entry.name.toLowerCase().endsWith('.tmp')) {
        const stat = await disk.lstat(file).catch(() => null);
        if (stat?.isFile()) {
          files.push({ file, stat });
          totalBytes += stat.size;
        }
      }
    }
  }

  await collect(root);
  if (totalBytes <= sweep.maxBytes) return;
  files.sort((left, right) => left.stat.mtimeMs - right.stat.mtimeMs);
  for (const { file, stat } of files) {
    if (totalBytes <= sweep.maxBytes) break;
    if (file === sweep.newest || !(await cacheDirectoryIsSafe(path.dirname(file)))) continue;
    const current = await disk.lstat(file).catch(() => null);
    if (!current?.isFile() || current.ino !== stat.ino || current.mtimeMs !== stat.mtimeMs)
      continue;
    if (file === pendingCacheSweeps.get(root)?.newest) continue;
    const removed = await disk.unlink(file).then(
      () => true,
      () => false
    );
    if (removed) totalBytes -= stat.size;
  }

  for (const directory of subdirectories.reverse()) {
    if (await cacheDirectoryIsSafe(directory)) await disk.rmdir(directory).catch(() => {});
  }
}

function scheduleCacheEviction(root: string, target: string, maxBytes: number): void {
  const alreadyRunning = pendingCacheSweeps.has(root);
  pendingCacheSweeps.set(root, { newest: target, maxBytes });
  if (alreadyRunning) return;
  void (async () => {
    // Coalesce concurrent writes, then rescan if a write landed during this pass.
    let sweep: CacheSweep;
    do {
      sweep = pendingCacheSweeps.get(root)!;
      await evictCache(root, sweep).catch(() => {});
    } while (pendingCacheSweeps.get(root) !== sweep);
    pendingCacheSweeps.delete(root);
  })();
}

async function writeCache(root: string, target: string, bytes: Buffer): Promise<void> {
  const maxBytes = cacheMaxBytes();
  if (bytes.length === 0 || bytes.length > maxBytes) return;
  const directory = path.dirname(target);
  await ensureCacheDirectory(root, directory);
  const tmp = path.join(directory, randomUUID() + '.tmp');
  const file = await disk.open(tmp, 'wx');
  try {
    try {
      await file.writeFile(bytes);
    } finally {
      await file.close();
    }
    if (!(await cacheDirectoryIsSafe(directory))) return;
    await disk.rename(tmp, target);
    scheduleCacheEviction(root, target, maxBytes);
  } finally {
    if (await cacheDirectoryIsSafe(directory)) await disk.unlink(tmp).catch(() => {});
  }
}

const inFlightFetches = new Map<string, Promise<Buffer>>();

export async function fetchCachedWasmCdnBytes(relPath: string): Promise<{
  bytes: Buffer;
  contentType: string;
  cacheHit: boolean;
}> {
  const safe = sanitizeCdnRelPath(relPath);
  if (!safe) throw new Error('Invalid WASM CDN path.');

  const engineAsset = /^engine\/assets\/([^/]+)$/.exec(safe);
  if (engineAsset) {
    const installed = findInstalledWebRuntimeEngineAsset(engineAsset[1]);
    if (installed) {
      const bytes = await readCache(installed.filename, Infinity);
      if (bytes?.length === installed.size) {
        return { bytes, contentType: contentTypeForPath(safe), cacheHit: true };
      }
    }
  }

  const configuredRoot = path.resolve(getWasmCdnCacheRoot());
  const home = path.dirname(path.dirname(configuredRoot));
  const root = path.join(await disk.realpath(home).catch(() => home), 'cache', 'urhox-wasm');
  const target = path.resolve(root, safe);
  if (!target.startsWith(root + path.sep)) throw new Error('Unsafe WASM CDN cache path.');
  const cacheable = !target.toLowerCase().endsWith('.tmp');
  const immutable = isImmutableCdnAsset(safe);
  const cached =
    cacheable && (await readCache(target, immutable ? Infinity : DYNAMIC_CACHE_TTL_MS));
  if (cached) {
    return { bytes: cached, contentType: contentTypeForPath(safe), cacheHit: true };
  }

  let pending = inFlightFetches.get(target);
  if (!pending) {
    const upstreamUrl = OFFICIAL_WASM_CDN_ORIGIN + OFFICIAL_WASM_CDN_PREFIX + safe;
    pending = (async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
      try {
        const res = await fetch(upstreamUrl, {
          method: 'GET',
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error(`Upstream CDN HTTP ${res.status} for ${safe}`);
        }
        const buf = Buffer.from(await res.arrayBuffer());
        if (cacheable) await writeCache(root, target, buf).catch(() => {});
        return buf;
      } catch (err) {
        // Fall back to stale disk cache if offline.
        const stale = cacheable && (await readCache(target, Infinity));
        if (stale) return stale;
        throw err;
      } finally {
        clearTimeout(timer);
        inFlightFetches.delete(target);
      }
    })();
    inFlightFetches.set(target, pending);
  }

  const bytes = await pending;
  return {
    bytes,
    contentType: contentTypeForPath(safe),
    cacheHit: false,
  };
}

let cachedEngineResEntries: EngineResManifestEntry[] | null = null;

/**
 * Fetch the minimal engine-res manifest file entries referenced by TapTap Maker's
 * official welcome client package, cached locally so virtual packages boot cleanly.
 */
export async function getBaselineEngineResEntries(): Promise<EngineResManifestEntry[]> {
  if (cachedEngineResEntries) return cachedEngineResEntries;
  try {
    const latestBuf = await fetchCachedWasmCdnBytes('welcome/latest.json');
    const latest = JSON.parse(latestBuf.bytes.toString('utf8')) as {
      version?: string;
      client?: string;
    };
    if (latest.version && latest.client) {
      const manifestBuf = await fetchCachedWasmCdnBytes(
        `welcome/${latest.version}/manifest-${latest.client}.json`
      );
      const manifest = JSON.parse(manifestBuf.bytes.toString('utf8')) as {
        files?: Array<Record<string, unknown>>;
      };
      const entries = (manifest.files ?? [])
        .filter((f) => f && f.source === 'engine-res' && typeof f.uuid === 'string')
        .map((f) => ({
          uuid: String(f.uuid),
          ext: String(f.ext ?? ''),
          ...(typeof f.hash === 'string' ? { hash: f.hash } : {}),
          ...(typeof f.size === 'number' ? { size: f.size } : {}),
          ...(Array.isArray(f.groups) ? { groups: f.groups.map(String) } : {}),
          source: 'engine-res' as const,
          ...(Array.isArray(f.refs) ? { refs: f.refs.map(String) } : {}),
          fs_path: String(f.fs_path ?? ''),
        }));
      if (entries.length > 0) {
        cachedEngineResEntries = entries;
        return entries;
      }
    }
  } catch {
    // Allow callers to proceed even if upstream welcome manifest is unreachable.
  }
  return [];
}

export async function serveWasmCdnProxy(
  request: IncomingMessage,
  response: ServerResponse,
  relPath: string
): Promise<void> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  const safe = sanitizeCdnRelPath(relPath);
  if (!safe) {
    response.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
    response.end(JSON.stringify({ ok: false, error: 'Invalid WASM CDN path.' }));
    return;
  }
  try {
    const { bytes, contentType, cacheHit } = await fetchCachedWasmCdnBytes(safe);
    const immutable = isImmutableCdnAsset(safe);
    response.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': bytes.length,
      'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'X-Maker-Wasm-Cache': cacheHit ? 'hit' : 'miss',
      'X-Content-Type-Options': 'nosniff',
    });
    response.end(request.method === 'HEAD' ? undefined : bytes);
  } catch (error) {
    response.writeHead(502, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cross-Origin-Resource-Policy': 'same-origin',
    });
    response.end(
      JSON.stringify({
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      })
    );
  }
}
