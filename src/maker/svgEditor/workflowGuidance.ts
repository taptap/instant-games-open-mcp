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

export function buildArtboardWorkflowHint(
  node: SvgArtboardNode,
  scope?: { canvasId: string; targetDir?: string }
) {
  const command = (
    action: string,
    args: Record<string, unknown>,
    cliAction: string,
    flags: string[],
    requires?: string
  ) => ({
    mcp: {
      tool: 'maker_svg_canvas',
      arguments: {
        action,
        canvas_id: scope?.canvasId ?? 'CANVAS_ID',
        node_id: node.id,
        ...(scope?.targetDir ? { target_dir: scope.targetDir } : {}),
        ...args,
      },
    },
    cli: {
      args: [
        'svg',
        cliAction,
        ...(scope?.targetDir ? ['--target-dir', scope.targetDir] : ['--standalone']),
        '--canvas-id',
        scope?.canvasId ?? 'CANVAS_ID',
        '--node-id',
        node.id,
        ...flags,
        '--json',
      ],
    },
    ...(requires ? { requires } : {}),
  });
  const inspect = command('inspect', { include_geometry: true }, 'inspect', ['--geometry=true']);
  const freeze = command(
    'push',
    { freeze_base: true },
    'update',
    ['--freeze-base=true'],
    '用户确认底稿后执行。'
  );
  const specOnly = command(
    'push',
    { spec: 'SPEC' },
    'update',
    ['--spec', 'SPEC.json'],
    '用保留现有字段的完整 Spec 替换 SPEC，仅编辑 timeline.tracks 或 controls。省略 SVG 内容。'
  );
  const outputs = () => [
    command('bake', { profile: 'web-css' }, 'bake', ['--profile', 'web-css']),
    ...(scope && !scope.targetDir
      ? []
      : [
          command(
            'export_urhox_sprite',
            { asset_dir: 'assets/sprites/ASSET' },
            'export-urhox-sprite',
            ['--to', 'assets/sprites/ASSET'],
            '确认绑定游戏项目与 assets 下目标目录后执行。'
          ),
        ]),
  ];
  const hasTracks = Boolean(node.spec?.timeline?.tracks?.length);
  const exportActions = ['bake(web-css)', 'export_urhox_sprite'];
  if (node.generationPending) {
    return {
      stage: 'reserved',
      summary: '首稿按参考图制作标准 SVG，照 nextAction 填回此占位，验收后再拆分动效。',
      recommendedActions: ['push(generation=complete)'],
      nextCommands: [
        command(
          'push',
          { generation: 'complete', file_path: 'SVG_PATH' },
          'update',
          ['--complete-placeholder', '--file', 'SVG_PATH'],
          '将 SVG_PATH 替换为首稿路径。'
        ),
      ],
    };
  }
  if (node.baseFrozenHash && node.baseFrozenHash !== node.contentHash) {
    return {
      stage: 'drifted',
      summary:
        '源 SVG 相对冻结底稿已有变化。渲染静止帧和极限帧核对后，经用户确认再同步冻结底稿，动效仍用 spec-only 更新。',
      recommendedActions: [
        'inspect(include_geometry=true)',
        'render rest and extreme frames',
        'push(freeze_base=true)',
        ...(hasTracks ? exportActions : []),
      ],
      nextCommands: [
        command(
          'render',
          { time_ms: 0, out_path: 'FRAME.png' },
          'render',
          ['--time-ms', '0', '--out', 'FRAME.png'],
          '换用绝对输出路径，再以极限姿态的 time_ms 重跑。'
        ),
        freeze,
        ...(hasTracks ? outputs() : []),
      ],
    };
  }
  if (node.baseFrozenHash) {
    return {
      stage: 'frozen',
      summary:
        '底稿已冻结。迭代动效只更新 spec.timeline.tracks，局部修图用 patch_layer。Web 用 bake(web-css)，UrhoX 游戏用 export_urhox_sprite。',
      recommendedActions: ['push(spec only)', 'patch_layer', ...exportActions],
      nextCommands: [specOnly, ...outputs()],
    };
  }
  if (hasTracks) {
    return {
      stage: 'animated',
      summary:
        '画板已有声明式轨道。动效增量写入 spec，交付前核对起始和极限帧，Web 和 UrhoX 分别使用对应出口。',
      recommendedActions: ['push(spec only)', ...exportActions],
      nextCommands: [specOnly, ...outputs()],
    };
  }
  const needsPivots =
    (node.layers?.length ?? 0) > 1 &&
    !(node.capabilities?.pivotCount || node.layers?.some(({ hasPivot }) => hasPivot));
  return {
    stage: 'foundation',
    summary: needsPivots
      ? '首稿验收后先检查几何锚点，给需要旋转或缩放的图层设置枢轴。冻结底稿后用 spec.timeline.tracks 添加动效。'
      : '首稿验收后冻结底稿。新动效通过 spec.timeline.tracks 添加，局部修图用 patch_layer。',
    recommendedActions: [
      'inspect(include_geometry=true)',
      ...(needsPivots ? ['set_pivots'] : []),
      'push(freeze_base=true)',
      'push(spec only)',
    ],
    nextCommands: [
      inspect,
      ...(needsPivots
        ? [
            command(
              'set_pivots',
              { edits: 'PIVOT_EDITS' },
              'set-pivots',
              ['--edits', 'EDITS.json'],
              '按 inspect 的坐标填写 [{ layerId, space, point }]。'
            ),
          ]
        : []),
      freeze,
      specOnly,
    ],
  };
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
