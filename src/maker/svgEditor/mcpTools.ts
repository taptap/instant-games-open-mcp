import fs from 'node:fs';
import path from 'node:path';
import { identifyMakerProject } from '../server/identify.js';
import { getMakerHome } from '../storage.js';
import { svgEditorContext } from '../console/cli.js';
import type { SvgAssetSpec } from './controls.js';
import { SvgCanvasFiles } from './files.js';
import { PARTICLE_LIMITS, SVG_PARTICLE_RUNTIME_PATH } from './particleContract.js';
import { exportArtboardParticlePackage } from './urhoxParticleExport.js';
import { SVG_IMAGE_OPERATIONS, SVG_IMAGE_PROVIDERS } from './imageContract.js';
import { pendingImageJobs, summarizeActiveAgents } from './imageMedia.js';
import { downloadRemoteVideo } from './videoMedia.js';
import type { SvgVideoMode, SvgVideoProviderKind } from './videoContract.js';
import { getDesignSystemManifest } from '../designSystem/index.js';
import type { ReparentLayerRequest, SetPivotEdit } from './tracksContract.js';
import { TIMELINE_TRACKS_CAPABILITY, TRACK_LIMITS } from './tracksContract.js';
import { branchReviewLabel, pendingReviewSummaries, reviewText } from './reviews.js';
import {
  buildArtboardWorkflowHint,
  SVG_BOARD_CONTRACT_PRESETS,
  SVG_BOARD_SOURCE_RULES,
  svgCompletionGuidance,
  svgQualityChecklist,
} from './workflowGuidance.js';
import { MAKER_SVG_HOST_CAPABILITIES, MAKER_SVG_PLUGIN_PROTOCOL } from './pluginProtocol.js';
import {
  SVG_EDGE_SIDES,
  SVG_ASSET_KINDS,
  SVG_REPAIR_PHASES,
  SvgStoreError,
  type SvgArtboardNode,
  type SvgCanvasDocument,
  type SvgEdgeSide,
  type SvgWorldRect,
} from './model.js';
import { renderSvgSnapshot, type SvgRenderOptions } from './render.js';
import { inspectSvgGeometryAnchors, MAX_SVG_BYTES } from './svgInfo.js';
import type { BakeSvgOptions, UrhoXSpriteExportOptions } from './tracksContract.js';

export type MakerSvgCanvasAction =
  | 'capabilities'
  | 'list'
  | 'context'
  | 'selection'
  | 'inspect'
  | 'patch_layer'
  | 'set_pivots'
  | 'reparent_layer'
  | 'push'
  | 'render'
  | 'snapshot_diff'
  | 'bake'
  | 'export_urhox_sprite'
  | 'export_particle'
  | 'link'
  | 'unlink'
  | 'lock'
  | 'delete';

export const MAKER_SVG_CANVAS_TOOL = {
  name: 'maker_svg_canvas' as const,
  description:
    'Inspect, edit, link, lock, and render local Maker SVG Editor canvases without spawning shell CLI commands. ' +
    'Use this tool for SVG Editor / SG Editor requests to draw, fix this artboard, or make a comparison version. Start with action="context" to verify the currently open canvas and live selection for the confirmed project or standalone scope. selection is the saved selection only. ' +
    'Always pass the confirmed canvas_id on writes and the existing node_id for repair. Pass target_dir for a bound Maker project or omit it only for standalone storage. If context has no unique matching view, use a verified explicit canvas URL or ask when targets conflict. ' +
    'For external image work use reserve_image, then push_image with the returned item_id and attempt_id plus file_path or data_base64. These actions mutate only local canvas files and never submit a paid task. Discover pendingImageJobs in context or inspect. Confirm paid work with the external provider separately. fail_image records a failed slot; cancel_image only stops local waiting. ' +
    'For external video work (e.g. Mivo or another MCP video tool) use reserve_video, then push_video with item_id, attempt_id and file_path, HTTPS source_url, or data_base64 (MP4/WebM/MOV, <=120 MiB). Discover pendingVideoJobs in context or inspect; fail_video records failure and cancel_video stops local waiting without canceling paid remote tasks. ' +
    'Before creating a new SVG, push with generation="reserve", title and the confirmed canvas_id. Follow nextAction to fill the reserved node, or cancelAction if generation is cancelled or fails. Direct new SVG content requires a reservation (PLACEHOLDER_REQUIRED). Use source="import" only for an existing SVG, or pass its project assets/ path. Reserving a board starts no generation job. ' +
    'Before replacing SVG content on an existing board, inspect it and push with repair="begin" and base_content_hash. An optional summary describes the repair on the board. Follow nextAction to complete on the same node, or failAction/cancelAction to keep the current art. Direct replacement returns REPAIR_BEGIN_REQUIRED. Title, lock and spec-only edits do not require a repair. Create a linked reservation using link_from only for explicit branching or comparison. ' +
    'Context and inspect report pendingReviews. For a timelineTarget, inspect geometry and submit only the updated Spec with review_id on the same node. If timelineTarget.animationId is present, edit the selected tracks on that clip. Other reviews follow their nextAction. A branch reservation connects to the original automatically. Completion marks the review revised for human approval. Pass asset_kind on generation reserve for a qualityChecklist; follow verifyAction after completion. ' +
    'Inspect one artboard with include_geometry for compact rest-pose anchors. Use set_pivots for atomically editing local/root pivots and reparent_layer for guarded parent changes. Preview parent changes with dry_run. Supply expected_revision and base_content_hash to reject stale edits. ' +
    'Follow workflowHint. After art approval, set freeze_base=true. Animate an existing board with a spec-only push, and use patch_layer for local art edits. Replacing frozen SVG bytes returns BASE_FROZEN. Use a linked branch for substantial redraws, or enable allow_frozen_base_overwrite only with explicit user confirmation. ' +
    'Side effects & safety: push, patch_layer, link, unlink, lock, and delete modify local canvas files (pass optional expected_revision to enforce optimistic concurrency); locked artboards are rejected unless force=true or action="lock" with locked=false; action="render" writes a PNG file at out_path, refuses symlinks, and refuses overwriting existing files unless overwrite=true. ' +
    'Bake an existing artboard to a self-contained web-css SVG or evaluate the conservative urhox-svg profile. export_urhox_sprite writes a UI.Sprite atlas into a confirmed project asset_dir and uses the official .meta generator by default. Existing outputs require explicit overwrite. ' +
    'export_particle writes Cascade v2 effects, transparent PNG textures, materials, and missing default shaders for a completed artboard in a confirmed project. Pass target_dir, canvas_id, node_id and asset_dir under assets/. Metadata generation requires Maker Python. On TARGET_EXISTS, choose a new asset_dir or obtain explicit user confirmation before setting overwrite=true. ' +
    'Use snapshot_diff on a confirmed canvas and artboard to render up to eight timestamps as a local PNG contact sheet, optionally with a second artboard and the same normalized crop. Supply push_as_image_card only when requested to append an image card. If the output already exists, choose a new PNG path. ' +
    'Failure recovery: on REVISION_CONFLICT, re-read via action="inspect" and retry with the latest revision; on ARTBOARD_LOCKED, confirm with the user before unlocking or using force=true.',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['action'],
    properties: {
      action: {
        type: 'string',
        enum: [
          'capabilities',
          'list',
          'context',
          'selection',
          'inspect',
          'patch_layer',
          'set_pivots',
          'reparent_layer',
          'push',
          'reserve_image',
          'push_image',
          'fail_image',
          'cancel_image',
          'reserve_video',
          'push_video',
          'fail_video',
          'cancel_video',
          'render',
          'snapshot_diff',
          'bake',
          'export_urhox_sprite',
          'export_particle',
          'link',
          'unlink',
          'lock',
          'delete',
        ],
        description: 'Operation to perform on the local SVG canvas store.',
      },
      target_dir: {
        type: 'string',
        description:
          'Optional bound Maker project root directory (.maker/svg-canvases). Omit to use standalone SVG canvas storage (~/.taptap-maker/svg-canvases).',
      },
      canvas_id: {
        type: 'string',
        description: 'Canvas UUID. Required for canvas-scoped actions.',
      },
      node_id: {
        type: 'string',
        description:
          'Artboard UUID. Required for patch_layer, lock, delete, render, snapshot_diff, and updating an existing artboard via push.',
      },
      compare_node_id: {
        type: 'string',
        description:
          'Optional second artboard UUID in the same canvas, rendered on the second row of snapshot_diff.',
      },
      times_ms: {
        type: 'array',
        minItems: 1,
        maxItems: 8,
        items: { type: 'number', minimum: 0, maximum: 3600000 },
        description: 'snapshot_diff animation times in column order, default [0].',
      },
      crop: {
        type: 'object',
        additionalProperties: false,
        required: ['x', 'y', 'width', 'height'],
        properties: {
          x: { type: 'number', minimum: 0, maximum: 1 },
          y: { type: 'number', minimum: 0, maximum: 1 },
          width: { type: 'number', exclusiveMinimum: 0, maximum: 1 },
          height: { type: 'number', exclusiveMinimum: 0, maximum: 1 },
        },
        description: 'Normalized crop rectangle inside each full artboard for snapshot_diff.',
      },
      output_path: {
        type: 'string',
        description:
          'Optional new PNG path under the confirmed project or system temp directory for snapshot_diff. Defaults to a unique temporary path.',
      },
      push_as_image_card: {
        type: 'boolean',
        description:
          'Append the generated snapshot_diff sheet as an image card to the confirmed canvas and return the item.',
      },
      expected_revision: {
        type: 'integer',
        minimum: 1,
        description:
          'Optional optimistic-concurrency revision guard. When provided, mutations reject with REVISION_CONFLICT if the canvas changed.',
      },
      include_svg: {
        type: 'boolean',
        description: 'For action="inspect" with node_id: include raw SVG text in the response.',
      },
      include_geometry: {
        type: 'boolean',
        description: 'Return rest-pose anchors for the inspected node.',
      },
      layer_ids: {
        type: 'array',
        maxItems: 240,
        items: { type: 'string' },
        description: 'Filter geometry by layer id or scoped id.',
      },
      neighbors: {
        type: 'boolean',
        description: 'Include immediately adjacent named layers in a geometry query.',
      },
      max_depth: {
        type: 'integer',
        minimum: 0,
        maximum: 128,
        description: 'Maximum geometry hierarchy depth from the SVG root.',
      },
      geometry: {
        type: 'boolean',
        description: 'Return the patched layer and neighboring anchors.',
      },
      edits: {
        type: 'array',
        minItems: 1,
        maxItems: 240,
        description: 'Atomic pivot changes for set_pivots.',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['layerId', 'point'],
          properties: {
            layerId: { type: 'string' },
            point: {
              oneOf: [
                { type: 'null' },
                { type: 'array', minItems: 2, maxItems: 2, items: { type: 'number' } },
              ],
            },
            space: { type: 'string', enum: ['local', 'root'] },
          },
        },
      },
      parent_id: { type: 'string', description: 'New parent group; mutually exclusive with wrap.' },
      wrap: {
        type: 'object',
        additionalProperties: false,
        required: ['id'],
        description: 'Wrap the target and optional contiguous siblings in a new group.',
        properties: {
          id: { type: 'string' },
          label: { type: 'string' },
          siblings: { type: 'array', maxItems: 240, items: { type: 'string' } },
        },
      },
      before_id: { type: 'string', description: 'Insert before this child of parent_id.' },
      after_id: { type: 'string', description: 'Insert after this child of parent_id.' },
      dry_run: { type: 'boolean', description: 'Preview a parent change without writing.' },
      allow_order_change: {
        type: 'boolean',
        description: 'Explicitly allow draw-order changes when moving the layer.',
      },
      frame_id: {
        type: 'string',
        description: 'For action="inspect": filter canvas contents to a specific Frame item ID.',
      },
      selected_only: {
        type: 'boolean',
        description:
          'For action="inspect": restrict returned artboards/items to the currently saved canvas selection (returns empty lists if nothing is selected).',
      },
      viewport: {
        type: 'object',
        additionalProperties: false,
        required: ['x', 'y', 'width', 'height'],
        description:
          'For action="inspect": world-space rectangle filter (combines with frame_id via intersection).',
        properties: {
          x: { type: 'number' },
          y: { type: 'number' },
          width: { type: 'number' },
          height: { type: 'number' },
        },
      },
      title: {
        type: 'string',
        description: 'Artboard title (for push).',
      },
      generation: {
        type: 'string',
        enum: ['reserve', 'complete', 'cancel'],
        description:
          'For push. Reserve without SVG or node_id before generating. Complete with node_id and SVG, or cancel with node_id only. Completing and cancelling require a pending, unlocked artboard.',
      },
      repair: {
        type: 'string',
        enum: SVG_REPAIR_PHASES,
        description:
          'Push to an existing board. Begin with base_content_hash and no SVG; complete with task_id and SVG; cancel or fail with task_id and no SVG. The old SVG remains visible until completion.',
      },
      task_id: {
        type: 'string',
        description:
          'Task ID returned in node.repairTask.id when beginning the same artboard repair.',
      },
      base_content_hash: {
        type: 'string',
        description:
          'SHA-256 from inspect. Required to begin a repair and to complete after incorporating a concurrent layer patch.',
      },
      freeze_base: {
        type: 'boolean',
        description:
          'Push to an existing board. True freezes or synchronizes the current SVG hash after user approval; false clears the frozen baseline.',
      },
      allow_frozen_base_overwrite: {
        type: 'boolean',
        description:
          'Push only. Allow full replacement of frozen SVG bytes only after explicit user confirmation. Existing repair, lock and revision guards still apply.',
      },
      summary: {
        type: 'string',
        description:
          'Visible description for repair begin or patch_layer (80 characters), or review completion including a Spec-only push (120 characters).',
      },
      review_id: {
        type: 'string',
        description:
          'The review stamp item ID from pendingReviews. For a timelineTarget, push Spec only to the existing node to mark the review revised. Also used for branch and repair workflows.',
      },
      asset_kind: {
        type: 'string',
        enum: SVG_ASSET_KINDS,
        description:
          'Asset kind for generation reserve. Defaults to general for the quality checklist.',
      },
      source: {
        type: 'string',
        enum: ['import'],
        description:
          'Only for importing existing SVG content into a new board. New generation must reserve first.',
      },
      svg_content: {
        type: 'string',
        description: 'Inline SVG XML content (for push). Mutually exclusive with file_path.',
      },
      file_path: {
        type: 'string',
        description: 'Absolute path to a local SVG for push or a raster image for push_image.',
      },
      item_id: {
        type: 'string',
        description: 'Existing image slot ID for completion, failure or local cancellation.',
      },
      data_base64: {
        type: 'string',
        description: 'Raster image bytes encoded as Base64 for push_image. Use with mime_type.',
      },
      mime_type: {
        type: 'string',
        enum: [
          'image/png',
          'image/jpeg',
          'image/webp',
          'image/gif',
          'video/mp4',
          'video/webm',
          'video/quicktime',
        ],
        description: 'Media type of data_base64.',
      },
      source_url: {
        type: 'string',
        description:
          'HTTPS video URL to download safely into the canvas for push_video (e.g. from Mivo).',
      },
      mode: {
        type: 'string',
        enum: ['text_to_video', 'first_frame', 'first_last_frame', 'multi_modal_reference'],
        description: 'Video generation input mode for reserve_video.',
      },
      duration_sec: {
        type: 'number',
        description: 'Video duration in seconds for reserve_video or push_video.',
      },
      resolution: {
        type: 'string',
        description: 'Video resolution such as 480p or 720p.',
      },
      external_source: {
        type: 'string',
        description:
          'Optional external MCP/provider tag (for example "mivo") recorded on video cards.',
      },
      name: { type: 'string', description: 'Image card name.' },
      prompt: { type: 'string', description: 'Image task brief.' },
      negative_prompt: { type: 'string', description: 'Optional negative image prompt.' },
      provider: {
        type: 'string',
        enum: [...SVG_IMAGE_PROVIDERS],
        description: 'Image task source. Metadata only; MCP does not invoke a provider.',
      },
      model: { type: 'string', description: 'Image model identifier for task metadata.' },
      aspect_ratio: { type: 'string', description: 'Image proportions, for example 16:9.' },
      operation: {
        type: 'string',
        enum: [...SVG_IMAGE_OPERATIONS],
        description: 'Image task operation.',
      },
      source_item_id: {
        type: 'string',
        description: 'Source artboard or item in the same canvas.',
      },
      reference_item_ids: {
        type: 'array',
        items: { type: 'string' },
        description: 'Ordered ready image card IDs to snapshot when reserving an image slot.',
      },
      link_refs: {
        type: 'boolean',
        description: 'Create ordered reference edges from the snapshotted image cards.',
      },
      quality: { type: 'string', description: 'Image quality recorded with the reservation.' },
      target_size: {
        type: 'string',
        description: 'Target image size recorded with the reservation.',
      },
      agent_id: { type: 'string', description: 'Collaborator label for the generating card.' },
      mask_bbox: {
        type: 'object',
        additionalProperties: false,
        required: ['x', 'y', 'width', 'height'],
        properties: {
          x: { type: 'number' },
          y: { type: 'number' },
          width: { type: 'number' },
          height: { type: 'number' },
        },
        description: 'Optional source-image pixel bounds for the edit.',
      },
      attempt_id: {
        type: 'string',
        description:
          'Attempt identity from the image reserve receipt. Supply it when completing or failing an existing slot.',
      },
      error: { type: 'string', description: 'Short, sanitized failure summary for an image slot.' },
      spec: {
        type: 'object',
        description:
          'Declarative SvgAssetSpec JSON for push. Default for same-artboard visibility, expressions, hair sway, gaze sliders, blinking and timeline clips. Review these in the native panel. Use compose for declarative groups and reserve iframe for an explicit request or a concrete runtime gap.',
      },
      x: { type: 'number', description: 'Optional world X coordinate (for push create).' },
      y: { type: 'number', description: 'Optional world Y coordinate (for push create).' },
      width: {
        type: 'number',
        description:
          'Optional width in px (for push or render). For snapshot_diff, width per cell, 1–2048, default 320.',
      },
      height: { type: 'number', description: 'Optional height in px (for push or render).' },
      group_id: { type: 'string', description: 'Optional canvas group ID (for push create).' },
      link_from: {
        type: 'object',
        additionalProperties: false,
        required: ['from_id'],
        description:
          'For action="push" creating a new artboard: atomically create a directed canvas edge from an existing node/item in the same revision.',
        properties: {
          from_id: { type: 'string' },
          from_side: { type: 'string', enum: ['left', 'right', 'top', 'bottom'] },
          to_side: { type: 'string', enum: ['left', 'right', 'top', 'bottom'] },
          label: { type: 'string' },
        },
      },
      layer_id: {
        type: 'string',
        description: 'Target layer id or data-orig-id (for action="patch_layer").',
      },
      label: {
        type: ['string', 'null'],
        description: 'Layer data-label value (for patch_layer) or edge label (for link).',
      },
      pivot: {
        type: 'array',
        items: { type: 'number' },
        minItems: 2,
        maxItems: 2,
        description: 'Layer [x, y] pivot coordinates (for patch_layer).',
      },
      clear_pivot: {
        type: 'boolean',
        description: 'Clear data-pivot on the target layer (for patch_layer).',
      },
      transform: {
        type: ['string', 'null'],
        description: 'Layer SVG transform attribute value, or null to clear (for patch_layer).',
      },
      display: {
        type: 'string',
        enum: ['none', 'inline', 'clear'],
        description: 'Layer display mode (for patch_layer).',
      },
      replace_xml: {
        type: 'string',
        description:
          'Single valid SVG element XML replacing a child layer (for patch_layer). Replacing the root SVG requires the full-board update workflow.',
      },
      from_id: {
        type: 'string',
        description: 'Source artboard, canvas item (including frame), or group ID (link / unlink).',
      },
      to_id: {
        type: 'string',
        description: 'Target artboard, canvas item (including frame), or group ID (link / unlink).',
      },
      edge_id: {
        type: 'string',
        description: 'Edge UUID to remove (for unlink).',
      },
      from_side: {
        type: 'string',
        enum: ['left', 'right', 'top', 'bottom'],
        description: 'Optional source anchor side (for link).',
      },
      to_side: {
        type: 'string',
        enum: ['left', 'right', 'top', 'bottom'],
        description: 'Optional target anchor side (for link).',
      },
      locked: {
        type: 'boolean',
        description: 'Lock state (true to lock, false to unlock) for action="lock" or push.',
      },
      force: {
        type: 'boolean',
        description:
          'Override ARTBOARD_LOCKED protection on mutating actions. Only set true after explicit user confirmation.',
      },
      out_path: {
        type: 'string',
        description: 'Output .png file path (required for action="render").',
      },
      overwrite: {
        type: 'boolean',
        description:
          'For action="render": allow overwriting an existing non-symlink PNG at out_path. Defaults to false.',
      },
      profile: {
        type: 'string',
        enum: ['web-css', 'urhox-svg'],
        description: 'SVG bake target profile (for bake).',
      },
      segment_id: {
        type: 'string',
        description: 'Segment to bake; defaults to the artboard default segment.',
      },
      control_values: {
        type: 'object',
        additionalProperties: { type: ['string', 'number', 'boolean'] },
        description: 'Static control state for bake.',
      },
      include_metadata: {
        type: 'boolean',
        description: 'Include Maker metadata in the baked SVG; defaults to true.',
      },
      asset_dir: {
        type: 'string',
        description:
          'Project-relative assets/ directory for export_urhox_sprite or export_particle.',
      },
      effect_ids: {
        type: 'array',
        minItems: 1,
        maxItems: PARTICLE_LIMITS.maxEffects,
        uniqueItems: true,
        items: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,64}$' },
        description: 'Cascade effect IDs to export. Defaults to all declared effects.',
      },
      include_shaders: {
        type: 'boolean',
        description: 'Install missing default particle shaders. Defaults to true.',
      },
      shader_dir: {
        type: 'string',
        description:
          'Project-relative assets/ directory for default particle shaders. Defaults to assets/Shaders/BLGL.',
      },
      segment_ids: {
        type: 'array',
        maxItems: 64,
        items: { type: 'string' },
        description: 'Atlas segment IDs in playback registration order.',
      },
      fps: { type: 'integer', minimum: 1, maximum: 120, description: 'Atlas sampling rate.' },
      padding: {
        type: 'integer',
        minimum: 0,
        maximum: 32,
        description: 'Transparent padding in pixels around each atlas frame.',
      },
      sprite_pivot: {
        type: 'object',
        additionalProperties: false,
        required: ['x', 'y'],
        properties: {
          x: { type: 'number', minimum: 0, maximum: 1 },
          y: { type: 'number', minimum: 0, maximum: 1 },
        },
        description: 'Normalized sourceSize pivot for UI.Sprite.',
      },
      write_meta: {
        type: 'boolean',
        description: 'Use the official UrhoX generator for missing .meta files; defaults to true.',
      },
      zoom: {
        type: 'number',
        minimum: 0.25,
        maximum: 8,
        description: 'Render zoom factor (for action="render").',
      },
      set: {
        type: 'string',
        description: 'Optional control override string, e.g. "state=active" (for action="render").',
      },
      time_ms: {
        type: 'number',
        description: 'Optional animation timestamp in ms (for action="render").',
      },
      transparent: {
        type: 'boolean',
        description:
          'Render with a transparent background, or request transparency when reserving an image slot.',
      },
      background: {
        type: 'string',
        enum: ['transparent', 'checker', 'dark', 'light'],
        description: 'Render backdrop style (for action="render").',
      },
    },
  },
} as const;

export interface MakerSvgCanvasToolResult {
  [key: string]: unknown;
  success: boolean;
  action: string;
  mode?: 'project' | 'standalone';
  storage?: string;
  error?: string;
  code?: string;
  details?: object;
}

const imagePlacementKeys = [
  'action',
  'target_dir',
  'canvas_id',
  'expected_revision',
  'title',
  'name',
  'x',
  'y',
  'width',
  'height',
  'link_from',
  'prompt',
  'negative_prompt',
  'provider',
  'model',
  'aspect_ratio',
  'operation',
  'source_item_id',
  'agent_id',
  'mask_bbox',
];
const ALLOWED_KEYS_BY_ACTION: Record<string, ReadonlySet<string>> = {
  reserve_image: new Set(imagePlacementKeys),
  push_image: new Set([
    ...imagePlacementKeys,
    'item_id',
    'file_path',
    'data_base64',
    'mime_type',
    'attempt_id',
  ]),
  fail_image: new Set([
    'action',
    'target_dir',
    'canvas_id',
    'expected_revision',
    'item_id',
    'attempt_id',
    'error',
  ]),
  cancel_image: new Set([
    'action',
    'target_dir',
    'canvas_id',
    'expected_revision',
    'item_id',
    'attempt_id',
  ]),
  reserve_video: new Set([
    'action',
    'target_dir',
    'canvas_id',
    'expected_revision',
    'name',
    'x',
    'y',
    'width',
    'height',
    'prompt',
    'provider',
    'mode',
    'model',
    'duration_sec',
    'aspect_ratio',
    'resolution',
    'reference_item_ids',
    'external_source',
  ]),
  push_video: new Set([
    'action',
    'target_dir',
    'canvas_id',
    'expected_revision',
    'item_id',
    'attempt_id',
    'file_path',
    'data_base64',
    'source_url',
    'mime_type',
    'name',
    'x',
    'y',
    'width',
    'height',
    'duration_sec',
    'prompt',
    'provider',
    'external_source',
    'reference_item_ids',
  ]),
  fail_video: new Set([
    'action',
    'target_dir',
    'canvas_id',
    'expected_revision',
    'item_id',
    'attempt_id',
    'error',
  ]),
  cancel_video: new Set([
    'action',
    'target_dir',
    'canvas_id',
    'expected_revision',
    'item_id',
    'attempt_id',
  ]),
  capabilities: new Set(['action', 'target_dir']),
  list: new Set(['action', 'target_dir']),
  context: new Set(['action', 'target_dir']),
  selection: new Set(['action', 'target_dir', 'canvas_id']),
  inspect: new Set([
    'action',
    'target_dir',
    'canvas_id',
    'node_id',
    'include_svg',
    'include_geometry',
    'layer_ids',
    'neighbors',
    'max_depth',
    'frame_id',
    'viewport',
    'selected_only',
  ]),
  patch_layer: new Set([
    'action',
    'target_dir',
    'canvas_id',
    'node_id',
    'layer_id',
    'summary',
    'label',
    'pivot',
    'clear_pivot',
    'transform',
    'display',
    'replace_xml',
    'locked',
    'force',
    'expected_revision',
    'base_content_hash',
    'geometry',
  ]),
  set_pivots: new Set([
    'action',
    'target_dir',
    'canvas_id',
    'node_id',
    'edits',
    'expected_revision',
    'base_content_hash',
  ]),
  reparent_layer: new Set([
    'action',
    'target_dir',
    'canvas_id',
    'node_id',
    'layer_id',
    'parent_id',
    'wrap',
    'before_id',
    'after_id',
    'dry_run',
    'allow_order_change',
    'expected_revision',
    'base_content_hash',
  ]),
  push: new Set([
    'action',
    'target_dir',
    'canvas_id',
    'node_id',
    'title',
    'generation',
    'agent_id',
    'review_id',
    'asset_kind',
    'repair',
    'task_id',
    'base_content_hash',
    'summary',
    'source',
    'svg_content',
    'file_path',
    'x',
    'y',
    'width',
    'height',
    'group_id',
    'spec',
    'link_from',
    'freeze_base',
    'allow_frozen_base_overwrite',
    'locked',
    'force',
    'expected_revision',
  ]),
  bake: new Set([
    'action',
    'target_dir',
    'canvas_id',
    'node_id',
    'profile',
    'segment_id',
    'control_values',
    'include_metadata',
  ]),
  export_urhox_sprite: new Set([
    'action',
    'target_dir',
    'canvas_id',
    'node_id',
    'asset_dir',
    'overwrite',
    'segment_ids',
    'fps',
    'width',
    'height',
    'padding',
    'sprite_pivot',
    'write_meta',
    'expected_revision',
  ]),
  export_particle: new Set([
    'action',
    'target_dir',
    'canvas_id',
    'node_id',
    'asset_dir',
    'overwrite',
    'effect_ids',
    'include_shaders',
    'shader_dir',
    'write_meta',
    'expected_revision',
  ]),
  render: new Set([
    'action',
    'target_dir',
    'canvas_id',
    'node_id',
    'out_path',
    'overwrite',
    'time_ms',
    'set',
    'width',
    'height',
    'background',
  ]),
  snapshot_diff: new Set([
    'action',
    'target_dir',
    'canvas_id',
    'node_id',
    'compare_node_id',
    'times_ms',
    'crop',
    'width',
    'output_path',
    'push_as_image_card',
  ]),
  link: new Set([
    'action',
    'target_dir',
    'canvas_id',
    'from_id',
    'to_id',
    'from_side',
    'to_side',
    'label',
    'expected_revision',
  ]),
  unlink: new Set([
    'action',
    'target_dir',
    'canvas_id',
    'edge_id',
    'from_id',
    'to_id',
    'expected_revision',
  ]),
  lock: new Set(['action', 'target_dir', 'canvas_id', 'node_id', 'locked', 'expected_revision']),
  delete: new Set(['action', 'target_dir', 'canvas_id', 'node_id', 'force', 'expected_revision']),
};

function assertPlainArgs(rawArgs: unknown): Record<string, unknown> {
  if (!rawArgs || typeof rawArgs !== 'object' || Array.isArray(rawArgs)) {
    throw new SvgStoreError('参数必须是 JSON 对象。', 400, 'INVALID_ARGS');
  }
  const args = rawArgs as Record<string, unknown>;
  const action = typeof args.action === 'string' ? args.action.trim() : '';
  const allowedForAction = ALLOWED_KEYS_BY_ACTION[action];
  if (!allowedForAction) {
    throw new SvgStoreError(`不支持的 action：${action || '(空)'}`, 400, 'INVALID_ARGS');
  }
  for (const key of Object.keys(args)) {
    if (!allowedForAction.has(key)) {
      throw new SvgStoreError(`action="${action}" 不支持参数：${key}`, 400, 'INVALID_ARGS');
    }
  }
  return args;
}

function requireString(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  if (typeof value !== 'string' || !value.trim()) {
    throw new SvgStoreError(`参数 ${key} 必须为非空字符串。`, 400, 'INVALID_ARGS');
  }
  return value.trim();
}

function optionalString(args: Record<string, unknown>, key: string): string | undefined {
  const value = args[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !value.trim()) {
    throw new SvgStoreError(`参数 ${key} 必须为非空字符串。`, 400, 'INVALID_ARGS');
  }
  return value.trim();
}

function optionalRawString(args: Record<string, unknown>, key: string): string | undefined {
  const value = args[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    throw new SvgStoreError(`参数 ${key} 必须是字符串。`, 400, 'INVALID_ARGS');
  }
  return value;
}

function optionalNullableString(
  args: Record<string, unknown>,
  key: string
): string | null | undefined {
  const value = args[key];
  if (value === undefined || value === null) return value;
  if (typeof value !== 'string') {
    throw new SvgStoreError(`参数 ${key} 必须是字符串或 null。`, 400, 'INVALID_ARGS');
  }
  return value;
}

function optionalBoolean(args: Record<string, unknown>, key: string): boolean | undefined {
  const value = args[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'boolean') {
    throw new SvgStoreError(`参数 ${key} 必须是布尔值。`, 400, 'INVALID_ARGS');
  }
  return value;
}

function optionalNumber(args: Record<string, unknown>, key: string): number | undefined {
  const value = args[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new SvgStoreError(`参数 ${key} 必须是有限数字。`, 400, 'INVALID_ARGS');
  }
  return value;
}

function optionalExpectedRevision(args: Record<string, unknown>): number | undefined {
  const rev = optionalNumber(args, 'expected_revision');
  if (rev !== undefined && (!Number.isSafeInteger(rev) || rev < 1)) {
    throw new SvgStoreError('expected_revision 必须为正整数。', 400, 'INVALID_ARGS');
  }
  return rev;
}

function optionalEdgeSide(args: Record<string, unknown>, key: string): SvgEdgeSide | undefined {
  const value = args[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !SVG_EDGE_SIDES.includes(value as SvgEdgeSide)) {
    throw new SvgStoreError(`参数 ${key} 必须为 left、right、top 或 bottom。`, 400, 'INVALID_ARGS');
  }
  return value as SvgEdgeSide;
}

function readLinkFrom(value: unknown) {
  if (value === undefined) return;
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new SvgStoreError('link_from 必须是对象。', 400, 'INVALID_ARGS');
  const link = value as Record<string, unknown>;
  for (const key of Object.keys(link)) {
    if (!['from_id', 'from_side', 'to_side', 'label'].includes(key))
      throw new SvgStoreError('link_from 包含不支持字段：' + key, 400, 'INVALID_ARGS');
  }
  return {
    fromId: requireString(link, 'from_id'),
    fromSide: optionalEdgeSide(link, 'from_side'),
    toSide: optionalEdgeSide(link, 'to_side'),
    label: optionalString(link, 'label'),
  };
}

function pendingVideoJobs(doc: SvgCanvasDocument) {
  return (doc.items ?? [])
    .filter((item) => item.type === 'video' && item.status === 'generating')
    .map((item) => {
      if (item.type !== 'video') return null;
      const gen = item.generation;
      return {
        itemId: item.id,
        name: item.name,
        provider: gen?.provider ?? 'mcp',
        mode: gen?.mode,
        model: gen?.model,
        durationSec: gen?.durationSec ?? item.durationSec,
        ratio: gen?.ratio,
        resolution: gen?.resolution,
        prompt: gen?.prompt,
        attemptId: gen?.attemptId,
        taskId: gen?.taskId,
        externalSource: gen?.externalSource,
        refs: gen?.refs,
      };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null);
}

function imageCollaboration(doc: SvgCanvasDocument) {
  return {
    activeAgents: summarizeActiveAgents(doc),
    pendingImageJobs: pendingImageJobs(doc),
    pendingVideoJobs: pendingVideoJobs(doc),
    ...(doc.pluginVersions && Object.keys(doc.pluginVersions).length
      ? { pluginVersions: doc.pluginVersions }
      : {}),
  };
}

function createStore(rawArgs: Record<string, unknown>): SvgCanvasFiles {
  if (rawArgs.target_dir !== undefined) {
    const targetDir = requireString(rawArgs, 'target_dir');
    const resolved = path.resolve(targetDir);
    if (!fs.existsSync(resolved) || fs.lstatSync(resolved).isSymbolicLink()) {
      throw new SvgStoreError('target_dir 路径不存在或为符号链接。', 400, 'UNSAFE_PATH');
    }
    const realTarget = fs.realpathSync(resolved);
    const identified = identifyMakerProject({ cwd: realTarget });
    if (!identified.projectRoot) {
      throw new SvgStoreError(
        'target_dir 不是已绑定的 TapTap Maker 项目目录；如需使用独立画布请省略 target_dir。',
        400,
        'PROJECT_NOT_BOUND'
      );
    }
    return new SvgCanvasFiles({ mode: 'project', projectRoot: identified.projectRoot });
  }
  return new SvgCanvasFiles({
    mode: 'standalone',
    baseDir: path.join(getMakerHome(), 'svg-canvases'),
  });
}

function intersectsRect(
  item: { x: number; y: number; width: number; height: number },
  rect: SvgWorldRect
): boolean {
  return (
    item.x < rect.x + rect.width &&
    item.x + item.width > rect.x &&
    item.y < rect.y + rect.height &&
    item.y + item.height > rect.y
  );
}

function filterDocument(
  doc: SvgCanvasDocument,
  options: {
    frameId?: string;
    viewport?: SvgWorldRect;
    selectedOnly?: boolean;
    selectedNodeIds?: ReadonlySet<string>;
    selectedItemIds?: ReadonlySet<string>;
  }
): {
  nodes: SvgArtboardNode[];
  items: NonNullable<SvgCanvasDocument['items']>;
  edges: NonNullable<SvgCanvasDocument['edges']>;
} {
  let frameRect: SvgWorldRect | undefined;
  if (options.frameId) {
    const frame = (doc.items ?? []).find(
      (item) => item.type === 'frame' && item.id === options.frameId
    );
    if (!frame) {
      throw new SvgStoreError(`分区 Frame 不存在：${options.frameId}`, 404, 'FRAME_NOT_FOUND');
    }
    frameRect = { x: frame.x, y: frame.y, width: frame.width, height: frame.height };
  }

  let nodes = doc.nodes;
  let items = doc.items ?? [];
  if (frameRect) {
    nodes = nodes.filter((node) => intersectsRect(node, frameRect));
    items = items.filter((item) => item.id === options.frameId || intersectsRect(item, frameRect));
  }
  if (options.viewport) {
    const vp = options.viewport;
    nodes = nodes.filter((node) => intersectsRect(node, vp));
    items = items.filter((item) => intersectsRect(item, vp));
  }
  if (options.selectedOnly) {
    const allowedNodes = options.selectedNodeIds ?? new Set<string>();
    const allowedItems = options.selectedItemIds ?? new Set<string>();
    nodes = nodes.filter((node) => allowedNodes.has(node.id));
    items = items.filter((item) => allowedItems.has(item.id));
  }
  const visible = [...nodes, ...items];
  const visibleIds = new Set(visible.map(({ id }) => id));
  const filtered = frameRect || options.viewport || options.selectedOnly;
  const memberGroups = new Set(visible.map(({ groupId }) => groupId));
  for (const group of doc.groups ?? []) {
    if (!filtered || memberGroups.has(group.id)) visibleIds.add(group.id);
  }
  const edges = (doc.edges ?? []).filter(
    (edge) => visibleIds.has(edge.fromId) && visibleIds.has(edge.toId)
  );
  return { nodes, items, edges };
}

export async function handleMakerSvgCanvasTool(
  rawInput: Record<string, unknown>
): Promise<MakerSvgCanvasToolResult> {
  const fallbackAction = typeof rawInput?.action === 'string' ? rawInput.action.trim() : '';

  try {
    const rawArgs = assertPlainArgs(rawInput);
    const action = requireString(rawArgs, 'action');
    const store = createStore(rawArgs);
    const meta = { mode: store.mode, storage: store.storageHint() };
    const scope = store.projectRoot ? { target_dir: store.projectRoot } : {};
    const toolAction = (args: Record<string, unknown>, requires?: string) => ({
      tool: MAKER_SVG_CANVAS_TOOL.name,
      arguments: { ...scope, ...args },
      ...(requires ? { requires } : {}),
    });
    const workflowHint = (node: SvgArtboardNode, canvasId: string) =>
      buildArtboardWorkflowHint(node, { canvasId, targetDir: store.projectRoot });
    const reviews = (
      doc: SvgCanvasDocument,
      options?: { targetIds?: ReadonlySet<string>; includeAnnotations?: boolean }
    ) =>
      pendingReviewSummaries(
        doc,
        (review, node) => {
          const args = { action: 'push', canvas_id: doc.id, review_id: review.reviewId };
          if (review.timelineTarget) {
            return toolAction(
              {
                ...args,
                node_id: node.id,
                expected_revision: doc.revision,
                summary: '<简述轨道调整>',
              },
              '先调用 inspect(include_geometry=true)，保留当前 Spec 的其余字段，只编辑 spec.timeline.tracks 后提交完整 Spec。填写 summary，省略 svg_content 和 file_path。'
            );
          }
          return review.mode === 'branch'
            ? toolAction({
                ...args,
                generation: 'reserve',
                title: node.title + ' · ' + branchReviewLabel(review.round),
                link_from: { from_id: node.id, label: branchReviewLabel(review.round) },
                ...(node.assetKind ? { asset_kind: node.assetKind } : {}),
              })
            : toolAction({
                ...args,
                node_id: node.id,
                repair: 'begin',
                base_content_hash: node.contentHash,
                ...(review.comment ? { summary: reviewText(review.comment, 80) } : {}),
              });
        },
        options
      );

    if (action === 'capabilities') {
      return {
        success: true,
        action,
        ...meta,
        particleRuntimeUrl: SVG_PARTICLE_RUNTIME_PATH,
        designSystem: getDesignSystemManifest(),
        actions: [
          'capabilities',
          'list',
          'context',
          'selection',
          'inspect',
          'patch_layer',
          'set_pivots',
          'reparent_layer',
          'push',
          'reserve_image',
          'push_image',
          'fail_image',
          'cancel_image',
          'reserve_video',
          'push_video',
          'fail_video',
          'cancel_video',
          'render',
          'snapshot_diff',
          'bake',
          'export_urhox_sprite',
          'export_particle',
          'link',
          'unlink',
          'lock',
          'delete',
        ],
        features: {
          svgBakeProfiles: ['web-css', 'urhox-svg'],
          urhoxSpriteExport: true,
          urhoxParticleExport: true,
          [TIMELINE_TRACKS_CAPABILITY]: true,
          trackLimits: TRACK_LIMITS,
          recommendedTrackProperties: [
            'transform.pose',
            'appearance.visibility',
            'appearance.opacity',
          ],
          optimisticConcurrency: true,
          lockProtection: true,
          frozenBaseProtection: {
            error: 'BASE_FROZEN',
            freeze: 'freeze_base',
            override: 'allow_frozen_base_overwrite',
          },
          workflowHint: true,
          imageSlots: { providers: ['maker', 'custom', 'mcp', 'local'], localOnly: true },
          atomicLinkFromOnPush: true,
          generationPlaceholder: ['reserve', 'complete', 'cancel'],
          liveCanvasContext: true,
          artboardRepair: SVG_REPAIR_PHASES,
          requiresGenerationReservation: true,
          requiresRepairForContentReplacement: true,
          existingSvgImport: 'source="import" or an existing project assets/ SVG path',
          workflowReceipts: ['nextAction', 'failAction', 'cancelAction'],
          repairSummaryMaxLength: 80,
          reviews: {
            modes: ['in-place', 'branch'],
            automaticStatus: 'revised',
            timelineTarget: true,
          },
          assetKinds: SVG_ASSET_KINDS,
          artboardTags: true,
          qualityReceipts: ['qualityChecklist', 'qualityHints', 'verifyAction'],
          healthDiagnostics: [
            'SVG_HEAVY_BYTES',
            'SVG_HEAVY_DOM',
            'SVG_DUPLICATED_FRAME_ANTIPATTERN',
            'SVG_EXCESSIVE_KEYFRAMES',
            'TIMELINE_DEGENERATE_BEZIER',
          ],
          regionInspect: ['frame_id', 'viewport', 'selected_only'],
          multiHopAssemblyPropagation: true,
          stageBindingIsolation: true,
          renderExclusiveCreateByDefault: true,
        },
        boardContracts: {
          presets: SVG_BOARD_CONTRACT_PRESETS,
          sourceRules: SVG_BOARD_SOURCE_RULES,
        },
        iframe: {
          protocol: MAKER_SVG_PLUGIN_PROTOCOL,
          hostCapabilities: MAKER_SVG_HOST_CAPABILITIES,
          pluginInitCommand: 'taptap-maker svg plugin init --dir <dir>',
          runtime: {
            url: '/api/maker/svg/runtime/svg-board-runtime.js',
            globalName: 'MakerSvgBoardRuntime',
            requestFormat: 'runtime',
            visibleContainerRequired: true,
            methods: [
              'mountBoard',
              'play',
              'pause',
              'seek',
              'advance',
              'selectAnimation',
              'selectSegment',
              'setControls',
              'dispose',
            ],
            lifecycleNote:
              'maker:lifecycle.active reflects foreground visibility; spec.autoPlay only sets initial play state.',
          },
          writeback: {
            anchors: [
              'requestId',
              'nodeId',
              'expectedMutationRevision',
              'expectedContentHash?',
              'anchors',
              'note?',
            ],
            meta: [
              'requestId',
              'nodeId',
              'expectedMutationRevision',
              'expectedContentHash?',
              'patch',
              'note?',
            ],
            metaPatch: ['tags', 'assetKind', 'controlDefaults'],
            result: ['requestId', 'nodeId', 'ok', 'cancelled', 'mutationRevision', 'error'],
            baselineRule:
              'expectedMutationRevision (and optional expectedContentHash) must come from a successful maker:svg-response read in the active modal; re-read on conflict.',
          },
          bindingRule: ['mode', 'assetKinds', 'tags', 'includeNodeIds', 'excludeNodeIds'],
        },
        specContract: {
          defaultReview:
            'Use the same node and native review panel for expressions, light motion and timeline clips. Prefer svg compose for declarative groups. Use iframe for explicit requests or a specific unmet runtime requirement.',
          maxControls: 48,
          timelineUnits: 'ms',
          timelineExample: {
            fps: 60,
            durationMs: 1000,
            defaultSegmentId: 'idle',
            segments: [{ id: 'idle', label: 'Idle', startMs: 0, endMs: 1000, loop: true }],
          } satisfies NonNullable<SvgAssetSpec['timeline']>,
          projectScopeParam: 'target_dir',
          fullCliCommand: 'taptap-maker svg capabilities --json',
        },
      };
    }

    if (action === 'list') {
      const canvases = await store.list();
      return { success: true, action, ...meta, canvases };
    }
    if (action === 'context') {
      const context: Record<string, unknown> = await svgEditorContext(store.projectRoot);
      const active =
        context.status === 'active' && typeof context.canvasId === 'string'
          ? await store.get(context.canvasId, { refreshSvgMeta: false })
          : undefined;
      return {
        success: true,
        action,
        ...meta,
        ...context,
        ...(active
          ? {
              ...scope,
              canvas_id: active.id,
              recommendedScope: { ...scope, canvas_id: active.id },
              selectedNodeIds: Array.isArray(context.selectedNodeIds)
                ? context.selectedNodeIds
                : [],
              ...reviews(active),
              ...imageCollaboration(active),
            }
          : {}),
      };
    }

    const canvasId = requireString(rawArgs, 'canvas_id');

    if (action === 'selection') {
      const selection = await store.getSelection(canvasId);
      return { success: true, action, ...meta, canvasId, selection };
    }

    if (action === 'inspect') {
      const nodeId = optionalString(rawArgs, 'node_id');
      const includeSvg = optionalBoolean(rawArgs, 'include_svg') ?? false;
      const neighbors = optionalBoolean(rawArgs, 'neighbors');
      const maxDepth = optionalNumber(rawArgs, 'max_depth');
      const includeGeometry =
        optionalBoolean(rawArgs, 'include_geometry') === true ||
        rawArgs.layer_ids !== undefined ||
        neighbors === true ||
        maxDepth !== undefined;
      if (includeGeometry && !nodeId)
        throw new SvgStoreError('几何查询需要 node_id。', 400, 'INVALID_ARGS');
      if (nodeId) {
        const snapshot =
          includeSvg || includeGeometry
            ? await store.inspectNodeSnapshot(canvasId, nodeId)
            : undefined;
        const doc = snapshot?.document ?? (await store.get(canvasId));
        const node = snapshot?.node ?? doc.nodes.find((entry) => entry.id === nodeId.toLowerCase());
        if (!node) {
          throw new SvgStoreError('SVG 画板不存在。', 404, 'NOT_FOUND');
        }
        const svg = snapshot?.content.toString('utf8');
        return {
          success: true,
          action,
          ...meta,
          canvasId: doc.id,
          revision: doc.revision,
          node,
          workflowHint: workflowHint(node, doc.id),
          ...imageCollaboration(doc),
          ...reviews(doc, { targetIds: new Set([node.id]), includeAnnotations: true }),
          ...(includeSvg && svg !== undefined ? { svg } : {}),
          ...(includeGeometry && svg !== undefined
            ? {
                geometry: inspectSvgGeometryAnchors(svg, {
                  layerIds: rawArgs.layer_ids as string[] | undefined,
                  neighbors,
                  maxDepth,
                }),
              }
            : {}),
        };
      }

      const frameId = optionalString(rawArgs, 'frame_id');
      const selectedOnly = optionalBoolean(rawArgs, 'selected_only') ?? false;
      let viewport: SvgWorldRect | undefined;
      if (rawArgs.viewport !== undefined) {
        if (
          !rawArgs.viewport ||
          typeof rawArgs.viewport !== 'object' ||
          Array.isArray(rawArgs.viewport)
        ) {
          throw new SvgStoreError('viewport 必须是对象。', 400, 'INVALID_ARGS');
        }
        const vp = rawArgs.viewport as Record<string, unknown>;
        const { x, y, width, height } = vp;
        if (
          typeof x !== 'number' ||
          typeof y !== 'number' ||
          typeof width !== 'number' ||
          typeof height !== 'number' ||
          ![x, y, width, height].every(Number.isFinite) ||
          width <= 0 ||
          height <= 0
        ) {
          throw new SvgStoreError(
            'viewport 必须包含有效的 x/y/width/height。',
            400,
            'INVALID_ARGS'
          );
        }
        viewport = { x, y, width, height };
      }
      const snapshot = selectedOnly ? await store.inspectSelectionSnapshot(canvasId) : undefined;
      const doc = snapshot?.document ?? (await store.get(canvasId));
      const selection = snapshot?.selection;
      const filtered = filterDocument(doc, {
        frameId,
        viewport,
        selectedOnly,
        selectedNodeIds: new Set(selection?.selectedNodeIds ?? []),
        selectedItemIds: new Set(selection?.selectedItemIds ?? []),
      });
      return {
        success: true,
        action,
        ...meta,
        ...imageCollaboration(doc),
        ...reviews(doc, {
          targetIds: new Set(filtered.nodes.map(({ id }) => id)),
          includeAnnotations: true,
        }),
        canvas: {
          id: doc.id,
          title: doc.title,
          revision: doc.revision,
          updatedAt: doc.updatedAt,
          camera: doc.camera,
          nodes: filtered.nodes,
          items: filtered.items,
          edges: filtered.edges,
          groups: doc.groups ?? [],
        },
      };
    }

    const expectedRevision = optionalExpectedRevision(rawArgs);
    if (action === 'reserve_image' || action === 'push_image') {
      const options = {
        expectedRevision,
        title: optionalString(rawArgs, 'title'),
        name: optionalString(rawArgs, 'name'),
        x: optionalNumber(rawArgs, 'x'),
        y: optionalNumber(rawArgs, 'y'),
        width: optionalNumber(rawArgs, 'width'),
        height: optionalNumber(rawArgs, 'height'),
        linkFrom: readLinkFrom(rawArgs.link_from),
        prompt: optionalString(rawArgs, 'prompt'),
        negativePrompt: optionalString(rawArgs, 'negative_prompt'),
        provider: optionalString(rawArgs, 'provider') ?? 'mcp',
        model: optionalString(rawArgs, 'model'),
        aspectRatio: optionalString(rawArgs, 'aspect_ratio'),
        operation: optionalString(rawArgs, 'operation'),
        sourceItemId: optionalString(rawArgs, 'source_item_id'),
        agentId: optionalString(rawArgs, 'agent_id'),
        maskBbox: rawArgs.mask_bbox,
        referenceItemIds: rawArgs.reference_item_ids as string[] | undefined,
        linkRefs: optionalBoolean(rawArgs, 'link_refs'),
        quality: optionalString(rawArgs, 'quality'),
        targetSize: optionalString(rawArgs, 'target_size'),
        transparent: optionalBoolean(rawArgs, 'transparent'),
      };
      const result =
        action === 'reserve_image'
          ? await store.reserveImage(canvasId, options)
          : await store.pushImage(canvasId, {
              ...options,
              provider: optionalString(rawArgs, 'provider'),
              itemId: optionalString(rawArgs, 'item_id'),
              attemptId: optionalString(rawArgs, 'attempt_id'),
              filePath: optionalString(rawArgs, 'file_path'),
              mimeType: optionalString(rawArgs, 'mime_type'),
              dataBase64: optionalRawString(rawArgs, 'data_base64'),
            });
      const { document, ...receipt } = result;
      return {
        success: true,
        action,
        ...meta,
        canvasId: document.id,
        revision: document.revision,
        ...receipt,
        ...(action === 'reserve_image'
          ? {
              nextAction: toolAction(
                {
                  action: 'push_image',
                  canvas_id: document.id,
                  item_id: receipt.item.id,
                  attempt_id: receipt.item.generation?.attemptId,
                  expected_revision: document.revision,
                },
                'Provide file_path or data_base64 and mime_type after the external task completes.'
              ),
              cancelAction: toolAction({
                action: 'cancel_image',
                canvas_id: document.id,
                item_id: receipt.item.id,
                attempt_id: receipt.item.generation?.attemptId,
              }),
            }
          : {}),
      };
    }
    if (action === 'fail_image' || action === 'cancel_image') {
      const itemId = requireString(rawArgs, 'item_id');
      const guards = { expectedRevision, attemptId: optionalString(rawArgs, 'attempt_id') };
      const { document, ...receipt } =
        action === 'fail_image'
          ? await store.failImage(canvasId, itemId, requireString(rawArgs, 'error'), guards)
          : await store.cancelImage(canvasId, itemId, guards);
      return {
        success: true,
        action,
        ...meta,
        canvasId: document.id,
        revision: document.revision,
        ...receipt,
      };
    }
    if (action === 'reserve_video' || action === 'push_video') {
      if (action === 'reserve_video') {
        const result = await store.reserveVideo(canvasId, {
          expectedRevision,
          name: optionalString(rawArgs, 'name'),
          x: optionalNumber(rawArgs, 'x'),
          y: optionalNumber(rawArgs, 'y'),
          width: optionalNumber(rawArgs, 'width'),
          height: optionalNumber(rawArgs, 'height'),
          prompt: optionalString(rawArgs, 'prompt'),
          provider:
            (optionalString(rawArgs, 'provider') as SvgVideoProviderKind | undefined) ?? 'mcp',
          mode: optionalString(rawArgs, 'mode') as SvgVideoMode | undefined,
          model: optionalString(rawArgs, 'model'),
          durationSec: optionalNumber(rawArgs, 'duration_sec'),
          ratio: optionalString(rawArgs, 'aspect_ratio'),
          resolution: optionalString(rawArgs, 'resolution'),
          referenceItemIds: rawArgs.reference_item_ids as string[] | undefined,
          externalSource: optionalString(rawArgs, 'external_source') ?? 'mcp',
        });
        const { document, ...receipt } = result;
        return {
          success: true,
          action,
          ...meta,
          canvasId: document.id,
          revision: document.revision,
          ...receipt,
          nextAction: toolAction(
            {
              action: 'push_video',
              canvas_id: document.id,
              item_id: receipt.item.id,
              attempt_id: receipt.item.generation?.attemptId,
              expected_revision: document.revision,
            },
            'Provide file_path, source_url (HTTPS), or data_base64 after the external video task completes.'
          ),
        };
      }
      const sourceUrl = optionalString(rawArgs, 'source_url');
      const downloaded = sourceUrl ? await downloadRemoteVideo(sourceUrl) : undefined;
      const result = await store.pushVideo(canvasId, {
        expectedRevision,
        itemId: optionalString(rawArgs, 'item_id'),
        attemptId: optionalString(rawArgs, 'attempt_id'),
        bytes: downloaded?.bytes,
        filePath: optionalString(rawArgs, 'file_path'),
        dataBase64: optionalRawString(rawArgs, 'data_base64'),
        mimeType: downloaded?.mimeType ?? optionalString(rawArgs, 'mime_type'),
        name: optionalString(rawArgs, 'name'),
        x: optionalNumber(rawArgs, 'x'),
        y: optionalNumber(rawArgs, 'y'),
        width: optionalNumber(rawArgs, 'width'),
        height: optionalNumber(rawArgs, 'height'),
        durationSec: optionalNumber(rawArgs, 'duration_sec'),
        prompt: optionalString(rawArgs, 'prompt'),
        provider:
          (optionalString(rawArgs, 'provider') as SvgVideoProviderKind | undefined) ?? 'mcp',
        externalSource: optionalString(rawArgs, 'external_source') ?? 'mcp',
        referenceItemIds: rawArgs.reference_item_ids as string[] | undefined,
      });
      const { document, ...receipt } = result;
      return {
        success: true,
        action,
        ...meta,
        canvasId: document.id,
        revision: document.revision,
        ...receipt,
      };
    }
    if (action === 'fail_video' || action === 'cancel_video') {
      const itemId = requireString(rawArgs, 'item_id');
      const guards = { expectedRevision, attemptId: optionalString(rawArgs, 'attempt_id') };
      const { document, ...receipt } =
        action === 'fail_video'
          ? await store.failVideo(canvasId, itemId, requireString(rawArgs, 'error'), guards)
          : await store.cancelVideo(canvasId, itemId, guards);
      return {
        success: true,
        action,
        ...meta,
        canvasId: document.id,
        revision: document.revision,
        ...receipt,
      };
    }
    if (action === 'bake') {
      const nodeId = requireString(rawArgs, 'node_id');
      const result = await store.bakeArtboard(canvasId, nodeId, {
        profile: (optionalString(rawArgs, 'profile') ?? 'web-css') as BakeSvgOptions['profile'],
        segmentId: optionalString(rawArgs, 'segment_id'),
        controlValues: rawArgs.control_values as BakeSvgOptions['controlValues'],
        includeMetadata: optionalBoolean(rawArgs, 'include_metadata'),
      });
      return {
        success: !result.diagnostics.some(({ severity }) => severity === 'error'),
        action,
        ...meta,
        ...result,
      };
    }
    if (action === 'export_urhox_sprite') {
      const result = await store.exportArtboardUrhoXSprite(
        canvasId,
        requireString(rawArgs, 'node_id'),
        {
          targetDir: requireString(rawArgs, 'asset_dir'),
          overwrite: optionalBoolean(rawArgs, 'overwrite'),
          expectedRevision,
          segmentIds: rawArgs.segment_ids as string[] | undefined,
          fps: optionalNumber(rawArgs, 'fps'),
          width: optionalNumber(rawArgs, 'width'),
          height: optionalNumber(rawArgs, 'height'),
          padding: optionalNumber(rawArgs, 'padding'),
          pivot: rawArgs.sprite_pivot as UrhoXSpriteExportOptions['pivot'],
          writeMeta: optionalBoolean(rawArgs, 'write_meta'),
        }
      );
      return { success: true, action, ...meta, ...result };
    }
    if (action === 'export_particle') {
      const result = await exportArtboardParticlePackage(
        store,
        canvasId,
        requireString(rawArgs, 'node_id'),
        {
          targetDir: requireString(rawArgs, 'asset_dir'),
          overwrite: optionalBoolean(rawArgs, 'overwrite'),
          effectIds: rawArgs.effect_ids as string[] | undefined,
          includeShaders: optionalBoolean(rawArgs, 'include_shaders'),
          shaderDir: optionalString(rawArgs, 'shader_dir'),
          writeMeta: optionalBoolean(rawArgs, 'write_meta'),
          expectedRevision,
        }
      );
      return { success: true, action, ...meta, ...result };
    }

    if (action === 'patch_layer') {
      const nodeId = requireString(rawArgs, 'node_id');
      const layerId = requireString(rawArgs, 'layer_id');
      const lockedOpt = optionalBoolean(rawArgs, 'locked');
      if (lockedOpt === true) {
        throw new SvgStoreError(
          'patch_layer 的 locked 仅支持传入 false 解锁。',
          400,
          'INVALID_ARGS'
        );
      }
      const force = optionalBoolean(rawArgs, 'force') ?? false;
      const clearPivot = optionalBoolean(rawArgs, 'clear_pivot') ?? false;
      const display = optionalString(rawArgs, 'display');
      if (display !== undefined && !['none', 'inline', 'clear'].includes(display)) {
        throw new SvgStoreError('display 必须为 none、inline 或 clear。', 400, 'INVALID_ARGS');
      }
      const result = await store.patchArtboardLayer(canvasId, nodeId, {
        layerId,
        summary: optionalString(rawArgs, 'summary'),
        expectedRevision,
        baseContentHash: optionalString(rawArgs, 'base_content_hash'),
        geometry: optionalBoolean(rawArgs, 'geometry'),
        label: optionalNullableString(rawArgs, 'label'),
        pivot: rawArgs.pivot as [number, number] | undefined,
        clearPivot,
        transform: optionalNullableString(rawArgs, 'transform'),
        display: display as 'none' | 'inline' | 'clear' | undefined,
        replaceXml: optionalRawString(rawArgs, 'replace_xml'),
        locked: lockedOpt === false ? false : undefined,
        force,
      });
      return {
        success: true,
        action,
        ...meta,
        canvasId: result.document.id,
        revision: result.document.revision,
        node: result.node,
        baseFrozenDrift: result.baseFrozenDrift,
        workflowHint: workflowHint(result.node, result.document.id),
        undoPath: result.undoPath,
        undoRecordPath: result.undoRecordPath,
        ...(result.geometry ? { geometry: result.geometry } : {}),
      };
    }

    if (action === 'set_pivots' || action === 'reparent_layer') {
      const nodeId = requireString(rawArgs, 'node_id');
      const baseContentHash = optionalString(rawArgs, 'base_content_hash');
      const result =
        action === 'set_pivots'
          ? await store.setArtboardPivots(canvasId, nodeId, {
              edits: rawArgs.edits as SetPivotEdit[],
              expectedRevision,
              baseContentHash,
            })
          : await store.reparentArtboardLayer(canvasId, nodeId, {
              layerId: requireString(rawArgs, 'layer_id'),
              parentId: optionalString(rawArgs, 'parent_id'),
              wrap: rawArgs.wrap as ReparentLayerRequest['wrap'],
              beforeId: optionalString(rawArgs, 'before_id'),
              afterId: optionalString(rawArgs, 'after_id'),
              dryRun: optionalBoolean(rawArgs, 'dry_run'),
              allowOrderChange: optionalBoolean(rawArgs, 'allow_order_change'),
              expectedRevision,
              baseContentHash,
            });
      const { document, ...receipt } = result;
      return {
        success: true,
        action,
        ...meta,
        canvasId: document.id,
        revision: document.revision,
        ...receipt,
        workflowHint: workflowHint(receipt.node, document.id),
      };
    }
    if (action === 'push') {
      const nodeId = optionalString(rawArgs, 'node_id');
      const inlineContent = optionalRawString(rawArgs, 'svg_content');
      const filePath = optionalString(rawArgs, 'file_path');
      const generation = optionalString(rawArgs, 'generation');
      const repair = SVG_REPAIR_PHASES.find((phase) => phase === optionalString(rawArgs, 'repair'));
      const summary = optionalString(rawArgs, 'summary');
      const reviewId = optionalString(rawArgs, 'review_id');
      const assetKind = SVG_ASSET_KINDS.find((kind) => kind === rawArgs.asset_kind);
      const source = optionalString(rawArgs, 'source');
      const taskId = optionalString(rawArgs, 'task_id');
      const hasSvg = inlineContent !== undefined || filePath !== undefined;
      const specReview =
        nodeId !== undefined &&
        reviewId !== undefined &&
        rawArgs.spec !== undefined &&
        !hasSvg &&
        generation === undefined &&
        repair === undefined;
      const assetPath = !nodeId && filePath ? store.projectSvgAssetPath(filePath) : undefined;
      const receipt = (fields: Record<string, unknown>, requires?: string) =>
        toolAction({ action: 'push', canvas_id: canvasId.toLowerCase(), ...fields }, requires);
      if (
        (rawArgs.repair !== undefined && (!repair || !nodeId)) ||
        (!repair && (rawArgs.task_id !== undefined || rawArgs.base_content_hash !== undefined)) ||
        (summary !== undefined &&
          repair !== 'begin' &&
          repair !== 'complete' &&
          generation !== 'complete' &&
          !specReview) ||
        (reviewId !== undefined &&
          repair !== 'begin' &&
          repair !== 'complete' &&
          generation !== 'reserve' &&
          generation !== 'complete' &&
          !specReview) ||
        (rawArgs.asset_kind !== undefined && (!assetKind || generation !== 'reserve'))
      )
        throw new SvgStoreError('返修必须指定有效阶段和原画板 node_id。', 400, 'INVALID_ARGS');
      if (
        generation !== undefined &&
        generation !== 'reserve' &&
        generation !== 'complete' &&
        generation !== 'cancel'
      ) {
        throw new SvgStoreError(
          'generation 必须为 reserve、complete 或 cancel。',
          400,
          'INVALID_ARGS'
        );
      }
      if (
        (generation === 'reserve' &&
          (nodeId || inlineContent !== undefined || filePath !== undefined)) ||
        ((generation === 'complete' || generation === 'cancel') && !nodeId)
      ) {
        throw new SvgStoreError(
          '预留占位不传 SVG 或 node_id，完成和取消必须传占位的 node_id。',
          400,
          'INVALID_ARGS'
        );
      }
      if (inlineContent !== undefined && filePath !== undefined) {
        throw new SvgStoreError('svg_content 与 file_path 只能提供其一。', 400, 'INVALID_ARGS');
      }
      if (rawArgs.source !== undefined && (source !== 'import' || generation || !hasSvg)) {
        throw new SvgStoreError(
          'source="import" 仅用于导入已有 SVG 到新画板。',
          400,
          'INVALID_ARGS'
        );
      }
      if (
        rawArgs.spec !== undefined &&
        (typeof rawArgs.spec !== 'object' || rawArgs.spec === null || Array.isArray(rawArgs.spec))
      ) {
        throw new SvgStoreError('spec 必须是 JSON 对象。', 400, 'INVALID_ARGS');
      }
      const title = optionalString(rawArgs, 'title');
      const lockedOpt = optionalBoolean(rawArgs, 'locked');
      const force = optionalBoolean(rawArgs, 'force') ?? false;
      const freezeBase = optionalBoolean(rawArgs, 'freeze_base');
      const allowFrozenBaseOverwrite = optionalBoolean(rawArgs, 'allow_frozen_base_overwrite');
      if (!nodeId && (freezeBase !== undefined || allowFrozenBaseOverwrite !== undefined))
        throw new SvgStoreError('底稿冻结参数需要既有画板 node_id。', 400, 'INVALID_ARGS');
      if (!nodeId && (rawArgs.locked !== undefined || rawArgs.force !== undefined)) {
        throw new SvgStoreError(
          '新建画板不支持 locked/force 参数；如需锁定请在创建后调用 action="lock"。',
          400,
          'INVALID_ARGS'
        );
      }
      if (!nodeId && hasSvg && source !== 'import' && !assetPath) {
        const placement = Object.fromEntries(
          ['title', 'x', 'y', 'width', 'height', 'group_id', 'link_from', 'expected_revision']
            .filter((key) => rawArgs[key] !== undefined)
            .map((key) => [key, rawArgs[key]])
        );
        throw new SvgStoreError(
          '新生成的 SVG 请先占位，再用回执填入成稿。已有文件请显式导入。',
          409,
          'PLACEHOLDER_REQUIRED',
          { nextAction: receipt({ ...placement, generation: 'reserve' }) }
        );
      }
      if (nodeId && source === 'import') {
        throw new SvgStoreError('原地返修无需声明导入。', 400, 'INVALID_ARGS');
      }

      let content: string | undefined;
      if (inlineContent !== undefined) {
        content = inlineContent;
      } else if (filePath !== undefined && !assetPath) {
        const resolved = path.resolve(filePath);
        if (
          !fs.existsSync(resolved) ||
          fs.lstatSync(resolved).isSymbolicLink() ||
          !fs.statSync(resolved).isFile()
        ) {
          throw new SvgStoreError(`SVG 文件不存在或不受信任：${resolved}`, 404, 'FILE_NOT_FOUND');
        }
        if (fs.statSync(resolved).size > MAX_SVG_BYTES) {
          throw new SvgStoreError('SVG 文件超过 5 MiB 限制。', 413, 'STORAGE_LIMIT');
        }
        content = fs.readFileSync(resolved, 'utf8');
      }

      if (nodeId) {
        for (const forbidden of ['link_from', 'x', 'y', 'width', 'height', 'group_id'] as const) {
          if (rawArgs[forbidden] !== undefined) {
            throw new SvgStoreError(`更新既有画板不支持 ${forbidden} 参数。`, 400, 'INVALID_ARGS');
          }
        }
        const result = await store.updateArtboardSvg(canvasId, nodeId, {
          content,
          title,
          ...(rawArgs.spec !== undefined ? { spec: rawArgs.spec } : {}),
          locked: lockedOpt,
          force,
          freezeBase,
          allowFrozenBaseOverwrite,
          repairRequiredDetails: (node) => ({
            nextAction: receipt({
              node_id: node.id,
              repair: 'begin',
              base_content_hash: node.contentHash,
              ...(expectedRevision !== undefined ? { expected_revision: expectedRevision } : {}),
            }),
          }),
          expectedRevision,
          generation: generation === 'reserve' ? undefined : generation,
          ...(generation === 'complete' || specReview ? { reviewId, summary } : {}),
          ...(repair
            ? {
                repair: {
                  phase: repair,
                  taskId,
                  baseContentHash: optionalString(rawArgs, 'base_content_hash'),
                  summary,
                  reviewId,
                },
              }
            : {}),
        });
        return {
          success: true,
          action,
          ...meta,
          canvasId: result.document.id,
          revision: result.document.revision,
          node: result.node,
          mergedFromRevision: result.mergedFromRevision,
          workflowHint: workflowHint(result.node, result.document.id),
          ...(repair === 'complete' || generation === 'complete'
            ? svgCompletionGuidance(result.node, (timeMs) =>
                toolAction(
                  {
                    action: 'render',
                    canvas_id: result.document.id,
                    node_id: result.node.id,
                    out_path: 'PATH',
                    time_ms: timeMs,
                  },
                  'Replace PATH with a new absolute PNG output path.'
                )
              )
            : {}),
          ...(repair === 'begin' && result.node.repairTask
            ? {
                nextAction: receipt(
                  {
                    node_id: result.node.id,
                    repair: 'complete',
                    task_id: result.node.repairTask.id,
                  },
                  'Provide svg_content or file_path.'
                ),
                failAction: receipt({
                  node_id: result.node.id,
                  repair: 'fail',
                  task_id: result.node.repairTask.id,
                }),
                cancelAction: receipt({
                  node_id: result.node.id,
                  repair: 'cancel',
                  task_id: result.node.repairTask.id,
                }),
              }
            : {}),
        };
      }

      const linkFrom = readLinkFrom(rawArgs.link_from);

      const options = {
        title,
        x: optionalNumber(rawArgs, 'x'),
        y: optionalNumber(rawArgs, 'y'),
        width: optionalNumber(rawArgs, 'width'),
        height: optionalNumber(rawArgs, 'height'),
        groupId: optionalString(rawArgs, 'group_id'),
        agentId: optionalString(rawArgs, 'agent_id'),
        ...(rawArgs.spec !== undefined ? { spec: rawArgs.spec } : {}),
        ...(linkFrom ? { linkFrom } : {}),
        expectedRevision,
      };
      const result = assetPath
        ? await store.importProjectSvg(canvasId, { ...options, assetPath })
        : source === 'import' && content !== undefined
          ? await store.importSvgContent(canvasId, {
              ...options,
              content,
              filename: filePath ? path.basename(filePath) : undefined,
            })
          : await store.createSvgArtboard(canvasId, {
              ...options,
              content,
              reviewId,
              assetKind,
              ...(generation === 'reserve' ? { generationPending: true } : {}),
            });
      return {
        success: true,
        action,
        ...meta,
        canvasId: result.document.id,
        revision: result.document.revision,
        node: result.node,
        ...('mergedFromRevision' in result
          ? { mergedFromRevision: result.mergedFromRevision }
          : {}),
        workflowHint: workflowHint(result.node, result.document.id),
        ...(result.edge ? { edge: result.edge } : {}),
        ...(generation === 'reserve'
          ? {
              qualityChecklist: svgQualityChecklist(result.node.assetKind),
              nextAction: receipt(
                { node_id: result.node.id, generation: 'complete' },
                'Provide svg_content or file_path.'
              ),
              cancelAction: receipt({ node_id: result.node.id, generation: 'cancel' }),
            }
          : {}),
      };
    }

    if (action === 'link') {
      const fromId = requireString(rawArgs, 'from_id');
      const toId = requireString(rawArgs, 'to_id');
      const fromSide = optionalEdgeSide(rawArgs, 'from_side');
      const toSide = optionalEdgeSide(rawArgs, 'to_side');
      const label = optionalString(rawArgs, 'label');
      const result = await store.link(
        canvasId,
        {
          fromId,
          toId,
          ...(fromSide ? { fromSide } : {}),
          ...(toSide ? { toSide } : {}),
          ...(label ? { label } : {}),
        },
        expectedRevision
      );
      return {
        success: true,
        action,
        ...meta,
        canvasId: result.document.id,
        revision: result.document.revision,
        edge: result.edge,
      };
    }

    if (action === 'unlink') {
      const edgeId = optionalString(rawArgs, 'edge_id');
      const selector = edgeId
        ? { edgeId }
        : { fromId: requireString(rawArgs, 'from_id'), toId: requireString(rawArgs, 'to_id') };
      const result = await store.unlink(canvasId, selector, expectedRevision);
      return {
        success: true,
        action,
        ...meta,
        canvasId: result.document.id,
        revision: result.document.revision,
        edge: result.edge,
      };
    }

    if (action === 'lock') {
      const nodeId = requireString(rawArgs, 'node_id');
      const locked = optionalBoolean(rawArgs, 'locked');
      if (locked === undefined) {
        throw new SvgStoreError('action="lock" 必须传入布尔值 locked。', 400, 'INVALID_ARGS');
      }
      const result = await store.updateArtboardSvg(canvasId, nodeId, {
        locked,
        expectedRevision,
      });
      return {
        success: true,
        action,
        ...meta,
        canvasId: result.document.id,
        revision: result.document.revision,
        node: result.node,
      };
    }

    if (action === 'delete') {
      const nodeId = requireString(rawArgs, 'node_id');
      const force = optionalBoolean(rawArgs, 'force') ?? false;
      const doc = await store.deleteArtboard(canvasId, nodeId, expectedRevision, force);
      return {
        success: true,
        action,
        ...meta,
        canvasId: doc.id,
        nodeId: nodeId.toLowerCase(),
        revision: doc.revision,
      };
    }

    if (action === 'snapshot_diff') {
      const result = await store.snapshotDiff(canvasId, requireString(rawArgs, 'node_id'), {
        compareNodeId: optionalString(rawArgs, 'compare_node_id'),
        timesMs: rawArgs.times_ms,
        crop: rawArgs.crop,
        width: optionalNumber(rawArgs, 'width'),
        outputPath: optionalString(rawArgs, 'output_path'),
        pushAsImageCard: optionalBoolean(rawArgs, 'push_as_image_card'),
      });
      return { success: true, action, ...meta, ...result };
    }

    if (action === 'render') {
      const nodeId = requireString(rawArgs, 'node_id');
      const out = requireString(rawArgs, 'out_path');
      const overwrite = optionalBoolean(rawArgs, 'overwrite') ?? false;
      const transparent = optionalBoolean(rawArgs, 'transparent') ?? false;
      const background = optionalString(rawArgs, 'background');
      if (
        background !== undefined &&
        !['transparent', 'checker', 'dark', 'light'].includes(background)
      ) {
        throw new SvgStoreError(
          'background 必须为 transparent、checker、dark 或 light。',
          400,
          'INVALID_ARGS'
        );
      }
      const { document: doc, node, content } = await store.inspectNodeSnapshot(canvasId, nodeId);
      const rendered = await renderSvgSnapshot(content.toString('utf8'), {
        out,
        overwrite,
        spec: node.spec as SvgAssetSpec | undefined,
        zoom: optionalNumber(rawArgs, 'zoom'),
        width: optionalNumber(rawArgs, 'width'),
        height: optionalNumber(rawArgs, 'height'),
        set: optionalString(rawArgs, 'set'),
        timeMs: optionalNumber(rawArgs, 'time_ms'),
        transparent,
        background: background as SvgRenderOptions['background'],
      });
      return {
        success: true,
        action,
        ...meta,
        canvasId: doc.id,
        nodeId: node.id,
        ...rendered,
      };
    }

    throw new SvgStoreError(`未知 SVG Canvas 操作：${action || '(空)'}`, 400, 'INVALID_ARGS');
  } catch (error) {
    if (error instanceof SvgStoreError) {
      return {
        success: false,
        action: fallbackAction,
        error: error.message,
        code: error.code,
        ...(error.details ? { details: error.details } : {}),
      };
    }
    return {
      success: false,
      action: fallbackAction,
      error: error instanceof Error ? error.message : String(error),
      code: 'INTERNAL_ERROR',
    };
  }
}
