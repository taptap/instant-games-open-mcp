import { ResolvedContext } from '../core/types/context';
import {
  editAppInfo,
  fetchAppDetail,
  getAllDevelopersAndApps,
  selectApp,
} from '../features/app/api';
import { updateAppInfo } from '../features/app/handlers';
import { appTools } from '../features/app/tools';

jest.mock('../features/app/api', () => {
  const actual = jest.requireActual('../features/app/api');
  return {
    ...actual,
    editAppInfo: jest.fn(),
    fetchAppDetail: jest.fn(),
    getAllDevelopersAndApps: jest.fn(),
    selectApp: jest.fn(),
  };
});

describe('update_app_info safeguards', () => {
  const ctx = new ResolvedContext({ _project_path: '/tmp/update-app-info-test' }, {});

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(getAllDevelopersAndApps).mockResolvedValue({
      list: [
        {
          developer_id: 100,
          developer_name: 'Dev',
          apps: [{ app_id: 200, app_title: 'Level H5', is_level: true, app_kind: 'level' }],
          levels: [{ app_id: 200, app_title: 'Level H5', is_level: true, app_kind: 'level' }],
        },
      ],
    });
    jest.mocked(editAppInfo).mockResolvedValue({
      app_title: 'Level H5',
      display_app_title: 'Level H5',
    });
    jest.mocked(selectApp).mockResolvedValue({
      developer_id: 100,
      app_id: 200,
      app_title: 'Level H5',
    });
  });

  test('documents store review submission and non-level/package restrictions in schema', () => {
    const tool = appTools.find((item) => item.definition.name === 'update_app_info');

    expect(tool?.definition.description).toContain('/level/v1/submit');
    expect(tool?.definition.description).toContain('store review submission');
    expect(tool?.definition.description).toContain('non-level H5 games');
    expect(tool?.definition.description).toContain('@taptap/cli');
    expect(tool?.definition.inputSchema.properties?.screenOrientation).toEqual(
      expect.objectContaining({
        type: 'number',
        enum: [1, 2],
      })
    );
  });

  test('rejects invalid screenOrientation values before API calls', async () => {
    await expect(
      updateAppInfo({ developerId: 100, appId: 200, screenOrientation: 3 }, ctx)
    ).rejects.toThrow('screenOrientation 仅支持 1（竖屏）或 2（横屏）');

    expect(getAllDevelopersAndApps).not.toHaveBeenCalled();
    expect(fetchAppDetail).not.toHaveBeenCalled();
    expect(editAppInfo).not.toHaveBeenCalled();
  });

  test('blocks non-level H5 games with Developer Center and TapTap CLI guidance', async () => {
    jest.mocked(getAllDevelopersAndApps).mockResolvedValue({
      list: [
        {
          developer_id: 100,
          developer_name: 'Dev',
          apps: [
            { app_id: 200, app_title: 'Non-level H5', is_level: false, app_kind: 'non_level' },
          ],
          levels: [],
        },
      ],
    });

    await expect(
      updateAppInfo({ developerId: 100, appId: 200, screenOrientation: 2 }, ctx)
    ).rejects.toThrow(/非关卡游戏.*TapTap 开发者中心.*@taptap\/cli/u);

    expect(fetchAppDetail).not.toHaveBeenCalled();
    expect(editAppInfo).not.toHaveBeenCalled();
  });

  test('blocks screenOrientation updates when no bound H5 store package exists', async () => {
    jest.mocked(fetchAppDetail).mockResolvedValue({
      appId: 200,
      appTitle: 'Level H5',
      displayAppTitle: 'Level H5',
      developerId: 100,
      developerName: 'Dev',
      uploadLevel: {
        app_id: 200,
        app_title: 'Level H5',
        status: 1,
        form_data: { info: { title: 'Level H5', package_id: 0 } },
      },
    });

    await expect(
      updateAppInfo({ developerId: 100, appId: 200, screenOrientation: 2 }, ctx)
    ).rejects.toThrow(/尚未绑定可修改方向的 H5 商店包体/u);

    expect(fetchAppDetail).toHaveBeenCalledWith(200, ctx, true);
    expect(editAppInfo).not.toHaveBeenCalled();
  });

  test('allows screenOrientation update when an H5 store package is bound and reports review submission', async () => {
    jest.mocked(fetchAppDetail).mockResolvedValue({
      appId: 200,
      appTitle: 'Level H5',
      displayAppTitle: 'Level H5',
      developerId: 100,
      developerName: 'Dev',
      uploadLevel: {
        app_id: 200,
        app_title: 'Level H5',
        status: 1,
        form_data: { info: { title: 'Level H5', package_id: 901, screen_orientation: 1 } },
      },
    });

    const result = await updateAppInfo({ developerId: 100, appId: 200, screenOrientation: 2 }, ctx);

    expect(editAppInfo).toHaveBeenCalledTimes(1);
    expect(selectApp).toHaveBeenCalledWith(100, 200, ctx.projectPath, ctx);
    expect(result).toContain('已更新并提交审核');
    expect(result).toContain('/level/v1/submit');
  });

  test('allows metadata updates without screenOrientation for level games', async () => {
    const result = await updateAppInfo(
      { developerId: 100, appId: 200, description: 'New desc' },
      ctx
    );

    expect(fetchAppDetail).not.toHaveBeenCalled();
    expect(editAppInfo).toHaveBeenCalledTimes(1);
    expect(result).toContain('已更新并提交审核');
  });
});
