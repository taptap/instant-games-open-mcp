import http from 'node:http';
import path from 'node:path';
import { getCanvasModelPreviewHtml } from '../canvas/modelPreviewPage.js';
import { getPixelSceneHtml } from './pixelScene/page.js';
import { getSpriteStackingHtml, serveSpriteStackingResource } from './spriteStacking/page.js';
import { getUiMotionHtml, getUiMotionReference } from './uiMotion/page.js';
import { serveUiMotionSample } from './uiMotion/sample.js';
import { bundledRuntimeReference, serveMotionResource } from './uiMotion/bundled.js';
import { getOriginalMotionReference, serveOriginalMotion } from './uiMotion/originals.js';
import fs from 'node:fs';
import type { Socket } from 'node:net';
import { createHash } from 'node:crypto';
import { ConsoleProjects } from './projects.js';
import { ConsoleTasks } from './tasks.js';
import { ConsoleError, type ConsoleAction, type ConsoleExecutor } from './types.js';
import { sanitizeDiagnosticValue } from '../server/diagnosticRedaction.js';
import { checkMakerLuaLspEnvironmentAsync } from '../system/luaLsp.js';
import { PeriodicChecks } from '../system/periodicChecks.js';
import { ConsolePlugins, type ConsolePlugin } from './plugins.js';
import { readPreviewWindowSettings, savePreviewWindowSettings } from '../preview/windowSettings.js';
import { previewCacheUsage, clearPreviewCache } from '../preview/cacheManagement.js';
import { runtimeUpdateVersion, type RuntimeRelease } from '../preview/runtimeRelease.js';
import {
  webRuntimeUpdateVersion,
  type WebRuntimeInstallation,
  type WebRuntimeRelease,
} from '../preview/webRuntime.js';
import type { RuntimeInfo } from '../preview/protocol.js';
import {
  listValidationRuns,
  readValidationRun,
  readValidationLogs,
  readValidationPreparation,
  readValidationArtifact,
} from '../preview/validationHistory.js';
import { ConsoleUpdates } from './updates.js';
import { ConsoleDocuments } from './documents.js';
import { inspectContext } from './contextCheck.js';
import { readProjectCheck, architectureView } from '../projectCheck/store.js';
import { runAutoProjectCheck } from '../projectCheck/auto.js';
import { getArchitectureHtml } from './architecture/page.js';
import { CONSOLE_BG_PATTERN_DARK_JPEG, CONSOLE_BG_PATTERN_LIGHT_JPEG } from './bgPattern.js';
import { projectCheckImage } from './projectCheckMedia.js';
import { handleParticles } from './particles.js';
import { handleProjectAssetsRoute } from './projectAssets.js';
import { chooseProjectDirectory } from './folderPicker.js';
import { discoverConsoleProjects } from './projectDiscovery.js';
import { handleCanvasProjectRoute } from './canvasRoutes.js';
import { resolvedModelSettingsForDisplay } from './canvasRecognition.js';
import { handleUiEditorRoute, serveUiEditor } from './uiEditorRoutes.js';
import { UiRenderBridge } from '../uiEditor/renderBridge.js';
import { consoleThemeScript, consoleThemeStyles } from '../webTheme.js';
import { CanvasAutomationBridge } from '../canvas/automationBridge.js';
import { getCanvasPageHtml } from '../canvas/page.js';
import { getSvgEditorPageHtml } from '../svgEditor/page.js';
import { SvgCanvasFiles } from '../svgEditor/files.js';
import { SvgStoreError } from '../svgEditor/model.js';
import { getMakerHome } from '../storage.js';
import {
  mergeCanvasBackgroundPreferences,
  parseCanvasBackgroundPatch,
  type CanvasBackgroundPreferences,
} from '../svgEditor/canvasBackgroundPreferences.js';
import {
  handleProjectSvgEditorRoute,
  handleStandaloneSvgEditorRoute,
  serveSvgBoardRuntime,
  serveSvgParticleRuntime,
} from '../svgEditor/routes.js';
import { writePrivateJson } from '../system/privateJson.js';
import { logLifecycleEvent } from '../lifecycle.js';
import {
  visionSettingsForDisplay,
  saveVisionSettings,
  deleteVisionSettings,
  updateModelSettings,
} from './visionSettings.js';
import {
  createMakerRemoteProxyManager,
  type MakerRemoteProxyManager,
} from '../server/remoteProxyManager.js';
import {
  WorkbenchPresenceTracker,
  isValidWorkbenchSessionId,
  isWorkbenchPage,
} from './workbenchState.js';
import { ConsoleAgentBridge } from './agentBridge.js';

import { SVG_BOARD_RUNTIME_PATH } from '../svgEditor/boardRuntime.js';
import { SVG_PARTICLE_RUNTIME_PATH } from '../svgEditor/particleContract.js';
import { handleUrhoXWasmRoute } from '../urhoxWasm/routes.js';
import { UrhoXWasmSessionManager } from '../urhoxWasm/virtualPackage.js';

export function consoleSessionIdentity(
  origin: string,
  instanceId: string | undefined,
  pid: number,
  primary?: { origin: string; instanceId: string; pid: number },
  isIsolatedHome = false
) {
  return {
    origin,
    port: Number(new URL(origin).port),
    pid,
    instanceId: instanceId ?? null,
    isIsolatedHome,
    isPrimarySession: Boolean(
      !isIsolatedHome &&
        primary &&
        primary.origin === origin &&
        primary.instanceId === instanceId &&
        primary.pid === pid
    ),
    primaryOrigin: primary?.origin ?? null,
  };
}

interface PreviewModePreference {
  target: 'desktop' | 'web';
  authMode: 'guest' | 'player';
}

interface ConsolePreferencesData {
  svgCanvasBackground: CanvasBackgroundPreferences | null;
  selectedProjectKey: string | null;
  previewModes: Record<string, PreviewModePreference>;
}

function normalizePreviewModePreference(value: unknown): PreviewModePreference | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as { target?: unknown; authMode?: unknown };
  if (
    (record.target !== 'desktop' && record.target !== 'web') ||
    (record.authMode !== 'guest' && record.authMode !== 'player')
  ) {
    return null;
  }
  return { target: record.target, authMode: record.authMode };
}

function readConsolePreferences(filename?: string): ConsolePreferencesData {
  const empty: ConsolePreferencesData = {
    selectedProjectKey: null,
    previewModes: {},
    svgCanvasBackground: null,
  };
  if (!filename) return empty;
  try {
    const stat = fs.lstatSync(filename);
    if (!stat.isFile() || stat.size > 64 * 1024) return empty;
    const value = JSON.parse(fs.readFileSync(filename, 'utf8')) as {
      schema?: unknown;
      selectedProjectKey?: unknown;
      previewModes?: unknown;
      svgCanvasBackground?: unknown;
    };
    if (value.schema !== 1) return empty;
    const selectedProjectKey =
      typeof value.selectedProjectKey === 'string' ? value.selectedProjectKey : null;
    const previewModes: Record<string, PreviewModePreference> = {};
    if (
      value.previewModes &&
      typeof value.previewModes === 'object' &&
      !Array.isArray(value.previewModes)
    ) {
      for (const [key, item] of Object.entries(value.previewModes as Record<string, unknown>)) {
        if (Object.keys(previewModes).length >= 64) break;
        if (!key || key.length > 128) continue;
        const normalized = normalizePreviewModePreference(item);
        if (normalized) previewModes[key] = normalized;
      }
    }
    const background = parseCanvasBackgroundPatch(value.svgCanvasBackground);
    return {
      selectedProjectKey,
      previewModes,
      svgCanvasBackground: background ? mergeCanvasBackgroundPreferences(null, background) : null,
    };
  } catch {
    return empty;
  }
}

/** Loopback port for the console: random by default, pinned when a dev instance sets the env var. */
function consolePort(): number {
  const raw = Number(process.env.MAKER_CONSOLE_PORT);
  return Number.isInteger(raw) && raw > 0 && raw < 65536 ? raw : 0;
}
export async function startConsoleServer(options: {
  registry: ConsoleProjects;
  execute: ConsoleExecutor;
  html: string;
  version: string;
  distribution?: string;
  packageRoot?: string;
  historyFile?: string;
  preferencesFile?: string;
  workbenchSettingsFile?: string;
  openGuardFile?: string;
  instanceId?: string;
  isIsolatedHome?: boolean;
  readPrimarySession?: () => { origin: string; instanceId: string; pid: number } | undefined;
  idleMs?: number;
  maxInactiveMs?: number;
  hasActivePreview?: () => boolean;
  now?: () => number;
  drainMs?: number;
  onDraining?: () => void;
  closePreviews?: () => Promise<void>;
  /** @deprecated One-shot release override for legacy callers/tests; prefer fetchRuntimeRelease for periodic checks. */
  runtimeRelease?: Promise<RuntimeRelease | undefined>;
  /** @deprecated One-shot release override for legacy callers/tests; prefer fetchWebRuntimeRelease for periodic checks. */
  webRuntimeRelease?: Promise<WebRuntimeRelease | undefined>;
  fetchRuntimeRelease?: (signal: AbortSignal) => Promise<RuntimeRelease | undefined>;
  fetchWebRuntimeRelease?: (signal: AbortSignal) => Promise<WebRuntimeRelease | undefined>;
  runtimeCheckIntervalMs?: number;
  periodicChecks?: PeriodicChecks;
  plugins?: readonly ConsolePlugin[];
  remoteProxyManager?: MakerRemoteProxyManager;
  preferredPort?: number;
  agentBridgeIpcPath?: string;
  agentBridgeDir?: string;
  agentBridgeAckTimeoutMs?: number;
  disableAgentBridge?: boolean;
}) {
  const now = options.now || Date.now;
  const idleMs = options.idleMs ?? 30 * 60 * 1000;
  const maxInactiveMs = options.maxInactiveMs ?? 2 * 60 * 60 * 1000;
  const runtimeCheckIntervalMs = options.runtimeCheckIntervalMs ?? 30 * 60 * 1000;
  const periodicChecks = options.periodicChecks ?? new PeriodicChecks({ now });
  let lastActivity = now();
  let lastMeaningfulActivity = now();
  const touch = (): void => {
    const ts = now();
    lastActivity = ts;
    lastMeaningfulActivity = ts;
  };
  const touchHeartbeat = (): void => {
    lastActivity = now();
  };
  const tasks = new ConsoleTasks(options.registry, options.execute, options.historyFile, touch);
  const plugins = new ConsolePlugins(options.registry, options.plugins);
  const updates = new ConsoleUpdates(
    options.version,
    options.distribution,
    undefined,
    undefined,
    periodicChecks
  );
  const documents = new ConsoleDocuments(options.packageRoot || '');
  const canvasAutomation = new CanvasAutomationBridge(now);
  const workbenchPresence = new WorkbenchPresenceTracker({
    now,
    settingsFile: options.workbenchSettingsFile,
    openGuardFile: options.openGuardFile,
  });
  const CONSOLE_LOG_LIMIT = 300;
  const consoleLogEntries: Array<{ line: string; projectKey?: string }> = [];
  let consoleLogsTruncated = false;
  const appendConsoleLog = (
    level: 'info' | 'warn' | 'error',
    scope: string,
    message: string,
    projectKey?: string
  ) => {
    const tag = level === 'error' ? 'ERROR' : level === 'warn' ? 'WARN' : 'INFO';
    const d = new Date(now());
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const ss = String(d.getSeconds()).padStart(2, '0');
    const safeMsg = String(sanitizeDiagnosticValue(message))
      .replace(/[\r\n]+/g, ' ')
      .trim();
    if (!safeMsg) return;
    consoleLogEntries.push({
      line: `[${hh}:${mm}:${ss}] [${tag}] [${scope}] ${safeMsg.slice(0, 500)}`,
      ...(projectKey ? { projectKey } : {}),
    });
    if (consoleLogEntries.length > CONSOLE_LOG_LIMIT) {
      consoleLogEntries.shift();
      consoleLogsTruncated = true;
    }
  };
  const agentBridge = new ConsoleAgentBridge({
    instanceId: options.instanceId,
    registry: options.registry,
    tasks,
    onActivity: touch,
    onLog: (level, message, projectKey) => appendConsoleLog(level, 'bridge', message, projectKey),
    ipcPath: options.agentBridgeIpcPath,
    bridgeDir: options.agentBridgeDir,
    ackTimeoutMs: options.agentBridgeAckTimeoutMs,
    now,
    enabled: options.disableAgentBridge !== true,
  });
  const uiRender = new UiRenderBridge();
  const urhoxWasmSessions = new UrhoXWasmSessionManager();
  const resolveProjectRoot = (key: string): string | undefined => {
    try {
      return options.registry.resolve(key).path;
    } catch {
      return undefined;
    }
  };
  const remoteProxyManager = options.remoteProxyManager || createMakerRemoteProxyManager();
  let preferences = readConsolePreferences(options.preferencesFile);
  function savePreferences(next: ConsolePreferencesData) {
    const { svgCanvasBackground, previewModes, selectedProjectKey } = next;
    if (options.preferencesFile) {
      writePrivateJson(options.preferencesFile, {
        schema: 1,
        selectedProjectKey,
        ...(Object.keys(previewModes).length ? { previewModes } : {}),
        ...(svgCanvasBackground != null ? { svgCanvasBackground } : {}),
      });
    }
    preferences = next;
  }
  if (!periodicChecks.has('lua-lsp.status')) {
    periodicChecks.register<Record<string, unknown>>({
      id: 'lua-lsp.status',
      intervalMs: 30_000,
      mode: 'stale-while-revalidate',
      runOnStart: false,
      initialValue: { ready: false, status: 'checking', version: null },
      check: async (signal) => {
        try {
          const environment = await checkMakerLuaLspEnvironmentAsync(signal);
          return {
            ready: environment.ready,
            status: environment.status,
            version: environment.version || null,
            nextAction: environment.nextAction,
            error: environment.error ? environment.error.slice(0, 512) : null,
          };
        } catch (error) {
          return {
            ready: false,
            status: 'setup_failed',
            version: null,
            error: String(
              sanitizeDiagnosticValue(error instanceof Error ? error.message : error)
            ).slice(0, 512),
          };
        }
      },
    });
  }
  if (options.fetchRuntimeRelease && !periodicChecks.has('runtime.desktop')) {
    periodicChecks.register<RuntimeRelease | undefined>({
      id: 'runtime.desktop',
      intervalMs: runtimeCheckIntervalMs,
      mode: 'interval',
      runOnStart: true,
      check: (signal) => options.fetchRuntimeRelease!(signal),
    });
  }
  if (options.fetchWebRuntimeRelease && !periodicChecks.has('runtime.web')) {
    periodicChecks.register<WebRuntimeRelease | undefined>({
      id: 'runtime.web',
      intervalMs: runtimeCheckIntervalMs,
      mode: 'interval',
      runOnStart: true,
      check: (signal) => options.fetchWebRuntimeRelease!(signal),
    });
  }
  periodicChecks.start();
  const luaLspStatus = (): Record<string, unknown> =>
    periodicChecks.get<Record<string, unknown>>('lua-lsp.status') || {
      ready: false,
      status: 'checking',
      version: null,
    };
  const previewsActive = (): boolean => {
    try {
      return options.hasActivePreview?.() ?? false;
    } catch {
      return true;
    }
  };
  let origin = '';
  let draining = false;
  let selectingFolder = false;
  let closePromise: Promise<void> | undefined;
  let shutdownError: string | undefined;
  let proxyClosed = false;
  let previewsClosed = false;
  let resolveClosed!: () => void;
  const closed = new Promise<void>((resolve) => {
    resolveClosed = resolve;
  });
  const sockets = new Set<Socket>();
  const readers = new Set<Promise<unknown>>();
  const canvasOperations = new Set<Promise<unknown>>();
  const readAbort = new AbortController();
  let activeQueries = 0;
  function trackCanvasOperation<T>(operation: Promise<T>): Promise<T> {
    const pending = Promise.resolve(operation);
    canvasOperations.add(pending);
    return pending.finally(() => {
      canvasOperations.delete(pending);
    });
  }
  async function read<T>(operation: () => Promise<T>, projectQuery = true): Promise<T> {
    if (projectQuery && activeQueries >= 4)
      throw new ConsoleError('Too many active project queries. Try again shortly.', 429);
    if (projectQuery) activeQueries++;
    const pending = Promise.resolve().then(operation);
    readers.add(pending);
    try {
      return await pending;
    } finally {
      readers.delete(pending);
      if (projectQuery) activeQueries--;
    }
  }
  // Hash trusted, generated inline scripts; this is not an HTML sanitizer.
  const scriptHashes = [...options.html.matchAll(/<script>([\s\S]*?)<\/script>/gi)].map(
    (match) => `'sha256-${createHash('sha256').update(match[1]).digest('base64')}'`
  );
  const server = http.createServer(async (request, response) => {
    const json = (status: number, value: unknown): void => {
      response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      response.end(JSON.stringify(value));
    };
    const bodyForMutation = async (maxBytes = 16384): Promise<Record<string, unknown>> => {
      const body = await readBody(request, maxBytes);
      if (draining)
        throw new ConsoleError('Console is shutting down. No new operations are accepted.', 503);
      return body;
    };
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'none'",
        `script-src ${scriptHashes.join(' ') || "'none'"}`,
        "style-src 'unsafe-inline'",
        "img-src 'self' data: https://tapcode-sce.spark.xd.com",
        "media-src 'self'",
        "connect-src 'self'",
        'frame-src http://127.0.0.1:* https://liangdong-ttm.github.io',
        "base-uri 'none'",
        "form-action 'none'",
        "frame-ancestors 'none'",
      ].join('; ')
    );
    try {
      if (
        draining &&
        !(request.method === 'GET' && request.url === '/api/health') &&
        !(request.method === 'POST' && request.url === '/api/shutdown')
      )
        throw new ConsoleError('Console is shutting down. No new operations are accepted.', 503);
      const url = new URL(request.url || '/', origin);
      const isSvgRuntimeRead =
        (request.method === 'GET' || request.method === 'HEAD') &&
        (url.pathname === SVG_BOARD_RUNTIME_PATH || url.pathname === SVG_PARTICLE_RUNTIME_PATH);
      const isSandboxedPluginAssetRead =
        (request.method === 'GET' || request.method === 'HEAD') &&
        request.headers.origin === 'null' &&
        /^\/api\/(?:projects\/[^/]+\/)?svg-editor\/canvases\/[^/]+\/plugins\/[^/]+(?:\/.*)?$/.test(
          url.pathname
        );
      if (
        request.headers.host !== new URL(origin).host ||
        (request.headers.origin &&
          request.headers.origin !== origin &&
          !isSandboxedPluginAssetRead &&
          !(isSvgRuntimeRead && request.headers.origin === 'null')) ||
        (request.headers['sec-fetch-site'] === 'cross-site' && !isSvgRuntimeRead)
      ) {
        throw new ConsoleError('Foreign host or origin rejected.', 403);
      }
      if (isSvgRuntimeRead) {
        const serve =
          url.pathname === SVG_PARTICLE_RUNTIME_PATH
            ? serveSvgParticleRuntime
            : serveSvgBoardRuntime;
        serve(response, request.method ?? 'GET');
        return;
      }
      if (url.pathname === '/urhox-wasm/player' || url.pathname.startsWith('/api/urhox-wasm/')) {
        const mutatesSession = request.method === 'POST' || request.method === 'DELETE';
        if (mutatesSession && request.headers.origin !== origin) {
          throw new ConsoleError('Same-origin writes are required.', 403);
        }
        const pending = handleUrhoXWasmRoute(request, response, url.pathname, url, {
          origin,
          sessions: urhoxWasmSessions,
          resolveProjectRoot,
          readCanvasArtboards: async ({ projectKey, canvasId, nodeIds, maxSvgBytes }) => {
            const projectRoot =
              projectKey === undefined ? undefined : resolveProjectRoot(projectKey);
            if (projectKey !== undefined && !projectRoot) return new Map();
            const store = projectRoot
              ? new SvgCanvasFiles({ mode: 'project', projectRoot })
              : new SvgCanvasFiles({
                  mode: 'standalone',
                  baseDir: path.join(getMakerHome(), 'svg-canvases'),
                });
            try {
              const { nodes } = await store.readNodeSvgSnapshots(canvasId, nodeIds, maxSvgBytes);
              return new Map(
                Array.from(nodes, ([id, { node, content }]) => [
                  id,
                  {
                    title: node.title,
                    svg: content.toString('utf8'),
                    spec: node.spec,
                    contentHash: node.contentHash,
                  },
                ])
              );
            } catch (error) {
              if (
                error instanceof SvgStoreError &&
                (error.code === 'NOT_FOUND' || error.code === 'INVALID_ID')
              ) {
                return new Map();
              }
              throw error;
            }
          },
        });
        const handled = await (mutatesSession ? trackCanvasOperation(pending) : pending);
        if (handled) return;
      }
      if (request.method === 'GET' && url.pathname === '/ui-motion/runtime-reference') {
        json(200, bundledRuntimeReference());
        return;
      }
      if (request.method === 'GET' && url.pathname === '/ui-motion/resource') {
        await serveMotionResource(url, response);
        return;
      }
      if (request.method === 'GET' && url.pathname === '/sprite-stacking/resource') {
        await serveSpriteStackingResource(response);
        return;
      }
      if (request.method === 'GET' && url.pathname === '/ui-motion/vector-sample') {
        response.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
        serveUiMotionSample(response);
        return;
      }
      if (request.method === 'GET' && url.pathname === '/ui-motion/motion-lab') {
        response.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
        serveUiMotionSample(response, 'lab');
        return;
      }
      if (request.method === 'GET' && url.pathname === '/ui-motion/original-reference') {
        const reference = getOriginalMotionReference(url.searchParams.get('id') || '');
        if (!reference) throw new ConsoleError('原版演示尚未接入或示例不存在。', 404);
        json(200, reference);
        return;
      }
      if (request.method === 'GET' && url.pathname.startsWith('/ui-motion/original/')) {
        response.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
        await serveOriginalMotion(url, response);
        return;
      }
      if (
        request.method === 'GET' &&
        ['/ui-motion/reference', '/ui-motion/demo'].includes(url.pathname)
      ) {
        const id = url.searchParams.get('id') || '';
        const reference = getUiMotionReference(id);
        if (!reference) throw new ConsoleError('未找到该 UI 动效示例。', 404);
        if (url.pathname === '/ui-motion/reference') json(200, reference);
        else {
          response.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Content-Disposition': 'attachment; filename="maker-ui-motion-' + id + '.html"',
          });
          response.end(reference.files[0].content);
        }
        return;
      }
      if (request.method === 'GET' && url.pathname === '/console-theme.css') {
        response.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' });
        response.end(consoleThemeStyles);
        return;
      }
      if (request.method === 'GET' && url.pathname === '/console-theme.js') {
        response.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' });
        response.end(consoleThemeScript);
        return;
      }
      if (
        request.method === 'GET' &&
        (url.pathname === '/console-bg-pattern.jpg' ||
          url.pathname === '/console-bg-pattern-dark.jpg')
      ) {
        const payload =
          url.pathname === '/console-bg-pattern-dark.jpg'
            ? CONSOLE_BG_PATTERN_DARK_JPEG
            : CONSOLE_BG_PATTERN_LIGHT_JPEG;
        response.writeHead(200, {
          'Content-Type': 'image/jpeg',
          'Cache-Control': 'public, max-age=86400',
        });
        response.end(payload);
        return;
      }
      if (request.method === 'GET' && url.pathname.startsWith('/ui-editor/')) {
        response.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
        await read(() => serveUiEditor(url, response), false);
        return;
      }
      if (request.method === 'GET' && url.pathname === '/favicon.ico') {
        response.writeHead(204);
        response.end();
        return;
      }
      if (request.method === 'GET' && url.pathname === '/web-preview/pending') {
        response.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cross-Origin-Opener-Policy': 'same-origin',
          'Cross-Origin-Embedder-Policy': 'credentialless',
        });
        response.end(
          '<!doctype html><html lang="zh-CN"><meta charset="utf-8">' +
            '<meta name="viewport" content="width=device-width, initial-scale=1">' +
            '<title>正在启动 Web 预览</title>' +
            '<style>body{margin:0;min-height:100vh;display:grid;place-items:center;' +
            'background:#111418;color:#d6dde6;font:16px system-ui}</style>' +
            '<main role="status">正在准备 Web Runtime 预览，请稍候…</main></html>'
        );
        return;
      }
      if (request.method === 'GET' && url.pathname === '/') {
        response.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cross-Origin-Opener-Policy': 'same-origin',
          'Cross-Origin-Embedder-Policy': 'credentialless',
        });
        response.end(options.html);
        return;
      }
      if (
        request.method === 'GET' &&
        [
          '/canvas',
          '/canvas-model-preview',
          '/ui-motion',
          '/sprite-stacking',
          '/pixel-scene',
          '/project-architecture',
          '/svg-editor/',
        ].includes(url.pathname)
      ) {
        const html =
          url.pathname === '/pixel-scene'
            ? getPixelSceneHtml()
            : url.pathname === '/sprite-stacking'
              ? getSpriteStackingHtml()
              : url.pathname === '/project-architecture'
                ? getArchitectureHtml()
                : url.pathname === '/ui-motion'
                  ? getUiMotionHtml()
                  : url.pathname === '/canvas'
                    ? getCanvasPageHtml()
                    : url.pathname === '/svg-editor/'
                      ? getSvgEditorPageHtml(preferences.svgCanvasBackground)
                      : getCanvasModelPreviewHtml();
        const source = html.match(/<script>([\s\S]*?)<\/script>/i)?.[1] ?? '';
        const hash = createHash('sha256').update(source).digest('base64');
        response.setHeader(
          'Content-Security-Policy',
          [
            "default-src 'none'",
            `script-src 'sha256-${hash}'`,
            "style-src 'unsafe-inline'",
            "img-src 'self' data: blob:",
            "media-src 'self'",
            url.pathname === '/svg-editor/'
              ? "frame-src 'self' http://127.0.0.1:* http://localhost:*"
              : "frame-src 'self'",
            "connect-src 'self'",
            "base-uri 'none'",
            "form-action 'none'",
            "frame-ancestors 'self'",
          ].join('; ')
        );
        const pageHeaders: Record<string, string> = {
          'Content-Type': 'text/html; charset=utf-8',
          // Embedded documents need this policy to load inside the isolated workbench.
          'Cross-Origin-Embedder-Policy': 'credentialless',
        };
        // The SVG editor also hosts multithreaded WASM when opened as a top-level page.
        if (url.pathname === '/svg-editor/') {
          pageHeaders['Cross-Origin-Opener-Policy'] = 'same-origin';
        }
        response.writeHead(200, pageHeaders);
        response.end(html);
        return;
      }
      if (
        request.method !== 'GET' &&
        !(request.method === 'HEAD' && isSandboxedPluginAssetRead) &&
        request.headers.origin !== origin
      )
        throw new ConsoleError('Same-origin writes are required.', 403);
      if (request.method === 'GET' && url.pathname === '/api/maker/console/status') {
        json(
          200,
          consoleSessionIdentity(
            origin,
            options.instanceId,
            process.pid,
            options.readPrimarySession?.(),
            options.isIsolatedHome
          )
        );
        return;
      }
      if (request.method === 'GET' && url.pathname === '/api/health') {
        const presence = workbenchPresence.snapshot();
        json(200, {
          instanceId: options.instanceId,
          draining,
          shutdownError,
          tabsCount: presence.tabsCount,
          autoOpenWorkbench: presence.autoOpenWorkbench,
          ...(agentBridge.ipcPath ? { bridgeIpcPath: agentBridge.ipcPath } : {}),
        });
        return;
      }
      if (request.method === 'GET' && url.pathname === '/api/console-logs') {
        // Read-only diagnostic view: never reset 2h meaningful inactivity timer.
        const projectKey = url.searchParams.get('project') || undefined;
        let resolvedProjectKey: string | undefined;
        let boundLine = '[INFO] [bridge] 当前未选择项目';
        if (projectKey) {
          try {
            const proj = options.registry.resolve(projectKey);
            resolvedProjectKey = proj.key;
            const view = agentBridge.getSessionForProject(proj.key);
            boundLine = view.session
              ? `[INFO] [bridge] 当前项目绑定：${view.session.hostName}（${view.session.label}）`
              : '[WARN] [bridge] 当前项目未绑定在线 AI 对话（若从 Cindy 打开仍未连接，请检查下方桥接日志或确认无旧控制台进程冲突）';
          } catch {
            boundLine = '[WARN] [bridge] 当前项目未登记或已失效';
          }
        }
        const summaryLines = [
          `[INFO] [console] 实例：${options.instanceId || 'unknown'} · 版本：${options.version} · 发行版：${options.distribution || '独立发行'} · 端口：${origin.replace(/^https?:\/\/[^:]+:/, '')}`,
          agentBridge.ipcPath
            ? `[INFO] [bridge] IPC 管道：${agentBridge.ipcPath}`
            : '[WARN] [bridge] IPC 管道未启用或已降级',
          boundLine,
        ];
        const scopedLines = consoleLogEntries
          .filter((entry) => !entry.projectKey || entry.projectKey === resolvedProjectKey)
          .map((entry) => entry.line);
        const lines = [...summaryLines, ...scopedLines];
        json(200, {
          ok: true,
          id: options.instanceId || 'console',
          truncated: consoleLogsTruncated,
          lines,
          text: lines.join('\n'),
        });
        return;
      }
      if (request.method === 'GET' && url.pathname === '/api/presence') {
        // Strictly read-only: never call touch() so status probes cannot prevent idle shutdown.
        const projectKey = url.searchParams.get('project') || undefined;
        const snapshot = workbenchPresence.snapshot(projectKey);
        const canvasPages = projectKey ? canvasAutomation.list(projectKey) : [];
        json(200, {
          instanceId: options.instanceId,
          ...snapshot,
          canvasPageReady: canvasPages.length > 0,
          ...(canvasPages[0]
            ? { canvasPageId: canvasPages[0].id, canvasId: canvasPages[0].canvasId }
            : {}),
        });
        return;
      }
      if (url.pathname === '/api/settings/workbench') {
        const projectKey = url.searchParams.get('project') || undefined;
        if (request.method === 'GET') {
          json(200, workbenchPresence.getSettings(projectKey));
        } else if (request.method === 'PUT') {
          const body = await bodyForMutation();
          const payload =
            projectKey &&
            body &&
            typeof body === 'object' &&
            !Array.isArray(body) &&
            body.projectKey === undefined &&
            body.projectDir === undefined
              ? { ...body, projectKey }
              : body;
          const saved = workbenchPresence.updateSettings(payload);
          touch();
          json(200, saved);
        } else {
          throw new ConsoleError('制造工作台设置接口不支持此操作。', 405);
        }
        return;
      }
      if (request.method === 'POST' && url.pathname === '/api/workbench/open-intent') {
        const body = await bodyForMutation();
        const projectKey =
          typeof body.projectKey === 'string' && body.projectKey.length > 0
            ? body.projectKey
            : undefined;
        if (projectKey && projectKey.length > 128) {
          throw new ConsoleError('Invalid projectKey.', 400);
        }
        let targetPage: ReturnType<typeof isWorkbenchPage> extends boolean
          ? Parameters<WorkbenchPresenceTracker['evaluateOpenIntent']>[0]['page']
          : never;
        if (body.page !== undefined) {
          if (!isWorkbenchPage(body.page)) {
            throw new ConsoleError('Invalid workbench page.', 400);
          }
          targetPage = body.page;
        }
        const sessionId =
          body.sessionId !== undefined && body.sessionId !== null
            ? isValidWorkbenchSessionId(body.sessionId)
              ? body.sessionId
              : (() => {
                  throw new ConsoleError('sessionId 格式无效。', 400);
                })()
            : undefined;
        const templateCategory =
          typeof body.templateCategory === 'string' && body.templateCategory.trim()
            ? body.templateCategory.trim().slice(0, 64)
            : undefined;
        const templateQ =
          typeof body.templateQ === 'string' && body.templateQ.trim()
            ? body.templateQ.trim().slice(0, 120)
            : undefined;
        const uiFile =
          typeof body.uiFile === 'string' && body.uiFile.trim()
            ? body.uiFile.trim().slice(0, 512)
            : undefined;
        const headlessReason =
          typeof body.headlessReason === 'string' && body.headlessReason.trim()
            ? body.headlessReason.trim().slice(0, 64)
            : undefined;
        const canvasPages = projectKey ? canvasAutomation.list(projectKey) : [];
        const intent = workbenchPresence.evaluateOpenIntent({
          projectKey,
          page: targetPage,
          templateCategory,
          templateQ,
          uiFile,
          sessionId,
          auto: body.auto === true,
          forceOpen: body.forceOpen === true,
          noOpen: body.noOpen === true,
          headlessReason,
          canvasReady: canvasPages.length > 0,
          canvasPageId: canvasPages[0]?.id,
        });
        if (intent.shouldOpen || intent.shouldOpenUrl || intent.navigationQueued) {
          touch();
        }
        json(200, intent);
        return;
      }
      if (request.method === 'POST' && url.pathname === '/api/workbench/open-failed') {
        const body = await readBody(request);
        workbenchPresence.recordOpenFailed(body.projectKey);
        json(200, { ok: true });
        return;
      }
      if (url.pathname.startsWith('/api/svg-editor/')) {
        if (
          await handleStandaloneSvgEditorRoute({
            request,
            response,
            remoteProxyManager,
            trackOperation: trackCanvasOperation,
            method: request.method || 'GET',
            pathname: url.pathname,
          })
        ) {
          if (request.method !== 'GET' && request.method !== 'HEAD') touch();
          else touchHeartbeat();
          return;
        }
        throw new ConsoleError('Not found.', 404);
      }
      if (url.pathname === '/api/settings/models') {
        const key = url.searchParams.get('project');
        const root = key ? options.registry.resolve(key).path : undefined;
        if (request.method === 'PUT') updateModelSettings(await readBody(request));
        else if (request.method !== 'GET')
          throw new ConsoleError('模型设置接口不支持此操作。', 405);
        json(200, await resolvedModelSettingsForDisplay(root));
        return;
      }
      if (url.pathname === '/api/settings/ui-vision') {
        if (request.method === 'GET') json(200, visionSettingsForDisplay());
        else if (request.method === 'PUT') json(200, saveVisionSettings(await readBody(request)));
        else if (request.method === 'DELETE') json(200, deleteVisionSettings());
        else throw new ConsoleError('识图设置接口不支持此操作。', 405);
        return;
      }
      if (request.method === 'GET' && url.pathname === '/api/console-preferences') {
        const { selectedProjectKey, previewModes } = preferences;
        const validProjects = options.registry.list().filter((item) => item.valid);
        const validKeys = new Set(validProjects.map((item) => item.key));
        const project = selectedProjectKey
          ? validProjects.find((item) => item.key === selectedProjectKey)
          : undefined;
        const filteredPreviewModes: Record<string, PreviewModePreference> = {};
        for (const [key, mode] of Object.entries(previewModes)) {
          if (validKeys.has(key)) filteredPreviewModes[key] = mode;
        }
        json(200, {
          selectedProjectKey: project?.key || null,
          ...(Object.keys(filteredPreviewModes).length > 0
            ? { previewModes: filteredPreviewModes }
            : {}),
        });
        return;
      }
      if (request.method === 'PUT' && url.pathname === '/api/console-preferences') {
        const body = await bodyForMutation();
        const hasSelected = Object.prototype.hasOwnProperty.call(body, 'selectedProjectKey');
        const hasPreviewMode = Object.prototype.hasOwnProperty.call(body, 'previewMode');
        if (!hasSelected && !hasPreviewMode) {
          throw new ConsoleError('Invalid console preference.');
        }
        let nextSelectedProjectKey = preferences.selectedProjectKey;
        if (hasSelected) {
          const value = body.selectedProjectKey;
          if (value !== null && (typeof value !== 'string' || value.length > 128)) {
            throw new ConsoleError('Invalid selected project preference.');
          }
          if (typeof value === 'string') {
            const project = options.registry.resolve(value);
            if (!project.valid)
              throw new ConsoleError('The selected project is no longer valid.', 409);
          }
          nextSelectedProjectKey = typeof value === 'string' ? value : null;
        }
        let nextPreviewEntry: [string, PreviewModePreference] | undefined;
        if (hasPreviewMode) {
          const entry = body.previewMode as {
            projectKey?: unknown;
            target?: unknown;
            authMode?: unknown;
          } | null;
          const projectKey = entry?.projectKey;
          const normalized = normalizePreviewModePreference(entry);
          if (
            typeof projectKey !== 'string' ||
            !projectKey ||
            projectKey.length > 128 ||
            !normalized
          ) {
            throw new ConsoleError('Invalid preview mode preference.');
          }
          const project = options.registry.resolve(projectKey);
          if (!project.valid)
            throw new ConsoleError('The selected project is no longer valid.', 409);
          nextPreviewEntry = [projectKey, normalized];
        }
        const nextPreviewModes: Record<string, PreviewModePreference> = {
          ...preferences.previewModes,
        };
        if (nextPreviewEntry) {
          nextPreviewModes[nextPreviewEntry[0]] = nextPreviewEntry[1];
          const keys = Object.keys(nextPreviewModes);
          while (keys.length > 64) {
            const oldest = keys.shift();
            if (oldest && oldest !== nextPreviewEntry[0]) delete nextPreviewModes[oldest];
          }
        }
        try {
          savePreferences({
            ...preferences,
            selectedProjectKey: nextSelectedProjectKey,
            previewModes: nextPreviewModes,
          });
        } catch {
          throw new ConsoleError('Could not save the console project preference.', 500);
        }
        touch();
        json(200, {
          ok: true,
          selectedProjectKey: nextSelectedProjectKey,
          previewModes: nextPreviewModes,
        });
        return;
      }
      if (url.pathname === '/api/console-preferences/svg-canvas-background') {
        if (request.method === 'GET') {
          json(200, { background: preferences.svgCanvasBackground });
          return;
        }
        if (request.method === 'PATCH') {
          const body = await bodyForMutation();
          const { ifUnset, ...fields } = body;
          const patch = parseCanvasBackgroundPatch(fields);
          if (!patch || (ifUnset !== undefined && typeof ifUnset !== 'boolean')) {
            throw new ConsoleError('Invalid SVG canvas background preferences.');
          }
          if (!ifUnset || !preferences.svgCanvasBackground) {
            try {
              const background = mergeCanvasBackgroundPreferences(
                preferences.svgCanvasBackground,
                patch
              );
              savePreferences({ ...preferences, svgCanvasBackground: background });
            } catch {
              throw new ConsoleError('Could not save the SVG canvas background preferences.', 500);
            }
          }
          touch();
          json(200, { background: preferences.svgCanvasBackground });
          return;
        }
      }
      if (request.method === 'POST' && url.pathname === '/api/activity') {
        const body = await bodyForMutation();
        const heartbeat = workbenchPresence.recordHeartbeat({
          tabId: body.tabId,
          projectKey: body.projectKey,
          page: body.page,
          visible: body.visible,
        });
        if (body.kind === 'heartbeat') touchHeartbeat();
        else touch();
        json(200, { ok: true, ...(heartbeat.command ? { command: heartbeat.command } : {}) });
        return;
      }
      if (request.method === 'POST' && url.pathname === '/api/activity/leave') {
        const body = await readBody(request);
        workbenchPresence.recordLeave(body.tabId);
        json(200, { ok: true });
        return;
      }
      if (request.method === 'GET' && url.pathname === '/api/state') {
        const headerTabId = request.headers['x-maker-tab-id'];
        const tabId =
          url.searchParams.get('tabId') ||
          (typeof headerTabId === 'string' ? headerTabId : undefined);
        const pendingCommand = tabId ? workbenchPresence.consumeCommand(tabId) : undefined;
        const headerProjectKey = request.headers['x-maker-project-key'];
        const requestedProject =
          url.searchParams.get('project') ||
          (typeof headerProjectKey === 'string' ? headerProjectKey : undefined);
        let agentBridgeView: ReturnType<ConsoleAgentBridge['getSessionForProject']> | undefined;
        if (requestedProject && requestedProject.trim()) {
          try {
            const resolved = options.registry.resolve(requestedProject.trim());
            agentBridgeView = agentBridge.getSessionForProject(resolved.key);
          } catch {
            // Invalid/unregistered project simply omits agentBridge view.
          }
        }
        json(200, {
          version: options.version,
          distribution: options.distribution || 'standalone',
          platform: process.platform,
          instanceId: options.instanceId,
          projects: options.registry.list(),
          tasks: tasks.list(),
          plugins: plugins.list(),
          luaLsp: luaLspStatus(),
          update: updates.job,
          ...(pendingCommand ? { pendingCommand } : {}),
          ...(agentBridgeView ? { agentBridge: agentBridgeView } : {}),
        });
        return;
      }
      if (request.method === 'POST' && url.pathname === '/api/agent-bridge/dispatch') {
        const body = await bodyForMutation();
        const result = await agentBridge.dispatch({
          projectKey: body.projectKey,
          sessionId: body.sessionId,
          requestKey: body.requestKey,
          action: body.action,
          taskId: body.taskId,
          mode: body.mode,
          prompt: body.prompt,
          title: body.title,
        });
        touch();
        json(200, result);
        return;
      }
      if (request.method === 'GET' && url.pathname === '/api/versions') {
        json(200, await updates.list());
        return;
      }
      if (request.method === 'GET' && url.pathname === '/api/documents') {
        const key = url.searchParams.get('project');
        const directory = key ? options.registry.resolve(key).path : undefined;
        const id = url.searchParams.get('id');
        json(200, id ? documents.read(id, directory) : documents.list(directory));
        return;
      }
      if (request.method === 'POST' && url.pathname === '/api/update') {
        const body = await bodyForMutation();
        json(202, await updates.start(body.version));
        touch();
        return;
      }
      if (request.method === 'POST' && url.pathname === '/api/projects/select-folder') {
        await bodyForMutation();
        if (selectingFolder) throw new ConsoleError('文件夹选择或扫描正在进行，请稍候。', 409);
        selectingFolder = true;
        touch();
        const selection = new AbortController();
        const cancelSelection = () => selection.abort();
        response.once('close', cancelSelection);
        try {
          const directory = await chooseProjectDirectory(process.platform, selection.signal);
          selection.signal.throwIfAborted();
          json(
            200,
            directory
              ? await discoverConsoleProjects(directory, options.registry)
              : { cancelled: true }
          );
        } finally {
          response.removeListener('close', cancelSelection);
          selectingFolder = false;
          touch();
        }
        return;
      }
      if (request.method === 'POST' && url.pathname === '/api/projects') {
        const body = await bodyForMutation();
        if (typeof body.path !== 'string') throw new ConsoleError('Project path is required.');
        const project = options.registry.add(body.path);
        touch();
        json(200, project);
        return;
      }
      if (request.method === 'POST' && url.pathname === '/api/tasks') {
        const body = await bodyForMutation();
        if (typeof body.projectKey !== 'string' || typeof body.action !== 'string')
          throw new ConsoleError('Explicit projectKey and action are required.');
        const task = tasks.start(
          body.projectKey,
          body.action as ConsoleAction,
          body.confirmedOrientation,
          body.publication,
          body.confirmedBuild,
          body.sourceTaskId,
          body.previewAuthMode,
          body.previewTarget
        );
        touch();
        json(202, task);
        return;
      }
      if (request.method === 'POST' && url.pathname === '/api/tasks/failure') {
        const body = await bodyForMutation();
        if (
          typeof body.projectKey !== 'string' ||
          typeof body.action !== 'string' ||
          typeof body.error !== 'string'
        )
          throw new ConsoleError('Project, action, and error are required.');
        const task = tasks.recordFailure(body.projectKey, body.action as ConsoleAction, body.error);
        touch();
        json(202, task);
        return;
      }
      if (request.method === 'POST' && url.pathname === '/api/shutdown') {
        await readBody(request);
        if (
          !draining &&
          (selectingFolder ||
            updates.job.status === 'running' ||
            tasks.active ||
            canvasOperations.size > 0 ||
            previewsActive())
        )
          throw new ConsoleError(
            'Stop the active preview or wait for running tasks before stopping the console.',
            409
          );
        json(200, { ok: true });
        setImmediate(() => void close().catch(() => {}));
        return;
      }
      const report = url.pathname.match(/^\/api\/tasks\/([a-f0-9-]+)\/report$/);
      if (request.method === 'POST' && report) {
        const body = await bodyForMutation();
        json(202, tasks.report(report[1], body.consent));
        touch();
        return;
      }
      const task = url.pathname.match(/^\/api\/tasks\/([a-f0-9-]+)$/);
      if (request.method === 'GET' && task) {
        json(200, tasks.get(task[1]));
        return;
      }
      const project = url.pathname.match(/^\/api\/projects\/([a-f0-9]{64})(?:\/(.*))?$/);
      if (!project) throw new ConsoleError('Not found.', 404);
      const [, key, suffix] = project;
      if (suffix?.startsWith('svg-editor/')) {
        if (
          await handleProjectSvgEditorRoute({
            request,
            response,
            remoteProxyManager,
            trackOperation: trackCanvasOperation,
            method: request.method || 'GET',
            suffix,
            key,
            registry: options.registry,
          })
        ) {
          if (request.method !== 'GET' && request.method !== 'HEAD') touch();
          else touchHeartbeat();
          return;
        }
        throw new ConsoleError('Not found.', 404);
      }
      if (suffix?.startsWith('ui-editor/')) {
        const release =
          request.method === 'POST' && suffix === 'ui-editor/save' ? tasks.occupy(key) : undefined;
        const isStaticRead = suffix.startsWith('ui-editor/files/') || suffix === 'ui-editor/watch';
        try {
          // Image loads and lightweight watch polls are not expensive project queries; still await them on close.
          await read(
            () => handleUiEditorRoute(request, response, options.registry, key, suffix, uiRender),
            !isStaticRead
          );
          if (suffix !== 'ui-editor/watch') touch();
        } finally {
          release?.();
        }
        return;
      }
      if (suffix?.startsWith('particles/')) {
        const release =
          request.method === 'POST' && suffix === 'particles/import'
            ? tasks.occupy(key)
            : undefined;
        try {
          await read(
            () =>
              handleParticles({
                method: request.method || 'GET',
                suffix,
                params: url.searchParams,
                resolveRoot: () => options.registry.resolve(key).path,
                response,
                readBody: bodyForMutation,
                json,
              }),
            suffix !== 'particles/thumbnail' && suffix !== 'particles/viewer'
          );
          touch();
        } finally {
          release?.();
        }
        return;
      }
      if (suffix?.startsWith('assets/')) {
        const root = options.registry.resolve(key).path;
        const mutatesProjectFiles =
          request.method === 'POST' &&
          ['assets/mkdir', 'assets/rename', 'assets/move', 'assets/delete'].includes(suffix);
        const release = mutatesProjectFiles ? tasks.occupy(key) : undefined;
        try {
          const handled = await read(
            () =>
              handleProjectAssetsRoute({
                request,
                response,
                method: request.method || 'GET',
                suffix,
                searchParams: url.searchParams,
                root,
                readBody: () => bodyForMutation(65536),
                sendJson: json,
              }),
            false
          );
          if (handled) {
            if (request.method !== 'GET') touch();
            return;
          }
        } finally {
          release?.();
        }
        throw new ConsoleError('Not found.', 404);
      }
      const plugin = suffix?.match(/^plugins\/([a-z][a-z0-9-]{0,47})\/open$/);
      const validation = suffix?.match(
        /^validation(?:\/([^/]+)(?:\/(logs|prepare|screenshot\.png))?)?$/
      );
      if (request.method === 'DELETE' && !suffix) {
        await bodyForMutation();
        if (tasks.busy(key)) throw new ConsoleError('Project has an active task.', 409);
        options.registry.remove(key);
        touch();
        json(200, { ok: true });
      } else if (request.method === 'POST' && plugin) {
        await bodyForMutation();
        touch();
        const ready = await read(() => plugins.open(plugin[1], key, origin));
        touch();
        json(200, ready);
      } else if (request.method === 'POST' && suffix === 'project-check/run') {
        const body = await bodyForMutation();
        touch();
        const root = options.registry.resolve(key).path;
        const published = await read(async () => {
          const existing = readProjectCheck(root);
          if (existing && !existing.analysis.auto && body.replace !== true)
            throw new ConsoleError(
              '已有 AI 分析结果，自动检查会替换其中的模块说明和整理建议，请确认后再重新检查。',
              409
            );
          return runAutoProjectCheck(root, existing?.resultRevision ?? 'none');
        }, false);
        touch();
        json(200, published);
      } else if (request.method === 'GET' && !suffix) {
        json(200, await read(() => options.registry.detail(key, readAbort.signal)));
      } else if (
        request.method === 'GET' &&
        ['architecture', 'project-check'].includes(suffix ?? '')
      ) {
        if (url.search) throw new ConsoleError('项目检查仅支持当前项目，不接受自定义路径参数。');
        const saved = await read(async () => readProjectCheck(options.registry.resolve(key).path));
        json(
          200,
          suffix === 'architecture' ? (saved ? architectureView(saved) : null) : { result: saved }
        );
      } else if (request.method === 'GET' && suffix === 'project-check/image') {
        const media = await read(
          () =>
            projectCheckImage(
              options.registry.resolve(key).path,
              url.searchParams,
              request.headers['if-none-match']
            ),
          false
        );
        // no-cache keeps the browser copy but forces revalidation, so changed files are never shown stale.
        const headers = {
          ETag: media.etag,
          'Cache-Control': 'private, no-cache',
          'X-Content-Type-Options': 'nosniff',
        };
        if (media.notModified) {
          response.writeHead(304, headers);
          response.end();
        } else {
          response.writeHead(200, { ...headers, 'Content-Type': media.type });
          response.end(media.bytes);
        }
      } else if (request.method === 'GET' && suffix === 'context-check') {
        if (url.search) throw new ConsoleError('项目检查仅支持当前项目，不接受检查范围参数。');
        json(
          200,
          await read(() =>
            inspectContext({
              projectDir: options.registry.resolve(key).path,
              signal: readAbort.signal,
            })
          )
        );
      } else if (request.method === 'GET' && validation) {
        await read(async () => {
          const directory = options.registry.resolve(key).path;
          const [, id, artifact] = validation;
          if (!id) {
            const cursors = url.searchParams.getAll('before');
            if (
              cursors.length > 1 ||
              (cursors.length === 1 &&
                !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(cursors[0]))
            )
              throw new ConsoleError('Invalid history cursor.');
            json(200, await listValidationRuns(directory, cursors[0]));
          } else if (artifact === 'logs') {
            const cursors = url.searchParams.getAll('cursor');
            const cursor = cursors[0] ?? '0';
            if (
              cursors.length > 1 ||
              !/^(0|[1-9][0-9]*)$/.test(cursor) ||
              !Number.isSafeInteger(Number(cursor))
            )
              throw new ConsoleError('Invalid log cursor.');
            json(200, await readValidationLogs(directory, id, Number(cursor)));
          } else if (artifact === 'prepare') {
            json(200, await readValidationPreparation(directory, id));
          } else if (artifact === 'screenshot.png') {
            const bytes = await readValidationArtifact(directory, id, 'screenshot.png');
            response.writeHead(200, { 'Content-Type': 'image/png' });
            response.end(bytes);
          } else {
            json(200, await readValidationRun(directory, id));
          }
        });
      } else if (request.method === 'POST' && (suffix === 'git/pull' || suffix === 'git/branch')) {
        const body = await bodyForMutation();
        const release = tasks.occupy(key);
        request.setTimeout(150000);
        touch();
        try {
          // 不把关闭信号传给快进。中途取消会留下 index.lock。
          // 占用期间关闭请求会被拒绝；已开始的拉取由 readers 等到自然结束。
          json(
            200,
            sanitizeDiagnosticValue(
              await read(async () =>
                suffix === 'git/branch'
                  ? options.registry.changeBranch(key, body)
                  : options.registry.pullGit(key)
              )
            )
          );
          touch();
        } finally {
          release();
        }
      } else if (request.method === 'GET' && suffix === 'git') {
        json(
          200,
          await read(() =>
            options.registry.git(key, Number(url.searchParams.get('skip') || '0'), readAbort.signal)
          )
        );
      } else if (request.method === 'GET' && suffix?.startsWith('git/')) {
        json(
          200,
          await read(() => options.registry.commit(key, suffix.slice(4), readAbort.signal))
        );
      } else if (request.method === 'GET' && suffix === 'preview/cache') {
        json(
          200,
          await read(() => previewCacheUsage(options.registry.resolve(key).path, readAbort.signal))
        );
      } else if (request.method === 'POST' && suffix === 'preview/cache/clear') {
        const body = await bodyForMutation();
        if (body.all_projects !== undefined && typeof body.all_projects !== 'boolean')
          throw new ConsoleError('all_projects 必须是布尔值。', 400);
        const release = tasks.occupy(key);
        try {
          json(
            200,
            await read(() =>
              clearPreviewCache(options.registry.resolve(key).path, body.all_projects === true)
            )
          );
          touch();
        } finally {
          release();
        }
      } else if (request.method === 'POST' && suffix === 'preview/window') {
        const body = await bodyForMutation();
        const directory = options.registry.resolve(key).path;
        if (tasks.busy(key))
          throw new ConsoleError('项目任务执行中，请结束后再保存预览尺寸。', 409);
        json(200, savePreviewWindowSettings(directory, body));
        touch();
      } else if (request.method === 'GET' && (suffix === 'preview' || suffix === 'preview/logs')) {
        const directory = options.registry.resolve(key).path;
        const checkServerChanges =
          suffix === 'preview' && url.searchParams.get('check_server_changes') === '1';
        json(
          200,
          await read(async () => {
            const status = await options.execute({
              project: directory,
              action: suffix === 'preview' ? 'preview.status' : 'preview.logs',
              onOutput: () => {},
              signal: readAbort.signal,
            });
            if (suffix === 'preview/logs') return status;
            const installedRuntime = status.runtime as RuntimeInfo | undefined;
            const installedWebRuntime = status.web_runtime as WebRuntimeInstallation | undefined;
            const forceRuntimeRefresh = url.searchParams.get('refresh_runtime') === '1';
            const [desktopRelease, webRelease] = await Promise.all([
              status.install_state === 'ready'
                ? periodicChecks.has('runtime.desktop')
                  ? periodicChecks.getOrWait<RuntimeRelease | undefined>('runtime.desktop', {
                      force: forceRuntimeRefresh,
                    })
                  : options.runtimeRelease?.catch(() => undefined)
                : Promise.resolve(undefined),
              installedWebRuntime?.install_state === 'ready'
                ? periodicChecks.has('runtime.web')
                  ? periodicChecks.getOrWait<WebRuntimeRelease | undefined>('runtime.web', {
                      force: forceRuntimeRefresh,
                    })
                  : options.webRuntimeRelease?.catch(() => undefined)
                : Promise.resolve(undefined),
            ]);
            const result = {
              ...status,
              window_settings: readPreviewWindowSettings(directory),
              runtime_update_version:
                status.install_state === 'ready'
                  ? runtimeUpdateVersion(desktopRelease, installedRuntime?.runtime_version)
                  : undefined,
              web_runtime_update_version:
                installedWebRuntime?.install_state === 'ready'
                  ? webRuntimeUpdateVersion(webRelease, installedWebRuntime)
                  : undefined,
            };
            if (!checkServerChanges) return result;
            const server_changes = await options.registry.previewServerChanges(
              key,
              readAbort.signal
            );
            return { ...result, server_changes };
          })
        );
      } else if (
        await trackCanvasOperation(
          handleCanvasProjectRoute({
            request,
            response,
            method: request.method || 'GET',
            suffix,
            searchParams: url.searchParams,
            key,
            registry: options.registry,
            remoteProxyManager,
            automation: canvasAutomation,
          })
        )
      ) {
        if (suffix !== 'canvases/automation/exchange') touch();
      } else {
        throw new ConsoleError('Not found.', 404);
      }
    } catch (error) {
      if (!response.headersSent)
        json(error instanceof ConsoleError ? error.status : 400, {
          error: sanitizeDiagnosticValue(
            error instanceof Error ? error.message : 'Unexpected console error.'
          ),
          ...(error instanceof ConsoleError && error.code ? { code: error.code } : {}),
        });
    }
  });
  server.requestTimeout = 20000;
  server.headersTimeout = 10000;
  server.maxHeadersCount = 40;
  server.maxConnections = 64;
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  });
  const listenLoopback = (port: number) =>
    new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', () => {
        server.removeListener('error', reject);
        resolve();
      });
    });
  const pinnedPort = consolePort();
  const preferredPort =
    typeof options.preferredPort === 'number' &&
    Number.isInteger(options.preferredPort) &&
    options.preferredPort >= 1024 &&
    options.preferredPort <= 65535
      ? options.preferredPort
      : 0;
  try {
    await listenLoopback(pinnedPort || preferredPort);
  } catch (error) {
    if (
      !pinnedPort &&
      preferredPort > 0 &&
      (error as NodeJS.ErrnoException)?.code === 'EADDRINUSE'
    ) {
      await listenLoopback(0);
    } else {
      throw error;
    }
  }
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Console failed to bind loopback.');
  origin = `http://127.0.0.1:${address.port}`;
  appendConsoleLog(
    'info',
    'console',
    `Maker工作台已启动（version=${options.version}, distribution=${options.distribution || 'standalone'}, port=${address.port}）`
  );
  await agentBridge.start();
  const idleTimer = setInterval(
    () => {
      const idleExceeded =
        now() - lastActivity >= idleMs || now() - lastMeaningfulActivity >= maxInactiveMs;
      if (
        idleExceeded &&
        !selectingFolder &&
        updates.job.status !== 'running' &&
        !tasks.active &&
        canvasOperations.size === 0 &&
        !plugins.active &&
        !previewsActive()
      )
        void close().catch(() => {});
    },
    Math.min(30000, idleMs, maxInactiveMs)
  );
  idleTimer.unref();
  async function close(): Promise<void> {
    if (closePromise) return closePromise;
    shutdownError = undefined;
    draining = true;
    clearInterval(idleTimer);
    readAbort.abort();
    try {
      options.onDraining?.();
    } catch {
      /* A full/read-only disk must not prevent an otherwise clean shutdown. */
    }
    closePromise = (async () => {
      await periodicChecks.stop();
      await agentBridge.close();
      await plugins.close();
      await tasks.settled();
      // Paid canvas generation is not a console task. Wait for it before closing proxy connections.
      await Promise.allSettled(canvasOperations);
      const cleanup = await Promise.allSettled([
        (async () => {
          if (!proxyClosed) {
            await remoteProxyManager.closeAll();
            proxyClosed = true;
          }
        })(),
        (async () => {
          if (!previewsClosed) {
            await options.closePreviews?.();
            previewsClosed = true;
          }
          urhoxWasmSessions.disposeAll();
        })(),
      ]);
      await Promise.allSettled(readers);
      const failures = cleanup.flatMap((result) =>
        result.status === 'rejected'
          ? [result.reason instanceof Error ? result.reason.message : String(result.reason)]
          : []
      );
      if (failures.length) throw new Error(failures.join('; '));
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          for (const socket of sockets) socket.destroy();
        }, options.drainMs ?? 1000);
        timer.unref();
        server.close(() => {
          clearTimeout(timer);
          resolve();
        });
        server.closeIdleConnections();
      });
      resolveClosed();
    })().catch((error: unknown) => {
      shutdownError = String(
        sanitizeDiagnosticValue(error instanceof Error ? error.message : String(error))
      ).slice(0, 2048);
      logLifecycleEvent('console-shutdown-failed', shutdownError);
      closePromise = undefined;
      throw error;
    });
    return closePromise;
  }
  return { origin, tasks, periodicChecks, close, closed, agentBridge };
}

async function readBody(
  request: http.IncomingMessage,
  maxBytes = 16384
): Promise<Record<string, unknown>> {
  if (!request.headers['content-type']?.startsWith('application/json'))
    throw new ConsoleError('JSON content type is required.', 415);
  let bytes = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes > maxBytes) throw new ConsoleError('Request body is too large.', 413);
    chunks.push(chunk);
  }
  let value: unknown;
  try {
    value = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw new ConsoleError('Invalid JSON body.');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new ConsoleError('Expected a JSON object.');
  return value as Record<string, unknown>;
}
