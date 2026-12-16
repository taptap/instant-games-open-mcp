---
name: taptap-maker-local
description: Initialize, clone, inspect, preview, sync or submit a TapTap Maker game; open its local workbench ("制造工作台", formerly Maker console), integrate selected LuaTween UI effects (UI 动效、选用交给 AI), create/edit canvas workflows, draw or repair a board or create a linked comparison in Maker SVG Editor / SG 编辑器 / SVG 画布, or diagnose Maker MCP. Not for unrelated code edits or maintenance of the Maker MCP repository itself.
---

# TapTap Maker Local Workflow

Use the existing Maker capability routing index and this entry to select the current workflow.
Read only the matching reference below, not this entire directory. References are relative to
this Skill; paths starting with docs/ refer to the active Maker distribution's documentation.
If an operation changes (for example, preview fails or the user requests a build), load that
workflow then. Do not preload other Maker or ai-dev-kit Skills just because they are installed.

## Shared Boundaries

- Use the user's current game workspace and its verified binding; never guess a project from a
  dialogue directory or pick one from a project list for the user. Pass the real absolute project
  path as target_dir or --target-dir. If the workspace is missing or ambiguous, use
  [Project Context](references/project.md).
- Start/resume/status: read maker://status, or call maker_status_lite when resources are unavailable,
  to obtain verified target_dir and same-version runnable `cli_entry`. Reuse current task evidence;
  do not repeat status for every edit. Status is read-only.
- CLI-first for local & canvas workflows: run `<cli_entry> ... --target-dir <PROJECT> --json` (or `cli_argv`)
  for workbench (`console open`), canvas (`canvas templates|capabilities|pages|inspect|...`),
  local preview (`preview start|run|refresh|logs|check|validate|stop`), UI editor (`ui`), `project-check`,
  `doctor`, `image`, `git`, and setup (`init`/`login`/`upgrade`). Never invoke unversioned npx or stale
  PATH binaries. Run `<cli_entry> --help` for full CLI discovery.
  Keep submit/remote build (`maker_build_current_directory`), remote assets, ads, test QR, player
  feedback, and `.meta` UUID generation on MCP tools.
- Reuse the active distribution's CLI and exposed tool schemas/next_action; do not reimplement
  authentication or APIs. When bundled, follow taptap-maker-plugin-lifecycle for plugin setup;
  initialize with --skip-mcp-install and update through the active plugin's marketplace.
- Local preview/tests never authorize commit, push or remote build. Follow `workflow_preferences`
  (`maker_workflow_preferences` to update): for ambiguous verify/preview/build, ask once with 3
  options when `build_preview=unset`, else follow `local_preview` (`maker_local_preview`) or
  `remote_build`. Explicit submit/push/remote-build/QR requests pass through. Respect
  `canvas_creation` (`canvas`) and `ui_workflow` (`workbench_ui`) unless overridden this turn.
- Do not infer or set a service environment from preview, build, test, or local-development intent.
  Do not add environment parameters to Maker calls or user MCP config.
- Preserve user files, project identity and secrets. Do not put PAT directly in argv or logs.
  Never blindly retry an unknown remote mutation or paid operation; inspect its existing result.
- Always explain the next irreversible step before taking it. Explain results briefly: process
  launch is not gameplay success, and successful push is not successful build. Missing evidence
  is unknown, not PASS.

## Main Intent Table

| Current task                                              | Read / use                                                                                                                                                                    |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SVG Editor / SG 编辑器 / 生成 SVG / 修这张画板 / 再做一版 | [SVG canvas collaboration](references/svg-editor.md). Resolve the live canvas, then follow the create, repair, or comparison workflow.                                        |
| initialize / clone / create / login recovery              | [Initialization Workflow](references/initialize.md); taptap-maker init, --create only for explicit new-project intent.                                                        |
| status / workspace selection / resume after upgrade       | [Project Context](references/project.md); maker://status or maker_status_lite.                                                                                                |
| missing/outdated AI dev kit                               | [AI Dev Kit Preparation](references/dev-kit.md); existing dev-kit update workflow.                                                                                            |
| open workbench / 打开制造工作台 / 打开make mcp控制台      | [Local Workbench (制造工作台)](references/console.md); CLI `console open --json` first; fallback `maker_open_workbench` if shell unavailable or `no_open=true`.               |
| selected UI motion / LuaTween / 选用交给 AI               | [LuaTween UI Integration](references/ui-motion.md); reuse the selected effect and its Lua library in the user's game.                                                         |
| canvas / UI拆分 / 图片设计 / 视频设计 / templates / 画布  | [Canvas Capability Guide](references/canvas.md); CLI `canvas templates/capabilities/pages/inspect`; wake canvas via `console open --page canvas --wait-canvas --auto --json`. |
| canvas video / first-last frames / 首尾帧视频             | [Canvas Video](references/canvas-video.md); inspect mode and blockers before editing references or running.                                                                   |
| local preview / refresh / stop / preview task iteration   | [Local Window Preview](references/preview.md); CLI preview, never remote build.                                                                                               |
| user points out a UI problem in an active Web game       | [Edit UI in the running game](references/preview.md#edit-ui-in-the-running-web-game). Inspect the actual frame, edit the matched source, verify the same tab.                  |
| runtime tests / screenshot acceptance / run-lua-validate  | [Local Validation](references/validation.md); Maker preview validate adapter and the project's run-lua-validate Skill.                                                        |
| Windows preview launch failure                            | [Windows Preview Diagnostics](references/preview-windows.md); collect evidence before environment changes.                                                                    |
| create or push a named Git branch only                    | Use Git for the requested branch. See [Maker Git Workflow Policy](references/git.md).                                                                                         |
| submit / push / remote build / pull / conflicts           | [Maker Git Workflow Policy](references/git.md); maker_build_current_directory for submit/build, CLI git sync for pull.                                                        |
| image / video / audio / 3D / ads / test QR / feedback     | [Maker Creative Asset Tool Policy](references/assets.md); follow exposed tools and their confirmation gates.                                                                  |
| MCP unavailable / missing tools / proxy failure           | [MCP Diagnostics](references/diagnostics.md); diagnose first, obtain consent before reporting.                                                                                |
| generic code validation / tests / lint                    | Use the relevant local check; load the validation workflow only if Runtime evidence is needed. No automatic remote build.                                                     |
| package/plugin update                                     | Use the active distribution's update-taptap-mcp Skill; keep the existing session usable.                                                                                      |
