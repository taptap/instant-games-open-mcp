import { Script, runInNewContext } from 'node:vm';
import { marked } from 'marked';
import { getConsoleHtml } from '../maker/console/web.js';
import { consoleThemeStyles } from '../maker/webTheme.js';

function luminance(hex: string): number {
  const channels = hex
    .slice(1)
    .match(/../g)!
    .map((pair) => {
      const channel = parseInt(pair, 16) / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

function script(): string {
  const html = getConsoleHtml();
  return html.match(/<script>([\s\S]*?)<\/script>/i)?.[1] ?? '';
}

function harness(hash = '', search = '?project=alpha', storageAvailable = true, clock = Date) {
  const storage = new Map<string, string>();
  const replaceState = jest.fn();
  const intervals = new Map<number, () => void>();
  let nextInterval = 1;
  const setInterval = jest.fn((callback: () => void) => {
    const id = nextInterval++;
    intervals.set(id, callback);
    return id;
  });
  const clearInterval = jest.fn((id: number) => intervals.delete(id));
  const fetch = jest.fn<Promise<unknown>, [string, { method: string; body?: string }]>(
    async () => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true }),
    })
  );
  const context = {
    Date: clock,
    URL,
    URLSearchParams,
    TextDecoder,
    Event,
    AbortController,
    matchMedia: jest.fn(() => ({ matches: false, addEventListener: jest.fn() })),
    requestAnimationFrame: jest.fn(() => 0),
    cancelAnimationFrame: jest.fn(),
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    console,
    location: { hash, search, href: 'http://localhost:1234/' + search + hash },
    history: { replaceState },
    sessionStorage: {
      setItem: (key: string, value: string) => storage.set(key, value),
      getItem: (key: string) => storage.get(key) ?? null,
    },
    localStorage: {
      setItem: (key: string, value: string) => storage.set('local:' + key, value),
      getItem: (key: string) => storage.get('local:' + key) ?? null,
    },
    document: {
      hidden: false,
      documentElement: { dataset: { theme: 'dark' } },
      addEventListener: jest.fn(),
      createElement: (tag: string) => ({
        tagName: tag,
        className: '',
        hidden: false,
        dataset: {},
        style: {},
        append: jest.fn(),
        prepend: jest.fn(),
        replaceChildren: jest.fn(),
        setAttribute: jest.fn(),
        addEventListener: jest.fn(),
        querySelectorAll: () => [],
      }),
      createElementNS: (_ns: string, tag: string) => ({
        tagName: tag,
        setAttribute: jest.fn(),
        append: jest.fn(),
      }),
      createTextNode: (value: string) => ({ textContent: value }),
      createDocumentFragment: () => ({ append: jest.fn() }),
      getElementById: jest.fn(() => ({
        textContent: '',
        className: '',
        hidden: true,
        dataset: {},
        contains: () => false,
        replaceChildren: jest.fn(),
        querySelectorAll: () => [],
        append: jest.fn(),
      })),
    },
    fetch,
  };
  if (!storageAvailable) context.sessionStorage = undefined as never;
  const exposed = script().replace(
    /\}\)\(\);\s*$/,
    `return {api, openConsoleDialog, consoleConfirm, consoleAlert, getDropdownBranchCatalog, getOverviewBranchList, selectDialog, confirmQrcode, previewActions, graphLayout, gitPolyline, gitEdgePoints, gitGraphTrunk, gitHistoryRows, runAction, runProjectAction, loadProject, safePreviewUrl, taskPreviewUrl, healthLabel,
      qrcodeImageSource: typeof qrcodeImageSource === 'function' ? qrcodeImageSource : undefined,
      clearConsoleLogs: typeof clearConsoleLogs === 'function' ? clearConsoleLogs : undefined,
      consoleLogText, logView, tasksFor, loadFortuneFrame, logLineClass, markdownNodes,
      showQrcode: typeof showQrcode === 'function' ? showQrcode : undefined,
      handleQrcodeCompletion: typeof handleQrcodeCompletion === 'function' ? handleQrcodeCompletion : undefined,
      offerIssueReport, showPendingIssueReport,
      showBuildFailureDialog, showPendingBuildFailureDialog, onConsoleDialogClosed,
      poll, pollState, renderSettingsPage, renderVisionSettings, parseCommitFiles, renderUnifiedDiff,
      openPendingWebPreviewTab,
      bumpViewEpoch: () => { viewEpoch++; },
      sendActivity, startActivityLease, dispose, shutdownConsole, rememberTask, buildPresentation, buildFailureMessage,
      canvasFrames, renderSvgEditor, setUiEditorFrame: frame => { uiEditorFrame = frame; },
      buildFailureDetails, luaLspPresentation, luaCheckBlocksBuild, runtimePresentation,
      previewPresentation: typeof previewPresentation === 'function' ? previewPresentation : undefined,
      previewStateLabel: typeof previewStateLabel === 'function' ? previewStateLabel : undefined,
      evaluatePreviewDraft: typeof evaluatePreviewDraft === 'function' ? evaluatePreviewDraft : undefined,
      currentPreviewDraft: typeof currentPreviewDraft === 'function' ? currentPreviewDraft : undefined,
      setPreviewMenuDraft: typeof setPreviewMenuDraft === 'function' ? setPreviewMenuDraft : undefined,
      openPreviewMenu: typeof openPreviewMenu === 'function' ? openPreviewMenu : undefined,
      closePreviewMenu: typeof closePreviewMenu === 'function' ? closePreviewMenu : undefined,
      rememberedPreviewMode: typeof rememberedPreviewMode === 'function' ? rememberedPreviewMode : undefined,
      applyPreviewModePrefs: typeof applyPreviewModePrefs === 'function' ? applyPreviewModePrefs : undefined,
      previewMenuOpenState: () => previewMenuOpen,
      setPreviewState: value => { preview = value; },
      runRefreshPreview: refreshPreview,
      taskOutputText: typeof taskOutputText === 'function' ? taskOutputText : undefined,
      taskStartsOpen: typeof taskStartsOpen === 'function' ? taskStartsOpen : undefined,
      luaCheckSummary: typeof luaCheckSummary === 'function' ? luaCheckSummary : undefined,
      pluginDescriptors, pluginUrl, pluginMessageMatches,
      pruneFailedPluginSessions, pluginSessions, sendPluginTheme,
      contextCheckSection, runContextCheck, ensureInitialContextCheck, contextDiagnosis, contextChecks, renderProjects,
      loadedState: () => loaded,
      acceptedCount: () => acceptedTasks.size,
      offline: () => offline,
      current: () => selected, detail: () => detail, chooseProject, busy,
      getCurrentProject, onProjectChange, page: () => page, setPage: value => { page = value; },
      setProjectQuery, projectKeyFromQuery,
      changeSelection: (key) => { selected = key; selectionEpoch++; },
      setup: (projects, hooks) => {
        state = {projects, tasks: []};
        updateChrome = hooks.render;
        updateBuild = hooks.render;
        renderConsoleLogs = hooks.render;
        renderOverview = hooks.render;
        render = hooks.render;
        refreshPreview = hooks.refresh;
        confirmAction = hooks.confirm;
        if (hooks.confirmQrcode) confirmQrcode = hooks.confirmQrcode;
        if (hooks.selectDialog) selectDialog = hooks.selectDialog;
        notify = hooks.notify;
        announce = hooks.announce;
        if (hooks.navigate) navigate = hooks.navigate;
        if (hooks.runAction) runAction = hooks.runAction;
        if (hooks.loadProject) loadProject = hooks.loadProject;
        if (hooks.leaveUiEditor) leaveUiEditor = hooks.leaveUiEditor;
      }
    };})();`
  );
  const window = {
    setTimeout: jest.fn(),
    clearTimeout: jest.fn(),
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    dispatchEvent: jest.fn(),
    open: jest.fn(),
    parent: undefined as unknown,
  };
  window.parent = window;
  const api = runInNewContext(exposed, { ...context, window });
  return {
    api,
    fetch,
    storage,
    replaceState,
    intervals,
    setInterval,
    clearInterval,
    context,
    window,
  };
}

describe('Maker console standalone UI', () => {
  it.each(['missing URL', 'temporary read failure', 'unavailable status', 'failed task'])(
    'settles the Web preview tab after %s',
    async (scenario) => {
      const { api, fetch, window } = harness();
      const popup = { closed: false, location: { replace: jest.fn() }, close: jest.fn() };
      window.open.mockReturnValue(popup);
      const notify = jest.fn();
      const refresh = jest.fn(async () => {});
      api.setup([{ key: 'alpha', name: 'Test', valid: true }], {
        render: jest.fn(),
        confirm: jest.fn(),
        notify,
        announce: jest.fn(),
        refresh,
      });
      const url = 'http://maker-0123456789abcdef01234567.localhost:22344/';
      const task = {
        id: 'one',
        projectKey: 'alpha',
        action: 'preview.start',
        status: 'succeeded',
        result: { preview_url: url },
      };
      const response = (data: object, code = 200) => ({
        ok: code === 200,
        status: code,
        json: async () => data,
      });
      const stopped = {
        process_alive: false,
        install_state: 'ready',
        web_runtime: { install_state: 'ready' },
      };
      let reads = 0;
      fetch.mockImplementation(async (path, options) => {
        if (path.endsWith('?check_server_changes=1')) return response(stopped);
        if (path.endsWith('/preview'))
          return response({ ...stopped, process_alive: true, target: 'web', preview_url: url });
        if (path === '/api/tasks' && options.method === 'POST') {
          if (scenario === 'missing URL')
            return response({ ...task, result: { result_truncated: true } });
          if (scenario === 'failed task')
            return response({ ...task, status: 'failed', error: 'Runtime failed' });
          return response({ ...task, status: 'running' });
        }
        if (path === '/api/tasks/one') {
          reads++;
          if (reads === 1 || scenario === 'unavailable status')
            return response({ error: 'Read failed' }, 503);
          return response(task);
        }
        return response({});
      });
      const webWindow = api.openPendingWebPreviewTab();
      await api.runAction('preview.start', { previewTarget: 'web', webWindow });
      expect(window.open).toHaveBeenCalledTimes(1);
      expect(window.open).toHaveBeenCalledWith('/web-preview/pending', '_blank');
      expect(
        fetch.mock.calls.filter(([path, opts]) => path === '/api/tasks' && opts.method === 'POST')
      ).toHaveLength(1);
      if (scenario === 'missing URL' || scenario === 'temporary read failure') {
        expect(popup.location.replace).toHaveBeenCalledWith(url);
        expect(popup.close).not.toHaveBeenCalled();
      } else {
        expect(popup.location.replace).not.toHaveBeenCalled();
        expect(popup.close).toHaveBeenCalledTimes(1);
      }
      if (scenario === 'temporary read failure') expect(reads).toBe(2);
      if (scenario === 'unavailable status') {
        expect(reads).toBe(3);
        expect(notify).toHaveBeenCalledWith(expect.stringContaining('暂时无法确认'), 'warning');
      }
    }
  );

  it.each(['success', 'cancel', 'install failure', 'start failure', 'popup blocked'])(
    'handles the first Web Runtime installation and launch after %s',
    async (scenario) => {
      const { api, fetch, window } = harness();
      const popup = { closed: false, location: { replace: jest.fn() }, close: jest.fn() };
      const notify = jest.fn();
      const actions: string[] = [];
      const confirm = jest.fn(async () => scenario !== 'cancel');
      const url = 'http://maker-0123456789abcdef01234567.localhost:22344/';
      api.setup([{ key: 'alpha', name: 'Test', valid: true }], {
        render: jest.fn(),
        confirm,
        notify,
        announce: jest.fn(),
        refresh: jest.fn(),
      });
      window.open.mockImplementation(() => {
        expect(confirm).toHaveBeenCalledTimes(1);
        expect(actions).toEqual([]);
        return scenario === 'popup blocked' ? null : popup;
      });
      fetch.mockImplementation(async (path, options) => {
        const response = (data: object) => ({ ok: true, status: 200, json: async () => data });
        if (path === '/api/tasks' && options.method === 'POST') {
          const { action } = JSON.parse(options.body!);
          actions.push(action);
          const failed =
            action === 'preview.install'
              ? scenario === 'install failure'
              : scenario === 'start failure';
          return response({
            id: action,
            projectKey: 'alpha',
            action,
            status: failed ? 'failed' : 'succeeded',
            result: { preview_url: url },
          });
        }
        return response({
          process_alive: false,
          web_runtime: { install_state: actions.length ? 'ready' : 'missing' },
        });
      });
      await api.runAction('preview.install', { previewTarget: 'web', startAfterInstall: true });
      expect(window.open).toHaveBeenCalledTimes(scenario === 'cancel' ? 0 : 1);
      const expectedActions = scenario === 'cancel' ? [] : ['preview.install'];
      if (scenario !== 'cancel' && scenario !== 'install failure')
        expectedActions.push('preview.start');
      expect(actions).toEqual(expectedActions);
      if (scenario === 'success') expect(popup.location.replace).toHaveBeenCalledWith(url);
      else expect(popup.location.replace).not.toHaveBeenCalled();
      expect(popup.close).toHaveBeenCalledTimes(scenario.endsWith('failure') ? 1 : 0);
      if (scenario === 'popup blocked')
        expect(notify).toHaveBeenCalledWith(expect.stringContaining('打开 Web 预览'), 'warning');
    }
  );

  it('delegates cross-origin isolation to the SVG editor iframe', () => {
    const { api, context } = harness();
    const host = context.document.getElementById();
    context.document.getElementById.mockReturnValueOnce(host);
    api.renderSvgEditor();
    expect(host.append).toHaveBeenCalledWith(
      expect.objectContaining({
        tagName: 'iframe',
        src: '/svg-editor/',
        allow: 'cross-origin-isolated',
      })
    );
  });

  it('retains unsaved SVG frames only for their original project and detaches clean frames', () => {
    const { api, context } = harness();
    const host = context.document.getElementById();
    context.document.getElementById.mockReturnValue(host);
    api.setup(
      [
        { key: 'a', valid: true },
        { key: 'b', valid: true },
      ],
      {}
    );
    api.changeSelection('a');
    api.renderSvgEditor();
    const first = host.append.mock.calls[0][0];
    first.contentDocument = new EventTarget();
    first.contentDocument.addEventListener('maker-svg-editor-before-detach', (e: Event) =>
      e.preventDefault()
    );
    api.changeSelection('b');
    api.renderSvgEditor();
    expect(first.hidden).toBe(true);
    const second = host.append.mock.calls[1][0];
    expect(second.src).toBe('/svg-editor/?project=b');
    second.contentDocument = new EventTarget();
    second.remove = jest.fn();
    api.changeSelection('a');
    api.renderSvgEditor();
    expect(second.remove).toHaveBeenCalled();
    expect(first.hidden).toBe(false);
    expect(host.append).toHaveBeenCalledTimes(2);
  });

  it('keeps primary button text readable in both themes', () => {
    const foreground = consoleThemeStyles.match(/--on-primary:(#[\da-f]{6})/i)![1];
    const backgrounds = Array.from(consoleThemeStyles.matchAll(/--primary:(#[\da-f]{6})/gi));
    expect(backgrounds).toHaveLength(2);
    for (const [, background] of backgrounds) {
      const colors = [luminance(background), luminance(foreground)];
      expect((Math.max(...colors) + 0.05) / (Math.min(...colors) + 0.05)).toBeGreaterThanOrEqual(
        4.5
      );
    }
  });

  it('reuses one brand shape across the two sidebar presentations', () => {
    const html = getConsoleHtml();
    expect(html.match(/id="maker-brand-shape"/g)).toHaveLength(1);
    expect(html.match(/href="#maker-brand-shape"/g)).toHaveLength(2);
  });

  it('checks only the current project with no additional scope selector', async () => {
    const { api, fetch, context } = harness();
    const created: any[] = [];
    const createElement = context.document.createElement;
    context.document.createElement = ((tag: string) => {
      const element = createElement(tag);
      created.push(element);
      return element;
    }) as any;
    api.contextCheckSection();
    expect(fetch).not.toHaveBeenCalled();
    expect(created.some((item) => item.tagName === 'select')).toBe(false);
    const details = created.find((item) => item.tagName === 'details');
    expect(details.append.mock.calls.flat()).toContain(
      created.find((item) => item.className.includes('context-check-actions'))
    );
    api.contextChecks.set('alpha', {
      result: {
        complete: true,
        checkedAt: new Date().toISOString(),
        client: 'project',
        sources: [],
        findings: [],
        warnings: [],
        warningCounts: { invalid: 0, unverified: 0, skipped: 0 },
      },
    });
    api.contextCheckSection();
    expect(created.filter((item) => item.tagName === 'details').every((item) => !item.open)).toBe(
      true
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it('automatically checks each valid project once, without retrying failure or scanning globals', async () => {
    const { api, fetch } = harness();
    api.setup(
      [
        { key: 'alpha', valid: true },
        { key: 'beta', valid: true },
        { key: 'invalid', valid: false },
      ],
      { render: jest.fn() }
    );
    api.setPage('projects');
    api.ensureInitialContextCheck();
    expect(fetch).not.toHaveBeenCalled();
    api.setPage('overview');
    fetch.mockRejectedValueOnce(new Error('read failure'));
    api.ensureInitialContextCheck();
    api.ensureInitialContextCheck();
    expect(fetch).toHaveBeenCalledTimes(1);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(api.contextChecks.get('alpha').loading).toBe(false);
    api.ensureInitialContextCheck();
    expect(fetch).toHaveBeenCalledTimes(1);
    api.ensureInitialContextCheck();
    expect(fetch).toHaveBeenCalledTimes(1);
    api.changeSelection('invalid');
    api.ensureInitialContextCheck();
    expect(fetch).toHaveBeenCalledTimes(1);
    api.changeSelection('beta');
    api.ensureInitialContextCheck();
    expect(fetch).toHaveBeenCalledTimes(2);
    api.changeSelection('alpha');
    api.ensureInitialContextCheck();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each([
    { counts: { invalid: 0, unverified: 0, skipped: 0 }, complete: true, title: '未发现明确异常' },
    {
      counts: { invalid: 3, unverified: 1, skipped: 2 },
      complete: false,
      title: '发现 3 项文件或配置异常，展开查看',
    },
    {
      counts: { invalid: 0, unverified: 1, skipped: 2 },
      complete: false,
      title: '已检查部分未发现明确异常',
    },
  ])('reports only evidenced anomalies, with $title', ({ counts, complete, title }) => {
    const { api, context } = harness();
    const created: any[] = [];
    const createElement = context.document.createElement;
    context.document.createElement = ((tag: string) => {
      const element = createElement(tag);
      created.push(element);
      return element;
    }) as any;
    const result = {
      client: 'project',
      checkedAt: '2026-10-26',
      complete,
      sources: [
        {
          id: 'large',
          kind: 'skills',
          scope: 'project',
          name: 'large-skill',
          path: 'skills/large/SKILL.md',
          bytes: 100 * 1024,
          loading: 'on-demand',
          aliases: [],
        },
      ],
      findings: [],
      warnings: [],
      warningCounts: counts,
    };
    api.contextChecks.set('alpha', { result });
    api.contextCheckSection();
    const rows = created
      .find((item) => item.className === 'context-check-status')
      .append.mock.calls.flat();
    expect(rows).toHaveLength(counts.unverified || counts.skipped ? 4 : 3);
    expect(rows[0].textContent).toBe(title);
    expect(rows[0].className).toBe(counts.invalid ? 'context-error' : 'muted');
    expect(rows.some((item: any) => item.textContent.includes('实际上下文占用'))).toBe(true);
    expect(created.some((item) => /中风险|高风险|预警线/.test(item.textContent || ''))).toBe(false);
    expect(created.find((item) => item.textContent === '100.0 KiB · 通常按需加载').className).toBe(
      'muted'
    );
    expect(api.contextDiagnosis(result)).not.toMatch(/中风险|高风险|预警线/);
  });

  it('isolates context results by project while requests are in flight', async () => {
    const { api, fetch } = harness();
    const render = jest.fn();
    api.setup([], { render });
    api.setPage('overview');
    let finish!: (result: unknown) => void;
    fetch.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const checking = api.runContextCheck();
    await api.runContextCheck();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0]).toBe('/api/projects/alpha/context-check');
    api.changeSelection('beta');
    render.mockClear();
    const result = { client: 'project', sources: [], findings: [], warnings: [] };
    finish({ ok: true, status: 200, json: async () => result });
    await checking;
    expect(render).not.toHaveBeenCalled();
    expect(api.contextChecks.get('alpha').result).toEqual(result);
    expect(api.contextChecks.has('beta')).toBe(false);
  });

  it('folds long context warning lists and includes omitted counts in the diagnosis', () => {
    const { api, context } = harness();
    const created: any[] = [];
    const createElement = context.document.createElement;
    context.document.createElement = ((tag: string) => {
      const element = createElement(tag);
      created.push(element);
      return element;
    }) as any;
    const result = {
      complete: false,
      client: 'project',
      checkedAt: '2026-10-26',
      sources: [],
      findings: [],
      warnings: [{ kind: 'invalid', message: '跳过失效链接：skills/example' }],
      warningCounts: { invalid: 6, unverified: 0, skipped: 0 },
      omittedWarningCount: 5,
    };
    api.contextChecks.set('alpha', { result });
    api.contextCheckSection();
    const warnings = created.find((item) => item.className.includes('context-warnings'));
    expect(warnings.tagName).toBe('details');
    expect(warnings.open).not.toBe(true);
    expect(
      created.find(
        (item) => item.tagName === 'summary' && item.textContent === '异常与未完成项 · 6 条'
      )
    ).toBeDefined();
    expect(
      created.some(
        (item) => item.textContent === '另有 5 条未展示。请先处理已列出的来源，再重新检查。'
      )
    ).toBe(true);
    expect(api.contextDiagnosis(result)).toContain('另有 5 条未展示。');
    expect(api.contextDiagnosis(result)).not.toContain('未完成项未展示');
  });

  it('allows retry after a failed context check and describes measurement limits in copied output', async () => {
    const { api, fetch } = harness();
    api.setup([], { render: jest.fn() });
    api.setPage('overview');
    fetch.mockRejectedValueOnce(new Error('private diagnostic'));
    await api.runContextCheck();
    expect(api.contextChecks.get('alpha')).toMatchObject({ loading: false, result: null });
    expect(api.contextChecks.get('alpha').error).toContain('重新检查');
    expect(api.contextChecks.get('alpha').error).not.toContain('private');
    const result = {
      checkedAt: '2026-10-26',
      client: 'project',
      complete: false,
      sources: [],
      findings: [],
      warnings: [{ kind: 'skipped', message: '读取上限' }],
      warningCounts: { invalid: 0, unverified: 0, skipped: 1 },
    };
    fetch.mockResolvedValueOnce({ ok: true, status: 200, json: async () => result });
    await api.runContextCheck();
    expect(api.contextChecks.get('alpha').result).toEqual(result);
    expect(api.contextDiagnosis(result)).toContain('文件体积不等于已加载上下文');
    expect(api.contextDiagnosis(result)).toContain('跳过项：读取上限');
  });

  it('places settings behind the top-right gear instead of the main navigation', () => {
    const html = getConsoleHtml();
    expect(html).toContain('id="settings-button"');
    expect(html).not.toContain('<button data-page="settings">');
  });

  it('matches quoted Git paths and keeps hunk lines that look like file headers', () => {
    const { api, context } = harness();
    const created: Array<
      ReturnType<typeof context.document.createElement> & { textContent?: string }
    > = [];
    const create = context.document.createElement;
    context.document.createElement = (tag) => {
      const element = create(tag);
      created.push(element);
      return element;
    };
    const encodedPath = 'dir/\\344\\270\\255\\346\\226\\207\\t space.lua ';
    const path = 'dir/中文\t space.lua ';
    expect(api.parseCommitFiles('M\t"' + encodedPath + '"\n')).toEqual([
      { status: 'M', rawCode: 'M', path, diffKey: path },
    ]);
    api.renderUnifiedDiff(
      [
        'diff --git "a/' + encodedPath + '" "b/' + encodedPath + '"',
        '--- "a/' + encodedPath + '"',
        '+++ "b/' + encodedPath + '"',
        '@@ -4,2 +6,2 @@',
        '--- comment',
        '+++ value',
        ' context  ',
        '',
      ].join('\n')
    );
    expect(created.find((element) => element.className === 'git-diff-file')?.dataset).toEqual({
      diffFile: path,
    });
    expect(created.map((element) => element.textContent)).toEqual(
      expect.arrayContaining(['-- comment', '++ value', 'context  ', '5', '7', '+1', '-1'])
    );
  });

  it('renders the vision settings form without a selected project', async () => {
    const { api, fetch, context } = harness('', '?page=settings');
    api.setPage('settings');
    const view = { querySelectorAll: () => [], contains: () => false, replaceChildren: jest.fn() };
    context.document.getElementById.mockImplementation(((id: string) =>
      id === 'view' ? view : null) as any);
    fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        vision: { source: 'local' },
        generation: { source: 'maker' },
        profiles: [],
      }),
    });
    await api.renderVisionSettings();
    expect(view.replaceChildren).toHaveBeenCalledTimes(1);
    expect(view.replaceChildren.mock.calls[0][0].id).toBe('ui-vision-settings');
    expect(fetch.mock.calls[0][0]).toBe('/api/settings/models');
  });

  it('reuses a named API for generation without requesting or submitting its key', async () => {
    const { api, fetch, context } = harness('', '?page=settings');
    api.setPage('settings');
    const view = { querySelectorAll: () => [], contains: () => false, replaceChildren: jest.fn() };
    context.document.getElementById.mockImplementation(((id: string) =>
      id === 'view' ? view : null) as any);
    const created: any[] = [];
    const createElement = context.document.createElement;
    context.document.createElement = ((tag: string) => {
      const element: any = createElement(tag);
      element.value = '';
      element.options = [];
      element.append = jest.fn((...children) => {
        if (tag === 'select') element.options.push(...children);
      });
      created.push(element);
      return element;
    }) as any;
    const response = () => ({
      ok: true,
      status: 200,
      json: async () => ({
        vision: { source: 'local' },
        generation: { source: 'maker' },
        profiles: [
          {
            id: 'shared',
            name: 'GPT',
            model: 'image-model',
            baseUrl: 'https://example.invalid',
            hasKey: true,
          },
        ],
      }),
    });
    fetch.mockResolvedValue(response());
    await api.renderVisionSettings();
    const selects = created.filter((element) => element.tagName === 'select');
    expect(selects).toHaveLength(4);
    const source = selects[2];
    const profiles = selects[3];
    source.value = 'custom';
    await source.onchange();
    expect(fetch).toHaveBeenCalledTimes(1);
    profiles.value = 'shared';
    await profiles.onchange();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetch.mock.calls[1][1].body!)).toEqual({
      action: 'select',
      kind: 'generation',
      source: 'custom',
      profileId: 'shared',
    });
    expect(created.some((element) => element.type === 'password')).toBe(false);
    expect(source.disabled).toBe(false);
  });

  it.each([true, false])(
    'uses project availability (%s) and offers only API recognition',
    async (serverAvailable) => {
      const { api, fetch, context } = harness('', '?page=settings&project=alpha');
      api.setPage('settings');
      const view = {
        querySelectorAll: () => [],
        contains: () => false,
        replaceChildren: jest.fn(),
      };
      context.document.getElementById.mockImplementation(((id: string) =>
        id === 'view' ? view : null) as any);
      const created: any[] = [];
      const create = context.document.createElement;
      context.document.createElement = ((tag: string) => {
        const el: any = create(tag);
        el.value = '';
        el.options = [];
        el.append = jest.fn((...children) => {
          if (tag === 'select') el.options.push(...children);
        });
        created.push(el);
        return el;
      }) as any;
      fetch.mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          vision: { source: 'server', serverAvailable },
          generation: { source: 'maker' },
          profiles: [],
        }),
      });
      await api.renderVisionSettings();
      const selects = created.filter((el) => el.tagName === 'select');
      // Local and web recognition are retired; vision offers Server API and custom API only.
      expect(selects[0].options.map((el: any) => el.value)).toEqual(['server', 'custom']);
      expect(selects[2].options.some((el: any) => el.value === 'chatgpt-web')).toBe(false);
      expect(selects[0].options.find((el: any) => el.value === 'server').disabled).toBe(
        !serverAvailable
      );
      expect(fetch.mock.calls[0][0]).toBe('/api/settings/models?project=alpha');
      expect(selects[0].value).toBe('server');
      expect(created.some((el) => el.type === 'password')).toBe(false);
    }
  );

  it('disables model selects while saving and restores their value on failure', async () => {
    const { api, fetch, context } = harness('', '?page=settings');
    api.setPage('settings');
    const view = { querySelectorAll: () => [], contains: () => false, replaceChildren: jest.fn() };
    context.document.getElementById.mockImplementation(((id: string) =>
      id === 'view' ? view : null) as any);
    const selects: any[] = [];
    const create = context.document.createElement;
    const classList = { contains: () => false, toggle: jest.fn() };
    context.document.createElement = (tag) => {
      const element = create(tag);
      if (tag === 'select') {
        const options: unknown[] = [];
        Object.assign(element, {
          options,
          classList,
          getAttribute: () => null,
          append: (...children: unknown[]) => options.push(...children),
        });
        selects.push(element);
      }
      return element;
    };
    fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        vision: { source: 'server' },
        generation: { source: 'maker' },
        profiles: [],
      }),
    });
    await api.renderVisionSettings();
    const source = selects[2];
    fetch.mockRejectedValueOnce(new Error('save failed'));
    source.value = 'local';
    const save = source.onchange();
    expect(source.disabled).toBe(true);
    expect(source.value).toBe('local');
    await save;
    expect(source.disabled).toBe(false);
    expect(source.value).toBe('maker');
  });

  it('keeps settings open when a requested project is missing', async () => {
    const { api, fetch } = harness('', '?project=missing&page=settings');
    const render = jest.fn();
    api.setup([], { render, refresh: jest.fn(), notify: jest.fn(), announce: jest.fn() });
    fetch.mockImplementation(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ projects: [], tasks: [], version: 'test' }),
    }));
    await api.pollState();
    expect(api.page()).toBe('settings');
    expect(render).toHaveBeenCalled();
    api.changeSelection('missing');
    await api.pollState();
    expect(api.page()).toBe('settings');
  });

  it.each([false, true])(
    'issue feedback submits only after confirmation=%s and prompts once',
    async (confirmed) => {
      const { api, fetch, context } = harness();
      api.changeSelection('alpha');
      api.setup([], { render: jest.fn(), notify: jest.fn() });
      const elements = new Map<string, any>();
      context.document.getElementById.mockImplementation(((id: string) => {
        if (!elements.has(id)) {
          const element: any = { open: false, textContent: '', returnValue: '' };
          element.showModal = jest.fn(() => {
            element.open = true;
          });
          element.addEventListener = (_event: string, callback: () => Promise<void>) => {
            element.close = async () => {
              element.open = false;
              await callback();
            };
          };
          elements.set(id, element);
        }
        return elements.get(id);
      }) as never);
      const task = {
        id: 'failed-preview',
        projectKey: 'alpha',
        action: 'preview.start',
        status: 'failed',
        reportOffer: { category: 'runtime', fingerprint: 'fingerprint-a' },
      };
      api.offerIssueReport({ ...task, projectKey: 'beta', id: 'other-project' });
      api.showPendingIssueReport();
      expect(elements.get('confirm').open).toBe(false);
      api.offerIssueReport(task);
      elements.get('confirm').open = true;
      api.showPendingIssueReport();
      expect(elements.get('confirm').showModal).not.toHaveBeenCalled();
      elements.get('confirm').open = false;
      api.showPendingIssueReport();
      expect(elements.get('confirm').showModal).toHaveBeenCalledTimes(1);
      expect(fetch).not.toHaveBeenCalled();
      expect(elements.get('confirm-message').textContent).toContain('脱敏');
      fetch.mockResolvedValueOnce({
        ok: true,
        status: 202,
        json: async () => ({ ...task, report: { status: 'running' } }),
      });
      elements.get('confirm').returnValue = confirmed ? 'accept' : 'cancel';
      await elements.get('confirm').close();
      expect(fetch).toHaveBeenCalledTimes(confirmed ? 1 : 0);
      if (confirmed) {
        expect(fetch.mock.calls[0][0]).toBe('/api/tasks/failed-preview/report');
        expect(JSON.parse(fetch.mock.calls[0][1].body!)).toEqual({ consent: true });
        expect(api.busy('alpha')).toBe(true);
      }
      api.offerIssueReport({ ...task, id: 'same-error-again' });
      api.showPendingIssueReport();
      expect(elements.get('confirm').showModal).toHaveBeenCalledTimes(1);
    }
  );

  it('records a preview preflight failure so it can use the normal feedback flow', async () => {
    const { api, fetch } = harness();
    const notify = jest.fn();
    api.setup([{ key: 'alpha', valid: true, name: 'Alpha', path: '/tmp/alpha' }], {
      render: jest.fn(),
      notify,
      announce: jest.fn(),
    });
    api.changeSelection('alpha');
    fetch.mockRejectedValueOnce(new Error('preview status timeout'));
    await api.runAction('preview.start');
    expect(fetch).toHaveBeenCalledWith(
      '/api/projects/alpha/preview?check_server_changes=1',
      expect.anything()
    );
  });
  it('clears the selected log without stopping the task and shows subsequent output', () => {
    const { api, fetch } = harness();
    api.setup([], { render: jest.fn(), notify: jest.fn(), announce: jest.fn() });
    const task = {
      id: 'build-1',
      projectKey: 'alpha',
      action: 'build',
      status: 'running',
      output: 'old\n',
    };
    api.rememberTask(task);
    api.clearConsoleLogs();
    expect(api.consoleLogText()).toBe('日志已清理');
    api.rememberTask({ ...task, output: 'old\nnew\n' });
    expect(api.consoleLogText()).toBe('new\n');
    api.changeSelection('beta');
    expect(api.consoleLogText()).toBe('暂无日志');
    api.changeSelection('alpha');
    api.logView().tab = 'runtime';
    api.logView().runtime = 'runtime old';
    api.clearConsoleLogs();
    expect(api.consoleLogText()).toBe('日志已清理');
    api.logView().runtime = 'runtime old\nnew';
    expect(api.consoleLogText()).toBe('\nnew');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('does not resurrect discarded task history from the local task cache', () => {
    const { api } = harness();
    api.setup([], { render: jest.fn(), notify: jest.fn(), announce: jest.fn() });
    for (let i = 0; i < 15; i++)
      api.rememberTask({
        id: String(i),
        projectKey: 'alpha',
        status: 'succeeded',
        action: 'build',
        startedAt: new Date(i * 1000).toISOString(),
      });
    expect(api.tasksFor('alpha')).toHaveLength(10);
    expect(api.tasksFor('alpha')[9].id).toBe('5');
  });
  const qrTask = (url = 'https://tapcode-sce.spark.xd.com/qrcode/game.png') => ({
    id: 'qr-result',
    projectKey: 'alpha',
    projectName: 'Game',
    action: 'qrcode',
    status: 'succeeded',
    result: {
      ok: true,
      result: { content: [{ type: 'text', text: `![测试二维码](${url} "扫描此二维码测试游戏")` }] },
    },
  });

  it('extracts the actual remote Markdown QR image without rendering arbitrary Markdown images', () => {
    const { api } = harness();
    expect(api.qrcodeImageSource(qrTask())).toBe(
      'https://tapcode-sce.spark.xd.com/qrcode/game.png'
    );
    for (const url of [
      'http://127.0.0.1/qrcode/a.png',
      'https://evil.example/qrcode/a.png',
      'https://tapcode-sce.spark.xd.com.evil.example/qrcode/a.png',
      'https://user:pass@tapcode-sce.spark.xd.com/qrcode/a.png',
      'https://tapcode-sce.spark.xd.com/qrcode/a.svg',
    ])
      expect(api.qrcodeImageSource(qrTask(url))).toBeNull();
    expect(api.qrcodeImageSource({ ...qrTask(), status: 'failed' })).toBeNull();
  });

  it('opens a large QR dialog and retries only the image after a loading error', () => {
    const { api, context, fetch } = harness();
    const elements = new Map<string, any>();
    context.document.getElementById.mockImplementation(((id: string) => {
      if (!elements.has(id))
        elements.set(id, {
          hidden: false,
          open: false,
          textContent: '',
          src: '',
          removeAttribute: jest.fn(),
          showModal: jest.fn(),
          close: jest.fn(),
        });
      return elements.get(id);
    }) as never);
    api.showQrcode(qrTask());
    const image = elements.get('qrcode-result-image');
    expect(image.src).toContain('/qrcode/game.png');
    expect(elements.get('qrcode-result').showModal).toHaveBeenCalledTimes(1);
    image.onerror();
    expect(elements.get('qrcode-result-reload').hidden).toBe(false);
    elements.get('qrcode-result-reload').onclick();
    expect(image.src).toContain('/qrcode/game.png');
    image.onload();
    expect(elements.get('qrcode-result-status').hidden).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('opens a completed QR only once, without interrupting another project or dialog', () => {
    const { api, context } = harness();
    const modal = { open: false, hidden: false, showModal: jest.fn() };
    context.document.getElementById.mockImplementation(() => modal as never);
    api.setup([], { render: jest.fn(), notify: jest.fn(), announce: jest.fn() });
    api.handleQrcodeCompletion({ ...qrTask(), projectKey: 'beta' });
    expect(modal.showModal).not.toHaveBeenCalled();
    api.handleQrcodeCompletion(qrTask());
    api.handleQrcodeCompletion(qrTask());
    expect(modal.showModal).toHaveBeenCalledTimes(1);
    modal.open = true;
    api.handleQrcodeCompletion({ ...qrTask(), id: 'next' });
    expect(modal.showModal).toHaveBeenCalledTimes(1);
  });

  it('continues known developer prompts through confirmation but never retries unknown failures', () => {
    const { api, fetch } = harness();
    const runAction = jest.fn();
    api.setup([], { render: jest.fn(), notify: jest.fn(), announce: jest.fn(), runAction });
    api.handleQrcodeCompletion({ ...qrTask(), status: 'unknown' });
    expect(runAction).not.toHaveBeenCalled();
    const task = {
      ...qrTask(),
      id: 'needs-choice',
      status: 'unknown',
      interaction: {
        kind: 'select_developer',
        options: [{ value: 1, label: 'Studio' }],
      },
    };
    api.handleQrcodeCompletion(task);
    api.handleQrcodeCompletion(task);
    expect(runAction).toHaveBeenCalledTimes(1);
    expect(runAction).toHaveBeenCalledWith('qrcode', { sourceTaskId: 'needs-choice' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('shows a failed preview entry message once and only for the selected project', () => {
    const { api } = harness();
    const notify = jest.fn();
    api.setup([], { render: jest.fn(), notify });
    const task = {
      id: 'entry-failed',
      projectKey: 'alpha',
      action: 'preview.start',
      status: 'failed',
      error: '找不到本地预览入口 scripts/main.lua',
    };
    api.rememberTask(task);
    api.rememberTask(task);
    api.rememberTask({ ...task, id: 'other-project', projectKey: 'beta' });
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(task.error);
  });

  it('places the console shutdown control in the top bar after the connection status', () => {
    const html = getConsoleHtml();
    const bar = html.split('<div class="navigation">')[1]?.split('<div id="feedback"')[0];
    expect(bar).toMatch(/id="connection"[\s\S]*id="console-shutdown"[^>]*disabled>/);
    expect(bar).not.toMatch(/id="console-shutdown"[^>]*\bhidden\b/);
    expect(html.match(/id="console-shutdown"/g)).toHaveLength(1);
  });

  it.each([false, true])('only shuts down after confirmation=%s', async (confirmed) => {
    const { api, fetch } = harness();
    const confirm = jest.fn().mockResolvedValue(confirmed);
    const render = jest.fn();
    api.setup([], { render, confirm, notify: jest.fn() });
    api.setPage('settings');
    await api.shutdownConsole();
    expect(confirm).toHaveBeenCalledWith('console.shutdown');
    expect(fetch).toHaveBeenCalledTimes(confirmed ? 1 : 0);
    if (confirmed) {
      expect(fetch.mock.calls[0][0]).toBe('/api/shutdown');
      expect(fetch.mock.calls[0][1].method).toBe('POST');
    } else expect(render).not.toHaveBeenCalled();
    expect(api.offline()).toBe(confirmed);
  });

  it.each(['ui-dirty', 'ui-busy', 'canvas-dirty', 'canvas-import'])(
    'protects open editors while shutting down from another page: %s',
    async (blocker) => {
      const { api, fetch } = harness();
      const notify = jest.fn();
      const confirm = jest.fn().mockResolvedValue(true);
      api.setup([], { render: jest.fn(), confirm, notify });
      api.setPage('settings');
      api.setUiEditorFrame({
        contentWindow: {
          UrhoxProject: {
            isDirty: () => blocker === 'ui-dirty',
            isBusy: () => blocker === 'ui-busy',
          },
        },
      });
      api.canvasFrames.set('alpha', {
        contentWindow: {
          makerCanvasUnsaved: blocker === 'canvas-dirty',
          makerCanvasPendingImport: blocker === 'canvas-import',
        },
      });
      await api.shutdownConsole();
      expect(notify).toHaveBeenCalledWith(expect.stringContaining('请先保存'), 'warning');
      expect(confirm).not.toHaveBeenCalled();
      expect(fetch).not.toHaveBeenCalled();
      expect(api.offline()).toBe(false);
    }
  );

  it('keeps the console available if shutdown is rejected by active tasks', async () => {
    const { api, fetch } = harness();
    const notify = jest.fn();
    api.setup([], {
      render: jest.fn(),
      confirm: jest.fn().mockResolvedValue(true),
      notify,
    });
    fetch.mockResolvedValueOnce({
      ok: false,
      status: 409,
      json: async () => ({ error: 'Wait for active tasks before stopping the console.' }),
    });
    await api.shutdownConsole();
    expect(api.offline()).toBe(false);
    expect(notify).toHaveBeenCalled();
    await api.api('/api/state');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('reclaims failed plugin placeholders without destroying loaded or starting workspaces', () => {
    const { api } = harness();
    const remove = jest.fn();
    for (let i = 0; i < 8; i++)
      api.pluginSessions.set(String(i), { loading: false, iframe: null, element: { remove } });
    api.pluginSessions.set('editing', { loading: false, iframe: {}, element: { remove } });
    api.pluginSessions.set('starting', { loading: true, iframe: null, element: { remove } });
    api.pruneFailedPluginSessions();
    expect([...api.pluginSessions.keys()]).toEqual(['editing', 'starting']);
    expect(remove).toHaveBeenCalledTimes(8);
  });
  it('provides a persistent plugin host, not an external FrameCrate launcher', () => {
    expect(getConsoleHtml()).toContain('id="plugin-views"');
    expect(getConsoleHtml()).toContain('id="plugin-tabs"');
    expect(script()).not.toContain("window.open('about:blank'");
    expect(script()).not.toContain('/framecrate/open');
    expect(script()).toContain('pluginStatus(session,session.projectName,true)');
    expect(script()).toContain('if (offline || disposed || session.loading) return;');
  });

  it('places a muted game fortune trigger beside the footer version label', () => {
    const html = getConsoleHtml();
    const styles = html.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? '';
    const footer = html.match(/<footer>[\s\S]*?<\/footer>/)?.[0] ?? '';
    expect(footer.indexOf('id="version"')).toBeGreaterThan(-1);
    expect(footer.indexOf('id="version"')).toBeLessThan(footer.indexOf('id="fortune-toggle"'));
    expect(footer.indexOf('id="fortune-toggle"')).toBeLessThan(footer.indexOf('id="footer-path"'));
    expect(footer).toContain('id="fortune-corner" aria-label="开发者日签" hidden');
    expect(footer).toContain('>独立游戏开发日签<');
    expect(styles).toContain('button#fortune-toggle{border:0;background:none;color:var(--muted);');
    expect(html).toContain('id="fortune-panel"');
    expect(html).toMatch(/<iframe id="fortune-frame"[^>]* credentialless[ >]/);
    expect(html).toContain('loading="eager"');
    expect(html).not.toContain('gDEV 日签');
    expect(html).not.toContain('id="fortune-close"');
    expect(script()).toContain("theme=dungeon&mode=' + fortuneMode()");
    expect(script()).toContain('/gdev-fortune/?embed=1&theme=dungeon&mode=');
    expect(script()).toContain('https://liangdong-ttm.github.io/gdev-fortune/');
    expect(script()).not.toContain('gdev-fortune:size');
    expect(html).not.toContain('id="fortune-retry"');
    expect(html).not.toContain('id="fortune-status"');
    expect(styles).not.toContain('#fortune-retry');
    expect(styles).not.toContain('#fortune-status');
    expect(script()).toContain('function fortuneIsOpen()');
    expect(script()).toContain('if (!fortuneReady) return;');
    expect(script()).not.toContain('finishFortuneLoad');
    expect(script()).not.toContain('fortuneLoadTimer');
    expect(script()).not.toContain('fortune-retry');
    expect(script()).not.toContain('fortune-status');
    expect(script()).toContain("fortuneFrame.addEventListener('load'");
    expect(script()).toContain("fortunePanel.classList.add('fortune-preload')");
    expect(script()).toContain('if (!fortuneReady) return;');
    expect(script()).toContain('function beginFortuneLoad(reload)');
    expect(script()).not.toContain('setTimeout(revealFortune,3000)');
    expect(script()).not.toContain('fortunePreloadTimer = setTimeout');
    expect(script()).toContain("transformOrigin = 'left bottom'");
    expect(script()).toContain('scheduleCloseFortune');
    expect(script()).toContain(
      'if (panel.parentElement !== document.body) document.body.append(panel);'
    );
  });

  it('accepts only unique supported plugin descriptors and safe project-bound URLs', () => {
    const { api } = harness();
    const plugin = {
      id: 'framecrate',
      title: 'FrameCrate',
      order: 100,
      protocolVersion: 1,
      requiresProject: true,
    };
    expect(
      api.pluginDescriptors([
        plugin,
        plugin,
        { ...plugin, id: '../bad' },
        { ...plugin, id: 'other', protocolVersion: 2 },
      ])
    ).toEqual([plugin]);
    const ready = { projectPath: '/tmp/game', url: 'http://127.0.0.1:8123/#studio_token=secret' };
    expect(api.pluginUrl(ready, '/tmp/game')).toBe(ready.url);
    for (const url of [
      'https://example.com/',
      'http://127.0.0.1.evil:123/',
      'http://u:p@127.0.0.1:123/',
      'http://127.0.0.1:123/api/state',
      'http://127.0.0.1:123/?token=secret',
    ]) {
      expect(() => api.pluginUrl({ ...ready, url }, '/tmp/game')).toThrow();
    }
    expect(() => api.pluginUrl(ready, '/tmp/other')).toThrow();
  });

  it('accepts host messages only from the exact embedded window and origin', () => {
    const { api } = harness();
    const source = {};
    const session = { origin: 'http://127.0.0.1:8123', iframe: { contentWindow: source } };
    const event = {
      source,
      origin: session.origin,
      data: { type: 'maker-console:plugin-ready', protocolVersion: 1 },
    };
    expect(api.pluginMessageMatches(event, session)).toBe(true);
    expect(api.pluginMessageMatches({ ...event, source: {} }, session)).toBe(false);
    expect(api.pluginMessageMatches({ ...event, origin: 'http://127.0.0.1:8124' }, session)).toBe(
      false
    );
    expect(
      api.pluginMessageMatches({ ...event, data: { ...event.data, protocolVersion: 2 } }, session)
    ).toBe(false);
  });

  it('sends the current console theme to connected plugin frames', () => {
    const { api, context } = harness();
    const postMessage = jest.fn();
    const session = {
      origin: 'http://127.0.0.1:8123',
      iframe: { contentWindow: { postMessage } },
    };
    api.sendPluginTheme(session, 'maker-console:connect');
    expect(postMessage).toHaveBeenLastCalledWith(
      { type: 'maker-console:connect', protocolVersion: 1, theme: 'dark' },
      session.origin
    );
    context.document.documentElement.dataset.theme = 'light';
    api.sendPluginTheme(session);
    expect(postMessage).toHaveBeenLastCalledWith(
      { type: 'maker-console:theme', protocolVersion: 1, theme: 'light' },
      session.origin
    );
  });

  it('shows activity without inventing a total build percentage', () => {
    const { api } = harness();
    expect(api.buildPresentation(null, true, false)).toMatchObject({
      label: '正在发起构建',
      active: true,
    });
    expect(
      api.buildPresentation(
        {
          status: 'running',
          progress: { phase: 'auth', progress: 10, total: 100 },
        },
        false,
        false
      )
    ).toMatchObject({ label: '构建中', active: true, stage: '验证项目访问权限', percent: 10 });
    expect(
      api.buildPresentation(
        { status: 'running', progress: { phase: 'push', progress: 150, total: 100 } },
        false,
        false
      )
    ).toMatchObject({ stage: '推送项目', percent: 100 });
    expect(
      api.buildPresentation(
        { status: 'running', progress: { phase: 'build', progress: 10, total: 0 } },
        false,
        false
      ).percent
    ).toBeUndefined();
    expect(
      api.buildPresentation(
        { status: 'running', progress: { phase: 'build', progress: null, total: 100 } },
        false,
        false
      ).percent
    ).toBeUndefined();
    expect(api.buildPresentation({ status: 'succeeded' }, false, false)).toMatchObject({
      label: '构建成功',
      active: false,
      tone: 'good',
    });
    expect(api.buildPresentation({ status: 'running' }, false, true)).toMatchObject({
      label: '连接已断开',
      active: false,
    });
    expect(getConsoleHtml()).toContain('prefers-reduced-motion');
  });

  it('distinguishes account restrictions from project access errors and unknown results', () => {
    const { api } = harness();
    expect(api.buildFailureMessage({ error: 'HTTP 406 BLACKLISTED Account restricted' })).toContain(
      '账号受到限制'
    );
    expect(
      api.buildFailureMessage({
        result: { result: { submitResult: { failure: { classification: 'auth' } } } },
      })
    ).toContain('项目访问权限');
    expect(
      api.buildFailureDetails({
        error: '✗ Maker project submit failed',
        result: {
          result: {
            mode: 'submit_failed_before_build',
            submitResult: {
              status: 'failed',
              failure: {
                classification: 'remote_rejected',
                command: 'git push',
                stderr: 'remote: protected branch',
                nextAction: 'fix the remote rejection then retry',
              },
            },
          },
        },
      })
    ).toContain('remote: protected branch');
    expect(api.buildPresentation({ status: 'unknown' }, false, false)).toMatchObject({
      label: '结果待核对',
      active: false,
    });
  });

  it('presents independent Lua LSP install status on the project page', () => {
    const { api } = harness();
    expect(
      api.luaLspPresentation({ ready: true, version: '0.22.2', nextAction: 'ready' })
    ).toMatchObject({
      label: '已安装',
      detail: '0.22.2',
      tone: 'good',
    });
    expect(api.luaLspPresentation({ ready: false, status: 'missing' })).toMatchObject({
      label: '未安装',
      tone: 'pending',
    });
    expect(script()).toContain("luaMetric.append(node('div','Lua LSP','muted')");
    expect(script()).toContain("button(checking ? '检查中' : 'Lua 检查'");
    expect(script()).toContain('构建前检查 Lua');
    expect(api.luaCheckBlocksBuild({ status: 'failed', result: { errorCount: 1 } })).toBe(true);
    expect(api.luaCheckBlocksBuild({ status: 'failed', result: { ready: false } })).toBe(false);
    expect(api.luaCheckBlocksBuild({ status: 'succeeded' })).toBe(false);
  });

  it('announces completion when the state poll sees the finished task first', async () => {
    const { api, fetch } = harness();
    const announce = jest.fn();
    const projects = [{ key: 'alpha', name: 'A', valid: true }];
    api.setup(projects, {
      render: jest.fn(),
      refresh: jest.fn(),
      confirm: jest.fn(),
      notify: jest.fn(),
      announce,
      loadProject: jest.fn(),
    });
    const task = {
      id: 'build-1',
      projectKey: 'alpha',
      projectName: 'A',
      action: 'build',
      status: 'running',
      startedAt: '2026-09-15T00:00:00Z',
    };
    fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ projects, tasks: [task] }),
    });
    await api.pollState();
    expect(announce).not.toHaveBeenCalled();
    fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ projects, tasks: [{ ...task, status: 'succeeded' }] }),
    });
    await api.pollState();
    expect(announce).toHaveBeenCalledWith('构建 · A · 已完成');
    fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ projects, tasks: [{ ...task, status: 'succeeded' }] }),
    });
    await api.pollState();
    expect(announce).toHaveBeenCalledTimes(1);
  });
  it('embeds syntactically valid script and styles without remote dependencies', () => {
    const html = getConsoleHtml();
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('lang="zh-CN"');
    expect(html).toContain('<style>');
    expect(script().length).toBeGreaterThan(1000);
    expect(() => new Script(script())).not.toThrow();
    expect(html).not.toMatch(/<(?:script|link)[^>]+(?:src|href)=/i);
    expect(script()).not.toMatch(/\.innerHTML|insertAdjacentHTML|document\.write|eval\(/);
    expect(html).toContain('Lucide Contributors 2026');
    expect(html).toContain('The MIT License (MIT)');
  });

  it.each([
    '<SCRIPT>alert(1)</SCRIPT>',
    '<script>alert(1)</script>',
    '<!-- comment --!><img src=x onerror=alert(1)>',
    '<a href="javascript:alert(1)">link</a>',
  ])('renders untrusted Markdown HTML as text: %s', (content) => {
    const { api } = harness();
    const fragment = api.markdownNodes(marked.lexer(content));
    const elements: any[] = [];
    const collect = (node: any) => {
      if (node.tagName) elements.push(node);
      for (const args of node.append?.mock.calls || []) args.forEach(collect);
    };
    collect(fragment);
    expect(elements.length).toBeGreaterThan(0);
    expect(elements.every((node) => ['span', 'p'].includes(node.tagName))).toBe(true);
    expect(elements.some((node) => String(node.textContent || '').includes('<'))).toBe(true);
    expect(elements.every((node) => node.innerHTML === undefined)).toBe(true);
  });

  it('does not store credentials from legacy fragment URLs', () => {
    const { api, storage, replaceState, fetch } = harness('#token=secret');
    expect(storage.size).toBe(0);
    expect(replaceState).not.toHaveBeenCalled();
    expect(api.current()).toBe('alpha');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('opens a bare URL even when session storage is unavailable', async () => {
    const { api, replaceState, fetch } = harness('', '', false);
    await api.api('/api/state');
    expect(replaceState).not.toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledWith(
      '/api/state',
      expect.objectContaining({
        headers: { 'Content-Type': 'application/json' },
      })
    );
  });

  it('changes the selected project URL without a token', () => {
    const { api, replaceState } = harness();
    api.setup([{ key: 'beta', projectid: 'actual-project-id' }], { render: jest.fn() });
    api.changeSelection('beta');
    api.setProjectQuery();
    expect(replaceState).toHaveBeenLastCalledWith(null, '', '/?projectid=actual-project-id');
  });

  it('resolves actual project IDs and keeps duplicate checkout selection unambiguous', () => {
    const { api, replaceState } = harness();
    api.setup(
      [
        { key: 'alpha', projectid: 'shared-id' },
        { key: 'beta', projectid: 'shared-id' },
        { key: 'gamma', projectid: 'unique-id' },
      ],
      { render: jest.fn() }
    );
    expect(api.projectKeyFromQuery(new URLSearchParams('projectid=unique-id'))).toBe('gamma');
    expect(api.projectKeyFromQuery(new URLSearchParams('projectid=shared-id'))).toBe('');
    expect(api.projectKeyFromQuery(new URLSearchParams('projectid=shared-id&checkout=beta'))).toBe(
      'beta'
    );
    expect(api.projectKeyFromQuery(new URLSearchParams('projectid=unique-id&checkout=beta'))).toBe(
      ''
    );
    expect(api.projectKeyFromQuery(new URLSearchParams('project=alpha'))).toBe('alpha');
    api.changeSelection('beta');
    api.setProjectQuery();
    expect(replaceState).toHaveBeenLastCalledWith(null, '', '/?projectid=shared-id&checkout=beta');
  });

  it('never chooses the first project when the URL has no project', () => {
    expect(harness('#token=secret', '').api.current()).toBe('');
  });

  it('sends token-free API requests only to local API paths', async () => {
    const { api, fetch } = harness();
    await api.api('/api/tasks', { method: 'POST', body: { projectKey: 'alpha', action: 'build' } });
    expect(fetch).toHaveBeenCalledWith(
      '/api/tasks',
      expect.objectContaining({
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectKey: 'alpha', action: 'build' }),
        redirect: 'error',
      })
    );
    await expect(api.api('https://foreign.example/api')).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('requests state without credentials', async () => {
    const { api, fetch } = harness('');
    await expect(api.api('/api/state')).resolves.toEqual({ ok: true });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('keeps local failures isolated and never retries mutations', async () => {
    const { api, fetch } = harness();
    fetch.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(
      api.api('/api/tasks', {
        method: 'POST',
        body: { projectKey: 'alpha', action: 'build' },
      })
    ).rejects.toThrow('结果尚未确认');
    expect(api.offline()).toBe(false);
    await api.api('/api/state');
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(1);
  });

  it('allows another read after an interrupted response body', async () => {
    const { api, fetch } = harness();
    fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => {
        throw new TypeError('terminated');
      },
    } as never);
    await expect(api.api('/api/state')).rejects.toThrow('请求失败');
    expect(api.offline()).toBe(false);
    await api.api('/api/state');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('does not disable other features after a service-unavailable response from one operation', async () => {
    const { api, fetch } = harness();
    fetch.mockResolvedValueOnce({
      ok: false,
      status: 503,
      json: async () => ({ error: '弹窗不可用' }),
    } as never);
    await expect(
      api.api('/api/projects/select-folder', { method: 'POST', body: {} })
    ).rejects.toThrow('弹窗不可用');
    expect(api.offline()).toBe(false);
    await api.api('/api/state');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('does not restore connected UI from a late state response after page teardown', async () => {
    const { api, fetch } = harness();
    let resolve!: (value: unknown) => void;
    fetch.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        })
    );
    const pending = api.pollState();
    api.dispose();
    resolve({ ok: true, status: 200, json: async () => ({ projects: [], tasks: [] }) });
    await pending;
    expect(api.loadedState()).toBe(false);
  });

  it('reports explicit activity with throttling', async () => {
    const { api, fetch } = harness();
    await api.sendActivity();
    await api.sendActivity();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0]).toBe('/api/activity');
    expect(fetch.mock.calls[0][1].method).toBe('POST');
  });

  it('keeps an open console leased until page teardown, including while hidden', async () => {
    const { api, fetch, intervals, setInterval, clearInterval, context } = harness();
    api.startActivityLease();
    expect(setInterval).toHaveBeenCalledWith(expect.any(Function), 60000);
    expect(intervals.size).toBe(1);

    context.document.hidden = true;
    intervals.values().next().value!();
    await Promise.resolve();
    expect(fetch).toHaveBeenCalledWith(
      '/api/activity',
      expect.objectContaining({ method: 'POST' })
    );

    api.dispose();
    expect(clearInterval).toHaveBeenCalled();
    expect(intervals.size).toBe(0);
  });

  it('page teardown aborts outstanding reads and prevents further polling', async () => {
    const { api, fetch } = harness();
    let signal!: AbortSignal;
    fetch.mockImplementationOnce(
      (_path, options: any) =>
        new Promise((_, reject) => {
          signal = options.signal;
          signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
        })
    );
    const pending = api.api('/api/state').catch(() => {});
    api.dispose();
    await pending;
    expect(signal.aborted).toBe(true);
    await api.poll();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('loads a selected project once, then keeps the heartbeat free of git', () => {
    const source = script();
    expect(source).toContain("page === 'overview' && !detail && currentProject()?.valid");
    expect(source).not.toContain('if (currentProject()?.valid) await loadProject()');
  });

  it('refreshes preview when the heartbeat first sees a running task finish', async () => {
    const { api, fetch } = harness();
    const refresh = jest.fn(async () => undefined);
    const notify = jest.fn();
    api.changeSelection('alpha');
    api.setup([{ key: 'alpha', valid: true, name: 'Alpha' }], {
      render: jest.fn(),
      refresh,
      notify,
      announce: jest.fn(),
    });
    let polls = 0;
    fetch.mockImplementation(async (path: string) => ({
      ok: true,
      status: 200,
      json: async () => {
        if (path === '/api/state') {
          polls++;
          return {
            projects: [{ key: 'alpha', valid: true, name: 'Alpha' }],
            tasks: [
              {
                id: 'task-1',
                projectKey: 'alpha',
                projectName: 'Alpha',
                action: 'preview.start',
                status: polls === 1 ? 'running' : 'succeeded',
              },
            ],
            version: 'dev',
            distribution: 'standalone',
            platform: 'win32',
          };
        }
        if (String(path).includes('/preview'))
          return { process_alive: true, install_state: 'ready' };
        return {
          project: { key: 'alpha', valid: true, name: 'Alpha' },
          config: {},
          git: { branch: 'main', head: 'abc', changeCount: 0 },
          health: { status: 'ready' },
        };
      },
    }));
    await api.pollState();
    const afterFirst = refresh.mock.calls.length;
    await api.pollState();
    expect(refresh.mock.calls.length).toBeGreaterThan(afterFirst);
    api.dispose();
  });

  it('retries settled task handling after switching back to its project', async () => {
    const { api, fetch } = harness();
    const projects = [
      { key: 'alpha', valid: true, name: 'Alpha' },
      { key: 'beta', valid: true, name: 'Beta' },
    ];
    let release!: () => void;
    const refresh = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        })
    );
    api.setup(projects, {
      render: jest.fn(),
      refresh,
      notify: jest.fn(),
      announce: jest.fn(),
    });
    api.setPage('projects');
    let polls = 0;
    fetch.mockImplementation(async (path: string) => ({
      ok: true,
      status: 200,
      json: async () =>
        path === '/api/state'
          ? {
              projects,
              tasks: [
                {
                  id: 'qrcode-1',
                  projectKey: 'alpha',
                  projectName: 'Alpha',
                  action: 'qrcode',
                  status: polls++ === 0 ? 'running' : 'succeeded',
                },
              ],
            }
          : {},
    }));
    await api.pollState();
    // Initial project selection navigates to overview; isolate task retry from its refresh.
    api.setPage('projects');
    const completion = api.pollState();
    await new Promise((resolve) => setImmediate(resolve));
    expect(refresh).toHaveBeenCalledTimes(1);
    api.chooseProject('beta');
    release();
    await completion;
    api.chooseProject('alpha');
    await new Promise((resolve) => setImmediate(resolve));
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('caps browser task retention during a long session', () => {
    const { api } = harness();
    api.rememberTask({ id: 'running', projectKey: 'alpha', status: 'running' });
    for (let i = 0; i < 150; i++)
      api.rememberTask({ id: String(i), projectKey: 'beta', status: 'succeeded' });
    expect(api.acceptedCount()).toBe(11);
  });

  it('handles preview liveness strictly without starting unknown processes', () => {
    const { api } = harness();
    expect(api.previewActions({ process_alive: true })).toEqual([
      'preview.refresh',
      'preview.stop',
    ]);
    expect(api.previewActions({ process_alive: false, install_state: 'missing' })).toEqual([
      'preview.install',
    ]);
    expect(api.previewActions({ process_alive: false, install_state: 'ready' })).toEqual([
      'preview.start',
    ]);
    expect(
      api.previewActions({
        process_alive: false,
        install_state: 'ready',
        runtime_update_version: '1.40.1',
      })
    ).toEqual(['preview.start', 'preview.update']);
    expect(api.previewActions({ process_alive: null, install_state: 'ready' })).toEqual([]);
    expect(api.previewActions({ install_state: 'ready' })).toEqual([]);
    expect(api.previewActions({ process_alive: false, supported: false })).toEqual([]);
  });

  it('keeps a running preview active while surfacing Runtime log errors', () => {
    const { api } = harness();
    expect(
      api.previewPresentation({
        state: 'running',
        process_alive: true,
        errors: ['ERROR: Could not find resource Cube/Day/DaySpecularHDR_QualityLow.dds', ''],
      })
    ).toEqual({
      label: '运行中 · 有日志错误',
      stateLabel: '运行中',
      tone: 'good',
      error: '',
      errors: ['ERROR: Could not find resource Cube/Day/DaySpecularHDR_QualityLow.dds'],
      errorCount: 1,
    });
  });

  it('localizes preview states and keeps session ids in diagnostic details', () => {
    const { api } = harness();
    expect(api.previewStateLabel('starting')).toBe('启动中');
    expect(api.previewStateLabel('running')).toBe('运行中');
    expect(api.previewStateLabel('reloading')).toBe('刷新中');
    expect(api.previewStateLabel('stopped')).toBe('已停止');
    expect(api.previewStateLabel('failed')).toBe('启动失败');
    expect(script()).not.toContain("['会话 ID',preview?.session_id]");
    expect(script()).toContain("node('summary','诊断信息')");
  });

  it('does not auto-expand or repeat structured Lua check failures in task history', () => {
    const { api } = harness();
    const task = {
      action: 'lua-lsp.check',
      status: 'failed',
      error: '发现 3 个 Lua 问题',
      output: '发现 3 个 Lua 问题\nscripts/main.lua:1: undefined-global sdk',
      result: {
        summary: '发现 3 个 Lua 问题',
        error: '发现 3 个 Lua 问题',
        issues: ['scripts/main.lua:1: undefined-global sdk'],
      },
    };
    expect(api.taskStartsOpen(task, false)).toBe(false);
    expect(api.taskStartsOpen({ ...task, action: 'build' }, false)).toBe(true);
    expect(api.taskOutputText(task)).toBe('');
    expect(script()).not.toContain("taskBlock(latest, latest.status === 'failed')");
    expect(api.taskOutputText({ ...task, action: 'build', result: undefined })).toContain(
      'scripts/main.lua:1'
    );
  });

  it('uses the structured Lua summary without repeating issue lines in the check panel', () => {
    const { api } = harness();
    expect(
      api.luaCheckSummary(
        {
          status: 'failed',
          error: 'Lua 检查未通过：1 个错误\nERROR | scripts/main.lua:1: undefined-global sdk',
          result: {
            summary: 'Lua 检查未通过：1 个错误',
            error: 'Lua 检查未通过：1 个错误\nERROR | scripts/main.lua:1: undefined-global sdk',
            issues: ['ERROR | scripts/main.lua:1: undefined-global sdk'],
          },
        },
        false
      )
    ).toBe('Lua 检查未通过：1 个错误');
  });

  it('separates primary preview/build/QR actions from Lua checks and build status', () => {
    const source = script();
    expect(source).toContain('split.append(local,toggle)');
    expect(getConsoleHtml()).toContain('id="preview-mode-menu"');
    expect(source).toContain("primary.append(split,build,button('测试二维码'");
    expect(source).toContain('return [primary]');
    expect(source).toContain('checkActions.append(luaCheckOption())');
    expect(source).not.toContain("className:'primary build-button'");
    expect(source).toContain('Lua 检查未通过，已停止构建，请查看下方 Lua 检查日志。');
    expect(source).toContain('Lua 检查不可用，已继续构建，请查看下方 Lua 检查日志。');
    expect(source).not.toContain('notify(text(nestedResult(check)?.error || check?.error');
    expect(source).not.toContain('notify(text(check.error');
    expect(getConsoleHtml()).toContain('<option value="puzzle">益智</option>');
    expect(getConsoleHtml()).toContain('<option value="casual">休闲</option>');
  });

  it('colors shared console log lines by severity without changing their text', () => {
    const { api } = harness();
    expect(api.logLineClass('ERROR | main.lua:1 | bad field')).toBe('log-line log-error');
    expect(api.logLineClass('warning: retrying request')).toBe('log-line log-warning');
    expect(api.logLineClass('普通构建日志')).toBe('log-line');
    expect(api.logLineClass('finished with no errors')).toBe('log-line');
  });

  it('keeps successful QR output collapsed without hiding actionable failures', () => {
    const { api } = harness();
    expect(api.taskStartsOpen({ action: 'qrcode', status: 'succeeded' })).toBe(false);
    expect(api.taskStartsOpen({ action: 'qrcode', status: 'failed' })).toBe(true);
    expect(api.taskStartsOpen({ action: 'build', status: 'running' })).toBe(true);
    expect(api.taskStartsOpen({ action: 'build', status: 'unknown' })).toBe(true);
    expect(api.taskStartsOpen({ action: 'qrcode', status: 'failed' }, false, false)).toBe(false);
    expect(api.taskStartsOpen({ action: 'build', status: 'unknown' }, false, false)).toBe(false);
    expect(api.taskStartsOpen({ action: 'build', status: 'running' }, false, false)).toBe(true);
    expect(api.taskStartsOpen({ action: 'build', status: 'failed' }, true, false)).toBe(true);
    expect(script()).toContain("shortcuts.append(button('查看二维码'");
    expect(script()).toContain("shortcuts.append(button('选择开发者并继续'");
  });

  it('collapses window settings and scopes disclosure state to the current checkout', () => {
    const source = script();
    expect(source).toContain("disclosure.dataset.key = 'preview-window-' + key");
    expect(source).toContain("node('summary',undefined,'preview-window-summary')");
    expect(source).toContain('disclosure.append(summary,form)');
    expect(source).toContain("const columns = node('div',undefined,'columns build-columns')");
  });

  it.each([null, { confirmedOrientation: 'portrait' }])(
    'only dispatches a QR task after confirmation: %j',
    async (choice) => {
      const { api, fetch } = harness();
      const confirmQrcode = jest.fn(async () => choice);
      api.setup([{ key: 'alpha', name: 'A', valid: true }], {
        render: jest.fn(),
        confirmQrcode,
        notify: jest.fn(),
        announce: jest.fn(),
      });
      fetch.mockImplementation(async (url) => ({
        ok: true,
        status: 200,
        json: async () =>
          url === '/api/tasks'
            ? { id: 'qr', projectKey: 'alpha', action: 'qrcode', status: 'succeeded' }
            : { health: { canGenerateTestQrcode: true }, config: {} },
      }));
      await api.runAction('qrcode');
      expect(confirmQrcode).toHaveBeenCalledTimes(1);
      const mutations = fetch.mock.calls.filter(([, options]) => options.method === 'POST');
      expect(mutations).toHaveLength(choice ? 1 : 0);
      if (choice)
        expect(JSON.parse(mutations[0][1].body!)).toEqual({
          projectKey: 'alpha',
          action: 'qrcode',
          confirmedOrientation: 'portrait',
        });
      expect(fetch.mock.calls.some(([url]) => url.includes('/preview'))).toBe(false);
    }
  );

  it('allows missing publishing fields to be completed in QR confirmation', async () => {
    const { api, fetch } = harness();
    const notify = jest.fn(),
      confirmQrcode = jest.fn(async () => null);
    api.setup([{ key: 'alpha', name: 'A', valid: true }], {
      render: jest.fn(),
      confirmQrcode,
      notify,
      announce: jest.fn(),
    });
    fetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ health: { canGenerateTestQrcode: false } }),
    });
    await api.runAction('qrcode');
    expect(confirmQrcode).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls.every(([, options]) => options.method === 'GET')).toBe(true);
    expect(notify).not.toHaveBeenCalled();
  });

  it.each(['needs_initialization', 'blocked'])(
    'explains QR prerequisites before collecting choices or starting work: %s',
    async (status) => {
      const { api, fetch, context } = harness();
      const confirmQrcode = jest.fn();
      const modal = { open: false, showModal: jest.fn(), textContent: '' };
      context.document.getElementById.mockImplementation(() => modal as never);
      api.setup([{ key: 'alpha', name: 'A', valid: true }], {
        render: jest.fn(),
        confirmQrcode,
        notify: jest.fn(),
        announce: jest.fn(),
      });
      fetch.mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          config: {
            qrcodeNeedsInitialization: status === 'needs_initialization',
            qrcodePreparation: { status, message: '请先处理配置' },
          },
        }),
      });
      await api.runAction('qrcode');
      expect(modal.showModal).toHaveBeenCalledTimes(1);
      expect(confirmQrcode).not.toHaveBeenCalled();
      expect(fetch.mock.calls.every(([, options]) => options.method === 'GET')).toBe(true);
    }
  );

  it.each([
    'cancel-select',
    'cancel-confirm',
    'switch-select',
    'switch-confirm',
    'confirm',
    'direct',
  ])('developer continuation stays bound to its source task: %s', async (mode) => {
    const { api, fetch } = harness();
    const selectDialog = jest.fn(async () => {
      if (mode === 'switch-select') api.changeSelection('beta');
      return mode === 'cancel-select' ? null : 123;
    });
    const confirmQrcode = jest.fn(async () => {
      if (mode === 'switch-confirm') api.changeSelection('beta');
      return mode === 'cancel-confirm' ? null : { confirmedBuild: true };
    });
    api.setup(
      [
        { key: 'alpha', name: 'A', valid: true },
        { key: 'beta', name: 'B', valid: true },
      ],
      {
        render: jest.fn(),
        selectDialog,
        confirmQrcode,
        notify: jest.fn(),
        announce: jest.fn(),
      }
    );
    api.rememberTask({
      id: 'source',
      projectKey: 'alpha',
      action: 'qrcode',
      status: 'unknown',
      interaction: {
        kind: 'select_developer',
        title: '选择开发者身份',
        options: [{ value: 123, label: 'A' }],
      },
    });
    fetch.mockImplementation(async (url) => ({
      ok: true,
      status: 200,
      json: async () =>
        url === '/api/tasks'
          ? { id: 'next', projectKey: 'alpha', action: 'qrcode', status: 'succeeded' }
          : { config: { orientation: 'portrait', qrcodeNeedsTitle: mode !== 'direct' } },
    }));
    await api.runAction('qrcode');
    expect(selectDialog).toHaveBeenCalledTimes(1);
    const posts = fetch.mock.calls.filter(([, options]) => options.method === 'POST');
    if (mode === 'confirm' || mode === 'direct') {
      expect(posts).toHaveLength(1);
      expect(JSON.parse(posts[0][1].body!)).toEqual({
        projectKey: 'alpha',
        action: 'qrcode',
        sourceTaskId: 'source',
        publication: { developer_id: 123 },
        confirmedBuild: true,
      });
      if (mode === 'direct') expect(confirmQrcode).not.toHaveBeenCalled();
      else
        expect(confirmQrcode).toHaveBeenCalledWith(
          expect.objectContaining({ name: 'A' }),
          expect.objectContaining({ qrcodeNeedsSync: true, developerLabel: 'A' })
        );
    } else expect(posts).toHaveLength(0);
  });

  it('renders selection labels as text and requires a real choice and explicit confirmation', async () => {
    const { api, context } = harness();
    const elements = new Map<string, any>();
    context.document.getElementById.mockImplementation(((id: string) => {
      if (!elements.has(id))
        elements.set(id, {
          value: '',
          disabled: false,
          textContent: '',
          append: jest.fn(),
          replaceChildren: jest.fn(),
          showModal: jest.fn(),
          addEventListener: (_event: string, callback: () => void) => {
            elements.get(id).close = callback;
          },
        });
      return elements.get(id);
    }) as never);
    const choice = api.selectDialog('选择', '确认将同步所有本地改动', [
      { value: 123, label: '<img src=x onerror=alert(1)>' },
    ]);
    const picker = elements.get('selection-options');
    expect(picker.value).toBe('');
    expect(elements.get('selection-accept').disabled).toBe(true);
    expect(picker.append.mock.calls[0][0].textContent).toBe('<img src=x onerror=alert(1)>');
    expect(picker.append.mock.calls[0][0].innerHTML).toBeUndefined();
    picker.value = '456';
    picker.onchange();
    expect(elements.get('selection-accept').disabled).toBe(true);
    picker.value = '123';
    picker.onchange();
    expect(elements.get('selection-accept').disabled).toBe(false);
    elements.get('selection-dialog').returnValue = 'cancel';
    elements.get('selection-dialog').close();
    expect(await choice).toBeNull();
  });

  it.each([false, true])(
    'QR dialog collects only missing fields and requires sync consent: %s',
    async (missing) => {
      const { api, context } = harness();
      const elements = new Map<string, any>();
      context.document.getElementById.mockImplementation(((id: string) => {
        if (!elements.has(id))
          elements.set(id, {
            value: '',
            hidden: false,
            disabled: false,
            textContent: '',
            showModal: jest.fn(),
            addEventListener: (_event: string, callback: () => void) => {
              elements.get(id).close = callback;
            },
          });
        return elements.get(id);
      }) as never);
      const result = api.confirmQrcode(
        { name: 'Game' },
        {
          orientation: 'portrait',
          qrcodeNeedsTitle: missing,
          qrcodeNeedsCategory: missing,
        }
      );
      expect(elements.get('qrcode-orientation-field').hidden).toBe(true);
      expect(elements.get('qrcode-name-field').hidden).toBe(!missing);
      expect(elements.get('qrcode-accept').disabled).toBe(missing);
      if (missing) {
        expect(elements.get('qrcode-effects').textContent).toContain('所有本地改动');
        elements.get('qrcode-name').value = '拼豆';
        elements.get('qrcode-name').oninput();
        expect(elements.get('qrcode-accept').disabled).toBe(true);
        elements.get('qrcode-category').value = 'puzzle';
        elements.get('qrcode-category').onchange();
        expect(elements.get('qrcode-accept').disabled).toBe(false);
      }
      elements.get('qrcode-confirm').returnValue = 'accept';
      elements.get('qrcode-confirm').close();
      expect(await result).toEqual({
        confirmedOrientation: undefined,
        confirmedBuild: missing,
        ...(missing ? { publication: { title: '拼豆', category: 'puzzle' } } : {}),
      });
    }
  );

  it('keeps explicit sync confirmation on retry after saved QR configuration failed to build', async () => {
    const { api, fetch } = harness();
    const confirmQrcode = jest.fn(async () => null);
    api.setup([{ key: 'alpha', name: 'A', valid: true }], {
      render: jest.fn(),
      confirmQrcode,
      notify: jest.fn(),
      announce: jest.fn(),
    });
    api.rememberTask({
      id: 'qr-failed',
      projectKey: 'alpha',
      action: 'qrcode',
      status: 'failed',
      result: { ok: false, requiresSync: true },
    });
    fetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ config: { orientation: 'portrait' } }),
    });
    await api.runAction('qrcode');
    expect(confirmQrcode).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ qrcodeNeedsSync: true })
    );
    expect(fetch.mock.calls.every(([, options]) => options.method === 'GET')).toBe(true);
  });

  it('presents Runtime installation status with version, date fallback, and install action', () => {
    const { api } = harness();
    expect(api.runtimePresentation({ install_state: 'ready', runtime_version: '1.2.3' })).toEqual({
      label: '已安装',
      detail: '1.2.3',
      tone: 'good',
    });
    expect(
      api.runtimePresentation({
        install_state: 'ready',
        runtime_version: 'external-session',
        runtime: { runtime_version: 'managed-installation' },
      })
    ).toEqual({ label: '已安装', detail: 'managed-installation', tone: 'good' });
    expect(
      api.runtimePresentation({
        install_state: 'ready',
        runtime_version: 'unknown',
        installed_at: '2026-09-16T02:00:00.000Z',
      })
    ).toMatchObject({ label: '已安装', detail: expect.stringContaining('2026') });
    expect(api.runtimePresentation({ install_state: 'missing' })).toEqual({
      label: '未安装',
      detail: '',
      tone: 'pending',
      action: 'preview.install',
    });
  });

  it('switches to build and test before running a project shortcut', async () => {
    const { api } = harness();
    const calls: string[] = [];
    api.setup([{ key: 'alpha', name: 'A', path: '/tmp/a', valid: true }], {
      render: jest.fn(),
      refresh: jest.fn(),
      confirm: jest.fn(),
      notify: jest.fn(),
      announce: jest.fn(),
      navigate: jest.fn(() => calls.push('navigate')),
      runAction: jest.fn(async (action: string) => calls.push(action)),
    });
    await api.runProjectAction('build');
    expect(calls).toEqual(['navigate', 'build']);
  });

  it('keeps build details and preview logs outside the two-column status layout', () => {
    const source = script();
    const styles = getConsoleHtml().match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? '';
    expect(source).toContain("const logs = node('section',undefined,'console-logs')");
    expect(source).toContain("['build','构建日志'],['lua','Lua 检查'],['runtime','Runtime 日志']");
    expect(source).toContain('sidebar.append(columns,previewCachePanel(),history)');
    expect(source).toContain("replace($('view'),[title,sidebar,logs])");
    expect(source).toContain("bar.setAttribute('aria-valuenow',String(info.percent))");
    expect(styles.indexOf('.build-progress.indeterminate span{width:35%}')).toBeGreaterThan(-1);
    expect(styles.indexOf('.build-progress.indeterminate span{width:35%}')).toBeLessThan(
      styles.indexOf('@media(prefers-reduced-motion:no-preference)')
    );
  });

  it('lays out actual parent edges including merge lanes rather than a decorative line', () => {
    const { api } = harness();
    const graph = api.graphLayout([
      { hash: 'a', parents: ['b', 'c'], date: '2026-09-15T00:00:00Z' },
      { hash: 'b', parents: ['d'] },
      { hash: 'c', parents: ['d'] },
      { hash: 'd', parents: [] },
    ]);
    expect(graph.edges.map((edge: { from: string; to: string }) => [edge.from, edge.to])).toEqual([
      ['a', 'b'],
      ['a', 'c'],
      ['b', 'd'],
      ['c', 'd'],
    ]);
    expect(graph.nodes[1].lane).not.toBe(graph.nodes[2].lane);
    expect(graph.reach).toEqual([1, 1, 1, 1]);
    const yCenters = [29, 87, 145, 203];
    const xOf = (lane: number) => 18 + lane * 15;
    const branchPath = api.gitPolyline(api.gitEdgePoints(graph.edges[1], yCenters, xOf));
    expect(branchPath).toContain(' Q ');
    expect(branchPath).not.toContain(' C ');
  });

  it('folds consecutive auto-sync snapshots and keeps the oldest parent', () => {
    const { api } = harness();
    const timeline = api.gitHistoryRows(
      [
        {
          hash: 'n',
          parents: ['m1'],
          author: 'Maker',
          subject: '[1795967337428] sync at 2026/11/29 23:48:57',
        },
        {
          hash: 'm1',
          parents: ['m2'],
          author: 'Maker',
          subject: '[1795967337426] sync at 2026/11/29 23:48:50',
        },
        {
          hash: 'm2',
          parents: ['base'],
          author: 'Maker',
          subject: '[1795967337420] sync at 2026/11/29 23:48:40',
        },
        { hash: 'base', parents: [], author: 'Mac Cindy', subject: 'base' },
      ],
      'base',
      new Set()
    );
    expect(timeline.rows.map((row: { hash: string }) => row.hash)).toEqual(['n', 'base']);
    expect(timeline.rows[0].parents).toEqual(['base']);
    expect(timeline.groupsByHead.get('n')).toHaveLength(3);
    expect(timeline.displayHashes.get('m2')).toBe('n');
  });

  it('draws an outside parent as a short stub instead of a full edge', () => {
    const { api } = harness();
    const xOf = (lane: number) => 18 + lane * 15;
    const outside = api.graphLayout([{ hash: 'a', parents: ['missing'] }]);
    expect(outside.edges[0].boundary).toBe(true);
    expect(api.gitEdgePoints(outside.edges[0], [29], xOf)).toEqual([
      [18, 29],
      [18, 50],
    ]);

    const merge = api.graphLayout([
      { hash: 'a', parents: ['b', 'c'] },
      { hash: 'b', parents: [] },
      { hash: 'c', parents: [] },
    ]);
    const branch = merge.edges[1];
    expect(branch.first).toBe(false);
    const points = api.gitEdgePoints(branch, [29, 87, 145], xOf);
    // 分叉先斜切进自己的泳道，再直下到父提交所在行；汇入端与父同泳道时没有第三段。
    expect(points).toEqual([
      [18, 29],
      [xOf(1), 50],
      [xOf(1), 145],
    ]);
  });

  it('keeps graph row heights, merge ring stroke and compact sheet bounds consistent', () => {
    const styles = getConsoleHtml();
    expect(styles).toContain('.git-row{height:58px;');
    expect(styles).toContain('.git-row.is-folded{height:44px;');
    expect(styles).toContain(
      '.git-node.is-merge{fill:var(--git-node-bg);stroke:var(--git-lane,var(--git-lane-0));'
    );
    expect(styles).toContain(
      '.git-layout.has-sheet-open .git-list-pane{height:max(160px,calc(100% - var(--git-sheet-h)))}'
    );
    expect(styles).toContain('height:min(var(--git-sheet-h),calc(100% - 160px))');
  });

  it('includes stale-response guards, visible-only polling and accessible confirmations', () => {
    const source = script();
    expect(source).toContain('selectionEpoch');
    expect(source).toContain('document.hidden');
    expect(source).toContain("document.addEventListener('visibilitychange'");
    expect(source).toContain("action === 'preview.install'");
    expect(source).toContain("action === 'preview.refresh'");
    expect(source).toContain('showModal()');
    expect(getConsoleHtml()).toContain('aria-labelledby="confirm-title"');
    expect(getConsoleHtml()).toContain('aria-live="polite"');
  });

  const project = { key: 'alpha', name: '测试项目', path: '/tmp/game', valid: true };
  const hooks = () => ({
    render: jest.fn(),
    refresh: jest.fn(async () => {}),
    confirm: jest.fn(async () => true),
    notify: jest.fn(),
    announce: jest.fn(),
  });
  const response = (data: unknown) => ({ ok: true, status: 200, json: async () => data });

  it.each(['alpha', 'beta'])('opens project %s from the list on its overview tab', (key) => {
    const { api, context } = harness();
    const created: any[] = [];
    const createElement = context.document.createElement;
    context.document.createElement = ((tag: string) => {
      const element = createElement(tag);
      created.push(element);
      return element;
    }) as any;
    const loadProject = jest.fn();
    api.setup([{ ...project, key }], { ...hooks(), loadProject });
    api.setPage('projects');
    api.renderProjects();
    const open = created.find((item) => item.tagName === 'button' && item.title === '打开');
    open.addEventListener.mock.calls.find(([event]: [string]) => event === 'click')[1]();
    expect(api.current()).toBe(key);
    expect(api.page()).toBe('overview');
    expect(loadProject).toHaveBeenCalledTimes(1);
  });

  it('stays on the project list when unsaved-editor protection rejects opening another project', () => {
    const { api, context } = harness();
    const created: any[] = [];
    const createElement = context.document.createElement;
    context.document.createElement = ((tag: string) => {
      const element = createElement(tag);
      created.push(element);
      return element;
    }) as any;
    const loadProject = jest.fn();
    api.setup([project, { ...project, key: 'beta' }], {
      ...hooks(),
      loadProject,
      leaveUiEditor: () => false,
    });
    api.setPage('projects');
    api.renderProjects();
    const open = created.filter((item) => item.tagName === 'button' && item.title === '打开')[1];
    open.addEventListener.mock.calls.find(([event]: [string]) => event === 'click')[1]();
    expect(api.current()).toBe('alpha');
    expect(api.page()).toBe('projects');
    expect(loadProject).not.toHaveBeenCalled();
  });

  it('refreshes the open page when the project changes and drops the previous response', async () => {
    const { api, fetch } = harness();
    const seen: Array<string | null> = [];
    api.onProjectChange((project: { key?: string } | null) => seen.push(project?.key || null));
    const ui = hooks();
    api.setup([project, { ...project, key: 'beta', name: 'B', path: '/tmp/b' }], {
      ...ui,
      loadProject: jest.fn(),
    });
    api.setPage('build');
    let resolve!: (value: unknown) => void;
    fetch.mockImplementationOnce(
      () =>
        new Promise((resolveRequest) => {
          resolve = resolveRequest;
        }) as never
    );
    const loading = api.loadProject();
    api.chooseProject('beta');
    expect(api.page()).toBe('build');
    expect(api.getCurrentProject()).toMatchObject({ key: 'beta', path: '/tmp/b', valid: true });
    expect(seen).toEqual(['beta']);
    expect(ui.refresh).toHaveBeenCalled();
    resolve(response({ project, config: { version: '1' } }));
    await loading;
    expect(api.detail()).toBeNull();
    api.chooseProject('beta');
    expect(seen).toEqual(['beta']);
    api.setPage('documents');
    api.chooseProject('missing');
    expect(api.page()).toBe('documents');
    expect(api.getCurrentProject()).toBeNull();
    api.setPage('git');
    api.chooseProject('missing');
    expect(api.page()).toBe('projects');
  });

  it('allows switching away from a busy project without unlocking its task', () => {
    const { api } = harness();
    api.setup([project, { ...project, key: 'beta', name: 'B' }], {
      ...hooks(),
      loadProject: jest.fn(),
    });
    api.rememberTask({ id: 'running', projectKey: 'alpha', action: 'build', status: 'running' });
    api.chooseProject('beta');
    expect(api.current()).toBe('beta');
    expect(api.busy('alpha')).toBe(true);
    expect(api.busy('beta')).toBe(false);
    expect(script()).toContain('picker.disabled = !loaded || offline;');
  });

  it('discards a project detail response after the selection changes', async () => {
    const { api, fetch } = harness();
    const ui = hooks();
    api.setup([project], ui);
    let resolve!: (value: unknown) => void;
    fetch.mockImplementationOnce(
      () =>
        new Promise((resolveRequest) => {
          resolve = resolveRequest;
        }) as never
    );
    const loading = api.loadProject();
    api.changeSelection('beta');
    resolve(response({ project, config: { version: '1' } }));
    await loading;
    expect(api.detail()).toBeNull();
    expect(ui.render).not.toHaveBeenCalled();
    expect(ui.refresh).not.toHaveBeenCalled();
  });

  it('builds without confirmation, rejects duplicate clicks and binds the initiating project', async () => {
    const { api, fetch } = harness();
    const ui = hooks();
    api.setup([project], ui);
    let resolve!: (value: unknown) => void;
    fetch.mockImplementationOnce(
      () =>
        new Promise((resolveRequest) => {
          resolve = resolveRequest;
        }) as never
    );
    const running = api.runAction('build');
    await api.runAction('build');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(ui.confirm).not.toHaveBeenCalled();
    expect(JSON.parse(fetch.mock.calls[0][1].body!)).toEqual({
      projectKey: 'alpha',
      action: 'lua-lsp.check',
    });
    api.changeSelection('beta');
    fetch.mockResolvedValueOnce(
      response({
        id: 'task',
        projectKey: 'alpha',
        action: 'lua-lsp.check',
        status: 'succeeded',
      }) as never
    );
    fetch.mockResolvedValueOnce(
      response({
        id: 'build',
        projectKey: 'alpha',
        action: 'build',
        status: 'succeeded',
      }) as never
    );
    resolve(
      response({ id: 'task', projectKey: 'alpha', action: 'lua-lsp.check', status: 'running' })
    );
    await running;
    expect(ui.announce).not.toHaveBeenCalled();
    expect(JSON.parse(fetch.mock.calls[2][1].body!)).toEqual({
      projectKey: 'alpha',
      action: 'build',
    });
  });

  it.each(['preview.start', 'preview.refresh', 'preview.install'])(
    'cancels %s before starting work when the missing configuration prompt is dismissed',
    async (action) => {
      const { api, fetch } = harness();
      const ui = hooks();
      ui.confirm.mockResolvedValue(false);
      api.setup([{ ...project, missingPublicationConfig: true }], ui);
      await api.runAction(action, { startAfterInstall: true });
      expect(ui.confirm).toHaveBeenCalledWith('preview.configuration', project.name);
      expect(fetch).not.toHaveBeenCalled();
      expect(api.busy('alpha')).toBe(false);
    }
  );

  it('continues preview after accepting the missing configuration prompt without building or generating a QR code', async () => {
    const { api, fetch } = harness();
    const ui = hooks();
    ui.confirm.mockResolvedValue(true);
    api.setup([{ ...project, missingPublicationConfig: true }], ui);
    fetch.mockResolvedValueOnce(
      response({ process_alive: false, install_state: 'ready' }) as never
    );
    fetch.mockResolvedValueOnce(
      response({
        id: 'start',
        projectKey: 'alpha',
        action: 'preview.start',
        status: 'succeeded',
      }) as never
    );
    await api.runAction('preview.start');
    expect(ui.confirm).toHaveBeenCalledWith('preview.configuration', project.name);
    const actions = fetch.mock.calls
      .filter(([url]) => url === '/api/tasks')
      .map(([, options]) => JSON.parse(options.body!).action);
    expect(actions).toEqual(['preview.start']);
  });

  it('continues preview in the original project after installation and a project switch', async () => {
    const { api, fetch } = harness();
    const ui = hooks();
    api.setup([project], ui);
    fetch.mockResolvedValueOnce(
      response({ process_alive: false, install_state: 'missing' }) as never
    );
    fetch.mockImplementationOnce(async () => {
      api.changeSelection('beta');
      return response({
        id: 'install',
        projectKey: 'alpha',
        action: 'preview.install',
        status: 'succeeded',
      });
    });
    fetch.mockResolvedValueOnce(
      response({ process_alive: false, install_state: 'ready' }) as never
    );
    fetch.mockResolvedValueOnce(
      response({
        id: 'start',
        projectKey: 'alpha',
        action: 'preview.start',
        status: 'succeeded',
      }) as never
    );
    await api.runAction('preview.install', { startAfterInstall: true });
    expect(ui.confirm).toHaveBeenCalledWith('preview.install', project.name, true);
    expect(fetch.mock.calls[2][0]).toBe('/api/projects/alpha/preview?check_server_changes=1');
    expect(JSON.parse(fetch.mock.calls[3][1].body!)).toEqual({
      projectKey: 'alpha',
      action: 'preview.start',
    });
    expect(api.current()).toBe('beta');
  });

  it('does not start preview after an independent install or failed installation', async () => {
    for (const [startAfterInstall, status] of [
      [false, 'succeeded'],
      [true, 'failed'],
    ] as const) {
      const { api, fetch } = harness();
      api.setup([project], hooks());
      fetch.mockResolvedValueOnce(
        response({ process_alive: false, install_state: 'missing' }) as never
      );
      fetch.mockResolvedValueOnce(
        response({ id: 'install', projectKey: 'alpha', action: 'preview.install', status }) as never
      );
      await api.runAction('preview.install', { startAfterInstall });
      expect(
        fetch.mock.calls.filter(
          ([url, options]) =>
            url === '/api/tasks' && JSON.parse(options.body!).action === 'preview.start'
        )
      ).toHaveLength(0);
    }
  });

  it('requires installation consent and performs no mutation when cancelled', async () => {
    const { api, fetch } = harness();
    const ui = hooks();
    ui.confirm.mockResolvedValue(false);
    api.setup([project], ui);
    fetch.mockResolvedValueOnce(
      response({ process_alive: false, install_state: 'missing' }) as never
    );
    await api.runAction('preview.install');
    expect(ui.confirm).toHaveBeenCalledWith('preview.install', project.name, false);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][1].method).toBe('GET');
  });

  it('requires Runtime update consent and performs no mutation when cancelled', async () => {
    const { api, fetch } = harness();
    const ui = hooks();
    ui.confirm.mockResolvedValue(false);
    api.setup([project], ui);
    fetch.mockResolvedValueOnce(
      response({
        process_alive: false,
        install_state: 'ready',
        runtime_update_version: '1.40.1',
      }) as never
    );
    await api.runAction('preview.update');
    expect(ui.confirm).toHaveBeenCalledWith('preview.update', project.name, false);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][1].method).toBe('GET');
  });

  it('checks live preview status before refreshing and never treats null as stopped', async () => {
    const { api, fetch } = harness();
    const ui = hooks();
    api.setup([project], ui);
    fetch.mockResolvedValueOnce(
      response({ process_alive: null, install_state: 'ready', error: 'ownership unknown' }) as never
    );
    await api.runAction('preview.start');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(ui.confirm).not.toHaveBeenCalled();
    expect(ui.notify).toHaveBeenCalledWith('ownership unknown');
  });

  it.each(['preview.start', 'preview.refresh'])(
    'warns about server edits without blocking %s',
    async (action) => {
      const { api, fetch } = harness();
      const ui = hooks();
      ui.confirm.mockResolvedValue(true);
      api.setup([project], ui);
      fetch.mockResolvedValueOnce(
        response({
          process_alive: action === 'preview.refresh',
          install_state: 'ready',
          server_changes: { checked: true, changed: true },
        }) as never
      );
      fetch.mockResolvedValueOnce(
        response({
          id: 'task',
          projectKey: 'alpha',
          action,
          status: 'succeeded',
        }) as never
      );
      await api.runAction(action);
      expect(fetch.mock.calls[0][0]).toContain('/preview?check_server_changes=1');
      expect(ui.notify).toHaveBeenCalledWith(
        expect.stringContaining('检测到本地有服务端代码修改'),
        'warning'
      );
      expect(
        fetch.mock.calls.some(
          ([url, options]) =>
            url === '/api/tasks' && JSON.parse(options.body || '{}').action === action
        )
      ).toBe(true);
      expect(ui.confirm).toHaveBeenCalledTimes(action === 'preview.refresh' ? 1 : 0);
    }
  );

  it('accepts only explicit HTTP(S) preview URLs without embedded credentials', () => {
    const { api } = harness();
    expect(api.safePreviewUrl('https://maker.example/app/id?localDev=1')).toBe(
      'https://maker.example/app/id?localDev=1'
    );
    for (const unsafe of [
      'javascript:alert(1)',
      'data:text/html,x',
      '//example.com',
      '/api/state',
      'https://user:secret@example.com',
      'file:///tmp/game',
    ]) {
      expect(api.safePreviewUrl(unsafe)).toBeNull();
    }
  });

  it('shows successful build preview links but not refresh API endpoints or failed task URLs', () => {
    const { api } = harness();
    const task = {
      status: 'succeeded',
      result: { ok: true, result: { makerUrl: 'https://maker.example/app/id' } },
    };
    expect(api.taskPreviewUrl(task)).toBe('https://maker.example/app/id');
    expect(api.taskPreviewUrl({ ...task, status: 'failed' })).toBeNull();
    expect(
      api.taskPreviewUrl({
        status: 'succeeded',
        result: { previewRefresh: { ok: true, url: 'https://api.example/preview-refresh' } },
      })
    ).toBeNull();
  });

  it('translates known project health states without claiming missing checks passed', () => {
    const { api } = harness();
    expect(api.healthLabel({ status: 'ready' })).toBe('检查通过');
    expect(api.healthLabel({ status: 'warning' })).toBe('有待处理的问题');
    expect(api.healthLabel({ status: 'error' })).toBe('检查未通过');
    expect(api.healthLabel(undefined)).toBe('未提供检查结果');
  });

  it('unified modal dialog supports alert/confirm modes and persists "不再提示" only on accept', async () => {
    const { api, context } = harness();
    const elements = new Map<string, any>();
    context.document.getElementById.mockImplementation(((id: string) => {
      if (!elements.has(id)) {
        const el: any = {
          open: false,
          hidden: false,
          checked: false,
          textContent: '',
          className: '',
          returnValue: 'cancel',
          replaceChildren: jest.fn(),
        };
        el.showModal = jest.fn(() => {
          el.open = true;
        });
        el.addEventListener = (_type: string, fn: () => unknown) => {
          el.close = () => {
            el.open = false;
            return fn();
          };
        };
        elements.set(id, el);
      }
      return elements.get(id);
    }) as never);

    const key = 'test-skip-switch';
    // 1. Check box then cancel -> must NOT persist
    const p1 = api.openConsoleDialog({
      title: '切换工作分支？',
      message: '确认切换',
      dontAskAgain: { label: '不再提示', storageKey: key },
    });
    expect(elements.get('confirm-dont-ask-wrap').hidden).toBe(false);
    expect(elements.get('confirm-cancel').hidden).toBe(false);
    elements.get('confirm-dont-ask').checked = true;
    elements.get('confirm').returnValue = 'cancel';
    elements.get('confirm').close();
    expect(await p1).toEqual({ confirmed: false, dontAskAgain: true });
    expect(context.localStorage.getItem(key)).toBeNull();

    // 2. Check box then accept -> persists and skips future dialogs
    const p2 = api.openConsoleDialog({
      title: '切换工作分支？',
      message: '确认切换',
      dontAskAgain: { label: '不再提示', storageKey: key },
    });
    elements.get('confirm-dont-ask').checked = true;
    elements.get('confirm').returnValue = 'accept';
    elements.get('confirm').close();
    expect(await p2).toEqual({ confirmed: true, dontAskAgain: true });
    expect(context.localStorage.getItem(key)).toBe('1');

    const beforeCalls = elements.get('confirm').showModal.mock.calls.length;
    const p3 = await api.openConsoleDialog({
      title: '切换工作分支？',
      message: '确认切换',
      dontAskAgain: { label: '不再提示', storageKey: key },
    });
    expect(p3).toEqual({ confirmed: true, dontAskAgain: true, skipped: true });
    expect(elements.get('confirm').showModal).toHaveBeenCalledTimes(beforeCalls);

    // 3. Alert mode hides cancel button
    const pAlert = api.openConsoleDialog({ mode: 'alert', title: '提示', message: '完成' });
    expect(elements.get('confirm-cancel').hidden).toBe(true);
    elements.get('confirm').returnValue = 'accept';
    elements.get('confirm').close();
    await pAlert;
  });

  it('pins main first, sorts active branches, hides >14d branches while keeping checked-out branch', () => {
    const { api } = harness();
    const now = Math.floor(Date.now() / 1000);
    const day = 86400;
    const branches = [
      { name: 'old-hidden', local: 'h1', lastCommitUnix: now - 30 * day },
      { name: 'feature/bag', local: 'h2', lastCommitUnix: now - 2 * day },
      { name: 'main', local: 'h3', lastCommitUnix: now - 5 * day },
      { name: 'old-current', local: 'h4', lastCommitUnix: now - 40 * day },
      { name: 'v1.4.0', local: 'h5', lastCommitUnix: now - 1 * day },
    ];
    const catalog = api.getDropdownBranchCatalog(branches, 'old-current');
    expect(catalog.visible.map((b: any) => b.name)).toEqual([
      'main',
      'v1.4.0',
      'feature/bag',
      'old-current',
    ]);
    expect(catalog.hiddenCount).toBe(1);
  });

  it('supports desktop player preview selection, mode switch confirmation, and blocks unsupported projects', async () => {
    const project = {
      key: 'alpha',
      name: 'Alpha',
      path: '/alpha',
      projectid: 'p_alpha',
      valid: true,
    };
    const response = (body: unknown) => ({
      ok: true,
      status: 200,
      json: async () => body,
    });
    const uiHooks = () => ({
      render: jest.fn(),
      refresh: jest.fn(async () => {}),
      confirm: jest.fn(async () => true),
      notify: jest.fn(),
      announce: jest.fn(),
    });

    // 1. Selecting player mode forwards previewAuthMode='player'
    {
      const { api, fetch } = harness();
      const ui = uiHooks();
      api.setup([project], ui);
      fetch.mockResolvedValueOnce(
        response({
          process_alive: false,
          install_state: 'ready',
          player_preview: { supported: true, project_id: 'p_alpha' },
        }) as never
      );
      fetch.mockResolvedValueOnce(
        response({
          id: 'start-player',
          projectKey: 'alpha',
          action: 'preview.start',
          previewAuthMode: 'player',
          status: 'succeeded',
        }) as never
      );
      await api.runAction('preview.start', { previewAuthMode: 'player' });
      expect(JSON.parse(fetch.mock.calls[1][1].body!)).toEqual({
        projectKey: 'alpha',
        action: 'preview.start',
        previewAuthMode: 'player',
      });
    }

    // 2. Switching mode while running prompts preview.switch confirmation before restarting
    {
      const { api, fetch } = harness();
      const ui = uiHooks();
      api.setup([project], ui);
      fetch.mockResolvedValueOnce(
        response({
          process_alive: true,
          install_state: 'ready',
          auth_mode: 'guest',
          player_preview: { supported: true, project_id: 'p_alpha' },
        }) as never
      );
      fetch.mockResolvedValueOnce(
        response({
          id: 'switch-player',
          projectKey: 'alpha',
          action: 'preview.start',
          previewAuthMode: 'player',
          status: 'succeeded',
        }) as never
      );
      await api.runAction('preview.start', {
        previewAuthMode: 'player',
        allowModeSwitch: true,
      });
      expect(ui.confirm).toHaveBeenCalledWith(
        'preview.switch',
        project.name,
        false,
        'player',
        'desktop'
      );
      expect(JSON.parse(fetch.mock.calls[1][1].body!)).toEqual({
        projectKey: 'alpha',
        action: 'preview.start',
        previewAuthMode: 'player',
      });
    }

    // 3. Unsupported (e.g. multiplayer) project surfaces explicit error without calling /api/tasks
    {
      const { api, fetch } = harness();
      const ui = uiHooks();
      api.setup([project], ui);
      fetch.mockResolvedValueOnce(
        response({
          process_alive: false,
          install_state: 'ready',
          player_preview: {
            supported: false,
            reason: '玩家登录预览目前仅支持单机客户端。',
          },
        }) as never
      );
      await api.runAction('preview.start', { previewAuthMode: 'player' });
      expect(ui.notify).toHaveBeenCalledWith('玩家登录预览目前仅支持单机客户端。');
      expect(fetch.mock.calls.some(([url]) => url === '/api/tasks')).toBe(false);
    }

    // 4. Web guest preview can launch even when desktop Runtime is missing
    {
      const { api, fetch } = harness();
      const ui = uiHooks();
      api.setup([project], ui);
      fetch.mockResolvedValueOnce(
        response({
          process_alive: false,
          install_state: 'missing',
          web_preview: {
            guest: { supported: true },
            player: { supported: true, project_id: 'p_alpha' },
          },
        }) as never
      );
      fetch.mockResolvedValueOnce(
        response({
          id: 'start-web-guest',
          projectKey: 'alpha',
          action: 'preview.start',
          previewTarget: 'web',
          previewAuthMode: 'guest',
          status: 'succeeded',
          result: {
            ok: true,
            preview_url: 'http://maker-0123456789abcdef01234567.localhost:22344/',
          },
        }) as never
      );
      await api.runAction('preview.start', {
        previewTarget: 'web',
        previewAuthMode: 'guest',
      });
      expect(JSON.parse(fetch.mock.calls[1][1].body!)).toEqual({
        projectKey: 'alpha',
        action: 'preview.start',
        previewTarget: 'web',
        previewAuthMode: 'guest',
      });
    }

    // 5. Switching from running desktop guest to Web player prompts preview.switch with target='web'
    {
      const { api, fetch } = harness();
      const ui = uiHooks();
      api.setup([project], ui);
      fetch.mockResolvedValueOnce(
        response({
          process_alive: true,
          install_state: 'ready',
          target: 'desktop',
          auth_mode: 'guest',
          web_preview: {
            guest: { supported: true },
            player: { supported: true, project_id: 'p_alpha' },
          },
        }) as never
      );
      fetch.mockResolvedValueOnce(
        response({
          id: 'switch-web-player',
          projectKey: 'alpha',
          action: 'preview.start',
          previewTarget: 'web',
          previewAuthMode: 'player',
          status: 'succeeded',
        }) as never
      );
      await api.runAction('preview.start', {
        previewTarget: 'web',
        previewAuthMode: 'player',
        allowModeSwitch: true,
      });
      expect(ui.confirm).toHaveBeenCalledWith(
        'preview.switch',
        project.name,
        false,
        'player',
        'web'
      );
      expect(JSON.parse(fetch.mock.calls[1][1].body!)).toEqual({
        projectKey: 'alpha',
        action: 'preview.start',
        previewTarget: 'web',
        previewAuthMode: 'player',
      });
    }

    // 6. Multiplayer project blocks Web preview without posting /api/tasks
    {
      const { api, fetch } = harness();
      const ui = uiHooks();
      api.setup([project], ui);
      fetch.mockResolvedValueOnce(
        response({
          process_alive: false,
          install_state: 'ready',
          web_preview: {
            guest: { supported: false, reason: 'Web Runtime 预览目前仅支持单机客户端。' },
            player: { supported: false, reason: 'Web Runtime 预览目前仅支持单机客户端。' },
          },
        }) as never
      );
      await api.runAction('preview.start', {
        previewTarget: 'web',
        previewAuthMode: 'guest',
      });
      expect(ui.notify).toHaveBeenCalledWith('Web Runtime 预览目前仅支持单机客户端。');
      expect(fetch.mock.calls.some(([url]) => url === '/api/tasks')).toBe(false);
    }
  });

  it('evaluates compact target + auth radio draft and preserves draft across background preview refresh', async () => {
    const project = {
      key: 'alpha',
      name: 'Alpha',
      path: '/alpha',
      projectid: 'p_alpha',
      valid: true,
    };
    const response = (body: unknown) => ({
      ok: true,
      status: 200,
      json: async () => body,
    });
    const { api, fetch } = harness();
    const ui = {
      render: jest.fn(),
      refresh: jest.fn(async () => {}),
      confirm: jest.fn(async () => true),
      notify: jest.fn(),
      announce: jest.fn(),
    };
    api.setup([project], ui);

    // Stopped project defaults to desktop + guest, and switching draft evaluates single apply button
    const stoppedStatus = {
      process_alive: false,
      install_state: 'ready',
      player_preview: { supported: true, project_id: 'p_alpha' },
      web_preview: {
        guest: { supported: true },
        player: { supported: true, project_id: 'p_alpha' },
      },
    };
    api.setPreviewState(stoppedStatus);
    api.openPreviewMenu();
    expect(api.previewMenuOpenState()).toBe(true);
    expect(api.currentPreviewDraft()).toEqual({
      projectKey: 'alpha',
      target: 'desktop',
      authMode: 'guest',
    });

    // User edits draft to Web inside open popover; player authMode stays disabled (forced to guest)
    api.setPreviewMenuDraft({ target: 'web', authMode: 'player' });
    const webGuestEval = api.evaluatePreviewDraft(stoppedStatus, api.currentPreviewDraft());
    expect(webGuestEval.supported).toBe(true);
    expect(webGuestEval.authMode).toBe('guest');
    expect(webGuestEval.buttonLabel).toBe('启动 Web 预览');

    // Evaluating player authMode directly is also reported unsupported while UI toggle is off
    const directPlayerEval = api.evaluatePreviewDraft(stoppedStatus, {
      target: 'desktop',
      authMode: 'player',
    });
    expect(directPlayerEval.supported).toBe(false);
    expect(directPlayerEval.playerSupported).toBe(false);

    // Background refresh returns running desktop guest status; draft must NOT be cleared or overwritten
    fetch.mockResolvedValueOnce(
      response({
        process_alive: true,
        install_state: 'ready',
        target: 'desktop',
        auth_mode: 'guest',
        player_preview: { supported: true, project_id: 'p_alpha' },
        web_preview: {
          guest: { supported: true },
          player: { supported: true, project_id: 'p_alpha' },
        },
      }) as never
    );
    await api.runRefreshPreview({ quiet: true });
    expect(api.previewMenuOpenState()).toBe(true);
    expect(api.currentPreviewDraft()).toEqual({
      projectKey: 'alpha',
      target: 'web',
      authMode: 'guest',
    });

    // Same draft against running desktop guest evaluates as single switch action
    const switchEval = api.evaluatePreviewDraft(
      {
        process_alive: true,
        install_state: 'ready',
        target: 'desktop',
        auth_mode: 'guest',
        web_preview: {
          guest: { supported: true },
          player: { supported: true, project_id: 'p_alpha' },
        },
      },
      api.currentPreviewDraft()
    );
    expect(switchEval.buttonLabel).toBe('切换并重启');
    expect(switchEval.isSameAsActive).toBe(false);

    // Multiplayer restriction disables apply button and exposes explicit reason
    const multiEval = api.evaluatePreviewDraft(
      {
        process_alive: false,
        install_state: 'ready',
        web_preview: {
          guest: { supported: false, reason: 'Web Runtime 预览目前仅支持单机客户端。' },
          player: { supported: false, reason: 'Web Runtime 预览目前仅支持单机客户端。' },
        },
      },
      { target: 'web', authMode: 'guest' }
    );
    expect(multiEval.supported).toBe(false);
    expect(multiEval.hint).toBe('Web Runtime 预览目前仅支持单机客户端。');
  });

  it('remembers selected preview target per project and disables player auth mode in menu', async () => {
    const project = {
      key: 'alpha',
      name: 'Alpha',
      path: '/alpha',
      projectid: 'p_alpha',
      valid: true,
    };
    const { api, context, fetch } = harness();
    const byId = new Map<string, any>();
    const makeEl = (tag: string): any => {
      const attrs = new Map<string, string>();
      const listeners = new Map<string, Array<(...args: any[]) => void>>();
      const el: any = {
        tagName: tag.toUpperCase(),
        children: [] as any[],
        dataset: {} as Record<string, string>,
        style: {},
        className: '',
        hidden: false,
        disabled: false,
        checked: false,
        type: '',
        name: '',
        value: '',
        textContent: '',
        setAttribute: (k: string, v: string) => attrs.set(k, v),
        getAttribute: (k: string) => attrs.get(k),
        addEventListener: (ev: string, fn: (...args: any[]) => void) => {
          const list = listeners.get(ev) || [];
          list.push(fn);
          listeners.set(ev, list);
        },
        append: (...nodes: any[]) => {
          el.children.push(...nodes);
        },
        replaceChildren: (...nodes: any[]) => {
          el.children = [...nodes];
        },
      };
      return el;
    };
    const menuEl = makeEl('div');
    menuEl.hidden = true;
    byId.set('preview-mode-menu', menuEl);
    (context.document as { getElementById: (id: string) => unknown }).getElementById = (
      id: string
    ) => byId.get(id) || null;
    context.document.createElement = (tag: string) => makeEl(tag);

    api.setup([project], {
      render: jest.fn(),
      refresh: jest.fn(async () => {}),
      confirm: jest.fn(async () => true),
      notify: jest.fn(),
      announce: jest.fn(),
    });
    const stoppedStatus = {
      process_alive: false,
      install_state: 'ready',
      player_preview: { supported: true, project_id: 'p_alpha' },
      web_preview: {
        guest: { supported: true },
        player: { supported: true, project_id: 'p_alpha' },
      },
    };
    api.setPreviewState(stoppedStatus);
    api.openPreviewMenu();

    // Verify rendered auth radio options: guest enabled, player disabled
    const walk = (node: any, out: any[] = []): any[] => {
      if (!node || typeof node !== 'object') return out;
      out.push(node);
      for (const child of node.children || []) walk(child, out);
      return out;
    };
    const menuNodes = walk(menuEl);
    const authLabels = menuNodes.filter(
      (n) => n.tagName === 'LABEL' && String(n.className).includes('preview-mode-radio')
    );
    const guestLabel = authLabels.find((l) =>
      walk(l).some((c) => c.tagName === 'INPUT' && c.name === 'preview-auth' && c.value === 'guest')
    );
    const playerLabel = authLabels.find((l) =>
      walk(l).some(
        (c) => c.tagName === 'INPUT' && c.name === 'preview-auth' && c.value === 'player'
      )
    );
    expect(guestLabel).toBeDefined();
    expect(playerLabel).toBeDefined();
    const guestInput = walk(guestLabel).find((c) => c.tagName === 'INPUT');
    const playerInput = walk(playerLabel).find((c) => c.tagName === 'INPUT');
    expect(guestInput.disabled).toBe(false);
    expect(guestInput.checked).toBe(true);
    expect(playerInput.disabled).toBe(true);
    expect(playerInput.checked).toBe(false);
    expect(playerLabel.className).toContain('is-disabled');
    expect(playerLabel.getAttribute('aria-disabled')).toBe('true');

    // Selecting web target persists web + guest; player requests degrade to guest
    api.setPreviewMenuDraft({ target: 'web', authMode: 'player' });
    expect(api.rememberedPreviewMode('alpha')).toEqual({ target: 'web', authMode: 'guest' });
    expect(fetch.mock.calls.some(([url]) => url === '/api/console-preferences')).toBe(true);

    // Closing with clearDraft and reopening restores remembered web + guest choice
    api.closePreviewMenu(false, true);
    api.openPreviewMenu();
    expect(api.currentPreviewDraft()).toEqual({
      projectKey: 'alpha',
      target: 'web',
      authMode: 'guest',
    });
    const evaluated = api.evaluatePreviewDraft(stoppedStatus, api.currentPreviewDraft());
    expect(evaluated.activeLabel).toBe('当前 · Web 浏览器 · 免登录');

    // Hydrating legacy persisted player preference safely falls back to guest while keeping target
    api.applyPreviewModePrefs({ alpha: { target: 'web', authMode: 'player' } });
    api.closePreviewMenu(false, true);
    api.openPreviewMenu();
    expect(api.currentPreviewDraft()).toEqual({
      projectKey: 'alpha',
      target: 'web',
      authMode: 'guest',
    });

    // When Web preview is already running, evaluating Web draft offers direct reopen (refresh)
    const runningWebStatus = {
      process_alive: true,
      install_state: 'ready',
      target: 'web',
      auth_mode: 'guest',
      preview_url: 'http://maker-0123456789abcdef01234567.localhost:22344/',
      web_preview: {
        guest: { supported: true },
        player: { supported: true, project_id: 'p_alpha' },
      },
    };
    const reopenEval = api.evaluatePreviewDraft(runningWebStatus, {
      target: 'web',
      authMode: 'guest',
    });
    expect(reopenEval.action).toBe('preview.refresh');
    expect(reopenEval.buttonLabel).toBe('打开 Web 预览');
    expect(reopenEval.supported).toBe(true);
  });

  it('reopens Web preview without confirmation and falls back to start if tab already auto-stopped', async () => {
    const project = {
      key: 'alpha',
      name: 'Alpha',
      path: '/alpha',
      projectid: 'p_alpha',
      valid: true,
    };
    const response = (body: unknown) => ({
      ok: true,
      status: 200,
      json: async () => body,
    });
    const uiHooks = () => ({
      render: jest.fn(),
      refresh: jest.fn(async () => {}),
      confirm: jest.fn(async () => true),
      notify: jest.fn(),
      announce: jest.fn(),
    });

    // 1. Running Web preview: skipConfirm refresh succeeds without prompting user
    {
      const { api, fetch } = harness();
      const ui = uiHooks();
      const popup = { closed: false, location: { replace: jest.fn() }, close: jest.fn() };
      api.setup([project], ui);
      fetch.mockResolvedValueOnce(
        response({
          process_alive: true,
          install_state: 'ready',
          target: 'web',
          auth_mode: 'guest',
          preview_url: 'http://maker-0123456789abcdef01234567.localhost:22344/',
          web_preview: { guest: { supported: true } },
        }) as never
      );
      fetch.mockResolvedValueOnce(
        response({
          id: 'refresh-web',
          projectKey: 'alpha',
          action: 'preview.refresh',
          status: 'succeeded',
          result: {
            ok: true,
            preview_url: 'http://maker-0123456789abcdef01234567.localhost:22344/',
          },
        }) as never
      );
      await api.runAction('preview.refresh', {
        previewTarget: 'web',
        openWebTab: true,
        skipConfirm: true,
        webWindow: popup,
      });
      expect(popup.location.replace).toHaveBeenCalledWith(
        'http://maker-0123456789abcdef01234567.localhost:22344/'
      );
      expect(popup.close).not.toHaveBeenCalled();
      expect(ui.confirm).not.toHaveBeenCalled();
      expect(JSON.parse(fetch.mock.calls[1][1].body!)).toEqual({
        projectKey: 'alpha',
        action: 'preview.refresh',
      });
    }

    // 2. If Web preview already auto-stopped before console polled, refresh seamlessly falls back to start
    {
      const { api, fetch } = harness();
      const ui = uiHooks();
      const popup = { closed: false, location: { replace: jest.fn() }, close: jest.fn() };
      api.setup([project], ui);
      fetch.mockResolvedValueOnce(
        response({
          process_alive: false,
          install_state: 'ready',
          target: 'desktop',
          auth_mode: 'guest',
          web_runtime: { install_state: 'ready', version: '1.42.5' },
          web_preview: { guest: { supported: true } },
        }) as never
      );
      fetch.mockResolvedValueOnce(
        response({
          id: 'start-web-fallback',
          projectKey: 'alpha',
          action: 'preview.start',
          previewTarget: 'web',
          status: 'succeeded',
          result: {
            ok: true,
            preview_url: 'http://maker-0123456789abcdef01234567.localhost:22344/',
          },
        }) as never
      );
      await api.runAction('preview.refresh', {
        previewTarget: 'web',
        openWebTab: true,
        skipConfirm: true,
        webWindow: popup,
      });
      expect(popup.location.replace).toHaveBeenCalledWith(
        'http://maker-0123456789abcdef01234567.localhost:22344/'
      );
      expect(popup.close).not.toHaveBeenCalled();
      expect(ui.confirm).not.toHaveBeenCalled();
      expect(JSON.parse(fetch.mock.calls[1][1].body!)).toEqual({
        projectKey: 'alpha',
        action: 'preview.start',
        previewTarget: 'web',
      });
    }
  });

  it('presents Web Runtime installation and update status symmetrically with desktop Runtime', () => {
    const { api } = harness();
    expect(
      api.runtimePresentation(
        { process_alive: false, web_runtime: { install_state: 'missing' } },
        '',
        'web'
      )
    ).toEqual({
      label: '未安装',
      detail: '约 46 MB · 多项目共享',
      tone: 'pending',
      action: 'preview.install',
    });
    expect(
      api.runtimePresentation(
        {
          process_alive: false,
          web_runtime: { install_state: 'ready', version: '1.42.5' },
          web_runtime_update_version: '1.42.6',
        },
        '',
        'web'
      )
    ).toEqual({
      label: '已安装',
      detail: '1.42.5',
      tone: 'good',
      update: '可更新至 1.42.6',
      action: 'preview.update',
    });
    const draftMissing = api.evaluatePreviewDraft(
      {
        process_alive: false,
        install_state: 'ready',
        web_runtime: { install_state: 'missing' },
        web_preview: {
          guest: { supported: true },
          player: { supported: true, project_id: 'p_alpha' },
        },
      },
      { target: 'web', authMode: 'guest' }
    );
    expect(draftMissing.needsInstall).toBe(true);
    expect(draftMissing.action).toBe('preview.install');
    expect(draftMissing.buttonLabel).toBe('安装并启动 Web 预览');
  });

  it('rebuilds settings page instead of hanging when re-entered mid-load', async () => {
    const resolvers: Array<(value: unknown) => void> = [];
    class WinterClock extends Date {
      static now() {
        return new Date(2027, 1, 28, 23, 59).getTime();
      }
    }
    const { api, context, fetch } = harness('', '?project=alpha', true, WinterClock);
    fetch.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvers.push(resolve);
        })
    );
    const byId = new Map<string, any>();
    const makeEl = (tag: string): any => {
      const el: any = {
        tagName: tag.toUpperCase(),
        children: [] as any[],
        dataset: {} as Record<string, string>,
        style: {},
        className: '',
        hidden: false,
        disabled: false,
        textContent: '',
        attributes: {} as Record<string, string>,
        setAttribute(k: string, v: string) {
          this.attributes[k] = v;
        },
        append(...items: any[]) {
          for (const item of items) {
            if (!item) continue;
            this.children.push(item);
            if (item.id) byId.set(item.id, item);
          }
        },
        replaceChildren(...items: any[]) {
          this.children = [];
          this.append(...items);
        },
        querySelectorAll: () => [],
        contains: () => false,
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
      };
      let _id = '';
      Object.defineProperty(el, 'id', {
        get: () => _id,
        set: (v: string) => {
          _id = v;
          if (v) byId.set(v, el);
        },
      });
      return el;
    };
    const view = makeEl('div');
    view.id = 'view';
    context.document.createElement = jest.fn((tag: string) => makeEl(tag)) as never;
    context.document.getElementById = jest.fn((id: string) => byId.get(id) ?? null) as never;

    api.setPage('settings');
    await api.renderSettingsPage();
    expect(resolvers).toHaveLength(1);

    // Re-click Settings while the first fetch is still pending (increments viewEpoch)
    api.bumpViewEpoch();
    await api.renderSettingsPage();
    expect(resolvers).toHaveLength(2);

    const payload = {
      schema: 2,
      scope: 'global',
      buildPreviewPreference: 'local_preview',
      canvasCreationPreference: 'canvas',
      uiWorkflowPreference: 'workbench_ui',
      autoOpenWorkbench: true,
      global: {
        buildPreviewPreference: 'local_preview',
        canvasCreationPreference: 'canvas',
        uiWorkflowPreference: 'workbench_ui',
        autoOpenWorkbench: true,
      },
      effective: {
        buildPreviewPreference: 'local_preview',
        canvasCreationPreference: 'canvas',
        uiWorkflowPreference: 'workbench_ui',
        autoOpenWorkbench: true,
      },
      project: {},
      overriddenKeys: [],
    };
    const okRes = () => ({
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => payload,
      text: async () => JSON.stringify(payload),
    });

    // Resolve stale first request, then active second request
    resolvers[0](okRes());
    await Promise.resolve();
    resolvers[1](okRes());
    await new Promise((r) => setTimeout(r, 0));

    const autoToggle = byId.get('workbench-auto-open');
    expect(autoToggle).toBeDefined();
    expect(autoToggle.disabled).toBe(false);
    expect(autoToggle.checked).toBe(true);
    const winter = byId.get('workbench-winter');
    expect(winter.checked).toBe(true);
    winter.nextElementSibling = {};
    winter.checked = false;
    winter.onchange();
    expect(context.localStorage.getItem('maker-canvas-winter-2026')).toBe('off');
  });

  it('defers build failure dialog while another modal is open and displays it after close', async () => {
    const { api, context } = harness();
    const elements = new Map<string, any>();
    context.document.getElementById = jest.fn((id: string) => {
      if (!elements.has(id)) {
        const listeners: Record<string, Array<() => void>> = {};
        const el: any = {
          id,
          open: false,
          hidden: false,
          checked: false,
          returnValue: 'cancel',
          textContent: '',
          className: '',
          children: [],
          showModal: jest.fn(() => {
            el.open = true;
          }),
          close: jest.fn(() => {
            el.open = false;
            const list = (listeners.close || []).splice(0);
            list.forEach((fn) => fn());
          }),
          addEventListener: jest.fn((type: string, fn: () => void) => {
            (listeners[type] = listeners[type] || []).push(fn);
          }),
          replaceChildren: jest.fn((...items: any[]) => {
            el.children = items;
          }),
        };
        elements.set(id, el);
      }
      return elements.get(id);
    }) as never;

    api.setup(
      [{ key: 'alpha', name: 'Alpha', path: '/alpha', projectid: 'p_alpha', valid: true }],
      { render: jest.fn(), refresh: jest.fn(), confirm: jest.fn() }
    );
    api.changeSelection('alpha');

    // Open an existing modal first
    const existing = api.openConsoleDialog({ title: '确认操作', message: '正在显示' });
    expect(elements.get('confirm').open).toBe(true);
    const callsWhileOpen = elements.get('confirm').showModal.mock.calls.length;

    // Build fails while the other dialog is open -> must defer, not drop
    api.showBuildFailureDialog({
      id: 'task-build-fail-1',
      projectKey: 'alpha',
      action: 'build',
      status: 'failed',
      error: 'Lua syntax error on line 42',
    });
    expect(elements.get('confirm').showModal).toHaveBeenCalledTimes(callsWhileOpen);

    // Close the existing modal -> deferred build failure dialog opens automatically
    elements.get('confirm').returnValue = 'cancel';
    elements.get('confirm').close();
    await existing;
    await new Promise((r) => setTimeout(r, 10));

    expect(elements.get('confirm').showModal).toHaveBeenCalledTimes(callsWhileOpen + 1);
    expect(elements.get('confirm-title').textContent).toBe('构建失败');

    // Closing the build failure dialog does NOT reopen the same task a second time
    elements.get('confirm').close();
    await new Promise((r) => setTimeout(r, 10));
    expect(elements.get('confirm').showModal).toHaveBeenCalledTimes(callsWhileOpen + 1);
  });
});
