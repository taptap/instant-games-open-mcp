import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ConsoleProjects } from '../maker/console/projects';
import { startConsoleServer } from '../maker/console/server';
import { getConsoleHtml } from '../maker/console/web';
import {
  MAKER_WORKBENCH_FULL_NAME,
  MAKER_WORKBENCH_NAME,
  WORKBENCH_OPEN_COOLDOWN_MS,
  WORKBENCH_TAB_TTL_MS,
  WorkbenchPresenceTracker,
  readWorkbenchSettings,
  saveWorkbenchSettings,
} from '../maker/console/workbenchState';
import {
  detectHeadlessBrowserReason,
  isWorkbenchHostManaged,
  openBrowser,
} from '../maker/console/cli';
import { evaluateMakerBuildPreferenceGate } from '../maker/server/mcp';
import { CanvasAutomationBridge } from '../maker/canvas/automationBridge';
import { getCanvasPageHtml } from '../maker/canvas/page';

function createTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function createFakeMakerProject(dir: string, projectId = 'proj-alpha'): string {
  fs.mkdirSync(path.join(dir, '.maker-mcp'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, '.maker-mcp', 'config.json'),
    JSON.stringify({ project_id: projectId, user_id: 'user-1' }),
    'utf8'
  );
  return fs.realpathSync(dir);
}

describe('Maker workbench presence, open-guard, settings and routing', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('detects headless environments consistently across platforms', () => {
    expect(detectHeadlessBrowserReason({ noOpen: true, env: { CI: 'true' } })).toBeUndefined();
    expect(detectHeadlessBrowserReason({ env: { TAPTAP_MAKER_NO_BROWSER: '1' } })).toBe(
      'TAPTAP_MAKER_NO_BROWSER'
    );
    expect(detectHeadlessBrowserReason({ env: { CI: 'true' } })).toBe('CI');
    expect(detectHeadlessBrowserReason({ env: { SSH_CONNECTION: '1.2.3.4 1 2 3' } })).toBe('SSH');
    expect(detectHeadlessBrowserReason({ env: {}, platform: 'linux' })).toBe('NO_DISPLAY');
    expect(
      detectHeadlessBrowserReason({ env: { DISPLAY: ':0' }, platform: 'linux' })
    ).toBeUndefined();
    expect(detectHeadlessBrowserReason({ env: {}, platform: 'darwin' })).toBeUndefined();
  });

  test('atomic open-intent prevents concurrent duplicate opens, clears cooldown on leave, and honors auto-open toggle', () => {
    const dir = createTempDir('maker-wb-guard-');
    dirs.push(dir);
    const settingsFile = path.join(dir, 'workbench-settings.json');
    const openGuardFile = path.join(dir, 'open-guard.json');
    let now = 1_000_000;

    const tracker = new WorkbenchPresenceTracker({
      now: () => now,
      settingsFile,
      openGuardFile,
    });

    // Default autoOpenWorkbench is true
    expect(readWorkbenchSettings(settingsFile)).toMatchObject({ autoOpenWorkbench: true });

    // Concurrent open for same project -> only first gets shouldOpen=true
    const first = tracker.evaluateOpenIntent({
      projectKey: 'proj-a',
      page: 'canvas',
      sessionId: 'conv-1',
      auto: true,
    });
    const second = tracker.evaluateOpenIntent({
      projectKey: 'proj-a',
      page: 'canvas',
      sessionId: 'conv-2',
      auto: false,
    });
    expect(first.shouldOpen).toBe(true);
    expect(first.action).toBe('open_browser');
    expect(second.shouldOpen).toBe(false);
    expect(second.action).toBe('cooldown_reused');

    // Different project is independent and allowed to open its own tab
    const otherProj = tracker.evaluateOpenIntent({
      projectKey: 'proj-b',
      page: 'overview',
      sessionId: 'conv-2',
      auto: false,
    });
    expect(otherProj.shouldOpen).toBe(true);

    // Tab registers heartbeat -> subsequent open reuses tab and queues navigation command
    tracker.recordHeartbeat({
      tabId: 'tab-a1',
      projectKey: 'proj-a',
      page: 'overview',
      visible: true,
    });
    const reused = tracker.evaluateOpenIntent({
      projectKey: 'proj-a',
      page: 'canvas',
      templateCategory: 'UI 设计',
      templateQ: 'UI拆分',
      auto: false,
    });
    expect(reused.shouldOpen).toBe(false);
    expect(reused.action).toBe('reused_tab');
    expect(reused.navigationQueued).toBe(true);
    const cmd = tracker.consumeCommand('tab-a1');
    expect(cmd).toMatchObject({
      type: 'navigate',
      page: 'canvas',
      templateCategory: 'UI 设计',
      templateQ: 'UI拆分',
    });
    // Consumed once
    expect(tracker.consumeCommand('tab-a1')).toBeUndefined();

    // User closes tab -> leave removes presence AND clears cooldown so immediate manual reopen succeeds
    tracker.recordLeave('tab-a1');
    const reopen = tracker.evaluateOpenIntent({
      projectKey: 'proj-a',
      page: 'canvas',
      auto: false,
    });
    expect(reopen.shouldOpen).toBe(true);

    // Reloaded tracker from disk still suppresses same auto sessionId within 12h
    now += WORKBENCH_OPEN_COOLDOWN_MS + 1000;
    const reloaded = new WorkbenchPresenceTracker({
      now: () => now,
      settingsFile,
      openGuardFile,
    });
    const suppressed = reloaded.evaluateOpenIntent({
      projectKey: 'proj-a',
      sessionId: 'conv-1',
      auto: true,
    });
    expect(suppressed.shouldOpen).toBe(false);
    expect(suppressed.action).toBe('auto_suppressed');

    // Disabling "自动开启 制造工作台" blocks auto=true even for new session, but allows explicit auto=false
    reloaded.updateSettings({ autoOpenWorkbench: false });
    const blockedAuto = reloaded.evaluateOpenIntent({
      projectKey: 'proj-a',
      sessionId: 'conv-new',
      auto: true,
    });
    expect(blockedAuto.shouldOpen).toBe(false);
    expect(blockedAuto.action).toBe('auto_open_disabled');
    const allowedManual = reloaded.evaluateOpenIntent({
      projectKey: 'proj-a',
      sessionId: 'conv-new',
      auto: false,
    });
    expect(allowedManual.shouldOpen).toBe(true);

    // Presence expires after 90s TTL
    reloaded.recordHeartbeat({
      tabId: 'tab-ttl',
      projectKey: 'proj-c',
      page: 'overview',
      visible: false,
    });
    expect(reloaded.snapshot('proj-c').projectTabActive).toBe(true);
    now += WORKBENCH_TAB_TTL_MS + 1;
    expect(reloaded.snapshot('proj-c').projectTabActive).toBe(false);
  });

  test('server endpoints preserve open-guard.json when preferences.json is overwritten, enforce page enum, and keep presence read-only', async () => {
    const dir = createTempDir('maker-wb-srv-');
    dirs.push(dir);
    const projDir = createFakeMakerProject(path.join(dir, 'game-alpha'), 'alpha-1');
    const registry = new ConsoleProjects(path.join(dir, 'projects.json'));
    const project = registry.add(projDir);
    const preferencesFile = path.join(dir, 'preferences.json');
    const workbenchSettingsFile = path.join(dir, 'workbench-settings.json');
    const openGuardFile = path.join(dir, 'open-guard.json');
    const now = 2_000_000;

    const server = await startConsoleServer({
      registry,
      execute: async () => ({ ok: true }),
      html: getConsoleHtml(),
      version: '0.0.43',
      instanceId: '11111111-1111-4111-8111-111111111111',
      preferencesFile,
      workbenchSettingsFile,
      openGuardFile,
      now: () => now,
      idleMs: 10_000,
    });
    try {
      const post = async (route: string, body: unknown) =>
        fetch(server.origin + route, {
          method: 'POST',
          headers: { Origin: server.origin, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
      const put = async (route: string, body: unknown) =>
        fetch(server.origin + route, {
          method: 'PUT',
          headers: { Origin: server.origin, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });

      // Invalid page enum is rejected (security boundary: never accepts arbitrary URLs)
      const badPage = await post('/api/workbench/open-intent', {
        projectKey: project.key,
        page: 'https://evil.example',
      });
      expect(badPage.status).toBe(400);

      // Record auto open in open-guard.json
      const openIntent = await post('/api/workbench/open-intent', {
        projectKey: project.key,
        page: 'canvas',
        sessionId: 'conv-persist',
        auto: true,
      });
      expect(openIntent.status).toBe(200);
      expect(await openIntent.json()).toMatchObject({ shouldOpen: true, action: 'open_browser' });
      expect(fs.existsSync(openGuardFile)).toBe(true);

      // Overwrite preferences.json by switching project -> open-guard.json & workbench-settings.json remain intact
      const savePref = await put('/api/console-preferences', { selectedProjectKey: project.key });
      expect(savePref.status).toBe(200);
      const saveSettings = await put('/api/settings/workbench', { autoOpenWorkbench: false });
      expect(saveSettings.status).toBe(200);
      expect(await saveSettings.json()).toMatchObject({ autoOpenWorkbench: false });
      await put('/api/console-preferences', { selectedProjectKey: null });

      expect(JSON.parse(fs.readFileSync(openGuardFile, 'utf8')).autoOpenedSessions).toHaveLength(1);
      expect(readWorkbenchSettings(workbenchSettingsFile)).toMatchObject({
        autoOpenWorkbench: false,
      });

      // Heartbeat + queued command via X-Maker-Tab-Id on /api/state
      await put('/api/settings/workbench', { autoOpenWorkbench: true });
      await post('/api/activity', {
        tabId: 'tab-live-1',
        projectKey: project.key,
        page: 'overview',
        visible: true,
      });
      const presenceRes = await fetch(
        server.origin + '/api/presence?project=' + encodeURIComponent(project.key)
      );
      expect(presenceRes.status).toBe(200);
      expect(await presenceRes.json()).toMatchObject({
        tabsCount: 1,
        projectTabActive: true,
        hasVisibleTab: true,
        autoOpenWorkbench: true,
      });

      const reuseIntent = await post('/api/workbench/open-intent', {
        projectKey: project.key,
        page: 'canvas',
        templateCategory: 'UI 设计',
        auto: false,
      });
      expect(await reuseIntent.json()).toMatchObject({
        shouldOpen: false,
        action: 'reused_tab',
        navigationQueued: true,
      });

      const stateRes = await fetch(server.origin + '/api/state', {
        headers: { 'X-Maker-Tab-Id': 'tab-live-1' },
      });
      const stateJson = (await stateRes.json()) as { pendingCommand?: Record<string, unknown> };
      expect(stateJson.pendingCommand).toMatchObject({
        type: 'navigate',
        page: 'canvas',
        templateCategory: 'UI 设计',
      });

      // Reused tab with uiFile queues navigate command carrying uiFile
      const uiReuseIntent = await post('/api/workbench/open-intent', {
        projectKey: project.key,
        page: 'ui-editor',
        uiFile: 'assets/ui/hud.ui.json',
        auto: false,
      });
      expect(await uiReuseIntent.json()).toMatchObject({
        shouldOpen: false,
        action: 'reused_tab',
        navigationQueued: true,
      });
      const uiStateRes = await fetch(server.origin + '/api/state', {
        headers: { 'X-Maker-Tab-Id': 'tab-live-1' },
      });
      expect(
        ((await uiStateRes.json()) as { pendingCommand?: unknown }).pendingCommand
      ).toMatchObject({
        type: 'navigate',
        page: 'ui-editor',
        uiFile: 'assets/ui/hud.ui.json',
      });

      const svgReuseIntent = await post('/api/workbench/open-intent', {
        projectKey: project.key,
        page: 'svg-editor',
      });
      expect(svgReuseIntent.status).toBe(200);
      expect(await svgReuseIntent.json()).toMatchObject({
        action: 'reused_tab',
        navigationQueued: true,
      });
      const svgState = await fetch(server.origin + '/api/state', {
        headers: { 'X-Maker-Tab-Id': 'tab-live-1' },
      });
      expect(await svgState.json()).toMatchObject({
        pendingCommand: { type: 'navigate', page: 'svg-editor' },
      });

      // Leave removes tab immediately
      await post('/api/activity/leave', { tabId: 'tab-live-1' });
      const afterLeave = await (
        await fetch(server.origin + '/api/presence?project=' + encodeURIComponent(project.key))
      ).json();
      expect(afterLeave).toMatchObject({ tabsCount: 0, projectTabActive: false });

      // Failed browser launch clears cooldown via /api/workbench/open-failed so immediate retry is not blocked
      const openAgain = await post('/api/workbench/open-intent', {
        projectKey: project.key,
        page: 'overview',
        auto: false,
      });
      expect(await openAgain.json()).toMatchObject({ shouldOpen: true, action: 'open_browser' });
      await post('/api/workbench/open-failed', { projectKey: project.key });
      const retryAfterFail = await post('/api/workbench/open-intent', {
        projectKey: project.key,
        page: 'overview',
        auto: false,
      });
      expect(await retryAfterFail.json()).toMatchObject({
        shouldOpen: true,
        action: 'open_browser',
      });
    } finally {
      await server.close();
    }
  });

  test('HTML shell and canvas page expose 制造工作台 name, auto-open toggle, bfcache recovery, ?page=canvas|projects routing and uiFile switching', () => {
    const html = getConsoleHtml();
    expect(html).toContain(`<title>${MAKER_WORKBENCH_FULL_NAME}</title>`);
    expect(html).toContain(`关闭${MAKER_WORKBENCH_NAME}`);
    expect(html).toContain('自动开启 制造工作台');
    expect(html).toContain("initialQuery.get('page') === 'canvas'");
    expect(html).toContain("initialQuery.get('page') === 'projects'");
    expect(html).toContain("initialQuery.get('page') === 'svg-editor'");
    expect(html).toContain("initialQuery.get('page') === 'project-assets'");
    expect(html).toContain(
      "['canvas', 'build', 'git', 'project-assets', 'particles', 'ui-editor', 'svg-editor', 'documents', 'settings', 'other'].includes(page)"
    );
    expect(html).toContain('openUiPath');
    expect(html).toContain('editor.refreshFiles');
    expect(html).toContain("window.addEventListener('pageshow'");
    expect(html).toContain("'/api/activity/leave'");

    const canvasHtml = getCanvasPageHtml();
    expect(canvasHtml).toContain('openRequestedTemplates');
    expect(canvasHtml).toContain('maker:open-templates');
    expect(canvasHtml).not.toContain('skipPendingAssets: true');
  });

  test('noOpen built-in browser path deduplicates active tabs, cooldown, session, and root open navigates to projects', () => {
    const dir = createTempDir('maker-workbench-noopen-');
    dirs.push(dir);
    let clock = 5_000_000;
    const tracker = new WorkbenchPresenceTracker({
      settingsFile: path.join(dir, 'workbench-settings.json'),
      openGuardFile: path.join(dir, 'open-guard.json'),
      now: () => clock,
    });

    // First built-in browser auto open reserves cooldown & session and signals shouldOpenUrl=true.
    const first = tracker.evaluateOpenIntent({
      projectKey: 'proj-builtin',
      page: 'canvas',
      sessionId: 'sess-builtin',
      auto: true,
      noOpen: true,
    });
    expect(first.action).toBe('url_only');
    expect(first.shouldOpen).toBe(false);
    expect(first.shouldOpenUrl).toBe(true);

    // Concurrent noOpen call within cooldown is suppressed so built-in browser does not double-open.
    clock += 1000;
    const concurrent = tracker.evaluateOpenIntent({
      projectKey: 'proj-builtin',
      page: 'canvas',
      noOpen: true,
    });
    expect(concurrent.action).toBe('cooldown_reused');
    expect(concurrent.shouldOpenUrl).toBe(false);

    // Once built-in browser tab heartbeats in, auto noOpen reuses tab and queues canvas navigation.
    tracker.recordHeartbeat({
      tabId: 'tab-builtin-1',
      projectKey: 'proj-builtin',
      page: 'overview',
      visible: true,
    });
    const reused = tracker.evaluateOpenIntent({
      projectKey: 'proj-builtin',
      page: 'canvas',
      templateCategory: 'UI 设计',
      sessionId: 'sess-builtin',
      auto: true,
      noOpen: true,
    });
    expect(reused.action).toBe('reused_tab');
    expect(reused.shouldOpenUrl).toBe(false);
    expect(reused.navigationQueued).toBe(true);
    expect(tracker.consumeCommand('tab-builtin-1')).toMatchObject({
      type: 'navigate',
      page: 'canvas',
      templateCategory: 'UI 设计',
    });

    // Root open without projectKey navigates an existing project tab to the project selector list.
    const rootOpen = tracker.evaluateOpenIntent({});
    expect(rootOpen.action).toBe('reused_tab');
    expect(rootOpen.shouldOpenUrl).toBe(false);
    expect(rootOpen.navigationQueued).toBe(true);
    expect(tracker.consumeCommand('tab-builtin-1')).toMatchObject({
      type: 'navigate',
      page: 'projects',
    });

    // After closing the tab, repeating auto=true with noOpen=true in the same session stays suppressed.
    tracker.recordLeave('tab-builtin-1');
    const suppressed = tracker.evaluateOpenIntent({
      projectKey: 'proj-builtin',
      sessionId: 'sess-builtin',
      auto: true,
      noOpen: true,
    });
    expect(suppressed.action).toBe('auto_suppressed');
    expect(suppressed.shouldOpenUrl).toBe(false);
  });

  test('CanvasAutomationBridge missing-page error guides opening 制造工作台 canvas instead of legacy 序列帧动画', () => {
    const bridge = new CanvasAutomationBridge();
    expect(() =>
      bridge.submit('proj-a', {
        requestId: '11111111-1111-4111-8111-111111111111',
        pageId: '22222222-2222-4222-8222-222222222222',
        canvasId: '33333333-3333-4333-8333-333333333333',
        action: 'inspect',
        input: {},
      })
    ).toThrow(/maker_open_workbench.*自由画布/);
  });

  test('openBrowser awaits spawn/error reliably when launcher binary is missing', async () => {
    // Driving this through PATH is not portable evidence: execvp falls back to its own search
    // path, and a spawn that hangs past the 2s fallback timer resolves as ok:true. Inject the
    // launcher failure instead so the error path is asserted deterministically.
    const childProcess = require('node:child_process') as typeof import('node:child_process');
    const originalSpawn = childProcess.spawn;
    childProcess.spawn = (() => {
      const child = new EventEmitter() as EventEmitter & { unref: () => void };
      child.unref = () => undefined;
      setImmediate(() => {
        child.emit('error', Object.assign(new Error('spawn xdg-open ENOENT'), { code: 'ENOENT' }));
      });
      return child;
    }) as typeof originalSpawn;
    const stderrWrite = jest.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      const result = await openBrowser('http://127.0.0.1:1/', 'linux');
      expect(result.ok).toBe(false);
      expect(result).toMatchObject({ code: 'ENOENT' });
    } finally {
      childProcess.spawn = originalSpawn;
      stderrWrite.mockRestore();
    }
  });

  test('CLI help uses one grouped source and status cli_argv/cli_entry quotes POSIX, PowerShell, and TSX entries safely', async () => {
    const { formatMakerCliHelp } = await import('../maker/cli/help');
    const {
      formatMakerCliCommand,
      quoteCliArg,
      resolveRunnableMakerCliArgv,
      resolveRunnableMakerCliEntry,
    } = await import('../maker/server/mcp');

    const textHelp = formatMakerCliHelp();
    expect(textHelp).toContain('Daily High-Frequency Workflows (CLI-First');
    expect(textHelp).toContain('TapTap 制造工作台，保留 console 子命令兼容');
    expect(textHelp).toContain('--page overview|canvas|ui-editor|svg-editor|build');
    expect(textHelp).toContain('taptap-maker settings get|set');
    expect(textHelp).toContain('taptap-maker svg capabilities --json');
    expect(textHelp).toContain('taptap-maker ui capabilities');
    expect(textHelp).toContain('taptap-maker project-check capabilities');
    expect(textHelp).toContain('[--open-workbench] [--no-open]');

    // POSIX quoting prevents $, backtick, and subshell expansion
    expect(quoteCliArg('/tmp/$HOME/maker.js', 'darwin')).toBe("'/tmp/$HOME/maker.js'");
    expect(quoteCliArg("/tmp/`whoami`/$(id)/a'b", 'linux')).toBe("'/tmp/`whoami`/$(id)/a'\\''b'");
    expect(quoteCliArg('/opt/node/bin/node', 'darwin')).toBe('/opt/node/bin/node');
    // PowerShell single-quoting is 100% literal (no $, `, or % expansion) and prefixes `&` when executable is quoted
    expect(quoteCliArg('C:\\Program Files\\nodejs\\node.exe', 'win32')).toBe(
      "'C:\\Program Files\\nodejs\\node.exe'"
    );
    expect(quoteCliArg("C:\\dev&test\\$env\\`x\\o'b\\proj", 'win32')).toBe(
      "'C:\\dev&test\\$env\\`x\\o''b\\proj'"
    );
    expect(quoteCliArg('D:\\我的游戏\\proj', 'win32')).toBe("'D:\\我的游戏\\proj'");
    expect(
      formatMakerCliCommand(
        ['C:\\Program Files\\nodejs\\node.exe', 'D:\\我的游戏\\$tmp\\maker.js'],
        'win32'
      )
    ).toBe("& 'C:\\Program Files\\nodejs\\node.exe' 'D:\\我的游戏\\$tmp\\maker.js'");

    expect(
      resolveRunnableMakerCliEntry({
        makerEntry: '/tmp/maker dist/maker.js',
        execPath: '/opt/node/bin/node',
        platform: 'darwin',
        env: {},
      })
    ).toBe("/opt/node/bin/node '/tmp/maker dist/maker.js'");
    expect(
      resolveRunnableMakerCliEntry({
        makerEntry: '/tmp/other/maker.js',
        execPath: '/Program Files/node/node.exe',
        platform: 'win32',
        env: { DSH_TAPTAP_MAKER_BIN: '/opt/dsh/maker.js' },
        existsSync: (target) => target === '/opt/dsh/maker.js',
      })
    ).toBe("& '/Program Files/node/node.exe' /tmp/other/maker.js");
    expect(
      resolveRunnableMakerCliEntry({
        execPath: '/opt/node/bin/node',
        platform: 'linux',
        env: { DSH_TAPTAP_MAKER_BIN: '/opt/dsh/maker.js' },
        existsSync: (target) => target === '/opt/dsh/maker.js',
      })
    ).toBe('/opt/node/bin/node /opt/dsh/maker.js');
    // TSX source dev entry resolves node + node_modules/tsx/dist/cli.mjs (never .cmd wrapper)
    expect(
      resolveRunnableMakerCliArgv({
        argv1: '/repo/src/maker/index.ts',
        execPath: '/Program Files/node/node.exe',
        platform: 'win32',
        env: {},
        existsSync: (target) =>
          target === '/repo/src/maker/index.ts' || target === '/repo/node_modules/tsx/dist/cli.mjs',
      })
    ).toEqual([
      '/Program Files/node/node.exe',
      '/repo/node_modules/tsx/dist/cli.mjs',
      '/repo/src/maker/index.ts',
    ]);
  });

  test('workflow preferences support schema 1 migration, project inheritance, and reset', () => {
    const dir = createTempDir('maker-wb-prefs-');
    const settingsFile = path.join(dir, 'workbench-settings.json');
    const projectA = createFakeMakerProject(path.join(dir, 'proj-a'), 'a');
    const projectB = createFakeMakerProject(path.join(dir, 'proj-b'), 'b');

    // Legacy schema 1 file migrates cleanly without losing autoOpenWorkbench=false.
    fs.writeFileSync(settingsFile, JSON.stringify({ schema: 1, autoOpenWorkbench: false }), 'utf8');
    const migrated = readWorkbenchSettings(settingsFile, { projectDir: projectA });
    expect(migrated.autoOpenWorkbench).toBe(false);
    expect(migrated.buildPreviewPreference).toBe('unset');
    expect(migrated.canvasCreationPreference).toBe('canvas');
    expect(migrated.uiWorkflowPreference).toBe('workbench_ui');

    // Global update applies to both projects unless overridden.
    saveWorkbenchSettings(
      {
        scope: 'global',
        patch: {
          buildPreviewPreference: 'local_preview',
          canvasCreationPreference: 'canvas',
          autoOpenWorkbench: true,
        },
      },
      settingsFile
    );
    expect(readWorkbenchSettings(settingsFile, { projectDir: projectB })).toMatchObject({
      buildPreviewPreference: 'local_preview',
      autoOpenWorkbench: true,
      overriddenKeys: [],
    });

    // Project override only affects project A.
    const savedA = saveWorkbenchSettings(
      {
        scope: 'project',
        projectDir: projectA,
        patch: {
          buildPreviewPreference: 'remote_build',
          canvasCreationPreference: 'direct_chat',
        },
      },
      settingsFile
    );
    expect(savedA.buildPreviewPreference).toBe('remote_build');
    expect(savedA.canvasCreationPreference).toBe('direct_chat');
    expect(savedA.sources.buildPreviewPreference).toBe('project');
    expect(savedA.overriddenKeys).toEqual(
      expect.arrayContaining(['buildPreviewPreference', 'canvasCreationPreference'])
    );
    expect(
      readWorkbenchSettings(settingsFile, { projectDir: projectB }).buildPreviewPreference
    ).toBe('local_preview');

    // Resetting project A restores global inheritance.
    const resetA = saveWorkbenchSettings(
      {
        scope: 'project',
        projectDir: projectA,
        resetKeys: ['buildPreviewPreference', 'canvasCreationPreference'],
      },
      settingsFile
    );
    expect(resetA.buildPreviewPreference).toBe('local_preview');
    expect(resetA.canvasCreationPreference).toBe('canvas');
    expect(resetA.overriddenKeys).toEqual([]);
  });

  test('isWorkbenchHostManaged recognizes TAPTAP_MAKER_WORKBENCH_OPEN_MODE=host', () => {
    expect(isWorkbenchHostManaged({})).toBe(false);
    expect(isWorkbenchHostManaged({ TAPTAP_MAKER_WORKBENCH_OPEN_MODE: 'browser' })).toBe(false);
    expect(isWorkbenchHostManaged({ TAPTAP_MAKER_WORKBENCH_OPEN_MODE: 'host' })).toBe(true);
    expect(isWorkbenchHostManaged({ TAPTAP_MAKER_WORKBENCH_OPEN_MODE: 'HOST' })).toBe(true);
  });

  test('evaluateMakerBuildPreferenceGate enforces unset/local_preview/ask for verify_or_preview and allows explicit remote builds', async () => {
    const dir = createTempDir('maker-build-gate-');
    const settingsFile = path.join(dir, 'workbench-settings.json');
    const projectDir = createFakeMakerProject(path.join(dir, 'game'), 'mp-game');
    fs.mkdirSync(path.join(projectDir, '.project'), { recursive: true });
    fs.writeFileSync(
      path.join(projectDir, '.project', 'settings.json'),
      JSON.stringify({ '@runtime': { multiplayer: { enabled: true } } }),
      'utf8'
    );

    // Explicit remote build always passes straight through.
    const explicit = await evaluateMakerBuildPreferenceGate({
      targetDir: projectDir,
      buildTrigger: 'explicit_remote_build',
      settingsFile,
    });
    expect(explicit.allowed).toBe(true);

    // Unset preference intercepts verify_or_preview once with 3 concise options & multiplayer notice.
    const unsetGate = await evaluateMakerBuildPreferenceGate({
      targetDir: projectDir,
      buildTrigger: 'verify_or_preview',
      settingsFile,
    });
    expect(unsetGate.allowed).toBe(false);
    expect(unsetGate.mode).toBe('preference_required');
    expect(unsetGate.options?.map((o) => o.id)).toEqual(['local_preview', 'remote_build', 'ask']);
    expect(unsetGate.multiplayerNotice).toContain('多人联机');
    expect(unsetGate.message).toContain('build_trigger="explicit_remote_build"');
    expect(unsetGate.message).toContain('不要再次反问');

    // ask preference also reminds AI to directly retry when user explicitly requested remote build.
    saveWorkbenchSettings(
      { scope: 'global', patch: { buildPreviewPreference: 'ask' } },
      settingsFile
    );
    const askGate = await evaluateMakerBuildPreferenceGate({
      targetDir: projectDir,
      settingsFile,
    });
    expect(askGate.allowed).toBe(false);
    expect(askGate.mode).toBe('ask_confirmation');
    expect(askGate.message).toContain('build_trigger="explicit_remote_build"');
    expect(askGate.message).toContain('不要再次反问');

    // local_preview guides to maker_local_preview.
    saveWorkbenchSettings(
      { scope: 'global', patch: { buildPreviewPreference: 'local_preview' } },
      settingsFile
    );
    const localGate = await evaluateMakerBuildPreferenceGate({
      targetDir: projectDir,
      buildTrigger: 'verify_or_preview',
      settingsFile,
    });
    expect(localGate.allowed).toBe(false);
    expect(localGate.mode).toBe('prefer_local_preview');

    // remote_build proceeds directly.
    saveWorkbenchSettings(
      { scope: 'project', projectDir, patch: { buildPreviewPreference: 'remote_build' } },
      settingsFile
    );
    const remoteGate = await evaluateMakerBuildPreferenceGate({
      targetDir: projectDir,
      buildTrigger: 'verify_or_preview',
      settingsFile,
    });
    expect(remoteGate.allowed).toBe(true);
  });

  test('console HTML includes Settings sub-tabs (偏好设置 & 模型设置) and build failure copy dialog', () => {
    const html = getConsoleHtml('test-instance', '0.0.43');
    expect(html).toContain('settings-tab-preferences');
    expect(html).toContain('settings-tab-models');
    expect(html).toContain('偏好设置');
    expect(html).toContain('模型设置');
    expect(html).toContain('showBuildFailureDialog');
    expect(html).toContain('一键复制报错日志（发给 AI 修复）');
    expect(html).toContain('buildErrorCopyPayload');
    expect(html).toContain('素材创作（生图 / 视频 / 3D）');
    expect(html).not.toContain('素材创作（生图 / 视频 / 3D / 音频）');
  });

  test('saveWorkbenchSettings serializes concurrent writes across processes and reclaims dead locks', async () => {
    const dir = createTempDir('maker-settings-lock-');
    const settingsFile = path.join(dir, 'workbench-settings.json');
    const lockFile = `${settingsFile}.lock`;

    // 1. Dead-PID lock file is safely reclaimed.
    fs.writeFileSync(lockFile, '99999999:dead-owner', 'utf8');
    const afterDead = saveWorkbenchSettings(
      { scope: 'global', patch: { buildPreviewPreference: 'local_preview' } },
      settingsFile
    );
    expect(afterDead.global.buildPreviewPreference).toBe('local_preview');
    expect(fs.existsSync(lockFile)).toBe(false);

    // 2. Active lock held briefly by another process blocks until released so updates merge cleanly.
    const { spawn } = await import('node:child_process');
    const holder = spawn(
      process.execPath,
      [
        '-e',
        `
        const fs = require('node:fs');
        const settingsFile = process.argv[1];
        const lockFile = settingsFile + '.lock';
        const token = process.pid + ':holder';
        const fd = fs.openSync(lockFile, 'wx', 0o600);
        fs.writeFileSync(fd, token);
        fs.closeSync(fd);
        process.stdout.write('LOCKED\\n');
        setTimeout(() => {
          const cur = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
          cur.global.canvasCreationPreference = 'direct_chat';
          fs.writeFileSync(settingsFile, JSON.stringify(cur, null, 2));
          fs.unlinkSync(lockFile);
        }, 120);
        `,
        settingsFile,
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );
    await new Promise<void>((resolve, reject) => {
      holder.stdout.once('data', () => resolve());
      holder.once('error', reject);
      holder.once('exit', (code) => {
        if (code !== 0) reject(new Error(`holder exited early: ${code}`));
      });
    });

    const saved = saveWorkbenchSettings(
      { scope: 'global', patch: { uiWorkflowPreference: 'code_direct' } },
      settingsFile
    );
    await new Promise<void>((resolve) => holder.once('close', () => resolve()));

    expect(saved.global.canvasCreationPreference).toBe('direct_chat');
    expect(saved.global.uiWorkflowPreference).toBe('code_direct');
    expect(saved.global.buildPreviewPreference).toBe('local_preview');
    expect(fs.existsSync(lockFile)).toBe(false);
  });

  test('MCP startup auto-open skips background launch when host manages workbench opening', () => {
    const mcpSource = fs.readFileSync(path.resolve(__dirname, '../maker/server/mcp.ts'), 'utf8');
    expect(mcpSource).toMatch(/const maybeAutoOpenWorkbench = [\s\S]*?isWorkbenchHostManaged\(\)/u);
  });
});
