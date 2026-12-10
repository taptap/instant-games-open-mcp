import type { SvgArtboardNode } from '../model.js';
import { inlineCache, state } from './editorState.js';
import { showToast } from './api.js';

const sessionsPath = '/api/urhox-wasm/sessions';
let closeActiveWasmModal: (() => void) | undefined;

async function deleteWasmSession(sessionId: string) {
  await fetch(sessionsPath + '/' + encodeURIComponent(sessionId), { method: 'DELETE' }).catch(
    () => {}
  );
}

async function createBoardWasmSession(node: SvgArtboardNode, effectId: string) {
  const svg = inlineCache.get(node.id)?.svg;
  if (!svg) throw new Error('画板 SVG 尚未加载，请稍候重试。');
  const res = await fetch(sessionsPath, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      mode: 'svg-board',
      title: node.title || 'UrhoX 粒子预览',
      svg,
      spec: node.spec,
      defaultEffectId: effectId,
      cameraMode: '2d',
      orbitMotion: false,
    }),
  });
  const data = (await res.json()) as {
    ok?: boolean;
    error?: string;
    sessionId?: string;
    playerUrl?: string;
    embedPlayerUrl?: string;
  };
  if (!res.ok || !data.ok || !data.sessionId || !data.embedPlayerUrl || !data.playerUrl) {
    throw new Error(data.error || `创建 UrhoX WASM 会话失败（HTTP ${res.status}）`);
  }
  return {
    sessionId: data.sessionId,
    playerUrl: data.playerUrl,
    embedPlayerUrl: data.embedPlayerUrl,
  };
}

function openUrhoXWasmPreviewModal(node: SvgArtboardNode, effectId: string) {
  closeActiveWasmModal?.();
  const backdrop = document.createElement('div');
  backdrop.className = 'wasm-preview-backdrop';
  let generation = 0;
  let currentSession: Awaited<ReturnType<typeof createBoardWasmSession>> | undefined;
  let pendingRelease: Promise<void> | undefined;
  let detached = false;
  const release = () => {
    const session = currentSession;
    currentSession = undefined;
    if (session && !detached) {
      pendingRelease = deleteWasmSession(session.sessionId).finally(() => {
        pendingRelease = undefined;
      });
    }
    return pendingRelease;
  };
  const close = () => {
    if (closeActiveWasmModal !== close) return;
    closeActiveWasmModal = undefined;
    backdrop.remove();
    void release();
  };

  const dialog = document.createElement('div');
  dialog.className = 'wasm-preview-modal';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-label', `${node.title} · 官方 UrhoX WASM 预览`);

  const header = document.createElement('div');
  header.className = 'wasm-preview-header';
  const titleEl = document.createElement('span');
  titleEl.className = 'wasm-preview-title';
  titleEl.textContent = `${node.title} · 官方 UrhoX WASM 实时引擎`;

  const actions = document.createElement('div');
  actions.className = 'wasm-preview-actions';

  const rebuildBtn = document.createElement('button');
  rebuildBtn.type = 'button';
  rebuildBtn.className = 'mk-btn';
  rebuildBtn.textContent = '热打包刷新';

  const openTabBtn = document.createElement('button');
  openTabBtn.type = 'button';
  openTabBtn.className = 'mk-btn';
  openTabBtn.textContent = '新标签全速打开';
  openTabBtn.disabled = true;

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'mk-btn';
  closeBtn.textContent = '关闭';
  closeBtn.addEventListener('click', close);

  actions.append(rebuildBtn, openTabBtn, closeBtn);
  header.append(titleEl, actions);

  const body = document.createElement('div');
  body.className = 'wasm-preview-body';

  const status = document.createElement('div');
  status.className = 'wasm-preview-loading';
  status.textContent = '正在热拼虚拟资源包并拉起官方 UrhoX WASM 引擎…';
  body.append(status);

  dialog.append(header, body);
  backdrop.append(dialog);
  backdrop.addEventListener('click', (ev) => {
    if (ev.target === backdrop) close();
  });
  document.body.append(backdrop);
  closeActiveWasmModal = close;

  openTabBtn.addEventListener('click', () => {
    if (!currentSession) return;
    window.open(currentSession.playerUrl, '_blank', 'noopener');
    detached = true;
  });

  const launch = async () => {
    const token = ++generation;
    const isCurrent = () => closeActiveWasmModal === close && token === generation;
    openTabBtn.disabled = true;
    body.replaceChildren(status);
    status.textContent = '正在热拼虚拟资源包并拉起官方 UrhoX WASM 引擎…';
    try {
      await release();
      if (!isCurrent()) return;
      const liveNode = state.doc?.nodes.find((entry) => entry.id === node.id) ?? node;
      const session = await createBoardWasmSession(liveNode, effectId);
      if (!isCurrent()) {
        await deleteWasmSession(session.sessionId);
        return;
      }
      currentSession = session;
      detached = false;
      openTabBtn.disabled = false;
      const iframe = document.createElement('iframe');
      iframe.className = 'wasm-preview-iframe';
      iframe.allow = 'cross-origin-isolated';
      iframe.src = session.embedPlayerUrl;
      iframe.title = `${liveNode.title} UrhoX WASM`;
      body.replaceChildren(iframe);
    } catch (error) {
      if (!isCurrent()) return;
      status.textContent = error instanceof Error ? error.message : String(error);
      showToast(status.textContent, 'error');
    }
  };

  rebuildBtn.addEventListener('click', () => {
    void launch();
  });
  void launch();
}

export function renderParticleInspectorSection(
  container: HTMLElement,
  node: SvgArtboardNode,
  onOpenDeliverParticle?: () => void
): void {
  const spec = node.spec?.particle;
  const effectId = spec?.defaultEffectId ?? spec?.effects[0]?.id;
  if (!effectId) return;

  const section = document.createElement('div');
  section.className = 'img-insp-section particle-insp-section';

  const preview = document.createElement('button');
  preview.type = 'button';
  preview.className = 'mk-btn';
  preview.textContent = 'UrhoX WASM 粒子预览';
  preview.addEventListener('click', () => openUrhoXWasmPreviewModal(node, effectId));
  section.append(preview);

  if (onOpenDeliverParticle) {
    const deliver = document.createElement('button');
    deliver.type = 'button';
    deliver.className = 'mk-btn primary';
    deliver.textContent = '交付 UrhoX 粒子包 (.effect)';
    deliver.addEventListener('click', onOpenDeliverParticle);
    section.append(deliver);
  }
  container.append(section);
}
