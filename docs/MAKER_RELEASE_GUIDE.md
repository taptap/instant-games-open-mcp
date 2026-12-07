# Maker MCP 发版指南（`@taptap/maker`）

本指南面向日常发版同学，说明如何通过 GitHub Actions 的 **Publish Maker Package** 手动发布 `@taptap/maker` 测试版（`beta`）和正式版（`latest`）。

> 底层 CI/CD 架构、主包发布隔离与 Release PR 门禁细节见 [CI_CD.md](./CI_CD.md)。

## 一图看懂

![Maker MCP 发版一图看懂](./images/maker-release-flow.png)

---

## 高频场景照着填

入口：**GitHub 仓库 → Actions → Publish Maker Package → Run workflow**

### 场景 1：在开发分支发 Beta 测试包

适合：正在 `dev/0.0.43-beta`（或任意分支）开发，需要发一个 beta 给同学测试。

| 字段                                | 填写                               |
| ----------------------------------- | ---------------------------------- |
| **Use workflow from**（顶部选分支） | 选你的分支，例如 `dev/0.0.43-beta` |
| `source_ref`                        | **留空**（默认构建该分支最新提交） |
| `tag`                               | `beta`                             |
| `version_mode`                      | `auto-last-number`（默认）         |
| `version`                           | 留空                               |
| `dry_run`                           | 不勾选（`false`）                  |

结果：自动发布下一个 beta 版本（如 `0.0.43-beta.1`），并自动给本次提交打 tag `maker-v0.0.43-beta.1` 和创建 GitHub Release。

---

### 场景 2：从测过的 Beta Tag 原样转正式版（推荐）

适合：已经测完 `0.0.43-beta.2`，但期间 `main` 合入了别人新的代码，希望正式版与测过的 beta **源码 100% 一致**。

| 字段                                | 填写                                                    |
| ----------------------------------- | ------------------------------------------------------- |
| **Use workflow from**（顶部选分支） | 保持 **`main`**（保证跑最新 CI 逻辑）                   |
| `source_ref`                        | 填 `0.0.43-beta.2`（或完整 tag `maker-v0.0.43-beta.2`） |
| `tag`                               | `latest`                                                |
| `version_mode`                      | `auto-last-number`（默认）                              |
| `version`                           | 留空                                                    |
| `dry_run`                           | 不勾选（`false`）                                       |

结果：workflow 会精确切回 `maker-v0.0.43-beta.2` 对应的 commit 构建并发布 `0.0.43`，在**同一个 commit** 打上 `maker-v0.0.43`，并基于最新 `main` 单独提一个只改 `config/maker-version-policy.json` 的 PR（自动开启 `auto-merge`）。

---

### 场景 3：改完脚本/构建逻辑，先 Dry-Run 演练

| 字段                  | 填写                                 |
| --------------------- | ------------------------------------ |
| **Use workflow from** | 选你的分支                           |
| `source_ref`          | 留空或填目标 tag / 分支 / commit SHA |
| `dry_run`             | **勾选（`true`）**                   |

结果：完整跑完 lint、类型检查、单测、打包与 `taptap-maker help` 冒烟，但**不会发 npm、不会打 tag、不会建 Release、也不会建 PR**。

---

## 参数速查

| 参数           | 必填 | 说明                                                                                                                                               |
| -------------- | ---- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `source_ref`   | 否   | 指定要构建的代码节点。支持 `maker-v0.0.43-beta.2`、版本号简写 `0.0.43-beta.2`、分支名 `dev/0.0.43-beta` 或 commit SHA；留空默认当前触发分支 HEAD。 |
| `tag`          | 否   | npm dist-tag，默认 `beta`，正式发版选 `latest`。                                                                                                   |
| `version_mode` | 是   | 默认 `auto-last-number`（按 npm 线上版本自动递增）；需要跨 minor/major 或指定精确版本时才切到 `manual`。                                           |
| `version`      | 否   | 仅 `version_mode=manual` 时填写，例如 `0.1.0` 或 `0.1.0-beta.1`。                                                                                  |
| `dry_run`      | 否   | 默认 `false`；勾选后只校验和打包，不执行任何发布写操作。                                                                                           |

---

## 发版前看一眼 Summary（预检提醒）

触发后第一步 `Resolve @taptap/maker version & source` 会在页面 Summary 输出本次发版的核对信息，遇到以下 3 种情况会显眼标出 ⚠️（**只提醒不硬拦**，确认无误即可）：

1. **目标提交未合入 `main`**（`ahead_of_main` / `diverged`）：从 `dev/*` 分支发 beta 属正常现象；发 `latest` 正式版时请确认是否符合预期。
2. **来源 Beta Tag 核心版本与目标版本不一致**：例如用 `0.0.43-beta.2` 发正式版时，期间已有人发过 `0.0.43` 导致自动算成了 `0.0.44`，提醒你核对版本号。
3. **手动改动了 major/minor**：核对当前线上版本与目标版本无误后再继续。

---

## 常见问题

### Q1：从 `dev/*` 分支或历史 Beta Tag 发版，自动提的 Policy PR 会把旧代码或开发分支代码混进 `main` 吗？

**不会。** 发布成功后，workflow 会在独立子目录重新检出最新 `main`，**只修改 `config/maker-version-policy.json`** 再提 PR，并自动请求 `auto-merge`。

### Q2：发版一般要跑多久？

常规改动未涉及示例资源（`resources/maker-demo` / 预设清单）时，会跳过耗时的全量远端资源重下校验（仍完整执行本地 SHA-256 与 CDN 链接检查），同时命中 npm 缓存，整体约 **3 分钟**左右。

### Q3：如果发版时多人同时点了触发会撞版本号吗？

**不会。** workflow 配有 `concurrency: publish-maker-package` 排队锁，会串行执行，且在真正 `npm publish` 前还会二次检查版本号未被占用。

### Q4：发完 `@taptap/maker` 还需要同步发客户端插件吗？

`@taptap/maker`、Codex/WorkBuddy 插件、DSH 插件相互独立、不自动级联。如需要同步发布新客户端插件，待 Policy PR 合入 `main` 后，按需手动触发对应的插件 workflow（见 [CI_CD.md](./CI_CD.md#56-maker-客户端插件发布工作流)）。
