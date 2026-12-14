import {
  canvasMenu,
  canvasMenuList,
  canvasMenuTrigger,
  canvasTitleText,
  copyCanvasIdBtn,
  makeSvgIcon,
  storageFootnote,
} from './editorDom.js';
import { askConfirm } from './dialogs.js';
import { selectedIds, state } from './editorState.js';
import { apiJson, setStatus, showToast } from './api.js';
import { loadCanvas, queueSave, syncSummaryFromDoc } from './canvasPersistence.js';
import { renderAll } from './editorView.js';
import type { SvgCanvasDocument } from '../model.js';

export function setCanvasMenuOpen(open: boolean) {
  canvasMenu.hidden = !open;
  canvasMenuTrigger.setAttribute('aria-expanded', String(open));
}

async function deleteCanvasById(canvasId: string, title: string) {
  setCanvasMenuOpen(false);
  const confirmed = await askConfirm({
    title: '删除画布',
    message: `确定删除画布「${title}」及其中的草稿吗？（已交付到项目 assets/ 的正式文件不受影响）`,
    confirmLabel: '确认删除',
    danger: true,
  });
  if (!confirmed) return;
  try {
    state.savingCount += 1;
    setStatus('删除画布…', 'saving');
    await apiJson<{ ok: boolean }>('/canvases/' + encodeURIComponent(canvasId) + '/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    state.summaries = state.summaries.filter((s) => s.id !== canvasId);
    if (state.doc?.id === canvasId) {
      if (state.summaries.length > 0) {
        await loadCanvas(state.summaries[0].id, true);
      } else {
        state.doc = null;
        selectedIds.clear();
        state.selectedId = null;
        renderAll();
        setStatus('就绪 · ' + state.editorInfo.storageHint, 'idle');
      }
    } else {
      renderCanvasMenu();
      setStatus('已删除画布', 'saved');
    }
    showToast(`已删除画布：${title}`);
  } catch (error) {
    showToast((error as Error).message || '删除画布失败。', 'error');
  } finally {
    state.savingCount = Math.max(0, state.savingCount - 1);
  }
}

export function renderCanvasMenu() {
  copyCanvasIdBtn.hidden = !state.doc;
  copyCanvasIdBtn.title = state.doc?.id ?? '';
  if (state.doc) state.unavailableCanvasLink = false;
  if (!state.unavailableCanvasLink) {
    const url = new URL(window.location.href);
    if (url.searchParams.get('canvasId') !== (state.doc?.id ?? null)) {
      if (state.doc) url.searchParams.set('canvasId', state.doc.id);
      else url.searchParams.delete('canvasId');
      window.history.replaceState(window.history.state, '', url);
    }
  }
  if (!canvasTitleText.querySelector('input')) {
    canvasTitleText.textContent = state.doc ? state.doc.title : '未命名画布';
  }
  storageFootnote.textContent =
    state.editorInfo.mode === 'project'
      ? `${state.editorInfo.projectName || '项目'} · ${state.editorInfo.storageHint}`
      : state.editorInfo.storageHint;

  canvasMenuList.replaceChildren();
  if (state.summaries.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'menu-footnote';
    empty.textContent = '尚无已保存画布';
    canvasMenuList.append(empty);
    return;
  }
  for (const item of state.summaries) {
    const row = document.createElement('div');
    row.className = 'menu-item-row';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'menu-item';
    btn.role = 'menuitem';
    btn.dataset.active = String(state.doc?.id === item.id);

    const left = document.createElement('span');
    left.className = 'menu-item-left';
    const name = document.createElement('span');
    name.className = 'menu-item-name';
    name.textContent = item.title;
    btn.title = `${item.title} · 更新于 ${new Date(item.updatedAt).toLocaleString()}`;
    left.append(name);

    const meta = document.createElement('span');
    meta.className = 'menu-item-meta';
    meta.textContent = String(item.nodeCount);

    btn.append(left, meta);
    btn.addEventListener('click', () => {
      setCanvasMenuOpen(false);
      if (item.id !== state.doc?.id) void loadCanvas(item.id);
    });

    const actions = document.createElement('div');
    actions.className = 'menu-item-actions';

    const renBtn = document.createElement('button');
    renBtn.type = 'button';
    renBtn.className = 'menu-item-icon-btn';
    renBtn.title = '重命名此画布';
    renBtn.append(makeSvgIcon('pencil'));
    renBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.className = 'menu-inline-input';
      inp.value = item.title;
      inp.addEventListener('pointerdown', (e) => e.stopPropagation());
      inp.addEventListener('click', (e) => e.stopPropagation());
      row.replaceChildren(inp);
      inp.focus();
      inp.select();
      let done = false;
      const finish = async (save: boolean) => {
        if (done) return;
        done = true;
        const nextTitle = inp.value.trim().slice(0, 120);
        if (save && nextTitle && nextTitle !== item.title) {
          if (state.doc?.id === item.id) {
            state.doc.title = nextTitle;
            syncSummaryFromDoc(state.doc);
            queueSave();
          } else {
            try {
              const fetched = await apiJson<{ canvas: SvgCanvasDocument }>(
                '/canvases/' + encodeURIComponent(item.id)
              );
              const saved = await apiJson<{ canvas: SvgCanvasDocument }>(
                '/canvases/' + encodeURIComponent(item.id),
                {
                  method: 'PUT',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    title: nextTitle,
                    revision: fetched.canvas.revision,
                    camera: fetched.canvas.camera,
                    nodes: fetched.canvas.nodes,
                    items: fetched.canvas.items || [],
                    groups: fetched.canvas.groups || [],
                  }),
                }
              );
              syncSummaryFromDoc(saved.canvas);
            } catch (err) {
              showToast((err as Error).message || '重命名画布失败。', 'error');
            }
          }
        }
        renderCanvasMenu();
      };
      inp.addEventListener('blur', () => void finish(true));
      inp.addEventListener('keydown', (ke) => {
        ke.stopPropagation();
        if (ke.key === 'Enter') {
          ke.preventDefault();
          inp.blur();
        } else if (ke.key === 'Escape') {
          ke.preventDefault();
          void finish(false);
        }
      });
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'menu-item-icon-btn';
    delBtn.dataset.danger = 'true';
    delBtn.title = '删除此画布';
    delBtn.append(makeSvgIcon('trash'));
    delBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      void deleteCanvasById(item.id, item.title);
    });

    actions.append(renBtn, delBtn);
    row.append(btn, actions);
    canvasMenuList.append(row);
  }
}
