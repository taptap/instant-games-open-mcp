# skills

仓库内置的 11 个 Maker Skill。每个目录下是 `SKILL.md` 加可选 `references/`、`scripts/`。
它们是给 Agent 执行的任务路由，不是纯文档。

## 清单

| Skill                            | 用途                                                             |
| -------------------------------- | ---------------------------------------------------------------- |
| `taptap-maker-local`             | 初始化、克隆、检查、预览、同步、提交 Maker 游戏；打开控制台      |
| `taptap-maker-dev-kit-guide`     | 解释克隆项目时安装的本地 AI dev kit 内容与用法                   |
| `taptap-maker-plugin-lifecycle`  | 插件与旧独立 MCP 的迁移、恢复、验证流程                          |
| `update-taptap-mcp`              | 升级本地 Maker MCP 包与客户端配置                                |
| `maker-project-check`            | 检查本地 Maker 项目的架构与资源，再发布                          |
| `maker-ui-workflow`              | UI 设计稿拆解、切图、布局复原                                    |
| `maker-ui-bbox-workflow`         | 「UI 拆分和拼装」流程的执行与复核                                |
| `maker-scene-furniture-workflow` | 场景家具独立入场模板：首尾帧动作参考                             |
| `maker-sprite-stack-workflow`    | 精灵堆叠伪 3D 模板：四视图切层（俯视/横版车轮分离）与 UrhoX 接入 |
| `maker-hd2d-scene-workflow`      | 横版 2.5D 景深光影模板：6 层 Plane.mdl + Zone 雾与实时光影       |
| `seedream-ui-workflow`           | 用 Seedream 图层分离把 UI 设计稿切成独立 PNG                     |
| `ui-split`                       | 把 UI 设计稿切分为独立透明素材，保留 Bbox 与文字                 |
| `lua-ui-to-json`                 | 把 UrhoX Lua UI 提取为 `.ui.json` 并诊断                         |

## 构建期依赖（不只是一份说明）

下面三个文件被构建流程真实引用，改它们等于改产物，必须同步校验：

| 文件                                                   | 被谁使用                                        |
| ------------------------------------------------------ | ----------------------------------------------- |
| `skills/maker-ui-workflow/scripts/assemble-ui-lib.mjs` | `packages/maker-ui-editor` 的 `./ui-assembly`   |
| `skills/lua-ui-to-json/scripts/ui-json-check.cjs`      | `packages/maker-ui-editor` 的 `./ui-json-check` |
| `skills/lua-ui-to-json/runtime/MakerNanoVG.lua`        | UI 编辑器的 NanoVG 校验与预览                   |

改动这三处后必须执行：

```bash
npm run maker:shared:build              # 重新打包共享包
npm run test:maker:ui-editor-page       # UI 编辑器单页验收
node --test scripts/tests/test-maker-ui-layout.mjs
```

涉及公开导出变化时，按 `CONTRIBUTING.md` 的说明运行
`npm run maker:api-surface:update` 并确认快照 diff。

## 维护约定

- `SKILL.md` 的 `description` 决定触发时机，改动后同步检查是否有测试断言其文案
  （`src/__tests__/makerPublicSurface.test.ts` 与各插件打包测试）。
- Skill 面向 Agent，写可执行步骤和判定条件，不要堆背景资料。
- 新增 Skill 时同步更新本表，并检查 `scripts/prepare-maker-*.js` 是否需要打包它。
