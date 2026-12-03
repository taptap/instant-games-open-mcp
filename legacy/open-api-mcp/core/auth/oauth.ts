/**
 * OAuth 2.0 Device Code Flow（legacy 薄包装）
 *
 * 协议实现已下沉到 src/shared/oauth.ts；这里只注入旧版模块的依赖：
 * - `nativeSigner.getClientId()`：每次请求重新解析 Client ID。
 * - `logger.logRequest` / `logger.logResponse`：沿用旧版的请求日志。
 */

import { EnvConfig } from '../utils/env.js';
import { getClientId } from '../network/nativeSigner.js';
import { logger } from '../utils/logger.js';
import type { MacToken } from '../../../../src/shared/types.js';
import {
  generateAuthUrl as generateAuthUrlShared,
  generateQRCodeBase64,
  pollForToken as pollForTokenShared,
  requestDeviceCode as requestDeviceCodeShared,
  type DeviceCodeData,
  type OAuthDeps,
  type PollOptions,
} from '../../../../src/shared/oauth.js';

export type { DeviceCodeData, PollOptions };
export { generateQRCodeBase64 };

const sharedDeps: OAuthDeps = {
  getClientId: () => getClientId(),
  getEndpoints: (environment) => EnvConfig.getEndpoints(environment),
  onRequest: (method, url, headers, body) => logger.logRequest(method, url, headers, body),
  onResponse: (method, url, status, statusText, body, ok, headers) =>
    logger.logResponse(method, url, status, statusText, body, ok, headers),
};

/**
 * 请求 device code
 */
export function requestDeviceCode(
  environment: string = 'production',
  deps: OAuthDeps = sharedDeps
): Promise<DeviceCodeData> {
  return requestDeviceCodeShared(environment, deps);
}

/**
 * 生成授权 URL
 */
export function generateAuthUrl(qrcodeUrl: string, environment: string = 'production'): string {
  return generateAuthUrlShared(qrcodeUrl, environment, sharedDeps);
}

/**
 * 轮询获取 token
 */
export function pollForToken(
  deviceCode: string,
  environment: string = 'production',
  options?: PollOptions,
  deps: OAuthDeps = sharedDeps
): Promise<MacToken> {
  return pollForTokenShared(deviceCode, environment, deps, options);
}
