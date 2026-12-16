# Maker UrhoX WASM 本地预览

Maker 控制台提供独立的 H5 播放器 `/urhox-wasm/player`。播放器加载官方 UrhoX Web WASM，控制台通过 `/api/urhox-wasm/cdn/` 同源提供引擎、加载器和静态依赖：当本机已安装共享 Web Runtime（`~/.taptap-maker/web-runtime/`）时优先直接复用其中的外壳与引擎文件（含 `UrhoXRuntime.data` 单飞懒缓存），其余依赖或未安装时回退到本地反代缓存（`~/.taptap-maker/cache/urhox-wasm/`）。控制台为每次会话在内存中生成虚拟构建包，包括 `latest.json`、`project.json`、版本清单和资源内容。SVG 验收台可以把同一个播放器嵌入模态视口。相关入口见 [Maker 控制台](MAKER_CONSOLE.md#svg-编辑器) 和 [SVG 编辑器](MAKER_SVG_EDITOR.md)。

SVG 验收台使用已安装 Web Runtime 的版本清单。读取引擎文件后会核对字节数，长度与清单不符时，通过同源 CDN 代理获取对应资源。

## 创建会话

向 `POST /api/urhox-wasm/sessions` 发送同源 `application/json` 请求。响应包含 `sessionId`、`gameUrl`、`playerUrl`、`embedPlayerUrl`、`effects`、`entry`，在 `project-entry` 模式下额外返回 `bridgeModule`（默认 `"maker/wasm-bridge"`）及可选的 `mountedBoards` 回执数组。直接打开 `playerUrl` 可单独预览。`minimalChrome: true` 会给 `embedPlayerUrl` 加上 `chrome=0`，隐藏播放器顶部工具栏。

| `mode`            | 输入和用途                                                                                                                                                   |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `svg-board`       | 传入 `svg` 和粒子 `spec`（或传入 `canvasId` + `nodeId` 由服务端读取已保存的画板。项目画布同时传入 `projectKey`），将画板的粒子及其贴图源导出到预览包。       |
| `project-effects` | 使用已登记的 `projectKey`，扫描 `effectDirs` 并加载粒子资源及默认 Shader 目录。省略 `effectDirs` 时扫描 `assets/Effects`。                                   |
| `project-entry`   | 使用已登记的 `projectKey` 和 Lua `entry`。默认收集 `scripts/` 与 `assets/`，可用 `includeDirs` 限定范围。`params` 可把字符串、有限数值和布尔值传给入口脚本。 |

画板粒子导出和 `svg-board` 模式读取显式的 `spec.particle`。SVG 卡片仅显示 SVG 本身。图层贴图的 `source.viewBox` 可指定裁切区域 `[x, y, width, height]`，按 SVG 坐标系解释。`source.width` 和 `source.height` 可指定输出像素尺寸。已有独立 `.effect`、材质与贴图的项目可以用 `project-effects` 或 `project-entry` 模式直接预览项目资源。

在 `project-entry` 模式下，`scripts/ui/main.lua` 和 `ui/main.lua` 都指向项目中的同一个入口。构建包内的 `fs_path` 相对于所属的 `scripts/` 或 `assets/`，保留各根目录下的子路径。`includeDirs` 也以项目根为参照，例如 `["scripts", "assets/Config"]`。虚拟资源最多 1,500 个文件、64 MiB。读取受资源扩展名白名单和项目真实路径约束。

### 画板实时注入（`mountBoards`）与草稿覆盖（`extraFiles`）

- **`mountBoards`（推荐用于画布实时资产）**：`project-entry` 模式可传 `canvasId` 与 `mountBoards: [{ nodeId, fsPathPrefix, particleDir? }]`（最多 32 张画板）。服务端读取同一已保存画布版本的 SVG 与 `spec`，挂载到虚拟包的 `<fsPathPrefix>.svg` 与 `<fsPathPrefix>.spec.json`。响应中的 `mountedBoards` 返回每张画板的 `{ nodeId, fsPathPrefix, title, contentHash, files, bytes }`。
- **粒子资源**：带 `spec.particle` 的画板会生成 `.effect`、材质和 PNG 到虚拟包的 `<fsPathPrefix>/particles/`。可传 `particleDir` 指定包内目录。若 Lua 已读取 `assets/Effects/Example` 下的导出资源，挂载时传 `particleDir: "Effects/Example"` 即可覆盖同名资源。预览保留包内已有的 Shader，并补齐缺失的默认粒子 Shader。生成结果只用于当前会话，项目目录无需写入。画板重新保存后，创建新会话即可读取最新结果。含粒子的画板回执附有 `particle: { dir, effects, files, bytes }`，`effects` 每项包含 `id`、`label` 和包内 `path`。
- **`extraFiles`（用于动态合成或非画板文本覆盖）**：`project-entry` 支持 `extraFiles: [{ fsPath, content }]`。同名 `fsPath` 替换虚拟包中的文本，其余条目作为新增资源。`fsPath` 使用包内相对路径，例如 `Drafts/panel.svg` 或 `Drafts/panel.spec.json`。
- **共享预算与路径约束**：画板的 SVG、spec 与 `extraFiles` 共享 64 文件、UTF-8 总量 10 MiB 的草稿上限。编译出的粒子文件计入 1,500 文件、64 MiB 的虚拟包总量。挂载和草稿路径不可冲突或重复。`extraFiles` 仅接受 `.lua`、`.json`、`.svg`、`.xml`、`.effect`、`.material`、`.shader`、`.glsl`、`.sc`、`.fnt`、`.txt`。`fsPathPrefix` 和 `particleDir` 都使用包内相对路径，禁止 `.svg`、`.json` 后缀、`..`、驱动器前缀和隐藏段。整个序列化 HTTP 请求体上限为 12 MiB。
- **快照一致性**：实时画板缺少 spec 时，虚拟包省略同名磁盘 spec。挂载画板保留两个配套路径，显式草稿不能占用它们。包内路径不能同时指向文件和目录。

画板粒子预览弹窗在关闭或热打包刷新时释放当前会话，迟到的创建响应也会释放。选择「新标签全速打开」后，该会话保留给独立播放器。

## 内置 Lua 桥接模块（`maker/wasm-bridge`）

`project-entry` 会话会自动在虚拟包内注入 `maker/wasm-bridge.lua`（如果 `includeDirs` 已收集项目自带的 `maker/wasm-bridge.lua`，或 `extraFiles` 提供该包内路径，则使用已有版本）。入口脚本直接 `local Bridge = require("maker/wasm-bridge")` 即可完成参数读取、命令轮询与事件回传，无需手写 MEMFS 路径探测或 NDJSON 解析：

| API                     | 行为与返回值                                                                                                                                                                                    |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Bridge.params()`       | 返回由 `params` 注入的 `_G.MAKER_WASM_PARAMS` 表（无参数时返回 `{}`）。                                                                                                                         |
| `Bridge.poll()`         | 按引擎 `File`、可用的 `io`、UrhoX 资源缓存的顺序读取命令文件，支持 `io == nil` 的沙箱。解析 NDJSON 最后一条非空记录并按原始行与 `seq` 去重。有新命令时返回 `{ seq, payload }`，否则返回 `nil`。 |
| `Bridge.pollPayload()`  | `Bridge.poll()` 的便捷封装，有新命令时直接返回 `payload, seq`，否则返回 `nil`。                                                                                                                 |
| `Bridge.emit(event)`    | 将 Lua 值编码为 JSON 并以 `__MAKER_WASM_EVENT__:<json>` 写出到标准输出；成功返回 `true`，失败返回 `false, err`。                                                                                |
| `Bridge.readText(path)` | 严格单参封装 `cache:GetFile(path)` -> `ReadString()` -> `Close()`，找不到或失败返回 `nil`。                                                                                                     |
| `Bridge.reset()`        | 重置本地去重游标（用于舞台重载或单元测试）。                                                                                                                                                    |

## 验收台 WASM 视口槽

插件通过握手后的 `MessagePort` 使用 `maker-svg-canvas-v1`。`maker:init` 和 `maker:canvas-updated` 的 `hostCapabilities` 包含 `urhox-wasm-mount-boards` 与 `urhox-wasm-bridge-v1`，`capabilities` 包含 `urhoxWasmSlot`、`urhoxWasmMountBoards`、`urhoxWasmViewportInput`、`projectSync` 和 `projectBound`。视口槽只在展开的模态验收台可用。Host 为项目模式自动补入当前绑定项目的 `projectKey`，并在传入 `mountBoards` 或 `nodeId` 时自动补入当前 `canvasId` 并校验每个 `nodeId` 必须属于当前验收台已授权的 `boundNodeIds`。

| 消息                     | 方向          | 参数与回传契约                                                                                                                                                                                                                                                 |
| ------------------------ | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `maker:wasm-mount`       | Plugin → Host | 传 `requestId`、`mode`、`rect`、可选 `visible`、`params`、`minimalChrome`、`mountBoards`、`extraFiles`、`nodeId` 等会话参数。已存在的视口槽会被卸载。                                                                                                          |
| `maker:wasm-rect`        | Plugin → Host | 更新 `rect: { left, top, width, height }` 及可选 `visible`（省略时保持当前显隐）。支持 `urhoxWasmViewportInput` 的宿主可接收 `cutout`，为下拉菜单裁去播放器的重叠区域，传 `null` 清除。传 `captureWheel: true` 接收舞台滚轮。坐标使用插件文档视口的 CSS 像素。 |
| `maker:wasm-command`     | Plugin → Host | 传入可 JSON 序列化的 `payload` 与可选 `commandId`，供当前会话实时接收。                                                                                                                                                                                        |
| `maker:wasm-unmount`     | Plugin → Host | 卸载当前视口槽。关闭模态窗和插件热重载也会清理视口与监听。                                                                                                                                                                                                     |
| `maker:wasm-status`      | Host → Plugin | 返回 `ready`、`error` 或 `unmounted`。`ready` 回传 `sessionId`、`playerUrl`，并透传 `entry`、`effects`、`bridgeModule`、`mountedBoards`、`params`。                                                                                                            |
| `maker:wasm-command-ack` | Host → Plugin | 带 `commandId` 的命令返回 `{ commandId, sessionId?, ok, delivered, queued?, error? }`。就绪前 `queued: true` 表示暂存。主 MEMFS 路径写入成功后才回传 `delivered: true`。写入失败、无视口或暂存命令被覆盖时回传错误。                                           |
| `maker:wasm-event`       | Host → Plugin | Host 转发同一 `sessionId` 的引擎事件。启用滚轮后，宿主回传 `{ type: 'viewport-wheel', direction: 'in' \| 'out' }`。若视口留出了菜单区域，点击舞台其余区域时回传 `{ type: 'viewport-dismiss-popup' }`，供插件关闭菜单。                                         |

Host 将播放器投射到 `#stage-modal-web` 下的同源 sibling iframe，按插件 iframe 的偏移与缩放换算坐标。打开插件内确认框等覆盖层时，可发送 `visible: false`。Host 在视口仍有布局时用 `visibility: hidden`、`opacity: 0` 和 `pointer-events: none` 隐藏投射，使插件能接收点击，播放器保留布局和动画机会。

多线程依赖 `SharedArrayBuffer`。制造工作台外壳、独立 SVG 编辑器和播放器使用 `Cross-Origin-Opener-Policy: same-origin` 及 `Cross-Origin-Embedder-Policy: credentialless`。工作台内的 SVG 编辑器 iframe 和播放器 iframe 都设置 `allow="cross-origin-isolated"`。插件 iframe 仍受 `sandbox allow-scripts` 约束，通过 Host 转发消息。

播放器在加载官方脚本前检测共享 WASM 内存。浏览器无法使用共享内存且 URL 未指定 `single_thread` 时，播放器自动补上 `single_thread=true` 并显示单线程徽章。显式指定的值优先。

## 播放器与引擎的实时桥

Host 与播放器之间的协议为 `maker-wasm-player-v1`。播放器只接受来自同源父窗口的 `maker-wasm-command`。Host 和播放器在就绪前分别保留最新待发指令。`Module.FS` 可用且加载遮罩隐藏后，播放器回传一次 `maker-wasm-ready`，后续指令直接写入当前引擎的 MEMFS，无需重启。

每条记录使用 NDJSON 格式，内容为 `{"seq":1,"payload":{}}` 加换行。播放器写入 `/maker_bridge_in.json`，并尝试镜像到 `/Data/maker_bridge_in.json`、`/Res/maker_bridge_in.json` 和 `/tmp/maker_bridge_in.json`。引擎侧调用 `Bridge.poll()` 时优先读取主路径，遇到旧记录或无效记录会继续检查其余路径。连续指令可能在引擎读取前被覆盖。如需确认参数实际应用，在 `payload` 内附关联 ID，由 Lua 应用后用 `Bridge.emit` 回传该 ID 和实际生效值。

引擎通过标准输出发送单行 `__MAKER_WASM_EVENT__:{"state":"ready"}`（推荐使用 `Bridge.emit(tbl)`）。播放器解析前缀后的 JSON，再以 `maker-wasm-event` 发送给父页面。消息带 `sessionId`，Host 校验来源窗口、同源和会话标识后再转发给插件。播放器检测到的加载或运行错误通过 `maker-wasm-error` 回传。

## 受控项目写回

绑定了项目的模态验收台可发送 `maker:project-sync`，携带 `requestId` 与 `files: [{ path, content }]`。插件发起操作后，Host 显示本机二次确认弹窗，列明即将写入的路径和同名替换行为。确认后，Host 再核对当前会话并调用 `POST /api/projects/:projectKey/svg-editor/canvases/:canvasId/plugin-sync`。请求体为 `{ files }`，成功返回 `{ ok: true, written: [{ path, bytes }] }`。插件收到 `maker:project-sync-result`，通过 `requestId` 对应原请求。

服务器校验同源、项目登记、画布归属和项目 realpath。每次写入 1–16 个文件，UTF-8 内容合计最多 4 MiB，扩展名限 `.json`、`.lua`、`.svg`、`.effect` 和 `.material`。`path` 必须位于项目的 `assets/` 下，拒绝绝对路径、驱动器前缀、空路径段、`..`、控制字符和符号链接穿越。写入使用项目互斥锁与同目录临时文件逐个原子发布，处理失败时尝试回滚已发布的文件。独立画布路由返回 `400 NO_PROJECT`。

## AI 与插件接入避坑清单

面向基于此基座开发预览脚本或验收台插件的开发者与 Agent：

1. **优先用 `mountBoards` 挂画布实时资产，别把切换态放进挂载清单**：画板 SVG/spec 走 `mountBoards`，切状态/切参数走 `maker:wasm-command`。保持 `mountBoards` 集合稳定，只在真正需要更新底层资源版本时重挂会话，避免频繁重启 WASM。
2. **Lua 侧直接用内置 `require("maker/wasm-bridge")`**：官方 UrhoX Web 沙箱禁用了 `io`（`io == nil`）且部分 `log:Info` 不可用；切勿手写 `io.open`，读取文本请用 `Bridge.readText(path)` 或单参 `cache:GetFile(path)`。
3. **遵守 UrhoX tolua++ 严格参数个数**：
   - `cache:GetFile(path)` 仅接受 1 个参数（不要传第 2 个布尔参数）；
   - `svg:GetElementById(id)`、`SetDisplay(...)` 等绑定的 C++ 函数不要直接内联传入多返回值表达式（例如 `id:gsub(...)` 返回两个值，会触发参数个数报错），应先用局部变量接收第一个返回值。
4. **切勿用 `display: none` 隐藏加载中或被遮挡的 WASM iframe**：Chromium 会暂停 `rAF` 和 WebGL2 初始化导致卡在 100%。Host 已通过 `visibility: hidden` + `opacity: 0` + `pointer-events: none` 处理；插件侧隐藏时只需发 `maker:wasm-rect` 带 `visible: false`。
5. **跨源隔离与弹窗边界**：插件运行在 `sandbox="allow-scripts"` 中，不能直接创建多线程 WASM 子 iframe，也不能调用原生 `alert`/`confirm`/`prompt`。视口投射与项目写回二次确认均通过 Host 协议完成。

## 常见排障

- **引擎收不到新指令**。先检查 `maker:wasm-status` 是否为 `ready`（或带 `commandId` 检查 `maker:wasm-command-ack`），并确认 Lua 侧使用 `Bridge.poll()` 或逐行取最后一条非空 NDJSON。
- **多线程未启用或插件 iframe 加载失败**。检查播放器的 `window.crossOriginIsolated` 与 `SharedArrayBuffer`，核对控制台与播放器保持同源。Host 和播放器需要前述 COOP/COEP 响应头，Host 提供的插件资源使用 `Cross-Origin-Embedder-Policy: credentialless` 与 `Cross-Origin-Resource-Policy: cross-origin`，沙盒仍保留原 CSP。
- **录制模块或日志请求出现噪音**。播放器把官方 `web/libs/mp4-muxer.mjs` 的动态导入、`fetch` 和 XHR 指向同源 CDN 缓存。HTTPS 远程日志上报在本地播放器内得到空响应，浏览器无需访问上报服务。
- **官方调试脚本被 CSP 拦截**。播放器忽略官方加载器注入的外部 `eruda.min.js` 的加载错误，仍会显示引擎脚本和运行时错误。
- **Windows 上定位缓存**。已安装本机共享 Web Runtime 时，官方外壳与引擎文件优先复用 `%USERPROFILE%\.taptap-maker\web-runtime`；其余反代缓存默认目录是 `%USERPROFILE%\.taptap-maker\cache\urhox-wasm`。设置 `TAPTAP_MAKER_HOME` 时，分别位于该目录的 `web-runtime` 和 `cache\urhox-wasm` 子目录。 [Maker 环境变量](MAKER_ENVIRONMENT_VARIABLES.md)
