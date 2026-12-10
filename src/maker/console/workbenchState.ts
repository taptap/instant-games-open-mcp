import fs from 'node:fs';
import path from 'node:path';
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

export interface WorkbenchSettings {
  autoOpenWorkbench: boolean;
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

export function readWorkbenchSettings(
  filename = defaultWorkbenchSettingsPath()
): WorkbenchSettings {
  try {
    const stat = fs.lstatSync(filename);
    if (!stat.isFile() || stat.size > 16 * 1024) return { autoOpenWorkbench: true };
    const parsed = JSON.parse(fs.readFileSync(filename, 'utf8')) as {
      schema?: unknown;
      autoOpenWorkbench?: unknown;
    };
    if (parsed?.schema === 1 && typeof parsed.autoOpenWorkbench === 'boolean') {
      return { autoOpenWorkbench: parsed.autoOpenWorkbench };
    }
  } catch {
    // Missing or unreadable file safely defaults to enabled.
  }
  return { autoOpenWorkbench: true };
}

export function saveWorkbenchSettings(
  input: unknown,
  filename = defaultWorkbenchSettingsPath()
): WorkbenchSettings {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ConsoleError('工作台设置参数无效。', 400);
  }
  const autoOpenWorkbench = (input as Record<string, unknown>).autoOpenWorkbench;
  if (typeof autoOpenWorkbench !== 'boolean') {
    throw new ConsoleError('autoOpenWorkbench 必须是布尔值。', 400);
  }
  const next: WorkbenchSettings = { autoOpenWorkbench };
  try {
    writePrivateJson(filename, { schema: 1, ...next });
  } catch {
    throw new ConsoleError('无法保存制造工作台设置。', 500);
  }
  return next;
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
  private cachedSettings?: { value: WorkbenchSettings; mtimeMs: number | null };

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

  getSettings(): WorkbenchSettings {
    let mtimeMs: number | null = null;
    try {
      const stat = fs.lstatSync(this.settingsFile);
      mtimeMs = stat.isFile() ? stat.mtimeMs : null;
    } catch {
      mtimeMs = null;
    }
    if (this.cachedSettings && this.cachedSettings.mtimeMs === mtimeMs) {
      return this.cachedSettings.value;
    }
    const value = readWorkbenchSettings(this.settingsFile);
    this.cachedSettings = { value, mtimeMs };
    return value;
  }

  updateSettings(input: unknown): WorkbenchSettings {
    const saved = saveWorkbenchSettings(input, this.settingsFile);
    let mtimeMs: number | null = null;
    try {
      const stat = fs.lstatSync(this.settingsFile);
      mtimeMs = stat.isFile() ? stat.mtimeMs : null;
    } catch {
      mtimeMs = null;
    }
    this.cachedSettings = { value: saved, mtimeMs };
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
      autoOpenWorkbench: this.getSettings().autoOpenWorkbench,
    };
  }

  evaluateOpenIntent(input: OpenIntentInput): OpenIntentResult {
    this.pruneExpired();
    const now = this.now();
    const settings = this.getSettings();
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
