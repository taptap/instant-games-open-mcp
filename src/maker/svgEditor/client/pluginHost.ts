import type { SvgArtboardNode, SvgCanvasDocument, SvgSandboxItem } from '../model.js';
import { MAKER_SVG_PLUGIN_PROTOCOL, type SvgCanvasPluginManifest } from '../pluginProtocol.js';
import { normalizeBoundNodeId, normalizeCustomStageUrl, type SvgSandboxSpec } from '../sandbox.js';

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
  canvas: HTMLElement;
  apiBase: string;
  getDocument: () => SvgCanvasDocument | null;
  rawSvgUrl: (canvasId: string, node: SvgArtboardNode) => string;
  listPlugins: (canvasId: string) => Promise<SvgCanvasPluginManifest[]>;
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
  loaded: boolean;
  initialized: boolean;
  authorized: boolean;
  revoked: boolean;
  bridgeAllowed: boolean;
  launchToken: string;
  port?: MessagePort;
  token: symbol;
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

export function createPluginHost(options: HostOptions) {
  const { canvas, getDocument, apiBase, rawSvgUrl } = options;
  const backdrop = canvas.querySelector<HTMLElement>('#stage-modal-backdrop')!;
  const windowEl = canvas.querySelector<HTMLElement>('#stage-modal')!;
  const heading = canvas.querySelector<HTMLElement>('#stage-modal-title')!;
  const viewport = canvas.querySelector<HTMLElement>('#stage-modal-web')!;
  const config = canvas.querySelector<HTMLElement>('#stage-modal-inspector')!;
  const dock = canvas.querySelector<HTMLElement>('#stage-minimized-dock')!;
  const dockTitle = canvas.querySelector<HTMLElement>('#stage-minimized-title')!;
  const covers = new Map<string, HostedFrame>();
  let modalFrame: HostedFrame | undefined;
  let modalId: string | undefined;
  let restoreFocus: HTMLElement | undefined;
  let revision: number | undefined;

  function findStage(id?: string) {
    return getDocument()?.items?.find(
      (item): item is SvgSandboxItem => item.type === 'sandbox' && item.id === id
    );
  }

  function urlFor(stage: SvgSandboxItem, mode: HostedFrame['mode']) {
    return resolveIframeSource(apiBase, getDocument()!.id, stage, mode, location.href);
  }

  function disposeFrame(frame: HostedFrame | undefined, showNavigationNotice = false) {
    if (!frame) return;
    frame.revoked = true;
    frame.loaded = false;
    frame.authorized = false;
    frame.token = Symbol('stage-frame-revoked');
    if (frame.port) {
      frame.port.onmessage = null;
      frame.port.close();
      frame.port = undefined;
    }
    if (covers.get(frame.stageId) === frame) {
      covers.delete(frame.stageId);
    }
    if (modalFrame === frame) {
      modalFrame = undefined;
      if (showNavigationNotice) {
        const notice = document.createElement('span');
        notice.className = 'stage-cover-empty';
        notice.textContent = '插件页面已发生跳转，为保护画布数据已自动断开连接';
        viewport.replaceChildren(notice);
      }
    } else {
      frame.iframe.remove();
    }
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
      frame.mode === 'modal'
        ? !backdrop.hidden && stage?.spec.autoPlay !== false
        : modalId !== frame.stageId && stage?.spec.autoPlay === true;
    post(frame, { type: 'maker:lifecycle', active, mode: frame.mode });
  }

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

  function makeFrame(stage: SvgSandboxItem, url: string, mode: HostedFrame['mode']): HostedFrame {
    const iframe = document.createElement('iframe');
    // Only host-served installed plugin packages (non-redirecting static console routes) are eligible
    // for canvas bridge authorization. External custom-url pages may HTTP-redirect and inherit fragments
    // per RFC 9110 §10.2.2, so they remain isolated preview-only iframes with no launchToken or bridge.
    const bridgeAllowed = stage.spec.sceneType === 'plugin-iframe' && Boolean(stage.spec.pluginId);
    const launchToken = bridgeAllowed ? createLaunchToken() : '';
    const frame: HostedFrame = {
      iframe,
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
    iframe.setAttribute('sandbox', 'allow-scripts');
    iframe.referrerPolicy = 'no-referrer';
    if (mode === 'cover') {
      iframe.loading = 'lazy';
      iframe.tabIndex = -1;
      iframe.setAttribute('inert', '');
      iframe.className = 'stage-cover-live';
    }
    iframe.addEventListener('load', () => {
      if (frame.initialized) {
        // Any secondary navigation inside the sandboxed iframe invalidates the document session immediately.
        disposeFrame(frame, true);
        return;
      }
      frame.initialized = true;
      frame.loaded = true;
    });
    iframe.src = bridgeAllowed ? appendLaunchTokenToUrl(url, launchToken) : url;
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
    const url = stage.spec.autoPlay === true ? urlFor(stage, 'cover') : undefined;
    const pluginId = stage.spec.sceneType === 'plugin-iframe' ? stage.spec.pluginId : undefined;
    let prior = covers.get(stage.id);
    if (prior && (prior.url !== url || !box.contains(prior.iframe))) {
      disposeFrame(prior);
      prior = undefined;
    }
    if (url) {
      if (!prior) {
        prior = makeFrame(stage, url, 'cover');
        covers.set(stage.id, prior);
        box.replaceChildren(prior.iframe);
      }
      fitFrame(prior, stage.spec);
      return;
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
      cover.append(
        symbol,
        subtitle,
        button('打开验收台', () => openModal(stage.id))
      );
      box.replaceChildren(cover);
    }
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
    for (const [id, frame] of covers) {
      if (!findStage(id) || !frame.iframe.isConnected || frame.canvasId !== getDocument()?.id) {
        disposeFrame(frame);
      }
    }
    if (!modalId) return;
    const stage = findStage(modalId);
    if (!stage) return closeModal(false);
    heading.textContent = dockTitle.textContent = stage.spec.title || 'iframe 验收台';
    viewport.dataset.background = stage.spec.background || 'studio-dark';
    const url = urlFor(stage, 'modal');
    if (modalFrame?.url === url && modalFrame) {
      fitFrame(modalFrame, stage.spec);
      return;
    }
    if (modalFrame) disposeFrame(modalFrame);
    modalFrame = url ? makeFrame(stage, url, 'modal') : undefined;
    if (modalFrame) {
      viewport.replaceChildren(modalFrame.iframe);
    } else {
      const empty = document.createElement('span');
      empty.className = 'stage-cover-empty';
      empty.textContent = '设置一个已安装插件或页面地址以开始验收';
      viewport.replaceChildren(empty);
    }
  }

  function broadcast() {
    syncWindow();
    for (const frame of [...covers.values(), ...(modalFrame ? [modalFrame] : [])]) {
      if (!frame.authorized || frame.revoked) continue;
      sendContext(frame, 'maker:canvas-updated');
      lifecycle(frame);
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
      config.hidden = true;
      canvas.querySelector('#stage-modal-info-btn')?.setAttribute('aria-pressed', 'false');
      syncWindow();
      const cover = covers.get(id);
      if (cover) lifecycle(cover);
    }
    restore();
  }

  function closeModal(focus = true) {
    const cover = modalId ? covers.get(modalId) : undefined;
    modalId = undefined;
    backdrop.hidden = dock.hidden = true;
    disposeFrame(modalFrame);
    viewport.replaceChildren();
    config.hidden = true;
    if (cover) lifecycle(cover);
    if (focus) restoreFocus?.focus({ preventScroll: true });
    restoreFocus = undefined;
  }

  function minimize() {
    if (!modalId) return;
    backdrop.hidden = true;
    dock.hidden = false;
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
  canvas.querySelector('#stage-modal-refresh-btn')?.addEventListener('click', () => {
    disposeFrame(modalFrame);
    syncWindow();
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
    for (const frame of [...covers.values(), ...(modalFrame ? [modalFrame] : [])]) {
      post(frame, {
        type: 'maker:theme-changed',
        theme: document.documentElement.dataset.theme === 'light' ? 'light' : 'dark',
      });
    }
  });
  document.addEventListener('securitypolicyviolation', (event) => {
    if (event.effectiveDirective !== 'frame-src' || !modalFrame || backdrop.hidden) return;
    const stage = findStage(modalFrame.stageId);
    if (stage?.spec.sceneType !== 'custom-url') return;
    const source = new URL(modalFrame.url);
    if (event.blockedURI !== source.href && event.blockedURI !== source.origin) return;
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
      if (!node) send({ ok: false, error: '未找到已绑定的 SVG 画板' });
      else {
        const expectedCanvasId = doc.id;
        void fetch(rawSvgUrl(doc.id, node))
          .then(async (response) => {
            if (!response.ok) throw new Error('读取 SVG 失败');
            const svg = await response.text();
            const isFrameActive =
              [modalFrame, ...covers.values()].some(
                (candidate) =>
                  candidate === frame &&
                  !candidate.revoked &&
                  candidate.authorized &&
                  candidate.token === expectedToken &&
                  candidate.port === expectedPort
              ) && frame.iframe.isConnected;
            const latestDoc = getDocument();
            const latestStage = findStage(frame.stageId);
            if (
              !isFrameActive ||
              !latestDoc ||
              latestDoc.id !== expectedCanvasId ||
              !latestStage ||
              !isStageNodeAllowed(latestStage.spec.boundNodeIds, normalizedNodeId)
            ) {
              send({ ok: false, error: '画板绑定权限已变更' });
              return;
            }
            send({ ok: true, svg });
          })
          .catch(() => send({ ok: false, error: '读取 SVG 失败' }));
      }
    } else if (data.type === 'maker:save-spec' && frame === modalFrame && !backdrop.hidden) {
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
    const frame = [modalFrame, ...covers.values()].find(
      (candidate) =>
        candidate &&
        !candidate.revoked &&
        candidate.iframe.isConnected &&
        candidate.iframe.contentWindow === event.source
    );
    if (!frame || (data.stageId && data.stageId !== frame.stageId)) return;
    const doc = getDocument();
    const stage = findStage(frame.stageId);
    if (!doc || doc.id !== frame.canvasId || !stage) return;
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
    frame.authorized = true;
    frame.loaded = true;
    port.onmessage = (portEvent) => handleAuthorizedMessage(frame, portEvent.data);
    if (typeof port.start === 'function') port.start();
    sendContext(frame, 'maker:init');
    lifecycle(frame);
  });
  return { renderCover, renderInspector, openModal, closeModal, syncWindow, broadcast };
}
