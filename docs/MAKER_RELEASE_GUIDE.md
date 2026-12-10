# Maker MCP 发版指南（`@taptap/maker`）

本指南面向日常发版同学，说明如何通过 GitHub Actions 的 **Publish Maker Package** 在任意分支发布 `@taptap/maker` 测试版（`beta`）和正式版（`latest`）。

> 底层 CI/CD 架构、主包发布隔离与 Release PR 门禁细节见 [CI_CD.md](./CI_CD.md)。

## 一图看懂

![Maker MCP 发版一图看懂](./images/maker-release-flow.png)

---

## 怎么发版（只需选 2 下，0 输入框）

入口：**GitHub 仓库 → Actions → Publish Maker Package → Run workflow**

### 1. 在自定义分支发 Beta 测试包

| 下拉项                              | 选择                                   |
| ----------------------------------- | -------------------------------------- |
| **Use workflow from**（顶部选分支） | 选你的分支（例如 `dev/0.0.43-beta.3`） |
| **Release channel**                 | `beta`（默认）                         |

点 **Run workflow** → 自动按线上版本递增发布下一个 beta（如 `0.0.43-beta.3`），并自动打 tag `maker-v0.0.43-beta.3` 和创建 GitHub Release。

---

### 2. 发正式版（Release）

| 下拉项                              | 选择                                                  |
| ----------------------------------- | ----------------------------------------------------- |
| **Use workflow from**（顶部选分支） | 选测完的自定义分支（如 `dev/0.0.43-beta.3`）或 `main` |
| **Release channel**                 | 选 **`latest`**                                       |

点 **Run workflow** → 从所选分支当前提交自动发布下一个稳定版（如 `0.0.43`）。正式发布前请核对该提交是否已测试；选择 `main` 不保证源码与测过的 beta 一致。若从开发分支发布，发完后记得通过 PR 合回 `main`。

---

## 常见问题

### Q1：顶部「Use workflow from」下拉框里翻不到我的开发分支？

分支较多时 GitHub 下拉框默认只展示一部分，在下拉框搜索栏直接输入关键字（如 `beta.3`）即可筛选选中。

### Q2：为什么旧分支选出来界面还是老样子？

GitHub Actions 顶部选哪个分支就会加载那个分支里的 `.github/workflows/publish-maker.yml`。把最新 `main` 合并进你的旧分支后，即可看到最新的极简界面。

### Q3：从自定义分支发包，自动提的 Policy PR 会把开发分支代码混进 `main` 吗？

**不会。** 发包完成后 workflow 会在独立目录检出最新 `main`，**只更新 `config/maker-version-policy.json`** 再提 PR 并自动请求 `auto-merge`。

### Q4：自定义分支发版会跳过 Lint 或单测吗？

**不会。** 为避免发出坏包，发版前仍会完整执行 `npm run lint`、`npm run maker:canvas:check` 和 `npm test`；如未改动示例资源则会跳过重复的远端下载校验，整体约 3 分钟。
