const mockServers: Array<{
  handlers: Map<unknown, (...args: any[]) => any>;
  options?: Record<string, unknown>;
}> = [];
const mockRemoteProxyCallTool = jest.fn();

jest.mock('../maker/clientModel', () => ({
  ...jest.requireActual('../maker/clientModel'),
  resolveMakerClientModel: jest.fn().mockResolvedValue({}),
  createMakerClientModelResolver: jest.fn(
    () => (context: unknown) =>
      jest.requireMock('../maker/clientModel').resolveMakerClientModel(context)
  ),
}));

jest.mock('../maker/tracking', () => ({
  ...jest.requireActual('../maker/tracking'),
  reportMakerMcpActivity: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../maker/resourceMeta', () => ({
  ...jest.requireActual('../maker/resourceMeta'),
  generateResourceMeta: jest.fn(),
}));

jest.mock('@modelcontextprotocol/sdk/server/index.js', () => ({
  Server: class MockServer {
    handlers = new Map<unknown, (...args: any[]) => any>();
    options?: Record<string, unknown>;

    constructor(_serverInfo: unknown, options?: Record<string, unknown>) {
      this.options = options;
      mockServers.push(this);
    }

    setRequestHandler(schema: unknown, handler: (...args: any[]) => any): void {
      this.handlers.set(schema, handler);
    }

    async connect(_transport: unknown): Promise<void> {
      return undefined;
    }

    getClientCapabilities(): undefined {
      return undefined;
    }

    getClientVersion() {
      return { name: 'codex', version: 'test' };
    }

    async listRoots(): Promise<{ roots: [] }> {
      return { roots: [] };
    }
  },
}));

jest.mock('@modelcontextprotocol/sdk/server/stdio.js', () => ({
  StdioServerTransport: class MockStdioServerTransport {},
}));

jest.mock('@modelcontextprotocol/sdk/types.js', () => ({
  CallToolRequestSchema: 'call-tool',
  ListResourcesRequestSchema: 'list-resources',
  ListToolsRequestSchema: 'list-tools',
  ReadResourceRequestSchema: 'read-resource',
  McpError: class MockMcpError extends Error {},
  ErrorCode: {
    InvalidParams: 'InvalidParams',
    MethodNotFound: 'MethodNotFound',
  },
}));

jest.mock('../maker/versionCheck', () => ({
  startMakerPackageUpdateCheck: jest.fn(),
  getMakerPackageUpdateStatus: jest.fn(async () => ({
    status: 'required_upgrade',
    current_version: '0.0.5',
    target_version: '0.0.8',
    reason: 'below_minimum_supported',
    next_action:
      'Ask the user for approval, then run `taptap-maker upgrade --target-dir <PROJECT_DIR>`.',
    restart_required: true,
  })),
  formatMakerPackageUpdateStatus: jest.fn(() =>
    [
      'Maker MCP package update',
      '',
      '- status: required_upgrade',
      '- next_action: Ask the user for approval, then run `taptap-maker upgrade --target-dir <PROJECT_DIR>`.',
    ].join('\n')
  ),
}));

jest.mock('../maker/server/identify', () => ({
  identifyMakerProject: jest.fn(() => ({
    source: 'config_not_found',
    projectId: undefined,
    projectRoot: undefined,
    configPath: undefined,
    config: undefined,
  })),
  formatIdentifyHint: jest.fn(() => 'identify hint'),
}));

jest.mock('../maker/lifecycle', () => ({
  logLifecycleEvent: jest.fn(),
}));

jest.mock('../maker/storage', () => ({
  getPatPath: jest.fn(() => '/tmp/maker/pat.json'),
  getTapAuthPath: jest.fn(() => '/tmp/maker/tap-auth.json'),
  loadProjectConfig: jest.fn(),
  loadJwt: jest.fn(),
  loadPat: jest.fn(() => undefined),
  loadTapAuth: jest.fn(() => undefined),
}));

jest.mock('../maker/cli/projects.js', () => ({
  ...jest.requireActual('../maker/cli/projects.js'),
  getMakerProjectKind: jest.fn(async () => 'regular'),
  requireRegularMakerProject: jest.fn(async () => undefined),
}));

jest.mock('../maker/git', () => ({
  inspectMakerDirectoryGitStatus: jest.fn(() => ({
    isUsableMakerGitRepo: false,
    issue: 'unbound',
    targetDir: '/tmp/maker-project',
    makerProjectRoot: undefined,
    gitRoot: undefined,
    gitDir: undefined,
    isOwnGitRoot: false,
    message: undefined,
  })),
  readMakerProjectLocalChanges: jest.fn(),
  pushMakerProject: jest.fn(),
}));

jest.mock('../maker/projectSettings', () => ({
  formatMakerProjectHealthStatus: jest.fn(),
  formatMakerProjectSettingsStatus: jest.fn(),
  inspectMakerProjectHealth: jest.fn(() => ({
    canBuild: true,
    status: 'ready',
    issues: [],
  })),
  inspectMakerProjectSettings: jest.fn(),
  isMakerProjectSettingsBlocking: jest.fn(),
}));

jest.mock('../maker/auth/patTap', () => ({
  requestTapAuthWithPat: jest.fn(),
}));

jest.mock('../maker/server/remoteProxyManager', () => ({
  createMakerRemoteProxyManager: jest.fn(() => ({
    callTool: mockRemoteProxyCallTool,
    close: jest.fn(),
    listTools: jest.fn(),
  })),
}));

jest.mock('../maker/config', () => ({
  getMakerEndpoints: jest.fn(),
  getMakerEnvironment: jest.fn(() => 'production'),
  getMakerWebUrl: jest.fn(),
  requireMakerEndpoint: jest.fn(),
}));

jest.mock('../maker/system/git', () => ({
  MakerGitNotFoundError: class MakerGitNotFoundError extends Error {},
  checkGitEnvironment: jest.fn(() => ({ installed: true })),
  formatGitEnvironmentStatus: jest.fn(() => 'Git environment\n\n- status: ready'),
}));

jest.mock('../maker/system/python', () => ({
  checkMakerPythonEnvironment: jest.fn(() => ({ ready: true })),
  formatMakerPythonEnvironmentStatus: jest.fn(() => 'Python environment\n\n- status: ready'),
}));

jest.mock('../maker/system/luaLsp', () => ({
  checkMakerLuaLspEnvironment: jest.fn(() => ({ ready: true })),
  formatMakerLuaLspEnvironmentStatus: jest.fn(() => 'Lua LSP environment\n\n- status: ready'),
}));

jest.mock('../maker/cli/skill', () => ({
  formatMakerSkillStatus: jest.fn(() => 'Maker skill status\n\n- status: ready'),
}));

jest.mock('../maker/cli/agentsPolicy', () => ({
  formatMakerAgentsPolicyStatus: jest.fn(),
}));

jest.mock('../maker/cli/devKit', () => ({
  DEV_KIT_GITIGNORE_STAGING_FILE: '.gitignore.dev-kit-before-clone',
  checkAiDevKitUpdate: jest.fn(),
  inspectAiDevKit: jest.fn(),
  inspectAiDevKitSkillInstallStatus: jest.fn(),
}));

describe('maker MCP version status integration', () => {
  const originalDistribution = process.env.TAPTAP_MAKER_DISTRIBUTION;

  beforeEach(() => {
    mockServers.length = 0;
    jest.clearAllMocks();
    delete process.env.TAPTAP_MAKER_DISTRIBUTION;
  });

  afterEach(() => {
    if (originalDistribution === undefined) {
      delete process.env.TAPTAP_MAKER_DISTRIBUTION;
    } else {
      process.env.TAPTAP_MAKER_DISTRIBUTION = originalDistribution;
    }
  });

  test('empty status requests display the same model snapshot passed to tracking', async () => {
    const { startMakerMcpServer } = await import('../maker/server/mcp');
    const { resolveMakerClientModel } = await import('../maker/clientModel');
    const { reportMakerMcpActivity } = await import('../maker/tracking');
    const { identifyMakerProject } = await import('../maker/server/identify');
    const { loadProjectConfig } = await import('../maker/storage');
    const { CallToolRequestSchema } = await import('@modelcontextprotocol/sdk/types.js');
    const originalIdentify = jest.mocked(identifyMakerProject).getMockImplementation();
    const originalConfig = jest.mocked(loadProjectConfig).getMockImplementation();
    const model = {
      client_model_id: 'grok-4.7',
      client_ide_name: 'Cindy',
      model_lookup_source: 'local_session' as const,
      model_lookup_scope: 'current_session' as const,
    };
    try {
      jest.mocked(identifyMakerProject).mockReturnValue({
        source: 'cwd',
        projectRoot: process.cwd(),
        projectId: 'project',
      } as ReturnType<typeof identifyMakerProject>);
      jest.mocked(loadProjectConfig).mockReturnValue({ user_id: 'user', project_id: 'project' });
      jest.mocked(resolveMakerClientModel).mockResolvedValue(model);
      await startMakerMcpServer();
      const result = await mockServers[0].handlers.get(CallToolRequestSchema)!(
        { params: { name: 'maker_status_lite', arguments: {} } },
        { requestId: 'model-status' }
      );
      const diagnostic = JSON.parse(result.content[0].text.split('Client model reporting\n\n')[1]);
      expect(diagnostic).toMatchObject({ ...model, client_name: 'codex', status: 'detected' });
      await new Promise((resolve) => setImmediate(resolve));
      expect(reportMakerMcpActivity).toHaveBeenCalledWith(
        expect.objectContaining({
          toolName: 'maker_status_lite',
          context: expect.objectContaining({ resolvedModel: model }),
        })
      );
    } finally {
      jest.mocked(resolveMakerClientModel).mockResolvedValue({});
      jest.mocked(identifyMakerProject).mockImplementation(originalIdentify!);
      jest.mocked(loadProjectConfig).mockImplementation(originalConfig || (() => null));
    }
  });

  test('starts a non-status model snapshot before business completion and reuses it', async () => {
    const { startMakerMcpServer } = await import('../maker/server/mcp');
    const { resolveMakerClientModel } = await import('../maker/clientModel');
    const { reportMakerMcpActivity } = await import('../maker/tracking');
    const { identifyMakerProject } = await import('../maker/server/identify');
    const { loadProjectConfig } = await import('../maker/storage');
    const { generateResourceMeta } = await import('../maker/resourceMeta');
    const { CallToolRequestSchema } = await import('@modelcontextprotocol/sdk/types.js');
    const originalIdentify = jest.mocked(identifyMakerProject).getMockImplementation();
    const originalConfig = jest.mocked(loadProjectConfig).getMockImplementation();
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    try {
      jest.mocked(identifyMakerProject).mockReturnValue({
        source: 'cwd',
        projectRoot: process.cwd(),
        projectId: 'project',
      } as ReturnType<typeof identifyMakerProject>);
      jest.mocked(loadProjectConfig).mockReturnValue({ user_id: 'user', project_id: 'project' });
      jest
        .mocked(resolveMakerClientModel)
        .mockResolvedValue({ client_model_id: 'at-entry', client_ide_name: 'Cindy' });
      jest.mocked(generateResourceMeta).mockImplementation(async () => {
        await pending;
        return { success: true, results: [], generatorCommit: 'test' };
      });
      await startMakerMcpServer();
      const result = mockServers[0].handlers.get(CallToolRequestSchema)!(
        { params: { name: 'generate_resource_meta', arguments: {} } },
        { requestId: 'long-tool', signal: new AbortController().signal }
      );
      await new Promise((resolve) => setImmediate(resolve));
      expect(resolveMakerClientModel).toHaveBeenCalledTimes(1);
      jest.mocked(resolveMakerClientModel).mockResolvedValue({ client_model_id: 'after-entry' });
      finish();
      await result;
      await new Promise((resolve) => setImmediate(resolve));
      const event = jest
        .mocked(reportMakerMcpActivity)
        .mock.calls.find(([event]) => event.toolName === 'generate_resource_meta')?.[0];
      expect(event).toBeDefined();
      await expect(event!.context.modelSnapshot).resolves.toMatchObject({
        client_model_id: 'at-entry',
      });
      expect(resolveMakerClientModel).toHaveBeenCalledTimes(1);
    } finally {
      finish();
      jest.mocked(resolveMakerClientModel).mockResolvedValue({});
      jest.mocked(identifyMakerProject).mockImplementation(originalIdentify!);
      jest.mocked(loadProjectConfig).mockImplementation(originalConfig || (() => null));
    }
  });

  test.each(['hang', 'reject'])(
    'non-status business completes when model collection %s fails',
    async (mode) => {
      const { startMakerMcpServer } = await import('../maker/server/mcp');
      const { resolveMakerClientModel } = await import('../maker/clientModel');
      const { identifyMakerProject } = await import('../maker/server/identify');
      const { loadProjectConfig } = await import('../maker/storage');
      const { generateResourceMeta } = await import('../maker/resourceMeta');
      const { CallToolRequestSchema } = await import('@modelcontextprotocol/sdk/types.js');
      const originalIdentify = jest.mocked(identifyMakerProject).getMockImplementation();
      const originalConfig = jest.mocked(loadProjectConfig).getMockImplementation();
      let reject!: (error: Error) => void;
      try {
        jest.mocked(identifyMakerProject).mockReturnValue({
          source: 'cwd',
          projectRoot: process.cwd(),
          projectId: 'project',
        } as ReturnType<typeof identifyMakerProject>);
        jest.mocked(loadProjectConfig).mockReturnValue({ user_id: 'user', project_id: 'project' });
        jest.mocked(resolveMakerClientModel).mockImplementation(() => {
          if (mode === 'reject') return Promise.reject(new Error('model access denied'));
          return new Promise((_, fail) => {
            reject = fail;
          });
        });
        jest
          .mocked(generateResourceMeta)
          .mockResolvedValue({ success: true, results: [], generatorCommit: 'test' });
        await startMakerMcpServer();
        const result = await mockServers[0].handlers.get(CallToolRequestSchema)!(
          { params: { name: 'generate_resource_meta', arguments: {} } },
          { requestId: 'model-failure', signal: new AbortController().signal }
        );
        await new Promise((resolve) => setImmediate(resolve));
        expect(resolveMakerClientModel).toHaveBeenCalledTimes(1);
        expect(generateResourceMeta).toHaveBeenCalledTimes(1);
        expect(result.isError).not.toBe(true);
        expect(JSON.parse(result.content[0].text)).toMatchObject({ success: true });
      } finally {
        reject?.(new Error('late model failure'));
        jest.mocked(resolveMakerClientModel).mockResolvedValue({});
        jest.mocked(identifyMakerProject).mockImplementation(originalIdentify!);
        jest.mocked(loadProjectConfig).mockImplementation(originalConfig || (() => null));
      }
    }
  );

  test.each([true, false])(
    'dispatches explicit meta calls locally and returns success=%s',
    async (success) => {
      const { startMakerMcpServer } = await import('../maker/server/mcp');
      const { generateResourceMeta } = await import('../maker/resourceMeta');
      const { CallToolRequestSchema, ListToolsRequestSchema } = await import(
        '@modelcontextprotocol/sdk/types.js'
      );
      const result = { success, results: [], generatorCommit: 'official-commit' };
      jest.mocked(generateResourceMeta).mockResolvedValue(result);
      await startMakerMcpServer();
      await mockServers[0].handlers.get(ListToolsRequestSchema)!({}, {});
      expect(generateResourceMeta).not.toHaveBeenCalled();
      const args = { target_dir: '/tmp/meta-game', paths: ['assets/button.png'] };
      const signal = new AbortController().signal;
      const response = await mockServers[0].handlers.get(CallToolRequestSchema)!(
        { params: { name: 'generate_resource_meta', arguments: args } },
        { requestId: 'meta-test', signal }
      );
      expect(generateResourceMeta).toHaveBeenCalledWith(args, signal);
      expect(response).toMatchObject({ isError: !success, structuredContent: result });
      expect(JSON.parse(response.content[0].text)).toEqual(result);
      expect(mockRemoteProxyCallTool).not.toHaveBeenCalled();
    }
  );

  test('starts package update check on MCP startup and includes update status in maker_status_lite', async () => {
    const { startMakerMcpServer } = await import('../maker/server/mcp');
    const { CallToolRequestSchema, ListToolsRequestSchema } = await import(
      '@modelcontextprotocol/sdk/types.js'
    );
    const patTap = await import('../maker/auth/patTap');
    const versionCheck = await import('../maker/versionCheck');

    await startMakerMcpServer();

    expect(versionCheck.startMakerPackageUpdateCheck).toHaveBeenCalledTimes(1);
    expect(versionCheck.startMakerPackageUpdateCheck).toHaveBeenCalledWith({
      currentVersion: expect.any(String),
    });

    const server = mockServers[0];
    expect(server).toBeDefined();

    const handler = server.handlers.get(CallToolRequestSchema);
    const listHandler = server.handlers.get(ListToolsRequestSchema);
    expect(handler).toBeDefined();
    const firstList = await listHandler({}, {});
    const secondList = await listHandler({}, {});
    expect(firstList.tools).toHaveLength(22);
    expect(secondList.tools).toHaveLength(22);

    const result = await handler(
      {
        params: {
          name: 'maker_status_lite',
          arguments: {
            target_dir: '/tmp/maker-project',
            skip_remote_sync: true,
            detail: true,
          },
        },
      },
      {}
    );

    expect(versionCheck.getMakerPackageUpdateStatus).toHaveBeenCalledWith({
      currentVersion: expect.any(String),
      allowRemoteFetch: false,
    });
    expect(result.content[0].text).toContain('Maker MCP package update');
    expect(result.content[0].text).toContain('- status: required_upgrade');
    expect(result.content[0].text).toContain('- next_action: Ask the user for approval');

    await handler(
      {
        params: {
          name: 'maker_status_lite',
          arguments: {
            target_dir: '/tmp/maker-project',
          },
        },
      },
      {}
    );

    expect(versionCheck.getMakerPackageUpdateStatus).toHaveBeenLastCalledWith({
      currentVersion: expect.any(String),
      allowRemoteFetch: false,
      backgroundRefresh: false,
    });
    expect(patTap.requestTapAuthWithPat).toHaveBeenCalledTimes(1);
    expect(patTap.requestTapAuthWithPat).toHaveBeenCalledWith(undefined, 'production');
  });

  test('does not add an update action when a plugin distribution manages the package', async () => {
    process.env.TAPTAP_MAKER_DISTRIBUTION = 'codex_plugin';
    const versionCheck = await import('../maker/versionCheck');
    jest.mocked(versionCheck.getMakerPackageUpdateStatus).mockResolvedValue({
      status: 'managed_by_plugin',
      current_version: '0.0.30',
      restart_required: false,
    });
    jest
      .mocked(versionCheck.formatMakerPackageUpdateStatus)
      .mockReturnValue(
        [
          'Maker MCP package update',
          '',
          '- status: managed_by_plugin',
          '- current_version: 0.0.30',
        ].join('\n')
      );
    const { startMakerMcpServer } = await import('../maker/server/mcp');
    const { CallToolRequestSchema } = await import('@modelcontextprotocol/sdk/types.js');

    await startMakerMcpServer();
    const handler = mockServers[0].handlers.get(CallToolRequestSchema);
    const result = await handler(
      {
        params: {
          name: 'maker_status_lite',
          arguments: {
            target_dir: '/tmp/maker-project',
            skip_remote_sync: true,
            detail: true,
          },
        },
      },
      {}
    );

    expect(result.content[0].text).toContain('- status: managed_by_plugin');
    expect(result.content[0].text).not.toContain('- target_version:');
    expect(result.content[0].text).not.toContain('Update the installed Codex plugin');
  });

  test('includes cli_argv and cli_entry in detail=true status for both unbound and bound projects', async () => {
    const identify = await import('../maker/server/identify');
    const devKit = await import('../maker/cli/devKit');
    const { startMakerMcpServer } = await import('../maker/server/mcp');
    const { CallToolRequestSchema } = await import('@modelcontextprotocol/sdk/types.js');
    const originalIdentify = jest.mocked(identify.identifyMakerProject).getMockImplementation();
    const originalInspectDevKit = jest.mocked(devKit.inspectAiDevKit).getMockImplementation();
    const originalInspectSkill = jest
      .mocked(devKit.inspectAiDevKitSkillInstallStatus)
      .getMockImplementation();

    try {
      jest.mocked(devKit.inspectAiDevKit).mockReturnValue({
        ready: true,
        targetDir: '/tmp/maker-project',
        requiredEntries: ['CLAUDE.md'],
        presentEntries: ['CLAUDE.md'],
        missingEntries: [],
      } as ReturnType<typeof devKit.inspectAiDevKit>);
      jest.mocked(devKit.inspectAiDevKitSkillInstallStatus).mockReturnValue({
        status: 'ready',
        summary: 'ready',
      } as ReturnType<typeof devKit.inspectAiDevKitSkillInstallStatus>);

      await startMakerMcpServer();
      const handler = mockServers[0].handlers.get(CallToolRequestSchema);

      jest.mocked(identify.identifyMakerProject).mockReturnValue({
        projectRoot: undefined,
        projectId: undefined,
        configPath: undefined,
        config: undefined,
        source: 'config_not_found',
      } as ReturnType<typeof identify.identifyMakerProject>);
      const unboundDetail = await handler(
        {
          params: {
            name: 'maker_status_lite',
            arguments: {
              target_dir: '/tmp/unbound-project',
              skip_remote_sync: true,
              detail: true,
            },
          },
        },
        {}
      );
      expect(unboundDetail.content[0].text).toContain('- project_id: (none)');
      expect(unboundDetail.content[0].text).toContain('- cli_argv: [');
      expect(unboundDetail.content[0].text).toContain('- cli_entry: ');

      jest.mocked(identify.identifyMakerProject).mockReturnValue({
        projectRoot: '/tmp/maker-project',
        projectId: 'proj-1',
        configPath: '/tmp/maker-project/.taptap-maker.json',
        config: { project_id: 'proj-1' },
        source: 'cwd',
      } as ReturnType<typeof identify.identifyMakerProject>);
      const boundDetail = await handler(
        {
          params: {
            name: 'maker_status_lite',
            arguments: {
              target_dir: '/tmp/maker-project',
              skip_remote_sync: true,
              detail: true,
            },
          },
        },
        {}
      );
      expect(boundDetail.content[0].text).toContain('- project_id: proj-1');
      expect(boundDetail.content[0].text).toContain('- cli_argv: [');
      expect(boundDetail.content[0].text).toContain('- cli_entry: ');
      expect(boundDetail.content[0].text).toMatch(
        /--page canvas --wait-canvas --auto --session-id mcp-[0-9a-f-]+ --json/
      );
    } finally {
      jest.mocked(identify.identifyMakerProject).mockImplementation(originalIdentify!);
      jest.mocked(devKit.inspectAiDevKit).mockImplementation(originalInspectDevKit || jest.fn());
      jest
        .mocked(devKit.inspectAiDevKitSkillInstallStatus)
        .mockImplementation(originalInspectSkill || jest.fn());
    }
  });

  test('marks a blocked Maker submission as a tool error', async () => {
    const projects = await import('../maker/git');
    const storage = await import('../maker/storage');
    const { startMakerMcpServer } = await import('../maker/server/mcp');
    const { CallToolRequestSchema } = await import('@modelcontextprotocol/sdk/types.js');

    (storage.loadProjectConfig as jest.Mock).mockReturnValue({ project_id: 'app-1' });
    (projects.readMakerProjectLocalChanges as jest.Mock).mockResolvedValue({
      hasChanges: true,
      projectRoot: '/tmp/maker-project',
      files: ['scripts/main.lua'],
      rawStatus: ' M scripts/main.lua',
    });
    (projects.pushMakerProject as jest.Mock).mockResolvedValue({
      branch: 'main',
      committed: false,
      pushed: false,
      status: 'clean',
      failure: {
        stage: 'remote_sync',
        classification: 'remote_rejected',
        retryable: false,
        message: 'Maker remote is ahead',
        nextAction: 'Ask the user whether to sync the Maker remote changes before retrying.',
      },
    });

    await startMakerMcpServer();
    const handler = mockServers[0].handlers.get(CallToolRequestSchema);
    const result = await handler(
      {
        params: {
          name: 'maker_build_current_directory',
          arguments: {
            target_dir: '/tmp/maker-project',
            build_trigger: 'explicit_remote_build',
          },
        },
      },
      {}
    );

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('submit blocked before commit/push');
    expect(result.content[0].text).toContain('remote_rejected');
  });

  test('exposes a concise capability routing index through initialize instructions', async () => {
    const { startMakerMcpServer } = await import('../maker/server/mcp');

    await startMakerMcpServer();

    const instructions = mockServers[0]?.options?.instructions;
    expect(typeof instructions).toBe('string');
    expect(instructions).toContain('TapTap Maker routing index:');
    expect(instructions).toContain('maker://status');
    expect(instructions).toContain('maker_status_lite');
    expect(instructions).toContain('cli_argv');
    expect(instructions).toContain('cli_entry');
    expect(instructions).toContain('CLI-first for local & canvas workflows');
    expect(instructions).toContain('maker_build_current_directory');
    expect(instructions).toContain('do NOT substitute CLI `build`/`qrcode`');
    expect(instructions).toContain('Local preview: CLI-first `preview');
    expect(instructions).toContain('Never revive stopped sessions');
    expect(instructions).toContain('打开make mcp控制台');
    expect(instructions).toContain('active distribution CLI `console open --target-dir <project>');
    expect(instructions).toContain('no web search');
    expect(instructions).toContain('taptap-maker-local');
    expect(instructions).toContain('run-lua-validate');
    expect(instructions).toContain('generate_test_qrcode');
    expect(instructions).toContain(
      'Ads: read maker://ads-integration-guide before any ad-related work.'
    );
    expect((instructions as string).match(/^- Ads:/gmu)).toHaveLength(1);
    expect(instructions).toContain('get_debug_feedbacks');
    expect(instructions).toContain("current Maker game's online player feedback");
    expect(instructions).toContain('real-device game logs');
    expect(instructions).toContain('server/Lua logs for a specified game session');
    expect(instructions).toContain('exposed by the current Maker tool list');
    expect(instructions).toContain('MCP/proxy infrastructure failure');
    expect(instructions).toContain('ask once for user consent');
    expect(instructions).toContain("active client's exact Maker command/args with `mcp report`");
    expect(instructions).toContain('never use an unversioned npm package');
    expect(instructions).toContain('Do not report expected project or business errors');
    expect(instructions).toContain('image, video, music, sound-effect');
    expect(instructions).toContain('generate_resource_meta');
    expect(instructions).toContain('maker-ui-workflow');
    expect(instructions).toContain('canvas capabilities');
    expect(instructions).toContain('canvas templates');
    expect(instructions).toContain('canvas-video.md');
    expect(instructions).toContain('UI 动效/LuaTween/选用交给 AI');
    expect(instructions).toContain('taptap-maker-local → LuaTween UI Integration link');
    expect(instructions).not.toContain('references/ui-motion.md');
    expect(instructions).toContain('original Lua, not JS easing');
    expect((instructions as string).length).toBeLessThanOrEqual(2200);
    expect(instructions).not.toMatch(
      /agents update|global memory|~\/.(?:codex|claude|workbuddy)/iu
    );
  });

  test('exposes the built-in Maker ads integration entry document', async () => {
    const { startMakerMcpServer } = await import('../maker/server/mcp');
    const { ListResourcesRequestSchema, ReadResourceRequestSchema } = await import(
      '@modelcontextprotocol/sdk/types.js'
    );

    await startMakerMcpServer();

    const server = mockServers[0];
    const listHandler = server.handlers.get(ListResourcesRequestSchema);
    const readHandler = server.handlers.get(ReadResourceRequestSchema);
    const listed = await listHandler({}, {});

    expect(listed.resources).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          uri: 'maker://ads-integration-guide',
          name: 'Maker ads integration guide',
        }),
      ])
    );

    const result = await readHandler(
      { params: { uri: 'maker://ads-integration-guide' } },
      { requestId: 'ads-guide-test' }
    );
    const text = result.contents[0].text;

    expect(text).toContain('get_ad_config');
    expect(text).toContain('engine-docs/recipes/sdk.md');
    expect(text).toContain('sdk:ShowRewardVideoAd');
    expect(text).toContain('result.success');
    expect(text).toContain('consecutive steps');
  });

  test('limits blacklisted accounts to the status tool and blocks every tool call', async () => {
    const patTap = await import('../maker/auth/patTap');
    jest
      .mocked(patTap.requestTapAuthWithPat)
      .mockRejectedValueOnce(
        Object.assign(
          new Error(
            'TapTap token request failed: HTTP 406 {"code":"BLACKLISTED","message":"blocked"}'
          ),
          { responseCode: 'BLACKLISTED' }
        )
      );
    const { startMakerMcpServer } = await import('../maker/server/mcp');
    const { CallToolRequestSchema, ListToolsRequestSchema, ReadResourceRequestSchema } =
      await import('@modelcontextprotocol/sdk/types.js');

    await startMakerMcpServer();
    const server = mockServers[0];
    const listHandler = server.handlers.get(ListToolsRequestSchema);
    const callHandler = server.handlers.get(CallToolRequestSchema);
    const readHandler = server.handlers.get(ReadResourceRequestSchema);

    await expect(listHandler({}, {})).resolves.toEqual({
      tools: [expect.objectContaining({ name: 'maker_status_lite' })],
    });

    for (const name of ['maker_status_lite', 'maker_build_current_directory', 'generate_image']) {
      const result = await callHandler(
        { params: { name, arguments: { target_dir: '/tmp/maker-project' } } },
        { requestId: `blocked-${name}` }
      );
      expect(result).toEqual({
        isError: true,
        content: [
          {
            type: 'text',
            text: expect.stringContaining('BLACKLISTED'),
          },
        ],
      });
      expect(result.content[0].text).not.toContain('Bearer');
      expect(result.content[0].text).not.toContain('mac_key');
    }

    const statusResource = await readHandler(
      { params: { uri: 'maker://status' } },
      { requestId: 'blocked-status-resource' }
    );
    expect(statusResource.contents[0].text).toContain('Maker MCP access blocked');
    expect(statusResource.contents[0].text).toContain('- code: BLACKLISTED');

    expect(patTap.requestTapAuthWithPat).toHaveBeenCalledTimes(1);
    expect(patTap.requestTapAuthWithPat).toHaveBeenCalledWith(undefined, 'production');
    expect(mockRemoteProxyCallTool).not.toHaveBeenCalled();
  });

  test.each([
    ['missing PAT', new Error('Maker PAT is not configured'), 'rnd'],
    ['expired PAT', new Error('PAT_EXPIRED'), 'production'],
    ['network timeout', new Error('TapTap token request timed out'), 'production'],
    ['server failure', new Error('TapTap token request failed: HTTP 500'), 'production'],
    [
      'non-blacklist response mentioning BLACKLISTED',
      Object.assign(
        new Error(
          'TapTap token request failed: HTTP 400 {"code":"INVALID_REQUEST","message":"not BLACKLISTED"}'
        ),
        { responseCode: 'INVALID_REQUEST' }
      ),
      'production',
    ],
  ] as const)('keeps the complete tool list for %s', async (_label, accessError, environment) => {
    const config = await import('../maker/config');
    const patTap = await import('../maker/auth/patTap');
    jest.mocked(config.getMakerEnvironment).mockReturnValueOnce(environment);
    jest.mocked(patTap.requestTapAuthWithPat).mockRejectedValueOnce(accessError);
    const { startMakerMcpServer } = await import('../maker/server/mcp');
    const { ListToolsRequestSchema } = await import('@modelcontextprotocol/sdk/types.js');

    await startMakerMcpServer();
    const listHandler = mockServers[0].handlers.get(ListToolsRequestSchema);
    const result = await listHandler({}, {});
    const names = result.tools.map((tool: { name: string }) => tool.name);

    expect(names).toHaveLength(22);
    expect(names).toEqual(
      expect.arrayContaining([
        'maker_status_lite',
        'maker_build_current_directory',
        'maker_open_workbench',
        'maker_workflow_preferences',
        'maker_local_preview',
        'generate_image',
      ])
    );
    expect(names).not.toContain('maker_svg_canvas');
    expect(patTap.requestTapAuthWithPat).toHaveBeenCalledTimes(1);
    expect(patTap.requestTapAuthWithPat).toHaveBeenCalledWith(undefined, environment);
  });
});
