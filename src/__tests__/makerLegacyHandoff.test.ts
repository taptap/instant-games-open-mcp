import type { ChildProcess, SpawnOptions } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  findInstalledNewMakerRuntime,
  LEGACY_NO_HANDOFF_ENV,
  maybeHandoffToInstalledMakerMcp,
  NEW_MAKER_NPM_PACKAGE,
  shouldAttemptLegacyHandoff,
  shouldEmitLegacyHandoffNotice,
} from '../maker/legacyHandoff';

function createRuntimeFixture(
  makerHome: string,
  dirName: string,
  options: {
    packageName?: string;
    manifestVersion?: string;
    manifestRaw?: string;
    createEntry?: boolean;
    entryIsDir?: boolean;
    entryContent?: string;
  } = {}
): { runtimeDir: string; entryPath: string } {
  const runtimeDir = path.join(makerHome, 'mcp-runtime', dirName);
  fs.mkdirSync(runtimeDir, { recursive: true });
  if (options.manifestRaw !== undefined) {
    fs.writeFileSync(path.join(runtimeDir, 'package.json'), options.manifestRaw, 'utf8');
  } else {
    fs.writeFileSync(
      path.join(runtimeDir, 'package.json'),
      JSON.stringify(
        {
          name: options.packageName ?? NEW_MAKER_NPM_PACKAGE,
          version: options.manifestVersion ?? dirName,
        },
        null,
        2
      ),
      'utf8'
    );
  }
  const entryPath = path.join(runtimeDir, 'dist', 'maker.js');
  if (options.entryIsDir) {
    fs.mkdirSync(entryPath, { recursive: true });
  } else if (options.createEntry !== false) {
    fs.mkdirSync(path.dirname(entryPath), { recursive: true });
    fs.writeFileSync(entryPath, options.entryContent ?? 'process.exit(0);\n', 'utf8');
  }
  return { runtimeDir, entryPath };
}

class MockChildProcess extends EventEmitter {
  exitCode: number | null = null;
  signalCode: NodeJS.Signals | null = null;
  kill = jest.fn((signal?: NodeJS.Signals | number) => {
    void signal;
    return true;
  });
}

describe('Legacy @taptap/maker -> installed @taptap/maker-mcp local handoff', () => {
  let tempDir: string;
  let makerHome: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-legacy-handoff-'));
    makerHome = path.join(tempDir, 'maker-home');
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  describe('shouldAttemptLegacyHandoff policy & exemptions', () => {
    test('allows MCP stdio and standard CLI commands on published legacy versions', () => {
      const allowedCases: string[][] = [
        [],
        ['init'],
        ['init', '--target-dir', '/tmp/game'],
        ['install'],
        ['mcp', 'install'],
        ['console', 'open'],
        ['console', 'status'],
        ['console', 'stop'],
        ['doctor'],
        ['canvas', 'summary'],
        ['ui', 'validate'],
        ['help'],
      ];
      for (const argv of allowedCases) {
        expect(shouldAttemptLegacyHandoff({ argv, version: '0.0.49', env: {} })).toBe(true);
        expect(shouldAttemptLegacyHandoff({ argv, version: '0.0.49-beta.1', env: {} })).toBe(true);
      }
    });

    test('exempts dev builds, plugin distributions, anti-recursion env, upgrade, and internal daemons', () => {
      expect(shouldAttemptLegacyHandoff({ argv: ['init'], version: 'dev', env: {} })).toBe(false);
      expect(
        shouldAttemptLegacyHandoff({
          argv: ['init'],
          version: '0.0.49',
          env: { [LEGACY_NO_HANDOFF_ENV]: '1' },
        })
      ).toBe(false);

      for (const dist of ['cindy', 'codex', 'workbuddy', 'dsh', 'custom-host-plugin']) {
        expect(
          shouldAttemptLegacyHandoff({
            argv: ['console', 'open'],
            version: '0.0.49',
            env: { TAPTAP_MAKER_DISTRIBUTION: dist },
          })
        ).toBe(false);
      }

      const exemptArgvs: string[][] = [
        ['upgrade'],
        ['upgrade', '--launcher', 'self', '--json'],
        ['--json', 'upgrade'],
        ['--skip-confirm', 'upgrade', '--launcher', 'self', '--json'],
        ['--target-dir', '/tmp/game', 'upgrade'],
        ['__maker-console-server'],
        ['__maker-preview-supervisor', '/tmp/game'],
        ['__maker-proxy'],
        ['console', 'serve'],
        ['--no-open', 'console', 'serve'],
        ['-v', 'console', 'serve'],
      ];
      for (const argv of exemptArgvs) {
        expect(shouldAttemptLegacyHandoff({ argv, version: '0.0.49', env: {} })).toBe(false);
      }
    });
  });

  describe('shouldEmitLegacyHandoffNotice', () => {
    test('stays silent for MCP stdio and --json commands, emits for ordinary CLI commands', () => {
      expect(shouldEmitLegacyHandoffNotice([])).toBe(false);
      expect(shouldEmitLegacyHandoffNotice(['doctor', '--json'])).toBe(false);
      expect(shouldEmitLegacyHandoffNotice(['console', 'open', '--json=true'])).toBe(false);
      expect(shouldEmitLegacyHandoffNotice(['init'])).toBe(true);
      expect(shouldEmitLegacyHandoffNotice(['console', 'open'])).toBe(true);
    });
  });

  describe('findInstalledNewMakerRuntime discovery & security contracts', () => {
    test('returns undefined when mcp-runtime is missing or not a directory', () => {
      expect(findInstalledNewMakerRuntime({ makerHome })).toBeUndefined();

      fs.mkdirSync(makerHome, { recursive: true });
      fs.writeFileSync(path.join(makerHome, 'mcp-runtime'), 'not-a-dir', 'utf8');
      expect(findInstalledNewMakerRuntime({ makerHome })).toBeUndefined();
    });

    test('matches strictly by package name (@taptap/maker-mcp), never by version range', () => {
      // Legacy package with an artificially high version must NEVER be selected
      createRuntimeFixture(makerHome, '9.9.9', { packageName: '@taptap/maker' });
      createRuntimeFixture(makerHome, '0.0.49', { packageName: '@taptap/maker' });
      expect(findInstalledNewMakerRuntime({ makerHome })).toBeUndefined();

      // New package with an artificially low version MUST still be selected by package name
      const lowNew = createRuntimeFixture(makerHome, '0.9.0', {
        packageName: NEW_MAKER_NPM_PACKAGE,
      });
      const found = findInstalledNewMakerRuntime({ makerHome });
      expect(found?.version).toBe('0.9.0');
      expect(found?.entry).toBe(fs.realpathSync(lowNew.entryPath));
    });

    test('picks the highest semver among multiple installed @taptap/maker-mcp versions', () => {
      createRuntimeFixture(makerHome, '0.0.49', { packageName: '@taptap/maker' });
      createRuntimeFixture(makerHome, '1.0.1');
      createRuntimeFixture(makerHome, '1.0.2');
      createRuntimeFixture(makerHome, '1.0.10');
      createRuntimeFixture(makerHome, '1.1.0-beta.1');
      const highest = createRuntimeFixture(makerHome, '1.1.0');

      const found = findInstalledNewMakerRuntime({ makerHome });
      expect(found?.version).toBe('1.1.0');
      expect(found?.entry).toBe(fs.realpathSync(highest.entryPath));

      // Verify prerelease beats lower stable if highest stable is absent
      fs.rmSync(path.join(makerHome, 'mcp-runtime', '1.1.0'), { recursive: true, force: true });
      const betaFound = findInstalledNewMakerRuntime({ makerHome });
      expect(betaFound?.version).toBe('1.1.0-beta.1');
    });

    test('rejects version/directory mismatches, malformed semver, corrupt manifests, and missing entries', () => {
      // Version in package.json does not match folder name
      createRuntimeFixture(makerHome, '1.0.2', { manifestVersion: '1.0.1' });
      // Build metadata / unsupported semver folder names
      createRuntimeFixture(makerHome, '1.0.3+meta');
      createRuntimeFixture(makerHome, '1.0.4-');
      createRuntimeFixture(makerHome, 'latest');
      // Corrupt package.json
      createRuntimeFixture(makerHome, '1.0.5', { manifestRaw: '{invalid-json' });
      // Missing dist/maker.js
      createRuntimeFixture(makerHome, '1.0.6', { createEntry: false });
      // dist/maker.js is a directory
      createRuntimeFixture(makerHome, '1.0.7', { entryIsDir: true });

      expect(findInstalledNewMakerRuntime({ makerHome })).toBeUndefined();

      // Valid fallback candidate is still discovered cleanly alongside invalid siblings
      const valid = createRuntimeFixture(makerHome, '1.0.1');
      const found = findInstalledNewMakerRuntime({ makerHome });
      expect(found?.version).toBe('1.0.1');
      expect(found?.entry).toBe(fs.realpathSync(valid.entryPath));
    });

    test('rejects symlink escapes outside mcp-runtime and rejects self-recursion', () => {
      const outsideDir = path.join(tempDir, 'outside-pkg');
      fs.mkdirSync(path.join(outsideDir, 'dist'), { recursive: true });
      fs.writeFileSync(
        path.join(outsideDir, 'package.json'),
        JSON.stringify({ name: NEW_MAKER_NPM_PACKAGE, version: '2.0.0' }),
        'utf8'
      );
      const outsideEntry = path.join(outsideDir, 'dist', 'maker.js');
      fs.writeFileSync(outsideEntry, 'process.exit(0);\n', 'utf8');

      const runtimeRoot = path.join(makerHome, 'mcp-runtime');
      fs.mkdirSync(runtimeRoot, { recursive: true });

      // 1. Version directory symlink pointing outside mcp-runtime
      fs.symlinkSync(outsideDir, path.join(runtimeRoot, '2.0.0'), 'dir');

      // 2. dist/maker.js symlink pointing outside its runtime directory
      const escapeEntryFixture = createRuntimeFixture(makerHome, '1.9.0', { createEntry: false });
      fs.mkdirSync(path.dirname(escapeEntryFixture.entryPath), { recursive: true });
      fs.symlinkSync(outsideEntry, escapeEntryFixture.entryPath, 'file');

      // 3. package.json symlink pointing outside its runtime directory
      const escapeManifestFixture = createRuntimeFixture(makerHome, '1.8.0');
      fs.rmSync(path.join(escapeManifestFixture.runtimeDir, 'package.json'));
      fs.symlinkSync(
        path.join(outsideDir, 'package.json'),
        path.join(escapeManifestFixture.runtimeDir, 'package.json'),
        'file'
      );

      expect(findInstalledNewMakerRuntime({ makerHome })).toBeUndefined();

      // 4. Valid runtime is skipped when it equals currentEntries (anti-self-recursion)
      const selfCandidate = createRuntimeFixture(makerHome, '1.0.1');
      expect(
        findInstalledNewMakerRuntime({
          makerHome,
          currentEntries: [selfCandidate.entryPath],
        })
      ).toBeUndefined();
    });
  });

  describe('maybeHandoffToInstalledMakerMcp execution, stdio, signals & fallback', () => {
    test('executes real installed @taptap/maker-mcp bundle, forwards argv/env/exitCode, and writes CLI notice to stderr', async () => {
      const recordPath = path.join(tempDir, 'child-record.json');
      const target = createRuntimeFixture(makerHome, '1.0.2', {
        entryContent: `
          const fs = require('node:fs');
          fs.writeFileSync(${JSON.stringify(recordPath)}, JSON.stringify({
            argv: process.argv.slice(2),
            noHandoff: process.env.${LEGACY_NO_HANDOFF_ENV} || null,
          }));
          process.exit(7);
        `,
      });

      let stderrOutput = '';
      const result = await maybeHandoffToInstalledMakerMcp({
        argv: ['init', '--app-id', 'app_123'],
        version: '0.0.49',
        makerHome,
        env: { ...process.env },
        stderr: {
          write(chunk: string | Uint8Array) {
            stderrOutput += String(chunk);
            return true;
          },
        },
      });

      expect(result.handedOff).toBe(true);
      expect(result.exitCode).toBe(7);
      expect(result.target?.version).toBe('1.0.2');
      expect(result.target?.entry).toBe(fs.realpathSync(target.entryPath));
      expect(stderrOutput).toContain(`${NEW_MAKER_NPM_PACKAGE}@1.0.2`);
      expect(process.env[LEGACY_NO_HANDOFF_ENV]).toBeUndefined();

      const recorded = JSON.parse(fs.readFileSync(recordPath, 'utf8'));
      expect(recorded).toEqual({
        argv: ['init', '--app-id', 'app_123'],
        noHandoff: '1',
      });
    });

    test('keeps MCP stdio and --json runs completely silent on stderr', async () => {
      createRuntimeFixture(makerHome, '1.0.1', { entryContent: 'process.exit(0);\n' });

      let mcpStderr = '';
      const mcpResult = await maybeHandoffToInstalledMakerMcp({
        argv: [],
        version: '0.0.49',
        makerHome,
        env: { ...process.env },
        stderr: {
          write(chunk: string | Uint8Array) {
            mcpStderr += String(chunk);
            return true;
          },
        },
      });
      expect(mcpResult).toMatchObject({ handedOff: true, exitCode: 0 });
      expect(mcpStderr).toBe('');

      let jsonStderr = '';
      const jsonResult = await maybeHandoffToInstalledMakerMcp({
        argv: ['doctor', '--json'],
        version: '0.0.49',
        makerHome,
        env: { ...process.env },
        stderr: {
          write(chunk: string | Uint8Array) {
            jsonStderr += String(chunk);
            return true;
          },
        },
      });
      expect(jsonResult).toMatchObject({ handedOff: true, exitCode: 0 });
      expect(jsonStderr).toBe('');
    });

    test('handles POSIX TTY SIGINT without duplicate kill, forwards non-TTY SIGINT/SIGTERM, and cleans up listeners', async () => {
      createRuntimeFixture(makerHome, '1.0.1');

      const sigintBefore = process.listenerCount('SIGINT');
      const sigtermBefore = process.listenerCount('SIGTERM');

      // 1. POSIX TTY: parent does not duplicate SIGINT to child, forwards SIGTERM, propagates signal close
      const ttyChild = new MockChildProcess();
      const ttySpawn = jest.fn(
        (_cmd: string, _args: readonly string[], _opts: SpawnOptions) =>
          ttyChild as unknown as ChildProcess
      );
      const ttyPromise = maybeHandoffToInstalledMakerMcp({
        argv: ['console', 'open'],
        version: '0.0.49',
        makerHome,
        platform: 'darwin',
        stdinIsTTY: true,
        stderr: { write: () => true },
        spawnImpl: ttySpawn,
      });
      ttyChild.emit('spawn');
      process.emit('SIGINT', 'SIGINT');
      expect(ttyChild.kill).not.toHaveBeenCalled();
      process.emit('SIGTERM', 'SIGTERM');
      expect(ttyChild.kill).toHaveBeenCalledWith('SIGTERM');
      ttyChild.signalCode = 'SIGTERM';
      ttyChild.emit('close', null, 'SIGTERM');

      const ttyResult = await ttyPromise;
      expect(ttyResult).toMatchObject({ handedOff: true, signal: 'SIGTERM' });
      expect(process.listenerCount('SIGINT')).toBe(sigintBefore);
      expect(process.listenerCount('SIGTERM')).toBe(sigtermBefore);

      // 2. Non-TTY (e.g. MCP stdio): parent forwards SIGINT to child
      const mcpChild = new MockChildProcess();
      const mcpPromise = maybeHandoffToInstalledMakerMcp({
        argv: [],
        version: '0.0.49',
        makerHome,
        platform: 'linux',
        stdinIsTTY: false,
        stderr: { write: () => true },
        spawnImpl: () => mcpChild as unknown as ChildProcess,
      });
      mcpChild.emit('spawn');
      process.emit('SIGINT', 'SIGINT');
      expect(mcpChild.kill).toHaveBeenCalledWith('SIGINT');
      mcpChild.exitCode = 0;
      mcpChild.emit('close', 0, null);

      const mcpResult = await mcpPromise;
      expect(mcpResult).toMatchObject({ handedOff: true, exitCode: 0 });
      expect(process.listenerCount('SIGINT')).toBe(sigintBefore);
      expect(process.listenerCount('SIGTERM')).toBe(sigtermBefore);
    });

    test('falls back to legacy 0.0.49 ONLY on pre-spawn error, never re-runs after child spawned', async () => {
      createRuntimeFixture(makerHome, '1.0.1');

      const sigintBefore = process.listenerCount('SIGINT');
      const sigtermBefore = process.listenerCount('SIGTERM');

      // 1. Pre-spawn error event -> handedOff: false + fallback notice + no listener leak
      const preErrorChild = new MockChildProcess();
      let preStderr = '';
      const prePromise = maybeHandoffToInstalledMakerMcp({
        argv: ['doctor'],
        version: '0.0.49',
        makerHome,
        stderr: {
          write(chunk: string | Uint8Array) {
            preStderr += String(chunk);
            return true;
          },
        },
        spawnImpl: () => preErrorChild as unknown as ChildProcess,
      });
      preErrorChild.emit('error', new Error('ENOENT'));
      const preResult = await prePromise;
      expect(preResult).toEqual({ handedOff: false });
      expect(preStderr).toContain('回退');
      expect(process.listenerCount('SIGINT')).toBe(sigintBefore);
      expect(process.listenerCount('SIGTERM')).toBe(sigtermBefore);

      // 2. Synchronous spawn throw -> handedOff: false
      const syncResult = await maybeHandoffToInstalledMakerMcp({
        argv: ['doctor'],
        version: '0.0.49',
        makerHome,
        stderr: { write: () => true },
        spawnImpl: () => {
          throw new Error('EACCES');
        },
      });
      expect(syncResult).toEqual({ handedOff: false });

      // 3. Post-spawn non-zero exit -> MUST NOT fall back
      const failChild = new MockChildProcess();
      const failPromise = maybeHandoffToInstalledMakerMcp({
        argv: ['init'],
        version: '0.0.49',
        makerHome,
        stderr: { write: () => true },
        spawnImpl: () => failChild as unknown as ChildProcess,
      });
      failChild.emit('spawn');
      failChild.exitCode = 2;
      failChild.emit('close', 2, null);
      const failResult = await failPromise;
      expect(failResult).toMatchObject({ handedOff: true, exitCode: 2 });

      // 4. Post-spawn error -> MUST NOT fall back
      const postErrorChild = new MockChildProcess();
      const postErrorPromise = maybeHandoffToInstalledMakerMcp({
        argv: ['init'],
        version: '0.0.49',
        makerHome,
        stderr: { write: () => true },
        spawnImpl: () => postErrorChild as unknown as ChildProcess,
      });
      postErrorChild.emit('spawn');
      postErrorChild.emit('error', new Error('EPIPE'));
      const postErrorResult = await postErrorPromise;
      expect(postErrorResult).toMatchObject({ handedOff: true, exitCode: 1 });
    });

    test('does not hand off when no @taptap/maker-mcp runtime is installed (0.0.49 standalone mode)', async () => {
      createRuntimeFixture(makerHome, '0.0.49', { packageName: '@taptap/maker' });
      const spawnSpy = jest.fn();

      const result = await maybeHandoffToInstalledMakerMcp({
        argv: ['init'],
        version: '0.0.49',
        makerHome,
        stderr: { write: () => true },
        spawnImpl: spawnSpy,
      });

      expect(result).toEqual({ handedOff: false });
      expect(spawnSpy).not.toHaveBeenCalled();
    });
  });
});
