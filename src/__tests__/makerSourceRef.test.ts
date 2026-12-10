import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SCRIPT_PATH = join(process.cwd(), 'scripts', 'resolve-maker-source-ref.js');

function git(args: string[], cwd: string) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function createFixtureRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'maker-source-ref-'));
  git(['init', '-b', 'main'], dir);
  git(['config', 'user.name', 'Test User'], dir);
  git(['config', 'user.email', 'test@example.com'], dir);

  mkdirSync(join(dir, 'packages/maker-canvas/src/presets'), { recursive: true });
  mkdirSync(join(dir, 'resources/maker-demo'), { recursive: true });
  writeFileSync(join(dir, 'README.md'), 'v1\n', 'utf8');
  writeFileSync(
    join(dir, 'packages/maker-canvas/src/presets/demoResources.json'),
    '{"resources":{}}\n',
    'utf8'
  );
  git(['add', '.'], dir);
  git(['commit', '-m', 'chore: initial commit'], dir);
  git(['tag', 'maker-v0.0.43-beta.2'], dir);

  writeFileSync(join(dir, 'README.md'), 'v2\n', 'utf8');
  git(['add', 'README.md'], dir);
  git(['commit', '-m', 'feat: unrelated main change'], dir);
  const mainSha = git(['rev-parse', 'HEAD'], dir);

  git(['checkout', '-b', 'dev/0.0.44-beta'], dir);
  writeFileSync(join(dir, 'resources/maker-demo/sample.png'), 'pngdata', 'utf8');
  git(['add', 'resources/maker-demo/sample.png'], dir);
  git(['commit', '-m', 'feat: add demo asset'], dir);
  const devSha = git(['rev-parse', 'HEAD'], dir);

  git(['checkout', 'main'], dir);

  return { dir, mainSha, devSha };
}

function runSourceInspector(cwd: string, env: Record<string, string | undefined>) {
  const outputFile = join(cwd, '.github-output');
  writeFileSync(outputFile, '', 'utf8');
  const result = spawnSync('node', [SCRIPT_PATH], {
    cwd,
    env: {
      ...process.env,
      GITHUB_OUTPUT: outputFile,
      MAKER_MAIN_REF: 'main',
      ...env,
    },
    encoding: 'utf8',
  });
  const outputs: Record<string, string> = {};
  for (const line of readFileSync(outputFile, 'utf8').split('\n')) {
    if (!line.includes('=')) continue;
    const idx = line.indexOf('=');
    outputs[line.slice(0, idx)] = line.slice(idx + 1);
  }
  return { result, outputs };
}

describe('Maker publish source commit inspection', () => {
  let fixture: ReturnType<typeof createFixtureRepo>;

  beforeEach(() => {
    fixture = createFixtureRepo();
  });

  afterEach(() => {
    rmSync(fixture.dir, { recursive: true, force: true });
  });

  it('reports on_main=true on main and skips remote demo verify when demo files are unchanged', () => {
    const { result, outputs } = runSourceInspector(fixture.dir, {
      GITHUB_REF_NAME: 'main',
    });

    expect(result.status).toBe(0);
    expect(outputs.target_sha).toBe(fixture.mainSha);
    expect(outputs.source_label).toBe('branch:main');
    expect(outputs.main_relation).toBe('same_as_main');
    expect(outputs.on_main).toBe('true');
    expect(outputs.demo_resources_changed).toBe('false');
    expect(outputs.demo_resources_baseline_tag).toBe('maker-v0.0.43-beta.2');
  });

  it('reports on_main=false and demo_resources_changed=true on a dev branch with demo changes', () => {
    git(['checkout', 'dev/0.0.44-beta'], fixture.dir);
    const { result, outputs } = runSourceInspector(fixture.dir, {
      GITHUB_REF_NAME: 'dev/0.0.44-beta',
    });

    expect(result.status).toBe(0);
    expect(outputs.target_sha).toBe(fixture.devSha);
    expect(outputs.source_label).toBe('branch:dev/0.0.44-beta');
    expect(outputs.main_relation).toBe('ahead_of_main:1');
    expect(outputs.on_main).toBe('false');
    expect(outputs.demo_resources_changed).toBe('true');
  });

  it('flags demo_resources_changed when only uiMotion resourceMap.json changes', () => {
    git(['checkout', '-b', 'dev/0.0.44-motion'], fixture.dir);
    mkdirSync(join(fixture.dir, 'src/maker/console/uiMotion/runtime'), { recursive: true });
    writeFileSync(
      join(fixture.dir, 'src/maker/console/uiMotion/runtime/resourceMap.json'),
      '{"hero":"abc"}\n',
      'utf8'
    );
    git(['add', 'src/maker/console/uiMotion/runtime/resourceMap.json'], fixture.dir);
    git(['commit', '-m', 'feat: update uiMotion resource map'], fixture.dir);
    const motionSha = git(['rev-parse', 'HEAD'], fixture.dir);

    const { result, outputs } = runSourceInspector(fixture.dir, {
      GITHUB_REF_NAME: 'dev/0.0.44-motion',
    });

    expect(result.status).toBe(0);
    expect(outputs.target_sha).toBe(motionSha);
    expect(outputs.on_main).toBe('false');
    expect(outputs.demo_resources_changed).toBe('true');
  });
});
