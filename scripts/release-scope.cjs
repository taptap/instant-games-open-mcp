'use strict';

const { execFileSync } = require('node:child_process');
const path = require('node:path');

const EMPTY_TREE_SHA = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
const MAKER_MARKER_PATTERN = /\(maker\)/i;

const MAKER_PATH_PREFIXES = [
  'packages/maker-canvas/',
  'packages/maker-ui-editor/',
  'packages/maker/',
  'packages/dsh-maker/',
  'plugins/sources/',
  'plugins/taptap-maker/',
  'plugins/workbuddy/taptap-maker/',
  'scripts/tests/',
  'src/assets/',
  'src/auth/',
  'src/canvas/',
  'src/cli/',
  'src/clientModel/',
  'src/console/',
  'src/git/',
  'src/image/',
  'src/maker/',
  'src/preview/',
  'src/projectCheck/',
  'src/server/',
  'src/system/',
  'src/uiEditor/',
  'skills/lua-ui-to-json/',
  'skills/maker-project-check/',
  'skills/maker-scene-furniture-workflow/',
  'skills/maker-sprite-stack-workflow/',
  'skills/maker-hd2d-scene-workflow/',
  'skills/maker-ui-bbox-workflow/',
  'skills/maker-ui-workflow/',
  'skills/seedream-ui-workflow/',
  'skills/taptap-maker-dev-kit-guide/',
  'skills/taptap-maker-local/',
  'skills/taptap-maker-plugin-lifecycle/',
  'skills/ui-split/',
  'skills/update-taptap-mcp/',
];

// Top-level src files belong to the main package unless they are Maker-only.
const NON_MAKER_SRC_FILES = new Set(['src/server.ts', 'src/version.ts']);

// Shared and legacy code is released by the main package, never by Maker alone.
const NON_MAKER_PATH_PREFIXES = ['legacy/', 'src/shared/', 'src/mcp-proxy/'];

const MAKER_EXACT_PATHS = new Set([
  '.agents/plugins/marketplace.json',
  '.codebuddy-plugin/marketplace.json',
  '.github/workflows/prepare-maker-plugin-release.yml',
  '.github/workflows/publish-maker-plugin.yml',
  '.github/workflows/publish-dsh-maker-plugin.yml',
  '.github/workflows/publish-maker.yml',
  '.github/workflows/publish-maker-shared.yml',
  'bin/taptap-maker',
  'config/maker-plugin-version.json',
  'config/maker-version-policy.json',
  'docs/MAKER.md',
  'docs/MAKER_RELEASE_GUIDE.md',
  'docs/images/maker-release-flow.png',
  'docs/MAKER_CLI_MCP_SKILL_REWORK_OVERVIEW.md',
  'docs/DSH_PLUGIN.md',
  'scripts/bundle-maker.js',
  'scripts/package-maker-client-plugins.js',
  'scripts/package-maker-dsh-plugin.js',
  'scripts/prepare-maker-package.js',
  'scripts/prepare-maker-codex-plugin.js',
  'scripts/prepare-maker-workbuddy-plugin.js',
  'scripts/resolve-dsh-maker-version.js',
  'scripts/resolve-maker-plugin-version.js',
  'scripts/resolve-maker-source-ref.js',
  'scripts/resolve-maker-version.js',
  'scripts/update-maker-plugin-version.js',
  'scripts/update-maker-version-policy.cjs',
]);

// These paths can accompany Maker changes without changing the main package runtime or build.
const MAKER_COMPANION_PATHS = new Set([
  '.github/workflows/pr.yml',
  'AGENTS.md',
  'README.md',
  'docs/README.md',
  'scripts/release-scope.cjs',
  'src/__tests__/releaseScope.test.ts',
  'src/__tests__/releaseScopeCli.test.ts',
]);
const MAKER_DOC_PATH = /^docs\/MAKER_[A-Z0-9_]+\.md$/;

const RELEASE_INFRA_EXACT_PATHS = new Set([
  '.github/workflows/codeql.yml',
  '.github/workflows/pr.yml',
  '.github/workflows/release.yml',
  '.github/workflows/publish-maker.yml',
  '.github/workflows/prepare-maker-plugin-release.yml',
  '.github/workflows/publish-maker-plugin.yml',
  '.github/workflows/publish-dsh-maker-plugin.yml',
  '.releaserc.cjs',
  'CONTRIBUTING.md',
  'README.md',
  'config/maker-version-policy.json',
  'docs/CI_CD.md',
  'docs/MAKER.md',
  'package-lock.json',
  'package.json',
  'scripts/check-release-scope.cjs',
  'scripts/generate-main-release-notes.cjs',
  'scripts/release-scope.cjs',
  'scripts/resolve-main-release-version.js',
  'scripts/resolve-maker-source-ref.js',
  'scripts/resolve-maker-version.js',
  'scripts/update-maker-version-policy.cjs',
  'scripts/semantic-release-main-analyzer.cjs',
  'src/__tests__/mainPackageManifest.test.ts',
  'src/__tests__/mainReleaseVersionPolicy.test.ts',
  'src/__tests__/mainReleaseNotes.test.ts',
  'src/__tests__/makerVersionPolicy.test.ts',
  'src/__tests__/makerPluginReleaseWorkflow.test.ts',
  'src/__tests__/releaseScope.test.ts',
  'src/__tests__/releaseScopeCli.test.ts',
  'src/__tests__/semanticReleaseMainAnalyzer.test.ts',
]);

function normalizeGitPath(filePath) {
  return String(filePath || '')
    .replaceAll(path.sep, '/')
    .replace(/^\.\/+/, '');
}

function hasMakerMarker(text) {
  return MAKER_MARKER_PATTERN.test(String(text || ''));
}

function isMakerOwnedPath(filePath) {
  const normalized = normalizeGitPath(filePath);
  if (!normalized) {
    return false;
  }
  if (MAKER_EXACT_PATHS.has(normalized) || MAKER_DOC_PATH.test(normalized)) {
    return true;
  }
  if (NON_MAKER_SRC_FILES.has(normalized)) {
    return false;
  }
  if (NON_MAKER_PATH_PREFIXES.some((prefix) => normalized.startsWith(prefix))) {
    return false;
  }
  if (normalized.startsWith('src/__tests__/maker') && normalized.endsWith('.ts')) {
    return true;
  }
  if (normalized.startsWith('src/') && /^src\/[^/]+\.(ts|json)$/.test(normalized)) {
    return true;
  }
  return MAKER_PATH_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

function isReleaseInfrastructurePath(filePath) {
  return RELEASE_INFRA_EXACT_PATHS.has(normalizeGitPath(filePath));
}

function classifyFiles(files) {
  const normalizedFiles = files.map(normalizeGitPath).filter(Boolean);
  const makerFiles = normalizedFiles.filter(isMakerOwnedPath);
  const nonMakerFiles = normalizedFiles.filter(
    (file) => !isMakerOwnedPath(file) && !MAKER_COMPANION_PATHS.has(file)
  );
  const releaseInfrastructureFiles = normalizedFiles.filter(isReleaseInfrastructurePath);

  return {
    files: normalizedFiles,
    makerFiles,
    nonMakerFiles,
    releaseInfrastructureFiles,
    hasChanges: normalizedFiles.length > 0,
    onlyMakerChanged: makerFiles.length > 0 && nonMakerFiles.length === 0,
    hasMakerChanges: makerFiles.length > 0,
    hasNonMakerChanges: nonMakerFiles.length > 0,
    onlyReleaseInfrastructureChanged:
      normalizedFiles.length > 0 && releaseInfrastructureFiles.length === normalizedFiles.length,
  };
}

function readChangedFiles(baseRef, headRef = 'HEAD', rangeMode = 'two-dot') {
  const separator = rangeMode === 'three-dot' ? '...' : '..';
  const output = execFileSync('git', ['diff', '--name-only', `${baseRef}${separator}${headRef}`], {
    encoding: 'utf8',
  });
  return output.split('\n').filter(Boolean);
}

function readTreeFiles(headRef = 'HEAD') {
  const output = execFileSync('git', ['diff', '--name-only', EMPTY_TREE_SHA, headRef], {
    encoding: 'utf8',
  });
  return output.split('\n').filter(Boolean);
}

function readCommitFiles(commitSha) {
  const output = execFileSync(
    'git',
    ['diff-tree', '--no-commit-id', '--name-only', '-r', '--root', commitSha],
    { encoding: 'utf8' }
  );
  return output.split('\n').filter(Boolean);
}

function shouldSkipLegacyRelease({ files, markerText }) {
  const fileClassification = classifyFiles(files);
  return {
    ...fileClassification,
    hasMakerMarker: hasMakerMarker(markerText),
    skipLegacyRelease: fileClassification.onlyMakerChanged,
  };
}

module.exports = {
  EMPTY_TREE_SHA,
  MAKER_MARKER_PATTERN,
  classifyFiles,
  hasMakerMarker,
  isMakerOwnedPath,
  isReleaseInfrastructurePath,
  normalizeGitPath,
  readChangedFiles,
  readCommitFiles,
  readTreeFiles,
  shouldSkipLegacyRelease,
};
