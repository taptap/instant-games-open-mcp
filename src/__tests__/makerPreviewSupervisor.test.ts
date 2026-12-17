import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import {
  previewDirectory,
  previewRoundDirectory,
  readPreviewRecord,
  runtimeDirectory,
  writePrivateJson,
  type PreviewRecord,
} from '../maker/preview/protocol.js';
import { preflightPreview, PreviewRuntime, probeRuntime } from '../maker/preview/runtime.js';
import { ensurePreviewRuntimeResources } from '../maker/preview/runtimeResources.js';
import { buildWindowsPreviewLaunchScripts } from '../maker/preview/processLauncher.js';
import {
  PreviewSession,
  previewStatus,
  requestPreview,
  runPreviewSupervisor,
} from '../maker/preview/session.js';
import { runPreviewCli, executePreviewOperation } from '../maker/cli/preview.js';
import { PreviewOwner } from '../maker/preview/owner.js';
import { claimRecoveryMutex } from '../maker/system/recoveryMutex.js';

jest.mock('node:child_process', () => ({
  ...jest.requireActual('node:child_process'),
  spawn: jest.fn(),
}));

jest.mock('../maker/preview/processLauncher.js', () => ({
  ...jest.requireActual('../maker/preview/processLauncher.js'),
  launchPreviewSupervisorProcess: async () => {
    const child = spawn('node', ['fixture-supervisor']);
    let failure: Error | undefined;
    child.on('error', (error) => {
      failure = error;
    });
    return {
      failure: () => failure,
      exited: () => child.exitCode !== null,
      stopUnpublished: () => {
        child.kill();
        return true;
      },
    };
  },
}));

// Keep the real supervisor HTTP channel, session state machine and persistence.
// Only the native Runtime boundary is simulated, including a failed-but-alive process.
jest.mock('../maker/preview/runtime.js', () => {
  class Runtime {
    static mode = 'fail';
    static holdStop = false;
    static instances: Runtime[] = [];
    processAlive = false;
    pid = 42;
    errors: string[] = [];
    artifacts: unknown[] = [];
    logs = { read: () => ({ logs: [] }) };
    launchMode = 'local_manifest';
    isReady = false;
    stops = 0;
    release?: () => void;
    releaseStop?: () => void;
    constructor(
      _executable: string,
      _identity: unknown,
      readonly directory: string,
      readonly changed: (state: string) => void
    ) {
      Runtime.instances.push(this);
    }
    async start(): Promise<void> {
      fs.mkdirSync(path.join(this.directory, 'source'), { recursive: true });
      fs.writeFileSync(path.join(this.directory, 'source', 'marker'), 'owned source');
      if (Runtime.mode === 'delayed') {
        await new Promise<void>((resolve) => {
          this.release = resolve;
        });
        throw new Error('CANCELLED');
      }
      this.processAlive = Runtime.mode !== 'fail';
      if (Runtime.mode !== 'running') throw new Error('fixture preparation failure');
      this.changed('running');
    }
    async stop(): Promise<void> {
      this.stops++;
      this.processAlive = false;
      this.release?.();
      if (Runtime.holdStop)
        await new Promise<void>((resolve) => {
          this.releaseStop = resolve;
        });
      this.changed('stopped');
    }
    crash(): void {
      this.processAlive = false;
      this.errors.push('fixture native crash');
      this.changed('failed');
    }
  }
  return {
    PreviewRuntime: Runtime,
    preflightPreview: jest.fn(async () => ({ entry: 'main.lua' })),
    probeRuntime: jest.fn(async () => ({
      protocol_version: 0,
      runtime_version: 'fixture',
      platform: process.platform,
      arch: 'fixture',
      capabilities: [],
    })),
  };
});
jest.mock('../maker/preview/runtimeResources.js', () => ({
  ensurePreviewRuntimeResources: jest.fn(() => ({ fallbackFont: 'existing', warnings: [] })),
}));

const runtime = PreviewRuntime as unknown as {
  mode: string;
  holdStop: boolean;
  instances: {
    processAlive: boolean;
    stops: number;
    crash(): void;
    release?: () => void;
    releaseStop?: () => void;
  }[];
};
let root: string;
let project: string;
let oldHome: string | undefined;
let record: PreviewRecord;
let signalListeners: Map<'SIGINT' | 'SIGTERM', NodeJS.SignalsListener[]>;

function pendingRecord(): PreviewRecord {
  return {
    protocol_version: 1,
    project_realpath: project,
    session_id: randomUUID(),
    reload_id: 0,
    supervisor_id: randomUUID(),
    supervisor_pid: 0,
    started_at: new Date().toISOString(),
    token: 'a'.repeat(64),
    port: 0,
    executable: path.join(root, 'runtime'),
    state: 'starting',
    runtime: {
      protocol_version: 0,
      runtime_version: 'fixture',
      platform: process.platform,
      arch: 'fixture',
      capabilities: [],
    },
  };
}

async function boot(): Promise<void> {
  record = pendingRecord();
  writePrivateJson(path.join(previewDirectory(project), 'session.json'), record);
  await runPreviewSupervisor(project);
  record = readPreviewRecord(project)!;
}

async function waitUntil(predicate: () => boolean | Promise<boolean>): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('Supervisor did not reach the expected state.');
}

async function isClosed(): Promise<boolean> {
  return requestPreview(record, 'status', {}, 200).then(
    () => false,
    () => true
  );
}

function denyPersistence(filename: string): jest.SpyInstance {
  const rename = fs.renameSync;
  return jest.spyOn(fs, 'renameSync').mockImplementation((source, destination) => {
    if (String(destination) === filename) throw new Error('ENOSPC: fixture disk full');
    rename(source, destination);
  });
}

async function callCli(
  action: string,
  runtimePath: string | null = path.join(root, 'runtime')
): Promise<Record<string, unknown>> {
  const stdout = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
  const exitCode = process.exitCode;
  process.exitCode = 0;
  try {
    await runPreviewCli(action, {
      target_dir: project,
      legacy_wmi: true,
      ...(runtimePath ? { runtime: runtimePath } : {}),
      json: true,
    });
    return JSON.parse(stdout.mock.calls.map(([text]) => String(text)).join(''));
  } finally {
    process.exitCode = exitCode;
    stdout.mockRestore();
    record = readPreviewRecord(project)!;
  }
}

async function availablePreviewProject(directory: string): Promise<string> {
  // Parallel CI jobs can already own the loopback port derived from a disposable project.
  // Only change the fixture before startup. Never replay a failed preview operation.
  const busy = new Error('Fixture preview lock port is occupied');
  for (let index = 0; index < 8; index++) {
    const candidate = path.join(directory, index ? 'project-' + index : 'project');
    fs.mkdirSync(candidate, { recursive: true });
    const locks = previewDirectory(candidate);
    fs.mkdirSync(locks, { recursive: true });
    try {
      const release = await claimRecoveryMutex(
        path.join(fs.realpathSync(locks), 'operation.lock'),
        () => busy
      );
      await release();
      return candidate;
    } catch (error) {
      if (error !== busy) throw error;
    }
  }
  throw busy;
}

beforeEach(async () => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'maker-supervisor-test-')));
  oldHome = process.env.TAPTAP_MAKER_HOME;
  process.env.TAPTAP_MAKER_HOME = path.join(root, 'home');
  project = await availablePreviewProject(root);
  writePrivateJson(path.join(project, '.maker-mcp', 'config.json'), { project_id: 'fixture' });
  fs.writeFileSync(path.join(root, 'runtime'), '');
  runtime.mode = 'fail';
  runtime.holdStop = false;
  runtime.instances = [];
  jest.mocked(ensurePreviewRuntimeResources).mockClear();
  jest.mocked(spawn).mockReset();
  jest.mocked(spawn).mockImplementation(() => {
    const child = Object.assign(new EventEmitter(), {
      pid: 12345,
      exitCode: null,
      unref: jest.fn(),
      kill: jest.fn(),
    });
    void runPreviewSupervisor(project, readPreviewRecord(project)?.session_id).catch((error) =>
      child.emit('error', error)
    );
    return child as unknown as ReturnType<typeof spawn>;
  });
  signalListeners = new Map(
    (['SIGINT', 'SIGTERM'] as const).map((signal) => [
      signal,
      process.listeners(signal) as NodeJS.SignalsListener[],
    ])
  );
});

test('CLI start repairs the shared managed Runtime before probing it', async () => {
  const installedExecutable = path.join(root, 'installed-runtime');
  fs.writeFileSync(installedExecutable, '');
  writePrivateJson(path.join(runtimeDirectory(), 'installation.json'), {
    install_state: 'ready',
    executable: installedExecutable,
  });
  runtime.mode = 'running';

  expect(await callCli('start', null)).toMatchObject({ ok: true, state: 'running' });
  expect(ensurePreviewRuntimeResources).toHaveBeenCalledWith(installedExecutable);
});

test('CLI start does not modify an explicitly supplied external Runtime', async () => {
  runtime.mode = 'running';

  expect(await callCli('start')).toMatchObject({ ok: true, state: 'running' });
  expect(ensurePreviewRuntimeResources).not.toHaveBeenCalled();
});

test('builds a Windows system-broker launch for the preview supervisor', () => {
  const scripts = buildWindowsPreviewLaunchScripts({
    execPath: 'C:\\Program Files\\nodejs\\node.exe',
    execArgv: ['--no-warnings'],
    entry: 'C:\\Maker\\dist\\maker.js',
    project: 'F:\\MiniGame\\mcp\\test-2',
    sessionId: 'fixture-launch-session',
    cwd: 'C:\\Maker\\Runtime',
    logFile: 'C:\\Maker\\preview\\supervisor.log',
    env: {
      PATH: 'C:\\Windows\\System32',
      TAPTAP_MAKER_HOME: 'C:\\Users\\Maker\\.taptap-maker',
      TAPTAP_MCP_MAC_TOKEN: 'must-not-leak',
    },
  });

  expect(scripts.broker).toContain('Invoke-CimMethod');
  expect(scripts.process).toContain('__maker-preview-supervisor');
  expect(scripts.process).toContain('F:\\MiniGame\\mcp\\test-2');
  expect(scripts.process).toContain("'fixture-launch-session'");
  expect(scripts.process).toContain('supervisor.log');
  expect(scripts.process).not.toContain('must-not-leak');
});

afterEach(async () => {
  if (record) await requestPreview(record, 'stop', {}, 1000).catch(() => {});
  await new Promise((resolve) => setTimeout(resolve, 25));
  for (const [signal, previous] of signalListeners) {
    for (const listener of process.listeners(signal))
      if (!previous.includes(listener as NodeJS.SignalsListener))
        process.removeListener(signal, listener);
  }
  if (oldHome === undefined) delete process.env.TAPTAP_MAKER_HOME;
  else process.env.TAPTAP_MAKER_HOME = oldHome;
  fs.rmSync(root, { recursive: true, force: true });
});

test('failed startup retires the real HTTP supervisor and retains verified failure evidence', async () => {
  await boot();
  expect(await requestPreview(record, 'start')).toMatchObject({
    state: 'failed',
    process_alive: false,
    ok: false,
  });
  await waitUntil(isClosed);
  expect(await previewStatus(project)).toMatchObject({
    state: 'failed',
    process_alive: false,
    supervisor_retired: true,
    ok: false,
    error: expect.stringContaining('fixture preparation failure'),
  });
  expect(
    JSON.parse(fs.readFileSync(path.join(previewRoundDirectory(record), 'result.json'), 'utf8'))
  ).toMatchObject({ state: 'failed', process_alive: false, supervisor_retired: true });
  expect(process.listeners('SIGTERM')).toEqual(signalListeners.get('SIGTERM'));
  expect(process.listeners('SIGINT')).toEqual(signalListeners.get('SIGINT'));
});

test.each(['session.json', 'result.json'])(
  'stop reports %s persistence failure without rejecting or losing confirmed exit',
  async (filename) => {
    record = pendingRecord();
    writePrivateJson(path.join(previewDirectory(project), 'session.json'), record);
    const session = new PreviewSession(record);
    runtime.mode = 'running';
    await session.start();
    const denied = denyPersistence(
      filename === 'session.json'
        ? path.join(previewDirectory(project), filename)
        : path.join(previewRoundDirectory(record), filename)
    );
    try {
      await expect(session.stop()).resolves.toMatchObject({
        state: 'stopped',
        process_alive: false,
        ok: false,
        error: expect.stringContaining('ENOSPC'),
      });
    } finally {
      denied.mockRestore();
      await session.stop();
    }
  }
);

test('initial state persistence failure returns a retireable failure without creating Runtime', async () => {
  record = pendingRecord();
  writePrivateJson(path.join(previewDirectory(project), 'session.json'), record);
  const session = new PreviewSession(record);
  const denied = denyPersistence(path.join(previewDirectory(project), 'session.json'));
  try {
    await expect(session.start()).resolves.toMatchObject({
      state: 'failed',
      ok: false,
      error: expect.stringContaining('ENOSPC'),
    });
    expect(runtime.instances).toHaveLength(0);
    expect(session.canRetireFailure).toBe(true);
  } finally {
    denied.mockRestore();
  }
});

test.each(['fail', 'failed-alive'])(
  'failure reporting preserves the launch error and live ownership when persistence fails (%s)',
  async (mode) => {
    record = pendingRecord();
    writePrivateJson(path.join(previewDirectory(project), 'session.json'), record);
    const session = new PreviewSession(record);
    runtime.mode = mode;
    const rename = fs.renameSync;
    const denied = jest.spyOn(fs, 'renameSync').mockImplementation((source, destination) => {
      if (runtime.instances.length && String(destination).endsWith('.json'))
        throw new Error('ENOSPC: fixture disk full');
      rename(source, destination);
    });
    try {
      const result = await session.start();
      expect(result).toMatchObject({ state: 'failed', ok: false });
      expect(result.error).toEqual(expect.stringContaining('fixture preparation failure'));
      expect(result.error).toEqual(expect.stringContaining('ENOSPC'));
      expect(session.canRetireFailure).toBe(mode === 'fail');
      expect(runtime.instances[0].stops).toBe(0);
    } finally {
      denied.mockRestore();
      await session.stop();
    }
  }
);

test.each(['stop', 'SIGTERM'])(
  'confirmed %s closes the HTTP supervisor while session persistence remains unavailable',
  async (action) => {
    runtime.mode = 'running';
    await boot();
    await requestPreview(record, 'start');
    const denied = denyPersistence(path.join(previewDirectory(project), 'session.json'));
    try {
      if (action === 'stop') {
        expect(await requestPreview(record, 'stop')).toMatchObject({
          state: 'stopped',
          process_alive: false,
          ok: false,
          error: expect.stringContaining('ENOSPC'),
        });
      } else {
        const listener = process
          .listeners('SIGTERM')
          .find((candidate) => !signalListeners.get('SIGTERM')!.includes(candidate));
        expect(listener).toBeDefined();
        listener!('SIGTERM');
      }
      await waitUntil(isClosed);
      expect(process.listeners('SIGTERM')).toEqual(signalListeners.get('SIGTERM'));
      expect(process.listeners('SIGINT')).toEqual(signalListeners.get('SIGINT'));
      expect(await previewStatus(project)).toMatchObject({
        process_alive: null,
        supervisor_retired: false,
      });
    } finally {
      denied.mockRestore();
    }
  }
);

test('crash callback persistence failure does not prevent failure retirement', async () => {
  runtime.mode = 'running';
  await boot();
  await requestPreview(record, 'start');
  const denied = denyPersistence(path.join(previewRoundDirectory(record), 'result.json'));
  try {
    expect(() => runtime.instances[0].crash()).not.toThrow();
    expect(await requestPreview(record, 'status')).toMatchObject({
      state: 'failed',
      process_alive: false,
      errors: ['fixture native crash'],
      error: expect.stringContaining('ENOSPC'),
    });
    await waitUntil(isClosed);
    expect(runtime.instances[0].stops).toBe(0);
    expect(await previewStatus(project)).toMatchObject({
      process_alive: null,
      supervisor_retired: false,
    });
  } finally {
    denied.mockRestore();
  }
});

test('unconfirmed stop with persistence failure retains control and allows a later stop', async () => {
  runtime.mode = 'running';
  await boot();
  await requestPreview(record, 'start');
  const stop = jest
    .spyOn(PreviewRuntime.prototype, 'stop')
    .mockRejectedValue(new Error('TIMEOUT: owned Runtime did not exit.'));
  const denied = denyPersistence(path.join(previewDirectory(project), 'session.json'));
  try {
    expect(await requestPreview(record, 'stop')).toMatchObject({
      state: 'failed',
      process_alive: true,
      ok: false,
      result: 'TIMEOUT',
      error: expect.stringContaining('TIMEOUT'),
    });
    await new Promise((resolve) => setTimeout(resolve, 1200));
    expect(await requestPreview(record, 'status')).toMatchObject({
      state: 'failed',
      process_alive: true,
      error: expect.stringContaining('ENOSPC'),
    });
  } finally {
    denied.mockRestore();
    stop.mockRestore();
  }
  expect(await requestPreview(record, 'stop')).toMatchObject({
    state: 'stopped',
    process_alive: false,
    ok: true,
  });
  await waitUntil(isClosed);
});

test.each([
  [new Error('Expected preview control failure.'), 'Expected preview control failure.'],
  ['Error: raw stack\n    at privateFunction (/private/file:1:1)', 'Unexpected preview error.'],
  [{ toString: (): string => 'private object diagnostics' }, 'Unexpected preview error.'],
])('control endpoint only serializes safe error messages (case %#)', async (error, message) => {
  await boot();
  const handle = jest.spyOn(PreviewSession.prototype, 'handle').mockRejectedValueOnce(error);
  try {
    expect(await requestPreview(record, 'status')).toMatchObject({
      ok: false,
      error: message,
    });
  } finally {
    handle.mockRestore();
  }
});

test('a later native crash retires the supervisor without losing runtime error evidence', async () => {
  runtime.mode = 'running';
  await boot();
  await requestPreview(record, 'start');
  runtime.instances[0].crash();
  await waitUntil(isClosed);
  expect(await previewStatus(project)).toMatchObject({
    state: 'failed',
    process_alive: false,
    supervisor_retired: true,
    errors: ['fixture native crash'],
    ok: false,
  });
});

test('preflight failure before Runtime creation also retires with retained diagnostics', async () => {
  jest.mocked(preflightPreview).mockRejectedValueOnce(new Error('fixture invalid entry'));
  await boot();
  expect(await requestPreview(record, 'start')).toMatchObject({ state: 'failed', ok: false });
  expect(runtime.instances).toHaveLength(0);
  await waitUntil(isClosed);
  expect(await previewStatus(project)).toMatchObject({
    supervisor_retired: true,
    process_alive: false,
    error: expect.stringContaining('fixture invalid entry'),
  });
});

test('an explicitly created new session can start after a failed supervisor retires', async () => {
  await boot();
  await requestPreview(record, 'start');
  const failedRecord = record;
  await waitUntil(isClosed);
  expect(runtime.instances).toHaveLength(1);
  runtime.mode = 'running';
  await boot();
  expect(record.session_id).not.toBe(failedRecord.session_id);
  expect(await requestPreview(record, 'start')).toMatchObject({
    state: 'running',
    process_alive: true,
    ok: true,
  });
  expect(
    JSON.parse(
      fs.readFileSync(path.join(previewRoundDirectory(failedRecord), 'result.json'), 'utf8')
    )
  ).toMatchObject({ state: 'failed', supervisor_retired: true });
});

test('CLI check/stop retain a retired failure and explicit start creates a fresh working session', async () => {
  await boot();
  await requestPreview(record, 'start');
  const oldSession = record.session_id;
  await waitUntil(isClosed);
  expect(await callCli('check')).toMatchObject({
    result: 'FAIL',
    state: 'failed',
    process_alive: false,
    supervisor_retired: true,
    session_id: oldSession,
    error: expect.stringContaining('fixture preparation failure'),
  });
  expect(await callCli('stop')).toMatchObject({
    ok: true,
    process_alive: false,
    supervisor_retired: true,
    session_id: oldSession,
  });
  expect(await previewStatus(project)).toMatchObject({
    state: 'failed',
    error: expect.stringContaining('fixture preparation failure'),
  });
  expect(spawn).not.toHaveBeenCalled();
  runtime.mode = 'running';
  expect(await callCli('start')).toMatchObject({ ok: true, state: 'running', process_alive: true });
  expect(record.session_id).not.toBe(oldSession);
  expect(spawn).toHaveBeenCalledTimes(1);
});

test('CLI refresh never revives a retired failed preview', async () => {
  await boot();
  await requestPreview(record, 'start');
  await waitUntil(isClosed);
  expect(await callCli('refresh')).toMatchObject({
    ok: false,
    process_alive: false,
    supervisor_retired: true,
    error: expect.stringContaining('never starts'),
  });
  expect(spawn).not.toHaveBeenCalled();
});

test('CLI explicit start skips the closed failed endpoint', async () => {
  await boot();
  await requestPreview(record, 'start');
  await waitUntil(isClosed);
  runtime.mode = 'running';
  expect(await callCli('start')).toMatchObject({
    ok: true,
    state: 'running',
    process_alive: true,
  });
  expect(spawn).toHaveBeenCalledTimes(1);
});

test('active managed Runtime status keeps its installation date for console display', async () => {
  const installedAt = '2026-09-14T02:50:25.979Z';
  writePrivateJson(path.join(runtimeDirectory(), 'installation.json'), {
    install_state: 'ready',
    executable: path.join(root, 'runtime'),
    installed_at: installedAt,
  });
  runtime.mode = 'running';
  await boot();
  await requestPreview(record, 'start');
  expect(await previewStatus(project)).toMatchObject({
    state: 'running',
    process_alive: true,
    executable: path.join(root, 'runtime'),
    installed_at: installedAt,
  });
});

test('an active external Runtime does not imply a managed Runtime is installed', async () => {
  runtime.mode = 'running';
  await boot();
  await requestPreview(record, 'start');

  expect(await previewStatus(project)).toMatchObject({
    state: 'running',
    process_alive: true,
    executable: path.join(root, 'runtime'),
    install_state: 'missing',
  });
});

test('active external Runtime keeps session identity while reporting the managed installation', async () => {
  const installedExecutable = path.join(root, 'installed-runtime');
  fs.writeFileSync(installedExecutable, '');
  writePrivateJson(path.join(runtimeDirectory(), 'installation.json'), {
    install_state: 'ready',
    executable: installedExecutable,
    runtime: {
      protocol_version: 0,
      runtime_version: 'managed-version',
      platform: process.platform,
      arch: 'fixture',
      capabilities: [],
    },
    installed_at: '2026-09-16T03:00:00.000Z',
  });
  runtime.mode = 'running';
  await boot();
  await requestPreview(record, 'start');

  expect(await previewStatus(project)).toMatchObject({
    state: 'running',
    process_alive: true,
    executable: path.join(root, 'runtime'),
    runtime_version: 'fixture',
    install_state: 'ready',
    runtime: { runtime_version: 'managed-version' },
    installed_at: '2026-09-16T03:00:00.000Z',
  });
});

test('a retired manual Runtime keeps its identity when another Runtime is installed', async () => {
  await boot();
  const manualExecutable = record.executable;
  const installedExecutable = path.join(root, 'installed-runtime');
  fs.writeFileSync(installedExecutable, '');
  writePrivateJson(path.join(runtimeDirectory(), 'installation.json'), {
    install_state: 'ready',
    executable: installedExecutable,
  });
  await requestPreview(record, 'start');
  await waitUntil(isClosed);
  expect(await previewStatus(project)).toMatchObject({
    state: 'failed',
    process_alive: false,
    supervisor_retired: true,
    executable: manualExecutable,
    install_state: 'ready',
  });
  runtime.mode = 'running';
  expect(await callCli('start')).toMatchObject({
    ok: true,
    state: 'running',
    process_alive: true,
    executable: manualExecutable,
  });
  expect(spawn).toHaveBeenCalledTimes(1);
});

test('CLI stop acknowledges a retired failure without contacting its old control endpoint', async () => {
  await boot();
  await requestPreview(record, 'start');
  await waitUntil(isClosed);
  expect(await callCli('stop')).toMatchObject({
    ok: true,
    process_alive: false,
    supervisor_retired: true,
  });
  expect(spawn).not.toHaveBeenCalled();
});

test('CLI start refuses an unreachable failure lacking verified retirement', async () => {
  await boot();
  await requestPreview(record, 'stop');
  await waitUntil(isClosed);
  record.state = 'failed';
  writePrivateJson(path.join(previewDirectory(project), 'session.json'), record);
  expect(await callCli('start')).toMatchObject({
    ok: false,
    error: expect.stringContaining('ownership is unverified'),
  });
  expect(spawn).not.toHaveBeenCalled();
});

test('failed-but-alive Runtime is not stopped by failure retirement', async () => {
  runtime.mode = 'failed-alive';
  await boot();
  await requestPreview(record, 'start');
  await new Promise((resolve) => setTimeout(resolve, 1200));
  expect(await requestPreview(record, 'status')).toMatchObject({
    state: 'failed',
    process_alive: true,
  });
  expect(runtime.instances[0].stops).toBe(0);
});

test('retirement waits for an explicit stop that is still draining Runtime resources', async () => {
  runtime.mode = 'failed-alive';
  runtime.holdStop = true;
  await boot();
  await requestPreview(record, 'start');
  const stopped = requestPreview(record, 'stop');
  await waitUntil(() => Boolean(runtime.instances[0].releaseStop));
  try {
    await new Promise((resolve) => setTimeout(resolve, 1200));
    expect(await requestPreview(record, 'status')).toMatchObject({
      error: expect.stringContaining('fixture preparation failure'),
      process_alive: false,
    });
  } finally {
    runtime.holdStop = false;
    runtime.instances[0].releaseStop?.();
    await stopped;
  }
  await waitUntil(isClosed);
  expect(await previewStatus(project)).toMatchObject({ state: 'stopped', process_alive: false });
});

test('stop wins over in-flight startup and a queued refresh', async () => {
  runtime.mode = 'delayed';
  await boot();
  const start = requestPreview(record, 'start');
  await waitUntil(() => Boolean(runtime.instances[0]?.release));
  const refresh = requestPreview(record, 'refresh');
  await new Promise((resolve) => setTimeout(resolve, 25));
  expect(await requestPreview(record, 'stop')).toMatchObject({
    state: 'stopped',
    process_alive: false,
    ok: true,
  });
  await Promise.all([start, refresh]);
  await waitUntil(isClosed);
  expect(await previewStatus(project)).toMatchObject({ state: 'stopped', process_alive: false });
  expect(runtime.instances).toHaveLength(1);
});

test.each(['fail', 'failed-alive'])(
  'failure completion (%s) bounds old evidence without removing the current round or another project',
  async (mode) => {
    runtime.mode = mode;
    await boot();
    const directory = path.join(previewDirectory(project), 'sessions');
    for (let i = 0; i < 6; i++) {
      const old = path.join(directory, randomUUID(), '0');
      fs.mkdirSync(path.join(old, 'source'), { recursive: true });
      fs.writeFileSync(path.join(old, 'source', 'marker'), 'old');
    }
    const other = path.join(
      previewDirectory(path.join(root, 'other-project')),
      'sessions',
      randomUUID(),
      '0'
    );
    fs.mkdirSync(path.join(other, 'source'), { recursive: true });
    fs.writeFileSync(path.join(other, 'source', 'marker'), 'other project');
    await requestPreview(record, 'start');
    expect(fs.readdirSync(directory)).toHaveLength(3);
    expect(fs.existsSync(path.join(previewRoundDirectory(record), 'source', 'marker'))).toBe(true);
    expect(fs.readFileSync(path.join(other, 'source', 'marker'), 'utf8')).toBe('other project');
    expect(runtime.instances[0].stops).toBe(0);
  }
);

test('unreachable failure without retirement evidence remains unverified', async () => {
  await boot();
  await requestPreview(record, 'stop');
  await waitUntil(isClosed);
  record.state = 'failed';
  writePrivateJson(path.join(previewDirectory(project), 'session.json'), record);
  writePrivateJson(path.join(previewRoundDirectory(record), 'result.json'), {
    ...record,
    process_alive: false,
    state: 'failed',
  });
  expect(await previewStatus(project)).toMatchObject({ process_alive: null, ok: false });
});

test('an expired fenced launch without published PIDs can be retried without deleting its record', async () => {
  record = Object.assign(pendingRecord(), { launch_deadline: Date.now() - 1000 });
  writePrivateJson(path.join(previewDirectory(project), 'session.json'), record);
  expect(await previewStatus(project)).toMatchObject({
    process_alive: false,
    supervisor_retired: true,
    stale_session_recovered: true,
  });
  expect(readPreviewRecord(project)?.state).toBe('starting');
  runtime.mode = 'running';
  expect(await callCli('start')).toMatchObject({ ok: true, state: 'running' });
});

test.each([0, 2147483647])(
  'recovers interrupted published startup with runtime PID %i',
  async (pid) => {
    record = Object.assign(pendingRecord(), {
      port: 1,
      supervisor_pid: 2147483646,
      runtime_pid: pid,
      runtime_launch_pending: false,
    });
    writePrivateJson(path.join(previewDirectory(project), 'session.json'), record);
    const originalSession = record.session_id;
    expect(await previewStatus(project)).toMatchObject({
      state: 'failed',
      process_alive: false,
      supervisor_retired: true,
      stale_session_recovered: true,
    });
    expect(readPreviewRecord(project)?.state).toBe('starting');
    expect(await callCli('stop')).toMatchObject({ ok: true });
    runtime.mode = 'running';
    expect(await callCli('start')).toMatchObject({ ok: true, state: 'running' });
    expect(record.session_id).not.toBe(originalSession);
  }
);

test.each(['supervisor-alive', 'runtime-alive', 'pending', 'legacy', 'permission'])(
  'protects interrupted startup with %s ownership',
  async (mode) => {
    record = Object.assign(pendingRecord(), {
      port: 1,
      supervisor_pid: 2147483646,
      runtime_pid: 0,
      runtime_launch_pending: false,
    });
    if (mode === 'supervisor-alive') record.supervisor_pid = process.pid;
    if (mode === 'runtime-alive') record.runtime_pid = process.pid;
    if (mode === 'pending') record.runtime_launch_pending = true;
    if (mode === 'legacy') delete record.runtime_launch_pending;
    writePrivateJson(path.join(previewDirectory(project), 'session.json'), record);
    const presence =
      mode === 'permission'
        ? jest.spyOn(process, 'kill').mockImplementation(() => {
            throw Object.assign(new Error('access denied'), { code: 'EPERM' });
          })
        : undefined;
    try {
      expect(await previewStatus(project)).toMatchObject({
        process_alive: null,
        supervisor_retired: false,
      });
    } finally {
      presence?.mockRestore();
    }
    if (mode !== 'permission') {
      expect(await callCli('start')).toMatchObject({ ok: false });
      expect(spawn).not.toHaveBeenCalled();
    }
  }
);

test.each(['pending', 'legacy', 'published'])(
  'does not retire an unverified %s startup',
  async (mode) => {
    record = pendingRecord();
    if (mode !== 'legacy')
      Object.assign(record, { launch_deadline: Date.now() + (mode === 'pending' ? 30000 : -1000) });
    if (mode === 'published') record.supervisor_pid = process.pid;
    writePrivateJson(path.join(previewDirectory(project), 'session.json'), record);
    expect(await previewStatus(project)).toMatchObject({ process_alive: null });
  }
);

test('a legacy pending launch is recoverable after an OS restart', async () => {
  record = pendingRecord();
  record.started_at = new Date(Date.now() - 3600000).toISOString();
  writePrivateJson(path.join(previewDirectory(project), 'session.json'), record);
  const uptime = jest.spyOn(os, 'uptime').mockReturnValue(60);
  try {
    expect(await previewStatus(project)).toMatchObject({
      process_alive: false,
      supervisor_retired: true,
    });
  } finally {
    uptime.mockRestore();
  }
});

test.each([true, undefined])(
  'published uncertain startup can recover after reboot, marker=%s',
  async (pending) => {
    record = Object.assign(pendingRecord(), {
      port: 1,
      supervisor_pid: 2147483646,
      runtime_pid: 0,
      runtime_launch_pending: pending,
      started_at: new Date(Date.now() - 3600000).toISOString(),
    });
    writePrivateJson(path.join(previewDirectory(project), 'session.json'), record);
    const previousSession = record.session_id;
    const uptime = jest.spyOn(os, 'uptime').mockReturnValue(60);
    try {
      expect(await previewStatus(project)).toMatchObject({
        process_alive: false,
        supervisor_retired: true,
      });
      expect(readPreviewRecord(project)?.session_id).toBe(previousSession);
      runtime.mode = 'running';
      expect(await callCli('start')).toMatchObject({ ok: true, state: 'running' });
      expect(record.session_id).not.toBe(previousSession);
    } finally {
      uptime.mockRestore();
    }
  }
);

test.each(['supervisor-alive', 'runtime-alive', 'unknown', 'recent'])(
  'reboot recovery refuses %s ownership',
  async (mode) => {
    record = Object.assign(pendingRecord(), {
      port: 1,
      supervisor_pid: 2147483646,
      runtime_pid: 0,
      runtime_launch_pending: true,
      started_at: new Date(Date.now() - 3600000).toISOString(),
    });
    if (mode === 'supervisor-alive') record.supervisor_pid = process.pid;
    if (mode === 'runtime-alive') record.runtime_pid = process.pid;
    if (mode === 'recent') record.started_at = new Date().toISOString();
    writePrivateJson(path.join(previewDirectory(project), 'session.json'), record);
    const uptime = jest.spyOn(os, 'uptime').mockReturnValue(60);
    const presence =
      mode === 'unknown'
        ? jest.spyOn(process, 'kill').mockImplementation(() => {
            throw Object.assign(new Error('denied'), { code: 'EPERM' });
          })
        : undefined;
    try {
      expect(await previewStatus(project)).toMatchObject({
        process_alive: null,
        supervisor_retired: false,
      });
    } finally {
      presence?.mockRestore();
      uptime.mockRestore();
    }
    expect(spawn).not.toHaveBeenCalled();
  }
);

test('expired fenced supervisors cannot publish a control endpoint', async () => {
  record = Object.assign(pendingRecord(), { launch_deadline: Date.now() - 1000 });
  writePrivateJson(path.join(previewDirectory(project), 'session.json'), record);
  await expect(runPreviewSupervisor(project, record.session_id)).rejects.toThrow('expired');
  expect(readPreviewRecord(project)?.port).toBe(0);
});

test('a delayed supervisor cannot adopt a replacement session', async () => {
  record = Object.assign(pendingRecord(), { launch_deadline: Date.now() + 30000 });
  writePrivateJson(path.join(previewDirectory(project), 'session.json'), record);
  await expect(runPreviewSupervisor(project, randomUUID())).rejects.toThrow('session');
  expect(readPreviewRecord(project)?.port).toBe(0);
});

test('a fenced launch rejects supervisors without the launch session argument', async () => {
  record = Object.assign(pendingRecord(), { launch_deadline: Date.now() + 30000 });
  writePrivateJson(path.join(previewDirectory(project), 'session.json'), record);
  await expect(runPreviewSupervisor(project)).rejects.toThrow('session');
  expect(readPreviewRecord(project)?.port).toBe(0);
});

test('a supervisor rechecks its session after opening the socket', async () => {
  record = Object.assign(pendingRecord(), { launch_deadline: Date.now() + 30000 });
  writePrivateJson(path.join(previewDirectory(project), 'session.json'), record);
  const opening = runPreviewSupervisor(project, record.session_id);
  const replacement = Object.assign(pendingRecord(), { launch_deadline: Date.now() + 30000 });
  writePrivateJson(path.join(previewDirectory(project), 'session.json'), replacement);
  await expect(opening).rejects.toThrow('replaced');
  expect(readPreviewRecord(project)).toEqual(replacement);
  expect(runtime.instances).toHaveLength(0);
});

test('launch exceptions leave a fenced record that becomes safely retryable', async () => {
  jest.mocked(spawn).mockImplementationOnce(() => {
    throw new Error('fixture launch failure');
  });
  expect(await callCli('start')).toMatchObject({
    ok: false,
    error: expect.stringContaining('fixture launch failure'),
  });
  expect(record.launch_deadline).toEqual(expect.any(Number));
  const clock = jest.spyOn(Date, 'now').mockReturnValue(record.launch_deadline! + 1);
  try {
    expect(await previewStatus(project)).toMatchObject({ process_alive: false });
  } finally {
    clock.mockRestore();
  }
});

test('an early supervisor exit is not reported as a timeout', async () => {
  jest.mocked(spawn).mockImplementationOnce(
    () =>
      Object.assign(new EventEmitter(), {
        pid: 12345,
        exitCode: 1,
        unref: jest.fn(),
        kill: jest.fn(),
      }) as unknown as ReturnType<typeof spawn>
  );
  const result = await callCli('start');
  expect(result).toMatchObject({
    ok: false,
    error: expect.stringContaining('exited before opening'),
  });
  expect(String(result.error)).not.toContain('TIMEOUT');
  expect(String(result.error)).toContain('supervisor.log');
  expect(readPreviewRecord(project)?.state).toBe('stopped');
});

function writeUnreachableWebSession(
  session: Partial<PreviewRecord> = {},
  result: Record<string, unknown> | null = {}
): void {
  record = {
    ...pendingRecord(),
    target: 'web',
    state: 'running',
    supervisor_pid: 2147483646,
    runtime_pid: 0,
    runtime_launch_pending: false,
    ...session,
  };
  writePrivateJson(path.join(previewDirectory(project), 'session.json'), record);
  if (result) {
    writePrivateJson(path.join(previewRoundDirectory(record), 'result.json'), {
      ...record,
      runtime_pid: undefined,
      process_alive: true,
      ...result,
    });
  }
}

test.each(['running', 'failed'] as const)(
  'recovers a %s Web session after its host exits',
  async (state) => {
    writeUnreachableWebSession({ state });
    expect(await previewStatus(project)).toMatchObject({
      target: 'web',
      process_alive: false,
      supervisor_retired: true,
      stale_session_recovered: true,
    });
    expect(readPreviewRecord(project)).toEqual(record);
    expect(await callCli('stop')).toMatchObject({ ok: true, process_alive: false });
    expect(spawn).not.toHaveBeenCalled();
    // Recovery depends on the previous target, even when switching to desktop.
    runtime.mode = 'running';
    expect(await callCli('start')).toMatchObject({ ok: true, target: 'desktop', state: 'running' });
  }
);

test.each<[string, Partial<PreviewRecord>, Record<string, unknown> | null]>([
  ['missing result', {}, null],
  ['different round', {}, { reload_id: 1 }],
  ['different supervisor', {}, { supervisor_id: randomUUID() }],
  ['different target', {}, { target: 'desktop' }],
  ['missing target', {}, { target: undefined }],
  ['pending Runtime launch', { runtime_launch_pending: true }, {}],
  ['unexpected session PID', { runtime_pid: 2147483647 }, {}],
  ['unexpected result PID', {}, { runtime_pid: 2147483647 }],
  ['live or reused host PID', { supervisor_pid: process.pid }, {}],
  ['unknown host PID', { supervisor_pid: 0 }, {}],
  ['desktop without Runtime PID', { target: 'desktop' }, {}],
  ['desktop with Web result', { target: 'desktop', runtime_pid: 2147483647 }, { target: 'web' }],
  ['legacy without target', { target: undefined }, {}],
])('refuses stale recovery with %s', async (_reason, session, result) => {
  writeUnreachableWebSession(session, result);
  expect(await previewStatus(project)).toMatchObject({ process_alive: null });
  expect(await callCli('start')).toMatchObject({ ok: false });
  expect(spawn).not.toHaveBeenCalled();
});

test('Web recovery only probes the host and refuses to restart on permission errors', async () => {
  writeUnreachableWebSession();
  const kill = jest.spyOn(process, 'kill').mockImplementation(() => {
    throw Object.assign(new Error('denied'), { code: 'EPERM' });
  });
  try {
    expect(await previewStatus(project)).toMatchObject({ process_alive: null });
    expect(kill.mock.calls).toEqual([[record.supervisor_pid, 0]]);
  } finally {
    kill.mockRestore();
  }
});

test('recovers an unreachable Windows-style session after both recorded processes are absent', async () => {
  await boot();
  await requestPreview(record, 'stop');
  await waitUntil(isClosed);
  record.state = 'running';
  record.supervisor_pid = 2147483646;
  record.runtime_pid = 2147483647;
  writePrivateJson(path.join(previewDirectory(project), 'session.json'), record);
  writePrivateJson(path.join(previewRoundDirectory(record), 'result.json'), {
    ...record,
    state: 'running',
    process_alive: true,
    runtime_pid: record.runtime_pid,
  });

  expect(await previewStatus(project)).toMatchObject({
    state: 'failed',
    process_alive: false,
    supervisor_retired: true,
    stale_session_recovered: true,
  });
  // Status is read-only so concurrent observers cannot overwrite a new session.
  expect(readPreviewRecord(project)).toMatchObject({ state: 'running' });
  expect(await previewStatus(project)).not.toHaveProperty('token');
  expect(await callCli('stop')).toMatchObject({ ok: true, process_alive: false });
  expect(await callCli('check')).toMatchObject({ result: 'FAIL', process_alive: false });

  runtime.mode = 'running';
  expect(await callCli('start')).toMatchObject({ ok: true, state: 'running' });
});

test.each(['stop', 'check'])(
  'direct %s recovers a legacy session without a prior status call',
  async (action) => {
    record = pendingRecord();
    record.state = 'running';
    record.supervisor_pid = 2147483646;
    writePrivateJson(path.join(previewDirectory(project), 'session.json'), record);
    writePrivateJson(path.join(previewRoundDirectory(record), 'result.json'), {
      ...record,
      runtime_pid: 2147483647,
      process_alive: true,
    });
    expect(await callCli(action)).toMatchObject({
      process_alive: false,
      supervisor_retired: true,
      ...(action === 'stop' ? { ok: true } : { result: 'FAIL' }),
    });
  }
);

test.each(['alive', 'unknown', 'reloading'])('does not recover %s ownership', async (mode) => {
  record = pendingRecord();
  record.state = mode === 'reloading' ? 'reloading' : 'running';
  record.supervisor_pid = 2147483646;
  record.runtime_pid = mode === 'alive' ? process.pid : 2147483647;
  writePrivateJson(path.join(previewDirectory(project), 'session.json'), record);
  writePrivateJson(path.join(previewRoundDirectory(record), 'result.json'), {
    ...record,
    process_alive: true,
  });
  const kill =
    mode === 'unknown'
      ? jest.spyOn(process, 'kill').mockImplementation(() => {
          throw Object.assign(new Error('denied'), { code: 'EPERM' });
        })
      : undefined;
  try {
    expect(await callCli('start')).toMatchObject({ ok: false });
    expect(spawn).not.toHaveBeenCalled();
  } finally {
    kill?.mockRestore();
  }
});

test.each([
  ['session_id', randomUUID()],
  ['reload_id', 1],
  ['supervisor_id', randomUUID()],
  ['supervisor_pid', 999999],
  ['started_at', 'another launch'],
  ['executable', '/another-runtime'],
  ['process_alive', true],
])('retirement evidence with mismatching %s cannot authorize a restart', async (field, value) => {
  await boot();
  await requestPreview(record, 'stop');
  await waitUntil(isClosed);
  record.state = 'failed';
  writePrivateJson(path.join(previewDirectory(project), 'session.json'), record);
  writePrivateJson(path.join(previewRoundDirectory(record), 'result.json'), {
    ...record,
    state: 'failed',
    process_alive: false,
    supervisor_retired: true,
    [field]: value,
  });
  expect(await previewStatus(project)).toMatchObject({
    process_alive: null,
    supervisor_retired: false,
    ok: false,
  });
});

test('user preview rejects external executables before creating a console session', async () => {
  if (process.platform !== 'win32') return;
  const output = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
  const previousExitCode = process.exitCode;
  try {
    await runPreviewCli('start', {
      target_dir: project,
      runtime: path.join(root, 'runtime'),
      json: true,
    });
    const result = JSON.parse(output.mock.calls.map(([value]) => String(value)).join(''));
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining('preview run') });
    expect(readPreviewRecord(project)).toBeUndefined();
    expect(spawn).not.toHaveBeenCalled();
  } finally {
    output.mockRestore();
    process.exitCode = previousExitCode;
  }
});

test('Agent run owns a bounded preview and returns evidence after stopping it', async () => {
  runtime.mode = 'running';
  const output = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
  const previousExitCode = process.exitCode;
  try {
    await runPreviewCli('run', {
      target_dir: project,
      runtime: path.join(root, 'runtime'),
      duration_ms: '1000',
      json: true,
    });
    const result = JSON.parse(output.mock.calls.map(([value]) => String(value)).join(''));
    expect(result).toMatchObject({
      ok: true,
      mode: 'agent',
      state: 'stopped',
      process_alive: false,
      result: 'UNDETERMINED',
      started: { state: 'running' },
    });
    expect(readPreviewRecord(project)?.state).toBe('stopped');
    expect(spawn).not.toHaveBeenCalled();
  } finally {
    output.mockRestore();
    process.exitCode = previousExitCode;
  }
});

test('Agent waits through refresh and returns evidence from the final reload', async () => {
  runtime.mode = 'running';
  let started = false;
  const stderr = jest.spyOn(process.stderr, 'write').mockImplementation((value) => {
    if (String(value).includes('preview.started')) started = true;
    return true;
  });
  const controller = new AbortController();
  const run = executePreviewOperation(
    'run',
    {
      target_dir: project,
      runtime: path.join(root, 'runtime'),
      duration_ms: '10000',
    },
    controller.signal
  );
  try {
    await waitUntil(() => started);
    const initial = readPreviewRecord(project)!;
    fs.writeFileSync(
      path.join(previewRoundDirectory(initial), 'runtime.log'),
      JSON.stringify({ cursor: 1, text: 'old round' }) + '\n'
    );
    runtime.holdStop = true;
    const refresh = requestPreview(initial, 'refresh');
    await waitUntil(() => Boolean(runtime.instances[0].releaseStop));
    await new Promise((resolve) => setTimeout(resolve, 1300));
    expect(readPreviewRecord(project)?.state).toBe('reloading');
    runtime.holdStop = false;
    runtime.instances[0].releaseStop?.();
    expect(await refresh).toMatchObject({ ok: true, state: 'running', reload_id: 1 });
    const latest = readPreviewRecord(project)!;
    fs.writeFileSync(
      path.join(previewRoundDirectory(latest), 'runtime.log'),
      JSON.stringify({ cursor: 1, text: 'new round' }) + '\n'
    );
    await requestPreview(latest, 'stop');
    const result = await run;
    expect(result).toMatchObject({
      state: 'stopped',
      reload_id: 1,
      evidence: { logs: [{ cursor: 1, text: 'new round' }] },
    });
  } finally {
    runtime.holdStop = false;
    runtime.instances.forEach((instance) => instance.releaseStop?.());
    controller.abort();
    await run;
    stderr.mockRestore();
  }
});

test('a forged Host marker cannot authorize an external user preview executable', async () => {
  if (process.platform !== 'win32') return;
  const instanceId = randomUUID();
  writePrivateJson(path.join(root, 'home', 'console', 'session.json'), {
    instanceId,
    pid: process.ppid,
    userHost: true,
  });
  const previousMarker = process.env.TAPTAP_MAKER_CONSOLE_HOST_ID;
  const output = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
  const previousExitCode = process.exitCode;
  process.env.TAPTAP_MAKER_CONSOLE_HOST_ID = instanceId;
  try {
    await runPreviewCli('start', {
      target_dir: project,
      runtime: path.join(root, 'runtime'),
      json: true,
    });
    const response = JSON.parse(output.mock.calls.map(([value]) => String(value)).join(''));
    expect(response.error).toContain('preview run');
    expect(readPreviewRecord(project)).toBeUndefined();
    expect(spawn).not.toHaveBeenCalled();
  } finally {
    output.mockRestore();
    process.exitCode = previousExitCode;
    if (previousMarker === undefined) delete process.env.TAPTAP_MAKER_CONSOLE_HOST_ID;
    else process.env.TAPTAP_MAKER_CONSOLE_HOST_ID = previousMarker;
  }
});

test('an Agent supervisor rejects a disconnected owner before opening a control channel', async () => {
  const previousMarker = process.env.TAPTAP_MAKER_AGENT_OWNER;
  const previousConnected = Object.getOwnPropertyDescriptor(process, 'connected');
  process.env.TAPTAP_MAKER_AGENT_OWNER = '1';
  Object.defineProperty(process, 'connected', {
    configurable: true,
    enumerable: true,
    value: false,
    writable: true,
  });
  try {
    await expect(runPreviewSupervisor(project, randomUUID())).rejects.toThrow('owner disconnected');
    expect(readPreviewRecord(project)).toBeUndefined();
  } finally {
    if (previousMarker === undefined) delete process.env.TAPTAP_MAKER_AGENT_OWNER;
    else process.env.TAPTAP_MAKER_AGENT_OWNER = previousMarker;
    if (previousConnected) Object.defineProperty(process, 'connected', previousConnected);
    else Reflect.deleteProperty(process, 'connected');
  }
});

test('busy preview ports reject launch and the fixture selects a different project', async () => {
  const lock = path.join(fs.realpathSync(previewDirectory(project)), 'operation.lock');
  const release = await claimRecoveryMutex(lock, () => new Error('Fixture port busy'));
  const owner = new PreviewOwner();
  try {
    const result = await executePreviewOperation(
      'start',
      { target_dir: project, runtime: path.join(root, 'runtime') },
      undefined,
      owner
    );
    expect(result).toMatchObject({
      ok: false,
      error: expect.stringContaining('preferred loopback port'),
    });
    expect(await availablePreviewProject(root)).not.toBe(project);
    expect(owner.active).toBe(false);
    expect(runtime.instances).toHaveLength(0);
  } finally {
    await release();
    await owner.close();
  }
});

test('in-process console ownership has no launcher and waits for Runtime cleanup', async () => {
  runtime.mode = 'running';
  const owner = new PreviewOwner();
  try {
    const result = await executePreviewOperation(
      'start',
      {
        target_dir: project,
        runtime: path.join(root, 'runtime'),
      },
      undefined,
      owner
    );
    if (!result.ok) throw new Error(String(result.error ?? result.result));
    expect(result).toMatchObject({ ok: true, state: 'running', supervisor_pid: process.pid });
    expect(spawn).not.toHaveBeenCalled();
    expect(owner.active).toBe(true);
    await owner.close();
    expect(runtime.instances.at(-1)?.processAlive).toBe(false);
    expect(owner.active).toBe(false);
    expect((await previewStatus(project)).state).toBe('stopped');
  } finally {
    await owner.close();
  }
});

test('a stale stop identity cannot write a cancellation marker for a newer session', async () => {
  await boot();
  const marker = path.join(previewDirectory(project), 'stop.json');
  const result = await executePreviewOperation('stop', {
    target_dir: project,
    session_id: randomUUID(),
  });
  expect(result.ok).toBe(false);
  expect(fs.existsSync(marker)).toBe(false);
  expect((await requestPreview(record, 'status')).session_id).toBe(record.session_id);
});

test('stopping an old session during the next probe does not cancel the new preview', async () => {
  runtime.mode = 'running';
  record = { ...pendingRecord(), state: 'stopped' };
  writePrivateJson(path.join(previewDirectory(project), 'session.json'), record);
  const previousSession = record.session_id;
  const probe = jest.mocked(probeRuntime).getMockImplementation()!;
  jest.mocked(probeRuntime).mockImplementationOnce(async (...args) => {
    const stopped = await executePreviewOperation('stop', {
      target_dir: project,
      session_id: previousSession,
    });
    expect(stopped.ok).toBe(true);
    return probe(...args);
  });
  const owner = new PreviewOwner();
  try {
    const started = await executePreviewOperation(
      'start',
      { target_dir: project, runtime: path.join(root, 'runtime') },
      undefined,
      owner
    );
    expect(started).toMatchObject({ ok: true, state: 'running' });
    expect(started.session_id).not.toBe(previousSession);
  } finally {
    await owner.close();
  }
});

test('stop without a session does not create a cancellation marker', async () => {
  const result = await executePreviewOperation('stop', { target_dir: project });
  expect(result.ok).toBe(true);
  expect(fs.existsSync(path.join(previewDirectory(project), 'stop.json'))).toBe(false);
});

test('a stop marker for the launching session still cancels legacy startup', async () => {
  const launch = jest.mocked(spawn).getMockImplementation()!;
  jest.mocked(spawn).mockImplementationOnce((...args) => {
    const pending = readPreviewRecord(project)!;
    writePrivateJson(path.join(previewDirectory(project), 'stop.json'), {
      request_id: randomUUID(),
      session_id: pending.session_id,
      supervisor_id: pending.supervisor_id,
    });
    return launch(...args);
  });
  const result = await callCli('start');
  expect(result).toMatchObject({ ok: false, error: expect.stringContaining('CANCELLED') });
  expect(runtime.instances).toHaveLength(0);
});
