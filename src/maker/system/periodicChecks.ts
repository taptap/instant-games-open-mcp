export type PeriodicCheckMode = 'interval' | 'stale-while-revalidate';

export interface PeriodicCheckDefinition<T> {
  /** Unique check identifier, e.g. 'runtime.desktop' | 'runtime.web' | 'lua-lsp.status'. */
  id: string;
  /** Minimum interval / TTL between checks (ms). */
  intervalMs: number;
  /**
   * 'interval': proactively checked on the shared clock while started.
   * 'stale-while-revalidate': lazily refreshed in the background on read/getOrWait when stale.
   */
  mode?: PeriodicCheckMode;
  /** Run immediately when registered/started (default: true for 'interval', false otherwise). */
  runOnStart?: boolean;
  /** Initial fallback value returned before the first check succeeds. */
  initialValue?: T;
  /** Actual async check function; receives the shared lifecycle AbortSignal. */
  check: (signal: AbortSignal) => Promise<T>;
  /** Optional per-check change listener invoked when the value changes. */
  onChange?: (next: T, prev: T | undefined) => void;
  /** Optional equality comparator (defaults to stable JSON comparison). */
  isEqual?: (left: T, right: T) => boolean;
}

export interface PeriodicCheckChangeEvent<T = unknown> {
  id: string;
  next: T;
  prev: T | undefined;
}

export interface PeriodicCheckSnapshot<T = unknown> {
  id: string;
  value: T | undefined;
  hasValue: boolean;
  checkedAt: number | undefined;
  lastAttemptAt: number | undefined;
  running: boolean;
  lastError: Error | undefined;
}

export interface PeriodicChecksOptions {
  now?: () => number;
  /** Clock tick interval for 'interval' checks (ms). Default: 30_000. */
  tickMs?: number;
}

interface RegisteredCheck<T = unknown> {
  id: string;
  intervalMs: number;
  mode: PeriodicCheckMode;
  runOnStart: boolean;
  initialValue: T | undefined;
  check: (signal: AbortSignal) => Promise<T>;
  onChange?: (next: T, prev: T | undefined) => void;
  isEqual: (left: T, right: T) => boolean;
  value: T | undefined;
  hasValue: boolean;
  checkedAt: number | undefined;
  lastAttemptAt: number | undefined;
  lastError: Error | undefined;
  inflight: Promise<T | undefined> | undefined;
}

function defaultIsEqual<T>(left: T, right: T): boolean {
  if (Object.is(left, right)) return true;
  try {
    return JSON.stringify(left) === JSON.stringify(right);
  } catch {
    return false;
  }
}

/**
 * Lightweight shared periodic & stale-while-revalidate check registry.
 *
 * Uses at most one unref'd clock interval for all registered 'interval' checks,
 * guarantees single-flight deduplication per id, preserves the last known good
 * value on transient failures, emits change events, and aborts in-flight checks
 * cleanly on stop().
 */
export class PeriodicChecks {
  private readonly now: () => number;
  private readonly tickMs: number;
  private readonly entries = new Map<string, RegisteredCheck<any>>();
  private readonly listeners = new Set<(event: PeriodicCheckChangeEvent) => void>();
  private readonly abortController = new AbortController();
  private timer: ReturnType<typeof setInterval> | undefined;
  private started = false;
  private stopped = false;

  constructor(options: PeriodicChecksOptions = {}) {
    this.now = options.now ?? Date.now;
    this.tickMs = Math.max(50, options.tickMs ?? 30_000);
  }

  register<T>(definition: PeriodicCheckDefinition<T>): void {
    if (!definition.id) throw new Error('Periodic check id is required.');
    if (!Number.isFinite(definition.intervalMs) || definition.intervalMs <= 0) {
      throw new Error(`Periodic check "${definition.id}" requires a positive intervalMs.`);
    }
    if (this.entries.has(definition.id)) {
      throw new Error(`Periodic check "${definition.id}" is already registered.`);
    }
    const mode: PeriodicCheckMode = definition.mode ?? 'interval';
    const entry: RegisteredCheck<T> = {
      id: definition.id,
      intervalMs: definition.intervalMs,
      mode,
      runOnStart: definition.runOnStart ?? mode === 'interval',
      initialValue: definition.initialValue,
      check: definition.check,
      onChange: definition.onChange,
      isEqual: definition.isEqual ?? defaultIsEqual,
      value: definition.initialValue,
      hasValue: false,
      checkedAt: undefined,
      lastAttemptAt: undefined,
      lastError: undefined,
      inflight: undefined,
    };
    this.entries.set(entry.id, entry);

    if (this.started && !this.stopped) {
      if (entry.mode === 'interval') {
        this.ensureTimer();
      }
      if (entry.runOnStart) {
        void this.runEntry(entry, false);
      }
    }
  }

  unregister(id: string): void {
    this.entries.delete(id);
    if (!this.hasIntervalEntries() && this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  has(id: string): boolean {
    return this.entries.has(id);
  }

  start(): void {
    if (this.started || this.stopped) return;
    this.started = true;
    for (const entry of this.entries.values()) {
      if (entry.runOnStart) {
        void this.runEntry(entry, false);
      }
    }
    if (this.hasIntervalEntries()) {
      this.ensureTimer();
    }
  }

  /**
   * Scan all registered 'interval' checks and trigger due ones.
   * Exposed for deterministic testing as well as internal timer ticks.
   */
  tick(): void {
    if (this.stopped) return;
    const current = this.now();
    for (const entry of this.entries.values()) {
      if (entry.mode !== 'interval') continue;
      if (entry.inflight) continue;
      if (entry.lastAttemptAt === undefined || current - entry.lastAttemptAt >= entry.intervalMs) {
        void this.runEntry(entry, false);
      }
    }
  }

  /**
   * Read the latest cached value synchronously without blocking.
   * For 'stale-while-revalidate' checks, triggers a background refresh if stale.
   */
  get<T>(id: string): T | undefined {
    const entry = this.entries.get(id) as RegisteredCheck<T> | undefined;
    if (!entry) return undefined;
    if (entry.mode === 'stale-while-revalidate' && !this.stopped && this.isStale(entry)) {
      void this.runEntry(entry, false);
    }
    return entry.value;
  }

  getSnapshot<T>(id: string): PeriodicCheckSnapshot<T> | undefined {
    const entry = this.entries.get(id) as RegisteredCheck<T> | undefined;
    if (!entry) return undefined;
    return {
      id: entry.id,
      value: entry.value,
      hasValue: entry.hasValue,
      checkedAt: entry.checkedAt,
      lastAttemptAt: entry.lastAttemptAt,
      running: Boolean(entry.inflight),
      lastError: entry.lastError,
    };
  }

  /**
   * Return a fresh cached value immediately, or await a single-flight refresh
   * when no value is cached yet, when stale, or when `force` is true.
   */
  async getOrWait<T>(
    id: string,
    options: { force?: boolean; throwOnError?: boolean } = {}
  ): Promise<T | undefined> {
    const entry = this.entries.get(id) as RegisteredCheck<T> | undefined;
    if (!entry) return undefined;
    const force = options.force === true;
    const throwOnError = options.throwOnError === true;

    if (!force && entry.hasValue && !this.isStale(entry)) {
      return entry.value;
    }
    if (this.stopped) {
      return entry.value;
    }
    if (!force && entry.inflight) {
      const value = await entry.inflight;
      if (throwOnError && entry.lastError && !entry.hasValue) {
        throw entry.lastError;
      }
      return value;
    }
    // Avoid request storms when a recent non-throwing check failed and has not gone stale yet.
    if (!force && !this.isStale(entry) && !throwOnError) {
      return entry.value;
    }
    return this.runEntry(entry, throwOnError);
  }

  async refresh<T>(
    id: string,
    options: { force?: boolean; throwOnError?: boolean } = {}
  ): Promise<T | undefined> {
    return this.getOrWait<T>(id, {
      force: options.force ?? true,
      throwOnError: options.throwOnError ?? false,
    });
  }

  onChange(listener: (event: PeriodicCheckChangeEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async stop(): Promise<void> {
    if (this.stopped) return;
    this.stopped = true;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    this.abortController.abort();
    const pending = Array.from(this.entries.values())
      .map((entry) => entry.inflight)
      .filter((promise): promise is Promise<unknown> => Boolean(promise));
    if (pending.length) {
      await Promise.allSettled(pending);
    }
  }

  private hasIntervalEntries(): boolean {
    for (const entry of this.entries.values()) {
      if (entry.mode === 'interval') return true;
    }
    return false;
  }

  private ensureTimer(): void {
    if (this.timer || this.stopped) return;
    this.timer = setInterval(() => this.tick(), this.tickMs);
    this.timer.unref?.();
  }

  private isStale(entry: { lastAttemptAt: number | undefined; intervalMs: number }): boolean {
    if (entry.lastAttemptAt === undefined) return true;
    return this.now() - entry.lastAttemptAt >= entry.intervalMs;
  }

  private runEntry<T>(entry: RegisteredCheck<T>, throwOnError: boolean): Promise<T | undefined> {
    if (entry.inflight) {
      return entry.inflight.then((value) => {
        if (throwOnError && entry.lastError) throw entry.lastError;
        return value;
      });
    }
    entry.lastAttemptAt = this.now();
    let runError: Error | undefined;
    const task = (async (): Promise<T | undefined> => {
      try {
        const next = await entry.check(this.abortController.signal);
        if (this.stopped) return entry.value;
        const prev = entry.hasValue ? entry.value : undefined;
        const changed = !entry.hasValue || !entry.isEqual(prev as T, next);
        entry.value = next;
        entry.hasValue = true;
        entry.checkedAt = this.now();
        entry.lastError = undefined;
        if (changed) {
          this.emitChange(entry, next, prev);
        }
        return entry.value;
      } catch (error) {
        const normalized = error instanceof Error ? error : new Error(String(error));
        entry.lastError = normalized;
        runError = normalized;
        return entry.value;
      } finally {
        entry.inflight = undefined;
      }
    })();

    entry.inflight = task;
    if (!throwOnError) {
      return task;
    }
    return task.then((value) => {
      if (runError) throw runError;
      return value;
    });
  }

  private emitChange<T>(entry: RegisteredCheck<T>, next: T, prev: T | undefined): void {
    if (entry.onChange) {
      try {
        entry.onChange(next, prev);
      } catch {
        // Listener failures must never break the shared scheduler.
      }
    }
    for (const listener of this.listeners) {
      try {
        listener({ id: entry.id, next, prev });
      } catch {
        // Listener failures must never break the shared scheduler.
      }
    }
  }
}
