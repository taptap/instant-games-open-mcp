export interface UiAssemblyAsset {
  id: string;
  path: string;
  sha256: string;
  width: number;
  height: number;
  role: 'bound' | 'reserve';
  contentRect?: [number, number, number, number];
}
export interface UiAssemblyImage {
  path: string;
  sha256: string;
  width: number;
  height: number;
}
export interface UiAssemblyBbox<
  Element = { id: string; [key: string]: unknown },
  Text = { id: string; [key: string]: unknown },
> {
  version: 1;
  coordinateSpace: 'design-pixels';
  bboxFormat: 'xywh';
  screen?: { name: string; key: string };
  design: UiAssemblyImage;
  cutSource: UiAssemblyImage;
  elements: Element[];
  texts: Text[];
}
export interface UiAssemblyInput<Bbox = UiAssemblyBbox> {
  adaptation?: {
    mode: 'screen' | 'component';
    logicalShortSide?: number;
    safeArea?: boolean;
    nativeMenuInset?: boolean;
    nodes?: Record<string, Record<string, string | number | null>>;
  };
  screen?: { name: string; key: string };
  bbox: Bbox;
  assets: UiAssemblyAsset[];
  bindings: Array<{
    elementId: string;
    assetId?: string;
    pressedAssetId?: string;
    review?: string;
  }>;
  artTextBindings?: Array<{ textId: string; assetId: string }>;
  backgroundAssetId?: string;
  confirmed?: boolean;
  ui?: { id: string; bboxSha256: string };
}
