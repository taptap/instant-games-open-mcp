import fs from 'node:fs';
import path from 'node:path';
import { GitCommandError as ExecGitError, runGit } from '../git/exec.js';
import { buildCloudUncommittedNotice, inspectCloudWorkspaceBeforePull } from '../git/cloud.js';
import { previewStatus } from '../preview/session.js';
import { sanitizeDiagnosticValue } from '../server/diagnosticRedaction.js';
import { loadProjectConfig } from '../storage.js';

const MAX_CONFLICT_FILES = 30;
const MAX_PATH_LENGTH = 180;
const MAX_DETAIL_LENGTH = 2000;
const INSPECT_TIMEOUT_MS = 15000;
const FETCH_TIMEOUT_MS = 60000;

/** 控制台 Git 拉取的固定结果。提示词只在同一文件两边都改过时出现。 */
export interface ConsoleGitPullResult {
  outcome: 'updated' | 'up_to_date' | 'ahead' | 'blocked' | 'conflict' | 'unavailable';
  message: string;
  detail?: string;
  prompt?: string;
  dialog: boolean;
  aheadCount: number;
  behindCount: number;
  localChangeCount: number;
  conflictFiles: string[];
  cloudUncommittedFiles?: string[];
  cloudSuggestion?: string;
}

export interface PullConsoleGitOptions {
  projectPath: string;
  signal?: AbortSignal;
  /** 返回 true 时拒绝拉取。缺省时无法确认预览已停止也拒绝。 */
  previewBlocks?: (projectPath: string) => Promise<boolean>;
  /** 写入前再次确认项目仍是这次操作开始时的目录。 */
  ensureProject?: () => void;
  onGit?: (args: readonly string[]) => void;
}

class GitCommandError extends Error {
  constructor(
    message: string,
    readonly stderr: string,
    readonly stdout: string
  ) {
    super(message);
  }
}

/**
 * 在已校验的 Maker 项目目录执行控制台拉取。
 * 只允许同名分支、且文件不相交时的快进。有本地提交时不改写历史。
 */
export async function pullConsoleGit(
  options: PullConsoleGitOptions
): Promise<ConsoleGitPullResult> {
  try {
    const result = await pullConsoleGitUnsafe(options);
    return await appendCloudWorkspaceNotice(options, result);
  } catch (error) {
    if (!(error instanceof GitCommandError)) throw error;
    return {
      outcome: 'unavailable',
      message: '暂时无法完成拉取。制造工作台没有修改游戏文件，也没有改用其它合并方式。',
      detail: gitDetail(error),
      dialog: false,
      aheadCount: 0,
      behindCount: 0,
      localChangeCount: 0,
      conflictFiles: [],
    };
  }
}

const CONSOLE_CLOUD_SUGGESTION =
  '如需同步这些云端改动，请先在 Maker 网页端提交或让本地 AI 检查云端差异后再拉取。';

async function appendCloudWorkspaceNotice(
  options: PullConsoleGitOptions,
  result: ConsoleGitPullResult
): Promise<ConsoleGitPullResult> {
  if (!['updated', 'up_to_date', 'ahead'].includes(result.outcome)) return result;
  if (options.signal?.aborted) return result;
  try {
    options.ensureProject?.();
    const appId = loadProjectConfig(options.projectPath)?.project_id;
    if (!appId) return result;
    const precheck = await inspectCloudWorkspaceBeforePull(appId, {
      signal: options.signal,
    });
    if (options.signal?.aborted) return result;
    options.ensureProject?.();
    const notice = buildCloudUncommittedNotice(precheck);
    if (!notice) return result;
    return {
      ...result,
      message: `${result.message} ${notice.notice}`,
      cloudUncommittedFiles: notice.fileSummary,
      cloudSuggestion: CONSOLE_CLOUD_SUGGESTION,
    };
  } catch {
    return result;
  }
}

async function pullConsoleGitUnsafe(options: PullConsoleGitOptions): Promise<ConsoleGitPullResult> {
  const root = options.projectPath;
  const run = (args: string[], timeout: number) => git(root, args, timeout, options);
  const blocked = (
    message: string,
    extra: Partial<ConsoleGitPullResult> = {}
  ): ConsoleGitPullResult => ({
    outcome: 'blocked',
    message,
    dialog: false,
    aheadCount: 0,
    behindCount: 0,
    localChangeCount: 0,
    conflictFiles: [],
    ...extra,
  });

  options.ensureProject?.();
  const branch = (await run(['branch', '--show-current'], INSPECT_TIMEOUT_MS)).trim();
  if (!branch) {
    return blocked('当前未检出分支，请先回到本地分支。');
  }
  if (await gitOperationInProgress(root, run)) {
    return blocked('已有未完成的 Git 操作。制造工作台没有继续拉取，请让 AI 检查。');
  }
  const previewBlocks = options.previewBlocks ?? consolePreviewBlocksGit;
  if (await previewBlocks(root)) {
    return blocked('本地预览仍在运行或无法确认已停止。请先停止预览后再拉取。');
  }

  options.ensureProject?.();
  try {
    await run(['fetch', '--prune', 'origin'], FETCH_TIMEOUT_MS);
  } catch (error) {
    return {
      outcome: 'unavailable',
      message: '暂时无法确认远端。请检查登录或网络后再试。',
      detail: gitDetail(error),
      dialog: false,
      aheadCount: 0,
      behindCount: 0,
      localChangeCount: 0,
      conflictFiles: [],
    };
  }

  const remote = 'refs/remotes/origin/' + branch;
  if (!(await refExists(root, run, remote))) {
    return blocked('远端尚无同名分支。请先推送当前分支。');
  }
  const counts = await aheadBehind(root, run, remote);
  const localChanges = await localChangePaths(root, run);
  const base = {
    aheadCount: counts.aheadCount,
    behindCount: counts.behindCount,
    localChangeCount: localChanges.count,
    conflictFiles: [] as string[],
    dialog: false,
  };
  if (counts.aheadCount === 0 && counts.behindCount === 0) {
    return { outcome: 'up_to_date', message: '本地代码已经和远端一致。', ...base };
  }
  if (counts.behindCount === 0) {
    return {
      outcome: 'ahead',
      message: `本地有 ${counts.aheadCount} 个未推送提交。提交或推送请继续交给本地 AI 处理。`,
      ...base,
    };
  }

  const incoming = await changedPaths(root, run, 'HEAD', remote);
  const dirtyOverlap = overlappingPaths(localChanges.paths, incoming);
  if (counts.aheadCount === 0) {
    if (dirtyOverlap.length > 0) {
      return conflictResult(root, branch, counts, localChanges.count, dirtyOverlap);
    }
    return updateByFastForward(root, run, options, branch, counts, localChanges.count);
  }

  const remoteCommitPaths = await changedPaths(root, run, 'HEAD...' + remote);
  const localCommitPaths = await changedPaths(root, run, remote + '...HEAD');
  const overlap = uniquePaths([
    ...overlappingPaths(localCommitPaths, remoteCommitPaths),
    ...dirtyOverlap,
  ]);
  if (overlap.length > 0) {
    return conflictResult(root, branch, counts, localChanges.count, overlap);
  }
  return {
    outcome: 'blocked',
    message: '本地有未推送提交，远端也有新提交。制造工作台不会改写历史，请让 AI 处理。',
    ...base,
  };
}

/** 组装交给 AI 的固定提示词。不包含差异、命令或凭证。 */
export function buildConflictPrompt(input: {
  projectPath: string;
  branch?: string;
  aheadCount: number;
  behindCount: number;
  localChangeCount: number;
  conflictFiles: string[];
}): string {
  const shown = input.conflictFiles.slice(0, MAX_CONFLICT_FILES).map(clipPath);
  const hidden = input.conflictFiles.length - shown.length;
  const files = shown.join('\n') + (hidden > 0 ? `\n其余 ${hidden} 个文件未列出。` : '');
  return [
    '制造工作台无法安全拉取，因为下面的文件在本地和远端都有改动。制造工作台没有修改这些文件，没有合并，也没有 stash。',
    '',
    `项目：${input.projectPath}`,
    '分支：' + (input.branch || 'main'),
    `本地未推送提交：${input.aheadCount}`,
    `远端新提交：${input.behindCount}`,
    `本地未提交修改：${input.localChangeCount} 个`,
    '冲突文件：',
    files,
    '',
    '请先读取这些文件的本地内容和远端同名分支的对应版本，用普通话说明两边分别改了什么。不要执行 pull、rebase、stash、reset 或 checkout。给出保留方案后，等我确认再改文件。',
  ].join('\n');
}

export async function consolePreviewBlocksGit(projectPath: string): Promise<boolean> {
  try {
    const status = await previewStatus(projectPath);
    return status.process_alive !== false;
  } catch {
    return true;
  }
}

async function updateByFastForward(
  root: string,
  run: (args: string[], timeout: number) => Promise<string>,
  options: PullConsoleGitOptions,
  branch: string,
  counts: { aheadCount: number; behindCount: number },
  localChangeCount: number
): Promise<ConsoleGitPullResult> {
  options.ensureProject?.();
  try {
    if ((await run(['branch', '--show-current'], INSPECT_TIMEOUT_MS)).trim() !== branch) {
      return {
        outcome: 'blocked',
        message: '拉取期间分支已变化，请刷新后再操作。',
        dialog: false,
        ...counts,
        localChangeCount,
        conflictFiles: [],
      };
    }
    // 快进不设杀进程超时。中途杀掉 Git 会留下 index.lock，之后按钮会一直拒绝。
    await run(
      [
        '-c',
        'merge.ff=only',
        'merge',
        '--no-autostash',
        '--no-overwrite-ignore',
        '--ff-only',
        'refs/remotes/origin/' + branch,
      ],
      0
    );
  } catch (error) {
    if (await pathExists(root, run, 'MERGE_HEAD')) {
      await abortOwnOperation(run, ['merge', '--abort']);
    }
    if (await pathExists(root, run, 'MERGE_HEAD')) {
      return {
        outcome: 'blocked',
        message: '拉取未完成。请让 AI 检查当前 Git 状态，不要再次点击拉取。',
        detail: gitDetail(error),
        dialog: false,
        aheadCount: counts.aheadCount,
        behindCount: counts.behindCount,
        localChangeCount,
        conflictFiles: [],
      };
    }
    const files = overwrittenFiles(error instanceof GitCommandError ? error.stderr : '');
    if (files.length > 0) return conflictResult(root, branch, counts, localChangeCount, files);
    return {
      outcome: 'blocked',
      message: '这次不能安全更新代码。请让 AI 检查当前 Git 状态。制造工作台没有改用其它合并方式。',
      detail: gitDetail(error),
      dialog: false,
      aheadCount: counts.aheadCount,
      behindCount: counts.behindCount,
      localChangeCount,
      conflictFiles: [],
    };
  }
  const kept = localChangeCount > 0 ? '，本地未提交修改仍保留' : '';
  return {
    outcome: 'updated',
    message: `已拉取 ${counts.behindCount} 个远端提交${kept}。`,
    dialog: false,
    aheadCount: counts.aheadCount,
    behindCount: counts.behindCount,
    localChangeCount,
    conflictFiles: [],
  };
}

function conflictResult(
  root: string,
  branch: string,
  counts: { aheadCount: number; behindCount: number },
  localChangeCount: number,
  conflictFiles: string[]
): ConsoleGitPullResult {
  const files = uniquePaths(conflictFiles);
  return {
    outcome: 'conflict',
    message: '这些文件两边都改过，制造工作台没有更新代码。请把提示词复制给 AI。',
    prompt: String(
      sanitizeDiagnosticValue(
        buildConflictPrompt({
          projectPath: root,
          branch,
          aheadCount: counts.aheadCount,
          behindCount: counts.behindCount,
          localChangeCount,
          conflictFiles: files,
        })
      )
    ),
    dialog: true,
    aheadCount: counts.aheadCount,
    behindCount: counts.behindCount,
    localChangeCount,
    conflictFiles: files.slice(0, MAX_CONFLICT_FILES),
  };
}

async function abortOwnOperation(
  run: (args: string[], timeout: number) => Promise<string>,
  args: string[]
): Promise<boolean> {
  try {
    await run(args, INSPECT_TIMEOUT_MS);
    return true;
  } catch {
    return false;
  }
}

async function git(
  root: string,
  args: string[],
  timeout: number,
  options: PullConsoleGitOptions
): Promise<string> {
  options.signal?.throwIfAborted();
  options.onGit?.(args);
  try {
    const result = await runGit(
      [
        '-c',
        'core.fsmonitor=false',
        '-c',
        'core.quotePath=false',
        '-c',
        'gc.auto=0',
        '--no-pager',
        ...args,
      ],
      {
        cwd: root,
        timeoutMs: timeout,
        killSignal: 'SIGTERM',
        maxBuffer: 1024 * 1024,
        signal: options.signal,
        env: {
          GIT_OPTIONAL_LOCKS: '0',
          GIT_EDITOR: 'true',
          GIT_SEQUENCE_EDITOR: 'true',
        },
      }
    );
    return result.stdout;
  } catch (error) {
    const failure = error as Partial<ExecGitError>;
    throw new GitCommandError(
      failure.message || 'git failed',
      failure.stderr || '',
      failure.stdout || ''
    );
  }
}

async function gitOperationInProgress(
  root: string,
  run: (args: string[], timeout: number) => Promise<string>
): Promise<boolean> {
  for (const name of [
    'MERGE_HEAD',
    'REBASE_HEAD',
    'CHERRY_PICK_HEAD',
    'BISECT_LOG',
    'rebase-merge',
    'rebase-apply',
    'index.lock',
  ]) {
    if (await pathExists(root, run, name)) return true;
  }
  return false;
}

async function pathExists(
  root: string,
  run: (args: string[], timeout: number) => Promise<string>,
  name: string
): Promise<boolean> {
  const relative = (await run(['rev-parse', '--git-path', name], INSPECT_TIMEOUT_MS)).trim();
  return fs.existsSync(path.resolve(root, relative));
}

async function refExists(
  root: string,
  run: (args: string[], timeout: number) => Promise<string>,
  ref: string
): Promise<boolean> {
  try {
    await run(['rev-parse', '--verify', '--quiet', ref], INSPECT_TIMEOUT_MS);
    return true;
  } catch {
    return false;
  }
}

async function aheadBehind(
  root: string,
  run: (args: string[], timeout: number) => Promise<string>,
  remote: string
): Promise<{ aheadCount: number; behindCount: number }> {
  const text = await run(
    ['rev-list', '--left-right', '--count', 'HEAD...' + remote],
    INSPECT_TIMEOUT_MS
  );
  const [ahead, behind] = text.trim().split(/\s+/);
  return {
    aheadCount: Number.parseInt(ahead || '0', 10) || 0,
    behindCount: Number.parseInt(behind || '0', 10) || 0,
  };
}

async function localChangePaths(
  root: string,
  run: (args: string[], timeout: number) => Promise<string>
): Promise<{ count: number; paths: string[] }> {
  const raw = await run(
    ['status', '--porcelain=v1', '-z', '--untracked-files=normal'],
    INSPECT_TIMEOUT_MS
  );
  const records = raw.split('\0');
  const paths: string[] = [];
  let count = 0;
  for (let index = 0; index < records.length && records[index]; index += 1) {
    const entry = records[index];
    count += 1;
    paths.push(entry.slice(3));
    if (/[RC]/.test(entry.slice(0, 2)) && records[index + 1]) {
      paths.push(records[(index += 1)]);
    }
  }
  return { count, paths };
}

async function changedPaths(
  root: string,
  run: (args: string[], timeout: number) => Promise<string>,
  from: string,
  to?: string
): Promise<string[]> {
  const range = to ? [from, to] : [from];
  const raw = await run(
    ['diff', '--name-status', '-z', '--find-renames', ...range],
    INSPECT_TIMEOUT_MS
  );
  const records = raw.split('\0');
  const paths: string[] = [];
  for (let index = 0; index < records.length && records[index]; index += 1) {
    const status = records[index];
    const first = records[(index += 1)];
    if (!first) break;
    paths.push(first);
    if (/^[RC]\d*$/.test(status)) {
      const second = records[(index += 1)];
      if (second) paths.push(second);
    }
  }
  return paths;
}

function overlappingPaths(local: string[], incoming: string[]): string[] {
  const remote = incoming.map(normalizePath);
  const hits: string[] = [];
  const seen = new Set<string>();
  for (const file of local) {
    const current = normalizePath(file);
    const directory = current.endsWith('/') ? current : '';
    for (const candidate of remote) {
      const same =
        current === candidate ||
        (directory !== '' && candidate.startsWith(directory)) ||
        (candidate.endsWith('/') && current.startsWith(candidate));
      if (same && !seen.has(candidate)) {
        seen.add(candidate);
        hits.push(candidate);
      }
    }
  }
  return hits;
}

function uniquePaths(paths: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const file of paths) {
    const key = normalizePath(file);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(file);
  }
  return result;
}

function normalizePath(file: string): string {
  return file.replace(/\\/g, '/').replace(/^\.\//, '');
}

function clipPath(file: string): string {
  return file.length <= MAX_PATH_LENGTH ? file : file.slice(0, MAX_PATH_LENGTH) + '…';
}

function overwrittenFiles(stderr: string): string[] {
  const match = stderr.match(/would be overwritten by merge:\r?\n([\s\S]*?)\r?\nPlease /);
  if (!match) return [];
  return match[1]
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function gitDetail(error: unknown): string {
  const text = error instanceof GitCommandError ? error.stderr || error.message : '';
  return String(sanitizeDiagnosticValue(text)).slice(0, MAX_DETAIL_LENGTH);
}
