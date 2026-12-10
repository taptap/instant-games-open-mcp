import {
  assemblyEditBanner,
  assemblyEditLabel,
  canvas,
  composeHeightInput,
  canvasSettingsBtn,
  canvasSettingsPanel,
  composeHint,
  composePanel,
  composePartsList,
  composePreviewCanvas,
  composeSvgBtn,
  composeTitleInput,
  composeWidthInput,
  deliverPanel,
  importPanel,
  inspectorBody,
  makeSvgIcon,
  shortcutsPanel,
  world,
} from './editorDom.js';
import { setCanvasMenuOpen } from './canvasMenu.js';
import {
  positionSelectionBar,
  pushAssemblyUndo,
  registerAssemblyUndoCommitter,
} from './canvasSelection.js';
import {
  assemblyBaseByNode,
  assemblyDraftNodes,
  assemblyEditGenByNode,
  camera,
  dirtyCanvasAssemblyDraftNodes,
  dirtyCanvasBaselines,
  dirtyCanvasDrafts,
  inlineCache,
  runtimes,
  selectedAssemblyPartIds,
  selectedIds,
  setSingleSelection,
  state,
} from './editorState.js';
import { setTool } from './toolbar.js';
import { renderInspector, setInspectorOpen } from './inspector.js';
import { renderAll } from './editorView.js';
import { focusNodeAt } from './camera.js';
import type {
  SvgArtboardNode,
  SvgAssemblyConfig,
  SvgAssemblyPart,
  SvgAssemblyPartGroup,
  SvgBlendMode,
  SvgCanvasDocument,
} from '../model.js';
import { queryByOrigId } from './controlsRuntime.js';
import { apiJson, setStatus, showToast } from './api.js';
import {
  mergeServerCanvasDoc,
  mergeServerCanvasResponse,
  runSerializedMutation,
  syncAssemblyBaselinesFromDoc,
} from './canvasPersistence.js';
import { mountCustomSelect } from './customSelect.js';
import { getArtboardNotice, setArtboardNotice, type ArtboardNotice } from './artboardFeedback.js';
import { formatViewBox, rawSvgUrl } from './artboardView.js';

export function setComposeOpen(open: boolean) {
  composePanel.hidden = !open;
  composeSvgBtn.dataset.open = String(open);
  if (open) {
    importPanel.hidden = true;
    deliverPanel.hidden = true;
    shortcutsPanel.hidden = true;
    canvasSettingsPanel.hidden = true;
    canvasSettingsBtn.setAttribute('aria-expanded', 'false');
    setCanvasMenuOpen(false);
  }
  positionSelectionBar();
}

export function enterAssemblyEditMode(nodeId: string, partIndex?: number, groupId?: string) {
  if (!state.doc) return;
  const node = state.doc.nodes.find((n) => n.id === nodeId);
  if (!node?.assembly) return;
  state.editingAssemblyId = node.id;
  if (groupId) {
    state.activeAssemblyGroupId = groupId;
    state.activeAssemblyPartIndex = null;
  } else {
    state.activeAssemblyGroupId = null;
    state.activeAssemblyPartIndex =
      typeof partIndex === 'number' && partIndex < node.assembly.parts.length ? partIndex : 0;
  }
  setSingleSelection(node.id);
  setTool('select');
  canvas.dataset.assemblyEdit = 'true';
  assemblyEditLabel.textContent = `正在编辑「${node.title}」内部部件 · 直接拖拽移动、角点缩放`;
  assemblyEditBanner.hidden = false;
  state.inspectorManuallyClosed = false;
  setInspectorOpen(true, 'qa');
  renderAll();
  focusNodeAt(node, Math.max(camera.scale, 1.35));
}

export function exitAssemblyEditMode() {
  if (!state.editingAssemblyId) return;
  state.editingAssemblyId = null;
  state.activeAssemblyPartIndex = null;
  state.activeAssemblyGroupId = null;
  selectedAssemblyPartIds.clear();
  delete canvas.dataset.assemblyEdit;
  assemblyEditBanner.hidden = true;
  renderAll();
}

export function liveUpdateAssemblyPartDom(node: SvgArtboardNode, partIndex: number) {
  const asm = node.assembly;
  if (!asm || !state.doc) return;
  const part = asm.parts[partIndex];
  if (!part) return;
  const grp = part.groupId ? (asm.groups || []).find((g) => g.id === part.groupId) : undefined;
  const gx = grp?.x ?? 0;
  const gy = grp?.y ?? 0;
  const src = state.doc.nodes.find((n) => n.id === part.sourceNodeId);
  const vbW = src?.viewBox.width || 100;
  const vbH = src?.viewBox.height || 100;
  const scale = part.scale ?? 1;
  const rot = part.rotation ?? 0;

  // 1. Live 60fps SVG <g> transform/opacity/blend update
  const rt = runtimes.get(node.id);
  if (rt) {
    const g = queryByOrigId(rt.svg, `part_${part.id}`) as SVGGElement | null;
    if (g) {
      const cx = Math.round(((vbW * scale) / 2) * 100) / 100;
      const cy = Math.round(((vbH * scale) / 2) * 100) / 100;
      const ops: string[] = [];
      if (part.x !== 0 || part.y !== 0) ops.push(`translate(${part.x} ${part.y})`);
      if (rot !== 0) ops.push(`rotate(${rot} ${cx} ${cy})`);
      if (scale !== 1) ops.push(`scale(${scale})`);
      if (part.flipX) ops.push(`translate(${vbW} 0) scale(-1 1)`);
      const nextTransform = ops.join(' ');
      if (nextTransform) g.setAttribute('transform', nextTransform);
      else g.removeAttribute('transform');
      if (rt.origTransforms.has(g)) {
        rt.origTransforms.set(g, nextTransform);
      }
      g.style.opacity = part.opacity !== undefined && part.opacity < 1 ? String(part.opacity) : '';
      g.style.mixBlendMode = part.blendMode && part.blendMode !== 'normal' ? part.blendMode : '';
    }
  }

  // 2. Live bounding box overlay sync
  const box = world.querySelector<HTMLElement>(
    `.artboard[data-node-id="${node.id}"] .assembly-part-box[data-part-index="${partIndex}"]`
  );
  if (box) {
    box.style.left = `${((part.x + gx) / Math.max(1, asm.width)) * 100}%`;
    box.style.top = `${((part.y + gy) / Math.max(1, asm.height)) * 100}%`;
    box.style.width = `${((vbW * scale) / Math.max(1, asm.width)) * 100}%`;
    box.style.height = `${((vbH * scale) / Math.max(1, asm.height)) * 100}%`;
  }
}

export function liveUpdateAssemblyGroupDom(node: SvgArtboardNode, groupId: string) {
  const asm = node.assembly;
  if (!asm || !state.doc) return;
  const grp = (asm.groups || []).find((g) => g.id === groupId);
  if (!grp) return;
  const gx = grp.x ?? 0;
  const gy = grp.y ?? 0;
  const gScale = grp.scale ?? 1;
  const gRot = grp.rotation ?? 0;

  const rt = runtimes.get(node.id);
  if (rt) {
    const g = queryByOrigId(rt.svg, `grp_${grp.id}`) as SVGGElement | null;
    if (g) {
      const ops: string[] = [];
      if (gx !== 0 || gy !== 0) ops.push(`translate(${gx} ${gy})`);
      if (gRot !== 0) ops.push(`rotate(${gRot} ${asm.width / 2} ${asm.height / 2})`);
      if (gScale !== 1) ops.push(`scale(${gScale})`);
      const nextTransform = ops.join(' ');
      if (nextTransform) g.setAttribute('transform', nextTransform);
      else g.removeAttribute('transform');
      if (rt.origTransforms.has(g)) {
        rt.origTransforms.set(g, nextTransform);
      }
      g.style.opacity = grp.opacity !== undefined && grp.opacity < 1 ? String(grp.opacity) : '';
      g.style.mixBlendMode = grp.blendMode && grp.blendMode !== 'normal' ? grp.blendMode : '';
    }
  }

  const frame = world.querySelector<HTMLElement>(
    `.artboard[data-node-id="${node.id}"] .artboard-frame`
  );
  if (frame) renderAssemblyEditOverlay(node, frame);
}

export function renderAssemblyEditOverlay(node: SvgArtboardNode, frame: HTMLElement) {
  const existing = frame.querySelector('.assembly-edit-layer');
  if (state.editingAssemblyId !== node.id || !node.assembly || !state.doc) {
    if (existing) existing.remove();
    return;
  }
  const asm = node.assembly;
  const groupMap = new Map((asm.groups || []).map((g) => [g.id, g]));
  const layer = (existing as HTMLElement) || document.createElement('div');
  layer.className = 'assembly-edit-layer';
  layer.replaceChildren();

  asm.parts.forEach((part, idx) => {
    const grp = part.groupId ? groupMap.get(part.groupId) : undefined;
    if (part.visible === false || grp?.visible === false) return;
    const gx = grp?.x ?? 0;
    const gy = grp?.y ?? 0;
    const src = state.doc!.nodes.find((n) => n.id === part.sourceNodeId);
    const vbW = src?.viewBox.width || 100;
    const vbH = src?.viewBox.height || 100;
    const scale = part.scale ?? 1;

    const box = document.createElement('div');
    box.className = 'assembly-part-box';
    box.dataset.partIndex = String(idx);
    box.dataset.locked = String(Boolean(part.locked || grp?.locked));
    box.dataset.active = String(
      state.activeAssemblyGroupId === null && state.activeAssemblyPartIndex === idx
    );
    box.style.left = `${((part.x + gx) / Math.max(1, asm.width)) * 100}%`;
    box.style.top = `${((part.y + gy) / Math.max(1, asm.height)) * 100}%`;
    box.style.width = `${((vbW * scale) / Math.max(1, asm.width)) * 100}%`;
    box.style.height = `${((vbH * scale) / Math.max(1, asm.height)) * 100}%`;

    const tag = document.createElement('span');
    tag.className = 'assembly-part-tag';
    tag.textContent = part.label || src?.title || part.id;
    box.append(tag);

    for (const corner of ['nw', 'ne', 'sw', 'se']) {
      const handle = document.createElement('div');
      handle.className = 'resize-handle';
      handle.dataset.corner = corner;
      handle.dataset.partCorner = corner;
      box.append(handle);
    }
    layer.append(box);
  });

  // If an assembly part group is selected, render a unified draggable group bounding box!
  if (state.activeAssemblyGroupId && groupMap.has(state.activeAssemblyGroupId)) {
    const grp = groupMap.get(state.activeAssemblyGroupId)!;
    if (grp.visible !== false) {
      const gx = grp.x ?? 0;
      const gy = grp.y ?? 0;
      const members = asm.parts.filter((p) => p.groupId === grp.id && p.visible !== false);
      if (members.length > 0) {
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const p of members) {
          const src = state.doc!.nodes.find((n) => n.id === p.sourceNodeId);
          const w = (src?.viewBox.width || 100) * (p.scale ?? 1);
          const h = (src?.viewBox.height || 100) * (p.scale ?? 1);
          minX = Math.min(minX, p.x + gx);
          minY = Math.min(minY, p.y + gy);
          maxX = Math.max(maxX, p.x + gx + w);
          maxY = Math.max(maxY, p.y + gy + h);
        }
        const gBox = document.createElement('div');
        gBox.className = 'assembly-part-box';
        gBox.dataset.isGroup = 'true';
        gBox.dataset.groupId = grp.id;
        gBox.dataset.locked = String(Boolean(grp.locked));
        gBox.dataset.active = 'true';
        gBox.style.left = `${(minX / Math.max(1, asm.width)) * 100}%`;
        gBox.style.top = `${(minY / Math.max(1, asm.height)) * 100}%`;
        gBox.style.width = `${(Math.max(16, maxX - minX) / Math.max(1, asm.width)) * 100}%`;
        gBox.style.height = `${(Math.max(16, maxY - minY) / Math.max(1, asm.height)) * 100}%`;
        const tag = document.createElement('span');
        tag.className = 'assembly-part-tag';
        tag.textContent = `分组：${grp.name}（拖动整组迁移）`;
        gBox.append(tag);
        layer.append(gBox);
      }
    }
  }

  if (!existing) frame.append(layer);
}

function invalidateAssemblyCacheTransitively(rootNodeId: string) {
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

let pendingAssemblySave: {
  canvasId: string;
  nodeId: string;
  editGen: number;
  initSeq: number;
} | null = null;

async function commitAssemblyConfig(
  canvasId: string,
  nodeId: string,
  explicitAssembly: SvgAssemblyConfig | undefined,
  options: {
    pushUndo?: boolean;
    toastMsg?: string;
    editGen?: number;
    initSeq?: number;
    mayCommit?: () => boolean;
  } = {}
): Promise<boolean> {
  const currentDraft = () =>
    assemblyDraftNodes.has(nodeId) && assemblyEditGenByNode.get(nodeId) === options.editGen;
  if (state.doc?.id !== canvasId || (!explicitAssembly && !currentDraft())) return false;
  const pending: ArtboardNotice = { feedback: { label: '更新组合中…', tone: 'active' } };
  if (state.doc?.id === canvasId) {
    setArtboardNotice(canvasId, nodeId, pending);
    renderAll();
  }
  const settle = (notice?: ArtboardNotice) => {
    if (state.doc?.id !== canvasId || getArtboardNotice(canvasId, nodeId) !== pending) return;
    setArtboardNotice(canvasId, nodeId, notice);
    renderAll();
  };
  const fail = (detail: string) =>
    settle({
      feedback: {
        label: '组合更新失败',
        tone: 'error',
        detail,
        action: {
          label: '重试',
          run: () => {
            const live =
              state.doc?.id === canvasId && state.doc.nodes.find((entry) => entry.id === nodeId);
            if (!live || !live.assembly) return;
            const editGen = assemblyEditGenByNode.get(nodeId);
            void commitAssemblyConfig(canvasId, nodeId, explicitAssembly, {
              ...options,
              editGen,
              mayCommit: undefined,
            });
          },
        },
      },
      highlight: 'failed',
    });
  let committedBaseline: SvgAssemblyConfig | undefined;
  try {
    const ok = await runSerializedMutation(
      canvasId,
      '更新组合…',
      async () => {
        if (!state.doc || state.doc.id !== canvasId) return false;
        const live = state.doc.nodes.find((node) => node.id === nodeId);
        if (!explicitAssembly && !currentDraft()) return false;
        const nextAssembly = explicitAssembly ?? live?.assembly;
        if (!nextAssembly) return false;
        // Read the latest server-confirmed baseline INSIDE the serialized queue so sequential edits chain S0->S1->S2!
        committedBaseline = assemblyBaseByNode.get(nodeId)
          ? structuredClone(assemblyBaseByNode.get(nodeId)!)
          : undefined;
        const submitted = structuredClone(nextAssembly);
        const base = dirtyCanvasBaselines.get(canvasId);
        const result = await apiJson<{ canvas: SvgCanvasDocument; node: SvgArtboardNode }>(
          '/canvases/' + encodeURIComponent(canvasId) + '/assemblies/' + encodeURIComponent(nodeId),
          {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              width: submitted.width,
              height: submitted.height,
              parts: submitted.parts,
              groups: submitted.groups || [],
              expectedRevision: state.doc.revision,
            }),
          }
        );
        if (state.doc?.id !== canvasId) return false;
        const isLatestEdit =
          Boolean(explicitAssembly) || assemblyEditGenByNode.get(nodeId) === options.editGen;
        if (isLatestEdit) {
          assemblyDraftNodes.delete(nodeId);
          if (assemblyDraftNodes.size === 0) {
            dirtyCanvasAssemblyDraftNodes.delete(canvasId);
          } else {
            dirtyCanvasAssemblyDraftNodes.set(canvasId, new Set(assemblyDraftNodes));
          }
        }
        mergeServerCanvasResponse(result.canvas, {
          updatedNodeIds: [nodeId],
          ...(!isLatestEdit && base
            ? {
                baseDoc: {
                  ...base,
                  nodes: base.nodes.map((node) =>
                    node.id === nodeId ? { ...node, assembly: submitted } : node
                  ),
                },
              }
            : {}),
        });
        invalidateAssemblyCacheTransitively(nodeId);
        const savedAssembly = result.node.assembly
          ? structuredClone(result.node.assembly)
          : submitted;
        assemblyBaseByNode.set(nodeId, structuredClone(savedAssembly));
        if (!state.layoutDirty && assemblyDraftNodes.size === 0) {
          state.hasDirtyLocalEdits = false;
          dirtyCanvasDrafts.delete(canvasId);
        }
        if (options.pushUndo !== false && committedBaseline) {
          pushAssemblyUndo(canvasId, nodeId, committedBaseline, savedAssembly, options.initSeq);
        }
        renderAll();
        setStatus(
          state.layoutDirty || assemblyDraftNodes.size > 0
            ? '存在待保存本地改动…'
            : '已保存到 ' + state.editorInfo.storageHint,
          state.layoutDirty || assemblyDraftNodes.size > 0 ? 'saving' : 'saved'
        );
        if (options.toastMsg) showToast(options.toastMsg);
        return true;
      },
      { mayCommit: options.mayCommit }
    );
    if (ok) settle({ feedback: { label: '组合已更新' }, highlight: 'done', waitsForPreview: true });
    else settle();
    return ok === true;
  } catch (error) {
    const err = error as Error & { status?: number; code?: string };
    const isConflict = err.status === 409 || err.code === 'REVISION_CONFLICT';
    const isLatestEdit =
      Boolean(explicitAssembly) || assemblyEditGenByNode.get(nodeId) === options.editGen;
    if (isConflict && state.doc?.id === canvasId) {
      // Preserve the user's uncommitted assembly draft & marker on 409 and rebase onto latest revision!
      assemblyDraftNodes.add(nodeId);
      state.hasDirtyLocalEdits = true;
      try {
        const { canvas: latest } = await apiJson<{ canvas: SvgCanvasDocument }>(
          '/canvases/' + encodeURIComponent(canvasId)
        );
        if (state.doc?.id === canvasId && latest.revision > state.doc.revision) {
          syncAssemblyBaselinesFromDoc(latest);
          state.doc = mergeServerCanvasDoc(state.doc, latest, true, {
            baseDoc: dirtyCanvasBaselines.get(canvasId),
            addedNodeIds: latest.nodes.map((node) => node.id),
            addedEdgeIds: (latest.edges ?? []).map((edge) => edge.id),
            draftAssemblyNodeIds: assemblyDraftNodes,
          });
          dirtyCanvasBaselines.set(canvasId, structuredClone(latest));
        }
      } catch {
        // Keep current local assembly draft intact even if fetching latest revision fails.
      }
      if (state.doc?.id === canvasId) {
        dirtyCanvasDrafts.set(canvasId, structuredClone(state.doc));
        dirtyCanvasAssemblyDraftNodes.set(canvasId, new Set(assemblyDraftNodes));
        renderAll();
      }
      fail('远端版本已更新，组合草稿已保留');
      setStatus('远端版本已更新 · 已保留组合草稿，可再次保存', 'error');
      showToast('画布有远端更新，已基于最新版本保留你的组合草稿，请再次保存。', 'error');
      return false;
    }
    // Only roll back local assembly draft for non-conflict hard rejections if no newer edit superseded it.
    if (state.doc?.id === canvasId && isLatestEdit && !options.mayCommit) {
      assemblyDraftNodes.delete(nodeId);
      if (assemblyDraftNodes.size === 0) {
        dirtyCanvasAssemblyDraftNodes.delete(canvasId);
      } else {
        dirtyCanvasAssemblyDraftNodes.set(canvasId, new Set(assemblyDraftNodes));
      }
      const fallback = assemblyBaseByNode.get(nodeId) ?? committedBaseline;
      if (fallback) {
        const liveNode = state.doc.nodes.find((n) => n.id === nodeId);
        if (liveNode) {
          liveNode.assembly = structuredClone(fallback);
          renderAll();
        }
      }
    }
    fail(err.message || '更新组合装配失败');
    setStatus('组合更新失败', 'error');
    showToast(err.message || '更新组合装配失败。', 'error');
    return false;
  }
}

export async function commitPendingAssemblyDrafts(mayCommit?: () => boolean): Promise<boolean> {
  if (!state.doc || assemblyDraftNodes.size === 0) return true;
  const canvasId = state.doc.id;
  let allOk = true;
  for (const nodeId of Array.from(assemblyDraftNodes)) {
    if (state.doc?.id !== canvasId) return false;
    const liveNode = state.doc.nodes.find((n) => n.id === nodeId);
    if (!liveNode?.assembly) {
      assemblyDraftNodes.delete(nodeId);
      continue;
    }
    const editGen = assemblyEditGenByNode.get(nodeId);
    const ok = await commitAssemblyConfig(canvasId, nodeId, undefined, {
      pushUndo: true,
      editGen,
      mayCommit,
    });
    if (!ok) allOk = false;
  }
  return allOk && assemblyDraftNodes.size === 0;
}

state.commitPendingAssemblyDrafts = commitPendingAssemblyDrafts;

registerAssemblyUndoCommitter((canvasId, nodeId, assembly, toastMsg) =>
  commitAssemblyConfig(canvasId, nodeId, assembly, { pushUndo: false, toastMsg })
);

function flushPendingAssemblySave() {
  if (!pendingAssemblySave) return;
  window.clearTimeout(state.assemblySaveTimer);
  state.assemblySaveTimer = undefined;
  const pending = pendingAssemblySave;
  pendingAssemblySave = null;
  void commitAssemblyConfig(pending.canvasId, pending.nodeId, undefined, {
    pushUndo: true,
    editGen: pending.editGen,
    initSeq: pending.initSeq,
  });
}

state.pendingAssemblyFlush = flushPendingAssemblySave;

export function scheduleAssemblySave(
  nodeId: string,
  nextAssembly: SvgAssemblyConfig,
  immediate = false
) {
  if (!state.doc) return;
  const canvasId = state.doc.id;
  const live = state.doc.nodes.find((node) => node.id === nodeId);
  if (!live?.assembly) return;
  live.assembly = nextAssembly;
  const editGen = (assemblyEditGenByNode.get(nodeId) ?? 0) + 1;
  assemblyEditGenByNode.set(nodeId, editGen);
  assemblyDraftNodes.add(nodeId);
  const initSeq = ++state.historySeq;
  if (
    pendingAssemblySave &&
    (pendingAssemblySave.canvasId !== canvasId || pendingAssemblySave.nodeId !== nodeId)
  ) {
    flushPendingAssemblySave();
  }
  window.clearTimeout(state.assemblySaveTimer);
  state.assemblySaveTimer = undefined;
  pendingAssemblySave = { canvasId, nodeId, editGen, initSeq };
  if (immediate) {
    flushPendingAssemblySave();
  } else {
    state.assemblySaveTimer = window.setTimeout(flushPendingAssemblySave, 220);
  }
}

export function renderAssemblyCard(node: SvgArtboardNode) {
  if (!node.assembly || !state.doc) return;
  const assembly = node.assembly;
  const parts = assembly.parts;
  const groups = assembly.groups || [];
  const isEditingThis = state.editingAssemblyId === node.id;

  const section = document.createElement('div');
  section.className = 'qa-section';
  const head = document.createElement('div');
  head.className = 'qa-card-head';
  const title = document.createElement('span');
  title.className = 'qa-card-title';
  title.textContent = `组合部件 (${parts.length})`;

  const headRight = document.createElement('div');
  headRight.style.display = 'flex';
  headRight.style.alignItems = 'center';
  headRight.style.gap = '4px';

  const commitAssembly = (
    nextParts: SvgAssemblyPart[],
    nextGroups: SvgAssemblyPartGroup[] = groups,
    immediate = true
  ) => {
    if (nextParts.length === 0) {
      showToast('组合画板至少需要保留 1 个部件', 'error');
      return;
    }
    const usedGids = new Set(nextParts.map((p) => p.groupId).filter(Boolean));
    const cleanGroups = nextGroups.filter((g) => usedGids.has(g.id));
    const nextAsm: SvgAssemblyConfig = {
      ...assembly,
      parts: nextParts,
      ...(cleanGroups.length > 0 ? { groups: cleanGroups } : {}),
    };
    if (cleanGroups.length === 0) delete nextAsm.groups;
    node.assembly = nextAsm;
    scheduleAssemblySave(node.id, nextAsm, immediate);
    if (!immediate) renderInspector();
  };

  const groupBtn = document.createElement('button');
  groupBtn.type = 'button';
  groupBtn.className = 'chip-btn';
  groupBtn.textContent = '打组';
  groupBtn.dataset.tooltip = '将选中部件（或未分组部件）打组以便整体迁移';
  groupBtn.addEventListener('click', () => {
    const targetIds =
      selectedAssemblyPartIds.size >= 1
        ? new Set(selectedAssemblyPartIds)
        : new Set(
            state.activeAssemblyPartIndex !== null && parts[state.activeAssemblyPartIndex]
              ? [parts[state.activeAssemblyPartIndex].id]
              : parts.filter((p) => !p.groupId).map((p) => p.id)
          );
    if (targetIds.size === 0) {
      showToast('请先点选或 Ctrl+点击多选要打组的部件');
      return;
    }
    const gid = `grp_${Date.now().toString(36).slice(-4)}`;
    const gName = `部件组 ${groups.length + 1}`;
    const nextGroups: SvgAssemblyPartGroup[] = [...groups, { id: gid, name: gName }];
    const nextParts = parts.map((p) => (targetIds.has(p.id) ? { ...p, groupId: gid } : p));
    selectedAssemblyPartIds.clear();
    state.activeAssemblyGroupId = gid;
    state.activeAssemblyPartIndex = null;
    commitAssembly(nextParts, nextGroups, true);
    showToast(`已创建部件组：${gName}（可拖放其他部件进组）`);
  });

  const directBtn = document.createElement('button');
  directBtn.type = 'button';
  directBtn.className = 'chip-btn';
  directBtn.setAttribute('aria-pressed', String(isEditingThis));
  directBtn.textContent = isEditingThis ? '完成调整' : '画布调位置';
  directBtn.addEventListener('click', () => {
    if (isEditingThis) exitAssemblyEditMode();
    else enterAssemblyEditMode(node.id);
  });

  const syncBtn = document.createElement('button');
  syncBtn.type = 'button';
  syncBtn.className = 'qa-reset-btn';
  syncBtn.textContent = '同步';
  syncBtn.dataset.tooltip = '重新同步各源部件最新 SVG';
  syncBtn.addEventListener('click', () => {
    scheduleAssemblySave(node.id, assembly, true);
  });

  headRight.append(groupBtn, directBtn, syncBtn);
  head.append(title, headRight);
  section.append(head);

  // Micro Layer Bar (Blend Mode + Opacity for active part or active group)
  const activeGroup = state.activeAssemblyGroupId
    ? groups.find((g) => g.id === state.activeAssemblyGroupId)
    : undefined;
  const activePartIdx =
    !activeGroup && state.activeAssemblyPartIndex !== null && parts[state.activeAssemblyPartIndex]
      ? state.activeAssemblyPartIndex
      : !activeGroup && parts.length > 0
        ? 0
        : null;
  const activePart = activePartIdx !== null ? parts[activePartIdx] : undefined;

  if (activeGroup || activePart) {
    const psBar = document.createElement('div');
    psBar.className = 'ps-layer-bar';

    const blendSel = document.createElement('select');
    blendSel.className = 'ps-blend-select';
    blendSel.title = '混合模式';
    const blendOptions: Array<[SvgBlendMode, string]> = [
      ['normal', '正常'],
      ['multiply', '正片叠底'],
      ['screen', '滤色'],
      ['overlay', '叠加'],
      ['darken', '变暗'],
      ['lighten', '变亮'],
    ];
    const curBlend = (activeGroup?.blendMode || activePart?.blendMode || 'normal') as SvgBlendMode;
    for (const [val, label] of blendOptions) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = label;
      opt.selected = curBlend === val;
      blendSel.append(opt);
    }
    blendSel.addEventListener('change', () => {
      const nextBlend = blendSel.value as SvgBlendMode;
      if (activeGroup) {
        const nextGroups = groups.map((g) =>
          g.id === activeGroup.id
            ? { ...g, blendMode: nextBlend === 'normal' ? undefined : nextBlend }
            : g
        );
        activeGroup.blendMode = nextBlend === 'normal' ? undefined : nextBlend;
        liveUpdateAssemblyGroupDom(node, activeGroup.id);
        commitAssembly(parts, nextGroups, true);
      } else if (activePartIdx !== null && activePart) {
        activePart.blendMode = nextBlend === 'normal' ? undefined : nextBlend;
        liveUpdateAssemblyPartDom(node, activePartIdx);
        commitAssembly(parts.slice(), groups, true);
      }
    });

    const opWrap = document.createElement('div');
    opWrap.className = 'ps-opacity-wrap';
    const opLabel = document.createElement('span');
    opLabel.textContent = '透明';
    const opRange = document.createElement('input');
    opRange.type = 'range';
    opRange.min = '0';
    opRange.max = '100';
    const curOp = Math.round(((activeGroup?.opacity ?? activePart?.opacity ?? 1) as number) * 100);
    opRange.value = String(curOp);
    const opVal = document.createElement('span');
    opVal.className = 'ps-opacity-val';
    opVal.textContent = `${curOp}%`;
    opRange.addEventListener('input', () => {
      const pct = Number(opRange.value);
      opVal.textContent = `${pct}%`;
      const op = Math.round((pct / 100) * 100) / 100;
      if (activeGroup) {
        activeGroup.opacity = op < 1 ? op : undefined;
        liveUpdateAssemblyGroupDom(node, activeGroup.id);
      } else if (activePartIdx !== null && activePart) {
        activePart.opacity = op < 1 ? op : undefined;
        liveUpdateAssemblyPartDom(node, activePartIdx);
      }
    });
    opRange.addEventListener('change', () => {
      commitAssembly(parts.slice(), groups.slice(), true);
    });
    opWrap.append(opLabel, opRange, opVal);
    psBar.append(blendSel, opWrap);
    mountCustomSelect(blendSel, { compact: true });
    section.append(psBar);
  }

  const list = document.createElement('div');
  list.className = 'layer-tree';
  let draggingPartIdx: number | null = null;

  const startInlineNameEdit = (
    hostEl: HTMLElement,
    initial: string,
    onCommit: (nextName: string) => void
  ) => {
    if (hostEl.querySelector('input')) return;
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'part-name-input';
    inp.value = initial;
    inp.addEventListener('click', (ev) => ev.stopPropagation());
    inp.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    hostEl.replaceChildren(inp);
    inp.focus();
    inp.select();
    let done = false;
    const finish = (save: boolean) => {
      if (done) return;
      done = true;
      const val = inp.value.trim();
      if (save && val && val !== initial) onCommit(val.slice(0, 64));
      else renderInspector();
    };
    inp.addEventListener('blur', () => finish(true));
    inp.addEventListener('keydown', (ke) => {
      ke.stopPropagation();
      if (ke.key === 'Enter') {
        ke.preventDefault();
        inp.blur();
      } else if (ke.key === 'Escape') {
        ke.preventDefault();
        finish(false);
      }
    });
  };

  const renderPartRow = (part: SvgAssemblyPart, index: number, inGroup: boolean) => {
    const src = state.doc!.nodes.find((n) => n.id === part.sourceNodeId);
    const row = document.createElement('div');
    row.className = 'part-flat-row';
    row.draggable = true;
    row.dataset.inGroup = String(inGroup);
    row.dataset.locked = String(Boolean(part.locked));
    row.dataset.checked = String(selectedAssemblyPartIds.has(part.id));
    row.dataset.active = String(
      isEditingThis &&
        state.activeAssemblyGroupId === null &&
        state.activeAssemblyPartIndex === index
    );

    row.addEventListener('dragstart', (ev) => {
      draggingPartIdx = index;
      if (ev.dataTransfer) {
        ev.dataTransfer.effectAllowed = 'move';
        ev.dataTransfer.setData('text/plain', String(index));
      }
    });
    row.addEventListener('dragend', () => {
      draggingPartIdx = null;
      for (const el of Array.from(list.querySelectorAll('[data-drop-target="true"]'))) {
        delete (el as HTMLElement).dataset.dropTarget;
      }
    });
    row.addEventListener('dragover', (ev) => {
      if (draggingPartIdx === null || draggingPartIdx === index) return;
      ev.preventDefault();
      row.dataset.dropTarget = 'true';
    });
    row.addEventListener('dragleave', () => {
      delete row.dataset.dropTarget;
    });
    row.addEventListener('drop', (ev) => {
      ev.preventDefault();
      delete row.dataset.dropTarget;
      if (draggingPartIdx === null || draggingPartIdx === index) return;
      const next = parts.slice();
      const [moved] = next.splice(draggingPartIdx, 1);
      const targetGroupId = part.groupId;
      const updatedMoved: SvgAssemblyPart = { ...moved };
      if (targetGroupId) updatedMoved.groupId = targetGroupId;
      else delete updatedMoved.groupId;
      const targetIdx = draggingPartIdx < index ? index - 1 : index;
      next.splice(targetIdx, 0, updatedMoved);
      draggingPartIdx = null;
      commitAssembly(next, groups, true);
    });

    if (src) {
      const thumb = document.createElement('img');
      thumb.className = 'part-thumb';
      thumb.src = rawSvgUrl(state.doc!.id, src);
      thumb.alt = '';
      row.append(thumb);
    }

    const nameEl = document.createElement('span');
    nameEl.className = 'part-flat-name';
    nameEl.textContent = part.label || src?.title || part.id;
    nameEl.title = '单击选中（Ctrl 多选打组），双击改名，拖拽换层/进组';
    nameEl.addEventListener('dblclick', (ev) => {
      ev.stopPropagation();
      startInlineNameEdit(nameEl, part.label || src?.title || part.id, (nextName) => {
        commitAssembly(
          parts.map((p, i) => (i === index ? { ...p, label: nextName } : p)),
          groups,
          true
        );
      });
    });
    row.append(nameEl);

    row.addEventListener('click', (ev) => {
      if (ev.ctrlKey || ev.metaKey || ev.shiftKey) {
        if (selectedAssemblyPartIds.has(part.id)) selectedAssemblyPartIds.delete(part.id);
        else selectedAssemblyPartIds.add(part.id);
        renderInspector();
        return;
      }
      selectedAssemblyPartIds.clear();
      selectedAssemblyPartIds.add(part.id);
      enterAssemblyEditMode(node.id, index);
    });

    const actions = document.createElement('div');
    actions.className = 'part-flat-actions';
    actions.addEventListener('click', (ev) => ev.stopPropagation());

    const visBtn = document.createElement('button');
    visBtn.type = 'button';
    visBtn.className = 'svg-icon-btn';
    visBtn.dataset.dim = String(part.visible === false);
    visBtn.dataset.tooltip = part.visible === false ? '显示部件' : '隐藏部件';
    visBtn.append(makeSvgIcon(part.visible === false ? 'eyeOff' : 'eye'));
    visBtn.addEventListener('click', () => {
      commitAssembly(
        parts.map((p, i) =>
          i === index ? { ...p, visible: p.visible === false ? true : false } : p
        ),
        groups,
        true
      );
    });

    const lockBtn = document.createElement('button');
    lockBtn.type = 'button';
    lockBtn.className = 'svg-icon-btn';
    lockBtn.dataset.dim = String(!part.locked);
    lockBtn.dataset.tooltip = part.locked ? '解锁部件' : '锁定部件（防误拖）';
    lockBtn.append(makeSvgIcon(part.locked ? 'lock' : 'unlock'));
    lockBtn.addEventListener('click', () => {
      commitAssembly(
        parts.map((p, i) => (i === index ? { ...p, locked: !p.locked } : p)),
        groups,
        true
      );
    });

    const flipBtn = document.createElement('button');
    flipBtn.type = 'button';
    flipBtn.className = 'svg-icon-btn';
    flipBtn.dataset.tooltip = '镜像部件';
    flipBtn.append(makeSvgIcon('flip'));
    flipBtn.addEventListener('click', () => {
      commitAssembly(
        parts.map((p, i) => (i === index ? { ...p, flipX: !p.flipX } : p)),
        groups,
        true
      );
    });

    const dupBtn = document.createElement('button');
    dupBtn.type = 'button';
    dupBtn.className = 'svg-icon-btn';
    dupBtn.dataset.tooltip = '复制部件';
    dupBtn.append(makeSvgIcon('copy'));
    dupBtn.addEventListener('click', () => {
      const clone: SvgAssemblyPart = {
        ...part,
        id: `part_${Date.now().toString(36).slice(-4)}`,
        label: `${part.label || src?.title || part.id} 副本`.slice(0, 64),
        x: Math.round(part.x + 14),
        y: Math.round(part.y + 14),
      };
      const next = parts.slice();
      next.splice(index + 1, 0, clone);
      commitAssembly(next, groups, true);
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'svg-icon-btn';
    delBtn.dataset.tooltip = '移除部件';
    delBtn.disabled = parts.length <= 1;
    delBtn.append(makeSvgIcon('trash'));
    delBtn.addEventListener('click', () => {
      commitAssembly(
        parts.filter((_, i) => i !== index),
        groups,
        true
      );
    });

    actions.append(visBtn, lockBtn, flipBtn, dupBtn, delBtn);
    row.append(actions);
    list.append(row);
  };

  const groupMap = new Map(groups.map((g) => [g.id, g]));
  const renderedGroups = new Set<string>();

  for (let i = parts.length - 1; i >= 0; i -= 1) {
    const part = parts[i];
    const gid = part.groupId;
    if (!gid || !groupMap.has(gid)) {
      renderPartRow(part, i, false);
      continue;
    }
    if (renderedGroups.has(gid)) continue;
    renderedGroups.add(gid);
    const grp = groupMap.get(gid)!;
    const memberEntries = parts
      .map((p, idx) => ({ p, idx }))
      .filter((e) => e.p.groupId === gid)
      .reverse();

    const gRow = document.createElement('div');
    gRow.className = 'part-group-row';
    gRow.dataset.active = String(isEditingThis && state.activeAssemblyGroupId === grp.id);

    gRow.addEventListener('dragover', (ev) => {
      if (draggingPartIdx === null) return;
      ev.preventDefault();
      gRow.dataset.dropTarget = 'true';
    });
    gRow.addEventListener('dragleave', () => {
      delete gRow.dataset.dropTarget;
    });
    gRow.addEventListener('drop', (ev) => {
      ev.preventDefault();
      delete gRow.dataset.dropTarget;
      if (draggingPartIdx === null) return;
      const idxToMove = draggingPartIdx;
      draggingPartIdx = null;
      commitAssembly(
        parts.map((p, idx) => (idx === idxToMove ? { ...p, groupId: grp.id } : p)),
        groups,
        true
      );
      showToast(`已移入分组：${grp.name}`);
    });

    const caret = document.createElement('button');
    caret.type = 'button';
    caret.className = 'layer-caret';
    caret.dataset.collapsed = String(Boolean(grp.collapsed));
    caret.append(makeSvgIcon('chevron'));
    caret.addEventListener('click', (ev) => {
      ev.stopPropagation();
      commitAssembly(
        parts,
        groups.map((g) => (g.id === grp.id ? { ...g, collapsed: !g.collapsed } : g)),
        true
      );
    });

    const fIcon = document.createElement('span');
    fIcon.className = 'part-group-icon';
    fIcon.append(makeSvgIcon('folder'));

    const gName = document.createElement('span');
    gName.className = 'part-flat-name';
    gName.textContent = `${grp.name} (${memberEntries.length})`;
    gName.title = '单击选中整组在画布一起拖动，双击重命名，拖部件至此进组';
    gName.addEventListener('dblclick', (ev) => {
      ev.stopPropagation();
      startInlineNameEdit(gName, grp.name, (nextName) => {
        commitAssembly(
          parts,
          groups.map((g) => (g.id === grp.id ? { ...g, name: nextName } : g)),
          true
        );
      });
    });

    gRow.addEventListener('click', () => {
      enterAssemblyEditMode(node.id, undefined, grp.id);
    });

    const gActions = document.createElement('div');
    gActions.className = 'part-flat-actions';
    gActions.addEventListener('click', (ev) => ev.stopPropagation());

    const gVis = document.createElement('button');
    gVis.type = 'button';
    gVis.className = 'svg-icon-btn';
    gVis.dataset.dim = String(grp.visible === false);
    gVis.dataset.tooltip = grp.visible === false ? '显示整组' : '隐藏整组';
    gVis.append(makeSvgIcon(grp.visible === false ? 'eyeOff' : 'eye'));
    gVis.addEventListener('click', () => {
      commitAssembly(
        parts,
        groups.map((g) =>
          g.id === grp.id ? { ...g, visible: g.visible === false ? true : false } : g
        ),
        true
      );
    });

    const gLock = document.createElement('button');
    gLock.type = 'button';
    gLock.className = 'svg-icon-btn';
    gLock.dataset.dim = String(!grp.locked);
    gLock.dataset.tooltip = grp.locked ? '解锁分组' : '锁定分组';
    gLock.append(makeSvgIcon(grp.locked ? 'lock' : 'unlock'));
    gLock.addEventListener('click', () => {
      commitAssembly(
        parts,
        groups.map((g) => (g.id === grp.id ? { ...g, locked: !g.locked } : g)),
        true
      );
    });

    const gUngroup = document.createElement('button');
    gUngroup.type = 'button';
    gUngroup.className = 'svg-icon-btn';
    gUngroup.dataset.tooltip = '解散分组（保留部件）';
    gUngroup.append(makeSvgIcon('ungroup'));
    gUngroup.addEventListener('click', () => {
      const gx = grp.x ?? 0;
      const gy = grp.y ?? 0;
      const nextParts = parts.map((p) => {
        if (p.groupId !== grp.id) return p;
        const copy = { ...p, x: Math.round(p.x + gx), y: Math.round(p.y + gy) };
        delete copy.groupId;
        return copy;
      });
      if (state.activeAssemblyGroupId === grp.id) state.activeAssemblyGroupId = null;
      commitAssembly(
        nextParts,
        groups.filter((g) => g.id !== grp.id),
        true
      );
      showToast('已解散部件组');
    });

    gActions.append(gVis, gLock, gUngroup);
    gRow.append(caret, fIcon, gName, gActions);
    list.append(gRow);

    if (!grp.collapsed) {
      for (const m of memberEntries) {
        renderPartRow(m.p, m.idx, true);
      }
    }
  }

  if (groups.length > 0) {
    const rootDrop = document.createElement('div');
    rootDrop.className = 'part-root-dropzone';
    rootDrop.textContent = '拖拽部件到此处移出分组';
    rootDrop.addEventListener('dragover', (ev) => {
      if (draggingPartIdx === null) return;
      ev.preventDefault();
      rootDrop.dataset.dropTarget = 'true';
    });
    rootDrop.addEventListener('dragleave', () => {
      delete rootDrop.dataset.dropTarget;
    });
    rootDrop.addEventListener('drop', (ev) => {
      ev.preventDefault();
      delete rootDrop.dataset.dropTarget;
      if (draggingPartIdx === null) return;
      const idxToMove = draggingPartIdx;
      draggingPartIdx = null;
      commitAssembly(
        parts.map((p, idx) => {
          if (idx !== idxToMove) return p;
          const copy = { ...p };
          delete copy.groupId;
          return copy;
        }),
        groups,
        true
      );
    });
    list.append(rootDrop);
  }

  section.append(list);

  const candidates = state.doc.nodes.filter((n) => n.id !== node.id && !n.assembly);
  if (candidates.length > 0) {
    const addRow = document.createElement('div');
    addRow.className = 'assembly-add-row';
    const sel = document.createElement('select');
    sel.className = 'assembly-select';
    for (const c of candidates) {
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = c.title;
      sel.append(opt);
    }
    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'chip-btn';
    addBtn.textContent = '+ 添加';
    addBtn.addEventListener('click', () => {
      const chosen = candidates.find((c) => c.id === sel.value);
      if (!chosen) return;
      const slotId = `part_${Date.now().toString(36).slice(-4)}`;
      const fitScale = Math.min(
        1,
        (assembly.width * 0.65) / Math.max(1, chosen.viewBox.width),
        (assembly.height * 0.65) / Math.max(1, chosen.viewBox.height)
      );
      const scale = Math.round(fitScale * 100) / 100;
      const cx = Math.round((assembly.width - chosen.viewBox.width * scale) / 2);
      const cy = Math.round((assembly.height - chosen.viewBox.height * scale) / 2);
      commitAssembly(
        [
          ...parts,
          {
            id: slotId,
            label: chosen.title,
            sourceNodeId: chosen.id,
            ...(state.activeAssemblyGroupId ? { groupId: state.activeAssemblyGroupId } : {}),
            x: cx,
            y: cy,
            ...(scale !== 1 ? { scale } : {}),
          },
        ],
        groups,
        true
      );
    });
    addRow.append(sel, addBtn);
    mountCustomSelect(sel, { block: true });
    section.append(addRow);
  }

  inspectorBody.append(section);
}

function updateComposePreview() {
  if (!state.doc) return;
  const checkedIds = Array.from(
    composePartsList.querySelectorAll<HTMLInputElement>('input[type="checkbox"]:checked')
  ).map((el) => el.value);
  const stageW = Math.max(32, Math.min(4096, Number(composeWidthInput.value) || 420));
  const stageH = Math.max(32, Math.min(4096, Number(composeHeightInput.value) || 420));
  composePreviewCanvas.style.aspectRatio = `${stageW} / ${stageH}`;
  composePreviewCanvas.replaceChildren();
  composeHint.textContent = `已选 ${checkedIds.length} 个部件`;

  for (const id of checkedIds) {
    const src = state.doc.nodes.find((n) => n.id === id);
    if (!src) continue;
    const fitScale = Math.min(
      (stageW * 0.8) / Math.max(1, src.viewBox.width),
      (stageH * 0.8) / Math.max(1, src.viewBox.height)
    );
    const scale =
      src.viewBox.width > stageW * 0.85 || src.viewBox.height > stageH * 0.85 ? fitScale : 1;
    const drawW = src.viewBox.width * scale;
    const drawH = src.viewBox.height * scale;
    const img = document.createElement('img');
    img.src = rawSvgUrl(state.doc.id, src);
    img.alt = src.title;
    img.style.width = `${(drawW / stageW) * 100}%`;
    img.style.height = `${(drawH / stageH) * 100}%`;
    img.style.left = `${((stageW - drawW) / 2 / stageW) * 100}%`;
    img.style.top = `${((stageH - drawH) / 2 / stageH) * 100}%`;
    composePreviewCanvas.append(img);
  }
}

export function openComposePanel(preselectIds?: string[]) {
  if (!state.doc || state.doc.nodes.filter((n) => !n.assembly).length === 0) {
    showToast('画布上至少需要有 1 个 SVG 画板才能创建组合装配', 'error');
    return;
  }
  const candidates = state.doc.nodes.filter((n) => !n.assembly);
  const chosenSet = new Set(
    preselectIds && preselectIds.length > 0
      ? preselectIds
      : selectedIds.size > 0
        ? Array.from(selectedIds).filter((id) => candidates.some((c) => c.id === id))
        : candidates.slice(0, Math.min(3, candidates.length)).map((c) => c.id)
  );
  if (chosenSet.size === 0 && candidates.length > 0) {
    chosenSet.add(candidates[0].id);
  }

  composeTitleInput.value = '组合装配 ' + (state.doc.nodes.filter((n) => n.assembly).length + 1);
  composeWidthInput.value = '480';
  composeHeightInput.value = '480';

  composePartsList.replaceChildren();
  for (const c of candidates) {
    const row = document.createElement('label');
    row.className = 'compose-pick-row';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.value = c.id;
    cb.checked = chosenSet.has(c.id);
    const thumb = document.createElement('img');
    thumb.className = 'compose-thumb';
    thumb.src = rawSvgUrl(state.doc.id, c);
    thumb.alt = '';
    const main = document.createElement('span');
    main.className = 'project-svg-main';
    const name = document.createElement('span');
    name.className = 'project-svg-name';
    name.textContent = c.title;
    const meta = document.createElement('span');
    meta.className = 'project-svg-dir';
    meta.textContent = `${formatViewBox(c)} · ${c.layers?.length ?? 0} 图层`;
    main.append(name, meta);
    row.append(cb, thumb, main);
    composePartsList.append(row);
  }
  composePartsList.onchange = () => updateComposePreview();
  composeWidthInput.oninput = () => updateComposePreview();
  composeHeightInput.oninput = () => updateComposePreview();
  updateComposePreview();
  setComposeOpen(true);
  composeTitleInput.focus();
}

export async function submitCompose() {
  if (!state.doc) return;
  const checkedIds = Array.from(
    composePartsList.querySelectorAll<HTMLInputElement>('input[type="checkbox"]:checked')
  ).map((el) => el.value);
  if (checkedIds.length === 0) {
    showToast('请至少勾选 1 个 SVG 画板', 'error');
    return;
  }
  const width = Math.max(32, Math.min(4096, Number(composeWidthInput.value) || 480));
  const height = Math.max(32, Math.min(4096, Number(composeHeightInput.value) || 480));
  const parts: SvgAssemblyPart[] = checkedIds.map((id, i) => {
    const src = state.doc!.nodes.find((n) => n.id === id);
    const vbW = src?.viewBox.width || 256;
    const vbH = src?.viewBox.height || 256;
    const fitScale = Math.min((width * 0.8) / Math.max(1, vbW), (height * 0.8) / Math.max(1, vbH));
    const scale = vbW > width * 0.85 || vbH > height * 0.85 ? Math.round(fitScale * 100) / 100 : 1;
    return {
      id: `part_${i + 1}`,
      label: src?.title || `部件 ${i + 1}`,
      sourceNodeId: id,
      x: Math.round((width - vbW * scale) / 2),
      y: Math.round((height - vbH * scale) / 2),
      ...(scale !== 1 ? { scale } : {}),
    };
  });
  const canvasId = state.doc.id;
  try {
    await runSerializedMutation(canvasId, '创建组合…', async () => {
      if (!state.doc || state.doc.id !== canvasId) return;
      const result = await apiJson<{ canvas: SvgCanvasDocument; node: SvgArtboardNode }>(
        '/canvases/' + encodeURIComponent(canvasId) + '/assemblies',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: composeTitleInput.value.trim() || '组合装配',
            width,
            height,
            parts,
            expectedRevision: state.doc.revision,
          }),
        }
      );
      if (state.doc?.id !== canvasId) return;
      mergeServerCanvasResponse(result.canvas, { addedNodeIds: [result.node.id] });
      setArtboardNotice(canvasId, result.node.id, {
        feedback: { label: '组合已创建' },
        highlight: 'done',
        waitsForPreview: true,
      });
      setComposeOpen(false);
      setInspectorOpen(true, 'qa');
      // Immediately enter direct on-canvas part editing so user can drag/scale parts visually!
      enterAssemblyEditMode(result.node.id, 0);
      setStatus(
        state.layoutDirty ? '存在待保存本地改动…' : '已保存到 ' + state.editorInfo.storageHint,
        state.layoutDirty ? 'saving' : 'saved'
      );
      showToast('已创建组合，可在画布中直接拖拽调整各部件');
    });
  } catch (error) {
    setStatus('组合失败', 'error');
    showToast((error as Error).message || '创建组合装配失败。', 'error');
  }
}
