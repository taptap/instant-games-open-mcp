import type { SvgArtboardNode, SvgAssetKind, SvgCanvasDocument, SvgReviewStatus } from './model.js';
import type { SvgSandboxSpec } from './sandbox.js';

export const MAKER_SVG_PLUGIN_PROTOCOL = 'maker-svg-canvas-v1';
export const MAKER_WASM_PLAYER_PROTOCOL = 'maker-wasm-player-v1';
export const MAKER_PLUGIN_SYNC_MAX_FILES = 16;
export const MAKER_PLUGIN_SYNC_MAX_BYTES = 4 * 1024 * 1024;
export const MAKER_WASM_MOUNT_BOARDS_MAX = 32;

export interface SvgWasmSlotRect {
  left: number;
  top: number;
  width: number;
  height: number;
}
export interface SvgWasmMountBoard {
  nodeId: string;
  fsPathPrefix: string;
  particleDir?: string;
}

export function normalizeWasmMountPath(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 240 || /[<>:"|?*\p{Cc}]/u.test(value)) return;
  const normalized = value
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '');
  if (
    !normalized ||
    normalized.includes('..') ||
    /\.(?:svg|json)$/i.test(normalized) ||
    normalized
      .split('/')
      .some(
        (segment) =>
          !segment ||
          segment.startsWith('.') ||
          /[ .]$/.test(segment) ||
          /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(segment)
      )
  ) {
    return;
  }
  return normalized;
}

export interface SvgWasmMountedParticleReceipt {
  dir: string;
  effects: SvgWasmEffectEntry[];
  files: string[];
  bytes: number;
}
export interface SvgWasmMountedBoardReceipt {
  nodeId: string;
  fsPathPrefix: string;
  title: string;
  contentHash?: string;
  files: string[];
  bytes: number;
  particle?: SvgWasmMountedParticleReceipt;
}
export interface SvgWasmEffectEntry {
  id: string;
  label: string;
  path: string;
}
export interface SvgPluginSyncFile {
  path: string;
  content: string;
}
export interface SvgPluginSyncReceipt {
  path: string;
  bytes: number;
}
export const MAKER_SVG_HOST_CAPABILITIES = [
  'board-spec-v1',
  'board-review-state',
  'incremental-node-updates',
  'board-runtime-v1',
  'controlled-board-writeback',
  'dynamic-stage-binding',
  'cascade-particle-v2',
  'urhox-wasm-mount-boards',
  'urhox-wasm-bridge-v1',
] as const;

export const MAX_SVG_CANVAS_PLUGIN_BYTES = 2 * 1024 * 1024;
export const MAX_SVG_CANVAS_BUNDLE_BYTES = 24 * 1024 * 1024;

export interface SvgCanvasPluginManifest {
  id: string;
  name: string;
  version: string;
  entry: string;
  description?: string;
  author?: string;
  capabilities?: string[];
}

type PluginMessage<Type extends string, Fields = object> = {
  protocol: typeof MAKER_SVG_PLUGIN_PROTOCOL;
  type: Type;
  stageId: string;
} & Fields;

export interface SvgBoardReviewState {
  latestStatus: SvgReviewStatus | null;
  openCount: number;
  revisedCount: number;
  approvedCount: number;
  latestStamp?: {
    id: string;
    label: string;
    status: SvgReviewStatus;
    comment?: string;
    round: number;
    updatedAt?: string;
  };
}

export interface SvgPluginArtboard {
  id: string;
  title: string;
  role: string;
  width: number;
  height: number;
  svgUrl: string;
  controls: NonNullable<SvgArtboardNode['spec']>['controls'];
  assetKind: SvgAssetKind;
  tags: string[];
  mutationRevision: number;
  contentHash: string;
  hasTimeline: boolean;
  animationIds: string[];
  reviewState: SvgBoardReviewState;
}

export type SvgBoardChange = 'svg' | 'spec' | 'review' | 'meta';
export interface SvgBoardAnchorEdit {
  layerId: string;
  name?: string;
  point: [number, number];
}
export interface SvgBoardMetaPatch {
  tags?: string[];
  assetKind?: SvgAssetKind;
  controlDefaults?: Record<string, string | number | boolean>;
}
export type SvgBoardWriteback =
  | { type: 'maker:commit-board-anchors'; anchors: SvgBoardAnchorEdit[]; note?: string }
  | { type: 'maker:patch-board-meta'; patch: SvgBoardMetaPatch; note?: string };

export interface SvgBoardVersion {
  expectedMutationRevision: number;
  expectedContentHash?: string;
}

export interface SvgPluginWritebackVersion extends SvgBoardVersion {
  expectedPluginId: string;
  expectedBundleVersion?: string;
}

type CanvasContext = {
  canvasId: string;
  artboards: SvgPluginArtboard[];
  hostCapabilities: readonly string[];
  capabilities: {
    urhoxWasmSlot: boolean;
    urhoxWasmMountBoards: boolean;
    urhoxWasmViewportInput?: boolean;
    projectSync: boolean;
    projectBound: boolean;
  };
  spec: SvgSandboxSpec;
  mode?: 'cover' | 'modal';
  theme?: 'light' | 'dark';
  bundleVersion?: string;
  hotReloadState?: Record<string, unknown>;
  document?: SvgCanvasDocument;
};

export type HostToPluginMessage =
  | PluginMessage<'maker:init', CanvasContext>
  | PluginMessage<'maker:canvas-updated', CanvasContext>
  | PluginMessage<'maker:theme-changed', { theme: 'light' | 'dark' }>
  | PluginMessage<
      'maker:node-updated',
      {
        nodeId: string;
        mutationRevision: number;
        contentHash: string;
        changed: SvgBoardChange[];
        artboard: SvgPluginArtboard;
      }
    >
  | PluginMessage<
      'maker:writeback-result',
      {
        requestId: string;
        nodeId: string;
        ok: boolean;
        cancelled?: boolean;
        mutationRevision?: number;
        error?: string;
      }
    >
  | PluginMessage<'maker:prepare-reload', { nextBundleVersion: string }>
  | PluginMessage<'maker:lifecycle', { active: boolean; mode?: 'cover' | 'modal' }>
  | PluginMessage<
      'maker:wasm-status',
      {
        requestId?: string;
      } & (
        | {
            status: 'ready';
            sessionId: string;
            playerUrl: string;
            entry?: string;
            effects?: SvgWasmEffectEntry[];
            bridgeModule?: string;
            mountedBoards?: SvgWasmMountedBoardReceipt[];
            params?: Record<string, string | number | boolean>;
          }
        | { status: 'error'; error: string }
        | { status: 'unmounted' }
      )
    >
  | PluginMessage<
      'maker:wasm-command-ack',
      {
        commandId: string;
        sessionId?: string;
        ok: boolean;
        delivered: boolean;
        queued?: boolean;
        error?: string;
      }
    >
  | PluginMessage<'maker:wasm-event', { sessionId: string; event: unknown }>
  | PluginMessage<
      'maker:project-sync-result',
      { requestId: string; ok: boolean; written?: SvgPluginSyncReceipt[]; error?: string }
    >
  | PluginMessage<
      'maker:svg-response',
      {
        requestId: string;
        nodeId: string;
      } & (
        | {
            ok: true;
            svg: string;
            spec: NonNullable<SvgArtboardNode['spec']> | null;
            mutationRevision: number;
            contentHash: string;
            reviewState: SvgBoardReviewState;
          }
        | { ok: false; error: string }
      )
    >;

export type PluginToHostMessage =
  | PluginMessage<'maker:ready', { launchToken: string }>
  | PluginMessage<
      'maker:wasm-mount',
      {
        requestId: string;
        mode: 'svg-board' | 'project-entry' | 'project-effects';
        entry?: string;
        includeDirs?: string[];
        effectDirs?: string[];
        nodeId?: string;
        svg?: string;
        spec?: SvgArtboardNode['spec'];
        title?: string;
        params?: Record<string, string | number | boolean>;
        minimalChrome?: boolean;
        extraFiles?: Array<{ fsPath: string; content: string }>;
        mountBoards?: SvgWasmMountBoard[];
        rect: SvgWasmSlotRect;
        visible?: boolean;
      }
    >
  | PluginMessage<
      'maker:wasm-rect',
      {
        rect: SvgWasmSlotRect;
        visible?: boolean;
        cutout?: SvgWasmSlotRect | null;
        captureWheel?: boolean;
      }
    >
  | PluginMessage<'maker:wasm-command', { commandId?: string; payload: unknown }>
  | PluginMessage<'maker:wasm-unmount'>
  | PluginMessage<'maker:project-sync', { requestId: string; files: SvgPluginSyncFile[] }>
  | PluginMessage<
      'maker:commit-board-anchors',
      { requestId: string; nodeId: string } & SvgBoardVersion &
        Omit<Extract<SvgBoardWriteback, { type: 'maker:commit-board-anchors' }>, 'type'>
    >
  | PluginMessage<
      'maker:patch-board-meta',
      { requestId: string; nodeId: string } & SvgBoardVersion &
        Omit<Extract<SvgBoardWriteback, { type: 'maker:patch-board-meta' }>, 'type'>
    >
  | PluginMessage<
      'maker:save-spec',
      {
        patch: {
          pluginState?: Record<string, unknown>;
        };
      }
    >
  | PluginMessage<'maker:request-svg', { requestId: string; nodeId: string; format?: 'runtime' }>
  | PluginMessage<'maker:state-snapshot', { state: Record<string, unknown> }>
  | PluginMessage<
      'maker:pin-feedback',
      {
        xPct?: number;
        yPct?: number;
        targetId?: string;
        ancestorChain?: string[];
        animState?: Record<string, unknown>;
        params?: Record<string, unknown>;
        note?: string;
      }
    >
  | PluginMessage<'maker:knobs-commit', { params: Record<string, unknown>; note?: string }>
  | PluginMessage<'maker:open-modal', { title?: string; message?: string }>
  | PluginMessage<'maker:toast', { message: string; level?: 'info' | 'success' | 'error' }>;

export interface SvgCanvasBundleV1 {
  format: 'maker-svg-canvas-bundle';
  version: 1;
  exportedAt: string;
  title: string;
  document: SvgCanvasDocument;
  svgs: Record<string, string>;
  images: Record<string, { mimeType: string; dataBase64: string }>;
  videos?: Record<string, { mimeType: string; dataBase64: string }>;
  plugins: Record<string, { manifest: SvgCanvasPluginManifest; files: Record<string, string> }>;
}

const WINDOWS_DEVICE_NAME = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i;

export function validatePluginId(id: unknown): id is string {
  return (
    typeof id === 'string' && /^[a-z0-9][a-z0-9_-]{0,47}$/.test(id) && !WINDOWS_DEVICE_NAME.test(id)
  );
}

export function validatePluginRelPath(relPath: unknown): relPath is string {
  if (
    typeof relPath !== 'string' ||
    relPath.length > 240 ||
    !/\.(?:html?|m?js|css|json|svg|txt)$/i.test(relPath)
  ) {
    return false;
  }
  const segments = relPath.split('/');
  return (
    segments.length <= 16 &&
    segments.every(
      (segment) =>
        /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,79}$/.test(segment) &&
        !segment.endsWith('.') &&
        !segment.includes('..') &&
        !WINDOWS_DEVICE_NAME.test(segment)
    )
  );
}
