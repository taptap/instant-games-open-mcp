import {
  normalizeSvgTags,
  SVG_ASSET_KINDS,
  type SvgArtboardNode,
  type SvgCanvasDocument,
  type SvgSandboxItem,
} from '../model.js';
import { matchesBoardVersion, parseBoardVersion, parseBoardWriteback } from '../boardWriteback.js';
import type { SvgPluginAudit } from '../pluginAudit.js';
import type {
  SvgBoardVersion,
  SvgBoardWriteback,
  SvgPluginWritebackVersion,
} from '../pluginProtocol.js';
import {
  cleanPluginDiagnostic,
  SVG_PLUGIN_DIAGNOSTIC,
  SVG_PLUGIN_PERFORMANCE,
  SVG_PLUGIN_PERFORMANCE_CONTROL,
} from '../pluginDiagnostics.js';
import {
  beginCanvasPerformance,
  isCanvasPerformanceEnabled,
  onCanvasPerformanceToggle,
  setIframePerformanceSample,
  type EndPerformanceSpan,
} from './performanceMetrics.js';
import {
  MAKER_PLUGIN_SYNC_MAX_BYTES,
  MAKER_PLUGIN_SYNC_MAX_FILES,
  MAKER_SVG_HOST_CAPABILITIES,
  MAKER_SVG_PLUGIN_PROTOCOL,
  MAKER_WASM_MOUNT_BOARDS_MAX,
  MAKER_WASM_PLAYER_PROTOCOL,
  normalizeWasmMountPath,
  type SvgCanvasPluginManifest,
  type SvgPluginSyncFile,
  type SvgWasmEffectEntry,
  type SvgWasmMountBoard,
  type SvgWasmMountedBoardReceipt,
  type SvgWasmSlotRect,
} from '../pluginProtocol.js';
import {
  changedPluginBoard,
  describePluginBoard,
  fingerprintPluginBoard,
  summarizeBoardReviews,
  type PluginBoardFingerprint,
} from '../pluginContext.js';
import {
  normalizeBoundNodeId,
  normalizeCustomStageUrl,
  normalizePluginState,
  resolveStageBoundNodeIds,
  type SvgSandboxSpec,
} from '../sandbox.js';
import { downloadCanvasDiagnostics } from './diagnosticExport.js';
import { createCardFeedback, type CardFeedback, type CardFeedbackState } from './cardFeedback.js';
import { decodeCardImage } from './imageCard.js';
import { fitStagePreview, STAGE_PREVIEW_VIEWPORT } from '../stagePreview.js';

export function isStageNodeAllowed(boundNodeIds: string[] | undefined, nodeId: string): boolean {
  if (boundNodeIds === undefined) return true;
  if (!Array.isArray(boundNodeIds)) return false;
  const target = normalizeBoundNodeId(nodeId);
  return boundNodeIds.some((candidate) => normalizeBoundNodeId(candidate) === target);
}

function createLaunchToken(): string {
  if (typeof crypto === 'undefined' || typeof crypto.getRandomValues !== 'function') {
    throw new Error('Cryptographically secure random generator is required for plugin handshake');
  }
  const buf = new Uint8Array(16);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function appendLaunchTokenToUrl(rawUrl: string, launchToken: string): string {
  const hashIndex = rawUrl.indexOf('#');
  const baseUrl = hashIndex >= 0 ? rawUrl.slice(0, hashIndex) : rawUrl;
  const existing = hashIndex >= 0 ? rawUrl.slice(hashIndex + 1) : '';
  const keptSegments: string[] = [];
  if (existing) {
    for (const seg of existing.split('&')) {
      if (!seg) continue;
      const eq = seg.indexOf('=');
      const rawKey = eq >= 0 ? seg.slice(0, eq) : seg;
      let decodedKey = rawKey;
      try {
        decodedKey = decodeURIComponent(rawKey.replace(/\+/g, ' '));
      } catch {
        // Keep malformed percent sequence as-is for comparison.
      }
      if (decodedKey === 'makerLaunch') continue;
      keptSegments.push(seg);
    }
  }
  keptSegments.push(`makerLaunch=${encodeURIComponent(launchToken)}`);
  return `${baseUrl}#${keptSegments.join('&')}`;
}

interface HostOptions {
  renderCoverOnly?: boolean;
  captureCover?: boolean;
  canvas: HTMLElement;
  apiBase: string;
  getDocument: () => SvgCanvasDocument | null;
  rawSvgUrl: (canvasId: string, node: SvgArtboardNode) => string;
  confirmWriteback?: (title: string, summary: string) => Promise<boolean>;
  writeback?: (target: {
    canvasId: string;
    stageId: string;
    nodeId: string;
    version: SvgPluginWritebackVersion;
    change: SvgBoardWriteback;
    stillActive: () => boolean;
    onDispatch: () => void;
  }) => Promise<number>;
  listPlugins: (canvasId: string) => Promise<SvgCanvasPluginManifest[]>;
  removeUnusedPlugin?: (canvasId: string, plugin: SvgCanvasPluginManifest) => Promise<boolean>;
  onStageActivity?: (active: boolean) => void;
  update: (stage: SvgSandboxItem) => void;
  guide: () => void;
  toast: (message: string, tone?: 'error' | 'info') => void;
  mountSelect?: (
    selectEl: HTMLSelectElement,
    opts?: { compact?: boolean; block?: boolean }
  ) => void;
}

interface HostedFrame {
  stageId: string;
  canvasId: string;
  url: string;
  mode: 'cover' | 'modal';
  iframe: HTMLIFrameElement;
  cover?: HTMLElement;
  coverResize?: ResizeObserver;
  loaded: boolean;
  initialized: boolean;
  authorized: boolean;
  revoked: boolean;
  bridgeAllowed: boolean;
  pluginId?: string;
  bundleVersion?: string;
  hotReloadState?: Record<string, unknown>;
  reload?: { timer: number; finish: (state?: Record<string, unknown>) => void };
  launchToken: string;
  port?: MessagePort;
  interruptWriteback?: () => void;
  projectSyncPending?: boolean;
  wasmSlot?: HostedWasmSlot;
  boardReads?: Map<string, SvgBoardVersion>;
  boardFingerprints?: Map<string, PluginBoardFingerprint>;
  token: symbol;
  readyTimeout?: number;
  diagnosticWindow?: { started: number; count: number };
  performanceActive?: boolean;
  lastPerformanceSample?: number;
  finishPageLoad?: EndPerformanceSpan;
  finishHandshake?: EndPerformanceSpan;
}

interface WasmCommand {
  commandId?: string;
  payload: unknown;
}

interface HostedWasmSlot {
  requestId: string;
  rect: SvgWasmSlotRect;
  visible: boolean;
  cutout?: SvgWasmSlotRect;
  captureWheel?: boolean;
  readyDocument?: Document;
  pending?: WasmCommand;
  sessionId?: string;
  entry?: string;
  effects?: SvgWasmEffectEntry[];
  bridgeModule?: string;
  mountedBoards?: SvgWasmMountedBoardReceipt[];
  params?: Record<string, string | number | boolean>;
  iframe?: HTMLIFrameElement;
  cleanup?: () => void;
}

function readWasmRect(value: unknown): SvgWasmSlotRect | undefined {
  if (!value || typeof value !== 'object') return;
  const { left, top, width, height } = value as SvgWasmSlotRect;
  if (![left, top, width, height].every(Number.isFinite) || width < 0 || height < 0) return;
  return { left, top, width, height };
}

function readWasmParams(value: unknown): Record<string, string | number | boolean> | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const out: Record<string, string | number | boolean> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (
      typeof item !== 'string' &&
      typeof item !== 'boolean' &&
      (typeof item !== 'number' || !Number.isFinite(item))
    ) {
      return undefined;
    }
    out[key] = item;
  }
  return out;
}

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

export function validateWasmMountBoards(
  value: unknown,
  allowedNodeIds: Set<string>
): { boards?: SvgWasmMountBoard[]; error?: string } {
  if (value === undefined) return {};
  if (!Array.isArray(value)) return { error: 'mountBoards 必须是数组。' };
  if (value.length > MAKER_WASM_MOUNT_BOARDS_MAX) {
    return { error: `mountBoards 最多挂载 ${MAKER_WASM_MOUNT_BOARDS_MAX} 张画板。` };
  }
  const seenPrefixes = new Set<string>();
  const boards: SvgWasmMountBoard[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { error: 'mountBoards 条目格式无效。' };
    }
    const rawNodeId = (item as Record<string, unknown>).nodeId;
    const { fsPathPrefix: rawPrefix, particleDir: rawParticleDir } = item as Record<
      string,
      unknown
    >;
    if (typeof rawNodeId !== 'string' || !rawNodeId.trim() || rawNodeId.length > 64) {
      return { error: 'mountBoards 缺少有效的 nodeId。' };
    }
    const nodeId = normalizeBoundNodeId(rawNodeId);
    if (!allowedNodeIds.has(nodeId)) {
      return { error: `画板 ${nodeId} 未绑定到当前验收台，无法挂载到 WASM 会话。` };
    }
    const fsPathPrefix = normalizeWasmMountPath(rawPrefix);
    if (!fsPathPrefix) return { error: 'mountBoards 缺少有效的 fsPathPrefix。' };
    const particleDir = normalizeWasmMountPath(rawParticleDir);
    if (rawParticleDir !== undefined && !particleDir) {
      return { error: 'mountBoards 缺少有效的 particleDir。' };
    }
    if (seenPrefixes.has(fsPathPrefix)) {
      return { error: `重复的画板挂载路径前缀：${fsPathPrefix}` };
    }
    seenPrefixes.add(fsPathPrefix);
    boards.push({ nodeId, fsPathPrefix, ...(particleDir ? { particleDir } : {}) });
  }
  return { boards };
}

interface StageCoverVisual {
  feedback: CardFeedback;
  corner: HTMLElement;
  url?: string;
  pending?: boolean;
  failed?: boolean;
  frameStatus?: CardFeedbackState;
}

interface StageLogLine {
  time: string;
  recordedAt: string;
  level: 'info' | 'warn' | 'error';
  message: string;
}

export function resolveIframeSource(
  apiBase: string,
  canvasId: string,
  stage: SvgSandboxItem,
  mode: HostedFrame['mode'],
  base: string,
  bundleVersion?: string
) {
  const { spec } = stage;
  if (spec.sceneType === 'plugin-iframe' && spec.pluginId) {
    const version = bundleVersion ? '&v=' + encodeURIComponent(bundleVersion) : '';
    const versionPath = bundleVersion ? '.versions/' + encodeURIComponent(bundleVersion) + '/' : '';
    const entry = (spec.pluginEntry || 'index.html')
      .replace(/^\/+/, '')
      .split('/')
      .map(encodeURIComponent);
    return new URL(
      `${apiBase}/canvases/${encodeURIComponent(canvasId)}/plugins/${encodeURIComponent(spec.pluginId)}/${versionPath}${entry.join('/')}?stageId=${encodeURIComponent(stage.id)}&mode=${mode}${version}`,
      base
    ).href;
  }
  if (spec.sceneType !== 'custom-url' || !spec.sceneUrl?.trim()) return undefined;
  const safeUrl = normalizeCustomStageUrl(spec.sceneUrl);
  if (!safeUrl) return undefined;
  try {
    const url = new URL(safeUrl, base);
    if (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      (url.hostname === '127.0.0.1' || url.hostname === 'localhost') &&
      !url.username &&
      !url.password
    ) {
      return url.href;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function button(label: string, action: () => void) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'chip-btn';
  el.textContent = label;
  el.addEventListener('click', action);
  return el;
}

function stageMediaButton(
  label: string,
  className: string,
  pathData: string,
  filled: boolean,
  action: () => void
) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = `stage-media-button ${className}`;
  el.title = label;
  el.setAttribute('aria-label', label);
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  icon.setAttribute('viewBox', '0 0 24 24');
  icon.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(icon.namespaceURI, 'path');
  path.setAttribute('d', pathData);
  path.setAttribute('fill', filled ? 'currentColor' : 'none');
  path.setAttribute('stroke', filled ? 'none' : 'currentColor');
  path.setAttribute('stroke-width', '1.8');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  icon.append(path);
  el.append(icon);
  el.addEventListener('click', action);
  el.addEventListener('dblclick', (event) => event.stopPropagation());
  return el;
}

export function createPluginHost(options: HostOptions) {
  const { canvas, getDocument, apiBase, rawSvgUrl } = options;
  const backdrop = canvas.querySelector<HTMLElement>('#stage-modal-backdrop')!;
  const windowEl = canvas.querySelector<HTMLElement>('#stage-modal')!;
  const heading = canvas.querySelector<HTMLElement>('#stage-modal-title')!;
  const viewport = canvas.querySelector<HTMLElement>('#stage-modal-web')!;
  const diagnostics = canvas.querySelector<HTMLDivElement>('#stage-source-diagnostics');
  const diagnosticPanel = diagnostics?.closest?.('details');
  let latestAudit: { key: string; text: string } | undefined;
  const config = canvas.querySelector<HTMLElement>('#stage-modal-inspector')!;
  const logPanel = canvas.querySelector<HTMLElement>('#stage-modal-logs')!;
  const logOutput = canvas.querySelector<HTMLElement>('#stage-log-output')!;
  const logButton = canvas.querySelector<HTMLButtonElement>('#stage-modal-log-btn')!;
  const dock = canvas.querySelector<HTMLElement>('#stage-minimized-dock')!;
  const dockTitle = canvas.querySelector<HTMLElement>('#stage-minimized-title')!;
  let modalFrame: HostedFrame | undefined;
  let inlineFrame: HostedFrame | undefined;
  let modalId: string | undefined;
  let modalFeedback: CardFeedback | undefined;
  let modalFailureUrl: string | undefined;
  const coverVisuals = new WeakMap<HTMLElement, StageCoverVisual>();
  let coverObserver: IntersectionObserver | undefined;
  let restoreFocus: HTMLElement | undefined;
  let revision: number | undefined;
  let logScope = '';
  const logLines: StageLogLine[] = [];
  const MAX_SVG_FETCH_CACHE = 64;
  const svgFetchCache = new Map<string, string>();
  const svgFetchInFlight = new Map<string, Promise<string>>();

  function fetchStageBoardSvg(
    cacheKey: string,
    url: string,
    render: boolean,
    expectedHash: string
  ): Promise<string> {
    const cached = svgFetchCache.get(cacheKey);
    if (cached !== undefined) {
      svgFetchCache.delete(cacheKey);
      svgFetchCache.set(cacheKey, cached);
      return Promise.resolve(cached);
    }
    const pending = svgFetchInFlight.get(cacheKey);
    if (pending) return pending;
    const req = fetch(url)
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const inline = render
          ? ((await response.json()) as { contentHash: string; svg: string })
          : undefined;
        const etag = response.headers?.get('etag');
        const servedHash = inline?.contentHash ?? etag?.replace(/^"(.*)"$/, '$1');
        if (servedHash !== expectedHash) throw new Error('Board changed');
        const svg = inline ? inline.svg : await response.text();
        svgFetchCache.delete(cacheKey);
        if (svgFetchCache.size >= MAX_SVG_FETCH_CACHE) {
          const oldest = svgFetchCache.keys().next().value;
          if (oldest !== undefined) svgFetchCache.delete(oldest);
        }
        svgFetchCache.set(cacheKey, svg);
        return svg;
      })
      .finally(() => {
        svgFetchInFlight.delete(cacheKey);
      });
    svgFetchInFlight.set(cacheKey, req);
    return req;
  }

  function makeLogLine({ time, level, message }: StageLogLine) {
    const line = document.createElement('pre');
    line.className = 'stage-log-line';
    line.dataset.level = level;
    const label = document.createElement('span');
    label.className = 'stage-log-time';
    label.textContent = `[${time}] ${level.toUpperCase().padEnd(5)} `;
    line.append(label, message);
    return line;
  }

  function toggleLogs(show: boolean) {
    logPanel.hidden = !show;
    logButton.setAttribute('aria-expanded', String(show));
    if (show) {
      logOutput.replaceChildren(...logLines.map(makeLogLine));
      logOutput.scrollTop = logOutput.scrollHeight;
    }
  }

  function log(level: StageLogLine['level'], message: string, frame?: HostedFrame) {
    if (!modalId || (frame && (frame !== modalFrame || frame.canvasId !== getDocument()?.id)))
      return;
    const clean = cleanPluginDiagnostic(message, frame?.launchToken ?? '');
    if (!clean) return;
    const now = new Date();
    const entry = {
      time: now.toLocaleTimeString('zh-CN', { hour12: false }),
      recordedAt: now.toISOString(),
      level,
      message: clean,
    };
    const trimmed = logLines.push(entry) > 200;
    if (trimmed) logLines.shift();
    if (level === 'error') logButton.setAttribute('data-log-error', '');
    if (!logPanel.hidden) {
      const stickToBottom =
        logOutput.scrollHeight - logOutput.scrollTop - logOutput.clientHeight < 24;
      logOutput.append(makeLogLine(entry));
      if (trimmed) logOutput.firstElementChild?.remove();
      if (stickToBottom) logOutput.scrollTop = logOutput.scrollHeight;
    }
  }

  function cancelReadyTimeout(frame: HostedFrame) {
    clearTimeout(frame.readyTimeout);
    frame.readyTimeout = undefined;
  }

  function findStage(id?: string) {
    return getDocument()?.items?.find(
      (item): item is SvgSandboxItem => item.type === 'sandbox' && item.id === id
    );
  }

  function urlFor(stage: SvgSandboxItem, mode: HostedFrame['mode']) {
    return resolveIframeSource(
      apiBase,
      getDocument()!.id,
      stage,
      mode,
      location.href,
      versionFor(stage)
    );
  }

  function versionFor(stage: SvgSandboxItem) {
    const version = stage.spec.pluginId && getDocument()?.pluginVersions?.[stage.spec.pluginId];
    return typeof version === 'string' ? version : undefined;
  }

  function refreshCoverFeedback(box: HTMLElement) {
    const visual = coverVisuals.get(box);
    if (!visual) return;
    const hasPicture = box.dataset.hasStageCover === 'true';
    const playing = box.dataset.stagePlaying === 'true';
    const coverStatus: CardFeedbackState | undefined = visual.pending
      ? { label: '加载舞台封面', tone: 'active' }
      : visual.failed
        ? {
            label: hasPicture ? '封面更新失败' : '封面不可用，可直接播放',
            action: {
              label: '重试封面',
              run: () => {
                if (!box.isConnected || !visual.url || visual.pending) return;
                visual.pending = true;
                visual.failed = false;
                refreshCoverFeedback(box);
                loadCover(box, visual, true);
              },
            },
          }
        : undefined;
    visual.feedback.show(
      visual.frameStatus ?? (playing ? undefined : coverStatus),
      hasPicture ? visual.corner : undefined
    );
  }

  function showFrameFeedback(frame: HostedFrame, status?: CardFeedbackState) {
    if (frame.cover) {
      const visual = coverVisuals.get(frame.cover);
      if (!visual) return;
      visual.frameStatus = status;
      refreshCoverFeedback(frame.cover);
    } else {
      modalFeedback ??= createCardFeedback(viewport);
      modalFeedback.show(status);
    }
  }

  function failFrame(frame: HostedFrame, label: string) {
    if (frame.revoked) return;
    const stageId = frame.stageId;
    const box = frame.cover;
    disposeFrame(frame);
    if (!box) modalFailureUrl = frame.url;
    showFrameFeedback(frame, {
      label,
      tone: 'error',
      action: {
        label: '重试',
        run: () => {
          if (box?.isConnected) playInline(stageId, box);
          else if (!box && modalId === stageId) restartModal();
        },
      },
    });
  }

  function restartModal() {
    modalFailureUrl = undefined;
    disposeFrame(modalFrame);
    syncWindow();
  }

  function playInline(stageId: string, box: HTMLElement) {
    const stage = findStage(stageId);
    const url = stage && urlFor(stage, 'cover');
    if (!stage || !url) return;
    closeModal(false);
    mountInline(stage, url, box);
  }

  function mountInline(
    stage: SvgSandboxItem,
    url: string,
    box: HTMLElement,
    hotReloadState?: Record<string, unknown>
  ) {
    const frame = makeFrame(stage, url, 'cover', box, hotReloadState);
    inlineFrame = frame;
    box.append(frame.iframe);
    if (typeof ResizeObserver !== 'undefined') {
      frame.coverResize = new ResizeObserver(() => fitFrame(frame, stage.spec));
      frame.coverResize.observe(box);
    }
    fitFrame(frame, stage.spec);
    box.dataset.stagePlaying = 'true';
    showFrameFeedback(frame, { label: '载入验收台', tone: 'active' });
  }

  function loadCover(box: HTMLElement, visual: StageCoverVisual, retry = false) {
    const url = visual.url;
    if (!url || !visual.pending) return;
    const picture = document.createElement('img');
    picture.alt = '';
    picture.className = 'stage-cover-image';
    picture.decoding = 'async';
    const src = retry ? url + '&retry=' + Date.now() : url;
    void decodeCardImage(picture, src).then((ok) => {
      if (coverVisuals.get(box) !== visual || visual.url !== url || !box.isConnected) return;
      visual.pending = false;
      visual.failed = !ok;
      if (ok) {
        box.querySelector('.stage-cover-image')?.remove();
        box.prepend(picture);
        box.dataset.hasStageCover = 'true';
        if (inlineFrame?.cover === box) syncInline();
      }
      refreshCoverFeedback(box);
    });
  }

  function disposeCover(box: HTMLElement) {
    if (inlineFrame?.cover === box) disposeFrame(inlineFrame);
    coverObserver?.unobserve(box);
    coverVisuals.get(box)?.feedback.dispose();
    coverVisuals.delete(box);
  }

  function disposeFrame(frame: HostedFrame | undefined, showNavigationNotice = false) {
    if (!frame) return;
    disposeWasmSlot(frame);
    frame.interruptWriteback?.();
    if (frame.reload) window.clearTimeout(frame.reload.timer);
    frame.reload = undefined;
    frame.coverResize?.disconnect();
    stopFramePerformance(frame);
    frame.finishPageLoad?.('cancelled');
    frame.finishHandshake?.('cancelled');
    cancelReadyTimeout(frame);
    if (showNavigationNotice) {
      log('warn', '插件页面已跳转或握手被拒绝，画布数据通道已关闭。', frame);
      failFrame(frame, '验收台连接已断开');
      return;
    }
    frame.revoked = true;
    frame.loaded = false;
    frame.authorized = false;
    frame.token = Symbol('stage-frame-revoked');
    if (frame.port) {
      frame.port.onmessage = null;
      frame.port.close();
      frame.port = undefined;
    }
    if (modalFrame === frame) modalFrame = undefined;
    if (inlineFrame === frame) {
      inlineFrame = undefined;
      if (frame.cover) delete frame.cover.dataset.stagePlaying;
    }
    frame.iframe.remove();
    showFrameFeedback(frame);
  }

  function post(frame: HostedFrame, data: Record<string, unknown>) {
    if (frame.revoked || !frame.authorized || !frame.port || !frame.iframe.isConnected) return;
    frame.port.postMessage({
      protocol: MAKER_SVG_PLUGIN_PROTOCOL,
      stageId: frame.stageId,
      ...data,
    });
  }

  const sessionsPath = '/api/urhox-wasm/sessions';
  const projectKey = /^\/api\/projects\/([a-f0-9]{64})\/svg-editor$/.exec(options.apiBase)?.[1];

  function isCurrentModal(frame: HostedFrame) {
    const stage = findStage(frame.stageId);
    return (
      frame === modalFrame &&
      modalId === frame.stageId &&
      !frame.revoked &&
      !frame.reload &&
      frame.authorized &&
      !!frame.port &&
      frame.iframe.isConnected &&
      !options.renderCoverOnly &&
      getDocument()?.id === frame.canvasId &&
      stage?.spec.sceneType === 'plugin-iframe' &&
      stage.spec.pluginId === frame.pluginId &&
      versionFor(stage) === frame.bundleVersion
    );
  }

  function isLiveModal(frame: HostedFrame) {
    return !backdrop.hidden && isCurrentModal(frame);
  }

  function deleteWasmSession(sessionId: string) {
    void fetch(sessionsPath + '/' + encodeURIComponent(sessionId), { method: 'DELETE' }).catch(
      () => {}
    );
  }

  function disposeWasmSlot(frame: HostedFrame) {
    const slot = frame.wasmSlot;
    if (!slot) return;
    acknowledgeWasmCommand(frame, slot.pending?.commandId, 'WASM 视口已卸载，待投递命令已取消。');
    slot.pending = undefined;
    frame.wasmSlot = undefined;
    slot.cleanup?.();
    slot.iframe?.remove();
    if (slot.sessionId) deleteWasmSession(slot.sessionId);
  }

  function positionWasmSlot(frame: HostedFrame) {
    const slot = frame.wasmSlot;
    const iframe = slot?.iframe;
    if (!slot || !iframe) return;
    const viewportBox = viewport.getBoundingClientRect();
    const frameBox = frame.iframe.getBoundingClientRect();
    const sx = viewport.offsetWidth ? viewportBox.width / viewport.offsetWidth : 1;
    const sy = viewport.offsetHeight ? viewportBox.height / viewport.offsetHeight : 1;
    const hasLayout =
      slot.rect.width > 0 &&
      slot.rect.height > 0 &&
      !backdrop.hidden &&
      sx > 0 &&
      sy > 0 &&
      frame.iframe.clientWidth > 0 &&
      frame.iframe.clientHeight > 0;
    const visible = slot.visible && hasLayout;
    // Keep display:block with visibility/opacity toggling so Chromium does not suspend
    // requestAnimationFrame or WebGL2 initialization while the loading mask or a dialog is shown.
    iframe.style.display = hasLayout ? 'block' : 'none';
    iframe.style.visibility = visible ? 'visible' : 'hidden';
    iframe.style.opacity = visible ? '1' : '0';
    iframe.style.pointerEvents = visible ? 'auto' : 'none';
    if (!hasLayout) return;
    const scaleX = frameBox.width / frame.iframe.clientWidth / sx;
    const scaleY = frameBox.height / frame.iframe.clientHeight / sy;
    const { rect, cutout } = slot;
    const width = rect.width * scaleX;
    const height = rect.height * scaleY;
    let clipPath = '';
    if (cutout) {
      const x1 = Math.max(0, (cutout.left - rect.left) * scaleX);
      const y1 = Math.max(0, (cutout.top - rect.top) * scaleY);
      const x2 = Math.min(width, (cutout.left + cutout.width - rect.left) * scaleX);
      const y2 = Math.min(height, (cutout.top + cutout.height - rect.top) * scaleY);
      if (x1 < x2 && y1 < y2) {
        clipPath = `path(evenodd, "M 0 0 H ${width} V ${height} H 0 Z M ${x1} ${y1} H ${x2} V ${y2} H ${x1} Z")`;
      }
    }
    Object.assign(iframe.style, {
      left:
        (frameBox.left - viewportBox.left) / sx -
        viewport.clientLeft +
        slot.rect.left * scaleX +
        'px',
      top:
        (frameBox.top - viewportBox.top) / sy - viewport.clientTop + slot.rect.top * scaleY + 'px',
      width: width + 'px',
      height: height + 'px',
      clipPath,
    });
  }

  function acknowledgeWasmCommand(
    frame: HostedFrame,
    commandId: string | undefined,
    error?: string,
    queued = false
  ) {
    if (!commandId) return;
    post(frame, {
      type: 'maker:wasm-command-ack',
      commandId,
      sessionId: frame.wasmSlot?.sessionId,
      ok: !error,
      delivered: !error && !queued,
      ...(queued ? { queued } : {}),
      ...(error ? { error } : {}),
    });
  }

  function sendWasmCommand(frame: HostedFrame, slot: HostedWasmSlot, command: WasmCommand) {
    const iframe = slot.iframe;
    if (
      !slot.readyDocument ||
      iframe?.contentDocument !== slot.readyDocument ||
      !iframe.contentWindow
    ) {
      acknowledgeWasmCommand(frame, slot.pending?.commandId, 'WASM 待投递命令已被更新的命令替换。');
      slot.pending = command;
      acknowledgeWasmCommand(frame, command.commandId, undefined, true);
      return;
    }
    iframe.contentWindow.postMessage(
      {
        protocol: MAKER_WASM_PLAYER_PROTOCOL,
        type: 'maker-wasm-command',
        sessionId: slot.sessionId,
        ...command,
      },
      window.location.origin
    );
  }

  async function mountWasmSlot(frame: HostedFrame, data: Record<string, unknown>) {
    const {
      requestId,
      mode,
      entry,
      includeDirs,
      effectDirs,
      nodeId,
      svg,
      spec,
      title,
      params,
      minimalChrome,
      extraFiles,
      mountBoards,
    } = data;
    if (typeof requestId !== 'string' || !requestId || requestId.length > 120) return;
    const errorStatus = (error: string) =>
      post(frame, { type: 'maker:wasm-status', requestId, status: 'error', error });
    const rect = readWasmRect(data.rect);
    if (!rect || (mode !== 'svg-board' && mode !== 'project-entry' && mode !== 'project-effects')) {
      errorStatus('无效的 WASM 视口参数。');
      return;
    }
    if (mode !== 'svg-board' && !projectKey) {
      errorStatus('此 WASM 预览需要绑定项目。');
      return;
    }
    const cleanParams = readWasmParams(params);
    if (params !== undefined && !cleanParams) {
      errorStatus('params 只接受字符串、有限数值和布尔值。');
      return;
    }
    const doc = getDocument();
    const stage = findStage(frame.stageId);
    const allowedNodeIds =
      doc && stage ? resolveStageBoundNodeIds(doc, stage.spec) : new Set<string>();
    let validatedNodeId: string | undefined;
    if (nodeId !== undefined) {
      if (typeof nodeId !== 'string' || !nodeId.trim() || nodeId.length > 64) {
        errorStatus('无效的 nodeId 参数。');
        return;
      }
      const normalized = normalizeBoundNodeId(nodeId);
      if (!allowedNodeIds.has(normalized)) {
        errorStatus(`画板 ${normalized} 未绑定到当前验收台，无法挂载到 WASM 会话。`);
        return;
      }
      validatedNodeId = normalized;
    }
    const parsedBoards = validateWasmMountBoards(mountBoards, allowedNodeIds);
    if (parsedBoards.error) {
      errorStatus(parsedBoards.error);
      return;
    }
    disposeWasmSlot(frame);
    const slot: HostedWasmSlot = {
      requestId,
      rect,
      visible: data.visible !== false,
      params: cleanParams,
    };
    frame.wasmSlot = slot;
    const current = () => frame.wasmSlot === slot && isCurrentModal(frame);
    const needsCanvasId = Boolean(
      validatedNodeId || (parsedBoards.boards && parsedBoards.boards.length > 0)
    );
    try {
      const response = await fetch(sessionsPath, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          entry,
          includeDirs,
          effectDirs,
          ...(validatedNodeId ? { nodeId: validatedNodeId } : {}),
          svg,
          spec,
          title,
          params: cleanParams,
          minimalChrome,
          extraFiles,
          ...(parsedBoards.boards ? { mountBoards: parsedBoards.boards } : {}),
          ...(needsCanvasId ? { canvasId: frame.canvasId } : {}),
          projectKey,
        }),
      });
      const result = (await response.json()) as {
        ok?: boolean;
        error?: string;
        sessionId?: string;
        embedPlayerUrl?: string;
        entry?: string;
        effects?: SvgWasmEffectEntry[];
        bridgeModule?: string;
        mountedBoards?: SvgWasmMountedBoardReceipt[];
      };
      if (
        !response.ok ||
        !result.ok ||
        !result.sessionId ||
        !/^[a-f0-9]{16}$/.test(result.sessionId)
      ) {
        throw new Error(result.error || '无法创建 WASM 预览会话。');
      }
      if (!current()) {
        if (frame.wasmSlot === slot) disposeWasmSlot(frame);
        deleteWasmSession(result.sessionId);
        return;
      }
      slot.sessionId = result.sessionId;
      slot.entry = typeof result.entry === 'string' ? result.entry : undefined;
      slot.effects = Array.isArray(result.effects) ? result.effects : undefined;
      slot.bridgeModule = typeof result.bridgeModule === 'string' ? result.bridgeModule : undefined;
      slot.mountedBoards = Array.isArray(result.mountedBoards) ? result.mountedBoards : undefined;
      if (!result.embedPlayerUrl) throw new Error('缺少 WASM 播放器地址。');
      const player = new URL(result.embedPlayerUrl, window.location.origin);
      if (
        player.origin !== window.location.origin ||
        player.pathname !== '/urhox-wasm/player' ||
        player.searchParams.get('session') !== slot.sessionId
      )
        throw new Error('WASM 播放器地址无效。');
      const iframe = document.createElement('iframe');
      iframe.className = 'stage-wasm-slot-frame';
      iframe.title = 'UrhoX WASM 预览';
      iframe.allow = 'cross-origin-isolated';
      iframe.style.cssText =
        'position:absolute;border:0;z-index:5;display:block;visibility:hidden;opacity:0;pointer-events:none';
      let inputDocument: Document | undefined;
      const wheel = (event: WheelEvent) => {
        if (!slot.visible || !slot.captureWheel || slot.cutout || !event.deltaY) return;
        event.preventDefault();
        post(frame, {
          type: 'maker:wasm-event',
          sessionId: slot.sessionId,
          event: { type: 'viewport-wheel', direction: event.deltaY < 0 ? 'in' : 'out' },
        });
      };
      const dismissPopup = (event: Event) => {
        if (!slot.visible || !slot.cutout) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        post(frame, {
          type: 'maker:wasm-event',
          sessionId: slot.sessionId,
          event: { type: 'viewport-dismiss-popup' },
        });
      };
      const setInputDocument = (next?: Document) => {
        if (inputDocument === next) return;
        inputDocument?.removeEventListener('wheel', wheel, true);
        inputDocument?.removeEventListener('mousedown', dismissPopup, true);
        inputDocument = next;
        next?.addEventListener('wheel', wheel, { capture: true, passive: false });
        next?.addEventListener('mousedown', dismissPopup, true);
      };
      const receive = (ev: MessageEvent) => {
        const msg = ev.data as Record<string, unknown> | null;
        if (
          !current() ||
          ev.source !== iframe.contentWindow ||
          ev.origin !== player.origin ||
          msg?.protocol !== MAKER_WASM_PLAYER_PROTOCOL ||
          msg.sessionId !== slot.sessionId
        )
          return;
        if (msg.type === 'maker-wasm-loading') {
          slot.readyDocument = undefined;
          setInputDocument();
        } else if (msg.type === 'maker-wasm-ready') {
          slot.readyDocument = iframe.contentDocument ?? undefined;
          setInputDocument(slot.readyDocument);
          if (slot.pending) {
            const pending = slot.pending;
            slot.pending = undefined;
            sendWasmCommand(frame, slot, pending);
          }
          post(frame, {
            type: 'maker:wasm-status',
            requestId,
            status: 'ready',
            sessionId: slot.sessionId,
            playerUrl: player.href,
            ...(slot.entry ? { entry: slot.entry } : {}),
            ...(slot.effects ? { effects: slot.effects } : {}),
            ...(slot.bridgeModule ? { bridgeModule: slot.bridgeModule } : {}),
            ...(slot.mountedBoards ? { mountedBoards: slot.mountedBoards } : {}),
            ...(slot.params ? { params: slot.params } : {}),
          });
        } else if (msg.type === 'maker-wasm-command-ack' && typeof msg.commandId === 'string') {
          acknowledgeWasmCommand(
            frame,
            msg.commandId,
            typeof msg.error === 'string' ? msg.error : undefined
          );
        } else if (msg.type === 'maker-wasm-event') {
          post(frame, { type: 'maker:wasm-event', sessionId: slot.sessionId, event: msg.event });
        } else if (msg.type === 'maker-wasm-error') {
          slot.readyDocument = undefined;
          setInputDocument();
          acknowledgeWasmCommand(frame, slot.pending?.commandId, 'WASM 预览加载异常。');
          slot.pending = undefined;
          errorStatus(typeof msg.error === 'string' ? msg.error : 'WASM 预览加载异常。');
        }
      };
      const resize = new ResizeObserver(() => positionWasmSlot(frame));
      resize.observe(viewport);
      resize.observe(frame.iframe);
      window.addEventListener('message', receive);
      slot.cleanup = () => {
        resize.disconnect();
        window.removeEventListener('message', receive);
        setInputDocument();
      };
      slot.iframe = iframe;
      iframe.src = player.href;
      viewport.append(iframe);
      positionWasmSlot(frame);
    } catch (error) {
      if (frame.wasmSlot !== slot) return;
      disposeWasmSlot(frame);
      if (isCurrentModal(frame))
        errorStatus(error instanceof Error ? error.message : 'WASM 预览加载失败。');
    }
  }

  async function syncProject(frame: HostedFrame, data: Record<string, unknown>) {
    const { requestId } = data;
    if (typeof requestId !== 'string' || !requestId || requestId.length > 120) return;
    const reply = (result: Record<string, unknown>) =>
      post(frame, { type: 'maker:project-sync-result', requestId, ...result });
    if (!projectKey || !isLiveModal(frame) || document.hidden || frame.projectSyncPending) {
      reply({ ok: false, error: '当前验收台无法写回项目资源。' });
      return;
    }
    const files = data.files as SvgPluginSyncFile[] | undefined;
    if (
      !Array.isArray(files) ||
      !files.length ||
      files.length > MAKER_PLUGIN_SYNC_MAX_FILES ||
      files.some(
        (file) =>
          !file ||
          typeof file.path !== 'string' ||
          file.path.length > 1024 ||
          hasControlChar(file.path) ||
          typeof file.content !== 'string' ||
          file.content.length > MAKER_PLUGIN_SYNC_MAX_BYTES
      )
    ) {
      reply({ ok: false, error: '无效的项目写回文件列表。' });
      return;
    }
    const encoder = new TextEncoder();
    if (
      files.reduce((total, { content }) => total + encoder.encode(content).length, 0) >
      MAKER_PLUGIN_SYNC_MAX_BYTES
    ) {
      reply({ ok: false, error: '项目写回文本总量不能超过 4 MiB。' });
      return;
    }
    frame.projectSyncPending = true;
    try {
      const { askConfirm } = await import('./dialogs.js');
      if (!isLiveModal(frame) || document.hidden) throw new Error('验收台已变更。');
      const confirmed = await askConfirm({
        title: '写回项目资源',
        message:
          '以下路径将写入当前绑定项目。同名文件会被替换。\n\n' +
          files.map(({ path }) => path).join('\n'),
        confirmLabel: '确认写回',
        danger: true,
      });
      if (!confirmed || !isLiveModal(frame) || document.hidden) {
        reply({ ok: false, error: '项目写回已取消。' });
        return;
      }
      const response = await fetch(
        '/api/projects/' +
          encodeURIComponent(projectKey) +
          '/svg-editor/canvases/' +
          encodeURIComponent(frame.canvasId) +
          '/plugin-sync',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ files: files.map(({ path, content }) => ({ path, content })) }),
        }
      );
      const result = (await response.json()) as Record<string, unknown>;
      if (!response.ok || result.ok !== true)
        throw new Error(typeof result.error === 'string' ? result.error : '项目写回失败。');
      reply({ ok: true, written: result.written });
    } catch (error) {
      reply({ ok: false, error: error instanceof Error ? error.message : '项目写回失败。' });
    } finally {
      frame.projectSyncPending = false;
    }
  }

  function prepareReload(
    frame: HostedFrame,
    stage: SvgSandboxItem,
    mount: (state?: Record<string, unknown>) => void
  ) {
    const nextVersion = versionFor(stage);
    if (frame.reload) return true;
    if (
      !frame.authorized ||
      frame.revoked ||
      !frame.port ||
      !frame.iframe.isConnected ||
      frame.canvasId !== getDocument()?.id ||
      frame.stageId !== stage.id ||
      stage.spec.sceneType !== 'plugin-iframe' ||
      frame.pluginId !== stage.spec.pluginId ||
      !nextVersion ||
      nextVersion === frame.bundleVersion
    )
      return false;
    const finish = (snapshot?: Record<string, unknown>) => {
      if (!frame.reload) return;
      window.clearTimeout(frame.reload.timer);
      frame.reload = undefined;
      mount(snapshot);
    };
    disposeWasmSlot(frame);
    frame.reload = { timer: window.setTimeout(finish, 180), finish };
    post(frame, { type: 'maker:prepare-reload', nextBundleVersion: nextVersion });
    return true;
  }

  function lifecycle(frame: HostedFrame) {
    const active = !document.hidden && (frame === inlineFrame || !backdrop.hidden);
    post(frame, { type: 'maker:lifecycle', active, mode: frame.mode });
    syncFramePerformance(frame);
    positionWasmSlot(frame);
  }

  function syncFramePerformance(frame: HostedFrame) {
    if (frame !== modalFrame || !frame.authorized || frame.revoked) return;
    const active = isCanvasPerformanceEnabled() && !backdrop.hidden;
    if (active === Boolean(frame.performanceActive)) return;
    frame.performanceActive = active;
    frame.lastPerformanceSample = undefined;
    if (!active) setIframePerformanceSample('');
    // The sandbox has an opaque origin. This message only carries the local debug switch.
    frame.iframe.contentWindow?.postMessage(
      {
        protocol: MAKER_SVG_PLUGIN_PROTOCOL,
        type: SVG_PLUGIN_PERFORMANCE_CONTROL,
        stageId: frame.stageId,
        enabled: active,
      },
      '*'
    );
  }

  function stopFramePerformance(frame: HostedFrame) {
    if (frame !== modalFrame) return;
    frame.performanceActive = false;
    setIframePerformanceSample('');
  }

  onCanvasPerformanceToggle(() => {
    if (modalFrame) syncFramePerformance(modalFrame);
  });

  function sendContext(frame: HostedFrame, type: 'maker:init' | 'maker:canvas-updated') {
    const doc = getDocument();
    const stage = findStage(frame.stageId);
    if (!doc || doc.id !== frame.canvasId || !stage) return;
    const bound = resolveStageBoundNodeIds(doc, stage.spec);
    const reviews = summarizeBoardReviews(doc.items);
    const fingerprints = new Map<string, PluginBoardFingerprint>();
    const artboards = doc.nodes
      .filter((node) => bound.has(normalizeBoundNodeId(node.id)))
      .map((node) => {
        const board = describePluginBoard(node, rawSvgUrl(doc.id, node), reviews.get(node.id));
        const fingerprint = fingerprintPluginBoard(node, board);
        fingerprints.set(node.id, fingerprint);
        if (type === 'maker:canvas-updated') {
          const changed = changedPluginBoard(frame.boardFingerprints?.get(node.id), fingerprint);
          if (changed.length)
            post(frame, {
              type: 'maker:node-updated',
              nodeId: node.id,
              mutationRevision: board.mutationRevision,
              contentHash: board.contentHash,
              changed,
              artboard: board,
            });
        }
        return board;
      });
    frame.boardFingerprints = fingerprints;
    post(frame, {
      type,
      canvasId: doc.id,
      artboards,
      hostCapabilities: MAKER_SVG_HOST_CAPABILITIES,
      capabilities: {
        urhoxWasmSlot: frame.mode === 'modal',
        urhoxWasmMountBoards: frame.mode === 'modal' && Boolean(projectKey),
        urhoxWasmViewportInput: frame.mode === 'modal',
        projectSync: frame.mode === 'modal' && Boolean(projectKey),
        projectBound: Boolean(projectKey),
      },
      spec: stage.spec,
      mode: frame.mode,
      bundleVersion: frame.bundleVersion,
      ...(type === 'maker:init' && frame.hotReloadState
        ? { hotReloadState: frame.hotReloadState }
        : {}),
      theme: document.documentElement.dataset.theme === 'light' ? 'light' : 'dark',
    });
    if (type === 'maker:init') frame.hotReloadState = undefined;
    if (frame === modalFrame && diagnosticPanel?.open) renderSourceDiagnostics();
  }

  function fitFrame(frame: HostedFrame, spec: SvgSandboxSpec) {
    const box = frame.cover;
    if (box) {
      const image = box.querySelector<HTMLImageElement>('.stage-cover-image');
      const viewport =
        image?.naturalWidth && image.naturalHeight
          ? { width: image.naturalWidth, height: image.naturalHeight }
          : STAGE_PREVIEW_VIEWPORT;
      const fit = fitStagePreview({ width: box.clientWidth, height: box.clientHeight }, viewport);
      frame.iframe.style.width = viewport.width + 'px';
      frame.iframe.style.height = viewport.height + 'px';
      frame.iframe.style.left = fit.left + 'px';
      frame.iframe.style.top = fit.top + 'px';
      frame.iframe.style.transform = 'scale(' + fit.scale + ')';
      return;
    }
    const zoom = options.captureCover ? 1 : (spec.stageZoom ?? 1);
    frame.iframe.style.width = `${100 / zoom}%`;
    frame.iframe.style.height = `${100 / zoom}%`;
    frame.iframe.style.transform = `scale(${zoom})`;
    positionWasmSlot(frame);
  }

  function makeFrame(
    stage: SvgSandboxItem,
    url: string,
    mode: HostedFrame['mode'] = 'modal',
    cover?: HTMLElement,
    hotReloadState?: Record<string, unknown>
  ): HostedFrame {
    const iframe = document.createElement('iframe');
    // Only host-served installed plugin packages (non-redirecting static console routes) are eligible
    // for canvas bridge authorization. External custom-url pages may HTTP-redirect and inherit fragments
    // per RFC 9110 §10.2.2, so they remain isolated preview-only iframes with no launchToken or bridge.
    const bridgeAllowed = stage.spec.sceneType === 'plugin-iframe' && Boolean(stage.spec.pluginId);
    const launchToken = bridgeAllowed ? createLaunchToken() : '';
    const frame: HostedFrame = {
      iframe,
      cover,
      url,
      mode,
      stageId: stage.id,
      canvasId: getDocument()!.id,
      loaded: false,
      initialized: false,
      authorized: false,
      revoked: false,
      bridgeAllowed,
      pluginId: bridgeAllowed ? stage.spec.pluginId : undefined,
      bundleVersion: bridgeAllowed ? versionFor(stage) : undefined,
      hotReloadState,
      launchToken,
      token: Symbol('stage-frame'),
    };
    iframe.title = stage.spec.title || 'iframe 验收台';
    frame.finishPageLoad = beginCanvasPerformance('iframe 加载事件', iframe.title);
    if (bridgeAllowed)
      frame.finishHandshake = beginCanvasPerformance('iframe 插件握手', iframe.title);
    iframe.setAttribute('sandbox', 'allow-scripts');
    iframe.referrerPolicy = 'no-referrer';
    iframe.style.visibility = 'hidden';
    const recoverVersion = () => {
      if (frame.revoked || (frame !== modalFrame && frame !== inlineFrame)) return;
      log('warn', '插件版本已变化，正在同步验收台。', frame);
      if (frame === modalFrame) syncWindow();
      else syncInline();
      if (!frame.revoked) {
        window.dispatchEvent(
          new CustomEvent('maker-stage-plugin-version-mismatch', {
            detail: { canvasId: frame.canvasId },
          })
        );
      }
    };
    const checkVersion = async () => {
      const response = await fetch(frame.url, {
        method: 'HEAD',
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(2500),
      });
      const served = response.headers?.get('X-Maker-Plugin-Version');
      const mismatch =
        response.status === 409 || Boolean(response.ok && served !== frame.bundleVersion);
      if (mismatch) recoverVersion();
      return { response, mismatch };
    };
    iframe.addEventListener('load', () => {
      if (frame.initialized) {
        // Any secondary navigation inside the sandboxed iframe invalidates the document session immediately.
        disposeFrame(frame, true);
        return;
      }
      frame.initialized = true;
      frame.loaded = true;
      frame.finishPageLoad?.();
      log('info', 'iframe 触发加载事件。', frame);
      if (bridgeAllowed && !frame.authorized) {
        showFrameFeedback(frame, { label: '等待验收台连接', tone: 'active' });
        if (frame.bundleVersion) void checkVersion().catch(() => {});
      } else {
        cancelReadyTimeout(frame);
        frame.iframe.style.visibility = '';
        showFrameFeedback(frame);
      }
    });
    iframe.addEventListener('error', () => {
      frame.finishPageLoad?.('failed');
      log('error', '浏览器报告 iframe 加载失败。', frame);
      failFrame(frame, '验收台加载失败');
    });
    iframe.src = bridgeAllowed ? appendLaunchTokenToUrl(url, launchToken) : url;
    frame.readyTimeout = iframe.ownerDocument?.defaultView?.setTimeout(
      () => {
        if (frame.revoked || frame.authorized) return;
        if (!bridgeAllowed) {
          frame.finishPageLoad?.('failed');
          log('error', '验收台加载超时。', frame);
          failFrame(frame, '验收台加载超时');
          return;
        }
        frame.finishHandshake?.('failed');
        log('error', '等待插件握手超时。请检查入口脚本和 maker:ready 协议。', frame);
        const diagnose = async () => {
          let label = '验收台连接超时';
          try {
            const checked = frame.bundleVersion ? await checkVersion() : undefined;
            if (checked?.mismatch) return;
            const response =
              checked?.response ??
              (await fetch(frame.url, {
                redirect: 'error',
                cache: 'no-store',
                signal: AbortSignal.timeout(2500),
              }));
            void response.body?.cancel().catch(() => {});
            if (!response.ok) {
              log('error', `插件入口请求失败（HTTP ${response.status}）。`, frame);
              label = '验收台入口加载失败';
            }
          } catch {
            log('error', '插件入口请求失败，无法取得 HTTP 状态。', frame);
            label = '验收台入口加载失败';
          }
          if (!frame.authorized) failFrame(frame, label);
        };
        void diagnose();
      },
      bridgeAllowed ? 5000 : 15_000
    );
    fitFrame(frame, stage.spec);
    return frame;
  }

  const manifestsByCanvas = new Map<string, Promise<SvgCanvasPluginManifest[]>>();

  function manifests(canvasId: string) {
    let pending = manifestsByCanvas.get(canvasId);
    if (!pending) {
      pending = options.listPlugins(canvasId).catch((error: unknown) => {
        manifestsByCanvas.delete(canvasId);
        throw error;
      });
      manifestsByCanvas.set(canvasId, pending);
    }
    return pending;
  }

  function renderCover(box: HTMLElement, stage: SvgSandboxItem) {
    const card = box.parentElement!;
    if (!box.dataset.stageDblBound) {
      box.dataset.stageDblBound = 'true';
      box.addEventListener('dblclick', () => openModal(stage.id));
    }
    const hasUnifiedHead = Boolean(card.querySelector(':scope > .item-card-head'));
    const existingTitle = card.querySelector<HTMLElement>(':scope > .stage-card-title');
    if (hasUnifiedHead) {
      existingTitle?.remove();
    } else {
      let title = existingTitle;
      if (!title) {
        title = document.createElement('span');
        title.className = 'stage-card-title';
        card.append(title);
      }
      title.textContent = stage.spec.title || '项目验收台';
    }
    box.className = 'item-box item-iframe-stage';
    box.style.opacity = '1';
    box.style.transform = '';
    box.dataset.background = stage.spec.background || 'studio-dark';
    const canvasId = getDocument()!.id;
    const pluginId = stage.spec.sceneType === 'plugin-iframe' ? stage.spec.pluginId : undefined;
    const inlineUrl = urlFor(stage, 'cover');
    if (inlineFrame?.cover === box) syncInline();
    let visual = coverVisuals.get(box);
    if (!visual) {
      const corner = document.createElement('div');
      corner.className = 'card-feedback-corner';
      box.append(corner);
      visual = { corner, feedback: createCardFeedback(box) };
      coverVisuals.set(box, visual);
    }
    const coverUrl = pluginId
      ? `${apiBase}/canvases/${encodeURIComponent(canvasId)}/stages/${encodeURIComponent(stage.id)}/cover.png?v=${getDocument()!.revision}`
      : undefined;
    if (coverUrl !== visual.url) {
      coverObserver?.unobserve(box);
      visual.url = coverUrl;
      visual.pending = Boolean(coverUrl);
      visual.failed = false;
      if (!coverUrl) {
        delete box.dataset.hasStageCover;
        box.querySelector('.stage-cover-image')?.remove();
      } else if (typeof IntersectionObserver !== 'undefined') {
        coverObserver ??= new IntersectionObserver((entries) => {
          for (const { target, isIntersecting } of entries) {
            if (!isIntersecting) continue;
            coverObserver?.unobserve(target);
            const element = target as HTMLElement;
            const current = coverVisuals.get(element);
            if (current) loadCover(element, current);
          }
        });
        coverObserver.observe(box);
      } else {
        loadCover(box, visual);
      }
      refreshCoverFeedback(box);
    }
    let cover = box.querySelector<HTMLElement>('.stage-cover-empty');
    if (!cover) {
      cover = document.createElement('div');
      cover.className = 'stage-cover-empty';
      const symbol = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      symbol.setAttribute('viewBox', '0 0 24 24');
      symbol.setAttribute('aria-hidden', 'true');
      const path = document.createElementNS(symbol.namespaceURI, 'path');
      path.setAttribute('d', 'M4 5h16v14H4z M4 9h16 M10 12l4 2-4 2z');
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', 'currentColor');
      path.setAttribute('stroke-width', '1.5');
      path.setAttribute('stroke-linejoin', 'round');
      symbol.append(path);
      const subtitle = document.createElement('span');
      subtitle.className = 'stage-cover-subtitle';
      cover.append(symbol, subtitle);
      box.append(cover);
      const actions = document.createElement('div');
      actions.className = 'stage-cover-actions';
      const pill = document.createElement('div');
      pill.className = 'stage-floating-pill';
      const play = stageMediaButton('播放', 'stage-inline-play', 'M6 4 20 12 6 20Z', true, () => {
        const focused = document.activeElement === play;
        playInline(stage.id, box);
        if (focused && box.dataset.stagePlaying) stop.focus({ preventScroll: true });
      });
      const playLabel = document.createElement('span');
      playLabel.className = 'stage-btn-text';
      playLabel.textContent = '预览';
      play.append(playLabel);
      const stop = stageMediaButton('停播', 'stage-inline-stop', 'M6 6h12v12H6Z', true, () => {
        if (inlineFrame?.cover !== box) return;
        const focused = document.activeElement === stop;
        disposeFrame(inlineFrame);
        if (focused) play.focus({ preventScroll: true });
      });
      const stopLabel = document.createElement('span');
      stopLabel.className = 'stage-btn-text';
      stopLabel.textContent = '停播';
      stop.append(stopLabel);
      const expand = stageMediaButton(
        '打开验收台',
        'stage-expand',
        'M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7',
        false,
        () => openModal(stage.id)
      );
      const expandLabel = document.createElement('span');
      expandLabel.className = 'stage-btn-text';
      expandLabel.textContent = '大窗验收';
      expand.append(expandLabel);
      const divider = document.createElement('span');
      divider.className = 'stage-pill-sep';
      divider.setAttribute('aria-hidden', 'true');
      pill.append(play, stop, divider, expand);
      actions.append(pill);
      box.append(actions);
    }
    box.querySelector<HTMLButtonElement>('.stage-inline-play')!.disabled = !inlineUrl;
    box.toggleAttribute('data-stage-playable', Boolean(inlineUrl));
    const subtitle = cover.querySelector<HTMLElement>('.stage-cover-subtitle')!;
    const external = stage.spec.sceneType === 'custom-url' && urlFor(stage, 'modal');
    subtitle.textContent = pluginId || (external ? new URL(external).hostname : '未绑定页面');
    if (pluginId) {
      void manifests(canvasId)
        .then((list) => {
          if (getDocument()?.id !== canvasId || findStage(stage.id)?.spec.pluginId !== pluginId)
            return;
          subtitle.textContent = list.find((entry) => entry.id === pluginId)?.name || pluginId;
        })
        .catch(() => {});
    }
  }

  function syncInline(hotReloadState?: Record<string, unknown>, completedFrame?: HostedFrame) {
    const frame = inlineFrame;
    if (!frame || (completedFrame && completedFrame !== frame)) return;
    const stage = findStage(frame.stageId);
    const url = stage && urlFor(stage, 'cover');
    const box = frame.cover;
    if (!stage || !url || !box?.isConnected || frame.canvasId !== getDocument()?.id) {
      disposeFrame(frame);
      return;
    }
    if (frame.url === url) {
      fitFrame(frame, stage.spec);
      return;
    }
    if (!completedFrame && prepareReload(frame, stage, (snapshot) => syncInline(snapshot, frame)))
      return;
    disposeFrame(frame);
    mountInline(
      stage,
      url,
      box,
      frame.pluginId === stage.spec.pluginId ? hotReloadState : undefined
    );
  }

  function syncWindow(hotReloadState?: Record<string, unknown>, completedFrame?: HostedFrame) {
    if (completedFrame && completedFrame !== modalFrame) return;
    if (!modalId) return;
    const stage = findStage(modalId);
    if (!stage) return closeModal(false);
    heading.textContent = dockTitle.textContent = stage.spec.title || 'iframe 验收台';
    viewport.dataset.background = stage.spec.background || 'studio-dark';
    const url = urlFor(stage, 'modal');
    if (url && modalFailureUrl === url) return;
    modalFailureUrl = undefined;
    const prior = modalFrame;
    if (prior?.url === url && prior) {
      fitFrame(prior, stage.spec);
      return;
    }
    if (
      prior &&
      url &&
      !completedFrame &&
      prepareReload(prior, stage, (snapshot) => syncWindow(snapshot, prior))
    )
      return;
    disposeFrame(prior);
    if (options.renderCoverOnly) delete viewport.dataset.stageCoverReady;
    modalFrame = url
      ? makeFrame(
          stage,
          url,
          'modal',
          undefined,
          prior?.pluginId === stage.spec.pluginId ? hotReloadState : undefined
        )
      : undefined;
    if (modalFrame) {
      const frame = modalFrame;
      log(
        'info',
        frame.bridgeAllowed
          ? `正在打开插件 ${stage.spec.pluginId} / ${stage.spec.pluginEntry || 'index.html'}`
          : '正在打开自定义页面。自定义页面仅显示宿主侧诊断。',
        frame
      );
      if (modalFeedback) viewport.append(frame.iframe);
      else viewport.replaceChildren(frame.iframe);
      showFrameFeedback(frame, { label: '载入验收台', tone: 'active' });
    } else {
      modalFeedback?.dispose();
      modalFeedback = undefined;
      const empty = document.createElement('span');
      empty.className = 'stage-cover-empty';
      empty.textContent = '设置一个已安装插件或页面地址以开始验收';
      viewport.replaceChildren(empty);
      if (!logLines.length || logLines.at(-1)?.message !== empty.textContent) {
        log('warn', empty.textContent);
      }
    }
  }

  function renderSourceDiagnostics() {
    const doc = getDocument();
    const stage = findStage(modalId);
    if (!diagnostics || !stage || !doc) return;
    diagnostics.replaceChildren();
    const line = (text: string) => {
      const p = document.createElement('p');
      p.textContent = text;
      diagnostics.append(p);
      return p;
    };
    line(
      modalFrame?.authorized
        ? '✓ 宿主能力 · ' + MAKER_SVG_HOST_CAPABILITIES.join(' · ')
        : '等待宿主能力握手'
    );
    const reviews = summarizeBoardReviews(doc.items);
    const bound = resolveStageBoundNodeIds(doc, stage.spec);
    if (!bound.size) line('当前没有绑定画板。');
    for (const board of doc.nodes.filter(({ id }) => bound.has(normalizeBoundNodeId(id)))) {
      const timeline = board.spec?.timeline;
      const clips = timeline?.animations ?? [];
      const tracks =
        (timeline?.tracks?.length ?? 0) +
        clips.reduce((sum, clip) => sum + (clip.tracks?.length ?? 0), 0);
      const review = reviews.get(board.id);
      line(
        board.title +
          ' · SVG ' +
          (board.byteSize && !board.generationPending
            ? '✓ ' + (board.byteSize / 1024).toFixed(1) + ' KiB'
            : '✗') +
          ' · Spec ' +
          (board.spec ? '✓' : '✗') +
          ' · Timeline ' +
          (timeline ? '✓' : '✗') +
          ' · 轨道 ' +
          tracks +
          ' · 片段 ' +
          (clips.length || timeline?.segments?.length || 0) +
          ' · r' +
          (board.mutationRevision ?? 0) +
          ' · 审校 ' +
          (review?.latestStatus ?? '无') +
          (review
            ? '（待修 ' +
              review.openCount +
              ' / 已修 ' +
              review.revisedCount +
              ' / 通过 ' +
              review.approvedCount +
              '）'
            : '')
      );
      const issues = [
        timeline && !tracks ? '缺少声明式轨道' : '',
        tracks && !board.layers?.some((layer) => layer.pivot) ? '缺少图层枢轴' : '',
        ...(board.qa?.issues ?? [])
          .filter(({ code }) => /PIVOT|HEAVY|ANTIPATTERN|KEYFRAMES|DEGENERATE/.test(code))
          .map(({ message }) => message),
      ].filter(Boolean);
      if (issues.length) line(issues.join(' · '));
    }
    const id = stage.spec.pluginId;
    if (!id || stage.spec.sceneType !== 'plugin-iframe') return;
    const key = JSON.stringify([doc.id, id, doc.pluginVersions?.[id]]);
    const entry = line(latestAudit?.key === key ? latestAudit.text : '正在读取插件审计…');
    if (latestAudit?.key === key) return;
    const audit = { key, text: entry.textContent ?? '' };
    latestAudit = audit;
    void fetch(
      apiBase +
        '/canvases/' +
        encodeURIComponent(doc.id) +
        '/plugin-audit/' +
        encodeURIComponent(id)
    )
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status));
        const { audit: result } = (await response.json()) as { audit: SvgPluginAudit };
        audit.text =
          '插件审计 · ' +
          (result.totalBytes / 1024).toFixed(1) +
          ' KiB · ' +
          (result.warnings
            .map(({ path, message }) => (path ? path + ' · ' : '') + message)
            .join(' ') || '无告警');
      })
      .catch(() => {
        audit.text = '插件审计读取失败。折叠后重新展开可重试。';
      })
      .finally(() => {
        if (latestAudit === audit && diagnosticPanel?.open) renderSourceDiagnostics();
      });
  }
  diagnosticPanel?.addEventListener('toggle', () => {
    if (diagnosticPanel.open) {
      if (latestAudit?.text.includes('读取失败')) latestAudit = undefined;
      renderSourceDiagnostics();
    }
  });

  function broadcast() {
    syncWindow();
    syncInline();
    if (inlineFrame?.authorized && !inlineFrame.revoked && !inlineFrame.reload) {
      sendContext(inlineFrame, 'maker:canvas-updated');
      lifecycle(inlineFrame);
    }
    if (modalFrame?.authorized && !modalFrame.revoked && !modalFrame.reload) {
      sendContext(modalFrame, 'maker:canvas-updated');
      lifecycle(modalFrame);
    }
    if (!config.hidden && revision !== getDocument()?.revision) {
      revision = getDocument()?.revision;
      const stage = findStage(modalId);
      if (stage) renderInspector(stage, config);
    }
  }

  function restore() {
    dock.hidden = true;
    backdrop.hidden = false;
    options.onStageActivity?.(true);
    if (modalFrame) lifecycle(modalFrame);
    windowEl.focus({ preventScroll: true });
  }

  function openModal(id: string) {
    if (!findStage(id)) return;
    if (modalId !== id) {
      closeModal(false);
      restoreFocus =
        document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
      modalId = id;
      const scope = `${getDocument()?.id}/${id}`;
      if (scope !== logScope) {
        logScope = scope;
        logLines.length = 0;
        logButton.removeAttribute('data-log-error');
      }
      config.hidden = true;
      canvas.querySelector('#stage-modal-info-btn')?.setAttribute('aria-pressed', 'false');
      syncWindow();
    }
    restore();
  }

  function closeModal(focus = true) {
    disposeFrame(inlineFrame);
    modalId = undefined;
    backdrop.hidden = dock.hidden = true;
    options.onStageActivity?.(false);
    disposeFrame(modalFrame);
    modalFailureUrl = undefined;
    modalFeedback?.dispose();
    modalFeedback = undefined;
    viewport.replaceChildren();
    config.hidden = true;
    toggleLogs(false);
    if (focus) restoreFocus?.focus({ preventScroll: true });
    restoreFocus = undefined;
  }

  function minimize() {
    if (!modalId) return;
    backdrop.hidden = true;
    dock.hidden = false;
    options.onStageActivity?.(false);
    if (modalFrame) lifecycle(modalFrame);
    canvas.querySelector<HTMLElement>('#stage-minimized-restore-btn')?.focus();
  }

  function renderInspector(stage: SvgSandboxItem, host: HTMLElement) {
    const doc = getDocument();
    if (!doc) return;
    const section = document.createElement('section');
    section.className = 'qa-section stage-settings';
    section.setAttribute('aria-label', '验收台设置');
    host.append(section);
    if (host === config) host.replaceChildren(section);
    const spec = stage.spec;
    const update = (patch: Partial<SvgSandboxSpec>, redraw = false) => {
      const current = findStage(stage.id);
      if (!current || getDocument()?.id !== doc.id) return;
      Object.assign(current.spec, patch);
      options.update(current);
      broadcast();
      if (redraw && section.isConnected) {
        section.remove();
        renderInspector(current, host);
      }
    };
    const row = (label: string, input: HTMLElement) => {
      const field = document.createElement('label');
      field.className = 'stage-field';
      field.append(label, input);
      section.append(field);
    };
    const syncSelect = (input: HTMLSelectElement) => {
      if (options.mountSelect && typeof input.insertAdjacentElement === 'function') {
        options.mountSelect(input, { block: true });
      }
    };
    const select = <T extends string>(
      label: string,
      value: T,
      choices: Array<[T, string]>,
      change: (value: T) => void,
      parent: HTMLElement = section
    ) => {
      const input = document.createElement('select');
      input.setAttribute('aria-label', label);
      for (const [id, name] of choices) input.add(new Option(name, id));
      input.value = value;
      input.addEventListener('change', () => change(input.value as T));
      const field = document.createElement('div');
      field.className = 'stage-field';
      const caption = document.createElement('span');
      caption.textContent = label;
      field.append(caption, input);
      parent.append(field);
      syncSelect(input);
      return input;
    };
    const title = document.createElement('input');
    title.type = 'text';
    title.maxLength = 100;
    title.value = spec.title;
    title.addEventListener('change', () =>
      update({ title: title.value.trim() || 'iframe 验收台' })
    );
    row('名称', title);
    select(
      '来源',
      spec.sceneType,
      [
        ['plugin-iframe', '已安装插件'],
        ['custom-url', '自定义 URL'],
      ],
      (sceneType) => update({ sceneType }, true)
    );
    if (spec.sceneType === 'plugin-iframe') {
      const plugin = select('插件', spec.pluginId || '', [['', '选择插件…']], (id) => {
        const chosen = installed.find((item) => item.id === id);
        update({ pluginId: chosen?.id, pluginEntry: chosen?.entry, pluginState: undefined });
      });
      plugin.disabled = true;
      syncSelect(plugin);
      let installed: SvgCanvasPluginManifest[] = [];
      const manifestsForInspector = () => options.listPlugins(doc.id);
      void manifestsForInspector()
        .then((list) => {
          if (!section.isConnected) return;
          installed = list;
          plugin.options[0].text = list.length ? '选择插件…' : '当前画布暂无已安装插件';
          for (const entry of list) plugin.add(new Option(entry.name, entry.id));
          plugin.value = spec.pluginId || '';
          plugin.disabled = !list.length;
          syncSelect(plugin);
          const bound = new Set(
            getDocument()
              ?.items?.filter((item) => item.type === 'sandbox')
              .map((item) => item.spec.pluginId)
          );
          const unused = list.filter((entry) => !bound.has(entry.id));
          if (!options.removeUnusedPlugin || !unused.length) return;
          const maintenance = document.createElement('details');
          const summary = document.createElement('summary');
          summary.textContent = `未绑定插件 (${unused.length})`;
          maintenance.className = 'stage-unused-plugins';
          maintenance.append(summary);
          for (const entry of unused) {
            const row = document.createElement('div');
            const title = document.createElement('span');
            title.textContent = entry.name;
            row.append(
              title,
              button('删除', () => {
                void options.removeUnusedPlugin?.(doc.id, entry).then((removed) => {
                  if (!removed || !section.isConnected) return;
                  manifestsByCanvas.delete(doc.id);
                  const latest = findStage(stage.id);
                  if (latest) {
                    section.remove();
                    renderInspector(latest, host);
                  }
                });
              })
            );
            maintenance.append(row);
          }
          section.append(maintenance);
        })
        .catch(() => {
          if (!section.isConnected) return;
          plugin.options[0].text = '插件列表加载失败';
          syncSelect(plugin);
        });
    } else {
      const input = document.createElement('input');
      input.type = 'text';
      input.placeholder = 'https://…';
      input.value = spec.sceneUrl || '';
      input.addEventListener('change', () => {
        const sceneUrl = input.value.trim();
        const next = { ...stage, spec: { ...spec, sceneUrl } };
        if (sceneUrl && !resolveIframeSource(apiBase, doc.id, next, 'modal', location.href)) {
          options.toast('请输入有效的 HTTP 或 HTTPS 页面地址', 'error');
          return;
        }
        update({ sceneUrl }, true);
      });
      row('页面地址', input);
      const url = urlFor(stage, 'modal');
      if (url) {
        const link = document.createElement('a');
        link.href = url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = '在浏览器中打开';
        section.append(link);
      }
    }
    select(
      '背景',
      spec.background || 'studio-dark',
      [
        ['studio-dark', '深色'],
        ['studio-light', '浅色'],
        ['checker', '棋盘'],
        ['transparent', '透明'],
      ],
      (background) => update({ background })
    );
    for (const [key, label, min, max] of [
      ['stageZoom', '大窗画面缩放', 0.5, 4],
      ['playbackSpeed', '播放速度', 0.25, 2],
    ] as const) {
      const range = document.createElement('input');
      range.type = 'range';
      range.min = String(min);
      range.max = String(max);
      range.step = '0.05';
      range.value = String(spec[key] ?? 1);
      range.setAttribute('aria-valuetext', `${range.value}×`);
      range.addEventListener('input', () =>
        range.setAttribute('aria-valuetext', `${range.value}×`)
      );
      range.addEventListener('change', () => update({ [key]: range.valueAsNumber }));
      row(label, range);
    }
    const play = document.createElement('input');
    play.type = 'checkbox';
    play.checked = spec.autoPlay ?? true;
    play.addEventListener('change', () => update({ autoPlay: play.checked }));
    row('自动播放', play);
    const bindings = document.createElement('details');
    bindings.className = 'stage-bindings';
    const summary = document.createElement('summary');
    summary.textContent = '绑定画板';
    bindings.append(summary);
    const rule = spec.bindingRule;
    const dynamic = rule?.mode === 'dynamic';
    const resolved = resolveStageBoundNodeIds(doc, spec);
    select(
      '绑定方式',
      dynamic ? 'dynamic' : 'manual',
      [
        ['manual', '手动'],
        ['dynamic', '按分类或标签'],
      ],
      (mode) => update({ bindingRule: { ...rule, mode } }, true),
      bindings
    );
    if (dynamic) {
      const fields = [
        ['assetKinds', '分类', rule.assetKinds ?? []],
        ['tags', '标签', rule.tags ?? []],
      ] as const;
      for (const [key, label, value] of fields) {
        const field = document.createElement('label');
        field.className = 'stage-field stage-binding-field';
        const caption = document.createElement('span');
        caption.textContent = label;
        const input = document.createElement('input');
        input.type = 'text';
        input.value = value.join(', ');
        input.placeholder = key === 'assetKinds' ? '逗号分隔，如 prop, icon' : '逗号分隔';
        input.addEventListener('change', () => {
          const current = findStage(stage.id)?.spec.bindingRule;
          const parts = input.value.split(',').map((part) => part.trim());
          update(
            {
              bindingRule: {
                ...current,
                mode: 'dynamic',
                ...(key === 'tags'
                  ? { tags: normalizeSvgTags(parts) }
                  : { assetKinds: SVG_ASSET_KINDS.filter((kind) => parts.includes(kind)) }),
              },
            },
            true
          );
        });
        field.append(caption, input);
        bindings.append(field);
      }
    }
    for (const node of doc.nodes) {
      const field = document.createElement('label');
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = resolved.has(normalizeBoundNodeId(node.id));
      check.addEventListener('change', () => {
        const current = findStage(stage.id);
        if (!current) return;
        const currentRule = current.spec.bindingRule;
        if (currentRule?.mode === 'dynamic') {
          const include = new Set(currentRule.includeNodeIds);
          const exclude = new Set(currentRule.excludeNodeIds);
          include.delete(node.id);
          exclude.delete(node.id);
          (check.checked ? include : exclude).add(node.id);
          update({
            bindingRule: {
              ...currentRule,
              includeNodeIds: [...include],
              excludeNodeIds: [...exclude],
            },
          });
          return;
        }
        const bound = new Set(current.spec.boundNodeIds ?? doc.nodes.map((board) => board.id));
        if (check.checked) bound.add(node.id);
        else bound.delete(node.id);
        update({ boundNodeIds: [...bound] });
      });
      field.append(check, node.title);
      bindings.append(field);
    }
    section.append(bindings);
  }

  canvas.querySelector('#stage-modal-guide-btn')?.addEventListener('click', options.guide);
  logButton.addEventListener('click', () => toggleLogs(logPanel.hidden));
  canvas.querySelector('#stage-log-export')?.addEventListener('click', () => {
    const stage = findStage(modalId);
    if (!stage) return;
    try {
      downloadCanvasDiagnostics('stage-log', getDocument(), {
        stage: {
          id: stage.id,
          title: cleanPluginDiagnostic(stage.spec.title || 'iframe 验收台', ''),
          type: stage.spec.sceneType,
        },
        entries: logLines.map(({ recordedAt, level, message }) => ({ recordedAt, level, message })),
      });
    } catch {
      options.toast('导出验收台日志失败', 'error');
    }
  });
  canvas.querySelector('#stage-log-copy')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(
        logLines
          .map(({ time, level, message }) => `[${time}] ${level.toUpperCase()} ${message}`)
          .join('\n')
      );
      options.toast('已复制验收台日志', 'info');
    } catch {
      options.toast('复制失败，请手动选择日志文本。', 'info');
    }
  });
  canvas.querySelector('#stage-modal-refresh-btn')?.addEventListener('click', () => {
    log('info', '手动刷新验收台。');
    restartModal();
  });
  canvas.querySelector('#stage-modal-close-btn')?.addEventListener('click', () => closeModal());
  canvas.querySelector('#stage-modal-minimize-btn')?.addEventListener('click', minimize);
  canvas.querySelector('#stage-minimized-restore-btn')?.addEventListener('click', restore);
  canvas.querySelector('#stage-minimized-close-btn')?.addEventListener('click', () => closeModal());
  canvas.querySelector('#stage-modal-maximize-btn')?.addEventListener('click', (event) => {
    const control = event.currentTarget as HTMLButtonElement;
    const maximized = windowEl.dataset.maximized !== 'true';
    windowEl.dataset.maximized = String(maximized);
    control.setAttribute('aria-pressed', String(maximized));
    control.setAttribute('aria-label', maximized ? '还原' : '最大化');
  });
  canvas.querySelector('#stage-modal-info-btn')?.addEventListener('click', (event) => {
    config.hidden = !config.hidden;
    (event.currentTarget as HTMLButtonElement).setAttribute('aria-pressed', String(!config.hidden));
    const stage = findStage(modalId);
    if (!config.hidden && stage) renderInspector(stage, config);
  });
  const grip = windowEl.querySelector<HTMLElement>('.stage-modal-head')!;
  let drag: { pointerId: number; dx: number; dy: number } | undefined;
  grip.addEventListener('pointerdown', (event) => {
    if (
      event.button !== 0 ||
      (event.target as Element).closest('button') ||
      windowEl.dataset.maximized === 'true'
    )
      return;
    const bounds = windowEl.getBoundingClientRect();
    drag = {
      pointerId: event.pointerId,
      dx: event.clientX - bounds.left,
      dy: event.clientY - bounds.top,
    };
    grip.setPointerCapture(event.pointerId);
  });
  grip.addEventListener('pointermove', (event) => {
    if (drag?.pointerId !== event.pointerId) return;
    const left = Math.max(0, Math.min(innerWidth - windowEl.offsetWidth, event.clientX - drag.dx));
    const top = Math.max(0, Math.min(innerHeight - windowEl.offsetHeight, event.clientY - drag.dy));
    windowEl.style.left = left + 'px';
    windowEl.style.top = top + 'px';
  });
  grip.addEventListener('lostpointercapture', () => {
    drag = undefined;
  });

  window.addEventListener('maker-console:theme', () => {
    if (modalFrame) {
      post(modalFrame, {
        type: 'maker:theme-changed',
        theme: document.documentElement.dataset.theme === 'light' ? 'light' : 'dark',
      });
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (modalFrame) lifecycle(modalFrame);
    if (inlineFrame) lifecycle(inlineFrame);
  });
  document.addEventListener('securitypolicyviolation', (event) => {
    if (event.effectiveDirective !== 'frame-src' || !modalFrame || backdrop.hidden) return;
    const stage = findStage(modalFrame.stageId);
    if (stage?.spec.sceneType !== 'custom-url') return;
    const source = new URL(modalFrame.url);
    if (event.blockedURI !== source.href && event.blockedURI !== source.origin) return;
    log('error', 'Maker 的内容安全策略阻止嵌入此页面。', modalFrame);
    const blocked = document.createElement('div');
    blocked.className = 'stage-cover-empty';
    const link = document.createElement('a');
    link.href = source.href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = '在浏览器中打开';
    blocked.append('控制台限制嵌入此页面', link);
    viewport.replaceChildren(blocked);
  });
  function handleAuthorizedMessage(frame: HostedFrame, raw: unknown) {
    const data = raw as Record<string, unknown> | null;
    if (
      frame.revoked ||
      !frame.authorized ||
      !frame.port ||
      !frame.iframe.isConnected ||
      data?.protocol !== MAKER_SVG_PLUGIN_PROTOCOL ||
      (data.stageId && data.stageId !== frame.stageId)
    ) {
      return;
    }
    const doc = getDocument();
    const stage = findStage(frame.stageId);
    if (!doc || doc.id !== frame.canvasId || !stage) return;
    if (data.type === 'maker:ready') {
      // Secondary handshake after authorization is treated as an unexpected session restart/navigation.
      disposeFrame(frame, true);
      return;
    }
    const record = (value: unknown): value is Record<string, unknown> =>
      Boolean(value && typeof value === 'object' && !Array.isArray(value));
    if (data.type === 'maker:state-snapshot') {
      if (record(data.state)) frame.reload?.finish(data.state);
      return;
    }
    if (frame.reload && data.type !== 'maker:request-svg') return;
    if (data.type === 'maker:project-sync') {
      void syncProject(frame, data);
      return;
    }
    if (
      data.type === 'maker:wasm-mount' ||
      data.type === 'maker:wasm-rect' ||
      data.type === 'maker:wasm-command' ||
      data.type === 'maker:wasm-unmount'
    ) {
      if (!isLiveModal(frame)) {
        post(frame, {
          type: 'maker:wasm-status',
          status: 'error',
          error: 'WASM 视口仅在展开的验收台中可用。',
          ...(typeof data.requestId === 'string'
            ? { requestId: data.requestId.slice(0, 120) }
            : {}),
        });
      } else if (data.type === 'maker:wasm-mount') {
        void mountWasmSlot(frame, data);
      } else if (data.type === 'maker:wasm-unmount') {
        const requestId = frame.wasmSlot?.requestId;
        disposeWasmSlot(frame);
        post(frame, { type: 'maker:wasm-status', requestId, status: 'unmounted' });
      } else if (data.type === 'maker:wasm-rect') {
        if (frame.wasmSlot) {
          const rect = readWasmRect(data.rect);
          if (rect) {
            frame.wasmSlot.rect = rect;
            if (typeof data.visible === 'boolean') frame.wasmSlot.visible = data.visible;
            if (data.cutout !== undefined) frame.wasmSlot.cutout = readWasmRect(data.cutout);
            if (typeof data.captureWheel === 'boolean')
              frame.wasmSlot.captureWheel = data.captureWheel;
            positionWasmSlot(frame);
          }
        }
      } else if (data.type === 'maker:wasm-command') {
        const commandId =
          typeof data.commandId === 'string' && data.commandId && data.commandId.length <= 120
            ? data.commandId
            : undefined;
        if (!frame.wasmSlot) {
          acknowledgeWasmCommand(frame, commandId, '当前未挂载 WASM 视口。');
        } else if (Object.prototype.hasOwnProperty.call(data, 'payload')) {
          sendWasmCommand(frame, frame.wasmSlot, { commandId, payload: data.payload });
        }
      }
      return;
    }
    if (data.type === 'maker:commit-board-anchors' || data.type === 'maker:patch-board-meta') {
      if (
        typeof data.requestId !== 'string' ||
        data.requestId.length > 120 ||
        typeof data.nodeId !== 'string' ||
        data.nodeId.length > 64
      )
        return;
      const { requestId, nodeId } = data;
      let replied = false;
      const reply = (result: object) => {
        if (replied) return;
        replied = true;
        post(frame, { type: 'maker:writeback-result', requestId, nodeId, ...result });
      };
      const requestConfirmation = options.confirmWriteback;
      const writeback = options.writeback;
      const target = normalizeBoundNodeId(nodeId);
      const pluginId = frame.pluginId;
      const bundleVersion = frame.bundleVersion;
      const expectedPort = frame.port;
      const activeTarget = () => {
        const currentDoc = getDocument();
        const currentStage = findStage(frame.stageId);
        if (
          frame !== modalFrame ||
          modalId !== frame.stageId ||
          backdrop.hidden ||
          document.hidden ||
          frame.revoked ||
          !frame.authorized ||
          frame.port !== expectedPort ||
          !frame.iframe.isConnected ||
          frame.reload ||
          options.renderCoverOnly ||
          currentDoc?.id !== frame.canvasId ||
          currentStage?.spec.sceneType !== 'plugin-iframe' ||
          currentStage.spec.pluginId !== pluginId ||
          versionFor(currentStage) !== bundleVersion ||
          !resolveStageBoundNodeIds(currentDoc, currentStage.spec).has(target)
        )
          return;
        return currentDoc.nodes.find((board) => board.id === target);
      };
      const node = activeTarget();
      if (!requestConfirmation || !writeback || !pluginId || !node || frame.interruptWriteback) {
        reply({ ok: false, error: '当前舞台无法回写此画板。' });
        return;
      }
      const conflict = '验收台或画板已变更，请重新读取并确认。';
      let dispatched = false;
      frame.interruptWriteback = () => {
        if (!dispatched) reply({ ok: false, error: conflict });
      };
      void (async () => {
        try {
          const requested = parseBoardVersion(data);
          const read = frame.boardReads?.get(target);
          if (
            !read ||
            read.expectedMutationRevision !== requested.expectedMutationRevision ||
            !matchesBoardVersion(node, requested) ||
            !matchesBoardVersion(node, read)
          )
            throw new Error(conflict);
          const version: SvgPluginWritebackVersion = {
            ...read,
            expectedPluginId: pluginId,
            expectedBundleVersion: bundleVersion,
          };
          const stillActive = () => {
            const current = activeTarget();
            return Boolean(!replied && current && matchesBoardVersion(current, version));
          };
          const change = parseBoardWriteback(data);
          const summary =
            change.type === 'maker:commit-board-anchors'
              ? change.anchors
                  .map(
                    ({ layerId, name, point }) =>
                      layerId + ' / ' + (name ?? 'pivot') + ' → ' + point.join(', ')
                  )
                  .join('\n')
              : Object.entries(change.patch)
                  .filter(([, value]) => value !== undefined)
                  .map(
                    ([key, value]) =>
                      ({ tags: '标签', assetKind: '分类', controlDefaults: '控件默认值' })[key] +
                      ' → ' +
                      JSON.stringify(value)
                  )
                  .join('\n');
          if (
            !(await requestConfirmation(
              node.title,
              summary + (change.note ? '\n\n' + change.note : '')
            ))
          ) {
            reply({ ok: false, cancelled: true });
            return;
          }
          if (!stillActive()) throw new Error(conflict);
          const mutationRevision = await writeback({
            canvasId: doc.id,
            stageId: stage.id,
            nodeId: target,
            version,
            change,
            stillActive,
            onDispatch: () => {
              dispatched = true;
            },
          });
          reply({ ok: true, mutationRevision });
        } catch (error) {
          reply({ ok: false, error: error instanceof Error ? error.message : '画板回写失败。' });
        } finally {
          frame.interruptWriteback = undefined;
        }
      })();
      return;
    }
    if (data.type === 'maker:pin-feedback' || data.type === 'maker:knobs-commit') {
      if (stage.spec.pluginId !== frame.pluginId) return;
      const isPin = data.type === 'maker:pin-feedback';
      const maxBytes = 32 * 1024;
      let payload: Record<string, unknown>;
      try {
        const fields = isPin
          ? ['xPct', 'yPct', 'targetId', 'ancestorChain', 'animState', 'params', 'note']
          : ['params', 'note'];
        const selected = Object.fromEntries(
          fields.filter((field) => field in data).map((field) => [field, data[field]])
        );
        let minimumBytes = 0;
        const serialized = JSON.stringify(selected, function (this: unknown, key, value: unknown) {
          minimumBytes +=
            (Array.isArray(this) ? 0 : key.length) + (typeof value === 'string' ? value.length : 1);
          if (minimumBytes > maxBytes) throw new Error('size');
          if (
            value === null ||
            typeof value === 'string' ||
            typeof value === 'boolean' ||
            (typeof value === 'number' && Number.isFinite(value)) ||
            Array.isArray(value) ||
            (record(value) &&
              (Object.getPrototypeOf(value) === Object.prototype ||
                Object.getPrototypeOf(value) === null))
          )
            return value;
          throw new Error('json');
        });
        if (new TextEncoder().encode(serialized).length > maxBytes) throw new Error('size');
        payload = JSON.parse(serialized) as Record<string, unknown>;
      } catch {
        const label = '插件反馈未接收。请发送不超过 32 KiB 的 JSON 数据。';
        log('warn', label, frame);
        options.toast(label, 'error');
        return;
      }
      const detail = {
        canvasId: doc.id,
        stageId: stage.id,
        pluginId: frame.pluginId,
        title: stage.spec.title,
      };
      const note = typeof payload.note === 'string' ? payload.note : undefined;
      if (isPin) {
        const coordinate = (value: unknown) =>
          typeof value === 'number' && value >= 0 && value <= 1 ? value : undefined;
        window.dispatchEvent(
          new CustomEvent('maker-stage-pin-feedback', {
            detail: {
              ...detail,
              xPct: coordinate(payload.xPct),
              yPct: coordinate(payload.yPct),
              targetId: typeof payload.targetId === 'string' ? payload.targetId : undefined,
              ancestorChain: Array.isArray(payload.ancestorChain)
                ? payload.ancestorChain.filter((id) => typeof id === 'string')
                : undefined,
              animState: record(payload.animState) ? payload.animState : undefined,
              params: record(payload.params) ? payload.params : undefined,
              note,
            },
          })
        );
      } else if (record(payload.params)) {
        window.dispatchEvent(
          new CustomEvent('maker-stage-knobs-commit', {
            detail: { ...detail, params: payload.params, note },
          })
        );
      }
      return;
    }
    if (data.type === 'maker:request-svg' && typeof data.nodeId === 'string') {
      const { requestId, nodeId } = data;
      const normalizedNodeId = normalizeBoundNodeId(nodeId);
      const bound = resolveStageBoundNodeIds(doc, stage.spec);
      const node = doc.nodes.find(
        (item) => normalizeBoundNodeId(item.id) === normalizedNodeId && bound.has(normalizedNodeId)
      );
      const expectedToken = frame.token;
      const expectedPort = frame.port;
      const send = (payload: object) => {
        if (frame.revoked || frame.token !== expectedToken || frame.port !== expectedPort) return;
        post(frame, { type: 'maker:svg-response', requestId, nodeId, ...payload });
      };
      if (!node) {
        log('error', '插件请求了不存在或未绑定的 SVG 画板。', frame);
        send({ ok: false, error: '未找到已绑定的 SVG 画板' });
      } else {
        const expectedCanvasId = doc.id;
        const finish =
          frame.mode === 'modal'
            ? beginCanvasPerformance('iframe 读取 SVG', node.title)
            : undefined;
        const render = data.format === 'runtime';
        const source = rawSvgUrl(doc.id, node);
        const fetchUrl = render ? source.replace(/\/svg\?/, '/inline?') : source;
        const cacheKey = `${doc.id}:${node.id}:${node.contentHash}:${fetchUrl}:${render ? 'runtime' : 'raw'}`;
        void fetchStageBoardSvg(cacheKey, fetchUrl, render, node.contentHash)
          .then((svg) => {
            const isFrameActive =
              (modalFrame === frame || inlineFrame === frame) &&
              !frame.revoked &&
              frame.authorized &&
              frame.token === expectedToken &&
              frame.port === expectedPort &&
              frame.iframe.isConnected;
            const latestDoc = getDocument();
            const latestStage = findStage(frame.stageId);
            const latestNode = latestDoc?.nodes.find((entry) => entry.id === node.id);
            if (
              !isFrameActive ||
              !latestDoc ||
              latestDoc.id !== expectedCanvasId ||
              !latestStage ||
              !latestNode ||
              !resolveStageBoundNodeIds(latestDoc, latestStage.spec).has(normalizedNodeId)
            ) {
              finish?.('cancelled');
              send({ ok: false, error: '画板绑定权限已变更' });
              return;
            }
            if (rawSvgUrl(latestDoc.id, latestNode) !== rawSvgUrl(expectedCanvasId, node)) {
              finish?.('cancelled');
              send({ ok: false, error: '画板 SVG 已更新，请重新读取' });
              return;
            }
            const board = describePluginBoard(
              latestNode,
              rawSvgUrl(latestDoc.id, latestNode),
              summarizeBoardReviews(latestDoc.items).get(latestNode.id)
            );
            (frame.boardReads ??= new Map()).set(normalizedNodeId, {
              expectedMutationRevision: board.mutationRevision,
              expectedContentHash: board.contentHash,
            });
            send({
              ok: true,
              svg,
              spec: latestNode.spec ?? null,
              mutationRevision: board.mutationRevision,
              contentHash: board.contentHash,
              reviewState: board.reviewState,
            });
            finish?.();
          })
          .catch((error: unknown) => {
            finish?.('failed');
            const detail =
              error instanceof Error && /^HTTP \d{3}$/.test(error.message)
                ? `（${error.message}）`
                : '';
            log('error', `读取 SVG「${node.title}」失败${detail}。`, frame);
            send({ ok: false, error: '读取 SVG 失败' });
          });
      }
    } else if (
      data.type === 'maker:save-spec' &&
      frame === modalFrame &&
      !backdrop.hidden &&
      !options.renderCoverOnly
    ) {
      const patch = (data.patch as { pluginState?: unknown } | undefined)?.pluginState;
      if (patch === undefined) return;
      const nextState =
        patch &&
        typeof patch === 'object' &&
        [Object.prototype, null].includes(Object.getPrototypeOf(patch))
          ? normalizePluginState({ ...stage.spec.pluginState, ...patch })
          : undefined;
      if (!nextState) {
        log('warn', '舞台状态须为不超过 64 KiB 的 JSON 对象，本次未保存。', frame);
        return;
      }
      stage.spec.pluginState = nextState;
      options.update(stage);
      broadcast();
    } else if (data.type === 'maker:open-modal' && frame.mode === 'cover') {
      openModal(stage.id);
    } else if (
      data.type === 'maker:toast' &&
      frame === modalFrame &&
      typeof data.message === 'string'
    ) {
      options.toast(data.message.trim().slice(0, 120));
    }
  }

  window.addEventListener('message', (event) => {
    const data = event.data as Record<string, unknown> | null;
    if (event.origin !== 'null' || data?.protocol !== MAKER_SVG_PLUGIN_PROTOCOL) return;
    const frame = modalFrame ?? inlineFrame;
    if (
      !frame ||
      frame.revoked ||
      !frame.iframe.isConnected ||
      frame.iframe.contentWindow !== event.source
    )
      return;
    if (!frame || (data.stageId && data.stageId !== frame.stageId)) return;
    const doc = getDocument();
    const stage = findStage(frame.stageId);
    if (!doc || doc.id !== frame.canvasId || !stage) return;
    if (data.type === SVG_PLUGIN_PERFORMANCE) {
      if (
        frame !== modalFrame ||
        !frame.authorized ||
        !frame.performanceActive ||
        data.stageId !== frame.stageId ||
        data.launchToken !== frame.launchToken ||
        document.hidden ||
        typeof data.fps !== 'number' ||
        !Number.isFinite(data.fps) ||
        data.fps <= 0 ||
        data.fps > 1000 ||
        typeof data.p95 !== 'number' ||
        !Number.isFinite(data.p95) ||
        data.p95 < 0 ||
        typeof data.worst !== 'number' ||
        !Number.isFinite(data.worst) ||
        data.worst < data.p95
      )
        return;
      const now = performance.now();
      if (frame.lastPerformanceSample !== undefined && now - frame.lastPerformanceSample < 500)
        return;
      frame.lastPerformanceSample = now;
      setIframePerformanceSample(frame.iframe.title, {
        fps: data.fps,
        p95: data.p95,
        worst: data.worst,
      });
      return;
    }
    if (data.type === SVG_PLUGIN_DIAGNOSTIC) {
      if (
        frame !== modalFrame ||
        !frame.bridgeAllowed ||
        data.stageId !== frame.stageId ||
        data.launchToken !== frame.launchToken ||
        typeof data.message !== 'string'
      )
        return;
      const now = performance.now();
      if (!frame.diagnosticWindow || now - frame.diagnosticWindow.started >= 1000) {
        frame.diagnosticWindow = { started: now, count: 0 };
      }
      if (++frame.diagnosticWindow.count > 60) return;
      const level = data.level === 'error' || data.level === 'warn' ? data.level : 'info';
      log(level, `插件 · ${data.message.slice(0, 4096)}`, frame);
      return;
    }
    if (data.type !== 'maker:ready') return;
    if (!frame.bridgeAllowed) {
      event.ports?.[0]?.close();
      if (frame === modalFrame) {
        options.toast(
          '自定义 URL 仅支持沙箱预览，不授予画布数据桥接权限，请安装为画布插件后使用。',
          'info'
        );
      }
      return;
    }
    if (frame.authorized) {
      // A second maker:ready on the same iframe indicates document navigation before load fired; revoke immediately.
      disposeFrame(frame, true);
      return;
    }
    const port = event.ports?.[0];
    if (!port) {
      log('error', '拒绝插件握手：maker:ready 缺少 MessagePort。', frame);
      if (frame === modalFrame) {
        options.toast(
          '插件未在 maker:ready 中提供安全通信端口（MessagePort），已拒绝授权。',
          'info'
        );
      }
      return;
    }
    const providedLaunchToken = typeof data.launchToken === 'string' ? data.launchToken : '';
    if (!providedLaunchToken || providedLaunchToken !== frame.launchToken) {
      // A handshake missing or mismatching the host-issued per-document launchToken cannot prove it came
      // from the approved initial document (e.g., a navigated document sending the first ready before load fires).
      port.close();
      log('error', '拒绝插件握手：maker:ready 的启动凭证缺失或无效。', frame);
      if (frame === modalFrame && !providedLaunchToken && !frame.initialized) {
        options.toast(
          '插件未在 maker:ready 中回传初始会话凭证（launchToken），已拒绝授权。',
          'info'
        );
      }
      disposeFrame(frame, Boolean(providedLaunchToken || frame.initialized));
      return;
    }
    frame.port = port;
    cancelReadyTimeout(frame);
    frame.authorized = true;
    frame.iframe.style.visibility = '';
    showFrameFeedback(frame);
    frame.finishHandshake?.();
    frame.loaded = true;
    port.onmessage = (portEvent) => handleAuthorizedMessage(frame, portEvent.data);
    if (typeof port.start === 'function') port.start();
    log('info', '插件握手成功，已连接画布数据。', frame);
    sendContext(frame, 'maker:init');
    lifecycle(frame);
    if (options.renderCoverOnly) viewport.dataset.stageCoverReady = 'true';
  });
  return {
    renderCover,
    disposeCover,
    renderInspector,
    openModal,
    closeModal,
    syncWindow,
    broadcast,
  };
}
