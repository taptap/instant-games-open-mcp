/**
 * Comprehensive migration and upgrade verification for the final legacy
 * @taptap/maker release redirecting users to @taptap/maker-mcp and taptap/maker-mcp.
 *
 * Covers:
 * 1. Remote version policy migration & stale old-repo cache invalidation
 * 2. Workbench console version catalog & cross-platform self-runtime upgrade
 * 3. Direct CLI `taptap-maker upgrade` redirection on Windows (PowerShell / CMD
 *    safe direct node.exe + npm-cli.js launch), macOS, and Linux, plus extreme
 *    failure/output/path edge cases
 * 4. Public docs, bundled upgrade skill, npm package metadata (--provenance safe),
 *    and issue-report URL contracts
 */

import { spawn, spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { pathToFileURL } from 'node:url';
import {
  checkMakerPackageUpdate,
  decideMakerPackageUpdate,
  formatMakerPackageUpdateStatus,
  getMakerPackageUpdateStatus,
  PACKAGE_VERSION_CHECK_CACHE_FILE,
  type MakerPackageVersionPolicy,
} from '../maker/versionCheck';
import { ConsoleUpdates, fetchConsoleVersions, runConsoleUpgrade } from '../maker/console/updates';
import {
  runLegacyUpgradeRedirect,
  runMakerCli,
  shouldRedirectLegacyUpgrade,
} from '../maker/cli/commands';
import { resolveMakerMcpLauncher } from '../maker/cli/mcpLauncher';
import { submitMakerMcpIssue } from '../maker/cli/mcpIssueReport';
import { saveProjectConfig } from '../maker/storage';

jest.mock('node:child_process', () => {
  const actual = jest.requireActual<typeof import('node:child_process')>('node:child_process');
  return {
    ...actual,
    spawn: jest.fn(),
    spawnSync: jest.fn(),
  };
});

const NEW_POLICY_URL =
  'https://raw.githubusercontent.com/taptap/maker-mcp/main/config/maker-version-policy.json';
const OLD_POLICY_URL =
  'https://raw.githubusercontent.com/taptap/instant-games-open-mcp/main/config/maker-version-policy.json';
const NEW_REGISTRY_URL = 'https://registry.npmjs.org/@taptap%2fmaker-mcp';

function jsonResponse(payload: unknown, ok = true, status = 200): Response {
  return {
    ok,
    status,
    statusText: ok ? 'OK' : 'Error',
    json: async () => payload,
  } as Response;
}

describe('Final legacy @taptap/maker -> @taptap/maker-mcp upgrade migration', () => {
  const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!;
  const originalExecPath = Object.getOwnPropertyDescriptor(process, 'execPath')!;
  const originalMakerHome = process.env.TAPTAP_MAKER_HOME;
  const originalPolicyUrl = process.env.TAPTAP_MAKER_VERSION_POLICY_URL;
  const originalDistribution = process.env.TAPTAP_MAKER_DISTRIBUTION;
  const originalNpmExecPath = process.env.npm_execpath;
  const originalNoRedirect = process.env.TAPTAP_MAKER_UPGRADE_NO_REDIRECT;
  let tempDir: string;
  let makerHome: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-legacy-migration-'));
    makerHome = path.join(tempDir, 'maker-home');
    process.env.TAPTAP_MAKER_HOME = makerHome;
    delete process.env.TAPTAP_MAKER_VERSION_POLICY_URL;
    delete process.env.TAPTAP_MAKER_DISTRIBUTION;
    delete process.env.npm_execpath;
    delete process.env.TAPTAP_MAKER_UPGRADE_NO_REDIRECT;
    process.exitCode = undefined;
  });

  afterEach(() => {
    Object.defineProperty(process, 'platform', originalPlatform);
    Object.defineProperty(process, 'execPath', originalExecPath);
    restoreEnv('TAPTAP_MAKER_HOME', originalMakerHome);
    restoreEnv('TAPTAP_MAKER_VERSION_POLICY_URL', originalPolicyUrl);
    restoreEnv('TAPTAP_MAKER_DISTRIBUTION', originalDistribution);
    restoreEnv('npm_execpath', originalNpmExecPath);
    restoreEnv('TAPTAP_MAKER_UPGRADE_NO_REDIRECT', originalNoRedirect);
    process.exitCode = undefined;
    jest.restoreAllMocks();
    jest.mocked(spawn).mockReset();
    jest.mocked(spawnSync).mockReset();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  describe('1. Version policy migration & stale cache invalidation', () => {
    const newRepoPolicy: MakerPackageVersionPolicy = {
      schema_version: 1,
      latest: '1.0.0',
      latest_beta: '1.0.0-beta.2',
      minimum_supported: '1.0.0-beta.1',
      blacklist: [],
      message: 'TapTap Maker MCP has moved to @taptap/maker-mcp.',
      updated_at: '2026-12-23T12:36:47.000Z',
    };

    test('invalidates fresh cache written against old repo URL and upgrades 0.0.49 to @taptap/maker-mcp@1.0.0', async () => {
      const now = new Date('2026-12-24T01:00:00.000Z');
      fs.mkdirSync(makerHome, { recursive: true });
      fs.writeFileSync(
        path.join(makerHome, PACKAGE_VERSION_CHECK_CACHE_FILE),
        JSON.stringify({
          checked_at: '2026-12-24T00:30:00.000Z',
          policy_url: OLD_POLICY_URL,
          policy: {
            ...newRepoPolicy,
            latest: '0.0.49',
            latest_beta: '0.0.49-beta.1',
            minimum_supported: '0.0.40',
          },
          decision: {
            status: 'current',
            current_version: '0.0.49',
            target_version: '0.0.49',
            policy_url: OLD_POLICY_URL,
          },
        }),
        'utf8'
      );

      const fetchImpl = jest.fn<typeof fetch>(async () => jsonResponse(newRepoPolicy));
      const status = await getMakerPackageUpdateStatus({
        currentVersion: '0.0.49',
        fetchImpl,
        now,
      });

      expect(fetchImpl).toHaveBeenCalledTimes(1);
      expect(fetchImpl).toHaveBeenCalledWith(NEW_POLICY_URL, expect.any(Object));
      expect(status.status).toBe('required_upgrade');
      expect(status.reason).toBe('below_minimum_supported');
      expect(status.target_version).toBe('1.0.0');
      expect(status.policy_url).toBe(NEW_POLICY_URL);
      expect(status.next_action).toContain(
        'npx -y -p "@taptap/maker-mcp@1.0.0" taptap-maker upgrade --target-dir "<PROJECT_DIR>"'
      );

      const formatted = formatMakerPackageUpdateStatus(status);
      expect(formatted).toContain(`- policy_url: ${NEW_POLICY_URL}`);
      expect(formatted).toContain('"@taptap/maker-mcp@1.0.0"');
    });

    test.each([
      {
        label: 'optional stable update (minimum_supported <= 0.0.49)',
        current: '0.0.49',
        policy: { ...newRepoPolicy, minimum_supported: '0.0.48' },
        expectedStatus: 'update_available',
        expectedTarget: '1.0.0',
        expectedCmd: 'npx -y -p "@taptap/maker-mcp@1.0.0" taptap-maker upgrade',
      },
      {
        label: 'blacklisted legacy release',
        current: '0.0.49',
        policy: { ...newRepoPolicy, minimum_supported: '0.0.48', blacklist: ['0.0.49'] },
        expectedStatus: 'required_upgrade',
        expectedTarget: '1.0.0',
        expectedCmd: 'npx -y -p "@taptap/maker-mcp@1.0.0" taptap-maker upgrade',
      },
      {
        label: 'legacy beta user below minimum_supported',
        current: '0.0.49-beta.1',
        policy: newRepoPolicy,
        expectedStatus: 'required_upgrade',
        expectedTarget: '1.0.0-beta.2',
        expectedCmd: 'npx -y -p "@taptap/maker-mcp@1.0.0-beta.2" taptap-maker upgrade',
      },
      {
        label: 'legacy beta user when minimum_supported <= 0.0.49-beta.1',
        current: '0.0.49-beta.1',
        policy: { ...newRepoPolicy, minimum_supported: '0.0.40' },
        expectedStatus: 'required_upgrade',
        expectedTarget: '1.0.0-beta.2',
        expectedCmd: 'npx -y -p "@taptap/maker-mcp@1.0.0-beta.2" taptap-maker upgrade',
      },
    ])(
      'quotes @taptap/maker-mcp spec safely for PowerShell/CMD on $label',
      ({ current, policy, expectedStatus, expectedTarget, expectedCmd }) => {
        const decision = decideMakerPackageUpdate(current, policy);
        expect(decision.status).toBe(expectedStatus);
        expect(decision.target_version).toBe(expectedTarget);
        expect(decision.next_action).toContain(expectedCmd);
      }
    );

    test('fails gracefully to unavailable on network outage while recording new policy URL', async () => {
      const fetchImpl = jest.fn<typeof fetch>(async () => {
        throw new Error('connect ETIMEDOUT');
      });
      const status = await checkMakerPackageUpdate({
        currentVersion: '0.0.49',
        fetchImpl,
      });

      expect(status.status).toBe('unavailable');
      expect(status.policy_url).toBe(NEW_POLICY_URL);
      expect(status.error).toContain('ETIMEDOUT');
    });

    test.each(['codex_plugin', 'workbuddy_plugin', 'cindy_plugin'])(
      'keeps plugin distribution %s managed by plugin without npm update prompts',
      async (dist) => {
        process.env.TAPTAP_MAKER_DISTRIBUTION = dist;
        const fetchImpl = jest.fn<typeof fetch>();
        const status = await getMakerPackageUpdateStatus({
          currentVersion: '0.0.49',
          fetchImpl,
        });
        expect(status.status).toBe('managed_by_plugin');
        expect(fetchImpl).not.toHaveBeenCalled();
      }
    );
  });

  describe('2. Workbench console updater (@taptap/maker-mcp)', () => {
    test('fetches @taptap/maker-mcp catalog, excludes 0.0.0-stage, and flags 0.0.49 updateAvailable', async () => {
      const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
        jsonResponse({
          versions: {
            '0.0.0': {},
            '0.0.0-stage': {},
            '1.0.0-beta.1': {},
            '1.0.0-beta.2': {},
            '1.0.0': {},
            '1.0.1-beta.1': {},
          },
          'dist-tags': {
            latest: '1.0.0',
            beta: '1.0.1-beta.1',
          },
        })
      );

      const catalog = await fetchConsoleVersions();
      expect(fetchSpy).toHaveBeenCalledWith(NEW_REGISTRY_URL, expect.any(Object));
      expect(catalog).toEqual({
        latest: '1.0.0',
        beta: '1.0.1-beta.1',
        versions: ['1.0.1-beta.1', '1.0.0', '1.0.0-beta.2', '1.0.0-beta.1'],
      });

      const stableView = await new ConsoleUpdates('0.0.49', undefined, async () => catalog).list();
      expect(stableView.updateAvailable).toBe(true);
      expect(stableView.downgrades).toEqual([]);

      const betaView = await new ConsoleUpdates(
        '0.0.49-beta.1',
        undefined,
        async () => catalog
      ).list();
      expect(betaView.updateAvailable).toBe(true);
    });

    test('Windows console upgrade bypasses PowerShell/CMD via direct node.exe + npm-cli.js and verifies 1.0.0 runtime', async () => {
      const winNode = 'C:\\Program Files\\nodejs\\node.exe';
      const winNpmCli = 'C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npm-cli.js';
      Object.defineProperty(process, 'platform', { ...originalPlatform, value: 'win32' });
      Object.defineProperty(process, 'execPath', { ...originalExecPath, value: winNode });
      const existsSpy = jest.spyOn(fs, 'existsSync').mockImplementation((target) => {
        const value = String(target);
        return value === winNode || value === winNpmCli;
      });

      const runtimeDir = path.join(makerHome, 'mcp-runtime', '1.0.0');
      const child = createFakeChild(51234);
      jest.mocked(spawn).mockReturnValueOnce(child as unknown as ReturnType<typeof spawn>);

      const upgradePromise = runConsoleUpgrade('1.0.0');
      existsSpy.mockRestore();

      // Simulate @taptap/maker-mcp@1.0.0 materializing its self runtime on disk.
      fs.mkdirSync(path.join(runtimeDir, 'dist'), { recursive: true });
      fs.writeFileSync(
        path.join(runtimeDir, 'package.json'),
        JSON.stringify({ name: '@taptap/maker-mcp', version: '1.0.0' }),
        'utf8'
      );
      fs.writeFileSync(path.join(runtimeDir, 'dist', 'maker.js'), '// 1.0.0 bundle\n', 'utf8');

      child.stdout.end(`npm notice downloading\n${JSON.stringify({ ok: true })}\n`);
      child.emit('close', 0);

      await expect(upgradePromise).resolves.toBeUndefined();
      expect(spawn).toHaveBeenCalledWith(
        winNode,
        [
          winNpmCli,
          'exec',
          '--yes',
          '--package',
          '@taptap/maker-mcp@1.0.0',
          '--',
          'taptap-maker',
          'upgrade',
          '--launcher',
          'self',
          '--json',
        ],
        expect.objectContaining({
          cwd: makerHome,
          shell: false,
          windowsHide: true,
          env: expect.objectContaining({
            npm_config_cache: path.join(makerHome, 'cache', 'npm'),
          }),
        })
      );
    });

    test('rejects console upgrade when child exits 0 but target 1.0.0 runtime was not materialized', async () => {
      Object.defineProperty(process, 'platform', { ...originalPlatform, value: 'linux' });
      const child = createFakeChild(51235);
      jest.mocked(spawn).mockReturnValueOnce(child as unknown as ReturnType<typeof spawn>);

      const upgradePromise = runConsoleUpgrade('1.0.0');
      child.stdout.end(`${JSON.stringify({ ok: true })}\n`);
      child.emit('close', 0);

      await expect(upgradePromise).rejects.toThrow('未落盘');
    });

    test.each(['--bad', '1.0.0; calc.exe', '../1.0.0', ''])(
      'rejects unsafe console upgrade version input %j before spawning',
      (invalidVersion) => {
        expect(() => runConsoleUpgrade(invalidVersion)).toThrow('无效版本号');
        expect(spawn).not.toHaveBeenCalled();
      }
    );
  });

  describe('3. Direct CLI legacy `taptap-maker upgrade` redirection (Windows / POSIX / extreme cases)', () => {
    test('decision matrix covers published stable/beta, dev, anti-recursion, and built-in/external plugin distributions', () => {
      expect(shouldRedirectLegacyUpgrade('0.0.49', undefined, {})).toBe(true);
      expect(shouldRedirectLegacyUpgrade('0.0.49-beta.1', undefined, {})).toBe(true);
      expect(shouldRedirectLegacyUpgrade('dev', undefined, {})).toBe(false);
      expect(
        shouldRedirectLegacyUpgrade('0.0.49', undefined, { TAPTAP_MAKER_UPGRADE_NO_REDIRECT: '1' })
      ).toBe(false);
      for (const dist of [
        'codex_plugin',
        'workbuddy_plugin',
        'dsh_plugin',
        'cindy_plugin',
        ' custom_plugin ',
      ]) {
        expect(
          shouldRedirectLegacyUpgrade('0.0.49', undefined, { TAPTAP_MAKER_DISTRIBUTION: dist })
        ).toBe(false);
      }
      expect(
        shouldRedirectLegacyUpgrade('0.0.49', undefined, { TAPTAP_MAKER_DISTRIBUTION: '   ' })
      ).toBe(true);
      expect(shouldRedirectLegacyUpgrade('0.0.49', true, {})).toBe(false);
    });

    test('external plugin (TAPTAP_MAKER_DISTRIBUTION=cindy_plugin) never spawns redirect or rewrites standalone MCP config', async () => {
      process.env.TAPTAP_MAKER_DISTRIBUTION = 'cindy_plugin';
      const projectDir = path.join(tempDir, 'cindy-project');
      fs.mkdirSync(projectDir, { recursive: true });
      saveProjectConfig(projectDir, { project_id: 'proj-cindy', user_id: 'user-1' });
      const stdoutSpy = jest.spyOn(process.stdout, 'write').mockReturnValue(true);

      await runMakerCli(['upgrade', '--target-dir', projectDir, '--ide', 'cursor', '--json']);

      const payload = JSON.parse(stdoutSpy.mock.calls.join(''));
      expect(payload.ok).toBe(true);
      expect(payload.mcp_install).toEqual([]);
      expect(payload.plugin_distribution).toBe('cindy_plugin');
      expect(spawnSync).not.toHaveBeenCalled();
      expect(fs.readFileSync(path.join(projectDir, 'AGENTS.md'), 'utf8')).toContain(
        'TapTap Maker managed AGENTS policy'
      );

      stdoutSpy.mockClear();
      await runMakerCli(['upgrade', '--target-dir', projectDir]);
      const textOutput = stdoutSpy.mock.calls.join('');
      expect(textOutput).toContain('Standalone MCP registration unchanged (cindy_plugin plugin)');
      expect(textOutput).toContain('host plugin manager');
      expect(spawnSync).not.toHaveBeenCalled();
    });

    test('Windows (PowerShell/CMD safe): forwards spaces & CJK target-dir verbatim without shell=true', () => {
      const winNode = 'C:\\Program Files\\nodejs\\node.exe';
      const winNpmCli = 'C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npm-cli.js';
      Object.defineProperty(process, 'platform', { ...originalPlatform, value: 'win32' });
      Object.defineProperty(process, 'execPath', { ...originalExecPath, value: winNode });
      const existsSpy = jest
        .spyOn(fs, 'existsSync')
        .mockImplementation((target) => String(target) === winNode || String(target) === winNpmCli);

      const stdoutSpy = jest.spyOn(process.stdout, 'write').mockReturnValue(true);
      jest.mocked(spawnSync).mockReturnValueOnce({
        status: 0,
        stdout: `npm warn cache\n${JSON.stringify({ ok: true, version: '1.0.0' })}\n`,
        stderr: '',
      } as ReturnType<typeof spawnSync>);

      const rawArgs = [
        'upgrade',
        '--target-dir',
        'F:\\My Games\\铁壁要塞 (prod)',
        '--ide',
        'workbuddy,codex',
        '--launcher',
        'self',
        '--json',
      ];
      try {
        runLegacyUpgradeRedirect(rawArgs, { json: true });
      } finally {
        existsSpy.mockRestore();
      }

      expect(spawnSync).toHaveBeenCalledWith(
        winNode,
        [
          winNpmCli,
          'exec',
          '--yes',
          '--package',
          '@taptap/maker-mcp@latest',
          '--',
          'taptap-maker',
          ...rawArgs,
        ],
        expect.objectContaining({
          shell: false,
          windowsHide: true,
          env: expect.objectContaining({
            npm_config_cache: path.join(makerHome, 'cache', 'npm'),
            TAPTAP_MAKER_UPGRADE_NO_REDIRECT: '1',
          }),
        })
      );
      expect(process.exitCode).toBeUndefined();
      expect(JSON.parse(stdoutSpy.mock.calls.join(''))).toEqual({ ok: true, version: '1.0.0' });
    });

    test('Windows custom npm_execpath (nvm/Volta layout): resolves npm-cli.js from npm_execpath', () => {
      const winNode = 'D:\\nvm\\v22.12.0\\node.exe';
      const winNpmCli = 'D:\\nvm\\npm-global\\node_modules\\npm\\bin\\npm-cli.js';
      Object.defineProperty(process, 'platform', { ...originalPlatform, value: 'win32' });
      Object.defineProperty(process, 'execPath', { ...originalExecPath, value: winNode });
      process.env.npm_execpath = winNpmCli;
      const existsSpy = jest
        .spyOn(fs, 'existsSync')
        .mockImplementation((target) => String(target) === winNode || String(target) === winNpmCli);

      const launcher = resolveMakerMcpLauncher({ packageName: '@taptap/maker-mcp@latest' });
      existsSpy.mockRestore();

      expect(launcher).toEqual({
        kind: 'node_npm_cli',
        command: winNode,
        args: [
          winNpmCli,
          'exec',
          '--yes',
          '--package',
          '@taptap/maker-mcp@latest',
          '--',
          'taptap-maker',
        ],
        commandAndArgs: [
          winNode,
          winNpmCli,
          'exec',
          '--yes',
          '--package',
          '@taptap/maker-mcp@latest',
          '--',
          'taptap-maker',
        ],
      });
    });

    test('Windows missing npm-cli.js: fails cleanly with PowerShell-safe manual fallback and valid JSON', () => {
      Object.defineProperty(process, 'platform', { ...originalPlatform, value: 'win32' });
      Object.defineProperty(process, 'execPath', {
        ...originalExecPath,
        value: 'C:\\portable\\node.exe',
      });
      const existsSpy = jest.spyOn(fs, 'existsSync').mockReturnValue(false);
      const stderrSpy = jest.spyOn(process.stderr, 'write').mockReturnValue(true);
      const stdoutSpy = jest.spyOn(process.stdout, 'write').mockReturnValue(true);

      try {
        runLegacyUpgradeRedirect(['upgrade'], { json: false });
        expect(process.exitCode).toBe(1);
        expect(stderrSpy.mock.calls.join('')).toContain('npx -y "@taptap/maker-mcp" upgrade');

        process.exitCode = undefined;
        stdoutSpy.mockClear();
        runLegacyUpgradeRedirect(['upgrade', '--json'], { json: true });
        expect(process.exitCode).toBe(1);
        expect(JSON.parse(stdoutSpy.mock.calls.join(''))).toEqual(
          expect.objectContaining({
            ok: false,
            migrated_package: '@taptap/maker-mcp@latest',
            error: expect.stringContaining('No runnable absolute Node/npm launcher'),
          })
        );
      } finally {
        existsSpy.mockRestore();
      }
      expect(spawnSync).not.toHaveBeenCalled();
    });

    test('POSIX (darwin/linux): prepends Node bin dir to PATH and forwards all flags verbatim', () => {
      Object.defineProperty(process, 'platform', { ...originalPlatform, value: 'darwin' });
      const stdoutSpy = jest.spyOn(process.stdout, 'write').mockReturnValue(true);
      jest.mocked(spawnSync).mockReturnValueOnce({
        status: 0,
        stdout: 'TapTap Maker upgrade completed\n',
        stderr: '',
      } as ReturnType<typeof spawnSync>);

      const rawArgs = ['--env', 'rnd', 'upgrade', '--launcher', 'npx', '--name', 'taptap-maker'];
      runLegacyUpgradeRedirect(rawArgs, { json: false });

      expect(spawnSync).toHaveBeenCalledWith(
        'npx',
        ['-y', '-p', '@taptap/maker-mcp@latest', 'taptap-maker', ...rawArgs],
        expect.objectContaining({
          shell: false,
          env: expect.objectContaining({
            PATH: expect.stringContaining(path.dirname(process.execPath)),
            TAPTAP_MAKER_UPGRADE_NO_REDIRECT: '1',
          }),
        })
      );
      expect(stdoutSpy.mock.calls.join('')).toContain('TapTap Maker upgrade completed');
      expect(process.exitCode).toBeUndefined();
    });

    test('handles extreme failure modes in --json mode (signal, ETIMEDOUT, structured error, empty stdout, cache EACCES)', () => {
      Object.defineProperty(process, 'platform', { ...originalPlatform, value: 'darwin' });
      const stdoutSpy = jest.spyOn(process.stdout, 'write').mockReturnValue(true);
      jest.spyOn(process.stderr, 'write').mockReturnValue(true);

      // 1) Signal termination
      jest.mocked(spawnSync).mockReturnValueOnce({
        status: null,
        signal: 'SIGTERM',
        stdout: '{"ok":true}\n',
        stderr: '',
      } as ReturnType<typeof spawnSync>);
      runLegacyUpgradeRedirect(['upgrade', '--json'], { json: true });
      expect(process.exitCode).toBe(1);
      expect(JSON.parse(stdoutSpy.mock.calls.join(''))).toEqual({
        ok: false,
        migrated_package: '@taptap/maker-mcp@latest',
        error: 'Upgrade process terminated by signal SIGTERM.',
      });

      // 2) Spawn error (ETIMEDOUT)
      stdoutSpy.mockClear();
      process.exitCode = undefined;
      jest.mocked(spawnSync).mockReturnValueOnce({
        status: null,
        error: new Error('spawnSync npx ETIMEDOUT'),
        stdout: '',
        stderr: '',
      } as ReturnType<typeof spawnSync>);
      runLegacyUpgradeRedirect(['upgrade', '--json'], { json: true });
      expect(process.exitCode).toBe(1);
      expect(JSON.parse(stdoutSpy.mock.calls.join(''))).toEqual({
        ok: false,
        migrated_package: '@taptap/maker-mcp@latest',
        error: 'spawnSync npx ETIMEDOUT',
      });

      // 3) Structured ok:false last line preserved on non-zero exit
      stdoutSpy.mockClear();
      process.exitCode = undefined;
      jest.mocked(spawnSync).mockReturnValueOnce({
        status: 1,
        stdout: `npm notice ok\n${JSON.stringify({ ok: false, error: 'client config locked' })}\n`,
        stderr: '',
      } as ReturnType<typeof spawnSync>);
      runLegacyUpgradeRedirect(['upgrade', '--json'], { json: true });
      expect(process.exitCode).toBe(1);
      expect(JSON.parse(stdoutSpy.mock.calls.join(''))).toEqual({
        ok: false,
        error: 'client config locked',
      });

      // 4) Empty stdout with status 0 rejected in --json mode
      stdoutSpy.mockClear();
      process.exitCode = undefined;
      jest.mocked(spawnSync).mockReturnValueOnce({
        status: 0,
        stdout: '   \n',
        stderr: '',
      } as ReturnType<typeof spawnSync>);
      runLegacyUpgradeRedirect(['upgrade', '--json'], { json: true });
      expect(process.exitCode).toBe(1);
      expect(JSON.parse(stdoutSpy.mock.calls.join(''))).toEqual({
        ok: false,
        migrated_package: '@taptap/maker-mcp@latest',
        error: 'Upgrade process did not return valid JSON output.',
      });

      // 5) Unwritable Maker cache dir
      stdoutSpy.mockClear();
      process.exitCode = undefined;
      const mkdirSpy = jest.spyOn(fs, 'mkdirSync').mockImplementationOnce(() => {
        throw new Error('EACCES: permission denied');
      });
      runLegacyUpgradeRedirect(['upgrade', '--json'], { json: true });
      mkdirSpy.mockRestore();
      expect(process.exitCode).toBe(1);
      expect(JSON.parse(stdoutSpy.mock.calls.join(''))).toEqual({
        ok: false,
        migrated_package: '@taptap/maker-mcp@latest',
        error: 'EACCES: permission denied',
      });
    });
  });

  describe('4. Migration contracts across skill, README, package metadata, and issue reporting', () => {
    test('update-taptap-mcp skill uses PowerShell-safe quoted @taptap/maker-mcp commands only', () => {
      const skill = fs.readFileSync(path.resolve('skills/update-taptap-mcp/SKILL.md'), 'utf8');
      expect(skill).toContain(
        'npx -y -p "@taptap/maker-mcp@<TARGET_VERSION>" taptap-maker upgrade --target-dir "<PROJECT_DIR>"'
      );
      expect(skill).toContain(
        'npx -y -p "@taptap/maker-mcp@<TARGET_VERSION>" taptap-maker agents update --target-dir "<PROJECT_DIR>"'
      );
      expect(skill).not.toContain('npx -y -p @taptap/maker@<TARGET_VERSION>');
    });

    test('root README announces 2026-12-30 sunset and points quickstart to @taptap/maker-mcp', () => {
      const readme = fs.readFileSync(path.resolve('README.md'), 'utf8');
      const firstLine = readme.split(/\r?\n/)[0];
      expect(firstLine).toContain('2026 年 12 月 30 日');
      expect(firstLine).toContain('https://github.com/taptap/maker-mcp');
      expect(firstLine).toContain('npx -y "@taptap/maker-mcp" upgrade');
      expect(readme).toContain('npx -y "@taptap/maker-mcp" init');
      expect(readme).not.toContain('npx -y @taptap/maker init');
    });

    test('prepare-maker-package preserves legacy repository.url for --provenance while directing homepage/bugs/README to new repo', () => {
      const script = fs.readFileSync(path.resolve('scripts/prepare-maker-package.js'), 'utf8');
      expect(script).toContain("name: '@taptap/maker'");
      expect(script).toContain("url: 'git+https://github.com/taptap/instant-games-open-mcp.git'");
      expect(script).toContain("homepage: 'https://github.com/taptap/maker-mcp#readme'");
      expect(script).toContain("url: 'https://github.com/taptap/maker-mcp/issues'");
      expect(script).toContain('npx -y "@taptap/maker-mcp" upgrade');
      expect(script).toContain('npx -y "@taptap/maker-mcp" init');
    });

    test('issue submission accepts only taptap/maker-mcp issue URLs and rejects legacy repo URLs', () => {
      const accepted = submitMakerMcpIssue(
        { title: '[Maker MCP] test', body: 'sanitized' },
        {
          run: () => ({
            status: 0,
            stdout: 'https://github.com/taptap/maker-mcp/issues/42\n',
            stderr: '',
          }),
        }
      );
      expect(accepted).toEqual({
        status: 'created',
        issue_url: 'https://github.com/taptap/maker-mcp/issues/42',
      });

      const rejectedLegacy = submitMakerMcpIssue(
        { title: '[Maker MCP] test', body: 'sanitized' },
        {
          run: () => ({
            status: 0,
            stdout: 'https://github.com/taptap/instant-games-open-mcp/issues/42\n',
            stderr: '',
          }),
        }
      );
      expect(rejectedLegacy.status).toBe('manual_required');
      expect(rejectedLegacy.issue_url).toBe('https://github.com/taptap/maker-mcp/issues/new');
    });

    test('console webScript preserves historical legacy issue links while allowing new repo links', () => {
      const webScript = fs.readFileSync(path.resolve('src/maker/console/webScript.ts'), 'utf8');
      const match = webScript.match(
        /task\.report\.status === 'created' && (\/\^https:\\\/\\\/github\\\.com\\\/taptap\\\/[^/]+\\\/issues\\\/\\d\+\$\/)\.test\(task\.report\.issue_url/
      );
      expect(match).not.toBeNull();
      const pattern = new RegExp(match![1].slice(1, -1));
      expect(pattern.test('https://github.com/taptap/maker-mcp/issues/42')).toBe(true);
      expect(pattern.test('https://github.com/taptap/instant-games-open-mcp/issues/1179')).toBe(
        true
      );
      expect(pattern.test('https://github.com/taptap/other-repo/issues/42')).toBe(false);
    });
  });

  describe('0.0.48 console upgrade compatibility (--launcher self --json)', () => {
    function createLegacySourcePackage(rootDir: string, version: string): string {
      const pkgRoot = path.join(rootDir, `legacy-src-${version}`);
      const requiredFiles = [
        'dist/maker.js',
        'docs/MAKER_MCP_CONNECTION_TROUBLESHOOTING.md',
        'docs/MAKER_LOCAL_PREVIEW.md',
        'docs/MAKER_CONSOLE.md',
      ];
      const requiredDirs = [
        'skills/maker-ui-workflow',
        'skills/maker-ui-bbox-workflow',
        'skills/maker-scene-furniture-workflow',
        'skills/maker-sprite-stack-workflow',
        'skills/maker-hd2d-scene-workflow',
        'skills/lua-ui-to-json',
        'skills/maker-project-check',
        'skills/taptap-maker-local',
        'skills/taptap-maker-dev-kit-guide',
        'skills/update-taptap-mcp',
      ];
      fs.mkdirSync(pkgRoot, { recursive: true });
      fs.writeFileSync(
        path.join(pkgRoot, 'package.json'),
        JSON.stringify({ name: '@taptap/maker', version }, null, 2),
        'utf8'
      );
      for (const rel of requiredFiles) {
        const filePath = path.join(pkgRoot, rel);
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        fs.writeFileSync(filePath, `// fixture ${rel}\n`, 'utf8');
      }
      for (const rel of requiredDirs) {
        const dirPath = path.join(pkgRoot, rel);
        fs.mkdirSync(dirPath, { recursive: true });
        fs.writeFileSync(path.join(dirPath, 'SKILL.md'), `# ${rel}\n`, 'utf8');
      }
      return pathToFileURL(path.join(pkgRoot, 'dist', 'maker.js')).href;
    }

    test('materializes mcp-runtime/<legacyVersion> on disk after successful --launcher self --json redirect without touching 1.x runtime', () => {
      const bundleUrl = createLegacySourcePackage(tempDir, '0.0.49');
      const newRuntimeDir = path.join(makerHome, 'mcp-runtime', '1.0.1');
      fs.mkdirSync(path.join(newRuntimeDir, 'dist'), { recursive: true });
      fs.writeFileSync(
        path.join(newRuntimeDir, 'package.json'),
        JSON.stringify({ name: '@taptap/maker-mcp', version: '1.0.1' }),
        'utf8'
      );
      fs.writeFileSync(path.join(newRuntimeDir, 'dist', 'maker.js'), '// 1.0.1\n', 'utf8');

      (spawnSync as jest.Mock).mockReturnValue({
        status: 0,
        stdout: 'npm warn deprecated\n{"ok":true,"migrated":"1.0.1"}\n',
        stderr: '',
      });

      const stdoutChunks: string[] = [];
      const stdoutSpy = jest.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
        stdoutChunks.push(String(chunk));
        return true;
      });
      try {
        runLegacyUpgradeRedirect(
          ['upgrade', '--launcher', 'self', '--json'],
          { json: true, verbose: false },
          { version: '0.0.49', bundleUrl }
        );
      } finally {
        stdoutSpy.mockRestore();
      }

      expect(process.exitCode).toBeUndefined();
      expect(stdoutChunks.join('')).toBe('{"ok":true,"migrated":"1.0.1"}\n');

      // Satisfies 0.0.48 console/updates.ts hasInstalledRuntime(home, '0.0.49') check
      const legacyRuntimeDir = path.join(makerHome, 'mcp-runtime', '0.0.49');
      const legacyPkg = JSON.parse(
        fs.readFileSync(path.join(legacyRuntimeDir, 'package.json'), 'utf8')
      );
      expect(legacyPkg.version).toBe('0.0.49');
      expect(fs.statSync(path.join(legacyRuntimeDir, 'dist', 'maker.js')).isFile()).toBe(true);

      // Existing 1.0.1 runtime remains intact
      expect(fs.readFileSync(path.join(newRuntimeDir, 'dist', 'maker.js'), 'utf8')).toBe(
        '// 1.0.1\n'
      );
    });

    test('supports --launcher=self and skips materialization for non-self, non-json, failed, ok:false, or dev runs', () => {
      const materializeSpy = jest.fn();
      const stdoutSpy = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
      const stderrSpy = jest.spyOn(process.stderr, 'write').mockImplementation(() => true);
      try {
        // --launcher=self + ok:true + json -> materializes
        (spawnSync as jest.Mock).mockReturnValue({
          status: 0,
          stdout: '{"ok":true}\n',
          stderr: '',
        });
        runLegacyUpgradeRedirect(
          ['upgrade', '--launcher=self', '--json'],
          { json: true, verbose: false },
          { version: '0.0.49', materializeLegacySelfRuntime: materializeSpy }
        );
        expect(materializeSpy).toHaveBeenCalledTimes(1);

        // Non-JSON mode -> must NOT materialize
        materializeSpy.mockClear();
        runLegacyUpgradeRedirect(
          ['upgrade', '--launcher', 'self'],
          { json: false, verbose: false },
          { version: '0.0.49', materializeLegacySelfRuntime: materializeSpy }
        );
        expect(materializeSpy).not.toHaveBeenCalled();

        // JSON with ok:false -> must NOT materialize
        (spawnSync as jest.Mock).mockReturnValue({
          status: 0,
          stdout: '{"ok":false,"error":"nope"}\n',
          stderr: '',
        });
        runLegacyUpgradeRedirect(
          ['upgrade', '--launcher', 'self', '--json'],
          { json: true, verbose: false },
          { version: '0.0.49', materializeLegacySelfRuntime: materializeSpy }
        );
        expect(materializeSpy).not.toHaveBeenCalled();

        // Failed exit code -> must NOT materialize
        (spawnSync as jest.Mock).mockReturnValue({
          status: 1,
          stdout: '{"ok":true}\n',
          stderr: 'failed',
        });
        runLegacyUpgradeRedirect(
          ['upgrade', '--launcher', 'self', '--json'],
          { json: true, verbose: false },
          { version: '0.0.49', materializeLegacySelfRuntime: materializeSpy }
        );
        expect(materializeSpy).not.toHaveBeenCalled();
        process.exitCode = undefined;

        // Last --launcher flag wins (--launcher self --launcher npx) -> must NOT materialize
        (spawnSync as jest.Mock).mockReturnValue({
          status: 0,
          stdout: '{"ok":true}\n',
          stderr: '',
        });
        runLegacyUpgradeRedirect(
          ['upgrade', '--launcher', 'self', '--launcher', 'npx', '--json'],
          { json: true, verbose: false },
          { version: '0.0.49', materializeLegacySelfRuntime: materializeSpy }
        );
        expect(materializeSpy).not.toHaveBeenCalled();

        // dev version -> must NOT materialize
        runLegacyUpgradeRedirect(
          ['upgrade', '--launcher', 'self', '--json'],
          { json: true, verbose: false },
          { version: 'dev', materializeLegacySelfRuntime: materializeSpy }
        );
        expect(materializeSpy).not.toHaveBeenCalled();
      } finally {
        stdoutSpy.mockRestore();
        stderrSpy.mockRestore();
      }
    });

    test('keeps redirected upgrade successful if best-effort legacy self-runtime materialization throws', () => {
      (spawnSync as jest.Mock).mockReturnValue({
        status: 0,
        stdout: '{"ok":true,"migrated":"1.0.1"}\n',
        stderr: '',
      });
      const stdoutChunks: string[] = [];
      const stderrChunks: string[] = [];
      const stdoutSpy = jest.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
        stdoutChunks.push(String(chunk));
        return true;
      });
      const stderrSpy = jest.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
        stderrChunks.push(String(chunk));
        return true;
      });
      try {
        runLegacyUpgradeRedirect(
          ['upgrade', '--launcher', 'self', '--json'],
          { json: true, verbose: false },
          {
            version: '0.0.49',
            materializeLegacySelfRuntime: () => {
              throw new Error('disk full');
            },
          }
        );
      } finally {
        stdoutSpy.mockRestore();
        stderrSpy.mockRestore();
      }

      expect(process.exitCode).toBeUndefined();
      expect(stdoutChunks.join('')).toBe('{"ok":true,"migrated":"1.0.1"}\n');
      expect(stderrChunks.join('')).toContain('disk full');
    });
  });
});

function createFakeChild(pid: number) {
  return Object.assign(new EventEmitter(), {
    pid,
    exitCode: null,
    signalCode: null,
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    kill: jest.fn(),
    unref: jest.fn(),
  });
}

function restoreEnv(key: string, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[key];
  } else {
    process.env[key] = value;
  }
}
