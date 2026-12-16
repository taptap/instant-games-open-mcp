import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const DEFAULT_STALL_TIMEOUT_MS = 60_000;
export const DEFAULT_MAX_DOWNLOAD_DURATION_MS = 30 * 60_000;
const PROGRESS_THROTTLE_MS = 500;

export interface StreamDownloadProgress {
  downloadedBytes: number;
  totalBytes?: number;
  bytesPerSecond: number;
  resumed: boolean;
}

export interface StreamDownloadOptions {
  expectedSize?: number;
  /** Abort if no data arrives for this duration (ms). Default: 60_000. */
  stallTimeoutMs?: number;
  /** Hard ceiling for the whole download attempt (ms). Default: 30 minutes. */
  maxDurationMs?: number;
  /** Reuse existing partial file with HTTP Range requests when supported. */
  resumable?: boolean;
  /** Explicit partial file path used while downloading (defaults to destination + .<uuid>.tmp). */
  partPath?: string;
  /** Fetch redirect policy. Default: 'follow'. */
  redirect?: RequestRedirect;
  /** Throttled progress callback (~500ms, plus a final callback on completion). */
  onProgress?: (progress: StreamDownloadProgress) => void;
  signal?: AbortSignal;
}

export interface StreamDownloadResult {
  bytes: number;
  etag?: string;
  sha256: string;
  resumed: boolean;
}

function normalizeEtag(value: string | null): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

function parsePositiveInt(value: string | null): number | undefined {
  if (!value) return undefined;
  const parsed = Number(value.trim());
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : undefined;
}

function parseContentRange(
  header: string | null
): { start?: number; end?: number; total?: number } | undefined {
  if (!header) return undefined;
  const trimmed = header.trim();
  const unsatisfied = /^bytes\s+\*\/(\d+)$/i.exec(trimmed);
  if (unsatisfied) {
    return { total: Number(unsatisfied[1]) };
  }
  const match = /^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i.exec(trimmed);
  if (!match) return undefined;
  return {
    start: Number(match[1]),
    end: Number(match[2]),
    total: match[3] === '*' ? undefined : Number(match[3]),
  };
}

export async function sha256File(filename: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(filename)) {
    hash.update(chunk);
  }
  return hash.digest('hex');
}

export function formatBytesMb(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

function existingPartSize(partPath: string): number {
  try {
    const stat = fs.lstatSync(partPath);
    if (stat.isFile() && !stat.isSymbolicLink() && stat.size > 0) {
      return stat.size;
    }
  } catch {
    // Missing or unreadable partial file starts fresh.
  }
  return 0;
}

/**
 * Stream an HTTP download to disk with stall-based timeout, hard max duration,
 * optional HTTP Range resume, throttled progress reporting, and SHA-256 digest.
 */
export async function streamDownloadToFile(
  url: string,
  destination: string,
  options: StreamDownloadOptions = {}
): Promise<StreamDownloadResult> {
  const stallTimeoutMs = options.stallTimeoutMs ?? DEFAULT_STALL_TIMEOUT_MS;
  const maxDurationMs = options.maxDurationMs ?? DEFAULT_MAX_DOWNLOAD_DURATION_MS;
  const resumable = options.resumable === true;
  const redirect = options.redirect ?? 'follow';
  const partPath = options.partPath ?? destination + '.' + randomUUID() + '.tmp';

  fs.mkdirSync(path.dirname(destination), { recursive: true, mode: 0o700 });
  fs.mkdirSync(path.dirname(partPath), { recursive: true, mode: 0o700 });

  const attempt = async (allowResume: boolean): Promise<StreamDownloadResult> => {
    options.signal?.throwIfAborted();

    const existingBytes = resumable && allowResume ? existingPartSize(partPath) : 0;
    const controller = new AbortController();
    let abortReason: 'cancelled' | 'stalled' | 'max_duration' | undefined;
    let stallTimer: ReturnType<typeof setTimeout> | undefined;

    const triggerAbort = (reason: 'cancelled' | 'stalled' | 'max_duration') => {
      if (abortReason) return;
      abortReason = reason;
      controller.abort();
    };
    const onExternalAbort = () => triggerAbort('cancelled');
    const resetStallTimer = () => {
      if (stallTimer) clearTimeout(stallTimer);
      stallTimer = setTimeout(() => triggerAbort('stalled'), stallTimeoutMs);
    };

    options.signal?.addEventListener('abort', onExternalAbort, { once: true });
    const totalTimer = setTimeout(() => triggerAbort('max_duration'), maxDurationMs);
    resetStallTimer();

    const cleanupTimers = () => {
      if (stallTimer) clearTimeout(stallTimer);
      if (totalTimer) clearTimeout(totalTimer);
      options.signal?.removeEventListener('abort', onExternalAbort);
    };

    try {
      const headers: Record<string, string> = {};
      if (existingBytes > 0) {
        headers.Range = `bytes=${existingBytes}-`;
      }

      const response = await fetch(url, {
        method: 'GET',
        redirect,
        ...(Object.keys(headers).length ? { headers } : {}),
        signal: controller.signal,
      });

      const etag = normalizeEtag(response.headers?.get?.('etag') ?? null);

      // Handle 416 Range Not Satisfiable (already complete or stale partial file)
      if (response.status === 416 && existingBytes > 0) {
        await response.body?.cancel?.().catch(() => {});
        const range = parseContentRange(response.headers?.get?.('content-range') ?? null);
        if (range?.total !== undefined && range.total === existingBytes) {
          cleanupTimers();
          if (options.expectedSize !== undefined && existingBytes !== options.expectedSize) {
            fs.rmSync(partPath, { force: true });
            throw new Error(
              `Size mismatch for ${path.basename(destination)}: expected ${options.expectedSize}, got ${existingBytes}`
            );
          }
          const sha256 = await sha256File(partPath);
          options.onProgress?.({
            downloadedBytes: existingBytes,
            totalBytes: existingBytes,
            bytesPerSecond: 0,
            resumed: true,
          });
          fs.renameSync(partPath, destination);
          return { bytes: existingBytes, etag, sha256, resumed: true };
        }
        // Stale or oversized partial file; discard and retry from byte 0.
        cleanupTimers();
        fs.rmSync(partPath, { force: true });
        return attempt(false);
      }

      if (!response.ok || !response.body) {
        throw new Error(`Failed to download ${url}: HTTP ${response.status}`);
      }

      const contentRange =
        response.status === 206
          ? parseContentRange(response.headers?.get?.('content-range') ?? null)
          : undefined;
      const resumed =
        existingBytes > 0 && response.status === 206 && contentRange?.start === existingBytes;

      if (existingBytes > 0 && response.status === 206 && !resumed) {
        await response.body.cancel?.().catch(() => {});
        cleanupTimers();
        fs.rmSync(partPath, { force: true });
        return attempt(false);
      }

      const baseOffset = resumed ? existingBytes : 0;
      const contentLength = parsePositiveInt(response.headers?.get?.('content-length') ?? null);
      const totalBytes =
        contentRange?.total ??
        (contentLength !== undefined ? baseOffset + contentLength : options.expectedSize);

      const hash = resumed ? undefined : createHash('sha256');
      let sessionBytes = 0;
      let totalDownloaded = baseOffset;
      const startedAt = Date.now();
      let lastReportAt = 0;

      const emitProgress = (force = false) => {
        if (!options.onProgress) return;
        const now = Date.now();
        if (!force && now - lastReportAt < PROGRESS_THROTTLE_MS) return;
        lastReportAt = now;
        const elapsedSec = Math.max(0.001, (now - startedAt) / 1000);
        options.onProgress({
          downloadedBytes: totalDownloaded,
          totalBytes,
          bytesPerSecond: sessionBytes / elapsedSec,
          resumed,
        });
      };

      const writer = fs.createWriteStream(partPath, {
        flags: resumed ? 'a' : 'w',
        mode: 0o600,
      });
      const source = Readable.fromWeb(response.body as any);
      source.on('data', (chunk: Buffer) => {
        if (chunk.length > 0) {
          resetStallTimer();
          sessionBytes += chunk.length;
          totalDownloaded += chunk.length;
          hash?.update(chunk);
          emitProgress(false);
        }
      });

      await pipeline(source, writer, { signal: controller.signal });

      if (abortReason === 'cancelled' || options.signal?.aborted) {
        throw new Error('CANCELLED');
      }

      if (options.expectedSize !== undefined && totalDownloaded !== options.expectedSize) {
        fs.rmSync(partPath, { force: true });
        throw new Error(
          `Size mismatch for ${path.basename(destination)}: expected ${options.expectedSize}, got ${totalDownloaded}`
        );
      }
      if (totalDownloaded === 0 && options.expectedSize === undefined) {
        fs.rmSync(partPath, { force: true });
        throw new Error(`Downloaded empty file from ${url}`);
      }

      emitProgress(true);
      const sha256 = hash ? hash.digest('hex') : await sha256File(partPath);
      fs.renameSync(partPath, destination);
      return {
        bytes: totalDownloaded,
        etag,
        sha256,
        resumed,
      };
    } catch (error) {
      if (!resumable) {
        fs.rmSync(partPath, { force: true });
      }
      if (abortReason === 'cancelled' || options.signal?.aborted) {
        throw new Error('CANCELLED');
      }
      if (abortReason === 'stalled') {
        throw new Error(
          `Download stalled for ${Math.round(stallTimeoutMs / 1000)}s without receiving data: ${url}`
        );
      }
      if (abortReason === 'max_duration') {
        throw new Error(
          `Download exceeded maximum duration (${Math.round(maxDurationMs / 1000)}s): ${url}`
        );
      }
      throw error;
    } finally {
      cleanupTimers();
    }
  };

  return attempt(true);
}
