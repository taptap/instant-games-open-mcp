import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import yauzl, { type Entry } from 'yauzl';
import {
  previewDirectory,
  runtimeDirectory,
  writePrivateJson,
  type RuntimeInfo,
} from './protocol.js';
import { probeRuntime } from './runtime.js';
import { ensurePreviewRuntimeResources } from './runtimeResources.js';
import { trimPreviewCache, UNVERIFIED_CLEANUP_MARKER } from './cache.js';
import { claimRecoveryMutex } from '../system/recoveryMutex.js';
import { processPresence } from '../system/processPresence.js';
import { fetchRuntimeRelease, runtimeBuildVersion } from './runtimeRelease.js';
import {
  DEFAULT_MAX_DOWNLOAD_DURATION_MS,
  DEFAULT_STALL_TIMEOUT_MS,
  formatBytesMb,
  sha256File,
  streamDownloadToFile,
} from './streamDownload.js';

export interface PreviewInstallProgress {
  phase: string;
  message: string;
  progress?: number;
  total?: number;
}

export interface PreviewInstallCallbacks {
  onOutput?: (text: string) => void;
  onProgress?: (progress: PreviewInstallProgress) => void;
}

export type PreviewInstallation = {
  install_state: 'missing' | 'ready';
  executable?: string;
  runtime?: RuntimeInfo;
  archive_sha256?: string;
  installed_at?: string;
  warnings?: string[];
};

function readInstallation(filename: string): PreviewInstallation | undefined {
  if (!fs.existsSync(filename)) return undefined;
  try {
    const value = JSON.parse(fs.readFileSync(filename, 'utf8')) as PreviewInstallation;
    if (
      value.install_state !== 'ready' ||
      !value.executable ||
      !path.isAbsolute(value.executable) ||
      !fs.statSync(value.executable).isFile()
    ) {
      return undefined;
    }
    if (value.runtime && value.runtime.runtime_version === 'unknown') {
      value.runtime.runtime_version = runtimeBuildVersion(value.executable) ?? 'unknown';
    }
    return value;
  } catch {
    return undefined;
  }
}

function isInside(directory: string, filename: string): boolean {
  const relative = path.relative(directory, filename);
  return relative !== '' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

function legacyPreviewInstallation(project: string): PreviewInstallation | undefined {
  const root = path.dirname(previewDirectory(project));
  if (!fs.existsSync(root)) return undefined;
  const entries = fs
    .readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && /^[a-f0-9]{64}$/.test(entry.name));
  const candidates: Array<{ installation: PreviewInstallation; modified: number }> = [];
  for (const entry of entries) {
    const directory = path.join(root, entry.name);
    const filename = path.join(directory, 'installation.json');
    const installation = readInstallation(filename);
    if (!installation?.executable) continue;
    try {
      const executable = fs.realpathSync(installation.executable);
      const managedDirectory = fs.realpathSync(directory);
      if (!isInside(managedDirectory, executable)) continue;
      candidates.push({
        installation: { ...installation, executable },
        modified: Date.parse(installation.installed_at || '') || fs.statSync(filename).mtimeMs,
      });
    } catch {
      // Ignore invalid legacy records and continue looking for a usable installation.
    }
  }
  candidates.sort((left, right) => right.modified - left.modified);
  return candidates[0]?.installation;
}

export function previewInstallation(project: string): PreviewInstallation {
  const filename = path.join(runtimeDirectory(), 'installation.json');
  const current = readInstallation(filename);
  if (current) return current;
  const legacy = legacyPreviewInstallation(project);
  if (!legacy) return { install_state: 'missing' };
  try {
    writePrivateJson(filename, legacy);
    return legacy;
  } catch {
    return {
      ...legacy,
      warnings: [
        ...(legacy.warnings || []),
        'Legacy Runtime is usable, but its machine-wide registration could not be saved.',
      ],
    };
  }
}

async function withFileLock<T>(
  directory: string,
  name: string,
  busyMessage: string,
  action: () => Promise<T>
): Promise<T> {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const filename = path.join(directory, name);
  let descriptor: number;
  try {
    descriptor = fs.openSync(filename, 'wx', 0o600);
  } catch {
    throw new Error(
      busyMessage +
        ' If an interrupted command left a lock, verify it exited before removing ' +
        filename
    );
  }
  try {
    fs.writeFileSync(
      descriptor,
      JSON.stringify({ pid: process.pid, created_at: new Date().toISOString() })
    );
    return await action();
  } finally {
    fs.closeSync(descriptor);
    fs.unlinkSync(filename);
  }
}

export async function withPreviewLock<T>(project: string, action: () => Promise<T>): Promise<T> {
  const directory = previewDirectory(project);
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const filename = path.join(fs.realpathSync(directory), 'operation.lock');
  const busy = (port: number) =>
    new Error(
      'Another preview operation is in progress, or preferred loopback port ' +
        port +
        ' is in use. Please retry after it finishes.'
    );
  // All new preview operations hold this OS-owned guard through release, so two
  // recoverers cannot remove one another's replacement file.
  const release = await claimRecoveryMutex(filename, busy);
  const identity = JSON.stringify({
    pid: process.pid,
    created_at: new Date().toISOString(),
    id: randomUUID(),
  });
  let owned = false;
  try {
    if (fs.existsSync(filename)) {
      const previous = fs.readFileSync(filename, 'utf8');
      let pid: unknown;
      try {
        pid = JSON.parse(previous).pid;
      } catch {
        /* Keep malformed ownership records. */
      }
      if (typeof pid !== 'number' || processPresence(pid) !== 'missing')
        throw new Error(
          'Preview operation ownership is still active or unverified. ' +
            'Confirm the previous command has exited before removing only: ' +
            filename
        );
      fs.unlinkSync(filename);
    }
    fs.writeFileSync(filename, identity, { flag: 'wx', mode: 0o600 });
    owned = true;
    if (/^[A-Z]:[\\/]/.test(project)) {
      const legacyProject = project[0].toLowerCase() + project.slice(1);
      if (fs.existsSync(previewDirectory(legacyProject))) {
        return await withPreviewLock(legacyProject, async () => {
          const { previewStatus } = await import('./session.js');
          const { requireNoActiveValidationRuntime } = await import('./validationHistory.js');
          if ((await previewStatus(legacyProject)).process_alive !== false)
            throw new Error('旧盘符路径的预览仍在运行或状态不明，请先用旧版停止预览。');
          await requireNoActiveValidationRuntime(legacyProject);
          return await action();
        });
      }
    }
    return await action();
  } finally {
    try {
      if (owned) removeOwnedPreviewLock(filename, identity);
    } finally {
      await release();
    }
  }
}

function removeOwnedPreviewLock(filename: string, identity: string): void {
  try {
    if (fs.readFileSync(filename, 'utf8') === identity) fs.unlinkSync(filename);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

export async function withRuntimeInstallLock<T>(action: () => Promise<T>): Promise<T> {
  return withFileLock(
    runtimeDirectory(),
    'installation.lock',
    'Another Runtime installation is in progress.',
    action
  );
}

function activePreviewRuntimeDirectories(project: string): string[] {
  const root = path.dirname(previewDirectory(project));
  if (!fs.existsSync(root)) return [];
  const protectedDirectories: string[] = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^[a-f0-9]{64}$/.test(entry.name)) continue;
    const filename = path.join(root, entry.name, 'session.json');
    if (!fs.existsSync(filename)) continue;
    try {
      const record = JSON.parse(fs.readFileSync(filename, 'utf8')) as {
        state?: string;
        executable?: string;
      };
      if (record.state !== 'stopped' && record.executable && path.isAbsolute(record.executable)) {
        protectedDirectories.push(path.dirname(record.executable));
      }
    } catch {
      // Invalid session records cannot authorize deletion or process management.
    }
  }
  return protectedDirectories;
}

function runtimeDownloadsDirectory(): string {
  return path.join(runtimeDirectory(), 'downloads');
}

function validateZipEntrySegments(entryPath: string): string[] {
  if (!entryPath || entryPath.includes('\0') || /^[a-zA-Z]:/.test(entryPath)) {
    throw new Error(`Unsafe zip entry (path traversal): ${entryPath}`);
  }
  const normalized = entryPath.replace(/\\/g, '/');
  if (normalized.startsWith('/')) {
    throw new Error(`Unsafe zip entry (path traversal): ${entryPath}`);
  }
  const segments = normalized.split('/').filter((segment) => segment.length > 0);
  if (segments.length === 0 || segments.some((segment) => segment === '.' || segment === '..')) {
    throw new Error(`Unsafe zip entry (path traversal): ${entryPath}`);
  }
  return segments;
}

function isZipSymlink(entry: Entry): boolean {
  const unixMode = (entry.externalFileAttributes >>> 16) & 0o170000;
  return unixMode === 0o120000;
}

function isZipDirectory(entry: Entry): boolean {
  if (entry.fileName.endsWith('/') || entry.fileName.endsWith('\\')) return true;
  const unixMode = (entry.externalFileAttributes >>> 16) & 0o170000;
  return unixMode === 0o040000;
}

async function extractRuntimeArchive(
  archivePath: string,
  staging: string,
  signal?: AbortSignal
): Promise<void> {
  const resolvedStaging = fs.realpathSync(staging);
  const zipFile = await yauzl.openPromise(archivePath, {
    lazyEntries: true,
    decodeStrings: true,
    validateEntrySizes: true,
  });
  try {
    for await (const entry of zipFile.eachEntry()) {
      if (signal?.aborted) throw new Error('CANCELLED');
      if (entry.isEncrypted() || !entry.canDecodeFileData() || isZipSymlink(entry)) {
        throw new Error(`Unsupported or unsafe zip entry: ${entry.fileName}`);
      }
      const segments = validateZipEntrySegments(entry.fileName);
      const target = path.resolve(resolvedStaging, ...segments);
      if (!isInside(resolvedStaging, target)) {
        throw new Error(`Unsafe zip entry (path traversal): ${entry.fileName}`);
      }
      if (isZipDirectory(entry)) {
        fs.mkdirSync(target, { recursive: true });
        continue;
      }
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const unixPerm = (entry.externalFileAttributes >>> 16) & 0o777;
      const mode = unixPerm & 0o111 ? 0o755 : 0o644;
      const input = await zipFile.openReadStreamPromise(entry);
      await pipeline(input, fs.createWriteStream(target, { mode }), { signal });
    }
  } finally {
    zipFile.close();
  }
}

function postProcessRuntimeExecutable(
  staging: string,
  executable: string,
  platform: 'darwin' | 'win32'
): void {
  if (platform === 'darwin') {
    const stat = fs.statSync(executable);
    fs.chmodSync(executable, stat.mode | 0o111);
    try {
      spawnSync('xattr', ['-dr', 'com.apple.quarantine', executable], {
        stdio: 'ignore',
        timeout: 15_000,
      });
    } catch {
      // Best-effort quarantine removal on macOS.
    }
    return;
  }
  const cmdPath = path.join(staging, 'UrhoXRuntime.cmd');
  fs.writeFileSync(cmdPath, `@"%~dp0${path.basename(executable)}" %*\r\n`, 'utf8');
}

function pruneRuntimeDownloads(downloadsDir: string): void {
  if (!fs.existsSync(downloadsDir)) return;
  try {
    for (const entry of fs.readdirSync(downloadsDir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.startsWith('UrhoXRuntime-')) {
        fs.rmSync(path.join(downloadsDir, entry.name), { force: true });
      }
    }
  } catch {
    // Best-effort download cache cleanup.
  }
}

export async function installPreviewRuntime(
  project: string,
  signal?: AbortSignal,
  update = false,
  callbacks: PreviewInstallCallbacks = {}
): Promise<PreviewInstallation> {
  if (!['darwin', 'win32'].includes(process.platform))
    throw new Error('Local preview installation supports macOS and Windows only.');
  const previous = previewInstallation(project);
  if (previous.executable) {
    const compatible = await probeRuntime(previous.executable, signal).then(
      () => true,
      () => false
    );
    if (signal?.aborted) throw new Error('CANCELLED');
    if (compatible && !update) {
      const resources = ensurePreviewRuntimeResources(previous.executable);
      return {
        ...previous,
        warnings: [...new Set([...(previous.warnings || []), ...resources.warnings])],
      };
    }
  }
  const directory = runtimeDirectory();
  const unresolved =
    fs.existsSync(directory) &&
    fs
      .readdirSync(directory, { withFileTypes: true })
      .find(
        (entry) =>
          entry.isDirectory() &&
          entry.name.startsWith('runtime-') &&
          fs.existsSync(path.join(directory, entry.name, UNVERIFIED_CLEANUP_MARKER))
      );
  if (unresolved) {
    throw new Error(
      'The previous installer cleanup is unverified. Confirm its processes have exited before removing only the marked directory: ' +
        path.join(directory, unresolved.name)
    );
  }
  const emit = (phase: string, message: string, progress?: number, total?: number): void => {
    callbacks.onProgress?.({
      phase,
      message,
      ...(progress !== undefined ? { progress } : {}),
      ...(total !== undefined ? { total } : {}),
    });
    callbacks.onOutput?.(message + '\n');
  };

  emit('check', '正在检查最新桌面 Runtime 版本…');
  const release = await fetchRuntimeRelease(signal);
  if (!release) throw new Error('No Runtime release is available for this platform.');

  const platform = process.platform === 'win32' ? 'win32' : 'darwin';
  const downloadsDir = runtimeDownloadsDirectory();
  fs.mkdirSync(downloadsDir, { recursive: true, mode: 0o700 });
  const archiveName = `UrhoXRuntime-${platform}-${release.version}-${release.sha256.slice(0, 12)}.zip`;
  const archivePath = path.join(downloadsDir, archiveName);
  const partPath = archivePath + '.part';

  let archiveSha256: string | undefined;
  if (fs.existsSync(archivePath)) {
    try {
      const stat = fs.lstatSync(archivePath);
      if (stat.isFile() && !stat.isSymbolicLink() && stat.size > 0) {
        const cachedHash = await sha256File(archivePath);
        if (cachedHash === release.sha256) {
          archiveSha256 = cachedHash;
          emit('download', `复用本地已校验安装包 UrhoXRuntime ${release.version}…`, 100, 100);
        } else {
          fs.rmSync(archivePath, { force: true });
        }
      }
    } catch {
      fs.rmSync(archivePath, { force: true });
    }
  }

  if (!archiveSha256) {
    let lastOutputAt = 0;
    const download = await streamDownloadToFile(release.url, archivePath, {
      resumable: true,
      partPath,
      stallTimeoutMs: DEFAULT_STALL_TIMEOUT_MS,
      maxDurationMs: DEFAULT_MAX_DOWNLOAD_DURATION_MS,
      signal,
      onProgress: (info) => {
        const speedMb = (info.bytesPerSecond / (1024 * 1024)).toFixed(1);
        const prefix = info.resumed ? '断点续传' : '正在下载';
        const progressText = info.totalBytes
          ? `${prefix}桌面 Runtime ${release.version}：${formatBytesMb(info.downloadedBytes)} / ${formatBytesMb(info.totalBytes)} (${speedMb} MB/s)`
          : `${prefix}桌面 Runtime ${release.version}：${formatBytesMb(info.downloadedBytes)} (${speedMb} MB/s)`;
        callbacks.onProgress?.({
          phase: 'download',
          message: progressText,
          progress: info.downloadedBytes,
          ...(info.totalBytes !== undefined ? { total: info.totalBytes } : {}),
        });
        const now = Date.now();
        if (
          now - lastOutputAt >= 2000 ||
          (info.totalBytes !== undefined && info.downloadedBytes >= info.totalBytes)
        ) {
          lastOutputAt = now;
          callbacks.onOutput?.(progressText + '\n');
        }
      },
    });
    archiveSha256 = download.sha256;
    if (archiveSha256 !== release.sha256) {
      fs.rmSync(archivePath, { force: true });
      throw new Error(
        'Runtime installation or executable validation failed; previous installation was preserved. Error: Runtime archive checksum mismatch.'
      );
    }
  }

  const staging = path.join(directory, 'runtime-' + randomUUID());
  fs.mkdirSync(staging, { recursive: true, mode: 0o700 });
  try {
    emit('extract', `正在解压桌面 Runtime ${release.version}…`);
    await extractRuntimeArchive(archivePath, staging, signal);
    const rawExecutable = path.join(
      staging,
      platform === 'win32' ? 'UrhoXRuntime.exe' : 'UrhoXRuntime'
    );
    if (!fs.existsSync(rawExecutable)) {
      throw new Error('Runtime executable was not found in the extracted archive.');
    }
    postProcessRuntimeExecutable(staging, rawExecutable, platform);
    const executable = fs.realpathSync(rawExecutable);
    emit('verify', `正在校验桌面 Runtime ${release.version} 可执行文件…`);
    const runtime = await probeRuntime(executable, signal);
    const resources = ensurePreviewRuntimeResources(executable);
    const installation: PreviewInstallation = {
      install_state: 'ready',
      executable,
      runtime: { ...runtime, runtime_version: release.version },
      archive_sha256: archiveSha256,
      installed_at: new Date().toISOString(),
      warnings: resources.warnings,
    };
    const protectedDirectories = [staging, ...activePreviewRuntimeDirectories(project)];
    if (previous.executable) protectedDirectories.push(path.dirname(previous.executable));
    installation.warnings = [
      ...(installation.warnings || []),
      ...trimPreviewCache(directory, 'runtime-', 2, protectedDirectories),
    ];
    writePrivateJson(path.join(directory, 'installation.json'), installation);
    pruneRuntimeDownloads(downloadsDir);
    emit('done', `桌面 Runtime ${release.version} 安装完成。`);
    return installation;
  } catch (error) {
    fs.rmSync(staging, { recursive: true, force: true });
    throw new Error(
      'Runtime installation or executable validation failed; previous installation was preserved. ' +
        String(error)
    );
  }
}
