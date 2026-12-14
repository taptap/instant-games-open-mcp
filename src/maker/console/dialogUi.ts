/**
 * Unified console modal / alert / confirm / confirm-cancel component.
 * Reuses the accessible `<dialog id="confirm">` shell so every confirmation,
 * notice, and "don't ask again" prompt shares consistent layout, focus,
 * keyboard handling, and light/dark theme styling.
 */
export const consoleDialogScript = String.raw`
function consoleDialogOpen() {
  if (['confirm','qrcode-confirm','selection-dialog','qrcode-result','git-pull-conflict'].some(id => $(id)?.open)) {
    return true;
  }
  return Boolean(document.querySelector?.('dialog[open]'));
}
function consoleStorageGet(key) {
  if (!key) return null;
  try { return localStorage.getItem(key); } catch (_) { return null; }
}
function consoleStorageSet(key, value) {
  if (!key) return;
  try { localStorage.setItem(key, value); } catch (_) {}
}
/**
 * Unified modal dialog supporting:
 * - mode: 'confirm' (cancel + confirm) | 'alert' (confirm only)
 * - tone: 'primary' | 'danger'
 * - title, message, content (Node | Node[]), confirmText, cancelText
 * - dontAskAgain: { label?: string, storageKey?: string }
 * - allowNested: allow opening on top of another modal (e.g., confirm inside settings modal)
 * Returns Promise<{ confirmed: boolean, dontAskAgain: boolean, skipped?: boolean }>.
 */
function openConsoleDialog(options = {}) {
  const {
    mode = 'confirm',
    title = '请确认',
    message = '',
    content = null,
    confirmText = mode === 'alert' ? '知道了' : '确认',
    cancelText = '取消',
    tone = 'primary',
    dontAskAgain = null,
    allowNested = false,
    onAccept = null,
  } = options;
  const storageKey = typeof dontAskAgain === 'object' && dontAskAgain ? dontAskAgain.storageKey : '';
  if (storageKey && consoleStorageGet(storageKey) === '1') {
    if (typeof onAccept === 'function') void onAccept({ dontAskAgain: true, skipped: true });
    return Promise.resolve({ confirmed: true, dontAskAgain: true, skipped: true });
  }
  const dialog = $('confirm');
  if (!dialog) return Promise.resolve({ confirmed: false, dontAskAgain: false });
  if (dialog.open || (!allowNested && consoleDialogOpen())) {
    return Promise.resolve({ confirmed: false, dontAskAgain: false });
  }
  const titleEl = $('confirm-title');
  const messageEl = $('confirm-message');
  const extraEl = $('confirm-extra');
  const cancelBtn = $('confirm-cancel');
  const acceptBtn = $('confirm-accept');
  const dontAskWrap = $('confirm-dont-ask-wrap');
  const dontAskInput = $('confirm-dont-ask');
  const dontAskLabel = $('confirm-dont-ask-label');

  if (titleEl) titleEl.textContent = title;
  if (messageEl) {
    messageEl.textContent = message;
    messageEl.hidden = !message;
  }
  if (extraEl) {
    const items = Array.isArray(content) ? content.filter(Boolean) : content ? [content] : [];
    extraEl.replaceChildren?.(...items);
    extraEl.hidden = items.length === 0;
  }
  if (cancelBtn) {
    cancelBtn.textContent = cancelText;
    cancelBtn.hidden = mode === 'alert';
  }
  if (acceptBtn) {
    acceptBtn.textContent = confirmText;
    acceptBtn.className = tone === 'danger' ? 'danger' : 'primary';
  }
  if (dontAskWrap && dontAskInput) {
    const showDontAsk = Boolean(dontAskAgain) && mode !== 'alert';
    dontAskWrap.hidden = !showDontAsk;
    dontAskInput.checked = false;
    if (dontAskLabel) {
      dontAskLabel.textContent =
        (typeof dontAskAgain === 'object' && dontAskAgain?.label) || '不再提示';
    }
  }

  return new Promise(resolve => {
    dialog.returnValue = 'cancel';
    const onClose = () => {
      const confirmed = dialog.returnValue === 'accept';
      const checked = Boolean(dontAskAgain && dontAskInput?.checked);
      if (confirmed && checked && storageKey) {
        consoleStorageSet(storageKey, '1');
      }
      if (extraEl) {
        extraEl.replaceChildren?.();
        extraEl.hidden = true;
      }
      if (dontAskWrap) dontAskWrap.hidden = true;
      if (dontAskInput) dontAskInput.checked = false;
      resolve({ confirmed, dontAskAgain: checked });
      const accepted =
        confirmed && typeof onAccept === 'function' ? onAccept({ dontAskAgain: checked }) : undefined;
      if (typeof onConsoleDialogClosed === 'function') {
        setTimeout(() => {
          onConsoleDialogClosed();
        }, 0);
      }
      return accepted;
    };
    if (typeof dialog.addEventListener === 'function') {
      dialog.addEventListener('close', onClose, { once: true });
      dialog.showModal();
    } else {
      dialog.showModal();
      resolve({ confirmed: false, dontAskAgain: false });
    }
  });
}
async function consoleConfirm(options) {
  const result = await openConsoleDialog({ mode: 'confirm', ...(typeof options === 'string' ? { message: options } : options) });
  return result.confirmed;
}
async function consoleAlert(title, message, confirmText = '知道了') {
  await openConsoleDialog({ mode: 'alert', title, message, confirmText });
}
`;
