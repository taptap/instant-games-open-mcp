const canvasHandbook = `# 基座指南 · AI 手册

1. 执行 \`taptap-maker svg capabilities --json\`，获取命令参数、SVG 模板、运行时协议和 QA 检查。
2. 用 \`svg list --standalone --json\` 或 \`svg list --target-dir PATH --json\` 找到用户指定的画布。后续写入明确传 \`--canvas-id ID\`。空存储可先用 \`svg create\`，或让 \`svg push --create-canvas\` 创建。
3. 制作带 \`viewBox\` 的分层纯矢量 SVG，并用 \`svg validate --file PATH --json\` 检查。\`data-pivot="x,y"\` 标注关节，\`path[data-seal="leftY,rightY"]\` 标注仿射封线。
4. 控件配置按显式 \`--spec\`、同目录 \`<stem>.spec.json\`、内联 \`<metadata id="maker-spec">\`、自动派生的顺序生效。\`timeline.segments\` 声明动画片段，\`action.targetSegmentId\` 可启动片段。
5. 用 \`svg push\` 新建画板，再用 \`svg update --node-id ID\` 原地修订。\`svg inspect --canvas-id ID --json\` 返回 \`linkedAnnotations\` 和各画板验收摘要。写入可带 \`--expected-revision N\`。
6. 用 \`svg render --file PATH --out frame.png --time-ms 500 --set arm=25\` 检查静帧。多个画板可用 \`svg compose\` 组合，验收通过后用 \`svg deliver\` 交付。
7. 交互验收界面用 \`svg plugin push --standalone --canvas-id ID --dir FOLDER --bind-stage --json\` 安装。整张画布及其插件可用 \`.smc\` 分享。
`;

const pluginSdk = `# iframe拓展指南（AI手册）

运行 \`taptap-maker svg capabilities --json\` 查看参数与消息摘要。安装插件用 \`taptap-maker svg plugin push --standalone --canvas-id ID --dir FOLDER --bind-stage --json\`，项目画布改用 \`--target-dir PATH\`。已有舞台可用 \`--stage-id ID\` 定位。


在指定画布中扩展验收，不修改通用编辑器。适用于角色动作、道具变化、场景分层动画或项目自定义控件。插件是预览工具，不自动改写游戏配置。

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
| 宿主 → 插件 | \`maker:init\` | \`{ canvasId, artboards, spec, mode, theme }\`。\`mode\` 为 \`cover\` 或 \`modal\`，\`theme\` 为 \`light\` 或 \`dark\`。 |
| 宿主 → 插件 | \`maker:canvas-updated\` | \`{ canvasId, artboards, spec }\`。同 ID 的内容也可能变更；必要时重新请求。 |
| 插件 → 宿主 | \`maker:request-svg\` | \`{ requestId, nodeId }\`，只请求当前画布的节点。 |
| 宿主 → 插件 | \`maker:svg-response\` | \`{ requestId, nodeId, ok: true, svg }\` 或 \`{ requestId, nodeId, ok: false, error }\`。核对请求，忽略过时结果。 |
| 宿主 → 插件 | \`maker:lifecycle\` | \`{ active, mode? }\`。只在 \`active === true\` 时按需启动动画；最小化或关闭时下发 \`active: false\`，应立刻取消 RAF、计时器和输入，回到静帧。 |
| 宿主 → 插件 | \`maker:theme-changed\` | \`{ theme }\`（\`light\` 或 \`dark\`）。宿主切换明暗主题时实时下发，跟随宿主主题的插件应立即刷新外观。 |
| 插件 → 宿主 | \`maker:save-spec\` | \`{ patch: { pluginState } }\`（仅当前打开的大窗验收台生效）。宿主仅接受 \`pluginState\` 序列化对象并按一级键合并，嵌套值整体替换；\`title\`、\`boundNodeIds\`、\`background\` 由宿主配置面板管理。明确保存时发送，不要每帧发送。 |
| 插件 → 宿主 | \`maker:open-modal\` | 请求打开大画幅验收，不依赖可选标题或消息覆盖。 |
| 插件 → 宿主 | \`maker:toast\` | \`{ message }\`，显示简短提示；不依赖提示级别改变样式。 |

画布卡片未点开时仅显示纯静态封面、不挂载 \`<iframe>\`（零内存常驻）；点开悬浮窗后按需加载，最小化时暂停并收起到左下胶囊，关闭窗口时先停用再彻底卸载 \`src\`。\`artboards\` 是画板索引，每项有 \`id\` 和 \`title\`，不是 SVG 原文。通过 \`maker:request-svg\` 读取原文，用 \`DOMParser\` 分析节点和枢轴，不把原始 XML 插入可执行 DOM。\`spec.pluginState\` 存项目私有值；不依赖开发版本支持的额外写回字段，也不依赖完整画布文档。即时回传不代表已落盘，刷新后回读确认。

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

const characterRigStudio = `# SVG Character Rig Studio（AI 手册）

面向 2D 分层纯矢量 SVG 角色的完整制作、绑定、表情眨眼、服装分层、次级物理、步态与多 Agent 编排规范（引擎中立，可直接接入 Maker SVG Canvas 与各游戏引擎）。不用于 3D 建模、纯位图精灵或单张概念立绘。

读取方式：CLI \`taptap-maker svg guides --id svg-character-rig-studio --json\` · HTTP \`GET /api/svg-editor/guides\`（项目模式 \`/api/projects/:projectId/svg-editor/guides\`）。

---

## 一、六条不可违反的铁律

1. **纯分层 SVG，严禁嵌入位图**：脸部、发束、衣片、四肢全部使用干净的矢量路径与 \`<g>\` 层级。严禁嵌 \`<image>\`、抠图贴片或底层藏原图截图。任何 \`id\` **不得包含 \`--\`**（保留给 \`group--part\` 组合显隐键）。
2. **单一权威数据源**：预览、验收台与游戏运行读取同一份 SVG 锚点、骨骼配置和发布参数 JSON；新增字段对旧 JSON 优雅降级；QA 期间不得污染已发布配置。
3. **客观头身比命名**：用实测 \`角色总高 ÷ 头高\`（头顶以头部本体为准，不含竖起呆毛和头饰）与结构功能命名体型预设（如 \`1.5 头身 · 袖珍大头\`、\`2.1 头身 · 紧凑Q版\`、\`2.6 头身 · 标准Q版\`），不拿无关游戏名当标签。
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
| **Stage 3 · 仿射眨眼与 7 表情** | 实现 \`default / smile / focus / excited / shy / hit / sleepy\` 与眼睑裁剪眨眼。 | 眼白标注 \`data-seal\`（开口自上往下 \`65%–75%\`）；虹膜零压扁；手绘 \`smile (⌒ ⌒)\` / \`hit (> <)\` / 闭眼 \`76%–95%\` 淡入；闭眼表情禁自动眨眼；\`2.4×\` 检查 \`25/40/55/65/76/84/92/100%\` 帧。 |
| **Stage 4 · 独立服装分层** | 先隐藏头、发、肤色与腿，在纯背景上 \`4×\` 逐层验证服装，再合回整角。 | \`4×\` 纯衣层清晰（内搭/短裤 → 前襟不越肩峰 → 袖子/袖膛前后分层 → 后摆不跨裆）；合体后复核头颈接缝与双朝向。 |
| **Stage 5 · 次级物理弹簧** | 接入 4 档错峰头发弹簧（\`curl/呆毛 0–1f → fringe 1–2f → side 2–4f → rear 4–5f\`）与服饰飘带弹簧。 | 静态微风呼吸可见；发饰绑定父发束枢轴；像素差分确认发束独立运动；关闭物理后 100% 回到静态原稿。 |
| **Stage 6 · 真实步态、变速与后退** | 共享位移引擎（\`0.50–5.00×\` 真实位移）、支撑脚贴地锁定、停步回正与持枪/持械后退步。 | \`1×\` 与 \`0.25×\` 无滑步、中段支撑腿不蹲走、收步依次归位；\`1×/5×\` 空手与持械位移一致；后退步交替提脚不拉长小腿。 |
| **Stage 7 · 武器挂载与交付** | 胸枢轴挂持武器与前下握点偏移，统一绘制层级与单一数据源同步。 | 绘制顺序严格为 \`整角 → 武器 → 近手 → 特效\`（绝不让头/发盖住武器）；\`2×\` 瞄准时双眼清晰可读；纯 SVG / manifest 交付校验通过。 |

---

## 三、多 Agent 零冲突编排（Orca / 并行 Worker）

多人/多 Worker 协作时按角色隔离文件边界，单 Agent 则按同样 DAG 顺序执行：

| 角色 | 独占职责与文件边界 | 禁止行为 |
| :--- | :--- | :--- |
| **Lead（统筹与集成）** | Stage 0 定锚、画布目录/配置/合层装配（\`svg compose\`）、Stage 7 武器挂载、视觉终审与最终交付。 | 不跳过 Stage 0/2 用户确认；不把编译/校验通过当视觉通过。 |
| **Artist（SVG 美术、表情与服装）** | 仅改角色头/脸/发/衣 SVG 画板与外观适配（Stage 2、3、4）。 | 不碰步态/物理/运动代码；Stage 3/4 不改已锁头型。 |
| **Animator（骨骼、IK、步态与弹簧）** | 仅改体型配置、2-bone IK、步态/后退与头发/布料弹簧（Stage 1、5、6，画布内放项目专属 iframe 插件）。 | 不改 SVG 矢量路径几何或五官比例。 |

### 执行 DAG

~~~text
Phase A [Lead]      : Stage 0 — 锁定参考图、实测头身比、色板与特征清单 -> 用户确认
Phase B [Parallel]  : Animator -> Stage 1（素体骨骼 + 图层树 + 左右翻转 + 挂槽）
                      Artist   -> Stage 2（分层头部、发束 data-pivot、3/4 脸）
Phase C [Lead]      : 汇总 1+2 -> svg validate + 2.4x 放大实测 -> 用户锁头
Phase D [Parallel]  : Artist   -> Stage 3（眨眼 data-seal + 7 表情）-> Stage 4（4x 独立衣层 -> 整身）
                      Animator -> Stage 5（4 档错峰发丝/布料弹簧）-> Stage 6（贴地步态 + 变速 + 后退）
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
- **新增更多自定义表情（两条解耦路径，均不改基座源码）**：
  - **纯静态切换表情（如生气、惊讶、得意、无语）**：在 SVG 中增加对应图层后，通过 \`svg update --spec <spec.json>\` 传入该画板专属的 \`SvgAssetSpec\`（详见「基座指南」），直接扩展右侧原生「表情切换」按钮排；
  - **带循环动画或骨骼联动的表情（如眼冒爱心跳动、流汗、受击震动、眼神跟随）**：在当前画布的 \`plugins/\` 下安装项目专属 \`iframe\` 扩展驱动真实 SVG（详见「iframe拓展指南」）。

### 标准 11 层绘制 Z 序
1. 地面接触阴影 → 2. 后发与背面发饰 → 3. 远侧手臂（在躯干后） → 4. 远侧腿与鞋 → 5. 躯干与分层服装（袖膛背面在手腕后、前袖面在手腕前） → 6. 近侧腿与鞋 → 7. 头部底形与面部（肤色 → 额影 → 渐变腮红 → 眉 → 眼 → 嘴） → 8. 前发（\`crown → sides → fringe\`；若需眼眉不被前发遮挡，可将眼眉或半透眉/睫毛置于前发之上，闭眼时平滑淡出） → 9. 武器本体（始终在整角头/发之前） → 10. 近侧手臂与近手（仅近手握持覆盖武器握把） → 11. 枪口焰/刀光/受击特效。

---

## 五、在 Maker SVG Canvas 中的操作闭环

1. 先核对当前画布与已有画板：\`taptap-maker svg inspect --canvas-id <id> --json\`（项目画布加 \`--target-dir <项目路径>\`；独立画布加 \`--standalone\`）。
2. 纯矢量体检：\`taptap-maker svg validate --file <asset.svg> --json\`，必须 \`errorCount === 0\`。
3. 首次入画布用 \`svg push\`，已有画板必须用 \`svg update --node-id <nodeId>\` 原地更新，不堆副本。
4. 头身/部位分画板并行制作完成后，用 \`taptap-maker svg compose\` 在同一画布组合装配，验收接缝与层级。
5. 项目专属骨骼驱动、7 表情联调、弹簧物理与 \`0.25×\` 慢放步态，全部装到本画布的 iframe 扩展插件中（详见 \`iframe-plugin-sdk\` 手册），不修改通用编辑器源码。`;

export interface CanvasGuideDoc {
  id: string;
  fileName: string;
  label: string;
  description: string;
  content: string;
}

export interface CanvasGuideSummary {
  id: string;
  fileName: string;
  label: string;
  description: string;
}

export const SVG_CHARACTER_RIG_STUDIO_GUIDE_ID = 'svg-character-rig-studio';

export function getCanvasGuideDocs(): CanvasGuideDoc[] {
  return [
    {
      id: 'canvas-handbook',
      fileName: 'maker-svg-canvas-ai-handbook.md',
      label: '基座指南',
      description: '给 AI 的资产分层、骨架、动作与交付工作流。',
      content: canvasHandbook,
    },
    {
      id: SVG_CHARACTER_RIG_STUDIO_GUIDE_ID,
      fileName: 'svg-character-rig-studio.md',
      label: '角色骨骼 Studio（AI手册）',
      description:
        '2D 分层 SVG 角色 8 阶段编排、头身比、表情眨眼、次级弹簧、步态、多 Agent 分工与验收门禁。',
      content: characterRigStudio,
    },
    {
      id: 'iframe-plugin-sdk',
      fileName: 'maker-svg-canvas-plugin-sdk.md',
      label: 'iframe拓展指南（AI手册）',
      description: '画布级插件的安装、消息协议、生命周期、保存与跨画布交付。',
      content: pluginSdk,
    },
  ];
}

export function getCanvasGuideDocById(id: string): CanvasGuideDoc | undefined {
  return getCanvasGuideDocs().find((doc) => doc.id === id);
}

export function getCanvasGuideSummaries(): CanvasGuideSummary[] {
  return getCanvasGuideDocs().map(({ id, fileName, label, description }) => ({
    id,
    fileName,
    label,
    description,
  }));
}

export function getAiPluginStarterPrompt(
  options: {
    kind?: 'character' | 'weapon' | 'writeback';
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
    '校验消息来源和舞台 ID，未激活不运行 RAF。请给出可验证结果，不改原 SVG 或画布核心。';
  if (options.kind === 'writeback') {
    return [
      context,
      '读取宿主最终持久化的 spec.pluginState 与 spec.boundNodeIds；列出游戏目标配置、字段映射、单位与默认值。',
      '只把已确认的值写回游戏配置，不把预览值写进 SVG。运行项目现有验证并说明验证边界。',
    ].join('\n');
  }
  const weapon = options.kind === 'weapon';
  const nodeId = options.nodeId || (weapon ? '<weaponNodeId>' : '<actorNodeId>');
  return [
    context,
    weapon
      ? `从武器画板 ${nodeId} 请求真实 SVG，读取 g[id] 和 data-pivot，实现变形、蓄力、攻击、剑气与残影。`
      : `从角色画板 ${nodeId} 请求真实 SVG，读取 g[id] 和 data-pivot，实现角色阅览、待机与翻滚的预备/发力/收势。`,
    constraints,
    '交付 manifest 和 files/index.html。用 maker:save-spec 写回 pluginState，验证宿主回读、静止封面、跨画布粘贴和分享包导入。',
  ].join('\n');
}
