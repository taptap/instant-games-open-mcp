/**
 * Video media validation, magic-byte sniffing, and SSRF-safe HTTPS downloader
 * for SVG Workbench Canvas (`mp4`, `webm`, `mov`).
 */

import { createHash } from 'node:crypto';
import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { SvgStoreError } from './model.js';

export const MAX_VIDEO_BYTES = 120 * 1024 * 1024; // 120 MiB

export interface ValidatedVideoAsset {
  bytes: Buffer;
  ext: 'mp4' | 'webm' | 'mov';
  mimeType: 'video/mp4' | 'video/webm' | 'video/quicktime';
  assetHash: string;
}

export function videoMimeForExt(ext: string): 'video/mp4' | 'video/webm' | 'video/quicktime' {
  const clean = ext.replace(/^\./, '').toLowerCase();
  if (clean === 'webm') return 'video/webm';
  if (clean === 'mov') return 'video/quicktime';
  return 'video/mp4';
}

export function detectVideoFormat(
  bytes: Buffer,
  declaredMime?: string
): {
  ext: 'mp4' | 'webm' | 'mov';
  mimeType: 'video/mp4' | 'video/webm' | 'video/quicktime';
} | null {
  if (bytes.length < 12) return null;
  // WebM / Matroska EBML header: 1A 45 DF A3
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return { ext: 'webm', mimeType: 'video/webm' };
  }
  // ISO Base Media File Format (MP4 / MOV): box type 'ftyp' at offset 4..8
  const boxType = bytes.toString('ascii', 4, 8);
  if (boxType === 'ftyp') {
    const brand = bytes.toString('ascii', 8, 12);
    if (brand === 'qt  ' || declaredMime?.toLowerCase() === 'video/quicktime') {
      return { ext: 'mov', mimeType: 'video/quicktime' };
    }
    return { ext: 'mp4', mimeType: 'video/mp4' };
  }
  // Classic QuickTime MOV boxes ('moov', 'wide', 'mdat', 'free')
  if (boxType === 'moov' || boxType === 'wide' || boxType === 'mdat' || boxType === 'free') {
    if (declaredMime?.toLowerCase() === 'video/mp4') {
      return { ext: 'mp4', mimeType: 'video/mp4' };
    }
    return { ext: 'mov', mimeType: 'video/quicktime' };
  }
  return null;
}

export function validateVideoBytes(bytes: Buffer, declaredMime?: string): ValidatedVideoAsset {
  if (!bytes.length) {
    throw new SvgStoreError('视频文件为空。', 400, 'INVALID_VIDEO');
  }
  if (bytes.length > MAX_VIDEO_BYTES) {
    throw new SvgStoreError('视频文件超过 120 MiB 限制。', 413, 'VIDEO_TOO_LARGE');
  }
  const detected = detectVideoFormat(bytes, declaredMime);
  if (!detected) {
    throw new SvgStoreError('仅支持 MP4、WebM 或 MOV 格式的视频文件。', 400, 'INVALID_VIDEO');
  }
  const assetHash = createHash('sha256').update(bytes).digest('hex');
  return {
    bytes,
    ext: detected.ext,
    mimeType: detected.mimeType,
    assetHash,
  };
}

export function decodeVideoBase64(dataBase64: string, mimeType?: string): ValidatedVideoAsset {
  const trimmed = dataBase64.trim();
  const dataUrlMatch = trimmed.match(/^data:([^;]+);base64,(.+)$/s);
  const effectiveMime = dataUrlMatch ? dataUrlMatch[1] : mimeType;
  const payload = dataUrlMatch ? dataUrlMatch[2] : trimmed;
  const bytes = Buffer.from(payload, 'base64');
  return validateVideoBytes(bytes, effectiveMime);
}

export function isPrivateIpAddress(address: string): boolean {
  const clean = address.toLowerCase();
  if (clean === '::1' || clean === '::' || clean.startsWith('fc') || clean.startsWith('fd')) {
    return true;
  }
  if (clean.startsWith('fe80:')) return true;
  const mappedV4 = clean.startsWith('::ffff:') ? clean.slice(7) : clean;
  if (net.isIPv4(mappedV4)) {
    const parts = mappedV4.split('.').map(Number);
    if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
  }
  return false;
}

/**
 * SSRF-safe HTTPS downloader for external video URLs (e.g. from Mivo or external MCPs).
 * Blocks non-HTTPS schemes, credentials in URL, private/loopback IPs, and oversized payloads.
 */
export async function downloadRemoteVideo(
  rawUrl: string,
  options: { timeoutMs?: number; maxRedirects?: number } = {}
): Promise<ValidatedVideoAsset> {
  const timeoutMs = options.timeoutMs ?? 60_000;
  const maxRedirects = options.maxRedirects ?? 4;
  let currentUrl = rawUrl.trim();

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    let parsed: URL;
    try {
      parsed = new URL(currentUrl);
    } catch {
      throw new SvgStoreError('视频下载链接无效。', 400, 'INVALID_VIDEO_URL');
    }
    if (parsed.protocol !== 'https:') {
      throw new SvgStoreError('仅允许通过 HTTPS 下载远端视频。', 400, 'INVALID_VIDEO_URL');
    }
    if (parsed.username || parsed.password) {
      throw new SvgStoreError('视频链接不能包含认证信息。', 400, 'INVALID_VIDEO_URL');
    }
    const hostname = parsed.hostname;
    if (hostname === 'localhost' || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
      throw new SvgStoreError('禁止下载内网或本机视频链接。', 400, 'BLOCKED_VIDEO_URL');
    }
    const resolved = net.isIP(hostname)
      ? [{ address: hostname, family: net.isIP(hostname) }]
      : await dns.lookup(hostname, { all: true });
    if (!resolved.length || resolved.some((entry) => isPrivateIpAddress(entry.address))) {
      throw new SvgStoreError('禁止访问私网或回环地址的视频链接。', 400, 'BLOCKED_VIDEO_URL');
    }
    const pinned = resolved[0];

    const result = await new Promise<
      { kind: 'redirect'; location: string } | { kind: 'body'; bytes: Buffer; mimeType?: string }
    >((resolve, reject) => {
      const req = https.request(
        {
          protocol: parsed.protocol,
          hostname: parsed.hostname,
          port: parsed.port || 443,
          path: parsed.pathname + parsed.search,
          method: 'GET',
          headers: { 'User-Agent': 'TapTap-Maker-SvgCanvas/1.0' },
          lookup: (_host, _opts, cb) => cb(null, pinned.address, pinned.family),
          servername: parsed.hostname,
          timeout: timeoutMs,
        },
        (res: http.IncomingMessage) => {
          const status = res.statusCode ?? 0;
          if (status >= 300 && status < 400 && res.headers.location) {
            res.resume();
            try {
              const next = new URL(res.headers.location, parsed).toString();
              resolve({ kind: 'redirect', location: next });
            } catch {
              reject(new SvgStoreError('远端视频重定向地址无效。', 502, 'VIDEO_DOWNLOAD_FAILED'));
            }
            return;
          }
          if (status < 200 || status >= 300) {
            res.resume();
            reject(
              new SvgStoreError(
                `下载远端视频失败（HTTP ${status}）。`,
                502,
                'VIDEO_DOWNLOAD_FAILED'
              )
            );
            return;
          }
          const chunks: Buffer[] = [];
          let total = 0;
          res.on('data', (chunk: Buffer) => {
            total += chunk.length;
            if (total > MAX_VIDEO_BYTES) {
              req.destroy();
              reject(new SvgStoreError('远端视频超过 120 MiB 限制。', 413, 'VIDEO_TOO_LARGE'));
              return;
            }
            chunks.push(chunk);
          });
          res.on('end', () => {
            const mime =
              typeof res.headers['content-type'] === 'string'
                ? res.headers['content-type'].split(';')[0].trim()
                : undefined;
            resolve({ kind: 'body', bytes: Buffer.concat(chunks), mimeType: mime });
          });
          res.on('error', (err) => reject(err));
        }
      );
      req.on('timeout', () => {
        req.destroy();
        reject(new SvgStoreError('下载远端视频超时。', 504, 'VIDEO_DOWNLOAD_TIMEOUT'));
      });
      req.on('error', (err) => {
        reject(
          new SvgStoreError(
            `下载远端视频失败：${err instanceof Error ? err.message : String(err)}`,
            502,
            'VIDEO_DOWNLOAD_FAILED'
          )
        );
      });
      req.end();
    });

    if (result.kind === 'redirect') {
      currentUrl = result.location;
      continue;
    }
    return validateVideoBytes(result.bytes, result.mimeType);
  }
  throw new SvgStoreError('远端视频重定向次数过多。', 502, 'VIDEO_DOWNLOAD_FAILED');
}
