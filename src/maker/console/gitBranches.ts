import { createGitRunner, gitOperationInProgress, type GitRunner } from '../git/merge.js';
import { consolePreviewBlocksGit } from './gitPull.js';
import { ConsoleError, type ConsoleProject } from './types.js';

export interface BranchTip {
  name: string;
  local?: string;
  remote?: string;
  lastCommitAt?: string;
  lastCommitUnix?: number;
}

/** Local branches plus the last fetched origin refs, sorted with main first then most recently active. */
export async function readConsoleBranches(run: GitRunner): Promise<BranchTip[]> {
  const refs = await run(
    [
      'for-each-ref',
      '--format=%(refname)%09%(objectname)%09%(symref)%09%(committerdate:iso-strict)%09%(committerdate:unix)',
      'refs/heads/',
      'refs/remotes/origin/',
    ],
    15000
  );
  const branches = new Map<string, BranchTip>();
  for (const line of refs.trimEnd().split('\n')) {
    const [ref, hash, symbolic, isoDate, unixRaw] = line.split('\t');
    if (!hash || symbolic) continue;
    const local = ref.startsWith('refs/heads/');
    const name = ref.slice(local ? 'refs/heads/'.length : 'refs/remotes/origin/'.length);
    const tip = branches.get(name) ?? { name };
    tip[local ? 'local' : 'remote'] = hash;
    const unix = Number(unixRaw);
    if (Number.isFinite(unix) && unix > 0 && (!tip.lastCommitUnix || unix > tip.lastCommitUnix)) {
      tip.lastCommitUnix = unix;
      if (isoDate) tip.lastCommitAt = isoDate;
    }
    branches.set(name, tip);
  }
  return [...branches.values()].sort((a, b) => {
    if (a.name === 'main' && b.name !== 'main') return -1;
    if (b.name === 'main' && a.name !== 'main') return 1;
    const diff = (b.lastCommitUnix ?? 0) - (a.lastCommitUnix ?? 0);
    if (diff !== 0) return diff;
    return a.name.localeCompare(b.name);
  });
}

function stop(message: string): never {
  throw new ConsoleError(message, 409);
}

/** Switch the local working tree of a verified Maker project to a confirmed branch tip. */
export async function changeConsoleBranch(
  project: ConsoleProject,
  body: Record<string, unknown>,
  ensureProject: () => void
) {
  const { action, branch, head, target, targetHead } = body;
  if (action !== 'switch') {
    stop('制造工作台仅支持切换分支；提交、新建分支、推送与合并请交给本地 AI 处理。');
  }
  const root = project.path;
  const run = createGitRunner(root);
  const read = (args: string[]) => run(args, 15000);
  if (await gitOperationInProgress(root, run)) stop('请先完成当前 Git 操作。');
  if (await consolePreviewBlocksGit(root)) stop('请先停止本地预览再操作分支。');
  const current = (await read(['branch', '--show-current'])).trim();
  const refs = await readConsoleBranches(run);
  const tip = refs.find((ref) => ref.name === current);
  if (!current || !tip?.local || current !== branch || head !== tip.local)
    stop('当前分支或提交已变化，请刷新后重新确认。');
  const dirty = await read(['status', '--porcelain=v1', '-z', '--untracked-files=all']);
  ensureProject();
  if (dirty) stop('工作区有未提交改动，请先让本地 AI 处理后再切换分支。');
  if (
    typeof target !== 'string' ||
    !target ||
    target === 'HEAD' ||
    target === '@' ||
    target.startsWith('-') ||
    target.length > 240
  )
    stop('请选择有效的目标分支。');
  await read(['check-ref-format', 'refs/heads/' + target]).catch(() =>
    stop('分支名无效，请刷新后重新选择。')
  );
  const next = refs.find((ref) => ref.name === target);
  if (!next || (next.local || next.remote) !== targetHead || current === target)
    stop('目标分支已变化，请刷新后重新确认。');
  const checkout = ['switch', '--no-overwrite-ignore', '--no-guess'];
  await run(
    next.local
      ? [...checkout, target]
      : [...checkout, '-c', target, '--track', 'refs/remotes/origin/' + target],
    0
  );
  return { message: '已切换到 ' + target + '。' };
}
