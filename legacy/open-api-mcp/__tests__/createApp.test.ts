import { jest } from '@jest/globals';
import type { ResolvedContext } from '../core/types/context.js';
import * as appApi from '../features/app/api.js';
import { createApp } from '../features/app/handlers.js';

describe('create_app appType support', () => {
  const fakeCtx = {
    projectPath: '/tmp/test-project',
    getCacheIsolationKey: () => '/tmp/test-project',
    getTokenStatus: () => ({ hasMacToken: true }),
  } as unknown as ResolvedContext;

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('forwards appType="app" to createAppForDeveloper and renders non-game app badge', async () => {
    const createSpy = jest.spyOn(appApi, 'createAppForDeveloper').mockResolvedValue({
      app_id: 3001,
      app_title: '实用工具',
      display_app_title: '实用工具',
      app_type: 'app',
    });
    const selectSpy = jest.spyOn(appApi, 'selectApp').mockResolvedValue({
      developer_id: 88,
      app_id: 3001,
      app_title: '实用工具',
      app_type: 'app',
    });

    const output = await createApp(
      {
        developerId: 88,
        appName: '实用工具',
        genre: 'casual',
        appType: 'app',
      },
      fakeCtx
    );

    expect(createSpy).toHaveBeenCalledWith(88, '实用工具', 'casual', fakeCtx, 'app');
    expect(selectSpy).toHaveBeenCalledWith(88, 3001, '/tmp/test-project', fakeCtx, 'app');
    expect(output).toContain('创建非游戏应用 [应用]成功');
    expect(output).toContain('应用形态：应用 (app)');
  });

  test('omits appType when not provided and defaults output to game', async () => {
    const createSpy = jest.spyOn(appApi, 'createAppForDeveloper').mockResolvedValue({
      app_id: 3002,
      app_title: '休闲小游戏',
      display_app_title: '休闲小游戏',
    });
    jest.spyOn(appApi, 'selectApp').mockResolvedValue({
      developer_id: 88,
      app_id: 3002,
      app_title: '休闲小游戏',
    });

    const output = await createApp(
      {
        developerId: 88,
        appName: '休闲小游戏',
        genre: 'casual',
      },
      fakeCtx
    );

    expect(createSpy).toHaveBeenCalledWith(88, '休闲小游戏', 'casual', fakeCtx, undefined);
    expect(output).toContain('创建应用成功');
    expect(output).toContain('应用形态：游戏 (game)');
  });

  test('rejects unsupported appType before making network calls', async () => {
    const createSpy = jest.spyOn(appApi, 'createAppForDeveloper');

    await expect(
      createApp(
        {
          developerId: 88,
          appName: '测试',
          genre: 'casual',
          appType: 'utility',
        },
        fakeCtx
      )
    ).rejects.toThrow('appType 仅支持 "game" 或 "app"');

    expect(createSpy).not.toHaveBeenCalled();
  });
});
