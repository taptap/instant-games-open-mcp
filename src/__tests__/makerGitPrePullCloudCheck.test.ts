/**
 * Pre-pull Maker cloud workspace check & post-pull HEAD verification tests.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { executeGitCommand } from '../maker/cli/git';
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

type CloudMode = 'normal' | 'status-503' | 'commit-timeout';

describe('Maker pre-pull cloud workspace check & HEAD verification', () => {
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
  let cloudMode: CloudMode;
  let cloudCalls: string[];

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-pre-pull-cloud-'));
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
    cloudMode = 'normal';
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

  async function cloudFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
    const url = new URL(String(input));
    const action = url.pathname.split('/').pop()!;
    cloudCalls.push(action);
    const json = (status: number, body: unknown) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });

    if (action === 'status') {
      if (cloudMode === 'status-503') {
        return json(503, { error: 'cloud workspace waking up' });
      }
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

    if (action === 'diff') {
      return json(200, {
        patch: git(server, ['diff']),
        staged: false,
      });
    }

    if (action === 'commit') {
      if (cloudMode === 'commit-timeout') {
        throw new Error('Maker cloud git commit timed out after 60000ms');
      }
      const body = JSON.parse(String(init?.body || '{}')) as {
        message: string;
        all?: boolean;
        expectedHead?: string;
      };
      const currentHead = git(server, ['rev-parse', 'HEAD']).trim();
      if (body.expectedHead && body.expectedHead !== currentHead) {
        return json(409, { code: 'HEAD_MISMATCH', message: 'HEAD changed' });
      }
      if (body.all) git(server, ['add', '-A']);
      const staged = git(server, ['diff', '--cached', '--name-only'])
        .trim()
        .split('\n')
        .filter(Boolean);
      if (staged.length === 0) {
        return json(200, { status: 'noop', commitSha: currentHead, changedFiles: 0 });
      }
      git(server, ['commit', '-m', body.message]);
      return json(200, {
        status: 'committed',
        commitSha: git(server, ['rev-parse', 'HEAD']).trim(),
        changedFiles: staged.length,
      });
    }

    throw new Error(`Unexpected cloud fetch: ${url}`);
  }

  test('git sync pauses with 3 choices when cloud workspace has uncommitted changes', async () => {
    fs.writeFileSync(path.join(server, 'scripts', 'main.lua'), '-- v2 modified in cloud\n');
    fs.writeFileSync(path.join(server, 'scripts', 'new_weapon.lua'), '-- 稚子之枪\n');

    const res = await executeGitCommand('sync', { target_dir: local }, []);
    expect(res.ok).toBe(false);
    expect(res.outcome).toBe('cloud_changes_detected');
    const cw = res.cloudWorkspace as { status: string; files: Array<{ path: string }> };
    expect(cw.status).toBe('dirty');
    expect(cw.files.map((f) => f.path)).toEqual(
      expect.arrayContaining(['scripts/main.lua', 'scripts/new_weapon.lua'])
    );
    const opts = res.options as Array<{ id: string }>;
    expect(opts.map((o) => o.id)).toEqual(['commit_then_pull', 'pull_committed_only', 'view_diff']);
    // Local file must not have been updated before user decides.
    expect(fs.readFileSync(path.join(local, 'scripts', 'main.lua'), 'utf8')).toBe('-- v1\n');
  });

  test('git sync --cloud-changes diff returns tracked patch and untracked list without pulling', async () => {
    fs.writeFileSync(path.join(server, 'scripts', 'main.lua'), '-- v2 modified in cloud\n');
    fs.writeFileSync(path.join(server, 'scripts', 'new_weapon.lua'), '-- 化生为剑\n');

    const res = await executeGitCommand('sync', { target_dir: local, cloud_changes: 'diff' }, []);
    expect(res.ok).toBe(true);
    expect(res.outcome).toBe('cloud_diff');
    expect((res.diff as { patch: string }).patch).toContain('-- v2 modified in cloud');
    expect((res.cloudWorkspace as { untrackedFiles: string[] }).untrackedFiles).toEqual([
      'scripts/new_weapon.lua',
    ]);
    expect(fs.existsSync(path.join(local, 'scripts', 'new_weapon.lua'))).toBe(false);
  });

  test('git sync --cloud-changes commit commits cloud changes first and verifies synced HEAD', async () => {
    fs.writeFileSync(path.join(server, 'scripts', 'main.lua'), '-- v2 modified in cloud\n');
    fs.writeFileSync(path.join(server, 'scripts', 'new_weapon.lua'), '-- 稚子之枪\n');

    const res = await executeGitCommand('sync', { target_dir: local, cloud_changes: 'commit' }, []);
    expect(res.ok).toBe(true);
    expect(res.outcome).toBe('updated');
    expect(res.headMatchesRemote).toBe(true);
    const serverHead = git(server, ['rev-parse', 'HEAD']).trim();
    expect(res.localHead).toBe(serverHead);
    expect(res.remoteHead).toBe(serverHead);
    expect((res.cloudWorkspace as { status: string; commitSha: string }).status).toBe(
      'committed_before_pull'
    );
    expect((res.cloudWorkspace as { commitSha: string }).commitSha).toBe(serverHead);
    expect(fs.readFileSync(path.join(local, 'scripts', 'new_weapon.lua'), 'utf8')).toBe(
      '-- 稚子之枪\n'
    );
  });

  test('git sync --cloud-changes committed-only pulls committed HEAD and warns cloud edits were skipped', async () => {
    fs.writeFileSync(path.join(server, 'scripts', 'new_weapon.lua'), '-- uncommitted\n');

    const res = await executeGitCommand(
      'sync',
      { target_dir: local, cloud_changes: 'committed-only' },
      []
    );
    expect(res.ok).toBe(true);
    expect(res.outcome).toBe('up_to_date');
    expect(res.headMatchesRemote).toBe(true);
    expect((res.cloudWorkspace as { status: string }).status).toBe('uncommitted_skipped');
    expect(String(res.message)).toContain('未提交修改未拉取');
    expect(fs.existsSync(path.join(local, 'scripts', 'new_weapon.lua'))).toBe(false);
  });

  test('git sync --cloud-changes commit reports outcomeUnknown without retrying on timeout', async () => {
    fs.writeFileSync(path.join(server, 'scripts', 'new_weapon.lua'), '-- timeout\n');
    cloudMode = 'commit-timeout';

    const res = await executeGitCommand('sync', { target_dir: local, cloud_changes: 'commit' }, []);
    expect(res.ok).toBe(false);
    expect(res.outcome).toBe('cloud_commit_outcome_unknown');
    expect(res.outcomeUnknown).toBe(true);
    expect(cloudCalls.filter((c) => c === 'commit')).toHaveLength(1);
  });

  test('git sync warns when cloud status is unavailable and still verifies local/remote HEAD', async () => {
    cloudMode = 'status-503';
    const res = await executeGitCommand('sync', { target_dir: local }, []);
    expect(res.ok).toBe(true);
    expect(res.outcome).toBe('up_to_date');
    expect(res.headMatchesRemote).toBe(true);
    expect((res.cloudWorkspace as { status: string }).status).toBe('unavailable');
    expect(String(res.message)).toContain('未能确认云端工作区');
  });

  test('cloud-status and cloud-diff accept --app-id even before local git clone exists', async () => {
    const emptyDir = path.join(root, 'empty-dir');
    fs.mkdirSync(emptyDir, { recursive: true });
    fs.writeFileSync(path.join(server, 'scripts', 'main.lua'), '-- cloud edit\n');

    const status = await executeGitCommand(
      'cloud-status',
      { target_dir: emptyDir, app_id: 'app-1' },
      []
    );
    expect(status.ok).toBe(true);
    expect(status.clean).toBe(false);

    const diff = await executeGitCommand(
      'cloud-diff',
      { target_dir: emptyDir, app_id: 'app-1' },
      []
    );
    expect(diff.ok).toBe(true);
    expect(String(diff.patch)).toContain('-- cloud edit');

    const precheck = await inspectCloudWorkspaceBeforePull('app-1', { pat: 'tmpct_test_pat' });
    expect(precheck.status).toBe('dirty');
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

    // Advance server HEAD while local stays at serverHead1; re-running cloneMakerProject fetches only.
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

  test('git sync rejects conflicting --app-id without calling cloud API or rewriting origin', async () => {
    const beforeOrigin = git(local, ['remote', 'get-url', 'origin']).trim();
    await expect(
      executeGitCommand(
        'sync',
        { target_dir: local, app_id: 'other-app', cloud_changes: 'commit' },
        []
      )
    ).rejects.toThrow('冲突的 --app-id');
    expect(cloudCalls).toEqual([]);
    expect(git(local, ['remote', 'get-url', 'origin']).trim()).toBe(beforeOrigin);
  });

  test('git sync checks local branch precondition before committing cloud changes', async () => {
    fs.writeFileSync(path.join(server, 'scripts', 'new_weapon.lua'), '-- uncommitted\n');
    git(local, ['checkout', '-b', 'feature/local-test']);
    const serverHeadBefore = git(server, ['rev-parse', 'HEAD']).trim();

    const res = await executeGitCommand('sync', { target_dir: local, cloud_changes: 'commit' }, []);
    expect(res.ok).toBe(false);
    expect(res.outcome).toBe('blocked');
    expect(cloudCalls).toEqual([]);
    expect(git(server, ['rev-parse', 'HEAD']).trim()).toBe(serverHeadBefore);
  });

  test('git sync --cloud-changes diff stays strictly read-only when cloud is clean or unavailable', async () => {
    // Advance remote with a committed change so a stray sync would update local.
    fs.writeFileSync(path.join(server, 'scripts', 'main.lua'), '-- v2 committed\n');
    git(server, ['add', '-A']);
    git(server, ['commit', '-m', 'v2']);

    const cleanDiff = await executeGitCommand(
      'sync',
      { target_dir: local, cloud_changes: 'diff' },
      []
    );
    expect(cleanDiff.ok).toBe(true);
    expect(cleanDiff.outcome).toBe('cloud_diff');
    expect(fs.readFileSync(path.join(local, 'scripts', 'main.lua'), 'utf8')).toBe('-- v1\n');

    cloudMode = 'status-503';
    const unavailableDiff = await executeGitCommand(
      'sync',
      { target_dir: local, cloud_changes: 'diff' },
      []
    );
    expect(unavailableDiff.ok).toBe(false);
    expect(unavailableDiff.outcome).toBe('cloud_status_unavailable');
    expect(fs.readFileSync(path.join(local, 'scripts', 'main.lua'), 'utf8')).toBe('-- v1\n');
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
