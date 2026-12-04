import type { CanvasExportDelivery, CanvasExportResult } from './exportDelivery.js';
import type { CanvasPageFeatures } from './capabilities.js';
import type { createCanvasTemplateUiWithHost } from './templateUi.js';
import type { CanvasCommand, CanvasDocument, CanvasNode, Viewport } from '../contracts.js';
import type { CanvasDocumentStore } from './store.js';
import type { createCanvasGenerationUiWithHost } from './generationUi.js';
import type { createUiRecognitionUiWithHost } from './uiRecognitionUi.js';
import type { createCanvasModelUiWithHost } from './model3dUi.js';
import type { createImageAssetsUiWithHost } from './imageAssetsUi.js';
import type { CanvasDocumentCommit, createCanvasAutomationUiWithHost } from './automationUi.js';
import type { createSequenceUiControllerWithMedia } from './sequenceUi.js';
import type { createCanvasResourceExportWithHost } from './resourceExport.js';
import type { validateUiAtlasPlanStructure } from '../features/uiAssetBindings.js';
import type { CanvasWheelMode } from './wheel.js';
import type { CanvasLogEntry } from './logUi.js';

/** Document-only draft; dialogs, frame buffers and active requests are not serialized. */
export interface CanvasEditorDraft {
  document: CanvasDocument;
  savedLayout: string;
}

export interface CanvasWorkspaceState {
  openedIds: string[];
  activeId?: string;
}

export interface CanvasEditorHandle {
  open(id: string): Promise<void>;
  setView(view: { x: number; y: number; scale: number }): void;
  current(): CanvasDocument | null;
  draft(): CanvasEditorDraft | null;
  save(): Promise<boolean>;
  /** Call before unmounting; false means the editor must remain mounted. */
  prepareLeave(): Promise<boolean>;
  execute(command: CanvasCommand): Promise<unknown>;
  /** Human asset selection may extend a dirty document; automation keeps its dirty guard. */
  importProjectAsset(input: {
    assetPath: string;
    kind: 'image' | 'video';
    title: string;
  }): Promise<void>;
  /**
   * Re-reads sprite-gen progress for every sprite group on the open canvas and mirrors new
   * outputs (e.g. after an Agent tool call). Resolves when done; a no-op unless features.spriteGen
   * is on and store.readProjectJson exists. Mirror edits autosave and are not undo steps.
   */
  syncSprites(): Promise<void>;
  /**
   * Re-reads the open canvas from the store after the host saw its file change outside the page
   * (e.g. an Agent wrote it). Skipped, resolving false, while there are unsaved edits, imports,
   * drafts or running tasks, so local work is never replaced. Keeps the viewport and the
   * selection of cards that still exist; the undo history restarts from the reloaded state.
   */
  reload(): Promise<boolean>;
  /**
   * The host shows or hides the canvas panel without unloading it. While hidden the page stops
   * sprite polling, animation frames and video playback; showing it again syncs sprites at once.
   */
  setPanelVisible(visible: boolean): void;
  /**
   * Optional: the host reports whether its asset panel is open, so the 资产 button
   * shows the right pressed state when the panel is closed from the host side.
   */
  setAssetPanelOpen?(open: boolean): void;
  /**
   * Replaces the open canvas with a document from the host (e.g. merged collaborator edits).
   * Returns false, changing nothing, when no canvas is open or `document.id` is another canvas.
   * Keeps this page's viewport, the selection of cards that still exist, the box of a card
   * being dragged or resized, and unsaved generation input (held per card id). It does not call
   * onDocumentChange for this document and adds no undo step. By default a page without unsaved
   * edits stays clean and one with unsaved edits stays dirty; `saved: true` declares the
   * document equal to the stored file (it becomes the save baseline).
   * Always present on handles from this page version; optional so hosts can detect older pages.
   */
  applyExternalDocument?(document: CanvasDocument, options?: { saved?: boolean }): boolean;
  /**
   * Hands a document command's changes to the host before the normal save.
   * Supports the shared document actions and page-owned undo / redo.
   */
  executeWithDocumentCommit?(
    command: CanvasCommand,
    commit: CanvasDocumentCommit
  ): Promise<unknown>;
  /** Canvas (world) point to page client coordinates inside the canvas frame. */
  worldToScreen?(point: { x: number; y: number }): { x: number; y: number };
  /** Page client coordinates inside the canvas frame to a canvas (world) point. */
  screenToWorld?(point: { x: number; y: number }): { x: number; y: number };
}

/**
 * Undo / redo owned by the host (e.g. per-client operation batches). When injected, the page
 * keeps no undo stacks of its own; absent, the page's whole-document snapshots are used.
 */
export interface CanvasHistoryHost {
  /**
   * One undo step: the documents before and after an edit by this page (a person or a command
   * run here). Called after the edit settles, at most once per change notification; a drag or
   * resize is one step on release. Both are copies.
   */
  record(before: CanvasDocument, after: CanvasDocument): void;
  /**
   * Returns the document to show after undoing, or null when there is nothing to undo.
   * `current` is a copy. The page keeps its own revision and viewport on the result.
   */
  undo(current: CanvasDocument): CanvasDocument | null | undefined;
  redo(current: CanvasDocument): CanvasDocument | null | undefined;
  /** The page opened or reloaded a canvas (or a template flow restarted history). */
  reset?(canvasId: string): void;
}
/** Payload of CanvasPageHost.startSpriteGen. */
export interface CanvasSpriteGenStart {
  canvasId: string;
  /** Source image card inside the sprite group. */
  nodeId: string;
  /** Matches /^[\p{L}\p{N}_-]{1,40}$/u; sprite-gen files go to .build/sprite-gen/<name>/. */
  spriteName: string;
  spriteType: 'character' | 'generic';
  /** Workspace-relative asset path of the source image. */
  sourcePath: string;
}

/** Host bindings for the existing page. Factories supply host callbacks to the shared controllers. */
export interface CanvasPageHost {
  readOnly?: boolean;
  store: CanvasDocumentStore;
  /** Hides page entry points; absent keeps every existing entry. Commands are not filtered. */
  features?: CanvasPageFeatures;
  /** Visual skin only; absent or 'default' keeps the local console look. */
  appearance?: 'default' | 'web';
  /** Browser-local tabs only; document authorization still goes through the store. */
  getWorkspaceState?(): CanvasWorkspaceState | undefined;
  setWorkspaceState?(state: CanvasWorkspaceState): void;
  getWheelMode?(): CanvasWheelMode;
  setWheelMode?(mode: CanvasWheelMode): void;
  readLogs?(canvasId: string): CanvasLogEntry[];
  writeLogs?(canvasId: string, entries: CanvasLogEntry[]): void;
  /** Optional: shows 「加入对话」 for selected image cards; absent hides the button. */
  addToChat?(items: { nodeId: string; assetPath: string }[]): Promise<void> | void;
  dragImagesToChat?(
    items: { nodeId: string; assetPath: string }[],
    point: { x: number; y: number },
    phase: 'move' | 'drop' | 'cancel'
  ): boolean;
  /**
   * Optional: shows 「从素材库添加」 in the blank-canvas menu; paths go through prepareCanvasImportedNode.
   * `kind` absent means image, except paths under assets/video/.
   */
  pickProjectImages?(): Promise<{ path: string; name: string; kind?: 'image' | 'video' }[]>;
  /**
   * Optional (Web appearance): shows a 资产 button at the start of the tab row that opens or closes the host's
   * asset panel. Assets dragged from that panel arrive as `application/x-asset` drops; the host
   * reports the panel state back through CanvasEditorHandle.setAssetPanelOpen.
   */
  toggleAssetPanel?(): void;
  /**
   * Optional (with features.spriteGen): called after 「生成精灵」 has created and saved the group
   * 「精灵：<名>」. The host opens a new chat and prefills the sprite-gen prompt; the page never
   * drives sprite-gen itself. Rejections are shown as the page error; the group stays.
   * Resolves with the new chat's id once it exists (stored on the group for 「打开生成对话」).
   */
  startSpriteGen?(input: CanvasSpriteGenStart): Promise<{ chatId?: string } | void>;
  startUiSplit?(input: {
    canvasId: string;
    nodeId: string;
    name: string;
    sourcePath: string;
  }): Promise<{ chatId?: string }>;
  downloadUiSplit?(
    name: string,
    sourcePath: string,
    canvas: { canvasId: string; groupId: string; title: string }
  ): Promise<CanvasExportResult>;
  openUiSplitEditor?(name: string, sourcePath: string): Promise<void> | void;
  /** Optional: 「打开生成对话」 in a sprite group header switches to that chat. */
  openSpriteChat?(chatId: string): Promise<void> | void;
  onReady?(editor: CanvasEditorHandle): void;
  loadFailed?(message: string): void;
  /**
   * Optional: called after every change of the open canvas (the page's markDirty), with a copy.
   * Several changes in one task are reported once; a card drag or resize is reported on release;
   * a change that leaves the persisted content equal to the last report is not reported again.
   * Not called for documents passed to applyExternalDocument.
   */
  onDocumentChange?(document: CanvasDocument): void;
  /** Optional: host-owned undo / redo (see CanvasHistoryHost). */
  history?: CanvasHistoryHost;
  /**
   * Optional: node id for a new generation result card, e.g. derived from the attempt id so
   * pages that fill the same result concurrently create the same card. An id already used on the
   * canvas is ignored. Absent: crypto.randomUUID().
   */
  nodeIdFor?(attemptId: string): string;
  /** Optional: the visible viewport changed (pan, zoom, canvas switch); world = screen inverse. */
  onViewportChange?(viewport: Viewport): void;
  /** Optional: the current selection on document open and when the set of IDs changes. */
  onSelectionChange?(ids: string[]): void;
  /** Optional: cards blocked by the editor's local task or draft state, including async changes. */
  onBusyNodesChange?(ids: string[]): void;
  /**
   * false: the local view is not persisted. Saves keep the viewport the file was opened with,
   * and panning or zooming never marks the canvas unsaved. Absent or true: unchanged.
   */
  persistViewport?: boolean;
  /** Called only after the normal authorized load. Scope drafts by user, project and canvas. */
  recoverDraft?(loaded: CanvasDocument): Promise<CanvasEditorDraft | null | undefined>;
  deliverExport: CanvasExportDelivery;
  createCanvasTemplateUi(
    options: Parameters<typeof createCanvasTemplateUiWithHost>[0]
  ): ReturnType<typeof createCanvasTemplateUiWithHost>;
  unavailableReason?: string;
  publishUnsaved(value: boolean): void;
  publishActivity(running: boolean, pendingImport?: boolean): void;
  readSource(path: string, signal: AbortSignal, failure: string): Promise<Blob>;
  connectAutomation(options: {
    current(): { id: string; revision: number } | null;
    execute(command: CanvasCommand): Promise<unknown>;
    error?(message: string): void;
    /** Whether this page is executing canvas work; other pages on the canvas become read-only. */
    busy?(): boolean;
    /** Newest saved revision of this canvas and how many other pages are executing on it. */
    peers?(info: { canvasId: string; revision: number; busyPeers: number }): void;
  }): void;
  deliverAutomationExport(
    command: Pick<CanvasCommand, 'requestId' | 'pageId'>,
    blob: Blob,
    filename: string
  ): Promise<{ path?: string } | void>;
  gameUiNextStep(canvasId: string): { skill: string; instruction: string } | undefined;
  prepareCanvasImportedNode(
    canvasId: string,
    input: Record<string, unknown>,
    mediaUrl: (path: string) => string
  ): Promise<CanvasNode>;
  validateUiAtlasPlan: typeof validateUiAtlasPlanStructure;
  downloadCanvasResource: Parameters<
    typeof createCanvasResourceExportWithHost
  >[0]['downloadResource'];
  createCanvasGenerationUi(
    options: Omit<Parameters<typeof createCanvasGenerationUiWithHost>[0], 'detectUiCutoutColor'>
  ): ReturnType<typeof createCanvasGenerationUiWithHost>;
  createUiRecognitionUi(
    options: Omit<
      Parameters<typeof createUiRecognitionUiWithHost>[0],
      'readSource' | 'webRecognitionHint' | 'localRecognitionHint' | 'localRecognitionViewHint'
    >
  ): ReturnType<typeof createUiRecognitionUiWithHost>;
  createCanvasModelUi(
    options: Omit<
      Parameters<typeof createCanvasModelUiWithHost>[0],
      'thumbnailUrl' | 'previewOrigin'
    >
  ): ReturnType<typeof createCanvasModelUiWithHost>;
  createImageAssetsUi(
    options: Omit<
      Parameters<typeof createImageAssetsUiWithHost>[0],
      'applyImageAssets' | 'imageAssetsBindingPlan' | 'openImageAtlasDialog' | 'readSource'
    >
  ): ReturnType<typeof createImageAssetsUiWithHost>;
  createCanvasAutomationUi(
    options: Omit<Parameters<typeof createCanvasAutomationUiWithHost>[0], 'prepareNodeUpdates'>
  ): ReturnType<typeof createCanvasAutomationUiWithHost>;
  createSequenceUiController(
    options: Omit<Parameters<typeof createSequenceUiControllerWithMedia>[0], 'readAtlas'>
  ): ReturnType<typeof createSequenceUiControllerWithMedia>;
  createCanvasResourceExport(
    options: Omit<
      Parameters<typeof createCanvasResourceExportWithHost>[0],
      'downloadResource' | 'openHandoff' | 'openAtlas'
    >
  ): ReturnType<typeof createCanvasResourceExportWithHost>;
}
