import { buildLinkedPivotSway } from '../viewport.js';
import type {
  ProjectSvgEntry,
  SvgArrowStyle,
  SvgArtboardNode,
  SvgAssemblyConfig,
  SvgCanvasDocument,
  SvgCanvasEdge,
  SvgCanvasGroup,
  SvgCanvasGuide,
  SvgCanvasItem,
  SvgCanvasSummary,
  SvgEdgeSide,
} from '../model.js';
import type { SvgActionControl, SvgAssetSpec } from '../controls.js';
import { NativeTimelinePlayer } from './timelinePlayer.js';
import type { SpecDocItem } from './dialogs.js';

export interface EditorInfo {
  mode: 'project' | 'standalone';
  projectName?: string;
  storageHint: string;
  defaultDeliverDir?: string;
}

type BgMode = 'checker' | 'dark' | 'light' | 'black';

type OutlineMode = 'none' | 'white' | 'black';

export type InspectorTab = 'qa' | 'layers' | 'animations' | 'boards';

export interface NodeQaState {
  bg: BgMode;
  outline: OutlineMode;
  flipped: boolean;
  showOverlay: boolean;
  basePreviewMode: boolean;
  playbackSpeed: number;
  values: Record<string, string | boolean | number>;
  hiddenLayers: Set<string>;
  shownLayers: Set<string>;
  collapsedLayers: Set<string>;
  layerFilter: string;
  soloLayerId: string | null;
  selectedLayerPath: string | null;
  selectedLayerOrigId: string | null;
  showShapeNodes: boolean;
  viewPreset?: {
    id: string;
    camera: typeof camera;
    hidden: Set<string>;
    shown: Set<string>;
    solo: string | null;
  };
}

export interface AffineClipDriver {
  parent: Element;
  white: Element;
  clipPath?: Element;
  lash?: Element;
  origD: string;
  origLashTransform: string;
  start: [number, number];
  upper: number[][];
  lower: number[][];
  sealSlope: number;
  sealOffset: number;
  leftX: number;
  rightX: number;
  sealL: number;
  sealR: number;
}

export interface PivotDriver {
  el: Element;
  px: number;
  py: number;
  phase: number;
  ampScale: number;
  origTransform: string | null;
}

export interface TrackRuntimeAdapter {
  readonly trackCount: number;
  readonly conflictCount: number;
  readonly warnings: string[];
  applyAt(timeMs: number): void;
  invalidateCache(): void;
  restoreBase(): void;
  setTrackMuteSolo?(muted: ReadonlySet<string>, soloTrackId: string | null): void;
  getTrackMuteSolo?(): { muted: ReadonlySet<string>; soloTrackId: string | null };
  getBaseTransform?(targetId: string): string | null;
  dispose(): void;
}

export interface ArtboardRuntime {
  svg: SVGSVGElement;
  clipDrivers: AffineClipDriver[];
  pivotDrivers: PivotDriver[];
  defaultSwayDrivers: PivotDriver[];
  linkedSway: ReturnType<typeof buildLinkedPivotSway>;
  overlayGroup: SVGGElement;
  trackAdapter?: TrackRuntimeAdapter;
  origTransforms: Map<Element, string>;
  origOpacities: Map<Element, string>;
  origDisplays: Map<Element, string>;
  origDisplayAttrs: Map<Element, string | null>;
}

export const params = new URLSearchParams(window.location.search);
export const stageCoverId = params.get('renderStageCover');

export const projectKey = params.get('project') || '';

export const apiBase = projectKey
  ? '/api/projects/' + encodeURIComponent(projectKey) + '/svg-editor'
  : '/api/svg-editor';

export const camera = { left: 0, top: 0, scale: 1 };

export const minZoom = 0.25;

export const maxZoom = 4.5;

export const STROKE_COLORS = [
  undefined,
  '#000000',
  '#ffffff',
  '#f0756e',
  '#f59e0b',
  '#3fb97c',
  '#5aacfe',
  '#b794ff',
];

export const AUTO_DRAW_COLOR = 'var(--canvas-draw-ink)';

export const ARROW_APPEARANCE: Record<SvgArrowStyle, [string, string]> = {
  open: ['→', '开口箭头'],
  filled: ['➝', '实心箭头'],
  double: ['↔', '双向箭头'],
  dashed: ['⤍', '虚线箭头'],
  line: ['―', '无箭头直线'],
};

export const NOTE_COLORS = ['#fef3c7', '#dcfce7', '#dbeafe', '#fce7f3', '#ede9fe', '#ffedd5'];

export const FRAME_COLORS = ['#5aacfe', '#3fb97c', '#b794ff', '#f59e0b', '#f0756e', '#94a3b8'];

export const STAMP_PRESETS = [
  { id: 'approve', label: '通过', sub: 'APPROVED', color: '#34d399', w: 96, h: 96 },
  { id: 'revise', label: '返修', sub: 'REVISE', color: '#fb7185', w: 124, h: 64 },
  { id: 'pick', label: '优选', sub: 'PICK', color: '#fbbf24', w: 96, h: 96 },
  { id: 'todo', label: '待改', sub: 'TODO', color: '#60a5fa', w: 120, h: 62 },
  { id: 'hot', label: '重点', sub: 'FOCUS', color: '#f97316', w: 120, h: 62 },
  { id: 'discuss', label: '讨论', sub: 'DISCUSS', color: '#c084fc', w: 120, h: 62 },
];

export const selectedIds = new Set<string>();

export const selectedAssemblyPartIds = new Set<string>();

export const actionPulses = new Map<
  string,
  Map<string, { control: SvgActionControl; elapsed: number }>
>();

export const animatedArtboards = new Map<string, number>();

export type HistorySnapshot =
  | {
      kind: 'layout';
      canvasId: string;
      seq?: number;
      baseRevision?: number;
      nodes: SvgArtboardNode[];
      items: SvgCanvasItem[];
      groups: SvgCanvasGroup[];
      edges?: SvgCanvasEdge[];
      zOrder?: string[];
      guides?: SvgCanvasGuide[];
    }
  | {
      kind: 'svg-content';
      canvasId: string;
      seq?: number;
      nodeId: string;
      beforeXml: string;
      afterXml: string;
      beforeSpec?: SvgAssetSpec;
      afterSpec?: SvgAssetSpec;
    }
  | {
      kind: 'assembly';
      canvasId: string;
      seq?: number;
      nodeId: string;
      beforeAssembly: SvgAssemblyConfig;
      afterAssembly: SvgAssemblyConfig;
    }
  | {
      kind: 'artboard-spec';
      canvasId: string;
      seq?: number;
      nodeId: string;
      beforeSpec?: SvgAssetSpec;
      afterSpec?: SvgAssetSpec;
    };

export const undoStack: HistorySnapshot[] = [];

export const redoStack: HistorySnapshot[] = [];

export const inlineCache = new Map<string, { contentHash: string; specSig: string; svg: string }>();

export const rawSvgCache = new Map<string, { contentHash: string; xml: string }>();

export interface CanvasMergeConflict {
  entityType: 'node' | 'item' | 'group' | 'edge' | 'guide';
  id: string;
  kind: 'local-delete-vs-remote-edit' | 'remote-delete-vs-local-edit';
  localIntent: 'delete' | 'edit';
}

export const dirtyCanvasDrafts = new Map<string, SvgCanvasDocument>();

export const dirtyCanvasBaselines = new Map<string, SvgCanvasDocument>();

export const dirtyCanvasConflicts = new Map<string, CanvasMergeConflict[]>();

export const dirtyCanvasAssemblyDraftNodes = new Map<string, Set<string>>();

export const assemblyBaseByNode = new Map<string, SvgAssemblyConfig>();

export const assemblyDraftNodes = new Set<string>();

export const assemblyEditGenByNode = new Map<string, number>();

export const qaStates = new Map<string, NodeQaState>();

export const runtimes = new Map<string, ArtboardRuntime>();

export const timelinePlayers = new Map<string, NativeTimelinePlayer>();

export const activeAnimations = new Map<string, string>();

export const mounts = new WeakMap<HTMLElement, symbol>();

export interface MoveEntry {
  id: string;
  kind: 'node' | 'item';
  startX: number;
  startY: number;
  width: number;
  height: number;
}

type ActiveInteraction =
  | { kind: 'pan'; pointerId: number; clientX: number; clientY: number }
  | {
      kind: 'marquee';
      pointerId: number;
      startClientX: number;
      startClientY: number;
      additive: boolean;
      priorSelection: Set<string>;
    }
  | {
      kind: 'move';
      pointerId: number;
      entries: MoveEntry[];
      startClientX: number;
      startClientY: number;
      boxMinX: number;
      boxMinY: number;
      boxMaxX: number;
      boxMaxY: number;
      moved: boolean;
      shiftClickIds?: string[];
    }
  | {
      kind: 'resize';
      pointerId: number;
      targetId: string;
      targetKind: 'node' | 'item';
      corner: string;
      startClientX: number;
      startClientY: number;
      startX: number;
      startY: number;
      startW: number;
      startH: number;
      moved: boolean;
    }
  | {
      kind: 'draw-box';
      pointerId: number;
      itemId: string;
      startWorldX: number;
      startWorldY: number;
    }
  | {
      kind: 'draw-pen';
      pointerId: number;
      itemId: string;
      worldPoints: Array<[number, number]>;
    }
  | {
      kind: 'draw-arrow';
      pointerId: number;
      itemId: string;
      startWorldX: number;
      startWorldY: number;
    }
  | {
      kind: 'part-move';
      pointerId: number;
      assemblyNodeId: string;
      partIndex: number;
      startClientX: number;
      startClientY: number;
      startX: number;
      startY: number;
      moved: boolean;
    }
  | {
      kind: 'part-resize';
      pointerId: number;
      assemblyNodeId: string;
      partIndex: number;
      corner: string;
      startClientX: number;
      startClientY: number;
      startX: number;
      startY: number;
      startScale: number;
      partVbW: number;
      partVbH: number;
      moved: boolean;
    }
  | {
      kind: 'part-group-move';
      pointerId: number;
      assemblyNodeId: string;
      groupId: string;
      startClientX: number;
      startClientY: number;
      startX: number;
      startY: number;
      moved: boolean;
    }
  | {
      kind: 'dock-drag';
      pointerId: number;
      targetEdge: 'bottom' | 'left' | 'right' | 'top';
      offsetRatio: number;
    }
  | {
      kind: 'multi-resize';
      pointerId: number;
      corner: string;
      entries: MoveEntry[];
      startClientX: number;
      startClientY: number;
      boxMinX: number;
      boxMinY: number;
      boxMaxX: number;
      boxMaxY: number;
      moved: boolean;
    }
  | {
      kind: 'wire-drag';
      pointerId: number;
      fromId: string;
      fromSide: SvgEdgeSide;
      startWorldX: number;
      startWorldY: number;
      currentWorldX: number;
      currentWorldY: number;
      snapTargetId?: string;
      snapTargetSide?: SvgEdgeSide;
    };

export const state = {
  markdownNodes: undefined as ((tokens: unknown[]) => DocumentFragment) | undefined,
  activeCustomSelectPopover: null as HTMLElement | null,
  activeCustomSelectOwner: null as HTMLSelectElement | null,
  editorInfo: {
    mode: projectKey ? 'project' : 'standalone',
    storageHint: projectKey ? '.maker/svg-canvases' : '~/.taptap-maker/svg-canvases',
  } as EditorInfo,
  summaries: [] as SvgCanvasSummary[],
  doc: null as SvgCanvasDocument | null,
  unavailableCanvasLink: false,
  selectedId: null as string | null,
  editingAssemblyId: null as string | null,
  editingSvgLayoutNodeId: null as string | null,
  safeAreaEnabledNodes: new Set<string>(),
  activeAssemblyPartIndex: null as number | null,
  activeAssemblyGroupId: null as string | null,
  canvasClipboard: null as {
    sourceCanvasId: string;
    nodeIds: string[];
    nodeMeta: Array<{
      id: string;
      title: string;
      x: number;
      y: number;
      width: number;
      height: number;
      spec?: SvgAssetSpec;
      assembly?: SvgArtboardNode['assembly'];
      coverTimeMs?: SvgArtboardNode['coverTimeMs'];
      groupId?: string;
    }>;
    items: SvgCanvasItem[];
    groups: SvgCanvasGroup[];
    edges?: SvgCanvasEdge[];
    zOrder?: string[];
  } | null,
  wholeCanvasClipboard: null as { sourceCanvasId: string; revision: number } | null,
  lastCanvasClipboardToken: '',
  inspectorManuallyClosed: false,
  previousAnimationTime: undefined as number | undefined,
  activeTab: 'qa' as InspectorTab,
  activeDrawColor: undefined as string | undefined,
  activeStrokeWidth: 3,
  activeArrowStyle: 'open' as SvgArrowStyle,
  activeStampId: 'approve',
  activeNoteColor: '#fef3c7',
  activeFrameColor: '#5aacfe',
  dockEdge: 'bottom' as 'bottom' | 'left' | 'right' | 'top',
  dockOffsetRatio: 0.5,
  projectSvgs: [] as ProjectSvgEntry[],
  projectSvgsLoaded: false,
  spaceHeld: false,
  savingCount: 0,
  layoutEditGen: 0,
  layoutDirty: false,
  hasDirtyLocalEdits: false,
  canvasNavGen: 0,
  historySeq: 0,
  undoInFlight: false,
  pendingAssemblyFlush: null as (() => void) | null,
  commitPendingAssemblyDrafts: null as (() => Promise<boolean>) | null,
  polling: false,
  lastExternalPollAt: Number.NEGATIVE_INFINITY,
  eventStream: undefined as EventSource | undefined,
  eventCanvasId: undefined as string | undefined,
  pendingRemoteRevision: 0,
  refreshingCanvas: false,
  cameraTimer: undefined as number | undefined,
  lastCameraSignature: '',
  selectionTimer: undefined as number | undefined,
  lastSelectionSignature: '',
  lodTimer: undefined as number | undefined,
  hotLruIds: [] as string[],
  hoveredEdgeId: undefined as string | undefined,
  hoveredConnectableId: undefined as string | undefined,
  editingEdgeId: undefined as string | undefined,
  priorWorkCamera: null as { left: number; top: number; scale: number } | null,
  minimapOpen: false,
  searchOpen: false,
  regionOverviewOpen: false,
  heldTabState: 'idle' as 'idle' | 'consumed',
  toastTimer: undefined as number | undefined,
  tooltipTimer: undefined as number | undefined,
  nudgeSaveTimer: undefined as number | undefined,
  assemblySaveTimer: undefined as number | undefined,
  animRafId: undefined as number | undefined,
  cameraAnimRafId: undefined as number | undefined,
  saveQueue: Promise.resolve() as Promise<void>,
  globalMotion: false,
  hoveredArtboard: undefined as string | undefined,
  wheelFrozen: false,
  wheelTimer: undefined as number | undefined,
  interaction: undefined as ActiveInteraction | undefined,
  pendingConfirmResolve: null as ((confirmed: boolean) => void) | null,
  cachedSpecDocs: null as SpecDocItem[] | null,
  activeSpecDocId: 'canvas-handbook',
};

export function makeItemId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function ensureItems(): SvgCanvasItem[] {
  if (!state.doc) return [];
  if (!Array.isArray(state.doc.items)) state.doc.items = [];
  return state.doc.items;
}

export function ensureEdges(): SvgCanvasEdge[] {
  if (!state.doc) return [];
  if (!Array.isArray(state.doc.edges)) state.doc.edges = [];
  return state.doc.edges;
}

export function touchHotArtboard(id: string | null | undefined) {
  if (!id) return;
  const idx = state.hotLruIds.indexOf(id);
  if (idx >= 0) state.hotLruIds.splice(idx, 1);
  state.hotLruIds.push(id);
  if (state.hotLruIds.length > 24) state.hotLruIds.shift();
}

export function setSingleSelection(id: string | null) {
  selectedIds.clear();
  if (id) selectedIds.add(id);
  state.selectedId = id && state.doc?.nodes.some((n) => n.id === id) ? id : null;
}

export function syncPrimarySelectedId() {
  if (!state.doc) {
    state.selectedId = null;
    return;
  }
  const existsInDoc = (id: string) =>
    state.doc!.nodes.some((n) => n.id === id) || (state.doc!.items || []).some((i) => i.id === id);
  if (state.selectedId && selectedIds.has(state.selectedId) && existsInDoc(state.selectedId)) {
    return;
  }
  let found: string | null = null;
  for (const id of selectedIds) {
    if (state.doc.nodes.some((n) => n.id === id)) found = id;
  }
  if (!found) {
    for (const id of selectedIds) {
      if ((state.doc.items || []).some((i) => i.id === id)) found = id;
    }
  }
  state.selectedId = found;
}

export function selectedNode(): SvgArtboardNode | undefined {
  if (!state.doc || !state.selectedId) return undefined;
  return state.doc.nodes.find((node) => node.id === state.selectedId);
}
