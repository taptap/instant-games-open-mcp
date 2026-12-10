import { UNIVERSAL_SVG_INVARIANTS } from './workflowGuidance.js';

export const canvasHandbook = `# 技术规范 · Maker SVG Canvas 基座工作流与 CLI

面向 AI 协作与自动化工具的技术基座总手册，定义 Maker SVG Canvas 的命令闭环、SVG 硬约束、控件 Spec、静帧渲染、组合装配与交付协议。按资产品类制作或合成时，可运行 \`taptap-maker svg guides --json\` 拉取对应内置制作/合成规范。

读取方式：CLI \`taptap-maker svg guides --id canvas-handbook --json\` · HTTP \`GET /api/svg-editor/guides\`（项目模式 \`/api/projects/:projectId/svg-editor/guides\`）。

---

## 1. 标准操作闭环

1. **获取实时能力契约**：先执行 \`taptap-maker svg capabilities --json\`，获取全部子命令参数、SVG 模板、运行时协议与 QA 检查规则。
2. **定位当前画布**：已确认项目用 \`svg context --target-dir PATH --json\`，独立画布用 \`--standalone\`。自动复用唯一实时目标和单选画板。当前会话若缺少 \`maker_svg_canvas\`，使用同一 Maker 数据目录的本地 CLI。已知目标但没有打开时用 \`svg open SCOPE --canvas-id ID\`。活动目标冲突时先确认，历史 \`activeCanvasId\` / \`svg selection\` 不代表当前页面。
3. **按意图在开工前落板**：
   - 「生成 SVG」「用 SG 编辑器画一个」先 \`svg push SCOPE --canvas-id ID --placeholder --title TITLE --json\`，再制作、校验并根据 \`nextAction\` 原地填入，失败或取消用 \`cancelAction\`。直接提交新 SVG 会返回 \`PLACEHOLDER_REQUIRED\` 与开工命令。已有 SVG 可用 \`svg push --file PATH --source import\`、MCP \`source="import"\` 或项目 \`assets/\` 资源路径导入。
   - 「修一下这张」按意图微创处理。调动效或验收参数时，在同板仅更新 Spec。改一处造型用 \`patch_layer\`，骨骼调整看第 4 节。确需整板替换且用户确认原地更新时，先读取原 SVG 和内容哈希，再用 \`svg update SCOPE --canvas-id ID --node-id NODE --repair begin --base-content-hash HASH --summary TEXT --json\` 原地标记返修；随后使用 \`nextAction\`、\`failAction\` 或 \`cancelAction\`。直接替换未冻结正文会返回 \`REPAIR_BEGIN_REQUIRED\`，冻结底稿的整板替换默认返回 \`BASE_FROZEN\`。
   - 「基于这张再做一版对比」才新建，\`svg push SCOPE --canvas-id ID --placeholder --link-from SOURCE --title TITLE\` 一次预留相邻画板并创建原版 → 新稿连线。沿用新画板 ID 提交。
   - MCP 对应 \`action="context"\`，活动画布使用 \`recommendedScope\`；写入走 \`action="push"\` 的 \`generation\`、\`repair\`、\`link_from\`，照用回执的 \`arguments\`。所有新稿使用可编辑的纯矢量 SVG，带显式 \`viewBox\`，提交前用 \`svg validate --file PATH --json\` 检查。
4. **跟进画板评审**。\`context\` 提供 \`pendingReviews\` 摘要，\`inspect\` 提供批注坐标与命中图层。带 \`timelineTarget\` 的待办按第 4 节在原画板仅提交 Spec，附上 \`review_id\`。其他 \`open\` 评审照用 \`nextAction\` 开始原地返修或衍生占位。衍生占位自动从原画板连线。完成后流转为 \`revised\` 待复审，终审 \`approved\` 由用户在界面确认。
5. **先做原生验收**：单画板的显隐、预设、头发轻摆、眼球位置、眨眼和短片段，把带可读标签的 \`SvgAssetSpec\` 提交到同一个 \`nodeId\`。选中画板 → 打开右侧「验收与图层面板」→ 在「验收」操作具体开关、滑块或片段，回报操作与所见效果。可用 \`svg render --file PATH --out frame.png --time-ms 500 --set arm=25\` 抽查实际渲染帧。
6. **组合与交付**：多个部件能组合成一个声明式画板时，用 \`svg compose\` 保留源更新联动，并在组合画板的原生「验收」面板联调。验收通过后用 \`svg deliver\` 交付到目标目录。
7. **需要独立运行时才开验收台**：用户明确要求 iframe 时按指定方式执行。否则先说清楚原生或组合缺少的能力。写页面前用 \`taptap-maker svg guides --id iframe-plugin-sdk --json\` 读取制作提示词和协议，再用 \`svg plugin push --standalone --canvas-id ID --dir FOLDER --bind-stage --json\` 安装和绑定。适用于连续外部指针/键盘输入、实时 IK 或物理求解、独立跨资产状态联调。整张画布及其参考图、插件可用 \`.smc\` 打包分享。

---

## 2. SVG 元数据与控件 Spec 契约

### 五条通用矢量工程底线

${UNIVERSAL_SVG_INVARIANTS.map((rule, index) => index + 1 + '. ' + rule).join('\n')}

占位时用 \`asset_kind\` 或 CLI \`--asset-kind\` 选择 \`general\`、\`character\`、\`prop\`、\`ui\`、\`scene\`、\`vfx\`、\`icon\`。按 \`qualityChecklist\` 制作，提交后看 \`qualityHints\`，按 \`verifyAction\` 抽查静止及极限帧，再向用户说明画板、验收控件和所见变化。

- **纯矢量与安全底线**：禁止嵌入 \`<image>\` 位图，禁止 \`<script>\` / \`<foreignObject>\` / \`on*\` 事件属性，节点 \`id\` 唯一且**严禁包含 \`--\`**（保留给 \`group--part\` 组合显隐键）。
- **常用元数据属性**：
  - \`data-pivot="x,y"\`（或 \`"x y"\`）：局部 SVG 坐标下的旋转/缩放/挂载枢轴。
  - \`path[data-seal="leftY,rightY"]\`：4 段三次贝塞尔闭合路径的仿射封线（常用于眼睑裁剪等连续闭合控制）。
  - \`data-label\`：面向检视器与图层树的可读中文/语义标签。
- **控件配置优先级**：按显式 \`--spec\` → 同目录 \`<stem>.spec.json\` → 内联 \`<metadata id="maker-spec">\` → 自动派生依次生效。
- **控件与时间轴限制**：显式 \`spec.controls\` 上限 **48** 个；\`spec.timeline\` 统一使用**毫秒制**（\`durationMs\` / \`startMs\` / \`endMs\`），\`timeline.segments\` 声明动画片段，\`action.targetSegmentId\` 可触发指定片段。

---

## 3. 内置规范索引（按场景按需读取）

| 分类 | 规范 ID | 适用场景 |
| :--- | :--- | :--- |
| **技术规范** | \`canvas-handbook\` | CLI/MCP 闭环、元数据与 Spec 技术总契约（本篇） |
| **技术规范** | \`iframe-plugin-sdk\` | 画布级 iframe 验收台安装、握手与消息协议 |
| **资产制作** | \`svg-asset-foundation\` | 跨品类通用高质量 SVG 制作、提示词骨架、V2 动效与视觉验收母规范 |
| **资产制作** | \`svg-character-rig-studio\` | 2D 分层角色 8 阶段制作、头身比、表情眨眼、服装、物理与步态 |
| **资产制作** | \`svg-prop-weapon-studio\` | 道具、机关、装备与多形态武器的结构拆层、枢轴与状态切换 |
| **资产制作** | \`svg-scene-environment-studio\` | 2D 分层场景、视差背景、构图安全区与环境循环动效 |
| **资产制作** | \`svg-ui-interface-studio\` | 游戏 UI 控件、HUD、面板、Logo 与图标系统 |
| **合成与联调** | \`svg-stage-composition-guide\` | 多资产舞台合成、入场/待机/离场编排与 60 FPS 联调门禁 |

可用 \`taptap-maker svg guides --category production --json\` 仅筛选制作类规范，或 \`--id <ID>\` 读取单篇全文。

## 4. V2 底稿、骨骼与动效

**首稿到迭代**。0→1 先占板，再按参考图自由制作标准 SVG。已有画板的 1→N 迭代按 \`workflowHint\` 选择工具。先 \`inspect(include_geometry=true)\` 检查局部与根坐标、累计变换和邻层锚点。需要旋转或缩放时用 \`set_pivots\` 批量补 \`data-pivot\`，用 \`reparent_layer(dry_run=true)\` 预演父级调整，确认静止姿态和绘制顺序后提交。单一元素的遮挡、路径或属性用 \`patch_layer\` 调整。透视、风格或拓扑大改用 \`generation=reserve\` + \`link_from: { from_id: NODE }\` 在原板旁建对照稿。

**冻结护栏**。用户确认定版后，\`push\` 传 \`node_id\` 与 \`freeze_base: true\` 将当前 SHA-256 保存到 \`baseFrozenHash\`。解冻传 \`freeze_base: false\`。冻结后的整板正文变化返回 \`409 BASE_FROZEN\` 和 \`recommendedActions\`。相同字节、仅改标题、封面、冻结状态或仅改 Spec 均可继续提交。微创保留原冻结哈希，\`baseFrozenDrift: true\` 时先渲染静止和极限帧，用户确认后再同步冻结基线。只有用户明确同意原地整板重画时才在正常返修完成请求中使用 \`allow_frozen_base_overwrite: true\`。CLI 对应 \`--allow-frozen-base-overwrite=true\`。

以下命令中的 SCOPE 用已确认的 \`--target-dir PATH\` 或 \`--standalone\` 替换。每次写入可携带最新 \`--expected-revision N\`；微创还可带 \`--base-content-hash HASH\`。

\`\`\`sh
taptap-maker svg inspect SCOPE --canvas-id ID --node-id NODE --geometry=true --layer-ids arm --neighbors=true --json
taptap-maker svg set-pivots SCOPE --canvas-id ID --node-id NODE --edits pivots.json --json
taptap-maker svg reparent-layer SCOPE --canvas-id ID --node-id NODE --request parent.json --preview=true --json
taptap-maker svg patch-layer SCOPE --canvas-id ID --node-id NODE --layer-id arm --replace-file arm.svg --geometry=true --json
taptap-maker svg update SCOPE --canvas-id ID --node-id NODE --freeze-base=true --json
taptap-maker svg update SCOPE --canvas-id ID --node-id NODE --spec motion.spec.json --json
\`\`\`

\`pivots.json\` 示例 \`[{"layerId":"arm","space":"root","point":[42,28]}]\`，\`space\` 也可为 \`local\`，\`point:null\` 清除枢轴。\`parent.json\` 示例 \`{"layerId":"arm","parentId":"body"}\`，去掉 \`--preview=true\` 后才提交。\`--replace-file\` 只接收待替换的单个 SVG 元素。解冻用 \`--unfreeze-base=true\`。

**5 类 11 属性**仍用 \`SvgAssetSpec.schema: 1\`。\`timeline.tracks\` 每条含唯一 \`id\`、\`kind\`、\`property\`、\`targetId\` 和递增毫秒 \`keys[].atMs\`。首批优先刚体 \`transform.pose\` 与显隐、透明度，保留现有 Spec 字段和原生动画。

| kind | property |
| --- | --- |
| \`transform\` | \`pose\`，可用 \`translate\`、\`rotateDeg\`、\`scale\`。旋转缩放读取已有枢轴 |
| \`appearance\` | \`visibility\`、\`opacity\`、\`frameSwap\`（另填 \`frameIds\`） |
| \`trimPath\` | \`strokeProgress\` |
| \`paint\` | \`fill\`、\`stroke\`、\`glowIntensity\`（另填 \`glowLayerId\`） |
| \`clipMask\` | \`clipPath\`、\`mask\`、\`affineClip\`（用 \`controlId\` 指向已有仿射裁剪滑杆，省略 \`targetId\`） |

\`\`\`json
{"schema":1,"controls":[],"timeline":{"durationMs":600,"segments":[{"id":"sway","label":"摆动","startMs":0,"endMs":600,"loop":true}],"tracks":[{"id":"arm-sway","kind":"transform","property":"pose","targetId":"arm","keys":[{"atMs":0,"value":{"rotateDeg":0}},{"atMs":300,"value":{"rotateDeg":8}},{"atMs":600,"value":{"rotateDeg":0}}]}]}}
\`\`\`

动效更新用 MCP \`action="push", node_id, spec\` 或 CLI \`update --spec\`，省略 SVG 内容。保留 CSS/SMIL 作者动画。同一元素的同一属性仅保留一个驱动来源，若出现 \`TRACK_PROPERTY_CONFLICT\`，按诊断更换目标或驱动属性。

**时间轴待办**。\`context\` 和 \`inspect\` 的 \`pendingReviews\` 会带上 \`timelineTarget\`（\`trackIds\`、可选 \`atMs\` / \`rangeMs\`、\`segmentId\` 和 \`intent\`）。先用 \`inspect(include_geometry=true)\` 读同一画板的几何和当前 Spec，按用户选的轨道和时间修改 \`spec.timeline.tracks\`。调用 \`push(node_id, spec, review_id)\` 并用 \`summary\` 简述调整，省略 SVG 内容。CLI 可用 \`svg update SCOPE --canvas-id ID --node-id NODE --spec SPEC.json --review-id REVIEW --summary TEXT --json\`。该提交直接将待办置为 \`revised\`，包括已冻结底稿。\`approved\` 由用户终审。

**交付**。先用 \`svg render --time-ms\` 核对静止和极限帧。Web 独立预览用 \`svg bake SCOPE --canvas-id ID --node-id NODE --profile web-css --segment-id sway --json\`，读取返回的单文件 \`svg\` 和 \`diagnostics\`。UrhoX 游戏用 \`svg export-urhox-sprite --target-dir PATH --canvas-id ID --node-id NODE --to assets/sprites/asset --segment-ids sway --fps 30 --json\`，交付 PNG、动画索引与资源元数据。MCP 对应 \`bake\`（\`profile: "web-css"\`）和 \`export_urhox_sprite\`（\`asset_dir\`、可选 \`segment_ids\` 和 \`fps\`）。

## 5. 图片卡占位、外部回传与多 Agent 并发

**发现待回填图片任务**。\`context\` 与 \`inspect\` 返回 \`activeAgents\` 与 \`pendingImageJobs\`，可读取用户在画布内新建或画圈圈选（含 \`maskBbox\` / \`prompt\` / \`sourceItemId\`）的待回填图片待办。

**占位与原位回传**。外部生图/修图 Agent 通过 MCP \`maker_svg_canvas\` 的 \`reserve_image\` 先占位（可附 \`agent_id\`、\`prompt\`、\`operation\`、\`source_item_id\`、\`aspect_ratio\`、\`mask_bbox\`、\`link_from\`），拿到 \`item_id\`、\`attempt_id\` 与回执建议后执行外部生图，再用 \`push_image\` 传 \`item_id\`、\`attempt_id\`、\`expected_revision\` 及本地 \`file_path\`（或 \`data_base64\` + \`mime_type\`，支持 PNG/JPEG/WebP/GIF，≤12 MiB）原位回填。失败调 \`fail_image\`，仅停止本地等待调 \`cancel_image\`。

**安全与并发边界**。MCP 图片卡槽操作只写本机画布、不自动触发付费生图；HTTP 直调 \`POST /canvases/:id/images/generate\` 需显式传 \`confirmed: true\`，响应返回 \`remoteStatus: "unknown"\` 或网络中断时严禁盲目重放。多 Agent 并行操作不同画板或图片卡时，后端自动执行无冲突合并并保留 \`attempt_id\` 与版本保护。
`;

export const iframeStageAuthoringSteps = [
  '写页面前先查看原项目中最接近的界面，优先复用已有组件、文案和交互。新建页面也沿用项目的字体、间距、配色和控件状态，以原项目界面为视觉标准。',
  '需要新建资产列表、试射舞台和参数检查器这类复杂验收台时，默认用 React 组织交互。让列表选中态、舞台当前资产和检查器参数同步，打开即可看清选中了什么、主要操作在哪、哪些参数可调。',
  '把发布产物构建为可随画布分享的单文件 `index.html`，只内联运行所需的 JS 和 CSS。通过 Maker 初始化下发的画板绑定定位当前资产，再用 `maker:request-svg` 读取真实 SVG。',
  '交付前在 Maker 里安装并打开验收台，用实际绑定的画板试一遍切换资产、播放或试射、修改参数。缩放窗口并检查封面，确认主要操作和检查器在实际尺寸下清晰可用。',
] as const;

import {
  SVG_BOARD_CONTRACT_GUIDANCE,
  SVG_BOARD_CONTRACT_PRESETS,
  SVG_BOARD_SOURCE_RULES,
} from './workflowGuidance.js';

export const pluginSdk = `# 技术规范 · iframe 扩展与验收台协议

运行 \`taptap-maker svg capabilities --json\` 查看参数与消息摘要。安装插件用 \`taptap-maker svg plugin push --standalone --canvas-id ID --dir FOLDER --bind-stage --json\`，项目画布改用 \`--target-dir PATH\`。已有舞台可用 \`--stage-id ID\` 定位。

读取方式：CLI \`taptap-maker svg guides --id iframe-plugin-sdk --json\` · HTTP \`GET /api/svg-editor/guides\`（项目模式 \`/api/projects/:projectId/svg-editor/guides\`）。

仅在用户明确要求验收台，或原生画板和 \`svg compose\` 无法满足持续输入、实时求解或独立跨资产状态时采用本协议。头发轻摆、眼球位置、眨眼、表情预设和短片段优先用原画板的 \`SvgAssetSpec\` 和右侧「验收」面板。插件是预览工具，不自动改写游戏配置。

## 写页面前读｜验收台制作提示词

${iframeStageAuthoringSteps.map((step, index) => `${index + 1}. ${step}`).join('\n')}

## 1. 安装与绑定

在宿主调用 \`PUT <base>/canvases/<canvasId>/plugins/<pluginId>\`，使用 \`Content-Type: application/json\`。独立模式 base 为 \`/api/svg-editor\`，项目模式为 \`/api/projects/<projectId>/svg-editor\`。不要在 iframe 里调用安装接口或直接改磁盘。

~~~json
{
  "id": "motion-review",
  "name": "动作验收",
  "version": "1.0.0",
  "entry": "index.html",
  "files": {
    "index.html": "<!doctype html><meta charset=utf-8><p>动作验收</p>"
  }
}
~~~

\`id\` 与路由一致，\`entry\` 指向包内 HTML。包上限 2 MiB；路径用正斜杠，不用绝对路径或上级路径。包内可放 HTML、JS、CSS、JSON、SVG、TXT；不依赖 CDN、开发服务器或凭证。安装回执为 \`{ plugin }\`。在目标画布创建「画布内嵌 iframe 扩展插件」卡片，并核对绑定的包；舞台契约为 \`spec.sceneType: "plugin-iframe"\`、\`spec.pluginId\` 与 \`spec.pluginEntry\`。如有多个插件，不把第一个包当作目标。

## 2. 消息契约

所有消息顶层包含 \`{ protocol: "maker-svg-canvas-v1", type, stageId }\`。仅通过宿主受控静态路由加载的已安装画布插件（\`sceneType: "plugin-iframe"\`，无 HTTP 重定向）可接入画布数据桥接；\`custom-url\` 仅作沙箱预览，不签发 \`launchToken\` 且不授予画布数据访问权限。插件从 URL 查询参数取舞台 ID，并从初始 URL fragment 取唯一一次性 \`makerLaunch\` 凭证；创建 \`new MessageChannel()\`，先在 \`channel.port1\` 上绑定 \`onmessage\`，再通过 \`parent.postMessage({ protocol, type: "maker:ready", stageId, launchToken }, "*", [channel.port2])\` 完成一次性安全握手。宿主仅在校验受控入口 \`launchToken\` 与 \`MessagePort\` 成功后通过该端口下发 \`maker:init\` 及后续全部消息，不再向 \`WindowProxy\` 使用 \`"*"\` 发送敏感数据；页面跳转或二次握手会立即撤销端口。不要访问父 DOM 或在消息中传密钥；只打开可信的插件包。

| 方向 | 类型 | 额外字段与行为 |
| --- | --- | --- |
| 插件 → 宿主 | \`maker:ready\` | 首次握手携带初始 URL fragment 中的 \`launchToken\` 并经 \`parent.postMessage(..., "*", [port2])\` 移交 \`MessagePort\`。 |
| 宿主 → 插件 | \`maker:init\` | \`{ canvasId, artboards, hostCapabilities, spec, mode, theme, bundleVersion?, hotReloadState? }\`。\`mode\` 为 \`cover\` 或 \`modal\`，\`theme\` 为 \`light\` 或 \`dark\`；热更新重载时会附带上次快照的 \`hotReloadState\` 以便原地恢复播放帧/视角/参数。 |
| 宿主 → 插件 | \`maker:canvas-updated\` | \`{ canvasId, artboards, hostCapabilities, spec, bundleVersion? }\`。同 ID 的内容也可能变更；必要时重新请求。 |
| 宿主 → 插件 | \`maker:prepare-reload\` | \`{ nextBundleVersion }\`。同插件包版本更新触发 HMR 前下发，宿主最多等待 180ms 接收插件回传的 \`maker:state-snapshot\`，再以新版 \`?v=<hash>\` 重载 iframe。 |
| 插件 → 宿主 | \`maker:state-snapshot\` | \`{ state }\`。响应 \`maker:prepare-reload\` 回传当前播放时刻、动作模式、视角缩放等可序列化状态，重载后经 \`maker:init.hotReloadState\` 原样还给插件。 |
| 插件 → 宿主 | \`maker:request-svg\` | \`{ requestId, nodeId, format? }\`，只请求当前画布已绑定节点。传 \`format: "runtime"\` 返回与原生编辑器一致的净化和作用域 SVG。 |
| 宿主 → 插件 | \`maker:svg-response\` | \`{ requestId, nodeId, ok: true, svg, spec, mutationRevision, contentHash, reviewState }\` 或 \`{ requestId, nodeId, ok: false, error }\`。核对请求，忽略过时结果。 |
| 宿主 → 插件 | \`maker:lifecycle\` | \`{ active, mode? }\`。\`active\` 只表示舞台是否在前台可见（\`spec.autoPlay\` 只控制初始播放状态，不影响手动播放）；最小化、隐藏或关闭时下发 \`active: false\`，应立刻停止 RAF 与计时器。 |
| 宿主 → 插件 | \`maker:theme-changed\` | \`{ theme }\`（\`light\` 或 \`dark\`）。宿主切换明暗主题时实时下发，跟随宿主主题的插件应立即刷新外观。 |
| 插件 → 宿主 | \`maker:save-spec\` | \`{ patch: { pluginState } }\`（仅当前打开的大窗验收台生效）。宿主仅接受 \`pluginState\` 序列化对象并按一级键合并，嵌套值整体替换；\`title\`、\`boundNodeIds\`、\`background\` 由宿主配置面板管理。明确保存时发送，不要每帧发送。 |
| 插件 → 宿主 | \`maker:pin-feedback\` | \`{ xPct?, yPct?, targetId?, ancestorChain?, animState?, params?, note? }\`（须为合法 JSON 对象且 ≤32 KiB）。宿主自动补充权威 \`canvasId\`/\`stageId\`/\`pluginId\` 生成精简「指哪改哪」指令并复制到剪贴板。 |
| 插件 → 宿主 | \`maker:knobs-commit\` | \`{ params, note? }\`（须为合法 JSON 对象且 ≤32 KiB）。将用户在插件中调定的一组实时参数锁为给 AI 固化代码的精准指令。 |
| 插件 → 宿主 | \`maker:open-modal\` | 请求打开大画幅验收，不依赖可选标题或消息覆盖。 |
| 插件 → 宿主 | \`maker:toast\` | \`{ message }\`，显示简短提示；不依赖提示级别改变样式。 |

验收台卡片闲置时显示初始化后的静态封面。点卡片「播放」以 \`cover\` 模式挂载 iframe，点「打开验收台」以 \`modal\` 模式打开。两种播放共用一个活动 iframe 槽。大窗最小化时暂停并收起到左下胶囊。\`artboards\` 是画板索引，每项有 \`id\` 和 \`title\`，不是 SVG 原文。通过 \`maker:request-svg\` 读取原文，用 \`DOMParser\` 分析节点和枢轴，不把原始 XML 插入可执行 DOM。\`spec.pluginState\` 存项目私有值；不依赖开发版本支持的额外写回字段，也不依赖完整画布文档。即时回传不代表已落盘，刷新后回读确认。

宿主能力为 \`board-spec-v1\`、\`board-review-state\`、\`incremental-node-updates\`、\`board-runtime-v1\`、\`controlled-board-writeback\`、\`dynamic-stage-binding\`。\`maker:node-updated\` 带 \`{ nodeId, mutationRevision, contentHash, changed, artboard }\`，其中 \`changed\` 可包含 \`svg\`、\`spec\`、\`review\`、\`meta\`，绑定集合仍以 \`maker:canvas-updated\` 为准。画板索引还包含 \`assetKind\`、\`tags\`、\`mutationRevision\`、\`contentHash\`、\`hasTimeline\`、\`animationIds\`、\`reviewState\`。审校直接汇总原生评审章。

用 \`taptap-maker svg plugin init --dir <dir>\` 生成 React + TypeScript + Vite 单文件脚手架。从 \`maker:request-svg\` 传入 \`format: "runtime"\`，在**可见**的舞台容器中把返回的 SVG、Spec 和画板 ID 交给官方 \`MakerSvgBoardRuntime.mountBoard\`（确保挂载时捕获 CSS 动画），再用 \`play\`、\`pause\`、\`seek\`、\`advance\`、\`selectAnimation\`、\`selectSegment\`、\`setControls\`、\`dispose\` 驱动。浏览器脚本路径为 \`/api/maker/svg/runtime/svg-board-runtime.js\`。

\`maker:commit-board-anchors\` 请求包含 \`{ requestId, nodeId, expectedMutationRevision, expectedContentHash?, anchors: [{ layerId, name?, point }], note? }\`，名称省略或为 \`pivot\` 时写入 \`data-pivot\`，其余合法名称写入 \`data-anchor-<name>\`。\`maker:patch-board-meta\` 请求包含 \`{ requestId, nodeId, expectedMutationRevision, expectedContentHash?, patch: { tags?, assetKind?, controlDefaults? }, note? }\`。\`expectedMutationRevision\` 必须取自当前大窗最近一次成功 \`maker:svg-response\`；两者只在大窗经宿主确认后更新画板，结果为 \`maker:writeback-result\`（\`{ requestId, nodeId, ok, cancelled?, mutationRevision?, error? }\`），若确认期间版本、插件身份或绑定变化则返回错误，插件应重新读取后再计算。舞台预览参数独立保留，游戏工程同步经交付流程完成。

动态绑定配置使用 \`bindingRule.mode = "dynamic"\`，匹配分类 **或** 标签，与显式加入取并集，显式排除优先。手动模式沿用 \`boundNodeIds\`。

${SVG_BOARD_SOURCE_RULES.map((rule) => '- ' + rule).join('\n')}

## 3. 最小可运行入口

把以下代码作为 \`files["index.html"]\` 的完整内容。它以图片方式静态预览第一张画板，只有工作态可保存，未运行 RAF。

~~~html
<!doctype html>
<meta charset="utf-8">
<img id="art" alt="画板预览" style="max-width:100%;max-height:240px">
<button id="save" disabled>保存</button>
<p id="status" role="status"></p>
<script>
const protocol = 'maker-svg-canvas-v1';
const stageId = new URLSearchParams(location.search).get('stageId');
const launchToken = new URLSearchParams(location.hash.replace(/^#/, '')).get('makerLaunch') || '';
const art = document.querySelector('#art');
const save = document.querySelector('#save');
const status = document.querySelector('#status');
const channel = new MessageChannel();
const port = channel.port1;
let canvasId, request, sequence = 0;
const send = (type, fields = {}) =>
  port.postMessage({ protocol, type, stageId, ...fields });
port.onmessage = ({ data }) => {
  if (data?.protocol !== protocol || data.stageId !== stageId) return;
  if (data.type === 'maker:init' || (canvasId && data.type === 'maker:canvas-updated')) {
    if (canvasId && data.canvasId !== canvasId) return;
    canvasId = data.canvasId;
    const nodeId = data.artboards?.[0]?.id;
    art.removeAttribute('src');
    status.textContent = nodeId ? '正在读取画板' : '当前画布没有 SVG';
    request = nodeId ? { nodeId, requestId: String(++sequence) } : null;
    if (request) send('maker:request-svg', request);
  } else if (canvasId && data.type === 'maker:lifecycle') {
    save.disabled = data.active !== true;
  } else if (data.type === 'maker:svg-response' && request &&
             data.requestId === request.requestId && data.nodeId === request.nodeId) {
    status.textContent = data.ok ? '' : data.error;
    if (data.ok) art.src = 'data:image/svg+xml,' + encodeURIComponent(data.svg);
  }
};
save.onclick = () => send('maker:save-spec', { patch: { pluginState: { zoom: 1 } } });
if (stageId && parent !== window) {
  parent.postMessage({ protocol, type: 'maker:ready', stageId, launchToken }, '*', [channel.port2]);
}
</script>
~~~

## 4. 复制、分享与验收

- 选中舞台和它依赖的素材后跨画布复制，或导出包含 SVG、参考图和画布级插件的 \`.smc\` 再导入。资源须随包携带；外接网址不会变成离线插件。
- 使用新实例下发的 ID 和 \`artboards\`，不要硬编码源画布 ID。宿主只重映射认识的引用字段，例如 \`spec.boundNodeIds\`；私有状态里的任意 ID 不会自动重映射。复制或导入后复核绑定和状态。
- 验证静止封面、工作态交互、回到封面时停帧、换 SVG 后的实际渲染，以及刷新后的参数回读。游戏端另做坐标、时序和动作等效验证。`;

export const assetFoundationGuide = `# 制作规范 · 通用高质量纯矢量 SVG 资产与提示词规范

## 通用画板契约预设

${Object.entries(SVG_BOARD_CONTRACT_PRESETS)
  .map(
    ([kind, preset]) =>
      '- ' +
      kind +
      '：图层 ' +
      preset.layers.join(' / ') +
      '，锚点 ' +
      preset.anchors.join(' / ') +
      '，片段 ' +
      preset.clips.join(' / ') +
      '，控件 ' +
      preset.controls.join(' / ')
  )
  .join('\n')}

${SVG_BOARD_CONTRACT_GUIDANCE.map((rule) => '- ' + rule).join('\n')}

面向所有 2D 纯矢量 SVG 资产（角色、道具、武器、场景、UI、徽标与动效元件）的通用母规范，引擎中立，既可作为 AI 制作底线约束，也可按第四节骨架直接组织高质量制作提示词。细分品类可叠加对应的专项制作规范（如 \`svg-character-rig-studio\`、\`svg-prop-weapon-studio\`）。

读取方式：CLI \`taptap-maker svg guides --id svg-asset-foundation --json\` · HTTP \`GET /api/svg-editor/guides\`（项目模式 \`/api/projects/:projectId/svg-editor/guides\`）。

---

## 一、五条通用铁律

1. **严格纯矢量，严禁位图与自动描边倾倒**：全部结构使用干净的语义化 SVG 路径（\`path / rect / circle / ellipse / polygon\`）与 \`<g>\` 分组。严禁嵌入 \`<image>\`、抠图贴片、底层藏原图，或把自动描边产生的数百条碎路径直接作为成品。
2. **先定锚与同画风范本对齐，局部修改保留原结构**：
   - 有参考图时，先对齐画幅比例、大剪影、展开角/关键姿态与主色板，如实报告实测比例（被遮挡或透视仅可估算时明确标注不确定性），不靠堆砌碎线掩盖轮廓不准。
   - **同画风 Few-shot 定锚**：当前画布或同系列已存在验收通过的范本时，开工前先读取该范本的 \`.svg\` 与 \`.spec.json\`，对齐描边层级、明暗语言、图层命名与 Spec 结构，防止同系列画风飘移。
   - 局部返修保留原图图层结构与未涉及路径；要求旋转部件时基于原路径刚性回转，不重绘、不拉伸变形。
3. **语义化可动拆层 + 精确 \`data-pivot\` + 运动安全区**：
   - 全资产包裹在统一语义根组（如 \`<g id="asset_root" data-label="资产整体" data-pivot="cx,cy">\`）中，\`viewBox\` 四周为呼吸、摆动、挥击、展开、飘带/发丝或分离件预留足够运动安全区，确保极限帧零裁切。
   - 每个独立语义部件使用稳定唯一 \`id\`（\`[a-z][a-zA-Z0-9_-]*\`，**严禁包含 \`--\`**），并用中文 \`data-label\` 命名。
   - 凡需要旋转、摆动、展开或切换的部件，必须在独立 \`<g>\` 中补全被遮挡的底面闭合轮廓（伸入连接轴/关节下），并用 \`data-pivot="x,y"\` 贴紧真实连接点或旋转轴心，极限角度不脱节、不露缝。
4. **V2 声明式动效优先、零冲突与前台 60 FPS**：
   - 严禁依赖 \`<script>\`、\`on*\` 事件或 \`<foreignObject>\`（预览安全策略会自动剥离）。
   - 动效优先使用标准 \`SvgAssetSpec\`（\`schema: 1\`、\`timeline.fps: 60\`）中的 **V2 \`timeline.tracks\`**（\`transform.pose\`、\`appearance.opacity\`、\`appearance.visibility\` 等）驱动，不要与同一元素的 CSS/SMIL 动画驱动同一属性（避免 \`TRACK_PROPERTY_CONFLICT\`）；仅静态资产或纯单文件 Web 预览需要时使用 CSS/SMIL 并声明毫秒制 \`timeline.segments\`。
   - **无缝循环与力学因果**：循环片段（\`loop: true\`，如待机）必须首尾关键帧严格闭合（\`startMs === endMs\`），并在中段设置明确波峰与部件错相呼应，避免 \`DEAD_ANIMATION_ZERO_MOTION\`；一次性动作遵循「预备（Anticipation）→ 发力/爆发（Action）→ 余韵回弹（Follow-through）」三段因果。
   - **验收控件清晰分组**：在 \`spec.controls\` 中按「动作预览」（\`action\` 触发各片段）与「部件显隐/状态验收」（\`toggle\` / \`select\` / \`range\`）分组提供中文可读控件，严禁与 \`timeline.tracks\` 产生属性冲突。
   - 优先使用 \`transform\`、\`opacity\`、\`stroke-dashoffset\` 与多层线性/径向矢量渐变实现光晕、硬边高光切片与阴影；**禁止在持续动画图层上叠加 \`feGaussianBlur\` 等重 SVG 滤镜或大面积高频重绘遮罩**。
5. **零错零警校验 + 真实渲染视觉验收是唯一通过门禁**：
   - 带动画或 Spec 的资产必须通过 \`svg validate --file <asset.svg> --spec <asset.spec.json> --profile animated --json\`，静态分层资产通过对应 \`--profile static|layered|rigged\`，以 **\`ok: true\`、\`errorCount === 0\` 且 \`warnCount === 0\`** 为硬门槛。
   - 校验通过不等于画面合格；必须用 \`svg snapshot-diff\`（或 \`svg render\`）输出关键时刻对比图并**亲自查看渲染图**，确认造型还原度、轴心贴合、无露缝、无裁切后再交付。

---

## 二、标准文档骨架与元数据约定

~~~xml
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <!-- 线性/径向渐变、裁剪路径、复用图形；ID 简洁唯一，不与其他画板冲突 -->
  </defs>
  <g id="asset_root" data-label="资产整体" data-pivot="256,256">
    <g id="shadow" data-label="接触阴影">...</g>
    <g id="base_body" data-label="主体结构">...</g>
    <g id="movable_part" data-label="可动部件" data-pivot="256,180">...</g>
    <g id="detail_trim" data-label="细节与高光">...</g>
    <g id="fx_layer" data-label="特效层">...</g>
  </g>
</svg>
~~~

- **初始隐藏状态图层**：凡设置 \`display="none"\` 或初始隐藏的变体层，必须在 \`spec.controls\` 中绑定 \`select\` / \`toggle\` 控制，避免 \`UNREACHABLE_HIDDEN_LAYER\`。
- **封面帧友好**：入场动画若第 \`0 ms\` 为全透明或极小缩放，需确保中段帧（或明确的时间轴主态）具有完整可读的主体轮廓，方便画布自动抽取封面。

---

## 三、Maker SVG Canvas 制作与验收闭环

1. **读现场与同系列范本**：\`taptap-maker svg inspect --canvas-id <id> --json\`（项目画布传 \`--target-dir <路径>\`，独立画布传 \`--standalone\`），确认已有画板、参考图、批注，并优先读取同画布已有高分同系列画板作为画风与 Spec 范本。
2. **硬校验（零错零警）**：动效资产运行 \`taptap-maker svg validate --file <asset.svg> --spec <asset.spec.json> --profile animated --json\`，要求 \`ok: true\`、\`errorCount === 0\` 且 \`warnCount === 0\`（清零 \`DISLOCATED_PIVOT\`、\`HEAVY_SVG_EFFECT\`、\`UNREACHABLE_HIDDEN_LAYER\`、\`TRACK_PROPERTY_CONFLICT\`、\`DEAD_ANIMATION_ZERO_MOTION\`、\`ANIMATED_SVG_NO_TIMELINE\` 等）。
3. **写画布与串联**：新建先 \`svg push --placeholder\` 占位再用 \`svg update --node-id <nodeId> --complete-placeholder\` 原地填入；修改既有画板走 \`--repair begin\` / \`--repair complete\`（或微创 \`patch_layer\` / \`set_pivots\`）原地更新，不制造重复副本；多阶形态或演化关系用 \`svg link --from <idA> --to <idB> --from-side right --to-side left --label "<关系>"\` 串联。
4. **看实图与多时刻对比**：多帧验收或改前/改后对比优先使用原生 \`taptap-maker svg snapshot-diff\` 或 MCP \`maker_svg_canvas(action="snapshot_diff")\`（最多 8 个时间戳、支持归一化 \`crop\` 局部放大与 \`--push-as-image-card=true\` 直接落画布图片卡），至少核对「静止 \`0ms\` / 待机波峰 / 动作极限 / 爆发或交互态」，并**亲自查看渲染图**；发现轴心偏离、露缝或裁切时立即原地返修。单帧精查可用 \`svg render --time-ms <ms> --set <param>=<val>\`；插件迭代可用 \`svg plugin watch --dir <源码目录>\`。
5. **诚实汇报**：交付时汇报画板 ID、校验统计（\`errorCount / warnCount\`）、渲染对比图路径、视觉自检结论与未覆盖边界。

---

## 四、通用高质量制作提示词骨架（跨品类可直接套用）

组织角色、道具、武器、场景或 UI 的单轮/批量制作提示词时，按以下五段写齐即可获得稳定高保真输出：

1. **环境与画板目标**：明确作用域（\`--target-dir <项目路径>\` 或 \`--standalone\`）、画布 ID、参考图位置、已预留占位画板 \`nodeId\`（原地 \`--complete-placeholder\` 不新建重复画板）与本地输出文件约定。
2. **必读规范与同画风范本**：指定先读 \`canvas-handbook\` + \`svg-asset-foundation\` + 对应品类规范（角色/道具武器/场景/UI），并指向**同画布 1 份已完成的高分同系列 \`.svg\` 与 \`.spec.json\`** 锚定描边、配色与 Spec 风格。
3. **纯矢量造型还原与逐层拆分清单**：列出必须还原的剪影/比例/材质层次、禁项（禁位图/脚本/重滤镜/\`--\`），明确根容器 \`data-pivot\`、\`viewBox\` 运动安全区，并逐一列出可动部件的独立 \`<g>\`、遮挡底面补全与精确 \`data-pivot\` 落点。
4. **V2 动效片段与右侧验收控件**：要求用 \`SvgAssetSpec\`（\`schema: 1\`, \`fps: 60\`）的 V2 \`timeline.tracks\` 驱动，写清各动作分段毫秒区间（循环态首尾闭合 + 中段波峰防 \`DEAD_ANIMATION_ZERO_MOTION\`；一次性演出三段力学因果）以及「动作预览」+「部件显隐/状态验收」控件清单（禁 \`TRACK_PROPERTY_CONFLICT\`）。
5. **硬验收与交付门禁**：明确要求 \`svg validate --spec ... --profile animated --json\` 达到 \`errorCount === 0\` 且 \`warnCount === 0\`、原地回填与 \`svg link\` 串联、用 \`svg snapshot-diff\` 输出关键 4 时刻对比图并**自己看图自检**（有问题原地 \`--repair\` 修至满意），最后汇报画板 ID、校验结果与对比图路径。`;

export const characterRigStudio = `# 制作规范 · SVG Character Rig Studio（角色与骨骼绑定）

面向 2D 分层纯矢量 SVG 角色的完整制作、绑定、表情眨眼、服装分层、次级物理、步态与多 Agent 编排规范（引擎中立，可直接接入 Maker SVG Canvas 与各游戏引擎）。不用于 3D 建模、纯位图精灵或单张概念立绘。

读取方式：CLI \`taptap-maker svg guides --id svg-character-rig-studio --json\` · HTTP \`GET /api/svg-editor/guides\`（项目模式 \`/api/projects/:projectId/svg-editor/guides\`）。

---

## 一、六条不可违反的铁律

1. **纯分层 SVG，严禁嵌入位图**：脸部、发束、衣片、四肢全部使用干净的矢量路径与 \`<g>\` 层级。严禁嵌 \`<image>\`、抠图贴片或底层藏原图截图。任何 \`id\` **不得包含 \`--\`**（保留给 \`group--part\` 组合显隐键）。
2. **单一权威数据源**：预览、验收台与游戏运行读取同一份 SVG 锚点、骨骼配置和发布参数 JSON；新增字段对旧 JSON 优雅降级；QA 期间不得污染已发布配置。
3. **客观头身比命名**：用实测 \`角色总高 ÷ 头高\`（头顶以头部本体为准，不含竖起呆毛和头饰）与结构功能命名体型预设（如 \`1.5 头身 · 袖珍大头\`、\`2.1 头身 · 紧凑Q版\`、\`2.6 头身 · 标准Q版\`），不拿无关游戏名当标签。基于参考图制作时必须同时报告参考角色与成品素体各是几头身。
4. **先锁头再做身体，一次只改一个区域**：头部剪影、发量体积和四分之三五官验收通过后立即锁定；后续做表情、服装、步态或武器挂点时严禁改动画好的头部基础几何。
5. **眼睑遮罩绝不压扁虹膜**：半睁表情与眨眼只移动上下眼睑曲线并裁剪开口，严禁对虹膜、瞳孔或高光做纵向 \`scaleY\` 挤压。
6. **真实渲染视觉验收是唯一通过门禁**：静态校验或编译通过不等于画面合格，必须实际检查多倍率渲染帧（\`2.4×\`、\`4×\`、\`1×\` 与 \`0.25×\` 慢放）后再推进下一阶段。

---

## 二、八阶段迭代流水线与阻塞门禁

严格按顺序推进；当前阶段门禁未通过前不得跳级：

| 阶段 | 目标 | 阻塞门禁（必须满足） |
| :--- | :--- | :--- |
| **Stage 0 · 定锚与规格** | 锁定参考图、实测头身比、色板与标志性剪影部件。 | 用户确认视觉目标；方向被拒立即停下重定，不擅自换风格。 |
| **Stage 1 · 空白素体接入** | 建立客观体型配置、无五官素体、可折叠图层树、左右镜像/转身与武器挂槽。 | 各组/部件独立显隐且不丢子选择；左右翻转与挂槽 0 报错。 |
| **Stage 2 · 头部与 3/4 脸（锁头）** | 手绘后发/前发发束（标注 \`data-pivot\`）、3/4 脸型、汇聚视线、平齐眼轴与默认表情。 | \`hairW/faceW ≈ 1.54–1.56×\`，头顶留蓬松发量（颅顶上浮 \`14%–24%\`），近/远眼宽比 \`~1.36:1\`；**用户确认后锁头**。 |
| **Stage 3 · 仿射眨眼与 7 表情** | 在同一画板通过 \`select\`、\`affine-clip\` 和 \`auto-pulse\` 实现 \`default / smile / focus / excited / shy / hit / sleepy\` 与眼睑裁剪眨眼。 | 眼白标注 \`data-seal\`（开口自上往下 \`65%–75%\`）；虹膜零压扁；手绘 \`smile (⌒ ⌒)\` / \`hit (> <)\` / 闭眼 \`76%–95%\` 淡入；闭眼表情禁自动眨眼；\`2.4×\` 检查 \`25/40/55/65/76/84/92/100%\` 帧。 |
| **Stage 4 · 独立服装分层** | 先隐藏头、发、肤色与腿，在纯背景上 \`4×\` 逐层验证服装，再合回整角。 | \`4×\` 纯衣层清晰（内搭/短裤 → 前襟不越肩峰 → 袖子/袖膛前后分层 → 后摆不跨裆）；合体后复核头颈接缝与双朝向。 |
| **Stage 5 · 次级轻摆与按需物理** | 静态微风、发束/飘带轻摆优先用各层 \`data-pivot\` 和原生 \`pivot-sway\` 开关。只有明确需要碰撞、惯性反馈或连续外部状态时才做真实弹簧求解。 | 胸腔主导摆动带动颈部、头部与后发同相继承再轻跟；发饰绑定父发束枢轴；像素差分确认发束独立运动；关闭轻摆可回到静态原稿。 |
| **Stage 6 · 真实步态、变速与后退** | 共享位移引擎（\`0.50–5.00×\` 真实位移）、支撑脚贴地锁定、停步回正与持枪/持械后退步。 | \`1×\` 与 \`0.25×\` 无滑步、中段支撑腿不蹲走、收步依次归位；\`1×/5×\` 空手与持械位移一致；后退步交替提脚不拉长小腿。 |
| **Stage 7 · 武器挂载与交付** | 胸枢轴挂持武器与前下握点偏移，统一绘制层级与单一数据源同步。 | 绘制顺序严格为 \`整角 → 武器 → 近手 → 特效\`（绝不让头/发盖住武器）；\`2×\` 瞄准时双眼清晰可读；纯 SVG / manifest 交付校验通过。 |

---

## 三、多 Agent 零冲突编排（Orca / 并行 Worker）

多人/多 Worker 协作时按角色隔离文件边界，单 Agent 则按同样 DAG 顺序执行：

| 角色 | 独占职责与文件边界 | 禁止行为 |
| :--- | :--- | :--- |
| **Lead（统筹与集成）** | Stage 0 定锚、画布目录/配置/合层装配（\`svg compose\`）、Stage 7 武器挂载、视觉终审与最终交付。 | 不跳过 Stage 0/2 用户确认；不把编译/校验通过当视觉通过。 |
| **Artist（SVG 美术、表情与服装）** | 仅改角色头/脸/发/衣 SVG 画板与外观适配（Stage 2、3、4）。 | 不碰步态/物理/运动代码；Stage 3/4 不改已锁头型。 |
| **Animator（动作绑定、IK、步态与弹簧）** | 仅改体型配置、原生动作 Spec 和时间轴，以及有需求时的 2-bone IK、步态/后退或弹簧运行时（Stage 1、5、6）。项目 iframe 限独立求解或状态联调。 | 不改 SVG 矢量路径几何或五官比例。 |

### 执行 DAG

~~~text
Phase A [Lead]      : Stage 0 — 锁定参考图、实测头身比、色板与特征清单 -> 用户确认
Phase B [Parallel]  : Animator -> Stage 1（素体骨骼 + 图层树 + 左右翻转 + 挂槽）
                      Artist   -> Stage 2（分层头部、发束 data-pivot、3/4 脸）
Phase C [Lead]      : 汇总 1+2 -> svg validate + 2.4x 放大实测 -> 用户锁头
Phase D [Parallel]  : Artist   -> Stage 3（眨眼 data-seal + 7 表情）-> Stage 4（4x 独立衣层 -> 整身）
                      Animator -> Stage 5（原生发丝/布料轻摆，按需真实求解）-> Stage 6（贴地步态 + 变速 + 后退）
Phase E [Lead]      : 合层装配（svg compose）+ Stage 7 武器挂持 + 全套慢放复核 -> 交付
~~~

### Worker 每次交接必报 4 项
1. 实际改动的精确文件 / \`canvasId\` / \`nodeId\` 与 \`contentHash\`（确认零越界）。
2. 关键实测数值（头身比、\`hairW/faceW\`、眼宽比、\`svg validate\` 结果等）。
3. 真实视觉自检证据（渲染分辨率、放大倍率、抽查帧或旋转角度、控制台 0 报错）。
4. 明确声明未改动其他画板、未篡改已发布配置，并如实列出未验证项。

---

## 四、SVG 分层、属性与标准绘制 Z 序

### 必备元数据属性与原生 \`affine-clip\` 硬契约
- \`id\`：稳定唯一 \`[a-z][a-zA-Z0-9_-]*\`，**禁止包含 \`--\`**。
- \`data-pivot="x,y"\`（或 \`"x y"\`）：局部 SVG 坐标下的枢轴锚点，贴紧发根或关节缝，防止摆动脱根。
- **平齐眼轴烘焙规则**：若参考图带歪头，做静态绑定头部与表情前必须把摆正旋转**直接烘焙进 SVG 路径坐标与 \`data-pivot\`**（使 \`y_near ≈ y_far\`、\`data-seal\` 近水平），不要只套外层 \`<g transform="rotate(...)">\`，否则画布 \`affine-clip\` 仍按倾斜 \`d\` 坐标斜切；动画中的歪头交由头部骨骼旋转驱动。
- **\`data-seal\` 4 段贝塞尔路径契约**：眼白路径（如 \`near-eye-white\` / \`far-eye-white\`）必须为严格 **4 段三次贝塞尔闭合路径**（\`M x0 y0 C ... C ... C ... C ... Z\`，前两段为上睑、后两段为下睑），标注 \`data-seal="sealL sealR"\`（位于眼框自上往下 \`65%–75%\`），用 \`<clipPath><use href="#..."/></clipPath>\` 裁剪虹膜与瞳孔；上睫毛作为眼睛组内直接 \`<path id="*-lash">\` 随上睑仿射下移，下眼线独立静止。
- \`data-label\` / \`data-view\`（\`front\`/\`back\`）/ \`data-hands\`（\`attached\`/\`float\`）：按需标注供检视器和引擎读取。

### 7 表情命名约定与扩展更多表情
- **默认 7 表情（自动对接 Canvas 内置预设）**：
  - 嘴部组命名为 \`mouth-default\`（默认应为**自然闭唇微笑**，张口笑放 \`mouth-smile\` / \`mouth-excited\`）、\`mouth-smile\`、\`mouth-focus\`、\`mouth-excited\`、\`mouth-shy\`、\`mouth-hit\`、\`mouth-sleepy\`；
  - 手绘闭眼组命名为 \`closed-eyes\`（直属子组含 \`*-smile\`、\`*-hit\`、\`*-blink\`，线条笔锋匹配原上睫毛分量），附加表情元件可用 \`*-star\`（兴奋星光）、\`*-hatch\`（害羞斜线）、\`*-tear\`（吃痛/犯困泪花）；
  - 未传显式 \`--spec\` 且满足以上命名与 \`data-seal\` 时，画布自动挂出「表情切换」「眼睑闭合」「自动眨眼」和「2.4× 脸部精查」。
- **新增表情和常用原生动效**：把 \`SvgAssetSpec\` 交付到同一画板，各控件用可读标签。用 \`select\` / \`toggle\` 切表情和显隐；发丝用贴发根的 \`data-pivot\` 配 \`pivot-sway\` toggle；眼球用带 \`translateX\` / \`translateY\` 的 \`transform\` slider；眼睑用 \`data-seal\` 配 \`affine-clip\` slider，再用 \`auto-pulse\` toggle 驱动该滑块自动眨眼。虹膜随眼球平移，闭合时由眼睑裁剪。
- **循环和短表情演出**：可用 SVG CSS / SMIL 播放眼冒爱心、流汗或受击震动等预设动效，也可声明 \`timeline.segments\`，用 \`action\` 绑定 \`targetSegmentId\`。用右侧「验收」看切换、拖杆和播放。只有需要实时读取外部指针/键盘、动态 IK/物理求解或独立跨资产状态时，才评估项目 iframe 并说明需要补足的能力。

### 标准 11 层绘制 Z 序
1. 地面接触阴影 → 2. 后发与背面发饰 → 3. 远侧手臂（在躯干后） → 4. 远侧腿与鞋 → 5. 躯干与分层服装（袖膛背面在手腕后、前袖面在手腕前） → 6. 近侧腿与鞋 → 7. 头部底形与面部（肤色 → 额影 → 渐变腮红 → 眉 → 眼 → 嘴） → 8. 前发（\`crown → sides → fringe\`；若需眼眉不被前发遮挡，可将眼眉或半透眉/睫毛置于前发之上，闭眼时平滑淡出） → 9. 武器本体（始终在整角头/发之前） → 10. 近侧手臂与近手（仅近手握持覆盖武器握把） → 11. 枪口焰/刀光/受击特效。

---

## 五、在 Maker SVG Canvas 中的操作闭环

1. 先核对当前画布、已有画板与同画风范本：\`taptap-maker svg inspect --canvas-id <id> --json\`（项目画布加 \`--target-dir <项目路径>\`；独立画布加 \`--standalone\`），优先参考同画布已有高分同系列画板对齐描边与 Spec 风格。
2. 新制作先在当前画布 \`svg push --placeholder\` 占位，再绘制并运行 \`svg validate --file <asset.svg> --spec <asset.spec.json> --profile animated --json\`（静态首稿用 \`--profile rigged\`），以 \`ok: true\`、\`errorCount === 0\` 且 \`warnCount === 0\` 为硬门槛。验收通过后照用 \`nextAction\`（\`--complete-placeholder\`）填回原节点。返修替换正文前先在原板 \`repair begin\`，再按同板回执提交。已有文件走显式导入。只有明确要求对比时新增衍生板。
3. 将 7 表情、头发轻摆、眼球位置、眨眼和短片段的 \`SvgAssetSpec\`（优先 V2 \`timeline.tracks\`，循环片段首尾闭合防 \`DEAD_ANIMATION_ZERO_MOTION\`，严禁 \`TRACK_PROPERTY_CONFLICT\`）写到对应 SVG 画板，用 \`svg snapshot-diff\` 抽查静止/波峰/极限帧并亲自看图核对，同时列出右侧「验收」可操作项（例如「选头部画板 → 右侧『验收与图层面板』→『验收』→ 开『头发轻摆』、拖『眼球水平位置』、开『自动眨眼』，观察发根、视线和眼睑闭合」）。
4. 头身/部位分画板且能用声明式控件联动时，用 \`svg compose\` 后直接验收组合画板的接缝、层级与原生控件。
5. 用户明确要求，或原生与组合无法表达所需连续输入、动态 IK/物理求解、独立跨资产状态时，说明缺口后再按 \`iframe-plugin-sdk\` 接入画布专属验收台，使用同一套源 SVG。`;

export const propWeaponStudio = `# 制作规范 · 道具与武器纯矢量 SVG 制作

面向 2D 纯矢量道具、拾取物、可交互机关（宝箱/开关/载具部件）与多形态武器的结构拆层、机械枢轴、材质表现、V2 声明式动效与特效分层规范（引擎中立）。制作前默认遵守 \`svg-asset-foundation\` 中的纯矢量、通用提示词骨架与 60 FPS 底线。

读取方式：CLI \`taptap-maker svg guides --id svg-prop-weapon-studio --json\` · HTTP \`GET /api/svg-editor/guides\`（项目模式 \`/api/projects/:projectId/svg-editor/guides\`）。

---

## 一、轮廓定锚、范本对齐与结构拆层

1. **大剪影优先，比例实测**：按参考图或功能设定先锁定长宽比、展开角、重心位置与主次体积（例如握柄/刃身、箱体/箱盖、底座/旋转机构），不靠堆砌碎线条掩盖轮廓不准。
2. **同画风 Few-shot 范本对齐**：同一画布或系列中已有验收通过的同家族道具/武器时，开工前先读取其 \`.svg\` 与 \`.spec.json\`，对齐外轮廓线宽、描边色系、高光切片语言、图层组织与 Spec 控件风格。
3. **统一根容器与运动安全区**：整件道具/武器包裹在统一根组（如 \`<g id="weapon_root" data-label="武器整体" data-pivot="cx,cy">\` 或 \`prop_root\`）中，\`viewBox\` 四周为挥击、展开、甩动挂饰/绸带或分离部件飞射预留足够安全区，确保极限帧零裁切。
4. **功能件与装饰件解耦**：严禁把整件道具拍平进单一 \`<g>\`，全部语义图层带唯一 \`id\`（禁 \`--\`）与中文 \`data-label\`，至少按以下标准 Z 序组织：
   1. \`prop-shadow\`（可选地面接触影；需挂载到角色手上时应可独立关闭）
   2. \`prop-back\`（背面结构、背翼、打开态露出的内膛/内部物件）
   3. \`prop-body\`（主结构底形、受光面与体积暗面）
   4. \`prop-movable-*\`（活动部件：盖板、滑套、弹匣、刀刃、扇叶、齿轮、挂饰、展开翼，**各自独立 \`<g>\` 并把被遮挡根部补全为完整闭合轮廓直达连接轴**）
   5. \`prop-detail\`（铆钉、刻线、铭文、徽记、能量槽刻度）
   6. \`prop-highlight\`（边缘高光、金属斜切反光带、玻璃反光）
   7. \`prop-fx\`（蓄力光环、刀光/枪口焰、能量粒子、悬浮组件、开启光柱；默认可隐藏或按片段播放）

---

## 二、机械枢轴与动作因果

- **真实轴心标注**：每个活动部件必须标注 \`data-pivot="x,y"\`，精确落在铰链轴、转轴、握持中心、挂环连接点或伸缩导轨原点，禁止让默认包围盒中心替代真实轴心导致旋转脱轨。
- **挂载锚点约定**：若道具/武器会被角色握持或吸附到角色挂槽，单独标注清晰的主握持锚点（如 \`data-pivot\` 设在主握把虎口处）并说明默认朝向（例如水平向右或竖直向上）；需要双层穿插（如手臂伸进护手/背带）时，拆成前/后两组方便 \`svg compose\` 或舞台分层。
- **状态变化要有力学因果**：开合、上膛、挥击、变形、蓄力、释放、破损等动效严格遵循「**预备（Anticipation）→ 发力（Action）→ 余韵回弹（Follow-through）**」，相邻机械件与柔性挂饰按传动/惯性顺序错帧响应，不生硬瞬移。

---

## 三、纯矢量材质与 60 FPS 约束

- **金属与硬表面**：用多停点 \`linearGradient\` + 硬边高光切片 + 深色折角勾边塑造体积，层次清晰且在 \`0.5×\` 缩小时不糊成一团。
- **发光核与半透材质**：用两到三层叠加的 \`radialGradient\`（高亮白芯 + 饱和色晕 + 低透明外晕）表现发光，**严禁在持续动画的能量核或特效层上挂大半径 \`feGaussianBlur\`**，避免多实例同屏掉帧。
- **描边层级一致**：外轮廓略粗以保证剪影清晰，内部机械分缝用更细的低对比线条，缩放时视觉重心稳定。

---

## 四、V2 动效轨道与右侧验收控件（\`SvgAssetSpec\`）

使用标准 \`SvgAssetSpec\`（\`schema: 1\`、\`timeline.fps: 60\`），**优先全部用 V2 \`timeline.tracks\`**（\`transform.pose\`、\`appearance.opacity\`、\`appearance.visibility\` 等）驱动动效，避免与同元素同属性的 CSS/SMIL 产生 \`TRACK_PROPERTY_CONFLICT\`：

- **标准动作片段设计（毫秒制）**：
  - **循环待机（如 \`idle\`, \`loop: true\`）**：首尾关键帧必须严格闭合（\`startMs === endMs\`），中段（如 \`50%\`）给出清晰波峰与从属部件错相呼应（悬浮呼吸、微开合、齿轮慢转、挂饰轻摆），避免 \`DEAD_ANIMATION_ZERO_MOTION\`。
  - **触发/攻击（如 \`fire\` / \`trigger\`, \`loop: false\`）**：严格按「预备微收 → 猛然发力/展开/位移与核心急转 → 弹性回弹与惯性余韵复位」编排。
  - **蓄力/满展（如 \`charge\` / \`burst\`, \`loop: false\`）**：缓慢聚能收拢与轴心蓄压 → 满蓄停顿微颤 → 超幅爆发释放 → 阻尼归位。
- **右侧验收控件分组（\`spec.controls\`）**：
  - **动作预览组**：为各主要片段提供 \`action\` 按钮（绑定 \`targetSegmentId\`），便于一键播放验收。
  - **部件显隐/状态验收组**：按需提供干净实用的 \`toggle\` / \`select\` / \`range\`（独立开关特效层、阴影、发光核、悬浮附件或切形态），严禁与 \`timeline.tracks\` 抢占同一目标属性。

---

## 五、零错零警校验与实图验收闭环

1. **硬校验门禁**：带动画/Spec 资产必须运行 \`taptap-maker svg validate --file <prop.svg> --spec <prop.spec.json> --profile animated --json\`（纯静态道具用 \`--profile layered\`），确保 **\`ok: true\`、\`errorCount === 0\` 且 \`warnCount === 0\`**，清零 \`DISLOCATED_PIVOT\`、\`UNREACHABLE_HIDDEN_LAYER\`、\`HEAVY_SVG_EFFECT\`、\`TRACK_PROPERTY_CONFLICT\` 与 \`DEAD_ANIMATION_ZERO_MOTION\`。
2. **原地落板与进阶串联**：
   - 预留占位画板用 \`svg update ... --node-id <id> --complete-placeholder --file ... --spec ... --profile animated --json\` 原地填入，不新建重复画板；
   - 已有画板修改走 \`--repair begin\` / \`--repair complete\` 原地返修；
   - 多阶形态、升级线或演变关系用 \`svg link --from <idA> --to <idB> --from-side right --to-side left --label "<阶位/关系>"\` 串联。
3. **\`snapshot-diff\` 多时刻实图自检（必看图）**：
   - 使用原生 \`taptap-maker svg snapshot-diff\`（或 MCP \`snapshot_diff\`）一次性渲染 4 个关键时刻对比图（如「静止 \`0ms\` / 待机波峰 / 触发或攻击极限 / 蓄力或展开极限」），**必须亲自查看渲染图**核对：
     - 大剪影、比例与材质层次是否忠实还原参考图与同系列范本；
     - 活动部件合拢/展开/旋转是否围绕正确 \`data-pivot\` 且极限角度无露缝、无裁切；
     - 隐藏 \`prop-shadow\` 与 \`prop-fx\` 后主体结构依然完整，深浅画布背景下剪影清晰。
   - 发现任何问题立刻原地 \`--repair begin\` / \`--repair complete\`（或微创 \`patch_layer\` / \`set_pivots\`）修复并重跑对比图直到达标；多部件组合道具可用 \`svg compose\` 联调。`;

export const sceneEnvironmentStudio = `# 制作规范 · 场景与分层背景纯矢量 SVG 制作

面向 2D 纯矢量场景、视差背景、标题/开屏底图与环境氛围动效的空间分层、构图退后、循环动效与 60 FPS 渲染性能规范（引擎中立）。制作前默认遵守 \`svg-asset-foundation\` 中的纯矢量与性能底线。

读取方式：CLI \`taptap-maker svg guides --id svg-scene-environment-studio --json\` · HTTP \`GET /api/svg-editor/guides\`（项目模式 \`/api/projects/:projectId/svg-editor/guides\`）。

---

## 一、空间纵深标准分层

场景必须按从远到近的物理景深拆成独立 \`<g>\` 组，便于视差滚动、开关调试以及在舞台中插入角色和前景遮挡：

1. \`bg-sky\`（天空/背景底色、大面积色温渐变、日月或大光源）
2. \`bg-far\`（远景山脉/云海/天际线/远景剪影，低对比、弱细节）
3. \`bg-mid\`（中景建筑/地貌/植被/光柱，承担氛围主体但保持明度克制）
4. \`bg-ground\`（地面/平台/透视走道/接触面，明确角色站位地平线）
5. \`bg-ambient-back\`（位于角色后方的氛围粒子、漂浮物、水面反光、轻薄雾层）
6. \`fg-frame\`（近景遮挡框架、边缘植被/石柱/栏杆，用于增强纵深与画框感）
7. \`fg-fx\`（跨过角色或前景可见轮廓的前景特效：飘落花瓣、水花、气泡、光斑、风线——**独立建层以便合成时置于角色之上形成真实前后遮挡**）

---

## 二、画幅、安全区与视觉退后

- **明确画幅基准**：根据目标屏比设定干净的整数 \`viewBox\`（如横屏 \`1280 720\` / \`1920 1080\`，竖屏 \`720 1280\`，方形卡片 \`1024 1024\`），并在外延保留适度出血，避免视差平移或轻微镜头摇移时露边。
- **主体安全留白**：提前为角色、标题 Logo 或核心 UI 预留低噪点视觉安全区；不要把高对比碎细节堆在画面正中与前景主体抢视线。
- **空气透视与明度控制**：遵循「远浅近深、远灰近实」或明确冷暖层次，使前景角色/UI 放上去时无需厚重黑底也能一眼读清。

---

## 三、循环动效与自然因果

- **多周期错峰循环**：云层、水波、旗帜、光束、植被与漂浮粒子采用互质或错开相位的周期（如 \`4.2s / 6.7s / 9.5s\`），避免所有元素整齐同频像机械节拍器。
- **真实形变与联动**：液面、风吹植被、软体漂浮物优先通过路径/分段层级摆动或错峰浪脊变化制造真实形变与受风因果，而非生硬整体平移。
- **时间轴与封面帧**：凡含动态元素的场景必须在 \`spec.timeline.segments\` 声明完整循环区间（毫秒制），并确保中段帧（如 \`50%\` 处）画面完整饱满，避免自动截取封面时出现空白或残缺过渡态。

---

## 四、前台 60 FPS 性能铁律（重中之重）

大画幅场景最容易在浏览器与游戏运行中触发掉帧，必须严格遵守：
1. **动画图层禁挂重滤镜**：严禁对大面积移动/缩放/呼吸的 \`<g>\` 应用 \`feGaussianBlur\`、复杂 \`feTurbulence\` 或多层嵌套 \`mask\`。柔光、散景、水波光晕和阴影一律优先使用**径向/线性渐变矢量图形**替代。
2. **控制动态节点规模**：静态装饰尽量合并简洁路径，把高频动画集中在真正视觉显著的少量关键层，且优先只动画 \`transform\` 与 \`opacity\`。
3. **静帧可退化**：关闭全局动效或回到静止封面时，场景仍呈现完整平衡的构图，不出现元素飞出画框或停在怪异半透明态。

---

## 五、视觉验收门禁与操作闭环

1. \`taptap-maker svg validate --file <scene.svg> --json\` 要求 \`errorCount === 0\`，重点确认无 \`HEAVY_SVG_EFFECT\`、\`MAIN_THREAD_CSS_ANIMATION\` 与 \`ANIMATED_SVG_NO_TIMELINE\`。
2. 用 \`svg render\` 至少抽查 \`0 ms\`、\`25%\`、\`50%\`、\`75%\` 四个时间点，核验循环衔接无跳变、画幅边缘无露白、中景安全区干净不杂乱。
3. 在画布中依次单独隐藏 \`fg-frame\` / \`fg-fx\` / \`bg-mid\` 验证景深拆层有效，再决定是否接入 \`svg compose\` 或 \`iframe\` 舞台。`;

export const uiInterfaceStudio = `# 制作规范 · UI 控件、面板与图标 SVG 制作

面向 2D 纯矢量游戏 UI、HUD、按钮、对话框面板、徽标（Logo）与图标系统的栅格规范、结构解耦、交互态定义与微动效规范（引擎中立）。制作前默认遵守 \`svg-asset-foundation\` 中的纯矢量与性能底线。

读取方式：CLI \`taptap-maker svg guides --id svg-ui-interface-studio --json\` · HTTP \`GET /api/svg-editor/guides\`（项目模式 \`/api/projects/:projectId/svg-editor/guides\`）。

---

## 一、栅格尺度与视觉体系

1. **统一画幅与留白**：
   - 图标类采用整数方阵 \`viewBox\`（如 \`24 24\`、\`48 48\`、\`64 64\`）并留出 \`8%–12%\` 安全内边距，确保外描边、圆角和轻微动效位移不被裁切。
   - 按钮、面板、HUD 条与标题 Logo 按目标屏幕比例设定清晰整数 \`viewBox\`，全套控件保持一致的圆角半径、描边粗细与高光方向。
2. **克制清晰，拒绝噪点**：避免在按钮底板或小图标上堆叠过多细碎纹理，确保在 \`0.5×\` 缩略尺寸下仍一眼识别功能语义与文字对比度。

---

## 二、结构解耦与九宫格友好分层

每个 UI 资产按功能职责拆分独立 \`<g>\`，方便程序换字、多语言适配、九宫格（9-slice）拉伸与状态切换：

1. \`ui-shadow\`（柔和外投影，优先多层渐变或低透明矢量偏移，不依赖重高斯模糊）
2. \`ui-frame-bg\`（主底板、内描边、背景质感；面板类尽量将四角装饰与可平直拉伸的边条分清层次）
3. \`ui-ornament\`（边角纹样、徽章底托、装饰线条，与核心交互区分离）
4. \`ui-icon\`（核心功能图标，独立分组便于单独替换或做微交互反馈）
5. \`ui-label-slot\`（文字/数值占位组，与底框解耦；需要纯矢量艺术字或 Logo 时按字形/部件拆层以便做逐字或部件级入场动效）
6. \`ui-state-overlay\`（\`hover\` 提亮扫光、\`pressed\` 压暗内影、\`selected\` 边框高亮、\`disabled\` 置灰蒙层、红点/角标提示）

---

## 三、交互状态与 \`SvgAssetSpec\` 绑定

- **标准状态清单**：按钮与交互卡片优先覆盖 \`default / hover / pressed / disabled\`（或 \`selected\`），通过 \`spec.controls\` 的 \`select\` 挂出，便于在画布右侧一键切态验收。
- **数值与开关控件**：血条/进度条/充能条用独立的 \`clipPath\` 或内条 \`<g>\` 配合 \`range\` 控件验证 \`0% / 50% / 100%\` 填充边缘是否贴合内槽；红点、锁态、完成勾选用 \`toggle\` 控制。
- **明暗背景兼容**：独立悬浮的 HUD、图标和 Logo 必须在画布深色与浅色两种背景下都具备足够对比度（必要时自带克制的暗边或描边衬底）。

---

## 四、轻量微动效与 Logo 动效保留

- **克制反馈**：按钮扫光、呼吸光边、徽标入场、红点轻跳等微动效优先使用 \`transform\`、\`opacity\`、\`stroke-dashoffset\`，单次反馈干脆利落（通常 \`150–320 ms\`），循环待机柔和不抢眼。
- **保留部件级动效**：标题 Logo 或动效按钮在单画板制作时应把各可动部件的 CSS/SMIL 动画写清晰并声明 \`spec.timeline.segments\`；后续合入综合舞台时完整保留这些部件级动效，不压平成静态贴图。
- **封面帧非空**：若 UI/Logo 含透明淡入开场，确保中段稳态帧清晰完整，便于画布自动截取静态封面或手选封面帧。

---

## 五、视觉验收门禁与操作闭环

1. \`taptap-maker svg validate --file <ui.svg> --json\` 要求 \`errorCount === 0\`，无未绑定的隐藏状态层。
2. 用 \`svg render\` 抽查每个交互态（\`default / hover / pressed / disabled\`）与入场/稳态关键帧，检查：
   - 图标与文字视觉居中（光学居中而非盲目几何居中）；
   - 在 \`1×\` 实际尺寸与 \`0.5×\` 缩小尺寸下笔画不粘连、高光不过曝；
   - 状态切换时边框与内槽严格对齐不抖动。
3. 已有画板通过 \`svg update --node-id <id>\` 原地迭代；成套 UI 按钮/HUD 可在画布中用分组或 \`svg compose\` 对照排版间距后统一 \`svg deliver\`。`;

export const stageCompositionGuide = `# 合成规范 · 多资产舞台合成与动效编排

面向将画布中已有的背景、角色、道具/武器、UI 与 Logo 等独立纯矢量画板，编排成完整组合画面或可交互验收舞台的通用方法论（引擎中立）。协议细节配合 \`iframe-plugin-sdk\` 与 \`canvas-handbook\` 使用。

读取方式：CLI \`taptap-maker svg guides --id svg-stage-composition-guide --json\` · HTTP \`GET /api/svg-editor/guides\`（项目模式 \`/api/projects/:projectId/svg-editor/guides\`）。

---

## 一、先选对合成路径：\`svg compose\` vs \`iframe\` 验收台

| 需求特征 | 推荐路径 | 原因 |
| :--- | :--- | :--- |
| 单画板显隐、预设、简单循环或命名短片段 | 原画板 \`SvgAssetSpec\` 和 SVG 动画 | 右侧「验收」直接使用切换、滑块与播放控件。 |
| 多部件对位和可声明式联动的显隐或时间轴，交付单个自包含 \`.svg\` | 画布原生 \`svg compose\` | 隔离 \`<defs>\` ID、合并子控件、源画板更新后自动热联动，可直接 \`svg deliver\`。 |
| 用户指定独立验收台，或原生和组合缺少连续外部输入、动态 IK/物理求解或独立跨资产状态 | 画布内嵌 \`iframe\` 验收台（\`plugin-iframe\`） | 先指出所需的额外能力，再通过独立运行时编排并按需保存 \`pluginState\`。 |

---

## 二、单一数据源与原资产动效保留

1. **实时拉取源 SVG，严禁降级为位图**：验收台插件必须通过 \`maker:request-svg\` 读取当前画布的真实 SVG 原文并用 \`DOMParser\` 安全解析挂载；**严禁**把已完成纯矢量画板替换成静态截图/位图贴片，也不要把写死副本长期脱离源画板。
2. **保留各资产已有动画并统一接管重播**：接入舞台的 Logo、动态背景、角色或 UI 按钮若本身已有部件级 CSS/SMIL 动画，合成时**必须保留其原有部件级动画**，并通过容器 class / CSS \`animation-play-state\` / 节点重挂或时间轴同步接入舞台的「播放 / 暂停 / 重播 / 切态」控制。
3. **动态重映射画板 ID**：禁止硬编码源画布 ID；从 \`maker:init\` / \`maker:canvas-updated\` 下发的 \`artboards\` 与 \`spec.boundNodeIds\` 绑定目标画板，确保跨画布复制或 \`.smc\` 导入后零失联。

---

## 三、镜头层次与四阶段节奏编排

- **真实纵深与前景遮挡**：严格按「远/中景背景 → 地面与光影 → 角色与挂持武器 → 前景环境特效（花瓣/水花/气泡/粒子跨过角色可见轮廓形成真实遮挡）→ Logo 与主交互 UI」排布层级，避免把背景整张压死在底层而失去空间层次。
- **四阶段标准编排**：
  1. **入场（Intro）**：景深与主体错峰进入（背景铺开 → 角色/主视觉定锚 → Logo 与按钮落位），有明确的视觉引导顺序而非同时弹出。
  2. **待机（Idle）**：柔和持续的呼吸、轻摆与环境微动，层次分明且不互相打架。
  3. **交互反馈（Interact）**：点击/悬停按钮、触发道具、轻触环境元素（如气泡/粒子/光点）具备即时因果反馈与自然复位。
  4. **离场/切换（Outro）**：收束干净，支持一键无缝重播回到入场。
- **可读静帧封面**：在 \`mode === "cover"\` 或初始化静止态下呈现构图完整的最佳画面，不留黑屏或空白等待。

---

## 四、前台 60 FPS 与生命周期硬约束

1. **严格响应 \`maker:lifecycle\`**：仅在 \`active === true\` 时运行 \`requestAnimationFrame\`、定时器与交互监听；收到 \`active: false\`（卡片停播、大窗最小化或关闭）必须**立刻取消所有 RAF 与定时器**，回到干净静帧。
2. **避免重合成层叠加**：不要在实时舞台内叠加全屏 \`backdrop-filter\` 与逐帧重绘的 SVG \`feGaussianBlur\` 滤镜；需要柔光、玻璃质感或阴影时，优先采用预计算矢量渐变、轻半透底色与 GPU 友好的 \`transform / opacity\` 合成动画。
3. **原地播放与大窗一致**：同一舞台需同时适配画布卡片内原地播放（\`cover\`）与大窗验收（\`modal\`），按视口自适应缩放，控件栏在卡片小尺寸下自动收起不遮挡画面。

---

## 五、联调与交付验收清单

1. **零缺失引用**：打开舞台后核对全部绑定画板均成功加载，验收台日志 0 报错、0 未捕获 Promise 拒绝。
2. **四态与重播实测**：依次验证静止封面、卡片原地播放、大窗入场/待机/交互/重播/离场、最小化停帧与恢复。
3. **持久化与迁移实测**：若使用 \`maker:save-spec\` 保存 \`pluginState\`，刷新页面后确认回读一致；导出 \`.smc\` 再导入新画布后核对绑定与展示完整。
4. **帧率复核**：开启画布性能监控，在前台真实窗口下验证入场、待机与交互播放帧率平稳，发现掉帧优先排查重滤镜与无效重绘。`;
