import type { IncomingMessage, ServerResponse } from 'node:http';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { marked } from 'marked';
import { getMakerHome } from '../storage.js';
import type { ConsoleProjects } from '../console/projects.js';
import { SvgCanvasFiles } from './files.js';
import type { ReparentLayerRequest, SetPivotEdit } from './tracksContract.js';
import { writeSvgToFileClipboard } from './fileClipboard.js';
import {
  SVG_CANVAS_JSON_LIMIT,
  SVG_ASSET_KINDS,
  SVG_REPAIR_PHASES,
  SvgStoreError,
  type SvgArtboardNode,
  type SvgCanvasCamera,
  type SvgCanvasEdge,
  type SvgEdgeSide,
} from './model.js';
import {
  MAX_SVG_CANVAS_BUNDLE_BYTES,
  MAX_SVG_CANVAS_PLUGIN_BYTES,
  validatePluginId,
  validatePluginRelPath,
  type SvgCanvasPluginManifest,
} from './pluginProtocol.js';
import { svgPluginDiagnosticScript } from './pluginDiagnostics.js';
import { getCanvasGuideDocs, getCanvasGuideSummaries } from './pluginSdkDocs.js';
import { MAX_SVG_BYTES } from './svgInfo.js';
import { openOrRestoreTutorialCanvas } from './tutorialCanvas.js';
import {
  configureCaptureBrowserKeepAlive,
  renderArtboardCover,
  renderStageCover,
} from './render.js';
import { TRACK_SAMPLER_VERSION } from './tracksContract.js';
import type { BakeSvgOptions, UrhoXSpriteExportOptions } from './tracksContract.js';
import { SvgActiveViews } from './activeViews.js';

const activeViews = new SvgActiveViews();
const MAX_JSON_BODY_BYTES = 1024 * 1024;
const MAX_IMPORT_BODY_BYTES = MAX_SVG_BYTES + 256 * 1024;
const MAX_IMAGE_BODY_BYTES = 18 * 1024 * 1024;
const MAX_PLUGIN_BODY_BYTES = MAX_SVG_CANVAS_PLUGIN_BYTES * 6 + 256 * 1024;
type CachedCover = { png: Buffer; resolvedTimeMs?: number };
const coverCache = new Map<string, CachedCover>();
const pendingCoverRequests = new Map<string, Promise<CachedCover>>();
const COVER_CACHE_LIMIT = 24 * 1024 * 1024;
const SVG_COVER_RENDER_VERSION = 2;
const HTTP_CAPTURE_IDLE_MS = 25_000;
let coverCacheBytes = 0;

function readCover(key: string, generate: () => Promise<CachedCover>): Promise<CachedCover> {
  const ready = coverCache.get(key);
  if (ready) {
    coverCache.delete(key);
    coverCache.set(key, ready);
    return Promise.resolve(ready);
  }
  const pending = pendingCoverRequests.get(key);
  if (pending) return pending;
  configureCaptureBrowserKeepAlive(HTTP_CAPTURE_IDLE_MS);
  const rendering = generate()
    .then((cover) => {
      coverCache.set(key, cover);
      coverCacheBytes += cover.png.length;
      while (coverCacheBytes > COVER_CACHE_LIMIT) {
        const oldest = coverCache.keys().next().value!;
        coverCacheBytes -= coverCache.get(oldest)!.png.length;
        coverCache.delete(oldest);
      }
      return cover;
    })
    .finally(() => pendingCoverRequests.delete(key));
  pendingCoverRequests.set(key, rendering);
  return rendering;
}

function decodeRouteValue(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    throw new SvgStoreError('URL 路径编码无效。', 400, 'INVALID_PATH');
  }
}

function readPluginRequest(
  body: Record<string, unknown>,
  id: string
): Pick<SvgCanvasPluginManifest, 'id' | 'name'> &
  Partial<SvgCanvasPluginManifest> & { files: Record<string, string> } {
  if (body.id !== undefined && body.id !== id) {
    throw new SvgStoreError('插件 ID 与路由不一致。', 400, 'INVALID_PLUGIN');
  }
  return {
    ...body,
    id,
    name: body.name as string,
    files: body.files as Record<string, string>,
  };
}

async function servePluginFile(
  request: IncomingMessage,
  response: ServerResponse,
  store: SvgCanvasFiles,
  canvasId: string,
  pluginId: string,
  relPath?: string
): Promise<void> {
  const file = await store.readPluginFile(canvasId, pluginId, relPath);
  const requestPath = new URL(request.url || '/', 'http://127.0.0.1').pathname;
  const pluginRoot = requestPath.match(/^(.*?\/canvases\/[^/]+\/plugins\/[^/]+)(?:\/|$)/)?.[1];
  const host = request.headers.host ?? '';
  const resourceScope =
    pluginRoot &&
    /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/.test(host) &&
    /^\/[A-Za-z0-9_/%.-]+$/.test(pluginRoot)
      ? 'http://' + host + pluginRoot + '/'
      : '';
  const policy = [
    'sandbox allow-scripts',
    "default-src 'none'",
    ["script-src 'unsafe-inline'", resourceScope].filter(Boolean).join(' '),
    ["style-src 'unsafe-inline'", resourceScope].filter(Boolean).join(' '),
    ['img-src data: blob:', resourceScope].filter(Boolean).join(' '),
    'connect-src ' + (resourceScope || "'none'"),
    'base-uri ' + (resourceScope || "'none'"),
    "form-action 'none'",
    "frame-ancestors 'self'",
  ].join('; ');
  let content: Buffer | string = file.content;
  if (request.method !== 'HEAD' && file.contentType.startsWith('text/html') && resourceScope) {
    let base = '';
    if (relPath === undefined) {
      const { entry = 'index.html' } = JSON.parse(
        (await store.readPluginFile(canvasId, pluginId, 'manifest.json')).content.toString('utf8')
      ) as Partial<SvgCanvasPluginManifest>;
      if (validatePluginRelPath(entry)) {
        base = '<base href="' + new URL('.', resourceScope + entry).pathname + '">';
      }
    }
    const query = new URL(request.url || '/', 'http://127.0.0.1').searchParams;
    const diagnostics = query.get('mode') === 'modal' ? svgPluginDiagnosticScript : '';
    if (base || diagnostics) {
      content = file.content
        .toString('utf8')
        .replace(
          /^(?:\uFEFF?\s*<!doctype[^>]*>|\uFEFF)?(?:\s*<html\b[^>]*>)?(?:\s*<head\b[^>]*>)?/i,
          (prefix) => prefix + base + diagnostics
        );
    }
  }
  response.writeHead(200, {
    'Content-Type': file.contentType,
    'Content-Security-Policy': policy,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
    ...(request.headers.origin === 'null'
      ? { 'Access-Control-Allow-Origin': 'null', Vary: 'Origin' }
      : {}),
  });
  response.end(request.method === 'HEAD' ? undefined : content);
}

function writeJson(
  response: ServerResponse,
  status: number,
  payload: unknown,
  extraHeaders?: Record<string, string>
): void {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  response.end(JSON.stringify(payload));
}

async function readJsonBody(
  request: IncomingMessage,
  maxBytes: number
): Promise<Record<string, unknown>> {
  const contentType = request.headers['content-type'] || '';
  if (!contentType.toLowerCase().startsWith('application/json')) {
    throw new SvgStoreError('请求体必须是 application/json。', 415, 'UNSUPPORTED_MEDIA_TYPE');
  }
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      request.resume();
      throw new SvgStoreError('请求体过大。', 413, 'PAYLOAD_TOO_LARGE');
    }
    chunks.push(buf);
  }
  if (!total) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new SvgStoreError('请求体不是有效的 JSON。', 400, 'INVALID_JSON');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new SvgStoreError('请求体必须是 JSON 对象。', 400, 'INVALID_JSON');
  }
  return parsed as Record<string, unknown>;
}

async function dispatchSvgEditorRoute(options: {
  request: IncomingMessage;
  response: ServerResponse;
  method: string;
  route: string;
  store: SvgCanvasFiles;
  projectName?: string;
  projectKey?: string;
}): Promise<boolean> {
  const { request, response, method, route, store, projectName } = options;

  try {
    if (route === 'active-views' && method === 'POST') {
      activeViews.publish(store.storageKey, await readJsonBody(request, 20_000));
      writeJson(response, 200, { ok: true });
      return true;
    }
    if (route === 'active-views' && method === 'GET') {
      const active = activeViews.resolve(store.storageKey);
      if (active.status === 'active') {
        const doc = await store.get(active.canvasId);
        const nodeIds = new Set(doc.nodes.map((node) => node.id));
        writeJson(response, 200, {
          ...active,
          title: doc.title,
          revision: doc.revision,
          selectedNodeIds: active.selectedNodeIds.filter((id) => nodeIds.has(id)),
        });
      } else writeJson(response, 200, active);
      return true;
    }
    if (method === 'POST' && route === 'canvases/import-bundle') {
      const body = await readJsonBody(request, MAX_SVG_CANVAS_BUNDLE_BYTES);
      const canvas = await store.importCanvasBundle(body);
      writeJson(response, 201, { canvas });
      return true;
    }

    const exportMatch = route.match(/^canvases\/([^/]+)\/export-bundle$/);
    if (method === 'GET' && exportMatch) {
      const bundle = await store.exportCanvasBundle(decodeRouteValue(exportMatch[1]));
      const filename = encodeURIComponent(
        Buffer.from(bundle.title).toString('utf8') + '.smc'
      ).replace(/['()*]/g, (char) => '%' + char.charCodeAt(0).toString(16).toUpperCase());
      writeJson(response, 200, bundle, {
        'Content-Disposition': 'attachment; filename="canvas.smc"; filename*=UTF-8\'\'' + filename,
      });
      return true;
    }

    const pluginsMatch = route.match(/^canvases\/([^/]+)\/plugins$/);
    if (method === 'GET' && pluginsMatch) {
      const plugins = await store.listPlugins(decodeRouteValue(pluginsMatch[1]));
      writeJson(response, 200, { plugins });
      return true;
    }

    const pluginCopyMatch = route.match(/^canvases\/([^/]+)\/plugins\/copy$/);
    if (method === 'POST' && pluginCopyMatch) {
      const targetCanvasId = decodeRouteValue(pluginCopyMatch[1]);
      const { sourceCanvasId, sourcePluginId, targetPluginId } = await readJsonBody(
        request,
        MAX_JSON_BODY_BYTES
      );
      if (
        typeof sourceCanvasId !== 'string' ||
        !validatePluginId(sourcePluginId) ||
        (targetPluginId !== undefined && !validatePluginId(targetPluginId))
      ) {
        throw new SvgStoreError('跨画布插件来源或目标无效。', 400, 'INVALID_PLUGIN');
      }
      const plugin = await store.copyPluginFromCanvas(
        sourceCanvasId,
        sourcePluginId,
        targetCanvasId,
        targetPluginId
      );
      writeJson(response, 200, { plugin });
      return true;
    }

    const pluginMatch = route.match(/^canvases\/([^/]+)\/plugins\/([^/]+)(?:\/(.*))?$/);
    if (pluginMatch) {
      const canvasId = decodeRouteValue(pluginMatch[1]);
      const pluginId = decodeRouteValue(pluginMatch[2]);
      if (method === 'GET' || method === 'HEAD') {
        const relPath = pluginMatch[3] ? decodeRouteValue(pluginMatch[3]) : undefined;
        await servePluginFile(request, response, store, canvasId, pluginId, relPath);
        return true;
      }
      if (method === 'PUT' && pluginMatch[3] === undefined) {
        const body = await readJsonBody(request, MAX_PLUGIN_BODY_BYTES);
        const plugin = await store.savePlugin(canvasId, readPluginRequest(body, pluginId));
        writeJson(response, 200, { plugin });
        return true;
      }
      if (method === 'DELETE' && pluginMatch[3] === undefined) {
        const query = new URL(request.url || '/', 'http://127.0.0.1').searchParams;
        const onlyUnused = query.get('onlyUnused') === 'true';
        const revision = query.get('expectedRevision');
        await store.deletePlugin(
          canvasId,
          pluginId,
          revision === null ? undefined : Number(revision),
          onlyUnused
        );
        writeJson(response, 200, { ok: true });
        return true;
      }
    }

    if (method === 'GET' && route === 'info') {
      writeJson(response, 200, {
        mode: store.mode,
        ...(projectName ? { projectName } : {}),
        storageHint: store.storageHint(),
        ...(store.mode === 'project' ? { defaultDeliverDir: 'assets/svg' } : {}),
        guides: getCanvasGuideSummaries(),
      });
      return true;
    }

    if (method === 'GET' && route === 'guides') {
      const entries = getCanvasGuideDocs();
      const docs = entries.map((doc) =>
        typeof doc.content === 'string' ? { ...doc, tokens: marked.lexer(doc.content) } : doc
      );
      writeJson(response, 200, { docs });
      return true;
    }

    if (method === 'POST' && route === 'canvases/seed-tutorial') {
      const result = await openOrRestoreTutorialCanvas(store);
      writeJson(response, result.reused ? 200 : 201, result);
      return true;
    }

    if (method === 'GET' && route === 'project-svgs') {
      const files = await store.listProjectSvgs();
      writeJson(response, 200, { files });
      return true;
    }

    if (method === 'GET' && route === 'canvases') {
      const canvases = await store.list();
      writeJson(response, 200, { canvases, activeCanvasId: store.activeCanvasId() ?? null });
      return true;
    }

    if (method === 'POST' && route === 'canvases') {
      const body = await readJsonBody(request, MAX_JSON_BODY_BYTES);
      const canvas = await store.create(typeof body.title === 'string' ? body.title : undefined);
      writeJson(response, 201, { canvas });
      return true;
    }

    const canvasDeletePostMatch = route.match(/^canvases\/([^/]+)\/delete$/);
    if (method === 'POST' && canvasDeletePostMatch) {
      const canvasId = decodeURIComponent(canvasDeletePostMatch[1]);
      await store.deleteCanvas(canvasId);
      writeJson(response, 200, { ok: true });
      return true;
    }

    const cameraMatch = route.match(/^canvases\/([^/]+)\/camera$/);
    if (method === 'POST' && cameraMatch) {
      const body = await readJsonBody(request, MAX_JSON_BODY_BYTES);
      const canvas = await store.saveCamera(decodeRouteValue(cameraMatch[1]), body.camera ?? body);
      writeJson(response, 200, { canvas, camera: canvas.camera, revision: canvas.revision });
      return true;
    }

    const selectionMatch = route.match(/^canvases\/([^/]+)\/selection$/);
    if (selectionMatch && (method === 'GET' || method === 'POST')) {
      const canvasId = decodeRouteValue(selectionMatch[1]);
      if (method === 'POST') {
        const body = await readJsonBody(request, 128 * 1024);
        const selection = await store.saveSelection(canvasId, body.selection ?? body);
        writeJson(response, 200, { ok: true, selection });
      } else {
        writeJson(response, 200, { selection: await store.getSelection(canvasId) });
      }
      return true;
    }

    const eventsMatch = route.match(/^canvases\/([^/]+)\/events$/);
    if (method === 'GET' && eventsMatch) {
      const stop = await store.watchCanvas(
        decodeRouteValue(eventsMatch[1]),
        (event) => response.write('event: canvas-updated\ndata: ' + JSON.stringify(event) + '\n\n'),
        () => response.end()
      );
      if (response.destroyed) {
        stop();
        return true;
      }
      const ping = setInterval(() => response.write(': ping\n\n'), 20_000);
      response.once('close', () => {
        clearInterval(ping);
        stop();
      });
      response.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      response.write(': connected\n\n');
      return true;
    }

    const canvasMatch = route.match(/^canvases\/([^/]+)$/);
    if (canvasMatch) {
      const canvasId = decodeURIComponent(canvasMatch[1]);
      if (method === 'GET') {
        const canvas = await store.get(canvasId);
        writeJson(response, 200, { canvas });
        return true;
      }
      if (method === 'PUT') {
        const body = await readJsonBody(request, SVG_CANVAS_JSON_LIMIT);
        const canvas = await store.save(canvasId, {
          title: typeof body.title === 'string' ? body.title : undefined,
          revision: body.revision as number,
          camera: body.camera as SvgCanvasCamera | undefined,
          nodes: body.nodes as Array<Partial<SvgArtboardNode>>,
          ...(body.items !== undefined ? { items: body.items } : {}),
          ...(body.groups !== undefined ? { groups: body.groups } : {}),
          edges: body.edges as SvgCanvasEdge[] | undefined,
          ...(body.zOrder !== undefined ? { zOrder: body.zOrder } : {}),
          ...(body.guides !== undefined ? { guides: body.guides } : {}),
        });
        writeJson(response, 200, { canvas });
        return true;
      }
      if (method === 'DELETE') {
        await store.deleteCanvas(canvasId);
        writeJson(response, 200, { ok: true });
        return true;
      }
    }

    const artboardCreateMatch = route.match(/^canvases\/([^/]+)\/artboards$/);
    if (method === 'POST' && artboardCreateMatch) {
      const canvasId = decodeURIComponent(artboardCreateMatch[1]);
      const body = await readJsonBody(request, MAX_IMPORT_BODY_BYTES);
      const rawLinkFrom =
        body.linkFrom && typeof body.linkFrom === 'object' && !Array.isArray(body.linkFrom)
          ? (body.linkFrom as Record<string, unknown>)
          : undefined;
      const linkFrom =
        rawLinkFrom && typeof rawLinkFrom.fromId === 'string' && rawLinkFrom.fromId.trim()
          ? {
              fromId: rawLinkFrom.fromId.trim(),
              fromSide: rawLinkFrom.fromSide as SvgEdgeSide | undefined,
              toSide: rawLinkFrom.toSide as SvgEdgeSide | undefined,
              label: typeof rawLinkFrom.label === 'string' ? rawLinkFrom.label : undefined,
            }
          : undefined;
      const content = typeof body.content === 'string' ? body.content : undefined;
      const reviewId = typeof body.reviewId === 'string' ? body.reviewId : undefined;
      const assetKind = SVG_ASSET_KINDS.find((kind) => kind === body.assetKind);
      const generationPending = body.generationPending === true || body.generation === 'reserve';
      if (
        (body.reviewId !== undefined && (!reviewId || !generationPending)) ||
        (body.assetKind !== undefined && !assetKind) ||
        (generationPending && body.source !== undefined)
      ) {
        throw new SvgStoreError('生成占位或评审参数无效。', 400, 'INVALID_ARGS');
      }
      if (body.source !== undefined && (body.source !== 'import' || content === undefined)) {
        throw new SvgStoreError('source="import" 需提供已有 SVG 内容。', 400, 'INVALID_ARGS');
      }
      const options = {
        title: typeof body.title === 'string' ? body.title : undefined,
        width: typeof body.width === 'number' ? body.width : undefined,
        height: typeof body.height === 'number' ? body.height : undefined,
        x: typeof body.x === 'number' ? body.x : undefined,
        y: typeof body.y === 'number' ? body.y : undefined,
        expectedRevision: body.expectedRevision as number | undefined,
        groupId: typeof body.groupId === 'string' ? body.groupId : undefined,
        ...(linkFrom ? { linkFrom } : {}),
        ...(body.spec !== undefined ? { spec: body.spec } : {}),
      };
      const result =
        body.source === 'import' && content !== undefined
          ? await store.importSvgContent(canvasId, { ...options, content })
          : await store.createSvgArtboard(canvasId, {
              ...options,
              content,
              reviewId,
              assetKind,
              ...(generationPending ? { generationPending: true } : {}),
            });
      writeJson(response, 201, {
        canvas: result.document,
        node: result.node,
        ...(result.edge ? { edge: result.edge } : {}),
      });
      return true;
    }

    const microEditMatch = route.match(
      /^canvases\/([^/]+)\/artboards\/([^/]+)\/layers\/(geometry|set-pivots|reparent|undo)$/
    );
    if (microEditMatch) {
      const [, canvas, node, operation] = microEditMatch;
      const canvasId = decodeRouteValue(canvas);
      const nodeId = decodeRouteValue(node);
      if (method === 'GET' && operation === 'geometry') {
        const query = new URL(request.url ?? '/', 'http://localhost').searchParams;
        const depth = query.get('maxDepth');
        const ids = query.get('layerIds');
        const result = await store.inspectArtboardGeometry(canvasId, nodeId, {
          layerIds: ids === null ? undefined : ids.split(','),
          neighbors: query.get('neighbors') === 'true',
          maxDepth: depth === null ? undefined : Number(depth),
        });
        writeJson(response, 200, {
          canvasId: result.document.id,
          revision: result.document.revision,
          node: result.node,
          geometry: result.geometry,
        });
        return true;
      }
      if (method === 'POST' && operation !== 'geometry') {
        const body = await readJsonBody(request, MAX_JSON_BODY_BYTES);
        const guards = {
          expectedRevision: body.expectedRevision as number | undefined,
          baseContentHash: body.baseContentHash as string | undefined,
        };
        const result =
          operation === 'set-pivots'
            ? await store.setArtboardPivots(canvasId, nodeId, {
                edits: body.edits as SetPivotEdit[],
                ...guards,
              })
            : operation === 'reparent'
              ? await store.reparentArtboardLayer(canvasId, nodeId, {
                  ...(body as unknown as ReparentLayerRequest),
                  ...guards,
                })
              : await store.undoArtboardMicroEdit(canvasId, nodeId, guards);
        const { document, ...receipt } = result;
        writeJson(response, 200, { canvas: document, ...receipt });
        return true;
      }
    }
    const layerMatch = route.match(/^canvases\/([^/]+)\/artboards\/([^/]+)\/layers\/([^/]+)$/);
    if (method === 'PATCH' && layerMatch) {
      const body = await readJsonBody(request, MAX_IMPORT_BODY_BYTES);
      const result = await store.patchArtboardLayer(
        decodeRouteValue(layerMatch[1]),
        decodeRouteValue(layerMatch[2]),
        {
          layerId: decodeRouteValue(layerMatch[3]),
          summary: typeof body.summary === 'string' ? body.summary : undefined,
          label: body.label as string | null | undefined,
          pivot: body.pivot as [number, number] | undefined,
          clearPivot: body.clearPivot === true,
          transform: body.transform as string | null | undefined,
          display: body.display as 'none' | 'inline' | 'clear' | undefined,
          replaceXml: body.replaceXml as string | undefined,
          locked: body.locked === false ? false : undefined,
          expectedRevision: body.expectedRevision as number | undefined,
          baseContentHash: body.baseContentHash as string | undefined,
          geometry: body.geometry === true,
          force: body.force === true,
        }
      );
      writeJson(response, 200, {
        canvas: result.document,
        node: result.node,
        baseFrozenDrift: result.baseFrozenDrift,
        undoPath: result.undoPath,
        undoRecordPath: result.undoRecordPath,
        ...(result.geometry ? { geometry: result.geometry } : {}),
      });
      return true;
    }

    const artboardUpdateMatch = route.match(/^canvases\/([^/]+)\/artboards\/([^/]+)$/);
    if (method === 'PUT' && artboardUpdateMatch) {
      const canvasId = decodeURIComponent(artboardUpdateMatch[1]);
      const nodeId = decodeURIComponent(artboardUpdateMatch[2]);
      const body = await readJsonBody(request, MAX_IMPORT_BODY_BYTES);
      const repair = body.repair as Record<string, unknown> | undefined;
      const phase = SVG_REPAIR_PHASES.find((entry) => entry === repair?.phase);
      const generation =
        body.generation === 'complete' || body.generation === 'cancel'
          ? body.generation
          : undefined;
      if ((body.repair !== undefined && !phase) || (body.generation !== undefined && !generation)) {
        throw new SvgStoreError('生成或返修阶段无效。', 400, 'INVALID_ARGS');
      }
      const reviewId = typeof body.reviewId === 'string' ? body.reviewId : undefined;
      if (
        (body.reviewId !== undefined && !reviewId) ||
        (repair?.reviewId !== undefined && typeof repair.reviewId !== 'string') ||
        (reviewId && typeof repair?.reviewId === 'string' && reviewId !== repair.reviewId)
      ) {
        throw new SvgStoreError('评审贴标识无效或不一致。', 400, 'INVALID_REVIEW_ID');
      }
      const result = await store.updateArtboardSvg(canvasId, nodeId, {
        content: typeof body.content === 'string' ? body.content : undefined,
        expectedRevision: body.expectedRevision as number | undefined,
        title: typeof body.title === 'string' ? body.title : undefined,
        locked: body.locked as boolean | undefined,
        force: body.force === true,
        baseFrozenHash: body.baseFrozenHash as string | null | undefined,
        freezeBase: body.freezeBase as boolean | undefined,
        allowFrozenBaseOverwrite: body.allowFrozenBaseOverwrite as boolean | undefined,
        coverTimeMs: body.coverTimeMs as number | null | undefined,
        generation,
        ...(!phase
          ? { reviewId, summary: typeof body.summary === 'string' ? body.summary : undefined }
          : {}),
        ...(phase && repair
          ? {
              repair: {
                phase,
                taskId: typeof repair.taskId === 'string' ? repair.taskId : undefined,
                baseContentHash:
                  typeof repair.baseContentHash === 'string' ? repair.baseContentHash : undefined,
                summary:
                  typeof repair.summary === 'string'
                    ? repair.summary
                    : typeof body.summary === 'string'
                      ? body.summary
                      : undefined,
                reviewId: typeof repair.reviewId === 'string' ? repair.reviewId : reviewId,
              },
            }
          : {}),
        ...(body.spec !== undefined ? { spec: body.spec } : {}),
      });
      writeJson(response, 200, { canvas: result.document, node: result.node });
      return true;
    }

    if (method === 'DELETE' && artboardUpdateMatch) {
      const canvasId = decodeRouteValue(artboardUpdateMatch[1]);
      const nodeId = decodeRouteValue(artboardUpdateMatch[2]);
      const query = new URL(request.url ?? '/', 'http://localhost').searchParams;
      const expected = query.get('expectedRevision');
      const canvas = await store.deleteArtboard(
        canvasId,
        nodeId,
        expected === null ? undefined : Number(expected),
        query.get('force') === 'true'
      );
      writeJson(response, 200, { canvas });
      return true;
    }

    const importMatch = route.match(/^canvases\/([^/]+)\/import$/);
    if (method === 'POST' && importMatch) {
      const canvasId = decodeURIComponent(importMatch[1]);
      const body = await readJsonBody(request, MAX_IMPORT_BODY_BYTES);
      const x = typeof body.x === 'number' ? body.x : undefined;
      const y = typeof body.y === 'number' ? body.y : undefined;
      const title = typeof body.title === 'string' ? body.title : undefined;
      const spec = body.spec;
      const placement = {
        width: typeof body.width === 'number' ? body.width : undefined,
        height: typeof body.height === 'number' ? body.height : undefined,
        groupId: typeof body.groupId === 'string' ? body.groupId : undefined,
        expectedRevision: body.expectedRevision as number | undefined,
      };
      const result =
        typeof body.assetPath === 'string'
          ? await store.importProjectSvg(canvasId, {
              assetPath: body.assetPath,
              title,
              x,
              y,
              ...placement,
              ...(spec !== undefined ? { spec } : {}),
            })
          : typeof body.content === 'string'
            ? await store.importSvgContent(canvasId, {
                filename: typeof body.filename === 'string' ? body.filename : undefined,
                title,
                content: body.content,
                x,
                y,
                ...placement,
                ...(spec !== undefined ? { spec } : {}),
              })
            : (() => {
                throw new SvgStoreError(
                  '导入请求需要提供 assetPath 或 content。',
                  400,
                  'BAD_REQUEST'
                );
              })();
      writeJson(response, 201, { canvas: result.document, node: result.node });
      return true;
    }

    const artboardInlineMatch = route.match(/^canvases\/([^/]+)\/artboards\/([^/]+)\/inline$/);
    if (method === 'GET' && artboardInlineMatch) {
      const canvasId = decodeURIComponent(artboardInlineMatch[1]);
      const nodeId = decodeURIComponent(artboardInlineMatch[2]);
      const payload = await store.readArtboardInline(canvasId, nodeId);
      if (request.headers['if-none-match'] === payload.etag) {
        response.writeHead(304, {
          ETag: payload.etag,
          'Cache-Control': 'private, no-cache',
        });
        response.end();
        return true;
      }
      writeJson(response, 200, payload, {
        ETag: payload.etag,
        'Cache-Control': 'private, no-cache',
      });
      return true;
    }

    const artboardCoverMatch = route.match(/^canvases\/([^/]+)\/artboards\/([^/]+)\/cover\.png$/);
    if (method === 'GET' && artboardCoverMatch) {
      const { node, content, file } = await store.inspectNodeSnapshot(
        decodeRouteValue(artboardCoverMatch[1]),
        decodeRouteValue(artboardCoverMatch[2])
      );
      const query = new URL(request.url || '/', 'http://127.0.0.1').searchParams;
      const at = query.get('at');
      const requested = at === null ? node.coverTimeMs : at === 'auto' ? null : Number(at);
      if (requested != null && (!Number.isFinite(requested) || requested < 0 || at === '')) {
        throw new SvgStoreError('封面时间无效。', 400, 'BAD_REQUEST');
      }
      const key = createHash('sha256')
        .update(
          JSON.stringify([
            SVG_COVER_RENDER_VERSION,
            TRACK_SAMPLER_VERSION,
            file,
            node.contentHash,
            node.spec,
            node.viewBox,
            requested,
          ])
        )
        .digest('hex');
      const headers = { ETag: `"${key}"`, 'Cache-Control': 'private, no-cache' };
      const conditional = request.headers['if-none-match'] === headers.ETag;
      const knownTime = coverCache.get(key)?.resolvedTimeMs ?? requested;
      if (conditional && knownTime != null) {
        response.writeHead(304, { ...headers, 'X-Maker-Cover-Time-Ms': String(knownTime) });
        response.end();
        return true;
      }
      const cover = await readCover(key, () =>
        renderArtboardCover({ ...node, coverTimeMs: requested }, content.toString('utf8'))
      );
      const responseHeaders = { ...headers, 'X-Maker-Cover-Time-Ms': String(cover.resolvedTimeMs) };
      if (conditional) {
        response.writeHead(304, responseHeaders);
        response.end();
        return true;
      }
      response.writeHead(200, {
        ...responseHeaders,
        'Content-Type': 'image/png',
        'Content-Length': cover.png.length,
        'X-Content-Type-Options': 'nosniff',
      });
      response.end(cover.png);
      return true;
    }

    const stageCoverMatch = route.match(/^canvases\/([^/]+)\/stages\/([^/]+)\/cover\.png$/);
    if (method === 'GET' && stageCoverMatch) {
      const document = await store.get(decodeRouteValue(stageCoverMatch[1]));
      const stageId = decodeRouteValue(stageCoverMatch[2]);
      const stage = document.items?.find((item) => item.id === stageId && item.type === 'sandbox');
      if (
        stage?.type !== 'sandbox' ||
        stage.spec.sceneType !== 'plugin-iframe' ||
        !stage.spec.pluginId
      ) {
        throw new SvgStoreError('验收台未绑定已安装插件。', 404, 'NOT_FOUND');
      }
      const port = request.socket.localPort;
      if (!port) throw new SvgStoreError('验收台预览入口不可用。', 503, 'RENDER_FAILED');
      const url = new URL('/svg-editor/', `http://127.0.0.1:${port}`);
      url.searchParams.set('canvasId', document.id);
      url.searchParams.set('renderStageCover', stage.id);
      if (options.projectKey) url.searchParams.set('project', options.projectKey);
      const key = createHash('sha256')
        .update(JSON.stringify([url.search, document.revision, stage.spec]))
        .digest('hex');
      const headers = { ETag: `"${key}"`, 'Cache-Control': 'private, no-cache' };
      if (request.headers['if-none-match'] === headers.ETag) {
        response.writeHead(304, headers);
        response.end();
        return true;
      }
      const scale = 768 / Math.max(stage.width, stage.height);
      const width = Math.max(1, Math.round(stage.width * scale));
      const height = Math.max(1, Math.round(stage.height * scale));
      const cover = await readCover(key, async () => ({
        png: await renderStageCover(url.href, width, height),
      }));
      response.writeHead(200, {
        ...headers,
        'Content-Type': 'image/png',
        'Content-Length': cover.png.length,
        'X-Content-Type-Options': 'nosniff',
      });
      response.end(cover.png);
      return true;
    }

    const copySvgFileMatch = route.match(/^canvases\/([^/]+)\/artboards\/([^/]+)\/copy-file$/);
    if (method === 'POST' && copySvgFileMatch) {
      const { node, content } = await store.inspectNodeSnapshot(
        decodeRouteValue(copySvgFileMatch[1]),
        decodeRouteValue(copySvgFileMatch[2])
      );
      await writeSvgToFileClipboard(node.title, content);
      writeJson(response, 200, { ok: true });
      return true;
    }

    const artboardSvgMatch = route.match(/^canvases\/([^/]+)\/artboards\/([^/]+)\/svg$/);
    if (method === 'GET' && artboardSvgMatch) {
      const canvasId = decodeURIComponent(artboardSvgMatch[1]);
      const nodeId = decodeURIComponent(artboardSvgMatch[2]);
      const svg = await store.readArtboardSvg(canvasId, nodeId);
      if (request.headers['if-none-match'] === svg.etag) {
        response.writeHead(304, {
          ETag: svg.etag,
          'Cache-Control': 'private, no-cache',
        });
        response.end();
        return true;
      }
      response.writeHead(200, {
        'Content-Type': 'image/svg+xml; charset=utf-8',
        'Content-Security-Policy': 'sandbox',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-cache',
        ETag: svg.etag,
      });
      response.end(svg.content);
      return true;
    }

    const assemblyCreateMatch = route.match(/^canvases\/([^/]+)\/assemblies$/);
    if (method === 'POST' && assemblyCreateMatch) {
      const canvasId = decodeURIComponent(assemblyCreateMatch[1]);
      const body = await readJsonBody(request, MAX_JSON_BODY_BYTES);
      const result = await store.createAssemblyArtboard(canvasId, {
        title: typeof body.title === 'string' ? body.title : undefined,
        width: typeof body.width === 'number' ? body.width : undefined,
        height: typeof body.height === 'number' ? body.height : undefined,
        parts: body.parts,
        expectedRevision: body.expectedRevision as number | undefined,
        ...(body.groups !== undefined ? { groups: body.groups } : {}),
        x: typeof body.x === 'number' ? body.x : undefined,
        y: typeof body.y === 'number' ? body.y : undefined,
        ...(body.spec !== undefined ? { spec: body.spec } : {}),
      });
      writeJson(response, 201, { canvas: result.document, node: result.node });
      return true;
    }

    const assemblyUpdateMatch = route.match(/^canvases\/([^/]+)\/assemblies\/([^/]+)$/);
    if (method === 'PUT' && assemblyUpdateMatch) {
      const canvasId = decodeURIComponent(assemblyUpdateMatch[1]);
      const nodeId = decodeURIComponent(assemblyUpdateMatch[2]);
      const body = await readJsonBody(request, MAX_JSON_BODY_BYTES);
      const result = await store.updateAssemblyArtboard(canvasId, nodeId, {
        title: typeof body.title === 'string' ? body.title : undefined,
        width: typeof body.width === 'number' ? body.width : undefined,
        height: typeof body.height === 'number' ? body.height : undefined,
        parts: body.parts,
        expectedRevision: body.expectedRevision as number | undefined,
        force: body.force === true,
        ...(body.groups !== undefined ? { groups: body.groups } : {}),
        ...(body.spec !== undefined ? { spec: body.spec } : {}),
      });
      writeJson(response, 200, { canvas: result.document, node: result.node });
      return true;
    }

    const duplicateMatch = route.match(/^canvases\/([^/]+)\/artboards\/([^/]+)\/duplicate$/);
    if (method === 'POST' && duplicateMatch) {
      const canvasId = decodeURIComponent(duplicateMatch[1]);
      const nodeId = decodeURIComponent(duplicateMatch[2]);
      const body = await readJsonBody(request, MAX_JSON_BODY_BYTES);
      const result = await store.duplicateArtboard(canvasId, nodeId, {
        title: typeof body.title === 'string' ? body.title : undefined,
        x: typeof body.x === 'number' ? body.x : undefined,
        y: typeof body.y === 'number' ? body.y : undefined,
        groupId: typeof body.groupId === 'string' ? body.groupId : undefined,
      });
      writeJson(response, 201, { canvas: result.document, node: result.node });
      return true;
    }

    const imageCopyMatch = route.match(/^canvases\/([^/]+)\/images\/copy$/);
    if (method === 'POST' && imageCopyMatch) {
      const { sourceCanvasId, imagePath } = await readJsonBody(request, MAX_JSON_BODY_BYTES);
      if (typeof sourceCanvasId !== 'string' || typeof imagePath !== 'string') {
        throw new SvgStoreError('图片复制需要 sourceCanvasId 和 imagePath。', 400, 'INVALID_ARGS');
      }
      const image = await store.copyCanvasImage(
        sourceCanvasId,
        decodeRouteValue(imageCopyMatch[1]),
        imagePath
      );
      writeJson(response, 201, image);
      return true;
    }

    const imageUploadMatch = route.match(/^canvases\/([^/]+)\/images$/);
    if (method === 'POST' && imageUploadMatch) {
      const canvasId = decodeURIComponent(imageUploadMatch[1]);
      const body = await readJsonBody(request, MAX_IMAGE_BODY_BYTES);
      const saved = await store.saveCanvasImage(canvasId, {
        dataBase64: typeof body.dataBase64 === 'string' ? body.dataBase64 : '',
        mimeType: typeof body.mimeType === 'string' ? body.mimeType : '',
        name: typeof body.name === 'string' ? body.name : undefined,
      });
      writeJson(response, 201, saved);
      return true;
    }

    const imageGetMatch = route.match(/^canvases\/([^/]+)\/images\/([^/]+)$/);
    if (method === 'GET' && imageGetMatch) {
      const canvasId = decodeURIComponent(imageGetMatch[1]);
      const fileName = decodeURIComponent(imageGetMatch[2]);
      const img = await store.readCanvasImage(canvasId, fileName);
      if (request.headers['if-none-match'] === img.etag) {
        response.writeHead(304, {
          ETag: img.etag,
          'Cache-Control': 'private, max-age=3600',
        });
        response.end();
        return true;
      }
      response.writeHead(200, {
        'Content-Type': img.mimeType,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, max-age=3600',
        ETag: img.etag,
      });
      response.end(img.content);
      return true;
    }

    const artboardExportMatch = route.match(
      /^canvases\/([^/]+)\/artboards\/([^/]+)\/(bake|export-urhox-sprite)$/
    );
    if (method === 'POST' && artboardExportMatch) {
      const [, rawCanvas, rawNode, action] = artboardExportMatch;
      const canvasId = decodeRouteValue(rawCanvas);
      const nodeId = decodeRouteValue(rawNode);
      const body = await readJsonBody(request, MAX_JSON_BODY_BYTES);
      if (action === 'bake') {
        writeJson(
          response,
          200,
          await store.bakeArtboard(canvasId, nodeId, body as unknown as BakeSvgOptions)
        );
        return true;
      }
      const { expectedRevision, ...spriteOptions } = body;
      configureCaptureBrowserKeepAlive(HTTP_CAPTURE_IDLE_MS);
      const result = await store.exportArtboardUrhoXSprite(canvasId, nodeId, {
        ...(spriteOptions as unknown as UrhoXSpriteExportOptions & {
          targetDir: string;
          overwrite?: boolean;
        }),
        expectedRevision: expectedRevision as number | undefined,
      });
      writeJson(response, 200, result);
      return true;
    }
    const deliverMatch = route.match(/^canvases\/([^/]+)\/artboards\/([^/]+)\/deliver$/);
    if (method === 'POST' && deliverMatch) {
      const canvasId = decodeURIComponent(deliverMatch[1]);
      const nodeId = decodeURIComponent(deliverMatch[2]);
      const body = await readJsonBody(request, MAX_JSON_BODY_BYTES);
      if (
        body.profile !== undefined &&
        body.profile !== 'raw' &&
        body.profile !== 'web-css' &&
        body.profile !== 'urhox-svg'
      )
        throw new SvgStoreError('无效的 SVG 交付格式。', 400, 'INVALID_ARGS');
      const result = await store.deliverArtboard(canvasId, nodeId, {
        targetPath: typeof body.targetPath === 'string' ? body.targetPath : undefined,
        overwrite: body.overwrite === true,
        profile: body.profile as 'raw' | BakeSvgOptions['profile'] | undefined,
        segmentId: typeof body.segmentId === 'string' ? body.segmentId : undefined,
        expectedRevision: body.expectedRevision as number | undefined,
      });
      const { document, ...receipt } = result;
      writeJson(response, 200, { canvas: document, ...receipt });
      return true;
    }

    return false;
  } catch (error) {
    if (error instanceof SvgStoreError) {
      writeJson(response, error.status, {
        error: error.message,
        code: error.code,
        ...error.details,
      });
      return true;
    }
    throw error;
  }
}

export async function handleStandaloneSvgEditorRoute(options: {
  request: IncomingMessage;
  response: ServerResponse;
  method: string;
  pathname: string;
}): Promise<boolean> {
  if (!options.pathname.startsWith('/api/svg-editor/')) return false;
  const route = options.pathname.slice('/api/svg-editor/'.length);
  const store = new SvgCanvasFiles({
    mode: 'standalone',
    baseDir: path.join(getMakerHome(), 'svg-canvases'),
  });
  return dispatchSvgEditorRoute({
    request: options.request,
    response: options.response,
    method: options.method,
    route,
    store,
  });
}

export async function handleProjectSvgEditorRoute(options: {
  request: IncomingMessage;
  response: ServerResponse;
  method: string;
  suffix: string | undefined;
  key: string;
  registry: ConsoleProjects;
}): Promise<boolean> {
  if (!options.suffix?.startsWith('svg-editor/')) return false;
  const project = options.registry.resolve(options.key);
  const route = options.suffix.slice('svg-editor/'.length);
  const store = new SvgCanvasFiles({
    mode: 'project',
    projectRoot: project.path,
  });
  return dispatchSvgEditorRoute({
    request: options.request,
    response: options.response,
    method: options.method,
    route,
    store,
    projectName: path.basename(project.path),
    projectKey: options.key,
  });
}
