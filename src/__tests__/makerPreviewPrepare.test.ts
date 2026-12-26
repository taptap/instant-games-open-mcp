import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { checkMakerPythonEnvironmentAsync } from '../maker/system/python.js';
import {
  validatePreparedPreview,
  requireManifestPreviewPlatform,
  materializePreviewBuilder,
  preparePreviewProject,
  previewPreparationDirectory,
} from '../maker/preview/prepare.js';
import { previewDirectory } from '../maker/preview/protocol.js';
import { runPreviewInstaller } from '../maker/preview/installerProcess.js';

jest.mock('node:child_process', () => ({ execFile: jest.fn() }));
jest.mock('../maker/preview/installerProcess.js', () => ({ runPreviewInstaller: jest.fn() }));
jest.mock('../maker/system/python.js', () => ({
  checkMakerPythonEnvironmentAsync: jest.fn(),
  setupMakerPythonEnvironmentAsync: jest.fn(),
}));

let root: string;
let home: string | undefined;
beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(runPreviewInstaller).mockImplementation(
    (command, args, options) =>
      new Promise((resolve, reject) => {
        execFile(command, args, options as any, (error, stdout, stderr) => {
          if (error) reject(Object.assign(error, { cleanupVerified: true }));
          else
            resolve(
              typeof stdout === 'object'
                ? (stdout as unknown as { stdout: string; stderr: string })
                : { stdout: String(stdout || ''), stderr: String(stderr || '') }
            );
        });
      })
  );
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'maker-prepare-test-')));
  home = process.env.TAPTAP_MAKER_HOME;
  process.env.TAPTAP_MAKER_HOME = root;
});
afterEach(() => {
  if (home === undefined) delete process.env.TAPTAP_MAKER_HOME;
  else process.env.TAPTAP_MAKER_HOME = home;
  fs.rmSync(root, { recursive: true, force: true });
});
function manifest(): Record<string, any> {
  fs.mkdirSync(path.join(root, 'dist', '1'), { recursive: true });
  fs.mkdirSync(path.join(root, 'dist', 'assets'));
  fs.mkdirSync(path.join(root, '.build', 'manifest_cache'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'dist', 'latest.json'),
    JSON.stringify({ version: '1', client: 'abcd' })
  );
  fs.writeFileSync(path.join(root, 'dist', 'assets', 'uuid-hash.lua'), 'abc');
  fs.writeFileSync(path.join(root, '.build', 'manifest_cache', 'engine-res-abcd.json'), '{}');
  return {
    target: 'client',
    entry: 'main.lua',
    sources: { 'engine-res': { base_url: 'https://example.test/resources/' } },
    files: [{ uuid: 'uuid', hash: 'hash', ext: '.lua', size: 3 }],
  };
}
function write(value: Record<string, any>): void {
  fs.writeFileSync(path.join(root, 'dist', '1', 'manifest-abcd.json'), JSON.stringify(value));
}

test('validates local assets and keeps CDN source information', () => {
  write(manifest());
  expect(validatePreparedPreview(root)).toMatchObject({
    entry: 'main.lua',
    project_files: 1,
    public_sources: ['engine-res'],
  });
});
test('missing project asset fails rather than launching an incomplete build', () => {
  write(manifest());
  fs.unlinkSync(path.join(root, 'dist', 'assets', 'uuid-hash.lua'));
  expect(() => validatePreparedPreview(root)).toThrow();
});
test('asset size mismatch is rejected', () => {
  const value = manifest();
  value.files[0].size = 8;
  write(value);
  expect(() => validatePreparedPreview(root)).toThrow('size mismatch');
});
test('public source index download is required', () => {
  write(manifest());
  fs.unlinkSync(path.join(root, '.build', 'manifest_cache', 'engine-res-abcd.json'));
  expect(() => validatePreparedPreview(root)).toThrow('index was not downloaded');
});
test('manifest traversal is rejected', () => {
  write(manifest());
  fs.writeFileSync(
    path.join(root, 'dist', 'latest.json'),
    JSON.stringify({ version: '../../escape', client: 'abcd' })
  );
  expect(() => validatePreparedPreview(root)).toThrow('escapes');
});
test('source needs CDN address and target must be client', () => {
  const value = manifest();
  value.sources['engine-res'].base_url = 'file:///private';
  write(value);
  expect(() => validatePreparedPreview(root)).toThrow('HTTPS');
  value.target = 'server';
  write(value);
  expect(() => validatePreparedPreview(root)).toThrow('client');
});
test('desktop preview supports macOS and Windows, but not unknown platforms', () => {
  expect(() => requireManifestPreviewPlatform('darwin')).not.toThrow();
  expect(() => requireManifestPreviewPlatform('linux')).toThrow(
    'PUBLIC_PREVIEW_PLATFORM_UNSUPPORTED'
  );
  expect(() => requireManifestPreviewPlatform('win32')).not.toThrow();
});
test('builder is self contained, reused and excludes publisher and public assets', () => {
  const builder = materializePreviewBuilder();
  expect(fs.existsSync(builder)).toBe(true);
  expect(materializePreviewBuilder()).toBe(builder);
  expect(fs.existsSync(path.join(path.dirname(builder), 'project_uploader.py'))).toBe(false);
  expect(fs.existsSync(path.join(path.dirname(builder), 'engine-res-project'))).toBe(false);
  expect(
    fs.existsSync(path.join(path.dirname(builder), 'build_steps', 'step_load_remote_sources.py'))
  ).toBe(true);
});
test('cancelled preparation stops before Python or project writes', async () => {
  const abort = new AbortController();
  abort.abort();
  await expect(
    preparePreviewProject(root, path.join(root, 'output'), abort.signal)
  ).rejects.toThrow('CANCELLED');
  expect(fs.existsSync(path.join(root, 'output'))).toBe(false);
});

test('prepares missing config only in the managed copy with official source defaults', async () => {
  const project = path.join(root, 'new-game');
  fs.mkdirSync(path.join(project, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(project, '.maker-mcp'));
  fs.writeFileSync(path.join(project, 'scripts/main.lua'), 'print("hello")');
  fs.writeFileSync(path.join(project, '.maker-mcp/config.json'), '{"project_id":"bound-game"}');
  jest.mocked(checkMakerPythonEnvironmentAsync).mockResolvedValue({
    ready: true,
    python: '/python',
  } as Awaited<ReturnType<typeof checkMakerPythonEnvironmentAsync>>);
  jest.mocked(execFile).mockImplementation((...args: unknown[]) => {
    (args[args.length - 1] as (error: Error) => void)(new Error('fixture builder reached'));
    return {} as ReturnType<typeof execFile>;
  });
  await expect(preparePreviewProject(project, path.join(root, 'output'))).rejects.toThrow(
    'fixture builder reached'
  );
  const copy = path.join(project, '.maker-preview/source/.project');
  const read = (name: string) =>
    JSON.parse(fs.readFileSync(path.join(copy, name + '.json'), 'utf8'));
  expect(read('project')).toMatchObject({
    project_id: 'bound-game',
    entry: 'main.lua',
    version: '1.0.0',
  });
  expect(read('resources')).toMatchObject({ groups: { default: ['**'] } });
  expect(read('settings')).toMatchObject({
    sources: {
      engine: { tag: 'stable' },
      'engine-res': { tag: 'stable' },
      'urhox-libs': { tag: 'next' },
      'official-res': { tag: 'stable' },
    },
    build: { asset_dirs: ['../assets', '../scripts'] },
  });
  expect(fs.existsSync(path.join(project, '.project'))).toBe(false);
});

test.each([
  ['undeclared', {}],
  ['stable', { 'urhox-libs': { tag: 'stable' } }],
  ['release line', { 'urhox-libs': { tag: '1.0' } }],
])('keeps the project selection of urhox-libs when settings exist: %s', async (_, libs) => {
  const project = path.join(root, 'existing-game');
  fs.mkdirSync(path.join(project, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(project, '.maker-mcp'));
  fs.mkdirSync(path.join(project, '.project'));
  fs.writeFileSync(path.join(project, 'scripts/main.lua'), 'print("hello")');
  fs.writeFileSync(path.join(project, '.maker-mcp/config.json'), '{"project_id":"bound-game"}');
  const sources = { engine: { tag: 'stable' }, ...libs };
  const settings = path.join(project, '.project/settings.json');
  const original = JSON.stringify({ sources });
  fs.writeFileSync(settings, original);
  jest.mocked(checkMakerPythonEnvironmentAsync).mockResolvedValue({
    ready: true,
    python: '/python',
  } as Awaited<ReturnType<typeof checkMakerPythonEnvironmentAsync>>);
  jest.mocked(execFile).mockImplementation((...args: unknown[]) => {
    (args[args.length - 1] as (error: Error) => void)(new Error('fixture builder reached'));
    return {} as ReturnType<typeof execFile>;
  });
  await expect(preparePreviewProject(project, path.join(root, 'output'))).rejects.toThrow(
    'fixture builder reached'
  );
  const copy = path.join(project, '.maker-preview/source/.project/settings.json');
  expect(JSON.parse(fs.readFileSync(copy, 'utf8')).sources).toEqual(sources);
  expect(fs.readFileSync(settings, 'utf8')).toBe(original);
});

test('validation entry overrides only the managed copy and rejects outside scripts', async () => {
  const project = path.join(root, 'game');
  fs.mkdirSync(path.join(project, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(project, '.project'));
  const config = '{"entry":"main.lua","entry@client":"main.lua","version":"1"}';
  fs.writeFileSync(path.join(project, '.project/project.json'), config);
  fs.writeFileSync(path.join(project, 'scripts/state.lua'), '-- controlled state');
  jest.mocked(checkMakerPythonEnvironmentAsync).mockResolvedValue({
    ready: true,
    python: '/python',
  } as Awaited<ReturnType<typeof checkMakerPythonEnvironmentAsync>>);
  jest.mocked(execFile).mockImplementation((...args: unknown[]) => {
    (args.at(-1) as (error: Error) => void)(new Error('fixture builder reached'));
    return {} as ReturnType<typeof execFile>;
  });
  await expect(
    preparePreviewProject(project, path.join(root, 'output'), undefined, 'state.lua')
  ).rejects.toThrow('fixture builder reached');
  expect(
    JSON.parse(
      fs.readFileSync(path.join(project, '.maker-preview/source/.project/project.json'), 'utf8')
    )
  ).toMatchObject({ 'entry@client': 'state.lua' });
  expect(fs.readFileSync(path.join(project, '.project/project.json'), 'utf8')).toBe(config);
  await expect(
    preparePreviewProject(project, path.join(root, 'unsafe'), undefined, '../outside.lua')
  ).rejects.toThrow();
  expect(fs.existsSync(path.join(root, 'unsafe'))).toBe(false);
});

test.each([
  '/tmp/outside',
  '../../outside',
  '..\\outside',
  'C:\\outside',
  'C:outside',
  '\\\\host\\share',
  '.',
  '..',
  '1.0.',
  'CON',
  'nul.json',
  '',
  null,
  1,
])('rejects unsafe project version %p before running the builder', async (version) => {
  const project = path.join(root, 'project');
  fs.mkdirSync(path.join(project, '.project'), { recursive: true });
  fs.writeFileSync(path.join(project, '.project', 'project.json'), JSON.stringify({ version }));
  jest
    .mocked(checkMakerPythonEnvironmentAsync)
    .mockResolvedValue({ ready: true, python: '/python' } as Awaited<
      ReturnType<typeof checkMakerPythonEnvironmentAsync>
    >);
  jest.mocked(execFile).mockImplementation((...args: unknown[]) => {
    (args[args.length - 1] as (error: Error) => void)(new Error('builder should not run'));
    return {} as ReturnType<typeof execFile>;
  });
  await expect(preparePreviewProject(project, path.join(root, 'output'))).rejects.toThrow(
    'Unsafe project version'
  );
  expect(execFile).not.toHaveBeenCalled();
});

test.each(['1', '1.2.3', '1.0.{x}', '0.{x}.{x}', '1.2.3-beta.1+build', 'dev'])(
  'preserves safe version %s and lets the builder resolve it',
  async (version) => {
    const project = path.join(root, 'project');
    fs.mkdirSync(path.join(project, '.project'), { recursive: true });
    fs.writeFileSync(path.join(project, '.project', 'project.json'), JSON.stringify({ version }));
    jest
      .mocked(checkMakerPythonEnvironmentAsync)
      .mockResolvedValue({ ready: true, python: '/python' } as Awaited<
        ReturnType<typeof checkMakerPythonEnvironmentAsync>
      >);
    jest.mocked(execFile).mockImplementation((...args: unknown[]) => {
      (args[args.length - 1] as (error: Error) => void)(new Error('fixture builder reached'));
      return {} as ReturnType<typeof execFile>;
    });
    await expect(preparePreviewProject(project, path.join(root, 'output'))).rejects.toThrow(
      'fixture builder reached'
    );
    expect(execFile).toHaveBeenCalledTimes(1);
    expect(
      JSON.parse(
        fs.readFileSync(path.join(project, '.maker-preview/source/.project/project.json'), 'utf8')
      ).version
    ).toBe(version);
  }
);

test.each([undefined, '../../outside'])(
  'requires standard project.json rather than falling back to JSONC (%p)',
  async (version) => {
    const project = path.join(root, 'project');
    fs.mkdirSync(path.join(project, '.project'), { recursive: true });
    fs.writeFileSync(path.join(project, '.project', 'project.jsonc'), JSON.stringify({ version }));
    jest
      .mocked(checkMakerPythonEnvironmentAsync)
      .mockResolvedValue({ ready: true, python: '/python' } as Awaited<
        ReturnType<typeof checkMakerPythonEnvironmentAsync>
      >);
    jest.mocked(execFile).mockImplementation((...args: unknown[]) => {
      (args[args.length - 1] as (error: Error) => void)(new Error('builder must not run'));
      return {} as ReturnType<typeof execFile>;
    });
    await expect(preparePreviewProject(project, path.join(root, 'output'))).rejects.toThrow(
      'requires .project/project.json'
    );
    expect(execFile).not.toHaveBeenCalled();
  }
);

test('builder failure retains diagnostics and never uses old project dist', async () => {
  const project = path.join(root, 'project');
  fs.mkdirSync(path.join(project, '.project'), { recursive: true });
  fs.mkdirSync(path.join(project, 'scripts'));
  fs.mkdirSync(path.join(project, 'dist'));
  fs.writeFileSync(path.join(project, '.project', 'settings.json'), '{}');
  fs.writeFileSync(path.join(project, '.project', 'project.json'), '{}');
  fs.writeFileSync(path.join(project, 'dist', 'latest.json'), 'old');
  jest
    .mocked(checkMakerPythonEnvironmentAsync)
    .mockResolvedValue({ ready: true, python: '/python' } as Awaited<
      ReturnType<typeof checkMakerPythonEnvironmentAsync>
    >);
  jest.mocked(execFile).mockImplementation((...args: unknown[]) => {
    const callback = args[args.length - 1] as (
      error: Error,
      stdout: string,
      stderr: string
    ) => void;
    callback(
      Object.assign(new Error('network unavailable'), { stderr: 'source download failed' }),
      '',
      'source download failed'
    );
    return {} as ReturnType<typeof execFile>;
  });
  const output = path.join(root, 'output');
  await expect(preparePreviewProject(project, output)).rejects.toThrow('no Runtime was started');
  expect(fs.readFileSync(path.join(output, 'prepare.log'), 'utf8')).toContain(
    'source download failed'
  );
  expect(fs.existsSync(path.join(output, 'source', 'dist'))).toBe(false);
  expect(fs.readFileSync(path.join(project, 'dist', 'latest.json'), 'utf8')).toBe('old');
  const args = jest.mocked(execFile).mock.calls[0][1];
  expect(args).toEqual(
    expect.arrayContaining(['--force-enhanced-refs', '--no-7z', '--no-compress'])
  );
});

test('reuses one copy, removes deleted files and old builds, and resets temporary entry', async () => {
  const project = path.join(root, 'project');
  fs.mkdirSync(path.join(project, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(project, '.project'));
  fs.writeFileSync(path.join(project, 'scripts/main.lua'), 'first');
  fs.writeFileSync(path.join(project, 'scripts/test.lua'), 'test');
  fs.writeFileSync(path.join(project, 'scripts/deleted.lua'), 'delete');
  const original = JSON.stringify({ entry: 'main.lua' });
  fs.writeFileSync(path.join(project, '.project/project.json'), original);
  jest
    .mocked(checkMakerPythonEnvironmentAsync)
    .mockResolvedValue({ ready: true, python: '/python' } as any);
  jest.mocked(execFile).mockImplementation((...args: unknown[]) => {
    (args.at(-1) as (error: Error) => void)(new Error('fixture builder reached'));
    return {} as ReturnType<typeof execFile>;
  });
  await expect(
    preparePreviewProject(project, path.join(root, 'round1'), undefined, 'test.lua')
  ).rejects.toThrow('fixture builder reached');
  const source = path.join(project, '.maker-preview/source');
  expect(fs.existsSync(path.join(source, 'scripts'))).toBe(false);
  expect(fs.existsSync(path.join(source, 'assets'))).toBe(false);
  fs.mkdirSync(path.join(source, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(source, 'dist/assets'), { recursive: true });
  fs.writeFileSync(path.join(source, 'dist/assets/old'), 'old');
  fs.mkdirSync(path.join(source, '.build/manifest_cache'), { recursive: true });
  fs.writeFileSync(path.join(source, '.build/manifest_cache/engine.json'), 'index');
  fs.writeFileSync(path.join(source, 'scripts/generated.meta'), 'stale');
  fs.unlinkSync(path.join(project, 'scripts/deleted.lua'));
  fs.writeFileSync(path.join(project, 'scripts/main.lua'), 'second');
  await expect(preparePreviewProject(project, path.join(root, 'round2'))).rejects.toThrow(
    'fixture builder reached'
  );
  // Zero-copy: legacy source/scripts copy is reclaimed rather than duplicated.
  expect(fs.existsSync(path.join(source, 'scripts'))).toBe(false);
  expect(fs.existsSync(path.join(source, 'assets'))).toBe(false);
  expect(fs.existsSync(path.join(source, 'dist'))).toBe(false);
  expect(fs.existsSync(path.join(source, '.maker-preview'))).toBe(false);
  expect(fs.readFileSync(path.join(source, '.build/manifest_cache/engine.json'), 'utf8')).toBe(
    'index'
  );
  expect(
    JSON.parse(fs.readFileSync(path.join(source, '.project/project.json'), 'utf8'))['entry@client']
  ).toBeUndefined();
  expect(fs.readFileSync(path.join(project, '.project/project.json'), 'utf8')).toBe(original);
  expect(fs.existsSync(path.join(root, 'round1/source'))).toBe(false);
  expect(fs.existsSync(path.join(root, 'round2/source'))).toBe(false);
});

(process.platform === 'win32' ? test.skip : test)(
  'rejects a replaced copy directory without touching its target',
  async () => {
    const project = path.join(root, 'project');
    fs.mkdirSync(path.join(project, '.project'), { recursive: true });
    fs.writeFileSync(
      path.join(project, '.project/project.json'),
      JSON.stringify({ version: '../unsafe' })
    );
    await expect(preparePreviewProject(project, path.join(root, 'round1'))).rejects.toThrow(
      'Unsafe'
    );
    const source = path.join(project, '.maker-preview/source');
    fs.rmSync(source, { recursive: true });
    const outside = path.join(root, 'outside');
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside, 'keep'), 'keep');
    fs.symlinkSync(outside, source, 'dir');
    await expect(preparePreviewProject(project, path.join(root, 'round2'))).rejects.toThrow('链接');
    expect(fs.readFileSync(path.join(outside, 'keep'), 'utf8')).toBe('keep');
  }
);

test('unverified Builder cleanup blocks reuse of the fixed workspace', async () => {
  const project = path.join(root, 'project');
  fs.mkdirSync(path.join(project, 'scripts'), { recursive: true });
  jest
    .mocked(checkMakerPythonEnvironmentAsync)
    .mockResolvedValue({ ready: true, python: '/python' } as any);
  jest
    .mocked(runPreviewInstaller)
    .mockRejectedValueOnce(Object.assign(new Error('cleanup unknown'), { cleanupVerified: false }));
  await expect(preparePreviewProject(project, path.join(root, 'round1'))).rejects.toThrow(
    'cleanup unknown'
  );
  const marker = path.join(project, '.maker-preview/.cleanup-unverified');
  expect(fs.existsSync(marker)).toBe(true);
  await expect(preparePreviewProject(project, path.join(root, 'round2'))).rejects.toThrow(
    '退出状态未确认'
  );
  expect(runPreviewInstaller).toHaveBeenCalledTimes(1);
});

test('exit zero without a complete manifest still fails', async () => {
  const project = path.join(root, 'project');
  fs.mkdirSync(path.join(project, '.project'), { recursive: true });
  fs.writeFileSync(path.join(project, '.project', 'settings.json'), '{}');
  fs.writeFileSync(path.join(project, '.project', 'project.json'), '{}');
  jest
    .mocked(checkMakerPythonEnvironmentAsync)
    .mockResolvedValue({ ready: true, python: '/python' } as Awaited<
      ReturnType<typeof checkMakerPythonEnvironmentAsync>
    >);
  jest.mocked(execFile).mockImplementation((...args: unknown[]) => {
    (args[args.length - 1] as (error: null, stdout: string, stderr: string) => void)(
      null,
      'done',
      ''
    );
    return {} as ReturnType<typeof execFile>;
  });
  await expect(preparePreviewProject(project, path.join(root, 'output'))).rejects.toThrow(
    /Local prepare failed[\s\S]*Read docs\/MAKER_LOCAL_PREVIEW.md/
  );
});

test('repeated failed preparations retain three logs but only one project-local copy', async () => {
  const project = path.join(root, 'project');
  fs.mkdirSync(path.join(project, '.project'), { recursive: true });
  fs.writeFileSync(path.join(project, '.project', 'project.json'), '{"version":"../unsafe"}');
  let last = '';
  for (let i = 0; i < 6; i++) {
    last = previewPreparationDirectory(project);
    await expect(preparePreviewProject(project, last)).rejects.toThrow('Unsafe project version');
  }
  const retained = fs.readdirSync(path.join(previewDirectory(project), 'preparations'));
  expect(retained).toHaveLength(3);
  expect(retained).toContain(path.basename(last));
  expect(fs.existsSync(path.join(project, '.maker-preview/source'))).toBe(true);
  for (const name of retained)
    expect(
      fs.existsSync(path.join(previewDirectory(project), 'preparations', name, 'source'))
    ).toBe(false);
});

test.each(['valid', 'missing-asset', 'nonzero-exit', 'stderr-error'])(
  'duplicate-reference diagnostic handling preserves preparation safety: %s',
  async (mode) => {
    const project = path.join(root, 'project');
    const output = path.join(root, 'output');
    fs.mkdirSync(path.join(project, 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(project, 'scripts/main.lua'), 'abc');
    jest.mocked(checkMakerPythonEnvironmentAsync).mockResolvedValue({
      ready: true,
      python: '/python',
    } as Awaited<ReturnType<typeof checkMakerPythonEnvironmentAsync>>);
    jest.mocked(execFile).mockImplementation((...args: unknown[]) => {
      const source = path.join(project, '.maker-preview/source');
      const cache = path.join(source, '.build/manifest_cache');
      fs.mkdirSync(cache, { recursive: true });
      fs.mkdirSync(path.join(source, 'dist/1'), { recursive: true });
      fs.mkdirSync(path.join(source, 'dist/assets'));
      fs.writeFileSync(path.join(source, 'dist/latest.json'), '{"version":"1","client":"abcd"}');
      fs.writeFileSync(
        path.join(cache, 'engine-res-aa.json'),
        JSON.stringify({
          files: [
            { uuid: 'plane', hash: 'ab', size: 336, ext: '.mdl', fs_path: 'Models/Plane.mdl' },
          ],
        })
      );
      fs.writeFileSync(
        path.join(cache, 'official-res-bb.json'),
        JSON.stringify({
          files: [
            { uuid: 'plane', source: 'engine-res', ext: '.mdl', fs_path: 'Models/Plane.mdl' },
          ],
        })
      );
      fs.writeFileSync(
        path.join(source, 'dist/1/manifest-abcd.json'),
        JSON.stringify({
          target: 'client',
          entry: 'main.lua',
          sources: { 'engine-res': { base_url: 'https://example.test/' } },
          files: [{ uuid: 'entry', hash: 'abc', ext: '.lua', size: 3 }],
        })
      );
      if (mode !== 'missing-asset')
        fs.writeFileSync(path.join(source, 'dist/assets/entry-abc.lua'), 'abc');
      const stdout = [
        '[INFO] 导入 1 个远端资源: engine-res (client=aa, server=aa)',
        '[INFO] 导入 1 个远端资源: official-res (client=bb, server=bb)',
        '[ERROR] 增强引用错误: 1 个远端路径匹配多个 source，已选择第一个',
        '[ERROR] Models/Plane.mdl: multiple sources matched; selected engine-res=plane; candidates=engine-res=plane, official-res=plane',
        '[INFO] 构建完成!',
      ].join('\n');
      const callback = args[args.length - 1] as (
        error: Error | null,
        output: { stdout: string; stderr: string }
      ) => void;
      callback(mode === 'nonzero-exit' ? new Error('builder exited with code 1') : null, {
        stdout,
        stderr: mode === 'stderr-error' ? '[ERROR] another failure' : '',
      });
      return {} as ReturnType<typeof execFile>;
    });
    const result = preparePreviewProject(project, output);
    if (mode === 'valid') {
      await expect(result).resolves.toMatchObject({
        ok: true,
        warnings: [
          '[WARN] Verified duplicate public resource reference: Models/Plane.mdl -> engine-res=plane',
        ],
      });
      expect(fs.readFileSync(path.join(output, 'prepare.log'), 'utf8')).toContain('[ERROR]');
    } else {
      await expect(result).rejects.toThrow('Local prepare failed; no Runtime was started.');
    }
    expect(fs.existsSync(path.join(project, 'dist'))).toBe(false);
  }
);

test('reuses prepared output when project inputs are unchanged and maps assets zero-copy on edit', async () => {
  const project = path.join(root, 'fast-reuse');
  fs.mkdirSync(path.join(project, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(project, '.project'), { recursive: true });
  fs.writeFileSync(path.join(project, 'scripts/main.lua'), 'v1');
  fs.writeFileSync(
    path.join(project, '.project/project.json'),
    JSON.stringify({ entry: 'main.lua' })
  );
  fs.writeFileSync(path.join(project, '.project/settings.json'), JSON.stringify({}));
  jest
    .mocked(checkMakerPythonEnvironmentAsync)
    .mockResolvedValue({ ready: true, python: '/python' } as any);
  jest.mocked(runPreviewInstaller).mockImplementation(async (_python, args) => {
    const sourceRoot = args[args.indexOf('--source-root') + 1]!;
    const source = args[args.indexOf('--project') + 1]!;
    expect(fs.existsSync(path.join(source, 'scripts'))).toBe(false);
    expect(sourceRoot).toBe(project);
    fs.mkdirSync(path.join(source, 'dist/1.0.0'), { recursive: true });
    fs.writeFileSync(
      path.join(source, 'dist/latest.json'),
      JSON.stringify({ version: '1.0.0', client: 'aaa111' })
    );
    const size = fs.statSync(path.join(sourceRoot, 'scripts/main.lua')).size;
    fs.writeFileSync(
      path.join(source, 'dist/1.0.0/manifest-aaa111.json'),
      JSON.stringify({
        target: 'client',
        entry: 'main.lua',
        sources: {},
        files: [{ uuid: 'main', hash: 'h1', ext: '.lua', size }],
      })
    );
    // Zero-copy: write asset-map.json instead of copying scripts/main.lua into dist/assets/
    fs.writeFileSync(
      path.join(source, 'dist/asset-map.json'),
      JSON.stringify({ schema: 1, files: { 'main-h1.lua': 'scripts/main.lua' } })
    );
    return { stdout: '[INFO] 构建完成!\n', stderr: '' };
  });

  // Round 1: initial zero-copy build invokes builder once
  const first = await preparePreviewProject(project, path.join(root, 'out-1'));
  expect(first).toMatchObject({ ok: true, entry: 'main.lua', project_files: 1 });
  expect(runPreviewInstaller).toHaveBeenCalledTimes(1);
  expect(fs.existsSync(path.join(project, '.maker-preview/source/scripts'))).toBe(false);
  expect(fs.existsSync(path.join(project, '.maker-preview/source/dist/assets/main-h1.lua'))).toBe(
    false
  );

  // Round 2: unchanged project reuses cached dist without invoking builder again
  const second = await preparePreviewProject(project, path.join(root, 'out-2'));
  expect(second).toMatchObject({ ok: true, entry: 'main.lua', reused_cache: true });
  expect(runPreviewInstaller).toHaveBeenCalledTimes(1);

  // Round 3: editing a Lua file invalidates fingerprint and rebuilds zero-copy
  fs.writeFileSync(path.join(project, 'scripts/main.lua'), 'v22');
  const nextTime = new Date(Date.now() + 2000);
  fs.utimesSync(path.join(project, 'scripts/main.lua'), nextTime, nextTime);
  const third = await preparePreviewProject(project, path.join(root, 'out-3'));
  expect(third).toMatchObject({ ok: true, entry: 'main.lua', project_files: 1 });
  expect(third.reused_cache).toBeUndefined();
  expect(runPreviewInstaller).toHaveBeenCalledTimes(2);

  // Toolbar rebuild must bypass a matching Web preview fingerprint.
  const webBuild = (mode: true | 'rebuild') =>
    preparePreviewProject(project, path.join(root, 'web'), undefined, undefined, undefined, mode);
  await webBuild(true);
  expect((await webBuild(true)).reused_cache).toBe(true);
  expect((await webBuild('rebuild')).reused_cache).toBeUndefined();
  expect(runPreviewInstaller).toHaveBeenCalledTimes(4);
});
