# Maker UI 设计系统

`src/maker/designSystem/` 提供 SVG 编辑器、UI 编辑器、控制台和画布可以共用的视觉基线。页面可逐个接入，现有 `webTheme.ts` 继续提供主题切换与宿主同步。

## Tokens

| 目录                         | CSS 变量                                                                                                                                                         | 用途                                   |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| `typography`                 | `--mk-font-ui`、`--mk-font-mono`、`--mk-text-xs` 至 `--mk-text-lg`、`--mk-weight-medium`、`--mk-weight-semibold`                                                 | 中文界面、数据和代码的字体、字号及字重 |
| `surfaces`                   | `--mk-page`、`--mk-chrome`、`--mk-card`、`--mk-raised`、`--mk-input`、`--mk-hairline`、`--mk-hairline-strong`、`--mk-action-bg`、`--mk-action-ink`、`--mk-ink-*` | 页面、栏区、卡片、弹层和文字的层级     |
| `palette`                    | `--mk-blue-accent` / `-bg` / `-border` / `-ink`，其余色系同理                                                                                                    | 类别、状态和局部强调                   |
| `radii`、`spacing`、`zIndex` | `--mk-radius-*`、`--mk-space-*`、`--mk-z-*`                                                                                                                      | 圆角、间距和浮层层级                   |

明暗主题均使用不透明锌灰基底。用背景明度、细边框和间距区分层级。

### TapTap 品牌主色与克制视觉原则

- **品牌强调色**：默认使用 TapTap 青绿（深色 `--brand-accent: #15c5ce`，浅色 `--brand-accent: #009c96`），仅用于选中框、活跃标签、主按钮、滑块与智能对齐线；严禁赛博霓虹发光阴影或在面板内堆砌红/蓝/紫/绿四色彩色功能块按钮。
- **卡片头部无框图标**：卡片左上角仅展示无外框、无底色的纯线性类型图标（12–13px），紧接标题文字，不再外包边框盒子。
- **Toolbar 与 Inspector 分工**：
  - **悬浮 Toolbar（卡片上方）**：承载高频一级操作（图片：画圈修改、一键抠图、改图、超分、参考生 SVG、透明度、详细；SVG：微调布局、画幅、安全区、评审、详细、下载/交付），按功能规格用 `1px` 细竖线分组，按钮统一带线性图标。
  - **右侧 Inspector（详情栏）**：仅承载详细参数微调（调色、几何变换、去底容差、烘焙导出、图层树、完整画幅配置），保持扁平中性。
- **画布内原地编辑与统一窗口框**：
  - 局部操作（如画圈修改、SVG 内部图层微调）直接在画布内聚焦对象原地编辑，AI 生图/改图与画幅切换使用锚定轻浮窗（`.chrome.popover`），禁止随意弹出大半屏自造子页面。
  - 独立浏览类窗口（如 **资产预览**、项目验收台、AI 手册）统一复用 `.stage-modal-head` + `.stage-window-btn` 浏览器风格窗口 chrome，网格缩略图采用无框平面样式，禁止“大卡片套小卡片”。
- **对外文案约束**：生成中卡片在星火图形下方仅写 2–4 字简短状态（如 `生成中`、`重绘中`、`抠图中`、`超分中`），不出现截断长句，不向终端用户暴露内部工具代号。

六套哑光色系为 `blue`、`green`、`amber`、`coral`、`plum`、`crimson`。标签状态同时使用可读文字，可从色系取 `bg`、`border` 和 `ink` 成对使用。用 `accent` 表示焦点或选中，保持常用工具与面板中性。

## 图标

- 播放与时间轴：`play`、`pause`、`replay`、`prevKey`、`prevFrame`、`nextFrame`、`nextKey`、`addKey`、`loop`、`ghost`、`flag`、`diamond`
- 视图与绘制：`zoomIn`、`zoomOut`、`maximize`、`restore`、`chevronDown`、`target`、`grid`、`move`、`eye`、`eyeOff`、`droplet`、`crop`
- 对象与管理：`check`、`trash`、`copy`、`close`、`group`、`frame`、`backpack`、`quest`、`link`、`rename`、`sort`、`search`

`renderMakerIcon(name, size?)` 生成可内联的 SVG，默认 16 px，描边跟随 `currentColor`。图标本身是装饰，纯图标按钮由宿主加 `aria-label`。`listMakerIconNames()` 返回当前清单，未知图标名返回空字符串。

## 接入

- 前端入口或服务端页面模板从 `designSystem/index.ts` 导入 `buildDesignSystemCss()`，将生成的 CSS 放入页面的样式资源。沿用 `<html data-theme="light">` 切换浅色，其他情况用深色。TS 代码可直接读取 `MAKER_DESIGN_TOKENS`。
- 使用 `.mk-btn` 或 `.mk-btn.mk-btn-primary`、`.mk-icon-btn`、`.mk-pill`、`.mk-badge`、`.mk-panel`、`.mk-popover`、`.mk-splitter`、`.mk-empty`。标签可用 `data-tone="blue"` 等选择配色。浮层位置、显隐、键盘行为与分隔条拖动由调用方管理。
- 后端工具可调用 `getDesignSystemManifest()` 获取源码与文档路径、主题、色系和图标清单。MCP `maker_svg_canvas` 的 `action="capabilities"` 在 `designSystem` 字段公开该摘要。
