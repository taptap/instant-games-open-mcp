# CHANGELOG

版本遵循 semver。包保持 `private: true`，不发布到公网 npm registry，通过 GitHub Release 的 `.tgz` 或 Git tag 自构建接入。

0.x 阶段的约定：`package.json` 的 `exports` 与 `api-surface.canvas.txt` 快照内的导出就是公开契约。新增导出或入口升 minor；破坏性变更在 0.x 同样升 minor，并在本文件逐条注明；仅修复升 patch。

## 0.6.0

- 网页画布的空音频卡可在「音效」与「音乐」之间切换，音乐默认生成纯音乐，可关闭或附一张参考图。宿主让 `store.audioJobs.capabilities()` 返回包含 `text_music` 的操作列表后启用；仍返回 `true` 的宿主不受影响。
- 音效可填写期望时长（120 秒以内，留空为自动）并选择「循环」，与音乐用同一个开关启用。
- 音频卡的生成面板不再提示扣除积分，分轨面板不变。
- `CanvasAudioJobOperation` 新增 `text_music`，`CanvasAudioJobInput` 新增 `instrumental`、`durationSeconds` 和 `loop`，`CanvasAudioInfo` 新增 `vocals`、`targetDuration`、`loopable` 和 `credits`。
- AI 生成的音效和音乐卡在标题旁显示宿主返回的积分，分轨的积分显示在完成提示和任务历史中。
- 音频卡的描述框与图片、视频一致：回车发送，Shift+回车换行。
- 音频卡的时长紧跟波形，未裁切的音频播放时只显示已播放时间。
- 音乐参考图上限为 10 MiB（音效仍为 5 MiB），上传被拒时以错误样式提示。

## 0.5.2

- 修复协作者更新画布时，正在进行的音频加载、试听和多选合播被中止的问题。

## 0.5.1

- 网页画布的音效与分轨面板只提示成功后扣除积分，不再写明按时长计费，计费规则由宿主决定。

## 0.5.0

- 网页画布支持音频卡：可导入或引用项目内音频，并裁切、调整音量与倍速、合播和导出；宿主通过可选的 `store.audioJobs`、`audioExport`、`audioFormats` 接入，并受 `features.audio` 控制。
- 网页画布支持 AI 音效与分轨，刷新后按请求编号找回任务并回填结果。公开导出 `CanvasAudioJobs`、`CanvasAudioJobInput`、`CanvasAudioJobTask`、`CanvasAudioJobOperation` 类型。
- 新增冬季雪景与任务反馈，默认关闭，宿主设置 `features.winter: true` 后启用，2027 年 3 月 1 日起自动停用。
- 修复刷新时读到保存前旧画布的问题，离页补交编辑时核对版本，避免覆盖他人修改。

## 0.4.0

- 本地工作台支持音频编辑、角色定声和配音模板。
- 画布原生 `#world` 新增标注覆盖层（`setMarkupOverlay`）与 Agent 忙碌空槽态（`setAgentBusyNodes`），并公开导出 `CanvasMarkupOverlay*` 相关类型。
- 卡片拖动结束时立即调度保存；网页版提示跟随原稿实际比例，参数被拒时不再显示重新生成。

## 0.3.2

- GPT 智能精抠以定长摘要保存复用目标卡的版本，避免长提示词使任务接续信息超限。

## 0.3.1

- 修复画布连线运行特效在常规重绘时缺失、拖动时重复叠加的问题。
- 序列帧去背景按相邻原帧滚动处理，降低长序列的峰值内存占用。
- GPT 智能精抠使用图片变体任务记录，支持宿主回填与跨页恢复，避免重复创建结果卡。

## 0.3.0

- 画布文档支持音频卡、角色音色卡和相关连线。共享媒体契约新增音频分段、逐字时间、编辑参数与音色信息类型。
- 本地工作台 0.0.43+ 可读取并保存已有音频和音色节点。

## 0.2.9

- 去背景弹窗区分「原图已是透明背景」与「背景复杂非纯色」失败提示，将状态提示置顶高亮，并避免整体半透明图片被误判为透明背景。
- 未选定有效背景色时禁用参数滑块、范围下拉与对比按钮，高亮「从原图取色」并在保存按钮旁显示禁用原因；单图模式首次打开非透明复杂背景图自动引导手动取色。

## 0.2.8

- 结果待确认时在模型卡片显示防重复生成提示，提供查询或刷新入口。
- 实时同步更新同一张画布时继续生成多视图、确认模型或下载模型包。生成提交前校验角色图、连线与质量并使用保存后的版本。

## 0.2.7

- 抠图期间来源图片被同路径覆盖、标记待处理或图集阶段变更时，放弃提交旧图结果。

## 0.2.6

- 抠图与调整抠图期间收到实时同步或其他端写入时，继续生成抠图结果；仅在来源卡删除、换图或切换画布时放弃。

## 0.2.5

- 刷新参考图的素材版本后收到本次同步确认时，继续提交图片生成。

## 0.2.4

- 修复实时更新打断图片提交，以及远端提示词和生成积分未及时显示的问题。
- Web 画布支持 Enter 提交、Shift+Enter 换行。空图卡可刷新已生成的原结果。

## 0.2.3

- 拖动已打开生图面板的卡片时，保留模型下拉和已选参数。
- 生图请求开始等待后立即显示「停止等待」。
- 旧版 Chromium 关闭文件选择器后恢复 Agent 命令、宿主编辑和连线。

## 0.2.2

- 修复旧版 Chromium 取消文件选择后，画布无法拖入或粘贴素材的问题。

## 0.2.1

- 修复 Release 内联 three 客户端时替换字符串被误解析导致的 3D 预览脚本语法错误。

## 0.2.0

- Web 生图的「素材规范」改名为「单体模式」。新建生图默认在 1:1 比例开启，显式开关优先。启用时显示效果标签，修改画布约束文案后立即更新标签。
- `getCanvasModelPreviewHtml` 支持传入 `{ hostScript, script }`，将宿主脚本放在预览客户端之前。字符串参数继续覆盖客户端脚本。
- `CanvasPageHost` 声明 `loadFailed`、`downloadUiSplit` 和 `openUiSplitEditor` 三个可选钩子，接入文档补充相关宿主契约。

## 0.1.2

- 补齐 `LICENSE`（MIT）与 `THIRD_PARTY_NOTICES.md`（收录 `dist/model-preview.mjs` 内联的 `three@0.180.0` MIT 许可文本），并在 `package.json` 声明 `license: "MIT"` 且打入发布 `.tgz`。

## 0.1.1

- 修复 `dist/types/presets.d.ts` 中对未随包发布的 5 份相对 `.json` 路径引用导致严格 TypeScript 消费方报 `TS2307` 的问题；改为自包含类型声明。
- 新增基于真实 `npm pack` 产物在隔离空目录运行 `tsc --strict --skipLibCheck false` 的回归校验，覆盖全部 8 个公开入口。

## 0.1.0

首个正式版本，由 Maker 本地控制台与 Maker Web 共用。

公开入口：

- `.` / `./browser`：页面、控制器、编码与宿主契约，`getCanvasPageHtml({ hostScript, themeScript })`。
- `./domain`：纯规则与 `executeDocumentCommand`，可在无 DOM 的 Node 中执行。
- `./contracts`、`./contracts/platform`：文档、媒体、模板、命令契约与平台适用性判断。
- `./presets`：内置模板、示例资源清单与 `demoResources` 纯函数（`demoResourceReference`、`demoResourceInfo` 等）。
- `./model-preview`：3D 预览页，构建期已内联 three 与 OrbitControls，消费方无需安装 three。
- `./template-cover`：模板封面与模板模型构建函数。

宿主契约：

- 页面通过 `hostScript` 提供 `createCanvasHost()`，主题通过可选 `themeScript` 注入；`getCanvasPageHtml` 没有 `themeStyles` 槽位。
- 宿主选项与钩子的默认行为见 `docs/本地与Web接入.md` 的速查表。
- 产物以 Chrome 74 为目标，保留函数名且不压缩。
