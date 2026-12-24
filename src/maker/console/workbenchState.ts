import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { getMakerHome } from '../storage.js';
import { writePrivateJson } from '../system/privateJson.js';
import { ConsoleError } from './types.js';

export const MAKER_WORKBENCH_NAME = '制造工作台';
export const MAKER_WORKBENCH_FULL_NAME = 'TapTap 制造工作台';

export const WORKBENCH_PAGES = [
  'overview',
  'canvas',
  'ui-editor',
  'svg-editor',
  'build',
  'git',
  'project-assets',
  'particles',
  'documents',
  'settings',
  'other',
  'projects',
] as const;

export type WorkbenchPage = (typeof WORKBENCH_PAGES)[number];

export function isWorkbenchPage(value: unknown): value is WorkbenchPage {
  return typeof value === 'string' && (WORKBENCH_PAGES as readonly string[]).includes(value);
}

export const WORKBENCH_TAB_TTL_MS = 150_000;
export const WORKBENCH_OPEN_COOLDOWN_MS = 8_000;
export const WORKBENCH_AUTO_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_AUTO_SESSIONS = 32;
const MAX_COOLDOWN_KEYS = 64;
const SESSION_ID_PATTERN = /^[a-zA-Z0-9._:-]{1,128}$/;
const TAB_ID_PATTERN = /^[a-zA-Z0-9._:-]{1,128}$/;

export const BUILD_PREVIEW_PREFERENCES = ['unset', 'local_preview', 'remote_build', 'ask'] as const;
export type BuildPreviewPreference = (typeof BUILD_PREVIEW_PREFERENCES)[number];

export const CANVAS_CREATION_PREFERENCES = ['canvas', 'direct_chat', 'ask'] as const;
export type CanvasCreationPreference = (typeof CANVAS_CREATION_PREFERENCES)[number];

export const UI_WORKFLOW_PREFERENCES = ['workbench_ui', 'code_direct', 'ask'] as const;
export type UiWorkflowPreference = (typeof UI_WORKFLOW_PREFERENCES)[number];

export const WORKFLOW_PREFERENCE_KEYS = [
  'buildPreviewPreference',
  'canvasCreationPreference',
  'uiWorkflowPreference',
  'autoOpenWorkbench',
] as const;
export type WorkflowPreferenceKey = (typeof WORKFLOW_PREFERENCE_KEYS)[number];

export interface WorkflowPreferences {
  buildPreviewPreference: BuildPreviewPreference;
  canvasCreationPreference: CanvasCreationPreference;
  uiWorkflowPreference: UiWorkflowPreference;
  autoOpenWorkbench: boolean;
}

export type ProjectWorkflowPreferenceOverrides = Partial<WorkflowPreferences>;

export interface WorkbenchSettingsDocument {
  schema: 2;
  global: WorkflowPreferences;
  projects: Record<string, ProjectWorkflowPreferenceOverrides>;
}

export type PreferenceSource = 'project' | 'global' | 'default';

export interface ResolvedWorkbenchSettings extends WorkflowPreferences {
  schema: 2;
  scope: 'global' | 'project';
  projectKey?: string;
  effective: WorkflowPreferences;
  global: WorkflowPreferences;
  project: ProjectWorkflowPreferenceOverrides;
  sources: Record<WorkflowPreferenceKey, PreferenceSource>;
  overriddenKeys: WorkflowPreferenceKey[];
}

export type WorkbenchSettings = ResolvedWorkbenchSettings;

export const DEFAULT_WORKFLOW_PREFERENCES: Readonly<WorkflowPreferences> = Object.freeze({
  buildPreviewPreference: 'unset',
  canvasCreationPreference: 'canvas',
  uiWorkflowPreference: 'workbench_ui',
  autoOpenWorkbench: true,
});

const MAX_PROJECT_PREFERENCE_OVERRIDES = 200;
const PROJECT_KEY_PATTERN = /^[a-zA-Z0-9._:-]{1,128}$/;

export function isBuildPreviewPreference(value: unknown): value is BuildPreviewPreference {
  return (
    typeof value === 'string' && (BUILD_PREVIEW_PREFERENCES as readonly string[]).includes(value)
  );
}

export function isCanvasCreationPreference(value: unknown): value is CanvasCreationPreference {
  return (
    typeof value === 'string' && (CANVAS_CREATION_PREFERENCES as readonly string[]).includes(value)
  );
}

export function isUiWorkflowPreference(value: unknown): value is UiWorkflowPreference {
  return (
    typeof value === 'string' && (UI_WORKFLOW_PREFERENCES as readonly string[]).includes(value)
  );
}

export function isWorkflowPreferenceKey(value: unknown): value is WorkflowPreferenceKey {
  return (
    typeof value === 'string' && (WORKFLOW_PREFERENCE_KEYS as readonly string[]).includes(value)
  );
}

export function workbenchProjectKeyForPath(projectDir: string): string {
  let canonical = path.resolve(projectDir);
  try {
    canonical = fs.realpathSync.native(canonical);
  } catch {
    // Keep resolved path if directory does not exist yet.
  }
  return createHash('sha256').update(canonical).digest('hex');
}

export interface WorkbenchPendingCommand {
  type: 'navigate';
  page: WorkbenchPage;
  templateCategory?: string;
  templateQ?: string;
  uiFile?: string;
  createdAt: number;
}

export interface ActiveWorkbenchTab {
  tabId: string;
  projectKey: string | null;
  page: WorkbenchPage;
  visible: boolean;
  updatedAt: number;
  lastVisibleAt: number | null;
}

interface PersistedOpenGuard {
  schema: 1;
  lastBrowserOpenByProject: Record<string, number>;
  autoOpenedSessions: Array<{
    projectKey: string;
    sessionId: string;
    openedAt: number;
  }>;
}

export interface OpenIntentInput {
  projectKey?: string | null;
  page?: WorkbenchPage;
  templateCategory?: string;
  templateQ?: string;
  uiFile?: string;
  sessionId?: string;
  auto?: boolean;
  forceOpen?: boolean;
  noOpen?: boolean;
  headlessReason?: string;
  canvasReady?: boolean;
  canvasPageId?: string;
}

export type OpenIntentAction =
  | 'open_browser'
  | 'reused_tab'
  | 'cooldown_reused'
  | 'auto_suppressed'
  | 'auto_open_disabled'
  | 'headless_url_only'
  | 'url_only';

export interface OpenIntentResult {
  shouldOpen: boolean;
  shouldOpenUrl: boolean;
  action: OpenIntentAction;
  serviceRunning: true;
  projectTabActive: boolean;
  hasVisibleTab: boolean;
  canvasPageReady: boolean;
  canvasPageId?: string;
  autoOpenWorkbench: boolean;
  activePage?: WorkbenchPage;
  navigationQueued: boolean;
}

export function defaultWorkbenchSettingsPath(): string {
  return path.join(getMakerHome(), 'console', 'workbench-settings.json');
}

export function defaultOpenGuardPath(): string {
  return path.join(getMakerHome(), 'console', 'open-guard.json');
}

export function isValidWorkbenchSessionId(value: unknown): value is string {
  return typeof value === 'string' && SESSION_ID_PATTERN.test(value);
}

function sanitizePartialPreferences(
  raw: unknown,
  options: { strict?: boolean } = {}
): ProjectWorkflowPreferenceOverrides {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    if (options.strict) throw new ConsoleError('偏好设置参数必须是对象。', 400);
    return {};
  }
  const source = raw as Record<string, unknown>;
  const out: ProjectWorkflowPreferenceOverrides = {};
  if (source.buildPreviewPreference !== undefined) {
    if (isBuildPreviewPreference(source.buildPreviewPreference)) {
      out.buildPreviewPreference = source.buildPreviewPreference;
    } else if (options.strict) {
      throw new ConsoleError('buildPreviewPreference 参数无效。', 400);
    }
  }
  if (source.canvasCreationPreference !== undefined) {
    if (isCanvasCreationPreference(source.canvasCreationPreference)) {
      out.canvasCreationPreference = source.canvasCreationPreference;
    } else if (options.strict) {
      throw new ConsoleError('canvasCreationPreference 参数无效。', 400);
    }
  }
  if (source.uiWorkflowPreference !== undefined) {
    if (isUiWorkflowPreference(source.uiWorkflowPreference)) {
      out.uiWorkflowPreference = source.uiWorkflowPreference;
    } else if (options.strict) {
      throw new ConsoleError('uiWorkflowPreference 参数无效。', 400);
    }
  }
  if (source.autoOpenWorkbench !== undefined) {
    if (typeof source.autoOpenWorkbench === 'boolean') {
      out.autoOpenWorkbench = source.autoOpenWorkbench;
    } else if (options.strict) {
      throw new ConsoleError('autoOpenWorkbench 必须是布尔值。', 400);
    }
  }
  return out;
}

export function createDefaultWorkbenchSettingsDocument(): WorkbenchSettingsDocument {
  return {
    schema: 2,
    global: { ...DEFAULT_WORKFLOW_PREFERENCES },
    projects: {},
  };
}

export function readWorkbenchSettingsDocument(
  filename = defaultWorkbenchSettingsPath()
): WorkbenchSettingsDocument {
  const fallback = createDefaultWorkbenchSettingsDocument();
  try {
    const stat = fs.lstatSync(filename);
    if (!stat.isFile() || stat.size > 128 * 1024) return fallback;
    const parsed = JSON.parse(fs.readFileSync(filename, 'utf8')) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return fallback;
    if (parsed.schema === 1) {
      const legacyAuto =
        typeof parsed.autoOpenWorkbench === 'boolean'
          ? parsed.autoOpenWorkbench
          : DEFAULT_WORKFLOW_PREFERENCES.autoOpenWorkbench;
      return {
        schema: 2,
        global: { ...DEFAULT_WORKFLOW_PREFERENCES, autoOpenWorkbench: legacyAuto },
        projects: {},
      };
    }
    if (parsed.schema === 2) {
      const globalPatch = sanitizePartialPreferences(parsed.global);
      const projects: Record<string, ProjectWorkflowPreferenceOverrides> = {};
      if (
        parsed.projects &&
        typeof parsed.projects === 'object' &&
        !Array.isArray(parsed.projects)
      ) {
        let count = 0;
        for (const [key, value] of Object.entries(parsed.projects as Record<string, unknown>)) {
          if (count >= MAX_PROJECT_PREFERENCE_OVERRIDES) break;
          if (!PROJECT_KEY_PATTERN.test(key)) continue;
          const sanitized = sanitizePartialPreferences(value);
          if (Object.keys(sanitized).length > 0) {
            projects[key] = sanitized;
            count += 1;
          }
        }
      }
      return {
        schema: 2,
        global: { ...DEFAULT_WORKFLOW_PREFERENCES, ...globalPatch },
        projects,
      };
    }
  } catch {
    // Missing or unreadable file safely defaults.
  }
  return fallback;
}

export function resolveWorkbenchSettingsDocument(
  doc: WorkbenchSettingsDocument,
  projectKey?: string | null
): ResolvedWorkbenchSettings {
  const normalizedProjectKey =
    typeof projectKey === 'string' && PROJECT_KEY_PATTERN.test(projectKey) ? projectKey : undefined;
  const projectOverrides: ProjectWorkflowPreferenceOverrides = normalizedProjectKey
    ? { ...(doc.projects[normalizedProjectKey] ?? {}) }
    : {};
  const globalPrefs: WorkflowPreferences = {
    ...DEFAULT_WORKFLOW_PREFERENCES,
    ...doc.global,
  };
  const effective: WorkflowPreferences = {
    ...globalPrefs,
    ...projectOverrides,
  };
  const sources = {} as Record<WorkflowPreferenceKey, PreferenceSource>;
  const overriddenKeys: WorkflowPreferenceKey[] = [];
  for (const key of WORKFLOW_PREFERENCE_KEYS) {
    if (projectOverrides[key] !== undefined) {
      sources[key] = 'project';
      overriddenKeys.push(key);
    } else if (globalPrefs[key] !== DEFAULT_WORKFLOW_PREFERENCES[key]) {
      sources[key] = 'global';
    } else {
      sources[key] = 'default';
    }
  }
  return {
    schema: 2,
    scope: normalizedProjectKey ? 'project' : 'global',
    ...(normalizedProjectKey ? { projectKey: normalizedProjectKey } : {}),
    ...effective,
    effective,
    global: globalPrefs,
    project: projectOverrides,
    sources,
    overriddenKeys,
  };
}

export function readWorkbenchSettings(
  filename?: string,
  options: { projectKey?: string | null; projectDir?: string } = {}
): WorkbenchSettings {
  const projectKey =
    options.projectKey ??
    (options.projectDir ? workbenchProjectKeyForPath(options.projectDir) : undefined);
  let targetFile = filename;
  if (!targetFile) {
    try {
      targetFile = defaultWorkbenchSettingsPath();
    } catch {
      return resolveWorkbenchSettingsDocument(createDefaultWorkbenchSettingsDocument(), projectKey);
    }
  }
  return resolveWorkbenchSettingsDocument(readWorkbenchSettingsDocument(targetFile), projectKey);
}

const WORKBENCH_SETTINGS_LOCK_TIMEOUT_MS = 3_000;
const WORKBENCH_SETTINGS_LOCK_STALE_MS = 5_000;
const WORKBENCH_SETTINGS_LOCK_RETRY_MS = 15;
const SYNC_SLEEP_ARRAY =
  typeof SharedArrayBuffer === 'function' ? new Int32Array(new SharedArrayBuffer(4)) : null;

function sleepSync(ms: number): void {
  if (SYNC_SLEEP_ARRAY && typeof Atomics?.wait === 'function') {
    Atomics.wait(SYNC_SLEEP_ARRAY, 0, 0, ms);
    return;
  }
  const end = Date.now() + ms;
  while (Date.now() < end) {
    // Fallback busy-wait only when SharedArrayBuffer is unavailable.
  }
}

function isLockOwnerDead(lockPath: string): boolean {
  try {
    const content = fs.readFileSync(lockPath, 'utf8').trim();
    const pid = Number.parseInt(content.split(':')[0] || '', 10);
    if (!Number.isInteger(pid) || pid <= 0) return false;
    try {
      process.kill(pid, 0);
      return false;
    } catch (error) {
      return (error as NodeJS.ErrnoException)?.code === 'ESRCH';
    }
  } catch {
    return false;
  }
}

function withWorkbenchSettingsLock<T>(filename: string, fn: () => T): T {
  const dir = path.dirname(filename);
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  } catch {
    throw new ConsoleError('无法创建制造工作台设置目录。', 500);
  }
  const lockPath = `${filename}.lock`;
  const token = `${process.pid}:${randomUUID()}`;
  const deadline = Date.now() + WORKBENCH_SETTINGS_LOCK_TIMEOUT_MS;
  let acquired = false;

  while (!acquired) {
    try {
      const fd = fs.openSync(lockPath, 'wx', 0o600);
      try {
        fs.writeFileSync(fd, token, 'utf8');
      } finally {
        fs.closeSync(fd);
      }
      acquired = true;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code;
      if (code !== 'EEXIST') {
        throw new ConsoleError('无法获取制造工作台设置锁。', 500);
      }
      let stale = false;
      try {
        const stat = fs.lstatSync(lockPath);
        if (
          Date.now() - stat.mtimeMs > WORKBENCH_SETTINGS_LOCK_STALE_MS ||
          isLockOwnerDead(lockPath)
        ) {
          stale = true;
        }
      } catch {
        // Lock disappeared between openSync and lstatSync; retry immediately.
        continue;
      }
      if (stale) {
        try {
          fs.unlinkSync(lockPath);
        } catch {
          // Ignore race if another waiter already cleaned the stale lock.
        }
        continue;
      }
      if (Date.now() >= deadline) {
        throw new ConsoleError('制造工作台设置正在被其他进程保存，请稍后重试。', 409);
      }
      sleepSync(WORKBENCH_SETTINGS_LOCK_RETRY_MS);
    }
  }

  try {
    return fn();
  } finally {
    try {
      if (fs.readFileSync(lockPath, 'utf8').trim() === token) {
        fs.unlinkSync(lockPath);
      }
    } catch {
      // Ignore cleanup errors if the lock file was already removed.
    }
  }
}

export function saveWorkbenchSettings(
  input: unknown,
  filename = defaultWorkbenchSettingsPath()
): WorkbenchSettings {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ConsoleError('工作台设置参数无效。', 400);
  }
  const raw = input as Record<string, unknown>;
  const scopeRaw = raw.scope;
  const scope: 'global' | 'project' =
    scopeRaw === undefined
      ? 'global'
      : scopeRaw === 'global' || scopeRaw === 'project'
        ? scopeRaw
        : (() => {
            throw new ConsoleError('scope 必须是 global 或 project。', 400);
          })();

  let projectKey: string | undefined;
  if (typeof raw.projectKey === 'string' && raw.projectKey.trim()) {
    const trimmed = raw.projectKey.trim();
    if (!PROJECT_KEY_PATTERN.test(trimmed)) {
      throw new ConsoleError('projectKey 格式无效。', 400);
    }
    projectKey = trimmed;
  } else if (typeof raw.projectDir === 'string' && raw.projectDir.trim()) {
    projectKey = workbenchProjectKeyForPath(raw.projectDir.trim());
  }
  if (scope === 'project' && !projectKey) {
    throw new ConsoleError('保存项目级偏好设置时必须提供 projectKey 或 projectDir。', 400);
  }

  const patchSource = raw.patch !== undefined ? raw.patch : raw;
  const patch = sanitizePartialPreferences(patchSource, { strict: true });

  const resetKeys: WorkflowPreferenceKey[] = [];
  if (raw.resetKeys !== undefined) {
    if (!Array.isArray(raw.resetKeys)) {
      throw new ConsoleError('resetKeys 必须是数组。', 400);
    }
    for (const item of raw.resetKeys) {
      if (!isWorkflowPreferenceKey(item)) {
        throw new ConsoleError(`不支持重置的偏好字段：${String(item)}`, 400);
      }
      resetKeys.push(item);
    }
  }

  if (Object.keys(patch).length === 0 && resetKeys.length === 0) {
    throw new ConsoleError('至少需要提供一个有效的偏好设置字段或 resetKeys。', 400);
  }

  return withWorkbenchSettingsLock(filename, () => {
    const current = readWorkbenchSettingsDocument(filename);
    const next: WorkbenchSettingsDocument = {
      schema: 2,
      global: { ...current.global },
      projects: { ...current.projects },
    };

    if (scope === 'global') {
      for (const key of resetKeys) {
        (next.global as unknown as Record<string, unknown>)[key] =
          DEFAULT_WORKFLOW_PREFERENCES[key];
      }
      Object.assign(next.global, patch);
    } else if (projectKey) {
      const nextProject: ProjectWorkflowPreferenceOverrides = {
        ...(next.projects[projectKey] ?? {}),
      };
      for (const key of resetKeys) {
        delete nextProject[key];
      }
      Object.assign(nextProject, patch);
      if (Object.keys(nextProject).length === 0) {
        delete next.projects[projectKey];
      } else {
        const keys = Object.keys(next.projects);
        if (!(projectKey in next.projects) && keys.length >= MAX_PROJECT_PREFERENCE_OVERRIDES) {
          delete next.projects[keys[0]];
        }
        next.projects[projectKey] = nextProject;
      }
    }

    try {
      writePrivateJson(filename, next);
    } catch {
      throw new ConsoleError('无法保存制造工作台设置。', 500);
    }
    return resolveWorkbenchSettingsDocument(next, projectKey);
  });
}

function readPersistedOpenGuard(filename: string | undefined, now: number): PersistedOpenGuard {
  const empty: PersistedOpenGuard = {
    schema: 1,
    lastBrowserOpenByProject: {},
    autoOpenedSessions: [],
  };
  if (!filename) return empty;
  try {
    const stat = fs.lstatSync(filename);
    if (!stat.isFile() || stat.size > 64 * 1024) return empty;
    const raw = JSON.parse(fs.readFileSync(filename, 'utf8')) as Partial<PersistedOpenGuard>;
    if (raw?.schema !== 1) return empty;
    const lastBrowserOpenByProject: Record<string, number> = {};
    if (raw.lastBrowserOpenByProject && typeof raw.lastBrowserOpenByProject === 'object') {
      for (const [key, ts] of Object.entries(raw.lastBrowserOpenByProject)) {
        if (
          typeof key === 'string' &&
          key.length <= 128 &&
          typeof ts === 'number' &&
          Number.isFinite(ts) &&
          now - ts < WORKBENCH_OPEN_COOLDOWN_MS * 4
        ) {
          lastBrowserOpenByProject[key] = ts;
        }
      }
    }
    const autoOpenedSessions = Array.isArray(raw.autoOpenedSessions)
      ? raw.autoOpenedSessions
          .filter(
            (item): item is { projectKey: string; sessionId: string; openedAt: number } =>
              Boolean(item) &&
              typeof item.projectKey === 'string' &&
              item.projectKey.length <= 128 &&
              isValidWorkbenchSessionId(item.sessionId) &&
              typeof item.openedAt === 'number' &&
              Number.isFinite(item.openedAt) &&
              now - item.openedAt < WORKBENCH_AUTO_SESSION_TTL_MS
          )
          .slice(-MAX_AUTO_SESSIONS)
      : [];
    return { schema: 1, lastBrowserOpenByProject, autoOpenedSessions };
  } catch {
    return empty;
  }
}

export class WorkbenchPresenceTracker {
  private tabs = new Map<string, ActiveWorkbenchTab>();
  private pendingCommands = new Map<string, WorkbenchPendingCommand>();
  private lastBrowserOpenByProject = new Map<string, number>();
  private autoOpenedSessions = new Map<
    string,
    { projectKey: string; sessionId: string; openedAt: number }
  >();
  private readonly now: () => number;
  private readonly settingsFile: string;
  private readonly openGuardFile?: string;
  private cachedSettingsDoc?: { value: WorkbenchSettingsDocument; mtimeMs: number | null };

  constructor(options?: { now?: () => number; settingsFile?: string; openGuardFile?: string }) {
    this.now = options?.now ?? Date.now;
    this.settingsFile = options?.settingsFile ?? defaultWorkbenchSettingsPath();
    this.openGuardFile = options?.openGuardFile;
    const persisted = readPersistedOpenGuard(this.openGuardFile, this.now());
    for (const [key, ts] of Object.entries(persisted.lastBrowserOpenByProject)) {
      this.lastBrowserOpenByProject.set(key, ts);
    }
    for (const entry of persisted.autoOpenedSessions) {
      this.autoOpenedSessions.set(
        this.sessionCompositeKey(entry.projectKey, entry.sessionId),
        entry
      );
    }
  }

  private sessionCompositeKey(projectKey: string, sessionId: string): string {
    return `${projectKey}\0${sessionId}`;
  }

  private pruneExpired(): void {
    const current = this.now();
    for (const [tabId, tab] of this.tabs) {
      if (current - tab.updatedAt > WORKBENCH_TAB_TTL_MS) {
        this.tabs.delete(tabId);
        this.pendingCommands.delete(tabId);
      }
    }
    for (const [key, ts] of this.lastBrowserOpenByProject) {
      if (current - ts > WORKBENCH_OPEN_COOLDOWN_MS * 4) {
        this.lastBrowserOpenByProject.delete(key);
      }
    }
    for (const [key, entry] of this.autoOpenedSessions) {
      if (current - entry.openedAt > WORKBENCH_AUTO_SESSION_TTL_MS) {
        this.autoOpenedSessions.delete(key);
      }
    }
  }

  private persistGuard(): void {
    if (!this.openGuardFile) return;
    this.pruneExpired();
    const cooldownEntries = [...this.lastBrowserOpenByProject.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_COOLDOWN_KEYS);
    const sessionEntries = [...this.autoOpenedSessions.values()]
      .sort((a, b) => a.openedAt - b.openedAt)
      .slice(-MAX_AUTO_SESSIONS);
    const payload: PersistedOpenGuard = {
      schema: 1,
      lastBrowserOpenByProject: Object.fromEntries(cooldownEntries),
      autoOpenedSessions: sessionEntries,
    };
    try {
      writePrivateJson(this.openGuardFile, payload);
    } catch {
      // Never block opening the workbench if guard persistence fails.
    }
  }

  private getSettingsDocument(): WorkbenchSettingsDocument {
    let mtimeMs: number | null = null;
    try {
      const stat = fs.lstatSync(this.settingsFile);
      mtimeMs = stat.isFile() ? stat.mtimeMs : null;
    } catch {
      mtimeMs = null;
    }
    if (this.cachedSettingsDoc && this.cachedSettingsDoc.mtimeMs === mtimeMs) {
      return this.cachedSettingsDoc.value;
    }
    const value = readWorkbenchSettingsDocument(this.settingsFile);
    this.cachedSettingsDoc = { value, mtimeMs };
    return value;
  }

  getSettings(projectKey?: string | null): WorkbenchSettings {
    return resolveWorkbenchSettingsDocument(this.getSettingsDocument(), projectKey);
  }

  updateSettings(input: unknown): WorkbenchSettings {
    const saved = saveWorkbenchSettings(input, this.settingsFile);
    this.cachedSettingsDoc = undefined;
    return saved;
  }

  recordOpenFailed(projectKey?: unknown): void {
    const scopeKey =
      typeof projectKey === 'string' && projectKey.length > 0 && projectKey.length <= 128
        ? projectKey
        : '__root__';
    if (this.lastBrowserOpenByProject.delete(scopeKey)) {
      this.persistGuard();
    }
  }

  recordHeartbeat(input: {
    tabId: unknown;
    projectKey?: unknown;
    page?: unknown;
    visible?: unknown;
  }): { recorded: boolean; command?: WorkbenchPendingCommand } {
    this.pruneExpired();
    if (typeof input.tabId !== 'string' || !TAB_ID_PATTERN.test(input.tabId)) {
      return { recorded: false };
    }
    const now = this.now();
    const previous = this.tabs.get(input.tabId);
    const projectKey =
      typeof input.projectKey === 'string' &&
      input.projectKey.length > 0 &&
      input.projectKey.length <= 128
        ? input.projectKey
        : null;
    const page: WorkbenchPage = isWorkbenchPage(input.page)
      ? input.page
      : (previous?.page ?? 'overview');
    const visible =
      typeof input.visible === 'boolean' ? input.visible : (previous?.visible ?? true);
    const lastVisibleAt = visible ? now : (previous?.lastVisibleAt ?? null);
    this.tabs.set(input.tabId, {
      tabId: input.tabId,
      projectKey,
      page,
      visible,
      updatedAt: now,
      lastVisibleAt,
    });
    const command = this.pendingCommands.get(input.tabId);
    if (command) this.pendingCommands.delete(input.tabId);
    return { recorded: true, ...(command ? { command } : {}) };
  }

  consumeCommand(tabId: unknown): WorkbenchPendingCommand | undefined {
    this.pruneExpired();
    if (typeof tabId !== 'string' || !TAB_ID_PATTERN.test(tabId)) return undefined;
    const tab = this.tabs.get(tabId);
    if (tab) {
      tab.updatedAt = this.now();
    }
    const command = this.pendingCommands.get(tabId);
    if (command) this.pendingCommands.delete(tabId);
    return command;
  }

  recordLeave(tabId: unknown): void {
    this.pruneExpired();
    if (typeof tabId !== 'string' || !TAB_ID_PATTERN.test(tabId)) return;
    const removed = this.tabs.get(tabId);
    this.tabs.delete(tabId);
    this.pendingCommands.delete(tabId);
    if (removed) {
      const scopeKey = removed.projectKey || '__root__';
      const remaining = [...this.tabs.values()].some(
        (item) => (item.projectKey || '__root__') === scopeKey
      );
      if (!remaining) {
        // User actively closed the last tab for this project: clear short open cooldown
        // so reopening immediately afterwards is never blocked.
        this.lastBrowserOpenByProject.delete(scopeKey);
        this.persistGuard();
      }
    }
  }

  snapshot(projectKey?: string | null) {
    this.pruneExpired();
    const allTabs = [...this.tabs.values()];
    const matching = projectKey ? allTabs.filter((tab) => tab.projectKey === projectKey) : allTabs;
    const visibleTabs = matching.filter((tab) => tab.visible);
    const lastVisibleAt = matching.reduce<number | null>(
      (max, tab) =>
        tab.lastVisibleAt !== null && (max === null || tab.lastVisibleAt > max)
          ? tab.lastVisibleAt
          : max,
      null
    );
    const activeProjects = [
      ...new Set(
        allTabs.map((tab) => tab.projectKey).filter((item): item is string => Boolean(item))
      ),
    ];
    return {
      tabsCount: allTabs.length,
      activeProjects,
      projectTabsCount: matching.length,
      projectTabActive: matching.length > 0,
      hasVisibleTab: visibleTabs.length > 0,
      lastVisibleAt,
      activePage: (visibleTabs[0] ?? matching[0])?.page,
      autoOpenWorkbench: this.getSettings(projectKey).autoOpenWorkbench,
    };
  }

  evaluateOpenIntent(input: OpenIntentInput): OpenIntentResult {
    this.pruneExpired();
    const now = this.now();
    const settings = this.getSettings(input.projectKey);
    const scopeKey = input.projectKey || '__root__';
    const effectivePage: WorkbenchPage | undefined =
      input.page ?? (!input.projectKey && input.auto !== true ? 'projects' : undefined);
    const matchingTabs = [...this.tabs.values()]
      .filter((tab) => (input.projectKey ? tab.projectKey === input.projectKey : true))
      .sort(
        (a, b) =>
          Number(!input.projectKey && Boolean(effectivePage) && b.page === effectivePage) -
            Number(!input.projectKey && Boolean(effectivePage) && a.page === effectivePage) ||
          Number(b.visible) - Number(a.visible) ||
          b.updatedAt - a.updatedAt
      );
    const activeTab = matchingTabs[0];
    const projectTabActive = Boolean(activeTab);
    const hasVisibleTab = matchingTabs.some((tab) => tab.visible);
    const canvasPageReady = input.canvasReady === true;

    const queueNavigationIfNeeded = (allowQueue: boolean): boolean => {
      if (!allowQueue || !activeTab || !effectivePage) return false;
      const needsPageSwitch = activeTab.page !== effectivePage;
      const hasTemplateHint =
        effectivePage === 'canvas' && Boolean(input.templateCategory || input.templateQ);
      const hasUiHint = effectivePage === 'ui-editor' && Boolean(input.uiFile);
      if (!needsPageSwitch && !hasTemplateHint && !hasUiHint) return false;
      this.pendingCommands.set(activeTab.tabId, {
        type: 'navigate',
        page: effectivePage,
        ...(input.templateCategory ? { templateCategory: input.templateCategory } : {}),
        ...(input.templateQ ? { templateQ: input.templateQ } : {}),
        ...(input.uiFile ? { uiFile: input.uiFile } : {}),
        createdAt: now,
      });
      return true;
    };

    const base = {
      serviceRunning: true as const,
      projectTabActive,
      hasVisibleTab,
      canvasPageReady,
      ...(input.canvasPageId ? { canvasPageId: input.canvasPageId } : {}),
      autoOpenWorkbench: settings.autoOpenWorkbench,
      ...(activeTab ? { activePage: activeTab.page } : {}),
    };

    // 1. Respect user setting when auto-opening.
    if (input.auto === true && !input.forceOpen && !settings.autoOpenWorkbench) {
      return {
        ...base,
        shouldOpen: false,
        shouldOpenUrl: false,
        action: 'auto_open_disabled',
        navigationQueued: false,
      };
    }

    // 2. Priority: active tab presence -> reuse tab (applies to both system and built-in browser).
    if (projectTabActive && !input.forceOpen) {
      const navigationQueued = queueNavigationIfNeeded(true);
      return {
        ...base,
        shouldOpen: false,
        shouldOpenUrl: false,
        action: 'reused_tab',
        navigationQueued,
      };
    }

    // 3. Auto-open per-session suppression (non-locking bookkeeping only).
    if (input.auto === true && !input.forceOpen && isValidWorkbenchSessionId(input.sessionId)) {
      const key = this.sessionCompositeKey(scopeKey, input.sessionId);
      const previous = this.autoOpenedSessions.get(key);
      if (previous && now - previous.openedAt < WORKBENCH_AUTO_SESSION_TTL_MS) {
        return {
          ...base,
          shouldOpen: false,
          shouldOpenUrl: false,
          action: 'auto_suppressed',
          navigationQueued: false,
        };
      }
    }

    // 4. Concurrent open cooldown (blocks same-moment parallel opens before first heartbeat arrives).
    if (!input.forceOpen) {
      const lastOpen = this.lastBrowserOpenByProject.get(scopeKey);
      if (lastOpen !== undefined && now - lastOpen < WORKBENCH_OPEN_COOLDOWN_MS) {
        return {
          ...base,
          shouldOpen: false,
          shouldOpenUrl: false,
          action: 'cooldown_reused',
          navigationQueued: false,
        };
      }
    }

    // 5. Headless environments never spawn a browser or reserve cooldown state.
    if (input.headlessReason) {
      return {
        ...base,
        shouldOpen: false,
        shouldOpenUrl: false,
        action: 'headless_url_only',
        navigationQueued: false,
      };
    }

    // 6. Atomically reserve cooldown & session record BEFORE returning open signal.
    this.lastBrowserOpenByProject.set(scopeKey, now);
    if (input.auto === true && isValidWorkbenchSessionId(input.sessionId)) {
      const key = this.sessionCompositeKey(scopeKey, input.sessionId);
      this.autoOpenedSessions.set(key, {
        projectKey: scopeKey,
        sessionId: input.sessionId,
        openedAt: now,
      });
    }
    this.persistGuard();

    if (input.noOpen) {
      return {
        ...base,
        shouldOpen: false,
        shouldOpenUrl: true,
        action: 'url_only',
        navigationQueued: false,
      };
    }

    return {
      ...base,
      shouldOpen: true,
      shouldOpenUrl: false,
      action: 'open_browser',
      navigationQueued: false,
    };
  }
}
