import { state } from './editorState.js';

export const customSelectMap = new WeakMap<
  HTMLSelectElement,
  { trigger: HTMLButtonElement; labelEl: HTMLSpanElement }
>();

export function closeCustomSelectPopover() {
  if (state.activeCustomSelectOwner) {
    const prev = customSelectMap.get(state.activeCustomSelectOwner);
    prev?.trigger.setAttribute('aria-expanded', 'false');
  }
  if (state.activeCustomSelectPopover) {
    state.activeCustomSelectPopover.remove();
    state.activeCustomSelectPopover = null;
  }
  state.activeCustomSelectOwner = null;
}

function syncCustomSelect(selectEl: HTMLSelectElement) {
  const entry = customSelectMap.get(selectEl);
  if (!entry) return;
  const selectedOpt =
    selectEl.selectedOptions[0] ||
    Array.from(selectEl.options).find((o) => o.value === selectEl.value) ||
    selectEl.options[0];
  entry.labelEl.textContent = selectedOpt?.textContent || '请选择';
  entry.trigger.disabled = selectEl.disabled;
  entry.trigger.title = selectedOpt?.textContent || selectEl.title || '';
}

function openCustomSelectPopover(selectEl: HTMLSelectElement) {
  const entry = customSelectMap.get(selectEl);
  if (!entry || selectEl.disabled) return;
  if (state.activeCustomSelectOwner === selectEl && state.activeCustomSelectPopover) {
    closeCustomSelectPopover();
    return;
  }
  closeCustomSelectPopover();

  const pop = document.createElement('div');
  pop.className = 'custom-select-popover';
  pop.setAttribute('role', 'listbox');
  const isLight = document.documentElement.getAttribute('data-theme') === 'light';
  pop.dataset.surface = isLight ? 'light' : 'dark';

  const appendOption = (opt: HTMLOptionElement) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'custom-select-option';
    btn.setAttribute('role', 'option');
    const isSelected = opt.value === selectEl.value;
    btn.setAttribute('aria-selected', String(isSelected));
    btn.disabled = opt.disabled;
    const textSpan = document.createElement('span');
    textSpan.className = 'custom-select-label';
    textSpan.textContent = opt.textContent || '';
    const checkSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    checkSvg.setAttribute('viewBox', '0 0 16 16');
    checkSvg.setAttribute('fill', 'none');
    checkSvg.setAttribute('stroke', 'currentColor');
    checkSvg.setAttribute('stroke-width', '2.1');
    checkSvg.setAttribute('stroke-linecap', 'round');
    checkSvg.setAttribute('stroke-linejoin', 'round');
    checkSvg.setAttribute('class', 'custom-select-check');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', 'M3.5 8.5 6.6 11.5 12.6 4.8');
    checkSvg.append(path);
    btn.append(textSpan, checkSvg);
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const changed = selectEl.value !== opt.value;
      selectEl.value = opt.value;
      syncCustomSelect(selectEl);
      closeCustomSelectPopover();
      if (changed) {
        selectEl.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    pop.append(btn);
  };

  for (const child of Array.from(selectEl.children)) {
    if (child.tagName === 'OPTGROUP') {
      const grp = child as HTMLOptGroupElement;
      const lbl = document.createElement('div');
      lbl.className = 'custom-select-group-label';
      lbl.textContent = grp.label;
      pop.append(lbl);
      for (const opt of Array.from(grp.children)) {
        if (opt.tagName === 'OPTION') appendOption(opt as HTMLOptionElement);
      }
    } else if (child.tagName === 'OPTION') {
      appendOption(child as HTMLOptionElement);
    }
  }

  pop.addEventListener(
    'wheel',
    (ev) => {
      ev.stopPropagation();
    },
    { passive: true }
  );

  document.body.append(pop);
  const rect = entry.trigger.getBoundingClientRect();
  const minW = Math.max(rect.width, 184);
  pop.style.minWidth = `${Math.round(minW)}px`;
  const popRect = pop.getBoundingClientRect();
  const spaceBelow = window.innerHeight - rect.bottom - 10;
  const top =
    spaceBelow >= Math.min(popRect.height, 180) || spaceBelow >= rect.top - 10
      ? rect.bottom + 5
      : Math.max(10, rect.top - popRect.height - 5);
  const left = Math.max(10, Math.min(rect.left, window.innerWidth - popRect.width - 10));
  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(top)}px`;

  entry.trigger.setAttribute('aria-expanded', 'true');
  state.activeCustomSelectPopover = pop;
  state.activeCustomSelectOwner = selectEl;
}

export function mountCustomSelect(
  selectEl: HTMLSelectElement,
  opts?: { compact?: boolean; block?: boolean }
): HTMLButtonElement {
  const existing = customSelectMap.get(selectEl);
  if (existing) {
    syncCustomSelect(selectEl);
    return existing.trigger;
  }
  selectEl.classList.add('custom-select-native');
  selectEl.tabIndex = -1;
  selectEl.setAttribute('aria-hidden', 'true');

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'custom-select-trigger';
  if (opts?.compact) trigger.classList.add('is-compact');
  if (opts?.block) trigger.classList.add('is-block');
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');
  if (selectEl.getAttribute('aria-label')) {
    trigger.setAttribute('aria-label', selectEl.getAttribute('aria-label')!);
  }

  const labelEl = document.createElement('span');
  labelEl.className = 'custom-select-label';
  const chev = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  chev.setAttribute('viewBox', '0 0 16 16');
  chev.setAttribute('fill', 'none');
  chev.setAttribute('stroke', 'currentColor');
  chev.setAttribute('stroke-width', '1.8');
  chev.setAttribute('stroke-linecap', 'round');
  chev.setAttribute('stroke-linejoin', 'round');
  chev.setAttribute('class', 'custom-select-chevron');
  const cPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  cPath.setAttribute('d', 'M4.5 6.2 8 9.8 11.5 6.2');
  chev.append(cPath);
  trigger.append(labelEl, chev);

  trigger.addEventListener('pointerdown', (ev) => {
    ev.stopPropagation();
  });
  trigger.addEventListener('click', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    openCustomSelectPopover(selectEl);
  });
  selectEl.addEventListener('change', () => syncCustomSelect(selectEl));
  selectEl.insertAdjacentElement('afterend', trigger);

  customSelectMap.set(selectEl, { trigger, labelEl });
  syncCustomSelect(selectEl);
  return trigger;
}
