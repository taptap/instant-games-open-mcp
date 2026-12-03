/**
 * OAuth 2.0 Device Code Flow（共享实现）
 *
 * Web 端（Maker）与旧版 Open API MCP 共用同一套协议实现，差异通过依赖注入传入：
 * - `getClientId` 每次请求都会重新调用，调用方可以按当前配置或状态解析。
 * - `getEndpoints` 决定认证域名与二维码页面。
 * - `onRequest` / `onResponse` 用于接入各自的日志实现。
 *
 * 本文件不得依赖 legacy/ 或 native/ 下的任何模块。
 */

import QRCode from 'qrcode';
import type { MacToken } from './types.js';

export interface OAuthEndpoints {
  /** OAuth 认证主机名 */
  authHost: string;
  /** 二维码授权页面 URL 前缀 */
  qrcodeBaseUrl: string;
}

export interface OAuthDeps {
  /** 返回当前应使用的 Client ID；每次请求都会调用，禁止在调用方缓存成常量 */
  getClientId: () => Promise<string>;
  /** 返回指定环境的端点配置 */
  getEndpoints: (environment: string) => OAuthEndpoints;
  /** 请求发出前的回调，可异步 */
  onRequest?: (
    method: string,
    url: string,
    headers: Record<string, string>,
    body: string
  ) => void | Promise<void>;
  /** 收到响应后的回调，可异步 */
  onResponse?: (
    method: string,
    url: string,
    status: number,
    statusText: string,
    body: unknown,
    ok: boolean,
    headers: Record<string, string>
  ) => void | Promise<void>;
}

/**
 * Device Code Response
 */
export interface DeviceCodeData {
  device_code: string;
  qrcode_url: string;
  expires_in?: number;
  interval?: number;
}

/**
 * Poll options
 */
export interface PollOptions {
  maxAttempts?: number;
  intervalMs?: number;
}

/**
 * 请求 device code
 */
export async function requestDeviceCode(
  environment: string,
  deps: OAuthDeps
): Promise<DeviceCodeData> {
  const endpoints = deps.getEndpoints(environment);

  // 每次请求都重新解析 Client ID
  const clientId = await deps.getClientId();

  const url = `https://${endpoints.authHost}/oauth2/v1/device/code`;

  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'device_code',
    scope: 'public_profile',
  });

  const headers: Record<string, string> = {
    'Content-Type': 'application/x-www-form-urlencoded',
  };

  await deps.onRequest?.('POST', url, headers, params.toString());

  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: params,
  });

  const json = (await response.json()) as any;

  // 提取响应头
  const responseHeaders: Record<string, string> = {};
  response.headers.forEach((value, key) => {
    responseHeaders[key] = value;
  });

  await deps.onResponse?.(
    'POST',
    url,
    response.status,
    response.statusText,
    json,
    response.ok,
    responseHeaders
  );

  if (!response.ok) {
    // 尝试从响应体获取详细错误信息
    const errorMsg = json?.data?.msg || json?.error_description || json?.error || json?.message;
    throw new Error(
      `Failed to get device code: ${response.status} ${response.statusText}` +
        (errorMsg ? ` - ${errorMsg}` : '') +
        (json ? ` | Response: ${JSON.stringify(json)}` : '')
    );
  }

  if (json.success === true && json.data) {
    return json.data as DeviceCodeData;
  }

  throw new Error(`Failed to get device code: ${json.data?.msg || 'Unknown error'}`);
}

/**
 * 生成授权 URL
 */
export function generateAuthUrl(
  qrcodeUrl: string,
  environment: string,
  deps: Pick<OAuthDeps, 'getEndpoints'>
): string {
  const endpoints = deps.getEndpoints(environment);
  return endpoints.qrcodeBaseUrl + encodeURIComponent(qrcodeUrl);
}

/**
 * 生成 base64 编码的二维码图片
 * 参考 qrcode-mcp 的实现方式
 */
export async function generateQRCodeBase64(
  text: string,
  options?: {
    width?: number;
    margin?: number;
    errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H';
  }
): Promise<string> {
  try {
    if (!text || text.trim().length === 0) {
      return '';
    }

    // 默认选项，参考 qrcode-mcp 的设置
    const defaultOptions = {
      width: 256, // 默认大小，参考 qrcode-mcp
      margin: 4, // 默认边距，参考 qrcode-mcp
      errorCorrectionLevel: 'M' as const,
    };

    // 合并用户选项和默认选项
    const qrOptions = {
      type: 'image/png' as const,
      errorCorrectionLevel: options?.errorCorrectionLevel || defaultOptions.errorCorrectionLevel,
      width: options?.width || defaultOptions.width,
      margin: options?.margin !== undefined ? options.margin : defaultOptions.margin,
    };

    // 生成 PNG 格式的二维码，转换为 base64
    const dataUrl = await QRCode.toDataURL(text, qrOptions);

    // dataUrl 格式: "data:image/png;base64,iVBORw0KG..."
    // 提取 base64 部分（去掉 data:image/png;base64, 前缀）
    const base64 = dataUrl.split(',')[1];

    if (!base64 || base64.length === 0) {
      return '';
    }

    return base64;
  } catch (error) {
    return '';
  }
}

/**
 * 轮询获取 token
 */
export async function pollForToken(
  deviceCode: string,
  environment: string,
  deps: OAuthDeps,
  options?: PollOptions
): Promise<MacToken> {
  const endpoints = deps.getEndpoints(environment);

  // 每次轮询都重新解析 Client ID
  const clientId = await deps.getClientId();

  const url = `https://${endpoints.authHost}/oauth2/v1/token`;
  const maxAttempts = options?.maxAttempts || 60;
  const intervalMs = options?.intervalMs || 2000;

  let attempts = 0;

  while (attempts < maxAttempts) {
    attempts++;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));

    const params = new URLSearchParams({
      grant_type: 'device_token',
      client_id: clientId,
      secret_type: 'hmac-sha-1',
      code: deviceCode,
    });

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: params,
      });

      const json = (await response.json()) as any;

      // 成功获取 token
      // Preserve the full payload because some downstream agent/DC capabilities
      // may rely on extra fields returned during OAuth, not just the MAC fields.
      if (json.success === true && json.data) {
        return {
          ...json.data,
          kid: json.data.kid,
          mac_key: json.data.mac_key,
          token_type: json.data.token_type || 'mac',
          mac_algorithm: json.data.mac_algorithm || 'hmac-sha-1',
        } as MacToken;
      }

      // 检查错误类型
      const error = json.data?.error;

      if (error === 'authorization_pending' || error === 'authorization_waiting') {
        // 继续等待
        if (attempts % 5 === 0) {
          const elapsed = attempts * (intervalMs / 1000);
          process.stderr.write(`⏳ 等待授权中... (${elapsed}秒)\n`);
        }
        continue;
      }

      // 其他错误
      if (error === 'expired_token') {
        throw new Error('❌ 授权码已过期，请重新获取授权链接');
      }

      if (error === 'access_denied') {
        throw new Error('❌ 用户拒绝授权');
      }

      throw new Error(`❌ 授权失败: ${json.data?.error_description || error || 'Unknown error'}`);
    } catch (error) {
      if (error instanceof Error && error.message.includes('❌')) {
        throw error;
      }
      // 网络错误，继续轮询
      continue;
    }
  }

  throw new Error('⏰ 授权超时（2分钟），请重新获取授权链接');
}
