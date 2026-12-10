import {
  selectedIds,
  selectedNode,
  setSingleSelection,
  state,
  syncPrimarySelectedId,
} from './editorState.js';
import { canvas, contextMenuEl, tooltipEl, world } from './editorDom.js';
import {
  deleteSelected,
  getAllBoxes,
  getBoxGroupId,
  getGroupMemberIds,
  getSelectedBoxes,
  groupSelected,
  isBoxLocked,
  reorderSelectedZ,
  toggleLockSelected,
  ungroupSelected,
} from './canvasSelection.js';
import { syncSelectionDom } from './editorView.js';
import { clientToWorld, fitAllNodes, resetZoomTo100 } from './camera.js';
import { openRegionOverview, openSearchPalette } from './navigation.js';
import { createSandboxStageAt, pluginHost } from './stage.js';
import {
  copySelectedArtboardPng,
  createBlankSvg,
  deleteSelectedArtboard,
  downloadSelectedSourcePack,
  downloadSelectedSvg,
  openDeliverPanel,
  openImportPanel,
} from './importExport.js';
import { enterAssemblyEditMode, exitAssemblyEditMode, openComposePanel } from './assembly.js';
import { openSpecDocModal } from './dialogs.js';
import {
  copySelected,
  clipboardContainsWholeCanvas,
  duplicateSelected,
  hasCanvasClipboard,
  pasteCanvasClipboard,
} from './clipboardActions.js';
import { spawnCanvasItemAt } from './canvasItems.js';
import { setInspectorOpen } from './inspector.js';
import { startInlineArtboardRename } from './artboardView.js';
import { systemCopyAction } from './systemClipboard.js';

export function hideTooltip() {
  window.clearTimeout(state.tooltipTimer);
  tooltipEl.dataset.visible = 'false';
}

export function showTooltipFor(host: HTMLElement) {
  const text = host.dataset.tooltip;
  if (!text) return;
  window.clearTimeout(state.tooltipTimer);
  state.tooltipTimer = window.setTimeout(() => {
    tooltipEl.replaceChildren();
    tooltipEl.append(document.createTextNode(text));
    if (host.dataset.tooltipKey) {
      const keyEl = document.createElement('span');
      keyEl.className = 'tooltip-key';
      keyEl.textContent = host.dataset.tooltipKey;
      tooltipEl.append(keyEl);
    }
    const rect = host.getBoundingClientRect();
    const tipW = tooltipEl.offsetWidth || 80;
    const tipH = tooltipEl.offsetHeight || 28;
    let left = rect.left + rect.width / 2 - tipW / 2;
    let top = rect.top - tipH - 8;
    if (host.dataset.tooltipPlacement === 'left') {
      left = rect.left - tipW - 8;
      top = rect.top + rect.height / 2 - tipH / 2;
    } else if (host.dataset.tooltipPlacement === 'right') {
      left = rect.right + 8;
      top = rect.top + rect.height / 2 - tipH / 2;
    } else if (top < 8) {
      top = rect.bottom + 8;
    }
    left = Math.max(8, Math.min(window.innerWidth - tipW - 8, left));
    top = Math.max(8, Math.min(window.innerHeight - tipH - 8, top));
    tooltipEl.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
    tooltipEl.dataset.visible = 'true';
  }, 280);
}

export function closeContextMenu() {
  if (!contextMenuEl.hidden) {
    contextMenuEl.hidden = true;
    contextMenuEl.replaceChildren();
  }
}

export function bindEditorInput() {
  canvas.addEventListener('contextmenu', (event) => {
    if (canvas.hasAttribute('data-stage-active')) return;
    const target = event.target as HTMLElement | null;
    if (!target) return;
    if (target.closest('input, textarea, select, [contenteditable="true"]')) return;
    if (
      target.closest(
        '.chrome, .canvas-header, .studio-header-bar, .inspector-dock, .studio-inspector-dock, #inspector-panel, .studio-inspector-panel, .studio-workbench-dock, #workbench-dock, .studio-status-bar'
      )
    )
      return;
    event.preventDefault();
    hideTooltip();
    closeContextMenu();

    const artboardEl = target.closest<HTMLElement>('.artboard');
    const itemEl = target.closest<HTMLElement>('.canvas-item');
    const hitId = artboardEl?.dataset.nodeId || itemEl?.dataset.itemId || null;

    if (hitId && !selectedIds.has(hitId)) {
      const box = getAllBoxes().find((b) => b.id === hitId);
      const gid = box ? getBoxGroupId(box) : undefined;
      if (gid && !state.editingAssemblyId) {
        selectedIds.clear();
        for (const id of getGroupMemberIds(gid)) selectedIds.add(id);
        syncPrimarySelectedId();
      } else {
        setSingleSelection(hitId);
      }
      syncSelectionDom();
    }

    const addItem = (
      label: string,
      kbd: string | undefined,
      action: () => void,
      danger = false
    ) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ctx-item';
      btn.setAttribute('role', 'menuitem');
      if (danger) btn.dataset.danger = 'true';
      const span = document.createElement('span');
      span.textContent = label;
      btn.append(span);
      if (kbd) {
        const k = document.createElement('span');
        k.className = 'ctx-kbd';
        k.textContent = kbd;
        btn.append(k);
      }
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        closeContextMenu();
        action();
      });
      contextMenuEl.append(btn);
    };
    const addSep = () => {
      const s = document.createElement('div');
      s.className = 'ctx-sep';
      contextMenuEl.append(s);
    };

    const [wx, wy] = clientToWorld(event.clientX, event.clientY);
    const doc = state.doc;
    const hitNode = doc?.nodes.find((node) => node.id === hitId);
    const systemCopy = hitId ? systemCopyAction(hitId) : undefined;
    if (hitId && selectedIds.size) {
      addItem('复制画布对象', '⌘C', () => copySelected());
    }
    if (systemCopy) {
      addItem(systemCopy.label, undefined, () => void systemCopy.run());
    }
    if (doc && hitNode) {
      addItem('复制透明 PNG', undefined, () => void copySelectedArtboardPng(doc.id, hitNode));
    }
    if (hitId && selectedIds.size) addSep();

    if (!hitId) {
      addItem('新建 iframe 验收台', 'G', () => void createSandboxStageAt(wx, wy));
      addItem('新建空白 SVG', 'N', () => void createBlankSvg());
      addItem('新建组合装配', 'C', () => openComposePanel());
      addItem('导入项目 / 本地资产', undefined, () => openImportPanel());
      addItem('基座指南', undefined, () => void openSpecDocModal('canvas-handbook'));
      addSep();
      const wholeCanvas = clipboardContainsWholeCanvas();
      if (wholeCanvas || (state.doc && hasCanvasClipboard())) {
        addItem(
          wholeCanvas ? '粘贴为新画布' : '粘贴上次复制的画布对象',
          undefined,
          () => void pasteCanvasClipboard()
        );
      }
      addItem('在此添加文本', 'T', () => void spawnCanvasItemAt('text', wx, wy));
      addItem('在此添加便签', 'S', () => void spawnCanvasItemAt('note', wx, wy));
      addSep();
      addItem('快速搜索跳转', '⌘K', () => openSearchPalette());
      addItem('分区导览鸟瞰', 'Tab', () => openRegionOverview());
      addItem('适应全部内容', '⌘0', () => fitAllNodes(true));
      addItem('100% 原始比例', '⌘1', () => resetZoomTo100());
    } else if (selectedIds.size >= 2) {
      const selBoxes = getSelectedBoxes();
      const allLocked = selBoxes.every(isBoxLocked);
      addItem('打组选中对象', '⌘G', () => groupSelected());
      if (selBoxes.some((b) => Boolean(getBoxGroupId(b)))) {
        addItem('取消打组', '⌘⇧G', () => ungroupSelected());
      }
      addItem(allLocked ? '解锁选中对象' : '锁定选中对象', '⇧L', () => toggleLockSelected());
      addItem('创建副本', '⌘D', () => duplicateSelected());
      addSep();
      addItem('置于顶层', ']', () => reorderSelectedZ('front'));
      addItem('置于底层', '[', () => reorderSelectedZ('back'));
      if (!allLocked) {
        addSep();
        addItem('删除选中', 'Del', () => deleteSelected(), true);
      }
    } else {
      const node = selectedNode();
      const item =
        state.selectedId && state.doc
          ? (state.doc.items || []).find((i) => i.id === state.selectedId)
          : undefined;
      if (node) {
        if (node.assembly && !node.locked) {
          const isEditing = state.editingAssemblyId === node.id;
          addItem(isEditing ? '完成部件调整' : '编辑内部部件', undefined, () => {
            if (isEditing) exitAssemblyEditMode();
            else enterAssemblyEditMode(node.id);
          });
        }
        addItem('打开详细调参面板', 'I', () => {
          state.inspectorManuallyClosed = false;
          setInspectorOpen(true, 'qa');
        });
        if (!node.locked) {
          addItem('重命名画板', undefined, () => {
            const titleEl = world.querySelector<HTMLElement>(
              `.artboard[data-node-id="${node.id}"] .artboard-title`
            );
            if (titleEl) startInlineArtboardRename(node, titleEl);
          });
        }
        addItem(node.locked ? '解锁画板' : '锁定画板', '⇧L', () => toggleLockSelected());
        addSep();
        addItem('创建副本', '⌘D', () => duplicateSelected());
        if (node.groupId) {
          addItem('取消打组', '⌘⇧G', () => ungroupSelected());
        }
        addItem('置于顶层', ']', () => reorderSelectedZ('front'));
        addItem('置于底层', '[', () => reorderSelectedZ('back'));
        addSep();
        const hasTracks = Boolean(node.spec?.timeline?.tracks?.length);
        addItem(
          hasTracks ? '标准动画 SVG（自动烘焙）' : '下载标准 SVG',
          undefined,
          () => void downloadSelectedSvg()
        );
        addItem('下载分层源稿包（SVG + Spec）', undefined, () => void downloadSelectedSourcePack());
        addItem('交付到项目（SVG / UrhoX 精灵表）', undefined, () => openDeliverPanel());
        if (!node.locked) {
          addSep();
          addItem('删除画板', 'Del', () => deleteSelectedArtboard(), true);
        }
      } else if (item) {
        if (item.type === 'sandbox') {
          addItem('打开验收台', undefined, () => pluginHost.openModal(item.id));
          addSep();
        }
        addItem(item.locked ? '解锁对象' : '锁定对象', '⇧L', () => toggleLockSelected());
        addItem('创建副本', '⌘D', () => duplicateSelected());
        if (item.groupId) {
          addItem('取消打组', '⌘⇧G', () => ungroupSelected());
        }
        addItem('置于顶层', ']', () => reorderSelectedZ('front'));
        addItem('置于底层', '[', () => reorderSelectedZ('back'));
        if (!item.locked) {
          addSep();
          addItem('删除对象', 'Del', () => deleteSelected(), true);
        }
      }
    }

    contextMenuEl.hidden = false;
    const mw = contextMenuEl.offsetWidth || 204;
    const mh = contextMenuEl.offsetHeight || 240;
    const left = Math.max(8, Math.min(window.innerWidth - mw - 8, event.clientX));
    const top = Math.max(8, Math.min(window.innerHeight - mh - 8, event.clientY));
    contextMenuEl.style.left = `${Math.round(left)}px`;
    contextMenuEl.style.top = `${Math.round(top)}px`;
  });

  document.addEventListener(
    'pointerdown',
    (event) => {
      if (!contextMenuEl.hidden && !contextMenuEl.contains(event.target as Node)) {
        closeContextMenu();
      }
      const active = document.activeElement;
      if (
        active instanceof HTMLElement &&
        (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA') &&
        !active.contains(event.target as Node)
      ) {
        active.blur();
      }
    },
    true
  );
}
