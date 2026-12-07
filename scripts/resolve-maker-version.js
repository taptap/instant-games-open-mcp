#!/usr/bin/env node

/**
 * Resolve the @taptap/maker version for the manual publish workflow.
 *
 * Manual mode is only needed when specifying a target version. Auto mode keeps
 * latest on stable patch versions and prerelease tags on tag-scoped
 * prerelease versions, such as 0.0.17-beta.1.
 */

import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

const PACKAGE_NAME = '@taptap/maker';
const FIRST_BETA_VERSION = '0.0.1-beta.1';
const NPM_VIEW_TIMEOUT_MS = 30 * 1000;
const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
// Keep this set in sync with the prerelease tag choices in publish-maker.yml.
const PRERELEASE_TAGS = new Set(['alpha', 'beta', 'next']);
const VALID_BUMPS = new Set(['patch', 'minor', 'major']);

function readEnv(name, fallback = '') {
  return process.env[name] || fallback;
}

function assertValidVersion(version) {
  if (!VERSION_PATTERN.test(version)) {
    throw new Error(`Invalid version: ${version}. Expected semver like 0.0.1 or 0.0.1-beta.1.`);
  }
}

function parseVersionCore(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
  if (!match) {
    throw new Error(`Invalid version core: ${version}`);
  }
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
  };
}

function formatVersionCore(core) {
  return `${core.major}.${core.minor}.${core.patch}`;
}

function compareVersionCore(left, right) {
  if (left.major !== right.major) {
    return left.major - right.major;
  }
  if (left.minor !== right.minor) {
    return left.minor - right.minor;
  }
  return left.patch - right.patch;
}

function isStableThreeSegmentVersion(version) {
  return /^\d+\.\d+\.\d+$/.test(version);
}

function isPrereleaseVersion(version) {
  return version.includes('-');
}

function assertVersionMatchesTag(tag, version) {
  const isPrerelease = isPrereleaseVersion(version);
  if (PRERELEASE_TAGS.has(tag) && !isPrerelease) {
    throw new Error(`Manual ${tag} publish requires a prerelease version like 0.0.1-${tag}.1.`);
  }
  if (PRERELEASE_TAGS.has(tag) && readPrereleaseTag(version) !== tag) {
    throw new Error(
      `Manual ${tag} publish requires ${tag} prerelease version like 0.0.1-${tag}.1.`
    );
  }
  if (!PRERELEASE_TAGS.has(tag) && isPrerelease) {
    throw new Error(`Manual ${tag} publish requires a stable version like 0.0.1.`);
  }
}

function readPrereleaseTag(version) {
  const match = /^\d+\.\d+\.\d+-([0-9A-Za-z-]+)/.exec(version);
  return match ? match[1] : '';
}

function changesMajorOrMinor(previousVersion, nextVersion) {
  const previous = parseVersionCore(previousVersion);
  const next = parseVersionCore(nextVersion);
  return previous.major !== next.major || previous.minor !== next.minor;
}

function npmView(args) {
  return execFileSync('npm', ['view', PACKAGE_NAME, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: NPM_VIEW_TIMEOUT_MS,
  }).trim();
}

function npmVersionExists(version) {
  try {
    execFileSync('npm', ['view', `${PACKAGE_NAME}@${version}`, 'version'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: NPM_VIEW_TIMEOUT_MS,
    });
    return true;
  } catch {
    return false;
  }
}

function readPublishedVersions() {
  try {
    const versions = JSON.parse(npmView(['versions', '--json']));
    if (Array.isArray(versions)) {
      return versions;
    }
    if (typeof versions === 'string' && versions) {
      return [versions];
    }
    return [];
  } catch {
    return [];
  }
}

function readCurrentDistTagVersion(tag) {
  try {
    return npmView([`dist-tags.${tag}`]);
  } catch {
    return '';
  }
}

function resolveManualVersion(currentVersion) {
  const version = readEnv('MAKER_MANUAL_VERSION').trim();

  if (!version) {
    throw new Error('Manual mode requires MAKER_MANUAL_VERSION.');
  }

  assertValidVersion(version);

  if (currentVersion) {
    assertValidVersion(currentVersion);
  }

  return version;
}

function incrementFinalNumber(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!match) {
    throw new Error(
      `auto-last-number requires a stable three-segment version like 0.0.1; got ${version}`
    );
  }
  const [, major, minor, patch] = match;
  return `${major}.${minor}.${Number(patch) + 1}`;
}

function assertStableThreeSegmentVersion(version) {
  if (!isStableThreeSegmentVersion(version)) {
    throw new Error(
      `auto-last-number requires a stable three-segment version like 0.0.1; got ${version}`
    );
  }
}

function maxStableCore(publishedVersions) {
  const stableVersions = publishedVersions
    .filter(isStableThreeSegmentVersion)
    .map((version) => parseVersionCore(version));

  return stableVersions.reduce((maxCore, core) => {
    if (!maxCore) {
      return core;
    }
    return compareVersionCore(core, maxCore) > 0 ? core : maxCore;
  }, null);
}

function maxPublishedCore(publishedVersions) {
  const cores = publishedVersions
    .filter((version) => VERSION_PATTERN.test(version))
    .map((version) => parseVersionCore(version));

  return cores.reduce((maxCore, core) => {
    if (!maxCore) {
      return core;
    }
    return compareVersionCore(core, maxCore) > 0 ? core : maxCore;
  }, null);
}

function maxStableCoreForCurrentLine(currentVersion, publishedVersions) {
  const current = parseVersionCore(currentVersion);
  const stableVersions = publishedVersions
    .filter(isStableThreeSegmentVersion)
    .map((version) => ({ version, core: parseVersionCore(version) }))
    .filter(({ core }) => core.major === current.major && core.minor === current.minor);

  return stableVersions.reduce((maxCore, { core }) => {
    if (!maxCore) {
      return core;
    }
    return compareVersionCore(core, maxCore) > 0 ? core : maxCore;
  }, null);
}

function maxStablePatchForCurrentLine(currentVersion, publishedVersions) {
  const maxCore = maxStableCoreForCurrentLine(currentVersion, publishedVersions);
  if (!maxCore) {
    return currentVersion;
  }
  return formatVersionCore(maxCore);
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function readPrereleaseNumber(version, tag, baseVersion) {
  const pattern = new RegExp(`^${escapeRegExp(baseVersion)}-${escapeRegExp(tag)}\\.(\\d+)$`);
  const match = pattern.exec(version);
  return match ? Number(match[1]) : null;
}

function maxPrereleaseNumberForBase(baseVersion, tag, publishedVersions) {
  return publishedVersions.reduce((maxNumber, version) => {
    const prereleaseNumber = readPrereleaseNumber(version, tag, baseVersion);
    if (prereleaseNumber === null) {
      return maxNumber;
    }
    return Math.max(maxNumber, prereleaseNumber);
  }, 0);
}

function bumpVersionCore(core, bump) {
  if (bump === 'major') {
    return { major: core.major + 1, minor: 0, patch: 0 };
  }
  if (bump === 'minor') {
    return { major: core.major, minor: core.minor + 1, patch: 0 };
  }
  return { major: core.major, minor: core.minor, patch: core.patch + 1 };
}

function resolveStableAutoVersion(
  tag,
  hasPublishedVersions,
  publishedVersions,
  currentVersion,
  bump = 'patch',
  sourceTagVersion = ''
) {
  if (!hasPublishedVersions) {
    throw new Error(
      `${PACKAGE_NAME} has no published versions. First publish must use tag=beta (${FIRST_BETA_VERSION}).`
    );
  }

  const highestStableCore = maxStableCore(publishedVersions);

  if (bump === 'patch' && sourceTagVersion) {
    assertValidVersion(sourceTagVersion);
    const sourceCore = parseVersionCore(sourceTagVersion);
    const sourceStable = formatVersionCore(sourceCore);
    if (
      (!highestStableCore || compareVersionCore(sourceCore, highestStableCore) > 0) &&
      !publishedVersions.includes(sourceStable)
    ) {
      assertValidVersion(sourceStable);
      return sourceStable;
    }
  }

  if (!currentVersion) {
    if (highestStableCore) {
      const next = formatVersionCore(bumpVersionCore(highestStableCore, bump));
      assertValidVersion(next);
      return next;
    }
    const highestAnyCore = maxPublishedCore(publishedVersions);
    if (!highestAnyCore) {
      throw new Error(`Cannot determine initial stable version for ${PACKAGE_NAME}@${tag}.`);
    }
    const nextCore = bump === 'patch' ? highestAnyCore : bumpVersionCore(highestAnyCore, bump);
    const next = formatVersionCore(nextCore);
    assertValidVersion(next);
    return next;
  }

  assertValidVersion(currentVersion);
  assertStableThreeSegmentVersion(currentVersion);

  if (bump === 'minor' || bump === 'major') {
    const currentCore = parseVersionCore(currentVersion);
    const baseCore =
      highestStableCore && compareVersionCore(highestStableCore, currentCore) > 0
        ? highestStableCore
        : currentCore;
    const next = formatVersionCore(bumpVersionCore(baseCore, bump));
    assertValidVersion(next);
    return next;
  }

  const autoBase = maxStablePatchForCurrentLine(currentVersion, publishedVersions);
  const next = incrementFinalNumber(autoBase);
  assertValidVersion(next);
  return next;
}

function resolvePrereleaseAutoVersion(
  tag,
  hasPublishedVersions,
  publishedVersions,
  currentVersion,
  bump = 'patch'
) {
  if (!hasPublishedVersions) {
    if (tag === 'beta' && bump === 'patch') {
      return FIRST_BETA_VERSION;
    }
    throw new Error(
      `${PACKAGE_NAME} has no published versions. First publish must use tag=beta and version=${FIRST_BETA_VERSION}.`
    );
  }

  const highestStableCore = maxStableCore(publishedVersions);

  if (!currentVersion) {
    let nextBaseCore;
    if (highestStableCore) {
      nextBaseCore = bumpVersionCore(highestStableCore, bump);
    } else {
      const highestAnyCore = maxPublishedCore(publishedVersions);
      if (!highestAnyCore) {
        throw new Error(`Cannot determine initial prerelease version for ${PACKAGE_NAME}@${tag}.`);
      }
      nextBaseCore = bump === 'patch' ? highestAnyCore : bumpVersionCore(highestAnyCore, bump);
    }
    const baseVersion = formatVersionCore(nextBaseCore);
    const prereleaseNumber = maxPrereleaseNumberForBase(baseVersion, tag, publishedVersions) + 1;
    const next = `${baseVersion}-${tag}.${prereleaseNumber}`;
    assertValidVersion(next);
    return next;
  }

  assertValidVersion(currentVersion);

  const currentCore = parseVersionCore(currentVersion);
  let nextBaseCore;
  if (bump === 'minor' || bump === 'major') {
    const baseCore =
      highestStableCore && compareVersionCore(highestStableCore, currentCore) > 0
        ? highestStableCore
        : currentCore;
    nextBaseCore = bumpVersionCore(baseCore, bump);
  } else {
    nextBaseCore =
      highestStableCore && compareVersionCore(highestStableCore, currentCore) >= 0
        ? parseVersionCore(incrementFinalNumber(formatVersionCore(highestStableCore)))
        : currentCore;
  }
  const baseVersion = formatVersionCore(nextBaseCore);
  const prereleaseNumber = maxPrereleaseNumberForBase(baseVersion, tag, publishedVersions) + 1;
  const next = `${baseVersion}-${tag}.${prereleaseNumber}`;
  assertValidVersion(next);
  return next;
}

function resolveAutoVersion(
  tag,
  hasPublishedVersions,
  publishedVersions,
  currentVersion,
  bump = 'patch',
  sourceTagVersion = ''
) {
  if (PRERELEASE_TAGS.has(tag)) {
    return resolvePrereleaseAutoVersion(
      tag,
      hasPublishedVersions,
      publishedVersions,
      currentVersion,
      bump
    );
  }
  return resolveStableAutoVersion(
    tag,
    hasPublishedVersions,
    publishedVersions,
    currentVersion,
    bump,
    sourceTagVersion
  );
}

function writeOutput(name, value) {
  const outputPath = process.env.GITHUB_OUTPUT;
  if (outputPath) {
    appendFileSync(outputPath, `${name}=${value}\n`, 'utf8');
  }
}

function main() {
  const mode = readEnv('MAKER_VERSION_MODE', 'auto-last-number');
  const tag = readEnv('MAKER_NPM_TAG', 'beta');
  const bump = readEnv('MAKER_VERSION_BUMP', 'patch');
  const sourceTagVersion = readEnv('MAKER_SOURCE_TAG_VERSION', '').trim();

  if (!['manual', 'auto-last-number'].includes(mode)) {
    throw new Error(`Unsupported version mode: ${mode}`);
  }
  if (!VALID_BUMPS.has(bump)) {
    throw new Error(`Unsupported version bump: ${bump}. Expected patch, minor, or major.`);
  }

  const publishedVersions = readPublishedVersions();
  const hasPublishedVersions = publishedVersions.length > 0;
  const currentVersion = hasPublishedVersions ? readCurrentDistTagVersion(tag) : '';
  const version =
    mode === 'manual'
      ? resolveManualVersion(currentVersion)
      : resolveAutoVersion(
          tag,
          hasPublishedVersions,
          publishedVersions,
          currentVersion,
          bump,
          sourceTagVersion
        );
  if (mode === 'manual') {
    assertVersionMatchesTag(tag, version);
  }
  const majorMinorChanged = Boolean(
    currentVersion && changesMajorOrMinor(currentVersion, version)
  );
  const versionCoreMismatch = Boolean(
    sourceTagVersion &&
      formatVersionCore(parseVersionCore(sourceTagVersion)) !==
        formatVersionCore(parseVersionCore(version))
  );

  if (!hasPublishedVersions && (tag !== 'beta' || version !== FIRST_BETA_VERSION)) {
    throw new Error(
      `First publish must use tag=beta and version=${FIRST_BETA_VERSION}; got tag=${tag}, version=${version}.`
    );
  }

  if (npmVersionExists(version)) {
    throw new Error(`${PACKAGE_NAME}@${version} already exists on npm.`);
  }

  writeOutput('version', version);
  writeOutput('current_version', currentVersion);
  writeOutput('major_minor_changed', String(majorMinorChanged));
  writeOutput('version_core_mismatch', String(versionCoreMismatch));
  console.log(`Resolved ${PACKAGE_NAME} version: ${version}`);
  if (currentVersion) {
    console.log(`Current online ${PACKAGE_NAME}@${tag} version: ${currentVersion}`);
  }
  console.log(`Major/minor changed: ${majorMinorChanged}`);
  if (versionCoreMismatch) {
    console.log(
      `Warning: source tag version (${sourceTagVersion}) core differs from target version (${version}).`
    );
  }
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
