import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { ResolvedContext } from '../core/types/context';
import { createAuthError } from '../core/errors/authErrors';
import { clearAppCache, saveAppCache, type AppCacheInfo } from '../core/utils/cache';
import { editAppInfo, fetchAppDetail, refreshAppCache } from '../features/app/api';
import { getH5PackageUploadParams } from '../features/h5Game/api';
import { handleUploadGame } from '../features/h5Game/handlers';
import { h5GameTools } from '../features/h5Game/tools';

jest.mock('../features/app/api', () => ({
  editAppInfo: jest.fn(),
  fetchAppDetail: jest.fn(),
  refreshAppCache: jest.fn(),
}));

jest.mock('../features/h5Game/api', () => {
  const actual = jest.requireActual('../features/h5Game/api');
  return {
    ...actual,
    getH5PackageUploadParams: jest.fn(),
  };
});

function appCache(screenOrientation: number): AppCacheInfo {
  return {
    developer_id: 290607,
    app_id: 925728,
    app_title: 'H5 orientation test',
    level: {
      app_id: 925728,
      app_title: 'H5 orientation test',
      status: 1,
      data: {
        title: 'H5 orientation test',
        screen_orientation: screenOrientation,
      },
    },
    upload_level: {
      app_id: 925728,
      app_title: 'H5 orientation test',
      status: 1,
      form_data: {
        info: {
          title: 'H5 orientation test',
          screen_orientation: screenOrientation,
        },
      },
    },
  };
}

describe('H5 upload', () => {
  const tempDirs: string[] = [];
  const originalFetch = global.fetch;

  function createProject(screenOrientation: number = 0): {
    projectPath: string;
    context: ResolvedContext;
  } {
    const projectPath = fs.mkdtempSync(path.join(os.tmpdir(), 'h5-upload-orientation-'));
    tempDirs.push(projectPath);
    fs.writeFileSync(path.join(projectPath, 'index.html'), '<!doctype html>', 'utf8');
    saveAppCache(appCache(screenOrientation), projectPath);
    return {
      projectPath,
      context: new ResolvedContext({ _project_path: projectPath }, {}),
    };
  }

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(fetchAppDetail).mockResolvedValue(undefined);
    global.fetch = jest.fn().mockResolvedValue({ ok: true }) as jest.MockedFunction<typeof fetch>;
    jest.mocked(getH5PackageUploadParams).mockResolvedValue({
      h5_package_id: 41226,
      url: 'https://upload.example/game.zip',
      method: 'PUT',
      headers: {},
    });
    jest.mocked(editAppInfo).mockResolvedValue({
      app_title: 'H5 orientation test',
      display_app_title: 'H5 orientation test',
    });
  });

  afterEach(() => {
    global.fetch = originalFetch;
    for (const projectPath of tempDirs.splice(0)) {
      clearAppCache(projectPath);
      fs.rmSync(projectPath, { recursive: true, force: true });
    }
  });

  test('exposes screenOrientation on upload_h5_game', () => {
    const uploadTool = h5GameTools.find((tool) => tool.definition.name === 'upload_h5_game');
    const property = uploadTool?.definition.inputSchema.properties?.screenOrientation;

    expect(property).toEqual(
      expect.objectContaining({
        type: 'number',
        enum: [1, 2],
      })
    );
  });

  test('blocks upload when neither cached nor provided orientation is valid', async () => {
    const { context } = createProject(0);

    const result = await handleUploadGame({ gamePath: '.', genre: 'casual' }, context);

    expect(result).toContain('请先选择游戏横竖屏');
    expect(result).toContain('screenOrientation: 1');
    expect(result).toContain('screenOrientation: 2');
    expect(getH5PackageUploadParams).not.toHaveBeenCalled();
    expect(editAppInfo).not.toHaveBeenCalled();
  });

  test('pauses upload without asking for a direction when the server query fails', async () => {
    const { context } = createProject(1);
    jest.mocked(fetchAppDetail).mockRejectedValue(new Error('authorization expired'));

    const result = await handleUploadGame({ gamePath: '.', genre: 'casual' }, context);

    expect(result).toContain('无法确认服务端当前横竖屏设置');
    expect(result).toContain('上传已暂停');
    expect(result).toContain('authorization expired');
    expect(result).toContain('npm i -g @taptap/cli');
    expect(result).not.toContain('请稍后重试');
    expect(result).not.toContain('请先选择游戏横竖屏');
    expect(fetchAppDetail).toHaveBeenCalledWith(925728, context, true);
    expect(getH5PackageUploadParams).not.toHaveBeenCalled();
    expect(editAppInfo).not.toHaveBeenCalled();
  });

  test('guides CLI authorization when MCP authentication expired', async () => {
    const { context } = createProject(1);
    jest.mocked(fetchAppDetail).mockRejectedValue(createAuthError('TOKEN_EXPIRED'));

    const result = await handleUploadGame({ gamePath: '.', genre: 'casual' }, context);

    expect(result).toContain('TOKEN_EXPIRED');
    expect(result).toContain('按官方 Skills 指引完成登录授权');
    expect(result).toContain('npm i -g @taptap/cli');
    expect(result).not.toContain('clear_auth_data');
    expect(result).not.toContain('重新调用 `upload_h5_game`');
    expect(getH5PackageUploadParams).not.toHaveBeenCalled();
    expect(editAppInfo).not.toHaveBeenCalled();
  });

  test.each(['upload-params', 'upload', 'submit'] as const)(
    'guides CLI migration after %s fails without continuing the old workflow',
    async (stage) => {
      const { context } = createProject(1);
      const failure = new Error('该游戏不是关卡类型');
      if (stage === 'upload-params') {
        jest.mocked(getH5PackageUploadParams).mockRejectedValueOnce(failure);
      } else if (stage === 'upload') {
        jest.mocked(global.fetch).mockResolvedValueOnce({ ok: false, status: 503 } as Response);
      } else {
        jest.mocked(editAppInfo).mockRejectedValueOnce(failure);
      }
      const uploadTool = h5GameTools.find((tool) => tool.definition.name === 'upload_h5_game')!;

      const result = await uploadTool
        .handler({ gamePath: '.', screenOrientation: 1 }, context)
        .catch((error: Error) => error);
      const message = result instanceof Error ? result.message : result;

      expect(message).toContain(stage === 'upload' ? '上传失败：503' : failure.message);
      expect(message).toContain('停止重试当前 MCP 上传/发布流程');
      expect(message).toContain('npm i -g @taptap/cli');
      expect(message).toContain('npx skills add taptap/cli -a universal');
      expect(message).toContain('先核对远端包体和版本状态');
      expect(message).not.toContain('请重试');
      expect(refreshAppCache).not.toHaveBeenCalled();
      if (stage === 'upload-params') expect(global.fetch).not.toHaveBeenCalled();
      if (stage !== 'submit') expect(editAppInfo).not.toHaveBeenCalled();
      if (stage === 'submit') expect(result).toHaveProperty('cause', failure);
    }
  );

  test('submits the selected orientation with the first package and verifies it', async () => {
    const { context } = createProject(0);
    jest.mocked(refreshAppCache).mockResolvedValue(appCache(2));

    const result = await handleUploadGame(
      { gamePath: '.', genre: 'casual', screenOrientation: 2 },
      context
    );

    expect(editAppInfo).toHaveBeenCalledWith(
      925728,
      290607,
      41226,
      undefined,
      'casual',
      undefined,
      undefined,
      undefined,
      2,
      undefined,
      undefined,
      undefined,
      undefined,
      context
    );
    expect(result).toContain('发布成功');
    expect(result).not.toContain('npm i -g @taptap/cli');
  });

  test('uses the latest server orientation instead of a stale valid cached value', async () => {
    const { context } = createProject(1);
    jest.mocked(fetchAppDetail).mockResolvedValue({
      appId: 925728,
      appTitle: 'H5 orientation test',
      displayAppTitle: 'H5 orientation test',
      developerId: 290607,
      developerName: 'Test developer',
      level: appCache(1).level,
      uploadLevel: appCache(2).upload_level,
    });
    jest.mocked(refreshAppCache).mockResolvedValue(appCache(2));

    const result = await handleUploadGame({ gamePath: '.', genre: 'casual' }, context);

    expect(editAppInfo).toHaveBeenCalledWith(
      925728,
      290607,
      41226,
      undefined,
      'casual',
      undefined,
      undefined,
      undefined,
      2,
      undefined,
      undefined,
      undefined,
      undefined,
      context
    );
    expect(result).toContain('发布成功');
  });

  test('warns not to re-upload when the submitted package orientation cannot be confirmed', async () => {
    const { context } = createProject(0);
    jest.mocked(refreshAppCache).mockResolvedValue({
      ...appCache(0),
      level: appCache(2).level,
      upload_level: appCache(0).upload_level,
    });

    const result = await handleUploadGame(
      { gamePath: '.', genre: 'casual', screenOrientation: 2 },
      context
    );

    expect(result).toContain('游戏包已提交');
    expect(result).toContain('不要重新上传');
    expect(result).toContain('尚未确认');
    expect(result).not.toContain('发布成功');
    expect(result).not.toContain('npm i -g @taptap/cli');
  });

  test('warns not to re-upload when refreshing app info fails after submission', async () => {
    const { context } = createProject(0);
    jest.mocked(refreshAppCache).mockRejectedValue(new Error('temporary query failure'));

    const result = await handleUploadGame(
      { gamePath: '.', genre: 'casual', screenOrientation: 2 },
      context
    );

    expect(result).toContain('游戏包已提交');
    expect(result).toContain('不要重新上传');
    expect(result).toContain('temporary query failure');
    expect(result).not.toContain('发布成功');
    expect(result).not.toContain('npm i -g @taptap/cli');
  });

  test('falls back to level orientation when upload_level screen_orientation is 0', async () => {
    const { context } = createProject(0);
    saveAppCache(
      {
        developer_id: 290607,
        app_id: 925728,
        app_title: 'H5 orientation test',
        level: appCache(2).level,
        upload_level: appCache(0).upload_level,
      },
      context.projectPath!
    );
    jest.mocked(fetchAppDetail).mockResolvedValue({
      appId: 925728,
      appTitle: 'H5 orientation test',
      displayAppTitle: 'H5 orientation test',
      developerId: 290607,
      developerName: 'Test developer',
      level: appCache(1).level,
      uploadLevel: appCache(0).upload_level,
    });
    jest.mocked(refreshAppCache).mockResolvedValue(appCache(1));

    const result = await handleUploadGame({ gamePath: '.', genre: 'casual' }, context);

    expect(editAppInfo).toHaveBeenCalledWith(
      925728,
      290607,
      41226,
      undefined,
      'casual',
      undefined,
      undefined,
      undefined,
      1,
      undefined,
      undefined,
      undefined,
      undefined,
      context
    );
    expect(result).toContain('发布成功');
  });
});
