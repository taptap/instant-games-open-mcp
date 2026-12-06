import type {
  SvgArtboardNode,
  SvgPendingReviewAnnotation,
  SvgQaIssue,
  SvgStampItem,
  SvgStampReview,
} from '../model.js';
import type { SvgTimelineTrack } from '../tracksContract.js';

export const UNIVERSAL_SVG_INTEGRITY_RULES: readonly string[] = [
  '被遮挡件完整绘制：任何会被移动、旋转、打开或分离的部件（四肢、鞋、武器、发射物、箱内物、展开面板），被遮挡区也必须画出完整闭合轮廓与填充，禁止只画静态露出的半截。',
  '按前后景显式分层：SVG 按文档顺序从后到前绘制，将远端/背景 → 主体 → 前景独立分组，避免一动就前后穿插错层。',
  '关节与旋转端留足重叠余量：围绕 data-pivot 旋转或平移的相邻部件，连接处做圆头或重叠包边，运动到极限角度不露白缝、不脱节。',
  '极限状态与交互态双帧核对：交付前核对静止态 + 极限运动/展开/交互态（可用 render --time-ms / --set），确认无裁切、无错层、按钮与图标不互相压盖。',
  '安全边界与布局防碰撞：主体及运动极限留在 viewBox 安全区内不被截断；UI 元素保持独立分组与清晰间距。',
];

export interface TimelinePreviewContext {
  timeMs?: number;
  segmentId?: string;
  segmentLabel?: string;
  basePreviewMode?: boolean;
}

export interface ReviewPromptInput {
  canvasId?: string;
  canvasTitle?: string;
  projectKey?: string;
  node: SvgArtboardNode;
  stamp: SvgStampItem;
  review: SvgStampReview;
  annotations?: SvgPendingReviewAnnotation[];
  preview?: TimelinePreviewContext;
}

export interface BatchReviewPromptInput {
  canvasId?: string;
  canvasTitle?: string;
  projectKey?: string;
  entries: Array<{
    node: SvgArtboardNode;
    stamp: SvgStampItem;
    review: SvgStampReview;
    annotations?: SvgPendingReviewAnnotation[];
  }>;
}

export interface HumanQaIssueSummary {
  title: string;
  why: string;
  outcome: string;
}

export interface QaRepairPromptInput {
  canvasId?: string;
  canvasTitle?: string;
  projectKey?: string;
  node: SvgArtboardNode;
  issues: SvgQaIssue[];
  preview?: TimelinePreviewContext;
}

function formatPreviewContextLine(preview?: TimelinePreviewContext): string | null {
  if (!preview) return null;
  if (preview.basePreviewMode) return '- **当前预览态**：静态底稿模式（未叠加轨道姿态）';
  if (typeof preview.timeMs !== 'number' || !Number.isFinite(preview.timeMs)) return null;
  const ms = Math.round(preview.timeMs);
  if (preview.segmentId) {
    const segText = preview.segmentLabel
      ? `${preview.segmentLabel}（\`${preview.segmentId}\`）`
      : `\`${preview.segmentId}\``;
    return `- **当前预览时刻**：片段 ${segText} @ \`${ms}ms\`（建议用 \`render --time-ms ${ms}\` 与底姿做双帧对照）`;
  }
  return `- **当前预览时刻**：\`${ms}ms\`（建议用 \`render --time-ms ${ms}\` 与底姿做双帧对照）`;
}

const MAX_EXPLICIT_CONTROLS = 48;

const KIND_TEXT: Record<string, string> = {
  static: '静态矢量画板',
  layered: '分层矢量画板',
  interactive: '交互/可验收画板',
  assembly: '多部件组合画板',
};

const SPEC_ORIGIN_TEXT: Record<string, string> = {
  explicit: '显式 spec',
  inline: '内联 <metadata id="maker-spec">',
  auto: '内置预设 / 自动推断',
  none: '无（尚未声明控件/时间轴）',
};

function collectUnreachableHiddenLayerIds(node: SvgArtboardNode): string[] {
  const layers = node.layers ?? [];
  const hidden = layers.filter((layer) => layer.initialHidden).map((layer) => layer.id);
  if (!hidden.length) return [];

  const origin = node.capabilities?.specOrigin;
  const deliberate = origin === 'explicit' || origin === 'inline';
  const controlled = new Set<string>();
  const record = (id: string) => {
    controlled.add(id);
    if (id.includes('::')) {
      const leaf = id.slice(id.lastIndexOf('::') + 2);
      if (leaf) controlled.add(leaf);
    }
  };
  if (node.spec) {
    for (const control of node.spec.controls ?? []) {
      const isGenericFallbackToggle = !deliberate && control.group === '隐藏层快切';
      if (isGenericFallbackToggle) continue;
      if (control.type === 'select') {
        for (const opt of control.options) {
          for (const id of opt.showIds ?? []) record(id);
        }
      } else {
        for (const binding of control.bindings ?? []) {
          if (binding.kind === 'visibility') {
            for (const id of binding.targetIds) record(id);
          } else if (binding.kind === 'affine-clip' && binding.crossfadeTargetGroup) {
            record(binding.crossfadeTargetGroup);
          }
        }
      }
    }
  }
  return hidden.filter((id) => !controlled.has(id));
}

function summarizeHiddenPrefixGroups(ids: string[]): string {
  const groups = new Map<string, string[]>();
  for (const id of ids) {
    const dash = id.indexOf('-');
    const prefix = dash > 0 ? id.slice(0, dash) : '其他';
    const list = groups.get(prefix);
    if (list) list.push(id);
    else groups.set(prefix, [id]);
  }
  const hints: string[] = [];
  for (const [prefix, list] of groups.entries()) {
    if (list.length >= 2 && prefix !== '其他') {
      hints.push(`\`${prefix}-*\`（${list.join('、')}）→ 建议合并为一个 \`select\` 切换控件`);
    }
  }
  if (!hints.length) {
    return '按语义归类：互斥状态用 `select`（如表情/口型/姿势），可叠加特效用 `toggle`（如光效/配件）。';
  }
  return `可参考按前缀归类：${hints.join('；')}；其余可独立叠显的图层用 \`toggle\` 开关控制。`;
}

export function describeQaIssueForHuman(
  issue: SvgQaIssue,
  node?: SvgArtboardNode
): HumanQaIssueSummary {
  switch (issue.code) {
    case 'UNREACHABLE_HIDDEN_LAYER': {
      const unreachable = node ? collectUnreachableHiddenLayerIds(node) : [];
      if (node && unreachable.length === 0) {
        return {
          title: '隐藏图层由自动预设接管（未显式声明）',
          why: '这些隐藏图层当前已被现有表情/预设控件覆盖，可以直接点下面控件切换；若需固定自定义交互再补显式 spec。',
          outcome: '补充精简的显式或内联 spec（控件数不超过 48）后，提示会消除且保留原切换效果。',
        };
      }
      const prefix = unreachable.length > 0 ? `${unreachable.length} 个` : '部分';
      return {
        title: '隐藏图层缺少切换控件',
        why: `画板里有 ${prefix} 初始隐藏图层尚未被显式或预设控件覆盖，验收面板里可能切不出来。`,
        outcome: '补齐对应 `select` / `toggle` 控件后，验收面板可直接切换这些隐藏图层。',
      };
    }
    case 'ANIMATED_SVG_NO_TIMELINE':
      return {
        title: '未声明原生命名时间轴分段',
        why: '检测到 SVG 动画但未配 timeline.segments；若画板已有自定义播放控件可先直接切换播放，仅需原生分段跳转时再补充。',
        outcome:
          '补齐毫秒制 timeline.segments 后，验收面板会显示命名分段播放条，并确保不与已有自定义播放控件冲突。',
      };
    case 'UNSAFE_MARKUP':
      return {
        title: '脚本或外部嵌入内容已被安全拦截',
        why: '画布预览会自动剥离 <script>、on* 事件和 <foreignObject>，依赖 JS 驱动的动画或交互会失效。',
        outcome:
          '改用纯 CSS @keyframes / SMIL 动画和声明式 spec 后，动效与交互都会在画布稳定生效。',
      };
    case 'MAIN_THREAD_CSS_ANIMATION':
      return {
        title: 'CSS 含 :has() 或 @property（兼容性提醒）',
        why: '检测到 :has() 或 @property 语法（仅静态扫描，不代表一定卡顿）；请先在画布实测流畅度，有卡顿或兼容问题再优化。',
        outcome:
          '实测确认无卡顿可保留原效果；若需减负，可逐步迁移为声明式控件或 transform/opacity 动画。',
      };
    case 'HEAVY_SVG_EFFECT':
      return {
        title: '动画叠加了重滤镜或过多遮罩',
        why: '动画 SVG 中包含高斯模糊、复杂滤镜或超过 6 个遮罩，缩放与连续播放时渲染开销偏高。',
        outcome: '精简模糊/滤镜/遮罩数量后，画布播放和缩放会更轻快。',
      };
    case 'SUSPECTED_AUTO_TRACE':
      return {
        title: '路径过于琐碎，疑似自动描摹',
        why: '单条路径过长或碎路径过多，后续很难按部位拆层、绑关节和做骨骼动画。',
        outcome: '按语义部件精简重绘后，图层树清晰、体积更小，可直接做分层与骨骼控制。',
      };
    case 'DISLOCATED_PIVOT':
      return {
        title: '关节枢轴坐标偏离部件位置',
        why: 'data-pivot 不在对应部件几何范围内，旋转或摆动预览时部件会脱节甩飞。',
        outcome: '把枢轴校回关节连接点后，摆动/旋转预览会贴合关节自然转动。',
      };
    case 'INVALID_PIVOT':
      return {
        title: '关节枢轴 data-pivot 格式无效',
        why: 'data-pivot 需要是两个数字（x y），格式写错会导致该关节无法被识别和驱动。',
        outcome: '修正为合法的 "x y" 坐标后，该图层可正常参与关节旋转预览。',
      };
    case 'INVALID_SEAL':
      return {
        title: '裁剪联动 data-seal 格式无效',
        why: 'data-seal 坐标格式不对，会导致眨眼或遮罩联动动画不生效。',
        outcome: '修正为合法坐标后，眼睑/遮罩联动控件可正常驱动。',
      };
    case 'DOUBLE_DASH_ID':
      return {
        title: '图层 ID 包含保留字符 "--"',
        why: '"--" 是编辑器内部用于切分组和子部件的保留分隔符，会导致图层显隐与控件串乱。',
        outcome: '改为单横杠 "-" 或下划线后，图层树与控件绑定恢复准确。',
      };
    case 'EMBEDDED_RASTER':
      return {
        title: '混入了位图图片，不符合纯矢量规范',
        why: 'SVG 里嵌入了 <image> 位图，无法分部件编辑调色，放大易糊且通不过纯矢量验收。',
        outcome: '改为纯矢量 <path>/<g> 绘制并移除 <image> 后，纯矢量验收通过且完全可编辑。',
      };
    case 'MISSING_VIEWBOX':
      return {
        title: '根 <svg> 缺少 viewBox',
        why: '缺少 viewBox 会导致不同缩放比例或导出到引擎时尺寸、裁切位置不一致。',
        outcome: '补齐 viewBox="0 0 W H" 后，画布显示与导出比例完全稳定。',
      };
    default:
      return {
        title: '检测到资产规范问题',
        why: issue.message,
        outcome: '按提示核对并修复后，验收面板中的提示会自动消除。',
      };
  }
}

function buildIssueFixBlock(issue: SvgQaIssue, node: SvgArtboardNode, index: number): string {
  const human = describeQaIssueForHuman(issue, node);
  const lines: string[] = [
    `### ${index + 1}. ${human.title}（\`${issue.code}\` · ${issue.level === 'error' ? '错误' : '提示'}）`,
    `- **系统检测原文**：${issue.message}`,
    `- **原因与影响**：${human.why}`,
  ];

  switch (issue.code) {
    case 'UNREACHABLE_HIDDEN_LAYER': {
      const missingIds = collectUnreachableHiddenLayerIds(node);
      if (missingIds.length) {
        lines.push(
          `- **未覆盖的初始隐藏图层（共 ${missingIds.length} 个）**：${missingIds.map((id) => `\`${id}\``).join('、')}`
        );
        lines.push(`- **分组建议**：${summarizeHiddenPrefixGroups(missingIds)}`);
      } else {
        lines.push(
          '- **核对提示**：这些隐藏层可能已由当前内置表情/眨眼预设覆盖；请先用 `inspect` 查看现有 `spec.controls`，避免把互斥的表情、闭眼和口型拆成互相冲突的独立开关。'
        );
      }
      lines.push(
        `- **具体怎么修**：不要删除有用的表情/状态图层；如需显式声明，请通过 \`spec.controls\`（或内联 \`<metadata id="maker-spec">\`）覆盖目标图层，且显式 \`spec.controls\` 总数不得超过 **${MAX_EXPLICIT_CONTROLS}** 个（不要把几十个自动关节滑块原样全塞进显式控件）：`,
        '  - 互斥切换用 `{ id, label, group, type: "select", defaultValue, options: [{ value, label, showIds: [...] }] }`；',
        '  - 独立叠显用 `{ id, label, group, type: "toggle", defaultValue: false, bindings: [{ kind: "visibility", targetIds: ["图层id"] }] }`。'
      );
      break;
    }
    case 'ANIMATED_SVG_NO_TIMELINE':
      lines.push(
        '- **具体怎么修**：先用 `inspect` 检查当前画板是否已有自定义播放控件（如“播放控制 / 播放模式”）；如果只是未切到播放态，先验证现有控件是否正常。',
        '- 确实需要原生命名分段验收时，再在 `spec.timeline` 中按**毫秒制**声明（注意：必须是 `durationMs` / `startMs` / `endMs`，不是秒制 `duration/start/end`）：',
        '  - 示例：`timeline: { durationMs: 4000, fps: 60, defaultSegmentId: "idle", segments: [{ id: "idle", label: "待机", startMs: 0, endMs: 4000, loop: true }] }`；',
        '  - 如需动作连播，可在非循环段加 `nextSegmentId`；同时核对新时间轴与原有自定义播放模式不争抢同一批动画状态。'
      );
      break;
    case 'UNSAFE_MARKUP':
      lines.push(
        '- **具体怎么修**：移除 `<script>`、`on*` 事件属性、`<foreignObject>` 和 `javascript:` 链接；',
        '  - 若原本用 JS 做动画，请改写为纯 CSS `@keyframes`（优先动 `transform` / `opacity`）或 SVG SMIL 动画，按需补齐毫秒制 `spec.timeline.segments`；',
        '  - 若原本用 JS 做交互切换，请改写为声明式 `spec.controls`。'
      );
      break;
    case 'MAIN_THREAD_CSS_ANIMATION':
      lines.push(
        '- **具体怎么修**：先在画布实测播放是否流畅，不要为了消警告盲目删掉依赖 `:has()` 的有效状态切换。',
        '- 如实测确实掉帧或有跨端兼容需求，再逐步把对应状态切换迁到声明式 `spec.controls` / 原生时间轴，并将动画改用 `transform` / `opacity`。'
      );
      break;
    case 'HEAVY_SVG_EFFECT':
      lines.push(
        '- **具体怎么修**：先评估实际播放帧率；如确有开销问题，精简动画 SVG 里的 `<feGaussianBlur>`、超过 3 个原语的复杂 `<filter>` 或超过 6 个 `<mask>`，改用轻量渐变或简洁矢量层。'
      );
      break;
    case 'SUSPECTED_AUTO_TRACE':
      lines.push(
        '- **具体怎么修**：不要直接贴位图自动描摹的碎路径；请按语义部件（如头、身、四肢、配件、表情）用干净的 `<g id="...">` 与精简贝塞尔 `<path>` 重新分层绘制。'
      );
      break;
    case 'DISLOCATED_PIVOT':
      lines.push(
        `- **具体怎么修**：检查图层 \`${issue.targetId || '(见原文)'}\` 的 \`data-pivot="x y"\`，把坐标修正到该部件真实的关节连接中心（可参考系统建议的中心坐标，再微调到实际旋转轴点）。`
      );
      break;
    case 'INVALID_PIVOT':
      lines.push(
        `- **具体怎么修**：修正图层 \`${issue.targetId || '(见原文)'}\` 的 \`data-pivot\` 属性，改为两个有限数字（例如 \`data-pivot="128 96"\`）。`
      );
      break;
    case 'INVALID_SEAL':
      lines.push(
        `- **具体怎么修**：修正图层 \`${issue.targetId || '(见原文)'}\` 的 \`data-seal\` 属性，改为合法的数值坐标序列（例如 \`data-seal="x1 y1 x2 y2 ..."\`）。`
      );
      break;
    case 'DOUBLE_DASH_ID':
      lines.push(
        `- **具体怎么修**：将节点 ID \`${issue.targetId || '(见原文)'}\` 中的保留分隔符 \`--\` 改为单横杠 \`-\` 或下划线 \`_\`，并同步更新 \`<style>\`、\`url(#...)\`、\`href\` 和 \`spec.controls\` 里对它的引用。`
      );
      break;
    case 'EMBEDDED_RASTER':
      lines.push(
        '- **具体怎么修**：删除 SVG 中的 `<image>` 位图元素，改用纯矢量 `<path>` / `<circle>` / `<ellipse>` / `<g>` 分层重绘对应视觉内容。'
      );
      break;
    case 'MISSING_VIEWBOX':
      lines.push(
        '- **具体怎么修**：在根 `<svg>` 标签上显式声明 `viewBox="0 0 <宽> <高>"`（与画板实际坐标系一致），避免跨端缩放裁切错位。'
      );
      break;
    default:
      lines.push(
        '- **具体怎么修**：先用 `inspect` 读取该画板的完整 SVG 与 `spec`，针对上述检测信息核对后最小化修复并写回原画板。'
      );
      break;
  }

  lines.push(`- **预期结果**：${human.outcome}`);
  return lines.join('\n');
}

export function buildQaRepairPrompt(input: QaRepairPromptInput): string {
  const { canvasId, canvasTitle, projectKey, node, issues, preview } = input;
  const previewLine = formatPreviewContextLine(preview);
  const caps = node.capabilities;
  const viewBox = node.viewBox
    ? `${node.viewBox.minX} ${node.viewBox.minY} ${node.viewBox.width} ${node.viewBox.height}`
    : `${node.width}×${node.height}`;
  const kindLabel = KIND_TEXT[caps?.kind ?? ''] || caps?.kind || '未知';
  const specOriginLabel = SPEC_ORIGIN_TEXT[caps?.specOrigin ?? 'none'] || caps?.specOrigin || '无';
  const segmentCount = node.spec?.timeline?.segments?.length ?? 0;
  const controlCount = caps?.controlCount ?? node.spec?.controls?.length ?? 0;
  const hasAnim = Boolean(caps?.hasAnimation);
  const animSummary = hasAnim
    ? segmentCount > 0
      ? `检测到动画（${caps?.animationCount ?? 1} 处），已声明 ${segmentCount} 个原生命名分段`
      : `检测到动画（${caps?.animationCount ?? 1} 处），未声明原生命名分段 \`timeline.segments\`（前端仍支持无分段播放条或画板既有自定义播放控件，按需决定是否补原生分段）`
    : '未检测到内置 CSS/SMIL 动画（如期望带动画，请检查是否误用了会被安全剥离的 `<script>`，或尚未写入 `@keyframes`/SMIL 动效）';

  const targetDirArg = projectKey ? `, target_dir: "<当前项目根目录（项目画布必填）>"` : '';
  const scopeNote = projectKey
    ? `项目画布（project: \`${projectKey}\`，调用 \`maker_svg_canvas\` 时需传对应的 \`target_dir\` 项目根目录）`
    : '独立画布（调用 `maker_svg_canvas` 时省略 `target_dir`）';

  const headerLines = [
    issues.length > 0
      ? `请帮我核对并按需修复 Maker SVG 编辑器中画板「${node.title}」的 ${issues.length} 项体检提示，直接更新原画板（不要另建新画板）。`
      : `请帮我检查并完善 Maker SVG 编辑器中的画板「${node.title}」（直接更新原画板，不要另建新画板）。`,
    '',
    '## 一、画板定位与当前体检快照',
    `- **存储作用域**：${scopeNote}`,
    `- **画布**：${canvasTitle || '当前画布'}${canvasId ? `（\`canvas_id\`: \`${canvasId}\`）` : ''}`,
    `- **画板**：${node.title}（\`node_id\`: \`${node.id}\`）`,
    `- **资产类型**：${kindLabel} · \`viewBox\`: \`${viewBox}\``,
    `- **结构概况**：${node.layers?.length ?? 0} 个识别图层 · ${caps?.hiddenLayerCount ?? 0} 个初始隐藏图层 · ${caps?.pivotCount ?? 0} 个枢轴 · ${controlCount} 个当前有效控件`,
    `- **规格来源**：${specOriginLabel}`,
    `- **动画状态**：${animSummary}`,
    ...(previewLine ? [previewLine] : []),
    '',
    '## 二、动手前请先用正确参数读取源码与完整契约',
    `1. 调用 MCP 工具 \`maker_svg_canvas\`（**参数名一律使用 snake_case**）：`,
    `   - 读取源码与有效 \`spec\`：\`{ action: "inspect", canvas_id: "${canvasId || '<画布ID>'}", node_id: "${node.id}", include_svg: true${targetDirArg} }\``,
    '   - 核对动作与基础契约：`{ action: "capabilities" }`',
    `2. 如需完整 \`spec\` JSON Schema（注意：显式 \`spec.controls\` 上限 **${MAX_EXPLICIT_CONTROLS}** 个，\`timeline\` 使用毫秒制 \`durationMs / startMs / endMs\`），请运行 \`taptap-maker svg capabilities --json\`、\`taptap-maker svg guides --json\`（按品类查阅通用/道具/场景/UI/合成规范，角色骨骼见 \`taptap-maker svg guides --id svg-character-rig-studio --json\`）或阅读 \`docs/MAKER_SVG_EDITOR.md\`。`,
    '3. 显隐、预设、头发轻摆、眼球位置、眨眼和短片段优先用同一画板的 `SvgAssetSpec` 与右侧「验收」。多个部件能声明式联动时用 `svg compose`。仅在用户明确要求或确认原生/组合缺少连续外部输入、实时求解或独立跨资产状态时做 iframe，并先说明缺口。',
    '',
  ];

  if (issues.length > 0) {
    headerLines.push('## 三、待核对/修复问题与预期结果');
    issues.forEach((issue, index) => {
      headerLines.push(buildIssueFixBlock(issue, node, index), '');
    });
  } else {
    headerLines.push(
      '## 三、重点排查方向（当前无自动告警）',
      '- 如用户反馈“动画没在动”：先确认是否需要切画板自带的播放控件或开启画布顶栏「全局动效」；再检查 SVG 是否误用了会被剥离的 `<script>` 动效，或按需补充毫秒制 `spec.timeline.segments`。',
      '- 如用户反馈“图层切不出来”：检查初始隐藏图层是否已绑定到 `spec.controls` 中的 `select` / `toggle`（显式控件上限 48）。',
      ''
    );
  }

  const frozenNote = node.baseFrozenHash
    ? `- **底稿已冻结（\`baseFrozenHash\`: \`${node.baseFrozenHash}\`）**：服务端已启用 \`409 BASE_FROZEN\` 保护。迭代动效请**仅更新 \`spec.timeline.tracks\`**（不传 \`content\`）；局部微调图层请用 \`patch_layer\` / \`set_pivots\` / \`reparent_layer\`；严禁未经用户确认盲传 \`allow_frozen_base_overwrite\` 重写整份 SVG。`
    : '- **V2 优先路径**：动画迭代请优先走 `inspect(include_geometry=true)` + `set_pivots` + `spec.timeline.tracks`（5 类 11 属性）；局部微调优先用 `patch_layer`，导出 UrhoX 游戏动画走 `export_urhox_sprite`，Web 独立预览走 `bake(profile="web-css")`。';

  headerLines.push(
    '## 四、修改后的交付与自检要求（V2 皮骨分离规范）',
    frozenNote,
    `1. 仅更新轨道/控件 \`spec\` 时直接同板保存；局部图层微创用 \`patch_layer\` / \`set_pivots\` / \`reparent_layer\`；仅在未冻结且确需替换 SVG 正文时，先调用 \`{ action: "push", canvas_id: "${canvasId || '<画布ID>'}", node_id: "${node.id}", repair: "begin", base_content_hash: "<inspect 返回的 node.contentHash>", summary: "<要修的内容>"${targetDirArg} }\`。`,
    `2. 写回后调用 \`{ action: "inspect", canvas_id: "${canvasId || '<画布ID>'}", node_id: "${node.id}", include_geometry: true${targetDirArg} }\` 核对 \`qa.issues\` 与几何枢轴状态。`,
    `3. 调用 \`{ action: "render", canvas_id: "${canvasId || '<画布ID>'}", node_id: "${node.id}", out_path: "<本地验收 PNG 路径>"${targetDirArg} }\` 截图复核（动效画板核对静止帧 + 极限帧）。回报选哪张画板、改了哪几条轨道或图层，以及底部多轨时间轴/右侧「验收」的核对方法。`
  );

  return headerLines.join('\n');
}

function formatAnnotationLine(ann: SvgPendingReviewAnnotation, index: number): string {
  const parts = [`${index + 1}. [${ann.itemType}] ${ann.summary}`];
  if (ann.relBounds) {
    const b = ann.relBounds;
    parts.push(
      `区域(${Math.round(b.x * 100)}%, ${Math.round(b.y * 100)}%, ${Math.round(b.width * 100)}%×${Math.round(b.height * 100)}%)`
    );
  }
  if (ann.hitLayerIds?.length) {
    parts.push(`命中图层：${ann.hitLayerIds.map((id) => `\`${id}\``).join('、')}`);
  }
  return `- ${parts.join(' · ')}`;
}

export function buildReviewPrompt(input: ReviewPromptInput): string {
  const {
    canvasId,
    canvasTitle,
    projectKey,
    node,
    stamp,
    review,
    annotations = [],
    preview,
  } = input;
  const previewLine = formatPreviewContextLine(preview);
  const targetDirArg = projectKey ? `, target_dir: "<当前项目根目录（项目画布必填）>"` : '';
  const cliScope = projectKey ? '--target-dir "<项目根目录>"' : '--standalone';
  const scopeNote = projectKey
    ? `项目画布（project: \`${projectKey}\`，调用 \`maker_svg_canvas\` 时传 \`target_dir\`）`
    : '独立画布（调用 `maker_svg_canvas` 时省略 `target_dir`）';
  const isBranch = review.mode === 'branch';
  const nextVersionLabel = `v${review.round + 1} · 返修`;
  const summaryText = (
    review.comment?.trim() ||
    review.tags?.join('、') ||
    stamp.label ||
    '评审返修'
  ).slice(0, 60);

  const lines: string[] = [
    `请根据以下画布评审意见，先审查画板「${node.title}」的源码与实际视觉表现，再按指定方式完成第 ${review.round} 轮返修。`,
    '',
    '## 一、用户评审意见（请先对照核查问题是否属实及根因）',
    `- **判定标签**：${stamp.label}（\`review_id\`: \`${stamp.id}\`，第 ${review.round} 轮）`,
    ...(review.tags?.length ? [`- **问题分类**：${review.tags.join(' / ')}`] : []),
    `- **用户原话**：${review.comment?.trim() || '（未填补充文字，请结合贴纸落点与画板批注定位问题）'}`,
    ...(review.hitLayerId
      ? [
          `- **标点命中图层**：${review.hitLayerLabel ? `${review.hitLayerLabel}（\`${review.hitLayerId}\`）` : `\`${review.hitLayerId}\``}`,
        ]
      : []),
    ...(review.relPoint
      ? [
          `- **标点相对位置**：X=${Math.round(review.relPoint[0] * 100)}%，Y=${Math.round(review.relPoint[1] * 100)}%`,
        ]
      : []),
    ...(annotations.length
      ? ['', '**画板关联批注（红框 / 箭头 / 便签）**：', ...annotations.map(formatAnnotationLine)]
      : []),
    '',
    '## 二、目标画布与画板定位',
    `- **作用域**：${scopeNote}`,
    `- **画布**：${canvasTitle || '当前画布'}（\`canvas_id\`: \`${canvasId || '<画布ID>'}\`）`,
    `- **原画板**：${node.title}（\`node_id\`: \`${node.id}\`，\`contentHash\`: \`${node.contentHash}\`）`,
    ...(previewLine ? [previewLine] : []),
    `- **返修方式**：${isBranch ? '**衍生新画板对比（必须与原画板建立来源连线）**' : '**原地返修原画板（保留原画板 ID 与旧图直至完稿）**'}`,
    '',
    '## 三、必须遵循的工作流步骤',
    `1. **读取源码与评审上下文**：先调用 \`maker_svg_canvas\` \`{ action: "inspect", canvas_id: "${canvasId || '<画布ID>'}", node_id: "${node.id}", include_svg: true${targetDirArg} }\`（或 CLI \`taptap-maker svg inspect ${cliScope} --canvas-id ${canvasId || '<画布ID>'} --node-id ${node.id} --json\`），确认问题根因后再动工。`,
  ];

  const hasFrozenBase = Boolean(node.baseFrozenHash);
  if (isBranch) {
    lines.push(
      `2. **先在画布占位并自动连线**：调用 \`maker_svg_canvas\` \`{ action: "push", canvas_id: "${canvasId || '<画布ID>'}", generation: "reserve", review_id: "${stamp.id}", title: "${node.title} · ${nextVersionLabel}", link_from: { from_id: "${node.id}", label: "${nextVersionLabel}" }${targetDirArg} }\`（CLI：\`taptap-maker svg push ${cliScope} --canvas-id ${canvasId || '<画布ID>'} --placeholder --review-id ${stamp.id} --link-from ${node.id} --title "${node.title} · ${nextVersionLabel}" --json\`）。`,
      `3. **按回执填回成稿**：制作并校验完 SVG 后，直接照用上一步回执的 \`nextAction\` 填入同一占位画板；提交后系统会自动把原评审标流转为「已修改 · 待复审」（请勿尝试改为通过）。`
    );
  } else if (hasFrozenBase) {
    lines.push(
      `2. **冻结底稿分流执行（按改动范围二选一，严禁冲突混用）**：`,
      `   - **路径 A（默认首选 · 动效/枢轴/局部图层微创）**：底稿已冻结（\`baseFrozenHash: "${node.baseFrozenHash}"\`，受 \`409 BASE_FROZEN\` 保护）。**不要调用整板 \`repair: "begin"\` 重写 SVG**；改轨道/节奏直接调用 \`push\` 且仅传 \`spec\`（不传 \`svg\`），微调单层造型调用 \`patch_layer\`，调关节轴心调用 \`set_pivots\`，调层级调用 \`reparent_layer\`。`,
      `   - **路径 B（仅在用户明确要求整板重画底稿时）**：优先新建关联对照分支画板保留冻结底稿；若确实需原地覆盖原画板，再调用 \`{ action: "push", canvas_id: "${canvasId || '<画布ID>'}", node_id: "${node.id}", repair: "begin", base_content_hash: "${node.contentHash}", review_id: "${stamp.id}", summary: "${summaryText}"${targetDirArg} }\` 并在完稿 \`finish\` 阶段经用户确认后显式传 \`allow_frozen_base_overwrite: true\`。`,
      `3. **完成校验并保持评审状态**：按实际所走路径提交后，核对画板与评审意见已闭环（请勿私自把评审标改为通过）。`
    );
  } else {
    lines.push(
      `2. **先在原板启动返修**：调用 \`maker_svg_canvas\` \`{ action: "push", canvas_id: "${canvasId || '<画布ID>'}", node_id: "${node.id}", repair: "begin", base_content_hash: "${node.contentHash}", review_id: "${stamp.id}", summary: "${summaryText}"${targetDirArg} }\`（CLI：\`taptap-maker svg update ${cliScope} --canvas-id ${canvasId || '<画布ID>'} --node-id ${node.id} --repair begin --base-content-hash ${node.contentHash} --review-id ${stamp.id} --summary "${summaryText}" --json\`）。`,
      `3. **按回执同板完成**：制作并校验完 SVG 后，直接照用上一步回执的 \`nextAction\`（携带 \`task_id\`）完成提交；系统会自动把原评审标流转为「已修改 · 待复审」（请勿尝试改为通过）。`
    );
  }

  const trackCount = node.spec?.timeline?.tracks?.length ?? 0;
  const v2GuardLines: string[] = [
    '',
    '## 三点五、V2 皮骨分离与防重写规则（严禁无故整份重写 SVG）',
    ...(hasFrozenBase
      ? [
          `- **底稿已冻结（\`baseFrozenHash\`: \`${node.baseFrozenHash}\`）**：服务端开启了 \`409 BASE_FROZEN\` 保护。仅调动效/节奏时只传 \`spec\` 更新 \`timeline.tracks\`（不要传 \`svg\`）；局部修图用 \`patch_layer\` / \`set_pivots\` / \`reparent_layer\`；严禁未经用户明确确认盲传 \`allow_frozen_base_overwrite\`。`,
        ]
      : [
          '- **优先微创与轨道迭代**：修改动效请优先通过 `inspect(include_geometry=true)` + `set_pivots` + `spec.timeline.tracks`（5 类 11 属性）完成；小范围视觉修复优先用 `patch_layer`，仅大改风格/拓扑时才新开对照分支画板。',
        ]),
    ...(trackCount > 0
      ? [
          `- **当前画板含 ${trackCount} 条声明式轨道**：如需导出给 UrhoX 游戏运行请走 \`export_urhox_sprite\`，Web 独立预览走 \`bake(profile="web-css")\`。`,
        ]
      : []),
  ];

  lines.push(
    `4. **双帧自检与验收回报**：提交后按 \`verifyAction\` 渲染静止态与极限动效/展开态核对，确认无穿帮后再向我回报：选哪张画板、改了哪几处、点右侧「验收」哪个控件查看效果。`,
    ...v2GuardLines,
    '',
    '## 四、通用 SVG 质量底线（提交前逐条自查）',
    ...UNIVERSAL_SVG_INTEGRITY_RULES.map((rule, idx) => `${idx + 1}. ${rule}`)
  );

  return lines.join('\n');
}

export interface KeyframeRepairPromptInput {
  canvasId?: string;
  canvasTitle?: string;
  projectKey?: string;
  node: SvgArtboardNode;
  track: SvgTimelineTrack;
  keyIndex: number;
  atMs: number;
  segmentLabel?: string;
}

export function buildKeyframeRepairPrompt(input: KeyframeRepairPromptInput): string {
  const { canvasId, canvasTitle, projectKey, node, track, keyIndex, atMs, segmentLabel } = input;
  const targetDirArg = projectKey ? `, target_dir: "<当前项目根目录（项目画布必填）>"` : '';
  const targetRef = track.property === 'affineClip' ? track.controlId : track.targetId;
  const keyObj = track.keys[keyIndex];
  const hasFrozen = Boolean(node.baseFrozenHash);
  const lines: string[] = [
    `请帮我精修画板「${node.title}」在 **${Math.round(atMs)}ms** 处的动画关键帧（轨道 \`${track.id}\` · 目标 \`${targetRef}\` · 属性 \`${track.property}\`）。`,
    '',
    '## 一、精确定位上下文',
    `- **画布**：${canvasTitle || '当前画布'}（\`canvas_id\`: \`${canvasId || '<画布ID>'}\`）`,
    `- **画板**：${node.title}（\`node_id\`: \`${node.id}\`，\`contentHash\`: \`${node.contentHash}\`）`,
    `- **底稿冻结状态**：${hasFrozen ? `已冻结（\`baseFrozenHash\`: \`${node.baseFrozenHash}\`，服务端受 \`409 BASE_FROZEN\` 保护）` : '未冻结'}`,
    ...(segmentLabel ? [`- **所在片段**：${segmentLabel}`] : []),
    `- **目标轨道**：\`trackId: "${track.id}"\` · \`target: "${targetRef}"\` · \`property: "${track.property}"\``,
    `- **当前关键帧 #${keyIndex}**：\`atMs: ${Math.round(atMs)}\` · \`value: ${JSON.stringify(keyObj?.value)}\`${keyObj && 'ease' in keyObj && keyObj.ease ? ` · \`ease: ${JSON.stringify(keyObj.ease)}\`` : ''}`,
    '',
    '## 二、必须遵循的 V2 精修路径（严禁重画整份 SVG）',
    `1. 先读几何与当前轨道：\`maker_svg_canvas\` \`{ action: "inspect", canvas_id: "${canvasId || '<画布ID>'}", node_id: "${node.id}", include_geometry: true${targetDirArg} }\`。`,
    `2. **只更新轨道 \`spec.timeline.tracks\`**：调 \`push\` 时仅传入更新后的 \`spec\`（**不要传 \`svg\`**），避免覆盖已冻结底稿；如需调枢轴请调用 \`set_pivots\`，如需微调该图层造型请用 \`patch_layer\`。`,
    `3. **双帧核验**：调用 \`maker_svg_canvas\` \`{ action: "render", canvas_id: "${canvasId || '<画布ID>'}", node_id: "${node.id}", out_path: "<本地验收 PNG 路径>", time_ms: 0${targetDirArg} }\` 与 \`time_ms: ${Math.round(atMs)}\` 分别截图核对姿态衔接、裁切与穿帮；如准备交付 UrhoX 游戏运行，请走 \`export_urhox_sprite\`。`,
    '',
    '## 三、我想改成的效果（请补充）',
    '- （在这里写下希望在这一帧调整的幅度、节奏或缓动感觉）',
  ];
  return lines.join('\n');
}

export function buildBatchReviewPrompt(input: BatchReviewPromptInput): string {
  const { canvasId, canvasTitle, projectKey, entries } = input;
  const targetDirArg = projectKey ? `, target_dir: "<当前项目根目录（项目画布必填）>"` : '';
  const cliScope = projectKey ? '--target-dir "<项目根目录>"' : '--standalone';
  const lines: string[] = [
    `请依次处理画布「${canvasTitle || '当前画布'}」（\`canvas_id\`: \`${canvasId || '<画布ID>'}\`）中的 ${entries.length} 条待返修评审，每条都先审后改，并携带对应 \`review_id\` 提交以便自动流转为「待复审」。`,
    '',
    '## 待处理评审清单',
  ];

  entries.forEach(({ node, stamp, review, annotations = [] }, idx) => {
    const modeText =
      review.mode === 'branch'
        ? `衍生新板对比（必须传 \`review_id: "${stamp.id}"\` 与 \`link_from: { from_id: "${node.id}", label: "v${review.round + 1} · 返修" }\`）`
        : `原地返修（必须先 \`repair: "begin"\` 传 \`review_id: "${stamp.id}"\` 与 \`base_content_hash: "${node.contentHash}"\`）`;
    lines.push(
      `### ${idx + 1}. 画板「${node.title}」（\`node_id\`: \`${node.id}\` · \`review_id\`: \`${stamp.id}\` · 第 ${review.round} 轮）`,
      ...(review.tags?.length ? [`- **分类**：${review.tags.join(' / ')}`] : []),
      `- **意见**：${review.comment?.trim() || stamp.label}`,
      ...(review.hitLayerId
        ? [
            `- **命中图层**：${review.hitLayerLabel || review.hitLayerId}（\`${review.hitLayerId}\`）`,
          ]
        : []),
      `- **返修方式**：${modeText}`,
      ...annotations.map(formatAnnotationLine),
      ''
    );
  });

  lines.push(
    '## 统一执行与自检要求',
    `- 先调用 \`maker_svg_canvas\` \`{ action: "inspect", canvas_id: "${canvasId || '<画布ID>'}"${targetDirArg} }\`（或 CLI \`taptap-maker svg inspect ${cliScope} --canvas-id ${canvasId || '<画布ID>'} --json\`）读取完整 \`pendingReviews\` 与每条的 \`nextAction\`，逐条按回执执行。`,
    '- 严禁跳过占位或返修直接写正文；每条完稿后渲染静止态与极限态复核，最后统一汇总每张画板的修改与右侧「验收」查看方法。',
    '',
    '## 通用 SVG 质量底线',
    ...UNIVERSAL_SVG_INTEGRITY_RULES.map((rule, idx) => `${idx + 1}. ${rule}`)
  );

  return lines.join('\n');
}
