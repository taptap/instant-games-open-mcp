import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { MAKER_CAPABILITY_ROUTING_INDEX } from '../maker/capabilityRouting';

test('local Skill routes to bounded task references without preloading the full manual', () => {
  const root = path.resolve('skills/taptap-maker-local');
  const entry = fs.readFileSync(path.join(root, 'SKILL.md'), 'utf8');
  expect(Buffer.byteLength(entry)).toBeLessThan(8 * 1024);
  expect(entry).toContain('Read only the matching reference');
  expect(entry).not.toContain('automatic refresh after each');
  const links = [...entry.matchAll(/\]\((references\/[^)]+\.md)\)/gu)].map((match) => match[1]);
  expect(links).toEqual(
    expect.arrayContaining(['references/canvas.md', 'references/canvas-video.md'])
  );
  expect(new Set(links)).toEqual(
    new Set(fs.readdirSync(path.join(root, 'references')).map((name) => 'references/' + name))
  );
  for (const link of links) {
    const content = fs.readFileSync(path.join(root, link), 'utf8');
    expect(Buffer.byteLength(content)).toBeLessThan(20 * 1024);
    for (const match of content.matchAll(/\]\(([^)]+\.md)\)/gu)) {
      expect(fs.existsSync(path.resolve(root, path.dirname(link), match[1]))).toBe(true);
    }
  }
  const preview = fs.readFileSync(path.join(root, 'references/preview.md'), 'utf8');
  expect(preview).toContain('During a user-requested local-preview iteration');
  expect(preview).toContain('Skip this for documentation-only');
  expect(preview).toContain('do not start or revive the session');
  expect(MAKER_CAPABILITY_ROUTING_INDEX).toContain('Requested preview iteration only');
  expect(MAKER_CAPABILITY_ROUTING_INDEX).toContain('Read matched references only');
});

test('shared intent table is contiguous and WorkBuddy describes the same local entry points', () => {
  const source = path.resolve(__dirname, '../..');
  const shared = fs
    .readFileSync(path.join(source, 'skills/taptap-maker-local/SKILL.md'), 'utf8')
    .replace(/\r\n/g, '\n');
  const table = shared.split('## Main Intent Table\n')[1].split('\n## ')[0].trim();
  expect(table.split('\n').every((line) => line.startsWith('|'))).toBe(true);
  expect(table).toContain('generic code validation');
  const workbuddy = fs.readFileSync(
    path.join(source, 'plugins/sources/workbuddy/SKILL.md'),
    'utf8'
  );
  expect(workbuddy).toContain('game_url');
  expect(workbuddy).toContain('console open --target-dir');
  expect(workbuddy).toContain('console stop --json');
  expect(workbuddy).not.toContain('macOS Runtime 缺入口');
});

test('npm package includes both local workflow guides in an isolated package', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-preview-package-docs-'));
  const source = path.resolve(__dirname, '../..');
  try {
    for (const entry of [
      'scripts/prepare-maker-package.js',
      'scripts/bundle-maker-ui-skill.js',
      'scripts/maker-demo-resource-check.mjs',
      'skills/maker-ui-workflow',
      'skills/maker-ui-bbox-workflow',
      'skills/maker-scene-furniture-workflow',
      'skills/maker-sprite-stack-workflow',
      'skills/maker-hd2d-scene-workflow',
      'skills/lua-ui-to-json',
      'skills/maker-project-check',
      'bin/taptap-maker',
      'skills/taptap-maker-local',
      'skills/taptap-maker-dev-kit-guide',
      'skills/update-taptap-mcp',
      'docs',
      'LICENSE',
      'packages/maker-canvas/THIRD_PARTY_NOTICES.md',
      'packages/maker-ui-editor/THIRD_PARTY_NOTICES.md',
    ]) {
      if (!fs.existsSync(path.join(source, entry))) continue;
      fs.mkdirSync(path.dirname(path.join(root, entry)), { recursive: true });
      fs.cpSync(path.join(source, entry), path.join(root, entry), { recursive: true });
    }
    fs.writeFileSync(path.join(root, 'package.json'), '{"type":"module"}');
    // Use the checked resource registry and build dependencies without copying demo media.
    for (const entry of ['node_modules', 'resources', 'src']) {
      fs.symlinkSync(path.join(source, entry), path.join(root, entry), 'junction');
    }
    // The demo resource registry and template JSON live in the shared canvas package.
    fs.mkdirSync(path.join(root, 'packages/maker-canvas/src'), { recursive: true });
    fs.symlinkSync(
      path.join(source, 'packages/maker-canvas/src/presets'),
      path.join(root, 'packages/maker-canvas/src/presets'),
      'junction'
    );
    fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(root, 'dist/maker.js'), '// test bundle');
    const result = spawnSync(
      process.execPath,
      ['scripts/prepare-maker-package.js', '--version', '0.0.1'],
      {
        cwd: root,
        encoding: 'utf8',
      }
    );
    if (result.status !== 0) throw new Error(result.stdout + result.stderr);
    const localSkill = path.join(root, 'packages/maker/skills/taptap-maker-local');
    for (const name of fs.readdirSync(path.join(source, 'skills/taptap-maker-local/references'))) {
      expect(fs.readFileSync(path.join(localSkill, 'references', name), 'utf8')).toBe(
        fs
          .readFileSync(path.join(source, 'skills/taptap-maker-local/references', name), 'utf8')
          .replaceAll('@taptap/maker@<exact-version>', '@taptap/maker@0.0.1')
      );
    }
    const skill = path.join(root, 'packages/maker/skills/lua-ui-to-json');
    expect(fs.readFileSync(path.join(skill, 'scripts/ui-json-check.cjs'), 'utf8')).toBe(
      fs.readFileSync(
        path.join(source, 'src/maker/uiEditor/web/skills/lua-ui-to-json/scripts/ui-json-check.js'),
        'utf8'
      )
    );
    const game = path.join(root, 'game');
    fs.mkdirSync(path.join(game, 'assets/ui'), { recursive: true });
    const ui = path.join(game, 'assets/ui/page.ui.json');
    const runCheck = (...options: string[]) =>
      spawnSync(
        process.execPath,
        [
          path.join(skill, 'scripts/check-ui.cjs'),
          '--project',
          game,
          '--format',
          'json',
          ...options,
        ],
        { cwd: game, encoding: 'utf8' }
      );
    fs.writeFileSync(ui, JSON.stringify({ type: 'Panel', width: 720, height: 1280 }));
    const valid = runCheck();
    expect(valid.stderr).toBe('');
    expect(valid.status).toBe(0);
    expect(JSON.parse(valid.stdout)).toMatchObject({ files: 1, errors: 0 });
    fs.writeFileSync(ui, '{invalid');
    const invalid = runCheck();
    expect(invalid.status).toBe(1);
    expect(JSON.parse(invalid.stdout).diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'UI_JSON_PARSE', severity: 'error' }),
      ])
    );
    const checkManifest = () => runCheck('--check-manifest');
    const manifest = path.join(game, 'docs/.ui-extraction/manifest.json');
    fs.writeFileSync(ui, JSON.stringify({ type: 'Panel' }));
    expect(runCheck('--file', 'assets/ui/page.ui.json').status).toBe(0);
    const missingManifest = checkManifest();
    expect(missingManifest.status).toBe(1);
    expect(JSON.parse(missingManifest.stdout).diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'UI_EXTRACTION_MANIFEST_MISSING',
        file: 'docs/.ui-extraction/manifest.json',
      })
    );
    expect(runCheck('--check-manifest', '--file', 'assets/ui/page.ui.json').status).toBe(2);

    fs.mkdirSync(path.dirname(manifest), { recursive: true });
    const page = {
      id: 'page',
      sources: ['scripts/game.lua', 'scripts/retry.lua'],
      status: 'reused',
      outputs: ['assets/ui/page.ui.json'],
    };
    const writeManifest = (...entries: object[]) =>
      fs.writeFileSync(manifest, JSON.stringify({ version: 1, entries }));
    writeManifest(page);
    const complete = checkManifest();
    expect(complete.status).toBe(0);
    expect(JSON.parse(complete.stdout).skipped).toContain('Lua route coverage');

    writeManifest(
      page,
      { ...page, status: 'pending', sources: ['../outside.lua', 'scripts/game.lua:funcName'] },
      { ...page, id: 'missing', status: 'exported', outputs: ['assets/ui/missing.ui.json'] },
      { ...page, id: 'toast', status: 'skipped', outputs: [], reason: '   ' }
    );
    const incomplete = checkManifest();
    expect(incomplete.status).toBe(1);
    expect(JSON.parse(incomplete.stdout).diagnostics).toEqual(
      expect.arrayContaining(
        [
          ['UI_EXTRACTION_MANIFEST_DUPLICATE', '/entries/1/id'],
          ['UI_EXTRACTION_MANIFEST_DUPLICATE', '/entries/1/outputs/0'],
          ['UI_EXTRACTION_MANIFEST_SCHEMA', '/entries/1/sources/0'],
          ['UI_EXTRACTION_MANIFEST_SCHEMA', '/entries/1/sources/1'],
          ['UI_EXTRACTION_MANIFEST_PENDING', '/entries/1/status'],
          ['UI_EXTRACTION_MANIFEST_OUTPUT_MISSING', '/entries/2/outputs/0'],
          ['UI_EXTRACTION_MANIFEST_SCHEMA', '/entries/3/reason'],
        ].map(([code, pointer]) => expect.objectContaining({ code, pointer, severity: 'error' }))
      )
    );

    const otherPage = 'assets/ui/pages/other.ui.json';
    fs.mkdirSync(path.join(game, 'assets/ui/pages'), { recursive: true });
    fs.writeFileSync(path.join(game, otherPage), JSON.stringify({ type: 'Panel' }));
    fs.writeFileSync(
      path.join(game, 'assets/ui/ui-export-manifest.ui.json'),
      JSON.stringify({ type: 'Panel', pages: ['ui/pages/other.ui.json'] })
    );
    expect(runCheck('--file', 'assets/ui/page.ui.json').status).toBe(0);
    expect(runCheck().status).toBe(0);
    fs.unlinkSync(path.join(game, otherPage));
    const missingLegacyOutput = runCheck();
    expect(missingLegacyOutput.status).toBe(1);
    expect(JSON.parse(missingLegacyOutput.stdout).diagnostics).toContainEqual(
      expect.objectContaining({ code: 'UI_MANIFEST_MISSING_FILE', pointer: '/pages' })
    );

    for (const name of ['MAKER_LOCAL_PREVIEW.md', 'MAKER_CONSOLE.md']) {
      expect(fs.readFileSync(path.join(root, 'packages/maker/docs', name), 'utf8')).toBe(
        fs.readFileSync(path.join(source, 'docs', name), 'utf8')
      );
    }
    expect(fs.readFileSync(path.join(root, 'packages/maker/LICENSE'), 'utf8')).toContain(
      'MIT License'
    );
    const notices = fs.readFileSync(
      path.join(root, 'packages/maker/THIRD_PARTY_NOTICES.md'),
      'utf8'
    );
    expect(notices).toContain('three.js authors');
    expect(notices).toContain('Facebook, Inc.');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
