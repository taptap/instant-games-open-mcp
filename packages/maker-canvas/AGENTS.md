# Maker Canvas 双端开发规则（本地 Maker 工作台 / Maker Web）

本包同时服务 `local`（本地工作台）与 `web`（Maker Web）。修改 `packages/maker-canvas/` 前遵循以下 4 条核心规则；完整接入说明见 [README.md](README.md) 与 [docs/本地与Web接入.md](docs/本地与Web接入.md)。

## 4 条双端铁律

1. **一级功能默认双端一致**
   - 画布一级功能本地和 Web 都要有，不做永久单端分叉；底层 100% 不同的部分（文件读写、存储、鉴权、对话侧栏）通过 [src/browser/pageHost.ts](src/browser/pageHost.ts) 与 [src/browser/store.ts](src/browser/store.ts) 注入（接口已按 `@platform both` / `web` / `local` 分组）。
2. **小业务细节差异用平台判断原地隔离**
   - 只改当前端的小业务细节（默认参数、小按钮显隐、弹框、文案等）时，直接用 `store.platform === 'web' | 'local'` 就地包住，**不得修改或破坏另一端的默认逻辑**。
   - `host.appearance === 'web'`（`canvasWeb`）只管皮肤外观与交互壳子，不要拿它藏业务判断；零碎差异不要强行抽重型抽象，也不需要事无巨细都往开关表里塞。
   - 仅当一方先上了依赖宿主的新流程、另一端暂未接齐宿主回调时，可先在 [src/browser/capabilities.ts](src/browser/capabilities.ts) 的 `CANVAS_FEATURE_PLATFORMS` 临时标单端做过渡屏蔽，接齐后放开为 `{}`。
3. **任意一端先加新功能，必须补另一端的 TODO（保持双端最终一致）**
   - 只要本端新增了功能、而另一端本次未同步适配，**必须在对应代码位置写明 `// TODO(local): ...` 或 `// TODO(web): ...`**（并在 PR 说明里列一句），写清另一端需要补什么；节点新增字段保持可选，不破坏对端读写保存。
4. **动公共逻辑必跑双端自检**
   - 改动拖拽、生成面板、保存、撤销、连线、模板等共用代码后，运行 `npm run maker:canvas:verify-dual`（涵盖类型、平台隔离、文档兼容与 `default` / `web` 双外观核心浏览器回归）。

## 工程约束

- [src/browser/page.ts](src/browser/page.ts) 通过函数 `.toString()` 装配内联脚本：新增常量/helper 须同步注入页面并核对闭包与顺序。
- 禁止在本包内 `import` `src/maker/` 或 `legacy/`；脚本与快照读写必须兼容 Windows CRLF。
- 变更公开导出后跑 `npm run maker:shared:build` 与 `npm run maker:api-surface:update` 并核对 `api-surface.canvas.txt` diff。
