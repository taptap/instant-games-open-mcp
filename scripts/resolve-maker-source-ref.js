#!/usr/bin/env node

/**
 * Inspect the checked-out Git commit for Publish Maker Package.
 *
 * Outputs:
 * - target_sha / target_short_sha / source_label / commit_subject
 * - main_relation / on_main (used for summary notices and guarding GitHub raw demo verify)
 * - demo_resources_changed / demo_resources_baseline_tag (skip redundant remote downloads)
 */

import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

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

function hasOriginRemote(cwd) {
  return Boolean(tryGit(['remote', 'get-url', 'origin'], cwd));
}

function sanitizeSingleLine(value) {
  return String(value || '')
    .replace(/[\r\n]+/g, ' ')
    .trim();
}

function resolveMainRelation(targetSha, mainRef, cwd) {
  let resolvedMain = tryGit(['rev-parse', '--verify', `${mainRef}^{commit}`], cwd);
  if (!resolvedMain && mainRef === 'origin/main' && hasOriginRemote(cwd)) {
    tryGit(['fetch', '--no-tags', 'origin', 'refs/heads/main:refs/remotes/origin/main'], cwd);
    resolvedMain = tryGit(['rev-parse', '--verify', `${mainRef}^{commit}`], cwd);
  }
  if (!resolvedMain) {
    return { relation: 'unknown', onMain: false };
  }

  const counts = tryGit(['rev-list', '--left-right', '--count', `${resolvedMain}...${targetSha}`], cwd);
  const match = /^(\d+)\s+(\d+)$/.exec(counts);
  if (!match) {
    return { relation: 'unknown', onMain: false };
  }

  const behind = Number(match[1]);
  const ahead = Number(match[2]);
  if (behind === 0 && ahead === 0) {
    return { relation: 'same_as_main', onMain: true };
  }
  if (ahead === 0) {
    return { relation: `on_main_behind:${behind}`, onMain: true };
  }
  if (behind === 0) {
    return { relation: `ahead_of_main:${ahead}`, onMain: false };
  }
  return { relation: `diverged:${ahead}:${behind}`, onMain: false };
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
  const branchName = (options.branchName || '').trim();
  const mainRef = (options.mainRef || 'origin/main').trim();
  const forceDemoVerify = Boolean(options.forceDemoVerify);

  const targetSha = tryGit(['rev-parse', '--verify', 'HEAD^{commit}'], cwd);
  if (!targetSha) {
    throw new Error('Unable to resolve current HEAD commit.');
  }

  const sourceLabel = branchName ? `branch:${branchName}` : 'HEAD';
  const commitSubject = sanitizeSingleLine(tryGit(['show', '-s', '--format=%s', targetSha], cwd));
  const { relation: mainRelation, onMain } = resolveMainRelation(targetSha, mainRef, cwd);
  const { changed: demoResourcesChanged, baselineTag: demoResourcesBaselineTag } =
    detectDemoResourcesChanged(targetSha, forceDemoVerify, cwd);

  return {
    targetSha,
    targetShortSha: targetSha.slice(0, 7),
    sourceLabel,
    commitSubject,
    mainRelation,
    onMain,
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
    branchName: process.env.GITHUB_REF_NAME || '',
    mainRef: process.env.MAKER_MAIN_REF || 'origin/main',
    forceDemoVerify: process.env.MAKER_FORCE_DEMO_VERIFY === 'true',
  });

  writeOutput('target_sha', result.targetSha);
  writeOutput('target_short_sha', result.targetShortSha);
  writeOutput('source_label', result.sourceLabel);
  writeOutput('commit_subject', result.commitSubject);
  writeOutput('main_relation', result.mainRelation);
  writeOutput('on_main', String(result.onMain));
  writeOutput('demo_resources_changed', String(result.demoResourcesChanged));
  writeOutput('demo_resources_baseline_tag', result.demoResourcesBaselineTag);

  console.log(`Source: ${result.sourceLabel}`);
  console.log(`Target commit: ${result.targetSha} (${result.commitSubject || 'no subject'})`);
  console.log(`Relation to main: ${result.mainRelation} (on_main=${result.onMain})`);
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
