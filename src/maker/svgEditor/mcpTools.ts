import fs from 'node:fs';
import path from 'node:path';
import { identifyMakerProject } from '../server/identify.js';
import { getMakerHome } from '../storage.js';
import { svgEditorContext } from '../console/cli.js';
import type { SvgAssetSpec } from './controls.js';
import { SvgCanvasFiles } from './files.js';
import {
  SVG_EDGE_SIDES,
  SVG_REPAIR_PHASES,
  SvgStoreError,
  type SvgArtboardNode,
  type SvgCanvasDocument,
  type SvgEdgeSide,
  type SvgWorldRect,
} from './model.js';
import { renderSvgSnapshot, type SvgRenderOptions } from './render.js';
import { MAX_SVG_BYTES } from './svgInfo.js';

export type MakerSvgCanvasAction =
  | 'capabilities'
  | 'list'
  | 'context'
  | 'selection'
  | 'inspect'
  | 'patch_layer'
  | 'push'
  | 'render'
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
    'Before creating a new SVG, push with generation="reserve", title and the confirmed canvas_id. Follow nextAction to fill the reserved node, or cancelAction if generation is cancelled or fails. Direct new SVG content requires a reservation (PLACEHOLDER_REQUIRED). Use source="import" only for an existing SVG, or pass its project assets/ path. Reserving a board starts no generation job. ' +
    'Before replacing SVG content on an existing board, inspect it and push with repair="begin" and base_content_hash. An optional summary describes the repair on the board. Follow nextAction to complete on the same node, or failAction/cancelAction to keep the current art. Direct replacement returns REPAIR_BEGIN_REQUIRED. Title, lock and spec-only edits do not require a repair. Create a linked reservation using link_from only for explicit branching or comparison. ' +
    'Side effects & safety: push, patch_layer, link, unlink, lock, and delete modify local canvas files (pass optional expected_revision to enforce optimistic concurrency); locked artboards are rejected unless force=true or action="lock" with locked=false; action="render" writes a PNG file at out_path, refuses symlinks, and refuses overwriting existing files unless overwrite=true. ' +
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
          'push',
          'render',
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
          'Artboard UUID. Required for patch_layer, lock, delete, render, and updating an existing artboard via push.',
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
      summary: {
        type: 'string',
        description:
          'Short visible description for repair begin or patch_layer (up to 80 characters).',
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
        description: 'Absolute path to a local .svg file to push into the canvas.',
      },
      spec: {
        type: 'object',
        description:
          'Declarative SvgAssetSpec JSON for push. Default for same-artboard visibility, expressions, hair sway, gaze sliders, blinking and timeline clips. Review these in the native panel. Use compose for declarative groups and reserve iframe for an explicit request or a concrete runtime gap.',
      },
      x: { type: 'number', description: 'Optional world X coordinate (for push create).' },
      y: { type: 'number', description: 'Optional world Y coordinate (for push create).' },
      width: { type: 'number', description: 'Optional width in px (for push or render).' },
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
        description: 'Single valid SVG element XML replacing the target layer (for patch_layer).',
      },
      from_id: {
        type: 'string',
        description: 'Source node/item ID (for link / unlink).',
      },
      to_id: {
        type: 'string',
        description: 'Target node/item ID (for link / unlink).',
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
        description: 'Render with transparent background (for action="render").',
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

const ALLOWED_KEYS_BY_ACTION: Record<string, ReadonlySet<string>> = {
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
  ]),
  push: new Set([
    'action',
    'target_dir',
    'canvas_id',
    'node_id',
    'title',
    'generation',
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
    'locked',
    'force',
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
  const visibleIds = new Set([...nodes.map((n) => n.id), ...items.map((i) => i.id)]);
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

    if (action === 'capabilities') {
      return {
        success: true,
        action,
        ...meta,
        actions: [
          'capabilities',
          'list',
          'context',
          'selection',
          'inspect',
          'patch_layer',
          'push',
          'render',
          'link',
          'unlink',
          'lock',
          'delete',
        ],
        features: {
          optimisticConcurrency: true,
          lockProtection: true,
          atomicLinkFromOnPush: true,
          generationPlaceholder: ['reserve', 'complete', 'cancel'],
          liveCanvasContext: true,
          artboardRepair: SVG_REPAIR_PHASES,
          requiresGenerationReservation: true,
          requiresRepairForContentReplacement: true,
          existingSvgImport: 'source="import" or an existing project assets/ SVG path',
          workflowReceipts: ['nextAction', 'failAction', 'cancelAction'],
          repairSummaryMaxLength: 80,
          regionInspect: ['frame_id', 'viewport', 'selected_only'],
          multiHopAssemblyPropagation: true,
          stageBindingIsolation: true,
          renderExclusiveCreateByDefault: true,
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
      return {
        success: true,
        action,
        ...meta,
        ...context,
        ...(context.status === 'active' && typeof context.canvasId === 'string'
          ? {
              ...scope,
              canvas_id: context.canvasId,
              recommendedScope: { ...scope, canvas_id: context.canvasId },
              selectedNodeIds: Array.isArray(context.selectedNodeIds)
                ? context.selectedNodeIds
                : [],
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
      if (nodeId) {
        const snapshot = includeSvg ? await store.inspectNodeSnapshot(canvasId, nodeId) : undefined;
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
          ...(svg !== undefined ? { svg } : {}),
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
        undoPath: result.undoPath,
      };
    }

    if (action === 'push') {
      const nodeId = optionalString(rawArgs, 'node_id');
      const inlineContent = optionalRawString(rawArgs, 'svg_content');
      const filePath = optionalString(rawArgs, 'file_path');
      const generation = optionalString(rawArgs, 'generation');
      const repair = SVG_REPAIR_PHASES.find((phase) => phase === optionalString(rawArgs, 'repair'));
      const summary = optionalString(rawArgs, 'summary');
      const source = optionalString(rawArgs, 'source');
      const taskId = optionalString(rawArgs, 'task_id');
      const hasSvg = inlineContent !== undefined || filePath !== undefined;
      const assetPath = !nodeId && filePath ? store.projectSvgAssetPath(filePath) : undefined;
      const receipt = (fields: Record<string, unknown>, requires?: string) => ({
        tool: MAKER_SVG_CANVAS_TOOL.name,
        arguments: { action: 'push', ...scope, canvas_id: canvasId.toLowerCase(), ...fields },
        ...(requires ? { requires } : {}),
      });
      if (
        (rawArgs.repair !== undefined && (!repair || !nodeId)) ||
        (!repair && (rawArgs.task_id !== undefined || rawArgs.base_content_hash !== undefined)) ||
        (summary !== undefined && repair !== 'begin')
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
      if (nodeId && hasSvg && generation !== 'complete' && !(repair === 'complete' && taskId)) {
        const node = await store.artboardRepairTarget(canvasId, nodeId, expectedRevision);
        throw new SvgStoreError(
          '替换 SVG 内容前请先开始返修，再使用原画板的任务回执提交。',
          409,
          'REPAIR_BEGIN_REQUIRED',
          {
            base_content_hash: node.contentHash,
            nextAction: receipt({
              node_id: node.id,
              repair: 'begin',
              base_content_hash: node.contentHash,
              ...(expectedRevision !== undefined ? { expected_revision: expectedRevision } : {}),
            }),
          }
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
          expectedRevision,
          generation: generation === 'reserve' ? undefined : generation,
          ...(repair
            ? {
                repair: {
                  phase: repair,
                  taskId,
                  baseContentHash: optionalString(rawArgs, 'base_content_hash'),
                  summary,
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

      let linkFrom:
        | { fromId: string; fromSide?: SvgEdgeSide; toSide?: SvgEdgeSide; label?: string }
        | undefined;
      if (rawArgs.link_from !== undefined) {
        if (
          !rawArgs.link_from ||
          typeof rawArgs.link_from !== 'object' ||
          Array.isArray(rawArgs.link_from)
        ) {
          throw new SvgStoreError('link_from 必须是对象。', 400, 'INVALID_ARGS');
        }
        const lf = rawArgs.link_from as Record<string, unknown>;
        for (const k of Object.keys(lf)) {
          if (!['from_id', 'from_side', 'to_side', 'label'].includes(k)) {
            throw new SvgStoreError(`link_from 包含不支持字段：${k}`, 400, 'INVALID_ARGS');
          }
        }
        linkFrom = {
          fromId: requireString(lf, 'from_id'),
          fromSide: optionalEdgeSide(lf, 'from_side'),
          toSide: optionalEdgeSide(lf, 'to_side'),
          label: optionalString(lf, 'label'),
        };
      }

      const options = {
        title,
        x: optionalNumber(rawArgs, 'x'),
        y: optionalNumber(rawArgs, 'y'),
        width: optionalNumber(rawArgs, 'width'),
        height: optionalNumber(rawArgs, 'height'),
        groupId: optionalString(rawArgs, 'group_id'),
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
              ...(generation === 'reserve' ? { generationPending: true } : {}),
            });
      return {
        success: true,
        action,
        ...meta,
        canvasId: result.document.id,
        revision: result.document.revision,
        node: result.node,
        ...(result.edge ? { edge: result.edge } : {}),
        ...(generation === 'reserve'
          ? {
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
