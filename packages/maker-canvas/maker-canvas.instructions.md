---
applyTo: 'packages/maker-canvas/**'
---

# Maker Canvas 双端开发指令

修改 `packages/maker-canvas/**` 时必须遵守同目录 `AGENTS.md`：

1. **端归属统一登记**：所有单端功能在 `src/browser/capabilities.ts` 的 `CANVAS_FEATURE_PLATFORMS` 声明 `{ platforms: ['local'] }` 或 `{ platforms: ['web'] }`，入口走 `canvasFeatureEnabled(host, feature)` 让对端自动屏蔽。禁止用 `if (canvasWeb)` / `if (options.web)` 藏新业务功能。
2. **宿主接口按端分组**：新增 `CanvasPageHost` / `CanvasDocumentStore` 字段时放进对应 `@platform both | web | local` 区块并保持可选。
3. **数据前向兼容**：节点扩展字段保持可选，不因未知字段报错或保存丢数据；新增节点类型同步检查 `contracts/document.ts` 与 `src/maker/canvas/files.ts`。
4. **改完跑双端自检**：运行 `npm run maker:canvas:verify-dual` 验证双端与跨平台兼容；改公开导出同步更新 `api-surface.canvas.txt`。
