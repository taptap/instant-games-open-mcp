/** Self-contained because Canvas serializes browser installers into its page. */
export function installWebToolbarDrag(
  toolbar: HTMLElement,
  area: HTMLElement,
  grip: HTMLElement,
  options: {
    inset?: number;
    onStart?: () => void;
    onPosition?: () => void;
  } = {}
) {
  let position: { x: number; y: number } | null = null;
  let drag: { id: number; x: number; y: number } | null = null;
  const inset = options.inset || 0;
  function place() {
    if (position) {
      position.x = Math.max(
        inset,
        Math.min(position.x, area.clientWidth - toolbar.offsetWidth - inset)
      );
      position.y = Math.max(
        inset,
        Math.min(position.y, area.clientHeight - toolbar.offsetHeight - inset)
      );
      toolbar.style.left = position.x + 'px';
      toolbar.style.top = position.y + 'px';
      toolbar.style.transform = 'none';
    }
    if (options.onPosition) options.onPosition();
  }
  grip.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const box = toolbar.getBoundingClientRect();
    drag = { id: event.pointerId, x: event.clientX - box.left, y: event.clientY - box.top };
    if (options.onStart) options.onStart();
    grip.setPointerCapture(event.pointerId);
    grip.classList.add('dragging');
  });
  grip.addEventListener('pointermove', (event) => {
    if (!drag || drag.id !== event.pointerId) return;
    const box = area.getBoundingClientRect();
    position = { x: event.clientX - box.left - drag.x, y: event.clientY - box.top - drag.y };
    place();
  });
  function stop() {
    drag = null;
    grip.classList.remove('dragging');
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
    grip.addEventListener(type, stop);
  grip.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const box = toolbar.getBoundingClientRect();
    const bounds = area.getBoundingClientRect();
    position = {
      x:
        box.left -
        bounds.left +
        (event.key === 'ArrowRight' ? 10 : event.key === 'ArrowLeft' ? -10 : 0),
      y:
        box.top - bounds.top + (event.key === 'ArrowDown' ? 10 : event.key === 'ArrowUp' ? -10 : 0),
    };
    place();
  });
  new ResizeObserver(place).observe(area);
  return {
    reset() {
      position = null;
      toolbar.style.left = '';
      toolbar.style.top = '';
      toolbar.style.transform = '';
    },
  };
}

/** The active tool may stay pressed underneath an open menu. Move one indicator between both. */
export function installWebToolbarIndicator(actions: HTMLElement) {
  const indicator = document.createElement('span');
  indicator.className = 'maker-toolbar-indicator';
  indicator.setAttribute('aria-hidden', 'true');
  actions.append(indicator);
  actions.classList.add('has-spring-indicator');
  let previous: HTMLElement | null = null;
  function sync() {
    const next =
      actions.querySelector<HTMLElement>(
        ':scope > details[open] > summary, :scope > button[aria-expanded="true"]'
      ) || actions.querySelector<HTMLElement>(':scope > button[aria-pressed="true"]');
    if (!next || !next.offsetHeight) {
      if (!indicator.hidden) indicator.hidden = true;
      previous?.classList.remove('indicator-active', 'indicator-pop');
      previous = null;
      return;
    }
    const y = next.getBoundingClientRect().top - actions.getBoundingClientRect().top;
    const animate = previous !== null && previous !== next;
    if (indicator.hidden) indicator.hidden = false;
    if (!previous) indicator.classList.remove('placed');
    indicator.style.transform = 'translate3d(0,' + y + 'px,0)';
    if (previous !== next) {
      previous?.classList.remove('indicator-active', 'indicator-pop');
      next.classList.add('indicator-active');
      next.classList.toggle('indicator-pop', animate);
      indicator.classList.remove('spring');
      void indicator.offsetWidth;
      indicator.classList.add('placed');
      if (animate) indicator.classList.add('spring');
    }
    previous = next;
  }
  new MutationObserver(sync).observe(actions, {
    subtree: true,
    attributes: true,
    attributeFilter: ['open', 'aria-pressed', 'aria-expanded', 'hidden'],
  });
  new ResizeObserver(sync).observe(actions);
  sync();
}
export function webToolbarStyles(M: string) {
  return `${M} .maker-toolbar { width: 48px; padding: 7px 5px; gap: 0; border: 1px solid var(--web-line); border-radius: 24px; background: var(--web-panel); box-shadow: var(--web-shadow); -webkit-backdrop-filter: blur(14px); backdrop-filter: blur(14px); }
${M} .maker-toolbar .maker-toolbar-grip { display: flex; align-items: center; justify-content: center; height: 16px; min-height: 16px; margin-bottom: 2px; padding: 0; border: 0; background: transparent; color: var(--web-muted); font-size: 0; line-height: 0; }
${M} .maker-toolbar .maker-toolbar-grip:hover:not(:disabled), ${M} .maker-toolbar .maker-toolbar-grip:active:not(:disabled) { background: transparent; color: var(--web-text); }
${M} .maker-toolbar .maker-toolbar-grip svg { display: block; }
${M} .maker-toolbar-actions { gap: 0; align-items: center; }
${M} .maker-toolbar-actions > * + * { margin-top: 4px; }
${M} .maker-toolbar-actions > button, ${M} .maker-toolbar-actions summary { box-sizing: border-box; width: 36px; height: 36px; min-height: 36px; padding: 0; border: 0; border-radius: 50%; background: transparent; color: var(--web-muted); font-weight: 400; }
${M} .maker-toolbar-actions > button:hover:not(:disabled), ${M} .maker-toolbar-actions summary:hover { background: var(--web-wash); color: var(--web-text); }
${M} .maker-toolbar-actions > button[aria-pressed="true"], ${M} .maker-toolbar-actions > button[aria-pressed="true"]:hover:not(:disabled), ${M} .maker-toolbar-actions .maker-toolbar-add[open] > summary { background: var(--web-text); color: var(--web-panel); }
${M} .maker-toolbar-sep { width: 20px; height: 1px; margin: 6px auto; background: var(--web-line); }
${M} .maker-toolbar-actions > button:active:not(:disabled), ${M} .maker-toolbar-actions > button[aria-expanded="true"], ${M} .maker-toolbar-actions > button[aria-expanded="true"]:hover:not(:disabled) { background: var(--web-text); color: var(--web-panel); transition: none; }
${M} .maker-toolbar-actions.has-spring-indicator {position:relative}
${M} .has-spring-indicator > .maker-toolbar-indicator {position:absolute;top:0;left:50%;margin:0 0 0 -18px;width:36px;height:36px;pointer-events:none;z-index:0}
${M} .maker-toolbar-indicator::before {content:'';display:block;width:100%;height:100%;border-radius:50%;background:var(--web-text)}
${M} .maker-toolbar-indicator.placed {transition:transform 360ms cubic-bezier(.32,1.46,.58,1),opacity 160ms ease}
${M} .maker-toolbar-indicator.spring::before {animation:toolbar-squash 320ms ease-out}
${M} .maker-toolbar-actions.has-spring-indicator > button,${M} .maker-toolbar-actions.has-spring-indicator summary {position:relative;z-index:1;transition:color 180ms ease}
${M} .maker-toolbar-actions.has-spring-indicator > button[aria-pressed=true],${M} .maker-toolbar-actions.has-spring-indicator > button[aria-expanded=true],${M} .maker-toolbar-actions.has-spring-indicator > button[aria-pressed=true]:hover:not(:disabled),${M} .maker-toolbar-actions.has-spring-indicator > button[aria-expanded=true]:hover:not(:disabled),${M} .maker-toolbar-actions.has-spring-indicator details[open] > summary {background:transparent;color:var(--indicator-ink,var(--web-muted))}
${M} .maker-toolbar-actions.has-spring-indicator .indicator-active {--indicator-ink:var(--web-panel)}
${M} .has-spring-indicator .indicator-pop svg {animation:toolbar-icon-pop 260ms ease-out}
@keyframes toolbar-squash {0%,100%{transform:scale(1)}30%{transform:scale(.91,1.16)}68%{transform:scale(1.05,.95)}}
@keyframes toolbar-icon-pop {0%{transform:scale(.88)}65%{transform:scale(1.06)}100%{transform:scale(1)}}
@media(prefers-reduced-motion:reduce){${M} .maker-toolbar-indicator.placed,${M} .maker-toolbar-actions.has-spring-indicator > button,${M} .maker-toolbar-actions.has-spring-indicator summary {transition:none}${M} .maker-toolbar-indicator.spring::before,${M} .has-spring-indicator .indicator-pop svg {animation:none}}
${M} .maker-toolbar-menu { padding: 6px; border: 1px solid var(--web-line); border-radius: 12px; background: var(--web-panel); box-shadow: var(--web-shadow); }
${M} .maker-toolbar-menu button { border: 0; border-radius: 8px; background: transparent; color: var(--web-text); padding: 8px 10px; }
${M} .maker-toolbar-menu button:hover:not(:disabled) { background: var(--web-wash); }
`;
}
