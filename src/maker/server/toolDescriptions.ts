/**
 * Reviewed public descriptions for local Maker tools and the versioned remote proxy snapshot.
 * Runtime proxy registration uses the checked-in snapshot; remote handlers and result contracts
 * remain authoritative during execution.
 */

export const MAKER_STATUS_LITE_PUBLIC_DESCRIPTION = [
  'Compatibility tool for clients that cannot read the maker://status resource; prefer the resource when it is available.',
  'Use it when starting or resuming Maker work, or when the current project context, runnable same-version cli_entry, and readiness are uncertain.',
  'Pass target_dir when the project cannot be resolved from MCP Roots or the server working directory; if multiple Maker projects remain ambiguous, ask the user instead of guessing.',
  'By default this is a fast local, read-only summary that returns target_dir, same-version cli_entry, and quick CLI commands for local/canvas workflows. Set detail=true only for explicit diagnostics; it enables remote Git, dev-kit, proxy, and maintenance checks. skip_remote_sync skips remote Git and dev-kit freshness checks in detail mode.',
  'Follow the returned next_action and next_step.',
].join(' ');

export const MAKER_OPEN_WORKBENCH_PUBLIC_DESCRIPTION = [
  'Open or reuse the local TapTap Maker Workbench ("制造工作台", formerly Maker MCP console) for the current Maker project or a specific workbench page (such as the free canvas, UI editor, build/preview, Git, documents, or settings).',
  'When a shell is available without sandbox restrictions, the equivalent same-version CLI `console open --target-dir <PROJECT> [--page ...] --json` shares the exact same service and tab deduplication logic; use this MCP tool as the seamless fallback when shell execution is unavailable/sandboxed or when integrating directly with an AI client built-in browser via no_open=true.',
  'Works even before Maker login (opens the local workbench project list/docs when unbound).',
  'Starts or reuses the shared loopback workbench service on 127.0.0.1 and never opens duplicate browser tabs when an active tab for the same project already exists unless force_open=true.',
  'Prefer the AI client built-in browser when available: pass no_open=true to start/reuse the local service and evaluate tab deduplication, then open the returned loopback URL in the client built-in browser only when should_open_url is true (do not reopen when action is reused_tab, cooldown_reused, auto_suppressed, or auto_open_disabled); omit no_open (default false) to launch the system default browser.',
  'Use page="canvas" with optional template_category ("UI 设计", "道具与种植", "角色与动画", "3D 模型") or template_q for multi-step visual creation workflows such as UI splitting/assembly, batch props/icons, character sheets, video/first-last-frame animation, sprite sequences, and 3D assets; set wait_canvas=true to wait briefly for the canvas pageId.',
  'Set auto=true for automatic or proactive onboarding/workflow opens so the user setting "自动开启 制造工作台" and per-session deduplication are respected; use auto=false (default) when the user explicitly asks to open the workbench or a canvas/editor view.',
  'Respects TAPTAP_MAKER_NO_BROWSER=1 and headless/CI/SSH environments by starting the service and returning the URL without spawning a browser. Never accepts arbitrary URLs—only fixed workbench pages.',
  'On status="version_conflict" (HTTP 409 from another running Maker version), do not kill the running service automatically; ask the user to save work in the existing workbench, stop it via console stop, and reopen.',
  'Opening the workbench or browsing templates has no paid or remote build side effects; paid generation still requires explicit user confirmation.',
].join(' ');

export const MAKER_WORKFLOW_PREFERENCES_PUBLIC_DESCRIPTION = [
  'Read, update, or reset TapTap Maker workflow preferences stored in the local workbench settings file.',
  'Supports global defaults and optional per-project overrides (with one-click reset back to inherited global defaults) for:',
  'build_preview_preference (unset | local_preview | remote_build | ask), canvas_creation_preference (canvas | direct_chat | ask),',
  'ui_workflow_preference (workbench_ui | code_direct | ask), and auto_open_workbench (boolean).',
  'Use action="get" for read-only inspection, action="set" after the user states or selects a preference, and action="reset" to restore inherited defaults.',
  'This tool only updates local preference settings and never commits, pushes, builds, or incurs remote generation charges.',
].join(' ');

export const MAKER_LOCAL_PREVIEW_PUBLIC_DESCRIPTION = [
  'Manage local TapTap Maker UrhoX preview for a bound Maker project without committing, pushing, or remotely building.',
  'For a running Web/WASM preview use action="screenshot" to save a PNG without restarting. If several tabs are open, identify the intended tab with preview ui tree and pass tab. Inspect screenshot_path directly, never dump pixels into text files.',
  'Prefer local preview for everyday gameplay, UI, and script verification when build_preview_preference is local_preview or when the user asks to preview/test locally.',
  'Run action="status" first to inspect Runtime installation and active session state; if install_state is "missing", explain the one-time Runtime download and get host/user approval before calling action="install".',
  'Use action="start" to open a local window, action="refresh" only when an active preview session is already running (note: refresh restarts Runtime and loses in-memory state), and action="stop" to close it.',
  'Multiplayer server Lua changes still require an explicit remote build via maker_build_current_directory to take effect on the remote test server.',
  'Process launch alone does not prove gameplay correctness; never silently substitute remote build or commit/push.',
].join(' ');

export const MAKER_BUILD_CURRENT_DIRECTORY_PUBLIC_DESCRIPTION = [
  'Submit and remotely build the current bound Maker project. First read maker://status or maker_status_lite and resolve exactly one bound Maker project.',
  '`Need to call maker_build_current_directory` is a normal project build prerequisite, not an MCP connectivity failure or issue-report trigger.',
  'Use this tool for explicit Maker build, remote Web preview, submit, or push requests (pass build_trigger="explicit_remote_build"). Local window preview uses taptap-maker preview CLI or maker_local_preview and never this commit/push workflow. Clarify ambiguous preview/run requests (pass build_trigger="verify_or_preview" so build_preview_preference applies: if unset, present one concise 3-option choice and save via maker_workflow_preferences); code tests and lint do not trigger a remote build.',
  'Normal mode commits local changes when needed, pushes existing or new commits, and then starts the remote build; a clean workspace creates the required wake-up commit.',
  'Before submitting, make one advisory review of the intended files and all unpushed commits for unrelated/generated bulk and duplicate assets. For assets/ only, 80+ added/modified files (including .meta) warrant a brief suggestion to submit and push in batches of at most 80 asset files, keeping assets and required .meta together. File-count advice does not apply to code outside assets/. Also note assets/ files >=20 MiB or combined added/modified assets/ file sizes >=200 MiB. These are optional suggestions, not limits; see the taptap-maker-local Git reference.',
  'Briefly mention any concerns once. The agent may optimize the submission or proceed as-is within the user request, without extra confirmation or an override parameter for this advisory. Do not block, repeatedly warn, or recheck the same accepted content on retries. This review does not apply when building only the already committed remote version.',
  'When local main is only behind Maker remote, normal mode automatically fast-forwards before committing. Diverged history, a non-main branch, unavailable remote sync, or a fast-forward that would overwrite local changes stops before commit and push.',
  'A push failure stops before build, while a build failure after a successful push means the code is already on Maker remote; follow the structured result for recovery.',
  'On failure, read failure_stage, code_submit_status, and remote_build_status before explaining whether project validation, code submit/push, or remote build failed.',
  'Known local authentication or project-context preparation failures use failure_stage="local_build_context" and remote_build_status="not_started"; follow the returned login or init recovery instead of describing a remote build failure.',
  'When an error explicitly reports a local PowerShell, CLI, or Git process blocked by sandbox policy, EPERM, or EACCES, ask the user to check the AI client sandbox and suggest Full Access mode ("完全访问模式") only for a trusted project. For remote Git or remote build failures, inspect the returned Git, code, and resource diagnostics first and mention sandbox access only if local commands are also blocked. Treat sandbox as a check, not a confirmed cause, for otherwise unclassified local execution failures. Follow the returned fix directly for known project-validation or project-context errors.',
  'If the host reports `MCP error -32001: Request timed out`, treat it only as a timeout signal: timeout alone is not evidence of a Maker server failure. Do not claim a Maker server outage without HTTP 5xx, server logs, or service-status evidence.',
  'Do not retry the build blindly. Run Maker doctor for the project through the active client launcher (`taptap-maker doctor --target-dir <PROJECT_DIR>` is the standalone CLI equivalent) for read-only host and project checks, then inspect the actual active client MCP command, args, cwd/Roots, session and tool registration, request timeout, and Node runtime. Doctor cannot inspect the active client configuration itself.',
  'After a successful build, read runtime_logs.local_file for gameplay diagnostics and runtime_logs.state_file for watcher health when those fields are returned.',
  'For a request solely to create or push a named Git branch, use Git without calling this tool. Branch push support depends on the project remote.',
  'Set confirm_remote_build_without_submit=true only after the user explicitly requests building the already committed remote version without submitting local changes.',
].join(' ');

const MAKER_REMOTE_PROXY_PUBLIC_DESCRIPTIONS: Readonly<Record<string, string>> = {
  generate_image: [
    'Generate one new image asset for a Maker game. Use batch_generate_images for multiple new images and edit_image to modify an existing image.',
    'Optional reference images may guide style or content; supported sources, generation controls, and final target_size requirements are defined by the input schema.',
    'Keep each reference image supplied through local paths or data URLs at 10 MiB or less.',
    'The local proxy attempts to materialize successful results into the Maker project and retain remote mapping; use returned workspace/local paths when present.',
  ].join(' '),
  batch_generate_images: [
    'Generate two or more new image assets in parallel in one call. Use generate_image for one new image and edit_image to modify an existing image.',
    'Each image request uses the fields and constraints defined by the input schema.',
    'Keep each reference image supplied through local paths or data URLs at 10 MiB or less. A batch may partially succeed; preserve successful images and report failed items with their returned errors.',
    'The local proxy attempts to materialize successful results into the Maker project and retain remote mapping; use returned workspace/local paths when present.',
  ].join(' '),
  edit_image: [
    'Modify an existing image from text instructions. Use generate_image for one new image and batch_generate_images for multiple new images.',
    'The required original image accepts a local Maker project path, an HTTP(S) URL, or an image data URL. Additional reference images and output controls are defined by the input schema.',
    'Keep each local-path or data URL image at 10 MiB or less.',
    'The local proxy attempts to materialize successful results into the Maker project and retain remote mapping; use returned workspace/local paths when present.',
  ].join(' '),
  create_video_task: [
    'Create a video generation task only after the user explicitly requests video generation. Do not proactively or automatically generate videos while designing gameplay, implementing features, filling asset gaps, or self-improving the game.',
    'Estimate credit cost before calling as duration seconds times the tier rate: 200 credits per second for model="2.0", 300 credits per second for model="2.5", and for model="wan" 42 credits per second at 480p, 84 at 720p, and 168 at 1080p, which is 70% of the Beijing list price. When resolution is omitted, wan is billed as 1080p, so use 168 credits per second. This estimate is only for confirmation; actual billing is determined when the video is generated.',
    'If duration is omitted or -1, estimate using the selected model maximum duration. When the estimate exceeds 1000 credits, show the estimate and billing disclaimer, wait for explicit user confirmation, then repeat the same request with user_confirmed=true. Do not pass user_confirmed=true before that confirmation or when the estimate does not exceed 1000 credits.',
    'The remote service normally performs server-side polling and waits for the final result in this call.',
    'If the wait budget expires, the result returns a task_id; continue other work and use query_video_task no sooner than 120 seconds later.',
    'Mode-specific inputs and limits are defined by the input schema. Image, video, and audio references may use local project files, HTTP(S) URLs, or data URLs supported by the schema.',
    'Keep image references at 30 MiB or less, video references at 50 MiB or less, and audio references at 15 MiB or less.',
    'The local proxy attempts to materialize successful video results into the Maker project; prefer returned workspace paths when present, unless the user needs an external share URL.',
  ].join(' '),
  query_video_task: [
    'Query video task status by task_id after create_video_task returns a pending task or reports a concurrency limit.',
    'If the task is still pending or running, continue other work and query again no sooner than 120 seconds later; do not poll continuously.',
    'Querying a completed task releases its task quota. The local proxy attempts to materialize successful video and last-frame results into the Maker project.',
    'Prefer workspace_video_path and workspace_last_frame_path when present; mention CDN URLs only when the user needs an external share link.',
  ].join(' '),
  text_to_music: [
    'Generate AI music for a Maker game, including background music or vocal tracks; do not use this tool for sound effects.',
    'The remote call polls server-side every 20 seconds and may wait up to 50 minutes. If generation is still running when the call times out, the result includes the task ID for operational tracking.',
    'Simple and custom generation controls are defined by the input schema. imageUrls, videoUrls, and audioUrls accept public http(s) URLs. Previously generated assets are rewritten to their recorded remote URL. Unsynced local files are rejected because these fields forbid data URLs and this proxy has no upload step.',
    'The local proxy attempts to materialize successful audio and metadata into the Maker project and record them for later Maker references; use returned local paths when present.',
  ].join(' '),
  text_to_sound_effect: [
    'Generate one game sound effect from a Chinese or English description with Doubao Seed Audio.',
    'Each call produces one output of at most 120 seconds. Split longer audio across multiple generations because this tool does not stitch outputs.',
    'duration_seconds is an approximate target and the actual duration may differ.',
    'The local proxy attempts to materialize successful audio in the provider original format under assets/audio/sfx and record it for later Maker references; use returned local paths when present.',
  ].join(' '),
  batch_sound_effects: [
    'Generate multiple game sound effects with Doubao Seed Audio in one batch.',
    'Each item is an independent output of at most 120 seconds. Split longer audio across items or calls because this tool does not stitch outputs.',
    'The result preserves per-item failures while the local proxy attempts to materialize successful audio in the provider original format under assets/audio/sfx and record it for later Maker references; use returned local paths when present.',
  ].join(' '),
  text_to_dialogue: [
    'First run canvas audio-characters --target-dir PATH --q NAME. Stop on ambiguity or an unavailable binding. Use canvas audio commands when the project route is doubao.',
    'Generate final character dialogue audio with ElevenLabs Eleven v3.',
    'Each character needs a confirmed ElevenLabs voice mapping in .project/elevenlabs-voice-mapping.json; when one is missing, call audition_voices_for_character and then confirm_character_voice before retrying.',
    'Use stability from 0 to 1 (default 0.5) to tune variation. Eleven v3 supports audio tags such as [sad] and [laughing] plus punctuation-based pacing.',
    'The local proxy attempts to materialize successful dialogue under assets/audio/voice; use returned local paths when present.',
  ].join(' '),
  audition_voices_for_character: [
    'First run canvas audio-characters --target-dir PATH --q NAME. Stop on ambiguity or an unavailable binding. Use canvas audio commands when the project route is doubao.',
    'Create 1 to 3 temporary ElevenLabs Voice Design previews for one game character.',
    'Prepare a detailed character description and an audition line of at least 100 characters that matches the character personality and speaking style.',
    'candidate_count accepts 1 to 3 and defaults to 3.',
    'Show every returned preview to the user and wait for an explicit choice before calling confirm_character_voice.',
    'Complete audition and confirmation for one character before starting another in the same project; do not run them in parallel.',
    'Preview files are temporary and are not saved as final game assets.',
  ].join(' '),
  confirm_character_voice: [
    'First run canvas audio-characters --target-dir PATH --q NAME. Stop on ambiguity or an unavailable binding. Use canvas audio commands when the project route is doubao.',
    'Confirm an ElevenLabs Voice Design selection, create the permanent voice, and persist the character voice mapping for later text_to_dialogue calls.',
    'Call this tool only after audition_voices_for_character and only after the user explicitly selects a candidate or explicitly accepts the recommended candidate.',
    'Omit selected_index only after the user explicitly accepts the recommendation; absence of a user choice is not acceptance.',
    'Confirmation consumes one ElevenLabs Voice Slot.',
    'Process one character at a time and do not call this tool in parallel for the same project.',
  ].join(' '),
  create_3d_asset: [
    'Manage the complete Maker 3D asset lifecycle. Use action="start" to begin, action="query" to check progress, action="get_options" to inspect step options, action="continue" after review, and action="post_process" for supported follow-up operations.',
    'Use direct generation when no review checkpoint is needed, and reviewed generation when the user needs a preview before final generation.',
    'For reviewed generation, show every returned preview and wait for explicit user approval before action="continue"; never approve a review step automatically.',
    'Supported prompt, image, strategy, quality, and post-processing fields are defined by the input schema.',
    'Local image inputs are normalized for the remote service. The local proxy attempts to materialize completed model delivery under assets/model and review images under assets/image; use local_delivery, preview_assets, and other returned local paths when present.',
  ].join(' '),
  generate_test_qrcode: [
    'Generate a mobile test QR code only when the user explicitly requests a test QR code or scan test, or when get_ad_config reports missing app_id or developer_id and requests this recovery step.',
    'Do not call this tool automatically during initialization, build, or publish workflows. When an explicit build is needed, use maker_build_current_directory separately.',
    'Call without confirmed_screen_orientation first. Reuse an existing project orientation; only when the tool reports it missing, ask the user in a separate conversation turn to choose landscape or portrait and then retry.',
    'An existing orientation is immutable. This operation may upload a test version, create the TapTap app identity, and return a displayable QR code.',
  ].join(' '),
  add_test_whitelist: [
    'Add one TapTap user to the current game test whitelist.',
    'Use this only after maker_build_current_directory has initialized the project and generate_test_qrcode has established the TapTap app identity.',
    'Call it only with the TapTap user_id explicitly provided by the user; never infer an account ID.',
  ].join(' '),
  get_ad_config: [
    'For any ad-related request, read maker://ads-integration-guide first. After Maker project status confirms the primary local project configs are initialized, use this as the first remote step.',
    'It is the source of truth for current ad activation and configuration; reported sync concerns the remote workspace .project/settings.json at @runtime.ad. The local proxy does not write local settings.',
    'Use the same explicit target_dir as the verified project status. Request success and ad.status=1 do not prove local synchronization or playback; verify local configuration as directed by the guide before implementation.',
    'The local preflight does not call the remote tool while project.json or settings.json is missing. Missing local configs do not authorize an automatic build.',
    'Use maker_build_current_directory only for an explicit user build, submit, or remote Web preview request, then check project status again. If configs remain missing, report the limitation and do not rebuild automatically.',
    'Local window preview uses CLI and does not authorize commit or push.',
    'Do not infer ad readiness from local SDK docs, .maker-mcp/config.json, or runtime callbacks, and only implement or test ad behavior after the returned configuration is usable.',
    'If app_id or developer_id is missing, call generate_test_qrcode once and then retry this tool. If ad.status != 1, report warning and ad.url, follow the returned next_action, and retry only after the user completes that step.',
  ].join(' '),
  get_debug_feedbacks: [
    'Fetch online player feedback for the current Maker project, or query server and Lua session logs when game_session_id is provided.',
    'The default feedback mode fetches unprocessed records and marks the returned records as processed. For a read-only feedback query, set fetch_and_mark_processed=false; use the input schema to select other filters or an exact feedback record.',
    'Downloaded feedback attachments are saved in the local project. Read only the returned local_dir, local_log_paths, and local_screenshot_paths; do not treat remote attachment paths as local files.',
    'Session-log mode returns its own saved paths and progress information; use the returned result to continue when more history is available.',
  ].join(' '),
};

const MAKER_REMOTE_PROXY_RETRY_GUIDANCE = [
  'This tool is not retried automatically by the local Maker runtime.',
  'If its response is interrupted after dispatch, its execution state may be unknown.',
  'For generation, usage, or state-changing operations, verify remote output, state, and usage before deciding whether to retry explicitly.',
].join(' ');

/** Return a reviewed public description for an exposed Maker remote proxy tool. */
export function getMakerRemoteProxyPublicDescriptionOverride(toolName: string): string | undefined {
  const description = MAKER_REMOTE_PROXY_PUBLIC_DESCRIPTIONS[toolName];
  return description ? `${description} ${MAKER_REMOTE_PROXY_RETRY_GUIDANCE}` : undefined;
}
