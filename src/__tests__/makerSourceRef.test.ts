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
  const initialSha = git(['rev-parse', 'HEAD'], dir);
  git(['tag', 'maker-v0.0.43-beta.2'], dir);

  // Advance main with an unrelated commit after beta tag
  writeFileSync(join(dir, 'README.md'), 'v2\n', 'utf8');
  git(['add', 'README.md'], dir);
  git(['commit', '-m', 'feat: unrelated main change'], dir);
  const mainSha = git(['rev-parse', 'HEAD'], dir);

  // Create a dev branch ahead of main touching demo resources
  git(['checkout', '-b', 'dev/0.0.44-beta'], dir);
  writeFileSync(join(dir, 'resources/maker-demo/sample.png'), 'pngdata', 'utf8');
  git(['add', 'resources/maker-demo/sample.png'], dir);
  git(['commit', '-m', 'feat: add demo asset'], dir);
  const devSha = git(['rev-parse', 'HEAD'], dir);

  // Switch back to main
  git(['checkout', 'main'], dir);

  return { dir, initialSha, mainSha, devSha };
}

function runSourceResolver(cwd: string, env: Record<string, string | undefined>) {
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

describe('Maker publish source ref resolution', () => {
  let fixture: ReturnType<typeof createFixtureRepo>;

  beforeEach(() => {
    fixture = createFixtureRepo();
  });

  afterEach(() => {
    rmSync(fixture.dir, { recursive: true, force: true });
  });

  it('defaults to current HEAD when source_ref is empty and skips remote demo verify when unchanged', () => {
    const { result, outputs } = runSourceResolver(fixture.dir, {
      MAKER_SOURCE_REF: '',
      GITHUB_REF_NAME: 'main',
      MAKER_TARGET_VERSION: '0.0.43',
    });

    expect(result.status).toBe(0);
    expect(outputs.target_sha).toBe(fixture.mainSha);
    expect(outputs.source_label).toBe('branch:main');
    expect(outputs.main_relation).toBe('same_as_main');
    expect(outputs.demo_resources_changed).toBe('false');
    expect(outputs.demo_resources_baseline_tag).toBe('maker-v0.0.43-beta.2');
  });

  it('resolves version shorthand to maker-v* tag and detects behind-main relation', () => {
    const { result, outputs } = runSourceResolver(fixture.dir, {
      MAKER_SOURCE_REF: '0.0.43-beta.2',
      GITHUB_REF_NAME: 'main',
      MAKER_TARGET_VERSION: '0.0.43',
    });

    expect(result.status).toBe(0);
    expect(outputs.target_sha).toBe(fixture.initialSha);
    expect(outputs.source_label).toBe('tag:maker-v0.0.43-beta.2');
    expect(outputs.main_relation).toBe('on_main_behind:1');
    expect(outputs.source_tag_version).toBe('0.0.43-beta.2');
    expect(outputs.version_core_mismatch).toBe('false');
    expect(outputs.demo_resources_changed).toBe('false');
  });

  it('flags version_core_mismatch when promoting a beta tag to a different core version', () => {
    const { result, outputs } = runSourceResolver(fixture.dir, {
      MAKER_SOURCE_REF: 'maker-v0.0.43-beta.2',
      GITHUB_REF_NAME: 'main',
      MAKER_TARGET_VERSION: '0.0.44',
    });

    expect(result.status).toBe(0);
    expect(outputs.target_sha).toBe(fixture.initialSha);
    expect(outputs.version_core_mismatch).toBe('true');
  });

  it('resolves feature branches and flags ahead-of-main plus demo resource changes', () => {
    const { result, outputs } = runSourceResolver(fixture.dir, {
      MAKER_SOURCE_REF: 'dev/0.0.44-beta',
      GITHUB_REF_NAME: 'main',
      MAKER_TARGET_VERSION: '0.0.44-beta.1',
    });

    expect(result.status).toBe(0);
    expect(outputs.target_sha).toBe(fixture.devSha);
    expect(outputs.source_label).toBe('branch:dev/0.0.44-beta');
    expect(outputs.main_relation).toBe('ahead_of_main:1');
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
    git(['checkout', 'main'], fixture.dir);

    const { result, outputs } = runSourceResolver(fixture.dir, {
      MAKER_SOURCE_REF: 'dev/0.0.44-motion',
      GITHUB_REF_NAME: 'main',
      MAKER_TARGET_VERSION: '0.0.44-beta.1',
    });

    expect(result.status).toBe(0);
    expect(outputs.target_sha).toBe(motionSha);
    expect(outputs.demo_resources_changed).toBe('true');
  });

  it('resolves latest-beta-tag mode without any text input', () => {
    const { result, outputs } = runSourceResolver(fixture.dir, {
      MAKER_BUILD_SOURCE: 'latest-beta-tag',
      MAKER_LATEST_BETA_VERSION: '0.0.43-beta.2',
      GITHUB_REF_NAME: 'main',
    });

    expect(result.status).toBe(0);
    expect(outputs.target_sha).toBe(fixture.initialSha);
    expect(outputs.source_label).toBe('tag:maker-v0.0.43-beta.2');
    expect(outputs.source_tag_version).toBe('0.0.43-beta.2');
    expect(outputs.main_relation).toBe('on_main_behind:1');
    expect(outputs.demo_resources_changed).toBe('false');
  });

  it('recognizes a GitHub-selected tag when running in current-branch mode', () => {
    git(['checkout', 'maker-v0.0.43-beta.2'], fixture.dir);
    const { result, outputs } = runSourceResolver(fixture.dir, {
      MAKER_BUILD_SOURCE: 'current-branch',
      GITHUB_REF_TYPE: 'tag',
      GITHUB_REF_NAME: 'maker-v0.0.43-beta.2',
    });

    expect(result.status).toBe(0);
    expect(outputs.target_sha).toBe(fixture.initialSha);
    expect(outputs.source_label).toBe('tag:maker-v0.0.43-beta.2');
    expect(outputs.source_tag_version).toBe('0.0.43-beta.2');
  });

  it('rejects unsupported build source values', () => {
    const { result } = runSourceResolver(fixture.dir, {
      MAKER_BUILD_SOURCE: 'invalid-source',
    });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Unsupported build source');
  });

  it('resolves short commit SHAs', () => {
    const { result, outputs } = runSourceResolver(fixture.dir, {
      MAKER_SOURCE_REF: fixture.initialSha.slice(0, 7),
      GITHUB_REF_NAME: 'main',
    });

    expect(result.status).toBe(0);
    expect(outputs.target_sha).toBe(fixture.initialSha);
    expect(outputs.source_label).toBe(`commit:${fixture.initialSha.slice(0, 7)}`);
  });

  it('rejects invalid or unknown source_ref values', () => {
    const invalidFlag = runSourceResolver(fixture.dir, {
      MAKER_SOURCE_REF: '--all',
    });
    expect(invalidFlag.result.status).toBe(1);
    expect(invalidFlag.result.stderr).toContain('Invalid source_ref');

    const missingRef = runSourceResolver(fixture.dir, {
      MAKER_SOURCE_REF: 'maker-v9.9.9-beta.1',
    });
    expect(missingRef.result.status).toBe(1);
    expect(missingRef.result.stderr).toContain('Cannot resolve source_ref');
  });
});
