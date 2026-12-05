import type { SvgArtboardNode, SvgCanvasDocument } from './model.js';
import type { SvgSandboxSpec } from './sandbox.js';

export const MAKER_SVG_PLUGIN_PROTOCOL = 'maker-svg-canvas-v1';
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

type CanvasContext = {
  canvasId: string;
  artboards: Array<Pick<SvgArtboardNode, 'id' | 'title'>>;
  spec: SvgSandboxSpec;
  mode?: 'cover' | 'modal';
  theme?: 'light' | 'dark';
  document?: SvgCanvasDocument;
};

export type HostToPluginMessage =
  | PluginMessage<'maker:init', CanvasContext>
  | PluginMessage<'maker:canvas-updated', CanvasContext>
  | PluginMessage<'maker:lifecycle', { active: boolean; mode?: 'cover' | 'modal' }>
  | PluginMessage<
      'maker:svg-response',
      {
        requestId: string;
        nodeId: string;
      } & ({ ok: true; svg: string } | { ok: false; error: string })
    >;

export type PluginToHostMessage =
  | PluginMessage<'maker:ready'>
  | PluginMessage<
      'maker:save-spec',
      {
        patch: {
          pluginState?: Record<string, unknown>;
        };
      }
    >
  | PluginMessage<'maker:request-svg', { requestId: string; nodeId: string }>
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
