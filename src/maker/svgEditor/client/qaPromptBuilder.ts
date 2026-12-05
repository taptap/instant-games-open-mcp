import type { SvgArtboardNode, SvgQaIssue } from '../model.js';

export interface HumanQaIssueSummary {
  title: string;
  why: string;
  outcome: string;
}

export interface QaRepairPromptInput {
  canvasId?: string;
  canvasTitle?: string;
  node: SvgArtboardNode;
  issues: SvgQaIssue[];
}

const KIND_TEXT: Record<string, string> = {
  static: '静态矢量画板',
  layered: '分层矢量画板',
  interactive: '交互/可验收画板',
  assembly: '多部件组合画板',
};

const SPEC_ORIGIN_TEXT: Record<string, string> = {
  explicit: '显式 spec',
  inline: '内联 <metadata id="maker-spec">',
  auto: '编辑器自动推断（未显式声明）',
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
  if (deliberate && node.spec) {
    for (const control of node.spec.controls ?? []) {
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
    return '按语义归类：互斥状态用 `select`（如表情/口型/姿势），可叠加特效用 `toggle`（如星星/光效/配件）。';
  }
  return `可参考按前缀归类：${hints.join('；')}；其余可独立叠显的图层用 \`toggle\` 开关控制。`;
}

export function describeQaIssueForHuman(
  issue: SvgQaIssue,
  node?: SvgArtboardNode
): HumanQaIssueSummary {
  switch (issue.code) {
    case 'UNREACHABLE_HIDDEN_LAYER': {
      const count = node ? collectUnreachableHiddenLayerIds(node).length : 0;
      const prefix = count > 0 ? `${count} 个` : '部分';
      return {
        title: '隐藏图层缺少切换开关',
        why: `画板里有 ${prefix} 初始隐藏图层，但没声明控制规则，验收面板里点不到也切不出来。`,
        outcome: '修完后验收面板会自动出现对应的切换控件/开关，点一下就能在画布实时查看这些图层。',
      };
    }
    case 'ANIMATED_SVG_NO_TIMELINE':
      return {
        title: '检测到动画，但缺时间轴分段',
        why: 'SVG 里有动画，但没声明 timeline.segments，验收面板不会出现播放条；且画布顶部“全局动效”默认关闭，看起来会像动画丢了。',
        outcome: '补齐 timeline.segments 后，验收面板会出现原生播放/暂停、动作分段切换和进度条。',
      };
    case 'UNSAFE_MARKUP':
      return {
        title: '脚本或外部嵌入内容已被安全拦截',
        why: '画布预览会自动剥离 <script>、on* 事件和 <foreignObject>，靠 JS 驱动的动画或交互会直接失效（看起来像动画丢了）。',
        outcome:
          '改用纯 CSS @keyframes / SMIL 动画和声明式 spec 后，动效与交互都能在画布稳定运行。',
      };
    case 'MAIN_THREAD_CSS_ANIMATION':
      return {
        title: 'CSS 动画使用了主线程/受限语法',
        why: '@property 或 :has() 动画容易掉帧或在部分预览环境里不生效。',
        outcome: '改为可合成的 transform / opacity @keyframes 动画后，播放更流畅且跨端一致。',
      };
    case 'HEAVY_SVG_EFFECT':
      return {
        title: '动画叠加了重滤镜或过多遮罩',
        why: '动画 SVG 中包含高斯模糊、复杂滤镜或超过 6 个遮罩，画布缩放和播放容易卡顿。',
        outcome: '精简滤镜与遮罩层级后，画布预览与导出动画会更轻快。',
      };
    case 'SUSPECTED_AUTO_TRACE':
      return {
        title: '路径过于琐碎，疑似自动描摹',
        why: '单条路径过长或碎片过多，后续很难按部位拆层、绑关节和做骨骼动画。',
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
        outcome: '按提示修复并重新推送画板后，验收面板中的提示会自动消除。',
      };
  }
}

function buildIssueFixBlock(issue: SvgQaIssue, node: SvgArtboardNode, index: number): string {
  const human = describeQaIssueForHuman(issue, node);
  const lines: string[] = [
    `### ${index + 1}. ${human.title}（\`${issue.code}\` · ${issue.level === 'error' ? '错误' : '提示'}）`,
    `- **系统检测原文**：${issue.message}`,
    `- **缺什么 / 为什么会出问题**：${human.why}`,
  ];

  switch (issue.code) {
    case 'UNREACHABLE_HIDDEN_LAYER': {
      const missingIds = collectUnreachableHiddenLayerIds(node);
      if (missingIds.length) {
        lines.push(
          `- **全部缺失控件的初始隐藏图层（共 ${missingIds.length} 个）**：${missingIds.map((id) => `\`${id}\``).join('、')}`
        );
        lines.push(`- **分组建议**：${summarizeHiddenPrefixGroups(missingIds)}`);
      }
      lines.push(
        '- **具体怎么修**：不要删除这些有用的表情/状态图层；请通过 `spec.controls`（或内联 `<metadata id="maker-spec">`）为每个初始隐藏图层补齐显式控制：',
        '  - 互斥切换（如多种口型/表情/姿态）用 `{ id, label, group, type: "select", defaultValue, options: [{ value, label, showIds: [...], hideIds: [...] }] }`；',
        '  - 独立开关（如星星/特效/配饰）用 `{ id, label, group, type: "toggle", defaultValue: false, bindings: [{ kind: "visibility", targetIds: ["图层id"] }] }`；',
        '  - 注意：编辑器只有识别到**显式或内联** `spec.controls` 覆盖了这些图层 ID 后，才会消除该提示（自动推断控件不算）。'
      );
      break;
    }
    case 'ANIMATED_SVG_NO_TIMELINE':
      lines.push(
        '- **具体怎么修**：保留 SVG 内的 CSS `@keyframes` 或 SMIL 动画，并在 `spec.timeline`（或内联 `<metadata id="maker-spec">`）中补充时间轴分段定义：',
        '  - 格式：`timeline: { duration: <总时长秒>, fps: 60, defaultSegmentId: "<默认段id>", segments: [{ id: "idle", label: "待机", start: 0, end: <结束秒>, loop: true }] }`；',
        '  - 如需动作连播，可在非循环段加 `nextSegmentId`；如果动画本应靠按钮触发，请同步补齐 `spec.controls` 中的 `action` / `select` 控件。'
      );
      break;
    case 'UNSAFE_MARKUP':
      lines.push(
        '- **具体怎么修**：移除所有 `<script>`、`on*` 事件属性、`<foreignObject>` 和 `javascript:` 链接；',
        '  - 如果原本用 JS 做动画（导致预览时“动画丢了”），请改写为纯 CSS `@keyframes`（仅动 `transform` / `opacity`）或 SVG SMIL 动画，并补齐 `spec.timeline.segments`；',
        '  - 如果原本用 JS 做交互切换，请改写为声明式 `spec.controls`（`select` / `toggle` / `slider` / `action`）。'
      );
      break;
    case 'MAIN_THREAD_CSS_ANIMATION':
      lines.push(
        '- **具体怎么修**：移除 `<style>` 中的 `@property` 与 `:has()`，改用纯 `transform` / `opacity` 的 `@keyframes` 动画，并在需要切换状态时通过 `spec.controls` 控制图层显隐或变换。'
      );
      break;
    case 'HEAVY_SVG_EFFECT':
      lines.push(
        '- **具体怎么修**：减少动画 SVG 里的 `<feGaussianBlur>`、超过 3 个原语的复杂 `<filter>` 或超过 6 个 `<mask>`，改用轻量渐变、叠加半透明矢量层或更简洁的裁剪路径。'
      );
      break;
    case 'SUSPECTED_AUTO_TRACE':
      lines.push(
        '- **具体怎么修**：不要直接贴位图自动描摹的碎路径；请按语义部件（如头、身、四肢、配件、表情）用干净的 `<g id="...">` 与精简贝塞尔 `<path>` 重新分层绘制。'
      );
      break;
    case 'DISLOCATED_PIVOT':
      lines.push(
        `- **具体怎么修**：检查图层 \`${issue.targetId || '(见原文)'}\` 的 \`data-pivot="x y"\`，把坐标修正到该部件真实的关节连接中心（可参考系统建议的中心坐标，再微调到肩/肘/颈等实际旋转轴点）。`
      );
      break;
    case 'INVALID_PIVOT':
      lines.push(
        `- **具体怎么修**：修正图层 \`${issue.targetId || '(见原文)'}\` 的 \`data-pivot\` 属性，改为两个有限数字（例如 \`data-pivot="128 96"\`），确保落在对应关节旋转中心。`
      );
      break;
    case 'INVALID_SEAL':
      lines.push(
        `- **具体怎么修**：修正图层 \`${issue.targetId || '(见原文)'}\` 的 \`data-seal\` 属性，改为合法的数值坐标序列（例如 \`data-seal="x1 y1 x2 y2 ..."\`），使裁剪/眨眼联动能正常解析。`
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
        '- **具体怎么修**：请先用 `inspect` 读取该画板的完整 SVG 与 `spec`，针对上述检测信息修正 SVG 结构或补齐声明式 `spec` 后写回原画板。'
      );
      break;
  }

  lines.push(`- **修完后预期结果**：${human.outcome}`);
  return lines.join('\n');
}

export function buildQaRepairPrompt(input: QaRepairPromptInput): string {
  const { canvasId, canvasTitle, node, issues } = input;
  const caps = node.capabilities;
  const viewBox = node.viewBox
    ? `${node.viewBox.minX} ${node.viewBox.minY} ${node.viewBox.width} ${node.viewBox.height}`
    : `${node.width}×${node.height}`;
  const kindLabel = KIND_TEXT[caps?.kind ?? ''] || caps?.kind || '未知';
  const specOriginLabel = SPEC_ORIGIN_TEXT[caps?.specOrigin ?? 'none'] || caps?.specOrigin || '无';
  const segmentCount = node.spec?.timeline?.segments?.length ?? 0;
  const hasAnim = Boolean(caps?.hasAnimation);
  const animSummary = hasAnim
    ? segmentCount > 0
      ? `检测到动画（${caps?.animationCount ?? 1} 处），已声明 ${segmentCount} 个时间轴分段`
      : `检测到动画（${caps?.animationCount ?? 1} 处），但**未声明 timeline.segments**（画布顶部“全局动效”默认关闭，缺少分段时面板无播放条，用户会误以为动画丢了）`
    : '未检测到内置 CSS/SMIL 动画（如果原本期望带动画，请检查是否误用了会被安全剥离的 `<script>` 动画，或尚未写入 `@keyframes`/SMIL 动效与 `spec.timeline.segments`）';

  const headerLines = [
    issues.length > 0
      ? `请帮我修复 Maker SVG 编辑器中画板「${node.title}」检测到的 ${issues.length} 项问题，并直接写回原画板（不要另建新画板）。`
      : `请帮我检查并完善 Maker SVG 编辑器中的画板「${node.title}」（直接更新原画板，不要另建新画板）。`,
    '',
    '## 一、画板定位与当前体检快照（系统已自动检测）',
    `- **画布**：${canvasTitle || '当前画布'}${canvasId ? `（\`canvasId\`: \`${canvasId}\`）` : ''}`,
    `- **画板**：${node.title}（\`nodeId\`: \`${node.id}\`）`,
    `- **资产类型**：${kindLabel} · \`viewBox\`: \`${viewBox}\``,
    `- **结构概况**：${node.layers?.length ?? 0} 个识别图层 · ${caps?.hiddenLayerCount ?? 0} 个初始隐藏图层 · ${caps?.pivotCount ?? 0} 个枢轴 · ${caps?.controlCount ?? node.spec?.controls?.length ?? 0} 个控件`,
    `- **规格来源**：${specOriginLabel}`,
    `- **动画状态**：${animSummary}`,
    '',
    '## 二、动手前请先用工具核对源码与规范',
    `1. 调用 MCP 工具 \`maker_svg_canvas\`：先用 \`action: "capabilities"\` 确认最新字段约束，再用 \`action: "inspect"\`（\`canvasId: "${canvasId || '<当前画布ID>'}"\`, \`nodeId: "${node.id}"\`, \`includeSvg: true\`）读取完整 SVG 与现有 \`spec\`。`,
    '2. 如需核对分层 SVG、骨骼枢轴、声明式控件或时间轴写法，可运行 `taptap-maker svg guides --id svg-character-rig-studio --json` 或查阅仓库文档 `docs/MAKER_SVG_EDITOR.md`。',
    '',
  ];

  if (issues.length > 0) {
    headerLines.push('## 三、待修复问题与预期结果');
    issues.forEach((issue, index) => {
      headerLines.push(buildIssueFixBlock(issue, node, index), '');
    });
  } else {
    headerLines.push(
      '## 三、重点排查方向（当前无自动告警）',
      '- 如用户反馈“动画丢了/没在动”：请核对 SVG 内是否有纯 CSS `@keyframes`（transform/opacity）或 SMIL 动效（注意 `<script>` 会被安全沙箱剥离），并补齐 `spec.timeline.segments` 让验收面板出现播放条。',
      '- 如用户反馈“图层切不出来/控件缺失”：请核对初始隐藏图层是否都在显式或内联 `spec.controls` 中绑定了 `select` / `toggle`。',
      ''
    );
  }

  headerLines.push(
    '## 四、修复完成后的交付与自检要求',
    `1. 调用 \`maker_svg_canvas\` 的 \`action: "push"\` 更新原 \`nodeId: "${node.id}"\`（保留未涉及的现有视觉造型、图层与既有控件，不要无故覆盖或删图层）。`,
    `2. 写回后再调用 \`action: "inspect"\`（\`nodeId: "${node.id}"\`）确认 \`qa.issues\` 已归零（或说明保留原因）。`,
    `3. 最后调用 \`action: "render"\` 截图目视复核，并向我用大白话回报：改了什么、新增了哪些可点控件/动画分段、我现在在画布里应该点哪里看效果。`
  );

  return headerLines.join('\n');
}
