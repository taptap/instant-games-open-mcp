---
name: taptap-maker-svg-canvas
description: Route Maker requests such as 生成 SVG、用 SVG Editor / SG 编辑器画、修这张画板、基于这张再做一版 to the currently open SVG canvas. Resolve live context and use reserve, repair or linked comparison through the exposed Maker MCP or matching local CLI.
---

Read [Maker SVG Canvas collaboration](../../../skills/taptap-maker-local/references/svg-editor.md) before starting the artwork. Read the relevant `docs/MAKER_SVG_EDITOR.md` section for CLI/MCP parameters and use the verified console scope.

1. For a first draft, reserve a board, create a standard SVG from the reference, then fill the same board using `nextAction`. Explicit import is for existing files. Use `failAction` or `cancelAction` when applicable.
2. For an existing board, inspect `workflowHint` and `inspect(include_geometry=true)` before editing. Use the returned CTM and anchors for `set_pivots`, and preview hierarchy changes with `reparent_layer(dry_run=true)`. After the user approves the base art, set `freeze_base: true` (CLI `--freeze-base=true`). Update animation on the same board by sending only the complete Spec with edited `spec.timeline.tracks`; omit SVG content. V2 has five track kinds and 11 properties. Start with rigid `pose`, `visibility`, and `opacity`.
3. Use `patch_layer` for local art changes. For major perspective, style, or topology changes, create a linked reserve for comparison. On `409 BASE_FROZEN`, follow the suggested track or micro-edit tools. Only use `allow_frozen_base_overwrite: true` with explicit user approval for a full replacement and after beginning a repair on that node. After a micro-edit reports `baseFrozenDrift`, verify the rest and extreme frames before asking the user to resynchronize the frozen base.
4. Preview single-board animation and controls in native review. Use iframe for an explicit request or a specific runtime requirement that native review and composition cannot express. Deliver UrhoX animation via `export_urhox_sprite` and Web standalone animation via `bake(profile='web-css')`.
5. For raster image and video cards on the same canvas, read `pendingImageJobs`, `pendingVideoJobs`, `activeAgents`, and `pluginVersions` from `context` / `inspect`. Use `reserve_image` + `push_image` for images (`file_path` or `data_base64`, <=12 MiB) and `reserve_video` + `push_video` for external video providers such as Mivo (`file_path`, HTTPS `source_url`, or `data_base64`, MP4/WebM/MOV <=120 MiB). Use `fail_image`/`fail_video` to record failure and `cancel_image`/`cancel_video` to stop local waiting only. These actions only mutate local canvas files; confirm any paid external generation separately and never silently replay unknown outcomes.
6. Use `snapshot_diff` (CLI `svg snapshot-diff`) for multi-frame or before/after visual checks (up to 8 timestamps + normalized `crop` + optional `push_as_image_card`) instead of ad-hoc screenshot scripts, and use `svg plugin watch` when iterating on iframe plugins for automatic versioned hot-reload.

Read `pendingReviews` before editing a reviewed board. For a `timelineTarget`, read the same board with `inspect(include_geometry=true)`, then send the complete Spec with only the selected tracks changed via `push(node_id, spec, review_id)` and a short `summary` (if `timelineTarget.animationId` is present, edit that clip inside `spec.timeline.animations[]` rather than overwriting unrelated clips). Omit SVG content. Default reviews prefer in-place micro-edits (`patch_layer` / `set_pivots` / `update`); only create a linked branch reservation when explicitly requested. Completion moves the review to `revised` for the user's approval. Use `asset_kind` / `--asset-kind`, the reserve `qualityChecklist`, and the completion `verifyAction`. Fully draw hidden moving parts, group in paint order, overlap joints, inspect resting and extreme frames, and keep motion and UI inside the composition's safe area.

## 画板权威源与插件验收

- **零副本**。插件从绑定画板读取 SVG 和 Spec，禁止内联美术或手绘回退。
- **缺则明报**。缺板、缺片段或缺宿主能力时，在舞台明确显示缺项。
- **同源实测**。在唯一正式控制台，用相同片段、时刻和控件值比较原生与插件帧，并验证编辑后的实时同步。
- **不动原稿骨架**。规范对齐时保留已定型的图层 ID、层级、变换和动作结构。

读取 `taptap-maker svg capabilities --json` 中的 `boardContracts` 获取四类标准预设。大窗需要回写时，由宿主明确展示目标与变更并确认，记录落在画板权威源。
