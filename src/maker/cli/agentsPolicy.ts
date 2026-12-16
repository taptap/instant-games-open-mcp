/**
 * TapTap Maker AGENTS.md managed policy helpers.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { MAKER_PROJECT_POLICY_ROUTING_INDEX } from '../capabilityRouting.js';

export const MAKER_AGENTS_FILE = 'AGENTS.md';
const POLICY_VERSION = '5';
const LEGACY_POLICY_BEGIN = '<!-- >>> TapTap Maker asset tool policy >>> -->';
const LEGACY_POLICY_END = '<!-- <<< TapTap Maker asset tool policy <<< -->';
const POLICY_END = '<!-- <<< TapTap Maker managed AGENTS policy <<< -->';
const POLICY_BLOCK_PATTERN =
  /(?:# TapTap Maker Project Asset Tool Policy\s*)?<!-- >>> TapTap Maker (?:managed AGENTS policy version=([^ ]+) hash=sha256:([0-9a-f]+)|asset tool policy) >>> -->[\s\S]*?<!-- <<< TapTap Maker (?:managed AGENTS policy|asset tool policy) <<< -->\n?/;

export type MakerAgentsPolicyStatus = 'missing_file' | 'missing_block' | 'outdated' | 'current';

export interface MakerAgentsPolicyInspection {
  targetDir: string;
  path: string;
  status: MakerAgentsPolicyStatus;
  version?: string;
  hash?: string;
  expectedHash: string;
}

export interface MakerAgentsPolicyUpdateResult {
  path: string;
  previousStatus: MakerAgentsPolicyStatus;
  changed: boolean;
  expectedHash: string;
}

export function inspectMakerAgentsPolicy(targetDir: string): MakerAgentsPolicyInspection {
  const resolvedTargetDir = path.resolve(targetDir);
  const agentsPath = path.join(resolvedTargetDir, MAKER_AGENTS_FILE);
  const expectedHash = hashPolicyBody(createMakerAgentsPolicyBody());
  if (!fs.existsSync(agentsPath)) {
    return {
      targetDir: resolvedTargetDir,
      path: agentsPath,
      status: 'missing_file',
      expectedHash,
    };
  }

  const existing = fs.readFileSync(agentsPath, 'utf8');
  const match = POLICY_BLOCK_PATTERN.exec(existing);
  if (!match) {
    return {
      targetDir: resolvedTargetDir,
      path: agentsPath,
      status: 'missing_block',
      expectedHash,
    };
  }

  const version = match[1];
  const hash = match[2];
  return {
    targetDir: resolvedTargetDir,
    path: agentsPath,
    status: version === POLICY_VERSION && hash === expectedHash ? 'current' : 'outdated',
    version,
    hash,
    expectedHash,
  };
}

export function updateMakerAgentsPolicy(targetDir: string): MakerAgentsPolicyUpdateResult {
  const resolvedTargetDir = path.resolve(targetDir);
  fs.mkdirSync(resolvedTargetDir, { recursive: true });
  const inspection = inspectMakerAgentsPolicy(resolvedTargetDir);
  const agentsPath = inspection.path;
  const existing = fs.existsSync(agentsPath) ? fs.readFileSync(agentsPath, 'utf8') : '';
  const next = prependOrReplaceMakerAgentsPolicyBlock(existing);
  if (existing !== next) {
    fs.writeFileSync(agentsPath, next, 'utf8');
  }

  return {
    path: agentsPath,
    previousStatus: inspection.status,
    changed: existing !== next,
    expectedHash: inspection.expectedHash,
  };
}

export function formatMakerAgentsPolicyStatus(targetDir: string): string {
  const inspection = inspectMakerAgentsPolicy(targetDir);
  const lines = [
    'AGENTS.md',
    `- path: ${inspection.path}`,
    `- status: ${inspection.status}`,
    `- expected_hash: sha256:${inspection.expectedHash}`,
    inspection.version ? `- current_version: ${inspection.version}` : '',
    inspection.hash ? `- current_hash: sha256:${inspection.hash}` : '',
    inspection.status === 'current'
      ? ''
      : '- next_step: taptap-maker agents update --target-dir <Maker project dir>',
  ];
  return lines.filter(Boolean).join('\n');
}

export function prependOrReplaceMakerAgentsPolicyBlock(existing: string): string {
  const withoutOldBlock = existing.replace(POLICY_BLOCK_PATTERN, '').trimStart();
  return [createMakerAgentsPolicyBlock(), withoutOldBlock]
    .filter((part) => part.length > 0)
    .join('\n\n');
}

function createMakerAgentsPolicyBlock(): string {
  const body = createMakerAgentsPolicyBody();
  const hash = hashPolicyBody(body);
  return [
    `<!-- >>> TapTap Maker managed AGENTS policy version=${POLICY_VERSION} hash=sha256:${hash} >>> -->`,
    body,
    POLICY_END,
    '',
  ].join('\n');
}

function createMakerAgentsPolicyBody(): string {
  return [
    '# TapTap Maker Project Asset Tool Policy',
    '',
    'This is a bound TapTap Maker project.',
    'Do not use TapTap Developer Center documentation or docs for other TapTap game platforms',
    'when developing or debugging this Maker game; use Maker MCP and the project-local',
    '`AGENTS.md`, `engine-docs/`, `examples/`, `templates/`, `urhox-libs/`, and installed Maker',
    'skills as the sources of truth.',
    '',
    MAKER_PROJECT_POLICY_ROUTING_INDEX,
    '',
    'Maker build workflow:',
    '',
    '- For explicit remote requests such as 构建, build, 远端 Web 预览,',
    '  提交, 提交代码, 推送, or push, call `maker_build_current_directory`.',
    '- For an explicit Git branch-only request, use Git for the requested branch without a Maker build.',
    '- When drafting the commit message for local changes, prefer Simplified Chinese. Pass a',
    '  concise type(scope): subject describing the concrete change (scope optional), a blank',
    '  line, and a body with details, impact and any checks actually run in the message field.',
    '  Preserve a commit message or language explicitly requested by the user.',
    '- Do not tell the user to open the Maker web page and click a build button as the default flow.',
    '- Do not use generic Git commit, push, branch, PR, or MR workflows for Maker submit/build',
    '  requests. Follow the result returned by `maker_build_current_directory`.',
    '',
    'Generic code checks such as 验证代码, 跑测试, lint, or 检查实现 should not trigger a Maker',
    'remote build unless the user explicitly requests the remote build workflow.',
    '- Local preview uses taptap-maker preview with an explicit --target-dir and never commits or',
    '  remotely builds. Read the taptap-maker-local Skill Local Window Preview workflow.',
    '- During a requested local-preview iteration, check status after changes to the running game.',
    '  If process_alive=true, refresh and collect logs/check once. Skip documentation-only edits',
    '  and work outside that preview task; do not poll after every general code edit.',
    '- Refresh restarts the window and loses memory state. Stopped/missing/unverified sessions must',
    '  not be started automatically. Stop/cancel takes priority over queued refreshes.',
    '- Clarify bare preview/run intent when local vs remote is ambiguous; never silently commit.',
    '- Compare current evidence to explicit expectations; read the image before visual judgment.',
    '  Missing evidence is UNDETERMINED. Only modify with authorization, at most two automatic fixes.',
    '- Preview, build, test, and local-development intent must never select or change the service',
    '  environment. Do not add environment parameters to Maker tool calls or user MCP config;',
    '  use the default Maker service configuration.',
    '',
    'Maker MCP connection recovery:',
    '',
    '- If tools are missing, the process exits immediately, or the client reports `-32000`,',
    '  `Connection closed`, or `command not found`, do not depend on Maker MCP tools for initial',
    '  diagnosis. Work from local config, shell output, and client logs.',
    '- Current Maker MCP registers whitelisted proxy tool definitions before resolving cwd, project',
    '  binding, auth, or the remote proxy. If only proxy tools are missing, compare the active',
    '  package version and tools/list for stale client/session caching; do not rewrite cwd.',
    '- Attempt `taptap-maker mcp verify --json`. It verifies the stable self runtime by default;',
    '  use `--mode npx` only when the npm launch path itself needs diagnosis. Record command failure',
    '  as diagnostic evidence instead of skipping the check.',
    "- If `taptap-maker` is not on PATH, reuse that config's absolute command and ordered args,",
    '  append `mcp verify --json`, and run the same argv directly.',
    '- This uses the same stable launcher as MCP install and completes MCP',
    '  initialize and tools/list, and returns launcher_kind, command, stage, tools, stderr, error,',
    "  and failure_type. It does not read the client's active config or validate client trust,",
    '  client config caching, or Roots.',
    '- In explicit npx mode, EPERM/EACCES or an unwritable npm cache is',
    '  `npm_environment_error`; prefer `mcp install --launcher self` instead of blindly changing',
    '  `~/.npm` ownership.',
    "- First identify the active AI client from reliable evidence, then inspect only that client's",
    '  active config path, command, ordered args, cwd, workspace/Roots, Node/npm/npx paths,',
    '  client PATH, exit status, and stderr.',
    '- Only when the active client is confirmed to be WorkBuddy, inspect its enable/trust state.',
    "- Never use one client's configuration or trust state to diagnose another client.",
    '- Classify the root cause from evidence before repairing it. Do not automatically change trust',
    '  storage, PATH, cwd, credentials, or game code.',
    '- Treat `taptap-maker mcp install --ide <client>` as an optional recovery only after evidence',
    '  confirms that the active config entry is damaged.',
    '- Never repair cwd by wrapping the command with `cd /d "<project>" && npx.cmd ...`.',
    '  Maker supports Chinese project paths; command-shell quoting or client startup can fail',
    '  independently of the project path.',
    '- User-level MCP config must not contain a project cwd. If WorkBuddy or DSH does not expose Roots,',
    '  pass target_dir on the concrete Maker tool call and record the process actual cwd only as',
    '  diagnostic evidence.',
    '- If cwd fallback is not a bound Maker project, project-related proxy calls fail before remote',
    '  access and report evaluated_target_dir plus project_context_source. Fix Roots or pass the',
    '  correct target_dir; do not treat another directory as the project status.',
    '- Do not assume Windows 8.3 short paths exist or differ from the original long path. Verify',
    '  the result first; an unchanged or missing short path is not a usable cwd workaround.',
    '- Reproduce the configured Windows launch with the same direct argv boundary when possible.',
    '  Separate outer shell quoting or stderr decoding failures from the MCP child process result,',
    '  and record both without treating wrapper failures as server evidence.',
    '- AI conversations share user-level MCP config. Back up the active config before any repair,',
    '  then reconnect and verify in both the current and a new conversation.',
    '- If the MCP connection is established but a tool or resource call fails, including `-32003`,',
    '  use a separate evidence-first runtime-error workflow. Do not assign a fixed meaning to the',
    '  error code; preserve the exact client error.',
    '- `mcp verify` is not the primary check for an already connected session because it tests only',
    '  the local launcher and stdio MCP path.',
    '- Collect the failed tool/resource, redacted request parameters, current `tools/list`, exact',
    '  error code/message/data, complete sanitized `remote_result`, request/correlation IDs,',
    '  timestamp with timezone, OS/architecture, AI client and `@taptap/maker` package versions,',
    '  and stable reproduction steps. Preserve useful nested fields while removing credentials.',
    '- Python and maker-lua-lsp affect local Lua diagnostics, not MCP connection or remote build.',
    '- Dev-kit, package update, and AGENTS policy checks are maintenance checks, not proof of a',
    '  client connection failure.',
    '- Do not rewrite command, cwd, PATH, trust state, credentials, or game code unless the',
    '  collected evidence identifies that cause.',
    '',
    'Maker MCP issue reporting:',
    '',
    '- Offer a report only for likely MCP, proxy, client integration, or service defects such as',
    '  startup/connection failure, unexpected missing tools, timeouts, repeated reconnect failure,',
    '  HTTP 5xx/unavailable responses, or unclassified internal server errors.',
    '- Do not report expected user or project errors such as invalid parameters, missing files,',
    '  documented auth recovery, user cancellation, project compile errors, or business validation.',
    '- Ask the user once before submitting each distinct failure fingerprint. If the user declines,',
    '  do not ask again for that fingerprint in the current conversation.',
    '- Only after the user explicitly agrees, send a compact sanitized context JSON through stdin.',
    "- Prefer the active client's exact Maker MCP command and ordered args, then append",
    '  `mcp report --ide <client> --target-dir <project> --context-stdin --consent --json`.',
    '- This preserves the configured package version and the absolute Windows node.exe/npm-cli.js.',
    '- Only with a known exact installed version, fallback to',
    '  `npx -y --package @taptap/maker@<exact-version> taptap-maker mcp report ...`.',
    '- Never use an unversioned npm package, or assume `taptap-maker`/`npx` is globally available.',
    '- Never include the complete conversation, project source, other MCP server entries, PAT/token',
    '  values, or full environment variables. Normalize the user home path to `~`.',
    '- A `manual_required` result means GitHub submission was unavailable. Show the sanitized report',
    '  and manual Issue URL, then continue troubleshooting without treating reporting as a failure.',
    '',
    'Maker ad workflow:',
    '',
    '- For any ad-related request or code touching ads, first read',
    '  `maker://ads-integration-guide`, then follow it to inspect Maker project status, call',
    '  `get_ad_config`, verify remote/local configuration, and read the project engine document before',
    '  editing or testing ads. Triggers include 广告, 激励视频,',
    '  播放广告, ad ID, ad placement, ad status, ad config, and `ShowRewardVideoAd`.',
    '- Treat `get_ad_config` as the source of truth for current project ad activation status and',
    '  ad config. Do not infer ad readiness from local SDK docs, `.maker-mcp/config.json`, or',
    '  runtime callbacks.',
    '- Keep the same explicit `target_dir` throughout. Remote success does not update local settings;',
    '  follow the guide before proceeding if local `@runtime.ad` is missing or differs.',
    '- If primary local project configs are missing, keep ad config unavailable and do not call the',
    '  remote tool. Build only for an explicit user build/submit/remote Web preview request. If a successful',
    '  build still leaves local configs missing, explain the known limitation and do not rebuild',
    '  automatically. Implement or test ad code only after the config is available.',
    '- Local window preview uses CLI and does not authorize commit or push.',
    '- If `get_ad_config` reports missing `app_id` or `developer_id`, call',
    '  `generate_test_qrcode` once to generate test QR code metadata, then call `get_ad_config`',
    '  again. Do not use publish-only tools for this recovery path.',
    '',
    'Maker MCP provides the following game asset generation and editing tools when they are',
    'exposed in the current session:',
    '',
    '- First read `taptap-maker canvas model-settings`; follow the selected generation/vision provider.',
    '- Local uses the current client capability, custom uses canvas run, and maker uses the tools below.',
    '- Never silently switch providers. canvas import adds client output as a new card, not a completed template step.',
    '- `generate_image` for one image asset when generation=maker.',
    '- `batch_generate_images` for multiple image assets.',
    '- `edit_image` for modifying existing project images.',
    '- `create_video_task` for game video assets or referenced image/video generation.',
    '- Only call `create_video_task` after the user explicitly requests video generation; do not',
    '  generate video proactively while implementing gameplay or filling asset gaps.',
    '- Estimate video cost as duration times 200 credits per second for `model="2.0"`, 300 for',
    '  `model="2.5"`, and for `model="wan"` 42 at 480p, 84 at 720p, and 168 at 1080p.',
    '  When resolution is omitted, wan is billed as 1080p, so use 168 credits per second. If duration',
    '  is omitted or `duration=-1`,',
    '  estimate at the model maximum. When the estimate exceeds 1000 credits, show the estimate,',
    '  say actual billing is determined at generation, wait for explicit confirmation, then repeat',
    '  the same request with `user_confirmed=true`. Do not pass `user_confirmed=true` before',
    '  confirmation or at or below 1000 credits.',
    '- `query_video_task` for refreshing video task status and fetching completed videos.',
    '- `text_to_music` for game music.',
    '- `text_to_sound_effect` for one sound effect.',
    '- `batch_sound_effects` for multiple sound effects.',
    '- First run canvas audio-characters --target-dir PATH --q NAME. Stop on ambiguity or an unavailable binding. Use canvas audio commands when the project route is doubao.',
    '- Legacy route only: `text_to_dialogue` for final character dialogue.',
    '- `text_to_dialogue` reuses confirmed local ElevenLabs voice mappings. After confirmation, pass only `character_name` and `text`.',
    '- For ElevenLabs auditions, pass a detailed `character_description` and an `audition_line` of at least 100 characters. `candidate_count` is optional and accepts 1 to 3.',
    '- After `audition_voices_for_character` returns previews, show them to the user and wait',
    '  for the user to choose. Do not select or confirm a voice automatically.',
    '- Call `confirm_character_voice` only after the user explicitly chooses one preview.',
    '- Generated sound effects and dialogue are saved in the project.',
    '- Voice audition previews are not saved to the project.',
    '- Local MCP does not transcode generated audio to OGG.',
    '- `create_3d_asset` for the complete 3D lifecycle: start, query, explicit review continuation,',
    '  option inspection, and post-processing.',
    '- Never automatically continue a 3D review step. Show returned previews and wait for explicit',
    '  user approval before calling `create_3d_asset` with `action="continue"`.',
    '- Follow the selected tool schema when one of these tools is used.',
    '',
    'Follow each Maker tool schema for supported local path, remote URL, and data URL inputs.',
    'If the user references attached/local media, inspect the attachment or workspace file path',
    'before calling the tool. Local proxy may convert resolvable local reference media to data URLs',
    'before forwarding to the remote Maker MCP server.',
    '',
    'Generated Maker proxy assets should stay in the Maker project asset workflow under',
    '`assets/image`, `assets/video`, `assets/audio`, or `assets/model`, with remote mappings',
    'preserved for later edits and builds.',
    '`create_3d_asset` local runtime `model_files` copy/extract instructions are materialized into',
    '`assets/model`. Use `local_delivery` for the usable local model path and preserve the remote result.',
  ].join('\n');
}

function hashPolicyBody(body: string): string {
  return crypto.createHash('sha256').update(normalizePolicyText(body)).digest('hex');
}

function normalizePolicyText(text: string): string {
  return text.replace(/\r\n/g, '\n').trim();
}

export function isLegacyMakerAgentsPolicyMarker(value: string): boolean {
  return value === LEGACY_POLICY_BEGIN || value === LEGACY_POLICY_END;
}
