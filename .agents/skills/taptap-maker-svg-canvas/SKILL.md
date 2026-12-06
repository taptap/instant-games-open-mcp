---
name: taptap-maker-svg-canvas
description: Route Maker requests such as 生成 SVG、用 SVG Editor / SG 编辑器画、修这张画板、基于这张再做一版 to the currently open SVG canvas. Resolve live context and use reserve, repair or linked comparison through the exposed Maker MCP or matching local CLI.
---

Read [Maker SVG Canvas collaboration](../../../skills/taptap-maker-local/references/svg-editor.md) before starting the artwork. Read the relevant `docs/MAKER_SVG_EDITOR.md` section for CLI/MCP parameters and use the verified console scope.

Reserve a new board before authoring. Begin a repair on the existing board before replacing its SVG. Follow the structured `nextAction` receipt, or use `failAction` / `cancelAction` when work stops. Explicit import is for existing SVGs. Use the board's native review panel for single-board animation and controls. Use iframe for an explicit request or a specific runtime requirement that native review and composition cannot express.

Read `pendingReviews` before editing a reviewed board. Follow the open review's `nextAction` with `review_id` / `--review-id`. Branch reservations link to the original. Completion moves the review to `revised` for the user's approval. Use `asset_kind` / `--asset-kind`, the reserve `qualityChecklist`, and the completion `verifyAction`. Fully draw hidden moving parts, group in paint order, overlap joints, inspect resting and extreme frames, and keep motion and UI inside the composition's safe area.
