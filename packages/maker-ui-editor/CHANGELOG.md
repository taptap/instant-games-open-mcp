# CHANGELOG

## 0.0.0

从 Maker 仓库中抽出 UI 编辑器产物的独立包，仍是 private 包。

- `./page`：Chrome 74 浏览器单页产物，`buildUiEditorPageHtml` 零磁盘 IO 生成完整 HTML。
- `./ui-assembly`：`skills/maker-ui-workflow` 的装配实现，编译为 Node ESM。
- `./ui-json-check`：`skills/lua-ui-to-json` 的 UI.json 校验脚本，保持 CommonJS。
- 编辑器页面源码本期仍在 `src/maker/uiEditor/web/`，本包构建时读取并预编译；
  本地控制台与 Web 现有接入方式不变。
