import fs from 'node:fs';
import path from 'node:path';
import {
  MakerProjectRegistry,
  MakerProjectRegistryError,
  type MakerRegisteredProject,
} from '../projectRegistry.js';
import {
  inspectMakerProjectHealth,
  isConfiguredTitle,
  hasPublishedApp,
} from '../projectSettings.js';
import { MAKER_QR_CATEGORIES, inspectMakerQrcodePreparation } from '../qrcodePreflight.js';
import { isDeveloperId } from '../qrcodeInteraction.js';
import { readConsoleBranches, changeConsoleBranch } from './gitBranches.js';
import { isOwnGitRoot, samePath } from '../git/workspace.js';
import { runGit } from '../git/exec.js';
import { parseStatusZ } from '../git/status.js';
import { pullConsoleGit, type ConsoleGitPullResult } from './gitPull.js';
import { ConsoleError, type ConsoleProject } from './types.js';

function objectFile(filename: string): Record<string, any> {
  const stat = fs.statSync(filename);
  if (!stat.isFile() || stat.size > 2 * 1024 * 1024)
    throw new ConsoleError('Project configuration exceeds the supported size.');
  const data = JSON.parse(fs.readFileSync(filename, 'utf8'));
  if (!data || typeof data !== 'object' || Array.isArray(data))
    throw new ConsoleError('Invalid project configuration.');
  return data;
}
function optionalConfig(root: string, file: string): Record<string, any> {
  try {
    return objectFile(path.join(root, '.project', file));
  } catch {
    return {};
  }
}
function text(value: unknown): string | null {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : null;
}
async function git(
  root: string,
  args: string[],
  signal?: AbortSignal,
  timeout = 15000
): Promise<string> {
  signal?.throwIfAborted();
  const result = await runGit(
    ['-c', 'core.fsmonitor=false', '-c', 'core.quotePath=false', '--no-pager', ...args],
    {
      cwd: root,
      timeoutMs: timeout,
      maxBuffer: 1024 * 1024,
      signal,
      killSignal: 'SIGKILL',
      env: { GIT_OPTIONAL_LOCKS: '0' },
    }
  );
  return result.stdout;
}

export class ConsoleProjects {
  private readonly registry: MakerProjectRegistry;

  constructor(
    readonly filename: string,
    options: { legacyFilename?: string } = {}
  ) {
    this.registry = new MakerProjectRegistry(filename, options);
  }

  private registryOperation<T>(operation: () => T): T {
    try {
      return operation();
    } catch (error) {
      const status =
        error instanceof MakerProjectRegistryError
          ? { invalid: 400, missing: 404, unavailable: 409, busy: 409 }[error.code]
          : 400;
      throw new ConsoleError(error instanceof Error ? error.message : String(error), status);
    }
  }

  private describe(entry: MakerRegisteredProject): ConsoleProject {
    const error = entry.error;
    const config = error ? {} : optionalConfig(entry.path, 'project.json');
    const title = text(config.taptap_publish?.title)?.trim();
    const missingPublicationConfig = !error && (!title || title === '<game title, required>');
    const name =
      title && title !== '<game title, required>'
        ? title
        : path.basename(entry.path) + (error ? '' : '（缺少发布配置）');
    return {
      key: entry.key,
      projectid: entry.binding,
      path: entry.path,
      name,
      valid: !error,
      missingPublicationConfig,
      ...(error ? { error } : {}),
    };
  }

  add(directory: string): ConsoleProject {
    return this.describe(this.registryOperation(() => this.registry.add(directory)));
  }

  list(): ConsoleProject[] {
    return this.registryOperation(() => this.registry.list()).map((entry) => this.describe(entry));
  }
  resolve(key: string): ConsoleProject {
    return this.describe(this.registryOperation(() => this.registry.resolve(key)));
  }
  remove(key: string): void {
    this.registryOperation(() => this.registry.remove(key));
  }

  async previewServerChanges(key: string, signal?: AbortSignal) {
    const project = this.resolve(key);
    try {
      const deadline = Date.now() + 2000;
      const inspectGit = (args: string[]) => {
        const remaining = deadline - Date.now();
        if (remaining <= 0) throw new Error('Preview advisory check timed out.');
        return git(project.path, args, signal, remaining);
      };
      const config = optionalConfig(project.path, 'project.json');
      const resources = optionalConfig(project.path, 'resources.json');
      const entry = config['entry@server'] || resources['entry@server'];
      const normalized =
        typeof entry === 'string' ? entry.replace(/\\/g, '/').replace(/^\.\//, '') : '';
      const entries = normalized
        ? [normalized, 'scripts/' + normalized, 'assets/' + normalized]
        : [];
      const directories = entries
        .map((file) => path.posix.dirname(file))
        .filter((dir) => !['.', 'scripts', 'assets'].includes(dir));
      const files = new Set<string>();
      for (const entry of parseStatusZ(
        await inspectGit(['status', '--porcelain=v1', '-z', '--untracked-files=all'])
      )) {
        files.add(entry.path);
        if (entry.originalPath) files.add(entry.originalPath);
      }
      for (const file of files) {
        if (Date.now() >= deadline || signal?.aborted) return { checked: false, changed: false };
        const source = file.replace(/\.meta$/, '');
        if (!/\.(lua|luc)$/i.test(source)) continue;
        if (
          entries.includes(source) ||
          directories.some((dir) => source.startsWith(dir + '/')) ||
          /(^|\/)server(?:\/|\.lua$|\.luc$)/i.test(source)
        ) {
          return { checked: true, changed: true };
        }
        const meta = source + '.meta';
        const current = (() => {
          try {
            return objectFile(path.join(project.path, meta));
          } catch {
            return {};
          }
        })();
        if (current.c_or_s === 's' || current.c_or_s === 'cs')
          return { checked: true, changed: true };
        // Deleted files or a changed side marker must still use their prior classification.
        try {
          const previous = JSON.parse(await inspectGit(['show', 'HEAD:' + meta]));
          if (previous.c_or_s === 's' || previous.c_or_s === 'cs')
            return { checked: true, changed: true };
        } catch {
          /* Untracked files have no previous metadata. */
        }
      }
      return { checked: true, changed: false };
    } catch {
      return { checked: false, changed: false };
    }
  }

  async detail(key: string, signal?: AbortSignal) {
    signal?.throwIfAborted();
    const project = this.resolve(key);
    const config = optionalConfig(project.path, 'project.json');
    const settings = optionalConfig(project.path, 'settings.json');
    let gitState: { branch: string | null; head: string | null; changeCount: number | null } = {
      branch: null,
      head: null,
      changeCount: null,
    };
    try {
      const [branch, head, changes] = await Promise.all([
        git(project.path, ['branch', '--show-current'], signal),
        git(project.path, ['rev-parse', '--short', 'HEAD'], signal).catch(() => ''),
        this.changes(project.path, signal),
      ]);
      gitState = {
        branch: branch.trim() || '(detached)',
        head: head.trim() || null,
        changeCount: changes.length,
      };
    } catch {
      /* An initialized Maker directory may not yet have a Git checkout. */
    }
    signal?.throwIfAborted();
    this.resolve(key);
    const qrcodePreparation = inspectMakerQrcodePreparation(project.path);
    return {
      project,
      config: {
        qrcodePreparation,
        qrcodeNeedsInitialization: qrcodePreparation.status === 'needs_initialization',
        version: text(config.version),
        orientation: text(config.taptap_publish?.screen_orientation),
        entry: text(config['entry@client'] || config.entry),
        engineTag: text(settings.sources?.engine?.tag),
        multiplayer:
          typeof settings['@runtime']?.multiplayer?.enabled === 'boolean'
            ? settings['@runtime'].multiplayer.enabled
            : null,
        appId: text(config.taptap_publish?.app_id),
        developerId: isDeveloperId(config.taptap_publish?.developer_id)
          ? config.taptap_publish.developer_id
          : null,
        qrcodeNeedsTitle:
          !hasPublishedApp(config.taptap_publish || {}) &&
          !isConfiguredTitle(config.taptap_publish?.title),
        qrcodeNeedsCategory:
          !hasPublishedApp(config.taptap_publish || {}) &&
          !MAKER_QR_CATEGORIES.includes(config.taptap_publish?.category),
      },
      git: gitState,
      health: inspectMakerProjectHealth(project.path),
    };
  }

  private async changes(
    root: string,
    signal?: AbortSignal,
    untracked: 'normal' | 'all' = 'normal'
  ) {
    return parseStatusZ(
      await git(root, ['status', '--porcelain=v1', '-z', '--untracked-files=' + untracked], signal)
    ).map((entry) => ({ status: entry.status, path: entry.path }));
  }

  private gitProject(key: string) {
    const project = this.resolve(key);
    if (!isOwnGitRoot(project.path)) throw new ConsoleError('当前项目需要独立的 Git 仓库。', 409);
    return project;
  }

  private async gitProjectAsync(key: string, signal?: AbortSignal) {
    const project = this.resolve(key);
    let toplevel = '';
    try {
      toplevel = (await git(project.path, ['rev-parse', '--show-toplevel'], signal)).trim();
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new ConsoleError('当前项目需要独立的 Git 仓库。', 409);
    }
    if (!toplevel || !samePath(toplevel, project.path)) {
      throw new ConsoleError('当前项目需要独立的 Git 仓库。', 409);
    }
    return project;
  }

  async pullGit(key: string, signal?: AbortSignal): Promise<ConsoleGitPullResult> {
    const project = this.gitProject(key);
    return pullConsoleGit({
      projectPath: project.path,
      signal,
      ensureProject: () => {
        this.gitProject(key);
      },
    });
  }

  async changeBranch(key: string, body: Record<string, unknown>) {
    return changeConsoleBranch(this.gitProject(key), body, () => {
      this.gitProject(key);
    });
  }

  async git(key: string, skip: number, signal?: AbortSignal) {
    signal?.throwIfAborted();
    if (!Number.isSafeInteger(skip) || skip < 0 || skip > 100000)
      throw new ConsoleError('Invalid history offset.');
    const project = await this.gitProjectAsync(key, signal);
    const [branch, changes, shallow, branches] = await Promise.all([
      git(project.path, ['branch', '--show-current'], signal),
      this.changes(project.path, signal, 'all'),
      git(project.path, ['rev-parse', '--is-shallow-repository'], signal),
      readConsoleBranches((args, timeout) => git(project.path, args, signal, timeout)),
    ]);
    signal?.throwIfAborted();
    const head = await git(project.path, ['rev-parse', '--verify', 'HEAD'], signal).then(
      (value) => value.trim(),
      () => ''
    );
    signal?.throwIfAborted();
    const raw = head
      ? await git(
          project.path,
          [
            'log',
            '--all',
            '--topo-order',
            '-z',
            '--format=format:%H%x00%P%x00%an%x00%aI%x00%s',
            '--max-count=51',
            `--skip=${skip}`,
          ],
          signal
        )
      : '';
    const fields = raw.split('\0');
    const commits = [];
    for (let i = 0; i + 4 < fields.length; i += 5) {
      commits.push({
        hash: fields[i],
        parents: fields[i + 1].split(' ').filter(Boolean),
        author: fields[i + 2],
        date: fields[i + 3],
        subject: fields[i + 4],
      });
    }
    this.resolve(key);
    return {
      commits: commits.slice(0, 50),
      branch: branch.trim(),
      branches,
      head,
      changes,
      hasMore: commits.length > 50,
      shallow: shallow.trim() === 'true',
    };
  }

  commit(key: string, hash: string, signal?: AbortSignal) {
    signal?.throwIfAborted();
    if (!/^[a-f0-9]{40,64}$/.test(hash)) throw new ConsoleError('Invalid commit hash.');
    const project = this.resolve(key);
    return this.readCommit(project, hash, signal);
  }

  private async readCommit(project: ConsoleProject, hash: string, signal?: AbortSignal) {
    const [metadata, files, patch] = await Promise.all([
      git(
        project.path,
        ['show', '-s', '--format=%H%x00%s%x00%b%x00%an%x00%aI', hash, '--'],
        signal
      ),
      git(project.path, ['show', '--format=', '--name-status', '--no-renames', hash, '--'], signal),
      git(
        project.path,
        [
          'show',
          '--format=',
          '--no-ext-diff',
          '--no-textconv',
          '--no-renames',
          '--src-prefix=a/',
          '--dst-prefix=b/',
          '--unified=3',
          hash,
          '--',
        ],
        signal
      ).catch(() => 'Diff exceeds the console limit or cannot be displayed.'),
    ]);
    const [id, subject, body, author, date] = metadata.trimEnd().split('\0');
    this.resolve(project.key);
    return { hash: id, subject, body, author, date, files, patch };
  }
}
