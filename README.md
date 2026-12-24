> **迁移公告**：当前仓库计划于 **2026 年 12 月 30 日** 停止维护，TapTap Maker MCP 已迁移至新仓库 [taptap/maker-mcp](https://github.com/taptap/maker-mcp)（新 npm 包 `@taptap/maker-mcp`，独立 npm 安装用户可执行 `npx -y "@taptap/maker-mcp" upgrade` 平滑升级；插件用户请沿用对应客户端市场更新）。

# TapTap Maker

TapTap Maker 的本地开发工具链：一条命令把线上 Maker 游戏拉到本机，在本机用 AI Agent 改玩法、
画 UI、出素材、跑预览，再推回 Maker 远端构建。

本仓库同时是 Maker 客户端的官方 MCP 服务器、本地控制台、创作画布、内置 UI 编辑器和多平台
Agent 插件（Codex / WorkBuddy / DSH）的源码所在地。旧版 TapTap 小游戏 / H5 Open API MCP 仍在
`legacy/` 内随主包发布，维护说明见 [legacy/README.md](legacy/README.md)。

## 核心能力

| 能力               | 说明                                                                    |
| ------------------ | ----------------------------------------------------------------------- |
| 本地开发 CLI / MCP | `taptap-maker init` 完成登录、拉项目、装 dev kit、写 MCP 配置、基础验证 |
| 本地控制台         | 项目列表、构建与预览、Runtime 日志、验证记录、画布入口                  |
| 本地创作画布       | 图片/视频/序列帧/动画/3D 模型/模板库；生成、抽帧、拆图、导出            |
| 内置 UI 编辑器     | 单页编辑器，直接编辑 `.ui.json`，NanoVG 校验与实时预览                  |
| SVG 编辑器         | SVG 画板、声明式控件、组合装配与 UrhoX WASM 预览                        |
| 本地窗口预览       | 本地启动游戏窗口，跑通构建与运行，复用 Runtime 的截图与断言             |
| 多 Agent 平台插件  | Codex / WorkBuddy / DSH 插件，含 marketplace 与 `INSTALL.md` 安装引导   |
| Web 双端共享包     | `@taptap/maker-canvas`、`@taptap/maker-ui-editor`，同一份源码           |
| 远端 proxy 能力    | 生图、生视频、音频/配音、3D 资产、测试二维码、广告配置、玩家反馈        |

## 快速体验

```bash
# 首次配置（Claude Code / Codex / Cursor / Trae / OpenCode / WorkBuddy 通用）
npx -y "@taptap/maker-mcp" init

# 日常高频命令（本地与画布操作优先 CLI；支持 --json）
taptap-maker console open --target-dir "<游戏项目绝对路径>" --json          # 打开制造工作台
taptap-maker console open --target-dir "<游戏项目绝对路径>" --page canvas   # 直达创作画布
taptap-maker canvas templates --target-dir "<游戏项目绝对路径>" --q "UI"    # 检索画布模板
taptap-maker preview start --target-dir "<游戏项目绝对路径>" --json         # 启动本地窗口预览
taptap-maker console open --target-dir "<游戏项目绝对路径>" --page ui-editor # 直达内置 UI 编辑器
taptap-maker --help                                                         # 查看完整分组 CLI 清单

# 账号与维护
taptap-maker login      # 重新登录
taptap-maker doctor     # 环境自检
taptap-maker upgrade    # 升级到最新版
```

编辑器插件从 GitHub Releases 安装，包内附带 `INSTALL.md` 说明安装与升级步骤。
旧用户安装插件前，先用插件目录里的 CLI 跑一次
`taptap-maker plugin inspect --client codex --json`，确认旧的独立 Maker MCP 注册状态。
插件 manifest 与 marketplace 版本读 `config/maker-plugin-version.json`，bundle 运行时身份读
`config/maker-version-policy.json`。

## 开发者 5 分钟上手

```bash
git clone https://github.com/taptap/instant-games-open-mcp.git
cd instant-games-open-mcp
npm ci
npm run build              # 三个 bundle：dist/server.js、dist/proxy.js、dist/maker.js
npm run maker:shared:build # 共享包 dist + 产物冒烟 + API 快照校验
npm test                   # 全量单测
```

本地跑起来：

```bash
npm run dev                                   # Maker MCP（tsx watch src/maker/index.ts）
node dist/maker.js console open --target-dir /绝对路径/游戏项目
npm run test:maker:ui-editor-page             # UI 编辑器单页验收
npm run test:maker:canvas-ui                  # 画布浏览器验收（需要 Playwright）
```

Node 18.14.1 起支持；Python 3 仅在资源 `.meta` 生成与示例资源无损压缩时需要。
Windows 下把 `npm run` 换成 `npm.cmd run`。

## 仓库结构

```text
src/
  maker/             Maker 核心：CLI、MCP server、控制台、画布宿主、UI 编辑器宿主
  shared/            本地与 legacy 共用的基础层（日志、环境配置、OAuth、生命周期）
  mcp-proxy/         持久化 MCP proxy（多项目、工具转发、连接生命周期）
  version.ts         主包版本单一来源
  __tests__/         Jest 单测
legacy/
  open-api-mcp/      旧版小游戏 / H5 Open API MCP（仍随主包发布）
  docker/            旧版 Docker 部署
packages/
  maker-canvas/      共享画布：页面、编辑规则、合同类型、内置模板与预设
  maker-ui-editor/   共享 UI 编辑器产物：浏览器单页 + 两个 Node 工具
  dsh-maker/         DSH 插件
  maker/             独立 Maker npm 包的打包脚手架
plugins/
  sources/           插件源码（codex / workbuddy）
  taptap-maker/      生成后的 Codex 插件
  workbuddy/         生成后的 WorkBuddy 插件
skills/              11 个内置 Skill（见 skills/README.md）
scripts/             构建、打包、发布、资源维护与验收脚本（见 scripts/README.md）
docs/                开发、运维与排障文档（见 docs/README.md）
```

依赖方向严格单向：`src/* → src/shared/ ← legacy/`。
`src/shared/` 不得 import `legacy/` 或 `native/`；`packages/maker-canvas/` 不得 import `src/maker/`。

## 常用命令

| 命令                                | 用途                                               |
| ----------------------------------- | -------------------------------------------------- |
| `npm run build`                     | 构建三个 bundle                                    |
| `npm run dev`                       | 本地开发 Maker MCP                                 |
| `npm run maker:canvas:build`        | 只构建共享画布包                                   |
| `npm run maker:ui-editor:build`     | 只构建共享 UI 编辑器包                             |
| `npm run maker:shared:build`        | 按序构建两个共享包，并做冒烟与快照校验             |
| `npm run maker:api-surface:update`  | 刷新 `api-surface.*.txt` 导出快照                  |
| `npm run maker:canvas:check`        | 共享画布类型检查（domain + browser 两套 tsconfig） |
| `npm test`                          | 全量 Jest 单测                                     |
| `npm run lint` / `format:check`     | 代码规范与格式                                     |
| `npm run test:maker:ui-editor-page` | UI 编辑器单页验收                                  |
| `npm run test:maker:canvas-ui`      | 画布浏览器验收                                     |
| `npm run test:maker:sequence-ui`    | 序列帧编辑器验收                                   |
| `npm run maker:resources:prepare`   | 示例资源无损压缩 + 入库校验                        |

## TapTap Maker 本地开发（CLI-first）

在 Maker 对话中可用 SVG 编辑器占位创作、原地返修或建立带连线的对比稿。入口、选区确认与 CLI 回退见
[Maker SVG 编辑器](docs/MAKER_SVG_EDITOR.md#2-ai-协作-cli-命令参考)，粒子和项目入口预览见
[UrhoX WASM 预览](docs/MAKER_URHOX_WASM_PREVIEW.md)。

本地 `run-lua-validate` Skill 通过 `preview validate` 调用已有 Runtime 的报告、日志、截图和断言，
复用本地预览的项目准备与资源加载；验证结论仍由 Skill / Agent 执行，不修改引擎。参数与失败处理见
[本地验证说明](docs/MAKER_LOCAL_PREVIEW.md)。

`taptap-maker init` 负责一次性流程：Git 检查、Python 与 maker-lua-lsp 本地 Lua 诊断环境检查、
CLI 登录、TapTap token 换取、app 列表选择或新建 Maker 项目、Maker Git clone、AI dev kit 准备、
MCP 配置写入与基础验证。Python 环境准备连续 3 次失败时会在登录与项目拉取之前暂停，修复后重跑即可。
首次安装，或 Maker MCP 包 / 静态工具 schema 变化后，Claude Code / Codex / Cursor / Trae /
OpenCode / WorkBuddy 通常需要重连一次 MCP；DSH 监听用户补丁并热重载，不要求重启 IDE。
单纯绑定或切换 Maker 项目不会修改用户级 MCP 配置。

```bash
taptap-maker init
taptap-maker login
taptap-maker doctor
taptap-maker console open --target-dir "<游戏项目绝对路径>" --json
taptap-maker agents update
taptap-maker upgrade
taptap-maker mcp verify
taptap-maker dev-kit update
taptap-maker user-skills pull --target-dir <project>
```

Maker MCP 精简为开发循环里的高频能力：

```text
maker://status                  # Resource，读取本地 Maker 状态
maker://ads-integration-guide   # Resource，广告接入入口与项目引擎文档索引
maker_status_lite               # Resource 不可用时的兼容 tool
maker_build_current_directory   # commit / push / build 合并入口
generate_resource_meta          # 显式生成本地资源 .meta 和官方 UUID
```

`maker_build_current_directory` 同时覆盖“构建 / 预览 / 跑一下 / 查看结果 / 验证游戏效果 /
提交 / 推送”。普通“验证代码 / 跑测试 / lint / 检查实现”不应自动触发 Maker 远端构建，除非用户
明确要求。本地有改动时提交改动，已有未推送 commit 时直接 push，本地干净时创建
`chore: wake maker build server` 空提交唤醒远端。远端 Lua/LSP 编译失败以工具结果 `isError: true`
返回，`content` / `remote_result` 保留文件、行号与编译器消息；只有连接断开、会话失效等传输故障
才使用 MCP 协议错误。

Maker MCP 也提供远端 proxy 能力，包括 `generate_image`、`batch_generate_images`、`edit_image`、
`create_video_task`、`query_video_task`、`text_to_music`、`text_to_sound_effect`、
`batch_sound_effects`、`text_to_dialogue`、`audition_voices_for_character`、
`confirm_character_voice`、`create_3d_asset`、`generate_test_qrcode`、`add_test_whitelist`、
`get_ad_config` 和 `get_debug_feedbacks`；参数以 MCP 客户端展示的 tool schema 为准。

生成测试二维码时，Agent 应先直接调用 `generate_test_qrcode`。如果 `.project/project.json` 已有
`taptap_publish.screen_orientation`，本地 MCP 直接沿用，不能重复设置，也不应再次询问用户。
只有该字段从未设置时，Agent 才必须单独询问用户选择横屏（`landscape`）或竖屏（`portrait`），
并在重试时通过本地私有参数 `confirmed_screen_orientation` 传入首次选择；本地 MCP 会写入该值，
且不会转发给远端 proxy tool。建立应用身份后，可用 `add_test_whitelist` 把用户明确提供的
TapTap `user_id` 加入测试白名单。

如果 Maker MCP tools 缺失或出现 `-32000` / `Connection closed`，先按
[本地连接自检与修复指引](docs/MAKER_MCP_CONNECTION_TROUBLESHOOTING.md) 检查客户端配置、信任状态、
cwd、Node/npm/npx 和启动日志。

如果证据指向 Maker MCP、proxy、客户端集成或服务端基础设施异常，`taptap-maker-local` Skill 会在
当前会话对同一种故障只询问一次是否上报。用户同意后，AI 才通过 stdin 调用
`mcp report --ide <client> --target-dir <project> --context-stdin --consent --json`：
上报优先原样复用当前客户端 Maker MCP 配置中的 command 和有序 args；只有确认当前精确版本时才
fallback 到 `npx -y --package @taptap/maker@<exact-version> taptap-maker mcp report ...`，
不要用无版本包名误启 npm `latest`。报告不含完整聊天、项目源码、其它 MCP server、PAT/token 或
完整环境变量；GitHub 不可达、未登录或提交失败时返回 `manual_required`，AI 展示脱敏报告和手动
Issue 地址后继续原任务，不把上报失败当作 Maker 故障。

完整参数、proxy 白名单与 Windows 启动器细节见 [TapTap Maker 本地开发](docs/MAKER.md)。

## 文档导航

- [docs/README.md](docs/README.md) —— 全部专题文档索引
- [CONTRIBUTING.md](CONTRIBUTING.md) —— 参与开发、分支规范、验证与 PR 清单
- [AGENTS.md](AGENTS.md) —— Agent 必读的仓库约束与模块边界
- [skills/README.md](skills/README.md) —— 内置 Skill 清单与构建期依赖说明
- 核心专题：[Maker 本地开发](docs/MAKER.md)、[控制台](docs/MAKER_CONSOLE.md)、
  [共享画布](packages/maker-canvas/README.md)、[UI 工作流](docs/MAKER_UI_WORKFLOW.md)、
  [本地预览](docs/MAKER_LOCAL_PREVIEW.md)、[示例资源](docs/MAKER_DEMO_RESOURCES.md)、
  [Proxy](docs/PROXY.md)、[CI/CD 与发布](docs/CI_CD.md)

## 许可证

MIT
