# CHANGELOG

## 0.0.0

共享画布包保持 private，通过源码或 `dist` 产物被本地 Maker MCP 与 Maker Web 导入。

- 集中维护画布页面、编辑规则、业务交互和合同类型。
- 新增 `presets`、`model-preview`、`contracts/platform`、`template-cover` 子入口，
  让宿主按需引入，不必经过 `browser` 入口。
- 内置模板 JSON 与示例资源清单迁入 `src/presets/`，由本包作为唯一来源。
- `dist/model-preview.mjs` 内联 3D 预览浏览器脚本，导入后无需额外文件即可输出完整页面。
