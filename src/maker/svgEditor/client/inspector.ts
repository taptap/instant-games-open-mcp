import {
  camera,
  type InspectorTab,
  type NodeQaState,
  projectKey,
  runtimes,
  selectedIds,
  selectedNode,
  setSingleSelection,
  state,
  timelinePlayers,
} from './editorState.js';
import {
  inspectorBody,
  inspectorPanel,
  inspectorTabs,
  inspectorToggle,
  KIND_LABELS,
  makeSvgIcon,
  world,
} from './editorDom.js';
import {
  SVG_ASSET_KINDS,
  normalizeSvgTags,
  type SvgArtboardNode,
  type SvgAssetKind,
  type SvgCanvasDocument,
} from '../model.js';
import { mountCustomSelect } from './customSelect.js';
import { setAnchorGizmoEnabled, anchorGizmoEnabled, syncAnchorGizmo } from './poseGizmo.js';
import type { SvgControlSpec, SvgViewPreset } from '../controls.js';
import { animateCameraTo, focusNodeAt } from './camera.js';
import {
  applyNodeQaVisuals,
  getQaState,
  resetRuntimeLayerVisibility,
  resolvePresetLayerId,
  syncAnimationSelection,
  syncControlValues,
  triggerAction,
} from './controlsRuntime.js';
import { renderNativeTimeline } from './timelinePlayer.js';
import { isWorkbenchDockOpen, syncWorkbenchShell, toggleWorkbenchDock } from './workbenchShell.js';
import {
  formatViewBox,
  rawSvgUrl,
  refreshArtboardDebugPreview,
  renderArtboards,
  startInlineArtboardRename,
} from './artboardView.js';
import { renderImageInspector, selectedImageItem } from './imageInspector.js';
import { renderVideoInspector, selectedVideoItem } from './videoInspector.js';
import { rasterizeSvgUrlToPngBase64 } from './imageProcessEngine.js';
import { GAME_RESOLUTION_PRESETS, type ResolutionReflowMode } from './artboardLayout.js';
import {
  applyArtboardResolutionPreset,
  createBlankPresetArtboard,
  enterSvgLayerEditMode,
  exitSvgLayerEditMode,
  isSafeAreaOverlayEnabled,
  spawnMultiDeviceComparison,
  toggleSafeAreaOverlay,
} from './svgLayerEdit.js';
import { apiJson } from './api.js';
import { mergeServerCanvasResponse, runSerializedMutation } from './canvasPersistence.js';
import { renderAssemblyCard } from './assembly.js';
import { clearControlVisibilityOverrides, resetControls, toggleControl } from './controlState.js';
import { openSpecDocModal } from './dialogs.js';
import { showToast } from './api.js';
import {
  buildLiveKnobsCommitPrompt,
  buildQaRepairPrompt,
  describeQaIssueForHuman,
} from './qaPromptBuilder.js';
import { snapshotControlValues } from './reviewWorkflow.js';
import { renderAll, syncSelectionDom } from './editorView.js';
import {
  convertGroupToFrame,
  getGroupMemberIds,
  pushUndoSnapshot,
  renameCanvasGroup,
  toggleLockSelected,
  ungroupSelected,
} from './canvasSelection.js';
import { markLayoutEdited, queueSave } from './canvasPersistence.js';
import { pluginHost, selectedSandboxItem } from './stage.js';
import { renderLayersTab } from './layers.js';
import { renderAnimationsTab } from './animationsTab.js';
import { removeCanvasEdge } from './wires.js';
import { fitWorldRectInCanvas } from './navigation.js';
import { renderParticleInspectorSection } from './particleInspector.js';
import { openDeliverPanel } from './importExport.js';

const SVG_ASSET_KIND_LABELS: Record<SvgAssetKind, string> = {
  general: '通用',
  'interactive-object': '交互物件',
  character: '角色',
  prop: '道具',
  ui: '界面',
  scene: '场景',
  vfx: '特效',
  icon: '图标',
};

const openMetadataNodeIds = new Set<string>();

function createChevronRightIcon(): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('class', 'qa-board-meta-chevron');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M6 4.2 10 8 6 11.8');
  svg.append(path);
  return svg;
}

let releaseTimeline: (() => void) | undefined;
let lastInspectorRenderKey = '';

export function openInlineNameEditor(
  anchor: HTMLElement,
  options: { label: string; value?: string; placeholder?: string; maxLength: number },
  submit: (value: string) => void
): void {
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'svg-inline-name-input';
  input.setAttribute('aria-label', options.label);
  input.value = options.value ?? '';
  input.placeholder = options.placeholder ?? '';
  input.maxLength = options.maxLength;
  const rect = anchor.getBoundingClientRect();
  const width = Math.min(216, window.innerWidth - 16);
  input.style.width = `${width}px`;
  input.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))}px`;
  input.style.top = `${rect.bottom + 36 < window.innerHeight ? rect.bottom + 4 : Math.max(8, rect.top - 34)}px`;
  let finished = false;
  const finish = (commit: boolean, restoreFocus = false) => {
    if (finished) return;
    finished = true;
    const value = input.value.trim();
    input.remove();
    if (restoreFocus && anchor.isConnected) anchor.focus();
    if (commit && anchor.isConnected && value && value !== options.value?.trim()) submit(value);
  };
  input.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.isComposing || (event.key !== 'Enter' && event.key !== 'Escape')) return;
    event.preventDefault();
    finish(event.key === 'Enter', true);
  });
  input.addEventListener('blur', () => finish(true));
  document.body.append(input);
  input.focus();
  input.select();
}

function copyAiRepairPrompt(text: string, labelEl?: HTMLElement, successToast?: string) {
  const finish = (ok: boolean) => {
    if (ok) {
      if (labelEl) {
        const prev = labelEl.textContent || '';
        labelEl.textContent = '已复制';
        window.setTimeout(() => {
          if (labelEl.isConnected && labelEl.textContent === '已复制') {
            labelEl.textContent = prev;
          }
        }, 1600);
      }
      showToast(successToast || '已复制 AI 返修提示词，可直接粘贴发给 AI');
    } else {
      showToast('复制失败，请检查浏览器剪贴板权限', 'error');
    }
  };
  const fallback = () => {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.append(ta);
    ta.select();
    let copied = false;
    try {
      copied = document.execCommand('copy');
    } catch {
      copied = false;
    }
    ta.remove();
    finish(copied);
  };
  if (navigator.clipboard?.writeText) {
    void navigator.clipboard.writeText(text).then(() => finish(true), fallback);
  } else {
    fallback();
  }
}

export function flashActionBtn(btn: HTMLButtonElement) {
  btn.dataset.flash = 'true';
  window.setTimeout(() => {
    delete btn.dataset.flash;
  }, 240);
}

export function setInspectorOpen(open: boolean, tab?: InspectorTab) {
  if (tab) state.activeTab = tab;
  inspectorPanel.hidden = !open;
  inspectorToggle.setAttribute('aria-expanded', String(open));
  inspectorToggle.setAttribute('aria-pressed', String(open));
  for (const btn of inspectorTabs) {
    btn.setAttribute('aria-selected', String(btn.dataset.tab === state.activeTab));
  }
  syncWorkbenchShell();
  if (open) renderInspector();
  else releaseTimeline?.();
}

function renderLayerEntryBridge(node: SvgArtboardNode, qa: NodeQaState) {
  const layerCount = node.layers?.length ?? 0;
  const overrideCount = qa.hiddenLayers.size + qa.shownLayers.size + (qa.soloLayerId ? 1 : 0);
  if (!layerCount && !overrideCount) return;

  const card = document.createElement('div');
  card.className = 'qa-section qa-layer-bridge';
  const head = document.createElement('div');
  head.className = 'qa-card-head';
  const title = document.createElement('span');
  title.className = 'qa-card-title';
  title.textContent = overrideCount > 0 ? `图层结构 · 已调显隐` : `图层结构 · ${layerCount} 层`;
  head.append(title);

  const actions = document.createElement('div');
  actions.className = 'qa-inline-actions';
  if (overrideCount > 0) {
    const restoreBtn = document.createElement('button');
    restoreBtn.type = 'button';
    restoreBtn.className = 'action-btn compact accent';
    restoreBtn.textContent = '恢复显隐';
    restoreBtn.addEventListener('click', () => {
      resetRuntimeLayerVisibility(node);
      renderInspector();
    });
    actions.append(restoreBtn);
  }
  const openTreeBtn = document.createElement('button');
  openTreeBtn.type = 'button';
  openTreeBtn.className = 'action-btn compact';
  openTreeBtn.textContent = '结构树 →';
  openTreeBtn.addEventListener('click', () => setInspectorOpen(true, 'layers'));
  actions.append(openTreeBtn);

  head.append(actions);
  card.append(head);
  inspectorBody.append(card);
}

export function applyViewPreset(node: SvgArtboardNode, st: NodeQaState, preset: SvgViewPreset) {
  const isolates = Boolean(preset.hideLayerIds?.length || preset.showOnlyLayerIds?.length);
  if (isolates && st.viewPreset?.id === preset.id) {
    const previous = st.viewPreset;
    st.hiddenLayers = previous.hidden;
    st.shownLayers = previous.shown;
    st.soloLayerId = previous.solo;
    st.viewPreset = undefined;
    animateCameraTo(previous.camera.left, previous.camera.top, previous.camera.scale);
  } else {
    if (isolates) {
      const previous = st.viewPreset;
      st.viewPreset = {
        id: preset.id,
        camera: previous?.camera ?? { ...camera },
        hidden: previous?.hidden ?? new Set(st.hiddenLayers),
        shown: previous?.shown ?? new Set(st.shownLayers),
        solo: previous?.solo ?? st.soloLayerId,
      };
      const layers = node.layers ?? [];
      const keyOf = (layer: (typeof layers)[number]) => layer.scopedId || layer.id;
      const parentKeyOf = (layer: (typeof layers)[number]) =>
        layer.parentScopedId || layer.parentId;
      const layerByKey = new Map(layers.map((layer) => [keyOf(layer), layer]));
      const resolveKey = (rawId: string): string => {
        if (layerByKey.has(rawId)) return rawId;
        const resolved = resolvePresetLayerId(node, rawId);
        return layerByKey.has(resolved) ? resolved : rawId;
      };
      const keep = new Set((preset.showOnlyLayerIds ?? []).map(resolveKey));
      if (keep.size) {
        for (const layer of layers) {
          let parent = parentKeyOf(layer);
          while (parent) {
            if (keep.has(parent)) {
              keep.add(keyOf(layer));
              break;
            }
            const parentLayer = layerByKey.get(parent);
            parent = parentLayer ? parentKeyOf(parentLayer) : undefined;
          }
        }
        for (const key of [...keep]) {
          const cur = layerByKey.get(key);
          let parent = cur ? parentKeyOf(cur) : undefined;
          while (parent && !keep.has(parent)) {
            keep.add(parent);
            const parentLayer = layerByKey.get(parent);
            parent = parentLayer ? parentKeyOf(parentLayer) : undefined;
          }
        }
      }
      st.soloLayerId = null;
      st.shownLayers = new Set();
      st.hiddenLayers = keep.size
        ? new Set(layers.filter((layer) => !keep.has(keyOf(layer))).map(keyOf))
        : new Set((preset.hideLayerIds ?? []).map(resolveKey));
    }
    if (typeof preset.zoom === 'number') focusNodeAt(node, preset.zoom);
  }
  applyNodeQaVisuals(node);
  renderInspector();
}

function renderQaTab(node: SvgArtboardNode) {
  const st = getQaState(node.id);
  syncControlValues(node, st);
  const caps = node.capabilities;
  const qa = node.qa;
  const spec = node.spec;
  const controls = spec?.controls || [];
  const player = timelinePlayers.get(node.id);
  const hasTracks = Boolean(spec?.timeline?.tracks?.length);
  const hasFrozen = Boolean(node.baseFrozenHash);
  const baseStale = Boolean(
    hasFrozen && node.contentHash && node.baseFrozenHash !== node.contentHash
  );
  const runtime = runtimes.get(node.id);

  // 1. Asset Identity Card — ALWAYS pinned at top of Inspector
  const identityCard = document.createElement('div');
  identityCard.className = 'qa-identity-card';

  const summary = document.createElement('div');
  summary.className = 'qa-summary-strip';
  const sumLeft = document.createElement('div');
  sumLeft.className = 'qa-summary-left';
  const titleSpan = document.createElement('span');
  titleSpan.className = 'qa-summary-title';
  titleSpan.textContent = node.title;
  const renameBtn = document.createElement('button');
  renameBtn.type = 'button';
  renameBtn.className = 'svg-icon-btn';
  renameBtn.dataset.tooltip = '重命名画板';
  renameBtn.append(makeSvgIcon('pencil'));
  renameBtn.addEventListener('click', () => {
    const artTitle = world.querySelector<HTMLElement>(
      `.artboard[data-node-id="${node.id}"] .artboard-title`
    );
    if (artTitle) startInlineArtboardRename(node, artTitle);
  });
  const hasIssues = Boolean(qa && qa.issues.length > 0);
  sumLeft.append(titleSpan, renameBtn);
  if (!hasIssues) {
    const copyPromptIconBtn = document.createElement('button');
    copyPromptIconBtn.type = 'button';
    copyPromptIconBtn.className = 'svg-icon-btn';
    copyPromptIconBtn.setAttribute('aria-label', '复制画板 AI 排查提示词');
    copyPromptIconBtn.dataset.tooltip = '复制给 AI 的画板排查提示词';
    copyPromptIconBtn.append(makeSvgIcon('copy'));
    copyPromptIconBtn.addEventListener('click', () => {
      const prompt = buildQaRepairPrompt({
        canvasId: state.doc?.id,
        canvasTitle: state.doc?.title,
        projectKey: projectKey || undefined,
        node,
        issues: [],
        preview: player?.available
          ? {
              timeMs: player.displayTime,
              segmentId: player.segment?.id,
              segmentLabel: player.segment?.label,
              basePreviewMode: player.basePreviewMode,
            }
          : undefined,
      });
      copyAiRepairPrompt(prompt, undefined, '已复制画板 AI 排查提示词，可直接粘贴发给 AI');
    });
    sumLeft.append(copyPromptIconBtn);
  }

  const badge = document.createElement('span');
  badge.className = 'qa-summary-badge';
  badge.dataset.tone = hasIssues ? 'muted' : 'ok';
  const dimText = `${Math.round(node.viewBox.width)}×${Math.round(node.viewBox.height)}`;
  badge.textContent = hasIssues
    ? `${dimText} · ${node.layers?.length ?? 0} 层`
    : `${dimText} · ${node.layers?.length ?? 0} 层 · 纯矢量`;
  summary.append(sumLeft);
  identityCard.append(summary, badge);
  const metadata = document.createElement('details');
  metadata.className = 'qa-board-metadata';
  metadata.open = openMetadataNodeIds.has(node.id);
  metadata.addEventListener('toggle', () => {
    if (metadata.open) openMetadataNodeIds.add(node.id);
    else openMetadataNodeIds.delete(node.id);
  });

  const currentKind: SvgAssetKind = node.assetKind ?? 'general';
  const tagCount = node.tags?.length ?? 0;
  const anchorActive = anchorGizmoEnabled(node.id);

  const metaSummary = document.createElement('summary');
  metaSummary.className = 'qa-board-meta-summary';
  const metaTitle = document.createElement('span');
  metaTitle.className = 'qa-board-meta-title';
  metaTitle.append(createChevronRightIcon(), '画板属性');
  const metaPill = document.createElement('span');
  metaPill.className = 'qa-board-meta-pill';
  const syncMetaPill = (isAnchorOn: boolean) => {
    const parts = [SVG_ASSET_KIND_LABELS[currentKind] ?? currentKind];
    if (tagCount > 0) parts.push(`${tagCount} 标签`);
    if (isAnchorOn) parts.push('锚点');
    metaPill.textContent = parts.join(' · ');
  };
  syncMetaPill(anchorActive);
  metaSummary.append(metaTitle, metaPill);

  const metaBody = document.createElement('div');
  metaBody.className = 'qa-board-meta-body';

  const kind = document.createElement('select');
  for (const value of SVG_ASSET_KINDS) {
    kind.add(new Option(SVG_ASSET_KIND_LABELS[value] ?? value, value));
  }
  kind.value = currentKind;
  kind.setAttribute('aria-label', '画板分类');

  const tags = document.createElement('input');
  tags.type = 'text';
  tags.className = 'qa-meta-input';
  tags.value = node.tags?.join(', ') ?? '';
  tags.placeholder = '逗号分隔';
  tags.setAttribute('aria-label', '画板标签');

  const updateMetadata = async (patch: object) => {
    const canvasId = state.doc?.id;
    if (!canvasId) return;
    try {
      await runSerializedMutation(canvasId, '保存画板信息…', async () => {
        const result = await apiJson<{ canvas: SvgCanvasDocument }>(
          '/canvases/' + encodeURIComponent(canvasId) + '/artboards/' + encodeURIComponent(node.id),
          {
            method: 'PUT',
            body: JSON.stringify({ ...patch, expectedRevision: state.doc!.revision }),
          }
        );
        mergeServerCanvasResponse(result.canvas);
        renderAll();
      });
    } catch (error) {
      showToast(error instanceof Error ? error.message : '画板信息保存失败', 'error');
    }
  };
  kind.disabled = tags.disabled = Boolean(node.locked || node.generationPending || node.repairTask);
  kind.addEventListener('change', () => void updateMetadata({ assetKind: kind.value }));
  tags.addEventListener(
    'change',
    () => void updateMetadata({ tags: normalizeSvgTags(tags.value.split(',')) })
  );

  const kindRow = document.createElement('div');
  kindRow.className = 'qa-meta-row';
  const kindCaption = document.createElement('span');
  kindCaption.textContent = '分类';
  kindRow.append(kindCaption, kind);

  const tagsRow = document.createElement('label');
  tagsRow.className = 'qa-meta-row';
  const tagsCaption = document.createElement('span');
  tagsCaption.textContent = '标签';
  tagsRow.append(tagsCaption, tags);

  const anchors = document.createElement('button');
  anchors.className = 'qa-meta-toggle';
  anchors.type = 'button';
  anchors.setAttribute('aria-pressed', String(anchorActive));
  const anchorLabel = document.createElement('span');
  anchorLabel.textContent = '枢轴与锚点';
  const anchorState = document.createElement('span');
  anchorState.className = 'qa-meta-toggle-state';
  anchorState.textContent = anchorActive ? '已开启' : '关闭';
  anchors.append(anchorLabel, anchorState);
  anchors.addEventListener('click', () => {
    const active = !anchorGizmoEnabled(node.id);
    setAnchorGizmoEnabled(node.id, active);
    anchors.setAttribute('aria-pressed', String(active));
    anchorState.textContent = active ? '已开启' : '关闭';
    syncMetaPill(active);
    syncAnchorGizmo(node);
  });

  metaBody.append(kindRow, tagsRow, anchors);
  metadata.append(metaSummary, metaBody);
  identityCard.append(metadata);
  mountCustomSelect(kind, { block: true });

  if (player?.available || hasTracks || hasFrozen) {
    const modeStrip = document.createElement('div');
    modeStrip.className = 'qa-track-mode-strip';

    const modeGroup = document.createElement('div');
    modeGroup.className = 'seg-group compact';
    modeGroup.setAttribute('role', 'radiogroup');
    modeGroup.setAttribute('aria-label', '底稿与动效预览切换');

    const baseBtn = document.createElement('button');
    baseBtn.type = 'button';
    baseBtn.className = 'seg-btn';
    baseBtn.setAttribute('role', 'radio');
    baseBtn.setAttribute('aria-checked', String(st.basePreviewMode));
    baseBtn.setAttribute('aria-pressed', String(st.basePreviewMode));
    baseBtn.textContent = '底稿';
    baseBtn.title = '查看静态基准底稿（快捷键 Shift+B）';
    baseBtn.addEventListener('click', () => {
      if (st.basePreviewMode) return;
      if (player) {
        player.setBasePreviewMode(true);
      } else {
        st.basePreviewMode = true;
        runtime?.trackAdapter?.restoreBase();
        syncAnimationSelection();
        renderInspector();
      }
    });

    const motionBtn = document.createElement('button');
    motionBtn.type = 'button';
    motionBtn.className = 'seg-btn';
    motionBtn.setAttribute('role', 'radio');
    motionBtn.setAttribute('aria-checked', String(!st.basePreviewMode));
    motionBtn.setAttribute('aria-pressed', String(!st.basePreviewMode));
    motionBtn.textContent = hasTracks ? `动效 · ${spec!.timeline!.tracks!.length}轨` : '动效';
    motionBtn.title = '恢复最近片段与时间的动效预览（快捷键 Shift+B）';
    motionBtn.addEventListener('click', () => {
      if (!st.basePreviewMode) return;
      if (player) {
        player.setBasePreviewMode(false);
      } else {
        st.basePreviewMode = false;
        syncAnimationSelection();
        renderInspector();
      }
    });
    modeGroup.append(baseBtn, motionBtn);

    const freezeBtn = document.createElement('button');
    freezeBtn.type = 'button';
    freezeBtn.className = 'action-btn compact qa-freeze-btn';
    freezeBtn.setAttribute('aria-pressed', String(hasFrozen));
    freezeBtn.textContent = hasFrozen ? '解冻底稿' : '冻结底稿';
    freezeBtn.title = hasFrozen
      ? '解除底稿冻结标记（独立于整板锁定）'
      : '冻结底稿后，AI 仅改轨道不重写原画（防路径依赖护栏）';
    freezeBtn.addEventListener('click', () => {
      const canvasId = state.doc?.id;
      const current = state.doc?.nodes.find((entry) => entry.id === node.id);
      if (!current) return;
      pushUndoSnapshot();
      markLayoutEdited();
      current.baseFrozenHash = current.baseFrozenHash ? null : current.contentHash;
      renderArtboards();
      renderInspector();
      void queueSave().then((saved) => {
        if (saved && state.doc?.id === canvasId) {
          showToast(current.baseFrozenHash ? '已冻结底稿（独立于画板锁定）' : '已解冻底稿');
        }
      });
    });

    modeStrip.append(modeGroup, freezeBtn);
    identityCard.append(modeStrip);

    if (baseStale) {
      const drift = document.createElement('div');
      drift.className = 'qa-base-drift-banner';
      const driftText = document.createElement('span');
      driftText.textContent = '底稿有新版本，轨道仍按旧底稿参考';
      const driftActions = document.createElement('div');
      driftActions.className = 'qa-base-drift-actions';
      const syncBtn = document.createElement('button');
      syncBtn.type = 'button';
      syncBtn.className = 'action-btn compact';
      syncBtn.textContent = '同步新底稿';
      syncBtn.addEventListener('click', () => {
        const canvasId = state.doc?.id;
        const current = state.doc?.nodes.find((entry) => entry.id === node.id);
        if (!current) return;
        pushUndoSnapshot();
        markLayoutEdited();
        current.baseFrozenHash = current.contentHash;
        renderArtboards();
        renderInspector();
        void queueSave().then((saved) => {
          if (saved && state.doc?.id === canvasId) showToast('已将冻结底稿同步至当前版本');
        });
      });
      const viewBaseBtn = document.createElement('button');
      viewBaseBtn.type = 'button';
      viewBaseBtn.className = 'action-btn compact';
      viewBaseBtn.textContent = '看底稿';
      viewBaseBtn.addEventListener('click', () => {
        if (player) {
          player.setBasePreviewMode(true);
        } else {
          st.basePreviewMode = true;
          runtime?.trackAdapter?.restoreBase();
          syncAnimationSelection();
          renderInspector();
        }
      });
      driftActions.append(viewBaseBtn, syncBtn);
      drift.append(driftText, driftActions);
      identityCard.append(drift);
    }

    if (runtime?.trackAdapter && runtime.trackAdapter.warnings.length > 0) {
      const warnBox = document.createElement('div');
      warnBox.className = 'qa-track-warning-strip';
      warnBox.textContent = `轨道诊断：${runtime.trackAdapter.warnings[0]}${runtime.trackAdapter.warnings.length > 1 ? `（共 ${runtime.trackAdapter.warnings.length} 项）` : ''}`;
      warnBox.title = runtime.trackAdapter.warnings.join('\n');
      identityCard.append(warnBox);
    }
  }

  inspectorBody.append(identityCard);

  // 2. Timeline section — clean Dock status bridge when Dock is open, compact player when collapsed
  if (player?.available) {
    if (isWorkbenchDockOpen()) {
      const dockBridge = document.createElement('div');
      dockBridge.className = 'qa-dock-bridge';
      const dockInfo = document.createElement('span');
      dockInfo.className = 'qa-dock-bridge-label';
      dockInfo.textContent = hasTracks
        ? `多轨时间轴已在底部展开 · ${spec!.timeline!.tracks!.length} 轨`
        : '时间轴已在底部工作台展开';
      const collapseDockBtn = document.createElement('button');
      collapseDockBtn.type = 'button';
      collapseDockBtn.className = 'action-btn compact';
      collapseDockBtn.textContent = '收起 ▾';
      collapseDockBtn.addEventListener('click', () => {
        toggleWorkbenchDock(false);
        renderInspector();
      });
      dockBridge.append(dockInfo, collapseDockBtn);
      inspectorBody.append(dockBridge);
    } else {
      const canvasId = state.doc?.id;
      releaseTimeline = renderNativeTimeline(inspectorBody, player, {
        locked: Boolean(node.locked),
        icon: makeSvgIcon('coverFrame'),
        save: (time) => {
          if (state.doc?.id !== canvasId || timelinePlayers.get(node.id) !== player) return;
          const current = state.doc?.nodes.find((entry) => entry.id === node.id);
          if (!current || current.locked || (current.coverTimeMs ?? null) === time) return;
          pushUndoSnapshot();
          markLayoutEdited();
          current.coverTimeMs = time;
          player.setCoverTime(time);
          void queueSave().then((saved) => {
            if (saved && state.doc?.id === canvasId)
              showToast(time === null ? '已恢复自动封面' : '已设为画板封面');
          });
        },
      });
      const openDockBtn = document.createElement('button');
      openDockBtn.type = 'button';
      openDockBtn.className = 'action-btn compact qa-open-dock-btn';
      openDockBtn.textContent = hasTracks
        ? `▴ 在底部展开多轨时间轴 (${spec!.timeline!.tracks!.length} 轨 · ⇧T)`
        : '▴ 在底部展开时间轴工作台 (⇧T)';
      openDockBtn.addEventListener('click', () => {
        toggleWorkbenchDock(true);
        renderInspector();
      });
      inspectorBody.append(openDockBtn);
    }
  }

  if (qa && qa.issues.length > 0) {
    const diag = document.createElement('details');
    diag.className = 'qa-diag';

    const diagSummary = document.createElement('summary');
    diagSummary.className = 'qa-diag-summary';

    const meta = document.createElement('span');
    meta.className = 'qa-diag-meta';
    const chev = makeSvgIcon('chevron');
    chev.classList.add('qa-diag-chevron');
    const dot = document.createElement('span');
    dot.className = 'qa-diag-dot';
    dot.dataset.tone = qa.errorCount > 0 ? 'fail' : 'warn';
    const countLabel = document.createElement('span');
    countLabel.className = 'qa-diag-count';
    if (qa.errorCount > 0 && qa.warnCount > 0) {
      countLabel.textContent = `${qa.errorCount} 错误 · ${qa.warnCount} 提示`;
    } else if (qa.errorCount > 0) {
      countLabel.textContent = `${qa.errorCount} 项错误`;
    } else {
      countLabel.textContent = `${qa.warnCount} 项提示`;
    }
    meta.append(chev, dot, countLabel);
    if (qa.issues.length === 1) {
      const preview = document.createElement('span');
      preview.className = 'qa-diag-preview';
      preview.textContent = describeQaIssueForHuman(qa.issues[0], node).title;
      meta.append(preview);
    }

    const copyAllBtn = document.createElement('button');
    copyAllBtn.type = 'button';
    copyAllBtn.className = 'qa-prompt-copy-btn';
    const copyAllLabel = document.createElement('span');
    copyAllLabel.textContent = '复制返修词';
    copyAllBtn.append(makeSvgIcon('copy'), copyAllLabel);
    copyAllBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const prompt = buildQaRepairPrompt({
        canvasId: state.doc?.id,
        canvasTitle: state.doc?.title,
        projectKey: projectKey || undefined,
        node,
        issues: qa.issues,
      });
      copyAiRepairPrompt(prompt, copyAllLabel);
    });

    diagSummary.append(meta, copyAllBtn);
    diag.append(diagSummary);

    const list = document.createElement('div');
    list.className = 'qa-diag-list';
    for (const issue of qa.issues) {
      const human = describeQaIssueForHuman(issue, node);
      const row = document.createElement('div');
      row.className = 'qa-diag-item';
      row.dataset.level = issue.level;

      const head = document.createElement('div');
      head.className = 'qa-diag-item-head';
      const itemDot = document.createElement('span');
      itemDot.className = 'qa-diag-dot';
      itemDot.dataset.tone = issue.level === 'error' ? 'fail' : 'warn';
      const titleEl = document.createElement('span');
      titleEl.className = 'qa-diag-item-title';
      titleEl.textContent = human.title;
      head.append(itemDot, titleEl);

      if (qa.issues.length > 1) {
        const singleCopyBtn = document.createElement('button');
        singleCopyBtn.type = 'button';
        singleCopyBtn.className = 'qa-diag-item-copy';
        singleCopyBtn.setAttribute('aria-label', `复制「${human.title}」的 AI 返修提示词`);
        singleCopyBtn.dataset.tooltip = '复制此项返修词';
        singleCopyBtn.append(makeSvgIcon('copy'));
        singleCopyBtn.addEventListener('click', () => {
          const prompt = buildQaRepairPrompt({
            canvasId: state.doc?.id,
            canvasTitle: state.doc?.title,
            projectKey: projectKey || undefined,
            node,
            issues: [issue],
          });
          copyAiRepairPrompt(prompt);
        });
        head.append(singleCopyBtn);
      }

      const whyEl = document.createElement('div');
      whyEl.className = 'qa-diag-item-why';
      whyEl.textContent = human.why;

      row.append(head, whyEl);
      list.append(row);
    }
    diag.append(list);
    inspectorBody.append(diag);
  }

  // 4. Dynamic Declarative Controls (prominently placed ABOVE view/appearance!)
  if (spec && controls.length > 0) {
    const groups = new Map<string, SvgControlSpec[]>();
    for (const control of controls) {
      const groupName = control.group || spec.title || '自定义交互控制';
      const list = groups.get(groupName);
      if (list) list.push(control);
      else groups.set(groupName, [control]);
    }

    const sourceLabel =
      spec.source === 'auto' ? '自动' : spec.source === 'preset' ? '预设' : '自定义';
    let isFirstGroup = true;
    for (const [groupName, controls] of groups.entries()) {
      const card = document.createElement('div');
      card.className = 'qa-section';
      const head = document.createElement('div');
      head.className = 'qa-card-head';
      const title = document.createElement('span');
      title.className = 'qa-card-title';
      title.textContent = groupName;
      head.append(title);

      const rightMeta = document.createElement('div');
      rightMeta.style.display = 'flex';
      rightMeta.style.alignItems = 'center';
      rightMeta.style.gap = '6px';
      if (isFirstGroup) {
        const bdg = document.createElement('span');
        bdg.className = 'qa-card-meta';
        bdg.textContent = sourceLabel;
        rightMeta.append(bdg);
      }
      const jointGroup = spec.source === 'auto' && groupName === '关节与动件拨动';
      if (jointGroup) {
        title.textContent = `${groupName} (${controls.length})`;
      }
      const dirty = controls.some((c) => c.type !== 'action' && st.values[c.id] !== c.defaultValue);
      if (dirty || jointGroup) {
        const resetBtn = document.createElement('button');
        resetBtn.type = 'button';
        resetBtn.className = 'qa-reset-btn';
        resetBtn.textContent = jointGroup ? '全部归零' : '重置';
        resetBtn.addEventListener('click', (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          resetControls(st.values, controls, jointGroup);
          for (const c of controls) {
            if (c.type === 'toggle') {
              for (const b of c.bindings) {
                if (b.kind === 'visibility') clearControlVisibilityOverrides(st, b.targetIds);
              }
            }
          }
          applyNodeQaVisuals(node);
          refreshArtboardDebugPreview(node.id);
          renderInspector();
        });
        rightMeta.append(resetBtn);
      }
      head.append(rightMeta);
      card.append(head);

      let toggleRow: HTMLDivElement | null = null;
      const flushToggleRow = () => {
        if (toggleRow) {
          card.append(toggleRow);
          toggleRow = null;
        }
      };

      let actionRow: HTMLDivElement | null = null;
      const flushActionRow = () => {
        if (actionRow) {
          card.append(actionRow);
          actionRow = null;
        }
      };

      for (const control of controls) {
        if (control.type === 'toggle') {
          flushActionRow();
          if (!toggleRow) {
            toggleRow = document.createElement('div');
            toggleRow.className = 'chip-grid';
          }
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'toggle-pill';
          btn.setAttribute('aria-pressed', String(st.values[control.id] === true));
          btn.textContent = control.label;
          btn.addEventListener('click', () => {
            toggleControl(st.values, control.id, control.defaultValue);
            for (const b of control.bindings) {
              if (b.kind === 'visibility') clearControlVisibilityOverrides(st, b.targetIds);
            }
            applyNodeQaVisuals(node);
            refreshArtboardDebugPreview(node.id);
            renderInspector();
          });
          toggleRow.append(btn);
          continue;
        }

        flushToggleRow();

        if (control.type === 'action') {
          if (!actionRow) {
            actionRow = document.createElement('div');
            actionRow.className = 'chip-grid';
          }
          const action = document.createElement('button');
          action.type = 'button';
          action.className = 'action-btn qa-action-btn';
          action.textContent = `▶ ${control.label}`;
          action.addEventListener('click', () => {
            flashActionBtn(action);
            triggerAction(node, control);
          });
          actionRow.append(action);
          continue;
        }

        flushActionRow();

        if (control.type === 'select') {
          const sub = document.createElement('div');
          sub.className = 'control-sublabel';
          sub.textContent = control.label;
          card.append(sub);

          const row = document.createElement('div');
          row.className = 'seg-group';
          row.setAttribute('role', 'radiogroup');
          row.setAttribute('aria-label', control.label);
          const currentVal = String(st.values[control.id] ?? control.defaultValue);
          const allManagedIds = [
            ...(control.managedIds ?? []),
            ...control.options.flatMap((o) => [...(o.showIds ?? []), ...(o.hideIds ?? [])]),
          ];
          for (const opt of control.options) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'seg-btn';
            btn.setAttribute('role', 'radio');
            const active = currentVal === opt.value;
            btn.setAttribute('aria-checked', String(active));
            btn.setAttribute('aria-pressed', String(active));
            btn.textContent = opt.label;
            btn.addEventListener('click', () => {
              st.values[control.id] = opt.value;
              clearControlVisibilityOverrides(st, allManagedIds);
              applyNodeQaVisuals(node);
              refreshArtboardDebugPreview(node.id);
              renderInspector();
            });
            row.append(btn);
          }
          card.append(row);
        } else if (control.type === 'slider') {
          const currentVal = Number(st.values[control.id] ?? control.defaultValue);
          const unit = control.unit || '';
          const sliderRow = document.createElement('label');
          sliderRow.className = 'slider-row';
          const sLabel = document.createElement('span');
          sLabel.textContent = control.label;
          const range = document.createElement('input');
          range.type = 'range';
          range.min = String(control.min);
          range.max = String(control.max);
          range.step = String(control.step ?? 1);
          range.value = String(currentVal);
          range.setAttribute('aria-label', control.label);
          const sVal = document.createElement('span');
          sVal.className = 'slider-val';
          sVal.textContent = `${currentVal}${unit}`;
          range.addEventListener('input', () => {
            const nextVal = Number(range.value);
            st.values[control.id] = nextVal;
            sVal.textContent = `${nextVal}${unit}`;
            applyNodeQaVisuals(node);
            refreshArtboardDebugPreview(node.id);
          });
          sliderRow.append(sLabel, range, sVal);
          card.append(sliderRow);

          if (control.presets && control.presets.length > 0) {
            const presetRow = document.createElement('div');
            presetRow.className = 'snap-row';
            for (const val of control.presets) {
              const btn = document.createElement('button');
              btn.type = 'button';
              btn.className = 'snap-chip';
              btn.setAttribute('aria-pressed', String(Math.abs(currentVal - val) < 0.001));
              btn.textContent = `${val}${unit}`;
              btn.addEventListener('click', () => {
                st.values[control.id] = val;
                applyNodeQaVisuals(node);
                refreshArtboardDebugPreview(node.id);
                renderInspector();
              });
              presetRow.append(btn);
            }
            card.append(presetRow);
          }
        }
      }
      flushToggleRow();
      flushActionRow();
      if (jointGroup) {
        const autoJointCollapseKey = '__auto_joints__';
        const defaultCollapsed = controls.length > 8;
        const explicitState = st.collapsedLayers.has(autoJointCollapseKey)
          ? false
          : st.collapsedLayers.has('__auto_joints_open__')
            ? true
            : !defaultCollapsed;
        const details = document.createElement('details');
        details.className = 'qa-control-group';
        details.open = explicitState;
        const summary = document.createElement('summary');
        summary.append(head);
        details.append(summary, ...Array.from(card.children));
        details.addEventListener('toggle', () => {
          if (details.open) {
            st.collapsedLayers.delete(autoJointCollapseKey);
            st.collapsedLayers.add('__auto_joints_open__');
          } else {
            st.collapsedLayers.add(autoJointCollapseKey);
            st.collapsedLayers.delete('__auto_joints_open__');
          }
        });
        card.append(details);
      }
      inspectorBody.append(card);
      isFirstGroup = false;
    }
    if (controls.some((control) => control.type !== 'action')) {
      const copyKnobs = document.createElement('button');
      copyKnobs.type = 'button';
      copyKnobs.className = 'anim-ghost-btn qa-copy-knobs';
      copyKnobs.textContent = '锁定当前参数给 AI';
      copyKnobs.addEventListener('click', () => {
        const doc = state.doc;
        const current = doc?.nodes.find((entry) => entry.id === node.id);
        if (!doc || !current) return;
        const changed = snapshotControlValues(current, true);
        if (!Object.keys(changed).length) {
          showToast('还没有调整过参数，改动控件后即可复制');
          return;
        }
        try {
          copyAiRepairPrompt(
            buildLiveKnobsCommitPrompt({
              canvasId: doc.id,
              canvasTitle: doc.title,
              projectKey: projectKey || undefined,
              nodeId: current.id,
              controls: changed,
              note: '以我在验收面板调好的参数作为默认值。',
            }),
            copyKnobs,
            '已复制当前参数快照，发给 AI 即可固化'
          );
        } catch (error) {
          showToast(error instanceof Error ? error.message : '无法生成参数指令', 'error');
        }
      });
      inspectorBody.append(copyKnobs);
    }
  }

  if (node.assembly) renderAssemblyCard(node);
  renderLayerEntryBridge(node, st);

  const viewCard = document.createElement('div');
  viewCard.className = 'qa-section';
  const viewHead = document.createElement('div');
  viewHead.className = 'qa-card-head';
  const viewTitle = document.createElement('span');
  viewTitle.className = 'qa-card-title';
  viewTitle.textContent = '视角与外观';
  viewHead.append(viewTitle);
  viewCard.append(viewHead);

  // 1. One-shot Camera Zoom Triggers
  const zoomLbl = document.createElement('div');
  zoomLbl.className = 'control-sublabel';
  zoomLbl.textContent = '镜头定位';
  const lensRow = document.createElement('div');
  lensRow.className = 'chip-grid';
  for (const [label, scale] of [
    ['1×', 1],
    ['2.4×', 2.4],
    ['4×', 4],
  ] as const) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'action-btn compact';
    btn.textContent = `⌖ ${label}`;
    btn.addEventListener('click', () => {
      flashActionBtn(btn);
      focusNodeAt(node, scale);
    });
    lensRow.append(btn);
  }
  const zoomOnlyPresets = (spec?.viewPresets ?? []).filter(
    (p) => !p.hideLayerIds?.length && !p.showOnlyLayerIds?.length
  );
  for (const preset of zoomOnlyPresets) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'action-btn compact';
    chip.textContent = `⌖ ${preset.label}`;
    chip.addEventListener('click', () => {
      flashActionBtn(chip);
      applyViewPreset(node, st, preset);
    });
    lensRow.append(chip);
  }
  viewCard.append(zoomLbl, lensRow);

  // 2. Segmented Background Radio Group
  const bgLbl = document.createElement('div');
  bgLbl.className = 'control-sublabel';
  bgLbl.textContent = '画板底色';
  const bgGroup = document.createElement('div');
  bgGroup.className = 'seg-group';
  bgGroup.setAttribute('role', 'radiogroup');
  bgGroup.setAttribute('aria-label', '画板底色');
  for (const [mode, label] of [
    ['checker', '棋盘'],
    ['dark', '深灰'],
    ['light', '纯白'],
    ['black', '纯黑'],
  ] as const) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'seg-btn';
    btn.setAttribute('role', 'radio');
    const active = st.bg === mode;
    btn.setAttribute('aria-checked', String(active));
    btn.setAttribute('aria-pressed', String(active));
    btn.textContent = label;
    btn.addEventListener('click', () => {
      st.bg = mode;
      applyNodeQaVisuals(node);
      renderInspector();
    });
    bgGroup.append(btn);
  }
  viewCard.append(bgLbl, bgGroup);

  // 3. Segmented Outline Radio Group
  const outlineLbl = document.createElement('div');
  outlineLbl.className = 'control-sublabel';
  outlineLbl.textContent = '轮廓描边';
  const outlineGroup = document.createElement('div');
  outlineGroup.className = 'seg-group';
  outlineGroup.setAttribute('role', 'radiogroup');
  outlineGroup.setAttribute('aria-label', '轮廓描边');
  for (const [outline, label] of [
    ['none', '无边'],
    ['white', '白描边'],
    ['black', '黑描边'],
  ] as const) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'seg-btn';
    btn.setAttribute('role', 'radio');
    const active = st.outline === outline;
    btn.setAttribute('aria-checked', String(active));
    btn.setAttribute('aria-pressed', String(active));
    btn.textContent = label;
    btn.addEventListener('click', () => {
      st.outline = outline;
      applyNodeQaVisuals(node);
      renderInspector();
    });
    outlineGroup.append(btn);
  }
  viewCard.append(outlineLbl, outlineGroup);

  // 4. Persistent Helper Switches (Mirror / Ruler / Layer-Isolating Presets)
  const switchLbl = document.createElement('div');
  switchLbl.className = 'control-sublabel';
  switchLbl.textContent = '辅助开关';
  const fxRow = document.createElement('div');
  fxRow.className = 'chip-grid';
  const flipBtn = document.createElement('button');
  flipBtn.type = 'button';
  flipBtn.className = 'toggle-pill';
  flipBtn.setAttribute('aria-pressed', String(st.flipped));
  flipBtn.textContent = '左右镜像';
  flipBtn.addEventListener('click', () => {
    st.flipped = !st.flipped;
    applyNodeQaVisuals(node);
    renderInspector();
  });
  fxRow.append(flipBtn);

  if (
    caps?.hasPivots ||
    caps?.hasAffineClip ||
    (runtimes.get(node.id)?.pivotDrivers.length ?? 0) > 0
  ) {
    const overlayBtn = document.createElement('button');
    overlayBtn.type = 'button';
    overlayBtn.className = 'toggle-pill';
    overlayBtn.setAttribute('aria-pressed', String(st.showOverlay));
    overlayBtn.textContent = '显示枢轴';
    overlayBtn.title = '显示/隐藏关节点准星与父子骨骼连线（快捷键 O）';
    overlayBtn.addEventListener('click', () => {
      st.showOverlay = !st.showOverlay;
      applyNodeQaVisuals(node);
      renderInspector();
    });
    fxRow.append(overlayBtn);
  }

  const lockBtn = document.createElement('button');
  lockBtn.type = 'button';
  lockBtn.className = 'toggle-pill';
  lockBtn.setAttribute('aria-pressed', String(Boolean(node.locked)));
  lockBtn.textContent = node.locked ? '已锁定' : '锁定位置';
  lockBtn.addEventListener('click', () => toggleLockSelected());
  fxRow.append(lockBtn);

  const isolatingPresets = (spec?.viewPresets ?? []).filter((p) =>
    Boolean(p.hideLayerIds?.length || p.showOnlyLayerIds?.length)
  );
  for (const preset of isolatingPresets) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'toggle-pill';
    chip.textContent = preset.label;
    chip.setAttribute('aria-pressed', String(st.viewPreset?.id === preset.id));
    chip.addEventListener('click', () => applyViewPreset(node, st, preset));
    fxRow.append(chip);
  }
  viewCard.append(switchLbl, fxRow);

  const specBtnRow = document.createElement('div');
  specBtnRow.className = 'chip-grid';
  specBtnRow.style.marginTop = '4px';
  const openRigJsonBtn = document.createElement('button');
  openRigJsonBtn.type = 'button';
  openRigJsonBtn.className = 'action-btn compact';
  openRigJsonBtn.textContent = '查看基座指南';
  openRigJsonBtn.addEventListener('click', () => void openSpecDocModal('canvas-handbook'));
  specBtnRow.append(openRigJsonBtn);
  viewCard.append(specBtnRow);
  inspectorBody.append(viewCard);

  // ── Merged-SVG Direct Layout Editing, Safe Area & Multi-Device Resolution Reflow ──
  const layoutCard = document.createElement('section');
  layoutCard.className = 'inspector-card';
  layoutCard.dataset.section = 'game-layout';
  const layoutTitle = document.createElement('div');
  layoutTitle.className = 'inspector-card-title';
  layoutTitle.textContent = '布局微调与多端画幅';
  layoutCard.append(layoutTitle);

  const editRow = document.createElement('div');
  editRow.className = 'chip-grid';
  const isEditingLayers = state.editingSvgLayoutNodeId === node.id;
  const editLayersBtn = document.createElement('button');
  editLayersBtn.type = 'button';
  editLayersBtn.className = isEditingLayers ? 'toggle-pill' : 'action-btn compact';
  editLayersBtn.id = 'inspector-svg-layer-edit-btn';
  if (isEditingLayers) editLayersBtn.setAttribute('aria-pressed', 'true');
  editLayersBtn.textContent = isEditingLayers ? '退出内部微调' : '微调内部图层';
  editLayersBtn.title =
    '像 PS/Figma 一样在画布内直接拖动/缩放已合并 SVG 的按钮与角色（双击画板也可进入）';
  editLayersBtn.addEventListener('click', () => {
    if (isEditingLayers) exitSvgLayerEditMode();
    else enterSvgLayerEditMode(node.id);
  });

  const safeOn = isSafeAreaOverlayEnabled(node.id);
  const safeAreaBtn = document.createElement('button');
  safeAreaBtn.type = 'button';
  safeAreaBtn.className = 'toggle-pill';
  safeAreaBtn.id = 'inspector-safe-area-btn';
  safeAreaBtn.setAttribute('aria-pressed', String(safeOn));
  safeAreaBtn.textContent = safeOn ? '安全区：开' : '安全区参考';
  safeAreaBtn.title = '叠加游戏 UI 安全区（刘海/手势条避让）、4:3 核心视野与三分构图线';
  safeAreaBtn.addEventListener('click', () => {
    toggleSafeAreaOverlay(node.id);
    renderInspector();
  });
  editRow.append(editLayersBtn, safeAreaBtn);
  layoutCard.append(editRow);

  const reflowLbl = document.createElement('div');
  reflowLbl.className = 'control-sublabel';
  reflowLbl.textContent = '分辨率与多端适配';
  const reflowModeGroup = document.createElement('div');
  reflowModeGroup.className = 'seg-group';
  let reflowMode: ResolutionReflowMode = 'anchor';
  const modeBtns: HTMLButtonElement[] = [];
  for (const [m, text] of [
    ['anchor', '锚点智能适配'],
    ['center', '居中扩裁'],
  ] as const) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'seg-btn';
    b.textContent = text;
    b.setAttribute('aria-pressed', String(m === reflowMode));
    b.addEventListener('click', () => {
      reflowMode = m;
      for (const other of modeBtns) other.setAttribute('aria-pressed', String(other === b));
    });
    modeBtns.push(b);
    reflowModeGroup.append(b);
  }

  const presetGrid = document.createElement('div');
  presetGrid.className = 'layout-preset-grid';
  const curRatio = node.viewBox.width / Math.max(1, node.viewBox.height);
  for (const preset of GAME_RESOLUTION_PRESETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'layout-preset-btn';
    btn.dataset.presetId = preset.id;
    const isCurrent = Math.abs(preset.width / preset.height - curRatio) < 0.04;
    if (isCurrent) btn.dataset.active = 'true';
    btn.textContent = preset.short;
    btn.title = `${preset.label}（${preset.width}×${preset.height}）`;
    btn.addEventListener('click', () => {
      void applyArtboardResolutionPreset(node, preset.width, preset.height, reflowMode);
    });
    presetGrid.append(btn);
  }

  const compareBtn = document.createElement('button');
  compareBtn.type = 'button';
  compareBtn.className = 'action-btn compact layout-compare-btn';
  compareBtn.id = 'inspector-multi-device-btn';
  compareBtn.textContent = '一键生成多端对照（4:3 / 16:9 / 20:9）';
  compareBtn.title = '在右侧派生其余主流游戏比例画板，自动按边缘锚点重排 HUD 并开启安全区';
  compareBtn.addEventListener('click', () => {
    compareBtn.disabled = true;
    compareBtn.textContent = '正在生成多端对照…';
    void spawnMultiDeviceComparison(node, reflowMode).finally(() => {
      compareBtn.disabled = false;
      compareBtn.textContent = '一键生成多端对照（4:3 / 16:9 / 20:9）';
    });
  });

  layoutCard.append(reflowLbl, reflowModeGroup, presetGrid, compareBtn);
  inspectorBody.append(layoutCard);

  // Connected Upstream / Downstream Lineage Card
  const edges = (state.doc?.edges || []).filter((e) => e.fromId === node.id || e.toId === node.id);
  if (edges.length > 0 && state.doc) {
    const lineageCard = document.createElement('div');
    lineageCard.className = 'qa-section';
    const lHead = document.createElement('div');
    lHead.className = 'qa-card-head';
    const lTitle = document.createElement('span');
    lTitle.className = 'qa-card-title';
    lTitle.textContent = `关联节点 · ${edges.length}`;
    lHead.append(lTitle);
    lineageCard.append(lHead);

    const resolveLabel = (id: string) => {
      const n = state.doc?.nodes.find((cand) => cand.id === id);
      if (n) return { label: n.title, node: n, rect: n };
      const it = (state.doc?.items || []).find((cand) => cand.id === id);
      if (it) {
        const name =
          it.type === 'image'
            ? it.name || '参考图'
            : it.type === 'video'
              ? it.name || '视频素材'
              : it.type === 'sandbox'
                ? it.spec?.title || '验收台'
                : it.type === 'note'
                  ? it.text?.slice(0, 14) || '便签'
                  : '对象';
        return { label: name, node: undefined, rect: it };
      }
      return null;
    };

    const list = document.createElement('div');
    list.className = 'lineage-list';
    for (const edge of edges) {
      const isUpstream = edge.toId === node.id;
      const peerId = isUpstream ? edge.fromId : edge.toId;
      const peer = resolveLabel(peerId);
      if (!peer) continue;
      const row = document.createElement('div');
      row.className = 'lineage-row';
      const jumpBtn = document.createElement('button');
      jumpBtn.type = 'button';
      jumpBtn.className = 'lineage-jump-btn';
      const dir = isUpstream ? '← 上游' : '→ 下游';
      jumpBtn.textContent = edge.label
        ? `${dir} · ${peer.label}（${edge.label}）`
        : `${dir} · ${peer.label}`;
      jumpBtn.addEventListener('click', () => {
        setSingleSelection(peerId);
        syncSelectionDom();
        if (peer.node) focusNodeAt(peer.node);
        else fitWorldRectInCanvas(peer.rect, true);
      });
      const unlinkBtn = document.createElement('button');
      unlinkBtn.type = 'button';
      unlinkBtn.className = 'svg-icon-btn';
      unlinkBtn.dataset.tooltip = '断开此连线';
      unlinkBtn.append(makeSvgIcon('close'));
      unlinkBtn.addEventListener('click', () => {
        removeCanvasEdge(edge.id);
        renderInspector();
      });
      row.append(jumpBtn, unlinkBtn);
      list.append(row);
    }
    lineageCard.append(list);
    inspectorBody.append(lineageCard);
  }
}

function renderBoardsTab() {
  const nodes = state.doc?.nodes ?? [];
  const stages = state.doc?.items?.filter((item) => item.type === 'sandbox') ?? [];
  const groups = state.doc?.groups ?? [];

  // Quick game-resolution blank artboard creator (so users aren't stuck with square defaults)
  const createCard = document.createElement('div');
  createCard.className = 'boards-preset-bar';
  const createLbl = document.createElement('div');
  createLbl.className = 'control-sublabel';
  createLbl.textContent = '快速新建游戏画幅画板';
  const createRow = document.createElement('div');
  createRow.className = 'layout-preset-grid';
  for (const preset of GAME_RESOLUTION_PRESETS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'layout-preset-btn';
    b.textContent = `+ ${preset.short}`;
    b.title = `新建 ${preset.label}（${preset.width}×${preset.height}）画板`;
    b.addEventListener('click', () => void createBlankPresetArtboard(preset));
    createRow.append(b);
  }
  createCard.append(createLbl, createRow);
  inspectorBody.append(createCard);

  if (nodes.length === 0 && stages.length === 0) {
    const p = document.createElement('p');
    p.className = 'layer-empty';
    p.textContent = '当前画布暂无 SVG 画板或验收台';
    inspectorBody.append(p);
    return;
  }

  const renderNodeRow = (node: SvgArtboardNode, inGroup: boolean) => {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = inGroup ? 'layer-row artboard-group-child' : 'layer-row';
    row.dataset.selected = String(selectedIds.has(node.id));
    const dot = document.createElement('span');
    dot.className = 'qa-dot';
    dot.dataset.status = node.qa?.status || 'pass';
    const name = document.createElement('span');
    name.className = 'layer-row-name';
    name.textContent = node.title;
    const kind = document.createElement('span');
    kind.className = 'artboard-kind';
    kind.dataset.kind = node.capabilities?.kind || 'static';
    kind.textContent = KIND_LABELS[node.capabilities?.kind || 'static'] || '静态';
    const sub = document.createElement('span');
    sub.className = 'layer-row-sub';
    sub.textContent = formatViewBox(node);

    row.append(dot, name, kind, sub);
    row.addEventListener('click', () => {
      setSingleSelection(node.id);
      syncSelectionDom();
      focusNodeAt(node);
    });
    inspectorBody.append(row);
  };

  const renderedNodeIds = new Set<string>();
  for (const grp of groups) {
    const members = nodes.filter((n) => n.groupId === grp.id);
    if (members.length === 0) continue;
    const header = document.createElement('div');
    header.className = 'artboard-group-header';
    const folderIcon = document.createElement('span');
    folderIcon.className = 'part-group-icon';
    folderIcon.append(makeSvgIcon('folder'));
    const label = document.createElement('span');
    label.className = 'layer-row-name';
    label.textContent = `${grp.name} (${members.length})`;
    const renameBtn = document.createElement('button');
    renameBtn.type = 'button';
    renameBtn.className = 'svg-icon-btn';
    renameBtn.dataset.tooltip = '重命名分组';
    renameBtn.append(makeSvgIcon('pencil'));
    renameBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      openInlineNameEditor(
        renameBtn,
        { label: '重命名分组', value: grp.name, maxLength: 40 },
        (name) => {
          renameCanvasGroup(grp.id, name);
        }
      );
    });
    const toFrameBtn = document.createElement('button');
    toFrameBtn.type = 'button';
    toFrameBtn.className = 'svg-icon-btn';
    toFrameBtn.dataset.tooltip = '转为区域框（可自由拖入拖出）';
    toFrameBtn.innerHTML =
      '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M5 2v12M11 2v12M2 5h12M2 11h12"/></svg>';
    toFrameBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      convertGroupToFrame(grp.id);
    });
    const ungrpBtn = document.createElement('button');
    ungrpBtn.type = 'button';
    ungrpBtn.className = 'svg-icon-btn';
    ungrpBtn.dataset.tooltip = '取消分组';
    ungrpBtn.append(makeSvgIcon('ungroup'));
    ungrpBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      selectedIds.clear();
      for (const id of getGroupMemberIds(grp.id)) selectedIds.add(id);
      ungroupSelected();
    });
    header.append(folderIcon, label, renameBtn, toFrameBtn, ungrpBtn);
    header.addEventListener('click', () => {
      selectedIds.clear();
      for (const id of getGroupMemberIds(grp.id)) selectedIds.add(id);
      syncSelectionDom();
    });
    inspectorBody.append(header);
    for (const m of members) {
      renderedNodeIds.add(m.id);
      renderNodeRow(m, true);
    }
  }

  for (const node of nodes) {
    if (renderedNodeIds.has(node.id)) continue;
    renderNodeRow(node, false);
  }
  if (!stages.length) return;
  const stageHeader = document.createElement('div');
  stageHeader.className = 'artboard-group-header';
  stageHeader.textContent = `验收台 (${stages.length})`;
  inspectorBody.append(stageHeader);
  for (const stage of stages) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'layer-row artboard-group-child';
    row.dataset.selected = String(selectedIds.has(stage.id));
    row.dataset.stageId = stage.id;
    const name = document.createElement('span');
    name.className = 'layer-row-name';
    name.textContent = stage.spec.title || '项目验收台';
    const kind = document.createElement('span');
    kind.className = 'artboard-kind';
    kind.textContent = 'iframe';
    row.append(name, kind);
    row.addEventListener('click', () => {
      setSingleSelection(stage.id);
      fitWorldRectInCanvas(stage);
      syncSelectionDom();
    });
    inspectorBody.append(row);
  }
}

export function renderInspector() {
  syncAnchorGizmo(selectedNode() ?? null);
  if (inspectorPanel.hidden) return;
  const activeTargetId =
    state.activeTab === 'boards'
      ? '__boards__'
      : (selectedSandboxItem()?.id ??
        selectedImageItem()?.id ??
        selectedVideoItem()?.id ??
        selectedNode()?.id ??
        '__none__');
  const nextRenderKey = `${state.activeTab}:${activeTargetId}`;
  const preserveScroll = nextRenderKey === lastInspectorRenderKey;
  const prevBodyScroll = preserveScroll ? inspectorBody.scrollTop : 0;
  const prevTreeScroll = preserveScroll
    ? (inspectorBody.querySelector<HTMLElement>('.layer-tree-viewport')?.scrollTop ?? 0)
    : 0;
  lastInspectorRenderKey = nextRenderKey;

  releaseTimeline?.();
  releaseTimeline = undefined;
  inspectorBody.replaceChildren();
  if (state.activeTab === 'boards') {
    renderBoardsTab();
  } else {
    const sandbox = selectedSandboxItem();
    const imgItem = selectedImageItem();
    const videoItem = selectedVideoItem();
    if (sandbox) {
      pluginHost.renderInspector(sandbox, inspectorBody);
    } else if (imgItem) {
      renderImageInspector(inspectorBody, imgItem);
    } else if (videoItem) {
      renderVideoInspector(inspectorBody, videoItem);
    } else {
      const node = selectedNode();
      if (!node) {
        const p = document.createElement('p');
        p.className = 'layer-empty';
        p.textContent = '选择 SVG 画板、图片、视频素材或项目验收台';
        inspectorBody.append(p);
      } else if (state.activeTab === 'layers') {
        renderLayersTab(node);
      } else if (state.activeTab === 'animations') {
        releaseTimeline = renderAnimationsTab(node);
      } else {
        renderQaTab(node);
        if (!node.generationPending) {
          renderParticleInspectorSection(
            inspectorBody,
            node,
            state.editorInfo.mode === 'project'
              ? () => openDeliverPanel('urhox-particle')
              : undefined
          );
        }
        // Append clean SVG -> Image Card conversion footer for bidirectional SVG <-> Image interop
        if (state.doc && !node.generationPending) {
          const bridgeWrap = document.createElement('div');
          bridgeWrap.className = 'img-insp-section';
          const rasterBtn = document.createElement('button');
          rasterBtn.type = 'button';
          rasterBtn.className = 'mk-btn';
          rasterBtn.style.width = '100%';
          rasterBtn.textContent = '栅格化为图片卡（用于抠图/画圈改图）';
          rasterBtn.addEventListener('click', () => {
            if (!state.doc) return;
            const docId = state.doc.id;
            const svgUrl = rawSvgUrl(docId, node);
            rasterBtn.disabled = true;
            rasterBtn.textContent = '正在栅格化…';
            void rasterizeSvgUrlToPngBase64(svgUrl, node.width * 2, node.height * 2)
              .then((baked) =>
                apiJson<{ canvas: import('../model.js').SvgCanvasDocument; item: { id: string } }>(
                  '/canvases/' + encodeURIComponent(docId) + '/images/new/complete',
                  {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      name: `${node.title} · PNG`,
                      dataBase64: baked.dataBase64,
                      mimeType: 'image/png',
                      linkFrom: { fromId: node.id, label: '栅格化' },
                      x: Math.round(node.x + node.width + 64),
                      y: Math.round(node.y),
                      width: Math.round(node.width),
                      height: Math.round(node.height),
                      expectedRevision: state.doc?.revision,
                    }),
                  }
                )
              )
              .then((res) => {
                mergeServerCanvasResponse(res.canvas);
                setSingleSelection(res.item.id);
                renderAll();
                syncSelectionDom();
                showToast(`已将「${node.title}」栅格化为图片卡并连线`);
              })
              .catch((err) => showToast((err as Error).message || '栅格化失败', 'error'))
              .finally(() => {
                rasterBtn.disabled = false;
                rasterBtn.textContent = '栅格化为图片卡（用于抠图/画圈改图）';
              });
          });
          bridgeWrap.append(rasterBtn);
          inspectorBody.append(bridgeWrap);
        }
      }
    }
  }

  if (preserveScroll) {
    inspectorBody.scrollTop = prevBodyScroll;
    const nextTreeViewport = inspectorBody.querySelector<HTMLElement>('.layer-tree-viewport');
    if (nextTreeViewport) nextTreeViewport.scrollTop = prevTreeScroll;
  }
}
