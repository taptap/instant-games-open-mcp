/**
 * Concise Maker capability index shared by MCP initialization and project policy generation.
 */
function formatMakerCapabilityRoutingIndex(options: { includeFeedback: boolean }): string {
  return [
    'TapTap Maker routing index:',
    '- Status: maker://status (fallback maker_status_lite) -> target_dir, cli_argv/cli_entry & workflow_preferences.',
    '- CLI-first for local & canvas workflows: `<cli_entry> ... --target-dir <project> --json` (`--help` for all; no stale PATH/npx).',
    '- 打开制造工作台/打开make mcp控制台: active distribution CLI `console open --target-dir <project> [--page overview|canvas|ui-editor] --json`; no web search; fallback `maker_open_workbench` (`no_open=true`).',
    '- Canvas (UI拆分/图片/视频/动画/角色/道具/3D): CLI `canvas capabilities`, `canvas templates`, `--input-file`; wake `console open --page canvas --wait-canvas --auto` (or `maker_open_workbench`); canvas.md & canvas-video.md.',
    '- Local preview: CLI-first `preview --target-dir` / `maker_local_preview` (no commit/remote build; --player, --web, preview ui).',
    '- User describes a UI problem in a running Web game: use `preview ui tree` in the verified project, edit the matched source with the normal project tools, and verify the saved revision in the same tab. See taptap-maker-local → preview.',
    '  Requested preview iteration only: status, refresh live edits. Never revive stopped sessions.',
    '  run-lua-validate: preview validate via taptap-maker-local (--network for server).',
    '- More CLI: `ui`, `settings`, `project-check`, `doctor`, `image`, `git`, `init`, `login`, `upgrade`.',
    '- Build/submit/push (MCP-only; do NOT substitute CLI `build`/`qrcode`): maker_build_current_directory.',
    '- Ads: read maker://ads-integration-guide before any ad-related work.',
    options.includeFeedback
      ? "- Tap flows: test QR -> generate_test_qrcode; current Maker game's online player feedback (bugs, real-device game logs, screenshots), or server/Lua logs for a specified game session -> get_debug_feedbacks only when exposed by the current Maker tool list."
      : '- Tap flows: test QR -> generate_test_qrcode.',
    '- Assets: image, video, music, sound-effect, voice, 3D tools when exposed.',
    '- 游戏UI/设计稿/拼装: maker-ui-workflow (path in status). Bbox: maker-ui-bbox-workflow. Lua UI转JSON: lua-ui-to-json.',
    '- UI 动效/LuaTween/选用交给 AI: taptap-maker-local → LuaTween UI Integration link; original Lua, not JS easing.',
    '- Resource .meta/UUID: generate_resource_meta; never invent UUIDs.',
    "- MCP/proxy infrastructure failure: diagnose, ask once for user consent, run active client's exact Maker command/args with `mcp report`; never use an unversioned npm package. Do not report expected project or business errors.",
    'Read matched references only. Follow schema and next_action.',
  ]
    .filter(Boolean)
    .join('\n');
}

export const MAKER_CAPABILITY_ROUTING_INDEX = formatMakerCapabilityRoutingIndex({
  includeFeedback: true,
});

export const MAKER_PROJECT_POLICY_ROUTING_INDEX = formatMakerCapabilityRoutingIndex({
  includeFeedback: false,
});
