# Maker UI Editor 双端开发规则（本地 Maker 工作台 / Maker Web）

修改本目录（`packages/maker-ui-editor/`）或构建期依赖（`skills/maker-ui-workflow/scripts/assemble-ui-*.mjs`、`skills/lua-ui-to-json/scripts/ui-json-check.cjs`、`scripts/maker-ui-editor-page-core.mjs`）时必须遵循：

1. **双端入口分离**：Node 入口（`./ui-assembly`）服务本地 CLI/Skill，浏览器入口（`./ui-assembly/browser`）服务 Web 宿主，页面入口（`.` / `./page`）服务两端编辑器；不得破坏既有公开入口与参数契约（`buildUiEditorPageHtml` 的 `hostScript`、`themeStyles` 仍为必填）。
2. **构建与快照校验**：改动源码或构建期脚本后，必须运行 `npm run maker:shared:build` 及 `npx jest src/__tests__/makerSharedPackages.test.ts --runInBand`。有意变更公开导出时运行 `npm run maker:api-surface:update` 并核对 `api-surface.ui-editor.txt` diff。
3. **跨平台换行兼容**：读取 HTML 模板、脚本和快照文件时必须归一化 `\r\n` 为 `\n`，避免 Windows 检出 CRLF 导致构建或测试失败。
4. **本地与 Web 同步说明**：变更编辑规则、装配逻辑或校验条件时，核对本地工作台 UI 编辑器及 `scripts/tests/test-maker-ui-layout.mjs` 回归，并在 PR 说明双端影响。
