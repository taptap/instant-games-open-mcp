/**
 * `taptap-maker git <subcommand>`: Maker Git capabilities for local AI agents.
 */

import path from 'node:path';
import { loadProjectConfig } from '../storage.js';
import { sanitizeDiagnosticValue } from '../server/diagnosticRedaction.js';
import {
  CLOUD_PRE_PULL_COMMIT_MESSAGE,
  CloudGitError,
  checkLocalSyncPreconditions,
  commitCloudGit,
  ensureAuthenticatedOrigin,
  ensureGitAvailable,
  formatCloudStatusFile,
  getCloudGitDiff,
  getCloudGitStatus,
  inspectCloudWorkspaceBeforePull,
  inspectMakerRemoteSyncStatus,
  isUntrackedCloudFile,
  parseCloudChangesPolicy,
  pushMakerProject,
  resolveCloudAppId,
  resolveUsableMakerGitWorkspace,
  syncMakerProject,
  type CloudGitStatusFile,
} from '../git/index.js';

export const GIT_CLI_USAGE = [
  '  taptap-maker git status [--target-dir DIR]          # local state + ahead/behind (fetches)',
  '  taptap-maker git sync [--target-dir DIR] [--cloud-changes ask|commit|committed-only|diff] [--cloud-commit-message MSG]',
  '                                                      # check cloud workspace, fetch, fast-forward or merge origin/main',
  '  taptap-maker git push [--target-dir DIR] [--message MSG]',
  '                                                      # sync, commit, push; commits blocking cloud changes',
  '  taptap-maker git cloud-status [--target-dir DIR | --app-id ID]',
  '  taptap-maker git cloud-diff [--target-dir DIR | --app-id ID] [--path PATH] [--staged]',
  '  taptap-maker git cloud-commit [--target-dir DIR | --app-id ID] --message MSG (--all | PATH...)',
  '                                [--expected-head SHA]',
];

type Options = Record<string, string | boolean>;

export async function runGitCli(
  subcommand: string | undefined,
  options: Options,
  positionals: string[]
): Promise<void> {
  let result: Record<string, unknown>;
  try {
    result = await executeGitCommand(subcommand, options, positionals);
  } catch (error) {
    result = { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
  process.stdout.write(
    JSON.stringify(sanitizeDiagnosticValue(result), null, options.json ? undefined : 2) + '\n'
  );
  if (!result.ok) process.exitCode = 1;
}

export async function executeGitCommand(
  subcommand: string | undefined,
  options: Options,
  positionals: string[]
): Promise<Record<string, unknown>> {
  const targetDir = path.resolve(
    typeof options.target_dir === 'string' ? options.target_dir : process.cwd()
  );
  const message = typeof options.message === 'string' ? options.message : undefined;
  switch (subcommand) {
    case 'status': {
      const status = await inspectMakerRemoteSyncStatus(targetDir);
      return { ok: !status.failure, ...status };
    }
    case 'sync': {
      ensureGitAvailable();
      const policy = parseCloudChangesPolicy(
        typeof options.cloud_changes === 'string' ? options.cloud_changes : undefined
      );
      const { projectRoot } = resolveUsableMakerGitWorkspace(targetDir);
      const boundAppId = loadProjectConfig(projectRoot)?.project_id;
      const explicitAppId = typeof options.app_id === 'string' ? options.app_id.trim() : '';
      if (explicitAppId && explicitAppId !== boundAppId) {
        throw new Error(
          boundAppId
            ? `git sync 仅允许同步当前目录绑定的项目（${boundAppId}），不能使用冲突的 --app-id（${explicitAppId}）。`
            : `git sync 仅支持已绑定 Maker 项目的目录，不能通过 --app-id（${explicitAppId}）覆盖绑定。`
        );
      }
      const appId = boundAppId;
      const cloudCommitMessage =
        typeof options.cloud_commit_message === 'string' && options.cloud_commit_message.trim()
          ? options.cloud_commit_message.trim()
          : CLOUD_PRE_PULL_COMMIT_MESSAGE;
      let cloudWorkspace: Record<string, unknown> | undefined;

      // Always verify local branch/git-operation readiness BEFORE any remote cloud write.
      if (policy !== 'diff') {
        const localReady = await checkLocalSyncPreconditions(projectRoot);
        if (!localReady.ok) {
          return {
            ok: false,
            projectRoot,
            ...(appId ? { appId } : {}),
            outcome: localReady.outcome,
            message: localReady.message,
            aheadCount: 0,
            behindCount: 0,
            localChangeCount: 0,
            conflictFiles: [],
          };
        }
      }

      if (policy === 'diff' && !appId) {
        return {
          ok: false,
          outcome: 'unavailable',
          projectRoot,
          message: '当前目录未绑定 Maker 项目，无法查看云端工作区差异。',
        };
      }

      if (appId) {
        const precheck = await inspectCloudWorkspaceBeforePull(appId);
        const decisionOptions = buildCloudPullDecisionOptions('sync', projectRoot, appId);

        if (policy === 'diff') {
          if (precheck.status === 'unavailable') {
            return {
              ok: false,
              outcome: 'cloud_status_unavailable',
              projectRoot,
              appId,
              message: `无法获取云端工作区状态，已取消差异查看（${precheck.error || 'unknown error'}）；未修改本地仓库。`,
              cloudWorkspace: { status: 'unavailable', error: precheck.error },
            };
          }
          if (precheck.status === 'clean') {
            return {
              ok: true,
              outcome: 'cloud_diff',
              projectRoot,
              appId,
              message: '云端工作区当前干净，没有未提交修改；未修改本地仓库。',
              cloudWorkspace: {
                status: 'clean',
                branch: precheck.branch,
                head: precheck.head,
                files: [],
                fileSummary: [],
                untrackedFiles: [],
              },
              diff: { patch: '', staged: false },
              options: decisionOptions.filter((option) => option.id === 'pull_committed_only'),
            };
          }
          const diff = await getCloudGitDiff(appId);
          const untrackedFiles = precheck.files
            .filter(isUntrackedCloudFile)
            .map((file: CloudGitStatusFile) => file.path);
          return {
            ok: true,
            outcome: 'cloud_diff',
            projectRoot,
            appId,
            message:
              '已获取云端未提交修改的差异（未跟踪文件仅列路径，不含内容）。查看后可选择提交云端修改再拉取，或仅拉取已提交版本。',
            cloudWorkspace: {
              status: 'dirty',
              branch: precheck.branch,
              head: precheck.head,
              files: precheck.files,
              fileSummary: precheck.files.map(formatCloudStatusFile),
              untrackedFiles,
            },
            diff,
            options: decisionOptions.filter((option) => option.id !== 'view_diff'),
          };
        }

        if (precheck.status === 'dirty') {
          if (policy === 'ask') {
            return {
              ok: false,
              outcome: 'cloud_changes_detected',
              projectRoot,
              appId,
              message: `检测到 Maker 云端工作区存在 ${precheck.files.length} 个未提交修改；直接拉取只会同步已提交版本，不会包含这些云端改动。请选择处理方式。`,
              cloudWorkspace: {
                status: 'dirty',
                branch: precheck.branch,
                head: precheck.head,
                files: precheck.files,
                fileSummary: precheck.files.map(formatCloudStatusFile),
              },
              options: decisionOptions,
            };
          }
          if (policy === 'commit') {
            try {
              const commit = await commitCloudGit(appId, {
                message: cloudCommitMessage,
                expectedHead: precheck.head || undefined,
                all: true,
              });
              cloudWorkspace = {
                status: commit.status === 'committed' ? 'committed_before_pull' : 'clean',
                headBeforePull: precheck.head,
                commitStatus: commit.status,
                commitSha: commit.commitSha,
                changedFiles: commit.changedFiles,
              };
            } catch (error) {
              if (error instanceof CloudGitError && error.outcomeUnknown) {
                return {
                  ok: false,
                  outcome: 'cloud_commit_outcome_unknown',
                  projectRoot,
                  appId,
                  outcomeUnknown: true,
                  message: `${error.message}。提交可能已经成功：请先运行 taptap-maker git cloud-status --target-dir ${projectRoot} 确认，不要直接重试提交。`,
                };
              }
              throw error;
            }
          } else {
            cloudWorkspace = {
              status: 'uncommitted_skipped',
              headBeforePull: precheck.head,
              uncommittedFiles: precheck.files,
              uncommittedSummary: precheck.files.map(formatCloudStatusFile),
              warning: `仅拉取了已提交版本；Maker 云端工作区仍有 ${precheck.files.length} 个未提交修改未同步到本地。`,
            };
          }
        } else if (precheck.status === 'unavailable') {
          cloudWorkspace = {
            status: 'unavailable',
            warning: `未能确认云端工作区状态（${precheck.error || 'unknown error'}）；本次仅完成 Git 仓库同步。`,
          };
        } else {
          cloudWorkspace = {
            status: 'clean',
            branch: precheck.branch,
            head: precheck.head,
          };
        }
        await ensureAuthenticatedOrigin({ cwd: projectRoot, appId });
      }

      const sync = await syncMakerProject(projectRoot);
      if (cloudWorkspace?.commitSha && typeof sync.localHead === 'string') {
        cloudWorkspace.commitSynced =
          sync.localHead === cloudWorkspace.commitSha || sync.outcome === 'updated';
      }
      const syncWarning =
        cloudWorkspace?.status === 'uncommitted_skipped'
          ? `（注意：云端仍有 ${((cloudWorkspace.uncommittedFiles as CloudGitStatusFile[]) || []).length} 个未提交修改未拉取）`
          : cloudWorkspace?.status === 'unavailable'
            ? '（注意：未能确认云端工作区是否存在未提交修改）'
            : '';
      return {
        ok: ['updated', 'up_to_date', 'ahead'].includes(sync.outcome),
        projectRoot,
        ...(appId ? { appId } : {}),
        ...sync,
        message: `${sync.message}${syncWarning}`,
        ...(cloudWorkspace ? { cloudWorkspace } : {}),
      };
    }
    case 'push': {
      const push = await pushMakerProject({ cwd: targetDir, message });
      return { ok: !push.failure && (push.pushed || push.status === 'clean'), ...push };
    }
    case 'cloud-status': {
      const appId = cloudAppId(targetDir, options);
      return { ok: true, appId, ...(await getCloudGitStatus(appId)) };
    }
    case 'cloud-diff': {
      const appId = cloudAppId(targetDir, options);
      const diff = await getCloudGitDiff(appId, {
        path: typeof options.path === 'string' ? options.path : undefined,
        staged: options.staged === true,
      });
      return { ok: true, appId, ...diff };
    }
    case 'cloud-commit': {
      const appId = cloudAppId(targetDir, options);
      if (!message?.trim()) throw new Error('cloud-commit requires --message MSG.');
      const all = options.all === true;
      if (all === positionals.length > 0) {
        throw new Error('cloud-commit requires exactly one of --all or PATH arguments.');
      }
      const expectedHead =
        typeof options.expected_head === 'string'
          ? options.expected_head
          : (await getCloudGitStatus(appId)).head || undefined;
      try {
        const commit = await commitCloudGit(appId, {
          message,
          expectedHead,
          ...(all ? { all: true as const } : { paths: positionals }),
        });
        return { ok: true, appId, ...commit };
      } catch (error) {
        if (error instanceof CloudGitError && error.outcomeUnknown) {
          return {
            ok: false,
            appId,
            outcomeUnknown: true,
            error: `${error.message}。提交可能已经成功：先运行 taptap-maker git cloud-status 确认，不要直接重试 cloud-commit。`,
          };
        }
        throw error;
      }
    }
    default:
      throw new Error(
        ['Unknown taptap-maker git subcommand.', 'Usage:', ...GIT_CLI_USAGE].join('\n')
      );
  }
}

function buildCloudPullDecisionOptions(
  mode: 'sync',
  targetDir: string,
  appId: string
): Array<{ id: string; label: string; command: string }> {
  const quotedDir = JSON.stringify(targetDir);
  return [
    {
      id: 'commit_then_pull',
      label: '提交云端修改后再拉取',
      command: `taptap-maker git ${mode} --target-dir ${quotedDir} --cloud-changes commit`,
    },
    {
      id: 'pull_committed_only',
      label: '仅拉取已提交版本',
      command: `taptap-maker git ${mode} --target-dir ${quotedDir} --cloud-changes committed-only`,
    },
    {
      id: 'view_diff',
      label: '查看差异后决定',
      command: `taptap-maker git cloud-diff --app-id ${appId}`,
    },
  ];
}

function cloudAppId(targetDir: string, options: Options): string {
  const explicitAppId = typeof options.app_id === 'string' ? options.app_id.trim() : '';
  if (explicitAppId) return explicitAppId;
  const directConfigAppId = loadProjectConfig(targetDir)?.project_id;
  if (directConfigAppId) return directConfigAppId;
  return resolveCloudAppId(resolveUsableMakerGitWorkspace(targetDir).projectRoot);
}
