import { saveStatus, toast } from './editorDom.js';
import { apiBase, state } from './editorState.js';
import { createCardFeedback, type CardFeedback, type CardFeedbackState } from './cardFeedback.js';

export function showToast(message: string, tone: 'info' | 'error' = 'info') {
  toast.textContent = message;
  toast.dataset.tone = tone;
  toast.hidden = false;
  window.clearTimeout(state.toastTimer);
  state.toastTimer = window.setTimeout(
    () => {
      toast.hidden = true;
    },
    tone === 'error' ? 3800 : 2500
  );
}

const copyFeedbackTimers = new WeakMap<HTMLElement, number>();
const copyFeedbackOriginals = new WeakMap<HTMLElement, string>();

/** Subtle in-place confirmation on a trigger button instead of spawning a noisy popup card. */
export function flashButtonCopied(button: HTMLElement, doneLabel = '已复制') {
  const prevTimer = copyFeedbackTimers.get(button);
  if (prevTimer !== undefined) window.clearTimeout(prevTimer);
  const labelTarget = button.querySelector<HTMLElement>('span') ?? button;
  if (!copyFeedbackOriginals.has(button)) {
    copyFeedbackOriginals.set(button, labelTarget.textContent || '');
  }
  const origText = copyFeedbackOriginals.get(button) || '';
  button.dataset.copied = 'true';
  if (origText) labelTarget.textContent = `✓ ${doneLabel}`;
  copyFeedbackTimers.set(
    button,
    window.setTimeout(() => {
      copyFeedbackTimers.delete(button);
      delete button.dataset.copied;
      if (origText) labelTarget.textContent = origText;
      copyFeedbackOriginals.delete(button);
    }, 1350)
  );
}

const statusViews = new WeakMap<HTMLElement, CardFeedback>();
const statusTimers = new WeakMap<HTMLElement, number>();

export function setStatus(
  label: string,
  status: 'idle' | 'saving' | 'saved' | 'error' = 'idle',
  action?: CardFeedbackState['action'],
  channel: 'save' | 'sync' = 'save'
) {
  const surface =
    channel === 'save'
      ? saveStatus
      : saveStatus.parentElement?.querySelector<HTMLElement>('#sync-status');
  if (!surface) return;
  surface.dataset.state = status;
  surface.setAttribute('aria-label', label);
  surface.dataset.tooltip = label;
  const previous = statusTimers.get(surface);
  if (previous !== undefined) window.clearTimeout(previous);
  statusTimers.delete(surface);
  let feedback = statusViews.get(surface);
  if (!feedback) {
    feedback = createCardFeedback(surface);
    statusViews.set(surface, feedback);
  }
  const text = status === 'saved' && label.startsWith('已保存到 ') ? '已保存' : label;
  feedback.show(
    status === 'idle' && !action
      ? undefined
      : { label: text, ...(status === 'error' ? { tone: 'error' } : {}), action }
  );
  if (status === 'saving') {
    const view = feedback;
    statusTimers.set(
      surface,
      window.setTimeout(() => {
        statusTimers.delete(surface);
        view.show({ label, tone: 'active', action });
      }, 240)
    );
  } else if (status === 'saved') {
    const view = feedback;
    statusTimers.set(
      surface,
      window.setTimeout(() => {
        statusTimers.delete(surface);
        view.show();
      }, 2100)
    );
  }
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
