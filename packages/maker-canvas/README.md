# Maker Canvas：共享画布

本包维护本地 Maker MCP 与 Maker Web 共用的画布页面、编辑规则和业务交互。
共享源码以本包为准；两端分别接入自己的项目、素材、存储和服务。
本包保持 private，不单独发布 npm。Web 可通过生成脚本导入产物，保留来源版本，更新时重新生成。

## 双端协作与 AI 防互踩速查（Local / Web 共读）

本节随 `.tgz` 一起分发。若在 Web 独立仓库使用 AI 开发，可在 Web 仓库的 `AGENTS.md` / `CLAUDE.md` 中加一行：`画布集成与升级遵循 node_modules/@taptap/maker-canvas/README.md 顶部的双端协作速查。`

- **一级功能双端一致**：本地和 Web 不会产生一级功能分叉；底层不同的存储/服务通过 `CanvasPageHost` / `CanvasDocumentStore` 注入（`dist/types/` 已按 `@platform both / web / local` 分组）。
- **小业务细节用 `store.platform` 原地隔离**：只改当前端的小细节（默认参数、小按钮、弹框、文案）时，直接判断 `store.platform === 'web' | 'local'` 保住另一端原逻辑；`appearance: 'web'` 只管外观皮肤，不为零碎差异乱加开关表。仅在一方先上依赖宿主的新流程、另一端暂未接齐时，临时用 `CANVAS_FEATURE_PLATFORMS` 过渡屏蔽。
- **单端先加新功能必补对端 TODO**：任意一端先加功能而另一端暂未适配时，必须在对应代码处写 `// TODO(local): ...` 或 `// TODO(web): ...` 并在 PR 说明，方便另一端补齐、保持双端一致；节点扩展字段保持可选，不破坏对端保存。
- **改公共代码后自检**：在源码仓运行 `npm run maker:canvas:verify-dual`，一次验证类型、平台隔离、文档兼容与 `default` / `web` 双外观核心回归。

## 按任务阅读

共享画布文档都在本目录内。先看本页，再按任务选择对应文档的章节，不需要每次通读全部文档。

| 要做什么                                               | 阅读入口                                         |
| ------------------------------------------------------ | ------------------------------------------------ |
| 接入本地或 Web、修改素材读写、保存恢复、服务调用或构建 | [本地与Web接入](docs/本地与Web接入.md)           |
| 修改模板、图片引用、识图拆分、动画精灵或自动化操作     | [画布功能与业务规则](docs/画布功能与业务规则.md) |
| 修改 Web 的菜单、导入、生成面板、连线和视频交互        | [Web画布交互差异](docs/Web画布交互差异.md)       |

遇到跨端行为不一致、同步或素材路径问题，先查[常见问题与兼容冲突](docs/常见问题与兼容冲突.md)。

文档说明业务语义和接入约定；完整字段以类型定义为准，样式数值以源码为准。
本地或 Web 自身的部署、认证配置和操作手册由各自宿主维护，不是理解本包的前置阅读。

## 代码如何分工

```text
本地宿主 ─┐
          ├─ getCanvasPageHtml({ hostScript, themeScript }) ─ 共享页面与控制器
Web 宿主 ─┘                                                └─ Host / Store
```

| 层                 | 负责什么                                           | 不负责什么                    |
| ------------------ | -------------------------------------------------- | ----------------------------- |
| contracts / domain | 文档契约、编辑、引用关系、素材与流程规则           | DOM、Node、实际文件与网络访问 |
| browser            | 页面、交互、模板库、浏览器媒体处理与编码           | 推测项目目录、凭证与远端权限  |
| 本地 / Web 宿主    | 项目绑定、授权、素材读写、保存、服务请求与结果交付 | 维护另一份共享编辑逻辑        |

素材引用与访问 URL 分开：共享层处理引用和内容，宿主解释引用、校验访问并决定读写位置。
本地与 Web 不必使用相同目录；导入导出以目标端实际返回的引用或交付状态为准。

## 源码入口

| 入口                                               | 用途                                       |
| -------------------------------------------------- | ------------------------------------------ |
| [src/contracts.ts](src/contracts.ts)               | 文档、媒体、UI、任务、模板和命令的数据契约 |
| [src/domain.ts](src/domain.ts)                     | 编辑、来源依赖和素材纯规则的公开入口       |
| [src/browser.ts](src/browser.ts)                   | 页面、控制器、编码与宿主契约的公开入口     |
| [src/browser/pageHost.ts](src/browser/pageHost.ts) | CanvasPageHost 与页面操作接口              |
| [src/browser/store.ts](src/browser/store.ts)       | 文档、模板、素材和服务的 Store 接口        |
| [src/core/](src/core/)                             | 基础编辑、连线几何与依赖关系               |
| [src/features/](src/features/)                     | 模板、识图、图片、视频和序列帧业务规则     |

宿主通过公开入口消费本包；阅读内部文件用于理解实现，不将其布局作为跨仓接口。

## 修改与协作

1. **按职责修改。** 公共规则在共享层维护，平台差异在宿主或已有外观适配中处理。
   接口只增加当前需求需要的能力，允许必要的跨模块调整，不预建通用扩展框架。
2. **明确适用范围。** 新增或改变画布功能时，说明本地、Web 和 CLI 各自的支持范围。
   改字段、参数范围或默认行为时检查两端实际调用方。两端可分阶段接入，
   接入和验收要求见[本地与Web接入](docs/本地与Web接入.md#功能迭代与验收)。
3. **保护已有数据与任务。** 保留草稿、引用和各端已有的项目隔离与保存保护；
   失败或未知结果沿原恢复链处理，不盲目重提付费任务。具体约定见接入文档。
4. **验证与风险相称。** 检查受影响的直接链路，说明实际验证结果和未验证部分；
   不把类型检查或构建成功写成真实运行验收通过。
5. **文档按主题维护。** README 保持入口与职责说明，细节更新到对应包内文档；
   不重复记录容易从源码确定的数值，不把临时调查或验收记录追加成长久规范。

模板与 UI 工作流按实际能力接入。`features.uiEditor` 目前控制画布导出后的交接入口，
并不代表本地 UI 编辑器已经包含在共享包中；扩展时按真实依赖抽取可复用部分。

## 宿主选项速查

完整表格见[本地与Web接入](docs/本地与Web接入.md#宿主选项与钩子速查表)。宿主不提供时页面保持原有行为：

| 名称                                                                                | 不提供时的默认行为                                                                            |
| ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `features.*`                                                                        | 保留全部现有入口；`connectors`、`spriteGen`、`imageTools`、`audio` 默认关闭                   |
| `appearance`                                                                        | 本地控制台外观；`web` 切换 Web 外观                                                           |
| `readOnly`                                                                          | 可编辑；`true` 时拒绝编辑、禁用复制粘贴、隐藏 3D 模型生成与 UI 切分入口，视角变化不标记未保存 |
| `persistViewport`                                                                   | 视角随保存写入；`false` 时保存保留打开时的视角                                                |
| `onDocumentChange` / `onSelectionChange` / `onBusyNodesChange` / `onViewportChange` | 不回调                                                                                        |
| `nodeIdFor`                                                                         | `crypto.randomUUID()`                                                                         |
| `history`                                                                           | 页面自带整文档快照撤销栈                                                                      |
| `executeWithDocumentCommit`                                                         | 不调用则走普通保存流程；协作宿主用它接管文档提交边界                                          |
| `worldToScreen` / `screenToWorld`                                                   | 由编辑器句柄提供，旧页面可能缺失，使用前先判空                                                |

### Web 音频卡

设置 `features.audio: true`。文件拖入调用 `store.importAudio(canvasId, blob, contentType)`，取得
`{ relativePath, duration, sampleRate, peaks }`。项目素材传 `{ assetPath, kind: 'audio' }` 给
`editor.importProjectAsset`，由 `store.audioAction(canvasId, 'probe', { assetPath }, signal)` 取得时长、
采样率和波形，卡片引用素材的原路径。项目引用优先由 `store.isImportedMediaPath(path, 'audio')` 校验，
未提供该方法的宿主沿用文件扩展名校验。文件拖入默认开放 MP3、OGG，宿主可用 `store.audioFormats` 指定支持的扩展名。音频与其他素材一样经
`prepareMedia`、`mediaUrl` 延迟读取。

选中音频可试听，多选可合播。裁切、增益、淡入淡出和 0.5–2 倍速只写入画布文档，
支持保存、撤销和恢复。Web 变速同时改变音高，裁点使用原音频时间，淡入淡出使用变速后的秒数。
只读画布可通过卡片播放按钮试听，宿主可向该按钮转发点击。关闭面板和切换画布会停止播放。

宿主设置 `store.audioExport: true` 后，单选和多选都可「另存剪辑版」。页面调用
`audioAction(canvasId, 'export', { items, normalizeLufs: false }, signal)`，Maker Web 宿主逐轨另存 PCM16 WAV 到 `assets/audio/canvas/` 下的画布目录，使用唯一文件名并保留原素材。画布展示宿主返回的实际项目相对路径。部分写入后失败时，宿主可在 `Error` 文案列出已写入路径，画布将原样显示。
有编辑权限的 Web 宿主可提供 `store.audioJobs`，包含 capabilities、submit、get 和 list。只有
`capabilities()` 返回 true 或非空的操作列表时，画布才显示文字生音效、图片卡生成音效、音频卡分轨和任务历史；
返回列表时，各入口按列出的操作逐项开放；列表包含 `text_music` 时，空音频卡另可切换到「音乐」，音效另可选期望时长和「循环」，提交时带可选的
`durationSeconds`（秒）和 `loop`，返回该列表的宿主须接受这两个字段。
文生与图生必须填写提示词，分轨提示词可选。计费规则由宿主决定，画布不写价格，仅分轨面板提示成功后扣除积分；分轨至少一轨
写入项目才扣费。协作者使用项目所有者的积分。完全失败、部分成功和未知状态由宿主任务返回。

音效在音频空卡中生成。参考图可从图片卡连线，也可上传、粘贴、拖入或由 `host.pickReferenceImages` 从项目素材
选择；没有对应卡片的图片路径记在 `audioInfo.referenceImage`，提交时 `sourceNodeId` 为该音频卡自身。

音乐卡的 `audioInfo.category` 为 `bgm`，描述最多 500 字。提交 `text_music` 时必带 `instrumental`：默认 true；用户关闭
「纯音乐」（记为 `audioInfo.vocals`）或使用参考图时为 false，后者会提示可能带人声。音乐任务最多跟踪 60 分钟。

显式确认时，画布生成一次 requestId。宿主确定请求未发出时，可抛出含
`{ operationNotStarted: true, message }` 的对象。画布显示中文原因，用户可修正后重新确认。
提交结果未知时，画布按原 requestId 从任务列表查找，
后续按任务 ID 查询。请求编号随卡片保存，刷新后自动继续查询并回填。任务输出须是项目内可读 MP3，由画布通过
probe 读取元数据后整批添加。确认分轨后，画布在源卡右侧显示可拖动的进度卡。已完成的音轨在该位置组成可混听的分组。已落卡和主动删除的结果可在历史
中识别。来源卡已换素材或不存在时，取回独立结果卡。图片和音频大小分别由宿主和服务端
按 5 MiB（音乐参考图 10 MiB）和 16 MiB 校验。角色定声和视频翻配入口由本地工作台提供。

## 页面注入槽位

| 入口                                                 | `hostScript` | `themeStyles` | `themeScript` |
| ---------------------------------------------------- | ------------ | ------------- | ------------- |
| `getCanvasPageHtml`（本包）                          | 必填         | 没有此槽位    | 可选          |
| `buildUiEditorPageHtml`（`@taptap/maker-ui-editor`） | 必填         | **必填**      | 可选          |

## 版本与接入

包保持 `private: true`，不发布公网 npm。Web 按版本号接入：GitHub Release tag `maker-canvas-v0.1.1`，附件 `taptap-maker-canvas-0.1.1.tgz`；也可检出该 tag 自行构建。步骤与旧路径对应关系（`./presets`、`./template-cover`）见[本地与Web接入](docs/本地与Web接入.md#web-按版本接入)，版本变化见 [CHANGELOG.md](CHANGELOG.md)。

## 构建与检查

开发共享包时，在源码仓库根目录使用现有命令：

```sh
npm run maker:canvas:build
npm run maker:canvas:check
```

仅改文档时检查内容、链接和差异，不运行构建或代码测试。
产物消费、浏览器兼容与运行验证见[本地与Web接入](docs/本地与Web接入.md#构建与验证)。
