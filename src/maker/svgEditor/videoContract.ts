/**
 * Frozen shared contract for SVG Workbench Canvas video generation, playback,
 * Maker `create_video_task`/`query_video_task` integration, and external MCP
 * (Mivo / external Agent) push & reserve workflows.
 *
 * Zero Node dependencies: safe to import from both Node backend and browser client.
 */

export type SvgVideoProviderKind = 'maker' | 'mcp' | 'local';

export type SvgVideoMode =
  | 'text_to_video'
  | 'first_frame'
  | 'first_last_frame'
  | 'multi_modal_reference';

export type SvgVideoExecutionState =
  | 'queued'
  | 'running'
  | 'pending'
  | 'succeeded'
  | 'failed'
  | 'unknown'
  | 'stopped';

export type SvgVideoDeliveryState = 'pending' | 'downloading' | 'delivered' | 'failed';

export interface SvgVideoReferenceSnapshot {
  itemId: string;
  order: number;
  role: 'first_frame' | 'last_frame' | 'reference_image';
  imagePath: string;
  naturalWidth: number;
  naturalHeight: number;
  assetHash?: string;
}

export interface SvgVideoGenerationMeta {
  prompt?: string;
  provider?: SvgVideoProviderKind;
  mode?: SvgVideoMode;
  model?: string;
  durationSec?: number;
  ratio?: string;
  resolution?: string;
  taskId?: string;
  remoteStatus?: 'pending' | 'succeeded' | 'failed';
  credits?: number;
  nextQueryAt?: string;
  sourceItemId?: string;
  refs?: SvgVideoReferenceSnapshot[];
  attemptId?: string;
  /** Original paid submission retained when a manual upload replaces the delivery attempt. */
  paidAttemptId?: string;
  requestId?: string;
  startedAt?: string;
  updatedAt?: string;
  error?: string;
  executionState?: SvgVideoExecutionState;
  deliveryState?: SvgVideoDeliveryState;
  recoverable?: boolean;
  stopWaiting?: boolean;
  externalSource?: string;
  agentId?: string;
}

export interface SvgVideoSlotDraft {
  prompt: string;
  provider: SvgVideoProviderKind;
  mode: SvgVideoMode;
  model?: string;
  durationSec: number;
  ratio: string;
  resolution?: string;
  referenceItemIds: string[];
  updatedAt: string;
}

export interface VideoModelCapability {
  id: string;
  label: string;
  minDurationSec: number;
  maxDurationSec: number;
  creditsPerSec: number;
  resolutions: string[];
  ratios: string[];
  modes: SvgVideoMode[];
  maxReferenceImages: number;
  requiresAdaptiveRatioForFrameModes?: boolean;
}

export interface VideoCapabilitiesResponse {
  maker: {
    available: boolean;
    reason?: string;
    defaultModel?: string;
    models: VideoModelCapability[];
  };
  mcp: {
    available: true;
    modes: SvgVideoMode[];
  };
}
