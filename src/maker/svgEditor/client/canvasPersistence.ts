import type {
  SvgArtboardNode,
  SvgCanvasDocument,
  SvgCanvasEdge,
  SvgCanvasGroup,
  SvgCanvasGuide,
  SvgCanvasItem,
  SvgCanvasSummary,
} from '../model.js';
import {
  apiBase,
  assemblyBaseByNode,
  assemblyDraftNodes,
  assemblyEditGenByNode,
  camera,
  type CanvasMergeConflict,
  dirtyCanvasAssemblyDraftNodes,
  dirtyCanvasBaselines,
  dirtyCanvasConflicts,
  dirtyCanvasDrafts,
  inlineCache,
  qaStates,
  rawSvgCache,
  redoStack,
  runtimes,
  selectedIds,
  setSingleSelection,
  stageCoverId,
  state,
  syncPrimarySelectedId,
  timelinePlayers,
  undoStack,
} from './editorState.js';
import { captureRemoteArtboardFeedback, clearArtboardNotices } from './artboardFeedback.js';
import { apiJson, setStatus, showToast } from './api.js';
import { renderCanvasMenu, setCanvasMenuOpen } from './canvasMenu.js';
import { pluginHost } from './stage.js';
import { cancelCameraAnimation, fitAllNodes, getViewportWorldRect } from './camera.js';
import { emptyTutorialCanvasBtn, newCanvasBtn, openTutorialCanvasBtn, world } from './editorDom.js';
import { syncUndoButtons } from './canvasSelection.js';
import { renderAll, syncSelectionDom } from './editorView.js';
import { clearVectorBlobPool } from './vectorLod.js';
import { resetArtboardLodState } from './artboardView.js';
import { beginCanvasPerformance } from './performanceMetrics.js';
import { publishActiveCanvasView, startActiveCanvasView } from './activeCanvasView.js';

export interface MergeServerCanvasOptions {
  baseDoc?: SvgCanvasDocument;
  updatedNodeIds?: readonly string[];
  addedNodeIds?: readonly string[];
  addedEdgeIds?: readonly string[];
  draftAssemblyNodeIds?: ReadonlySet<string>;
  conflictsOut?: MergeConflict[];
}

type FieldMergeConflict = Omit<CanvasMergeConflict, 'kind'> & {
  kind: 'concurrent-field-edit';
  field: string;
};
type MergeConflict = CanvasMergeConflict | FieldMergeConflict;
const mergeConflicts: Map<string, MergeConflict[]> = dirtyCanvasConflicts;
const PLUGIN_BINDING_FIELDS = ['sceneType', 'pluginId', 'pluginEntry', 'pluginState'] as const;

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  const aRec = a as Record<string, unknown>;
  const bRec = b as Record<string, unknown>;
  const aKeys = Object.keys(aRec).filter((k) => aRec[k] !== undefined);
  const bKeys = Object.keys(bRec).filter((k) => bRec[k] !== undefined);
  if (aKeys.length !== bKeys.length) return false;
  for (const key of aKeys) {
    if (!Object.prototype.hasOwnProperty.call(bRec, key) || !deepEqual(aRec[key], bRec[key])) {
      return false;
    }
  }
  return true;
}

function mergePlainObjectFields<T extends object>(
  baseObj: T | undefined,
  localObj: T,
  remoteObj: T,
  mergeField?: (key: string, base: unknown, local: unknown, remote: unknown) => unknown
): T {
  if (!baseObj && !mergeField) return localObj;
  if (deepEqual(localObj, baseObj)) return structuredClone(remoteObj);
  if (deepEqual(remoteObj, baseObj)) return structuredClone(localObj);
  const baseRec = (baseObj ?? {}) as Record<string, unknown>;
  const localRec = localObj as Record<string, unknown>;
  const remoteRec = remoteObj as Record<string, unknown>;
  const entries: Array<[string, unknown]> = [];
  const keys = new Set([
    ...Object.keys(baseRec),
    ...Object.keys(localRec),
    ...Object.keys(remoteRec),
  ]);
  for (const key of keys) {
    const bVal = Object.getOwnPropertyDescriptor(baseRec, key)?.value;
    const lVal = Object.getOwnPropertyDescriptor(localRec, key)?.value;
    const rVal = Object.getOwnPropertyDescriptor(remoteRec, key)?.value;
    const val = mergeField
      ? mergeField(key, bVal, lVal, rVal)
      : deepEqual(lVal, bVal)
        ? rVal
        : lVal;
    if (val !== undefined) entries.push([key, structuredClone(val)]);
  }
  return Object.fromEntries(entries) as T;
}

function mergeDraftField<T>(
  base: T,
  local: T,
  remote: T,
  field: string,
  report: (field: string) => void,
  recursive: boolean
): T {
  if (deepEqual(base, local)) return remote;
  if (deepEqual(base, remote) || deepEqual(local, remote)) return local;
  const record = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);
  if (recursive && record(local) && record(remote) && (record(base) || base === undefined)) {
    return mergePlainObjectFields(record(base) ? base : undefined, local, remote, (key, b, l, r) =>
      mergeDraftField(b, l, r, field + '.' + key, report, true)
    ) as T;
  }
  report(field);
  return local;
}

function mergeDraftAssembly(
  base: SvgArtboardNode | undefined,
  local: SvgArtboardNode,
  remote: SvgArtboardNode,
  conflicts: MergeConflict[]
) {
  if (!base) return structuredClone(local.assembly);
  return structuredClone(
    mergeDraftField(
      base.assembly,
      local.assembly,
      remote.assembly,
      'assembly',
      (field) => {
        conflicts.push({
          entityType: 'node',
          id: local.id,
          kind: 'concurrent-field-edit',
          localIntent: 'edit',
          field,
        });
      },
      true
    )
  );
}

const NODE_LAYOUT_KEYS = ['title', 'x', 'y', 'width', 'height', 'locked', 'groupId'] as const;

function nodeLayoutFieldsEqual(a: SvgArtboardNode, b: SvgArtboardNode): boolean {
  return (
    NODE_LAYOUT_KEYS.every((k) => deepEqual(a[k], b[k])) &&
    (a.coverTimeMs ?? null) === (b.coverTimeMs ?? null)
  );
}

function mergeArtboardNodeThreeWay(
  baseNode: SvgArtboardNode | undefined,
  localNode: SvgArtboardNode,
  remoteNode: SvgArtboardNode,
  keepLocalAssembly: boolean,
  conflicts: MergeConflict[]
): SvgArtboardNode {
  const merged: SvgArtboardNode = {
    ...remoteNode,
    title:
      baseNode && deepEqual(localNode.title, baseNode.title) ? remoteNode.title : localNode.title,
    x: baseNode && deepEqual(localNode.x, baseNode.x) ? remoteNode.x : localNode.x,
    y: baseNode && deepEqual(localNode.y, baseNode.y) ? remoteNode.y : localNode.y,
    width:
      baseNode && deepEqual(localNode.width, baseNode.width) ? remoteNode.width : localNode.width,
    height:
      baseNode && deepEqual(localNode.height, baseNode.height)
        ? remoteNode.height
        : localNode.height,
    coverTimeMs:
      baseNode && (localNode.coverTimeMs ?? null) === (baseNode.coverTimeMs ?? null)
        ? (remoteNode.coverTimeMs ?? null)
        : (localNode.coverTimeMs ?? null),
    locked:
      baseNode && deepEqual(Boolean(localNode.locked), Boolean(baseNode.locked))
        ? Boolean(remoteNode.locked)
        : Boolean(localNode.locked),
    ...(keepLocalAssembly
      ? { assembly: mergeDraftAssembly(baseNode, localNode, remoteNode, conflicts) }
      : remoteNode.assembly !== undefined
        ? { assembly: structuredClone(remoteNode.assembly) }
        : { assembly: undefined }),
  };
  const nextGroupId =
    baseNode && deepEqual(localNode.groupId, baseNode.groupId)
      ? remoteNode.groupId
      : localNode.groupId;
  if (nextGroupId !== undefined) merged.groupId = nextGroupId;
  else delete merged.groupId;
  return merged;
}

function mergeCollectionById<T extends { id: string }>(
  baseList: readonly T[] | undefined,
  localList: readonly T[] | undefined,
  remoteList: readonly T[] | undefined,
  options: {
    entityType: CanvasMergeConflict['entityType'];
    mergePair: (baseItem: T | undefined, localItem: T, remoteItem: T) => T;
    isLocallyUnchanged: (baseItem: T, localItem: T) => boolean;
    isRemotelyUnchanged: (baseItem: T, remoteItem: T) => boolean;
    explicitRemoteAddedIds?: readonly string[];
    conflictsOut?: MergeConflict[];
  }
): T[] {
  const baseById = new Map((baseList ?? []).map((item) => [item.id, item]));
  const localById = new Map((localList ?? []).map((item) => [item.id, item]));
  const remoteById = new Map((remoteList ?? []).map((item) => [item.id, item]));
  const orderedIds: string[] = [];
  const seen = new Set<string>();
  const pushId = (id: string) => {
    if (!seen.has(id)) {
      seen.add(id);
      orderedIds.push(id);
    }
  };
  for (const item of localList ?? []) pushId(item.id);
  for (const item of remoteList ?? []) pushId(item.id);
  for (const id of options.explicitRemoteAddedIds ?? []) pushId(id);

  const out: T[] = [];
  for (const id of orderedIds) {
    const baseItem = baseById.get(id);
    const localItem = localById.get(id);
    const remoteItem = remoteById.get(id);
    if (localItem && remoteItem) {
      out.push(options.mergePair(baseItem, localItem, remoteItem));
    } else if (localItem && !remoteItem) {
      if (baseItem) {
        // Remote deleted this entity: accept deletion if local did not modify it; otherwise keep user's conflicting draft and record conflict.
        if (!options.isLocallyUnchanged(baseItem, localItem)) {
          out.push(structuredClone(localItem));
          options.conflictsOut?.push({
            entityType: options.entityType,
            id,
            kind: 'remote-delete-vs-local-edit',
            localIntent: 'edit',
          });
        }
      } else {
        // Locally created (or no baseline available): keep local entity.
        out.push(structuredClone(localItem));
      }
    } else if (!localItem && remoteItem) {
      if (baseItem) {
        // Locally deleted this entity: keep deletion if remote did not modify it; otherwise keep remote's update AND record local delete intent conflict!
        if (!options.isRemotelyUnchanged(baseItem, remoteItem)) {
          out.push(structuredClone(remoteItem));
          options.conflictsOut?.push({
            entityType: options.entityType,
            id,
            kind: 'local-delete-vs-remote-edit',
            localIntent: 'delete',
          });
        }
      } else {
        // Created on remote (or explicitly added by server): keep remote entity.
        if (baseList !== undefined || (options.explicitRemoteAddedIds?.includes(id) ?? false)) {
          out.push(structuredClone(remoteItem));
        }
      }
    }
  }
  return out;
}

function recordMergeConflicts(canvasId: string, incoming: readonly MergeConflict[]) {
  if (incoming.length === 0) return;
  const existing = mergeConflicts.get(canvasId) ?? [];
  const merged = [...existing];
  for (const item of incoming) {
    const idx = merged.findIndex(
      (c) =>
        c.entityType === item.entityType &&
        c.id === item.id &&
        c.kind === item.kind &&
        (c.kind !== 'concurrent-field-edit' || (item.kind === c.kind && c.field === item.field))
    );
    if (idx >= 0) merged[idx] = item;
    else merged.push(item);
  }
  mergeConflicts.set(canvasId, merged);
}

export function syncAssemblyBaselinesFromDoc(doc: SvgCanvasDocument | null | undefined) {
  if (!doc) return;
  for (const node of doc.nodes) {
    if (node.assembly) {
      assemblyBaseByNode.set(node.id, structuredClone(node.assembly));
    } else {
      assemblyBaseByNode.delete(node.id);
    }
  }
}

export function markLayoutEdited() {
  if (state.doc && !dirtyCanvasBaselines.has(state.doc.id)) {
    dirtyCanvasBaselines.set(state.doc.id, structuredClone(state.doc));
  }
  state.layoutEditGen += 1;
  state.layoutDirty = true;
  state.hasDirtyLocalEdits = true;
}

/**
 * Merges a server canvas response into the active local document using 3-way merge when a baseline
 * snapshot is available, preserving non-conflicting remote creates/edits/deletes alongside user drafts.
 */
export function mergeServerCanvasDoc(
  localDoc: SvgCanvasDocument,
  serverDoc: SvgCanvasDocument,
  preserveLocalLayout: boolean,
  options: MergeServerCanvasOptions = {}
): SvgCanvasDocument {
  const draftAsm = options.draftAssemblyNodeIds;
  const baseDoc = options.baseDoc;
  const conflictsOut = options.conflictsOut ?? [];
  const reportImplicitConflicts = () => {
    if (!options.conflictsOut && state.doc === localDoc)
      recordMergeConflicts(localDoc.id, conflictsOut);
  };
  if (!preserveLocalLayout && (!draftAsm || draftAsm.size === 0)) {
    return serverDoc;
  }
  if (!preserveLocalLayout && draftAsm && draftAsm.size > 0) {
    const localAsmById = new Map(
      localDoc.nodes.filter((node) => draftAsm.has(node.id)).map((node) => [node.id, node])
    );
    const baseById = new Map(baseDoc?.nodes.map((node) => [node.id, node]));
    const nodes = serverDoc.nodes.map((remote) => {
      const local = localAsmById.get(remote.id);
      return local
        ? {
            ...remote,
            assembly: mergeDraftAssembly(baseById.get(remote.id), local, remote, conflictsOut),
          }
        : remote;
    });
    reportImplicitConflicts();
    return {
      ...serverDoc,
      nodes,
    };
  }
  const mergedNodes = mergeCollectionById<SvgArtboardNode>(
    baseDoc?.nodes,
    localDoc.nodes,
    serverDoc.nodes,
    {
      entityType: 'node',
      mergePair: (baseNode, localNode, remoteNode) =>
        mergeArtboardNodeThreeWay(
          baseNode,
          localNode,
          remoteNode,
          Boolean(draftAsm?.has(localNode.id)),
          conflictsOut
        ),
      isLocallyUnchanged: (baseNode, localNode) =>
        nodeLayoutFieldsEqual(baseNode, localNode) &&
        !(draftAsm?.has(localNode.id) && !deepEqual(baseNode.assembly, localNode.assembly)),
      isRemotelyUnchanged: (baseNode, remoteNode) => deepEqual(baseNode, remoteNode),
      explicitRemoteAddedIds: options.addedNodeIds,
      conflictsOut,
    }
  );

  const mergedItems = mergeCollectionById<SvgCanvasItem>(
    baseDoc ? (baseDoc.items ?? []) : undefined,
    localDoc.items ?? [],
    serverDoc.items ?? [],
    {
      entityType: 'item',
      mergePair: (baseItem, localItem, remoteItem) => {
        if (
          baseItem?.type !== 'sandbox' ||
          localItem.type !== 'sandbox' ||
          remoteItem.type !== 'sandbox'
        ) {
          return mergePlainObjectFields(baseItem, localItem, remoteItem);
        }
        const base = baseItem.spec;
        const local = localItem.spec;
        const remote = remoteItem.spec;
        const identity = (spec: typeof base) =>
          spec.sceneType === 'plugin-iframe' ? spec.pluginId : undefined;
        const changedBinding = (spec: typeof base) =>
          spec.sceneType !== base.sceneType || identity(spec) !== identity(base);
        const report = (field: string) => {
          conflictsOut.push({
            entityType: 'item',
            id: localItem.id,
            kind: 'concurrent-field-edit',
            localIntent: 'edit',
            field,
          });
        };
        let binding: typeof base | undefined;
        if (local.sceneType !== remote.sceneType || identity(local) !== identity(remote)) {
          binding = changedBinding(local) ? local : remote;
          const other = binding === local ? remote : local;
          if (PLUGIN_BINDING_FIELDS.some((key) => !deepEqual(base[key], other[key]))) {
            report('spec.pluginBinding');
            binding = remote;
          }
        }
        return {
          ...mergePlainObjectFields(baseItem, localItem, remoteItem),
          spec: mergePlainObjectFields(base, local, remote, (key, before, ours, theirs) => {
            const field = PLUGIN_BINDING_FIELDS.find((name) => name === key);
            if (binding && field) return binding[field];
            const baseline = field && changedBinding(local) ? undefined : before;
            return mergeDraftField(
              baseline,
              ours,
              theirs,
              'spec.' + key,
              report,
              key === 'pluginState'
            );
          }),
        };
      },
      isLocallyUnchanged: (baseItem, localItem) => deepEqual(baseItem, localItem),
      isRemotelyUnchanged: (baseItem, remoteItem) => deepEqual(baseItem, remoteItem),
      conflictsOut,
    }
  );

  const mergedGroups = mergeCollectionById<SvgCanvasGroup>(
    baseDoc ? (baseDoc.groups ?? []) : undefined,
    localDoc.groups ?? [],
    serverDoc.groups ?? [],
    {
      entityType: 'group',
      mergePair: (baseGroup, localGroup, remoteGroup) =>
        mergePlainObjectFields(baseGroup, localGroup, remoteGroup),
      isLocallyUnchanged: (baseGroup, localGroup) => deepEqual(baseGroup, localGroup),
      isRemotelyUnchanged: (baseGroup, remoteGroup) => deepEqual(baseGroup, remoteGroup),
      conflictsOut,
    }
  );

  const mergedEdges = mergeCollectionById<SvgCanvasEdge>(
    baseDoc ? (baseDoc.edges ?? []) : undefined,
    localDoc.edges ?? [],
    serverDoc.edges ?? [],
    {
      entityType: 'edge',
      mergePair: (baseEdge, localEdge, remoteEdge) =>
        mergePlainObjectFields(baseEdge, localEdge, remoteEdge),
      isLocallyUnchanged: (baseEdge, localEdge) => deepEqual(baseEdge, localEdge),
      isRemotelyUnchanged: (baseEdge, remoteEdge) => deepEqual(baseEdge, remoteEdge),
      explicitRemoteAddedIds: options.addedEdgeIds,
      conflictsOut,
    }
  );

  const mergedTitle =
    baseDoc && deepEqual(localDoc.title, baseDoc.title) ? serverDoc.title : localDoc.title;
  const mergedGuides = mergeCollectionById<SvgCanvasGuide>(
    baseDoc ? (baseDoc.guides ?? []) : undefined,
    localDoc.guides ?? [],
    serverDoc.guides ?? [],
    {
      entityType: 'guide',
      mergePair: (base, local, remote) => mergePlainObjectFields(base, local, remote),
      isLocallyUnchanged: deepEqual,
      isRemotelyUnchanged: deepEqual,
      conflictsOut,
    }
  );

  const validZIds = new Set<string>([
    ...mergedNodes.map((n) => n.id),
    ...mergedItems.filter((i) => i.type !== 'frame').map((i) => i.id),
  ]);
  const localZChanged = baseDoc
    ? !deepEqual(localDoc.zOrder ?? [], baseDoc.zOrder ?? [])
    : localDoc.zOrder !== undefined;
  const preferredZ = localZChanged ? (localDoc.zOrder ?? []) : (serverDoc.zOrder ?? []);
  const secondaryZ = localZChanged ? (serverDoc.zOrder ?? []) : (localDoc.zOrder ?? []);
  const mergedZOrder: string[] = [];
  const seenZ = new Set<string>();
  for (const id of [...preferredZ, ...secondaryZ]) {
    if (validZIds.has(id) && !seenZ.has(id)) {
      seenZ.add(id);
      mergedZOrder.push(id);
    }
  }
  for (const id of validZIds) {
    if (!seenZ.has(id)) {
      seenZ.add(id);
      mergedZOrder.push(id);
    }
  }

  reportImplicitConflicts();
  return {
    ...localDoc,
    title: mergedTitle,
    revision: serverDoc.revision,
    updatedAt: serverDoc.updatedAt,
    pluginVersions: serverDoc.pluginVersions,
    nodes: mergedNodes,
    guides: mergedGuides,
    ...(mergedItems.length > 0 || localDoc.items !== undefined || serverDoc.items !== undefined
      ? { items: mergedItems }
      : {}),
    ...(mergedGroups.length > 0 || localDoc.groups !== undefined || serverDoc.groups !== undefined
      ? { groups: mergedGroups }
      : {}),
    ...(mergedEdges.length > 0 || localDoc.edges !== undefined || serverDoc.edges !== undefined
      ? { edges: mergedEdges }
      : {}),
    ...(mergedZOrder.length > 0 || localDoc.zOrder !== undefined || serverDoc.zOrder !== undefined
      ? { zOrder: mergedZOrder }
      : {}),
  };
}

export function mergeServerCanvasResponse(
  serverDoc: SvgCanvasDocument,
  options: MergeServerCanvasOptions = {}
): boolean {
  if (!state.doc || state.doc.id !== serverDoc.id) return false;
  if (serverDoc.revision < state.doc.revision) return false;
  const preserveLocalLayout = state.layoutDirty || Boolean(state.interaction);
  const draftAssemblyNodeIds = options.draftAssemblyNodeIds ?? assemblyDraftNodes;
  // Always sync confirmed server baselines BEFORE merging local drafts back on top!
  syncAssemblyBaselinesFromDoc(serverDoc);
  state.doc = mergeServerCanvasDoc(state.doc, serverDoc, preserveLocalLayout, {
    ...options,
    baseDoc: options.baseDoc ?? dirtyCanvasBaselines.get(serverDoc.id),
    draftAssemblyNodeIds,
  });
  dirtyCanvasBaselines.set(serverDoc.id, structuredClone(serverDoc));
  syncSummaryFromDoc(state.doc);
  return true;
}

export function syncSummaryFromDoc(current: SvgCanvasDocument) {
  const next: SvgCanvasSummary = {
    id: current.id,
    title: current.title,
    revision: current.revision,
    nodeCount: current.nodes.length,
    updatedAt: current.updatedAt,
  };
  const index = state.summaries.findIndex((item) => item.id === current.id);
  if (index >= 0) state.summaries[index] = next;
  else state.summaries.unshift(next);
}

export function runSerializedMutation<T>(
  canvasId: string,
  statusLabel: string,
  operation: () => Promise<T>,
  assembly?: { mayCommit?: () => boolean }
): Promise<T | undefined> {
  state.savingCount += 1;
  setStatus(statusLabel, 'saving');
  let outcome: T | undefined;
  const next = state.saveQueue
    .then(async () => {
      if (state.doc?.id !== canvasId) return;
      // Assembly drafts are also saved by their own debounce outside the layout PUT.
      if (assembly && !(assembly.mayCommit?.() ?? !showPendingMergeConflicts(canvasId))) return;
      outcome = await operation();
    })
    .finally(() => {
      state.savingCount = Math.max(0, state.savingCount - 1);
      if (state.savingCount === 0 && state.pendingRemoteRevision) {
        void refreshCanvasRevision();
      }
    });
  state.saveQueue = next.catch(() => {});
  return next.then(() => outcome);
}

export function queueSave(): Promise<boolean> {
  return queueSaveWithConflicts();
}

function showPendingMergeConflicts(canvasId: string, approved: readonly MergeConflict[] = []) {
  const conflicts = mergeConflicts?.get(canvasId) ?? [];
  if (conflicts.every((conflict) => approved.includes(conflict))) return false;
  const fields = conflicts
    .slice(0, 3)
    .map((conflict) => (conflict.kind === 'concurrent-field-edit' ? conflict.field : conflict.id));
  setStatus('保存暂停 · ' + conflicts.length + ' 项冲突（' + fields.join('、') + '）', 'error', {
    label: '确认保存合并稿',
    run: () => {
      if (state.doc?.id === canvasId) void queueSaveWithConflicts(conflicts);
    },
  });
  return true;
}

function queueSaveWithConflicts(
  approved: readonly MergeConflict[] = [],
  retryPluginCopy = true
): Promise<boolean> {
  if (!state.doc) return Promise.resolve(false);
  const canvasId = state.doc.id;
  state.layoutDirty = true;
  state.hasDirtyLocalEdits = true;
  if (showPendingMergeConflicts(canvasId, approved)) return Promise.resolve(false);
  state.savingCount += 1;
  setStatus('保存中…', 'saving');
  let savedOk = false;
  let retry = false;
  const step = state.saveQueue
    .then(async () => {
      if (!state.doc || state.doc.id !== canvasId || showPendingMergeConflicts(canvasId, approved))
        return;
      const snapshot = state.doc;
      const genAtSend = state.layoutEditGen;
      const nodesForPut = snapshot.nodes.map((node) => {
        const withCover = { ...node, coverTimeMs: node.coverTimeMs ?? null };
        if (assemblyDraftNodes.has(node.id) && assemblyBaseByNode.has(node.id)) {
          return { ...withCover, assembly: assemblyBaseByNode.get(node.id)! };
        }
        return withCover;
      });
      // Capture the exact payload sent in this PUT so in-flight edits (e.g. undoing a deletion before
      // the PUT resolves) diff against what was actually sent rather than an older server baseline!
      const sentDoc: SvgCanvasDocument = structuredClone({
        ...snapshot,
        nodes: nodesForPut,
        items: snapshot.items || [],
        groups: snapshot.groups || [],
        edges: snapshot.edges || [],
        zOrder: snapshot.zOrder ?? [],
        guides: snapshot.guides ?? [],
      });
      const result = await apiJson<{ canvas: SvgCanvasDocument }>(
        '/canvases/' + encodeURIComponent(snapshot.id),
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: sentDoc.title,
            revision: sentDoc.revision,
            nodes: sentDoc.nodes,
            items: sentDoc.items,
            groups: sentDoc.groups,
            edges: sentDoc.edges,
            zOrder: sentDoc.zOrder,
            guides: sentDoc.guides,
          }),
        }
      );
      if (state.doc?.id !== result.canvas.id) return;
      syncAssemblyBaselinesFromDoc(result.canvas);
      const noNewerLocalEdits = state.layoutEditGen === genAtSend && !state.interaction;
      if (noNewerLocalEdits) {
        const merged = mergeServerCanvasDoc(state.doc, result.canvas, false, {
          baseDoc: sentDoc,
          conflictsOut: [],
          draftAssemblyNodeIds: assemblyDraftNodes,
        });
        state.doc.revision = merged.revision;
        state.doc.updatedAt = merged.updatedAt;
        state.doc.pluginVersions = merged.pluginVersions;
        state.doc.title = merged.title;
        state.doc.nodes = merged.nodes;
        state.doc.items = merged.items;
        state.doc.groups = merged.groups;
        state.doc.edges = merged.edges;
        state.doc.zOrder = merged.zOrder;
        state.doc.guides = merged.guides;
        state.layoutDirty = false;
        const hasPendingAssembly = assemblyDraftNodes.size > 0;
        state.hasDirtyLocalEdits = hasPendingAssembly;
        if (!hasPendingAssembly) {
          dirtyCanvasDrafts.delete(result.canvas.id);
          dirtyCanvasAssemblyDraftNodes.delete(result.canvas.id);
        } else {
          dirtyCanvasDrafts.set(result.canvas.id, structuredClone(state.doc));
          dirtyCanvasAssemblyDraftNodes.set(result.canvas.id, new Set(assemblyDraftNodes));
        }
        dirtyCanvasBaselines.set(result.canvas.id, structuredClone(result.canvas));
      } else {
        const inFlightConflicts: MergeConflict[] = [];
        state.doc = mergeServerCanvasDoc(state.doc, result.canvas, true, {
          baseDoc: sentDoc,
          draftAssemblyNodeIds: assemblyDraftNodes,
          conflictsOut: inFlightConflicts,
        });
        recordMergeConflicts(result.canvas.id, inFlightConflicts);
        dirtyCanvasBaselines.set(result.canvas.id, structuredClone(result.canvas));
      }
      savedOk = true;
      syncSummaryFromDoc(state.doc);
      renderCanvasMenu();
      pluginHost.broadcast();
      if (!showPendingMergeConflicts(canvasId, approved))
        setStatus(
          state.layoutDirty ? '存在待保存本地改动…' : '已保存到 ' + state.editorInfo.storageHint,
          state.layoutDirty ? 'saving' : 'saved'
        );
    })
    .catch(async (error: Error & { status?: number; code?: string }) => {
      savedOk = false;
      state.layoutDirty = true;
      state.hasDirtyLocalEdits = true;
      const isConflict = error.status === 409 || error.code === 'REVISION_CONFLICT';
      if (isConflict && state.doc?.id === canvasId) {
        try {
          const { canvas: latest } = await apiJson<{ canvas: SvgCanvasDocument }>(
            '/canvases/' + encodeURIComponent(canvasId)
          );
          if (state.doc?.id === canvasId && latest.revision > state.doc.revision) {
            captureRemoteArtboardFeedback(state.doc, latest);
            syncAssemblyBaselinesFromDoc(latest);
            const conflictList: MergeConflict[] = [];
            const base = dirtyCanvasBaselines.get(canvasId);
            const priorVersions = base?.pluginVersions ?? {};
            const nextVersions = latest.pluginVersions ?? {};
            retry = Boolean(
              retryPluginCopy &&
                base &&
                Object.keys(nextVersions).length > Object.keys(priorVersions).length &&
                Object.entries(priorVersions).every(([id, hash]) => nextVersions[id] === hash) &&
                deepEqual(
                  {
                    ...latest,
                    revision: base.revision,
                    updatedAt: base.updatedAt,
                    camera: base.camera,
                    pluginVersions: base.pluginVersions,
                  },
                  base
                )
            );
            state.doc = mergeServerCanvasDoc(state.doc, latest, true, {
              baseDoc: base,
              addedNodeIds: latest.nodes.map((node) => node.id),
              addedEdgeIds: (latest.edges ?? []).map((edge) => edge.id),
              draftAssemblyNodeIds: assemblyDraftNodes,
              conflictsOut: conflictList,
            });
            recordMergeConflicts(canvasId, conflictList);
            dirtyCanvasBaselines.set(canvasId, structuredClone(latest));
            dirtyCanvasDrafts.set(canvasId, structuredClone(state.doc));
            if (assemblyDraftNodes.size > 0) {
              dirtyCanvasAssemblyDraftNodes.set(canvasId, new Set(assemblyDraftNodes));
            }
            renderAll();
            pluginHost.broadcast();
            if (showPendingMergeConflicts(canvasId)) return;
            if (retry) return;
            setStatus('远端版本已更新 · 已合并本地草稿，可继续保存', 'error', {
              label: '保存合并稿',
              run: () => {
                if (state.doc?.id === canvasId) void queueSave();
              },
            });
            showToast('画布有远端更新，已基于最新版本保留你的本地修改，请再次保存。', 'error');
            return;
          }
        } catch {
          // Fall back to standard error reporting if fetching latest revision also fails.
        }
      }
      if (state.doc?.id === canvasId) {
        dirtyCanvasDrafts.set(canvasId, structuredClone(state.doc));
        if (assemblyDraftNodes.size > 0) {
          dirtyCanvasAssemblyDraftNodes.set(canvasId, new Set(assemblyDraftNodes));
        }
      }
      setStatus('保存失败 · 已保留本地草稿', 'error', {
        label: '重试保存',
        run: () => {
          if (state.doc?.id === canvasId) void queueSave();
        },
      });
      showToast(error.message || '保存画布失败，已保留本地草稿。', 'error');
    })
    .finally(() => {
      state.savingCount = Math.max(0, state.savingCount - 1);
      if (state.savingCount === 0 && state.pendingRemoteRevision) {
        void refreshCanvasRevision();
      }
    });
  state.saveQueue = step.then(() => undefined);
  return step.then(async () => {
    if (retry && state.doc?.id === canvasId) return queueSaveWithConflicts(approved, false);
    if (!savedOk || state.doc?.id !== canvasId) return savedOk;
    if (assemblyDraftNodes.size > 0) {
      const commitDrafts: ((mayCommit?: () => boolean) => Promise<boolean>) | null =
        state.commitPendingAssemblyDrafts;
      const mayCommit = approved.length
        ? () => !showPendingMergeConflicts(canvasId, approved)
        : undefined;
      if (!commitDrafts || !(await commitDrafts(mayCommit))) {
        showPendingMergeConflicts(canvasId);
        return false;
      }
    }
    if (approved.length) {
      const remaining =
        mergeConflicts.get(canvasId)?.filter((entry) => !approved.includes(entry)) ?? [];
      if (remaining.length) mergeConflicts.set(canvasId, remaining);
      else mergeConflicts.delete(canvasId);
    }
    return true;
  });
}

function stashActiveDirtyDraftIfNeeded() {
  if (state.nudgeSaveTimer !== undefined) {
    window.clearTimeout(state.nudgeSaveTimer);
    state.nudgeSaveTimer = undefined;
    if (state.doc) {
      state.layoutDirty = true;
      state.hasDirtyLocalEdits = true;
    }
  }
  if (state.doc && (state.layoutDirty || state.hasDirtyLocalEdits || assemblyDraftNodes.size > 0)) {
    dirtyCanvasDrafts.set(state.doc.id, structuredClone(state.doc));
    if (assemblyDraftNodes.size > 0) {
      dirtyCanvasAssemblyDraftNodes.set(state.doc.id, new Set(assemblyDraftNodes));
    } else {
      dirtyCanvasAssemblyDraftNodes.delete(state.doc.id);
    }
  }
}

async function flushPendingSavesBeforeSwitch(navGen: number): Promise<boolean> {
  if (state.nudgeSaveTimer !== undefined) {
    window.clearTimeout(state.nudgeSaveTimer);
    state.nudgeSaveTimer = undefined;
    if (state.doc) void queueSave();
  }
  state.pendingAssemblyFlush?.();
  await state.saveQueue;
  if (navGen !== state.canvasNavGen) return false;
  stashActiveDirtyDraftIfNeeded();
  return true;
}

export async function ensureCanvas(): Promise<SvgCanvasDocument> {
  if (state.doc) return state.doc;
  const navGen = ++state.canvasNavGen;
  state.savingCount += 1;
  try {
    setStatus('创建画布…', 'saving');
    const result = await apiJson<{ canvas: SvgCanvasDocument }>('/canvases', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: '未命名画布' }),
    });
    if (navGen !== state.canvasNavGen && state.doc) {
      syncSummaryFromDoc(result.canvas);
      renderCanvasMenu();
      return state.doc;
    }
    activateCanvas(result.canvas, false);
    return state.doc!;
  } finally {
    state.savingCount = Math.max(0, state.savingCount - 1);
  }
}

export async function loadCanvas(canvasId: string, fit = false) {
  window.dispatchEvent(new CustomEvent('maker-canvas-switch'));
  let targetTitle = state.summaries?.find((summary) => summary.id === canvasId)?.title;
  const finish = beginCanvasPerformance('打开画布', targetTitle);
  const navGen = ++state.canvasNavGen;
  setStatus('正在切换画布…', 'saving');
  try {
    if (!(await flushPendingSavesBeforeSwitch(navGen))) {
      if (navGen === state.canvasNavGen && !state.layoutDirty && !state.hasDirtyLocalEdits)
        setStatus('已取消切换画布');
      return finish?.('cancelled');
    }
    const fetched = beginCanvasPerformance('读取画布');
    let result: { canvas: SvgCanvasDocument };
    try {
      result = await apiJson<{ canvas: SvgCanvasDocument }>(
        '/canvases/' + encodeURIComponent(canvasId)
      );
      targetTitle = result.canvas.title;
      fetched?.('done', targetTitle);
    } catch (error) {
      fetched?.('failed', targetTitle);
      throw error;
    }
    if (navGen !== state.canvasNavGen) return finish?.('cancelled', targetTitle);
    // Final flush + snapshot right at the activation boundary so edits made during the target GET are never lost!
    if (!(await flushPendingSavesBeforeSwitch(navGen))) return finish?.('cancelled', targetTitle);
    activateCanvas(result.canvas, fit);
    finish?.('done', targetTitle);
  } catch (error) {
    finish?.('failed', targetTitle);
    if (navGen === state.canvasNavGen) {
      setStatus('画布读取失败', 'error', {
        label: '重试',
        run: () => void loadCanvas(canvasId, fit).catch(() => {}),
      });
    }
    throw error;
  }
}

export function beginCanvasNavigation(): number {
  return ++state.canvasNavGen;
}

export async function flushCanvasBeforeNavigation(navGen: number): Promise<boolean> {
  return flushPendingSavesBeforeSwitch(navGen);
}

export function activateCanvas(next: SvgCanvasDocument, fit: boolean) {
  pluginHost.closeModal(false);
  if (state.doc?.id !== next.id) {
    if (state.doc) clearArtboardNotices(state.doc.id);
    stashActiveDirtyDraftIfNeeded();
    globalThis.document
      ?.querySelectorAll?.('.batch-import-report')
      .forEach((report) => report.remove());
    cancelCameraAnimation();
    resetArtboardLodState();
    clearVectorBlobPool();
    for (const player of timelinePlayers.values()) player.dispose();
    timelinePlayers.clear();
    runtimes.clear();
    qaStates.clear();
    inlineCache.clear();
    rawSvgCache.clear();
    assemblyBaseByNode.clear();
    assemblyDraftNodes.clear();
    assemblyEditGenByNode.clear();
    state.editingAssemblyId = null;
    state.activeAssemblyPartIndex = null;
    state.activeAssemblyGroupId = null;
    state.hotLruIds = [];
    state.hoveredArtboard = undefined;
    state.hoveredEdgeId = undefined;
    state.hoveredConnectableId = undefined;
    state.editingEdgeId = undefined;
    state.priorWorkCamera = null;
    state.lastSelectionSignature = '';
    for (const element of Array.from(
      world.querySelectorAll(
        '.artboard, .canvas-item, .canvas-import-preview, .image-upload-preview, #wires-layer, #wires-ui'
      )
    ))
      element.remove();
  }
  const stashedDraft = dirtyCanvasDrafts.get(next.id);
  const stashedAssemblyDraftIds = dirtyCanvasAssemblyDraftNodes.get(next.id);
  const restoredFromDraft = Boolean(stashedDraft);
  let rebasedFromConflict = false;
  const rebaseConflicts: MergeConflict[] = [];
  if (stashedDraft) {
    if (stashedAssemblyDraftIds) {
      for (const asmId of stashedAssemblyDraftIds) assemblyDraftNodes.add(asmId);
    }
    if (next.revision > stashedDraft.revision) {
      const rebased = mergeServerCanvasDoc(stashedDraft, next, true, {
        baseDoc: dirtyCanvasBaselines.get(next.id),
        addedNodeIds: next.nodes.map((node) => node.id),
        addedEdgeIds: (next.edges ?? []).map((edge) => edge.id),
        draftAssemblyNodeIds: stashedAssemblyDraftIds,
        conflictsOut: rebaseConflicts,
      });
      recordMergeConflicts(next.id, rebaseConflicts);
      state.doc = rebased;
      dirtyCanvasBaselines.set(next.id, structuredClone(next));
      dirtyCanvasDrafts.set(next.id, structuredClone(rebased));
      rebasedFromConflict = true;
    } else {
      state.doc = structuredClone(stashedDraft);
      if (!dirtyCanvasBaselines.has(next.id)) {
        dirtyCanvasBaselines.set(next.id, structuredClone(next));
      }
    }
  } else {
    state.doc = next;
    dirtyCanvasBaselines.set(next.id, structuredClone(next));
  }
  state.layoutDirty = restoredFromDraft;
  state.hasDirtyLocalEdits = restoredFromDraft;
  syncAssemblyBaselinesFromDoc(next);
  Object.assign(camera, state.doc.camera);
  state.lastCameraSignature = JSON.stringify([state.doc.id, camera]);
  undoStack.length = 0;
  redoStack.length = 0;
  syncUndoButtons();
  if (!state.selectedId || !state.doc.nodes.some((n) => n.id === state.selectedId)) {
    setSingleSelection(state.doc.nodes[0]?.id ?? null);
  } else {
    setSingleSelection(state.selectedId);
  }
  syncSummaryFromDoc(state.doc);
  subscribeToCanvas();
  renderAll();
  syncSelectionDom();
  if (fit && camera.left === 0 && camera.top === 0 && camera.scale === 1) fitAllNodes(false);
  const pendingConflicts = mergeConflicts?.get(next.id) ?? [];
  if (!showPendingMergeConflicts(next.id))
    setStatus(
      rebasedFromConflict
        ? pendingConflicts.length > 0
          ? `已合并本地草稿 · 存在 ${pendingConflicts.length} 项删除/编辑冲突，请核对后保存`
          : '已基于远端最新版本合并本地草稿，可继续保存'
        : restoredFromDraft
          ? pendingConflicts.length > 0
            ? `已恢复草稿 · 存在 ${pendingConflicts.length} 项删除/编辑冲突`
            : '已恢复未保存的本地草稿'
          : '已保存到 ' + state.editorInfo.storageHint,
      restoredFromDraft ? 'error' : 'saved'
    );
  if (rebasedFromConflict) {
    showToast(
      pendingConflicts.length > 0
        ? `画布有远端更新并产生 ${pendingConflicts.length} 项删除/编辑冲突，已记录你的冲突意图，请核对后保存。`
        : '画布有远端更新，已基于最新版本合并本地草稿，请继续保存。',
      'error'
    );
  }
}

export async function openTutorialCanvas(automatic = false) {
  if (openTutorialCanvasBtn.disabled) return;
  openTutorialCanvasBtn.disabled = emptyTutorialCanvasBtn.disabled = true;
  const navGen = ++state.canvasNavGen;
  state.savingCount += 1;
  try {
    setCanvasMenuOpen(false);
    const ok = await flushPendingSavesBeforeSwitch(navGen);
    if (!ok) return;
    setStatus('打开教程画布…', 'saving');
    const { canvas: tutorial } = await apiJson<{ canvas: SvgCanvasDocument }>(
      '/canvases/seed-tutorial',
      { method: 'POST' }
    );
    if (navGen !== state.canvasNavGen) {
      syncSummaryFromDoc(tutorial);
      renderCanvasMenu();
      return;
    }
    if (state.doc?.id !== tutorial.id || state.doc.revision !== tutorial.revision) {
      const finalOk = await flushPendingSavesBeforeSwitch(navGen);
      if (!finalOk) return;
      state.unavailableCanvasLink = false;
      activateCanvas(tutorial, false);
    } else {
      syncSummaryFromDoc(tutorial);
      renderCanvasMenu();
      setStatus('已保存到 ' + state.editorInfo.storageHint, 'saved');
    }
  } catch (error) {
    renderAll();
    if (automatic) {
      setStatus('就绪 · ' + state.editorInfo.storageHint, 'idle');
    } else {
      setStatus('打开教程画布失败', 'error');
      showToast((error as Error).message || '打开教程画布失败。', 'error');
    }
  } finally {
    state.savingCount = Math.max(0, state.savingCount - 1);
    openTutorialCanvasBtn.disabled = emptyTutorialCanvasBtn.disabled = false;
  }
}

export function scheduleCameraSave() {
  if (!state.doc) return;
  const canvasId = state.doc.id;
  const snapshot = { ...camera };
  const signature = JSON.stringify([canvasId, snapshot]);
  if (signature === state.lastCameraSignature) return;
  state.lastCameraSignature = signature;
  window.clearTimeout(state.cameraTimer);
  state.cameraTimer = window.setTimeout(() => {
    void apiJson('/canvases/' + encodeURIComponent(canvasId) + '/camera', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ camera: snapshot }),
    }).catch((error: Error & { status?: number }) => {
      if (error.status === 404) return;
      if (signature === state.lastCameraSignature) state.lastCameraSignature = '';
      if (state.doc?.id === canvasId) showToast('视口位置保存失败：' + error.message, 'error');
    });
  }, 200);
}

export function scheduleSelectionSave() {
  publishActiveCanvasView();
  if (!state.doc) return;
  const canvasId = state.doc.id;
  const doc = state.doc;
  const viewport = getViewportWorldRect(0) ?? undefined;
  const nodeIdSet = new Set(doc.nodes.map((n) => n.id));
  const itemList = doc.items ?? [];
  const itemIdSet = new Set(itemList.map((i) => i.id));
  const selectedNodeIds = Array.from(selectedIds).filter((id) => nodeIdSet.has(id));
  const selectedItemIds = Array.from(selectedIds).filter((id) => itemIdSet.has(id));
  const primaryNodeId =
    state.selectedId && nodeIdSet.has(state.selectedId)
      ? state.selectedId
      : (selectedNodeIds[0] ?? null);
  const selectedLayerId = primaryNodeId
    ? (qaStates.get(primaryNodeId)?.selectedLayerOrigId ?? null)
    : null;
  const selectedFrameId =
    itemList.find((item) => item.type === 'frame' && selectedIds.has(item.id))?.id ?? null;

  const payload = {
    selectedNodeIds,
    selectedItemIds,
    selectedLayerId,
    selectedFrameId,
    ...(viewport ? { viewport } : {}),
  };
  const signature = JSON.stringify([
    canvasId,
    selectedNodeIds,
    selectedItemIds,
    selectedLayerId,
    selectedFrameId,
    viewport
      ? [
          Math.round(viewport.x),
          Math.round(viewport.y),
          Math.round(viewport.width),
          Math.round(viewport.height),
        ]
      : null,
  ]);
  if (signature === state.lastSelectionSignature) return;
  state.lastSelectionSignature = signature;
  window.clearTimeout(state.selectionTimer);
  state.selectionTimer = window.setTimeout(() => {
    void apiJson('/canvases/' + encodeURIComponent(canvasId) + '/selection', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).catch(() => {
      /* Selection sync is advisory and must never interrupt user editing */
    });
  }, 180);
}

export function subscribeToCanvas(reconnect = false) {
  if (state.doc) startActiveCanvasView();
  publishActiveCanvasView();
  const id = state.doc?.id;
  const sameCanvas = state.eventCanvasId === id;
  if (sameCanvas && !reconnect) return;
  state.eventStream?.close();
  state.eventStream = undefined;
  state.eventCanvasId = id;
  if (!sameCanvas) {
    state.pendingRemoteRevision = 0;
    failedSyncRevision = 0;
  }
  setStatus('', 'idle', undefined, 'sync');
  if (!id || typeof EventSource === 'undefined') return;
  const stream = new EventSource(apiBase + '/canvases/' + encodeURIComponent(id) + '/events');
  state.eventStream = stream;
  setStatus('连接画布中…', 'saving', undefined, 'sync');
  stream.addEventListener('open', () => {
    if (state.eventStream !== stream) return;
    if (failedSyncRevision) setStatus('同步拉取失败', 'error', syncAction(id), 'sync');
    else setStatus('', 'idle', undefined, 'sync');
    void pollExternalUpdates();
  });
  stream.addEventListener('error', () => {
    if (state.eventStream !== stream) return;
    if (stream.readyState === EventSource.CLOSED) {
      setStatus('画布实时连接中断', 'error', syncAction(id), 'sync');
    } else {
      setStatus('画布连接中断 · 正在重连…', 'saving', syncAction(id), 'sync');
    }
  });
  stream.addEventListener('canvas-updated', (event) => {
    try {
      const change = JSON.parse((event as MessageEvent<string>).data) as {
        canvasId: string;
        revision: number;
      };
      if (
        state.doc?.id !== id ||
        change.canvasId !== id ||
        !Number.isSafeInteger(change.revision) ||
        change.revision <= state.doc.revision
      )
        return;
      state.pendingRemoteRevision = Math.max(change.revision, state.pendingRemoteRevision);
      void refreshCanvasRevision();
    } catch {
      // A malformed event must not disconnect the stream.
    }
  });
}

let failedSyncRevision = 0;

function syncAction(canvasId: string) {
  return {
    label: '立即同步',
    run: () => {
      if (state.doc?.id !== canvasId) return;
      failedSyncRevision = 0;
      if (state.eventStream && state.eventStream.readyState !== EventSource.OPEN)
        subscribeToCanvas(true);
      if (state.pendingRemoteRevision > state.doc.revision) void refreshCanvasRevision();
      else void pollExternalUpdates(true);
    },
  };
}

function canApplyExternalRevision() {
  const active = globalThis.document?.activeElement;
  const current = state.doc;
  const hasBaseline =
    current && dirtyCanvasBaselines.get(current.id)?.revision === current.revision;
  return (
    !state.savingCount &&
    !state.interaction &&
    // An assembly draft needs its server baseline to preserve concurrent edits.
    (assemblyDraftNodes.size === 0 || hasBaseline) &&
    (!state.hasDirtyLocalEdits || state.layoutDirty || state.wheelFrozen || hasBaseline) &&
    !active?.closest(
      'textarea, [contenteditable]:not([contenteditable="false"]), input:not([type=button],[type=checkbox],[type=color],[type=file],[type=radio],[type=range],[type=reset],[type=submit])'
    )
  );
}

export async function refreshCanvasRevision() {
  const id = state.doc?.id;
  if (
    !id ||
    !state.doc ||
    state.refreshingCanvas ||
    state.pendingRemoteRevision <= Math.max(state.doc.revision, failedSyncRevision)
  )
    return;
  if (!canApplyExternalRevision()) {
    setStatus('有远端更新 · 等待本地编辑结束', 'idle', syncAction(id), 'sync');
    return;
  }
  const navGen = state.canvasNavGen;
  failedSyncRevision = 0;
  state.refreshingCanvas = true;
  setStatus('同步远端更新…', 'saving', undefined, 'sync');
  try {
    while (
      navGen === state.canvasNavGen &&
      state.doc?.id === id &&
      state.pendingRemoteRevision > state.doc.revision &&
      canApplyExternalRevision()
    ) {
      const current: SvgCanvasDocument = state.doc;
      const { canvas: next }: { canvas: SvgCanvasDocument } = await apiJson<{
        canvas: SvgCanvasDocument;
      }>('/canvases/' + encodeURIComponent(id));
      if (
        navGen !== state.canvasNavGen ||
        state.doc !== current ||
        !canApplyExternalRevision() ||
        next.id !== id ||
        next.revision <= current.revision
      )
        return;
      const preserveDraft =
        state.layoutDirty ||
        state.hasDirtyLocalEdits ||
        state.wheelFrozen ||
        assemblyDraftNodes.size > 0;
      const conflicts: MergeConflict[] = [];
      const merged = mergeServerCanvasDoc(current, next, preserveDraft, {
        baseDoc: dirtyCanvasBaselines.get(id),
        draftAssemblyNodeIds: assemblyDraftNodes,
        conflictsOut: conflicts,
      });
      state.doc = merged;
      dirtyCanvasBaselines.set(next.id, structuredClone(next));
      syncAssemblyBaselinesFromDoc(next);
      if (conflicts.length) {
        recordMergeConflicts(id, conflicts);
        showPendingMergeConflicts(id);
      }
      syncSummaryFromDoc(merged);
      if (!stageCoverId) {
        captureRemoteArtboardFeedback(current, merged);
        // External revision changes invalidate stale full-document undo snapshots.
        undoStack.length = 0;
        redoStack.length = 0;
        syncUndoButtons();
        const allIds = new Set([...merged.nodes, ...(merged.items ?? [])].map((item) => item.id));
        for (const selected of selectedIds) if (!allIds.has(selected)) selectedIds.delete(selected);
        const previousIds = new Set(current.nodes.map((node) => node.id));
        const newNode = merged.nodes.filter((node) => !previousIds.has(node.id)).pop();
        if (newNode && !selectedIds.size) setSingleSelection(newNode.id);
        else syncPrimarySelectedId();
        renderAll();
        syncSelectionDom();
      }
      pluginHost.broadcast();
      setStatus('已实时同步', 'saved', undefined, 'sync');
    }
  } catch {
    if (navGen === state.canvasNavGen && state.doc?.id === id) {
      failedSyncRevision = state.pendingRemoteRevision;
      setStatus('同步拉取失败', 'error', syncAction(id), 'sync');
    }
  } finally {
    state.refreshingCanvas = false;
    if (state.doc?.id === id && navGen === state.canvasNavGen && failedSyncRevision === 0) {
      if (state.pendingRemoteRevision <= state.doc.revision) {
        state.pendingRemoteRevision = 0;
        setStatus('已实时同步', 'saved', undefined, 'sync');
      } else {
        setStatus('有远端更新 · 等待同步', 'idle', syncAction(id), 'sync');
      }
    }
  }
}

const LIVE_REVISION_CHECK_MS = 12_000;

export async function pollExternalUpdatesIfNeeded() {
  if (document.hidden) return;
  const live = state.eventStream?.readyState === 1;
  if (live && performance.now() - state.lastExternalPollAt < LIVE_REVISION_CHECK_MS) {
    if (state.pendingRemoteRevision) await refreshCanvasRevision();
    return;
  }
  await pollExternalUpdates();
}

if (typeof window !== 'undefined') {
  window.addEventListener('maker-stage-plugin-version-mismatch', (event) => {
    const { canvasId } = (event as CustomEvent<{ canvasId: string }>).detail;
    if (state.doc?.id === canvasId) void pollExternalUpdates(true);
  });
}

export async function pollExternalUpdates(manual = false) {
  if (state.polling || document.hidden) return;
  const navGen = state.canvasNavGen;
  state.polling = true;
  state.lastExternalPollAt = performance.now();
  const canvasId = state.doc?.id;
  if (manual) setStatus('查询画布更新…', 'saving', undefined, 'sync');
  try {
    const list = await apiJson<{ canvases: SvgCanvasSummary[] }>('/canvases');
    if (navGen !== state.canvasNavGen || document.hidden) return;
    const known = new Map(state.summaries.map((summary) => [summary.id, summary]));
    const summaries = list.canvases.map((summary) => {
      const prior = known.get(summary.id);
      return prior && prior.revision > summary.revision ? prior : summary;
    });
    if (!deepEqual(state.summaries, summaries)) {
      state.summaries = summaries;
      renderCanvasMenu();
    }
    if (!state.doc && !state.savingCount && !state.unavailableCanvasLink && list.canvases.length) {
      await loadCanvas(list.canvases[0].id, true);
      return;
    }
    const latest = state.summaries.find((item) => item.id === state.doc?.id);
    if (latest) {
      state.pendingRemoteRevision = Math.max(state.pendingRemoteRevision, latest.revision);
      // A successful revision poll gives a previously failed document fetch another chance.
      failedSyncRevision = 0;
      await refreshCanvasRevision();
      if (manual && canvasId && state.doc?.id === canvasId && state.pendingRemoteRevision === 0) {
        setStatus('已同步到最新版本', 'saved', undefined, 'sync');
      }
    }
  } catch {
    if (
      canvasId &&
      navGen === state.canvasNavGen &&
      (manual || state.eventStream?.readyState !== 1)
    ) {
      setStatus('同步拉取失败', 'error', syncAction(canvasId), 'sync');
    }
  } finally {
    state.polling = false;
  }
}

export async function createNewCanvas() {
  if (newCanvasBtn.disabled) return;
  newCanvasBtn.disabled = true;
  const navGen = ++state.canvasNavGen;
  state.savingCount += 1;
  try {
    setCanvasMenuOpen(false);
    const ok = await flushPendingSavesBeforeSwitch(navGen);
    if (!ok) return;
    const nextIndex = state.summaries.length + 1;
    setStatus('创建画布…', 'saving');
    const result = await apiJson<{ canvas: SvgCanvasDocument }>('/canvases', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'SVG 画布 ' + nextIndex }),
    });
    if (navGen !== state.canvasNavGen) {
      syncSummaryFromDoc(result.canvas);
      renderCanvasMenu();
      return;
    }
    const finalOk = await flushPendingSavesBeforeSwitch(navGen);
    if (!finalOk) return;
    activateCanvas(result.canvas, false);
    showToast('已创建新画布');
  } catch (error) {
    setStatus('创建失败', 'error');
    showToast((error as Error).message || '创建画布失败。', 'error');
  } finally {
    newCanvasBtn.disabled = false;
    state.savingCount = Math.max(0, state.savingCount - 1);
  }
}
