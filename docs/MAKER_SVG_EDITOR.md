# Maker SVG 编辑器使用与协作指南

本文档面向开发者与 AI Skill 作者，说明 Maker 创作台「SVG 编辑器」的目录隔离、CLI 控制面、声明式控件协议（`SvgAssetSpec`）、多 SVG 组合装配（`compose`）、人机批注协作与静态体检规范。

---

## 1. 定位与目录隔离

SVG 编辑器可与 UI 编辑器、主控制台和画布共用主题 tokens、基础组件与图标。接入方式见 [Maker UI 设计系统](MAKER_UI_DESIGN_SYSTEM.md)。

SVG 编辑器是 Maker 控制台内置的**通用纯矢量无限画布 + 活体拆层验收与组合装配台**，源码位于 `src/maker/svgEditor/`：

- **项目绑定模式**（推荐，控制台选中本地项目或 CLI 传入 `--target-dir`）：
  - 画布索引、草稿 SVG 与组合产物保存在 `<project>/.maker/svg-canvases/<canvasId>.json` 与 `<project>/.maker/svg-canvases/<canvasId>/svgs/<nodeId>.svg`。
  - 写入前强制校验 `.maker/` 已被 Git 忽略（否则返回 `409 GITIGNORE_REQUIRED`），避免草稿误提交。
  - 验收通过后通过「交付」或 `svg deliver` 落盘到 `<project>/assets/svg/`（或指定的 `assets/.../*.svg`）；目标已存在时默认返回 `409 TARGET_EXISTS`，需显式 `--overwrite`。
- **独立模式**（未绑定项目）：
  - 保存于 `${TAPTAP_MAKER_HOME}/svg-canvases/`，仅支持下载 `.svg`，仅保存于独立画布存储中。

未指定画布链接时，空白存储首次打开编辑器会自动导入随包内置的「教程画布」。教程包含离线 SVG、参考图和验收插件，不需要 CDN。也可从画布菜单或空态手动打开；已有教程原样复用，缺失时才导入。「新建空白画布」始终不带入教程或任何项目资产。

首次打开旧版占位教程时，编辑器补齐缺失的内置参考图，并按原始 SVG 内容校验后移除未改动的占位画板。用户编辑过的 SVG 和已有参考图会保留。修复只执行一次，之后可自由编辑或删除参考图。

单张项目或独立 SVG 画布文档最多 32 MiB，画板的内联 spec 计入文档体积。用 `.smc` 在独立模式与项目模式之间导入、导出画布，分享包有独立的 24 MiB 上限。项目专属验收逻辑走[画布级 iframe SDK](MAKER_SVG_CANVAS_PLUGIN_SDK.md)，不固化在新建流程。

画布菜单的「复制整张画布」记录当前已保存版本。在同一作用域按 Ctrl/Cmd+V，或从空白处右键选择「粘贴为新画布」，会新建独立副本。源画布版本变化时需要重新复制。

`.smc` 分享包包含视频文件和视频封面（如有）。更早的分享包如果只保存了视频卡资料，导入后会保留空视频卡。同作用域粘贴整张画布时直接复制视频文件，可保留超过便携分享包上限的视频。

---

## 2. AI 协作 CLI 命令参考

先运行 `taptap-maker svg capabilities --json` 获取子命令用法、控件和时间轴字段、iframe 消息、QA 规则和两份可保存为 SVG 的示例。「内置规范与 AI 手册」按技术规范、资产制作、合成与联调分组，可复制或下载 Markdown 全文。`svg guides --json` 列出全部正文，`svg guides --category production --json` 筛选资产制作类，`svg guides --id GUIDE_ID --json` 读取单篇。

画布命令必须明确选择 `--target-dir PATH` 或 `--standalone`。独立模式须与打开画布的控制台使用相同的 `TAPTAP_MAKER_HOME`。执行写入前用 `svg list SCOPE --json` 查看画布，再传入 `--canvas-id ID`。返回的 `activeCanvasId` 是最近保存相机的画布，可用来核对用户正在操作的画布。`inspect` 在只有一张画布时可以省略 ID。`push --create-canvas` 仅在空存储中新建画布。写命令可带 `--expected-revision N`，使旧版本写入返回 `REVISION_CONFLICT`。相机保存不占用内容版本。

| 命令                                            | 参数与用途                                                                                                                              |
| :---------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------- |
| `list` / `create`                               | 列出当前范围内画布 / 新建空白画布，可传 `--title`                                                                                       |
| `inspect`                                       | 查询画布，可加 `--node-id ID` 查看指定画板的验收摘要                                                                                    |
| `validate`                                      | `--file PATH [--spec JSON_PATH_OR_OBJECT]` 离线检查，发现错误时退出码为 1                                                               |
| `push`                                          | `--placeholder` 预留新稿画板；`--file PATH --source import` 导入已有 SVG，项目 `assets/` 路径也可直接导入                               |
| `update`                                        | `--node-id ID` 更新画板，可传 `--file`、`--spec`、`--clear-spec` 或 `--title`                                                           |
| `delete` / `duplicate`                          | `--node-id ID` 永久删除 / 复制画板                                                                                                      |
| `compose`                                       | `--parts JSON_PATH` 创建组合，附 `--node-id ID` 更新已有组合                                                                            |
| `stage`                                         | `--stage-id ID` 定位舞台，`--config JSON_PATH` 写入配置，`--export JSON_PATH` 导出配置                                                  |
| `plugin list` / `plugin push` / `plugin remove` | 列表、`--dir FOLDER` 安装、`--plugin-id ID` 移除。安装时可加 `--bind-stage`，并用 `--stage-id`、`--stage-title` 定位或命名舞台          |
| `image list` / `image add`                      | 查看参考图路径与尺寸，或用 `--file IMAGE_PATH` 添加 PNG、JPG、WebP、GIF                                                                 |
| `group` / `ungroup`                             | `--ids ID,ID` 打组，或 `--group-id ID` 解组                                                                                             |
| `render`                                        | `--file PATH` 或 `SCOPE --canvas-id ID --node-id ID`，加 `--out IMAGE.png` 导出静帧                                                     |
| `deliver`                                       | 项目模式下加 `--node-id ID [--to assets/svg/name.svg]`，将通过验收的画板交付到项目资源目录                                              |
| `export-particle`                               | 项目模式下加 `--node-id ID --out assets/particles/name` 导出粒子资源。已有共享 Shader 时可加 `--include-shaders=false` 跳过 Shader 写入 |

`validate`、`push`、`update` 和 `inspect` 返回 `specSummary`、`uncontrolledWarnings`、`nextSteps` 与 `linkedAnnotations`。多画板的 `inspect` 在各节点内给出独立的 `specSummary`，可用 `--node-id` 选出一个节点作为顶层摘要。近邻批注以箭头指向点或批注外接框距离吸附到最近画板，最大间距 260px。画笔默认返回点数与包围盒，`--raw-items=true` 返回原始点。图片项的 `filePath` 是绝对路径，`byteSize` 是磁盘文件大小。

**AI 生成新 SVG 时先占位，再制作和提交。** 在已确认项目运行 `taptap-maker svg context --target-dir PATH --json`，或对独立画布使用 `--standalone`。`status="active"` 提供当前在线编辑器、画布 ID、可用的实时选中 SVG ID 与直达网址。优先依据焦点，在没有焦点时允许同一作用域唯一可见的目标。多个目标、跨项目或选中冲突时，若已有明确画板、画布 ID 或已核验网址则按明确目标，否则先确认。历史 `activeCanvasId` 与 `svg selection` 仅供回看。已明确目标但尚未打开时，调用 `taptap-maker svg open SCOPE --canvas-id ID --json`，或加 `--no-open` 获取直达网址。以下示例使用独立画布，项目模式将 `--standalone` 换成 `--target-dir PATH`。

1. `taptap-maker svg push --standalone --canvas-id CANVAS_ID --placeholder --title "待生成的资产" --width 640 --height 360 --json`。记录返回的 `node.id`。画板显示「生成中」和标题。可用一对 `--x`、`--y` 明确放置，否则优先放在已保存的视口。占位只更新本地画布。
2. 制作 SVG 后执行 `taptap-maker svg update --standalone --canvas-id CANVAS_ID --node-id NODE_ID --complete-placeholder --file PATH --json`。成品沿用该画板 ID 与最新位置、尺寸和分组。
3. 生成失败或取消时运行相同范围的 `svg update --cancel-placeholder`，传入 `--canvas-id` 和 `--node-id`。占位退出「生成中」，留作普通空白画板。

活动画布的 `context` 回执提供 `recommendedScope` 参数数组，包括已核验的 `--target-dir PATH` 或 `--standalone`，以及画布 ID。

CLI 拦截直接提交新稿并返回 `PLACEHOLDER_REQUIRED`。用回执 `nextAction.command` 或 `args` 开工。已有本地 SVG 用 `--source import` 或前端导入，也可传项目 `assets/` 中的已有文件。

保护性完成和取消只接受仍在生成中的未锁定画板。若传入 `expected_revision`（CLI 为 `--expected-revision`），布局变更也会导致版本冲突。收到冲突或结果未知时先 `inspect` 原画布和节点，再确认是否重试。若节点已删除、锁定、取消或填入内容，停止写入并保留用户操作。

**「这张画板有问题，修一下」默认修改原画板。** 先 `inspect` 原画板和内容哈希，运行 `svg update SCOPE --canvas-id ID --node-id NODE --repair begin --base-content-hash HASH --json`，记录返回的 `node.repairTask.id`，画板进入 `workStatus="repairing"` 并继续显示原 SVG。完成在同一板运行 `--repair complete --task-id TASK --file PATH`，画板转为 `review`。失败用 `--repair fail --task-id TASK`，取消用 `--repair cancel --task-id TASK`，两者保留有效旧图。返修根据原内容哈希和任务 ID 保护，同一板被移动不会使返修失效。

原地替换 SVG 正文前必须开始返修。直接替换会返回 `REPAIR_BEGIN_REQUIRED`、当前 `base_content_hash` 和开始返修的 `nextAction`。开始时可加 `--summary TEXT`（最多 80 字符）。照用开工回执的 `nextAction`、`failAction` 或 `cancelAction`。标题、锁定与单独更新 Spec 可直接保存。若局部图层补丁在返修期间改变了正文，重读 SVG、合并补丁，并在完成返修时传入最新的 `--base-content-hash`。最近一次生成、返修、补丁、验收参数更新、组合、交付或导入结果可在画板的 `lastActivity` 中读取，包含操作时间和画布版本。

**「基于这张再做一版对比」才新建衍生稿。** 用 `svg push SCOPE --canvas-id ID --placeholder --link-from SOURCE --title TITLE --json` 将占位与原版 → 新稿连线写入同一版本。没指定坐标时尽量在原板附近找可用位置。后续填入新画板，保留原版。

在线上下文保存在当前控制台进程里，页面定时上报可见性、焦点和选区，过期记录自动淘汰。用 `maker_open_workbench(page="svg-editor")` 打开编辑器，使用匹配的 CLI 和 Maker 数据目录执行画布操作。

`svg render` 使用本机 Edge、Chrome 或 Chromium。`--background` 支持 `transparent`、`dark`、`light`、`checker`。例如 `taptap-maker svg render --file demo.svg --out frame.png --time-ms 500 --set arm=25 --zoom 2 --json`。`--set` 也接受 JSON 对象。可传 `--width`、`--height`，只传一边时保持视口比例。`--time-ms` 将 CSS 和 SMIL 暂停在对应毫秒帧。浏览器可执行文件可通过 `TAPTAP_MAKER_SVG_BROWSER` 指定。 已有 PNG 需要显式传入 `--overwrite`。

打开 iframe 验收台后，点标题栏「设置」旁的「日志」，可以查看并复制当前舞台的启动、握手和 SVG 读取诊断。已安装的插件还会显示自身的控制台消息、脚本异常、Promise 拒绝和资源加载错误。自定义地址只提供宿主侧诊断。日志保留在编辑器会话中，点击验收台「刷新」可以对照上一次启动记录。

画布右下角「画布设置 → 性能监控」默认关闭。打开后会显示画布 FPS、P95 帧间隔、最慢帧间隔，以及打开画布、SVG 读取和挂载、画布重绘、时间轴、iframe 加载和插件握手等最近耗时。打开已安装的 iframe 插件后会同时显示其帧采样，自定义网址只显示宿主加载事件耗时。面板中的帧率来自浏览器动画帧回调，耗时用于定位异常操作，不直接归因 GPU 开销。调试开关保存在当前浏览器，运行数据仅保留在当前页面。

性能面板的下载图标和验收台日志的「导出」按钮会将当前诊断记录保存为本地 JSON。文件名标注浏览器和导出时间，两种报告都包含浏览器版本、页面 ID 及导出时的页面状态。性能报告还保留最近完成的帧率采样窗口及当时的可见性和焦点状态。验收台报告使用界面里已经脱敏的日志。

「画布设置」中的背景样式和柔光工坊、精密方格各自的色调保存在当前 Maker 数据目录的控制台偏好中。使用同一数据目录重启，即使控制台更换端口，也会恢复这三项设置。两套可调色背景默认使用 TapTap 青 `#00D9C5`，色板和重置按钮也可选回这个颜色。

### 2.1 评审、选区、连线与锁定

返修期间，原画板预览继续显示，半透明遮罩中央显示 Maker 标志与「返修中」。悬停预览可读返修说明，提交或结束返修后收起遮罩。

当前活动画布的 `context` 给出 `pendingReviewCount` 和 `pendingReviews`。`inspect` 另外返回评审附近的红框、箭头、文本、便利贴和笔迹。批注 `relBounds` 使用相对画板的比例，画板外的坐标可小于 0 或大于 1。箭头以终点定位，`hitLayerIds` 是与批注相交的 SVG 图层。

- `open` 评审返回开工 `nextAction`。原地返修用 `svg update --repair begin --review-id ID`。衍生用 `svg push --placeholder --review-id ID`。衍生占位会和原画板原子连线，默认线名为 `v{round + 1} · 返修`。
- 完成后评审进入 `revised`（待复审），记录完成画板、版本与说明。失败或取消时评审维持原状态。用户在界面终审后进入 `approved`。更高轮次可重新发起评审，旧轮次的成稿回执会提示重新读取。
- 占位时用 `--asset-kind` 标明 `general`、`character`、`prop`、`ui`、`scene`、`vfx`、`icon`。回执的 `qualityChecklist` 按类别给出制作和验收要点。提交后读取 `qualityHints`，按 `verifyAction` 抽查静止和极限帧，向用户说明画板、右侧「验收」控件与所见变化。

五条通用矢量工程底线

1. 补全会移动或分离的被遮挡件，隐藏部分也要有闭合轮廓和填充。
2. 独立分组并按文档顺序从后到前绘制远景、主体和前景。
3. 沿 `data-pivot` 运动的连接端使用圆头或重叠包边，极限角度也不露缝。
4. 核对静止帧与运动、展开或交互极限帧，检查裁切、错层和遮盖。
5. 主体和运动范围留在 `viewBox` 安全区，UI 分组留距，文字图标互不遮挡。

- 从上方标尺拖出横向参考线，从左侧标尺拖出纵向参考线。参考线可拖动，右键或拖回对应标尺可删除，按 `Esc` 取消拖动。标尺通过 `ResizeObserver` 按物理像素 `clientSize × devicePixelRatio` 渲染并与背景点阵/方格（5 等分主次步长 `rulerStep(scale)`）严格 1:1 对齐。默认吸附画板边缘与中心；拖拉时按住 `Shift`（或点击标尺左上角 `px` 开启默认模式）可吸附标尺刻度并显示坐标气泡，按住 `Alt` 自由 1px 微调。参考线随画布保存并进入撤销历史和 `.smc` 分享包。
- **合并 SVG 画布内布局微调与多端画幅**：选中任意非锁定、未冻结的 SVG 画板，点击悬浮 Toolbar 的「微调布局」（或双击画板内容区）即可原地拖动/4 角缩放顶层语义分组（按 `Cmd/Ctrl` 穿透子层、`Shift` 多选或锁轴、方向键 `1px`/`10px` 轻推、实时智能吸附中心/安全区/兄弟图层/标尺参考线），松手统一落盘并进入 Undo。支持叠加游戏 UI 安全区（含 `20:9` 全面屏侧边与底部避让、`4:3` 核心视野与三分构图）与触控热区体检，并在悬浮 Toolbar「画幅」浮窗或右侧面板一键切换 `16:9` / `20:9` / `4:3` / `9:16` / `9:20` / `1:1`（支持边缘锚点智能重排与居中扩裁）或派生多端对照画板。
- **资产预览（`Tab`）与图片卡原地交互**：`Tab` 打开统一浏览器窗口样式的「资产预览 / 分组与区域」平铺视图。选中图片卡后，高频操作直接位于卡片上方悬浮 Toolbar：点击「画圈修改」直接在画布内聚焦图片叠加透明画笔涂抹并浮出底部操作条；点击「一键抠图」执行离线零成本边缘连通去底（保护主体内部高光）；点击「改图 / 超分」展开锚定轻浮窗；右侧详情栏专注于透明度/亮度/对比度/饱和度/色相、翻转旋转、透明底色、去底容差与烘焙导出。
- `svg selection --standalone --json` 返回当前选中的画板、元素、分区、图层及视口。多个画布时传 `--canvas-id ID`。选择状态单独保存，不改变画布版本。
- `svg link --standalone --canvas-id ID --from A --to B --from-side right --to-side left --label "待复核"` 创建有向连线。两端均可使用画板、画布元素（含分区 Frame）或分组 ID，可选 `top`、`right`、`bottom`、`left`。用 `svg unlink --standalone --canvas-id ID --edge-id ID` 或同一组 `--from` 与 `--to` 删除。删除分组会清除连接该组的线，保留成员之间的线。
- 逻辑分组的可选 `color` 接受三位或六位十六进制颜色，以及设计系统的 `blue`、`green`、`amber`、`coral`、`plum`、`crimson`。
- `svg lock --standalone --canvas-id ID --node-id ID` 锁定画板，加 `--unlock` 解锁。修改或删除锁定画板时，`--force` 允许本次操作。`--expected-revision N` 可保护协同写入。
- `svg inspect --standalone --canvas-id ID --node-id ID --json` 显示 `upstreamEdges`、`downstreamEdges`、对端对象及 `deliveryReadiness`。读取分区时用 `--frame-id ID`，读取相交区域时用 `--region "x,y,width,height"`。可同时使用两个过滤条件。分页先返回画板，再返回其他元素，每页默认 100 项，支持 `--limit 1..100`。下一页保留相同过滤条件并传 `--cursor`。收到 `STALE_CURSOR` 后从第一页重查。

`svg patch-layer` 根据 `--layer-id` 定位源 SVG 的一个元素。`--label=""` 或 `--transform=""` 清除属性，`--pivot "X Y"` 设置枢轴，`--clear-pivot` 清除枢轴，`--display` 接受 `none`、`inline`、`clear`。`--replace-file PATH` 读取一个完整 SVG 元素并保留原 ID。该参数用于子图层，替换根 SVG 请走整板更新或返修流程。返回的 `undoPath` 指向该画板最近一次局部修改前的完整 SVG。

### 2.2 图片卡、视频卡槽与并行协作

切换项目时，控制台在当前标签页内保留有未保存修改或待处理保存的 SVG 编辑器。切回原项目可继续编辑。刷新或关闭标签页前仍需确认保存成功。

提交 Maker 视频任务时，同一画布上的同一次提交应使用稳定的 `requestId`。响应丢失后沿用该标识可复用已有视频卡，避免再次提交付费任务。停止等待仅停止本地交付，迟到的任务标识仍会记录在卡片上。需要取回结果时，手动查询原任务。

已停止的视频卡仍可通过 `svg video push --item-id ID` 或 `POST /canvases/:id/videos/upload` 主动替换。若目标卡在指定版本后已变化，刷新后再提交。后台交付和 `/videos/:itemId/complete` 不会恢复已停止的卡片。手动上传后，原付费任务的迟到响应只能补记缺失的任务号。选择「取回原任务并替换」且成功取回视频时，才会替换手动上传的文件。

用 `taptap-maker svg image reserve SCOPE --canvas-id ID --json` 创建外部图片卡槽。支持 `--agent-id`、`--prompt`、`--operation`、`--source-item-id`、`--aspect-ratio`、`--mask-bbox` 与 `--link-from`。按 `nextAction` 执行 `svg image push`，提交 `--file PATH` 或 `--data-base64 DATA --mime-type TYPE`。PNG、JPEG、WebP、GIF 单张不超过 12 MiB。导入已有图片可直接执行 `svg image push`。

视频卡支持 Maker Seedance、外部工具（如 Mivo）和本地 MP4、WebM、MOV（≤120 MiB）。外部视频用 `svg video reserve` 占位，按 `nextAction` 调用 `svg video push`，提交 `--file PATH`、`--source-url HTTPS_URL` 或 `--data-base64 DATA --mime-type TYPE`。可用 `--mode`、`--duration-sec` 和 `--reference-item-ids` 描述生成需求。HTTP `GET /canvases/:id/video-providers` 发现视频能力，`POST /canvases/:id/videos/generate` 提交 Maker 付费任务前必须明确确认扣费。

`context` 与 `inspect` 返回 `activeAgents`、`pendingImageJobs`、`pendingVideoJobs` 和 `pluginVersions`。占位回执携带卡槽、尝试和版本参数。用 `failAction` 记录失败，用 `cancelAction` 停止本地等待。已付费的远端任务保留，外部付费生成在提供方单独确认。结果未知时先核实原任务。

### 2.2.1 高速多帧对比（`snapshot-diff`）、插件热推（`plugin watch`）与原生动画调试

- **高速多帧/前后对比**：CLI `taptap-maker svg snapshot-diff` 支持对同一画板（或双行对比 `--compare-node-id`）按最多 8 个时间戳（`--times-ms`）与归一化局部裁剪（`crop: { x, y, width, height }`）在本地直接合成 PNG 对比拼图，支持 `--push-as-image-card=true` 直接落为画布图片卡；插卡失败时自动清理残留输出文件。
- **插件目录热监听与保帧 HMR**：`taptap-maker svg plugin watch --dir PATH --canvas-id ID [--plugin-id ID] [--bind-stage]` 监听源码目录（80ms 防抖，自动适配目录原子替换）按最新 revision 串行推包；画布与 `?renderStageCover=<stageId>` 独立验收台自动通过 SSE 保帧热重载。
- **指哪打哪与工作台原生调试**：画布评审打点按真实视觉 `zOrder` 选板、结合瞬时 SVG 绘制命中提取真实图层与祖先链，默认走「原地微创热改」并在多 Clip 动画下携带 `animationId`；右栏「动画」页内置 `0.25×`～`2×` 倍速（LOD 往返保留）、枢轴标记、±120ms 洋葱皮残影与水平镜像预览，右侧「验收」页支持「锁定当前参数给 AI」仅导出已改参数快照并标注项目作用域。

单目标写入可在目标自提交基线以来未变时合并，回执含 `mergedFromRevision`。无关联的新增卡槽也可合并。同一目标变更、评审绑定和整板保存按版本冲突返回 `REVISION_CONFLICT`。

HTTP `GET /canvases/:id/image-providers` 只读发现渠道与模型。`POST /canvases/:id/images/generate` 可显式选择已绑定项目的 Maker 或已配置的自定义渠道，调用前须传 `confirmed: true`。后端先占位，再提交一次。结果未知时回执为 `remoteStatus: "unknown"`，卡片保留核查提示。可核实原请求后把已取得的结果填回原槽。HTTP 的 `images/reserve`、`images/:itemId/complete`、`fail` 和 `cancel` 可供本地处理或外部协作使用，`images/new/complete` 创建有图的新卡。

### 2.3 校验档位与序列帧

`validate`、`push` 与 `update` 接受可选的 `--profile`，省略时沿用常规 QA。`static` 要求有效 `viewBox` 和零个 QA 错误。`layered` 额外要求至少两个图层，`rigged` 要求有效枢轴或控件。`animated` 要求检测到动画，并有时间轴片段或至少一个控件。它在同一无头浏览器中比较 0ms 和首段中点的帧。无分段时取时长的一半，最多 350ms。像素变化比例小于 0.0005 时返回 `DEAD_ANIMATION_ZERO_MOTION`。`deliveryReadiness` 列出各项计数和本次验证的像素变化比例。

使用 `taptap-maker svg render --file demo.svg --out strip.png --strip 4 --duration-ms 900 --transparent --json` 在同一浏览器会话截取四帧。输出含毫秒标记与分隔线，`outputPath`、`stripFrames`、`sampleTimestampsMs` 描述生成结果。时间点包含起点与终点，默认以时间轴时长或 1000ms 拍摄，可用 `--time-ms` 设置起点。

## 3. 声明式控件协议（`SvgAssetSpec` · `schema: 1`）

控件、时间轴和视图预设共用 `SvgAssetSpec` 的 `schema: 1`。生效顺序为显式 `--spec`、同目录 `<stem>.spec.json`、内联 `<metadata id="maker-spec">`（或 `type="application/maker-svg-spec+json"`）、自动派生。`svg update --file` 保留已保存的显式配置，`--spec` 替换，`--clear-spec` 清除后重新检查内联与自动配置。

未播放的动画 SVG 画板默认显示动画中间帧。若中间帧完全透明，会尝试其他时间点。选中画板，在右侧「验收」的时间轴拖到需要的帧，点「设当前帧为封面」。点「恢复自动」可重新使用中间帧。自选时间随画板保存并随 `.smc` 包导出，重播仍从所选片段的起点开始。

内联配置随 SVG 移动。画布预览会剥离该段 metadata，源文件保持原样。有效 `data-pivot="x,y"` 会生成旋转滑块，初始隐藏且未被表情选择控件管理的图层会生成显隐开关。`capabilities.hasControls` 只表示显式或内联的控件，自动控件见 `hasAutoControls`。

### 3.1 顶层结构

```json
{
  "schema": 1,
  "title": "图标组件验收",
  "controls": [ ... ],
  "viewPresets": [
    { "id": "panel-only", "label": "仅显示面板", "showOnlyLayerIds": ["panel-assembly"] },
    { "id": "closeup", "label": "3× 面板细节", "zoom": 3.0, "hideLayerIds": ["icon-base"] }
  ]
}
```

### 3.2 控件类型与动画时间轴

- **`select`（单选切换）**：用于主题、表情或显示状态切换。
  ```json
  {
    "id": "tier",
    "type": "select",
    "label": "核心等级",
    "group": "外观样式",
    "defaultValue": "mk1",
    "options": [
      { "value": "mk1", "label": "Mk.I 蓝浆", "showIds": ["core-mk1"] },
      { "value": "mk2", "label": "Mk.II 烈阳", "showIds": ["core-mk2"], "hideIds": ["core-mk1"] }
    ]
  }
  ```
  选项还支持可选字段 `clipOpenness`（数字）与 `clipClosed`（布尔），用于联动 `affine-clip` 绑定。
- **`toggle`（布尔开关）**：用于显隐特效、开关护盾、触发周期动画。
  ```json
  {
    "id": "shield",
    "type": "toggle",
    "label": "能量护盾",
    "group": "外观样式",
    "defaultValue": false,
    "bindings": [{ "kind": "visibility", "targetIds": ["energy-shield"], "mode": "show" }]
  }
  ```
- **`slider`（连续数值滑块）**：用于角度、后坐行程、开合进度、缩放呼吸等。
  ```json
  {
    "id": "elevation",
    "type": "slider",
    "label": "面板旋转",
    "group": "开火与后坐力",
    "min": -35,
    "max": 20,
    "step": 1,
    "unit": "°",
    "defaultValue": 0,
    "presets": [-35, -15, 0, 20],
    "bindings": [
      { "kind": "transform", "targetIds": ["icon-panel"], "rotate": [-35, 20], "pivot": [90, 100] }
    ]
  }
  ```

**`action`** 通过 `targetSegmentId` 播放 `timeline.segments` 中的片段，也可用 `bindings` 与 `pulseMs` 声明瞬时操作。时间单位为毫秒。时间轴可定义 `fps`、`durationMs`、`defaultSegmentId`，片段接受 `id`、`label`、`startMs`、`endMs` 和可选 `loop`。仅含时间轴的配置可以传 `"controls": []`。 片段可选 `nextSegmentId`，引用同一时间轴内的后续片段。

对已有时间轴新建动画时，旧片段保留原时间范围。通过 `segmentId` 链接旧片段的动画，在未定义自己的 `tracks` 时沿用全局轨道和全局时间，包括片段边界外关键帧对插值的影响。

### 3.3 五类通用绑定原语（`bindings`）

| `kind`        | 适用控件            | 关键字段                                                                                                              | 行为                                                                                                          |
| :------------ | :------------------ | :-------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------ |
| `visibility`  | `toggle`            | `targetIds: string[]`, `mode?: 'show' \| 'hide'`                                                                      | 按开关切换目标 SVG 节点（按原始 `id` 匹配）的显隐                                                             |
| `transform`   | `slider` / `toggle` | `targetIds`, `translateX?`, `translateY?`, `rotate?`, `scaleX?`, `scaleY?`, `opacity?`, `pivot?: [x, y]`              | 将控件归一化值 `t ∈ [0, 1]` 线性插值到目标节点的 SVG 变换与透明度；未指定 `pivot` 时自动读取节点 `data-pivot` |
| `affine-clip` | `slider`            | `targetSelector?`, `crossfadeTargetGroup?`, `crossfadeSuffix?`, `crossfadeStart?`, `crossfadeEnd?`, `linkedSelectId?` | 沿 `path[data-seal="yL yR"]` 执行仿射斜切裁剪，保持被裁内容（如虹膜）不压扁，并在高进度区间平滑淡入闭合替身组 |
| `pivot-sway`  | `toggle`            | `targetSelector?`, `amplitude?`, `speed?`                                                                             | 驱动所有匹配 `[data-pivot="x y"]` 的节点按错峰相位绕枢轴做正弦轻摆                                            |
| `auto-pulse`  | `toggle`            | `targetControlId`, `intervalSec?`, `pulseSec?`                                                                        | 周期性脉冲驱动任意 `slider` 控件（如自动眨眼、循环强调、明暗渐变）                                            |

### 3.4 单画板动效、组合与验收台的选型

单画板的显隐、表情预设、轻摆、眼球位置、眨眼与短片段，默认把带可读标签的 `SvgAssetSpec` 提交到同一个 `nodeId`。用 `svg update --node-id ID --spec PATH` 更新 Spec。返修按原地返修流程提交。控件直接出现在右侧「验收」，无需额外 HTML。

| 想在画板上调什么 | 原生绑定                                                                                                  |
| :--------------- | :-------------------------------------------------------------------------------------------------------- |
| 表情、配件和显隐 | `select` / `toggle` 配合 `visibility`，用预设切换互斥图层。                                               |
| 发丝轻摆         | 发根标 `data-pivot`，用 `pivot-sway` toggle 控制周期轻摆。需要真实碰撞或惯性反馈时另评估物理求解。        |
| 眼球位置         | 用 `transform` slider 绑定眼球组的 `translateX` / `translateY`，保持虹膜形状。                            |
| 手动与自动眨眼   | 眼白路径标 `data-seal`，`affine-clip` slider 控制眼睑闭合，`auto-pulse` toggle 驱动该滑块自动眨眼。       |
| 循环或短演出     | 用 SVG CSS / SMIL 播放，或声明毫秒制 `timeline.segments`，用 `action` 的 `targetSegmentId` 播放指定片段。 |

交付时写清「选哪张画板 → 打开右侧『验收与图层面板』→ 在『验收』点哪个实际控件 → 看到什么」。例如在头部画板打开「头发轻摆」、拖「眼球水平位置」、打开「自动眨眼」，应能看到发束绕发根摆动、视线平移和眼睑闭合。控件名以提交的 `label` 为准。

多个源板能用声明式控件合成时，优先 `svg compose`，继续在组合画板的右侧「验收」操作。仅当用户明确要求，或原生画板与组合无法表达连续的外部指针/键盘输入、动态 IK 或物理求解、独立跨资产状态时，采用 iframe。先指出具体能力缺口，再按 [iframe 扩展协议](MAKER_SVG_CANVAS_PLUGIN_SDK.md) 接入。

- **原生 `affine-clip` 眼白路径要求**：`path[data-seal="yL yR"]` 需为严格 4 段三次贝塞尔闭合路径（`M … C … C … C … C … Z`），用 `<clipPath><use href="#..."/></clipPath>` 裁剪虹膜，上睫毛为眼睛组内直接 `<path id="*-lash">`；静态角色头部应先将水平眼轴烘焙进路径坐标再制作表情，避免斜切变形。

---

## 4. 多 SVG 组合装配（`compose`）

当一个资产由多个独立 SVG 部件组成（例如角色的 `rear-hair` + `body` + `face` + `front-hair`，或图标的边框、底色与主体）：

1. 先将各部件分别推送或导入到同一张画布，通过 `svg inspect` 获取各部件的 `node.id`。
2. 准备装配 JSON（如 `assembly.json`），`parts` 数组顺序即为 **Z 序（从底到顶）**，可选 `groups` 将部件打组并做整组平移/透明度/混合模式/显隐控制：
   ```json
   {
     "title": "主角完整装配",
     "width": 420,
     "height": 420,
     "groups": [
       { "id": "head", "name": "头部组", "x": 0, "y": -6, "opacity": 1, "blendMode": "normal" }
     ],
     "parts": [
       {
         "id": "pocket",
         "label": "服饰",
         "sourceNodeId": "<nodeId-1>",
         "x": 140,
         "y": 230,
         "scale": 2.4
       },
       {
         "id": "face",
         "label": "五官",
         "groupId": "head",
         "sourceNodeId": "<nodeId-2>",
         "x": 62,
         "y": 78,
         "scale": 1.0
       },
       {
         "id": "hair",
         "label": "头发",
         "groupId": "head",
         "sourceNodeId": "<nodeId-3>",
         "x": 20,
         "y": 10,
         "scale": 0.65,
         "rotation": 0,
         "opacity": 1,
         "blendMode": "normal",
         "locked": false,
         "flipX": false
       }
     ]
   }
   ```
3. 执行 `taptap-maker svg compose --target-dir <proj> --canvas-id <ID> --parts assembly.json --json` 创建新组合，或追加 `--node-id <assemblyNodeId>` 原地调整已有组合的部件位置、分组、透明度与混合模式（画布中也支持多选 2+ SVG 后点「合成」/ 按 `C`，并可双击组合画板进入画布直拖编辑模式）。
4. **核心特性**：
   - **专业部件分组与图层属性**：支持将部件打组（`<g id="grp_<groupId>">`）、整组拖拽迁移、拖放部件进组/出组/换层、单部件与分组锁定（`locked`）、不透明度（`opacity: 0..1`）和混合模式（`normal | multiply | screen | overlay | darken | lighten`）。
   - **单一数据源自动联动**：用 `svg update` 更新任意源部件后，所有引用该部件的组合画板会自动重新合成并热刷新。
   - **子控件自动合并与全局动效**：组合画板未指定独立 `--spec` 时，自动合并各部件的 `spec.controls`，验收面板顶部提供一键「播放动效 / 暂停动效」与 `0.25× / 0.5× / 1× / 2×` 倍速条。
   - **独立可交付纯矢量 SVG**：每个部件用唯一前缀隔离 `<defs>` ID 并包裹在 `<g id="part_<slotId>">`（或组 `<g id="grp_<groupId>">`）下，在「图层」页自动呈现为可折叠分组，且可直接「交付」为单个自包含 `.svg`。

### 4.1 控制台 HTTP API（供高级工具/插件集成）

挂载前缀为 `/api/projects/:projectId/svg-editor`（项目模式）或 `/api/svg-editor`（独立模式）：

- `GET /info`（作用域、存储提示与内置 AI 手册索引）、`GET /guides`（提取按「技术规范 / 资产制作 / 合成与联调」分类的内置 AI 手册原文 Markdown 与解析后的 `tokens`）
- `GET /canvases`、`POST /canvases`、`GET/PUT/DELETE /canvases/:canvasId`（`PUT` 支持保存 `nodes`、`items`、`groups`）
- `POST /canvases/seed-tutorial`（打开当前存储范围内的默认教程画布；返回 `{ canvas, reused }`，首次导入 `201`，复用 `200`）
- `GET /canvases/:canvasId/export-bundle`、`POST /canvases/import-bundle`（导出/导入包含 SVG、参考图与画布级 `plugins/` 的 `.smc` 分享包）
- `GET/PUT/DELETE /canvases/:canvasId/plugins/:pluginId`（查询、安装或删除当前画布私有的 `iframe` 扩展插件包）
- `PUT /canvases/:canvasId` 接受 `edges`、画板和元素的 `locked`。连线上限 400，重复端点按方向去重，自环返回 `SELF_EDGE_FORBIDDEN`，悬空连线自动移除。`.smc` 保留这些状态。
- `GET/POST /canvases/:canvasId/selection` 读取或写入选区与视口。它不占用内容版本，也不触发 `canvas-updated`。
- `PATCH /canvases/:canvasId/artboards/:nodeId/layers/:layerId` 局部修改图层并返回撤销快照路径。画板 `PUT` 支持 `locked` 与 `force`，画板 `DELETE` 支持 `?force=true`。
- `POST /canvases/:canvasId/camera` 保存相机坐标与最近活跃画布，保持 `revision`。
- `GET /canvases/:canvasId/events` 推送 `canvas-updated`，包含 `canvasId`、`revision`、`updatedAt`。
- 编辑器在可见时还会低频读取画布摘要版本，追赶漏收的事件并发现新建画布。远端版本会在当前拖动或本地未保存编辑结束后应用，保留当前视口和仍有效的选区。
- `DELETE /canvases/:canvasId/artboards/:nodeId` 永久删除。普通画布保存移除节点时保留其 SVG 文件，使当前会话仍可撤销。分享包只包含登记中的画板。
- `POST /canvases/:canvasId/images/copy` 接受 `{ sourceCanvasId, imagePath }` 并返回目标文件名、原图尺寸与字节数。
- `POST /canvases/:canvasId/artboards`、`POST /canvases/:canvasId/import` 接受可选 `width`、`height`、`spec`、`groupId`。
- `POST /canvases/:canvasId/artboards/:nodeId/duplicate`（深拷贝 SVG 画板）
- 跨画布粘贴复用画板复制接口，传入 `sourceCanvasId` 和 `expectedSourceRevision`。服务端从源画布的同一已保存版本复制 SVG 和画板属性。版本冲突返回 `409 REVISION_CONFLICT`。组合画板的部件均已复制时，可用 `copiedNodeIds` 指定源部件到目标画板的 ID 映射。
- `POST /canvases/:canvasId/assemblies`、`PUT /canvases/:canvasId/assemblies/:nodeId`（创建/更新组合装配与分组）
- `POST /canvases/:canvasId/images`、`GET /canvases/:canvasId/images/:fileName`（上传/读取粘贴或拖入的 PNG/JPG/WebP/GIF 参考图）
- `POST /canvases/:canvasId/artboards/:nodeId/deliver`（交付到 `assets/svg/`）

---

## 5. 静态规范体检规则

`inspectSvgContent` 与 `svg validate` 自动检查以下规则：

| 错误/警告码                      | 级别    | 说明                                                                         |
| :------------------------------- | :------ | :--------------------------------------------------------------------------- |
| `EMBEDDED_RASTER`                | `error` | 检测到嵌入位图 `<image>`，违反纯矢量规范                                     |
| `DOUBLE_DASH_ID`                 | `error` | 节点 `id` 包含保留分隔符 `--`                                                |
| `MISSING_VIEWBOX`                | `warn`  | 根 `<svg>` 缺少显式 `viewBox`                                                |
| `UNSAFE_MARKUP`                  | `warn`  | 检测到 `<script>`、`foreignObject` 或 `on*` 事件属性（预览时自动剥离）       |
| `INVALID_PIVOT` / `INVALID_SEAL` | `warn`  | `data-pivot` 或 `data-seal` 坐标格式无效（应为空格或逗号分隔的两个有限数字） |
| `DISLOCATED_PIVOT`               | `warn`  | 枢轴偏出几何包围盒的距离超过 24 单位和长边 65% 两者中的较大值，返回建议中心  |
| `MAIN_THREAD_CSS_ANIMATION`      | `warn`  | CSS 声明 `@property` 或 `:has()`                                             |
| `HEAVY_SVG_EFFECT`               | `warn`  | 动画使用高斯模糊、复杂滤镜或超过 6 个遮罩                                    |
| `SUSPECTED_AUTO_TRACE`           | `warn`  | 文件超过 600 KiB 且路径超过 300 条，或单条路径的 `d` 超过 16,000 字符        |
| `UNREACHABLE_HIDDEN_LAYER`       | `warn`  | 初始隐藏图层缺少显式或内联的显隐控制                                         |
| `ANIMATED_SVG_NO_TIMELINE`       | `warn`  | 存在 CSS 或 SMIL 动画，显式或内联配置缺少 `timeline.segments`                |

图层的 `bbox` 使用 SVG 用户坐标，计入元素自身的平移及缩放。分组聚合其子元素的几何。文字包围盒按文本和字号估算，路径会计算曲线和圆弧的极值。

---

## 6. 画布交互底座与快捷键速查

画布支持无限点阵平移缩放、多选框选（空白拖曳 / `Shift+点击`）、智能对齐吸附线、多选对齐/等距分布/网格整理、撤销重做与通用协作批注。拖动对象或拉角调整尺寸时，边缘可吸附到其他对象的边缘或中心线。图片和 SVG 画板等比缩放时，吸附会保留原比例。

| 快捷键                          | 功能                                                                                                                                                                |
| :------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `V` / `H`                       | 切换选择工具 / 抓手工具                                                                                                                                             |
| `Space`（按住）                 | 临时平移画布                                                                                                                                                        |
| `F` / `T` / `S`                 | 分区（拖曳框出分组，移动分区自动带走内部对象）/ 文本 / 便签                                                                                                         |
| `R`                             | 矩形框（仅做批注，不带动框内对象）                                                                                                                                  |
| `P` / `A` / `E`                 | 画笔（自由矢量笔迹）/ 箭头 / 审核印章（`✓ 通过` `✕ 返修` 等）                                                                                                       |
| `Shift+拖拽`                    | 箭头按 45° 吸附（含横竖）；画笔拉直；矩形框、分区画正方形；移动对象锁水平或垂直轴                                                                                   |
| `Shift+拖缩放点`                | 批注保持比例；SVG 和图片默认等比，按住 Shift 临时解除                                                                                                               |
| `Alt+拖拽`                      | 矩形框、分区从中心画；拖缩放点从中心改尺寸；移动时关闭对齐吸附                                                                                                      |
| `N` / `C` / `G`                 | 新建空白 SVG / 打开组合装配面板 / 新建试玩沙盒舞台                                                                                                                  |
| `I` / `L`                       | 开关右侧详情面板 / 跳转到可折叠图层树                                                                                                                               |
| `[` / `]`                       | 将选中对象置于底层 / 置于顶层                                                                                                                                       |
| `Shift+H` / `O`                 | 选中画板左右镜像 / 开关 Pivot·Seal 标尺叠加                                                                                                                         |
| `↑↓←→` / `Shift+方向键`         | 选中对象微移 1px / 10px（操控沙盒舞台时自动切换为角色移动键）                                                                                                       |
| `Cmd/Ctrl + Z` / `Shift+Z`      | 撤销 / 重做                                                                                                                                                         |
| `Cmd/Ctrl + C` / `Cmd/Ctrl + V` | 复制或粘贴单个及多个画布对象。可在同一项目的不同画布和页面间粘贴，也支持粘贴系统剪贴板中的图片、SVG 文件和 SVG 原文                                                 |
| `Cmd/Ctrl + D`                  | 原地创建选中 SVG 画板或画布元素的独立副本                                                                                                                           |
| `Cmd/Ctrl + G` / `Shift+G`      | 画布对象打组（整组迁移、按 `Alt` 点选组内单个元素）/ 取消打组                                                                                                       |
| 鼠标右键菜单                    | 「复制画布对象」复制选中对象，「粘贴上次复制的画布对象」从当前作用域取回。另有复制图片到系统剪贴板、复制透明 PNG、复制验收台 ID，以及 Windows 上的「复制 SVG 文件」 |
| 拖放文件到画布                  | 支持同时拖入 `.svg` 与 `PNG/JPG/WebP/GIF` 参考图片到鼠标落点                                                                                                        |
| `Cmd/Ctrl + 0` / `1` / `±`      | 平滑适应画布 / 重置 100% / 放大缩小                                                                                                                                 |
| `Delete` / `Backspace`          | 删除全部选中对象                                                                                                                                                    |
| `Esc` / `?`                     | 退出沙盒操控 / 逐级关闭弹层 / 取消选中 / 打开快捷键速查                                                                                                             |

箭头工具和选中箭头后的浮动工具条都可切换开口、实心、双向、虚线和无箭头直线。旧箭头未设置样式时仍显示为开口箭头。矩形框支持颜色和绘制线宽；点击边缘选中矩形框，点击框内仍可选中下方的图片或其他对象。矩形框和箭头样式都随画布保存和导出。

---

## 7. 交互验收舞台

舞台支持画布内安装的 `plugin-iframe` 和本机 `custom-url`。前者通过 `pluginId`、`pluginEntry` 选择入口，`pluginState` 保存插件自有的 JSON 状态，`boundNodeIds` 绑定画板。舞台外观使用 `background`（`studio-dark`、`studio-light`、`checker`、`transparent`），可配置 `stageZoom`、`playbackSpeed` 与 `autoPlay`。

已安装插件的画布卡片会显示验收台初始化后的静态封面。封面按桌面视口排版，必要时扩展以容纳插件页面的文档溢出。卡片封面和原地播放均等比居中，插件内部可滚动面板保留滚动。点「播放」在卡片内播放，点「停播」返回封面，点「打开验收台」可进入大窗。`stageZoom` 用于大窗画面缩放。画布同时只保留一个活动验收台 iframe。大窗打开时暂停底层画板动画，最小化或关闭后恢复。`autoPlay` 控制大窗打开后是否自动播放。

右上角「画板」页按画布列出验收台，可点击定位。删除验收台会先确认，删掉最后一个使用该插件的舞台时，插件一起从画布和选项移除。当前会话撤销可恢复舞台及插件，重启后无法找回。以前留下的未绑定插件可在验收台设置的「未绑定插件」中单独确认删除。

```json
{
  "schema": 1,
  "title": "视觉验收工作台",
  "sceneType": "plugin-iframe",
  "pluginId": "visual-review",
  "pluginEntry": "index.html",
  "pluginState": { "showOverlay": true },
  "boundNodeIds": ["42b03c8f-c0a2-4be3-aaca-a12084f798ea"],
  "background": "studio-dark"
}
```

将入口文件与依赖放在同一目录，运行 `taptap-maker svg plugin push --standalone --canvas-id ID --dir ./review --plugin-id visual-review --bind-stage --json`。已有舞台可用 `--stage-id ID` 更新。发布给合作者时导出 `.smc`，其中包含画板、参考图、插件和舞台数据。消息契约见 [Maker SVG Canvas iframe SDK](MAKER_SVG_CANVAS_PLUGIN_SDK.md)。

### 通用画板契约与动态绑定

新板建议统一采用 `viewBox="0 0 512 512"`、`ground=448`。这两个值是对齐参考，原画板尺寸和骨架由其自身契约决定。图层按绘制顺序分组，`data-pivot` 和 `data-anchor-<name>` 使用所属图层的局部坐标。按适用档位执行 `svg validate` 并抽查动画的静止与极限帧。

| 分类                 | 语义层                                   | 锚点示例               | 标准片段              | 控件               |
| -------------------- | ---------------------------------------- | ---------------------- | --------------------- | ------------------ |
| `character`          | back / root / body / front               | origin、ground、attach | idle、active          | variant、intensity |
| `prop`               | back / root / body / moving / front      | origin、ground、attach | idle、activate        | state、amount      |
| `vfx`                | back / root / core / front               | origin、ground、extent | enter、sustain、exit  | intensity、scale   |
| `interactive-object` | back / root / surface / feedback / front | origin、ground、focus  | idle、activate、reset | state、progress    |

- **零副本**。插件从绑定画板读取 SVG 和 Spec，禁止内联美术或手绘回退。
- **缺则明报**。缺板、缺片段或缺宿主能力时，在舞台明确显示缺项。
- **同源实测**。在唯一正式控制台，用相同片段、时刻和控件值比较原生与插件帧，并验证编辑后的实时同步。
- **不动原稿骨架**。规范对齐时保留已定型的图层 ID、层级、变换和动作结构。

画板检查器可维护分类和标签，标签去重、去空白，单个最多 48 字符，每板最多 16 个。舞台的动态规则按分类或标签匹配，加上显式加入项，然后剔除显式排除项。手动规则使用 `boundNodeIds`，缺省表示所有画板，空数组表示零画板。大窗「权威源诊断」显示当前绑定、原生审校、版本、时间轴和插件审计。

大画板体检报告体积、元素数、疑似重复隐藏子树、过密 CSS 关键帧和退化贝塞尔。曲线预设包含缓出、过冲、急停和呼吸。画板检查器的「枢轴与锚点」可在源图层上显示并拖动已有锚点。

### 7.1 完整 SVG 结构树与图层属性直写编辑（「图层」面板）

右侧检查器「图层」面板已支持对任意 SVG 画板的完整结构树控制，所有结构与属性修改直接序列化写回纯净原始 SVG（经 `PUT /canvases/:canvasId/artboards/:nodeId` 持久化并自动同步关联组合画板，支持一键撤销）：

- **结构浏览与元素粒度**：支持折叠/展开 `<g>` 树、关键字过滤、预览显隐 / Solo，以及切换「含图形」展开编辑 `<path>` / `<rect>` / `<circle>` / `<ellipse>` / `<polygon>` / `<line>` / `<text>` / `<use>` 等具体图元；无 `<g>` 的 SVG 自动列出全部图元。
- **所属关系与层级顺序**：
  - 支持在树内直接 **拖拽排序**（行上/下蓝线插入前/后）与 **拖入分组**（拖到 `<g>` 中部蓝框内成为子层、拖到顶部根画布区移出至 `<svg>` 顶层），自动防循环嵌套；
  - 选中图层属性卡提供 **「所属父级」下拉选择器**、**置底 / 下移 / 上移 / 置顶** 四向 Z-Order 按钮、**新建组 / 编组 / 解组 / 复制 / 删除** 以及 **显示名 (`data-label`) 与 `#id` 重命名**（自动防重名与 `--` 保留符校验）。
- **位置、坐标与枢轴**：
  - 实时编辑 `transform`（`位置 X/Y`、`旋转 °`、`缩放 X/Y` + 一键归零）；
  - 选中基础图元时自动展开 **原生几何坐标**（如 `x/y/width/height/rx`、`cx/cy/r`、`x1/y1/x2/y2`、`font-size`）；
  - 直接编辑或自动取包围盒中心写入 **`data-pivot`** 枢轴坐标。
- **样式与外观**：支持 `fill` / `stroke`（拾色器 + Hex + 无 / 继承）、`stroke-width` 线宽、`opacity` 不透明度、`mix-blend-mode` 混合模式以及写入/移除源码 `display="none"`。

---

## 8. V2 混合工作流：声明式轨道、骨骼微创与 UrhoX 交付

V2 保持 `SvgAssetSpec.schema: 1` 并通过能力位 `timelineTracksV1` 公告支持，兼容全部既有标准 SVG 与原生 CSS/SMIL 画板。

### 8.1 0→1 自由创稿与皮骨分离工作流

- **0→1 首稿零束缚**：首次照参考图只生成标准 SVG，不强制预拆骨骼或写轨道；画板验收通过后可独立于整板锁定（`node.locked`）冻结底稿（`node.baseFrozenHash`），在卡片顶眉显示「底稿已冻结」（源字节变化时提示「底稿有新版本」），右侧「验收」支持无闪烁切换「底稿 / 动效」。
- **1→N 动效与局部迭代**。读取 `inspect` 和 `workflowHint`，改动效用 `svg update --spec` 提交保留原字段的完整 Spec。用 `svg patch-layer` 改局部外观。用户明确要求对比透视、风格或拓扑时，用 `svg push --placeholder --link-from` 创建对照稿。
- **6 分量 2D 仿射几何与微创事务**：
  - `inspect` 支持 `include_geometry` / `layer_ids` / `neighbors` / `max_depth`，返回精确 6 分量 `localToParent/parentToRoot/localToRoot`、`bboxLocal/bboxRoot`、`pivotLocal/pivotRoot` 与邻层锚点；
  - `set_pivots`（CLI `svg set-pivots` / HTTP `POST /layers/set-pivots`）批量写入 `local`/`root` 空间 `data-pivot`；
  - `reparent_layer`（CLI `svg reparent-layer` / HTTP `POST /layers/reparent`）支持 `dryRun` 预演、默认静止姿态矩阵补偿 $A' = P_{\text{new}}^{-1} P_{\text{old}} A$，对不可逆/近似矩阵、环嵌套、跨 `<defs>/mask/clip` 或未授权破坏遮挡序返回 `REPARENT_UNSAFE`；
  - 所有微创写入共用画布锁 + `expectedRevision` + `baseContentHash` 校验与可验证撤销记录，且保留进行中的 `repairTask` 与 `reviewRound`。

用户确认定版后执行 `svg update SCOPE --canvas-id ID --node-id NODE --freeze-base=true --json` 保存当前内容哈希，解冻用 `--unfreeze-base=true`。冻结画板的 SVG 字节变化会返回 `409 BASE_FROZEN`。若已获用户批准，开始返修后在完成请求中加 `--allow-frozen-base-overwrite=true`。冻结状态和正文同次修改时按操作前的冻结状态校验。

微创回执 `baseFrozenDrift` 表示当前 SVG 是否偏离冻结哈希。漂移时先核对静止与极限帧，用户确认后用 `--freeze-base=true` 同步底稿。单板检视、占位、提交、返修及微创回执的 `workflowHint` 提供 `stage`、`summary`、`recommendedActions` 和 `nextCommands`。后续命令包含作用域、`cli.args` 及适用的 `requires`。独立画布须先确认绑定项目才可交付 UrhoX.

### 8.2 五通道声明式轨道与统一采样

- `timeline.tracks` 覆盖 5 大类（`transform.pose`、`appearance.visibility/opacity/frameSwap`、`trimPath.strokeProgress`、`paint.fill/stroke/glowIntensity`、`clipMask.clipPath/mask/affineClip`），由零 DOM 共享采样器 `trackSampler.ts`（含 De Casteljau 片段裁切）驱动前端热层（`NativeTimelinePlayer` Pose Sink + 预解析句柄）、无头 CDP 渲染（`render.ts`）与 SVG Baker；
- 首批 AI 动效提示优先刚性姿态 + 显隐/透明度（建议单板 ≤6 个动层、2–4 键/段），同一元素同物理属性与既有 CSS/SMIL 冲突时显式报 `TRACK_PROPERTY_CONFLICT`；
- 空闲、暂停、隐藏页及真实视口外热卡零新增采样，枢轴与骨骼父子连线 QA Overlay 默认关闭且零子 DOM。

时间轴精修待办由评审贴的 `review.timelineTarget` 保存。字段为最多 32 个 `trackIds`、可选帧时间 `atMs`、区间 `rangeMs`、`segmentId` 和 `intent`。时间使用非负毫秒，倒序区间会归为升序。CLI 的 `context` / `inspect` 在 `pendingReviews` 中返回选区。

按 `nextAction` 先调用 `svg inspect --geometry=true`，再保留现有 Spec 的其他字段并编辑选中的 `timeline.tracks`。HTTP 在原画板 `PUT` 提交 `{ "reviewId": "STAMP_ID", "spec": { ... }, "summary": "调整说明" }`。CLI 用 `svg update SCOPE --canvas-id ID --node-id NODE --spec SPEC.json --review-id STAMP_ID --summary TEXT --json`。均须省略 SVG 正文和返修阶段。成功后同事务将对应评审推进到 `revised`，原画板 SVG 与冻结哈希保持不变。已终审的评审不能再次提交。

### 8.3 三档导出与 UrhoX 优先交付

- **UrhoX `UI.Sprite` 多动画精灵表**（CLI `svg export-urhox-sprite` / HTTP `POST /export-urhox-sprite`）：直接复用无头透明 PNG 帧缓冲（不裁剪 `--strip` 验收图），按半开区间 `[start, end)` 与累计取整毫秒 `duration` 打包 `spritesheet.{json,png}`（多片段含 `sprite.json`），经 staging 原子发布并调用官方 `generate_resource_meta` 补齐 `.meta`（覆盖时保留已有合法 UUID）；
- **标准单文件动画 SVG（Web CSS 烘焙）**（CLI `svg bake` / HTTP `POST /bake`，`profile: "web-css"`）：生成零 `<script>` 纯标准 CSS `@keyframes` 单文件 `.svg`，内联 `baked.compiledTrackIds` 防止重开双重动画；
- **UrhoX 静态矢量预检（`profile: "urhox-svg"`）**：保守核对 UrhoX `UI.Svg` 边界（不支持浏览器 CSS 动画、`filter`/`mask`），命中不支持特性时诚实诊断并引导切换 `UI.Sprite` 精灵表；
- **分层源稿包（`.maker-svg-pack.json`）**：前端支持一键导出并在画布拖放/文件选择双向回读恢复 SVG、`spec` 与 `baseFrozenHash`。
