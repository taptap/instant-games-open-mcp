import type { CanvasHostCapabilities } from './capabilities.js';
import type { CanvasPlatform } from '../contracts/platform.js';
import type { CanvasCommand } from '../contracts.js';
import type { prepareCanvasNodeUpdatesWithValidation } from '../features/automation.js';
import type { CanvasDocument, CanvasEdge, CanvasNode } from '../contracts.js';
import {
  canvasAutomationSnapshot,
  validateCanvasCommandStructure,
} from '../features/automation.js';
import { invalidateCanvasDependents } from '../features/templateWorkflow.js';
import {
  setUiRecognitionMode,
  uiRecognitionSource,
  selectedUiRecognition,
} from '../features/uiRecognition.js';
import {
  applyCanvasReferences,
  prepareCanvasReferences,
  type CanvasReferencesInput,
} from '../features/automationReferences.js';
import type { createCanvasGroupQueue } from './groupQueue.js';
import { canvasModelGroup } from '../features/model3d.js';
import { syncUiBboxWorkflow } from './uiBboxWorkflow.js';
import {
  canvasCommandInputFields,
  canvasDocumentCommandActions,
  executeDocumentCommand,
  type CanvasDocumentCommandAction,
} from '../features/documentCommands.js';
import { canvasEditorLayout } from './editorLifecycle.js';

/** Synchronously hands a document edit to a collaborative host before the page saves. */
export type CanvasDocumentCommit = (before: CanvasDocument, after: CanvasDocument) => void;

export function createCanvasAutomationUiWithHost(options: {
  capabilities?: CanvasHostCapabilities;
  platform?: CanvasPlatform;
  prepareNodeUpdates: (
    document: CanvasDocument,
    input: Record<string, unknown>
  ) => ReturnType<typeof prepareCanvasNodeUpdatesWithValidation>;
  current(): CanvasDocument | null;
  blocked(allowUnsaved?: boolean): string | undefined;
  nodeStatus(id: string): unknown;
  nodeBlocked(id: string): boolean;
  remember(): void;
  changed(): void;
  render(): void;
  save(): Promise<boolean>;
  audioCommand?(action: string, input: Record<string, unknown>): Promise<Record<string, unknown>>;
  beginDocumentCommand?(commit: CanvasDocumentCommit, action: CanvasCommand['action']): () => void;
  select(ids: string[]): void;
  selected(): string[];
  open(id: string): Promise<void>;
  create(title: string): Promise<void>;
  add(type: string): void;
  placeMark?(shape: string): { x: number; y: number; width: number; height: number };
  addDerived(type: 'sequence' | 'animation' | 'model-views' | 'model', sourceId: string): void;
  confirmModel?(id: string, reviewId: string): Promise<unknown>;
  previewModel?(id: string): unknown;
  previewImageAssets?(id: string, grid?: unknown, cut?: unknown): Promise<unknown>;
  confirmImageAssets?(id: string, reviewId: string): Promise<unknown>;
  importAsset(input: Record<string, unknown>): Promise<void>;
  exportAsset(command: CanvasCommand, node: CanvasNode): Promise<unknown>;
  addTemplate(id: string): Promise<void>;
  deleteSelected(): void;
  duplicate(): void;
  group(): void;
  connect(from: string, to: string): void;
  /** Applies one step of the page undo stack; false when the stack is empty. */
  undo?(): boolean;
  redo?(): boolean;
  /** Fills an empty image slot in place from a host-validated project image path. */
  fillSlot?(id: string, assetPath: string): Promise<void>;
  /** Replaces an existing image in place; same validation and sizing as fillSlot. */
  replaceImage?(id: string, assetPath: string): Promise<void>;
  /**
   * Removes one reference edge exactly like the page wire UI (records undo, clears draft
   * references); returns a rejection reason without changing anything.
   */
  disconnect?(edge: CanvasEdge): string | undefined;
  resetDraft(id: string): void;
  checkRecognition?(node: CanvasNode): Promise<void>;
  ensureRecognitionNote?(node: CanvasNode): void;
  recognizeUi?(node: CanvasNode, recover: boolean, attemptId?: string): Promise<boolean>;
  run(id: string): Promise<boolean>;
  retryChangedImageOnce?(id: string): Promise<boolean>;
  stop(id: string): void;
  canStop(id: string): boolean;
  query(id: string): Promise<void>;
  error(): string;
  clearError(): void;
  busyChanged(busy: boolean): void;
  queue: ReturnType<typeof createCanvasGroupQueue>;
  /** 015 stage coordinator shared with the canvas buttons. */
  ui015?: {
    isWorkflowGroup(groupId: string): boolean;
    advance(
      groupId: string,
      input?: { artText?: string[]; background?: boolean; cli?: boolean }
    ): Promise<{ status: string; stage: string; message: string; [key: string]: unknown }>;
    inspect(groupId: string): { stage: string; message: string } | undefined;
    /** True while one start is still driving the group (queue, retries or assembly). */
    active?(groupId: string): boolean;
    stop?(groupId: string): void;
    /** Final result of the run once it has finished. */
    outcome?(groupId: string): { status: string; stage: string; message: string } | undefined;
  };
}) {
  let editing = false;
  let running = false;
  document.addEventListener(
    'keydown',
    (event) => {
      if (!editing) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    true
  );
  function snapshot() {
    const current = options.current();
    const saved = current && canvasAutomationSnapshot(current);
    return current && saved
      ? JSON.parse(
          JSON.stringify({
            source: 'live',
            capturedAt: new Date().toISOString(),
            ...saved,
            blocked: options.blocked() || null,
            capabilities: options.capabilities,
            platform: options.platform,
            selectedIds: options.selected(),
            nodes: saved.nodes.map((node) => ({
              ...node,
              state: options.nodeStatus(node.id),
            })),
            queues: current.nodes
              .filter((node) => node.type === 'section')
              .map((node) => options.queue.view(node.id))
              .filter(Boolean),
          })
        )
      : null;
  }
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
  function node(id: unknown, current: CanvasDocument): CanvasNode {
    const result = current.nodes.find((node) => node.id === id);
    if (!result) throw coded('NOT_FOUND', '卡片或分组不存在。');
    return result;
  }
  async function execute(value: CanvasCommand, commit?: CanvasDocumentCommit): Promise<unknown> {
    const command = validated(() => validateCanvasCommandStructure(value));
    const current = options.current();
    if (!current || command.canvasId !== current.id)
      throw coded('NOT_FOUND', '当前画布已变化，请重新 inspect。');
    const input = command.input;
    const fields = canvasCommandInputFields();
    const documentActions = canvasDocumentCommandActions();
    if (
      commit &&
      command.action !== 'undo' &&
      command.action !== 'redo' &&
      !documentActions.includes(command.action as CanvasDocumentCommandAction)
    )
      throw invalid('当前命令不支持批次提交。');
    for (const key of Object.keys(input))
      if (!fields[command.action].includes(key)) throw invalid('不支持的 input 字段：' + key);
    if (
      ['import', 'fill-slot', 'replace-image'].includes(command.action) &&
      input.prompt !== undefined &&
      (typeof input.prompt !== 'string' || !input.prompt.trim() || input.prompt.length > 8000)
    )
      throw invalid('prompt 必须为 1～8000 字符。');
    if (input.recognition !== undefined && typeof input.recognition !== 'boolean')
      throw invalid('recognition 必须是布尔值；无识图对比请显式传 false。');
    if (input.recover !== undefined && typeof input.recover !== 'boolean')
      throw invalid('recover 必须是布尔值。');
    if (
      input.attemptId !== undefined &&
      (input.recover !== true ||
        typeof input.attemptId !== 'string' ||
        !/^[a-f0-9-]{36}$/i.test(input.attemptId))
    )
      throw invalid('attemptId 必须为原识图请求编号，并同时传入 recover: true。');
    if (command.action === 'inspect')
      return (await executeDocumentCommand(current, command, { snapshot: () => snapshot() }))
        .result;
    if (command.action === 'stop') {
      const target = node(input.id, current);
      if (target.type === 'section') {
        if (options.ui015?.isWorkflowGroup(target.id) && options.ui015.stop)
          options.ui015.stop(target.id);
        else options.queue.stop(target.id);
      } else if (options.canStop(target.id)) options.stop(target.id);
      else throw invalid('此卡片当前没有可停止的本地视频等待。');
      return { requested: true, remoteCanceled: false, snapshot: snapshot() };
    }
    if (editing || running) throw invalid('AI 操作执行中，请等待原操作完成。');
    let blocked = options.blocked(command.action === 'save');
    let expectedRevision = command.revision;
    if (blocked && command.action !== 'save' && !options.blocked(true)) {
      // Only unsaved edits block: autosave them first so commands are not refused for a pending debounce.
      if (command.action !== 'query' && command.revision !== current.revision)
        throw invalid('revision 已过期，请重新 inspect，不会覆盖人工修改。');
      const arrived = canvasEditorLayout(current);
      running = true;
      try {
        const deadline = Date.now() + 10000;
        while (blocked && !options.blocked(true)) {
          const remaining = deadline - Date.now();
          let timer: ReturnType<typeof setTimeout> | undefined;
          const saved =
            remaining > 0
              ? await Promise.race([
                  options.save(),
                  new Promise<null>((resolve) => {
                    timer = setTimeout(() => resolve(null), remaining);
                  }),
                ]).finally(() => clearTimeout(timer))
              : null;
          if (saved === null) throw invalid('画布保存超时，命令未执行，请稍后重试。');
          // Undo/redo must stay reachable to revert the edit that makes saving fail; every
          // other block (tasks, panels, drafts, other pages) is re-checked below.
          if (!saved && (command.action === 'undo' || command.action === 'redo')) {
            blocked = options.blocked(true);
            break;
          }
          if (!saved) throw invalid('画布保存失败，命令未执行；请先处理保存错误后重试。');
          if (options.current() !== current)
            throw coded('NOT_FOUND', '当前画布已变化，请重新 inspect。');
          blocked = options.blocked(false);
          if (blocked && !options.blocked(true))
            await new Promise((resolve) => setTimeout(resolve, 50));
        }
      } finally {
        running = false;
      }
      // Edits made while saving were never inspected by the caller: refuse instead of rebasing.
      if (canvasEditorLayout(current) !== arrived)
        throw invalid('revision 已过期，请重新 inspect，不会覆盖人工修改。');
      // The revision moved only because of this flush, which the caller's inspect already saw.
      expectedRevision = current.revision;
    }
    if (blocked) throw invalid(blocked);
    if (command.action !== 'query' && expectedRevision !== current.revision)
      throw invalid('revision 已过期，请重新 inspect，不会覆盖人工修改。');
    options.clearError();
    if (
      command.action === 'audio-create-draft' ||
      command.action === 'audio-create-audition-set' ||
      command.action === 'audio-apply-result'
    ) {
      if (!options.audioCommand) throw invalid('本页面未启用角色音频');
      running = true;
      options.busyChanged(true);
      try {
        const result = await options.audioCommand(command.action, input);
        if (options.current()?.id !== command.canvasId || !(await options.save()))
          throw new Error('请检查当前页面并保存台词卡');
        return { ...result, canvasId: current.id, revision: current.revision };
      } finally {
        running = false;
        options.busyChanged(false);
      }
    }
    if (command.action === 'save' || command.action === 'recognize-ui') {
      const target = command.action === 'recognize-ui' ? node(input.id, current) : undefined;
      if (target && (!target.uiRecognition || !options.recognizeUi))
        throw invalid('请选择配置了识图的设计稿或去文字卡片。');
      if (target && command.allowPaid !== true)
        throw invalid('执行识图需传入 --allow-paid；仅查询原请求请用 query。');
      running = true;
      options.busyChanged(true);
      try {
        if (
          target &&
          !(await options.recognizeUi!(
            target,
            input.recover === true,
            input.attemptId as string | undefined
          ))
        )
          throw new Error(options.error() || 'Bbox 尚未完成，请检查识图卡片。');
        if (!(await options.save())) throw new Error('保存失败，页面结果已保留，请重试 save。');
        return snapshot();
      } finally {
        running = false;
        options.busyChanged(false);
        options.render();
      }
    }
    if (
      ['preview-image-assets', 'confirm-image-assets'].includes(command.action) ||
      (command.action === 'run' && node(input.id, current).type === 'image-assets')
    ) {
      const target = node(input.id, current);
      if (
        target.type !== 'image-assets' ||
        !options.previewImageAssets ||
        !options.confirmImageAssets
      )
        throw invalid('请选择图集对应的游戏资产卡。');
      if (
        command.action === 'confirm-image-assets' &&
        (typeof input.reviewId !== 'string' || !input.reviewId)
      )
        throw invalid('请先查看网格预览，再携带当前 reviewId 确认。');
      running = true;
      options.busyChanged(true);
      try {
        return command.action === 'confirm-image-assets'
          ? await options.confirmImageAssets(target.id, input.reviewId as string)
          : await options.previewImageAssets(target.id, input.grid, input.cut);
      } finally {
        running = false;
        options.busyChanged(false);
      }
    }
    if (command.action === 'preview-model') {
      const target = node(input.id, current);
      if (target.type !== 'model' || !options.previewModel) throw invalid('请选择已交付的模型卡。');
      return options.previewModel(target.id);
    }
    if (
      command.action === 'run' ||
      command.action === 'retry-changed-image' ||
      command.action === 'query' ||
      command.action === 'confirm-model'
    ) {
      const target = node(input.id, current);
      if (command.action === 'retry-changed-image' && command.allowPaid !== true)
        throw invalid('执行单卡重试需传入 --allow-paid。');
      if (
        command.action !== 'query' &&
        command.allowPaid !== true &&
        !(target.type === 'image' && target.uiAtlasPrelayout) &&
        (target.type === 'section' ||
          ['image', 'video', 'video-source', 'model', 'model-views'].includes(target.type))
      )
        throw invalid('执行生成需传入 --allow-paid。');
      running = true;
      options.busyChanged(true);
      try {
        if (command.action === 'run' && target.type === 'mark') throw invalid('标注不能执行生成。');
        if (command.action === 'retry-changed-image') {
          if (target.type !== 'image' || !options.retryChangedImageOnce)
            throw invalid('此操作只适用于已有图片生成记录的图片卡。');
          if (!(await options.retryChangedImageOnce(target.id)))
            throw new Error(options.error() || '图片没有按当前输入完成一次受控重试。');
          if (!(await options.save()))
            throw new Error('结果已留在页面，但保存失败。请手动保存，不要重复生成。');
          return snapshot();
        }
        const bbox015 =
          target.type === 'section' &&
          (target.templateId === '7e1cb6ad-732f-4dc3-a951-000000000015' ||
            (target.templateCliOnly && target.templateSkills?.includes('maker-ui-bbox-workflow')));
        if (command.action === 'run' && bbox015) {
          if (input.recognition === false)
            throw invalid('实验模板需要当前识图结果，不能关闭识图。');
          if (
            input.artText !== undefined &&
            !(
              Array.isArray(input.artText) &&
              input.artText.length <= 120 &&
              input.artText.every((id) => typeof id === 'string')
            )
          )
            throw invalid('artText 必须是 Bbox 文字 ID 数组。');
          if (input.background !== undefined && typeof input.background !== 'boolean')
            throw invalid('background 必须是布尔值。');
          if (options.ui015) {
            // Same coordinator as the canvas button: one run drives the group to the UI.
            const advanced = await options.ui015.advance(target.id, {
              cli: true,
              ...(input.artText !== undefined ? { artText: input.artText as string[] } : {}),
              ...(input.background !== undefined
                ? { background: input.background as boolean }
                : {}),
            });
            // advance() may already have prepared, re-planned or queued work: keep these uncoded.
            if (advanced.status === 'failed') throw new Error(advanced.message);
            if (advanced.status === 'started') {
              for (;;) {
                if (options.current()?.id !== current.id)
                  throw new Error('画布已切换，原队列状态待确认。');
                const state = options.queue.view(target.id);
                const executing = state && ['queued', 'running', 'waiting'].includes(state.phase);
                if (!executing && !options.ui015.active?.(target.id)) break;
                await new Promise((resolve) => setTimeout(resolve, 250));
              }
            }
            if (!(await options.save()))
              throw new Error('结果已留在页面，但保存失败。请手动保存，不要重复生成。');
            // Report how the run ended (ready or failed), not the "started" of the first call.
            const final =
              advanced.status === 'started' ? options.ui015.outcome?.(target.id) : advanced;
            if (final?.status === 'failed') throw new Error(final.message);
            return {
              ...snapshot(),
              workflow: {
                ...advanced,
                ...(final || {}),
                current: options.ui015.inspect(target.id),
              },
            };
          }
          // Hosts without the 015 coordinator keep the two-step contract (dry run, no side effects).
          if (syncUiBboxWorkflow(structuredClone(current), target.id, false).length)
            throw invalid('请先按 Skill 执行 sync-ui-batches，再运行分组。');
        }
        if (command.action === 'run') {
          const prelayoutRecognition =
            target.uiAtlasPrelayout && uiRecognitionSource(current, target);
          if (
            target.uiAtlasPrelayout &&
            (!prelayoutRecognition || !selectedUiRecognition(prelayoutRecognition))
          )
            throw invalid('请先完成当前去文字图的识图，再执行本地预排。');
          const source =
            target.type === 'image' && !target.uiAtlasPrelayout
              ? uiRecognitionSource(current, target)
              : undefined;
          const sources =
            target.type === 'section'
              ? current.nodes.filter(
                  (item) =>
                    item.sectionId === target.id &&
                    item.uiRecognition &&
                    item.uiRecognition.inputRole !== 'design'
                )
              : source && source.uiRecognition?.inputRole !== 'design'
                ? [source]
                : [];
          const enabled = input.recognition !== false;
          if (sources.some((item) => item.uiRecognition!.enabled !== enabled)) {
            options.remember();
            for (const item of sources) setUiRecognitionMode(current, item, enabled);
            options.changed();
            options.render();
            if (!(await options.save())) throw new Error('识图开关尚未保存，未启动工作流。');
          }
          if (enabled && target.type !== 'section')
            for (const item of sources) {
              if (item.uiRecognition?.optional) continue;
              // The recognition card is the text-free output; produce it before asking AI.
              if (item.templatePending || !item.assetPath) {
                if (item.id === target.id) continue;
                if (!(await options.run(item.id)))
                  throw new Error(options.error() || '去文字尚未完成，不能识图。');
                if (!(await options.save())) throw new Error('去文字结果尚未保存，不能识图。');
                if (item.templatePending || !item.assetPath)
                  throw new Error('去文字尚未完成，不能识图。');
              }
              if (!selectedUiRecognition(item) && !(await options.run(item.id)))
                throw new Error(
                  options.error() || '两次识图未完成，请按当前识图设置完成；已有请求先查询原请求。'
                );
              if (!selectedUiRecognition(item))
                throw new Error(
                  '两次识图尚未保存 Bbox JSON（去文字卡 ' +
                    item.id +
                    '）：' +
                    item.assetPath +
                    '。请按当前识图设置完成两轮识图：本地或 ChatGPT 网页由 AI 按当前分组 templateSkills 关联的 Skill 校验回填，自定义 API 查询原请求；保存后继续，不关闭识图跳过。'
                );
            }
        }
        if (command.action === 'query') await options.query(target.id);
        else if (command.action === 'confirm-model') {
          if (
            target.type !== 'model' ||
            typeof input.reviewId !== 'string' ||
            !input.reviewId ||
            !options.confirmModel
          )
            throw invalid(
              '确认模型必须指定模型卡片及当前 reviewId，且先取得用户对全部视图的明确批准。'
            );
          await options.confirmModel(target.id, input.reviewId);
        } else if (target.type === 'section') {
          if (canvasModelGroup(current, target.id))
            throw invalid('模型流程需要人工确认角色和多视图，请分步执行卡片，不能自动批准。');
          if (options.queue.start(target.id, true) === false)
            throw new Error(options.error() || '队列未启动。');
          if (!options.queue.view(target.id)) throw new Error(options.error() || '队列未启动。');
          for (;;) {
            if (options.current() !== current) throw new Error('画布已切换，原队列状态待确认。');
            const state = options.queue.view(target.id);
            if (!state) throw new Error('队列已离开，状态待确认。');
            if (state.phase === 'complete') break;
            if (state.phase === 'paused') throw new Error(state.message);
            await new Promise((resolve) => setTimeout(resolve, 250));
          }
        } else if (!(await options.run(target.id)))
          throw new Error(options.error() || '卡片未执行；请检查上游、待处理状态和原任务。');
        if (!(await options.save()))
          throw new Error('结果已留在页面，但保存失败。请手动保存，不要重复生成。');
        return snapshot();
      } finally {
        running = false;
        options.busyChanged(false);
        options.render();
      }
    }
    editing = true;
    options.busyChanged(true);
    const wasInert = document.body.inert;
    document.body.inert = true;
    let finish: (() => void) | undefined;
    try {
      if (commit && options.beginDocumentCommand)
        finish = options.beginDocumentCommand(commit, command.action);
      if (documentActions.includes(command.action as CanvasDocumentCommandAction)) {
        await executeDocumentCommand(current, command, {
          nodeBlocked: options.nodeBlocked,
          checkRecognition: options.checkRecognition,
          prepareNodeUpdates: options.prepareNodeUpdates,
          page: {
            remember: options.remember,
            changed: options.changed,
            select: options.select,
            selected: options.selected,
            error: options.error,
            resetDraft: options.resetDraft,
            current: options.current,
            add: options.add,
            placeMark: options.placeMark,
            addDerived: options.addDerived,
            importAsset: options.importAsset,
            deleteSelected: options.deleteSelected,
            duplicate: options.duplicate,
            group: options.group,
            connect: options.connect,
            fillSlot: options.fillSlot,
            replaceImage: options.replaceImage,
            disconnect: options.disconnect,
            ensureRecognitionNote: options.ensureRecognitionNote,
          },
        });
      } else if (command.action === 'export') {
        const target = node(input.id, current);
        if (options.nodeBlocked(target.id)) throw invalid('此卡片存在待确认任务或草稿，请先处理。');
        if (
          typeof input.format !== 'string' ||
          (input.loop !== undefined && typeof input.loop !== 'boolean')
        )
          throw invalid('请选择导出 format，loop 必须为布尔值。');
        return await options.exportAsset(command, target);
      } else if (command.action === 'set-references') {
        if (typeof input.id === 'string') node(input.id, current);
        if (Array.isArray(input.sourceIds))
          for (const id of input.sourceIds) if (typeof id === 'string') node(id, current);
        const plan = validated(() =>
          prepareCanvasReferences(current, input as unknown as CanvasReferencesInput)
        );
        const sources = input.sourceIds as string[];
        if ([plan.node.id, ...sources].some(options.nodeBlocked))
          throw invalid('参考图片或目标卡片存在未确认任务或编辑草稿。');
        options.remember();
        options.resetDraft(plan.node.id);
        applyCanvasReferences(current, plan, () => crypto.randomUUID());
        invalidateCanvasDependents(current, plan.node.id);
        options.changed();
      } else if (command.action === 'create' || command.action === 'rename') {
        if (typeof input.title !== 'string' || !input.title.trim() || input.title.length > 80)
          throw invalid('画布标题必须为 1～80 字符。');
        if (command.action === 'create') await options.create(input.title);
        else {
          options.remember();
          current.title = input.title;
          options.changed();
        }
      } else if (command.action === 'open') {
        if (typeof input.id !== 'string') throw invalid('缺少目标画布 id。');
        await options.open(input.id);
      } else if (command.action === 'add-template') {
        if (typeof input.id !== 'string') throw invalid('缺少模板 id。');
        await options.addTemplate(input.id);
      } else if (command.action === 'sync-ui-batches') {
        const target = node(input.id, current);
        if (
          target.type !== 'section' ||
          !(
            typeof input.artText === 'boolean' ||
            (Array.isArray(input.artText) &&
              input.artText.length <= 120 &&
              input.artText.every((id) => typeof id === 'string'))
          ) ||
          typeof input.background !== 'boolean'
        )
          throw invalid(
            '请指定实验模板分组、artText 文字 ID 数组（或布尔值）及 background 布尔值。'
          );
        const members = current.nodes.filter((item) => item.sectionId === target.id);
        if (members.some((item) => options.nodeBlocked(item.id)))
          throw invalid('分组存在未确认任务或草稿，请先处理原任务。');
        const source = members.find((item) => item.uiRecognition?.inputRole === 'text-free');
        if (!source || !options.checkRecognition) throw invalid('缺少当前识图结果。');
        await options.checkRecognition(source);
        const next = structuredClone(current);
        const created = syncUiBboxWorkflow(
          next,
          target.id,
          input.artText as boolean | string[],
          input.background
        );
        options.remember();
        current.nodes = next.nodes;
        current.edges = next.edges;
        options.select(created.length ? created : [target.id]);
        options.changed();
      } else if (command.action === 'undo' || command.action === 'redo') {
        if (!options.undo || !options.redo) throw invalid('当前宿主未接入撤销/重做。');
        const applied = command.action === 'undo' ? options.undo() : options.redo();
        if (options.error()) throw new Error(options.error());
        if (!applied)
          throw invalid(command.action === 'undo' ? '没有可撤销的修改。' : '没有可重做的修改。');
      }
      options.render();
      const complete = finish;
      finish = undefined;
      complete?.();
      if (!(await options.save()))
        throw new Error('修改已留在页面但保存失败，请手动保存；不要重新提交此命令。');
      return { ...snapshot(), selectedIds: options.selected() };
    } finally {
      try {
        finish?.();
      } finally {
        document.body.inert = wasInert;
        editing = false;
        options.busyChanged(false);
      }
    }
  }
  return {
    execute,
    get isEditing() {
      return editing;
    },
  };
}
