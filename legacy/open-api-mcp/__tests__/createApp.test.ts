import { jest } from '@jest/globals';
import type { ResolvedContext } from '../core/types/context.js';
import * as appApi from '../features/app/api.js';
import { createApp, selectApp as selectAppHandler } from '../features/app/handlers.js';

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

  test('rejects blank or whitespace appType before making network calls', async () => {
    const createSpy = jest.spyOn(appApi, 'createAppForDeveloper');

    await expect(
      createApp(
        {
          developerId: 88,
          appName: '测试',
          genre: 'casual',
          appType: '   ',
        },
        fakeCtx
      )
    ).rejects.toThrow('appType 仅支持 "game" 或 "app"');

    expect(createSpy).not.toHaveBeenCalled();
  });

  test('recovers app_type="app" from /level/v1/non-level-list when switching back via selectApp', async () => {
    const { HttpClient } = await import('../core/network/httpClient.js');
    const cacheMod = await import('../core/utils/cache.js');
    const isolationKey = `/tmp/test-switch-app-${Date.now()}`;
    const switchCtx = {
      projectPath: isolationKey,
      getCacheIsolationKey: () => isolationKey,
      getTokenStatus: () => ({ hasMacToken: true }),
    } as unknown as ResolvedContext;

    const getSpy = jest.spyOn(HttpClient.prototype, 'get').mockImplementation(async (path) => {
      if (path === '/level/v1/latest') {
        return {
          level: {
            id: 1,
            app_id: 3001,
            app_title: '实用工具',
            developer_id: 88,
            developer_name: 'Dev88',
            miniapp_id: 'mini-3001',
            version: '1.0.0',
            status: 1,
            data: { title: '实用工具' },
          },
        } as never;
      }
      if (path === '/level/v1/non-level-list') {
        return {
          list: [
            {
              developer_id: 88,
              developer_name: 'Dev88',
              apps: [{ app_id: 3001, app_title: '实用工具', app_type: 'app' }],
            },
          ],
        } as never;
      }
      throw new Error(`Unexpected path: ${path}`);
    });

    cacheMod.mutateAppCache(isolationKey, () => ({
      developer_id: 88,
      app_id: 9999,
      app_title: '另一个游戏',
      app_type: 'game',
      updated_at: Date.now(),
    }));

    const output = await selectAppHandler({ developer_id: 88, app_id: 3001 }, switchCtx);
    expect(output).toContain('已选择应用');
    expect(cacheMod.readAppCache(isolationKey)?.app_type).toBe('app');
    expect(getSpy).toHaveBeenCalledWith('/level/v1/non-level-list');
    cacheMod.clearAppCache(isolationKey);
  });
});
