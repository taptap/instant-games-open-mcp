/**
 * Shared contract types for SVG Workbench image generation, editing,
 * references, durable job ledger, and provider capabilities.
 *
 * Kept dependency-free so backend store, backend routes, and browser client
 * all import the exact same contract without circular dependencies.
 */

export const SVG_IMAGE_OPERATIONS = [
  'generate',
  'edit',
  'inpaint',
  'outpaint',
  'cutout',
  'upscale',
  'variant',
] as const;
export type SvgImageOperation = (typeof SVG_IMAGE_OPERATIONS)[number];

export const SVG_IMAGE_PROVIDERS = ['maker', 'custom', 'mcp', 'local'] as const;
export type SvgImageProviderKind = (typeof SVG_IMAGE_PROVIDERS)[number];

export const SVG_IMAGE_EXECUTION_STATES = [
  'queued',
  'running',
  'succeeded',
  'failed',
  'unknown',
  'stopped',
] as const;
export type SvgImageExecutionState = (typeof SVG_IMAGE_EXECUTION_STATES)[number];

export const SVG_IMAGE_DELIVERY_STATES = ['pending', 'delivered', 'failed'] as const;
export type SvgImageDeliveryState = (typeof SVG_IMAGE_DELIVERY_STATES)[number];

export const SVG_IMAGE_REFERENCE_ROLES = ['source', 'reference', 'style', 'mask'] as const;
export type SvgImageReferenceRole = (typeof SVG_IMAGE_REFERENCE_ROLES)[number];

export interface SvgImageCropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SvgImageOutpaintPads {
  top: number;
  right: number;
  bottom: number;
  left: number;
  targetAspectRatio?: string;
}

export interface SvgImageRegionMask {
  bbox: SvgImageCropRect;
  maskArtifactId?: string;
  annotatedArtifactId?: string;
  polygonCount?: number;
  mode?: 'native-mask' | 'region-annotated' | 'bbox-prompt';
  sourceWidth?: number;
  sourceHeight?: number;
}

export interface SvgImageReferenceSnapshot {
  itemId: string;
  order: number;
  role: SvgImageReferenceRole;
  imagePath?: string;
  assetHash?: string;
  naturalWidth?: number;
  naturalHeight?: number;
  crop?: SvgImageCropRect;
}

export interface SvgImageSlotDraft {
  prompt?: string;
  negativePrompt?: string;
  provider?: SvgImageProviderKind;
  model?: string;
  aspectRatio?: string;
  quality?: string;
  targetSize?: string;
  transparent?: boolean;
  count?: number;
  operation?: SvgImageOperation;
  referenceItemIds?: string[];
  outpaint?: SvgImageOutpaintPads;
  regionMask?: SvgImageRegionMask;
  updatedAt?: string;
}

export interface ImageModelCapability {
  id: string;
  label: string;
  maxReferenceImages?: number;
  supportsTransparent?: boolean;
  supportsNativeMask?: boolean;
  supportsOutpaint?: boolean;
  supportsUpscale?: boolean;
}

export interface ImageOperationCapability {
  available: boolean;
  reason?: string;
  providerFingerprint?: string;
  tool?: string;
  defaultModel?: string;
  models: ImageModelCapability[];
  aspectRatio?: {
    required?: boolean;
    values?: string[];
  };
  quality?: string[];
  targetSizes?: string[];
  supportsTransparent?: boolean;
  supportsMultiReference?: boolean;
  maxReferenceImages?: number;
  maskSupport?: 'native' | 'region-annotated' | 'prompt-only' | 'none';
  supportsOutpaint?: boolean;
  supportsUpscale?: boolean;
  supportsBatch?: boolean;
  maxBatchCount?: number;
}

export interface ImageProviderCapabilities {
  available: boolean;
  label?: string;
  providerFingerprint?: string;
  error?: string;
  models: ImageModelCapability[];
  operations: Partial<Record<SvgImageOperation, ImageOperationCapability>>;
}

export interface ImageCapabilitiesResponse {
  configuredSource: 'maker' | 'custom' | 'local';
  configuredFingerprint: string;
  maker: ImageProviderCapabilities;
  custom: ImageProviderCapabilities;
  mcp: {
    available: true;
    label: string;
  };
}

export interface ImageJobArtifactRef {
  kind: 'remote-url' | 'local-file' | 'staged-bytes';
  url?: string;
  localPath?: string;
  stagedFile?: string;
  mimeType?: string;
  sha256?: string;
}

export interface ImageJobRecord {
  jobId: string;
  requestId: string;
  canvasId: string;
  itemId: string;
  attemptId: string;
  batchId?: string;
  batchIndex?: number;
  batchSize?: number;
  operation: SvgImageOperation;
  provider: SvgImageProviderKind;
  providerFingerprint?: string;
  model?: string;
  prompt?: string;
  negativePrompt?: string;
  aspectRatio?: string;
  quality?: string;
  targetSize?: string;
  transparent?: boolean;
  references?: SvgImageReferenceSnapshot[];
  regionMask?: SvgImageRegionMask;
  outpaint?: SvgImageOutpaintPads;
  executionState: SvgImageExecutionState;
  deliveryState: SvgImageDeliveryState;
  recoverable: boolean;
  stopWaiting?: boolean;
  error?: string;
  errorCode?: string;
  artifact?: ImageJobArtifactRef;
  createdAt: string;
  updatedAt: string;
}

export interface ImageJobReceipt {
  jobId: string;
  requestId: string;
  batchId?: string;
  batchIndex?: number;
  batchSize?: number;
  itemId: string;
  attemptId: string;
  operation: SvgImageOperation;
  executionState: SvgImageExecutionState;
  deliveryState: SvgImageDeliveryState;
  recoverable: boolean;
  deduplicated?: boolean;
  remoteStatus: SvgImageExecutionState;
}

export interface ImageArtifactUploadResult {
  artifactId: string;
  sha256: string;
  byteSize: number;
  naturalWidth: number;
  naturalHeight: number;
  mimeType: string;
}
