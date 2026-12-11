import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { pipeline } from 'node:stream';
import {
  PLAYER_PREVIEW_GATEWAY,
  PLAYER_PREVIEW_TAG,
  type PreviewAuthMode,
} from './configuration.js';
import { ownedPreviewWorkspace } from './workspace.js';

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
  close(): Promise<void>;
}

export interface WebPreviewAssetOptions {
  hostname: string;
  port: number;
  playerHtml: string;
  authMode: PreviewAuthMode;
  game?: string;
  directConnectParams?: string;
  projectRoot?: string;
}

// Only the prepared client manifest and its local files are exposed, never source or credentials.
export async function startPreviewAssetServer(
  source: string,
  signal?: AbortSignal,
  web?: WebPreviewAssetOptions,
  projectRoot?: string
): Promise<PreviewAssetServer> {
  if (signal?.aborted) throw new Error('CANCELLED');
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

  if (web) {
    if (typeof latest.engine !== 'string' || !/^[a-f0-9]+$/i.test(latest.engine))
      throw new Error('Invalid Web preview engine manifest.');
    if (web.authMode === 'player' && !web.game)
      throw new Error('Web player preview requires a valid engine project ID.');
    allow(latest.version + '/engine-' + latest.engine + '.json');
    allow(latest.version + '/version.json');
    allow(latest.version + '/project.json');
  }
  const prefix = web ? '/game/' : '/' + randomBytes(32).toString('hex') + '/';
  let host = '';
  let playerSearch = '';
  let closing: Promise<void> | undefined;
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
    if (request.method !== 'GET' && request.method !== 'HEAD') {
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
      if (pathname === '/' && !closing) {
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
    }
    const filename = pathname.startsWith(prefix)
      ? files.get(pathname.slice(prefix.length))
      : undefined;
    if (!filename || closing) {
      response.writeHead(404).end();
      return;
    }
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
      response.setHeader('Accept-Ranges', 'bytes');
      response.setHeader('Content-Length', Math.max(0, end - start + 1));
      response.setHeader(
        'Content-Type',
        filename.endsWith('.json') ? 'application/json' : 'application/octet-stream'
      );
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
  });
  server.maxConnections = 32;
  server.requestTimeout = 10000;
  server.headersTimeout = 5000;
  server.keepAliveTimeout = 1000;
  server.setTimeout(30000, (socket) => socket.destroy());
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(web?.port ?? 0, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolve();
    });
  });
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
    playerSearch = '?' + new URLSearchParams(params).toString();
  }
  const close = (): Promise<void> => {
    if (!closing) {
      signal?.removeEventListener('abort', onAbort);
      closing = new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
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
  return { url: 'http://' + host + prefix, close };
}
