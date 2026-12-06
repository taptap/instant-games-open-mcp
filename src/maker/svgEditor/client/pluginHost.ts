import type { SvgArtboardNode, SvgCanvasDocument, SvgSandboxItem } from '../model.js';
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
import { MAKER_SVG_PLUGIN_PROTOCOL, type SvgCanvasPluginManifest } from '../pluginProtocol.js';
import { normalizeBoundNodeId, normalizeCustomStageUrl, type SvgSandboxSpec } from '../sandbox.js';
import { downloadCanvasDiagnostics } from './diagnosticExport.js';
import { createCardFeedback, type CardFeedback, type CardFeedbackState } from './cardFeedback.js';
import { decodeCardImage } from './imageCard.js';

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
  canvas: HTMLElement;
  apiBase: string;
  getDocument: () => SvgCanvasDocument | null;
  rawSvgUrl: (canvasId: string, node: SvgArtboardNode) => string;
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
  loaded: boolean;
  initialized: boolean;
  authorized: boolean;
  revoked: boolean;
  bridgeAllowed: boolean;
  launchToken: string;
  port?: MessagePort;
  token: symbol;
  readyTimeout?: number;
  diagnosticWindow?: { started: number; count: number };
  performanceActive?: boolean;
  lastPerformanceSample?: number;
  finishPageLoad?: EndPerformanceSpan;
  finishHandshake?: EndPerformanceSpan;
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
  base: string
) {
  const { spec } = stage;
  if (spec.sceneType === 'plugin-iframe' && spec.pluginId) {
    const entry = (spec.pluginEntry || 'index.html')
      .replace(/^\/+/, '')
      .split('/')
      .map(encodeURIComponent);
    return new URL(
      `${apiBase}/canvases/${encodeURIComponent(canvasId)}/plugins/${encodeURIComponent(spec.pluginId)}/${entry.join('/')}?stageId=${encodeURIComponent(stage.id)}&mode=${mode}`,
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
    return resolveIframeSource(apiBase, getDocument()!.id, stage, mode, location.href);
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
    const frame = makeFrame(stage, url, 'cover', box);
    inlineFrame = frame;
    box.append(frame.iframe);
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

  function lifecycle(frame: HostedFrame) {
    const stage = findStage(frame.stageId);
    const active =
      !document.hidden &&
      (frame === inlineFrame ||
        (!backdrop.hidden && (options.renderCoverOnly || stage?.spec.autoPlay !== false)));
    post(frame, { type: 'maker:lifecycle', active, mode: frame.mode });
    syncFramePerformance(frame);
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
    const bound = stage.spec.boundNodeIds;
    const artboards = doc.nodes
      .filter((node) => isStageNodeAllowed(bound, node.id))
      .map((node) => ({
        id: node.id,
        title: node.title,
        role: node.capabilities?.kind || 'generic',
        width: node.width,
        height: node.height,
        svgUrl: rawSvgUrl(doc.id, node),
        controls: node.spec?.controls || [],
      }));
    post(frame, {
      type,
      canvasId: doc.id,
      artboards,
      spec: stage.spec,
      mode: frame.mode,
      theme: document.documentElement.dataset.theme === 'light' ? 'light' : 'dark',
    });
  }

  function fitFrame(frame: HostedFrame, spec: SvgSandboxSpec) {
    const zoom = spec.stageZoom ?? 1;
    frame.iframe.style.width = `${100 / zoom}%`;
    frame.iframe.style.height = `${100 / zoom}%`;
    frame.iframe.style.transform = `scale(${zoom})`;
  }

  function makeFrame(
    stage: SvgSandboxItem,
    url: string,
    mode: HostedFrame['mode'] = 'modal',
    cover?: HTMLElement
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
            const response = await fetch(frame.url, {
              redirect: 'error',
              cache: 'no-store',
              signal: AbortSignal.timeout(2500),
            });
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
    let title = card.querySelector<HTMLElement>('.stage-card-title');
    if (!title) {
      title = document.createElement('span');
      title.className = 'stage-card-title';
      card.append(title);
      box.addEventListener('dblclick', () => openModal(stage.id));
    }
    title.textContent = stage.spec.title || '项目验收台';
    box.className = 'item-box item-iframe-stage';
    box.style.opacity = '1';
    box.style.transform = '';
    box.dataset.background = stage.spec.background || 'studio-dark';
    const canvasId = getDocument()!.id;
    const pluginId = stage.spec.sceneType === 'plugin-iframe' ? stage.spec.pluginId : undefined;
    const inlineUrl = urlFor(stage, 'cover');
    if (inlineFrame?.stageId === stage.id && inlineFrame.url !== inlineUrl)
      disposeFrame(inlineFrame);
    if (inlineFrame?.stageId === stage.id) fitFrame(inlineFrame, stage.spec);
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

  function syncWindow() {
    if (!modalId) return;
    const stage = findStage(modalId);
    if (!stage) return closeModal(false);
    heading.textContent = dockTitle.textContent = stage.spec.title || 'iframe 验收台';
    viewport.dataset.background = stage.spec.background || 'studio-dark';
    const url = urlFor(stage, 'modal');
    if (url && modalFailureUrl === url) return;
    modalFailureUrl = undefined;
    if (modalFrame?.url === url && modalFrame) {
      fitFrame(modalFrame, stage.spec);
      return;
    }
    if (modalFrame) disposeFrame(modalFrame);
    modalFrame = url ? makeFrame(stage, url) : undefined;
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

  function broadcast() {
    syncWindow();
    if (inlineFrame?.authorized && !inlineFrame.revoked) {
      sendContext(inlineFrame, 'maker:canvas-updated');
      lifecycle(inlineFrame);
    }
    if (modalFrame?.authorized && !modalFrame.revoked) {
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
      change: (value: T) => void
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
      section.append(field);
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
      ['stageZoom', '画面缩放', 0.5, 4],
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
    for (const node of doc.nodes) {
      const field = document.createElement('label');
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = isStageNodeAllowed(spec.boundNodeIds, node.id);
      check.addEventListener('change', () => {
        const current = findStage(stage.id);
        if (!current) return;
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
    if (data.type === 'maker:request-svg' && typeof data.nodeId === 'string') {
      const { requestId, nodeId } = data;
      const normalizedNodeId = normalizeBoundNodeId(nodeId);
      const bound = stage.spec.boundNodeIds;
      const node = doc.nodes.find(
        (item) =>
          normalizeBoundNodeId(item.id) === normalizedNodeId &&
          isStageNodeAllowed(bound, normalizedNodeId)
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
        void fetch(rawSvgUrl(doc.id, node))
          .then(async (response) => {
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const svg = await response.text();
            const isFrameActive =
              (modalFrame === frame || inlineFrame === frame) &&
              !frame.revoked &&
              frame.authorized &&
              frame.token === expectedToken &&
              frame.port === expectedPort &&
              frame.iframe.isConnected;
            const latestDoc = getDocument();
            const latestStage = findStage(frame.stageId);
            if (
              !isFrameActive ||
              !latestDoc ||
              latestDoc.id !== expectedCanvasId ||
              !latestStage ||
              !isStageNodeAllowed(latestStage.spec.boundNodeIds, normalizedNodeId)
            ) {
              finish?.('cancelled');
              send({ ok: false, error: '画板绑定权限已变更' });
              return;
            }
            send({ ok: true, svg });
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
      if (patch && typeof patch === 'object' && !Array.isArray(patch)) {
        stage.spec.pluginState = { ...stage.spec.pluginState, ...patch };
        options.update(stage);
        broadcast();
      }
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
