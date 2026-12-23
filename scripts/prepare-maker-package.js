#!/usr/bin/env node

/**
 * Prepare the standalone @taptap/maker npm package.
 *
 * The package is intentionally assembled into packages/maker so the legacy
 * @taptap/instant-games-open-mcp release flow remains untouched.
 */

import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundleMakerUiSkill } from './bundle-maker-ui-skill.js';
import { checkDemoResources } from './maker-demo-resource-check.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const projectRoot = join(__dirname, '..');
const packageRoot = join(projectRoot, 'packages', 'maker');
checkDemoResources(projectRoot, { requireCdn: true });

const REQUIRED_SKILLS = [
  'maker-ui-workflow',
  'maker-ui-bbox-workflow',
  'maker-scene-furniture-workflow',
  'maker-sprite-stack-workflow',
  'maker-hd2d-scene-workflow',
  'lua-ui-to-json',
  'maker-project-check',
  'taptap-maker-local',
  'taptap-maker-dev-kit-guide',
  'update-taptap-mcp',
];
const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const LEGACY_PACKAGE = '@taptap/instant-games-open-mcp';
const MAKER_PACKAGE = '@taptap/maker';
const TROUBLESHOOTING_GUIDE_README_LINE =
  'Full connection and tool-call troubleshooting guide: `docs/MAKER_MCP_CONNECTION_TROUBLESHOOTING.md`.';

function parseArgs(argv) {
  const parsed = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--version') {
      const version = argv[index + 1];
      if (!version || version.startsWith('--')) {
        throw new Error('Missing value for --version.');
      }
      parsed.version = version;
      index += 1;
      continue;
    }
    throw new Error(`Unknown argument: ${arg}`);
  }
  if (!parsed.version) {
    throw new Error('Usage: node scripts/prepare-maker-package.js --version <version>');
  }
  if (!VERSION_PATTERN.test(parsed.version)) {
    throw new Error(
      `Invalid version: ${parsed.version}. Expected semver like 0.0.1 or 0.0.1-beta.1.`
    );
  }
  return parsed;
}

function copyRequiredFile(source, target, description) {
  if (!existsSync(source)) {
    throw new Error(`Missing ${description}: ${source}`);
  }
  mkdirSync(dirname(target), { recursive: true });
  cpSync(source, target);
}

function copyRequiredDirectory(source, target, description) {
  if (!existsSync(source)) {
    throw new Error(`Missing ${description}: ${source}`);
  }
  mkdirSync(dirname(target), { recursive: true });
  cpSync(source, target, { recursive: true });
}

function rewriteExactMakerVersion(filePath, version) {
  const content = readFileSync(filePath, 'utf8').replaceAll(
    '@taptap/maker@<exact-version>',
    `@taptap/maker@${version}`
  );
  writeFileSync(filePath, content, 'utf8');
}

function rewriteMakerSkillPackageReferences(skillRoot, version) {
  const skillPath = join(skillRoot, 'update-taptap-mcp', 'SKILL.md');
  if (!existsSync(skillPath)) {
    throw new Error(`Missing update-taptap-mcp skill after copy: ${skillPath}`);
  }

  const content = readFileSync(skillPath, 'utf8').replaceAll(LEGACY_PACKAGE, MAKER_PACKAGE);
  writeFileSync(skillPath, content, 'utf8');
  rewriteExactMakerVersion(
    join(skillRoot, 'taptap-maker-local', 'references', 'diagnostics.md'),
    version
  );
}

function createPackageJson(version) {
  return {
    name: '@taptap/maker',
    version,
    type: 'module',
    description: 'TapTap Maker local development CLI and MCP server',
    main: 'dist/maker.js',
    bin: {
      'taptap-maker': 'bin/taptap-maker',
    },
    exports: {
      '.': './dist/maker.js',
      './package.json': './package.json',
    },
    files: [
      'bin/taptap-maker',
      'dist/maker.js',
      'skills/maker-ui-workflow/',
      'skills/maker-ui-bbox-workflow/',
      'skills/maker-scene-furniture-workflow/',
      'skills/maker-sprite-stack-workflow/',
      'skills/maker-hd2d-scene-workflow/',
      'skills/lua-ui-to-json/',
      'skills/maker-project-check/',
      'skills/taptap-maker-local/',
      'skills/taptap-maker-dev-kit-guide/',
      'skills/update-taptap-mcp/',
      'docs/',
      'docs/MAKER_MCP_CONNECTION_TROUBLESHOOTING.md',
      'LICENSE',
      'THIRD_PARTY_NOTICES.md',
      'README.md',
    ],
    keywords: ['taptap', 'maker', 'mcp', 'cli', 'game-development'],
    author: 'TapTap Team',
    license: 'MIT',
    publishConfig: {
      access: 'public',
    },
    engines: {
      node: '>=18.14.1',
    },
    repository: {
      type: 'git',
      url: 'git+https://github.com/taptap/instant-games-open-mcp.git',
      directory: 'packages/maker',
    },
    homepage: 'https://github.com/taptap/maker-mcp#readme',
    bugs: {
      url: 'https://github.com/taptap/maker-mcp/issues',
    },
  };
}

function createReadme(version) {
  return `# @taptap/maker

> **Package & repository migrated:** TapTap Maker MCP has moved to [\`@taptap/maker-mcp\`](https://www.npmjs.com/package/@taptap/maker-mcp) and [\`taptap/maker-mcp\`](https://github.com/taptap/maker-mcp).
> Upgrade existing installations with \`npx -y "@taptap/maker-mcp" upgrade\` (keeps your login and project bindings), or start fresh with \`npx -y "@taptap/maker-mcp" init\`.

TapTap Maker local development CLI and MCP server.

The console includes a project UI editor with reference-image comparison. Official template media
download on demand from CDN, fall back to GitHub, and are verified and cached locally. First use
of an uncached template requires a network connection; media are not in this package.

## Usage

\`\`\`bash
npx -y @taptap/maker init
\`\`\`

Common commands:

\`\`\`bash
taptap-maker init
taptap-maker doctor
taptap-maker apps --json
taptap-maker pat set
taptap-maker install
taptap-maker mcp verify
taptap-maker mcp install --launcher npx
taptap-maker mcp verify --mode npx
npx -y --package @taptap/maker@${version} taptap-maker mcp report --ide <client> --target-dir <project> --context-stdin --consent --json
taptap-maker agents update
taptap-maker upgrade
taptap-maker dev-kit update
\`\`\`

\`taptap-maker install\` is a shortcut alias for \`taptap-maker mcp install\`.
\`mcp install\` defaults to a stable versioned self runtime under the Maker home directory, using
the current absolute Node executable without an npx cache or network dependency. The explicit
\`--launcher npx\` compatibility mode pins this package version and persists a dedicated writable
npm cache for both verification and the AI client.
\`taptap-maker upgrade\` refreshes the current machine MCP config and the current bound project's
managed \`AGENTS.md\` policy block. The user-level MCP entry never stores a project \`cwd\`;
reinstall and upgrade also remove legacy project \`cwd\` values. On upgrade, \`--target-dir\` only
selects the project whose managed \`AGENTS.md\` policy is updated. Clients with one unambiguous MCP
Roots workspace resolve it automatically; clients without usable Roots pass \`target_dir\` on each
concrete Maker tool call. Initial install or a package/static-schema change can require one client
reconnect to load the new MCP tools. Binding or switching Maker projects does not rewrite MCP config
and does not require a new conversation.

DeepSeek Harness (DSH) uses the \`@deepseek-ai/dsh-mcp-client\` plugin instead of \`mcp.json\`.
\`taptap-maker install\` auto-detects DSH and merges the user-level \`$DSH_HOME/cordis.patch.yml\`, uses the
stable self runtime, enables visible startup failures, and extends tool calls to one hour. DSH hot
reloads that patch without an IDE restart. Because DSH does not currently advertise MCP Roots, its
Agent must pass the active Maker game directory as \`target_dir\` on project-related tool calls.
New plugin rows use Cordis \`insert\` patches; existing profile-scoped Maker rows are updated in place
to avoid a duplicate server namespace.

This package contains only the Maker CLI/MCP bundle and Maker workflow skills.
It does not include the legacy TapTap Open API MCP server, proxy, native signer,
or OpenClaw plugin package contents.

For likely Maker MCP/proxy infrastructure failures, the bundled workflow asks for user consent once
before running \`npx -y --package @taptap/maker@${version} taptap-maker mcp report\`. The command submits a sanitized GitHub Issue only with
\`--consent\`; unavailable GitHub CLI, auth, or network returns \`manual_required\` with a copyable
report and never blocks the original Maker task.

${TROUBLESHOOTING_GUIDE_README_LINE}

Version: ${version}
`;
}

function main() {
  const { version } = parseArgs(process.argv.slice(2));
  const makerBundle = join(projectRoot, 'dist', 'maker.js');
  if (!existsSync(makerBundle)) {
    throw new Error(
      `Missing Maker bundle: ${makerBundle}\nRun this first: npm run build -- --skip-server --skip-proxy --skip-native`
    );
  }

  rmSync(packageRoot, { recursive: true, force: true });
  mkdirSync(packageRoot, { recursive: true });

  copyRequiredFile(
    join(projectRoot, 'bin', 'taptap-maker'),
    join(packageRoot, 'bin', 'taptap-maker'),
    'Maker bin'
  );
  chmodSync(join(packageRoot, 'bin', 'taptap-maker'), 0o755);
  copyRequiredFile(makerBundle, join(packageRoot, 'dist', 'maker.js'), 'Maker bundle');
  rewriteExactMakerVersion(join(packageRoot, 'dist', 'maker.js'), version);

  for (const skill of REQUIRED_SKILLS) {
    copyRequiredDirectory(
      join(projectRoot, 'skills', skill),
      join(packageRoot, 'skills', skill),
      `${skill} skill`
    );
  }
  bundleMakerUiSkill(projectRoot, join(packageRoot, 'skills/maker-ui-workflow'));
  rewriteMakerSkillPackageReferences(join(packageRoot, 'skills'), version);

  copyRequiredFile(
    join(projectRoot, 'docs', 'MAKER_MCP_CONNECTION_TROUBLESHOOTING.md'),
    join(packageRoot, 'docs', 'MAKER_MCP_CONNECTION_TROUBLESHOOTING.md'),
    'Maker MCP connection troubleshooting guide'
  );
  rewriteExactMakerVersion(
    join(packageRoot, 'docs', 'MAKER_MCP_CONNECTION_TROUBLESHOOTING.md'),
    version
  );
  copyRequiredFile(
    join(projectRoot, 'docs', 'MAKER_LOCAL_PREVIEW.md'),
    join(packageRoot, 'docs', 'MAKER_LOCAL_PREVIEW.md'),
    'Maker local preview guide'
  );
  copyRequiredFile(
    join(projectRoot, 'docs', 'MAKER_CONSOLE.md'),
    join(packageRoot, 'docs', 'MAKER_CONSOLE.md'),
    'Maker local console guide'
  );
  copyRequiredFile(join(projectRoot, 'LICENSE'), join(packageRoot, 'LICENSE'), 'MIT LICENSE');

  const readNoticeSections = (relativePath) => {
    const filePath = join(projectRoot, relativePath);
    if (!existsSync(filePath)) {
      throw new Error(`Missing third-party notices file: ${filePath}`);
    }
    const content = readFileSync(filePath, 'utf8');
    const sectionStart = content.indexOf('\n## ');
    return (sectionStart === -1 ? content : content.slice(sectionStart + 1)).trim();
  };
  const thirdPartyNotices = [
    '# Third-Party Notices',
    '',
    'This package bundles the following third-party software in its built `dist/maker.js` artifact.',
    '',
    readNoticeSections('packages/maker-canvas/THIRD_PARTY_NOTICES.md'),
    '',
    readNoticeSections('packages/maker-ui-editor/THIRD_PARTY_NOTICES.md'),
    '',
  ].join('\n');
  writeFileSync(join(packageRoot, 'THIRD_PARTY_NOTICES.md'), thirdPartyNotices, 'utf8');

  writeFileSync(
    join(packageRoot, 'package.json'),
    `${JSON.stringify(createPackageJson(version), null, 2)}\n`,
    'utf8'
  );
  writeFileSync(join(packageRoot, 'README.md'), createReadme(version), 'utf8');

  const packageJson = JSON.parse(readFileSync(join(packageRoot, 'package.json'), 'utf8'));
  console.log(`Prepared ${packageJson.name}@${packageJson.version} at ${packageRoot}`);
  console.log(
    'Included: bin/taptap-maker, dist/maker.js, Maker skills, troubleshooting guide, LICENSE, THIRD_PARTY_NOTICES.md, README.md'
  );
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
