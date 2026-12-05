import {
  confirmBackdrop,
  confirmMessage,
  confirmOkBtn,
  confirmTitle,
  specDocBackdrop,
  specDocCode,
  specDocCopyBtn,
  specDocDesc,
  specDocPath,
  specDocReader,
  specDocTabs,
} from './editorDom.js';
import { state } from './editorState.js';
import { apiJson, showToast } from './api.js';

export function settleConfirm(confirmed: boolean) {
  confirmBackdrop.hidden = true;
  const resolve = state.pendingConfirmResolve;
  state.pendingConfirmResolve = null;
  if (resolve) resolve(confirmed);
}

export function askConfirm(opts: {
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
}): Promise<boolean> {
  if (state.pendingConfirmResolve) settleConfirm(false);
  confirmTitle.textContent = opts.title;
  confirmMessage.textContent = opts.message;
  confirmOkBtn.textContent = opts.confirmLabel || '确定';
  confirmOkBtn.className = opts.danger ? 'pill-btn danger' : 'pill-btn primary';
  confirmBackdrop.hidden = false;
  window.setTimeout(() => confirmOkBtn.focus(), 0);
  return new Promise<boolean>((resolve) => {
    state.pendingConfirmResolve = resolve;
  });
}

export interface SpecDocItem {
  id: string;
  fileName: string;
  label: string;
  description: string;
  content: unknown;
  tokens?: unknown[];
}

export function closeSpecDocModal() {
  specDocBackdrop.hidden = true;
}

export async function openSpecDocModal(preferredId?: string) {
  try {
    if (!state.cachedSpecDocs) {
      const res = await apiJson<{ docs: SpecDocItem[] }>('/guides');
      state.cachedSpecDocs = res.docs || [];
    }
    if (preferredId && state.cachedSpecDocs.some((d) => d.id === preferredId)) {
      state.activeSpecDocId = preferredId;
    }
    const renderModalBody = () => {
      if (!state.cachedSpecDocs || state.cachedSpecDocs.length === 0) return;
      specDocTabs.replaceChildren();
      for (const entry of state.cachedSpecDocs) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'doc-tab';
        b.setAttribute('aria-selected', String(state.activeSpecDocId === entry.id));
        b.textContent = entry.label;
        b.addEventListener('click', () => {
          state.activeSpecDocId = entry.id;
          renderModalBody();
        });
        specDocTabs.append(b);
      }
      const cur =
        state.cachedSpecDocs.find((d) => d.id === state.activeSpecDocId) || state.cachedSpecDocs[0];
      specDocDesc.textContent = cur.description;
      const isMd = typeof cur.content === 'string';
      specDocPath.textContent = isMd
        ? `AI 读取：taptap-maker svg guides --id ${cur.id} · GET /guides`
        : `规范文件名：assets/rigs/${cur.fileName}`;
      specDocCopyBtn.textContent = isMd ? '复制全文交给 AI' : '复制 JSON';
      specDocCode.value =
        typeof cur.content === 'string' ? cur.content : JSON.stringify(cur.content, null, 2);
      specDocCode.hidden = isMd && !!cur.tokens;
      specDocReader.hidden = !specDocCode.hidden;
      specDocReader.replaceChildren(...(cur.tokens ? [state.markdownNodes!(cur.tokens)] : []));
      specDocReader.scrollTop = 0;
    };
    renderModalBody();
    specDocBackdrop.hidden = false;
  } catch (error) {
    showToast((error as Error).message || '加载基座与规范文档失败。', 'error');
  }
}
