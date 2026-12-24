/**
 * Application Management Handlers
 * Handles developer and app selection operations
 */

import type { ResolvedContext } from '../../core/types/context.js';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  getAllDevelopersAndApps,
  selectApp as selectAppApi,
  fetchNonLevelAppType,
  createDeveloper,
  createAppForDeveloper,
  editAppInfo as editAppInfoApi,
  fetchAppDetail,
  getAppStatus as getAppStatusApi,
  uploadImage as uploadImageApi,
  AppStatus,
  ReviewStatus,
  type AppType,
} from './api.js';
import { resolvePathSafe } from '../../core/utils/pathResolver.js';
import { clearAppCache } from '../../core/utils/cache.js';
import { clearToken, saveToken } from '../../core/auth/tokenStorage.js';
import { EnvConfig } from '../../core/utils/env.js';
import {
  requestDeviceCode,
  generateAuthUrl,
  pollForToken,
  generateQRCodeBase64,
} from '../../core/auth/oauth.js';
import { oauthState } from '../../core/auth/oauthState.js';
import { isUsingNativeSigner, getSignerStatus } from '../../core/network/nativeSigner.js';

// Messages for App operations
const MESSAGES = {
  SELECT_DEVELOPER_FOR_CREATE: (developers: any[]) => {
    let msg = `⚠️ **需要选择开发者身份**\n\n`;
    msg += `您有多个开发者身份，请在 create_app 工具的 parameters 中指定 \`developerId\`。\n\n`;
    msg += `**可用的开发者身份：**\n`;
    developers.forEach((dev) => {
      msg += `- ${dev.developer_name} (ID: ${dev.developer_id})\n`;
    });
    return msg;
  },
  DEVELOPER_ID_NOT_EXISTS: `❌ **找不到开发者身份**\n\n请先使用 \`create_developer\` 创建开发者身份，或使用 \`list_developers_and_apps\` 查看现有身份。`,
  CREATE_DEVELOPER_FAILED: `❌ **创建开发者身份失败**`,
  CREATE_GAME_SUCCESS: (
    devId: number,
    appId: number,
    name: string,
    displayName: string,
    appType?: AppType
  ) =>
    `✅ **创建${appType === 'app' ? '非游戏应用 [应用]' : '应用'}成功！**\n\n` +
    `应用名称：${name}\n` +
    `显示名称：${displayName}\n` +
    `应用形态：${appType === 'app' ? '应用 (app)' : '游戏 (game)'}\n` +
    `App ID：${appId}\n` +
    `Developer ID：${devId}\n\n` +
    `✅ **已自动选中此应用**，可以直接进行后续操作（如上传游戏、创建排行榜等）。`,
  CREATE_GAME_FAILED: `❌ **创建应用失败**`,
  EDIT_GAME_INFO_CONFIRMATION: `⚠️ **参数缺失**\n\n请提供 developerId 和 appId 以更新应用信息。`,
  EDIT_GAME_INFO_SUCCESS: `✅ **更新应用信息成功！**`,
};

function formatRawJson(data: unknown): string {
  return JSON.stringify(data, null, 2);
}

const APP_LIST_DEFAULT_TEXT_LIMIT = 40;
const APP_LIST_MAX_TEXT_LIMIT = 100;

type AppListFormatOptions = {
  limit?: number;
  offset?: number;
};

function normalizeAppListLimit(limit?: number): number {
  if (!Number.isFinite(limit) || limit === undefined) {
    return APP_LIST_DEFAULT_TEXT_LIMIT;
  }
  return Math.min(Math.max(Math.trunc(limit), 1), APP_LIST_MAX_TEXT_LIMIT);
}

function normalizeAppListOffset(offset?: number): number {
  if (!Number.isFinite(offset) || offset === undefined) {
    return 0;
  }
  return Math.max(Math.trunc(offset), 0);
}

export function formatDevelopersAndApps(
  result: {
    list?: Array<{
      developer_id: number;
      developer_name: string;
      apps?: Array<{
        app_id: number;
        app_title: string;
        is_level?: boolean;
        miniapp_id?: string;
        category?: string;
        is_published?: boolean;
        app_type?: AppType;
      }>;
    }>;
  },
  options: AppListFormatOptions = {}
): string {
  if (!result.list || result.list.length === 0) {
    return `📋 暂无开发者或应用\n\n您还没有创建任何开发者账号或应用。请先在 TapTap 开放平台创建应用。`;
  }

  const limit = normalizeAppListLimit(options.limit);
  const offset = normalizeAppListOffset(options.offset);
  const totalApps = result.list.reduce((sum, developer) => sum + (developer.apps?.length || 0), 0);
  let visitedApps = 0;
  let shownApps = 0;
  let firstVisibleSelection: { developerId: number; appId: number } | undefined;
  const nextOffset = Math.min(offset + limit, totalApps);
  const hasNextPage = nextOffset < totalApps;
  let output = `📋 开发者和应用列表\n\n`;
  output += `共 ${result.list.length} 个开发者，${totalApps} 个应用。\n`;
  if (totalApps > limit || offset > 0) {
    output +=
      offset >= totalApps
        ? `当前页无应用。总共 ${totalApps} 个应用，当前 offset=${offset}。\n`
        : offset === 0
          ? `默认展示前 ${limit} 个应用，避免长列表刷屏。\n`
          : `当前展示第 ${offset + 1}-${Math.min(offset + limit, totalApps)} 个应用。\n`;
    output += `显示顺序为接口返回顺序；当前接口未提供最近活跃时间。\n`;
    if (hasNextPage) {
      output += `继续获取更多：再次调用 list_developers_and_apps，参数 offset=${nextOffset}, limit=${limit}。\n`;
    }
    output += `如果目标应用不在预览中，也可以直接提供 app_id 或应用名称关键词。\n`;
  }
  output += `AI 展示建议：如果聊天或客户端宽度足够，可把应用预览整理成两列紧凑布局；每个应用保留序号、App ID、名称和开发者。窄屏保持单列。不要省略 App ID，也不要在用户确认前自动选择应用。\n`;
  output += `\n`;

  for (const [devIndex, developer] of result.list.entries()) {
    if (shownApps >= limit) {
      break;
    }

    const developerAppCount = developer.apps?.length || 0;
    if (developerAppCount > 0 && visitedApps + developerAppCount <= offset) {
      visitedApps += developerAppCount;
      continue;
    }

    output += `**开发者 ${devIndex + 1}: ${developer.developer_name}**\n`;
    output += `- Developer ID: ${developer.developer_id}\n`;

    if (!developer.apps || developer.apps.length === 0) {
      output += `- 暂无应用\n\n`;
      continue;
    }

    output += `- 应用列表:\n`;
    for (const app of developer.apps) {
      if (visitedApps < offset) {
        visitedApps += 1;
        continue;
      }
      if (shownApps >= limit) {
        break;
      }
      const isNonGameApp = !app.is_level && app.app_type === 'app';
      const appKind = app.is_level ? '关卡游戏' : isNonGameApp ? '非关卡应用 [应用]' : '非关卡游戏';
      const appBadge = isNonGameApp ? ' [应用]' : '';
      const globalAppNumber = visitedApps + 1;
      firstVisibleSelection ||= {
        developerId: developer.developer_id,
        appId: app.app_id,
      };
      output += `  ${globalAppNumber}. **${app.app_title}**${appBadge} (App ID: ${app.app_id})\n`;
      output += `     类型: ${appKind}\n`;
      if (app.miniapp_id) {
        output += `     Miniapp ID: ${app.miniapp_id}\n`;
      }
      if (app.category) {
        output += `     类别: ${app.category}\n`;
      }
      if (app.is_published !== undefined) {
        output += `     已发布: ${app.is_published ? '是' : '否'}\n`;
      }
      shownApps += 1;
      visitedApps += 1;
    }
    output += `\n`;
  }

  if (totalApps > limit || offset > 0) {
    output += `本页之后还有 ${Math.max(totalApps - offset - shownApps, 0)} 个应用。\n\n`;
  }

  output += `\n💡 **下一步:**\n`;
  if (firstVisibleSelection) {
    output += `使用 select_app 工具选择要使用的开发者和应用，例如:\n`;
    output += `- developer_id: ${firstVisibleSelection.developerId}\n`;
    output += `- app_id: ${firstVisibleSelection.appId}\n`;
  } else {
    output += `当前页没有可选择的应用，请使用更小的 offset 重新查看列表，或直接提供 app_id/应用名称关键词。\n`;
  }

  return output;
}

/**
 * List all developers and apps for the current user
 */
export async function listDevelopersAndApps(
  args: { limit?: number; offset?: number },
  ctx: ResolvedContext
): Promise<string> {
  try {
    const result = await getAllDevelopersAndApps(ctx);
    return formatDevelopersAndApps(result, args);
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    return `❌ 获取开发者和应用列表失败:\n${errorMsg}`;
  }
}

/**
 * List all developers and apps as raw JSON for agent/plugin consumption.
 */
export async function listDevelopersAndAppsRaw(ctx: ResolvedContext): Promise<string> {
  const result = await getAllDevelopersAndApps(ctx);
  return formatRawJson(result);
}

/**
 * Select a specific developer and app
 */
export async function selectApp(
  args: { developer_id: number; app_id: number },
  ctx: ResolvedContext
): Promise<string> {
  try {
    const recoveredAppType = await fetchNonLevelAppType(args.developer_id, args.app_id, ctx);
    const result = await selectAppApi(
      args.developer_id,
      args.app_id,
      ctx.projectPath,
      ctx,
      recoveredAppType
    );

    let message =
      `✅ 已选择应用!\n\n` +
      `📱 应用信息:\n` +
      `- 开发者: ${result.developer_name} (ID: ${result.developer_id})\n` +
      `- 应用: ${result.app_title} (ID: ${result.app_id})\n`;

    if (result.miniapp_id) {
      message += `- Miniapp ID: ${result.miniapp_id}\n`;
    }

    message +=
      `\n💾 此选择已缓存，后续操作将默认使用此应用。\n\n` +
      `🎮 下一步:\n` +
      `您现在可以继续使用 current-app 社区能力，或按需使用排行榜、H5 上传等工具。`;

    return message;
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    return `❌ 选择应用失败:\n${errorMsg}\n\n请使用 list_developers_and_apps 查看可用的开发者和应用列表。`;
  }
}

/**
 * Select a specific developer and app, returning the cached selection payload as raw JSON.
 */
export async function selectAppRaw(
  args: { developer_id: number; app_id: number },
  ctx: ResolvedContext
): Promise<string> {
  const recoveredAppType = await fetchNonLevelAppType(args.developer_id, args.app_id, ctx);
  const result = await selectAppApi(
    args.developer_id,
    args.app_id,
    ctx.projectPath,
    ctx,
    recoveredAppType
  );
  return formatRawJson(result);
}

/**
 * Get current app information from cache
 */
export async function getCurrentAppInfo(
  ctx: ResolvedContext,
  ignoreCache: boolean = false
): Promise<string> {
  try {
    const { getCachePath } = await import('../../core/utils/cache.js');
    const { ensureAppInfo } = await import('./api.js');
    const cacheKey = ctx.getCacheIsolationKey();

    // ensureAppInfo handles TTL check and refresh
    // Returns null if no app selected, or cached/refreshed data
    const cache = await ensureAppInfo(cacheKey, ctx, ignoreCache);

    // No app selected - guide user to select one
    if (!cache) {
      return `# 当前应用信息

⚠️ **尚未选择应用**

请按以下步骤选择应用：
1. 调用 \`list_developers_and_apps\` 查看可用的开发者和应用
2. 调用 \`select_app\` 选择要使用的应用

选择后再次调用此工具查看应用信息。
`;
    }

    const cachePath = getCachePath(cacheKey);
    const updatedAt = cache.updated_at ? new Date(cache.updated_at).toLocaleString() : '未知';
    const isStale = !!cache.is_stale;

    // Format Level Info (Online version)
    let levelInfo = '';
    if (cache.level) {
      const levelData = cache.level.data;
      levelInfo = `
### 🟢 线上版本
- **版本号**: ${cache.level.version || '未知'}
- **状态**: ${cache.level.status}
- **显示名称**: ${levelData?.title || cache.level.app_title || '未知'}
- **描述**: ${levelData?.description || '无'}
- **分类**: ${levelData?.category || '未设置'}`;
    } else {
      levelInfo = `
### 🟢 线上版本
_暂无线上版本_`;
    }

    // Format Upload Level Info (Draft/Audit version)
    let uploadInfo = '';
    if (cache.upload_level) {
      const formInfo = cache.upload_level.form_data?.info;
      uploadInfo = `
### 🟡 草稿/审核版本
- **版本号**: ${cache.upload_level.version || '未知'}
- **状态**: ${cache.upload_level.status}
- **显示名称**: ${formInfo?.title || cache.upload_level.app_title || '未知'}
- **描述**: ${formInfo?.description || '无'}
- **分类**: ${formInfo?.category || '未设置'}`;
    } else {
      uploadInfo = `
### 🟡 草稿/审核版本
_暂无草稿版本_`;
    }

    const info = `# 当前应用信息

## 📱 已选择的应用

- **开发者 ID**: \`${cache.developer_id}\`
- **开发者名称**: ${cache.developer_name || '_未知_'}
- **应用 ID**: \`${cache.app_id}\`
- **应用名称**: ${cache.app_title || '_未知_'}${cache.app_type === 'app' ? ' [应用]' : ''}
- **小程序 ID**: \`${cache.miniapp_id || '不可用'}\`${cache.app_type ? `\n- **应用形态**: \`${cache.app_type === 'app' ? '应用 (app)' : '游戏 (game)'}\`` : ''}

## 📦 版本信息
${levelInfo}
${uploadInfo}

## 💾 缓存状态

- **最后更新**: ${updatedAt}
- **数据来源**: ${ignoreCache ? '实时服务器 (强制刷新)' : '本地缓存'}${isStale ? ' ⚠️ (数据已陈旧 - 刷新失败)' : ''}
- **缓存位置**: \`${cachePath}\`

## 💡 下一步操作

- 当前游戏 DC 能力：\`get_current_app_store_overview\` / \`get_current_app_review_overview\` / \`get_current_app_community_overview\`
- 当前游戏详情能力：\`get_current_app_store_snapshot\` / \`get_current_app_forum_contents\` / \`get_current_app_reviews\`
- 查看排行榜：\`list_leaderboards\`
- 创建排行榜：\`create_leaderboard\`
- 查看应用状态：\`get_app_status\`
- 切换应用：\`select_app\`
`;

    return info;
  } catch (error) {
    return `# 当前应用信息

❌ **加载应用信息失败**

${error instanceof Error ? error.message : String(error)}

请使用 \`check_environment\` 工具验证您的配置。
`;
  }
}

/**
 * Get current app information as raw JSON.
 */
export async function getCurrentAppInfoRaw(
  ctx: ResolvedContext,
  ignoreCache: boolean = false
): Promise<string> {
  const { getCachePath } = await import('../../core/utils/cache.js');
  const { ensureAppInfo } = await import('./api.js');
  const cacheKey = ctx.getCacheIsolationKey();

  const cache = await ensureAppInfo(cacheKey, ctx, ignoreCache);

  if (!cache) {
    return formatRawJson({
      selected: false,
      ignore_cache: ignoreCache,
      next_steps: ['list_developers_and_apps', 'select_app'],
    });
  }

  return formatRawJson({
    selected: true,
    ignore_cache: ignoreCache,
    cache_path: getCachePath(cacheKey),
    cache,
  });
}

/**
 * Start OAuth authorization
 */
export async function startOAuthAuthorization(ctx: ResolvedContext): Promise<string> {
  // Use shared authentication check logic
  const { hasMacToken } = ctx.getTokenStatus();

  if (hasMacToken) {
    return (
      '✅ 已经完成授权\n\n' +
      `当前已有有效的 MAC Token，可以直接使用所有功能。\n\n` +
      '💡 如需切换账号，请先使用 clear_auth_data 工具清除现有授权。'
    );
  }

  try {
    const environment = EnvConfig.environment;
    const deviceCodeData = await requestDeviceCode(environment);
    const authUrl = generateAuthUrl(deviceCodeData.qrcode_url, environment);

    // 保存状态，供 completion 使用
    oauthState.setPendingState({
      deviceCode: deviceCodeData.device_code,
      environment,
    });

    // 二维码应该直接使用 qrcode_url（API 返回的原始 URL），而不是经过 generateAuthUrl 处理的 URL
    // generateAuthUrl 生成的 URL 用于在浏览器中打开，但二维码应该直接使用 qrcode_url
    const qrCodeUrl = deviceCodeData.qrcode_url;

    // 生成 base64 编码的二维码图片
    const qrCodeBase64 = await generateQRCodeBase64(qrCodeUrl);
    const hasQRImage = !!(qrCodeBase64 && qrCodeBase64.length > 0);

    if (hasQRImage) {
      // 使用 JSON 格式返回，包含 base64 二维码和其他信息
      const resultObj = {
        qrcode: qrCodeBase64, // base64 编码的二维码图片（PNG 格式），内容为 qrcode_url
        authUrl: authUrl, // 授权链接（用于浏览器打开）
        message: `🔐 TapTap 授权登录\n\n请选择以下任一方式完成授权：\n\n方式一：扫描返回的二维码\n📱 使用 TapTap App 直接扫描下方二维码图片\n\n方式二：打开链接后扫描链接展示的二维码\n🔗 [点击打开授权页面](${authUrl})，然后在页面中扫描二维码\n\n📝 操作步骤\n1. 打开 TapTap App\n2. 选择方式一（扫描下方二维码）或方式二（打开链接后扫描链接展示的二维码）\n3. 在 TapTap App 中点击授权按钮\n4. 授权完成后，调用 complete_oauth_authorization 工具完成授权\n\n💡 提示：授权链接有效期为 2 分钟，过期后需要重新获取`,
      };
      // 使用特殊标记格式，供 server.ts 解析
      return `__QR_CODE_JSON__${JSON.stringify(resultObj)}__END_QR_CODE_JSON__`;
    } else {
      // 如果没有图片，只提供链接
      return (
        '🔐 TapTap 授权登录\n\n' +
        '请按以下步骤完成授权：\n\n' +
        `1️⃣ 打开授权链接：\n   ${authUrl}\n\n` +
        '2️⃣ 使用 TapTap App 扫描二维码\n\n' +
        '3️⃣ 授权成功后，调用 complete_oauth_authorization 工具完成授权\n\n' +
        '💡 提示：授权链接有效期为 2 分钟，过期后需要重新获取'
      );
    }
  } catch (error) {
    return (
      `❌ 获取授权链接失败: ${error instanceof Error ? error.message : String(error)}\n\n` +
      '请稍后重试或联系技术支持。'
    );
  }
}

/**
 * Start OAuth authorization and return raw structured payload.
 */
export async function startOAuthAuthorizationRaw(ctx: ResolvedContext): Promise<string> {
  const { hasMacToken } = ctx.getTokenStatus();

  if (hasMacToken) {
    return formatRawJson({
      authorized: true,
      already_authorized: true,
      environment: EnvConfig.environment,
    });
  }

  const environment = EnvConfig.environment;
  const deviceCodeData = await requestDeviceCode(environment);
  const authUrl = generateAuthUrl(deviceCodeData.qrcode_url, environment);

  oauthState.setPendingState({
    deviceCode: deviceCodeData.device_code,
    environment,
  });

  return formatRawJson({
    authorized: false,
    environment,
    device_code: deviceCodeData.device_code,
    qrcode_url: deviceCodeData.qrcode_url,
    auth_url: authUrl,
    expires_in: deviceCodeData.expires_in,
    interval: deviceCodeData.interval,
  });
}

/**
 * Complete OAuth authorization
 */
export async function completeOAuthAuthorization(
  _args: Record<string, never>,
  ctx: ResolvedContext
): Promise<string> {
  const pendingState = oauthState.getPendingState();

  if (!pendingState) {
    return '❌ 未找到待完成的授权\n\n' + '请先使用 start_oauth_authorization 工具获取授权链接。';
  }

  try {
    const macToken = await pollForToken(pendingState.deviceCode, pendingState.environment);

    // ✅ 获取用户和项目标识（用于隔离存储）
    const userId = ctx.userId;
    const projectId = ctx.projectId;

    // ✅ 保存到用户隔离的目录
    saveToken(macToken, {
      environment: pendingState.environment,
      userId,
      projectId,
    });

    // ✅ 不再设置全局 token，已通过用户隔离的文件存储

    // 清除状态
    oauthState.clearPendingState();

    // ✅ 对 AI Agent 返回简洁的成功消息（技术细节对 AI 透明）
    return (
      '✅ 授权完成！\n\n' +
      'Token 已成功保存，现在可以使用所有需要认证的功能了。\n\n' +
      '请重新执行之前失败的操作。'
    );
  } catch (error) {
    return (
      `❌ 授权失败: ${error instanceof Error ? error.message : String(error)}\n\n` +
      '请确认：\n' +
      '1. 已在浏览器中打开授权链接\n' +
      '2. 已使用 TapTap App 扫码授权\n' +
      '3. 授权页面显示成功\n\n' +
      '如果仍然失败，请使用 start_oauth_authorization 工具获取新的授权链接。'
    );
  }
}

/**
 * Complete OAuth authorization and return raw structured payload.
 */
export async function completeOAuthAuthorizationRaw(
  _args: Record<string, never>,
  ctx: ResolvedContext
): Promise<string> {
  const pendingState = oauthState.getPendingState();

  if (!pendingState) {
    return formatRawJson({
      authorized: false,
      error: 'NO_PENDING_AUTH',
      message: 'No pending authorization. Call start_oauth_authorization_raw first.',
    });
  }

  const macToken = await pollForToken(pendingState.deviceCode, pendingState.environment);

  saveToken(macToken, {
    environment: pendingState.environment,
    userId: ctx.userId,
    projectId: ctx.projectId,
  });

  oauthState.clearPendingState();

  return formatRawJson({
    authorized: true,
    environment: pendingState.environment,
    token_type: macToken.token_type,
    mac_algorithm: macToken.mac_algorithm,
    kid: macToken.kid,
  });
}

/**
 * Clear authentication data and app cache
 */
export async function clearAuthData(
  args: { clear_token?: boolean; clear_cache?: boolean },
  ctx: ResolvedContext
): Promise<string> {
  const clearTokenFlag = args.clear_token !== false; // Default true
  const clearCacheFlag = args.clear_cache !== false; // Default true

  let message = `🗑️ 清理认证数据\n\n`;
  const clearedItems: string[] = [];

  // Clear OAuth token file
  if (clearTokenFlag) {
    try {
      // ✅ 获取用户和项目标识
      const userId = ctx.userId;
      const projectId = ctx.projectId;

      // 清除用户隔离的 token 文件
      clearToken(userId, projectId);

      // ✅ 不再清除全局 token，用户隔离文件已清除

      clearedItems.push('✅ OAuth Token 文件已清除');
    } catch (error) {
      clearedItems.push(
        `⚠️ OAuth Token 清除失败: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  // Clear app cache
  if (clearCacheFlag) {
    try {
      clearAppCache(ctx.getCacheIsolationKey());
      clearedItems.push('✅ 应用选择缓存已清除');
    } catch (error) {
      clearedItems.push(
        `⚠️ 缓存清除失败: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  message += clearedItems.join('\n');
  message += `\n\n📋 下一步：\n`;
  message += `1. 调用需要认证的工具（如 list_developers_and_apps）\n`;
  message += `2. 系统会自动生成新的授权链接\n`;
  message += `3. 使用 TapTap App 扫码授权\n`;
  message += `4. 调用 complete_oauth_authorization 完成授权`;

  return message;
}

/**
 * Clear auth data and app cache, returning raw structured payload.
 */
export async function clearAuthDataRaw(
  args: { clear_token?: boolean; clear_cache?: boolean },
  ctx: ResolvedContext
): Promise<string> {
  const clearTokenFlag = args.clear_token !== false;
  const clearCacheFlag = args.clear_cache !== false;
  const cleared: string[] = [];

  if (clearTokenFlag) {
    clearToken(ctx.userId, ctx.projectId);
    cleared.push('token');
  }

  if (clearCacheFlag) {
    clearAppCache(ctx.getCacheIsolationKey());
    cleared.push('cache');
  }

  return formatRawJson({
    ok: true,
    cleared,
    clear_token: clearTokenFlag,
    clear_cache: clearCacheFlag,
  });
}

/**
 * Check environment configuration and authentication status
 */
export async function checkEnvironment(ctx: ResolvedContext): Promise<string> {
  // Check MAC Token status and source
  const { hasMacToken } = ctx.getTokenStatus();

  // Get signer status
  const signerStatus = await getSignerStatus();
  const usingNative = isUsingNativeSigner();

  // Format MAC Token status
  const macTokenStatus = hasMacToken ? '✅ 已配置' : '❌ 未配置';

  // Build environment info
  let envResult = '';

  // 显示签名器配置（区分 Native Signer 和环境变量两种模式）
  envResult += '📦 签名器配置:\n';
  if (usingNative) {
    envResult += `   Mode: Native Signer (v${signerStatus.version})\n`;
    envResult += '   Client ID: ✅ 嵌入二进制\n';
    envResult += '   Client Secret: ✅ 受保护\n';
  } else {
    envResult += '   Mode: 环境变量\n';
    envResult += `   Client ID: ${EnvConfig.clientId ? '✅ 已配置' : '❌ 未配置'}\n`;
    envResult += `   Client Secret: ${EnvConfig.clientSecret ? '✅ 已配置' : '❌ 未配置'}\n`;
  }

  // 显示认证状态
  envResult += '\n🔐 认证状态:\n';
  envResult += `   MAC Token: ${macTokenStatus}\n`;

  // 显示环境配置
  envResult += '\n🌍 环境配置:\n';
  envResult += `   TAPTAP_MCP_ENV: ${EnvConfig.environment} (${EnvConfig.endpoints.apiBaseUrl})\n`;

  // 显示目录配置
  envResult += '\n📂 目录配置:\n';
  envResult += `   WORKSPACE_ROOT: ${EnvConfig.workspaceRoot}\n`;
  envResult += `   CACHE_DIR: ${EnvConfig.cacheDir}\n`;
  envResult += `   TEMP_DIR: ${EnvConfig.tempDir}\n`;
  envResult += `   LOG_ROOT: ${EnvConfig.logRoot}\n`;

  let statusMessage = '';
  if (hasMacToken) {
    statusMessage = '\n✅ 认证配置完整，可以使用所有功能';
  } else {
    statusMessage =
      '\n⚠️  MAC Token 未配置\n' +
      '   📖 文档功能可用（Resources, Prompts, 搜索等）\n' +
      '   🔐 管理功能需要授权（创建排行榜、列表等）\n\n' +
      '💡 如需授权，请使用 start_oauth_authorization 工具获取授权链接';
  }

  if (EnvConfig.environment === 'rnd' && (!EnvConfig.clientId || !EnvConfig.clientSecret)) {
    statusMessage +=
      '\n\n⚠️  当前是 RND 环境，但 Client ID / Client Secret 未完整配置。\n' +
      '💡 请调用 get_environment_switch_guide 工具查看 RND MCP 配置示例。';
  }

  return `🔧 环境配置检查结果:\n\n${envResult}${statusMessage}`;
}

/**
 * Explain how to switch MCP environment from client configuration.
 */
export async function getEnvironmentSwitchGuide(args: {
  target_environment?: 'rnd' | 'production';
  package_tag?: string;
}): Promise<string> {
  const targetEnv = args.target_environment || 'rnd';
  const packageName = args.package_tag
    ? `@taptap/instant-games-open-mcp@${args.package_tag}`
    : '@taptap/instant-games-open-mcp';
  const isRnd = targetEnv === 'rnd';
  const envBlock = isRnd
    ? `{
        "TAPTAP_MCP_ENV": "rnd",
        "TAPTAP_MCP_CLIENT_ID": "your_rnd_client_id",
        "TAPTAP_MCP_CLIENT_SECRET": "your_rnd_client_secret",
        "TAPTAP_MCP_WORKSPACE_ROOT": "\${workspaceFolder}"
      }`
    : `{
        "TAPTAP_MCP_ENV": "production",
        "TAPTAP_MCP_WORKSPACE_ROOT": "\${workspaceFolder}"
      }`;

  const configSnippet = `{
  "mcpServers": {
    "taptap-minigame": {
      "command": "npx",
      "args": ["-y", "${packageName}"],
      "env": ${envBlock}
    }
  }
}`;

  let output = `🌍 TapTap MCP 环境切换指南\n\n`;
  output += `目标环境：${targetEnv}\n`;
  output += `当前运行环境：${EnvConfig.environment} (${EnvConfig.endpoints.apiBaseUrl})\n\n`;

  output += `## 需要改哪里\n\n`;
  output +=
    '把下面配置写到 MCP 客户端的 server 配置里，也就是和 `command` / `args` 同一级的 `env` 字段。\n';
  output +=
    '常见位置：项目根目录 `.mcp.json`、Cursor/VS Code 的 MCP 配置、Claude Desktop 配置。\n\n';

  output += `## 配置示例\n\n`;
  output += '```json\n';
  output += `${configSnippet}\n`;
  output += '```\n\n';

  output += `## AI Agent 操作步骤\n\n`;
  output += '1. 先读取现有 MCP 配置文件，保留其他 `mcpServers` 配置。\n';
  output += '2. 找到 TapTap MCP server 条目，只更新它的 `env` 字段。\n';
  output += '3. 如果没有 TapTap MCP server 条目，按上面的示例新增一个。\n';
  output += '4. 提醒用户重启 MCP 客户端或刷新 MCP server，会话中的运行环境不会原地热切换。\n';
  output += '5. 重启后调用 `check_environment` 验证 `TAPTAP_MCP_ENV` 是否已生效。\n\n';

  if (isRnd) {
    output += `## RND 注意事项\n\n`;
    output += '- RND 环境强制使用环境变量签名，不走 production native signer。\n';
    output +=
      '- `TAPTAP_MCP_CLIENT_ID` / `TAPTAP_MCP_CLIENT_SECRET` 是 RND 客户端凭证，不是用户账号密码。\n';
    output +=
      '- `TAPTAP_MCP_CLIENT_SECRET` 属于敏感信息，只能放在受控的本地 MCP 配置或安全环境变量里，不要提交到仓库。\n';
    output +=
      '- 如果使用 beta 预览包，可以把 `args` 改为 `["-y", "@taptap/instant-games-open-mcp@beta"]`。\n';
  } else {
    output += `## Production 注意事项\n\n`;
    output +=
      '- 正式 npm 包通常包含 production native signer，因此一般不需要配置 Client ID / Client Secret。\n';
    output +=
      '- 如果显式配置了 `TAPTAP_MCP_CLIENT_ID` / `TAPTAP_MCP_CLIENT_SECRET`，会优先使用环境变量模式。\n';
  }

  return output;
}

/**
 * Check environment and auth status as raw JSON.
 */
export async function checkEnvironmentRaw(ctx: ResolvedContext): Promise<string> {
  const { hasMacToken } = ctx.getTokenStatus();
  const signerStatus = await getSignerStatus();
  const usingNative = isUsingNativeSigner();

  return formatRawJson({
    signer: {
      mode: usingNative ? 'native' : 'env',
      version: signerStatus.version,
      client_id_embedded: usingNative,
      client_secret_embedded: usingNative,
      env_client_id_configured: !!EnvConfig.clientId,
      env_client_secret_configured: !!EnvConfig.clientSecret,
    },
    auth: {
      has_mac_token: hasMacToken,
    },
    environment: {
      name: EnvConfig.environment,
      api_base_url: EnvConfig.endpoints.apiBaseUrl,
    },
    directories: {
      workspace_root: EnvConfig.workspaceRoot,
      cache_dir: EnvConfig.cacheDir,
      temp_dir: EnvConfig.tempDir,
      log_root: EnvConfig.logRoot,
    },
  });
}

/**
 * Create a new app (General version)
 *
 * 设计说明：
 * - 成功创建后自动调用 selectAppApi 选中新应用
 * - 用户无需手动调用 select_app
 */
export async function createApp(
  args: {
    developerId?: number;
    appName?: string;
    genre?: string;
    appType?: string;
  },
  ctx: ResolvedContext
): Promise<string> {
  let normalizedAppType: AppType | undefined;
  if (args.appType !== undefined) {
    const trimmed = String(args.appType).trim();
    if (trimmed === 'game' || trimmed === 'app') {
      normalizedAppType = trimmed;
    } else {
      throw new Error('appType 仅支持 "game" 或 "app"');
    }
  }

  let developerId = args.developerId;

  if (!developerId) {
    const response = await getAllDevelopersAndApps(ctx);
    const results = response.list;

    // 开发者身份信息存在
    if (results && results.length > 0) {
      // 只有一个开发者身份，直接选择
      if (results.length === 1) {
        developerId = results[0].developer_id;
      } else {
        return MESSAGES.SELECT_DEVELOPER_FOR_CREATE(results);
      }
    } else {
      // 开发者身份信息不存在，创建开发者身份
      const createDevResult = await createDeveloper(ctx);
      if (createDevResult && createDevResult.developer_id) {
        developerId = createDevResult.developer_id;
      }
    }
  }

  // 确定开发者身份 id, 创建游戏
  if (!developerId) {
    return MESSAGES.DEVELOPER_ID_NOT_EXISTS;
  }

  const results = await createAppForDeveloper(
    developerId,
    args.appName,
    args.genre,
    ctx,
    normalizedAppType
  );
  if (results && results.app_id) {
    const resolvedAppType: AppType | undefined = results.app_type ?? normalizedAppType;
    // ✅ 自动选中新创建的应用（写入缓存）
    try {
      await selectAppApi(developerId, results.app_id, ctx.projectPath, ctx, resolvedAppType);
    } catch (selectError) {
      console.warn('Failed to auto-select newly created app:', selectError);
      // 即使选中失败，也返回成功消息（用户可以手动选择）
    }

    return MESSAGES.CREATE_GAME_SUCCESS(
      developerId,
      results.app_id,
      results.app_title,
      results.display_app_title,
      resolvedAppType
    );
  } else {
    return MESSAGES.CREATE_GAME_FAILED;
  }
}

/**
 * Update app information (General version)
 */
export async function updateAppInfo(
  args: {
    developerId?: number;
    appId?: number;
    appName?: string;
    genre?: string;
    description?: string;
    chattingLabel?: string;
    chattingNumber?: string;
    screenOrientation?: number;
    icon?: string;
    banner?: string;
    screenshots?: string[];
    trialNote?: string;
  },
  ctx: ResolvedContext
): Promise<string> {
  if (!args.developerId || !args.appId) {
    return MESSAGES.EDIT_GAME_INFO_CONFIRMATION;
  }

  if (
    args.screenOrientation !== undefined &&
    args.screenOrientation !== 1 &&
    args.screenOrientation !== 2
  ) {
    throw new Error('screenOrientation 仅支持 1（竖屏）或 2（横屏）');
  }

  const developerList = await getAllDevelopersAndApps(ctx);
  const matchedApp = developerList?.list
    ?.flatMap((dev) => dev.apps || [])
    .find((app) => app.app_id === args.appId);
  if (matchedApp?.is_level === false) {
    throw new Error(
      '非关卡游戏不支持通过 `update_app_info`（/level/v1/submit）提交商店审核或修改屏幕方向；请前往 TapTap 开发者中心或使用 TapTap CLI（`npm i -g @taptap/cli`）管理版本与横竖屏设置。'
    );
  }

  if (args.screenOrientation !== undefined) {
    const detail = await fetchAppDetail(args.appId, ctx, true);
    const boundPackageId =
      detail?.uploadLevel?.form_data?.info?.package_id || detail?.level?.data?.package_id || 0;
    if (!boundPackageId) {
      throw new Error(
        '当前应用尚未绑定可修改方向的 H5 商店包体，不能通过 `update_app_info` 单独修改屏幕方向；请携带包体通过发布流程提交，或前往 TapTap 开发者中心 / TapTap CLI（`npm i -g @taptap/cli`）管理版本与横竖屏设置。'
      );
    }
  }

  try {
    const result = await editAppInfoApi(
      args.appId,
      args.developerId,
      undefined, // package_id
      args.appName,
      args.genre,
      args.description,
      args.chattingLabel,
      args.chattingNumber,
      args.screenOrientation,
      args.icon,
      args.banner,
      args.screenshots,
      args.trialNote,
      ctx
    );

    // Refresh App Cache immediately after successful update
    try {
      await selectAppApi(args.developerId, args.appId, ctx.projectPath, ctx);
    } catch (refreshError) {
      console.warn('Failed to refresh app cache after update:', refreshError);
    }

    return `# 应用信息已更新并提交审核

> 注意：\`update_app_info\` 会通过 \`/level/v1/submit\` 提交一次商店审核。

## 📱 更新后信息

- **显示名称**: ${result.display_app_title || args.appName || '未修改'}
- **应用标题**: ${result.app_title || '未修改'}

## 🔗 下一步

您可以使用 \`get_current_app_info\` 或 \`get_app_status\` 查看最新的应用详情与审核状态。
`;
  } catch (error) {
    if (error instanceof Error) {
      throw new Error(`Failed to update app info: ${error.message}`);
    }
    throw new Error(`Failed to update app info: ${String(error)}`);
  }
}

/**
 * Get app status (app_status and review_status)
 * Always fetches fresh data from API for real-time accuracy.
 * @see https://agent.api.xdrnd.cn/_docs#/level/get_level_v1_status
 */
export async function getAppStatus(
  appId: number,
  ctx: ResolvedContext,
  _ignoreCache: boolean = false // Kept for API compatibility, but always fetches fresh
): Promise<string> {
  // Always fetch fresh status data for real-time accuracy
  const resultData = await getAppStatusApi(appId, ctx);

  // 使用枚举映射状态文本
  const appStatusMap: Record<number, string> = {
    [AppStatus.Offline]: '未上线',
    [AppStatus.Online]: '已上线',
  };
  const appStatusText = appStatusMap[resultData.app_status] ?? '未知状态';

  const reviewStatusMap: Record<number, string> = {
    [ReviewStatus.Unpublished]: '未发布',
    [ReviewStatus.UnderReview]: '审核中',
    [ReviewStatus.Rejected]: '审核失败',
    [ReviewStatus.Published]: '已上线',
  };
  const reviewStatusText = reviewStatusMap[resultData.review_status] ?? '未知状态';

  return (
    `📋 应用状态查询结果\n\n` +
    `🎮 关卡游戏状态：${appStatusText} (${resultData.app_status})\n` +
    `   - ${AppStatus.Offline}: 未上线\n` +
    `   - ${AppStatus.Online}: 已上线\n\n` +
    `📝 审核状态：${reviewStatusText} (${resultData.review_status})\n` +
    `   - ${ReviewStatus.Unpublished}: 未发布\n` +
    `   - ${ReviewStatus.UnderReview}: 审核中\n` +
    `   - ${ReviewStatus.Rejected}: 审核失败\n` +
    `   - ${ReviewStatus.Published}: 已上线\n\n` +
    `⏱️ 数据来源：实时获取`
  );
}

/**
 * Upload image to TapTap server
 * Accepts either a local file path or base64 encoded image data
 */
export async function uploadImage(
  args: {
    filePath?: string;
    base64Data?: string;
    filename?: string;
  },
  ctx: ResolvedContext
): Promise<string> {
  let imageBuffer: Buffer;
  let filename: string;

  if (args.filePath) {
    // Handle local file path
    const pathResult = resolvePathSafe(args.filePath, ctx, {
      allowEmpty: false,
      checkExists: true,
    });

    if (!pathResult.success) {
      throw new Error(pathResult.error!.userMessage);
    }

    const resolvedPath = pathResult.resolvedPath!;

    // Check if file exists and is a file (not directory)
    const stat = fs.statSync(resolvedPath);
    if (!stat.isFile()) {
      throw new Error(`路径 "${args.filePath}" 不是一个文件`);
    }

    // Read file
    imageBuffer = fs.readFileSync(resolvedPath);
    filename = args.filename || path.basename(resolvedPath);
  } else if (args.base64Data) {
    // Handle base64 data
    // Remove data URL prefix if present (e.g., "data:image/png;base64,")
    let base64String = args.base64Data;
    const dataUrlMatch = base64String.match(/^data:image\/(\w+);base64,(.+)$/);

    if (dataUrlMatch) {
      const ext = dataUrlMatch[1];
      base64String = dataUrlMatch[2];
      filename = args.filename || `image.${ext}`;
    } else {
      filename = args.filename || 'image.png';
    }

    // Decode base64
    imageBuffer = Buffer.from(base64String, 'base64');
  } else {
    throw new Error('必须提供 filePath（本地文件路径）或 base64Data（Base64 编码数据）');
  }

  // Validate file size (max 4MB for most images)
  const maxSize = 4 * 1024 * 1024;
  if (imageBuffer.length > maxSize) {
    throw new Error(
      `图片文件过大（${(imageBuffer.length / 1024 / 1024).toFixed(2)}MB），最大支持 4MB`
    );
  }

  // Upload
  try {
    const url = await uploadImageApi(imageBuffer, filename, ctx);

    return `# 图片上传成功

## 📷 上传结果

- **文件名**: ${filename}
- **文件大小**: ${(imageBuffer.length / 1024).toFixed(2)} KB
- **URL**: ${url}

## 💡 使用说明

此 URL 可用于以下场景：
- \`update_app_info\` 的 \`icon\`、\`banner\`、\`screenshots\` 参数
- 其他需要图片 URL 的 API 调用

**注意**: 请在上传后尽快使用此 URL，链接可能有时效性。
`;
  } catch (error) {
    if (error instanceof Error) {
      throw new Error(`上传图片失败: ${error.message}`);
    }
    throw new Error(`上传图片失败: ${String(error)}`);
  }
}
