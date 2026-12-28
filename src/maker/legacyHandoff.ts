/**
 * Local handoff from the final legacy @taptap/maker package to an installed
 * @taptap/maker-mcp self-runtime under ~/.taptap-maker/mcp-runtime/.
 *
 * Discovery is strictly read-only, identifies the new package solely by
 * package.json `name === '@taptap/maker-mcp'` (never by version range),
 * verifies directory/version alignment and realpath containment, and never
 * deletes or modifies user files.
 */

import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { hasMakerPluginDistribution } from './pluginDistribution.js';
import { getMakerHome } from './storage.js';
import { compareMakerVersionStrings } from './versionCheck.js';

export const NEW_MAKER_NPM_PACKAGE = '@taptap/maker-mcp';
export const LEGACY_NO_HANDOFF_ENV = 'TAPTAP_MAKER_LEGACY_NO_HANDOFF';

const SUPPORTED_VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const INTERNAL_DAEMON_COMMANDS = new Set([
  '__maker-console-server',
  '__maker-preview-supervisor',
  '__maker-proxy',
]);
const LEADING_BOOLEAN_FLAGS = new Set(['json', 'verbose', 'help', 'h', 'v']);

function extractCliCommandTokens(argv: string[]): [string | undefined, string | undefined] {
  const tokens: string[] = [];
  for (let i = 0; i < argv.length && tokens.length < 2; i += 1) {
    const arg = argv[i];
    if (arg === '--') {
      break;
    }
    if (arg.startsWith('--')) {
      if (arg.includes('=')) {
        continue;
      }
      const key = arg.slice(2).toLowerCase();
      if (LEADING_BOOLEAN_FLAGS.has(key)) {
        continue;
      }
      const next = argv[i + 1];
      if (next && (!next.startsWith('-') || /^-\d/.test(next))) {
        i += 1;
      }
      continue;
    }
    if (arg.startsWith('-') && arg.length > 1) {
      continue;
    }
    tokens.push(arg);
  }
  return [tokens[0], tokens[1]];
}

export interface InstalledNewMakerRuntime {
  version: string;
  runtimeDir: string;
  entry: string;
}

export interface LegacyHandoffPolicyOptions {
  argv: string[];
  version: string;
  env?: NodeJS.ProcessEnv;
}

export interface FindInstalledNewMakerRuntimeOptions {
  makerHome?: string;
  currentEntries?: Array<string | undefined>;
}

export type LegacyHandoffSpawnFn = (
  command: string,
  args: readonly string[],
  options: SpawnOptions
) => ChildProcess;

export interface LegacyHandoffOptions {
  argv: string[];
  version: string;
  makerHome?: string;
  currentEntries?: Array<string | undefined>;
  execPath?: string;
  env?: NodeJS.ProcessEnv;
  cwd?: string;
  platform?: NodeJS.Platform;
  stdinIsTTY?: boolean;
  stderr?: Pick<NodeJS.WriteStream, 'write'>;
  spawnImpl?: LegacyHandoffSpawnFn;
}

export interface LegacyHandoffResult {
  handedOff: boolean;
  exitCode?: number;
  signal?: NodeJS.Signals;
  target?: InstalledNewMakerRuntime;
}

function safeRealpath(targetPath: string): string | undefined {
  try {
    return fs.realpathSync(targetPath);
  } catch {
    return undefined;
  }
}

function normalizePathForCompare(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function isSameRealpath(left: string, right: string): boolean {
  return normalizePathForCompare(left) === normalizePathForCompare(right);
}

function isStrictlyInside(parentReal: string, childReal: string): boolean {
  const rel = path.relative(
    normalizePathForCompare(parentReal),
    normalizePathForCompare(childReal)
  );
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

export function shouldAttemptLegacyHandoff(options: LegacyHandoffPolicyOptions): boolean {
  const env = options.env ?? process.env;
  if (options.version === 'dev') {
    return false;
  }
  if (hasMakerPluginDistribution(env.TAPTAP_MAKER_DISTRIBUTION)) {
    return false;
  }
  if (env[LEGACY_NO_HANDOFF_ENV] === '1') {
    return false;
  }
  const rawFirst = options.argv[0];
  if (rawFirst && INTERNAL_DAEMON_COMMANDS.has(rawFirst)) {
    return false;
  }
  const [command, subcommand] = extractCliCommandTokens(options.argv);
  if (command === 'upgrade') {
    return false;
  }
  if (command === 'console' && subcommand === 'serve') {
    return false;
  }
  return true;
}

export function shouldEmitLegacyHandoffNotice(argv: string[]): boolean {
  if (argv.length === 0) {
    return false;
  }
  return !argv.some((arg) => arg === '--json' || arg.startsWith('--json='));
}

export function findInstalledNewMakerRuntime(
  options: FindInstalledNewMakerRuntimeOptions = {}
): InstalledNewMakerRuntime | undefined {
  const makerHome = options.makerHome ?? getMakerHome();
  const runtimeRoot = path.join(path.resolve(makerHome), 'mcp-runtime');
  const realRuntimeRoot = safeRealpath(runtimeRoot);
  if (!realRuntimeRoot) {
    return undefined;
  }

  let entries: fs.Dirent[];
  try {
    if (!fs.statSync(realRuntimeRoot).isDirectory()) {
      return undefined;
    }
    entries = fs.readdirSync(realRuntimeRoot, { withFileTypes: true });
  } catch {
    return undefined;
  }

  const currentRealEntries = (options.currentEntries ?? [])
    .filter((entry): entry is string => Boolean(entry))
    .map((entry) => safeRealpath(entry))
    .filter((entry): entry is string => Boolean(entry));

  const candidates: InstalledNewMakerRuntime[] = [];

  for (const dirent of entries) {
    const dirName = dirent.name;
    if (!SUPPORTED_VERSION_PATTERN.test(dirName)) {
      continue;
    }

    const candidateDir = path.join(realRuntimeRoot, dirName);
    const realCandidateDir = safeRealpath(candidateDir);
    if (!realCandidateDir || !isStrictlyInside(realRuntimeRoot, realCandidateDir)) {
      continue;
    }

    try {
      if (!fs.statSync(realCandidateDir).isDirectory()) {
        continue;
      }
    } catch {
      continue;
    }

    const manifestPath = path.join(realCandidateDir, 'package.json');
    const realManifestPath = safeRealpath(manifestPath);
    if (!realManifestPath || !isStrictlyInside(realCandidateDir, realManifestPath)) {
      continue;
    }

    let manifest: { name?: unknown; version?: unknown };
    try {
      if (!fs.statSync(realManifestPath).isFile()) {
        continue;
      }
      const parsed = JSON.parse(fs.readFileSync(realManifestPath, 'utf8'));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        continue;
      }
      manifest = parsed as { name?: unknown; version?: unknown };
    } catch {
      continue;
    }

    if (manifest.name !== NEW_MAKER_NPM_PACKAGE || manifest.version !== dirName) {
      continue;
    }

    const entryPath = path.join(realCandidateDir, 'dist', 'maker.js');
    const realEntryPath = safeRealpath(entryPath);
    if (!realEntryPath || !isStrictlyInside(realCandidateDir, realEntryPath)) {
      continue;
    }

    try {
      if (!fs.statSync(realEntryPath).isFile()) {
        continue;
      }
    } catch {
      continue;
    }

    if (currentRealEntries.some((current) => isSameRealpath(current, realEntryPath))) {
      continue;
    }

    candidates.push({
      version: dirName,
      runtimeDir: realCandidateDir,
      entry: realEntryPath,
    });
  }

  if (candidates.length === 0) {
    return undefined;
  }

  candidates.sort((left, right) => compareMakerVersionStrings(right.version, left.version));
  return candidates[0];
}

export async function maybeHandoffToInstalledMakerMcp(
  options: LegacyHandoffOptions
): Promise<LegacyHandoffResult> {
  const env = options.env ?? process.env;
  if (
    !shouldAttemptLegacyHandoff({
      argv: options.argv,
      version: options.version,
      env,
    })
  ) {
    return { handedOff: false };
  }

  const target = findInstalledNewMakerRuntime({
    makerHome: options.makerHome,
    currentEntries: options.currentEntries,
  });
  if (!target) {
    return { handedOff: false };
  }

  const spawnImpl = options.spawnImpl ?? spawn;
  const execPath = options.execPath ?? process.execPath;
  const platform = options.platform ?? process.platform;
  const stdinIsTTY = options.stdinIsTTY ?? Boolean(process.stdin?.isTTY);
  const stderr = options.stderr ?? process.stderr;

  const emitNotice = shouldEmitLegacyHandoffNotice(options.argv);
  const writeStderr = (line: string): void => {
    try {
      stderr.write(line);
    } catch {
      // Never block execution if stderr is closed.
    }
  };
  if (emitNotice) {
    writeStderr(
      `ℹ️ 检测到本机已安装 ${NEW_MAKER_NPM_PACKAGE}@${target.version}，已自动切换至新版执行（后续建议改用 ${NEW_MAKER_NPM_PACKAGE}）。\n`
    );
  }

  return await new Promise<LegacyHandoffResult>((resolve) => {
    let child: ChildProcess;
    try {
      child = spawnImpl(execPath, [target.entry, ...options.argv], {
        cwd: options.cwd ?? process.cwd(),
        stdio: 'inherit',
        env: {
          ...env,
          [LEGACY_NO_HANDOFF_ENV]: '1',
        },
      });
    } catch {
      if (emitNotice) {
        writeStderr('⚠️ 未能启动新版运行环境，已回退至当前版本继续执行。\n');
      }
      resolve({ handedOff: false });
      return;
    }

    let settled = false;
    let spawned = false;

    const childAlive = (): boolean => child.exitCode === null && child.signalCode === null;

    const onSigint = (): void => {
      // On POSIX interactive TTYs, Ctrl-C is already broadcast to the foreground
      // process group; ignore in the parent so the child handles SIGINT once and
      // exits cleanly instead of receiving a duplicate signal.
      if (platform !== 'win32' && stdinIsTTY) {
        return;
      }
      if (childAlive()) {
        try {
          child.kill('SIGINT');
        } catch {
          // Ignore ESRCH / race with child exit.
        }
      }
    };

    const onSigterm = (): void => {
      if (childAlive()) {
        try {
          child.kill('SIGTERM');
        } catch {
          // Ignore ESRCH / race with child exit.
        }
      }
    };

    const cleanupSignals = (): void => {
      process.off('SIGINT', onSigint);
      process.off('SIGTERM', onSigterm);
    };

    const finish = (result: LegacyHandoffResult): void => {
      if (settled) {
        return;
      }
      settled = true;
      cleanupSignals();
      resolve(result);
    };

    process.on('SIGINT', onSigint);
    process.on('SIGTERM', onSigterm);

    child.once('spawn', () => {
      spawned = true;
    });

    child.once('error', () => {
      if (!spawned) {
        if (emitNotice) {
          writeStderr('⚠️ 未能启动新版运行环境，已回退至当前版本继续执行。\n');
        }
        finish({ handedOff: false });
        return;
      }
      finish({ handedOff: true, exitCode: 1, target });
    });

    child.once('close', (code, signal) => {
      if (signal) {
        finish({ handedOff: true, signal, target });
        return;
      }
      finish({ handedOff: true, exitCode: typeof code === 'number' ? code : 1, target });
    });
  });
}
