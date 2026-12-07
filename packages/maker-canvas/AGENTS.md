# Maker Canvas 双端开发规则（本地 Maker 工作台 / Maker Web）

修改本目录（`packages/maker-canvas/`）前必须遵循以下规则；详细接入契约见 [README.md](README.md) 与 [docs/本地与Web接入.md](docs/本地与Web接入.md)。

## 1. 端归属声明（禁止把业务功能藏进 `canvasWeb`）

- 本包同时服务 `local`（本地 Maker 工作台）与 `web`（Maker Web）。
- **端专属功能统一在 [src/browser/capabilities.ts](src/browser/capabilities.ts) 的 `CANVAS_FEATURE_PLATFORMS` 登记适用端**（复用 [src/contracts/platform.ts](src/contracts/platform.ts) 的 `CanvasPlatform = 'local' | 'web'`）：
  - 仅 Web 端能力（如 `uiSplit` 切图与 ZIP 下载、`spriteGen`、`imageTools`）显式声明 `{ platforms: ['web'] }`，本地宿主（`store.platform === 'local'`）通过 `canvasFeatureEnabled(host, feature)` 自动屏蔽。
  - 仅本地能力显式声明 `{ platforms: ['local'] }`；双端能力留空 `{}`。
- `host.appearance === 'web'`（`canvasWeb` / `options.web`）**只控制视觉皮肤与壳子交互差异**，不得再用它作为业务功能开关把新能力对本地静默隐藏。
- 新增 `CanvasPageHost` 可选回调或改动共享行为时，必须在 PR 说明中明确写清 **Local / Web / CLI** 三端各自是「已接入」「不适用（已按平台屏蔽）」还是「待本地跟进」。

## 2. `.toString()` 页面装配与公开契约

- [src/browser/page.ts](src/browser/page.ts) 仍通过函数 `.toString()` 拼装内联脚本：新增或改动的常量/helper 必须同步注入页面脚本，检查闭包依赖、函数名与注入顺序。
- 禁止在本包内 `import` `src/maker/` 或 `legacy/`。
- 有意变更公开导出时，运行 `npm run maker:shared:build` 与 `npm run maker:api-surface:update` 并逐行核对 `api-surface.canvas.txt` diff。

## 3. 双端回归与跨平台验证

- 修改共享交互、生成面板、拖拽、状态同步或宿主钩子后，除 `npm run maker:canvas:check` 与相关 Jest 单测外，**必须用实际浏览器验证 `default`（本地）和 `web` 双外观**（例如运行 `node scripts/tests/test-maker-canvas-web-basics.mjs` 或对应定向用例），确认不破坏另一端已有操作。
- 任何构建脚本、模板替换或文本/快照比对必须兼容 Windows `CRLF`（读取后归一化 `\r\n` 为 `\n`）。
