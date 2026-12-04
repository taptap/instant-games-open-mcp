import type {
  UiAssemblyAsset,
  UiAssemblyBbox as AssemblyBbox,
  UiAssemblyImage,
  UiAssemblyInput as AssemblyInput,
} from './ui-assembly-input.mjs';

export type { UiAssemblyAsset, UiAssemblyImage } from './ui-assembly-input.mjs';

type Rect = [number, number, number, number];

export type UiAssemblyBbox = AssemblyBbox<
  {
    id: string;
    bbox: Rect;
    type: 'icon' | 'frame' | 'panel' | 'button' | 'tab' | 'title';
    parent: string | null;
    name?: string;
    duplicateOf?: string;
  },
  {
    id: string;
    bbox: Rect;
    text: string;
    parentId: string | null;
    align: 'left' | 'center' | 'right';
    color: string;
    bold: boolean;
    cutout: false;
    role?: string;
  }
> & { sceneType?: 'ui_only' | 'scene_with_ui' | 'uncertain' };

export type UiAssemblyInput = AssemblyInput<UiAssemblyBbox>;

export interface UiAssemblyElement {
  id: string;
  parentId: string | null;
  type: 'Panel' | 'Button' | 'Label' | 'Image';
  render: 'container' | 'image' | 'text';
  rect: Rect;
  props: Record<string, unknown>;
  assetId?: string;
  pressedAssetId?: string;
}

export interface UiAssemblyLayout {
  version: 1;
  coordinateSpace: 'design-pixels';
  rectBasis: 'asset-canvas';
  provenance: 'recognition' | 'reconstruction-backfill';
  design: UiAssemblyImage;
  assets: UiAssemblyAsset[];
  elements: UiAssemblyElement[];
  adaptation?: UiAssemblyInput['adaptation'];
  screen?: UiAssemblyInput['screen'];
}

export interface AssembledUi {
  id: string;
  type: string;
  width?: number | string;
  height?: number | string;
  left?: number | string;
  top?: number | string;
  backgroundImage?: string;
  pressedBackgroundImage?: string;
  children?: AssembledUi[];
  [key: string]: unknown;
}

export interface UiCheckDiagnostic {
  code: string;
  severity: 'error' | 'warning';
  file: string;
  pointer: string;
  message: string;
}

export interface UiCheckResult {
  version: 1;
  nodes: number;
  errors: number;
  warnings: number;
  diagnostics: UiCheckDiagnostic[];
  skipped: string[];
}

/** Assets must be pre-cropped. Omit contentRect or use the full PNG bounds. */
export function layoutFromBbox(input: UiAssemblyInput): Promise<UiAssemblyLayout>;
/** Assets must be pre-cropped. Omit contentRect or use the full PNG bounds. */
export function assemble(
  layout: UiAssemblyLayout,
  correction?: unknown
): Promise<{ ui: AssembledUi; report: Record<string, unknown> }>;
export function checkDocument(input: {
  tree: unknown;
  file?: string;
  resourceExists?: (path: string) => boolean;
}): UiCheckResult;
