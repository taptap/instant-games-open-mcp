import type {
  SvgArtboardNode,
  SvgPendingReviewAnnotation,
  SvgQaIssue,
  SvgStampItem,
  SvgStampReview,
  SvgTimelineReviewTarget,
} from '../model.js';
import { resolveActiveAnimationTimeline, type SvgTimelineTrack } from '../tracksContract.js';

export const UNIVERSAL_SVG_INTEGRITY_RULES: readonly string[] = [
  '补全会露出的遮挡部件',
  '保持前后层级',
  '关节留重叠余量',
  '核对静止与极限帧',
  '避免越界和碰撞',
];

export interface TimelinePreviewContext {
  timeMs?: number;
  segmentId?: string;
  segmentLabel?: string;
  basePreviewMode?: boolean;
  speed?: number;
}

export interface ReviewPromptInput {
  canvasId?: string;
  canvasTitle?: string;
  canvasRevision?: number;
  projectKey?: string;
  node: SvgArtboardNode;
  stamp: SvgStampItem;
  review: SvgStampReview;
  annotations?: SvgPendingReviewAnnotation[];
  preview?: TimelinePreviewContext;
  hitLayerId?: string;
  hitLayerChain?: string[];
  controlValues?: Record<string, unknown>;
}

export interface BatchReviewPromptInput {
  canvasId?: string;
  canvasTitle?: string;
  canvasRevision?: number;
  projectKey?: string;
  entries: Array<{
    node: SvgArtboardNode;
    stamp: SvgStampItem;
    review: SvgStampReview;
    annotations?: SvgPendingReviewAnnotation[];
    preview?: TimelinePreviewContext;
    hitLayerChain?: string[];
    controlValues?: Record<string, unknown>;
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

function stripReviewTitleSuffix(title: string): string {
  return title.trimEnd().replace(/(?: · v\d+ · 返修| · 返修)+$/, '');
}

export function reviewBranchTitle(title: string, round: number): string {
  return `${stripReviewTitleSuffix(title)} · v${round + 1} · 返修`;
}

export function originalPreviewId(element: Element, nodeId: string): string {
  const original = element.getAttribute('data-orig-id');
  if (original !== null) return original;
  const id = element.getAttribute('id') ?? '';
  // Mirrors the prefix installed by sanitizeAndScopeSvg for the inline preview endpoint.
  const prefix = `ab_${nodeId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 12)}_`;
  return id.startsWith(prefix) ? id.slice(prefix.length) : id;
}

function formatPoint(point?: readonly [number, number]): string | undefined {
  return (
    point && `(${Number((point[0] * 100).toFixed(1))}%, ${Number((point[1] * 100).toFixed(1))}%)`
  );
}

function formatPinPreview(preview?: TimelinePreviewContext): string {
  return [
    preview?.basePreviewMode ? '静态底稿' : '',
    preview?.segmentLabel && preview.segmentId && preview.segmentLabel !== preview.segmentId
      ? `${preview.segmentLabel} (${preview.segmentId})`
      : preview?.segmentLabel || preview?.segmentId,
    typeof preview?.timeMs === 'number' && Number.isFinite(preview.timeMs)
      ? `${Math.round(preview.timeMs)}ms`
      : '',
    typeof preview?.speed === 'number' && Number.isFinite(preview.speed) ? `${preview.speed}×` : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

function toolScope(canvasId?: string, projectKey?: string): string {
  const scope = `canvas_id: ${JSON.stringify(canvasId || '<画布ID>')}`;
  return projectKey ? `${scope}, target_dir: "<对应项目根目录>"` : scope;
}

function describePromptScope(projectKey?: string, canvasTitle?: string): string {
  const scope = projectKey
    ? `项目画布 ${projectKey}（传对应项目根目录 target_dir）`
    : '独立画布（省略 target_dir）';
  return canvasTitle ? `${canvasTitle} · ${scope}` : scope;
}

function stringifyPromptJson(value: unknown): string {
  const parents: object[] = [];
  return (
    JSON.stringify(value, function (_key, entry: unknown) {
      if (typeof entry === 'bigint') return entry.toString();
      if (!entry || typeof entry !== 'object') return entry;
      while (parents.length && parents.at(-1) !== this) parents.pop();
      if (parents.includes(entry)) return '[循环引用]';
      parents.push(entry);
      return entry;
    }) ?? 'null'
  );
}

export function safeJsonStringify(value: unknown, maxLength = 4000): string {
  try {
    const json = stringifyPromptJson(value);
    const suffix = '… [已截断]';
    return json.length > maxLength
      ? json.slice(0, Math.max(0, maxLength - suffix.length)) + suffix
      : json;
  } catch {
    return '"[无法序列化]"';
  }
}

const MAX_FEEDBACK_JSON_BYTES = 32 * 1024;

function serializeFeedbackJson(value: Record<string, unknown>): string {
  let json: string;
  try {
    json = stringifyPromptJson(value);
  } catch {
    throw new Error('无法将预览或参数转换为 JSON');
  }
  if (new TextEncoder().encode(json).byteLength > MAX_FEEDBACK_JSON_BYTES) {
    throw new RangeError('预览或参数 JSON 超过 32 KiB，请减少数据后重试');
  }
  return json;
}

interface TimelineReviewClipContext {
  animationId?: string;
  animationLabel?: string;
}

export type TimelineReviewTarget = SvgTimelineReviewTarget & TimelineReviewClipContext;

export function getTimelineReviewClipContext(
  node: SvgArtboardNode,
  animationId?: string
): TimelineReviewClipContext {
  const { isMultiClip, activeClip } = resolveActiveAnimationTimeline(node.spec, animationId);
  return isMultiClip && activeClip
    ? { animationId: activeClip.id, animationLabel: activeClip.label }
    : {};
}

function timelineTracksPath(animationId?: string): string {
  return animationId
    ? `spec.timeline.animations[id=${JSON.stringify(animationId)}].tracks`
    : 'spec.timeline.tracks';
}

export function buildReviewPrompt(input: ReviewPromptInput): string {
  const { canvasId, canvasTitle, canvasRevision, projectKey, node, stamp, review } = input;
  const scope = toolScope(canvasId, projectKey);
  const target = `${scope}, node_id: ${JSON.stringify(node.id)}`;
  const reviewArg = `review_id: ${JSON.stringify(stamp.id)}`;
  const revision = Number.isFinite(canvasRevision) ? ` · revision: ${canvasRevision}` : '';
  const hitId = input.hitLayerId ?? review.hitLayerId;
  const hit =
    hitId && (review.hitLayerLabel ? `${review.hitLayerLabel}（\`${hitId}\`）` : `\`${hitId}\``);
  const location = [formatPoint(review.relPoint), hit, input.hitLayerChain?.join(' → ')].filter(
    Boolean
  );
  const preview = formatPinPreview(input.preview);
  const tt: TimelineReviewTarget | undefined = review.timelineTarget;
  const clipLabel =
    tt?.animationLabel ??
    node.spec?.timeline?.animations?.find((clip) => clip.id === tt?.animationId)?.label;
  const tracksPath = timelineTracksPath(tt?.animationId);
  const timeline =
    tt &&
    [
      tt.animationId ? `动画 ${clipLabel || tt.animationId}（animationId: ${tt.animationId}）` : '',
      tt.segmentId,
      tt.trackIds?.map((id) => `\`${id}\``).join(' / '),
      tt.rangeMs ? `${tt.rangeMs.join('–')}ms` : typeof tt.atMs === 'number' ? `${tt.atMs}ms` : '',
      tt.intent,
    ]
      .filter(Boolean)
      .join(' · ');
  const revisionArg = Number.isFinite(canvasRevision)
    ? `, expected_revision: ${canvasRevision}`
    : '';
  const isBranch = review.mode === 'branch';
  const mode = isBranch ? '新开对照分支（branch）' : '原地微创（in-place）';
  let action: string;
  if (isBranch) {
    const title = JSON.stringify(reviewBranchTitle(node.title, review.round));
    action = `\`maker_svg_canvas { action: "push", ${scope}, generation: "reserve", ${reviewArg}, title: ${title}, link_from: { from_id: ${JSON.stringify(node.id)}, label: "v${review.round + 1} · 返修" } }\` → 按回执 nextAction 在占位板交稿。`;
  } else if (tt) {
    action = `\`maker_svg_canvas { action: "push", ${target}, ${reviewArg}${revisionArg}, spec: <仅调整目标轨道的完整 spec> }\`（CLI \`svg update --spec\`），Spec-only，仅改 \`${tracksPath}\`，原板热同步。禁止新建画板。`;
  } else {
    const replace = node.baseFrozenHash
      ? '冻结底稿路径 A 用微创操作，不要调用整板 `repair: "begin"`。路径 B 须经用户确认方可走整板返修。'
      : `只有需要整份 SVG 替换时才用 \`{ action: "push", ${target}${revisionArg}, repair: "begin", base_content_hash: "${node.contentHash}", ${reviewArg} }\`，按 nextAction 在同板完成。`;
    action = `优先 \`patch_layer\` 改命中层、\`set_pivots\` 调枢轴、\`svg update --spec\`（MCP \`push\`）改动效或控件，原板热同步。${replace} 禁止新建画板。`;
  }
  return [
    `请修「${stripReviewTitleSuffix(node.title)}」 · ${mode}`,
    `目标 ${target}, ${reviewArg}${revision} · ${describePromptScope(projectKey, canvasTitle)}`,
    `需求 ${review.comment?.trim() || stamp.label}${review.tags?.length ? ` · ${review.tags.join(' / ')}` : ''}`,
    location.length ? `落点 ${location.join(' · ')}` : '',
    preview ? `预览 ${preview}` : '',
    timeline ? `时间轴 ${timeline}` : '',
    input.controlValues && Object.keys(input.controlValues).length > 0
      ? `控件 ${safeJsonStringify(input.controlValues)}`
      : '',
    ...(input.annotations ?? []).map(formatAnnotationLine),
    `命令 先 \`inspect\` 核对目标${tt ? '几何与轨道' : '源码与哈希'} → ${action}`,
    `验收 ${UNIVERSAL_SVG_INTEGRITY_RULES.join('、')}，通过由人工标记。`,
  ]
    .filter(Boolean)
    .join('\n');
}

export interface StagePinPromptInput {
  canvasId?: string;
  canvasTitle?: string;
  projectKey?: string;
  stageId: string;
  pluginId?: string;
  xPct?: number;
  yPct?: number;
  targetId?: string;
  ancestorChain?: string[];
  animState?: Record<string, unknown>;
  params?: Record<string, unknown>;
  note?: string;
}

export function buildStagePinPrompt(input: StagePinPromptInput): string {
  const {
    canvasId,
    canvasTitle,
    projectKey,
    stageId,
    pluginId,
    xPct,
    yPct,
    targetId,
    ancestorChain,
    animState,
    params,
    note,
  } = input;
  const point =
    typeof xPct === 'number' && typeof yPct === 'number' ? formatPoint([xPct, yPct]) : '';
  const location = [point, targetId, ancestorChain?.join(' → ')].filter(Boolean);
  return [
    '请在当前验收舞台原地微调。',
    `目标 canvas_id: ${canvasId || '<画布ID>'} · stage_id: ${stageId}${pluginId ? ` · plugin_id: ${pluginId}` : ''} · ${describePromptScope(projectKey, canvasTitle)}`,
    location.length ? `落点 ${location.join(' · ')}` : '',
    animState ? `预览 ${serializeFeedbackJson(animState)}` : '',
    params ? `参数 ${serializeFeedbackJson(params)}` : '',
    `需求 ${note?.trim() || '请检查落点对应的部件或动效。'}`,
    '先核对命中元素归属，局部修改现有画板或同一插件，再在当前舞台热同步复核。',
  ]
    .filter(Boolean)
    .join('\n');
}

export interface LiveKnobsCommitPromptInput {
  canvasId?: string;
  canvasTitle?: string;
  projectKey?: string;
  nodeId?: string;
  stageId?: string;
  pluginId?: string;
  controls?: Record<string, unknown>;
  params?: Record<string, unknown>;
  note?: string;
}

export function buildLiveKnobsCommitPrompt(input: LiveKnobsCommitPromptInput): string {
  const { canvasId, canvasTitle, projectKey, nodeId, stageId, pluginId, controls, params, note } =
    input;
  const target = [
    `canvas_id: ${canvasId || '<画布ID>'}`,
    nodeId && `node_id: ${nodeId}`,
    stageId && `stage_id: ${stageId}`,
    pluginId && `plugin_id: ${pluginId}`,
  ].filter(Boolean);
  return [
    `请将我确认的实时参数固化为当前${stageId ? '舞台' : '画板'}的默认值。`,
    `目标 ${target.join(' · ')} · ${describePromptScope(projectKey, canvasTitle)}`,
    controls ? `controls ${serializeFeedbackJson(controls)}` : '',
    params ? `params ${serializeFeedbackJson(params)}` : '',
    note?.trim() ? `需求 ${note.trim()}` : '',
    stageId
      ? '只更新当前插件对应参数的默认配置，热同步后重新打开舞台核对。'
      : '只更新当前画板 spec.controls 对应 defaultValue（svg update --spec），重新打开画板核对。',
  ]
    .filter(Boolean)
    .join('\n');
}

export interface KeyframeRepairPromptInput extends TimelineReviewClipContext {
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
  const {
    canvasId,
    canvasTitle,
    projectKey,
    node,
    track,
    keyIndex,
    atMs,
    segmentLabel,
    animationId,
    animationLabel,
  } = input;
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
    ...(animationId
      ? [`- **目标动画**：${animationLabel || animationId}（animationId: \`${animationId}\`）`]
      : []),
    ...(segmentLabel ? [`- **所在片段**：${segmentLabel}`] : []),
    `- **目标轨道**：\`trackId: "${track.id}"\` · \`target: "${targetRef}"\` · \`property: "${track.property}"\``,
    `- **当前关键帧 #${keyIndex}**：\`atMs: ${Math.round(atMs)}\` · \`value: ${JSON.stringify(keyObj?.value)}\`${keyObj && 'ease' in keyObj && keyObj.ease ? ` · \`ease: ${JSON.stringify(keyObj.ease)}\`` : ''}`,
    '',
    '## 二、必须遵循的 V2 精修路径（严禁重画整份 SVG）',
    `1. 先读几何与当前轨道：\`maker_svg_canvas\` \`{ action: "inspect", canvas_id: "${canvasId || '<画布ID>'}", node_id: "${node.id}", include_geometry: true${targetDirArg} }\`。`,
    `2. **只更新轨道 \`${timelineTracksPath(animationId)}\`**：调 \`push\` 时仅传入更新后的 \`spec\`（**不要传 \`svg\`**），避免覆盖已冻结底稿；如需调枢轴请调用 \`set_pivots\`，如需微调该图层造型请用 \`patch_layer\`。`,
    `3. **双帧核验**：调用 \`maker_svg_canvas\` \`{ action: "render", canvas_id: "${canvasId || '<画布ID>'}", node_id: "${node.id}", out_path: "<本地验收 PNG 路径>", time_ms: 0${targetDirArg} }\` 与 \`time_ms: ${Math.round(atMs)}\` 分别截图核对姿态衔接、裁切与穿帮；如准备交付 UrhoX 游戏运行，请走 \`export_urhox_sprite\`。`,
    '',
    '## 三、我想改成的效果（请补充）',
    '- （在这里写下希望在这一帧调整的幅度、节奏或缓动感觉）',
  ];
  return lines.join('\n');
}

export function buildBatchReviewPrompt(input: BatchReviewPromptInput): string {
  const { entries, ...scope } = input;
  return [
    `请依次处理以下 ${entries.length} 条待返修评审。`,
    ...entries.map((entry) => buildReviewPrompt({ ...scope, ...entry })),
  ].join('\n\n');
}
