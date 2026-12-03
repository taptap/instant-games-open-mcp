# 贡献指南

面向希望参与 TapTap Maker 开发的新同学。读完这一页应该能：把仓库跑起来、找到要改的模块、
交出符合仓库规范的 PR。

## 环境准备

| 依赖   | 版本           | 用途                                        |
| ------ | -------------- | ------------------------------------------- |
| Node   | 18.14.1 及以上 | 全部构建、测试与 CLI                        |
| npm    | 随 Node 提供   | 依赖安装（仓库用 `package-lock.json` 锁定） |
| Python | 3.9 及以上     | 资源 `.meta` 生成、示例资源无损压缩         |
| Git    | 任意近期版本   | Maker 项目克隆、提交与发布流程              |

可选：Playwright 用于画布 / UI 编辑器的浏览器验收；未安装时相关脚本会明确提示。

```bash
git clone https://github.com/taptap/instant-games-open-mcp.git
cd instant-games-open-mcp
npm ci
npm run build              # dist/server.js、dist/proxy.js、dist/maker.js
npm run maker:shared:build # 共享包 dist + 冒烟 + API 快照校验
```

## 仓库地图

| 想改什么                        | 从这里开始                                                      |
| ------------------------------- | --------------------------------------------------------------- |
| Maker CLI、MCP tools、控制台    | `src/maker/`，专题文档 `docs/MAKER.md`、`docs/MAKER_CONSOLE.md` |
| 创作画布的页面与交互            | `packages/maker-canvas/`，控制台宿主在 `src/maker/canvas/`      |
| 内置 UI 编辑器                  | `src/maker/uiEditor/web/`（源码）、`packages/maker-ui-editor/`  |
| 本地与 legacy 共用的基础层      | `src/shared/`，只允许被单向依赖                                 |
| MCP proxy 与多项目连接          | `src/mcp-proxy/`，专题文档 `docs/PROXY.md`                      |
| 客户端插件（Codex / WorkBuddy） | `plugins/sources/`，产物由 `scripts/prepare-maker-*.js` 生成    |
| 内置 Skill                      | `skills/`，清单见 `skills/README.md`                            |
| 旧版小游戏 / H5 Open API MCP    | `legacy/open-api-mcp/`，维护说明见 `legacy/README.md`           |

依赖方向是硬约束：`src/* → src/shared/ ← legacy/`。
`src/shared/` 里出现 import `legacy/` 或 `native/` 就是 bug；`packages/maker-canvas/` 也不得
反向 import `src/maker/`。

## 分支与提交

- 不直接向 `main` 提交。Maker 版本开发用 `dev/<版本号>`（如 `dev/0.0.44`），先从最新
  `origin/main` 创建；非版本开发的新功能用 `feature/`，修 bug 用 `fix/`。
- 一个 PR 只做一件事。不要夹带无关模块的格式化漂移或工具重生成产物。
- Commit 遵循 Conventional Commits：`feat`、`fix`、`refactor`、`perf`、`docs`、`chore`、
  `test`、`ci`、`build`、`style`；type/scope 用小写英文，subject 不以句号结尾，每行不超过 100 字符。
- 不使用 `WIP`、`temp` 作为提交消息。未完成的工作用 `git stash` 或正式提交保存。
- 禁止 `git reset --hard`、`git checkout -- .` 等破坏性清理；不要覆盖他人的未提交修改。

## 本地验证

提交前至少跑与改动相关的部分，PR 前跑完整一轮：

```bash
npm run lint                # ESLint（src / legacy / maker-canvas）
npm run format:check        # Prettier
npm run build               # 三个 bundle
npm test                    # 全量 Jest
```

共享包改动额外执行：

```bash
npm run maker:canvas:check  # 共享画布类型检查（domain + browser）
npm run maker:shared:build  # 构建两个共享包 + Node 冒烟 + API 快照只读比对
```

UI / 画布改动按需跑浏览器验收（需要 Playwright）：

```bash
npm run test:maker:ui-editor-page
npm run test:maker:canvas-ui
npm run test:maker:sequence-ui
npm run test:maker:ui-motion
```

示例资源改动：

```bash
npm run maker:resources:prepare
node --test scripts/tests/test-maker-demo-resource-check.mjs
node --test scripts/tests/test-maker-demo-resource-verify.mjs
```

## 双端共享包 API 快照

`packages/maker-canvas/api-surface.canvas.txt` 与
`packages/maker-ui-editor/api-surface.ui-editor.txt` 记录两个共享包的公开导出。
`maker:shared:build` 会**只读比对**这两份快照，缺失或与 `.d.ts` 不一致时直接失败。

有意变更公开 API 时：

```bash
npm run maker:api-surface:update   # 重新生成两份快照
git diff packages/*/api-surface.*.txt   # 逐行确认增删是否都是预期
```

不要手改快照；也不要靠“跑一次构建”让 CI 通过——门禁不会回写文件。

## PR 检查清单

- [ ] 改动范围单一，不夹带无关文件（`git diff --cached --stat` 自查）
- [ ] `npm run lint`、`npm run format:check`、`npm run build` 通过
- [ ] `npm test` 全绿
- [ ] 动了共享包：`npm run maker:shared:build` 通过，快照按预期更新
- [ ] 动了 CLI / MCP / 插件：相关 Skill 与文档同步更新
- [ ] 文档里的相对链接都指向真实存在的文件
- [ ] 没有提交凭证、临时图片、调查记录或本地调试脚本
- [ ] 需要确认的行为变化已写进 PR 描述

## 文档维护

- `README.md` 面向使用者，描述稳定能力与入口。
- `docs/` 面向开发与排障，维护完整流程、协议、参数与历史兼容约束。
- `skills/` 面向 Agent，维护可执行的任务路由与操作顺序。
- `AGENTS.md` 是仓库规则唯一维护入口；`CLAUDE.md` 只引用它。

不要因为一次实现或一次排查就往 `AGENTS.md` 追加临时记录；只对一个模块成立的规则放进该模块文档。
