# CHANGELOG

版本遵循 semver。包保持 `private: true`，不发布到公网 npm registry，通过 GitHub Release 的 `.tgz` 或 Git tag 自构建接入。

0.x 阶段的约定：`package.json` 的 `exports` 与 `api-surface.ui-editor.txt` 快照内的导出就是公开契约。新增导出或入口升 minor；破坏性变更在 0.x 同样升 minor，并在本文件逐条注明；仅修复升 patch。

## 0.2.0

- 新增 `./ui-assembly/browser`，提供 Chrome 74 可用的异步装配函数、`checkDocument` 与 TypeScript 类型。摘要计算使用安全上下文中的 Web Crypto。
- Node 装配入口和浏览器入口共用布局逻辑，Node 入口仍同步执行并保持原有 CLI 接口。

## 0.1.1

- 补齐 `LICENSE`（MIT）与 `THIRD_PARTY_NOTICES.md`（收录 `dist/page/index.mjs` 内联的 `yoga-layout@3.2.1` MIT 许可文本），并在 `package.json` 声明 `license: "MIT"` 且打入发布 `.tgz`。

## 0.1.0

首个正式版本，包含互不依赖的两类产物。

公开入口：

- `.` / `./page`：Chrome 74 浏览器单页，`buildUiEditorPageHtml({ hostScript, themeStyles, themeScript })`，零磁盘 IO。
- `./ui-assembly`：UI 装配 Node ESM 工具（`assembleUiInput`），`pngjs` 为可选 peer 依赖。
- `./ui-json-check`：UI.json 校验 CommonJS 工具。

宿主契约：

- `hostScript`（必填）需定义 `window.UrhoxHost`；`themeStyles`（必填）为宿主主题 CSS；`themeScript`（可选）。
- 与 `@taptap/maker-canvas` 的页面入口不同：画布没有 `themeStyles` 槽位，UI 编辑器必须传。
- 编辑器页面源码仍在 `src/maker/uiEditor/web/`，构建时读取并预编译，本地控制台接入方式不变。
