# Maker SVG Canvas iframe SDK

编辑器顶栏「AI 手册」可阅读、复制原文或下载。与本协议配套的条目包括：

- 「基座工作流与 CLI」（`canvas-handbook`）：资产分层、原生验收和交付流程。
- 「角色与骨骼绑定」（`svg-character-rig-studio`）：分层角色、表情眨眼、轻摆及按需物理求解。
- 「iframe 验收台协议」（`iframe-plugin-sdk`）：安装、舞台绑定、消息契约、封面和分享包验收。

AI 可通过 CLI `taptap-maker svg guides [--id <id>] --json` 或本机控制台 `GET /api/svg-editor/guides`（项目模式为 `GET /api/projects/:projectId/svg-editor/guides`）提取 Markdown。协议类型见 [pluginProtocol.ts](../src/maker/svgEditor/pluginProtocol.ts)，资产和命令见 [MAKER_SVG_EDITOR.md](MAKER_SVG_EDITOR.md)。

显隐、表情预设、轻摆、眼球位置、眨眼和短片段，用同一画板的 `SvgAssetSpec` 与右侧「验收」。多源声明式联动优先 `svg compose`。用户指定 iframe 时可按本协议安装。否则先确认并说明原生和组合缺少的能力，例如连续指针或键盘输入、实时 IK 或物理求解、独立跨资产状态。

SDK 按画布安装；插件文件、素材和参数可随 `.smc` 导出，不需要源游戏项目目录。已有项目示例不作为基座模板；新建画布不会载入示例数据。仅打开可信插件与画布包。

## 画板权威源

- **零副本**。插件从绑定画板读取 SVG 和 Spec，禁止内联美术或手绘回退。
- **缺则明报**。缺板、缺片段或缺宿主能力时，在舞台明确显示缺项。
- **同源实测**。在唯一正式控制台，用相同片段、时刻和控件值比较原生与插件帧，并验证编辑后的实时同步。
- **不动原稿骨架**。规范对齐时保留已定型的图层 ID、层级、变换和动作结构。

## 本地安装与状态写回

生成验收台之前先读 `iframe-plugin-sdk` 的「写页面前读｜验收台制作提示词」。先查看原项目中最接近的界面并复用组件、文案和交互。新建复杂验收台时默认用 React 组织资产列表、交互舞台和参数检查器，沿用原项目的视觉和交互习惯。

运行 `taptap-maker svg plugin init --dir ./review --plugin-id review`，进入目录安装依赖并执行 `npm run build`。构建产物位于 `dist/index.html`。发布时给 `plugin push` 传入 `./review/dist`。

生成模板的发布产物为单文件 `index.html`，只内联运行所需的 JS 和 CSS。通过 Maker 绑定读取真实画板。使用以下命令安装并绑定舞台，然后在 Maker 里检查布局，实际操作切换资产、播放和修改参数。

```sh
taptap-maker svg plugin push --standalone --canvas-id ID --dir ./review --plugin-id review --bind-stage --json
```

项目画布使用 `--target-dir PATH`。通过 `--stage-id` 指定已有舞台，或通过 `--stage-title` 设置舞台标题。`svg plugin list` 可查询当前安装的插件，`svg plugin remove --plugin-id ID` 可移除插件。开发迭代时可直接运行 `taptap-maker svg plugin watch --dir ./review --canvas-id ID --plugin-id review [--bind-stage]`，以 80ms 防抖自动监听目录并按最新 revision 串行热推。

## 画板数据、官方播放与回写

`maker:init` 和 `maker:canvas-updated` 均带 `hostCapabilities`。完整能力标识由 `taptap-maker svg capabilities --json` 中的 `iframe.hostCapabilities` 公布，包括 `board-spec-v1`、`board-review-state`、`incremental-node-updates`、`board-runtime-v1`、`controlled-board-writeback` 和 `dynamic-stage-binding`。

| 消息                                       | 数据与行为                                                                                                                                                                                                                         |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `maker:init` / `maker:canvas-updated`      | `artboards[]` 还包含 `assetKind`、`tags`、`mutationRevision`、`contentHash`、`hasTimeline`、`animationIds` 和 `reviewState`。                                                                                                      |
| `maker:node-updated`                       | `{ nodeId, mutationRevision, contentHash, changed, artboard }`。变化类型为 `svg`、`spec`、`review`、`meta`。完整更新仍提供最新绑定集合。                                                                                           |
| `maker:request-svg` / `maker:svg-response` | 请求含 `{ requestId, nodeId, format? }`。成功结果包含 `{ ok: true, svg, spec, mutationRevision, contentHash, reviewState }` 及请求标识。默认读取 SVG 原文。指定 `format: "runtime"` 可获取与原生编辑器同样净化和限定作用域的 SVG。 |
| `maker:commit-board-anchors`               | `{ requestId, nodeId, expectedMutationRevision, expectedContentHash?, anchors: [{ layerId, name?, point }], note? }`。未指定名称或名称为 `pivot` 时更新 `data-pivot`，其余合法名称更新 `data-anchor-<name>`。坐标属于目标图层。    |
| `maker:patch-board-meta`                   | `{ requestId, nodeId, expectedMutationRevision, expectedContentHash?, patch: { tags?, assetKind?, controlDefaults? }, note? }`。控件须已声明，值须符合原控件范围或选项。                                                           |
| `maker:writeback-result`                   | `{ requestId, nodeId, ok, cancelled?, mutationRevision?, error? }`。当前大窗经宿主确认后回写画板锚点或元数据。                                                                                                                     |

两种回写都须携带计算改动时使用的成功 SVG 读取结果中的 `mutationRevision`；可一并发送 `contentHash`。宿主只接受当前大窗曾读取且仍有效的版本。确认期间版本、插件身份、绑定或大窗状态变化时，回写返回错误，插件应重新读取后重新计算。

`maker:save-spec` 保存验收舞台的 `pluginState`。`maker:project-sync` 经宿主确认后将指定资源写入已绑定项目的 `assets/`，并以 `maker:project-sync-result` 返回结果。文件范围、确认流程和回执详见 [受控项目写回](MAKER_URHOX_WASM_PREVIEW.md#受控项目写回)。

审校状态从原生评审章汇总，包含 `latestStatus`、`openCount`、`revisedCount`、`approvedCount`，以及可选 `latestStamp: { id, label, status, comment?, round, updatedAt? }`。无章时 `latestStatus` 为 `null`。

已安装插件可通过受控脚本路径 `/api/maker/svg/runtime/svg-board-runtime.js` 加载 `window.MakerSvgBoardRuntime`，也可把该脚本随单文件应用内联打包。调用 `mountBoard(host, svg, spec, { nodeId })` 后，可用 `play()`、`pause()`、`seek(timeMs)`、`advance(deltaMs)`、`selectAnimation(id)`、`selectSegment(id)`、`setControls(values)`、`dispose()` 驱动画板。舞台容器需可见，才能在挂载时捕获 CSS 动画。`maker:lifecycle.active` 只表示舞台是否在前台，`spec.autoPlay` 只决定初始播放状态。

动态绑定使用 `bindingRule` 匹配分类或标签，显式加入并入命中集合，显式排除优先。手动绑定继续使用 `boundNodeIds`。插件安装回执附带 `audit`，显示总字节数、文件体积和疑似内联美术告警。

## 版本隔离、保帧热更新（HMR）与新回传消息

- **不可变版本快照（防止新旧混装）**：`savePlugin` 按排序文件与 manifest 计算前 12 位 SHA-256 写入 `document.pluginVersions[pluginId]`，并在服务端保留最近 2 个不可变 `.versions/<hash>` 快照。宿主挂载 iframe 时附带 `?v=<hash>`，所有同包相对 HTML/JS/CSS 资源固定到同一版本且返回 `Cache-Control: no-store`；若请求了已失效版本，服务端返回 `409 PLUGIN_VERSION_MISMATCH` 并触发宿主自动同步切到最新版。
- **保帧热重载（HMR）与独立验收台实时同步**：`?renderStageCover=<stageId>` 独立/侧边栏模式同样订阅 SSE 与 1500ms 轮询（服务端静态封面导出 `captureStageCover=1` 自动跳过）。插件换包时，宿主先发 `maker:prepare-reload`（含 `nextBundleVersion`）并最多等待 180ms 接收插件回传的 `maker:state-snapshot`，重建新版 iframe 后在 `maker:init` 中带入 `bundleVersion` 与 `hotReloadState` 原地恢复当前暂停帧与参数。
- **指哪改哪与参数反写回传**：插件可通过已授权端口发送 `maker:pin-feedback`（`xPct`/`yPct`/`targetId`/`ancestorChain`/`animState`/`params`/`note`）或 `maker:knobs-commit`（`params`/`note`），宿主严格校验其为合法 JSON 对象且 ≤32 KiB，由宿主侧补齐权威 `canvasId`/`stageId`/`pluginId` 与项目作用域后生成精准 AI 指令并复制到剪贴板。

`maker-svg-canvas-v1` 的消息都带 `protocol`、`type` 与 `stageId`。画布数据桥接仅对宿主受控静态路由加载的已安装插件（`sceneType: "plugin-iframe"`，无 HTTP 3xx 重定向）开放；`custom-url` 仅用于沙箱预览，不签发 `launchToken` 也不授予画布数据访问权限。插件在首次 `maker:ready` 时回传初始 URL fragment 中的唯一一次性 `launchToken` 并通过 `MessageChannel` 移交 `MessagePort` 完成一次性可信握手，后续全部消息均经该随文档生命周期失效的端口收发（不向 `WindowProxy` 使用 `"*"` 回传数据，跳转或二次握手立即撤销）。初始化后可用 `maker:request-svg` 读取已授权绑定的画板。`maker:save-spec` 仅在当前打开的大窗验收台生效，按最小权限原则其 `patch` 仅接受 `pluginState`（插件专有的 JSON 对象，按一级键浅合并）；舞台标题、绑定画板列表和背景由宿主配置面板管理。可调用 `taptap-maker svg capabilities --json` 获取完整消息类型与命令参数。
