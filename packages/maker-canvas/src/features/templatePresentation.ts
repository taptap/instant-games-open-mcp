export const templateCategories = [
  '全部',
  '道具与种植',
  '角色与动画',
  'UI 设计',
  '3D 模型',
  '音频与配音',
  '我的模板',
] as const;

export function templatePresentation(id: string) {
  const number = Number(id.slice(-3));
  const category = [5, 6, 9].includes(number)
    ? '道具与种植'
    : [7, 10, 15].includes(number)
      ? 'UI 设计'
      : [4, 28, 29].includes(number)
        ? '3D 模型'
        : [31, 32, 33, 34, 35].includes(number)
          ? '音频与配音'
          : '角色与动画';
  const previews: Record<
    number,
    Array<
      { label: string; type?: 'image' | 'animation' } & (
        | { index: number; assetPath?: never }
        | { assetPath: string; index?: never }
      )
    >
  > = {
    4: [{ index: 0, label: '模型结果' }],
    5: [
      { index: 0, label: '游戏风格' },
      { index: 1, label: '道具图集' },
    ],
    6: [{ index: 1, label: '生长五阶段' }],
    7: [
      { index: 0, label: '设计参考' },
      { index: 1, label: '组件结果' },
    ],
    8: [
      { index: 0, label: '角色参考' },
      { index: 1, label: '八种职业' },
    ],
    9: [{ index: 1, label: '三系列 · 五阶段' }],
    10: [
      { index: 1, label: '温暖手绘' },
      { index: 2, label: '暗黑奇幻' },
    ],
    11: [
      { index: 0, label: '角色参考' },
      { index: 1, label: '概念展示' },
    ],
    15: [{ assetPath: 'assets/image/preset-ui-bbox-cover.png', label: '原设计稿 → UI 切图' }],
    16: [
      { type: 'animation', index: 0, label: '欧卡皇室 · 完整入场' },
      { type: 'animation', index: 16, label: '王座 · 弹性入场' },
      { type: 'animation', index: 17, label: '地毯 · 卷展入场' },
      { type: 'animation', index: 18, label: '书桌 · 侧滑回摆' },
      { type: 'animation', index: 1, label: '书柜 · 左右摇摆' },
    ],
    28: [
      { assetPath: 'assets/image/preset-td-cover-layers.png', label: 'Z 轴透明切片分解' },
      { type: 'animation', index: 0, label: '360° 伪 3D 效果' },
    ],
    29: [
      { assetPath: 'assets/image/preset-sd-cover-layers.png', label: '车身切片 + 独立车轮' },
      { type: 'animation', index: 0, label: '横版 2.5D 变道效果' },
    ],
    30: [{ type: 'animation', index: 0, label: '6 层视差 · 浓雾光影' }],
  };
  return { category, previews: previews[number], modelPreview: number === 4 };
}
