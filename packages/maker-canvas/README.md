# Maker Canvas：共享画布

本包维护本地 Maker MCP 与 Maker Web 共用的画布页面、编辑规则和业务交互。
共享源码以本包为准；两端分别接入自己的项目、素材、存储和服务。
本包保持 private，不单独发布 npm。Web 可通过生成脚本导入产物，保留来源版本，更新时重新生成。

## 双端协作与 AI 防互踩速查（Local / Web 共读）

本节随 `.tgz` 一起分发。若在 Web 独立仓库使用 AI 开发，可在 Web 仓库的 `AGENTS.md` / `CLAUDE.md` 中加一行：`画布集成与升级遵循 node_modules/@taptap/maker-canvas/README.md 顶部的双端协作速查。`

- **唯一端隔离机制**：宿主在 `store.platform` 显式声明 `'local' | 'web'`；页面功能的端归属统一登记在 `CANVAS_FEATURE_PLATFORMS`（`{}` 双端 / `{ platforms: ['web'] }` 仅 Web / `{ platforms: ['local'] }` 仅本地），由 `canvasFeatureEnabled(host, feature)` 自动屏蔽对端入口。`host.appearance: 'web'` 只控制外观，不用来隐藏业务能力。
- **宿主接口按端分组**：`CanvasPageHost` 与 `CanvasDocumentStore` 类型声明（`dist/types/`）均已按 `@platform both` / `@platform web` / `@platform local` 分组；接新能力直接看对应分组的 JSDoc。
- **新增单端功能（如本地加音频卡片、Web 加切图下载）**：① 在 `CANVAS_FEATURE_PLATFORMS` 标明适用端让对端自动屏蔽；② 宿主回调保持可选并放对应 `@platform` 分组；③ 节点新增字段保持可选，保证对端打开/保存同一画布不报错、不丢数据。
- **改共享代码后自检**：在源码仓运行 `npm run maker:canvas:verify-dual`，一次覆盖类型、平台隔离、文档兼容与 `default` / `web` 双外观核心回归。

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
| `features.*`                                                                        | 保留全部现有入口；`connectors`、`spriteGen`、`imageTools` 默认关闭                            |
| `appearance`                                                                        | 本地控制台外观；`web` 切换 Web 外观                                                           |
| `readOnly`                                                                          | 可编辑；`true` 时拒绝编辑、禁用复制粘贴、隐藏 3D 模型生成与 UI 切分入口，视角变化不标记未保存 |
| `persistViewport`                                                                   | 视角随保存写入；`false` 时保存保留打开时的视角                                                |
| `onDocumentChange` / `onSelectionChange` / `onBusyNodesChange` / `onViewportChange` | 不回调                                                                                        |
| `nodeIdFor`                                                                         | `crypto.randomUUID()`                                                                         |
| `history`                                                                           | 页面自带整文档快照撤销栈                                                                      |
| `executeWithDocumentCommit`                                                         | 不调用则走普通保存流程；协作宿主用它接管文档提交边界                                          |
| `worldToScreen` / `screenToWorld`                                                   | 由编辑器句柄提供，旧页面可能缺失，使用前先判空                                                |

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
