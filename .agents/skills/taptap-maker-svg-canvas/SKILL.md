---
name: taptap-maker-svg-canvas
description: Route Maker requests such as 生成 SVG、用 SVG Editor / SG 编辑器画、修这张画板、基于这张再做一版 to the currently open SVG canvas. Resolve live context and use reserve, repair or linked comparison through the exposed Maker MCP or matching local CLI.
---

Read [Maker SVG Canvas collaboration](../../../skills/taptap-maker-local/references/svg-editor.md) before starting the artwork. Read the relevant `docs/MAKER_SVG_EDITOR.md` section for CLI/MCP parameters and use the verified console scope.

1. For a first draft, reserve a board, create a standard SVG from the reference, then fill the same board using `nextAction`. Explicit import is for existing files. Use `failAction` or `cancelAction` when applicable.
2. For an existing board, inspect `workflowHint` and `inspect(include_geometry=true)` before editing. Use the returned CTM and anchors for `set_pivots`, and preview hierarchy changes with `reparent_layer(dry_run=true)`. After the user approves the base art, set `freeze_base: true` (CLI `--freeze-base=true`). Update animation on the same board by sending only the complete Spec with edited `spec.timeline.tracks`; omit SVG content. V2 has five track kinds and 11 properties. Start with rigid `pose`, `visibility`, and `opacity`.
3. Use `patch_layer` for local art changes. For major perspective, style, or topology changes, create a linked reserve for comparison. On `409 BASE_FROZEN`, follow the suggested track or micro-edit tools. Only use `allow_frozen_base_overwrite: true` with explicit user approval for a full replacement and after beginning a repair on that node. After a micro-edit reports `baseFrozenDrift`, verify the rest and extreme frames before asking the user to resynchronize the frozen base.
4. Preview single-board animation and controls in native review. Use iframe for an explicit request or a specific runtime requirement that native review and composition cannot express. Deliver UrhoX animation via `export_urhox_sprite` and Web standalone animation via `bake(profile='web-css')`.

Read `pendingReviews` before editing a reviewed board. Follow the open review's `nextAction` with `review_id` / `--review-id`. Branch reservations link to the original. Completion moves the review to `revised` for the user's approval. Use `asset_kind` / `--asset-kind`, the reserve `qualityChecklist`, and the completion `verifyAction`. Fully draw hidden moving parts, group in paint order, overlap joints, inspect resting and extreme frames, and keep motion and UI inside the composition's safe area.
