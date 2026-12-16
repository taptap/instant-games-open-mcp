import type { CanvasCommand, CanvasDocument, CanvasEdge, CanvasNode } from '../contracts.js';
import type { CanvasInfoSnapshot } from './automationInfo.js';
import { selectCanvasSnapshot } from './automationInfo.js';
import {
  canvasAutomationSnapshot,
  canvasNodeGeometryValue,
  prepareCanvasNodeUpdatesWithValidation,
  validateCanvasCommandStructure,
} from './automation.js';
import { canvasNeedsProcessing, invalidateCanvasDependents } from './templateWorkflow.js';
import { setUiRecognitionMode, validateUiRecognitionStructure } from './uiRecognition.js';
import { validateUiAtlasPlanStructure } from './uiAssetBindings.js';
import { resetImageFeatureCopy } from './imageFeatures.js';
import { fitImageCard } from './imageInfo.js';
import { dismissSpriteMirrors } from './spriteMirror.js';
import { appendAnimation } from './animation.js';
import { defaultSequenceSettings } from './sequenceModel.js';
import { canvasMarkFromInput } from '../core/marks.js';
import { canvasDependents, snapshotCanvasSource } from '../core/dependencies.js';
import { dismissUiSplitMembers, removeNodes, selectionDeletionIds } from '../core/edit.js';
import { canvasAppendModelNode } from './model3d.js';

/*
 * Document commands without a page.
 *
 * Every function here runs in Node as well as in the editor page: no window, document, storage,
 * canvas or media APIs. The page serializes these functions with Function#toString(), so they
 * keep no module-level state and call only other exported helpers (listed in page.ts).
 */

/** Actions executeDocumentCommand accepts; every other CanvasCommand action needs the page. */
export type CanvasDocumentCommandAction =
  | 'inspect'
  | 'add-node'
  | 'update-nodes'
  | 'delete-nodes'
  | 'duplicate'
  | 'group'
  | 'connect'
  | 'disconnect'
  | 'import'
  | 'fill-slot'
  | 'replace-image';

/** Input accepted by CanvasDocumentCommandDeps.prepareMedia (already shape-checked). */
export interface CanvasDocumentMediaInput {
  assetPath: string;
  kind: 'image' | 'video';
  title: string;
  frameSetInfo?: unknown;
  targetId?: string;
}

/** Template workflow decision for a derived sequence or animation card. */
export type CanvasDerivedTargetDecision =
  | { kind: 'create' }
  | { kind: 'reuse'; nodeId: string }
  | { kind: 'blocked'; message: string };

/**
 * Editor-page hooks. The shared editor page passes them so a command does exactly what the page
 * buttons do (selection, undo history, queues, media cache). Hosts without a page (the Maker
 * server) leave `page` out and get the pure rules below; a host that passes `page` gets the
 * document edited in place, because the hooks work on the live document.
 */
export interface CanvasDocumentCommandPageHooks {
  remember(): void;
  changed(): void;
  select(ids: string[]): void;
  selected(): string[];
  /** Last page error; a non-empty value after a hook means the hook refused the change. */
  error(): string;
  resetDraft(id: string): void;
  /** The live document after the command (deletion may replace the page document). */
  current?(): CanvasDocument | null;
  add?(type: string): void;
  placeMark?(shape: string): { x: number; y: number; width: number; height: number };
  addDerived?(type: 'sequence' | 'animation' | 'model-views' | 'model', sourceId: string): void;
  importAsset?(input: Record<string, unknown>): Promise<void>;
  deleteSelected?(): void;
  duplicate?(): void;
  group?(): void;
  connect?(from: string, to: string): void;
  fillSlot?(id: string, assetPath: string): Promise<void>;
  replaceImage?(id: string, assetPath: string): Promise<void>;
  /** Returns a refusal reason without changing anything. */
  disconnect?(edge: CanvasEdge): string | undefined;
  ensureRecognitionNote?(node: CanvasNode): void;
}

export interface CanvasDocumentCommandDeps {
  /** Ids for new cards and edges. Default: globalThis.crypto.randomUUID(). */
  createId?(): string;
  /**
   * True while a card has local work a command must not touch (running generation, unsettled
   * result, unsaved draft, queued step). Default: no card is blocked.
   */
  nodeBlocked?(id: string): boolean;
  /**
   * Position of a new card when the command gives none. Default: aligned with the left-most
   * card, 32px below the lowest one (origin on an empty canvas).
   */
  place?(request: { type: string; shape?: string }): {
    x: number;
    y: number;
    width?: number;
    height?: number;
  };
  /**
   * Validates a project asset and returns the card to insert: type, title, assetPath and the
   * decoded imageInfo / videoInfo / frameSetInfo, plus assetVersion when known. Required by
   * import, fill-slot and replace-image; absent, those commands are rejected (INVALID_ARGS).
   * A rejection without `code` is reported as INVALID_ARGS because nothing has changed yet.
   */
  prepareMedia?(input: CanvasDocumentMediaInput, purpose: 'import' | 'place'): Promise<CanvasNode>;
  /**
   * Validates a UI recognition result before update-nodes selects it. Absent, updates that
   * change uiRecognition.selectedId are rejected (INVALID_ARGS).
   */
  checkRecognition?(node: CanvasNode): Promise<void>;
  /** Node patch validation. Default: prepareCanvasNodeUpdatesWithValidation with structure checks. */
  prepareNodeUpdates?(
    document: CanvasDocument,
    input: Record<string, unknown>
  ): ReturnType<typeof prepareCanvasNodeUpdatesWithValidation>;
  /** Template rule for derived sequence/animation cards. Default: plain rule (no template). */
  resolveTarget?(
    sourceId: string,
    kind: 'sequence' | 'animation'
  ): CanvasDerivedTargetDecision | undefined;
  /** Wire removal rules; 'web' keeps the Web relationship semantics. Default: 'default'. */
  appearance?: 'default' | 'web';
  /** Only changes the connect refusal wording. Default: true. */
  videoEnabled?: boolean;
  /** inspect reads this snapshot. Default: the document alone (no live task state). */
  snapshot?(document: CanvasDocument): CanvasInfoSnapshot | null;
  page?: CanvasDocumentCommandPageHooks;
}

export interface CanvasDocumentCommandOutcome {
  /** Document after the command. Without `page` this is a new object; the input is untouched. */
  document: CanvasDocument;
  /** Whether the persisted content changed (revision and lazy imageInfo excluded). */
  changed: boolean;
  /** Selection after the command; undefined keeps the current selection. */
  selectedIds?: string[];
  /** Cards whose unsaved page drafts are now stale (a page discards them). */
  resetDraftIds: string[];
  /** inspect: the selected snapshot. */
  result?: unknown;
  /** One line for the canvas log (import / fill / replace). */
  log?: string;
}

/** Allowed `input` keys per CanvasCommand action; shared by the page and executeDocumentCommand. */
export function canvasCommandInputFields(): Record<string, string[]> {
  return {
    inspect: ['id'],
    save: [],
    'audio-create-draft': [
      'characterId',
      'sceneTag',
      'prompt',
      'voiceRevision',
      'mode',
      'category',
      'sourceId',
      'title',
      'targetLanguage',
    ],
    'audio-create-audition-set': [
      'name',
      'aliases',
      'description',
      'sampleText',
      'candidates',
      'avatarAssetPath',
    ],
    'audio-apply-result': ['nodeId', 'receiptId', 'operation'],
    'recognize-ui': ['id', 'recover', 'attemptId'],
    create: ['title'],
    open: ['id'],
    rename: ['title'],
    'add-template': ['id'],
    'add-node': [
      'type',
      'sourceId',
      'shape',
      'x',
      'y',
      'width',
      'height',
      'color',
      'stroke',
      'point',
      'direction',
      'from',
      'to',
    ],
    'sync-ui-batches': ['id', 'artText', 'background'],
    'update-nodes': ['nodes'],
    'delete-nodes': ['ids'],
    duplicate: ['ids'],
    group: ['ids'],
    connect: ['from', 'to'],
    disconnect: ['edgeId'],
    run: ['id', 'recognition', 'artText', 'background'],
    'retry-changed-image': ['id'],
    'confirm-model': ['id', 'reviewId'],
    'preview-model': ['id'],
    'preview-image-assets': ['id', 'grid', 'cut'],
    'confirm-image-assets': ['id', 'reviewId'],
    stop: ['id'],
    query: ['id'],
    import: ['assetPath', 'kind', 'title', 'prompt', 'sourceId', 'frameSetInfo', 'targetId'],
    export: ['id', 'format', 'loop'],
    'set-references': ['id', 'sourceIds', 'includeSelf'],
    undo: [],
    redo: [],
    'fill-slot': ['id', 'assetPath', 'prompt'],
    'replace-image': ['id', 'assetPath', 'prompt'],
  };
}

/** Actions executeDocumentCommand runs; the page routes exactly these through it. */
export function canvasDocumentCommandActions(): CanvasDocumentCommandAction[] {
  return [
    'inspect',
    'add-node',
    'update-nodes',
    'delete-nodes',
    'duplicate',
    'group',
    'connect',
    'disconnect',
    'import',
    'fill-slot',
    'replace-image',
  ];
}

/** A plain card as the page's add(type, point) creates it. */
export function canvasNewNode(
  type: string,
  point: { x: number; y: number },
  id: string
): CanvasNode {
  const node = {
    id,
    type,
    x: point.x,
    y: point.y,
    width: type === 'note' ? 180 : 220,
    height: type === 'note' ? 120 : 150,
    title: type === 'image' ? '图片' : type === 'video' ? '视频输入' : '便签',
  } as CanvasNode;
  if (type === 'note') node.text = '便签';
  return node;
}

/** Placement without a viewport: left-aligned, 32px below the lowest card. */
export function canvasFallbackPlacement(document: CanvasDocument): { x: number; y: number } {
  const nodes = document.nodes;
  if (!nodes.length) return { x: 0, y: 0 };
  return {
    x: Math.min(...nodes.map((node) => node.x)),
    y: Math.max(...nodes.map((node) => node.y + node.height)) + 32,
  };
}

/** Removes cards like the page's delete: mirror dismissal, dangling edges, finished flow. */
export function canvasDeleteNodes(
  document: CanvasDocument,
  ids: readonly string[]
): CanvasDocument {
  dismissSpriteMirrors(document, ids);
  dismissUiSplitMembers(document, ids);
  const next = removeNodes(document, ids);
  if (next.templateFlow && next.templateFlow.stage === 'complete') delete next.templateFlow;
  return next;
}

/** Model cards and UI split results depend on their original source chain. */
export function canvasDuplicateRefusal(
  document: CanvasDocument,
  ids: readonly string[]
): string | undefined {
  if (document.nodes.some((node) => ids.includes(node.id) && node.uiSplitRole))
    return '切分结果卡不能单独复制。';
  if (
    document.nodes.some(
      (node) => ids.indexOf(node.id) >= 0 && ['model', 'model-views'].includes(node.type)
    )
  )
    return '模型卡片依赖完整来源，请通过添加模板或另存模板创建独立流程。';
  return undefined;
}

/** Copies non-group cards 36px down-right without task state; mirrors need the page. */
export function canvasDuplicateNodes(
  document: CanvasDocument,
  ids: readonly string[],
  options: { createId(): string; beforeChange?(): void }
): { copies: CanvasNode[]; error?: undefined } | { error: string; copies?: undefined } {
  const refused = canvasDuplicateRefusal(document, ids);
  if (refused) return { error: refused };
  const originals = document.nodes.filter(
    (node) => ids.indexOf(node.id) >= 0 && node.type !== 'section'
  );
  if (!originals.length) return { error: '当前选择没有可复制的卡片。' };
  if (document.nodes.length + originals.length > 400) return { error: '画布卡片已达到容量限制。' };
  const copies = originals.map((node) => {
    const copy: CanvasNode = JSON.parse(JSON.stringify(node));
    resetImageFeatureCopy(copy, false);
    copy.id = options.createId();
    copy.x += 36;
    copy.y += 36;
    delete copy.mirror;
    delete copy.sectionId;
    delete copy.templatePending;
    if (copy.generation)
      copy.generation = { prompt: copy.generation.prompt, operation: 'generate' };
    delete copy.sourceSnapshot;
    delete copy.sourceSnapshots;
    if (copy.assetPath && copy.videoInputMode === 'first_last_frame') delete copy.videoInputMode;
    return copy;
  });
  options.beforeChange?.();
  document.nodes.push(...copies);
  return { copies };
}

/**
 * Groups cards like the page: with one group among them the others join it (the group grows),
 * otherwise a new group surrounds them. `blocked` lets the page refuse busy members.
 */
export function canvasGroupNodes(
  document: CanvasDocument,
  ids: readonly string[],
  options: {
    createId(): string;
    beforeChange?(): void;
    blocked?(mode: 'join' | 'create', memberIds: string[]): string | undefined;
  }
): { sectionId: string; error?: undefined } | { error: string; sectionId?: undefined } {
  const chosen = document.nodes.filter((node) => ids.indexOf(node.id) >= 0);
  if (chosen.some((node) => node.uiSplitRole))
    return { error: '切分结果卡不能移入其他分组，请先取消原分组。' };
  const sections = chosen.filter((node) => node.type === 'section');
  if (sections.length) {
    if (sections.length > 1) return { error: '一次只能把卡片加入一个分组，请只选中一个分组。' };
    const section = sections[0];
    const members = chosen.filter(
      (node) => node.type !== 'section' && node.sectionId !== section.id
    );
    if (!members.length) return { error: '请再选中要加入这个分组的卡片。' };
    const refused = options.blocked?.(
      'join',
      members.map((node) => node.id)
    );
    if (refused) return { error: refused };
    if (members.some((node) => node.mirror))
      return { error: '精灵镜像卡不能移动到其他分组，请先复制为普通卡片。' };
    options.beforeChange?.();
    members.forEach((node) => {
      node.sectionId = section.id;
    });
    const all = document.nodes.filter((node) => node.sectionId === section.id);
    const left = Math.min(section.x, Math.min(...all.map((node) => node.x - 28)));
    const top = Math.min(section.y, Math.min(...all.map((node) => node.y - 56)));
    const right = Math.max(
      section.x + section.width,
      Math.max(...all.map((node) => node.x + node.width + 28))
    );
    const bottom = Math.max(
      section.y + section.height,
      Math.max(...all.map((node) => node.y + node.height + 28))
    );
    section.x = left;
    section.y = top;
    section.width = right - left;
    section.height = bottom - top;
    return { sectionId: section.id };
  }
  const members = chosen;
  if (!members.length) return { error: '请先选择要放入分区的卡片。' };
  if (document.nodes.length >= 400) return { error: '画布卡片已达到容量限制。' };
  const refused = options.blocked?.(
    'create',
    members.map((node) => node.id)
  );
  if (refused) return { error: refused };
  const padding = 28;
  const left = Math.min(...members.map((node) => node.x)) - padding;
  const top = Math.min(...members.map((node) => node.y)) - padding - 28;
  const right = Math.max(...members.map((node) => node.x + node.width)) + padding;
  const bottom = Math.max(...members.map((node) => node.y + node.height)) + padding;
  options.beforeChange?.();
  const section = {
    id: options.createId(),
    type: 'section',
    x: left,
    y: top,
    width: Math.max(240, right - left),
    height: Math.max(160, bottom - top),
    title: '新分区',
  } as CanvasNode;
  document.nodes.push(section);
  members.forEach((node) => {
    node.sectionId = section.id;
  });
  return { sectionId: section.id };
}

interface CanvasConnectOptions {
  createId(): string;
  beforeChange?(): void;
  /** 'pair' runs first for both ends; 'target' runs for an image target before it changes. */
  blocked?(stage: 'pair' | 'target', ids: string[]): string | undefined;
  allowEmptySource?: boolean;
  videoEnabled?: boolean;
}

/** Image-to-image reference wire, as the page's connector. `changed: false` = already wired. */
export function canvasConnectImages(
  document: CanvasDocument,
  from: CanvasNode,
  to: CanvasNode,
  options: CanvasConnectOptions
): { changed: boolean; error?: string } {
  if (from.id === to.id) return { changed: false, error: '不能把图片连到自身。' };
  if (!from.assetPath && !options.allowEmptySource)
    return { changed: false, error: '请先生成或上传这张图片，再把它连为参考图。' };
  if (canvasNeedsProcessing(document, from))
    return { changed: false, error: '请先完成参考图片的生成或处理。' };
  const busy = options.blocked?.('target', [to.id]);
  if (busy) return { changed: false, error: busy };
  if (document.edges.some((edge) => edge.from === from.id && edge.to === to.id))
    return { changed: false };
  if (canvasDependents(document, to.id).some((node) => node.id === from.id))
    return { changed: false, error: '连线会形成循环引用。' };
  const inputs = document.edges.filter(
    (edge) => edge.to === to.id && edge.kind === 'image-variant'
  );
  const draftSource = to.generationDraft?.sourceImageId;
  const implicit =
    !to.assetPath && to.generationDraft && draftSource !== from.id
      ? !inputs.some((edge) => edge.from === draftSource) &&
        document.nodes.find((node) => node.id === draftSource && node.type === 'image')
      : undefined;
  if (inputs.length + 1 + (implicit ? 1 : 0) + (to.referenceInput?.includeSelf ? 1 : 0) > 14)
    return { changed: false, error: '参考图片最多支持 14 张。' };
  if (document.edges.length >= 799) return { changed: false, error: '画布连线已达到容量限制。' };
  options.beforeChange?.();
  if (!to.assetPath) {
    // Explicit edges replace the single draft source, so every connected image is submitted in order.
    if (implicit)
      document.edges.push({
        id: options.createId(),
        from: implicit.id,
        to: to.id,
        kind: 'image-variant',
      });
    if (to.generationDraft) delete to.generationDraft.sourceImageId;
    to.referenceInput = { includeSelf: false };
  }
  document.edges.push({ id: options.createId(), from: from.id, to: to.id, kind: 'image-variant' });
  if (to.sectionId) to.templatePending = true;
  invalidateCanvasDependents(document, to.id);
  return { changed: true };
}

/** The page's connect(): image→image references, or image→video first frames. */
export function canvasConnectNodes(
  document: CanvasDocument,
  fromId: string,
  toId: string,
  options: CanvasConnectOptions
): { changed: boolean; error?: string } {
  const refused = options.blocked?.('pair', [fromId, toId]);
  if (refused) return { changed: false, error: refused };
  const from = document.nodes.find((node) => node.id === fromId);
  const to = document.nodes.find((node) => node.id === toId);
  if (from && to && from.type === 'image' && to.type === 'image')
    return canvasConnectImages(document, from, to, options);
  if (!from || !to || from.type !== 'image' || !from.assetPath || to.type !== 'video')
    return {
      changed: false,
      error:
        options.videoEnabled !== false
          ? '首帧线只能从已导入图片连到视频输入卡。'
          : '连线只能连接两张图片。',
    };
  if (document.edges.some((edge) => edge.to === toId && edge.from === fromId))
    return { changed: false };
  options.beforeChange?.();
  document.edges = document.edges.filter((edge) => !(edge.to === toId && edge.from === fromId));
  document.edges.push({ id: options.createId(), from: fromId, to: toId, kind: 'first-frame' });
  return { changed: true };
}

/** Removes one wire with the page's follow-up rules (`web` = Web relationship semantics). */
export function canvasUnwireEdge(document: CanvasDocument, edge: CanvasEdge, web: boolean): void {
  document.edges = document.edges.filter((item) => item !== edge);
  if (edge.kind === 'workflow-step') return;
  const target = document.nodes.find((node) => node.id === edge.to);
  const unwired =
    target && !document.edges.some((item) => item.from === edge.from && item.to === edge.to);
  // A draft source would otherwise re-add the deleted reference on the next generation.
  if (unwired && target.generationDraft) {
    if (target.generationDraft.sourceImageId === edge.from)
      delete target.generationDraft.sourceImageId;
    if (target.generationDraft.sourceImageIds) {
      target.generationDraft.sourceImageIds = target.generationDraft.sourceImageIds.filter(
        (id) => id !== edge.from
      );
      if (!target.generationDraft.sourceImageIds.length)
        delete target.generationDraft.sourceImageIds;
    }
  }
  // Local template members (no draft) keep their original upstream input rule.
  if (unwired && !target.assetPath && target.type === 'image' && (web || target.generationDraft))
    target.referenceInput = target.referenceInput || { includeSelf: false };
  if (web) {
    // An AI result regenerates from its recorded inputs only until a wire is cut.
    if (
      unwired &&
      target.type === 'image' &&
      target.assetPath &&
      target.generation &&
      !target.referenceInput &&
      !target.mergeIcons &&
      !target.uiAtlasPrelayout &&
      !document.nodes.some((item) => item.id === target.sectionId && item.templateId)
    )
      target.referenceInput = { includeSelf: false };
    // Web wires are relationships: forget the source snapshot so dependents stay current.
    if (unwired && target.sourceSnapshots) {
      target.sourceSnapshots = target.sourceSnapshots.filter((item) => item.nodeId !== edge.from);
      if (!target.sourceSnapshots.length) delete target.sourceSnapshots;
    }
    if (unwired && target.sourceSnapshot && target.sourceSnapshot.nodeId === edge.from) {
      if (target.sourceSnapshots) target.sourceSnapshot = target.sourceSnapshots[0];
      else delete target.sourceSnapshot;
    }
  } else {
    if (target && target.sectionId) target.templatePending = true;
    invalidateCanvasDependents(document, edge.to);
  }
}

/** Title of an image placed from a path; local canvas-<uuid> file names read as 「图片」. */
export function canvasImageSlotTitle(assetPath: string): string {
  const named = ((assetPath.split('/').pop() || '').replace(/\.[^.]+$/, '') || '图片').slice(0, 80);
  return /^canvas-[a-f0-9-]{36}$/i.test(named) ? '图片' : named;
}

/** Puts a prepared image into a card in place; id, position, width and wires stay. */
export function canvasPlaceImage(
  slot: CanvasNode,
  prepared: CanvasNode,
  replace: boolean,
  title: string
): void {
  if (!replace) slot.title = prepared.title || title;
  slot.assetPath = prepared.assetPath;
  if (prepared.imageInfo) slot.imageInfo = prepared.imageInfo;
  else delete slot.imageInfo;
  if (prepared.assetVersion) slot.assetVersion = prepared.assetVersion;
  else delete slot.assetVersion;
  delete slot.generationDraft;
  delete slot.generation;
  delete slot.sourceSnapshot;
  delete slot.sourceSnapshots;
  // Height follows the image ratio.
  fitImageCard(slot);
}

/** The 识图元素清单 note under a recognized design; one per source. */
export function canvasEnsureRecognitionNote(
  document: CanvasDocument,
  source: CanvasNode,
  id: string
): void {
  if (document.nodes.some((node) => node.uiRecognitionSourceId === source.id)) return;
  if (document.nodes.length >= 400) throw new Error('画布卡片已达到容量限制。');
  document.nodes.push({
    id,
    type: 'note',
    title: '识图元素清单',
    x: source.x,
    y: source.y + source.height + 32,
    width: Math.max(360, source.width),
    height: 300,
    sectionId: source.sectionId,
    uiRecognitionSourceId: source.id,
  });
}

/** Same generation shape the page writes, so Web treats the card as an AI slot with this prompt. */
export function canvasRecordAgentGeneration(
  document: CanvasDocument,
  target: CanvasNode,
  prompt: string
): void {
  const sources: CanvasNode[] = [];
  for (const edge of document.edges) {
    const source = document.nodes.find((item) => item.id === edge.from);
    if (
      edge.to === target.id &&
      edge.kind === 'image-variant' &&
      source?.type === 'image' &&
      source.assetPath &&
      !sources.includes(source)
    )
      sources.push(source);
  }
  delete target.generationDraft;
  target.generation = {
    prompt,
    referenceImagePaths: [],
    parameters: {},
    operation: sources.length ? 'variant' : 'generate',
    origin: 'agent',
    ...(sources.length
      ? { sourceImageId: sources[0].id, sourceImageIds: sources.map((item) => item.id) }
      : {}),
  };
  // Snapshots pin the current sources so the result is not reported stale right away.
  const snapshots = sources.map((item) => snapshotCanvasSource(item)!);
  if (snapshots.length) {
    target.sourceSnapshot = snapshots[0];
    target.sourceSnapshots = snapshots;
    if (!target.referenceInput) target.referenceInput = { includeSelf: false };
  } else {
    delete target.sourceSnapshot;
    delete target.sourceSnapshots;
  }
}

/** Snapshot of the document alone, shaped like the page's live inspect snapshot. */
export function canvasDocumentSnapshot(document: CanvasDocument): CanvasInfoSnapshot {
  const saved = canvasAutomationSnapshot(document);
  return JSON.parse(
    JSON.stringify({
      source: 'saved',
      capturedAt: new Date().toISOString(),
      ...saved,
      blocked: null,
      selectedIds: [],
      queues: [],
    })
  );
}

/** Overwrites `target` with the top-level fields of `source`, keeping the object identity. */
export function canvasReplaceDocument(target: CanvasDocument, source: CanvasDocument): void {
  const record = target as unknown as Record<string, unknown>;
  for (const key of Object.keys(record)) if (!(key in source)) delete record[key];
  Object.assign(target, source);
}

/**
 * Runs one document command (see canvasDocumentCommandActions) and returns the new document.
 *
 * Errors carry `code: 'INVALID_ARGS'` or `'NOT_FOUND'` when nothing was executed; an error
 * without a code means the outcome is unknown (the page may already have started work).
 * The caller checks `revision`; this function does not compare it.
 *
 * Without `deps.page` the input document is never modified. With `deps.page` (the editor
 * page) the live document is edited in place through the page hooks.
 */
export async function executeDocumentCommand(
  document: CanvasDocument,
  value: CanvasCommand,
  deps: CanvasDocumentCommandDeps = {}
): Promise<CanvasDocumentCommandOutcome> {
  // Hosts map INVALID_ARGS to "rejected"; uncoded errors stay unknown because work may have started.
  function coded(code: 'INVALID_ARGS' | 'NOT_FOUND', message: string) {
    return Object.assign(new Error(message), { code });
  }
  function invalid(message: string) {
    return coded('INVALID_ARGS', message);
  }
  function validated<T>(check: () => T): T {
    try {
      return check();
    } catch (error) {
      if (error instanceof Error && !(error as Error & { code?: string }).code)
        Object.assign(error, { code: 'INVALID_ARGS' });
      throw error;
    }
  }
  function ids(input: Record<string, unknown>, current: CanvasDocument): string[] {
    if (
      !Array.isArray(input.ids) ||
      !input.ids.length ||
      input.ids.length > 400 ||
      input.ids.some((id) => typeof id !== 'string')
    )
      throw invalid('ids 必须是当前画布中存在的卡片 ID。');
    if (input.ids.some((id) => !current.nodes.some((node) => node.id === id)))
      throw coded('NOT_FOUND', 'ids 必须是当前画布中存在的卡片 ID。');
    return [...new Set(input.ids)] as string[];
  }
  function node(id: unknown, current: CanvasDocument): CanvasNode {
    const result = current.nodes.find((node) => node.id === id);
    if (!result) throw coded('NOT_FOUND', '卡片或分组不存在。');
    return result;
  }
  /** Defaults kind/title before host validation; any Unicode file name is fine, structure is not. */
  function importInput(input: Record<string, unknown>): CanvasDocumentMediaInput {
    const kind = input.kind === undefined ? 'image' : input.kind;
    if (kind !== 'image' && kind !== 'video') throw invalid('kind 只能是 image 或 video。');
    const path = input.assetPath;
    const segments = typeof path === 'string' ? path.split('/') : [];
    const extensions = kind === 'image' ? /\.(png|jpe?g|webp)$/i : /\.(mp4|mov|webm)$/i;
    if (
      typeof path !== 'string' ||
      !path ||
      path.length > 500 ||
      /[\\\0]/.test(path) ||
      segments.some((segment) => !segment || segment === '.' || segment === '..') ||
      !extensions.test(path)
    )
      throw invalid(
        kind === 'image'
          ? 'assetPath 必须是当前项目内的 PNG/JPEG/WebP 相对路径；视频请传 kind: video。'
          : 'assetPath 必须是当前项目内的 MP4/MOV/WebM 相对路径。'
      );
    if (
      input.title !== undefined &&
      (typeof input.title !== 'string' || !input.title.trim() || input.title.length > 80)
    )
      throw invalid('title 必须为 1～80 字符；省略时使用文件名。');
    const title =
      (input.title as string | undefined) ??
      (segments[segments.length - 1].replace(/\.[^.]+$/, '') || '图片').slice(0, 80);
    if (
      input.frameSetInfo !== undefined &&
      (kind !== 'image' || input.prompt !== undefined || input.sourceId !== undefined)
    )
      throw invalid('动画图集不能与视频、prompt 或 sourceId 混用。');
    return {
      assetPath: path,
      kind,
      title,
      ...(input.frameSetInfo === undefined ? {} : { frameSetInfo: input.frameSetInfo }),
      ...(input.targetId === undefined ? {} : { targetId: input.targetId as string }),
    };
  }
  function createId(): string {
    if (deps.createId) return deps.createId();
    const source = (globalThis as { crypto?: { randomUUID?(): string } }).crypto;
    if (!source || !source.randomUUID) throw new Error('缺少 createId，无法生成卡片 ID。');
    return source.randomUUID();
  }
  function placeFor(request: { type: string; shape?: string }) {
    return deps.place ? deps.place(request) : canvasFallbackPlacement(current);
  }
  async function prepared(input: CanvasDocumentMediaInput, purpose: 'import' | 'place') {
    if (!deps.prepareMedia) throw invalid('当前宿主未接入素材导入。');
    try {
      return await deps.prepareMedia(input, purpose);
    } catch (error) {
      // Nothing has changed yet, so host rejections and decode failures mean "not executed".
      if (error && typeof error === 'object' && !(error as { code?: string }).code)
        Object.assign(error, { code: 'INVALID_ARGS' });
      throw error;
    }
  }

  const command = validated(() => validateCanvasCommandStructure(value));
  if (!canvasDocumentCommandActions().includes(command.action as CanvasDocumentCommandAction))
    throw invalid('此命令需要在画布页面中执行：' + command.action);
  if (command.canvasId !== document.id)
    throw coded('NOT_FOUND', '当前画布已变化，请重新 inspect。');
  const input = command.input;
  const fields = canvasCommandInputFields();
  for (const key of Object.keys(input))
    if (!fields[command.action].includes(key)) throw invalid('不支持的 input 字段：' + key);
  if (
    ['import', 'fill-slot', 'replace-image'].includes(command.action) &&
    input.prompt !== undefined &&
    (typeof input.prompt !== 'string' || !input.prompt.trim() || input.prompt.length > 8000)
  )
    throw invalid('prompt 必须为 1～8000 字符。');

  // Read-only: no working copy.
  if (command.action === 'inspect') {
    if (input.id !== undefined && typeof input.id !== 'string')
      throw invalid('id 必须是卡片或分组标识。');
    const live = deps.snapshot ? deps.snapshot(document) : canvasDocumentSnapshot(document);
    if (!live) throw coded('NOT_FOUND', '当前画布已变化，请重新 inspect。');
    if (input.id !== undefined && !live.nodes.some((item) => item.id === input.id))
      throw coded('NOT_FOUND', '卡片或分组不存在：' + input.id);
    return {
      document,
      changed: false,
      resetDraftIds: [],
      result: selectCanvasSnapshot(live, input.id as string | undefined),
    };
  }

  const page = deps.page;
  const nodeBlocked = (id: string) => Boolean(deps.nodeBlocked && deps.nodeBlocked(id));
  const before = page ? '' : canvasDocumentLayout(document);
  // Page hooks edit the live document; without a page the input stays untouched.
  const current: CanvasDocument = page ? document : JSON.parse(JSON.stringify(document));
  let selection: string[] | undefined;
  const resetDraftIds: string[] = [];
  let log: string | undefined;
  const remember = () => page?.remember();
  const changed = () => page?.changed();
  const select = (next: string[]) => {
    selection = next;
    page?.select(next);
  };
  const selected = () => (page ? page.selected() : selection || []);
  const pageError = () => (page ? page.error() : '');
  const resetDraft = (id: string) => {
    resetDraftIds.push(id);
    page?.resetDraft(id);
  };
  const finish = (result?: unknown): CanvasDocumentCommandOutcome => {
    const document = (page && page.current && page.current()) || current;
    return {
      document,
      changed: page ? true : canvasDocumentLayout(document) !== before,
      ...(selection ? { selectedIds: selection } : {}),
      resetDraftIds,
      ...(result === undefined ? {} : { result }),
      ...(log ? { log } : {}),
    };
  };

  if (command.action === 'import') {
    if (input.targetId !== undefined) {
      if (
        typeof input.targetId !== 'string' ||
        input.sourceId !== undefined ||
        input.prompt !== undefined
      )
        throw invalid('targetId 只能用于独立导入动画或视频，不能与 sourceId 或 prompt 混用。');
      const target = node(input.targetId, current);
      if (!['animation', 'video-source'].includes(target.type) || nodeBlocked(target.id))
        throw invalid('目标不是独立导入动画/视频，或存在未确认任务和草稿。');
    } else if (current.nodes.length >= 400) throw invalid('画布卡片已达到容量限制。');
    const asset = importInput(input);
    const source = input.sourceId === undefined ? undefined : node(input.sourceId, current);
    if (source) {
      if (asset.kind !== 'image' || source.type !== 'image' || !source.assetPath)
        throw invalid('sourceId 必须是已有素材的图片，且只能用于导入图片。');
      if (nodeBlocked(source.id)) throw invalid('来源图片尚未就绪。');
      if (current.edges.length >= 799) throw invalid('画布连线已达到容量限制。');
    }
    if (input.prompt !== undefined && asset.kind !== 'image')
      throw invalid('prompt 只能用于导入图片。');
    const existing = new Set(current.nodes.map((item) => item.id));
    if (page) {
      if (!page.importAsset) throw invalid('当前宿主未接入素材导入。');
      await page.importAsset(asset as unknown as Record<string, unknown>);
    } else {
      const imported = await prepared(asset, 'import');
      if (asset.targetId !== undefined) {
        const target = current.nodes.find((item) => item.id === asset.targetId);
        if (!target) throw new Error('原卡片已不存在，素材没有替换。');
        Object.assign(target, importedCanvasMediaPatch(current, target, imported));
        select([target.id]);
      } else {
        const point = placeFor({ type: imported.type });
        imported.id = createId();
        imported.x = point.x;
        imported.y = point.y;
        current.nodes.push(imported);
        select([imported.id]);
        log =
          (asset.kind === 'video' ? '导入视频：' : '导入图片：') +
          imported.title +
          ' · ' +
          imported.assetPath;
      }
    }
    const created = current.nodes.find((item) => !existing.has(item.id));
    if (created && source) {
      // Same placement rule as the page's linked slot: right of the source, below any overlap.
      const gap = 48;
      created.x = source.x + source.width + gap;
      created.y = source.y;
      for (
        let tries = 0;
        tries < 20 &&
        current.nodes.some(
          (item) =>
            item !== created &&
            item.type !== 'section' &&
            created.x < item.x + item.width + 24 &&
            item.x < created.x + created.width + 24 &&
            created.y < item.y + item.height + 24 &&
            item.y < created.y + created.height + 24
        );
        tries++
      )
        created.y += created.height + 32;
      current.edges.push({
        id: createId(),
        from: source.id,
        to: created.id,
        kind: 'image-variant',
      });
    }
    if (created && typeof input.prompt === 'string')
      canvasRecordAgentGeneration(current, created, input.prompt);
  } else if (command.action === 'add-node') {
    if (
      !['image', 'video', 'note', 'mark', 'sequence', 'animation', 'model-views', 'model'].includes(
        String(input.type)
      )
    )
      throw invalid('不支持的卡片类型，请查询 capabilities。');
    if (current.nodes.length >= 400) throw invalid('画布卡片已达到容量限制。');
    if (input.type === 'mark') {
      if (input.sourceId !== undefined) throw invalid('标注不接受 sourceId。');
      const shape = String(input.shape);
      const placed =
        input.x === undefined && input.y === undefined
          ? page
            ? page.placeMark?.(shape)
            : canvasMarkPlacement(placeFor({ type: 'mark', shape }), shape)
          : undefined;
      const mark = validated(() =>
        canvasMarkFromInput(
          {
            ...input,
            ...(placed
              ? {
                  x: placed.x,
                  y: placed.y,
                  width: input.width === undefined ? placed.width : input.width,
                  height: input.height === undefined ? placed.height : input.height,
                }
              : {}),
          },
          createId()
        )
      );
      remember();
      current.nodes.push(mark);
      select([mark.id]);
      changed();
    } else {
      const layout: Partial<Pick<CanvasNode, 'x' | 'y' | 'width' | 'height'>> = {};
      for (const key of Object.keys(input)) {
        if (key === 'x' || key === 'y' || key === 'width' || key === 'height')
          layout[key] = validated(() =>
            canvasNodeGeometryValue(input.type as CanvasNode['type'], key, input[key])
          );
        else if (key !== 'type' && key !== 'sourceId') throw invalid(key + ' 仅适用于标注卡片。');
      }
      if (input.type === 'model' || input.type === 'model-views') {
        const source = node(input.sourceId, current);
        if (nodeBlocked(source.id)) throw invalid('来源卡片正在执行，请稍后创建。');
        if (page) {
          if (!page.addDerived) throw invalid('当前宿主未接入派生卡片。');
          page.addDerived(input.type, source.id);
        } else select([canvasAppendModelNode(current, input.type, source.id, createId).id]);
      } else if (input.type === 'sequence' || input.type === 'animation') {
        const source = node(input.sourceId, current);
        if (
          nodeBlocked(source.id) ||
          source.templatePending ||
          !source.assetPath ||
          source.type !== (input.type === 'sequence' ? 'video-source' : 'sequence')
        )
          throw invalid('派生卡片需要已就绪且类型匹配的来源。');
        if (page) {
          if (!page.addDerived) throw invalid('当前宿主未接入派生卡片。');
          page.addDerived(input.type, source.id);
          if (pageError()) throw new Error(pageError());
        } else {
          const decision = deps.resolveTarget?.(source.id, input.type);
          if (decision && decision.kind === 'blocked') throw new Error(decision.message);
          const id =
            input.type === 'sequence'
              ? canvasAppendSequence(current, source, decision, createId, placeFor)
              : appendAnimation(
                  current,
                  source.id,
                  createId(),
                  createId(),
                  decision && decision.kind === 'reuse' ? decision.nodeId : undefined
                )?.id;
          if (!id) throw new Error('来源尚未就绪，未创建派生卡片。');
          select([id]);
        }
      } else {
        if (input.sourceId !== undefined) throw invalid('此卡片不接受 sourceId。');
        if (page) {
          if (!page.add) throw invalid('当前宿主未接入新建卡片。');
          page.add(String(input.type));
        } else {
          const type = String(input.type);
          const card = canvasNewNode(type, placeFor({ type }), createId());
          if (type === 'image') {
            card.title = '图片生成槽 · 待生成';
            card.generationDraft = { operation: 'generate' };
          }
          current.nodes.push(card);
          select([card.id]);
        }
      }
      if (pageError()) throw new Error(pageError());
      const created = node(selected()[0], current);
      Object.assign(created, layout);
      changed();
    }
  } else if (command.action === 'update-nodes') {
    const updates = validated(() =>
      deps.prepareNodeUpdates
        ? deps.prepareNodeUpdates(current, input)
        : prepareCanvasNodeUpdatesWithValidation(current, input, {
            validateUiRecognition: validateUiRecognitionStructure,
            validateUiAtlasPlan: validateUiAtlasPlanStructure,
          })
    );
    if (updates.some(({ node }) => nodeBlocked(node.id)))
      throw invalid('卡片任务尚未确认或存在未保存草稿，请先处理原任务。');
    const recognized = updates.filter(
      ({ node: next }) =>
        next.uiRecognition?.selectedId !== node(next.id, current).uiRecognition?.selectedId
    );
    for (const { node: next } of recognized) {
      if (!deps.checkRecognition || (page && !page.ensureRecognitionNote))
        throw invalid('请刷新画布后写入识图清单。');
      await deps.checkRecognition(next);
    }
    remember();
    for (const update of updates) {
      const target = node(update.node.id, current);
      const previousRecognitionIds = new Set(target.uiRecognition?.results.map((item) => item.id));
      const previousDuration = target.workDurationMs || 0;
      if (update.node.uiRecognition)
        setUiRecognitionMode(current, target, update.node.uiRecognition.enabled);
      Object.assign(target, update.node);
      if (recognized.includes(update)) {
        delete target.templatePending;
        if (page) page.ensureRecognitionNote!(target);
        else canvasEnsureRecognitionNote(current, target, createId());
        const result = target.uiRecognition?.results.find(
          (item) => item.id === target.uiRecognition?.selectedId
        );
        if (result && result.durationMs > 0 && !previousRecognitionIds.has(result.id)) {
          target.workDurationMs = previousDuration + result.durationMs;
          const group = current.nodes.find((item) => item.id === target.sectionId);
          if (group?.workTimingOpen)
            group.workDurationMs = (group.workDurationMs || 0) + result.durationMs;
        }
      }
      if (update.contentChanged) {
        resetDraft(target.id);
        invalidateCanvasDependents(current, target.id);
      }
    }
    changed();
  } else if (
    command.action === 'delete-nodes' ||
    command.action === 'duplicate' ||
    command.action === 'group'
  ) {
    const requested = ids(input, current);
    // The page expands task selections inside deleteSelected. A headless
    // command must also check implicit UI split outputs before removing them.
    const chosen =
      !page && command.action === 'delete-nodes'
        ? [...selectionDeletionIds(current, new Set(requested), false, true)]
        : requested;
    if (chosen.some(nodeBlocked)) throw invalid('选中卡片存在未确认任务或草稿。');
    if (page) {
      page.select(chosen);
      const run =
        command.action === 'delete-nodes'
          ? page.deleteSelected
          : command.action === 'duplicate'
            ? page.duplicate
            : page.group;
      if (!run) throw invalid('当前宿主未接入此操作。');
      run();
      if (pageError()) throw new Error(pageError());
    } else if (command.action === 'delete-nodes') {
      canvasReplaceDocument(current, canvasDeleteNodes(current, chosen));
      select([]);
    } else if (command.action === 'duplicate') {
      if (current.nodes.some((item) => chosen.includes(item.id) && item.mirror))
        throw invalid('精灵镜像卡需要复制素材文件，请在画布页面中复制。');
      const outcome = canvasDuplicateNodes(current, chosen, { createId });
      if (outcome.error !== undefined) throw new Error(outcome.error);
      select(outcome.copies.map((item) => item.id));
    } else {
      const outcome = canvasGroupNodes(current, chosen, { createId });
      if (outcome.error !== undefined) throw new Error(outcome.error);
      select([outcome.sectionId]);
    }
  } else if (command.action === 'connect') {
    const from = node(input.from, current);
    const to = node(input.to, current);
    if (nodeBlocked(from.id) || nodeBlocked(to.id)) throw invalid('引用卡片尚未就绪。');
    if (page) {
      if (!page.connect) throw invalid('当前宿主未接入连线。');
      page.connect(from.id, to.id);
      if (pageError()) throw invalid(pageError());
    } else {
      const outcome = canvasConnectNodes(current, from.id, to.id, {
        createId,
        videoEnabled: deps.videoEnabled,
      });
      if (outcome.error) throw invalid(outcome.error);
    }
  } else if (command.action === 'fill-slot' || command.action === 'replace-image') {
    const fill = command.action === 'fill-slot';
    const target = node(input.id, current);
    if (typeof input.assetPath !== 'string' || !input.assetPath || input.assetPath.length > 500)
      throw invalid('assetPath 必须是当前项目内的图片路径。');
    if (target.type !== 'image')
      throw invalid(fill ? '只能回填空图片槽。' : 'replace-image 只能替换图片卡。');
    if (fill && target.assetPath)
      throw invalid('只能回填空图片槽；已有图片请用 replace-image 原位替换。');
    if (!fill && !target.assetPath) throw invalid('空图片槽请用 fill-slot 回填。');
    if (nodeBlocked(target.id)) throw invalid('图片卡存在生成中或未确认的任务，请先处理原任务。');
    if (page) {
      const apply = fill ? page.fillSlot : page.replaceImage;
      if (!apply) throw invalid('当前宿主未接入图片原位回填。');
      await apply(target.id, input.assetPath);
    } else {
      if (!deps.prepareMedia) throw invalid('当前宿主未接入图片原位回填。');
      const title = canvasImageSlotTitle(input.assetPath);
      const image = await prepared({ assetPath: input.assetPath, kind: 'image', title }, 'place');
      if (image.type !== 'image' || !image.assetPath) throw invalid('宿主没有返回图片素材。');
      canvasPlaceImage(target, image, !fill, title);
      log = (fill ? '回填图片：' : '替换图片：') + target.title + ' · ' + image.assetPath;
    }
    // A supplied result completes this step; only its consumers need regeneration.
    delete target.templatePending;
    if (typeof input.prompt === 'string')
      canvasRecordAgentGeneration(current, target, input.prompt);
    resetDraft(target.id);
    invalidateCanvasDependents(current, target.id);
    select([target.id]);
    changed();
  } else if (command.action === 'disconnect') {
    if (typeof input.edgeId !== 'string') throw invalid('edgeId 必须是连线 ID。');
    const edge = current.edges.find((edge) => edge.id === input.edgeId);
    if (!edge) throw coded('NOT_FOUND', '引用连线不存在。');
    if (nodeBlocked(edge.from) || nodeBlocked(edge.to)) throw invalid('引用卡片尚未就绪。');
    if (!['first-frame', 'image-variant', 'workflow-step'].includes(edge.kind))
      throw invalid('首版仅支持移除图片参考连线，派生产物来源请保留。');
    if (page && page.disconnect) {
      const reason = page.disconnect(edge);
      if (reason) throw invalid(reason);
    } else if (page) {
      remember();
      current.edges = current.edges.filter((item) => item !== edge);
      if (edge.kind !== 'workflow-step') {
        const target = node(edge.to, current);
        if (target.sectionId) target.templatePending = true;
        invalidateCanvasDependents(current, edge.to);
      }
    } else canvasUnwireEdge(current, edge, deps.appearance === 'web');
    changed();
  }
  return finish();
}

/** Media fields an import may write into an existing standalone animation or video card. */
export function importedCanvasMediaPatch(
  document: CanvasDocument,
  target: CanvasNode,
  prepared: CanvasNode
): Partial<CanvasNode> {
  if (
    !document.nodes.includes(target) ||
    !['animation', 'video-source'].includes(target.type) ||
    prepared.type !== target.type ||
    !prepared.assetPath ||
    target.generation ||
    target.generationDraft ||
    target.templateId ||
    target.templatePending ||
    target.sourceSnapshot ||
    target.sourceSnapshots ||
    target.mirror ||
    document.edges.some((edge) => edge.from === target.id || edge.to === target.id)
  )
    throw new Error(
      '只能原位更新无任务、无依赖连线的独立导入动画或视频；生成流程请使用原恢复入口。'
    );
  if (target.type === 'animation' && !prepared.frameSetInfo)
    throw new Error('缺少已校验的动画图集。');
  if (target.type === 'video-source' && !prepared.videoInfo)
    throw new Error('缺少已解码的视频信息。');
  return {
    assetPath: prepared.assetPath,
    assetVersion: prepared.assetVersion,
    ...(target.type === 'animation'
      ? { frameSetInfo: prepared.frameSetInfo }
      : { videoInfo: prepared.videoInfo }),
  };
}

/** Default mark box (centered on the placement point), as the page's placeMark. */
export function canvasMarkPlacement(
  point: { x: number; y: number; width?: number; height?: number },
  shape: string
): { x: number; y: number; width: number; height: number } {
  const width = point.width ?? (shape === 'arrow' ? 180 : 140);
  const height = point.height ?? (shape === 'arrow' ? 80 : 100);
  return { x: point.x, y: point.y, width, height };
}

/** Sequence card for a video, as the page's createFromVideo without opening the editor. */
export function canvasAppendSequence(
  document: CanvasDocument,
  source: CanvasNode,
  decision: CanvasDerivedTargetDecision | undefined,
  createId: () => string,
  place: (request: { type: string }) => { x: number; y: number }
): string | undefined {
  const targets = document.nodes.filter(
    (node) =>
      node.type === 'sequence' &&
      node.sourceVideoId === source.id &&
      document.edges.some(
        (edge) => edge.kind === 'sequence-source' && edge.from === source.id && edge.to === node.id
      )
  );
  const pending =
    decision?.kind === 'reuse'
      ? targets.find((node) => node.id === decision.nodeId)
      : decision?.kind === 'create'
        ? undefined
        : targets.find((node) => !node.assetPath && !node.frameSetInfo);
  if (pending) return pending.id;
  const position = place({ type: 'sequence' });
  const node: CanvasNode = {
    id: createId(),
    type: 'sequence',
    x: position.x,
    y: position.y,
    width: 480,
    height: 300,
    title: '视频转序列帧',
    ...(source.sectionId ? { sectionId: source.sectionId } : {}),
    sourceVideoId: source.id,
    sequenceSettings: defaultSequenceSettings(
      source.videoInfo?.duration || 0,
      source.videoInfo?.width || 512,
      source.videoInfo?.height || 512
    ),
  };
  document.nodes.push(node);
  document.edges.push({ id: createId(), from: source.id, to: node.id, kind: 'sequence-source' });
  return node.id;
}

/** Persisted-content key: revision and lazy imageInfo excluded (same as the editor layout). */
export function canvasDocumentLayout(document: CanvasDocument): string {
  const copy: Partial<CanvasDocument> = JSON.parse(JSON.stringify(document));
  delete copy.revision;
  copy.nodes?.forEach((node) => {
    delete node.imageInfo;
  });
  return JSON.stringify(copy);
}
