import type { SvgArtboardNode, SvgAssetKind } from './model.js';

export const UNIVERSAL_SVG_INVARIANTS = [
  '补全会移动或分离的被遮挡件，隐藏部分也要有闭合轮廓和填充。',
  '独立分组并按文档顺序从后到前绘制远景、主体和前景。',
  '沿 data-pivot 运动的连接端使用圆头或重叠包边，极限角度也不露缝。',
  '核对静止帧与运动、展开或交互极限帧，检查裁切、错层和遮盖。',
  '主体和运动范围留在 viewBox 安全区，UI 分组留距，文字图标互不遮挡。',
] as const;

const KIND_CHECKS: Record<SvgAssetKind, readonly string[]> = {
  general: ['缩到实际使用尺寸检查轮廓辨识度。', '统一线宽、圆角和明暗方向。'],
  character: [
    '先核对整体比例和剪影，再刻画面部焦点。',
    '拆分可动发束、五官与关节，保留稳定的连接位置。',
  ],
  prop: ['用主次体块和简洁高光交代材质与厚度。', '把开合件、连接件和可分离件拆成可读图层。'],
  ui: ['核对默认、悬停、按下及禁用态的对比度。', '统一间距、字重、圆角与图标光学对齐。'],
  scene: ['用远近明度与细节密度引导视线。', '确认主体可读区和可平移景层的边缘余量。'],
  vfx: ['先核对蓄势、爆发和消散的动作节奏。', '限制最亮区域的面积，叠在场景上可读。'],
  icon: ['在实际小尺寸核对轮廓与内孔。', '同一组统一视觉重量、留白与光学中心。'],
};

export function svgQualityChecklist(kind: SvgAssetKind = 'general'): string[] {
  return [...UNIVERSAL_SVG_INVARIANTS, ...KIND_CHECKS[kind]];
}

export function svgCompletionGuidance<T>(node: SvgArtboardNode, render: (timeMs: number) => T) {
  const hints: string[] = [];
  const qaError = node.qa?.issues.find((issue) => issue.level === 'error');
  if (qaError) hints.push(qaError.message);
  if (node.capabilities?.hasAnimation && !node.spec?.timeline?.segments?.length)
    hints.push('为 SVG 动画添加可在右侧「验收」播放的命名时间轴分段。');
  if (
    (node.assetKind === 'character' ||
      node.assetKind === 'prop' ||
      node.layers?.some((layer) => layer.hasPivot || layer.hasSeal)) &&
    node.layers &&
    node.layers.length > 1 &&
    node.capabilities?.controlCount === 0
  )
    hints.push('为可动图层补充右侧「验收」开关或滑块。');
  if (node.layers?.some((layer) => !layer.label))
    hints.push('为关键图层补充可读的 data-label，便于按部件验收。');
  return {
    qualityHints: hints.slice(0, 3),
    verifyAction: render(0),
    verifyHint: '先抽查静止帧，再改用动画极限的 time-ms 或对应控件的 set 值核对裁切、错层和遮盖。',
    deliveryReportHint: '回报画板名称、右侧「验收」中使用的控件或分段，以及实际看到的变化。',
  };
}
