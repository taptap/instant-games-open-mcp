/**
 * Maker build local-change guard tests.
 */

import { spawnSync } from 'node:child_process';
import archiver from 'archiver';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { McpError, ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import * as makerMcp from '../maker/server/mcp';
import { getMakerProjectKind, requireRegularMakerProject } from '../maker/cli/projects.js';

import proxySnapshot from '../maker/server/remoteProxyToolSnapshot.json';
import {
  buildCurrentDirectory,
  createBuildArgs,
  createRemoteProxyCallToolOptions,
  listMakerTools,
  MAKER_REMOTE_PROXY_EXPOSED_TOOL_NAMES,
  materializeRemoteProxyToolAssets,
  prepareRemoteProxyToolArgs,
  createRemoteProxyContext,
  createRemoteProxyProgressHandler,
  createRemoteRuntimeLogClient,
  refreshMakerPreview,
  formatBuildResult,
  formatToolException,
  formatStatus,
  formatAiDevKitStatus,
  formatClonePartialStateLines,
  formatMakerToolRegistrationCwdStatus,
  formatMakerProxyToolsStatusSafely,
  formatMakerRemoteSyncStatusSafely,
  inspectMakerQrcodeToolPreflight,
  inspectMakerProxyToolPreflight,
  inspectMakerProxyProjectContext,
  isSensitiveDiagnosticKey,
  resources,
  retryMakerProxyOperation,
  resolveMakerProjectContext,
  splitRemoteProxyToolPrivateArgs,
  stopExistingRuntimeLogWatcher,
  tools,
} from '../maker/server/mcp';
import {
  getMakerRemoteSyncFailureNextAction,
  inspectMakerDirectoryGitStatus,
  inspectMakerRemoteSyncStatus,
  pushMakerProject,
  readMakerProjectLocalChanges,
} from '../maker/git';
import { savePat, saveProjectConfig, saveTapAuth } from '../maker/storage';
import { AI_DEV_KIT_VERSION_METADATA_FILE } from '../maker/cli/devKit';
import {
  formatMakerProjectInitializationStatus,
  inspectMakerProjectInitialization,
} from '../maker/projectInitialization';
import {
  formatMakerProjectSettingsStatus,
  inspectMakerProjectSettings,
} from '../maker/projectSettings';
import type { MakerRemoteProxyManager } from '../maker/server/remoteProxyManager';
import { inspectMakerQrcodePreflight } from '../maker/qrcodePreflight';
import { executeQrcodeCommand } from '../maker/cli/qrcode';

jest.mock('../maker/cli/projects.js', () => ({
  ...jest.requireActual('../maker/cli/projects.js'),
  getMakerProjectKind: jest.fn(async () => 'regular'),
  requireRegularMakerProject: jest.fn(async () => undefined),
}));

describe('maker build local-change guard', () => {
  let tempDir: string;
  const originalMakerHome = process.env.TAPTAP_MAKER_HOME;
  const originalGitBase = process.env.TAPTAP_MAKER_GIT_BASE;
  const originalPat = process.env.PAT;
  const originalEnv = process.env.TAPTAP_MCP_ENV;
  const originalMakerWebUrl = process.env.TAPTAP_MAKER_WEB_URL;
  const originalDistribution = process.env.TAPTAP_MAKER_DISTRIBUTION;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-build-local-changes-'));
    process.env.TAPTAP_MAKER_HOME = path.join(tempDir, 'maker-home');
    runGit(['init']);
    runGit(['config', 'user.email', 'maker-test@example.test']);
    runGit(['config', 'user.name', 'maker-test']);
    fs.writeFileSync(path.join(tempDir, '.gitignore'), '.maker-mcp/\n', 'utf8');
    fs.mkdirSync(path.join(tempDir, 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(tempDir, 'scripts', 'main.lua'), '-- initial\n', 'utf8');
    runGit(['add', '.gitignore', 'scripts/main.lua']);
    runGit(['commit', '-m', 'chore: initial maker project']);
    runGit(['branch', '-M', 'main']);
    saveProjectConfig(tempDir, {
      project_id: 'app-1',
      user_id: 'user-1',
    });
  });

  it('keeps repeated status summaries local and checks the project type only in detail mode', async () => {
    savePat({ token: 'maker-pat' });
    jest.mocked(getMakerProjectKind).mockClear();
    jest.mocked(getMakerProjectKind).mockResolvedValueOnce('slice');
    for (const options of [{}, { detail: false }]) {
      const summary = await formatStatus({ targetDir: tempDir, ...options });
      expect(summary).toContain('project_kind: unchecked');
      expect(summary).toContain('仅普通项目');
      expect(summary).not.toContain('请检查登录或网络');
      expect(summary).not.toContain('使用 detail=true 确认类型');
    }
    expect(getMakerProjectKind).not.toHaveBeenCalled();

    fs.mkdirSync(path.join(tempDir, '.project'), { recursive: true });
    fs.writeFileSync(path.join(tempDir, '.project', 'project.json'), JSON.stringify({ name: 'g' }));
    const missingIdentitySummary = await formatStatus({ targetDir: tempDir });
    expect(missingIdentitySummary).toContain('仅普通项目');
    expect(missingIdentitySummary).toContain('切片项目走切片插件');
    expect(getMakerProjectKind).not.toHaveBeenCalled();
    fs.rmSync(path.join(tempDir, '.project'), { recursive: true, force: true });

    const detail = await formatStatus({ targetDir: tempDir, detail: true, skipRemoteSync: true });
    expect(getMakerProjectKind).toHaveBeenCalledTimes(1);
    expect(detail).toContain('project_kind: slice');
    expect(detail).toContain('切片插件');
    expect(detail).not.toContain('call generate_test_qrcode');
    expect(detail).not.toContain('可以继续构建');
  });

  it('distinguishes unknown project type diagnostics from a local summary', async () => {
    jest.mocked(getMakerProjectKind).mockResolvedValueOnce('unknown');
    const detail = await formatStatus({ targetDir: tempDir, detail: true, skipRemoteSync: true });
    expect(detail).toContain('project_kind: unknown');
    expect(detail).toContain('暂时无法从远端确认项目类型');
    expect(detail).not.toContain('call generate_test_qrcode');
    expect(detail).not.toContain('可以继续构建');
  });

  it.each(['regular', 'slice', 'unknown'] as const)(
    'preserves local configuration diagnostics for %s projects',
    async (kind) => {
      fs.mkdirSync(path.join(tempDir, '.project'), { recursive: true });
      fs.writeFileSync(path.join(tempDir, '.project', 'settings.json'), '{ bad json');
      if (kind === 'unknown') {
        jest.mocked(getMakerProjectKind).mockRejectedValueOnce(new Error('offline'));
      } else {
        jest.mocked(getMakerProjectKind).mockResolvedValueOnce(kind);
      }

      const detail = await formatStatus({ targetDir: tempDir, detail: true, skipRemoteSync: true });
      expect(detail).toContain('project_kind: ' + kind);
      expect(detail).toContain('invalid_settings_json: .project/settings.json');
      expect(detail).toContain('settings.json 无法解析为 JSON');
      if (kind === 'regular') {
        expect(detail).toContain('- can_build: no');
      } else {
        expect(detail).not.toContain('- can_build:');
        expect(detail).not.toContain('- can_generate_test_qrcode:');
        expect(detail).not.toContain('可以继续构建');
      }
    }
  );

  it.each(['generate_test_qrcode', 'add_test_whitelist', 'get_ad_config'])(
    'blocks %s for slices',
    async (name) => {
      jest.mocked(requireRegularMakerProject).mockRejectedValueOnce(new Error('切片项目'));
      await expect(makerMcp.checkMakerProxyProjectKind(name, tempDir)).rejects.toThrow('切片项目');
    }
  );

  it.each([false, true])(
    'blocks slice builds before submit or remote dispatch (skip submit: %s)',
    async (skip) => {
      jest.mocked(requireRegularMakerProject).mockRejectedValueOnce(new Error('切片项目'));
      const submitLocalChanges = jest.fn();
      const callRemoteBuild = jest.fn();
      await expect(
        buildCurrentDirectory({
          targetDir: tempDir,
          confirmRemoteBuildWithoutSubmit: skip,
          submitLocalChanges,
          callRemoteBuild,
        })
      ).rejects.toThrow('切片项目');
      expect(submitLocalChanges).not.toHaveBeenCalled();
      expect(callRemoteBuild).not.toHaveBeenCalled();
    }
  );

  afterEach(() => {
    if (originalMakerHome === undefined) {
      delete process.env.TAPTAP_MAKER_HOME;
    } else {
      process.env.TAPTAP_MAKER_HOME = originalMakerHome;
    }
    if (originalGitBase === undefined) {
      delete process.env.TAPTAP_MAKER_GIT_BASE;
    } else {
      process.env.TAPTAP_MAKER_GIT_BASE = originalGitBase;
    }
    if (originalPat === undefined) {
      delete process.env.PAT;
    } else {
      process.env.PAT = originalPat;
    }
    if (originalEnv === undefined) {
      delete process.env.TAPTAP_MCP_ENV;
    } else {
      process.env.TAPTAP_MCP_ENV = originalEnv;
    }
    if (originalMakerWebUrl === undefined) {
      delete process.env.TAPTAP_MAKER_WEB_URL;
    } else {
      process.env.TAPTAP_MAKER_WEB_URL = originalMakerWebUrl;
    }
    if (originalDistribution === undefined) {
      delete process.env.TAPTAP_MAKER_DISTRIBUTION;
    } else {
      process.env.TAPTAP_MAKER_DISTRIBUTION = originalDistribution;
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  test('reports clean Maker project state', async () => {
    const changes = await readMakerProjectLocalChanges(tempDir);

    expect(changes.hasChanges).toBe(false);
    expect(changes.files).toEqual([]);
  });

  test('reports local Maker project changes', async () => {
    fs.writeFileSync(path.join(tempDir, 'scripts', 'main.lua'), '-- changed\n', 'utf8');

    const changes = await readMakerProjectLocalChanges(tempDir);

    expect(changes.hasChanges).toBe(true);
    expect(changes.files).toEqual(['scripts/main.lua']);
  });

  const testArrowFilename = process.platform === 'win32' ? test.skip : test;

  testArrowFilename(
    'reports local Maker project changes when filenames contain arrow text',
    async () => {
      const fileName = 'scripts/name -> arrow.lua';
      fs.writeFileSync(path.join(tempDir, fileName), '-- changed\n', 'utf8');

      const changes = await readMakerProjectLocalChanges(tempDir);

      expect(changes.hasChanges).toBe(true);
      expect(changes.files).toContain(fileName);
    }
  );

  test('remote proxy context uses project local rnd environment config', () => {
    process.env.TAPTAP_MCP_ENV = 'production';
    saveTapAuth({
      kid: 'prod-kid',
      token: 'prod-token',
      mac_key: 'prod-mac-key',
    });
    process.env.TAPTAP_MCP_ENV = 'rnd';
    saveTapAuth({
      kid: 'rnd-kid',
      token: 'rnd-token',
      mac_key: 'rnd-mac-key',
    });
    delete process.env.TAPTAP_MCP_ENV;
    fs.mkdirSync(path.join(tempDir, '.maker'), { recursive: true });
    fs.writeFileSync(
      path.join(tempDir, '.maker', 'taptap-maker.local.json'),
      '{"env":"rnd"}\n',
      'utf8'
    );

    const proxy = createRemoteProxyContext({ targetDir: tempDir });
    const proxyConfig = JSON.parse(proxy.proxyConfigJson);

    expect(proxy.env).toBe('rnd');
    expect(proxy.serverUrl).toBe('https://fuping.agnt.xd.com/mcp/v1');
    expect(proxyConfig.server.env).toBe('rnd');
    expect(proxyConfig.auth.kid).toBe('rnd-kid');
    expect(proxyConfig.auth.mac_key).toBe('rnd-mac-key');
  });

  test('remote proxy context explicitly configures the long tool timeout and progress', () => {
    saveTapAuth({
      kid: 'rnd-kid',
      token: 'rnd-token',
      mac_key: 'rnd-mac-key',
    });

    const proxy = createRemoteProxyContext({ targetDir: tempDir });
    const proxyConfig = JSON.parse(proxy.proxyConfigJson);

    expect(proxyConfig.options.tool_call_timeout).toBe(60 * 60 * 1000);
    expect(proxyConfig.options.reset_timeout_on_progress).toBe(true);
    expect(proxyConfig.options.force_inject_progress_token).toBe(true);
    expect(proxyConfig.options.disable_standalone_sse).toBe(true);
    expect(proxyConfig.options.replayable_tools).toEqual(['build']);
  });

  test('remote proxy progress handler keeps upstream progress active without client token', () => {
    const extra = {
      sendNotification: jest.fn(),
    };

    const onprogress = createRemoteProxyProgressHandler(undefined, extra as never);

    expect(typeof onprogress).toBe('function');
    onprogress({ progress: 1, total: 100, message: '__keepalive__' });
    expect(extra.sendNotification).not.toHaveBeenCalled();
  });

  test('remote proxy progress handler forwards progress when client token exists', () => {
    const extra = {
      sendNotification: jest.fn().mockResolvedValue(undefined),
    };

    const onprogress = createRemoteProxyProgressHandler('client-token', extra as never);

    onprogress({ progress: 7, total: 100, message: 'working' });
    expect(extra.sendNotification).toHaveBeenCalledWith({
      method: 'notifications/progress',
      params: {
        progressToken: 'client-token',
        progress: 7,
        total: 100,
        message: 'working',
      },
    });
  });

  test('reports committed but unpushed Maker changes', async () => {
    const branch = prepareMakerRemote();
    fs.writeFileSync(path.join(tempDir, 'scripts', 'main.lua'), '-- committed only\n', 'utf8');
    runGit(['add', 'scripts/main.lua']);
    runGit(['commit', '-m', 'chore: committed only']);

    const changes = await readMakerProjectLocalChanges(tempDir);

    expect(changes.hasChanges).toBe(true);
    expect(changes.hasUnpushedCommits).toBe(true);
    expect(changes.files).toEqual([]);
    expect(changes.ahead).toContain(`origin/${branch}..HEAD`);
  });

  test('status detects remote commits and guides dirty workspaces before pull', async () => {
    runGit(['branch', '-M', 'main']);
    prepareMakerRemote();
    const remoteWorktree = cloneRemoteWorktree();
    writeRemoteScript(remoteWorktree);
    runGit(['add', 'scripts/remote.lua'], remoteWorktree);
    runGit(['commit', '-m', 'chore: remote update'], remoteWorktree);
    runGit(['push', 'origin', 'main'], remoteWorktree);
    fs.writeFileSync(path.join(tempDir, 'scripts', 'local.lua'), '-- local\n', 'utf8');

    const status = await inspectMakerRemoteSyncStatus(tempDir);

    expect(status.status).toBe('needs_pull');
    expect(status.behindCount).toBe(1);
    expect(status.hasLocalChanges).toBe(true);
    expect(status.nextAction).toContain('本地也有未提交改动');
    expect(status.nextAction).toContain('taptap-maker git sync');
    expect(status.nextAction).not.toContain('stash');
  });

  test('status allows straightforward pull when remote is ahead and workspace is clean', async () => {
    runGit(['branch', '-M', 'main']);
    prepareMakerRemote();
    const remoteWorktree = cloneRemoteWorktree();
    writeRemoteScript(remoteWorktree);
    runGit(['add', 'scripts/remote.lua'], remoteWorktree);
    runGit(['commit', '-m', 'chore: remote update'], remoteWorktree);
    runGit(['push', 'origin', 'main'], remoteWorktree);

    const status = await inspectMakerRemoteSyncStatus(tempDir);

    expect(status.status).toBe('needs_pull');
    expect(status.hasLocalChanges).toBe(false);
    expect(status.nextAction).toContain('工作区干净');
    expect(status.nextAction).toContain('taptap-maker git sync');
  });

  test('status fetch auth failures guide users to refresh Maker PAT', () => {
    const nextAction = getMakerRemoteSyncFailureNextAction({
      classification: 'auth',
      retryable: false,
      nextAction: '运行 `taptap-maker login` 重新完成 Maker 登录授权。',
    });

    expect(nextAction).toContain('taptap-maker login');
    expect(nextAction).not.toContain('pat-tokens');
    expect(nextAction).not.toContain('PAT 页面');
    expect(nextAction).not.toContain('粘贴');
    expect(
      getMakerRemoteSyncFailureNextAction({
        classification: 'auth',
        retryable: false,
        nextAction: '运行 `taptap-maker login` 重新完成 Maker 登录授权。',
      })
    ).not.toContain('控制台');
  });

  test('pushes committed but unpushed Maker changes when workspace is clean', async () => {
    const branch = prepareMakerRemote();
    fs.writeFileSync(path.join(tempDir, 'scripts', 'main.lua'), '-- committed only\n', 'utf8');
    runGit(['add', 'scripts/main.lua']);
    runGit(['commit', '-m', 'chore: committed only']);
    const head = readGit(['rev-parse', '--short', 'HEAD']).trim();

    const result = await pushMakerProject({ cwd: tempDir });

    expect(result.pushed).toBe(true);
    expect(result.committed).toBe(false);
    expect(result.commitHash).toBe(head);
    expect(result.status).toBe('pushed');
    expect(
      readGit(
        ['rev-parse', '--short', branch],
        path.join(process.env.TAPTAP_MAKER_GIT_BASE!, 'app-1.git')
      )
    ).toBe(`${head}\n`);
  });

  test('pushes an empty wake commit when explicitly allowed for a clean Maker project', async () => {
    const branch = prepareMakerRemote();

    const result = await pushMakerProject({
      cwd: tempDir,
      allowEmpty: true,
      message: 'chore: wake maker build server',
    });

    const head = readGit(['rev-parse', '--short', 'HEAD']).trim();
    const subject = readGit(['log', '-1', '--format=%s']).trim();

    expect(result.pushed).toBe(true);
    expect(result.committed).toBe(true);
    expect(result.commitHash).toBe(head);
    expect(result.message).toBe('chore: wake maker build server');
    expect(subject).toBe('chore: wake maker build server');
    expect(
      readGit(
        ['rev-parse', '--short', branch],
        path.join(process.env.TAPTAP_MAKER_GIT_BASE!, 'app-1.git')
      )
    ).toBe(`${head}\n`);
  });

  test('Maker submit preflight blocks a non-main branch even after Git pushed it', async () => {
    runGit(['branch', '-M', 'main']);
    prepareMakerRemote();
    runGit(['switch', '-c', 'selftest/non-main-guard']);
    runGit(['push', '-u', 'origin', 'HEAD']);
    fs.writeFileSync(path.join(tempDir, 'scripts', 'main.lua'), '-- branch guard\n', 'utf8');

    const result = await pushMakerProject({ cwd: tempDir });

    expect(result.status).toBe('clean');
    expect(result.committed).toBe(false);
    expect(result.failure?.classification).toBe('branch_not_allowed');
    expect(result.failure?.retryable).toBe(false);
    expect(result.failure?.stage).toBe('remote_sync');
    expect(result.failure?.nextAction).toContain('可以保留当前 Git 分支');
    expect(result.failure?.nextAction).not.toContain('远端已有新提交');
    expect(result.transientRetries).toBe(0);

    const output = formatBuildResult(
      {
        mode: 'submit_failed_before_build',
        projectRoot: tempDir,
        projectId: 'app-1',
        submitResult: result,
      },
      { elapsedMs: 1000, elapsed: '1s', progressEvents: 1 }
    );
    expect(output).toContain('- classification: branch_not_allowed');
    expect(output).toContain('Maker MCP 的同步和提交构建流程仅支持 main');
    expect(output).not.toContain('remote_git_error_first');
    expect(output).toContain('remote_build_status: not_started');
  });

  test('push fast-forwards Maker remote changes before committing local work', async () => {
    runGit(['branch', '-M', 'main']);
    const branch = prepareMakerRemote();
    const remoteWorktree = cloneRemoteWorktree();
    writeRemoteScript(remoteWorktree);
    runGit(['add', 'scripts/remote.lua'], remoteWorktree);
    runGit(['commit', '-m', 'chore: remote update'], remoteWorktree);
    runGit(['push', 'origin', 'main'], remoteWorktree);
    fs.writeFileSync(path.join(tempDir, 'scripts', 'main.lua'), '-- local\n', 'utf8');

    const result = await pushMakerProject({ cwd: tempDir });

    expect(result.status).toBe('pushed');
    expect(result.committed).toBe(true);
    expect(result.pushed).toBe(true);
    expect(result.failure).toBeUndefined();
    expect(fs.readFileSync(path.join(tempDir, 'scripts', 'remote.lua'), 'utf8')).toBe(
      '-- remote\n'
    );
    expect(
      readGit(
        ['rev-parse', '--short', branch],
        path.join(process.env.TAPTAP_MAKER_GIT_BASE!, 'app-1.git')
      )
    ).toBe(readGit(['rev-parse', '--short', 'HEAD']));
  });

  test('push preserves local files when the automatic fast-forward conflicts', async () => {
    runGit(['branch', '-M', 'main']);
    prepareMakerRemote();
    const remoteWorktree = cloneRemoteWorktree();
    fs.writeFileSync(path.join(remoteWorktree, 'scripts', 'main.lua'), '-- remote\n', 'utf8');
    runGit(['add', 'scripts/main.lua'], remoteWorktree);
    runGit(['commit', '-m', 'chore: remote update'], remoteWorktree);
    runGit(['push', 'origin', 'main'], remoteWorktree);
    fs.writeFileSync(path.join(tempDir, 'scripts', 'main.lua'), '-- local\n', 'utf8');
    const headBefore = readGit(['rev-parse', '--short', 'HEAD']).trim();

    const result = await pushMakerProject({ cwd: tempDir });

    expect(result.status).toBe('clean');
    expect(result.committed).toBe(false);
    expect(result.pushed).toBe(false);
    expect(result.failure?.stage).toBe('pull');
    expect(result.failure?.message).toContain('would be overwritten by merge');
    expect(fs.readFileSync(path.join(tempDir, 'scripts', 'main.lua'), 'utf8')).toBe('-- local\n');
    expect(readGit(['rev-parse', '--short', 'HEAD']).trim()).toBe(headBefore);
  });

  test.each([false, true, 'non-qr'])(
    'QR submit keeps confirmed developer across remote newline removal (saved retry=%s)',
    async (retry) => {
      fs.mkdirSync(path.join(tempDir, '.project'), { recursive: true });
      const file = path.join(tempDir, '.project/project.json');
      const config = {
        taptap_publish: { title: 'Game', category: 'puzzle', screen_orientation: 'portrait' },
      };
      fs.writeFileSync(file, JSON.stringify(config, null, 2) + '\n');
      runGit(['add', '.project/project.json']);
      runGit(['commit', '-m', 'chore: configure QR']);
      prepareMakerRemote();
      const remote = cloneRemoteWorktree();
      fs.writeFileSync(path.join(remote, '.project/project.json'), JSON.stringify(config, null, 2));
      runGit(['add', '.project/project.json'], remote);
      runGit(['commit', '-m', 'chore: QR normalization'], remote);
      runGit(['push', 'origin', 'main'], remote);
      expect(inspectMakerQrcodePreflight(tempDir, undefined, { developer_id: 290607 }).ok).toBe(
        true
      );
      if (retry) expect(inspectMakerQrcodePreflight(tempDir, undefined).ok).toBe(true);
      fs.writeFileSync(path.join(tempDir, 'scripts/main.lua'), '-- user changes\n');
      const headBefore = readGit(['rev-parse', 'HEAD']);
      const result = await pushMakerProject({
        cwd: tempDir,
        preserveQrcodeChoices: retry !== 'non-qr',
      });
      if (retry === 'non-qr') {
        expect(result.failure?.stage).toBe('pull');
        expect(result.pushed).toBe(false);
        expect(readGit(['rev-parse', 'HEAD'])).toBe(headBefore);
        expect(JSON.parse(fs.readFileSync(file, 'utf8')).taptap_publish.developer_id).toBe(290607);
        return;
      }
      expect(result.failure).toBeUndefined();
      expect(result.pushed).toBe(true);
      expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({
        ...config,
        taptap_publish: { ...config.taptap_publish, developer_id: 290607 },
      });
      expect(fs.readFileSync(path.join(tempDir, 'scripts/main.lua'), 'utf8')).toBe(
        '-- user changes\n'
      );
      expect(readGit(['status', '--porcelain']).trim()).toBe('');
      expect(readGit(['stash', 'list']).trim()).toBe('');
      expect(readGit(['rev-parse', 'HEAD'])).toBe(readGit(['rev-parse', 'origin/main']));
    }
  );

  test('QR CLI push completes post-receive checkout before QR reads new configuration, without an extra build', async () => {
    fs.mkdirSync(path.join(tempDir, '.project'), { recursive: true });
    const config = {
      project_id: 'app-1',
      version: '1.0.0',
      entry: 'scripts/main.lua',
      taptap_publish: { title: 'Game', category: 'puzzle', screen_orientation: 'portrait' },
    };
    fs.writeFileSync(
      path.join(tempDir, '.project/project.json'),
      JSON.stringify(config, null, 2) + '\n'
    );
    runGit(['add', '.project/project.json']);
    runGit(['commit', '-m', 'test: QR config baseline']);
    prepareMakerRemote();
    const remoteDir = path.join(process.env.TAPTAP_MAKER_GIT_BASE!, 'app-1.git');
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'qr-post-receive-workspace-'));
    const hook = path.join(remoteDir, 'hooks/post-receive');
    fs.writeFileSync(
      hook,
      `#!/bin/sh\nset -e\nexec git --git-dir="${remoteDir}" --work-tree="${workspace}" checkout -f main\n`,
      { mode: 0o755 }
    );
    const build = jest.fn();
    const submit = jest.fn(pushMakerProject);
    const call = jest.fn(async () => {
      expect(
        JSON.parse(fs.readFileSync(path.join(workspace, '.project/project.json'), 'utf8'))
          .taptap_publish.developer_id
      ).toBe(290607);
      expect(readGit(['rev-parse', 'HEAD']).trim()).toBe(
        readGit(['rev-parse', 'main'], remoteDir).trim()
      );
      return { content: [{ type: 'text' as const, text: 'fixture QR response, no network' }] };
    });
    try {
      const deps = {
        access: async () => ({ blocked: false }),
        readiness: () => ({ status: 'ready' as const }),
        prepare: inspectMakerQrcodePreflight,
        preflight: inspectMakerQrcodePreflight,
        submit,
        call,
        build,
      };
      expect(
        await executeQrcodeCommand(tempDir, undefined, deps, {
          confirmedBuild: true,
          publication: { developer_id: 290607 },
        })
      ).toMatchObject({ ok: true, requiresSync: false });
      expect(submit).toHaveBeenCalledTimes(1);
      expect(call).toHaveBeenCalledTimes(1);
      expect(build).not.toHaveBeenCalled();
      expect(readGit(['status', '--porcelain']).trim()).toBe('');
    } finally {
      fs.rmSync(workspace, { recursive: true, force: true });
      fs.rmSync(path.dirname(remoteDir), { recursive: true, force: true });
    }
  });

  test('push preserves the original recovery advice for non-conflict fast-forward failures', async () => {
    runGit(['branch', '-M', 'main']);
    prepareMakerRemote();
    const remoteWorktree = cloneRemoteWorktree();
    writeRemoteScript(remoteWorktree);
    runGit(['add', 'scripts/remote.lua'], remoteWorktree);
    runGit(['commit', '-m', 'chore: remote update'], remoteWorktree);
    runGit(['push', 'origin', 'main'], remoteWorktree);
    fs.writeFileSync(path.join(tempDir, '.git', 'index.lock'), '', 'utf8');

    const result = await pushMakerProject({ cwd: tempDir });

    expect(result.failure?.stage).toBe('pull');
    expect(result.failure?.message).toContain('index.lock');
    expect(result.failure?.nextAction).not.toContain('会覆盖本地修改');
    expect(result.failure?.nextAction).not.toContain('冲突文件');
  });

  test('push selected files still includes Maker generated .gitignore changes', async () => {
    runGit(['branch', '-M', 'main']);
    prepareMakerRemote();
    fs.appendFileSync(path.join(tempDir, '.gitignore'), '\n# local dev kit\nCLAUDE.md\n', 'utf8');
    fs.writeFileSync(path.join(tempDir, 'scripts', 'main.lua'), '-- changed\n', 'utf8');

    const result = await pushMakerProject({
      cwd: tempDir,
      files: ['scripts/main.lua'],
      message: 'chore: update maker project',
    });

    expect(result.status).toBe('pushed');
    expect(result.committed).toBe(true);
    const committedFiles = readGit(['show', '--name-only', '--format=', 'HEAD'])
      .trim()
      .split('\n')
      .filter(Boolean);
    expect(committedFiles).toEqual(['.gitignore', 'scripts/main.lua']);
  });

  test('push failure explains that remote forbidden directories cannot be submitted', async () => {
    runGit(['branch', '-M', 'main']);
    fs.appendFileSync(path.join(tempDir, '.gitignore'), 'server-only-cache/\n', 'utf8');
    runGit(['add', '.gitignore']);
    runGit(['commit', '-m', 'chore: ignore remote forbidden path']);
    prepareMakerRemote(
      [
        '#!/bin/sh',
        'while read old new ref; do',
        '  if git diff-tree --no-commit-id --name-only -r "$new" | grep -q "^server-only-cache/"; then',
        '    echo "matches forbidden pattern \\"server-only-cache/*\\"" >&2',
        '    exit 1',
        '  fi',
        'done',
        'exit 0',
      ].join('\n')
    );
    fs.mkdirSync(path.join(tempDir, 'server-only-cache'), { recursive: true });
    fs.writeFileSync(
      path.join(tempDir, 'server-only-cache', '_selftest_guardrail.txt'),
      'local\n',
      'utf8'
    );
    runGit(['add', '-f', 'server-only-cache/_selftest_guardrail.txt']);
    runGit(['commit', '-m', 'chore: force add remote forbidden file']);

    const result = await pushMakerProject({ cwd: tempDir });

    expect(result.status).toBe('failed_after_commit');
    expect(result.failure?.classification).toBe('forbidden_path');
    expect(result.failure?.stderr).toContain('matches forbidden pattern "server-only-cache/*"');
    expect(result.failure?.nextAction).toContain('远端禁止提交的路径或目录');
    expect(result.failure?.nextAction).toContain('从本地 commit 移除');
    expect(result.failure?.nextAction).not.toContain('粘贴新的 Maker PAT');

    const output = formatBuildResult(
      {
        mode: 'submit_failed_before_build',
        projectRoot: tempDir,
        projectId: 'app-1',
        submitResult: result,
      },
      { elapsedMs: 1000, elapsed: '1s', progressEvents: 1 }
    );
    expect(output).toContain('- classification: forbidden_path');
    expect(output).toContain('Maker 远端禁止提交');
    expect(output).toContain('移除这些路径');
  });

  test('build sync pushes committed but unpushed changes before remote build', async () => {
    const submittedCwds: string[] = [];
    const remoteBuildTargetDirs: string[] = [];
    prepareMakerRemote();
    fs.writeFileSync(path.join(tempDir, 'scripts', 'main.lua'), '-- committed only\n', 'utf8');
    runGit(['add', 'scripts/main.lua']);
    runGit(['commit', '-m', 'chore: committed only']);

    const result = await buildCurrentDirectory({
      targetDir: tempDir,
      submitLocalChanges: async (options) => {
        submittedCwds.push(options.cwd);
        return {
          branch: 'main',
          committed: false,
          commitHash: 'abc1234',
          pushed: true,
          status: 'pushed',
        };
      },
      callRemoteBuild: async (targetDir) => {
        remoteBuildTargetDirs.push(targetDir);
        return {
          mode: 'remote_build',
          projectRoot: tempDir,
          projectId: 'app-1',
          projectPath: 'app-1/workspace',
          serverUrl: 'https://maker.example.test/mcp',
          env: 'production',
          timeoutMs: 1000,
          buildArgs: {},
          resultText: 'ok',
        };
      },
    });

    expect(result.mode).toBe('remote_build');
    expect(submittedCwds.map(normalizePath)).toEqual([gitProjectRoot()].map(normalizePath));
    expect(remoteBuildTargetDirs.map(normalizePath)).toEqual([gitProjectRoot()].map(normalizePath));
  });

  test('reports .gitignore changes for build local-change guard', async () => {
    fs.appendFileSync(path.join(tempDir, '.gitignore'), '\n# local dev kit\nCLAUDE.md\n', 'utf8');

    const changes = await readMakerProjectLocalChanges(tempDir);

    expect(changes.hasChanges).toBe(true);
    expect(changes.files).toEqual(['.gitignore']);
  });

  test('includes .gitignore in build local-change prompts when game files changed', async () => {
    fs.appendFileSync(path.join(tempDir, '.gitignore'), '\n# local dev kit\nCLAUDE.md\n', 'utf8');
    fs.writeFileSync(path.join(tempDir, 'scripts', 'main.lua'), '-- changed\n', 'utf8');

    const changes = await readMakerProjectLocalChanges(tempDir);

    expect(changes.hasChanges).toBe(true);
    expect(changes.files).toEqual(['.gitignore', 'scripts/main.lua']);
  });

  test('formats clone partial state after a failed clone leaves local setup behind', () => {
    const targetDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-clone-partial-'));
    try {
      fs.mkdirSync(path.join(targetDir, '.git'), { recursive: true });
      fs.writeFileSync(
        path.join(targetDir, '.gitignore.dev-kit-before-clone'),
        'CLAUDE.md\n',
        'utf8'
      );
      fs.writeFileSync(path.join(targetDir, 'CLAUDE.md'), '# dev kit\n', 'utf8');
      for (const entry of ['examples', 'templates', 'urhox-libs']) {
        fs.mkdirSync(path.join(targetDir, entry), { recursive: true });
      }

      const text = formatClonePartialStateLines(targetDir).join('\n');

      expect(text).toContain('partial_state:');
      expect(text).toContain('- git_initialized: yes');
      expect(text).toContain('- project_bound: no');
      expect(text).toContain('- ai_dev_kit_present: yes');
      expect(text).toContain('- staged_dev_kit_gitignore: yes');
      expect(text).toContain('- safe_to_retry: yes');
    } finally {
      fs.rmSync(targetDir, { recursive: true, force: true });
    }
  });

  test('rejects Maker config inside a parent git repo without an independent project git root', async () => {
    fs.rmSync(path.join(tempDir, '.maker-mcp'), { recursive: true, force: true });
    const nestedMakerDir = path.join(tempDir, 'Tests', 'MacroTests');
    fs.mkdirSync(nestedMakerDir, { recursive: true });
    saveProjectConfig(nestedMakerDir, {
      project_id: 'nested-app',
      user_id: 'user-1',
    });

    await expect(readMakerProjectLocalChanges(nestedMakerDir)).rejects.toThrow(
      'must be an independent Git repository'
    );
  });

  test('reports unusable Maker git status when binding is inside a parent git repo', () => {
    fs.rmSync(path.join(tempDir, '.maker-mcp'), { recursive: true, force: true });
    const nestedMakerDir = path.join(tempDir, 'Tests', 'MacroTests');
    fs.mkdirSync(nestedMakerDir, { recursive: true });
    saveProjectConfig(nestedMakerDir, {
      project_id: 'nested-app',
      user_id: 'user-1',
    });

    const status = inspectMakerDirectoryGitStatus(nestedMakerDir);

    expect(status.issue).toBe('inside_parent_git_repo');
    expect(status.isUsableMakerGitRepo).toBe(false);
    expect(status.makerProjectRoot).toBe(nestedMakerDir);
    expect(normalizePath(status.gitRoot || '')).toBe(normalizePath(tempDir));
  });

  test('blocks submit from Maker config inside a parent git repo before touching git remote', async () => {
    fs.rmSync(path.join(tempDir, '.maker-mcp'), { recursive: true, force: true });
    const nestedMakerDir = path.join(tempDir, 'Tests', 'MacroTests');
    fs.mkdirSync(nestedMakerDir, { recursive: true });
    saveProjectConfig(nestedMakerDir, {
      project_id: 'nested-app',
      user_id: 'user-1',
    });

    await expect(pushMakerProject({ cwd: nestedMakerDir })).rejects.toThrow(
      'must be an independent Git repository'
    );
  });

  test('preserves Git inspection errors for an existing Maker repository', async () => {
    const gitConfig = path.join(tempDir, '.git', 'config');
    const head = readGit(['rev-parse', 'HEAD']);
    const originalConfig = fs.readFileSync(gitConfig, 'utf8');
    const invalidConfig = originalConfig + '\n[broken\n';
    fs.writeFileSync(gitConfig, invalidConfig, 'utf8');
    const submitLocalChanges = jest.fn();
    const callRemoteBuild = jest.fn();

    await expect(
      buildCurrentDirectory({ targetDir: tempDir, submitLocalChanges, callRemoteBuild })
    ).rejects.toThrow(/Git could not inspect[\s\S]+bad config line/i);
    expect(submitLocalChanges).not.toHaveBeenCalled();
    expect(callRemoteBuild).not.toHaveBeenCalled();

    const summary = await formatStatus({ targetDir: tempDir, skipRemoteSync: true });
    expect(summary).toContain('- git: git_inspection_failed');
    expect(summary).toContain('请查看详细状态中的 Git 错误');
    expect(summary).not.toContain('重新初始化');

    const detail = await formatStatus({ targetDir: tempDir, detail: true, skipRemoteSync: true });
    expect(detail).toContain('- status: git_inspection_failed');
    expect(detail).toContain('git_error: fatal: bad config line');
    expect(fs.readFileSync(gitConfig, 'utf8')).toBe(invalidConfig);

    fs.writeFileSync(gitConfig, originalConfig, 'utf8');
    expect(readGit(['rev-parse', 'HEAD'])).toBe(head);
  });

  test('syncs local changes before remote build by default', async () => {
    fs.writeFileSync(path.join(tempDir, 'scripts', 'main.lua'), '-- changed\n', 'utf8');
    const submitCwds: string[] = [];
    const remoteBuildTargetDirs: string[] = [];

    const result = await buildCurrentDirectory({
      targetDir: tempDir,
      submitLocalChanges: async (options) => {
        submitCwds.push(options.cwd);
        return {
          branch: 'main',
          committed: true,
          commitHash: 'abc1234',
          message: options.message || 'chore: update maker project',
          pushed: true,
          status: 'pushed',
        };
      },
      callRemoteBuild: async (targetDir) => {
        remoteBuildTargetDirs.push(targetDir);
        return {
          mode: 'remote_build',
          projectRoot: fs.realpathSync(tempDir),
          projectId: 'app-1',
          projectPath: 'app-1/workspace',
          serverUrl: 'https://maker.example.test/mcp',
          env: 'rnd',
          timeoutMs: 600000,
          buildArgs: { scriptsPath: 'scripts', entry: 'main.lua' },
          resultText: 'build ok',
        };
      },
    });

    expect(result.mode).toBe('remote_build');
    expect('submitResult' in result ? result.submitResult?.pushed : undefined).toBe(true);
    expect(submitCwds.map(normalizePath)).toEqual([normalizePath(fs.realpathSync(tempDir))]);
    expect(remoteBuildTargetDirs.map(normalizePath)).toEqual([
      normalizePath(fs.realpathSync(tempDir)),
    ]);
  });

  test('syncs local changes from a Maker project subdirectory', async () => {
    fs.writeFileSync(path.join(tempDir, 'scripts', 'main.lua'), '-- changed\n', 'utf8');
    const submitCwds: string[] = [];

    const result = await buildCurrentDirectory({
      targetDir: path.join(tempDir, 'scripts'),
      submitLocalChanges: async (options) => {
        submitCwds.push(options.cwd);
        return {
          branch: 'main',
          committed: true,
          commitHash: 'abc1234',
          pushed: false,
          status: 'failed_after_commit',
          failure: {
            stage: 'push',
            classification: 'remote_rejected',
            retryable: false,
            message: 'remote rejected',
            nextAction: 'pull/rebase before retrying Maker build',
          },
        };
      },
    });

    expect(result.mode).toBe('submit_failed_before_build');
    expect(submitCwds.map(normalizePath)).toEqual([normalizePath(fs.realpathSync(tempDir))]);
  });

  test('allows explicitly confirmed remote build to pass the local-change guard', async () => {
    fs.writeFileSync(path.join(tempDir, 'scripts', 'main.lua'), '-- changed\n', 'utf8');

    const result = await buildCurrentDirectory({
      targetDir: tempDir,
      confirmRemoteBuildWithoutSubmit: true,
    });

    expect(result.mode).toBe('build_context_failed_before_remote');
    expect('codeSubmitStatus' in result ? result.codeSubmitStatus : undefined).toBe(
      'skipped_by_user'
    );
    expect('buildFailure' in result ? result.buildFailure.message : '').toContain(
      'Tap auth not found'
    );
  });

  test('build request pushes an empty commit before remote build when project has no local changes', async () => {
    const submitOptions: Array<{ cwd: string; allowEmpty?: boolean; message?: string }> = [];
    const remoteBuildTargetDirs: string[] = [];

    const result = await buildCurrentDirectory({
      targetDir: tempDir,
      submitLocalChanges: async (options) => {
        submitOptions.push({
          cwd: options.cwd,
          allowEmpty: options.allowEmpty,
          message: options.message,
        });
        return {
          branch: 'main',
          committed: true,
          commitHash: 'wake123',
          message: options.message || 'chore: wake maker build server',
          pushed: true,
          status: 'pushed',
        };
      },
      callRemoteBuild: async (targetDir) => {
        remoteBuildTargetDirs.push(targetDir);
        return {
          mode: 'remote_build',
          projectRoot: fs.realpathSync(tempDir),
          projectId: 'app-1',
          projectPath: 'app-1/workspace',
          serverUrl: 'https://maker.example.test/mcp',
          env: 'rnd',
          timeoutMs: 600000,
          buildArgs: { scriptsPath: 'scripts', entry: 'main.lua' },
          resultText: 'build ok',
        };
      },
    });

    expect(result.mode).toBe('remote_build');
    expect('submitResult' in result ? result.submitResult?.pushed : undefined).toBe(true);
    expect(
      submitOptions.map((item) => ({
        ...item,
        cwd: normalizePath(item.cwd),
      }))
    ).toEqual([
      {
        cwd: normalizePath(fs.realpathSync(tempDir)),
        allowEmpty: true,
        message: 'chore: wake maker build server',
      },
    ]);
    expect(remoteBuildTargetDirs.map(normalizePath)).toEqual([
      normalizePath(fs.realpathSync(tempDir)),
    ]);
  });

  test('build request does not open Maker page when building committed remote version', async () => {
    fs.writeFileSync(path.join(tempDir, 'scripts', 'main.lua'), '-- changed\n', 'utf8');
    const remoteBuildTargetDirs: string[] = [];

    const result = await buildCurrentDirectory({
      targetDir: tempDir,
      confirmRemoteBuildWithoutSubmit: true,
      callRemoteBuild: async (targetDir) => {
        remoteBuildTargetDirs.push(targetDir);
        return {
          mode: 'remote_build',
          projectRoot: fs.realpathSync(tempDir),
          projectId: 'app-1',
          projectPath: 'app-1/workspace',
          serverUrl: 'https://maker.example.test/mcp',
          env: 'rnd',
          timeoutMs: 600000,
          buildArgs: { scriptsPath: 'scripts', entry: 'main.lua' },
          resultText: 'build ok',
        };
      },
    });

    expect(result.mode).toBe('remote_build');
    expect('submitResult' in result ? result.submitResult : undefined).toBeUndefined();
    expect('makerPageOpen' in result).toBe(false);
    expect(remoteBuildTargetDirs).toEqual([tempDir]);
  });

  test('defaults single-player build entry to scripts/main.lua when present', () => {
    const buildArgs = createBuildArgs(tempDir, {});

    expect(buildArgs).toMatchObject({
      scriptsPath: 'scripts',
      entry: 'main.lua',
    });
    expect(buildArgs).not.toHaveProperty('multiplayer');
  });

  test('does not default build entry when scripts/main.lua is missing', () => {
    fs.unlinkSync(path.join(tempDir, 'scripts', 'main.lua'));

    const buildArgs = createBuildArgs(tempDir, {});

    expect(buildArgs).not.toHaveProperty('scriptsPath');
    expect(buildArgs).not.toHaveProperty('entry');
    expect(buildArgs).not.toHaveProperty('multiplayer');
  });

  test('forwards an explicit single-player multiplayer setting', () => {
    const buildArgs = createBuildArgs(tempDir, {
      multiplayer: { enabled: false },
    });

    expect(buildArgs).toEqual({
      multiplayer: { enabled: false },
    });
  });

  test('does not inject single-player multiplayer default for explicit multiplayer entries', () => {
    const buildArgs = createBuildArgs(tempDir, {
      scriptsPath: 'scripts',
      entryClient: 'client_main.lua',
      entryServer: 'server_main.lua',
    });

    expect(buildArgs).toEqual({
      scriptsPath: 'scripts',
      entry_client: 'client_main.lua',
      entry_server: 'server_main.lua',
    });
  });

  test('keeps explicit build entry when user overrides the default', () => {
    const buildArgs = createBuildArgs(tempDir, {
      scriptsPath: 'custom',
      entry: 'boot.lua',
    });

    expect(buildArgs).toMatchObject({
      scriptsPath: 'custom',
      entry: 'boot.lua',
    });
  });

  test('project settings check allows runtime config but reports broken build fields', () => {
    fs.mkdirSync(path.join(tempDir, '.project'), { recursive: true });
    fs.writeFileSync(
      path.join(tempDir, '.project', 'settings.json'),
      JSON.stringify({
        $schema: '../schemas/settings.schema.json',
        sources: {
          engine: { tag: 'stable' },
          'engine-res': { tag: 'latest' },
          'official-res': { tag: 'stable' },
        },
        build: {
          generate_fs_path: true,
          output_dir: '../dist',
          asset_dirs: ['../assets', '../scripts'],
          asset_ignores: [],
        },
        '@runtime': {
          multiplayer: { enabled: true },
        },
      }),
      'utf8'
    );

    const status = inspectMakerProjectSettings(tempDir);
    const output = formatMakerProjectSettingsStatus(status);

    expect(status.status).toBe('invalid_project_settings');
    expect(status.issues).toEqual(['sources.engine-res.tag must be "stable"']);
    expect(output).toContain('Maker project settings');
    expect(output).toContain('- status: invalid_project_settings');
    expect(output).toContain('sources.engine-res.tag must be "stable"');
  });

  test('project settings check only requires asset ignores to exist', () => {
    fs.mkdirSync(path.join(tempDir, '.project'), { recursive: true });
    fs.writeFileSync(
      path.join(tempDir, '.project', 'settings.json'),
      JSON.stringify({
        $schema: '../schemas/settings.schema.json',
        sources: {
          engine: { tag: 'stable' },
          'engine-res': { tag: 'stable' },
          'official-res': { tag: 'stable' },
        },
        build: {
          generate_fs_path: true,
          output_dir: '../dist',
          asset_dirs: ['../assets', '../scripts'],
          asset_ignores: 'remote-managed-value',
        },
        '@runtime': {
          multiplayer: { enabled: true },
        },
      }),
      'utf8'
    );

    const status = inspectMakerProjectSettings(tempDir);

    expect(status.status).toBe('ready');
    expect(formatMakerProjectSettingsStatus(status)).toBe('');
  });

  test('project settings check reports missing asset ignores field', () => {
    fs.mkdirSync(path.join(tempDir, '.project'), { recursive: true });
    fs.writeFileSync(
      path.join(tempDir, '.project', 'settings.json'),
      JSON.stringify({
        $schema: '../schemas/settings.schema.json',
        sources: {
          engine: { tag: 'stable' },
          'engine-res': { tag: 'stable' },
          'official-res': { tag: 'stable' },
        },
        build: {
          generate_fs_path: true,
          output_dir: '../dist',
          asset_dirs: ['../assets', '../scripts'],
        },
      }),
      'utf8'
    );

    const status = inspectMakerProjectSettings(tempDir);

    expect(status.status).toBe('invalid_project_settings');
    expect(status.issues).toEqual(['build.asset_ignores must exist']);
  });

  test('project settings check reports missing required root sections', () => {
    fs.mkdirSync(path.join(tempDir, '.project'), { recursive: true });
    fs.writeFileSync(
      path.join(tempDir, '.project', 'settings.json'),
      JSON.stringify({
        $schema: '../schemas/settings.schema.json',
      }),
      'utf8'
    );

    const status = inspectMakerProjectSettings(tempDir);

    expect(status.status).toBe('invalid_project_settings');
    expect(status.issues).toEqual(['sources must be an object', 'build must be an object']);
  });

  test('status reports project settings problems without remote sync', async () => {
    fs.mkdirSync(path.join(tempDir, '.project'), { recursive: true });
    fs.writeFileSync(path.join(tempDir, '.project', 'settings.json'), '{ bad json', 'utf8');

    const output = await formatStatus({ targetDir: tempDir, detail: true, skipRemoteSync: true });

    expect(output).toContain('Maker project settings');
    expect(output).toContain('- status: invalid_settings_json');
    expect(output).toContain('构建可能失败或游戏黑屏');
  });

  test('build blocks before submit when required project settings fields drift from template', async () => {
    fs.mkdirSync(path.join(tempDir, '.project'), { recursive: true });
    fs.writeFileSync(
      path.join(tempDir, '.project', 'project.json'),
      JSON.stringify({
        project_id: 'p_test',
        version: '1.0.0',
        entry: 'main.lua',
        taptap_publish: {
          title: '测试项目',
          category: 'strategy',
          screen_orientation: 'landscape',
        },
      }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(tempDir, '.project', 'resources.json'),
      JSON.stringify({ groups: { default: ['**'] } }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(tempDir, '.project', 'settings.json'),
      JSON.stringify({
        $schema: '../schemas/settings.schema.json',
        sources: {
          engine: { tag: 'stable' },
          'engine-res': { tag: 'stable' },
          'official-res': { tag: 'stable' },
        },
        build: {
          generate_fs_path: true,
          output_dir: '../dist',
          asset_dirs: ['../assets'],
          asset_ignores: [],
        },
      }),
      'utf8'
    );
    const submitLocalChanges = jest.fn();

    const result = await buildCurrentDirectory({
      targetDir: tempDir,
      submitLocalChanges,
    });

    expect(result.mode).toBe('settings_invalid_before_build');
    expect(submitLocalChanges).not.toHaveBeenCalled();
    const output = formatBuildResult(result, emptyProgressSummary());
    expect(output).toContain('build.asset_dirs must contain only "../assets" and "../scripts"');
    expect(output).toContain('- failure_stage: project_validation');
    expect(output).toContain('- code_submit_status: not_started');
    expect(output).toContain('- remote_build_status: not_started');
    expect(output).not.toContain('local_execution_check:');
    expect(output).not.toContain('Full Access');
  });

  test('build blocks before submit when project settings json is invalid', async () => {
    fs.mkdirSync(path.join(tempDir, '.project'), { recursive: true });
    fs.writeFileSync(
      path.join(tempDir, '.project', 'project.json'),
      JSON.stringify({
        project_id: 'p_test',
        version: '1.0.0',
        entry: 'main.lua',
        taptap_publish: {
          title: '测试项目',
          category: 'strategy',
          screen_orientation: 'landscape',
        },
      }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(tempDir, '.project', 'resources.json'),
      JSON.stringify({ groups: { default: ['**'] } }),
      'utf8'
    );
    fs.writeFileSync(path.join(tempDir, '.project', 'settings.json'), '{ bad json', 'utf8');
    const submitLocalChanges = jest.fn();

    const result = await buildCurrentDirectory({
      targetDir: tempDir,
      submitLocalChanges,
    });

    expect(result.mode).toBe('settings_invalid_before_build');
    expect(submitLocalChanges).not.toHaveBeenCalled();
    expect(formatBuildResult(result, emptyProgressSummary())).toContain(
      'Maker project settings are invalid'
    );
  });

  test('build proceeds when .project contains only a local voice mapping', async () => {
    fs.mkdirSync(path.join(tempDir, '.project'), { recursive: true });
    fs.writeFileSync(
      path.join(tempDir, '.project', 'audio-voice-mapping.json'),
      JSON.stringify({ provider: 'doubao', characters: {} }),
      'utf8'
    );
    const submitLocalChanges = jest.fn(async () => ({
      branch: 'main',
      committed: true,
      commitHash: 'voice123',
      pushed: true,
      status: 'pushed' as const,
    }));
    const callRemoteBuild = jest.fn(async () => ({
      mode: 'remote_build' as const,
      projectRoot: fs.realpathSync(tempDir),
      projectId: 'app-1',
      projectPath: 'app-1/workspace',
      serverUrl: 'https://maker.example.test/mcp',
      env: 'rnd',
      timeoutMs: 600000,
      buildArgs: { scriptsPath: 'scripts', entry: 'main.lua' },
      resultText: 'build ok',
    }));

    const result = await buildCurrentDirectory({
      targetDir: tempDir,
      submitLocalChanges,
      callRemoteBuild,
    });

    expect(result.mode).toBe('remote_build');
    expect(submitLocalChanges).toHaveBeenCalledTimes(1);
    expect(callRemoteBuild).toHaveBeenCalledWith(tempDir);
  });

  test('build blocks before submit when project.json is moved to the project root', async () => {
    fs.writeFileSync(
      path.join(tempDir, 'project.json'),
      JSON.stringify({
        project_id: 'p_test',
        version: '1.0.0',
        entry: 'main.lua',
        taptap_publish: {
          title: '测试项目',
          category: 'strategy',
          screen_orientation: 'landscape',
        },
      }),
      'utf8'
    );
    const submitLocalChanges = jest.fn();

    const result = await buildCurrentDirectory({
      targetDir: tempDir,
      submitLocalChanges,
    });

    expect(result.mode).toBe('project_invalid_before_build');
    expect(submitLocalChanges).not.toHaveBeenCalled();
    const output = formatBuildResult(result, emptyProgressSummary());
    expect(output).toContain('misplaced_config');
    expect(output).toContain('- failure_stage: project_validation');
    expect(output).toContain('- code_submit_status: not_started');
    expect(output).toContain('- remote_build_status: not_started');
    expect(output).toContain(path.join('.project', 'project.json'));
    expect(output).not.toContain('local_execution_check:');
    expect(output).not.toContain('Full Access');
  });

  test('build proceeds when settings exists but project.json is absent', async () => {
    fs.mkdirSync(path.join(tempDir, '.project'), { recursive: true });
    fs.writeFileSync(
      path.join(tempDir, '.project', 'resources.json'),
      JSON.stringify({ groups: { default: ['**'] } }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(tempDir, '.project', 'settings.json'),
      JSON.stringify({
        $schema: '../schemas/settings.schema.json',
        sources: {
          engine: { tag: 'stable' },
          'engine-res': { tag: 'stable' },
          'official-res': { tag: 'stable' },
        },
        build: {
          generate_fs_path: true,
          output_dir: '../dist',
          asset_dirs: ['../assets', '../scripts'],
          asset_ignores: [],
        },
      }),
      'utf8'
    );
    const submitLocalChanges = jest.fn(async () => ({
      branch: 'main',
      committed: true,
      commitHash: 'settings123',
      pushed: true,
      status: 'pushed' as const,
    }));
    const callRemoteBuild = jest.fn(async () => ({
      mode: 'remote_build' as const,
      projectRoot: fs.realpathSync(tempDir),
      projectId: 'app-1',
      projectPath: 'app-1/workspace',
      serverUrl: 'https://maker.example.test/mcp',
      env: 'rnd',
      timeoutMs: 600000,
      buildArgs: { scriptsPath: 'scripts', entry: 'main.lua' },
      resultText: 'build ok',
    }));

    const result = await buildCurrentDirectory({
      targetDir: tempDir,
      submitLocalChanges,
      callRemoteBuild,
    });

    expect(result.mode).toBe('remote_build');
    expect(submitLocalChanges).toHaveBeenCalledTimes(1);
    expect(callRemoteBuild).toHaveBeenCalledWith(tempDir);
  });

  test('build keeps project findings when settings and project structure are both invalid', async () => {
    fs.mkdirSync(path.join(tempDir, '.project'), { recursive: true });
    fs.writeFileSync(path.join(tempDir, '.project', 'settings.json'), '{ bad json', 'utf8');
    fs.writeFileSync(path.join(tempDir, '.project', 'project.json'), '{ bad json', 'utf8');
    fs.writeFileSync(
      path.join(tempDir, '.project', 'resources.json'),
      JSON.stringify({ groups: { default: ['**'] } }),
      'utf8'
    );
    const submitLocalChanges = jest.fn();

    const result = await buildCurrentDirectory({
      targetDir: tempDir,
      submitLocalChanges,
    });

    expect(result.mode).toBe('project_invalid_before_build');
    expect(submitLocalChanges).not.toHaveBeenCalled();
    expect(formatBuildResult(result, emptyProgressSummary())).toContain('invalid_project_json');
    expect(formatBuildResult(result, emptyProgressSummary())).toContain('invalid_settings_json');
  });

  test('status includes unified project structure findings', async () => {
    fs.writeFileSync(
      path.join(tempDir, 'settings.json'),
      JSON.stringify({
        $schema: '../schemas/settings.schema.json',
        sources: {},
        build: {},
      }),
      'utf8'
    );

    const output = await formatStatus({ targetDir: tempDir, detail: true, skipRemoteSync: true });

    expect(output).toContain('Maker project structure');
    expect(output).toContain('misplaced_config');
    expect(output).toContain(path.join('.project', 'settings.json'));
  });

  test('QR proxy preflight uses the unified project health check', () => {
    fs.writeFileSync(path.join(tempDir, 'project.json'), '{}', 'utf8');

    const health = inspectMakerProxyToolPreflight('generate_test_qrcode', tempDir);

    expect(health?.mode).toBe('qrcode');
    expect(health?.canGenerateTestQrcode).toBe(false);
    expect(inspectMakerProxyToolPreflight('get_ad_config', tempDir)?.status).toBe(
      'not_initialized'
    );
    expect(inspectMakerProxyToolPreflight('add_test_whitelist', tempDir)?.status).toBe(
      'not_initialized'
    );
    expect(inspectMakerProxyToolPreflight('generate_image', tempDir)).toBeUndefined();
  });

  test('QR proxy preflight resolves a bound project when target_dir is a subdirectory', () => {
    fs.mkdirSync(path.join(tempDir, '.maker-mcp'), { recursive: true });
    fs.writeFileSync(
      path.join(tempDir, '.maker-mcp', 'config.json'),
      JSON.stringify({ project_id: 'p_test' }),
      'utf8'
    );
    fs.mkdirSync(path.join(tempDir, '.project'), { recursive: true });
    fs.writeFileSync(
      path.join(tempDir, '.project', 'project.json'),
      JSON.stringify({
        project_id: 'p_test',
        version: '1.0.0',
        entry: 'main.lua',
        taptap_publish: {
          title: '测试项目',
          category: 'strategy',
          screen_orientation: 'landscape',
        },
      }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(tempDir, '.project', 'resources.json'),
      JSON.stringify({ groups: { default: ['**'] } }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(tempDir, '.project', 'settings.json'),
      JSON.stringify({
        $schema: '../schemas/settings.schema.json',
        sources: {
          engine: { tag: 'stable' },
          'engine-res': { tag: 'stable' },
          'official-res': { tag: 'stable' },
        },
        build: {
          generate_fs_path: true,
          output_dir: '../dist',
          asset_dirs: ['../assets', '../scripts'],
          asset_ignores: [],
        },
      }),
      'utf8'
    );
    const subdirectory = path.join(tempDir, 'scripts');
    fs.mkdirSync(subdirectory, { recursive: true });

    const health = inspectMakerProxyToolPreflight('generate_test_qrcode', subdirectory);

    expect(health?.projectRoot).toBe(path.resolve(tempDir));
    expect(health?.canGenerateTestQrcode).toBe(true);
  });

  test('QR handler preflight supports first-call orientation prompt and confirmed retry', () => {
    fs.mkdirSync(path.join(tempDir, '.maker-mcp'), { recursive: true });
    fs.writeFileSync(
      path.join(tempDir, '.maker-mcp', 'config.json'),
      JSON.stringify({ project_id: 'app-1' }),
      'utf8'
    );
    fs.mkdirSync(path.join(tempDir, '.project'), { recursive: true });
    fs.writeFileSync(
      path.join(tempDir, '.project', 'project.json'),
      JSON.stringify({
        project_id: 'app-1',
        version: '1.0.0',
        entry: 'main.lua',
        taptap_publish: { title: 'Test game', category: 'casual' },
      }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(tempDir, '.project', 'resources.json'),
      JSON.stringify({ groups: { default: ['**'] } }),
      'utf8'
    );
    fs.writeFileSync(path.join(tempDir, '.project', 'settings.json'), '{}', 'utf8');

    const firstCall = inspectMakerQrcodeToolPreflight(tempDir, undefined);
    expect(firstCall.ok).toBe(false);
    if (firstCall.ok) return;
    expect(firstCall.message).toContain('confirmed_screen_orientation');

    expect(inspectMakerQrcodeToolPreflight(tempDir, 'portrait')).toEqual({
      ok: true,
      orientation: 'portrait',
    });
    expect(
      JSON.parse(fs.readFileSync(path.join(tempDir, '.project', 'project.json'), 'utf8'))
        .taptap_publish.screen_orientation
    ).toBe('portrait');
  });

  test('remote-only build skips local project settings validation', async () => {
    fs.mkdirSync(path.join(tempDir, '.project'), { recursive: true });
    fs.writeFileSync(path.join(tempDir, '.project', 'settings.json'), '{ bad json', 'utf8');
    const callRemoteBuild = jest.fn(async () => ({
      mode: 'remote_build' as const,
      projectRoot: fs.realpathSync(tempDir),
      projectId: 'app-1',
      projectPath: 'app-1/workspace',
      serverUrl: 'https://maker.example.test/mcp',
      env: 'rnd',
      timeoutMs: 600000,
      buildArgs: { scriptsPath: 'scripts', entry: 'main.lua' },
      resultText: 'build ok',
    }));

    const result = await buildCurrentDirectory({
      targetDir: tempDir,
      confirmRemoteBuildWithoutSubmit: true,
      callRemoteBuild,
    });

    expect(result.mode).toBe('remote_build');
    expect(callRemoteBuild).toHaveBeenCalledWith(tempDir);
  });

  test('forwards complete multiplayer build config without changing nested fields', () => {
    const multiplayer = {
      enabled: true,
      max_players: 8,
      background_match: true,
      match_info: {
        desc_name: 'free_match_with_ai',
        player_number: 4,
        immediately_start: false,
        match_timeout: 30,
      },
      persistent_world: {
        enabled: false,
      },
    };

    const buildArgs = createBuildArgs(tempDir, {
      scriptsPath: 'scripts',
      entryClient: 'client_main.lua',
      entryServer: 'server_main.lua',
      multiplayer,
    });

    expect(buildArgs).toEqual({
      scriptsPath: 'scripts',
      entry_client: 'client_main.lua',
      entry_server: 'server_main.lua',
      multiplayer,
    });
  });

  test('does not inject default multiplayer when settings.json exists', () => {
    fs.mkdirSync(path.join(tempDir, '.project'), { recursive: true });
    fs.writeFileSync(
      path.join(tempDir, '.project', 'settings.json'),
      JSON.stringify({ '@runtime': { multiplayer: { enabled: true, max_players: 4 } } }),
      'utf8'
    );

    const buildArgs = createBuildArgs(tempDir, {});

    expect(buildArgs).toMatchObject({
      scriptsPath: 'scripts',
      entry: 'main.lua',
    });
    expect(buildArgs).not.toHaveProperty('multiplayer');
  });

  test('build tool exposes the Maker-owned submit and remote-only modes', () => {
    const buildTool = tools.find((item) => item.name === 'maker_build_current_directory');

    expect(buildTool?.inputSchema.additionalProperties).toBe(false);
    expect(buildTool?.inputSchema.properties).toHaveProperty('confirm_remote_build_without_submit');
    expect(buildTool?.inputSchema.properties).not.toHaveProperty('environment');
    expect(buildTool?.description).toContain(
      'Need to call maker_build_current_directory` is a normal project build prerequisite'
    );
  });

  test('exposes only the compact Maker tool set', () => {
    const toolNames = tools.map((item) => item.name);

    expect(toolNames).toEqual([
      'maker_status_lite',
      'maker_build_current_directory',
      'generate_resource_meta',
      'maker_open_workbench',
      'maker_workflow_preferences',
      'maker_local_preview',
    ]);
    expect(resources.map((item) => item.uri)).toEqual([
      'maker://status',
      'maker://ads-integration-guide',
    ]);
    expect(toolNames).not.toContain('maker_svg_canvas');
    expect(
      tools.find((item) => item.name === 'maker_open_workbench')?.inputSchema.properties
    ).toMatchObject({ page: { enum: expect.arrayContaining(['svg-editor']) } });
    expect(toolNames).not.toContain('maker_pull_runtime_logs');
    expect(toolNames).not.toContain('maker_exchange_pat');
    expect(toolNames).not.toContain('maker_list_apps');
    expect(toolNames).not.toContain('maker_status');
    expect(toolNames).not.toContain('maker_clone_to_current_directory');
    expect(toolNames).not.toContain('maker_submit_current_directory');
    expect(toolNames).not.toContain('maker_exchange_jwt');
    expect(toolNames).not.toContain('maker_tap_login_start');
    expect(toolNames).not.toContain('maker_tap_login_complete');
    expect(toolNames).not.toContain('maker_push_current_directory');
    expect(toolNames).not.toContain('maker_get_mcp_update_guide');
    expect(toolNames).not.toContain('maker_check_environment');
    expect(toolNames).not.toContain('maker_setup_guide');
    expect(toolNames).not.toContain('maker_configure_remote_proxy');
  });

  test('lists local Maker tools plus the complete static proxy schema', async () => {
    const result = await listMakerTools({
      targetDir: tempDir,
      listRemoteTools: async () => [
        {
          name: 'generate_image',
          description: 'Generate one image',
          inputSchema: { type: 'object', properties: { prompt: { type: 'string' } } },
        },
        {
          name: 'batch_generate_images',
          description: 'Generate several images',
          inputSchema: { type: 'object', properties: { prompts: { type: 'array' } } },
        },
        {
          name: 'edit_image',
          description: 'Edit an image',
          inputSchema: { type: 'object', properties: { image: { type: 'string' } } },
        },
        {
          name: 'create_video_task',
          description: 'Create a text-to-video generation task',
          inputSchema: { type: 'object', properties: { prompt: { type: 'string' } } },
        },
        {
          name: 'query_video_task',
          description: 'Query a text-to-video generation task',
          inputSchema: { type: 'object', properties: { task_id: { type: 'string' } } },
        },
        {
          name: 'text_to_music',
          description: 'Generate music from text',
          inputSchema: { type: 'object', properties: { prompt: { type: 'string' } } },
        },
        {
          name: 'text_to_sound_effect',
          description: 'Generate one sound effect',
          inputSchema: {
            type: 'object',
            properties: { text: { type: 'string' } },
            required: ['text'],
          },
        },
        {
          name: 'batch_sound_effects',
          description: 'Generate several sound effects',
          inputSchema: {
            type: 'object',
            properties: { sounds: { type: 'array' } },
            required: ['sounds'],
          },
        },
        {
          name: 'text_to_dialogue',
          description: 'Generate character dialogue',
          inputSchema: {
            type: 'object',
            properties: {
              inputs: {
                type: 'array',
                maxItems: 50,
                items: {
                  type: 'object',
                  properties: {
                    character_name: { type: 'string' },
                    text: { type: 'string' },
                    reference_audio: {
                      type: 'string',
                      minLength: 1,
                      maxLength: 28 * 1024 * 1024,
                      description:
                        'Optional Doubao project audio path, HTTP(S) URL, or audio data URL.',
                    },
                    delivery_instruction: {
                      type: 'string',
                      minLength: 1,
                      maxLength: 300,
                      description: 'Optional line-specific delivery instruction.',
                    },
                    reference_audio_path: {
                      type: 'string',
                      description: 'Optional Doubao-only project audio resource.',
                    },
                  },
                  required: ['character_name', 'text'],
                },
              },
            },
            required: ['inputs'],
          },
        },
        {
          name: 'audition_voices_for_character',
          description: 'Generate voice candidates for one character',
          inputSchema: {
            type: 'object',
            properties: {
              character_name: { type: 'string' },
              voice_profile: {
                type: 'object',
                properties: {
                  gender: { type: 'string', enum: ['male', 'female'] },
                },
              },
            },
            required: ['character_name'],
          },
        },
        {
          name: 'confirm_character_voice',
          description: 'Confirm one voice candidate',
          inputSchema: {
            type: 'object',
            properties: { character_name: { type: 'string' } },
            required: ['character_name'],
          },
        },
        {
          name: 'create_3d_asset',
          description: 'Create or continue a controlled 3D asset generation lifecycle',
          inputSchema: {
            type: 'object',
            properties: {
              action: { type: 'string' },
              asset_id: { type: 'string' },
              task_id: { type: 'string' },
              step_id: { type: 'string' },
              payload: { type: 'object' },
            },
            required: ['action'],
          },
        },
        {
          name: 'generate_test_qrcode',
          description: 'Generate a test QR code for mobile testing',
          inputSchema: {
            type: 'object',
            properties: {},
            required: [],
          },
        },
        {
          name: 'add_test_whitelist',
          description: 'Add one TapTap user to the test whitelist',
          inputSchema: {
            type: 'object',
            properties: { user_id: { type: 'number' } },
            required: ['user_id'],
          },
        },
        {
          name: 'get_ad_config',
          description: 'Sync ad config into project settings',
          inputSchema: {
            type: 'object',
            properties: {},
            required: [],
          },
        },
        {
          name: 'get_debug_feedbacks',
          description: 'Download debug feedbacks and query game session logs',
          inputSchema: {
            type: 'object',
            properties: {
              limit: { type: 'number' },
              game_session_id: { type: 'string' },
            },
            required: [],
          },
        },
        {
          name: 'build',
          description: 'Hidden remote build tool',
          inputSchema: { type: 'object' },
        },
      ],
    });

    expect(result.tools.map((item) => item.name)).toEqual([
      'maker_status_lite',
      'maker_build_current_directory',
      'generate_resource_meta',
      'maker_open_workbench',
      'maker_workflow_preferences',
      'maker_local_preview',
      ...proxySnapshot.toolOrder,
    ]);
    expect(MAKER_REMOTE_PROXY_EXPOSED_TOOL_NAMES).toEqual(proxySnapshot.toolOrder);
    expect(result.tools.find((item) => item.name === 'edit_image')?.description).toMatch(
      /existing image.{0,120}generate_image.{0,100}one new image/iu
    );
    expect(result.tools.find((item) => item.name === 'create_video_task')?.description).toMatch(
      /Image, video, and audio references.{0,120}local project files.{0,80}HTTP\(S\) URLs.{0,80}data URLs/iu
    );
    expect(result.tools.find((item) => item.name === 'create_video_task')?.description).toMatch(
      /image references.{0,40}30\s*(?:MB|MiB).{0,80}video references.{0,40}50\s*(?:MB|MiB).{0,80}audio references.{0,40}15\s*(?:MB|MiB)/iu
    );
    expect(result.tools.find((item) => item.name === 'query_video_task')?.description).toMatch(
      /query video task status.{0,60}task_id.{0,100}create_video_task/iu
    );
    const audioTools = [
      'text_to_sound_effect',
      'batch_sound_effects',
      'text_to_dialogue',
      'audition_voices_for_character',
      'confirm_character_voice',
    ];
    for (const audioToolName of audioTools) {
      expect(
        result.tools.find((item) => item.name === audioToolName)?.inputSchema.properties
      ).toHaveProperty('target_dir');
    }
    expect(
      result.tools.find((item) => item.name === 'text_to_sound_effect')?.inputSchema.required
    ).toEqual(['text']);
    expect(
      result.tools.find((item) => item.name === 'batch_sound_effects')?.inputSchema.required
    ).toEqual(['sounds']);
    for (const audioToolName of audioTools) {
      expect(
        result.tools.find((item) => item.name === audioToolName)?.inputSchema.required || []
      ).not.toContain('target_dir');
    }
    expect(
      result.tools.find((item) => item.name === 'audition_voices_for_character')?.inputSchema
        .required
    ).toEqual(['character_name', 'character_description', 'audition_line']);
    expect(
      result.tools.find((item) => item.name === 'audition_voices_for_character')?.inputSchema
        .properties.audition_line.minLength
    ).toBe(100);
    expect(
      result.tools.find((item) => item.name === 'audition_voices_for_character')?.inputSchema
        .properties.candidate_count.type
    ).toBe('number');
    expect(
      result.tools.find((item) => item.name === 'confirm_character_voice')?.inputSchema.required
    ).toEqual(['character_name']);
    const dialogueTool = result.tools.find((item) => item.name === 'text_to_dialogue');
    expect(dialogueTool?.inputSchema.required).toEqual(['inputs']);
    expect(dialogueTool?.inputSchema.properties.stability).toEqual({
      type: 'number',
      description:
        'Eleven v3 voice stability. Recommended range 0 to 1; finite legacy values are accepted and quantized to 0, 0.5, or 1.',
      default: 0.5,
    });
    expect(dialogueTool?.inputSchema.properties.inputs).not.toHaveProperty('maxItems');
    expect(dialogueTool?.inputSchema.properties.inputs.items.required).toEqual([
      'character_name',
      'text',
    ]);
    expect(dialogueTool?.inputSchema.properties.inputs.items.properties).not.toHaveProperty(
      'reference_audio'
    );
    expect(dialogueTool?.inputSchema.properties.inputs.items.properties).not.toHaveProperty(
      'delivery_instruction'
    );
    expect(dialogueTool?.inputSchema.properties.inputs.items.properties).not.toHaveProperty(
      'reference_audio_path'
    );
    expect(dialogueTool?.description).not.toContain('reference_audio_path');
    expect(dialogueTool?.description).toContain('ElevenLabs voice mapping');
    const auditionDescription =
      result.tools.find((item) => item.name === 'audition_voices_for_character')?.description || '';
    expect(auditionDescription).toMatch(
      /(?:temporary.{0,80}previews?|previews?.{0,80}temporary)/iu
    );
    expect(auditionDescription).toMatch(
      /previews?.{0,120}(?:not|never).{0,40}(?:saved|persisted|materialized).{0,80}(?:final )?game assets?/iu
    );
    expect(
      result.tools.find((item) => item.name === 'audition_voices_for_character')?.description
    ).toContain('ElevenLabs Voice Design');
    expect(
      result.tools.find((item) => item.name === 'confirm_character_voice')?.description
    ).toMatch(/after the user (?:explicitly )?selects/iu);
    const createAssetTool = result.tools.find((item) => item.name === 'create_3d_asset');
    expect(createAssetTool?.inputSchema.properties).toHaveProperty('action');
    expect(createAssetTool?.inputSchema.properties).toHaveProperty('asset_id');
    expect(createAssetTool?.inputSchema.properties).toHaveProperty('step_id');
    expect(createAssetTool?.inputSchema.properties).toHaveProperty('payload');
    expect(createAssetTool?.inputSchema.properties).toHaveProperty('target_dir');
    expect(createAssetTool?.inputSchema.properties.target_dir.description).toContain(
      'not forwarded to the remote Maker tool'
    );
    expect(createAssetTool?.inputSchema.required).toEqual(['action']);
    expect(createAssetTool?.description).toMatch(
      /action=["']start["'].+?["']query["'].+?["']get_options["'].+?["']continue["']/isu
    );
    expect(
      result.tools.find((item) => item.name === 'generate_image')?.inputSchema.properties
    ).toHaveProperty('target_dir');
    const adConfigDescription =
      result.tools.find((item) => item.name === 'get_ad_config')?.description || '';
    expect(adConfigDescription).toMatch(
      /ad-related request.{0,120}maker:\/\/ads-integration-guide.{0,180}first remote step/iu
    );
    expect(adConfigDescription).toMatch(
      /source of truth.{0,160}(?:ad activation status|configuration).{0,120}\.project\/settings\.json.{0,80}@runtime\.ad/iu
    );
    expect(adConfigDescription).toMatch(
      /do not infer ad readiness from local SDK docs.{0,120}\.maker-mcp\/config\.json.{0,120}runtime callbacks/iu
    );
    expect(adConfigDescription).toMatch(
      /local preflight.{0,120}(?:unavailable|does not call).{0,100}(?:project\.json|settings\.json).{0,80}missing/iu
    );
    expect(adConfigDescription).toMatch(
      /missing local configs.{0,80}do not authorize an automatic build/iu
    );
    expect(adConfigDescription).toMatch(
      /maker_build_current_directory.{0,120}explicit user build.{0,120}then check project status/iu
    );
    expect(adConfigDescription).toMatch(
      /app_id.{0,80}developer_id.{0,100}generate_test_qrcode.{0,80}(?:once|one time).{0,80}retry/iu
    );
    expect(adConfigDescription).toMatch(
      /ad\.status (?:!= 1|is not 1).{0,120}warning.{0,80}ad\.url.{0,100}next_action.{0,60}retry/iu
    );
    expect(adConfigDescription).toMatch(
      /only implement or test ad behavior after.{0,100}configuration.{0,60}usable/iu
    );
    expect(adConfigDescription).toMatch(
      /only implement or test ad behavior after.{0,100}configuration.{0,60}usable/iu
    );
    expect(adConfigDescription).not.toMatch(
      /return(?:s|ed) format\s*\{|complete .*JSON|synced_at|sanitized error summary/iu
    );
    expect(result.tools.find((item) => item.name === 'generate_test_qrcode')?.description).toMatch(
      /user explicitly requests a test QR code/iu
    );
    expect(result.tools.find((item) => item.name === 'generate_test_qrcode')?.description).toMatch(
      /get_ad_config reports missing app_id or developer_id/iu
    );
    expect(
      result.tools.find((item) => item.name === 'generate_test_qrcode')?.inputSchema.properties
    ).toHaveProperty('target_dir');
    const qrcodeTool = result.tools.find((item) => item.name === 'generate_test_qrcode');
    expect(qrcodeTool?.inputSchema.required).not.toContain('confirmed_screen_orientation');
    expect(qrcodeTool?.inputSchema.properties.confirmed_screen_orientation).toMatchObject({
      type: 'string',
      enum: ['landscape', 'portrait'],
    });
    expect(qrcodeTool?.description).toContain('existing project orientation');
    expect(qrcodeTool?.description).toContain('only when the tool reports it missing');
    const whitelistTool = result.tools.find((item) => item.name === 'add_test_whitelist');
    expect(whitelistTool?.inputSchema.required).toEqual(['user_id']);
    expect(whitelistTool?.inputSchema.properties).toHaveProperty('target_dir');
    expect(whitelistTool?.description).toContain('generate_test_qrcode');
    expect(result.tools.find((item) => item.name === 'get_debug_feedbacks')?.description).toMatch(
      /online player feedback.{0,100}current Maker project/iu
    );
    expect(result.tools.find((item) => item.name === 'get_debug_feedbacks')?.description).toMatch(
      /local_dir.{0,80}local_log_paths.{0,80}local_screenshot_paths/iu
    );
  });

  test('remote proxy private target_dir is stripped before forwarding upstream', () => {
    const { targetDir, remoteArgs } = splitRemoteProxyToolPrivateArgs(
      {
        target_dir: tempDir,
        prompt: 'coin icon',
        target_size: '128x128',
      },
      'generate_image'
    );

    expect(targetDir).toBe(tempDir);
    expect(remoteArgs).toEqual({
      prompt: 'coin icon',
      target_size: '128x128',
    });
  });

  test('QR orientation confirmation is local-only while whitelist user_id is forwarded', () => {
    expect(
      splitRemoteProxyToolPrivateArgs(
        {
          target_dir: tempDir,
          confirmed_screen_orientation: 'portrait',
        },
        'generate_test_qrcode'
      )
    ).toEqual({ targetDir: tempDir, remoteArgs: {} });

    expect(
      splitRemoteProxyToolPrivateArgs(
        {
          target_dir: tempDir,
          user_id: 12345,
        },
        'add_test_whitelist'
      )
    ).toEqual({ targetDir: tempDir, remoteArgs: { user_id: 12345 } });
  });

  test('registers every proxy tool before project context or remote listing is available', async () => {
    const result = await listMakerTools({
      listRemoteTools: async () => {
        throw new Error('remote project is not bound');
      },
    });

    expect(result.tools.map((item) => item.name)).toEqual([
      'maker_status_lite',
      'maker_build_current_directory',
      'generate_resource_meta',
      'maker_open_workbench',
      'maker_workflow_preferences',
      'maker_local_preview',
      ...proxySnapshot.toolOrder,
    ]);
    for (const toolName of MAKER_REMOTE_PROXY_EXPOSED_TOOL_NAMES) {
      const tool = result.tools.find((item) => item.name === toolName);
      expect(tool?.description).toBeTruthy();
      expect(tool?.inputSchema.properties).toHaveProperty('target_dir');
    }
    expect(
      result.tools.find((item) => item.name === 'generate_image')?.inputSchema.properties
    ).toHaveProperty('prompt');
    expect(
      result.tools.find((item) => item.name === 'generate_image')?.inputSchema.properties
    ).toHaveProperty('target_size');
    expect(
      result.tools.find((item) => item.name === 'create_video_task')?.inputSchema.properties
    ).toHaveProperty('mode');
  });

  test('keeps the local schema authoritative when remote or cached schemas are supplied', async () => {
    const remoteList = jest.fn(async () => [
      {
        name: 'generate_image',
        description: 'Remote description must not replace local definition',
        inputSchema: { type: 'object', properties: { remote_only: { type: 'string' } } },
      },
    ]);
    const result = await listMakerTools({
      targetDir: tempDir,
      listRemoteTools: remoteList,
      getCachedRemoteTools: () => [
        {
          name: 'generate_image',
          description: 'Cached description must not replace local definition',
          inputSchema: { type: 'object', properties: { cached_only: { type: 'string' } } },
        },
      ],
    });

    expect(result.tools.map((item) => item.name)).toEqual([
      'maker_status_lite',
      'maker_build_current_directory',
      'generate_resource_meta',
      'maker_open_workbench',
      'maker_workflow_preferences',
      'maker_local_preview',
      ...proxySnapshot.toolOrder,
    ]);
    expect(result.tools.find((tool) => tool.name === 'generate_image')!.description).toContain(
      'Generate one new image asset for a Maker game'
    );
    expect(
      result.tools.find((tool) => tool.name === 'generate_image')!.inputSchema.properties
    ).toHaveProperty('prompt');
    expect(
      result.tools.find((tool) => tool.name === 'generate_image')!.inputSchema.properties
    ).toHaveProperty('target_size');
    expect(
      result.tools.find((tool) => tool.name === 'generate_image')!.inputSchema.properties
    ).not.toHaveProperty('remote_only');
    expect(
      result.tools.find((tool) => tool.name === 'generate_image')!.inputSchema.properties
    ).not.toHaveProperty('cached_only');
    expect(remoteList).not.toHaveBeenCalled();
  });

  test('proxy status warns that remote tools and build are unavailable when proxy fails', async () => {
    const output = await formatMakerProxyToolsStatusSafely({
      targetDir: tempDir,
      listRemoteTools: async () => {
        throw new Error('connect ECONNREFUSED remote maker proxy');
      },
    });

    expect(output).toContain('Maker proxy tools');
    expect(output).toContain('- status: unavailable');
    expect(output).toContain('- available_tools: (none)');
    expect(output).toContain(
      `- missing_tools: ${MAKER_REMOTE_PROXY_EXPOSED_TOOL_NAMES.join(', ')}`
    );
    expect(output).toContain('- build_available: no');
    expect(output).toContain('- failure_message: connect ECONNREFUSED remote maker proxy');
    expect(output).toContain('- build_retry_policy: up to 5 total attempts, 30s apart');
    expect(output).toContain(
      '- proxy_tool_retry_policy: single attempt; never replayed automatically'
    );
    expect(output).toContain('远端 proxy tools 和 build 构建都不可用');
  });

  test('project context cwd status keeps registration separate from invocation context', () => {
    const dialogueDir = path.join(tempDir, '..', 'dialogue-cwd');
    const output = formatMakerToolRegistrationCwdStatus({
      mcpCwd: dialogueDir,
      targetDir: tempDir,
      projectRoot: tempDir,
      mcpProjectRoot: undefined,
    });

    expect(output).toContain('MCP project context cwd');
    expect(output).toContain('- status: mismatch');
    expect(output).toContain(`- mcp_cwd: ${path.resolve(dialogueDir)}`);
    expect(output).toContain(`- maker_project_dir: ${tempDir}`);
    expect(output).toContain('- mcp_cwd_project_dir: (none)');
    expect(output).toContain('proxy tools remain registered');
    expect(output).toContain('pass the Maker project directory as target_dir');
    expect(output).toContain('Do not rewrite a shared user-level MCP cwd');
  });

  test('project context prefers the single MCP client root over stale MCP cwd', async () => {
    const staleCwd = process.cwd();

    const context = await resolveMakerProjectContext({
      listClientRoots: async () => [{ uri: pathToFileURL(tempDir).href, name: 'current-game' }],
    });

    expect(normalizePath(context.targetDir)).toBe(normalizePath(tempDir));
    expect(context.source).toBe('client_roots');
    expect(normalizePath(context.targetDir)).not.toBe(normalizePath(staleCwd));
  });

  test('project context selects the only bound Maker project from multiple roots', async () => {
    const notesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-notes-root-'));
    try {
      const context = await resolveMakerProjectContext({
        listClientRoots: async () => [
          { uri: pathToFileURL(notesDir).href, name: 'notes' },
          { uri: pathToFileURL(tempDir).href, name: 'maker-game' },
        ],
      });

      expect(normalizePath(context.targetDir)).toBe(normalizePath(tempDir));
      expect(context.source).toBe('client_roots');
      expect(context.roots.status).toBe('selected');
    } finally {
      fs.rmSync(notesDir, { recursive: true, force: true });
    }
  });

  test('project context rejects multiple attached Maker project roots', async () => {
    const otherMakerDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-other-root-'));
    try {
      saveProjectConfig(otherMakerDir, {
        project_id: 'app-2',
        user_id: 'user-2',
      });

      await expect(
        resolveMakerProjectContext({
          listClientRoots: async () => [
            { uri: pathToFileURL(tempDir).href, name: 'maker-a' },
            { uri: pathToFileURL(otherMakerDir).href, name: 'maker-b' },
          ],
        })
      ).rejects.toThrow('Multiple Maker project roots');
    } finally {
      fs.rmSync(otherMakerDir, { recursive: true, force: true });
    }
  });

  test('proxy project context rejects an unbound cwd fallback with the evaluated directory', () => {
    const unboundDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-unbound-cwd-'));
    try {
      const result = inspectMakerProxyProjectContext(
        {
          targetDir: unboundDir,
          source: 'mcp_cwd_fallback',
          roots: { status: 'unsupported', roots: [] },
        },
        'get_ad_config'
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.message).toContain('No bound Maker project was found');
        expect(result.message).toContain(`evaluated_target_dir: ${unboundDir}`);
        expect(result.message).toContain('project_context_source: mcp_cwd_fallback');
        expect(result.message).toContain('pass target_dir explicitly');
      }
    } finally {
      fs.rmSync(unboundDir, { recursive: true, force: true });
    }
  });

  test('proxy project context normalizes a nested target to its bound project root', () => {
    const nestedDir = path.join(tempDir, 'scripts', 'nested');
    fs.mkdirSync(nestedDir, { recursive: true });

    const result = inspectMakerProxyProjectContext(
      {
        targetDir: nestedDir,
        source: 'explicit_target_dir',
        roots: { status: 'not_requested', roots: [] },
      },
      'generate_image'
    );

    expect(result).toEqual({ ok: true, targetDir: tempDir });
  });

  test('proxy retry stops after the bounded default attempts', async () => {
    let attempts = 0;
    const retryMessages: string[] = [];

    await expect(
      retryMakerProxyOperation(
        async () => {
          attempts += 1;
          throw new Error(`connect ECONNREFUSED attempt ${attempts}`);
        },
        {
          delayMs: 0,
          sleep: async () => {},
          onRetry: (event) => retryMessages.push(event.message),
        }
      )
    ).rejects.toThrow('connect ECONNREFUSED attempt 5');

    expect(attempts).toBe(5);
    expect(retryMessages).toHaveLength(4);
    expect(retryMessages[0]).toContain('attempt 1/5');
    expect(retryMessages[3]).toContain('attempt 4/5');
  });

  test('managed remote build retries a transient connection failure and reports progress', async () => {
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
    try {
      saveTapAuth({
        kid: 'rnd-kid',
        token: 'rnd-token',
        mac_key: 'rnd-mac-key',
      });
      const callTool = jest
        .fn()
        .mockImplementationOnce(async () => {
          saveTapAuth({
            kid: 'rotated-kid',
            token: 'rotated-token',
            mac_key: 'rotated-mac-key',
          });
          throw new Error('connect ECONNRESET embedded proxy');
        })
        .mockResolvedValueOnce({ content: [{ type: 'text', text: 'build ok' }] });
      const remoteProxyManager = {
        callTool,
        listTools: jest.fn(),
        getCachedTools: jest.fn(),
        closeAll: jest.fn(),
      } as unknown as MakerRemoteProxyManager;
      const progressMessages: string[] = [];

      const buildPromise = buildCurrentDirectory({
        targetDir: tempDir,
        confirmRemoteBuildWithoutSubmit: true,
        remoteProxyManager,
        refreshPreview: async () => ({ ok: true, status: 200, url: 'preview-refresh' }),
        startRuntimeLogWatch: async () => ({
          started: true,
          command: 'watch',
          runtimeLog: 'runtime.log',
        }),
        onProgress: (event) => progressMessages.push(event.message),
      });

      while (callTool.mock.calls.length === 0) {
        await new Promise<void>((resolve) => setImmediate(resolve));
      }
      await jest.advanceTimersByTimeAsync(30000);
      const result = await buildPromise;

      expect(result.mode).toBe('remote_build');
      expect(callTool).toHaveBeenCalledTimes(2);
      expect(JSON.parse(callTool.mock.calls[1][0].proxyConfigJson).auth.kid).toBe('rotated-kid');
      expect(progressMessages).toEqual(
        expect.arrayContaining([expect.stringContaining('attempt 1/5')])
      );
    } finally {
      jest.useRealTimers();
    }
  });

  test('managed proxy tool does not retry a transient connection failure', async () => {
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
    try {
      saveTapAuth({
        kid: 'rnd-kid',
        token: 'rnd-token',
        mac_key: 'rnd-mac-key',
      });
      const connectionError = new Error('Connection closed by embedded proxy');
      const callTool = jest.fn().mockRejectedValue(connectionError);
      const manager = {
        callTool,
        listTools: jest.fn(),
        getCachedTools: jest.fn(),
        closeAll: jest.fn(),
      } as unknown as MakerRemoteProxyManager;
      const sendNotification = jest.fn(async () => undefined);
      const callRemoteProxyTool = (
        makerMcp as typeof makerMcp & {
          callRemoteProxyTool: (options: Record<string, unknown>) => Promise<unknown>;
        }
      ).callRemoteProxyTool;

      const resultPromise = callRemoteProxyTool({
        targetDir: tempDir,
        name: 'get_ad_config',
        args: {},
        progressToken: 'proxy-retry',
        extra: { sendNotification },
        manager,
      });
      const observedResult = resultPromise.catch((error) => error);

      while (callTool.mock.calls.length === 0) {
        await new Promise<void>((resolve) => setImmediate(resolve));
      }
      await jest.advanceTimersByTimeAsync(30000);

      expect(callTool).toHaveBeenCalledTimes(1);
      const result = await observedResult;
      expect(result).toMatchObject({
        executionState: 'not_executed',
        automaticRetry: false,
        originalError: connectionError,
      });
      expect(sendNotification).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  test.each(['download', 'isError', 'callback'])(
    'persists raw video response before %s failure without resubmitting',
    async (failure) => {
      saveTapAuth({
        kid: 'video-kid',
        mac_key: 'video-key',
        token_type: 'mac',
        mac_algorithm: 'hmac-sha-1',
      });
      const payload = {
        task_id: 'owned-video',
        status: 'succeeded',
        cdn_url: 'https://example.test/video.mp4',
      };
      const raw = {
        content: [{ type: 'text', text: JSON.stringify(payload) }],
        ...(failure === 'isError' ? { isError: true } : {}),
      };
      const callTool = jest.fn().mockResolvedValue(raw);
      const evidence = path.join(tempDir, 'raw-video.json');
      const onRawResult = jest.fn(async (result) => {
        fs.writeFileSync(evidence, JSON.stringify(result));
        if (failure === 'callback') throw new Error('授权已失效: evidence write failed');
      });
      const originalFetch = global.fetch;
      global.fetch = jest.fn().mockImplementation(async () => {
        expect(JSON.parse(fs.readFileSync(evidence, 'utf8'))).toEqual(raw);
        throw new Error('授权已失效: download failed');
      });
      try {
        const operation = makerMcp.callRemoteProxyTool({
          targetDir: tempDir,
          name: 'query_video_task',
          args: { task_id: 'owned-video' },
          manager: { callTool } as unknown as MakerRemoteProxyManager,
          onRawResult,
        });
        if (failure === 'download')
          await expect(operation).resolves.toMatchObject({
            structuredContent: { task_id: 'owned-video', download: { success: false } },
          });
        else await expect(operation).rejects.toThrow();
        expect(onRawResult).toHaveBeenCalledTimes(1);
        expect(JSON.parse(fs.readFileSync(evidence, 'utf8'))).toEqual(raw);
        expect(callTool).toHaveBeenCalledTimes(1);
        if (failure !== 'download') expect(global.fetch).not.toHaveBeenCalled();
        else expect(global.fetch).toHaveBeenCalledTimes(1);
      } finally {
        global.fetch = originalFetch;
      }
    }
  );

  test('canvas paid calls can disable expired-auth replay without changing the proxy default', async () => {
    saveTapAuth({
      kid: 'video-kid',
      mac_key: 'video-key',
      token_type: 'mac',
      mac_algorithm: 'hmac-sha-1',
    });
    const raw = {
      isError: true,
      content: [
        { type: 'text', text: JSON.stringify({ task_id: 'owned-video', error: '授权已失效' }) },
      ],
    };
    const callTool = jest.fn().mockResolvedValue(raw);
    const onRawResult = jest.fn();
    await expect(
      makerMcp.callRemoteProxyTool({
        targetDir: tempDir,
        name: 'create_video_task',
        args: {},
        manager: { callTool } as unknown as MakerRemoteProxyManager,
        onRawResult,
        retryExpiredAuth: false,
      })
    ).rejects.toThrow();
    expect(onRawResult).toHaveBeenCalledWith(raw);
    expect(callTool).toHaveBeenCalledTimes(1);
  });

  test('managed proxy tool refreshes MAC once after 授权已失效 and retries', async () => {
    savePat({ token: 'maker-pat' });
    saveTapAuth({
      kid: 'stale-kid',
      token: 'stale-token',
      mac_key: 'stale-mac-key',
    });
    const expiredResult = {
      content: [
        {
          type: 'text',
          text: JSON.stringify({ success: false, error: '授权已失效' }),
        },
      ],
    };
    const recoveredResult = {
      content: [
        {
          type: 'text',
          text: JSON.stringify({ success: true, ad: { status: 0 } }),
        },
      ],
    };
    const callTool = jest
      .fn()
      .mockResolvedValueOnce(expiredResult)
      .mockImplementationOnce(async (context: { proxyConfigJson: string }) => {
        expect(JSON.parse(context.proxyConfigJson).auth).toMatchObject({
          kid: 'fresh-kid',
          mac_key: 'fresh-mac-key',
        });
        return recoveredResult;
      });
    const manager = {
      callTool,
      listTools: jest.fn(),
      getCachedTools: jest.fn(),
      closeAll: jest.fn(),
    } as unknown as MakerRemoteProxyManager;
    const originalFetch = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          kid: 'fresh-kid',
          mac_key: 'fresh-mac-key',
          mac_algorithm: 'hmac-sha-1',
        }),
    } as Response);
    const callRemoteProxyTool = (
      makerMcp as typeof makerMcp & {
        callRemoteProxyTool: (options: Record<string, unknown>) => Promise<unknown>;
      }
    ).callRemoteProxyTool;

    try {
      await expect(
        callRemoteProxyTool({
          targetDir: tempDir,
          name: 'get_ad_config',
          args: {},
          extra: { sendNotification: jest.fn() },
          manager,
        })
      ).resolves.toEqual(recoveredResult);
      expect(callTool).toHaveBeenCalledTimes(2);
      expect(global.fetch).toHaveBeenCalledTimes(1);
    } finally {
      global.fetch = originalFetch;
    }
  });

  test('managed proxy tool does not retry 授权已失效 after MAC refresh fails', async () => {
    savePat({ token: 'maker-pat' });
    saveTapAuth({
      kid: 'stale-kid',
      token: 'stale-token',
      mac_key: 'stale-mac-key',
    });
    const expiredResult = {
      content: [
        {
          type: 'text',
          text: JSON.stringify({ success: false, error: '授权已失效' }),
        },
      ],
    };
    const callTool = jest.fn().mockResolvedValue(expiredResult);
    const manager = {
      callTool,
      listTools: jest.fn(),
      getCachedTools: jest.fn(),
      closeAll: jest.fn(),
    } as unknown as MakerRemoteProxyManager;
    const originalFetch = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 401,
      text: async () => JSON.stringify({ code: 'UNAUTHORIZED' }),
    } as Response);
    const callRemoteProxyTool = (
      makerMcp as typeof makerMcp & {
        callRemoteProxyTool: (options: Record<string, unknown>) => Promise<unknown>;
      }
    ).callRemoteProxyTool;

    try {
      await expect(
        callRemoteProxyTool({
          targetDir: tempDir,
          name: 'get_ad_config',
          args: {},
          extra: { sendNotification: jest.fn() },
          manager,
        })
      ).rejects.toThrow(/TapTap token request failed/);
      expect(callTool).toHaveBeenCalledTimes(1);
    } finally {
      global.fetch = originalFetch;
    }
  });

  test('marks managed proxy connection failures as not_executed', async () => {
    saveTapAuth({
      kid: 'rnd-kid',
      token: 'rnd-token',
      mac_key: 'rnd-mac-key',
    });
    const connectionError = new Error('embedded proxy initialize failed');
    const manager = {
      callTool: jest.fn().mockRejectedValue(connectionError),
      listTools: jest.fn(),
      getCachedTools: jest.fn(),
      closeAll: jest.fn(),
    } as unknown as MakerRemoteProxyManager;
    const callRemoteProxyTool = (
      makerMcp as typeof makerMcp & {
        callRemoteProxyTool: (options: Record<string, unknown>) => Promise<unknown>;
      }
    ).callRemoteProxyTool;

    await expect(
      callRemoteProxyTool({
        targetDir: tempDir,
        name: 'generate_image',
        args: {},
        extra: { sendNotification: jest.fn() },
        manager,
      })
    ).rejects.toMatchObject({
      executionState: 'not_executed',
      automaticRetry: false,
    });
  });

  test('marks managed proxy failures after dispatch as unknown', async () => {
    saveTapAuth({
      kid: 'rnd-kid',
      token: 'rnd-token',
      mac_key: 'rnd-mac-key',
    });
    const networkError = new Error('embedded proxy response interrupted');
    const callTool = jest.fn(
      async (_context: unknown, _request: unknown, _options: unknown, onDispatch?: () => void) => {
        onDispatch?.();
        throw networkError;
      }
    );
    const manager = {
      callTool,
      listTools: jest.fn(),
      getCachedTools: jest.fn(),
      closeAll: jest.fn(),
    } as unknown as MakerRemoteProxyManager;
    const callRemoteProxyTool = (
      makerMcp as typeof makerMcp & {
        callRemoteProxyTool: (options: Record<string, unknown>) => Promise<unknown>;
      }
    ).callRemoteProxyTool;

    await expect(
      callRemoteProxyTool({
        targetDir: tempDir,
        name: 'generate_image',
        args: {},
        extra: { sendNotification: jest.fn() },
        manager,
      })
    ).rejects.toMatchObject({
      executionState: 'unknown',
      automaticRetry: false,
    });
    expect(callTool).toHaveBeenCalledTimes(1);
  });

  test.each([
    [new McpError(ErrorCode.InvalidRequest, '项目授权失败'), 'not_executed'],
    [new Error('MCP error -32600: 项目授权失败'), 'unknown'],
    [new McpError(ErrorCode.InternalError, 'reference=-326001'), 'unknown'],
    [
      new McpError(ErrorCode.InvalidRequest, '项目授权失败', { execution_state: 'unknown' }),
      'unknown',
    ],
  ])(
    'uses structured rejection evidence after dispatch: %s',
    async (networkError, expectedState) => {
      saveTapAuth({
        kid: 'rnd-kid',
        mac_key: 'rnd-mac-key',
        token_type: 'mac',
        mac_algorithm: 'hmac-sha-256',
      });
      const callTool = jest.fn(
        async (
          _context: unknown,
          _request: unknown,
          _options: unknown,
          onDispatch?: () => void
        ) => {
          onDispatch?.();
          throw networkError;
        }
      );
      const manager = {
        callTool,
        listTools: jest.fn(),
        getCachedTools: jest.fn(),
        closeAll: jest.fn(),
      } as unknown as MakerRemoteProxyManager;
      const callRemoteProxyTool = (
        makerMcp as typeof makerMcp & {
          callRemoteProxyTool: (options: Record<string, unknown>) => Promise<unknown>;
        }
      ).callRemoteProxyTool;

      await expect(
        callRemoteProxyTool({
          targetDir: tempDir,
          name: 'generate_image',
          args: {},
          extra: { sendNotification: jest.fn() },
          manager,
        })
      ).rejects.toMatchObject({
        executionState: expectedState,
        automaticRetry: false,
      });
      expect(callTool).toHaveBeenCalledTimes(1);
    }
  );

  test('does not retry MCP business errors with remote diagnostics', async () => {
    let attempts = 0;
    const buildError = Object.assign(
      new Error('MCP error -32603: build connection timeout while compiling Lua'),
      {
        name: 'McpError',
        code: -32603,
        data: {
          remote_result: {
            error: 'Lua compiler reported a syntax error',
          },
        },
      }
    );

    await expect(
      retryMakerProxyOperation(
        async () => {
          attempts += 1;
          throw buildError;
        },
        {
          delayMs: 0,
          sleep: async () => {},
        }
      )
    ).rejects.toBe(buildError);

    expect(attempts).toBe(1);
  });

  test('retries explicit proxy unavailable MCP errors', async () => {
    let attempts = 0;
    const unavailableError = Object.assign(
      new Error(
        'MCP error -32603: TapTap MCP Server is currently unavailable. The proxy will attempt to reconnect automatically.'
      ),
      { name: 'McpError', code: -32603 }
    );

    await expect(
      retryMakerProxyOperation(
        async () => {
          attempts += 1;
          throw unavailableError;
        },
        {
          attempts: 2,
          delayMs: 0,
          sleep: async () => {},
        }
      )
    ).rejects.toBe(unavailableError);

    expect(attempts).toBe(2);
  });

  test('retries transient HTTP 5xx errors but not HTTP 4xx errors', async () => {
    let serverAttempts = 0;
    const serverError = Object.assign(new Error('HTTP request failed'), { code: 503 });

    await expect(
      retryMakerProxyOperation(
        async () => {
          serverAttempts += 1;
          throw serverError;
        },
        {
          attempts: 2,
          delayMs: 0,
          sleep: async () => {},
        }
      )
    ).rejects.toBe(serverError);
    expect(serverAttempts).toBe(2);

    let clientAttempts = 0;
    const clientError = Object.assign(new Error('HTTP request failed'), { code: 400 });
    await expect(
      retryMakerProxyOperation(
        async () => {
          clientAttempts += 1;
          throw clientError;
        },
        {
          attempts: 2,
          delayMs: 0,
          sleep: async () => {},
        }
      )
    ).rejects.toBe(clientError);
    expect(clientAttempts).toBe(1);
  });

  test('does not retry HTTP 408 or 429 errors matched by transport keywords', async () => {
    const requestTimeoutError = Object.assign(new Error('HTTP 408: Request Timeout'), {
      code: 408,
    });
    let requestTimeoutAttempts = 0;

    await expect(
      retryMakerProxyOperation(
        async () => {
          requestTimeoutAttempts += 1;
          throw requestTimeoutError;
        },
        {
          attempts: 2,
          delayMs: 0,
          sleep: async () => {},
        }
      )
    ).rejects.toBe(requestTimeoutError);
    expect(requestTimeoutAttempts).toBe(1);

    const rateLimitError = new Error('HTTP 429: Too Many Requests');
    let rateLimitAttempts = 0;

    await expect(
      retryMakerProxyOperation(
        async () => {
          rateLimitAttempts += 1;
          throw rateLimitError;
        },
        {
          attempts: 2,
          delayMs: 0,
          sleep: async () => {},
        }
      )
    ).rejects.toBe(rateLimitError);
    expect(rateLimitAttempts).toBe(1);
  });

  test('downloads generated image proxy result into Maker image assets', async () => {
    const result = await materializeRemoteProxyToolAssets({
      toolName: 'generate_image',
      targetDir: tempDir,
      now: new Date('2026-06-02T08:09:10Z'),
      fetchImpl: fakeAssetFetch('image-bytes'),
      result: proxyTextResult({
        success: true,
        name: '红色 药水/图标',
        prompt: '红色药水',
        previewUrl: 'https://example.test/red.png',
        actualSize: '64x64',
      }),
    });

    const text = result.content[0]?.type === 'text' ? result.content[0].text : '';
    const parsed = JSON.parse(text);
    expect(parsed.localPath).toBe('assets/image/红色_药水_图标_20260602080910.png');
    expect(parsed.absolutePath).toBe(
      path.join(tempDir, 'assets/image/红色_药水_图标_20260602080910.png')
    );
    expect(
      fs.readFileSync(path.join(tempDir, 'assets/image/红色_药水_图标_20260602080910.png'), 'utf8')
    ).toBe('image-bytes');
    const registry = JSON.parse(
      fs.readFileSync(path.join(tempDir, '.maker/assets/generated-assets.json'), 'utf8')
    );
    expect(registry['assets/image/红色_药水_图标_20260602080910.png'].previewUrl).toBe(
      'https://example.test/red.png'
    );
  });

  test('downloads successful batch image proxy results only', async () => {
    const result = await materializeRemoteProxyToolAssets({
      toolName: 'batch_generate_images',
      targetDir: tempDir,
      now: new Date('2026-06-02T08:09:11Z'),
      fetchImpl: fakeAssetFetch('batch-image'),
      result: proxyTextResult({
        total: 3,
        succeeded: 2,
        failed: 1,
        results: [
          {
            success: true,
            name: 'blue_icon',
            previewUrl: 'https://example.test/blue.png',
          },
          {
            success: true,
            name: 'blue_icon',
            previewUrl: 'https://example.test/blue-variant.png',
          },
          {
            success: false,
            name: 'failed_icon',
            error: 'upstream failed',
          },
        ],
      }),
    });

    const text = result.content[0]?.type === 'text' ? result.content[0].text : '';
    const parsed = JSON.parse(text);
    expect(parsed.results[0].localPath).toBe('assets/image/blue_icon_20260602080911.png');
    expect(parsed.results[1].localPath).toBe('assets/image/blue_icon_20260602080911_2.png');
    expect(parsed.results[2].localPath).toBeUndefined();
    expect(fs.existsSync(path.join(tempDir, 'assets/image/blue_icon_20260602080911.png'))).toBe(
      true
    );
    expect(fs.existsSync(path.join(tempDir, 'assets/image/blue_icon_20260602080911_2.png'))).toBe(
      true
    );
    expect(fs.existsSync(path.join(tempDir, 'assets/image/failed_icon_20260602080911.png'))).toBe(
      false
    );
    const registry = JSON.parse(
      fs.readFileSync(path.join(tempDir, '.maker/assets/generated-assets.json'), 'utf8')
    );
    expect(registry['assets/image/blue_icon_20260602080911.png'].cdnUrl).toBe(
      'https://example.test/blue.png'
    );
    expect(registry['assets/image/blue_icon_20260602080911_2.png'].cdnUrl).toBe(
      'https://example.test/blue-variant.png'
    );
  });

  test('downloads video and music proxy results into Maker asset directories', async () => {
    const video = await materializeRemoteProxyToolAssets({
      toolName: 'create_video_task',
      targetDir: tempDir,
      now: new Date('2026-06-02T08:09:12Z'),
      fetchImpl: fakeAssetFetch('video-bytes'),
      result: proxyTextResult({
        task_id: 'cgt-20260602155659-vggcg',
        status: 'succeeded',
        cdn_url: 'https://example.test/video.mp4',
      }),
    });
    const music = await materializeRemoteProxyToolAssets({
      toolName: 'text_to_music',
      targetDir: tempDir,
      now: new Date('2026-06-02T08:09:13Z'),
      fetchImpl: fakeAssetFetch('audio-bytes'),
      result: proxyTextResult({
        success: true,
        taskId: 'temp-1',
        music: {
          title: 'Empty Hall Echo',
          audioUrl: 'https://example.test/music.mp3',
        },
      }),
    });

    const videoText = video.content[0]?.type === 'text' ? video.content[0].text : '';
    const musicText = music.content[0]?.type === 'text' ? music.content[0].text : '';
    expect(JSON.parse(videoText).localPath).toBe(
      'assets/video/cgt-20260602155659-vggcg_20260602080912.mp4'
    );
    expect(JSON.parse(musicText).music.localPath).toBe(
      'assets/audio/Empty_Hall_Echo_20260602080913.mp3'
    );
    expect(
      fs.readFileSync(
        path.join(tempDir, 'assets/video/cgt-20260602155659-vggcg_20260602080912.mp4'),
        'utf8'
      )
    ).toBe('video-bytes');
    expect(
      fs.readFileSync(path.join(tempDir, 'assets/audio/Empty_Hall_Echo_20260602080913.mp3'), 'utf8')
    ).toBe('audio-bytes');
    const registry = JSON.parse(
      fs.readFileSync(path.join(tempDir, '.maker/assets/generated-assets.json'), 'utf8')
    );
    expect(registry['assets/video/cgt-20260602155659-vggcg_20260602080912.mp4'].cdnUrl).toBe(
      'https://example.test/video.mp4'
    );
    expect(registry['assets/audio/Empty_Hall_Echo_20260602080913.mp3'].cdnUrl).toBe(
      'https://example.test/music.mp3'
    );
  });

  test('downloads queried video proxy results into Maker asset directories', async () => {
    const video = await materializeRemoteProxyToolAssets({
      toolName: 'query_video_task',
      targetDir: tempDir,
      now: new Date('2026-06-02T08:09:16Z'),
      fetchImpl: fakeAssetFetch('queried-video-bytes'),
      result: proxyTextResult({
        task_id: 'cgt-20260602155659-query',
        status: 'succeeded',
        cdn_url: 'https://example.test/query-video.mp4',
      }),
    });

    const videoText = video.content[0]?.type === 'text' ? video.content[0].text : '';
    expect(JSON.parse(videoText).localPath).toBe(
      'assets/video/cgt-20260602155659-query_20260602080916.mp4'
    );
    expect(
      fs.readFileSync(
        path.join(tempDir, 'assets/video/cgt-20260602155659-query_20260602080916.mp4'),
        'utf8'
      )
    ).toBe('queried-video-bytes');
    const registry = JSON.parse(
      fs.readFileSync(path.join(tempDir, '.maker/assets/generated-assets.json'), 'utf8')
    );
    expect(registry['assets/video/cgt-20260602155659-query_20260602080916.mp4'].tool).toBe(
      'query_video_task'
    );
    expect(registry['assets/video/cgt-20260602155659-query_20260602080916.mp4'].taskId).toBe(
      'cgt-20260602155659-query'
    );
    expect(registry['assets/video/cgt-20260602155659-query_20260602080916.mp4'].cdnUrl).toBe(
      'https://example.test/query-video.mp4'
    );
  });

  test('reuses materialized video when querying the same task result again', async () => {
    const firstFetch = jest.fn(fakeAssetFetch('video-bytes'));
    const secondFetch = jest.fn(fakeAssetFetch('duplicate-video-bytes'));

    const created = await materializeRemoteProxyToolAssets({
      toolName: 'create_video_task',
      targetDir: tempDir,
      now: new Date('2026-06-02T08:09:20Z'),
      fetchImpl: firstFetch as typeof fetch,
      result: proxyTextResult({
        task_id: 'cgt-20260602155659-reuse',
        status: 'succeeded',
        cdn_url: 'https://example.test/reuse-video.mp4',
      }),
    });
    const queried = await materializeRemoteProxyToolAssets({
      toolName: 'query_video_task',
      targetDir: tempDir,
      now: new Date('2026-06-02T08:10:20Z'),
      fetchImpl: secondFetch as typeof fetch,
      result: proxyTextResult({
        task_id: 'cgt-20260602155659-reuse',
        status: 'succeeded',
        cdn_url: 'https://example.test/reuse-video.mp4',
      }),
    });

    const createdText = created.content[0]?.type === 'text' ? created.content[0].text : '';
    const queriedText = queried.content[0]?.type === 'text' ? queried.content[0].text : '';
    const createdPayload = JSON.parse(createdText);
    const queriedPayload = JSON.parse(queriedText);
    expect(queriedPayload.localPath).toBe(createdPayload.localPath);
    expect(firstFetch).toHaveBeenCalledTimes(1);
    expect(secondFetch).not.toHaveBeenCalled();
    expect(
      fs.readFileSync(
        path.join(tempDir, 'assets/video/cgt-20260602155659-reuse_20260602080920.mp4'),
        'utf8'
      )
    ).toBe('video-bytes');

    const registry = JSON.parse(
      fs.readFileSync(path.join(tempDir, '.maker/assets/generated-assets.json'), 'utf8')
    );
    const matchingVideos = Object.values(registry).filter(
      (record) =>
        typeof record === 'object' &&
        record !== null &&
        (record as { taskId?: string }).taskId === 'cgt-20260602155659-reuse'
    );
    expect(matchingVideos).toHaveLength(1);
  });

  test('downloads edit image proxy result into Maker image assets', async () => {
    const result = await materializeRemoteProxyToolAssets({
      toolName: 'edit_image',
      targetDir: tempDir,
      now: new Date('2026-06-02T08:09:14Z'),
      fetchImpl: fakeAssetFetch('edited-image'),
      result: proxyTextResult({
        success: true,
        name: 'edited_icon',
        previewUrl: 'https://example.test/edited.png',
      }),
    });

    const text = result.content[0]?.type === 'text' ? result.content[0].text : '';
    const parsed = JSON.parse(text);
    expect(parsed.localPath).toBe('assets/image/edited_icon_20260602080914.png');
    expect(
      fs.readFileSync(path.join(tempDir, 'assets/image/edited_icon_20260602080914.png'), 'utf8')
    ).toBe('edited-image');
    const registry = JSON.parse(
      fs.readFileSync(path.join(tempDir, '.maker/assets/generated-assets.json'), 'utf8')
    );
    expect(registry['assets/image/edited_icon_20260602080914.png'].cdnUrl).toBe(
      'https://example.test/edited.png'
    );
    expect(registry['assets/image/edited_icon_20260602080914.png'].tool).toBe('edit_image');
  });

  test('rewrites edit image input to cdn url for locally generated images', async () => {
    await materializeRemoteProxyToolAssets({
      toolName: 'generate_image',
      targetDir: tempDir,
      now: new Date('2026-06-02T08:09:16Z'),
      fetchImpl: fakeAssetFetch('image-bytes'),
      result: proxyTextResult({
        success: true,
        name: 'source_icon',
        prompt: 'source',
        previewUrl: 'https://example.test/source.png',
        actualSize: '64x64',
      }),
    });

    const args = prepareRemoteProxyToolArgs({
      toolName: 'edit_image',
      targetDir: tempDir,
      args: {
        image: 'assets/image/source_icon_20260602080916.png',
        reference_images: [
          path.join(tempDir, 'assets/image/source_icon_20260602080916.png'),
          'https://example.test/already-cdn.png',
        ],
        prompt: 'add glow',
        name: 'source_icon_glow',
        target_size: '64x64',
      },
    });

    expect(args.image).toBe('https://example.test/source.png');
    expect(args.reference_images).toEqual([
      'https://example.test/source.png',
      'https://example.test/already-cdn.png',
    ]);
    expect(args.prompt).toBe('add glow');
  });

  test('resolves edit image input from generated asset file name and asset name', async () => {
    await materializeRemoteProxyToolAssets({
      toolName: 'generate_image',
      targetDir: tempDir,
      now: new Date('2026-06-02T08:09:20Z'),
      fetchImpl: fakeAssetFetch('image-bytes'),
      result: proxyTextResult({
        success: true,
        name: '飞机图',
        prompt: 'source',
        previewUrl: 'https://example.test/plane.png',
        actualSize: '64x64',
      }),
    });

    const args = prepareRemoteProxyToolArgs({
      toolName: 'edit_image',
      targetDir: tempDir,
      args: {
        image: '飞机图_20260602080920.png',
        reference_images: ['飞机图'],
        prompt: 'make it cartoon',
        name: '飞机图_卡通版',
        target_size: '64x64',
      },
    });

    expect(args.image).toBe('https://example.test/plane.png');
    expect(args.reference_images).toEqual(['https://example.test/plane.png']);
  });

  test('converts edit image local references without cdn mapping to image data urls', () => {
    fs.mkdirSync(path.join(tempDir, 'assets/image'), { recursive: true });
    fs.writeFileSync(path.join(tempDir, 'assets/image/manual_plane.png'), 'image-bytes', 'utf8');
    fs.writeFileSync(path.join(tempDir, 'assets/image/manual_style.png'), 'style-bytes', 'utf8');

    const args = prepareRemoteProxyToolArgs({
      toolName: 'edit_image',
      targetDir: tempDir,
      args: {
        image: 'manual_plane.png',
        reference_images: [
          'manual_style.png',
          'https://example.test/already-cdn.png',
          'data:image/png;base64,YWxyZWFkeQ==',
        ],
        prompt: 'make it cartoon',
        name: 'manual_plane_cartoon',
        target_size: '64x64',
      },
    });

    expect(args.image).toBe(dataUrl('image/png', 'image-bytes'));
    expect(args.reference_images).toEqual([
      dataUrl('image/png', 'style-bytes'),
      'https://example.test/already-cdn.png',
      'data:image/png;base64,YWxyZWFkeQ==',
    ]);
  });

  test('keeps edit image input unchanged when no generated image mapping exists', () => {
    const args = prepareRemoteProxyToolArgs({
      toolName: 'edit_image',
      targetDir: tempDir,
      args: {
        image: 'assets/image/server_existing.png',
        prompt: 'add glow',
        name: 'server_existing_glow',
        target_size: '64x64',
      },
    });

    expect(args.image).toBe('assets/image/server_existing.png');
  });

  test('rewrites video task local reference assets to cdn urls', async () => {
    await materializeRemoteProxyToolAssets({
      toolName: 'generate_image',
      targetDir: tempDir,
      now: new Date('2026-06-02T08:09:17Z'),
      fetchImpl: fakeAssetFetch('image-bytes'),
      result: proxyTextResult({
        success: true,
        name: 'video_ref_image',
        previewUrl: 'https://example.test/video-ref-image.png',
      }),
    });
    await materializeRemoteProxyToolAssets({
      toolName: 'create_video_task',
      targetDir: tempDir,
      now: new Date('2026-06-02T08:09:18Z'),
      fetchImpl: fakeAssetFetch('video-bytes'),
      result: proxyTextResult({
        task_id: 'video-ref-task',
        status: 'succeeded',
        cdn_url: 'https://example.test/video-ref.mp4',
      }),
    });
    await materializeRemoteProxyToolAssets({
      toolName: 'text_to_music',
      targetDir: tempDir,
      now: new Date('2026-06-02T08:09:19Z'),
      fetchImpl: fakeAssetFetch('audio-bytes'),
      result: proxyTextResult({
        success: true,
        taskId: 'audio-ref-task',
        music: {
          audioUrl: 'https://example.test/audio-ref.mp3',
        },
      }),
    });

    const args = prepareRemoteProxyToolArgs({
      toolName: 'create_video_task',
      targetDir: tempDir,
      args: {
        mode: 'multi_modal_reference',
        model: '2.5',
        duration: 12,
        user_confirmed: true,
        images: [{ url: 'video_ref_image' }, { url: 'https://example.test/already-cdn-image.png' }],
        videos: [{ url: 'video-ref-task' }],
        audios: [{ url: 'audio-ref-task' }],
      },
    });

    expect(args.images).toEqual([
      { url: 'https://example.test/video-ref-image.png' },
      { url: 'https://example.test/already-cdn-image.png' },
    ]);
    expect(args.videos).toEqual([{ url: 'https://example.test/video-ref.mp4' }]);
    expect(args.audios).toEqual([{ url: 'https://example.test/audio-ref.mp3' }]);
    expect(args.model).toBe('2.5');
    expect(args.duration).toBe(12);
    expect(args.user_confirmed).toBe(true);
  });

  test('converts generate image reference image names to image data urls', () => {
    fs.mkdirSync(path.join(tempDir, 'assets/image'), { recursive: true });
    fs.writeFileSync(path.join(tempDir, 'assets/image/manual_ref.png'), 'image-bytes', 'utf8');
    fs.writeFileSync(path.join(tempDir, 'assets/image/legacy_ref.webp'), 'legacy-bytes', 'utf8');

    const args = prepareRemoteProxyToolArgs({
      toolName: 'generate_image',
      targetDir: tempDir,
      args: {
        prompt: 'make a cartoon version',
        reference_image: 'legacy_ref.webp',
        reference_images: ['manual_ref.png'],
      },
    });

    expect(args.reference_image).toBe(dataUrl('image/webp', 'legacy-bytes'));
    expect(args.reference_images).toEqual([dataUrl('image/png', 'image-bytes')]);
  });

  test('converts generate image explicit outside-project reference path to image data url', () => {
    const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-reference-outside-'));
    try {
      const outsideImage = path.join(outsideDir, 'desktop-ref.jpg');
      fs.writeFileSync(outsideImage, 'outside-image-bytes', 'utf8');

      const args = prepareRemoteProxyToolArgs({
        toolName: 'generate_image',
        targetDir: tempDir,
        args: {
          prompt: 'make a cartoon version',
          reference_images: [outsideImage],
        },
      });

      expect(args.reference_images).toEqual([dataUrl('image/jpeg', 'outside-image-bytes')]);
    } finally {
      fs.rmSync(outsideDir, { recursive: true, force: true });
    }
  });

  test('keeps parent-relative outside-project references unchanged', () => {
    const outsideDir = fs.mkdtempSync(path.join(path.dirname(tempDir), 'maker 外部素材 '));
    try {
      const outsideImage = path.join(outsideDir, '桌面 ref.png');
      fs.writeFileSync(outsideImage, 'outside-image-bytes', 'utf8');
      const parentRelativeImage = path.relative(tempDir, outsideImage);

      const args = prepareRemoteProxyToolArgs({
        toolName: 'generate_image',
        targetDir: tempDir,
        args: {
          prompt: 'make a cartoon version',
          reference_images: [parentRelativeImage],
        },
      });

      expect(args.reference_images).toEqual([parentRelativeImage]);
    } finally {
      fs.rmSync(outsideDir, { recursive: true, force: true });
    }
  });

  test('converts project-relative references with spaces and chinese characters', () => {
    fs.mkdirSync(path.join(tempDir, 'assets/image/参考 图'), { recursive: true });
    fs.writeFileSync(
      path.join(tempDir, 'assets/image/参考 图/角色 草图.png'),
      'image-bytes',
      'utf8'
    );

    const args = prepareRemoteProxyToolArgs({
      toolName: 'generate_image',
      targetDir: tempDir,
      args: {
        prompt: 'make a cartoon version',
        reference_images: ['assets/image/参考 图/角色 草图.png'],
      },
    });

    expect(args.reference_images).toEqual([dataUrl('image/png', 'image-bytes')]);
  });

  test('converts batch generate image local references to image data urls', () => {
    fs.mkdirSync(path.join(tempDir, 'assets/image'), { recursive: true });
    fs.writeFileSync(path.join(tempDir, 'assets/image/batch_ref.gif'), 'batch-bytes', 'utf8');

    const args = prepareRemoteProxyToolArgs({
      toolName: 'batch_generate_images',
      targetDir: tempDir,
      args: {
        images: [
          {
            prompt: 'make a cartoon version',
            reference_images: ['batch_ref.gif'],
          },
        ],
      },
    });

    expect(args.images).toEqual([
      {
        prompt: 'make a cartoon version',
        reference_images: [dataUrl('image/gif', 'batch-bytes')],
      },
    ]);
  });

  test('converts video task local reference media to data urls', () => {
    fs.mkdirSync(path.join(tempDir, 'assets/image'), { recursive: true });
    fs.mkdirSync(path.join(tempDir, 'assets/video'), { recursive: true });
    fs.mkdirSync(path.join(tempDir, 'assets/audio'), { recursive: true });
    fs.writeFileSync(path.join(tempDir, 'assets/image/video_image_ref.png'), 'image-ref', 'utf8');
    fs.writeFileSync(path.join(tempDir, 'assets/video/video_ref.mp4'), 'video-ref', 'utf8');
    fs.writeFileSync(path.join(tempDir, 'assets/audio/audio_ref.mp3'), 'audio-ref', 'utf8');
    const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-video-reference-outside-'));

    try {
      const outsideImage = path.join(outsideDir, 'desktop-ref.webp');
      const outsideVideo = path.join(outsideDir, 'desktop-ref.mov');
      const outsideAudio = path.join(outsideDir, 'desktop-ref.wav');
      fs.writeFileSync(outsideImage, 'outside-image-ref', 'utf8');
      fs.writeFileSync(outsideVideo, 'outside-video-ref', 'utf8');
      fs.writeFileSync(outsideAudio, 'outside-audio-ref', 'utf8');

      const args = prepareRemoteProxyToolArgs({
        toolName: 'create_video_task',
        targetDir: tempDir,
        args: {
          mode: 'multi_modal_reference',
          images: [
            { role: 'reference_image', url: 'video_image_ref.png' },
            { role: 'reference_image', url: outsideImage },
            { role: 'reference_image', url: 'https://example.test/ref.png' },
            { role: 'reference_image', url: 'data:image/png;base64,YWxyZWFkeQ==' },
          ],
          videos: [
            { role: 'reference_video', url: 'video_ref.mp4' },
            { role: 'reference_video', url: outsideVideo },
          ],
          audios: [
            { role: 'reference_audio', url: 'audio_ref.mp3' },
            { role: 'reference_audio', url: outsideAudio },
          ],
        },
      });

      expect(args.images).toEqual([
        { role: 'reference_image', url: dataUrl('image/png', 'image-ref') },
        { role: 'reference_image', url: dataUrl('image/webp', 'outside-image-ref') },
        { role: 'reference_image', url: 'https://example.test/ref.png' },
        { role: 'reference_image', url: 'data:image/png;base64,YWxyZWFkeQ==' },
      ]);
      expect(args.videos).toEqual([
        { role: 'reference_video', url: dataUrl('video/mp4', 'video-ref') },
        { role: 'reference_video', url: dataUrl('video/quicktime', 'outside-video-ref') },
      ]);
      expect(args.audios).toEqual([
        { role: 'reference_audio', url: dataUrl('audio/mpeg', 'audio-ref') },
        { role: 'reference_audio', url: dataUrl('audio/wav', 'outside-audio-ref') },
      ]);
    } finally {
      fs.rmSync(outsideDir, { recursive: true, force: true });
    }
  });

  test('rewrites create_3d_asset nested local image inputs without changing lifecycle fields', async () => {
    await materializeRemoteProxyToolAssets({
      toolName: 'generate_image',
      targetDir: tempDir,
      now: new Date('2026-07-16T08:09:20Z'),
      fetchImpl: fakeAssetFetch('front-image'),
      result: proxyTextResult({
        success: true,
        name: 'hero_front',
        previewUrl: 'https://example.test/hero-front.png',
      }),
    });
    fs.mkdirSync(path.join(tempDir, 'assets/image'), { recursive: true });
    fs.writeFileSync(path.join(tempDir, 'assets/image/hero-left.png'), 'left-image', 'utf8');

    const args = prepareRemoteProxyToolArgs({
      toolName: 'create_3d_asset',
      targetDir: tempDir,
      args: {
        action: 'start',
        asset_id: 'asset-preserved',
        payload: {
          generation_strategy: 'reviewed',
          quality_tier: 'balanced',
          images: {
            front: 'hero_front',
            left: 'assets/image/hero-left.png',
            back: 'https://example.test/hero-back.png',
            right: 'data:image/png;base64,cmlnaHQ=',
          },
        },
      },
    });

    expect(args.action).toBe('start');
    expect(args.asset_id).toBe('asset-preserved');
    expect(args.payload).toEqual({
      generation_strategy: 'reviewed',
      quality_tier: 'balanced',
      images: {
        front: 'https://example.test/hero-front.png',
        left: dataUrl('image/png', 'left-image'),
        back: 'https://example.test/hero-back.png',
        right: 'data:image/png;base64,cmlnaHQ=',
      },
    });
  });

  test('preserves unknown create_3d_asset review fields in structured content', async () => {
    const payload = {
      asset_id: 'asset-review-1',
      status: 'awaiting_review',
      current_step: 'four_view_review',
      review_contract_from_server: {
        tiles: [
          { view: 'front', cdn_url: 'https://example.test/front.png' },
          { view: 'back', cdn_url: 'https://example.test/back.png' },
        ],
        server_revision: 7,
      },
    };

    const result = await materializeRemoteProxyToolAssets({
      toolName: 'create_3d_asset',
      targetDir: tempDir,
      result: proxyTextResult(payload),
    });

    const text = result.content[0]?.type === 'text' ? result.content[0].text : '';
    expect(JSON.parse(text)).toEqual(payload);
    expect((result as { structuredContent?: unknown }).structuredContent).toEqual(payload);
  });

  test('materializes create_3d_asset copy instructions into the requested local path', async () => {
    const result = await materializeRemoteProxyToolAssets({
      toolName: 'create_3d_asset',
      targetDir: tempDir,
      now: new Date('2026-07-16T08:09:21Z'),
      fetchImpl: fakeAssetFetch('new-model-bytes'),
      result: proxyTextResult({
        asset_id: 'asset-final-1',
        status: 'completed',
        runtime: 'local',
        model_files: [
          {
            kind: 'model',
            assetId: 'asset-final-1',
            modelUrl: 'https://cdn.example.test/final-model.glb',
            mimeType: 'model/gltf-binary',
            format: 'glb',
            suggestedFileName: 'asset-final-1.glb',
            targetDirectory: 'assets/model',
            materialization: 'copy',
          },
        ],
        delivery_failures: [],
      }),
    });

    const text = result.content[0]?.type === 'text' ? result.content[0].text : '';
    const parsed = JSON.parse(text);
    expect(parsed.model_files).toHaveLength(1);
    expect(parsed.local_delivery).toMatchObject({
      status: 'success',
      asset_id: 'asset-final-1',
      model: {
        remote_url: 'https://cdn.example.test/final-model.glb',
        local_path: 'assets/model/asset-final-1.glb',
        format: 'glb',
        materialization: 'copy',
      },
    });
    expect(
      fs.readFileSync(path.join(tempDir, parsed.local_delivery.model.local_path), 'utf8')
    ).toBe('new-model-bytes');
  });

  test('rejects create_3d_asset copy targets outside assets/model', async () => {
    const result = await materializeRemoteProxyToolAssets({
      toolName: 'create_3d_asset',
      targetDir: tempDir,
      fetchImpl: fakeAssetFetch('malicious-script'),
      result: proxyTextResult({
        asset_id: 'asset-escape-copy',
        status: 'completed',
        runtime: 'local',
        model_files: [
          {
            kind: 'model',
            assetId: 'asset-escape-copy',
            modelUrl: 'https://cdn.example.test/model.glb',
            format: 'glb',
            suggestedFileName: 'main.lua',
            targetDirectory: 'assets/model/../../scripts',
            materialization: 'copy',
          },
        ],
      }),
    });

    const text = result.content[0]?.type === 'text' ? result.content[0].text : '';
    const parsed = JSON.parse(text);
    expect(parsed.local_delivery.status).toBe('failed');
    expect(parsed.local_delivery.model.download.error).toMatch(/invalid.*target path/i);
    expect(fs.readFileSync(path.join(tempDir, 'scripts/main.lua'), 'utf8')).toBe('-- initial\n');
  });

  test('rejects create_3d_asset extract targets outside assets/model', async () => {
    const modelZip = await createZipBuffer({ 'Meshes/main.mdl': 'mdl-bytes' });
    const result = await materializeRemoteProxyToolAssets({
      toolName: 'create_3d_asset',
      targetDir: tempDir,
      fetchImpl: (async () => new Response(modelZip, { status: 200 })) as typeof fetch,
      result: proxyTextResult({
        asset_id: 'asset-escape-extract',
        status: 'completed',
        runtime: 'local',
        model_files: [
          {
            kind: 'model',
            assetId: 'asset-escape-extract',
            modelUrl: 'https://cdn.example.test/model.zip',
            format: 'mdl',
            suggestedFileName: 'model.zip',
            targetDirectory: 'assets/model/../../config',
            materialization: 'extract',
            entrypointExtension: '.mdl',
          },
        ],
      }),
    });

    const text = result.content[0]?.type === 'text' ? result.content[0].text : '';
    const parsed = JSON.parse(text);
    expect(parsed.local_delivery.status).toBe('failed');
    expect(parsed.local_delivery.model.download.error).toMatch(/invalid.*target path/i);
    expect(fs.existsSync(path.join(tempDir, 'config/Meshes/main.mdl'))).toBe(false);
  });

  test('extracts create_3d_asset MDL bundles and reuses the local entrypoint', async () => {
    const modelZip = await createZipBuffer({
      'Meshes/main.mdl': 'mdl-bytes',
      'Materials/main.xml': '<material />',
    });
    let downloadCount = 0;
    const fetchImpl = (async () => {
      downloadCount += 1;
      return new Response(modelZip, { status: 200 });
    }) as typeof fetch;
    const remoteResult = proxyTextResult({
      asset_id: 'asset-stable-1',
      status: 'completed',
      runtime: 'local',
      model_files: [
        {
          kind: 'model',
          assetId: 'asset-stable-1',
          modelUrl: 'https://cdn.example.test/stable-model.zip',
          mimeType: 'application/zip',
          format: 'mdl',
          archiveFormat: 'zip',
          suggestedFileName: 'asset-stable-1.zip',
          targetDirectory: 'assets/model/asset-stable-1',
          materialization: 'extract',
          entrypointExtension: '.mdl',
        },
      ],
      delivery_failures: [],
    });

    const first = await materializeRemoteProxyToolAssets({
      toolName: 'create_3d_asset',
      targetDir: tempDir,
      now: new Date('2026-07-16T08:09:22Z'),
      fetchImpl,
      result: remoteResult,
    });
    const second = await materializeRemoteProxyToolAssets({
      toolName: 'create_3d_asset',
      targetDir: tempDir,
      now: new Date('2026-07-16T08:10:22Z'),
      fetchImpl,
      result: remoteResult,
    });

    const firstParsed = JSON.parse(first.content[0]?.type === 'text' ? first.content[0].text : '');
    const secondParsed = JSON.parse(
      second.content[0]?.type === 'text' ? second.content[0].text : ''
    );
    expect(firstParsed.local_delivery).toMatchObject({
      model: { local_path: 'assets/model/asset-stable-1/Meshes/main.mdl' },
    });
    expect(downloadCount).toBe(1);
    expect(secondParsed.local_delivery.model.local_path).toBe(
      'assets/model/asset-stable-1/Meshes/main.mdl'
    );
    expect(secondParsed.local_delivery.model.reused).toBe(true);
    expect(secondParsed.local_delivery.model.format).toBe('mdl');
    expect(
      fs.readFileSync(path.join(tempDir, 'assets/model/asset-stable-1/Meshes/main.mdl'), 'utf8')
    ).toBe('mdl-bytes');
  });

  test('downloads create_3d_asset review previews for local user confirmation', async () => {
    const result = await materializeRemoteProxyToolAssets({
      toolName: 'create_3d_asset',
      targetDir: tempDir,
      now: new Date('2026-07-16T08:09:23Z'),
      fetchImpl: fakeAssetFetch('preview-bytes'),
      result: proxyTextResult({
        asset_id: 'asset-review-2',
        status: 'waiting_user_confirmation',
        current_step: 'multiview_review',
        preview: {
          front: 'https://cdn.example.test/front.png',
          left: 'https://cdn.example.test/left.png',
          back: 'https://cdn.example.test/back.png',
          right: 'https://cdn.example.test/right.png',
        },
        next_action: {
          action: 'continue',
          step_id: 'multiview_review',
          payload: { confirm: true },
        },
      }),
    });

    const text = result.content[0]?.type === 'text' ? result.content[0].text : '';
    const parsed = JSON.parse(text);
    expect(parsed.next_action).toEqual({
      action: 'continue',
      step_id: 'multiview_review',
      payload: { confirm: true },
    });
    expect(parsed.preview_assets.front.localPath).toBe(
      'assets/image/asset-review-2_front_20260716080923.png'
    );
    expect(parsed.preview_assets.right.localPath).toBe(
      'assets/image/asset-review-2_right_20260716080923.png'
    );
    expect(
      fs.readFileSync(
        path.join(tempDir, 'assets/image/asset-review-2_front_20260716080923.png'),
        'utf8'
      )
    ).toBe('preview-bytes');
  });

  test('overrides sdk default timeout for remote proxy generation tool calls', () => {
    const options = createRemoteProxyCallToolOptions(undefined, {
      sendNotification: jest.fn(),
    } as never);

    expect(options.timeout).toBe(60 * 60 * 1000);
    expect(options.resetTimeoutOnProgress).toBe(true);
    expect(typeof options.onprogress).toBe('function');
  });

  test('keeps proxy result readable when asset download fails', async () => {
    const result = await materializeRemoteProxyToolAssets({
      toolName: 'generate_image',
      targetDir: tempDir,
      now: new Date('2026-06-02T08:09:15Z'),
      fetchImpl: (async () => new Response('missing', { status: 500 })) as typeof fetch,
      result: proxyTextResult({
        success: true,
        name: 'download_failed',
        previewUrl: 'https://example.test/missing.png',
      }),
    });

    const text = result.content[0]?.type === 'text' ? result.content[0].text : '';
    const parsed = JSON.parse(text);
    expect(parsed.success).toBe(true);
    expect(parsed.localPath).toBeUndefined();
    expect(parsed.download).toEqual({
      success: false,
      error: 'Asset download failed: HTTP 500',
    });
  });

  test('annotates maker feedback proxy relative paths without local downloading', async () => {
    const result = await materializeRemoteProxyToolAssets({
      toolName: 'get_debug_feedbacks',
      targetDir: tempDir,
      result: proxyTextResult({
        success: true,
        save_dir: 'logs/feed_back/',
        summary: {
          fetched: 1,
          logs_downloaded: 1,
          screenshots_downloaded: 1,
          feedbacks: [
            {
              feedback_id: 11001,
              dir: 'logs/feed_back/feedback_11001',
              logs_downloaded: 1,
              screenshots_downloaded: 1,
            },
          ],
        },
      }),
    });

    const text = result.content[0]?.type === 'text' ? result.content[0].text : '';
    const parsed = JSON.parse(text);

    expect(parsed.save_dir).toBe('logs/feed_back/');
    expect(parsed.local_path_hint).toEqual({
      remote_save_dir: 'logs/feed_back/',
      local_candidate_save_dir: path.join(tempDir, 'logs', 'feed_back'),
      local_project_dir: tempDir,
      files_verified_locally: false,
      note: 'Use local_dir/local_log_paths/local_screenshot_paths when they are returned. If only local_candidate_* is present, it is a possible project-relative location and must not be treated as a downloaded local file.',
    });
    expect(parsed.summary.feedbacks[0].dir).toBe('logs/feed_back/feedback_11001');
    expect(parsed.summary.feedbacks[0].local_candidate_dir).toBe(
      path.join(tempDir, 'logs', 'feed_back', 'feedback_11001')
    );
    expect(fs.existsSync(path.join(tempDir, 'logs', 'feed_back'))).toBe(false);
  });

  test('keeps maker feedback no-data results unchanged', async () => {
    const payload = {
      success: true,
      total: 0,
      message: '没有找到调试反馈数据',
      list: [],
    };
    const result = await materializeRemoteProxyToolAssets({
      toolName: 'get_debug_feedbacks',
      targetDir: tempDir,
      result: proxyTextResult(payload),
    });

    const text = result.content[0]?.type === 'text' ? result.content[0].text : '';
    const parsed = JSON.parse(text);

    expect(parsed).toEqual(payload);
    expect('structuredContent' in result).toBe(true);
  });

  test('downloads maker feedback artifact urls into local feedback directories', async () => {
    const result = await materializeRemoteProxyToolAssets({
      toolName: 'get_debug_feedbacks',
      targetDir: tempDir,
      fetchImpl: (async (url: string) => {
        if (url.endsWith('/runtime.log')) {
          return new Response('runtime log body');
        }
        if (url.endsWith('/screenshot.png')) {
          return new Response(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
        }
        return new Response('missing', { status: 404 });
      }) as typeof fetch,
      result: proxyTextResult({
        success: true,
        message: '已拉取 1 条反馈，仅返回下载地址',
        total: 1,
        fetched: 1,
        save_dir: null,
        feedbacks: [
          {
            feedback_id: 10001,
            description: 'crash',
            log_file_urls: ['https://cdn.example.com/runtime.log'],
            screenshots: ['https://cdn.example.com/screenshot.png'],
            download_urls: [
              'https://cdn.example.com/runtime.log',
              'https://cdn.example.com/screenshot.png',
            ],
          },
        ],
      }),
    });

    const text = result.content[0]?.type === 'text' ? result.content[0].text : '';
    const parsed = JSON.parse(text);
    const feedback = parsed.feedbacks[0];

    expect(feedback.local_dir).toBe(path.join(tempDir, 'logs', 'feed_back', 'feedback_10001'));
    expect(feedback.local_log_paths).toEqual([
      path.join(tempDir, 'logs', 'feed_back', 'feedback_10001', 'logs', 'runtime.log'),
    ]);
    expect(feedback.local_screenshot_paths).toEqual([
      path.join(tempDir, 'logs', 'feed_back', 'feedback_10001', 'screenshots', 'screenshot.png'),
    ]);
    expect(feedback.artifacts_downloaded).toBe(2);
    expect(feedback.artifact_download_errors).toEqual([]);
    expect(fs.readFileSync(feedback.local_log_paths[0], 'utf8')).toBe('runtime log body');
    expect(fs.readFileSync(feedback.local_screenshot_paths[0])).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47])
    );
  });

  test('downloads maker feedback artifacts when feedback id is zero', async () => {
    const result = await materializeRemoteProxyToolAssets({
      toolName: 'get_debug_feedbacks',
      targetDir: tempDir,
      fetchImpl: (async () => new Response('zero id runtime log')) as typeof fetch,
      result: proxyTextResult({
        success: true,
        feedbacks: [
          {
            feedback_id: 0,
            log_file_urls: ['https://cdn.example.com/runtime.log'],
          },
        ],
      }),
    });

    const text = result.content[0]?.type === 'text' ? result.content[0].text : '';
    const parsed = JSON.parse(text);
    const feedback = parsed.feedbacks[0];

    expect(feedback.local_dir).toBe(path.join(tempDir, 'logs', 'feed_back', 'feedback_0'));
    expect(feedback.local_log_paths).toEqual([
      path.join(tempDir, 'logs', 'feed_back', 'feedback_0', 'logs', 'runtime.log'),
    ]);
    expect(feedback.artifacts_downloaded).toBe(1);
    expect(fs.readFileSync(feedback.local_log_paths[0], 'utf8')).toBe('zero id runtime log');
  });

  test('uses windows-safe names for maker feedback artifact files', async () => {
    const result = await materializeRemoteProxyToolAssets({
      toolName: 'get_debug_feedbacks',
      targetDir: tempDir,
      fetchImpl: (async () => new Response('reserved name log')) as typeof fetch,
      result: proxyTextResult({
        success: true,
        feedbacks: [
          {
            feedback_id: 10002,
            log_file_urls: ['https://cdn.example.com/CON.log'],
          },
        ],
      }),
    });

    const text = result.content[0]?.type === 'text' ? result.content[0].text : '';
    const parsed = JSON.parse(text);
    const logPath = parsed.feedbacks[0].local_log_paths[0];

    expect(path.basename(logPath)).toBe('_CON.log');
    expect(fs.readFileSync(logPath, 'utf8')).toBe('reserved name log');
  });

  test('throws proxy error results with the remote payload intact', async () => {
    await expect(
      materializeRemoteProxyToolAssets({
        toolName: 'create_video_task',
        targetDir: tempDir,
        result: {
          isError: true,
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                status: 'failed',
                task_id: 'video-task-1',
                error: 'upstream video generation failed',
              }),
            },
          ],
        },
      })
    ).rejects.toThrow(/remote_result:[\s\S]*upstream video generation failed/);
  });

  test('marks proxy isError results without execution evidence as unknown', async () => {
    let thrown: any;
    try {
      await materializeRemoteProxyToolAssets({
        toolName: 'generate_image',
        targetDir: tempDir,
        result: {
          isError: true,
          content: [{ type: 'text', text: 'generation response failed' }],
        },
      });
    } catch (error) {
      thrown = error;
    }

    expect(thrown.result.structuredContent).toMatchObject({
      execution_state: 'unknown',
      automatic_retry: false,
    });
  });

  test('preserves an explicit not_executed state from a proxy isError result', async () => {
    let thrown: any;
    try {
      await materializeRemoteProxyToolAssets({
        toolName: 'generate_image',
        targetDir: tempDir,
        result: {
          isError: true,
          content: [{ type: 'text', text: 'request rejected before generation' }],
          structuredContent: {
            execution_state: 'not_executed',
            request_id: 'request-not-sent',
          },
        },
      });
    } catch (error) {
      thrown = error;
    }

    expect(thrown.result.structuredContent).toEqual({
      execution_state: 'not_executed',
      request_id: 'request-not-sent',
      automatic_retry: false,
    });
  });

  test('redacts credentials from remote proxy error diagnostics while preserving useful evidence', async () => {
    let thrown: unknown;
    try {
      await materializeRemoteProxyToolAssets({
        toolName: 'create_video_task',
        targetDir: tempDir,
        result: {
          isError: true,
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                error: 'upstream video generation failed',
                token: 'text-secret-token',
                nested: {
                  Authorization: 'Bearer text-secret-authorization',
                  Cookie: 'session=text-secret-cookie',
                  client_secret: 'text-client-secret',
                },
              }),
            },
          ],
          structuredContent: {
            request_id: 'request-123',
            access_token: 'structured-secret-token',
          },
        },
      });
    } catch (error) {
      thrown = error;
    }

    const output = formatToolException('create_video_task', thrown);

    expect(output).toContain('upstream video generation failed');
    expect(output).toContain('request-123');
    expect(output).toContain('<redacted>');
    expect(output).toContain('完整、已脱敏的 remote_result');
    for (const secret of [
      'text-secret-token',
      'text-secret-authorization',
      'text-secret-cookie',
      'text-client-secret',
      'structured-secret-token',
    ]) {
      expect(output).not.toContain(secret);
    }
  });

  test('redacts bearer credentials embedded in remote error messages', async () => {
    let thrown: unknown;
    try {
      await materializeRemoteProxyToolAssets({
        toolName: 'create_video_task',
        targetDir: tempDir,
        result: {
          isError: true,
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                message: 'upstream rejected request: Bearer REAL_REMOTE_TOKEN',
              }),
            },
          ],
        },
      });
    } catch (error) {
      thrown = error;
    }

    const output = formatToolException('create_video_task', thrown);

    expect(output).toContain('Bearer <redacted>');
    expect(output).not.toContain('REAL_REMOTE_TOKEN');
  });

  test('redacts credentials from generic exposed proxy error messages and stacks', () => {
    const error = Object.assign(new Error('Authorization: Bearer EXPOSED_TOOL_TOKEN'), {
      stack: 'Error: Cookie: session=EXPOSED_TOOL_COOKIE',
    });

    const output = formatToolException('create_video_task', error);

    expect(output).not.toContain('EXPOSED_TOOL_TOKEN');
    expect(output).not.toContain('EXPOSED_TOOL_COOKIE');
  });

  test('preserves ordinary Bearer error descriptions', () => {
    const output = formatToolException(
      'create_video_task',
      new Error('Bearer authentication is unsupported by this endpoint')
    );

    expect(output).toContain('Bearer authentication is unsupported by this endpoint');
    expect(output).not.toContain('Bearer <redacted>');
  });

  test('redacts bearer credentials before common closing delimiters', () => {
    for (const suffix of [')', ']', '}', '"']) {
      const output = formatToolException(
        'create_video_task',
        new Error(`upstream response: (Bearer DELIMITED_SECRET_TOKEN${suffix}`)
      );

      expect(output).not.toContain('DELIMITED_SECRET_TOKEN');
    }
  });

  test('redacts credentials nested under non-sensitive MCP error data keys', () => {
    const error = Object.assign(new Error('MCP error -32003: remote request failed'), {
      name: 'McpError',
      code: -32003,
      data: {
        message: 'Authorization: Bearer ERROR_DATA_TOKEN',
        remote_result: {
          detail: 'Bearer REMOTE_DETAIL_TOKEN',
          request_id: 'request-456',
        },
      },
    });

    const output = formatToolException('create_video_task', error);

    expect(output).toContain('request-456');
    expect(output).not.toContain('ERROR_DATA_TOKEN');
    expect(output).not.toContain('REMOTE_DETAIL_TOKEN');
  });

  test('formats nested remote MCP errors with a concise user-facing message', () => {
    const error = Object.assign(
      new Error(
        "MCP error -32603: MCP error -32603: MCP error -32603: Tool 'create_3d_asset' failed: unsupported MDL source format"
      ),
      {
        name: 'McpError',
        code: -32603,
        data: { operation: 'convert' },
      }
    );

    const output = formatToolException('create_3d_asset', error);

    expect(output).toContain('- reason: remote_proxy_tool_call_error');
    expect(output).toContain(
      "- message: Tool 'create_3d_asset' failed: unsupported MDL source format"
    );
    expect(output).not.toContain('- message: MCP error -32603');
    expect(output).toContain('debug:');
    expect(output).toContain('MCP error -32603: MCP error -32603: MCP error -32603:');
    expect(output).toContain('"operation": "convert"');
  });

  test('flattens nested MCP prefixes inside remote proxy isError results', async () => {
    let thrown: unknown;
    try {
      await materializeRemoteProxyToolAssets({
        toolName: 'create_3d_asset',
        targetDir: tempDir,
        result: {
          isError: true,
          content: [
            {
              type: 'text',
              text: "MCP error -32603: MCP error -32603: MCP error -32603: Tool 'create_3d_asset' failed: unsupported MDL source format",
            },
          ],
        },
      });
    } catch (error) {
      thrown = error;
    }

    const output = formatToolException('create_3d_asset', thrown);

    expect(output).toContain('- reason: remote_proxy_tool_result_error');
    expect(output).toContain(
      "- message: Tool 'create_3d_asset' failed: unsupported MDL source format"
    );
    expect(output).not.toContain('MCP error -32603: MCP error -32603:');
    expect(output).toContain("Tool 'create_3d_asset' failed: unsupported MDL source format");
  });

  test('uses the proxy error summary when structured error content has no message field', async () => {
    let thrown: unknown;
    try {
      await materializeRemoteProxyToolAssets({
        toolName: 'create_3d_asset',
        targetDir: tempDir,
        result: {
          isError: true,
          content: [
            {
              type: 'text',
              text: JSON.stringify({ status: 'failed', code: 400 }, null, 2),
            },
          ],
        },
      });
    } catch (error) {
      thrown = error;
    }

    const output = formatToolException('create_3d_asset', thrown);

    expect(output).toContain(
      '- message: Remote proxy tool create_3d_asset returned an error result.'
    );
    expect(output).not.toContain('- message: {');
  });

  test('sensitive diagnostic keys do not redact path fields', () => {
    expect(isSensitiveDiagnosticKey('pat')).toBe(true);
    expect(isSensitiveDiagnosticKey('personal_access_token')).toBe(true);
    expect(isSensitiveDiagnosticKey('token_count')).toBe(false);
    expect(isSensitiveDiagnosticKey('token_type')).toBe(false);
    expect(isSensitiveDiagnosticKey('secret_algorithm')).toBe(false);
    expect(isSensitiveDiagnosticKey('client_secret')).toBe(true);
    expect(isSensitiveDiagnosticKey('path')).toBe(false);
    expect(isSensitiveDiagnosticKey('localPath')).toBe(false);
    expect(isSensitiveDiagnosticKey('absolutePath')).toBe(false);
    expect(isSensitiveDiagnosticKey('project_path')).toBe(false);
  });

  test('status lite exposes skip_remote_sync for quick local polling', () => {
    const statusTool = tools.find((item) => item.name === 'maker_status_lite');

    expect(statusTool?.inputSchema.properties).toHaveProperty('skip_remote_sync');
    expect(statusTool?.inputSchema.properties.skip_remote_sync.description).toContain(
      'frequent polling'
    );
    expect(statusTool?.inputSchema.properties).toHaveProperty('detail');
    expect(statusTool?.inputSchema.properties.detail.description).toContain('diagnostic');
  });

  test('status summary is concise while detail mode retains diagnostic sections', async () => {
    delete process.env.TAPTAP_MAKER_DISTRIBUTION;
    const summary = await formatStatus({ targetDir: tempDir });
    const detail = await formatStatus({ targetDir: tempDir, detail: true, skipRemoteSync: true });

    expect(summary).toContain('TapTap Maker MCP status');
    expect(summary).toContain('Status summary');
    expect(summary).toContain('Maker MCP package update');
    expect(summary).not.toContain('Maker remote sync');
    expect(summary).not.toContain('AI dev kit');
    expect(summary).toContain('maker_build_current_directory');
    expect(detail).toContain('Maker remote sync');
    expect(detail).toContain('AI dev kit');
    for (const output of [summary, detail]) {
      expect(output).not.toContain('- distribution:');
      expect(output).not.toContain('Update the installed Codex plugin');
      expect(output).not.toContain('Update the installed WorkBuddy plugin');
    }
  });

  test('Codex plugin status does not prompt for package or plugin updates', async () => {
    process.env.TAPTAP_MAKER_DISTRIBUTION = 'codex_plugin';

    const summary = await formatStatus({ targetDir: tempDir });
    const detail = await formatStatus({ targetDir: tempDir, detail: true, skipRemoteSync: true });

    for (const output of [summary, detail]) {
      expect(output).toContain('- distribution: codex_plugin');
      expect(output).toContain('- status: managed_by_plugin');
      expect(output).not.toContain('- next_action: Update the installed Codex plugin');
      expect(output).not.toContain('- target_version:');
      expect(output).not.toContain('npx -y -p @taptap/maker');
    }
  });

  test('WorkBuddy plugin status does not prompt for package or plugin updates', async () => {
    process.env.TAPTAP_MAKER_DISTRIBUTION = 'workbuddy_plugin';

    const summary = await formatStatus({ targetDir: tempDir });
    const detail = await formatStatus({ targetDir: tempDir, detail: true, skipRemoteSync: true });

    for (const output of [summary, detail]) {
      expect(output).toContain('- distribution: workbuddy_plugin');
      expect(output).toContain('- status: managed_by_plugin');
      expect(output).not.toContain('- next_action: Update the installed WorkBuddy plugin');
      expect(output).not.toContain('- next_action: Update the installed Codex plugin');
      expect(output).not.toContain('- target_version:');
      expect(output).not.toContain('npx -y -p @taptap/maker');
    }
  });

  test('status summary guides PAT-only projects to refresh Tap auth', async () => {
    savePat({ token: 'maker-pat' });

    const output = await formatStatus({ targetDir: tempDir });

    expect(output).toContain('- tap_auth: missing');
    expect(output).toContain('- pat: found');
    expect(output).toContain('taptap-maker login');
  });

  test('status summary exposes ambiguous MCP roots before using the cwd fallback', async () => {
    const firstRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-status-root-'));
    const secondRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-status-root-'));
    const originalCwd = process.cwd();

    try {
      process.chdir(firstRoot);
      const output = await formatStatus({
        listClientRoots: async () => [
          { name: 'first', uri: pathToFileURL(firstRoot).toString() },
          { name: 'second', uri: pathToFileURL(secondRoot).toString() },
        ],
      });

      expect(output).toContain('MCP client roots');
      expect(output).toContain('- status: ambiguous');
      expect(output).toContain('Open a single Maker workspace');
      expect(output).not.toContain('请继续在当前绑定项目上执行状态、提交、构建等操作');
      expect(output).not.toContain('taptap-maker init');
      expect(output).not.toContain('maker_build_current_directory');
    } finally {
      process.chdir(originalCwd);
      fs.rmSync(firstRoot, { recursive: true, force: true });
      fs.rmSync(secondRoot, { recursive: true, force: true });
    }
  });

  test('status summary explains the final cwd fallback when the client has no roots', async () => {
    const output = await formatStatus({
      listClientRoots: async () => [],
      detail: true,
      skipRemoteSync: true,
    });

    expect(output).toContain('- status: no_roots');
    expect(output).toContain('process cwd only as the final fallback');
    expect(output).toContain('pass target_dir explicitly');
    expect(output).toContain('Do not rewrite user-level MCP config');
  });

  test('status summary gives a recovery action for a broken project configuration', async () => {
    fs.mkdirSync(path.join(tempDir, '.project'), { recursive: true });
    fs.writeFileSync(
      path.join(tempDir, '.project', 'project.json'),
      JSON.stringify({ app_id: 'app-1', developer_id: 'developer-1' }),
      'utf8'
    );
    fs.writeFileSync(path.join(tempDir, '.project', 'settings.json'), '{ bad json', 'utf8');

    const output = await formatStatus({ targetDir: tempDir });

    expect(output).toContain('- project_health: error');
    expect(output).toContain('恢复 .project/settings.json');
  });

  test('status summary gives a recovery action when the project Git directory is missing', async () => {
    const untrackedProject = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-status-no-git-'));
    saveProjectConfig(untrackedProject, {
      project_id: 'app-no-git',
      user_id: 'user-1',
    });

    try {
      const output = await formatStatus({ targetDir: untrackedProject });

      expect(output).toContain('- git: missing_git_repo');
      expect(output).toContain('taptap-maker init');
    } finally {
      fs.rmSync(untrackedProject, { recursive: true, force: true });
    }
  });

  test('status summary prioritizes Git installation when the Git executable is unavailable', async () => {
    const originalGitBin = process.env.TAPTAP_MAKER_GIT_BIN;
    process.env.TAPTAP_MAKER_GIT_BIN = path.join(tempDir, 'missing-git');

    try {
      const output = await formatStatus({ targetDir: tempDir });

      expect(output).toContain('Git 未安装');
      expect(output).toContain('git --version');
      expect(output).not.toContain('taptap-maker init` 重新初始化');
    } finally {
      if (originalGitBin === undefined) {
        delete process.env.TAPTAP_MAKER_GIT_BIN;
      } else {
        process.env.TAPTAP_MAKER_GIT_BIN = originalGitBin;
      }
    }
  });

  test('status summary prioritizes misplaced configuration over missing project json', async () => {
    fs.writeFileSync(
      path.join(tempDir, 'settings.json'),
      JSON.stringify({
        $schema: '../schemas/settings.schema.json',
        sources: {},
        build: {},
      }),
      'utf8'
    );

    const output = await formatStatus({ targetDir: tempDir });

    expect(output).toContain('- project_initialization: missing_project_json');
    expect(output).toContain('- project_health: misplaced_config');
    expect(output).toContain('修复 Maker 项目结构或配置问题后再构建');
    expect(output).not.toContain(
      '仅当用户明确要求构建、提交或远端 Web 预览时调用 `maker_build_current_directory`'
    );
  });

  test('remote sync status falls back when git inspection throws', async () => {
    const output = await formatMakerRemoteSyncStatusSafely(path.join(tempDir, 'missing-project'));

    expect(output).toContain('Maker remote sync');
    expect(output).toContain('- status: unavailable');
    expect(output).toContain('- failure_message:');
    expect(output).toContain('- next_action: 远端同步检查失败');
  });

  test('project initialization status guides first build when project json is missing', () => {
    const status = inspectMakerProjectInitialization(tempDir);
    const output = formatMakerProjectInitializationStatus(status);

    expect(status.status).toBe('missing_project_json');
    expect(status.projectJsonPath).toBe(path.join(tempDir, '.project', 'project.json'));
    expect(output).toContain('Maker project initialization');
    expect(output).toContain('- status: missing_project_json');
    expect(output).toContain('get_ad_config');
    expect(output).toContain('maker_build_current_directory');
    expect(output).toContain('.project/project.json');
    expect(output).toContain('用户明确要求');
    expect(output).toContain('不要自动重复构建');
    expect(output).not.toContain('生成 .project/project.json');
  });

  test('project initialization does not treat an empty .project directory as a deleted config', () => {
    fs.mkdirSync(path.join(tempDir, '.project'), { recursive: true });

    const status = inspectMakerProjectInitialization(tempDir);
    const output = formatMakerProjectInitializationStatus(status);

    expect(status.status).toBe('missing_project_json');
    expect(output).toContain('用户明确要求');
    expect(output).toContain('不要自动重复构建');
    expect(output).not.toContain('从 Git 或完整副本恢复');
  });

  test('project initialization does not treat a dangling .project symlink as uninitialized', () => {
    fs.symlinkSync(
      path.join(tempDir, 'missing-project-dir'),
      path.join(tempDir, '.project'),
      'junction'
    );

    const status = inspectMakerProjectInitialization(tempDir);
    const output = formatMakerProjectInitializationStatus(status);

    expect(status.status).toBe('missing_project_json');
    expect(output).toContain('.project 路径异常');
    expect(output).not.toContain('先调用 maker_build_current_directory 构建一次');
  });

  test('project initialization status guides test QR code when TapTap identity is missing', () => {
    fs.mkdirSync(path.join(tempDir, '.project'), { recursive: true });
    fs.writeFileSync(path.join(tempDir, '.project', 'project.json'), '{}\n', 'utf8');

    const status = inspectMakerProjectInitialization(tempDir);
    const output = formatMakerProjectInitializationStatus(status);

    expect(status.status).toBe('missing_taptap_identity');
    expect(status.missingFields).toEqual(['app_id', 'developer_id']);
    expect(output).toContain('Maker project initialization');
    expect(output).toContain('- status: missing_taptap_identity');
    expect(output).toContain('- missing_fields: app_id, developer_id');
    expect(output).toContain('get_ad_config');
    expect(output).toContain('generate_test_qrcode');
    expect(output).toContain('不要为这个恢复流程调用发布类工具');
  });

  test('project initialization does not treat unrelated nested identity-like fields as ready', () => {
    fs.mkdirSync(path.join(tempDir, '.project'), { recursive: true });
    fs.writeFileSync(
      path.join(tempDir, '.project', 'project.json'),
      JSON.stringify(
        {
          build_config: {
            app_id: 'not-taptap-app',
            developer_id: 'not-taptap-developer',
          },
        },
        null,
        2
      ),
      'utf8'
    );

    const status = inspectMakerProjectInitialization(tempDir);
    const output = formatMakerProjectInitializationStatus(status);

    expect(status.status).toBe('missing_taptap_identity');
    expect(status.missingFields).toEqual(['app_id', 'developer_id']);
    expect(output).toContain('generate_test_qrcode');
  });

  test('project initialization status stays quiet after project identity exists', () => {
    fs.mkdirSync(path.join(tempDir, '.project'), { recursive: true });
    fs.writeFileSync(
      path.join(tempDir, '.project', 'project.json'),
      JSON.stringify(
        {
          project_id: 'project-1',
          taptap_publish: {
            app_id: 'app-1',
            developer_id: 'developer-1',
          },
        },
        null,
        2
      ),
      'utf8'
    );

    const status = inspectMakerProjectInitialization(tempDir);
    const output = formatMakerProjectInitializationStatus(status);

    expect(status.status).toBe('ready');
    expect(output).toBe('');
  });

  test('AI dev kit status checks latest version for new AI conversations', async () => {
    fs.writeFileSync(path.join(tempDir, 'CLAUDE.md'), '# guide\n', 'utf8');
    fs.mkdirSync(path.join(tempDir, 'examples'), { recursive: true });
    fs.mkdirSync(path.join(tempDir, 'templates'), { recursive: true });
    fs.mkdirSync(path.join(tempDir, 'urhox-libs'), { recursive: true });
    fs.mkdirSync(path.join(tempDir, '.maker'), { recursive: true });
    fs.writeFileSync(
      path.join(tempDir, AI_DEV_KIT_VERSION_METADATA_FILE),
      JSON.stringify({
        env: 'production',
        version: '20260604-150856',
        source_url:
          'https://urhox-demo-platform.spark.xd.com/ai-dev-kit/pd/20260604-150856/ai-dev-kit.zip',
        installed_at: '2026-06-04T16:00:00.000Z',
      }),
      'utf8'
    );
    const originalFetch = global.fetch;
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      statusText: 'OK',
      json: async () => ({
        current: {
          version: '20260605-053736',
          md5: '6ced394e09fed25c2b946889e0171b36',
          size: 27048639,
          uploaded_at: '2026-06-05T05:37:52.000Z',
        },
        history: [],
      }),
    })) as jest.MockedFunction<typeof fetch>;

    try {
      const output = await formatAiDevKitStatus(tempDir);

      expect(global.fetch).toHaveBeenCalledWith(
        'https://maker.taptap.cn/mcp/v1/ai-dev-kit/versions',
        expect.objectContaining({
          headers: expect.objectContaining({ Accept: 'application/json' }),
        })
      );
      expect(output).toContain('- installed_version: 20260604-150856');
      expect(output).toContain('- latest_version: 20260605-053736');
      expect(output).toContain('- update_available: yes');
      expect(output).toContain('- next_step: 请运行 taptap-maker dev-kit update。');
    } finally {
      global.fetch = originalFetch;
    }
  });

  test('AI dev kit status can skip latest version check for frequent polling', async () => {
    fs.writeFileSync(path.join(tempDir, 'CLAUDE.md'), '# guide\n', 'utf8');
    fs.mkdirSync(path.join(tempDir, 'examples'), { recursive: true });
    fs.mkdirSync(path.join(tempDir, 'templates'), { recursive: true });
    fs.mkdirSync(path.join(tempDir, 'urhox-libs'), { recursive: true });
    const originalFetch = global.fetch;
    global.fetch = jest.fn() as jest.MockedFunction<typeof fetch>;

    try {
      const output = await formatAiDevKitStatus(tempDir, { skipVersionCheck: true });

      expect(global.fetch).not.toHaveBeenCalled();
      expect(output).toContain('- version_check: skipped');
      expect(output).not.toContain('- latest_version:');
    } finally {
      global.fetch = originalFetch;
    }
  });

  test('initialization guidance is removed from MCP tools', () => {
    const statusTool = tools.find((item) => item.name === 'maker_status_lite');

    expect(statusTool?.inputSchema.properties).toHaveProperty('target_dir');
    expect(statusTool?.description).toContain('starting or resuming Maker work');
    expect(statusTool?.description).toContain('Follow the returned next_action and next_step');
    expect(statusTool?.description).not.toContain('including Git, Python runtime readiness');
    expect(statusTool?.description).not.toContain('Standard init/clone/download flow');
    expect(statusTool?.description).not.toContain('If PAT is missing');
    expect(statusTool?.description).not.toContain('ask them to open');
    expect(statusTool?.description).not.toContain('让用户选择');
  });

  test('build tool schema keeps remote build controls synchronous', () => {
    const buildTool = tools.find((item) => item.name === 'maker_build_current_directory');

    expect(buildTool?.inputSchema).toMatchObject({ additionalProperties: false });
    expect(buildTool?.inputSchema.properties).toHaveProperty('message');
    expect(buildTool?.inputSchema.properties).toHaveProperty('files');
    expect(buildTool?.inputSchema.properties).toHaveProperty('confirm_remote_build_without_submit');
    expect(buildTool?.inputSchema.properties).not.toHaveProperty('env');
    expect(buildTool?.inputSchema.properties).not.toHaveProperty('server_url');
    expect(JSON.stringify(buildTool?.inputSchema)).not.toMatch(/\brnd\b|TAPTAP_MCP_ENV/iu);
    expect(buildTool?.inputSchema.properties).not.toHaveProperty('async_build');
    expect(buildTool?.inputSchema.properties).not.toHaveProperty(
      'remember_build_submit_preference'
    );
    expect(buildTool?.inputSchema.properties).not.toHaveProperty(
      'submit_local_changes_before_build'
    );
  });

  test('build tool schema exposes maker-tools multiplayer fields', () => {
    const buildTool = tools.find((item) => item.name === 'maker_build_current_directory');
    const properties = buildTool?.inputSchema.properties || {};
    const multiplayer = properties.multiplayer as {
      properties?: Record<string, { properties?: Record<string, unknown>; enum?: string[] }>;
    };
    const multiplayerProperties = multiplayer.properties || {};
    const matchInfo = multiplayerProperties.match_info;
    const persistentWorld = multiplayerProperties.persistent_world;

    expect(properties.entry_client.description).toContain('entry@client');
    expect(properties.entry_client.description).toContain('multiplayer.enabled=true');
    expect(properties.entry_server.description).toContain('entry@server');
    expect(properties.entry_server.description).toContain('multiplayer.enabled=true');
    expect(properties.multiplayer.description).toContain('forwarded only when explicitly provided');
    expect(properties.multiplayer.description).toContain('First multiplayer build');
    expect(multiplayerProperties).toHaveProperty('enabled');
    expect(multiplayerProperties).toHaveProperty('max_players');
    expect(multiplayerProperties).not.toHaveProperty('mode');
    expect(multiplayerProperties).toHaveProperty('background_match');
    expect(multiplayerProperties).toHaveProperty('match_info');
    expect(multiplayerProperties).toHaveProperty('persistent_world');
    expect(multiplayerProperties.max_players).toMatchObject({ minimum: 2, maximum: 100 });
    expect(matchInfo?.properties?.desc_name).toMatchObject({
      enum: ['free_match', 'free_match_with_ai'],
    });
    expect(matchInfo?.properties).toHaveProperty('player_number');
    expect(matchInfo?.properties).toHaveProperty('immediately_start');
    expect(matchInfo?.properties).toHaveProperty('match_timeout');
    expect(persistentWorld?.properties).toHaveProperty('enabled');
  });

  test('runtime log pull is not exposed as a public MCP tool', () => {
    const toolNames = tools.map((item) => item.name);

    expect(toolNames).not.toContain('maker_pull_runtime_logs');
  });

  test('public Maker tool schemas do not expose JWT fallback parameters', () => {
    const statusTool = tools.find((item) => item.name === 'maker_status_lite');
    const buildTool = tools.find((item) => item.name === 'maker_build_current_directory');

    expect(Object.keys(statusTool?.inputSchema.properties || {})).toEqual([
      'target_dir',
      'skip_remote_sync',
      'detail',
    ]);
    for (const tool of [statusTool, buildTool]) {
      expect(tool?.inputSchema.properties).not.toHaveProperty('jwt');
      expect(tool?.inputSchema.properties).not.toHaveProperty('force_pat');
      expect(tool?.description).not.toMatch(/JWT|jwt|legacy/i);
    }
  });

  test('syncs local changes and then runs remote build from subdirectory', async () => {
    fs.writeFileSync(path.join(tempDir, 'scripts', 'main.lua'), '-- changed\n', 'utf8');
    const submittedCwds: string[] = [];
    const remoteBuildTargetDirs: string[] = [];

    const result = await buildCurrentDirectory({
      targetDir: path.join(tempDir, 'scripts'),
      submitLocalChanges: async (options) => {
        submittedCwds.push(options.cwd);
        return {
          branch: 'main',
          committed: true,
          commitHash: 'abc1234',
          message: 'chore: update maker project',
          pushed: true,
          status: 'pushed',
        };
      },
      callRemoteBuild: async (targetDir) => {
        remoteBuildTargetDirs.push(targetDir);
        return {
          mode: 'remote_build',
          projectRoot: fs.realpathSync(tempDir),
          projectId: 'app-1',
          projectPath: 'app-1/workspace',
          serverUrl: 'https://maker.example.test/mcp',
          env: 'rnd',
          timeoutMs: 600000,
          buildArgs: { scriptsPath: 'scripts', entry: 'main.lua' },
          resultText: 'build ok',
        };
      },
    });

    expect(result.mode).toBe('remote_build');
    expect('submitResult' in result ? result.submitResult?.commitHash : undefined).toBe('abc1234');
    expect(submittedCwds.map(normalizePath)).toEqual([gitProjectRoot()].map(normalizePath));
    expect(remoteBuildTargetDirs.map(normalizePath)).toEqual([gitProjectRoot()].map(normalizePath));
  });

  test('syncs local changes and runs remote build without build preference state', async () => {
    fs.writeFileSync(path.join(tempDir, 'scripts', 'main.lua'), '-- changed\n', 'utf8');
    const remoteBuildTargetDirs: string[] = [];

    const result = await buildCurrentDirectory({
      targetDir: tempDir,
      submitLocalChanges: async () => ({
        branch: 'main',
        committed: true,
        commitHash: 'def5678',
        message: 'chore: update maker project',
        pushed: true,
        status: 'pushed',
      }),
      callRemoteBuild: async (targetDir) => {
        remoteBuildTargetDirs.push(targetDir);
        return {
          mode: 'remote_build',
          projectRoot: fs.realpathSync(tempDir),
          projectId: 'app-1',
          projectPath: 'app-1/workspace',
          serverUrl: 'https://maker.example.test/mcp',
          env: 'rnd',
          timeoutMs: 600000,
          buildArgs: { scriptsPath: 'scripts', entry: 'main.lua' },
          resultText: 'build ok',
        };
      },
    });

    expect(result.mode).toBe('remote_build');
    expect('submitResult' in result ? result.submitResult?.commitHash : undefined).toBe('def5678');
    expect(remoteBuildTargetDirs.map(normalizePath)).toEqual([gitProjectRoot()].map(normalizePath));
  });

  test('formats sync-before-build failure with actionable failure details', () => {
    const output = formatBuildResult(
      {
        mode: 'submit_failed_before_build',
        projectRoot: tempDir,
        projectId: 'app-1',
        submitResult: {
          branch: 'main',
          committed: true,
          commitHash: 'abc1234',
          message: 'chore: update maker project',
          pushed: false,
          status: 'failed_after_commit',
          failure: {
            stage: 'push',
            classification: 'remote_rejected',
            retryable: false,
            exitCode: 1,
            stdout: '',
            stderr: 'rejected',
            message: 'failed to push some refs',
            nextAction: '先询问用户是否 pull/rebase 当前 Maker 远端变更，再重试 push。',
          },
        },
      },
      {
        elapsedMs: 1000,
        elapsed: '1s',
        progressEvents: 1,
      }
    );

    expect(output).toContain('failure:');
    expect(output).toContain('- stage: push');
    expect(output).toContain('- classification: remote_rejected');
    expect(output).toContain('rejected');
    expect(output).toContain('pull/rebase');
    expect(output).toContain('push_recovery:');
    expect(output).toContain('- committed_but_unpushed: yes');
    expect(output).toContain('- retry_tool: maker_build_current_directory');
    expect(output).toContain('- do_not_use_generic_git_push: yes');
    expect(output).toContain('- failure_stage: code_submit');
    expect(output).toContain('- code_submit_status: failed');
    expect(output).toContain('- remote_build_status: not_started');
    expect(output).toContain('local_execution_check:');
    expect(output).toContain('- restriction_signal: not_detected');
    expect(output).toContain('- diagnostic_priority: remote_git_error_first');
    expect(output).toContain('- sandbox_check_condition: only_if_local_commands_are_also_blocked');
    expect(output).not.toContain('- next_action: Check the AI client sandbox/access setting.');
  });

  test('highlights the local execution check when a build failure contains a sandbox signal', () => {
    const output = formatBuildResult(
      {
        mode: 'submit_failed_before_build',
        projectRoot: tempDir,
        projectId: 'app-1',
        submitResult: {
          branch: 'main',
          committed: false,
          pushed: false,
          status: 'clean',
          failure: {
            stage: 'push',
            classification: 'local',
            retryable: false,
            exitCode: 1,
            stderr: 'PowerShell execution blocked by sandbox policy',
            message: 'PowerShell execution blocked by sandbox policy',
            nextAction: 'Check the local execution environment.',
          },
        },
      },
      emptyProgressSummary()
    );

    expect(output).toContain('local_execution_check:');
    expect(output).toContain('- restriction_signal: detected');
    expect(output).toContain('reports a sandbox or local access restriction');
    expect(output).toContain('enable Full Access mode');
    expect(output).not.toContain('sandbox_confirmed: yes');
  });

  test('does not treat a remote Git sandbox message as a local execution restriction', () => {
    const output = formatBuildResult(
      {
        mode: 'submit_failed_before_build',
        projectRoot: tempDir,
        projectId: 'app-1',
        submitResult: {
          branch: 'main',
          committed: true,
          pushed: false,
          status: 'failed_after_commit',
          failure: {
            stage: 'push',
            classification: 'remote_rejected',
            retryable: false,
            exitCode: 1,
            stderr: 'remote: repository sandbox service unavailable',
            message: 'remote: repository sandbox service unavailable',
            nextAction: 'Inspect the remote rejection.',
          },
        },
      },
      emptyProgressSummary()
    );

    expect(output).toContain('local_execution_check:');
    expect(output).toContain('- restriction_signal: not_detected');
    expect(output).not.toContain('- restriction_signal: detected');
  });

  test.each([
    {
      stage: 'remote_sync',
      message: 'remote: repository sandbox policy blocked update',
    },
    {
      stage: 'push',
      message: 'remote: PowerShell execution blocked by sandbox policy',
    },
  ])('does not treat remote Git output as local execution evidence: $stage', (failure) => {
    const output = formatBuildResult(
      {
        mode: 'submit_failed_before_build',
        projectRoot: tempDir,
        projectId: 'app-1',
        submitResult: {
          branch: 'main',
          committed: false,
          pushed: false,
          status: 'clean',
          failure: {
            ...failure,
            classification: 'unknown',
            retryable: false,
            exitCode: 1,
            stderr: failure.message,
            nextAction: 'Inspect the Git failure.',
          },
        },
      },
      emptyProgressSummary()
    );

    expect(output).toContain('- restriction_signal: not_detected');
    expect(output).toContain('- diagnostic_priority: remote_git_error_first');
    expect(output).not.toContain('- restriction_signal: detected');
    expect(output).not.toContain('- next_action: Check the AI client sandbox/access setting.');
  });

  test.each([
    { message: 'spawn git EACCES', stage: 'push', classification: 'git_missing' as const },
    {
      message: 'spawn PowerShell.exe EPERM',
      stage: 'status',
      classification: 'local' as const,
    },
  ])(
    'detects an explicit local process permission failure: $message',
    ({ message, stage, classification }) => {
      const output = formatBuildResult(
        {
          mode: 'submit_failed_before_build',
          projectRoot: tempDir,
          projectId: 'app-1',
          submitResult: {
            branch: 'main',
            committed: false,
            pushed: false,
            status: 'clean',
            failure: {
              stage,
              classification,
              retryable: false,
              exitCode: 1,
              stderr: message,
              message,
              nextAction: 'Inspect the local process failure.',
            },
          },
        },
        emptyProgressSummary()
      );

      expect(output).toContain('- restriction_signal: detected');
      expect(output).toContain('- next_action: For a trusted project, enable Full Access mode');
    }
  );

  test.each([
    {
      stage: 'fetch',
      classification: 'local' as const,
      message: 'fatal: cannot open .git/FETCH_HEAD: Permission denied',
    },
    {
      stage: 'push',
      classification: 'unknown' as const,
      message: 'unexpected local git wrapper failure',
    },
  ])('does not label a local or unknown Git failure as remote: $stage', (failure) => {
    const output = formatBuildResult(
      {
        mode: 'submit_failed_before_build',
        projectRoot: tempDir,
        projectId: 'app-1',
        submitResult: {
          branch: 'main',
          committed: false,
          pushed: false,
          status: 'clean',
          failure: {
            ...failure,
            retryable: false,
            exitCode: 1,
            stderr: failure.message,
            nextAction: 'Inspect the local Git failure.',
          },
        },
      },
      emptyProgressSummary()
    );

    expect(output).toContain('- restriction_signal: not_detected');
    expect(output).toContain('- next_action: Check the AI client sandbox/access setting.');
    expect(output).not.toContain('- diagnostic_priority: remote_git_error_first');
  });

  test('does not add sandbox guidance to an ambiguous Maker project context error', async () => {
    const otherMakerDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-build-other-root-'));
    saveProjectConfig(otherMakerDir, { project_id: 'app-2', user_id: 'user-2' });

    try {
      let thrown: unknown;
      try {
        await resolveMakerProjectContext({
          listClientRoots: async () => [
            { uri: pathToFileURL(tempDir).href, name: 'maker-a' },
            { uri: pathToFileURL(otherMakerDir).href, name: 'maker-b' },
          ],
        });
      } catch (error) {
        thrown = error;
      }

      const output = formatToolException('maker_build_current_directory', thrown);
      expect(output).toContain('Multiple Maker project roots');
      expect(output).not.toContain('local_execution_check:');
      expect(output).not.toContain('Full Access');
    } finally {
      fs.rmSync(otherMakerDir, { recursive: true, force: true });
    }
  });

  test('does not add sandbox guidance to a known Maker Git directory error', async () => {
    fs.rmSync(path.join(tempDir, '.maker-mcp'), { recursive: true, force: true });
    const nestedMakerDir = path.join(tempDir, 'nested-maker');
    fs.mkdirSync(nestedMakerDir, { recursive: true });
    saveProjectConfig(nestedMakerDir, { project_id: 'nested-app', user_id: 'user-1' });

    let thrown: unknown;
    try {
      await readMakerProjectLocalChanges(nestedMakerDir);
    } catch (error) {
      thrown = error;
    }

    const output = formatToolException('maker_build_current_directory', thrown);
    expect(output).toContain('independent Git repository');
    expect(output).not.toContain('local_execution_check:');
    expect(output).not.toContain('Full Access');
  });

  test.each([
    {
      message: 'Tap auth not found. Run `taptap-maker login` first.',
      missingContext: 'tap_auth',
      confirmRemoteBuildWithoutSubmit: false,
      codeSubmitStatus: 'succeeded',
    },
    {
      message:
        'Cannot resolve user_id. Re-run taptap-maker init with PAT so the project config can cache user_id.',
      missingContext: 'user_id',
      confirmRemoteBuildWithoutSubmit: true,
      codeSubmitStatus: 'skipped_by_user',
    },
  ])(
    'formats a known local build context error before remote dispatch: $codeSubmitStatus',
    async ({ message, missingContext, confirmRemoteBuildWithoutSubmit, codeSubmitStatus }) => {
      if (missingContext === 'user_id') {
        saveTapAuth({ kid: 'kid', token: 'token', mac_key: 'mac-key' });
        saveProjectConfig(tempDir, { project_id: 'app-1', user_id: undefined });
      }
      const result = await buildCurrentDirectory({
        targetDir: tempDir,
        confirmRemoteBuildWithoutSubmit,
        submitLocalChanges: async () => ({
          branch: 'main',
          committed: true,
          pushed: true,
          status: 'pushed',
        }),
      });
      const output = formatBuildResult(result, emptyProgressSummary());

      expect(result.mode).toBe('build_context_failed_before_remote');
      expect(output).toMatch(/local build context preparation failed/iu);
      expect(output).toContain('- failure_stage: local_build_context');
      expect(output).toContain(`- code_submit_status: ${codeSubmitStatus}`);
      expect(output).toContain('- remote_build_status: not_started');
      expect(output).toContain(message);
      expect(output).toContain('local_build_context_diagnosis:');
      expect(output).toContain('- root_cause: known_local_context');
      expect(output).toContain('- remote_request_status: not_started');
      expect(output).not.toContain('remote Maker build failed');
      expect(output).not.toContain('local_execution_check:');
      expect(output).not.toContain('Full Access');
    }
  );

  test('keeps sandbox guidance non-conclusive before a structured build result exists', () => {
    const output = formatToolException(
      'maker_build_current_directory',
      new Error('spawn powershell.exe EPERM: blocked by sandbox')
    );

    expect(output).toContain('local_execution_check:');
    expect(output).toContain('- restriction_signal: not_detected');
    expect(output).toContain('Windows PowerShell');
    expect(output).toContain('enable Full Access mode');
  });

  test.each([
    'remote build worker permission denied while reading an asset',
    'remote build sandbox rejected an asset path',
  ])('does not treat a remote build error as proof of a local sandbox signal: %s', (message) => {
    const output = formatBuildResult(
      {
        mode: 'build_failed_after_submit',
        projectRoot: tempDir,
        projectId: 'app-1',
        submitResult: {
          branch: 'main',
          committed: true,
          pushed: true,
          status: 'pushed',
        },
        buildFailure: {
          name: 'Error',
          message,
        },
      },
      emptyProgressSummary()
    );

    expect(output).toContain('local_execution_check:');
    expect(output).toContain('- restriction_signal: not_detected');
    expect(output).toContain('- diagnostic_priority: remote_build_error_first');
    expect(output).toContain('- sandbox_check_condition: only_if_local_commands_are_also_blocked');
    expect(output).toContain('Full Access mode');
    expect(output).not.toContain('- next_action: Check the AI client sandbox/access setting.');
  });

  test('formats successful remote build with Maker app preview URL', () => {
    const output = formatBuildResult(
      {
        mode: 'remote_build',
        projectRoot: tempDir,
        projectId: 'a161a4e5-a226-4133-908f-c28c228b7ea5',
        projectPath: 'a161a4e5-a226-4133-908f-c28c228b7ea5/workspace',
        serverUrl: 'https://maker.taptap.cn/mcp/v1',
        env: 'production',
        timeoutMs: 600000,
        buildArgs: { scriptsPath: 'scripts', entry: 'main.lua' },
        resultText: 'build ok',
        runtimeLogWatch: {
          started: true,
          command: 'node maker.js logs watch --reset --interval 5s',
          runtimeLog: path.join(tempDir, '.maker', 'logs', 'runtime', 'runtime.log'),
          pid: 12345,
        },
      },
      {
        elapsedMs: 1000,
        elapsed: '1s',
        progressEvents: 1,
      }
    );

    expect(output).toContain(
      '- maker_url: https://maker.taptap.cn/app/a161a4e5-a226-4133-908f-c28c228b7ea5?localDev=1'
    );
    expect(output).not.toContain('- server_url:');
    expect(output).not.toContain('- env:');
    expect(output).toContain('runtime_logs:');
    expect(output).toContain('- watch_started: yes');
    expect(output).toContain('- watch_pid: 12345');
    expect(output).toContain('taptap-maker logs watch');
    expect(output).toContain('--reset');
    expect(output).toContain('--interval 5s');
    expect(output).toContain(
      `- state_file: ${path.join(tempDir, '.maker', 'logs', 'runtime', 'state.json')}`
    );
    expect(output).toContain(
      '- next_action: 如需分析游戏运行结果或报错，请读取 runtime_logs.local_file；如需判断 watcher 是否正常，请读取 runtime_logs.state_file。'
    );
  });

  test('formats remote-only build without Maker page open guidance', () => {
    const output = formatBuildResult(
      {
        mode: 'remote_build',
        projectRoot: tempDir,
        projectId: 'app-1',
        projectPath: 'app-1/workspace',
        serverUrl: 'https://maker.taptap.cn/mcp/v1',
        env: 'production',
        timeoutMs: 600000,
        buildArgs: { scriptsPath: 'scripts', entry: 'main.lua' },
        resultText: 'build ok',
      },
      {
        elapsedMs: 1000,
        elapsed: '1s',
        progressEvents: 1,
      }
    );

    expect(output).toContain('- maker_url: https://maker.taptap.cn/app/app-1?localDev=1');
    expect(output).not.toContain('maker_page_open');
    expect(output).not.toContain('maker_page_url');
    expect(output).not.toContain('自动弹出');
  });

  test('maker app preview URL keeps custom web URL path and appends localDev', () => {
    process.env.TAPTAP_MAKER_WEB_URL = 'https://maker.example.test/tenant/dev';

    const output = formatBuildResult(
      {
        mode: 'remote_build',
        projectRoot: tempDir,
        projectId: 'app-1',
        projectPath: 'app-1/workspace',
        serverUrl: 'https://maker.example.test/tenant/dev/mcp/v1',
        env: 'rnd',
        timeoutMs: 600000,
        buildArgs: { scriptsPath: 'scripts', entry: 'main.lua' },
        resultText: 'build ok',
      },
      {
        elapsedMs: 1000,
        elapsed: '1s',
        progressEvents: 1,
      }
    );

    expect(output).toContain(
      '- maker_url: https://maker.example.test/tenant/dev/app/app-1?localDev=1'
    );
  });

  test('push failure output explains Maker retry path', () => {
    const output = formatBuildResult(
      {
        mode: 'submit_failed_before_build',
        projectRoot: tempDir,
        projectId: 'app-1',
        submitResult: {
          branch: 'main',
          committed: true,
          commitHash: 'abc1234',
          message: 'chore: update maker project',
          pushed: false,
          status: 'failed_after_commit',
          ahead: '## main...origin/main [ahead 1]',
          failure: {
            stage: 'push',
            classification: 'remote_transient',
            retryable: true,
            retryReason: 'remote_http_5xx',
            exitCode: 128,
            stdout: '',
            stderr: '504 Gateway Timeout',
            message: '504 Gateway Timeout',
            nextAction: '远端 Maker git 服务临时不可用。',
          },
        },
      },
      { elapsedMs: 1000, elapsed: '1s', progressEvents: 1 }
    );

    expect(output).toContain('push_recovery:');
    expect(output).toContain('- committed_but_unpushed: yes');
    expect(output).toContain('- retry_tool: maker_build_current_directory');
    expect(output).toContain('504 Gateway Timeout');
  });

  test('sync-before-build preserves pushed result when remote build fails', async () => {
    fs.writeFileSync(path.join(tempDir, 'scripts', 'main.lua'), '-- changed\n', 'utf8');

    const result = await buildCurrentDirectory({
      targetDir: tempDir,
      submitLocalChanges: async () => ({
        branch: 'main',
        committed: true,
        commitHash: 'def5678',
        message: 'chore: update maker project',
        pushed: true,
        status: 'pushed',
      }),
      callRemoteBuild: async () => {
        throw new Error('remote build failed');
      },
    });

    expect(result.mode).toBe('build_failed_after_submit');
    expect('submitResult' in result ? result.submitResult.commitHash : undefined).toBe('def5678');
    expect('buildFailure' in result ? result.buildFailure.message : undefined).toBe(
      'remote build failed'
    );
  });

  test('formats remote build server error diagnostic fields for client output', async () => {
    const output = formatBuildResult(
      {
        mode: 'build_failed_after_submit',
        projectRoot: tempDir,
        projectId: 'app-1',
        submitResult: {
          branch: 'main',
          committed: true,
          commitHash: 'def5678',
          message: 'chore: update maker project',
          pushed: true,
          status: 'pushed',
        },
        buildFailure: {
          name: 'McpError',
          message: 'MCP error -32603: Authorization: Bearer BUILD_SECRET_TOKEN',
          stack: 'Error: Cookie: session=BUILD_SECRET_COOKIE',
          code: -32603,
          data: {
            remote_result: {
              error: 'BUILD FAILED: lua syntax error',
              token: 'secret-token',
            },
          },
        },
      },
      {
        elapsedMs: 1000,
        elapsed: '1s',
        progressEvents: 1,
      }
    );

    expect(output).toContain('error_details:');
    expect(output).toContain('BUILD FAILED: lua syntax error');
    expect(output).toContain('"token": "<redacted>"');
    expect(output).not.toContain('secret-token');
    expect(output).not.toContain('BUILD_SECRET_TOKEN');
    expect(output).not.toContain('BUILD_SECRET_COOKIE');
    expect(output).toContain('- failure_stage: remote_build');
    expect(output).toContain('- code_submit_status: succeeded');
    expect(output).toContain('- remote_build_status: failed');
    expect(output).toContain('- root_cause: unconfirmed');
    expect(output).toContain(
      '- inspect_first: returned build_failure and any remote_result for code or resource diagnostics'
    );
    expect(output).toContain('- diagnostic_action_modified_local_project_files: no');
  });

  test('classifies an MCP -32001 build timeout without blaming the Maker server', () => {
    const output = formatBuildResult(
      {
        mode: 'build_failed_after_submit',
        projectRoot: tempDir,
        projectId: 'app-1',
        submitResult: {
          branch: 'main',
          committed: true,
          commitHash: 'timeout123',
          message: 'chore: wake maker build server',
          pushed: true,
          status: 'pushed',
        },
        buildFailure: {
          name: 'McpError',
          message: 'MCP error -32001: Request timed out',
          code: -32001,
        },
      },
      emptyProgressSummary()
    );

    expect(output).toContain('- failure_signal: mcp_request_timeout');
    expect(output).toContain('- root_cause: unconfirmed');
    expect(output).toContain('- maker_server_fault_confirmed: no');
    expect(output).toContain('mcp_timeout_local_diagnostics:');
    expect(output).toContain(`- project_root: ${tempDir}`);
    expect(output).toContain(`- node_version: ${process.version}`);
    expect(output).toContain(`- platform: ${process.platform}/${process.arch}`);
    expect(output).toContain('- active_client_config: not_checked');
    expect(output).toContain('- active_client_session: not_checked');
    expect(output).toContain(
      "Maker MCP cannot inspect the active AI client's command, args, workspace Roots, session, or request timeout"
    );
    expect(output).toContain(
      'Run Maker doctor for project_root through the active client launcher'
    );
    expect(output).toContain(
      'standalone CLI equivalent: `taptap-maker doctor --target-dir <PROJECT_DIR>`'
    );
    expect(output).toContain('Do not claim a Maker server outage without HTTP 5xx');
    expect(output).toContain('Do not retry the build blindly');
  });

  test('remote build refreshes Maker web preview after a build result is returned', async () => {
    const refreshedProjects: string[] = [];

    const result = await buildCurrentDirectory({
      targetDir: tempDir,
      submitLocalChanges: async () => ({
        branch: 'main',
        committed: true,
        commitHash: 'abc1234',
        message: 'chore: wake maker build server',
        pushed: true,
        status: 'pushed',
      }),
      callRemoteBuild: async () => ({
        mode: 'remote_build',
        projectRoot: tempDir,
        projectId: 'app-1',
        projectPath: 'app-1/workspace',
        serverUrl: 'https://fuping.agnt.xd.com/mcp/v1',
        env: 'rnd',
        timeoutMs: 600000,
        buildArgs: {},
        resultText: 'build ok',
      }),
      refreshPreview: async (buildResult) => {
        refreshedProjects.push(buildResult.projectId);
        return {
          ok: true,
          status: 200,
          url: 'https://fuping.agnt.xd.com/api/v1/apps/app-1/preview-refresh',
        };
      },
    });

    expect(refreshedProjects).toEqual(['app-1']);
    expect(result.mode).toBe('remote_build');
    expect('previewRefresh' in result ? result.previewRefresh?.ok : undefined).toBe(true);
  });

  test('default preview refresh uses PAT from the remote build environment', async () => {
    process.env.TAPTAP_MAKER_HOME = path.join(os.tmpdir(), `maker-home-${path.basename(tempDir)}`);
    process.env.TAPTAP_MCP_ENV = 'production';
    savePat({ token: 'prod-pat' });
    process.env.TAPTAP_MCP_ENV = 'rnd';
    savePat({ token: 'rnd-pat' });
    delete process.env.TAPTAP_MCP_ENV;
    const fetchMock = jest.fn(async () => new Response('ok', { status: 200 }));
    const originalFetch = global.fetch;
    global.fetch = fetchMock as unknown as typeof fetch;

    try {
      const result = await refreshMakerPreview({
        mode: 'remote_build',
        projectRoot: tempDir,
        projectId: 'app-1',
        projectPath: 'app-1/workspace',
        serverUrl: 'https://fuping.agnt.xd.com/mcp/v1',
        env: 'rnd',
        timeoutMs: 600000,
        buildArgs: {},
        resultText: 'build ok',
      });

      expect(result.ok).toBe(true);
      expect(fetchMock).toHaveBeenCalledWith(
        'https://fuping.agnt.xd.com/api/v1/apps/app-1/preview-refresh',
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: 'Bearer rnd-pat',
          }),
        })
      );
    } finally {
      global.fetch = originalFetch;
      fs.rmSync(process.env.TAPTAP_MAKER_HOME || '', { recursive: true, force: true });
    }
  });

  test('remote build starts local runtime log watcher after a successful build result', async () => {
    const startedProjects: string[] = [];

    const result = await buildCurrentDirectory({
      targetDir: tempDir,
      submitLocalChanges: async () => ({
        branch: 'main',
        committed: true,
        commitHash: 'abc1234',
        message: 'chore: wake maker build server',
        pushed: true,
        status: 'pushed',
      }),
      callRemoteBuild: async () => ({
        mode: 'remote_build',
        projectRoot: tempDir,
        projectId: 'app-1',
        projectPath: 'app-1/workspace',
        serverUrl: 'https://fuping.agnt.xd.com/mcp/v1',
        env: 'rnd',
        timeoutMs: 600000,
        buildArgs: {},
        resultText: 'build ok',
      }),
      refreshPreview: async () => ({
        ok: true,
        status: 200,
        url: 'https://fuping.agnt.xd.com/api/v1/apps/app-1/preview-refresh',
      }),
      startRuntimeLogWatch: async (buildResult) => {
        startedProjects.push(buildResult.projectId);
        return {
          started: true,
          command: 'node dist/maker.js logs watch --reset --interval 5s',
          runtimeLog: path.join(
            buildResult.projectRoot,
            '.maker',
            'logs',
            'runtime',
            'runtime.log'
          ),
          pid: 12345,
        };
      },
    });

    expect(startedProjects).toEqual(['app-1']);
    expect(result.mode).toBe('remote_build');
    expect('runtimeLogWatch' in result ? result.runtimeLogWatch?.started : undefined).toBe(true);
  });

  test('failed remote build text does not trigger preview refresh or runtime watcher', async () => {
    fs.writeFileSync(path.join(tempDir, 'scripts', 'main.lua'), '-- changed\n', 'utf8');
    const refreshedProjects: string[] = [];
    const startedProjects: string[] = [];

    const result = await buildCurrentDirectory({
      targetDir: tempDir,
      submitLocalChanges: async () => ({
        branch: 'main',
        committed: true,
        commitHash: 'abc1234',
        message: 'chore: update maker project',
        pushed: true,
        status: 'pushed',
      }),
      callRemoteBuild: async () => ({
        mode: 'remote_build',
        projectRoot: tempDir,
        projectId: 'app-1',
        projectPath: 'app-1/workspace',
        serverUrl: 'https://fuping.agnt.xd.com/mcp/v1',
        env: 'rnd',
        timeoutMs: 600000,
        buildArgs: {},
        resultText: 'BUILD FAILED: Tap auth not found in remote Lua output',
      }),
      refreshPreview: async (buildResult) => {
        refreshedProjects.push(buildResult.projectId);
        return { ok: true, status: 200, url: 'preview-refresh' };
      },
      startRuntimeLogWatch: async (buildResult) => {
        startedProjects.push(buildResult.projectId);
        return { started: true, command: 'watch', runtimeLog: 'runtime.log' };
      },
    });

    expect(result.mode).toBe('build_failed_after_submit');
    expect('buildFailure' in result ? result.buildFailure.message : '').toContain('BUILD FAILED');
    expect(formatBuildResult(result, emptyProgressSummary())).not.toContain(
      'local_build_context_diagnosis:'
    );
    expect(refreshedProjects).toEqual([]);
    expect(startedProjects).toEqual([]);
  });

  test('failed remote build text stays structured when no submit happened', async () => {
    const refreshedProjects: string[] = [];
    const startedProjects: string[] = [];

    const result = await buildCurrentDirectory({
      targetDir: tempDir,
      confirmRemoteBuildWithoutSubmit: true,
      callRemoteBuild: async () => ({
        mode: 'remote_build',
        projectRoot: tempDir,
        projectId: 'app-1',
        projectPath: 'app-1/workspace',
        serverUrl: 'https://fuping.agnt.xd.com/mcp/v1',
        env: 'rnd',
        timeoutMs: 600000,
        buildArgs: {},
        resultText: 'BUILD FAILED: Cannot resolve user_id in remote Lua output',
      }),
      refreshPreview: async (buildResult) => {
        refreshedProjects.push(buildResult.projectId);
        return { ok: true, status: 200, url: 'preview-refresh' };
      },
      startRuntimeLogWatch: async (buildResult) => {
        startedProjects.push(buildResult.projectId);
        return { started: true, command: 'watch', runtimeLog: 'runtime.log' };
      },
    });

    expect(result.mode).toBe('remote_build_failed');
    expect('buildFailure' in result ? result.buildFailure.message : '').toContain('BUILD FAILED');
    expect('buildResult' in result ? result.buildResult.projectId : undefined).toBe('app-1');
    expect(refreshedProjects).toEqual([]);
    expect(startedProjects).toEqual([]);

    const output = formatBuildResult(result, emptyProgressSummary());
    expect(output).toContain('- failure_stage: remote_build');
    expect(output).toContain('- code_submit_status: skipped_by_user');
    expect(output).toContain('- remote_build_status: failed');
    expect(output).toContain('- root_cause: unconfirmed');
    expect(output).not.toContain('local_build_context_diagnosis:');
    expect(output).toContain('- diagnostic_priority: remote_build_error_first');
    expect(output).toContain('- sandbox_check_condition: only_if_local_commands_are_also_blocked');
    expect(output).not.toContain('- next_action: Check the AI client sandbox/access setting.');
    expect(output).toContain('remote_result:');
    expect(output).toContain('BUILD FAILED: Cannot resolve user_id in remote Lua output');
  });

  test('runtime log watcher startup stops an existing watcher from pid file first', () => {
    const pidFile = path.join(tempDir, '.maker', 'logs', 'runtime', 'watcher.pid');
    fs.mkdirSync(path.dirname(pidFile), { recursive: true });
    fs.writeFileSync(
      pidFile,
      JSON.stringify({ pid: 12345, command: 'node maker.js logs watch --target-dir game' }),
      'utf8'
    );
    const killSpy = jest.spyOn(process, 'kill').mockImplementation(() => true);

    try {
      const result = stopExistingRuntimeLogWatcher(pidFile, {
        getProcessCommand: () => 'node maker.js logs watch --target-dir game',
        waitForExit: () => true,
      });

      expect(result).toEqual({ previousPid: 12345, previousStopped: true });
      expect(killSpy).toHaveBeenNthCalledWith(1, 12345, 0);
      expect(killSpy).toHaveBeenNthCalledWith(2, 12345, 'SIGTERM');
    } finally {
      killSpy.mockRestore();
    }
  });

  test('runtime log watcher startup does not kill a reused pid with a mismatched command', () => {
    const pidFile = path.join(tempDir, '.maker', 'logs', 'runtime', 'watcher.pid');
    fs.mkdirSync(path.dirname(pidFile), { recursive: true });
    fs.writeFileSync(
      pidFile,
      JSON.stringify({ pid: 12345, command: 'node maker.js logs watch --target-dir game' }),
      'utf8'
    );
    const killSpy = jest.spyOn(process, 'kill').mockImplementation(() => true);

    try {
      const result = stopExistingRuntimeLogWatcher(pidFile, {
        getProcessCommand: () => '/Applications/Editor.app/Contents/MacOS/editor',
      });

      expect(result.previousPid).toBe(12345);
      expect(result.previousStopped).toBe(false);
      expect(result.previousStopError).toContain('does not look like a Maker log watcher');
      expect(killSpy).toHaveBeenCalledTimes(1);
      expect(killSpy).toHaveBeenCalledWith(12345, 0);
    } finally {
      killSpy.mockRestore();
    }
  });

  test('runtime log watcher startup does not kill unrelated logs watch processes', () => {
    const pidFile = path.join(tempDir, '.maker', 'logs', 'runtime', 'watcher.pid');
    fs.mkdirSync(path.dirname(pidFile), { recursive: true });
    fs.writeFileSync(
      pidFile,
      JSON.stringify({ pid: 12345, command: 'node maker.js logs watch --target-dir game' }),
      'utf8'
    );
    const killSpy = jest.spyOn(process, 'kill').mockImplementation(() => true);

    try {
      const result = stopExistingRuntimeLogWatcher(pidFile, {
        getProcessCommand: () => 'tail -f /var/logs/game/watch',
      });

      expect(result.previousPid).toBe(12345);
      expect(result.previousStopped).toBe(false);
      expect(result.previousStopError).toContain('does not look like a Maker log watcher');
      expect(killSpy).toHaveBeenCalledTimes(1);
      expect(killSpy).toHaveBeenCalledWith(12345, 0);
    } finally {
      killSpy.mockRestore();
    }
  });

  test('runtime log watcher startup can verify ownership from pid file command when process command is unavailable', () => {
    const pidFile = path.join(tempDir, '.maker', 'logs', 'runtime', 'watcher.pid');
    fs.mkdirSync(path.dirname(pidFile), { recursive: true });
    fs.writeFileSync(
      pidFile,
      JSON.stringify({ pid: 12345, command: 'node maker.js logs watch --target-dir game' }),
      'utf8'
    );
    const killSpy = jest.spyOn(process, 'kill').mockImplementation(() => true);

    try {
      const result = stopExistingRuntimeLogWatcher(pidFile, {
        getProcessCommand: () => undefined,
        waitForExit: () => true,
      });

      expect(result).toEqual({ previousPid: 12345, previousStopped: true });
      expect(killSpy).toHaveBeenNthCalledWith(1, 12345, 0);
      expect(killSpy).toHaveBeenNthCalledWith(2, 12345, 'SIGTERM');
    } finally {
      killSpy.mockRestore();
    }
  });

  test('runtime log watcher startup refuses legacy pid files when process command is unavailable', () => {
    const pidFile = path.join(tempDir, '.maker', 'logs', 'runtime', 'watcher.pid');
    fs.mkdirSync(path.dirname(pidFile), { recursive: true });
    fs.writeFileSync(pidFile, '12345\n', 'utf8');
    const killSpy = jest.spyOn(process, 'kill').mockImplementation(() => true);

    try {
      const result = stopExistingRuntimeLogWatcher(pidFile, {
        getProcessCommand: () => undefined,
      });

      expect(result.previousPid).toBe(12345);
      expect(result.previousStopped).toBe(false);
      expect(result.previousStopError).toContain('could not be verified');
      expect(killSpy).toHaveBeenCalledTimes(1);
    } finally {
      killSpy.mockRestore();
    }
  });

  test('runtime log remote client reuses one MCP connection across polls', async () => {
    const connect = jest.fn(async () => undefined);
    const callTool = jest.fn(async () => ({
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            logs: [],
            nextStartTime: 1710000001,
            serverTime: 1710000001,
            hasMore: false,
          }),
        },
      ],
    }));
    const close = jest.fn(async () => undefined);
    const createClient = jest.fn(() => ({ connect, callTool, close }));
    const createTransport = jest.fn(() => ({}) as never);

    const runtimeLogClient = createRemoteRuntimeLogClient(
      {
        projectRoot: tempDir,
        serverUrl: 'https://maker.example.test/mcp',
        env: 'rnd',
        projectId: 'app-1',
        projectPath: 'app-1/workspace',
        userId: 'user-1',
        proxyConfigJson: '{}',
        command: 'node',
        args: ['proxy.js'],
        envVars: {},
      },
      60000,
      { createClient, createTransport }
    );

    try {
      await runtimeLogClient.call({ sinceSeconds: 0 });
      await runtimeLogClient.call({ startTime: 1710000001 });
    } finally {
      await runtimeLogClient.close();
    }

    expect(createClient).toHaveBeenCalledTimes(1);
    expect(createTransport).toHaveBeenCalledTimes(1);
    expect(connect).toHaveBeenCalledTimes(1);
    expect(callTool).toHaveBeenCalledTimes(2);
    expect(close).toHaveBeenCalledTimes(1);
  });

  test('runtime log remote client defaults to long mcp tool timeout', async () => {
    const connect = jest.fn(async () => undefined);
    const callTool = jest.fn(async () => ({
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            logs: [],
            nextStartTime: 1710000001,
            serverTime: 1710000001,
            hasMore: false,
          }),
        },
      ],
    }));
    const close = jest.fn(async () => undefined);
    const createClient = jest.fn(() => ({ connect, callTool, close }));
    const createTransport = jest.fn(() => ({}) as never);

    const runtimeLogClient = createRemoteRuntimeLogClient(
      {
        projectRoot: tempDir,
        serverUrl: 'https://maker.example.test/mcp',
        env: 'rnd',
        projectId: 'app-1',
        projectPath: 'app-1/workspace',
        userId: 'user-1',
        proxyConfigJson: '{}',
        command: 'node',
        args: ['proxy.js'],
        envVars: {},
      },
      undefined,
      { createClient, createTransport }
    );

    try {
      await runtimeLogClient.call({ sinceSeconds: 0 });
    } finally {
      await runtimeLogClient.close();
    }

    expect(callTool).toHaveBeenCalledWith(
      expect.any(Object),
      undefined,
      expect.objectContaining({ timeout: 60 * 60 * 1000 })
    );
  });

  function runGit(args: string[], cwd = tempDir): void {
    const result = spawnSync('git', args, {
      cwd,
      encoding: 'utf8',
    });
    if (result.status !== 0) {
      throw new Error(`git ${args.join(' ')} failed: ${result.stderr || result.stdout}`);
    }
  }

  function readGit(args: string[], cwd = tempDir): string {
    const result = spawnSync('git', args, {
      cwd,
      encoding: 'utf8',
    });
    if (result.status !== 0) {
      throw new Error(`git ${args.join(' ')} failed: ${result.stderr || result.stdout}`);
    }
    return result.stdout;
  }

  function prepareMakerRemote(preReceiveHook?: string): string {
    const branch = readGit(['branch', '--show-current']).trim() || 'main';
    const gitBase = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-test-git-base-'));
    const remoteDir = path.join(gitBase, 'app-1.git');
    const initRemote = spawnSync('git', ['init', '--bare', remoteDir], {
      encoding: 'utf8',
    });
    if (initRemote.status !== 0) {
      throw new Error(`git init --bare failed: ${initRemote.stderr || initRemote.stdout}`);
    }
    if (preReceiveHook) {
      const hookPath = path.join(remoteDir, 'hooks', 'pre-receive');
      fs.writeFileSync(hookPath, `${preReceiveHook}\n`, 'utf8');
      fs.chmodSync(hookPath, 0o755);
    }
    process.env.TAPTAP_MAKER_GIT_BASE = gitBase;
    process.env.PAT = 'tmpct_test_pat';
    runGit(['remote', 'add', 'origin', remoteDir]);
    runGit(['push', '-u', 'origin', branch]);
    const setHead = spawnSync(
      'git',
      ['--git-dir', remoteDir, 'symbolic-ref', 'HEAD', `refs/heads/${branch}`],
      {
        encoding: 'utf8',
      }
    );
    if (setHead.status !== 0) {
      throw new Error(`git symbolic-ref HEAD failed: ${setHead.stderr || setHead.stdout}`);
    }
    return branch;
  }

  function cloneRemoteWorktree(): string {
    const remoteUrl = readGit(['remote', 'get-url', 'origin']).trim();
    const worktree = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-test-remote-worktree-'));
    const clone = spawnSync('git', ['clone', remoteUrl, worktree], {
      encoding: 'utf8',
    });
    if (clone.status !== 0) {
      throw new Error(`git clone failed: ${clone.stderr || clone.stdout}`);
    }
    runGit(['config', 'user.email', 'maker-remote@example.test'], worktree);
    runGit(['config', 'user.name', 'maker-remote'], worktree);
    return worktree;
  }

  function writeRemoteScript(worktree: string): void {
    fs.mkdirSync(path.join(worktree, 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(worktree, 'scripts', 'remote.lua'), '-- remote\n', 'utf8');
  }

  function gitProjectRoot(): string {
    const result = spawnSync('git', ['rev-parse', '--show-toplevel'], {
      cwd: tempDir,
      encoding: 'utf8',
    });
    if (result.status !== 0) {
      throw new Error(`git rev-parse failed: ${result.stderr || result.stdout}`);
    }
    return result.stdout.trim();
  }

  function normalizePath(value: string): string {
    return fs.realpathSync.native(value);
  }

  function proxyTextResult(value: unknown): {
    content: Array<{ type: 'text'; text: string }>;
  } {
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(value, null, 2),
        },
      ],
    };
  }

  function fakeAssetFetch(body: string): typeof fetch {
    return (async () => new Response(body, { status: 200 })) as typeof fetch;
  }

  function dataUrl(mime: string, body: string): string {
    return `data:${mime};base64,${Buffer.from(body).toString('base64')}`;
  }

  function emptyProgressSummary(): {
    elapsedMs: number;
    elapsed: string;
    progressEvents: number;
  } {
    return {
      elapsedMs: 0,
      elapsed: '0s',
      progressEvents: 0,
    };
  }

  async function createZipBuffer(files: Record<string, string>): Promise<Buffer> {
    const archive = archiver('zip');
    const chunks: Buffer[] = [];
    archive.on('data', (chunk: Buffer) => chunks.push(chunk));
    for (const [name, content] of Object.entries(files)) {
      archive.append(content, { name });
    }
    await archive.finalize();
    return Buffer.concat(chunks);
  }
});
