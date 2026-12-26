import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { getMakerHome, loadProjectConfig } from '../storage.js';
import { previewEntryName, readPreviewConfiguration } from './configuration.js';
import {
  checkMakerPythonEnvironmentAsync,
  setupMakerPythonEnvironmentAsync,
} from '../system/python.js';
import { previewDirectory, projectEntry } from './protocol.js';
import { withRuntimeInstallLock } from './installation.js';
import {
  PREVIEW_BUILDER_SOURCE,
  PREVIEW_BUILDER_DIGEST,
  PREVIEW_BUILDER_COMMIT,
} from './builderSource.js';
import {
  LOCAL_PREVIEW_BUILDER_DIGEST,
  LOCAL_PREVIEW_BUILDER_NAME,
  LOCAL_PREVIEW_BUILDER_SOURCE,
} from './localBuilder.js';
import {
  LIVE_DEV_BRIDGE_FILE,
  LIVE_DEV_ENTRY_FILE,
  MAKER_LIVE_DEV_BRIDGE_DIGEST,
  MAKER_LIVE_DEV_BRIDGE_LUA,
  renderLiveDevEntryShim,
} from './liveDevBridge.js';
import { readPreparedAssetMap, resolveMappedProjectRoot } from './assets.js';
import { sanitizeDiagnosticValue } from '../server/diagnosticRedaction.js';
import { trimPreviewCache, UNVERIFIED_CLEANUP_MARKER } from './cache.js';
import { runPreviewInstaller } from './installerProcess.js';
import { previewBuilderWarnings } from './builderDiagnostics.js';
import { ensurePreviewWorkspace, requirePlainTree } from './workspace.js';

export function requireManifestPreviewPlatform(platform = process.platform): void {
  if (platform !== 'win32' && platform !== 'darwin')
    throw new Error(
      'PUBLIC_PREVIEW_PLATFORM_UNSUPPORTED: local preview supports macOS and Windows only. ' +
        'No source-only fallback was started.'
    );
}

export function materializePreviewBuilder(): string {
  const directory = path.join(getMakerHome(), 'preview-tools', PREVIEW_BUILDER_DIGEST);
  const files = JSON.parse(
    gunzipSync(Buffer.from(PREVIEW_BUILDER_SOURCE, 'base64')).toString('utf8')
  ) as Record<string, string>;
  for (const [name, content] of Object.entries(files)) {
    const filename = path.join(directory, name);
    fs.mkdirSync(path.dirname(filename), { recursive: true, mode: 0o700 });
    if (!fs.existsSync(filename) || fs.readFileSync(filename, 'utf8') !== content)
      fs.writeFileSync(filename, content, { mode: 0o600 });
  }
  return path.join(directory, 'project_builder.py');
}

export function materializeLocalPreviewBuilder(): string {
  const upstream = materializePreviewBuilder();
  const filename = path.join(path.dirname(upstream), LOCAL_PREVIEW_BUILDER_NAME);
  if (
    !fs.existsSync(filename) ||
    fs.readFileSync(filename, 'utf8') !== LOCAL_PREVIEW_BUILDER_SOURCE
  )
    fs.writeFileSync(filename, LOCAL_PREVIEW_BUILDER_SOURCE, { mode: 0o600 });
  return filename;
}

function inside(root: string, relative: string): string {
  const filename = path.resolve(root, relative);
  if (path.relative(root, filename).startsWith('..') || path.isAbsolute(relative))
    throw new Error('Prepared manifest path escapes its output directory.');
  return filename;
}

const PREPARE_FINGERPRINT_FILE = 'prepare-fingerprint.json';
const PREPARE_IO_CONCURRENCY = 32;

interface SnapshotEntry {
  rel: string;
  size: number;
  mtimeMs: number;
}

async function runWithConcurrency<T>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  if (items.length === 0) return;
  let index = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const current = items[index++]!;
      await worker(current);
    }
  });
  await Promise.all(runners);
}

async function collectTreeSnapshot(
  root: string,
  prefix: string,
  entries: SnapshotEntry[],
  signal?: AbortSignal
): Promise<void> {
  if (signal?.aborted) throw new Error('CANCELLED');
  const rootStat = await fs.promises.lstat(root);
  if (rootStat.isSymbolicLink())
    throw new Error(`Local prepare does not support symbolic links: ${root}`);
  if (!rootStat.isDirectory()) {
    if (!rootStat.isFile())
      throw new Error(`Local prepare does not support special files: ${root}`);
    entries.push({ rel: prefix, size: rootStat.size, mtimeMs: rootStat.mtimeMs });
    return;
  }
  const pendingDirs: Array<{ dir: string; rel: string }> = [{ dir: root, rel: prefix }];
  while (pendingDirs.length > 0) {
    if (signal?.aborted) throw new Error('CANCELLED');
    const batch = pendingDirs.splice(0, 16);
    const results = await Promise.all(
      batch.map(async ({ dir, rel }) => {
        if (signal?.aborted) throw new Error('CANCELLED');
        const dirents = await fs.promises.readdir(dir, { withFileTypes: true });
        const subdirs: Array<{ dir: string; rel: string }> = [];
        const filePaths: Array<{ full: string; rel: string }> = [];
        for (const dirent of dirents) {
          const full = path.join(dir, dirent.name);
          const childRel = rel + '/' + dirent.name;
          if (dirent.isSymbolicLink())
            throw new Error(`Local prepare does not support symbolic links: ${full}`);
          if (dirent.isDirectory()) {
            subdirs.push({ dir: full, rel: childRel });
          } else if (dirent.isFile()) {
            filePaths.push({ full, rel: childRel });
          } else {
            const stat = await fs.promises.lstat(full);
            if (stat.isSymbolicLink())
              throw new Error(`Local prepare does not support symbolic links: ${full}`);
            if (stat.isDirectory()) subdirs.push({ dir: full, rel: childRel });
            else if (stat.isFile()) filePaths.push({ full, rel: childRel });
            else throw new Error(`Local prepare does not support special files: ${full}`);
          }
        }
        const fileEntries: SnapshotEntry[] = [];
        await runWithConcurrency(filePaths, PREPARE_IO_CONCURRENCY, async ({ full, rel: fRel }) => {
          if (signal?.aborted) throw new Error('CANCELLED');
          const stat = await fs.promises.lstat(full);
          if (stat.isSymbolicLink())
            throw new Error(`Local prepare does not support symbolic links: ${full}`);
          if (!stat.isFile())
            throw new Error(`Local prepare does not support special files: ${full}`);
          fileEntries.push({ rel: fRel, size: stat.size, mtimeMs: stat.mtimeMs });
        });
        return { subdirs, fileEntries };
      })
    );
    for (const { subdirs, fileEntries } of results) {
      pendingDirs.push(...subdirs);
      entries.push(...fileEntries);
    }
  }
}

async function syncTree(source: string, target: string, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) throw new Error('CANCELLED');
  const srcRootStat = await fs.promises.lstat(source);
  if (srcRootStat.isSymbolicLink())
    throw new Error(`Local prepare does not support symbolic links: ${source}`);
  if (!srcRootStat.isDirectory()) {
    if (!srcRootStat.isFile())
      throw new Error(`Local prepare does not support special files: ${source}`);
    await fs.promises.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
    await fs.promises.copyFile(source, target, fs.constants.COPYFILE_FICLONE);
    await fs.promises.utimes(target, srcRootStat.atime, srcRootStat.mtime).catch(() => {});
    return;
  }

  const pendingDirs: Array<{ src: string; dst: string }> = [{ src: source, dst: target }];
  const filesToCopy: Array<{ src: string; dst: string; stat: fs.Stats }> = [];

  while (pendingDirs.length > 0) {
    if (signal?.aborted) throw new Error('CANCELLED');
    const batch = pendingDirs.splice(0, 16);
    await Promise.all(
      batch.map(async ({ src, dst }) => {
        if (signal?.aborted) throw new Error('CANCELLED');
        const dstStat = fs.lstatSync(dst, { throwIfNoEntry: false });
        if (dstStat && (!dstStat.isDirectory() || dstStat.isSymbolicLink())) {
          await fs.promises.rm(dst, {
            recursive: true,
            force: true,
            maxRetries: 5,
            retryDelay: 100,
          });
        }
        await fs.promises.mkdir(dst, { recursive: true, mode: 0o700 });

        const [srcEntries, dstEntries] = await Promise.all([
          fs.promises.readdir(src, { withFileTypes: true }),
          fs.promises.readdir(dst, { withFileTypes: true }),
        ]);
        const srcNames = new Set(srcEntries.map((item) => item.name));

        // Remove stale entries no longer present in source (e.g. deleted files or generated .meta).
        const staleNames = dstEntries.filter((item) => !srcNames.has(item.name));
        if (staleNames.length > 0) {
          await runWithConcurrency(staleNames, PREPARE_IO_CONCURRENCY, async (stale) => {
            if (signal?.aborted) throw new Error('CANCELLED');
            await fs.promises.rm(path.join(dst, stale.name), {
              recursive: true,
              force: true,
              maxRetries: 5,
              retryDelay: 100,
            });
          });
        }

        const dstByName = new Map(dstEntries.map((item) => [item.name, item]));
        await runWithConcurrency(srcEntries, PREPARE_IO_CONCURRENCY, async (entry) => {
          if (signal?.aborted) throw new Error('CANCELLED');
          const srcPath = path.join(src, entry.name);
          const dstPath = path.join(dst, entry.name);
          if (entry.isSymbolicLink())
            throw new Error(`Local prepare does not support symbolic links: ${srcPath}`);
          if (entry.isDirectory()) {
            pendingDirs.push({ src: srcPath, dst: dstPath });
            return;
          }
          const srcStat = await fs.promises.lstat(srcPath);
          if (srcStat.isSymbolicLink())
            throw new Error(`Local prepare does not support symbolic links: ${srcPath}`);
          if (srcStat.isDirectory()) {
            pendingDirs.push({ src: srcPath, dst: dstPath });
            return;
          }
          if (!srcStat.isFile())
            throw new Error(`Local prepare does not support special files: ${srcPath}`);

          const existing = dstByName.get(entry.name);
          if (existing) {
            if (existing.isFile() && !existing.isSymbolicLink()) {
              const targetStat = await fs.promises.lstat(dstPath).catch(() => undefined);
              if (
                targetStat &&
                targetStat.isFile() &&
                !targetStat.isSymbolicLink() &&
                targetStat.size === srcStat.size &&
                Math.trunc(targetStat.mtimeMs) === Math.trunc(srcStat.mtimeMs)
              ) {
                return;
              }
            } else {
              await fs.promises.rm(dstPath, {
                recursive: true,
                force: true,
                maxRetries: 5,
                retryDelay: 100,
              });
            }
          }
          filesToCopy.push({ src: srcPath, dst: dstPath, stat: srcStat });
        });
      })
    );
  }

  await runWithConcurrency(filesToCopy, PREPARE_IO_CONCURRENCY, async ({ src, dst, stat }) => {
    if (signal?.aborted) throw new Error('CANCELLED');
    await fs.promises.copyFile(src, dst, fs.constants.COPYFILE_FICLONE);
    await fs.promises.utimes(dst, stat.atime, stat.mtime).catch(() => {});
  });
}

function readCachedPrepareFingerprint(
  source: string
): { fingerprint: string; warnings: string[] } | undefined {
  const filename = path.join(source, '.build', PREPARE_FINGERPRINT_FILE);
  try {
    const stat = fs.lstatSync(filename);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 256 * 1024) return undefined;
    const parsed = JSON.parse(fs.readFileSync(filename, 'utf8')) as {
      schema?: unknown;
      fingerprint?: unknown;
      warnings?: unknown;
    };
    if (
      parsed.schema !== 1 ||
      typeof parsed.fingerprint !== 'string' ||
      !Array.isArray(parsed.warnings)
    ) {
      return undefined;
    }
    return {
      fingerprint: parsed.fingerprint,
      warnings: parsed.warnings.filter((item): item is string => typeof item === 'string'),
    };
  } catch {
    return undefined;
  }
}

function writeCachedPrepareFingerprint(
  source: string,
  fingerprint: string,
  warnings: readonly string[]
): void {
  const dir = path.join(source, '.build');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(
    path.join(dir, PREPARE_FINGERPRINT_FILE),
    JSON.stringify({ schema: 1, fingerprint, warnings }),
    { mode: 0o600 }
  );
}

function validateProjectVersion(source: string): void {
  const filename = path.join(source, '.project', 'project.json');
  if (!fs.existsSync(filename))
    throw new Error(
      'Local prepare requires .project/project.json; JSONC-only and legacy root layouts are not supported.'
    );
  const config = JSON.parse(fs.readFileSync(filename, 'utf8'));
  const version = Object.prototype.hasOwnProperty.call(config, 'version')
    ? config.version
    : '1.0.0';
  // Builder deletes its version directory before writing: validate before invoking Python.
  const component = typeof version === 'string' ? version.replace(/\{x\}/g, '0') : '';
  if (
    !/^[a-z0-9][a-z0-9._+-]{0,127}$/i.test(component) ||
    component.endsWith('.') ||
    /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(component)
  ) {
    throw new Error(
      'Unsafe project version: expected one portable directory component, optionally containing {x}.'
    );
  }
  inside(path.join(source, 'dist'), component);
}

export function validatePreparedPreview(
  source: string,
  projectRoot?: string
): Record<string, unknown> {
  const directory = path.join(source, 'dist');
  const distReal = fs.realpathSync(directory);
  const assetMap = readPreparedAssetMap(distReal);
  const mappedProjectRoot = resolveMappedProjectRoot(source, projectRoot);
  const latest = JSON.parse(fs.readFileSync(path.join(directory, 'latest.json'), 'utf8'));
  if (
    typeof latest.version !== 'string' ||
    !latest.version ||
    typeof latest.client !== 'string' ||
    !/^[a-f0-9]+$/i.test(latest.client)
  )
    throw new Error('Prepared latest.json is invalid.');
  const manifestPath = inside(directory, latest.version + '/manifest-' + latest.client + '.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (
    manifest.target !== 'client' ||
    !Array.isArray(manifest.files) ||
    typeof manifest.entry !== 'string' ||
    !manifest.entry
  )
    throw new Error('Prepared client manifest is invalid.');
  const sources = manifest.sources || {};
  for (const [name, value] of Object.entries(sources)) {
    if (name === 'project') continue;
    const config = value as { base_url?: string | string[] };
    const urls = Array.isArray(config.base_url) ? config.base_url : [config.base_url];
    if (!urls.length || urls.some((url) => typeof url !== 'string' || !url.startsWith('https://')))
      throw new Error('Public source has no HTTPS CDN address: ' + name);
    const cache = path.join(source, '.build', 'manifest_cache');
    if (
      !fs.existsSync(cache) ||
      !fs.readdirSync(cache).some((file) => file.startsWith(name + '-') && file.endsWith('.json'))
    )
      throw new Error('Public source index was not downloaded: ' + name);
  }
  let projectFiles = 0;
  for (const file of manifest.files) {
    if (file.source && file.source !== 'project') continue;
    if (
      typeof file.uuid !== 'string' ||
      typeof file.hash !== 'string' ||
      typeof file.ext !== 'string'
    )
      throw new Error('Prepared project asset metadata is invalid.');
    const assetName = file.uuid + '-' + file.hash + file.ext;
    let asset = inside(path.join(directory, 'assets'), assetName);
    if (!fs.lstatSync(asset, { throwIfNoEntry: false })) {
      const mappedRelative = assetMap[assetName];
      if (!mappedRelative || !mappedProjectRoot)
        throw new Error('Prepared project asset is missing: ' + asset);
      asset = inside(mappedProjectRoot, mappedRelative);
      const mappedStat = fs.lstatSync(asset, { throwIfNoEntry: false });
      if (!mappedStat || mappedStat.isSymbolicLink() || fs.realpathSync(asset) !== asset)
        throw new Error('Prepared project asset is missing: ' + asset);
    }
    const stat = fs.statSync(asset);
    if (!stat.isFile()) throw new Error('Prepared project asset is missing: ' + asset);
    if (typeof file.size === 'number' && stat.size !== file.size)
      throw new Error('Prepared project asset size mismatch: ' + asset);
    projectFiles++;
  }
  return {
    entry: manifest.entry,
    manifest_path: manifestPath,
    project_files: projectFiles,
    public_sources: Object.keys(sources),
    builder_commit: PREVIEW_BUILDER_COMMIT,
  };
}

export async function preparePreviewProject(
  project: string,
  directory: string,
  signal?: AbortSignal,
  entry?: string,
  privateWorkspace?: string,
  liveDev: boolean | 'rebuild' = false
): Promise<Record<string, unknown>> {
  let result: Record<string, unknown> | undefined;
  try {
    if (entry !== undefined) projectEntry(project, entry);
    result = await prepareProjectCopy(project, directory, signal, entry, privateWorkspace, liveDev);
    return result;
  } finally {
    const preparations = path.join(previewDirectory(project), 'preparations');
    if (path.dirname(directory) === preparations) {
      const warnings = trimPreviewCache(preparations, '', 3, [directory]);
      if (result)
        result.warnings = [...(Array.isArray(result.warnings) ? result.warnings : []), ...warnings];
      else if (warnings.length) process.stderr.write(warnings.join('\n') + '\n');
    }
  }
}

async function prepareProjectCopy(
  project: string,
  directory: string,
  signal?: AbortSignal,
  entry?: string,
  privateWorkspace?: string,
  liveDev: boolean | 'rebuild' = false
): Promise<Record<string, unknown>> {
  if (signal?.aborted) throw new Error('CANCELLED');
  const projectConfig = readPreviewConfiguration(project, 'project');
  const resourcesConfig = readPreviewConfiguration(project, 'resources');
  const settingsConfig = readPreviewConfiguration(project, 'settings');
  const workspace = privateWorkspace ?? (await ensurePreviewWorkspace(project));
  const pending = path.join(workspace, UNVERIFIED_CLEANUP_MARKER);
  if (fs.existsSync(pending))
    throw new Error('上次预览构建退出状态未确认。请确认构建进程已结束后再移除标记：' + pending);
  await requirePlainTree(workspace, signal);
  const source = path.join(workspace, 'source');
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  fs.mkdirSync(source, { recursive: true, mode: 0o700 });

  const projectDefaults: Record<string, any> = projectConfig
    ? { ...projectConfig }
    : {
        project_id: loadProjectConfig(project)?.project_id || 'local-preview',
        author: { id: 'local-preview' },
        version: '1.0.0',
      };
  // Defaults exist only in this preparation; publishing files and existing resource IDs stay untouched.
  if (projectDefaults['entry@client'] === undefined && projectDefaults.entry === undefined)
    projectDefaults.entry = previewEntryName(projectConfig, resourcesConfig);
  if (entry !== undefined) projectDefaults['entry@client'] = entry;
  const resolvedOriginalEntry = String(
    projectDefaults['entry@client'] ?? projectDefaults.entry ?? 'main.lua'
  );
  if (liveDev) {
    projectDefaults['entry@client'] = LIVE_DEV_ENTRY_FILE;
  }
  const projectJsonText = JSON.stringify(projectDefaults);
  const resourcesJsonText = resourcesConfig
    ? undefined
    : JSON.stringify({ groups: { default: ['**'] }, preload_groups: [] });

  const configuration: Record<string, any> = settingsConfig
    ? { ...settingsConfig }
    : {
        sources: {
          engine: { tag: 'stable' },
          'engine-res': { tag: 'stable' },
          // Without this entry the Runtime loads the legacy 1.0 line, while the first remote
          // build pins a new project to the release line that `next` points to.
          'urhox-libs': { tag: 'next' },
          'official-res': { tag: 'stable' },
        },
        build: { asset_dirs: ['../assets', '../scripts'], generate_fs_path: true },
      };
  const directories = configuration.build?.asset_dirs;
  if (
    directories &&
    (!Array.isArray(directories) ||
      directories.some(
        (value: unknown) =>
          typeof value !== 'string' ||
          !['../assets', '../scripts', '../assets/', '../scripts/'].includes(value)
      ))
  )
    throw new Error(
      'Local prepare currently supports project-local scripts/assets only; custom asset_dirs need explicit support.'
    );
  configuration.build = { ...configuration.build, output_dir: '../dist' };
  const settingsJsonText = JSON.stringify(configuration);

  // Snapshot original project files (and enforce plain-tree rules) to skip redundant rebuilds.
  const snapshotEntries: SnapshotEntry[] = [];
  for (const name of ['scripts', 'assets', '.project', 'i18n']) {
    const original = path.join(project, name);
    if (fs.lstatSync(original, { throwIfNoEntry: false })) {
      await collectTreeSnapshot(original, name, snapshotEntries, signal);
    }
  }
  snapshotEntries.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  const hash = createHash('sha256');
  hash.update(PREVIEW_BUILDER_DIGEST + '\n');
  hash.update(LOCAL_PREVIEW_BUILDER_DIGEST + '\n');
  hash.update((liveDev ? 'liveDev:' + MAKER_LIVE_DEV_BRIDGE_DIGEST : 'standard') + '\n');
  hash.update(String(entry ?? '') + '\n');
  hash.update(projectJsonText + '\n');
  hash.update((resourcesJsonText ?? '') + '\n');
  hash.update(settingsJsonText + '\n');
  for (const item of snapshotEntries) {
    hash.update(`${item.rel}\0${item.size}\0${Math.trunc(item.mtimeMs)}\n`);
  }
  const fingerprint = hash.digest('hex');
  const log = path.join(directory, 'prepare.log');

  const cached = liveDev === 'rebuild' ? undefined : readCachedPrepareFingerprint(source);
  if (cached && cached.fingerprint === fingerprint) {
    try {
      const reused = validatePreparedPreview(source, project);
      fs.writeFileSync(log, '[INFO] 检测到工程资源与脚本未变更，复用已构建预览产物。\n', {
        mode: 0o600,
      });
      return {
        ok: true,
        source_directory: source,
        log_path: log,
        warnings: cached.warnings,
        reused_cache: true,
        ...reused,
      };
    } catch {
      // Prepared output was removed or corrupted; fall through to zero-copy rebuild.
    }
  }

  // Zero-copy local preview: never copy scripts/ or assets/ into .maker-preview/source/.
  // Also reclaim any legacy source/scripts or source/assets copies left by older Maker versions.
  for (const legacyDir of ['scripts', 'assets', 'dist']) {
    await fs.promises.rm(path.join(source, legacyDir), {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 100,
    });
  }
  const build = path.join(source, '.build');
  if (fs.existsSync(build))
    for (const name of await fs.promises.readdir(build))
      if (name !== 'manifest_cache' && name !== 'meta-overlay')
        await fs.promises.rm(path.join(build, name), {
          recursive: true,
          force: true,
          maxRetries: 5,
          retryDelay: 100,
        });
  if (liveDev) {
    const liveDevDir = path.join(build, 'live-dev');
    fs.mkdirSync(liveDevDir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(liveDevDir, LIVE_DEV_BRIDGE_FILE), MAKER_LIVE_DEV_BRIDGE_LUA, {
      mode: 0o600,
    });
    fs.writeFileSync(
      path.join(liveDevDir, LIVE_DEV_ENTRY_FILE),
      renderLiveDevEntryShim(resolvedOriginalEntry),
      { mode: 0o600 }
    );
  }
  // Only sync tiny config/i18n metadata directories so temporary overrides stay isolated.
  for (const name of ['.project', 'i18n']) {
    const original = path.join(project, name);
    const targetDir = path.join(source, name);
    if (fs.existsSync(original)) await syncTree(original, targetDir, signal);
    else
      await fs.promises.rm(targetDir, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 100,
      });
  }
  const configDirectory = path.join(source, '.project');
  fs.mkdirSync(configDirectory, { recursive: true });
  fs.writeFileSync(path.join(configDirectory, 'project.json'), projectJsonText);
  if (resourcesJsonText !== undefined)
    fs.writeFileSync(path.join(configDirectory, 'resources.json'), resourcesJsonText);
  validateProjectVersion(source);
  fs.writeFileSync(path.join(source, '.project', 'settings.json'), settingsJsonText);
  let python = await checkMakerPythonEnvironmentAsync(signal);
  if (!python.ready)
    python = await withRuntimeInstallLock(
      async () => (await setupMakerPythonEnvironmentAsync(signal)).environment
    );
  if (!python.ready || !python.python)
    throw new Error('Could not prepare the managed Python environment.');
  const builder = materializeLocalPreviewBuilder();
  const args = [
    builder,
    '--source-root',
    project,
    '--project',
    source,
    '--force-enhanced-refs',
    '--no-7z',
    '--no-compress',
  ];
  if (signal?.aborted) throw new Error('CANCELLED');
  fs.writeFileSync(pending, JSON.stringify({ owner_pid: process.pid }), {
    flag: 'wx',
    mode: 0o600,
  });
  try {
    const output = await runPreviewInstaller(python.python, args, {
      cwd: path.dirname(builder),
      signal,
      timeoutMs: 300000,
      maxBuffer: 4 * 1024 * 1024,
    });
    fs.unlinkSync(pending);
    fs.writeFileSync(log, String(sanitizeDiagnosticValue(output.stdout + output.stderr)), {
      mode: 0o600,
    });
    const sourceFailure = output.stdout
      .split(/\r?\n/)
      .find((line) => /加载远端来源.*失败|无法获取 version.json|无法下载 manifest/.test(line));
    if (sourceFailure)
      throw new Error(
        'Public source index download failed. ' +
          String(sanitizeDiagnosticValue(sourceFailure)).slice(0, 1024)
      );
    const diagnosticWarnings = previewBuilderWarnings(source, output.stdout, output.stderr);
    const result = validatePreparedPreview(source, project);
    writeCachedPrepareFingerprint(source, fingerprint, diagnosticWarnings);
    return {
      ok: true,
      source_directory: source,
      log_path: log,
      warnings: [
        ...diagnosticWarnings,
        ...output.stdout
          .split(String.fromCharCode(10))
          .filter((line) => line.includes('[WARN]'))
          .slice(0, 30),
      ],
      ...result,
    };
  } catch (error) {
    if ((error as { cleanupVerified?: boolean }).cleanupVerified === true)
      fs.rmSync(pending, { force: true });
    const failure = error as Error & { stdout?: string; stderr?: string };
    if (failure.stdout || failure.stderr || !fs.existsSync(log))
      fs.writeFileSync(
        log,
        String(
          sanitizeDiagnosticValue((failure.stdout || '') + (failure.stderr || '') || String(error))
        ),
        { mode: 0o600 }
      );
    throw new Error(classifyPrepareFailure(error, log));
  }
}

function classifyPrepareFailure(error: unknown, log: string): string {
  const failure = error as Error & { killed?: boolean; code?: string };
  const message = String(error);
  const parts = ['Local prepare failed; no Runtime was started.'];
  if (failure.killed || failure.code === 'ETIMEDOUT' || /timed out|ETIMEDOUT/i.test(message)) {
    parts.push('Managed Python ProjectBuilder timed out before a complete manifest was written.');
  } else if (message.includes('Could not prepare the managed Python environment')) {
    parts.push('Managed Python is not ready.');
  } else if (message.includes('Public source index download failed')) {
    parts.push('Public source index download failed.');
  } else if (message.includes('Command failed:')) {
    parts.push('ProjectBuilder command failed.');
  }
  parts.push(message);
  parts.push('Log: ' + log);
  parts.push('Read docs/MAKER_LOCAL_PREVIEW.md and skills/taptap-maker-local/SKILL.md.');
  return parts.join(' ');
}

export function previewPreparationDirectory(project: string): string {
  return path.join(previewDirectory(project), 'preparations', randomUUID());
}
