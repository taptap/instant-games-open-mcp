/**
 * User-facing TapTap Maker CLI commands.
 */

import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { pathToFileURL } from 'node:url';
import {
  getMakerEnvironment,
  setMakerEnvironmentOverride,
  type MakerEnvironment,
} from '../config.js';
import { loginWithCliAuthCode } from '../auth/cliLogin.js';
import { requestTapAuthWithPat } from '../auth/patTap.js';
import { saveManualMakerPat } from '../auth/pat.js';
import {
  getMakerHome,
  getPatPath,
  getTapAuthPath,
  loadPat,
  loadProjectConfig,
  loadTapAuth,
  saveProjectConfig,
} from '../storage.js';
import { identifyMakerProject } from '../server/identify.js';
import { registerMakerProject } from '../projectRegistry.js';
import {
  createRemoteRuntimeLogClient,
  createRemoteProxyContext,
  stopExistingRuntimeLogWatcher,
} from '../server/mcp.js';
import { MAKER_TOOL_CALL_TIMEOUT_MS } from '../proxyPolicy.js';
import { DEFAULT_RUNTIME_LOG_TOPICS, watchRuntimeLogs } from '../server/runtimeLogs.js';
import { runPreviewCli } from './preview.js';
import { openWorkbench, runConsoleCli } from '../console/cli.js';
import {
  WORKFLOW_PREFERENCE_KEYS,
  defaultWorkbenchSettingsPath,
  isWorkflowPreferenceKey,
  readWorkbenchSettings,
  saveWorkbenchSettings,
  type WorkflowPreferenceKey,
} from '../console/workbenchState.js';
import { runCanvasCli } from '../canvas/cli.js';
import { runProjectCheckCli } from '../projectCheck/cli.js';
import { runUiCli } from '../uiEditor/cli.js';
import { runSvgCli } from '../svgEditor/cli.js';
import { runBuildCli } from './build.js';
import { runQrcodeCli } from './qrcode.js';
import { runImageCli } from './image.js';
import { createMakerProject, listMakerProjects } from './projects.js';
import {
  CLOUD_PRE_PULL_COMMIT_MESSAGE,
  CloudGitError,
  cloneMakerProject,
  commitCloudGit,
  formatCloudStatusFile,
  getCloudGitDiff,
  inspectCloudWorkspaceBeforePull,
  isUntrackedCloudFile,
  parseCloudChangesPolicy,
  type CloudChangesPolicy,
  type CloudWorkspacePrecheck,
  type MakerProjectProgress,
} from '../git/index.js';
import { runGitCli } from './git.js';
import { sanitizeDiagnosticValue } from '../server/diagnosticRedaction.js';
import { printMakerCliHelp } from './help.js';
import type { MakerProjectSummary } from '../types.js';
import {
  checkAiDevKitUpdate,
  DEV_KIT_GITIGNORE_STAGING_FILE,
  finalizeStagedDevKitGitignore,
  inspectAiDevKit,
  installAiDevKit,
  installAiDevKitSkills,
  listPresentDevKitManagedEntries,
  writeDevKitStagedGitignore,
  type AiDevKitSkillInstallerStart,
} from './devKit.js';
import {
  formatMakerAgentsPolicyStatus,
  inspectMakerAgentsPolicy,
  updateMakerAgentsPolicy,
} from './agentsPolicy.js';
import {
  MakerGitNotFoundError,
  checkGitEnvironment,
  ensureGitAvailable,
  formatGitEnvironmentStatus,
} from '../system/git.js';
import {
  checkMakerPythonEnvironment,
  formatMakerPythonEnvironmentStatus,
  setupMakerPythonEnvironment,
} from '../system/python.js';
import {
  checkMakerLuaLspEnvironment,
  formatMakerLuaLspEnvironmentStatus,
  setupMakerLuaLspEnvironment,
} from '../system/luaLsp.js';
import { formatMakerSkillStatus } from './skill.js';
import { formatMakerPackageUpdateStatus, getMakerPackageUpdateStatus } from '../versionCheck.js';
import {
  formatMakerPluginUpdateAction,
  resolveMakerPluginDistribution,
} from '../pluginDistribution.js';
import {
  formatMakerProjectInitializationStatus,
  inspectMakerProjectInitialization,
} from '../projectInitialization.js';
import {
  formatMakerProjectSettingsStatus,
  inspectMakerProjectSettings,
} from '../projectSettings.js';
import {
  materializeMakerSelfLauncher,
  resolveMakerPackageSpec,
  resolveMakerMcpLauncher,
  verifyMakerMcpLauncher,
  type MakerMcpLauncher,
  type MakerMcpLauncherVerification,
} from './mcpLauncher.js';
import {
  buildMakerMcpIssue,
  collectMakerMcpIssueDiagnostics,
  parseMakerMcpReportContext,
  resolveMakerMcpReportRuntime,
  submitMakerMcpIssue,
  validateMakerMcpReportContext,
} from './mcpIssueReport.js';
import {
  createDshMakerPluginConfig,
  getDshHome,
  getDshMcpInstallPaths,
  mergeDshMakerMcpConfig,
} from './dshMcpConfig.js';
import {
  inspectCodexLegacyMakerMcp,
  inspectWorkBuddyLegacyMakerMcp,
  migrateCodexLegacyMakerMcp,
  migrateWorkBuddyLegacyMakerMcp,
  restoreCodexLegacyMakerMcp,
  restoreWorkBuddyLegacyMakerMcp,
  type CodexLegacyMakerMcpMigrationResult,
  type WorkBuddyLegacyMakerMcpMigrationResult,
} from './pluginMigration.js';
import {
  inspectDshLegacyMakerMcp,
  migrateDshLegacyMakerMcp,
  restoreDshLegacyMakerMcp,
  type DshLegacyMakerMcpMigrationResult,
} from './dshPluginMigration.js';
import { writeConfigWithTapTapBackupIfChanged } from './configWrite.js';
import { syncWorkBuddyProjectSkills } from './workBuddyProjectSkills.js';
import { pullMakerUserSkills } from './userSkills.js';
import {
  escapeTomlString,
  findCodexMcpTableDuplicates,
  removeCodexMcpTables,
} from './codexMcpConfig.js';

declare const __MAKER_VERSION__: string | undefined;
declare const __MAKER_BUNDLE_URL__: string | undefined;
const VERSION = typeof __MAKER_VERSION__ !== 'undefined' ? __MAKER_VERSION__ : 'dev';

const DEFAULT_MCP_NAME = 'taptap-maker';
const MAKER_NPM_PACKAGE = '@taptap/maker';
const TWO_PART_COMMANDS = new Set([
  'project-check',
  'image',
  'ui',
  'svg',
  'canvas',
  'console',
  'settings',
  'preview',
  'pat',
  'mcp',
  'dev-kit',
  'logs',
  'python',
  'lua-lsp',
  'agents',
  'plugin',
  'user-skills',
  'git',
]);
const BOOLEAN_OPTIONS = new Set([
  'component_preview',
  'standalone',
  'bind_stage',
  'clear_spec',
  'create_canvas',
  'placeholder',
  'empty',
  'complete_placeholder',
  'cancel_placeholder',
  'raw_items',
  'unlock',
  'clear_pivot',
  'force',
  'transparent',
  'dry_run',
  'overwrite',
  'saved',
  'with_lines',
  'allow_paid',
  'new_version',
  'no_meta',
  'no_open',
  'auto',
  'force_open',
  'wait_canvas',
  'open_workbench',
  'json',
  'skip_confirm',
  'skip_mcp_install',
  'pat_stdin',
  'pat_from_stdin',
  'reset',
  'all',
  'staged',
  'create',
  'consent',
  'confirm',
  'confirmed_build',
  'network',
  'context_stdin',
  'tail',
  'update',
  'player',
  'web',
  'legacy_wmi',
  'nosound',
  'clear',
  'nvg',
  'visible_only',
  'h',
  'help',
]);
const PAT_ARG_WARNING =
  'Warning: passing Maker PAT via command-line arguments exposes it via ps/shell history; prefer the interactive prompt or --pat-stdin.\n';

type ParsedArgs = {
  command: string[];
  options: Record<string, string | boolean>;
  positionals: string[];
};

type CliContext = {
  json: boolean;
};

type MakerOrphanProcess = {
  pid: string;
  ppid: string;
  cpu: string;
  elapsed: string;
  command: string;
};

type MakerOrphanProcessCheck = {
  status: 'ok' | 'not_supported_on_windows' | 'check_failed';
  processes: MakerOrphanProcess[];
};

type MakerDoctorExecutionContext = {
  active_client_session: 'not_checked';
  tools_visibility: 'not_checked';
  target_dir?: string;
  doctor_cwd: string;
  doctor_cwd_alignment: 'same_project' | 'different_from_target' | 'not_bound';
};

type WorkBuddyConnectorState = {
  account_id: string;
  path: string;
  enabled: boolean;
  ever_connected: boolean;
  user_disabled: boolean;
};

type WorkBuddyTrustInspection = {
  status: 'trusted' | 'pending' | 'not_found';
  mcp_name: string;
  workbuddy_home: string;
  connectors_dir: string;
  state_files: string[];
  accounts: WorkBuddyConnectorState[];
};

type ConfigWriteResult = {
  changed: boolean;
  backupPath?: string;
  rewroteJsonc?: boolean;
};

type McpInstallResult = {
  ide: string;
  ok: boolean;
  message: string;
  path?: string;
  changed?: boolean;
  backupPath?: string;
  launcher_kind?: MakerMcpLauncher['kind'];
  verified?: boolean;
};

type McpInstallOptions = {
  env: MakerEnvironment;
  mcpName: string;
  launcher: MakerMcpLauncher;
  clientIde?: string;
  disabled?: boolean;
  launcherEnv?: Record<string, string>;
};

type PreparedMcpLauncher =
  | {
      ok: true;
      launcher: MakerMcpLauncher;
      verification: MakerMcpLauncherVerification;
      launcherEnv?: Record<string, string>;
    }
  | McpLauncherFailure;

type McpLauncherFailure = {
  ok: false;
  stage: 'resolve' | MakerMcpLauncherVerification['stage'];
  launcher_kind?: MakerMcpLauncher['kind'];
  command?: string;
  failure_type: string;
  error: string;
  stderr?: string;
  tools: string[];
  explanation?: string;
  next_steps?: string[];
};

export async function runMakerCli(argv: string[]): Promise<void> {
  const parsed = parseArgs(argv);
  setMakerEnvironmentOverride(makerEnvOption(parsed));
  const ctx = { json: Boolean(parsed.options.json) };
  const [command, subcommand] = parsed.command;

  if (!command || command === 'help' || command === '--help' || command === '-h') {
    printMakerCliHelp();
    return;
  }

  // `--help`/`-h` after a subcommand (e.g. `taptap-maker init --help`) must print help
  // and exit. It must NEVER fall through into the real command: init is interactive and
  // a help-seeking invocation left running can hang forever on prompts.
  if (parsed.options.help || parsed.options.h) {
    printMakerCliHelp();
    return;
  }
  if (
    parsed.options.dry_run !== undefined &&
    !(command === 'ui' && (subcommand === 'create' || subcommand === 'patch'))
  )
    throw new Error('--dry-run 仅支持 ui create 和 ui patch；当前命令未执行。');

  if (command === 'init') {
    await runInit(parsed, ctx);
    return;
  }

  if (command === 'project-check') {
    await runProjectCheckCli(subcommand, parsed.options, parsed.positionals);
    return;
  }

  if (command === 'image') {
    await runImageCli(subcommand, parsed.options, parsed.positionals);
    return;
  }

  if (command === 'preview') {
    await runPreviewCli(subcommand, parsed.options, parsed.positionals);
    return;
  }

  if (command === 'console') {
    await runConsoleCli(subcommand, parsed.options);
    return;
  }

  if (command === 'settings') {
    runSettingsCli(subcommand, parsed, ctx);
    return;
  }

  if (command === 'canvas') {
    await runCanvasCli(subcommand, parsed.options, parsed.positionals);
    return;
  }

  if (command === 'ui') {
    await runUiCli(subcommand, parsed.options, parsed.positionals);
    return;
  }

  if (command === 'svg') {
    await runSvgCli(subcommand, parsed.options, parsed.positionals);
    return;
  }

  if (command === 'build') {
    await runBuildCli(parsed.options);
    return;
  }

  if (command === 'qrcode') {
    await runQrcodeCli(parsed.options);
    return;
  }
  if (command === 'git') {
    await runGitCli(subcommand, parsed.options, parsed.positionals);
    return;
  }

  if (command === 'doctor') {
    await runDoctor(parsed, ctx);
    return;
  }

  if (command === 'apps') {
    await runApps(parsed, ctx);
    return;
  }

  if (command === 'login') {
    await runLogin(parsed, ctx);
    return;
  }

  if (command === 'pat' && subcommand === 'set') {
    await runPatSet(parsed, ctx);
    return;
  }

  if (command === 'install') {
    await runMcpInstall(parsed, ctx);
    return;
  }

  if (command === 'mcp' && subcommand === 'install') {
    await runMcpInstall(parsed, ctx);
    return;
  }

  if (command === 'mcp' && subcommand === 'verify') {
    await runMcpVerify(parsed, ctx);
    return;
  }

  if (command === 'mcp' && subcommand === 'report') {
    await runMcpReport(parsed, ctx);
    return;
  }

  if (command === 'agents' && subcommand === 'update') {
    await runAgentsUpdate(parsed, ctx);
    return;
  }

  if (command === 'plugin') {
    runPluginLifecycle(parsed, ctx);
    return;
  }

  if (command === 'upgrade') {
    await runUpgrade(parsed, ctx);
    return;
  }

  if (command === 'dev-kit' && subcommand === 'update') {
    await runDevKitUpdate(parsed, ctx);
    return;
  }

  if (command === 'user-skills' && subcommand === 'pull') {
    await runUserSkillsPull(parsed, ctx);
    return;
  }

  if (command === 'logs' && subcommand === 'watch') {
    await runLogsWatch(parsed, ctx);
    return;
  }

  if (command === 'python') {
    await runPython(parsed, ctx);
    return;
  }

  if (command === 'lua-lsp') {
    await runLuaLsp(parsed, ctx);
    return;
  }

  throw new Error(`Unknown taptap-maker command: ${formatUnknownCommand(parsed.command)}`);
}

function runPluginLifecycle(parsed: ParsedArgs, ctx: CliContext): void {
  const subcommand = parsed.command[1];
  const client = stringOption(parsed, 'client') || 'codex';
  if (client !== 'codex' && client !== 'workbuddy' && client !== 'dsh') {
    throw new Error(
      `Unsupported Maker plugin client: ${client}. Supported clients: codex, workbuddy, dsh.`
    );
  }

  if (subcommand === 'inspect') {
    writePluginLifecycleResult(
      ctx,
      client === 'codex'
        ? inspectCodexLegacyMakerMcp()
        : client === 'workbuddy'
          ? inspectWorkBuddyLegacyMakerMcp()
          : inspectDshLegacyMakerMcp()
    );
    return;
  }
  if (subcommand === 'migrate') {
    writePluginLifecycleResult(
      ctx,
      client === 'codex'
        ? migrateCodexLegacyMakerMcp({ confirm: booleanOption(parsed, 'confirm') })
        : client === 'workbuddy'
          ? migrateWorkBuddyLegacyMakerMcp({ confirm: booleanOption(parsed, 'confirm') })
          : migrateDshLegacyMakerMcp({ confirm: booleanOption(parsed, 'confirm') })
    );
    return;
  }
  if (subcommand === 'restore') {
    writePluginLifecycleResult(
      ctx,
      client === 'codex'
        ? restoreCodexLegacyMakerMcp({ confirm: booleanOption(parsed, 'confirm') })
        : client === 'workbuddy'
          ? restoreWorkBuddyLegacyMakerMcp({ confirm: booleanOption(parsed, 'confirm') })
          : restoreDshLegacyMakerMcp({ confirm: booleanOption(parsed, 'confirm') })
    );
    return;
  }

  throw new Error('Unknown Maker plugin command. Use inspect, migrate, or restore.');
}

function writePluginLifecycleResult(
  ctx: CliContext,
  result:
    | CodexLegacyMakerMcpMigrationResult
    | WorkBuddyLegacyMakerMcpMigrationResult
    | DshLegacyMakerMcpMigrationResult
    | ReturnType<typeof inspectCodexLegacyMakerMcp>
    | ReturnType<typeof inspectWorkBuddyLegacyMakerMcp>
    | ReturnType<typeof inspectDshLegacyMakerMcp>
): void {
  if (ctx.json) {
    writeJson(result);
    return;
  }
  process.stdout.write(
    [
      'TapTap Maker plugin migration',
      '',
      `- client: ${result.client}`,
      `- legacy_mcp_status: ${result.status}`,
      `- config_path: ${result.config_path}`,
      ...('config_paths' in result && result.config_paths.length > 1
        ? [`- config_paths: ${result.config_paths.join(', ')}`]
        : []),
      `- registration_count: ${result.registration_count}`,
      ...('action' in result ? [`- action: ${result.action}`, `- changed: ${result.changed}`] : []),
      ...('backup_path' in result && result.backup_path
        ? [`- backup_path: ${result.backup_path}`]
        : []),
      '',
    ].join('\n')
  );
}

function parseArgs(argv: string[]): ParsedArgs {
  const command: string[] = [];
  const positionals: string[] = [];
  const options: Record<string, string | boolean> = {};

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--') {
      positionals.push(...argv.slice(index + 1));
      break;
    }
    if (arg.startsWith('--')) {
      const equalIndex = arg.indexOf('=');
      if (equalIndex > 0) {
        const key = toOptionKey(arg.slice(2, equalIndex));
        const value = arg.slice(equalIndex + 1);
        if (BOOLEAN_OPTIONS.has(key)) {
          if (value !== 'true' && value !== 'false')
            throw new Error('--' + key.replace(/_/g, '-') + ' 只接受 true 或 false。');
          options[key] = value === 'true';
        } else options[key] = value;
        continue;
      }

      const key = toOptionKey(arg.slice(2));
      if (BOOLEAN_OPTIONS.has(key)) {
        options[key] = true;
        continue;
      }
      const next = argv[index + 1];
      if (next && (!next.startsWith('-') || /^-\d/.test(next))) {
        options[key] = next;
        index += 1;
      } else {
        throw new Error('--' + key.replace(/_/g, '-') + ' 缺少参数值。');
      }
      continue;
    }

    if (arg.startsWith('-') && arg.length > 1) {
      options[arg.slice(1)] = true;
      continue;
    }

    if (command.length === 0) {
      command.push(arg);
      continue;
    }

    if (command.length === 1 && TWO_PART_COMMANDS.has(command[0])) {
      command.push(arg);
    } else {
      positionals.push(arg);
    }
  }

  return { command, options, positionals };
}

function toOptionKey(value: string): string {
  return value.replace(/-/g, '_');
}

async function runInit(parsed: ParsedArgs, ctx: CliContext): Promise<void> {
  rejectPackageOption(parsed);
  const cloudPolicy = parseCloudChangesPolicy(stringOption(parsed, 'cloud_changes'));
  const cloudCommitMessage =
    stringOption(parsed, 'cloud_commit_message')?.trim() || CLOUD_PRE_PULL_COMMIT_MESSAGE;
  const targetDir = path.resolve(stringOption(parsed, 'target_dir') || process.cwd());
  const env = makerEnvOption(parsed);
  const skipConfirm = booleanOption(parsed, 'skip_confirm');
  const skipMcpInstall = booleanOption(parsed, 'skip_mcp_install');

  emit(ctx, 'init_start', 'TapTap Maker local initialization started', {
    target_dir: targetDir,
    env,
  });
  saveInitState(targetDir, {
    status: 'started',
    target_dir: targetDir,
    env,
  });

  const git = ensureGitAvailable();
  emit(ctx, 'doctor', 'Git is available', { version: git.version });
  ensureInitPythonReady(ctx, targetDir, env);

  const pat = await resolvePat(parsed, ctx);
  emit(ctx, 'pat', 'Maker PAT ready', { saved: getPatPath() });

  const tapAuth = await requestTapAuthWithPat(pat, env).catch((error) => {
    throw appendPatRecoveryUrl(error, parsed);
  });
  emit(ctx, 'tap_auth', 'TapTap token exchanged and saved', {
    kid: mask(tapAuth.kid),
    saved: getTapAuthPath(),
  });

  const existingProjectConfig = loadProjectConfig(targetDir);
  const projects = await listMakerProjects({ pat }).catch((error) => {
    throw appendPatRecoveryUrl(error, parsed);
  });
  const selection = await resolveProjectSelection(parsed, projects, {
    existingProjectConfig,
    pat,
    skipConfirm,
  });
  const selected = selection.project;
  emit(ctx, 'app', 'Maker app selected', {
    app_id: selected.id,
    name: selected.name,
    user_id: selected.user_id,
  });
  ensureInitTargetCanRecordProject(targetDir, existingProjectConfig?.project_id, selected.id);

  const cloudResolution = selection.created
    ? { proceed: true as const, status: 'new_project' as const }
    : await resolveInitCloudWorkspaceChanges({
        appId: selected.id,
        targetDir,
        pat,
        policy: cloudPolicy,
        commitMessage: cloudCommitMessage,
        skipConfirm,
        ctx,
      });
  if (!cloudResolution.proceed) {
    if (cloudResolution.exitCode) process.exitCode = cloudResolution.exitCode;
    return;
  }

  saveProjectConfig(targetDir, {
    project_id: selected.id,
    user_id: selected.user_id || existingProjectConfig?.user_id,
    sce_endpoint: selected.sce_endpoint || existingProjectConfig?.sce_endpoint,
  });
  saveInitState(targetDir, {
    status: 'app_selected',
    target_dir: targetDir,
    env,
    selected_app_id: selected.id,
  });

  const cloneResult = await cloneMakerProject({
    appId: selected.id,
    targetDir,
    pat,
    userId: selected.user_id,
    sceEndpoint: selected.sce_endpoint || process.env.SCE_MCP_URL,
    onProgress: (progress) => emitProgress(ctx, 'clone', progress),
  }).catch((error) => {
    throw appendPatRecoveryUrl(error, parsed);
  });
  emit(ctx, 'clone', 'Maker project cloned or fetched', cloneResult);
  await prepareDevKit(targetDir, ctx, {
    finalizeGitignore: true,
    forceInstall: true,
    environment: env,
  });

  if (!skipMcpInstall) {
    const ides = parseIdeList(stringOption(parsed, 'register_mcp') || '');
    const prepared = await prepareMcpLauncher({ env, mode: mcpLauncherOption(parsed) });
    if (!prepared.ok) {
      emit(ctx, 'mcp_install', formatMcpLauncherFailure(prepared), prepared);
      throw new Error(prepared.error);
    }
    const installResults = installMcpConfigs({
      ides: ides.length > 0 ? ides : getDefaultMcpInstallIdes(),
      env: makerMcpConfigEnvOption(parsed),
      mcpName: DEFAULT_MCP_NAME,
      launcher: prepared.launcher,
      launcherEnv: prepared.launcherEnv,
    });
    for (const result of installResults) {
      emit(ctx, 'mcp_install', result.message, result);
    }
    const failedInstalls = installResults.filter((result) => !result.ok);
    if (failedInstalls.length > 0) {
      saveInitState(targetDir, {
        status: 'mcp_install_failed',
        target_dir: targetDir,
        env,
        selected_app_id: selected.id,
        mcp_install_failures: failedInstalls.map((result) => ({
          ide: result.ide,
          message: result.message,
        })),
      });
      throw new Error(
        `Maker project checkout completed, but MCP config installation failed for: ${failedInstalls
          .map((result) => result.ide)
          .join(', ')}. Fix the reported client config issue, then rerun taptap-maker mcp install.`
      );
    }
  }

  saveInitState(targetDir, {
    status: 'completed',
    target_dir: targetDir,
    env,
    selected_app_id: selected.id,
  });
  const registryWarning = registerMakerProject(targetDir);
  if (registryWarning) emit(ctx, 'project_registry_warning', registryWarning);

  const explicitOpenWorkbench = booleanOption(parsed, 'open_workbench');
  const skipOpenWorkbench = booleanOption(parsed, 'no_open');
  let workbenchResult: Record<string, unknown> | undefined;
  if (explicitOpenWorkbench || (!skipOpenWorkbench && !process.env.JEST_WORKER_ID)) {
    try {
      const opened = await openWorkbench({
        targetDir,
        auto: !explicitOpenWorkbench,
      });
      workbenchResult = {
        ok: opened.ok,
        action: opened.action,
        opened: opened.opened,
        ...(opened.url ? { url: opened.url } : {}),
        ...(opened.hint ? { hint: opened.hint } : {}),
      };
    } catch (error) {
      emit(
        ctx,
        'workbench_warning',
        `制造工作台未能自动打开（初始化已完成，不受影响）：${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
  }

  const syncVerification = buildInitSyncVerification(cloneResult, cloudResolution);
  const doneMessage = formatInitDoneMessage(syncVerification);
  emit(ctx, 'done', doneMessage, {
    target_dir: targetDir,
    app_id: selected.id,
    sync_verification: syncVerification,
    ...(workbenchResult ? { workbench: workbenchResult } : {}),
    next_step:
      'Restart or reload the AI client MCP session when you want MCP tools/resources to appear.',
  });
}

type InitCloudResolution =
  | {
      proceed: true;
      status:
        | 'new_project'
        | 'clean'
        | 'committed_before_pull'
        | 'uncommitted_skipped'
        | 'unavailable';
      precheck?: CloudWorkspacePrecheck;
      cloudCommitStatus?: 'committed' | 'noop';
      cloudCommitSha?: string | null;
      cloudCommitChangedFiles?: number;
    }
  | {
      proceed: false;
      exitCode?: number;
    };

function buildInitCloudOptions(targetDir: string, appId: string) {
  const quotedDir = JSON.stringify(targetDir);
  return [
    {
      id: 'commit_then_pull',
      label: '提交云端修改后再拉取',
      command: `taptap-maker init --app-id ${appId} --target-dir ${quotedDir} --cloud-changes commit`,
    },
    {
      id: 'pull_committed_only',
      label: '仅拉取已提交版本',
      command: `taptap-maker init --app-id ${appId} --target-dir ${quotedDir} --cloud-changes committed-only`,
    },
    {
      id: 'view_diff',
      label: '查看差异后决定',
      command: `taptap-maker init --app-id ${appId} --target-dir ${quotedDir} --cloud-changes diff`,
    },
  ];
}

async function resolveInitCloudWorkspaceChanges(options: {
  appId: string;
  targetDir: string;
  pat: string;
  policy: CloudChangesPolicy;
  commitMessage: string;
  skipConfirm: boolean;
  ctx: CliContext;
}): Promise<InitCloudResolution> {
  const { appId, targetDir, pat, policy, commitMessage, skipConfirm, ctx } = options;
  const precheck = await inspectCloudWorkspaceBeforePull(appId, { pat });
  const decisionOptions = buildInitCloudOptions(targetDir, appId);

  // diff mode is strictly read-only across all cloud workspace states and never writes locally.
  if (policy === 'diff') {
    if (precheck.status === 'unavailable') {
      emit(
        ctx,
        'cloud_status_unavailable',
        `无法获取云端工作区状态，已取消差异查看（${precheck.error || 'unknown error'}）；未修改本地目录。`,
        {
          app_id: appId,
          status: 'unavailable',
          error: precheck.error,
        },
        'error'
      );
      return { proceed: false, exitCode: 1 };
    }
    if (precheck.status === 'clean') {
      emit(
        ctx,
        'cloud_diff',
        '云端工作区当前干净，没有未提交修改；未修改本地目录。',
        {
          app_id: appId,
          branch: precheck.branch,
          head: precheck.head,
          files: [],
          file_summary: [],
          untracked_files: [],
          diff: { patch: '', staged: false },
          options: decisionOptions.filter((option) => option.id === 'pull_committed_only'),
        },
        'ok'
      );
      return { proceed: false, exitCode: 0 };
    }
    const fileSummary = precheck.files.map(formatCloudStatusFile);
    const untrackedFiles = precheck.files.filter(isUntrackedCloudFile).map((file) => file.path);
    const diff = await getCloudGitDiff(appId, { pat });
    emit(
      ctx,
      'cloud_diff',
      '已获取云端未提交修改差异（未跟踪文件仅列路径，不含内容）。查看后可选择提交后再拉取或仅拉取已提交版本。',
      {
        app_id: appId,
        branch: precheck.branch,
        head: precheck.head,
        files: precheck.files,
        file_summary: fileSummary,
        untracked_files: untrackedFiles,
        diff,
        options: decisionOptions.filter((option) => option.id !== 'view_diff'),
      },
      'ok'
    );
    if (!ctx.json) {
      const safePatch = String(sanitizeDiagnosticValue(diff.patch || ''));
      process.stdout.write('\n--- Maker 云端未提交修改差异 ---\n');
      process.stdout.write(
        safePatch.trim()
          ? `${safePatch.trimEnd()}\n`
          : '(已跟踪文件无文本差异；若均为新增未跟踪文件，请参考上方文件列表)\n'
      );
      if (untrackedFiles.length > 0) {
        process.stdout.write(`未跟踪文件（不含内容）: ${untrackedFiles.join(', ')}\n`);
      }
      process.stdout.write(
        [
          '',
          '下一步可选择：',
          ...decisionOptions
            .filter((option) => option.id !== 'view_diff')
            .map((option, idx) => `  ${idx + 1}. ${option.label}: ${option.command}`),
          '',
        ].join('\n')
      );
    }
    return { proceed: false, exitCode: 0 };
  }

  if (precheck.status === 'clean') {
    emit(ctx, 'cloud_status', 'Maker cloud workspace is clean', {
      app_id: appId,
      status: 'clean',
      branch: precheck.branch,
      head: precheck.head,
    });
    return { proceed: true, status: 'clean', precheck };
  }

  if (precheck.status === 'unavailable') {
    emit(
      ctx,
      'cloud_status_warning',
      `未能确认云端工作区是否存在未提交修改（${precheck.error || 'unknown error'}）；将继续拉取 Git 仓库已提交版本。`,
      {
        app_id: appId,
        status: 'unavailable',
        error: precheck.error,
      },
      'warning'
    );
    return { proceed: true, status: 'unavailable', precheck };
  }

  const fileSummary = precheck.files.map(formatCloudStatusFile);
  const untrackedFiles = precheck.files.filter(isUntrackedCloudFile).map((file) => file.path);

  emit(
    ctx,
    'cloud_status',
    `检测到 Maker 云端工作区存在 ${precheck.files.length} 个未提交修改（HEAD: ${precheck.head ? precheck.head.slice(0, 7) : 'unknown'}）`,
    {
      app_id: appId,
      status: 'dirty',
      branch: precheck.branch,
      head: precheck.head,
      file_count: precheck.files.length,
      files: precheck.files,
      file_summary: fileSummary,
    },
    'warning'
  );

  const commitCloudAndProceed = async (): Promise<InitCloudResolution> => {
    try {
      const committed = await commitCloudGit(
        appId,
        {
          message: commitMessage,
          expectedHead: precheck.head || undefined,
          all: true,
        },
        { pat }
      );
      emit(
        ctx,
        'cloud_commit',
        committed.status === 'committed'
          ? 'Maker cloud workspace changes committed before pull'
          : 'Maker cloud workspace had no remaining changes to commit',
        {
          app_id: appId,
          status: committed.status,
          commit_sha: committed.commitSha,
          changed_files: committed.changedFiles,
        }
      );
      return {
        proceed: true,
        status: committed.status === 'committed' ? 'committed_before_pull' : 'clean',
        precheck,
        cloudCommitStatus: committed.status,
        cloudCommitSha: committed.commitSha,
        cloudCommitChangedFiles: committed.changedFiles,
      };
    } catch (error) {
      if (error instanceof CloudGitError && error.outcomeUnknown) {
        emit(
          ctx,
          'cloud_commit_outcome_unknown',
          `${error.message}。提交可能已经成功：请先运行 taptap-maker git cloud-status --app-id ${appId} 确认，不要直接重试提交。`,
          {
            app_id: appId,
            outcome_unknown: true,
            next_command: `taptap-maker git cloud-status --app-id ${appId}`,
          },
          'error'
        );
        return { proceed: false, exitCode: 1 };
      }
      throw error;
    }
  };

  if (policy === 'commit') {
    return commitCloudAndProceed();
  }

  if (policy === 'committed-only') {
    emit(
      ctx,
      'cloud_changes_skipped',
      `按选择仅拉取已提交版本；云端仍有 ${precheck.files.length} 个未提交修改未同步到本地。`,
      {
        app_id: appId,
        head: precheck.head,
        files: precheck.files,
        file_summary: fileSummary,
      },
      'warning'
    );
    return { proceed: true, status: 'uncommitted_skipped', precheck };
  }

  // policy === 'ask'
  if (ctx.json || skipConfirm || !process.stdin.isTTY) {
    emit(
      ctx,
      'cloud_changes_detected',
      `检测到 Maker 云端工作区存在 ${precheck.files.length} 个未提交修改，已暂停拉取。请选择处理方式后重新执行。`,
      {
        app_id: appId,
        branch: precheck.branch,
        cloud_head: precheck.head,
        files: precheck.files,
        file_summary: fileSummary,
        options: decisionOptions,
      },
      'action_required'
    );
    if (!ctx.json) {
      process.stdout.write(
        [
          '',
          ...fileSummary.map((line) => `  ${line}`),
          '',
          '请选择以下方式之一重新运行：',
          ...decisionOptions.map(
            (option, idx) => `  ${idx + 1}. ${option.label}: ${option.command}`
          ),
          '',
        ].join('\n')
      );
    }
    return { proceed: false, exitCode: 1 };
  }

  process.stdout.write(
    [
      '',
      `检测到 Maker 云端工作区存在 ${precheck.files.length} 个未提交修改（当前云端 HEAD: ${precheck.head ? precheck.head.slice(0, 7) : 'unknown'}）：`,
      ...fileSummary.map((line) => `  ${line}`),
      '直接拉取只会同步已提交到 Git 的版本，不会包含以上云端未提交修改。',
      '',
      '  1. 提交云端修改后再拉取',
      '  2. 仅拉取已提交版本',
      '  3. 查看差异后决定',
      '  4. 取消拉取',
      '',
    ].join('\n')
  );

  for (;;) {
    const answer = (
      await promptRequired(
        '请选择处理方式 (1=提交后再拉取 / 2=仅拉取已提交版本 / 3=查看差异 / 4=取消)'
      )
    )
      .trim()
      .toLowerCase();
    if (answer === '1' || answer === 'commit') {
      return commitCloudAndProceed();
    }
    if (answer === '2' || answer === 'committed-only') {
      emit(
        ctx,
        'cloud_changes_skipped',
        `按选择仅拉取已提交版本；云端仍有 ${precheck.files.length} 个未提交修改未同步到本地。`,
        undefined,
        'warning'
      );
      return { proceed: true, status: 'uncommitted_skipped', precheck };
    }
    if (answer === '3' || answer === 'diff') {
      const diff = await getCloudGitDiff(appId, { pat });
      const safePatch = String(sanitizeDiagnosticValue(diff.patch || ''));
      process.stdout.write('\n--- Maker 云端未提交修改差异 ---\n');
      process.stdout.write(
        safePatch.trim()
          ? `${safePatch.trimEnd()}\n`
          : '(已跟踪文件无文本差异；新增未跟踪文件不显示内容)\n'
      );
      if (untrackedFiles.length > 0) {
        process.stdout.write(`未跟踪文件（不含内容）: ${untrackedFiles.join(', ')}\n`);
      }
      process.stdout.write('\n');
      continue;
    }
    if (answer === '4' || answer === 'cancel' || answer === 'q') {
      emit(ctx, 'cancelled', '已取消本次拉取；本地目录与云端工作区均未改动。');
      return { proceed: false, exitCode: 0 };
    }
    process.stdout.write('请输入 1、2、3 或 4。\n');
  }
}

function buildInitSyncVerification(
  cloneResult: {
    status: 'cloned' | 'fetched';
    branch?: string | null;
    localHead?: string | null;
    remoteHead?: string | null;
    headMatchesRemote?: boolean;
  },
  cloudResolution: Extract<InitCloudResolution, { proceed: true }>
): Record<string, unknown> {
  const cloudCommitSha = cloudResolution.cloudCommitSha ?? null;
  const localHead = cloneResult.localHead ?? null;
  const cloudCommitSynced = Boolean(cloudCommitSha && localHead && localHead === cloudCommitSha);
  return {
    clone_status: cloneResult.status,
    branch: cloneResult.branch ?? null,
    local_head: localHead,
    remote_head: cloneResult.remoteHead ?? null,
    head_matches_remote: Boolean(cloneResult.headMatchesRemote),
    cloud_workspace_status: cloudResolution.status,
    ...(cloudResolution.precheck?.head
      ? { cloud_head_before_pull: cloudResolution.precheck.head }
      : {}),
    ...(cloudResolution.cloudCommitStatus
      ? { cloud_commit_status: cloudResolution.cloudCommitStatus }
      : {}),
    ...(cloudCommitSha
      ? { cloud_commit_sha: cloudCommitSha, cloud_commit_synced: cloudCommitSynced }
      : {}),
    ...(cloudResolution.status === 'uncommitted_skipped' && cloudResolution.precheck
      ? {
          cloud_uncommitted_file_count: cloudResolution.precheck.files.length,
          cloud_uncommitted_files: cloudResolution.precheck.files.map(formatCloudStatusFile),
        }
      : {}),
    ...(cloudResolution.status === 'unavailable' && cloudResolution.precheck?.error
      ? { cloud_status_error: cloudResolution.precheck.error }
      : {}),
  };
}

function formatInitDoneMessage(verification: Record<string, unknown>): string {
  const localHead =
    typeof verification.local_head === 'string' ? verification.local_head.slice(0, 7) : null;
  const remoteHead =
    typeof verification.remote_head === 'string' ? verification.remote_head.slice(0, 7) : null;
  const parts = ['TapTap Maker initialization completed'];
  if (localHead && remoteHead) {
    parts.push(
      verification.head_matches_remote
        ? `(HEAD ${localHead} matches origin)`
        : `(local HEAD ${localHead} != remote ${remoteHead})`
    );
  }
  if (verification.cloud_workspace_status === 'committed_before_pull') {
    if (verification.cloud_commit_synced && verification.head_matches_remote) {
      parts.push('[已提交云端修改并同步至该提交]');
    } else if (verification.clone_status === 'fetched') {
      parts.push(
        '[云端修改已提交，但本地已有仓库仅执行 fetch，本地 HEAD 与该提交不同，请运行 taptap-maker git status / sync 核对]'
      );
    } else {
      parts.push('[云端修改已提交，请核对本地与远端 HEAD]');
    }
  } else if (verification.cloud_commit_status === 'noop') {
    parts.push('[云端无需新提交]');
  } else if (verification.cloud_workspace_status === 'uncommitted_skipped') {
    parts.push(
      `[仅同步已提交版本；云端仍有 ${String(verification.cloud_uncommitted_file_count || 0)} 个未提交修改未拉取]`
    );
  } else if (verification.cloud_workspace_status === 'unavailable') {
    parts.push('[未能确认云端工作区是否存在未提交修改]');
  }
  return parts.join(' ');
}

async function runDoctor(parsed: ParsedArgs, ctx: CliContext): Promise<void> {
  const targetDir = path.resolve(stringOption(parsed, 'target_dir') || process.cwd());
  const env = makerEnvOption(parsed);
  const git = checkGitEnvironment();
  const python = checkMakerPythonEnvironment();
  const luaLsp = checkMakerLuaLspEnvironment({ pythonEnvironment: python });
  const pat = loadPat();
  const tapAuth = loadTapAuth();
  const identify = identifyMakerProject({ cwd: targetDir });
  const isProjectBound = Boolean(identify.projectRoot);
  const projectRoot = identify.projectRoot || targetDir;
  const devKit = inspectAiDevKit(projectRoot);
  const devKitUpdate = await checkAiDevKitUpdate(projectRoot, { environment: env });
  const packageUpdate = await getMakerPackageUpdateStatus({
    currentVersion: VERSION,
    allowRemoteFetch: false,
    backgroundRefresh: false,
  });
  const agentsPolicy = isProjectBound ? inspectMakerAgentsPolicy(projectRoot) : undefined;
  const orphanProcessCheck = inspectMakerOrphanProcesses();
  const doctorExecutionContext = inspectMakerDoctorExecutionContext({
    makerProjectDir: identify.projectRoot,
  });
  const projectInitialization = isProjectBound
    ? inspectMakerProjectInitialization(projectRoot)
    : undefined;
  const projectSettings = isProjectBound ? inspectMakerProjectSettings(projectRoot) : undefined;
  if (ctx.json) {
    writeJson({
      env,
      git,
      auth: {
        pat: Boolean(pat),
        tap_auth: Boolean(tapAuth),
      },
      python,
      lua_lsp: luaLsp,
      project: identify,
      agents_policy: agentsPolicy,
      dev_kit: devKit,
      dev_kit_update: devKitUpdate,
      package_update: packageUpdate,
      project_initialization: projectInitialization,
      project_settings: projectSettings,
      doctor_execution_context: doctorExecutionContext,
      orphan_process_check: orphanProcessCheck,
    });
    return;
  }

  process.stdout.write(
    [
      'TapTap Maker doctor',
      `env: ${env}`,
      '',
      'Git',
      formatGitEnvironmentStatus(git),
      '',
      formatMakerPythonEnvironmentStatus(python),
      '',
      formatMakerLuaLspEnvironmentStatus(luaLsp),
      '',
      'Auth',
      `- pat: ${pat ? 'found' : 'missing'} (${getPatPath()})`,
      `- tap_auth: ${tapAuth ? 'found' : 'missing'} (${getTapAuthPath()})`,
      pat
        ? ''
        : isProjectBound
          ? '- next_auth_step: taptap-maker login'
          : '- next_step: taptap-maker init',
      '',
      'Project',
      `- target_dir: ${targetDir}`,
      `- project_id: ${identify.projectId || '(none)'}`,
      identify.configPath ? `- config: ${identify.configPath}` : '',
      projectInitialization ? formatMakerProjectInitializationStatus(projectInitialization) : '',
      projectSettings ? formatMakerProjectSettingsStatus(projectSettings) : '',
      isProjectBound ? formatMakerAgentsPolicyStatus(projectRoot) : '',
      '',
      'AI dev kit',
      `- ready: ${devKit.ready ? 'yes' : 'no'}`,
      `- missing_entries: ${devKit.missingEntries.join(', ') || '(none)'}`,
      `- installed_version: ${devKitUpdate.installed?.version || '(unknown)'}`,
      `- latest_version: ${devKitUpdate.latest?.version || '(unknown)'}`,
      `- update_available: ${devKitUpdate.updateAvailable ? 'yes' : 'no'}`,
      devKitUpdate.versionCheckError ? `- version_check: ${devKitUpdate.versionCheckError}` : '',
      '',
      formatMakerPackageUpdateStatus(packageUpdate),
      '',
      formatMakerDoctorExecutionContext(doctorExecutionContext),
      '',
      formatMakerOrphanProcessStatus(orphanProcessCheck),
      '',
      formatMakerSkillStatus({ projectRoot }),
      '',
    ]
      .filter(Boolean)
      .join('\n')
  );
}

function inspectMakerDoctorExecutionContext(options: {
  makerProjectDir?: string;
}): MakerDoctorExecutionContext {
  const doctorCwd = path.resolve(process.cwd());
  const makerProjectDir = options.makerProjectDir
    ? path.resolve(options.makerProjectDir)
    : undefined;

  if (!makerProjectDir) {
    return {
      active_client_session: 'not_checked',
      tools_visibility: 'not_checked',
      doctor_cwd: doctorCwd,
      doctor_cwd_alignment: 'not_bound',
    };
  }

  return {
    active_client_session: 'not_checked',
    tools_visibility: 'not_checked',
    target_dir: makerProjectDir,
    doctor_cwd: doctorCwd,
    doctor_cwd_alignment: samePath(doctorCwd, makerProjectDir)
      ? 'same_project'
      : 'different_from_target',
  };
}

function formatMakerDoctorExecutionContext(context: MakerDoctorExecutionContext): string {
  const lines = [
    'Doctor execution context',
    `- active_client_session: ${context.active_client_session}`,
    `- tools_visibility: ${context.tools_visibility}`,
    "- note: doctor cannot inspect the active AI client's loaded tools or configuration.",
    `- doctor_cwd_alignment: ${context.doctor_cwd_alignment}`,
    `- doctor_cwd: ${context.doctor_cwd}`,
  ];

  if (context.target_dir) {
    lines.push(`- target_dir: ${context.target_dir}`);
  }

  return lines.join('\n');
}

function samePath(left: string, right: string): boolean {
  return normalizePathForCompare(left) === normalizePathForCompare(right);
}

function normalizePathForCompare(value: string): string {
  const resolved = path.resolve(value);
  try {
    return fs.realpathSync.native(resolved);
  } catch {
    return resolved;
  }
}

function inspectMakerOrphanProcesses(): MakerOrphanProcessCheck {
  if (process.platform === 'win32') {
    // The ps-based scan below is POSIX-only. Report that honestly instead of "none",
    // because Windows is where orphan detection matters most and a false "none"
    // misleads troubleshooting.
    return { status: 'not_supported_on_windows', processes: [] };
  }
  const result = spawnSync('ps', ['-axo', 'pid,ppid,pcpu,etime,command'], {
    encoding: 'utf8',
  });
  if (result.status !== 0 || typeof result.stdout !== 'string') {
    return { status: 'check_failed', processes: [] };
  }

  const processes = result.stdout
    .split(/\r?\n/)
    .slice(1)
    .map((line) => parseMakerProcessLine(line))
    .filter((processInfo): processInfo is MakerOrphanProcess => Boolean(processInfo));
  return { status: 'ok', processes };
}

function parseMakerProcessLine(line: string): MakerOrphanProcess | null {
  const match = line.trim().match(/^(\d+)\s+(\d+)\s+([0-9.]+)\s+(\S+)\s+(.+)$/);
  if (!match) {
    return null;
  }
  const [, pid, ppid, cpu, elapsed, command] = match;
  if (ppid !== '1') {
    return null;
  }
  if (/\blogs\b.*\bwatch\b/.test(command)) {
    return null;
  }
  if (!/\bmaker\.js\b/.test(command) && !/\btaptap-maker\b/.test(command)) {
    return null;
  }
  return { pid, ppid, cpu, elapsed, command };
}

function formatMakerOrphanProcessStatus(check: MakerOrphanProcessCheck): string {
  const lines = ['Maker orphan process check'];
  if (check.status === 'not_supported_on_windows') {
    return [...lines, '- orphan_processes: not_supported_on_windows'].join('\n');
  }
  if (check.status === 'check_failed') {
    return [...lines, '- orphan_processes: check_failed'].join('\n');
  }
  if (check.processes.length === 0) {
    return [...lines, '- orphan_processes: none'].join('\n');
  }
  for (const processInfo of check.processes) {
    lines.push(
      `- pid: ${processInfo.pid} ppid: ${processInfo.ppid} cpu: ${processInfo.cpu} elapsed: ${processInfo.elapsed}`
    );
    lines.push(`  command: ${processInfo.command}`);
  }
  lines.push('- action: safe_to_kill_orphan_maker_processes');
  lines.push('- note: these PPID=1 Maker processes are detached from the AI client.');
  return lines.join('\n');
}

function ensureInitPythonReady(ctx: CliContext, targetDir: string, env: MakerEnvironment): void {
  const initial = checkMakerPythonEnvironment();
  if (initial.ready) {
    emit(ctx, 'python', 'Python environment is ready', {
      status: initial.status,
      version: initial.version,
      provider: initial.provider,
    });
    ensureInitLuaLspReady(ctx, initial);
    return;
  }

  const maxAttempts = 3;
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      if (!ctx.json && attempt === 1) {
        process.stderr.write('Maker 本地开发需要 Python 环境，正在自动准备 Python 3.12...\n');
      }
      const result = setupMakerPythonEnvironment();
      emit(ctx, 'python', 'Python environment is ready', {
        status: result.environment.status,
        version: result.environment.version,
        provider: result.environment.provider,
        attempts: attempt,
      });
      ensureInitLuaLspReady(ctx, result.environment);
      return;
    } catch (error) {
      lastError = error;
      if (attempt < maxAttempts) {
        const retryIndex = attempt;
        if (ctx.json) {
          writeJson({
            step: 'python',
            status: 'retry',
            message: `Python environment setup failed; retrying ${retryIndex}/2.`,
            data: {
              attempt,
              max_attempts: maxAttempts,
              error: error instanceof Error ? error.message : String(error),
            },
          });
        } else {
          process.stderr.write(`Python 环境准备失败，正在重试 ${retryIndex}/2...\n`);
        }
      }
    }
  }

  const message = formatInitPythonBlockedMessage(lastError);
  saveInitState(targetDir, {
    status: 'blocked',
    blocking_prerequisite: 'python',
    target_dir: targetDir,
    env,
    python_status: 'setup_failed',
  });
  if (ctx.json) {
    writeJson({
      step: 'python',
      status: 'blocked',
      message: 'TapTap Maker initialization paused because Python setup failed.',
      data: {
        blocking_prerequisite: 'python',
        python_status: 'setup_failed',
        attempts: maxAttempts,
        next_commands: [
          'taptap-maker python setup',
          'taptap-maker python doctor',
          'taptap-maker init',
        ],
      },
    });
  }
  throw new Error(message);
}

function ensureInitLuaLspReady(
  ctx: CliContext,
  python: ReturnType<typeof checkMakerPythonEnvironment>
): void {
  const current = checkMakerLuaLspEnvironment({ pythonEnvironment: python });
  const environment = current.ready
    ? current
    : setupMakerLuaLspEnvironment({ pythonEnvironment: python }).environment;
  emit(
    ctx,
    'lua_lsp',
    environment.ready
      ? 'Maker Lua LSP is ready'
      : 'Maker Lua LSP setup did not complete; continuing because remote build is not blocked',
    {
      status: environment.status,
      ready: environment.ready,
      command: environment.command,
      error: environment.error,
      next_action: environment.nextAction,
    }
  );
}

function formatInitPythonBlockedMessage(error: unknown): string {
  const errorText = error instanceof Error ? error.message : String(error);
  return [
    'TapTap Maker 初始化已暂停：Python 环境准备失败。',
    '',
    'Maker 本地开发需要 Python 环境。已自动尝试 3 次，仍未成功，因此后续的登录、项目拉取和 MCP 配置还没有继续执行。',
    '',
    '原因：',
    `- Python 环境准备失败：${summarizeError(errorText)}`,
    '',
    '你可以选择：',
    '',
    '1. 让当前 AI 稍后重试自动准备 Python：',
    '   taptap-maker python setup',
    '',
    '2. 自己安装 Python 3.12，并确保 pip 可用，然后检查：',
    '   taptap-maker python doctor',
    '',
    '修复后重新运行：',
    'taptap-maker init',
  ].join('\n');
}

function summarizeError(errorText: string): string {
  const lines = errorText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  return lines.slice(0, 4).join(' | ') || 'unknown error';
}

async function runPython(parsed: ParsedArgs, ctx: CliContext): Promise<void> {
  const [, subcommand] = parsed.command;
  if (!subcommand || subcommand === 'doctor') {
    const environment = checkMakerPythonEnvironment();
    if (ctx.json) {
      writeJson(environment);
      return;
    }
    process.stdout.write(`${formatMakerPythonEnvironmentStatus(environment)}\n`);
    return;
  }

  if (subcommand === 'setup') {
    process.stderr.write(
      'Maker Python setup may download and run the official uv installer from https://astral.sh.\n'
    );
    const result = setupMakerPythonEnvironment();
    const luaLsp = setupMakerLuaLspEnvironment({ pythonEnvironment: result.environment });
    if (ctx.json) {
      writeJson({ ...result, luaLsp });
      return;
    }
    process.stdout.write(
      [
        result.changed ? 'Maker Python runtime prepared' : 'Maker Python runtime already available',
        '',
        formatMakerPythonEnvironmentStatus(result.environment),
        '',
        luaLsp.environment.ready
          ? 'Maker Lua LSP prepared'
          : 'Maker Lua LSP setup did not complete; remote build is not blocked.',
        '',
        formatMakerLuaLspEnvironmentStatus(luaLsp.environment),
        '',
      ].join('\n')
    );
    return;
  }

  if (subcommand === 'path') {
    const environment = checkMakerPythonEnvironment();
    if (ctx.json) {
      writeJson({
        ready: environment.ready,
        status: environment.status,
        python: environment.python,
        provider: environment.provider,
        version: environment.version,
        nextAction: environment.nextAction,
      });
      return;
    }
    if (!environment.ready || !environment.python) {
      throw new Error(
        [
          'Maker Python runtime is not ready.',
          `- status: ${environment.status}`,
          `- next_action: ${environment.nextAction}`,
        ].join('\n')
      );
    }
    process.stdout.write(`${environment.python}\n`);
    return;
  }

  throw new Error(`Unknown taptap-maker python command: ${formatUnknownCommand(parsed.command)}`);
}

async function runLuaLsp(parsed: ParsedArgs, ctx: CliContext): Promise<void> {
  const [, subcommand] = parsed.command;
  if (!subcommand || subcommand === 'doctor') {
    const environment = checkMakerLuaLspEnvironment();
    if (ctx.json) {
      writeJson(environment);
      return;
    }
    process.stdout.write(`${formatMakerLuaLspEnvironmentStatus(environment)}\n`);
    return;
  }

  if (subcommand === 'setup') {
    const result = setupMakerLuaLspEnvironment();
    if (ctx.json) {
      writeJson(result);
      return;
    }
    process.stdout.write(
      [
        result.environment.ready
          ? 'Maker Lua LSP prepared'
          : 'Maker Lua LSP setup did not complete; remote build is not blocked.',
        '',
        formatMakerLuaLspEnvironmentStatus(result.environment),
        '',
      ].join('\n')
    );
    return;
  }

  throw new Error(`Unknown taptap-maker lua-lsp command: ${formatUnknownCommand(parsed.command)}`);
}

async function runApps(parsed: ParsedArgs, ctx: CliContext): Promise<void> {
  rejectRemovedAppsPaginationOptions(parsed);
  const pat = stringOption(parsed, 'pat');
  if (pat) {
    warnPatArgExposure();
  }
  const showAll = booleanOption(parsed, 'all');
  const projects = await listMakerProjects({ pat }).catch((error) => {
    throw appendPatRecoveryUrl(error, parsed);
  });
  if (ctx.json) {
    writeJson(projects);
    return;
  }

  process.stdout.write(`${formatMakerProjectList(projects, { showAll })}\n`);
}

async function runLogin(parsed: ParsedArgs, ctx: CliContext): Promise<void> {
  const env = makerEnvOption(parsed);
  const pat = await loginWithCliAuthCode({
    env,
    onStatus: (message) => emit(ctx, 'login', message),
  });
  saveManualMakerPat(pat.token);
  const tapAuth = await requestTapAuthWithPat(pat.token, env).catch((error) => {
    throw appendPatRecoveryUrl(error, parsed);
  });
  emit(ctx, 'login', 'Maker CLI login completed', {
    env,
    code: pat.code,
    pat_path: getPatPath(),
    tap_auth_path: getTapAuthPath(),
    kid: mask(tapAuth.kid),
  });
}

async function runPatSet(parsed: ParsedArgs, ctx: CliContext): Promise<void> {
  const pat = await resolvePatSet(parsed, ctx);
  saveManualMakerPat(pat);
  const env = makerEnvOption(parsed);
  const tapAuth = await requestTapAuthWithPat(pat, env).catch((error) => {
    throw appendPatRecoveryUrl(error, parsed);
  });
  emit(ctx, 'pat', 'Maker PAT and TapTap token saved', {
    pat_path: getPatPath(),
    tap_auth_path: getTapAuthPath(),
    kid: mask(tapAuth.kid),
  });
}

async function resolvePatSet(parsed: ParsedArgs, ctx: CliContext): Promise<string> {
  if (booleanOption(parsed, 'pat_stdin') || booleanOption(parsed, 'pat_from_stdin')) {
    const pat = fs.readFileSync(0, 'utf8').trim();
    if (!pat) {
      throw new Error('No PAT found on stdin.');
    }
    return pat;
  }

  const fromPositional = parsed.positionals[0];
  const fromOption = stringOption(parsed, 'pat');
  if (fromPositional || fromOption) {
    warnPatArgExposure();
    return fromPositional || fromOption!;
  }

  if (!ctx.json) {
    process.stdout.write('Starting Maker CLI login...\n');
  }
  const result = await loginWithCliAuthCode({
    env: makerEnvOption(parsed),
    onStatus: (message) => emit(ctx, 'login', message),
  });
  return result.token;
}

async function runMcpInstall(parsed: ParsedArgs, ctx: CliContext): Promise<void> {
  rejectPackageOption(parsed);
  const ides = parseIdeList(stringOption(parsed, 'ide') || stringOption(parsed, 'ides') || '');
  const env = makerEnvOption(parsed);
  const prepared = await prepareMcpLauncher({ env, mode: mcpLauncherOption(parsed) });
  if (!prepared.ok) {
    writeMcpLauncherFailure(ctx, prepared);
    return;
  }
  const results = installMcpConfigs({
    ides: ides.length > 0 ? ides : getDefaultMcpInstallIdes(),
    env: makerMcpConfigEnvOption(parsed),
    mcpName: stringOption(parsed, 'name') || DEFAULT_MCP_NAME,
    launcher: prepared.launcher,
    launcherEnv: prepared.launcherEnv,
  });
  const ok = results.every((result) => result.ok);
  if (!ok) {
    process.exitCode = 1;
  }

  if (ctx.json) {
    writeJson(results);
    return;
  }

  process.stdout.write(`${results.map((result) => result.message).join('\n')}\n`);
}

async function prepareMcpLauncher(options: {
  env: MakerEnvironment;
  mode: 'self' | 'npx';
}): Promise<PreparedMcpLauncher> {
  let launcher: MakerMcpLauncher;
  let launcherEnv: Record<string, string> | undefined;
  try {
    if (options.mode === 'self') {
      launcher = materializeMakerSelfLauncher({
        version: VERSION,
        bundleUrl:
          typeof __MAKER_BUNDLE_URL__ !== 'undefined'
            ? __MAKER_BUNDLE_URL__
            : pathToFileURL(path.resolve(process.cwd(), 'dist', 'maker.js')).href,
        makerHome: getMakerHome(),
      });
    } else {
      const packageSpec = resolveMakerPackageSpec(MAKER_NPM_PACKAGE, VERSION);
      launcher = resolveMakerMcpLauncher({ packageName: packageSpec });
      const configuredCache = process.env.npm_config_cache || process.env.NPM_CONFIG_CACHE;
      const npmCacheDir = path.resolve(
        configuredCache || path.join(getMakerHome(), 'cache', 'npm')
      );
      fs.mkdirSync(npmCacheDir, { recursive: true });
      launcherEnv = { npm_config_cache: npmCacheDir };
    }
  } catch (error) {
    return createMcpLauncherResolutionFailure(error);
  }

  const verification = await verifyMakerMcpLauncher(launcher, {
    env: {
      ...(options.env === 'production' ? {} : { TAPTAP_MCP_ENV: options.env }),
      ...launcherEnv,
    },
  });
  if (!verification.ok) {
    return addMcpLauncherFailureGuidance({
      ok: false,
      stage: verification.stage,
      launcher_kind: verification.launcherKind,
      command: verification.command,
      failure_type: verification.failureType || 'protocol_error',
      error: verification.error || 'Maker MCP launcher connectivity check failed.',
      stderr: verification.stderr,
      tools: verification.toolNames,
    });
  }
  return { ok: true, launcher, verification, launcherEnv };
}

function createMcpLauncherResolutionFailure(error: unknown): McpLauncherFailure {
  return {
    ok: false,
    stage: 'resolve',
    failure_type: 'launcher_not_found',
    error: error instanceof Error ? error.message : String(error),
    tools: [],
  };
}

function writeMcpLauncherFailure(ctx: CliContext, failure: McpLauncherFailure): void {
  process.exitCode = 1;
  if (ctx.json) {
    writeJson(failure);
    return;
  }
  process.stdout.write(`${formatMcpLauncherFailure(failure)}\n`);
}

function formatMcpLauncherFailure(failure: McpLauncherFailure): string {
  return [
    '✗ Maker MCP launcher connectivity check failed; no client config was changed',
    `- stage: ${failure.stage}`,
    failure.launcher_kind ? `- launcher_kind: ${failure.launcher_kind}` : '',
    failure.command ? `- command: ${failure.command}` : '',
    `- failure_type: ${failure.failure_type}`,
    `- error: ${failure.error}`,
    failure.stderr ? `- stderr:\n${indent(failure.stderr)}` : '',
    failure.explanation ? `- explanation: ${failure.explanation}` : '',
    ...(
      failure.next_steps || ['Fix the launcher shown above, then rerun `taptap-maker mcp install`.']
    ).map((step) => `- next_action: ${step}`),
  ]
    .filter(Boolean)
    .join('\n');
}

function addMcpLauncherFailureGuidance(failure: McpLauncherFailure): McpLauncherFailure {
  if (failure.failure_type !== 'npm_environment_error') {
    return failure;
  }
  return {
    ...failure,
    explanation:
      'The npm cache is not writable in the current environment. This is a local sandbox or cache restriction, not a Maker protocol error.',
    next_steps: [
      'Run `taptap-maker mcp install --launcher self` to auto-detect clients and avoid npm.',
      'If npx mode is required, set a writable `npm_config_cache` before retrying. Do not change npm cache ownership based only on the generic npm message.',
    ],
  };
}

async function runMcpVerify(parsed: ParsedArgs, ctx: CliContext): Promise<void> {
  rejectPackageOption(parsed);
  const mode = mcpVerifyModeOption(parsed);
  const prepared = await prepareMcpLauncher({ env: makerEnvOption(parsed), mode });
  if (!prepared.ok && prepared.stage === 'resolve') {
    writeMcpLauncherFailure(ctx, prepared);
    return;
  }
  const result: MakerMcpLauncherVerification = prepared.ok
    ? prepared.verification
    : {
        ok: false,
        stage: prepared.stage,
        launcherKind: prepared.launcher_kind!,
        command: prepared.command || '',
        toolNames: prepared.tools,
        stderr: prepared.stderr,
        error: prepared.error,
        failureType: prepared.failure_type as MakerMcpLauncherVerification['failureType'],
      };
  const payload = {
    mode,
    package: mode === 'npx' ? resolveMakerPackageSpec(MAKER_NPM_PACKAGE, VERSION) : undefined,
    launcher_kind: result.launcherKind,
    command: result.command,
    stage: result.stage,
    ok: result.ok,
    tools: result.toolNames,
    stderr: result.stderr,
    error: result.error,
    failure_type: result.failureType,
    explanation: result.ok ? undefined : getMcpVerifyFailureExplanation(mode, result),
    next_steps: result.ok ? undefined : getMcpVerifyNextSteps(mode, result.command),
    is_maker_mcp_started: result.stage === 'tools_list',
  };
  if (!payload.ok) {
    process.exitCode = 1;
  }
  if (ctx.json) {
    writeJson(payload);
    return;
  }
  process.stdout.write(
    [
      payload.ok
        ? '✓ Maker MCP launcher connectivity verified'
        : payload.stage === 'tools_list'
          ? '✗ Maker MCP started but tools/list validation failed'
          : '✗ MCP config command check failed before Maker MCP started',
      `- mode: ${payload.mode}`,
      `- command: ${payload.command}`,
      mode === 'npx'
        ? '- scope: verifies the exact-version npm package launcher'
        : '- scope: verifies the stable self runtime written by taptap-maker mcp install',
      `- launcher_kind: ${payload.launcher_kind}`,
      `- stage: ${payload.stage}`,
      payload.failure_type ? `- failure_type: ${payload.failure_type}` : '',
      payload.explanation ? `- explanation: ${payload.explanation}` : '',
      payload.error ? `- error: ${payload.error}` : '',
      payload.stderr ? `- stderr:\n${indent(payload.stderr)}` : '',
      payload.next_steps
        ? ['Next steps:', ...payload.next_steps.map((step, index) => `${index + 1}. ${step}`)].join(
            '\n'
          )
        : '',
      '',
    ]
      .filter(Boolean)
      .join('\n')
  );
}

async function runMcpReport(parsed: ParsedArgs, ctx: CliContext): Promise<void> {
  rejectPackageOption(parsed);
  const targetDir = path.resolve(stringOption(parsed, 'target_dir') || process.cwd());
  const contextInput = booleanOption(parsed, 'context_stdin') ? await readStdinText() : '';
  const context = parseMakerMcpReportContext(contextInput);
  const contextValidation = validateMakerMcpReportContext(context);
  if (!contextValidation.ok) {
    const payload = {
      status: 'invalid_context' as const,
      reason: contextValidation.reason,
      issue_url: 'https://github.com/taptap/instant-games-open-mcp/issues/new',
    };
    if (ctx.json) {
      writeJson(payload);
      return;
    }
    process.stdout.write(
      [
        'Maker MCP issue report was not prepared: actionable error context is missing.',
        `Reason: ${payload.reason}`,
        `Manual issue URL: ${payload.issue_url}`,
        '',
      ].join('\n')
    );
    return;
  }
  const reportRuntime =
    context.source === 'console'
      ? undefined
      : resolveMakerMcpReportRuntime({
          distribution: process.env.TAPTAP_MAKER_DISTRIBUTION,
          bundleUrl: typeof __MAKER_BUNDLE_URL__ !== 'undefined' ? __MAKER_BUNDLE_URL__ : undefined,
        });
  const diagnostics = await collectMakerMcpIssueDiagnostics({
    ide:
      context.source === 'console'
        ? undefined
        : stringOption(parsed, 'ide') || reportRuntime?.client,
    targetDir,
    makerVersion: VERSION,
    configSource: reportRuntime?.config_source,
    distribution: process.env.TAPTAP_MAKER_DISTRIBUTION || reportRuntime?.distribution,
    verify: async () => {
      if (context.source === 'console') return { status: 'not_applicable' };
      if (reportRuntime) {
        const verification = await verifyMakerMcpLauncher(reportRuntime.launcher, {
          cwd: reportRuntime.cwd,
          env: reportRuntime.env,
          timeoutMs: 15_000,
        });
        return {
          ok: verification.ok,
          stage: verification.stage,
          launcher_kind: verification.launcherKind,
          command: verification.command,
          tools: verification.toolNames,
          stderr: verification.stderr,
          error: verification.error,
          failure_type: verification.failureType,
        };
      }
      const prepared = await prepareMcpLauncher({
        env: makerEnvOption(parsed),
        mode: 'self',
      });
      if (!prepared.ok) {
        return prepared;
      }
      return {
        ok: prepared.verification.ok,
        stage: prepared.verification.stage,
        launcher_kind: prepared.verification.launcherKind,
        command: prepared.verification.command,
        tools: prepared.verification.toolNames,
        stderr: prepared.verification.stderr,
        error: prepared.verification.error,
        failure_type: prepared.verification.failureType,
      };
    },
  });
  const issue = buildMakerMcpIssue({
    context,
    diagnostics,
    homeDir: os.homedir(),
  });
  const submission = booleanOption(parsed, 'consent')
    ? submitMakerMcpIssue(issue)
    : {
        status: 'consent_required' as const,
        issue_url: 'https://github.com/taptap/instant-games-open-mcp/issues/new',
        ...issue,
      };

  if (ctx.json) {
    writeJson(submission);
    return;
  }

  if (submission.status === 'created') {
    process.stdout.write(`Maker MCP issue submitted: ${submission.issue_url}\n`);
    return;
  }

  process.stdout.write(
    [
      submission.status === 'consent_required'
        ? 'Maker MCP issue report prepared but not submitted: user consent is required.'
        : 'Maker MCP issue report prepared, but GitHub submission is unavailable.',
      `Manual issue URL: ${submission.issue_url}`,
      '',
      submission.body,
      '',
    ].join('\n')
  );
}

async function runAgentsUpdate(parsed: ParsedArgs, ctx: CliContext): Promise<void> {
  const targetDir = path.resolve(stringOption(parsed, 'target_dir') || process.cwd());
  const result = updateMakerAgentsPolicy(targetDir);
  if (ctx.json) {
    writeJson(result);
    return;
  }

  process.stdout.write(
    [
      result.changed ? '✓ AGENTS.md managed policy updated' : '✓ AGENTS.md managed policy current',
      `- path: ${result.path}`,
      `- previous_status: ${result.previousStatus}`,
      `- expected_hash: sha256:${result.expectedHash}`,
      '',
    ].join('\n')
  );
}

async function runUpgrade(parsed: ParsedArgs, ctx: CliContext): Promise<void> {
  rejectPackageOption(parsed);
  const explicitTargetDir = stringOption(parsed, 'target_dir');
  const targetDir = path.resolve(explicitTargetDir || process.cwd());
  const env = makerEnvOption(parsed);
  const ides = parseIdeList(stringOption(parsed, 'ide') || stringOption(parsed, 'ides') || '');
  const pluginDistribution = resolveMakerPluginDistribution();
  let installResults: ReturnType<typeof installMcpConfigs> = [];
  if (!pluginDistribution) {
    const prepared = await prepareMcpLauncher({ env, mode: mcpLauncherOption(parsed) });
    if (!prepared.ok) {
      writeMcpLauncherFailure(ctx, prepared);
      return;
    }
    installResults = installMcpConfigs({
      ides: ides.length > 0 ? ides : getDefaultMcpInstallIdes(),
      env: makerMcpConfigEnvOption(parsed),
      mcpName: stringOption(parsed, 'name') || DEFAULT_MCP_NAME,
      launcher: prepared.launcher,
      launcherEnv: prepared.launcherEnv,
    });
  }
  const identify = identifyMakerProject({ cwd: targetDir });
  const agentsResult = identify.projectRoot
    ? updateMakerAgentsPolicy(identify.projectRoot)
    : undefined;
  const payload = {
    ok: installResults.every((result) => result.ok),
    target_dir: targetDir,
    env,
    mcp_install: installResults,
    agents_policy: agentsResult,
    restart_required: false,
    apply_mode: 'next_mcp_start',
    current_session: 'preserved',
    plugin_distribution: pluginDistribution?.id,
  };
  if (!payload.ok) {
    process.exitCode = 1;
  }
  if (ctx.json) {
    writeJson(payload);
    return;
  }

  process.stdout.write(
    [
      pluginDistribution
        ? 'TapTap Maker project policy update completed'
        : payload.ok
          ? 'TapTap Maker upgrade completed'
          : 'TapTap Maker upgrade completed with errors',
      '',
      ...(pluginDistribution
        ? [`✓ Standalone MCP registration unchanged (${pluginDistribution.displayName} plugin)`]
        : installResults.map((result) => result.message)),
      '',
      agentsResult
        ? [
            agentsResult.changed
              ? '✓ AGENTS.md managed policy updated'
              : '✓ AGENTS.md managed policy current',
            `- path: ${agentsResult.path}`,
            `- previous_status: ${agentsResult.previousStatus}`,
          ].join('\n')
        : 'AGENTS.md managed policy skipped: current directory is not bound to a Maker project.',
      '',
      pluginDistribution
        ? formatMakerPluginUpdateAction(pluginDistribution)
        : 'Current MCP session remains unchanged and continues using the existing version.',
      pluginDistribution
        ? 'The updated AGENTS.md policy is available to the current project.'
        : 'The updated package and AGENTS.md will take effect on the next MCP start or user-requested reconnect.',
      '',
    ].join('\n')
  );
}

function getMcpVerifyFailureExplanation(
  mode: 'npx' | 'self',
  result: MakerMcpLauncherVerification
): string {
  if (mode === 'self') {
    return [
      `The stable self runtime failed during MCP ${result.stage}.`,
      'This is a local Node and stdio MCP connectivity check, not a Maker business tool error.',
    ].join(' ');
  }

  if (result.failureType === 'npm_environment_error') {
    return [
      'The npm launcher could not write its cache in the current sandbox or user environment.',
      'Do not change cache ownership based only on npm generic guidance.',
    ].join(' ');
  }

  return [
    `The configured package launcher failed during MCP ${result.stage}.`,
    'This is a local Node/npm/npx and stdio MCP connectivity check, not a Maker business tool error.',
  ].join(' ');
}

function getMcpVerifyNextSteps(mode: 'npx' | 'self', commandText: string): string[] {
  if (mode === 'self') {
    return [
      `Run the command above directly: ${commandText}`,
      'Rerun `taptap-maker mcp install --launcher self` to rebuild the stable runtime.',
    ];
  }

  return [
    `Run the command above directly: ${commandText}`,
    'Use `taptap-maker mcp install --launcher self` to avoid npm cache and npx startup.',
    'On Windows, check the absolute node/npm paths shown above; do not repair cwd with `cd && npx.cmd`.',
  ];
}

async function runDevKitUpdate(parsed: ParsedArgs, ctx: CliContext): Promise<void> {
  const targetDir = path.resolve(stringOption(parsed, 'target_dir') || process.cwd());
  const result = await installAiDevKit({
    targetDir,
    preserveExisting: false,
    replaceManagedEntries: true,
    environment: makerEnvOption(parsed),
  });
  syncWorkBuddyDevKitSkills(targetDir, ctx);
  finalizeStagedDevKitGitignore(targetDir);
  emit(ctx, 'dev_kit', formatDevKitInstallMessage('AI dev kit updated', result), result);
  emitDevKitSkillInstallerFailure(ctx, result.skillInstaller, 'AI skills install failed');
}

async function runUserSkillsPull(parsed: ParsedArgs, ctx: CliContext): Promise<void> {
  const result = await pullMakerUserSkills({
    targetDir: path.resolve(stringOption(parsed, 'target_dir') || process.cwd()),
    environment: makerEnvOption(parsed),
  });
  if (ctx.json) {
    writeJson(result);
    return;
  }

  process.stdout.write(
    [
      'Maker user Skills downloaded',
      `- project: ${result.targetDir}`,
      `- installed: ${result.installedSkills.length}`,
      `- preserved: ${result.preservedSkills.length}`,
      `- source: ${result.sourceDir}`,
      '',
    ].join('\n')
  );
}

async function runLogsWatch(parsed: ParsedArgs, ctx: CliContext): Promise<void> {
  const targetDir = path.resolve(stringOption(parsed, 'target_dir') || process.cwd());
  const intervalMs = parseDurationMs(stringOption(parsed, 'interval') || '5s');
  const timeoutMs = numberOption(parsed, 'timeout_ms') ?? MAKER_TOOL_CALL_TIMEOUT_MS;
  const maxPolls = numberOption(parsed, 'max_polls');
  const maxConsecutiveFailures = numberOption(parsed, 'max_consecutive_failures');
  const proxy = createRemoteProxyContext({
    targetDir,
    serverUrl: stringOption(parsed, 'server_url'),
    env: makerEnvOption(parsed),
  });
  const runtimeDir = path.join(proxy.projectRoot, '.maker', 'logs', 'runtime');
  const runtimeLog = path.join(runtimeDir, 'runtime.log');
  const pidFile = path.join(runtimeDir, 'watcher.pid');
  const replacedWatcher = registerRuntimeLogWatcherProcess(pidFile);
  const runtimeLogClient = createRemoteRuntimeLogClient(proxy, timeoutMs);

  emit(ctx, 'logs_watch_start', 'Maker runtime log watcher started', {
    project_root: proxy.projectRoot,
    project_id: proxy.projectId,
    runtime_log: runtimeLog,
    pid_file: pidFile,
    pid: process.pid,
    ...replacedWatcher,
    reset: booleanOption(parsed, 'reset'),
    interval_ms: intervalMs,
    topics: DEFAULT_RUNTIME_LOG_TOPICS,
  });

  try {
    const result = await watchRuntimeLogs({
      projectRoot: proxy.projectRoot,
      projectId: proxy.projectId,
      reset: booleanOption(parsed, 'reset'),
      intervalMs,
      limit: numberOption(parsed, 'limit'),
      maxPolls,
      maxConsecutiveFailures,
      callRemoteRuntimeLogs: (args) => runtimeLogClient.call(args),
      onPoll: (pullResult) => {
        emit(ctx, 'logs_poll', `Maker runtime logs pulled: ${pullResult.writtenLogs}`, {
          written_logs: pullResult.writtenLogs,
          has_more: pullResult.hasMore,
          next_start_time: pullResult.nextStartTime,
          files: pullResult.files,
        });
      },
      onError: (error, consecutiveFailures) => {
        emit(ctx, 'logs_poll_error', 'Maker runtime log poll failed; watcher will retry', {
          consecutive_failures: consecutiveFailures,
          error: error instanceof Error ? error.message : String(error),
        });
      },
    });

    emit(ctx, 'logs_watch_stop', 'Maker runtime log watcher stopped', result);
  } finally {
    await runtimeLogClient.close();
  }
}

function registerRuntimeLogWatcherProcess(pidFile: string): {
  previousPid?: number;
  previousStopped?: boolean;
  previousStopError?: string;
} {
  fs.mkdirSync(path.dirname(pidFile), { recursive: true });
  const existingPid = readPidFile(pidFile);
  const previous =
    existingPid && existingPid !== process.pid ? stopExistingRuntimeLogWatcher(pidFile) : {};
  fs.writeFileSync(
    pidFile,
    `${JSON.stringify(
      {
        pid: process.pid,
        command: formatShellCommand([process.execPath, ...process.argv.slice(1)]),
        startedAt: new Date().toISOString(),
      },
      null,
      2
    )}\n`,
    'utf8'
  );
  installRuntimeLogWatcherPidCleanup(pidFile);
  return previous;
}

function readPidFile(pidFile: string): number | undefined {
  if (!fs.existsSync(pidFile)) {
    return undefined;
  }
  const raw = fs.readFileSync(pidFile, 'utf8').trim();
  let pid = Number(raw);
  if (!Number.isInteger(pid) || pid <= 0) {
    try {
      const parsed = JSON.parse(raw) as { pid?: unknown };
      pid = typeof parsed.pid === 'number' ? parsed.pid : Number.NaN;
    } catch {
      pid = Number.NaN;
    }
  }
  return Number.isInteger(pid) && pid > 0 ? pid : undefined;
}

function installRuntimeLogWatcherPidCleanup(pidFile: string): void {
  let cleaned = false;
  const cleanup = (): void => {
    if (cleaned) {
      return;
    }
    cleaned = true;
    if (readPidFile(pidFile) === process.pid) {
      fs.rmSync(pidFile, { force: true });
    }
  };
  process.once('exit', cleanup);
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      cleanup();
      process.exit(0);
    });
  }
}

async function resolvePat(parsed: ParsedArgs, ctx: CliContext): Promise<string> {
  const fromArgs = stringOption(parsed, 'pat');
  if (fromArgs) {
    warnPatArgExposure();
    saveManualMakerPat(fromArgs);
    return fromArgs;
  }

  const cached = loadPat();
  if (cached?.token) {
    return cached.token;
  }

  if (booleanOption(parsed, 'skip_confirm')) {
    throw new Error(
      'Maker PAT missing. Run `taptap-maker login` or provide --pat/MAKER_PAT for non-interactive init.'
    );
  }

  emit(ctx, 'pat_required', 'Maker login is required', {
    next_step: 'taptap-maker login',
  });
  if (!ctx.json) {
    process.stdout.write('Starting Maker CLI login...\n');
  }
  const loginResult = await loginWithCliAuthCode({
    env: makerEnvOption(parsed),
    onStatus: (message) => emit(ctx, 'login', message),
  });
  const pat = loginResult.token;
  saveManualMakerPat(pat);
  return pat;
}

async function resolveProjectSelection(
  parsed: ParsedArgs,
  projects: MakerProjectSummary[],
  options: {
    existingProjectConfig?: { project_id?: string; user_id?: string; sce_endpoint?: string } | null;
    pat: string;
    skipConfirm: boolean;
  }
): Promise<{ project: MakerProjectSummary; created: boolean }> {
  const appId = stringOption(parsed, 'app_id') || parsed.positionals[0];
  const createNewProject = booleanOption(parsed, 'create');
  if (createNewProject && appId) {
    throw new Error('Cannot use --create together with --app-id or a positional app id.');
  }

  if (createNewProject) {
    return { project: await createProjectFromInit(parsed, options), created: true };
  }

  if (appId) {
    return {
      project: projects.find((project) => project.id === appId) || { id: appId },
      created: false,
    };
  }

  if (options.existingProjectConfig?.project_id) {
    const projectId = options.existingProjectConfig.project_id;
    return {
      project: projects.find((project) => project.id === projectId) || {
        id: projectId,
        user_id: options.existingProjectConfig.user_id,
        sce_endpoint: options.existingProjectConfig.sce_endpoint,
      },
      created: false,
    };
  }

  if (projects.length === 0) {
    if (options.skipConfirm) {
      throw new Error('No Maker apps found for this PAT. Use --create --name to create one.');
    }
    process.stdout.write(`${formatMakerProjectList(projects)}\n`);
    return { project: await createProjectFromInit(parsed, options), created: true };
  }

  if (options.skipConfirm) {
    throw new Error('Missing --app-id in non-interactive init mode.');
  }

  const orderedProjects = sortProjectsByRecentActivity(projects);
  let showAll = orderedProjects.length <= MAKER_PROJECT_DEFAULT_TEXT_LIMIT;
  for (;;) {
    process.stdout.write(`${formatMakerProjectList(orderedProjects, { showAll })}\n`);
    const answer = await promptRequired(
      "Choose app by index, app_id, '0'/'new' to 创建新项目 / Create a new Maker project, or 'all' to show all"
    );
    const normalized = answer.trim().toLowerCase();
    if (['a', 'all'].includes(normalized)) {
      if (showAll) {
        process.stdout.write('Already showing all Maker apps.\n');
      } else {
        showAll = true;
      }
      continue;
    }
    if (['0', 'n', 'new', 'create'].includes(normalized)) {
      return { project: await createProjectFromInit(parsed, options), created: true };
    }

    const visibleCount = showAll
      ? orderedProjects.length
      : Math.min(MAKER_PROJECT_DEFAULT_TEXT_LIMIT, orderedProjects.length);
    const byIndex = Number(answer);
    if (Number.isInteger(byIndex) && byIndex >= 1 && byIndex <= visibleCount) {
      return { project: orderedProjects[byIndex - 1], created: false };
    }
    const selected = projects.find((project) => project.id === answer.trim());
    if (!selected) {
      throw new Error(`Unknown Maker app selection: ${answer}`);
    }
    return { project: selected, created: false };
  }
}

async function createProjectFromInit(
  parsed: ParsedArgs,
  options: {
    existingProjectConfig?: { project_id?: string; user_id?: string; sce_endpoint?: string } | null;
    pat: string;
    skipConfirm: boolean;
  }
): Promise<MakerProjectSummary> {
  const existingProjectId = options.existingProjectConfig?.project_id;
  if (existingProjectId) {
    throw new Error(
      [
        `Current directory is already bound to Maker project ${existingProjectId}.`,
        'A Maker workspace directory can only be bound to one project at a time.',
        'Please create/open a new empty directory before creating a new Maker project.',
      ].join('\n')
    );
  }

  const name = stringOption(parsed, 'name') || stringOption(parsed, 'project_name');
  if (!name && options.skipConfirm) {
    throw new Error('Missing --name in non-interactive create mode.');
  }
  const projectName = name || (await promptRequired('Enter new Maker project name'));
  return createMakerProject({
    name: projectName,
    gameType: 'sce',
    pat: options.pat,
  }).catch((error) => {
    throw appendPatRecoveryUrl(error, parsed);
  });
}

function ensureInitTargetCanRecordProject(
  targetDir: string,
  existingProjectId: string | undefined,
  selectedProjectId: string
): void {
  if (!existingProjectId || existingProjectId === selectedProjectId) {
    return;
  }

  throw new Error(
    [
      `${targetDir} is already bound to Maker project ${existingProjectId}.`,
      `You are trying to initialize Maker project ${selectedProjectId} into the same directory.`,
      'A Maker workspace directory can only be bound to one project at a time.',
      'Please switch to the directory for the existing project, or create/open a new empty directory for the new project.',
    ].join('\n')
  );
}

async function prepareDevKit(
  targetDir: string,
  ctx: CliContext,
  options: {
    preserveExisting?: boolean;
    finalizeGitignore?: boolean;
    forceInstall?: boolean;
    environment?: MakerEnvironment;
  } = {}
): Promise<void> {
  const before = inspectAiDevKit(targetDir);
  if (before.ready && !options.forceInstall) {
    try {
      const skillInstaller = installAiDevKitSkills(targetDir, {
        onStart: (event) => emitSkillInstallerStart(ctx, event),
      });
      writeDevKitStagedGitignore(
        path.join(targetDir, DEV_KIT_GITIGNORE_STAGING_FILE),
        listPresentDevKitManagedEntries(targetDir)
      );
      syncWorkBuddyDevKitSkills(targetDir, ctx);
      if (options.finalizeGitignore) {
        finalizeStagedDevKitGitignore(targetDir);
      }
      emit(
        ctx,
        'dev_kit',
        formatDevKitInstallMessage('AI dev kit already present', { skillInstaller }),
        {
          ...before,
          skillInstaller,
        }
      );
    } catch (error) {
      writeDevKitStagedGitignore(
        path.join(targetDir, DEV_KIT_GITIGNORE_STAGING_FILE),
        listPresentDevKitManagedEntries(targetDir)
      );
      if (options.finalizeGitignore) {
        finalizeStagedDevKitGitignore(targetDir);
      }
      const detail = error instanceof Error ? error.message : String(error);
      emit(ctx, 'dev_kit_warning', `AI skills install failed; clone will continue\n${detail}`, {
        error: detail,
      });
    }
    return;
  }

  try {
    const result = await installAiDevKit({
      targetDir,
      preserveExisting: options.preserveExisting,
      environment: options.environment,
      onSkillInstallerStart: (event) => emitSkillInstallerStart(ctx, event),
    });
    syncWorkBuddyDevKitSkills(targetDir, ctx);
    if (options.finalizeGitignore) {
      finalizeStagedDevKitGitignore(targetDir);
    }
    emit(ctx, 'dev_kit', formatDevKitInstallMessage('AI dev kit prepared', result), result);
    emitDevKitSkillInstallerFailure(
      ctx,
      result.skillInstaller,
      'AI skills install failed; clone will continue'
    );
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    emit(ctx, 'dev_kit_warning', `AI dev kit preparation failed; clone will continue\n${detail}`, {
      error: detail,
    });
  }
}

function syncWorkBuddyDevKitSkills(targetDir: string, ctx: CliContext): void {
  if (resolveMakerPluginDistribution()?.client !== 'workbuddy') {
    return;
  }

  try {
    const result = syncWorkBuddyProjectSkills(targetDir);
    const managedSkillPaths = [...result.installedSkills, ...result.skippedSkills].map(
      (skillName) => path.join('.workbuddy', 'skills', skillName)
    );
    if (managedSkillPaths.length > 0) {
      writeDevKitStagedGitignore(path.join(targetDir, DEV_KIT_GITIGNORE_STAGING_FILE), [
        ...listPresentDevKitManagedEntries(targetDir),
        ...managedSkillPaths,
      ]);
    }
    if (result.installedSkills.length > 0) {
      emit(
        ctx,
        'dev_kit',
        `WorkBuddy project skills installed: ${result.installedSkills.length}`,
        result
      );
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    emit(ctx, 'dev_kit_warning', `WorkBuddy project skills install failed\n${detail}`, {
      error: detail,
    });
  }
}

function formatDevKitInstallMessage(
  message: string,
  result: { skillInstaller?: { summary: string } }
): string {
  if (!result.skillInstaller) {
    return message;
  }
  return `${message}\nAI skills install result: ${result.skillInstaller.summary}`;
}

function emitSkillInstallerStart(ctx: CliContext, event: AiDevKitSkillInstallerStart): void {
  emit(ctx, 'dev_kit_skill_install_start', `AI skills install started: ${event.script}`, event);
}

function emitDevKitSkillInstallerFailure(
  ctx: CliContext,
  result: { ok: boolean; status: string; error?: string } | undefined,
  message: string
): void {
  if (!result || result.ok || result.status !== 'failed') {
    return;
  }
  const detail = result.error || 'unknown installer failure';
  emit(ctx, 'dev_kit_warning', `${message}\n${detail}`, {
    error: detail,
  });
}

function appendPatRecoveryUrl(error: unknown, _parsed: ParsedArgs): Error {
  const message = error instanceof Error ? error.message : String(error);
  if (!isPatValidationFailure(message)) {
    return error instanceof Error ? error : new Error(message);
  }

  return new Error(
    [message, '', '请运行 `taptap-maker login` 重新完成 Maker CLI 登录授权。'].join('\n')
  );
}

function isPatValidationFailure(message: string): boolean {
  return (
    /\b(?:PAT_INVALID|HTTP\s*40[13]|40[13]|unauthori[sz]ed|invalid\s+PAT|PAT\s+invalid|expired)\b/i.test(
      message
    ) || /(?:过期|失效)/.test(message)
  );
}

function installMcpConfigs(options: {
  ides: string[];
  env: MakerEnvironment;
  mcpName: string;
  launcher: MakerMcpLauncher;
  launcherEnv?: Record<string, string>;
}): McpInstallResult[] {
  return uniqueStrings(options.ides)
    .flatMap((ide) => installMcpConfig(ide, options))
    .map((result) => ({
      ...result,
      launcher_kind: options.launcher.kind,
      verified: true,
    }));
}

function installMcpConfig(ide: string, options: McpInstallOptions): McpInstallResult[] {
  try {
    return installMcpConfigUnsafe(ide, options);
  } catch (error) {
    return [
      {
        ide,
        ok: false,
        message: `✗ ${ide} MCP config update failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      },
    ];
  }
}

function installMcpConfigUnsafe(ide: string, options: McpInstallOptions): McpInstallResult[] {
  if (ide === 'codex') {
    const configPath = path.join(os.homedir(), '.codex', 'config.toml');
    const write = mergeCodexMcpConfig(configPath, withClientIde(options, 'codex'));
    return [createMcpInstallResult(ide, 'Codex', configPath, write)];
  }

  if (ide === 'cursor') {
    const configPath = path.join(os.homedir(), '.cursor', 'mcp.json');
    const write = mergeJsonMcpConfig(configPath, withClientIde(options, 'cursor'));
    return [createMcpInstallResult(ide, 'Cursor', configPath, write)];
  }

  if (ide === 'claude') {
    const claudeOptions = withClientIde(options, 'claude');
    const claudeResult = tryClaudeMcpAdd(claudeOptions);
    if (claudeResult.ok) {
      return [
        {
          ide,
          ok: true,
          changed: claudeResult.changed,
          message: claudeResult.changed
            ? '✓ Claude Code MCP config updated with claude mcp add'
            : '✓ Claude Code MCP config already current; no update required',
        },
      ];
    }
    const configPath = path.join(os.homedir(), '.claude.json');
    const write = mergeJsonMcpConfig(configPath, claudeOptions);
    return [createMcpInstallResult(ide, 'Claude fallback', configPath, write)];
  }

  if (ide === 'trae') {
    return installJsonMcpConfigTargets(
      ide,
      getTraeMcpInstallPaths(),
      'Trae',
      withClientIde(options, 'trae')
    );
  }

  if (ide === 'opencode') {
    const configPath = getOpenCodeMcpConfigPath();
    if (!fs.existsSync(configPath)) {
      return [{ ide, ok: false, message: 'Skipped OpenCode: no supported config file found' }];
    }
    const write = mergeOpenCodeMcpConfig(configPath, withClientIde(options, 'opencode'));
    const result = createMcpInstallResult(ide, 'OpenCode', configPath, write);
    if (write.rewroteJsonc) {
      result.message += '\n  Note: OpenCode config was rewritten as standard JSON.';
    }
    return [result];
  }

  if (ide === 'workbuddy') {
    const results = installJsonMcpConfigTargets(
      ide,
      getWorkBuddyMcpInstallPaths({ createPrimary: true }),
      'WorkBuddy',
      {
        ...options,
        clientIde: 'workbuddy',
        disabled: false,
      }
    );
    const trust = inspectWorkBuddyTrustState(options.mcpName);
    return results.map((result) =>
      result.ok
        ? {
            ...result,
            message: `${result.message}\n${formatWorkBuddyTrustInspection(trust)}`,
          }
        : result
    );
  }

  if (ide === 'dsh') {
    const dshOptions = withClientIde(options, 'dsh');
    const desired = createDshMakerPluginConfig({
      mcpName: dshOptions.mcpName,
      command: dshOptions.launcher.command,
      args: dshOptions.launcher.args,
      env: createMcpEnvironmentValues(dshOptions.env, dshOptions.clientIde, dshOptions.launcherEnv),
    });
    return getDshMcpInstallPaths({ mcpName: dshOptions.mcpName }).map((configPath) => {
      const write = mergeDshMakerMcpConfig(configPath, desired);
      const result = createMcpInstallResult(ide, 'DeepSeek Harness', configPath, write);
      result.message +=
        '\n  DSH watches this patch and hot-reloads the MCP plugin; no IDE restart is required.';
      return result;
    });
  }

  return [{ ide, ok: false, message: `Skipped unknown IDE: ${ide}` }];
}

function withClientIde(options: McpInstallOptions, clientIde: string): McpInstallOptions {
  return { ...options, clientIde };
}

function installJsonMcpConfigTargets(
  ide: string,
  configPaths: string[],
  label: string,
  options: McpInstallOptions
): McpInstallResult[] {
  if (configPaths.length === 0) {
    return [{ ide, ok: false, message: `Skipped ${label}: no supported config file found` }];
  }

  return configPaths.map((configPath) => {
    try {
      const write = mergeJsonMcpConfig(configPath, options);
      return createMcpInstallResult(ide, label, configPath, write);
    } catch (error) {
      return {
        ide,
        ok: false,
        path: configPath,
        message: `✗ ${label} MCP config update failed for ${configPath}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      };
    }
  });
}

function createMcpInstallResult(
  ide: string,
  label: string,
  configPath: string,
  write: ConfigWriteResult
): McpInstallResult {
  return {
    ide,
    ok: true,
    path: configPath,
    changed: write.changed,
    backupPath: write.backupPath,
    message: formatMcpInstallMessage(label, configPath, write),
  };
}

function getDefaultMcpInstallIdes(): string[] {
  // --ide is legacy compatibility only. Every newly supported client must add a reliable
  // local detector here so normal install/init/upgrade never requires a client argument.
  const ides = ['codex', 'cursor', 'claude'];
  if (getTraeMcpInstallPaths().length > 0) {
    ides.push('trae');
  }
  if (fs.existsSync(getOpenCodeMcpConfigPath())) {
    ides.push('opencode');
  }
  if (getWorkBuddyMcpInstallPaths().length > 0) {
    ides.push('workbuddy');
  }
  if (fs.existsSync(getDshHome())) {
    ides.push('dsh');
  }
  return ides;
}

function getTraeMcpInstallPaths(): string[] {
  const soloPaths = getExistingTraeUserConfigPaths(getTraeSoloMcpConfigPaths());
  const unverifiedPaths = getExistingConfigPaths(getTraeUnverifiedMcpConfigPaths());
  return uniqueStrings([...soloPaths, ...unverifiedPaths]);
}

function getExistingTraeUserConfigPaths(paths: string[]): string[] {
  const seen = new Set<string>();
  return paths.filter((configPath) => {
    const key = normalizeConfigPathKey(configPath);
    if (seen.has(key) || !fs.existsSync(path.dirname(configPath))) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function getExistingConfigPaths(paths: string[]): string[] {
  const seen = new Set<string>();
  return paths.filter((configPath) => {
    const key = normalizeConfigPathKey(configPath);
    if (seen.has(key) || !fs.existsSync(configPath)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function normalizeConfigPathKey(configPath: string): string {
  const resolved = path.resolve(configPath);
  return process.platform === 'win32' || process.platform === 'darwin'
    ? resolved.toLowerCase()
    : resolved;
}

function getTraeSoloMcpConfigPaths(): string[] {
  if (process.platform === 'win32') {
    const roaming = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    return [
      path.join(roaming, 'TRAE SOLO', 'User', 'mcp.json'),
      path.join(roaming, 'TRAE SOLO CN', 'User', 'mcp.json'),
    ];
  }

  const appSupport = path.join(os.homedir(), 'Library', 'Application Support');
  return [
    path.join(appSupport, 'TRAE SOLO CN', 'User', 'mcp.json'),
    path.join(appSupport, 'TRAE SOLO', 'User', 'mcp.json'),
  ];
}

function getTraeUnverifiedMcpConfigPaths(): string[] {
  if (process.platform === 'win32') {
    const roaming = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    return [
      path.join(roaming, 'Trae', 'User', 'mcp.json'),
      path.join(roaming, 'TRAE', 'User', 'mcp.json'),
      path.join(roaming, 'Trae CN', 'User', 'mcp.json'),
    ];
  }

  const appSupport = path.join(os.homedir(), 'Library', 'Application Support');
  return [
    path.join(appSupport, 'Trae', 'User', 'mcp.json'),
    path.join(appSupport, 'TRAE', 'User', 'mcp.json'),
    path.join(appSupport, 'Trae CN', 'User', 'mcp.json'),
  ];
}

function getOpenCodeMcpConfigPath(): string {
  return path.join(os.homedir(), '.config', 'opencode', 'opencode.jsonc');
}

function getWorkBuddyHome(): string {
  return path.join(os.homedir(), '.workbuddy');
}

function getWorkBuddyMcpInstallPaths(options: { createPrimary?: boolean } = {}): string[] {
  const primary = path.join(getWorkBuddyHome(), 'mcp.json');
  if (fs.existsSync(primary) || options.createPrimary) {
    return [primary];
  }
  const legacy = path.join(getWorkBuddyHome(), '.mcp.json');
  if (fs.existsSync(legacy)) {
    return [legacy];
  }
  return [];
}

function inspectWorkBuddyTrustState(mcpName: string): WorkBuddyTrustInspection {
  const workbuddyHome = getWorkBuddyHome();
  const connectorsDir = path.join(workbuddyHome, 'connectors');
  const accounts: WorkBuddyConnectorState[] = [];
  const stateFiles: string[] = [];

  if (!fs.existsSync(connectorsDir)) {
    return {
      status: 'not_found',
      mcp_name: mcpName,
      workbuddy_home: workbuddyHome,
      connectors_dir: connectorsDir,
      state_files: [],
      accounts,
    };
  }

  for (const entry of fs.readdirSync(connectorsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) {
      continue;
    }
    const statePath = path.join(connectorsDir, entry.name, 'connector-states.json');
    if (!fs.existsSync(statePath)) {
      continue;
    }
    stateFiles.push(statePath);
    let state: Record<string, unknown>;
    try {
      state = readJsonObject(statePath);
    } catch {
      continue;
    }
    accounts.push({
      account_id: entry.name,
      path: statePath,
      enabled: asStringArray(state.enabled).includes(mcpName),
      ever_connected: asStringArray(state.everConnected).includes(mcpName),
      user_disabled: asStringArray(state.userDisabled).includes(mcpName),
    });
  }

  const trusted = accounts.some((account) => account.enabled && !account.user_disabled);
  return {
    status: trusted ? 'trusted' : stateFiles.length > 0 ? 'pending' : 'not_found',
    mcp_name: mcpName,
    workbuddy_home: workbuddyHome,
    connectors_dir: connectorsDir,
    state_files: stateFiles,
    accounts,
  };
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string')
    : [];
}

function formatWorkBuddyTrustInspection(inspection: WorkBuddyTrustInspection): string {
  const lines = [
    'WorkBuddy MCP trust',
    `- config_server: ${inspection.mcp_name}`,
    '- config_requirement: mcp.json mcpServers entry must include "disabled": false.',
    `- trust_storage: ${getReadableWorkBuddyTrustPath()}`,
  ];

  if (inspection.status === 'trusted') {
    const trustedAccounts = inspection.accounts
      .filter((account) => account.enabled && !account.user_disabled)
      .map((account) => account.account_id);
    lines.push(`- status: trusted (${trustedAccounts.join(', ')})`);
    lines.push('- next_action: none');
    return lines.join('\n');
  }

  if (inspection.status === 'pending') {
    lines.push('- status: pending_user_trust');
    lines.push(`- state_files: ${inspection.state_files.join(', ')}`);
  } else {
    lines.push('- status: trust_state_not_found');
    lines.push(`- checked: ${inspection.connectors_dir}`);
  }

  lines.push(
    `- expected_state: enabled includes "${inspection.mcp_name}" and userDisabled does not include it.`
  );
  lines.push(
    `- next_action: Open WorkBuddy MCP settings, enable/trust ${inspection.mcp_name}, then reconnect or restart WorkBuddy.`
  );
  return lines.join('\n');
}

function getReadableWorkBuddyTrustPath(): string {
  return process.platform === 'win32'
    ? '%USERPROFILE%\\.workbuddy\\connectors\\<account-id>\\connector-states.json'
    : '~/.workbuddy/connectors/<account-id>/connector-states.json';
}

function mergeJsonMcpConfig(configPath: string, options: McpInstallOptions): ConfigWriteResult {
  const existing = readJsonObject(configPath);
  const mcpServers = asObject(existing.mcpServers);
  const desired = createJsonMcpServerConfig(options);
  if (deepJsonEqual(mcpServers[options.mcpName], desired)) {
    return { changed: false };
  }
  mcpServers[options.mcpName] = desired;
  existing.mcpServers = mcpServers;
  return writeConfigWithTapTapBackupIfChanged(
    configPath,
    `${JSON.stringify(existing, null, 2)}\n`,
    (updated) => validateJsonMcpServersConfig(updated, options)
  );
}

function mergeOpenCodeMcpConfig(configPath: string, options: McpInstallOptions): ConfigWriteResult {
  const rawContent = fs.readFileSync(configPath, 'utf8');
  const rewroteJsonc = normalizeJsonConfigContent(rawContent, { jsonc: true }) !== rawContent;
  const existing = readJsonObject(configPath, { jsonc: true });
  const mcp = asObject(existing.mcp);
  const desired = createOpenCodeMcpServerConfig(options);
  const legacyMcpServers = asObject(existing.mcpServers);
  if (
    deepJsonEqual(mcp[options.mcpName], desired) &&
    !Object.prototype.hasOwnProperty.call(legacyMcpServers, options.mcpName) &&
    existing.$schema === 'https://opencode.ai/config.json'
  ) {
    return { changed: false, rewroteJsonc: false };
  }
  mcp[options.mcpName] = desired;
  existing.mcp = mcp;

  const mcpServers = legacyMcpServers;
  if (Object.prototype.hasOwnProperty.call(mcpServers, options.mcpName)) {
    delete mcpServers[options.mcpName];
    if (Object.keys(mcpServers).length === 0) {
      delete existing.mcpServers;
    } else {
      existing.mcpServers = mcpServers;
    }
  }

  if (!existing.$schema) {
    existing.$schema = 'https://opencode.ai/config.json';
  }

  const write = writeConfigWithTapTapBackupIfChanged(
    configPath,
    `${JSON.stringify(existing, null, 2)}\n`,
    (updated) => validateOpenCodeMcpConfig(updated, options)
  );
  return { ...write, rewroteJsonc: write.changed && rewroteJsonc };
}

function mergeCodexMcpConfig(configPath: string, options: McpInstallOptions): ConfigWriteResult {
  const existing = fs.existsSync(configPath) ? fs.readFileSync(configPath, 'utf8') : '';
  const withoutOld = removeCodexMcpTables(existing, options.mcpName).trimEnd();
  const launch = options.launcher;
  const envValues = createMcpEnvironmentValues(options.env, options.clientIde, options.launcherEnv);
  const envSection =
    Object.keys(envValues).length === 0
      ? []
      : [
          '',
          `[mcp_servers."${options.mcpName}".env]`,
          ...Object.entries(envValues).map(
            ([key, value]) => `${key} = "${escapeTomlString(value)}"`
          ),
        ];
  const section = [
    `[mcp_servers."${options.mcpName}"]`,
    `command = "${escapeTomlString(launch.command)}"`,
    `args = [${launch.args.map((arg) => `"${escapeTomlString(arg)}"`).join(', ')}]`,
    ...envSection,
    '',
  ].join('\n');
  return writeConfigWithTapTapBackupIfChanged(
    configPath,
    [withoutOld, section].filter(Boolean).join('\n\n'),
    (updated) => {
      const duplicates = findCodexMcpTableDuplicates(updated, options.mcpName);
      if (duplicates.length > 0) {
        throw new Error(
          `Codex MCP config update would create duplicate table(s): ${duplicates.join(
            ', '
          )}. Restored previous config.`
        );
      }
    }
  );
}

function tryClaudeMcpAdd(options: McpInstallOptions): { ok: boolean; changed: boolean } {
  const configPath = path.join(os.homedir(), '.claude.json');
  try {
    const existing = readJsonObject(configPath);
    const server = asObject(asObject(existing.mcpServers)[options.mcpName]);
    if (deepJsonEqual(server, createJsonMcpServerConfig(options))) {
      return { ok: true, changed: false };
    }
  } catch {
    // Let the official CLI attempt the update. The fallback writer will retain
    // its existing validation and recovery behavior if the CLI cannot repair it.
  }

  const npxLaunch = options.launcher;
  const claudeArgs = [
    'mcp',
    'add',
    '--scope',
    'user',
    '--transport',
    'stdio',
    ...Object.entries(
      createMcpEnvironmentValues(options.env, options.clientIde, options.launcherEnv)
    ).flatMap(([key, value]) => ['--env', `${key}=${value}`]),
    options.mcpName,
    '--',
    ...npxLaunch.commandAndArgs,
  ];
  const claude = getWindowsCmdLaunchCommand('claude.cmd', claudeArgs);
  const result = spawnSync(
    process.platform === 'win32' ? claude.command : 'claude',
    process.platform === 'win32' ? claude.args : claudeArgs,
    { encoding: 'utf8' }
  );
  if (result.status !== 0) {
    return { ok: false, changed: false };
  }

  try {
    const updated = readJsonObject(configPath);
    const server = asObject(asObject(updated.mcpServers)[options.mcpName]);
    return deepJsonEqual(server, createJsonMcpServerConfig(options))
      ? { ok: true, changed: true }
      : { ok: false, changed: false };
  } catch {
    return { ok: false, changed: false };
  }
}

function createJsonMcpServerConfig(options: McpInstallOptions): {
  command: string;
  args: string[];
  env?: Record<string, string>;
  disabled?: boolean;
} {
  const launch = options.launcher;
  return {
    command: launch.command,
    args: launch.args,
    ...createOptionalMcpEnvironment(options.env, 'env', options.clientIde, options.launcherEnv),
    ...(options.disabled !== undefined ? { disabled: options.disabled } : {}),
  };
}

function createOpenCodeMcpServerConfig(options: McpInstallOptions): {
  type: 'local';
  command: string[];
  enabled: true;
  environment?: Record<string, string>;
} {
  return {
    type: 'local',
    command: options.launcher.commandAndArgs,
    ...createOptionalMcpEnvironment(
      options.env,
      'environment',
      options.clientIde,
      options.launcherEnv
    ),
    enabled: true,
  };
}

function createOptionalMcpEnvironment<Key extends 'env' | 'environment'>(
  env: MakerEnvironment,
  key: Key,
  clientIde?: string,
  launcherEnv?: Record<string, string>
): Record<Key, Record<string, string>> | Record<string, never> {
  const values = createMcpEnvironmentValues(env, clientIde, launcherEnv);
  if (Object.keys(values).length === 0) {
    return {};
  }
  return {
    [key]: values,
  } as Record<Key, Record<string, string>>;
}

function createMcpEnvironmentValues(
  env: MakerEnvironment,
  clientIde?: string,
  launcherEnv?: Record<string, string>
): Record<string, string> {
  const values: Record<string, string> = { ...launcherEnv };
  if (env !== 'production') {
    values.TAPTAP_MCP_ENV = env;
  }
  if (clientIde) {
    values.TAPTAP_MCP_CLIENT_IDE = clientIde;
  }
  return values;
}

function getWindowsCmdLaunchCommand(
  command: string,
  args: string[]
): { command: string; args: string[] } {
  return { command: 'cmd.exe', args: ['/d', '/s', '/c', command, ...args] };
}

function rejectPackageOption(parsed: ParsedArgs): void {
  if (Object.prototype.hasOwnProperty.call(parsed.options, 'package')) {
    throw new Error(
      '--package is no longer supported. @taptap/maker uses its packaged runtime; select only --launcher self or npx.'
    );
  }
}

function readJsonObject(
  filePath: string,
  options: { jsonc?: boolean } = {}
): Record<string, unknown> {
  if (!fs.existsSync(filePath)) {
    return {};
  }
  const raw = fs.readFileSync(filePath, 'utf8');
  try {
    const normalized = normalizeJsonConfigContent(raw, options);
    const parsed = JSON.parse(normalized);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('top-level value must be an object');
    }
    return parsed as Record<string, unknown>;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`Invalid JSON in ${filePath}: ${detail}`);
  }
}

function asObject(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function validateJsonMcpServersConfig(content: string, options: McpInstallOptions): void {
  const parsed = parseGeneratedJsonObject(content);
  const server = asObject(asObject(parsed.mcpServers)[options.mcpName]);
  const expected = createJsonMcpServerConfig(options);
  if (!deepJsonEqual(server, expected)) {
    throw new Error(`Generated MCP config for ${options.mcpName} failed validation.`);
  }
}

function validateOpenCodeMcpConfig(content: string, options: McpInstallOptions): void {
  const parsed = parseGeneratedJsonObject(content);
  const server = asObject(asObject(parsed.mcp)[options.mcpName]);
  const expected = createOpenCodeMcpServerConfig(options);
  if (!deepJsonEqual(server, expected)) {
    throw new Error(`Generated OpenCode MCP config for ${options.mcpName} failed validation.`);
  }
  const legacyServer = asObject(parsed.mcpServers)[options.mcpName];
  if (legacyServer !== undefined) {
    throw new Error(
      `Generated OpenCode config still contains legacy mcpServers.${options.mcpName}.`
    );
  }
}

function parseGeneratedJsonObject(content: string): Record<string, unknown> {
  const parsed = JSON.parse(stripLeadingBom(content));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Generated JSON config top-level value must be an object.');
  }
  return parsed as Record<string, unknown>;
}

function deepJsonEqual(left: unknown, right: unknown): boolean {
  return JSON.stringify(sortJsonObjectKeys(left)) === JSON.stringify(sortJsonObjectKeys(right));
}

function sortJsonObjectKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortJsonObjectKeys);
  }
  if (!value || typeof value !== 'object') {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => [key, sortJsonObjectKeys(item)])
  );
}

function normalizeJsonConfigContent(content: string, options: { jsonc?: boolean } = {}): string {
  const withoutBom = stripLeadingBom(content);
  return options.jsonc ? normalizeJsonc(withoutBom) : withoutBom;
}

function stripLeadingBom(content: string): string {
  return content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;
}

function normalizeJsonc(content: string): string {
  return removeTrailingCommas(stripJsonComments(content));
}

function stripJsonComments(content: string): string {
  let result = '';
  let inString = false;
  let escaped = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let index = 0; index < content.length; index += 1) {
    const char = content[index];
    const next = content[index + 1];

    if (inLineComment) {
      if (char === '\n' || char === '\r') {
        inLineComment = false;
        result += char;
      }
      continue;
    }

    if (inBlockComment) {
      if (char === '*' && next === '/') {
        inBlockComment = false;
        index += 1;
      } else if (char === '\n' || char === '\r') {
        result += char;
      }
      continue;
    }

    if (inString) {
      result += char;
      if (escaped) {
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }

    if (char === '"') {
      inString = true;
      result += char;
      continue;
    }

    if (char === '/' && next === '/') {
      inLineComment = true;
      index += 1;
      continue;
    }

    if (char === '/' && next === '*') {
      inBlockComment = true;
      index += 1;
      continue;
    }

    result += char;
  }

  return result;
}

function removeTrailingCommas(content: string): string {
  let result = '';
  let inString = false;
  let escaped = false;

  for (let index = 0; index < content.length; index += 1) {
    const char = content[index];
    if (inString) {
      result += char;
      if (escaped) {
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }

    if (char === '"') {
      inString = true;
      result += char;
      continue;
    }

    if (char === ',') {
      let lookahead = index + 1;
      while (/\s/.test(content[lookahead] || '')) {
        lookahead += 1;
      }
      if (content[lookahead] === '}' || content[lookahead] === ']') {
        continue;
      }
    }

    result += char;
  }

  return result;
}

function formatMcpInstallMessage(
  label: string,
  configPath: string,
  write: ConfigWriteResult
): string {
  if (!write.changed) {
    return `✓ ${label} MCP config unchanged: ${configPath}`;
  }
  return [
    `✓ ${label} MCP config updated: ${configPath}`,
    write.backupPath ? `  Backup: ${write.backupPath}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function saveInitState(targetDir: string, state: Record<string, unknown>): void {
  fs.mkdirSync(getMakerHome(), { recursive: true });
  const key = crypto
    .createHash('sha256')
    .update(path.resolve(targetDir))
    .digest('hex')
    .slice(0, 16);
  fs.writeFileSync(
    path.join(getMakerHome(), `init-state-${key}.json`),
    `${JSON.stringify({ ...state, updated_at: new Date().toISOString() }, null, 2)}\n`,
    'utf8'
  );
}

const MAKER_PROJECT_DEFAULT_TEXT_LIMIT = 40;

type MakerProjectListFormatOptions = {
  showAll?: boolean;
};

function getProjectActivityTime(project: MakerProjectSummary): number {
  const value = project.lastConversationAt || project.lastAccessedAt || project.createdAt;
  if (!value) {
    return 0;
  }
  const time = Date.parse(value);
  return Number.isNaN(time) ? 0 : time;
}

function sortProjectsByRecentActivity(projects: MakerProjectSummary[]): MakerProjectSummary[] {
  return projects
    .map((project, index) => ({ project, index }))
    .sort((left, right) => {
      const timeDiff = getProjectActivityTime(right.project) - getProjectActivityTime(left.project);
      return timeDiff || left.index - right.index;
    })
    .map(({ project }) => project);
}

function formatProjectListItem(project: MakerProjectSummary, index: number): string {
  const name = project.name || '(unnamed)';
  const lastActive = project.lastConversationAt || project.lastAccessedAt || project.createdAt;
  return `${index + 1}. ${name}  id=${project.id}${
    lastActive ? `  last_active=${lastActive}` : ''
  }`;
}

function rejectRemovedAppsPaginationOptions(parsed: ParsedArgs): void {
  const removed = ['limit', 'offset'].filter((key) => parsed.options[key] !== undefined);
  if (removed.length === 0) {
    return;
  }
  throw new Error(
    `taptap-maker apps no longer supports ${removed
      .map((key) => `--${key}`)
      .join(
        ' / '
      )}. Use --all for the full human-readable list, or --json for the machine-readable output.`
  );
}

export function formatMakerProjectList(
  projects: MakerProjectSummary[],
  options: MakerProjectListFormatOptions = {}
): string {
  if (projects.length === 0) {
    return ['No Maker apps found.', '', '0，创建新项目 / 0. Create a new Maker project'].join('\n');
  }
  const sortedProjects = sortProjectsByRecentActivity(projects);
  const showAll = options.showAll === true;
  const visibleProjects = showAll
    ? sortedProjects
    : sortedProjects.slice(0, MAKER_PROJECT_DEFAULT_TEXT_LIMIT);
  const hiddenCount = sortedProjects.length - visibleProjects.length;
  return [
    `Maker apps (${projects.length})`,
    hiddenCount > 0
      ? `Showing ${visibleProjects.length} most recently active apps, sorted by last activity. ${hiddenCount} more hidden. Run \`taptap-maker apps --all\` to show all, or use \`--json\` for the complete machine-readable list.`
      : `Showing all ${visibleProjects.length} Maker apps, sorted by last activity.`,
    '0，创建新项目 / 0. Create a new Maker project',
    '',
    ...visibleProjects.map((project, index) => formatProjectListItem(project, index)),
    '',
    '0，创建新项目 / 0. Create a new Maker project',
  ]
    .filter((line) => line !== '')
    .join('\n');
}

function emit(
  ctx: CliContext,
  step: string,
  message: string,
  data?: unknown,
  status: 'ok' | 'warning' | 'action_required' | 'error' = 'ok'
): void {
  const safeMessage = String(sanitizeDiagnosticValue(message));
  const safeData = data === undefined ? undefined : sanitizeDiagnosticValue(data);
  if (ctx.json) {
    writeJson({ step, status, message: safeMessage, data: safeData });
    return;
  }
  process.stdout.write(`${safeMessage}\n`);
}

function emitProgress(ctx: CliContext, step: string, progress: MakerProjectProgress): void {
  if (ctx.json) {
    writeJson({ step, status: 'progress', progress });
    return;
  }
  process.stdout.write(`- ${progress.phase || step}: ${progress.message}\n`);
}

function writeJson(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value)}\n`);
}

async function promptRequired(label: string): Promise<string> {
  if (!process.stdin.isTTY) {
    throw new Error(`${label} is required in non-interactive mode.`);
  }
  const rl = readline.createInterface({ input, output });
  // stdin EOF (Ctrl+D, detached terminal) closes the interface without settling the
  // pending question promise; without this guard the prompt awaits forever.
  let settled = false;
  const closed = new Promise<never>((_, reject) => {
    rl.once('close', () => {
      if (!settled) {
        reject(new Error(`${label} input closed before a value was provided.`));
      }
    });
  });
  try {
    const answer = await Promise.race([rl.question(`${label}: `), closed]);
    if (!answer.trim()) {
      throw new Error(`${label} cannot be empty.`);
    }
    return answer.trim();
  } finally {
    settled = true;
    rl.close();
  }
}

function warnPatArgExposure(): void {
  process.stderr.write(PAT_ARG_WARNING);
}

function formatUnknownCommand(command: string[]): string {
  if (command.length === 0) {
    return '(empty)';
  }

  const [primary, secondary] = command;
  if (!secondary) {
    return primary;
  }

  return `${primary} ${isKnownSubcommand(primary, secondary) ? secondary : '<redacted>'}`;
}

function isKnownSubcommand(command: string, subcommand: string): boolean {
  return (
    (command === 'pat' && subcommand === 'set') ||
    (command === 'mcp' &&
      (subcommand === 'install' || subcommand === 'verify' || subcommand === 'report')) ||
    (command === 'agents' && subcommand === 'update') ||
    (command === 'user-skills' && subcommand === 'pull') ||
    command === 'upgrade' ||
    (command === 'dev-kit' && subcommand === 'update') ||
    (command === 'logs' && subcommand === 'watch') ||
    (command === 'python' &&
      (subcommand === 'doctor' || subcommand === 'setup' || subcommand === 'path')) ||
    (command === 'lua-lsp' && (subcommand === 'doctor' || subcommand === 'setup'))
  );
}

function stringOption(parsed: ParsedArgs, key: string): string | undefined {
  const value = parsed.options[key];
  return typeof value === 'string' ? value : undefined;
}

function booleanOption(parsed: ParsedArgs, key: string): boolean {
  return parsed.options[key] === true || parsed.options[key] === 'true';
}

function numberOption(parsed: ParsedArgs, key: string): number | undefined {
  const value = parsed.options[key];
  if (value === undefined || value === true || value === false) {
    return undefined;
  }
  const number = Number(value);
  if (!Number.isFinite(number)) {
    throw new Error(`Invalid --${key.replace(/_/g, '-')} value: ${value}`);
  }
  return number;
}

function parseDurationMs(value: string): number {
  const match = /^(\d+(?:\.\d+)?)(ms|s)?$/.exec(value.trim());
  if (!match) {
    throw new Error('Invalid --interval value. Use seconds, or suffix with s/ms.');
  }
  const amount = Number(match[1]);
  const unit = match[2] || 's';
  return unit === 's' ? amount * 1000 : amount;
}

function makerEnvOption(parsed: ParsedArgs): MakerEnvironment {
  if (parsed.options.target_dir !== undefined && !stringOption(parsed, 'target_dir')?.trim())
    throw new Error('--target-dir 不能为空；不会回退到当前目录。');
  const env = stringOption(parsed, 'env');
  if (env === 'rnd' || env === 'production') {
    return env;
  }
  if (parsed.options.env !== undefined)
    throw new Error('--env 只接受 production 或 rnd；不会回退到其他环境。');
  const targetDir = stringOption(parsed, 'target_dir');
  return getMakerEnvironment(undefined, targetDir ? path.resolve(targetDir) : process.cwd());
}

function makerMcpConfigEnvOption(parsed: ParsedArgs): MakerEnvironment {
  return stringOption(parsed, 'env') === 'rnd' ? 'rnd' : 'production';
}

function mcpVerifyModeOption(parsed: ParsedArgs): 'npx' | 'self' {
  const mode = stringOption(parsed, 'mode') || 'self';
  if (mode === 'npx' || mode === 'self') {
    return mode;
  }
  throw new Error('Invalid mcp verify --mode. Use npx or self.');
}

function mcpLauncherOption(parsed: ParsedArgs): 'npx' | 'self' {
  const launcher = stringOption(parsed, 'launcher') || 'self';
  if (launcher === 'npx' || launcher === 'self') {
    return launcher;
  }
  throw new Error('Invalid --launcher value. Use self or npx.');
}

/**
 * Parse a comma- and/or whitespace-separated list of IDE keys
 * (e.g. "codex,cursor,claude" or "codex cursor claude").
 *
 * Splits on both commas AND whitespace. Whitespace is intentional: Windows
 * PowerShell 5.1 parses an unquoted `--ide codex,cursor,claude` as an array and
 * passes it to the native command as a single space-joined argument
 * ("codex cursor claude"). Splitting on whitespace too lets that mangled form
 * still resolve to three valid IDEs instead of one unknown IDE. IDE keys never
 * contain spaces, so this is safe — do not narrow it back to commas only.
 */
function parseIdeList(value: string): string[] {
  return value
    .split(/[\s,]+/)
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

function uniqueStrings(values: string[]): string[] {
  return Array.from(new Set(values));
}

function mask(value: string): string {
  if (value.length <= 12) {
    return '***';
  }
  return `${value.slice(0, 6)}...${value.slice(-4)}`;
}

function indent(value: string): string {
  return value
    .split('\n')
    .map((line) => `  ${line}`)
    .join('\n');
}

function formatShellCommand(parts: string[]): string {
  return parts
    .map((part) => (/\s/.test(part) ? `"${part.replace(/(["\\$`])/g, '\\$1')}"` : part))
    .join(' ');
}

async function readStdinText(): Promise<string> {
  const chunks: string[] = [];
  let length = 0;
  const maxLength = 256 * 1024;
  for await (const chunk of input) {
    const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8');
    const remaining = maxLength - length;
    if (remaining <= 0) {
      break;
    }
    chunks.push(text.slice(0, remaining));
    length += Math.min(text.length, remaining);
  }
  return chunks.join('');
}

function parseBooleanFlagValue(
  raw: string | boolean | undefined,
  optionName: string
): boolean | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw === 'boolean') return raw;
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'true' || normalized === '1' || normalized === 'on' || normalized === 'yes') {
    return true;
  }
  if (normalized === 'false' || normalized === '0' || normalized === 'off' || normalized === 'no') {
    return false;
  }
  throw new Error(`${optionName} 必须是 true 或 false。`);
}

function runSettingsCli(subcommand: string | undefined, parsed: ParsedArgs, ctx: CliContext): void {
  const action = subcommand || 'get';
  const rawTargetDir = stringOption(parsed, 'target_dir');
  let projectDir: string | undefined;
  if (rawTargetDir) {
    projectDir = path.resolve(rawTargetDir);
  } else {
    const identified = identifyMakerProject({ cwd: process.cwd() });
    if (identified.projectRoot) {
      projectDir = identified.projectRoot;
    }
  }
  const settingsFile = defaultWorkbenchSettingsPath();

  if (action === 'get') {
    const resolved = readWorkbenchSettings(settingsFile, projectDir ? { projectDir } : undefined);
    if (ctx.json) {
      process.stdout.write(`${JSON.stringify({ ok: true, ...resolved }, null, 2)}\n`);
    } else {
      process.stdout.write(
        [
          `TapTap Maker 偏好设置（作用域：${resolved.scope === 'project' ? '当前项目' : '全局默认'}）`,
          `- 查看改动效果（构建与预览）: ${resolved.buildPreviewPreference} [${resolved.sources.buildPreviewPreference}]`,
          `- 素材创作（画布/对话）: ${resolved.canvasCreationPreference} [${resolved.sources.canvasCreationPreference}]`,
          `- 游戏 UI 制作: ${resolved.uiWorkflowPreference} [${resolved.sources.uiWorkflowPreference}]`,
          `- 启动自动开启制造工作台: ${resolved.autoOpenWorkbench ? '开启' : '关闭'} [${resolved.sources.autoOpenWorkbench}]`,
          ...(resolved.overriddenKeys.length
            ? [`- 本项目覆盖项: ${resolved.overriddenKeys.join(', ')}`]
            : []),
        ].join('\n') + '\n'
      );
    }
    return;
  }

  if (action === 'set') {
    const rawScope = stringOption(parsed, 'scope');
    const scope: 'global' | 'project' =
      rawScope === undefined
        ? 'global'
        : rawScope === 'global' || rawScope === 'project'
          ? rawScope
          : (() => {
              throw new Error('--scope 必须是 global 或 project。');
            })();
    if (scope === 'project' && !projectDir) {
      throw new Error('设置项目级偏好时需要提供 --target-dir，或在已绑定的 Maker 项目目录内运行。');
    }
    const patch: Record<string, unknown> = {};
    const buildPref = stringOption(parsed, 'build_preview_preference');
    if (buildPref !== undefined) patch.buildPreviewPreference = buildPref;
    const canvasPref = stringOption(parsed, 'canvas_creation_preference');
    if (canvasPref !== undefined) patch.canvasCreationPreference = canvasPref;
    const uiPref = stringOption(parsed, 'ui_workflow_preference');
    if (uiPref !== undefined) patch.uiWorkflowPreference = uiPref;
    const autoOpen = parseBooleanFlagValue(
      parsed.options.auto_open_workbench,
      '--auto-open-workbench'
    );
    if (autoOpen !== undefined) patch.autoOpenWorkbench = autoOpen;

    let resetKeys: WorkflowPreferenceKey[] | undefined;
    const rawResetKeys = stringOption(parsed, 'reset_keys');
    if (rawResetKeys) {
      resetKeys = rawResetKeys
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
        .map((item) => {
          if (!isWorkflowPreferenceKey(item)) {
            throw new Error(`不支持重置的偏好字段：${item}`);
          }
          return item;
        });
    } else if (booleanOption(parsed, 'reset')) {
      resetKeys = [...WORKFLOW_PREFERENCE_KEYS];
    }

    const saved = saveWorkbenchSettings(
      {
        scope,
        ...(projectDir ? { projectDir } : {}),
        ...(Object.keys(patch).length ? { patch } : {}),
        ...(resetKeys?.length ? { resetKeys } : {}),
      },
      settingsFile
    );
    if (ctx.json) {
      process.stdout.write(`${JSON.stringify({ ok: true, ...saved }, null, 2)}\n`);
    } else {
      process.stdout.write(
        `已保存 TapTap Maker 偏好设置（${scope === 'project' ? '当前项目' : '全局默认'}）。\n`
      );
    }
    return;
  }

  throw new Error(`Unsupported settings command: ${action}. Use "settings get" or "settings set".`);
}

export function formatCliError(error: unknown): string {
  if (error instanceof MakerGitNotFoundError) {
    return error.message;
  }
  return error instanceof Error ? error.message : String(error);
}
