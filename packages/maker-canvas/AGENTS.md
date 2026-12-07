# Maker Canvas 双端开发规则（本地 Maker 工作台 / Maker Web）

本包同时服务 `local`（本地工作台）与 `web`（Maker Web）。修改 `packages/maker-canvas/` 时先看清双端边界，按下面 3 个剧本执行；完整契约见 [README.md](README.md) 与 [docs/本地与Web接入.md](docs/本地与Web接入.md)。

## 唯一边界地图

- **平台身份**：`store.platform`（`'local' | 'web'`，见 [src/contracts/platform.ts](src/contracts/platform.ts)）。
- **功能端归属表**：[src/browser/capabilities.ts](src/browser/capabilities.ts) 的 `CANVAS_FEATURE_PLATFORMS`：
  - `{}` = 双端共享；`{ platforms: ['web'] }` = 仅 Web（本地自动屏蔽）；`{ platforms: ['local'] }` = 仅本地（Web 自动屏蔽）。
- **宿主接口分组**：[src/browser/pageHost.ts](src/browser/pageHost.ts) 与 [src/browser/store.ts](src/browser/store.ts) 全部字段均按 `@platform both` / `@platform web` / `@platform local` 分组。
- **外观红线**：`host.appearance === 'web'`（`canvasWeb` / `options.web`）**只管皮肤样式与交互壳子，禁止拿它隐藏新业务功能**。

## 3 个开发剧本（双向对称）

### 剧本 1：新增单端独占功能（例：本地加音频卡片 / Web 加切图下载）

1. 在 `CANVAS_FEATURE_PLATFORMS` 登记 `{ platforms: ['local'] }` 或 `{ platforms: ['web'] }`，页面入口统一走 `canvasFeatureEnabled(host, feature)`，让对端自动屏蔽。
2. 宿主回调与 Store 方法一律可选，放入 `pageHost.ts` / `store.ts` 对应的 `@platform` 区块，并用 JSDoc 写明依赖。
3. **数据不互踩**：节点扩展字段保持可选；若新增节点类型（`CanvasNodeType`），同步核对 `contracts/document.ts` 与本地 `src/maker/canvas/files.ts` 校验，确保对端打开、保存含该数据的画布时不报错、不丢字段。

### 剧本 2：修改双端公共代码（拖拽、生成面板、保存、撤销、连线、模板）

1. 同步考虑 `default`（本地）和 `web` 两端状态，不凭单端形态假设交互。
2. 改完直接跑 `npm run maker:canvas:verify-dual`（涵盖类型、平台隔离、文档兼容与双外观浏览器回归）。

### 剧本 3：把对端已有的单端功能接过来

1. 看 `CANVAS_FEATURE_PLATFORMS` 和 `pageHost.ts` / `store.ts` 对应 `@platform` 区块注释，确认需补齐的宿主接口。
2. 宿主接齐后将 `CANVAS_FEATURE_PLATFORMS` 中对应项放开为 `{}`，跑 `npm run maker:canvas:verify-dual` 验证两端。

## 工程约束

- [src/browser/page.ts](src/browser/page.ts) 通过函数 `.toString()` 装配内联脚本：新增常量/helper 须同步注入页面并核对闭包与顺序。
- 禁止在本包内 `import` `src/maker/` 或 `legacy/`；脚本与快照读写必须兼容 Windows CRLF。
- 变更公开导出后跑 `npm run maker:shared:build` 与 `npm run maker:api-surface:update` 并核对 `api-surface.canvas.txt` diff。
