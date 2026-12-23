import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { writePrivateJson } from './protocol.js';
import { previewEntryName, readPreviewConfiguration } from './configuration.js';

export type LiveDevFileEvent = {
  seq: number;
  kind: 'lua' | 'ui_json';
  relPath: string;
  revision: string;
  content: string;
  previousContent?: string;
  at: string;
};

export type LiveDevFileRevision = Pick<LiveDevFileEvent, 'seq' | 'revision'>;

export type LiveUiPendingEdit = {
  nodeId: string;
  path?: string;
  type?: string;
  name?: string;
  source?: { file?: string; line?: number };
  before?: Record<string, unknown>;
  after: Record<string, unknown>;
  parentSize?: { w: number; h: number };
};

export type LiveUiEditsPayload = {
  schema: 1;
  savedAt: string;
  projectRoot: string;
  edits: LiveUiPendingEdit[];
  prompt: string;
};

export type LiveUiSnapshotPayload = {
  tabId?: string;
  updatedAt: string;
  revision: number;
  viewport?: Record<string, unknown> | null;
  nvgViewport?: Record<string, unknown> | null;
  root?: Record<string, unknown> | null;
  nvgNodes?: Record<string, unknown>[];
  nvgSampleCommand?: number;
  hotReloadEvents?: Record<string, unknown>[];
};

export type LiveDevQueuedCommand = {
  seq: number;
  type: string;
  at: string;
  [key: string]: unknown;
};

export interface LiveDevHub {
  beginBuild(): number;
  activateBuild(baseline: number, files: Iterable<string>): void;
  eventsSince(
    since: number,
    cmdSince?: number,
    tabId?: string
  ): {
    seq: number;
    events: LiveDevFileEvent[];
    rebuildPath?: string;
    cmdSeq?: number;
    commands?: LiveDevQueuedCommand[];
  };
  latestFileRevision(relPath: string): LiveDevFileRevision | undefined;
  saveEdits(edits: unknown): {
    ok: true;
    file: string;
    count: number;
    prompt: string;
    savedAt: string;
  };
  readEdits(): LiveUiEditsPayload | null;
  clearEdits(): { ok: true; file: string; cleared: boolean };
  updateSnapshot(raw: unknown): { ok: true; revision: number; updatedAt: string };
  getSnapshots(): LiveUiSnapshotPayload[];
  removeSnapshot(tabId: string): void;
  enqueueCommand(raw: unknown): { ok: true; cmdSeq: number; command: LiveDevQueuedCommand };
  pushManualEvent(kind: 'lua' | 'ui_json', relPath: string, content: string): LiveDevFileEvent;
  close(): void;
}

const MAX_WATCHED_FILE_BYTES = 2 * 1024 * 1024;
const MAX_RETAINED_EVENTS = 30;
const MAX_RETAINED_COMMANDS = 40;
const DEBOUNCE_MS = 140;
const SNAPSHOT_TTL_MS = 5000;
const IGNORED_SEGMENTS = new Set(['.git', '.maker-preview', 'node_modules', 'urhox-libs', 'dist']);

export function liveUiEditsFilePath(projectRoot: string): string {
  return path.join(fs.realpathSync(projectRoot), '.maker-preview', 'live-ui-edits.json');
}

export function readSavedLiveUiEdits(projectRoot: string): LiveUiEditsPayload | null {
  try {
    const file = liveUiEditsFilePath(projectRoot);
    if (!fs.existsSync(file)) return null;
    return JSON.parse(fs.readFileSync(file, 'utf8')) as LiveUiEditsPayload;
  } catch {
    return null;
  }
}

export function clearSavedLiveUiEdits(projectRoot: string): {
  ok: true;
  file: string;
  cleared: boolean;
} {
  const file = liveUiEditsFilePath(projectRoot);
  if (!fs.existsSync(file)) return { ok: true, file, cleared: false };
  fs.rmSync(file, { force: true });
  return { ok: true, file, cleared: true };
}

function isInsideRoot(root: string, candidate: string): boolean {
  const rel = path.relative(root, candidate);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function classifyWatchedFile(relPosix: string): 'lua' | 'ui_json' | null {
  const segments = relPosix.split('/');
  if (segments.some((seg) => IGNORED_SEGMENTS.has(seg))) return null;
  if (relPosix.startsWith('scripts/') && relPosix.endsWith('.lua')) return 'lua';
  if (relPosix.endsWith('.ui.json')) return 'ui_json';
  return null;
}

function sanitizeEditRecord(raw: unknown): LiveUiPendingEdit | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const item = raw as Record<string, unknown>;
  if (typeof item.nodeId !== 'string' || !item.nodeId) return null;
  if (!item.after || typeof item.after !== 'object' || Array.isArray(item.after)) return null;
  const src =
    item.source && typeof item.source === 'object'
      ? (item.source as Record<string, unknown>)
      : undefined;
  const parent =
    item.parentSize && typeof item.parentSize === 'object'
      ? (item.parentSize as Record<string, unknown>)
      : undefined;
  return {
    nodeId: item.nodeId.slice(0, 256),
    ...(typeof item.path === 'string' ? { path: item.path.slice(0, 512) } : {}),
    ...(typeof item.type === 'string' ? { type: item.type.slice(0, 64) } : {}),
    ...(typeof item.name === 'string' ? { name: item.name.slice(0, 128) } : {}),
    ...(src
      ? {
          source: {
            ...(typeof src.file === 'string' ? { file: src.file.slice(0, 256) } : {}),
            ...(typeof src.line === 'number' && Number.isFinite(src.line)
              ? { line: src.line }
              : {}),
          },
        }
      : {}),
    ...(item.before && typeof item.before === 'object' && !Array.isArray(item.before)
      ? { before: item.before as Record<string, unknown> }
      : {}),
    after: item.after as Record<string, unknown>,
    ...(parent && typeof parent.w === 'number' && typeof parent.h === 'number'
      ? { parentSize: { w: Math.round(parent.w), h: Math.round(parent.h) } }
      : {}),
  };
}

export function formatLiveUiEditsPrompt(edits: LiveUiPendingEdit[]): string {
  if (!edits.length) return '当前没有待应用的UI调整记录。';
  const lines: string[] = [
    '请将以下在 Maker Web 预览中实机微调好的 UI 坐标与尺寸同步回项目源码：',
    '要求：优先保持原有 Flex/响应式布局语义（尽量调整 width/height/margin/gap/left/top，不要粗暴把所有节点写死成 position="absolute"）；如对应界面使用 .ui.json 则直接更新该 .ui.json。',
    '',
  ];
  edits.forEach((edit, index) => {
    const loc =
      edit.source?.file && edit.source.line
        ? `${edit.source.file}:${edit.source.line}`
        : edit.source?.file || '运行时动态节点';
    const label = `${edit.type || 'Widget'}${edit.name ? ` (${edit.name})` : ''}`;
    lines.push(`${index + 1}. **${label}** — 源码定位：\`${loc}\``);
    if (edit.path) lines.push(`   - 节点路径：\`${edit.path}\``);
    if (edit.parentSize) {
      lines.push(`   - 父容器尺寸：${edit.parentSize.w} × ${edit.parentSize.h}`);
    }
    const diffs = Object.entries(edit.after).map(([key, nextVal]) => {
      const prevVal = edit.before ? edit.before[key] : undefined;
      return prevVal !== undefined
        ? `\`${key}\`: ${JSON.stringify(prevVal)} → ${JSON.stringify(nextVal)}`
        : `\`${key}\`: ${JSON.stringify(nextVal)}`;
    });
    lines.push(`   - 目标修改：${diffs.join('，')}`);
  });
  return lines.join('\n');
}

export function createLiveDevHub(
  projectRoot: string,
  preparedFiles: Iterable<string> = []
): LiveDevHub {
  const realRoot = fs.realpathSync(projectRoot);
  const events: LiveDevFileEvent[] = [];
  const commands: LiveDevQueuedCommand[] = [];
  let seq = 0;
  let cmdSeq = 0;
  const snapshots = new Map<string, LiveUiSnapshotPayload>();
  let closed = false;
  const watchers = new Map<string, { watcher: fs.FSWatcher; ino: number }>();
  const timers = new Map<string, NodeJS.Timeout>();
  const lastFileByPath = new Map<string, { content: string; event?: LiveDevFileRevision }>();
  const editsFile = path.join(realRoot, '.maker-preview', 'live-ui-edits.json');
  let rebuildPath: string | undefined;
  let inputRevision = 0;
  let lastInput: string | undefined;
  function markInput(relative: string) {
    inputRevision++;
    lastInput = relative;
  }
  function requireRebuild(relative: string) {
    markInput(relative);
    rebuildPath = relative;
  }

  const preparedPaths = new Set<string>();
  let entry: string;
  function seedManifest(files: Iterable<string>) {
    entry = String(
      previewEntryName(
        readPreviewConfiguration(realRoot, 'project'),
        readPreviewConfiguration(realRoot, 'resources')
      )
    )
      .replace(/\\/g, '/')
      .replace(/^(?:\.\/)?(?:scripts\/)?/, '');

    preparedPaths.clear();
    lastFileByPath.clear();
    // Seed the authored baseline from this round's manifest files before a tab can mount them.
    for (const filename of files) {
      const relative = path.relative(realRoot, filename).split(path.sep).join('/');
      preparedPaths.add(relative);
      if (!relative.startsWith('assets/') || classifyWatchedFile(relative) !== 'ui_json') continue;
      try {
        const stat = fs.lstatSync(filename);
        if (
          stat.isFile() &&
          stat.size <= MAX_WATCHED_FILE_BYTES &&
          fs.realpathSync(filename) === filename
        )
          lastFileByPath.set(relative, { content: fs.readFileSync(filename, 'utf8') });
      } catch {
        // A missing baseline will require a refresh for this document.
      }
    }
  }
  seedManifest(preparedFiles);

  const recordEvent = (
    kind: 'lua' | 'ui_json',
    relPath: string,
    content: string
  ): LiveDevFileEvent => {
    markInput(relPath);
    seq += 1;
    const ev: LiveDevFileEvent = {
      seq,
      kind,
      relPath,
      revision: createHash('sha256').update(content).digest('hex'),
      content,
      ...(kind === 'ui_json' ? { previousContent: lastFileByPath.get(relPath)?.content } : {}),
      at: new Date().toISOString(),
    };
    events.push(ev);
    lastFileByPath.set(relPath, { content, event: { seq: ev.seq, revision: ev.revision } });
    if (events.length > MAX_RETAINED_EVENTS) events.shift();
    return ev;
  };

  const handleFileChange = (fullPath: string): void => {
    if (closed) return;
    try {
      const relPosix = path.relative(realRoot, fullPath).split(path.sep).join('/');
      if (
        !isInsideRoot(realRoot, fullPath) ||
        relPosix
          .split('/')
          .some(
            (part) => IGNORED_SEGMENTS.has(part) || (part.startsWith('.') && part !== '.project')
          ) ||
        /(?:~|\.tmp|\.sw[op])$/i.test(relPosix)
      )
        return;
      if (
        relPosix.startsWith('.project/') &&
        !/^\.project\/(project|resources|settings)\.json$/.test(relPosix)
      )
        return;
      const stat = fs.lstatSync(fullPath, { throwIfNoEntry: false });
      if (!stat) {
        if (
          preparedPaths.has(relPosix) ||
          relPosix.startsWith('.project/') ||
          relPosix.startsWith('i18n/')
        )
          requireRebuild(relPosix);
        return;
      }
      if (stat.isSymbolicLink() || !stat.isFile()) return;
      const resolved = fs.realpathSync(fullPath);
      if (!isInsideRoot(realRoot, resolved) || path.relative(resolved, fullPath) !== '') return;
      const kind = classifyWatchedFile(relPosix);
      if (
        !kind ||
        relPosix === 'scripts/' + entry ||
        !preparedPaths.has(relPosix) ||
        stat.size > MAX_WATCHED_FILE_BYTES
      )
        requireRebuild(relPosix);
      if (!kind || stat.size > MAX_WATCHED_FILE_BYTES) return;
      const content = fs.readFileSync(resolved, 'utf8');
      if (lastFileByPath.get(relPosix)?.content === content) return;
      recordEvent(kind, relPosix, content);
    } catch {
      // Ignore transient rename/lock errors during editor atomic saves.
    }
  };

  const scheduleFileChange = (dir: string, filename: string | Buffer | null): void => {
    if (closed || !filename) return;
    const rawName = typeof filename === 'string' ? filename : filename.toString('utf8');
    if (!rawName) return;
    const fullPath = path.resolve(dir, rawName);
    const key = fullPath;
    const prev = timers.get(key);
    if (prev) clearTimeout(prev);
    const timer = setTimeout(() => {
      timers.delete(key);
      handleFileChange(fullPath);
    }, DEBOUNCE_MS);
    timers.set(key, timer);
  };

  const roots = ['scripts', 'assets', '.project', 'i18n'];
  const watchRoot = (sub: string, initial = false): void => {
    if (closed) return;
    const dir = path.join(realRoot, sub);
    try {
      const stat = fs.lstatSync(dir, { throwIfNoEntry: false });
      const previous = watchers.get(sub);
      if (previous) {
        if (stat?.isDirectory() && previous.ino === stat.ino) return;
        previous.watcher.close();
        watchers.delete(sub);
        requireRebuild(sub + '/');
      }
      if (!stat?.isDirectory() || stat.isSymbolicLink() || fs.realpathSync(dir) !== dir) return;
      const watcher = fs.watch(dir, { recursive: true }, (_type, filename) => {
        scheduleFileChange(dir, filename);
      });
      watcher.on('error', () => {
        if (watchers.get(sub)?.watcher === watcher) watchers.delete(sub);
        watcher.close();
      });
      watchers.set(sub, { watcher, ino: stat.ino });
      // The initial files may have been created before this recursive watch was installed.
      if (!initial) requireRebuild(sub + '/');
    } catch {
      // File watching is best-effort on platforms with watch limits.
    }
  };
  let projectWatcher: fs.FSWatcher | undefined;
  try {
    projectWatcher = fs.watch(realRoot, (_type, filename) => {
      if (filename && !roots.includes(filename)) return;
      for (const sub of roots) if (!filename || sub === filename) watchRoot(sub);
    });
    projectWatcher.on('error', () => projectWatcher?.close());
  } catch {
    // Existing directories can still be watched independently.
  }
  for (const sub of roots) watchRoot(sub, true);

  function flushInputChanges() {
    for (const [filename, timer] of timers) {
      clearTimeout(timer);
      handleFileChange(filename);
    }
    timers.clear();
  }

  return {
    beginBuild() {
      flushInputChanges();
      return inputRevision;
    },
    activateBuild(baseline, files) {
      // Compare pending saves against the old baseline before seeding the new one.
      // Keep OS watches alive across the switch, including same-path edits.
      flushInputChanges();
      seedManifest(files);
      rebuildPath = inputRevision === baseline ? undefined : lastInput;
      events.length = 0;
      commands.length = 0;
      seq = 0;
      cmdSeq = 0;
      snapshots.clear();
    },
    eventsSince(since, cmdSince, tabId) {
      const safeSince = Number.isFinite(since) && since >= 0 ? since : 0;
      const base = {
        seq,
        events: events.filter((ev) => ev.seq > safeSince),
        ...(rebuildPath ? { rebuildPath } : {}),
      };
      if (cmdSince === undefined) return base;
      const safeCmdSince = Number.isFinite(cmdSince) && cmdSince >= 0 ? cmdSince : 0;
      return {
        ...base,
        cmdSeq,
        commands: commands.filter(
          (cmd) => cmd.seq > safeCmdSince && (!cmd.tabId || !tabId || cmd.tabId === tabId)
        ),
      };
    },
    latestFileRevision(relPath) {
      return lastFileByPath.get(relPath)?.event;
    },
    saveEdits(rawEdits: unknown) {
      if (!Array.isArray(rawEdits) || rawEdits.length > 200) {
        throw new Error('Invalid UI edits payload.');
      }
      const edits = rawEdits
        .map(sanitizeEditRecord)
        .filter((item): item is LiveUiPendingEdit => item !== null);
      const prompt = formatLiveUiEditsPrompt(edits);
      const previousStamp = Date.parse(readSavedLiveUiEdits(realRoot)?.savedAt ?? '');
      const now = Math.max(Date.now(), Number.isFinite(previousStamp) ? previousStamp + 1 : 0);
      const payload: LiveUiEditsPayload = {
        schema: 1,
        savedAt: new Date(now).toISOString(),
        projectRoot: realRoot,
        edits,
        prompt,
      };
      writePrivateJson(editsFile, payload);
      return { ok: true, file: editsFile, count: edits.length, prompt, savedAt: payload.savedAt };
    },
    readEdits() {
      return readSavedLiveUiEdits(realRoot);
    },
    clearEdits() {
      return clearSavedLiveUiEdits(realRoot);
    },
    updateSnapshot(raw: unknown) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        throw new Error('Invalid UI snapshot payload.');
      }
      const obj = raw as Record<string, unknown>;
      const revision =
        typeof obj.revision === 'number' && Number.isFinite(obj.revision) ? obj.revision : 0;
      const tabId =
        typeof obj.tabId === 'string' && /^[a-f0-9-]{36}$/.test(obj.tabId) ? obj.tabId : undefined;
      const updatedAt = new Date().toISOString();
      snapshots.set(tabId ?? '', {
        tabId,
        updatedAt,
        revision,
        viewport:
          obj.viewport && typeof obj.viewport === 'object' && !Array.isArray(obj.viewport)
            ? (obj.viewport as Record<string, unknown>)
            : null,
        nvgViewport:
          obj.nvgViewport && typeof obj.nvgViewport === 'object' && !Array.isArray(obj.nvgViewport)
            ? (obj.nvgViewport as Record<string, unknown>)
            : null,
        root:
          obj.root && typeof obj.root === 'object' && !Array.isArray(obj.root)
            ? (obj.root as Record<string, unknown>)
            : null,
        nvgNodes: Array.isArray(obj.nvgNodes)
          ? (obj.nvgNodes.filter((n) => n && typeof n === 'object') as Record<string, unknown>[])
          : [],
        nvgSampleCommand:
          typeof obj.nvgSampleCommand === 'number' ? obj.nvgSampleCommand : undefined,
        hotReloadEvents: Array.isArray(obj.hotReloadEvents)
          ? (obj.hotReloadEvents.filter((n) => n && typeof n === 'object') as Record<
              string,
              unknown
            >[])
          : [],
      });
      if (snapshots.size > 32) snapshots.delete(snapshots.keys().next().value!);
      return { ok: true, revision, updatedAt };
    },
    getSnapshots() {
      const cutoff = Date.now() - SNAPSHOT_TTL_MS;
      for (const [tabId, snapshot] of snapshots)
        if (Date.parse(snapshot.updatedAt) < cutoff) snapshots.delete(tabId);
      return [...snapshots.values()];
    },
    removeSnapshot(tabId) {
      snapshots.delete(tabId);
    },
    enqueueCommand(raw: unknown) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        throw new Error('Invalid live command payload.');
      }
      const obj = raw as Record<string, unknown>;
      if (typeof obj.type !== 'string' || !obj.type.trim()) {
        throw new Error('Live command requires a non-empty type.');
      }
      cmdSeq += 1;
      const entry: LiveDevQueuedCommand = {
        ...obj,
        type: obj.type.trim().slice(0, 64),
        seq: cmdSeq,
        at: new Date().toISOString(),
      };
      commands.push(entry);
      if (commands.length > MAX_RETAINED_COMMANDS) commands.shift();
      return { ok: true, cmdSeq, command: entry };
    },
    pushManualEvent(kind, relPath, content) {
      return recordEvent(kind, relPath, content);
    },
    close() {
      if (closed) return;
      closed = true;
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
      projectWatcher?.close();
      for (const { watcher } of watchers.values()) {
        try {
          watcher.close();
        } catch {
          // Ignore close errors.
        }
      }
      watchers.clear();
    },
  };
}
