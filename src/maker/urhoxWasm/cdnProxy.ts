import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { getMakerHome } from '../storage.js';

export const OFFICIAL_WASM_CDN_ORIGIN = 'https://tapcode-sce.spark.xd.com';
export const OFFICIAL_WASM_CDN_PREFIX = '/src/';
export const LOCAL_WASM_CDN_ROUTE_PREFIX = '/api/urhox-wasm/cdn/';

const ALLOWED_PATH_RE = /^[A-Za-z0-9_./@-]{1,260}$/;
const DYNAMIC_CACHE_TTL_MS = 60_000;
const FETCH_TIMEOUT_MS = 30_000;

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
    normalized.includes('//')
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

function cacheFilePath(relPath: string): string {
  const root = getWasmCdnCacheRoot();
  const full = path.resolve(root, ...relPath.split('/'));
  if (!full.startsWith(root + path.sep)) {
    throw new Error('Unsafe WASM CDN cache path.');
  }
  return full;
}

const inFlightFetches = new Map<string, Promise<Buffer>>();

export async function fetchCachedWasmCdnBytes(relPath: string): Promise<{
  bytes: Buffer;
  contentType: string;
  cacheHit: boolean;
}> {
  const safe = sanitizeCdnRelPath(relPath);
  if (!safe) throw new Error('Invalid WASM CDN path.');

  const target = cacheFilePath(safe);
  const immutable = isImmutableCdnAsset(safe);

  try {
    const st = fs.statSync(target);
    if (st.isFile() && st.size > 0) {
      const ageMs = Date.now() - st.mtimeMs;
      if (immutable || ageMs < DYNAMIC_CACHE_TTL_MS) {
        return {
          bytes: fs.readFileSync(target),
          contentType: contentTypeForPath(safe),
          cacheHit: true,
        };
      }
    }
  } catch {
    // Cache miss; fetch upstream below.
  }

  let pending = inFlightFetches.get(safe);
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
        fs.mkdirSync(path.dirname(target), { recursive: true });
        const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
        fs.writeFileSync(tmp, buf);
        try {
          fs.renameSync(tmp, target);
        } catch {
          try {
            fs.copyFileSync(tmp, target);
            fs.unlinkSync(tmp);
          } catch {
            // Best-effort cache write; return fetched bytes anyway.
          }
        }
        return buf;
      } catch (err) {
        // Fall back to stale disk cache if offline.
        try {
          if (fs.statSync(target).isFile()) {
            return fs.readFileSync(target);
          }
        } catch {
          // No stale cache available.
        }
        throw err;
      } finally {
        clearTimeout(timer);
        inFlightFetches.delete(safe);
      }
    })();
    inFlightFetches.set(safe, pending);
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
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'Access-Control-Allow-Origin': '*',
      'X-Maker-Wasm-Cache': cacheHit ? 'hit' : 'miss',
      'X-Content-Type-Options': 'nosniff',
    });
    response.end(request.method === 'HEAD' ? undefined : bytes);
  } catch (error) {
    response.writeHead(502, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cross-Origin-Resource-Policy': 'cross-origin',
    });
    response.end(
      JSON.stringify({
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      })
    );
  }
}
