---
applyTo: 'packages/maker-canvas/**'
---

# Maker Canvas 双端开发指令

修改 `packages/maker-canvas/**` 时必须遵守同目录 `AGENTS.md`：

1. **端归属统一登记**：页面级功能开关统一在 `src/browser/capabilities.ts` 的 `CANVAS_FEATURE_PLATFORMS` 声明适用端（`{ platforms: ['web'] }` / `{ platforms: ['local'] }` / `{}`），通过 `canvasFeatureEnabled(host, feature)` 控制，本地 `platform: 'local'` 自动屏蔽 Web 专属功能。禁止用 `if (canvasWeb)` / `if (options.web)` 隐藏新业务能力。
2. **明确三端范围**：新增 `CanvasPageHost` 钩子或改动共享交互时，在 PR 描述说明 Local / Web / CLI 各自的支持与屏蔽情况。
3. **双端与跨平台验证**：改共享交互后验证 `default` 与 `web` 双外观（如 `node scripts/tests/test-maker-canvas-web-basics.mjs`）；改公开导出同步更新 `api-surface.canvas.txt`；文本与模板处理兼容 Windows CRLF。
4. **模块边界**：禁止 import `src/maker/` 或 `legacy/`；通过 `.toString()` 注入页面的 helper 须同步检查闭包与注入顺序。
