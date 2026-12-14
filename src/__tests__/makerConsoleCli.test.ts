import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'node:net';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { createConsoleExecutor } from '../maker/console/executor';
import * as consoleLauncher from '../maker/console/processLauncher';
import * as consoleServer from '../maker/console/server';
import { PreviewOwner } from '../maker/preview/owner';
import { executeBuildCommand } from '../maker/cli/build';
import {
  claimConsoleServerLock,
  createConsoleLauncherIdentity,
  ensureCompatibleConsoleLauncher,
  openConsoleLog,
  runConsoleCli,
  runConsoleSupervisor,
} from '../maker/console/cli';
import {
  buildWindowsConsoleLaunchScripts,
  selectWindowsConsoleEnvironment,
} from '../maker/console/processLauncher';
import { createMakerRemoteBuildError } from '../maker/server/mcp';
import { recoveryMutexPort } from '../maker/system/recoveryMutex';
import * as presence from '../maker/system/processPresence';

function mutexPort(directory: string, offset = 0): number {
  const filename = path.join(fs.realpathSync(directory), 'server.lock');
  return recoveryMutexPort(filename, offset);
}

describe('Maker console CLI adapters', () => {
  let directory: string;
  beforeEach(async () => {
    // The mutex deliberately fails closed on unrelated high-port listeners.
    // Select a free fixture port without contacting or modifying those peers.
    for (let attempt = 0; ; attempt++) {
      directory = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-console-cli-'));
      const probe = createServer();
      try {
        await new Promise<void>((resolve, reject) => {
          probe.once('error', reject);
          probe.listen({ host: '127.0.0.1', port: mutexPort(directory), exclusive: true }, resolve);
        });
        await new Promise<void>((resolve, reject) =>
          probe.close((error) => (error ? reject(error) : resolve()))
        );
        break;
      } catch (error) {
        fs.rmSync(directory, { recursive: true, force: true });
        if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE' || attempt >= 19) throw error;
      }
    }
    fs.mkdirSync(path.join(directory, '.maker-mcp'));
    fs.writeFileSync(
      path.join(directory, '.maker-mcp/config.json'),
      '{"project_id":"test-project"}'
    );
  });
  afterEach(() => fs.rmSync(directory, { recursive: true, force: true }));

  test.each(['created', 'manual_required'])(
    'report sends context through stdin and handles %s without false success',
    async (status) => {
      const fixture = path.join(directory, 'fixture.cjs');
      fs.writeFileSync(
        fixture,
        `
      let input = '';
      process.stdin.on('data', data => input += data);
      process.stdin.on('end', () => {
        const context = JSON.parse(input);
        const args = process.argv.slice(2);
        if (context.source !== 'console' || context.error_message !== 'supervisor timeout' ||
          args.includes('supervisor timeout') || args.slice(0,4).join(' ') !== 'mcp report --context-stdin --consent')
          process.exit(1);
        console.log(JSON.stringify({status:${JSON.stringify(status)},issue_url:'https://github.com/taptap/instant-games-open-mcp/issues/123'}));
      });
    `
      );
      const result = await createConsoleExecutor({ entry: fixture, execArgv: [] })({
        project: directory,
        action: 'issue.report',
        onOutput: () => {},
        reportContext: {
          source: 'console',
          category: 'runtime',
          summary: 'Preview',
          error_message: 'supervisor timeout',
        },
      });
      expect(result.ok).toBe(status === 'created');
      expect(result.status).toBe(status === 'created' ? 'created' : 'unavailable');
      if (status !== 'created') expect(result.issue_url).toBeUndefined();
    }
  );

  test('executes only the exact CLI action with an explicit target directory', async () => {
    const fixture = path.join(directory, 'fixture.cjs');
    fs.writeFileSync(fixture, 'console.log(JSON.stringify({ok:true,args:process.argv.slice(2)}))');
    const execute = createConsoleExecutor({ entry: fixture, execArgv: [] });
    const result = await execute({
      project: directory,
      action: 'preview.status',
      onOutput: () => {},
    });
    expect(result.args).toEqual(['preview', 'status', '--target-dir', directory, '--json']);
    await expect(
      execute({ project: directory, action: 'shell' as 'build', onOutput: () => {} })
    ).rejects.toThrow();
  });

  test('reports unsuccessful JSON as failed even if a child exits zero', async () => {
    const fixture = path.join(directory, 'fixture.cjs');
    fs.writeFileSync(
      fixture,
      'console.log(JSON.stringify({ok:false,error:"unsupported platform"}))'
    );
    const result = await createConsoleExecutor({ entry: fixture, execArgv: [] })({
      project: directory,
      action: 'preview.start',
      onOutput: () => {},
    });
    expect(result.ok).toBe(false);
    expect(result.error).toBe('unsupported platform');
  });

  test('passes QR publishing choices and build consent as literal CLI arguments', async () => {
    const fixture = path.join(directory, 'fixture.cjs');
    fs.writeFileSync(fixture, 'console.log(JSON.stringify({ok:true,args:process.argv.slice(2)}))');
    const result = await createConsoleExecutor({ entry: fixture, execArgv: [] })({
      project: directory,
      action: 'qrcode',
      onOutput: () => {},
      confirmedOrientation: 'portrait',
      publication: { title: '拼豆 $(literal)', category: 'puzzle', developer_id: 123 },
      confirmedBuild: true,
    });
    expect(result.args).toEqual([
      'qrcode',
      '--confirmed-screen-orientation',
      'portrait',
      '--confirmed-developer-id',
      '123',
      '--confirmed-title=拼豆 $(literal)',
      '--confirmed-category',
      'puzzle',
      '--confirmed-build',
      '--target-dir',
      directory,
      '--json',
    ]);
  });

  test('unknown child results never imply successful build', async () => {
    const fixture = path.join(directory, 'fixture.cjs');
    fs.writeFileSync(fixture, 'console.log("unexpected output")');
    const result = await createConsoleExecutor({ entry: fixture, execArgv: [] })({
      project: directory,
      action: 'build',
      onOutput: () => {},
    });
    expect(result.ok).toBe(false);
    expect(result.unknown).toBe(true);
  });

  test('does not launch a read command whose signal is already aborted', async () => {
    const fixture = path.join(directory, 'fixture.cjs');
    const marker = path.join(directory, 'launched');
    fs.writeFileSync(fixture, `require('fs').writeFileSync(${JSON.stringify(marker)},'yes')`);
    const controller = new AbortController();
    controller.abort();
    const result = await createConsoleExecutor({ entry: fixture, execArgv: [] })({
      project: directory,
      action: 'preview.status',
      onOutput: () => {},
      signal: controller.signal,
    });
    expect(result.ok).toBe(false);
    expect(fs.existsSync(marker)).toBe(false);
  });

  test('aborts a stuck child with bounded escalation and releases abort listeners', async () => {
    const fixture = path.join(directory, 'fixture.cjs');
    fs.writeFileSync(
      fixture,
      'process.on("SIGTERM",()=>{}); process.stderr.write("ready\\n"); setInterval(()=>{},1000);'
    );
    const controller = new AbortController();
    const remove = jest.spyOn(controller.signal, 'removeEventListener');
    const result = await createConsoleExecutor({
      entry: fixture,
      execArgv: [],
      killGraceMs: 30,
    })({
      project: directory,
      action: 'preview.status',
      signal: controller.signal,
      onOutput: () => controller.abort(),
    });
    expect(result).toMatchObject({ ok: false, unknown: true });
    expect(remove).toHaveBeenCalledWith('abort', expect.any(Function));
  });

  test('streams complete progress lines before completion and redacts credentials', async () => {
    const fixture = path.join(directory, 'fixture.cjs');
    fs.writeFileSync(
      fixture,
      [
        'process.stderr.write(\'{"phase":"prepare"}\\n\');',
        'setTimeout(()=>{process.stderr.write("Authorization: Bearer abcdefghijklmnop\\n"); console.log(\'{"ok":true}\')},300);',
      ].join('\n')
    );
    let finished = false;
    const chunks: string[] = [];
    let progressBeforeFinish = false;
    const result = await createConsoleExecutor({ entry: fixture, execArgv: [] })({
      project: directory,
      action: 'build',
      onOutput: (text) => {
        chunks.push(text);
        if (!finished && text.includes('prepare') && !text.includes('Authorization'))
          progressBeforeFinish = true;
      },
    }).then((value) => {
      finished = true;
      return value;
    });
    expect(result.ok).toBe(true);
    expect(progressBeforeFinish).toBe(true);
    expect(chunks.join('')).not.toContain('abcdefghijklmnop');
  });

  test('decodes split build progress without mistaking logs for progress', async () => {
    const fixture = path.join(directory, 'fixture.cjs');
    fs.writeFileSync(
      fixture,
      [
        'process.stderr.write(\'{"phase":"sync","progress":8,\');',
        'setTimeout(()=>{process.stderr.write(\'"total":100,"message":"Syncing"}\\nordinary log\\n\');console.log(\'{"ok":true}\')},50);',
      ].join('\n')
    );
    const onProgress = jest.fn();
    await createConsoleExecutor({ entry: fixture, execArgv: [] })({
      project: directory,
      action: 'build',
      onOutput: () => {},
      onProgress,
    });
    expect(onProgress).toHaveBeenCalledTimes(1);
    expect(onProgress).toHaveBeenCalledWith({
      phase: 'sync',
      progress: 8,
      total: 100,
      message: 'Syncing',
    });
  });

  test('build delegates directly, retains project target, and maps the outcome', async () => {
    const build = jest.fn(async () => ({ mode: 'remote_build' }));
    const result = await executeBuildCommand(directory, {
      build: build as never,
      access: async () => ({ blocked: false }),
      format: () => 'done',
    });
    expect(build).toHaveBeenCalledWith(
      expect.objectContaining({ targetDir: fs.realpathSync(directory) })
    );
    expect(result.ok).toBe(true);
  });

  test('does not build when access is explicitly restricted', async () => {
    const build = jest.fn();
    const result = await executeBuildCommand(directory, {
      build,
      access: async () => ({ blocked: true, message: 'restricted' }),
      format: () => '',
    });
    expect(result.ok).toBe(false);
    expect(build).not.toHaveBeenCalled();
  });

  test('enforces supervisor ownership even for a direct server entry', async () => {
    const release = await claimConsoleServerLock(directory);
    await expect(claimConsoleServerLock(directory)).rejects.toThrow();
    release();
    const releaseAgain = await claimConsoleServerLock(directory);
    releaseAgain();
  });

  test('shares a console identity across AI clients for the same Maker version', () => {
    expect(
      createConsoleLauncherIdentity('0.0.34', {
        entry: 'C:\\Codex\\plugins\\maker.js',
        mtimeMs: 1,
      })
    ).toBe(
      createConsoleLauncherIdentity('0.0.34', {
        entry: 'D:\\WorkBuddy\\plugins\\maker.js',
        mtimeMs: 2,
      })
    );
    expect(createConsoleLauncherIdentity('0.0.34')).not.toBe(
      createConsoleLauncherIdentity('0.0.35')
    );
    expect(createConsoleLauncherIdentity('dev', { entry: '/tmp/a/maker.js', mtimeMs: 1 })).not.toBe(
      createConsoleLauncherIdentity('dev', { entry: '/tmp/b/maker.js', mtimeMs: 1 })
    );
    expect(() => ensureCompatibleConsoleLauncher('same', 'same')).not.toThrow();
    expect(() => ensureCompatibleConsoleLauncher('old-version', 'new-version')).toThrow(
      'Another Maker version'
    );
    expect(() => ensureCompatibleConsoleLauncher('old-version', 'new-version')).toThrow(
      '未记录（旧制造工作台）'
    );
    try {
      ensureCompatibleConsoleLauncher('old-build', 'new-build', {
        actual: {
          version: 'dev',
          entry: '/old/maker.js',
          startedAt: '2026-10-05T07:00:00Z',
          pid: 123,
        },
        expected: { version: 'dev', entry: '/new/maker.js' },
      });
      throw new Error('expected incompatible launcher');
    } catch (error) {
      expect((error as Error).message).toContain('/old/maker.js');
      expect((error as Error).message).toContain('/new/maker.js');
      expect((error as Error).message).toContain('old-build');
      expect((error as Error).message).toContain('new-build');
      expect((error as Error).message).toContain('先在原制造工作台保存画布');
      expect((error as Error).message).toContain('console stop');
      expect((error as { status: number }).status).toBe(409);
    }
  });

  test('builds a Windows system-broker launch without forwarding credential variables', () => {
    const scripts = buildWindowsConsoleLaunchScripts({
      execPath: 'C:\\Program Files\\nodejs\\node.exe',
      execArgv: ['--no-warnings'],
      entry: 'C:\\Users\\Maker User\\dist\\maker.js',
      cwd: 'C:\\Users\\Maker User\\.taptap-maker\\console',
      logFile: 'C:\\Users\\Maker User\\.taptap-maker\\console\\server.log',
      env: {
        PATH: 'C:\\Windows\\System32',
        TAPTAP_MAKER_HOME: 'C:\\Users\\Maker User\\.taptap-maker',
        TAPTAP_MAKER_PAT_URL: 'https://maker.example/pat',
        TAPTAP_MAKER_TAP_TOKEN_URL: 'https://maker.example/tap-token',
        FRAMECRATE_STUDIO_DIR: "D:\\Maker's Studio",
        TAPTAP_MCP_MAC_TOKEN: 'must-not-leak',
        TAPTAP_MCP_CLIENT_SECRET: 'must-not-leak-either',
      },
    });

    expect(scripts.broker).toContain('Invoke-CimMethod');
    expect(scripts.server).toContain("Maker''s Studio");
    expect(scripts.server).toContain('https://maker.example/pat');
    expect(scripts.server).toContain('https://maker.example/tap-token');
    expect(scripts.server).toContain('__maker-console-server');
    expect(scripts.server).not.toContain('must-not-leak');
    expect(scripts.server).not.toContain('TAPTAP_MCP_MAC_TOKEN');
    expect(scripts.server).not.toContain('TAPTAP_MCP_CLIENT_SECRET');

    const forwarded = selectWindowsConsoleEnvironment({
      PATH: 'C:\\Windows\\System32',
      TAPTAP_MAKER_PAT_URL: 'https://maker.example/pat',
      TAPTAP_MCP_MAC_TOKEN: 'must-not-leak',
      TAPTAP_MCP_CLIENT_SECRET: 'must-not-leak-either',
    });
    expect(forwarded).toMatchObject({
      PATH: 'C:\\Windows\\System32',
      TAPTAP_MAKER_PAT_URL: 'https://maker.example/pat',
    });
    expect(forwarded).not.toHaveProperty('TAPTAP_MCP_MAC_TOKEN');
    expect(forwarded).not.toHaveProperty('TAPTAP_MCP_CLIENT_SECRET');
  });

  test('bounds retained supervisor logs across restarts', () => {
    const file = path.join(directory, 'server.log');
    const old = fs.openSync(file, 'w');
    fs.ftruncateSync(old, 2 * 1024 * 1024);
    fs.closeSync(old);
    const current = openConsoleLog(file);
    try {
      expect(fs.statSync(file).size).toBe(0);
    } finally {
      fs.closeSync(current);
    }
  });

  test('retains uncertainty when transport fails after submission', async () => {
    const result = await executeBuildCommand(directory, {
      build: (async () => ({
        mode: 'build_failed_after_submit',
        buildFailure: { message: 'connection reset' },
      })) as never,
      access: async () => ({ blocked: false }),
      format: () => 'connection reset',
    });
    expect(result.ok).toBe(false);
    expect(result.unknown).toBe(true);
  });

  test('does not reclaim a stale ownership file while another recovery holds its guard', async () => {
    fs.writeFileSync(path.join(directory, 'server.lock'), '2147483647:stale');
    fs.writeFileSync(path.join(directory, 'server.lock.recovery'), 'another-recovery');
    await expect(claimConsoleServerLock(directory)).rejects.toThrow();
    expect(fs.readFileSync(path.join(directory, 'server.lock'), 'utf8')).toBe('2147483647:stale');
  });

  test('new owners cannot bypass an in-progress recovery after the old lock disappears', async () => {
    fs.writeFileSync(path.join(directory, 'server.lock.recovery'), 'recovery');
    await expect(claimConsoleServerLock(directory)).rejects.toThrow();
    expect(fs.existsSync(path.join(directory, 'server.lock'))).toBe(false);
  });

  test('reclaims an abandoned empty recovery guard after its grace period', async () => {
    const recovery = path.join(directory, 'server.lock.recovery');
    fs.writeFileSync(recovery, '');
    const stale = new Date(Date.now() - 10_000);
    fs.utimesSync(recovery, stale, stale);

    const release = await claimConsoleServerLock(directory);
    expect(fs.existsSync(path.join(directory, 'server.lock'))).toBe(true);
    expect(fs.existsSync(recovery)).toBe(false);
    release();
  });

  test('reclaims an empty server lock without admitting a concurrent owner', async () => {
    const filename = path.join(directory, 'server.lock');
    fs.writeFileSync(filename, '');
    const results = await Promise.allSettled([
      claimConsoleServerLock(directory),
      claimConsoleServerLock(directory),
    ]);
    try {
      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      expect(results.find((result) => result.status === 'rejected')).toMatchObject({
        reason: { status: 409 },
      });
      expect(fs.readFileSync(filename, 'utf8')).toMatch(new RegExp('^' + process.pid + ':'));
    } finally {
      for (const result of results) if (result.status === 'fulfilled') result.value();
    }
  });

  test.each(['', '{"schema":', 'null'])(
    'replaces a malformed session %j only when the server lock can be acquired',
    async (contents) => {
      const oldHome = process.env.TAPTAP_MAKER_HOME;
      process.env.TAPTAP_MAKER_HOME = directory;
      const consoleDir = path.join(directory, 'console');
      fs.mkdirSync(consoleDir);
      const session = path.join(consoleDir, 'session.json');
      fs.writeFileSync(session, contents);
      let finishClosed!: () => void;
      const closed = new Promise<void>((resolve) => {
        finishClosed = resolve;
      });
      const start = jest.spyOn(consoleServer, 'startConsoleServer').mockResolvedValue({
        origin: 'http://127.0.0.1:54321',
        close: async () => finishClosed(),
        closed,
      } as Awaited<ReturnType<typeof consoleServer.startConsoleServer>>);
      const network = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
      const releaseOwner = await claimConsoleServerLock(consoleDir);
      try {
        await expect(runConsoleCli('status', { json: true })).rejects.toThrow(
          'Invalid local console session'
        );
        await expect(runConsoleSupervisor()).rejects.toThrow('already running');
        expect(fs.readFileSync(session, 'utf8')).toBe(contents);
        expect(start).not.toHaveBeenCalled();
        expect(network).not.toHaveBeenCalled();

        releaseOwner();
        await runConsoleSupervisor();
        expect(start).toHaveBeenCalledTimes(1);
        expect(
          network.mock.calls.every(([address]) => !String(address).includes('127.0.0.1'))
        ).toBe(true);
        expect(JSON.parse(fs.readFileSync(session, 'utf8'))).toMatchObject({
          schema: 1,
          origin: 'http://127.0.0.1:54321',
          pid: process.pid,
        });
      } finally {
        releaseOwner();
        finishClosed();
        await new Promise((resolve) => setImmediate(resolve));
        network.mockRestore();
        start.mockRestore();
        if (oldHome === undefined) delete process.env.TAPTAP_MAKER_HOME;
        else process.env.TAPTAP_MAKER_HOME = oldHome;
      }
    }
  );

  test('reclaims a recovery guard whose recorded owner is absent', async () => {
    fs.writeFileSync(path.join(directory, 'server.lock.recovery'), '2147483647:abandoned');

    const release = await claimConsoleServerLock(directory);
    expect(fs.existsSync(path.join(directory, 'server.lock.recovery'))).toBe(false);
    release();
  });

  test.each(['2147483647:abandoned', '', `${process.pid}:reused`])(
    'allows only one concurrent owner when reclaiming guard %j',
    async (content) => {
      const recovery = path.join(directory, 'server.lock.recovery');
      fs.writeFileSync(recovery, content);
      // Simulate an owner that exited before this test process received its PID.
      const stale = new Date(Date.now() - process.uptime() * 1000 - 60_000);
      fs.utimesSync(recovery, stale, stale);
      const filename = path.join(directory, 'server.lock');
      fs.writeFileSync(filename, content.endsWith(':reused') ? content : '2147483647:stale');
      fs.utimesSync(filename, stale, stale);
      const results = await Promise.allSettled(
        Array.from({ length: 16 }, () => claimConsoleServerLock(directory))
      );
      try {
        expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
        for (const result of results) {
          if (result.status === 'rejected') expect(result.reason.status).toBe(409);
        }
        const owner = fs.readFileSync(path.join(directory, 'server.lock'), 'utf8');
        await expect(claimConsoleServerLock(directory)).rejects.toThrow('already running');
        expect(fs.readFileSync(path.join(directory, 'server.lock'), 'utf8')).toBe(owner);
        expect(fs.existsSync(recovery)).toBe(false);
      } finally {
        for (const result of results) {
          if (result.status === 'fulfilled') result.value();
        }
      }
    }
  );

  test('does not reclaim an aged guard while its live owner is writing its identity', async () => {
    const recovery = path.join(directory, 'server.lock.recovery');
    const write = fs.writeFileSync.bind(fs);
    let competed = false;
    let competing: Promise<unknown> | undefined;
    let competingRelease: (() => void) | undefined;
    const spy = jest.spyOn(fs, 'writeFileSync').mockImplementation((filename, data, options) => {
      if (typeof filename === 'number' && !competed) {
        competed = true;
        const stale = new Date(Date.now() - 10_000);
        fs.utimesSync(recovery, stale, stale);
        competing = claimConsoleServerLock(directory).then(
          (release) => {
            competingRelease = release;
            throw new Error('A competing owner acquired the lock');
          },
          (error) => expect(error.status).toBe(409)
        );
      }
      write(filename, data, options);
    });
    let release: (() => void) | undefined;
    try {
      release = await claimConsoleServerLock(directory);
      await competing;
      expect(competed).toBe(true);
      await expect(claimConsoleServerLock(directory)).rejects.toThrow('already running');
    } finally {
      spy.mockRestore();
      release?.();
      competingRelease?.();
    }
  });

  test.each([`${process.pid}:live`, 'invalid-owner'])(
    'preserves an aged recovery guard with live or unknown ownership: %s',
    async (content) => {
      if (content.startsWith(`${process.pid}:`)) {
        const waitMs = Math.ceil(3_000 - process.uptime() * 1000);
        if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
      }
      const recovery = path.join(directory, 'server.lock.recovery');
      fs.writeFileSync(recovery, content);
      // Keep a live owner's guard older than the empty-lock grace period without predating process start.
      const ageMs = content.startsWith(`${process.pid}:`)
        ? Math.min(10_000, Math.floor(process.uptime() * 1000))
        : 10_000;
      const stale = new Date(Date.now() - ageMs);
      fs.utimesSync(recovery, stale, stale);
      await expect(claimConsoleServerLock(directory)).rejects.toThrow('recovery');
      expect(fs.readFileSync(recovery, 'utf8')).toBe(content);
    }
  );

  test('ignores an obsolete disk reclamation gate', async () => {
    const recovery = path.join(directory, 'server.lock.recovery');
    const gate = recovery + '.claim';
    fs.writeFileSync(recovery, '2147483647:abandoned');
    fs.mkdirSync(gate);
    const stale = new Date(Date.now() - 10_000);
    fs.utimesSync(gate, stale, stale);
    const release = await claimConsoleServerLock(directory);
    expect(fs.existsSync(recovery)).toBe(false);
    expect(fs.existsSync(path.join(directory, 'server.lock'))).toBe(true);
    expect(fs.statSync(gate).isDirectory()).toBe(true);
    release();
  });

  test('closes the descriptor and releases the socket when guard publication fails', async () => {
    const recovery = path.join(directory, 'server.lock.recovery');
    const write = fs.writeFileSync.bind(fs);
    let descriptor: number | undefined;
    const spy = jest.spyOn(fs, 'writeFileSync').mockImplementation((filename, data, options) => {
      if (typeof filename === 'number') {
        descriptor = filename;
        throw Object.assign(new Error('guard write failed'), { code: 'EIO' });
      }
      write(filename, data, options);
    });
    try {
      await expect(claimConsoleServerLock(directory)).rejects.toThrow('guard write failed');
      expect(descriptor).toBeDefined();
      expect(() => fs.fstatSync(descriptor!)).toThrow();
      expect(fs.existsSync(recovery)).toBe(false);
      expect(fs.existsSync(recovery + '.claim')).toBe(false);
    } finally {
      spy.mockRestore();
    }
    const release = await claimConsoleServerLock(directory);
    release();
  });

  test('leaves an unrelated listener and lock files untouched when the mutex port is busy', async () => {
    const filename = path.join(fs.realpathSync(directory), 'server.lock');
    const port = mutexPort(directory);
    const peer = createServer((socket) => socket.destroy());
    const connection = jest.fn();
    peer.on('connection', connection);
    await new Promise<void>((resolve, reject) => {
      peer.once('error', reject);
      peer.listen({ host: '127.0.0.1', port, exclusive: true }, resolve);
    });
    fs.writeFileSync(filename, '2147483647:stale');
    fs.writeFileSync(filename + '.recovery', '2147483647:abandoned');
    try {
      await expect(claimConsoleServerLock(directory)).rejects.toMatchObject({ status: 409 });
      expect(peer.listening).toBe(true);
      expect(connection).not.toHaveBeenCalled();
      expect(fs.readFileSync(filename, 'utf8')).toBe('2147483647:stale');
      expect(fs.readFileSync(filename + '.recovery', 'utf8')).toBe('2147483647:abandoned');
    } finally {
      await new Promise<void>((resolve, reject) =>
        peer.close((error) => (error ? reject(error) : resolve()))
      );
    }
    const release = await claimConsoleServerLock(directory);
    release();
  });

  test('recovers after a process is killed while publishing its guard under the socket mutex', async () => {
    const fixture = path.join(directory, 'crash.mts');
    const entry = pathToFileURL(path.resolve(__dirname, '../maker/console/cli.ts')).href;
    fs.writeFileSync(
      fixture,
      [
        "import fs from 'node:fs';",
        `import * as cli from ${JSON.stringify(entry)};`,
        'const { claimConsoleServerLock } = cli.default ?? cli;',
        'const write = fs.writeFileSync.bind(fs);',
        'fs.writeFileSync = (file, ...args) => {',
        '  write(file, ...args);',
        "  if (typeof file === 'number') process.kill(process.pid, 'SIGKILL');",
        '};',
        `await claimConsoleServerLock(${JSON.stringify(directory)});`,
      ].join('\n')
    );
    const child = spawnSync(
      process.execPath,
      ['--disable-warning=DEP0205', '--import', 'tsx', fixture],
      {
        encoding: 'utf8',
        timeout: 15000,
      }
    );
    expect(child.error).toBeUndefined();
    expect(child.stderr).toBe('');
    expect(child.signal).toBe('SIGKILL');
    const recovery = path.join(directory, 'server.lock.recovery');
    expect(fs.readFileSync(recovery, 'utf8')).toMatch(new RegExp(`^${child.pid}:`));
    const release = await claimConsoleServerLock(directory);
    expect(fs.existsSync(recovery)).toBe(false);
    expect(fs.existsSync(recovery + '.claim')).toBe(false);
    release();
  });

  test('preserves a replacement published during the PID probe', async () => {
    const filename = path.join(directory, 'server.lock');
    fs.writeFileSync(filename, '17860:previous');
    const probe = jest.spyOn(presence, 'hasProcessOwnerExited').mockImplementationOnce(async () => {
      fs.writeFileSync(filename, '17860:replacement');
      return true;
    });
    try {
      await expect(claimConsoleServerLock(directory)).rejects.toMatchObject({ status: 409 });
      expect(fs.readFileSync(filename, 'utf8')).toBe('17860:replacement');
    } finally {
      probe.mockRestore();
    }
  });

  test.each(['startedAt', 'mtime', 'live', 'unknown'])(
    'checks unresponsive session ownership before recovering launch locks (%s)',
    async (scenario) => {
      const oldHome = process.env.TAPTAP_MAKER_HOME;
      const dir = path.join(directory, 'console');
      fs.mkdirSync(dir);
      const session = path.join(dir, 'session.json');
      const stale = new Date(Date.now() - process.uptime() * 1000 - 60_000);
      const record = JSON.stringify({
        schema: 1,
        origin: 'http://127.0.0.1:54321',
        pid: process.pid,
        instanceId: '11111111-1111-4111-8111-111111111111',
        launcher: 'previous',
        startedAt: scenario === 'mtime' ? undefined : scenario === 'live' ? new Date() : stale,
      });
      fs.writeFileSync(session, record);
      if (scenario === 'mtime') fs.utimesSync(session, stale, stale);
      const locks = ['launch.lock', 'launch.lock.recovery'].map((name) => path.join(dir, name));
      for (const file of locks) {
        fs.writeFileSync(file, `${process.pid}:previous`);
        fs.utimesSync(file, stale, stale);
      }
      process.env.TAPTAP_MAKER_HOME = directory;
      const network = jest.spyOn(global, 'fetch').mockRejectedValue(new Error('ECONNREFUSED'));
      const launch = jest
        .spyOn(consoleLauncher, 'launchConsoleServerProcess')
        .mockRejectedValue(new Error('reached launcher'));
      const denied =
        scenario === 'unknown'
          ? jest.spyOn(process, 'kill').mockImplementation(() => {
              throw Object.assign(new Error('denied'), { code: 'EPERM' });
            })
          : undefined;
      try {
        const recover = scenario === 'startedAt' || scenario === 'mtime';
        await expect(runConsoleCli('open', { no_open: true, page: 'overview' })).rejects.toThrow(
          recover ? 'reached launcher' : 'ECONNREFUSED'
        );
        expect(launch).toHaveBeenCalledTimes(recover ? 1 : 0);
        expect(fs.readFileSync(session, 'utf8')).toBe(record);
        for (const file of locks) expect(fs.existsSync(file)).toBe(!recover);
      } finally {
        denied?.mockRestore();
        launch.mockRestore();
        network.mockRestore();
        if (oldHome === undefined) delete process.env.TAPTAP_MAKER_HOME;
        else process.env.TAPTAP_MAKER_HOME = oldHome;
      }
    }
  );

  test.each([
    [true, false],
    [false, false],
    [false, true],
  ])(
    'checks latest draining ownership: initially=%s replaced=%s',
    async (initiallyDraining, replaced) => {
      const oldHome = process.env.TAPTAP_MAKER_HOME;
      process.env.TAPTAP_MAKER_HOME = directory;
      fs.mkdirSync(path.join(directory, 'console'));
      fs.writeFileSync(
        path.join(directory, 'console/session.json'),
        JSON.stringify({
          schema: 1,
          origin: 'http://127.0.0.1:54321',
          token: 'a'.repeat(64),
          instanceId: '11111111-1111-4111-8111-111111111111',
          launcher: 'test',
          pid: process.pid,
          draining: initiallyDraining,
        })
      );
      const fetchMock = jest.spyOn(global, 'fetch').mockImplementation(async () => {
        const file = path.join(directory, 'console/session.json');
        const record = JSON.parse(fs.readFileSync(file, 'utf8'));
        fs.writeFileSync(
          file,
          JSON.stringify({
            ...record,
            draining: true,
            ...(replaced ? { instanceId: '22222222-2222-4222-8222-222222222222' } : {}),
          })
        );
        throw new TypeError('fetch failed');
      });
      const output = jest.spyOn(process.stdout, 'write').mockReturnValue(true);
      try {
        if (replaced) {
          await expect(runConsoleCli('status', { json: true })).rejects.toThrow('fetch failed');
          expect(output).not.toHaveBeenCalled();
        } else {
          await runConsoleCli('status', { json: true });
          expect(JSON.parse(String(output.mock.calls[0][0]))).toMatchObject({
            running: true,
            draining: true,
          });
        }
      } finally {
        fetchMock.mockRestore();
        output.mockRestore();
        if (oldHome === undefined) delete process.env.TAPTAP_MAKER_HOME;
        else process.env.TAPTAP_MAKER_HOME = oldHome;
      }
    }
  );

  test('reports failed shutdown and lets console stop retry a draining instance', async () => {
    const oldHome = process.env.TAPTAP_MAKER_HOME;
    process.env.TAPTAP_MAKER_HOME = directory;
    const instanceId = '11111111-1111-4111-8111-111111111111';
    fs.mkdirSync(path.join(directory, 'console'));
    fs.writeFileSync(
      path.join(directory, 'console/session.json'),
      JSON.stringify({
        schema: 1,
        origin: 'http://127.0.0.1:54321',
        instanceId,
        launcher: 'test',
        pid: process.pid,
        draining: true,
      })
    );
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ instanceId, draining: true, shutdownError: 'exit unknown' }),
    } as Response);
    const output = jest.spyOn(process.stdout, 'write').mockReturnValue(true);
    try {
      await runConsoleCli('status', { json: true });
      expect(JSON.parse(String(output.mock.calls[0][0]))).toMatchObject({
        ok: false,
        running: true,
        draining: true,
        error: 'exit unknown',
      });
      await expect(runConsoleCli('open', { no_open: true })).rejects.toThrow(
        'Run console stop to retry'
      );
      await runConsoleCli('stop', { json: true });
      expect(fetchMock).toHaveBeenCalledWith(
        'http://127.0.0.1:54321/api/shutdown',
        expect.objectContaining({ method: 'POST' })
      );
      expect(JSON.parse(String(output.mock.calls[1][0]))).toMatchObject({
        ok: true,
        running: true,
        draining: true,
      });
    } finally {
      fetchMock.mockRestore();
      output.mockRestore();
      if (oldHome === undefined) delete process.env.TAPTAP_MAKER_HOME;
      else process.env.TAPTAP_MAKER_HOME = oldHome;
    }
  });

  test('supervisor retains ownership and signal handlers until a failed close is retried successfully', async () => {
    const oldHome = process.env.TAPTAP_MAKER_HOME;
    process.env.TAPTAP_MAKER_HOME = directory;
    let finishClosed!: () => void;
    const closed = new Promise<void>((resolve) => {
      finishClosed = resolve;
    });
    const close = jest
      .fn()
      .mockRejectedValueOnce(new Error('exit unknown'))
      .mockImplementationOnce(async () => {
        finishClosed();
      });
    const start = jest.spyOn(consoleServer, 'startConsoleServer').mockResolvedValue({
      origin: 'http://127.0.0.1:54321',
      close,
      closed,
    } as any);
    const previousSignals = process.listenerCount('SIGTERM');
    try {
      await runConsoleSupervisor();
      process.emit('SIGTERM');
      await new Promise((resolve) => setImmediate(resolve));
      expect(close).toHaveBeenCalledTimes(1);
      expect(fs.existsSync(path.join(directory, 'console/session.json'))).toBe(true);
      expect(fs.existsSync(path.join(directory, 'console/server.lock'))).toBe(true);
      expect(process.listenerCount('SIGTERM')).toBe(previousSignals + 1);
      process.emit('SIGTERM');
      await new Promise((resolve) => setImmediate(resolve));
      expect(close).toHaveBeenCalledTimes(2);
      expect(fs.existsSync(path.join(directory, 'console/session.json'))).toBe(false);
      expect(fs.existsSync(path.join(directory, 'console/server.lock'))).toBe(false);
      expect(process.listenerCount('SIGTERM')).toBe(previousSignals);
    } finally {
      finishClosed();
      await new Promise((resolve) => setImmediate(resolve));
      start.mockRestore();
      if (oldHome === undefined) delete process.env.TAPTAP_MAKER_HOME;
      else process.env.TAPTAP_MAKER_HOME = oldHome;
    }
  });

  test.each([false, true])('opens token-free URLs with legacy session field=%s', async (legacy) => {
    const oldHome = process.env.TAPTAP_MAKER_HOME;
    process.env.TAPTAP_MAKER_HOME = directory;
    const entry = fs.realpathSync(process.argv[1]);
    const instanceId = '11111111-1111-4111-8111-111111111111';
    fs.mkdirSync(path.join(directory, 'console'));
    fs.writeFileSync(
      path.join(directory, 'console/session.json'),
      JSON.stringify({
        schema: 1,
        origin: 'http://127.0.0.1:54321',
        instanceId,
        launcher: createConsoleLauncherIdentity('dev', {
          entry,
          mtimeMs: fs.statSync(entry).mtimeMs,
        }),
        pid: process.pid,
        ...(legacy ? { token: 'unused-legacy-value' } : {}),
      })
    );
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ instanceId, draining: false }),
    } as Response);
    const output = jest.spyOn(process.stdout, 'write').mockReturnValue(true);
    try {
      await runConsoleCli('open', { no_open: true, json: true, legacy_wmi: true });
      expect(JSON.parse(String(output.mock.calls[0][0])).url).toBe('http://127.0.0.1:54321/');
      await runConsoleCli('status', { json: true });
      await runConsoleCli('stop', { json: true });
      expect(fetchMock).toHaveBeenCalledWith(
        'http://127.0.0.1:54321/api/shutdown',
        expect.objectContaining({ method: 'POST' })
      );
      for (const [, init] of fetchMock.mock.calls) {
        expect(init?.headers).not.toHaveProperty('Authorization');
        expect(init?.headers).toHaveProperty('Origin', 'http://127.0.0.1:54321');
      }
    } finally {
      fetchMock.mockRestore();
      output.mockRestore();
      if (oldHome === undefined) delete process.env.TAPTAP_MAKER_HOME;
      else process.env.TAPTAP_MAKER_HOME = oldHome;
    }
  });

  test('keeps a received remote compilation failure distinct from a lost result', async () => {
    const error = createMakerRemoteBuildError({
      isError: true,
      content: [{ type: 'text', text: 'compile failed' }],
    });
    expect(error.remote_result).toMatchObject({ isError: true });
    const result = await executeBuildCommand(directory, {
      build: (async () => ({
        mode: 'build_failed_after_submit',
        buildFailure: {
          name: error.name,
          message: error.message,
          remote_result: error.remote_result,
        },
      })) as never,
      access: async () => ({ blocked: false }),
      format: () => 'compile failed',
    });
    expect(result.ok).toBe(false);
    expect(result.unknown).toBe(false);
  });
  test('Windows console open attempts direct launch without requiring a user Host', async () => {
    if (process.platform !== 'win32') return;
    const previousHome = process.env.TAPTAP_MAKER_HOME;
    const previousToken = process.env.TAPTAP_MCP_MAC_TOKEN;
    const previousExitCode = process.exitCode;
    const output = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const isolatedHome = path.join(directory, 'without-host');
    process.env.TAPTAP_MAKER_HOME = isolatedHome;
    process.env.TAPTAP_MCP_MAC_TOKEN = 'private-secret';
    const launch = jest
      .spyOn(consoleLauncher, 'launchConsoleServerProcess')
      .mockRejectedValueOnce(new Error('NATIVE_LAUNCH_FAILED: EACCES'));
    try {
      await runConsoleCli('open', { no_open: true, json: true });
      const result = JSON.parse(output.mock.calls.map(([value]) => String(value)).join(''));
      expect(result).toMatchObject({
        ok: false,
        error: expect.stringContaining('NATIVE_LAUNCH_FAILED'),
      });
      expect(result.error).not.toContain('private-secret');
      expect(process.exitCode).toBe(1);
      expect(launch).toHaveBeenCalledTimes(1);
      expect(launch).toHaveBeenCalledWith(expect.objectContaining({ legacy: false }));
      expect(fs.existsSync(path.join(isolatedHome, 'console', 'server.log'))).toBe(false);
    } finally {
      launch.mockRestore();
      output.mockRestore();
      process.exitCode = previousExitCode;
      if (previousHome === undefined) delete process.env.TAPTAP_MAKER_HOME;
      else process.env.TAPTAP_MAKER_HOME = previousHome;
      if (previousToken === undefined) delete process.env.TAPTAP_MCP_MAC_TOKEN;
      else process.env.TAPTAP_MCP_MAC_TOKEN = previousToken;
    }
  });
  test('legacy console preview opts in to WMI only for its own start task', async () => {
    const fixture = path.join(directory, 'preview-launch-mode.cjs');
    fs.writeFileSync(fixture, 'console.log(JSON.stringify({ok:true,args:process.argv.slice(2)}))');
    const request = { project: directory, action: 'preview.start' as const, onOutput: () => {} };
    const legacy = await createConsoleExecutor({
      entry: fixture,
      execArgv: [],
      legacyPreviewLaunch: true,
    })(request);
    expect(legacy.args).toContain('--legacy-wmi');
    const host = await createConsoleExecutor({
      entry: fixture,
      execArgv: [],
      hostInstanceId: '123e4567-e89b-12d3-a456-426614174000',
    })(request);
    expect(host.args).not.toContain('--legacy-wmi');
  });
  test('console preview status executes in process without loading a CLI entry', async () => {
    const previousHome = process.env.TAPTAP_MAKER_HOME;
    process.env.TAPTAP_MAKER_HOME = path.join(directory, 'direct-home');
    const owner = new PreviewOwner();
    try {
      const result = await createConsoleExecutor({ entry: 'nonexistent-cli', previewOwner: owner })(
        {
          project: directory,
          action: 'preview.status',
          onOutput: () => {},
        }
      );
      expect(result).toMatchObject({ ok: true, state: 'stopped', process_alive: false });
    } finally {
      await owner.close();
      if (previousHome === undefined) delete process.env.TAPTAP_MAKER_HOME;
      else process.env.TAPTAP_MAKER_HOME = previousHome;
    }
  });
});
