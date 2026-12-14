import type { MakerQrcodePublication } from '../qrcodePreflight.js';
import type { MakerQrcodeInteraction, MakerQrcodeRecovery } from '../qrcodeInteraction.js';
import type { MakerIssueCategory, MakerMcpReportContext } from '../cli/mcpIssueReport.js';
import type { PreviewAuthMode, PreviewTarget } from '../preview/configuration.js';

export interface ConsoleProject {
  key: string;
  projectid: string;
  name: string;
  path: string;
  valid: boolean;
  missingPublicationConfig?: boolean;
  error?: string;
}

export const CONSOLE_ACTIONS = [
  'build',
  'qrcode',
  'lua-lsp.check',
  'preview.start',
  'preview.refresh',
  'preview.stop',
  'preview.install',
  'preview.update',
] as const;
export type ConsoleAction = (typeof CONSOLE_ACTIONS)[number];
export interface ConsoleProgress {
  phase: string;
  message: string;
  progress?: number;
  total?: number;
}
export interface ConsoleTask {
  reportOffer?: { category: MakerIssueCategory; fingerprint: string };
  report?: { status: 'running' | 'created' | 'unavailable' | 'unknown'; issue_url?: string };
  id: string;
  projectKey: string;
  projectName: string;
  projectPath?: string;
  projectid?: string;
  sourceTaskId?: string;
  interaction?: MakerQrcodeInteraction;
  recovery?: MakerQrcodeRecovery;
  action: ConsoleAction;
  previewTarget?: PreviewTarget;
  previewAuthMode?: PreviewAuthMode;
  status: 'running' | 'succeeded' | 'failed' | 'unknown';
  startedAt: string;
  finishedAt?: string;
  output: string;
  progress?: ConsoleProgress;
  result?: unknown;
  error?: string;
}
export type ConsoleExecutor = (options: {
  project: string;
  action: ConsoleAction | 'preview.status' | 'preview.logs' | 'issue.report';
  reportContext?: MakerMcpReportContext;
  onOutput: (text: string) => void;
  onProgress?: (progress: ConsoleProgress) => void;
  signal?: AbortSignal;
  confirmedOrientation?: 'landscape' | 'portrait';
  publication?: MakerQrcodePublication;
  confirmedBuild?: boolean;
  previewTarget?: PreviewTarget;
  previewAuthMode?: PreviewAuthMode;
}) => Promise<{ ok: boolean; unknown?: boolean; error?: string; [key: string]: unknown }>;

export class ConsoleError extends Error {
  constructor(
    message: string,
    readonly status = 400,
    readonly code?: string
  ) {
    super(message);
  }
}
