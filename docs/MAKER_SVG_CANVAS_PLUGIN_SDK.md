# Maker SVG Canvas iframe SDK

编辑器内置三份独立的 Markdown AI 手册，可阅读、复制原文或下载：

- 顶栏「基座指南」（`canvas-handbook`）：给 AI 的资产分层、骨架、动作验收与交付总览。
- 画布菜单「角色骨骼 Studio（AI手册）」（`svg-character-rig-studio`）：2D 分层纯矢量角色 8 阶段编排、头身比、表情眨眼、独立衣层、次级弹簧、步态、多 Agent 分工与验收门禁。
- 画布菜单「iframe拓展指南（AI手册）」（`iframe-plugin-sdk`）：安装请求、舞台绑定、消息契约、静止封面、状态写回、最小 HTML 入口和 `.smc` 验收清单。

三份正文的唯一维护入口是 [pluginSdkDocs.ts](../src/maker/svgEditor/pluginSdkDocs.ts)。AI 可通过 CLI `taptap-maker svg guides [--id <id>] --json` 或本机控制台 `GET /api/svg-editor/guides`（项目模式：`GET /api/projects/:projectId/svg-editor/guides`）提取 `docs[].content` 原始 Markdown。协议类型见 [pluginProtocol.ts](../src/maker/svgEditor/pluginProtocol.ts)，资产和命令见 [MAKER_SVG_EDITOR.md](MAKER_SVG_EDITOR.md)。

SDK 按画布安装；插件文件、素材和参数可随 `.smc` 导出，不需要源游戏项目目录。已有项目示例不作为基座模板；新建画布不会载入示例数据。仅打开可信插件与画布包。

## 本地安装与状态写回

把 HTML 入口与依赖放在同一目录，使用以下命令安装并绑定舞台。

```sh
taptap-maker svg plugin push --standalone --canvas-id ID --dir ./review --plugin-id review --bind-stage --json
```

项目画布使用 `--target-dir PATH`。通过 `--stage-id` 指定已有舞台，或通过 `--stage-title` 设置舞台标题。`svg plugin list` 可查询当前安装的插件，`svg plugin remove --plugin-id ID` 可移除插件。

`maker-svg-canvas-v1` 的消息都带 `protocol`、`type` 与 `stageId`。画布数据桥接仅对宿主受控静态路由加载的已安装插件（`sceneType: "plugin-iframe"`，无 HTTP 3xx 重定向）开放；`custom-url` 仅用于沙箱预览，不签发 `launchToken` 也不授予画布数据访问权限。插件在首次 `maker:ready` 时回传初始 URL fragment 中的唯一一次性 `launchToken` 并通过 `MessageChannel` 移交 `MessagePort` 完成一次性可信握手，后续全部消息均经该随文档生命周期失效的端口收发（不向 `WindowProxy` 使用 `"*"` 回传数据，跳转或二次握手立即撤销）。初始化后可用 `maker:request-svg` 读取已授权绑定的画板。`maker:save-spec` 仅在当前打开的大窗验收台生效，按最小权限原则其 `patch` 仅接受 `pluginState`（插件专有的 JSON 对象，按一级键浅合并）；舞台标题、绑定画板列表和背景由宿主配置面板管理。可调用 `taptap-maker svg capabilities --json` 获取完整消息类型与命令参数。
