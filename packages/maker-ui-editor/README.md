# @taptap/maker-ui-editor

Maker UI 编辑器的共享包，包含 Chrome 74 浏览器单页，以及浏览器和 Node 各自的 UI 装配与校验入口。

| 入口                    | 形态                        | 用途                                                                                                                                          |
| ----------------------- | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `./page`（同 `.`）      | Chrome 74 浏览器单页（ESM） | Web 宿主把完整编辑器单页放进 iframe `srcdoc`                                                                                                  |
| `./ui-assembly`         | Node ESM 工具               | 把 UI 切片布局与素材装配成可交付的 UI；`pngjs` 为可选 peer 依赖；TypeScript 消费方显式导入时需安装 `@types/node`（`readAsset` 返回 `Buffer`） |
| `./ui-json-check`       | Node CommonJS 工具          | 校验 UI.json 结构与 NanoVG 调用                                                                                                               |
| `./ui-assembly/browser` | Chrome 74 浏览器 ESM        | 装配已经哈希校验的 UI 素材，并检查 UI.json 结构和资源引用                                                                                     |

## 浏览器 UI 装配

从 `@taptap/maker-ui-editor/ui-assembly/browser` 导入三个函数。浏览器需在安全上下文中运行，以使用 Web Crypto。宿主为每项素材提供 SHA-256，并通过 `resourceExists` 确认 UI 树中的资源引用。

```js
import {
  layoutFromBbox,
  assemble,
  checkDocument,
} from '@taptap/maker-ui-editor/ui-assembly/browser';

const layout = await layoutFromBbox({
  bbox,
  assets,
  bindings,
  confirmed: true,
  adaptation: { mode: 'screen', logicalShortSide: 720, safeArea: true },
});
const { ui } = await assemble(layout);
const { diagnostics } = checkDocument({ tree: ui, resourceExists });
```

如果 `contentRect` 只覆盖 PNG 的一部分，宿主须先按它裁切图片，更新素材的 `path`、`width`、`height` 和 `sha256`，再移除 `contentRect`。两个浏览器装配函数都会拒绝尚需裁切的素材。覆盖整张 PNG 的 `contentRect` 可以保留，Bbox 坐标沿用识别结果。

## `./page` 槽位

`buildUiEditorPageHtml({ hostScript, themeStyles, themeScript })` 有 3 个槽位：

| 槽位          | 是否必填 | 说明                                              |
| ------------- | -------- | ------------------------------------------------- |
| `hostScript`  | 必填     | 宿主脚本，须在编辑器启动前定义 `window.UrhoxHost` |
| `themeStyles` | **必填** | 宿主主题 CSS 文本，缺失会直接抛错                 |
| `themeScript` | 可选     | 主题脚本，默认空串                                |

注意与 `@taptap/maker-canvas` 的 `getCanvasPageHtml` 不同：画布只有 `hostScript` 与 `themeScript`，没有 `themeStyles`。

页面产物已降级到 Chrome 74，内联脚本与样式，不引用外部文件；`hostScript` 与 `themeScript` 原样插入，宿主须自行保证它们能在 Chrome 74 运行。

```js
import { buildUiEditorPageHtml } from '@taptap/maker-ui-editor/page';

const html = buildUiEditorPageHtml({
  hostScript, // 定义 window.UrhoxHost
  themeStyles, // 必填
  themeScript, // 可选
});
iframe.srcdoc = html;
```

## Web 接入

包保持 `private: true`，不发布公网 npm。按版本号接入，两种方式任选其一：

1. GitHub Release：Git tag 为 `maker-ui-editor-v0.1.0`，附件文件名 `taptap-maker-ui-editor-0.1.0.tgz`。

```bash
npm install https://github.com/taptap/instant-games-open-mcp/releases/download/maker-ui-editor-v0.1.0/taptap-maker-ui-editor-0.1.0.tgz
```

2. 按 tag 自构建：检出 `maker-ui-editor-v0.1.0`，执行 `npm ci`、`npm run maker:shared:build`，再进入 `packages/maker-ui-editor` 执行 `npm pack`。

升级时改成新版本号的 tag 与文件名，并对照 `CHANGELOG.md` 与 `api-surface.ui-editor.txt` 的变化。

## 源码依赖

本包单向依赖 `packages/maker-canvas` 的浏览器层（`browser/webTooltip.ts`、`browser/wheel.ts`），`maker-canvas` 不反向依赖本包。编辑器页面源码仍由 `src/maker/uiEditor/web/` 提供，构建时读取并预编译成静态片段；本地控制台继续按原路径服务该目录。

## 构建

```bash
npm run maker:ui-editor:build   # 只构建本包
npm run maker:shared:build      # 按顺序构建 canvas、ui-editor 并校验
```
