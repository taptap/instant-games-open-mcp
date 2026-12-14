# Local Workbench (制造工作台)

Read only when opening, stopping or troubleshooting the local workbench ("制造工作台", formerly Maker local console).
For canvas authoring and supported operations, use the [Canvas Capability Guide](canvas.md);
for video modes and ordered image references, read [Canvas Video](canvas-video.md).

## Opening & Deduplication

Prefer the active distribution's same-version CLI `console open --target-dir <PROJECT> [--page overview|canvas|ui-editor|build|git] --json`
(use the `cli_argv` / `cli_entry` returned by `maker://status`, never an unversioned npm package or stale PATH binary).
Fallback to the MCP tool `maker_open_workbench` when shell execution is unavailable/sandboxed or when
integrating directly with an AI client built-in browser.
When the AI client provides a built-in browser, pass `--no-open` / `no_open=true` to start/reuse the loopback
service and open the returned URL inside the built-in browser only when `should_open_url` is true;
otherwise omit `no_open` so the command opens the system browser.

Opening the workbench works even before Maker login. It only starts/reuses a loopback service,
registers the explicit project directory and opens or reuses its page. It does not authorize
build, push, Runtime installation or preview. Do not call init, build or preview just to open it.
A missing/invalid directory is a selection problem, not permission to clone a game. Without a
known game directory, omit `target_dir` / `--target-dir` so the workbench shows the project list
for the user to choose; never guess or choose the first project.

The service tracks live browser tabs per project and deduplicates opens automatically:

- Same project already open in a browser tab: reuses the existing tab instead of spawning a new
  one (and queues a gentle in-page navigation hint when a different `page` such as `canvas` or
  `ui-editor` with a target UI file is requested; `ui open` also shares this workbench shell and
  deduplication path). Pass `force_open=true` / `--force-open` only if the user explicitly asks
  for a new tab.
- Proactive/onboarding opens must pass `auto=true` / `--auto` — and when using CLI `--auto`, also
  pass a stable `--session-id <SESSION_ID>` (e.g. from `maker://status` or the current conversation) —
  so the user setting "启动自动开启制造工作台" (Settings → 「偏好设置」 tab, default on) and per-session
  deduplication are respected. If the user disables that toggle, `auto=true` stays silent and only
  explicit user requests (`auto=false`) open the browser. Workflow preferences
  (`buildPreviewPreference`, `canvasCreationPreference`, `uiWorkflowPreference`,
  `autoOpenWorkbench`) are shared across the workbench Settings → 「偏好设置」 tab,
  `maker_workflow_preferences`, and `taptap-maker settings get|set`.
- Headless / CI / SSH / `TAPTAP_MAKER_NO_BROWSER=1` environments start the service and return the
  loopback URL without launching a browser.
- If another Maker version owns the running service (HTTP 409 `version_conflict`), never kill it
  automatically: ask the user to save work in the existing workbench, run `console stop`, and reopen.

Different projects share one compatible console service and use their own canvases. For canvas
work, query `canvas pages --target-dir <PROJECT>` and use that project's URL/page ID; do not
navigate another project's browser tab. Pass `--session-id <CONVERSATION_ID>` on project-scoped
canvas CLI calls. Reuse the same ID across canvases; generate one once if no conversation ID is
available. The service records only sessionId and its lastOperationAt per project, at invocation.
Read `canvas sessions --target-dir <PROJECT>` to decide whether to proceed. This query never
updates timestamps, even with session-id. No occupancy, timeout or ownership decisions are made.
Records need no browser and last until the service restarts. Calls without session-id and the
project-independent capabilities command do not register. Existing canvas execution requirements
are unchanged. Finishing your task does not authorize stopping the shared console.

The Git page fast-forwards remote `main` only when the local branch has no unique commits and file
paths do not overlap. Uncommitted edits on other files stay in place. If local commits exist, or
the same files changed on both sides, the console does not rewrite history. Overlapping files open
a copyable prompt. Follow that prompt: explain both sides in plain language and wait for
confirmation before editing. Do not run pull, rebase, stash, reset, or checkout from that prompt,
and do not create a branch. If the page says the branch is not `main`, explain that the console pull action requires
`main`; do not switch branches unless the user asks.

The user selects the operation in the console. Each operation passes the selected project's
absolute target directory to the CLI. `console status --json` inspects the service;
`console stop --json` stops it only when no task is active. If a different Maker bundle owns
the running service, ask before stopping it. Never expose PAT or copy local session credentials
into project files. Console errors retain the CLI result; unknown results require verification,
not an automatic retry.
