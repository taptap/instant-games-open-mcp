# docs

本目录按主题维护开发、运维与排障文档。旧版小游戏 / H5 Open API MCP 的资料已迁到
`legacy/docs/`，只在维护那部分代码时查阅。

## 入口

- `CODE_REVIEW.md`：代码审核约定
- `MAKER_RELEASE_GUIDE.md`：`@taptap/maker` 日常发版一图看懂与操作指南
- `CI_CD.md`、`RELEASE_PR_GUARDS.md`：构建、发布、Native 复用与 release guard
- `PROXY.md`：MCP Proxy 配置、私有参数与连接生命周期

## Maker

- `MAKER.md`：Maker CLI、PAT、项目初始化与客户端集成
- `MAKER_CONSOLE.md`：控制台与 UI 编辑器
- `MAKER_SVG_EDITOR.md`：SVG 画板、动画与资源交付
- `MAKER_SVG_CANVAS_PLUGIN_SDK.md`：SVG 画布插件宿主与消息协议
- `MAKER_URHOX_WASM_PREVIEW.md`：UrhoX WASM 预览、参数桥接与项目写回
- `MAKER_LOCAL_PREVIEW.md`：本地预览、运行验证与进程清理
- `MAKER_ENVIRONMENT_VARIABLES.md`：Maker 环境变量
- `MAKER_MCP_CONNECTION_TROUBLESHOOTING.md`：MCP 连接问题排查
- `MAKER_DEMO_RESOURCES.md`：示例资源、CDN 与打包校验
- `MAKER_RESOURCE_META_WORKFLOW.md`：资源 `.meta` 与 UUID
- `MAKER_PROXY_TOOLS_FIX_AND_E2E_TEST.md`：Proxy 工具修复与端到端测试记录
- `MAKER_WINDOWS_RUNTIME_LAUNCH_PROBE.md`：Windows Runtime 启动探测
- `DSH_PLUGIN.md`：DSH 插件
- `MAKER_CLI_MCP_SKILL_REWORK_OVERVIEW.md`：CLI/MCP/Skill 重构概览
- `MAKER_CHANGELOG.md`：Maker 侧变更记录

## UI

- `MAKER_UI_DESIGN_SYSTEM.md`：Maker UI 设计令牌、图标与基础组件
- `MAKER_UI_WORKFLOW.md`：设计稿、切图与布局复原
- `MAKER_UI_CANVAS_WORKFLOW.md`：画布内 UI 流程
- `MAKER_CANVAS_IMAGE_FEATURES.md`：图片卡专用功能
- `MAKER_ROOM_ARRIVAL_WORKFLOW.md`：房间到达流程

## 旧版小游戏 / H5（`legacy/docs/`）

`ARCHITECTURE`、`DEPLOYMENT`、`MCP_USAGE`、`QUICK_START`、`USER_GUIDE`、
`AI_SETUP_GUIDE`、`BACKEND_API`、`APP_CACHE_SYSTEM`、`LOG_SYSTEM`、
`PATH_RESOLUTION`、`OPENCLAW_PLUGIN` 仅用于维护 `legacy/open-api-mcp/`。
