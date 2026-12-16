import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PeriodicChecks } from '../maker/system/periodicChecks.js';
import { ConsoleProjects } from '../maker/console/projects.js';
import { startConsoleServer } from '../maker/console/server.js';

describe('PeriodicChecks shared scheduler', () => {
  it('runs interval checks on start and on due ticks, deduplicates in-flight, emits onChange, and preserves last good value on error', async () => {
    let clock = 1_000;
    const scheduler = new PeriodicChecks({ now: () => clock, tickMs: 60_000 });
    let count = 0;
    const perCheckChanges: Array<{ next: string; prev: string | undefined }> = [];
    const globalChanges: Array<{ id: string; next: unknown; prev: unknown }> = [];

    scheduler.onChange((event) => globalChanges.push(event));
    scheduler.register<string>({
      id: 'demo.version',
      intervalMs: 10_000,
      mode: 'interval',
      runOnStart: true,
      check: async () => {
        count += 1;
        if (count === 1) return '1.0.0';
        if (count === 2) throw new Error('transient network failure');
        return '1.1.0';
      },
      onChange: (next, prev) => perCheckChanges.push({ next, prev }),
    });

    scheduler.start();
    expect(await scheduler.getOrWait<string>('demo.version')).toBe('1.0.0');
    expect(perCheckChanges).toEqual([{ next: '1.0.0', prev: undefined }]);
    expect(globalChanges).toEqual([{ id: 'demo.version', next: '1.0.0', prev: undefined }]);

    // Not due yet -> tick does nothing
    clock += 5_000;
    scheduler.tick();
    expect(count).toBe(1);

    // Due -> transient error preserves last good value '1.0.0'
    clock += 5_000;
    scheduler.tick();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(count).toBe(2);
    expect(scheduler.get<string>('demo.version')).toBe('1.0.0');
    expect(scheduler.getSnapshot<string>('demo.version')?.lastError?.message).toBe(
      'transient network failure'
    );

    // Next due tick recovers and emits onChange('1.1.0', '1.0.0')
    clock += 10_000;
    scheduler.tick();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(count).toBe(3);
    expect(scheduler.get<string>('demo.version')).toBe('1.1.0');
    expect(perCheckChanges).toEqual([
      { next: '1.0.0', prev: undefined },
      { next: '1.1.0', prev: '1.0.0' },
    ]);

    await scheduler.stop();
  });

  it('supports stale-while-revalidate mode with single-flight dedupe and clean abort on stop', async () => {
    const clock = 10_000;
    const scheduler = new PeriodicChecks({ now: () => clock });
    let aborted = false;
    let calls = 0;

    scheduler.register<{ status: string }>({
      id: 'lazy.probe',
      intervalMs: 30_000,
      mode: 'stale-while-revalidate',
      runOnStart: false,
      initialValue: { status: 'checking' },
      check: (signal) => {
        calls += 1;
        return new Promise((_resolve, reject) => {
          signal.addEventListener(
            'abort',
            () => {
              aborted = true;
              reject(new Error('CANCELLED'));
            },
            { once: true }
          );
        });
      },
    });

    // Synchronous read returns initialValue immediately and kicks off single-flight check
    expect(scheduler.get('lazy.probe')).toEqual({ status: 'checking' });
    expect(scheduler.get('lazy.probe')).toEqual({ status: 'checking' });
    expect(calls).toBe(1);

    await scheduler.stop();
    expect(aborted).toBe(true);
  });

  it('throttles failed initial non-throwing checks until interval expires and still allows force refresh', async () => {
    let clock = 50_000;
    let calls = 0;
    const scheduler = new PeriodicChecks({ now: () => clock });
    scheduler.register<string>({
      id: 'offline.runtime',
      intervalMs: 30 * 60_000,
      mode: 'interval',
      runOnStart: true,
      check: async () => {
        calls += 1;
        if (calls === 1) throw new Error('offline');
        return '1.42.5';
      },
    });

    scheduler.start();
    expect(await scheduler.getOrWait<string>('offline.runtime')).toBeUndefined();
    expect(calls).toBe(1);

    // Repeated reads within interval must not storm remote endpoint
    clock += 5_000;
    expect(await scheduler.getOrWait<string>('offline.runtime')).toBeUndefined();
    expect(await scheduler.getOrWait<string>('offline.runtime')).toBeUndefined();
    expect(calls).toBe(1);

    // Explicit force refresh bypasses cooldown
    expect(await scheduler.getOrWait<string>('offline.runtime', { force: true })).toBe('1.42.5');
    expect(calls).toBe(2);

    await scheduler.stop();
  });

  it('console server periodically re-checks desktop and web runtime releases without keeping idle server alive', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-console-periodic-'));
    const projectDir = path.join(root, 'game');
    fs.mkdirSync(path.join(projectDir, '.maker-mcp'), { recursive: true });
    fs.mkdirSync(path.join(projectDir, '.project'), { recursive: true });
    fs.writeFileSync(
      path.join(projectDir, '.maker-mcp', 'config.json'),
      JSON.stringify({ project_id: 'p_demo' })
    );
    fs.writeFileSync(
      path.join(projectDir, '.project', 'project.json'),
      JSON.stringify({ project_id: 'p_demo', version: '1.0.0' })
    );

    let clock = 100_000;
    let desktopVersion = '1.42.4';
    const desktopFetcher = jest.fn(async () => ({
      version: desktopVersion,
      sha256: 'a'.repeat(64),
      url: `https://example.invalid/${desktopVersion}.zip`,
    }));

    const registry = new ConsoleProjects(path.join(root, 'registry.json'));
    const item = registry.add(projectDir);
    const server = await startConsoleServer({
      registry,
      html: '<html></html>',
      version: 'test',
      now: () => clock,
      runtimeCheckIntervalMs: 30 * 60_000,
      fetchRuntimeRelease: desktopFetcher,
      execute: async () => ({
        ok: true,
        install_state: 'ready',
        process_alive: false,
        runtime: { runtime_version: '1.42.4' },
      }),
    });

    try {
      const url = server.origin + '/api/projects/' + item.key + '/preview';
      const first = (await (await fetch(url)).json()) as { runtime_update_version?: string };
      expect(first.runtime_update_version).toBeUndefined();
      expect(desktopFetcher).toHaveBeenCalledTimes(1);

      // Simulate CDN publishing 1.42.5 while console stays open for 30 minutes
      desktopVersion = '1.42.5';
      clock += 30 * 60_000;
      server.periodicChecks.tick();
      await new Promise((resolve) => setTimeout(resolve, 20));

      const second = (await (await fetch(url)).json()) as { runtime_update_version?: string };
      expect(second.runtime_update_version).toBe('1.42.5');
      expect(desktopFetcher).toHaveBeenCalledTimes(2);
    } finally {
      await server.close();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
