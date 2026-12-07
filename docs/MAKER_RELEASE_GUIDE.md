# Maker MCP 发版指南（`@taptap/maker`）

本指南面向日常发版同学，说明如何通过 GitHub Actions 的 **Publish Maker Package** 手动发布 `@taptap/maker` 测试版（`beta`）和正式版（`latest`）。

> 底层 CI/CD 架构、主包发布隔离与 Release PR 门禁细节见 [CI_CD.md](./CI_CD.md)。

## 一图看懂

![Maker MCP 发版一图看懂](./images/maker-release-flow.png)

---

## 高频场景照着选（全程 0 输入框）

入口：**GitHub 仓库 → Actions → Publish Maker Package → Run workflow**

### 场景 1：在开发分支发 Beta 测试包

适合：正在 `dev/0.0.43-beta.3`（或任意分支）开发，需要发一个 beta 给同学测试。

| 下拉项                                | 选择                                   |
| ------------------------------------- | -------------------------------------- |
| **Use workflow from**（顶部选分支）   | 选你的分支（例如 `dev/0.0.43-beta.3`） |
| **Release channel**（`tag`）          | `beta`（默认）                         |
| **Build source**（`source`）          | `current-branch`（默认）               |
| **Version bump**（`bump`）            | `patch`（默认）                        |
| **Dry run (no publish)**（`dry_run`） | 不勾选（默认）                         |

> 选完顶部分支后，下面全部保持默认，直接点 **Run workflow** 即可。

---

### 场景 2：从测过的最新 Beta Tag 原样转正式版（推荐）

适合：刚测完线上最新 beta（例如 `0.0.43-beta.2`），期间 `main` 合入了别人新的代码，希望正式版与测过的 beta **源码 100% 一致**。

| 下拉项                                | 选择                                            |
| ------------------------------------- | ----------------------------------------------- |
| **Use workflow from**（顶部选分支）   | 保持 **`main`**（保证跑最新 CI 逻辑）           |
| **Release channel**（`tag`）          | 选 **`latest`**                                 |
| **Build source**（`source`）          | 选 **`latest-beta-tag`**                        |
| **Version bump**（`bump`）            | `patch`（默认，会自动对齐该 beta 的核心版本号） |
| **Dry run (no publish)**（`dry_run`） | 不勾选                                          |

结果：自动读取 npm 线上最新 `beta` 版本对应的 Git tag（如 `maker-v0.0.43-beta.2`），精确切回该节点构建 `0.0.43`、在**同一提交**打上 `maker-v0.0.43`，并基于最新 `main` 单独提 Policy PR（自动开启 `auto-merge`）。

> **注意**：在顶部 **Use workflow from** 切到 **Tags** 会运行**该 tag 当时的 workflow 文件**。因此只有**包含当前新版 workflow 之后打出的新 tag** 才具备新选项和 Policy PR 隔离；早于本次改版的旧 tag（例如 `maker-v0.0.43-beta.2`）请始终在顶部保持 **`main`**，通过 **`Build source = latest-beta-tag`** 发布，不要从顶部直接切换旧 tag。

---

### 场景 3：演练打包不真发

勾选 **Dry run (no publish)** 即可：完整跑完 lint、类型、测试、打包与 `taptap-maker help` 冒烟，但**不发 npm、不打 tag、不建 Release、不建 PR**。

---

## 选项速查

| 选项                     | 可选值                               | 说明                                                                                                 |
| ------------------------ | ------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| **Release channel**      | `beta` / `latest` / `next` / `alpha` | npm dist-tag，默认 `beta`，正式发版选 `latest`。                                                     |
| **Build source**         | `current-branch` / `latest-beta-tag` | `current-branch` 构建顶部所选分支/Tag；`latest-beta-tag` 自动构建线上最新 beta 对应的 Git tag 提交。 |
| **Version bump**         | `patch` / `minor` / `major`          | 默认 `patch`（沿当前线递增）；需要跨 minor/major 时选 `minor` 或 `major`。                           |
| **Dry run (no publish)** | 勾选 / 不勾选                        | 默认不勾选；勾选后只检验与打包，不执行发布写操作。                                                   |

---

## 常见问题

### Q1：顶部「Use workflow from」下拉框里翻不到我的开发分支？

仓库分支较多时 GitHub 下拉框只默认展示一部分，在下拉框顶部搜索栏**输入关键字（如 `beta.3`）过滤选中**即可。

### Q2：从 `dev/*` 分支或历史 Beta Tag 发版，Policy PR 会把旧代码或开发分支代码混进 `main` 吗？

**不会。** 发布成功后，workflow 会在独立目录重新检出最新 `main`，**只修改 `config/maker-version-policy.json`** 再提 PR，并自动请求 `auto-merge`。

### Q3：发版一般要跑多久？多人同时点会撞版本号吗？

常规未改动示例资源时跳过全量远端下载，并命中 npm 缓存，约 **3 分钟**；同时配置了 `concurrency` 排队锁，多人同时点击会自动串行排队、绝不撞版本号。
