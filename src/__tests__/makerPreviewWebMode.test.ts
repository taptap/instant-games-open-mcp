import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  inspectWebPreviewSupport,
  normalizePreviewTarget,
  requireWebPreviewProject,
} from '../maker/preview/configuration.js';
import { injectWebGuestSkipLogin, webPreviewAddress } from '../maker/preview/web.js';
import { executePreviewOperation } from '../maker/cli/preview.js';
import { ConsoleProjects } from '../maker/console/projects.js';
import { ConsoleTasks } from '../maker/console/tasks.js';
import { createConsoleExecutor } from '../maker/console/executor.js';
import { PreviewOwner } from '../maker/preview/owner.js';

function createBoundProject(
  parent: string,
  name: string,
  options: {
    projectId?: string;
    multiplayer?: boolean;
    env?: 'production' | 'rnd';
  } = {}
): string {
  const dir = path.join(parent, name);
  fs.mkdirSync(path.join(dir, '.maker-mcp'), { recursive: true });
  fs.mkdirSync(path.join(dir, '.project'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, '.maker-mcp/config.json'),
    JSON.stringify({ project_id: 'maker-' + name })
  );
  if (options.env) {
    fs.mkdirSync(path.join(dir, '.maker'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, '.maker/taptap-maker.local.json'),
      JSON.stringify({ env: options.env })
    );
  }
  fs.writeFileSync(
    path.join(dir, '.project/project.json'),
    JSON.stringify({
      ...(options.projectId ? { project_id: options.projectId } : {}),
      entry: 'main.lua',
    })
  );
  fs.writeFileSync(path.join(dir, '.project/resources.json'), JSON.stringify({}));
  fs.writeFileSync(
    path.join(dir, '.project/settings.json'),
    JSON.stringify(options.multiplayer ? { '@runtime': { multiplayer: { enabled: true } } } : {})
  );
  fs.writeFileSync(path.join(dir, 'scripts/main.lua'), 'print("ok")\n');
  return fs.realpathSync.native(dir);
}

describe('web runtime preview mode (P2)', () => {
  let root: string;
  let originalHome: string | undefined;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-web-preview-'));
    originalHome = process.env.TAPTAP_MAKER_HOME;
    process.env.TAPTAP_MAKER_HOME = path.join(root, 'home');
  });

  afterEach(() => {
    if (originalHome === undefined) delete process.env.TAPTAP_MAKER_HOME;
    else process.env.TAPTAP_MAKER_HOME = originalHome;
    fs.rmSync(root, { recursive: true, force: true });
  });

  test('injectWebGuestSkipLogin injects -skip_login before player scripts idempotently', () => {
    const html = '<!doctype html><html><head><script src="index.min.js"></script></head></html>';
    const injected = injectWebGuestSkipLogin(html);
    expect(injected).toContain("arguments:['-skip_login']");
    expect(injected.indexOf("arguments:['-skip_login']")).toBeLessThan(
      injected.indexOf('index.min.js')
    );
    expect(injectWebGuestSkipLogin(injected)).toBe(injected);
  });

  test('webPreviewAddress produces stable project-scoped localhost origins', () => {
    const a1 = webPreviewAddress('/projects/alpha');
    const a2 = webPreviewAddress('/projects/alpha');
    const b = webPreviewAddress('/projects/beta');
    expect(a1).toEqual(a2);
    expect(a1.hostname).toMatch(/^maker-[a-f0-9]{24}\.localhost$/);
    expect(a1.port).toBeGreaterThanOrEqual(20000);
    expect(a1.port).toBeLessThan(40000);
    expect(a1.hostname).not.toBe(b.hostname);
  });

  test('supports guest/player web preview for both single-player and multiplayer projects', () => {
    const single = createBoundProject(root, 'single', { projectId: 'p_xzoc' });
    const singleNoId = createBoundProject(root, 'single-noid', {});
    const multi = createBoundProject(root, 'multi', { projectId: 'm_uxk3', multiplayer: true });

    expect(requireWebPreviewProject(single, 'guest')).toBeUndefined();
    expect(requireWebPreviewProject(single, 'player')).toBe('p_xzoc');
    expect(requireWebPreviewProject(singleNoId, 'guest')).toBeUndefined();
    expect(() => requireWebPreviewProject(singleNoId, 'player')).toThrow(/p_ 或 m_ 开头/);
    expect(requireWebPreviewProject(multi, 'guest')).toBeUndefined();
    expect(requireWebPreviewProject(multi, 'player')).toBe('m_uxk3');

    const singleSupport = inspectWebPreviewSupport(single);
    expect(singleSupport.network_required).toBe(false);
    expect(singleSupport.guest.supported).toBe(true);
    expect(singleSupport.player.supported).toBe(true);

    const noIdSupport = inspectWebPreviewSupport(singleNoId);
    expect(noIdSupport.guest.supported).toBe(true);
    expect(noIdSupport.player.supported).toBe(false);

    const multiSupport = inspectWebPreviewSupport(multi);
    expect(multiSupport.network_required).toBe(true);
    expect(multiSupport.guest.supported).toBe(true);
    expect(multiSupport.player.supported).toBe(true);
    expect(multiSupport.player.project_id).toBe('m_uxk3');

    expect(normalizePreviewTarget(undefined)).toBe('desktop');
    expect(normalizePreviewTarget('web')).toBe('web');
    expect(() => normalizePreviewTarget('invalid')).toThrow(/desktop.*web/);
  });

  test('rejects conflicting or misplaced web CLI flags', async () => {
    const single = createBoundProject(root, 'single-flags', { projectId: 'p_demo' });
    const conflict = await executePreviewOperation('start', {
      target_dir: single,
      web: true,
      target: 'desktop',
    });
    expect(conflict.ok).toBe(false);
    expect(String(conflict.error)).toMatch(/不能同时指定/);

    const misplaced = await executePreviewOperation('status', {
      target_dir: single,
      web: true,
    });
    expect(misplaced.ok).toBe(false);
    expect(String(misplaced.error)).toMatch(/仅可用于/);

    const owner = new PreviewOwner();
    const badRuntime = await executePreviewOperation(
      'start',
      { target_dir: single, web: true, runtime: '/abs/UrhoXRuntime' },
      undefined,
      owner
    );
    expect(badRuntime.ok).toBe(false);
    expect(String(badRuntime.error)).toMatch(/不支持外置桌面 --runtime/);
    await owner.close();
  });

  test('console tasks validate previewTarget and forward web target/auth to executor', async () => {
    const single = createBoundProject(root, 'console-web', { projectId: 'p_xzoc' });
    const registry = new ConsoleProjects(path.join(root, 'home/projects.json'));
    const project = registry.add(single);
    const seen: Array<{ action: string; previewTarget?: string; previewAuthMode?: string }> = [];
    const tasks = new ConsoleTasks(registry, async (opts) => {
      seen.push({
        action: opts.action,
        previewTarget: opts.previewTarget,
        previewAuthMode: opts.previewAuthMode,
      });
      return { ok: true };
    });

    expect(() =>
      tasks.start(
        project.key,
        'preview.stop',
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        'web'
      )
    ).toThrow(/Invalid preview target/);
    expect(() =>
      tasks.start(
        project.key,
        'preview.start',
        undefined,
        undefined,
        undefined,
        undefined,
        'guest',
        'mobile'
      )
    ).toThrow(/Invalid preview target/);

    const task = tasks.start(
      project.key,
      'preview.start',
      undefined,
      undefined,
      undefined,
      undefined,
      'player',
      'web'
    );
    expect(task.previewTarget).toBe('web');
    expect(task.previewAuthMode).toBe('player');
    await tasks.settled();
    expect(seen).toEqual([
      { action: 'preview.start', previewTarget: 'web', previewAuthMode: 'player' },
    ]);

    const rndProj = createBoundProject(root, 'console-web-rnd', {
      projectId: 'm_rnd',
      multiplayer: true,
      env: 'rnd',
    });
    const owner = new PreviewOwner();
    const executor = createConsoleExecutor({ entry: process.argv[1], previewOwner: owner });
    const res = await executor({
      project: rndProj,
      action: 'preview.start',
      previewTarget: 'web',
      previewAuthMode: 'player',
      onOutput: () => {},
    });
    expect(res.ok).toBe(false);
    expect(String(res.error)).toMatch(/production/);
    await owner.close();
  });
});
