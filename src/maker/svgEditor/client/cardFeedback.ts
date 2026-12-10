import { MAKER_BRAND_SPARK_PATHS } from '../../console/brandSpark.js';

const MOTION_BUDGET = 6;
const visible = new Set<HTMLElement>();
let animated = new Set<HTMLElement>();
let observer: IntersectionObserver | undefined;

function updateMotion() {
  const candidates = document.hidden ? [] : Array.from(visible).filter((card) => card.isConnected);
  const modal = candidates.find((card) => card.classList.contains('stage-modal-web'));
  const next = new Set(modal ? [modal] : candidates.slice(0, MOTION_BUDGET));
  for (const card of animated) if (!next.has(card)) card.removeAttribute('data-feedback-motion');
  for (const card of next) if (!animated.has(card)) card.setAttribute('data-feedback-motion', '');
  animated = next;
}

/** Observe only cards with active work. The observer never drives animation frames. */
function setActive(card: HTMLElement, active: boolean) {
  if ((card.dataset.feedbackActive === 'true') === active) return;
  if (active) card.dataset.feedbackActive = 'true';
  else delete card.dataset.feedbackActive;
  if (!active) {
    observer?.unobserve(card);
    visible.delete(card);
    updateMotion();
    return;
  }
  if (typeof IntersectionObserver === 'undefined') return;
  if (!observer) {
    observer = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) {
        const element = target as HTMLElement;
        if (element.isConnected && element.hasAttribute('data-feedback-active') && isIntersecting) {
          visible.add(element);
        } else {
          visible.delete(element);
        }
      }
      updateMotion();
    });
    document.addEventListener('visibilitychange', updateMotion);
  }
  observer.observe(card);
}

export type GeneratingVisualTheme = 'svg-blueprint' | 'image-wash' | 'video-film' | 'stage-boot';

export interface CardFeedbackState {
  label: string;
  sublabel?: string;
  detail?: string;
  tone?: 'active' | 'error';
  generatingTheme?: GeneratingVisualTheme;
  action?: { label: string; run: () => void };
  secondaryAction?: { label: string; run: () => void };
}

export interface CardFeedback {
  show(state?: CardFeedbackState, placement?: HTMLElement): void;
  dispose(): void;
}

export function createBrandSparkSvg(className = 'card-feedback-logo'): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', className);
  svg.setAttribute('viewBox', '96 0 18 16');
  svg.setAttribute('aria-hidden', 'true');
  for (const { part, d } of MAKER_BRAND_SPARK_PATHS) {
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    path.setAttribute('data-part', part);
    svg.append(path);
  }
  return svg;
}

export function createCardFeedback(surface: HTMLElement): CardFeedback {
  const box = document.createElement('div');
  box.className = 'card-feedback';
  box.hidden = true;
  const labelRow = document.createElement('div');
  labelRow.className = 'card-feedback-label-row';
  const label = document.createElement('span');
  label.className = 'card-feedback-label';
  label.role = 'status';
  const dots = document.createElement('span');
  dots.className = 'spark-dots';
  dots.setAttribute('aria-hidden', 'true');
  dots.innerHTML = '<i></i><i></i><i></i>';
  dots.hidden = true;
  labelRow.append(label, dots);

  const sublabel = document.createElement('span');
  sublabel.className = 'card-feedback-sublabel';
  sublabel.hidden = true;

  const actions = document.createElement('div');
  actions.className = 'card-feedback-actions';
  const buttons = Array.from({ length: 2 }, () => document.createElement('button'));
  for (const button of buttons) {
    button.type = 'button';
    button.className = 'card-feedback-action';
    button.hidden = true;
    for (const kind of ['pointerdown', 'dblclick']) {
      button.addEventListener(kind, (event) => event.stopPropagation());
    }
    actions.append(button);
  }
  box.append(labelRow, sublabel, actions);
  surface.append(box);
  let logo: SVGSVGElement | undefined;

  return {
    show(state, placement = surface) {
      const active = state?.tone === 'active';
      setActive(surface, active);
      if (active && state?.generatingTheme) {
        surface.dataset.generatingTheme = state.generatingTheme;
      } else {
        delete surface.dataset.generatingTheme;
      }
      box.hidden = !state;
      if (active && !logo) {
        logo = createBrandSparkSvg();
        box.prepend(logo);
      } else if (!active && logo) {
        logo.remove();
        logo = undefined;
      }
      if (!state) return;
      if (box.parentElement !== placement) placement.append(box);
      if (placement === surface) box.setAttribute('data-centered', '');
      else box.removeAttribute('data-centered');
      box.dataset.tone = state.tone ?? 'neutral';
      const cleanLabel = state.label.replace(/(\.\.\.|…)+$/g, '');
      if (label.textContent !== cleanLabel) label.textContent = cleanLabel;
      dots.hidden = !active;
      if (state.sublabel) {
        sublabel.textContent = state.sublabel;
        sublabel.hidden = false;
      } else {
        sublabel.textContent = '';
        sublabel.hidden = true;
      }
      const tooltip = state.detail ? state.label + '\n' + state.detail : state.label;
      if (label.title !== tooltip) label.title = tooltip;
      actions.hidden = !state.action && !state.secondaryAction;
      [state.action, state.secondaryAction].forEach((action, index) => {
        const button = buttons[index];
        button.hidden = !action;
        button.onclick = action
          ? (event) => {
              event.stopPropagation();
              action.run();
            }
          : null;
        if (action && button.textContent !== action.label) button.textContent = action.label;
      });
    },
    dispose() {
      setActive(surface, false);
      delete surface.dataset.generatingTheme;
      box.remove();
    },
  };
}
