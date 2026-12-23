/**
 * Maker CLI command behavior tests.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';
import { spawnSync } from 'node:child_process';
import { parse as parseYaml } from 'yaml';
import { requestTapAuthWithPat } from '../maker/auth/patTap';
import { loginWithCliAuthCode } from '../maker/auth/cliLogin';
import { setMakerEnvironmentOverride } from '../maker/config';
import { listMakerProjects } from '../maker/cli/projects';
import { cloneMakerProject } from '../maker/git/clone';
import {
  checkAiDevKitUpdate,
  inspectAiDevKit,
  installAiDevKit,
  installAiDevKitSkills,
} from '../maker/cli/devKit';
import { syncWorkBuddyProjectSkills } from '../maker/cli/workBuddyProjectSkills';
import { pullMakerUserSkills } from '../maker/cli/userSkills';
import { formatMakerPackageUpdateStatus, getMakerPackageUpdateStatus } from '../maker/versionCheck';
import { runMakerCli } from '../maker/cli/commands';
import { runQrcodeCli } from '../maker/cli/qrcode';
import {
  materializeMakerSelfLauncher,
  resolveMakerMcpLauncher,
  verifyMakerMcpLauncher,
} from '../maker/cli/mcpLauncher';
import { MAKER_PROJECT_POLICY_ROUTING_INDEX } from '../maker/capabilityRouting';
import { loadProjectConfig, saveProjectConfig } from '../maker/storage';

function mockReadyPython(spawnSyncMock: jest.MockedFunction<typeof spawnSync>): void {
  spawnSyncMock.mockImplementation((command, args) => {
    if (command === 'python3' && Array.isArray(args) && args.includes('-c')) {
      return {
        status: 0,
        stdout: JSON.stringify({
          executable: '/opt/maker-python/bin/python3',
          version: '3.12.11',
        }),
        stderr: '',
      } as ReturnType<typeof spawnSync>;
    }
    if (
      command === '/opt/maker-python/bin/python3' &&
      Array.isArray(args) &&
      args.join(' ') === '-m pip --version'
    ) {
      return {
        status: 0,
        stdout: 'pip 25.1 from /opt/maker-python/lib/python3.12/site-packages/pip\n',
        stderr: '',
      } as ReturnType<typeof spawnSync>;
    }
    return { status: 0, stdout: 'help output', stderr: '' } as ReturnType<typeof spawnSync>;
  });
}

jest.mock('../maker/cli/qrcode', () => ({ runQrcodeCli: jest.fn() }));

jest.mock('node:child_process', () => ({
  ...jest.requireActual('node:child_process'),
  spawnSync: jest.fn(() => ({ status: 0, stdout: 'help output', stderr: '' })),
}));

jest.mock('../maker/cli/mcpLauncher', () => {
  const actual = jest.requireActual('../maker/cli/mcpLauncher');
  return {
    ...actual,
    materializeMakerSelfLauncher: jest.fn((options) => {
      const stableBundle = path.join(
        options.makerHome,
        'mcp-runtime',
        options.version,
        'dist',
        'maker.js'
      );
      return {
        kind: 'self_runtime',
        command: options.execPath || process.execPath,
        args: [stableBundle],
        commandAndArgs: [options.execPath || process.execPath, stableBundle],
      };
    }),
    verifyMakerMcpLauncher: jest.fn(async (launcher) => ({
      ok: true,
      stage: 'tools_list',
      launcherKind: launcher.kind,
      command: launcher.commandAndArgs.join(' '),
      toolNames: ['maker_status_lite'],
    })),
  };
});

jest.mock('../maker/auth/patTap', () => ({
  requestTapAuthWithPat: jest.fn(async () => ({
    kid: 'kid-1234567890',
    token: 'tap-token',
    mac_key: 'mac-key',
  })),
}));

jest.mock('../maker/auth/cliLogin', () => ({
  loginWithCliAuthCode: jest.fn(async () => ({
    token: 'browser-maker-pat',
    expires_at: '2026-06-05T00:00:00.000Z',
    code: '7cqFPS6OyS7z8D8NXWAjhJvEBNtq9pZi',
    auth_url: 'https://maker.taptap.cn/pat-tokens?code=7cqFPS6OyS7z8D8NXWAjhJvEBNtq9pZi',
  })),
}));

jest.mock('../maker/cli/projects', () => ({
  createMakerProject: jest.fn(async () => ({
    id: 'created-app',
    name: 'Created App',
    user_id: 'created-user',
    gameType: 'sce',
    stage: 'plan',
  })),
  listMakerProjects: jest.fn(async () => [
    {
      id: 'app-1',
      name: 'App One',
      user_id: 'user-1',
    },
  ]),
}));

jest.mock('../maker/git/clone', () => ({
  cloneMakerProject: jest.fn(async (options) => ({
    targetDir: options.targetDir,
    appId: options.appId,
  })),
}));
jest.mock('../maker/cli/devKit', () => ({
  DEV_KIT_GITIGNORE_STAGING_FILE: '.gitignore.dev-kit-before-clone',
  finalizeStagedDevKitGitignore: jest.fn(),
  checkAiDevKitUpdate: jest.fn(async () => ({
    targetDir: '',
    updateAvailable: false,
  })),
  inspectAiDevKit: jest.fn(() => ({
    targetDir: '',
    requiredEntries: [],
    presentEntries: [],
    missingEntries: [],
    ready: true,
  })),
  installAiDevKit: jest.fn(),
  installAiDevKitSkills: jest.fn(),
  listPresentDevKitManagedEntries: jest.fn(() => []),
  writeDevKitStagedGitignore: jest.fn(),
}));

jest.mock('../maker/cli/workBuddyProjectSkills', () => ({
  syncWorkBuddyProjectSkills: jest.fn(() => ({
    status: 'installed',
    sourceDir: '/project/.installer/skills',
    targetDir: '/project/.workbuddy/skills',
    installedSkills: ['taptap-maker-materials'],
    skippedSkills: [],
  })),
}));

jest.mock('../maker/cli/userSkills', () => ({
  pullMakerUserSkills: jest.fn(async (options) => ({
    targetDir: path.resolve(options.targetDir),
    sourceDir: path.join(path.resolve(options.targetDir), '.installer', 'skills'),
    environment: options.environment || 'production',
    installedSkills: ['materials'],
    preservedSkills: ['local-only'],
  })),
}));

jest.mock('../maker/versionCheck', () => ({
  formatMakerPackageUpdateStatus: jest.fn(() =>
    [
      'Maker MCP package update',
      '',
      '- status: current',
      '- current_version: 0.0.8',
      '- next_action: Continue normal work; no package upgrade is required.',
      '- restart_required: no',
    ].join('\n')
  ),
  getMakerPackageUpdateStatus: jest.fn(async () => ({
    status: 'current',
    current_version: '0.0.8',
    next_action: 'Continue normal work; no package upgrade is required.',
    restart_required: false,
  })),
}));

jest.mock('../maker/system/git', () => {
  const actual = jest.requireActual('../maker/system/git');
  return {
    ...actual,
    checkGitEnvironment: jest.fn(() => ({
      platform: process.platform,
      command: 'git',
      installed: true,
      version: 'git version test',
      verifyCommand: 'git --version',
      installGuide: [],
    })),
    ensureGitAvailable: jest.fn(() => ({
      platform: process.platform,
      command: 'git',
      installed: true,
      version: 'git version test',
      verifyCommand: 'git --version',
      installGuide: [],
    })),
  };
});

describe('Maker CLI commands', () => {
  test('parses QR build consent as a boolean without consuming the following positional', async () => {
    await runMakerCli([
      'qrcode',
      '--confirmed-build',
      'unused',
      '--target-dir',
      '/project/a',
      '--confirmed-title=--拼豆',
      '--confirmed-category',
      'puzzle',
      '--confirmed-screen-orientation',
      'portrait',
      '--json',
    ]);
    expect(runQrcodeCli).toHaveBeenCalledWith({
      confirmed_build: true,
      target_dir: '/project/a',
      confirmed_title: '--拼豆',
      confirmed_category: 'puzzle',
      confirmed_screen_orientation: 'portrait',
      json: true,
    });
  });
  let tempDir: string;
  const originalHome = process.env.HOME;
  const originalMakerHome = process.env.TAPTAP_MAKER_HOME;
  const originalEnv = process.env.TAPTAP_MCP_ENV;
  const originalPythonBin = process.env.TAPTAP_MAKER_PYTHON_BIN;
  const originalNpmCache = process.env.npm_config_cache;
  const originalDshHome = process.env.DSH_HOME;
  const originalMakerDistribution = process.env.TAPTAP_MAKER_DISTRIBUTION;
  const originalStdinIsTty = Object.getOwnPropertyDescriptor(process.stdin, 'isTTY');
  let homedirSpy: jest.SpyInstance;
  let stdoutSpy: jest.SpyInstance;
  let stderrSpy: jest.SpyInstance;
  const spawnSyncMock = jest.mocked(spawnSync);
  const materializeMakerSelfLauncherMock = jest.mocked(materializeMakerSelfLauncher);
  const verifyMakerMcpLauncherMock = jest.mocked(verifyMakerMcpLauncher);
  const cliLoginMock = jest.mocked(loginWithCliAuthCode);
  const expectedNpxLaunch = resolveMakerMcpLauncher({ packageName: '@taptap/maker' });

  function expectedSelfLaunch() {
    const stableBundle = path.join(
      process.env.TAPTAP_MAKER_HOME!,
      'mcp-runtime',
      'dev',
      'dist',
      'maker.js'
    );
    return {
      kind: 'self_runtime' as const,
      command: process.execPath,
      args: [stableBundle],
      commandAndArgs: [process.execPath, stableBundle],
    };
  }

  function insertedDshPlugins(
    patches: Array<Record<string, unknown>>
  ): Array<Record<string, unknown>> {
    return patches.flatMap((patch) =>
      Array.isArray(patch.insert) ? (patch.insert as Array<Record<string, unknown>>) : []
    );
  }

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-cli-commands-'));
    process.env.HOME = tempDir;
    process.env.TAPTAP_MAKER_HOME = path.join(tempDir, 'maker-home');
    delete process.env.TAPTAP_MCP_ENV;
    delete process.env.TAPTAP_MAKER_PYTHON_BIN;
    delete process.env.npm_config_cache;
    delete process.env.DSH_HOME;
    delete process.env.TAPTAP_MAKER_DISTRIBUTION;
    setMakerEnvironmentOverride(undefined);
    homedirSpy = jest.spyOn(os, 'homedir').mockReturnValue(tempDir);
    stdoutSpy = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
    stderrSpy = jest.spyOn(process.stderr, 'write').mockImplementation(() => true);
    jest.clearAllMocks();
    mockReadyPython(spawnSyncMock);
    verifyMakerMcpLauncherMock.mockImplementation(async (launcher) => ({
      ok: true,
      stage: 'tools_list',
      launcherKind: launcher.kind,
      command: launcher.commandAndArgs.join(' '),
      toolNames: ['maker_status_lite'],
    }));
    process.exitCode = undefined;
  });

  afterEach(() => {
    homedirSpy.mockRestore();
    stdoutSpy.mockRestore();
    stderrSpy.mockRestore();
    if (originalHome === undefined) {
      delete process.env.HOME;
    } else {
      process.env.HOME = originalHome;
    }
    if (originalMakerHome === undefined) {
      delete process.env.TAPTAP_MAKER_HOME;
    } else {
      process.env.TAPTAP_MAKER_HOME = originalMakerHome;
    }
    if (originalEnv === undefined) {
      delete process.env.TAPTAP_MCP_ENV;
    } else {
      process.env.TAPTAP_MCP_ENV = originalEnv;
    }
    if (originalPythonBin === undefined) {
      delete process.env.TAPTAP_MAKER_PYTHON_BIN;
    } else {
      process.env.TAPTAP_MAKER_PYTHON_BIN = originalPythonBin;
    }
    if (originalNpmCache === undefined) {
      delete process.env.npm_config_cache;
    } else {
      process.env.npm_config_cache = originalNpmCache;
    }
    if (originalDshHome === undefined) {
      delete process.env.DSH_HOME;
    } else {
      process.env.DSH_HOME = originalDshHome;
    }
    if (originalMakerDistribution === undefined) {
      delete process.env.TAPTAP_MAKER_DISTRIBUTION;
    } else {
      process.env.TAPTAP_MAKER_DISTRIBUTION = originalMakerDistribution;
    }
    setMakerEnvironmentOverride(undefined);
    if (originalStdinIsTty) {
      Object.defineProperty(process.stdin, 'isTTY', originalStdinIsTty);
    } else {
      delete (process.stdin as NodeJS.ReadStream & { isTTY?: boolean }).isTTY;
    }
    process.exitCode = undefined;
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  test('plugin inspect reports the legacy Codex Maker MCP registration without changing it', async () => {
    const configPath = path.join(tempDir, '.codex', 'config.toml');
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    const original = [
      '[mcp_servers.taptap-maker]',
      'command = "node"',
      'args = ["/tmp/maker.js"]',
      '',
    ].join('\n');
    fs.writeFileSync(configPath, original, 'utf8');

    await runMakerCli(['plugin', 'inspect', '--client', 'codex', '--json']);

    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toEqual({
      client: 'codex',
      status: 'active',
      config_path: configPath,
      registration_count: 1,
      enabled: true,
    });
    expect(fs.readFileSync(configPath, 'utf8')).toBe(original);
  });

  test('plugin migrate requires confirmation and is idempotent after disabling Codex MCP', async () => {
    const configPath = path.join(tempDir, '.codex', 'config.toml');
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(
      configPath,
      ['[mcp_servers.taptap-maker]', 'command = "node"', 'args = ["/tmp/maker.js"]', ''].join('\n'),
      'utf8'
    );

    await expect(runMakerCli(['plugin', 'migrate', '--client', 'codex', '--json'])).rejects.toThrow(
      'requires explicit confirmation'
    );

    await runMakerCli(['plugin', 'migrate', '--client', 'codex', '--confirm', '--json']);
    const first = JSON.parse(String(stdoutSpy.mock.calls.at(-1)?.[0]));
    expect(first).toEqual(
      expect.objectContaining({ client: 'codex', action: 'disabled', changed: true })
    );
    expect(fs.readFileSync(configPath, 'utf8')).toContain('enabled = false');

    await runMakerCli(['plugin', 'migrate', '--client', 'codex', '--confirm', '--json']);
    expect(JSON.parse(String(stdoutSpy.mock.calls.at(-1)?.[0]))).toEqual(
      expect.objectContaining({ action: 'already_migrated', changed: false })
    );
  });

  test('plugin restore re-enables only the plugin-owned legacy Codex MCP registration', async () => {
    const configPath = path.join(tempDir, '.codex', 'config.toml');
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(
      configPath,
      ['[mcp_servers.taptap-maker]', 'command = "node"', 'args = ["/tmp/maker.js"]', ''].join('\n'),
      'utf8'
    );
    await runMakerCli(['plugin', 'migrate', '--client', 'codex', '--confirm', '--json']);

    await runMakerCli(['plugin', 'restore', '--client', 'codex', '--confirm', '--json']);

    expect(JSON.parse(String(stdoutSpy.mock.calls.at(-1)?.[0]))).toEqual(
      expect.objectContaining({ client: 'codex', action: 'restored', changed: true })
    );
    expect(fs.readFileSync(configPath, 'utf8')).not.toContain('enabled = false');
  });

  test('plugin lifecycle commands route WorkBuddy inspection, migration, and restoration', async () => {
    const configPath = path.join(tempDir, '.workbuddy', '.mcp.json');
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(
      configPath,
      `${JSON.stringify(
        {
          mcpServers: {
            'connector-proxy': { type: 'http', url: 'http://127.0.0.1:1/mcp' },
            'taptap-maker': { command: 'npx', args: ['-y', '@taptap/maker'] },
          },
        },
        null,
        2
      )}\n`,
      'utf8'
    );

    await runMakerCli(['plugin', 'inspect', '--client', 'workbuddy', '--json']);
    expect(JSON.parse(String(stdoutSpy.mock.calls.at(-1)?.[0]))).toMatchObject({
      client: 'workbuddy',
      status: 'active',
      config_path: configPath,
    });

    await runMakerCli(['plugin', 'migrate', '--client', 'workbuddy', '--confirm', '--json']);
    expect(JSON.parse(String(stdoutSpy.mock.calls.at(-1)?.[0]))).toMatchObject({
      client: 'workbuddy',
      action: 'disabled',
      changed: true,
    });
    expect(
      JSON.parse(fs.readFileSync(configPath, 'utf8')).mcpServers['taptap-maker'].disabled
    ).toBe(true);

    await runMakerCli(['plugin', 'restore', '--client', 'workbuddy', '--confirm', '--json']);
    expect(JSON.parse(String(stdoutSpy.mock.calls.at(-1)?.[0]))).toMatchObject({
      client: 'workbuddy',
      action: 'restored',
      changed: true,
    });
    expect(
      JSON.parse(fs.readFileSync(configPath, 'utf8')).mcpServers['taptap-maker']
    ).not.toHaveProperty('disabled');
  });

  test('codex mcp install replaces existing server table and env subtable', async () => {
    const configPath = path.join(tempDir, '.codex', 'config.toml');
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(
      configPath,
      [
        'model = "gpt-5"',
        '',
        '[mcp_servers."taptap-maker"]',
        'command = "old-npx"',
        '',
        '[mcp_servers."taptap-maker".env]',
        'TAPTAP_MCP_ENV = "production"',
        '',
        '[mcp_servers."other"]',
        'command = "other"',
        '',
        '[mcp_servers."other".env]',
        'KEEP = "yes"',
        '',
      ].join('\n'),
      'utf8'
    );

    await runMakerCli(['mcp', 'install', '--ide', 'codex', '--env', 'rnd']);

    const text = fs.readFileSync(configPath, 'utf8');
    expect(text.match(/\[mcp_servers\."taptap-maker"\]/g)).toHaveLength(1);
    expect(text.match(/\[mcp_servers\."taptap-maker"\.env\]/g)).toHaveLength(1);
    expect(text).toContain(
      `args = [${expectedSelfLaunch()
        .args.map((arg) => `"${arg}"`)
        .join(', ')}]`
    );
    expect(text).toContain('TAPTAP_MCP_ENV = "rnd"');
    expect(text).toContain('TAPTAP_MCP_CLIENT_IDE = "codex"');
    expect(text).toContain('[mcp_servers."other".env]');
    expect(text).toContain('KEEP = "yes"');
  });

  test('top-level install aliases mcp install', async () => {
    const configPath = path.join(tempDir, '.codex', 'config.toml');

    await runMakerCli(['install', '--ide', 'codex', '--env', 'rnd']);

    const text = fs.readFileSync(configPath, 'utf8');
    expect(text.match(/\[mcp_servers\."taptap-maker"\]/g)).toHaveLength(1);
    expect(text).toContain(`command = "${expectedSelfLaunch().command}"`);
    expect(text).toContain(
      `args = [${expectedSelfLaunch()
        .args.map((arg) => `"${arg}"`)
        .join(', ')}]`
    );
    expect(text).toContain('TAPTAP_MCP_ENV = "rnd"');
  });

  test('mcp install defaults to a stable self runtime outside the npx cache', async () => {
    const configPath = path.join(tempDir, '.cursor', 'mcp.json');

    await runMakerCli(['mcp', 'install', '--ide', 'cursor', '--json']);

    const expected = expectedSelfLaunch();
    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    expect(materializeMakerSelfLauncherMock).toHaveBeenCalledWith(
      expect.objectContaining({
        version: 'dev',
        makerHome: process.env.TAPTAP_MAKER_HOME,
      })
    );
    expect(verifyMakerMcpLauncherMock).toHaveBeenCalledWith(expected, expect.any(Object));
    expect(config.mcpServers['taptap-maker']).toEqual({
      command: expected.command,
      args: expected.args,
      env: { TAPTAP_MCP_CLIENT_IDE: 'cursor' },
    });
    expect(config.mcpServers['taptap-maker'].args.join(' ')).not.toContain('_npx');
  });

  test('explicit npx launcher preserves a writable npm cache in verification and client config', async () => {
    const configPath = path.join(tempDir, '.cursor', 'mcp.json');
    const npmCacheDir = path.join(tempDir, 'dsh-npm-cache');
    process.env.npm_config_cache = npmCacheDir;

    await runMakerCli(['mcp', 'install', '--ide', 'cursor', '--launcher', 'npx', '--json']);

    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    expect(verifyMakerMcpLauncherMock).toHaveBeenCalledWith(expectedNpxLaunch, {
      env: { npm_config_cache: npmCacheDir },
    });
    expect(config.mcpServers['taptap-maker']).toEqual({
      command: expectedNpxLaunch.command,
      args: expectedNpxLaunch.args,
      env: {
        npm_config_cache: npmCacheDir,
        TAPTAP_MCP_CLIENT_IDE: 'cursor',
      },
    });
  });

  test('json mcp install writes a Windows spawn-compatible package command', async () => {
    const configPath = path.join(tempDir, '.cursor', 'mcp.json');

    await runMakerCli(['mcp', 'install', '--ide', 'cursor', '--env', 'rnd']);

    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    expect(config.mcpServers['taptap-maker']).toEqual({
      command: expectedSelfLaunch().command,
      args: expectedSelfLaunch().args,
      env: {
        TAPTAP_MCP_ENV: 'rnd',
        TAPTAP_MCP_CLIENT_IDE: 'cursor',
      },
    });
    if (process.platform === 'win32') {
      expect(config.mcpServers['taptap-maker'].command).not.toBe('npx.cmd');
    }
  });

  test('mcp install does not modify config or backup when MCP handshake fails', async () => {
    const configPath = path.join(tempDir, '.cursor', 'mcp.json');
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    const original = '{ "mcpServers": { "existing": { "command": "keep" } } }\n';
    fs.writeFileSync(configPath, original, 'utf8');
    verifyMakerMcpLauncherMock.mockResolvedValueOnce({
      ok: false,
      stage: 'initialize',
      launcherKind: expectedSelfLaunch().kind,
      command: expectedSelfLaunch().commandAndArgs.join(' '),
      toolNames: [],
      error: 'MCP error -32000: Connection closed',
      failureType: 'protocol_error',
    });

    await runMakerCli(['mcp', 'install', '--ide', 'cursor', '--json']);

    expect(fs.readFileSync(configPath, 'utf8')).toBe(original);
    expect(fs.existsSync(`${configPath}.taptap-maker.bak.latest`)).toBe(false);
    expect(process.exitCode).toBe(1);
    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toEqual(
      expect.objectContaining({
        ok: false,
        failure_type: 'protocol_error',
      })
    );
  });

  test('npx install cache failures guide self launcher without suggesting chown', async () => {
    verifyMakerMcpLauncherMock.mockResolvedValueOnce({
      ok: false,
      stage: 'initialize',
      launcherKind: expectedNpxLaunch.kind,
      command: expectedNpxLaunch.commandAndArgs.join(' '),
      toolNames: [],
      stderr: 'npm ERR! code EPERM\nYour cache folder contains root-owned files',
      error: 'MCP error -32000: Connection closed',
      failureType: 'npm_environment_error',
    });

    await runMakerCli(['mcp', 'install', '--ide', 'cursor', '--launcher', 'npx']);

    const output = stdoutSpy.mock.calls.join('');
    expect(output).toContain('npm cache is not writable in the current environment');
    expect(output).toContain('mcp install --launcher self');
    expect(output).not.toContain('sudo chown');
    expect(process.exitCode).toBe(1);
  });

  test('json npx install cache failures include structured self-launcher recovery', async () => {
    verifyMakerMcpLauncherMock.mockResolvedValueOnce({
      ok: false,
      stage: 'initialize',
      launcherKind: expectedNpxLaunch.kind,
      command: expectedNpxLaunch.commandAndArgs.join(' '),
      toolNames: [],
      stderr: 'npm error code EPERM',
      error: 'MCP error -32000: Connection closed',
      failureType: 'npm_environment_error',
    });

    await runMakerCli(['mcp', 'install', '--ide', 'cursor', '--launcher', 'npx', '--json']);

    const payload = JSON.parse(String(stdoutSpy.mock.calls[0][0]));
    expect(payload.explanation).toContain('npm cache is not writable');
    expect(payload.next_steps).toContain(
      'Run `taptap-maker mcp install --launcher self` to auto-detect clients and avoid npm.'
    );
    expect(process.exitCode).toBe(1);
  });

  test('json mcp install accepts existing UTF-8 BOM config files', async () => {
    const configPath = path.join(tempDir, '.cursor', 'mcp.json');
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(configPath, '\uFEFF{ "mcpServers": { "other": { "command": "node" } } }\n');

    await runMakerCli(['mcp', 'install', '--ide', 'cursor', '--env', 'rnd', '--json']);

    const payloads = JSON.parse(String(stdoutSpy.mock.calls[0][0]));
    expect(payloads[0]).toEqual(expect.objectContaining({ ide: 'cursor', ok: true }));
    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    expect(config.mcpServers.other).toEqual({ command: 'node' });
    expect(config.mcpServers['taptap-maker']).toEqual({
      command: expectedSelfLaunch().command,
      args: expectedSelfLaunch().args,
      env: { TAPTAP_MCP_ENV: 'rnd', TAPTAP_MCP_CLIENT_IDE: 'cursor' },
    });
  });

  test('json mcp install never persists a project cwd in user-level config', async () => {
    const configPath = path.join(tempDir, '.cursor', 'mcp.json');
    const projectDir = path.join(tempDir, 'maker-project');
    fs.mkdirSync(projectDir, { recursive: true });
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(
      configPath,
      JSON.stringify({
        mcpServers: {
          'taptap-maker': {
            command: 'old',
            cwd: path.join(tempDir, 'stale-project'),
          },
          other: { command: 'keep' },
        },
      })
    );

    await runMakerCli([
      'mcp',
      'install',
      '--ide',
      'cursor',
      '--env',
      'rnd',
      '--target-dir',
      projectDir,
    ]);

    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    expect(config.mcpServers['taptap-maker']).toEqual({
      command: expectedSelfLaunch().command,
      args: expectedSelfLaunch().args,
      env: {
        TAPTAP_MCP_ENV: 'rnd',
        TAPTAP_MCP_CLIENT_IDE: 'cursor',
      },
    });
    expect(config.mcpServers.other).toEqual({ command: 'keep' });
    expect(verifyMakerMcpLauncherMock).toHaveBeenCalledWith(
      expectedSelfLaunch(),
      expect.not.objectContaining({ cwd: projectDir })
    );
  });

  test('mcp install does not promote a project-local environment into user-level config', async () => {
    const configPath = path.join(tempDir, '.cursor', 'mcp.json');
    const projectDir = path.join(tempDir, 'maker-project');
    fs.mkdirSync(path.join(projectDir, '.maker'), { recursive: true });
    fs.writeFileSync(
      path.join(projectDir, '.maker', 'taptap-maker.local.json'),
      JSON.stringify({ env: 'rnd' }),
      'utf8'
    );

    await runMakerCli(['mcp', 'install', '--ide', 'cursor', '--target-dir', projectDir]);

    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    expect(config.mcpServers['taptap-maker'].env).toEqual({
      TAPTAP_MCP_CLIENT_IDE: 'cursor',
    });
  });

  test('codex mcp install removes a stale project cwd from user-level config', async () => {
    const configPath = path.join(tempDir, '.codex', 'config.toml');
    const projectDir = path.join(tempDir, 'maker-project');
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.mkdirSync(projectDir, { recursive: true });
    fs.writeFileSync(
      configPath,
      [
        '[mcp_servers."taptap-maker"]',
        'command = "old"',
        `cwd = "${path.join(tempDir, 'stale-project')}"`,
        '',
      ].join('\n'),
      'utf8'
    );

    await runMakerCli(['mcp', 'install', '--ide', 'codex', '--target-dir', projectDir]);

    const text = fs.readFileSync(configPath, 'utf8');
    expect(text).toContain('[mcp_servers."taptap-maker"]');
    expect(text).not.toMatch(/^cwd\s*=/m);
  });

  test('mcp install does not create backups when config is unchanged', async () => {
    const configPath = path.join(tempDir, '.cursor', 'mcp.json');

    await runMakerCli(['mcp', 'install', '--ide', 'cursor', '--env', 'rnd']);
    await runMakerCli(['mcp', 'install', '--ide', 'cursor', '--env', 'rnd']);

    expect(fs.existsSync(`${configPath}.taptap-maker.bak.latest`)).toBe(false);
    expect(
      fs.readdirSync(path.dirname(configPath)).filter((entry) => entry.startsWith('mcp.json.bak.'))
    ).toEqual([]);
  });

  test('json mcp install preserves semantically unchanged config formatting and field order', async () => {
    const configPath = path.join(tempDir, '.cursor', 'mcp.json');
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    const original = JSON.stringify({
      mcpServers: {
        'taptap-maker': {
          env: {
            TAPTAP_MCP_CLIENT_IDE: 'cursor',
            TAPTAP_MCP_ENV: 'rnd',
          },
          args: expectedSelfLaunch().args,
          command: expectedSelfLaunch().command,
        },
        other: { command: 'keep' },
      },
    });
    fs.writeFileSync(configPath, original, 'utf8');

    await runMakerCli(['mcp', 'install', '--ide', 'cursor', '--env', 'rnd', '--json']);

    expect(fs.readFileSync(configPath, 'utf8')).toBe(original);
    expect(fs.existsSync(`${configPath}.taptap-maker.bak.latest`)).toBe(false);
    const payloads = JSON.parse(String(stdoutSpy.mock.calls[0][0]));
    expect(payloads[0]).toEqual(expect.objectContaining({ changed: false }));
  });

  test('mcp install creates only the TapTap Maker latest backup when config changes', async () => {
    const configPath = path.join(tempDir, '.cursor', 'mcp.json');
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    const legacyBackupPath = `${configPath}.bak.20260101000000`;
    const previousConfig = `${JSON.stringify(
      {
        mcpServers: {
          'taptap-maker': {
            command: 'old',
            args: ['old'],
          },
        },
      },
      null,
      2
    )}\n`;
    fs.writeFileSync(configPath, previousConfig, 'utf8');
    fs.writeFileSync(legacyBackupPath, 'legacy backup owned by an unknown tool\n', 'utf8');

    await runMakerCli(['mcp', 'install', '--ide', 'cursor', '--env', 'rnd']);

    const latestBackupPath = `${configPath}.taptap-maker.bak.latest`;
    expect(fs.readFileSync(latestBackupPath, 'utf8')).toBe(previousConfig);
    expect(fs.readFileSync(legacyBackupPath, 'utf8')).toBe(
      'legacy backup owned by an unknown tool\n'
    );
    expect(
      fs.readdirSync(path.dirname(configPath)).filter((entry) => /^mcp\.json\.bak\.\d+/.test(entry))
    ).toEqual(['mcp.json.bak.20260101000000']);
  });

  test('default mcp install updates detected editor configs only', async () => {
    const traePath =
      process.platform === 'win32'
        ? path.join(tempDir, 'AppData', 'Roaming', 'TRAE SOLO', 'User', 'mcp.json')
        : path.join(tempDir, 'Library', 'Application Support', 'TRAE SOLO CN', 'User', 'mcp.json');
    const openCodePath = path.join(tempDir, '.config', 'opencode', 'opencode.jsonc');
    const workBuddyPath = path.join(tempDir, '.workbuddy', 'mcp.json');
    fs.mkdirSync(path.dirname(traePath), { recursive: true });
    fs.mkdirSync(path.dirname(openCodePath), { recursive: true });
    fs.mkdirSync(path.dirname(workBuddyPath), { recursive: true });
    fs.writeFileSync(traePath, '{ "mcpServers": {} }\n', 'utf8');
    fs.writeFileSync(
      openCodePath,
      '{ "$schema": "https://opencode.ai/config.json", "mcp": {} }\n',
      'utf8'
    );
    fs.writeFileSync(workBuddyPath, '{ "mcpServers": {} }\n', 'utf8');

    await runMakerCli(['mcp', 'install', '--env', 'rnd', '--json']);

    const payloads = JSON.parse(String(stdoutSpy.mock.calls[0][0]));
    expect(payloads.map((entry: { ide: string }) => entry.ide)).toEqual(
      expect.arrayContaining(['codex', 'cursor', 'claude', 'trae', 'opencode', 'workbuddy'])
    );
    expect(JSON.parse(fs.readFileSync(traePath, 'utf8')).mcpServers['taptap-maker']).toEqual({
      command: expectedSelfLaunch().command,
      args: expectedSelfLaunch().args,
      env: { TAPTAP_MCP_ENV: 'rnd', TAPTAP_MCP_CLIENT_IDE: 'trae' },
    });
    expect(JSON.parse(fs.readFileSync(openCodePath, 'utf8')).mcp['taptap-maker']).toEqual({
      type: 'local',
      command: expectedSelfLaunch().commandAndArgs,
      environment: { TAPTAP_MCP_ENV: 'rnd', TAPTAP_MCP_CLIENT_IDE: 'opencode' },
      enabled: true,
    });
    expect(JSON.parse(fs.readFileSync(workBuddyPath, 'utf8')).mcpServers['taptap-maker']).toEqual({
      command: expectedSelfLaunch().command,
      args: expectedSelfLaunch().args,
      env: { TAPTAP_MCP_ENV: 'rnd', TAPTAP_MCP_CLIENT_IDE: 'workbuddy' },
      disabled: false,
    });
    expect(fs.existsSync(path.join(tempDir, 'maker-home', 'mcp.json'))).toBe(false);
  });

  test('workbuddy mcp install writes client ide environment marker in production', async () => {
    const workBuddyPath = path.join(tempDir, '.workbuddy', 'mcp.json');
    fs.mkdirSync(path.dirname(workBuddyPath), { recursive: true });
    fs.writeFileSync(workBuddyPath, '{ "mcpServers": {} }\n', 'utf8');

    await runMakerCli(['mcp', 'install', '--ide', 'workbuddy']);

    expect(JSON.parse(fs.readFileSync(workBuddyPath, 'utf8')).mcpServers['taptap-maker']).toEqual({
      command: expectedSelfLaunch().command,
      args: expectedSelfLaunch().args,
      env: { TAPTAP_MCP_CLIENT_IDE: 'workbuddy' },
      disabled: false,
    });
  });

  test('dsh mcp install writes the user patch with a stable launcher and long tool timeout', async () => {
    const dshHome = path.join(tempDir, 'custom-dsh-home');
    const configPath = path.join(dshHome, 'cordis.patch.yml');
    process.env.DSH_HOME = dshHome;

    await runMakerCli(['mcp', 'install', '--ide', 'dsh', '--env', 'rnd', '--json']);

    const plugins = parseYaml(fs.readFileSync(configPath, 'utf8')) as Array<
      Record<string, unknown>
    >;
    expect(plugins).toEqual([
      {
        insert: [
          {
            id: 'mcp-taptap-maker',
            name: '@deepseek-ai/dsh-mcp-client',
            config: {
              serverName: 'taptap-maker',
              transport: 'stdio',
              command: expectedSelfLaunch().command,
              args: expectedSelfLaunch().args,
              env: {
                TAPTAP_MCP_ENV: 'rnd',
                TAPTAP_MCP_CLIENT_IDE: 'dsh',
              },
              toolCallTimeoutMs: 3_600_000,
              failOnStartupError: true,
            },
          },
        ],
      },
    ]);
    expect(JSON.stringify(plugins)).not.toContain('cwd');
  });

  test('dsh mcp install preserves unrelated plugins and is idempotent', async () => {
    const dshHome = path.join(tempDir, '.dsh');
    const configPath = path.join(dshHome, 'cordis.patch.yml');
    process.env.DSH_HOME = dshHome;
    fs.mkdirSync(dshHome, { recursive: true });
    fs.writeFileSync(
      configPath,
      [
        '# keep this user plugin',
        '- insert:',
        '    - id: other-plugin',
        '      name: example-plugin',
        '      config:',
        '        keep: true',
        '',
      ].join('\n'),
      'utf8'
    );

    await runMakerCli(['mcp', 'install', '--ide', 'dsh', '--json']);
    const first = fs.readFileSync(configPath, 'utf8');
    await runMakerCli(['mcp', 'install', '--ide', 'dsh', '--json']);

    const plugins = parseYaml(fs.readFileSync(configPath, 'utf8')) as Array<
      Record<string, unknown>
    >;
    expect(insertedDshPlugins(plugins)[0]).toEqual({
      id: 'other-plugin',
      name: 'example-plugin',
      config: { keep: true },
    });
    expect(plugins).toHaveLength(2);
    expect(insertedDshPlugins(plugins)).toHaveLength(2);
    expect(first).toContain('# keep this user plugin');
    expect(fs.readFileSync(configPath, 'utf8')).toBe(first);
    expect(fs.existsSync(`${configPath}.taptap-maker.bak.latest`)).toBe(true);
  });

  test('dsh mcp install migrates a manual Maker plugin instead of creating a duplicate namespace', async () => {
    const dshHome = path.join(tempDir, '.dsh');
    const configPath = path.join(dshHome, 'cordis.patch.yml');
    process.env.DSH_HOME = dshHome;
    fs.mkdirSync(dshHome, { recursive: true });
    fs.writeFileSync(
      configPath,
      [
        '- id: old-maker-registration',
        "  name: '@deepseek-ai/dsh-mcp-client'",
        '  config:',
        '    serverName: taptap-maker',
        '    transport: stdio',
        '    command: npx',
        "    args: ['-y', '-p', '@taptap/maker', 'taptap-maker']",
        '    cwd: /tmp/stale-project',
        '',
      ].join('\n'),
      'utf8'
    );

    await runMakerCli(['mcp', 'install', '--ide', 'dsh', '--json']);

    const plugins = parseYaml(fs.readFileSync(configPath, 'utf8')) as Array<
      Record<string, unknown>
    >;
    expect(plugins).toHaveLength(1);
    expect(insertedDshPlugins(plugins)[0]).toMatchObject({
      id: 'mcp-taptap-maker',
      name: '@deepseek-ai/dsh-mcp-client',
      config: { serverName: 'taptap-maker', command: expectedSelfLaunch().command },
    });
    expect(JSON.stringify(plugins)).not.toContain('stale-project');
  });

  test('dsh mcp install updates an existing profile registration without adding a global duplicate', async () => {
    const dshHome = path.join(tempDir, '.dsh');
    const profilePath = path.join(dshHome, 'profiles', 'web', 'cordis.patch.yml');
    const homePath = path.join(dshHome, 'cordis.patch.yml');
    process.env.DSH_HOME = dshHome;
    fs.mkdirSync(path.dirname(profilePath), { recursive: true });
    fs.writeFileSync(
      profilePath,
      [
        '- insert:',
        '    - id: old-maker-registration',
        "      name: '@deepseek-ai/dsh-mcp-client'",
        '      config:',
        '        serverName: taptap-maker',
        '        transport: stdio',
        '        command: npx',
        '',
      ].join('\n'),
      'utf8'
    );

    await runMakerCli(['mcp', 'install', '--ide', 'dsh', '--json']);

    const patches = parseYaml(fs.readFileSync(profilePath, 'utf8')) as Array<
      Record<string, unknown>
    >;
    expect(insertedDshPlugins(patches)).toEqual([
      expect.objectContaining({
        id: 'mcp-taptap-maker',
        name: '@deepseek-ai/dsh-mcp-client',
        config: expect.objectContaining({
          serverName: 'taptap-maker',
          command: expectedSelfLaunch().command,
        }),
      }),
    ]);
    expect(fs.existsSync(homePath)).toBe(false);
  });

  test('dsh mcp install refuses ambiguous Maker plugin entries without changing the file', async () => {
    const dshHome = path.join(tempDir, '.dsh');
    const configPath = path.join(dshHome, 'cordis.patch.yml');
    process.env.DSH_HOME = dshHome;
    fs.mkdirSync(dshHome, { recursive: true });
    const original = [
      '- id: mcp-taptap-maker',
      "  name: '@deepseek-ai/dsh-mcp-client'",
      '  config: { serverName: taptap-maker }',
      '- id: duplicate-maker',
      "  name: '@deepseek-ai/dsh-mcp-client'",
      '  config: { serverName: taptap-maker }',
      '',
    ].join('\n');
    fs.writeFileSync(configPath, original, 'utf8');

    await runMakerCli(['mcp', 'install', '--ide', 'dsh', '--json']);

    const payloads = JSON.parse(String(stdoutSpy.mock.calls[0][0]));
    expect(payloads[0]).toMatchObject({ ide: 'dsh', ok: false });
    expect(payloads[0].message).toContain('contains multiple Maker MCP plugin entries');
    expect(fs.readFileSync(configPath, 'utf8')).toBe(original);
    expect(fs.existsSync(`${configPath}.taptap-maker.bak.latest`)).toBe(false);
    expect(process.exitCode).toBe(1);
  });

  test('default mcp install includes DSH only when its home already exists', async () => {
    const dshHome = path.join(tempDir, '.dsh');
    process.env.DSH_HOME = dshHome;
    fs.mkdirSync(dshHome, { recursive: true });

    await runMakerCli(['mcp', 'install', '--json']);

    const payloads = JSON.parse(String(stdoutSpy.mock.calls[0][0]));
    expect(payloads.map((entry: { ide: string }) => entry.ide)).toContain('dsh');
    expect(fs.existsSync(path.join(dshHome, 'cordis.patch.yml'))).toBe(true);
  });

  test('trae mcp install updates both solo and non-solo configs when both exist', async () => {
    const traePaths =
      process.platform === 'win32'
        ? [
            path.join(tempDir, 'AppData', 'Roaming', 'TRAE SOLO', 'User', 'mcp.json'),
            path.join(tempDir, 'AppData', 'Roaming', 'Trae', 'User', 'mcp.json'),
          ]
        : [
            path.join(
              tempDir,
              'Library',
              'Application Support',
              'TRAE SOLO CN',
              'User',
              'mcp.json'
            ),
            path.join(tempDir, 'Library', 'Application Support', 'Trae', 'User', 'mcp.json'),
          ];
    for (const configPath of traePaths) {
      fs.mkdirSync(path.dirname(configPath), { recursive: true });
      fs.writeFileSync(configPath, '{ "mcpServers": {} }\n', 'utf8');
    }

    await runMakerCli(['mcp', 'install', '--ide', 'trae', '--env', 'rnd', '--json']);

    const payloads = JSON.parse(String(stdoutSpy.mock.calls[0][0]));
    expect(payloads.filter((entry: { ide: string }) => entry.ide === 'trae')).toHaveLength(2);
    for (const configPath of traePaths) {
      const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      expect(config.mcpServers['taptap-maker'].env.TAPTAP_MCP_ENV).toBe('rnd');
    }
  });

  test('trae mcp install continues when one matched config is invalid', async () => {
    const soloConfigPath =
      process.platform === 'win32'
        ? path.join(tempDir, 'AppData', 'Roaming', 'TRAE SOLO', 'User', 'mcp.json')
        : path.join(tempDir, 'Library', 'Application Support', 'TRAE SOLO CN', 'User', 'mcp.json');
    const invalidConfigPath =
      process.platform === 'win32'
        ? path.join(tempDir, 'AppData', 'Roaming', 'Trae', 'User', 'mcp.json')
        : path.join(tempDir, 'Library', 'Application Support', 'Trae CN', 'User', 'mcp.json');
    fs.mkdirSync(path.dirname(soloConfigPath), { recursive: true });
    fs.mkdirSync(path.dirname(invalidConfigPath), { recursive: true });
    fs.writeFileSync(invalidConfigPath, '{ "mcpServers": { "broken": true, }\n', 'utf8');

    await runMakerCli(['mcp', 'install', '--ide', 'trae', '--env', 'rnd', '--json']);

    const payloads = JSON.parse(String(stdoutSpy.mock.calls[0][0]));
    expect(payloads).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ide: 'trae',
          ok: true,
          path: soloConfigPath,
        }),
        expect.objectContaining({
          ide: 'trae',
          ok: false,
          path: invalidConfigPath,
          message: expect.stringContaining('Invalid JSON'),
        }),
      ])
    );
    expect(JSON.parse(fs.readFileSync(soloConfigPath, 'utf8')).mcpServers['taptap-maker']).toEqual({
      command: expectedSelfLaunch().command,
      args: expectedSelfLaunch().args,
      env: { TAPTAP_MCP_ENV: 'rnd', TAPTAP_MCP_CLIENT_IDE: 'trae' },
    });
    expect(fs.readFileSync(invalidConfigPath, 'utf8')).toBe(
      '{ "mcpServers": { "broken": true, }\n'
    );
  });

  test('default mcp install does not create unverified non-solo Trae config from user directory only', async () => {
    const traeCnConfigPath =
      process.platform === 'win32'
        ? path.join(tempDir, 'AppData', 'Roaming', 'Trae CN', 'User', 'mcp.json')
        : path.join(tempDir, 'Library', 'Application Support', 'Trae CN', 'User', 'mcp.json');
    fs.mkdirSync(path.dirname(traeCnConfigPath), { recursive: true });

    await runMakerCli(['mcp', 'install', '--env', 'rnd', '--json']);

    const payloads = JSON.parse(String(stdoutSpy.mock.calls[0][0]));
    expect(payloads.map((entry: { ide: string }) => entry.ide)).not.toContain('trae');
    expect(fs.existsSync(traeCnConfigPath)).toBe(false);
  });

  test('explicit trae mcp install creates solo config when the user directory exists', async () => {
    const traeCnConfigPath =
      process.platform === 'win32'
        ? path.join(tempDir, 'AppData', 'Roaming', 'TRAE SOLO', 'User', 'mcp.json')
        : path.join(tempDir, 'Library', 'Application Support', 'TRAE SOLO CN', 'User', 'mcp.json');
    fs.mkdirSync(path.dirname(traeCnConfigPath), { recursive: true });

    await runMakerCli(['mcp', 'install', '--ide', 'trae', '--env', 'rnd', '--json']);

    const payloads = JSON.parse(String(stdoutSpy.mock.calls[0][0]));
    expect(payloads).toEqual([
      expect.objectContaining({
        ide: 'trae',
        ok: true,
        path: traeCnConfigPath,
      }),
    ]);
    expect(
      JSON.parse(fs.readFileSync(traeCnConfigPath, 'utf8')).mcpServers['taptap-maker']
    ).toEqual({
      command: expectedSelfLaunch().command,
      args: expectedSelfLaunch().args,
      env: { TAPTAP_MCP_ENV: 'rnd', TAPTAP_MCP_CLIENT_IDE: 'trae' },
    });
  });

  test('explicit trae mcp install updates existing unverified non-solo config', async () => {
    const traeConfigPath =
      process.platform === 'win32'
        ? path.join(tempDir, 'AppData', 'Roaming', 'Trae', 'User', 'mcp.json')
        : path.join(tempDir, 'Library', 'Application Support', 'Trae CN', 'User', 'mcp.json');
    fs.mkdirSync(path.dirname(traeConfigPath), { recursive: true });
    fs.writeFileSync(traeConfigPath, '{ "mcpServers": {} }\n', 'utf8');

    await runMakerCli(['mcp', 'install', '--ide', 'trae', '--env', 'rnd', '--json']);

    const payloads = JSON.parse(String(stdoutSpy.mock.calls[0][0]));
    expect(payloads).toEqual([
      expect.objectContaining({
        ide: 'trae',
        ok: true,
        path: traeConfigPath,
      }),
    ]);
    expect(JSON.parse(fs.readFileSync(traeConfigPath, 'utf8')).mcpServers['taptap-maker']).toEqual({
      command: expectedSelfLaunch().command,
      args: expectedSelfLaunch().args,
      env: { TAPTAP_MCP_ENV: 'rnd', TAPTAP_MCP_CLIENT_IDE: 'trae' },
    });
  });

  test('opencode mcp install uses the official mcp schema with client environment fields', async () => {
    const configPath = path.join(tempDir, '.config', 'opencode', 'opencode.jsonc');
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(
      configPath,
      [
        '{',
        '  "$schema": "https://opencode.ai/config.json",',
        '  // Existing user setting must survive JSONC parsing.',
        '  "autoupdate": false,',
        '  "mcpServers": {',
        '    "taptap-maker": { "command": "old", "args": [] }',
        '  },',
        '  "mcp": {',
        '    "other": { "type": "local", "command": ["node", "other.js"] },',
        '  },',
        '}',
      ].join('\n'),
      'utf8'
    );

    await runMakerCli(['mcp', 'install', '--ide', 'opencode', '--env', 'rnd']);

    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    expect(config.autoupdate).toBe(false);
    expect(config.mcp.other).toEqual({ type: 'local', command: ['node', 'other.js'] });
    expect(config.mcp['taptap-maker']).toEqual({
      type: 'local',
      command: expectedSelfLaunch().commandAndArgs,
      environment: { TAPTAP_MCP_ENV: 'rnd', TAPTAP_MCP_CLIENT_IDE: 'opencode' },
      enabled: true,
    });
    expect(config.mcp['taptap-maker']).not.toHaveProperty('env');
    expect(config.mcpServers?.['taptap-maker']).toBeUndefined();
  });

  test('opencode mcp install reports that JSONC is rewritten as standard JSON', async () => {
    const configPath = path.join(tempDir, '.config', 'opencode', 'opencode.jsonc');
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(
      configPath,
      ['{', '  // user note', '  "mcp": {', '  },', '}'].join('\n'),
      'utf8'
    );

    await runMakerCli(['mcp', 'install', '--ide', 'opencode', '--json']);

    const payloads = JSON.parse(String(stdoutSpy.mock.calls[0][0]));
    expect(payloads[0].message).toContain('standard JSON');
  });

  test('opencode mcp install does not report JSON rewrite for standard JSON files', async () => {
    const configPath = path.join(tempDir, '.config', 'opencode', 'opencode.jsonc');
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(configPath, '{ "mcp": {} }\n', 'utf8');

    await runMakerCli(['mcp', 'install', '--ide', 'opencode', '--json']);

    const payloads = JSON.parse(String(stdoutSpy.mock.calls[0][0]));
    expect(payloads[0]).toEqual(expect.objectContaining({ ide: 'opencode', ok: true }));
    expect(payloads[0].message).not.toContain('standard JSON');
  });

  test('opencode mcp install preserves semantically unchanged JSONC without rewriting comments', async () => {
    const configPath = path.join(tempDir, '.config', 'opencode', 'opencode.jsonc');
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    const original = [
      '{',
      '  "$schema": "https://opencode.ai/config.json",',
      '  // Keep this user comment.',
      '  "mcp": {',
      '    "taptap-maker": {',
      '      "enabled": true,',
      '      "environment": { "TAPTAP_MCP_CLIENT_IDE": "opencode" },',
      `      "command": ${JSON.stringify(expectedSelfLaunch().commandAndArgs)},`,
      '      "type": "local",',
      '    },',
      '  },',
      '}',
    ].join('\n');
    fs.writeFileSync(configPath, original, 'utf8');

    await runMakerCli(['mcp', 'install', '--ide', 'opencode', '--json']);

    expect(fs.readFileSync(configPath, 'utf8')).toBe(original);
    expect(fs.existsSync(`${configPath}.taptap-maker.bak.latest`)).toBe(false);
    const payloads = JSON.parse(String(stdoutSpy.mock.calls[0][0]));
    expect(payloads[0]).toEqual(expect.objectContaining({ changed: false }));
  });

  test('opencode mcp install accepts existing UTF-8 BOM JSONC files', async () => {
    const configPath = path.join(tempDir, '.config', 'opencode', 'opencode.jsonc');
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(
      configPath,
      ['\uFEFF{', '  // user note', '  "mcp": {', '  },', '}'].join('\n'),
      'utf8'
    );

    await runMakerCli(['mcp', 'install', '--ide', 'opencode', '--json']);

    const payloads = JSON.parse(String(stdoutSpy.mock.calls[0][0]));
    expect(payloads[0]).toEqual(expect.objectContaining({ ide: 'opencode', ok: true }));
    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    expect(config.mcp['taptap-maker']).toEqual({
      type: 'local',
      command: expectedSelfLaunch().commandAndArgs,
      environment: { TAPTAP_MCP_CLIENT_IDE: 'opencode' },
      enabled: true,
    });
  });

  test('opencode mcp install keeps production environment limited to client marker', async () => {
    const configPath = path.join(tempDir, '.config', 'opencode', 'opencode.jsonc');
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(configPath, '{ "mcp": {} }\n', 'utf8');

    await runMakerCli(['mcp', 'install', '--ide', 'opencode']);

    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    expect(config.mcp['taptap-maker']).toEqual({
      type: 'local',
      command: expectedSelfLaunch().commandAndArgs,
      environment: { TAPTAP_MCP_CLIENT_IDE: 'opencode' },
      enabled: true,
    });
    expect(config.mcp['taptap-maker']).not.toHaveProperty('env');
  });

  test('explicit opencode mcp install does not create a missing config file', async () => {
    const configPath = path.join(tempDir, '.config', 'opencode', 'opencode.jsonc');

    await runMakerCli(['mcp', 'install', '--ide', 'opencode', '--json']);

    const payloads = JSON.parse(String(stdoutSpy.mock.calls[0][0]));
    expect(payloads).toEqual([
      expect.objectContaining({
        ide: 'opencode',
        ok: false,
        message: expect.stringContaining('no supported config file found'),
      }),
    ]);
    expect(fs.existsSync(configPath)).toBe(false);
  });

  test('explicit workbuddy mcp install writes platform config file', async () => {
    const configPath = path.join(tempDir, '.workbuddy', 'mcp.json');
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(
      configPath,
      JSON.stringify(
        { mcpServers: { 'connector-proxy': { type: 'http', url: 'http://127.0.0.1:1/mcp' } } },
        null,
        2
      ),
      'utf8'
    );

    await runMakerCli(['mcp', 'install', '--ide', 'workbuddy', '--env', 'rnd', '--json']);

    const payloads = JSON.parse(String(stdoutSpy.mock.calls[0][0]));
    expect(payloads).toEqual([
      expect.objectContaining({
        ide: 'workbuddy',
        ok: true,
        path: configPath,
      }),
    ]);
    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    expect(config.mcpServers['connector-proxy']).toEqual({
      type: 'http',
      url: 'http://127.0.0.1:1/mcp',
    });
    expect(config.mcpServers['taptap-maker']).toEqual({
      command: expectedSelfLaunch().command,
      args: expectedSelfLaunch().args,
      env: { TAPTAP_MCP_ENV: 'rnd', TAPTAP_MCP_CLIENT_IDE: 'workbuddy' },
      disabled: false,
    });
  });

  test('workbuddy mcp install removes the stale Windows project cwd from beta config', async () => {
    const configPath = path.join(tempDir, '.workbuddy', 'mcp.json');
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(
      configPath,
      JSON.stringify(
        {
          mcpServers: {
            'taptap-maker': {
              command: 'C:\\Users\\alice\\.workbuddy\\node.exe',
              args: ['npm-cli.js', 'exec', '--yes', '--package', '@taptap/maker@0.0.30-beta.1'],
              cwd: 'F:\\MiniGame\\mcp\\test-2',
              env: { TAPTAP_MCP_CLIENT_IDE: 'workbuddy' },
              disabled: false,
            },
          },
        },
        null,
        2
      ),
      'utf8'
    );

    await runMakerCli(['mcp', 'install', '--ide', 'workbuddy', '--json']);

    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    expect(config.mcpServers['taptap-maker']).toEqual({
      command: expectedSelfLaunch().command,
      args: expectedSelfLaunch().args,
      env: { TAPTAP_MCP_CLIENT_IDE: 'workbuddy' },
      disabled: false,
    });
    expect(config.mcpServers['taptap-maker']).not.toHaveProperty('cwd');
  });

  test('explicit workbuddy mcp install creates the official config file when missing', async () => {
    const configPath = path.join(tempDir, '.workbuddy', 'mcp.json');

    await runMakerCli(['mcp', 'install', '--ide', 'workbuddy', '--env', 'rnd', '--json']);

    const payloads = JSON.parse(String(stdoutSpy.mock.calls[0][0]));
    expect(payloads).toEqual([
      expect.objectContaining({
        ide: 'workbuddy',
        ok: true,
        path: configPath,
      }),
    ]);
    expect(JSON.parse(fs.readFileSync(configPath, 'utf8')).mcpServers['taptap-maker']).toEqual({
      command: expectedSelfLaunch().command,
      args: expectedSelfLaunch().args,
      env: { TAPTAP_MCP_ENV: 'rnd', TAPTAP_MCP_CLIENT_IDE: 'workbuddy' },
      disabled: false,
    });
  });

  test('workbuddy mcp install reports pending account trust state', async () => {
    const configPath = path.join(tempDir, '.workbuddy', 'mcp.json');
    const statePath = path.join(
      tempDir,
      '.workbuddy',
      'connectors',
      'account-1',
      'connector-states.json'
    );
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(
      statePath,
      JSON.stringify({ enabled: [], everConnected: [], userDisabled: [] }, null, 2),
      'utf8'
    );

    await runMakerCli(['mcp', 'install', '--ide', 'workbuddy', '--env', 'rnd', '--json']);

    const payloads = JSON.parse(String(stdoutSpy.mock.calls[0][0]));
    expect(payloads).toEqual([
      expect.objectContaining({
        ide: 'workbuddy',
        ok: true,
        path: configPath,
        message: expect.stringContaining('status: pending_user_trust'),
      }),
    ]);
    expect(payloads[0].message).toContain('connector-states.json');
    expect(payloads[0].message).toContain('enabled includes "taptap-maker"');
  });

  test('workbuddy mcp install reports trusted account state', async () => {
    const statePath = path.join(
      tempDir,
      '.workbuddy',
      'connectors',
      'account-1',
      'connector-states.json'
    );
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(
      statePath,
      JSON.stringify(
        { enabled: ['taptap-maker'], everConnected: ['taptap-maker'], userDisabled: [] },
        null,
        2
      ),
      'utf8'
    );

    await runMakerCli(['mcp', 'install', '--ide', 'workbuddy', '--env', 'rnd', '--json']);

    const payloads = JSON.parse(String(stdoutSpy.mock.calls[0][0]));
    expect(payloads[0].message).toContain('status: trusted (account-1)');
    expect(payloads[0].message).toContain('next_action: none');
  });

  test('workbuddy mcp install prefers official mcp.json over legacy .mcp.json', async () => {
    const configPath = path.join(tempDir, '.workbuddy', 'mcp.json');
    const legacyPath = path.join(tempDir, '.workbuddy', '.mcp.json');
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(
      configPath,
      JSON.stringify({ mcpServers: { official: { command: 'official' } } }, null, 2),
      'utf8'
    );
    fs.writeFileSync(
      legacyPath,
      JSON.stringify({ mcpServers: { legacy: { command: 'legacy' } } }, null, 2),
      'utf8'
    );

    await runMakerCli(['mcp', 'install', '--ide', 'workbuddy', '--env', 'rnd', '--json']);

    const payloads = JSON.parse(String(stdoutSpy.mock.calls[0][0]));
    expect(payloads).toEqual([
      expect.objectContaining({
        ide: 'workbuddy',
        ok: true,
        path: configPath,
      }),
    ]);
    expect(JSON.parse(fs.readFileSync(configPath, 'utf8')).mcpServers['taptap-maker']).toEqual({
      command: expectedSelfLaunch().command,
      args: expectedSelfLaunch().args,
      env: { TAPTAP_MCP_ENV: 'rnd', TAPTAP_MCP_CLIENT_IDE: 'workbuddy' },
      disabled: false,
    });
    expect(JSON.parse(fs.readFileSync(legacyPath, 'utf8')).mcpServers).toEqual({
      legacy: { command: 'legacy' },
    });
  });

  test('workbuddy auto install writes existing platform config file', async () => {
    const workBuddyConfigPath = path.join(tempDir, '.workbuddy', 'mcp.json');
    fs.mkdirSync(path.dirname(workBuddyConfigPath), { recursive: true });
    const runtimeConfig = `${JSON.stringify(
      {
        mcpServers: {
          'connector-proxy': {
            type: 'http',
            url: 'http://127.0.0.1:60000/mcp',
          },
        },
      },
      null,
      2
    )}\n`;
    fs.writeFileSync(workBuddyConfigPath, runtimeConfig, 'utf8');

    await runMakerCli(['mcp', 'install', '--env', 'rnd', '--json']);

    const payloads = JSON.parse(String(stdoutSpy.mock.calls[0][0]));
    expect(payloads.map((entry: { ide: string }) => entry.ide)).toContain('workbuddy');
    const config = JSON.parse(fs.readFileSync(workBuddyConfigPath, 'utf8'));
    expect(config.mcpServers['connector-proxy']).toEqual({
      type: 'http',
      url: 'http://127.0.0.1:60000/mcp',
    });
    expect(config.mcpServers['taptap-maker']).toEqual({
      command: expectedSelfLaunch().command,
      args: expectedSelfLaunch().args,
      env: { TAPTAP_MCP_ENV: 'rnd', TAPTAP_MCP_CLIENT_IDE: 'workbuddy' },
      disabled: false,
    });
  });

  test('json mcp install rejects invalid existing JSON without overwriting it', async () => {
    const configPath = path.join(tempDir, '.cursor', 'mcp.json');
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    const invalidJson = '{ "mcpServers": { "other": true, }\n';
    fs.writeFileSync(configPath, invalidJson, 'utf8');

    await runMakerCli(['mcp', 'install', '--ide', 'cursor', '--env', 'rnd', '--json']);

    const payloads = JSON.parse(String(stdoutSpy.mock.calls[0][0]));
    expect(payloads).toEqual([
      expect.objectContaining({
        ide: 'cursor',
        ok: false,
        message: expect.stringContaining('Invalid JSON'),
      }),
    ]);
    expect(fs.readFileSync(configPath, 'utf8')).toBe(invalidJson);
    expect(fs.existsSync(`${configPath}.taptap-maker.bak.latest`)).toBe(false);
  });

  test('claude mcp install invokes Claude CLI through a Windows spawn-compatible command', async () => {
    await runMakerCli(['mcp', 'install', '--ide', 'claude', '--env', 'rnd', '--json']);

    const claudeArgs = [
      'mcp',
      'add',
      '--scope',
      'user',
      '--transport',
      'stdio',
      '--env',
      'TAPTAP_MCP_ENV=rnd',
      '--env',
      'TAPTAP_MCP_CLIENT_IDE=claude',
      'taptap-maker',
      '--',
      expectedSelfLaunch().command,
      ...expectedSelfLaunch().args,
    ];
    expect(spawnSyncMock).toHaveBeenCalledWith(
      process.platform === 'win32' ? 'cmd.exe' : 'claude',
      process.platform === 'win32' ? ['/d', '/s', '/c', 'claude.cmd', ...claudeArgs] : claudeArgs,
      { encoding: 'utf8' }
    );
  });

  test('claude mcp install does not rewrite an unchanged user-level config', async () => {
    const configPath = path.join(tempDir, '.claude.json');
    fs.writeFileSync(
      configPath,
      JSON.stringify({
        mcpServers: {
          'taptap-maker': {
            env: {
              TAPTAP_MCP_CLIENT_IDE: 'claude',
              TAPTAP_MCP_ENV: 'rnd',
            },
            args: expectedSelfLaunch().args,
            command: expectedSelfLaunch().command,
          },
        },
      })
    );

    await runMakerCli(['mcp', 'install', '--ide', 'claude', '--env', 'rnd', '--json']);

    expect(spawnSyncMock).not.toHaveBeenCalled();
    const payloads = JSON.parse(String(stdoutSpy.mock.calls[0][0]));
    expect(payloads[0]).toEqual(
      expect.objectContaining({ ide: 'claude', ok: true, changed: false })
    );
  });

  test('claude mcp install removes stale cwd even when Claude CLI reports success without updating config', async () => {
    const configPath = path.join(tempDir, '.claude.json');
    fs.writeFileSync(
      configPath,
      JSON.stringify({
        mcpServers: {
          'taptap-maker': {
            command: 'old',
            args: ['old'],
            cwd: 'F:\\MiniGame\\mcp\\test-2',
          },
          other: { command: 'keep' },
        },
      })
    );

    await runMakerCli(['mcp', 'install', '--ide', 'claude', '--env', 'rnd', '--json']);

    expect(spawnSyncMock).toHaveBeenCalled();
    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    expect(config.mcpServers['taptap-maker']).toEqual({
      command: expectedSelfLaunch().command,
      args: expectedSelfLaunch().args,
      env: {
        TAPTAP_MCP_ENV: 'rnd',
        TAPTAP_MCP_CLIENT_IDE: 'claude',
      },
    });
    expect(config.mcpServers.other).toEqual({ command: 'keep' });
  });

  test('codex mcp install replaces existing bare server table and env subtable', async () => {
    const configPath = path.join(tempDir, '.codex', 'config.toml');
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(
      configPath,
      [
        'model = "gpt-5"',
        '',
        '[mcp_servers.taptap-maker]',
        'command = "node"',
        'args = ["/tmp/taptap-maker.js"]',
        '',
        '[mcp_servers.taptap-maker.env]',
        'TAPTAP_MCP_VERBOSE = "true"',
        '',
        '[mcp_servers."other"]',
        'command = "other"',
        '',
      ].join('\n'),
      'utf8'
    );

    await runMakerCli(['mcp', 'install', '--ide', 'codex', '--env', 'rnd']);

    const text = fs.readFileSync(configPath, 'utf8');
    expect(text).not.toContain('[mcp_servers.taptap-maker]');
    expect(text).not.toContain('[mcp_servers.taptap-maker.env]');
    expect(text.match(/\[mcp_servers\."taptap-maker"\]/g)).toHaveLength(1);
    expect(text.match(/\[mcp_servers\."taptap-maker"\.env\]/g)).toHaveLength(1);
    expect(text).toContain('TAPTAP_MCP_ENV = "rnd"');
    expect(text).toContain('[mcp_servers."other"]');
  });

  test('codex mcp install repairs mixed bare and quoted duplicate server tables', async () => {
    const configPath = path.join(tempDir, '.codex', 'config.toml');
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(
      configPath,
      [
        'model = "gpt-5"',
        '',
        '[mcp_servers.taptap-maker]',
        'command = "node"',
        '',
        '[mcp_servers.taptap-maker.env]',
        'TAPTAP_MCP_VERBOSE = "true"',
        '',
        '[mcp_servers."other"]',
        'command = "other"',
        '',
        '[mcp_servers."taptap-maker"]',
        'command = "old-npx"',
        '',
        '[mcp_servers."taptap-maker".env]',
        'TAPTAP_MCP_ENV = "production"',
        '',
      ].join('\n'),
      'utf8'
    );

    await runMakerCli(['mcp', 'install', '--ide', 'codex', '--env', 'rnd']);

    const text = fs.readFileSync(configPath, 'utf8');
    expect(text).not.toContain('[mcp_servers.taptap-maker]');
    expect(text).not.toContain('[mcp_servers.taptap-maker.env]');
    expect(text.match(/\[mcp_servers\."taptap-maker"\]/g)).toHaveLength(1);
    expect(text.match(/\[mcp_servers\."taptap-maker"\.env\]/g)).toHaveLength(1);
    expect(text).toContain('TAPTAP_MCP_ENV = "rnd"');
    expect(text).toContain('[mcp_servers."other"]');
  });

  test('codex mcp install preserves table-like text inside TOML multiline strings', async () => {
    const configPath = path.join(tempDir, '.codex', 'config.toml');
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    const instructions = [
      'instructions = """',
      '[mcp_servers.taptap-maker]',
      'command = "documentation-example"',
      '"""',
    ].join('\n');
    fs.writeFileSync(
      configPath,
      [
        'model = "gpt-5"',
        instructions,
        '',
        '[mcp_servers.taptap-maker]',
        'command = "old-node"',
        '',
        '[mcp_servers."other"]',
        'command = "other"',
        '',
      ].join('\n'),
      'utf8'
    );

    await runMakerCli(['mcp', 'install', '--ide', 'codex', '--env', 'rnd']);

    const text = fs.readFileSync(configPath, 'utf8');
    expect(text).toContain(instructions);
    expect(text.match(/^\[mcp_servers\."taptap-maker"\]$/gm)).toHaveLength(1);
    expect(text).toContain('[mcp_servers."other"]\ncommand = "other"');
  });

  test('codex mcp install is idempotent when repeated', async () => {
    const configPath = path.join(tempDir, '.codex', 'config.toml');

    await runMakerCli(['mcp', 'install', '--ide', 'codex', '--env', 'rnd']);
    const once = fs.readFileSync(configPath, 'utf8');

    await runMakerCli(['mcp', 'install', '--ide', 'codex', '--env', 'rnd']);
    const twice = fs.readFileSync(configPath, 'utf8');

    expect(twice).toBe(once);
    expect(twice.match(/\[mcp_servers\."taptap-maker"\]/g)).toHaveLength(1);
    expect(twice.match(/\[mcp_servers\."taptap-maker"\.env\]/g)).toHaveLength(1);
  });

  test('mcp install continues with later IDEs when one IDE config fails', async () => {
    fs.mkdirSync(path.join(tempDir, '.codex', 'config.toml'), { recursive: true });

    await runMakerCli(['mcp', 'install', '--ide', 'codex,cursor', '--json']);

    const payloads = JSON.parse(String(stdoutSpy.mock.calls[0][0]));
    expect(payloads).toEqual([
      expect.objectContaining({
        ide: 'codex',
        ok: false,
      }),
      expect.objectContaining({
        ide: 'cursor',
        ok: true,
      }),
    ]);
    expect(fs.existsSync(path.join(tempDir, '.cursor', 'mcp.json'))).toBe(true);
    expect(process.exitCode).toBe(1);
  });

  test('mcp install resolves space-joined --ide from PowerShell 5.1 array expansion', async () => {
    // Windows PowerShell 5.1 turns `--ide codex,cursor,claude` into a single
    // space-joined argument "codex cursor claude"; it must still resolve to the
    // three IDEs instead of one unknown IDE.
    await runMakerCli(['mcp', 'install', '--ide', 'codex cursor claude', '--json']);

    const payloads = JSON.parse(String(stdoutSpy.mock.calls[0][0]));
    expect(payloads.map((entry: { ide: string }) => entry.ide)).toEqual([
      'codex',
      'cursor',
      'claude',
    ]);
    expect(payloads.every((entry: { ok: boolean }) => entry.ok)).toBe(true);
    expect(payloads.some((entry: { message: string }) => /unknown ide/i.test(entry.message))).toBe(
      false
    );
  });

  test('mcp install still reports a genuinely unknown IDE token', async () => {
    // The whitespace split must not swallow real typos: known IDEs still install
    // while the unknown token is reported.
    await runMakerCli(['mcp', 'install', '--ide', 'cursor foobar', '--json']);

    const payloads = JSON.parse(String(stdoutSpy.mock.calls[0][0]));
    expect(payloads).toEqual([
      expect.objectContaining({ ide: 'cursor', ok: true }),
      expect.objectContaining({
        ide: 'foobar',
        ok: false,
        message: expect.stringContaining('Skipped unknown IDE: foobar'),
      }),
    ]);
    expect(process.exitCode).toBe(1);
  });

  test('upgrade reports partial MCP config failure and exits non-zero', async () => {
    await runMakerCli(['upgrade', '--ide', 'foobar', '--target-dir', tempDir]);

    const output = stdoutSpy.mock.calls.join('');
    expect(output).toContain('TapTap Maker upgrade completed with errors');
    expect(output).toContain('Skipped unknown IDE: foobar');
    expect(process.exitCode).toBe(1);
  });

  test('mcp install accepts the --ides alias with whitespace separators', async () => {
    await runMakerCli(['mcp', 'install', '--ides', 'cursor claude', '--json']);

    const payloads = JSON.parse(String(stdoutSpy.mock.calls[0][0]));
    expect(payloads.map((entry: { ide: string }) => entry.ide)).toEqual(['cursor', 'claude']);
    expect(payloads.every((entry: { ok: boolean }) => entry.ok)).toBe(true);
  });

  test('agents update writes a versioned managed AGENTS block and is idempotent', async () => {
    const agentsPath = path.join(tempDir, 'AGENTS.md');
    fs.writeFileSync(agentsPath, '# Project Rules\n\nKeep this user rule.\n', 'utf8');

    await runMakerCli(['agents', 'update', '--target-dir', tempDir]);
    const once = fs.readFileSync(agentsPath, 'utf8');

    await runMakerCli(['agents', 'update', '--target-dir', tempDir]);
    const twice = fs.readFileSync(agentsPath, 'utf8');
    const normalizedPolicy = twice.replace(/\s+/gu, ' ');

    expect(twice).toBe(once);
    expect(twice).toContain('TapTap Maker managed AGENTS policy');
    expect(twice).toContain('version=');
    expect(twice).toContain('hash=sha256:');
    expect(twice).toContain(MAKER_PROJECT_POLICY_ROUTING_INDEX);
    expect(twice.indexOf(MAKER_PROJECT_POLICY_ROUTING_INDEX)).toBeLessThan(
      twice.indexOf('Maker build workflow')
    );
    expect(twice).toContain('Keep this user rule.');
    expect(twice).toContain('Maker MCP connection recovery');
    expect(normalizedPolicy).toContain('Maker MCP tools for initial diagnosis');
    expect(normalizedPolicy).toContain('taptap-maker mcp verify --json');
    expect(normalizedPolicy).toContain("reuse that config's absolute command and ordered args");
    expect(normalizedPolicy).toContain(
      'tools are missing, the process exits immediately, or the client reports `-32000`,'
    );
    expect(normalizedPolicy).toContain('`Connection closed`, or `command not found`');
    expect(normalizedPolicy).toContain('same stable launcher as MCP install');
    expect(normalizedPolicy).toContain('completes MCP initialize and tools/list');
    expect(normalizedPolicy).toContain("does not read the client's active config");
    expect(normalizedPolicy).toContain(
      'launcher_kind, command, stage, tools, stderr, error, and failure_type'
    );
    expect(normalizedPolicy).toContain('client config caching, or Roots');
    expect(normalizedPolicy).toContain(
      'First identify the active AI client from reliable evidence'
    );
    expect(normalizedPolicy).toContain(
      'Only when the active client is confirmed to be WorkBuddy, inspect its enable/trust state'
    );
    expect(normalizedPolicy).toContain(
      "Never use one client's configuration or trust state to diagnose another client"
    );
    expect(normalizedPolicy).toContain('config path, command, ordered args, cwd');
    expect(normalizedPolicy).toContain('Classify the root cause from evidence before repairing it');
    expect(normalizedPolicy).toContain(
      'Do not automatically change trust storage, PATH, cwd, credentials'
    );
    expect(normalizedPolicy).toContain(
      'only after evidence confirms that the active config entry is damaged'
    );
    expect(normalizedPolicy).toContain('User-level MCP config must not contain a project cwd');
    expect(normalizedPolicy).toContain('If WorkBuddy or DSH does not expose Roots');
    expect(normalizedPolicy).toContain(
      'Do not assume Windows 8.3 short paths exist or differ from the original long path'
    );
    expect(normalizedPolicy).toContain(
      'Separate outer shell quoting or stderr decoding failures from the MCP child process result'
    );
    expect(normalizedPolicy).toContain(
      'If the MCP connection is established but a tool or resource call fails, including `-32003`'
    );
    expect(normalizedPolicy).toContain(
      '`mcp verify` is not the primary check for an already connected session'
    );
    expect(normalizedPolicy).toContain('complete sanitized `remote_result`');
    expect(normalizedPolicy).toContain(
      'failed tool/resource, redacted request parameters, current `tools/list`'
    );
    expect(normalizedPolicy).toContain('Maker MCP issue reporting');
    expect(normalizedPolicy).toContain('Ask the user once before submitting');
    expect(normalizedPolicy).toContain('Only after the user explicitly agrees');
    expect(normalizedPolicy).toContain("active client's exact Maker MCP command and ordered args");
    expect(normalizedPolicy).toContain(
      'mcp report --ide <client> --target-dir <project> --context-stdin --consent --json'
    );
    expect(normalizedPolicy).toContain('@taptap/maker@<exact-version>');
    expect(normalizedPolicy).toContain('Never use an unversioned npm package');
    expect(normalizedPolicy).toContain('manual_required');
    expect(normalizedPolicy).toContain('Do not report expected user or project errors');
    expect(twice).toContain('WorkBuddy');
    expect(twice).toContain('npx');
    expect(twice).toContain(
      'Preview, build, test, and local-development intent must never select or change the service'
    );
    expect(twice).toContain('Do not add environment parameters');
    expect(twice).not.toMatch(/\brnd\b|xdrnd|TAPTAP_MCP_ENV/iu);
    expect((twice.match(/TapTap Maker managed AGENTS policy/g) || []).length).toBe(2);
  });

  test('doctor reports outdated AGENTS policy for a bound old project', async () => {
    saveProjectConfig(tempDir, {
      project_id: 'app-1',
      user_id: 'user-1',
    });
    fs.writeFileSync(
      path.join(tempDir, 'AGENTS.md'),
      [
        '<!-- >>> TapTap Maker asset tool policy >>> -->',
        'old managed policy',
        '<!-- <<< TapTap Maker asset tool policy <<< -->',
        '',
      ].join('\n'),
      'utf8'
    );

    await runMakerCli(['doctor', '--target-dir', tempDir]);

    const output = stdoutSpy.mock.calls.join('');
    expect(output).toContain('AGENTS.md');
    expect(output).toContain('outdated');
    expect(output).toContain('taptap-maker agents update');
  });

  test('doctor reports a same-version AGENTS policy with an old hash as outdated', async () => {
    saveProjectConfig(tempDir, {
      project_id: 'app-1',
      user_id: 'user-1',
    });
    fs.writeFileSync(
      path.join(tempDir, 'AGENTS.md'),
      [
        `<!-- >>> TapTap Maker managed AGENTS policy version=3 hash=sha256:${'0'.repeat(64)} >>> -->`,
        'old managed policy body',
        '<!-- <<< TapTap Maker managed AGENTS policy <<< -->',
        '',
      ].join('\n'),
      'utf8'
    );

    await runMakerCli(['doctor', '--target-dir', tempDir]);

    const output = stdoutSpy.mock.calls.join('');
    expect(output).toContain('AGENTS.md');
    expect(output).toContain('outdated');
    expect(output).toContain('current_version: 3');
    expect(output).toContain('taptap-maker agents update');
  });

  test('upgrade refreshes project policy without persisting its cwd in user config', async () => {
    saveProjectConfig(tempDir, {
      project_id: 'app-1',
      user_id: 'user-1',
    });
    const agentsPath = path.join(tempDir, 'AGENTS.md');
    fs.writeFileSync(agentsPath, 'Local project notes\n', 'utf8');

    await runMakerCli(['upgrade', '--target-dir', tempDir, '--ide', 'cursor', '--env', 'rnd']);

    const config = JSON.parse(fs.readFileSync(path.join(tempDir, '.cursor', 'mcp.json'), 'utf8'));
    expect(config.mcpServers['taptap-maker']).toEqual({
      command: expectedSelfLaunch().command,
      args: expectedSelfLaunch().args,
      env: {
        TAPTAP_MCP_ENV: 'rnd',
        TAPTAP_MCP_CLIENT_IDE: 'cursor',
      },
    });
    const agents = fs.readFileSync(agentsPath, 'utf8');
    expect(agents).toContain('TapTap Maker managed AGENTS policy');
    expect(agents).toContain('Local project notes');
  });

  test('upgrade preserves the current MCP session and defers package activation', async () => {
    await runMakerCli(['upgrade', '--target-dir', tempDir, '--ide', 'cursor', '--json']);

    const payload = JSON.parse(stdoutSpy.mock.calls.join(''));
    expect(payload.restart_required).toBe(false);
    expect(payload.apply_mode).toBe('next_mcp_start');
    expect(payload.current_session).toBe('preserved');
  });

  test('plugin-distributed upgrade updates project policy without installing standalone MCP', async () => {
    process.env.TAPTAP_MAKER_DISTRIBUTION = 'dsh_plugin';
    saveProjectConfig(tempDir, {
      project_id: 'app-1',
      user_id: 'user-1',
    });

    await runMakerCli(['upgrade', '--target-dir', tempDir, '--json']);

    const payload = JSON.parse(stdoutSpy.mock.calls.join(''));
    expect(payload.mcp_install).toEqual([]);
    expect(payload.plugin_distribution).toBe('dsh_plugin');
    expect(fs.existsSync(path.join(tempDir, '.dsh', 'cordis.patch.yml'))).toBe(false);
    expect(fs.readFileSync(path.join(tempDir, 'AGENTS.md'), 'utf8')).toContain(
      'TapTap Maker managed AGENTS policy'
    );
    expect(materializeMakerSelfLauncherMock).not.toHaveBeenCalled();
  });

  test('upgrade without explicit target dir does not pin cwd into user-level MCP config', async () => {
    saveProjectConfig(tempDir, {
      project_id: 'app-1',
      user_id: 'user-1',
    });
    const originalCwd = process.cwd();
    try {
      process.chdir(tempDir);

      await runMakerCli(['upgrade', '--ide', 'cursor', '--env', 'rnd']);
    } finally {
      process.chdir(originalCwd);
    }

    const config = JSON.parse(fs.readFileSync(path.join(tempDir, '.cursor', 'mcp.json'), 'utf8'));
    expect(config.mcpServers['taptap-maker']).toEqual({
      command: expectedSelfLaunch().command,
      args: expectedSelfLaunch().args,
      env: {
        TAPTAP_MCP_ENV: 'rnd',
        TAPTAP_MCP_CLIENT_IDE: 'cursor',
      },
    });
    expect(config.mcpServers['taptap-maker']).not.toHaveProperty('cwd');
  });

  test('init treats the token after command as positional app id', async () => {
    await runMakerCli([
      'init',
      'app-1',
      '--target-dir',
      tempDir,
      '--skip-confirm',
      '--skip-mcp-install',
      '--pat',
      'secret-maker-token',
    ]);

    expect(listMakerProjects).toHaveBeenCalled();
    expect(cloneMakerProject).toHaveBeenCalledWith(
      expect.objectContaining({
        appId: 'app-1',
        targetDir: tempDir,
      })
    );
    const registry = JSON.parse(
      fs.readFileSync(path.join(process.env.TAPTAP_MAKER_HOME!, 'projects.json'), 'utf8')
    );
    expect(registry.projects).toEqual([
      expect.objectContaining({ path: fs.realpathSync(tempDir), binding: 'app-1' }),
    ]);
  });

  test('init warns on corrupt registry without failing a successful checkout', async () => {
    fs.mkdirSync(process.env.TAPTAP_MAKER_HOME!, { recursive: true });
    const registry = path.join(process.env.TAPTAP_MAKER_HOME!, 'projects.json');
    fs.writeFileSync(registry, 'broken');
    await runMakerCli(['init', '--app-id', 'app-1', '--target-dir', tempDir, '--skip-mcp-install']);
    expect(stdoutSpy.mock.calls.join('')).toContain('Local project registry registration failed');
    expect(stdoutSpy.mock.calls.join('')).toContain('TapTap Maker initialization completed');
    expect(fs.readFileSync(registry, 'utf8')).toBe('broken');
  });

  test('init fails and records recovery state when MCP config installation is partial', async () => {
    await expect(
      runMakerCli([
        'init',
        'app-1',
        '--target-dir',
        tempDir,
        '--skip-confirm',
        '--register-mcp',
        'foobar',
        '--pat',
        'valid-maker-token',
      ])
    ).rejects.toThrow('MCP config installation failed');

    const stateFile = fs
      .readdirSync(process.env.TAPTAP_MAKER_HOME!)
      .find((entry) => entry.startsWith('init-state-'));
    expect(stateFile).toBeDefined();
    const state = JSON.parse(
      fs.readFileSync(path.join(process.env.TAPTAP_MAKER_HOME!, stateFile!), 'utf8')
    );
    expect(state).toEqual(
      expect.objectContaining({
        status: 'mcp_install_failed',
        selected_app_id: 'app-1',
      })
    );
    expect(stdoutSpy.mock.calls.join('')).not.toContain('TapTap Maker initialization completed');
  });

  test('init can create a new Maker project before cloning', async () => {
    const createMakerProject = jest.requireMock('../maker/cli/projects')
      .createMakerProject as jest.Mock;

    await runMakerCli([
      'init',
      '--create',
      '--name',
      'My Local Game',
      '--target-dir',
      tempDir,
      '--skip-confirm',
      '--skip-mcp-install',
      '--pat',
      'valid-maker-token',
    ]);

    expect(createMakerProject).toHaveBeenCalledWith({
      name: 'My Local Game',
      gameType: 'sce',
      pat: 'valid-maker-token',
    });
    expect(cloneMakerProject).toHaveBeenCalledWith(
      expect.objectContaining({
        appId: 'created-app',
        targetDir: tempDir,
        userId: 'created-user',
      })
    );
    expect(loadProjectConfig(tempDir)).toEqual(
      expect.objectContaining({
        project_id: 'created-app',
        user_id: 'created-user',
      })
    );
  });

  test('init refuses to create a new Maker project in an already-bound directory', async () => {
    const createMakerProject = jest.requireMock('../maker/cli/projects')
      .createMakerProject as jest.Mock;
    saveProjectConfig(tempDir, {
      project_id: 'app-1',
      user_id: 'user-1',
    });

    await expect(
      runMakerCli([
        'init',
        '--create',
        '--name',
        'Another Game',
        '--target-dir',
        tempDir,
        '--skip-confirm',
        '--skip-mcp-install',
        '--pat',
        'valid-maker-token',
      ])
    ).rejects.toThrow('already bound to Maker project app-1');

    expect(createMakerProject).not.toHaveBeenCalled();
    expect(cloneMakerProject).not.toHaveBeenCalled();
  });

  test('init warns when PAT is passed with --pat', async () => {
    await runMakerCli([
      'init',
      'app-1',
      '--target-dir',
      tempDir,
      '--skip-confirm',
      '--skip-mcp-install',
      '--pat',
      'secret-maker-token',
    ]);

    expect(stderrSpy.mock.calls.join('')).toContain('exposes it via ps/shell history');
  });

  test('init starts CLI login when PAT is missing', async () => {
    await runMakerCli(['init', '--app-id', 'app-1', '--target-dir', tempDir, '--skip-mcp-install']);

    const output = stdoutSpy.mock.calls.join('');
    expect(output).toContain('Maker login is required');
    expect(output).toContain('Starting Maker CLI login');
    expect(loginWithCliAuthCode).toHaveBeenCalledWith(
      expect.objectContaining({
        env: 'production',
      })
    );
    expect(requestTapAuthWithPat).toHaveBeenCalledWith('browser-maker-pat', 'production');
  });

  test('init does not pin project cwd into user-level MCP config by default', async () => {
    await runMakerCli([
      'init',
      '--app-id',
      'app-1',
      '--target-dir',
      tempDir,
      '--register-mcp',
      'cursor',
      '--pat',
      'secret-maker-token',
    ]);

    const config = JSON.parse(fs.readFileSync(path.join(tempDir, '.cursor', 'mcp.json'), 'utf8'));
    expect(config.mcpServers['taptap-maker']).toEqual({
      command: expectedSelfLaunch().command,
      args: expectedSelfLaunch().args,
      env: {
        TAPTAP_MCP_CLIENT_IDE: 'cursor',
      },
    });
    expect(config.mcpServers['taptap-maker']).not.toHaveProperty('cwd');
  });

  test('init skips lua-lsp setup when LSP is already ready', async () => {
    process.env.TAPTAP_MAKER_PYTHON_BIN = '/opt/maker-python/bin/python3';
    const scriptsDir = path.join(tempDir, 'python-bin');
    const lspCommand = path.join(scriptsDir, 'maker-lua-lsp');
    fs.mkdirSync(scriptsDir, { recursive: true });
    fs.writeFileSync(lspCommand, '');
    spawnSyncMock.mockImplementation((command, args) => {
      if (command === '/opt/maker-python/bin/python3' && args.includes('-c')) {
        if (String(args.at(-1)).includes('sysconfig.get_path')) {
          return { status: 0, stdout: `${scriptsDir}\n`, stderr: '' } as ReturnType<
            typeof spawnSync
          >;
        }
        return {
          status: 0,
          stdout: JSON.stringify({
            executable: '/opt/maker-python/bin/python3',
            version: '3.12.11',
          }),
          stderr: '',
        } as ReturnType<typeof spawnSync>;
      }
      if (command === '/opt/maker-python/bin/python3' && args.join(' ') === '-m pip --version') {
        return { status: 0, stdout: 'pip 25.1\n', stderr: '' } as ReturnType<typeof spawnSync>;
      }
      if (command === lspCommand && args[0] === '--version') {
        return { status: 0, stdout: 'maker-lua-lsp 1.0.0\n', stderr: '' } as ReturnType<
          typeof spawnSync
        >;
      }
      return { status: 0, stdout: 'help output', stderr: '' } as ReturnType<typeof spawnSync>;
    });

    await runMakerCli([
      'init',
      '--skip-confirm',
      'app-1',
      '--target-dir',
      tempDir,
      '--skip-mcp-install',
      '--pat',
      'valid-maker-token',
    ]);

    expect(stdoutSpy.mock.calls.join('')).toContain('Maker Lua LSP is ready');
    expect(spawnSyncMock).not.toHaveBeenCalledWith(
      '/opt/maker-python/bin/python3',
      ['-m', 'pip', 'install', '--upgrade', 'maker-lua-lsp'],
      expect.any(Object)
    );
  });

  test('init retries Python setup twice and continues when the third attempt succeeds', async () => {
    let setupAttempts = 0;
    spawnSyncMock.mockImplementation((command, args, options) => {
      if (command === 'python3' || command === 'python') {
        return { status: 1, stdout: '', stderr: 'not found' } as ReturnType<typeof spawnSync>;
      }
      if (command === 'sh' && Array.isArray(args) && args.includes('-c')) {
        setupAttempts += 1;
        if (setupAttempts < 3) {
          return { status: 1, stdout: '', stderr: 'temporary download failure' } as ReturnType<
            typeof spawnSync
          >;
        }
        const uvInstallDir = (options?.env as NodeJS.ProcessEnv | undefined)?.UV_INSTALL_DIR;
        if (uvInstallDir) {
          fs.mkdirSync(uvInstallDir, { recursive: true });
          fs.writeFileSync(path.join(uvInstallDir, 'uv'), '');
        }
        return { status: 0, stdout: 'installed uv\n', stderr: '' } as ReturnType<typeof spawnSync>;
      }
      if (typeof command === 'string' && command.endsWith('/uv')) {
        if (Array.isArray(args) && args.join(' ') === 'python install 3.12 --managed-python') {
          return { status: 0, stdout: 'installed python\n', stderr: '' } as ReturnType<
            typeof spawnSync
          >;
        }
        if (Array.isArray(args) && args.join(' ') === 'python find 3.12') {
          return {
            status: 0,
            stdout: `${path.join(tempDir, 'maker-home', 'python', 'python3')}\n`,
            stderr: '',
          } as ReturnType<typeof spawnSync>;
        }
      }
      if (
        command === path.join(tempDir, 'maker-home', 'python', 'python3') &&
        Array.isArray(args) &&
        args.includes('-c')
      ) {
        return {
          status: 0,
          stdout: JSON.stringify({
            executable: path.join(tempDir, 'maker-home', 'python', 'python3'),
            version: '3.12.11',
          }),
          stderr: '',
        } as ReturnType<typeof spawnSync>;
      }
      if (
        command === path.join(tempDir, 'maker-home', 'python', 'python3') &&
        Array.isArray(args) &&
        args.join(' ') === '-m pip --version'
      ) {
        return { status: 0, stdout: 'pip 25.1 from managed\n', stderr: '' } as ReturnType<
          typeof spawnSync
        >;
      }
      return { status: 0, stdout: 'help output', stderr: '' } as ReturnType<typeof spawnSync>;
    });

    await runMakerCli([
      'init',
      '--skip-confirm',
      'app-1',
      '--target-dir',
      tempDir,
      '--skip-mcp-install',
      '--pat',
      'valid-maker-token',
    ]);

    expect(setupAttempts).toBe(3);
    expect(stderrSpy.mock.calls.join('')).toContain('正在重试 1/2');
    expect(stderrSpy.mock.calls.join('')).toContain('正在重试 2/2');
    expect(listMakerProjects).toHaveBeenCalledWith({ pat: 'valid-maker-token' });
    expect(cloneMakerProject).toHaveBeenCalledWith(
      expect.objectContaining({
        appId: 'app-1',
        targetDir: tempDir,
      })
    );
  });

  test('init pauses before auth and clone when Python setup fails three times', async () => {
    spawnSyncMock.mockImplementation((command, args) => {
      if (command === 'python3' || command === 'python') {
        return { status: 1, stdout: '', stderr: 'not found' } as ReturnType<typeof spawnSync>;
      }
      if (command === 'sh' && Array.isArray(args) && args.includes('-c')) {
        return { status: 1, stdout: '', stderr: 'temporary download failure' } as ReturnType<
          typeof spawnSync
        >;
      }
      return { status: 1, stdout: '', stderr: 'not found' } as ReturnType<typeof spawnSync>;
    });

    let error: unknown;
    try {
      await runMakerCli([
        'init',
        '--skip-confirm',
        'app-1',
        '--target-dir',
        tempDir,
        '--skip-mcp-install',
        '--pat',
        'valid-maker-token',
      ]);
    } catch (caught) {
      error = caught;
    }

    const message = error instanceof Error ? error.message : String(error);
    expect(message).toContain('TapTap Maker 初始化已暂停');
    expect(message).toContain('已自动尝试 3 次');
    expect(message).toContain('taptap-maker python setup');
    expect(message).toContain('Python 3.12');
    expect(message).not.toContain('私有 Python');
    expect(requestTapAuthWithPat).not.toHaveBeenCalled();
    expect(listMakerProjects).not.toHaveBeenCalled();
    expect(cloneMakerProject).not.toHaveBeenCalled();
  });

  test('init PAT validation failures guide CLI login', async () => {
    jest
      .mocked(requestTapAuthWithPat)
      .mockRejectedValueOnce(
        new Error('TapTap token request failed: HTTP 401 {"code":"PAT_INVALID"}')
      );

    await expect(
      runMakerCli([
        'init',
        '--skip-confirm',
        'app-1',
        '--target-dir',
        tempDir,
        '--skip-mcp-install',
        '--pat',
        'invalid-maker-token',
      ])
    ).rejects.toThrow('taptap-maker login');
  });

  test('init Chinese PAT validation failures guide CLI login', async () => {
    jest.mocked(requestTapAuthWithPat).mockRejectedValueOnce(new Error('PAT 已过期'));

    await expect(
      runMakerCli([
        'init',
        '--skip-confirm',
        'app-1',
        '--target-dir',
        tempDir,
        '--skip-mcp-install',
        '--pat',
        'invalid-maker-token',
      ])
    ).rejects.toThrow('taptap-maker login');
  });

  test('init clone auth failures guide CLI login', async () => {
    jest
      .mocked(cloneMakerProject)
      .mockRejectedValueOnce(
        new Error('git clone failed with exit code 128: The requested URL returned error: 401')
      );

    await expect(
      runMakerCli([
        'init',
        '--skip-confirm',
        'app-1',
        '--target-dir',
        tempDir,
        '--skip-mcp-install',
        '--pat',
        'invalid-maker-token',
      ])
    ).rejects.toThrow('taptap-maker login');
  });

  test('init records selected Maker project before clone failures', async () => {
    jest
      .mocked(cloneMakerProject)
      .mockRejectedValueOnce(
        new Error('RPC failed; curl 56 Recv failure: Connection reset by peer')
      );

    await expect(
      runMakerCli([
        'init',
        '--skip-confirm',
        'app-1',
        '--target-dir',
        tempDir,
        '--skip-mcp-install',
        '--pat',
        'valid-maker-token',
      ])
    ).rejects.toThrow('RPC failed');

    expect(fs.existsSync(path.join(process.env.TAPTAP_MAKER_HOME!, 'projects.json'))).toBe(false);
    expect(loadProjectConfig(tempDir)).toEqual(
      expect.objectContaining({
        project_id: 'app-1',
        user_id: 'user-1',
      })
    );
  });

  test('init reuses a previously recorded Maker project selection', async () => {
    saveProjectConfig(tempDir, {
      project_id: 'app-1',
      user_id: 'user-1',
    });

    await runMakerCli([
      'init',
      '--skip-confirm',
      '--target-dir',
      tempDir,
      '--skip-mcp-install',
      '--pat',
      'valid-maker-token',
    ]);

    expect(cloneMakerProject).toHaveBeenCalledWith(
      expect.objectContaining({
        appId: 'app-1',
        targetDir: tempDir,
        userId: 'user-1',
      })
    );
  });

  test('init does not overwrite an existing Maker project binding with another app', async () => {
    saveProjectConfig(tempDir, {
      project_id: 'app-1',
      user_id: 'user-1',
    });

    await expect(
      runMakerCli([
        'init',
        '--skip-confirm',
        'app-2',
        '--target-dir',
        tempDir,
        '--skip-mcp-install',
        '--pat',
        'valid-maker-token',
      ])
    ).rejects.toThrow('already bound to Maker project app-1');

    expect(loadProjectConfig(tempDir)).toEqual(
      expect.objectContaining({
        project_id: 'app-1',
      })
    );
    expect(cloneMakerProject).not.toHaveBeenCalled();
  });

  test('init records selected Maker project before clone failures', async () => {
    jest
      .mocked(cloneMakerProject)
      .mockRejectedValueOnce(
        new Error('RPC failed; curl 56 Recv failure: Connection reset by peer')
      );

    await expect(
      runMakerCli([
        'init',
        '--skip-confirm',
        'app-1',
        '--target-dir',
        tempDir,
        '--skip-mcp-install',
        '--pat',
        'valid-maker-token',
      ])
    ).rejects.toThrow('RPC failed');

    expect(loadProjectConfig(tempDir)).toEqual(
      expect.objectContaining({
        project_id: 'app-1',
        user_id: 'user-1',
      })
    );
  });

  test('init reuses a previously recorded Maker project selection', async () => {
    saveProjectConfig(tempDir, {
      project_id: 'app-1',
      user_id: 'user-1',
    });

    await runMakerCli([
      'init',
      '--skip-confirm',
      '--target-dir',
      tempDir,
      '--skip-mcp-install',
      '--pat',
      'valid-maker-token',
    ]);

    expect(cloneMakerProject).toHaveBeenCalledWith(
      expect.objectContaining({
        appId: 'app-1',
        targetDir: tempDir,
        userId: 'user-1',
      })
    );
  });

  test('init does not overwrite an existing Maker project binding with another app', async () => {
    saveProjectConfig(tempDir, {
      project_id: 'app-1',
      user_id: 'user-1',
    });

    await expect(
      runMakerCli([
        'init',
        '--skip-confirm',
        'app-2',
        '--target-dir',
        tempDir,
        '--skip-mcp-install',
        '--pat',
        'valid-maker-token',
      ])
    ).rejects.toThrow('already bound to Maker project app-1');

    expect(loadProjectConfig(tempDir)).toEqual(
      expect.objectContaining({
        project_id: 'app-1',
      })
    );
    expect(cloneMakerProject).not.toHaveBeenCalled();
  });

  test('init clone forbidden path failures do not include the PAT URL', async () => {
    jest
      .mocked(cloneMakerProject)
      .mockRejectedValueOnce(
        new Error('git push rejected: file matches forbidden pattern ".claude/skills/demo"')
      );

    let thrown: unknown;
    try {
      await runMakerCli([
        'init',
        '--skip-confirm',
        'app-1',
        '--target-dir',
        tempDir,
        '--skip-mcp-install',
        '--pat',
        'valid-maker-token',
      ]);
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).message).toContain('matches forbidden pattern');
    expect((thrown as Error).message).not.toContain('pat-tokens');
  });

  test('boolean flags do not consume following positional app id', async () => {
    await runMakerCli([
      'init',
      '--skip-confirm',
      'app-1',
      '--target-dir',
      tempDir,
      '--skip-mcp-install',
      '--pat',
      'secret-maker-token',
    ]);

    expect(cloneMakerProject).toHaveBeenCalledWith(
      expect.objectContaining({
        appId: 'app-1',
        targetDir: tempDir,
      })
    );
  });

  test('init prints AI dev kit preparation error details for human users', async () => {
    jest.mocked(inspectAiDevKit).mockReturnValueOnce({
      targetDir: tempDir,
      requiredEntries: ['CLAUDE.md'],
      presentEntries: [],
      missingEntries: ['CLAUDE.md'],
      ready: false,
    });
    jest
      .mocked(installAiDevKit)
      .mockRejectedValueOnce(
        new Error('Failed to install AI dev kit skills\nstderr: installer failed')
      );

    await runMakerCli([
      'init',
      '--skip-confirm',
      'app-1',
      '--target-dir',
      tempDir,
      '--skip-mcp-install',
      '--pat',
      'secret-maker-token',
    ]);

    const output = stdoutSpy.mock.calls.join('');
    expect(output).toContain('AI dev kit preparation failed; clone will continue');
    expect(output).toContain('Failed to install AI dev kit skills');
    expect(output).toContain('stderr: installer failed');
    expect(cloneMakerProject).toHaveBeenCalledWith(
      expect.objectContaining({
        appId: 'app-1',
        targetDir: tempDir,
      })
    );
  });

  test('init prints AI dev kit skill installer success summary for human users', async () => {
    jest.mocked(inspectAiDevKit).mockReturnValueOnce({
      targetDir: tempDir,
      requiredEntries: ['CLAUDE.md'],
      presentEntries: [],
      missingEntries: ['CLAUDE.md'],
      ready: false,
    });
    jest.mocked(installAiDevKit).mockImplementationOnce(async (options) => {
      options.onSkillInstallerStart?.({
        platform: process.platform,
        script: path.join(tempDir, 'tools', 'install-skills.sh'),
        cwd: path.join(tempDir, 'tools'),
        command: ['bash', path.join(tempDir, 'tools', 'install-skills.sh'), 'all'],
      });
      return {
        targetDir: tempDir,
        sourceDir: path.join(tempDir, 'source'),
        installedEntries: ['skills', 'tools'],
        skippedEntries: [],
        gitignorePath: path.join(tempDir, '.gitignore'),
        stagedGitignorePath: path.join(tempDir, '.gitignore.dev-kit-before-clone'),
        skillInstaller: {
          ok: true,
          status: 'installed',
          script: path.join(tempDir, 'tools', 'install-skills.sh'),
          summary: 'claude=13, codex=13, cursor=13, gemini=13',
          stdout: '[install-skills] claude: installed=13 target=.claude/skills',
          stderr: '',
        },
      };
    });

    await runMakerCli([
      'init',
      '--skip-confirm',
      'app-1',
      '--target-dir',
      tempDir,
      '--skip-mcp-install',
      '--pat',
      'secret-maker-token',
    ]);

    const output = stdoutSpy.mock.calls.join('');
    expect(output).toContain('AI skills install started');
    expect(output).toContain('AI dev kit prepared');
    expect(output).toContain('AI skills install result: claude=13, codex=13, cursor=13, gemini=13');
  });

  test('WorkBuddy plugin init syncs missing project skills after dev-kit preparation', async () => {
    process.env.TAPTAP_MAKER_DISTRIBUTION = 'workbuddy_plugin';
    jest.mocked(inspectAiDevKit).mockReturnValueOnce({
      targetDir: tempDir,
      requiredEntries: ['CLAUDE.md'],
      presentEntries: [],
      missingEntries: ['CLAUDE.md'],
      ready: false,
    });
    jest.mocked(installAiDevKit).mockResolvedValueOnce({
      targetDir: tempDir,
      sourceDir: path.join(tempDir, 'source'),
      installedEntries: ['.installer', 'CLAUDE.md', 'tools'],
      skippedEntries: [],
      gitignorePath: path.join(tempDir, '.gitignore'),
      stagedGitignorePath: path.join(tempDir, '.gitignore.dev-kit-before-clone'),
    });

    await runMakerCli([
      'init',
      '--skip-confirm',
      'app-1',
      '--target-dir',
      tempDir,
      '--skip-mcp-install',
      '--pat',
      'secret-maker-token',
    ]);

    expect(syncWorkBuddyProjectSkills).toHaveBeenCalledWith(tempDir);
    expect(stdoutSpy.mock.calls.join('')).toContain('WorkBuddy project skills installed: 1');
  });

  test('standalone Maker init does not create WorkBuddy project skills', async () => {
    jest.mocked(inspectAiDevKit).mockReturnValueOnce({
      targetDir: tempDir,
      requiredEntries: ['CLAUDE.md'],
      presentEntries: [],
      missingEntries: ['CLAUDE.md'],
      ready: false,
    });
    jest.mocked(installAiDevKit).mockResolvedValueOnce({
      targetDir: tempDir,
      sourceDir: path.join(tempDir, 'source'),
      installedEntries: ['.installer', 'CLAUDE.md', 'tools'],
      skippedEntries: [],
      gitignorePath: path.join(tempDir, '.gitignore'),
      stagedGitignorePath: path.join(tempDir, '.gitignore.dev-kit-before-clone'),
    });

    await runMakerCli([
      'init',
      '--skip-confirm',
      'app-1',
      '--target-dir',
      tempDir,
      '--skip-mcp-install',
      '--pat',
      'secret-maker-token',
    ]);

    expect(syncWorkBuddyProjectSkills).not.toHaveBeenCalled();
  });

  test('init clones before installing dev kit and allows dev kit to overwrite checkout files', async () => {
    jest.mocked(inspectAiDevKit).mockReturnValueOnce({
      targetDir: tempDir,
      requiredEntries: ['CLAUDE.md'],
      presentEntries: [],
      missingEntries: ['CLAUDE.md'],
      ready: false,
    });
    jest.mocked(installAiDevKit).mockResolvedValueOnce({
      targetDir: tempDir,
      sourceDir: path.join(tempDir, 'source'),
      installedEntries: ['CLAUDE.md', 'tools'],
      skippedEntries: [],
      gitignorePath: path.join(tempDir, '.gitignore'),
      stagedGitignorePath: path.join(tempDir, '.gitignore.dev-kit-before-clone'),
      skillInstaller: {
        ok: true,
        status: 'installed',
        script: path.join(tempDir, 'tools', 'install-skills.sh'),
        summary: 'claude=13, codex=13, cursor=13, gemini=13',
        stdout: '',
        stderr: '',
      },
    });

    await runMakerCli([
      'init',
      '--skip-confirm',
      'app-1',
      '--target-dir',
      tempDir,
      '--skip-mcp-install',
      '--pat',
      'secret-maker-token',
    ]);

    const cloneOrder = jest.mocked(cloneMakerProject).mock.invocationCallOrder[0];
    const installOrder = jest.mocked(installAiDevKit).mock.invocationCallOrder[0];
    const installOptions = jest.mocked(installAiDevKit).mock.calls[0]?.[0];
    expect(cloneOrder).toBeLessThan(installOrder);
    expect(installOptions).toEqual(expect.objectContaining({ targetDir: tempDir }));
    expect(installOptions).not.toHaveProperty('preserveExisting', true);
  });

  test('init prints prepared dev kit and skill failure details separately', async () => {
    jest.mocked(inspectAiDevKit).mockReturnValueOnce({
      targetDir: tempDir,
      requiredEntries: ['CLAUDE.md'],
      presentEntries: [],
      missingEntries: ['CLAUDE.md'],
      ready: false,
    });
    jest.mocked(installAiDevKit).mockResolvedValueOnce({
      targetDir: tempDir,
      sourceDir: path.join(tempDir, 'source'),
      installedEntries: ['CLAUDE.md', 'skills', 'tools'],
      skippedEntries: [],
      gitignorePath: path.join(tempDir, '.gitignore'),
      stagedGitignorePath: path.join(tempDir, '.gitignore.dev-kit-before-clone'),
      skillInstaller: {
        ok: false,
        status: 'failed',
        script: path.join(tempDir, 'tools', 'install-skills.sh'),
        summary: 'failed: exit_status=42',
        stdout: 'installer stdout detail',
        stderr: 'installer stderr detail',
        error: 'Failed to install AI dev kit skills\nstderr:\ninstaller stderr detail',
      },
    });

    await runMakerCli([
      'init',
      '--skip-confirm',
      'app-1',
      '--target-dir',
      tempDir,
      '--skip-mcp-install',
      '--pat',
      'secret-maker-token',
    ]);

    const output = stdoutSpy.mock.calls.join('');
    expect(output).toContain('AI dev kit prepared');
    expect(output).toContain('AI skills install result: failed: exit_status=42');
    expect(output).toContain('AI skills install failed; clone will continue');
    expect(output).toContain('installer stderr detail');
  });

  test('init reinstalls dev kit even when checkout already has dev kit markers', async () => {
    jest.mocked(inspectAiDevKit).mockReturnValueOnce({
      targetDir: tempDir,
      requiredEntries: ['CLAUDE.md', 'examples', 'templates', 'urhox-libs'],
      presentEntries: ['CLAUDE.md', 'examples', 'templates', 'urhox-libs'],
      missingEntries: [],
      ready: true,
    });
    jest.mocked(installAiDevKit).mockImplementationOnce(async (options) => {
      options.onSkillInstallerStart?.({
        platform: process.platform,
        script: path.join(tempDir, 'tools', 'install-skills.sh'),
        cwd: path.join(tempDir, 'tools'),
        command: ['bash', path.join(tempDir, 'tools', 'install-skills.sh'), 'all'],
      });
      return {
        targetDir: tempDir,
        sourceDir: path.join(tempDir, 'source'),
        installedEntries: ['CLAUDE.md', 'examples', 'templates', 'tools', 'urhox-libs'],
        skippedEntries: [],
        gitignorePath: path.join(tempDir, '.gitignore'),
        stagedGitignorePath: path.join(tempDir, '.gitignore.dev-kit-before-clone'),
        skillInstaller: {
          ok: true,
          status: 'installed',
          script: path.join(tempDir, 'tools', 'install-skills.sh'),
          summary: 'claude=13, codex=13, cursor=13, gemini=13',
          stdout: '[install-skills] claude: installed=13 target=.claude/skills',
          stderr: '',
        },
      };
    });

    await runMakerCli([
      'init',
      '--skip-confirm',
      'app-1',
      '--target-dir',
      tempDir,
      '--skip-mcp-install',
      '--pat',
      'secret-maker-token',
    ]);

    const output = stdoutSpy.mock.calls.join('');
    const installOptions = jest.mocked(installAiDevKit).mock.calls[0]?.[0];
    expect(output).toContain('AI skills install started');
    expect(output).toContain('AI dev kit prepared');
    expect(output).toContain('AI skills install result: claude=13, codex=13, cursor=13, gemini=13');
    expect(installOptions).toEqual(expect.objectContaining({ targetDir: tempDir }));
    expect(installOptions).not.toHaveProperty('preserveExisting', true);
    expect(installAiDevKitSkills).not.toHaveBeenCalled();
  });

  test('dev-kit update replaces managed local files', async () => {
    jest.mocked(installAiDevKit).mockResolvedValueOnce({
      targetDir: tempDir,
      sourceDir: path.join(tempDir, 'source'),
      installedEntries: ['CLAUDE.md', 'tools'],
      skippedEntries: [],
      gitignorePath: path.join(tempDir, '.gitignore'),
      stagedGitignorePath: path.join(tempDir, '.gitignore.dev-kit-before-clone'),
      skillInstaller: {
        ok: true,
        status: 'installed',
        script: path.join(tempDir, 'tools', 'install-skills.sh'),
        summary: 'claude=13, codex=13, cursor=13, gemini=13',
        stdout: '[install-skills] claude: installed=13 target=.claude/skills',
        stderr: '',
      },
    });

    await runMakerCli(['dev-kit', 'update', '--target-dir', tempDir, '--env', 'rnd']);

    expect(installAiDevKit).toHaveBeenCalledWith(
      expect.objectContaining({
        targetDir: tempDir,
        preserveExisting: false,
        replaceManagedEntries: true,
        environment: 'rnd',
      })
    );
  });

  test('WorkBuddy plugin dev-kit update restores missing project skills', async () => {
    process.env.TAPTAP_MAKER_DISTRIBUTION = 'workbuddy_plugin';
    jest.mocked(installAiDevKit).mockResolvedValueOnce({
      targetDir: tempDir,
      sourceDir: path.join(tempDir, 'source'),
      installedEntries: ['.installer', 'CLAUDE.md', 'tools'],
      skippedEntries: [],
      gitignorePath: path.join(tempDir, '.gitignore'),
      stagedGitignorePath: path.join(tempDir, '.gitignore.dev-kit-before-clone'),
    });

    await runMakerCli(['dev-kit', 'update', '--target-dir', tempDir]);

    expect(syncWorkBuddyProjectSkills).toHaveBeenCalledWith(tempDir);
  });

  test('user-skills pull routes to the lightweight downloader and prints one JSON result', async () => {
    await runMakerCli(['user-skills', 'pull', '--target-dir', tempDir, '--env', 'rnd', '--json']);

    expect(pullMakerUserSkills).toHaveBeenCalledWith({
      targetDir: tempDir,
      environment: 'rnd',
    });
    expect(JSON.parse(stdoutSpy.mock.calls.join(''))).toEqual({
      targetDir: tempDir,
      sourceDir: path.join(tempDir, '.installer', 'skills'),
      environment: 'rnd',
      installedSkills: ['materials'],
      preservedSkills: ['local-only'],
    });
  });

  test('help documents the optional user Skill pull command', async () => {
    await runMakerCli(['help']);

    expect(stdoutSpy.mock.calls.join('')).toContain(
      'taptap-maker user-skills pull [--target-dir DIR] [--json]'
    );
  });

  test('doctor includes AI dev kit update state in json output', async () => {
    jest.mocked(checkAiDevKitUpdate).mockResolvedValueOnce({
      targetDir: tempDir,
      updateAvailable: true,
      installed: {
        env: 'rnd',
        version: '20260604-150856',
        source_url:
          'https://urhox-demo-platform.spark.xd.com/ai-dev-kit/rnd/20260604-150856/ai-dev-kit.zip',
        installed_at: '2026-06-04T16:00:00.000Z',
      },
      latest: {
        version: '20260605-053736',
        md5: '6ced394e09fed25c2b946889e0171b36',
        size: 27048639,
        uploaded_at: '2026-06-05T05:37:52.000Z',
      },
    });

    await runMakerCli(['doctor', '--target-dir', tempDir, '--env', 'rnd', '--json']);

    const payload = JSON.parse(stdoutSpy.mock.calls.join(''));
    expect(checkAiDevKitUpdate).toHaveBeenCalledWith(tempDir, { environment: 'rnd' });
    expect(payload.env).toBe('rnd');
    expect(payload.lua_lsp).toEqual(
      expect.objectContaining({
        status: expect.any(String),
        setupCommand: 'taptap-maker lua-lsp setup',
      })
    );
    expect(payload.dev_kit_update).toEqual(
      expect.objectContaining({
        updateAvailable: true,
        installed: expect.objectContaining({ version: '20260604-150856' }),
        latest: expect.objectContaining({ version: '20260605-053736' }),
      })
    );
    expect(payload.package_update).toEqual(
      expect.objectContaining({
        status: 'current',
        current_version: '0.0.8',
      })
    );
  });

  test('doctor includes Maker package update status in text output', async () => {
    jest.mocked(getMakerPackageUpdateStatus).mockResolvedValueOnce({
      status: 'required_upgrade',
      current_version: '0.0.5',
      target_version: '0.0.8',
      reason: 'below_minimum_supported',
      next_action:
        'Ask the user for approval, then run `taptap-maker upgrade --target-dir <PROJECT_DIR>`.',
      restart_required: true,
    });
    jest
      .mocked(formatMakerPackageUpdateStatus)
      .mockReturnValueOnce(
        [
          'Maker MCP package update',
          '',
          '- status: required_upgrade',
          '- current_version: 0.0.5',
          '- target_version: 0.0.8',
          '- reason: below_minimum_supported',
          '- next_action: Ask the user for approval, then run `taptap-maker upgrade --target-dir <PROJECT_DIR>`.',
          '- restart_required: yes',
        ].join('\n')
      );

    await runMakerCli(['doctor', '--target-dir', tempDir, '--env', 'rnd']);

    const output = stdoutSpy.mock.calls.join('');
    expect(getMakerPackageUpdateStatus).toHaveBeenCalledWith({
      currentVersion: 'dev',
      allowRemoteFetch: false,
      backgroundRefresh: false,
    });
    expect(output).toContain('Maker MCP package update');
    expect(output).toContain('- status: required_upgrade');
    expect(output).toContain('- next_action: Ask the user for approval');
    expect(output).not.toContain('taptap-maker upgrade --target-dir <PROJECT_DIR>\n\n');
  });

  test('doctor reports invalid project settings in text and json output', async () => {
    saveProjectConfig(tempDir, {
      project_id: 'app-1',
      project_name: 'App One',
      user_id: 'user-1',
      env: 'rnd',
    });
    fs.mkdirSync(path.join(tempDir, '.project'), { recursive: true });
    fs.writeFileSync(path.join(tempDir, '.project', 'settings.json'), '{ bad json', 'utf8');

    await runMakerCli(['doctor', '--target-dir', tempDir, '--env', 'rnd']);

    const textOutput = stdoutSpy.mock.calls.join('');
    expect(textOutput).toContain('Maker project settings');
    expect(textOutput).toContain('- status: invalid_settings_json');

    stdoutSpy.mockClear();
    await runMakerCli(['doctor', '--target-dir', tempDir, '--env', 'rnd', '--json']);

    const payload = JSON.parse(stdoutSpy.mock.calls.join(''));
    expect(payload.project_settings).toEqual(
      expect.objectContaining({
        status: 'invalid_settings_json',
        settingsJsonPath: path.join(tempDir, '.project', 'settings.json'),
      })
    );
  });

  test('doctor guides unbound directories to init when PAT is missing', async () => {
    await runMakerCli(['doctor', '--target-dir', tempDir, '--env', 'rnd']);

    const output = stdoutSpy.mock.calls.join('');
    expect(output).toContain('- next_step: taptap-maker init');
    expect(output).not.toContain('- next_auth_step: taptap-maker login');
  });

  test('doctor reports that active client tool visibility was not checked', async () => {
    saveProjectConfig(tempDir, {
      project_id: 'app-1',
      project_name: 'App One',
      user_id: 'user-1',
      env: 'rnd',
    });

    await runMakerCli(['doctor', '--target-dir', tempDir, '--env', 'rnd']);

    const output = stdoutSpy.mock.calls.join('');
    expect(output).toContain('Doctor execution context');
    expect(output).toContain('- active_client_session: not_checked');
    expect(output).toContain('- tools_visibility: not_checked');
    expect(output).toContain('doctor cannot inspect the active AI client');
  });

  test('doctor hides WorkBuddy trust guidance when WorkBuddy is not detected', async () => {
    await runMakerCli(['doctor', '--target-dir', tempDir, '--env', 'rnd']);

    const output = stdoutSpy.mock.calls.join('');
    expect(output).not.toContain('WorkBuddy MCP trust');
    expect(output).not.toContain('Open WorkBuddy MCP settings');
  });

  test('doctor never reports WorkBuddy trust from home-directory presence', async () => {
    fs.mkdirSync(path.join(tempDir, '.workbuddy'), { recursive: true });

    await runMakerCli(['doctor', '--target-dir', tempDir, '--env', 'rnd', '--json']);

    const payload = JSON.parse(stdoutSpy.mock.calls.join(''));
    expect(payload).not.toHaveProperty('workbuddy_trust');
  });

  test('explicit WorkBuddy install retains trust guidance', async () => {
    fs.mkdirSync(path.join(tempDir, '.workbuddy'), { recursive: true });

    await runMakerCli(['mcp', 'install', '--ide', 'workbuddy', '--env', 'rnd', '--json']);

    const payloads = JSON.parse(stdoutSpy.mock.calls.join(''));
    expect(payloads).toEqual([
      expect.objectContaining({
        ide: 'workbuddy',
        ok: true,
        message: expect.stringContaining('WorkBuddy MCP trust'),
      }),
    ]);
  });

  test('doctor warns when the AI pwd differs from the Maker project directory', async () => {
    saveProjectConfig(tempDir, {
      project_id: 'app-1',
      project_name: 'App One',
      user_id: 'user-1',
      env: 'rnd',
    });

    await runMakerCli(['doctor', '--target-dir', tempDir, '--env', 'rnd']);

    const output = stdoutSpy.mock.calls.join('');
    expect(output).toContain('Doctor execution context');
    expect(output).toContain('- doctor_cwd_alignment: different_from_target');
    expect(output).toContain(`- target_dir: ${tempDir}`);
    expect(output).toContain(`- doctor_cwd: ${process.cwd()}`);
    expect(output).not.toContain('Run the AI client from the Maker project directory');
  });

  test('doctor reports orphan maker proxy processes', async () => {
    spawnSyncMock.mockImplementation((command, args) => {
      if (command === 'ps' && Array.isArray(args) && args.includes('-axo')) {
        return {
          status: 0,
          stdout: [
            '  PID  PPID  %CPU     ELAPSED COMMAND',
            '12345     1  46.0  6-01:02:03 node dist/maker.js __maker-proxy',
            '22345     1   0.1     01:02:03 taptap-maker logs watch --target-dir /tmp/game',
          ].join('\n'),
          stderr: '',
        } as ReturnType<typeof spawnSync>;
      }
      return { status: 0, stdout: 'help output', stderr: '' } as ReturnType<typeof spawnSync>;
    });

    await runMakerCli(['doctor', '--target-dir', tempDir, '--env', 'rnd']);

    const output = stdoutSpy.mock.calls.join('');
    expect(output).toContain('Maker orphan process check');
    expect(output).toContain('- pid: 12345 ppid: 1 cpu: 46.0 elapsed: 6-01:02:03');
    expect(output).not.toContain('22345');
    expect(output).toContain('- action: safe_to_kill_orphan_maker_processes');
  });

  test('subcommand --help prints usage instead of running the command', async () => {
    await runMakerCli(['init', '--help']);

    const output = stdoutSpy.mock.calls.join('');
    expect(output).toContain('Usage:');
    expect(listMakerProjects).not.toHaveBeenCalled();
  });

  test('subcommand help documents the verified Windows Node/npm launcher', async () => {
    await runMakerCli(['mcp', 'verify', '--help']);

    const output = stdoutSpy.mock.calls.join('');
    expect(output).toContain('absolute node.exe + npm-cli.js');
    expect(output).not.toContain('wrap npx.cmd with cmd.exe');
    expect(output).not.toContain('command array with npx.cmd');
  });

  test('help presents automatic IDE detection instead of per-IDE install arguments', async () => {
    await runMakerCli(['upgrade', '--help']);

    const output = stdoutSpy.mock.calls.join('');
    expect(output).toContain('taptap-maker install [--launcher self|npx] [--json]');
    expect(output).toContain('Automatically detects supported installed IDEs');
    expect(output).not.toContain('install [--ide');
    expect(output).not.toContain('upgrade [--ide');

    const entryHelp = fs.readFileSync(path.resolve('src/maker/index.ts'), 'utf8');
    expect(entryHelp).not.toContain('install [--ide');
    expect(entryHelp).not.toContain('upgrade [--ide');
  });

  test('subcommand -h prints usage instead of running the command', async () => {
    await runMakerCli(['doctor', '-h']);

    const output = stdoutSpy.mock.calls.join('');
    expect(output).toContain('Usage:');
    expect(output).not.toContain('TapTap Maker doctor');
  });

  test('doctor reports check_failed when the process scan cannot run', async () => {
    spawnSyncMock.mockImplementation((command, args) => {
      if (command === 'ps' && Array.isArray(args) && args.includes('-axo')) {
        return { status: 1, stdout: '', stderr: 'ps failed' } as ReturnType<typeof spawnSync>;
      }
      return { status: 0, stdout: 'help output', stderr: '' } as ReturnType<typeof spawnSync>;
    });

    await runMakerCli(['doctor', '--target-dir', tempDir, '--env', 'rnd']);

    const output = stdoutSpy.mock.calls.join('');
    expect(output).toContain('Maker orphan process check');
    expect(output).toContain('- orphan_processes: check_failed');
  });

  test('init selection index follows the recently active display order', async () => {
    jest.mocked(listMakerProjects).mockResolvedValueOnce([
      {
        id: 'older-app',
        name: 'Older App',
        lastConversationAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'recent-app',
        name: 'Recent App',
        lastConversationAt: '2026-02-01T00:00:00.000Z',
      },
    ]);
    Object.defineProperty(process.stdin, 'isTTY', { configurable: true, value: true });
    const close = jest.fn();
    const createInterfaceSpy = jest.spyOn(readline, 'createInterface').mockReturnValue({
      question: jest.fn(async () => '1'),
      close,
    } as unknown as readline.Interface);

    try {
      await runMakerCli([
        'init',
        '--target-dir',
        tempDir,
        '--skip-mcp-install',
        '--pat',
        'secret-maker-token',
      ]);
    } finally {
      createInterfaceSpy.mockRestore();
    }

    expect(cloneMakerProject).toHaveBeenCalledWith(
      expect.objectContaining({
        appId: 'recent-app',
        targetDir: tempDir,
      })
    );
    expect(close).toHaveBeenCalled();
  });

  test('init selection prompt strongly advertises the create project option', async () => {
    jest.mocked(listMakerProjects).mockResolvedValueOnce([
      {
        id: 'app-1',
        name: 'App One',
        lastConversationAt: '2026-02-01T00:00:00.000Z',
      },
    ]);
    Object.defineProperty(process.stdin, 'isTTY', { configurable: true, value: true });
    const prompts: string[] = [];
    const close = jest.fn();
    const createInterfaceSpy = jest.spyOn(readline, 'createInterface').mockReturnValue({
      question: jest.fn(async (prompt: string) => {
        prompts.push(prompt);
        return '1';
      }),
      close,
    } as unknown as readline.Interface);

    try {
      await runMakerCli([
        'init',
        '--target-dir',
        tempDir,
        '--skip-mcp-install',
        '--pat',
        'secret-maker-token',
      ]);
    } finally {
      createInterfaceSpy.mockRestore();
    }

    expect(prompts[0]).toContain('0');
    expect(prompts[0]).toContain('new');
    expect(prompts[0]).toContain('创建新项目');
    expect(prompts[0]).toContain('Create a new Maker project');
    expect(close).toHaveBeenCalled();
  });

  test('init expands hidden apps via "all" before selecting by index', async () => {
    jest.mocked(listMakerProjects).mockResolvedValueOnce(
      Array.from({ length: 42 }, (_, index) => ({
        id: `app-${index + 1}`,
        name: `App ${index + 1}`,
        lastConversationAt: new Date(Date.UTC(2026, 0, index + 1)).toISOString(),
      }))
    );
    Object.defineProperty(process.stdin, 'isTTY', { configurable: true, value: true });
    const answers = ['all', '41'];
    const close = jest.fn();
    const createInterfaceSpy = jest.spyOn(readline, 'createInterface').mockImplementation(
      () =>
        ({
          question: jest.fn(async () => answers.shift() || '1'),
          close,
        }) as unknown as readline.Interface
    );

    try {
      await runMakerCli([
        'init',
        '--target-dir',
        tempDir,
        '--skip-mcp-install',
        '--pat',
        'secret-maker-token',
      ]);
    } finally {
      createInterfaceSpy.mockRestore();
    }

    expect(cloneMakerProject).toHaveBeenCalledWith(
      expect.objectContaining({
        appId: 'app-2',
        targetDir: tempDir,
      })
    );
    expect(close).toHaveBeenCalledTimes(2);
  });

  test('pat set warns when PAT is passed as a positional argument', async () => {
    await runMakerCli(['pat', 'set', 'secret-maker-token']);

    expect(stderrSpy.mock.calls.join('')).toContain('exposes it via ps/shell history');
    expect(requestTapAuthWithPat).toHaveBeenCalledWith('secret-maker-token', 'production');
  });

  test('login exchanges TapTap token in the selected environment', async () => {
    await runMakerCli(['login', '--env', 'rnd']);

    expect(loginWithCliAuthCode).toHaveBeenCalledWith(
      expect.objectContaining({
        env: 'rnd',
      })
    );
    expect(requestTapAuthWithPat).toHaveBeenCalledWith('browser-maker-pat', 'rnd');
  });

  test('apps warns when PAT is passed with --pat', async () => {
    await runMakerCli(['apps', '--pat', 'secret-maker-token', '--json']);

    expect(stderrSpy.mock.calls.join('')).toContain('exposes it via ps/shell history');
    expect(listMakerProjects).toHaveBeenCalledWith({ pat: 'secret-maker-token' });
  });

  test('apps PAT validation failures guide CLI login', async () => {
    jest
      .mocked(listMakerProjects)
      .mockRejectedValueOnce(
        new Error('Maker project list failed: HTTP 401 {"code":"PAT_INVALID"}')
      );

    await expect(runMakerCli(['apps', '--pat', 'invalid-maker-token'])).rejects.toThrow(
      'taptap-maker login'
    );
  });

  test('apps rejects removed --limit / --offset with a guidance error', async () => {
    await expect(runMakerCli(['apps', '--offset', '40', '--limit', '40'])).rejects.toThrow(
      /no longer supports --limit \/ --offset/
    );
    expect(listMakerProjects).not.toHaveBeenCalled();
  });

  test('pat set can read PAT from stdin without argv warning', async () => {
    const readFileSyncSpy = jest
      .spyOn(fs, 'readFileSync')
      .mockReturnValueOnce('stdin-maker-token\n');

    try {
      await runMakerCli(['pat', 'set', '--pat-stdin', '--env', 'rnd']);
    } finally {
      readFileSyncSpy.mockRestore();
    }

    expect(stderrSpy.mock.calls.join('')).not.toContain('exposes it via ps/shell history');
    expect(requestTapAuthWithPat).toHaveBeenCalledWith('stdin-maker-token', 'rnd');
  });

  test('pat set uses CLI login when no PAT is provided', async () => {
    await runMakerCli(['pat', 'set']);

    expect(cliLoginMock).toHaveBeenCalledWith(
      expect.objectContaining({
        env: 'production',
      })
    );
    expect(requestTapAuthWithPat).toHaveBeenCalledWith('browser-maker-pat', 'production');
    expect(stdoutSpy.mock.calls.join('')).toContain('Maker PAT and TapTap token saved');
  });

  test('init uses CLI login when no cached PAT exists', async () => {
    await runMakerCli(['init', '--app-id', 'app-1', '--target-dir', tempDir, '--skip-mcp-install']);

    expect(cliLoginMock).toHaveBeenCalledWith(
      expect.objectContaining({
        env: 'production',
      })
    );
    expect(requestTapAuthWithPat).toHaveBeenCalledWith('browser-maker-pat', 'production');
    expect(listMakerProjects).toHaveBeenCalledWith({ pat: 'browser-maker-pat' });
    expect(cloneMakerProject).toHaveBeenCalledWith(
      expect.objectContaining({
        pat: 'browser-maker-pat',
      })
    );
  });

  test('pat set validation failures guide CLI login', async () => {
    jest
      .mocked(requestTapAuthWithPat)
      .mockRejectedValueOnce(
        new Error('TapTap token request failed: HTTP 401 {"code":"PAT_INVALID"}')
      );

    await expect(runMakerCli(['pat', 'set', '--pat', 'invalid-maker-token'])).rejects.toThrow(
      'taptap-maker login'
    );
  });

  test('mcp verify checks the stable self launcher through MCP by default', async () => {
    await runMakerCli(['mcp', 'verify', '--json']);

    expect(verifyMakerMcpLauncherMock).toHaveBeenCalledWith(expectedSelfLaunch(), { env: {} });
    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toEqual(
      expect.objectContaining({
        mode: 'self',
        command: expect.stringContaining('mcp-runtime'),
        stage: 'tools_list',
        ok: true,
      })
    );
  });

  test('mcp report returns a non-fatal manual fallback when GitHub submission is unavailable', async () => {
    const stdinIterator = jest.spyOn(process.stdin, Symbol.asyncIterator).mockImplementation(() =>
      (async function* () {
        yield JSON.stringify({
          summary: 'MCP launcher unavailable',
          error_message: 'tools/list failed with connection closed',
        });
      })()
    );
    try {
      await runMakerCli([
        'mcp',
        'report',
        '--ide',
        'workbuddy',
        '--target-dir',
        tempDir,
        '--context-stdin',
        '--consent',
        '--json',
      ]);
    } finally {
      stdinIterator.mockRestore();
    }

    const payload = JSON.parse(String(stdoutSpy.mock.calls[0][0]));
    expect(payload).toEqual(
      expect.objectContaining({
        status: 'manual_required',
        issue_url: 'https://github.com/taptap/instant-games-open-mcp/issues/new',
        title: '[Maker MCP] MCP launcher unavailable',
        body: expect.stringContaining('Maker MCP 本地诊断'),
      })
    );
    expect(payload.body).toContain('workbuddy');
    expect(process.exitCode).toBeUndefined();
    expect(verifyMakerMcpLauncherMock).toHaveBeenCalledWith(expectedSelfLaunch(), { env: {} });
    expect(spawnSyncMock).toHaveBeenCalledWith(
      'gh',
      expect.arrayContaining(['issue', 'create', '--body-file', '-']),
      expect.objectContaining({
        shell: false,
        timeout: 15_000,
        env: expect.objectContaining({ GH_PROMPT_DISABLED: '1' }),
      })
    );
  });

  test('mcp report rejects empty context before collecting diagnostics or submitting', async () => {
    await runMakerCli([
      'mcp',
      'report',
      '--ide',
      'workbuddy',
      '--target-dir',
      tempDir,
      '--consent',
      '--json',
    ]);

    const payload = JSON.parse(String(stdoutSpy.mock.calls[0][0]));
    expect(payload).toEqual(
      expect.objectContaining({
        status: 'invalid_context',
        reason: expect.stringContaining('error_code'),
      })
    );
    expect(verifyMakerMcpLauncherMock).not.toHaveBeenCalled();
    expect(spawnSyncMock).not.toHaveBeenCalledWith('gh', expect.any(Array), expect.any(Object));
  });

  test('console reports reuse submission without launching another MCP verification', async () => {
    const iterator = jest.spyOn(process.stdin, Symbol.asyncIterator).mockImplementation(() =>
      (async function* () {
        yield JSON.stringify({
          source: 'console',
          category: 'runtime',
          summary: 'Preview timeout',
          error_message: 'TIMEOUT: supervisor',
        });
      })()
    );
    try {
      await runMakerCli([
        'mcp',
        'report',
        '--target-dir',
        tempDir,
        '--context-stdin',
        '--consent',
        '--json',
      ]);
    } finally {
      iterator.mockRestore();
    }
    const result = JSON.parse(String(stdoutSpy.mock.calls[0][0]));
    expect(result.title).toBe('[UrhoX Runtime] Preview timeout');
    expect(verifyMakerMcpLauncherMock).not.toHaveBeenCalled();
    expect(result.body).toContain('not_applicable');
  });
  test('mcp report never starts GitHub submission without explicit consent', async () => {
    const stdinIterator = jest.spyOn(process.stdin, Symbol.asyncIterator).mockImplementation(() =>
      (async function* () {
        yield JSON.stringify({ summary: 'Consent check', error_code: 401 });
      })()
    );
    try {
      await runMakerCli([
        'mcp',
        'report',
        '--ide',
        'workbuddy',
        '--target-dir',
        tempDir,
        '--context-stdin',
        '--json',
      ]);
    } finally {
      stdinIterator.mockRestore();
    }

    const payload = JSON.parse(String(stdoutSpy.mock.calls[0][0]));
    expect(payload.status).toBe('consent_required');
    expect(spawnSyncMock).not.toHaveBeenCalledWith('gh', expect.any(Array), expect.any(Object));
    expect(process.exitCode).toBeUndefined();
  });

  test('help documents consent-gated Maker MCP issue reporting', async () => {
    await runMakerCli(['help']);

    const output = stdoutSpy.mock.calls.join('');
    expect(output).toContain('taptap-maker mcp report');
    expect(output).toContain('--context-stdin');
    expect(output).toContain('--consent');
    expect(output).toContain('Run only after the user agrees to submit');
  });

  test('mcp package override is no longer supported', async () => {
    await expect(runMakerCli(['mcp', 'verify', '--package', 'custom-package'])).rejects.toThrow(
      '@taptap/maker'
    );
  });

  test('help documents the local runtime log watcher command', async () => {
    await runMakerCli(['help']);

    expect(stdoutSpy.mock.calls.join('')).toContain('taptap-maker logs watch');
    expect(stdoutSpy.mock.calls.join('')).toContain('--interval 5s');
    expect(stdoutSpy.mock.calls.join('')).toContain('--reset');
  });

  test('help does not expose internal environment selection', async () => {
    await runMakerCli(['help']);

    expect(stdoutSpy.mock.calls.join('')).not.toMatch(/\brnd\b|TAPTAP_MCP_ENV|--env/iu);
  });

  test('help documents Python runtime commands', async () => {
    await runMakerCli(['help']);

    const output = stdoutSpy.mock.calls.join('');
    expect(output).toContain('taptap-maker python doctor');
    expect(output).toContain('taptap-maker python setup');
    expect(output).toContain('taptap-maker python path');
    expect(output).toContain('taptap-maker lua-lsp doctor');
    expect(output).toContain('taptap-maker lua-lsp setup');
  });

  test('help documents the standard init flow before create-specific flags', async () => {
    await runMakerCli(['help']);

    const output = stdoutSpy.mock.calls.join('');
    expect(output).toContain('Standard init/clone/download flow: run `taptap-maker init`');
    expect(output).toContain('Create-new-project flow: add `--create --name NAME`');
    expect(output).toContain('only when the user');
    expect(output).toContain('clearly asks to create a new Maker project');
    expect(output.indexOf('Standard init/clone/download flow')).toBeLessThan(
      output.indexOf('Create-new-project flow')
    );
  });

  test('python doctor json reports missing Python without failing the CLI', async () => {
    spawnSyncMock.mockImplementation((command) => {
      if (command === 'python3' || command === 'python') {
        return { status: 1, stdout: '', stderr: 'not found' } as ReturnType<typeof spawnSync>;
      }
      return { status: 1, stdout: '', stderr: 'not found' } as ReturnType<typeof spawnSync>;
    });

    await runMakerCli(['python', 'doctor', '--json']);

    const payload = JSON.parse(String(stdoutSpy.mock.calls[0][0]));
    expect(payload).toEqual(
      expect.objectContaining({
        ready: false,
        status: 'missing',
        setupCommand: 'taptap-maker python setup',
      })
    );
  });

  test('python path json reports missing runtime as structured JSON', async () => {
    spawnSyncMock.mockImplementation((command) => {
      if (command === 'python3' || command === 'python') {
        return { status: 1, stdout: '', stderr: 'not found' } as ReturnType<typeof spawnSync>;
      }
      return { status: 1, stdout: '', stderr: 'not found' } as ReturnType<typeof spawnSync>;
    });

    await runMakerCli(['python', 'path', '--json']);

    const payload = JSON.parse(String(stdoutSpy.mock.calls[0][0]));
    expect(payload).toEqual(
      expect.objectContaining({
        ready: false,
        status: 'missing',
        nextAction: expect.stringContaining('taptap-maker python setup'),
      })
    );
  });

  test('python setup warns before using the official uv installer', async () => {
    process.env.TAPTAP_MAKER_PYTHON_BIN = '/opt/maker-python/bin/python3';
    spawnSyncMock.mockImplementation((command, args) => {
      if (command === '/opt/maker-python/bin/python3' && args.includes('-c')) {
        return {
          status: 0,
          stdout: JSON.stringify({
            executable: '/opt/maker-python/bin/python3',
            version: '3.12.11',
          }),
          stderr: '',
        } as ReturnType<typeof spawnSync>;
      }
      if (command === '/opt/maker-python/bin/python3' && args.join(' ') === '-m pip --version') {
        return {
          status: 0,
          stdout: 'pip 25.1 from /opt/maker-python/lib/python3.12/site-packages/pip\n',
          stderr: '',
        } as ReturnType<typeof spawnSync>;
      }
      return { status: 1, stdout: '', stderr: 'not found' } as ReturnType<typeof spawnSync>;
    });

    await runMakerCli(['python', 'setup']);

    expect(stderrSpy.mock.calls.join('')).toContain(
      'may download and run the official uv installer from https://astral.sh'
    );
  });

  test('lua-lsp setup installs maker-lua-lsp for Codex Cursor and Claude', async () => {
    process.env.TAPTAP_MAKER_PYTHON_BIN = '/opt/maker-python/bin/python3';
    const venvDir = path.join(tempDir, 'maker-home', 'lua-lsp-venv');
    const venvPython = path.join(venvDir, 'bin', 'python');
    const scriptsDir = path.join(venvDir, 'bin');
    const lspCommand = path.join(scriptsDir, 'maker-lua-lsp');
    spawnSyncMock.mockImplementation((command, args) => {
      if (command === '/opt/maker-python/bin/python3' && args.includes('-c')) {
        return {
          status: 0,
          stdout: JSON.stringify({
            executable: '/opt/maker-python/bin/python3',
            version: '3.12.11',
          }),
          stderr: '',
        } as ReturnType<typeof spawnSync>;
      }
      if (command === '/opt/maker-python/bin/python3' && args.join(' ') === '-m pip --version') {
        return { status: 0, stdout: 'pip 25.1\n', stderr: '' } as ReturnType<typeof spawnSync>;
      }
      if (command === '/opt/maker-python/bin/python3' && args.join(' ') === `-m venv ${venvDir}`) {
        fs.mkdirSync(scriptsDir, { recursive: true });
        fs.writeFileSync(venvPython, '');
        fs.writeFileSync(lspCommand, '');
        return { status: 0, stdout: 'created venv\n', stderr: '' } as ReturnType<typeof spawnSync>;
      }
      if (command === venvPython && args.join(' ') === '-m pip install --upgrade maker-lua-lsp') {
        return { status: 0, stdout: 'installed\n', stderr: '' } as ReturnType<typeof spawnSync>;
      }
      if (command === venvPython && args.includes('-c')) {
        return { status: 0, stdout: `${scriptsDir}\n`, stderr: '' } as ReturnType<typeof spawnSync>;
      }
      if (command === lspCommand && args.join(' ') === 'install --ide codex,cursor,claude') {
        return { status: 0, stdout: 'configured\n', stderr: '' } as ReturnType<typeof spawnSync>;
      }
      if (command === lspCommand && args[0] === '--version') {
        return { status: 0, stdout: 'maker-lua-lsp 1.0.0\n', stderr: '' } as ReturnType<
          typeof spawnSync
        >;
      }
      return { status: 1, stdout: '', stderr: 'not found' } as ReturnType<typeof spawnSync>;
    });

    await runMakerCli(['lua-lsp', 'setup', '--json']);

    const payload = JSON.parse(stdoutSpy.mock.calls.at(-1)?.[0] as string);
    expect(payload.environment).toEqual(
      expect.objectContaining({
        ready: true,
        status: 'ready',
        command: lspCommand,
      })
    );
    expect(spawnSyncMock).toHaveBeenCalledWith(
      '/opt/maker-python/bin/python3',
      ['-m', 'venv', venvDir],
      expect.any(Object)
    );
    expect(spawnSyncMock).toHaveBeenCalledWith(
      venvPython,
      ['-m', 'pip', 'install', '--upgrade', 'maker-lua-lsp'],
      expect.any(Object)
    );
    expect(spawnSyncMock).toHaveBeenCalledWith(
      lspCommand,
      ['install', '--ide', 'codex,cursor,claude'],
      expect.any(Object)
    );
  });

  test('python setup includes non-blocking Lua LSP setup result', async () => {
    process.env.TAPTAP_MAKER_PYTHON_BIN = '/opt/maker-python/bin/python3';
    const venvDir = path.join(tempDir, 'maker-home', 'lua-lsp-venv');
    const venvPython = path.join(venvDir, 'bin', 'python');
    spawnSyncMock.mockImplementation((command, args) => {
      if (command === '/opt/maker-python/bin/python3' && args.includes('-c')) {
        return {
          status: 0,
          stdout: JSON.stringify({
            executable: '/opt/maker-python/bin/python3',
            version: '3.12.11',
          }),
          stderr: '',
        } as ReturnType<typeof spawnSync>;
      }
      if (command === '/opt/maker-python/bin/python3' && args.join(' ') === '-m pip --version') {
        return { status: 0, stdout: 'pip 25.1\n', stderr: '' } as ReturnType<typeof spawnSync>;
      }
      if (command === '/opt/maker-python/bin/python3' && args.join(' ') === `-m venv ${venvDir}`) {
        fs.mkdirSync(path.dirname(venvPython), { recursive: true });
        fs.writeFileSync(venvPython, '');
        return { status: 0, stdout: 'created venv\n', stderr: '' } as ReturnType<typeof spawnSync>;
      }
      if (command === venvPython && args.join(' ') === '-m pip install --upgrade maker-lua-lsp') {
        return { status: 1, stdout: '', stderr: 'lsp package failed' } as ReturnType<
          typeof spawnSync
        >;
      }
      return { status: 1, stdout: '', stderr: 'not found' } as ReturnType<typeof spawnSync>;
    });

    await runMakerCli(['python', 'setup', '--json']);

    const payload = JSON.parse(stdoutSpy.mock.calls.at(-1)?.[0] as string);
    expect(payload.environment).toEqual(expect.objectContaining({ ready: true }));
    expect(payload.luaLsp.environment).toEqual(
      expect.objectContaining({
        ready: false,
        status: 'setup_failed',
        error: expect.stringContaining('lsp package failed'),
      })
    );
  });

  test('python path prints only the trusted Python executable path', async () => {
    process.env.TAPTAP_MAKER_PYTHON_BIN = '/opt/maker-python/bin/python3';
    spawnSyncMock.mockImplementation((command, args) => {
      if (command === '/opt/maker-python/bin/python3' && args.includes('-c')) {
        return {
          status: 0,
          stdout: JSON.stringify({
            executable: '/opt/maker-python/bin/python3',
            version: '3.13.3',
          }),
          stderr: '',
        } as ReturnType<typeof spawnSync>;
      }
      if (command === '/opt/maker-python/bin/python3' && args.join(' ') === '-m pip --version') {
        return {
          status: 0,
          stdout: 'pip 25.1 from /opt/maker-python/lib/python3.13/site-packages/pip\n',
          stderr: '',
        } as ReturnType<typeof spawnSync>;
      }
      return { status: 1, stdout: '', stderr: 'not found' } as ReturnType<typeof spawnSync>;
    });

    await runMakerCli(['python', 'path']);

    expect(stdoutSpy.mock.calls.join('')).toBe('/opt/maker-python/bin/python3\n');
  });

  test('mcp verify explains initialize failure before Maker MCP tools are available', async () => {
    verifyMakerMcpLauncherMock.mockResolvedValueOnce({
      ok: false,
      stage: 'initialize',
      launcherKind: expectedSelfLaunch().kind,
      command: expectedSelfLaunch().commandAndArgs.join(' '),
      toolNames: [],
      error: 'MCP error -32000: Connection closed',
      failureType: 'protocol_error',
    });

    await runMakerCli(['mcp', 'verify']);

    const output = stdoutSpy.mock.calls.join('');
    expect(output).toContain('MCP config command check failed before Maker MCP started');
    expect(output).toContain('- failure_type: protocol_error');
    expect(output).toContain('local Node and stdio MCP connectivity check');
    expect(output).toContain('Run the command above directly');
    expect(process.exitCode).toBe(1);
  });

  test('mcp verify json classifies launcher failure without treating tools as available', async () => {
    verifyMakerMcpLauncherMock.mockResolvedValueOnce({
      ok: false,
      stage: 'initialize',
      launcherKind: expectedSelfLaunch().kind,
      command: expectedSelfLaunch().commandAndArgs.join(' '),
      toolNames: [],
      stderr: 'npm error network timeout',
      error: 'MCP error -32000: Connection closed',
      failureType: 'protocol_error',
    });

    await runMakerCli(['mcp', 'verify', '--json']);

    expect(JSON.parse(String(stdoutSpy.mock.calls[0][0]))).toEqual(
      expect.objectContaining({
        ok: false,
        stage: 'initialize',
        failure_type: 'protocol_error',
        is_maker_mcp_started: false,
        stderr: 'npm error network timeout',
      })
    );
    expect(process.exitCode).toBe(1);
  });

  test('mcp verify reports tools/list validation failure after Maker MCP starts', async () => {
    verifyMakerMcpLauncherMock.mockResolvedValueOnce({
      ok: false,
      stage: 'tools_list',
      launcherKind: expectedSelfLaunch().kind,
      command: expectedSelfLaunch().commandAndArgs.join(' '),
      toolNames: [],
      error: 'MCP tools/list did not include maker_status_lite.',
      failureType: 'missing_required_tool',
    });

    await runMakerCli(['mcp', 'verify']);

    const output = stdoutSpy.mock.calls.join('');
    expect(output).toContain('Maker MCP started but tools/list validation failed');
    expect(output).not.toContain('failed before Maker MCP started');
    expect(process.exitCode).toBe(1);
  });

  test('unknown command errors do not include raw argv tokens', async () => {
    await expect(runMakerCli(['pat', 'secret-maker-token'])).rejects.toThrow(
      'Unknown taptap-maker command: pat <redacted>'
    );
    await expect(runMakerCli(['pat', 'secret-maker-token'])).rejects.not.toThrow(
      'secret-maker-token'
    );
  });

  test('interactive PAT prompt does not use masking implementation', () => {
    const commandSource = fs.readFileSync(
      path.join(process.cwd(), 'src', 'maker', 'cli', 'commands.ts'),
      'utf8'
    );

    expect(commandSource).not.toContain('mask: true');
    expect(commandSource).not.toContain('createMaskedPromptOutput');
  });

  describe('init pre-pull cloud workspace check', () => {
    const savedFetch = global.fetch;
    const savedApiBase = process.env.TAPTAP_MAKER_API_BASE;

    afterEach(() => {
      global.fetch = savedFetch;
      if (savedApiBase === undefined) delete process.env.TAPTAP_MAKER_API_BASE;
      else process.env.TAPTAP_MAKER_API_BASE = savedApiBase;
    });

    function mockCloudEndpoints(options: {
      files: Array<{ path: string; indexStatus: string; worktreeStatus: string }>;
      head?: string;
      commitSha?: string;
      patch?: string;
    }) {
      process.env.TAPTAP_MAKER_API_BASE = 'https://maker.example.test/api/v1';
      const calls: string[] = [];
      global.fetch = jest.fn(async (input: string | URL | Request) => {
        const url = new URL(String(input));
        const action = url.pathname.split('/').pop()!;
        calls.push(action);
        const json = (status: number, body: unknown) =>
          new Response(JSON.stringify(body), {
            status,
            headers: { 'Content-Type': 'application/json' },
          });
        if (action === 'status') {
          return json(200, {
            gitMode: 'standard',
            branch: 'main',
            head: options.head || 'aaaaaaa111111111111111111111111111111111',
            clean: options.files.length === 0,
            files: options.files,
          });
        }
        if (action === 'diff') {
          return json(200, {
            patch: options.patch || 'diff --git a/scripts/a.lua b/scripts/a.lua\n+new\n',
            staged: false,
          });
        }
        if (action === 'commit') {
          return json(200, {
            status: 'committed',
            commitSha: options.commitSha || 'bbbbbbb222222222222222222222222222222222',
            changedFiles: options.files.length,
          });
        }
        throw new Error(`Unexpected fetch: ${url}`);
      }) as unknown as typeof fetch;
      return calls;
    }

    function parseJsonLines(): Array<Record<string, unknown>> {
      return stdoutSpy.mock.calls
        .map((call) => String(call[0]))
        .join('')
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as Record<string, unknown>);
    }

    test('init pauses with 3 choices before cloning when cloud workspace is dirty', async () => {
      mockCloudEndpoints({
        files: [
          { path: 'scripts/weapons.lua', indexStatus: ' ', worktreeStatus: 'M' },
          { path: 'scripts/sword.lua', indexStatus: '?', worktreeStatus: '?' },
        ],
      });

      await runMakerCli([
        'init',
        '--json',
        '--skip-confirm',
        '--app-id',
        'app-1',
        '--target-dir',
        tempDir,
        '--skip-mcp-install',
        '--pat',
        'valid-maker-token',
      ]);

      expect(process.exitCode).toBe(1);
      expect(cloneMakerProject).not.toHaveBeenCalled();
      expect(loadProjectConfig(tempDir)).toBeNull();
      const events = parseJsonLines();
      const detected = events.find((e) => e.step === 'cloud_changes_detected');
      expect(detected).toBeDefined();
      const data = detected!.data as { options: Array<{ id: string }>; file_summary: string[] };
      expect(data.options.map((o) => o.id)).toEqual([
        'commit_then_pull',
        'pull_committed_only',
        'view_diff',
      ]);
      expect(data.file_summary).toContain(' M scripts/weapons.lua');
      expect(data.file_summary).toContain('?? scripts/sword.lua');
    });

    test('init --cloud-changes diff returns cloud diff without cloning', async () => {
      const calls = mockCloudEndpoints({
        files: [
          { path: 'scripts/weapons.lua', indexStatus: ' ', worktreeStatus: 'M' },
          { path: 'scripts/sword.lua', indexStatus: '?', worktreeStatus: '?' },
        ],
        patch: 'diff --git a/scripts/weapons.lua b/scripts/weapons.lua\n+稚子之枪\n',
      });

      await runMakerCli([
        'init',
        '--json',
        '--skip-confirm',
        '--app-id',
        'app-1',
        '--target-dir',
        tempDir,
        '--cloud-changes',
        'diff',
        '--skip-mcp-install',
        '--pat',
        'valid-maker-token',
      ]);

      expect(calls).toEqual(['status', 'diff']);
      expect(cloneMakerProject).not.toHaveBeenCalled();
      const events = parseJsonLines();
      const diffEvent = events.find((e) => e.step === 'cloud_diff');
      expect(diffEvent).toBeDefined();
      expect((diffEvent!.data as { diff: { patch: string } }).diff.patch).toContain('稚子之枪');
      expect((diffEvent!.data as { untracked_files: string[] }).untracked_files).toEqual([
        'scripts/sword.lua',
      ]);
    });

    test('init --cloud-changes commit commits cloud edits then clones and reports sync_verification', async () => {
      const calls = mockCloudEndpoints({
        files: [{ path: 'scripts/weapons.lua', indexStatus: ' ', worktreeStatus: 'M' }],
        commitSha: 'ccccccc333333333333333333333333333333333',
      });
      jest.mocked(cloneMakerProject).mockResolvedValueOnce({
        appId: 'app-1',
        targetDir: tempDir,
        status: 'cloned',
        retriedWithNewPat: false,
        transientRetries: 0,
        warnings: [],
        branch: 'main',
        localHead: 'ccccccc333333333333333333333333333333333',
        remoteHead: 'ccccccc333333333333333333333333333333333',
        headMatchesRemote: true,
      });

      await runMakerCli([
        'init',
        '--json',
        '--skip-confirm',
        '--app-id',
        'app-1',
        '--target-dir',
        tempDir,
        '--cloud-changes',
        'commit',
        '--skip-mcp-install',
        '--pat',
        'valid-maker-token',
      ]);

      expect(calls).toEqual(['status', 'commit']);
      expect(cloneMakerProject).toHaveBeenCalledTimes(1);
      const events = parseJsonLines();
      const done = events.find((e) => e.step === 'done');
      expect(done).toBeDefined();
      const verification = (done!.data as { sync_verification: Record<string, unknown> })
        .sync_verification;
      expect(verification.cloud_workspace_status).toBe('committed_before_pull');
      expect(verification.cloud_commit_sha).toBe('ccccccc333333333333333333333333333333333');
      expect(verification.head_matches_remote).toBe(true);
    });

    test('init --cloud-changes committed-only clones committed HEAD and flags skipped cloud edits', async () => {
      const calls = mockCloudEndpoints({
        files: [{ path: 'scripts/sword.lua', indexStatus: '?', worktreeStatus: '?' }],
      });
      jest.mocked(cloneMakerProject).mockResolvedValueOnce({
        appId: 'app-1',
        targetDir: tempDir,
        status: 'cloned',
        retriedWithNewPat: false,
        transientRetries: 0,
        warnings: [],
        branch: 'main',
        localHead: 'aaaaaaa111111111111111111111111111111111',
        remoteHead: 'aaaaaaa111111111111111111111111111111111',
        headMatchesRemote: true,
      });

      await runMakerCli([
        'init',
        '--json',
        '--skip-confirm',
        '--app-id',
        'app-1',
        '--target-dir',
        tempDir,
        '--cloud-changes',
        'committed-only',
        '--skip-mcp-install',
        '--pat',
        'valid-maker-token',
      ]);

      expect(calls).toEqual(['status']);
      expect(cloneMakerProject).toHaveBeenCalledTimes(1);
      const events = parseJsonLines();
      const done = events.find((e) => e.step === 'done');
      expect(done).toBeDefined();
      expect(String(done!.message)).toContain('仅同步已提交版本');
      const verification = (done!.data as { sync_verification: Record<string, unknown> })
        .sync_verification;
      expect(verification.cloud_workspace_status).toBe('uncommitted_skipped');
      expect(verification.cloud_uncommitted_files).toEqual(['?? scripts/sword.lua']);
    });
  });
});
