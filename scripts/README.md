# scripts

构建、打包、发布和资源维护脚本的索引。一次性或按需运行的验证脚本放在 `tests/`，
旧版 Open API MCP 专用的脚本放在 `legacy/scripts/`。

## 构建与打包

| 脚本                              | 用途                                              |
| --------------------------------- | ------------------------------------------------- |
| `build-cross-platform.js`         | `npm run build`：依次生成三个 bundle              |
| `bundle-server.js`                | 生成 `dist/server.js`（legacy Open API MCP 入口） |
| `bundle-proxy.js`                 | 生成 `dist/proxy.js`                              |
| `bundle-maker.js`                 | 生成 `dist/maker.js`                              |
| `build-maker-canvas.mjs`          | `npm run maker:canvas:build`                      |
| `build-maker-ui-editor-page.mjs`  | 生成单页 UI 编辑器 HTML                           |
| `build-ui-split-assemble.mjs`     | UI 切片产物组装                                   |
| `package-maker-client-plugins.js` | 打包 Codex / WorkBuddy 客户端插件                 |
| `package-maker-dsh-plugin.js`     | 打包 DSH Maker 插件                               |
| `prepare-maker-*.js`              | 生成客户端插件目录（codex / workbuddy / 主包）    |
| `prepare-maker-package.js`        | 准备独立 Maker npm 包                             |
| `release-openclaw-plugin.sh`      | `npm run openclaw:pack` / `publish`               |

## 版本与发布

`resolve-*` 解析版本号与发布源提交（如 `resolve-maker-source-ref.js`），`update-maker-plugin-version.js` 与
`update-maker-version-policy.cjs` 回写版本策略，`release-scope.cjs` 与
`check-release-scope.cjs` 判定改动归属，`generate-main-release-notes.cjs` 与
`semantic-release-main-analyzer.cjs` 生成主包发布说明。规则见 `docs/CI_CD.md`。

## 示例资源

| 脚本                            | 用途                                    |
| ------------------------------- | --------------------------------------- |
| `maker-demo-resources.mjs`      | 资源入库、无损压缩、校验、登记 CDN 地址 |
| `maker-demo-resource-check.mjs` | 打包前的资源与索引检查                  |
| `optimize-maker-demo.py`        | 资源无损压缩实现                        |
| `maker-ui-motion-assets.cjs`    | UI 动效示例素材定义                     |

流程见 `docs/MAKER_DEMO_RESOURCES.md`。

## 验证脚本（`tests/`）

`tests/test-maker-*.mjs` 与 `tests/test-maker-client-model.ts` 是按需运行的
UI / 画布 / 编辑器验收脚本，多数依赖 Playwright。常用入口：

```bash
npm run test:maker:ui-editor-page
npm run test:maker:canvas-ui
npm run test:maker:sequence-ui
npm run test:maker:ui-motion
node --test scripts/tests/test-maker-demo-resource-check.mjs
node --test scripts/tests/test-maker-demo-resource-verify.mjs
```

## 其它

`check-no-ci-skip.cjs`、`probe-windows-preview-launch.ps1` 与
`windows-launch-probe*.cjs` 用于 CI 与 Windows 预览启动探测；
`create-feature.sh` 生成新的业务模块骨架（旧版 Open API MCP 结构）。
