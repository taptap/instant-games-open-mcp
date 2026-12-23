import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import { pipeline } from 'node:stream';
import {
  PLAYER_PREVIEW_GATEWAY,
  PLAYER_PREVIEW_TAG,
  type PreviewAuthMode,
} from './configuration.js';
import { ownedPreviewWorkspace } from './workspace.js';
import {
  ensureWebRuntimeDataAsset,
  loadLocalWebRuntimeBundle,
  rewriteEngineManifestForLocalWebRuntime,
  type LoadedWebRuntimeBundle,
} from './webRuntime.js';
import { createLiveDevHub, type LiveDevHub } from './liveDevWatcher.js';
import { LIVE_UI_OVERLAY_CSS, LIVE_UI_OVERLAY_JS } from './liveUiOverlay.js';

const MAX_LIVE_EDITS_BODY_BYTES = 1024 * 1024;
// Allow for browsers throttling background tab timers to one poll per minute.
const CLIENT_POLL_TIMEOUT_MS = 90_000;

function contentTypeForAsset(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.json')) return 'application/json';
  if (lower.endsWith('.wasm')) return 'application/wasm';
  if (lower.endsWith('.js') || lower.endsWith('.mjs'))
    return 'application/javascript; charset=utf-8';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.css')) return 'text/css; charset=utf-8';
  if (lower.endsWith('.html')) return 'text/html; charset=utf-8';
  return 'application/octet-stream';
}

export function readPreparedAssetMap(distRoot: string): Record<string, string> {
  const filename = path.join(distRoot, 'asset-map.json');
  const stat = fs.lstatSync(filename, { throwIfNoEntry: false });
  if (!stat) return {};
  if (!stat.isFile() || stat.isSymbolicLink() || fs.realpathSync(filename) !== filename)
    throw new Error('Invalid local preview asset map.');
  const parsed = JSON.parse(fs.readFileSync(filename, 'utf8')) as {
    schema?: unknown;
    files?: unknown;
  };
  if (
    parsed.schema !== 1 ||
    !parsed.files ||
    typeof parsed.files !== 'object' ||
    Array.isArray(parsed.files)
  ) {
    throw new Error('Invalid local preview asset map.');
  }
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(parsed.files as Record<string, unknown>)) {
    if (typeof value === 'string' && key && !/[/\\]/.test(key)) {
      result[key] = value;
    }
  }
  return result;
}

export function resolveMappedProjectRoot(
  source: string,
  explicitProjectRoot?: string
): string | undefined {
  if (explicitProjectRoot) return fs.realpathSync(explicitProjectRoot);
  const resolvedSource = fs.realpathSync(source);
  if (
    path.basename(resolvedSource) === 'source' &&
    path.basename(path.dirname(resolvedSource)) === '.maker-preview'
  ) {
    const candidate = path.dirname(path.dirname(resolvedSource));
    if (ownedPreviewWorkspace(candidate) === path.dirname(resolvedSource)) {
      return candidate;
    }
  }
  return undefined;
}

export interface PreviewAssetServer {
  url: string;
  screenshot(tab: unknown, signal?: AbortSignal): Promise<{ tabId: string; png: Buffer }>;
  close(): Promise<void>;
}

export class PreviewRestartRequired extends Error {}

export interface WebPreviewAssetOptions {
  hostname: string;
  port: number;
  playerHtml: string;
  authMode: PreviewAuthMode;
  game?: string;
  directConnectParams?: string;
  projectRoot?: string;
  webRuntimeDir?: string;
  enableLiveDev?: boolean;
  screenOrientation?: 'portrait' | 'landscape';
  onAllClientsClosed?: () => void;
  rebuild?: (activate: (source: string) => void) => Promise<void>;
  clientCloseGraceMs?: number;
}

// Resolve the complete allowlist again after each build. Never expose a directory tree.
function loadPreparedAssets(source: string, web?: WebPreviewAssetOptions, projectRoot?: string) {
  const root = fs.realpathSync(path.join(source, 'dist'));
  const assetMap = readPreparedAssetMap(root);
  const mappedProjectRoot = resolveMappedProjectRoot(source, projectRoot ?? web?.projectRoot);
  const files = new Map<string, string>();
  const allow = (relative: string): void => {
    const filename = path.resolve(root, relative);
    if (
      !filename.startsWith(root + path.sep) ||
      fs.realpathSync(filename) !== filename ||
      !fs.statSync(filename).isFile()
    )
      throw new Error('Invalid local preview asset.');
    files.set(relative.split(path.sep).join('/'), filename);
  };
  const allowAsset = (name: string): void => {
    const relative = 'assets/' + name;
    const distFilename = path.resolve(root, relative);
    if (
      distFilename.startsWith(root + path.sep) &&
      fs.lstatSync(distFilename, { throwIfNoEntry: false })
    ) {
      allow(relative);
      return;
    }
    const mappedRelative = assetMap[name];
    if (mappedRelative && mappedProjectRoot) {
      const mappedFilename = path.resolve(mappedProjectRoot, mappedRelative);
      if (
        !mappedFilename.startsWith(mappedProjectRoot + path.sep) ||
        fs.realpathSync(mappedFilename) !== mappedFilename ||
        !fs.statSync(mappedFilename).isFile()
      ) {
        throw new Error('Invalid local preview asset.');
      }
      files.set(relative, mappedFilename);
      return;
    }
    throw new Error('Invalid local preview asset.');
  };
  allow('latest.json');
  const latest = JSON.parse(fs.readFileSync(files.get('latest.json')!, 'utf8'));
  if (
    typeof latest.version !== 'string' ||
    !/^[^/\\]+$/.test(latest.version) ||
    typeof latest.client !== 'string' ||
    !/^[a-f0-9]+$/i.test(latest.client)
  )
    throw new Error('Invalid preview version.');
  const manifestName = latest.version + '/manifest-' + latest.client + '.json';
  allow(manifestName);
  const manifest = JSON.parse(fs.readFileSync(files.get(manifestName)!, 'utf8'));
  if (
    manifest.target !== 'client' ||
    !Array.isArray(manifest.files) ||
    manifest.files.length > 100000
  )
    throw new Error('Invalid preview client manifest.');
  for (const file of manifest.files) {
    if (file.source && file.source !== 'project') continue;
    const name = file.uuid + '-' + file.hash + file.ext;
    if (
      typeof file.uuid !== 'string' ||
      typeof file.hash !== 'string' ||
      typeof file.ext !== 'string' ||
      /[/\\]/.test(name)
    )
      throw new Error('Invalid preview asset name.');
    allowAsset(name);
  }
  if (fs.existsSync(path.join(root, 'project.json'))) allow('project.json');

  let engineManifestKey: string | undefined;
  // Web previews also serve the engine and version manifests.
  if (web) {
    if (typeof latest.engine !== 'string' || !/^[a-f0-9]+$/i.test(latest.engine))
      throw new Error('Invalid Web preview engine manifest.');
    if (web.authMode === 'player' && !web.game)
      throw new Error('Web player preview requires a valid engine project ID.');
    engineManifestKey = latest.version + '/engine-' + latest.engine + '.json';
    allow(engineManifestKey);
    allow(latest.version + '/version.json');
    allow(latest.version + '/project.json');
  }
  return { files, engineManifestKey, mappedProjectRoot };
}

// Only the prepared client manifest and its local files are exposed, never source or credentials.
export async function startPreviewAssetServer(
  source: string,
  signal?: AbortSignal,
  web?: WebPreviewAssetOptions,
  projectRoot?: string
): Promise<PreviewAssetServer> {
  if (signal?.aborted) throw new Error('CANCELLED');
  const prepared = loadPreparedAssets(source, web, projectRoot);
  const { mappedProjectRoot } = prepared;
  let { files, engineManifestKey } = prepared;
  const webRuntimeBundle: LoadedWebRuntimeBundle | undefined = web?.webRuntimeDir
    ? loadLocalWebRuntimeBundle(web.webRuntimeDir)
    : undefined;
  const liveDevHub: LiveDevHub | undefined =
    web && web.enableLiveDev !== false && mappedProjectRoot
      ? createLiveDevHub(mappedProjectRoot, files.values())
      : undefined;
  let rebuilding: Promise<void> | undefined;
  let buildNumber = 0;
  const prefix = web ? '/game/' : '/' + randomBytes(32).toString('hex') + '/';
  let host = '';
  let playerSearch = '';
  let closing: Promise<void> | undefined;
  const lastClientPollByTab = new Map<string, number>();
  // Only the supervisor starts a capture. Keep it out of replayable command history.
  let capture:
    | {
        id: string;
        tabId: string;
        resolve: (png: Buffer) => void;
        reject: (error: Error) => void;
        upload?: http.IncomingMessage;
      }
    | undefined;
  const pruneInactiveClientTabs = (now = performance.now()): void => {
    for (const [tabId, lastPoll] of lastClientPollByTab) {
      if (now - lastPoll >= CLIENT_POLL_TIMEOUT_MS) lastClientPollByTab.delete(tabId);
    }
  };
  const clientCloseGraceMs = Math.max(0, web?.clientCloseGraceMs ?? 1200);
  let idleCloseTimer: NodeJS.Timeout | undefined;
  const cancelIdleClose = (): void => {
    if (idleCloseTimer) {
      clearTimeout(idleCloseTimer);
      idleCloseTimer = undefined;
    }
  };
  const scheduleIdleClose = (): void => {
    if (!web?.onAllClientsClosed || closing || lastClientPollByTab.size > 0) return;
    cancelIdleClose();
    idleCloseTimer = setTimeout(() => {
      idleCloseTimer = undefined;
      if (!closing && lastClientPollByTab.size === 0) {
        web.onAllClientsClosed?.();
      }
    }, clientCloseGraceMs);
    idleCloseTimer.unref?.();
  };
  const readClientTabId = (rawUrl: string | undefined): string => {
    try {
      const parsed = new URL(rawUrl || '/', 'http://localhost');
      const tabId = parsed.searchParams.get('tabId')?.trim() ?? '';
      return tabId.length > 0 && tabId.length <= 128 ? tabId : '';
    } catch {
      return '';
    }
  };
  const serveLocalFile = (
    request: http.IncomingMessage,
    response: http.ServerResponse,
    filename: string,
    immutable = false
  ): void => {
    let descriptor: number | undefined;
    try {
      if (fs.realpathSync(filename) !== filename) throw new Error('Asset changed.');
      descriptor = fs.openSync(filename, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
      const stat = fs.fstatSync(descriptor);
      if (!stat.isFile()) throw new Error('Asset is not a file.');
      let start = 0;
      let end = stat.size - 1;
      if (request.headers.range) {
        const match = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range);
        start = match ? Number(match[1]) : NaN;
        end = match?.[2] ? Math.min(Number(match[2]), end) : end;
        if (
          !Number.isSafeInteger(start) ||
          !Number.isSafeInteger(end) ||
          start > end ||
          start < 0
        ) {
          fs.closeSync(descriptor);
          descriptor = undefined;
          response.writeHead(416, { 'Content-Range': 'bytes */' + stat.size }).end();
          return;
        }
        response.statusCode = 206;
        response.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
      }
      if (immutable) {
        response.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      }
      response.setHeader('Accept-Ranges', 'bytes');
      response.setHeader('Content-Length', Math.max(0, end - start + 1));
      response.setHeader('Content-Type', contentTypeForAsset(filename));
      if (request.method === 'HEAD' || stat.size === 0) {
        fs.closeSync(descriptor);
        descriptor = undefined;
        response.end();
      } else {
        const stream = fs.createReadStream(filename, {
          fd: descriptor,
          autoClose: true,
          start,
          end,
        });
        descriptor = undefined;
        pipeline(stream, response, () => {});
      }
    } catch {
      if (descriptor !== undefined) fs.closeSync(descriptor);
      if (!response.headersSent) response.writeHead(404).end();
      else response.destroy();
    }
  };
  const server = http.createServer((request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    const pathname = (request.url || '').split('?')[0];
    const origin = request.headers.origin;
    const site = request.headers['sec-fetch-site'];
    const mode = request.headers['sec-fetch-mode'];
    const dest = request.headers['sec-fetch-dest'];
    const isTopLevelDocNav =
      Boolean(web) &&
      pathname === '/' &&
      (request.method === 'GET' || request.method === 'HEAD') &&
      mode === 'navigate' &&
      dest === 'document';
    const foreign = web
      ? (origin && origin !== 'http://' + host) ||
        (site &&
          site !== 'same-origin' &&
          site !== 'none' &&
          !(isTopLevelDocNav && (site === 'cross-site' || site === 'same-site')))
      : origin || site;
    if (request.headers.host !== host || foreign) {
      response.writeHead(403).end();
      return;
    }
    const allowLivePost =
      request.method === 'POST' &&
      ((Boolean(web) && pathname === '/ui-live/leave') ||
        (Boolean(web && liveDevHub) &&
          (pathname === '/ui-live/edits' ||
            pathname === '/ui-live/snapshot' ||
            pathname === '/ui-live/cmd' ||
            pathname === '/ui-live/rebuild' ||
            pathname === '/ui-live/screenshot')));
    const allowLiveDelete =
      Boolean(web && liveDevHub) && request.method === 'DELETE' && pathname === '/ui-live/edits';
    if (
      request.method !== 'GET' &&
      request.method !== 'HEAD' &&
      !allowLivePost &&
      !allowLiveDelete
    ) {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    if (web) {
      response.setHeader('Referrer-Policy', 'no-referrer');
      response.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
      response.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
      response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      response.setHeader('X-Frame-Options', 'DENY');
      if (pathname === '/env.json') {
        response.setHeader('Content-Type', 'application/json');
        response.end(request.method === 'HEAD' ? undefined : JSON.stringify({ env: 'production' }));
        return;
      }
      if (pathname === '/web-runtime/live-ui/overlay.css' && !closing) {
        const body = Buffer.from(LIVE_UI_OVERLAY_CSS, 'utf8');
        response.setHeader('Content-Type', 'text/css; charset=utf-8');
        response.setHeader('Content-Length', body.length);
        response.end(request.method === 'HEAD' ? undefined : body);
        return;
      }
      if (pathname === '/web-runtime/live-ui/overlay.js' && !closing) {
        const body = Buffer.from(LIVE_UI_OVERLAY_JS, 'utf8');
        response.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        response.setHeader('Content-Length', body.length);
        response.end(request.method === 'HEAD' ? undefined : body);
        return;
      }
      const sendJson = (payload: unknown, statusCode = 200): void => {
        const body = Buffer.from(JSON.stringify(payload), 'utf8');
        response.writeHead(statusCode, {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Length': String(body.length),
        });
        response.end(request.method === 'HEAD' ? undefined : body);
      };
      const readBody = (maxBytes: number, onRead: (body: Buffer) => void): void => {
        let bytes = 0;
        const chunks: Buffer[] = [];
        let failed = false;
        request.on('data', (chunk: Buffer) => {
          if (failed) return;
          bytes += chunk.length;
          if (bytes > maxBytes) {
            failed = true;
            response.writeHead(413).end();
            request.destroy();
            return;
          }
          chunks.push(chunk);
        });
        request.on('end', () => {
          if (failed || closing || response.writableEnded) return;
          try {
            onRead(Buffer.concat(chunks));
          } catch (error) {
            sendJson(
              {
                ok: false,
                error: error instanceof Error ? error.message : 'Invalid JSON payload.',
              },
              400
            );
          }
        });
      };
      const readJsonBody = (maxBytes: number, onParsed: (parsed: unknown) => void): void => {
        readBody(maxBytes, (body) => onParsed(JSON.parse(body.toString('utf8'))));
      };
      if (liveDevHub && !closing && pathname === '/ui-live/screenshot') {
        const pending = capture;
        if (
          request.method !== 'POST' ||
          !pending ||
          pending.upload ||
          pending.tabId !== readClientTabId(request.url) ||
          request.headers['x-maker-capture'] !== pending.id
        ) {
          response.writeHead(409).end();
          return;
        }
        const maxBytes = 68 * 1024 * 1024; // 4096 x 4096 RGBA plus PNG overhead
        const length = Number(request.headers['content-length']);
        if (
          request.headers['content-type'] !== 'image/png' ||
          !Number.isSafeInteger(length) ||
          length <= 0 ||
          length > maxBytes
        ) {
          pending.reject(
            new Error(
              'Web canvas capture failed. Check that the game is visible and at most 4096x4096.'
            )
          );
          response.writeHead(400).end();
          return;
        }
        pending.upload = request;
        request.on('error', pending.reject);
        readBody(maxBytes, (png) => {
          if (pending !== capture) return response.writeHead(409).end();
          pending.resolve(png);
          response.writeHead(204).end();
        });
        return;
      }
      if (!closing && pathname === '/ui-live/leave') {
        pruneInactiveClientTabs();
        const tabId = readClientTabId(request.url);
        if (tabId) {
          lastClientPollByTab.delete(tabId);
          if (capture?.tabId === tabId) capture.reject(new Error('Web preview tab closed.'));
          liveDevHub?.removeSnapshot(tabId);
        }
        scheduleIdleClose();
        response.writeHead(204).end();
        return;
      }
      if (liveDevHub && !closing && pathname === '/ui-live/rebuild') {
        if (request.method !== 'POST') return sendJson({ ok: false }, 405);
        if (origin !== 'http://' + host || request.headers['x-maker-rebuild'] !== '1')
          return sendJson({ ok: false }, 403);
        if (!web.rebuild || !mappedProjectRoot) return sendJson({ ok: false }, 409);
        if (!rebuilding) {
          const rebuild = web.rebuild;
          const baseline = liveDevHub.beginBuild();
          rebuilding = Promise.resolve()
            .then(() =>
              rebuild((stagedSource) => {
                if (closing || signal?.aborted) throw new Error('CANCELLED');
                const next = loadPreparedAssets(stagedSource, web, projectRoot);
                if (!next.mappedProjectRoot || next.mappedProjectRoot !== mappedProjectRoot)
                  throw new Error('Preview project changed.');
                liveDevHub.activateBuild(baseline, next.files.values());
                files = next.files;
                engineManifestKey = next.engineManifestKey;
                buildNumber++;
              })
            )
            .finally(() => {
              rebuilding = undefined;
            });
        }
        response.setTimeout(360000);
        void rebuilding.then(
          () => sendJson({ ok: true }),
          (error) =>
            error instanceof PreviewRestartRequired
              ? sendJson(
                  {
                    ok: false,
                    restartRequired: true,
                    error: '预览配置已变更，请从控制台重新启动 Web 预览。',
                  },
                  409
                )
              : sendJson({ ok: false, error: '重新构建失败，请查看本地预览日志后重试。' }, 500)
        );
        return;
      }
      if (liveDevHub && !closing && pathname === '/ui-live/events') {
        const parsedUrl = new URL(request.url || '/ui-live/events', 'http://localhost');
        const tabId = readClientTabId(request.url);
        if (tabId) {
          const now = performance.now();
          pruneInactiveClientTabs(now);
          if (lastClientPollByTab.has(tabId) || lastClientPollByTab.size < 64)
            lastClientPollByTab.set(tabId, now);
          cancelIdleClose();
        }
        const since = Number(parsedUrl.searchParams.get('since') || '0');
        const rawCmdSince = parsedUrl.searchParams.get('cmdSince');
        const cmdSince = rawCmdSince === null ? undefined : Number(rawCmdSince);
        sendJson({
          ...liveDevHub.eventsSince(since, cmdSince, tabId),
          ...(web.rebuild ? { buildNumber, rebuilding: Boolean(rebuilding) } : {}),
          captureId: capture && capture.tabId === tabId ? capture.id : undefined,
        });
        return;
      }
      if (liveDevHub && !closing && pathname === '/ui-live/snapshot') {
        if (request.method === 'POST') {
          readJsonBody(4 * 1024 * 1024, (parsed) => {
            sendJson(liveDevHub!.updateSnapshot(parsed));
          });
          return;
        }
        const query = new URL(request.url || '/', 'http://localhost').searchParams;
        const tab = query.get('tab');
        const afterFile = query.get('afterFile');
        const snapshots = new Map(liveDevHub.getSnapshots().map((item) => [item.tabId, item]));
        pruneInactiveClientTabs();
        const tabs: (string | undefined)[] = [...lastClientPollByTab.keys()];
        // Preserve the single anonymous snapshot used by clients without tab IDs.
        if (tabs.length === 0 && snapshots.has(undefined)) tabs.push(undefined);
        const selectedTab = tab ?? (tabs.length === 1 ? tabs[0] : undefined);
        const snap = tabs.includes(selectedTab) ? snapshots.get(selectedTab) : undefined;
        sendJson({
          ok: true,
          available: Boolean(snap),
          ...snap,
          tabs: tabs.map((tabId) => ({
            tabId,
            updatedAt: snapshots.get(tabId)?.updatedAt,
            viewport: snapshots.get(tabId)?.viewport,
          })),
          fileRevision: afterFile ? liveDevHub.latestFileRevision(afterFile) : undefined,
        });
        return;
      }
      if (liveDevHub && !closing && pathname === '/ui-live/cmd') {
        if (request.method !== 'POST') {
          response.writeHead(405, { Allow: 'POST' }).end();
          return;
        }
        readJsonBody(256 * 1024, (parsed) => {
          sendJson(liveDevHub!.enqueueCommand(parsed));
        });
        return;
      }
      if (liveDevHub && !closing && pathname === '/ui-live/edits') {
        if (request.method === 'DELETE') {
          sendJson(liveDevHub.clearEdits());
          return;
        }
        if (request.method === 'POST') {
          readJsonBody(MAX_LIVE_EDITS_BODY_BYTES, (parsed) => {
            const draft = parsed as { edits?: unknown; baseSavedAt?: unknown } | null;
            if (
              draft?.baseSavedAt !== undefined &&
              draft.baseSavedAt !== (liveDevHub!.readEdits()?.savedAt ?? null)
            ) {
              sendJson({ ok: false, error: 'Saved UI edits changed in another session.' }, 409);
              return;
            }
            sendJson(liveDevHub!.saveEdits(draft?.edits));
          });
          return;
        }
        const existing = liveDevHub.readEdits();
        sendJson(existing ?? { schema: 1, edits: [], prompt: '' });
        return;
      }
      if (pathname === '/' && !closing) {
        cancelIdleClose();
        if (request.url === '/') {
          response.writeHead(302, { Location: '/' + playerSearch }).end();
          return;
        }
        if (request.url !== '/' + playerSearch) {
          response.writeHead(400).end();
          return;
        }
        response.setHeader('Content-Type', 'text/html; charset=utf-8');
        response.end(request.method === 'HEAD' ? undefined : web.playerHtml);
        return;
      }
      if (webRuntimeBundle && !closing && pathname.startsWith('/web-runtime/')) {
        if (pathname === '/web-runtime/shell/src/index.min.js') {
          const body = Buffer.from(webRuntimeBundle.indexJsContent, 'utf8');
          response.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          response.setHeader('Content-Length', body.length);
          response.end(request.method === 'HEAD' ? undefined : body);
          return;
        }
        if (pathname.startsWith('/web-runtime/shell/')) {
          const shellRel = pathname.slice('/web-runtime/shell/'.length);
          const shellFile = webRuntimeBundle.shellFiles.get(shellRel);
          if (!shellFile) {
            response.writeHead(404).end();
            return;
          }
          serveLocalFile(request, response, shellFile, false);
          return;
        }
        if (pathname === '/web-runtime/engine/stable.json') {
          serveLocalFile(request, response, webRuntimeBundle.stableJsonPath, false);
          return;
        }
        if (pathname === '/web-runtime/engine/' + webRuntimeBundle.manifestRoutePath) {
          serveLocalFile(request, response, webRuntimeBundle.manifestPath, true);
          return;
        }
        if (pathname.startsWith('/web-runtime/engine/assets/')) {
          const assetName = pathname.slice('/web-runtime/engine/assets/'.length);
          const assetEntry = webRuntimeBundle.engineAssets.get(assetName);
          if (!assetEntry) {
            response.writeHead(404).end();
            return;
          }
          if (fs.existsSync(assetEntry.path)) {
            serveLocalFile(request, response, assetEntry.path, true);
            return;
          }
          // Single-flight lazy cache download for UrhoXRuntime.data (Safari / non-OPFS fallback)
          request.setTimeout(300000);
          response.setTimeout(300000);
          const bundleDir = webRuntimeBundle.directory;
          void ensureWebRuntimeDataAsset(bundleDir, assetEntry.file, signal)
            .then((resolvedPath) => {
              if (closing || response.writableEnded || response.destroyed) return;
              serveLocalFile(request, response, resolvedPath, true);
            })
            .catch(() => {
              if (!response.headersSent && !response.writableEnded && !response.destroyed) {
                response.writeHead(502).end();
              } else if (!response.destroyed) {
                response.destroy();
              }
            });
          return;
        }
        response.writeHead(404).end();
        return;
      }
    }
    const routeRel = pathname.startsWith(prefix) ? pathname.slice(prefix.length) : undefined;
    const filename = routeRel ? files.get(routeRel) : undefined;
    if (!filename || closing) {
      response.writeHead(404).end();
      return;
    }
    if (web && webRuntimeBundle && engineManifestKey && routeRel === engineManifestKey) {
      try {
        if (fs.realpathSync(filename) !== filename) throw new Error('Asset changed.');
        const raw = fs.readFileSync(filename, 'utf8');
        const rewritten = rewriteEngineManifestForLocalWebRuntime(
          raw,
          'http://' + host + '/web-runtime/engine/'
        );
        const body = Buffer.from(rewritten, 'utf8');
        response.setHeader('Content-Type', 'application/json');
        response.setHeader('Content-Length', body.length);
        response.end(request.method === 'HEAD' ? undefined : body);
        return;
      } catch {
        if (!response.headersSent) response.writeHead(404).end();
        return;
      }
    }
    serveLocalFile(request, response, filename, false);
  });
  server.maxConnections = 32;
  server.requestTimeout = web ? 300000 : 10000;
  server.headersTimeout = 5000;
  server.keepAliveTimeout = 1000;
  server.setTimeout(web ? 300000 : 30000, (socket) => socket.destroy());
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(web?.port ?? 0, '127.0.0.1', () => {
        server.removeListener('error', reject);
        resolve();
      });
    });
  } catch (error) {
    liveDevHub?.close();
    throw error;
  }
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Preview assets did not start.');
  host = (web?.hostname ?? '127.0.0.1') + ':' + address.port;
  if (web) {
    const params: Record<string, string> =
      web.authMode === 'player'
        ? {
            // A loopback HTTP page needs useSSL=1 to reach the production WSS login gateway.
            game_url: 'http://' + host + prefix,
            game: web.game!,
            tag: PLAYER_PREVIEW_TAG,
            production: '',
            server: PLAYER_PREVIEW_GATEWAY,
            useSSL: '1',
          }
        : web.directConnectParams
          ? {
              // Web DirectConnectStep routes through ws-gate-pd.spark.xd.com/<pod_ip>/<ws_port> with port=0,
              // so a loopback HTTP page needs useSSL=1 to build wss://.../ without appending :0.
              game_url: 'http://' + host + prefix,
              production: '',
              server: 'entrance-new-pd.spark.xd.com',
              tag: PLAYER_PREVIEW_TAG,
              useSSL: '1',
              directConnectParams: web.directConnectParams,
            }
          : {
              game_url: 'http://' + host + prefix,
            };
    if (web.screenOrientation === 'portrait') {
      params.screen_orientation = 'portrait';
    }
    playerSearch = '?' + new URLSearchParams(params).toString();
  }
  const clearCapture = () => {
    const upload = capture?.upload;
    capture = undefined;
    if (upload && !upload.complete) upload.destroy();
  };
  const screenshot: PreviewAssetServer['screenshot'] = async (tab, signal) => {
    if (!liveDevHub || closing) throw new Error('No active Web preview.');
    if (capture) throw new Error('A Web screenshot is already in progress.');
    if (signal?.aborted) throw new Error('CANCELLED');
    pruneInactiveClientTabs();
    if (tab === undefined && lastClientPollByTab.size > 1)
      throw new Error('Several Web tabs are online. Use preview ui tree and pass --tab <id>.');
    const tabId = tab === undefined ? lastClientPollByTab.keys().next().value : tab;
    if (
      typeof tabId !== 'string' ||
      !/^[a-f0-9-]{36}$/.test(tabId) ||
      !lastClientPollByTab.has(tabId)
    )
      throw new Error('No matching Web preview tab. Open the game and check preview ui tree.');
    const cancel = () => capture?.reject(new Error('CANCELLED'));
    const timer = setTimeout(
      () =>
        capture?.reject(new Error('TIMEOUT: Bring the Web game tab to the foreground and retry.')),
      8000
    );
    signal?.addEventListener('abort', cancel, { once: true });
    try {
      const png = await new Promise<Buffer>((resolve, reject) => {
        capture = { id: randomUUID(), tabId, resolve, reject };
      });
      return { tabId, png };
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      clearCapture();
    }
  };
  const close = (): Promise<void> => {
    if (!closing) {
      capture?.reject(new Error('CANCELLED: Web preview closed.'));
      cancelIdleClose();
      lastClientPollByTab.clear();
      signal?.removeEventListener('abort', onAbort);
      liveDevHub?.close();
      const drained = new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
      closing = Promise.allSettled([drained, rebuilding]).then(() => undefined);
    }
    return closing;
  };
  const onAbort = (): void => {
    void close();
  };
  signal?.addEventListener('abort', onAbort, { once: true });
  if (signal?.aborted) {
    await close();
    throw new Error('CANCELLED');
  }
  return { url: 'http://' + host + prefix, screenshot, close };
}
