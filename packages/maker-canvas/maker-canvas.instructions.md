---
applyTo: 'packages/maker-canvas/**'
---

# Maker Canvas 双端开发指令

修改 `packages/maker-canvas/**` 时必须遵守同目录 `AGENTS.md`：

1. **一级功能双端一致**：不做永久单端分叉；底层实现差异走 `CanvasPageHost` / `CanvasDocumentStore` 注入（按 `@platform both | web | local` 分组）。
2. **小业务细节原地隔离**：只改当前端细节时直接用 `store.platform === 'web' | 'local'` 包住，不破坏另一端默认逻辑；`appearance === 'web'`（`canvasWeb`）只管皮肤外观，不藏业务逻辑；零碎差异不乱加开关表。
3. **单端先加新功能必补对端 TODO**：若另一端本次未同步适配，必须在代码处写明 `// TODO(local): ...` 或 `// TODO(web): ...` 并在 PR 注明，保证双端后续补齐一致；节点新增字段保持可选。
4. **改公共逻辑跑双端自检**：运行 `npm run maker:canvas:verify-dual`；变更公开导出同步更新 `api-surface.canvas.txt`。
