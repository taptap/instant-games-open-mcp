#!/usr/bin/env node

/**
 * Resolve the target Git commit for Publish Maker Package.
 *
 * Supports:
 * - MAKER_BUILD_SOURCE=current-branch (default): current checked-out HEAD (branch or tag selected in GitHub UI)
 * - MAKER_BUILD_SOURCE=latest-beta-tag: online @taptap/maker@beta dist-tag -> maker-v<version> tag
 * - Optional MAKER_SOURCE_REF (CLI/script compatibility): explicit tag, version shorthand, branch, or commit SHA
 *
 * Also computes:
 * - relationship against origin/main (for clear summary notices)
 * - whether demo resources changed since the nearest ancestor maker-v* tag
 */

import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const PACKAGE_NAME = '@taptap/maker';
const NPM_VIEW_TIMEOUT_MS = 30 * 1000;
const SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const MAKER_TAG_PATTERN = /^maker-v(\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?)$/;

export const DEMO_RESOURCE_PATHS = [
  'resources/maker-demo',
  'packages/maker-canvas/src/presets',
  'src/maker/console/uiMotion/runtime/resourceMap.json',
];

function git(args, cwd) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function tryGit(args, cwd) {
  try {
    return git(args, cwd);
  } catch {
    return '';
  }
}

function readOnlineBetaVersion() {
  try {
    return execFileSync('npm', ['view', PACKAGE_NAME, 'dist-tags.beta'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: NPM_VIEW_TIMEOUT_MS,
    }).trim();
  } catch {
    return '';
  }
}

function hasOriginRemote(cwd) {
  return Boolean(tryGit(['remote', 'get-url', 'origin'], cwd));
}

function sanitizeSingleLine(value) {
  return String(value || '')
    .replace(/[\r\n]+/g, ' ')
    .trim();
}

function extractVersionCore(version) {
  const match = /^(\d+\.\d+\.\d+)/.exec(String(version || '').trim());
  return match ? match[1] : '';
}

function validateSourceRefInput(rawRef) {
  if (!rawRef) {
    return '';
  }
  if (rawRef.startsWith('-') || /\s/.test(rawRef) || rawRef.includes('..')) {
    throw new Error(
      `Invalid source_ref: "${rawRef}". Pass a tag (maker-v0.0.43-beta.2), version (0.0.43-beta.2), branch name, or commit SHA.`
    );
  }
  return rawRef;
}

function resolveCandidate(rawRef, cwd) {
  const tagCandidates = [];
  if (SEMVER_PATTERN.test(rawRef)) {
    tagCandidates.push(`maker-v${rawRef}`);
  }
  tagCandidates.push(rawRef);

  for (const candidate of tagCandidates) {
    const sha = tryGit(['rev-parse', '--verify', `refs/tags/${candidate}^{commit}`], cwd);
    if (sha) {
      return { sha, label: `tag:${candidate}`, tagName: candidate };
    }
  }

  const originBranchSha = tryGit(
    ['rev-parse', '--verify', `refs/remotes/origin/${rawRef}^{commit}`],
    cwd
  );
  if (originBranchSha) {
    return { sha: originBranchSha, label: `branch:${rawRef}`, tagName: '' };
  }

  const localBranchSha = tryGit(['rev-parse', '--verify', `refs/heads/${rawRef}^{commit}`], cwd);
  if (localBranchSha) {
    return { sha: localBranchSha, label: `branch:${rawRef}`, tagName: '' };
  }

  const directSha = tryGit(['rev-parse', '--verify', `${rawRef}^{commit}`], cwd);
  if (directSha) {
    return { sha: directSha, label: `commit:${directSha.slice(0, 7)}`, tagName: '' };
  }

  return null;
}

function fetchSourceRefIfNeeded(rawRef, cwd) {
  if (!hasOriginRemote(cwd)) {
    return;
  }

  const fetchCandidates = [];
  if (SEMVER_PATTERN.test(rawRef)) {
    fetchCandidates.push(`refs/tags/maker-v${rawRef}:refs/tags/maker-v${rawRef}`);
  }
  fetchCandidates.push(`refs/tags/${rawRef}:refs/tags/${rawRef}`);
  fetchCandidates.push(`refs/heads/${rawRef}:refs/remotes/origin/${rawRef}`);
  fetchCandidates.push(rawRef);

  for (const refspec of fetchCandidates) {
    try {
      git(['fetch', '--no-tags', 'origin', refspec], cwd);
      if (resolveCandidate(rawRef, cwd)) {
        return;
      }
    } catch {
      // Try next candidate refspec.
    }
  }
}

function resolveMainRelation(targetSha, mainRef, cwd) {
  let resolvedMain = tryGit(['rev-parse', '--verify', `${mainRef}^{commit}`], cwd);
  if (!resolvedMain && mainRef === 'origin/main' && hasOriginRemote(cwd)) {
    tryGit(['fetch', '--no-tags', 'origin', 'refs/heads/main:refs/remotes/origin/main'], cwd);
    resolvedMain = tryGit(['rev-parse', '--verify', `${mainRef}^{commit}`], cwd);
  }
  if (!resolvedMain) {
    return { relation: 'unknown', ahead: 0, behind: 0 };
  }

  const counts = tryGit(['rev-list', '--left-right', '--count', `${resolvedMain}...${targetSha}`], cwd);
  const match = /^(\d+)\s+(\d+)$/.exec(counts);
  if (!match) {
    return { relation: 'unknown', ahead: 0, behind: 0 };
  }

  const behind = Number(match[1]);
  const ahead = Number(match[2]);
  if (behind === 0 && ahead === 0) {
    return { relation: 'same_as_main', ahead, behind };
  }
  if (ahead === 0) {
    return { relation: `on_main_behind:${behind}`, ahead, behind };
  }
  if (behind === 0) {
    return { relation: `ahead_of_main:${ahead}`, ahead, behind };
  }
  return { relation: `diverged:${ahead}:${behind}`, ahead, behind };
}

function detectDemoResourcesChanged(targetSha, forceVerify, cwd) {
  if (forceVerify) {
    return { changed: true, baselineTag: '' };
  }

  const baselineTag = tryGit(
    ['describe', '--tags', '--abbrev=0', '--match', 'maker-v*', targetSha],
    cwd
  );
  if (!baselineTag) {
    return { changed: true, baselineTag: '' };
  }

  const diffOutput = tryGit(
    ['diff', '--name-only', baselineTag, targetSha, '--', ...DEMO_RESOURCE_PATHS],
    cwd
  );
  return {
    changed: Boolean(diffOutput),
    baselineTag,
  };
}

export function resolveMakerSourceRef(options = {}) {
  const cwd = options.cwd || process.cwd();
  const buildSource = (options.buildSource || 'current-branch').trim();
  const branchName = (options.branchName || '').trim();
  const refType = (options.refType || '').trim();
  const mainRef = (options.mainRef || 'origin/main').trim();
  const targetVersion = (options.targetVersion || '').trim();
  const forceDemoVerify = Boolean(options.forceDemoVerify);

  if (!['current-branch', 'latest-beta-tag'].includes(buildSource)) {
    throw new Error(
      `Unsupported build source: "${buildSource}". Expected "current-branch" or "latest-beta-tag".`
    );
  }

  let rawSourceRef = validateSourceRefInput((options.sourceRef || '').trim());
  if (!rawSourceRef && buildSource === 'latest-beta-tag') {
    const latestBeta = (options.latestBetaVersion || '').trim() || readOnlineBetaVersion();
    if (!latestBeta) {
      throw new Error(
        `Cannot resolve latest-beta-tag: ${PACKAGE_NAME} has no online beta dist-tag.`
      );
    }
    rawSourceRef = validateSourceRefInput(latestBeta);
  }

  let resolved;
  if (!rawSourceRef) {
    const headSha = tryGit(['rev-parse', '--verify', 'HEAD^{commit}'], cwd);
    if (!headSha) {
      throw new Error('Unable to resolve current HEAD commit.');
    }
    const isTagRef = refType === 'tag' || MAKER_TAG_PATTERN.test(branchName);
    resolved = {
      sha: headSha,
      label: branchName ? `${isTagRef ? 'tag' : 'branch'}:${branchName}` : 'HEAD',
      tagName: isTagRef ? branchName : '',
    };
  } else {
    resolved = resolveCandidate(rawSourceRef, cwd);
    if (!resolved) {
      fetchSourceRefIfNeeded(rawSourceRef, cwd);
      resolved = resolveCandidate(rawSourceRef, cwd);
    }
    if (!resolved) {
      throw new Error(
        `Cannot resolve source_ref "${rawSourceRef}". Expected an existing maker-v* tag, version shorthand (e.g. 0.0.43-beta.2), branch name, or commit SHA.`
      );
    }
  }

  const commitSubject = sanitizeSingleLine(tryGit(['show', '-s', '--format=%s', resolved.sha], cwd));
  const { relation: mainRelation, ahead: mainAhead, behind: mainBehind } = resolveMainRelation(
    resolved.sha,
    mainRef,
    cwd
  );

  const tagMatch = MAKER_TAG_PATTERN.exec(resolved.tagName);
  const sourceTagVersion = tagMatch ? tagMatch[1] : '';
  const sourceCore = extractVersionCore(sourceTagVersion);
  const targetCore = extractVersionCore(targetVersion);
  const versionCoreMismatch = Boolean(sourceCore && targetCore && sourceCore !== targetCore);

  const { changed: demoResourcesChanged, baselineTag: demoResourcesBaselineTag } =
    detectDemoResourcesChanged(resolved.sha, forceDemoVerify, cwd);

  return {
    targetSha: resolved.sha,
    targetShortSha: resolved.sha.slice(0, 7),
    sourceLabel: resolved.label,
    commitSubject,
    mainRelation,
    mainAhead,
    mainBehind,
    sourceTagVersion,
    versionCoreMismatch,
    demoResourcesChanged,
    demoResourcesBaselineTag,
  };
}

function writeOutput(name, value) {
  const outputPath = process.env.GITHUB_OUTPUT;
  if (outputPath) {
    appendFileSync(outputPath, `${name}=${sanitizeSingleLine(value)}\n`, 'utf8');
  }
}

function main() {
  const result = resolveMakerSourceRef({
    buildSource: process.env.MAKER_BUILD_SOURCE || 'current-branch',
    sourceRef: process.env.MAKER_SOURCE_REF || '',
    latestBetaVersion: process.env.MAKER_LATEST_BETA_VERSION || '',
    branchName: process.env.GITHUB_REF_NAME || '',
    refType: process.env.GITHUB_REF_TYPE || '',
    mainRef: process.env.MAKER_MAIN_REF || 'origin/main',
    targetVersion: process.env.MAKER_TARGET_VERSION || '',
    forceDemoVerify: process.env.MAKER_FORCE_DEMO_VERIFY === 'true',
  });

  writeOutput('target_sha', result.targetSha);
  writeOutput('target_short_sha', result.targetShortSha);
  writeOutput('source_label', result.sourceLabel);
  writeOutput('commit_subject', result.commitSubject);
  writeOutput('main_relation', result.mainRelation);
  writeOutput('source_tag_version', result.sourceTagVersion);
  writeOutput('version_core_mismatch', String(result.versionCoreMismatch));
  writeOutput('demo_resources_changed', String(result.demoResourcesChanged));
  writeOutput('demo_resources_baseline_tag', result.demoResourcesBaselineTag);

  console.log(`Source ref: ${result.sourceLabel}`);
  console.log(`Target commit: ${result.targetSha} (${result.commitSubject || 'no subject'})`);
  console.log(`Relation to main: ${result.mainRelation}`);
  if (result.sourceTagVersion) {
    console.log(`Source tag version: ${result.sourceTagVersion}`);
  }
  if (result.versionCoreMismatch) {
    console.log(
      `Warning: source tag version (${result.sourceTagVersion}) core differs from target version (${process.env.MAKER_TARGET_VERSION}).`
    );
  }
  console.log(
    `Demo resources changed: ${result.demoResourcesChanged}${
      result.demoResourcesBaselineTag ? ` (baseline: ${result.demoResourcesBaselineTag})` : ''
    }`
  );
}

const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
