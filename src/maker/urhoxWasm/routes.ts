import { WasmPreviewError } from './previewError.js';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { SvgAssetSpec } from '../svgEditor/controls.js';
import { SvgStoreError } from '../svgEditor/model.js';
import {
  MAKER_WASM_MOUNT_BOARDS_MAX,
  normalizeWasmMountPath,
  type SvgWasmMountBoard,
  type SvgWasmMountedBoardReceipt,
} from '../svgEditor/pluginProtocol.js';
import { MAKER_WASM_BRIDGE_MODULE } from './bridgeLua.js';
import { LOCAL_WASM_CDN_ROUTE_PREFIX, serveWasmCdnProxy } from './cdnProxy.js';
import { renderUrhoXWasmPlayerHtml } from './playerPage.js';
import {
  MAX_WASM_DRAFT_BYTES,
  readWasmExtraFiles,
  type CreateProjectEntryWasmSessionInput,
  type CreateWasmSessionInput,
  type UrhoXWasmSessionManager,
} from './virtualPackage.js';

export const URHOX_WASM_PLAYER_PATH = '/urhox-wasm/player';
export const URHOX_WASM_SESSIONS_PREFIX = '/api/urhox-wasm/sessions';

type SavedCanvasArtboard = {
  title: string;
  svg: string;
  spec?: SvgAssetSpec;
  contentHash?: string;
};

export interface UrhoXWasmRouteContext {
  origin: string;
  sessions: UrhoXWasmSessionManager;
  resolveProjectRoot: (projectKey: string) => string | undefined;
  readCanvasArtboards?: (options: {
    projectKey?: string;
    canvasId: string;
    nodeIds: readonly string[];
    maxSvgBytes?: number;
  }) => Promise<ReadonlyMap<string, SavedCanvasArtboard>>;
}

const MAX_SESSION_BODY_BYTES = 12 * 1024 * 1024;

function pathList(input: unknown): string[] | undefined {
  if (input === undefined) return undefined;
  if (
    !Array.isArray(input) ||
    input.length > 256 ||
    input.some((item) => typeof item !== 'string')
  ) {
    throw new WasmPreviewError('资源范围必须是相对路径数组。');
  }
  return input;
}

function mountBoardList(input: unknown): SvgWasmMountBoard[] {
  if (input === undefined) return [];
  if (!Array.isArray(input)) throw new WasmPreviewError('mountBoards 必须是数组。');
  if (input.length > MAKER_WASM_MOUNT_BOARDS_MAX) {
    throw new WasmPreviewError(`mountBoards 最多挂载 ${MAKER_WASM_MOUNT_BOARDS_MAX} 张画板。`);
  }

  const prefixes = new Set<string>();
  return input.map((item: unknown) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new WasmPreviewError('mountBoards 条目格式无效。');
    }
    const {
      nodeId,
      fsPathPrefix: rawPrefix,
      particleDir: rawParticleDir,
    } = item as Record<string, unknown>;
    if (typeof nodeId !== 'string' || !nodeId.trim() || nodeId.length > 64) {
      throw new WasmPreviewError('mountBoards 缺少有效的 nodeId。');
    }
    const fsPathPrefix = normalizeWasmMountPath(rawPrefix);
    if (!fsPathPrefix) {
      throw new WasmPreviewError('mountBoards 缺少有效的 fsPathPrefix。');
    }
    const particleDir = normalizeWasmMountPath(rawParticleDir);
    if (rawParticleDir !== undefined && !particleDir) {
      throw new WasmPreviewError('mountBoards 缺少有效的 particleDir。');
    }
    if (prefixes.has(fsPathPrefix)) {
      throw new WasmPreviewError(`重复的画板挂载路径前缀：${fsPathPrefix}`);
    }
    prefixes.add(fsPathPrefix);
    return { nodeId: nodeId.trim(), fsPathPrefix, particleDir };
  });
}

function sendJson(
  response: ServerResponse,
  status: number,
  payload: unknown,
  extraHeaders?: Record<string, string>
): void {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Cross-Origin-Resource-Policy': 'cross-origin',
    ...extraHeaders,
  });
  response.end(JSON.stringify(payload));
}

async function readJsonBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] ?? '')) {
    throw new WasmPreviewError('请求体必须为 application/json。');
  }
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_SESSION_BODY_BYTES) {
      throw new WasmPreviewError('Request payload exceeds 12 MiB limit.');
    }
    chunks.push(buf);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new WasmPreviewError('请求体必须为有效的 JSON。');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new WasmPreviewError('Request body must be a JSON object.');
  }
  return parsed as Record<string, unknown>;
}

export async function handleUrhoXWasmRoute(
  request: IncomingMessage,
  response: ServerResponse,
  pathname: string,
  url: URL,
  context: UrhoXWasmRouteContext
): Promise<boolean> {
  // 1. Official CDN reverse proxy with local disk caching
  if (pathname.startsWith(LOCAL_WASM_CDN_ROUTE_PREFIX)) {
    const rel = pathname.slice(LOCAL_WASM_CDN_ROUTE_PREFIX.length);
    await serveWasmCdnProxy(request, response, rel);
    return true;
  }

  // 2. Hosted UrhoX WASM H5 player page
  if (pathname === URHOX_WASM_PLAYER_PATH) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return true;
    }
    const sessionId = url.searchParams.get('session') ?? '';
    const session = sessionId ? context.sessions.get(sessionId) : undefined;
    const isEmbed = url.searchParams.get('embed') === '1';
    const html = renderUrhoXWasmPlayerHtml({
      title: session?.title ?? 'UrhoX WASM 预览',
      sessionId: session?.id,
      effects: session?.effects,
      embed: isEmbed,
    });
    const headers: Record<string, string> = {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'credentialless',
      'Content-Security-Policy': [
        "default-src 'self' blob: data:",
        "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob:",
        "worker-src 'self' blob:",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "connect-src 'self' blob: data:",
        "frame-ancestors 'self'",
      ].join('; '),
    };
    response.writeHead(200, headers);
    response.end(request.method === 'HEAD' ? undefined : html);
    return true;
  }

  // 3. Create dynamic virtual WASM package session
  if (pathname === URHOX_WASM_SESSIONS_PREFIX && request.method === 'POST') {
    try {
      const body = await readJsonBody(request);
      const mode = String(body.mode ?? 'svg-board');
      const origin = context.origin.replace(/\/+$/, '');
      let input: CreateWasmSessionInput;
      const mountedBoards: SvgWasmMountedBoardReceipt[] = [];

      if (mode === 'svg-board') {
        let svg = typeof body.svg === 'string' ? body.svg : '';
        let spec = body.spec as SvgAssetSpec | undefined;
        let title = typeof body.title === 'string' ? body.title : 'SVG 粒子预览';
        if (!svg && typeof body.canvasId === 'string' && typeof body.nodeId === 'string') {
          if (body.projectKey !== undefined && typeof body.projectKey !== 'string') {
            throw new WasmPreviewError('projectKey 必须是字符串。');
          }
          const snapshots = await context.readCanvasArtboards?.({
            projectKey: body.projectKey,
            canvasId: body.canvasId,
            nodeIds: [body.nodeId],
          });
          const loaded = snapshots?.get(body.nodeId.toLowerCase());
          if (!loaded) {
            sendJson(response, 404, { ok: false, error: '找不到指定的画板。' });
            return true;
          }
          svg = loaded.svg;
          spec = loaded.spec;
          title = loaded.title || title;
        }
        if (!svg) {
          sendJson(response, 400, { ok: false, error: '缺少 SVG 内容或画板标识。' });
          return true;
        }
        input = {
          mode: 'svg-board',
          origin,
          title,
          svg,
          spec,
          defaultEffectId:
            typeof body.defaultEffectId === 'string' ? body.defaultEffectId : undefined,
          cameraMode: body.cameraMode === '3d' ? '3d' : '2d',
          orbitMotion: body.orbitMotion === true,
        };
      } else if (mode === 'project-effects') {
        const projectKey = typeof body.projectKey === 'string' ? body.projectKey : '';
        const projectRoot = projectKey ? context.resolveProjectRoot(projectKey) : undefined;
        if (!projectRoot) {
          sendJson(response, 400, { ok: false, error: '需要已登记的 projectKey。' });
          return true;
        }
        const effectDirs = pathList(body.effectDirs) ?? ['assets/Effects'];
        input = {
          mode: 'project-effects',
          origin,
          projectRoot,
          title: typeof body.title === 'string' ? body.title : '项目粒子预览',
          effectDirs,
          defaultEffectPath:
            typeof body.defaultEffectPath === 'string' ? body.defaultEffectPath : undefined,
          cameraMode: body.cameraMode === '3d' ? '3d' : '2d',
          orbitMotion: body.orbitMotion === true,
        };
      } else if (mode === 'project-entry') {
        const projectKey = typeof body.projectKey === 'string' ? body.projectKey : '';
        const projectRoot = projectKey ? context.resolveProjectRoot(projectKey) : undefined;
        if (!projectRoot) {
          sendJson(response, 400, { ok: false, error: '需要已登记的 projectKey。' });
          return true;
        }
        const entry = typeof body.entry === 'string' ? body.entry : '';
        if (!entry) {
          sendJson(response, 400, {
            ok: false,
            error: 'project-entry 模式必须提供 entry 入口脚本。',
          });
          return true;
        }
        const includeDirs = pathList(body.includeDirs);
        const includePaths = pathList(body.includePaths);
        const params =
          body.params && typeof body.params === 'object' && !Array.isArray(body.params)
            ? (body.params as Record<string, string | number | boolean>)
            : undefined;
        if (
          body.params !== undefined &&
          (!params ||
            Object.values(params).some(
              (value) =>
                typeof value !== 'string' && typeof value !== 'boolean' && !Number.isFinite(value)
            ))
        )
          throw new WasmPreviewError('params 只接受字符串、有限数值和布尔值。');
        const boards = mountBoardList(body.mountBoards);
        const extras = readWasmExtraFiles(body.extraFiles);
        const excludedBoardSpecs = new Set<string>();
        const boardParticles: NonNullable<CreateProjectEntryWasmSessionInput['boardParticles']> =
          [];
        if (boards.length > 0) {
          const { canvasId } = body;
          const { readCanvasArtboards } = context;
          if (typeof canvasId !== 'string' || !canvasId.trim()) {
            throw new WasmPreviewError('挂载画板时必须提供非空 canvasId。');
          }
          if (!readCanvasArtboards)
            throw new WasmPreviewError('当前控制台不支持读取画板（mountBoards）。');
          let maxSvgBytes = MAX_WASM_DRAFT_BYTES;
          for (const content of extras.values()) maxSvgBytes -= Buffer.byteLength(content);
          const snapshots = await readCanvasArtboards({
            projectKey,
            canvasId,
            nodeIds: boards.map(({ nodeId }) => nodeId),
            maxSvgBytes,
          });
          for (const { nodeId, fsPathPrefix, particleDir } of boards) {
            const svgPath = `${fsPathPrefix}.svg`;
            const specPath = `${fsPathPrefix}.spec.json`;
            for (const fsPath of [svgPath, specPath]) {
              if (extras.has(fsPath))
                throw new WasmPreviewError(`画板挂载文件与 extraFiles 冲突：${fsPath}`);
            }
            const loaded = snapshots.get(nodeId.toLowerCase());
            if (!loaded) {
              sendJson(response, 404, { ok: false, error: `找不到指定的画板：${nodeId}` });
              return true;
            }
            const files = [{ fsPath: svgPath, content: loaded.svg }];
            if (loaded.spec !== undefined) {
              files.push({
                fsPath: specPath,
                content: JSON.stringify(loaded.spec),
              });
            } else {
              excludedBoardSpecs.add(specPath);
            }
            readWasmExtraFiles(files, extras);
            if (loaded.spec?.particle) {
              boardParticles.push({
                fsPathPrefix,
                dir: particleDir ?? fsPathPrefix + '/particles',
                svg: loaded.svg,
                spec: loaded.spec,
              });
            }
            mountedBoards.push({
              nodeId,
              fsPathPrefix,
              title: loaded.title,
              contentHash: loaded.contentHash,
              files: files.map(({ fsPath }) => fsPath),
              bytes: files.reduce((sum, { content }) => sum + Buffer.byteLength(content), 0),
            });
          }
        }
        input = {
          mode: 'project-entry',
          origin,
          projectRoot,
          title: typeof body.title === 'string' ? body.title : '项目入口预览',
          entry,
          includeDirs,
          includePaths,
          params,
          extraFiles: Array.from(extras, ([fsPath, content]) => ({ fsPath, content })),
          excludedBoardSpecs,
          boardParticles,
        };
      } else {
        sendJson(response, 400, { ok: false, error: `不支持的预览模式：${mode}` });
        return true;
      }

      const session = await context.sessions.create(input);
      for (const receipt of mountedBoards) {
        const particle = session.mountedParticles?.get(receipt.fsPathPrefix);
        if (particle) receipt.particle = particle;
      }
      const gameUrl = `${origin}${URHOX_WASM_SESSIONS_PREFIX}/${session.id}/`;
      const baseQuery = `session=${encodeURIComponent(session.id)}&game_url=${encodeURIComponent(gameUrl)}&skip_login`;
      sendJson(response, 200, {
        ok: true,
        sessionId: session.id,
        gameUrl,
        playerUrl: `${origin}${URHOX_WASM_PLAYER_PATH}?${baseQuery}`,
        embedPlayerUrl: `${origin}${URHOX_WASM_PLAYER_PATH}?${baseQuery}&embed=1${body.minimalChrome === true ? '&chrome=0' : ''}`,
        effects: session.effects,
        entry: session.entry,
        bridgeModule: input.mode === 'project-entry' ? MAKER_WASM_BRIDGE_MODULE : undefined,
        mountedBoards: mountedBoards.length > 0 ? mountedBoards : undefined,
      });
    } catch (error) {
      let detail = '无法创建 WASM 预览，请检查项目资源及画板配置。';
      if (error instanceof WasmPreviewError) detail = error.publicMessage;
      if (error instanceof SvgStoreError) {
        const boardErrors: Record<string, string> = {
          BROWSER_NOT_FOUND:
            '未找到可用浏览器。请安装 Edge、Chrome 或 Chromium，或设置 TAPTAP_MAKER_SVG_BROWSER 指定浏览器可执行文件。',
          STORAGE_LIMIT: '画板资源超过容量限制。画板与 extraFiles 的文本总量不能超过 10 MiB。',
          NO_PARTICLE_SPEC: '画板没有显式的 spec.particle 配置。',
          MISSING_PARTICLE_TEXTURE: '粒子材质缺少贴图源绑定，请检查画板配置。',
        };
        detail = boardErrors[error.code] ?? '画板读取或粒子资源准备失败，请检查画板配置。';
        sendJson(response, 400, { ok: false, error: detail, code: error.code });
      } else {
        sendJson(response, 400, { ok: false, error: detail });
      }
    }
    return true;
  }

  // 4. Serve dynamic virtual package endpoints: latest.json, project.json, <ver>/engine-*.json, <ver>/manifest-*.json, assets/*
  if (pathname.startsWith(URHOX_WASM_SESSIONS_PREFIX + '/')) {
    const deleteMatch =
      request.method === 'DELETE' && /^\/api\/urhox-wasm\/sessions\/([a-f0-9]{16})$/.exec(pathname);
    if (deleteMatch) {
      context.sessions.delete(deleteMatch[1]);
      response.writeHead(204, { 'Cache-Control': 'no-store' }).end();
      return true;
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return true;
    }
    const rest = pathname.slice(URHOX_WASM_SESSIONS_PREFIX.length + 1);
    const slashIdx = rest.indexOf('/');
    const sessionId = slashIdx >= 0 ? rest.slice(0, slashIdx) : rest;
    const subPath = slashIdx >= 0 ? rest.slice(slashIdx + 1) : '';
    const session = context.sessions.get(sessionId);
    if (!session) {
      sendJson(response, 404, { ok: false, error: 'WASM preview session not found.' });
      return true;
    }

    const writeBytes = (bytes: Buffer | string, contentType: string, cache = 'no-store') => {
      const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes, 'utf8');
      response.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': buf.length,
        'Cache-Control': cache,
        'Cross-Origin-Resource-Policy': 'same-origin',
        'Content-Security-Policy': "sandbox; default-src 'none'",
        'X-Content-Type-Options': 'nosniff',
      });
      response.end(request.method === 'HEAD' ? undefined : buf);
    };

    if (subPath === 'latest.json') {
      writeBytes(session.latestJson, 'application/json; charset=utf-8');
      return true;
    }
    if (subPath === 'project.json') {
      writeBytes(session.projectJson, 'application/json; charset=utf-8');
      return true;
    }
    if (subPath === `${session.version}/engine-${session.engineHash}.json`) {
      writeBytes(session.engineJson, 'application/json; charset=utf-8');
      return true;
    }
    if (subPath === `${session.version}/manifest-${session.clientHash}.json`) {
      writeBytes(session.manifestJson, 'application/json; charset=utf-8');
      return true;
    }
    if (subPath.startsWith('assets/')) {
      const key = subPath.slice('assets/'.length);
      const asset = session.assetsByKey.get(key);
      if (!asset || !asset.buffer) {
        sendJson(response, 404, { ok: false, error: 'Virtual package asset not found.' });
        return true;
      }
      writeBytes(asset.buffer, asset.contentType, 'public, max-age=3600');
      return true;
    }
    sendJson(response, 404, { ok: false, error: 'Unknown virtual package path.' });
    return true;
  }

  return false;
}
