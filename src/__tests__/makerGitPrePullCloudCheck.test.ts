/**
 * Non-blocking read-only cloud workspace notice & HEAD verification tests across
 * Maker pull entrypoints (`git sync`, console `pullConsoleGit`, and `cloneMakerProject`).
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { executeGitCommand } from '../maker/cli/git';
import { pullConsoleGit } from '../maker/console/gitPull';
import { cloneMakerProject, inspectCloudWorkspaceBeforePull } from '../maker/git';
import { saveProjectConfig } from '../maker/storage';

function git(cwd: string, args: string[]): string {
  const result = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Cloud Agent',
      GIT_AUTHOR_EMAIL: 'cloud@example.invalid',
      GIT_COMMITTER_NAME: 'Cloud Agent',
      GIT_COMMITTER_EMAIL: 'cloud@example.invalid',
    },
  });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr || result.stdout}`);
  }
  return result.stdout;
}

describe('Maker non-blocking cloud workspace notice on Git pulls', () => {
  const saved = {
    home: process.env.TAPTAP_MAKER_HOME,
    gitBase: process.env.TAPTAP_MAKER_GIT_BASE,
    apiBase: process.env.TAPTAP_MAKER_API_BASE,
    pat: process.env.PAT,
    fetch: global.fetch,
  };

  let root: string;
  let server: string;
  let local: string;
  let status503: boolean;
  let cloudCalls: string[];

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-pull-cloud-notice-'));
    const gitBase = path.join(root, 'git');
    server = path.join(gitBase, 'app-1.git');
    fs.mkdirSync(server, { recursive: true });
    git(server, ['init', '-b', 'main']);
    git(server, ['config', 'receive.denyCurrentBranch', 'updateInstead']);
    fs.writeFileSync(path.join(server, '.gitignore'), '.maker-mcp/\n');
    fs.mkdirSync(path.join(server, 'scripts'));
    fs.writeFileSync(path.join(server, 'scripts', 'main.lua'), '-- v1\n');
    git(server, ['add', '-A']);
    git(server, ['commit', '-m', 'base']);

    local = path.join(root, 'local');
    git(root, ['clone', server, local]);
    git(local, ['config', 'user.name', 'Local Dev']);
    git(local, ['config', 'user.email', 'local@example.invalid']);
    saveProjectConfig(local, { project_id: 'app-1', user_id: 'user-1' });

    process.env.TAPTAP_MAKER_HOME = path.join(root, 'maker-home');
    process.env.TAPTAP_MAKER_GIT_BASE = gitBase;
    process.env.TAPTAP_MAKER_API_BASE = 'https://maker.example.test/api/v1';
    process.env.PAT = 'tmpct_test_pat';
    status503 = false;
    cloudCalls = [];
    global.fetch = jest.fn(cloudFetch) as unknown as typeof fetch;
  });

  afterEach(() => {
    for (const [key, value] of [
      ['TAPTAP_MAKER_HOME', saved.home],
      ['TAPTAP_MAKER_GIT_BASE', saved.gitBase],
      ['TAPTAP_MAKER_API_BASE', saved.apiBase],
      ['PAT', saved.pat],
    ] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    global.fetch = saved.fetch;
    fs.rmSync(root, { recursive: true, force: true });
  });

  async function cloudFetch(input: string | URL | Request): Promise<Response> {
    const url = new URL(String(input));
    const action = url.pathname.split('/').pop()!;
    cloudCalls.push(action);
    const json = (status: number, body: unknown) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });

    if (action === 'status') {
      if (status503) return json(503, { error: 'cloud workspace waking up' });
      const files = git(server, ['status', '--porcelain=v1', '--untracked-files=all'])
        .split('\n')
        .filter(Boolean)
        .map((line) => ({
          path: line.slice(3),
          indexStatus: line[0],
          worktreeStatus: line[1],
        }));
      return json(200, {
        gitMode: 'standard',
        branch: 'main',
        head: git(server, ['rev-parse', 'HEAD']).trim(),
        clean: files.length === 0,
        files,
      });
    }

    throw new Error(`Unexpected cloud fetch: ${url}`);
  }

  test('git sync completes normally and attaches a read-only notice when cloud workspace is dirty', async () => {
    fs.writeFileSync(path.join(server, 'scripts', 'main.lua'), '-- v2 committed\n');
    git(server, ['add', '-A']);
    git(server, ['commit', '-m', 'v2']);
    const committedHead = git(server, ['rev-parse', 'HEAD']).trim();
    fs.writeFileSync(path.join(server, 'scripts', 'new_weapon.lua'), '-- 稚子之枪\n');

    const res = await executeGitCommand('sync', { target_dir: local }, []);
    expect(res.ok).toBe(true);
    expect(res.outcome).toBe('updated');
    expect(res.localHead).toBe(committedHead);
    expect(res.remoteHead).toBe(committedHead);
    expect(res.headMatchesRemote).toBe(true);
    expect(cloudCalls).toEqual(['status']);
    expect(String(res.message)).toContain('Maker 云端工作区存在 1 个未提交修改');
    const cw = res.cloudWorkspace as {
      status: string;
      fileSummary: string[];
      suggestion: string;
    };
    expect(cw.status).toBe('dirty');
    expect(cw.fileSummary).toEqual(['?? scripts/new_weapon.lua']);
    expect(cw.suggestion).toContain('taptap-maker git cloud-diff');
    expect(fs.readFileSync(path.join(local, 'scripts', 'main.lua'), 'utf8')).toBe(
      '-- v2 committed\n'
    );
    expect(fs.existsSync(path.join(local, 'scripts', 'new_weapon.lua'))).toBe(false);
  });

  test('git sync never blocks when cloud status endpoint returns 503', async () => {
    status503 = true;
    const res = await executeGitCommand('sync', { target_dir: local }, []);
    expect(res.ok).toBe(true);
    expect(res.outcome).toBe('up_to_date');
    expect(res.headMatchesRemote).toBe(true);
    expect((res.cloudWorkspace as { status: string }).status).toBe('unavailable');
  });

  test('console pullConsoleGit completes normally and appends read-only cloud notice when dirty', async () => {
    fs.writeFileSync(path.join(server, 'scripts', 'main.lua'), '-- v2 committed\n');
    git(server, ['add', '-A']);
    git(server, ['commit', '-m', 'v2']);
    fs.writeFileSync(path.join(server, 'scripts', 'sword.lua'), '-- 化生为剑\n');

    const res = await pullConsoleGit({
      projectPath: local,
      previewBlocks: async () => false,
    });
    expect(res.outcome).toBe('updated');
    expect(cloudCalls).toEqual(['status']);
    expect(res.message).toContain('Maker 云端工作区存在 1 个未提交修改');
    expect(res.cloudUncommittedFiles).toEqual(['?? scripts/sword.lua']);
    expect(res.cloudSuggestion).toContain('taptap-maker git cloud-diff');
  });

  test('console pullConsoleGit stays unaffected when cloud status is unavailable', async () => {
    status503 = true;
    const res = await pullConsoleGit({
      projectPath: local,
      previewBlocks: async () => false,
    });
    expect(res.outcome).toBe('up_to_date');
    expect(res.cloudUncommittedFiles).toBeUndefined();
    expect(res.message).toBe('本地代码已经和远端一致。');
  });

  test('cloneMakerProject verifies localHead vs remoteHead on clone and warns on stale fetch', async () => {
    const freshDir = path.join(root, 'fresh-clone');
    const cloned = await cloneMakerProject({
      appId: 'app-1',
      targetDir: freshDir,
      pat: 'tmpct_test_pat',
      userId: 'user-1',
    });
    const serverHead1 = git(server, ['rev-parse', 'HEAD']).trim();
    expect(cloned.status).toBe('cloned');
    expect(cloned.localHead).toBe(serverHead1);
    expect(cloned.remoteHead).toBe(serverHead1);
    expect(cloned.headMatchesRemote).toBe(true);

    fs.writeFileSync(path.join(server, 'scripts', 'main.lua'), '-- v2 committed\n');
    git(server, ['add', '-A']);
    git(server, ['commit', '-m', 'v2']);
    const serverHead2 = git(server, ['rev-parse', 'HEAD']).trim();

    const fetched = await cloneMakerProject({
      appId: 'app-1',
      targetDir: freshDir,
      pat: 'tmpct_test_pat',
      userId: 'user-1',
    });
    expect(fetched.status).toBe('fetched');
    expect(fetched.localHead).toBe(serverHead1);
    expect(fetched.remoteHead).toBe(serverHead2);
    expect(fetched.headMatchesRemote).toBe(false);
    expect(fetched.warnings.join('\n')).toContain('differs from origin/main');
  });

  test('inspectCloudWorkspaceBeforePull treats clean:false with empty files as unavailable', async () => {
    global.fetch = jest.fn(
      async () =>
        new Response(
          JSON.stringify({
            gitMode: 'standard',
            branch: 'main',
            head: 'abc1234',
            clean: false,
            files: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
    ) as unknown as typeof fetch;

    const precheck = await inspectCloudWorkspaceBeforePull('app-1', { pat: 'tmpct_test_pat' });
    expect(precheck.status).toBe('unavailable');
    expect(precheck.error).toContain('clean=false');
  });
});
