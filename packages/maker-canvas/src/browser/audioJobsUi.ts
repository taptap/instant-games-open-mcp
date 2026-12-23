import type { CanvasDocument, CanvasNode } from '../contracts.js';
import type { CanvasAudioJobInput, CanvasAudioJobs, CanvasAudioJobTask } from './store.js';
import { canvasWebSendOnEnter, openCanvasWebSlotChooser } from './webChrome.js';

interface AudioJobsUiContext {
  jobs: CanvasAudioJobs;
  ready(): void;
  world: HTMLElement;
  message(text: string, level?: 'info' | 'warning' | 'error'): void;
  /** Loads the image when the host has not prepared it yet. */
  imageUrl(path: string): Promise<string>;
  /** Saves a local picture into the project and returns its path. */
  importImage(canvasId: string, file: File): Promise<string>;
  pickProjectImages?(): Promise<Array<{ path: string; kind?: string }>>;
  uploading(nodeId: string): boolean;
  current(): CanvasDocument | null;
  blocked(): boolean;
  /** False while the host hides the canvas panel or the tab is in the background. */
  visible(): boolean;
  audioPath(path: string): boolean;
  probe(
    canvasId: string,
    path: string,
    signal: AbortSignal
  ): Promise<{
    duration?: number;
    sampleRate?: number;
    peaks?: number[];
  }>;
  fingerprint(value: string): string;
  save(): Promise<boolean>;
  remember(): void;
  changed(): void;
  /** Marks the document dirty while typing, without forcing an immediate save. */
  edited(): void;
  render(): void;
  select(ids: string[]): void;
  selected(): Set<string>;
  /** Hand mode or Space: the pointer pans the board instead of moving cards. */
  panning(): boolean;
  hideMenu(): void;
  placement(): { x: number; y: number };
}

export function createCanvasAudioJobsUi(ctx: AudioJobsUiContext) {
  const labels = {
    text_sfx: '文字生音效',
    image_sfx: '生成音效',
    separate: '分离音轨',
    text_music: '生成音乐',
  };
  const jobs = ctx.jobs;
  let operations: readonly CanvasAudioJobInput['operation'][] = [];
  const supports = (operation: CanvasAudioJobInput['operation']) => operations.includes(operation);
  let capable = false;
  // Also gates the sound effect options, which backends gained together with music.
  let musicCapable = false;
  let effectCapable = false;
  let session: { canvasId: string; controller: AbortController; dialog: HTMLDialogElement } | null =
    null;
  const unresolved = new Map<string, Set<string>>();
  const separations = new Map<
    string,
    {
      id: string;
      canvasId: string;
      sourceId: string;
      path: string;
      version?: string;
      controller: AbortController;
      x: number;
      y: number;
      /** Set once tracking stops. The card stays until it is retried or dismissed. */
      stopped?: string;
      retry?: () => void;
    }
  >();

  type Separation = NonNullable<ReturnType<typeof separations.get>>;
  interface SlotRun {
    requestId: string;
    canvasId: string;
    nodeId: string;
    operation: CanvasAudioJobInput['operation'];
    controller: AbortController;
    /** Set once polling gives up. The request stays on the card until it is queried again. */
    stopped?: string;
  }
  const SLOT_TITLE = '音效生成槽 · 待生成';
  const MUSIC_SLOT_TITLE = '音乐生成槽 · 待生成';
  const MUSIC_PROMPT_LIMIT = 500;
  const SFX_MAX_SECONDS = 120;
  const validLength = (seconds?: number) =>
    seconds === undefined || (seconds > 0 && seconds <= SFX_MAX_SECONDS);
  const slots = new Map<string, SlotRun>();
  const slotErrors = new Map<string, string>();
  /** Separations being saved, before their placeholder exists. */
  const starting = new Set<string>();
  /** Requests finished in this page; undo must not bring their pending mark back to life. */
  const settled = new Set<string>();
  let composer: {
    canvasId: string;
    nodeId: string;
    element: HTMLElement;
    refresh(node: CanvasNode): void;
  } | null = null;
  let cancelPick: (() => void) | undefined;
  /** Slots whose reference picture is still being saved. */
  const importing = new Set<string>();
  const IMAGE_PATH = /^assets\/image\/.+\.(png|jpe?g|webp)$/i;

  function matchesSource(job: { sourceId: string; path: string; version?: string }) {
    return ctx
      .current()
      ?.nodes.find(
        (node) =>
          node.id === job.sourceId &&
          node.type === 'audio' &&
          node.assetPath === job.path &&
          (!job.version || node.assetVersion?.version === job.version)
      );
  }

  function cancelSeparation(id: string) {
    const job = separations.get(id);
    if (!job) return;
    separations.delete(id);
    job.controller.abort();
    if (release(id)) ctx.changed();
  }

  function setPending(
    node: CanvasNode,
    requestId: string,
    operation: CanvasAudioJobInput['operation']
  ) {
    node.audioInfo = {
      category: 'sfx',
      duration: 0,
      ...node.audioInfo,
      receiptId: requestId,
      pendingOperation: operation,
    };
  }

  function clearMark(node: CanvasNode) {
    delete node.audioInfo?.receiptId;
    delete node.audioInfo?.pendingOperation;
  }

  /** Ends a request and drops its mark from the open canvas; other canvases are cleaned by sync(). */
  function release(requestId: string) {
    settled.add(requestId);
    const marked = ctx.current()?.nodes.filter((node) => node.audioInfo?.receiptId === requestId);
    marked?.forEach(clearMark);
    return Boolean(marked?.length);
  }

  /** The document carries the pending request, so a reload or a canvas switch picks it up here. */
  function sync(doc: CanvasDocument) {
    if (!capable) return;
    const editable = !ctx.blocked();
    const seen = new Set<string>();
    let changed = false;
    for (const node of doc.nodes) {
      if (node.type !== 'audio') continue;
      const run = slots.get(node.id);
      if (
        editable &&
        run?.canvasId === doc.id &&
        isSlot(node) &&
        node.audioInfo?.receiptId !== run.requestId
      ) {
        // Undo restored a snapshot from before the submission.
        setPending(node, run.requestId, run.operation);
        changed = true;
      }
      const id = node.audioInfo?.receiptId;
      const operation = node.audioInfo?.pendingOperation;
      if (!id || !operation || !Object.prototype.hasOwnProperty.call(labels, operation)) continue;
      // A copied card keeps the mark of its original; one request fills one card.
      if (settled.has(id) || seen.has(id)) {
        if (!editable) continue;
        clearMark(node);
        changed = true;
        continue;
      }
      seen.add(id);
      if (operation === 'separate') {
        if (node.assetPath && !separations.has(id) && !starting.has(id))
          void trackSeparation(addSeparation(id, doc.id, node));
      } else if (isSlot(node) && !run)
        void trackSlot(
          addSlotRun(id, doc.id, node.id, operation as CanvasAudioJobInput['operation'])
        );
    }
    if (changed) queueMicrotask(ctx.changed);
  }

  function positionTracks(source: CanvasNode, columns: number, rows: number) {
    const doc = ctx.current();
    const x = source.x + source.width + 64;
    let y = source.y;
    const width = columns * 400;
    const height = rows * 108;
    const occupied = [
      ...(doc?.nodes || []),
      ...Array.from(separations.values())
        .filter((job) => job.canvasId === doc?.id)
        .map((job) => ({ x: job.x, y: job.y, width: 380, height: 86 })),
    ];
    for (;;) {
      const blocks = occupied.filter(
        (node) =>
          x - 24 < node.x + node.width &&
          x + width + 24 > node.x &&
          y - 52 < node.y + node.height &&
          y + height + 24 > node.y
      );
      if (!blocks.length) return { x, y };
      y = Math.max(...blocks.map((node) => node.y + node.height)) + 54;
    }
  }

  function startSeparation(input: CanvasAudioJobInput, canvasId: string, source: CanvasNode) {
    for (const old of separations.values())
      if (old.canvasId === canvasId && old.sourceId === source.id && old.stopped && !old.retry)
        cancelSeparation(old.id);
    const job = addSeparation(input.requestId, canvasId, source);
    ctx.render();
    return job;
  }

  function addSeparation(id: string, canvasId: string, source: CanvasNode) {
    const job: Separation = {
      ...positionTracks(source, 2, 2),
      id,
      canvasId,
      sourceId: source.id,
      path: source.assetPath!,
      version: source.assetVersion?.version,
      controller: new AbortController(),
    };
    separations.set(job.id, job);
    return job;
  }

  function renderPlaceholders() {
    const doc = ctx.current();
    if (doc) sync(doc);
    for (const job of separations.values()) {
      if (job.canvasId !== doc?.id) continue;
      // The task keeps running without its source card; only the wire goes away.
      const source = matchesSource(job);
      if (source) ctx.world.append(renderWire(job, source));
      const frame = document.createElement('article');
      frame.className = 'web-audio-pending' + (job.stopped ? ' stopped' : '');
      frame.dataset.job = job.id;
      frame.style.left = job.x + 'px';
      frame.style.top = job.y + 'px';
      const title = document.createElement('span');
      title.setAttribute('role', 'status');
      title.textContent = job.stopped || '正在分离音轨';
      title.title = title.textContent;
      frame.append(title);
      if (job.retry) frame.append(button('重试', job.retry));
      // A running task cannot be cancelled, so only a stopped card can be removed.
      if (job.stopped) {
        const dismiss = button('×', () => {
          cancelSeparation(job.id);
          ctx.render();
        });
        dismiss.setAttribute('aria-label', '移除分轨占位卡');
        frame.append(dismiss);
      }
      frame
        .querySelectorAll('button')
        .forEach((item) =>
          item.addEventListener('pointerdown', (event) => event.stopPropagation())
        );
      frame.addEventListener('pointerdown', (event) => dragPlaceholder(event, job));
      ctx.world.append(frame);
    }
  }

  /** Moves the placeholder; the finished tracks land where it was left. */
  function dragPlaceholder(event: PointerEvent, job: Separation) {
    if (event.button !== 0 || ctx.panning()) return;
    event.preventDefault();
    event.stopPropagation();
    const scale = ctx.current()?.viewport.scale || 1;
    const from = { x: event.clientX, y: event.clientY, left: job.x, top: job.y };
    const move = (next: PointerEvent) => {
      if (next.pointerId !== event.pointerId) return;
      job.x = from.left + (next.clientX - from.x) / scale;
      job.y = from.top + (next.clientY - from.y) / scale;
      // Looked up each time, because a render may replace the elements during the drag.
      const find = (name: string) =>
        ctx.world.querySelector<HTMLElement>(name + '[data-job="' + job.id + '"]');
      const frame = find('.web-audio-pending');
      if (frame) {
        frame.style.left = job.x + 'px';
        frame.style.top = job.y + 'px';
      }
      const source = matchesSource(job);
      if (source) find('.web-audio-pending-wire')?.replaceWith(renderWire(job, source));
    };
    const stop = (next: PointerEvent) => {
      if (next.pointerId !== event.pointerId) return;
      document.removeEventListener('pointermove', move, true);
      document.removeEventListener('pointerup', stop, true);
      document.removeEventListener('pointercancel', stop, true);
    };
    document.addEventListener('pointermove', move, true);
    document.addEventListener('pointerup', stop, true);
    document.addEventListener('pointercancel', stop, true);
  }

  function renderWire(job: Separation, source: CanvasNode) {
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    line.setAttribute('class', 'web-audio-pending-wire');
    line.setAttribute('data-job', job.id);
    const fromX = source.x + source.width;
    const fromY = source.y + 55;
    const toY = job.y + 55;
    const left = Math.min(fromX, job.x);
    const startX = fromX - left;
    const endX = job.x - left;
    const width = Math.abs(job.x - fromX);
    const top = Math.min(fromY, toY);
    line.style.left = left + 'px';
    line.style.top = top + 'px';
    line.setAttribute('width', String(Math.max(width, 1)));
    line.setAttribute('height', String(Math.abs(fromY - toY) + 4));
    const edge = document.createElementNS(line.namespaceURI, 'path');
    const a = fromY - top + 2;
    const b = toY - top + 2;
    edge.setAttribute(
      'd',
      'M' +
        startX +
        ' ' +
        a +
        ' C' +
        width / 2 +
        ' ' +
        a +
        ',' +
        width / 2 +
        ' ' +
        b +
        ',' +
        endX +
        ' ' +
        b
    );
    line.append(edge);
    return line;
  }

  function close() {
    cancelPick?.();
    const open = session;
    session = null;
    if (!open) return;
    open.controller.abort();
    open.dialog.close();
    open.dialog.remove();
  }

  void Promise.resolve()
    .then(() => jobs.capabilities())
    .then((value) => {
      operations =
        value === true ? ['text_sfx', 'image_sfx', 'separate'] : Array.isArray(value) ? value : [];
      capable = operations.length > 0;
      musicCapable = supports('text_music');
      effectCapable = supports('text_sfx') || supports('image_sfx');
      if (capable) ctx.ready();
    })
    .catch(() => {
      capable = false;
    });

  function button(text: string, action: () => void) {
    const result = document.createElement('button');
    result.type = 'button';
    result.textContent = text;
    result.onclick = action;
    return result;
  }

  function open(title: string) {
    const doc = ctx.current();
    if (!capable || !doc || ctx.blocked()) return;
    const dialog = document.createElement('dialog');
    dialog.className = 'sequence-editor canvas-audio-jobs-dialog web-audio-dialog';
    dialog.setAttribute('aria-label', title);
    const heading = document.createElement('h2');
    heading.textContent = title;
    const body = document.createElement('div');
    const actions = document.createElement('div');
    actions.className = 'canvas-audio-jobs-actions';
    dialog.append(heading, body, actions);
    const state = { canvasId: doc.id, controller: new AbortController(), dialog };
    close();
    session = state;
    dialog.addEventListener('close', () => {
      if (session === state) close();
    });
    actions.append(button('关闭', close));
    dialog.addEventListener('keydown', (event) => event.stopPropagation());
    document.body.append(dialog);
    dialog.showModal();
    return {
      body,
      actions,
      canvasId: doc.id,
      signal: state.controller.signal,
      active: () => session === state && ctx.current()?.id === doc.id,
    };
  }

  function sourcePath(
    task: Pick<CanvasAudioJobTask, 'operation' | 'audioAssetPath' | 'imageAssetPath'>
  ) {
    return task.operation === 'separate' ? task.audioAssetPath : task.imageAssetPath;
  }

  function stableId(taskId: string, key: string) {
    const hash = ctx.fingerprint(JSON.stringify(['canvas-audio', taskId, key]));
    return (
      hash.slice(0, 8) +
      '-' +
      hash.slice(8, 12) +
      '-5' +
      hash.slice(13, 16) +
      '-8' +
      hash.slice(17, 20) +
      '-' +
      hash.slice(20)
    );
  }

  function applied(doc: CanvasDocument, taskId: string) {
    return (
      doc.deletedGenerationIds?.includes('audio:' + taskId) ||
      doc.nodes.some((node) => node.audioInfo?.audioJobId === taskId)
    );
  }

  function checkAssets(task: CanvasAudioJobTask) {
    const keys = new Set<string>();
    for (const asset of task.assets) {
      if (
        !asset.outputKey ||
        keys.has(asset.outputKey) ||
        asset.mimeType !== 'audio/mpeg' ||
        !Number.isFinite(asset.size) ||
        asset.size <= 0 ||
        !/^assets\/audio\/.+\.mp3$/i.test(asset.path) ||
        !ctx.audioPath(asset.path)
      )
        throw new Error('音频结果包含无效的项目素材。');
      keys.add(asset.outputKey);
    }
  }

  async function apply(
    task: CanvasAudioJobTask,
    panel: { active(): boolean; signal: AbortSignal },
    expectedVersion?: CanvasNode['assetVersion'],
    position?: { x: number; y: number }
  ) {
    const doc = ctx.current();
    if (!panel.active() || !doc || task.canvasId !== doc.id || !task.assets.length) return;
    if (applied(doc, task.id)) return;
    checkAssets(task);
    const isStem = task.operation === 'separate';
    const isMusic = task.operation === 'text_music';
    const groupId = stableId(task.id, 'section');
    const ids = task.assets.map((asset) => stableId(task.id, 'node:' + asset.outputKey));
    const signal = panel.signal;
    const probes = await Promise.all(
      task.assets.map((asset) => ctx.probe(doc.id, asset.path, signal))
    );
    const live = ctx.current();
    if (!panel.active() || !live || applied(live, task.id)) return;
    if (live.nodes.length + ids.length + (isStem ? 1 : 0) > 400)
      throw new Error('画布卡片已达到容量限制。');
    const addedIds = new Set(isStem ? [groupId, ...ids] : ids);
    if (live.nodes.some((node) => addedIds.has(node.id))) return;
    const source = live.nodes.find(
      (node) =>
        node.id === task.sourceNodeId &&
        node.assetPath === sourcePath(task) &&
        (isStem ? node.type === 'audio' : node.type === 'image') &&
        (!expectedVersion || node.assetVersion?.version === expectedVersion.version)
    );
    const at =
      position ||
      (source
        ? positionTracks(source, isStem ? Math.min(ids.length, 2) : 1, Math.ceil(ids.length / 2))
        : ctx.placement());
    const rows = Math.ceil(task.assets.length / 2);
    // Before the snapshot, so undoing the result does not resume the request.
    release(task.requestId);
    ctx.remember();
    if (isStem)
      live.nodes.push({
        id: groupId,
        type: 'section',
        title: '分轨混音台',
        x: at.x - 20,
        y: at.y - 52,
        width: Math.min(2, ids.length) * 400 + 20,
        height: rows * 108 + 70,
      });
    task.assets.forEach((asset, index) => {
      const meta = probes[index];
      const id = ids[index];
      live.nodes.push({
        id,
        type: 'audio',
        title: (
          asset.label || (isStem ? '音轨 ' + (index + 1) : isMusic ? '生成音乐' : '生成音效')
        ).slice(0, 80),
        assetPath: asset.path,
        x: at.x + (index % 2) * 400,
        y: at.y + Math.floor(index / 2) * 108,
        width: 380,
        height: 82,
        ...(isStem ? { sectionId: groupId } : {}),
        audioInfo: {
          ...meta,
          duration: meta.duration || 0,
          category: isStem ? 'stem' : isMusic ? 'bgm' : 'sfx',
          audioJobId: task.id,
          // Separation is charged per task, so its total stays in the task message.
          ...(isStem || task.credits === undefined ? {} : { credits: task.credits }),
          ...(isStem && source ? { sourceAudioId: source.id } : {}),
        },
      });
      if (source)
        live.edges.push({
          id: stableId(task.id, 'edge:' + asset.outputKey),
          from: source.id,
          to: id,
          kind: isStem ? 'audio-stem' : 'audio-source',
        });
    });
    ctx.changed();
    // A long task must not steal the selection after the user has moved on.
    const selected = ctx.selected();
    if (!isStem || !selected.size || (selected.size === 1 && source && selected.has(source.id)))
      ctx.select(isStem ? [groupId] : ids);
    ctx.render();
    if (!(await ctx.save()) && panel.active())
      throw new Error('结果已添加，画布保存失败。请手动保存。');
  }

  function summary(task: CanvasAudioJobTask) {
    const status = {
      running: '执行中',
      unknown: '结果待核对',
      succeeded: '已完成',
      failed: '失败',
    }[task.status];
    return (
      labels[task.operation] +
      ' · ' +
      status +
      (task.assets.length ? ' · 成功 ' + task.assets.length + ' 条' : '') +
      (task.failedTracks ? ' · 失败 ' + task.failedTracks + ' 条' : '') +
      (task.credits === undefined ? '' : ' · 积分 ' + task.credits.toLocaleString('zh-CN')) +
      (task.errorCode ? ' · ' + task.errorCode : '')
    );
  }

  function clearPending(task: CanvasAudioJobTask) {
    forgetRequest(task.canvasId, task.requestId);
  }

  function forgetRequest(canvasId: string, requestId: string) {
    const pending = unresolved.get(canvasId);
    pending?.delete(requestId);
    if (pending?.size === 0) unresolved.delete(canvasId);
  }

  /**
   * Polls until the task settles. Central reports `unknown` when the submit reply is slow while
   * the task still runs, so only `succeeded` and `failed` end the wait early.
   */
  async function follow(
    watch: { canvasId: string; signal: AbortSignal; active(): boolean; alive?(): boolean },
    requestId: string,
    task?: CanvasAudioJobTask,
    minutes = 20
  ) {
    const alive = watch.alive || watch.active;
    let deadline = Date.now() + minutes * 60 * 1000;
    let misses = 0;
    for (let tries = 0; alive() && Date.now() < deadline; tries++) {
      if (task) {
        if (task.canvasId !== watch.canvasId || task.requestId !== requestId)
          throw new Error('收到不匹配的音频任务。');
        clearPending(task);
        if (task.status === 'succeeded' || task.status === 'failed') return task;
      }
      const wait = tries === 0 ? 0 : tries < 30 ? 2000 : 5000;
      const paused = !watch.active();
      const from = Date.now();
      await new Promise((resolve) => setTimeout(resolve, wait));
      if (!alive()) return;
      // Time away does not count, so a long absence never ends the wait.
      if (paused) deadline += Date.now() - from;
      if (!watch.active()) continue;
      try {
        if (task) task = await jobs.get(watch.canvasId, task.id, watch.signal);
        else {
          task = (await jobs.list(watch.canvasId, watch.signal, requestId)).find(
            (item) => item.requestId === requestId
          );
          if (!task && ++misses >= 15) return;
        }
      } catch {
        // A failed read says nothing about the task itself; ask again.
      }
    }
    // Only an answered lookup may report a missing task; the caller then allows a new submission.
    if (!task && alive()) throw new Error('结果待核对，可重新查询');
    return task;
  }

  function stopSeparation(job: Separation, text: string, retry?: () => void) {
    if (!separations.has(job.id)) return;
    job.stopped = text;
    job.retry = retry;
    if (!retry && release(job.id)) ctx.changed();
    if (ctx.current()?.id === job.canvasId) ctx.render();
  }

  /** Follows a separation in the background and drops its tracks where the placeholder is. */
  async function trackSeparation(job: Separation, task?: CanvasAudioJobTask) {
    const alive = () => separations.has(job.id);
    const watch = {
      canvasId: job.canvasId,
      signal: job.controller.signal,
      alive,
      active: () => alive() && ctx.visible() && ctx.current()?.id === job.canvasId,
    };
    const retry = () => {
      job.stopped = job.retry = undefined;
      ctx.render();
      void trackSeparation(job, task);
    };
    let notice = '';
    try {
      task = await follow(watch, job.id, task);
      if (!alive()) return;
      if (!task || task.status === 'running' || task.status === 'unknown')
        return stopSeparation(job, '分轨结果待核对', retry);
      if (!task.assets.length) return stopSeparation(job, summary(task));
      while (alive()) {
        const doc = ctx.current();
        if (doc?.id === job.canvasId) {
          if (!applied(doc, task.id) && !ctx.blocked())
            await apply(
              task,
              watch,
              job.version ? { path: job.path, version: job.version } : undefined,
              job
            ).catch((error) => {
              // Leaving the canvas aborts the probe; it runs again after coming back.
              if (watch.active()) throw error;
            });
          const live = ctx.current();
          if (live?.id === job.canvasId && applied(live, task.id)) break;
        }
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
      if (!alive()) return;
    } catch (error) {
      notice = error instanceof Error ? error.message : '分轨结果添加失败。';
      const doc = ctx.current();
      if (!task || doc?.id !== job.canvasId || !applied(doc, task.id))
        return stopSeparation(job, notice, retry);
    }
    cancelSeparation(job.id);
    if (ctx.current()?.id !== job.canvasId) return;
    ctx.message(
      notice || summary(task!),
      notice ? 'error' : task!.failedTracks ? 'warning' : 'info'
    );
    ctx.render();
  }

  function showHistory() {
    const opened = open('音频任务历史');
    if (!opened) return;
    const panel = opened;
    const refresh = button('查询', () => {
      void query();
    });
    panel.actions.prepend(refresh);
    async function query() {
      refresh.disabled = true;
      panel.body.textContent = '正在查询原任务…';
      try {
        const result = await jobs.list(panel.canvasId, panel.signal);
        if (!panel.active()) return;
        const tasks = result.filter((task) => task.canvasId === panel.canvasId);
        tasks.forEach(clearPending);
        panel.body.textContent = tasks.length ? '' : '暂无音频任务。';
        if (unresolved.get(panel.canvasId)?.size) {
          panel.body.append('有提交尚未找到原任务，请继续查询。');
        }
        tasks.forEach((task) => {
          const row = document.createElement('p');
          renderTask(row, task);
          panel.body.append(row);
        });
      } catch {
        if (panel.active()) panel.body.textContent = '查询失败，请重试。';
      } finally {
        refresh.disabled = false;
      }
    }
    function renderTask(row: HTMLElement, task: CanvasAudioJobTask) {
      row.replaceChildren(summary(task), ' ');
      const doc = ctx.current();
      if (doc && applied(doc, task.id)) row.append('（已处理）');
      else if (doc?.nodes.some((node) => node.audioInfo?.receiptId === task.requestId))
        row.append('（完成后自动填入画布）');
      else if (task.status === 'running' || task.status === 'unknown') {
        const checkTask = button('查询此任务', () => {
          checkTask.disabled = true;
          void jobs
            .get(panel.canvasId, task.id, panel.signal)
            .then((fresh) => {
              if (!panel.active()) return;
              if (
                fresh.canvasId !== panel.canvasId ||
                fresh.id !== task.id ||
                fresh.requestId !== task.requestId
              )
                throw new Error('收到不匹配的音频任务。');
              clearPending(fresh);
              renderTask(row, fresh);
            })
            .catch(() => {
              if (panel.active()) row.append('查询失败，请重试。');
            })
            .finally(() => {
              checkTask.disabled = false;
            });
        });
        row.append(checkTask);
      } else if (task.assets.length) {
        const take = button('取回到画布', () => {
          take.disabled = true;
          void apply(task, panel)
            .then(query)
            .catch((error) => {
              if (panel.active()) row.append(String(error.message || error));
            })
            .finally(() => {
              take.disabled = false;
            });
        });
        row.append(take);
      }
    }
    void query();
  }

  function isSlot(node: CanvasNode) {
    return (
      node.type === 'audio' &&
      !node.assetPath &&
      !node.mirror &&
      (!node.audioInfo || ['sfx', 'bgm'].includes(node.audioInfo.category))
    );
  }

  function isMusicSlot(node: CanvasNode) {
    return node.audioInfo?.category === 'bgm';
  }

  function canReference(slot: CanvasNode) {
    return supports(isMusicSlot(slot) ? 'text_music' : 'image_sfx');
  }

  function findSlot(canvasId: string, nodeId: string) {
    const doc = ctx.current();
    return doc?.id === canvasId
      ? doc.nodes.find((node) => node.id === nodeId && isSlot(node))
      : undefined;
  }

  function slotImage(slot: CanvasNode) {
    const doc = ctx.current();
    const wired = doc?.edges
      .filter((edge) => edge.to === slot.id && edge.kind === 'audio-source')
      .map((edge) => edge.from);
    return doc?.nodes.find((node) => node.type === 'image' && wired?.includes(node.id));
  }

  /** The slot's single reference: a wired image card, or a picture that has no card. */
  function slotReference(slot: CanvasNode) {
    const card = slotImage(slot);
    if (card) return { nodeId: card.id, path: card.assetPath, title: card.title };
    const path = slot.audioInfo?.referenceImage;
    return path ? { nodeId: slot.id, path, title: path.split('/').pop() || '参考图' } : undefined;
  }

  function clearReference(doc: CanvasDocument, slot: CanvasNode) {
    doc.edges = doc.edges.filter((edge) => edge.to !== slot.id || edge.kind !== 'audio-source');
    delete slot.audioInfo?.referenceImage;
  }

  function fail(nodeId: string, text: string) {
    slotErrors.set(nodeId, text);
    ctx.render();
  }

  /** Uses a project picture without a card as the reference. Returns false for other targets. */
  function addImagePath(nodeId: string, path: string) {
    const doc = ctx.current();
    const slot = doc && findSlot(doc.id, nodeId);
    if (!doc || !slot || !canReference(slot)) return false;
    if (slots.has(nodeId)) return true;
    if (!IMAGE_PATH.test(path)) {
      fail(nodeId, '只能参考项目内的 PNG、JPG 或 WebP 图片。');
      return true;
    }
    ctx.remember();
    clearReference(doc, slot);
    slot.audioInfo = { category: 'sfx', duration: 0, ...slot.audioInfo, referenceImage: path };
    slotErrors.delete(nodeId);
    ctx.changed();
    ctx.render();
    return true;
  }

  /** Saves a local picture and uses it as the reference. Returns false for other targets. */
  function addImage(nodeId: string, file: File) {
    const doc = ctx.current();
    const slot = doc && findSlot(doc.id, nodeId);
    if (!doc || !slot || !canReference(slot)) return false;
    const limit = isMusicSlot(slot) ? 10 : 5;
    if (slots.has(nodeId) || importing.has(nodeId)) return true;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type))
      fail(nodeId, '参考图只接受 PNG、JPG 或 WebP。');
    else if (file.size > limit * 1024 * 1024)
      fail(nodeId, '参考图不能超过 ' + limit + ' MiB，请压缩后重试。');
    else {
      importing.add(nodeId);
      slotErrors.delete(nodeId);
      ctx.render();
      void ctx
        .importImage(doc.id, file)
        .then((path) => {
          importing.delete(nodeId);
          if (ctx.current()?.id !== doc.id || !addImagePath(nodeId, path))
            ctx.message('已离开原卡片，参考图未添加。', 'warning');
        })
        .catch((error) => {
          importing.delete(nodeId);
          fail(nodeId, error instanceof Error ? error.message : '参考图上传失败，请重试。');
        });
    }
    return true;
  }

  // Stays in the page: Android WebView may ignore input.click(), so a label opens it.
  const imageInput = document.createElement('input');
  imageInput.id = 'audio-reference-file';
  imageInput.type = 'file';
  imageInput.hidden = true;
  imageInput.accept = 'image/png,image/jpeg,image/webp';
  let imageTarget: { canvasId: string; nodeId: string } | null = null;
  imageInput.addEventListener('change', () => {
    const file = imageInput.files?.[0];
    const target = imageTarget;
    imageTarget = null;
    imageInput.value = '';
    if (file && target && ctx.current()?.id === target.canvasId) addImage(target.nodeId, file);
  });
  document.body.append(imageInput);

  function chooseReference(anchor: HTMLElement, canvasId: string, nodeId: string) {
    const items: Parameters<typeof openCanvasWebSlotChooser>[0]['items'] = [
      {
        label: '上传本地图片',
        icon: 'image',
        inputId: imageInput.id,
        run: () => {
          imageTarget = { canvasId, nodeId };
        },
      },
    ];
    const pickProjectImages = ctx.pickProjectImages;
    if (pickProjectImages)
      items.push({
        label: '从素材库选择',
        icon: 'image',
        run: () => {
          void pickProjectImages()
            .then((picked) => {
              const images = picked.filter((entry) => !entry.kind || entry.kind === 'image');
              if (!images.length || ctx.current()?.id !== canvasId) return;
              addImagePath(nodeId, images[0].path);
              if (images.length > 1) ctx.message('只支持一张参考图，已使用第一张。');
            })
            .catch((error) =>
              ctx.message(error instanceof Error ? error.message : '素材库读取失败。', 'error')
            );
        },
      });
    items.push({ label: '从画布选择', icon: 'image', run: () => pickImage(canvasId, nodeId) });
    openCanvasWebSlotChooser({
      anchor,
      label: '添加参考图',
      restoreFocus: () => anchor.focus(),
      items,
    });
  }

  // TODO(local): offer the same slot once the local host supplies store.audioJobs.
  function createSlot(image?: CanvasNode, point?: { x: number; y: number } | null) {
    const doc = ctx.current();
    if (!(effectCapable || musicCapable) || !doc) return;
    if (ctx.blocked()) return ctx.message('请先完成当前画布操作。', 'warning');
    if (doc.nodes.length >= 400) return ctx.message('画布卡片已达到容量限制。', 'warning');
    const at = point || (image ? positionTracks(image, 1, 1) : ctx.placement());
    ctx.remember();
    const id = crypto.randomUUID();
    doc.nodes.push({
      id,
      type: 'audio',
      title: effectCapable ? SLOT_TITLE : MUSIC_SLOT_TITLE,
      x: at.x,
      y: at.y,
      width: 380,
      height: 82,
      audioInfo: { category: effectCapable ? 'sfx' : 'bgm', duration: 0 },
    });
    if (image)
      doc.edges.push({ id: crypto.randomUUID(), from: image.id, to: id, kind: 'audio-source' });
    ctx.select([id]);
    ctx.changed();
    ctx.render();
  }

  /** Wires an image into an empty audio slot. Returns false when the target is not such a slot. */
  function connect(fromId: string, toId: string) {
    const doc = ctx.current();
    const slot = doc && findSlot(doc.id, toId);
    if (!doc || !slot || !canReference(slot)) return false;
    const image = doc.nodes.find((node) => node.id === fromId);
    if (!image || !isReferenceImage(image))
      ctx.message('只能参考项目内的 PNG、JPG 或 WebP 图片。', 'warning');
    else if (slots.has(slot.id)) ctx.message('正在生成，请稍后再连线。', 'warning');
    else if (slotImage(slot)?.id !== image.id) {
      ctx.remember();
      // The service takes one image, so a new wire replaces the old one.
      clearReference(doc, slot);
      doc.edges.push({
        id: crypto.randomUUID(),
        from: image.id,
        to: slot.id,
        kind: 'audio-source',
      });
      slotErrors.delete(slot.id);
      ctx.message('');
      ctx.changed();
      ctx.render();
    }
    return true;
  }

  function pickImage(canvasId: string, nodeId: string) {
    cancelPick?.();
    const hint = document.createElement('div');
    hint.className = 'canvas-reference-pick-hint';
    hint.setAttribute('role', 'status');
    hint.append('点击画布上的图片作为参考；Esc 退出', button('取消', cancel));
    document.body.append(hint);
    function cancel() {
      hint.remove();
      document.removeEventListener('pointerdown', choose, true);
      document.removeEventListener('keydown', key, true);
      cancelPick = undefined;
    }
    function key(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      cancel();
    }
    function choose(event: PointerEvent) {
      const target = event.target as Element;
      if (event.button !== 0 || hint.contains(target)) return;
      const card = target.closest?.('.card[data-id]');
      if (!findSlot(canvasId, nodeId)) return cancel();
      if (!card) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      connect(card.getAttribute('data-id') || '', nodeId);
      const slot = findSlot(canvasId, nodeId);
      if (slot && slotImage(slot)) cancel();
    }
    cancelPick = cancel;
    document.addEventListener('pointerdown', choose, true);
    document.addEventListener('keydown', key, true);
  }

  function addSlotRun(
    requestId: string,
    canvasId: string,
    nodeId: string,
    operation: SlotRun['operation']
  ) {
    const run: SlotRun = {
      requestId,
      canvasId,
      nodeId,
      operation,
      controller: new AbortController(),
    };
    slots.set(nodeId, run);
    return run;
  }

  function endSlot(run: SlotRun, error?: string) {
    if (slots.get(run.nodeId) !== run) return;
    slots.delete(run.nodeId);
    run.controller.abort();
    if (error) slotErrors.set(run.nodeId, error);
    if (release(run.requestId)) ctx.changed();
    if (ctx.current()?.id === run.canvasId) ctx.render();
  }

  async function generateSlot(canvasId: string, nodeId: string) {
    const slot = findSlot(canvasId, nodeId);
    if (!capable || !slot || slots.has(nodeId)) return;
    const prompt = (slot.audioInfo?.prompt || '').trim();
    const image = slotReference(slot);
    const music = isMusicSlot(slot);
    const operation = music ? 'text_music' : image ? 'image_sfx' : 'text_sfx';
    const problem = !prompt
      ? music
        ? '请先描述需要的音乐。'
        : '请先描述需要的音效。'
      : !supports(operation)
        ? '当前暂未开放' + (music ? '音乐生成。' : image ? '图片生音效。' : '文字生音效。')
        : music && prompt.length > MUSIC_PROMPT_LIMIT
          ? '音乐描述不能超过 ' + MUSIC_PROMPT_LIMIT + ' 字。'
          : importing.has(nodeId)
            ? '参考图还在上传，请稍候。'
            : !music && musicCapable && !validLength(slot.audioInfo?.targetDuration)
              ? '音效时长请填 ' + SFX_MAX_SECONDS + ' 秒以内的正数，或留空。'
              : image && !IMAGE_PATH.test(image.path || '')
                ? '参考图片需是项目内的 PNG、JPG 或 WebP，请更换。'
                : ctx.blocked()
                  ? '请先完成当前画布操作。'
                  : '';
    if (problem) {
      slotErrors.set(nodeId, problem);
      ctx.render();
      return;
    }
    const instrumental = !image && !slot.audioInfo?.vocals;
    const { targetDuration, loopable } = slot.audioInfo || {};
    const effect = musicCapable
      ? {
          ...(targetDuration ? { durationSeconds: targetDuration } : {}),
          ...(loopable ? { loop: true } : {}),
        }
      : {};
    const run = addSlotRun(crypto.randomUUID(), canvasId, nodeId, operation);
    slotErrors.delete(nodeId);
    setPending(slot, run.requestId, operation);
    ctx.changed();
    ctx.render();
    // The mark must be saved first, or a reload could lose a paid request.
    const saved = await ctx.save().catch(() => false);
    if (slots.get(nodeId) !== run) return;
    if (!saved) return endSlot(run, '画布保存失败，本次未提交。');
    if (ctx.current()?.id === canvasId && !findSlot(canvasId, nodeId)) return endSlot(run);
    let task: CanvasAudioJobTask | undefined;
    try {
      task = await jobs.submit(
        canvasId,
        {
          requestId: run.requestId,
          operation,
          prompt,
          ...(music ? { instrumental } : effect),
          ...(image ? { sourceNodeId: image.nodeId, imageAssetPath: image.path } : {}),
        },
        run.controller.signal
      );
    } catch (error) {
      const reason = notStarted(error);
      if (reason) return endSlot(run, reason);
    }
    return trackSlot(run, task);
  }

  /** Follows a slot's request in the background and fills the card in place. */
  async function trackSlot(run: SlotRun, task?: CanvasAudioJobTask) {
    const mine = () => slots.get(run.nodeId) === run;
    const alive = () => {
      if (!mine()) return false;
      if (ctx.current()?.id !== run.canvasId || findSlot(run.canvasId, run.nodeId)) return true;
      // Deleted or already filled. Not settled, so undoing a delete resumes the request.
      slots.delete(run.nodeId);
      return false;
    };
    const watch = {
      canvasId: run.canvasId,
      signal: run.controller.signal,
      alive,
      active: () => alive() && ctx.visible() && ctx.current()?.id === run.canvasId,
    };
    try {
      // The service keeps a music task open for up to 55 minutes.
      task = await follow(
        watch,
        run.requestId,
        task,
        run.operation === 'text_music' ? 60 : undefined
      );
      if (!alive()) return;
      if (!task) return endSlot(run, '没有找到这次提交，请重新生成。');
      if (task.status === 'running' || task.status === 'unknown')
        throw new Error('结果待核对，可重新查询');
      if (!task.assets.length)
        return endSlot(run, '生成失败' + (task.errorCode ? '（' + task.errorCode + '）' : ''));
      checkAssets(task);
      while (alive()) {
        if (watch.active() && !ctx.blocked())
          await fillSlot(run, task, watch).catch((error) => {
            // Leaving the canvas aborts the probe; it runs again after coming back.
            if (watch.active()) throw error;
          });
        if (mine()) await new Promise((resolve) => setTimeout(resolve, 500));
      }
    } catch (error) {
      if (!alive()) return;
      run.stopped = error instanceof Error ? error.message : '音频读取失败';
      if (ctx.current()?.id === run.canvasId) ctx.render();
    }
  }

  async function fillSlot(run: SlotRun, task: CanvasAudioJobTask, watch: { active(): boolean }) {
    const asset = task.assets[0];
    const meta = await ctx.probe(run.canvasId, asset.path, run.controller.signal);
    const slot = findSlot(run.canvasId, run.nodeId);
    if (!watch.active() || !slot || ctx.blocked()) return;
    const prompt = slot.audioInfo?.prompt || '';
    slots.delete(run.nodeId);
    // Before the snapshot, so undo returns to an idle slot instead of refilling it.
    release(run.requestId);
    ctx.remember();
    const music = isMusicSlot(slot);
    if (slot.title === SLOT_TITLE || slot.title === MUSIC_SLOT_TITLE)
      slot.title = (asset.label || prompt || (music ? '生成音乐' : '生成音效')).slice(0, 40);
    slot.assetPath = asset.path;
    slot.audioInfo = {
      ...meta,
      duration: meta.duration || 0,
      category: music ? 'bgm' : 'sfx',
      audioJobId: task.id,
      prompt,
      ...(task.credits === undefined ? {} : { credits: task.credits }),
    };
    ctx.changed();
    ctx.render();
    if (!(await ctx.save().catch(() => false)))
      ctx.message('音频已添加，画布保存失败。请手动保存。', 'error');
  }

  function slotState(node: CanvasNode) {
    const run = slots.get(node.id);
    if (run && !run.stopped)
      return { text: isMusicSlot(node) ? '正在生成音乐' : '正在生成音效', busy: true };
    if (ctx.uploading(node.id)) return { text: '正在上传音频', busy: true };
    const problem = run?.stopped || slotErrors.get(node.id);
    if (problem) return { text: problem, busy: false };
    return capable && isSlot(node)
      ? {
          text: isMusicSlot(node)
            ? '选中后描述音乐即可生成，也可拖入音频文件'
            : '选中后描述音效即可生成，也可拖入音频文件',
          busy: false,
        }
      : undefined;
  }

  function buildComposer(canvasId: string, nodeId: string) {
    const element = document.createElement('div');
    element.className = 'selection-panel';
    const panel = document.createElement('div');
    panel.className = 'generation-panel web-audio-composer';
    const strip = document.createElement('div');
    strip.className = 'generation-references';
    const prompt = document.createElement('textarea');
    prompt.className = 'generation-prompt';
    prompt.rows = 4;
    prompt.addEventListener('pointerdown', (event) => event.stopPropagation());
    let remembered = false;
    prompt.addEventListener('focus', () => (remembered = false));
    prompt.addEventListener('input', () => {
      const slot = findSlot(canvasId, nodeId);
      if (!slot) return;
      if (!remembered) ctx.remember();
      remembered = true;
      slot.audioInfo = { category: 'sfx', duration: 0, ...slot.audioInfo, prompt: prompt.value };
      slotErrors.delete(nodeId);
      refresh(slot);
      ctx.edited();
    });
    const fields = document.createElement('div');
    fields.className = 'generation-fields';
    const note = document.createElement('span');
    note.className = 'web-audio-note';
    note.textContent = '实际生成时长可能略有出入';
    // Same pill select and toggle as the image and video composers.
    const pick = (label: string, options: HTMLOptionElement[], change: (value: string) => void) => {
      const field = document.createElement('label');
      field.className = 'generation-field';
      const caption = document.createElement('span');
      caption.textContent = label;
      const select = document.createElement('select');
      select.className = 'generation-mode';
      select.setAttribute('aria-label', label);
      select.append(...options);
      select.addEventListener('pointerdown', (event) => event.stopPropagation());
      select.addEventListener('change', () => change(select.value));
      field.append(caption, select);
      return { field, select };
    };
    const { field: kinds, select: kind } = pick(
      '生成类型',
      [new Option('音效', 'sfx'), new Option('音乐', 'bgm')],
      (value) => setKind(value === 'bgm' ? 'bgm' : 'sfx')
    );
    kinds.classList.add('web-audio-kind');
    const lengths = document.createElement('label');
    lengths.className = 'web-audio-length';
    const length = document.createElement('input');
    length.type = 'number';
    length.min = '0';
    length.max = String(SFX_MAX_SECONDS);
    length.step = 'any';
    length.placeholder = '自动';
    length.setAttribute('aria-label', '音效时长（秒）');
    lengths.title = '留空则自动决定，最长 ' + SFX_MAX_SECONDS + ' 秒';
    lengths.append('时长', length, '秒');
    length.addEventListener('pointerdown', (event) => event.stopPropagation());
    let lengthRemembered = false;
    length.addEventListener('focus', () => (lengthRemembered = false));
    length.addEventListener('input', () => {
      const slot = findSlot(canvasId, nodeId);
      if (!slot || slots.has(nodeId)) return;
      if (!lengthRemembered) ctx.remember();
      lengthRemembered = true;
      slot.audioInfo = { category: 'sfx', duration: 0, ...slot.audioInfo };
      if (length.value) slot.audioInfo.targetDuration = Number(length.value);
      else delete slot.audioInfo.targetDuration;
      slotErrors.delete(nodeId);
      refresh(slot);
      ctx.edited();
    });
    length.addEventListener('blur', () => {
      const slot = findSlot(canvasId, nodeId);
      if (slot) length.value = String(slot.audioInfo?.targetDuration ?? '');
    });
    const loop = button('循环', () =>
      edit((slot) => {
        slot.audioInfo = { category: 'sfx', duration: 0, ...slot.audioInfo };
        if (slot.audioInfo.loopable) delete slot.audioInfo.loopable;
        else slot.audioInfo.loopable = true;
      })
    );
    loop.className = 'generation-asset-constraints';
    loop.title = '让开头和结尾更平顺，适合循环播放';
    const instrumental = button('纯音乐', () =>
      edit((slot) => {
        slot.audioInfo = { category: 'bgm', duration: 0, ...slot.audioInfo };
        if (slot.audioInfo.vocals) delete slot.audioInfo.vocals;
        else slot.audioInfo.vocals = true;
      })
    );
    instrumental.className = 'generation-asset-constraints web-audio-instrumental';
    fields.append(kinds, lengths, loop, instrumental, note);
    function edit(change: (slot: CanvasNode) => void) {
      const slot = findSlot(canvasId, nodeId);
      if (!slot || slots.has(nodeId)) return;
      ctx.remember();
      change(slot);
      slotErrors.delete(nodeId);
      ctx.changed();
      ctx.render();
    }
    function setKind(category: 'sfx' | 'bgm') {
      edit((slot) => {
        slot.audioInfo = { duration: 0, ...slot.audioInfo, category };
        if (slot.title === SLOT_TITLE || slot.title === MUSIC_SLOT_TITLE)
          slot.title = category === 'bgm' ? MUSIC_SLOT_TITLE : SLOT_TITLE;
      });
    }
    const actions = document.createElement('div');
    actions.className = 'generation-actions';
    const query = button('重新查询', () => {
      const run = slots.get(nodeId);
      if (!run?.stopped) return;
      run.stopped = undefined;
      ctx.render();
      void trackSlot(run);
    });
    query.className = 'generation-action';
    const send = button('生成音效', () => void generateSlot(canvasId, nodeId));
    send.className = 'generation-action generation-action-primary';
    actions.append(query, send);
    canvasWebSendOnEnter(prompt, () => send.click());
    canvasWebSendOnEnter(length, () => send.click());
    const status = document.createElement('small');
    status.className = 'generation-status';
    status.setAttribute('aria-live', 'polite');
    panel.append(strip, prompt, fields, actions, status);
    element.append(panel);
    panel.addEventListener('paste', (event) => {
      const file = Array.from(event.clipboardData?.files || []).find((item) =>
        item.type.startsWith('image/')
      );
      if (!file) return;
      event.preventDefault();
      event.stopPropagation();
      addImage(nodeId, file);
    });
    let shown: string | undefined;

    function refreshImage(
      image: ReturnType<typeof slotReference>,
      busy: boolean,
      allowed: boolean
    ) {
      const key = JSON.stringify([image, busy, allowed]);
      if (key === shown) return;
      shown = key;
      strip.replaceChildren();
      if (image) {
        const tile = document.createElement('div');
        tile.className = 'generation-reference';
        tile.title = '参考图 · ' + image.title;
        const picture = document.createElement('img');
        if (image.path)
          void ctx
            .imageUrl(image.path)
            .then((url) => (picture.src = url))
            .catch(() => (tile.title = '参考图无法预览，请检查素材文件。'));
        picture.alt = image.title;
        const remove = button('×', () => {
          const doc = ctx.current();
          const slot = findSlot(canvasId, nodeId);
          if (!doc || !slot || slots.has(nodeId)) return;
          ctx.remember();
          clearReference(doc, slot);
          ctx.changed();
          ctx.render();
        });
        remove.className = 'generation-reference-remove';
        remove.setAttribute('aria-label', '移除参考图');
        remove.disabled = busy;
        tile.append(picture, remove);
        strip.append(tile);
      }
      const add = button('+', () => chooseReference(add, canvasId, nodeId));
      add.className = 'generation-reference-add';
      add.setAttribute('aria-label', '添加参考图');
      add.title = image ? '只支持一张参考图' : '添加参考图（可上传、粘贴或从画布选择）';
      add.disabled = busy || Boolean(image);
      if (allowed) strip.append(add);
    }

    function refresh(slot: CanvasNode) {
      const run = slots.get(nodeId);
      const image = slotReference(slot);
      const loading = importing.has(nodeId);
      refreshImage(image, Boolean(run) || loading, canReference(slot));
      const value = slot.audioInfo?.prompt || '';
      if (prompt.value !== value) prompt.value = value;
      const music = isMusicSlot(slot);
      const noun = music ? '音乐' : '音效';
      prompt.setAttribute('aria-label', noun + '描述');
      prompt.placeholder = music
        ? image
          ? '描述这张图片适合的音乐，例如：温馨的小镇清晨，木吉他'
          : '描述需要的音乐，例如：紧张的战斗音乐，管弦乐，节奏快'
        : image
          ? '描述这张图片需要的音效，例如：宝箱打开，金币洒落'
          : '描述需要的音效，例如：木门缓慢打开；可上传、粘贴或连入一张图片作参考';
      kinds.hidden = music ? !effectCapable : !musicCapable;
      kind.value = music ? 'bgm' : 'sfx';
      kind.disabled = Boolean(run);
      lengths.hidden = loop.hidden = note.hidden = music || !musicCapable;
      // Rewriting a focused number input would drop a half-typed value such as "1.".
      if (document.activeElement !== length)
        length.value = String(slot.audioInfo?.targetDuration ?? '');
      loop.setAttribute('aria-pressed', String(Boolean(slot.audioInfo?.loopable)));
      length.disabled = loop.disabled = Boolean(run);
      instrumental.hidden = !music;
      instrumental.setAttribute('aria-pressed', String(!image && !slot.audioInfo?.vocals));
      instrumental.disabled = Boolean(run || image);
      instrumental.title = image ? '使用参考图时可能带人声' : '关闭后可能带人声，歌词由 AI 编写';
      prompt.readOnly = Boolean(run);
      send.disabled = Boolean(run) || loading || !value.trim();
      send.textContent = '生成' + noun;
      send.title = value.trim() ? '在当前卡片中生成' + noun : '请先描述需要的' + noun;
      query.hidden = !run?.stopped;
      const problem = run ? run.stopped : loading ? undefined : slotErrors.get(nodeId);
      status.className = problem ? 'generation-error' : 'generation-status';
      status.textContent =
        problem ||
        (run
          ? ''
          : loading
            ? '参考图上传中…'
            : music && image
              ? '使用参考图时，音乐可能带人声。'
              : '');
      status.hidden = !status.textContent;
    }
    return { canvasId, nodeId, element, refresh };
  }

  /** The slot's composer; the same element is reused so typing survives re-renders. */
  function slotPanel(node: CanvasNode) {
    const doc = ctx.current();
    if (!capable || !doc || !isSlot(node)) return null;
    if (composer?.canvasId !== doc.id || composer.nodeId !== node.id)
      composer = buildComposer(doc.id, node.id);
    composer.refresh(node);
    return composer.element;
  }

  /** The reason to show when the host proves nothing was submitted. */
  function notStarted(error: unknown) {
    if (
      !error ||
      typeof error !== 'object' ||
      !('operationNotStarted' in error) ||
      error.operationNotStarted !== true
    )
      return '';
    const detail = 'message' in error && typeof error.message === 'string' ? error.message : '';
    return detail.trim() || '任务尚未提交，请修正后重新确认。';
  }

  function confirmSeparation(source: CanvasNode) {
    const assetPath = source.assetPath;
    const assetVersion = source.assetVersion;
    const opened = open(labels.separate);
    if (!opened) return;
    const panel = opened;
    const prompt = document.createElement('textarea');
    prompt.rows = 3;
    prompt.setAttribute('aria-label', '提示词');
    prompt.placeholder = '提示词（可选）';
    const status = document.createElement('p');
    status.setAttribute('aria-live', 'polite');
    const fee = document.createElement('p');
    fee.textContent = '至少一轨写入项目后扣除积分，协作者提交使用项目所有者积分。';
    panel.body.append(fee, prompt, status);
    const submit = button('确认提交', () => {
      void run();
    });
    submit.className = 'primary';
    panel.actions.append(submit);
    const liveSource = () =>
      ctx
        .current()
        ?.nodes.find(
          (node) =>
            node.id === source.id &&
            node.assetPath === assetPath &&
            node.type === source.type &&
            node.assetVersion?.version === assetVersion?.version
        );
    async function run() {
      const text = prompt.value.trim();
      if (!panel.active() || submit.disabled) return;
      if (unresolved.get(panel.canvasId)?.size) {
        status.textContent = '有提交尚未找到原任务，请关闭后在任务历史查询。';
        return;
      }
      const marked = liveSource();
      if (!marked) {
        status.textContent = '来源素材已变化，请重新打开入口。';
        return;
      }
      submit.disabled = true;
      const input: CanvasAudioJobInput = {
        requestId: crypto.randomUUID(),
        operation: 'separate',
        ...(text ? { prompt: text } : {}),
        sourceNodeId: source.id,
        audioAssetPath: assetPath,
      };
      starting.add(input.requestId);
      setPending(marked, input.requestId, 'separate');
      ctx.changed();
      const saved = await ctx.save().catch(() => false);
      starting.delete(input.requestId);
      const live = liveSource();
      if (!panel.active() || !saved || !live) {
        if (release(input.requestId)) ctx.changed();
        if (!panel.active()) return;
        status.textContent = saved ? '来源素材已变化，请重新打开入口。' : '请先保存画布。';
        submit.disabled = false;
        return;
      }
      const pending = unresolved.get(panel.canvasId) || new Set<string>();
      pending.add(input.requestId);
      unresolved.set(panel.canvasId, pending);
      const separation = startSeparation(input, panel.canvasId, live);
      close();
      let task: CanvasAudioJobTask | undefined;
      try {
        task = await jobs.submit(panel.canvasId, input, separation.controller.signal);
      } catch (error) {
        const reason = notStarted(error);
        if (reason) {
          forgetRequest(panel.canvasId, input.requestId);
          return stopSeparation(separation, reason);
        }
      }
      return trackSeparation(separation, task);
    }
  }

  function canSeparate(node: CanvasNode) {
    return (
      supports('separate') &&
      node.type === 'audio' &&
      node.audioInfo?.category !== 'stem' &&
      Boolean(node.assetPath && ctx.audioPath(node.assetPath)) &&
      !Array.from(separations.values()).some(
        (job) =>
          job.canvasId === ctx.current()?.id &&
          job.sourceId === node.id &&
          (!job.stopped || job.retry)
      )
    );
  }

  function canGenerateFromImage(node: CanvasNode) {
    return supports('image_sfx') && isReferenceImage(node);
  }

  function isReferenceImage(node: CanvasNode) {
    return (
      node.type === 'image' &&
      !node.mirror &&
      Boolean(node.assetPath && /^assets\/image\/.+\.(png|jpe?g|webp)$/i.test(node.assetPath))
    );
  }

  return {
    // Closing the dialog leaves separations running, so they survive canvas and panel switches.
    close,
    renderPlaceholders,
    isAvailable: () => capable,
    canCreate: () => effectCapable || musicCapable,
    showHistory,
    generateFromText: (point?: { x: number; y: number } | null) => createSlot(undefined, point),
    canGenerateFromImage,
    generateFromImage: (node: CanvasNode) => {
      if (canGenerateFromImage(node)) createSlot(node);
    },
    connect,
    slotPanel,
    slotState,
    isBusy: (nodeId: string) => slots.has(nodeId),
    addImage,
    addImagePath,
    canSeparate,
    separate: (node: CanvasNode) => {
      if (canSeparate(node)) confirmSeparation(node);
    },
    contextMenu(menu: HTMLElement, card: HTMLElement | null, selected: Set<string>) {
      menu.querySelectorAll('[data-canvas-audio-job]').forEach((item) => item.remove());
      if (!capable || ctx.blocked()) return;
      const source = ctx.current()?.nodes.find((node) => node.id === card?.dataset.id);
      function item(text: string, action: () => void, after?: Element | null) {
        const entry = button(text, () => {
          ctx.hideMenu();
          action();
        });
        entry.dataset.canvasAudioJob = '1';
        if (after) after.after(entry);
        else menu.append(entry);
      }
      if (selected.size === 1 && source && canGenerateFromImage(source)) {
        const lastGeneration = menu.querySelector(
          '[data-canvas-action="web-model-generate"], [data-canvas-action="web-video"]'
        );
        const model = menu.querySelector('[data-canvas-action="web-model-generate"]');
        item(labels.image_sfx, () => createSlot(source), model || lastGeneration);
      }
    },
  };
}
