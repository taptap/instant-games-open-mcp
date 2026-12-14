/**
 * Unified Multi-Media Card Type Registry (SVG, Image, Stage, Future Video).
 *
 * Keeps media-specific identity, header icons, generating visual styles, LOD hints,
 * and inspector routing completely decoupled from the core infinite canvas engine.
 */

export type CanvasMediaKind = 'svg' | 'image' | 'sandbox' | 'video';

export type CanvasCardTone = 'blue' | 'green' | 'amber' | 'coral' | 'plum' | 'crimson';

export interface CanvasCardTypeDefinition {
  readonly kind: CanvasMediaKind;
  readonly label: string;
  readonly shortLabel: string;
  readonly tone: CanvasCardTone;
  /** Crisp 16x16 rounded-stroke SVG inner markup used beside card titles & backpack pills. */
  readonly iconMarkup: string;
  /** Distinct generating visual style key consumed by CSS (`svg-blueprint`, `image-wash`, `video-film`, `stage-boot`). */
  readonly generatingTheme: 'svg-blueprint' | 'image-wash' | 'video-film' | 'stage-boot';
  readonly generatingLabel: string;
  /** Whether cards of this kind support viewport LOD / lazy decoding. */
  readonly supportsLazyDecode: boolean;
  /** Whether cards of this kind can host 4-side edge connectors. */
  readonly connectable: boolean;
}

const CARD_REGISTRY: Readonly<Record<CanvasMediaKind, CanvasCardTypeDefinition>> = {
  svg: {
    kind: 'svg',
    label: 'SVG 矢量画板',
    shortLabel: 'SVG',
    tone: 'blue',
    iconMarkup:
      '<path d="M3.2 12.2 7.2 3.8l4 8.4"/><path d="M4.8 9.2h4.8"/><circle cx="12.6" cy="4.4" r="1.4"/><path d="M11.6 12.2h2.6"/>',
    generatingTheme: 'svg-blueprint',
    generatingLabel: 'SVG 矢量绘制中',
    supportsLazyDecode: true,
    connectable: true,
  },
  image: {
    kind: 'image',
    label: '图片素材卡',
    shortLabel: 'IMG',
    tone: 'green',
    iconMarkup:
      '<rect x="2.2" y="2.8" width="11.6" height="10.4" rx="2"/><circle cx="5.8" cy="6.2" r="1.15"/><path d="m2.8 11.4 3.2-3.1 2.4 2.2 2-1.8 2.8 2.7"/>',
    generatingTheme: 'image-wash',
    generatingLabel: '图片生成中',
    supportsLazyDecode: true,
    connectable: true,
  },
  sandbox: {
    kind: 'sandbox',
    label: '项目验收台',
    shortLabel: 'STAGE',
    tone: 'plum',
    iconMarkup:
      '<rect x="2" y="2.8" width="12" height="10.4" rx="2"/><path d="m6.8 5.8 3.6 2.2-3.6 2.2Z"/>',
    generatingTheme: 'stage-boot',
    generatingLabel: '验收台载入中',
    supportsLazyDecode: true,
    connectable: true,
  },
  video: {
    kind: 'video',
    label: '视频素材卡',
    shortLabel: 'VID',
    tone: 'amber',
    iconMarkup:
      '<rect x="2" y="3.2" width="12" height="9.6" rx="1.8"/><path d="M5 3.2v9.6M11 3.2v9.6M2.2 6.4H5M11 6.4h2.8M2.2 9.6H5M11 9.6h2.8"/>',
    generatingTheme: 'video-film',
    generatingLabel: '视频渲染中',
    supportsLazyDecode: true,
    connectable: true,
  },
};

export function getCardTypeDefinition(kind: CanvasMediaKind): CanvasCardTypeDefinition {
  return CARD_REGISTRY[kind];
}

export function listCardTypeDefinitions(): readonly CanvasCardTypeDefinition[] {
  return Object.values(CARD_REGISTRY);
}

/**
 * Renders a crisp, uniform 13x13 rounded-stroke type badge SVG element for card headers,
 * backpack cards, and inspector titles.
 */
export function createCardTypeBadge(
  kind: CanvasMediaKind,
  options: { withLabel?: boolean; size?: number } = {}
): HTMLSpanElement {
  const def = CARD_REGISTRY[kind];
  const size = options.size ?? 12;
  const badge = document.createElement('span');
  badge.className = 'card-type-badge';
  badge.dataset.mediaKind = def.kind;
  badge.dataset.tone = def.tone;
  badge.title = def.label;
  badge.setAttribute('aria-label', def.label);

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.65');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = def.iconMarkup;
  badge.append(svg);

  if (options.withLabel) {
    const text = document.createElement('span');
    text.className = 'card-type-badge-text';
    text.textContent = def.shortLabel;
    badge.append(text);
  }
  return badge;
}
