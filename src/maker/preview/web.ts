import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { UNVERIFIED_CLEANUP_MARKER } from './cache.js';
import { writePrivateFile } from '../system/privateJson.js';
import { isCompleteValidationPng } from './validationHistory.js';
import { ValidationScreenshot } from './validationScreenshot.js';
import {
  classifyPreviewProject,
  requireWebPreviewProject,
  type PreviewAuthMode,
} from './configuration.js';
import { type PreviewIdentity } from './protocol.js';
import { preparePreviewProject, previewPreparationDirectory } from './prepare.js';
import { preparePreviewServer, previewNetworkProject } from './network.js';
import {
  PreviewRestartRequired,
  startPreviewAssetServer,
  type PreviewAssetServer,
} from './assets.js';
import { loadLocalWebRuntimeBundle } from './webRuntime.js';
import { previewWindow } from './windowSettings.js';
import { PreviewLogs } from './evidence.js';
import { sanitizeDiagnosticValue } from '../server/diagnosticRedaction.js';

export const WEB_PLAYER_TEMPLATE_URL =
  'https://tapcode-sce.spark.xd.com/src/web/remote-src-index.html';

const WEB_GUEST_SKIP_LOGIN_SNIPPET =
  "<script>window.Module=Object.assign(window.Module||{},{arguments:['-skip_login']});</script>";
const WEB_LIVE_UI_CSS_TAG = '<link rel="stylesheet" href="/web-runtime/live-ui/overlay.css">';
const WEB_LIVE_UI_JS_TAG = '<script src="/web-runtime/live-ui/overlay.js"></script>';

const WEB_PLAYER_HTML_CACHE_MS = 5 * 60 * 1000;
let cachedWebPlayerHtml: { html: string; fetchedAt: number } | undefined;

export async function loadOfficialWebPlayerHtml(signal?: AbortSignal): Promise<string> {
  if (
    cachedWebPlayerHtml &&
    Date.now() - cachedWebPlayerHtml.fetchedAt < WEB_PLAYER_HTML_CACHE_MS
  ) {
    return cachedWebPlayerHtml.html;
  }
  const download = new AbortController();
  const cancel = () => download.abort();
  const deadline = setTimeout(cancel, 30000);
  signal?.addEventListener('abort', cancel, { once: true });
  if (signal?.aborted) cancel();
  try {
    const response = await fetch(WEB_PLAYER_TEMPLATE_URL, {
      redirect: 'error',
      signal: download.signal,
    });
    if (!response.ok) throw new Error('无法加载官方 Web 播放器，HTTP ' + response.status);
    const html = await response.text();
    cachedWebPlayerHtml = { html, fetchedAt: Date.now() };
    return html;
  } finally {
    clearTimeout(deadline);
    signal?.removeEventListener('abort', cancel);
  }
}

/**
 * Inject -skip_login before official index.min.js reads and freezes window.Module.arguments.
 * Used only when the local server explicitly launches guest (anonymous) Web preview.
 */
export function injectWebGuestSkipLogin(playerHtml: string): string {
  if (playerHtml.includes("arguments:['-skip_login']")) return playerHtml;
  const headOpen = /<head(?:\s[^>]*)?>/i.exec(playerHtml);
  if (headOpen) {
    const insertAt = headOpen.index + headOpen[0].length;
    return (
      playerHtml.slice(0, insertAt) +
      '\n' +
      WEB_GUEST_SKIP_LOGIN_SNIPPET +
      playerHtml.slice(insertAt)
    );
  }
  const firstScript = /<script\b/i.exec(playerHtml);
  if (firstScript) {
    return (
      playerHtml.slice(0, firstScript.index) +
      WEB_GUEST_SKIP_LOGIN_SNIPPET +
      '\n' +
      playerHtml.slice(firstScript.index)
    );
  }
  return WEB_GUEST_SKIP_LOGIN_SNIPPET + '\n' + playerHtml;
}

/** Inject Maker Live UI 3-column workbench, early viewport framing, and hot-reload overlay assets. */
export function injectWebLiveUiOverlay(
  playerHtml: string,
  options?: { screenOrientation?: 'portrait' | 'landscape' }
): string {
  if (playerHtml.includes('/web-runtime/live-ui/overlay.js')) return playerHtml;
  const orientation = options?.screenOrientation === 'portrait' ? 'portrait' : 'landscape';
  const defaultW = orientation === 'portrait' ? 1080 : 1920;
  const defaultH = orientation === 'portrait' ? 1920 : 1080;
  // Apply initial framed aspect ratio synchronously in <head> before index.min.js boots WebGL.
  const prebootScript =
    `<script>(function(){var o=${JSON.stringify(orientation)};window.__MAKER_PREVIEW_META__={orientation:o};` +
    `var r=document.documentElement;var w=${defaultW},h=${defaultH},fill=false;` +
    `try{var raw=localStorage.getItem('maker_live_viewport_v1');if(raw){var s=JSON.parse(raw);` +
    `if(s&&s.preset==='fill'){fill=true;}else if(s&&s.w>0&&s.h>0){w=s.w;h=s.h;}}}catch(e){}` +
    `if(!fill){r.classList.add('mlui-framed');r.style.setProperty('--mlui-vp-w',String(w));r.style.setProperty('--mlui-vp-h',String(h));}})();</script>`;
  let html = playerHtml;
  const headClose = /<\/head>/i.exec(html);
  if (headClose) {
    html =
      html.slice(0, headClose.index) +
      '\n' +
      WEB_LIVE_UI_CSS_TAG +
      '\n' +
      prebootScript +
      '\n' +
      html.slice(headClose.index);
  } else {
    html = WEB_LIVE_UI_CSS_TAG + '\n' + prebootScript + '\n' + html;
  }
  const bodyClose = /<\/body>/i.exec(html);
  if (bodyClose) {
    html =
      html.slice(0, bodyClose.index) +
      '\n' +
      WEB_LIVE_UI_JS_TAG +
      '\n' +
      html.slice(bodyClose.index);
  } else {
    html = html + '\n' + WEB_LIVE_UI_JS_TAG;
  }
  return html;
}

/** Keep the browser storage origin stable across launches and distinct across project checkouts. */
export function webPreviewAddress(project: string) {
  const digest = createHash('sha256').update(project).digest('hex');
  return {
    hostname: 'maker-' + digest.slice(0, 24) + '.localhost',
    port: 20000 + (parseInt(digest.slice(0, 4), 16) % 20000),
  };
}

export class WebPreviewRuntime {
  private assets?: PreviewAssetServer;
  private activeBuild?: string;
  private stopping = false;
  private running = false;
  private readonly abort = new AbortController();
  readonly errors: string[] = [];
  readonly logs: PreviewLogs;
  readonly artifacts: Record<string, unknown>[] = [];
  preparation?: Record<string, unknown>;
  url?: string;

  constructor(
    readonly identity: PreviewIdentity,
    readonly directory: string,
    private readonly changed: (state: 'running' | 'failed' | 'stopped') => void,
    private readonly loadPlayerHtml: (
      signal?: AbortSignal
    ) => Promise<string> = loadOfficialWebPlayerHtml,
    private readonly webRuntimeDir?: string
  ) {
    this.logs = new PreviewLogs(directory);
  }

  get processAlive(): boolean {
    return this.running && Boolean(this.assets);
  }

  get launchMode(): 'web_loopback' {
    return 'web_loopback';
  }

  async start(authMode: PreviewAuthMode): Promise<void> {
    const project = this.identity.project_realpath;
    const classification = classifyPreviewProject(project);
    const game = requireWebPreviewProject(project, authMode, classification);
    const screenOrientation = previewWindow(project).orientation;
    try {
      const localBundle = this.webRuntimeDir
        ? loadLocalWebRuntimeBundle(this.webRuntimeDir)
        : undefined;
      const [rawHtml, preparation] = await Promise.all([
        localBundle
          ? Promise.resolve(localBundle.playerHtml)
          : this.loadPlayerHtml(this.abort.signal),
        preparePreviewProject(
          project,
          previewPreparationDirectory(project),
          this.abort.signal,
          undefined,
          undefined,
          true
        ),
      ]);
      if (this.stopping) throw new Error('CANCELLED');
      const baseHtml = authMode === 'guest' ? injectWebGuestSkipLogin(rawHtml) : rawHtml;
      const playerHtml = injectWebLiveUiOverlay(baseHtml, { screenOrientation });
      this.preparation = preparation;
      if (this.stopping) throw new Error('CANCELLED');
      const source = String(this.preparation.source_directory);
      const guestNetwork = authMode === 'guest' && classification.network_required;
      const room = guestNetwork ? previewNetworkProject(source) : undefined;
      const server = guestNetwork
        ? await preparePreviewServer(source, project, this.abort.signal, true, room)
        : undefined;
      if (server) {
        this.logs.append('已获取线上测试服连接信息，Web 免登录客户端将通过直连参数接入。');
      }
      if (this.stopping) throw new Error('CANCELLED');
      const directConnectParams = server
        ? Buffer.from(JSON.stringify(server)).toString('base64')
        : undefined;
      const address = webPreviewAddress(project);
      this.assets = await startPreviewAssetServer(source, this.abort.signal, {
        ...address,
        playerHtml,
        authMode,
        projectRoot: project,
        enableLiveDev: true,
        rebuild: async (activate) => {
          let staging: string | undefined;
          try {
            const current = classifyPreviewProject(project);
            if (
              current.network_required !== classification.network_required ||
              requireWebPreviewProject(project, authMode, current) !== game ||
              previewWindow(project).orientation !== screenOrientation
            )
              throw new PreviewRestartRequired(
                '预览身份、联机模式或方向已改变，请从控制台重新启动 Web 预览。'
              );
            // The builder removes dist before writing. Never give it the served directory.
            staging = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'maker-web-rebuild-'));
            const preparation = await preparePreviewProject(
              project,
              previewPreparationDirectory(project),
              this.abort.signal,
              undefined,
              staging,
              'rebuild'
            );
            if (this.stopping || this.abort.signal.aborted) throw new Error('CANCELLED');
            const candidate = String(preparation.source_directory);
            if (authMode === 'guest') {
              // Compare the prepared client, not the potentially newer project on disk.
              const nextRoom = previewNetworkProject(candidate);
              if (room?.projectId !== nextRoom?.projectId || room?.version !== nextRoom?.version)
                throw new PreviewRestartRequired(
                  '联机项目或版本已改变，请从控制台重新启动 Web 预览。'
                );
            }
            activate(candidate);
            const previous = this.activeBuild;
            this.activeBuild = staging;
            staging = undefined;
            this.preparation = preparation;
            this.logs.append('已重新构建 Web 预览。');
            await this.releaseBuild(previous);
          } catch (error) {
            this.logs.append(String(sanitizeDiagnosticValue(String(error))));
            throw error;
          } finally {
            await this.releaseBuild(staging);
          }
        },
        screenOrientation,
        onAllClientsClosed: () => {
          if (this.stopping || !this.running) return;
          this.logs.append('检测到 Web 预览标签页已全部关闭，自动停止 Web 预览服务。');
          void this.cleanupResources().then(() => {
            if (!this.stopping) this.changed('stopped');
          });
        },
        ...(game ? { game } : {}),
        ...(directConnectParams ? { directConnectParams } : {}),
        ...(localBundle ? { webRuntimeDir: localBundle.directory } : {}),
      });
      if (this.stopping) {
        await this.cleanupResources();
        throw new Error('CANCELLED');
      }
      this.url = new URL('/', this.assets.url).href;
      this.running = true;
      const runtimeTag = localBundle
        ? `本地 Web Runtime ${localBundle.version}`
        : '远端 Web Runtime';
      this.logs.append(
        authMode === 'player'
          ? `Web 玩家登录预览服务已就绪（${runtimeTag} · debug 云档）：${this.url}`
          : server
            ? `Web 免登录联机预览服务已就绪（${runtimeTag} · 直连线上测试房）：${this.url}`
            : `Web 免登录预览服务已就绪（${runtimeTag} · -skip_login）：${this.url}`
      );
      this.changed('running');
    } catch (error) {
      this.recordError(error instanceof Error ? error.message : String(error));
      await this.cleanupResources();
      throw error;
    }
  }

  async screenshot(tab: unknown, signal?: AbortSignal): Promise<Record<string, unknown>> {
    if (!this.assets || !this.running) throw new Error('No active Web preview.');
    const { tabId, png } = await this.assets.screenshot(tab, signal);
    if (signal?.aborted || !this.processAlive || this.stopping) throw new Error('CANCELLED');
    if (!isCompleteValidationPng(png)) throw new Error('Incomplete Web screenshot.');
    const { width, height, status, reasons } = new ValidationScreenshot(0).assess(png);
    if (status === 'NOT_READY')
      throw new Error(
        'Web screenshot is black or transparent. Wait for a visible game frame and retry.'
      );
    const filename = path.join(this.directory, randomUUID() + '.png');
    writePrivateFile(filename, png);
    return {
      ...this.identity,
      ok: true,
      tab_id: tabId,
      screenshot_path: filename,
      screenshot_assessment: { status, reasons },
      artifacts: [{ kind: 'screenshot', path: filename, width, height, bytes: png.length }],
    };
  }

  async stop(): Promise<void> {
    this.stopping = true;
    this.abort.abort();
    await this.cleanupResources();
  }

  private async releaseBuild(directory?: string): Promise<void> {
    if (!directory || fs.existsSync(path.join(directory, UNVERIFIED_CLEANUP_MARKER))) return;
    try {
      await fs.promises.rm(directory, { recursive: true, force: true, maxRetries: 3 });
    } catch {
      this.logs.append('本轮 Web 预览临时文件清理失败。');
    }
  }

  private async cleanupResources(): Promise<void> {
    this.running = false;
    const assets = this.assets;
    this.assets = undefined;
    if (assets) {
      await assets.close();
      await this.releaseBuild(this.activeBuild);
      this.activeBuild = undefined;
    }
  }

  private recordError(message: string): void {
    this.errors.push(String(sanitizeDiagnosticValue(message)).slice(0, 16384));
    if (this.errors.length > 100) this.errors.shift();
  }
}
