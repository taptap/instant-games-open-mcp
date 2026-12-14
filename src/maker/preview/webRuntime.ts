import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { compareMakerVersionStrings } from '../versionCheck.js';
import { previewDirectory, webRuntimeDirectory, writePrivateJson } from './protocol.js';
import { trimPreviewCache } from './cache.js';

export const WEB_RUNTIME_ENGINE_CDN = 'https://tapcode-sce.spark.xd.com/src/engine';
export const WEB_RUNTIME_SHELL_CDN = 'https://tapcode-sce.spark.xd.com/src/web';
export const WEB_RUNTIME_DATA_FS_PATH = 'UrhoXRuntime.data';

const VERSION_PATTERN = /^[0-9]+[.][0-9]+(?:[.][0-9]+)?$/;
const HEX_HASH_PATTERN = /^[a-f0-9]{6,64}$/i;
const SHELL_FILES = [
  { remote: 'remote-src-index.html', local: 'remote-src-index.html' },
  { remote: 'src/index.min.js', local: 'src/index.min.js' },
  { remote: 'src/Logo.png', local: 'src/Logo.png' },
  { remote: 'src/LogoLarge.png', local: 'src/LogoLarge.png' },
  { remote: 'libs/qrcode.min.js', local: 'libs/qrcode.min.js' },
] as const;

export type WebRuntimeRelease = {
  version: string;
  client_hash: string;
  build?: number;
  manifest_url: string;
  shell_etag?: string;
  shell_index_etag?: string;
};

export type WebRuntimeManifestFile = {
  uuid: string;
  ext: string;
  hash: string;
  size: number;
  fs_path: string;
};

export type WebRuntimeManifest = {
  format?: number;
  target: string;
  project_id: string;
  version: string;
  files: WebRuntimeManifestFile[];
};

export type WebRuntimeInstallation = {
  install_state: 'missing' | 'ready';
  directory?: string;
  version?: string;
  client_hash?: string;
  build?: number;
  shell_etag?: string;
  shell_index_etag?: string;
  shell_sha256?: string;
  installed_at?: string;
  data_cached?: boolean;
  warnings?: string[];
};

export type LoadedWebRuntimeBundle = {
  directory: string;
  version: string;
  clientHash: string;
  playerHtml: string;
  shellFiles: Map<string, string>;
  indexJsContent: string;
  stableJsonPath: string;
  manifestRoutePath: string;
  manifestPath: string;
  engineAssets: Map<string, { path: string; file: WebRuntimeManifestFile }>;
};

const pendingDataDownloads = new Map<string, Promise<string>>();

function normalizeEtag(value: string | null): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

function isInside(directory: string, filename: string): boolean {
  const relative = path.relative(directory, filename);
  return relative !== '' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

export function engineAssetFileName(
  file: Pick<WebRuntimeManifestFile, 'uuid' | 'hash' | 'ext'>
): string {
  const name = file.uuid + '-' + file.hash + file.ext;
  if (!file.uuid || !file.hash || !file.ext || /[/\\]/.test(name)) {
    throw new Error('Invalid Web Runtime engine asset metadata.');
  }
  return name;
}

function isLazyDataAsset(file: Pick<WebRuntimeManifestFile, 'fs_path'>): boolean {
  return file.fs_path === WEB_RUNTIME_DATA_FS_PATH;
}

function parseStablePayload(raw: unknown): {
  version: string;
  client: string;
  build?: number;
} {
  if (!raw || typeof raw !== 'object') throw new Error('Web Runtime stable manifest is invalid.');
  const data = raw as { version?: unknown; client?: unknown; build?: unknown };
  if (
    typeof data.version !== 'string' ||
    !VERSION_PATTERN.test(data.version) ||
    typeof data.client !== 'string' ||
    !HEX_HASH_PATTERN.test(data.client)
  ) {
    throw new Error('Web Runtime stable manifest is invalid.');
  }
  return {
    version: data.version,
    client: data.client.toLowerCase(),
    ...(typeof data.build === 'number' && Number.isSafeInteger(data.build)
      ? { build: data.build }
      : {}),
  };
}

function parseEngineManifest(raw: unknown, expectedVersion?: string): WebRuntimeManifest {
  if (!raw || typeof raw !== 'object') throw new Error('Web Runtime engine manifest is invalid.');
  const manifest = raw as {
    format?: unknown;
    target?: unknown;
    project_id?: unknown;
    version?: unknown;
    files?: unknown;
  };
  if (
    manifest.target !== 'client' ||
    manifest.project_id !== 'engine' ||
    typeof manifest.version !== 'string' ||
    !VERSION_PATTERN.test(manifest.version) ||
    (expectedVersion && manifest.version !== expectedVersion) ||
    !Array.isArray(manifest.files) ||
    manifest.files.length === 0 ||
    manifest.files.length > 256
  ) {
    throw new Error('Web Runtime engine manifest is invalid.');
  }
  const files: WebRuntimeManifestFile[] = [];
  for (const item of manifest.files) {
    if (!item || typeof item !== 'object')
      throw new Error('Web Runtime engine file entry is invalid.');
    const f = item as Record<string, unknown>;
    if (
      typeof f.uuid !== 'string' ||
      typeof f.ext !== 'string' ||
      typeof f.hash !== 'string' ||
      typeof f.size !== 'number' ||
      !Number.isSafeInteger(f.size) ||
      f.size < 0 ||
      typeof f.fs_path !== 'string' ||
      !f.fs_path
    ) {
      throw new Error('Web Runtime engine file entry is invalid.');
    }
    const entry: WebRuntimeManifestFile = {
      uuid: f.uuid,
      ext: f.ext,
      hash: f.hash,
      size: f.size,
      fs_path: f.fs_path,
    };
    engineAssetFileName(entry);
    files.push(entry);
  }
  return {
    ...(typeof manifest.format === 'number' ? { format: manifest.format } : {}),
    target: manifest.target,
    project_id: manifest.project_id,
    version: manifest.version,
    files,
  };
}

async function withRequestTimeout<T>(
  url: string,
  options: { timeoutMs: number; signal?: AbortSignal },
  run: (signal: AbortSignal) => Promise<T>
): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  options.signal?.throwIfAborted();
  options.signal?.addEventListener('abort', abort, { once: true });
  const timeout = setTimeout(abort, options.timeoutMs);
  try {
    return await run(controller.signal);
  } catch (error) {
    if (options.signal?.aborted) throw new Error('CANCELLED');
    if (controller.signal.aborted) throw new Error('Web Runtime request timed out: ' + url);
    throw error;
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener('abort', abort);
  }
}

async function fetchTextWithTimeout(
  url: string,
  options: { timeoutMs: number; signal?: AbortSignal }
): Promise<{ ok: boolean; status: number; text: string }> {
  return withRequestTimeout(url, options, async (requestSignal) => {
    const response = await fetch(url, {
      method: 'GET',
      redirect: 'error',
      signal: requestSignal,
    });
    const text = response.ok ? await response.text() : '';
    return { ok: response.ok, status: response.status, text };
  });
}

async function fetchHeadEtagWithTimeout(
  url: string,
  options: { timeoutMs: number; signal?: AbortSignal }
): Promise<string | undefined> {
  return withRequestTimeout(url, options, async (requestSignal) => {
    const response = await fetch(url, {
      method: 'HEAD',
      redirect: 'error',
      signal: requestSignal,
    });
    return response.ok ? normalizeEtag(response.headers.get('etag')) : undefined;
  });
}

export async function fetchWebRuntimeRelease(
  signal?: AbortSignal
): Promise<WebRuntimeRelease | undefined> {
  const [stableResponse, htmlEtag, indexEtag] = await Promise.all([
    fetchTextWithTimeout(WEB_RUNTIME_ENGINE_CDN + '/stable.json', { timeoutMs: 5000, signal }),
    fetchHeadEtagWithTimeout(WEB_RUNTIME_SHELL_CDN + '/remote-src-index.html', {
      timeoutMs: 5000,
      signal,
    }).catch(() => undefined),
    fetchHeadEtagWithTimeout(WEB_RUNTIME_SHELL_CDN + '/src/index.min.js', {
      timeoutMs: 5000,
      signal,
    }).catch(() => undefined),
  ]);
  if (!stableResponse.ok) {
    throw new Error('Web Runtime release check failed: HTTP ' + stableResponse.status);
  }
  const stable = parseStablePayload(JSON.parse(stableResponse.text));
  return {
    version: stable.version,
    client_hash: stable.client,
    ...(stable.build !== undefined ? { build: stable.build } : {}),
    manifest_url:
      WEB_RUNTIME_ENGINE_CDN + '/' + stable.version + '/manifest-' + stable.client + '.json',
    ...(htmlEtag ? { shell_etag: htmlEtag } : {}),
    ...(indexEtag ? { shell_index_etag: indexEtag } : {}),
  };
}

export function webRuntimeUpdateVersion(
  release: WebRuntimeRelease | undefined,
  installed: WebRuntimeInstallation | undefined
): string | undefined {
  if (!release || !installed || installed.install_state !== 'ready') return undefined;
  const semver = (version: string) => (version.split('.').length === 2 ? version + '.0' : version);
  if (!installed.version || !VERSION_PATTERN.test(installed.version)) {
    return release.version;
  }
  const cmp = compareMakerVersionStrings(semver(release.version), semver(installed.version));
  if (cmp > 0) return release.version;
  if (cmp === 0) {
    if (
      release.client_hash &&
      installed.client_hash &&
      release.client_hash.toLowerCase() !== installed.client_hash.toLowerCase()
    ) {
      return `${release.version} (${release.client_hash.slice(0, 8)})`;
    }
    if (
      (release.shell_etag && installed.shell_etag && release.shell_etag !== installed.shell_etag) ||
      (release.shell_index_etag &&
        installed.shell_index_etag &&
        release.shell_index_etag !== installed.shell_index_etag)
    ) {
      return `${release.version} (Shell)`;
    }
  }
  return undefined;
}

function validateInstalledDirectory(record: WebRuntimeInstallation): {
  valid: boolean;
  dataCached: boolean;
} {
  if (
    record.install_state !== 'ready' ||
    !record.directory ||
    !path.isAbsolute(record.directory) ||
    !record.version ||
    !VERSION_PATTERN.test(record.version) ||
    !record.client_hash ||
    !HEX_HASH_PATTERN.test(record.client_hash)
  ) {
    return { valid: false, dataCached: false };
  }
  try {
    const root = fs.realpathSync(webRuntimeDirectory());
    const dir = fs.realpathSync(record.directory);
    if (!isInside(root, dir) || !fs.statSync(dir).isDirectory()) {
      return { valid: false, dataCached: false };
    }
    for (const item of SHELL_FILES) {
      const filePath = path.join(dir, 'shell', item.local);
      if (!fs.statSync(filePath).isFile()) return { valid: false, dataCached: false };
    }
    const stablePath = path.join(dir, 'engine', 'stable.json');
    const manifestPath = path.join(
      dir,
      'engine',
      record.version,
      'manifest-' + record.client_hash + '.json'
    );
    if (!fs.statSync(stablePath).isFile() || !fs.statSync(manifestPath).isFile()) {
      return { valid: false, dataCached: false };
    }
    const manifest = parseEngineManifest(
      JSON.parse(fs.readFileSync(manifestPath, 'utf8')),
      record.version
    );
    let dataCached = false;
    for (const file of manifest.files) {
      const assetPath = path.join(dir, 'engine', 'assets', engineAssetFileName(file));
      if (isLazyDataAsset(file)) {
        const stat = fs.lstatSync(assetPath, { throwIfNoEntry: false });
        if (stat?.isFile() && !stat.isSymbolicLink() && stat.size === file.size) {
          dataCached = true;
        }
        continue;
      }
      const stat = fs.lstatSync(assetPath, { throwIfNoEntry: false });
      if (!stat || stat.isSymbolicLink() || !stat.isFile() || stat.size !== file.size) {
        return { valid: false, dataCached: false };
      }
    }
    return { valid: true, dataCached };
  } catch {
    return { valid: false, dataCached: false };
  }
}

export function webRuntimeInstallation(): WebRuntimeInstallation {
  const filename = path.join(webRuntimeDirectory(), 'installation.json');
  if (!fs.existsSync(filename)) return { install_state: 'missing' };
  try {
    const parsed = JSON.parse(fs.readFileSync(filename, 'utf8')) as WebRuntimeInstallation;
    const check = validateInstalledDirectory(parsed);
    if (!check.valid) return { install_state: 'missing' };
    return {
      ...parsed,
      directory: fs.realpathSync(parsed.directory!),
      data_cached: check.dataCached,
    };
  } catch {
    return { install_state: 'missing' };
  }
}

/** Resolve a cached asset by its immutable CDN name without changing the installed release. */
export function findInstalledWebRuntimeEngineAsset(
  assetName: string
): { filename: string; size: number } | undefined {
  const installed = webRuntimeInstallation();
  const { directory, version, client_hash: clientHash } = installed;
  if (!directory || !version || !clientHash) return;

  try {
    const manifestPath = path.join(
      directory,
      'engine',
      version,
      'manifest-' + clientHash + '.json'
    );
    if (fs.realpathSync(manifestPath) !== manifestPath) return;
    const manifest = parseEngineManifest(
      JSON.parse(fs.readFileSync(manifestPath, 'utf8')),
      version
    );
    const file = manifest.files.find((entry) => engineAssetFileName(entry) === assetName);
    if (!file) return;
    const filename = path.join(directory, 'engine', 'assets', assetName);
    const stat = fs.lstatSync(filename);
    if (!stat.isFile() || fs.realpathSync(filename) !== filename || stat.size !== file.size) return;
    return { filename, size: file.size };
  } catch {
    // The installation may have been updated or removed during lookup.
    return;
  }
}

async function withWebRuntimeFileLock<T>(action: () => Promise<T>): Promise<T> {
  const directory = webRuntimeDirectory();
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const filename = path.join(directory, 'installation.lock');
  let descriptor: number;
  try {
    descriptor = fs.openSync(filename, 'wx', 0o600);
  } catch {
    throw new Error(
      'Another Web Runtime installation is in progress. If an interrupted command left a lock, verify it exited before removing ' +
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

export async function withWebRuntimeInstallLock<T>(action: () => Promise<T>): Promise<T> {
  return withWebRuntimeFileLock(action);
}

function activeWebRuntimeDirectories(project: string): string[] {
  const root = path.dirname(previewDirectory(project));
  if (!fs.existsSync(root)) return [];
  const protectedDirs: string[] = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^[a-f0-9]{64}$/.test(entry.name)) continue;
    const filename = path.join(root, entry.name, 'session.json');
    if (!fs.existsSync(filename)) continue;
    try {
      const record = JSON.parse(fs.readFileSync(filename, 'utf8')) as {
        state?: string;
        target?: string;
        web_runtime_dir?: string;
      };
      if (
        record.state !== 'stopped' &&
        record.target === 'web' &&
        record.web_runtime_dir &&
        path.isAbsolute(record.web_runtime_dir)
      ) {
        protectedDirs.push(record.web_runtime_dir);
      }
    } catch {
      // Ignore unreadable session records.
    }
  }
  return protectedDirs;
}

export async function downloadToFile(
  url: string,
  destination: string,
  options: { expectedSize?: number; timeoutMs: number; signal?: AbortSignal }
): Promise<{ bytes: number; etag?: string; sha256: string }> {
  return withRequestTimeout(url, options, async (requestSignal) => {
    const response = await fetch(url, {
      method: 'GET',
      redirect: 'error',
      signal: requestSignal,
    });
    if (!response.ok || !response.body) {
      throw new Error(`Failed to download ${url}: HTTP ${response.status}`);
    }
    fs.mkdirSync(path.dirname(destination), { recursive: true, mode: 0o700 });
    const tmp = destination + '.' + randomUUID() + '.tmp';
    const hash = createHash('sha256');
    let bytes = 0;
    try {
      const writer = fs.createWriteStream(tmp, { mode: 0o600 });
      const source = Readable.fromWeb(response.body as any);
      source.on('data', (chunk: Buffer) => {
        bytes += chunk.length;
        hash.update(chunk);
      });
      await pipeline(source, writer, { signal: requestSignal });
      if (requestSignal.aborted) throw new Error('CANCELLED');
      if (options.expectedSize !== undefined && bytes !== options.expectedSize) {
        throw new Error(
          `Size mismatch for ${path.basename(destination)}: expected ${options.expectedSize}, got ${bytes}`
        );
      }
      if (bytes === 0 && options.expectedSize === undefined) {
        throw new Error(`Downloaded empty file from ${url}`);
      }
      fs.renameSync(tmp, destination);
      return {
        bytes,
        etag: normalizeEtag(response.headers.get('etag')),
        sha256: hash.digest('hex'),
      };
    } catch (error) {
      fs.rmSync(tmp, { force: true });
      throw error;
    }
  });
}

function formatMb(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

export async function installWebRuntime(
  project: string,
  signal?: AbortSignal,
  update = false,
  onProgress?: (line: string) => void
): Promise<WebRuntimeInstallation> {
  const previous = webRuntimeInstallation();
  if (previous.install_state === 'ready' && !update) {
    return previous;
  }
  const emit = (message: string): void => {
    onProgress?.(message + '\n');
  };
  emit('正在检查最新 Web Runtime 版本…');
  const stableResponse = await fetchTextWithTimeout(WEB_RUNTIME_ENGINE_CDN + '/stable.json', {
    timeoutMs: 10000,
    signal,
  });
  if (!stableResponse.ok) {
    throw new Error('Failed to fetch Web Runtime stable.json: HTTP ' + stableResponse.status);
  }
  const stableRawText = stableResponse.text;
  const stable = parseStablePayload(JSON.parse(stableRawText));
  const manifestUrl =
    WEB_RUNTIME_ENGINE_CDN + '/' + stable.version + '/manifest-' + stable.client + '.json';
  const manifestResponse = await fetchTextWithTimeout(manifestUrl, { timeoutMs: 15000, signal });
  if (!manifestResponse.ok) {
    throw new Error('Failed to fetch Web Runtime engine manifest: HTTP ' + manifestResponse.status);
  }
  const manifestRawText = manifestResponse.text;
  const manifest = parseEngineManifest(JSON.parse(manifestRawText), stable.version);

  const coreFiles = manifest.files.filter((file) => !isLazyDataAsset(file));
  const totalCoreBytes = coreFiles.reduce((sum, file) => sum + file.size, 0);
  emit(
    `准备安装 Web Runtime ${stable.version} (${stable.client.slice(0, 8)})，核心包共 ${coreFiles.length} 个文件（${formatMb(totalCoreBytes)}）…`
  );

  const root = webRuntimeDirectory();
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  const staging = path.join(root, 'runtime-' + randomUUID());
  fs.mkdirSync(staging, { recursive: true, mode: 0o700 });

  try {
    // 1. Write engine channel & manifest metadata
    const engineDir = path.join(staging, 'engine');
    const manifestPath = path.join(
      engineDir,
      stable.version,
      'manifest-' + stable.client + '.json'
    );
    fs.mkdirSync(path.dirname(manifestPath), { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(engineDir, 'stable.json'), stableRawText, { mode: 0o600 });
    fs.writeFileSync(manifestPath, manifestRawText, { mode: 0o600 });

    // 2. Download Shell assets
    emit('正在下载 Web 播放器外壳资源…');
    const shellHasher = createHash('sha256');
    let shellEtag: string | undefined;
    let shellIndexEtag: string | undefined;
    for (const item of SHELL_FILES) {
      if (signal?.aborted) throw new Error('CANCELLED');
      const destination = path.join(staging, 'shell', item.local);
      const downloaded = await downloadToFile(
        WEB_RUNTIME_SHELL_CDN + '/' + item.remote,
        destination,
        {
          timeoutMs: 30000,
          signal,
        }
      );
      shellHasher.update(item.local + ':' + downloaded.sha256 + '\n');
      if (item.remote === 'remote-src-index.html') shellEtag = downloaded.etag;
      if (item.remote === 'src/index.min.js') shellIndexEtag = downloaded.etag;
    }

    // 3. Download core engine assets (reuse identical file from previous install if available)
    const assetsDir = path.join(engineDir, 'assets');
    fs.mkdirSync(assetsDir, { recursive: true, mode: 0o700 });
    for (let i = 0; i < coreFiles.length; i++) {
      const file = coreFiles[i]!;
      if (signal?.aborted) throw new Error('CANCELLED');
      const assetName = engineAssetFileName(file);
      const destination = path.join(assetsDir, assetName);
      const reusable =
        previous.directory && path.join(previous.directory, 'engine', 'assets', assetName);
      if (reusable) {
        const prevStat = fs.lstatSync(reusable, { throwIfNoEntry: false });
        if (
          prevStat &&
          !prevStat.isSymbolicLink() &&
          prevStat.isFile() &&
          prevStat.size === file.size
        ) {
          fs.copyFileSync(reusable, destination);
          emit(
            `[${i + 1}/${coreFiles.length}] 复用本地缓存 ${file.fs_path} (${formatMb(file.size)})`
          );
          continue;
        }
      }
      emit(`[${i + 1}/${coreFiles.length}] 下载 ${file.fs_path} (${formatMb(file.size)})…`);
      await downloadToFile(WEB_RUNTIME_ENGINE_CDN + '/assets/' + assetName, destination, {
        expectedSize: file.size,
        timeoutMs: 180000,
        signal,
      });
    }

    // Carry over cached UrhoXRuntime.data if identical hash already exists in previous version
    const dataFile = manifest.files.find(isLazyDataAsset);
    let dataCached = false;
    if (dataFile && previous.directory) {
      const dataName = engineAssetFileName(dataFile);
      const prevData = path.join(previous.directory, 'engine', 'assets', dataName);
      const prevStat = fs.lstatSync(prevData, { throwIfNoEntry: false });
      if (
        prevStat &&
        !prevStat.isSymbolicLink() &&
        prevStat.isFile() &&
        prevStat.size === dataFile.size
      ) {
        fs.copyFileSync(prevData, path.join(assetsDir, dataName));
        dataCached = true;
      }
    }

    const realStaging = fs.realpathSync(staging);
    const installation: WebRuntimeInstallation = {
      install_state: 'ready',
      directory: realStaging,
      version: stable.version,
      client_hash: stable.client,
      ...(stable.build !== undefined ? { build: stable.build } : {}),
      ...(shellEtag ? { shell_etag: shellEtag } : {}),
      ...(shellIndexEtag ? { shell_index_etag: shellIndexEtag } : {}),
      shell_sha256: shellHasher.digest('hex'),
      installed_at: new Date().toISOString(),
      data_cached: dataCached,
      warnings: [],
    };
    const protectedDirectories = [realStaging, ...activeWebRuntimeDirectories(project)];
    if (previous.directory) protectedDirectories.push(previous.directory);
    installation.warnings = trimPreviewCache(root, 'runtime-', 2, protectedDirectories);
    writePrivateJson(path.join(root, 'installation.json'), installation);
    emit(`Web Runtime ${stable.version} 安装完成。`);
    return installation;
  } catch (error) {
    fs.rmSync(staging, { recursive: true, force: true });
    throw new Error(
      'Web Runtime installation failed; previous installation was preserved. ' + String(error)
    );
  }
}

export function rewriteWebPlayerHtmlForLocalShell(html: string): string {
  return html
    .split(WEB_RUNTIME_SHELL_CDN + '/src/LogoLarge.png')
    .join('/web-runtime/shell/src/LogoLarge.png')
    .split(WEB_RUNTIME_SHELL_CDN + '/src/Logo.png')
    .join('/web-runtime/shell/src/Logo.png')
    .split(WEB_RUNTIME_SHELL_CDN + '/src/index.min.js')
    .join('/web-runtime/shell/src/index.min.js');
}

export function rewriteWebPlayerIndexJsForLocalShell(indexJs: string): string {
  // Redirect QR code library loading to the local cached shell without altering welcome or upload origins.
  return indexJs.replace(
    /cdnOrigin\s*\+\s*['"]\/src\/web\/libs\/qrcode\.min\.js['"]/g,
    "'/web-runtime/shell/libs/qrcode.min.js'"
  );
}

export function rewriteEngineManifestForLocalWebRuntime(
  rawJson: string,
  localEngineBaseUrl: string
): string {
  try {
    const parsed = JSON.parse(rawJson) as { tag?: unknown; base_url?: unknown };
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return rawJson;
    const baseUrl = typeof parsed.base_url === 'string' ? parsed.base_url.replace(/\/+$/, '') : '';
    const tag = parsed.tag;
    const isOfficialStable =
      baseUrl === WEB_RUNTIME_ENGINE_CDN && (tag === undefined || tag === 'stable');
    if (!isOfficialStable) return rawJson;
    return JSON.stringify({
      ...parsed,
      base_url: localEngineBaseUrl.endsWith('/') ? localEngineBaseUrl : localEngineBaseUrl + '/',
    });
  } catch {
    return rawJson;
  }
}

export function loadLocalWebRuntimeBundle(installDir: string): LoadedWebRuntimeBundle {
  const resolvedDir = fs.realpathSync(installDir);
  const stableJsonPath = path.join(resolvedDir, 'engine', 'stable.json');
  const stable = parseStablePayload(JSON.parse(fs.readFileSync(stableJsonPath, 'utf8')));
  const manifestRoutePath = stable.version + '/manifest-' + stable.client + '.json';
  const manifestPath = path.join(resolvedDir, 'engine', manifestRoutePath);
  const manifest = parseEngineManifest(
    JSON.parse(fs.readFileSync(manifestPath, 'utf8')),
    stable.version
  );

  const shellFiles = new Map<string, string>();
  for (const item of SHELL_FILES) {
    const full = fs.realpathSync(path.join(resolvedDir, 'shell', item.local));
    if (!isInside(resolvedDir, full) || !fs.statSync(full).isFile()) {
      throw new Error('Invalid local Web Runtime shell asset: ' + item.local);
    }
    shellFiles.set(item.local, full);
  }
  const rawHtml = fs.readFileSync(shellFiles.get('remote-src-index.html')!, 'utf8');
  const rawIndexJs = fs.readFileSync(shellFiles.get('src/index.min.js')!, 'utf8');

  const engineAssets = new Map<string, { path: string; file: WebRuntimeManifestFile }>();
  for (const file of manifest.files) {
    const assetName = engineAssetFileName(file);
    const assetPath = path.join(resolvedDir, 'engine', 'assets', assetName);
    if (!isInside(resolvedDir, assetPath)) {
      throw new Error('Invalid local Web Runtime engine asset path.');
    }
    if (!isLazyDataAsset(file)) {
      const real = fs.realpathSync(assetPath);
      if (!isInside(resolvedDir, real) || !fs.statSync(real).isFile()) {
        throw new Error('Missing local Web Runtime core asset: ' + assetName);
      }
      engineAssets.set(assetName, { path: real, file });
    } else {
      engineAssets.set(assetName, { path: assetPath, file });
    }
  }

  return {
    directory: resolvedDir,
    version: stable.version,
    clientHash: stable.client,
    playerHtml: rewriteWebPlayerHtmlForLocalShell(rawHtml),
    shellFiles,
    indexJsContent: rewriteWebPlayerIndexJsForLocalShell(rawIndexJs),
    stableJsonPath: fs.realpathSync(stableJsonPath),
    manifestRoutePath,
    manifestPath: fs.realpathSync(manifestPath),
    engineAssets,
  };
}

export async function ensureWebRuntimeDataAsset(
  installDir: string,
  file: WebRuntimeManifestFile,
  signal?: AbortSignal
): Promise<string> {
  const assetName = engineAssetFileName(file);
  const destination = path.join(installDir, 'engine', 'assets', assetName);
  const existing = fs.lstatSync(destination, { throwIfNoEntry: false });
  if (existing && !existing.isSymbolicLink() && existing.isFile() && existing.size === file.size) {
    return fs.realpathSync(destination);
  }
  const key = path.resolve(destination);
  let inflight = pendingDataDownloads.get(key);
  if (!inflight) {
    inflight = (async () => {
      await downloadToFile(WEB_RUNTIME_ENGINE_CDN + '/assets/' + assetName, destination, {
        expectedSize: file.size,
        timeoutMs: 300000,
      });
      // Best-effort mark data_cached in installation.json if this directory is still current.
      try {
        const recordPath = path.join(webRuntimeDirectory(), 'installation.json');
        if (fs.existsSync(recordPath)) {
          const current = JSON.parse(fs.readFileSync(recordPath, 'utf8')) as WebRuntimeInstallation;
          if (current.directory && path.resolve(current.directory) === path.resolve(installDir)) {
            writePrivateJson(recordPath, { ...current, data_cached: true });
          }
        }
      } catch {
        // Non-fatal metadata update.
      }
      return fs.realpathSync(destination);
    })().finally(() => {
      pendingDataDownloads.delete(key);
    });
    pendingDataDownloads.set(key, inflight);
  }
  if (!signal) return inflight;
  return new Promise<string>((resolve, reject) => {
    const onAbort = () => reject(new Error('CANCELLED'));
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });
    inflight!.then(
      (result) => {
        signal.removeEventListener('abort', onAbort);
        resolve(result);
      },
      (error) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      }
    );
  });
}
