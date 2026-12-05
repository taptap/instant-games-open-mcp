import { saveStatus, toast } from './editorDom.js';
import { apiBase, state } from './editorState.js';

export function showToast(message: string, tone: 'info' | 'error' = 'info') {
  toast.textContent = message;
  toast.dataset.tone = tone;
  toast.hidden = false;
  window.clearTimeout(state.toastTimer);
  state.toastTimer = window.setTimeout(() => {
    toast.hidden = true;
  }, 3400);
}

export function setStatus(label: string, state: 'idle' | 'saving' | 'saved' | 'error' = 'idle') {
  saveStatus.dataset.state = state;
  saveStatus.setAttribute('aria-label', label);
  saveStatus.dataset.tooltip = label;
}

export async function apiJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(apiBase + path, init);
  const body = (await response.json().catch(() => ({}))) as {
    error?: string;
    code?: string;
  };
  if (!response.ok) {
    const error = new Error(body.error || '请求失败 (' + response.status + ')') as Error & {
      status?: number;
      code?: string;
    };
    error.status = response.status;
    error.code = body.code;
    throw error;
  }
  return body as T;
}
