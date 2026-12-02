import { CANVAS_MEDIA_LOADING_STYLES } from './mediaLoading.js';

/*
 * Last patch stage of the editor page.
 *
 * 1. The page's own edit functions call the shared document primitives in
 *    features/documentCommands.ts, so buttons, automation commands and hosts without a page
 *    (executeDocumentCommand) share one implementation.
 * 2. Optional host hooks for multi-user hosts (CanvasPageHost.onDocumentChange, history,
 *    nodeIdFor, onViewportChange, onSelectionChange, onBusyNodesChange, persistViewport and the
 *    editor handle's applyExternalDocument / worldToScreen / screenToWorld). Each hook is inert when the host
 *    does not provide it, so the local console page behaves exactly as before.
 *
 * Searches run against the fully patched page, so this stage must stay last.
 */

function replaceOnce(page: string, search: string, replacement: string): string {
  const first = page.indexOf(search);
  if (first < 0 || page.indexOf(search, first + search.length) >= 0)
    throw new Error('Canvas page hook patch is out of sync: ' + search.slice(0, 96));
  return page.slice(0, first) + replacement + page.slice(first + search.length);
}

/** Replaces [start, end) where both markers are unique; `end` itself stays. */
function replaceBetween(page: string, start: string, end: string, replacement: string): string {
  const from = page.indexOf(start);
  if (from < 0 || page.indexOf(start, from + start.length) >= 0)
    throw new Error('Canvas page hook patch is out of sync: ' + start.slice(0, 96));
  const to = page.indexOf(end, from);
  if (to < 0) throw new Error('Canvas page hook patch is out of sync: ' + end.slice(0, 96));
  return page.slice(0, from) + replacement + page.slice(to);
}

const NEW_ID = 'function () { return crypto.randomUUID(); }';

function applySharedPrimitivePatches(source: string): string {
  let page = source;
  page = replaceOnce(
    page,
    [
      '    const node = {',
      '      id: crypto.randomUUID(),',
      '      type: type,',
      '      x: point.x,',
      '      y: point.y,',
      "      width: type === 'note' ? 180 : 220,",
      "      height: type === 'note' ? 120 : 150,",
      "      title: type === 'image' ? '图片' : type === 'video' ? '视频输入' : '便签',",
      '    };',
      "    if (type === 'note') node.text = '便签';",
      '',
    ].join('\n'),
    '    const node = canvasNewNode(type, point, crypto.randomUUID());\n'
  );
  page = replaceBetween(
    page,
    '  function connect(fromId, toId, shouldRemember) {\n    if (groupQueue',
    '  function createLinkedSlot(',
    [
      '  function connectOptions(shouldRemember, allowEmptySource) {',
      '    return {',
      '      createId: ' + NEW_ID + ',',
      '      beforeChange: shouldRemember !== false ? remember : undefined,',
      '      allowEmptySource: Boolean(allowEmptySource),',
      "      videoEnabled: canvasFeatureEnabled(host, 'video'),",
      '      blocked: function (stage, ids) {',
      "        if (stage === 'pair') return groupQueue && (groupQueue.protects(ids[0]) || groupQueue.protects(ids[1])) ? '请先停止相关队列，再修改引用连线。' : undefined;",
      "        return (generationUi && (generationUi.isNodeBusy(ids[0]) || generationUi.hasUnsettledResult(ids[0]))) || (groupQueue && groupQueue.protects(ids[0])) ? '目标图片正在生成或有未确认的任务，请稍后再连线。' : undefined;",
      '      },',
      '    };',
      '  }',
      "  function connectDone(outcome) { if (outcome.error) { setError(outcome.error); return; } setError(''); if (outcome.changed) { markDirty(); render(); } }",
      '  function connect(fromId, toId, shouldRemember) { connectDone(canvasConnectNodes(documentState, fromId, toId, connectOptions(shouldRemember))); }',
      '',
    ].join('\n')
  );
  page = replaceBetween(
    page,
    '  function connectImages(from, to, shouldRemember, allowEmptySource) {',
    '  function createImageSlot(source) {',
    '  function connectImages(from, to, shouldRemember, allowEmptySource) { connectDone(canvasConnectImages(documentState, from, to, connectOptions(shouldRemember, allowEmptySource))); }\n'
  );
  page = replaceOnce(
    page,
    [
      '    dismissSpriteMirrors(documentState, Array.from(selected)); if (uiSplitController) uiSplitController.dismiss(Array.from(selected));',
      '    documentState = removeNodes(documentState, Array.from(selected));',
      '    if (documentState.templateFlow && documentState.templateFlow.stage === "complete") delete documentState.templateFlow;',
      '',
    ].join('\n'),
    [
      '    if (uiSplitController) uiSplitController.dismiss(Array.from(selected));',
      '    documentState = canvasDeleteNodes(documentState, Array.from(selected));',
      '',
    ].join('\n')
  );
  page = replaceOnce(
    page,
    '    if (documentState && documentState.nodes.some(function (node) { return selected.has(node.id) && ["model", "model-views"].includes(node.type); })) { setError("模型卡片依赖完整来源，请通过添加模板或另存模板创建独立流程。"); return; }',
    '    const duplicateRefusal = documentState && canvasDuplicateRefusal(documentState, Array.from(selected)); if (duplicateRefusal) { setError(duplicateRefusal); return; }'
  );
  page = replaceBetween(
    page,
    "    const copies = documentState.nodes.filter(function (node) { return selected.has(node.id) && node.type !== 'section'; }).map(function (node) {",
    '  async function exportCanvasPng() {',
    [
      '    const duplicated = canvasDuplicateNodes(documentState, Array.from(selected), { createId: ' +
        NEW_ID +
        ', beforeChange: remember });',
      '    if (duplicated.error) { setError(duplicated.error); return; }',
      '    selected.clear(); duplicated.copies.forEach(function (node) { selected.add(node.id); }); markDirty(); render();',
      '  }',
      '',
    ].join('\n')
  );
  page = replaceBetween(
    page,
    '  function unwireEdge(edge) {\n',
    '  wireUi = createCanvasWireUi({',
    '  function unwireEdge(edge) { canvasUnwireEdge(documentState, edge, canvasWeb); }\n'
  );
  page = replaceOnce(
    page,
    "    const named = (assetPath.split('/').pop().replace(/\\.[^.]+$/, '') || '图片').slice(0, 80);\n    const title = /^canvas-[a-f0-9-]{36}$/i.test(named) ? '图片' : named;\n",
    '    const title = canvasImageSlotTitle(assetPath);\n'
  );
  page = replaceBetween(
    page,
    '    // In place: id, position, width and connections stay; height follows the image ratio.\n',
    '    canvasLogs.add((replace ? "替换图片：" : "回填图片：")',
    '    canvasPlaceImage(slot, Object.assign({}, prepared, { assetVersion: versions && versions[prepared.assetPath] ? { path: prepared.assetPath, version: versions[prepared.assetPath] } : undefined }), replace, title);\n'
  );
  return page;
}

function applyHostHookPatches(source: string): string {
  let page = source;
  // Change notification, host history staging, external documents and coordinates.
  page = replaceOnce(
    page,
    "  function markDirty(options) {\n    setStatus('未保存');\n",
    [
      '  var hostSyncQueued = false; var hostSyncDeferred = false; var hostSyncedLayout = null;',
      '  var hostSyncedMetadata = 0;',
      '  var hostDocumentCommand = false;',
      '  var hostCardStateQueued = false;',
      '  var reportedSelection = null; var reportedBusy = null;',
      // persistViewport: false — the file's viewport, used for saves and unsaved checks.
      '  var reportedViewport = ""; var keptViewport = null;',
      // A pointer drag or resize reports once on release, not on every move.
      "  function hostGesture() { return Boolean(drag && (drag.kind === 'move' || drag.kind === 'resize')); }",
      '  function queueHostSync() {',
      '    if ((!host.onDocumentChange && !host.history) || hostSyncQueued) return;',
      '    hostSyncQueued = true;',
      '    Promise.resolve().then(function () { hostSyncQueued = false; flushHostSync(); });',
      '  }',
      '  function flushHostSync() {',
      '    if (!documentState || hostDocumentCommand) return;',
      '    if (hostGesture()) { hostSyncDeferred = true; return; }',
      '    hostSyncDeferred = false;',
      // With injected history, `past` only stages the before-state between two notifications.
      '    if (host.history && past.length) { const before = past[0]; past = []; future = []; host.history.record(before, structuredClone(documentState)); }',
      '    if (!host.onDocumentChange) return;',
      '    const key = layout(documentState);',
      // Layout omits decoded image metadata; report its debounced save independently.
      '    if (key === hostSyncedLayout && metadataSaveSeq === hostSyncedMetadata) return;',
      '    hostSyncedLayout = key; hostSyncedMetadata = metadataSaveSeq;',
      '    host.onDocumentChange(structuredClone(documentState));',
      '  }',
      '  function beginDocumentCommand(commit, action) {',
      '    if (host.history && (action === "undo" || action === "redo")) throw Object.assign(new Error("宿主管理撤销历史时不支持批次撤销或重做。"), { code: "INVALID_ARGS" });',
      '    flushHostSync();',
      '    const before = structuredClone(documentState);',
      '    const history = past.slice(), redo = future.slice(), selection = Array.from(selected);',
      '    const metadata = metadataSaveSeq;',
      '    hostDocumentCommand = true;',
      '    return function () {',
      '      try {',
      '        if (!documentState || documentState.id !== before.id) throw new Error("画布已切换，操作状态待确认。");',
      '        commit(before, structuredClone(documentState));',
      '        hostSyncedLayout = layout(documentState); hostSyncedMetadata = metadataSaveSeq;',
      '      } catch (error) {',
      '        if (documentState && documentState.id === before.id) {',
      '          documentState = before; past = history; future = redo; metadataSaveSeq = metadata;',
      '          selected.clear(); selection.forEach(function (id) { selected.add(id); });',
      '          render();',
      '        }',
      '        throw error;',
      '      } finally {',
      '        hostDocumentCommand = false;',
      '        flushHostSync();',
      '      }',
      '    };',
      '  }',
      '  function reportViewport() {',
      '    if (!host.onViewportChange || !documentState) return;',
      '    const view = documentState.viewport; const key = view.x + "," + view.y + "," + view.scale;',
      '    if (key === reportedViewport) return;',
      '    reportedViewport = key;',
      '    host.onViewportChange({ x: view.x, y: view.y, scale: view.scale });',
      '  }',
      '  function queueHostCardState() {',
      '    if ((!host.onSelectionChange && !host.onBusyNodesChange) || !documentState || hostCardStateQueued) return;',
      '    hostCardStateQueued = true;',
      '    Promise.resolve().then(function () { hostCardStateQueued = false; reportHostCardState(); });',
      '  }',
      '  function reportHostCardState() {',
      '    const current = documentState;',
      '    if (!current) return;',
      '    if (host.onSelectionChange) {',
      '      const ids = selected.size ? current.nodes.filter(function (node) { return selected.has(node.id); }).map(function (node) { return node.id; }).sort() : [];',
      '      const key = JSON.stringify([current.id, ids]);',
      '      if (key !== reportedSelection) { reportedSelection = key; host.onSelectionChange(ids); }',
      '    }',
      '    if (host.onBusyNodesChange) {',
      '      const ids = current.nodes.filter(function (node) { return nodeBlocked(node.id); }).map(function (node) { return node.id; }).sort();',
      '      const key = JSON.stringify([current.id, ids]);',
      '      if (key !== reportedBusy) { reportedBusy = key; host.onBusyNodesChange(ids); }',
      '    }',
      '  }',
      // Same display steps as undoEdit/redoEdit; the host's document keeps this page's revision and view.
      '  function showHostHistory(next) {',
      '    if (!next || !documentState) return;',
      '    next.revision = documentState.revision; next.viewport = Object.assign({}, documentState.viewport);',
      '    documentState = next; markDirty(); render(); void syncAllSprites(false);',
      '    return true;',
      '  }',
      '  function worldToScreen(point) {',
      '    const rect = board.getBoundingClientRect(); const view = documentState ? documentState.viewport : { x: 0, y: 0, scale: 1 };',
      '    return { x: rect.left + view.x + point.x * view.scale, y: rect.top + view.y + point.y * view.scale };',
      '  }',
      '  function screenToWorld(point) {',
      '    const rect = board.getBoundingClientRect(); const view = documentState ? documentState.viewport : { x: 0, y: 0, scale: 1 };',
      '    return { x: (point.x - rect.left - view.x) / view.scale, y: (point.y - rect.top - view.y) / view.scale };',
      '  }',
      '  function applyExternalDocument(next, options) {',
      '    if (hostDocumentCommand || !documentState || !next || next.id !== documentState.id || !Array.isArray(next.nodes) || !Array.isArray(next.edges)) return false;',
      '    flushHostSync();',
      '    const local = documentState; const wasClean = !dirty();',
      '    const incoming = structuredClone(next);',
      // The view is per person; a card being dragged or resized here keeps its local box.
      '    incoming.viewport = Object.assign({}, local.viewport);',
      '    const held = drag && drag.kind === "move" ? drag.positions.map(function (item) { return item.id; }) : drag && drag.kind === "resize" ? [drag.id] : [];',
      '    if (options && options.saved && keptViewport) keptViewport = Object.assign({}, next.viewport || keptViewport);',
      '    const incomingLayout = layout(incoming);',
      '    held.forEach(function (id) {',
      '      const mine = local.nodes.find(function (node) { return node.id === id; });',
      '      const theirs = incoming.nodes.find(function (node) { return node.id === id; });',
      '      if (mine && theirs) { theirs.x = mine.x; theirs.y = mine.y; theirs.width = mine.width; theirs.height = mine.height; }',
      '    });',
      '    documentState = incoming;',
      '    for (const node of documentState.nodes) if (node.assetPath && !media[node.assetPath]) enqueueCanvasMedia(node);',
      '    if (options && options.saved) savedKey = fileBaseline = incomingLayout;',
      '    else if (wasClean) savedKey = layout(documentState);',
      '    Array.from(selected).forEach(function (id) { if (!documentState.nodes.some(function (node) { return node.id === id; })) selected.delete(id); });',
      '    hostSyncedLayout = incomingLayout;',
      '    render();',
      '    return true;',
      '  }',
      '  function markDirty(options) {',
      '    queueHostSync();',
      "    setStatus('未保存');",
      '',
    ].join('\n')
  );
  page = replaceOnce(
    page,
    '  var viewportFrame = 0;\n',
    [
      '  board.addEventListener("pointerup", function () { if (hostSyncDeferred) queueHostSync(); });',
      '  board.addEventListener("pointercancel", function () { if (hostSyncDeferred) queueHostSync(); });',
      '  var viewportFrame = 0;',
      '',
    ].join('\n')
  );
  // Undo / redo: an injected history replaces the page's whole-document stacks.
  page = replaceOnce(
    page,
    '    const previous = past.pop();\n    if (!previous || !documentState) return;\n',
    '    if (host.history) return showHostHistory(documentState && host.history.undo(structuredClone(documentState)));\n    const previous = past.pop();\n    if (!previous || !documentState) return;\n'
  );
  page = replaceOnce(
    page,
    '    const next = future.shift();\n    if (!next || !documentState) return;\n',
    '    if (host.history) return showHostHistory(documentState && host.history.redo(structuredClone(documentState)));\n    const next = future.shift();\n    if (!next || !documentState) return;\n'
  );
  page = replaceOnce(
    page,
    '    documentState = previous;\n    markDirty();\n    render();\n    void syncAllSprites(false);\n  }\n',
    '    documentState = previous;\n    markDirty();\n    render();\n    void syncAllSprites(false);\n    return true;\n  }\n'
  );
  page = replaceOnce(
    page,
    '    documentState = next;\n    markDirty();\n    render();\n    void syncAllSprites(false);\n  }\n',
    '    documentState = next;\n    markDirty();\n    render();\n    void syncAllSprites(false);\n    return true;\n  }\n'
  );
  page = replaceOnce(
    page,
    'undo: function () { const count = past.length; undoEdit(); return past.length < count; }, redo: function () { const count = future.length; redoEdit(); return future.length < count; }',
    'undo: function () { return undoEdit() === true; }, redo: function () { return redoEdit() === true; }'
  );
  page = replaceOnce(
    page,
    '    savedKey = fileBaseline = restored.savedLayout;\n    past = [];\n    future = [];\n',
    [
      '    keptViewport = host.persistViewport === false ? Object.assign({}, loaded.viewport) : null;',
      '    savedKey = fileBaseline = restored.savedLayout;',
      '    past = [];',
      '    future = [];',
      '    hostSyncedLayout = null;',
      '    if (host.history && host.history.reset) host.history.reset(id);',
      '',
    ].join('\n')
  );
  page = replaceOnce(
    page,
    '      past = []; future = [];\n      const node = appendAnimation(',
    '      past = []; future = []; if (host.history && host.history.reset) host.history.reset(documentState.id);\n      const node = appendAnimation('
  );
  // Result cards: the host may derive the node id from the attempt id.
  page = replaceOnce(
    page,
    '    log: function (message, level, canvasId) { canvasLogs.add(message, level, canvasId); },\n    createId: function () { return crypto.randomUUID(); },\n',
    '    log: function (message, level, canvasId) { canvasLogs.add(message, level, canvasId); },\n    createId: function () { return crypto.randomUUID(); },\n    resultNodeId: host.nodeIdFor ? function (attemptId) { return host.nodeIdFor(attemptId); } : undefined,\n'
  );
  // Viewport reports (settled render and the Web pan/zoom frame).
  page = replaceOnce(
    page,
    '    viewportDrawn = { x: view.x, y: view.y, scale: view.scale };\n',
    '    viewportDrawn = { x: view.x, y: view.y, scale: view.scale };\n    reportViewport();\n'
  );
  page = replaceOnce(
    page,
    "    world.style.transform = 'translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.scale + ')';\n    if (viewportDrawn) {",
    "    world.style.transform = 'translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.scale + ')';\n    reportViewport();\n    if (viewportDrawn) {"
  );
  // persistViewport: false keeps the file's viewport in what is saved and compared.
  page = replaceOnce(
    page,
    '  function layout(value) {\n    return canvasEditorLayout(value);\n  }',
    "  function layout(value) {\n    return canvasEditorLayout(typeof keptViewport !== 'undefined' && keptViewport && value ? Object.assign({}, value, { viewport: keptViewport }) : value);\n  }"
  );
  page = replaceOnce(
    page,
    '    const snapshot = JSON.parse(JSON.stringify(documentState));\n    const submittedLayout = layout(snapshot);',
    "    const snapshot = JSON.parse(JSON.stringify(documentState));\n    if (typeof keptViewport !== 'undefined' && keptViewport) snapshot.viewport = Object.assign({}, keptViewport);\n    const submittedLayout = layout(snapshot);"
  );
  page = replaceOnce(
    page,
    'if (host.readOnly) { const saved = JSON.parse(savedKey); saved.viewport',
    'if (host.readOnly && host.persistViewport !== false) { const saved = JSON.parse(savedKey); saved.viewport'
  );
  page = replaceOnce(
    page,
    '  async function flush() {\n    canvasSaveSchedule.cancel();\n',
    '  async function flush() {\n    if (hostDocumentCommand) return false;\n    canvasSaveSchedule.cancel();\n'
  );
  page = replaceOnce(
    page,
    '  const editorHandle = {\n',
    '  const editorHandle = {\n    applyExternalDocument: applyExternalDocument, worldToScreen: worldToScreen, screenToWorld: screenToWorld, executeWithDocumentCommit: automation.execute,\n'
  );
  return page;
}

export function applyDocumentHookPatches(page: string): string {
  return applyMediaLoadingPatches(applyHostHookPatches(applySharedPrimitivePatches(page)));
}

/*
 * Opening a canvas draws it at once; images arrive afterwards.
 *
 * - Hosts with store.prepareMedia (Web): the page prepares each path itself, four at a time,
 *   cards visible on the board first (the order is recomputed at every pick, so panning or
 *   zooming moves newly visible cards forward). A card is "ready" when prepareMedia resolves;
 *   a rejection is a real read failure and shows the missing overlay.
 * - Hosts without it (local console): media URLs are set at once and the browser loads them;
 *   the loading look stays until the <img> load event, and only an error event means missing.
 * - Content versions are read with one store.mediaVersions call after the images, instead of
 *   one call per card before the first draw.
 * - Image cards without a thumbhash get one from the first decoded image; it is saved through
 *   the normal save (imageInfo is outside the content layout, so a pending-metadata counter
 *   makes that one save happen).
 */
function applyMediaLoadingPatches(source: string): string {
  let page = source;
  page = replaceOnce(
    page,
    '</head>',
    '<style>\n' + CANVAS_MEDIA_LOADING_STYLES + '\n</style>\n</head>'
  );
  page = replaceOnce(
    page,
    '  function mediaUrl(assetPath) {\n',
    [
      "  var CANVAS_BLANK_IMAGE = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';",
      '  var mediaLoadToken = null; var mediaQueue = []; var mediaQueueNodes = new Map(); var mediaActive = 0; var mediaVersionsPending = false;',
      '  var decodedMedia = new Set(); var thumbUrls = new Map(); var mediaRenderFrame = 0;',
      '  var metadataSaveSeq = 0; var metadataSavedSeq = 0; var mediaQueueHold = false; var canvasMediaInFlight = new Set();',
      '  function scheduleMediaRender() {',
      '    if (mediaRenderFrame) return;',
      '    mediaRenderFrame = requestAnimationFrame(function () { mediaRenderFrame = 0; render(true); });',
      '  }',
      // Every path a card shows: its own asset, and the item thumbnails of an image-assets card.
      '  function canvasCardMediaPaths(node) {',
      '    const paths = node.assetPath ? [node.assetPath] : [];',
      "    if (node.type === 'image-assets' && node.imageAssetsInfo && Array.isArray(node.imageAssetsInfo.items)) node.imageAssetsInfo.items.forEach(function (item) { if (item && item.assetPath && paths.indexOf(item.assetPath) < 0) paths.push(item.assetPath); });",
      '    return paths;',
      '  }',
      '  function enqueueCanvasMedia(node) { canvasCardMediaPaths(node).forEach(function (path) { enqueueCanvasMediaPath(path, node); }); }',
      '  function enqueueCanvasMediaPath(path, node) {',
      "    if (!store.prepareMedia || node.type === 'model') { if (path === node.assetPath && !media[path]) { missingMedia.delete(path); media[path] = mediaUrl(path); } return; }",
      '    if (media[path] && !missingMedia.has(path)) return;',
      '    const nodes = mediaQueueNodes.get(path);',
      '    if (nodes) { if (nodes.indexOf(node) < 0) nodes.push(node); return; }',
      '    if (canvasMediaInFlight.has(path)) return;',
      '    mediaQueueNodes.set(path, [node]); mediaQueue.push(path);',
      '    if (!mediaQueueHold) pumpCanvasMedia();',
      '  }',
      '  function canvasMediaWanted(path) { return Boolean(documentState) && documentState.nodes.some(function (node) { return canvasCardMediaPaths(node).indexOf(path) >= 0; }); }',
      // Nested thumbnails (image-assets items): URL when ready, undefined while queued, null when unreadable.
      '  function canvasNestedMedia(path, node) {',
      '    if (missingMedia.has(path)) return null;',
      '    if (media[path]) return media[path];',
      '    enqueueCanvasMediaPath(path, node);',
      '    return undefined;',
      '  }',
      '  function startCanvasMediaLoad(token) {',
      '    mediaLoadToken = token; mediaQueue = []; mediaQueueNodes = new Map();',
      '    mediaVersionsPending = Boolean(store.mediaVersions); metadataSavedSeq = metadataSaveSeq;',
      // Queue everything before the first pick so visible cards really go first.
      '    mediaQueueHold = true; try { if (documentState) documentState.nodes.forEach(function (node) { enqueueCanvasMedia(node); }); } finally { mediaQueueHold = false; }',
      '    pumpCanvasMedia();',
      '  }',
      '  function takeCanvasMedia() {',
      '    const current = documentState; let best = 0; let bestScore = Infinity;',
      '    if (current) {',
      '      const size = { width: board.clientWidth, height: board.clientHeight };',
      '      mediaQueue.forEach(function (path, index) {',
      '        let score = Infinity;',
      '        (mediaQueueNodes.get(path) || []).forEach(function (node) { score = Math.min(score, canvasMediaPriority(node, current.viewport, size)); });',
      '        if (score < bestScore) { bestScore = score; best = index; }',
      '      });',
      '    }',
      '    const path = mediaQueue.splice(best, 1)[0];',
      '    mediaQueueNodes.delete(path);',
      '    return path;',
      '  }',
      '  function pumpCanvasMedia() {',
      '    const token = mediaLoadToken;',
      '    while (mediaActive < 4 && mediaQueue.length) {',
      '      const path = takeCanvasMedia();',
      '      mediaActive++; canvasMediaInFlight.add(path);',
      '      Promise.resolve().then(function () { return store.prepareMedia(path); }).then(function () {',
      '        media[path] = mediaUrl(path); if (media[path]) missingMedia.delete(path); else missingMedia.add(path);',
      '      }).catch(function () { delete media[path]; missingMedia.add(path); }).then(function () {',
      '        mediaActive--;',
      '        canvasMediaInFlight.delete(path);',
      '        if (canvasMediaWanted(path)) scheduleMediaRender();',
      '        pumpCanvasMedia();',
      '      });',
      '    }',
      '    if (!mediaActive && !mediaQueue.length && mediaVersionsPending && token === mediaLoadToken) { mediaVersionsPending = false; void refreshOpenedMediaVersions(token); }',
      '  }',
      // One batched version read; per-path retries only so one unreadable file keeps the rest.
      '  async function refreshOpenedMediaVersions(token) {',
      '    const current = documentState;',
      '    if (!current || !store.mediaVersions) return;',
      "    const paths = []; current.nodes.forEach(function (node) { if (node.assetPath && node.type !== 'model' && paths.indexOf(node.assetPath) < 0) paths.push(node.assetPath); });",
      '    if (!paths.length) return;',
      "    let versions = {}; let failure = '';",
      '    try { versions = (await store.mediaVersions(paths)) || {}; }',
      '    catch (caught) {',
      '      for (let index = 0; index < paths.length; index += 3) {',
      '        const settled = await Promise.allSettled(paths.slice(index, index + 3).map(function (path) { return store.mediaVersions([path]); }));',
      "        settled.forEach(function (result) { if (result.status === 'fulfilled') Object.assign(versions, result.value); else if (!failure) failure = (result.reason && result.reason.message) || String(result.reason); });",
      '      }',
      '    }',
      '    if (token !== mediaLoadToken || current !== documentState) return;',
      "    if (!failure && paths.some(function (path) { return !versions[path]; })) failure = '未取得素材内容版本，请刷新后重试。';",
      '    let changed = false;',
      '    current.nodes.forEach(function (node) {',
      '      const version = node.assetPath && versions[node.assetPath];',
      '      if (version && node.assetVersion && node.assetVersion.path === node.assetPath && node.assetVersion.version !== version) { node.assetVersion = { path: node.assetPath, version: version }; if (node.imageInfo) delete node.imageInfo.thumbhash; changed = true; }',
      '    });',
      '    paths.forEach(function (path) { if (versions[path] && media[path]) { const url = mediaUrl(path); if (url) media[path] = url; } });',
      '    if (failure) setError(failure);',
      '    render(!changed);',
      '  }',
      '  function canvasMediaLoading(node) { return Boolean(node.assetPath) && !media[node.assetPath] && !mediaMissing(node); }',
      '  function markCanvasMediaLoading(img, node) {',
      '    if (decodedMedia.has(node.assetPath)) return;',
      "    img.classList.add('media-loading');",
      '    const hash = node.imageInfo && node.imageInfo.thumbhash;',
      '    if (!isCanvasThumbHash(hash)) return;',
      "    let url = thumbUrls.get(hash); if (url === undefined) { url = canvasThumbHashDataUrl(hash) || ''; thumbUrls.set(hash, url); }",
      "    if (url) img.style.setProperty('--media-thumb', 'url(\"' + url + '\")');",
      '  }',
      // Compute each image hash once per page session, including when a canvas is reopened.
      '  var thumbhashByImage = new Map(); var thumbhashCommit = 0;',
      '  function thumbhashKey(node) { return node.assetPath + "|" + (node.assetVersion && node.assetVersion.path === node.assetPath ? node.assetVersion.version : ""); }',
      '  function attachThumbhash(path, hash) {',
      '    let added = false;',
      '    documentState.nodes.forEach(function (item) { if (item.assetPath === path && item.imageInfo && !item.imageInfo.thumbhash) { item.imageInfo.thumbhash = hash; added = true; } });',
      '    return added;',
      '  }',
      '  function scheduleThumbhashSave() {',
      // Decodes arrive over seconds; one save after they settle.
      '    const canvasId = documentState.id;',
      '    clearTimeout(thumbhashCommit);',
      '    let waits = 0;',
      '    const commit = function () {',
      '      thumbhashCommit = 0;',
      '      if (!documentState || documentState.id !== canvasId) return;',
      // Wait for the rest of the canvas so its hashes ride on the same save.
      // Failed images keep no hold, and the save is not held for more than about 30 s.
      "      if (waits++ < 20 && (mediaQueue.length || mediaActive || (typeof world !== 'undefined' && world.querySelector('.card:not(.media-missing) img.media-loading')))) { thumbhashCommit = setTimeout(commit, 1500); return; }",
      '      metadataSaveSeq++; markDirty();',
      '    };',
      '    thumbhashCommit = setTimeout(commit, 1500);',
      '  }',
      '  function canvasMediaDecoded(img, node) {',
      '    const path = node.assetPath;',
      '    if (missingMedia.has(path) || (img.dataset && (img.dataset.mediaPlaceholder || img.dataset.mediaFailed))) return;',
      '    decodedMedia.add(path);',
      "    if (img.classList.contains('media-loading')) { img.classList.remove('media-loading'); img.style.removeProperty('--media-thumb'); img.classList.add('media-fade'); }",
      "    if (host.readOnly || img.tagName !== 'IMG' || node.type !== 'image' || (node.imageInfo && node.imageInfo.thumbhash)) return;",
      '    setTimeout(function () {',
      '      if (!documentState || documentState.nodes.indexOf(node) < 0 || node.assetPath !== path || missingMedia.has(path) || (img.dataset && img.dataset.mediaFailed) || !node.imageInfo || node.imageInfo.thumbhash) return;',
      '      const key = thumbhashKey(node);',
      '      if (thumbhashByImage.has(key)) { const known = thumbhashByImage.get(key); if (known && attachThumbhash(path, known)) scheduleThumbhashSave(); return; }',
      '      const hash = canvasThumbHashFromImage(img);',
      "      thumbhashByImage.set(key, hash || '');",
      '      if (!hash) return;',
      '      if (!attachThumbhash(path, hash)) return;',
      '      scheduleThumbhashSave();',
      '    }, 0);',
      '  }',
      '  function mediaUrl(assetPath) {',
      '',
    ].join('\n')
  );
  // Other images arriving must not detach the already-loaded image under the pointer.
  // Normal renders still rebuild cards so edits and task state update as before.
  page = replaceOnce(
    page,
    '  function render() {\n    if (!documentState) return;',
    '  function render(mediaOnly, changedSectionId) {\n    if (!documentState) return;'
  );
  page = replaceOnce(
    page,
    '    animationCards.beginRender(documentState.nodes); world.replaceChildren();',
    [
      "    let hoveredImageCard = mediaOnly === true && canvasWeb && !drag && !canvasCrop ? world.querySelector(':scope > .card.image:hover') : null;",
      "    if (hoveredImageCard && (!hoveredImageCard.querySelector('.image-size-info:not([hidden])') || (changedSectionId && hoveredImageCard.canvasImageLayout && hoveredImageCard.canvasImageLayout.node.sectionId === changedSectionId))) hoveredImageCard = null;",
      '    animationCards.beginRender(documentState.nodes);',
      '    if (hoveredImageCard) Array.from(world.children).forEach(function (card) { if (card !== hoveredImageCard) card.remove(); });',
      '    else world.replaceChildren();',
    ].join('\n')
  );
  page = replaceOnce(
    page,
    "      const card = document.createElement('article');",
    [
      '      if (hoveredImageCard && hoveredImageCard.dataset.id === node.id) {',
      "        const img = hoveredImageCard.querySelector('img');",
      '        const url = media[node.assetPath] && (store.previewMediaUrl ? store.previewMediaUrl(node.assetPath) : store.mediaUrl(node.assetPath) || media[node.assetPath]);',
      '        const kept = hoveredImageCard;',
      '        hoveredImageCard = null;',
      '        const layout = kept.canvasImageLayout;',
      '        if (layout && layout.node === node && url && !mediaMissing(node) && img && img.complete && img.naturalWidth && !img.dataset.mediaFailed && img.getAttribute("src") === url &&',
      '            layout.x === node.x && layout.y === node.y && layout.width === node.width && layout.height === node.height &&',
      '            kept.classList.contains("selected") === selected.has(node.id)) continue;',
      '        kept.remove();',
      '      }',
      "      const card = document.createElement('article');",
    ].join('\n')
  );
  page = replaceOnce(
    page,
    "      world.append(card);\n      if (canvasWeb && ['section', 'note']",
    "      world.insertBefore(card, hoveredImageCard);\n      if (canvasWeb && ['section', 'note']"
  );
  page = replaceOnce(
    page,
    '      if (node.type === "image" && node.assetPath) renderImageInfo(card, generationUi.imageTarget(node), node, function () {',
    '      if (node.type === "image" && node.assetPath) card.canvasImageLayout = { node: node, x: node.x, y: node.y, width: node.width, height: node.height };\n      if (node.type === "image" && node.assetPath) renderImageInfo(card, generationUi.imageTarget(node), node, function () {'
  );
  page = replaceOnce(
    page,
    '    refreshCanvasGroupHeaders(world, documentState.nodes, function (id)',
    '    if (hoveredImageCard) hoveredImageCard.remove();\n    refreshCanvasGroupHeaders(world, documentState.nodes, function (id)'
  );
  page = replaceOnce(
    page,
    "  ['load', 'loadedmetadata'].forEach(function (name) { world.addEventListener(name, function (event) { const hit = mediaCard(event); if (hit && missingMedia.delete(hit.node.assetPath)) render(); }, true); });\n",
    "  ['load', 'loadedmetadata'].forEach(function (name) { world.addEventListener(name, function (event) { const hit = mediaCard(event); if (hit && missingMedia.delete(hit.node.assetPath)) render(); }, true); });\n  world.addEventListener('load', function (event) { const hit = mediaCard(event); if (hit) canvasMediaDecoded(event.target, hit.node); }, true);\n  world.addEventListener('error', function (event) { const element = event.target; if (element && element.tagName === 'IMG' && element.dataset) element.dataset.mediaFailed = '1'; }, true);\n"
  );
  page = replaceOnce(
    page,
    "      if (node.type === 'image' && node.assetPath && media[node.assetPath]) {\n        const img = document.createElement('img');\n        img.alt = node.title;\n        img.src = store.previewMediaUrl ? store.previewMediaUrl(node.assetPath) : media[node.assetPath];\n",
    "      if (node.type === 'image' && node.assetPath && (media[node.assetPath] || canvasMediaLoading(node))) {\n        const img = document.createElement('img');\n        img.alt = node.title;\n        img.src = !media[node.assetPath] ? CANVAS_BLANK_IMAGE : store.previewMediaUrl ? store.previewMediaUrl(node.assetPath) : store.mediaUrl(node.assetPath) || media[node.assetPath];\n        if (!media[node.assetPath]) img.dataset.mediaPlaceholder = '1'; else if (mediaMissing(node)) img.dataset.mediaFailed = '1';\n        markCanvasMediaLoading(img, node);\n"
  );
  page = replaceOnce(
    page,
    'if (node.sectionId) layoutUiWorkflowGroup(documentState, node.sectionId); requestAnimationFrame(render); }',
    'if (node.sectionId) layoutUiWorkflowGroup(documentState, node.sectionId); scheduleMediaRender(); }'
  );
  // image-assets cards show their item thumbnails through the same queue on prepareMedia hosts.
  page = replaceOnce(
    page,
    'imageAssetsUi.render(card, node); }',
    'imageAssetsUi.render(card, node, store.prepareMedia ? function (path) { return canvasNestedMedia(path, node); } : undefined); }'
  );
  // Draw as soon as the document is ready: no per-card waits, and before generation history.
  // The early render may apply layout fixes, so "clean" is decided on arrival as before.
  page = replaceOnce(
    page,
    "    for (const node of documentState.nodes) {\n      if (node.assetPath) await loadMedia(node.assetPath);\n      if (opening !== token) return;\n    }\n    setStatus(dirty() ? '未保存' : '已保存');\n    if (generationUi && !dirty()) await generationUi.restore().catch(function () {});\n    setError(dirty() ? '已恢复未保存编辑，请手动保存；版本冲突时请先保留草稿。' : '');\n",
    "    startCanvasMediaLoad(token);\n    const cleanOnArrival = !dirty();\n    setStatus(cleanOnArrival ? '已保存' : '未保存');\n    render();\n    if (generationUi && cleanOnArrival) await generationUi.restore().catch(function () {});\n    setError(cleanOnArrival ? '' : '已恢复未保存编辑，请手动保存；版本冲突时请先保留草稿。');\n"
  );
  // imageInfo is outside the content layout; a pending thumbhash still needs one save.
  page = replaceOnce(
    page,
    '    return Boolean(documentState) && layout(documentState) !== savedKey;\n',
    "    return Boolean(documentState) && (layout(documentState) !== savedKey || (typeof metadataSaveSeq !== 'undefined' && metadataSaveSeq !== metadataSavedSeq));\n"
  );
  page = replaceOnce(
    page,
    "    if (typeof keptViewport !== 'undefined' && keptViewport) snapshot.viewport = Object.assign({}, keptViewport);\n    const submittedLayout = layout(snapshot);\n    if (submittedLayout === savedKey) {",
    "    if (typeof keptViewport !== 'undefined' && keptViewport) snapshot.viewport = Object.assign({}, keptViewport);\n    const submittedLayout = layout(snapshot);\n    const metadataSubmitted = typeof metadataSaveSeq !== 'undefined' ? metadataSaveSeq : 0;\n    if (submittedLayout === savedKey && !(typeof metadataSaveSeq !== 'undefined' && metadataSubmitted !== metadataSavedSeq)) {"
  );
  page = replaceOnce(
    page,
    '      savedKey = fileBaseline = ack.savedKey;\n',
    "      savedKey = fileBaseline = ack.savedKey;\n      if (typeof metadataSaveSeq !== 'undefined') metadataSavedSeq = Math.max(metadataSavedSeq, metadataSubmitted);\n"
  );
  return page;
}
