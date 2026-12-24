import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { claimRecoveryMutex as claimSharedRecoveryMutex } from '../system/recoveryMutex.js';
import { getDefaultMakerHome, getMakerHome } from '../storage.js';
import {
  getMakerProjectRegistryPath,
  getLegacyMakerProjectRegistryPath,
  makerProjectKey,
} from '../projectRegistry.js';
import { writePrivateJson } from '../system/privateJson.js';
import { hasProcessOwnerExited } from '../system/processPresence.js';
import { ConsoleProjects } from './projects.js';
import { createConsoleExecutor } from './executor.js';
import { launchConsoleServerProcess } from './processLauncher.js';
export { openConsoleLog } from './processLauncher.js';
import { startConsoleServer } from './server.js';
import { ConsoleError } from './types.js';
import { PreviewOwner } from '../preview/owner.js';
import type { PreviewAuthMode, PreviewTarget } from '../preview/configuration.js';
import { fetchRuntimeRelease } from '../preview/runtimeRelease.js';
import { fetchWebRuntimeRelease } from '../preview/webRuntime.js';
import { sanitizeDiagnosticValue } from '../server/diagnosticRedaction.js';
import {
  MAKER_WORKBENCH_NAME,
  isValidWorkbenchSessionId,
  isWorkbenchPage,
  readWorkbenchSettings,
  type OpenIntentAction,
  type OpenIntentResult,
  type WorkbenchPage,
  type WorkbenchSettings,
} from './workbenchState.js';

declare const __MAKER_VERSION__: string | undefined;
const VERSION = typeof __MAKER_VERSION__ === 'undefined' ? 'dev' : __MAKER_VERSION__;
const CONSOLE_PROTOCOL_VERSION = 3;
type Session = {
  schema: 1;
  origin: string;
  instanceId: string;
  launcher: string;
  pid: number;
  draining?: boolean;
  userHost?: boolean;
  version?: string;
  entry?: string;
  startedAt?: string;
};
function home(): string {
  return path.join(getMakerHome(), 'console');
}
function sessionPath(makerHome = getMakerHome()): string {
  return path.join(makerHome, 'console', 'session.json');
}

export function consoleSessionStatusOptions() {
  const formalHome = getDefaultMakerHome();
  const canonical = (dir: string) => {
    try {
      return fs.realpathSync.native(dir);
    } catch {
      return path.resolve(dir);
    }
  };
  return {
    isIsolatedHome: path.relative(canonical(formalHome), canonical(getMakerHome())) !== '',
    readPrimarySession: () => {
      try {
        return readSession(true, sessionPath(formalHome));
      } catch {
        return undefined;
      }
    },
  };
}
export function createConsoleLauncherIdentity(
  version: string,
  developmentSource?: { entry: string; mtimeMs: number }
): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        protocol: CONSOLE_PROTOCOL_VERSION,
        version,
        ...(version === 'dev' ? { developmentSource } : {}),
      })
    )
    .digest('hex');
}
export function ensureCompatibleConsoleLauncher(
  actual: string,
  expected: string,
  details?: {
    actual: Partial<Pick<Session, 'version' | 'entry' | 'startedAt' | 'pid'>>;
    expected: { version: string; entry: string };
  }
): void {
  if (actual !== expected) {
    throw new ConsoleError(
      `Another Maker version is serving the console. 当前${MAKER_WORKBENCH_NAME}与本次 CLI 的启动身份不一致。` +
        ` 当前${MAKER_WORKBENCH_NAME}：` +
        JSON.stringify({
          launcher: actual,
          ...details?.actual,
          version: details?.actual.version || `未记录（旧${MAKER_WORKBENCH_NAME}）`,
        }) +
        '；本次 CLI：' +
        JSON.stringify({ launcher: expected, ...details?.expected }) +
        `。先在原${MAKER_WORKBENCH_NAME}保存画布，确认可关闭后执行 console stop，再用本次入口执行 console open --target-dir <项目绝对路径>；如仍看到旧版页面，可手动关闭它。不会自动重启或丢弃未保存修改。`,
      409
    );
  }
}
function ensureSessionLauncher(session: Session): void {
  ensureCompatibleConsoleLauncher(session.launcher, launcherIdentity(), {
    actual: {
      version: session.version,
      entry: session.entry,
      startedAt: session.startedAt,
      pid: session.pid,
    },
    expected: { version: VERSION, entry: fs.realpathSync(process.argv[1]) },
  });
}
function launcherIdentity(): string {
  const entry = fs.realpathSync(process.argv[1]);
  return createConsoleLauncherIdentity(VERSION, {
    entry,
    mtimeMs: fs.statSync(entry).mtimeMs,
  });
}
function readSession(allowInvalid = false, file = sessionPath()): Session | undefined {
  let contents: string;
  try {
    contents = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
  let session: Session | undefined;
  try {
    session = JSON.parse(contents) as Session;
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
  const port =
    typeof session?.origin === 'string'
      ? /^http:\/\/127\.0\.0\.1:([1-9][0-9]{0,4})$/.exec(session.origin)?.[1]
      : undefined;
  if (
    session?.schema === 1 &&
    port &&
    Number(port) <= 65535 &&
    typeof session.instanceId === 'string' &&
    /^[a-f0-9-]{36}$/.test(session.instanceId) &&
    Number.isInteger(session.pid) &&
    session.pid > 0 &&
    typeof session.launcher === 'string' &&
    (session.draining === undefined || typeof session.draining === 'boolean') &&
    (session.userHost === undefined || typeof session.userHost === 'boolean')
  )
    return session;
  if (!allowInvalid) {
    throw new ConsoleError(
      'Invalid local console session at ' +
        file +
        '. Run console open to recover it after checking the console owner.'
    );
  }
  return undefined;
}
async function request(session: Session, route: string, body?: unknown, timeoutMs = 10000) {
  const response = await fetch(session.origin + route, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      Origin: session.origin,
      'Content-Type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
    redirect: 'error',
  });
  const value = (await response.json()) as Record<string, any>;
  if (response.status === 401)
    throw new ConsoleError(
      'An older console requiring a token is still running. Close it from its console page or run console stop with the previous Maker version, then reopen this version.',
      409
    );
  if (!response.ok)
    throw new ConsoleError(value.error || `Console HTTP ${response.status}`, response.status);
  return value;
}
async function activeSession({ timeoutMs = 10000, allowInvalid = false } = {}): Promise<
  (Session & { draining: boolean; shutdownError?: string }) | undefined
> {
  const session = readSession(allowInvalid);
  if (!session) return undefined;
  try {
    const state = await request(session, '/api/health', undefined, timeoutMs);
    if (state.instanceId !== session.instanceId) throw new Error('Console identity mismatch.');
    return {
      ...session,
      draining: state.draining === true,
      shutdownError: typeof state.shutdownError === 'string' ? state.shutdownError : undefined,
    };
  } catch (error) {
    // Older sessions have no startedAt. A failed health check alone proves nothing.
    let recordedAt = NaN;
    if (session.startedAt === undefined) {
      recordedAt = fs.statSync(sessionPath(), { throwIfNoEntry: false })?.mtimeMs ?? NaN;
    } else if (
      typeof session.startedAt === 'string' &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(session.startedAt)
    ) {
      recordedAt = Date.parse(session.startedAt);
    }
    if (await hasProcessOwnerExited(session.pid, recordedAt)) return undefined;
    const latest = readSession(allowInvalid);
    if (
      latest?.draining &&
      latest.instanceId === session.instanceId &&
      latest.pid === session.pid &&
      latest.origin === session.origin &&
      latest.launcher === session.launcher
    )
      return { ...latest, draining: true };
    throw error;
  }
}

async function availableSession(): Promise<Session | undefined> {
  let sawDraining = false;
  const deadline = performance.now() + 20000;
  while (performance.now() < deadline) {
    try {
      const session = await activeSession({
        allowInvalid: true,
        timeoutMs: Math.max(1, Math.min(10000, Math.floor(deadline - performance.now()))),
      });
      if (session?.shutdownError)
        throw new ConsoleError(
          `Console cleanup failed: ${session.shutdownError}. Run console stop to retry.`,
          409
        );
      if (!session?.draining) return session;
      sawDraining = true;
    } catch (error) {
      // A verified draining instance may close its socket just before its PID exits.
      if (!sawDraining || error instanceof ConsoleError) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new ConsoleError('The console is still shutting down. Try opening it again shortly.', 409);
}

export async function runConsoleSupervisor(): Promise<void> {
  const release = await claimConsoleServerLock(home());
  try {
    if (await activeSession({ allowInvalid: true }))
      throw new ConsoleError('A console service is already running.');
    const { getConsoleHtml } = await import('./web.js');
    const registry = new ConsoleProjects(getMakerProjectRegistryPath(), {
      legacyFilename: getLegacyMakerProjectRegistryPath(),
    });
    const instanceId = randomUUID();
    const userHost = process.argv[2] === 'console' && process.argv[3] === 'serve';
    const previewOwner = new PreviewOwner();
    const lastPortPath = path.join(home(), 'last-port');
    const readSavedPort = (): number | undefined => {
      try {
        const n = Number(fs.readFileSync(lastPortPath, 'utf8').trim());
        return Number.isInteger(n) && n >= 1024 && n <= 65535 ? n : undefined;
      } catch {
        return undefined;
      }
    };
    const rawPreferredPort = Number(process.env.TAPTAP_MAKER_CONSOLE_PORT);
    const preferredPort =
      Number.isInteger(rawPreferredPort) && rawPreferredPort >= 1024 && rawPreferredPort <= 65535
        ? rawPreferredPort
        : readSavedPort();
    const server = await startConsoleServer({
      registry,
      preferredPort,
      hasActivePreview: () => previewOwner.active,
      closePreviews: () => previewOwner.close(),
      fetchRuntimeRelease: (signal) => fetchRuntimeRelease(signal),
      fetchWebRuntimeRelease: (signal) => fetchWebRuntimeRelease(signal),
      html: getConsoleHtml(),
      version: VERSION,
      packageRoot: path.dirname(path.dirname(path.resolve(process.argv[1]))),
      distribution: process.env.TAPTAP_MAKER_DISTRIBUTION,
      historyFile: path.join(home(), 'tasks.json'),
      preferencesFile: path.join(home(), 'preferences.json'),
      workbenchSettingsFile: path.join(home(), 'workbench-settings.json'),
      openGuardFile: path.join(home(), 'open-guard.json'),
      instanceId,
      ...consoleSessionStatusOptions(),
      execute: createConsoleExecutor({
        entry: process.argv[1],
        previewOwner,
      }),
      onDraining: () => {
        const current = readSession(true);
        if (current?.instanceId === instanceId)
          writePrivateJson(sessionPath(), { ...current, draining: true });
      },
    });
    const record: Session = {
      schema: 1,
      origin: server.origin,
      instanceId,
      pid: process.pid,
      launcher: launcherIdentity(),
      userHost,
      version: VERSION,
      entry: fs.realpathSync(process.argv[1]),
      startedAt: new Date().toISOString(),
    };
    try {
      writePrivateJson(sessionPath(), record);
      const boundPort = /^http:\/\/127\.0\.0\.1:([1-9][0-9]{0,4})$/.exec(server.origin)?.[1];
      if (boundPort) {
        try {
          fs.writeFileSync(lastPortPath, boundPort, 'utf8');
        } catch {
          /* best-effort port reuse hint */
        }
      }
    } catch (error) {
      await server.close();
      throw error;
    }
    const cleanup = (): void => {
      try {
        if (readSession()?.instanceId === instanceId) fs.unlinkSync(sessionPath());
      } catch {
        /* Never remove a session owned by another process. */
      }
      release();
    };
    const shutdown = (): void => {
      void server.close().catch(() => {});
    };
    process.once('exit', cleanup);
    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
    void server.closed.then(() => {
      cleanup();
      process.removeListener('exit', cleanup);
      process.removeListener('SIGTERM', shutdown);
      process.removeListener('SIGINT', shutdown);
    });
  } catch (error) {
    release();
    throw error;
  }
}

export async function claimConsoleServerLock(directory: string): Promise<() => void> {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  return claimOwnedLock(path.join(directory, 'server.lock'));
}

async function claimOwnedLock(filename: string): Promise<() => void> {
  filename = path.join(fs.realpathSync(path.dirname(filename)), path.basename(filename));
  const identity = `${process.pid}:${randomUUID()}`;
  // New acquisition and stale-owner recovery share the same guard. Otherwise
  // recovery can unlink a replacement acquired after the old owner exits.
  const recoveryFilename = filename + '.recovery';
  const releaseMutex = await claimRecoveryMutex(filename);
  try {
    await claimRecoveryGuard(recoveryFilename, identity);
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        fs.writeFileSync(filename, identity, { flag: 'wx', mode: 0o600 });
        return () => {
          try {
            if (fs.readFileSync(filename, 'utf8') === identity) fs.unlinkSync(filename);
          } catch {
            /* Preserve a replacement lock. */
          }
        };
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        const previous = readConsoleLock(filename);
        if (!previous || (await reclaimStaleConsoleLock(filename, previous))) continue;
        throw consoleLockConflict(filename, previous);
      }
    }
    throw new ConsoleError('Console ownership changed during startup. Try again.');
  } finally {
    try {
      removeOwnedFile(recoveryFilename, identity);
    } finally {
      await releaseMutex();
    }
  }
}

function claimRecoveryMutex(filename: string): Promise<() => Promise<void>> {
  return claimSharedRecoveryMutex(
    filename,
    (port) =>
      new ConsoleError(
        `Console ownership recovery is busy (preferred loopback port ${port} is in use). Try again.`,
        409
      )
  );
}

async function claimRecoveryGuard(filename: string, identity: string): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    let descriptor: number;
    try {
      descriptor = fs.openSync(filename, 'wx', 0o600);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      const previous = readConsoleLock(filename);
      if (!previous || (await reclaimStaleConsoleLock(filename, previous))) continue;
      throw consoleLockConflict(filename, previous);
    }
    try {
      fs.writeFileSync(descriptor, identity, 'utf8');
    } catch (error) {
      fs.unlinkSync(filename);
      throw error;
    } finally {
      fs.closeSync(descriptor);
    }
    return;
  }
  throw new ConsoleError('Console ownership recovery changed during startup.', 409);
}

const EMPTY_CONSOLE_LOCK_GRACE_MS = 2000;
type ConsoleLock = { content: string; modified: number; inode: number; device: number };

function readConsoleLock(filename: string): ConsoleLock | undefined {
  try {
    const info = fs.lstatSync(filename);
    if (!info.isFile()) throw new ConsoleError('Invalid console ownership lock at ' + filename);
    return {
      content: fs.readFileSync(filename, 'utf8'),
      modified: info.mtimeMs,
      inode: info.ino,
      device: info.dev,
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

function lockOwnerPid(lock: ConsoleLock): number {
  return Number(lock.content.split(':')[0]);
}

async function isStaleConsoleLock(lock: ConsoleLock): Promise<boolean> {
  if (lock.content === '') return Date.now() - lock.modified >= EMPTY_CONSOLE_LOCK_GRACE_MS;
  return hasProcessOwnerExited(lockOwnerPid(lock), lock.modified);
}

function consoleLockConflict(filename: string, lock: ConsoleLock): ConsoleError {
  const pid = lockOwnerPid(lock);
  if (Number.isInteger(pid) && pid > 0) {
    return new ConsoleError(
      'A console supervisor or launcher is already running, or its exit is unverified (PID ' +
        pid +
        ', lock ' +
        filename +
        ').',
      409
    );
  }
  return new ConsoleError(
    'Invalid console ownership lock at ' + filename + '; owner could not be verified.'
  );
}

// Only called while holding the publication/reclamation socket mutex.
async function reclaimStaleConsoleLock(filename: string, previous: ConsoleLock): Promise<boolean> {
  if (previous.content === '') {
    const deadline = previous.modified + EMPTY_CONSOLE_LOCK_GRACE_MS;
    for (;;) {
      const remaining = Math.ceil(deadline - Date.now());
      // File timestamps can include fractional milliseconds, while Date.now() cannot.
      if (remaining <= 0 || remaining > EMPTY_CONSOLE_LOCK_GRACE_MS + 1) break;
      await new Promise((resolve) => setTimeout(resolve, remaining));
    }
  }
  // The process probe may take time. Re-read after it, immediately before unlink.
  const stale = await isStaleConsoleLock(previous);
  const current = readConsoleLock(filename);
  if (!current) return true;
  if (
    !stale ||
    current.content !== previous.content ||
    current.modified !== previous.modified ||
    current.inode !== previous.inode ||
    current.device !== previous.device
  )
    return false;
  try {
    fs.unlinkSync(filename);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  return true;
}

function removeOwnedFile(filename: string, identity: string): void {
  try {
    if (fs.readFileSync(filename, 'utf8') === identity) fs.unlinkSync(filename);
  } catch {
    // Preserve a replacement guard.
  }
}

async function ensureSession(allowLegacy = false): Promise<Session> {
  fs.mkdirSync(home(), { recursive: true, mode: 0o700 });
  const existing = await availableSession();
  if (existing) {
    ensureSessionLauncher(existing);
    return existing;
  }
  const lock = path.join(home(), 'launch.lock');
  let releaseLaunch: (() => void) | undefined;
  let launchConflict: ConsoleError | undefined;
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      releaseLaunch = await claimOwnedLock(lock);
      break;
    } catch (error) {
      if (!(error instanceof ConsoleError) || error.status !== 409) throw error;
      launchConflict = error;
      const launched = await availableSession();
      if (launched) {
        ensureSessionLauncher(launched);
        return launched;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  if (!releaseLaunch)
    throw (
      launchConflict ??
      new ConsoleError('Another console launch is in progress. Try again shortly.', 409)
    );
  try {
    const launched = await availableSession();
    if (launched) {
      ensureSessionLauncher(launched);
      return launched;
    }
    const logFile = path.join(home(), 'server.log');
    const launch = await launchConsoleServerProcess({
      execPath: process.execPath,
      execArgv: process.execArgv,
      entry: process.argv[1],
      cwd: home(),
      logFile,
      env: process.env,
      legacy: allowLegacy,
    });
    for (let attempt = 0; attempt < 80; attempt++) {
      const failure = launch.failure();
      if (failure) throw failure;
      const session = readSession(true);
      if (session && (!launch.expectedPid || session.pid === launch.expectedPid)) {
        const active = await availableSession();
        if (active) {
          ensureSessionLauncher(active);
          return active;
        }
      }
      if (launch.exited()) break;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    // 只回收本次未发布的启动子进程。已发布的 session 可能正在服务其他调用方，
    // 记录损坏时无法确认是否已发布；Windows wrapper PID 也不是 session.pid。
    const published = readSession(true);
    if (
      published
        ? launch.expectedPid && published.pid !== launch.expectedPid
        : !fs.existsSync(sessionPath())
    ) {
      launch.stopUnpublished();
    }
    for (const name of ['server.lock.recovery', 'server.lock']) {
      const filename = path.join(home(), name);
      const owner = readConsoleLock(filename);
      if (owner && !(await isStaleConsoleLock(owner))) throw consoleLockConflict(filename, owner);
    }
    throw new ConsoleError(
      'Console did not start. Inspect ' + logFile + ' for the launcher error.'
    );
  } finally {
    releaseLaunch();
  }
}

export async function canvasConsoleConnection(projectPath: string) {
  if (!path.isAbsolute(projectPath)) throw new ConsoleError('--target-dir 必须是项目绝对路径。');
  const { previewProject } = await import('../preview/protocol.js');
  previewProject(projectPath);
  const session = await ensureSession();
  const project = await request(session, '/api/projects', { path: projectPath });
  return {
    url: session.origin + '/canvas?project=' + encodeURIComponent(project.key),
    transfer: async (route: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers);
      headers.set('Origin', session.origin);
      const response = await fetch(
        session.origin + '/api/projects/' + encodeURIComponent(project.key) + '/canvases' + route,
        {
          ...init,
          headers,
          signal: AbortSignal.timeout(60000),
          redirect: 'error',
        }
      );
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        throw new ConsoleError(body.error || '素材传输失败：' + response.status, response.status);
      }
      return response;
    },
    request: (route: string, body?: unknown, timeoutMs?: number) =>
      request(
        session,
        '/api/projects/' + encodeURIComponent(project.key) + '/canvases' + route,
        body,
        timeoutMs
      ),
  };
}

function svgCanvasUrl(origin: string, canvasId: string, projectKey?: string) {
  const url = new URL('/svg-editor/', origin);
  if (projectKey) url.searchParams.set('project', projectKey);
  url.searchParams.set('canvasId', canvasId);
  return url.toString();
}

export async function svgEditorContext(projectPath?: string) {
  const session = await activeSession({ timeoutMs: 2500 });
  if (!session || session.draining) return { status: 'offline' as const };
  const projectKey = projectPath ? makerProjectKey(fs.realpathSync.native(projectPath)) : undefined;
  const base = projectKey ? '/api/projects/' + projectKey + '/svg-editor' : '/api/svg-editor';
  const context = await request(session, base + '/active-views', undefined, 2500);
  return {
    ...context,
    origin: session.origin,
    ...(projectKey ? { projectKey } : {}),
    ...(context.status === 'active' && typeof context.canvasId === 'string'
      ? { url: svgCanvasUrl(session.origin, context.canvasId, projectKey) }
      : {}),
  };
}

export async function openSvgEditorConsole(canvasId: string, projectPath?: string, noOpen = false) {
  const session = await ensureSession();
  const project = projectPath
    ? await request(session, '/api/projects', { path: projectPath })
    : undefined;
  const url = svgCanvasUrl(session.origin, canvasId, project?.key);
  if (!noOpen) openBrowser(url);
  return { url, ...(project ? { projectKey: project.key as string } : {}) };
}

export async function uiEditorConsoleConnection(projectPath: string) {
  const { previewProject } = await import('../preview/protocol.js');
  const root = previewProject(projectPath);
  const session = await ensureSession();
  const project = await request(session, '/api/projects', { path: root });
  return {
    projectKey: project.key as string,
    url: session.origin + '/ui-editor/?project=' + project.key,
    request: (route: string, body?: unknown) =>
      request(session, '/api/projects/' + project.key + '/ui-editor/render/' + route, body, 60000),
  };
}

export function detectHeadlessBrowserReason(options?: {
  noOpen?: boolean;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
}): string | undefined {
  if (options?.noOpen) return undefined;
  const env = options?.env ?? process.env;
  const platform = options?.platform ?? process.platform;
  const noBrowser = (env.TAPTAP_MAKER_NO_BROWSER || '').trim().toLowerCase();
  if (noBrowser === '1' || noBrowser === 'true' || noBrowser === 'yes') {
    return 'TAPTAP_MAKER_NO_BROWSER';
  }
  const ci = (env.CI || '').trim().toLowerCase();
  if (ci === '1' || ci === 'true') {
    return 'CI';
  }
  if (env.SSH_CONNECTION || env.SSH_TTY) {
    return 'SSH';
  }
  if (platform === 'linux' && !env.DISPLAY && !env.WAYLAND_DISPLAY) {
    return 'NO_DISPLAY';
  }
  return undefined;
}

export function isWorkbenchAutoOpenEnvDisabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const value = (env.TAPTAP_MAKER_WORKBENCH_AUTO_OPEN || '').trim().toLowerCase();
  return value === '0' || value === 'false' || value === 'no' || value === 'off';
}

export function isWorkbenchHostManaged(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.TAPTAP_MAKER_WORKBENCH_OPEN_MODE || '').trim().toLowerCase() === 'host';
}

export interface OpenWorkbenchOptions {
  targetDir?: string;
  page?: WorkbenchPage;
  uiFile?: string;
  templateCategory?: string;
  templateQ?: string;
  sessionId?: string;
  agentHost?: string;
  auto?: boolean;
  forceOpen?: boolean;
  noOpen?: boolean;
  waitCanvas?: boolean;
  legacyWmi?: boolean;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
}

export interface OpenWorkbenchResult {
  ok: boolean;
  status?: 'ready' | 'version_conflict';
  action?: OpenIntentAction | 'opened' | 'browser_launch_failed' | 'version_conflict';
  opened: boolean;
  should_open_url?: boolean;
  url?: string;
  instance_id?: string;
  bridge_ipc_path?: string;
  projectKey?: string;
  file?: string;
  service_running?: boolean;
  project_tab_active?: boolean;
  has_visible_tab?: boolean;
  canvas_page_ready?: boolean;
  canvas_page_id?: string;
  canvas_id?: string;
  auto_open_enabled?: boolean;
  navigation_queued?: boolean;
  headless_reason?: string;
  hint?: string;
  error?: string;
  recovery?: string;
}

export interface WorkbenchStatusSummary {
  serviceRunning: boolean;
  autoOpenWorkbench: boolean;
  preferences?: WorkbenchSettings;
  url?: string;
  tabsCount?: number;
  projectTabActive?: boolean;
  hasVisibleTab?: boolean;
  canvasPageReady?: boolean;
  canvasPageId?: string;
  versionConflict?: boolean;
}

export async function inspectWorkbenchStatus(targetDir?: string): Promise<WorkbenchStatusSummary> {
  let settings: WorkbenchSettings = readWorkbenchSettings(
    undefined,
    targetDir ? { projectDir: targetDir } : undefined
  );
  let session: Session | undefined;
  try {
    settings = readWorkbenchSettings(
      path.join(home(), 'workbench-settings.json'),
      targetDir ? { projectDir: targetDir } : undefined
    );
    session = readSession(true);
  } catch {
    return {
      serviceRunning: false,
      autoOpenWorkbench: settings.autoOpenWorkbench,
      preferences: settings,
    };
  }
  if (!session) {
    return {
      serviceRunning: false,
      autoOpenWorkbench: settings.autoOpenWorkbench,
      preferences: settings,
    };
  }
  try {
    let projectKey: string | undefined;
    let projectid: string | undefined;
    if (targetDir) {
      try {
        const registry = new ConsoleProjects(getMakerProjectRegistryPath(), {
          legacyFilename: getLegacyMakerProjectRegistryPath(),
        });
        const real = fs.realpathSync.native(targetDir);
        const matched = registry.list().find((item) => item.valid && item.path === real);
        if (matched) {
          projectKey = matched.key;
          projectid = matched.projectid || undefined;
          settings = readWorkbenchSettings(path.join(home(), 'workbench-settings.json'), {
            projectKey,
          });
        }
      } catch {
        // Read-only probe must ignore invalid/unregistered targetDir.
      }
    }
    const route = projectKey
      ? `/api/presence?project=${encodeURIComponent(projectKey)}`
      : '/api/presence';
    const state = await request(session, route, undefined, 150);
    if (state.instanceId !== session.instanceId) {
      return {
        serviceRunning: false,
        autoOpenWorkbench: settings.autoOpenWorkbench,
        preferences: settings,
      };
    }
    const query = new URLSearchParams();
    if (projectid) query.set('projectid', projectid);
    const url = `${session.origin}/${query.size ? '?' + query : ''}`;
    let versionConflict = false;
    try {
      ensureSessionLauncher(session);
    } catch {
      versionConflict = true;
    }
    return {
      serviceRunning: true,
      autoOpenWorkbench:
        typeof state.autoOpenWorkbench === 'boolean'
          ? state.autoOpenWorkbench
          : settings.autoOpenWorkbench,
      preferences: settings,
      url,
      tabsCount: typeof state.tabsCount === 'number' ? state.tabsCount : 0,
      projectTabActive: state.projectTabActive === true,
      hasVisibleTab: state.hasVisibleTab === true,
      canvasPageReady: state.canvasPageReady === true,
      ...(typeof state.canvasPageId === 'string' ? { canvasPageId: state.canvasPageId } : {}),
      ...(versionConflict ? { versionConflict: true } : {}),
    };
  } catch {
    return {
      serviceRunning: false,
      autoOpenWorkbench: settings.autoOpenWorkbench,
      preferences: settings,
    };
  }
}

export async function openBrowser(
  url: string,
  platform: NodeJS.Platform = process.platform
): Promise<{ ok: true } | { ok: false; error: string; code?: string }> {
  const [command, args] =
    platform === 'win32'
      ? (['rundll32.exe', ['url.dll,FileProtocolHandler', url]] as const)
      : platform === 'darwin'
        ? (['open', [url]] as const)
        : (['xdg-open', [url]] as const);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: { ok: true } | { ok: false; error: string; code?: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(command, [...args], {
        stdio: 'ignore',
        detached: true,
        windowsHide: true,
        shell: false,
      });
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code;
      finish({
        ok: false,
        error: String(
          sanitizeDiagnosticValue(error instanceof Error ? error.message : String(error))
        ),
        ...(code ? { code } : {}),
      });
      return;
    }
    const timer = setTimeout(() => {
      finish({ ok: true });
    }, 2000);
    timer.unref?.();
    child.once('spawn', () => {
      child.unref();
      finish({ ok: true });
    });
    child.once('error', (error) => {
      const code = (error as NodeJS.ErrnoException)?.code;
      process.stderr.write(
        'Browser could not be opened automatically. Use the returned workbench URL.\n'
      );
      finish({
        ok: false,
        error: String(
          sanitizeDiagnosticValue(error instanceof Error ? error.message : String(error))
        ),
        ...(code ? { code } : {}),
      });
    });
  });
}

function sanitizeAgentHostParam(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, 32);
  return cleaned || undefined;
}

function buildWorkbenchUrl(options: {
  origin: string;
  project?: { key: string; projectid?: string };
  duplicateProjectId?: boolean;
  page?: WorkbenchPage;
  uiFile?: string;
  templateCategory?: string;
  templateQ?: string;
  agentHost?: string;
}): string {
  const query = new URLSearchParams();
  if (options.project?.projectid) {
    query.set('projectid', options.project.projectid);
    if (options.duplicateProjectId || options.page === 'ui-editor') {
      query.set('checkout', options.project.key);
    }
  } else if (options.project?.key) {
    query.set('project', options.project.key);
  }
  if (options.page && options.page !== 'overview') {
    query.set('page', options.page);
  }
  if (options.page === 'ui-editor' && options.uiFile) {
    query.set('ui', options.uiFile);
  }
  if (options.page === 'canvas') {
    if (options.templateCategory) query.set('category', options.templateCategory);
    if (options.templateQ) query.set('template_q', options.templateQ);
  }
  if (options.agentHost) {
    query.set('agent_host', options.agentHost);
  }
  return `${options.origin}/${query.size ? '?' + query : ''}`;
}

export async function openWorkbench(
  options: OpenWorkbenchOptions = {}
): Promise<OpenWorkbenchResult> {
  if (options.page !== undefined && !isWorkbenchPage(options.page)) {
    throw new ConsoleError('不支持的制造工作台页面参数。', 400);
  }
  if (options.sessionId !== undefined && !isValidWorkbenchSessionId(options.sessionId)) {
    throw new ConsoleError('session_id 格式无效，需为 1～128 位字母、数字或 . _ : -。', 400);
  }
  let target = options.targetDir;
  if (target) {
    if (!path.isAbsolute(target)) {
      throw new ConsoleError('--target-dir must be an absolute project path.');
    }
    const { previewProject } = await import('../preview/protocol.js');
    target = previewProject(target);
  }

  const env = options.env ?? process.env;
  const localSettings = readWorkbenchSettings(
    path.join(home(), 'workbench-settings.json'),
    target ? { projectDir: target } : undefined
  );
  const autoOpenEnabled = localSettings.autoOpenWorkbench && !isWorkbenchAutoOpenEnvDisabled(env);
  const effectiveNoOpen =
    options.noOpen !== undefined ? options.noOpen === true : isWorkbenchHostManaged(env);

  // Fast-path: when auto-opening is disabled by user setting or env, do not spin up a new service.
  if (options.auto === true && !options.forceOpen && !autoOpenEnabled) {
    const existing = await activeSession({ allowInvalid: true, timeoutMs: 250 }).catch(
      () => undefined
    );
    return {
      ok: true,
      status: 'ready',
      action: 'auto_open_disabled',
      opened: false,
      ...(existing ? { url: `${existing.origin}/` } : {}),
      service_running: Boolean(existing),
      auto_open_enabled: false,
      hint: `用户已关闭「自动开启 ${MAKER_WORKBENCH_NAME}」设置，本次未自动打开；仅在用户主动要求打开时才开启。`,
    };
  }

  let session: Session;
  try {
    session = await ensureSession(options.legacyWmi === true);
  } catch (error) {
    if (error instanceof ConsoleError && error.status === 409) {
      return {
        ok: false,
        status: 'version_conflict',
        action: 'version_conflict',
        opened: false,
        error: String(sanitizeDiagnosticValue(error.message)),
        recovery: `先在原${MAKER_WORKBENCH_NAME}保存未保存的画布或编辑，执行 console stop 关闭旧服务后重新打开；如仍看到旧版页面，可手动关闭它。`,
      };
    }
    throw error;
  }

  const project = target
    ? ((await request(session, '/api/projects', { path: target })) as {
        key: string;
        projectid?: string;
      })
    : undefined;
  let duplicateProjectId = false;
  if (project?.projectid) {
    const state = await request(session, '/api/state');
    duplicateProjectId =
      Array.isArray(state.projects) &&
      state.projects.filter((item: { projectid?: string }) => item.projectid === project.projectid)
        .length > 1;
  }

  const agentHost = sanitizeAgentHostParam(options.agentHost ?? env.TAPTAP_MAKER_AGENT_HOST);
  const url = buildWorkbenchUrl({
    origin: session.origin,
    project,
    duplicateProjectId,
    page: options.page,
    uiFile: options.uiFile,
    templateCategory: options.templateCategory,
    templateQ: options.templateQ,
    agentHost,
  });

  const headlessReason = detectHeadlessBrowserReason({
    noOpen: effectiveNoOpen,
    env,
    platform: options.platform,
  });

  let intent: OpenIntentResult;
  try {
    intent = (await request(session, '/api/workbench/open-intent', {
      projectKey: project?.key,
      page: options.page,
      templateCategory: options.templateCategory,
      templateQ: options.templateQ,
      uiFile: options.uiFile,
      sessionId: options.sessionId,
      auto: options.auto === true,
      forceOpen: options.forceOpen === true,
      noOpen: effectiveNoOpen,
      headlessReason,
    })) as OpenIntentResult;
  } catch (error) {
    // Graceful fallback if talking to an older server lacking /api/workbench/open-intent.
    if (error instanceof ConsoleError && error.status === 404) {
      await request(session, '/api/activity', {});
      intent = {
        shouldOpen: !effectiveNoOpen && !headlessReason,
        shouldOpenUrl: effectiveNoOpen && !headlessReason,
        action: headlessReason
          ? 'headless_url_only'
          : effectiveNoOpen
            ? 'url_only'
            : 'open_browser',
        serviceRunning: true,
        projectTabActive: false,
        hasVisibleTab: false,
        canvasPageReady: false,
        autoOpenWorkbench: autoOpenEnabled,
        navigationQueued: false,
      };
    } else {
      throw error;
    }
  }

  let opened = false;
  let action: OpenWorkbenchResult['action'] = intent.action;
  let launchError: string | undefined;
  let hint: string;

  if (intent.shouldOpen) {
    const launch = await openBrowser(url, options.platform);
    if (launch.ok) {
      opened = true;
      action = 'opened';
      hint = `已在浏览器中打开${MAKER_WORKBENCH_NAME}：${url}`;
    } else {
      opened = false;
      action = 'browser_launch_failed';
      launchError = launch.error;
      await request(session, '/api/workbench/open-failed', { projectKey: project?.key }).catch(
        () => {}
      );
      const sandboxTip =
        launch.code === 'EPERM' || launch.code === 'EACCES'
          ? '（检测到权限或沙箱限制，请检查客户端权限后重试）'
          : '';
      hint = `本地${MAKER_WORKBENCH_NAME}服务已就绪，但无法自动拉起系统浏览器${sandboxTip}，请手动访问：${url}`;
    }
  } else if (intent.action === 'reused_tab') {
    hint = intent.navigationQueued
      ? `${MAKER_WORKBENCH_NAME}已在浏览器打开，已向当前标签页发送切页提示（未重复弹窗）：${url}`
      : `${MAKER_WORKBENCH_NAME}已在浏览器打开，已直接复用当前标签页（未重复弹窗）：${url}`;
  } else if (intent.action === 'cooldown_reused') {
    hint = `${MAKER_WORKBENCH_NAME}刚刚已发起打开，正在加载中（跳过重复弹窗）：${url}`;
  } else if (intent.action === 'auto_suppressed') {
    hint = `当前对话已自动打开过该项目的${MAKER_WORKBENCH_NAME}，本次跳过自动弹窗；如需查看可访问：${url}`;
  } else if (intent.action === 'auto_open_disabled') {
    hint = `用户已关闭「自动开启 ${MAKER_WORKBENCH_NAME}」设置，本次未自动弹窗；如需查看可访问：${url}`;
  } else if (intent.action === 'headless_url_only') {
    hint = `当前环境（${headlessReason}）不支持自动拉起浏览器，${MAKER_WORKBENCH_NAME}本地服务已启动，请手动访问：${url}`;
  } else {
    hint = `${MAKER_WORKBENCH_NAME}本地服务已就绪（no_open），如客户端具备内置浏览器请直接打开：${url}`;
  }

  let canvasPageReady = intent.canvasPageReady;
  let canvasPageId = intent.canvasPageId;
  let canvasId: string | undefined;

  if (
    options.waitCanvas === true &&
    project &&
    !canvasPageReady &&
    action !== 'headless_url_only' &&
    action !== 'auto_open_disabled' &&
    action !== 'auto_suppressed' &&
    action !== 'browser_launch_failed' &&
    action !== 'url_only'
  ) {
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      try {
        const pages = (await request(
          session,
          `/api/projects/${encodeURIComponent(project.key)}/canvases/automation/pages`,
          undefined,
          2000
        )) as Array<{ id: string; canvasId: string }>;
        if (Array.isArray(pages) && pages.length > 0) {
          canvasPageReady = true;
          canvasPageId = pages[0].id;
          canvasId = pages[0].canvasId;
          break;
        }
      } catch {
        // Keep waiting until deadline.
      }
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }

  let bridgeIpcPath: string | undefined;
  try {
    const health = (await request(session, '/api/health', undefined, 1000)) as {
      bridgeIpcPath?: unknown;
    };
    if (typeof health.bridgeIpcPath === 'string' && health.bridgeIpcPath) {
      bridgeIpcPath = health.bridgeIpcPath;
    }
  } catch {
    // Best-effort read-only discovery for host agent bridges.
  }

  return {
    ok: true,
    status: 'ready',
    action,
    opened,
    should_open_url: intent.shouldOpenUrl === true,
    url,
    ...(session.instanceId ? { instance_id: session.instanceId } : {}),
    ...(bridgeIpcPath ? { bridge_ipc_path: bridgeIpcPath } : {}),
    projectKey: project?.key,
    ...(options.uiFile ? { file: options.uiFile } : {}),
    service_running: true,
    project_tab_active: intent.projectTabActive || opened,
    has_visible_tab: intent.hasVisibleTab || opened,
    canvas_page_ready: canvasPageReady,
    ...(canvasPageId ? { canvas_page_id: canvasPageId } : {}),
    ...(canvasId ? { canvas_id: canvasId } : {}),
    auto_open_enabled: intent.autoOpenWorkbench,
    navigation_queued: intent.navigationQueued,
    ...(headlessReason ? { headless_reason: headlessReason } : {}),
    ...(launchError ? { error: launchError } : {}),
    hint,
  };
}

export async function openUiEditorConsole(projectPath: string, file: string, noOpen?: boolean) {
  const { previewProject } = await import('../preview/protocol.js');
  const { inspectUiDocument } = await import('../uiEditor/documents.js');
  const root = previewProject(projectPath);
  await inspectUiDocument(root, file);
  const result = await openWorkbench({
    targetDir: root,
    page: 'ui-editor',
    uiFile: file,
    noOpen,
  });
  if (!result.ok) {
    throw new ConsoleError(result.error || '无法打开制造工作台 UI 编辑器。', 409);
  }
  return {
    ok: true,
    url: result.url!,
    projectKey: result.projectKey,
    file,
    opened: result.opened,
    action: result.action,
  };
}

export async function startConsolePreview(
  projectPath: string,
  signal: AbortSignal,
  options?: { target?: PreviewTarget; authMode?: PreviewAuthMode }
): Promise<Record<string, unknown>> {
  const session = await ensureSession();
  if (signal.aborted) throw new Error('CANCELLED');
  const project = await request(session, '/api/projects', { path: projectPath });
  if (signal.aborted) throw new Error('CANCELLED');
  const task = await request(session, '/api/tasks', {
    projectKey: project.key,
    action: 'preview.start',
    ...(options?.target ? { previewTarget: options.target } : {}),
    ...(options?.authMode ? { previewAuthMode: options.authMode } : {}),
  });
  const deadline = Date.now() + 360000;
  while (!signal.aborted && Date.now() < deadline) {
    const state = await request(session, '/api/state');
    const current = state.tasks.find((item: { id: string }) => item.id === task.id);
    if (!current)
      throw new Error('Preview task outcome unknown; inspect the console before retrying.');
    if (current.status !== 'running')
      return {
        ...current.result,
        ok: current.status === 'succeeded',
        task_id: task.id,
        console_url: session.origin,
        ...(current.error ? { error: current.error } : {}),
      };
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return {
    ok: false,
    result: 'UNDETERMINED',
    task_id: task.id,
    console_url: session.origin,
    error: 'Preview request was submitted. Inspect the console; do not retry automatically.',
  };
}

export async function runConsoleCli(
  action: string | undefined,
  options: Record<string, string | boolean>
): Promise<void> {
  if (action === 'serve') {
    await runConsoleSupervisor();
    return;
  }
  if (action === 'status' || action === 'stop') {
    const session = await activeSession();
    if (!session) {
      process.stdout.write(JSON.stringify({ ok: true, running: false }) + '\n');
      return;
    }
    if (action === 'stop') await request(session, '/api/shutdown', {});
    process.stdout.write(
      JSON.stringify({
        ok: action === 'stop' || !session.shutdownError,
        running: true,
        origin: session.origin,
        console: {
          version: session.version ?? null,
          entry: session.entry ?? null,
          startedAt: session.startedAt ?? null,
          pid: session.pid,
          launcher: session.launcher,
        },
        cli: {
          version: VERSION,
          entry: fs.realpathSync(process.argv[1]),
          launcher: launcherIdentity(),
        },
        draining: action === 'stop' || session.draining,
        ...(action === 'status' && session.shutdownError ? { error: session.shutdownError } : {}),
      }) + '\n'
    );
    return;
  }
  if (action !== 'open') throw new ConsoleError('Use console open|status|stop.');
  const target = typeof options.target_dir === 'string' ? options.target_dir : undefined;
  const page = typeof options.page === 'string' ? options.page : undefined;
  if (page !== undefined && !isWorkbenchPage(page)) {
    throw new ConsoleError('不支持的 --page 参数。');
  }
  const templateCategory =
    typeof options.category === 'string'
      ? options.category
      : typeof options.template_category === 'string'
        ? options.template_category
        : undefined;
  const templateQ = typeof options.template_q === 'string' ? options.template_q : undefined;
  const sessionId = typeof options.session_id === 'string' ? options.session_id : undefined;
  const agentHost = typeof options.agent_host === 'string' ? options.agent_host : undefined;

  let result: OpenWorkbenchResult;
  try {
    result = await openWorkbench({
      targetDir: target,
      page,
      templateCategory,
      templateQ,
      sessionId,
      agentHost,
      auto: options.auto === true,
      forceOpen: options.force_open === true,
      ...(options.no_open !== undefined ? { noOpen: options.no_open === true } : {}),
      waitCanvas: options.wait_canvas === true,
      legacyWmi: options.legacy_wmi === true,
    });
  } catch (error) {
    if (options.json === true) {
      process.stdout.write(
        JSON.stringify({
          ok: false,
          error: sanitizeDiagnosticValue(error instanceof Error ? error.message : String(error)),
        }) + '\n'
      );
      process.exitCode = 1;
      return;
    }
    throw error;
  }
  if (!result.ok) {
    if (options.json === true) {
      process.stdout.write(JSON.stringify(result) + '\n');
      process.exitCode = 1;
      return;
    }
    throw new ConsoleError(result.error || `无法打开${MAKER_WORKBENCH_NAME}。`, 409);
  }
  process.stdout.write(JSON.stringify(result, null, options.json ? undefined : 2) + '\n');
}
