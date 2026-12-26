# Maker 本地窗口预览

本地预览优先使用官方 Runtime 直接加载项目原目录，不提交、不上传、不远端构建，
也不要求安装引擎源码。缺配置、联机/server、声明公共来源或非默认资源/构建规则的项目使用
随包 ProjectBuilder 在受管理副本生成本轮产物。Windows 原目录存在 `dist/latest.json`
时也走准备链路，防止 Runtime 加载旧产物；不删除或覆盖原项目 dist。
公共资源由 manifest 加载链路下载和缓存，首次可能下载公共整包。

仅有 .meta、默认全量资源组、空预加载列表或常规 build 输出字段不会触发复制。
需要准备产物时，固定使用项目内 `.maker-preview/source`；所有预览入口和验证重试共用这一份。
准备阶段采用零拷贝机制：不复制原项目 `scripts/` 和 `assets/`，仅同步轻量的 `.project/` 与 `i18n/`，自动补齐的 `.meta` 重定向到 `.maker-preview/source/.build/meta-overlay/`，并在 `dist/asset-map.json` 记录资产映射；未改动项目文件时基于指纹直接复用已有产物，不修改原项目目录、用户 dist、Git 或缓存自身。
准备失败不启动 Runtime，不使用上次产物；刷新先等待旧 Runtime 退出，显式 prepare 拒绝活动预览。
Builder 复用已有 Python 子进程回收机制；启动前写入 .cleanup-unverified，确认回收后移除。
中断后标记仍在时，下一轮和清理按钮均保留副本；须确认构建进程已退出后才能移除该标记。
首次准备将 /.maker-preview/ 追加到项目 .gitignore；已被跟踪、归属异常或包含链接的缓存拒绝覆盖。
该排除规则随项目提交，避免本地副本进入远端构建。清理仅删除已确认归属的副本，不删除源码。
日志、截图和报告仍按轮次保存，历史记录不再携带源码副本；source_directory 指向最新准备结果，
不是该历史轮次的永久快照。不额外迁移或批量删除旧用户目录副本；原有历史保留规则继续生效，
也可在控制台显式清理。

Runtime 按本机安装并由所有 Maker 项目共用，安装记录和新下载版本保存在
`~/.taptap-maker/runtime/`。用户目录的项目哈希下保留会话证据、准备日志和运行下载缓存，
新的项目副本及构建产物固定在原项目的 `.maker-preview/source`。
升级前已经安装在项目哈希目录中的有效 Runtime 会自动登记为本机 Runtime，不重复下载，
也不会移动或删除可能仍在使用的旧文件。

控制台服务通过共用定时检查器（`PeriodicChecks`）在启动时及每 30 分钟检查一次当前平台的
桌面与 Web Runtime 发布清单（后台检查不刷新控制台活跃时间，不影响空闲自动退出）。总览和
「构建与测试」显示已安装 Runtime 的版本，旧包使用其构建号。发现可更新版本时，停止当前项目
预览后可点击「更新 Runtime」，用户确认后才下载。桌面与 Web Runtime 均使用纯 Node 流式下载，
采用 60 秒无数据停滞超时 + 30 分钟总上限、实时回报下载进度，并对大包启用 HTTP `Range` 断点
续传（临时分片保存在 `downloads/`，中断或超时后重试自动续传）；校验归档 SHA-256 并安全解压
后登记，清单检查失败时已有 Runtime 仍可用于预览。

安装完成和每次启动已登记 Runtime 前，Maker 会补齐 `Data/LuaScripts`、`Data/Fonts`、
`CoreData` 和 `Res/Fonts`。中文兜底字体放在引擎实际挂载的
`Res/Fonts/MiSans-Regular.ttf`，优先复用旧 `Data/Fonts` 中的字体，否则从 macOS 或 Windows
系统字体中复制。已有同名字体不会被覆盖；找不到可用字体时预览仍可启动，但会返回警告。
这是本机 Runtime 的通用兜底，不会把任一项目的字体复制进共享 Runtime。各项目自己的字体仍放在
项目 `assets/Fonts`，直读项目从原目录加载，需要构建的项目通过受管理预览副本加载。
显式 `--runtime` 指向的外部 Runtime 不会被自动修改。

## 桌面玩家登录模式

`production` 项目（`.project/project.json` 含有效 `p_*` 或 `m_*` 引擎项目 ID）可在默认桌面免登录之外，显式启用桌面玩家登录预览：

- 控制台：首次默认桌面免登录；点击「本地预览」右侧下拉箭头可在紧凑弹层中选择「运行位置（本地桌面 / Web 浏览器）」与「玩家身份」。**当前控制台的「玩家登录」选项已暂时禁用**（历史记住的 `player` 偏好会自动回退为免登录），待后续云存档方案优化后再开放；CLI 入口仍保留。
- CLI / AI 入口：
  - `taptap-maker preview start --player --target-dir <PROJECT> --json`（或 `--auth player`）：由控制台托管启动，支持 `status` / `refresh` / `logs` / `stop` 与模式切换。
  - `taptap-maker preview run --player --target-dir <PROJECT> --json [--duration-ms 1000..600000]`：前台 Agent 托管，结束自动退出。
  - `taptap-maker preview player --target-dir <PROJECT> --json`：前台便捷入口，未传 `--duration-ms` 时等待窗口关闭或 Ctrl+C。
- 边界与说明：使用国内生产入口旧别名 `e.production.spark.xd.com` 与 `-tag=debug` 存档，沿用 Runtime 自身玩家登录缓存或 TapTap 扫码（不使用开发者 PAT 冒充玩家）；仅保留脱敏后的 `[lua]` 日志。多人项目在玩家登录模式下走线上大厅正常匹配（不传直连测试房参数）；本地有未提交的服务器代码修改时，控制台会提示需推送并远端构建后才会生效。

## Web Runtime 预览（显式指定）

单机与多人项目均可通过显式指定启用浏览器 Web Runtime 预览（默认仍为桌面免登录，不把 Web 设为默认）：

- 控制台：在「本地预览」右侧展开弹层，将「运行位置」选为「Web 浏览器」并选择「免登录」或「玩家登录」；首次使用时自动引导安装本机共享 Web Runtime（约 46 MB，保存在 `~/.taptap-maker/web-runtime/`，与桌面 Runtime 同级管理、保留最近 2 版、自动检查版本与外壳更新），总览页「本地 Runtime」卡片可一键切换查看并安装/更新桌面或 Web Runtime。
- Web 预览启动时，新标签页显示准备状态，Runtime 就绪后自动跳转。如果浏览器拦截自动打开，可在「本地预览」点击「打开 Web 预览」。启动失败或暂时查不到任务状态时，控制台关闭等待页并保留诊断信息。
- CLI / AI 入口：
  - `taptap-maker preview install --web [--update] --target-dir <PROJECT> --json`：安装或更新本机共享 Web Runtime（多/单线程 WASM + 播放器外壳，Safari 所需的 `UrhoXRuntime.data` 按需单飞懒缓存）。
  - `taptap-maker preview start --web [--player] --target-dir <PROJECT> --json`（或 `--target web --auth guest|player`）：由控制台托管启动并返回 `preview_url`，支持 `status` / `refresh` / `stop` 与桌面/Web 互切。
  - `taptap-maker preview run --web [--player] --target-dir <PROJECT> --json`：前台 Agent 托管 Web 资产服务，退出自动回收。
  - `taptap-maker preview web [--player] [--no-open] --target-dir <PROJECT> [--json]`：前台便捷入口。
- 隔离与边界：每个项目绑定独立稳定的 `http://maker-<sha256[:24]>.localhost:<port>/` 源（隔离浏览器 `localStorage` 会话），仅放行本轮 prepare 客户端 manifest 白名单文件与本地共享 Web Runtime 资产；默认通道的 `engine-<hash>.json` 在响应内存中自动重定向到本机 `/web-runtime/engine/`，不改写原工程与引擎文件。免登录模式单机预置 `-skip_login`，多人项目自动申请线上测试房并透传 `directConnectParams`；玩家模式走生产旧别名 `e.production.spark.xd.com` + `debug` 云档（多人项目走线上大厅正常匹配）。改动本地客户端 Lua 后须执行 `preview refresh` 重新 prepare 再刷新标签页；服务器代码修改需推送并远端构建后生效。

## 使用

用户明确指定本机编译入口时，所有诊断与验收都使用该入口，不自动改用插件或全局 CLI。
Shell 执行本机 CLI 不会切换会话中的 MCP 连接；验证 MCP 工具时需另核对该连接的实际入口。
Runtime 是独立产物，核对每轮 invocation.json 的 executable，不能用 MCP 版本推断引擎版本。

`<PROJECT>` 为已绑定 Maker 游戏的绝对目录。插件用户使用当前插件内 CLI。

```sh
taptap-maker preview install --target-dir <PROJECT> --json
taptap-maker preview install --update --target-dir <PROJECT> --json
taptap-maker preview status --target-dir <PROJECT> --json
taptap-maker preview start --target-dir <PROJECT> --json
taptap-maker preview refresh --target-dir <PROJECT> --json
taptap-maker preview logs --target-dir <PROJECT> --json
taptap-maker preview logs --target-dir <PROJECT> --tail --json
taptap-maker preview check --target-dir <PROJECT> --json
taptap-maker preview stop --target-dir <PROJECT> --json
```

桌面 Runtime 安装与更新直接由 Node 原生流式下载（支持 `Range` 断点续传与 60 秒停滞超时），
不再要求本地预装 Python 或 `curl`；已有 Runtime 也可在 run 或 validate 时传
`--runtime <绝对可执行文件路径>`。start/refresh 根据项目加载需求选择原目录或自动 prepare；
单独排查产物可运行 `preview prepare --target-dir <PROJECT> --json`。
新项目缺少 `.project` 配置时，prepare 仅在受管理副本补齐 project/resources/settings，
无需先远端构建或生成二维码。入口缺省 `scripts/main.lua`，不存在时明确提示；
缺省版本 `1.0.0`，资源扫描 scripts/assets，公共来源使用官方 stable 配置；`urhox-libs` 使用 `next`，
与首次远端构建为新项目选择的版本一致。
临时项目标识优先使用本地绑定 ID，临时作者标识为 `local-preview`，不代表 TapTap 平台身份。
已有配置及资源元数据保持优先；配置损坏不以默认值掩盖。
不支持 JSONC/旧根目录配置或外部 `asset_dirs`。

安装器的 stdin 仅用于取消通知；下载等子进程默认使用空输入，不继承取消管道，避免 Windows
子进程卡住或争用取消信号。超时与取消必须等待本轮子进程回收，未确认回收时保留失败状态。

刷新会先关闭旧窗口，重新读取原项目并启动，丢失内存状态；新项目 prepare 失败不启动
Runtime，也不运行旧 dist。
停止或手动关闭后不自动复活。`process_alive=true` 只证明进程存活，`check` 不代表玩法通过。
停止标记只针对读取并核验过的 session 与 owner；旧会话的停止请求不会取消并发的新预览。
没有已登记会话时，stop 不创建可影响后续启动的标记；启动前探测由发起任务的取消信号中止。
桌面常驻窗口的即时截图、输入脚本、Server/云模拟和游戏存档隔离尚不支持，停止也不保证保存游戏。
`run-lua-validate` 的一次性验证使用下方独立入口。

## run-lua-validate 本地接入

验证方法、报告判读、视觉检查及修复复测沿用 UrhoX ai-dev-kit 的 `run-lua-validate` Skill。
Maker 负责本地执行适配：复用预览的 Runtime 安装、项目分类、准备与资源加载，收集本轮证据。
单机项目沿用 Skill 的本地 Validate；联网/server 项目使用 Maker 的显式 `--network` 路径，
申请测试服并让本地客户端通过 WebSocket 直连。不修改引擎、不提交或远端构建、不改写游戏代码和发布配置。

插件用户使用 `taptap-maker-local` 指定的当前插件 CLI；不要切换另一份全局 CLI。
先执行 `preview status`，有活动预览须经用户同意停止，验证不会自动接管窗口。
若上次验证命令异常退出，启动检查仍会读取遗留验证记录；Runtime 存活、创建结果未知或
记录无法核验时，拒绝新的 validate/start/run，并提示核对对应记录和进程，不自动停止或接管。
启动安全检查会核验全部验证记录，不受控制台历史列表的 5000 轮显示上限影响；
已完成的记录不会仅因数量多而阻断启动。
Skill 缺失时通过当前渠道执行 `dev-kit update`；Runtime 缺失用 `preview install`。
Skill 分发由 UrhoX ai-dev-kit 维护。Maker 在安装 Skill 及执行验证时，若检测到本机规则仍
排除 `run-lua-validate`，先通过 stderr 提示，再仅移除当前平台的该项；其它平台、其它
排除项和原 Skill 正文不变，结果中的 `warnings` 保留处理信息。已开放时不改文件。
若旧安装器已删除原 Skill 文件，明确提示通过当前渠道执行 `dev-kit update` 恢复；
即使过滤配置不存在或已解除排除，也会独立检查原 Skill 是否缺失；
不会把修正名单当作 Skill 已安装，不自动下载升级。配置损坏或不可写时保留告警，
不因此阻断 Runtime 验证。
本地调用映射由 `taptap-maker-local` 和项目 Maker 指引提供。
准备副本失败或 Runtime 创建失败时，验证结果返回 `runtime_started: false` 和
`failure_stage: preparation | runtime_start`，保留原始错误，不追加尚不应存在的报告/截图缺失
错误。`.cleanup-unverified` 仍阻止准备，不自动删除；资源索引失败会附带首条脱敏来源诊断。
用户请求 Validate 但 AI 尚不可用该 Skill 时，由 AI 按 `taptap-maker-local` 先检查本地
`skills/` 或 `.installer/skills/` 原文件，告知并解除当前平台排除，再运行项目原安装脚本。
旧安装器未提供 Codex `.agents/skills` 时，AI 仅补齐该 Skill 的完整目录，不覆盖已有文件；
确认安装文件可读后读取原 Skill 执行。仅原文件缺失才引导更新 ai-dev-kit。
此引导不新增安装命令；`preview validate` 本身仍只修正过滤规则，不负责安装 Skill。

以下为独立调用示例，不是一段顺序运行的脚本；项目参数使用绝对路径：

```sh
taptap-maker preview validate --target-dir "/absolute/game" --json
taptap-maker preview validate --target-dir "/absolute/network-game" --network --json
taptap-maker preview validate --target-dir "/absolute/game" --mode both --screenshot-frame 600 --json
taptap-maker preview validate --target-dir "/absolute/game" --validate-test check.lua --json
```

联网项目必须显式传 `--network`。不传时不会启动 Runtime，返回 `UNSUPPORTED` 并提示使用该路径；
传入后会沿用联网预览的 PAT 鉴权、测试服分配和 `directConnectParams`，测试服服务端运行已提交的
远端构建版本，本地 server 修改不会自动生效。该流程会产生真实测试服存档等业务副作用，且验证结果
只代表本地客户端在测试服上的运行结果，不能单独证明服务端源码已通过。鉴权、测试版本、连接信息
或 Runtime 网络能力缺失时直接失败，不降级为单机。

| 本地参数                                      | 对应原有 Skill / Runtime 能力                                                        |
| --------------------------------------------- | ------------------------------------------------------------------------------------ |
| `--mode validate`（默认）                     | headless 运行，取得原始 JSON 报告与日志                                              |
| `--mode screenshot` / `both`                  | 渲染截图 / 同时取得报告；macOS、Windows 需要桌面渲染环境                             |
| `--screenshot-frame N`                        | 原有 `-screenshot-frame`；截图时必须选择，无固定截图帧                               |
| `--validate-frames N`                         | 验证帧数，默认 60；both 默认截图帧 + 80，至少预留 3 帧回读时间                       |
| `--validate-timeout S`                        | 秒数 1–580，逻辑默认 45、截图默认 100；进程预算再加 20 秒                            |
| `--validate-test check.lua`                   | 加载 `scripts/` 下已有断言脚本，使用原有 `V` helpers，不生成断言                     |
| `--entry state.lua`                           | 选择 `scripts/` 下受控测试入口；manifest 项目只调整受管理副本的入口                  |
| `--width W --height H`                        | 本轮尺寸 100–4096，默认复用预览窗口设置，不保存或改发布配置                          |
| `--validate-spike-threshold MS` / `--nosound` | 原有帧耗时阈值 / 静音选项，仅显式传入时启用                                          |
| `--output-dir /absolute/acceptance`           | 每轮结束将证据复制到该目录下独立的 run ID 子目录；须在受管理预览缓存之外，不自动清理 |

600 只是示例，不保证加载完成。截图数量、受控状态和拼图仍由 Skill/Agent 决定；
每轮重新启动 Runtime，不是同一窗口连续抓帧。按原 Skill 生成临时测试脚本后，可用
`--entry` 选择入口；验证命令不会改写脚本，测试结束后由 Agent 清理临时文件。

CLI 返回 `report`、`exit_code`、`exit_signal`、`artifacts`、`log_path`、`invocation_path` 和
`evidence_directory`。`COMPLETED/ok:true` 只表示执行和证据收集完成，不是游戏 PASS。
按原 Skill 读取原始报告与日志、打开每张 PNG、修复后复测；MCP 不复制噪音过滤或游戏判级规则。
有效 FAIL 报告和 Runtime exit 1 可完成收集，异常退出、取消、超时、无效或缺失产物不能完成。
判读时区分：COMPLETED 是证据收集完成；report.result=PASS 是引擎本轮运行检查结果；
test_result=NOT_RUN 表示引擎断言未执行，普通 Lua assert 的日志计数不属于 test_assertions。
明确传入 --validate-test 却没有执行时，CLI 会报失败；未请求断言时不把 NOT_RUN 自动判为游戏故障。
scene_stalled/update_defined 需结合入口判断，纯 UI 或事件驱动程序不能仅凭没有 Scene/Update 判失败。
受控入口按项目原 run-lua-validate 指引编写，保留实际生命周期与更新回调，检查是否确实驱动了界面。
不要机械补调 Start/HandleUpdate：原入口已订阅更新时可能造成双重执行；测试包装遗漏应修测试入口。
备用 Runtime 缺启动资源或 Validate/validate_helpers.lua，与项目 Skill 文件缺失是不同问题。
前者检查该 Runtime 安装和资源搜索路径，后者按 ai-dev-kit 指引修复；不能给游戏补引擎资源或过滤 FAIL。
报告与截图独立收集，失败仍保留已取得的部分证据。
运行日志写入失败同样属于采集失败，不得返回 `COMPLETED`；已有报告、截图及正常回收流程保留。

不依赖 `-screenshot-after-start` 或新增引擎协议，不要求 Computer Use 截屏。
无 PNG 时检查日志、文件权限和桌面环境，不凭一条 captured 日志判成功或断言版本过旧；
确认缺少能力后才按当前渠道升级 Runtime。不自动换引擎，
不对缺产物、崩溃、超时、取消或进程归属未知自动重试，不影响正常预览入口。

截图完成后，Maker 检查 PNG 像素及本轮引擎 Bootstrap 日志的截图时序。
接近全黑/透明（至少 99.9% 像素 RGB 均不超过 3，或近乎透明），
或截图时已观察到 Bootstrap 开始但尚未完成，标为 `screenshot_assessment.status=NOT_READY`，
本轮 PNG 保留但不作为有效视觉证据；不修改原始游戏报告。
仅本轮进程及证据收集正常、且没有实际运行错误时，等待 3 秒后用更晚的截图帧重新启动验证，
仅单机模式最多自动重试 2 次；联网模式保留证据并停止，避免重新分配测试服和重复业务操作，
检查证据后须明确请求才能再次运行。后续截图帧参考已观察到的加载完成帧，并增大原截图帧；
both 模式同时延长验证帧数，不改变入口或断言。未显式指定超时时，重试按帧数比例增加预算，
最多 580 秒；显式 `--validate-timeout` 保持不变。按上一轮 Runtime 实际耗时估算后续所需时间，
若已达到预算则不启动重试，保留证据并提示调整超时；估算不保证下一轮的加载速度。
每次尝试都有独立 run ID、日志、JSON、PNG，
`attempt_run_ids` 关联实际尝试，最终命令结果对应最后一轮；显式归档保留每轮证据。
耗尽重试仍未就绪则明确失败，不把黑屏当成成功。取消重试等待不再启动 Runtime。

自动检查不是任意游戏 loading 的视觉识别：非黑画面仅返回 `REVIEW_REQUIRED`，必须由 Agent
打开每张 PNG 确认。若仍是游戏自己的 loading，等待 3 秒、选更晚截图帧并合理调整验证帧数与超时，
再运行同一入口；不能仅等待后重复同一个过早帧。重复无进展或存在真实错误时先排查，
不得无限重试或宣称截图一定有效。正常黑色场景可由 Agent 选择明确可见的受控入口验收。

### 本地多轮验证与过程可见性

Agent 根据验收目标决定入口、断言、截图时机和轮数，顺序重复调用同一命令即可；
不固定“一张图”或限制为几轮，也不新增批量测试框架。每轮重新启动 Runtime，
桌面常驻窗口不支持连续抓帧。大量截图应按状态选择代表性画面检查，不把数量当作覆盖率。

CLI 在准备开始前向 stderr 输出 `validation.started`，包含 `run_id`、`evidence_directory`、
`log_path`、`invocation_path`。可在命令运行中读取该目录的 `run.json` 和日志尾部，
不必等最终 stdout JSON，也不应为了轮询进度再启动 Runtime。记录覆盖准备、启动、运行、
完成；早期失败也会留档。进程意外退出、缺少最终记录时展示“结果待确认”，不能判为 PASS。

控制台“构建与测试 → 日志 → Validate”只读取这些文件，控制台未启动也不影响验证。
多轮按时间倒序列表展示调用参数、准备日志、合并的 stdout/stderr/Lua 日志、JSON 报告和 PNG，最新结果在最上面，
日志/JSON 缩起显示最多 3 行、小图可打开原图；向下滚动加载更早记录，不使用轮次下拉框。
执行收集结果与游戏报告结果分别展示。控制台不代替 Agent 看图，也不记录 Agent 内部推理。

证据位于 Maker user home 的 `preview/<项目 realpath 哈希>/validation/<run ID>/`，
独立于普通预览的最近几轮清理。每项目保留最近 3 次已结束验证，每轮结束执行清理，
不再按 7 天或 24 小时间隔保留。只清理超出次数且确认不再使用的记录。清理时间存于该项目 `validation/cleanup.json`，
重启 MCP 后仍有效；清理失败不更新时间，只告警、不改变验证结果。
不设后台定时任务、不联动控制台启动或关闭、不扫描其它项目。
活跃或进程归属未知的记录不自动删除。单项目超过 5 GiB 只告警，不为满足配额删除保留范围内的证据。
验收材料需长期保留时指定 `--output-dir`，结果中的 `archive_directory` 表示实际归档位置；
归档目录必须在用户目录 preview 缓存及当前项目 `.maker-preview` 之外，链接路径按实际位置检查。
归档包含调用参数、日志、原始报告、截图和最终结果，不包含准备副本源码。
归档结果中的证据路径指向归档副本，不随缓存到期失效；实际执行过的调用参数保持原样。
清理过程产生的最终告警也写入归档结果。
归档失败仍保留本机缓存并明确报错。显式归档目录不参与自动清理。

## 联网项目

如果显式设置了 `entry@server`，同时将 `@runtime.multiplayer.enabled` 设为 `false`，预览会在准备
阶段之前报告源配置冲突。按项目的实际运行方式启用联机或移除服务端入口后再试。

启动 Runtime 前，Maker 先分类项目：

- 标准配置且没有联机/server 特征、公共来源、非默认资源/构建规则和 Windows dist 冲突的项目：
  直接使用原项目目录，不复制、不 prepare。其它单机项目保留 manifest 准备链路；
  不另写资源依赖解析器，也不把需要资源索引的单机项目误当成联网项目。
- `@runtime.multiplayer`、`@runtime.max_players`、持久世界配置，或
  `entry@server`、`scripts/server_main.lua`、`scripts/server.lua`：进入受管理副本，
  先生成本轮 client manifest，再申请测试服。
- 缺少标准配置的新项目：进入受管理副本，仅在副本补齐默认配置；如果同时发现 server 入口，
  仍按联机/server 项目处理，不能伪装成单机项目。

联网项目启动/刷新时，Maker 使用已有 PAT 登录线上入口，为当前游戏申请测试服，再让原版
Runtime 以 `skip_login + directConnectParams` 通过 WebSocket 网关直连，无需扫码。
这些流程都不会提交、上传或远端构建代码。

需要联网能力时，项目必须存在有效 Maker 登录，以及本地准备副本中的 `dist/latest.json`
指向已提交构建的测试版本；缺少登录时运行 `taptap-maker login`。标准联机/server 项目
每次启动都会重新准备并校验 manifest，缺少构建产物、项目 ID 或配置时直接失败，不会静默
启动离线窗口。
**服务端运行远端已构建版本，本地 server 代码修改需提交构建后才生效。**
申请游戏沿用引擎多开调试接口的 `test` 标签，不连接正式服；刷新会申请新的测试游戏，
不是恢复原房间或加入已有房间。测试服中的存档等真实业务副作用不作隔离。

鉴权失败、测试版本不存在、超时或连接信息无效时明确失败，不静默降级为单机；
申请结果未知时不自动重试。PAT/MAC 凭证不传入 Runtime、不写入预览状态或日志，
Runtime 参数仅携带用户标识和测试服路由。停止只关闭本地 Runtime，
测试游戏的回收遵循远端服务自身规则。
已在 macOS 验证服务端房间信息与玩家资料回包；Windows 共用此链路，仍需实机验收。

## 预览窗口

控制台“构建与测试”的本地预览区提供 16:9（960×540）、21:9（1260×540）和
4:3（1024×768）预设，也支持宽高各 100–4096 的自定义整数尺寸。
未保存过窗口设置时默认使用 1920×1080 自定义尺寸；已有保存设置不变。
方向默认跟随项目 `taptap_publish.screen_orientation`，未配置时使用横屏；
无论项目配置如何，都可以手动切换横屏或竖屏，竖屏交换长短边。
这些值是 Runtime 窗口尺寸，不模拟设备 DPR、触控或安全区域。

点击“保存设置”后按项目保存在 Maker 本机预览目录的 `window.json`，不修改项目发布配置；
切换预设保留自定义尺寸。CLI 启动/刷新也使用该设置。保存不会重启运行中的游戏，
需要显式刷新才应用，刷新仍会丢失游戏内存状态；页面区分已保存尺寸和本轮运行尺寸。

## 平台与排障

### Node 来源与 Windows 启动排查

Maker 启动本地预览时优先复用当前宿主进程的 Node.js；只有宿主 Node 不可用时才回退到系统
Node.js。系统 Node 本身不是失败证据，不要仅因为路径来自系统或 WorkBuddy 之外就要求用户切换
Node、修改 PATH 或重装环境。

正常路径只用 Node 启动 Runtime，不调用 WMI/CIM、隐藏 PowerShell 或 EncodedCommand。

```text
AI 调试 -> 前台 Node 会话 -> Runtime -> 收集日志 -> 停止本轮游戏
用户预览 -> 控制台 Node -> Runtime -> 用户关闭或停止 -> 清理本轮资源
```

- 调试：`preview run --target-dir <项目> --json` 在前台持有游戏。stderr 的
  `preview.started` 事件提供会话信息；其它 CLI 可按 session 查询 logs/status/check 或 stop。
  默认最多运行 10 分钟，`--duration-ms 1000..600000` 可指定较短的冒烟测试。
  结束时 stdout 返回最终状态和日志摘要，不把会话 JSON 当作游戏断言通过。
- 用户预览：`preview start` 自动连接或直接启动同版本控制台，经已有项目任务接口发起预览。
  `console open` 打开页面后点击预览也走同一流程。无需先手动启动 Host。
  请求 CLI 结束后游戏继续由控制台管理；不承诺退出整个 IDE 后仍能保活。
  需要独立于整个 IDE 时，可由用户在外部终端运行可选的 `console serve`。
- 两入口在各自 Node 进程内复用 PreviewSession、资源准备和日志代码，不再启动预览 CLI
  或独立 supervisor 子进程。保留兼容字段 `supervisor_pid`，其值现在是持有会话的 Node PID。
- Web 资产服务由宿主进程直接提供。对于遗留的 `running` 或 `failed` 会话，控制通道不可达时，
  仅当会话与同轮结果的身份一致、均明确为 Web、没有独立 Runtime PID 或待启动标记，
  且确认宿主 PID 不存在时，才允许显式重新启动。缺少同轮结果、PID 仍存在或无权查询时保持保护。
  桌面预览仍需分别确认宿主与 Runtime 退出。状态查询不改写旧记录，也不终止进程。
- Runtime 明确使用 `shell:false`、`detached:false`；Windows 环境变量使用白名单。
  正常退出等待 Runtime 结束。Windows 强杀清理利用 Node/libuv 对非 detached 子进程的
  Job 管理，并需实机验收；不新增 breakaway、WMI 或按进程名清理的兜底。
- `logs` 合并 stdout/stderr 与本轮 Runtime 公布的 Lua 日志。Lua 文件只允许来自当前
  Runtime 的固定 logs/lua 目录，校验文件身份、拒绝链接、有界增量读取，不扫描其它项目日志。
- 桌面常驻预览的即时截图、输入注入、游戏断言 JSON 协议仍未实现，必须明确返回不支持或 UNDETERMINED。
  一次性报告和截图使用 `preview validate`，不能把常驻会话状态当成验证报告。
  游戏加载、画面和业务正确性不能用进程存活代替。
- 只有显式 `--legacy-wmi` 使用旧后台入口；正常失败不自动重试。先区分创建失败、
  Runtime 自行退出、主动停止及宿主回收，不因空日志就断言杀软拦截。
- 后台进程已登记控制端点、但在启动完成前退出时，只有明确确认 supervisor 已退出，且
  Runtime 尚未尝试创建或已记录的 Runtime 也已退出，才允许重新启动。创建 Runtime 前先持久化
  启动意图，拿到 PID 后立即登记；如果中断发生在这两步之间，结果未知，不自动清理或重复启动。
  存活、权限未知以及缺少新阶段标记的旧版启动记录仍保持保护，不按 PID 为零直接删除会话。
  此恢复机制不绕过安全软件；需先由用户解决外部拦截。
  已发布端点但创建结果未知的 starting 记录，在确认早于本次系统启动至少一分钟、且已记录
  的 supervisor/Runtime PID 均不存在后，也允许显式重新启动。权限未知或 PID 仍存活时不回收。
- Runtime 创建后的 PID 登记或运行状态写入失败，会停止本轮持有句柄的子进程。退出后的状态
  写入再次失败不会阻断退出等待和映射清理；无法确认子进程退出则保留资源并报告清理未确认，
  不把失败伪装成成功停止。

- 直读项目在项目根目录启动 Runtime，使用 `<入口> -tapcode_dir=<项目根目录>
-skip_login`；不复制项目、不创建 junction 或软链接。需要准备的项目使用受管理副本，
  默认配置只写入副本。preflight 的 preparation_reason 说明本轮分流依据。

- 符合直读条件的单机项目在 macOS 和 Windows 都由 Runtime 直接读取原项目目录。
- 所有需要 prepare 的项目在 Windows/macOS 均使用受管理副本生成的 client manifest 和受保护的
  loopback asset server，通过 game_url 加载；不按平台或单机/联机选择不同资源加载方式。
  单机只加载资源，不申请测试服。准备路径不再依赖 Windows Runtime 对 tapcode_dir 的
  manifest 支持。仅挂载松散 scripts/assets 的 Runtime 会找不到生成的 settings.json，
  即使 WebSocket 已连接也可能返回 IsNetworkMode=false。两种平台都不使用 junction、
  软链接或 `subst`，不会改写游戏原目录。
- Windows 所有需要 prepare 的预览使用每轮独占的 TEMP/maker-cache-\* 下载缓存，避免项目哈希、会话 ID 和下载
  临时文件名叠加超过 Runtime 路径限制。正常退出、刷新和启动失败时在确认进程退出后清理；
  无法确认退出或缓存根被替换时保留，不清理原项目或共享 Runtime 资源。每轮缓存不复用，
  公共资源可能需要重新下载；异常强杀 supervisor 时可能遗留临时缓存。
- 控制台与 Agent 前台会话在各自进程内直接持有 Runtime，共用准备、manifest、联网和日志逻辑。
  不再另外启动 supervisor 进程。Windows Runtime 子进程不 detached，环境变量使用白名单；
  legacy WMI 不是自动回退。
- 失败先查看 status、logs 和返回的 `log_path`；Runtime 原始日志位于安装目录
  `logs/game`、`logs/lua`，需按本轮时间判断。进程启动不能代替资源、画面或云能力验收。
- 安装取消、超时或 CLI 断连后，守卫停止并等待下载辅助进程。无法确认退出时保留带
  `.cleanup-unverified` 标记的安装临时目录并阻止再次安装/更新；确认相关进程已退出后才移除提示的
  单个目录，不清空 Maker 数据目录。已有可用 Runtime 仍可复用。
- 失败且 Runtime 已退出时，supervisor 保存原因后退出；显式 start 可重新创建会话。
  报错但仍存活的 Runtime 不自动关闭；身份未知时不按历史 PID 强制终止。
- 预览操作复用短期 loopback socket 互斥，异常退出后操作系统释放；旧 `operation.lock`
  仅在持有互斥且确认记录的进程不存在时回收。进程存活、权限未知或锁内容损坏时不自动删除，
  不按文件年龄抢占；退出只删除本次创建的锁。升级前应结束旧版预览命令，不与旧版并行恢复。
  Runtime 安装锁仍沿用原有保护，不凭主进程退出推断下载辅助进程已清理。
  互斥端口因 `EACCES` 被拒绝且现有候选均不可用时，保留原始权限错误，不误报为其它操作正在运行；
  `EADDRINUSE` 仍按占用阻断，不跳过可能由同一锁持有者使用的端口。
- 新启动携带会话 ID 和 30 秒控制通道发布期限；发布前后均校验，迟到的启动进程不能接管
  替换后的会话。尚未发布 PID/端口的启动记录过期后可重新点击本地预览，状态查询不修改记录。
  旧版零 PID 启动记录缺少此校验信息，不能仅凭零 PID 判定进程已结束；
  重启电脑后重新打开控制台可恢复，不必删除项目或重新安装 Runtime。
  控制通道已发布但身份未知的进程仍保持保护，不强制终止或重复启动。
- supervisor 意外退出后，只有会话证据身份匹配且记录的 supervisor、Runtime PID 均确认不存在，
  才将状态判定为已失败且可重新启动。status 保持只读，显式 start 在项目操作锁内替换旧会话；
  stop/check 不要求预先执行 status。任一进程仍存活、权限不足或证据缺失时不自动重启。

## 实时 UI调整与热更新（免重启预览）

本地交互式预览（桌面准备模式与 Web Runtime）会自动在 `.maker-preview/source/.build/live-dev/` 注入临时预览垫片，**不改动原项目源码或 Git 状态**；无头 `preview validate` 保持纯净不注入。

- **双端零侵入 `F9` 检视**：在原入口执行前自动设置 `UI_INSPECTOR_ENABLED = true` 并挂载内置 `urhox-libs/UI/Core/UIInspector`（默认 `F9` 呼出），支持桌面端与 Web 端原位暂停、点选、拖拽与八向缩放。
- **Web 端 UI 精调工作台**。通过悬浮入口或 `Alt+U` 打开，顶栏切换试玩和编辑。按住空格临时试玩，松开回到编辑，`P` 暂停或继续。暂停期间的修改在游戏主循环恢复后生效。左右栏可调宽、收起，画布或页面背景上的 `Tab` 同时收放两栏。工具栏按钮保留 `Tab` 和 `Shift+Tab` 焦点导航。切换编辑模式和拖动侧栏只改变显示尺寸，游戏按完整预览视口排版。外置编辑期间禁用 `F9`，退出恢复。
  - 用 `Shift+R` 显示标尺，拖出参考线。拖动已有线可调整位置，右键单线或拖出画面删除，双击标尺清空。用 `Shift+G` 切换网格，`Shift+S` 切换吸附。移动与缩放按轴独立吸附。拖动时按住 `Ctrl` 或 `⌘` 强制吸网格，按住 `Shift` 忽略吸附。方向键微调，配合 `Ctrl` 或 `⌘` 移到下一格。
  - 左栏搜索和筛选图层，右栏调整属性并还原单项或全部覆盖。顶栏保存至 `.maker-preview/live-ui-edits.json`，或复制 AI 写回指令。按 `?` 查看快捷键。
- **调整后刷新**：工作台的刷新按钮会等当前调整保存成功后再重开预览。直接使用浏览器刷新或关闭标签页时，如果仍有未保存的调整，浏览器会提示确认离开。选择留在页面可继续等待自动保存。
- 调整时按 **Ctrl+Z**（macOS 为 **⌘Z**）逐步撤销。一次拖动或缩放算一步。拖动中失去焦点会停在当前位置，输入框保留文字撤销。
- **重新构建本地预览**。试玩浮条和 UI 调整顶栏都提供锤子按钮。入口脚本、未加载模块、无法原地更新的 UI 结构，以及新增或删除的资源等变更会触发「需重新构建」提示。悬停查看文件原因，后续热更新成功仍保留提醒。点击后先暂存 UI 调整，再在独立临时目录中生成并校验本地客户端清单，成功后重载当前标签页，游戏内存状态会重置。构建期间继续提供旧清单，失败可在原页重试。零拷贝映射的项目源文件仍随磁盘变动。其他标签页清除旧提示，刷新后使用新版本。构建期间再次保存文件时，新一轮会保留重建提醒。免登录联机预览中，若新产物的项目 ID 或版本与已申请房间不一致，将保留原预览，请从控制台重新启动。更多菜单中的「重新加载游戏」只重载当前页面。
- **Web 端代码与 `.ui.json` 自动热加载**：本地 asset server 监听项目 `scripts/**/*.lua` 与 `**/*.ui.json`（仅同源 loopback 访问，拒绝越界/符号链接/忽略目录），经由 Emscripten MEMFS 直接投递至运行中的 Lua 虚拟机：
  - 已 `require` 的 Lua 模块：语法校验通过后原地更新模块表并智能迁移运行时状态 upvalue（同时保留新改常量与样式表），如模块导出 `OnHotReload`/`Rebuild`/`RefreshUI`/`Refresh` 则自动触发界面重绘；语法错误在顶部红条提示行号，不崩溃当前游戏。
  - `.ui.json` 布局文件：从本轮已准备的文件读取原始样式，按文档内唯一显式 `id` 同步已挂载控件的变更属性。未改动的运行时属性保留，例如游戏过程更新过的文本。删除属性、改层级、参数替换和无匹配控件等情况会返回具体结果。已有临时覆盖可能阻挡修改，预览不会自动清除覆盖。
  - 贴图和音频等项目资源变更后用「重新构建」。联机服务端修改仍需远端构建。更换玩家项目、联机模式或预览方向后从控制台重新启动预览。
- **轻量 AI 协同 CLI（`preview ui`）**：
  - `taptap-maker preview ui screenshot [--tab ID] --target-dir <PROJECT> --json`（也可用 `preview screenshot` 或 MCP `maker_local_preview(action="screenshot", tab=ID)`）直接截取运行中 Web/WASM 游戏的 Canvas，保留游戏状态。打开 `screenshot_path` 指向的 PNG 检查画面。需要查看 HTML 浮层或工具栏时使用浏览器整页截图。
  - 仅有一个在线标签页时自动选中。多页时先用 `preview ui tree` 确认目标并传入标签页 ID。每个预览同时处理一个截图请求，等待上限 8 秒。遇到超时、黑屏或透明帧，先将游戏切到前台并确认加载完成。画布宽高各限 4096 像素，PNG 保存在当前会话和重载轮次的证据目录中。
  - `taptap-maker preview ui edits [--clear] --target-dir <PROJECT> [--json]`：读取（或清空）用户在浏览器中保存的 `.maker-preview/live-ui-edits.json` 及格式化写回提示。
  - `taptap-maker preview ui tree [--tab ID] [--nvg] [--visible-only] [--filter TEXT] --target-dir <PROJECT> [--json]`：读取活跃 Web 标签页的游戏 UI 树、可选 NanoVG 样本与越界诊断。NanoVG 仅覆盖采样器支持的绘制调用，`nvg_sampled=false` 表示本轮未取得新样本。
  - `taptap-maker preview ui apply [--tab ID] [--node ID --left/--top/--width/--height/--text/--visible] [--viewport PRESET] [--orientation portrait|landscape] [--edit-mode on|off] [--reset] --target-dir <PROJECT> [--json]`：向选定标签页排队下发临时覆盖或视口指令，`persistence: "temporary"` 表明其作用范围。

多个标签页在线时，`tree` 和 `apply` 都要求通过 `--tab` 指定目标，可在浏览器的
`html[data-maker-live-tab]` 上查看 ID。页面发出离开通知或连续 90 秒未轮询事件时，从在线页中移除。
暂停期间仍在轮询的页面继续计入在线页数。选中的标签页需要在最近 5 秒内上报 UI 快照。

### 用户直接描述要改的 UI

例如「右下角开始游戏按钮太小，放大 20%，往上移一点」。Agent 用已核实的本地项目执行
`preview ui tree --visible-only --json`，结合试玩画面中的文字、位置、层级、`props.$screen` 和来源
确定控件。自绘内容加 `--nvg`，查看绘制矩形和 Lua 调用位置。遇到重复控件或来源不明时，先核实
候选和目标源码。

静态控件用 `ui inspect` 确认文件和显式 ID，再使用 `ui patch --revision` 原子保存；Lua 则针对
确认的布局表达式或绘制调用改项目源码。保留响应式单位、锚点和 Flex 约束，避免直接把屏幕坐标
写成绝对定位。UI 编辑器仍保留未保存的草稿，基线变化时会拒绝覆盖式保存。

保存后执行 `preview ui tree --tab ID --after-file PATH --revision SHA256 --target-dir <PROJECT> --json`，
`PATH` 使用项目相对路径，SHA-256 使用 `ui patch` 返回的保存版本或 Lua 文件实际的 UTF-8 内容摘要。
验证使用监听器为该路径记录的最新变更序号，等待目标标签页返回路径、内容哈希和序号均匹配的回执。
`hot_reload_status` 返回 `applied`、`requires_restart`、`not_applied` 或 `unconfirmed`，详细事件在
`hot_reload_event`。对照更新前后的实际矩形或文字，并用 `preview ui screenshot --tab ID` 确认画面。入口 Lua、
未加载模块、部分已有闭包和未重新挂载的场景可能需要刷新。先告知用户源码已保存及当前画面证据，
由用户决定何时刷新并丢弃游戏内存状态。

## 维护约束

### Builder 重复来源诊断

公共索引可能同时在 engine-res 定义资源、在 official-res 通过 source=engine-res 转引它。
固定 Builder 会为这类重复路径输出 ERROR，但仍继续生成产物。Maker 仅在完整诊断与本轮
导入日志记录的精确 client/server hash 索引均可核验时，将同一路径、同 UUID、唯一真实来源且
内容元数据一致的转引降为可见警告；不通过扫描旧缓存或只比较 UUID 放行。
这包括 Techniques/PBR/PBRDiff.xml、Models/Plane.mdl，但实现不依赖这两个具体路径。

原始 prepare.log 不改写，因此可能仍包含这些已核验的 ERROR；CLI 返回 warnings 标明核验结果。
缺索引、诊断截断、不同 UUID/内容、多个独立定义、来源循环以及其他 stdout/stderr ERROR 仍失败。
Builder 非零退出、manifest 或本地产物校验失败仍阻止启动。无需修改游戏引用、公共资源或 Builder 快照。

### Windows 联机兼容性验证

本机同一个 Runtime、同一个“测试匹配”1.0.4 项目对照显示：原 tapcode_dir 启动只执行
DirectConnect/Ready，运行时配置虽已存在于 manifest，Ready 仍找不到 settings.json。
改用 loopback manifest 后，IsNetworkMode=true，MatchProbeClient 初始化并收到游戏服版本回包；
启动、刷新均验证。世界杯足球夜也在启动、刷新后收到房间人数、玩家资料和聊天回包。
该轮验证中 Windows 单机入口尚保持原行为，铁壁要塞完成启动/停止回归，不以进程存活替代业务证据。
后续统一所有 prepare 项目的加载入口；Windows 缺配置新项目及资源索引单机需要补做
启动、刷新、资源显示和停止后的缓存清理实机验收，不沿用此前单机入口的验收结论。

仅切换 game_url 而保留深层缓存目录时，本机曾因 manifest 下载临时路径过长而写入失败；
每轮短缓存解决该问题，并在停止后确认目录被移除。强制退出或特别长的 TEMP 仍需单独排查。
上述验证未升级 Runtime、未修改游戏或 Builder，不代表不同平台二进制版本一致；本机安装记录
版本为 unknown，PE 版本为占位值 9.999.999.0，缺少 macOS 构建标识，不能据此断言版本差异。

### 资源与生命周期

- Builder 快照由 `scripts/snapshot-maker-preview-builder.js <UrhoX绝对目录>` 生成。
  来源版本以 `src/maker/preview/builderSource.ts` 和返回的 `builder_commit` 为准，
  不在文档重复维护 commit。生成器逐字节核对固定 Git 输入，拒绝修改、未跟踪、
  忽略、删除及符号链接输入。不要直接修改快照或复制公共资源补丁。
- 执行 Builder 前校验标准配置和版本路径：版本须为跨平台安全的单个目录名，
  允许 `{x}` 模板，禁止路径跳转和 Windows 保留名；不得允许配置回退绕过校验。
  只对受管理副本执行构建及输出清理，保留原项目 UUID 和资源引用语义。
- Windows/macOS 资源服务归本轮持有者管理，使用动态 loopback 端口、随机访问路径及
  client manifest 文件白名单，校验 Host 并拒绝浏览器跨源请求，不暴露源码和 server 产物。
  停止、刷新、启动失败或窗口退出时关闭。控制台只清理自己的会话，不影响独立 Agent 调试。
- 缓存只清理 Maker 管理且已确认无活跃引用的目录，不跟随链接、不清理外部 Runtime
  或公共下载缓存。独立 prepare 保留最近 3 份日志，项目副本始终只有一份；本机 Runtime 安装保留当前与上一份，
  被任一项目活跃会话引用的版本额外保留；
  普通预览证据保留最近 3 个会话、每会话 5 轮；validate 独立保留最近 3 次，见前文。
  活跃引用和清理未确认目录额外保留。
  这是数量限制，不是磁盘配额。
- Windows 临时下载缓存如果缺少归属记录，预览会改用独立的短路径缓存，保留原目录。项目内
  的 `.maker-preview/` 如果缺少归属记录，不会自动接管；停止该项目的预览和验证后，可将目录改名保留再重试。
- 正常结束等待 Runtime 退出和资源清理；强杀 Node 时 Windows 子进程清理依赖 libuv Job 行为。
  特殊宿主限制、进程创建瞬间被强杀、非 Windows 强杀等边界不作绝对保证，临时下载缓存可能保留。
  未确认所有权或退出时不强行清理、不宣称无孤儿；安装器取消测试不替代实机进程回收测试。

Windows 启动链路迁移阶段 A 的独立探针、操作方法和未完成验收项见 [启动方式探针](MAKER_WINDOWS_RUNTIME_LAUNCH_PROBE.md)。空 supervisor 日志只说明未观察到 supervisor 写日志，不能单凭此确认是火绒、WMI 或 Runtime 故障；先结合杀软事件与本轮启动结果排查。

隔离新用户目录完成 Runtime 安装、Agent 前台取数及控制台 Host 预览；受限 Job 退出测试证明 Agent 会清理，独立 Host 持有的窗口仍存活。旧 breakaway 实验路径已撤回。详情见 [启动方式探针](MAKER_WINDOWS_RUNTIME_LAUNCH_PROBE.md)。

## Preparation and final evidence

Real-game acceptance results and remaining blockers: see the 2026-09-28 section in
[Windows launch verification](MAKER_WINDOWS_RUNTIME_LAUNCH_PROBE.md).

Python probes and setup in the preview path run asynchronously with bounded output and timeouts.
Cancellation waits for the owned child process cleanup; sequential asynchronous copying preserves
project isolation and rejects links. Existing synchronous Python commands are unchanged.
After cancellation or timeout, Python command cleanup has a six-second drain deadline. If a
Windows parent has already exited, its PID is not reused for tree termination. Unverifiable
cleanup is reported explicitly as failure; closing inherited pipes is not proof of child cleanup.

Agent runs continue through reloading. Stop/cancel still wins, and final evidence is selected only
after owned-session cleanup and identity verification, using the final reload ID. Runtime close
drains remaining Lua output in 64 KiB chunks, yielding between chunks, up to the existing 64 MiB
file limit. Truncation or incomplete collection is reported as an error rather than hidden.

These checks do not prove game rendering, interaction, or server connectivity. Real-game acceptance
must include inspected window screenshots and representative input, separately from process checks.
