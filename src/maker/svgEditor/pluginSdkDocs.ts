import {
  assetFoundationGuide,
  canvasHandbook,
  characterRigStudio,
  iframeStageAuthoringSteps,
  pluginSdk,
  propWeaponStudio,
  sceneEnvironmentStudio,
  stageCompositionGuide,
  uiInterfaceStudio,
} from './guideDocsContent.js';

export type CanvasGuideCategory = 'tech' | 'production' | 'integration';

export interface CanvasGuideCategoryMeta {
  id: CanvasGuideCategory;
  label: string;
}

export const CANVAS_GUIDE_CATEGORIES: readonly CanvasGuideCategoryMeta[] = [
  { id: 'tech', label: '技术规范' },
  { id: 'production', label: '资产制作' },
  { id: 'integration', label: '合成与联调' },
] as const;

const CATEGORY_LABEL_MAP: Record<CanvasGuideCategory, string> = {
  tech: '技术规范',
  production: '资产制作',
  integration: '合成与联调',
};

export function isCanvasGuideCategory(value: string): value is CanvasGuideCategory {
  return value === 'tech' || value === 'production' || value === 'integration';
}

export interface CanvasGuideDoc {
  id: string;
  fileName: string;
  category: CanvasGuideCategory;
  categoryLabel: string;
  label: string;
  description: string;
  content: string;
}

export interface CanvasGuideSummary {
  id: string;
  fileName: string;
  category: CanvasGuideCategory;
  categoryLabel: string;
  label: string;
  description: string;
}

export const SVG_CHARACTER_RIG_STUDIO_GUIDE_ID = 'svg-character-rig-studio';

function defineGuide(doc: Omit<CanvasGuideDoc, 'categoryLabel'>): CanvasGuideDoc {
  return {
    ...doc,
    categoryLabel: CATEGORY_LABEL_MAP[doc.category],
  };
}

export function getCanvasGuideDocs(): CanvasGuideDoc[] {
  return [
    defineGuide({
      id: 'canvas-handbook',
      fileName: 'maker-svg-canvas-ai-handbook.md',
      category: 'tech',
      label: '基座工作流与 CLI',
      description: 'Maker SVG Canvas 的 CLI/MCP 闭环、纯矢量约束、控件 Spec、校验渲染与交付规范。',
      content: canvasHandbook,
    }),
    defineGuide({
      id: 'iframe-plugin-sdk',
      fileName: 'maker-svg-canvas-plugin-sdk.md',
      category: 'tech',
      label: 'iframe 验收台协议',
      description: '开工前的验收台制作提示词、画布绑定、插件打包与运行协议。',
      content: pluginSdk,
    }),
    defineGuide({
      id: 'svg-asset-foundation',
      fileName: 'svg-asset-foundation.md',
      category: 'production',
      label: '通用 SVG 资产规范',
      description:
        '适用于角色/道具/武器/场景/UI 的通用高质量母规范与提示词骨架：范本对齐、分层枢轴、V2 动效与零警实图验收。',
      content: assetFoundationGuide,
    }),
    defineGuide({
      id: SVG_CHARACTER_RIG_STUDIO_GUIDE_ID,
      fileName: 'svg-character-rig-studio.md',
      category: 'production',
      label: '角色与骨骼绑定',
      description:
        '2D 分层角色 8 阶段制作、实测头身比、3/4 脸与仿射眨眼 7 表情、分层服装、次级弹簧与步态。',
      content: characterRigStudio,
    }),
    defineGuide({
      id: 'svg-prop-weapon-studio',
      fileName: 'svg-prop-weapon-studio.md',
      category: 'production',
      label: '道具与武器制作',
      description:
        '单件道具、可交互机关与多形态武器的结构拆层、材质层次、运动枢轴、状态切换与特效分层。',
      content: propWeaponStudio,
    }),
    defineGuide({
      id: 'svg-scene-environment-studio',
      fileName: 'svg-scene-environment-studio.md',
      category: 'production',
      label: '场景与分层背景',
      description:
        '2D 分层场景、视差背景与氛围动效的空间纵深划分、构图留白、循环动效与 60 FPS 性能规范。',
      content: sceneEnvironmentStudio,
    }),
    defineGuide({
      id: 'svg-ui-interface-studio',
      fileName: 'svg-ui-interface-studio.md',
      category: 'production',
      label: 'UI 控件与图标界面',
      description:
        '纯矢量游戏 UI、HUD、按钮、面板、Logo 与图标的栅格规范、交互状态、可读性与微动效。',
      content: uiInterfaceStudio,
    }),
    defineGuide({
      id: 'svg-stage-composition-guide',
      fileName: 'svg-stage-composition-guide.md',
      category: 'integration',
      label: '多资产舞台合成与动效',
      description:
        '将背景、角色、道具与 UI 组合成完整交互舞台的合成层级、节奏编排、原动效保留与性能门禁。',
      content: stageCompositionGuide,
    }),
  ];
}

export function getCanvasGuideDocById(id: string): CanvasGuideDoc | undefined {
  return getCanvasGuideDocs().find((doc) => doc.id === id);
}

export function getCanvasGuideDocsByCategory(category: CanvasGuideCategory): CanvasGuideDoc[] {
  return getCanvasGuideDocs().filter((doc) => doc.category === category);
}

export function getCanvasGuideSummaries(): CanvasGuideSummary[] {
  return getCanvasGuideDocs().map(
    ({ id, fileName, category, categoryLabel, label, description }) => ({
      id,
      fileName,
      category,
      categoryLabel,
      label,
      description,
    })
  );
}

export function getAiPluginStarterPrompt(
  options: {
    kind?: 'character' | 'weapon' | 'scene' | 'ui' | 'stage' | 'writeback';
    canvasId?: string;
    stageId?: string;
    nodeId?: string;
  } = {}
): string {
  const canvasId = options.canvasId || '<canvasId>';
  const stageId = options.stageId || '<stageId>';
  const context = `目标画布：${canvasId}；目标舞台：${stageId}。`;
  const constraints =
    '遵循 maker-svg-canvas-v1。iframe 无外网依赖，禁止访问父 DOM；' +
    '校验消息来源和舞台 ID。lifecycle.active 表示可见性，spec.autoPlay 仅决定初始播放状态。' +
    '提交画板锚点或元数据回写时，从用于计算改动的 maker:svg-response 携带 expectedMutationRevision 和可选 expectedContentHash。';
  if (options.kind === 'writeback') {
    return [
      context,
      '读取宿主最终持久化的 spec.pluginState 与 spec.boundNodeIds；列出游戏目标配置、字段映射、单位与默认值。',
      '只把已确认的值写回游戏配置，不把预览值写进 SVG。运行项目现有验证并说明验证边界。',
    ].join('\n');
  }
  const kind = options.kind ?? 'character';
  const defaultNodeByKind: Record<Exclude<typeof kind, 'writeback'>, string> = {
    character: '<actorNodeId>',
    weapon: '<weaponNodeId>',
    scene: '<sceneNodeId>',
    ui: '<uiNodeId>',
    stage: '<boundNodeIds>',
  };
  const nodeId = options.nodeId || defaultNodeByKind[kind];
  const taskLineByKind: Record<Exclude<typeof kind, 'writeback'>, string> = {
    character: `从角色画板 ${nodeId} 请求真实 SVG，读取 g[id] 和 data-pivot，实现角色阅览、待机与翻滚的预备/发力/收势。`,
    weapon: `从武器画板 ${nodeId} 请求真实 SVG，读取 g[id] 和 data-pivot，实现变形、蓄力、攻击、剑气与残影。`,
    scene: `从场景画板 ${nodeId} 请求真实 SVG，按远/中/近景图层实现视差与轻滤镜循环氛围动效，保证前台 60 FPS。`,
    ui: `从 UI 画板 ${nodeId} 请求真实 SVG，联调 default/hover/pressed/disabled 交互态与微动效反馈。`,
    stage: `按 boundNodeIds（${nodeId}）请求画布中真实 SVG，保留各资产原有部件级动画并编排入场/待机/交互/离场与重播。`,
  };
  return [
    '仅在用户指定 iframe，或能指出原生画板与 svg compose 无法满足的连续外部输入、实时求解、独立跨资产状态时使用此模板。显隐、预设、发丝轻摆、眼球位置、眨眼和短片段请提交同一 SVG 画板的 SvgAssetSpec，在右侧「验收」使用各控件，不创建 HTML。',
    context,
    ...iframeStageAuthoringSteps,
    taskLineByKind[kind],
    constraints,
    '交付 manifest 和 files/index.html。用 maker:save-spec 写回 pluginState，验证宿主回读、静止封面、跨画布粘贴和分享包导入。',
  ].join('\n');
}
