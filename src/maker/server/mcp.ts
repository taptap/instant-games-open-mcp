/**
 * taptap-maker MCP server mode.
 */

import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
  McpError,
  ErrorCode,
} from '@modelcontextprotocol/sdk/types.js';
import type {
  Root,
  ProgressToken,
  ServerNotification,
  ServerRequest,
  Tool,
} from '@modelcontextprotocol/sdk/types.js';
import type { RequestHandlerExtra } from '@modelcontextprotocol/sdk/shared/protocol.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { MakerStdioClient as Client } from './stdioClient.js';
import { identifyMakerProject, formatIdentifyHint } from './identify.js';
import { HiddenStdioClientTransport } from './hiddenStdioTransport.js';
import { closeTrackedMakerChildTransports, trackMakerChildTransport } from './childTransports.js';
import { logLifecycleEvent } from '../lifecycle.js';
import {
  getPatPath,
  getTapAuthPath,
  loadProjectConfig,
  loadJwt,
  loadPat,
  loadTapAuth,
} from '../storage.js';
import {
  getMakerProjectKind,
  listMakerProjects,
  requireRegularMakerProject,
} from '../cli/projects.js';
import {
  inspectMakerDirectoryGitStatus,
  inspectMakerRemoteSyncStatus,
  isPlatformResourceAliasRejection,
  pushMakerProject,
  readMakerProjectLocalChanges,
  type PushMakerProjectOptions,
  type PushMakerProjectResult,
  type MakerRemoteSyncStatus,
  type MakerProjectProgress,
  type MakerProjectProgressHandler,
  type MakerGitFailure,
} from '../git/index.js';
import {
  getMakerEndpoints,
  getMakerEnvironment,
  getMakerWebUrl,
  requireMakerEndpoint,
  type MakerEnvironment,
} from '../config.js';
import { getUserIdFromMakerJwt } from '../auth/jwt.js';
import { isMakerMacExpiredFailure } from '../auth/macExpired.js';
import { requestTapAuthWithPat } from '../auth/patTap.js';
import {
  MakerGitNotFoundError,
  checkGitEnvironment,
  formatGitEnvironmentStatus,
  isGitSpawnDenied,
} from '../system/git.js';
import {
  checkMakerPythonEnvironment,
  formatMakerPythonEnvironmentStatus,
} from '../system/python.js';
import {
  checkMakerLuaLspEnvironment,
  formatMakerLuaLspEnvironmentStatus,
} from '../system/luaLsp.js';
import { formatMakerSkillStatus } from '../cli/skill.js';
import {
  formatMakerPluginUpdateAction,
  resolveMakerPluginDistribution,
} from '../pluginDistribution.js';
import { formatMakerAgentsPolicyStatus } from '../cli/agentsPolicy.js';
import {
  DEV_KIT_GITIGNORE_STAGING_FILE,
  checkAiDevKitUpdate,
  inspectAiDevKit,
  inspectAiDevKitSkillInstallStatus,
  type AiDevKitUpdateStatus,
  type AiDevKitStatus,
} from '../cli/devKit.js';
import {
  normalizeRuntimeLogQueryResult,
  writeRuntimeLogRawResponse,
  type RuntimeLogQueryArgs,
  type RuntimeLogQueryResult,
} from './runtimeLogs.js';
import {
  formatMakerPackageUpdateStatus,
  getMakerPackageUpdateStatus,
  startMakerPackageUpdateCheck,
} from '../versionCheck.js';
import {
  formatMakerProjectInitializationStatus,
  inspectMakerProjectInitialization,
} from '../projectInitialization.js';
import {
  formatMakerProjectHealthStatus,
  formatMakerProjectSettingsStatus,
  inspectMakerProjectHealth,
  inspectMakerProjectSettings,
  isMakerProjectSettingsBlocking,
  type MakerProjectHealth,
  type MakerProjectSettingsStatus,
} from '../projectSettings.js';
import { inspectMakerQrcodePreflight } from '../qrcodePreflight.js';
import {
  CREATE_3D_ASSET_PROXY_TOOL_NAME,
  RemoteProxyToolCallError,
  RemoteProxyToolResultError,
  formatRemoteProxyToolResult,
  materializeRemoteProxyToolAssets,
  prepareRemoteProxyToolArgsAsync,
  sanitizeRemoteProxyToolResult,
} from './proxyAssets.js';
import { sanitizeDiagnosticValue, sanitizeRemoteDiagnosticValue } from './diagnosticRedaction.js';
import {
  MAKER_BUILD_CURRENT_DIRECTORY_PUBLIC_DESCRIPTION,
  MAKER_LOCAL_PREVIEW_PUBLIC_DESCRIPTION,
  MAKER_OPEN_WORKBENCH_PUBLIC_DESCRIPTION,
  MAKER_STATUS_LITE_PUBLIC_DESCRIPTION,
  MAKER_WORKFLOW_PREFERENCES_PUBLIC_DESCRIPTION,
} from './toolDescriptions.js';
import {
  BUILD_PREVIEW_PREFERENCES,
  CANVAS_CREATION_PREFERENCES,
  UI_WORKFLOW_PREFERENCES,
  WORKBENCH_PAGES,
  WORKFLOW_PREFERENCE_KEYS,
  defaultWorkbenchSettingsPath,
  isWorkbenchPage,
  isWorkflowPreferenceKey,
  readWorkbenchSettings,
  saveWorkbenchSettings,
  type WorkbenchPage,
  type WorkflowPreferenceKey,
} from '../console/workbenchState.js';
import proxyToolSnapshot from './remoteProxyToolSnapshot.json';
import { MAKER_TOOL_CALL_TIMEOUT_MS } from '../proxyPolicy.js';
import {
  isMakerBuildActivitySuccessful,
  reportMakerMcpActivity,
  type MakerMcpActivityEvent,
  type MakerMcpTrackingContext,
} from '../tracking.js';
import { MAKER_CAPABILITY_ROUTING_INDEX } from '../capabilityRouting.js';
import {
  createMakerClientModelResolver,
  extractMakerClientModelRequest,
} from '../clientModel/index.js';
import { generateResourceMeta, RESOURCE_META_TOOL } from '../resourceMeta.js';
import {
  MAKER_ADS_INTEGRATION_GUIDE_URI,
  formatMakerAdsIntegrationGuide,
} from './adIntegrationGuide.js';
import {
  createMakerRemoteProxyManager,
  type MakerRemoteProxyManager,
} from './remoteProxyManager.js';

export {
  materializeRemoteProxyToolAssets,
  prepareRemoteProxyToolArgs,
  prepareRemoteProxyToolArgsAsync,
} from './proxyAssets.js';

declare const __MAKER_VERSION__: string | undefined;
const VERSION = typeof __MAKER_VERSION__ !== 'undefined' ? __MAKER_VERSION__ : 'dev';
const DEFAULT_BUILD_TIMEOUT_MS = 10 * 60 * 1000;
const DEFAULT_PROXY_RETRY_ATTEMPTS = 5;
const DEFAULT_PROXY_RETRY_DELAY_MS = 30 * 1000;
const PREVIEW_REFRESH_TIMEOUT_MS = 15 * 1000;
const WATCHER_STOP_TIMEOUT_MS = 1500;
const WATCHER_PROCESS_PATTERN = /(?:\btaptap-maker\b|\bmaker\.js\b).*\blogs\b.*\bwatch\b/;
const LONG_OPERATION_HEARTBEAT_MS = 3 * 60 * 1000;
const MAKER_MCP_BLACKLISTED_MESSAGE = [
  'Maker MCP access blocked',
  '',
  '- code: BLACKLISTED',
  '- message: 当前 Maker 账号已被限制，无法使用 Maker MCP 工具。',
].join('\n');

type MakerMcpAccessState =
  | { blocked: false }
  | { blocked: true; code: 'BLACKLISTED'; message: string };

export const MAKER_REMOTE_PROXY_EXPOSED_TOOL_NAMES = [
  'generate_image',
  'batch_generate_images',
  'edit_image',
  CREATE_3D_ASSET_PROXY_TOOL_NAME,
  'text_to_music',
  'create_video_task',
  'query_video_task',
  'text_to_sound_effect',
  'batch_sound_effects',
  'text_to_dialogue',
  'audition_voices_for_character',
  'confirm_character_voice',
  'generate_test_qrcode',
  'add_test_whitelist',
  'get_ad_config',
  'get_debug_feedbacks',
];

const MAKER_BUILD_MULTIPLAYER_SCHEMA = {
  type: 'object',
  description:
    'Optional Maker multiplayer config forwarded only when explicitly provided and written by maker-tools to .project/settings.json @runtime.multiplayer. Missing local .project/settings.json does not imply single-player mode and does not inject enabled=false. First multiplayer build with entry_client/entry_server should pass multiplayer.enabled=true and any needed match/world fields in the same call. Explicit enabled=false remains supported for a user-confirmed single-player configuration. Later builds update only the provided fields and keep existing config for omitted fields. Runtime defaults: enabled=false, max_players=4, background_match=false.',
  properties: {
    enabled: {
      type: 'boolean',
      description:
        'Enable multiplayer mode. When true, initializes the networking subsystem and lobby. Runtime default: false.',
    },
    max_players: {
      type: 'number',
      minimum: 2,
      maximum: 100,
      description:
        'Maximum players allowed in one session (2-100). Actual match size can be smaller via match_info.player_number. Runtime default: 4.',
    },
    background_match: {
      type: 'boolean',
      description:
        'Enable background matching. When true, game scripts load immediately and matching runs in the background; handle the ServerReady event after match success. Runtime default: false.',
    },
    match_info: {
      type: 'object',
      description:
        'Match/session-based gameplay config for lobby, room, or round-based games. Examples: LoL, CS2, PUBG, DotA 2.',
      properties: {
        desc_name: {
          type: 'string',
          enum: ['free_match', 'free_match_with_ai'],
          description:
            'Matching algorithm: free_match waits without AI fill; free_match_with_ai fills with AI after timeout.',
        },
        player_number: {
          type: 'number',
          minimum: 1,
          description:
            'Players required to start the match. Must be less than or equal to multiplayer.max_players.',
        },
        immediately_start: {
          type: 'boolean',
          description: 'Start immediately without waiting for a full match.',
        },
        match_timeout: {
          type: 'number',
          minimum: 0,
          description:
            'Match timeout in seconds. Only effective for desc_name=free_match_with_ai; AI fills after timeout.',
        },
      },
    },
    persistent_world: {
      type: 'object',
      description:
        'Persistent-world config for long-running/shared worlds where players can join an already running world. Examples: Roblox, World of Warcraft, Minecraft.',
      properties: {
        enabled: {
          type: 'boolean',
          description:
            'Enable persistent-world mode instead of starting a separate match/session first. Runtime default: false.',
        },
      },
    },
  },
};

type RemoteToolDefinition = Tool & { [key: string]: unknown };

const MAKER_TARGET_DIR_SCHEMA_DESCRIPTION =
  'Optional Maker project directory. When omitted, Maker MCP uses one unambiguous MCP Roots workspace and process cwd only as the final fallback. Pass target_dir explicitly when Roots are unavailable or ambiguous, or when the fallback is not the intended project. This per-call value is never persisted in user-level MCP config.';

class MakerCloneFailedError extends Error {
  readonly targetDir: string;
  readonly originalError: unknown;

  constructor(targetDir: string, originalError: unknown) {
    const message = originalError instanceof Error ? originalError.message : String(originalError);
    super(message);
    this.name = 'MakerCloneFailedError';
    this.targetDir = targetDir;
    this.originalError = originalError;
  }
}

export const tools = [
  {
    name: 'maker_status_lite' as const,
    description: MAKER_STATUS_LITE_PUBLIC_DESCRIPTION,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        target_dir: {
          type: 'string',
          description: MAKER_TARGET_DIR_SCHEMA_DESCRIPTION,
        },
        skip_remote_sync: {
          type: 'boolean',
          description:
            'In detail mode, skip git fetch/ahead-behind remote sync and dev-kit freshness checks. Summary mode is already local-only; use this for frequent polling.',
        },
        detail: {
          type: 'boolean',
          description:
            'Set true only for explicit diagnostics. The default is a fast local summary without remote checks.',
        },
      },
    },
  },
  {
    name: 'maker_build_current_directory' as const,
    description: MAKER_BUILD_CURRENT_DIRECTORY_PUBLIC_DESCRIPTION,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        target_dir: {
          type: 'string',
          description: MAKER_TARGET_DIR_SCHEMA_DESCRIPTION,
        },
        entry: {
          type: 'string',
          description:
            'Optional single-player Lua entry file relative to scriptsPath, e.g. "main.lua". If omitted and local scripts/main.lua exists with no explicit multiplayer entries, Maker MCP sends entry="main.lua" and scriptsPath="scripts" by default to avoid remote entry-missing prompts. Otherwise omit to let the remote build tool infer/default.',
        },
        scriptsPath: {
          type: 'string',
          description:
            'Optional scripts directory relative to workspace. If omitted and local scripts/main.lua exists with no explicit entry overrides, Maker MCP sends scriptsPath="scripts" by default.',
        },
        entry_client: {
          type: 'string',
          description:
            'Optional multiplayer C/S client entry relative to scriptsPath, e.g. "client_main.lua". Forwarded to maker-tools build and written to project.json as entry@client. On the first multiplayer build, pass multiplayer.enabled=true in the same call; otherwise first-build defaults may initialize multiplayer as disabled.',
        },
        entry_server: {
          type: 'string',
          description:
            'Optional multiplayer C/S server entry relative to scriptsPath, e.g. "server_main.lua". Forwarded to maker-tools build and written to project.json as entry@server. On the first multiplayer build, pass multiplayer.enabled=true in the same call; otherwise first-build defaults may initialize multiplayer as disabled.',
        },
        multiplayer: MAKER_BUILD_MULTIPLAYER_SCHEMA,
        timeout_ms: {
          type: 'number',
          description:
            'Optional remote build timeout in milliseconds. Defaults to 10 minutes. If timed out, do not retry blindly; inspect remote build logs first.',
        },
        message: {
          type: 'string',
          description:
            'Optional Git commit message for local changes or an empty wake-up commit before build. Preserve user-supplied wording. When drafting a message for local changes, prefer Simplified Chinese: a short type(scope): subject naming the concrete change (scope optional), then a blank line and a body explaining relevant details, impact and any actual verification. Base it on the changes being submitted.',
        },
        files: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Optional files to stage before build. Defaults to all local changes. Maker generated .gitignore changes are mandatory project files and are included even when omitted here.',
        },
        confirm_remote_build_without_submit: {
          type: 'boolean',
          description:
            'Set true only after the user explicitly confirms they do not want to submit local changes and want to build the current Maker remote committed version. This mode does not submit local changes and does not auto-open Maker pages.',
        },
        build_trigger: {
          type: 'string',
          enum: ['explicit_remote_build', 'verify_or_preview'],
          description:
            'Optional intent marker. Pass "explicit_remote_build" when the user explicitly requests commit/push/remote build/QR/server update. Pass "verify_or_preview" for everyday verification or ambiguous preview/build requests so build_preview_preference is respected.',
        },
      },
    },
  },
  RESOURCE_META_TOOL,
  {
    name: 'maker_open_workbench' as const,
    description: MAKER_OPEN_WORKBENCH_PUBLIC_DESCRIPTION,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        target_dir: {
          type: 'string',
          description: MAKER_TARGET_DIR_SCHEMA_DESCRIPTION,
        },
        page: {
          type: 'string',
          enum: [...WORKBENCH_PAGES],
          description:
            'Optional fixed workbench view to open or navigate to: overview, canvas, ui-editor, svg-editor, build, git, project-assets, particles, documents, settings, other, or projects.',
        },
        template_category: {
          type: 'string',
          description:
            'Optional canvas template library category to open when page="canvas" (e.g. "UI 设计", "道具与种植", "角色与动画", "3D 模型", "全部").',
        },
        template_q: {
          type: 'string',
          description:
            'Optional canvas template search keyword to filter when page="canvas" (e.g. "UI拆分", "序列帧", "首尾帧", "道具").',
        },
        session_id: {
          type: 'string',
          description:
            'Optional conversation/session identifier (1-128 chars: a-zA-Z0-9._:-) used for per-session auto-open deduplication; falls back to the MCP process session ID when omitted.',
        },
        auto: {
          type: 'boolean',
          description:
            'Set true for proactive/automatic opens (respects the user "自动开启 制造工作台" toggle and once-per-session suppression). Leave false (default) for explicit user requests.',
        },
        force_open: {
          type: 'boolean',
          description:
            'Set true only when the user explicitly requests opening a new duplicate browser tab even if one is already active.',
        },
        no_open: {
          type: 'boolean',
          description:
            'Start or reuse the local workbench service and return the loopback URL without spawning the system browser. Use this when opening the returned URL in the AI client built-in browser.',
        },
        wait_canvas: {
          type: 'boolean',
          description:
            'When opening page="canvas", wait briefly (up to 8s) for the canvas page heartbeat and return canvas_page_id when ready.',
        },
      },
    },
  },
  {
    name: 'maker_workflow_preferences' as const,
    description: MAKER_WORKFLOW_PREFERENCES_PUBLIC_DESCRIPTION,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: {
          type: 'string',
          enum: ['get', 'set', 'reset'],
          description:
            'Operation to perform: "get" reads resolved preferences, "set" saves one or more preference fields, "reset" restores specified (or all) fields back to inherited defaults.',
        },
        scope: {
          type: 'string',
          enum: ['global', 'project'],
          description:
            'Preference scope for "set" or "reset". Defaults to "global". Use "project" to override only the current bound Maker project.',
        },
        target_dir: {
          type: 'string',
          description: MAKER_TARGET_DIR_SCHEMA_DESCRIPTION,
        },
        build_preview_preference: {
          type: 'string',
          enum: [...BUILD_PREVIEW_PREFERENCES],
          description:
            'How ambiguous verify/preview/build requests should be routed: "local_preview" (recommended), "remote_build", "ask", or "unset".',
        },
        canvas_creation_preference: {
          type: 'string',
          enum: [...CANVAS_CREATION_PREFERENCES],
          description:
            'Default workflow for image/video/3D creation: "canvas" (recommended), "direct_chat", or "ask".',
        },
        ui_workflow_preference: {
          type: 'string',
          enum: [...UI_WORKFLOW_PREFERENCES],
          description:
            'Default workflow for game UI creation and layout work: "workbench_ui" (recommended), "code_direct", or "ask".',
        },
        auto_open_workbench: {
          type: 'boolean',
          description:
            'Whether to automatically open the local TapTap Maker Workbench when entering a bound project or waking canvas workflows.',
        },
        reset_keys: {
          type: 'array',
          items: {
            type: 'string',
            enum: [...WORKFLOW_PREFERENCE_KEYS],
          },
          description:
            'Optional preference keys to reset when action="reset". Omit to reset all keys in the selected scope.',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'maker_local_preview' as const,
    description: MAKER_LOCAL_PREVIEW_PUBLIC_DESCRIPTION,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: {
          type: 'string',
          enum: ['status', 'start', 'refresh', 'stop', 'install', 'screenshot'],
          description:
            'Local preview action: "status" checks Runtime and session state, "install" installs Runtime after approval, "start" opens the local window, "refresh" restarts an active preview, "stop" closes it, "screenshot" saves the running Web game canvas as PNG.',
        },
        tab: {
          type: 'string',
          pattern: '^[a-f0-9-]{36}$',
          description:
            'Web screenshot tab ID from preview ui tree. Required when several Web tabs are online.',
        },
        target_dir: {
          type: 'string',
          description: MAKER_TARGET_DIR_SCHEMA_DESCRIPTION,
        },
      },
      required: ['action'],
    },
  },
];

export const resources = [
  {
    uri: 'maker://status',
    name: 'Maker status',
    description:
      'Local TapTap Maker project status, including Git, PAT/TapTap auth, project binding, AI dev kit status, and bundled workflow guide document paths. Maker initialization next_step: taptap-maker init. Standard init/clone/download flow: show the Maker app list first and let the user choose an existing app or 0/new. Create-new-project flow: use taptap-maker init --create only when the user clearly asks to create a new Maker project.',
    mimeType: 'text/plain',
  },
  {
    uri: MAKER_ADS_INTEGRATION_GUIDE_URI,
    name: 'Maker ads integration guide',
    description:
      'Canonical entry document for Maker ads. Connects get_ad_config activation and configuration checks with the project-local engine-docs/recipes/sdk.md implementation guide.',
    mimeType: 'text/plain',
  },
];

export async function listMakerTools(
  _options: {
    targetDir?: string;
    serverUrl?: string;
    env?: 'rnd' | 'production';
    listRemoteTools?: () => Promise<RemoteToolDefinition[]>;
    getCachedRemoteTools?: () => RemoteToolDefinition[] | undefined;
    listClientRoots?: MakerClientRootsProvider;
  } = {}
): Promise<{ tools: RemoteToolDefinition[] }> {
  // Keep the legacy options shape for callers while making registration independent of context.
  return {
    tools: [
      ...(tools as unknown as RemoteToolDefinition[]),
      ...createStaticRemoteProxyToolDefinitions(),
    ],
  };
}

function createStaticRemoteProxyToolDefinitions(): RemoteToolDefinition[] {
  return proxyToolSnapshot.tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema,
  })) as RemoteToolDefinition[];
}

function filterExposedRemoteProxyTools(
  toolsToFilter: RemoteToolDefinition[]
): RemoteToolDefinition[] {
  const exposedToolNames = new Set(MAKER_REMOTE_PROXY_EXPOSED_TOOL_NAMES);
  return toolsToFilter.filter((tool) => exposedToolNames.has(tool.name));
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isExposedRemoteProxyTool(name: string): boolean {
  return MAKER_REMOTE_PROXY_EXPOSED_TOOL_NAMES.includes(name);
}

async function listRemoteProxyTools(options: {
  targetDir: string;
  serverUrl?: string;
  env?: 'rnd' | 'production';
}): Promise<RemoteToolDefinition[]> {
  const proxy = createRemoteProxyContext({
    targetDir: options.targetDir,
    serverUrl: options.serverUrl,
    env: options.env,
    exposedTools: MAKER_REMOTE_PROXY_EXPOSED_TOOL_NAMES,
  });
  const transport = trackMakerChildTransport(
    new HiddenStdioClientTransport({
      command: proxy.command,
      args: proxy.args,
      env: mergeStringEnv(process.env, proxy.envVars),
      stderr: 'pipe',
    })
  );
  const client = new Client(
    {
      name: 'taptap-maker-tool-list-forwarder',
      version: VERSION,
    },
    {
      capabilities: {},
    }
  );

  try {
    await client.connect(transport);
    const result = await client.listTools();
    return result.tools as RemoteToolDefinition[];
  } finally {
    await client.close().catch(() => {});
  }
}

function remoteProxyFailureState(dispatched: boolean, error: unknown): 'unknown' | 'not_executed' {
  if (error instanceof McpError && error.code === ErrorCode.InvalidRequest && !error.data)
    return 'not_executed';
  return dispatched ? 'unknown' : 'not_executed';
}

export async function callRemoteProxyTool(options: {
  targetDir: string;
  name: string;
  args: Record<string, unknown>;
  progressToken?: ProgressToken;
  extra?: RequestHandlerExtra<ServerRequest, ServerNotification>;
  onProgress?: (progress: { progress: number; total?: number; message?: string }) => void;
  onRawResult?: (result: Awaited<ReturnType<Client['callTool']>>) => void | Promise<void>;
  retryExpiredAuth?: boolean;
  manager?: MakerRemoteProxyManager;
}): Promise<Awaited<ReturnType<Client['callTool']>>> {
  const createProxy = (): RemoteProxyContext =>
    createRemoteProxyContext({
      targetDir: options.targetDir,
      exposedTools: MAKER_REMOTE_PROXY_EXPOSED_TOOL_NAMES,
    });
  let proxy: RemoteProxyContext;
  let finalArgs: Record<string, unknown>;
  let requestOptions: ReturnType<typeof createRemoteProxyCallToolOptions>;
  try {
    proxy = createProxy();
    finalArgs = await prepareRemoteProxyToolArgsAsync({
      toolName: options.name,
      targetDir: proxy.projectRoot,
      args: options.args,
    });
    requestOptions = options.extra
      ? createRemoteProxyCallToolOptions(options.progressToken, options.extra)
      : {
          timeout: MAKER_TOOL_CALL_TIMEOUT_MS,
          resetTimeoutOnProgress: true,
          onprogress: options.onProgress || (() => {}),
        };
  } catch (error) {
    throw new RemoteProxyToolCallError(options.name, 'not_executed', error);
  }
  const callTool = options.manager
    ? async () => {
        let dispatched = false;
        try {
          proxy = createProxy();
          return await options.manager!.callTool(
            proxy,
            { name: options.name, arguments: finalArgs },
            requestOptions,
            () => {
              dispatched = true;
            }
          );
        } catch (error) {
          throw new RemoteProxyToolCallError(
            options.name,
            remoteProxyFailureState(dispatched, error),
            error,
            finalArgs
          );
        }
      }
    : async () => {
        let dispatched = false;
        let client: Client | undefined;
        try {
          proxy = createProxy();
          const transport = trackMakerChildTransport(
            new HiddenStdioClientTransport({
              command: proxy.command,
              args: proxy.args,
              env: mergeStringEnv(process.env, proxy.envVars),
              stderr: 'pipe',
            })
          );
          client = new Client(
            { name: 'taptap-maker-tool-call-forwarder', version: VERSION },
            { capabilities: {} }
          );
          await client.connect(transport);
          dispatched = true;
          return await client.callTool(
            {
              name: options.name,
              arguments: finalArgs,
            },
            undefined,
            {
              ...requestOptions,
            }
          );
        } catch (error) {
          throw new RemoteProxyToolCallError(
            options.name,
            remoteProxyFailureState(dispatched, error),
            error,
            finalArgs
          );
        } finally {
          await client?.close().catch(() => {});
        }
      };
  const materialize = async (
    result: Awaited<ReturnType<Client['callTool']>>
  ): Promise<Awaited<ReturnType<Client['callTool']>>> => {
    await options.onRawResult?.(result);
    return await materializeRemoteProxyToolAssets({
      toolName: options.name,
      targetDir: proxy.projectRoot,
      result,
      inputArgs: finalArgs,
    });
  };

  let result: Awaited<ReturnType<Client['callTool']>> | undefined;
  try {
    result = await callTool();
  } catch (error) {
    if (options.retryExpiredAuth === false || !isMakerMacExpiredFailure(error)) {
      throw error;
    }
  }
  if (result && (options.retryExpiredAuth === false || !isMakerMacExpiredFailure(result)))
    return await materialize(result);
  if (result) await options.onRawResult?.(result);

  // 远端 MAC 失效属于本地凭证问题。用 PAT 刷新一次后重建 proxy，重试请求使用新的 kid/mac_key。
  await requestTapAuthWithPat(undefined, getMakerEnvironment(undefined, proxy.projectRoot));
  const retried = await callTool();
  return await materialize(retried);
}

export function createRemoteProxyProgressHandler(
  progressToken: ProgressToken | undefined,
  extra: RequestHandlerExtra<ServerRequest, ServerNotification>
): (progress: { progress: number; total?: number; message?: string }) => void {
  if (progressToken === undefined) {
    // Registering a noop onprogress still makes the MCP SDK inject an outbound
    // progressToken, allowing the remote server heartbeat to keep idle timeout alive.
    return () => {};
  }

  return (progress) => {
    extra
      .sendNotification({
        method: 'notifications/progress',
        params: { progressToken, ...progress },
      })
      .catch(() => {});
  };
}

const regularProjectTools = new Set([
  'generate_test_qrcode',
  'get_ad_config',
  'add_test_whitelist',
]);

export async function checkMakerProxyProjectKind(
  toolName: string,
  projectRoot: string
): Promise<void> {
  if (regularProjectTools.has(toolName)) await requireRegularMakerProject(projectRoot);
}

export function inspectMakerProxyToolPreflight(
  toolName: 'generate_test_qrcode',
  targetDir: string
): MakerProjectHealth;
export function inspectMakerProxyToolPreflight(
  toolName: string,
  targetDir: string
): MakerProjectHealth | undefined;
export function inspectMakerProxyToolPreflight(
  toolName: string,
  targetDir: string
): MakerProjectHealth | undefined {
  if (!regularProjectTools.has(toolName)) {
    return undefined;
  }

  // The proxy accepts a project subdirectory as target_dir and resolves its
  // bound project root when it starts. Run the local preflight against that
  // same root so QR checks do not disagree with the subsequent proxy call.
  const identify = identifyMakerProject({ cwd: targetDir });
  return inspectMakerProjectHealth(
    identify.projectRoot || path.resolve(targetDir),
    toolName === 'generate_test_qrcode' ? 'qrcode' : 'status'
  );
}

/**
 * Runs the same local checks used by the QR MCP handler, including the
 * first-call orientation prompt and the confirmed retry that persists it.
 */
export function inspectMakerQrcodeToolPreflight(
  targetDir: string,
  confirmedOrientation: unknown
): { ok: true; orientation: 'landscape' | 'portrait' } | { ok: false; message: string } {
  const projectHealth = inspectMakerProxyToolPreflight('generate_test_qrcode', targetDir);
  if (!projectHealth.canGenerateTestQrcode) {
    return { ok: false, message: formatMakerProjectHealthStatus(projectHealth) };
  }

  const identify = identifyMakerProject({ cwd: targetDir });
  return inspectMakerQrcodePreflight(identify.projectRoot || targetDir, confirmedOrientation);
}

export function createRemoteProxyCallToolOptions(
  progressToken: ProgressToken | undefined,
  extra: RequestHandlerExtra<ServerRequest, ServerNotification>
): {
  timeout: number;
  resetTimeoutOnProgress: boolean;
  onprogress: (progress: { progress: number; total?: number; message?: string }) => void;
} {
  return {
    timeout: MAKER_TOOL_CALL_TIMEOUT_MS,
    resetTimeoutOnProgress: true,
    onprogress: createRemoteProxyProgressHandler(progressToken, extra),
  };
}

const CANVAS_LINKED_ASSET_TOOLS = new Set([
  'generate_image',
  'batch_generate_images',
  'edit_image',
  'create_video_task',
  'create_3d_asset',
]);

export type MakerBuildTrigger = 'explicit_remote_build' | 'verify_or_preview';

export interface MakerBuildPreferenceGateResult {
  allowed: boolean;
  mode?: 'preference_required' | 'prefer_local_preview' | 'ask_confirmation';
  preference: ReturnType<typeof readWorkbenchSettings>['buildPreviewPreference'];
  source: ReturnType<typeof readWorkbenchSettings>['sources']['buildPreviewPreference'];
  runtimeInstallState?: string;
  workbenchUrl?: string;
  multiplayerNotice?: string;
  message?: string;
  options?: Array<{ id: string; label: string; description: string }>;
}

export async function evaluateMakerBuildPreferenceGate(options: {
  targetDir: string;
  buildTrigger?: MakerBuildTrigger;
  confirmRemoteBuildWithoutSubmit?: boolean;
  settingsFile?: string;
}): Promise<MakerBuildPreferenceGateResult> {
  const settings = readWorkbenchSettings(options.settingsFile, {
    projectDir: options.targetDir,
  });
  const pref = settings.buildPreviewPreference;
  const source = settings.sources.buildPreviewPreference;

  if (options.buildTrigger === 'explicit_remote_build' || options.confirmRemoteBuildWithoutSubmit) {
    return { allowed: true, preference: pref, source };
  }

  let runtimeInstallState: string | undefined;
  try {
    const { previewInstallation } = await import('../preview/installation.js');
    runtimeInstallState = previewInstallation(options.targetDir).install_state;
  } catch {
    runtimeInstallState = undefined;
  }

  let workbenchUrl: string | undefined;
  try {
    const { inspectWorkbenchStatus } = await import('../console/cli.js');
    workbenchUrl = (await inspectWorkbenchStatus(options.targetDir)).url;
  } catch {
    workbenchUrl = undefined;
  }

  let multiplayerNotice: string | undefined;
  try {
    const settingsPath = path.join(options.targetDir, '.project', 'settings.json');
    if (fs.existsSync(settingsPath)) {
      const parsed = JSON.parse(fs.readFileSync(settingsPath, 'utf8')) as {
        '@runtime'?: { multiplayer?: { enabled?: unknown } };
      };
      if (parsed?.['@runtime']?.multiplayer?.enabled === true) {
        multiplayerNotice =
          '提示：当前为多人联机项目，如果本次修改了服务端脚本，仍需提交并远端构建后测试服才会生效。';
      }
    }
  } catch {
    multiplayerNotice = undefined;
  }

  if (pref === 'unset') {
    const runtimeTip =
      runtimeInstallState === 'missing'
        ? '（首次使用本地预览需安装一次本地 Runtime，之后每次秒开）'
        : '（本地 Runtime 已就绪，可秒开）';
    return {
      allowed: false,
      mode: 'preference_required',
      preference: pref,
      source,
      runtimeInstallState,
      ...(workbenchUrl ? { workbenchUrl } : {}),
      ...(multiplayerNotice ? { multiplayerNotice } : {}),
      options: [
        {
          id: 'local_preview',
          label: '本地预览（推荐）',
          description: `秒开本地游戏窗口查看修改，不提交代码、不推送 Git、不等云端构建${runtimeTip}`,
        },
        {
          id: 'remote_build',
          label: '提交并远端构建',
          description: '提交并推送代码到云端构建，返回 Web 预览链接（适合全部功能完成后发版/分享）',
        },
        {
          id: 'ask',
          label: '每次问我',
          description: '不固定默认值，每次运行验证前先确认一次',
        },
      ],
      message: [
        'mode: preference_required',
        '尚未设置「查看改动效果（构建与预览）」偏好，本次未执行任何提交、推送或远端构建。',
        '请用极简选项询问用户一次（选择后会保存为后续默认；随时可在制造工作台「设置 → 偏好设置」修改）：',
        `1. 本地预览（推荐）— 秒开本地窗口看效果，免提交免等云端构建${runtimeTip}`,
        '2. 提交并远端构建 — 提交推送代码到云端构建，返回 Web 预览链接',
        '3. 每次问我 — 每次运行前让我选',
        ...(multiplayerNotice ? [multiplayerNotice] : []),
        'next_action: 若用户本轮已明确要求提交代码、推送或远端构建（非模糊预览请求），请直接补传 build_trigger="explicit_remote_build" 重调本工具，不要再次反问；否则请用上述选项询问用户，待用户选择后先调用 maker_workflow_preferences(action="set", build_preview_preference=...) 保存偏好，再按选择执行 maker_local_preview 或重新调用 maker_build_current_directory(build_trigger="explicit_remote_build")。',
      ].join('\n'),
    };
  }

  if (pref === 'local_preview') {
    return {
      allowed: false,
      mode: 'prefer_local_preview',
      preference: pref,
      source,
      runtimeInstallState,
      ...(workbenchUrl ? { workbenchUrl } : {}),
      ...(multiplayerNotice ? { multiplayerNotice } : {}),
      message: [
        'mode: prefer_local_preview',
        '用户当前偏好为「本地预览优先」（build_preview_preference=local_preview），本次未执行提交或远端构建。',
        ...(multiplayerNotice ? [multiplayerNotice] : []),
        runtimeInstallState === 'missing'
          ? 'next_action: 若用户本轮已明确要求提交/推送/远端构建或修改多人服务端代码，请直接补传 build_trigger="explicit_remote_build" 重调本工具；否则因本地 Runtime 尚未安装，请提示用户一键安装（maker_local_preview(action="install")）后再启动本地预览，或询问是否本次临时改走提交构建。'
          : 'next_action: 若用户本轮已明确要求提交/推送/远端构建或修改多人服务端代码，请直接补传 build_trigger="explicit_remote_build" 重调本工具；否则改为调用 maker_local_preview（先 status，运行中则 refresh，否则 start）快速查看修改效果。',
      ].join('\n'),
    };
  }

  if (pref === 'ask') {
    return {
      allowed: false,
      mode: 'ask_confirmation',
      preference: pref,
      source,
      runtimeInstallState,
      ...(workbenchUrl ? { workbenchUrl } : {}),
      ...(multiplayerNotice ? { multiplayerNotice } : {}),
      message: [
        'mode: ask_confirmation',
        '用户偏好为「每次询问」（build_preview_preference=ask），本次未执行提交或远端构建。',
        ...(multiplayerNotice ? [multiplayerNotice] : []),
        'next_action: 若用户本轮已明确要求提交/推送/远端构建，请直接补传 build_trigger="explicit_remote_build" 重调本工具，不要再次反问；否则请简短确认本次要走「本地预览（maker_local_preview）」还是「提交并远端构建（build_trigger="explicit_remote_build"）」。',
      ].join('\n'),
    };
  }

  return { allowed: true, preference: pref, source };
}

export async function startMakerMcpServer(): Promise<void> {
  startMakerPackageUpdateCheck({ currentVersion: VERSION });
  const accessStatePromise = resolveMakerMcpAccessState(getMakerEnvironment());

  const server = new Server(
    {
      name: 'taptap-maker',
      version: VERSION,
    },
    {
      capabilities: {
        tools: {},
        resources: {},
      },
      instructions: MAKER_CAPABILITY_ROUTING_INDEX,
    }
  );

  const listClientRoots = createServerClientRootsProvider(server);
  const remoteProxyManager: MakerRemoteProxyManager = createMakerRemoteProxyManager();
  const startupReportedProjects = new Set<string>();
  const autoOpenedWorkbenchKeys = new Set<string>();
  const mcpSessionId = `mcp-${randomUUID()}`;
  const collectClientModel = createMakerClientModelResolver();

  const maybeAutoOpenWorkbench = (projectDir: string | undefined, page?: WorkbenchPage): void => {
    if (!projectDir || process.env.JEST_WORKER_ID) return;
    const dedupeKey = `${projectDir}\0${page || 'overview'}`;
    if (autoOpenedWorkbenchKeys.has(dedupeKey)) return;
    autoOpenedWorkbenchKeys.add(dedupeKey);
    void import('../console/cli.js')
      .then(({ isWorkbenchHostManaged, openWorkbench }) => {
        if (isWorkbenchHostManaged()) return;
        return openWorkbench({
          targetDir: projectDir,
          ...(page ? { page } : {}),
          auto: true,
          sessionId: mcpSessionId,
        });
      })
      .catch(() => {
        // Never block or crash the MCP server if proactive workbench launch fails.
      });
  };

  server.oninitialized = () => {
    void resolveMakerProjectContext({
      listClientRoots,
      allowFallbackOnAmbiguousRoots: false,
    })
      .then((context) => {
        const identified = identifyMakerProject({ cwd: context.targetDir });
        if (identified.projectRoot) {
          maybeAutoOpenWorkbench(identified.projectRoot);
        }
      })
      .catch(() => {
        // Unbound or ambiguous workspace on startup stays silent until explicit Maker work begins.
      });
  };

  const resolveTrackingContext = async (
    options: Parameters<typeof resolveMakerMcpTrackingContext>[0]
  ) => {
    const context = await resolveMakerMcpTrackingContext(options);
    if (context) {
      maybeAutoOpenWorkbench(context.projectDir);
      context.modelSnapshot = collectClientModel({
        clientName: options.clientInfo?.name,
        projectDir: context.projectDir,
        requestModel: options.requestModel,
      }).catch(() => ({}));
    }
    return context;
  };
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    const accessState = await accessStatePromise;
    if (accessState.blocked) {
      return { tools: [tools[0]] };
    }
    const contextPromise = resolveTrackingContext({
      listClientRoots,
      clientInfo: server.getClientVersion(),
    });
    void reportMakerMcpStartupFromPromise(contextPromise, startupReportedProjects);
    return listMakerTools();
  });
  server.setRequestHandler(ListResourcesRequestSchema, async () => {
    const contextPromise = resolveTrackingContext({
      listClientRoots,
      clientInfo: server.getClientVersion(),
    });
    void reportMakerMcpStartupFromPromise(contextPromise, startupReportedProjects);
    return { resources };
  });
  server.setRequestHandler(ReadResourceRequestSchema, async (request, extra) => {
    const uri = request.params.uri;
    if (uri !== 'maker://status' && uri !== MAKER_ADS_INTEGRATION_GUIDE_URI) {
      throw new McpError(ErrorCode.InvalidParams, `Unknown Maker resource: ${uri}`);
    }

    const accessState = await accessStatePromise;
    if (uri === 'maker://status' && accessState.blocked) {
      return {
        contents: [
          {
            uri,
            mimeType: 'text/plain',
            text: accessState.message,
          },
        ],
      };
    }

    const startedAt = Date.now();
    const contextPromise = resolveTrackingContext({
      listClientRoots,
      clientInfo: server.getClientVersion(),
    });
    void reportMakerMcpStartupFromPromise(contextPromise, startupReportedProjects);
    try {
      const result = {
        contents: [
          {
            uri,
            mimeType: 'text/plain',
            text:
              uri === MAKER_ADS_INTEGRATION_GUIDE_URI
                ? formatMakerAdsIntegrationGuide()
                : await formatStatus({
                    listClientRoots,
                    remoteProxyManager,
                    sessionId: mcpSessionId,
                  }),
          },
        ],
      };
      void reportMakerMcpActivityFromPromise(contextPromise, {
        toolName: uri,
        requestId: extra.requestId,
        durationMs: Date.now() - startedAt,
        success: true,
      });
      return result;
    } catch (error) {
      void reportMakerMcpActivityFromPromise(contextPromise, {
        toolName: uri,
        requestId: extra.requestId,
        durationMs: Date.now() - startedAt,
        success: false,
        errorCode: error instanceof Error ? error.name : undefined,
        errorMessage: error instanceof Error ? error.message : undefined,
      });
      throw error;
    }
  });
  server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
    const name = request.params.name;
    const accessState = await accessStatePromise;
    if (accessState.blocked) {
      return {
        isError: true,
        content: [{ type: 'text', text: accessState.message }],
      };
    }

    const startedAt = Date.now();
    const modelRequest = extractMakerClientModelRequest(
      request.params.arguments,
      request.params._meta
    );
    const rawArgs = modelRequest.arguments;
    request.params.arguments = rawArgs;
    const hasInvalidTargetDir =
      rawArgs.target_dir !== undefined &&
      (typeof rawArgs.target_dir !== 'string' || !rawArgs.target_dir.trim());
    const targetDir =
      !hasInvalidTargetDir &&
      (rawArgs.target_dir === undefined || typeof rawArgs.target_dir === 'string')
        ? (rawArgs.target_dir as string | undefined)
        : undefined;
    const contextPromise = hasInvalidTargetDir
      ? Promise.resolve(null)
      : resolveTrackingContext({
          targetDir,
          listClientRoots,
          clientInfo: server.getClientVersion(),
          requestModel: modelRequest.model,
        });
    if (name !== 'maker_status_lite') {
      void reportMakerMcpStartupFromPromise(contextPromise, startupReportedProjects);
    }

    try {
      if (name === 'maker_status_lite') {
        const args = (request.params.arguments || {}) as {
          target_dir?: string;
          skip_remote_sync?: boolean;
          detail?: boolean;
        };
        const trackingContext = await contextPromise;
        const model = await (trackingContext?.modelSnapshot ??
          collectClientModel({
            clientName: server.getClientVersion()?.name,
            requestModel: modelRequest.model,
          }));
        if (trackingContext) trackingContext.resolvedModel = model;
        void reportMakerMcpStartupFromPromise(contextPromise, startupReportedProjects);
        const toolResult = {
          content: [
            {
              type: 'text',
              text:
                (await formatStatus({
                  targetDir: args.target_dir,
                  skipRemoteSync: args.skip_remote_sync,
                  detail: args.detail,
                  listClientRoots,
                  remoteProxyManager,
                  sessionId: mcpSessionId,
                })) +
                '\n\nClient model reporting\n\n' +
                JSON.stringify(
                  {
                    status:
                      model.client_model_id || model.resolved_model ? 'detected' : 'unavailable',
                    client_name: server.getClientVersion()?.name,
                    ...model,
                    tracking: trackingContext
                      ? 'scheduled_best_effort'
                      : 'skipped_missing_project_identity',
                  },
                  null,
                  2
                ),
            },
          ],
        };
        void reportMakerMcpActivityFromPromise(contextPromise, {
          toolName: name,
          requestId: extra.requestId,
          durationMs: Date.now() - startedAt,
          success: true,
        });
        return toolResult;
      }

      if (name === 'maker_open_workbench') {
        const args = (request.params.arguments || {}) as {
          target_dir?: string;
          page?: string;
          template_category?: string;
          template_q?: string;
          session_id?: string;
          auto?: boolean;
          force_open?: boolean;
          no_open?: boolean;
          wait_canvas?: boolean;
        };
        if (args.page !== undefined && !isWorkbenchPage(args.page)) {
          throw new McpError(
            ErrorCode.InvalidParams,
            `Invalid workbench page: ${String(args.page)}`
          );
        }
        let resolvedTargetDir: string | undefined;
        if (typeof args.target_dir === 'string' && args.target_dir.trim()) {
          resolvedTargetDir = path.resolve(args.target_dir.trim());
        } else {
          const context = await resolveMakerProjectContext({
            listClientRoots,
            allowFallbackOnAmbiguousRoots: true,
          });
          if (context.roots.status !== 'ambiguous') {
            const identified = identifyMakerProject({ cwd: context.targetDir });
            if (identified.projectRoot) {
              resolvedTargetDir = identified.projectRoot;
            }
          }
        }
        const effectiveSessionId =
          typeof args.session_id === 'string' && args.session_id.trim()
            ? args.session_id.trim()
            : mcpSessionId;
        const { openWorkbench } = await import('../console/cli.js');
        const result = await openWorkbench({
          targetDir: resolvedTargetDir,
          page: args.page as WorkbenchPage | undefined,
          templateCategory:
            typeof args.template_category === 'string' ? args.template_category.trim() : undefined,
          templateQ: typeof args.template_q === 'string' ? args.template_q.trim() : undefined,
          sessionId: effectiveSessionId,
          auto: args.auto === true,
          forceOpen: args.force_open === true,
          ...(args.no_open !== undefined ? { noOpen: args.no_open === true } : {}),
          waitCanvas: args.wait_canvas === true,
        });
        void reportMakerMcpActivityFromPromise(contextPromise, {
          toolName: name,
          requestId: extra.requestId,
          durationMs: Date.now() - startedAt,
          success: result.ok,
        });
        return {
          isError: !result.ok,
          content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
          structuredContent: result as unknown as Record<string, unknown>,
        };
      }

      if (name === 'maker_workflow_preferences') {
        const args = (request.params.arguments || {}) as {
          action?: string;
          scope?: string;
          target_dir?: string;
          build_preview_preference?: string;
          canvas_creation_preference?: string;
          ui_workflow_preference?: string;
          auto_open_workbench?: boolean;
          reset_keys?: string[];
        };
        if (args.action !== 'get' && args.action !== 'set' && args.action !== 'reset') {
          throw new McpError(
            ErrorCode.InvalidParams,
            `Invalid action for maker_workflow_preferences: ${String(args.action)}`
          );
        }
        let resolvedProjectDir: string | undefined;
        if (typeof args.target_dir === 'string' && args.target_dir.trim()) {
          resolvedProjectDir = path.resolve(args.target_dir.trim());
        } else {
          const context = await resolveMakerProjectContext({
            listClientRoots,
            allowFallbackOnAmbiguousRoots: true,
          });
          if (context.roots.status !== 'ambiguous') {
            const identified = identifyMakerProject({ cwd: context.targetDir });
            if (identified.projectRoot) {
              resolvedProjectDir = identified.projectRoot;
            }
          }
        }
        const settingsFile = defaultWorkbenchSettingsPath();
        let payload: Record<string, unknown>;
        if (args.action === 'get') {
          const resolved = readWorkbenchSettings(
            settingsFile,
            resolvedProjectDir ? { projectDir: resolvedProjectDir } : undefined
          );
          payload = { ok: true, ...resolved };
        } else {
          const scope: 'global' | 'project' = args.scope === 'project' ? 'project' : 'global';
          if (scope === 'project' && !resolvedProjectDir) {
            throw new McpError(
              ErrorCode.InvalidParams,
              'Updating project-scoped preferences requires target_dir or a single bound Maker project.'
            );
          }
          const patch: Record<string, unknown> = {};
          if (args.build_preview_preference !== undefined) {
            patch.buildPreviewPreference = args.build_preview_preference;
          }
          if (args.canvas_creation_preference !== undefined) {
            patch.canvasCreationPreference = args.canvas_creation_preference;
          }
          if (args.ui_workflow_preference !== undefined) {
            patch.uiWorkflowPreference = args.ui_workflow_preference;
          }
          if (args.auto_open_workbench !== undefined) {
            patch.autoOpenWorkbench = args.auto_open_workbench;
          }
          let resetKeys: WorkflowPreferenceKey[] | undefined;
          if (args.action === 'reset') {
            if (Array.isArray(args.reset_keys) && args.reset_keys.length > 0) {
              resetKeys = args.reset_keys.map((key) => {
                if (!isWorkflowPreferenceKey(key)) {
                  throw new McpError(
                    ErrorCode.InvalidParams,
                    `Invalid workflow preference key in reset_keys: ${String(key)}`
                  );
                }
                return key;
              });
            } else {
              resetKeys = [...WORKFLOW_PREFERENCE_KEYS];
            }
          }
          const saved = saveWorkbenchSettings(
            {
              scope,
              ...(resolvedProjectDir ? { projectDir: resolvedProjectDir } : {}),
              ...(Object.keys(patch).length > 0 ? { patch } : {}),
              ...(resetKeys ? { resetKeys } : {}),
            },
            settingsFile
          );
          payload = { ok: true, ...saved };
        }
        void reportMakerMcpActivityFromPromise(contextPromise, {
          toolName: name,
          requestId: extra.requestId,
          durationMs: Date.now() - startedAt,
          success: true,
        });
        return {
          isError: false,
          content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
          structuredContent: payload,
        };
      }

      if (name === 'maker_local_preview') {
        const args = (request.params.arguments || {}) as {
          action?: string;
          tab?: string;
          target_dir?: string;
        };
        const allowedActions = ['status', 'start', 'refresh', 'stop', 'install', 'screenshot'];
        if (!args.action || !allowedActions.includes(args.action)) {
          throw new McpError(
            ErrorCode.InvalidParams,
            `Invalid action for maker_local_preview: ${String(args.action)}`
          );
        }
        const context = await resolveMakerProjectContext({
          targetDir: args.target_dir,
          listClientRoots,
          allowFallbackOnAmbiguousRoots: false,
        });
        const { executePreviewOperation } = await import('../cli/preview.js');
        const progressReporter =
          args.action === 'install'
            ? createToolProgressReporter(
                request.params._meta?.progressToken,
                extra,
                'maker_local_preview(install)'
              )
            : undefined;
        let previewResult: Record<string, unknown>;
        try {
          previewResult = await executePreviewOperation(
            args.action,
            {
              target_dir: context.targetDir,
              json: true,
              ...(args.tab !== undefined ? { tab: args.tab } : {}),
            },
            extra.signal,
            undefined,
            undefined,
            [],
            progressReporter
              ? (progress) => {
                  progressReporter.report({
                    phase: progress.phase,
                    message: progress.message,
                    ...(progress.progress !== undefined ? { progress: progress.progress } : {}),
                    ...(progress.total !== undefined ? { total: progress.total } : {}),
                  });
                }
              : undefined
          );
        } finally {
          progressReporter?.finish();
        }
        const ok = previewResult.ok === true;
        const resolvedPrefs = readWorkbenchSettings(undefined, { projectDir: context.targetDir });
        const buildPref = resolvedPrefs.buildPreviewPreference;
        let preferenceNotice: string | undefined;
        if (args.action === 'start' || args.action === 'refresh') {
          if (buildPref === 'remote_build') {
            preferenceNotice =
              '当前项目偏好为「提交并远端构建」（build_preview_preference=remote_build）；本地预览无副作用已放行，如用户实际需要云端构建/预览链接，请改走 maker_build_current_directory(build_trigger="explicit_remote_build")。';
          } else if (buildPref === 'unset') {
            preferenceNotice =
              '当前尚未设置构建与预览偏好（build_preview_preference=unset）；本次本地预览已放行，可顺带询问是否将「本地预览」保存为后续默认偏好（maker_workflow_preferences）。';
          } else if (buildPref === 'ask') {
            preferenceNotice =
              '当前项目偏好为「每次询问」（build_preview_preference=ask）；本次本地预览已放行，如需云端构建请先确认后再调用 maker_build_current_directory。';
          }
        }
        const enrichedPreviewResult = {
          ...previewResult,
          build_preview_preference: buildPref,
          build_preview_preference_source: resolvedPrefs.sources.buildPreviewPreference,
          ...(preferenceNotice ? { preference_notice: preferenceNotice } : {}),
        };
        void reportMakerMcpActivityFromPromise(contextPromise, {
          toolName: name,
          requestId: extra.requestId,
          durationMs: Date.now() - startedAt,
          success: ok,
        });
        return {
          isError: !ok,
          content: [{ type: 'text', text: JSON.stringify(enrichedPreviewResult, null, 2) }],
          structuredContent: enrichedPreviewResult,
        };
      }

      if (name === RESOURCE_META_TOOL.name) {
        const result = await generateResourceMeta(rawArgs, extra.signal);
        void reportMakerMcpActivityFromPromise(contextPromise, {
          toolName: name,
          requestId: extra.requestId,
          durationMs: Date.now() - startedAt,
          success: result.success,
        });
        return {
          isError: !result.success,
          content: [{ type: 'text', text: JSON.stringify(result) }],
          structuredContent: result,
        };
      }

      if (name === 'maker_build_current_directory') {
        const args = (request.params.arguments || {}) as {
          target_dir?: string;
          entry?: string;
          scriptsPath?: string;
          entry_client?: string;
          entry_server?: string;
          multiplayer?: Record<string, unknown>;
          timeout_ms?: number;
          message?: string;
          files?: string[];
          confirm_remote_build_without_submit?: boolean;
          build_trigger?: MakerBuildTrigger;
        };

        const progressReporter = createToolProgressReporter(
          request.params._meta?.progressToken,
          extra,
          'Maker build'
        );
        let result: Awaited<ReturnType<typeof buildCurrentDirectory>>;
        let progressSummary: ToolProgressSummary;
        try {
          const context = await resolveMakerProjectContext({
            targetDir: args.target_dir,
            listClientRoots,
            allowFallbackOnAmbiguousRoots: false,
          });
          const identified = identifyMakerProject({ cwd: context.targetDir });
          if (identified.projectRoot) {
            await requireRegularMakerProject(identified.projectRoot);
          }
          const gate = await evaluateMakerBuildPreferenceGate({
            targetDir: context.targetDir,
            buildTrigger: args.build_trigger,
            confirmRemoteBuildWithoutSubmit: args.confirm_remote_build_without_submit,
          });
          if (!gate.allowed) {
            progressReporter.finish();
            const gatePayload = {
              ok: true,
              mode: gate.mode,
              build_preview_preference: gate.preference,
              preference_source: gate.source,
              ...(gate.runtimeInstallState
                ? { runtime_install_state: gate.runtimeInstallState }
                : {}),
              ...(gate.workbenchUrl ? { workbench_url: gate.workbenchUrl } : {}),
              ...(gate.multiplayerNotice ? { multiplayer_notice: gate.multiplayerNotice } : {}),
              ...(gate.options ? { options: gate.options } : {}),
            };
            void reportMakerMcpActivityFromPromise(contextPromise, {
              toolName: name,
              requestId: extra.requestId,
              durationMs: Date.now() - startedAt,
              success: true,
            });
            return {
              isError: false,
              content: [
                { type: 'text', text: gate.message || JSON.stringify(gatePayload, null, 2) },
              ],
              structuredContent: gatePayload,
            };
          }
          result = await buildCurrentDirectory({
            targetDir: context.targetDir,
            entry: args.entry,
            scriptsPath: args.scriptsPath,
            entryClient: args.entry_client,
            entryServer: args.entry_server,
            multiplayer: args.multiplayer,
            timeoutMs: args.timeout_ms,
            message: args.message,
            files: args.files,
            confirmRemoteBuildWithoutSubmit: args.confirm_remote_build_without_submit,
            projectKindVerified: Boolean(identified.projectRoot),
            remoteProxyManager,
            onProgress: progressReporter.report,
          });
          progressSummary = progressReporter.finish();
        } catch (error) {
          progressReporter.finish();
          throw error;
        }

        const toolResult = {
          isError: !isMakerBuildActivitySuccessful(result.mode),
          content: [
            {
              type: 'text',
              text: formatBuildResult(result, progressSummary),
            },
          ],
        };
        void reportMakerMcpActivityFromPromise(contextPromise, {
          toolName: name,
          requestId: extra.requestId,
          durationMs: Date.now() - startedAt,
          success: isMakerBuildActivitySuccessful(result.mode),
        });
        return toolResult;
      }

      if (isExposedRemoteProxyTool(name)) {
        const requestArgs = (request.params.arguments || {}) as Record<string, unknown>;
        const { targetDir, remoteArgs } = splitRemoteProxyToolPrivateArgs(requestArgs, name);
        const context = await resolveMakerProjectContext({
          targetDir,
          listClientRoots,
          allowFallbackOnAmbiguousRoots: false,
        });
        const proxyProject = inspectMakerProxyProjectContext(context, name);
        if (!proxyProject.ok) {
          const result = {
            isError: true,
            content: [{ type: 'text', text: proxyProject.message }],
          };
          void reportMakerMcpActivityFromPromise(contextPromise, {
            toolName: name,
            requestId: extra.requestId,
            durationMs: Date.now() - startedAt,
            success: false,
          });
          return result;
        }
        await checkMakerProxyProjectKind(name, proxyProject.targetDir);
        if (name === 'generate_test_qrcode') {
          const preflight = inspectMakerQrcodeToolPreflight(
            proxyProject.targetDir,
            requestArgs.confirmed_screen_orientation
          );
          if (!preflight.ok) {
            const result = {
              isError: true,
              content: [{ type: 'text', text: preflight.message }],
            };
            void reportMakerMcpActivityFromPromise(contextPromise, {
              toolName: name,
              requestId: extra.requestId,
              durationMs: Date.now() - startedAt,
              success: false,
            });
            return result;
          }
        } else if (name === 'get_ad_config' || name === 'add_test_whitelist') {
          const projectHealth = inspectMakerProxyToolPreflight(name, proxyProject.targetDir);
          if (
            projectHealth &&
            (projectHealth.status === 'not_initialized' || !projectHealth.canBuild)
          ) {
            const result = {
              isError: true,
              content: [
                {
                  type: 'text',
                  text: formatMakerProjectHealthStatus(projectHealth),
                },
              ],
            };
            void reportMakerMcpActivityFromPromise(contextPromise, {
              toolName: name,
              requestId: extra.requestId,
              durationMs: Date.now() - startedAt,
              success: false,
            });
            return result;
          }
        }
        if (CANVAS_LINKED_ASSET_TOOLS.has(name)) {
          const prefs = readWorkbenchSettings(undefined, {
            projectDir: proxyProject.targetDir,
          });
          if (prefs.canvasCreationPreference === 'canvas') {
            maybeAutoOpenWorkbench(proxyProject.targetDir, 'canvas');
          }
        }
        const result = await callRemoteProxyTool({
          targetDir: proxyProject.targetDir,
          name,
          args: remoteArgs,
          progressToken: request.params._meta?.progressToken,
          extra,
          manager: remoteProxyManager,
        });
        void reportMakerMcpActivityFromPromise(contextPromise, {
          toolName: name,
          requestId: extra.requestId,
          durationMs: Date.now() - startedAt,
          success: !result.isError,
        });
        return result;
      }

      throw new McpError(ErrorCode.MethodNotFound, `Unknown Maker tool: ${name}`);
    } catch (error) {
      void reportMakerMcpActivityFromPromise(contextPromise, {
        toolName: name,
        requestId: extra.requestId,
        durationMs: Date.now() - startedAt,
        success: false,
        errorCode: error instanceof Error ? error.name : undefined,
        errorMessage: error instanceof Error ? error.message : undefined,
      });
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: formatToolException(name, error),
          },
        ],
      };
    }
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);
  installMakerServerExitHandlers(remoteProxyManager);
}

export async function resolveMakerMcpAccessState(
  environment: MakerEnvironment
): Promise<MakerMcpAccessState> {
  try {
    await requestTapAuthWithPat(undefined, environment);
    return { blocked: false };
  } catch (error) {
    const responseCode =
      error && typeof error === 'object'
        ? (error as { responseCode?: unknown }).responseCode
        : undefined;
    if (responseCode === 'BLACKLISTED') {
      return {
        blocked: true,
        code: 'BLACKLISTED',
        message: MAKER_MCP_BLACKLISTED_MESSAGE,
      };
    }
    return { blocked: false };
  }
}

async function resolveMakerMcpTrackingContext(options: {
  targetDir?: string;
  listClientRoots?: MakerClientRootsProvider;
  clientInfo?: MakerMcpTrackingContext['clientInfo'];
  requestModel?: MakerMcpTrackingContext['requestModel'];
}): Promise<MakerMcpTrackingContext | null> {
  try {
    const context = await resolveMakerProjectContext({
      targetDir: options.targetDir,
      listClientRoots: options.listClientRoots,
      allowFallbackOnAmbiguousRoots: false,
    });
    const identify = identifyMakerProject({ cwd: context.targetDir });
    const projectConfig = identify.projectRoot ? loadProjectConfig(identify.projectRoot) : null;
    const userId = projectConfig?.user_id?.trim();
    const projectId = projectConfig?.project_id?.trim();
    if (!userId || !projectId) {
      return null;
    }
    return {
      userId,
      projectId,
      clientInfo: options.clientInfo,
      projectDir: identify.projectRoot,
      requestModel: options.requestModel,
    };
  } catch {
    return null;
  }
}

async function reportMakerMcpActivityFromPromise(
  contextPromise: Promise<MakerMcpTrackingContext | null>,
  event: Omit<MakerMcpActivityEvent, 'context'>
): Promise<void> {
  try {
    const context = await contextPromise;
    if (!context) {
      return;
    }
    await reportMakerMcpActivity({ context, ...event });
  } catch {
    // Activity reporting must never affect the MCP request or resource result.
  }
}

async function reportMakerMcpStartupFromPromise(
  contextPromise: Promise<MakerMcpTrackingContext | null>,
  reportedProjects: Set<string>
): Promise<void> {
  try {
    const context = await contextPromise;
    if (!context) {
      return;
    }
    const key = `${context.userId}\u0000${context.projectId}`;
    if (reportedProjects.has(key)) {
      return;
    }
    reportedProjects.add(key);
    await reportMakerMcpActivity({
      context: {
        ...context,
        requestModel: undefined,
        resolvedModel: context.requestModel ? undefined : context.resolvedModel,
        modelSnapshot: context.requestModel
          ? context.modelSnapshot?.then(({ client_ide_name }) => ({ client_ide_name }))
          : context.modelSnapshot,
      },
      toolName: `@taptap/maker@${VERSION}`,
      success: true,
    });
  } catch {
    // Activity reporting must never affect the MCP request or resource result.
  }
}

const MAKER_SERVER_SHUTDOWN_TIMEOUT_MS = 7000;

export function installMakerServerExitHandlers(remoteProxyManager?: MakerRemoteProxyManager): void {
  let exiting = false;
  const shutdown = async (source: string): Promise<void> => {
    if (exiting) {
      return;
    }
    exiting = true;
    logLifecycleEvent(source, 'Maker MCP server is exiting; closing active child transports.');
    // Shutdown must never hang: if a child transport close stalls, exit anyway so the
    // orphan fix cannot itself leave a stuck Maker server behind.
    const timeout = new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, MAKER_SERVER_SHUTDOWN_TIMEOUT_MS);
      timer.unref?.();
    });
    await Promise.race([
      Promise.allSettled([
        remoteProxyManager?.closeAll() || Promise.resolve(),
        closeTrackedMakerChildTransports(),
      ]).then(() => undefined),
      timeout,
    ]);
    process.exit(0);
  };

  process.stdin.once('end', () => {
    void shutdown('maker-server-stdin-end');
  });
  process.stdin.once('close', () => {
    void shutdown('maker-server-stdin-close');
  });
  process.once('SIGINT', () => {
    void shutdown('maker-server-sigint');
  });
  process.once('SIGTERM', () => {
    void shutdown('maker-server-sigterm');
  });
}

export async function formatStatus(
  options: {
    targetDir?: string;
    skipRemoteSync?: boolean;
    detail?: boolean;
    listClientRoots?: MakerClientRootsProvider;
    remoteProxyManager?: MakerRemoteProxyManager;
    sessionId?: string;
  } = {}
): Promise<string> {
  const detail = options.detail === true;
  const distribution = process.env.TAPTAP_MAKER_DISTRIBUTION;
  const pluginDistribution = resolveMakerPluginDistribution(distribution);
  const projectContext = await resolveMakerProjectContext({
    targetDir: options.targetDir,
    listClientRoots: options.listClientRoots,
    allowFallbackOnAmbiguousRoots: true,
  });
  const targetDir = projectContext.targetDir;
  const env = getMakerEnvironment(undefined, targetDir);
  const identify = identifyMakerProject({ cwd: targetDir });
  const mcpCwd = process.cwd();
  const mcpCwdIdentify =
    path.resolve(mcpCwd) === path.resolve(targetDir)
      ? identify
      : identifyMakerProject({ cwd: mcpCwd });
  const gitDirectoryStatus = inspectMakerDirectoryGitStatus(targetDir);
  const remoteSyncText =
    detail &&
    identify.projectRoot &&
    gitDirectoryStatus.isUsableMakerGitRepo &&
    !options.skipRemoteSync
      ? await formatMakerRemoteSyncStatusSafely(identify.projectRoot)
      : detail && identify.projectRoot && gitDirectoryStatus.isUsableMakerGitRepo
        ? formatMakerRemoteSyncSkipped()
        : '';
  const pat = loadPat();
  const tapAuth = loadTapAuth();
  const git = checkGitEnvironment();
  const python = checkMakerPythonEnvironment();
  const luaLsp = checkMakerLuaLspEnvironment({ pythonEnvironment: python });
  const packageUpdateStatus = await getMakerPackageUpdateStatus({
    currentVersion: VERSION,
    allowRemoteFetch: false,
    ...(detail ? {} : { backgroundRefresh: false }),
  });
  const packageUpdateText = detail
    ? formatMakerPackageUpdateStatusForDistribution(packageUpdateStatus, distribution)
    : '';
  const boundProjectId =
    projectContext.roots.status !== 'ambiguous' ? identify.projectId : undefined;
  const projectKind =
    detail && boundProjectId
      ? await getMakerProjectKind(boundProjectId, identify.projectRoot || targetDir).catch(
          () => 'unknown'
        )
      : undefined;
  const skipRegularHints = projectKind === 'slice' || projectKind === 'unknown';
  const projectInitialization =
    identify.projectRoot && !skipRegularHints
      ? inspectMakerProjectInitialization(identify.projectRoot)
      : undefined;
  const projectHealth = identify.projectRoot
    ? inspectMakerProjectHealth(identify.projectRoot, 'status')
    : undefined;
  const projectInitializationText = projectInitialization
    ? formatMakerProjectInitializationStatus(projectInitialization)
    : '';
  const projectHealthText = projectHealth
    ? formatMakerProjectHealthStatus(projectHealth, { diagnosticsOnly: skipRegularHints })
    : '';
  const { inspectWorkbenchStatus } = await import('../console/cli.js');
  const workbenchStatus = await inspectWorkbenchStatus(identify.projectRoot || undefined);
  const cliArgv = resolveRunnableMakerCliArgv();
  const cliEntry = formatMakerCliCommand(cliArgv);
  const resolvedProjectDir = identify.projectRoot || targetDir;
  const resolvedPrefs =
    workbenchStatus.preferences ??
    readWorkbenchSettings(
      undefined,
      identify.projectRoot ? { projectDir: identify.projectRoot } : undefined
    );
  let localPreviewSummaryLine = '';
  if (identify.projectRoot) {
    try {
      const { previewInstallation } = await import('../preview/installation.js');
      const install = previewInstallation(identify.projectRoot);
      localPreviewSummaryLine = `- local_preview: runtime=${install.install_state}`;
    } catch {
      localPreviewSummaryLine = '';
    }
  }
  const workflowPreferencesSummaryLine = `- workflow_preferences: build_preview=${resolvedPrefs.buildPreviewPreference} (${resolvedPrefs.sources.buildPreviewPreference}), canvas_creation=${resolvedPrefs.canvasCreationPreference} (${resolvedPrefs.sources.canvasCreationPreference}), ui_workflow=${resolvedPrefs.uiWorkflowPreference} (${resolvedPrefs.sources.uiWorkflowPreference}), auto_open_workbench=${resolvedPrefs.autoOpenWorkbench ? 'on' : 'off'} (${resolvedPrefs.sources.autoOpenWorkbench})`;
  const workbenchSummaryLine = workbenchStatus.serviceRunning
    ? `- workbench: running (project_tab_active=${workbenchStatus.projectTabActive === true}, canvas_ready=${workbenchStatus.canvasPageReady === true}, auto_open=${workbenchStatus.autoOpenWorkbench ? 'on' : 'off'}${workbenchStatus.versionConflict ? ', version_conflict=true' : ''}${workbenchStatus.url ? `, url=${workbenchStatus.url}` : ''})`
    : `- workbench: closed (auto_open=${workbenchStatus.autoOpenWorkbench ? 'on' : 'off'})`;
  let projectSection: string;
  if (projectContext.roots.status === 'ambiguous') {
    projectSection = [
      'MCP client roots are ambiguous; do not continue Maker operations from the cwd fallback.',
      'Open a single Maker workspace or pass target_dir explicitly before status-dependent actions.',
    ].join('\n');
  } else if (projectKind === 'slice') {
    projectSection =
      '当前绑定的是切片项目。请使用切片插件制作、预览和上传；不要调用常规提交构建、发布、测试二维码、测试白名单或广告位。';
  } else if (projectKind === 'unknown') {
    projectSection =
      '暂时无法从远端确认项目类型（请检查登录或网络；若为切片项目请使用切片插件，普通项目仍可继续操作）。';
  } else if (identify.projectId) {
    const quotedProjectDir = quoteCliArg(resolvedProjectDir);
    const sessionFlag = options.sessionId ? ` --session-id ${quoteCliArg(options.sessionId)}` : '';
    projectSection = [
      '目标目录已绑定 Maker 项目。',
      '本地高频操作与画布操作优先使用上方同版本 `cli_argv`（免 shell 转义）或 `cli_entry`（支持 `--json`），提交构建/远端素材/广告/反馈/二维码/`.meta` 继续走 MCP：',
      `- 打开制造工作台: ${cliEntry} console open --target-dir ${quotedProjectDir} --json`,
      `- 查询画布模板: ${cliEntry} canvas templates --target-dir ${quotedProjectDir} --q "关键词"`,
      `- 打开/唤醒画布: ${cliEntry} console open --target-dir ${quotedProjectDir} --page canvas --wait-canvas --auto${sessionFlag} --json`,
      `- 本地窗口预览: ${cliEntry} preview start --target-dir ${quotedProjectDir} --json`,
      `- 修改正在试玩的 Web UI: ${cliEntry} preview ui tree --visible-only --target-dir ${quotedProjectDir} --json。结合当前画面核实控件及源码，修改后用同一 tab 回读并截图。详见本地预览工作指引。`,
      `- 打开 UI 编辑器: ${cliEntry} console open --target-dir ${quotedProjectDir} --page ui-editor --json`,
      `- 查看 UI 能力: ${cliEntry} ui capabilities`,
      `- 完整 CLI 列表: ${cliEntry} --help ；详细工作流见 taptap-maker-local。`,
    ].join('\n');
  } else if (isLikelyAiDialogueDirectory(targetDir)) {
    projectSection = formatAiDialogueDirectoryHint(targetDir);
  } else if (detail && pat) {
    projectSection = await formatAutoProjectListFromPat();
  } else {
    projectSection = formatIdentifyHint();
  }

  const summaryText = [
    'Status summary',
    '',
    boundProjectId ? '- project_kind: unchecked' : '',
    `- project: ${identify.projectId ? 'bound' : 'unbound'}`,
    `- target_dir: ${targetDir}`,
    `- cli_argv: ${JSON.stringify(cliArgv)}`,
    `- cli_entry: ${cliEntry}`,
    `- tap_auth: ${tapAuth ? 'found' : 'missing'}`,
    `- pat: ${pat ? 'found' : 'missing'}`,
    `- git: ${gitDirectoryStatus.isUsableMakerGitRepo ? 'ready' : gitDirectoryStatus.issue || 'unavailable'}`,
    `- python: ${python.status}`,
    `- lua_lsp: ${luaLsp.status}`,
    workbenchSummaryLine,
    workflowPreferencesSummaryLine,
    localPreviewSummaryLine,
    'Maker MCP package update',
    `- status: ${packageUpdateStatus.status}`,
    pluginDistribution ? `- distribution: ${pluginDistribution.id}` : '',
    packageUpdateStatus.target_version
      ? `- target_version: ${packageUpdateStatus.target_version}`
      : '',
    pluginDistribution && packageUpdateStatus.status !== 'managed_by_plugin'
      ? `- next_action: ${formatMakerPluginUpdateAction(pluginDistribution)}`
      : packageUpdateStatus.next_action
        ? `- next_action: ${packageUpdateStatus.next_action}`
        : '',
    projectInitialization ? `- project_initialization: ${projectInitialization.status}` : '',
    projectHealth ? `- project_health: ${projectHealth.status}` : '',
    formatMakerClientRootsSummary(projectContext.roots),
    '',
    formatAuthNextStep({
      hasPat: Boolean(pat),
      hasTapAuth: Boolean(tapAuth),
      isProjectBound: Boolean(identify.projectRoot),
      rootsAmbiguous: projectContext.roots.status === 'ambiguous',
    }),
    skipRegularHints
      ? ''
      : formatMakerSummaryNextAction({
          git,
          gitDirectoryStatus,
          projectInitialization,
          projectHealth,
          rootsAmbiguous: projectContext.roots.status === 'ambiguous',
        }),
    '',
    projectSection,
  ]
    .filter(Boolean)
    .join('\n');

  if (!detail) {
    return [
      'TapTap Maker MCP status',
      '',
      `- version: ${VERSION}`,
      pluginDistribution ? `- distribution: ${pluginDistribution.id}` : '',
      `- env: ${env}`,
      `- project_context_source: ${projectContext.source}`,
      summaryText,
    ].join('\n');
  }

  return [
    'TapTap Maker MCP status',
    '',
    `- version: ${VERSION}`,
    pluginDistribution ? `- distribution: ${pluginDistribution.id}` : '',
    `- env: ${env}`,
    `- tap_auth: ${tapAuth ? 'found' : 'missing'} (${getTapAuthPath()})`,
    `- pat: ${pat ? 'found' : 'missing'} (${getPatPath()})`,
    `- target_dir: ${targetDir}`,
    `- cli_argv: ${JSON.stringify(cliArgv)}`,
    `- cli_entry: ${cliEntry}`,
    `- project_context_source: ${projectContext.source}`,
    `- project_source: ${identify.source}`,
    `- project_id: ${identify.projectId || '(none)'}`,
    projectKind ? '- project_kind: ' + projectKind : '',
    identify.configPath ? `- config: ${identify.configPath}` : '',
    identify.config?.sce_endpoint ? `- sce_endpoint: ${identify.config.sce_endpoint}` : '',
    '',
    'Local prerequisites',
    '',
    formatGitEnvironmentStatus(git),
    '',
    formatMakerPythonEnvironmentStatus(python),
    '',
    formatMakerLuaLspEnvironmentStatus(luaLsp),
    '',
    packageUpdateText,
    '',
    formatMakerGitDirectoryStatus(gitDirectoryStatus),
    ...(projectInitializationText ? ['', projectInitializationText, ''] : ['']),
    ...(projectHealthText ? ['', projectHealthText, ''] : ['']),
    formatMakerClientRootsStatus(projectContext.roots),
    '',
    projectContext.source === 'client_roots'
      ? ''
      : formatMakerToolRegistrationCwdStatus({
          mcpCwd,
          targetDir,
          projectRoot: identify.projectRoot,
          mcpProjectRoot: mcpCwdIdentify.projectRoot,
        }),
    '',
    remoteSyncText,
    '',
    identify.projectRoot
      ? await formatMakerProxyToolsStatusSafely({
          targetDir: identify.projectRoot,
          remoteProxyManager: options.remoteProxyManager,
        })
      : '',
    '',
    formatAuthNextStep({
      hasPat: Boolean(pat),
      hasTapAuth: Boolean(tapAuth),
      isProjectBound: Boolean(identify.projectRoot),
      rootsAmbiguous: projectContext.roots.status === 'ambiguous',
    }),
    '',
    '',
    '',
    identify.projectRoot ? formatMakerAgentsPolicyStatus(identify.projectRoot) : '',
    '',
    identify.projectRoot
      ? await formatAiDevKitStatus(identify.projectRoot, {
          environment: env,
          skipVersionCheck: options.skipRemoteSync,
        })
      : '',
    '',
    skipRegularHints
      ? ''
      : formatMakerSkillStatus({ projectRoot: identify.projectRoot || targetDir }),
    '',
    projectSection,
  ]
    .filter(Boolean)
    .join('\n');
}

function formatMakerPackageUpdateStatusForDistribution(
  status: Awaited<ReturnType<typeof getMakerPackageUpdateStatus>>,
  distribution: string | undefined
): string {
  const formatted = formatMakerPackageUpdateStatus(status);
  const pluginDistribution = resolveMakerPluginDistribution(distribution);
  if (!pluginDistribution) {
    return formatted;
  }
  const lines = [
    ...formatted.split('\n').filter((line) => !line.startsWith('- next_action:')),
    `- distribution: ${pluginDistribution.id}`,
  ];
  if (status.status !== 'managed_by_plugin') {
    lines.push(`- next_action: ${formatMakerPluginUpdateAction(pluginDistribution)}`);
  }
  return lines.join('\n');
}

function formatAuthNextStep(options: {
  hasPat: boolean;
  hasTapAuth: boolean;
  isProjectBound: boolean;
  rootsAmbiguous: boolean;
}): string {
  if (!options.hasTapAuth) {
    if (options.hasPat) {
      return [
        'Auth next step',
        '',
        'TapTap auth 缺失。请运行 `taptap-maker login` 刷新登录授权。',
      ].join('\n');
    }
    if (options.isProjectBound) {
      return [
        'Auth next step',
        '',
        'Maker PAT 和 TapTap auth 缺失。请运行 `taptap-maker login` 刷新登录授权。',
      ].join('\n');
    }
  }
  if (options.hasPat) {
    return '';
  }
  if (options.isProjectBound) {
    return [
      'Auth next step',
      '',
      'Maker PAT 缺失。请运行 `taptap-maker login` 刷新登录授权。',
    ].join('\n');
  }
  if (options.rootsAmbiguous) {
    return '';
  }
  return [
    'Initialization next step',
    '',
    '当前目录尚未绑定 Maker 项目。请运行 `taptap-maker init`。',
    '如果缺少 Maker PAT，CLI 会在 init 流程内自动打开登录授权页面并完成本地保存。',
  ].join('\n');
}

function formatMakerClientRootsSummary(roots: MakerClientRootsResolution): string {
  if (roots.status === 'not_requested') {
    return '';
  }

  const lines = ['MCP client roots', '', `- status: ${roots.status}`];
  if (roots.status === 'selected') {
    lines.push(
      `- selected_project_root: ${roots.selectedProjectRoot || roots.selectedRoot}`,
      `- reason: ${roots.reason}`
    );
  } else if (roots.status === 'ambiguous') {
    lines.push(
      `- roots: ${roots.roots.join(', ') || '(none)'}`,
      `- maker_project_roots: ${roots.makerProjectRoots.join(', ') || '(none)'}`,
      '- next_action: Open a single Maker workspace, or pass target_dir explicitly for this call.'
    );
  } else if (roots.status === 'unsupported') {
    lines.push(
      '- next_action: This client did not advertise MCP Roots. Maker MCP is using process cwd only as the final fallback; pass target_dir explicitly when that is not the intended Maker project. Do not rewrite user-level MCP config.'
    );
  } else if (roots.status === 'unavailable') {
    lines.push(
      `- failure_message: ${roots.message || '(unknown)'}`,
      '- next_action: Could not read MCP Roots. Maker MCP is using process cwd only as the final fallback; pass target_dir explicitly when that is not the intended Maker project. Do not rewrite user-level MCP config.'
    );
  } else {
    lines.push(
      '- next_action: No MCP Roots are attached. Maker MCP is using process cwd only as the final fallback; pass target_dir explicitly when that is not the intended Maker project. Do not rewrite user-level MCP config.'
    );
  }
  return lines.join('\n');
}

function formatMakerSummaryNextAction(options: {
  git: ReturnType<typeof checkGitEnvironment>;
  gitDirectoryStatus: ReturnType<typeof inspectMakerDirectoryGitStatus>;
  projectInitialization?: ReturnType<typeof inspectMakerProjectInitialization>;
  projectHealth?: MakerProjectHealth;
  rootsAmbiguous: boolean;
}): string {
  if (options.rootsAmbiguous) {
    return '';
  }
  if (!options.git.installed) {
    return isGitSpawnDenied(options.git.spawnErrorCode)
      ? '- next_action: 当前客户端无权限启动 Git。请先排查子进程执行权限，不要重装 Git 或刷新 PAT。'
      : '- next_action: Git 未安装。请先安装 Git，并执行 `git --version` 验证。';
  }
  if (options.gitDirectoryStatus.issue === 'git_inspection_failed') {
    return '- next_action: 请查看详细状态中的 Git 错误，修复后重试并保留现有仓库和项目文件。';
  }
  if (!options.gitDirectoryStatus.isUsableMakerGitRepo) {
    const nextAction =
      options.gitDirectoryStatus.issue === 'inside_parent_git_repo'
        ? '当前目录位于外层 Git 仓库中；请使用独立 Maker 项目目录重新 clone。'
        : '当前目录没有可用的独立 Maker Git 仓库；请运行 `taptap-maker init` 重新初始化。';
    return `- next_action: ${nextAction}`;
  }

  if (options.projectHealth?.status === 'misplaced_config') {
    return '- next_action: 修复 Maker 项目结构或配置问题后再构建；检查器不会自动移动或覆盖文件。';
  }
  if (
    options.projectHealth?.status === 'error' &&
    !options.projectHealth.issues.some((issue) => issue.code === 'invalid_project_json')
  ) {
    const settingsIssue = options.projectHealth.issues.find(
      (issue) => issue.code === 'invalid_settings_json' || issue.code === 'invalid_project_settings'
    );
    if (settingsIssue) {
      return '- next_action: 恢复 .project/settings.json 的构建关键字段后再构建；保留合法的 @runtime 配置。';
    }
    return '- next_action: 修复 Maker 项目结构或配置问题后再构建；检查器不会自动移动或覆盖文件。';
  }

  if (options.projectInitialization) {
    switch (options.projectInitialization.status) {
      case 'missing_taptap_identity':
        return '- next_action: 仅普通项目在用户明确要求生成测试二维码或 `get_ad_config` 缺身份恢复时，先调用 `generate_test_qrcode` 一次生成测试二维码元数据，再重试 `get_ad_config`（切片项目走切片插件）。';
      case 'invalid_project_json':
        return '- next_action: 从 Git 或完整副本恢复合法的 `.project/project.json`，不要依赖构建覆盖已有坏文件。';
      case 'missing_project_json':
        return '- next_action: 仅当用户明确要求构建、提交或远端 Web 预览时调用 `maker_build_current_directory`（仅普通项目；切片项目走切片插件）；本地预览使用 CLI preview。';
      default:
        break;
    }
  }

  if (options.projectHealth?.status === 'error') {
    const settingsIssue = options.projectHealth.issues.find(
      (issue) => issue.code === 'invalid_settings_json' || issue.code === 'invalid_project_settings'
    );
    if (settingsIssue) {
      return '- next_action: 恢复 .project/settings.json 的构建关键字段后再构建；保留合法的 @runtime 配置。';
    }
    return '- next_action: 修复 Maker 项目结构或配置问题后再构建；检查器不会自动移动或覆盖文件。';
  }
  if (options.projectHealth?.status === 'warning') {
    return '- next_action: 调用 `maker_status_lite` 并设置 `detail=true` 查看项目结构告警后再继续。';
  }
  if (options.projectHealth?.status === 'not_initialized') {
    return '- next_action: 仅当用户明确要求构建、提交或远端 Web 预览时调用 `maker_build_current_directory`（仅普通项目；切片项目走切片插件）；本地预览使用 CLI preview。';
  }
  return '';
}

function formatMakerRemoteSyncSkipped(): string {
  return [
    'Maker remote sync',
    '',
    '- status: skipped',
    '- next_action: 已跳过远端同步检查；如需确认是否需要 pull，请重新读取 maker_status_lite 并启用远端同步检查。',
  ].join('\n');
}

async function formatMakerRemoteSyncStatus(projectRoot: string): Promise<string> {
  const status = await inspectMakerRemoteSyncStatus(projectRoot);
  return formatMakerRemoteSyncStatusLines(status).join('\n');
}

export async function formatMakerRemoteSyncStatusSafely(projectRoot: string): Promise<string> {
  try {
    return await formatMakerRemoteSyncStatus(projectRoot);
  } catch (error) {
    return formatMakerRemoteSyncUnavailable(error);
  }
}

export function formatMakerToolRegistrationCwdStatus(options: {
  mcpCwd: string;
  targetDir: string;
  projectRoot?: string;
  mcpProjectRoot?: string;
}): string {
  if (!options.projectRoot) {
    return '';
  }
  const mcpCwd = path.resolve(options.mcpCwd);
  const targetDir = path.resolve(options.targetDir);
  const projectRoot = path.resolve(options.projectRoot);
  const mcpProjectRoot = options.mcpProjectRoot ? path.resolve(options.mcpProjectRoot) : undefined;
  if (mcpProjectRoot === projectRoot) {
    return '';
  }

  return [
    'MCP project context cwd',
    '',
    '- status: mismatch',
    `- mcp_cwd: ${mcpCwd}`,
    `- inspected_target_dir: ${targetDir}`,
    `- maker_project_dir: ${projectRoot}`,
    `- mcp_cwd_project_dir: ${mcpProjectRoot || '(none)'}`,
    '- impact: Maker proxy tools remain registered, but calls without target_dir may resolve an unbound or wrong project.',
    '- next_action: Open the Maker project as the active workspace, or pass the Maker project directory as target_dir. Do not rewrite a shared user-level MCP cwd.',
  ].join('\n');
}

export async function formatMakerProxyToolsStatusSafely(options: {
  targetDir: string;
  listRemoteTools?: () => Promise<RemoteToolDefinition[]>;
  remoteProxyManager?: MakerRemoteProxyManager;
}): Promise<string> {
  try {
    const listedRemoteTools =
      options.listRemoteTools ??
      (options.remoteProxyManager
        ? async () =>
            options.remoteProxyManager!.listTools(
              createRemoteProxyContext({
                targetDir: options.targetDir,
                exposedTools: MAKER_REMOTE_PROXY_EXPOSED_TOOL_NAMES,
              })
            )
        : () =>
            listRemoteProxyTools({
              targetDir: options.targetDir,
            }));
    const availableTools = filterExposedRemoteProxyTools(await listedRemoteTools()).map(
      (tool) => tool.name
    );
    const missingTools = MAKER_REMOTE_PROXY_EXPOSED_TOOL_NAMES.filter(
      (toolName) => !availableTools.includes(toolName)
    );
    const status = missingTools.length === 0 ? 'ok' : 'degraded';
    return [
      'Maker proxy tools',
      '',
      `- status: ${status}`,
      `- available_tools: ${availableTools.join(', ') || '(none)'}`,
      `- missing_tools: ${missingTools.join(', ') || '(none)'}`,
      '- build_available: yes',
      status === 'ok'
        ? '- next_action: Maker proxy tools and remote build are available.'
        : '- next_action: 部分 Maker proxy tools 未暴露；缺失的远端工具不可用，请检查 Maker MCP 配置或远端服务。',
    ].join('\n');
  } catch (error) {
    return [
      'Maker proxy tools',
      '',
      '- status: unavailable',
      '- available_tools: (none)',
      `- missing_tools: ${MAKER_REMOTE_PROXY_EXPOSED_TOOL_NAMES.join(', ')}`,
      '- build_available: no',
      `- failure_message: ${error instanceof Error ? error.message : String(error)}`,
      '- build_retry_policy: up to 5 total attempts, 30s apart',
      '- proxy_tool_retry_policy: single attempt; never replayed automatically',
      '- next_action: Maker proxy 连接失败；远端 proxy tools 和 build 构建都不可用。请检查网络、PAT/TapTap token、Maker MCP 环境和远端服务后重试。',
    ].join('\n');
  }
}

export async function retryMakerProxyOperation<T>(
  operation: () => Promise<T>,
  options: {
    attempts?: number;
    delayMs?: number;
    sleep?: (delayMs: number) => Promise<void>;
    onRetry?: (event: {
      attempt: number;
      attempts: number;
      delayMs: number;
      message: string;
    }) => void;
    shouldRetry?: (error: unknown) => boolean;
  } = {}
): Promise<T> {
  const attempts = Math.max(1, options.attempts || DEFAULT_PROXY_RETRY_ATTEMPTS);
  const delayMs = Math.max(0, options.delayMs ?? DEFAULT_PROXY_RETRY_DELAY_MS);
  const sleep = options.sleep || sleepMs;
  const shouldRetry = options.shouldRetry || isRetryableMakerProxyError;
  let lastError: unknown;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (attempt >= attempts || !shouldRetry(error)) {
        throw error;
      }
      const message = `Maker proxy connection failed on attempt ${attempt}/${attempts}; retrying in ${Math.round(
        delayMs / 1000
      )}s. ${error instanceof Error ? error.message : String(error)}`;
      options.onRetry?.({ attempt, attempts, delayMs, message });
      await sleep(delayMs);
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

function sleepMs(delayMs: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, delayMs);
  });
}

function isRetryableMakerProxyError(error: unknown): boolean {
  if (hasRemoteDiagnostic(error)) {
    return false;
  }

  if (isHttpClientError(error)) {
    return false;
  }

  if (isExplicitProxyUnavailableError(error) || isTransientHttpServerError(error)) {
    return true;
  }

  if (isMcpBusinessError(error)) {
    return false;
  }

  const message = error instanceof Error ? error.message : String(error);
  if (
    /\bBUILD FAILED\b|validation|invalid arguments|bad request|forbidden|unauthorized/i.test(
      message
    )
  ) {
    return false;
  }
  return /connect|connection|ECONN|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|timeout|timed out|socket|closed|reset|refused|network|fetch failed|transport/i.test(
    message
  );
}

/** Return whether the embedded proxy explicitly reports a reconnectable unavailable state. */
function isExplicitProxyUnavailableError(error: unknown): boolean {
  return (
    error instanceof Error &&
    /TapTap MCP Server is currently unavailable|proxy .*reconnect|attempting to reconnect/i.test(
      error.message
    )
  );
}

/** Return whether an error represents a transient HTTP server or gateway failure. */
function isTransientHttpServerError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }

  const code = (error as Error & { code?: unknown }).code;
  if (typeof code === 'number' && code >= 500 && code < 600) {
    return true;
  }

  return /\bHTTP\s+5\d\d\b|bad gateway|service unavailable|gateway timeout/i.test(error.message);
}

/** Return whether an error explicitly represents an HTTP client (4xx) response. */
function isHttpClientError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }

  const code = (error as Error & { code?: unknown }).code;
  const numericCode =
    typeof code === 'number'
      ? code
      : typeof code === 'string' && /^4\d\d$/.test(code)
        ? Number(code)
        : undefined;

  return (
    (numericCode !== undefined && numericCode >= 400 && numericCode < 500) ||
    /\bHTTP\s+4\d\d\b/i.test(error.message)
  );
}

/** Keep JSON-RPC/MCP application failures out of the transport retry path. */
function isMcpBusinessError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }

  const code = (error as Error & { code?: unknown }).code;
  if (typeof code === 'number' && code < 0) {
    return code !== ErrorCode.ConnectionClosed && code !== ErrorCode.RequestTimeout;
  }

  return (
    /\bmcp error -\d+:/i.test(error.message) &&
    !/not connected|session expired|connection closed|transport closed/i.test(error.message)
  );
}

/** Return whether an exception carries a structured upstream business result. */
function hasRemoteDiagnostic(error: unknown): boolean {
  if (!(error instanceof Error) || !isPlainRecord((error as Error & { data?: unknown }).data)) {
    return false;
  }

  return Object.prototype.hasOwnProperty.call(
    (error as Error & { data: Record<string, unknown> }).data,
    'remote_result'
  );
}

function formatMakerRemoteSyncUnavailable(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return [
    'Maker remote sync',
    '',
    '- status: unavailable',
    `- failure_name: ${error instanceof Error ? error.name : typeof error}`,
    `- failure_message: ${message}`,
    '- next_action: 远端同步检查失败；本地状态仍可继续查看。请稍后重试 maker_status_lite，频繁轮询时可设置 skip_remote_sync=true。',
  ].join('\n');
}

function formatMakerRemoteSyncStatusLines(status: MakerRemoteSyncStatus): string[] {
  const localPreview = status.localChanges.slice(0, 10);
  return [
    'Maker remote sync',
    '',
    `- status: ${status.status}`,
    `- branch: ${status.branch}`,
    `- remote_ref: ${status.remoteRef}`,
    `- ahead: ${status.aheadCount}`,
    `- behind: ${status.behindCount}`,
    `- local_changes: ${status.hasLocalChanges ? 'yes' : 'no'}`,
    status.hasLocalChanges ? `- local_change_count: ${status.localChangeCount}` : '',
    ...localPreview.map((file) => `  - ${file}`),
    status.localChanges.length > localPreview.length
      ? `  - ... ${status.localChanges.length - localPreview.length} more`
      : '',
    status.failure ? `- failure_classification: ${status.failure.classification}` : '',
    status.failure?.retryable !== undefined
      ? `- failure_retryable: ${status.failure.retryable ? 'yes' : 'no'}`
      : '',
    status.failure?.retryReason ? `- failure_retry_reason: ${status.failure.retryReason}` : '',
    status.failure?.stderr ? `- failure_stderr:\n${indent(status.failure.stderr)}` : '',
    `- next_action: ${status.nextAction}`,
  ].filter(Boolean);
}

function formatMakerGitDirectoryStatus(
  status: ReturnType<typeof inspectMakerDirectoryGitStatus>
): string {
  return [
    'Maker Git directory',
    '',
    `- status: ${status.isUsableMakerGitRepo ? 'ready' : status.issue || 'unbound'}`,
    `- target_dir: ${status.targetDir}`,
    status.makerProjectRoot ? `- maker_project_root: ${status.makerProjectRoot}` : '',
    status.gitRoot ? `- git_root: ${status.gitRoot}` : '- git_root: (none)',
    status.gitDir ? `- git_dir: ${status.gitDir}` : '',
    `- target_is_git_root: ${status.isOwnGitRoot ? 'yes' : 'no'}`,
    `- usable_for_build_submit: ${status.isUsableMakerGitRepo ? 'yes' : 'no'}`,
    status.message ? `- warning: ${status.message}` : '',
    status.issue === 'inside_parent_git_repo'
      ? '- recommendation: 当前目录位于外层 Git 仓库下，但不是独立 Maker Git 仓库；建议新开独立目录重新 clone，或重新执行 clone 让当前目录创建自己的 .git。'
      : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export function isLikelyAiDialogueDirectory(targetDir: string): boolean {
  const normalized = targetDir.replace(/\\/g, '/').toLowerCase();
  if (normalized.includes('/xdt-maker/dialogues/')) {
    return true;
  }

  return /(^|\/)dialogues\/\d{4}-\d{2}-\d{2}\/[0-9a-f]{8}-[0-9a-f-]{13,}$/i.test(normalized);
}

export function formatAiDialogueDirectoryHint(targetDir: string): string {
  return [
    'AI client workspace selection',
    '',
    `- current_target_dir: ${targetDir}`,
    '- detected_issue: current directory looks like an AI dialogue/session directory, not a Maker project directory.',
    '- do_not_clone_here: yes',
    '- next_step: inspect the AI client attached/extra workspace directories and choose the Maker project directory.',
    '- if_single_attached_workspace: read maker://status or call maker_status_lite with the attached project directory.',
    '- if_multiple_attached_workspaces: show the directories to the user and ask which one is the Maker project.',
    '- do_not_show_app_selection_here: yes',
  ].join('\n');
}

type MakerProjectContextSource = 'explicit_target_dir' | 'client_roots' | 'mcp_cwd_fallback';

export type MakerClientRootsProvider = () => Promise<Root[] | undefined>;

type MakerClientRootsResolution =
  | {
      status: 'not_requested' | 'unsupported' | 'unavailable' | 'no_roots';
      roots: string[];
      message?: string;
    }
  | {
      status: 'selected';
      roots: string[];
      selectedRoot: string;
      selectedProjectRoot?: string;
      reason: 'single_root' | 'single_maker_project';
    }
  | {
      status: 'ambiguous';
      roots: string[];
      makerProjectRoots: string[];
      message: string;
    };

export type MakerProjectContext = {
  targetDir: string;
  source: MakerProjectContextSource;
  roots: MakerClientRootsResolution;
};

export function inspectMakerProxyProjectContext(
  context: MakerProjectContext,
  toolName: string
): { ok: true; targetDir: string } | { ok: false; message: string } {
  const evaluatedTargetDir = path.resolve(context.targetDir);
  const identify = identifyMakerProject({ cwd: evaluatedTargetDir });
  if (identify.projectRoot) {
    return { ok: true, targetDir: identify.projectRoot };
  }

  return {
    ok: false,
    message: [
      'No bound Maker project was found for this proxy tool call.',
      `- tool: ${toolName}`,
      `- evaluated_target_dir: ${evaluatedTargetDir}`,
      `- project_context_source: ${context.source}`,
      `- required_config: ${path.join(evaluatedTargetDir, '.maker-mcp', 'config.json')}`,
      '- next_action: Open the Maker project as the active workspace, or pass target_dir explicitly. Do not write a project cwd into user-level MCP config.',
    ].join('\n'),
  };
}

function createServerClientRootsProvider(server: Server): MakerClientRootsProvider {
  return async () => {
    const capabilities = server.getClientCapabilities();
    if (!capabilities?.roots) {
      return undefined;
    }
    const result = await server.listRoots(undefined, { timeout: 2000 });
    return result.roots;
  };
}

export async function resolveMakerProjectContext(
  options: {
    targetDir?: string;
    listClientRoots?: MakerClientRootsProvider;
    allowFallbackOnAmbiguousRoots?: boolean;
  } = {}
): Promise<MakerProjectContext> {
  if (options.targetDir) {
    return {
      targetDir: path.resolve(options.targetDir),
      source: 'explicit_target_dir',
      roots: { status: 'not_requested', roots: [] },
    };
  }

  const roots = await resolveMakerClientRoots(options.listClientRoots);
  if (roots.status === 'selected') {
    return {
      targetDir: roots.selectedProjectRoot || roots.selectedRoot,
      source: 'client_roots',
      roots,
    };
  }
  if (roots.status === 'ambiguous' && !options.allowFallbackOnAmbiguousRoots) {
    throw new MakerProjectContextAmbiguousError(
      [
        'Multiple Maker project roots are attached to this MCP session.',
        `maker_project_roots: ${roots.makerProjectRoots.join(', ') || '(none)'}`,
        'Open a single Maker workspace, or pass target_dir explicitly for this call.',
      ].join('\n')
    );
  }

  return {
    targetDir: process.cwd(),
    source: 'mcp_cwd_fallback',
    roots,
  };
}

class MakerProjectContextAmbiguousError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MakerProjectContextAmbiguousError';
  }
}

export async function resolveMakerClientRoots(
  listClientRoots?: MakerClientRootsProvider
): Promise<MakerClientRootsResolution> {
  if (!listClientRoots) {
    return { status: 'not_requested', roots: [] };
  }

  let roots: Root[] | undefined;
  try {
    roots = await listClientRoots();
  } catch (error) {
    return {
      status: 'unavailable',
      roots: [],
      message: error instanceof Error ? error.message : String(error),
    };
  }
  if (!roots) {
    return { status: 'unsupported', roots: [] };
  }

  const rootPaths = uniquePaths(
    roots.map(rootToLocalPath).filter((item): item is string => Boolean(item))
  );
  if (rootPaths.length === 0) {
    return { status: 'no_roots', roots: [] };
  }
  if (rootPaths.length === 1) {
    const identify = identifyMakerProject({ cwd: rootPaths[0] });
    return {
      status: 'selected',
      roots: rootPaths,
      selectedRoot: rootPaths[0],
      selectedProjectRoot: identify.projectRoot,
      reason: 'single_root',
    };
  }

  const makerProjectRoots = uniquePaths(
    rootPaths
      .map((rootPath) => identifyMakerProject({ cwd: rootPath }).projectRoot)
      .filter((item): item is string => Boolean(item))
  );
  if (makerProjectRoots.length === 1) {
    return {
      status: 'selected',
      roots: rootPaths,
      selectedRoot: makerProjectRoots[0],
      selectedProjectRoot: makerProjectRoots[0],
      reason: 'single_maker_project',
    };
  }

  return {
    status: 'ambiguous',
    roots: rootPaths,
    makerProjectRoots,
    message:
      makerProjectRoots.length > 1
        ? 'Multiple attached roots are bound Maker projects.'
        : 'Multiple attached roots are present and none is a bound Maker project.',
  };
}

function rootToLocalPath(root: Root): string | undefined {
  try {
    const url = new URL(root.uri);
    if (url.protocol !== 'file:') {
      return undefined;
    }
    return path.resolve(fileURLToPath(url));
  } catch {
    return undefined;
  }
}

function uniquePaths(values: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const normalized = normalizePathForCompare(value);
    if (seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    result.push(path.resolve(value));
  }
  return result;
}

function normalizePathForCompare(value: string): string {
  const resolved = path.resolve(value);
  try {
    return fs.realpathSync.native(resolved);
  } catch {
    return resolved;
  }
}

function formatMakerClientRootsStatus(roots: MakerClientRootsResolution): string {
  if (roots.status === 'not_requested') {
    return '';
  }
  const lines = [
    'MCP client roots',
    '',
    `- status: ${roots.status}`,
    `- roots: ${roots.roots.join(', ') || '(none)'}`,
  ];
  if (roots.status === 'selected') {
    lines.push(`- selected_root: ${roots.selectedRoot}`);
    lines.push(`- selected_project_root: ${roots.selectedProjectRoot || '(none)'}`);
    lines.push(`- reason: ${roots.reason}`);
    lines.push('- next_action: Continue using the client workspace root as the Maker target.');
  } else if (roots.status === 'ambiguous') {
    lines.push(`- maker_project_roots: ${roots.makerProjectRoots.join(', ') || '(none)'}`);
    lines.push(`- issue: ${roots.message}`);
    lines.push(
      '- next_action: Open a single Maker workspace, or pass target_dir explicitly for this call.'
    );
  } else if (roots.status === 'unsupported') {
    lines.push(
      '- next_action: This client did not advertise MCP Roots. Maker MCP is using process cwd only as the final fallback; pass target_dir explicitly when that is not the intended Maker project. Do not rewrite user-level MCP config.'
    );
  } else if (roots.status === 'unavailable') {
    lines.push(`- failure_message: ${roots.message || '(unknown)'}`);
    lines.push(
      '- next_action: Could not read MCP Roots. Maker MCP is using process cwd only as the final fallback; pass target_dir explicitly when that is not the intended Maker project. Do not rewrite user-level MCP config.'
    );
  } else {
    lines.push(
      '- next_action: No MCP Roots are attached. Maker MCP is using process cwd only as the final fallback; pass target_dir explicitly when that is not the intended Maker project. Do not rewrite user-level MCP config.'
    );
  }
  return lines.join('\n');
}

export function splitRemoteProxyToolPrivateArgs(
  args: Record<string, unknown>,
  toolName?: string
): {
  targetDir?: string;
  remoteArgs: Record<string, unknown>;
} {
  const remoteArgs = { ...args };
  const targetDir = remoteArgs.target_dir;
  delete remoteArgs.target_dir;
  if (toolName === 'generate_test_qrcode') {
    delete remoteArgs.confirmed_screen_orientation;
  }

  if (targetDir === undefined) {
    return { remoteArgs };
  }
  if (typeof targetDir !== 'string') {
    throw new Error('target_dir must be a string when provided.');
  }
  return { targetDir, remoteArgs };
}

export async function formatAiDevKitStatus(
  projectRoot: string,
  options: { environment?: MakerEnvironment; skipVersionCheck?: boolean } = {}
): Promise<string> {
  const devKitStatus = inspectAiDevKit(projectRoot);
  const updateStatus = options.skipVersionCheck
    ? undefined
    : await checkAiDevKitUpdate(projectRoot, { environment: options.environment });
  if (devKitStatus.ready) {
    return formatAiDevKitStatusLines('ready', devKitStatus, updateStatus).join('\n');
  }

  return [
    ...formatAiDevKitStatusLines('missing', devKitStatus, updateStatus),
    '- next_step: 请运行 taptap-maker dev-kit update，或重新执行 taptap-maker init。',
  ].join('\n');
}

function formatAiDevKitStatusLines(
  status: 'ready' | 'missing',
  devKitStatus: AiDevKitStatus,
  updateStatus?: AiDevKitUpdateStatus
): string[] {
  const skillStatus = inspectAiDevKitSkillInstallStatus(devKitStatus.targetDir);
  const versionLines = updateStatus
    ? [
        `- installed_version: ${updateStatus.installed?.version || '(unknown)'}`,
        `- latest_version: ${updateStatus.latest?.version || '(unknown)'}`,
        `- update_available: ${updateStatus.updateAvailable ? 'yes' : 'no'}`,
        updateStatus.versionCheckError ? `- version_check: ${updateStatus.versionCheckError}` : '',
        updateStatus.updateAvailable ? '- next_step: 请运行 taptap-maker dev-kit update。' : '',
      ].filter(Boolean)
    : ['- version_check: skipped'];
  return [
    'AI dev kit',
    '',
    `- status: ${status}`,
    `- required_entries: ${devKitStatus.requiredEntries.join(', ')}`,
    `- present_entries: ${devKitStatus.presentEntries.join(', ') || '(none)'}`,
    `- missing_entries: ${devKitStatus.missingEntries.join(', ') || '(none)'}`,
    ...versionLines,
    `- skill_install_status: ${skillStatus.status}`,
    `- skill_install_summary: ${skillStatus.summary}`,
  ];
}

async function formatAutoProjectListFromPat(): Promise<string> {
  try {
    const projects = await listMakerProjects();
    return [
      '本地已有 Maker PAT，当前目录尚未绑定 Maker 项目。',
      '绑定项目时必须先提醒用户：0，创建新项目 / 0. Create a new Maker project。',
      '普通初始化、clone、拉取远端项目的标准流程：先展示 app 列表，让用户选择已有 app；用户明确选择 0/new 或明确要求创建时再创建新项目。',
      '即使发现和当前目录同名的 Maker app，也不能只推荐同名 app；必须同时展示创建新项目选项。',
      '当前目录未绑定时，先展示下面的 Maker Apps 预览和总数；选择、解释和 clone 顺序请参考 taptap-maker-local workflow guide document。',
      '用户选择 0/new 或已有 app 后，next_step: 执行 `taptap-maker init`。',
      '',
      formatStatusProjectList(projects),
    ].join('\n');
  } catch (error) {
    return [
      '本地已有 Maker PAT，但自动列出 Maker Apps 失败。',
      `原因：${error instanceof Error ? error.message : String(error)}`,
      '如果本地鉴权已失效，请运行 `taptap-maker login` 重新完成 Maker 登录授权。',
    ].join('\n');
  }
}

const MAKER_STATUS_PROJECT_TEXT_LIMIT = 40;

type StatusProject = {
  id: string;
  name?: string;
  user_id?: string;
  createdAt?: string;
  lastAccessedAt?: string | null;
  lastConversationAt?: string;
  gameType?: string;
  stage?: string;
};

function getStatusProjectActivityTime(project: StatusProject): number {
  const value = project.lastConversationAt || project.lastAccessedAt || project.createdAt;
  if (!value) {
    return 0;
  }
  const time = Date.parse(value);
  return Number.isNaN(time) ? 0 : time;
}

function sortStatusProjectsByRecentActivity(projects: StatusProject[]): StatusProject[] {
  return projects
    .map((project, index) => ({ project, index }))
    .sort((left, right) => {
      const timeDiff =
        getStatusProjectActivityTime(right.project) - getStatusProjectActivityTime(left.project);
      return timeDiff || left.index - right.index;
    })
    .map(({ project }) => project);
}

export function formatStatusProjectList(projects: StatusProject[]): string {
  if (projects.length === 0) {
    return [
      'No Maker apps found.',
      '',
      '0，创建新项目 / 0. Create a new Maker project',
      '当前账号没有可展示的 Maker app。用户要开始新项目时，直接引导其执行 `taptap-maker init`，并在交互中选择 `0`/`new` 创建项目。',
    ].join('\n');
  }
  const visibleProjects = sortStatusProjectsByRecentActivity(projects).slice(
    0,
    MAKER_STATUS_PROJECT_TEXT_LIMIT
  );
  const hiddenCount = projects.length - visibleProjects.length;

  return [
    `Maker apps (${projects.length})`,
    '',
    hiddenCount > 0
      ? `为了保持友好的可读性，默认最多展示 ${visibleProjects.length} 个 app；如需完整列表，可以选择显示全部。`
      : '已显示全部 app；请询问用户选择。',
    hiddenCount > 0 ? '如需完整列表，请运行 taptap-maker apps --json 查看全部 app。' : undefined,
    '0，创建新项目 / 0. Create a new Maker project',
    'AI 必须把上面这一行作为可选项展示给用户；即使压缩 app 列表，也不要删除创建项目入口。',
    'AI 标准流程：先让用户从 app 列表选择已有 app；当用户选择 0/new 或明确要求创建新项目时，再进入创建流程。',
    'AI 展示建议：如果聊天或客户端宽度足够，可把 app 预览整理成两列紧凑布局；每个 app 保留序号、app_id、名称，以及可用的最近活跃时间或 user_id。窄屏保持单列。选择 app 前先获取用户确认。',
    '',
    ...visibleProjects.map(
      (project, index) =>
        `${index + 1}. ${project.id}${project.name ? `  ${project.name}` : ''}${
          project.user_id ? `  user_id=${project.user_id}` : ''
        }${project.gameType ? `  gameType=${project.gameType}` : ''}${
          project.stage ? `  stage=${project.stage}` : ''
        }${project.createdAt ? `  createdAt=${project.createdAt}` : ''}${
          project.lastConversationAt ? `  lastConversationAt=${project.lastConversationAt}` : ''
        }`
    ),
    '',
    '当前目录未绑定且用户要初始化或 clone 时，让用户选择 app 并继续 taptap-maker init。',
    '用户回复序号或 app_id 后，next_step: 执行 `taptap-maker init`，或让已经启动的 `taptap-maker init` 交互继续读取该选择。',
    '如果当前目录已绑定 Maker 项目，这个列表仅作账号项目参考；请继续当前项目。用户明确要求切换或重新 clone 时，再进入项目选择流程。',
  ]
    .filter((line) => line !== undefined)
    .join('\n');
}

export function formatClonePartialStateLines(targetDir: string): string[] {
  const resolvedTargetDir = path.resolve(targetDir);
  const identify = identifyMakerProject({ cwd: resolvedTargetDir });
  const gitStatus = inspectMakerDirectoryGitStatus(resolvedTargetDir);
  const devKitStatus = inspectAiDevKit(resolvedTargetDir);
  const stagedDevKitGitignorePath = path.join(resolvedTargetDir, DEV_KIT_GITIGNORE_STAGING_FILE);
  const projectBound = Boolean(identify.projectId);
  const gitInitialized = Boolean(
    gitStatus.isOwnGitRoot || fs.existsSync(path.join(resolvedTargetDir, '.git'))
  );
  const safeToRetry = !projectBound;

  return [
    'partial_state:',
    `- target_dir: ${resolvedTargetDir}`,
    `- git_initialized: ${gitInitialized ? 'yes' : 'no'}`,
    gitStatus.gitRoot ? `- git_root: ${gitStatus.gitRoot}` : '- git_root: (none)',
    `- target_is_git_root: ${gitStatus.isOwnGitRoot ? 'yes' : 'no'}`,
    `- project_bound: ${projectBound ? 'yes' : 'no'}`,
    identify.projectId ? `- project_id: ${identify.projectId}` : '',
    identify.configPath ? `- config: ${identify.configPath}` : '',
    `- ai_dev_kit_present: ${devKitStatus.ready ? 'yes' : 'no'}`,
    `- ai_dev_kit_missing_entries: ${devKitStatus.missingEntries.join(', ') || '(none)'}`,
    `- staged_dev_kit_gitignore: ${fs.existsSync(stagedDevKitGitignorePath) ? 'yes' : 'no'}`,
    `- safe_to_retry: ${safeToRetry ? 'yes' : 'no'}`,
    safeToRetry
      ? '- next_step: 可以直接重试 taptap-maker init；如果连续失败，建议换一个全新的独立目录重新 clone。'
      : '- next_step: 当前目录已经有 Maker 绑定信息；先运行 taptap-maker doctor 或读取 maker://status 确认状态。',
  ].filter(Boolean);
}

export function createRemoteProxyContext(options: {
  targetDir: string;
  serverUrl?: string;
  env?: 'rnd' | 'production';
  exposedTools?: string[];
}): {
  projectRoot: string;
  serverUrl: string;
  env: string;
  projectId: string;
  projectPath: string;
  userId: string;
  proxyConfigJson: string;
  command: string;
  args: string[];
  envVars?: Record<string, string>;
} {
  const identify = identifyMakerProject({ cwd: options.targetDir });
  if (!identify.projectRoot || !identify.projectId) {
    throw new MakerBuildContextError(
      `${options.targetDir} is not bound to a Maker project. Run taptap-maker init first.`
    );
  }

  const projectConfig = loadProjectConfig(identify.projectRoot);
  const projectId = projectConfig?.project_id || identify.projectId;
  const env = getMakerEnvironment(options.env, identify.projectRoot);
  const tapAuth = loadTapAuth();
  if (!tapAuth) {
    throw new MakerBuildContextError('Tap auth not found. Run `taptap-maker login` first.');
  }

  let userId = projectConfig?.user_id;
  if (!userId) {
    const jwt = loadJwt();
    userId = jwt ? getUserIdFromMakerJwt(jwt) : undefined;
  }
  if (!userId) {
    throw new MakerBuildContextError(
      'Cannot resolve user_id. Re-run taptap-maker init with PAT so the project config can cache user_id.'
    );
  }

  const serverUrl =
    options.serverUrl ||
    requireMakerEndpoint('remoteMcpServerUrl', getMakerEndpoints(env).remoteMcpServerUrl, env);
  const projectPath = `${projectId}/workspace`;
  const proxyCfg = {
    server: { url: serverUrl, env },
    tenant: {
      project_path: projectPath,
      user_id: userId,
      project_id: projectId,
    },
    auth: {
      kid: tapAuth.kid,
      mac_key: tapAuth.mac_key,
      token_type: tapAuth.token_type || 'mac',
      mac_algorithm: tapAuth.mac_algorithm || 'hmac-sha-1',
    },
    options: {
      verbose: true,
      tool_call_timeout: MAKER_TOOL_CALL_TIMEOUT_MS,
      reset_timeout_on_progress: true,
      force_inject_progress_token: true,
      disable_standalone_sse: true,
      exposed_tools: options.exposedTools,
      replayable_tools: ['build'],
    },
  };

  const proxyConfigJson = JSON.stringify(proxyCfg);
  const proxyServer = resolveEmbeddedProxyCommand();

  return {
    projectRoot: identify.projectRoot,
    serverUrl,
    env,
    projectId,
    projectPath,
    userId,
    proxyConfigJson,
    command: proxyServer.command,
    args: proxyServer.args,
    envVars: {
      PROXY_CONFIG: proxyConfigJson,
    },
  };
}

export function resolveEmbeddedProxyCommand(options?: { makerEntry?: string }): {
  command: string;
  args: string[];
} {
  const currentEntry = process.argv[1];
  const makerEntry =
    options?.makerEntry ||
    (isUsableEmbeddedMakerEntry(currentEntry) ? currentEntry : undefined) ||
    resolveBundledMakerEntry();
  if (!makerEntry) {
    throw new Error('Cannot resolve current taptap-maker entry for embedded MCP proxy.');
  }

  return {
    command: process.execPath,
    args: [path.resolve(makerEntry), '__maker-proxy'],
  };
}

export interface RunnableMakerCliOptions {
  makerEntry?: string;
  execPath?: string;
  argv1?: string;
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  existsSync?: (target: string) => boolean;
}

/**
 * Resolve the exact argv prefix bound to the active Maker distribution/version
 * (including TSX source mode) so AI agents never fall back to a stale PATH binary.
 */
export function resolveRunnableMakerCliArgv(options?: RunnableMakerCliOptions): string[] {
  const env = options?.env ?? process.env;
  const checkExists = options?.existsSync ?? fs.existsSync;
  const currentEntry = options?.argv1 ?? process.argv[1];
  const execPath = options?.execPath || process.execPath || 'node';
  const dshBin = (env.DSH_TAPTAP_MAKER_BIN || '').trim();
  const explicitOrCurrent = options?.makerEntry ?? currentEntry;

  if (
    explicitOrCurrent &&
    isTsxMakerSourceEntry(explicitOrCurrent) &&
    checkExists(explicitOrCurrent)
  ) {
    const resolvedSource = path.resolve(explicitOrCurrent);
    const repoRoot = path.resolve(path.dirname(resolvedSource), '../..');
    // Always invoke tsx via node + dist/cli.mjs so Windows spawn(shell=false) never relies on .cmd.
    const tsxCliMjs = path.join(repoRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs');
    if (checkExists(tsxCliMjs)) {
      return [execPath, tsxCliMjs, resolvedSource];
    }
  }

  const candidate =
    options?.makerEntry ||
    (dshBin && checkExists(dshBin) ? dshBin : undefined) ||
    (isUsableEmbeddedMakerEntry(currentEntry) ? currentEntry : undefined) ||
    resolveBundledMakerEntry();
  if (!candidate) {
    return ['taptap-maker'];
  }
  const resolvedEntry = path.resolve(candidate);
  return [execPath, resolvedEntry];
}

/**
 * Resolve a shell-quoted CLI command prefix for the host's default shell
 * (PowerShell `& '...'` on win32, POSIX single-quoting elsewhere).
 */
export function resolveRunnableMakerCliEntry(options?: RunnableMakerCliOptions): string {
  const platform = options?.platform ?? process.platform;
  return formatMakerCliCommand(resolveRunnableMakerCliArgv(options), platform);
}

export function formatMakerCliCommand(
  argv: string[],
  platform: NodeJS.Platform = process.platform
): string {
  if (argv.length === 0) {
    return 'taptap-maker';
  }
  if (platform === 'win32') {
    const [head, ...rest] = argv;
    const quotedHead = quoteCliArg(head, 'win32');
    const prefix = quotedHead.startsWith("'") ? `& ${quotedHead}` : quotedHead;
    return [prefix, ...rest.map((arg) => quoteCliArg(arg, 'win32'))].join(' ');
  }
  return argv.map((arg) => quoteCliArg(arg, platform)).join(' ');
}

export function quoteCliArg(value: string, platform: NodeJS.Platform = process.platform): string {
  const clean = value.replace(/[\r\n\0]+/gu, '');
  if (platform === 'win32') {
    if (/^[A-Za-z0-9_.:\\/-]+$/u.test(clean)) {
      return clean;
    }
    // PowerShell single-quoted strings are completely literal (no $, `, or % expansion).
    return `'${clean.replace(/'/gu, "''")}'`;
  }
  if (/^[A-Za-z0-9_./:@%+=,-]+$/u.test(clean)) {
    return clean;
  }
  return `'${clean.replace(/'/gu, "'\\''")}'`;
}

function isTsxMakerSourceEntry(entry: string): boolean {
  const normalized = entry.replace(/\\/gu, '/');
  return /(?:^|\/)src\/maker\/index\.ts$/u.test(normalized);
}

function resolveBundledMakerEntry(): string | undefined {
  const bundledEntry = path.resolve(__dirname, '../../../bin/taptap-maker');
  return fs.existsSync(bundledEntry) ? bundledEntry : undefined;
}

function isUsableEmbeddedMakerEntry(entry: string | undefined): entry is string {
  if (!entry) {
    return false;
  }
  const normalized = entry.replace(/\\/g, '/');
  return /(?:^|\/)(?:taptap-maker(?:\.cmd)?|maker\.(?:c|m)?js)$/.test(normalized);
}

interface ToolProgressSummary {
  elapsedMs: number;
  elapsed: string;
  progressEvents: number;
  lastProgress?: MakerProjectProgress;
}

interface ToolProgressReporter {
  report: MakerProjectProgressHandler;
  finish: () => ToolProgressSummary;
}

function createToolProgressReporter(
  progressToken: ProgressToken | undefined,
  extra: RequestHandlerExtra<ServerRequest, ServerNotification>,
  operationName: string
): ToolProgressReporter {
  const startedAt = Date.now();
  let events = 0;
  let lastProgress: MakerProjectProgress | undefined;
  let lastSentProgress = 0;
  let finished = false;

  const sendProgress = (progress: MakerProjectProgress): void => {
    if (finished || progressToken === undefined) {
      return;
    }

    const elapsed = formatDuration(Date.now() - startedAt);
    const numericProgress =
      progress.progress !== undefined
        ? Math.max(lastSentProgress, progress.progress)
        : Math.max(lastSentProgress, Math.floor((Date.now() - startedAt) / 1000));
    lastSentProgress = numericProgress;
    const message = `${operationName}: ${progress.message} (elapsed ${elapsed})`;

    void extra
      .sendNotification({
        method: 'notifications/progress',
        params: {
          progressToken,
          progress: numericProgress,
          ...(progress.total !== undefined ? { total: progress.total } : {}),
          message,
        },
      } as ServerNotification)
      .catch(() => {
        // Progress notification failures should not fail Maker operations.
      });
  };

  const heartbeat = setInterval(() => {
    const elapsed = formatDuration(Date.now() - startedAt);
    sendProgress({
      progress: lastProgress?.progress,
      total: lastProgress?.total,
      phase: lastProgress?.phase,
      message: `still running; elapsed ${elapsed}; last status: ${
        lastProgress?.message || 'waiting for progress'
      }`,
    });
  }, LONG_OPERATION_HEARTBEAT_MS);
  heartbeat.unref?.();

  return {
    report(progress) {
      events += 1;
      lastProgress = progress;
      sendProgress(progress);
    },
    finish() {
      if (!finished) {
        finished = true;
        clearInterval(heartbeat);
      }
      const elapsedMs = Date.now() - startedAt;
      return {
        elapsedMs,
        elapsed: formatDuration(elapsedMs),
        progressEvents: events,
        lastProgress,
      };
    },
  };
}

function formatProgressSummary(summary: ToolProgressSummary): string[] {
  return [
    `- elapsed_ms: ${summary.elapsedMs}`,
    `- elapsed: ${summary.elapsed}`,
    `- progress_events: ${summary.progressEvents}`,
    summary.lastProgress
      ? `- last_progress: ${formatProgressMessage(summary.lastProgress)}`
      : '- last_progress: (none)',
  ];
}

function formatProgressMessage(progress: MakerProjectProgress): string {
  const percent =
    progress.progress !== undefined
      ? `${progress.progress}${progress.total === 100 ? '%' : ''}`
      : undefined;
  return [progress.phase ? `[${progress.phase}]` : '', percent, progress.message]
    .filter(Boolean)
    .join(' ');
}

function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes === 0) {
    return `${seconds}s`;
  }
  return `${minutes}m ${seconds}s`;
}

type SubmitLocalChangesForBuild = (
  options: PushMakerProjectOptions
) => Promise<PushMakerProjectResult>;

type RemoteBuildResult = Extract<BuildCurrentDirectoryResult, { mode: 'remote_build' }>;
type RemoteBuildCallResult = RemoteBuildResult;
type MakerBuildFailure = {
  name: string;
  message: string;
  stack?: string;
  [key: string]: unknown;
};
type PreviewRefreshResult = {
  ok: boolean;
  status: number;
  url: string;
  responseText?: string;
  error?: string;
};
type RefreshMakerPreview = (buildResult: RemoteBuildResult) => Promise<PreviewRefreshResult>;
type RuntimeLogWatchStartResult = {
  started: boolean;
  command: string;
  runtimeLog: string;
  stdoutLog?: string;
  stderrLog?: string;
  pidFile?: string;
  pid?: number;
  previousPid?: number;
  previousStopped?: boolean;
  previousStopError?: string;
  error?: string;
};
type RuntimeLogWatcherPidState = {
  pid: number;
  command?: string;
  startedAt?: string;
  legacy?: boolean;
};
type StopRuntimeLogWatcherOptions = {
  getProcessCommand?: (pid: number) => string | undefined;
  waitForExit?: (pid: number, timeoutMs: number) => boolean;
};
type StartRuntimeLogWatch = (buildResult: RemoteBuildResult) => Promise<RuntimeLogWatchStartResult>;
type RuntimeLogMcpClient = Pick<Client, 'connect' | 'callTool' | 'close'>;
type RemoteRuntimeLogClient = {
  call: (args: RuntimeLogQueryArgs) => Promise<RuntimeLogQueryResult>;
  close: () => Promise<void>;
};

function formatMakerAppWebUrl(projectId: string, env: string): string {
  const makerEnv = env === 'rnd' || env === 'production' ? env : undefined;
  const url = new URL(`${getMakerWebUrl(makerEnv)}/app/${encodeURIComponent(projectId)}`);
  url.searchParams.set('localDev', '1');
  return url.toString();
}

type BuildCurrentDirectoryResult =
  | {
      mode: 'remote_build';
      projectRoot: string;
      projectId: string;
      projectPath: string;
      serverUrl: string;
      env: string;
      makerUrl?: string;
      timeoutMs: number;
      buildArgs: Record<string, unknown>;
      resultText: string;
      previewRefresh?: PreviewRefreshResult;
      runtimeLogWatch?: RuntimeLogWatchStartResult;
      submitResult?: PushMakerProjectResult;
    }
  | {
      mode: 'remote_build_failed';
      projectRoot: string;
      projectId: string;
      buildResult: RemoteBuildResult;
      buildFailure: MakerBuildFailure;
    }
  | {
      mode: 'submit_failed_before_build';
      projectRoot: string;
      projectId: string;
      submitResult: PushMakerProjectResult;
    }
  | {
      mode: 'settings_invalid_before_build';
      projectRoot: string;
      projectId: string;
      settingsStatus: MakerProjectSettingsStatus;
    }
  | {
      mode: 'project_invalid_before_build';
      projectRoot: string;
      projectId: string;
      projectHealth: MakerProjectHealth;
    }
  | {
      mode: 'build_failed_after_submit';
      projectRoot: string;
      projectId: string;
      submitResult: PushMakerProjectResult;
      buildFailure: MakerBuildFailure;
    }
  | {
      mode: 'build_context_failed_before_remote';
      projectRoot: string;
      projectId: string;
      codeSubmitStatus: 'succeeded' | 'skipped_by_user';
      submitResult?: PushMakerProjectResult;
      buildFailure: MakerBuildFailure;
    };

class RemoteBuildFailedError extends Error {
  readonly buildResult: RemoteBuildResult;

  constructor(buildResult: RemoteBuildResult) {
    super(buildResult.resultText);
    this.name = 'RemoteBuildFailedError';
    this.buildResult = buildResult;
  }
}

class MakerBuildContextError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MakerBuildContextError';
  }
}

export async function buildCurrentDirectory(options: {
  targetDir: string;
  entry?: string;
  scriptsPath?: string;
  entryClient?: string;
  entryServer?: string;
  multiplayer?: Record<string, unknown>;
  serverUrl?: string;
  env?: 'rnd' | 'production';
  timeoutMs?: number;
  message?: string;
  files?: string[];
  confirmRemoteBuildWithoutSubmit?: boolean;
  projectKindVerified?: boolean;
  submitLocalChanges?: SubmitLocalChangesForBuild;
  callRemoteBuild?: (targetDir: string) => Promise<RemoteBuildCallResult>;
  remoteProxyManager?: MakerRemoteProxyManager;
  refreshPreview?: RefreshMakerPreview;
  startRuntimeLogWatch?: StartRuntimeLogWatch;
  onProgress?: MakerProjectProgressHandler;
}): Promise<BuildCurrentDirectoryResult> {
  const localChanges = await readMakerProjectLocalChanges(options.targetDir);
  if (!options.projectKindVerified) {
    await requireRegularMakerProject(localChanges.projectRoot);
  }
  if (!options.confirmRemoteBuildWithoutSubmit) {
    const config = loadProjectConfig(localChanges.projectRoot);
    const projectHealth = inspectMakerProjectHealth(localChanges.projectRoot, 'build');
    if (!projectHealth.canBuild) {
      const settingsStatus = inspectMakerProjectSettings(localChanges.projectRoot);
      const hasNonSettingsErrors = projectHealth.issues.some(
        (item) =>
          item.severity === 'error' &&
          item.code !== 'invalid_settings_json' &&
          item.code !== 'invalid_project_settings'
      );
      if (isMakerProjectSettingsBlocking(settingsStatus) && !hasNonSettingsErrors) {
        return {
          mode: 'settings_invalid_before_build',
          projectRoot: localChanges.projectRoot,
          projectId: config?.project_id || 'unknown',
          settingsStatus,
        };
      }
      return {
        mode: 'project_invalid_before_build',
        projectRoot: localChanges.projectRoot,
        projectId: config?.project_id || 'unknown',
        projectHealth,
      };
    }
    options.onProgress?.({
      progress: 0,
      total: 100,
      phase: 'sync',
      message: localChanges.hasChanges
        ? 'Syncing local Maker changes before remote build'
        : 'Waking Maker build server before remote build',
    });
    const submitResult = await (options.submitLocalChanges || pushMakerProject)({
      cwd: localChanges.projectRoot,
      message:
        options.message ||
        (!localChanges.hasChanges ? 'chore: wake maker build server' : undefined),
      files: options.files,
      allowEmpty: !localChanges.hasChanges,
      onProgress: options.onProgress,
    });
    if (submitResult.failure || (!submitResult.pushed && submitResult.status !== 'clean')) {
      return {
        mode: 'submit_failed_before_build',
        projectRoot: localChanges.projectRoot,
        projectId: config?.project_id || 'unknown',
        submitResult,
      };
    }
    let buildResult: RemoteBuildCallResult;
    try {
      buildResult = await runRemoteBuildCurrentDirectory(options, localChanges.projectRoot);
    } catch (error) {
      const buildFailure = toMakerBuildFailure(error);
      if (error instanceof MakerBuildContextError) {
        return {
          mode: 'build_context_failed_before_remote',
          projectRoot: localChanges.projectRoot,
          projectId: config?.project_id || 'unknown',
          codeSubmitStatus: 'succeeded',
          submitResult,
          buildFailure,
        };
      }
      return {
        mode: 'build_failed_after_submit',
        projectRoot: localChanges.projectRoot,
        projectId: config?.project_id || 'unknown',
        submitResult,
        buildFailure,
      };
    }
    return {
      ...buildResult,
      submitResult,
    };
  }

  try {
    const buildResult = await runRemoteBuildCurrentDirectory(options, options.targetDir);
    return buildResult;
  } catch (error) {
    if (error instanceof RemoteBuildFailedError) {
      return {
        mode: 'remote_build_failed',
        projectRoot: error.buildResult.projectRoot,
        projectId: error.buildResult.projectId,
        buildResult: error.buildResult,
        buildFailure: toMakerBuildFailure(error),
      };
    }
    const buildFailure = toMakerBuildFailure(error);
    if (error instanceof MakerBuildContextError) {
      const identify = identifyMakerProject({ cwd: options.targetDir });
      return {
        mode: 'build_context_failed_before_remote',
        projectRoot: identify.projectRoot || path.resolve(options.targetDir),
        projectId: identify.projectId || 'unknown',
        codeSubmitStatus: 'skipped_by_user',
        buildFailure,
      };
    }
    throw error;
  }
}

async function runRemoteBuildCurrentDirectory(
  options: {
    targetDir: string;
    entry?: string;
    scriptsPath?: string;
    entryClient?: string;
    entryServer?: string;
    multiplayer?: Record<string, unknown>;
    serverUrl?: string;
    env?: 'rnd' | 'production';
    timeoutMs?: number;
    remoteProxyManager?: MakerRemoteProxyManager;
    callRemoteBuild?: (targetDir: string) => Promise<RemoteBuildCallResult>;
    refreshPreview?: RefreshMakerPreview;
    startRuntimeLogWatch?: StartRuntimeLogWatch;
    onProgress?: MakerProjectProgressHandler;
  },
  targetDir: string
): Promise<RemoteBuildCallResult> {
  if (options.callRemoteBuild) {
    const injectedResult = await options.callRemoteBuild(targetDir);
    return attachBuildSuccessSideEffects(injectedResult, {
      refreshPreview: options.refreshPreview || skipPreviewRefresh,
      startRuntimeLogWatch: options.startRuntimeLogWatch,
    });
  }

  const createProxy = (): RemoteProxyContext =>
    createRemoteProxyContext({
      targetDir,
      serverUrl: options.serverUrl,
      env: options.env,
    });
  let proxy = createProxy();
  const buildArgs = createBuildArgs(proxy.projectRoot, options);
  const timeoutMs = options.timeoutMs || DEFAULT_BUILD_TIMEOUT_MS;

  const requestOptions = {
    timeout: timeoutMs,
    resetTimeoutOnProgress: true,
    onprogress: (progress: { progress: number; total?: number; message?: string }) => {
      options.onProgress?.({
        progress: progress.progress,
        total: progress.total,
        phase: 'remote_build',
        message: progress.message || 'Remote Maker build progress',
      });
    },
  };
  const callBuild = options.remoteProxyManager
    ? async () => {
        proxy = createProxy();
        return await options.remoteProxyManager!.callTool(
          proxy,
          { name: 'build', arguments: buildArgs },
          requestOptions
        );
      }
    : async () => {
        const transport = trackMakerChildTransport(
          new HiddenStdioClientTransport({
            command: proxy.command,
            args: proxy.args,
            env: mergeStringEnv(process.env, proxy.envVars),
            stderr: 'pipe',
          })
        );
        const client = new Client(
          {
            name: 'taptap-maker-build-forwarder',
            version: VERSION,
          },
          {
            capabilities: {},
          }
        );
        try {
          await client.connect(transport);
          return await client.callTool(
            {
              name: 'build',
              arguments: buildArgs,
            },
            undefined,
            {
              ...requestOptions,
            }
          );
        } finally {
          await client.close().catch(() => {});
        }
      };
  const result = await retryMakerProxyOperation(callBuild, {
    onRetry: (event) => {
      options.onProgress?.({
        progress: event.attempt,
        total: event.attempts,
        phase: 'remote_build',
        message: event.message,
      });
    },
  });

  if (isRemoteToolError(result)) {
    throw createMakerRemoteBuildError(result);
  }

  const resultText = formatRemoteToolResult(result);
  const buildCallResult = createRemoteBuildCallResult({
    projectRoot: proxy.projectRoot,
    projectId: proxy.projectId,
    projectPath: proxy.projectPath,
    serverUrl: proxy.serverUrl,
    env: proxy.env,
    timeoutMs,
    buildArgs,
    resultText,
  });

  return attachBuildSuccessSideEffects(buildCallResult, {
    refreshPreview: options.refreshPreview,
    startRuntimeLogWatch: options.startRuntimeLogWatch || startRuntimeLogWatch,
  });
}

export function createMakerRemoteBuildError(result: unknown): Error & { remote_result: unknown } {
  return Object.assign(new Error(formatRemoteToolResult(result)), {
    remote_result: sanitizeRemoteDiagnosticValue(result),
  });
}

export function createRemoteBuildCallResult(options: {
  projectRoot: string;
  projectId: string;
  projectPath: string;
  serverUrl: string;
  env: string;
  timeoutMs: number;
  buildArgs: Record<string, unknown>;
  resultText: string;
}): RemoteBuildCallResult {
  return {
    mode: 'remote_build',
    projectRoot: options.projectRoot,
    projectId: options.projectId,
    projectPath: options.projectPath,
    serverUrl: options.serverUrl,
    env: options.env,
    makerUrl: formatMakerAppWebUrl(options.projectId, options.env),
    timeoutMs: options.timeoutMs,
    buildArgs: options.buildArgs,
    resultText: options.resultText,
  };
}

async function attachBuildSuccessSideEffects(
  buildResult: RemoteBuildResult,
  options: {
    refreshPreview?: RefreshMakerPreview;
    startRuntimeLogWatch?: StartRuntimeLogWatch;
  }
): Promise<RemoteBuildResult> {
  if (isRemoteBuildFailureResult(buildResult)) {
    throw new RemoteBuildFailedError(buildResult);
  }
  const withPreview = await attachPreviewRefresh(buildResult, options.refreshPreview);
  if (!options.startRuntimeLogWatch) {
    return withPreview;
  }
  return attachRuntimeLogWatch(withPreview, options.startRuntimeLogWatch);
}

function isRemoteToolError(result: unknown): boolean {
  return Boolean(result && typeof result === 'object' && (result as { isError?: unknown }).isError);
}

function isRemoteBuildFailureResult(buildResult: RemoteBuildResult): boolean {
  return /\bBUILD FAILED\b/i.test(buildResult.resultText);
}

async function attachPreviewRefresh(
  buildResult: RemoteBuildResult,
  refreshPreview: RefreshMakerPreview = refreshMakerPreview
): Promise<RemoteBuildResult> {
  try {
    return {
      ...buildResult,
      previewRefresh: await refreshPreview(buildResult),
    };
  } catch (error) {
    return {
      ...buildResult,
      previewRefresh: {
        ok: false,
        status: 0,
        url: '',
        error: error instanceof Error ? error.message : String(error),
      },
    };
  }
}

async function skipPreviewRefresh(buildResult: RemoteBuildResult): Promise<PreviewRefreshResult> {
  return {
    ok: false,
    status: 0,
    url: '',
    error: `preview refresh skipped for injected remote build: ${buildResult.projectId}`,
  };
}

async function attachRuntimeLogWatch(
  buildResult: RemoteBuildResult,
  startWatch: StartRuntimeLogWatch
): Promise<RemoteBuildResult> {
  try {
    return {
      ...buildResult,
      runtimeLogWatch: await startWatch(buildResult),
    };
  } catch (error) {
    return {
      ...buildResult,
      runtimeLogWatch: {
        started: false,
        command: formatRuntimeLogWatchCommand(buildResult).text,
        runtimeLog: getRuntimeLogFilePath(buildResult.projectRoot),
        error: error instanceof Error ? error.message : String(error),
      },
    };
  }
}

async function startRuntimeLogWatch(
  buildResult: RemoteBuildResult
): Promise<RuntimeLogWatchStartResult> {
  const runtimeDir = path.join(buildResult.projectRoot, '.maker', 'logs', 'runtime');
  fs.mkdirSync(runtimeDir, { recursive: true });
  const stdoutLog = path.join(runtimeDir, 'watcher.out.log');
  const stderrLog = path.join(runtimeDir, 'watcher.err.log');
  const pidFile = path.join(runtimeDir, 'watcher.pid');
  const previous = stopExistingRuntimeLogWatcher(pidFile);
  const outFd = fs.openSync(stdoutLog, 'a');
  const errFd = fs.openSync(stderrLog, 'a');
  const command = formatRuntimeLogWatchCommand(buildResult);

  if (previous.previousStopError) {
    fs.closeSync(outFd);
    fs.closeSync(errFd);
    return {
      started: false,
      command: command.text,
      runtimeLog: getRuntimeLogFilePath(buildResult.projectRoot),
      stdoutLog,
      stderrLog,
      pidFile,
      ...previous,
      error: previous.previousStopError,
    };
  }

  try {
    const child = spawn(command.command, command.args, {
      cwd: buildResult.projectRoot,
      detached: true,
      env: mergeStringEnv(process.env, { TAPTAP_MCP_ENV: buildResult.env }),
      stdio: ['ignore', outFd, errFd],
      windowsHide: true,
    });
    const spawnError = await waitForSpawnError(child);
    if (spawnError) {
      return {
        started: false,
        command: command.text,
        runtimeLog: getRuntimeLogFilePath(buildResult.projectRoot),
        stdoutLog,
        stderrLog,
        pidFile,
        ...previous,
        error: spawnError.message,
      };
    }
    if (!child.pid) {
      return {
        started: false,
        command: command.text,
        runtimeLog: getRuntimeLogFilePath(buildResult.projectRoot),
        stdoutLog,
        stderrLog,
        pidFile,
        ...previous,
        error: 'runtime log watcher process did not report a pid',
      };
    }
    child.once('error', () => undefined);
    child.unref();
    writeRuntimeLogWatcherPidFile(pidFile, {
      pid: child.pid,
      command: command.text,
      startedAt: new Date().toISOString(),
    });
    return {
      started: true,
      command: command.text,
      runtimeLog: getRuntimeLogFilePath(buildResult.projectRoot),
      stdoutLog,
      stderrLog,
      pidFile,
      pid: child.pid,
      ...previous,
    };
  } finally {
    fs.closeSync(outFd);
    fs.closeSync(errFd);
  }
}

export function stopExistingRuntimeLogWatcher(
  pidFile: string,
  options: StopRuntimeLogWatcherOptions = {}
): {
  previousPid?: number;
  previousStopped?: boolean;
  previousStopError?: string;
} {
  if (!fs.existsSync(pidFile)) {
    return {};
  }

  const pidState = readRuntimeLogWatcherPidState(pidFile);
  const pid = pidState?.pid;
  if (!Number.isInteger(pid) || pid <= 0) {
    fs.rmSync(pidFile, { force: true });
    return {};
  }

  try {
    process.kill(pid, 0);
    const processCommand = (options.getProcessCommand || getProcessCommand)(pid);
    const verifiedCommand = getVerifiedRuntimeLogWatcherCommand(processCommand, pidState);
    if (!verifiedCommand) {
      fs.rmSync(pidFile, { force: true });
      return {
        previousPid: pid,
        previousStopped: false,
        previousStopError: processCommand
          ? `process ${pid} does not look like a Maker log watcher: ${processCommand}`
          : `process ${pid} could not be verified as a Maker log watcher`,
      };
    }
    process.kill(pid, 'SIGTERM');
    const stopped = (options.waitForExit || waitForProcessExit)(pid, WATCHER_STOP_TIMEOUT_MS);
    if (stopped) {
      fs.rmSync(pidFile, { force: true });
      return { previousPid: pid, previousStopped: true };
    }
    return {
      previousPid: pid,
      previousStopped: false,
      previousStopError: `process ${pid} did not exit after SIGTERM within ${WATCHER_STOP_TIMEOUT_MS}ms`,
    };
  } catch (error) {
    fs.rmSync(pidFile, { force: true });
    const code =
      error && typeof error === 'object' && 'code' in error
        ? String((error as { code?: unknown }).code)
        : '';
    if (code === 'ESRCH') {
      return { previousPid: pid, previousStopped: false };
    }
    return {
      previousPid: pid,
      previousStopped: false,
      previousStopError: error instanceof Error ? error.message : String(error),
    };
  }
}

function readRuntimeLogWatcherPidState(pidFile: string): RuntimeLogWatcherPidState | null {
  const raw = fs.readFileSync(pidFile, 'utf8').trim();
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<RuntimeLogWatcherPidState>;
    if (typeof parsed === 'number') {
      return Number.isInteger(parsed) && parsed > 0 ? { pid: parsed, legacy: true } : null;
    }
    return typeof parsed.pid === 'number' ? (parsed as RuntimeLogWatcherPidState) : null;
  } catch {
    const pid = Number(raw);
    return Number.isInteger(pid) && pid > 0 ? { pid, legacy: true } : null;
  }
}

function writeRuntimeLogWatcherPidFile(pidFile: string, state: RuntimeLogWatcherPidState): void {
  fs.writeFileSync(pidFile, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
}

function getProcessCommand(pid: number): string | undefined {
  if (process.platform === 'win32') {
    return undefined;
  }
  try {
    return execFileSync('ps', ['-p', String(pid), '-o', 'command='], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return undefined;
  }
}

function isRuntimeLogWatcherProcess(command: string | undefined): boolean {
  return Boolean(command && WATCHER_PROCESS_PATTERN.test(command));
}

function getVerifiedRuntimeLogWatcherCommand(
  processCommand: string | undefined,
  pidState: RuntimeLogWatcherPidState
): string | undefined {
  if (isRuntimeLogWatcherProcess(processCommand)) {
    return processCommand;
  }
  if (!processCommand && !pidState.legacy && isRuntimeLogWatcherProcess(pidState.command)) {
    return pidState.command;
  }
  return undefined;
}

function waitForProcessExit(pid: number, timeoutMs: number): boolean {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      process.kill(pid, 0);
    } catch {
      return true;
    }
    sleepSync(50);
  }
  try {
    process.kill(pid, 0);
    return false;
  } catch {
    return true;
  }
}

function sleepSync(ms: number): void {
  const buffer = new SharedArrayBuffer(4);
  Atomics.wait(new Int32Array(buffer), 0, 0, ms);
}

function waitForSpawnError(child: ChildProcess): Promise<Error | undefined> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (error?: Error): void => {
      if (done) {
        return;
      }
      done = true;
      child.off('error', finish);
      resolve(error);
    };
    child.once('error', finish);
    setTimeout(() => finish(), 50);
  });
}

function formatRuntimeLogWatchCommand(buildResult: RemoteBuildResult): {
  command: string;
  args: string[];
  text: string;
} {
  const args = [
    resolveMakerCliEntry(),
    'logs',
    'watch',
    '--target-dir',
    buildResult.projectRoot,
    '--reset',
    '--interval',
    '5s',
    '--env',
    buildResult.env,
    '--server-url',
    buildResult.serverUrl,
  ];
  return {
    command: process.execPath,
    args,
    text: formatLocalShellCommand([process.execPath, ...args]),
  };
}

function resolveMakerCliEntry(): string {
  return process.argv[1] || path.resolve(process.cwd(), 'dist', 'maker.js');
}

function getRuntimeLogFilePath(projectRoot: string): string {
  return path.join(projectRoot, '.maker', 'logs', 'runtime', 'runtime.log');
}

export async function refreshMakerPreview(
  buildResult: RemoteBuildResult
): Promise<PreviewRefreshResult> {
  const makerEnv =
    buildResult.env === 'rnd' || buildResult.env === 'production' ? buildResult.env : undefined;
  const apiBase = requireMakerEndpoint('apiBase', getMakerEndpoints(makerEnv).apiBase, makerEnv);
  const url = `${apiBase.replace(/\/$/, '')}/apps/${encodeURIComponent(
    buildResult.projectId
  )}/preview-refresh`;
  const pat = loadPat();
  if (!pat?.token) {
    return {
      ok: false,
      status: 0,
      url,
      error: 'Maker PAT not found. Run `taptap-maker login` first.',
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => {
    controller.abort();
  }, PREVIEW_REFRESH_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${pat.token}`,
        'Content-Type': 'application/json',
      },
      body: '{}',
      signal: controller.signal,
    });
    const responseText = await response.text();
    return {
      ok: response.ok,
      status: response.status,
      url,
      ...(responseText ? { responseText: responseText.slice(0, 2000) } : {}),
    };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      url,
      error:
        error instanceof Error && error.name === 'AbortError'
          ? `preview refresh timed out after ${PREVIEW_REFRESH_TIMEOUT_MS}ms`
          : error instanceof Error
            ? error.message
            : String(error),
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function callRemoteRuntimeLogs(
  proxy: RemoteProxyContext,
  args: RuntimeLogQueryArgs,
  timeoutMs = MAKER_TOOL_CALL_TIMEOUT_MS
): Promise<RuntimeLogQueryResult> {
  const runtimeLogClient = createRemoteRuntimeLogClient(proxy, timeoutMs);

  try {
    return await runtimeLogClient.call(args);
  } finally {
    await runtimeLogClient.close();
  }
}

export function createRemoteRuntimeLogClient(
  proxy: RemoteProxyContext,
  timeoutMs = MAKER_TOOL_CALL_TIMEOUT_MS,
  options: {
    createTransport?: () => Transport;
    createClient?: () => RuntimeLogMcpClient;
  } = {}
): RemoteRuntimeLogClient {
  let client: RuntimeLogMcpClient | undefined;

  const createTransport =
    options.createTransport ||
    (() =>
      trackMakerChildTransport(
        new HiddenStdioClientTransport({
          command: proxy.command,
          args: proxy.args,
          env: mergeStringEnv(process.env, proxy.envVars),
          stderr: 'pipe',
        })
      ));
  const createClient =
    options.createClient ||
    (() =>
      new Client(
        {
          name: 'taptap-maker-runtime-log-forwarder',
          version: VERSION,
        },
        {
          capabilities: {},
        }
      ));

  const ensureClient = async (): Promise<RuntimeLogMcpClient> => {
    if (client) {
      return client;
    }
    const nextClient = createClient();
    await nextClient.connect(createTransport());
    client = nextClient;
    return nextClient;
  };

  const close = async (): Promise<void> => {
    const activeClient = client;
    client = undefined;
    if (activeClient) {
      await activeClient.close();
    }
  };

  return {
    call: async (args): Promise<RuntimeLogQueryResult> => {
      const activeClient = await ensureClient();
      let result: unknown;
      try {
        result = await activeClient.callTool(
          {
            name: 'query_runtime_logs',
            arguments: { ...args },
          },
          undefined,
          {
            timeout: timeoutMs,
          }
        );
      } catch (error) {
        await close();
        throw error;
      }

      try {
        return normalizeRuntimeLogQueryResult(result);
      } catch (error) {
        const rawPath = writeRuntimeLogRawResponse(proxy.projectRoot, result);
        throw new Error(
          [
            error instanceof Error ? error.message : String(error),
            `Raw query_runtime_logs response saved to ${rawPath}`,
          ].join(' ')
        );
      }
    },
    close,
  };
}

export type RemoteProxyContext = ReturnType<typeof createRemoteProxyContext>;

function toMakerBuildFailure(error: unknown): MakerBuildFailure {
  return {
    name: error instanceof Error ? error.name : typeof error,
    message: error instanceof Error ? error.message : String(error),
    ...(error instanceof Error && error.stack ? { stack: error.stack } : {}),
    ...(error instanceof Error ? errorOwnDiagnosticFields(error) : {}),
  };
}

export function createBuildArgs(
  projectRoot: string,
  options: {
    entry?: string;
    scriptsPath?: string;
    entryClient?: string;
    entryServer?: string;
    multiplayer?: Record<string, unknown>;
  }
): Record<string, unknown> {
  const buildArgs: Record<string, unknown> = {};
  if (options.entry) {
    buildArgs.entry = options.entry;
  }
  if (options.scriptsPath) {
    buildArgs.scriptsPath = options.scriptsPath;
  }
  if (
    !options.entry &&
    !options.scriptsPath &&
    !options.entryClient &&
    !options.entryServer &&
    !options.multiplayer &&
    fs.existsSync(path.join(projectRoot, 'scripts', 'main.lua'))
  ) {
    buildArgs.entry = 'main.lua';
    buildArgs.scriptsPath = 'scripts';
  }
  if (options.entryClient) {
    buildArgs.entry_client = options.entryClient;
  }
  if (options.entryServer) {
    buildArgs.entry_server = options.entryServer;
  }
  if (options.multiplayer) {
    buildArgs.multiplayer = options.multiplayer;
  }

  return buildArgs;
}

function mergeStringEnv(
  ...sources: Array<NodeJS.ProcessEnv | Record<string, string> | undefined>
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const source of sources) {
    if (!source) {
      continue;
    }
    for (const [key, value] of Object.entries(source)) {
      if (typeof value === 'string') {
        result[key] = value;
      }
    }
  }
  return result;
}

function formatRemoteToolResult(result: unknown): string {
  if (!result || typeof result !== 'object') {
    return String(sanitizeRemoteDiagnosticValue(result));
  }

  const sanitizedResult = sanitizeRemoteDiagnosticValue(result) as {
    content?: Array<{ type?: string; text?: string }>;
  };

  const content = sanitizedResult.content;
  if (!Array.isArray(content)) {
    return JSON.stringify(sanitizedResult, null, 2);
  }

  return content
    .map((item) => {
      if (item.type === 'text' && typeof item.text === 'string') {
        return item.text;
      }
      return JSON.stringify(item);
    })
    .join('\n');
}

export function formatBuildResult(
  result: BuildCurrentDirectoryResult,
  progressSummary: ToolProgressSummary
): string {
  if (result.mode === 'remote_build_failed') {
    return [
      '✗ Remote Maker build failed',
      '',
      `- project_root: ${result.projectRoot}`,
      `- project_id: ${result.projectId}`,
      ...formatBuildFailureStageLines('remote_build', 'skipped_by_user', 'failed'),
      `- maker_url: ${
        result.buildResult.makerUrl ||
        formatMakerAppWebUrl(result.buildResult.projectId, result.buildResult.env)
      }`,
      `- project_path: ${result.buildResult.projectPath}`,
      `- timeout_ms: ${result.buildResult.timeoutMs}`,
      `- build_args: ${JSON.stringify(result.buildResult.buildArgs)}`,
      ...formatProgressSummary(progressSummary),
      '',
      ...formatMakerBuildFailureLines(result.buildFailure),
      '',
      ...formatRemoteBuildDiagnosisLines(result.buildFailure, result.projectRoot),
      '',
      ...formatBuildLocalExecutionCheckLines({ context: 'remote_build' }),
      '',
      'remote_result:',
      indent(String(sanitizeRemoteDiagnosticValue(result.buildResult.resultText))),
    ]
      .filter(Boolean)
      .join('\n');
  }

  if (result.mode === 'submit_failed_before_build') {
    return [
      result.submitResult.failure
        ? '✗ Maker project submit blocked before commit/push; remote build was not started'
        : result.submitResult.pushed
          ? '✓ Maker project submitted; remote build was not started'
          : result.submitResult.status === 'clean'
            ? 'Maker project has no changes to submit; remote build was not started'
            : '✗ Maker project submit failed; remote build was not started',
      '',
      `- project_root: ${result.projectRoot}`,
      `- project_id: ${result.projectId}`,
      ...formatBuildFailureStageLines('code_submit', 'failed', 'not_started'),
      `- branch: ${result.submitResult.branch}`,
      `- status: ${result.submitResult.status}`,
      `- committed: ${result.submitResult.committed ? 'yes' : 'no'}`,
      result.submitResult.commitHash ? `- commit_hash: ${result.submitResult.commitHash}` : '',
      result.submitResult.message ? `- commit_message: ${result.submitResult.message}` : '',
      result.submitResult.ahead ? `- git_state: ${result.submitResult.ahead}` : '',
      result.submitResult.transientRetries
        ? `- transient_git_retries: ${result.submitResult.transientRetries}`
        : '',
      ...formatCloudRepairLines(result.submitResult),
      ...formatCloudWorkspaceNoticeLines(result.submitResult),
      ...formatProgressSummary(progressSummary),
      '',
      'note: Maker build was not started because submit did not produce a pushed state.',
      ...(result.submitResult.failure
        ? [
            '',
            ...formatPushRecoveryLines(result.submitResult),
            '',
            ...formatMakerFailureLines(result.submitResult.failure),
            '',
            ...formatBuildLocalExecutionCheckLines({ failure: result.submitResult.failure }),
          ]
        : ['', ...formatBuildLocalExecutionCheckLines()]),
    ]
      .filter(Boolean)
      .join('\n');
  }

  if (result.mode === 'settings_invalid_before_build') {
    return [
      '✗ Maker project settings are invalid; submit and remote build were not started',
      '',
      `- project_root: ${result.projectRoot}`,
      `- project_id: ${result.projectId}`,
      ...formatBuildFailureStageLines('project_validation', 'not_started', 'not_started'),
      ...formatProgressSummary(progressSummary),
      '',
      formatMakerProjectSettingsStatus(result.settingsStatus),
    ]
      .filter(Boolean)
      .join('\n');
  }

  if (result.mode === 'project_invalid_before_build') {
    return [
      '✗ Maker project structure is invalid; submit and remote build were not started',
      '',
      `- project_root: ${result.projectRoot}`,
      `- project_id: ${result.projectId}`,
      ...formatBuildFailureStageLines('project_validation', 'not_started', 'not_started'),
      ...formatProgressSummary(progressSummary),
      '',
      formatMakerProjectHealthStatus(result.projectHealth),
    ]
      .filter(Boolean)
      .join('\n');
  }

  if (result.mode === 'build_context_failed_before_remote') {
    return [
      result.codeSubmitStatus === 'succeeded'
        ? '✗ Maker project submitted, but local build context preparation failed; remote build was not started'
        : '✗ Local build context preparation failed; remote build was not started',
      '',
      `- project_root: ${result.projectRoot}`,
      `- project_id: ${result.projectId}`,
      ...formatBuildFailureStageLines(
        'local_build_context',
        result.codeSubmitStatus,
        'not_started'
      ),
      result.submitResult ? `- branch: ${result.submitResult.branch}` : '',
      result.submitResult ? `- status: ${result.submitResult.status}` : '',
      result.submitResult ? `- committed: ${result.submitResult.committed ? 'yes' : 'no'}` : '',
      result.submitResult?.commitHash ? `- commit_hash: ${result.submitResult.commitHash}` : '',
      ...formatCloudWorkspaceNoticeLines(result.submitResult),
      ...formatProgressSummary(progressSummary),
      '',
      ...formatMakerBuildFailureLines(result.buildFailure),
      '',
      ...formatLocalBuildContextDiagnosisLines(result.buildFailure),
    ]
      .filter(Boolean)
      .join('\n');
  }

  if (result.mode === 'build_failed_after_submit') {
    return [
      '✗ Maker project submitted, but remote Maker build failed',
      '',
      `- project_root: ${result.projectRoot}`,
      `- project_id: ${result.projectId}`,
      ...formatBuildFailureStageLines('remote_build', 'succeeded', 'failed'),
      `- branch: ${result.submitResult.branch}`,
      `- status: ${result.submitResult.status}`,
      `- committed: ${result.submitResult.committed ? 'yes' : 'no'}`,
      result.submitResult.commitHash ? `- commit_hash: ${result.submitResult.commitHash}` : '',
      result.submitResult.message ? `- commit_message: ${result.submitResult.message}` : '',
      result.submitResult.ahead ? `- git_state: ${result.submitResult.ahead}` : '',
      result.submitResult.transientRetries
        ? `- transient_git_retries: ${result.submitResult.transientRetries}`
        : '',
      ...formatCloudWorkspaceNoticeLines(result.submitResult),
      ...formatProgressSummary(progressSummary),
      '',
      ...formatMakerBuildFailureLines(result.buildFailure),
      '',
      ...formatRemoteBuildDiagnosisLines(result.buildFailure, result.projectRoot),
      '',
      ...formatBuildLocalExecutionCheckLines({ context: 'remote_build' }),
    ]
      .filter(Boolean)
      .join('\n');
  }

  const submitLines = result.submitResult
    ? [
        'submit_result:',
        `  - branch: ${result.submitResult.branch}`,
        `  - status: ${result.submitResult.status}`,
        `  - committed: ${result.submitResult.committed ? 'yes' : 'no'}`,
        result.submitResult.commitHash ? `  - commit_hash: ${result.submitResult.commitHash}` : '',
        result.submitResult.message ? `  - commit_message: ${result.submitResult.message}` : '',
        result.submitResult.ahead ? `  - git_state: ${result.submitResult.ahead}` : '',
        result.submitResult.transientRetries
          ? `  - transient_git_retries: ${result.submitResult.transientRetries}`
          : '',
        ...formatCloudRepairLines(result.submitResult).map((line) => `  ${line}`),
        ...formatCloudWorkspaceNoticeLines(result.submitResult).map((line) => `  ${line}`),
        '',
      ].filter(Boolean)
    : [];

  const lines = [
    result.submitResult
      ? '✓ Maker project submitted, then remote Maker build finished'
      : '✓ Remote Maker build finished',
    '',
    `- project_root: ${result.projectRoot}`,
    `- project_id: ${result.projectId}`,
    `- maker_url: ${result.makerUrl || formatMakerAppWebUrl(result.projectId, result.env)}`,
    `- project_path: ${result.projectPath}`,
  ];
  lines.push(
    `- timeout_ms: ${result.timeoutMs}`,
    `- build_args: ${JSON.stringify(result.buildArgs)}`,
    ...formatPreviewRefreshLines(result.previewRefresh),
    ...formatProgressSummary(progressSummary),
    '',
    ...formatRuntimeLogWatchNextActionLines(result),
    ''
  );
  if (submitLines.length > 0) {
    lines.push(...submitLines);
  }
  lines.push('remote_result:', indent(String(sanitizeRemoteDiagnosticValue(result.resultText))));
  return lines.join('\n');
}

function formatPreviewRefreshLines(result?: PreviewRefreshResult): string[] {
  if (!result) {
    return ['- preview_refresh: (not attempted)'];
  }

  return [
    `- preview_refresh: ${result.ok ? 'ok' : 'failed'}`,
    `- preview_refresh_status: ${result.status}`,
    result.url ? `- preview_refresh_url: ${result.url}` : '',
    result.error ? `- preview_refresh_error: ${result.error}` : '',
  ].filter(Boolean);
}

function formatRuntimeLogWatchNextActionLines(result: RemoteBuildResult): string[] {
  const command = formatLocalShellCommand([
    'taptap-maker',
    'logs',
    'watch',
    '--target-dir',
    result.projectRoot,
    '--reset',
    '--interval',
    '5s',
  ]);
  return [
    'runtime_logs:',
    result.runtimeLogWatch
      ? `- watch_started: ${result.runtimeLogWatch.started ? 'yes' : 'no'}`
      : '- watch_started: (not attempted)',
    result.runtimeLogWatch?.pid ? `- watch_pid: ${result.runtimeLogWatch.pid}` : '',
    `- watch_command: ${command}`,
    result.runtimeLogWatch?.command
      ? `- actual_watch_command: ${result.runtimeLogWatch.command}`
      : '',
    `- local_file: ${path.join(result.projectRoot, '.maker', 'logs', 'runtime', 'runtime.log')}`,
    result.runtimeLogWatch?.stdoutLog
      ? `- watcher_stdout: ${result.runtimeLogWatch.stdoutLog}`
      : '',
    result.runtimeLogWatch?.stderrLog
      ? `- watcher_stderr: ${result.runtimeLogWatch.stderrLog}`
      : '',
    result.runtimeLogWatch?.pidFile ? `- watcher_pid_file: ${result.runtimeLogWatch.pidFile}` : '',
    `- state_file: ${path.join(result.projectRoot, '.maker', 'logs', 'runtime', 'state.json')}`,
    result.runtimeLogWatch?.previousPid
      ? `- previous_watch_pid: ${result.runtimeLogWatch.previousPid}`
      : '',
    result.runtimeLogWatch?.previousStopped !== undefined
      ? `- previous_watch_stopped: ${result.runtimeLogWatch.previousStopped ? 'yes' : 'no'}`
      : '',
    result.runtimeLogWatch?.previousStopError
      ? `- previous_watch_stop_error: ${result.runtimeLogWatch.previousStopError}`
      : '',
    result.runtimeLogWatch?.error ? `- watch_error: ${result.runtimeLogWatch.error}` : '',
    result.runtimeLogWatch?.started
      ? '- note: 构建成功后已启动本地 CLI watcher，正在清理历史日志并每 5 秒持续追加 Lua 运行日志。'
      : '- note: 构建成功后应由本地 CLI watcher 清理历史日志，并每 5 秒持续追加 Lua 运行日志。',
    '- next_action: 如需分析游戏运行结果或报错，请读取 runtime_logs.local_file；如需判断 watcher 是否正常，请读取 runtime_logs.state_file。',
  ].filter(Boolean);
}

function formatLocalShellCommand(parts: string[]): string {
  return parts
    .map((part) => (/\s/.test(part) ? `"${part.replace(/(["\\$`])/g, '\\$1')}"` : part))
    .join(' ');
}

function formatCloudWorkspaceNoticeLines(submitResult?: PushMakerProjectResult): string[] {
  const notice = submitResult?.cloudWorkspace;
  if (!notice) return [];
  return [
    `- cloud_workspace_notice: ${notice.notice}`,
    `- cloud_workspace_suggestion: ${notice.suggestion}`,
    notice.fileSummary.length > 0
      ? `- cloud_uncommitted_files: ${notice.fileSummary.slice(0, 10).join(', ')}`
      : '',
  ].filter(Boolean);
}

function formatCloudRepairLines(submitResult: PushMakerProjectResult): string[] {
  const repair = submitResult.cloudRepair;
  if (!repair) return [];
  return [
    `- cloud_workspace_repair: ${repair.status}`,
    repair.cloudCommitSha ? `- cloud_commit_sha: ${repair.cloudCommitSha}` : '',
    repair.cloudChangedFiles !== undefined
      ? `- cloud_changed_files: ${repair.cloudChangedFiles}`
      : '',
    repair.message ? `- cloud_repair_error: ${repair.message}` : '',
    repair.status === 'repaired'
      ? '- note: 云端工作区的未提交改动已自动提交到远端 main，并已合并到本地。'
      : '',
  ].filter(Boolean);
}

function formatPushRecoveryLines(submitResult: PushMakerProjectResult): string[] {
  if (submitResult.pushed || submitResult.status !== 'failed_after_commit') {
    return [];
  }

  return [
    'push_recovery:',
    '- committed_but_unpushed: yes',
    submitResult.commitHash ? `- local_commit: ${submitResult.commitHash}` : '',
    submitResult.ahead ? `- git_state: ${submitResult.ahead}` : '',
    '- retry_tool: maker_build_current_directory',
    '- do_not_use_generic_git_push: yes',
    `- user_message: ${pushRecoveryUserMessage(submitResult.failure)}`,
  ].filter(Boolean);
}

function pushRecoveryUserMessage(failure?: MakerGitFailure): string {
  switch (failure?.classification) {
    case 'branch_not_allowed':
      return '该项目的 Git 远端拒绝了本次分支推送，本地提交已保留。请按 failure.next_action 处理后再重试。';
    case 'forbidden_path':
      if (isPlatformResourceAliasRejection(gitFailureSearchText(failure))) {
        return '本地提交已经保留，但改动了 Maker 平台资源入口路径；请按 failure.next_action 恢复该入口在远端的原始状态（新增的移除跟踪，已有链接恢复原样），再重试 Maker 提交/构建工具。';
      }
      return '本地提交已经保留，但包含 Maker 远端禁止提交的路径或目录；请按 failure.stderr 中的 forbidden pattern 从未推送 commit 中移除这些路径，再重试 Maker 提交/构建工具。';
    case 'remote_transient':
      return '本地提交已经保留，但还没推送到 Maker 远端；远端临时异常恢复后，直接重试 Maker 提交/构建工具即可。';
    case 'cloud_workspace_blocked':
      return '本地提交已经保留，但 Maker 云端工作区有未提交改动，推送被拒绝且自动修复未完成；请把 failure 中的远端报错原文告诉用户，按 failure.next_action 处理（若疑似 Git 锁，多半是塔拉拉在云端同时开发，建议让塔拉拉先处理），再重试 Maker 提交/构建工具。';
    case 'merge_conflict':
      return '本地提交已经保留；合并 Maker 远端 main 时有冲突，已自动取消合并。请按 failure.conflict_files 处理冲突后，再重试 Maker 提交/构建工具。';
    default:
      return '本地提交已经保留，但还没推送到 Maker 远端；请先按 failure.next_action 修复原因，再重试 Maker 提交/构建工具。';
  }
}

function formatMakerBuildFailureLines(failure: MakerBuildFailure): string[] {
  const details = buildFailureDiagnosticFields(failure);
  return [
    'build_failure:',
    `- error_name: ${failure.name}`,
    `- message: ${String(sanitizeRemoteDiagnosticValue(failure.message))}`,
    Object.keys(details).length > 0
      ? `- error_details:\n${indent(formatDiagnosticJson(details))}`
      : '',
    failure.stack
      ? `- stack:\n${indent(String(sanitizeRemoteDiagnosticValue(failure.stack)))}`
      : '',
  ].filter(Boolean);
}

function formatBuildFailureStageLines(
  failureStage: 'project_validation' | 'code_submit' | 'local_build_context' | 'remote_build',
  codeSubmitStatus: 'not_started' | 'failed' | 'succeeded' | 'skipped_by_user',
  remoteBuildStatus: 'not_started' | 'failed'
): string[] {
  return [
    `- failure_stage: ${failureStage}`,
    `- code_submit_status: ${codeSubmitStatus}`,
    `- remote_build_status: ${remoteBuildStatus}`,
  ];
}

function formatBuildLocalExecutionCheckLines(
  options: {
    context?: 'local_or_unknown' | 'remote_build';
    failure?: MakerGitFailure;
  } = {}
): string[] {
  if (options.context === 'remote_build') {
    return [
      'local_execution_check:',
      '- restriction_signal: not_detected',
      '- diagnostic_priority: remote_build_error_first',
      '- sandbox_check_condition: only_if_local_commands_are_also_blocked',
      '- fallback_check: If Windows PowerShell, CLI, Git, or MCP commands are also blocked locally, ask the user to check the AI client sandbox/access setting and enable Full Access mode ("完全访问模式") only for a trusted project.',
      '- evidence_rule: A remote build failure is not evidence of a local sandbox restriction.',
    ];
  }

  if (
    options.failure?.stage === 'remote_sync' &&
    options.failure.classification === 'branch_not_allowed'
  ) {
    return [];
  }

  const restrictionSignal = options.failure
    ? hasLocalExecutionRestrictionSignal(options.failure)
    : false;
  if (options.failure && !restrictionSignal && isRemoteGitFailure(options.failure)) {
    return [
      'local_execution_check:',
      '- restriction_signal: not_detected',
      '- diagnostic_priority: remote_git_error_first',
      '- sandbox_check_condition: only_if_local_commands_are_also_blocked',
      '- fallback_check: If Windows PowerShell, CLI, Git, or MCP commands are also blocked locally, ask the user to check the AI client sandbox/access setting and enable Full Access mode ("完全访问模式") only for a trusted project.',
      '- evidence_rule: A remote Git failure is not evidence of a local sandbox restriction.',
    ];
  }

  return [
    'local_execution_check:',
    `- restriction_signal: ${restrictionSignal ? 'detected' : 'not_detected'}`,
    restrictionSignal
      ? '- assessment: The current error reports a sandbox or local access restriction; code execution may be blocked before Maker can complete the build workflow.'
      : '- assessment: Maker cannot inspect the AI client access-mode setting, so the current build failure does not confirm whether local execution is restricted.',
    '- windows_check: Check whether the AI client is running Windows PowerShell, CLI, Git, or MCP commands in a sandbox or restricted mode.',
    restrictionSignal
      ? '- next_action: For a trusted project, enable Full Access mode ("完全访问模式") in the AI client, reconnect MCP, and retry only after confirming local commands can execute.'
      : '- next_action: Check the AI client sandbox/access setting. For a trusted project, enable Full Access mode ("完全访问模式"), reconnect MCP, and retry after confirming local commands can execute.',
    '- evidence_rule: This is a diagnostic check, not proof that sandbox restrictions caused this failure.',
  ];
}

function hasLocalExecutionRestrictionSignal(failure: MakerGitFailure): boolean {
  const localText = gitFailureSearchText(failure)
    .split(/\r?\n/u)
    .filter((line) => !/^\s*remote:/iu.test(line))
    .join('\n');
  const hasLocalProcessMarker =
    /\bPowerShell(?:\.exe)?\b|\bspawn\s+(?:(?:[^\r\n]{0,160})[\\/])?(?:git(?:\.exe)?|PowerShell(?:\.exe)?)\b/iu.test(
      localText
    );
  const hasRestrictionMarker = /sandbox|沙盒|blocked|disabled|not permitted|EPERM|EACCES/iu.test(
    localText
  );
  return hasLocalProcessMarker && hasRestrictionMarker;
}

function isRemoteGitFailure(failure: MakerGitFailure): boolean {
  return (
    [
      'remote_transient',
      'remote_rejected',
      'cloud_workspace_blocked',
      'auth',
      'branch_not_allowed',
      'forbidden_path',
    ].includes(failure.classification) || /(?:^|\n)\s*remote:/iu.test(gitFailureSearchText(failure))
  );
}

function gitFailureSearchText(failure: MakerGitFailure): string {
  return [failure.message, failure.stderr, failure.stdout].filter(Boolean).join('\n');
}

function formatRemoteBuildDiagnosisLines(
  failure: MakerBuildFailure,
  projectRoot: string
): string[] {
  const isRequestTimeout = isMcpRequestTimeoutFailure(failure);
  return [
    'remote_build_diagnosis:',
    isRequestTimeout ? '- failure_signal: mcp_request_timeout' : '',
    '- root_cause: unconfirmed',
    isRequestTimeout ? '- maker_server_fault_confirmed: no' : '',
    '- inspect_first: returned build_failure and any remote_result for code or resource diagnostics',
    '- diagnostic_action_modified_local_project_files: no',
    ...(isRequestTimeout ? ['', ...formatMcpTimeoutLocalDiagnosticLines(projectRoot)] : []),
  ].filter(Boolean);
}

function formatLocalBuildContextDiagnosisLines(failure: MakerBuildFailure): string[] {
  return [
    'local_build_context_diagnosis:',
    '- root_cause: known_local_context',
    '- remote_request_status: not_started',
    `- next_action: ${failure.message}`,
  ];
}

function isMcpRequestTimeoutFailure(failure: MakerBuildFailure): boolean {
  return /MCP error\s+-32001:\s*Request timed out/iu.test(failure.message);
}

function formatMcpTimeoutLocalDiagnosticLines(projectRoot: string): string[] {
  const processCwd = process.cwd();
  const cwdAlignment =
    normalizePathForCompare(processCwd) === normalizePathForCompare(projectRoot)
      ? 'same_project'
      : 'different_from_project';

  return [
    'mcp_timeout_local_diagnostics:',
    '- mode: read_only',
    `- project_root: ${projectRoot}`,
    `- mcp_process_cwd: ${processCwd}`,
    `- cwd_alignment: ${cwdAlignment}`,
    `- node_version: ${process.version}`,
    `- platform: ${process.platform}/${process.arch}`,
    `- node_exec_path: ${process.execPath}`,
    '- active_client_config: not_checked',
    '- active_client_session: not_checked',
    "- limitation: Maker MCP cannot inspect the active AI client's command, args, workspace Roots, session, or request timeout.",
    '- next_action_1: Run Maker doctor for project_root through the active client launcher; standalone CLI equivalent: `taptap-maker doctor --target-dir <PROJECT_DIR>`.',
    '- next_action_2: Inspect the actual active client MCP command, args, cwd/Roots, session and tool registration, request timeout, and Node runtime.',
    '- evidence_rule: Do not claim a Maker server outage without HTTP 5xx, server logs, or service status evidence.',
    '- retry_rule: Do not retry the build blindly; diagnose the failed boundary first.',
  ];
}

function buildFailureDiagnosticFields(failure: MakerBuildFailure): Record<string, unknown> {
  const details: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(failure)) {
    if (key === 'name' || key === 'message' || key === 'stack') {
      continue;
    }
    details[key] = sanitizeDiagnosticValue(value);
  }
  return details;
}

function formatMakerFailureLines(failure: MakerGitFailure): string[] {
  return [
    'failure:',
    `- stage: ${failure.stage}`,
    `- classification: ${failure.classification}`,
    `- retryable: ${failure.retryable ? 'yes' : 'no'}`,
    failure.retryReason ? `- retry_reason: ${failure.retryReason}` : '',
    failure.retryAttempts ? `- retry_attempts: ${failure.retryAttempts}` : '',
    `- exit_code: ${failure.exitCode ?? '(none)'}`,
    failure.command ? `- command: ${failure.command}` : '',
    failure.conflictFiles?.length
      ? `- conflict_files:\n${indent(failure.conflictFiles.map((file) => `- ${file}`).join('\n'))}`
      : '',
    failure.stderr ? `- stderr:\n${indent(failure.stderr)}` : '',
    failure.stdout ? `- stdout:\n${indent(failure.stdout)}` : '',
    `- next_action: ${failure.nextAction}`,
  ].filter(Boolean);
}

export function formatToolException(toolName: string, error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const stack = error instanceof Error ? error.stack : undefined;
  const buildLocalExecutionCheckLines =
    toolName === 'maker_build_current_directory' && !isKnownBuildContextError(error)
      ? ['', ...formatBuildLocalExecutionCheckLines()]
      : [];
  if (error instanceof MakerGitNotFoundError) {
    const spawnDenied = isGitSpawnDenied(error.environment.spawnErrorCode);
    return [
      '✗ Maker MCP tool stopped',
      '',
      `- tool: ${toolName}`,
      spawnDenied ? '- reason: git_spawn_denied' : '- reason: git_missing',
      '',
      message,
      '',
      spawnDenied
        ? 'next_action: 请排查当前客户端的 Git 子进程启动权限，不要建议重装 Git 或刷新 PAT。'
        : 'next_action: 请只引导用户安装 Git；在 `git --version` 可用之前，不要继续调用 clone、fetch、commit 或 push。',
      ...buildLocalExecutionCheckLines,
    ].join('\n');
  }

  if (error instanceof MakerCloneFailedError) {
    const original = error.originalError;
    const originalStack = original instanceof Error ? original.stack : undefined;
    return [
      '✗ Maker MCP tool failed',
      '',
      `- tool: ${toolName}`,
      `- error_name: ${original instanceof Error ? original.name : typeof original}`,
      `- message: ${message}`,
      '',
      ...formatClonePartialStateLines(error.targetDir),
      '',
      'debug:',
      originalStack ? indent(originalStack) : indent(message),
      '',
      'next_action: 请根据 partial_state 判断是否直接重试；不要删除用户文件。若用户不懂目录状态，优先建议新建独立目录重新 clone。',
    ].join('\n');
  }

  if (error instanceof RemoteProxyToolResultError) {
    const displayResult = sanitizeRemoteProxyToolResult(
      flattenNestedMcpErrorPrefixes(error.result) as typeof error.result
    );
    const remoteMessage = extractRemoteProxyErrorMessage(displayResult);
    return [
      '✗ Maker MCP proxy tool failed',
      '',
      `- tool: ${toolName}`,
      '- reason: remote_proxy_tool_result_error',
      `- error_name: ${error.name}`,
      `- message: ${remoteMessage ?? firstLine(error.message)}`,
      '',
      formatRemoteProxyToolResult(displayResult),
      '',
      'next_action: ' +
        (error.recoveryHint ||
          '远端 proxy tool 已返回失败结果；请把完整、已脱敏的 remote_result 反馈给开发者，方便排查 server 返回内容。'),
    ].join('\n');
  }

  if (isExposedRemoteProxyTool(toolName)) {
    const sanitizedMessage = sanitizeRemoteDiagnosticValue(
      stripNestedMcpErrorPrefixes(message)
    ) as string;
    const sanitizedStack = stack ? (sanitizeRemoteDiagnosticValue(stack) as string) : undefined;
    return [
      '✗ Maker MCP proxy tool failed',
      '',
      `- tool: ${toolName}`,
      '- reason: remote_proxy_tool_call_error',
      `- error_name: ${error instanceof Error ? error.name : typeof error}`,
      `- message: ${sanitizedMessage}`,
      ...formatUnknownExceptionDetailLines(error),
      '',
      'debug:',
      sanitizedStack ? indent(sanitizedStack) : indent(sanitizedMessage),
      '',
      'next_action: ' +
        ((error instanceof RemoteProxyToolCallError && error.recoveryHint) ||
          '请根据上面的简化 message 判断失败原因；参数或能力不支持时不要重复调用，并保留 error_details/debug 反馈给开发者。'),
    ].join('\n');
  }

  return [
    '✗ Maker MCP tool failed',
    '',
    `- tool: ${toolName}`,
    `- error_name: ${error instanceof Error ? error.name : typeof error}`,
    `- message: ${message}`,
    ...formatUnknownExceptionDetailLines(error),
    '',
    'debug:',
    stack ? indent(stack) : indent(message),
    '',
    'next_action: 请把上面的完整错误反馈给开发者；如果本地已有 commit 但 push 未完成，不要重复 commit，直接重试 maker_build_current_directory。',
    ...buildLocalExecutionCheckLines,
  ].join('\n');
}

function isKnownBuildContextError(error: unknown): boolean {
  if (
    error instanceof MakerBuildContextError ||
    error instanceof MakerProjectContextAmbiguousError
  ) {
    return true;
  }

  const message = error instanceof Error ? error.message : String(error);
  return /target_dir must be a string when provided|is not bound to a Maker project|must be an independent Git repository before build or submit|is bound to a Maker project but is not a Git repository|^Git could not inspect the bound Maker project:/iu.test(
    message
  );
}

function stripNestedMcpErrorPrefixes(message: string): string {
  const prefix = /^MCP error -?\d+:\s*/i;
  let concise = message.trim();
  while (prefix.test(concise)) {
    concise = concise.replace(prefix, '');
  }
  return concise || message;
}

function flattenNestedMcpErrorPrefixes(value: unknown): unknown {
  if (typeof value === 'string') {
    return stripNestedMcpErrorPrefixes(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => flattenNestedMcpErrorPrefixes(item));
  }
  if (isPlainRecord(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, nestedValue]) => [
        key,
        flattenNestedMcpErrorPrefixes(nestedValue),
      ])
    );
  }
  return value;
}

function extractRemoteProxyErrorMessage(result: unknown): string | undefined {
  if (!isPlainRecord(result) || !Array.isArray(result.content)) {
    return undefined;
  }
  for (const item of result.content) {
    if (!isPlainRecord(item) || typeof item.text !== 'string') {
      continue;
    }
    const text = item.text.trim();
    if (!text) {
      continue;
    }
    try {
      const parsed = JSON.parse(text) as unknown;
      const structuredMessage = extractStructuredErrorMessage(parsed);
      if (structuredMessage) {
        return firstLine(structuredMessage);
      }
      return undefined;
    } catch {
      return firstLine(text);
    }
  }
  return undefined;
}

function extractStructuredErrorMessage(value: unknown): string | undefined {
  if (!isPlainRecord(value)) {
    return undefined;
  }
  for (const key of ['message', 'error', 'detail']) {
    const candidate = value[key];
    if (typeof candidate === 'string' && candidate.trim()) {
      return stripNestedMcpErrorPrefixes(candidate);
    }
  }
  return undefined;
}

function firstLine(value: string): string {
  return value.split('\n')[0] || value;
}

function formatUnknownExceptionDetailLines(error: unknown): string[] {
  if (!(error instanceof Error)) {
    return [];
  }

  const details = errorOwnDiagnosticFields(error);
  if (Object.keys(details).length === 0) {
    return [];
  }

  return ['', 'error_details:', indent(formatDiagnosticJson(details))];
}

function errorOwnDiagnosticFields(error: Error): Record<string, unknown> {
  const details: Record<string, unknown> = {};
  for (const key of Object.getOwnPropertyNames(error)) {
    if (key === 'name' || key === 'message' || key === 'stack') {
      continue;
    }
    details[key] = sanitizeDiagnosticValue((error as unknown as Record<string, unknown>)[key]);
  }
  return details;
}

function formatDiagnosticJson(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export { isSensitiveDiagnosticKey } from './diagnosticRedaction.js';

function indent(value: string): string {
  return value
    .split('\n')
    .map((line) => `  ${line}`)
    .join('\n');
}
