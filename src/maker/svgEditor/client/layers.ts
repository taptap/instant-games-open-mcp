import type { SvgAssetSpec } from '../controls.js';
import { rewriteInlineCssDeclarations } from '../cssScope.js';
import type { SvgArtboardNode, SvgCanvasDocument } from '../model.js';
import { artboardSvg, rawSvgUrl, renderArtboards } from './artboardView.js';
import {
  applyNodeQaVisuals,
  getLayerOverrideKey,
  getQaState,
  getRenderableSvgChildren,
  getScopedOrigId,
  isSvgNamespaceElement,
  queryByOrigId,
  refreshPivotBoneOverlay,
  resetRuntimeLayerVisibility,
  svgLocalName,
} from './controlsRuntime.js';
import { flipLayerVisibility, isLayerHiddenState } from './controlState.js';
import {
  inlineCache,
  rawSvgCache,
  runtimes,
  state,
  timelinePlayers,
  undoStack,
} from './editorState.js';
import { apiJson, setStatus, showToast } from './api.js';
import {
  mergeServerCanvasResponse,
  runSerializedMutation,
  scheduleSelectionSave,
} from './canvasPersistence.js';
import { pushSvgContentUndo, registerSvgUndoCommitter, undo } from './canvasSelection.js';
import { applyViewPreset, renderInspector, setInspectorOpen } from './inspector.js';
import { inspectorBody, makeSvgIcon } from './editorDom.js';
import {
  buildCaseInsensitiveRenameMapper,
  formatLayerTransform,
  parseLayerTransformString,
  rewriteSpecLayerId,
  rewriteSvgReferencesForIdRename,
  type ParsedLayerTransform,
} from './layerHelpers.js';
import { mountCustomSelect } from './customSelect.js';

export function resolveSvgElementByPath(svgRoot: Element, pathStr: string): Element | null {
  if (!pathStr) return null;
  const parts = pathStr.split('.').map(Number);
  let cur: Element = svgRoot;
  for (const idx of parts) {
    if (!Number.isInteger(idx) || idx < 0) return null;
    const kids = getRenderableSvgChildren(cur);
    if (idx >= kids.length) return null;
    cur = kids[idx];
  }
  return cur;
}

export function findSvgPathByOrigId(svgRoot: Element, origId: string): string | null {
  const walk = (parent: Element, prefix: string): string | null => {
    const kids = getRenderableSvgChildren(parent);
    for (let i = 0; i < kids.length; i += 1) {
      const el = kids[i];
      const p = prefix ? `${prefix}.${i}` : String(i);
      const eid = el.getAttribute('data-orig-id') || el.getAttribute('id') || '';
      if (eid === origId) return p;
      const nested = walk(el, p);
      if (nested) return nested;
    }
    return null;
  };
  return walk(svgRoot, '');
}

function isSameOrDescendantPath(ancestorPath: string, candidatePath: string): boolean {
  return candidatePath === ancestorPath || candidatePath.startsWith(ancestorPath + '.');
}

function parseLayerTransform(el: Element): ParsedLayerTransform {
  return parseLayerTransformString(el.getAttribute('transform') || '');
}

function extractTopLevelDeclarationValue(declaration: string): string | undefined {
  for (let i = 0; i < declaration.length; ) {
    if (declaration[i] === '/' && declaration[i + 1] === '*') {
      const end = declaration.indexOf('*/', i + 2);
      i = end < 0 ? declaration.length : end + 2;
      continue;
    }
    if (declaration[i] === ':') {
      return declaration.slice(i + 1).trim();
    }
    i += 1;
  }
  return undefined;
}

function readStyleOrAttr(el: Element, prop: string): string {
  const style = el.getAttribute('style') || '';
  const target = prop.toLowerCase();
  let matched: string | undefined;
  if (style) {
    rewriteInlineCssDeclarations(style, (declaration, name) => {
      if (name === target) {
        const val = extractTopLevelDeclarationValue(declaration);
        if (val !== undefined) matched = val;
      }
      return declaration;
    });
  }
  if (matched !== undefined) return matched;
  return (el.getAttribute(prop) || '').trim();
}

export function writeInlineStyleProp(el: Element, prop: string, val: string | null) {
  const raw = el.getAttribute('style') || '';
  const target = prop.toLowerCase();
  const kept = raw
    ? rewriteInlineCssDeclarations(raw, (declaration, name) => {
        if (name === target) return undefined;
        return declaration;
      })
    : '';
  const nextVal = val && val.trim() ? `${prop}:${val.trim()}` : '';
  let nextStyle = kept;
  if (nextVal) {
    if (!nextStyle.trim()) {
      nextStyle = nextVal;
    } else if (/;\s*$/.test(nextStyle)) {
      nextStyle = `${nextStyle}${nextVal}`;
    } else {
      nextStyle = `${nextStyle};${nextVal}`;
    }
  }
  if (nextStyle.trim()) el.setAttribute('style', nextStyle);
  else el.removeAttribute('style');
}

function normalizeColorForPicker(raw: string, fallback = '#60a5fa'): string {
  const v = raw.trim();
  if (/^#[0-9a-f]{6}$/i.test(v)) return v;
  if (/^#[0-9a-f]{3}$/i.test(v)) {
    return '#' + v[1] + v[1] + v[2] + v[2] + v[3] + v[3];
  }
  return fallback;
}

export function syncSelectedLayerHighlight(node: SvgArtboardNode) {
  const svg = artboardSvg(node.id);
  if (!svg) return;
  for (const prev of Array.from(svg.querySelectorAll('[data-layer-selected="true"]'))) {
    prev.removeAttribute('data-layer-selected');
  }
  const st = getQaState(node.id);
  const target =
    (st.selectedLayerPath ? resolveSvgElementByPath(svg, st.selectedLayerPath) : null) ||
    (st.selectedLayerOrigId ? queryByOrigId(svg, st.selectedLayerOrigId) : null);
  if (target) {
    target.setAttribute('data-layer-selected', 'true');
  }
  if (st.showOverlay) {
    const runtime = runtimes.get(node.id);
    if (runtime) refreshPivotBoneOverlay(runtime, node, st);
  }
  scheduleSelectionSave();
}

export async function fetchRawArtboardSvg(
  node: SvgArtboardNode
): Promise<{ xml: string; contentHash: string }> {
  if (!state.doc) throw new Error('画布未加载');
  const cached = rawSvgCache.get(node.id);
  if (cached && cached.contentHash === node.contentHash) {
    return { xml: cached.xml, contentHash: cached.contentHash };
  }
  const res = await fetch(rawSvgUrl(state.doc.id, node));
  if (!res.ok) throw new Error('读取 SVG 源码失败');
  const xml = await res.text();
  const etagHeader = typeof res.headers?.get === 'function' ? res.headers.get('etag') : null;
  const responseHash =
    (etagHeader || '')
      .replace(/^W\//i, '')
      .replace(/^"+|"+$/g, '')
      .trim() || node.contentHash;
  rawSvgCache.set(node.id, { contentHash: responseHash, xml });
  return { xml, contentHash: responseHash };
}

function invalidateInlineCacheTransitively(rootNodeId: string) {
  inlineCache.delete(rootNodeId);
  if (!state.doc) return;
  const queue = [rootNodeId];
  const seen = new Set(queue);
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const candidate of state.doc.nodes) {
      if (seen.has(candidate.id)) continue;
      if (candidate.assembly?.parts.some((p) => p.sourceNodeId === current)) {
        seen.add(candidate.id);
        inlineCache.delete(candidate.id);
        queue.push(candidate.id);
      }
    }
  }
}

export interface StableLayerRef {
  path: string;
  id: string;
  scopedId?: string;
  tag: string;
  parentId: string;
  siblingCount: number;
  sourceContentHash: string;
  /** True only when `path` comes from sanitizer-stamped `data-raw-layer-path`, proving 1:1 mapping into raw SVG. */
  verifiedRawPath?: boolean;
}

export function captureStableLayerRef(
  entry: {
    path: string;
    id: string;
    tag: string;
    el: Element;
    siblingCount: number;
  },
  sourceContentHash: string
): StableLayerRef {
  const parent = entry.el.parentElement;
  const parentId = parent
    ? (parent.getAttribute('data-orig-id') || parent.getAttribute('id') || '').trim()
    : '';
  const scopedId = getScopedOrigId(entry.el);
  const rawLayerPath = (entry.el.getAttribute('data-raw-layer-path') || '').trim();
  return {
    path: rawLayerPath || entry.path,
    id: entry.id,
    ...(scopedId ? { scopedId } : {}),
    tag: entry.tag,
    parentId,
    siblingCount: entry.siblingCount,
    sourceContentHash,
    verifiedRawPath: Boolean(rawLayerPath),
  };
}

export function resolveStableLayerElement(
  svgRoot: Element,
  ref: StableLayerRef,
  liveContentHash: string
): Element | null {
  const lookupId = ref.scopedId || ref.id;
  if (lookupId) {
    const byId =
      queryByOrigId(svgRoot, lookupId) ||
      (!lookupId.includes('::') ? svgRoot.querySelector(`[id="${CSS.escape(lookupId)}"]`) : null);
    if (byId && svgLocalName(byId) === ref.tag) return byId;
    return null;
  }
  // Anonymous layers have no stable ID; require BOTH matching contentHash AND a verified raw-SVG path
  // from `data-raw-layer-path` so sanitizer-stripped siblings (e.g. <foreignObject>) can never shift indices.
  if (
    !ref.verifiedRawPath ||
    !ref.sourceContentHash ||
    !liveContentHash ||
    liveContentHash !== ref.sourceContentHash
  ) {
    return null;
  }
  const byPath = resolveSvgElementByPath(svgRoot, ref.path);
  if (!byPath) return null;
  const liveId = (byPath.getAttribute('data-orig-id') || byPath.getAttribute('id') || '').trim();
  if (liveId || svgLocalName(byPath) !== ref.tag) return null;
  const parent = byPath.parentElement;
  if (!parent) return null;
  const parentId = (parent.getAttribute('data-orig-id') || parent.getAttribute('id') || '').trim();
  if (parentId !== ref.parentId) return null;
  return byPath;
}

async function persistArtboardRawSvgInQueue(
  canvasId: string,
  nodeId: string,
  nextXml: string,
  options: {
    pushUndo?: boolean;
    prevXml?: string;
    prevSpec?: SvgAssetSpec;
    toastMsg?: string;
    focusOrigId?: string | null;
    focusPath?: string | null;
    nextSpec?: SvgAssetSpec;
    initSeq?: number;
  } = {}
): Promise<boolean> {
  if (!state.doc || state.doc.id !== canvasId) return false;
  const payload = await apiJson<{ canvas: SvgCanvasDocument; node: SvgArtboardNode }>(
    '/canvases/' + encodeURIComponent(canvasId) + '/artboards/' + encodeURIComponent(nodeId),
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: nextXml,
        expectedRevision: state.doc.revision,
        allowFrozenBaseOverwrite: true,
        ...(options.nextSpec !== undefined ? { spec: options.nextSpec } : {}),
      }),
    }
  );
  if (state.doc?.id !== canvasId) return false;
  mergeServerCanvasResponse(payload.canvas, { updatedNodeIds: [nodeId] });
  rawSvgCache.set(nodeId, { contentHash: payload.node.contentHash, xml: nextXml });
  invalidateInlineCacheTransitively(nodeId);
  if (options.pushUndo !== false && options.prevXml !== undefined) {
    pushSvgContentUndo(
      canvasId,
      nodeId,
      options.prevXml,
      nextXml,
      options.prevSpec,
      payload.node.spec,
      options.initSeq
    );
  }
  const st = getQaState(nodeId);
  if (options.focusOrigId !== undefined) {
    st.selectedLayerOrigId = options.focusOrigId;
    if (options.focusPath === undefined) st.selectedLayerPath = null;
  }
  if (options.focusPath !== undefined) st.selectedLayerPath = options.focusPath;

  renderArtboards();
  renderInspector();
  setStatus(
    state.layoutDirty ? '存在待保存本地改动…' : '已保存',
    state.layoutDirty ? 'saving' : 'saved'
  );
  if (options.toastMsg) showToast(options.toastMsg);
  return true;
}

registerSvgUndoCommitter(async (canvasId, nodeId, xml, spec, toastMsg) => {
  try {
    const ok = await runSerializedMutation(canvasId, '保存图层修改…', async () => {
      if (!state.doc || state.doc.id !== canvasId) return false;
      const liveNode = state.doc.nodes.find((n) => n.id === nodeId);
      if (!liveNode || liveNode.locked) {
        if (liveNode?.locked) showToast('画板已锁定，请先解锁后再撤销');
        return false;
      }
      return persistArtboardRawSvgInQueue(canvasId, nodeId, xml, {
        pushUndo: false,
        nextSpec: spec,
        toastMsg,
      });
    });
    return ok === true;
  } catch (err) {
    setStatus(err instanceof Error ? err.message : '图层保存失败', 'error');
    showToast(err instanceof Error ? err.message : '图层保存失败', 'error');
    return false;
  }
});

export function selectLayerOnArtboardByPath(node: SvgArtboardNode, layerPath: string) {
  const st = getQaState(node.id);
  const svg = artboardSvg(node.id);
  if (!svg) return;
  const el = resolveSvgElementByPath(svg, layerPath);
  if (!el) return;
  // Expand all ancestor groups along the path so the layer row is visible in the tree
  const parts = layerPath.split('.');
  let prefix = '';
  for (let i = 0; i < parts.length - 1; i += 1) {
    prefix = prefix ? `${prefix}.${parts[i]}` : parts[i];
    const anc = resolveSvgElementByPath(svg, prefix);
    if (anc) {
      st.collapsedLayers.delete(getLayerOverrideKey(anc));
    }
  }
  const tag = svgLocalName(el);
  if (tag !== 'g' && tag !== 'svg') {
    st.showShapeNodes = true;
  }
  st.selectedLayerPath = layerPath;
  st.selectedLayerOrigId = getScopedOrigId(el) || null;
  syncSelectedLayerHighlight(node);
  state.inspectorManuallyClosed = false;
  setInspectorOpen(true, 'layers');
  window.requestAnimationFrame(() => {
    const row = inspectorBody.querySelector<HTMLElement>(
      `.layer-row[data-layer-path="${CSS.escape(layerPath)}"]`
    );
    row?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });
}

export async function mutateArtboardSvg(
  node: SvgArtboardNode,
  mutator: (
    svgEl: Element,
    xmlDoc: XMLDocument,
    liveContentHash: string
  ) =>
    | {
        changed: boolean;
        focusOrigId?: string | null;
        focusPath?: string | null;
        nextSpec?: SvgAssetSpec;
      }
    | boolean,
  toastMsg?: string
): Promise<boolean> {
  if (!state.doc) return false;
  if (node.locked) {
    showToast('画板已锁定，请先解锁后再修改图层');
    return false;
  }
  const canvasId = state.doc.id;
  const nodeId = node.id;
  const initSeq = ++state.historySeq;
  try {
    const saved = await runSerializedMutation(canvasId, '保存图层修改…', async () => {
      if (!state.doc || state.doc.id !== canvasId) return false;
      const liveNode = state.doc.nodes.find((n) => n.id === nodeId);
      if (!liveNode) return false;
      if (liveNode.locked) {
        showToast('画板已锁定，请先解锁后再修改图层');
        return false;
      }
      const { xml: prevXml, contentHash: rawContentHash } = await fetchRawArtboardSvg(liveNode);
      if (!state.doc || state.doc.id !== canvasId) return false;
      const prevSpec = liveNode.spec ? structuredClone(liveNode.spec) : undefined;
      const parser = new DOMParser();
      const xmlDoc = parser.parseFromString(prevXml, 'image/svg+xml');
      if (xmlDoc.querySelector('parsererror')) {
        showToast('SVG XML 解析失败，无法修改');
        return false;
      }
      const svgEl = xmlDoc.documentElement;
      if (!svgEl || svgLocalName(svgEl) !== 'svg' || !isSvgNamespaceElement(svgEl)) {
        showToast('未找到有效的 <svg> 根节点');
        return false;
      }
      const outcome = mutator(svgEl, xmlDoc, rawContentHash);
      const changed = typeof outcome === 'boolean' ? outcome : outcome.changed;
      if (!changed) return false;
      const serialized = new XMLSerializer().serializeToString(xmlDoc);
      return persistArtboardRawSvgInQueue(canvasId, nodeId, serialized, {
        pushUndo: true,
        prevXml,
        prevSpec,
        toastMsg,
        focusOrigId: typeof outcome === 'object' ? outcome.focusOrigId : undefined,
        focusPath: typeof outcome === 'object' ? outcome.focusPath : undefined,
        nextSpec: typeof outcome === 'object' ? outcome.nextSpec : undefined,
        initSeq,
      });
    });
    return saved === true;
  } catch (err) {
    setStatus(err instanceof Error ? err.message : '图层保存失败', 'error');
    showToast(err instanceof Error ? err.message : '图层保存失败', 'error');
    return false;
  }
}

export interface LiveLayerEntry {
  path: string;
  key: string;
  parentPath: string;
  depth: number;
  tag: string;
  id: string;
  label: string;
  el: Element;
  isGroup: boolean;
  hasPivot: boolean;
  childGroupCount: number;
  childTotalCount: number;
  /** Number of direct children actually visible in the current layer tree mode. */
  visibleChildCount: number;
  siblingIndex: number;
  siblingCount: number;
  sourceHidden: boolean;
  currentlyHidden: boolean;
}

export function collectLiveLayerEntries(
  svg: Element,
  st: Pick<
    import('./editorState.js').NodeQaState,
    'showShapeNodes' | 'hiddenLayers' | 'shownLayers'
  >
): {
  entries: LiveLayerEntry[];
  entryByPath: Map<string, LiveLayerEntry>;
  groupEntries: LiveLayerEntry[];
  hasAnyGroup: boolean;
} {
  const entries: LiveLayerEntry[] = [];
  const entryByPath = new Map<string, LiveLayerEntry>();
  const groupEntries: LiveLayerEntry[] = [];
  let hasAnyGroup = false;

  const checkHasGroup = (parent: Element) => {
    for (const ch of getRenderableSvgChildren(parent)) {
      const chTag = svgLocalName(ch);
      if (chTag === 'g') {
        hasAnyGroup = true;
        return;
      }
      checkHasGroup(ch);
    }
  };
  checkHasGroup(svg);

  const includeShapes = st.showShapeNodes || !hasAnyGroup;
  const walk = (parent: Element, parentPath: string, depth: number, inAssemblySlot: boolean) => {
    const kids = getRenderableSvgChildren(parent);
    for (let i = 0; i < kids.length; i += 1) {
      const el = kids[i];
      const tag = svgLocalName(el);
      const isContainer = tag === 'g' || tag === 'svg';
      const isGroup = isContainer;
      const origId = (el.getAttribute('data-orig-id') || el.getAttribute('id') || '').trim();
      const nextInAssemblySlot = inAssemblySlot || el.hasAttribute('data-assembly-slot');
      // Always expose named layers inside assembly parts (e.g. path#body / rect#body) even when
      // showShapeNodes is false so duplicate part layers can be individually toggled without leakage.
      const isAssemblyNamedLayer = inAssemblySlot && Boolean(origId);
      if (!isContainer && !includeShapes && !isAssemblyNamedLayer) continue;
      const p = parentPath ? `${parentPath}.${i}` : String(i);
      if (!el.hasAttribute('data-layer-path')) el.setAttribute('data-layer-path', p);
      const key = getLayerOverrideKey(el);
      const scopedId = key.startsWith('path:') ? undefined : key;
      const label = (
        el.getAttribute('data-label') ||
        el.getAttribute('inkscape:label') ||
        ''
      ).trim();
      const subKids = isContainer ? getRenderableSvgChildren(el) : [];
      const childGroupCount = subKids.filter((c) => {
        const ct = svgLocalName(c);
        return ct === 'g' || ct === 'svg';
      }).length;
      const sourceHidden = el.getAttribute('data-source-hidden') === 'true';
      const liveDisplayNone =
        (el as SVGElement).style?.display === 'none' ||
        (el.getAttribute('display') || '').trim().toLowerCase() === 'none' ||
        (typeof window !== 'undefined' &&
          typeof window.getComputedStyle === 'function' &&
          window.getComputedStyle(el).display === 'none');
      const currentlyHidden = isLayerHiddenState({
        key,
        origId: scopedId,
        sourceHidden,
        liveDisplayNone,
        hiddenLayers: st.hiddenLayers,
        shownLayers: st.shownLayers,
      });
      const entry: LiveLayerEntry = {
        path: p,
        key,
        parentPath,
        depth,
        tag,
        id: origId,
        label,
        el,
        isGroup,
        hasPivot: el.hasAttribute('data-pivot'),
        childGroupCount,
        childTotalCount: subKids.length,
        visibleChildCount: 0,
        siblingIndex: i,
        siblingCount: kids.length,
        sourceHidden,
        currentlyHidden,
      };
      entries.push(entry);
      entryByPath.set(p, entry);
      if (isContainer) groupEntries.push(entry);
      if (isContainer) walk(el, p, depth + 1, nextInAssemblySlot);
    }
  };
  walk(svg, '', 0, false);
  for (const entry of entries) {
    if (entry.parentPath) {
      const parentEntry = entryByPath.get(entry.parentPath);
      if (parentEntry) parentEntry.visibleChildCount += 1;
    }
  }
  return { entries, entryByPath, groupEntries, hasAnyGroup };
}

const layerTreeCache = new WeakMap<
  Element,
  {
    observer?: MutationObserver;
    domGeneration: number;
    player?: object;
    signature?: string;
    tree?: ReturnType<typeof collectLiveLayerEntries>;
  }
>();

export function readLiveLayerEntries(
  svg: Element,
  node: SvgArtboardNode,
  st: ReturnType<typeof getQaState>
) {
  let cache = layerTreeCache.get(svg);
  if (!cache) {
    const entry = { domGeneration: 0, observer: undefined as MutationObserver | undefined };
    if (typeof MutationObserver !== 'undefined') {
      entry.observer = new MutationObserver(() => {
        entry.domGeneration++;
      });
      entry.observer.observe(svg, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: [
          'display',
          'style',
          'class',
          'id',
          'data-orig-id',
          'data-source-hidden',
          'data-pivot',
          'data-label',
        ],
      });
    }
    layerTreeCache.set(svg, entry);
    cache = entry;
  }
  // Read synchronous mutations before the observer's callback runs (e.g. when switching clips).
  if (cache.observer?.takeRecords().length) cache.domGeneration++;
  const player = timelinePlayers.get(node.id);
  const signature = JSON.stringify([
    node.contentHash,
    node.mutationRevision,
    st.showShapeNodes,
    st.values,
    [...st.hiddenLayers],
    [...st.shownLayers],
    st.soloLayerId,
    st.basePreviewMode,
    player?.activeAnimationId,
    player?.displayTime,
    player?.poseGeneration,
    cache.domGeneration,
  ]);
  if (cache.tree && cache.signature === signature && cache.player === player) return cache.tree;
  cache.signature = signature;
  cache.player = player;
  cache.tree = collectLiveLayerEntries(svg, st);
  return cache.tree;
}

export function renderLayersTab(node: SvgArtboardNode) {
  const st = getQaState(node.id);
  const svg = artboardSvg(node.id);
  const domContentHash = svg?.getAttribute('data-rendered-content-hash') || '';
  const domOutOfSync = Boolean(svg && (!domContentHash || domContentHash !== node.contentHash));
  const collected = svg
    ? readLiveLayerEntries(svg, node, st)
    : {
        entries: [] as LiveLayerEntry[],
        entryByPath: new Map<string, LiveLayerEntry>(),
        groupEntries: [] as LiveLayerEntry[],
        hasAnyGroup: false,
      };
  const { entries, entryByPath, groupEntries, hasAnyGroup } = collected;

  // Resolve current selected entry (prefer sticky scoped key after reorder/reparent, then path)
  const selectedEntry: LiveLayerEntry | null =
    (st.selectedLayerOrigId
      ? entries.find(
          (e) =>
            e.key === st.selectedLayerOrigId ||
            (!st.selectedLayerOrigId!.includes('::') && e.id === st.selectedLayerOrigId)
        ) || null
      : null) || (st.selectedLayerPath ? entryByPath.get(st.selectedLayerPath) || null : null);
  if (selectedEntry) {
    st.selectedLayerPath = selectedEntry.path;
    st.selectedLayerOrigId = selectedEntry.key.startsWith('path:') ? null : selectedEntry.key;
  } else if (st.selectedLayerPath || st.selectedLayerOrigId) {
    st.selectedLayerPath = null;
    st.selectedLayerOrigId = null;
  }
  syncSelectedLayerHighlight(node);

  const pane = document.createElement('div');
  pane.className = 'layer-pane';

  const isAssembly = Boolean(node.assembly);
  // Assembly notice if inspecting a composed assembly (source SVG is derived, read-only here)
  if (isAssembly) {
    const note = document.createElement('div');
    note.className = 'layers-assembly-readonly-banner';
    const noteText = document.createElement('span');
    noteText.textContent = '组合装配画板 · 此处仅支持图层检视与临时显隐，修改结构请前往组合编辑。';
    const jumpBtn = document.createElement('button');
    jumpBtn.type = 'button';
    jumpBtn.className = 'action-btn compact';
    jumpBtn.textContent = '前往组合配置';
    jumpBtn.addEventListener('click', () => {
      setInspectorOpen(true, 'qa');
    });
    note.append(noteText, jumpBtn);
    pane.append(note);
  }

  // Header summary + Search input
  const headerBar = document.createElement('div');
  headerBar.className = 'layer-pane-head';
  const headLeft = document.createElement('span');
  headLeft.className = 'layer-pane-title';
  headLeft.textContent = '层级结构树';
  const headMeta = document.createElement('span');
  headMeta.className = 'layer-pane-meta';
  const hiddenCount = entries.filter((e) => e.currentlyHidden).length;
  headMeta.textContent =
    hiddenCount > 0
      ? `${entries.length} 项 · ${hiddenCount} 隐藏`
      : hasAnyGroup
        ? `${groupEntries.length} 组 · ${entries.length} 项`
        : `${entries.length} 项`;
  headerBar.append(headLeft, headMeta);
  pane.append(headerBar);

  const searchInput = document.createElement('input');
  searchInput.type = 'search';
  searchInput.className = 'field-input layer-search-input';
  searchInput.placeholder = '搜索图层名称、标签或 #id…';
  searchInput.value = st.layerFilter;
  searchInput.setAttribute('aria-label', '过滤图层');
  let searchComposing = false;
  const applySearchFilter = () => {
    const selStart = searchInput.selectionStart ?? searchInput.value.length;
    const selEnd = searchInput.selectionEnd ?? selStart;
    st.layerFilter = searchInput.value;
    renderInspector();
    const refreshed = inspectorBody.querySelector<HTMLInputElement>('.layer-search-input');
    if (refreshed) {
      refreshed.focus();
      const clampedStart = Math.min(selStart, refreshed.value.length);
      const clampedEnd = Math.min(selEnd, refreshed.value.length);
      refreshed.setSelectionRange(clampedStart, clampedEnd);
    }
  };
  searchInput.addEventListener('compositionstart', () => {
    searchComposing = true;
  });
  searchInput.addEventListener('compositionend', () => {
    searchComposing = false;
    applySearchFilter();
  });
  searchInput.addEventListener('input', () => {
    if (searchComposing) return;
    applySearchFilter();
  });
  pane.append(searchInput);

  // Top toolbar (clear distinction between persistent toggles and one-shot actions)
  const toolbar = document.createElement('div');
  toolbar.className = 'layer-toolbar';

  if (hasAnyGroup) {
    const shapesBtn = document.createElement('button');
    shapesBtn.type = 'button';
    shapesBtn.className = 'toggle-pill compact';
    shapesBtn.setAttribute('aria-pressed', String(st.showShapeNodes));
    shapesBtn.textContent = '含图形';
    shapesBtn.dataset.tooltip = '展开显示每个分组内的 <path>/<rect>/<circle> 等叶子图形';
    shapesBtn.addEventListener('click', () => {
      st.showShapeNodes = !st.showShapeNodes;
      renderInspector();
    });
    toolbar.append(shapesBtn);
  }

  const expandablePaths = entries.filter((e) => e.visibleChildCount > 0).map((e) => e.path);
  if (expandablePaths.length > 0) {
    const allCollapsed = expandablePaths.every((p) => st.collapsedLayers.has(p));
    const foldBtn = document.createElement('button');
    foldBtn.type = 'button';
    foldBtn.className = 'action-btn compact';
    foldBtn.textContent = allCollapsed ? '展开全部' : '折叠全部';
    foldBtn.addEventListener('click', () => {
      if (allCollapsed) st.collapsedLayers.clear();
      else for (const p of expandablePaths) st.collapsedLayers.add(p);
      renderInspector();
    });
    toolbar.append(foldBtn);
  }

  const newGroupBtn = document.createElement('button');
  newGroupBtn.type = 'button';
  newGroupBtn.className = 'action-btn compact';
  newGroupBtn.textContent = '+ 新建组';
  newGroupBtn.dataset.tooltip = '在当前选中位置新建 <g> 分组';
  newGroupBtn.disabled = Boolean(node.locked || domOutOfSync || isAssembly);
  newGroupBtn.addEventListener('click', () => {
    if (domOutOfSync) {
      showToast('图层正在同步最新 SVG，请稍候重试');
      return;
    }
    const newId = `group_${Date.now().toString(36).slice(-5)}`;
    const targetParentPath =
      selectedEntry && selectedEntry.isGroup ? selectedEntry.path : selectedEntry?.parentPath || '';
    const targetParentEntry = targetParentPath ? entryByPath.get(targetParentPath) : undefined;
    const targetParentRef = targetParentEntry
      ? captureStableLayerRef(targetParentEntry, domContentHash)
      : undefined;
    void mutateArtboardSvg(
      node,
      (svgEl, xmlDoc, liveContentHash) => {
        const parent = targetParentRef
          ? resolveStableLayerElement(svgEl, targetParentRef, liveContentHash)
          : svgEl;
        if (!parent) {
          showToast('目标父分组结构已变化，请重试');
          return false;
        }
        const g = xmlDoc.createElementNS('http://www.w3.org/2000/svg', 'g');
        g.setAttribute('id', newId);
        g.setAttribute('data-label', '新分组');
        parent.appendChild(g);
        return { changed: true, focusOrigId: newId };
      },
      `已新建分组 #${newId}`
    );
  });
  toolbar.append(newGroupBtn);

  const hasVisibilityOverrides =
    st.hiddenLayers.size > 0 || st.shownLayers.size > 0 || Boolean(st.soloLayerId);
  if (hasVisibilityOverrides) {
    const resetVisBtn = document.createElement('button');
    resetVisBtn.type = 'button';
    resetVisBtn.className = 'action-btn compact accent';
    resetVisBtn.textContent = '恢复显隐';
    resetVisBtn.dataset.tooltip = '清除所有临时显隐与独显（Solo）状态';
    resetVisBtn.addEventListener('click', () => {
      resetRuntimeLayerVisibility(node);
      renderInspector();
    });
    toolbar.append(resetVisBtn);
  }

  const topUndo = undoStack[undoStack.length - 1];
  const nodeUndoCount = undoStack.filter(
    (entry) =>
      entry.kind === 'svg-content' && entry.nodeId === node.id && entry.canvasId === state.doc?.id
  ).length;
  if (nodeUndoCount > 0 && topUndo?.kind === 'svg-content' && topUndo.nodeId === node.id) {
    const undoLayerBtn = document.createElement('button');
    undoLayerBtn.type = 'button';
    undoLayerBtn.className = 'action-btn compact';
    undoLayerBtn.textContent = `↩ 撤销(${nodeUndoCount})`;
    undoLayerBtn.addEventListener('click', () => undo());
    toolbar.append(undoLayerBtn);
  }

  for (const preset of node.spec?.viewPresets || []) {
    if (!preset.hideLayerIds && !preset.showOnlyLayerIds) continue;
    const presetBtn = document.createElement('button');
    presetBtn.type = 'button';
    presetBtn.className = 'toggle-pill compact';
    presetBtn.textContent = preset.label;
    presetBtn.setAttribute('aria-pressed', String(st.viewPreset?.id === preset.id));
    presetBtn.addEventListener('click', () => applyViewPreset(node, st, preset));
    toolbar.append(presetBtn);
  }
  pane.append(toolbar);

  // Helper: move / reorder / reparent by stable identity in raw SVG
  const moveLayerByPath = (
    srcPath: string,
    targetPath: string,
    placement: 'before' | 'after' | 'inside' | 'root-end'
  ) => {
    const srcEntry = entryByPath.get(srcPath);
    if (!srcEntry) return;
    if (placement !== 'root-end' && isSameOrDescendantPath(srcPath, targetPath)) {
      showToast('不能将父分组拖入自身或子图层中');
      return;
    }
    if (domOutOfSync) {
      showToast('图层正在同步最新 SVG，请稍候重试');
      return;
    }
    const srcRef = captureStableLayerRef(srcEntry, domContentHash);
    const tgtEntry = placement === 'root-end' ? undefined : entryByPath.get(targetPath);
    const tgtRef = tgtEntry ? captureStableLayerRef(tgtEntry, domContentHash) : undefined;
    const focusId = srcEntry.key.startsWith('path:') ? null : srcEntry.key;
    void mutateArtboardSvg(
      node,
      (svgEl, _xmlDoc, liveContentHash) => {
        const srcEl = resolveStableLayerElement(svgEl, srcRef, liveContentHash);
        if (!srcEl) {
          showToast('图层结构已变化，请重试该操作');
          return false;
        }
        if (placement === 'root-end') {
          svgEl.appendChild(srcEl);
          return { changed: true, focusOrigId: focusId };
        }
        const tgtEl = tgtRef ? resolveStableLayerElement(svgEl, tgtRef, liveContentHash) : null;
        if (!tgtEl || srcEl === tgtEl || srcEl.contains(tgtEl)) {
          if (!tgtEl) showToast('目标图层结构已变化，请重试该操作');
          return false;
        }
        if (
          placement === 'inside' &&
          (svgLocalName(tgtEl) === 'g' || svgLocalName(tgtEl) === 'svg')
        ) {
          tgtEl.appendChild(srcEl);
          return { changed: true, focusOrigId: focusId };
        }
        const tgtParent = tgtEl.parentNode;
        if (!tgtParent) return false;
        if (placement === 'before') {
          tgtParent.insertBefore(srcEl, tgtEl);
        } else {
          tgtParent.insertBefore(srcEl, tgtEl.nextSibling);
        }
        return { changed: true, focusOrigId: focusId };
      },
      placement === 'inside' || placement === 'root-end'
        ? '已调整图层所属关系'
        : '已调整图层层级顺序'
    );
  };

  const reorderSiblingZ = (entry: LiveLayerEntry, dir: 'bottom' | 'down' | 'up' | 'top') => {
    if (domOutOfSync) {
      showToast('图层正在同步最新 SVG，请稍候重试');
      return;
    }
    const ref = captureStableLayerRef(entry, domContentHash);
    const focusId = entry.key.startsWith('path:') ? null : entry.key;
    void mutateArtboardSvg(
      node,
      (svgEl, _xmlDoc, liveContentHash) => {
        const el = resolveStableLayerElement(svgEl, ref, liveContentHash);
        if (!el || !el.parentElement) {
          showToast('图层结构已变化，请重试该操作');
          return false;
        }
        const parent = el.parentElement;
        const sibs = getRenderableSvgChildren(parent);
        const idx = sibs.indexOf(el);
        if (idx < 0) return false;
        if (dir === 'bottom') {
          if (idx === 0) return false;
          parent.insertBefore(el, sibs[0]);
        } else if (dir === 'down') {
          if (idx === 0) return false;
          parent.insertBefore(el, sibs[idx - 1]);
        } else if (dir === 'up') {
          if (idx >= sibs.length - 1) return false;
          parent.insertBefore(el, sibs[idx + 1].nextSibling);
        } else if (dir === 'top') {
          if (idx >= sibs.length - 1) return false;
          parent.appendChild(el);
        }
        return { changed: true, focusOrigId: focusId };
      },
      dir === 'top'
        ? '已置于当前父层最前（顶层）'
        : dir === 'bottom'
          ? '已置于当前父层最后（底层）'
          : dir === 'up'
            ? '已向前景上移一层'
            : '已向背景下移一层'
    );
  };

  // Root drop zone (only shown dynamically while dragging a nested layer)
  let draggedLayerPath: string | null = null;
  const rootDrop = document.createElement('div');
  rootDrop.className = 'layer-root-drop';
  rootDrop.hidden = true;
  rootDrop.textContent = '松开以移出分组至根画布 <svg>';
  rootDrop.addEventListener('dragover', (ev) => {
    if (!draggedLayerPath) return;
    ev.preventDefault();
    rootDrop.dataset.drop = 'inside';
  });
  rootDrop.addEventListener('dragleave', () => {
    delete rootDrop.dataset.drop;
  });
  rootDrop.addEventListener('drop', (ev) => {
    ev.preventDefault();
    delete rootDrop.dataset.drop;
    rootDrop.hidden = true;
    if (draggedLayerPath) {
      const src = draggedLayerPath;
      draggedLayerPath = null;
      moveLayerByPath(src, '', 'root-end');
    }
  });
  pane.append(rootDrop);

  // Bounded scrollable tree viewport + studio hierarchy rows
  const treeViewport = document.createElement('div');
  treeViewport.className = 'layer-tree-viewport';
  treeViewport.dataset.hasSelection = String(Boolean(selectedEntry));
  const tree = document.createElement('div');
  tree.className = 'layer-tree';
  tree.setAttribute('role', 'tree');

  if (entries.length === 0) {
    const p = document.createElement('p');
    p.className = 'layer-empty';
    p.textContent = svg ? '当前 SVG 没有可渲染图层节点' : '正在解析 SVG 图层结构…';
    tree.append(p);
  } else {
    const query = st.layerFilter.trim().toLowerCase();
    const visibleBySearch = new Set<string>();
    if (query) {
      for (const e of entries) {
        if (
          e.id.toLowerCase().includes(query) ||
          e.label.toLowerCase().includes(query) ||
          e.tag.includes(query)
        ) {
          visibleBySearch.add(e.path);
          let cur = e.parentPath;
          while (cur) {
            visibleBySearch.add(cur);
            cur = entryByPath.get(cur)?.parentPath || '';
          }
        }
      }
    }

    const isAncestorCollapsed = (entry: LiveLayerEntry): boolean => {
      if (query) return false;
      let cur = entry.parentPath;
      while (cur) {
        const pe = entryByPath.get(cur);
        if (pe && pe.visibleChildCount > 0 && st.collapsedLayers.has(cur)) return true;
        cur = pe?.parentPath || '';
      }
      return false;
    };

    const collectAncestorKeys = (entry: LiveLayerEntry): string[] => {
      const keys: string[] = [];
      let cur = entry.parentPath;
      while (cur) {
        const pe = entryByPath.get(cur);
        if (!pe) break;
        keys.push(pe.key);
        if (pe.id) keys.push(pe.id);
        cur = pe.parentPath;
      }
      return keys;
    };

    const isAncestorHidden = (entry: LiveLayerEntry): boolean => {
      let cur = entry.parentPath;
      while (cur) {
        const pe = entryByPath.get(cur);
        if (pe && pe.currentlyHidden) return true;
        cur = pe?.parentPath || '';
      }
      return false;
    };

    const selectedBranchPrefix = selectedEntry ? selectedEntry.path : '';
    let shownCount = 0;
    for (const entry of entries) {
      if (query && !visibleBySearch.has(entry.path)) continue;
      if (isAncestorCollapsed(entry)) continue;
      shownCount += 1;

      const isSelected = selectedEntry?.path === entry.path;
      const isSelectedAncestor = Boolean(
        selectedBranchPrefix &&
          selectedBranchPrefix !== entry.path &&
          selectedBranchPrefix.startsWith(entry.path + '.')
      );
      const ancestorHidden = isAncestorHidden(entry);
      const effectivelyHidden = entry.currentlyHidden || ancestorHidden;

      const row = document.createElement('div');
      row.className = 'layer-node';
      row.setAttribute('role', 'treeitem');
      row.draggable = !isAssembly && !node.locked;
      row.dataset.layerPath = entry.path;
      row.dataset.kind = entry.isGroup ? 'group' : 'shape';
      row.dataset.selected = String(isSelected);
      row.dataset.branch = String(isSelectedAncestor);
      row.dataset.dimmed = String(effectivelyHidden);

      row.addEventListener('click', () => {
        if (isSelected) {
          st.selectedLayerPath = null;
          st.selectedLayerOrigId = null;
        } else {
          st.selectedLayerPath = entry.path;
          st.selectedLayerOrigId = entry.key.startsWith('path:') ? null : entry.key;
        }
        syncSelectedLayerHighlight(node);
        renderInspector();
      });

      row.addEventListener('dragstart', (ev) => {
        draggedLayerPath = entry.path;
        if (entry.depth > 0) rootDrop.hidden = false;
        ev.dataTransfer?.setData('text/plain', entry.path);
        if (ev.dataTransfer) ev.dataTransfer.effectAllowed = 'move';
      });
      row.addEventListener('dragend', () => {
        draggedLayerPath = null;
        rootDrop.hidden = true;
        for (const el of Array.from(tree.querySelectorAll<HTMLElement>('.layer-node'))) {
          delete el.dataset.drop;
        }
        delete rootDrop.dataset.drop;
      });
      row.addEventListener('dragover', (ev) => {
        if (!draggedLayerPath || draggedLayerPath === entry.path) return;
        if (isSameOrDescendantPath(draggedLayerPath, entry.path)) return;
        ev.preventDefault();
        const rect = row.getBoundingClientRect();
        const ratio = (ev.clientY - rect.top) / Math.max(1, rect.height);
        if (entry.isGroup && ratio > 0.25 && ratio < 0.75) {
          row.dataset.drop = 'inside';
        } else {
          row.dataset.drop = ratio <= 0.5 ? 'before' : 'after';
        }
      });
      row.addEventListener('dragleave', () => {
        delete row.dataset.drop;
      });
      row.addEventListener('drop', (ev) => {
        ev.preventDefault();
        const mode = row.dataset.drop as 'before' | 'after' | 'inside' | undefined;
        delete row.dataset.drop;
        rootDrop.hidden = true;
        if (!draggedLayerPath || !mode) return;
        const src = draggedLayerPath;
        draggedLayerPath = null;
        moveLayerByPath(src, entry.path, mode);
      });

      // Left hierarchy cluster: indent guide rails + caret + semantic icon + title
      const leftCluster = document.createElement('div');
      leftCluster.className = 'layer-left-cluster';

      if (entry.depth > 0) {
        const rails = document.createElement('span');
        rails.className = 'layer-indent-rails';
        rails.setAttribute('aria-hidden', 'true');
        for (let d = 0; d < entry.depth; d += 1) {
          const guide = document.createElement('span');
          guide.className = 'layer-indent-guide';
          rails.append(guide);
        }
        leftCluster.append(rails);
      }

      const hasVisibleChildren = entry.visibleChildCount > 0;
      const isCollapsed = !query && st.collapsedLayers.has(entry.path);
      if (hasVisibleChildren) {
        const caret = document.createElement('button');
        caret.type = 'button';
        caret.className = 'layer-caret';
        caret.setAttribute('aria-expanded', String(!isCollapsed));
        caret.setAttribute('aria-label', isCollapsed ? '展开子图层' : '折叠子图层');
        caret.append(makeSvgIcon('chevron'));
        caret.addEventListener('click', (ev) => {
          ev.stopPropagation();
          if (st.collapsedLayers.has(entry.path)) st.collapsedLayers.delete(entry.path);
          else st.collapsedLayers.add(entry.path);
          renderInspector();
        });
        leftCluster.append(caret);
      } else {
        const spacer = document.createElement('span');
        spacer.className = 'layer-caret-spacer';
        leftCluster.append(spacer);
      }

      const typeIcon = document.createElement('span');
      typeIcon.className = 'layer-type-icon';
      typeIcon.dataset.kind = entry.isGroup ? 'group' : 'shape';
      typeIcon.append(makeSvgIcon(entry.isGroup ? 'folder' : 'shape'));
      leftCluster.append(typeIcon);

      const textBox = document.createElement('div');
      textBox.className = 'layer-node-text';
      const lbl = document.createElement('span');
      lbl.className = 'layer-node-label';
      lbl.textContent = entry.label || entry.id || `<${entry.tag}>`;
      textBox.append(lbl);
      if (entry.label && entry.id && entry.label !== entry.id) {
        const idEl = document.createElement('span');
        idEl.className = 'layer-node-id';
        idEl.textContent = '#' + entry.id;
        textBox.append(idEl);
      }
      if (entry.hasPivot) {
        const pivotTag = document.createElement('span');
        pivotTag.className = 'layer-micro-tag';
        pivotTag.dataset.tone = 'pivot';
        pivotTag.textContent = '枢轴';
        textBox.append(pivotTag);
      }
      if (entry.sourceHidden) {
        const srcHiddenTag = document.createElement('span');
        srcHiddenTag.className = 'layer-micro-tag';
        srcHiddenTag.dataset.tone = 'muted';
        srcHiddenTag.textContent = '默隐';
        textBox.append(srcHiddenTag);
      }
      if (hasVisibleChildren && isCollapsed) {
        const countBadge = document.createElement('span');
        countBadge.className = 'layer-count-badge';
        countBadge.textContent = String(
          st.showShapeNodes ? entry.childTotalCount : entry.childGroupCount
        );
        textBox.append(countBadge);
      }
      if (hasVisibleChildren) {
        textBox.addEventListener('dblclick', (ev) => {
          ev.stopPropagation();
          if (st.collapsedLayers.has(entry.path)) st.collapsedLayers.delete(entry.path);
          else st.collapsedLayers.add(entry.path);
          renderInspector();
        });
      }
      leftCluster.append(textBox);

      // Right-pinned vertical column: hover Z-ops + Solo + Eye (always vertically aligned!)
      const rightCol = document.createElement('div');
      rightCol.className = 'layer-right-col';

      const miniOps = document.createElement('div');
      miniOps.className = 'layer-row-mini-ops';
      const downBtn = document.createElement('button');
      downBtn.type = 'button';
      downBtn.className = 'layer-mini-op';
      downBtn.textContent = '↓';
      downBtn.dataset.tooltip = '向背景退一层';
      downBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        reorderSiblingZ(entry, 'down');
      });
      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'layer-mini-op';
      upBtn.textContent = '↑';
      upBtn.dataset.tooltip = '向前景提一层';
      upBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        reorderSiblingZ(entry, 'up');
      });
      miniOps.append(downBtn, upBtn);

      const isSolo =
        st.soloLayerId === entry.key || Boolean(entry.id && st.soloLayerId === entry.id);
      const soloBtn = document.createElement('button');
      soloBtn.type = 'button';
      soloBtn.className = 'layer-solo-btn';
      soloBtn.setAttribute('aria-pressed', String(isSolo));
      soloBtn.textContent = '独显';
      soloBtn.dataset.tooltip = isSolo ? '退出独显' : '仅显示该图层分支';
      soloBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        st.soloLayerId = isSolo ? null : entry.key;
        applyNodeQaVisuals(node);
        renderInspector();
      });

      const isVisible = !entry.currentlyHidden;
      const eyeBtn = document.createElement('button');
      eyeBtn.type = 'button';
      eyeBtn.className = 'layer-eye-btn';
      eyeBtn.setAttribute('aria-pressed', String(isVisible));
      eyeBtn.setAttribute('aria-label', isVisible ? '隐藏图层' : '显示图层');
      eyeBtn.dataset.tooltip =
        ancestorHidden && isVisible
          ? '父分组已隐藏（点击直接展开显示）'
          : isVisible
            ? '点击隐藏该图层'
            : '点击重新显示该图层';
      eyeBtn.append(makeSvgIcon(isVisible && !ancestorHidden ? 'eye' : 'eyeOff'));
      eyeBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        flipLayerVisibility(st, {
          key: entry.key,
          origId: entry.key.startsWith('path:') ? undefined : entry.key,
          ancestorKeys: collectAncestorKeys(entry),
          currentlyHidden: entry.currentlyHidden || ancestorHidden,
          controls: node.spec?.controls,
        });
        applyNodeQaVisuals(node);
        renderInspector();
      });

      if (!isAssembly) rightCol.append(miniOps);
      rightCol.append(soloBtn, eyeBtn);

      row.addEventListener('pointerenter', () => {
        entry.el.setAttribute('data-qa-highlight', 'true');
      });
      row.addEventListener('pointerleave', () => {
        entry.el.removeAttribute('data-qa-highlight');
      });

      row.append(leftCluster, rightCol);
      tree.append(row);
    }

    if (shownCount === 0) {
      const empty = document.createElement('p');
      empty.className = 'layer-empty';
      empty.textContent = '没有匹配的图层';
      tree.append(empty);
    }
  }
  treeViewport.append(tree);
  pane.append(treeViewport);

  // ── Selected Layer Full Property Inspector (Ownership, Z-Order, Coords, Styles) ──
  if (selectedEntry) {
    const sel = selectedEntry;
    const card = document.createElement('section');
    card.className = 'layer-props-card';
    card.setAttribute('aria-label', '图层属性编辑');
    const selRef = captureStableLayerRef(sel, domContentHash);

    // Card Header + Structural Ops (Wrap Group / Ungroup / Duplicate / Delete)
    const head = document.createElement('div');
    head.className = 'layer-props-head';
    const titleBox = document.createElement('div');
    titleBox.className = 'layer-props-title';
    const badge = document.createElement('span');
    badge.className = 'layer-tag-badge';
    badge.dataset.tag = sel.tag;
    badge.textContent = sel.tag;
    const nameSpan = document.createElement('span');
    nameSpan.textContent = sel.label || sel.id || `<${sel.tag}>`;
    titleBox.append(badge, nameSpan);

    const actBox = document.createElement('div');
    actBox.className = 'layer-props-actions';

    const wrapBtn = document.createElement('button');
    wrapBtn.type = 'button';
    wrapBtn.className = 'layer-mini-chip';
    wrapBtn.textContent = '编组';
    wrapBtn.title = '用新 <g> 包裹当前图层';
    wrapBtn.addEventListener('click', () => {
      const gid = `group_${Date.now().toString(36).slice(-5)}`;
      void mutateArtboardSvg(
        node,
        (svgEl, xmlDoc, liveContentHash) => {
          const el = resolveStableLayerElement(svgEl, selRef, liveContentHash);
          if (!el || !el.parentNode) return false;
          const g = xmlDoc.createElementNS('http://www.w3.org/2000/svg', 'g');
          g.setAttribute('id', gid);
          g.setAttribute('data-label', (sel.label || sel.id || '图层') + ' 组');
          el.parentNode.insertBefore(g, el);
          g.appendChild(el);
          return { changed: true, focusOrigId: gid };
        },
        `已编组为 #${gid}`
      );
    });
    actBox.append(wrapBtn);

    if (sel.isGroup && sel.childTotalCount > 0) {
      const ungroupBtn = document.createElement('button');
      ungroupBtn.type = 'button';
      ungroupBtn.className = 'layer-mini-chip';
      ungroupBtn.textContent = '解组';
      ungroupBtn.title = '释放子图层至父级并移除当前 <g>';
      ungroupBtn.addEventListener('click', () => {
        void mutateArtboardSvg(
          node,
          (svgEl, _xmlDoc, liveContentHash) => {
            const el = resolveStableLayerElement(svgEl, selRef, liveContentHash);
            if (!el || !el.parentNode) return false;
            const parent = el.parentNode;
            while (el.firstChild) parent.insertBefore(el.firstChild, el);
            parent.removeChild(el);
            return { changed: true, focusOrigId: null, focusPath: null };
          },
          '已解组释放子图层'
        );
      });
      actBox.append(ungroupBtn);
    }

    const dupBtn = document.createElement('button');
    dupBtn.type = 'button';
    dupBtn.className = 'layer-mini-chip';
    dupBtn.textContent = '复制';
    dupBtn.addEventListener('click', () => {
      const copyId = `${sel.id || sel.tag}_copy_${Date.now().toString(36).slice(-4)}`;
      void mutateArtboardSvg(
        node,
        (svgEl, _xmlDoc, liveContentHash) => {
          const el = resolveStableLayerElement(svgEl, selRef, liveContentHash);
          if (!el || !el.parentNode) return false;
          const clone = el.cloneNode(true) as Element;
          clone.setAttribute('id', copyId);
          if (clone.hasAttribute('data-label')) {
            clone.setAttribute('data-label', clone.getAttribute('data-label') + ' 副本');
          }
          // Strip duplicate child IDs to avoid collisions
          for (const sub of Array.from(clone.querySelectorAll('[id]'))) {
            sub.setAttribute(
              'id',
              `${sub.getAttribute('id')}_c${Date.now().toString(36).slice(-3)}`
            );
          }
          el.parentNode.insertBefore(clone, el.nextSibling);
          return { changed: true, focusOrigId: copyId };
        },
        '已复制图层'
      );
    });
    actBox.append(dupBtn);

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'layer-mini-chip danger';
    delBtn.textContent = '删除';
    delBtn.addEventListener('click', () => {
      void mutateArtboardSvg(
        node,
        (svgEl, _xmlDoc, liveContentHash) => {
          const el = resolveStableLayerElement(svgEl, selRef, liveContentHash);
          if (!el || !el.parentNode) return false;
          el.parentNode.removeChild(el);
          return { changed: true, focusOrigId: null, focusPath: null };
        },
        '已删除图层'
      );
    });
    actBox.append(delBtn);

    const closeDrawerBtn = document.createElement('button');
    closeDrawerBtn.type = 'button';
    closeDrawerBtn.className = 'svg-icon-btn';
    closeDrawerBtn.dataset.tooltip = '收起属性面板';
    closeDrawerBtn.setAttribute('aria-label', '收起属性面板');
    closeDrawerBtn.append(makeSvgIcon('close'));
    closeDrawerBtn.addEventListener('click', () => {
      st.selectedLayerPath = null;
      st.selectedLayerOrigId = null;
      syncSelectedLayerHighlight(node);
      renderInspector();
    });
    actBox.append(closeDrawerBtn);

    head.append(titleBox, actBox);
    card.append(head);

    // ① Ownership (Parent Group) & Z-Order Hierarchy
    const hierGrp = document.createElement('div');
    hierGrp.className = 'layer-props-group';
    const hierLbl = document.createElement('div');
    hierLbl.className = 'layer-props-label';
    hierLbl.innerHTML = `<span>所属父级 &amp; 层级顺序</span><span>第 ${sel.siblingIndex + 1} / ${sel.siblingCount} 层</span>`;
    hierGrp.append(hierLbl);

    const parentSel = document.createElement('select');
    parentSel.className = 'layer-select';
    parentSel.setAttribute('aria-label', '所属父级分组');
    const rootOpt = document.createElement('option');
    rootOpt.value = '';
    rootOpt.textContent = '<svg> 根画布（顶层）';
    rootOpt.selected = sel.parentPath === '';
    parentSel.append(rootOpt);
    for (const ge of groupEntries) {
      if (isSameOrDescendantPath(sel.path, ge.path)) continue;
      const opt = document.createElement('option');
      opt.value = ge.path;
      opt.textContent = `${'  '.repeat(ge.depth)}└ ${ge.label || ge.id || '<g>'}`;
      opt.selected = ge.path === sel.parentPath;
      parentSel.append(opt);
    }
    parentSel.addEventListener('change', () => {
      const dest = parentSel.value;
      if (dest === sel.parentPath) return;
      if (!dest) moveLayerByPath(sel.path, '', 'root-end');
      else moveLayerByPath(sel.path, dest, 'inside');
    });
    hierGrp.append(parentSel);
    mountCustomSelect(parentSel, { block: true });

    const zRow = document.createElement('div');
    zRow.className = 'layer-zorder-row';
    const zBtns: Array<['bottom' | 'down' | 'up' | 'top', string, boolean]> = [
      ['bottom', '置底', sel.siblingIndex <= 0],
      ['down', '下移', sel.siblingIndex <= 0],
      ['up', '上移', sel.siblingIndex >= sel.siblingCount - 1],
      ['top', '置顶', sel.siblingIndex >= sel.siblingCount - 1],
    ];
    for (const [dir, label, disabled] of zBtns) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'layer-mini-chip';
      b.textContent = label;
      b.disabled = disabled;
      b.addEventListener('click', () => reorderSiblingZ(sel, dir));
      zRow.append(b);
    }
    hierGrp.append(zRow);

    // Rename (data-label & #id)
    const idGrid = document.createElement('div');
    idGrid.className = 'layer-props-grid2';
    const mkTextField = (
      label: string,
      val: string,
      placeholder: string,
      onCommit: (next: string) => void
    ) => {
      const wrap = document.createElement('label');
      wrap.className = 'layer-num-field';
      const sp = document.createElement('span');
      sp.textContent = label;
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.className = 'layer-text-input';
      inp.value = val;
      inp.placeholder = placeholder;
      inp.addEventListener('change', () => onCommit(inp.value.trim()));
      inp.addEventListener('keydown', (ke) => {
        ke.stopPropagation();
        if (ke.key === 'Enter') inp.blur();
      });
      wrap.append(sp, inp);
      return wrap;
    };
    idGrid.append(
      mkTextField('显示名称', sel.label, '可选 data-label', (next) => {
        void mutateArtboardSvg(node, (svgEl, _xmlDoc, liveContentHash) => {
          const el = resolveStableLayerElement(svgEl, selRef, liveContentHash);
          if (!el) return false;
          if (next) el.setAttribute('data-label', next);
          else el.removeAttribute('data-label');
          return { changed: true, focusOrigId: sel.id || null, focusPath: sel.path };
        });
      }),
      mkTextField('节点 ID (#id)', sel.id, '无 ID', (next) => {
        if (next.includes('--')) {
          showToast('节点 ID 不能包含保留分隔符 "--"');
          renderInspector();
          return;
        }
        if (next === sel.id) return;
        void mutateArtboardSvg(node, (svgEl, _xmlDoc, liveContentHash) => {
          const el = resolveStableLayerElement(svgEl, selRef, liveContentHash);
          if (!el) return false;
          if (next && svgEl.querySelector(`[id="${CSS.escape(next)}"]`)) {
            showToast(`节点 ID #${next} 已存在`);
            return false;
          }
          const prevId = el.getAttribute('id') || sel.id;
          if (next) el.setAttribute('id', next);
          else el.removeAttribute('id');
          const allSvgEls =
            prevId && next ? [svgEl, ...Array.from(svgEl.querySelectorAll('*'))] : [];
          if (prevId && next) {
            rewriteSvgReferencesForIdRename(svgEl, prevId, next);
          }
          const specRewrite =
            prevId && next && node.spec?.source === 'explicit'
              ? rewriteSpecLayerId(
                  node.spec,
                  prevId,
                  next,
                  buildCaseInsensitiveRenameMapper(prevId, next, allSvgEls)
                )
              : undefined;
          return {
            changed: true,
            focusOrigId: next || null,
            focusPath: sel.path,
            ...(specRewrite ? { nextSpec: specRewrite.spec } : {}),
          };
        });
      })
    );
    hierGrp.append(idGrid);
    card.append(hierGrp);

    // ② Position, Transform, Geometry & Pivot
    const tfGrp = document.createElement('div');
    tfGrp.className = 'layer-props-group';
    const tf = parseLayerTransform(sel.el);
    const tfLbl = document.createElement('div');
    tfLbl.className = 'layer-props-label';
    const tfTitle = document.createElement('span');
    tfTitle.textContent = '位置与变换 (Transform)';
    const resetTfBtn = document.createElement('button');
    resetTfBtn.type = 'button';
    resetTfBtn.className = 'layer-mini-chip';
    resetTfBtn.textContent = '归零';
    resetTfBtn.addEventListener('click', () => {
      void mutateArtboardSvg(node, (svgEl, _xmlDoc, liveContentHash) => {
        const el = resolveStableLayerElement(svgEl, selRef, liveContentHash);
        if (!el) return false;
        el.removeAttribute('transform');
        return { changed: true, focusOrigId: sel.id || null, focusPath: sel.path };
      });
    });
    tfLbl.append(tfTitle, resetTfBtn);
    tfGrp.append(tfLbl);

    const applyLiveTf = () => {
      const str = formatLayerTransform(tf);
      if (str) sel.el.setAttribute('transform', str);
      else sel.el.removeAttribute('transform');
    };
    const commitTf = () => {
      const str = formatLayerTransform(tf);
      void mutateArtboardSvg(node, (svgEl, _xmlDoc, liveContentHash) => {
        const el = resolveStableLayerElement(svgEl, selRef, liveContentHash);
        if (!el) return false;
        if (str) el.setAttribute('transform', str);
        else el.removeAttribute('transform');
        return { changed: true, focusOrigId: sel.id || null, focusPath: sel.path };
      });
    };

    const mkNumField = (
      label: string,
      value: number,
      step: number,
      onInput: (v: number) => void,
      onCommit: (v: number) => void
    ) => {
      const wrap = document.createElement('label');
      wrap.className = 'layer-num-field';
      const sp = document.createElement('span');
      sp.textContent = label;
      const inp = document.createElement('input');
      inp.type = 'number';
      inp.step = String(step);
      inp.value = String(Math.round(value * 1000) / 1000);
      inp.addEventListener('input', () => {
        const v = Number(inp.value);
        if (Number.isFinite(v)) onInput(v);
      });
      inp.addEventListener('change', () => {
        const v = Number(inp.value);
        if (Number.isFinite(v)) onCommit(v);
      });
      inp.addEventListener('keydown', (ke) => {
        ke.stopPropagation();
        if (ke.key === 'Enter') inp.blur();
      });
      wrap.append(sp, inp);
      return wrap;
    };

    const tfRow1 = document.createElement('div');
    tfRow1.className = 'layer-props-grid3';
    tfRow1.append(
      mkNumField(
        '位置 X',
        tf.tx,
        1,
        (v) => {
          tf.tx = v;
          applyLiveTf();
        },
        (v) => {
          tf.tx = v;
          commitTf();
        }
      ),
      mkNumField(
        '位置 Y',
        tf.ty,
        1,
        (v) => {
          tf.ty = v;
          applyLiveTf();
        },
        (v) => {
          tf.ty = v;
          commitTf();
        }
      ),
      mkNumField(
        '旋转 °',
        tf.rot,
        1,
        (v) => {
          tf.rot = v;
          applyLiveTf();
        },
        (v) => {
          tf.rot = v;
          commitTf();
        }
      )
    );
    const tfRow2 = document.createElement('div');
    tfRow2.className = 'layer-props-grid2';
    tfRow2.append(
      mkNumField(
        '缩放 X',
        tf.sx,
        0.05,
        (v) => {
          tf.sx = v;
          applyLiveTf();
        },
        (v) => {
          tf.sx = v;
          commitTf();
        }
      ),
      mkNumField(
        '缩放 Y',
        tf.sy,
        0.05,
        (v) => {
          tf.sy = v;
          applyLiveTf();
        },
        (v) => {
          tf.sy = v;
          commitTf();
        }
      )
    );
    tfGrp.append(tfRow1, tfRow2);

    // Native Geometry Coordinates for primitive elements (<rect>, <circle>, <ellipse>, <line>, <text>, <use>)
    const geomMap: Record<string, Array<[string, string]>> = {
      rect: [
        ['x', 'x'],
        ['y', 'y'],
        ['width', '宽'],
        ['height', '高'],
        ['rx', '圆角'],
      ],
      use: [
        ['x', 'x'],
        ['y', 'y'],
        ['width', '宽'],
        ['height', '高'],
      ],
      circle: [
        ['cx', '圆心 X'],
        ['cy', '圆心 Y'],
        ['r', '半径'],
      ],
      ellipse: [
        ['cx', '圆心 X'],
        ['cy', '圆心 Y'],
        ['rx', '横半径'],
        ['ry', '纵半径'],
      ],
      line: [
        ['x1', 'x1'],
        ['y1', 'y1'],
        ['x2', 'x2'],
        ['y2', 'y2'],
      ],
      text: [
        ['x', 'x'],
        ['y', 'y'],
        ['font-size', '字号'],
      ],
    };
    const geomAttrs = geomMap[sel.tag];
    if (geomAttrs) {
      const gLbl = document.createElement('div');
      gLbl.className = 'layer-props-label';
      gLbl.textContent = `原生几何坐标 (<${sel.tag}>)`;
      tfGrp.append(gLbl);
      const gGrid = document.createElement('div');
      gGrid.className = geomAttrs.length >= 3 ? 'layer-props-grid3' : 'layer-props-grid2';
      for (const [attrName, attrLabel] of geomAttrs) {
        const curNum = Number(sel.el.getAttribute(attrName) || 0) || 0;
        gGrid.append(
          mkNumField(
            attrLabel,
            curNum,
            1,
            (v) => sel.el.setAttribute(attrName, String(v)),
            (v) => {
              void mutateArtboardSvg(node, (svgEl, _xmlDoc, liveContentHash) => {
                const el = resolveStableLayerElement(svgEl, selRef, liveContentHash);
                if (!el) return false;
                el.setAttribute(attrName, String(v));
                return { changed: true, focusOrigId: sel.id || null, focusPath: sel.path };
              });
            }
          )
        );
      }
      tfGrp.append(gGrid);
    }

    // Pivot coordinates (data-pivot="px py")
    const pivotRaw = (sel.el.getAttribute('data-pivot') || '').trim();
    const pivotNums = pivotRaw ? pivotRaw.split(/[\s,]+/).map(Number) : [];
    const hasPivot = pivotNums.length >= 2 && pivotNums.every(Number.isFinite);
    const pvLbl = document.createElement('div');
    pvLbl.className = 'layer-props-label';
    const pvTitle = document.createElement('span');
    pvTitle.textContent = '旋转枢轴 (data-pivot)';
    const pvBtns = document.createElement('div');
    pvBtns.style.display = 'flex';
    pvBtns.style.gap = '4px';
    const pvCenterBtn = document.createElement('button');
    pvCenterBtn.type = 'button';
    pvCenterBtn.className = 'layer-mini-chip';
    pvCenterBtn.textContent = '取中心';
    pvCenterBtn.addEventListener('click', () => {
      try {
        const bb = (sel.el as SVGGraphicsElement).getBBox();
        const cx = Math.round((bb.x + bb.width / 2) * 10) / 10;
        const cy = Math.round((bb.y + bb.height / 2) * 10) / 10;
        void mutateArtboardSvg(
          node,
          (svgEl, _xmlDoc, liveContentHash) => {
            const el = resolveStableLayerElement(svgEl, selRef, liveContentHash);
            if (!el) return false;
            el.setAttribute('data-pivot', `${cx} ${cy}`);
            return { changed: true, focusOrigId: sel.id || null, focusPath: sel.path };
          },
          `已设置枢轴 (${cx}, ${cy})`
        );
      } catch {
        showToast('无法获取当前图层的包围盒中心');
      }
    });
    pvBtns.append(pvCenterBtn);
    if (hasPivot) {
      const pvClr = document.createElement('button');
      pvClr.type = 'button';
      pvClr.className = 'layer-mini-chip';
      pvClr.textContent = '清除';
      pvClr.addEventListener('click', () => {
        void mutateArtboardSvg(node, (svgEl, _xmlDoc, liveContentHash) => {
          const el = resolveStableLayerElement(svgEl, selRef, liveContentHash);
          if (!el) return false;
          el.removeAttribute('data-pivot');
          return { changed: true, focusOrigId: sel.id || null, focusPath: sel.path };
        });
      });
      pvBtns.append(pvClr);
    }
    pvLbl.append(pvTitle, pvBtns);
    tfGrp.append(pvLbl);

    let curPx = hasPivot ? pivotNums[0] : 0;
    let curPy = hasPivot ? pivotNums[1] : 0;
    const pvGrid = document.createElement('div');
    pvGrid.className = 'layer-props-grid2';
    const commitPivot = () => {
      void mutateArtboardSvg(node, (svgEl, _xmlDoc, liveContentHash) => {
        const el = resolveStableLayerElement(svgEl, selRef, liveContentHash);
        if (!el) return false;
        el.setAttribute('data-pivot', `${curPx} ${curPy}`);
        return { changed: true, focusOrigId: sel.id || null, focusPath: sel.path };
      });
    };
    pvGrid.append(
      mkNumField(
        '枢轴 X',
        curPx,
        0.5,
        (v) => {
          curPx = v;
        },
        (v) => {
          curPx = v;
          commitPivot();
        }
      ),
      mkNumField(
        '枢轴 Y',
        curPy,
        0.5,
        (v) => {
          curPy = v;
        },
        (v) => {
          curPy = v;
          commitPivot();
        }
      )
    );
    tfGrp.append(pvGrid);
    card.append(tfGrp);

    // ③ Style & Appearance (Fill, Stroke, Stroke-Width, Opacity, Blend Mode, Source Display)
    const stGrp = document.createElement('div');
    stGrp.className = 'layer-props-group';
    const stLbl = document.createElement('div');
    stLbl.className = 'layer-props-label';
    stLbl.textContent = '样式与外观 (Style)';
    stGrp.append(stLbl);

    const mkColorEditor = (attr: 'fill' | 'stroke', title: string) => {
      const curVal = readStyleOrAttr(sel.el, attr);
      const row = document.createElement('div');
      row.className = 'layer-color-row';
      const tag = document.createElement('span');
      tag.style.fontSize = '10.5px';
      tag.style.color = 'var(--ink-secondary)';
      tag.style.minWidth = '30px';
      tag.textContent = title;
      const swatch = document.createElement('input');
      swatch.type = 'color';
      swatch.className = 'layer-color-swatch';
      swatch.value = normalizeColorForPicker(curVal, attr === 'fill' ? '#60a5fa' : '#0f172a');
      const hexInp = document.createElement('input');
      hexInp.type = 'text';
      hexInp.className = 'layer-text-input';
      hexInp.value = curVal;
      hexInp.placeholder = '继承 / none / #hex';
      const setColor = (val: string | null, commit: boolean) => {
        if (val === null) {
          sel.el.removeAttribute(attr);
          writeInlineStyleProp(sel.el, attr, null);
        } else {
          sel.el.setAttribute(attr, val);
        }
        if (commit) {
          void mutateArtboardSvg(node, (svgEl, _xmlDoc, liveContentHash) => {
            const el = resolveStableLayerElement(svgEl, selRef, liveContentHash);
            if (!el) return false;
            if (val === null) {
              el.removeAttribute(attr);
              writeInlineStyleProp(el, attr, null);
            } else {
              el.setAttribute(attr, val);
              writeInlineStyleProp(el, attr, null);
            }
            return { changed: true, focusOrigId: sel.id || null, focusPath: sel.path };
          });
        }
      };
      swatch.addEventListener('input', () => {
        hexInp.value = swatch.value;
        setColor(swatch.value, false);
      });
      swatch.addEventListener('change', () => setColor(swatch.value, true));
      hexInp.addEventListener('change', () => {
        const v = hexInp.value.trim();
        setColor(v || null, true);
      });
      hexInp.addEventListener('keydown', (ke) => {
        ke.stopPropagation();
        if (ke.key === 'Enter') hexInp.blur();
      });
      const noneBtn = document.createElement('button');
      noneBtn.type = 'button';
      noneBtn.className = 'layer-mini-chip';
      noneBtn.textContent = '无';
      noneBtn.setAttribute('aria-pressed', String(curVal === 'none'));
      noneBtn.addEventListener('click', () => setColor('none', true));
      const clrBtn = document.createElement('button');
      clrBtn.type = 'button';
      clrBtn.className = 'layer-mini-chip';
      clrBtn.textContent = '继承';
      clrBtn.addEventListener('click', () => setColor(null, true));
      row.append(tag, swatch, hexInp, noneBtn, clrBtn);
      return row;
    };

    stGrp.append(mkColorEditor('fill', '填充'), mkColorEditor('stroke', '描边'));

    // Stroke-width + Opacity sliders
    const swCur = Number(readStyleOrAttr(sel.el, 'stroke-width') || 0) || 0;
    const swRow = document.createElement('div');
    swRow.className = 'slider-row';
    const swTag = document.createElement('span');
    swTag.textContent = '线宽';
    const swRng = document.createElement('input');
    swRng.type = 'range';
    swRng.min = '0';
    swRng.max = '24';
    swRng.step = '0.5';
    swRng.value = String(swCur);
    const swVal = document.createElement('span');
    swVal.className = 'slider-val';
    swVal.textContent = swCur > 0 ? `${swCur}px` : '默认';
    swRng.addEventListener('input', () => {
      const v = Number(swRng.value);
      swVal.textContent = v > 0 ? `${v}px` : '默认';
      if (v > 0) sel.el.setAttribute('stroke-width', String(v));
      else sel.el.removeAttribute('stroke-width');
    });
    swRng.addEventListener('change', () => {
      const v = Number(swRng.value);
      void mutateArtboardSvg(node, (svgEl, _xmlDoc, liveContentHash) => {
        const el = resolveStableLayerElement(svgEl, selRef, liveContentHash);
        if (!el) return false;
        if (v > 0) el.setAttribute('stroke-width', String(v));
        else el.removeAttribute('stroke-width');
        writeInlineStyleProp(el, 'stroke-width', null);
        return { changed: true, focusOrigId: sel.id || null, focusPath: sel.path };
      });
    });
    swRow.append(swTag, swRng, swVal);
    stGrp.append(swRow);

    const opAttr = readStyleOrAttr(sel.el, 'opacity');
    const opCur =
      opAttr !== '' && Number.isFinite(Number(opAttr)) ? Math.round(Number(opAttr) * 100) : 100;
    const opRow = document.createElement('div');
    opRow.className = 'slider-row';
    const opTag = document.createElement('span');
    opTag.textContent = '不透明';
    const opRng = document.createElement('input');
    opRng.type = 'range';
    opRng.min = '0';
    opRng.max = '100';
    opRng.step = '1';
    opRng.value = String(opCur);
    const opVal = document.createElement('span');
    opVal.className = 'slider-val';
    opVal.textContent = `${opCur}%`;
    opRng.addEventListener('input', () => {
      const v = Number(opRng.value);
      opVal.textContent = `${v}%`;
      sel.el.setAttribute('opacity', String(Number((v / 100).toFixed(2))));
    });
    opRng.addEventListener('change', () => {
      const v = Number(opRng.value);
      void mutateArtboardSvg(node, (svgEl, _xmlDoc, liveContentHash) => {
        const el = resolveStableLayerElement(svgEl, selRef, liveContentHash);
        if (!el) return false;
        if (v >= 100) el.removeAttribute('opacity');
        else el.setAttribute('opacity', String(Number((v / 100).toFixed(2))));
        writeInlineStyleProp(el, 'opacity', null);
        return { changed: true, focusOrigId: sel.id || null, focusPath: sel.path };
      });
    });
    opRow.append(opTag, opRng, opVal);
    stGrp.append(opRow);

    // Blend mode + Persistent display toggle
    const bmGrid = document.createElement('div');
    bmGrid.className = 'layer-props-grid2';
    const curBlend = readStyleOrAttr(sel.el, 'mix-blend-mode') || 'normal';
    const blendSel = document.createElement('select');
    blendSel.className = 'layer-select';
    blendSel.setAttribute('aria-label', '混合模式');
    for (const bm of [
      'normal',
      'multiply',
      'screen',
      'overlay',
      'darken',
      'lighten',
      'color-dodge',
      'soft-light',
    ]) {
      const o = document.createElement('option');
      o.value = bm;
      o.textContent = `混合: ${bm}`;
      o.selected = bm === curBlend;
      blendSel.append(o);
    }
    blendSel.addEventListener('change', () => {
      const v = blendSel.value;
      void mutateArtboardSvg(node, (svgEl, _xmlDoc, liveContentHash) => {
        const el = resolveStableLayerElement(svgEl, selRef, liveContentHash);
        if (!el) return false;
        writeInlineStyleProp(el, 'mix-blend-mode', v === 'normal' ? null : v);
        return { changed: true, focusOrigId: sel.id || null, focusPath: sel.path };
      });
    });

    const dispBtn = document.createElement('button');
    dispBtn.type = 'button';
    dispBtn.className = 'toggle-pill compact';
    dispBtn.setAttribute('aria-pressed', String(!sel.sourceHidden));
    dispBtn.textContent = sel.sourceHidden ? '源码默隐' : '源码默显';
    dispBtn.dataset.tooltip = '将默认显示/隐藏永久写入 SVG 源码（区别于右侧小眼睛临时预览）';
    dispBtn.addEventListener('click', () => {
      const nextHide = !sel.sourceHidden;
      st.hiddenLayers.delete(sel.key);
      st.shownLayers.delete(sel.key);
      if (sel.id && !sel.key.includes('::')) {
        st.hiddenLayers.delete(sel.id);
        st.shownLayers.delete(sel.id);
      }
      void mutateArtboardSvg(node, (svgEl, _xmlDoc, liveContentHash) => {
        const el = resolveStableLayerElement(svgEl, selRef, liveContentHash);
        if (!el) return false;
        if (nextHide) el.setAttribute('display', 'none');
        else {
          el.removeAttribute('display');
          writeInlineStyleProp(el, 'display', null);
        }
        return { changed: true, focusOrigId: sel.id || null, focusPath: sel.path };
      });
    });
    bmGrid.append(blendSel, dispBtn);
    mountCustomSelect(blendSel, { block: true });
    stGrp.append(bmGrid);

    card.append(stGrp);
    if (node.locked || domOutOfSync || isAssembly) {
      const lockNotice = document.createElement('div');
      lockNotice.className = 'qa-hint';
      lockNotice.textContent = isAssembly
        ? '组合画板源文件只读 · 请在「验收 → 组合装配」或源部件中修改'
        : node.locked
          ? '画板已锁定 · 按 Shift+L 解锁后可修改图层属性'
          : '图层正在同步最新 SVG，请稍候再编辑';
      card.prepend(lockNotice);
      for (const ctrl of Array.from(
        card.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>(
          'input, select, button'
        )
      )) {
        ctrl.disabled = true;
      }
    }
    pane.append(card);
  }

  inspectorBody.append(pane);
}
