# legacy

旧版小游戏 / H5 Open API MCP 的内部维护区。这里的代码仍随主包发布，但不再作为主要
开发入口；新功能优先落在 Maker 侧的 `src/maker/`。

## 依赖方向

- 只允许单向依赖：`legacy → src/shared`。
- `src/shared/` 不得 import `legacy/` 或 `native/` 下的任何文件，保证共享层可以单独被两边复用。
- 旧业务模块之间不要新增互相依赖；需要复用时下沉到 `src/shared/`。

## 打包与发布命令

```bash
npm run dev:legacy                       # tsx watch legacy/open-api-mcp/server.ts
node scripts/bundle-server.js             # 生成 dist/server.js
node scripts/bundle-proxy.js              # 生成 dist/proxy.js
npm run openclaw:pack                     # 打包 legacy/openclaw-dc-plugin
npm run docker:npm                        # 启动 legacy/docker/npm 的本地组合
```

发布流程、版本策略和 release guard 的说明仍以 `docs/CI_CD.md` 与
`docs/RELEASE_PR_GUARDS.md` 为准。
