#!/usr/bin/env node

/**
 * Build and assemble the standalone TapTap Maker WorkBuddy plugin.
 */

import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundleMakerUiSkill } from './bundle-maker-ui-skill.js';
import { format } from 'prettier';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const projectRoot = join(__dirname, '..');
const defaultPluginRoot = join(projectRoot, 'plugins', 'workbuddy', 'taptap-maker');
const workBuddySourceRoot = join(projectRoot, 'plugins', 'sources', 'workbuddy');
const localMarketplacePath = join(projectRoot, '.codebuddy-plugin', 'marketplace.json');
const PLUGIN_SOURCE_URL =
  'https://github.com/taptap/instant-games-open-mcp/tree/main/plugins/workbuddy/taptap-maker';
const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const SHARED_SKILLS = [
  'maker-ui-workflow',
  'maker-ui-bbox-workflow',
  'maker-scene-furniture-workflow',
  'maker-sprite-stack-workflow',
  'maker-hd2d-scene-workflow',
  'lua-ui-to-json',
  'maker-project-check',
  'taptap-maker-local',
  'taptap-maker-dev-kit-guide',
];
const WORKBUDDY_SKILLS = ['taptap-maker-plugin-lifecycle', 'update-taptap-mcp'];
const WORKBUDDY_COMMANDS = ['create-project.md', 'sync-project.md'];
const WORKBUDDY_HOOK_FILES = ['hooks.json', 'session-start.cjs'];
const PLUGIN_DESCRIPTION = 'TapTap Maker 本地游戏开发插件，内置 MCP、CLI、开发技能和项目工作流。';
const PLUGIN_DESCRIPTION_EN =
  'Local TapTap Maker game development with bundled MCP, CLI, and workflows.';
const WORKBUDDY_DISPLAY_DESCRIPTIONS = {
  'commands/create-project.md': '在当前空工作区中创建新的 TapTap Maker 项目',
  'commands/sync-project.md': '将已有的 TapTap Maker 游戏同步到当前空工作区继续开发',
  'skills/taptap-maker-local/SKILL.md':
    '指导 TapTap Maker 本地开发流程，支持“打开制造工作台”（兼容“打开make mcp控制台”）、初始化、同步项目、状态检查、提交构建和故障诊断。',
  'skills/taptap-maker-dev-kit-guide/SKILL.md':
    '介绍 Maker 项目随附的 AI 开发套件，包括开发指南、示例、模板和引擎参考资料。',
  'skills/taptap-maker-plugin-lifecycle/SKILL.md':
    '管理 WorkBuddy 中 TapTap Maker 插件的首次使用、旧 MCP 迁移、项目初始化、更新和卸载流程。',
  'skills/update-taptap-mcp/SKILL.md':
    '当用户需要更新或升级 WorkBuddy 插件内置的 TapTap Maker 时使用。',
};

function parseArgs(argv) {
  let pluginVersion;
  let makerVersion;
  let outputDir;
  for (let index = 0; index < argv.length; index += 1) {
    const option = argv[index];
    const value = argv[index + 1];
    if (
      (option === '--version' ||
        option === '--plugin-version' ||
        option === '--maker-version' ||
        option === '--output-dir') &&
      value
    ) {
      if (option === '--version' || option === '--plugin-version') {
        pluginVersion = value;
      } else if (option === '--maker-version') {
        makerVersion = value;
      } else {
        outputDir = value;
      }
      index += 1;
      continue;
    }
    throw new Error(
      'Usage: node scripts/prepare-maker-workbuddy-plugin.js [--plugin-version <semver>] [--maker-version <semver>] [--output-dir <path>]'
    );
  }

  if (!pluginVersion) {
    const policy = JSON.parse(
      readFileSync(join(projectRoot, 'config', 'maker-plugin-version.json'), 'utf8')
    );
    pluginVersion = policy.version;
  }
  if (!makerVersion) {
    const policy = JSON.parse(
      readFileSync(join(projectRoot, 'config', 'maker-version-policy.json'), 'utf8')
    );
    makerVersion = policy.latest;
  }
  if (!VERSION_PATTERN.test(pluginVersion || '')) {
    throw new Error(`Invalid Maker plugin version: ${String(pluginVersion)}`);
  }
  if (!VERSION_PATTERN.test(makerVersion || '')) {
    throw new Error(`Invalid embedded Maker MCP version: ${String(makerVersion)}`);
  }
  return {
    pluginVersion,
    makerVersion,
    pluginRoot: outputDir ? resolve(outputDir) : defaultPluginRoot,
  };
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
  cpSync(source, target, {
    recursive: true,
    filter: (entry) => !['.DS_Store', '__MACOSX'].includes(basename(entry)),
  });
}

function copyVersionedRootSkill(source, target, pluginVersion, makerVersion) {
  copyRequiredFile(source, target, 'WorkBuddy plugin root skill');
  const versionedSkill = readFileSync(target, 'utf8')
    .replace(/插件版本：`[^`]+`/, `插件版本：\`${pluginVersion}\``)
    .replace(/内置 Maker MCP 版本：`[^`]+`/, `内置 Maker MCP 版本：\`${makerVersion}\``);
  if (
    !versionedSkill.includes(`插件版本：\`${pluginVersion}\``) ||
    !versionedSkill.includes(`内置 Maker MCP 版本：\`${makerVersion}\``)
  ) {
    throw new Error(`Unable to set versions in WorkBuddy root skill: ${target}`);
  }
  writeFileSync(target, versionedSkill, 'utf8');
}

function setFrontmatterDescription(filePath, description) {
  const content = readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n');
  if (!content.startsWith('---\n')) {
    throw new Error(`Missing YAML frontmatter in ${filePath}`);
  }
  const frontmatterEnd = content.indexOf('\n---\n', 4);
  if (frontmatterEnd < 0) {
    throw new Error(`Unterminated YAML frontmatter in ${filePath}`);
  }
  const frontmatter = content.slice(4, frontmatterEnd);
  if (!/^description:.*$/m.test(frontmatter)) {
    throw new Error(`Missing frontmatter description in ${filePath}`);
  }
  const localizedFrontmatter = frontmatter.replace(
    /^description:.*$/m,
    `description: ${description}`
  );
  writeFileSync(
    filePath,
    `---\n${localizedFrontmatter}\n---\n${content.slice(frontmatterEnd + 5)}`,
    'utf8'
  );
}

function buildMakerBundle(version, outfile) {
  const result = spawnSync(process.execPath, [join(projectRoot, 'scripts', 'bundle-maker.js')], {
    cwd: projectRoot,
    encoding: 'utf8',
    env: {
      ...process.env,
      MAKER_PACKAGE_VERSION: version,
      MAKER_BUNDLE_OUTFILE: outfile,
    },
  });
  if (result.status !== 0) {
    throw new Error(`Maker bundle build failed:\n${result.stdout}\n${result.stderr}`);
  }
  const bundle = readFileSync(outfile, 'utf8').replace(/[\t ]+$/gm, '');
  writeFileSync(outfile, bundle, 'utf8');
}

function createManifest(pluginVersion) {
  return {
    name: 'taptap-maker',
    version: pluginVersion,
    description: PLUGIN_DESCRIPTION,
    description_en: PLUGIN_DESCRIPTION_EN,
    author: { name: 'TapTap Team' },
    homepage: PLUGIN_SOURCE_URL,
    repository: PLUGIN_SOURCE_URL,
    license: 'MIT',
    keywords: ['taptap', 'maker', 'game-development', 'mcp'],
    category: 'game-development',
    commands: WORKBUDDY_COMMANDS.map((command) => `./commands/${command}`),
    skills: [...SHARED_SKILLS, ...WORKBUDDY_SKILLS].map((skill) => `./skills/${skill}`),
    mcpServers: './.mcp.json',
    hooks: './hooks/hooks.json',
  };
}

function createMcpConfig() {
  return {
    mcpServers: {
      'taptap-maker-plugin': {
        command: '${CODEBUDDY_PLUGIN_ROOT}/bin/run-node',
        args: ['${CODEBUDDY_PLUGIN_ROOT}/dist/maker.js'],
        env: {
          TAPTAP_MAKER_DISTRIBUTION: 'workbuddy_plugin',
          TAPTAP_MCP_CLIENT_IDE: 'workbuddy',
        },
      },
    },
  };
}

async function writeJson(filePath, value) {
  writeFileSync(
    filePath,
    await format(JSON.stringify(value), { parser: 'json', printWidth: 100 }),
    'utf8'
  );
}

function createReadme(pluginVersion, makerVersion) {
  return `# TapTap Maker WorkBuddy Plugin

插件版本：${pluginVersion}。内置 Maker MCP 版本：${makerVersion}。插件包含本地 MCP runtime、
CLI、工作流 Skills、快捷命令和连接排障文档。启动器优先使用 WorkBuddy 管理的 Node.js，必要时
回退系统 Node.js，不会通过 npm 或 npx 下载和启动 Maker。

WorkBuddy 会话启动时，插件会只读检查是否仍有独立 Maker MCP 启用。发现冲突后会要求 AI 先向
用户说明风险并取得明确确认，再把旧注册设置为 \`disabled: true\`；插件不会未经确认修改配置。

在空 workspace 中使用 \`/taptap-maker:create-project\` 创建新游戏，或使用
\`/taptap-maker:sync-project\` 同步已有 Maker 游戏。插件复用现有 Maker 鉴权和项目绑定。

初始化或更新 dev-kit 后，插件会把项目内 \`.installer/skills\` 中的 Skills 补充到
\`.workbuddy/skills/taptap-maker-*\`。同步只补齐缺失项，不覆盖已有同名 Skill。

正式发布 ZIP 直接以插件根目录作为压缩包根目录，不包含额外的 \`taptap-maker/\` 或
\`plugins/workbuddy/taptap-maker/\` 外层目录。WorkBuddy 产物目录深度最多为两层，并在根目录包含
\`.codebuddy-plugin/plugin.json\`、\`.mcp.json\`、\`README.md\` 和 \`SKILL.md\`。
`;
}

function createWorkBuddyIcon() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000" viewBox="0 0 1000 1000">
  <image href="assets/taptap-maker.png" width="1000" height="1000" />
</svg>
`;
}

function syncMarketplaceMetadata(version) {
  const marketplace = JSON.parse(readFileSync(localMarketplacePath, 'utf8'));
  const entry = marketplace.plugins?.find((plugin) => plugin.name === 'taptap-maker');
  if (!entry) {
    throw new Error(`Missing taptap-maker entry in ${localMarketplacePath}`);
  }
  entry.version = version;
  entry.description = PLUGIN_DESCRIPTION;
  entry.description_en = PLUGIN_DESCRIPTION_EN;
  entry.homepage = PLUGIN_SOURCE_URL;
  entry.repository = PLUGIN_SOURCE_URL;
  writeFileSync(localMarketplacePath, `${JSON.stringify(marketplace, null, 2)}\n`, 'utf8');
}

async function main() {
  const { pluginVersion, makerVersion, pluginRoot } = parseArgs(process.argv.slice(2));

  if (pluginRoot === defaultPluginRoot) {
    rmSync(pluginRoot, { recursive: true, force: true });
  } else if (existsSync(pluginRoot)) {
    throw new Error(`Custom plugin output directory already exists: ${pluginRoot}`);
  }
  mkdirSync(join(pluginRoot, '.codebuddy-plugin'), { recursive: true });
  buildMakerBundle(makerVersion, join(pluginRoot, 'dist', 'maker.js'));

  for (const launcher of ['run-node', 'run-node.cmd', 'taptap-maker', 'taptap-maker.cmd']) {
    copyRequiredFile(
      join(workBuddySourceRoot, 'bin', launcher),
      join(pluginRoot, 'bin', launcher),
      `WorkBuddy ${launcher} launcher`
    );
  }
  chmodSync(join(pluginRoot, 'bin', 'run-node'), 0o755);
  chmodSync(join(pluginRoot, 'bin', 'taptap-maker'), 0o755);

  for (const skill of SHARED_SKILLS) {
    copyRequiredDirectory(
      join(projectRoot, 'skills', skill),
      join(pluginRoot, 'skills', skill),
      `${skill} skill`
    );
  }
  bundleMakerUiSkill(projectRoot, join(pluginRoot, 'skills/maker-ui-workflow'));
  // WorkBuddy allows only two directory levels below the plugin root.
  const localSkill = join(pluginRoot, 'skills/taptap-maker-local');
  for (const name of readdirSync(join(localSkill, 'references'))) {
    renameSync(join(localSkill, 'references', name), join(localSkill, name));
  }
  rmSync(join(localSkill, 'references'), { recursive: true });
  const localEntry = join(localSkill, 'SKILL.md');
  writeFileSync(localEntry, readFileSync(localEntry, 'utf8').replaceAll('(references/', '('));
  const furnitureSkill = join(pluginRoot, 'skills/maker-scene-furniture-workflow');
  for (const directory of ['assets', 'references', 'scripts']) {
    for (const name of readdirSync(join(furnitureSkill, directory))) {
      renameSync(join(furnitureSkill, directory, name), join(furnitureSkill, name));
    }
    rmSync(join(furnitureSkill, directory), { recursive: true });
  }
  for (const name of ['SKILL.md', 'game-integration.md', 'scene_assets.py']) {
    const file = join(furnitureSkill, name);
    writeFileSync(
      file,
      readFileSync(file, 'utf8')
        .replaceAll(
          "Path(__file__).parent.parent/'references/game-integration.md'",
          "Path(__file__).parent/'game-integration.md'"
        )
        .replaceAll('assets/royal-room-recipe.json', 'royal-room-recipe.json')
        .replaceAll('assets/SceneFurniturePlayer.lua', 'SceneFurniturePlayer.lua')
        .replaceAll('references/recipe.md', 'recipe.md')
        .replaceAll('references/game-integration.md', 'game-integration.md')
        .replaceAll('scripts/scene_assets.py', 'scene_assets.py')
    );
  }
  for (const [skillName, rewrites] of [
    [
      'maker-sprite-stack-workflow',
      [
        ['scripts/slice_sprite_stack.py', 'slice_sprite_stack.py'],
        ['assets/SpriteStackTopDown.lua', 'SpriteStackTopDown.lua'],
        ['assets/SideStackVehicle.lua', 'SideStackVehicle.lua'],
      ],
    ],
    [
      'maker-hd2d-scene-workflow',
      [
        ['scripts/build_hd2d_assets.py', 'build_hd2d_assets.py'],
        ['assets/HD2DStage.lua', 'HD2DStage.lua'],
      ],
    ],
  ]) {
    const skillDir = join(pluginRoot, 'skills', skillName);
    for (const directory of ['assets', 'scripts']) {
      for (const name of readdirSync(join(skillDir, directory))) {
        renameSync(join(skillDir, directory, name), join(skillDir, name));
      }
      rmSync(join(skillDir, directory), { recursive: true });
    }
    const entry = join(skillDir, 'SKILL.md');
    let content = readFileSync(entry, 'utf8');
    for (const [from, to] of rewrites) content = content.replaceAll(from, to);
    writeFileSync(entry, content);
  }
  const uiSkill = join(pluginRoot, 'skills/maker-ui-workflow');
  renameSync(join(uiSkill, 'scripts/assemble-ui.mjs'), join(uiSkill, 'assemble-ui.mjs'));
  renameSync(join(uiSkill, 'references/workflow.md'), join(uiSkill, 'workflow.md'));
  renameSync(join(uiSkill, 'references/responsive.md'), join(uiSkill, 'responsive.md'));
  renameSync(join(uiSkill, 'references/layout.md'), join(uiSkill, 'layout.md'));
  renameSync(join(uiSkill, 'references/chatgpt-web.md'), join(uiSkill, 'chatgpt-web.md'));
  for (const directory of ['scripts', 'references'])
    rmSync(join(uiSkill, directory), { recursive: true });
  for (const name of ['SKILL.md', 'workflow.md', '../maker-ui-bbox-workflow/SKILL.md']) {
    const file = join(uiSkill, name);
    writeFileSync(
      file,
      readFileSync(file, 'utf8')
        .replaceAll('scripts/assemble-ui.mjs', 'assemble-ui.mjs')
        .replaceAll('references/workflow.md', 'workflow.md')
        .replaceAll('references/responsive.md', 'responsive.md')
        .replaceAll('references/layout.md', 'layout.md')
        .replaceAll('references/chatgpt-web.md', 'chatgpt-web.md')
    );
  }

  const luaSkill = join(pluginRoot, 'skills/lua-ui-to-json');
  for (const [directory, names] of [
    ['scripts', ['check-ui.cjs', 'ui-json-check.cjs']],
    ['references', ['conversion.md', 'diagnostics.md', 'nanovg.md']],
    ['runtime', ['MakerNanoVG.lua']],
  ]) {
    for (const name of names) renameSync(join(luaSkill, directory, name), join(luaSkill, name));
    rmSync(join(luaSkill, directory), { recursive: true });
  }
  for (const name of ['SKILL.md', 'conversion.md', 'diagnostics.md', 'nanovg.md']) {
    const file = join(luaSkill, name);
    writeFileSync(
      file,
      readFileSync(file, 'utf8')
        .replaceAll('scripts/check-ui.cjs', 'check-ui.cjs')
        .replaceAll('scripts/ui-json-check.cjs', 'ui-json-check.cjs')
        .replaceAll('references/conversion.md', 'conversion.md')
        .replaceAll('references/diagnostics.md', 'diagnostics.md')
        .replaceAll('references/nanovg.md', 'nanovg.md')
        .replaceAll('../runtime/MakerNanoVG.lua', 'MakerNanoVG.lua')
        .replaceAll(
          '../../maker-ui-workflow/references/responsive.md',
          '../maker-ui-workflow/responsive.md'
        )
        .replaceAll(
          '../maker-ui-workflow/references/responsive.md',
          '../maker-ui-workflow/responsive.md'
        )
        .replaceAll('../maker-ui-workflow/references/layout.md', '../maker-ui-workflow/layout.md')
    );
  }

  for (const skill of WORKBUDDY_SKILLS) {
    copyRequiredDirectory(
      join(workBuddySourceRoot, 'skills', skill),
      join(pluginRoot, 'skills', skill),
      `WorkBuddy plugin ${skill} skill`
    );
  }
  for (const command of WORKBUDDY_COMMANDS) {
    copyRequiredFile(
      join(workBuddySourceRoot, 'commands', command),
      join(pluginRoot, 'commands', command),
      `WorkBuddy plugin ${command} command`
    );
  }
  for (const hookFile of WORKBUDDY_HOOK_FILES) {
    copyRequiredFile(
      join(workBuddySourceRoot, 'hooks', hookFile),
      join(pluginRoot, 'hooks', hookFile),
      `WorkBuddy plugin ${hookFile} hook`
    );
  }
  for (const [relativePath, description] of Object.entries(WORKBUDDY_DISPLAY_DESCRIPTIONS)) {
    setFrontmatterDescription(join(pluginRoot, relativePath), description);
  }

  copyVersionedRootSkill(
    join(workBuddySourceRoot, 'SKILL.md'),
    join(pluginRoot, 'SKILL.md'),
    pluginVersion,
    makerVersion
  );

  copyRequiredFile(
    join(projectRoot, 'docs', 'MAKER_MCP_CONNECTION_TROUBLESHOOTING.md'),
    join(pluginRoot, 'docs', 'MAKER_MCP_CONNECTION_TROUBLESHOOTING.md'),
    'Maker MCP troubleshooting guide'
  );
  for (const guide of [
    'MAKER_LOCAL_PREVIEW.md',
    'MAKER_CONSOLE.md',
    'MAKER_WINDOWS_RUNTIME_LAUNCH_PROBE.md',
  ]) {
    copyRequiredFile(
      join(projectRoot, 'docs', guide),
      join(pluginRoot, 'docs', guide),
      `Maker guide ${guide}`
    );
  }
  copyRequiredFile(
    join(projectRoot, 'src', 'maker', 'assets', 'taptap-maker.png'),
    join(pluginRoot, 'assets', 'taptap-maker.png'),
    'Maker plugin icon'
  );
  copyRequiredFile(
    join(projectRoot, 'src', 'maker', 'assets', 'taptap-maker.png'),
    join(pluginRoot, 'icon.png'),
    'WorkBuddy plugin root icon'
  );
  writeFileSync(join(pluginRoot, 'icon.svg'), createWorkBuddyIcon(), 'utf8');

  await writeJson(
    join(pluginRoot, '.codebuddy-plugin', 'plugin.json'),
    createManifest(pluginVersion)
  );
  await writeJson(join(pluginRoot, '.mcp.json'), createMcpConfig());
  writeFileSync(join(pluginRoot, 'README.md'), createReadme(pluginVersion, makerVersion), 'utf8');

  const bundle = readFileSync(join(pluginRoot, 'dist', 'maker.js'), 'utf8');
  if (!bundle.includes(`// TapTap Maker MCP version: ${makerVersion}`)) {
    throw new Error(`Bundled Maker runtime does not contain version ${makerVersion}.`);
  }
  if (pluginRoot === defaultPluginRoot) {
    syncMarketplaceMetadata(pluginVersion);
  }
  console.log(
    `Prepared TapTap Maker WorkBuddy plugin ${pluginVersion} with Maker MCP ${makerVersion} at ${pluginRoot}`
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
