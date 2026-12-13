import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  inspectPlayerPreviewSupport,
  normalizePreviewAuthMode,
  PLAYER_PREVIEW_GATEWAY,
  PLAYER_PREVIEW_TAG,
  playerPreviewProjectId,
} from '../maker/preview/configuration.js';
import { executePreviewOperation } from '../maker/cli/preview.js';
import { PreviewOwner } from '../maker/preview/owner.js';
import { ConsoleProjects } from '../maker/console/projects.js';
import { ConsoleTasks } from '../maker/console/tasks.js';
import { createConsoleExecutor } from '../maker/console/executor.js';

jest.mock('../maker/preview/prepare.js', () => ({
  ...jest.requireActual('../maker/preview/prepare.js'),
  requireManifestPreviewPlatform: jest.fn(),
}));

const fixtureTest = process.platform === 'win32' ? test.skip : test;

function createFakeRuntime(directory: string): string {
  const filename = path.join(directory, 'fake-runtime');
  const script = [
    '#!/usr/bin/env node',
    'const fs = require("node:fs");',
    'const path = require("node:path");',
    'const realDir = fs.realpathSync(__dirname);',
    'const logDir = path.join(realDir, "logs", "lua");',
    'fs.mkdirSync(logDir, { recursive: true });',
    'const args = process.argv.slice(2);',
    'const luaFile = path.join(logDir, "lua-2026-12-11-" + String(process.pid).padStart(6, "0") + ".log");',
    'fs.writeFileSync(luaFile, JSON.stringify({ l: "INFO", m: "ARGS=" + args.join(" ") }) + "\\n");',
    'console.log("INFO: Lua official log file initialized: " + luaFile);',
    'console.log("INFO: [QRCode] access_token=engine_secret_never_expose");',
    'process.on("SIGTERM", () => process.exit(0));',
    'setInterval(() => {}, 1000);',
  ].join('\n');
  fs.writeFileSync(filename, script, { mode: 0o755 });
  return filename;
}

function createBoundProject(
  parent: string,
  name: string,
  options: {
    projectId?: string;
    multiplayer?: boolean;
    env?: 'production' | 'rnd';
  } = {}
): string {
  const dir = path.join(parent, name);
  fs.mkdirSync(path.join(dir, '.maker-mcp'), { recursive: true });
  fs.mkdirSync(path.join(dir, '.project'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, '.maker-mcp/config.json'),
    JSON.stringify({
      project_id: 'maker-' + name,
    })
  );
  if (options.env) {
    fs.mkdirSync(path.join(dir, '.maker'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, '.maker/taptap-maker.local.json'),
      JSON.stringify({ env: options.env })
    );
  }
  fs.writeFileSync(
    path.join(dir, '.project/project.json'),
    JSON.stringify({
      ...(options.projectId ? { project_id: options.projectId } : {}),
      entry: 'main.lua',
    })
  );
  fs.writeFileSync(path.join(dir, '.project/resources.json'), JSON.stringify({}));
  fs.writeFileSync(
    path.join(dir, '.project/settings.json'),
    JSON.stringify(options.multiplayer ? { '@runtime': { multiplayer: { enabled: true } } } : {})
  );
  fs.writeFileSync(path.join(dir, 'scripts/main.lua'), 'print("ok")\n');
  return fs.realpathSync.native(dir);
}

describe('desktop player preview mode (P1)', () => {
  let root: string;
  let originalHome: string | undefined;
  let originalEnv: string | undefined;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-player-preview-'));
    originalHome = process.env.TAPTAP_MAKER_HOME;
    originalEnv = process.env.TAPTAP_MAKER_ENV;
    process.env.TAPTAP_MAKER_HOME = path.join(root, 'home');
    delete process.env.TAPTAP_MAKER_ENV;
  });

  afterEach(() => {
    if (originalHome === undefined) delete process.env.TAPTAP_MAKER_HOME;
    else process.env.TAPTAP_MAKER_HOME = originalHome;
    if (originalEnv === undefined) delete process.env.TAPTAP_MAKER_ENV;
    else process.env.TAPTAP_MAKER_ENV = originalEnv;
    fs.rmSync(root, { recursive: true, force: true });
  });

  test('validates p_* and m_* production project_id and rejects non-production or missing ID projects', () => {
    const single = createBoundProject(root, 'single', { projectId: 'p_xzoc' });
    const multi = createBoundProject(root, 'multi', { projectId: 'm_uxk3', multiplayer: true });
    const rnd = createBoundProject(root, 'rnd', { projectId: 'p_rnd', env: 'rnd' });
    const missingId = createBoundProject(root, 'noid', {});

    expect(playerPreviewProjectId(single)).toBe('p_xzoc');
    expect(inspectPlayerPreviewSupport(single)).toEqual({
      supported: true,
      project_id: 'p_xzoc',
      network_required: false,
      gateway: PLAYER_PREVIEW_GATEWAY,
      save_tag: PLAYER_PREVIEW_TAG,
    });

    expect(playerPreviewProjectId(multi)).toBe('m_uxk3');
    expect(inspectPlayerPreviewSupport(multi)).toEqual({
      supported: true,
      project_id: 'm_uxk3',
      network_required: true,
      gateway: PLAYER_PREVIEW_GATEWAY,
      save_tag: PLAYER_PREVIEW_TAG,
    });
    expect(inspectPlayerPreviewSupport(rnd).supported).toBe(false);
    expect(inspectPlayerPreviewSupport(rnd).reason).toMatch(/production/);
    expect(inspectPlayerPreviewSupport(missingId).supported).toBe(false);
    expect(inspectPlayerPreviewSupport(missingId).reason).toMatch(/p_ 或 m_ 开头/);
    expect(() => normalizePreviewAuthMode('invalid')).toThrow(/guest.*player/);
  });

  test('rejects conflicting or misplaced auth CLI options without starting preview', async () => {
    const single = createBoundProject(root, 'single-args', { projectId: 'p_demo' });
    const conflict = await executePreviewOperation('start', {
      target_dir: single,
      player: true,
      auth: 'guest',
    });
    expect(conflict.ok).toBe(false);
    expect(String(conflict.error)).toMatch(/不能同时指定/);

    const misplaced = await executePreviewOperation('status', {
      target_dir: single,
      player: true,
    });
    expect(misplaced.ok).toBe(false);
    expect(String(misplaced.error)).toMatch(/仅可用于/);
  });

  fixtureTest(
    'supports default guest start, mode switch to player, refresh keeping player, log redaction, and stop',
    async () => {
      const single = createBoundProject(root, 'lifecycle', { projectId: 'p_xzoc' });
      const runtimeBin = createFakeRuntime(root);
      const owner = new PreviewOwner();
      try {
        // 1. Default start remains guest (-skip_login)
        const guestStarted = await executePreviewOperation(
          'start',
          { target_dir: single, runtime: runtimeBin },
          undefined,
          owner
        );
        expect(guestStarted.ok).toBe(true);
        expect(guestStarted.auth_mode).toBe('guest');
        expect(guestStarted.player_login).toBe(false);
        expect(guestStarted.process_alive).toBe(true);

        // 2. Same owner switching from guest -> player cleanly stops old session and starts player session
        const playerStarted = await executePreviewOperation(
          'start',
          { target_dir: single, runtime: runtimeBin, player: true },
          undefined,
          owner
        );
        expect(playerStarted.ok).toBe(true);
        expect(playerStarted.auth_mode).toBe('player');
        expect(playerStarted.player_login).toBe(true);
        expect(playerStarted.game_id).toBe('p_xzoc');
        expect(playerStarted.login_gateway).toBe(PLAYER_PREVIEW_GATEWAY);
        expect(playerStarted.save_tag).toBe(PLAYER_PREVIEW_TAG);
        expect(playerStarted.session_id).not.toBe(guestStarted.session_id);

        // Wait briefly for fake runtime lua log to be polled
        await new Promise((resolve) => setTimeout(resolve, 400));
        const logs = await executePreviewOperation(
          'logs',
          { target_dir: single, tail: true },
          undefined,
          owner
        );
        expect(logs.ok).toBe(true);
        const texts = ((logs.logs as Array<{ text: string }>) || []).map((row) => row.text);
        expect(texts.some((line) => line.includes('-server=e.production.spark.xd.com'))).toBe(true);
        expect(texts.some((line) => line.includes('-game=p_xzoc'))).toBe(true);
        expect(texts.some((line) => line.includes('-tag=debug'))).toBe(true);
        expect(texts.some((line) => line.includes('-skip_login'))).toBe(false);
        expect(texts.some((line) => line.includes('engine_secret_never_expose'))).toBe(false);

        // 3. Refresh preserves player mode
        const refreshed = await executePreviewOperation(
          'refresh',
          { target_dir: single },
          undefined,
          owner
        );
        expect(refreshed.ok).toBe(true);
        expect(refreshed.auth_mode).toBe('player');
        expect(refreshed.player_login).toBe(true);
        expect(refreshed.reload_id).toBe(1);

        // 4. Switch back to guest
        const backToGuest = await executePreviewOperation(
          'start',
          { target_dir: single, runtime: runtimeBin, auth: 'guest' },
          undefined,
          owner
        );
        expect(backToGuest.ok).toBe(true);
        expect(backToGuest.auth_mode).toBe('guest');
        expect(backToGuest.player_login).toBe(false);

        // 5. Stop cleanly
        const stopped = await executePreviewOperation(
          'stop',
          { target_dir: single },
          undefined,
          owner
        );
        expect(stopped.ok).toBe(true);
        expect(stopped.state).toBe('stopped');
        expect(stopped.process_alive).toBe(false);
      } finally {
        await owner.close();
      }
    },
    30000
  );

  test('console tasks validate previewAuthMode and forward it to executor', async () => {
    const single = createBoundProject(root, 'console-task', { projectId: 'p_xzoc' });
    const registry = new ConsoleProjects(path.join(root, 'home/projects.json'));
    const project = registry.add(single);
    const seen: Array<{ action: string; previewAuthMode?: string }> = [];
    const tasks = new ConsoleTasks(registry, async (opts) => {
      seen.push({ action: opts.action, previewAuthMode: opts.previewAuthMode });
      return { ok: true };
    });

    expect(() =>
      tasks.start(project.key, 'preview.stop', undefined, undefined, undefined, undefined, 'player')
    ).toThrow(/Invalid preview auth mode/);
    expect(() =>
      tasks.start(project.key, 'preview.start', undefined, undefined, undefined, undefined, 'bogus')
    ).toThrow(/Invalid preview auth mode/);

    const task = tasks.start(
      project.key,
      'preview.start',
      undefined,
      undefined,
      undefined,
      undefined,
      'player'
    );
    expect(task.previewAuthMode).toBe('player');
    await tasks.settled();
    expect(seen).toEqual([{ action: 'preview.start', previewAuthMode: 'player' }]);

    // Verify in-process console executor forwards previewAuthMode and surfaces non-production error
    const rndProj = createBoundProject(root, 'console-rnd', {
      projectId: 'p_rnd',
      env: 'rnd',
    });
    const owner = new PreviewOwner();
    const executor = createConsoleExecutor({ entry: process.argv[1], previewOwner: owner });
    const res = await executor({
      project: rndProj,
      action: 'preview.start',
      previewAuthMode: 'player',
      onOutput: () => {},
    });
    expect(res.ok).toBe(false);
    expect(String(res.error)).toMatch(/production/);
    await owner.close();
  });
});
