# TapTap Maker 本地开发

> Maker 本地开发改为 CLI-first。CLI 负责一次性初始化、PAT、app 选择、dev-kit 和客户端 MCP 配置；MCP 提供运行期状态、同步构建和审核过的 Proxy 能力。

面向团队介绍的功能总览见
[`docs/MAKER_CLI_MCP_SKILL_REWORK_OVERVIEW.md`](MAKER_CLI_MCP_SKILL_REWORK_OVERVIEW.md)。

## 切片项目

默认的 `maker_status_lite` 和 `maker://status` 不请求项目列表，已绑定项目的 `project_kind` 显示为 `unchecked`。
详细诊断（`detail=true`）和执行常规提交构建、测试二维码、测试白名单、广告位前，MCP 从 `GET /api/v1/apps`
按绑定 ID 读取 `isSlice` 判定项目类型：明确为 `true` 时判定 `slice` 并拦截，引导使用切片插件（仍可拉取和单独保存代码）；
服务端尚未返回 `isSlice` 字段时按普通项目（`regular`）兼容；查询失败或未匹配时记为 `unknown` 并保持 fail-open，不阻断普通项目。

## 目标

CLI 布尔开关支持 --flag、--flag=true、--flag=false；需要值的参数缺值会立即报错。
--dry-run 仅适用于 ui create / ui patch，其他命令传入会拒绝执行，不能用它试运行构建、推送或画布修改。

CLI 功能指南：[本地控制台](MAKER_CONSOLE.md)、
[Runtime 安装与本地预览](MAKER_LOCAL_PREVIEW.md)。两者复用现有 CLI，不新增 MCP tool；
本地预览与提交、远端构建流程分离。

`taptap-maker` 由独立 npm 包 `@taptap/maker` 提供：

- 本地通过 cwd 向上查找 `.maker-mcp/config.json` 识别当前 Maker 项目。
- 用户级鉴权状态由 CLI 在本机统一管理。
- CLI 负责 PAT 准备、app 选择、dev-kit 准备、clone 和 AI 客户端 MCP 配置。
- MCP server 暴露固定运行期业务流：`maker://status`、`maker_status_lite` 和
  `maker_build_current_directory`；远端 proxy tools 默认隐藏，仅白名单公开
  `generate_image`、`batch_generate_images`、`edit_image`、`create_video_task`、
  `query_video_task`、`text_to_music`、`text_to_sound_effect`、`batch_sound_effects`、
  `text_to_dialogue`、`audition_voices_for_character`、`confirm_character_voice`、
  `create_3d_asset`、`generate_test_qrcode`、`get_ad_config` 和 `get_debug_feedbacks`，用于试用
  图片/视频/音乐/音效/配音/3D 模型生成、测试二维码生成、广告配置同步和远端玩家反馈查询链路。
- Maker MCP 启动时复用 PAT 换取 TapTap MAC 凭据的现有接口执行一次账号访问检查。只有接口明确返回
  `BLACKLISTED` 时，`tools/list` 才只保留 `maker_status_lite`，所有 tool call 和
  `maker://status` 直接返回限制提示，不执行项目状态、构建或远端 proxy 逻辑。PAT 缺失、过期、
  网络或其它未知错误保持 fail-open；进程启动后的账号状态变化在下次重连或重启时生效。
- `maker_build_current_directory` 是用户感知里的提交/推送/远端构建入口；push 失败时会停止在构建前，让本地 Agent 处理冲突或合并。
- 运行时日志不作为本地公开 MCP tool 暴露；构建成功后由 `taptap-maker logs watch`
  内部调用远端 `query_runtime_logs` 并落盘，持续轮询、清理和问题分析由 CLI 与 skill 编排。
- 本地 Git 是 clone/push 的硬性前置条件。Maker MCP 只检测和引导，不代替用户安装 Git。
- Windows 是优先支持环境：生成 MCP 配置时只固化绝对 `node.exe` 与 `npm-cli.js`；找不到
  该组合时安装失败，不持久化 `.cmd` shell 命令或依赖客户端 PATH；Git 引导优先指向 Git for Windows。
- 仓库同时提供 `taptap-maker-local`、`taptap-maker-dev-kit-guide` 和 `update-taptap-mcp` skills，用于把本地 Git 工作流、AI dev kit 内容说明和 MCP 更新缓存流程交给本地 AI/Agent 按业务规则执行。

## 本地 PNG 无损压缩

AI 或用户可以直接调用独立 CLI，无需登录、项目绑定、控制台或额外安装图片工具：

```bash
taptap-maker image compress --input "/path/source.png" --output "/path/source.optimized.png" --json
```

Windows 同样使用上述参数，将路径换成实际路径并加引号。插件用户沿用当前插件的 CLI
入口，不要另装另一份 Maker。`image compress --help` 可查看调用方式。

- 输入为本地静态、非交错 PNG；支持灰度、RGB、RGBA、调色板以及合法的 1/2/4/8/16 位深度组合。
  APNG、交错 PNG、带数字签名的 PNG 和其他图片格式暂不支持，明确报错并保留原图。
- 只优化 PNG 编码，不缩尺寸、不减少颜色、不转 JPEG；保留所有非图像数据块，包括颜色配置、
  文字和透明度信息。保存前校验解码像素；16 位图片按原精度校验。
- `--output` 必填，父目录必须已存在，目标文件必须不存在。原图、已有文件及符号链接均不会
  被覆盖；验证完成后才原子发布副本。目标文件系统必须支持硬链接，否则返回错误，不降级覆盖。
- 压不小时仍在指定路径生成与原图完全相同的副本，返回 `status: "unchanged"`；
  缩小时返回 `status: "compressed"`。两者均为成功，退出码为 0。
- JSON 返回 `input_path`、`output_path`、`original_bytes`、`output_bytes`、`saved_bytes`、
  `width`、`height` 和 `lossless_verified`。处理失败返回 `ok: false`、`error`，退出码为 1；
  通用 CLI 参数解析失败沿用顶层 stderr 报错。AI 应同时检查退出码和 `ok`。
- 单文件上限 64 MiB、像素总数上限 16,777,216，限制解码内存占用。无损压缩不能保证达到
  指定体积；2 MiB 不是该工具的限制，也不代表远端服务的准确上限。
- 工具完全本地运行，不调用 `edit_image`、上传或重试生成，也不会自动修改画布资源。

复用入口为 `src/maker/image/compress.ts`：`compressPng` 接收图片字节并返回优化结果，
不读写文件；`compressPngFile` 负责独立副本与路径保护。其他 Maker 功能可直接复用，
不需要绕经 CLI 或 MCP。本功能不新增 MCP tool。

## 媒体调用错误提示

生图、编辑、批量生图和视频等远端调用共用 mediaInputRecoveryHint。
仅在远端抛出异常或返回错误结果，且包含 Maximum call stack size exceeded 时，
保留原始错误并补充可操作提示：先核对原任务、产物和用量；诊断只读取已嵌入图片的
MIME、字节数和可确认尺寸，不下载 URL、不输出图片内容或凭证。当前实测单图超过约
3 MB 时风险较高，可在接口支持时准备同尺寸、像素及 Alpha 不变且解码后不超过
2,500,000 字节的无损副本（或无损 WebP）再由受控入口决定是否提交。

正常提交不扫描、统计或重编码媒体，不新增大小限制或日常提醒，也不改变已有的
本地素材引用转换规则。体积只是观察到的风险，不是已确认的唯一原因；不自动压缩、
上传或重试，未知结果仍需先核对原任务。

## 客户端插件版本与发布

三个客户端的更新入口不同，但都复用同一套 Maker CLI/MCP 业务代码：

| 客户端    | 安装/更新入口              | 本地控制台与预览                                          | 版本关系                            |
| --------- | -------------------------- | --------------------------------------------------------- | ----------------------------------- |
| Codex     | Codex marketplace          | 插件内 CLI；MCP 负责状态、构建和远端工具                  | 插件版本与 Maker MCP 版本独立       |
| WorkBuddy | WorkBuddy 官方插件市场     | 插件内 launcher/CLI；MCP 负责状态、构建和远端工具         | 插件版本与 Maker MCP 版本独立       |
| DSH       | `@taptap/dsh-maker` bundle | `DSH_TAPTAP_MAKER_BIN` 调 CLI；MCP tools 负责高频开发循环 | DSH 插件精确依赖一个 Maker MCP 版本 |

用户不需要分别安装三份 Maker MCP，也不要用 npm/npx 覆盖 Codex 或 WorkBuddy 插件内的
runtime。插件升级后重新连接对应客户端即可；只切换项目不需要重新安装。DSH 的本地控制台和
窗口预览使用 `node "$DSH_TAPTAP_MAKER_BIN" ...`，项目相关 MCP 调用始终显式传 `target_dir`。

Codex 和 WorkBuddy 插件共用独立版本，唯一来源是 `config/maker-plugin-version.json`。
内置 Maker MCP 版本继续由 `config/maker-version-policy.json` 管理，两条版本线互不覆盖。
DSH 使用自己的 `packages/dsh-maker/package.json` 版本线，并精确锁定随包的
`@taptap/maker`。稳定版当前锁定已发布的 `@taptap/maker@0.0.32`；只有在核对实际稳定
artifact 已包含对应能力后，才能同步更新 DSH 依赖和文档，不得仅依据 npm 版本存在性或预先
承诺未来能力。三端的运行时协议仍互不覆盖。

发布时在 GitHub Actions 手动运行 `Prepare Maker Plugin Release`。workflow 根据最新
`maker-plugin-v*` tag 自动将 patch 加一，更新版本源、生成两套插件、运行验证并创建版本 PR。PR
合并后 `Publish Maker Plugin` 创建同版本 tag 和 GitHub Release，上传 Codex marketplace ZIP、
WorkBuddy 官方市场根级 ZIP、`INSTALL.md`、`SHA256SUMS` 与 `maker-plugin-release.json`。这两条
workflow 不调用 npm
发布，也不修改原 Maker MCP 或主 MCP 的发布流程。同一提交上的发布任务可以安全重跑：已有
Release 会更新说明并覆盖上传附件；如果同名 tag 已指向其它提交，任务会拒绝发布。

对外安装时，Codex 使用对应 main/develop 渠道的 GitHub Release 页面和同页 `INSTALL.md` 下载、
校验并安装 Codex ZIP；WorkBuddy 用户直接从官方插件市场安装。仓库 marketplace 方式只用于维护者
从源码验证；执行安装前必须先生成插件，并用生成目录中的 CLI 完成旧 MCP 检查和迁移。

## Codex Plugin

Codex 插件位于 `plugins/taptap-maker`，由
`npm run maker:codex-plugin:prepare` 确定性生成，包含 `dist/maker.js`、`bin/taptap-maker`、
Maker Skills 和连接排障文档。`.mcp.json` 以插件根目录为 `cwd`，使用宿主 Node.js 直接启动
`./dist/maker.js`，运行时不依赖外部 npm/npx。
manifest 默认版本来自 `config/maker-plugin-version.json`，内置 bundle 版本来自
`config/maker-version-policy.json`。打包测试使用临时输出目录，不重写仓库内的正式插件或 bundle。

插件沿用现有 Maker CLI/MCP 的鉴权、项目绑定、clone、状态、构建和 proxy tool 实现，不复制
业务逻辑。插件专属生命周期由 `taptap-maker-plugin-lifecycle` 管理：

- 安装前和安装后都检查 Codex 中旧的独立 Maker MCP；安装请求即授权兼容迁移，不再单独询问。
- 活动的旧注册自动设为 `enabled = false`，不删除配置，并保留 `.taptap-maker.bak.latest` 和
  可恢复状态。检查返回 `ambiguous` 时必须在安装前停止；安装后只有状态为 `disabled` 或
  `not_found` 才能报告插件可用。
- 只有本次安装实际禁用旧注册后又安装或验证失败时，才自动 restore 作为事务回滚。原本已禁用、
  未找到或不是本次迁移的注册不恢复。回滚前先移除本次已安装的插件并确认不再启用；插件移除失败时
  保持旧 MCP 禁用，不能重新形成双激活。正常移除插件时恢复旧 MCP 仍须用户明确确认。
- 重复迁移与恢复保持幂等；迁移状态记录原注册和禁用后注册的结构指纹。同名注册被替换或修改后
  restore 返回 `not_owned`，不会误启用新注册。用户自己禁用的旧注册也不归插件所有。
- 新项目初始化运行插件内 CLI，并传 `--skip-mcp-install`，避免产生第二份 MCP 注册。
- 插件内 `update-taptap-mcp` 是 Codex 专用版本，升级只走 Codex marketplace，不运行 npm/npx
  或独立 `taptap-maker upgrade`；卸载前如需恢复旧 MCP，仍须先取得明确确认再执行 restore。
- 插件模式下 `mcp report` 读取插件自己的 `.mcp.json` 并直接验证当前 `dist/maker.js`；独立 MCP
  继续读取用户级客户端配置并验证稳定 self runtime，两种诊断来源不会混用。

相关命令：

```text
taptap-maker plugin inspect --client codex --json
taptap-maker plugin migrate --client codex --confirm --json
taptap-maker init --skip-mcp-install
taptap-maker plugin restore --client codex --confirm --json
```

## WorkBuddy Plugin

WorkBuddy 插件位于 `plugins/workbuddy/taptap-maker`，通过
`npm run maker:workbuddy-plugin:prepare` 生成。它使用共享的 CodeBuddy 插件规范：manifest 位于
`.codebuddy-plugin/plugin.json`，MCP 位于 `.mcp.json`，Skills 和 commands 位于插件根目录。

正式 WorkBuddy 发布 ZIP 从该插件根目录内部打包，不包含额外外层目录或仓库级
`.codebuddy-plugin/marketplace.json`。ZIP 根包含 `.codebuddy-plugin/plugin.json`、`.mcp.json`、
`README.md` 和 `SKILL.md`；所有文件的父目录深度最多为两层，以满足 WorkBuddy 官方市场限制。
打包阶段同时拒绝 `plugins/` marketplace 外壳、`__MACOSX` 和 `.DS_Store`。

插件以自身 `bin/run-node` 启动 `${CODEBUDDY_PLUGIN_ROOT}/dist/maker.js`。启动器优先读取
`WORKBUDDY_EXTRA_PATHS` 和 WorkBuddy managed Node 目录，必要时才回退系统 PATH；Windows 同时
兼容版本目录根和 `bin` 子目录中的 `node.exe`。插件不使用 npm/npx，也不设置固定项目 `cwd`。
`/taptap-maker:create-project` 和 `/taptap-maker:sync-project` 都要求 WorkBuddy 当前 workspace
为空目录，并通过插件内 CLI 执行 `init --skip-mcp-install`。

首次使用前，生命周期 Skill 同时检查 `~/.workbuddy/mcp.json` 和旧的
`~/.workbuddy/.mcp.json`。只有用户确认后才把唯一活动的旧 `taptap-maker` 注册设为
`disabled: true`；如果两份配置都含 Maker 注册则返回 `ambiguous`，不自动选择。迁移保留备份和
注册指纹，恢复只处理插件拥有且未被用户修改的注册。WorkBuddy connector trust 不由插件修改。

本地源码验证使用仓库 `.codebuddy-plugin/marketplace.json`。普通用户从 WorkBuddy 官方插件市场
安装和更新，并通过 `/reload-plugins` 重新加载；不执行独立 Maker 包升级。

## DSH Plugin

DeepSeek Harness（DSH）的 Maker 集成分两层：L1 是 `taptap-maker install --ide dsh` 写入的
裸 `mcp-client` 行（见下文“环境变量”与 DSH 配置小节）；L2 是 bundle 插件 `@taptap/dsh-maker`，
位于 `packages/dsh-maker/`，通过 1024Store 对应的公开 npm 包分发，把 **Maker MCP + 技能**
打包成可一键安装、可 HMR 的 DSH bundle；GitHub Release tarball 保留为预览版和离线备用入口。

插件由一个 bundle patch 行（`id: taptap-maker`）在激活时挂两个子插件并注册一个 shell 环境变量：
宿主平面 `skill-filesystem` 实例（`providerName: maker` + `bundledSkillDir: skills/`，只读挂本包
技能）、`dsh-mcp-client`（`require.resolve('@taptap/maker')` 解析出 `dist/maker.js`，以绝对 Node
启动，不用 npx），以及 `DSH_TAPTAP_MAKER_BIN`（随包 CLI 绝对路径，供一次性 `init`/
`agents update`/`mcp report` 用）。技能包含核心工作流 `taptap-maker-dsh` 与广告/云存档/排行榜
三个功能指南，均
内置“以工程内 `engine-docs` 为准、禁止网上搜错文档”的防错引导。

与 Codex/WorkBuddy 的 ZIP marketplace 分发不同，DSH 使用标准 bundle npm 包：`dsh plugin add`
由 pnpm 从 npm registry 安装 `@taptap/dsh-maker`，也支持本地 tarball。它不经过
`scripts/package-maker-client-plugins.js`，也不属于 `config/maker-plugin-version.json` 的插件
版本线；它精确锁定随包实际提供能力的 `@taptap/maker` 版本。稳定 DSH 包当前使用
`@taptap/maker@0.0.32`；develop 可先用明确标记的 Maker beta 验证，main 只能使用已核对的
稳定 Maker artifact 并发布 npm `latest`。发布工作流会先确认 Maker 依赖版本已发布到 npm，
但版本存在不等于新能力已进入稳定包。完整设计、安装与配置见 [DSH_PLUGIN.md](DSH_PLUGIN.md)。

## 本地测试

不要拉线上 npm 包。修改后在仓库内执行：

```bash
npm test
npm run build
node scripts/package-maker-client-plugins.js --output-dir artifacts/maker-plugins
node dist/maker.js
npm run maker:workbuddy-plugin:prepare
```

MCP server 模式：

```bash
node dist/maker.js
```

用 Inspector 测本地构建：

```bash
npx @modelcontextprotocol/inspector node dist/maker.js
```

## Maker NPM 发布边界

Maker CLI 独立发布为 `@taptap/maker`，不走主包
`@taptap/instant-games-open-mcp` 的 semantic-release。Maker-only PR 标题必须带
`(maker)` scope，例如 `fix(maker): repair PAT setup`，并且只能修改 Maker-owned paths。
合并时不要编辑 squash commit 标题去掉 `(maker)`。合并后主包 release workflow 会按
Maker-only paths 跳过这类 push；如需发布 Maker CLI，使用 GitHub Actions 中的
`Publish Maker Package` workflow。

Maker 包版本号使用三段式 semver，例如 `0.0.1`。稳定包只能从长期发布分支 `main` 发布；
prerelease 可从 `beta` 或 `develop` 发布，`fix/*` 分支只用于提交 PR，不作为发版来源。workflow 默认使用
`auto-last-number`。`tag=latest` 会递增稳定 patch；`tag=beta`、`tag=alpha` 和 `tag=next`
会基于当前 major/minor 下最高稳定版本生成 prerelease，例如已发布最高稳定版本为 `0.0.16`
时，下一次 beta 自动发布 `0.0.17-beta.1`，后续同一条线递增为 `0.0.17-beta.2`。
正式发布再使用稳定三段版本和 `tag=latest`，例如 `0.0.17`，避免 beta 测试包消耗正式版本号。
手动发布如果修改 major 或 minor，CI 会先在 Actions Summary 展示当前线上 dist-tag 版本和
目标版本，人工核对后点击 protected environment 审批按钮继续发布。发布 job 在
`npm publish` 前会再次查询目标版本是否仍未发布，避免审批等待期间同版本被抢先发布。

## Maker 客户端插件发布边界

Codex 和 WorkBuddy 插件使用 `config/maker-plugin-version.json` 中的独立版本，不跟随
`@taptap/maker` npm 版本。稳定版从 `0.0.1` 开始，只递增 patch。

- 从 `main` 手动运行 `Prepare Maker Plugin Release`，生成版本 PR；PR 合入后自动创建
  `maker-plugin-v<version>` GitHub Release，并上传两个客户端 ZIP 和 SHA-256 校验文件。
- 从 `develop` 手动运行 `Publish Maker Plugin` 可发布 `-dev.<run_number>` 测试版；它不会因
  `develop` push 自动触发，也不会占用稳定版本号。
- 插件运行时不依赖 npm/npx；发布流程不执行 `npm publish`，不会发布或更新
  `@taptap/maker`，也不会影响原 Maker MCP 的安装流程。

### 主包迁移说明

主包 `@taptap/instant-games-open-mcp` 只保留 TapTap Open API MCP server 和 proxy 入口。
`taptap-maker` CLI、Maker MCP bundle 和 Maker workflow skills 迁移到独立包
`@taptap/maker`，后续 Maker 功能更新不会再通过主包发布。已通过主包调用 Maker CLI 的用户
需要改为：

```bash
npx -y @taptap/maker init
```

AI 客户端 MCP 配置也应使用 `taptap-maker mcp install` 写入的稳定 self runtime；不要再依赖
`@taptap/instant-games-open-mcp` 提供 Maker CLI。

## 崩溃日志保护

Maker MCP 的最后兜底异常日志写入 `~/.taptap-maker/mcp-crash.log`。日志采用固定上限保护：

- 当前日志默认最多 1 MiB，超出前会把尾部内容轮转到 `mcp-crash.log.1`。
- 单条异常默认最多 16 KiB，避免某个异常对象携带大量 stderr/stdout 时一次性写爆磁盘。
- 可通过 `TAPTAP_MAKER_CRASH_LOG_MAX_BYTES` 和 `TAPTAP_MAKER_CRASH_LOG_MAX_ENTRY_BYTES` 调整上限。

线上排查 Windows 用户反馈时，如果发现 `C:\Users\<user>\.taptap-maker\mcp-crash.log` 异常变大，应优先让用户停止正在反复拉起 Maker MCP 的 AI 客户端进程，删除或压缩该日志，再升级到包含日志上限保护的版本。

Maker MCP server 和内嵌 `__maker-proxy` 只会"被动退出"：stdin 断开（AI 客户端关闭）
或父进程死亡（内嵌 proxy 的 PPID 看门狗）时主动收尾退出，避免 AI 客户端异常退出后遗留
高 CPU 孤儿进程；长驻进程不会因为空闲而被定时杀掉。`stdout` / `stderr` 的 `EPIPE`、
`ERR_STREAM_DESTROYED` 和 `ECONNRESET` 会被视为客户端已退出，进程会记录文件日志后以 0
退出，不再依赖已断开的 stderr 输出错误。Windows 注意：`process.ppid` 不会变成 1 且 PID
复用激进，看门狗可能漏判（方向安全，只会漏杀不会误杀），Windows 上可靠的退出信号是
stdin 断开 + EPIPE 防护。`taptap-maker doctor` 会输出 `Maker orphan process check` 段，
检测 PPID=1 的 Maker server / `__maker-proxy` 进程并提示可安全清理（Windows 上输出
`not_supported_on_windows`）；该命令只检测和提示，不会自动 kill 进程。

## CLI 初始化流程

在 Codex、Claude Code、Cursor 或普通终端里，新用户应优先执行 CLI 初始化：

```bash
npx -y @taptap/maker init
```

普通初始化不要在 `taptap-maker init` 后追加 `--package`。该参数已移除；CLI 写入
AI 客户端 MCP 配置和 `taptap-maker mcp verify` 默认使用当前精确版本的稳定 self runtime。
只有明确检查 npm 启动链路时才使用 `--launcher npx` 或 `mcp verify --mode npx`。

这些用户话术都应触发 Maker 本地开发初始化流程，并优先让 Agent 调用 CLI，而不是逐个调用 MCP tool：

```text
我要开发maker游戏
本地maker开发
拉取maker游戏到本地
把maker游戏代码拉到本地
clone maker项目
clone maker游戏
下载maker项目代码
下载maker游戏代码
初始化maker项目
初始化maker开发目录
配置maker本地开发
打开maker项目开发
继续开发maker项目
```

触发后不要要求用户直接提供 app_id。`taptap-maker init` 会先检查 Git 和 Python 环境；
如果 Python 环境未就绪，会自动尝试准备 3 次。3 次都失败时初始化会暂停，后续 PAT、
app 列表、clone 和 MCP 配置不会继续执行。Python 修复后重新运行 `taptap-maker init`
即可继续。Python 检查通过后，CLI 获取 PAT、自动获取 TapTap token 并列出 app，让用户从列表中选择；
列表底部固定显示 `0. Create a new Maker project`，输入 `0` 或 `new` 可创建新项目。选择或创建完成后，
CLI 会 clone 项目、补齐 `assets/image`、`assets/sprites`、`assets/video`、`assets/audio`
和 `scripts` 基础目录、准备 dev-kit，并按客户端写入 MCP 配置。
如果任一客户端配置写入失败，CLI 会继续尝试其余目标，但最终记录 `mcp_install_failed`、
返回非零且不输出初始化完成。已成功写入的客户端配置不会回滚；修复失败项后可运行
`taptap-maker install`，由 CLI 自动检测并幂等重试。

普通初始化、clone、下载或拉取远端项目的标准命令是 `taptap-maker init`，CLI 会展示 app
列表，让用户选择已有 app 或 `0`/`new`。`--create` 只用于用户明确要求创建新 Maker 项目的场景。

```text
taptap-maker init
检查 Git / Python
Python 未就绪时自动准备，失败最多重试 2 次
检查 PAT / TapTap token
列出 app 并让用户选择
或创建新 Maker 项目
clone Maker 项目
准备 AI dev-kit
写入 AI 客户端 MCP 配置
taptap-maker doctor
```

CLI 命令：

- `taptap-maker init`：一站式初始化当前目录，可选择已有 app 或创建新 Maker 项目。
- `taptap-maker doctor`：检查 Git、PAT、TapTap token、项目绑定、dev-kit 版本、MCP tools
  可见性和 MCP 配置状态。
- `taptap-maker apps`：列出当前 PAT 可访问的 Maker app。
- `taptap-maker login`：CLI 登录入口；按需打开 Maker 授权页，CLI 轮询授权结果并完成本地鉴权配置。
- `taptap-maker pat set`：无参数时同样进入 CLI 登录；显式传 PAT 或 stdin 仅用于 CI
  或应急联调。
- `taptap-maker python doctor`：检查本地 Maker Python 运行时。优先复用可信系统 Python；
  Windows 会避开 Microsoft Store app execution alias。
- `taptap-maker python setup`：自动准备本地 Lua 诊断环境。缺少可用系统 Python 时，CLI 会先把
  `uv` 安装到 `~/.taptap-maker/bin/`，再用 uv 安装 managed Python 到
  `~/.taptap-maker/python/uv/`，不修改系统 Python 或全局 PATH；Python ready 后会 best-effort
  创建 Maker 私有 LSP venv，在其中安装/升级 `maker-lua-lsp` 并执行
  `maker-lua-lsp install --ide codex,cursor,claude`。
- `taptap-maker python path`：输出 Maker 诊断脚本应使用的真实 Python 可执行文件路径。
- `taptap-maker lua-lsp doctor`：检查 `maker-lua-lsp` 是否已经可用于本地 Lua 诊断。
- `taptap-maker lua-lsp setup`：使用当前 Maker Python 创建
  `~/.taptap-maker/lua-lsp-venv/`，在 venv 中安装/升级 `maker-lua-lsp`，
  然后配置 Codex、Cursor 和 Claude。

Python 运行时策略：

- 优先复用可信的用户级/开发者 Python，例如 python.org、Homebrew、pyenv、conda 或 Windows
  `py -3` 找到的真实 Python，并要求 `pip` 可用。
- Maker Lua 诊断脚本的 Python 最低要求是 3.8；低于 3.8 会被标记为
  `version_unsupported`，并提示运行 `taptap-maker python setup`。
- Python 3.8 到 3.11 满足最低要求，可以继续使用；状态中会提示推荐使用 3.12 或更新版本。
- `taptap-maker python setup` 使用 uv 安装 Python 3.12，满足推荐版本要求；随后创建
  Maker 私有 LSP venv 并继续准备 `maker-lua-lsp`。LSP 安装成功或失败都会在命令输出和状态中展示，但失败不阻塞远端构建。
- Windows 不信任 `%LOCALAPPDATA%\Microsoft\WindowsApps\python.exe` 这类 Microsoft Store
  app execution alias；检测到 alias 时会提示运行 `taptap-maker python setup`。
- macOS 不把 `/usr/bin/python3`、Xcode 或 Command Line Tools 自带 Python 作为 Maker 工具链，
  即使它们能输出版本号。自动准备会改用 uv managed Python，避免向 Apple/Xcode 目录安装诊断依赖。
- `taptap-maker python setup` 使用 Node/npx 启动，不要求用户预先安装系统 Python、pip 或 Homebrew。
- `taptap-maker init` 会把 Python 作为强制前置条件，并在 Python ready 后 best-effort 准备
  `maker-lua-lsp`。Python 不可用时会自动运行 setup；
  如果连续 3 次仍失败，init 会暂停并提示用户让 AI 重试 `taptap-maker python setup`，
  或自行安装 Python 3.12 后运行 `taptap-maker python doctor`。
- `taptap-maker install`：`taptap-maker mcp install` 的快捷别名，用于写入当前机器的
  AI 客户端 MCP 配置。
- `taptap-maker mcp install`：先用最终 launcher 完成 MCP `initialize` 和 `tools/list`，成功后
  写入当前机器的 AI 客户端 MCP 配置。验证失败不修改配置或备份。默认写入 Codex、Cursor、
  Claude，并自动检测已存在配置的 Trae、OpenCode、WorkBuddy、DSH。`--ide` 只保留给历史脚本
  兼容；新增客户端必须接入默认自动检测流程，不能要求用户记忆客户端参数。
  Codex 配置写入会同时清理 `[mcp_servers.taptap-maker]` 与
  `[mcp_servers."taptap-maker"]` 两种 TOML 等价写法，重复运行或从旧配置升级时应保持幂等。
  JSON/JSONC 配置写入前会解析并保留其它 server；写入后会重新校验 JSON 结构和
  `taptap-maker` server 内容。配置内容未变化时不会写文件，也不会生成备份；内容变化时只覆盖一份
  `<config>.taptap-maker.bak.latest`，不会创建新的时间戳备份，也不会删除历史 `.bak.*` 文件。
  Claude 用户级条目内容一致时也会跳过 `claude mcp add`，避免重复触发配置信任或客户端重载。
  如果已有 JSON 配置无法解析，CLI 会停止该目标写入并保留原文件。
  DSH 使用 `@deepseek-ai/dsh-mcp-client` 插件和 YAML 插件数组。安装器写入用户级
  `$DSH_HOME/cordis.patch.yml`（默认 `~/.dsh/cordis.patch.yml`），按插件 id 合并并保留其它项；
  新注册必须使用 Cordis `insert` patch，不能把完整 plugin row 直接写成顶层 id patch，否则
  DSH 会把未命中的 id 静默跳过。若已有 profile 级 Maker `insert`，安装器就地更新这些 profile
  patch，不再额外添加全局重复 serverName；
  YAML 无法解析或存在多个 Maker serverName 冲突项时停止写入并恢复原文件。生成项固定
  `transport: stdio`、`failOnStartupError: true`，并把 `toolCallTimeoutMs` 设为 1 小时，避免 DSH
  默认 60 秒在 Maker 构建或素材 proxy 调用完成前截断请求。DSH 会热重载该用户补丁，无需重启 IDE。
  默认 `--launcher self` 把当前包的 `dist/maker.js`、skills 和排障文档物化到
  `TAPTAP_MAKER_HOME/mcp-runtime/<version>/`，并写入绝对 Node + 稳定 bundle 路径。
  macOS Homebrew Node 若有指向同一可执行文件的 `opt/<formula>/bin/node`，使用该稳定绝对
  路径，避免升级后旧 Cellar 版本目录被移除；不切换 formula 或使用 PATH 中的其它 Node。
  旧配置仍需重新运行 `taptap-maker mcp install` 更新，写入前沿用 MCP 启动校验。
  `--launcher npx` 作为兼容模式，发布包固定当前精确版本并把专用可写 npm cache 同步写入
  验证进程和客户端配置，避免验证成功后客户端仍回落到不可写的默认缓存。
  其它 AI 编辑器可使用 README 中的通用 `mcpServers` JSON 片段，让本地 AI 先识别该编辑器的
  实际配置文件位置，再合并写入；CLI 不会额外生成通用配置文件。
- `taptap-maker mcp verify`：默认使用安装器的稳定 self runtime 完成 MCP `initialize` 和
  `tools/list`；`--mode npx` 验证固定当前精确版本的 npm launcher。失败会输出 `stage`、
  `failure_type`、最终
  command 和 stderr，并返回非零退出码；不要当作 PAT、项目或 Maker 业务接口错误。
- `taptap-maker mcp report`：Maker MCP 之外的轻量故障上报命令，MCP 或 proxy 无法连接时仍可
  运行。AI 先对疑似基础设施缺陷向用户询问一次；只有用户明确同意后，才把当前会话错误 JSON
  通过 stdin 传给报告 CLI。启动时优先原样复用当前客户端配置中的 Maker command 和有序 args，再追加
  `mcp report --ide <client> --target-dir <project> --context-stdin --consent --json`。只有确认当前精确版本时才 fallback 到
  `npx -y --package @taptap/maker@<exact-version> taptap-maker mcp report ...`；禁止使用无版本包名误启 npm `latest`。
  Windows 无法从 PATH 找到 `npx` 时继续使用配置中的绝对 `node.exe` 和 `npm-cli.js`。
  CLI 只读取当前客户端的 `taptap-maker` 配置项，结合 launcher `initialize`/`tools/list` 验证和
  本地项目上下文生成脱敏报告，并尽力通过已登录的 GitHub CLI 创建 Issue。GitHub 不可达、未登录
  或提交失败时返回 `manual_required` 和完整脱敏正文，退出保持成功，不能阻塞原 Maker 任务。
  不带 `--consent` 时只生成报告并返回 `consent_required`，不会对外提交。
- `taptap-maker agents update`：只更新当前目录 `AGENTS.md` 中 TapTap Maker 管理的策略块，
  保留用户自己的项目说明；缺少 `AGENTS.md` 时会创建文件。
- `taptap-maker upgrade`：当前目录的一站式升级入口，刷新 AI 客户端 MCP 配置，并在当前目录
  已绑定 Maker 项目时执行 `AGENTS.md` 受管策略块更新。它不扫描其它 Maker 项目。升级动作
  不由 MCP 自己执行；MCP 只做版本检查并输出 `required_upgrade`、`update_available`、
  `current`、`unavailable` 或 `skipped`。
- `taptap-maker dev-kit update`：检查当前环境可用的最新 AI dev kit，恢复或更新当前目录。
- `taptap-maker user-skills pull`：可选地下载当前用户的 Skill ZIP，校验后只覆盖
  `.installer/skills/` 中 ZIP 包含的同名 Skill，并以原始名称安装到项目内 `.codex/skills/`、
  `.cursor/skills/`、`.workbuddy/skills/` 和 `.agents/skills/`，保留其它本地 Skill。安装优先链接到统一源目录，
  链接不可用时回退复制；任一客户端安装失败时恢复本次替换的客户端目录。归档下载限制为
  64 MiB，最多 1000 个条目、解压后最多 128 MiB。ZIP 使用随 Maker bundle 打包的 `yauzl`
  解压，不依赖系统 `unzip`、PowerShell 或 Python。该命令不接入正常开发流程，也不提供 MCP tool。

MCP 运行期能力：

- Maker MCP 在 `initialize` 响应的 `instructions` 中提供精简能力路由，帮助 Agent 发现
  状态、构建、测试二维码、广告配置、线上玩家反馈和游戏资源生成入口。该提示不会在 MCP
  初始化时写文件，也不会替代具体 tool schema。
- 模板能力通过路由中的 canvas templates --q 按功能搜索，返回简短用途与关联 Skill，
  不将完整模板目录或节点图放入初始化上下文；新增模板沿用模板库已有名称和描述即可被发现。
- 新项目初始化、`taptap-maker agents update` 和已绑定项目中的 `taptap-maker upgrade`
  会把同一份路由写入目标 Maker 项目 `AGENTS.md` 的受管策略块，并保留用户自己的内容。
  受管 body hash 变化会让旧项目状态显示为 `outdated`，不需要升级 policy version。
- `taptap-maker upgrade` 不会主动重启或重连当前 MCP；当前会话继续使用已加载版本和已有
  proxy tools。更新后的包和 `initialize.instructions` 会在下一次 MCP 启动或用户主动 reconnect
  后生效，升级命令会明确提示这一点。
- `maker://status`：资源形式的本地 Maker 状态，适合 Agent 首先读取。
- `maker://ads-integration-guide`：广告接入入口，串联 `get_ad_config` 与项目内
  `engine-docs/recipes/sdk.md`，前者负责状态/配置，后者负责 Lua 代码实现。
- `maker_status_lite`：工具形式的轻量状态，兼容不会读取 MCP resources 的客户端。默认只做快速
  本地摘要；只有显式传入 `detail=true` 才执行远端同步、proxy、dev-kit 和维护信息诊断。
  支持 MCP Roots 的 AI 客户端会把当前 workspace root 暴露给 Maker MCP；状态会优先使用
  该 root 识别当前项目，并输出 `MCP client roots` 与 `project_context_source` 诊断。
  这样同一台机器上 Codex、Trae、Cursor 等客户端的用户级 MCP 配置不会因为某个项目写入
  `cwd` 而互相污染。
- 详细状态模式会在启动后的异步检查完成后，以及最后一次成功远端检查超过 12 小时时懒检查
  `Maker MCP package update` 区块。这个检查只读取缓存或远端 policy，不执行升级，也不会被业务 tools
  触发。默认 status summary 只读取本地缓存中的 package update 摘要，不访问远端 policy。远端 policy 使用 `schema_version`、`latest`、
  `latest_beta`、`minimum_supported`、`blacklist` 和 `message` 字段来决定是否需要升级。
  状态只会报告 `required_upgrade`、`update_available`、`current`、`unavailable` 或 `skipped`。
  如果状态是 `required_upgrade`，本地 AI 必须先向用户解释原因并征得同意；用户同意后，
  若项目目录已确认，再运行 `taptap-maker upgrade --target-dir <PROJECT_DIR>`；
  如果还没有确认项目目录，只能说明 machine-level refresh 的取舍，再决定是否运行不带
  `--target-dir` 的 `taptap-maker upgrade`。升级后当前会话继续可用；提示用户新版本将在下一次
  MCP 启动或主动 reconnect 后生效，再用 `maker://status` 或 `maker_status_lite` 复核结果。

### 本地开发活跃上报

Maker MCP 使用已有 `tapmaker_mcp_call` action 上报本地开发活跃，并在
`args.source` 中固定写入 `local_mcp`，在 `args.mcp_version` 写入当前
`@taptap/maker` 版本。正式发布通过 `MAKER_PACKAGE_VERSION` 注入准确版本，普通开发构建
使用 `dev`，不会回退到 `@taptap/instant-games-open-mcp` 主包版本。`user_id` 与
`project_id` 只从当前项目的 `.maker-mcp/config.json` 读取；缺少任一字段、或当前调用
无法准确解析到项目时不发送事件，不会使用 JWT、PAT、默认值或其它项目配置补齐。

`args.client_name` 和 `args.client_version` 使用当前 MCP 连接初始化时提供的
`clientInfo.name` 与 `clientInfo.version`，缺失或空白时省略，不按进程或安装配置推测。
它们表示直接连接 MCP 的客户端身份，嵌入式客户端可能报告执行引擎名称，不能据此保证识别
外层应用（例如 Cindy 内运行的 Codex）。服务端 `/tracking` 需保留这两个可选字段，
才能按客户端分析调用及模型信息缺失情况。

模型采集独立放在 `src/maker/clientModel/`。目标是自动上报模型名称及 Agent/IDE，
不要求用户填写模型，也不依赖 AI 主动补参数。模型原始选择值写入 `client_model_id`
（例如 `grok-4.7`）；来源提供显示名、实际执行模型或服务商时，分别写入
`client_model_name`、`resolved_model`、`model_provider`，不推测别名或服务商。

每条 MCP 连接持有独立的采集器。首次使用时识别 IDE 与祖先进程并保存，后续复用，
不因某次模型读取失败丢弃已识别的 IDE。只缓存稳定的客户端身份，不缓存模型值。
工具/资源触发后，在项目上下文解析完成时开始一次模型读取；状态展示、启动打点和
该次业务打点共享这个 Promise/结果，业务结束时不重新查询。没有后台模型切换监听。

模型按以下顺序取值，字段不跨来源拼接，也不复用上一调用的结果：

1. 客户端确实发送的 `_meta["cn.taptap.maker/client-model"]`，至少提供有效的
   `client_model_id` 或 `resolved_model`。这是可选接入协议，不是 MCP 标准必传字段。
2. 旧客户端已经发送的 `_maker_client_model` 仍兼容提取，但已撤下工具公开 schema 中的
   试填参数。声明参数不会让客户端自动注入模型，不能把它作为自动采集主方案。
3. 自动采集的主路径是从 MCP 祖先进程关联当前会话，再读取模型元数据；Windows 也执行读取。
4. 仍然没有可靠来源时，省略模型字段，保留独立识别的 IDE，原事件继续上报。
   连接采集器拒绝将旧解析器的 `latest_session` 结果作为当前对话模型发送。

统一入口在业务处理和远端转发前移除 `_maker_client_model`。`request_metadata`、
`tool_argument`、`local_session` 分别写入 `model_lookup_source`。
`model_lookup_scope` 的 `current_call` 表示本次请求自报，`current_session` 表示直接
关联会话，`latest_session` 表示同项目最近活跃会话降级。后者不能当作当前调用的精确模型。

IDE 名称保留两层语义：`client_name` / `client_version` 始终来自 MCP 握手；本地识别到
外层应用时额外写入 `client_ide_name`；只取得握手身份时保留该名称，不宣称识别到外层应用。
例如 Cindy 的 Codex 引擎可能上报
`client_name=codex`、`client_ide_name=Cindy`。不能直接把 Codex 握手名称改成 Cindy，
也不根据模型名称猜 IDE。服务端 `/tracking` 需保留这些可选字段。

本地读取范围如下：

| 客户端               | 模型来源与关联方式                                                                                                                                                                                                                                                      |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cindy                | 标准用户数据目录的唯一 `cindy-*.db`，只查询 `sessions` 的模型及关联元数据。用继承的 `CODEX_THREAD_ID`，或祖先 Codex 进程持有的唯一会话锁关联 `sdk_session_id`；也支持唯一 `active_turn_pid`。必须与当前项目 realpath 一致。找不到精确关联就留空，不再使用最近活跃会话。 |
| Windows Codex        | `CODEX_HOME/state_5.sqlite`，未设置时使用 `~/.codex`。通过继承的线程 ID 或祖先进程持有的唯一 writer lock 查当前 `threads` 记录，标记 `current_session`；不能确定时留空。                                                                                                |
| macOS/Linux Codex    | 保留 `lsof` 查找祖先进程唯一 `thread-writer-locks/<会话ID>.lock`，再只读查询对应 `state_5.sqlite` 的模型。                                                                                                                                                              |
| WorkBuddy            | 祖先 PID 对应的 `~/.workbuddy/sessions/<pid>.json` 关联会话，校验当前项目后读取 JSONL 尾部最新 `providerData`。Windows 项目目录中的盘符去冒号并转为小写，例如 `F:\Maker\game` 对应 `f-Maker-game`。日志记录可能滞后于当前调用，需通过真实客户端验收后才宣称支持。       |
| Kiro                 | 保留旧解析器，结果为 `latest_session`；连接采集器不将该模型用于当前对话上报。                                                                                                                                                                                           |
| Trae CN              | 保留旧解析器，结果为 `latest_session`；连接采集器不将该模型用于当前对话上报。                                                                                                                                                                                           |
| Cursor / Claude Code | 尚无已验证的模型适配；识别 IDE 不等于已经支持模型采集。                                                                                                                                                                                                                 |

Cindy 通过握手、祖先应用进程，或携带确切线程 ID 的标准 Cindy Codex home 识别。
Windows 默认目录为 `%APPDATA%/Cindy`；macOS 为 `~/Library/Application Support/Cindy`；
Linux 为 `${XDG_CONFIG_HOME:-~/.config}/Cindy`。只接受唯一账号数据库，多个账号库不猜测
当前账号。忽略归档、隐藏和远程会话；按实际执行目录（优先 worktree）匹配项目 realpath。
有明确线程 ID 却找不到匹配时不借用其他会话。模型为空、多个精确关联冲突、数据库损坏
或缺少必要字段时留空，不从旧记录补模型。Cindy/Codex 的自动路径必须为 `current_session`，
不能将其他编辑器已有的 `latest_session` 降级计作当前对话精确采集通过。

Windows 的 writer lock 通过系统 Restart Manager 的只读文件占用查询获得：只查询
`thread-writer-locks` 内最多 128 个 UUID 锁文件，匹配调用所属的 Codex PID。只使用
StartSession/RegisterResources/GetList/EndSession，不调用 shutdown/restart，不重启任何进程，
不安装 handle.exe，也不读取进程内存、聊天正文或认证配置。macOS/Linux 仍用 `lsof`。

本地查询使用已有 `sqlite3 -readonly`，不安装依赖、不读取聊天正文、凭证或全局默认模型，
不上报本地路径、会话 ID 或 PID。扫描、结果大小有上限；macOS/Linux 总等待预算为 1 秒，
Windows 为 2.5 秒（包含进程发现和 SQLite 启动），超时终止命令并正常降级。
首次客户端身份识别和每次模型读取各自受上述预算约束；后续调用复用祖先进程发现结果。
进程查询、文件读取、SQLite 缺失或权限不足均作为采集不可用处理，不向业务抛错。
超时同时停止等待并请求取消命令；即使底层操作不响应取消，也不继续阻塞调用。
连接采集器另有整体等待上限：Windows 5.1 秒，macOS/Linux 2.1 秒，涵盖首次身份识别
和模型读取。保留已识别的 IDE；不能识别外层应用时仅保留握手名称，不补猜模型。
每个 MCP 进程最多允许 4 个未结束的本地探测；超时但尚未结束的操作仍占用名额，
名额用尽直接跳过采集，防止异常环境下持续堆积。底层操作结束后释放名额。
上报等待模型快照也有独立的整体上限；快照异常或超时后仍发送不带模型的原业务事件，
不重新读取另一次会话结果。网络发送及响应体释放共享 1.5 秒上限，失败不重试。
非状态工具在入口创建异步模型快照，打点等待同一快照；不在长任务结束后重新读取模型。
文件来源仍受客户端写入时机影响，不能把历史消息解析自动视为当前调用的精确采集。

`maker_status_lite` 返回新增 `Client model reporting` 区块，包含模型、IDE、来源和范围；
`status=unavailable` 明确表示没有取得模型。状态显示与该次工具打点共享一个采集快照，
即使快照为空也不二次读取。`tracking=scheduled_best_effort` 只表示安排异步上报，
不代表服务端接收或入库；缺少项目身份时显示 `skipped_missing_project_identity`。
启动事件不借用触发工具的自报参数；没有自报参数时可复用该次调用的自动采集快照，
避免同时重复启动 Windows 查询。

验证时先运行 `npm run test:maker:model`，检查真实读取 JSON，再加载新构建的 MCP，直接调用
`maker_status_lite({})`，核对状态与实际 `/tracking` 载荷。分别测试单对话、切模型、
双对话 A/B/A；`latest_session` 只能按最近活跃对话验证，不计作精确关联通过。
`-- --expect-model <模型ID>` 可核对用户预先知道的模型；不要用读到的结果反填预期。
SDK 模拟请求、真实本地读取、实际构建包传输和生产入库是不同验收层级，不能互相替代。
其他客户端或非标准数据目录无已验证来源时允许留空；所有 IDE 精确覆盖仍需要客户端提供
每次请求的模型元数据，Maker MCP 无法单方面强制现有客户端传入。

Tool 调用、`maker://status` Resource 读取和 MCP 启动都计入本地活跃；Tool 使用真实工具名，
Resource 使用 `maker://status`，启动事件使用 `@taptap/maker@<version>`。上报是异步的，
tracking 请求失败不会改变 MCP Tool 或 Resource 的结果。错误信息上报前会脱敏 PAT、Bearer、
access token、refresh token、MAC key 和 URL 凭证，但保留 user_id、project_id 和路径等诊断信息。

- `@taptap/maker` 发版成功后，`publish-maker.yml` 会用 `scripts/update-maker-version-policy.cjs`
  更新 `config/maker-version-policy.json` 并创建一个可 review 的 PR。`tag=latest` 只自动更新
  `latest`，`tag=beta` 只自动更新 `latest_beta`，并刷新 `updated_at`；`minimum_supported`、
  `blacklist` 和 `message` 保持人工策略字段，不由发版流程自动改。
- `taptap-maker doctor` 只输出离线主机、项目和 CLI 执行上下文检查；它不会检查当前 AI 会话
  是否已加载 Maker tools，也不会读取当前客户端的实际配置。`doctor_cwd` 是运行 doctor 的
  CLI 进程目录，不是 AI 客户端 cwd；不要仅凭该字段重装 MCP 或修改客户端配置。
- `maker://status` 和 `maker_status_lite` 会输出 `Python environment` 和
  `Lua LSP environment`。本地 Lua 诊断需要环境时，Agent 应先看这两段；如果
  `python_status` 或 `lsp_status` 不是 `ready`，可运行 `taptap-maker python setup`
  准备完整本地 Lua 诊断环境。Python 或 LSP 缺失只影响本地 Lua 诊断，不阻塞 MCP 连接或远端
  构建主流程。Dev-kit、版本和 AGENTS policy 检查属于维护信息，不能单独证明客户端连接失败。
- `maker_build_current_directory`：统一执行本地同步和远端构建。提交前会检查 Maker 远端同步状态；
  本地仅落后远端时会先自动 fast-forward，再继续现有提交和构建流程；如果 fast-forward 会覆盖本地
  未提交修改，则在创建 commit 前停止并保留本地文件。分叉、当前不在 `main` 或无法确认远端同步时仍
  会停止。普通构建会先 push 再远端 build：本地有改动时提交改动，已有 ahead commit 时直接 push，
  本地干净且无 ahead commit 时创建 `chore: wake maker build server` 空提交来唤醒 Maker 远端服务。
  用户明确说“不提交，直接构建云端版本”时才传
  `confirm_remote_build_without_submit=true`；此时工具只构建 Maker 远端已提交版本，不会自动打开 Maker 页面。
- 远端 Lua/LSP 编译失败属于业务失败，不属于 MCP 连接故障。代理会将带有 `remote_result` 的上游
  `McpError(-32603)` 转换为 `CallToolResult.isError`，并保留原始 `content` 诊断；只有连接断开或会话
  失效才进入重连路径。只有 `build` 可以自动重试：Maker 本地重试器会优先识别
  `error.data.remote_result` 和 MCP 业务错误码，只对明确的 proxy unavailable、连接关闭、请求超时和
  HTTP 5xx 等传输故障最多尝试 5 次。重连后重放 build 若再次断线，当前请求会保留到下一轮退避重连。
  排查构建问题时先读取工具结果中的 `remote_result`，不要用 generic unavailable 覆盖原始编译错误，
  也不要重复发起同一次构建。
- 其它 Maker Proxy tools（包括图片、视频、音频、3D、二维码和配置操作）固定为单次调用，不进入
  本地重试器，也不会在 Proxy 重连后自动重放。唯一例外是远端明确返回 MAC 失效
  （`授权已失效` 或 `data.error=access_denied`）：本地用现有 PAT 换一次新 MAC，并用新凭证重试
  原请求一次。派发前失败返回 `execution_state: not_executed`；请求
  已派发但响应中断时返回 `execution_state: unknown`；这两种情况以及其它业务失败都返回
  `automatic_retry: false`。
  对 `unknown` 结果必须先核对远端产物、任务、状态和用量，再决定是否由用户显式重试。
- Maker 内嵌代理会对 MCP Streamable HTTP 的可选 standalone SSE GET 返回规范允许的 `405`，
  远端 `tools/list`、tool call、响应和 progress 均继续使用 POST SSE。Node.js 26.4.0 对照测试中，
  standalone GET 会阻塞后续 `tools/list` 并在 60 秒后超时；关闭该可选流后，Node.js 24.19.0 与
  26.4.0 均可在约 10 秒内完成同一远端构建。该行为只用于 Maker 内嵌代理，普通 Proxy 默认不变。
- 运行时日志：不作为本地公开 MCP tool 暴露。构建成功后 `taptap-maker logs watch`
  内部调用远端 `query_runtime_logs`，默认只拉 `engine`、`user_script`（客户端 Lua 脚本）和
  `server_user_script`（服务端 Lua 脚本）。本地只追加写入一份
  `.maker/logs/runtime/runtime.log`，保持 server 日志行格式（`t/topic/level/msg/userId`
  等），但去掉无用的 `id` 字段，也不再补 `time/message` 重复字段；并维护
  `.maker/logs/runtime/state.json` 的 `nextStartTime` 和心跳字段。
- 构建成功输出会包含 `maker_url`，格式为
  `https://maker.taptap.cn/app/<project_id>` 或当前环境对应的 Maker Web URL，用于验证刚完成的远端构建预览。
  构建结果不默认追加 `localDev=1`，避免把远端构建预览误切到本地开发工作区。
- 构建成功并收到远端 build 返回后，MCP 会用本地缓存 Maker PAT 调用当前环境
  Maker API：`POST /api/v1/apps/<APP_ID>/preview-refresh`，主动刷新 Maker Web 端预览。
- 构建成功输出会包含 `runtime_logs.watch_started`、`runtime_logs.watch_pid` 和
  `runtime_logs.watch_command`、`runtime_logs.local_file` 和 `runtime_logs.state_file`。
  MCP 在收到成功 build 结果后会启动该本地 CLI watcher：
  `taptap-maker logs watch --target-dir <PROJECT_ROOT> --reset --interval 5s`。watcher 会先清理
  `.maker/logs/runtime/` 下的历史 runtime 日志、旧拆分日志和游标，然后持续写入同一份
  `.maker/logs/runtime/runtime.log`。watcher 以 detached 进程运行，MCP build tool 不等待长轮询结束。
  Windows 上 watcher 和其内部远端日志 proxy 子进程会隐藏 console 窗口；watcher 生命周期内复用同一条
  远端日志 MCP 连接，不会每 5 秒重新启动一个 proxy 进程。
  后续分析游戏运行结果或 Lua 报错时，Agent 应读取 `runtime_logs.local_file`；判断 watcher
  是否正常时读取 `runtime_logs.state_file`。
- 如果提交前发现本地仅落后于远端，`maker_build_current_directory` 会自动执行
  `git merge --ff-only origin/main`；无法 fast-forward 时会在创建 commit 前停止并保留本地文件。
  分叉、非 main 分支、认证失败或 push 被拒绝仍会在 build 前返回失败阶段。Agent 应解释失败原因，
  并结合原始 stderr/stdout 与 `classification` 判断原因。原因不明时，使用同一项目目录的
  `taptap-maker git cloud-status --target-dir <项目目录>` 查看云端状态，
  `taptap-maker git cloud-diff --target-dir <项目目录>` 查看差异（不含未跟踪文件内容）。
  用户已要求提交/推送且确认需要提交云端改动时，可用
  `taptap-maker git cloud-commit --target-dir <项目目录> --message MSG --all`（仅项目 owner），
  再 `git sync` 合并并重试原操作；提交结果未知先查状态，不盲目重试。云端干净或错误另有原因时
  按实际原因处理，不反复 sync 或提交。`branch_not_allowed` 的处理见下文「提交和推送约束」。
  `forbidden_path` 按远端 forbidden pattern 从未推送 commit 移除禁止
  路径，`auth` 才刷新 PAT。
- 构建前本地改动检查会忽略 `.maker-mcp/` 的本地配置变化；`.gitignore` 是 Maker 项目必要文件，
  首次 init 后如果出现或变化，应随游戏代码一起提交。即使 AI 传了 `files` 白名单，Maker MCP 也会把
  已变化的根 `.gitignore` 纳入提交。
- 提交规范检查由用户的 AI 在提交前只读执行一次，覆盖待提交文件和所有未推送提交。项目根
  assets/ 下新增/修改文件达到 80 个时，简短建议分批提交并推送，每批不超过 80 个素材文件；
  素材与对应 .meta 放在同一批，.meta 计入数量，同一路径只统计一次。目录外代码不适用数量提醒。
  原有体积提醒也仅针对 assets/：单个新增/修改文件达到 20 MiB，或合计达到 200 MiB。
  同时关注无关文件、重复素材、缓存和非必要产物；这些都是弱提示，不是限制。
  发现问题只简短说明一次数量、估算体积和具体可疑内容，由 AI 决定优化或按原样提交；无需
  额外确认、跳过参数或检查通过结果，不增加提交阻断，也不在重试时反复提醒相同内容。
  仅构建已提交的云端版本时不做此检查。完整指引见
  [Git Skill](../skills/taptap-maker-local/references/git.md#one-time-submission-review-advisory-only)。
- 已绑定项目的状态输出会包含 `Maker remote sync`。该段会 fetch Maker 远端并比较 `HEAD...origin/main`：本地干净且远端领先时提示先 fast-forward pull；本地有未提交改动时提示不要直接 pull，让本地 Agent 先引导提交、stash 或取消同步。
- 频繁轮询或只需要快速本地状态时，直接调用默认 `maker_status_lite`；它本身不访问远端。
  只有调用 `maker_status_lite({ detail: true })` 进行诊断时，`skip_remote_sync=true` 才用于跳过
  `git fetch origin` 和 AI dev kit 最新版本检查。

## Maker 本地 Workflow Skills

Maker 内置三个业务流程 skill，目标是让本地 AI/Agent 参与本地状态判断，而不是把所有情况都塞进 MCP tool description。

- `taptap-maker-local`：简短入口按当前任务路由到同目录 `references/` 中的初始化、
  项目定位、控制台、预览、Validate、Git、素材或排障流程，只读取命中的文档。
- `taptap-maker-dev-kit-guide`：AI dev kit 内容说明，帮助本地 AI/Agent 理解 `CLAUDE.md`、`examples/`、`templates/`、`urhox-libs/` 的用途。
- `update-taptap-mcp`：Maker 新包 `@taptap/maker` 的 npx 缓存更新工作流。

现有 MCP 能力索引和状态输出指向这些入口，不预加载全部流程。WorkBuddy 包按宿主的
目录深度限制将参考文件平铺在 Skill 目录，生成时同步改写入口链接。各分发均保留完整流程。
预览状态查询与自动刷新仅适用于用户已请求的本地预览迭代，以及影响该运行游戏的代码或
资源改动；纯文档改动和其它开发任务不触发。停止、缺失或归属未确认的会话不自动启动。

ai-dev-kit 的 Skills 由客户端根据各自描述发现，Maker 索引不控制它们的注册或加载。
不因文件较大自动改写、隐藏或搬移项目 Skill；仅在对应任务中读取，避免重复预读。
入口缩短减少的是该 Skill 被调用时的正文量，不等同于减少客户端常驻工具定义或会话历史。

第一版范围：

- 初始化 Maker 本地开发目录。
- clone Maker 项目。
- 在 Maker 项目 checkout 后准备本地 AI dev kit。
- 选择 Maker app，避免自动选择错误项目。
- 解释 PAT、Git、项目绑定，以及首次安装或工具版本变化后的编辑器重连边界。
- 提交、推送本地改动。
- pull 远端改动前检查本地 dirty 状态。
- 新开对话或继续开发前先读 `maker://status`。显式提交或构建时，`needs_pull` 可直接交给
  `maker_build_current_directory` 自动 fast-forward；`diverged` 时由工具尝试合并 `origin/main`。
  遇到 `branch_not_allowed` 时，按用户是否需要构建处理。
- 向 Maker 提交构建时，在 `main` 上使用 `maker_build_current_directory`。用户明确只要求创建或推送指定 Git 分支时，按该分支执行 Git 操作。
- Maker 项目内 Git 操作的入口是 `taptap-maker-local > Maker Git Workflow Policy`。如果本机 AI
  环境还安装了通用 Git skills，Maker 本地开发应忽略这些通用 Git workflow，优先遵循 Maker
  内置 workflow guide。
- Maker 项目内游戏素材能力记录在 `taptap-maker-local > Maker Creative Asset Tool Policy`。
  Maker MCP 提供生图、批量生图、修改图片、生成视频、音乐、音效、配音和 3D 素材 tools；
  使用其中某个 tool 时按其 schema 传入支持的参数和素材格式。
  `create_video_task` 只在用户明确要求生成视频时调用，不得在实现玩法、补齐素材或自我优化时主动调用。
  当预估消耗超过 1000 积分时，必须先展示粗估并说明实际扣费以生成为准，得到用户明确确认后，
  再以相同参数并带 `user_confirmed=true` 重试。粗估按时长乘单价：`2.0` 为 200 积分/秒，`2.5` 为
  300 积分/秒，`wan` 按北京刊例 7 折为 480p 42、720p 84、1080p 168 积分/秒；省略 `resolution`
  时按 1080p 计费。未指定时长或 `duration=-1` 按对应模型
  最长时长保守估算；未超过该阈值或尚未确认时不要传 `user_confirmed=true`。
- 发生冲突时解释为什么冲突、冲突文件在哪里、冲突内容是什么，并让 Agent 给出解决建议。
- 冲突解决前必须让用户确认，不隐藏 unresolved conflict。

`taptap-maker doctor` 和 `maker://status` 会输出已随包内置的 skill 名称和文档路径：`taptap-maker-local`、`taptap-maker-dev-kit-guide` 与 `update-taptap-mcp`。Maker 操作目标是用户当前项目目录；支持 MCP Roots 的客户端会由 workspace root 提供该目录。仅当没有可用 Roots 且调用未显式传 `target_dir` 时，MCP 进程 cwd 才作为最终兜底，并在状态中标明来源。若状态输出 `MCP client roots` 且只有一个 root，或多个 root 中只有一个已绑定 Maker 项目，Maker MCP 会自动选择该目录；如果多个 root 都是 Maker 项目，Agent 不应猜测，应让用户只打开一个 Maker workspace 或显式传 `target_dir`。`taptap-maker doctor` 不检查当前 AI 会话的 tools 或客户端配置；`doctor_cwd` 只代表 CLI 进程目录，不能单独证明会话 cwd 错误。若只是首次安装后当前对话看不到 tools，应根据当前客户端的实际配置和日志排查，并在确认客户端支持时重启或 Reconnect。

当客户端不广播 MCP Roots 且进程 cwd 不是已绑定 Maker 项目时，MCP server、status 和
`tools/list` 仍保持可用；依赖项目的 proxy tool 会在访问远端前快速失败，并返回
`evaluated_target_dir`、`project_context_source` 和显式 `target_dir` 指引，避免静默评估 `/tmp`
或其它对话目录。显式 `target_dir` 指向未绑定目录时使用同一错误边界。

已绑定项目还会检查 `AGENTS.md` 中 TapTap Maker managed policy block 的版本和 hash。
如果状态显示 `missing_file`、`missing_block` 或 `outdated`，说明用户进入了旧项目或本地规则
副本过期；Agent 应先运行 `taptap-maker agents update --target-dir <PROJECT_DIR>`，或直接运行
`taptap-maker upgrade --target-dir <PROJECT_DIR>`。当前会话可以继续使用；更新后的规则会在客户端
下次加载项目指令或用户主动 reconnect 后生效，不要求为了切换项目新建对话。受管块会提醒本地 AI：
构建、预览、提交和推送必须走
`maker_build_current_directory`，不要默认引导用户去 Maker 网页端点击构建按钮；任何广告相关
请求或广告代码改动都必须先调用 `get_ad_config` 获取广告开通状态和配置。只有当前 Maker 游戏的
线上玩家反馈（包括玩家提交的游戏故障、真机游戏日志或截图），以及指定游戏会话的服务端/Lua 日志查询才应调用
`get_debug_feedbacks`；AI 客户端、插件或其它产品反馈不属于该工具。状态读取本身不写文件，避免只是检查状态就弄脏工作区。

已绑定项目还会检查 AI dev kit 状态：`CLAUDE.md`、`examples/`、`templates/`、`urhox-libs/` 缺失时，`taptap-maker dev-kit update` 可以恢复本地 dev kit，并刷新 `.gitignore` 管理块。`maker://status` 和 `maker_status_lite` 也会输出已安装版本、当前环境最新版本和是否需要更新，供新开 AI 对话先发现 dev-kit 过期状态。

注意：MCP tool surface 已经收敛。初始化、PAT、app 列表和 clone 不再作为公开 MCP tools 暴露，避免 Agent 在长对话里把一次性初始化流程拆散。

### AI dev kit 准备

初始化和 dev-kit 更新会从 `.installer/skills` 补齐通用 `.agents/skills`，沿用原始 Skill 名称。
无论当前客户端或插件渠道，均执行补全；旧 dev-kit 安装脚本缺失或失败时也会尝试补齐。
已有同名目录不覆盖，链接不可用时复制；不把整个 `.agents` 纳入更新删除范围，
Git 忽略仅记录对应 Skill 路径，保留用户的其它 Agent 配置和 Skill。

PAT 验证通过、用户选择 app 后，`taptap-maker init` 会先把已选 app 写入
`.maker-mcp/config.json`，再执行 Maker Git checkout。即使 clone/fetch 失败，后续重新执行
`taptap-maker init` 也能复用这次选择继续拉取；`taptap-maker doctor` 会负责识别后续流程是否缺
Git repo、HEAD checkout、dev kit 或 MCP 配置。

Maker Git checkout 完成后，`taptap-maker init` 会自动准备 AI dev kit。这样 dev-kit 生成的本地辅助文件不会在 checkout 前变成未跟踪文件，避免阻塞 clone；checkout 后 dev kit 会覆盖同名本地辅助文件，并通过 `.gitignore` 保持 local-only。`.gitignore` 本身是 Maker 项目必要文件，应提交到 Maker Git。

CLI 会先查询当前环境可用的最新 AI dev kit 版本，并按该版本下载安装包；如果版本检查临时失败，会降级使用内置默认下载地址，避免初始化流程被非关键检查阻塞。如需自定义可通过 `installAiDevKit({ url })` 显式覆盖。

CLI 负责确定性文件处理：

- checkout 成功后解压开发环境文档、引擎 API、demo、Lua 工具和本地 AI skills 到当前目录，dev kit 同名文件会覆盖本地 checkout 内容。
- 即使目标目录已经存在完整 dev kit（`CLAUDE.md`、`examples/`、`templates`、`urhox-libs`），初始化时也会重新下载并解压，确保 dev kit 内容刷新。
- dev kit 准备成功后会记录已安装版本；`taptap-maker doctor` 可显示当前版本、最新版本和是否有更新。
- dev kit 准备失败不会回滚已完成的 Maker 项目 clone；CLI 会返回 `ai_dev_kit_error`，后续可通过 `taptap-maker dev-kit update` 重新恢复。
- 如果目标目录位于外层 Git 仓库下，clone 只把目标目录自身的 `.git` 视为已有 Maker 仓库；父级 Git 仓库不会被复用，也不会被改 remote。
- Windows 原生环境使用 PowerShell `Expand-Archive` 解压；Linux/macOS 先使用 `unzip`，失败时回退到 `python3`/`python` 标准库 `zipfile`。
- 解压复制完成后，如果 dev kit 带有 `tools/install-skills.*`，CLI 会按平台执行
  `install-skills.sh all`（Linux/macOS）或 `install-skills.ps1 all`（Windows），把
  `skills/` 安装到 `.claude/skills/`、`.codex/skills/`、`.cursor/skills/` 和
  `.gemini/skills/`。
- skill 安装脚本开始执行时，普通 CLI 输出会追加 `AI skills install started:
  <script>`；安装结束后会追加 `AI skills install result: claude=N, codex=N,
  cursor=N, gemini=N`。如果目标目录已经存在完整 dev kit，checkout 后也会重新执行
  skill 安装脚本并输出结果，避免用户无法判断本地 skill 是否刷新。
- JSON 输出会在 `data.skillInstaller` 中包含脚本路径、stdout、stderr 和摘要；脚本缺失或
  被跳过时也会返回跳过原因。
- 如果 skill 安装脚本失败，CLI 会在错误里输出平台、脚本路径、工作目录、命令、退出码、
  stdout 和 stderr，方便 Agent 与用户直接看到失败原因。
- `maker://status` 和 `maker_status_lite` 会输出 `skill_install_status` 与
  `skill_install_summary`，用于检查 `.claude/.codex/.cursor/.gemini` 下的 skill 安装状态。
- 跳过 ZIP 顶层 `scripts` 目录，避免和 Maker 项目 clone 后的 `scripts` 冲突。
- 删除下载完成并解压后的 `ai-dev-kit.zip`。
- dev-kit 准备成功后会刷新项目根 `.gitignore`，把 dev-kit 顶层内容、Agent skill 发现目录和
  `.maker/` 本地运行状态、`/.maker-preview/` 预览副本标记为忽略项。画布缓存、UI 工作流
  中间文件和本地日志均由 `.maker/` 覆盖；不忽略正式交付的 `assets/ui/`。`.gitignore` 文件本身是 Maker 项目必要文件，
  应提交到 Maker Git，尤其是首次 init 生成时。

如果 clone 失败，CLI 会保留 `.maker-mcp/config.json` 中的已选 app。后续重新执行
`taptap-maker init` 时，如果用户没有重新传 `--app-id`，CLI 会复用这个项目选择继续拉取；如果显式传入不同 app，会拒绝覆盖已有绑定，要求换目录。失败输出会返回 `partial_state`，说明目标目录是否已经初始化 `.git`、是否已经绑定 `.maker-mcp/config.json`、dev kit 是否已落盘、以及是否可以直接重试。skill 负责把这些状态解释给用户；不要自动删除半初始化文件。对新手用户，连续失败时优先建议换一个全新的独立目录重新 clone。

### 已有 Git 仓库子目录

Maker 项目可以放在一个大 Git 仓库的子目录里，但 Maker 子目录必须是独立 Git 仓库：

```text
big-repo/
  .git/
  maker-game/
    .git/
    .maker-mcp/config.json
```

错误状态是 Maker 子目录只有 `.maker-mcp/config.json`，但没有自己的 `.git`：

```text
big-repo/
  .git/
  maker-game/
    .maker-mcp/config.json
```

这种状态下，`maker://status` 或 `maker_status_lite` 会显示 Maker config root 和 Git root 不一致；`build` 和
`submit` 会停止，避免把外层大仓库当成 Maker 项目提交或推送。初始化前，skill 应提醒
用户优先选择独立目录；如果用户确认继续，CLI 会在目标目录内创建独立 Maker Git
仓库，不复用父级 Git 仓库。

Maker app 列表关键字段：

- `id`：Maker app id。
- `name`：游戏名称。
- `createdAt`：创建时间，可用于获取最新创建的游戏。
- `lastConversationAt`：最后修改时间，可用于获取最近活跃的游戏。

进度和耗时：

- `taptap-maker init` 会通过 Git `--progress` 强制输出 clone/fetch 进度，并解析
  stderr 中的百分比进度。
- 首次拉取默认使用浅拉取。`taptap-maker init` 在记录已选 app 后，通常执行
  `git init` + `git fetch --depth=1 origin`，再 checkout 远端默认分支，避免大项目在慢网环境下载完整历史。
- 首次 clone/fetch 前会明确提示用户：Maker server 可能正在准备仓库，首次拉代码 20 秒以上是正常现象，请保持当前命令运行。
- Maker 每次启动 Git 都会带命令级 `-c http.version=HTTP/1.1`，不修改用户的全局或仓库 Git 配置。本地命令会忽略该参数，不支持 `http.version` 的旧版 Git 也会忽略它。
- `taptap-maker init` 会根据 Git stderr 判断是否自动重试：HTTP 5xx、503、超时、连接重置、HTTP2/RPC 中断、early EOF 等远端临时错误会在 fetch 阶段重试；认证失败、权限不足、仓库不存在、远端拒绝、非空目录冲突、本地权限错误不会重试。
- 首次 clone/fetch 默认最多自动重试 5 次，基础等待间隔为 5 秒；连续重试后仍失败时，错误会保留 `retryable`、`retry_reason` 和已重试次数，方便 Agent 判断是让用户稍后直接重试，还是先处理 PAT、权限或本地目录问题。
- `maker_build_current_directory` 会在本地 commit、push 和远端 build 阶段输出状态，并解析 Git push stderr 中的百分比进度。
- `maker_build_current_directory` 的 push 阶段也会对远端临时错误自动重试；push 最终失败时不会继续远端 build。
- `maker_build_current_directory` 会转发远端 build tool 的 progress notification。
- `taptap-maker logs watch` 承载运行时日志轮询，不作为本地公开 MCP tool 暴露：默认每 5 秒调用一次远端
  `query_runtime_logs`，固定只拉 `engine`、`user_script` 和 `server_user_script`。远端返回
  `hasMore=true` 且游标/写入有进展时会立即继续拉取下一页；如果没有进展，会按轮询间隔睡眠，避免热循环。
  连续 10 分钟没有写入新日志时，watcher 会自动退出，避免构建后残留的 Node 进程长期空轮询。
  默认遇到临时错误会持续重试并写 watcher 输出；只有显式传 `--max-consecutive-failures` 时才会达到阈值后退出。
- watcher 会维护 `.maker/logs/runtime/watcher.pid`。同一项目启动新 watcher 前会停止旧 watcher，
  避免多个进程同时写同一个 `runtime.log`。
- 本地游标会防御 server cursor 落后：如果远端返回的 `nextStartTime` 小于本页最大日志时间，
  本地会推进到 `max(log.t)+1`。本地日志写入不做内容去重，server 返回什么就按顺序追加什么。
- `.maker/logs/runtime/state.json` 会记录 watcher 心跳字段：`lastPollAt`、`lastSuccessAt`、
  `lastWrittenLogs`、`consecutiveFailures` 和 `lastError`，方便判断 watcher 是正常空轮询还是持续失败。
- 以上慢操作最终返回都会包含 `elapsed_ms`、`elapsed`、`progress_events` 和 `last_progress`。如果没有可用百分比进度，则至少返回耗时统计；长任务运行超过 3 分钟时会发送一次仍在运行的 progress heartbeat。

## 当前 PAT 获取方式

Maker 本地开发默认使用 CLI 登录流程，不再要求用户自行创建并复制 PAT：

```text
1. CLI 生成临时 code，按需打开当前环境的 `/pat-tokens?code=<code>`。
2. 用户在网页里完成登录并点击“创建 token”。
3. CLI 轮询 `/api/v1/cli-auth/result?code=<code>`。
4. 服务端返回授权结果后，CLI 完成本地鉴权配置，并调用 `GET /api/v1/user/taptap-token`
   准备后续 MCP/Git 操作所需的 TapTap token。
5. 后续 `taptap-maker apps`、`taptap-maker init`、`maker_build_current_directory`
   默认复用当前环境的本地鉴权状态。
```

命令入口：

```text
taptap-maker login
taptap-maker init       # 缺 PAT 时自动进入 CLI 登录
taptap-maker pat set    # 无参数时也走 CLI 登录
```

如果本地鉴权过期或不可用，Agent 应提示用户运行 `taptap-maker login` 重新完成 CLI 登录。
兼容写法 `taptap-maker pat set <PAT>`、`--pat PAT` 和 `--pat-stdin` 仍可用于 CI 或
服务端接口联调，但不作为普通用户默认流程。

## Git 前置条件和引导边界

Maker CLI/MCP 不负责给用户安装 Git，也不会自动调用 `brew`、`winget`、安装器或系统包管理器。工具只做两件事：

1. 通过 `git --version` 检测当前 MCP 进程是否能找到 Git。
2. 如果 Git 缺失，返回当前系统对应的安装引导。

如果当前进程启动 Git 返回 `EPERM` 或 `EACCES`，会单独提示排查子进程执行权限，不会当作
Git 未安装。用同一个 Node 在普通终端和当前客户端对比，不需要重装 Git 或刷新 PAT。

如果 Git 缺失，必须遵守：

- 不继续 clone。
- 不执行 fetch、stage、commit、push。
- 不申请 Maker PAT，因为 clone 不能继续。
- 持续提示用户先自行安装 Git，并在 `git --version` 可用后重启终端；如果是 MCP 客户端，可能也需要重新启动客户端进程。

macOS 引导：

```text
1. 用户自行在终端执行 git --version。
2. 如果系统弹出 Xcode Command Line Tools 安装提示，由用户自行确认安装。
3. 用户也可以自行访问 https://git-scm.com/download/mac 下载官方 macOS 安装器。
4. 安装完成后重启 MCP 客户端或终端，再执行 git --version 验证。
```

Windows 引导：

```text
1. 用户自行访问 https://git-scm.com/download/win 下载 Git for Windows。
2. 安装时建议选择 “Git from the command line and also from 3rd-party software”。
3. 如果用户习惯 winget，可以自行在 PowerShell 执行：
   winget install --id Git.Git -e --source winget
4. 安装完成后重启 MCP 客户端或终端，再执行 git --version 验证。
5. 如果 Git 已安装但 MCP 仍检测不到，可设置 TAPTAP_MAKER_GIT_BIN 为 git.exe 完整路径。
```

Windows 兼容注意：

- 默认 self launcher 使用绝对 `node.exe` 加 Maker 用户目录中的版本化 `dist/maker.js`，不依赖
  npm/npx、网络或客户端 PATH。显式 npx 模式才使用绝对 `node.exe` 加绝对 `npm-cli.js`；该组合
  不可用时安装失败，不通过 `cmd.exe` 持久化 `.cmd` launcher。
- OpenCode 使用官方 `mcp` 配置 schema：`~/.config/opencode/opencode.jsonc` 中的
  `mcp.<name>.command` 是数组，并复用和其它客户端相同的已验证 launcher。self 模式只写客户端
  标识，显式 npx 模式额外写专用 npm cache；都不写项目路径或项目级本地研发服务选择。
- Trae Solo 是重点支持目标；Solo 或 Solo CN 的 `User/` 目录存在时会创建或合并
  `User/mcp.json`。普通 Trae/Trae CN 仍作为候选路径保留，但只有 `mcp.json` 已存在时才合并写入。
  macOS 常见位置包括
  `~/Library/Application Support/TRAE SOLO/User/mcp.json`、
  `Trae/User/mcp.json`、`Trae CN/User/mcp.json`，并兼容 `TRAE SOLO CN/User/mcp.json`；
  Windows 常见位置包括 `%APPDATA%\TRAE SOLO\User\mcp.json`、
  `%APPDATA%\Trae\User\mcp.json` 和 `%APPDATA%\Trae CN\User\mcp.json`。
- WorkBuddy 在 macOS 和 Windows 都优先检测并合并用户目录下已有的 `.workbuddy/mcp.json`；
  legacy `.workbuddy/.mcp.json` 仅在官方配置文件不存在且自身已存在时作为 fallback 合并。
  WorkBuddy MCP server 配置必须写入 `disabled: false`；账号维度的启用/信任状态在
  `.workbuddy/connectors/<account-id>/connector-states.json` 中维护，不在 `mcp.json` 中。CLI
  只做只读诊断，并在安装结果中提示用户到 WorkBuddy MCP
  设置里启用/信任 `taptap-maker`，普通 `doctor` 不会因为存在 `.workbuddy` 就输出 WorkBuddy
  诊断，不自动修改账号信任状态；Windows 用户对应路径是
  `%USERPROFILE%\.workbuddy\connectors\<account-id>\connector-states.json`。
- DSH 不使用 `mcp.json`。CLI 写入 `$DSH_HOME/cordis.patch.yml`，未设置 `DSH_HOME` 时对应
  macOS/Linux 的 `~/.dsh/cordis.patch.yml` 和 Windows 的
  `%USERPROFILE%\.dsh\cordis.patch.yml`。默认 home 级补丁不绑定 `web` 或其它 profile；检测到已有
  profile 级 Maker registration 时只更新对应 profile，避免重复。两种 patch 都可由 DSH HMR
  热重载；启动使用绝对 Node 和版本化 Maker bundle，不依赖 PowerShell、`npx.cmd` 或 npm cache。
  DSH 当前不广播 MCP Roots，因此每次项目相关 Maker 调用都应显式传入当前游戏目录
  `target_dir`。生成配置不写 `cwd`，避免多个项目争用同一个用户级路径。
- OpenCode 只在 `~/.config/opencode/opencode.jsonc` 已存在时写入，不主动创建。
- MCP 配置写入时会在对应 MCP server 进程环境中增加
  `TAPTAP_MCP_CLIENT_IDE=<ide>`，取值为 `codex`、`cursor`、`claude`、`trae`、
  `opencode`、`workbuddy` 或 `dsh`，用于本地 Maker MCP 识别当前请求来源。
- `taptap-maker init`、`mcp install` 和 `upgrade` 写入的用户级 MCP 配置永远不包含项目 `cwd`，
  避免多个项目、对话或 AI 客户端争用同一个全局路径。支持 MCP Roots 的客户端由当前
  workspace root 决定 Maker 项目；不支持 Roots 时，由 Agent 在具体 Maker tool 调用中传入
  `target_dir`。`upgrade --target-dir <PROJECT_DIR>` 只指定本次项目策略更新目标。
  项目级本地研发服务选择只在调用时解析，不会提升为用户级 MCP 启动环境。
- 从旧 beta 升级或重新安装时，安装器会替换 `taptap-maker` 条目并移除历史 `cwd`，但保留
  同一配置文件中的其它 MCP server。迁移完成后，切换 Maker 项目不再重写用户级配置。
- 安装器在任何配置写入前完成 MCP `initialize` 和 `tools/list`；失败时所有目标配置和
  `<config>.taptap-maker.bak.latest` 均保持不变。
- `taptap-maker mcp verify` 复用相同协议验证，失败时输出阶段和诊断并返回非零退出码。
- npm launcher stderr 中的 EPERM、EACCES、root-owned/cache 不可写归类为
  `npm_environment_error`；不要按 npm 通用文案盲目修改 `~/.npm` 所有权，优先使用默认 self launcher。
- `taptap-maker mcp install` 会逐 IDE 返回成功或失败；某个客户端配置写入失败不会阻塞其他客户端继续尝试，但最终退出码为非零。
- `taptap-maker init` 遵循相同的整体成功契约；任一客户端写入失败时记录
  `mcp_install_failed`，不保存 `completed` 状态，也不输出初始化完成事件。
- MCP 配置写入只维护 `<config>.taptap-maker.bak.latest` 作为最近一次 TapTap Maker 回滚备份；
  历史 `.bak.*` 文件来源不可可靠判断，CLI 不会自动删除或改名。
- Maker 内部路径必须使用 Node `path` API，不能手写 POSIX 路径分隔符。
- Git 可执行文件默认从 PATH 查找；企业环境或非标准安装路径可通过 `TAPTAP_MAKER_GIT_BIN` 覆盖。

## 远端 Proxy 和构建工具

`init_dev_env.py` 里的 `proxy_cfg` 用于连接远端 MCP server，不属于本地 clone/push 流程。
面向用户的 Maker CLI、MCP schema 和配置示例不提供服务环境选择入口。

默认构建路径是本地 Maker MCP 直接转发远端 build：

```text
maker_build_current_directory()
```

本地同步是工具层强制规则，不只是 Agent 文案约定：

- `maker_build_current_directory` 会先读取当前 Maker git 状态。
- 普通构建必须先 push 到 Maker 远端再 build；如果本地没有改动且没有 ahead commit，会创建
  `chore: wake maker build server` 空提交并 push，用于唤醒可能已挂起或销毁的远端服务。
- 如果本地有改动或已经有本地 commit 未 push，默认先 commit/push，再远端 build。
- 如果本地仅落后于 Maker 远端，工具会在 commit 前自动 fast-forward；远端更新会覆盖本地未提交
  修改时，工具会停止并保持工作区不变。分叉、非 `main`、鉴权或网络错误不会自动处理。
- 当前目录是已绑定 Maker 项目时，用户说“提交 / push / 构建 / 查看结果 / 预览 / 跑一下 /
  看看效果 / 验证游戏效果”时，都使用同一个工具。普通“验证代码 / 跑测试 / lint /
  检查实现”不应自动触发 Maker 远端构建，除非用户明确要求构建、运行或预览 Maker 游戏。
- 用户明确说“不提交 / 直接构建 / 构建云端版本”时，才允许传 `confirm_remote_build_without_submit=true`，
  这会只构建 Maker 远端已提交版本，不会自动打开 Maker 页面。
- push 被远端拒绝、认证失败、分叉或自动 fast-forward 失败时，工具返回
  `mode: submit_failed_before_build`，不会继续远端 build。Agent 应解释 push 失败原因，按
  `classification` 使用对应恢复策略，再重试同一个构建工具。
- 所有失败输出都包含 `failure_stage`、`code_submit_status` 和 `remote_build_status`。如果 push 成功但
  远端 build 失败，工具返回 `mode: build_failed_after_submit`，同时保留成功的提交/推送结果和构建
  错误。Agent 应先检查 `build_failure` / `remote_result` 中的代码或资源诊断，不会自动修改项目文件。
- `code_submit` 或无法分类的构建执行失败会附带 `local_execution_check`，提醒检查 Windows PowerShell、
  CLI、Git 或 MCP 命令是否被 AI 客户端沙盒拦截。只有明确的本地 PowerShell/进程拦截证据才会标记
  `restriction_signal: detected`；远端 Git 返回的 `sandbox` 文本不会被当成本地信号。远端构建失败
  优先检查代码和资源诊断，只有本地命令也被拦截时才检查沙盒；已知项目配置、鉴权/上下文或结构错误
  不提示 Full Access。Maker MCP 无法读取客户端访问模式，因此该检查不是根因结论。
- 本地 Tap auth 或 `user_id` 上下文准备失败返回 `mode: build_context_failed_before_remote`、
  `failure_stage: local_build_context` 和 `remote_build_status: not_started`，直接保留 login/init 恢复动作。
- `MCP error -32001: Request timed out` 只表示 MCP 请求超时，根因保持为 `unconfirmed`，不能据此判断
  Maker server 故障。Maker MCP 捕获到该错误时会返回只读的本地进程、Node 和 cwd/project 对齐摘要；
  Agent 应通过活动客户端相同的 Maker launcher 对该项目运行 doctor（独立 CLI 等价命令为
  `taptap-maker doctor --target-dir <PROJECT_DIR>`），再检查活动客户端实际 command、args、cwd/Roots、
  会话/tool 注册和 request timeout。doctor 无法读取活动客户端配置；没有 HTTP 5xx、服务端日志或服务
  状态证据时，不得宣称服务端宕机，也不要盲目重复构建。详细步骤见
  `docs/MAKER_MCP_CONNECTION_TROUBLESHOOTING.md`。
- 如果 build 成功，工具会启动本地 CLI watcher 并在返回里带出
  `runtime_logs.watch_started/watch_pid/watch_command/local_file/state_file`；MCP tool 不会长时间阻塞等待轮询。
  后续运行时诊断应优先读取 `runtime_logs.local_file`，watcher 健康状态读取
  `runtime_logs.state_file`。

远端 proxy 配置默认是 Maker 本地 MCP 的内部能力，不作为普通 Agent tool 全量暴露。
当前只把 `generate_image`、`batch_generate_images`、`edit_image`、`create_video_task`、
`query_video_task`、`text_to_music`、`text_to_sound_effect`、`batch_sound_effects`、
`text_to_dialogue`、`audition_voices_for_character`、`confirm_character_voice`、
`create_3d_asset`、`generate_test_qrcode`、`add_test_whitelist`、`get_ad_config` 和
`get_debug_feedbacks` 作为白名单公开；
本地 MCP 保留远端 tools 的 input schema、参数语义和成功返回值。当前公开 tools 的完整定义固定在
`src/maker/server/remoteProxyToolSnapshot.json`，description 使用已审核的本地内容，避免远端通用
教程与 Maker 本地确认门、素材落盘和恢复工作流冲突。schema 或白名单变化必须随本地 MCP 版本更新发布。
维护快照时必须使用一个已绑定且可连接远端 Proxy 的 Maker 项目做契约检查：

```bash
npm run maker:proxy-schema:check -- --target-dir <PROJECT_DIR>
npm run maker:proxy-schema:update -- --target-dir <PROJECT_DIR>
npm run maker:proxy-schema:check -- --target-dir <PROJECT_DIR>
```

`check` 逐层比较远端 input schema（包括参数 description）与本地快照，只忽略 `target_dir`、首次二维码
方向等本地私有字段；tool 顶层 description 使用审核过的本地文案，不参与远端 schema 比较。
`update` 保留远端 schema、注入本地私有字段并复用审核过的公开 description。
生成后必须 review diff，不能把远端 schema 漂移静默带入发布。
内部配置内容等价于测试脚本中的：

本地 Maker MCP 会对生成类 tools 做客户端素材落地，并把本地生成素材到远端 URL 的映射记录到
`.maker/assets/generated-assets.json`。`generate_image`、`batch_generate_images` 和
`edit_image` 的成功图片会下载到 `assets/image/`，`create_video_task` 和 `query_video_task`
的成功视频会下载到 `assets/video/`，`text_to_music` 的成功音频会下载到 `assets/audio/`。
`text_to_sound_effect` 和 `batch_sound_effects` 会把音效保存到 `assets/audio/sfx/`，
`text_to_dialogue` 会把角色配音保存到 `assets/audio/voice/`，并在后续调用中自动复用
已确认的本地音色。音频工具使用固定路由：`text_to_sound_effect` 和
`batch_sound_effects` 固定使用豆包 Seed Audio，单项近似目标时长大于 0 且不超过 120 秒；
`text_to_dialogue`、`audition_voices_for_character` 和 `confirm_character_voice` 固定使用
ElevenLabs，对话使用 Eleven v3 的 `stability` 与表演标签，角色试听使用 Voice Design 的
`candidate_count`（1～3）和至少 100 个字符的 `audition_line`；`text_to_music` 固定使用 Suno。
`AUDIO_PROVIDER` 不再切换这些公开工具的 Provider。历史豆包角色 mapping 会保留，但角色对白、
试听和确认只复用 ElevenLabs mapping；未选中的试听候选是临时资源，仅返回试听 URL，不作为项目资产保存。
本地画布通过 `canvas audio-characters` 查询项目当前的配音路由。`doubao` 路由使用画布音频命令和 `.project/doubao-voices.json`。`legacy` 路由沿用 ElevenLabs 代理，已在豆包档案中登记的角色由画布处理。
`query_video_task` 用于按远端指引刷新视频任务状态、释放已完成任务额度并拿到最终视频结果。
`edit_image` 和 `create_video_task` 调用前会基于映射优先把本地新生成素材路径改写为远端 URL；如果没有远端 URL
但能解析到本地文件，`generate_image` / `batch_generate_images` 的参考图、`edit_image` 的输入图
和参考图，以及 `create_video_task` 的参考图片/视频/音频会被改写成标准 data URL。`text_to_music`
的 `imageUrls`、`videoUrls`、`audioUrls` 禁止 data URL：已有远端 URL 的生成素材会改写成该 URL，
未同步的本地文件会拒绝，不会上传。其他支持的输入形态以远端 tool schema 为准。
`create_3d_asset` 通过 `action=start/query/continue/get_options/post_process` 管理完整 3D
资产生命周期。远端返回的未知字段和审核数据会完整保留；`payload.images` 中可解析的本地图片会
转换为 CDN URL 或标准 data URL 后再转发。local runtime 的 `query` 结果通过 `model_files`
提供模型 URL、目标目录和 `copy` / `extract` 落盘指令；本地代理执行这些指令，将 GLB/FBX
复制到 `assets/model/`，或将 MDL ZIP 解压到指定模型目录，并通过 `local_delivery` 返回实际
可用的本地模型路径。重复查询会复用已经登记且仍存在的本地文件。审核阶段的四视图会下载到
`assets/image/`；必须展示预览并等待用户明确确认，再调用 `action=continue`，本地代理不会自动确认。
`generate_test_qrcode`、`add_test_whitelist` 和 `get_ad_config` 不进入本地素材落地流程，远端结果原样返回。
广告流程总览：确认目标项目 → 获取配置 → 核对远端与本地配置 → 阅读项目 SDK → 实现 → 真机验证。
完整步骤统一见 `maker://ads-integration-guide`。`get_ad_config` 返回的同步路径可能属于远端工作区，
本地代理不写入本机 `@runtime.ad`；请求成功、同步时间或广告开通不代表本机配置已更新或广告可播放。
比较配置时仅排除同步时间戳 `synced_at`，仍核对广告状态、广告位及其它配置字段；仅时间戳不同
不要求回写本地配置。配置缺失、其它字段不一致或无法核验时，暂停广告实现/测试并说明同步缺口，
不猜配置、不自动拉取或覆盖文件。
调用 `generate_test_qrcode` 时，Agent 应先不传方向参数直接调用。本地 MCP 会读取
`.project/project.json`：如果 `taptap_publish.screen_orientation` 已是 `landscape` 或 `portrait`，
直接沿用该值，不再询问用户，也不允许后续输入覆盖。只有该字段从未设置时，才要求 Agent 在单独的
对话轮次让用户选择横屏或竖屏，禁止推断或默认；随后重试并传本地私有参数
`confirmed_screen_orientation=landscape|portrait`。本地 MCP 只在首次缺失时写入该值，参数不转发远端。
二维码已经生成并写入应用身份后，
只有用户明确提供 TapTap `user_id` 时才调用 `add_test_whitelist`，不要猜测账号 ID。
`get_debug_feedbacks` 会拉取线上玩家反馈；当日志或截图可下载时，本地会保存到当前 Maker 项目的
`logs/feed_back/feedback_<id>/`，并在结果里补充 `local_dir`、`local_log_paths`、
`local_screenshot_paths`、`local_download_paths`、`artifacts_downloaded` 和
`artifact_download_errors`。AI/Agent 诊断问题时应优先读取这些返回的本地路径；不要自行猜测
工作盘符或固定目录。只有返回 `local_*` 路径时，才把附件视为已经下载到本机。
主 MCP 的 H5 `get_debug_feedbacks` 仍由 H5 本地 handler 处理，两者不要混用应用选择状态。
新建 Maker 项目主配置缺失时，`get_ad_config` 的本地 preflight 会保持广告能力不可用且不调用远端。
仅在用户明确要求构建、提交或远端 Web 预览时调用 `maker_build_current_directory`；构建成功后本地配置仍可能
缺失，此时直接说明已知限制，不要自动重复构建或重试 `get_ad_config`。
如果 `get_ad_config` 返回缺少 `app_id` 或 `developer_id`，应调用 `generate_test_qrcode`
一次生成测试二维码元数据，再重试 `get_ad_config`；不要为这个恢复流程调用发布类 tools。
`taptap-maker doctor`、`maker://status` 和 `maker_status_lite` 也会在已绑定项目缺少
`.project/project.json` 时输出 `Maker project initialization` / `missing_project_json`。
无论 `.project` 目录是否存在，只要本地主配置尚未就绪，都保持 `not_initialized` 并允许用户显式构建；
目录存在本身不表示配置曾经完整。若实际存在的 `.project/project.json`
已存在但缺少 `app_id` 或 `developer_id`，则输出 `missing_taptap_identity`，提示先调用
`generate_test_qrcode`。
对于 `edit_image`，AI/Agent 调用前应先解析用户提供的图片：拖入/附件图片优先取客户端暴露的本地
文件路径，`assets/image/...` 直接传项目素材路径，只给文件名时先搜索 `assets/image`，无法确认图片
路径或 CDN URL 时应停下来说明缺少参数。

Maker MCP 使用版本化的本地完整定义在首次 `tools/list` 时立即注册全部白名单 proxy tools，不等待 cwd、
Maker 项目绑定、PAT/TapTap token 或远端 proxy 连接。项目定位和鉴权是调用阶段的后置条件；远端
连接不会在运行时替换本地 schema，连接失败也不会从当前会话移除 proxy tools。使用其中某个
tool 时按本地版本携带的 schema 传入支持的参数和素材格式。
`maker_status_lite` 会主动检查 Maker proxy tools 状态；如果 proxy 连接失败，状态中会明确提示
远端 proxy tools 与 build 构建都不可用。用户明确调用 proxy tool 或 build 时，MCP 对连接/握手类
失败默认最多尝试 5 次，每次失败后间隔 30 秒再试；不会无限重试，也不会对远端已返回的业务失败
盲目重复提交。远端 proxy tool 返回 `isError` 时，本地 MCP 会把它作为失败抛出，并尽量输出完整
`remote_result` / server 返回内容，方便排查生图、改图、视频、音乐和后续模型生成问题。

```json
{
  "server": { "url": "<remote-mcp-server-url>" },
  "tenant": {
    "project_path": "<app_id>/workspace",
    "user_id": "<maker-user-id>",
    "project_id": "<app_id>"
  },
  "auth": {
    "kid": "<tap kid>",
    "mac_key": "<tap mac_key>",
    "token_type": "mac",
    "mac_algorithm": "hmac-sha-1"
  },
  "options": { "verbose": true }
}
```

如果内部流程需要写入 `.mcp.json`，会同时把它加入当前项目的 `.git/info/exclude`，避免误提交包含认证信息的本地 MCP 配置。

本地工具会复用同一份 `proxy_cfg` 连接远端 MCP server，并转发到远端 `build` tool。默认不要求用户传参：

- `entry` / `scriptsPath`：用户未指定且本地存在 `scripts/main.lua`、也没有显式多人入口参数时，本地 Maker MCP 默认传 `scriptsPath="scripts"` 和 `entry="main.lua"`，减少远端第一次构建的“入口配置缺失”提示。
- `entry_client` / `entry_server`：用户明确说明是多人游戏或给出入口文件时再传入；传入多人入口后不会自动补单机 `scripts/main.lua`；远端 build 会写入 `project.json` 的 `entry@client` / `entry@server`。首次多人构建传多人入口时，应在同一次调用里传 `multiplayer.enabled=true`，避免首次初始化成禁用多人。
- `multiplayer`：schema 与 `maker-tools` build 工具同步，支持 `enabled`、`max_players`、`background_match`、`match_info` 和 `persistent_world`；远端 build 会写入 `.project/settings.json` 的 `@runtime.multiplayer`。只有用户明确提供配置时才转发；本地缺少 `.project/settings.json` 不能代表远端是单机项目，也不会自动注入 `{ "enabled": false }`。用户明确选择单机时仍可显式传 `enabled=false`，未传字段由远端保留或推断。
- `multiplayer.match_info`：房间制 / 对局制配置，支持 `desc_name`（`free_match` / `free_match_with_ai`）、`player_number`、`immediately_start` 和 `match_timeout`。
- `multiplayer.persistent_world.enabled`：常驻服 / 持续世界配置，用于玩家可加入已运行世界的玩法。
- 如果用户明确说明是多人游戏或给出入口文件，再把对应参数传入。

`.project/settings.json` 是构建关键配置。Maker MCP 现在通过统一的本地项目健康检查入口，
在 `maker://status`、`maker_status_lite`、`maker_build_current_directory` 和
`generate_test_qrcode` 中检查项目结构。规范源配置路径是：

```text
.project/project.json
.project/resources.json
.project/settings.json
```

检查只读取上述固定路径和项目根目录下、内容明确符合 Maker `$schema` 或完整发布字段特征的同名候选文件，不跑 Git、不查网络、不递归扫资源目录、
不执行完整 JSON Schema。初始化状态按具体主配置文件判断，不按 `.project` 目录判断：目录不存在、
空目录、只含音色 mapping/其它本地辅助文件、只含 `resources.json`，或缺少 `project.json` /
`settings.json` 时，都保持 `not_initialized` 且允许显式构建。配置依赖的二维码、广告、测试白名单
和多人设置不自动触发。若 AI 把实际 Maker 配置移动到项目根目录，或写入无法解析、类型错误的
规范配置文件，检查仍会报告错误并在 commit/push 前停止；`dist` 是构建产物，不参与源配置有效性判断。

统一检查仍保留原有 settings 内容校验：`$schema`、`sources`、`build` 必须保持默认构建格式，
线上用户项目的 `sources.*.tag` 必须是 `stable`，`build.asset_ignores` 只要求字段存在，
并允许合法的 `@runtime` 配置。远端首次初始化可能使用任意非空版本字符串或
`project_id` / 发布字段占位符；build/status 模式会提示 warning 并允许远端初始化，
二维码模式仍会拒绝项目身份占位配置；已有有效 App ID 时，不再以新建应用所需的
名称、分类缺失阻断二维码。未创建 App 的项目仍需补齐真实名称与分类。`generate_test_qrcode` 额外要求规范位置的
`.project/project.json`、`.project/settings.json`、`project_id`、入口和有效的 `taptap_publish`；
settings 文件存在但内容错误本身不会阻断二维码生成，缺少 settings 或缺少/损坏 `resources.json`
会阻断二维码流程。`canBuild` 只表示实际存在配置的结构和 JSON 是否可构建，二维码专属的身份或发布字段错误不会把它改为 `no`。修复配置时只恢复构建关键字段，不要为了功能开发裸改 `sources`、
`build.asset_dirs`、`build.output_dir` 等字段。健康检查不会自动写文件；AI 修复时优先从 Git
或完整错位副本恢复，只有在 JSON 仍可解析时才做固定字段级恢复，并保留 `@runtime`、
`asset_ignores` 和未知字段。`resources.json` 的资源分组、`project.json` 的项目身份/入口/版本/
发布元数据不能凭默认值重建。

修复边界要区分“固定字段”和“用户意图”：在用户确认修复且 `settings.json` 仍是 object 时，
可以只补缺失的 `$schema`、`build.output_dir`（`../dist`）、`build.asset_dirs`
（`["../assets", "../scripts"]`）、`build.generate_fs_path`（`true`）和
`build.asset_ignores`（`[]`）。Maker 配置 schema 还为缺失的 `build.assets_7z_threshold`
（`50`）、`preload_include_refs`（`true`）、`trim_remote_refs`（`true`）、
`legacy_binary`（`false`）和 `tags`（`{}`）提供默认值；这些只能在字段缺失时补入，不能
覆盖用户已有的非默认值。`sources.*.tag` 是初始化流程管理的锁定字段，只能从 Git 或完整副本
恢复，不能凭“stable”猜写。`project.json` 的 `entry` 虽有 `main.lua` 默认值，也只有在确认
项目确实使用该入口时才能补；`project_id`、作者/开发者身份、版本、发布信息和
`resources.json` 分组没有可安全推断的默认值。

## 提交和推送约束

已在一个新建的测试游戏项目验证可创建并推送非 `main` 分支。其他项目能否推送以该项目 Git 远端的实际响应为准。用户明确只要求创建或推送指定分支时，使用 Git；可用 `git ls-remote --heads origin "refs/heads/<分支名>"` 核对远端提交。

在已绑定的项目中，常规 Maker 提交、推送和远端构建使用以下工具，提交构建流程只接受本地 `main` 分支。

```text
maker_build_current_directory()
```

这些用户话术都应触发 Maker 提交工具：

```text
帮我提交
帮我提交代码
帮我提交代码到maker
帮我提交代码到taptap制造
帮我提交代码到tap制造
帮我提交代码到tap
提交并推送
push
```

约束：

- 不走本地通用 Git skill 的任务号规则。
- 不因为当前分支是 `main` 就新建功能分支。
- 不要求用户提供 TAP/Jira/飞书任务号。
- AI 代写提交说明时，建议在 `message` 中传入中文标题和正文：标题写清具体改动，空一行后补充原因、影响和实际验证。用户指定的文案或语言优先。详见[游戏项目提交说明](../skills/taptap-maker-local/references/git.md#游戏项目提交说明)。省略该字段时，MCP 仍可根据变更文件自动生成摘要。
- push 被远端拒绝或出现冲突时，不自动建分支；结合原始错误及云端状态诊断，远端提交需要合并时使用 `taptap-maker git sync`，不要把所有 `remote_rejected` 都当成需要同步。
- 提交前检查（`failure.stage=remote_sync`）返回 `branch_not_allowed` 时，MCP 在本地检查分支便已停止，本次远端构建尚未启动。可保留原分支；如需构建，先检查工作区，将所需改动整合到 `main`，再从 `main` 运行 `maker_build_current_directory`。
- 若在实际推送阶段收到 `only refs/heads/main is accepted`，则是该项目远端明确限制了分支。向用户说明远端原始错误。
- 如果失败是 `forbidden_path`，说明本地 commit 包含 Maker 远端 pre-receive hook 禁止提交的路径或目录。不要刷新 PAT；读取 `stderr` 里的 forbidden pattern，保留工作区文件，把这些路径从未推送 commit 中移除，确认 `git status` 不再包含这些路径后重试。
- 如果 commit 已完成但 push 失败，工具必须返回 commit hash、git ahead 状态、失败阶段、exit code、stderr/stdout、错误分类、`push_recovery` 和下一步建议。
- `push_recovery` 必须明确告诉 AI：本地提交已保留但未推送；不要手动执行通用 `git push`；修复原因后直接重试 `maker_build_current_directory`。
- 开发阶段任何 Maker tool 失败都必须暴露具体错误原因，不能只返回“连接断开”或“失败”。

## 环境变量

完整清单、默认值、设置方、兼容变量、插件接入约束和新增规则统一维护在
[Maker MCP 环境变量参考](MAKER_ENVIRONMENT_VARIABLES.md)。不要在其它文档复制环境变量表。

关键边界：独立 Maker MCP 不设置 `TAPTAP_MAKER_DISTRIBUTION`；插件 runtime 必须设置非空分发
标识。任意非空值都表示版本由插件渠道管理，Maker 不执行或提示 npm 包更新。

## CLI 登录联调

测试时优先运行 CLI 登录：

```text
taptap-maker login
taptap-maker apps
taptap-maker init
```

CLI 会按需打开当前环境的 `/pat-tokens?code=<code>`，并轮询
`/api/v1/cli-auth/result?code=<code>`。
兼容入口 `taptap-maker pat set --pat-stdin`、`taptap-maker pat set <PAT>` 和 `--pat PAT`
仅用于 CI 或应急联调；普通本地流程不要引导用户手动复制 PAT。
APP_ID 不应要求用户手动输入，而是通过 `taptap-maker init` 或 `taptap-maker apps` 返回的
app 预览让用户选择。需要创建新项目时，仍使用 `taptap-maker init`：交互列表底部会固定显示
`0. Create a new Maker project`，输入 `0` 或 `new` 后填写项目名称；非交互联调可运行
`taptap-maker init --create --name "my-local-game"`，CLI 会向 Maker API 创建 `gameType=sce` 的项目。
创建或选择项目并 checkout 成功后，CLI 会在本地补齐 `assets/image`、`assets/sprites`、
`assets/video`、`assets/audio` 和 `scripts` 基础目录。
普通初始化或 clone 远端项目时，先展示 app 列表并让用户选择；创建新项目时再使用 `--create`。
当前目录已经绑定 Maker 项目时，不允许在同一目录创建并覆盖绑定；请切换到一个新的独立目录再运行
`taptap-maker init`。

CLI app 列表行为：账号 app 很多时，文本输出默认按最近活跃排序展示前 40 个和总数。
`taptap-maker init` 交互中输入 `all` 一次性展开全部 app 再选择；创建新项目入口
`0. Create a new Maker project` 不参与裁剪，始终在列表底部显示。命令行单独查看时使用
`taptap-maker apps --all` 直接列出全部。普通文本列表只展示名称、id 和最后活跃时间，
便于人类阅读；完整机器可读字段使用 `taptap-maker apps --json`，给 AI / 脚本解析。

MCP status 行为：`maker://status` 和 `maker_status_lite` 的 app 预览默认最多展示 40 个 app；
超过 40 个时提示用户可以选择显示全部，并引导运行 `taptap-maker apps --json` 查看全部 app；
40 个以内直接显示全部。

如果当前目录已经绑定 Maker 项目，app 列表只用于确认账号下有哪些项目；继续在当前绑定项目上提交、构建或检查状态，不要要求用户重新选择 clone。

clone/push 默认使用内置 Maker 服务配置。内部联调需要临时覆盖 endpoint 时可设置：

```text
TAPTAP_MAKER_API_BASE=<maker-api-base-url>
TAPTAP_MAKER_PAT_URL=<maker-pat-url>
TAPTAP_MAKER_TAP_TOKEN_URL=<maker-taptap-token-url>
TAPTAP_MAKER_GIT_BASE=<maker-git-base-url>
```

兼容写法 `taptap-maker pat set <PAT>` 和 `--pat PAT` 仍可用，但 PAT 会出现在
`ps` 进程列表、shell history 或进程审计日志中；仅在确认风险的自动化场景使用。

clone 成功后会写：

```text
<current-directory>/.maker-mcp/config.json
```

然后可以用 CLI 或 MCP 状态验证 cwd 识别：

```text
taptap-maker doctor
maker://status
```

## Proxy 生命周期与多项目并行

Maker MCP 为每个活动项目维护一个 embedded proxy 连接。多个本地项目可以同时开发，连接、
工具缓存、环境和授权上下文按项目隔离；一个项目远端断线时只自动恢复该项目，不需要重新
安装或重启 Maker MCP。同项目认证或环境变化时，新连接立即接管，旧连接在已开始的请求
结束后关闭，避免中断正在执行的构建或远端工具。发布新包版本或修改本地 proxy 工具白名单/schema 后，
需要重新连接本地 MCP 以加载新的本地定义。proxy tools 不依赖运行时 `tools/list_changed` 刷新。
runtime-log watcher 保留独立的轮询连接生命周期。

## 当前边界

- 远端 MCP tools 所需的 Tap token 默认由 Maker PAT 获取并缓存。
- `maker_build_current_directory` 会在当前目录创建 commit、push，并在 push 成功后继续远端 build；push 失败时不会构建云端旧版本。
- 运行时日志不作为本地公开 MCP tool 暴露；持续获取日志的循环、日志清理和错误分析流程使用
  `taptap-maker logs watch --reset --interval 5s` 与 skill 编排。
- 云端 SCE MCP proxy 转发仍需要本地已有 Tap auth；后续可接入 PAT 换 Tap token 的后端接口。
