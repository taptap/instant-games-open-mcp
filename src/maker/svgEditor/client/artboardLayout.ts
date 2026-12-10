/**
 * Game UI multi-resolution presets, Safe Area guidelines, Smart Guides snapping,
 * and Responsive Anchor Reflow for merged SVG scenes.
 */

import { formatLayerTransform, parseLayerTransformString } from './layerHelpers.js';

export interface GameResolutionPreset {
  id: string;
  short: string;
  label: string;
  width: number;
  height: number;
  orientation: 'landscape' | 'portrait' | 'square';
}

export const GAME_RESOLUTION_PRESETS: readonly GameResolutionPreset[] = [
  {
    id: '16:9',
    short: '16:9',
    label: '16:9 标准横屏',
    width: 1280,
    height: 720,
    orientation: 'landscape',
  },
  {
    id: '20:9',
    short: '20:9',
    label: '20:9 全面屏',
    width: 1600,
    height: 720,
    orientation: 'landscape',
  },
  {
    id: '4:3',
    short: '4:3',
    label: '4:3 平板/方屏',
    width: 960,
    height: 720,
    orientation: 'landscape',
  },
  {
    id: '9:16',
    short: '9:16',
    label: '9:16 标准竖屏',
    width: 720,
    height: 1280,
    orientation: 'portrait',
  },
  {
    id: '9:20',
    short: '9:20',
    label: '9:20 全面屏竖屏',
    width: 720,
    height: 1600,
    orientation: 'portrait',
  },
  {
    id: '1:1',
    short: '1:1',
    label: '1:1 图标/立绘',
    width: 512,
    height: 512,
    orientation: 'square',
  },
];

export interface Rect2D {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ViewBoxRect {
  minX: number;
  minY: number;
  width: number;
  height: number;
}

export interface GameSafeAreaInfo {
  /** Inner safe rect (clear of notches, punch-holes, status bars, and home indicators). */
  safeRect: Rect2D;
  /** Optional 4:3 core action-safe rect when designing on wide 16:9 / 20:9 screens. */
  core4x3Rect: Rect2D | null;
  /** Rule-of-thirds grid lines in viewBox space. */
  thirds: { x1: number; x2: number; y1: number; y2: number };
  center: { x: number; y: number };
  aspectLabel: string;
}

export function computeGameSafeArea(vb: ViewBoxRect): GameSafeAreaInfo {
  const w = Math.max(1, vb.width);
  const h = Math.max(1, vb.height);
  const r = w / h;

  let padL = 0.04;
  let padR = 0.04;
  let padT = 0.04;
  let padB = 0.05;
  let aspectLabel = '通用安全区';

  if (r >= 2.0) {
    // 20:9 ultra-wide landscape: extra left/right notch & punch-hole margin + bottom gesture bar
    padL = 0.055;
    padR = 0.055;
    padT = 0.045;
    padB = 0.065;
    aspectLabel = '20:9 全面屏安全区';
  } else if (r >= 1.55) {
    // 16:9 landscape
    padL = 0.04;
    padR = 0.04;
    padT = 0.045;
    padB = 0.06;
    aspectLabel = '16:9 横屏安全区';
  } else if (r <= 0.68) {
    // Portrait phone (9:16 / 9:20): top notch/status bar + bottom home indicator
    padL = 0.05;
    padR = 0.05;
    padT = r <= 0.5 ? 0.065 : 0.055;
    padB = 0.055;
    aspectLabel = r <= 0.5 ? '9:20 竖屏安全区' : '9:16 竖屏安全区';
  } else if (r >= 1.2 && r < 1.55) {
    aspectLabel = '4:3 方屏安全区';
  }

  const safeRect: Rect2D = {
    x: vb.minX + w * padL,
    y: vb.minY + h * padT,
    width: Math.max(1, w * (1 - padL - padR)),
    height: Math.max(1, h * (1 - padT - padB)),
  };

  // For wide landscape screens (> 1.45), show a subtle centered 4:3 reference band
  let core4x3Rect: Rect2D | null = null;
  if (r > 1.45) {
    const coreW = h * (4 / 3);
    if (coreW < w - 8) {
      core4x3Rect = {
        x: vb.minX + (w - coreW) / 2,
        y: vb.minY,
        width: coreW,
        height: h,
      };
    }
  }

  return {
    safeRect,
    core4x3Rect,
    thirds: {
      x1: vb.minX + w / 3,
      x2: vb.minX + (w * 2) / 3,
      y1: vb.minY + h / 3,
      y2: vb.minY + (h * 2) / 3,
    },
    center: {
      x: vb.minX + w / 2,
      y: vb.minY + h / 2,
    },
    aspectLabel,
  };
}

const UI_CONTROL_NAME_RE =
  /(btn|button|icon|skill|close|back|tab|nav|play|start|shop|bag|menu|cta|hud|badge|toggle|switch|按钮|图标|技能|返回|关闭|菜单|背包|商店)/i;

export function auditUiLayerLayout(rect: Rect2D, vb: ViewBoxRect, layerLabel = ''): string[] {
  const warnings: string[] = [];
  const isFullBleed = rect.width >= vb.width * 0.82 && rect.height >= vb.height * 0.82;
  if (isFullBleed) return warnings;

  const isUiScreen = Math.max(vb.width, vb.height) >= 480;
  const isLikelyButton =
    UI_CONTROL_NAME_RE.test(layerLabel) ||
    (isUiScreen && rect.width <= vb.width * 0.28 && rect.height <= vb.height * 0.22);

  if (isLikelyButton && isUiScreen) {
    const minTouch = Math.round(Math.min(44, Math.min(vb.width, vb.height) * 0.061));
    if (rect.width < minTouch || rect.height < minTouch) {
      warnings.push(
        `触控热区偏小（${Math.round(rect.width)}×${Math.round(rect.height)}，建议 ≥${minTouch}×${minTouch}）`
      );
    }
  }

  const { safeRect } = computeGameSafeArea(vb);
  const eps = 1.5;
  const outsideSafe =
    rect.x < safeRect.x - eps ||
    rect.y < safeRect.y - eps ||
    rect.x + rect.width > safeRect.x + safeRect.width + eps ||
    rect.y + rect.height > safeRect.y + safeRect.height + eps;
  if (outsideSafe && isUiScreen) {
    warnings.push('贴边或超出安全区（全面屏刘海/底部手势条可能遮挡）');
  }
  return warnings;
}

export interface SmartGuideLine {
  axis: 'x' | 'y';
  pos: number;
  from: number;
  to: number;
  kind: 'center' | 'safe' | 'sibling' | 'guide' | 'edge';
  label: string;
}

export interface SmartSnapCandidate extends Rect2D {
  id: string;
}

export function computeLayerSmartSnap(options: {
  moving: Rect2D;
  vb: ViewBoxRect;
  siblings: readonly SmartSnapCandidate[];
  rulerGuides?: readonly Array<{ axis: 'x' | 'y'; position: number }>[number][];
  threshold: number;
  includeSafeArea?: boolean;
}): { dx: number; dy: number; guides: SmartGuideLine[] } {
  const { moving, vb, siblings, threshold, includeSafeArea = true } = options;
  const rulerGuides = options.rulerGuides ?? [];
  const safe = computeGameSafeArea(vb);

  const movX = [moving.x, moving.x + moving.width / 2, moving.x + moving.width];
  const movY = [moving.y, moving.y + moving.height / 2, moving.y + moving.height];

  interface AxisTarget {
    pos: number;
    from: number;
    to: number;
    kind: SmartGuideLine['kind'];
    label: string;
  }
  const targetsX: AxisTarget[] = [
    { pos: vb.minX, from: vb.minY, to: vb.minY + vb.height, kind: 'edge', label: '画板左边' },
    {
      pos: safe.center.x,
      from: vb.minY,
      to: vb.minY + vb.height,
      kind: 'center',
      label: '水平居中',
    },
    {
      pos: vb.minX + vb.width,
      from: vb.minY,
      to: vb.minY + vb.height,
      kind: 'edge',
      label: '画板右边',
    },
  ];
  const targetsY: AxisTarget[] = [
    { pos: vb.minY, from: vb.minX, to: vb.minX + vb.width, kind: 'edge', label: '画板顶边' },
    {
      pos: safe.center.y,
      from: vb.minX,
      to: vb.minX + vb.width,
      kind: 'center',
      label: '垂直居中',
    },
    {
      pos: vb.minY + vb.height,
      from: vb.minX,
      to: vb.minX + vb.width,
      kind: 'edge',
      label: '画板底边',
    },
  ];

  if (includeSafeArea) {
    const sr = safe.safeRect;
    targetsX.push(
      { pos: sr.x, from: sr.y, to: sr.y + sr.height, kind: 'safe', label: '安全区左' },
      { pos: sr.x + sr.width, from: sr.y, to: sr.y + sr.height, kind: 'safe', label: '安全区右' }
    );
    targetsY.push(
      { pos: sr.y, from: sr.x, to: sr.x + sr.width, kind: 'safe', label: '安全区顶' },
      { pos: sr.y + sr.height, from: sr.x, to: sr.x + sr.width, kind: 'safe', label: '安全区底' }
    );
  }

  for (const g of rulerGuides) {
    if (g.axis === 'x') {
      targetsX.push({
        pos: g.position,
        from: vb.minY,
        to: vb.minY + vb.height,
        kind: 'guide',
        label: '标尺参考线',
      });
    } else {
      targetsY.push({
        pos: g.position,
        from: vb.minX,
        to: vb.minX + vb.width,
        kind: 'guide',
        label: '标尺参考线',
      });
    }
  }

  for (const sib of siblings) {
    const sx = [sib.x, sib.x + sib.width / 2, sib.x + sib.width];
    const sy = [sib.y, sib.y + sib.height / 2, sib.y + sib.height];
    const spanFromY = Math.min(moving.y, sib.y);
    const spanToY = Math.max(moving.y + moving.height, sib.y + sib.height);
    const spanFromX = Math.min(moving.x, sib.x);
    const spanToX = Math.max(moving.x + moving.width, sib.x + sib.width);
    for (const pos of sx) {
      targetsX.push({ pos, from: spanFromY, to: spanToY, kind: 'sibling', label: '对齐图层' });
    }
    for (const pos of sy) {
      targetsY.push({ pos, from: spanFromX, to: spanToX, kind: 'sibling', label: '对齐图层' });
    }
  }

  const pickBest = (movingAnchors: number[], targets: AxisTarget[]) => {
    let bestDist = threshold + 1e-6;
    let bestDelta = 0;
    let bestTarget: AxisTarget | null = null;
    for (const t of targets) {
      for (const a of movingAnchors) {
        const delta = t.pos - a;
        const dist = Math.abs(delta);
        if (dist < bestDist) {
          bestDist = dist;
          bestDelta = delta;
          bestTarget = t;
        }
      }
    }
    return bestTarget ? { delta: bestDelta, target: bestTarget } : null;
  };

  const bestX = pickBest(movX, targetsX);
  const bestY = pickBest(movY, targetsY);
  const guides: SmartGuideLine[] = [];
  if (bestX) {
    guides.push({
      axis: 'x',
      pos: bestX.target.pos,
      from: bestX.target.from,
      to: bestX.target.to,
      kind: bestX.target.kind,
      label: bestX.target.label,
    });
  }
  if (bestY) {
    guides.push({
      axis: 'y',
      pos: bestY.target.pos,
      from: bestY.target.from,
      to: bestY.target.to,
      kind: bestY.target.kind,
      label: bestY.target.label,
    });
  }
  return {
    dx: bestX ? bestX.delta : 0,
    dy: bestY ? bestY.delta : 0,
    guides,
  };
}

export type ResolutionReflowMode = 'center' | 'anchor';

export interface ChildReflowPlan {
  index: number;
  dx: number;
  dy: number;
  scale: number;
  anchorTag: 'cover-bg' | 'left' | 'right' | 'center' | 'top' | 'bottom';
}

/**
 * Compute responsive translation/scale deltas for top-level renderable layers
 * when converting an artboard from `oldVb` to `newW × newH`.
 */
export function computeAnchorReflowPlan(
  boxes: ReadonlyArray<{ index: number; rect: Rect2D }>,
  oldVb: ViewBoxRect,
  newW: number,
  newH: number,
  mode: ResolutionReflowMode
): ChildReflowPlan[] {
  const oldW = Math.max(1, oldVb.width);
  const oldH = Math.max(1, oldVb.height);
  const centerDx = (newW - oldW) / 2 - oldVb.minX;
  const centerDy = (newH - oldH) / 2 - oldVb.minY;

  return boxes.map(({ index, rect }) => {
    if (mode === 'center') {
      return { index, dx: centerDx, dy: centerDy, scale: 1, anchorTag: 'center' };
    }
    const isFullBleed = rect.width >= oldW * 0.82 && rect.height >= oldH * 0.82;
    if (isFullBleed) {
      const coverScale = Math.max(newW / oldW, newH / oldH);
      const oldCx = oldVb.minX + oldW / 2;
      const oldCy = oldVb.minY + oldH / 2;
      const dx = newW / 2 - oldCx * coverScale;
      const dy = newH / 2 - oldCy * coverScale;
      return {
        index,
        dx: Math.round(dx * 100) / 100,
        dy: Math.round(dy * 100) / 100,
        scale: Math.round(coverScale * 1000) / 1000,
        anchorTag: 'cover-bg',
      };
    }

    const relCx = (rect.x + rect.width / 2 - oldVb.minX) / oldW;
    const relCy = (rect.y + rect.height / 2 - oldVb.minY) / oldH;
    const relLeft = (rect.x - oldVb.minX) / oldW;
    const relRight = (rect.x + rect.width - oldVb.minX) / oldW;
    const relTop = (rect.y - oldVb.minY) / oldH;
    const relBottom = (rect.y + rect.height - oldVb.minY) / oldH;

    let dx = centerDx;
    let anchorTag: ChildReflowPlan['anchorTag'] = 'center';
    if (relCx < 0.3 && relLeft < 0.25) {
      // Pin to left screen edge
      dx = -oldVb.minX;
      anchorTag = 'left';
    } else if (relCx > 0.7 && relRight > 0.75) {
      // Pin to right screen edge
      dx = newW - (oldVb.minX + oldW);
      anchorTag = 'right';
    }

    let dy = centerDy;
    if (relCy < 0.28 && relTop < 0.22) {
      dy = -oldVb.minY;
      if (anchorTag === 'center') anchorTag = 'top';
    } else if (relCy > 0.72 && relBottom > 0.78) {
      dy = newH - (oldVb.minY + oldH);
      if (anchorTag === 'center') anchorTag = 'bottom';
    }

    return {
      index,
      dx: Math.round(dx * 100) / 100 || 0,
      dy: Math.round(dy * 100) / 100 || 0,
      scale: 1,
      anchorTag,
    };
  });
}

/**
 * Apply reflow plan directly onto an SVG DOM element's viewBox and top-level renderable children.
 */
export function applyResolutionReflowToSvgElement(
  svgEl: Element,
  children: readonly Element[],
  plan: readonly ChildReflowPlan[],
  newW: number,
  newH: number
): void {
  svgEl.setAttribute('viewBox', `0 0 ${Math.round(newW)} ${Math.round(newH)}`);
  if (svgEl.hasAttribute('width')) svgEl.setAttribute('width', String(Math.round(newW)));
  if (svgEl.hasAttribute('height')) svgEl.setAttribute('height', String(Math.round(newH)));

  for (const item of plan) {
    const el = children[item.index];
    if (!el) continue;
    if (Math.abs(item.dx) < 0.01 && Math.abs(item.dy) < 0.01 && Math.abs(item.scale - 1) < 0.001) {
      continue;
    }
    const existing = el.getAttribute('transform') || '';
    const parsed = parseLayerTransformString(existing);
    if (Math.abs(item.scale - 1) >= 0.001) {
      const next = formatLayerTransform({
        ...parsed,
        tx: Math.round((parsed.tx * item.scale + item.dx) * 100) / 100,
        ty: Math.round((parsed.ty * item.scale + item.dy) * 100) / 100,
        sx: Math.round(parsed.sx * item.scale * 1000) / 1000,
        sy: Math.round(parsed.sy * item.scale * 1000) / 1000,
      });
      if (next) el.setAttribute('transform', next);
    } else {
      const next = formatLayerTransform({
        ...parsed,
        tx: Math.round((parsed.tx + item.dx) * 100) / 100,
        ty: Math.round((parsed.ty + item.dy) * 100) / 100,
      });
      if (next) el.setAttribute('transform', next);
    }
  }
}

export function buildBlankArtboardSvg(width: number, height: number): string {
  const w = Math.max(32, Math.round(width));
  const h = Math.max(32, Math.round(height));
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">`,
    `  <g id="bg-layer">`,
    `    <rect x="0" y="0" width="${w}" height="${h}" fill="#171b24" />`,
    `  </g>`,
    `</svg>`,
  ].join('\n');
}
