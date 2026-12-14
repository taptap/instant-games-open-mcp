import { apiBase, selectedIds, stageCoverId, state } from './editorState.js';
import type { SvgActiveView } from '../activeViews.js';

let viewId: string | undefined;
let last: SvgActiveView | undefined;
let lastSignature = '';
let consoleFrame: { frame: Element; host: HTMLElement; detached: boolean } | undefined;

function isPresented() {
  return (
    !document.hidden &&
    (!consoleFrame ||
      (!consoleFrame.detached &&
        !consoleFrame.frame.hasAttribute('hidden') &&
        !consoleFrame.host.hidden &&
        consoleFrame.frame.parentElement === consoleFrame.host))
  );
}

export function publishActiveCanvasView(force = false, leaving = false) {
  if (!viewId) return;
  const canvasId = state.doc?.id ?? last?.canvasId;
  if (!canvasId) return;
  const visible = Boolean(state.doc && isPresented() && !leaving);
  const focused = visible && document.hasFocus();
  const selectedNodeIds = visible
    ? (state.doc?.nodes ?? []).filter(({ id }) => selectedIds.has(id)).map(({ id }) => id)
    : [];
  const signature = JSON.stringify([canvasId, visible, focused, selectedNodeIds]);
  if (!force && signature === lastSignature) return;
  lastSignature = signature;
  last = {
    viewId,
    canvasId,
    sequence: (last?.sequence ?? 0) + 1,
    visible,
    focused,
    selectedNodeIds,
  };
  const body = JSON.stringify(last);
  const endpoint = apiBase + '/active-views';
  if (leaving && navigator.sendBeacon?.(endpoint, new Blob([body], { type: 'application/json' })))
    return;
  void fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    keepalive: true,
  }).catch(() => {
    if (lastSignature === signature) lastSignature = '';
  });
}

export function startActiveCanvasView() {
  if (viewId || stageCoverId || typeof window === 'undefined' || !window.crypto?.randomUUID) return;
  viewId = window.crypto.randomUUID();
  const publish = () => publishActiveCanvasView(true);
  const frame = window.frameElement;
  const host = frame?.parentElement;
  if (frame && host?.id === 'svg-editor-view') {
    const mounted = { frame, host, detached: false };
    consoleFrame = mounted;
    const observer = new MutationObserver(publish);
    observer.observe(host, { attributes: true, attributeFilter: ['hidden'] });
    observer.observe(frame, { attributes: true, attributeFilter: ['hidden'] });
    document.addEventListener('maker-svg-editor-detach', () => {
      mounted.detached = true;
      observer.disconnect();
      publishActiveCanvasView(true, true);
    });
  }
  document.addEventListener('visibilitychange', publish);
  window.addEventListener('focus', publish);
  window.addEventListener('blur', publish);
  window.addEventListener('pageshow', publish);
  window.addEventListener('pagehide', () => publishActiveCanvasView(true, true));
  window.setInterval(() => {
    if (state.doc && isPresented()) publish();
  }, 4000);
}
