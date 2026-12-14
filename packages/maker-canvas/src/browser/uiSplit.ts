import {
  canvasSpriteStage,
  canvasTaskSectionBounds,
  growSpriteSection,
  isCanvasSpriteName,
} from '../features/spriteMirror.js';
import { renderCanvasTaskHeader } from './spriteGenUi.js';
import { readCutProgress, uiSplitVacancy, type CutProgress, type CutView } from './uiSplitView.js';
import { createUiSplitStudio } from './uiSplitStudio.js';
import { canvasFeatureEnabled } from './capabilities.js';
import { createCanvasPollReads } from './pollReads.js';

/** Conversation-owned UI slicing; the editor only mirrors the published manifest. */
export function createCanvasUiSplitController(options: {
  current(): any;
  blocked?(): boolean;
  paused?(): boolean;
  needsMediaRead?(path: string): boolean;
  recoverMedia?(path: string): boolean;
  store: any;
  host: any;
  save(): Promise<boolean>;
  changed(): void;
  render(): void;
  remember(): void;
  selectGroup?(id: string): void;
  createId(): string;
  error(message: string): void;
}) {
  let running: Promise<void> | undefined;
  let queuedRefresh: Promise<void> | undefined;
  let retryDocument: unknown;
  const reads = createCanvasPollReads();
  const stopped = new WeakSet<object>();
  const starting = new WeakSet<object>();
  const readyByGroup = new WeakMap<object, { revision: unknown; paths: Set<string> }>();
  const views = new Map<string, CutView>();
  const viewKey = (g: any) =>
    JSON.stringify([
      options.current()?.id,
      g.uiSplit.role ? g.uiSplit.sourceId : g.id,
      g.uiSplit.name,
      g.uiSplit.sourcePath,
    ]);
  const needsSync = () => Boolean(retryDocument && retryDocument === options.current());
  function waitFor<T>(operation: Promise<T>, ms: number): Promise<T> {
    let timer: ReturnType<typeof setTimeout>;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error('Reading UI split results timed out.')), ms);
    });
    return Promise.race([operation, timeout]).finally(() => clearTimeout(timer));
  }
  const groups = (doc: any) =>
    doc.nodes.filter(
      (item: any) =>
        item.type === 'section' && item.uiSplit && isCanvasSpriteName(item.uiSplit.name)
    );
  function taskCards(doc: any, group: any): any[] {
    return groups(doc).filter((n: any) => viewKey(n) === viewKey(group));
  }
  function placeCards(doc: any, source: any, cards: any[]) {
    const composed = cards.find((n) => n.uiSplit.role === 'composed');
    const split = cards.find((n) => n.uiSplit.role === 'split');
    const width = (split ? 420 : 0) + (composed ? 380 : 0) + (split && composed ? 48 : 0);
    let x = source.x + source.width + 48;
    const y = source.y;
    for (const n of doc.nodes.slice().sort((a: any, b: any) => a.x - b.x)) {
      if (
        !cards.includes(n) &&
        n.y < y + 520 + 32 &&
        n.y + n.height + 32 > y &&
        n.x < x + width + 32 &&
        n.x + n.width + 32 > x
      )
        x = n.x + n.width + 32;
    }
    if (split) Object.assign(split, { x, y, width: 420, height: 520 });
    if (composed) Object.assign(composed, { x: x + (split ? 468 : 0), y, width: 380, height: 520 });
  }
  function fitGroups() {
    const doc = options.current();
    if (doc)
      for (const g of groups(doc)) if (g.uiSplit.layout === 'group') growSpriteSection(doc, g.id);
  }
  function cardSize(source: any, role: string) {
    const wide =
      (source.imageInfo?.width || source.width) > (source.imageInfo?.height || source.height);
    return { width: wide ? 520 : role === 'split' ? 420 : 380, height: wide ? 420 : 520 };
  }
  // A name-based UUIDv8 (FNV-1a-128). Every replica hashes the same immutable tuple.
  function mirrorId(items: { id: string }[], ...parts: string[]): string {
    const bytes = new TextEncoder().encode(JSON.stringify(['ui-split', ...parts]));
    let hash = BigInt('0x6c62272e07bb014262b821756295c58d');
    const prime = BigInt('0x1000000000000000000013b');
    for (const byte of bytes) hash = BigInt.asUintN(128, (hash ^ BigInt(byte)) * prime);
    const hex = hash.toString(16).padStart(32, '0');
    const variant = ((parseInt(hex[16], 16) & 3) | 8).toString(16);
    const id = [
      hex.slice(0, 8),
      hex.slice(8, 12),
      '8' + hex.slice(13, 16),
      variant + hex.slice(17, 20),
      hex.slice(20),
    ].join('-');
    return items.some((item) => item.id === id) ? options.createId() : id;
  }
  function syncGroupMembers(
    doc: any,
    group: any,
    source: any,
    members: any[],
    progress: CutProgress,
    tidy: boolean
  ) {
    if (!doc.nodes.some((n: any) => n.id === group.id)) return;
    let previous = source;
    for (const role of ['split', 'composed']) {
      if (!doc.nodes.some((n: any) => n.id === group.id)) break;
      let card = members.find((n) => n.uiSplitRole === role);
      if (!card && group.uiSplit.dismissed?.includes('role:' + role)) continue;
      let created = false;
      const position = { x: previous.x + previous.width + 32, y: previous.y };
      if (!card) {
        const targetId = mirrorId(doc.nodes, 'node', group.id, role);
        const existingNode = doc.nodes.find(
          (n: any) =>
            (n.uiSplitRole === role && n.sectionId === group.id) ||
            (n.id === targetId && n.sectionId === group.id)
        );
        if (existingNode) {
          card = existingNode;
          if (!members.includes(card)) members.push(card);
        } else {
          const due =
            role === 'split'
              ? Object.prototype.hasOwnProperty.call(labels, progress.phase)
              : ['review', 'done'].includes(progress.phase);
          if (progress.error || !due || doc.nodes.length >= 400 || doc.edges.length >= 800) break;
          card = {
            id: targetId,
            type: 'note',
            title: role === 'split' ? '拆分图' : '合成图',
            uiSplitRole: role,
            sectionId: group.id,
            ...cardSize(source, role),
            ...position,
          };
          doc.nodes.push(card);
          members.push(card);
          created = true;
        }
      } else if (tidy) Object.assign(card, cardSize(source, role), position);
      // A missing wire on an existing card is a user edit. Never bridge a dismissed split.
      if ((created || tidy) && (role === 'split' || previous.uiSplitRole === 'split'))
        ensureSourceEdge(doc, previous.id, card.id, group.id);
      previous = card;
    }
    growSpriteSection(doc, group.id);
  }
  const needsPoll = () => {
    const doc = options.current();
    return Boolean(doc && groups(doc).some((group: any) => !stopped.has(group.uiSplit)));
  };
  const labels: Record<string, string> = {
    remove_text: '去文字',
    recognize_elements: '识别 UI 元素',
    recognize_text: '识别文字',
    separate: '分离与切图',
    review: '待对话确认',
    done: '已完成',
  };
  // Saving and opening the chat can each refresh the active canvas document.
  function findTask(canvasId: string, group: any) {
    const current = options.current();
    if (current?.id !== canvasId) return;
    return current.nodes.find(
      (n: any) =>
        n.type === 'section' &&
        n.id === group.id &&
        n.uiSplit?.name === group.uiSplit.name &&
        n.uiSplit.sourceId === group.uiSplit.sourceId &&
        n.uiSplit.sourcePath === group.uiSplit.sourcePath
    );
  }
  async function startChat(doc: any, group: any, nodeId: string) {
    const run = group.uiSplit;
    starting.add(run);
    stopped.delete(run);
    reads.reset('.ui-split/' + run.name + '.json');
    try {
      const result = await options.host.startUiSplit({
        canvasId: doc.id,
        nodeId,
        name: run.name,
        sourcePath: run.sourcePath,
      });
      const active = findTask(doc.id, group)?.uiSplit;
      if (active && !active.chatId && result?.chatId) {
        for (const peer of taskCards(options.current(), findTask(doc.id, group))) {
          if (!peer.uiSplit.chatId) peer.uiSplit.chatId = result.chatId;
          stopped.delete(peer.uiSplit);
        }
        stopped.delete(active);
        options.changed();
        options.render();
        await options.save();
      }
    } finally {
      starting.delete(run);
    }
  }
  function ensureSourceEdge(doc: any, from: string, to: string, groupId?: string) {
    if (
      doc.edges.length >= 800 ||
      doc.edges.some((e: any) => e.from === from && e.to === to && e.kind === 'image-variant')
    )
      return;
    if (!doc.nodes.some((n: any) => n.id === from) || !doc.nodes.some((n: any) => n.id === to))
      return;
    if (groupId && !doc.nodes.some((n: any) => n.id === groupId)) return;
    const kind = 'image-variant';
    const id = mirrorId(doc.edges, 'edge', groupId || '', from, to, kind);
    doc.edges.push({ id, from, to, kind });
  }
  // Old mirrors recorded only their automatic position. Verify the published
  // dimensions, title and link topology before removing anything on tidy.
  function tidyLegacy(doc: any, group: any, source: any, members: any[], progress: CutProgress) {
    const candidates = new Map<string, string>();
    const byKey = new Map(progress.artifacts.map((a) => [a.key, a]));
    progress.batches.forEach((batch, i) => {
      const key = 'separated-' + i;
      if (batch.result && !byKey.has(key))
        byKey.set(key, { key, path: batch.result.path, title: '分离图 · 批次 ' + (i + 1) });
    });
    const cutKey = members.some((n) => n.mirror?.key === 'text-free') ? 'text-free' : 'cut';
    for (const n of members) {
      const m = n.mirror;
      if (
        n === source ||
        n.type !== 'image' ||
        m?.source !== 'ui-split' ||
        m.name !== group.uiSplit.name ||
        !m.placed ||
        m.placed.x !== n.x ||
        m.placed.y !== n.y
      )
        continue;
      const a = byKey.get(m.key);
      if (!a || a.path !== n.assetPath) continue;
      let title = a.title || a.key;
      let width, height;
      const sheet = /^(prelayout|separated)-([0-9]+)$/.exec(a.key);
      if (sheet) {
        width = 224;
        height = 264;
        if (sheet[1] === 'prelayout') title = '预排参考图 · 批次 ' + (Number(sheet[2]) + 1);
      } else if (a.key === 'original' || a.key === cutKey) {
        width = 260;
        height = 300;
      } else {
        const b = progress.bindings.find(
          (b) => b.path === a.path && b.elementId + '-' + b.state === a.key
        );
        if (!b) continue;
        const scale = 118 / Math.max(b.width, b.height);
        width = Math.max(48, Math.round(b.width * scale) + 2);
        height = Math.max(2, 2 * Math.round((b.height * scale) / 2)) + 42;
      }
      if (n.width === width && n.height === height && n.title === title)
        candidates.set(n.id, a.key);
    }
    const removable = new Set(candidates.keys());
    const parents = new Map<string, string>([[cutKey, 'original']]);
    progress.batches.forEach((batch, i) => {
      const ref = 'prelayout-' + i,
        sheet = 'separated-' + i;
      parents.set(ref, cutKey);
      parents.set(sheet, ref);
      const batchKeys = new Set(batch.slots.map((s) => s.elementId + '-' + s.state));
      const first = progress.artifacts.find(
        (a) => batchKeys.has(a.key) && members.some((n) => n.mirror?.key === a.key)
      );
      if (first) parents.set(first.key, sheet);
    });
    for (const e of doc.edges) {
      const from = candidates.get(e.from),
        to = candidates.get(e.to);
      if (
        from &&
        to &&
        parents.get(to) === from &&
        e.kind === 'image-variant' &&
        members.find((n) => n.id === e.to)?.mirror.linked === true
      )
        continue;
      removable.delete(e.from);
      removable.delete(e.to);
    }
    doc.nodes = doc.nodes.filter((n: any) => !removable.has(n.id));
    doc.edges = doc.edges.filter((e: any) => !removable.has(e.from) && !removable.has(e.to));
    for (const n of members)
      if (!removable.has(n.id)) {
        delete n.sectionId;
        if (n.mirror?.source === 'ui-split') delete n.mirror;
      }
  }
  async function start(nodeId: string, name: string) {
    if (!isCanvasSpriteName(name)) throw new Error('UI 切分名称无效。');
    const doc = options.current();
    const node = doc?.nodes.find(
      (item: any) => item.id === nodeId && item.type === 'image' && item.assetPath
    );
    if (!doc || !node || !options.host.startUiSplit) throw new Error('请重新选择一张画布图片。');
    const previous = doc.nodes.find((item: any) => item.uiSplit?.name === name);
    if (previous?.uiSplit.chatId) {
      await options.host.openSpriteChat(previous.uiSplit.chatId);
      return;
    }
    if (previous) {
      await startChat(doc, previous, node.id);
      return;
    }
    const cloneSource = Boolean(node.sectionId);
    if (doc.nodes.length + (cloneSource ? 2 : 1) > 400)
      throw new Error('画布容量不足，无法创建完整切分分组。');
    options.remember();
    const source = cloneSource
      ? {
          id: options.createId(),
          type: 'image',
          title: node.title,
          assetPath: node.assetPath,
          imageInfo: node.imageInfo,
          x: node.x,
          y: node.y,
          width: node.width,
          height: node.height,
        }
      : node;
    const bounds = canvasTaskSectionBounds(source);
    if (cloneSource) {
      const owner = doc.nodes.find((n: any) => n.id === node.sectionId) || node;
      const position = uiSplitVacancy(doc.nodes, owner, bounds.width, bounds.height);
      source.x += position.x - bounds.x;
      source.y += position.y - bounds.y;
      Object.assign(bounds, position);
    }
    const group = {
      id: options.createId(),
      type: 'section',
      ...bounds,
      title: 'UI 切分 · ' + name,
      uiSplit: {
        layout: 'group',
        name,
        sourcePath: node.assetPath,
        sourceId: source.id,
        dismissed: [],
      },
    };
    source.sectionId = group.id;
    if (cloneSource) doc.nodes.push(source);
    doc.nodes.push(group);
    options.selectGroup?.(group.id);
    options.changed();
    options.render();
    if (!(await options.save())) throw new Error('请先保存画布再开始。');
    const active = findTask(doc.id, group);
    if (active && !active.uiSplit.chatId) await startChat(doc, active, source.id);
  }
  function sync(tidyId?: string, polling = false, retryMissing = Boolean(tidyId)): Promise<void> {
    if (options.paused?.()) return Promise.resolve();
    if (running) {
      if (tidyId) return running.catch(() => undefined).then(() => sync(tidyId));
      if (!retryMissing) return running;
      return (queuedRefresh ??= running
        .catch(() => undefined)
        .then(() => {
          queuedRefresh = undefined;
          return refresh();
        }));
    }
    const doc = options.current();
    if (!doc || !options.store.readUiSplitProgress) return Promise.resolve();
    if (options.blocked?.()) {
      retryDocument = doc;
      return Promise.resolve();
    }
    if (!tidyId) retryDocument = undefined;
    running = apply(doc, tidyId, polling, retryMissing, Date.now() + 45000).finally(() => {
      running = undefined;
    });
    return running;
  }
  const refresh = () => sync(undefined, false, true);
  async function apply(
    doc: any,
    tidyId: string | undefined,
    polling: boolean,
    retryMissing: boolean,
    deadline: number
  ) {
    let edited = false;
    let recoveredMedia = false;
    let layoutSaveFailed = false;
    try {
      const visited = new Set<string>();
      for (const group of groups(doc)) {
        const peers = taskCards(doc, group);
        const key = viewKey(group);
        if (visited.has(key)) continue;
        visited.add(key);
        const run = group.uiSplit;
        if ((tidyId && !peers.some((n) => n.id === tidyId)) || (polling && stopped.has(run)))
          continue;
        if (options.paused?.() || options.current() !== doc) break;
        const remaining = deadline - Date.now();
        if (remaining <= 0 || options.blocked?.()) {
          retryDocument = doc;
          break;
        }
        const live = () =>
          options.current() === doc && doc.nodes.includes(group) && group.uiSplit === run;
        const layoutKey = () =>
          JSON.stringify(
            doc.nodes
              .filter(
                (node: any) =>
                  peers.includes(node) || node.sectionId === group.id || node.id === run.sourceId
              )
              .map((node: any) => [node.id, node.x, node.y, node.width, node.height])
          );
        const layoutBefore = tidyId ? layoutKey() : '';
        let progress: any;
        try {
          progress = await waitFor(
            reads.read(
              '.ui-split/' + run.name + '.json',
              () => options.store.readUiSplitProgress(run.name),
              { retryMissing }
            ),
            Math.min(20000, remaining)
          );
        } catch (error: any) {
          if (!tidyId) {
            const inactive = !starting.has(run) && (run.phase === labels.done || !run.chatId);
            if (error?.status === 404 && inactive) peers.forEach((n) => stopped.add(n.uiSplit));
            else {
              stopped.delete(run);
              retryDocument = doc;
            }
            continue;
          }
          if (error?.status === 404) throw new Error('No UI split results to arrange yet.');
          throw error;
        }
        if (options.current() !== doc || options.paused?.()) return;
        if (!live()) continue;
        const validated = readCutProgress(progress, run.name, run.sourcePath);
        const previous = readyByGroup.get(group);
        const ready =
          previous && previous.revision === progress.revision
            ? new Set(previous.paths)
            : new Set<string>();
        const mediaPaths = new Set<string>([
          run.sourcePath,
          ...validated.artifacts.map((a) => a.path),
          ...validated.bindings.map((b) => b.path),
          ...validated.batches.flatMap((b) => (b.result ? [b.result.path] : [])),
        ]);
        if (validated.bbox) mediaPaths.add(validated.bbox.cutSource.path);
        const paths = new Map<string, boolean>();
        for (const path of mediaPaths)
          if (!ready.has(path) || options.needsMediaRead?.(path))
            paths.set(path, Boolean(previous?.paths.has(path)));
        const queue = [...paths];
        const failed = new Set<string>();
        const terminal = progress.phase === 'done' && !progress.error;
        let retryMedia = false;
        let cursor = 0;
        await Promise.all(
          Array.from({ length: Math.min(4, queue.length) }, async () => {
            while (cursor < queue.length && live() && !options.blocked?.() && !options.paused?.()) {
              const budget = Math.min(12000, deadline - Date.now());
              if (budget <= 0) break;
              const [path, refresh] = queue[cursor++];
              try {
                if (typeof options.store.prepareMedia === 'function') {
                  await waitFor(
                    reads.read(
                      path,
                      () => options.store.prepareMedia(path, refresh, Math.max(1, budget - 100)),
                      { stopOnMissing: terminal, retryMissing }
                    ),
                    budget
                  );
                }
                ready.add(path);
              } catch (error: any) {
                failed.add(path);
                if (!terminal || error?.status !== 404) retryMedia = true;
              }
            }
          })
        );
        if (options.current() !== doc || options.paused?.()) return;
        if (!live()) continue;
        if (options.blocked?.() || (tidyId && layoutBefore !== layoutKey())) {
          retryDocument = doc;
          if (tidyId)
            throw new Error('The canvas changed while arranging. Finish editing and try again.');
          continue;
        }
        for (const [path] of queue.slice(0, cursor)) {
          if (!failed.has(path) && options.recoverMedia?.(path)) recoveredMedia = true;
        }
        const before = JSON.stringify(doc);
        const source =
          doc.nodes.find(
            (n: any) =>
              n.id === run.sourceId && n.type === 'image' && n.assetPath === run.sourcePath
          ) ||
          doc.nodes.find(
            (n: any) => n.type === 'image' && !n.mirror && n.assetPath === run.sourcePath
          );
        const members = doc.nodes.filter((n: any) => n.sectionId === group.id);
        if (tidyId) {
          options.remember();
          if (run.layout !== 'group') tidyLegacy(doc, group, source, members, validated);
        }
        if (run.layout === 'group') {
          if (source && members.includes(source))
            syncGroupMembers(doc, group, source, members, validated, Boolean(tidyId));
        } else if (run.role) {
          if (tidyId && source) placeCards(doc, source, taskCards(doc, group));
        } else if (tidyId || (!members.length && group.width === 360 && group.height === 420)) {
          Object.assign(group, { width: 450, height: 590 });
          if (source)
            Object.assign(
              group,
              uiSplitVacancy(
                doc.nodes.filter((n: any) => n !== group),
                source,
                450,
                590
              )
            );
        }
        const livePeers = taskCards(doc, group);
        if (tidyId && run.layout !== 'group') {
          const split =
            members.find((n: any) => n.uiSplitRole === 'split') ||
            livePeers.find((n) => n.uiSplit.role === 'split');
          const composed =
            members.find((n: any) => n.uiSplitRole === 'composed') ||
            livePeers.find((n) => n.uiSplit.role === 'composed');
          if (source && (split || (!run.role && !run.layout)))
            ensureSourceEdge(doc, source.id, split?.id || group.id);
          if (split && composed) ensureSourceEdge(doc, split.id, composed.id);
        }
        run.phase = validated.error
          ? '待对话处理：' + validated.error
          : labels[validated.phase] || '等待对话开始';
        const missing = failed.size > 0 || cursor < queue.length;
        const old = views.get(viewKey(group));
        const available = new Set(
          [...ready].filter((path) => mediaPaths.has(path) && !failed.has(path))
        );
        readyByGroup.set(group, { revision: progress.revision, paths: available });
        const displayPaths = new Set(available);
        const previews: CutView['previews'] = new Map();
        for (const binding of validated.bindings) {
          const key = binding.elementId + '-' + binding.state;
          const prior = old?.previews.get(key);
          const preview = available.has(binding.path)
            ? binding
            : prior && prior.path !== binding.path
              ? prior
              : undefined;
          if (preview) {
            previews.set(key, preview);
            displayPaths.add(preview.path);
          }
        }
        if (
          !old ||
          JSON.stringify(old.progress) !== JSON.stringify(validated) ||
          displayPaths.size !== old.ready.size ||
          [...displayPaths].some((path) => !old.ready.has(path)) ||
          [...previews].some(([key, b]) => old.previews.get(key)?.path !== b.path) ||
          previews.size !== old.previews.size
        ) {
          views.set(viewKey(group), { progress: validated, ready: displayPaths, previews });
          recoveredMedia = true;
        }
        const retry = retryMedia || cursor < queue.length;
        if (retry) retryDocument = doc;
        if (!missing) run.revision = progress.revision;
        for (const peer of livePeers) {
          peer.uiSplit.phase = run.phase;
          if (!missing) peer.uiSplit.revision = progress.revision;
          if (terminal && !retry) stopped.add(peer.uiSplit);
          else stopped.delete(peer.uiSplit);
        }
        if (JSON.stringify(doc) !== before) edited = true;
      }
    } finally {
      if (options.current() === doc) {
        if (edited) options.changed();
        if ((edited || recoveredMedia) && !options.blocked?.()) options.render();
        if (edited && !(await options.save()) && tidyId) layoutSaveFailed = true;
      }
    }
    if (layoutSaveFailed)
      throw new Error('Could not save the layout. Save the canvas and try again.');
  }
  const uiSplitEnabled = () =>
    canvasFeatureEnabled(
      { platform: options.store?.platform, features: options.host?.features },
      'uiSplit'
    );
  const tidyBusy = new Set<string>();
  const editorBusy = new Set<string>();

  function actions(node: any) {
    if (!node?.uiSplit) return undefined;
    const done = node.uiSplit.phase === labels.done;
    return {
      tidy: { disabled: tidyBusy.has(node.id) },
      editor:
        uiSplitEnabled() && options.host.openUiSplitEditor && done
          ? { disabled: editorBusy.has(node.id) }
          : undefined,
    };
  }
  function tidy(id: string) {
    const doc = options.current();
    const group = doc?.nodes.find((item: any) => item.id === id && item.uiSplit);
    if (!group || tidyBusy.has(id)) return;
    tidyBusy.add(id);
    options.render();
    void (async () => {
      if (running) await running.catch(() => undefined);
      if (options.current() === doc) await sync(id);
    })()
      .catch((error: Error) => options.error(error.message))
      .finally(() => {
        tidyBusy.delete(id);
        if (options.current() === doc) options.render();
      });
  }
  async function openEditor(id: string) {
    const doc = options.current();
    const group = doc?.nodes.find((item: any) => item.id === id && item.uiSplit);
    if (
      !group ||
      !uiSplitEnabled() ||
      group.uiSplit.phase !== labels.done ||
      !options.host.openUiSplitEditor ||
      editorBusy.has(id)
    )
      return;
    editorBusy.add(id);
    options.render();
    try {
      await options.host.openUiSplitEditor(group.uiSplit.name, group.uiSplit.sourcePath);
    } catch (error) {
      options.error(error instanceof Error ? error.message : String(error));
    } finally {
      editorBusy.delete(id);
      if (options.current() === doc) options.render();
    }
  }
  function copy(group: any, binding: CutProgress['bindings'][number]) {
    const doc = options.current(),
      view = views.get(viewKey(group));
    if (
      !doc?.nodes.includes(group) ||
      !view?.ready.has(binding.path) ||
      view.previews.get(binding.elementId + '-' + binding.state)?.path !== binding.path
    )
      return;
    if (doc.nodes.length >= 400) throw new Error('画布容量不足（最多 400 张卡片）。');
    const width = 200,
      height = (198 * binding.height) / binding.width + 42;
    options.remember();
    doc.nodes.push({
      id: options.createId(),
      type: 'image',
      title:
        view.progress.bbox?.elements.find((e) => e.id === binding.elementId)?.name ||
        binding.elementId,
      assetPath: binding.path,
      imageInfo: { width: binding.width, height: binding.height },
      width,
      height,
      ...uiSplitVacancy(doc.nodes, group, width, height),
    });
    options.changed();
    options.render();
    return options.save();
  }
  const studio = createUiSplitStudio({
    view: (group: any) => views.get(viewKey(group)),
    media: (p: string) => options.store.mediaUrl(p),
    copy,
    host: options.host,
    current: options.current,
    openEditor,
    error: options.error,
    refresh,
  });
  const downloadBusy = new Set<string>();
  function resultButton(label: string, className: string, disabled: boolean, run: () => void) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = label;
    button.title = label;
    button.disabled = disabled;
    button.addEventListener('pointerdown', (event) => event.stopPropagation());
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      if (!button.disabled) run();
    });
    return button;
  }
  function decorateLegacy(world: HTMLElement) {
    const doc = options.current();
    if (!doc) return;
    const paintIcon = (
      globalThis as { canvasWebIconAction?: (button: HTMLElement, icon: string) => void }
    ).canvasWebIconAction;
    for (const group of groups(doc)) {
      if (!doc.nodes.some((member: any) => member.sectionId === group.id)) continue;
      const badge = world.querySelector(
        '.card[data-id="' + CSS.escape(group.id) + '"] .canvas-group-state'
      ) as HTMLElement | null;
      if (!badge) continue;
      const card = badge.closest('.card') as HTMLElement | null;
      const row = badge.parentElement;
      if (!card || !row) continue;
      const view = views.get(viewKey(group));
      const p = view?.progress;
      const currentBatch =
        p?.batches.filter((b) => b.result && view?.ready.has(b.result.path)).length || 0;
      const label =
        p && !p.error
          ? (
              {
                remove_text: '正在去文字…',
                recognize_elements: '正在识别元素…',
                recognize_text: '正在识别文字…',
                separate: '分离切图中 (' + currentBatch + '/' + p.batches.length + ')…',
              } as Record<string, string>
            )[p.phase]
          : '';
      // Legacy mirror documents can carry their final stage without a readable manifest.
      const legacyDone = !p && !group.uiSplit.layout && group.uiSplit.phase === labels.done;
      const stage = p?.error
        ? { state: 'failed', label: '待对话处理：' + p.error }
        : label
          ? { state: 'loading', label }
          : p?.phase === 'review'
            ? { state: 'waiting', label: labels.review }
            : p?.phase === 'done' || legacyDone
              ? canvasSpriteStage('ok', 'done')
              : canvasSpriteStage('missing');
      if (group.uiSplit.layout === 'group') card.classList.add('ui-split-task');
      row.querySelector('.ui-split-count')?.remove();
      if (group.uiSplit.layout === 'group' && p?.bbox?.elements.length) {
        const count = document.createElement('small');
        count.className = 'ui-split-count';
        count.textContent = p.bbox.elements.length + ' 组件';
        row.append(count);
      }
      const openChat =
        group.uiSplit.chatId && options.host.openSpriteChat
          ? () => {
              const current = options
                .current()
                ?.nodes.find((item: any) => item.id === group.id && item.uiSplit);
              if (current?.uiSplit.chatId)
                void Promise.resolve(options.host.openSpriteChat(current.uiSplit.chatId)).catch(
                  (error: Error) => options.error(error.message)
                );
            }
          : undefined;
      renderCanvasTaskHeader(
        badge,
        stage,
        group.title + ' · ' + stage.label,
        '打开会话',
        openChat,
        paintIcon
      );
      card.querySelectorAll(':scope > .ui-split-actions').forEach((node) => node.remove());
      if (group.uiSplit.layout === 'group') continue;
      const done = group.uiSplit.phase === labels.done;
      const allowUiSplit = uiSplitEnabled();
      const showEditor = allowUiSplit && Boolean(options.host.openUiSplitEditor) && done;
      const showDownload = allowUiSplit && Boolean(options.host.downloadUiSplit) && done;
      if (!showEditor && !showDownload) continue;
      const bar = document.createElement('div');
      bar.className = 'group-queue ui-split-actions';
      bar.dataset.workflow = 'true';
      const actionsRow = document.createElement('div');
      actionsRow.className = 'group-queue-row group-queue-head';
      if (showEditor) {
        actionsRow.append(
          resultButton(
            '打开 UI 编辑器',
            'group-queue-primary',
            editorBusy.has(group.id),
            () => void openEditor(group.id)
          )
        );
      }
      if (showDownload) {
        actionsRow.append(
          resultButton('下载 ZIP', '', downloadBusy.has(group.id), () => {
            downloadBusy.add(group.id);
            options.render();
            void options.host
              .downloadUiSplit(group.uiSplit.name, group.uiSplit.sourcePath, {
                canvasId: doc.id,
                groupId: group.id,
                title: doc.title,
              })
              .catch((error: Error) => options.error(error.message))
              .finally(() => {
                downloadBusy.delete(group.id);
                if (options.current() === doc) options.render();
              });
          })
        );
      }
      bar.append(actionsRow);
      card.append(bar);
    }
  }
  function decorate(world: HTMLElement) {
    decorateLegacy(world);
    const doc = options.current();
    const keys = new Set(doc ? groups(doc).map(viewKey) : []);
    for (const key of views.keys()) if (!keys.has(key)) views.delete(key);
    studio.decorate(world);
  }
  function dismiss(nodeIds: string[]) {
    const doc = options.current();
    if (!doc) return;
    for (const node of doc.nodes) {
      if (!nodeIds.includes(node.id)) continue;
      const key = node.uiSplitRole
        ? 'role:' + node.uiSplitRole
        : node.mirror?.source === 'ui-split'
          ? node.mirror.key
          : undefined;
      if (!key) continue;
      const group = doc.nodes.find((item: any) => item.id === node.sectionId && item.uiSplit);
      if (group && !group.uiSplit.dismissed.includes(key)) group.uiSplit.dismissed.push(key);
    }
  }
  return {
    start,
    sync,
    refresh,
    needsSync,
    needsPoll,
    decorate,
    openStudio: studio.open,
    copy,
    view: (group: object) => views.get(viewKey(group)),
    dismiss,
    fitGroups,
    actions,
    tidy,
    openEditor,
  };
}
