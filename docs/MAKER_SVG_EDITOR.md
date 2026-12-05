# Maker SVG 编辑器使用与协作指南

本文档面向开发者与 AI Skill 作者，说明 Maker 创作台「SVG 编辑器」的目录隔离、CLI 控制面、声明式控件协议（`SvgAssetSpec`）、多 SVG 组合装配（`compose`）、人机批注协作与静态体检规范。

---

## 1. 定位与目录隔离

SVG 编辑器是 Maker 控制台内置的**通用纯矢量无限画布 + 活体拆层验收与组合装配台**，源码位于 `src/maker/svgEditor/`：

- **项目绑定模式**（推荐，控制台选中本地项目或 CLI 传入 `--target-dir`）：
  - 画布索引、草稿 SVG 与组合产物保存在 `<project>/.maker/svg-canvases/<canvasId>.json` 与 `<project>/.maker/svg-canvases/<canvasId>/svgs/<nodeId>.svg`。
  - 写入前强制校验 `.maker/` 已被 Git 忽略（否则返回 `409 GITIGNORE_REQUIRED`），避免草稿误提交。
  - 验收通过后通过「交付」或 `svg deliver` 落盘到 `<project>/assets/svg/`（或指定的 `assets/.../*.svg`）；目标已存在时默认返回 `409 TARGET_EXISTS`，需显式 `--overwrite`。
- **独立模式**（未绑定项目）：
  - 保存于 `${TAPTAP_MAKER_HOME}/svg-canvases/`，仅支持下载 `.svg`，仅保存于独立画布存储中。

未指定画布链接时，空白存储首次打开编辑器会自动导入随包内置的「教程画布」。教程包含离线 SVG、参考图和验收插件，不需要 CDN。也可从画布菜单或空态手动打开；已有教程原样复用，缺失时才导入。「新建空白画布」始终不带入教程或任何项目资产。

目录隔离不限制分享：用 `.smc` 在独立模式与项目模式之间导入、导出画布。项目专属验收逻辑走[画布级 iframe SDK](MAKER_SVG_CANVAS_PLUGIN_SDK.md)，不固化在新建流程。

---

## 2. AI 协作 CLI 命令参考

先运行 `taptap-maker svg capabilities --json` 获取子命令用法、控件和时间轴字段、iframe 消息、QA 规则和两份可保存为 SVG 的示例。`svg guides --json` 提供画布和 iframe 手册。

画布命令必须明确选择 `--target-dir PATH` 或 `--standalone`。独立模式须与打开画布的控制台使用相同的 `TAPTAP_MAKER_HOME`。执行写入前用 `svg list SCOPE --json` 查看画布，再传入 `--canvas-id ID`。返回的 `activeCanvasId` 是最近保存相机的画布，可用来核对用户正在操作的画布。`inspect` 在只有一张画布时可以省略 ID。`push --create-canvas` 仅在空存储中新建画布。写命令可带 `--expected-revision N`，使旧版本写入返回 `REVISION_CONFLICT`。相机保存不占用内容版本。

| 命令                                            | 参数与用途                                                                                                                     |
| :---------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------- |
| `list` / `create`                               | 列出当前范围内画布 / 新建空白画布，可传 `--title`                                                                              |
| `inspect`                                       | 查询画布，可加 `--node-id ID` 查看指定画板的验收摘要                                                                           |
| `validate`                                      | `--file PATH [--spec JSON_PATH_OR_OBJECT]` 离线检查，发现错误时退出码为 1                                                      |
| `push`                                          | `--file PATH` 推送新画板，可指定 `--spec`、尺寸、坐标、分组和标题                                                              |
| `update`                                        | `--node-id ID` 更新画板，可传 `--file`、`--spec`、`--clear-spec` 或 `--title`                                                  |
| `delete` / `duplicate`                          | `--node-id ID` 永久删除 / 复制画板                                                                                             |
| `compose`                                       | `--parts JSON_PATH` 创建组合，附 `--node-id ID` 更新已有组合                                                                   |
| `stage`                                         | `--stage-id ID` 定位舞台，`--config JSON_PATH` 写入配置，`--export JSON_PATH` 导出配置                                         |
| `plugin list` / `plugin push` / `plugin remove` | 列表、`--dir FOLDER` 安装、`--plugin-id ID` 移除。安装时可加 `--bind-stage`，并用 `--stage-id`、`--stage-title` 定位或命名舞台 |
| `image list` / `image add`                      | 查看参考图路径与尺寸，或用 `--file IMAGE_PATH` 添加 PNG、JPG、WebP、GIF                                                        |
| `group` / `ungroup`                             | `--ids ID,ID` 打组，或 `--group-id ID` 解组                                                                                    |
| `render`                                        | `--file PATH` 或 `SCOPE --canvas-id ID --node-id ID`，加 `--out IMAGE.png` 导出静帧                                            |
| `deliver`                                       | 项目模式下加 `--node-id ID [--to assets/svg/name.svg]`，将通过验收的画板交付到项目资源目录                                     |

`validate`、`push`、`update` 和 `inspect` 返回 `specSummary`、`uncontrolledWarnings`、`nextSteps` 与 `linkedAnnotations`。多画板的 `inspect` 在各节点内给出独立的 `specSummary`，可用 `--node-id` 选出一个节点作为顶层摘要。近邻批注以箭头指向点或批注外接框距离吸附到最近画板，最大间距 260px。画笔默认返回点数与包围盒，`--raw-items=true` 返回原始点。图片项的 `filePath` 是绝对路径，`byteSize` 是磁盘文件大小。

`svg render` 使用本机 Edge、Chrome 或 Chromium。`--background` 支持 `transparent`、`dark`、`light`、`checker`。例如 `taptap-maker svg render --file demo.svg --out frame.png --time-ms 500 --set arm=25 --zoom 2 --json`。`--set` 也接受 JSON 对象。可传 `--width`、`--height`，只传一边时保持视口比例。`--time-ms` 将 CSS 和 SMIL 暂停在对应毫秒帧。浏览器可执行文件可通过 `TAPTAP_MAKER_SVG_BROWSER` 指定。

### 2.1 选区、连线与锁定

- `svg selection --standalone --json` 返回当前选中的画板、元素、分区、图层及视口。多个画布时传 `--canvas-id ID`。选择状态单独保存，不改变画布版本。
- `svg link --standalone --canvas-id ID --from A --to B --from-side right --to-side left --label "待复核"` 创建有向连线。用 `svg unlink --standalone --canvas-id ID --edge-id ID` 删除。也可传同一组 `--from` 与 `--to`。
- `svg lock --standalone --canvas-id ID --node-id ID` 锁定画板，加 `--unlock` 解锁。修改或删除锁定画板时，`--force` 允许本次操作。`--expected-revision N` 可保护协同写入。
- `svg inspect --standalone --canvas-id ID --node-id ID --json` 显示 `upstreamEdges`、`downstreamEdges`、对端对象及 `deliveryReadiness`。读取分区时用 `--frame-id ID`，读取相交区域时用 `--region "x,y,width,height"`。可同时使用两个过滤条件。分页先返回画板，再返回其他元素，每页默认 100 项，支持 `--limit 1..100`。下一页保留相同过滤条件并传 `--cursor`。收到 `STALE_CURSOR` 后从第一页重查。

`svg patch-layer` 根据 `--layer-id` 定位源 SVG 的一个元素。`--label=""` 或 `--transform=""` 清除属性，`--pivot "X Y"` 设置枢轴，`--clear-pivot` 清除枢轴，`--display` 接受 `none`、`inline`、`clear`。`--replace-file PATH` 读取一个完整 SVG 元素并保留原 ID。返回的 `undoPath` 指向该画板最近一次局部修改前的完整 SVG。

### 2.2 校验档位与序列帧

`validate`、`push` 与 `update` 接受可选的 `--profile`，省略时沿用常规 QA。`static` 要求有效 `viewBox` 和零个 QA 错误。`layered` 额外要求至少两个图层，`rigged` 要求有效枢轴或控件。`animated` 要求检测到动画，并有时间轴片段或至少一个控件。它在同一无头浏览器中比较 0ms 和首段中点的帧。无分段时取时长的一半，最多 350ms。像素变化比例小于 0.0005 时返回 `DEAD_ANIMATION_ZERO_MOTION`。`deliveryReadiness` 列出各项计数和本次验证的像素变化比例。

使用 `taptap-maker svg render --file demo.svg --out strip.png --strip 4 --duration-ms 900 --transparent --json` 在同一浏览器会话截取四帧。输出含毫秒标记与分隔线，`outputPath`、`stripFrames`、`sampleTimestampsMs` 描述生成结果。时间点包含起点与终点，默认以时间轴时长或 1000ms 拍摄，可用 `--time-ms` 设置起点。

## 3. 声明式控件协议（`SvgAssetSpec` · `schema: 1`）

控件、时间轴和视图预设共用 `SvgAssetSpec` 的 `schema: 1`。生效顺序为显式 `--spec`、同目录 `<stem>.spec.json`、内联 `<metadata id="maker-spec">`（或 `type="application/maker-svg-spec+json"`）、自动派生。`svg update --file` 保留已保存的显式配置，`--spec` 替换，`--clear-spec` 清除后重新检查内联与自动配置。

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

### 3.3 五类通用绑定原语（`bindings`）

| `kind`        | 适用控件            | 关键字段                                                                                                              | 行为                                                                                                          |
| :------------ | :------------------ | :-------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------ |
| `visibility`  | `toggle`            | `targetIds: string[]`, `mode?: 'show' \| 'hide'`                                                                      | 按开关切换目标 SVG 节点（按原始 `id` 匹配）的显隐                                                             |
| `transform`   | `slider` / `toggle` | `targetIds`, `translateX?`, `translateY?`, `rotate?`, `scaleX?`, `scaleY?`, `opacity?`, `pivot?: [x, y]`              | 将控件归一化值 `t ∈ [0, 1]` 线性插值到目标节点的 SVG 变换与透明度；未指定 `pivot` 时自动读取节点 `data-pivot` |
| `affine-clip` | `slider`            | `targetSelector?`, `crossfadeTargetGroup?`, `crossfadeSuffix?`, `crossfadeStart?`, `crossfadeEnd?`, `linkedSelectId?` | 沿 `path[data-seal="yL yR"]` 执行仿射斜切裁剪，保持被裁内容（如虹膜）不压扁，并在高进度区间平滑淡入闭合替身组 |
| `pivot-sway`  | `toggle`            | `targetSelector?`, `amplitude?`, `speed?`                                                                             | 驱动所有匹配 `[data-pivot="x y"]` 的节点按错峰相位绕枢轴做正弦轻摆                                            |
| `auto-pulse`  | `toggle`            | `targetControlId`, `intervalSec?`, `pulseSec?`                                                                        | 周期性脉冲驱动任意 `slider` 控件（如自动眨眼、循环强调、明暗渐变）                                            |

### 3.4 新增表情与自定义验收的选型（均不修改基座源码）

- **静态新增表情 / 形态 / 配件开关**：在 SVG 中增加对应图层后，通过 `svg update --spec <spec.json>`（或同目录 `<name>.spec.json`）提交该画板自己的 `SvgAssetSpec`，即可直接在右侧原生「验收」面板扩展任意数量的表情按钮、滑块和视角预设，配置随画布 JSON 与 `.smc` 保存。
- **动态表情演出 / 骨骼步态 / 物理弹簧 / 按键交互**：在当前画布的 `plugins/<pluginId>/` 安装画布级 `iframe` 扩展插件，通过 `maker:request-svg` 读取同画布真实 SVG 驱动图层（详见 [MAKER_SVG_CANVAS_PLUGIN_SDK.md](MAKER_SVG_CANVAS_PLUGIN_SDK.md)）。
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

- `GET /info`（作用域、存储提示与内置 AI 手册索引）、`GET /guides`（提取内置三份 AI 手册原文 Markdown 与解析后的 `tokens`）
- `GET /canvases`、`POST /canvases`、`GET/PUT/DELETE /canvases/:canvasId`（`PUT` 支持保存 `nodes`、`items`、`groups`）
- `POST /canvases/seed-tutorial`（打开当前存储范围内的默认教程画布；返回 `{ canvas, reused }`，首次导入 `201`，复用 `200`）
- `GET /canvases/:canvasId/export-bundle`、`POST /canvases/import-bundle`（导出/导入包含 SVG、参考图与画布级 `plugins/` 的 `.smc` 分享包）
- `GET/PUT/DELETE /canvases/:canvasId/plugins/:pluginId`（查询、安装或删除当前画布私有的 `iframe` 扩展插件包）
- `PUT /canvases/:canvasId` 接受 `edges`、画板和元素的 `locked`。连线上限 400，重复端点按方向去重，自环返回 `SELF_EDGE_FORBIDDEN`，悬空连线自动移除。`.smc` 保留这些状态。
- `GET/POST /canvases/:canvasId/selection` 读取或写入选区与视口。它不占用内容版本，也不触发 `canvas-updated`。
- `PATCH /canvases/:canvasId/artboards/:nodeId/layers/:layerId` 局部修改图层并返回撤销快照路径。画板 `PUT` 支持 `locked` 与 `force`，画板 `DELETE` 支持 `?force=true`。
- `POST /canvases/:canvasId/camera` 保存相机坐标与最近活跃画布，保持 `revision`。
- `GET /canvases/:canvasId/events` 推送 `canvas-updated`，包含 `canvasId`、`revision`、`updatedAt`。
- `DELETE /canvases/:canvasId/artboards/:nodeId` 永久删除。普通画布保存移除节点时保留其 SVG 文件，使当前会话仍可撤销。分享包只包含登记中的画板。
- `POST /canvases/:canvasId/images/copy` 接受 `{ sourceCanvasId, imagePath }` 并返回目标文件名、原图尺寸与字节数。
- `POST /canvases/:canvasId/artboards`、`POST /canvases/:canvasId/import` 接受可选 `width`、`height`、`spec`、`groupId`。
- `POST /canvases/:canvasId/artboards/:nodeId/duplicate`（深拷贝 SVG 画板）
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

画布支持无限点阵平移缩放、多选框选（空白拖曳 / `Shift+点击`）、智能对齐吸附线、多选对齐/等距分布/网格整理、撤销重做与通用协作批注：

| 快捷键                          | 功能                                                                                                       |
| :------------------------------ | :--------------------------------------------------------------------------------------------------------- |
| `V` / `H`                       | 切换选择工具 / 抓手工具                                                                                    |
| `Space`（按住）                 | 临时平移画布                                                                                               |
| `F` / `T` / `S`                 | 分区（拖曳框出分组，移动分区自动带走内部对象）/ 文本 / 便签                                                |
| `R`                             | 矩形框（仅做批注，不带动框内对象）                                                                         |
| `P` / `A` / `E`                 | 画笔（自由矢量笔迹）/ 箭头 / 审核印章（`✓ 通过` `✕ 返修` 等）                                              |
| `Shift+拖拽`                    | 箭头按 45° 吸附（含横竖）；画笔拉直；矩形框、分区画正方形；移动对象锁水平或垂直轴                          |
| `Shift+拖缩放点`                | 批注保持比例；SVG 和图片默认等比，按住 Shift 临时解除                                                      |
| `Alt+拖拽`                      | 矩形框、分区从中心画；拖缩放点从中心改尺寸；移动时关闭对齐吸附                                             |
| `N` / `C` / `G`                 | 新建空白 SVG / 打开组合装配面板 / 新建试玩沙盒舞台                                                         |
| `I` / `L`                       | 开关右侧详情面板 / 跳转到可折叠图层树                                                                      |
| `[` / `]`                       | 将选中对象置于底层 / 置于顶层                                                                              |
| `Shift+H` / `O`                 | 选中画板左右镜像 / 开关 Pivot·Seal 标尺叠加                                                                |
| `↑↓←→` / `Shift+方向键`         | 选中对象微移 1px / 10px（操控沙盒舞台时自动切换为角色移动键）                                              |
| `Cmd/Ctrl + Z` / `Shift+Z`      | 撤销 / 重做                                                                                                |
| `Cmd/Ctrl + C` / `Cmd/Ctrl + V` | 复制 / 粘贴已有 SVG 画板、沙盒舞台、批注、分组；画布内复制优先于系统剪贴板历史截图，外部新截图仍可直接粘贴 |
| `Cmd/Ctrl + D`                  | 原地创建选中 SVG 画板或画布元素的独立副本                                                                  |
| `Cmd/Ctrl + G` / `Shift+G`      | 画布对象打组（整组迁移、按 `Alt` 点选组内单个元素）/ 取消打组                                              |
| 鼠标右键菜单                    | 画板/沙盒快捷试玩、编辑部件、重命名、打组、置顶/置底、交付、下载，或空白处快速创建                         |
| 拖放文件到画布                  | 支持同时拖入 `.svg` 与 `PNG/JPG/WebP/GIF` 参考图片到鼠标落点                                               |
| `Cmd/Ctrl + 0` / `1` / `±`      | 平滑适应画布 / 重置 100% / 放大缩小                                                                        |
| `Delete` / `Backspace`          | 删除全部选中对象                                                                                           |
| `Esc` / `?`                     | 退出沙盒操控 / 逐级关闭弹层 / 取消选中 / 打开快捷键速查                                                    |

箭头工具和选中箭头后的浮动工具条都可切换开口、实心、双向、虚线和无箭头直线。旧箭头未设置样式时仍显示为开口箭头。矩形框支持颜色和绘制线宽；点击边缘选中矩形框，点击框内仍可选中下方的图片或其他对象。矩形框和箭头样式都随画布保存和导出。

---

## 7. 交互验收舞台

舞台支持画布内安装的 `plugin-iframe` 和本机 `custom-url`。前者通过 `pluginId`、`pluginEntry` 选择入口，`pluginState` 保存插件自有的 JSON 状态，`boundNodeIds` 绑定画板。舞台外观使用 `background`（`studio-dark`、`studio-light`、`checker`、`transparent`），可配置 `stageZoom`、`playbackSpeed` 与 `autoPlay`。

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
