import {
  confirmBackdrop,
  confirmMessage,
  confirmOkBtn,
  confirmTitle,
  specDocBackdrop,
  specDocCategory,
  specDocCode,
  specDocCopyBtn,
  specDocDesc,
  specDocReader,
  specDocTabs,
} from './editorDom.js';
import { state } from './editorState.js';
import { apiJson, showToast } from './api.js';

export function settleConfirm(confirmed: boolean) {
  confirmBackdrop.hidden = true;
  const resolve = state.pendingConfirmResolve;
  state.pendingConfirmResolve = null;
  if (resolve) resolve(confirmed);
}

export function askConfirm(opts: {
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
}): Promise<boolean> {
  if (state.pendingConfirmResolve) settleConfirm(false);
  confirmTitle.textContent = opts.title;
  confirmMessage.textContent = opts.message;
  confirmOkBtn.textContent = opts.confirmLabel || '确定';
  confirmOkBtn.className = opts.danger ? 'pill-btn danger' : 'pill-btn primary';
  confirmBackdrop.hidden = false;
  window.setTimeout(() => confirmOkBtn.focus(), 0);
  return new Promise<boolean>((resolve) => {
    state.pendingConfirmResolve = resolve;
  });
}

export interface SpecDocItem {
  id: string;
  fileName: string;
  category?: string;
  categoryLabel?: string;
  label: string;
  description: string;
  content: unknown;
  tokens?: unknown[];
}

const SPEC_DOC_CATEGORY_ORDER = ['tech', 'production', 'integration'] as const;
const SPEC_DOC_CATEGORY_FALLBACK_LABELS: Record<string, string> = {
  tech: '技术规范',
  production: '资产制作',
  integration: '合成与联调',
};

export function closeSpecDocModal() {
  specDocBackdrop.hidden = true;
}

export async function openSpecDocModal(preferredId?: string) {
  try {
    if (!state.cachedSpecDocs) {
      const res = await apiJson<{ docs: SpecDocItem[] }>('/guides');
      state.cachedSpecDocs = res.docs || [];
    }
    if (preferredId && state.cachedSpecDocs.some((d) => d.id === preferredId)) {
      state.activeSpecDocId = preferredId;
    }
    const renderModalBody = () => {
      if (!state.cachedSpecDocs || state.cachedSpecDocs.length === 0) return;
      specDocTabs.replaceChildren();
      const grouped = new Map<string, { label: string; items: SpecDocItem[] }>();
      for (const entry of state.cachedSpecDocs) {
        const key = entry.category || 'other';
        const groupLabel =
          entry.categoryLabel || SPEC_DOC_CATEGORY_FALLBACK_LABELS[key] || '其他规范';
        let bucket = grouped.get(key);
        if (!bucket) {
          bucket = { label: groupLabel, items: [] };
          grouped.set(key, bucket);
        }
        bucket.items.push(entry);
      }
      const orderedKeys = [
        ...SPEC_DOC_CATEGORY_ORDER.filter((key) => grouped.has(key)),
        ...Array.from(grouped.keys()).filter(
          (key) => !(SPEC_DOC_CATEGORY_ORDER as readonly string[]).includes(key)
        ),
      ];
      const useGroups =
        orderedKeys.length > 1 || (orderedKeys.length === 1 && orderedKeys[0] !== 'other');
      for (const key of orderedKeys) {
        const bucket = grouped.get(key)!;
        const container = useGroups ? document.createElement('div') : specDocTabs;
        if (useGroups) {
          container.className = 'spec-doc-group';
          container.setAttribute('role', 'group');
          container.setAttribute('aria-label', bucket.label);
          container.dataset.category = key;
          const heading = document.createElement('div');
          heading.className = 'spec-doc-group-title';
          heading.textContent = bucket.label;
          container.append(heading);
        }
        for (const entry of bucket.items) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'doc-tab';
          b.setAttribute('role', 'tab');
          b.setAttribute('aria-selected', String(state.activeSpecDocId === entry.id));
          b.dataset.guideId = entry.id;
          b.textContent = entry.label;
          b.addEventListener('click', () => {
            state.activeSpecDocId = entry.id;
            renderModalBody();
          });
          container.append(b);
        }
        if (useGroups) specDocTabs.append(container);
      }
      const cur =
        state.cachedSpecDocs.find((d) => d.id === state.activeSpecDocId) || state.cachedSpecDocs[0];
      if (specDocCategory) {
        const curCatLabel =
          cur.categoryLabel ||
          (cur.category ? SPEC_DOC_CATEGORY_FALLBACK_LABELS[cur.category] : undefined);
        if (curCatLabel) {
          specDocCategory.textContent = curCatLabel;
          specDocCategory.dataset.category = cur.category || 'other';
          specDocCategory.hidden = false;
        } else {
          specDocCategory.textContent = '';
          delete specDocCategory.dataset.category;
          specDocCategory.hidden = true;
        }
      }
      specDocDesc.textContent = cur.description;
      const isMd = typeof cur.content === 'string';
      specDocCopyBtn.textContent = isMd ? '复制全文交给 AI' : '复制 JSON';
      specDocCode.value =
        typeof cur.content === 'string' ? cur.content : JSON.stringify(cur.content, null, 2);
      specDocCode.hidden = isMd && !!cur.tokens;
      specDocReader.hidden = !specDocCode.hidden;
      specDocReader.replaceChildren(...(cur.tokens ? [state.markdownNodes!(cur.tokens)] : []));
      specDocReader.scrollTop = 0;
    };
    renderModalBody();
    specDocBackdrop.hidden = false;
  } catch (error) {
    showToast((error as Error).message || '加载基座与规范文档失败。', 'error');
  }
}
