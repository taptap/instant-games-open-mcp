# Copilot Instructions

> This file provides guidance to GitHub Copilot when working with this repository.

## Language Preference

**IMPORTANT: All responses, PR descriptions, commit message bodies, and comments MUST be written in Chinese (Simplified).**

> Note: Commit message type and scope should remain in English (e.g., `feat(proxy):`, `fix(auth):`), only the subject and body can be in Chinese.

---

## Request Handling

When mentioned with `@copilot` in PR comments, follow this unified workflow:

### Workflow: Review → Fix → Summarize

**Trigger keywords**: `审核`, `review`, `检查`, `看一下`, `帮我看`, `修复`, `fix`, `改一下`, `修改`, `实现`, `添加`

**Actions**:

1. **Review** - Analyze the code changes and identify issues
2. **Fix** - Create fixes for identified issues (if any)
3. **Summarize** - Reply with a summary in Chinese, including:
   - Issues found
   - Changes made
   - Recommendations

### Example Requests

| User says                 | Action                   |
| ------------------------- | ------------------------ |
| `@copilot 审核这个PR`     | Review → Fix → Summarize |
| `@copilot review this PR` | Review → Fix → Summarize |
| `@copilot 帮我看看代码`   | Review → Fix → Summarize |
| `@copilot 修复这个问题`   | Review → Fix → Summarize |

---

## Commit Message Convention

This repository uses [Conventional Commits](https://www.conventionalcommits.org/) specification.

**All commits MUST follow this format:**

```
<type>(<scope>): <subject>

[optional body]

[optional footer]
```

### Rules

1. **Use proper commit format** (Note: Copilot's built-in "Initial plan" commit is an internal Coding Agent mechanism and is automatically ignored by commitlint)

   Avoid these formats for manual commits:
   - `WIP`
   - `temp`
   - `test`
   - Any message without a type prefix

2. **Use one of these types:**
   - `feat:` - New feature (triggers minor version)
   - `fix:` - Bug fix (triggers patch version)
   - `docs:` - Documentation only (no release)
   - `style:` - Code style (no release)
   - `refactor:` - Code refactoring (triggers patch version)
   - `perf:` - Performance improvement (triggers patch version)
   - `test:` - Adding tests (no release)
   - `chore:` - Maintenance tasks (no release)
   - `ci:` - CI configuration (no release)

3. **Subject rules:**
   - Use imperative mood ("add" not "added")
   - Don't capitalize first letter
   - No period at the end
   - 5-100 characters

### Examples

✅ Good:

```
feat(proxy): add cookie sticky session support
fix(auth): handle expired token refresh
refactor(api): simplify error handling
chore: update dependencies
```

❌ Bad (avoid for manual commits):

```
WIP
Added new feature
fix bug
temp commit
```

### For Planning/Investigation

If you need to commit work-in-progress or planning notes, use:

```
chore(planning): initial investigation for feature X
docs(notes): document approach for issue #123
```

---

## Branch Naming Convention

- Use `fix/` as the default branch prefix.
- Use `feature/` only for a confirmed new feature that should trigger a minor version bump.
- Do not choose `feature/` merely because the change is large or spans multiple commits.
- When the release impact is unclear, use `fix/` and keep the commit type aligned with the actual change.

---

## Code Style & Standards

### TypeScript

- Use TypeScript for all new code
- Enable strict mode (`strict: true`)
- Prefer `interface` over `type` for object shapes
- Use explicit return types for public functions
- Avoid `any` - use `unknown` if type is truly unknown

### Naming Conventions

| Type       | Convention                       | Example               |
| ---------- | -------------------------------- | --------------------- |
| Files      | camelCase                        | `cookieJar.ts`        |
| Classes    | PascalCase                       | `CookieJar`           |
| Functions  | camelCase                        | `getCookieHeader`     |
| Constants  | UPPER_SNAKE_CASE                 | `MAX_RETRY_COUNT`     |
| Interfaces | PascalCase (optional `I` prefix) | `Cookie` or `ICookie` |
| Types      | PascalCase                       | `ProxyConfig`         |

### Code Organization

仓库当前主结构以 [AGENTS.md](../AGENTS.md) 为准，这里只是速览：

```
src/
├── maker/          # Maker CLI、MCP server、控制台、画布宿主、UI 编辑器宿主
├── shared/         # 本地与 legacy 共用的基础层（日志、环境变量、OAuth、生命周期）
├── mcp-proxy/      # 持久化 MCP proxy 与连接生命周期
├── version.ts      # 主包版本单一来源
└── __tests__/      # Jest 单测
packages/
├── maker-canvas/     # 双端共享画布（页面、编辑规则、合同类型、内置模板）
└── maker-ui-editor/  # 双端共享 UI 编辑器产物（浏览器单页 + 两个 Node 工具）
legacy/
└── open-api-mcp/   # 旧版小游戏/H5 Open API MCP：features/、core/、server.ts
```

旧版 Open API MCP 已整体迁到 `legacy/open-api-mcp/`（含 `features/`、`core/`、
`server.ts`）。**不要在根 `src/` 下新建 `src/features/` 或 `src/server.ts`**，
那是重构前的旧布局，现在会被当成越界改动。

依赖方向严格单向：`src/* → src/shared/ ← legacy/`。

### Documentation

- Add JSDoc comments for all public APIs
- Use English for code comments
- Include `@param`, `@returns`, `@throws` tags
- Add `@example` for complex functions

```typescript
/**
 * Creates a fetch wrapper that manages cookies automatically.
 * @param cookieJar - The CookieJar instance to use
 * @returns A fetch-compatible function
 * @example
 * const jar = new CookieJar();
 * const customFetch = createCookieFetch(jar);
 * const response = await customFetch('https://api.example.com');
 */
export function createCookieFetch(cookieJar: CookieJar): typeof fetch {
  // ...
}
```

### Error Handling

- Use custom error classes for domain-specific errors
- Always include error context (what operation failed)
- Log errors with structured information
- Never swallow errors silently

```typescript
// ✅ Good
try {
  await client.connect();
} catch (error) {
  console.error('[Proxy] Connection failed:', formatError(error));
  throw error;
}

// ❌ Bad
try {
  await client.connect();
} catch (error) {
  // silently ignore
}
```

---

## Code Review Guidelines

### Review Checklist

- [ ] Commit messages follow Conventional Commits format
- [ ] No TypeScript errors (`npm run build` passes)
- [ ] No ESLint errors (`npm run lint` passes)
- [ ] Code is properly formatted (`npm run format:check` passes)
- [ ] New public APIs have JSDoc documentation
- [ ] Error cases are handled appropriately
- [ ] No hardcoded secrets or credentials
- [ ] No unnecessary dependencies added

### When Suggesting Changes

Provide:

1. **What** - Clear description of the change
2. **Why** - Reason for the change
3. **How** - Code example if applicable

---

## Pull Request Guidelines

### PR Title Format

PR titles should follow Conventional Commits format:

```
feat(proxy): add cookie sticky session support
fix(auth): handle token refresh edge case
```

### PR Description Template

```markdown
## Summary

Brief description of changes.

## Changes

- Change 1
- Change 2

## Testing

How was this tested?

## Related Issues

Closes #123
```

### Before Submitting

1. Run `npm run build` - Ensure no TypeScript errors
2. Run `npm run lint` - Fix any linting issues
3. Run `npm run format` - Format code properly
4. Run `npm test` - Ensure tests pass
5. Update documentation if needed

---

## Dependency Management

### Installing Dependencies

**IMPORTANT: Always use `npm ci` instead of `npm install` for installing dependencies.**

| Command       | When to Use                                    |
| ------------- | ---------------------------------------------- |
| `npm ci`      | ✅ Installing dependencies (CI/review/testing) |
| `npm install` | ❌ Avoid - modifies package-lock.json          |

**Why?**

- `npm ci` installs exact versions from `package-lock.json`
- `npm ci` does NOT modify `package-lock.json`
- `npm install` may update lock file based on npm version differences

### Adding New Dependencies

If you need to add a new dependency:

```bash
# Add production dependency
npm install <package-name> --save

# Add dev dependency
npm install <package-name> --save-dev

# Then commit both package.json AND package-lock.json together
```

### Rules

1. **Never commit unrelated package-lock.json changes** - If lock file changes unexpectedly, discard those changes
2. **Use `npm ci` for code review** - This preserves the existing lock file
3. **Only modify lock file when intentionally updating dependencies**

---

## Architecture Rules

仓库的模块边界与不可违反约束以 [AGENTS.md](../AGENTS.md) 为唯一维护入口；
下面是快速核对清单。

### Module Dependencies

```
✅ Allowed:
- src/maker/*、src/mcp-proxy/* → src/shared/*
- packages/maker-canvas/、packages/maker-ui-editor/ → 更深层的共享源码
- legacy/* → src/shared/*

❌ Not Allowed:
- 任意模块 → legacy/（src/shared/ 反向依赖 legacy/ 是明确的 bug）
- packages/maker-canvas/ → src/maker/（共享包不得反向依赖宿主）
- src/maker/ 内部跨业务模块互相直接依赖
```

### Adding New Features

**Maker 能力（当前主线）**

1. 在 `src/maker/` 下对应的领域目录新增模块（如 `src/maker/cli/`、`src/maker/console/`）。
2. MCP tool/resource 沿用现有 `ToolRegistration`、`ResourceRegistration` 和模块自动注册机制，
   先参考同目录实现。
3. 跨端共用的画布逻辑放 `packages/maker-canvas/src/`，不要写进 `src/maker/canvas/`。
4. 改了共享包公开 API 时，运行 `npm run maker:api-surface:update` 并确认快照 diff。

**旧版 Open API MCP 能力（维护模式）**

只有确实需要维护旧模块时才动，全部位于 `legacy/open-api-mcp/`：在
`legacy/open-api-mcp/features/` 下建模块，并在 `legacy/open-api-mcp/server.ts` 注册。
不要为此在根 `src/` 恢复 `src/features/` 或 `src/server.ts`。

旧版脚手架：

```bash
./scripts/create-feature.sh
```

---

## MCP Tool Development

### Tool Definition

```typescript
export const myToolDefinition: ToolDefinition = {
  name: 'my_tool_name',
  description: 'Clear description of what the tool does. Include when to use it.',
  inputSchema: {
    type: 'object',
    properties: {
      param1: {
        type: 'string',
        description: 'Description of param1',
      },
    },
    required: ['param1'],
  },
};
```

### Tool Handler

```typescript
export async function handleMyTool(args: MyToolArgs): Promise<string> {
  // Validate inputs
  if (!args.param1) {
    throw new Error('param1 is required');
  }

  // Perform operation
  const result = await doSomething(args.param1);

  // Return JSON string
  return JSON.stringify(result, null, 2);
}
```

### Tool Guidelines

- Tool descriptions should be in English (for better AI understanding)
- Handler must return `Promise<string>` (JSON formatted)
- Include usage scenarios in description
- Validate all required inputs
- Handle errors gracefully with informative messages
