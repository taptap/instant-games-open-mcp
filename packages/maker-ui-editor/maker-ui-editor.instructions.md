---
applyTo: 'packages/maker-ui-editor/**'
---

# Maker UI Editor 双端开发指令

修改 `packages/maker-ui-editor/**` 时必须遵守同目录 `AGENTS.md`：

1. 保持页面入口（`.` / `./page`）、Node 入口（`./ui-assembly`）与浏览器入口（`./ui-assembly/browser`）契约兼容。
2. 改动后运行 `npm run maker:shared:build` 和 `src/__tests__/makerSharedPackages.test.ts`；公开导出变化同步更新 `api-surface.ui-editor.txt`。
3. 模板匹配与快照读取必须兼容 Windows CRLF（归一化 `\r\n` 为 `\n`）。
