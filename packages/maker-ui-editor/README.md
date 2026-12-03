# @taptap/maker-ui-editor

Maker UI 编辑器产物的独立包。本包含两个**互不依赖**的产物：

| 入口              | 形态                        | 用途                                           |
| ----------------- | --------------------------- | ---------------------------------------------- |
| `./page`          | Chrome 74 浏览器单页（ESM） | Web 宿主把完整编辑器单页内联进 iframe `srcdoc` |
| `./ui-assembly`   | Node ESM 工具               | 把 UI 切片布局与素材装配成可交付的 UI          |
| `./ui-json-check` | Node CommonJS 工具          | 校验 UI.json 结构与 NanoVG 调用                |

三者不共享运行时状态：`./page` 是预编译好的浏览器片段，`./ui-*` 是纯 Node 工具。

## 源码依赖

本包单向依赖 `packages/maker-canvas` 的浏览器层
（`browser/webTooltip.ts`、`browser/wheel.ts`）。`maker-canvas` 不反向依赖本包。

编辑器页面源码仍由 `src/maker/uiEditor/web/` 提供，本阶段不物理搬迁，
构建时读取并预编译成静态片段。本地控制台继续按原路径直接服务该目录。

## Web 接入示例

```js
import { buildUiEditorPageHtml } from '@taptap/maker-ui-editor/page';

const html = buildUiEditorPageHtml({
  hostScript, // 定义 window.UrhoxHost
  themeStyles, // 宿主主题 CSS 文本
  themeScript, // 可选脚本
});
iframe.srcdoc = html;
```

`buildUiEditorPageHtml` 只读包内产物，不访问磁盘上的编辑器源码，
因此 Web 侧不需要仓库内的其他文件。

## 构建

```bash
npm run maker:ui-editor:build   # 只构建本包
npm run maker:shared:build      # 按顺序构建 canvas → ui-editor 并校验
```
