/**
 * Maker cloud workspace Git API: status, diff and commit of the project's
 * server-side workspace. Authenticated with the user-level Maker PAT.
 */

import { requireMakerPat } from '../auth/pat.js';
import { getMakerEndpoints, requireMakerEndpoint } from '../config.js';
import { fetchWithTimeout } from '../fetchTimeout.js';
import { loadProjectConfig } from '../storage.js';

export interface CloudGitStatusFile {
  path: string;
  indexStatus: string;
  worktreeStatus: string;
  originalPath?: string;
}

export interface CloudGitStatus {
  gitMode: 'standard' | 'bare';
  branch: string | null;
  head: string | null;
  clean: boolean;
  files: CloudGitStatusFile[];
}

export interface CloudGitDiff {
  patch: string;
  staged: boolean;
}

export interface CloudGitCommitResult {
  status: 'committed' | 'noop';
  commitSha: string | null;
  changedFiles: number;
}

export type CloudGitCommitInput = {
  message: string;
  expectedHead?: string;
} & ({ paths: string[]; all?: undefined } | { all: true; paths?: undefined });

export class CloudGitError extends Error {
  constructor(
    message: string,
    readonly httpStatus: number,
    readonly code?: string,
    /** True when a commit request may have succeeded (timeout, network error, 5xx, or a lost success body). */
    readonly outcomeUnknown = false
  ) {
    super(message);
    this.name = 'CloudGitError';
  }
}

const READ_TIMEOUT_MS = 15_000;
const PRECHECK_TIMEOUT_MS = 3_000;
const COMMIT_TIMEOUT_MS = 60_000;

export function resolveCloudAppId(projectRoot: string): string {
  const appId = loadProjectConfig(projectRoot)?.project_id;
  if (!appId) {
    throw new Error(`${projectRoot} is not bound to a Maker project (.maker-mcp/config.json).`);
  }
  return appId;
}

function cloudGitUrl(appId: string, action: 'status' | 'diff' | 'commit'): URL {
  const apiBase = requireMakerEndpoint('apiBase', getMakerEndpoints().apiBase).replace(/\/$/, '');
  return new URL(`${apiBase}/apps/${encodeURIComponent(appId)}/git/${action}`);
}

export interface CloudWorkspacePrecheck {
  status: 'clean' | 'dirty' | 'unavailable';
  appId: string;
  branch: string | null;
  head: string | null;
  gitMode?: 'standard' | 'bare';
  files: CloudGitStatusFile[];
  error?: string;
}

export interface CloudUncommittedNotice {
  status: 'dirty';
  branch: string | null;
  head: string | null;
  fileCount: number;
  files: CloudGitStatusFile[];
  fileSummary: string[];
  notice: string;
  suggestion: string;
}

function normalizeCloudStatusFiles(raw: unknown): CloudGitStatusFile[] {
  if (!Array.isArray(raw)) return [];
  const valid: CloudGitStatusFile[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as Record<string, unknown>;
    if (typeof candidate.path !== 'string' || !candidate.path.trim()) continue;
    valid.push({
      path: candidate.path,
      indexStatus: typeof candidate.indexStatus === 'string' ? candidate.indexStatus : ' ',
      worktreeStatus: typeof candidate.worktreeStatus === 'string' ? candidate.worktreeStatus : ' ',
      ...(typeof candidate.originalPath === 'string' && candidate.originalPath.trim()
        ? { originalPath: candidate.originalPath }
        : {}),
    });
  }
  return valid;
}

export function formatCloudStatusFile(file: CloudGitStatusFile): string {
  const code = `${file.indexStatus || ' '}${file.worktreeStatus || ' '}`;
  return file.originalPath
    ? `${code} ${file.originalPath} -> ${file.path}`
    : `${code} ${file.path}`;
}

export function buildCloudUncommittedNotice(
  precheck: CloudWorkspacePrecheck
): CloudUncommittedNotice | null {
  try {
    if (!precheck || precheck.status !== 'dirty') return null;
    const files = normalizeCloudStatusFiles(precheck.files);
    if (files.length === 0) return null;
    const fileSummary = files.map(formatCloudStatusFile);
    const previewList = files
      .slice(0, 5)
      .map((file) => file.path)
      .join(', ');
    const more = files.length > 5 ? ` 等共 ${files.length} 个文件` : '';
    return {
      status: 'dirty',
      branch: precheck.branch ?? null,
      head: precheck.head ?? null,
      fileCount: files.length,
      files,
      fileSummary,
      notice: `提示：当前 Maker 云端工作区存在 ${files.length} 个未提交修改（${previewList}${more}），可能未包含在本地已拉取的已提交版本中。`,
      suggestion:
        '如需拉取这些云端修改，可先用 `taptap-maker git cloud-diff` 查看差异，确认后由项目所有者在 Maker 网页端或通过 `taptap-maker git cloud-commit` 提交，再运行 `taptap-maker git sync`；如只需已提交版本则无需操作。',
    };
  } catch {
    return null;
  }
}

export async function inspectCloudWorkspaceBeforePull(
  appId: string,
  options: { pat?: string; timeoutMs?: number; signal?: AbortSignal } = {}
): Promise<CloudWorkspacePrecheck> {
  if (options.signal?.aborted) {
    return {
      status: 'unavailable',
      appId,
      branch: null,
      head: null,
      files: [],
      error: '云端 Git 状态检查已取消。',
    };
  }
  try {
    const status = await getCloudGitStatus(appId, {
      pat: options.pat,
      timeoutMs: options.timeoutMs ?? PRECHECK_TIMEOUT_MS,
      signal: options.signal,
    });
    if (!status || typeof status.clean !== 'boolean') {
      return {
        status: 'unavailable',
        appId,
        branch: null,
        head: null,
        files: [],
        error: '云端 Git 状态返回格式异常，无法确认是否存在未提交修改。',
      };
    }
    const files = normalizeCloudStatusFiles(status.files);
    if (!status.clean) {
      if (files.length === 0) {
        return {
          status: 'unavailable',
          appId,
          branch: status.branch ?? null,
          head: status.head ?? null,
          gitMode: status.gitMode,
          files: [],
          error: '云端 Git 状态返回 clean=false 但未返回有效的修改文件列表，无法确认云端改动。',
        };
      }
      return {
        status: 'dirty',
        appId,
        branch: status.branch ?? null,
        head: status.head ?? null,
        gitMode: status.gitMode,
        files,
      };
    }
    return {
      status: 'clean',
      appId,
      branch: status.branch ?? null,
      head: status.head ?? null,
      gitMode: status.gitMode,
      files: [],
    };
  } catch (error) {
    return {
      status: 'unavailable',
      appId,
      branch: null,
      head: null,
      files: [],
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export function getCloudGitStatus(
  appId: string,
  options: { pat?: string; timeoutMs?: number; signal?: AbortSignal } = {}
): Promise<CloudGitStatus> {
  return readJson(
    cloudGitUrl(appId, 'status'),
    options.pat,
    options.timeoutMs,
    options.signal
  ) as Promise<CloudGitStatus>;
}

export async function getCloudGitDiff(
  appId: string,
  options: { path?: string; staged?: boolean; pat?: string } = {}
): Promise<CloudGitDiff> {
  const url = cloudGitUrl(appId, 'diff');
  if (options.path) url.searchParams.set('path', options.path);
  if (options.staged !== undefined) url.searchParams.set('staged', String(options.staged));
  return (await readJson(url, options.pat)) as CloudGitDiff;
}

/** Never retried: the API has no idempotency key. */
export async function commitCloudGit(
  appId: string,
  input: CloudGitCommitInput,
  options: { pat?: string } = {}
): Promise<CloudGitCommitResult> {
  const body: Record<string, unknown> = { message: input.message };
  if (input.all) body.all = true;
  else body.paths = input.paths;
  if (input.expectedHead) body.expectedHead = input.expectedHead;
  let response: Response;
  try {
    response = await fetchWithTimeout(
      fetch,
      cloudGitUrl(appId, 'commit').toString(),
      {
        method: 'POST',
        headers: { ...authHeaders(options.pat), 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
      COMMIT_TIMEOUT_MS,
      'Maker cloud git commit'
    );
  } catch (error) {
    throw new CloudGitError(
      error instanceof Error ? error.message : String(error),
      0,
      undefined,
      true
    );
  }
  if (!response.ok) throw await responseError(response, response.status >= 500);
  try {
    return (await response.json()) as CloudGitCommitResult;
  } catch (error) {
    // Headers already said success. Losing the body must not look like a
    // definite failure, or the caller would skip cloud-status and might retry.
    throw new CloudGitError(
      `云端 Git 提交响应读取失败，提交可能已经成功（${
        error instanceof Error ? error.message : String(error)
      }）`,
      response.status,
      undefined,
      true
    );
  }
}

function authHeaders(pat?: string): Record<string, string> {
  const token = pat?.trim() || requireMakerPat().token;
  return { Authorization: `Bearer ${token}`, Accept: 'application/json' };
}

async function readJson(
  url: URL,
  pat?: string,
  timeoutMs = READ_TIMEOUT_MS,
  parentSignal?: AbortSignal
): Promise<unknown> {
  if (parentSignal?.aborted) {
    throw new CloudGitError('Maker cloud git request aborted', 0);
  }
  const controller = new AbortController();
  let timedOut = false;
  const onParentAbort = () => controller.abort();
  parentSignal?.addEventListener('abort', onParentAbort, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const raceWithAbort = <T>(promise: Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const onAbort = () => {
        reject(
          new CloudGitError(
            timedOut
              ? `Maker cloud git request timed out after ${timeoutMs}ms`
              : 'Maker cloud git request aborted',
            0
          )
        );
      };
      if (controller.signal.aborted) {
        onAbort();
        return;
      }
      controller.signal.addEventListener('abort', onAbort, { once: true });
      promise.then(
        (value) => {
          controller.signal.removeEventListener('abort', onAbort);
          resolve(value);
        },
        (error) => {
          controller.signal.removeEventListener('abort', onAbort);
          reject(error);
        }
      );
    });

  try {
    let response: Response;
    try {
      response = await raceWithAbort(
        fetch(url.toString(), {
          headers: authHeaders(pat),
          signal: controller.signal,
        })
      );
    } catch (error) {
      if (error instanceof CloudGitError) throw error;
      if (controller.signal.aborted) {
        throw new CloudGitError(
          timedOut
            ? `Maker cloud git request timed out after ${timeoutMs}ms`
            : 'Maker cloud git request aborted',
          0
        );
      }
      throw new CloudGitError(error instanceof Error ? error.message : String(error), 0);
    }
    if (!response.ok) throw await raceWithAbort(responseError(response));
    return await raceWithAbort(response.json());
  } finally {
    clearTimeout(timer);
    parentSignal?.removeEventListener('abort', onParentAbort);
  }
}

async function responseError(response: Response, outcomeUnknown = false): Promise<CloudGitError> {
  let code: string | undefined;
  let detail = '';
  try {
    const body = (await response.json()) as { code?: unknown; error?: unknown; message?: unknown };
    code = typeof body.code === 'string' ? body.code : undefined;
    detail = [body.error, body.message].filter((item) => typeof item === 'string').join(' ');
  } catch {
    // Non-JSON error body; the HTTP status is enough.
  }
  return new CloudGitError(
    `${cloudGitHint(response.status)}（HTTP ${response.status}${code ? ` ${code}` : ''}${detail ? `: ${detail}` : ''}）`,
    response.status,
    code,
    outcomeUnknown
  );
}

function cloudGitHint(status: number): string {
  switch (status) {
    case 401:
      return 'Maker 用户 PAT 无效或已过期，请运行 `taptap-maker login` 重新登录';
    case 403:
      return '没有该项目的云端 Git 权限（提交云端改动仅限项目 owner）';
    case 404:
      return '项目不存在或已删除';
    case 409:
      return '云端仓库当前不能提交（HEAD 已变化、云端存在暂存区内容、有未完成的 Git 操作或项目繁忙），请在 Maker 网页端检查后重试';
    case 413:
      return '请求或 Git 输出超出上限，请按单个路径查看';
    case 503:
    case 504:
      return '云端运行时暂不可用或正在唤醒，请稍后重试';
    default:
      return '云端 Git 请求失败';
  }
}
